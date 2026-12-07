#!/usr/bin/env python3
"""Does a bwrap-wrapped PTY payload stay the terminal's owner?

Same harness as pty-session-probe.py, but the payload is bwrap + bash.
Modes:
  bwrap-net   -> bwrap --unshare-net         (netns only; no pidns)
  bwrap-pid   -> bwrap --unshare-pid         (pidns: bwrap must fork)
  bwrap-all   -> bwrap --unshare-all         (netns + pidns + ...)

Prints one JSON line: ids/ids_raw/ctrl_c/jobs/status. The launcher pid is the
pid spawnTerminal would hand the host, so `pid == launcher` means the payload
replaced the launcher in place (single terminal owner).
"""
import fcntl, json, os, pty, select, struct, sys, termios, time

MODE = sys.argv[1]
MARK = b'@@@'
FLAGS = {
    'bwrap-net': ['--unshare-net'],
    'bwrap-pid': ['--unshare-pid'],
    'bwrap-all': ['--unshare-all'],
}[MODE]

def drain(fd, marker=MARK, timeout=8.0):
    buf = b''
    end = time.time() + timeout
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.2)
        if not r:
            continue
        try:
            chunk = os.read(fd, 8192)
        except OSError:
            break
        if not chunk:
            break
        buf += chunk
        if marker in buf:
            break
    return buf

master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 30, 100, 0, 0))
launcher_pid = os.fork()
if launcher_pid == 0:
    os.close(master)
    os.setsid()
    fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
    os.dup2(slave, 0); os.dup2(slave, 1); os.dup2(slave, 2)
    if slave > 2:
        os.close(slave)
    argv = ['bwrap', *FLAGS, '--die-with-parent', '--ro-bind', '/', '/',
            '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp',
            '--', 'bash', '--noprofile', '--norc', '-i']
    os.execv('/usr/bin/bwrap', argv)

out = {'mode': MODE, 'launcher_pid': launcher_pid}
time.sleep(0.6)
os.write(master, b"PS1='P> '\n")
drain(master, b'P> ', 6)

os.write(master, b"python3 -c 'import os;print(\"IDS\",os.getpid(),os.getpgrp(),os.getsid(0),os.tcgetpgrp(0))'; echo 'IDS_''@@@'\n")
ids = drain(master, b'IDS_@@@', 10).decode(errors='replace')
out['ids_raw'] = ids[-300:]

# Ctrl-C must interrupt the running command, not kill the shell.
os.write(master, b"sleep 30; echo AFTER\n")
time.sleep(0.8)
os.write(master, b'\x03')
time.sleep(0.6)
os.write(master, b"echo 'ALIVE_''@@@'\n")
alive = drain(master, b'ALIVE_@@@', 6).decode(errors='replace')
out['ctrl_c'] = alive[-200:]

# Job control: a background job must be visible and reapable.
os.write(master, b"sleep 5 & jobs; echo 'JOBS_''@@@'\n")
jobs = drain(master, b'JOBS_@@@', 8).decode(errors='replace')
out['jobs'] = jobs[-300:]

os.write(master, b"exit\n")
end = time.time() + 4
status = None
while time.time() < end:
    pid, st = os.waitpid(launcher_pid, os.WNOHANG)
    if pid:
        status = st.decode if False else st
        break
    time.sleep(0.05)
out['waited'] = status is not None
print(json.dumps(out))
