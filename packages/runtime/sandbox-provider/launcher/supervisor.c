#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <pty.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

extern int guard_apply(int n, char **rules);
extern int guard_enter(const char *cwd);

#define IO_SIZE 8192
#define MAX_RULES 128
#define SETUP_TIMEOUT_MS 10000
#define DRAIN_TIMEOUT_MS 1000

static int write_all(int fd, const char *data, size_t size) {
    while (size > 0) {
        ssize_t written = write(fd, data, size);
        if (written > 0) {
            data += written;
            size -= (size_t)written;
        } else if (written < 0 && errno == EINTR) {
            continue;
        } else {
            return -1;
        }
    }
    return 0;
}

static int64_t monotonic_ms(void) {
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now) != 0) return 0;
    return (int64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
}

static void terminate_all(void) {
    (void)kill(-1, SIGKILL);
}

static _Noreturn void finish(int code) {
    char message[20];
    int length = snprintf(message, sizeof(message), "EXIT %d\n", code);
    if (length > 0) (void)write_all(STDERR_FILENO, message, (size_t)length);
    _exit(code);
}

static _Noreturn void fail_run(void) {
    terminate_all();
    finish(125);
}

static int valid_path(const char *path) {
    size_t length;
    const char *cursor;
    if (path == NULL || path[0] != '/' || path[1] == '\0') return 0;
    length = strlen(path);
    if (length < 2 || length >= PATH_MAX || path[length - 1] == '/') return 0;
    cursor = path + 1;
    while (*cursor != '\0') {
        const char *slash = strchr(cursor, '/');
        size_t segment = slash != NULL ? (size_t)(slash - cursor) : strlen(cursor);
        if (segment == 0 || (segment == 1 && cursor[0] == '.') ||
            (segment == 2 && cursor[0] == '.' && cursor[1] == '.')) return 0;
        if (slash == NULL) break;
        cursor = slash + 1;
    }
    return 1;
}

static int set_nonblocking(int fd) {
    int flags = fcntl(fd, F_GETFL);
    if (flags < 0) return -1;
    return fcntl(fd, F_SETFL, flags | O_NONBLOCK);
}

static int set_cloexec(int fd) {
    int flags = fcntl(fd, F_GETFD);
    if (flags < 0) return -1;
    return fcntl(fd, F_SETFD, flags | FD_CLOEXEC);
}

static int reset_signals(int ignore_pipe) {
    sigset_t empty;
    struct sigaction action;
    sigemptyset(&empty);
    if (sigprocmask(SIG_SETMASK, &empty, NULL) < 0) return -1;
    memset(&action, 0, sizeof(action));
    action.sa_handler = SIG_DFL;
    sigemptyset(&action.sa_mask);
    for (int sig = 1; sig < _NSIG; sig++) {
        if (sig != SIGKILL && sig != SIGSTOP) (void)sigaction(sig, &action, NULL);
    }
    action.sa_handler = ignore_pipe ? SIG_IGN : SIG_DFL;
    if (sigaction(SIGPIPE, &action, NULL) < 0) return -1;
    action.sa_handler = SIG_DFL;
    return sigaction(SIGCHLD, &action, NULL);
}

static void close_extra_fds(int keep) {
#ifdef SYS_close_range
    int ok = 1;
    if (keep > 3 && syscall(SYS_close_range, 3U, (unsigned int)(keep - 1), 0U) != 0)
        ok = 0;
    if (syscall(SYS_close_range, (unsigned int)keep + 1U, ~0U, 0U) != 0)
        ok = 0;
    if (ok) return;
#endif
    struct rlimit limit;
    unsigned long maximum = 1UL << 20;
    if (getrlimit(RLIMIT_NOFILE, &limit) == 0 && limit.rlim_cur != RLIM_INFINITY &&
        limit.rlim_cur < (rlim_t)maximum) maximum = (unsigned long)limit.rlim_cur;
    for (unsigned long fd = 3; fd < maximum; fd++) {
        if ((int)fd != keep) (void)close((int)fd);
    }
}

static int sanitize_environment(void) {
    static const char *const values[][2] = {
        {"PATH", "/usr/bin:/bin"}, {"LANG", "C"}, {"HOME", "/nonexistent"},
        {"TERM", "dumb"}, {"PS1", ""}, {"PS2", ""},
        {"PROMPT_COMMAND", ""}, {"HISTFILE", "/dev/null"},
    };
    if (clearenv() != 0) return -1;
    for (size_t index = 0; index < sizeof(values) / sizeof(values[0]); index++) {
        if (setenv(values[index][0], values[index][1], 1) != 0) return -1;
    }
    return 0;
}

