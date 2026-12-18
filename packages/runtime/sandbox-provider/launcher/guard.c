#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <linux/audit.h>
#include <linux/capability.h>
#include <linux/filter.h>
#include <linux/landlock.h>
#include <linux/openat2.h>
#include <linux/prctl.h>
#include <linux/sched.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/sysmacros.h>
#include <sys/vfs.h>
#include <unistd.h>
#include <asm/unistd.h>

#ifndef TMPFS_MAGIC
#define TMPFS_MAGIC 0x01021994
#endif
#ifndef LANDLOCK_ACCESS_FS_IOCTL_DEV
#define LANDLOCK_ACCESS_FS_IOCTL_DEV (UINT64_C(1) << 15)
#endif
#ifndef __NR_setxattrat
#define __NR_setxattrat 463
#endif
#ifndef __NR_removexattrat
#define __NR_removexattrat 466
#endif

#define GUARD_MAX_RULES 256
#define GUARD_MAX_SPEC (PATH_MAX + 64)
#define GUARD_CLONE_NAMESPACE_FLAGS \
    (CLONE_NEWNS | CLONE_NEWCGROUP | CLONE_NEWUTS | CLONE_NEWIPC | \
     CLONE_NEWUSER | CLONE_NEWPID | CLONE_NEWNET | CLONE_NEWTIME)
#define GUARD_SECCOMP_ERRNO(value) \
    (SECCOMP_RET_ERRNO | ((uint32_t)(value) & SECCOMP_RET_DATA))
#define GUARD_STMT(code, value) \
    ((struct sock_filter)BPF_STMT((code), (value)))
#define GUARD_JUMP(code, value, on_true, on_false) \
    ((struct sock_filter)BPF_JUMP((code), (value), (on_true), (on_false)))

struct RuleEntry {
    char path[PATH_MAX];
    uint64_t access;
    uintmax_t device;
    uintmax_t inode;
    int fd;
};

static const int forbidden_syscalls[] = {
    __NR_chmod, __NR_fchmod, __NR_fchmodat, __NR_fchmodat2,
    __NR_chown, __NR_fchown, __NR_lchown, __NR_fchownat,
    __NR_utime, __NR_utimes, __NR_futimesat, __NR_utimensat,
    __NR_setxattr, __NR_lsetxattr, __NR_fsetxattr,
    __NR_removexattr, __NR_lremovexattr, __NR_fremovexattr,
    __NR_setxattrat, __NR_removexattrat,
    __NR_link, __NR_linkat, __NR_symlink, __NR_symlinkat,
    __NR_mknod, __NR_mknodat,
    __NR_unshare, __NR_setns, __NR_mount, __NR_umount2,
    __NR_pivot_root, __NR_chroot, __NR_open_tree, __NR_move_mount,
    __NR_fsopen, __NR_fsconfig, __NR_fsmount, __NR_fspick,
    __NR_mount_setattr, __NR_statmount, __NR_listmount,
    __NR_ptrace, __NR_kcmp, __NR_process_vm_readv,
    __NR_process_vm_writev, __NR_process_madvise, __NR_process_mrelease,
    __NR_pidfd_getfd, __NR_io_uring_setup, __NR_io_uring_enter,
    __NR_io_uring_register, __NR_name_to_handle_at, __NR_open_by_handle_at,
    __NR_userfaultfd, __NR_perf_event_open, __NR_bpf,
    __NR_keyctl, __NR_add_key, __NR_request_key, __NR_memfd_secret,
    __NR_fanotify_init, __NR_fanotify_mark,
    __NR_socket, __NR_socketpair, __NR_connect, __NR_bind, __NR_listen,
    __NR_accept, __NR_accept4, __NR_sendto, __NR_recvfrom, __NR_sendmsg,
    __NR_recvmsg, __NR_sendmmsg, __NR_recvmmsg, __NR_shutdown,
    __NR_getsockname, __NR_getpeername, __NR_setsockopt, __NR_getsockopt,
    __NR_reboot, __NR_kexec_load, __NR_kexec_file_load, __NR_init_module,
    __NR_finit_module, __NR_delete_module, __NR_acct, __NR_swapon,
    __NR_swapoff, __NR_sethostname, __NR_setdomainname, __NR_settimeofday,
    __NR_adjtimex, __NR_clock_settime, __NR_clock_adjtime, __NR_syslog,
    __NR_iopl, __NR_ioperm, __NR_vhangup, __NR_quotactl, __NR_quotactl_fd
};

