"""PID namespace init for a single governed terminal. No user code before the launcher."""
import fcntl
import json
import os
import select
import signal
import socket
import sys


def main():
    if os.getpid() != 1 or not os.isatty(0):
        raise RuntimeError("governed terminal requires a private PID namespace and a PTY")
    launcher, policy, *argv = sys.argv[1:]
    rules = json.loads(policy)
    control = None
    name = rules.pop("stopSocket", None)
    if name:
        control = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        control.connect("\0" + name)
    keep = ("TERM", "PAGER", "GIT_PAGER", "DSH_SHELL", "DSH_SESSION_ID",
            "DSH_PTY_SESSION_ID", "PS1", "PROMPT_COMMAND", "LANG", "LC_ALL",
            "BASH_SILENCE_DEPRECATION_WARNING", "HOME", "USER", "SHELL")
    rules["env"] = [(key, os.environ[key]) for key in keep if key in os.environ]
    rules["env"].append(("PATH", "/usr/local/bin:/usr/bin:/bin"))
    fd = os.memfd_create("pty-policy", os.MFD_ALLOW_SEALING)
    os.write(fd, json.dumps(rules).encode())
    fcntl.fcntl(fd, fcntl.F_ADD_SEALS, fcntl.F_SEAL_WRITE | fcntl.F_SEAL_GROW |
                fcntl.F_SEAL_SHRINK | fcntl.F_SEAL_SEAL)
    reader, writer = os.pipe()
    pid = os.fork()
    if pid == 0:
        os.close(reader)
        if control is not None:
            control.close()
        os.set_inheritable(writer, True)
        os.setpgid(0, 0)
        signal.signal(signal.SIGTTOU, signal.SIG_IGN)
        os.tcsetpgrp(0, os.getpgrp())
        signal.signal(signal.SIGTTOU, signal.SIG_DFL)
        os.execv(sys.executable, [sys.executable, "-I", "-B", "-S", launcher, "--pty-exec",
                 "--policy", f"/proc/self/fd/{fd}", "--ready-fd", str(writer), "--", *argv])
    os.close(writer)
    os.close(fd)
    if not select.select([reader], [], [], 10)[0]:
        raise RuntimeError("sandbox did not acknowledge PTY startup")
    with os.fdopen(reader) as pipe:
        status = json.loads(pipe.readline(8192))
    if (status.get("ready") is not True or status.get("backend") != rules["backend"]
            or (rules.get("require_landlock") and not status.get("landlock"))
            or (rules.get("network") == "deny" and not status.get("network", {}).get("applied"))):
        raise RuntimeError(f"sandbox refused PTY: {status}")
    # Exit of namespace init also terminates unobserved grandchildren, including
    # commands which detached into a fresh session or process group.
    if control is None:
        while True:
            child, status = os.wait()
            if child == pid:
                return os.waitstatus_to_exitcode(status)

    def reap(*_):
        while True:
            child, status = os.waitpid(-1, os.WNOHANG)
            if not child:
                return
            if child == pid:
                code = os.waitstatus_to_exitcode(status)
                os._exit(code if code >= 0 else 128 - code)

    signal.signal(signal.SIGCHLD, reap)
    reap()
    # The parent closes its socket on revocation or host shutdown. Exiting
    # namespace init lets the kernel kill even independently detached jobs.
    control.recv(1)
    os._exit(0)


if __name__ == "__main__":
    sys.exit(main())