static _Noreturn void child_fail(int error_fd) {
    const char marker = 125;
    (void)write_all(error_fd, &marker, 1);
    _exit(125);
}

static _Noreturn void run_child(int pty_mode, int child_fd, int error_fd,
                                const char *cwd, int rule_count, char **rules,
                                const char *program, char **program_argv) {
    char *bash_argv[] = {(char *)program, "--noprofile", "--norc", "-i", NULL};
    int flags = error_fd >= 3 ? fcntl(error_fd, F_GETFD) : -1;
    if (flags < 0 || fcntl(error_fd, F_SETFD, flags | FD_CLOEXEC) < 0) _exit(125);
    if (setsid() < 0) child_fail(error_fd);
    if (pty_mode) {
        if (ioctl(child_fd, TIOCSCTTY, 0) < 0 ||
            dup2(child_fd, STDIN_FILENO) < 0 || dup2(child_fd, STDOUT_FILENO) < 0 ||
            dup2(child_fd, STDERR_FILENO) < 0) child_fail(error_fd);
        if (!isatty(STDIN_FILENO) || tcgetpgrp(STDIN_FILENO) != getpid()) child_fail(error_fd);
    } else {
        int null_fd = open("/dev/null", O_RDONLY | O_CLOEXEC);
        if (null_fd < 0 || dup2(null_fd, STDIN_FILENO) < 0 ||
            dup2(child_fd, STDOUT_FILENO) < 0 || dup2(child_fd, STDERR_FILENO) < 0)
            child_fail(error_fd);
        if (null_fd > 2) (void)close(null_fd);
    }
    if (child_fd > 2) (void)close(child_fd);
    if (guard_enter(cwd) != 0) child_fail(error_fd);
    close_extra_fds(error_fd);
    if (reset_signals(0) < 0 || sanitize_environment() < 0) child_fail(error_fd);
    if (guard_apply(rule_count, rules) != 0) child_fail(error_fd);
    if (pty_mode) execv(program, bash_argv); else execv(program, program_argv);
    child_fail(error_fd);
}

static int status_code(int status) {
    if (WIFEXITED(status)) return WEXITSTATUS(status);
    return WIFSIGNALED(status) ? 128 + WTERMSIG(status) : 125;
}

static int open_channel(int pty_mode, int *data_fd, int *child_fd) {
    if (!pty_mode) {
        int pipes[2];
        if (pipe2(pipes, O_CLOEXEC) < 0) return -1;
        *data_fd = pipes[0];
        *child_fd = pipes[1];
        return 0;
    }
    char name[64];
    struct winsize window = {.ws_row = 24, .ws_col = 80};
    struct termios terminal;
    int master = -1, slave = -1;
    if (openpty(&master, &slave, name, NULL, &window) < 0) return -1;
    if (tcgetattr(slave, &terminal) < 0) goto bad;
    cfmakeraw(&terminal);
    terminal.c_lflag &= ~(tcflag_t)ECHO;
    if (tcsetattr(slave, TCSANOW, &terminal) < 0 ||
        set_cloexec(master) < 0 || set_cloexec(slave) < 0) goto bad;
    *data_fd = master;
    *child_fd = slave;
    return 0;
bad:
    (void)close(master);
    (void)close(slave);
    return -1;
}

struct config {
    int pty_mode;
    const char *cwd;
    const char *program;
    char **rules;
    char **program_argv;
    int rule_count;
};

static int parse_args(int argc, char **argv, struct config *cfg) {
    int sep = -1;
    if (argc < 5) return -1;
    if (strcmp(argv[1], "pty") == 0) cfg->pty_mode = 1;
    else if (strcmp(argv[1], "run") == 0) cfg->pty_mode = 0;
    else return -1;
    for (int index = 3; index < argc; index++) {
        if (strcmp(argv[index], "--") == 0) {
            sep = index;
            break;
        }
    }
    if (sep < 3 || sep + 1 >= argc) return -1;
    cfg->cwd = argv[2];
    cfg->rule_count = sep - 3;
    cfg->rules = cfg->rule_count > 0 ? &argv[3] : NULL;
    cfg->program = argv[sep + 1];
    cfg->program_argv = &argv[sep + 1];
    if (!valid_path(cfg->program) || cfg->rule_count > MAX_RULES) return -1;
    /* guard_apply validates each rule once, against the opened object. */
    if (cfg->pty_mode && strcmp(strrchr(cfg->program, '/') + 1, "bash") != 0) return -1;
    return 0;
}