static int literal_path(const char *path)
{
    size_t length = strlen(path);
    if (length < 2 || length >= PATH_MAX || path[0] != '/' ||
        path[length - 1] == '/')
        return 0;
    for (const char *segment = path + 1; ; ) {
        const char *slash = strchr(segment, '/');
        size_t span = slash ? (size_t)(slash - segment) : strlen(segment);
        if (span == 0 || (span == 1 && segment[0] == '.') ||
            (span == 2 && segment[0] == '.' && segment[1] == '.'))
            return 0;
        if (!slash)
            return 1;
        segment = slash + 1;
    }
}

static int parse_uintmax(const char *text, const char **next, uintmax_t *value)
{
    const char *cursor = text;
    uintmax_t result = 0;
    if (*cursor < '0' || *cursor > '9')
        return -1;
    if (*cursor == '0') {
        if (cursor[1] != ':')
            return -1;
        cursor++;
    } else {
        do {
            uintmax_t digit = (uintmax_t)(*cursor - '0');
            if (result > (UINTMAX_MAX - digit) / 10U)
                return -1;
            result = result * 10U + digit;
            cursor++;
        } while (*cursor >= '0' && *cursor <= '9');
        if (*cursor != ':')
            return -1;
    }
    *next = cursor;
    *value = result;
    return 0;
}

static int parse_rule(const char *spec, char *access, char *kind,
                      uintmax_t *device, uintmax_t *inode, const char **path)
{
    const char *cursor;
    size_t length;
    if (!spec)
        return -1;
    length = strnlen(spec, (size_t)GUARD_MAX_SPEC);
    if (length < (size_t)10 || length >= (size_t)GUARD_MAX_SPEC)
        return -1;
    if ((spec[0] != 'r' && spec[0] != 'w' && spec[0] != 'x') ||
        spec[1] != ':' || (spec[2] != 'f' && spec[2] != 'd') ||
        spec[3] != ':')
        return -1;
    cursor = spec + 4;
    if (parse_uintmax(cursor, &cursor, device) != 0)
        return -1;
    cursor++;
    if (parse_uintmax(cursor, &cursor, inode) != 0)
        return -1;
    cursor++;
    if (!literal_path(cursor))
        return -1;
    *access = spec[0];
    *kind = spec[2];
    *path = cursor;
    return 0;
}

static int parse_cwd(const char *spec, char *kind, uintmax_t *device,
                     uintmax_t *inode, const char **path)
{
    const char *cursor;
    size_t length;
    if (!spec)
        return -1;
    length = strnlen(spec, (size_t)GUARD_MAX_SPEC);
    if (length < (size_t)10 || length >= (size_t)GUARD_MAX_SPEC)
        return -1;
    if (spec[0] != 'c' || spec[1] != ':' ||
        (spec[2] != 'd' && spec[2] != 'v') || spec[3] != ':')
        return -1;
    cursor = spec + 4;
    if (parse_uintmax(cursor, &cursor, device) != 0)
        return -1;
    cursor++;
    if (parse_uintmax(cursor, &cursor, inode) != 0)
        return -1;
    cursor++;
    if (!literal_path(cursor))
        return -1;
    *kind = spec[2];
    *path = cursor;
    return 0;
}

static int denied_path(const char *path)
{
    if (!strcmp(path, "/proc") || !strncmp(path, "/proc/", 6))
        return 1;
    if (!strcmp(path, "/sys") || !strncmp(path, "/sys/", 5))
        return 1;
    if (!strcmp(path, "/dev"))
        return 1;
    if (!strncmp(path, "/dev/", 5))
        return strcmp(path, "/dev/null") != 0 && strcmp(path, "/dev/tty") != 0;
    return 0;
}

