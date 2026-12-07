#!/usr/bin/env python3
"""Micro-PoC: does a PTY payload keep job control when the launcher forks?

Shape A (nofork): the launcher IS the payload — setsid+TIOCSCTTY once (what
node-pty does), then execve in place. The payload is the session leader.

Shape B (fork): the launcher setsid+TIOCSCTTY, then forks and the child execs
the payload (today's `--confined-exec-stream` shape). The payload is NOT the
session leader; whether job control works depends on the PAYLOAD repairing it
with its own tcsetpgrp.

Run: python3 pty_session_probe.py {nofork|fork}
"""
import fcntl
import json
import os
import pty
import select
import struct
import sys
import termios
import time

MODE = sys.argv[1]
MARK = b'@@@'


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
    os.dup2(slave, 0)
    os.dup2(slave, 1)
    os.dup2(slave, 2)
    if slave > 2:
        os.close(slave)
    if MODE == 'nofork':
        os.execv('/bin/bash', ['bash', '--noprofile', '--norc', '-i'])
    payload = os.fork()
    if payload == 0:
        os.execv('/bin/bash', ['bash', '--noprofile', '--norc', '-i'])
    while True:
        try:
            _, status = os.waitpid(payload, 0)
            break
        except InterruptedError:
            continue
    os._exit(os.waitstatus_to_exitcode(status) & 0xFF)

out = {}
time.sleep(0.5)
os.write(master, b"PS1='P> '\n")
drain(master, b'P> ', 6)

# Who am I, and who owns the terminal? getpid/getpgrp/getsid/tcgetpgrp.
os.write(master, b"python3 -c 'import os;print(\"IDS\",os.getpid(),os.getpgrp(),os.getsid(0),os.tcgetpgrp(0))'; echo IDS_@@@\n")
ids_out = drain(master, b'IDS_@@@', 10).decode(errors='replace')
out['ids_raw'] = ids_out[-400:]
for line in ids_out.splitlines():
    if 'IDS ' in line:
        out['ids'] = line.split()
out['tcgetpgrp_matches_getpgrp'] = bool(out.get('ids')) and out['ids'][2] == out['ids'][4]

# Ctrl-C during a foreground command: does the session survive it?
os.write(master, b"trap 'echo WINCH_@@@' WINCH\n")
drain(master, b'P> ', 4)
os.write(master, b'sleep 30\n')
time.sleep(0.9)
os.write(master, b'\x03')
time.sleep(0.9)
try:
    reaped, _ = os.waitpid(launcher_pid, os.WNOHANG)
    out['launcher_reaped_after_ctrl_c'] = reaped == launcher_pid
except ChildProcessError:
    out['launcher_reaped_after_ctrl_c'] = True
os.write(master, b'echo AFTER_CTRL_C_@@@\n')
after = drain(master, b'AFTER_CTRL_C_@@@', 8)
out['session_survived_ctrl_c'] = b'AFTER_CTRL_C_@@@' in after
out['ctrl_c_tail'] = after.decode(errors='replace')[-400:]

# SIGWINCH: the kernel sends it to the foreground process group.
fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
winch = drain(master, b'WINCH_@@@', 5)
out['winch_delivered'] = b'WINCH_@@@' in winch
out['winch_tail'] = winch.decode(errors='replace')[-200:]
# Second resize after the shell is demonstrably at the prompt again.
os.write(master, b'\n')
time.sleep(0.4)
drain(master, b'P> ', 3)
fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack('HHHH', 44, 132, 0, 0))
winch2 = drain(master, b'WINCH_@@@', 5)
out['winch2_delivered'] = b'WINCH_@@@' in winch2
out['winch2_tail'] = winch2.decode(errors='replace')[-200:]

# Background job + `jobs`.
os.write(master, b'sleep 5 &\n')
time.sleep(0.5)
os.write(master, b'jobs; echo JOBS_@@@\n')
jobs = drain(master, b'JOBS_@@@', 8)
out['jobs_tail'] = jobs.decode(errors='replace')[-300:]
out['jobs_has_running'] = 'Running' in out['jobs_tail'] or 'sleep' in out['jobs_tail']

# Exit: the terminal should end, and the pty child should be reaped.
os.write(master, b'exit\n')
time.sleep(0.8)
try:
    reaped, _ = os.waitpid(launcher_pid, os.WNOHANG)
    out['reaped_after_exit'] = reaped == launcher_pid
except ChildProcessError:
    out['reaped_after_exit'] = True
print(json.dumps(out, indent=2, ensure_ascii=False))