static int await_exec(pid_t child, int error_fd, int *early_status) {
    int64_t deadline = monotonic_ms() + SETUP_TIMEOUT_MS;
    for (;;) {
        int64_t remaining = deadline - monotonic_ms();
        struct pollfd watched[2] = {{error_fd, POLLIN, 0}, {STDIN_FILENO, 0, 0}};
        if (remaining <= 0) return -1;
        int polled = poll(watched, 2, (int)remaining);
        if (polled < 0) {
            if (errno == EINTR) continue;
            return -1;
        }
        if (polled == 0) return -1;
        if (watched[1].revents & (POLLHUP | POLLERR | POLLNVAL)) return -1;
        if (!(watched[0].revents & (POLLIN | POLLHUP | POLLERR | POLLNVAL))) continue;
        unsigned char marker;
        ssize_t got;
        do {
            got = read(error_fd, &marker, 1);
        } while (got < 0 && errno == EINTR);
        if (got > 0) return -1;
        if (got < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
            if (watched[0].revents & POLLHUP) return -1;
            continue;
        }
        if (got < 0) return -1;
        int status;
        pid_t waited;
        do {
            waited = waitpid(child, &status, WNOHANG);
        } while (waited < 0 && errno == EINTR);
        if (waited == 0) return 0;
        if (waited == child && WIFEXITED(status) && WEXITSTATUS(status) != 125) {
            *early_status = status_code(status);
            return 1;
        }
        return -1;
    }
}

struct relay {
    int data_fd, pty, data_eof, host_eof;
    unsigned char input[IO_SIZE], output[IO_SIZE];
    size_t input_offset, input_length, output_offset, output_length;
};

static int write_pending(int fd, const unsigned char *buffer, size_t *offset, size_t *length) {
    while (*offset < *length) {
        ssize_t written = write(fd, buffer + *offset, *length - *offset);
        if (written > 0) {
            *offset += (size_t)written;
        } else if (written < 0 && errno == EINTR) {
            continue;
        } else if (written < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
            return 0;
        } else {
            return -1;
        }
    }
    *offset = *length = 0;
    return 0;
}

static void read_data(struct relay *relay) {
    while (relay->output_length < sizeof(relay->output)) {
        ssize_t got = read(relay->data_fd, relay->output + relay->output_length,
                           sizeof(relay->output) - relay->output_length);
        if (got > 0) {
            relay->output_length += (size_t)got;
        } else if (got == 0) {
            relay->data_eof = 1;
            return;
        } else if (errno == EINTR) {
            continue;
        } else if (errno == EAGAIN || errno == EWOULDBLOCK) {
            return;
        } else {
            relay->data_eof = 1;
            return;
        }
    }
}

static void consume_stdin(struct relay *relay, int accept_input) {
    unsigned char sink[256];
    for (;;) {
        int store = accept_input && relay->pty;
        size_t room = sizeof(relay->input) - relay->input_length;
        if (store && room == 0) return;
        ssize_t got = store ? read(STDIN_FILENO, relay->input + relay->input_length, room)
                            : read(STDIN_FILENO, sink, sizeof(sink));
        if (got > 0) {
            if (store) relay->input_length += (size_t)got;
        } else if (got == 0) {
            relay->host_eof = 1;
            return;
        } else if (errno == EINTR) {
            continue;
        } else if (errno == EAGAIN || errno == EWOULDBLOCK) {
            return;
        } else {
            relay->host_eof = 1;
            return;
        }
    }
}