static int open_checked(const char *path, struct stat *info)
{
    char resolved[PATH_MAX];
    struct open_how how = {
        .flags = O_PATH | O_CLOEXEC | O_NOFOLLOW,
        .mode = 0,
        .resolve = RESOLVE_NO_SYMLINKS
    };
    int fd;
    if (!literal_path(path) || denied_path(path))
        return -1;
    if (!realpath(path, resolved) || strcmp(resolved, path) != 0)
        return -1;
    fd = (int)syscall(__NR_openat2, AT_FDCWD, path, &how, sizeof(how));
    if (fd < 0)
        return -1;
    if (fstat(fd, info) != 0) {
        close(fd);
        return -1;
    }
    return fd;
}

static int matches_identity(char kind, uintmax_t device, uintmax_t inode,
                            const struct stat *info)
{
    if ((uintmax_t)info->st_dev != device ||
        (uintmax_t)info->st_ino != inode)
        return 0;
    if (kind == 'f')
        return S_ISREG(info->st_mode) ? 1 : 0;
    if (kind == 'd')
        return S_ISDIR(info->st_mode) ? 1 : 0;
    return 0;
}

static int synthetic_cwd(int fd, const struct stat *info)
{
    struct statfs fs;
    struct stat root, parent;
    if (statfs("/", &fs) != 0 || fs.f_type != TMPFS_MAGIC)
        return -1;
    if (stat("/", &root) != 0 || !S_ISDIR(root.st_mode) ||
        !S_ISDIR(info->st_mode) || info->st_dev != root.st_dev)
        return -1;
    if (fstatat(fd, "..", &parent, 0) != 0 ||
        !S_ISDIR(parent.st_mode) || parent.st_dev != root.st_dev)
        return -1;
    return 0;
}

int guard_enter(const char *cwd)
{
    char kind;
    uintmax_t device, inode;
    const char *path;
    struct stat info;
    int fd, status = -1;
    if (parse_cwd(cwd, &kind, &device, &inode, &path) != 0)
        return -1;
    if (kind == 'v' && (device != 0 || inode != 0))
        return -1;
    fd = open_checked(path, &info);
    if (fd < 0)
        return -1;
    if (kind == 'd') {
        if (matches_identity('d', device, inode, &info))
            status = 0;
    } else if (synthetic_cwd(fd, &info) == 0) {
        status = 0;
    }
    if (status == 0 && fchdir(fd) != 0)
        status = -1;
    close(fd);
    return status;
}

static int rule_access(char tag, const char *path, const struct stat *info,
                       int ioctl_handled, uint64_t *access)
{
    uint64_t allow;
    int tty = strcmp(path, "/dev/tty") == 0;
    if (tty || strcmp(path, "/dev/null") == 0) {
        dev_t expected = tty ? makedev(5, 0) : makedev(1, 3);
        if (!S_ISCHR(info->st_mode) || info->st_rdev != expected)
            return -1;
        if (tag == 'r')
            allow = LANDLOCK_ACCESS_FS_READ_FILE;
        else if (tag == 'w')
            allow = LANDLOCK_ACCESS_FS_WRITE_FILE |
                    LANDLOCK_ACCESS_FS_TRUNCATE;
        else
            return -1;
        if (tty && ioctl_handled)
            allow |= LANDLOCK_ACCESS_FS_IOCTL_DEV;
    } else if (S_ISREG(info->st_mode)) {
        if (tag == 'r')
            allow = LANDLOCK_ACCESS_FS_READ_FILE;
        else if (tag == 'w')
            allow = LANDLOCK_ACCESS_FS_WRITE_FILE |
                    LANDLOCK_ACCESS_FS_TRUNCATE;
        else if (tag == 'x')
            allow = LANDLOCK_ACCESS_FS_EXECUTE;
        else
            return -1;
    } else if (S_ISDIR(info->st_mode)) {
        if (tag == 'r')
            allow = LANDLOCK_ACCESS_FS_READ_FILE |
                    LANDLOCK_ACCESS_FS_READ_DIR;
        else if (tag == 'w')
            allow = LANDLOCK_ACCESS_FS_WRITE_FILE |
                    LANDLOCK_ACCESS_FS_TRUNCATE |
                    LANDLOCK_ACCESS_FS_REMOVE_DIR |
                    LANDLOCK_ACCESS_FS_REMOVE_FILE |
                    LANDLOCK_ACCESS_FS_MAKE_DIR |
                    LANDLOCK_ACCESS_FS_MAKE_REG |
                    LANDLOCK_ACCESS_FS_REFER;
        else
            return -1;
    } else {
        return -1;
    }
    *access = allow;
    return 0;
}

static int setup_privs(void)
{
    struct __user_cap_header_struct header = { _LINUX_CAPABILITY_VERSION_3, 0 };
    struct __user_cap_data_struct data[2] = {{0}, {0}};
    if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0)
        return -1;
    if (prctl(PR_CAP_AMBIENT, PR_CAP_AMBIENT_CLEAR_ALL, 0, 0, 0) != 0)
        return -1;
    if (syscall(__NR_capset, &header, data) != 0)
        return -1;
    return 0;
}

static int create_landlock(int *ioctl_handled)
{
    struct landlock_ruleset_attr attr = {0};
    uint64_t fs;
    long abi, fd;
    abi = syscall(__NR_landlock_create_ruleset, NULL, 0UL,
                  LANDLOCK_CREATE_RULESET_VERSION);
    // Handle the rights explicitly requested below on all compatible ABIs.
    if (abi < 3)
        return -1;
    fs = LANDLOCK_ACCESS_FS_EXECUTE | LANDLOCK_ACCESS_FS_WRITE_FILE |
         LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_READ_DIR |
         LANDLOCK_ACCESS_FS_REMOVE_DIR | LANDLOCK_ACCESS_FS_REMOVE_FILE |
         LANDLOCK_ACCESS_FS_MAKE_CHAR | LANDLOCK_ACCESS_FS_MAKE_DIR |
         LANDLOCK_ACCESS_FS_MAKE_REG | LANDLOCK_ACCESS_FS_MAKE_SOCK |
         LANDLOCK_ACCESS_FS_MAKE_FIFO | LANDLOCK_ACCESS_FS_MAKE_BLOCK |
         LANDLOCK_ACCESS_FS_MAKE_SYM | LANDLOCK_ACCESS_FS_REFER |
         LANDLOCK_ACCESS_FS_TRUNCATE;
    if (abi >= 5)
        fs |= LANDLOCK_ACCESS_FS_IOCTL_DEV;
    attr.handled_access_fs = fs;
#if defined(LANDLOCK_ACCESS_NET_BIND_TCP) && \
    defined(LANDLOCK_ACCESS_NET_CONNECT_TCP)
    if (abi >= 4)
        attr.handled_access_net = LANDLOCK_ACCESS_NET_BIND_TCP |
                                  LANDLOCK_ACCESS_NET_CONNECT_TCP;
#endif
    fd = syscall(__NR_landlock_create_ruleset, &attr, sizeof(attr), 0UL);
    if (fd < 0)
        return -1;
    *ioctl_handled = abi >= 5;
    return (int)fd;
}

static int apply_seccomp(void)
{
    const size_t forbidden_count =
        sizeof(forbidden_syscalls) / sizeof(forbidden_syscalls[0]);
    struct sock_filter filter[15 + 2 * (sizeof(forbidden_syscalls) /
                                        sizeof(forbidden_syscalls[0]))];
    struct sock_fprog program;
    size_t count = 0;
    filter[count++] = GUARD_STMT(BPF_LD | BPF_W | BPF_ABS,
                                 (uint32_t)offsetof(struct seccomp_data, arch));
    filter[count++] = GUARD_JUMP(BPF_JMP | BPF_JEQ | BPF_K,
                                 AUDIT_ARCH_X86_64, 1, 0);
    filter[count++] = GUARD_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS);
    filter[count++] = GUARD_STMT(BPF_LD | BPF_W | BPF_ABS,
                                 (uint32_t)offsetof(struct seccomp_data, nr));
    filter[count++] = GUARD_JUMP(BPF_JMP | BPF_JGE | BPF_K,
                                 __X32_SYSCALL_BIT, 0, 1);
    filter[count++] = GUARD_STMT(BPF_RET | BPF_K,
                                 GUARD_SECCOMP_ERRNO(EPERM));
    filter[count++] = GUARD_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_clone, 0, 5);
    filter[count++] = GUARD_STMT(BPF_LD | BPF_W | BPF_ABS,
                                 (uint32_t)offsetof(struct seccomp_data, args[0]));
    filter[count++] = GUARD_STMT(BPF_ALU | BPF_AND | BPF_K,
                                 GUARD_CLONE_NAMESPACE_FLAGS);
    filter[count++] = GUARD_JUMP(BPF_JMP | BPF_JEQ | BPF_K, 0, 1, 0);
    filter[count++] = GUARD_STMT(BPF_RET | BPF_K,
                                 GUARD_SECCOMP_ERRNO(EPERM));
    filter[count++] = GUARD_STMT(BPF_LD | BPF_W | BPF_ABS,
                                 (uint32_t)offsetof(struct seccomp_data, nr));
    filter[count++] = GUARD_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_clone3, 0, 1);
    filter[count++] = GUARD_STMT(BPF_RET | BPF_K,
                                 GUARD_SECCOMP_ERRNO(ENOSYS));
    for (size_t i = 0; i < forbidden_count; i++) {
        filter[count++] = GUARD_JUMP(BPF_JMP | BPF_JEQ | BPF_K,
                                     (uint32_t)forbidden_syscalls[i], 0, 1);
        filter[count++] = GUARD_STMT(BPF_RET | BPF_K,
                                     GUARD_SECCOMP_ERRNO(EPERM));
    }
    filter[count++] = GUARD_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW);
    program.len = (unsigned short)count;
    program.filter = filter;
    return prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program) == 0 ? 0 : -1;
}