static int relay_once(struct relay *relay, int timeout_ms, int accept_input) {
    struct pollfd watched[3];
    int count = 1, data_index = -1, output_index = -1;
    watched[0] = (struct pollfd){STDIN_FILENO, 0, 0};
    if (!relay->pty || !accept_input || relay->input_length < sizeof(relay->input))
        watched[0].events = POLLIN;
    if (!relay->data_eof) {
        short events = 0;
        if (relay->pty && accept_input && relay->input_length > relay->input_offset)
            events |= POLLOUT;
        if (!relay->pty || relay->output_length < sizeof(relay->output)) events |= POLLIN;
        if (events != 0) {
            data_index = count;
            watched[count++] = (struct pollfd){relay->data_fd, events, 0};
        }
    }
    if (relay->output_length > relay->output_offset) {
        output_index = count;
        watched[count++] = (struct pollfd){STDOUT_FILENO, POLLOUT, 0};
    }
    int polled = poll(watched, (nfds_t)count, timeout_ms);
    if (polled < 0) return errno == EINTR ? 0 : -1;
    if (polled == 0) return 0;
    short events = watched[0].revents;
    if (events & (POLLERR | POLLHUP | POLLNVAL)) {
        relay->host_eof = 1;
        return 0;
    }
    if (events & POLLIN) consume_stdin(relay, accept_input);
    if (data_index >= 0) {
        events = watched[data_index].revents;
        if (accept_input && relay->pty && (events & POLLOUT) &&
            write_pending(relay->data_fd, relay->input, &relay->input_offset,
                          &relay->input_length) < 0) {
            relay->input_offset = relay->input_length = 0;
        }
        if (events & POLLNVAL) relay->data_eof = 1;
        else if (events & (POLLIN | POLLHUP | POLLERR)) read_data(relay);
    }
    if (output_index >= 0) {
        events = watched[output_index].revents;
        if (events & (POLLERR | POLLHUP | POLLNVAL)) return -1;
        if ((events & POLLOUT) &&
            write_pending(STDOUT_FILENO, relay->output, &relay->output_offset,
                          &relay->output_length) < 0) return -1;
    }
    return 0;
}

static int relay_running(struct relay *relay, pid_t child, int *result) {
    for (;;) {
        int status;
        for (;;) {
            pid_t reaped = waitpid(-1, &status, WNOHANG);
            if (reaped > 0) {
                if (reaped == child) {
                    *result = status_code(status);
                    return 0;
                }
                continue;
            }
            if (reaped < 0 && errno == EINTR) continue;
            if (reaped < 0) return -1;
            break;
        }
        if (relay_once(relay, 100, 1) < 0 || relay->host_eof) return -1;
    }
}

static int drain_output(struct relay *relay, int64_t deadline) {
    while (monotonic_ms() < deadline) {
        int64_t left = deadline - monotonic_ms();
        int timeout = (int)(left > 50 ? 50 : left);
        if (relay_once(relay, timeout, 0) < 0) return -1;
        if (relay->host_eof) return -2;
        if (relay->data_eof && relay->output_length == relay->output_offset) return 0;
    }
    return 0;
}

int main(int argc, char **argv) {
    struct config cfg;
    struct relay relay = {0};
    int data_fd = -1, child_fd = -1, errors[2] = {-1, -1};
    int setup_status = 0, result = 0, state, drained;
    pid_t child;

    if (getpid() != 1) return 125;
    if (reset_signals(1) < 0) return 125;
    if (fcntl(STDIN_FILENO, F_GETFD) < 0 || fcntl(STDOUT_FILENO, F_GETFD) < 0 ||
        fcntl(STDERR_FILENO, F_GETFD) < 0) return 125;
    if (parse_args(argc, argv, &cfg) < 0) finish(125);
    if (open_channel(cfg.pty_mode, &data_fd, &child_fd) < 0) finish(125);
    if (pipe2(errors, O_CLOEXEC) < 0) finish(125);
    if (set_nonblocking(STDIN_FILENO) < 0 || set_nonblocking(STDOUT_FILENO) < 0 ||
        set_nonblocking(data_fd) < 0 || set_nonblocking(errors[0]) < 0) finish(125);
    child = fork();
    if (child < 0) finish(125);
    if (child == 0) {
        (void)close(data_fd);
        (void)close(errors[0]);
        run_child(cfg.pty_mode, child_fd, errors[1], cfg.cwd, cfg.rule_count,
                  cfg.rules, cfg.program, cfg.program_argv);
    }
    (void)close(child_fd);
    (void)close(errors[1]);
    state = await_exec(child, errors[0], &setup_status);
    (void)close(errors[0]);
    if (state < 0) fail_run();
    if (write_all(STDERR_FILENO, "READY\n", 6) < 0) fail_run();
    relay.data_fd = data_fd;
    relay.pty = cfg.pty_mode;
    if (state == 1) {
        result = setup_status;
    } else if (relay_running(&relay, child, &result) < 0) {
        if (relay.host_eof) finish(130);
        fail_run();
    }
    terminate_all();
    drained = drain_output(&relay, monotonic_ms() + DRAIN_TIMEOUT_MS);
    if (drained == -2) finish(130);
    if (drained < 0) fail_run();
    finish(result);
}