int guard_apply(int n, char **rules)
{
    struct RuleEntry *entries;
    int ruleset = -1;
    int ioctl_handled = 0;
    int status = -1;
    size_t count = 0;
    if (n < 0 || n > GUARD_MAX_RULES || (n > 0 && !rules))
        return -1;
    if (setup_privs() != 0)
        return -1;
    ruleset = create_landlock(&ioctl_handled);
    if (ruleset < 0)
        return -1;
    entries = calloc(n > 0 ? (size_t)n : 1, sizeof(*entries));
    if (!entries) {
        close(ruleset);
        return -1;
    }
    for (int index = 0; index < n; index++) {
        const char *spec = rules[index];
        const char *path;
        char tag, kind;
        uintmax_t device, inode;
        struct stat info;
        uint64_t access;
        size_t found = count;
        int fd;
        if (parse_rule(spec, &tag, &kind, &device, &inode, &path) != 0)
            goto done;
        fd = open_checked(path, &info);
        if (fd < 0)
            goto done;
        if (!matches_identity(kind, device, inode, &info)) {
            close(fd);
            goto done;
        }
        if (rule_access(tag, path, &info, ioctl_handled, &access) != 0) {
            close(fd);
            goto done;
        }
        for (size_t i = 0; i < count; i++) {
            if (!strcmp(entries[i].path, path)) {
                if (entries[i].device != (uintmax_t)info.st_dev ||
                    entries[i].inode != (uintmax_t)info.st_ino) {
                    close(fd);
                    goto done;
                }
                found = i;
                break;
            }
            if (entries[i].device == (uintmax_t)info.st_dev &&
                entries[i].inode == (uintmax_t)info.st_ino) {
                close(fd);
                goto done;
            }
        }
        if (found < count) {
            close(fd);
            entries[found].access |= access;
        } else {
            memcpy(entries[count].path, path, strlen(path) + 1);
            entries[count].access = access;
            entries[count].device = (uintmax_t)info.st_dev;
            entries[count].inode = (uintmax_t)info.st_ino;
            entries[count].fd = fd;
            count++;
        }
    }
    for (size_t i = 0; i < count; i++) {
        struct landlock_path_beneath_attr rule = {
            .allowed_access = entries[i].access,
            .parent_fd = entries[i].fd
        };
        if (syscall(__NR_landlock_add_rule, ruleset,
                    LANDLOCK_RULE_PATH_BENEATH, &rule, 0UL) != 0)
            goto done;
        close(entries[i].fd);
        entries[i].fd = -1;
    }
    if (syscall(__NR_landlock_restrict_self, ruleset, 0UL) != 0)
        goto done;
    status = 0;
done:
    for (size_t i = 0; i < count; i++) {
        if (entries[i].fd >= 0)
            close(entries[i].fd);
    }
    free(entries);
    close(ruleset);
    if (status == 0 && apply_seccomp() != 0)
        status = -1;
    return status;
}
