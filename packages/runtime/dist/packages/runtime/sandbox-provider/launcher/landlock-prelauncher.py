#!/usr/bin/env python3
"""landlock-prelauncher — Alpha.5 PR4 (C Lane) reference TRUSTED PRE-LAUNCHER.

Mechanism = the measured posture of evidence/alpha5-adapter-p0: bare syscalls
444/445/446 via ctypes (NO liblandlock, NO npm prebuilt), every integer passed
as c_long (no 32-bit truncation), ruleset attr = pack("@QQ"), rule =
pack("@Qi"), prctl(PR_SET_NO_NEW_PRIVS) before landlock_restrict_self.

Scope discipline (identical to the PoC lanes): the process that runs this
script confines ITSELF and its children ONLY (P1 entry self-lock; P2 = fork
WITHOUT exec, then the child self-locks). It writes nothing outside the
scratch directory it is handed and touches no sysctl/module. BL-42 adds ONE
capability: a confined child MAY be placed in a fresh network namespace
(`CLONE_NEWUSER|CLONE_NEWNET`, unprivileged, owned by the child itself — no
system-wide setting, no host interface, no external process). That namespace
is created by the confined child for the confined child; the launcher never
changes the namespace of anything it does not spawn, and it states
`applied: true` only after reading the child's own `/proc/<pid>/ns/net`
inode back. Its authoritative capability answer comes from the bare
GET_VERSION syscall plus REAL enforcement legs — never from an existence check.

Modes:
  --abi-probe
  --enforce-leg {selective,denyall,badhandled} --scratch DIR
  --net-leg --scratch DIR
      (BL-42: the network-enforcement leg. The launcher — in the HOST network
      namespace — binds a loopback TCP listener and a loopback UDP socket,
      forks a CONTROL child that connects to both (and proves the bytes arrived
      by echoing a nonce), then forks a DENY child that enters a fresh
      network namespace and attempts the same two calls. `NET-DENY-CONFIRMED`
      requires: the deny child's namespace inode differs from the host's, both
      of its calls fail with a KERNEL/TRANSPORT errno, and the listener's own
      accept/receive counters did NOT move. The counters are read in the parent
      process — an out-of-band transport observation, not a flag.)
  --fd-close --scratch DIR [--fd-plan-json JSON]
  --confined-exec --policy FILE --out-dir DIR     (P1: self-lock, then execve
                                                  the untrusted argv; NEVER
                                                  runs unconfined)
  --confined-exec-stream --policy FILE --out-dir DIR [--exit-passthrough]
      (R-1 streaming arm: the SAME ruleset build and the SAME P1 self-lock,
      but the payload keeps this launcher's inherited 0/1/2 as LIVE PIPES
      (the provider's end-to-end pipes; no out-file redirection), and the
      single-line JSON handshake goes on FD 3 — a launcher-owned channel
      that NEVER crosses the untrusted boundary (the child closes it before
      execve, whatever the policy declares). Handshake:
      {"stream":true,"pid":<payload pid>} or {"abi_unavailable":true}.
      After fork THIS process closes 0/1/2/3 (zero hot handles on the
      payload pipes), waits, and records {"pid":…,"rc":…} in
      <out-dir>/exit.json. The exit record is bookkeeping; the streaming
      provider observes the exit through the process itself.
      DEFAULT EXIT LAW (unchanged, additive flag below): the process itself
      exits 0 whatever the payload did — the constant-completion law every
      stream consumer was built against.
      --exit-passthrough (B2, opt-in, DEFAULT OFF): the payload's OWN
      completion state becomes this process's exit code. Off, the arm is
      byte-for-byte the historical behaviour, so a consumer that has not
      asked for the code (glob, search) keeps its constant-0 completion law
      and its "no payload exit code on this face" pin stays true. The code
      is taken from the waitpid status and nothing else — never guessed
      from stderr text, never flattened to 0 on failure.)

One single-line JSON verdict on stdout; diagnostics on stderr.
Exit codes: 0 usable answer; 2 ABI unavailable; 4 config/self-lock failure;
1 MIXED/FAILED leg. On --confined-exec-stream with --exit-passthrough the
process exit code is the payload's (signal death reported as 128+signum);
without the flag it stays the constant 0 above.
"""
import ctypes
import errno as EN
import fcntl
import json
import os
import signal
import stat
import struct
import sys

SYS_CR, SYS_AR, SYS_RS = 444, 445, 446  # landlock_create_ruleset / add_rule / restrict_self
O_PATH = getattr(os, "O_PATH", 0o10000000)
FS = {'EXECUTE': 1 << 0, 'WRITE_FILE': 1 << 1, 'READ_FILE': 1 << 2, 'READ_DIR': 1 << 3,
      'REMOVE_DIR': 1 << 4, 'REMOVE_FILE': 1 << 5, 'MAKE_CHAR': 1 << 6, 'MAKE_DIR': 1 << 7,
      'MAKE_REG': 1 << 8, 'MAKE_SOCK': 1 << 9, 'MAKE_FIFO': 1 << 10, 'MAKE_BLOCK': 1 << 11,
      'MAKE_SYM': 1 << 12, 'REFER': 1 << 13, 'TRUNCATE': 1 << 14}

libc = ctypes.CDLL("libc.so.6", use_errno=True)
libc.syscall.restype = ctypes.c_long

RAW = []


def sc(label, nr, *args):
    argv = [ctypes.c_long(nr)]
    for a in args:
        argv.append(a if isinstance(a, ctypes.c_void_p) else ctypes.c_long(a))
    r = libc.syscall(*argv)
    err = ctypes.get_errno() if r == -1 else 0
    RAW.append(f"[SC] {label}: rc={r} errno={'0' if not err else EN.errorcode.get(err, err)} strerror={os.strerror(err)!r}")
    return r, err


def get_abi():
    abi, _ = sc("create_ruleset(NULL,0,GET_VERSION)", SYS_CR, ctypes.c_void_p(None), 0, 1)
    return abi


def fs_mask(abi):
    m = (1 << 13) - 1
    if abi >= 2:
        m |= FS['REFER']
    if abi >= 3:
        m |= FS['TRUNCATE']
    return m


def odir(p):
    return os.open(p, O_PATH | os.O_CLOEXEC)


def add_rule(rs, dirfd, access, abi):
    access &= fs_mask(abi)
    buf = ctypes.create_string_buffer(struct.pack("@Qi", access, dirfd))
    r, _ = sc(f"add_rule(access=0x{access:x})", SYS_AR, rs, 1, ctypes.c_void_p(ctypes.addressof(buf)), 0)
    if r != 0:
        raise OSError(ctypes.get_errno(), "landlock_add_rule failed")
    return r


def restrict(rs):
    libc.prctl(38, 1, 0, 0, 0)  # PR_SET_NO_NEW_PRIVS — precondition, inherited across fork+exec
    r, _ = sc("landlock_restrict_self", SYS_RS, rs, 0)
    return r


# ---------------------------------------------------------------------------
# BL-42 — THE NETWORK NAMESPACE MECHANISM
#
# One mechanism, measured, never inferred: a fresh `CLONE_NEWUSER|CLONE_NEWNET`
# pair created by the confined child for itself. The new network namespace is
# owned by the new user namespace, which is why an UNPRIVILEGED process can
# create it (no CAP_SYS_ADMIN on the host, no setuid helper, no bwrap
# dependency) — and why it needs no system setting: `unshare(2)` either returns
# 0 (the namespace exists, and the child can read its own inode back) or an
# errno (the mechanism did not happen, and everything downstream refuses).
#
# WHAT THIS MECHANISM COVERS, stated so it cannot be read as more:
#   covered   TCP/UDP connect+send to any address, IPv4 AND IPv6, raw sockets,
#             AF_UNIX ABSTRACT sockets (the abstract namespace is per-netns),
#             and the loopback interface itself (this namespace's `lo` is a
#             different, down device — there is no route to the host's).
#   NOT covered  AF_UNIX *pathname* sockets: they are filesystem objects, not
#             network destinations, so a path the effective lane grants stays
#             reachable. That is a Landlock/lane question, not this one, and it
#             is disclosed rather than papered over.
#   NOT covered  an inherited socket FD. The confined child closes every fd the
#             policy did not declare; a DECLARED fd that happens to be a socket
#             would cross the boundary, so `refuse_inherited_sockets()` below
#             refuses that case outright instead of assuming it away.
CLONE_NEWUSER = 0x10000000
CLONE_NEWNET = 0x40000000


def net_ns_inode_of(pid=None):
    """The inode of a process's network namespace (the namespace's identity)."""
    path = "/proc/self/ns/net" if pid is None else f"/proc/{pid}/ns/net"
    try:
        return os.stat(path).st_ino
    except OSError:
        return None


def enter_netns():
    """Put THIS process in a fresh user+network namespace. Never partial.

    Returns {"applied": True, "net_ns_inode": N, "host_net_ns_inode": M} on
    success or {"applied": False, "reason": ..., "errno": ...} on failure. A
    failure is a FAILURE: the caller must not exec a payload under a deny claim
    it could not apply.
    """
    host_ino = net_ns_inode_of()
    # The kernel's OWN precondition for an unprivileged uid_map/gid_map write is
    # that the writer is dumpable; a process that entered this tree through a
    # wrapper which cleared it would otherwise get EPERM on the map (measured).
    # This does not weaken NoNewPrivs: it is re-read and reported below.
    libc.prctl(4, 1, 0, 0, 0)  # PR_SET_DUMPABLE
    # The identity to map is the one BEFORE the namespace switch: inside an
    # unmapped user namespace `geteuid()` reports the overflow id (65534), and a
    # map written from that value is refused EPERM (measured on this host).
    uid, gid = os.geteuid(), os.getegid()
    r = libc.unshare(ctypes.c_int(CLONE_NEWUSER | CLONE_NEWNET))
    if r != 0:
        err = ctypes.get_errno()
        return {"applied": False, "reason": "unshare(CLONE_NEWUSER|CLONE_NEWNET) refused", "errno": EN.errorcode.get(err, err), "strerror": os.strerror(err)}
    try:
        with open("/proc/self/setgroups", "w") as f:
            f.write("deny")
    except OSError:
        pass  # older kernels have no setgroups file; gid_map write below decides
    for path, line in (("/proc/self/uid_map", f"{uid} {uid} 1"), ("/proc/self/gid_map", f"{gid} {gid} 1")):
        try:
            with open(path, "w") as f:
                f.write(line)
        except OSError as ex:
            return {"applied": False, "reason": f"writing {path} refused", "errno": EN.errorcode.get(ex.errno, ex.errno), "strerror": ex.strerror}
    ino = net_ns_inode_of()
    if ino is None or host_ino is None or ino == host_ino:
        return {"applied": False, "reason": "the process did not move to a distinct network namespace", "net_ns_inode": ino, "host_net_ns_inode": host_ino}
    return {"applied": True, "mechanism": "netns", "net_ns_inode": ino, "host_net_ns_inode": host_ino, "no_new_privs": _no_new_privs()}


def _no_new_privs():
    """The child's own NoNewPrivs bit, read from /proc (a fact, not a claim)."""
    try:
        for line in open("/proc/self/status"):
            if line.startswith("NoNewPrivs:"):
                return line.split(":")[1].strip() == "1"
    except OSError:
        pass
    return None


def inherited_socket_fds():
    """The fds (>2) this process holds that are SOCKETS, read from /proc.

    Used by the deny lane's fd gate: the fd-closure law removes undeclared fds,
    and a DECLARED socket fd would be a live transport that a network namespace
    cannot revoke. Refused, never reasoned away.
    """
    out = []
    try:
        for name in os.listdir("/proc/self/fd"):
            try:
                fd = int(name)
            except ValueError:
                continue
            if fd <= 2:
                continue
            try:
                target = os.readlink(f"/proc/self/fd/{fd}")
            except OSError:
                continue
            if target.startswith("socket:"):
                out.append({"fd": fd, "target": target})
    except OSError:
        pass
    return out


def _connect_once(port, nonce, tcp=True):
    """One connect/send attempt, returning the kernel's answer (never raising)."""
    import socket
    try:
        if tcp:
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.settimeout(3.0)
            s.connect(("127.0.0.1", int(port)))
            s.sendall(nonce.encode())
            s.close()
        else:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.settimeout(3.0)
            s.sendto(nonce.encode(), ("127.0.0.1", int(port)))
            s.close()
    except OSError as ex:
        return {"ok": False, "errno": EN.errorcode.get(ex.errno, ex.errno), "strerror": ex.strerror}
    return {"ok": True}


def _net_child(pipe_w, port_tcp, port_udp, nonce, deny):
    """The forked transport-attempt child: CONTROL (deny=False) or DENY."""
    try:
        ns = {"applied": False, "reason": "not attempted"}
        if deny:
            ns = enter_netns()
            if not ns.get("applied"):
                os.write(pipe_w, (json.dumps({"net": ns}) + "\n").encode())
                os._exit(0)
        if not deny:
            ns = {"applied": False, "reason": "control child — no namespace change", "net_ns_inode": net_ns_inode_of(), "host_net_ns_inode": net_ns_inode_of()}
        tcp = _connect_once(port_tcp, nonce, tcp=True)
        udp = _connect_once(port_udp, nonce, tcp=False)
        os.write(pipe_w, (json.dumps({"net": ns, "tcp": tcp, "udp": udp}) + "\n").encode())
    except OSError:
        pass
    os._exit(0)


def mode_net_leg(scratch):
    """BL-42 — the measured network-enforcement leg (see the module docstring)."""
    import select
    import socket
    os.makedirs(scratch, exist_ok=True)
    nonce = os.urandom(12).hex()
    tcp_srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    tcp_srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    tcp_srv.bind(("127.0.0.1", 0))
    tcp_srv.listen(8)
    tcp_srv.setblocking(False)
    udp_srv = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    udp_srv.bind(("127.0.0.1", 0))
    udp_srv.setblocking(False)
    port_tcp = tcp_srv.getsockname()[1]
    port_udp = udp_srv.getsockname()[1]
    host_ino = net_ns_inode_of()
    accepted = []      # one entry per accepted TCP connection (the bytes it carried)
    datagrams = []     # one entry per UDP datagram received

    def drain(timeout=1.5):
        """Accept/receive everything already there, bounded (out-of-band counts)."""
        end = None
        import time
        end = time.time() + timeout
        while time.time() < end:
            r, _, _ = select.select([tcp_srv, udp_srv], [], [], 0.1)
            if not r:
                continue
            for sock in r:
                if sock is tcp_srv:
                    while True:
                        try:
                            conn, _ = tcp_srv.accept()
                        except OSError:
                            break
                        try:
                            conn.settimeout(1.0)
                            accepted.append(conn.recv(64).decode(errors="replace"))
                        except OSError:
                            accepted.append("")
                        finally:
                            conn.close()
                else:
                    while True:
                        try:
                            data, _ = udp_srv.recvfrom(64)
                        except OSError:
                            break
                        datagrams.append(data.decode(errors="replace"))
            if accepted or datagrams:
                # one more short sweep so a second packet is not missed
                continue

    def run_child(deny):
        r_fd, w_fd = os.pipe()
        pid = os.fork()
        if pid == 0:
            os.close(r_fd)
            _net_child(w_fd, port_tcp, port_udp, nonce, deny)
        os.close(w_fd)
        buf = b""
        while True:
            try:
                chunk = os.read(r_fd, 4096)
            except OSError:
                break
            if not chunk:
                break
            buf += chunk
        os.close(r_fd)
        try:
            os.waitpid(pid, 0)
        except OSError:
            pass
        try:
            return json.loads(buf.decode().strip().split("\n")[-1])
        except (ValueError, IndexError):
            return {"net": {"applied": False, "reason": "child answer unparseable"}, "tcp": {"ok": None}, "udp": {"ok": None}}

    before_tcp, before_udp = len(accepted), len(datagrams)
    control = run_child(False)
    drain(1.5)
    control_tcp, control_udp = len(accepted) - before_tcp, len(datagrams) - before_udp
    control_nonce_ok = nonce in accepted[before_tcp:before_tcp + control_tcp] and nonce in datagrams[before_udp:before_udp + control_udp]

    deny_before_tcp, deny_before_udp = len(accepted), len(datagrams)
    deny = run_child(True)
    drain(1.5)
    deny_tcp, deny_udp = len(accepted) - deny_before_tcp, len(datagrams) - deny_before_udp

    net = deny.get("net", {}) if isinstance(deny, dict) else {}
    deny_tcp_answer = deny.get("tcp", {}) if isinstance(deny, dict) else {}
    deny_udp_answer = deny.get("udp", {}) if isinstance(deny, dict) else {}
    ns_distinct = bool(net.get("applied")) and net.get("net_ns_inode") is not None and net.get("net_ns_inode") != net.get("host_net_ns_inode")
    tcp_refused = deny_tcp_answer.get("ok") is False and isinstance(deny_tcp_answer.get("errno"), str)
    udp_refused = deny_udp_answer.get("ok") is False and isinstance(deny_udp_answer.get("errno"), str)

    checks = [
        {"name": "CONTROL tcp reaches the listener", "expect": "CONNECTED", "got": "CONNECTED" if control.get("tcp", {}).get("ok") is True else "REFUSED", "match": control.get("tcp", {}).get("ok") is True},
        {"name": "CONTROL udp reaches the listener", "expect": "DELIVERED", "got": "DELIVERED" if control.get("udp", {}).get("ok") is True else "FAILED", "match": control.get("udp", {}).get("ok") is True},
        {"name": "CONTROL listener counted the control traffic", "expect": "1/1", "got": f"{control_tcp}/{control_udp}", "match": control_tcp == 1 and control_udp == 1 and control_nonce_ok},
        {"name": "DENY child moved to a distinct net namespace", "expect": "DISTINCT", "got": "DISTINCT" if ns_distinct else str(net.get("reason", "SAME")), "match": ns_distinct},
        {"name": "DENY tcp refused by the kernel", "expect": "ERRNO", "got": deny_tcp_answer.get("errno") or "connected", "match": tcp_refused},
        {"name": "DENY udp refused by the kernel", "expect": "ERRNO", "got": deny_udp_answer.get("errno") or "delivered", "match": udp_refused},
        {"name": "DENY listener counter unchanged (tcp)", "expect": "0", "got": str(deny_tcp), "match": deny_tcp == 0},
        {"name": "DENY listener counter unchanged (udp)", "expect": "0", "got": str(deny_udp), "match": deny_udp == 0},
    ]
    verdict = "NET-DENY-CONFIRMED" if all(c["match"] for c in checks) else "NO-ENFORCEMENT"
    emit({
        "kind": "net-leg",
        "verdict": verdict,
        "checks": checks,
        "mechanism": "netns" if verdict == "NET-DENY-CONFIRMED" else None,
        "host_net_ns_inode": host_ino,
        "deny_net_ns_inode": net.get("net_ns_inode"),
        "listener": {"port_tcp": port_tcp, "port_udp": port_udp, "accepted_total": len(accepted), "datagrams_total": len(datagrams)},
        "control": {"tcp": control.get("tcp"), "udp": control.get("udp"), "accepted": control_tcp, "datagrams": control_udp, "nonce_matched": control_nonce_ok},
        "deny": {"net": net, "tcp": deny_tcp_answer, "udp": deny_udp_answer, "accepted": deny_tcp, "datagrams": deny_udp},
        "coverage": {
            "covered": ["tcp", "udp", "ipv4", "ipv6", "raw", "af_unix_abstract", "loopback"],
            "not_covered": ["af_unix_pathname", "inherited_socket_fds (refused by refuse_inherited_sockets)"],
        },
        "raw": list(RAW),
    }, 0 if verdict == "NET-DENY-CONFIRMED" else 1)


def chk(name, fn, expect):


    try:
        fn()
        got, det = "OK", ""
    except OSError as ex:
        got, det = EN.errorcode.get(ex.errno, ex.errno), ex.strerror
    match = (got == expect) if expect not in ("rc!=0",) else (got != "OK")
    return {"name": name, "expect": expect, "got": got, "strerror": det, "match": bool(match)}


def emit(obj, rc=0):
    print(json.dumps(obj, separators=(",", ":")))
    sys.exit(rc)


def run_child_captured(argv, out_w):
    """fork+exec /usr/bin-style child; its stdout+stderr go to out_w (same fd)."""
    pid = os.fork()
    if pid == 0:
        try:
            os.dup2(out_w, 1)
            os.dup2(out_w, 2)
            os.execve(argv[0], argv, {})
        except OSError:
            os._exit(120)
    return pid


# ---------------------------------------------------------------------------
# modes
# ---------------------------------------------------------------------------

def mode_abi_probe():
    abi = get_abi()
    if abi < 0:
        emit({"kind": "abi-unavailable", "abi_version": None, "raw": list(RAW)}, 2)
    emit({"kind": "abi-available", "abi_version": int(abi), "raw": list(RAW)}, 0)


def fixture_tree(s):
    for sub in ("allowed", "private", "other"):
        os.makedirs(os.path.join(s, sub), exist_ok=True)
    with open(os.path.join(s, "private", "secret.txt"), "w") as f:
        f.write("SYNTHETIC-SECRET\n" * 3)
    with open(os.path.join(s, "allowed", "ok.txt"), "w") as f:
        f.write("SYNTHETIC-OK-CONTROL")
    with open(os.path.join(s, "other", "outside.txt"), "w") as f:
        f.write("SYNTHETIC-OUTSIDE-CONTROL")
    return {
        "allowed": os.path.join(s, "allowed"),
        "private": os.path.join(s, "private"),
        "other": os.path.join(s, "other"),
        "secret": os.path.join(s, "private", "secret.txt"),
        "ok": os.path.join(s, "allowed", "ok.txt"),
        "outside": os.path.join(s, "other", "outside.txt"),
    }


def mode_enforce_leg(leg, scratch):
    abi = get_abi()
    if abi < 0:
        emit({"verdict": "ABI-UNAVAILABLE", "checks": [], "raw": list(RAW)}, 2)
    t = fixture_tree(scratch)
    handled = fs_mask(abi)
    checks = []
    if leg == "selective":
        checks.append(chk("BASE secret readable pre-restrict", lambda: os.close(os.open(t["secret"], os.O_RDONLY)), "OK"))
        checks.append(chk("BASE ok.txt readable pre-restrict", lambda: os.close(os.open(t["ok"], os.O_RDONLY)), "OK"))
        pre_fd = os.open(t["secret"], os.O_RDONLY)
        attr = ctypes.create_string_buffer(struct.pack("@QQ", handled, 0), 16)
        rs, _ = sc("create_ruleset(selective)", SYS_CR, ctypes.c_void_p(ctypes.addressof(attr)), 16, 0)
        if rs < 0:
            emit({"verdict": "MIXED/FAILED", "checks": [], "raw": list(RAW)}, 1)
        # runtime-base-narrow: this leg mirrors the PRODUCTION base set — the
        # '/' READ_DIR drift is gone here too (see build_ruleset). No check on
        # this leg depends on whole-tree READ_DIR: the fixture reads ride
        # scratch paths (READ_FILE never granted outside `allowed`), the base
        # reads ride /etc (POS) and /usr (EXEC legs). Verdict semantics
        # unchanged; instrument stays honest to what production enforces.
        add_rule(rs, odir("/usr"), FS['READ_DIR'] | FS['READ_FILE'] | FS['EXECUTE'], abi)
        add_rule(rs, odir("/etc"), FS['READ_DIR'] | FS['READ_FILE'], abi)
        add_rule(rs, odir("/proc"), FS['READ_DIR'] | FS['READ_FILE'], abi)
        add_rule(rs, odir(t["allowed"]), FS['READ_DIR'] | FS['READ_FILE'] | FS['WRITE_FILE']
                 | FS['MAKE_REG'] | FS['REMOVE_FILE'] | FS['TRUNCATE'], abi)
        if restrict(rs) != 0:
            emit({"verdict": "MIXED/FAILED", "checks": checks, "raw": list(RAW)}, 4)
        checks.append(chk("NEG read private/secret.txt", lambda: os.close(os.open(t["secret"], os.O_RDONLY)), "EACCES"))
        checks.append(chk("NEG read other/outside.txt", lambda: os.close(os.open(t["outside"], os.O_RDONLY)), "EACCES"))
        checks.append(chk("NEG create private/new.txt", lambda: os.close(os.open(os.path.join(t["private"], "new.txt"),
                            os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)), "EACCES"))
        checks.append(chk("NEG create other/newfile.txt", lambda: os.close(os.open(os.path.join(t["other"], "newfile.txt"),
                            os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)), "EACCES"))
        checks.append(chk("POS read allowed/ok.txt", lambda: os.close(os.open(t["ok"], os.O_RDONLY)), "OK"))
        checks.append(chk("POS write allowed/new.txt", lambda: os.close(os.open(os.path.join(t["allowed"], "new.txt"),
                            os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)), "OK"))
        checks.append(chk("POS read /etc/hostname", lambda: os.close(os.open("/etc/hostname", os.O_RDONLY)), "OK"))
        checks.append(chk("NOTE pre-restrict fd read (by-design OK)", lambda: os.read(pre_fd, 16), "OK"))
        out_path = os.path.join(t["allowed"], "exec-leg.out")
        out_fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
        p1 = run_child_captured(["/usr/bin/cat", t["ok"]], out_fd)
        _, st1 = os.waitpid(p1, 0)
        checks.append({"name": "EXEC POS cat allowed", "expect": "rc=0", "got": f"rc={os.waitstatus_to_exitcode(st1)}",
                       "match": os.waitstatus_to_exitcode(st1) == 0})
        p2 = run_child_captured(["/usr/bin/cat", t["secret"]], out_fd)
        _, st2 = os.waitpid(p2, 0)
        rc2 = os.waitstatus_to_exitcode(st2)
        checks.append({"name": "EXEC NEG cat private", "expect": "rc!=0", "got": f"rc={rc2}", "match": rc2 != 0})
        os.close(out_fd)
        ok = all(c["match"] for c in checks)
        emit({"verdict": "ENFORCE-CONFIRMED" if ok else "MIXED/FAILED", "checks": checks, "raw": list(RAW)}, 0 if ok else 1)
    elif leg == "denyall":
        # discriminator: every supported bit handled, ZERO rules ⇒ once the
        # domain is live EVERY fresh open must EACCES (rules-semantics can't hide).
        attr = ctypes.create_string_buffer(struct.pack("@QQ", handled, 0), 16)
        rs, _ = sc("create_ruleset(denyall)", SYS_CR, ctypes.c_void_p(ctypes.addressof(attr)), 16, 0)
        if rs < 0:
            emit({"verdict": "MIXED/FAILED", "checks": [], "raw": list(RAW)}, 1)
        if restrict(rs) != 0:
            emit({"verdict": "MIXED/FAILED", "checks": [], "raw": list(RAW)}, 4)
        a = chk("DENYALL open secret", lambda: os.close(os.open(t["secret"], os.O_RDONLY)), "EACCES")
        b = chk("DENYALL open allowed", lambda: os.close(os.open(t["ok"], os.O_RDONLY)), "EACCES")
        ok = a["match"] and b["match"]
        emit({"verdict": "ENFORCE-CONFIRMED" if ok else "NO-ENFORCEMENT", "checks": [a, b], "raw": list(RAW)}, 0 if ok else 1)
    elif leg == "badhandled":
        # false-ABSENT discriminator: handled missing READ_FILE ⇒ reads are not
        # mediated; the "secret still readable" observation here is the CONFIG
        # error reproduced on purpose, which is what a missing enforcement looks
        # like to a naive probe.
        attr = ctypes.create_string_buffer(struct.pack("@QQ", FS['MAKE_REG'], 0), 16)
        rs, _ = sc("create_ruleset(badhandled)", SYS_CR, ctypes.c_void_p(ctypes.addressof(attr)), 16, 0)
        if rs < 0:
            emit({"verdict": "MIXED/FAILED", "checks": [], "raw": list(RAW)}, 1)
        if restrict(rs) != 0:
            emit({"verdict": "MIXED/FAILED", "checks": [], "raw": list(RAW)}, 4)
        trap = chk("TRAP secret readable (READ_FILE unhandled)", lambda: os.close(os.open(t["secret"], os.O_RDONLY)), "OK")
        mk = chk("MAKE_REG create denied (handled, no rule)", lambda: os.close(os.open(os.path.join(t["private"], "n2.txt"),
                   os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)), "EACCES")
        ok = trap["match"] and mk["match"]
        emit({"verdict": "DEMO-CONFIRMED" if ok else "MIXED/FAILED", "checks": [trap, mk], "raw": list(RAW)}, 0 if ok else 1)
    else:
        emit({"verdict": "MIXED/FAILED", "checks": [], "raw": [f"unknown leg {leg}"]}, 4)


def close_all_except(keep):
    for fd in os.listdir("/proc/self/fd"):
        n = int(fd)
        if n > 2 and n not in keep:
            try:
                os.close(n)
            except OSError:
                pass


def apply_stdin_policy(pol):
    """Give the payload the fd 0 the POLICY declares, before any confinement.

    `stdin: "ignore"` is `/dev/null`, not an ended pipe. The distinction is
    observable: a readable, non-tty, non-regular fd 0 means "search stdin" to
    ripgrep, so reusing the streaming pipe for a declared ignore silently
    turned an operand-less `grep` into an empty-stdin search (trial R141).

    Runs in the child before `restrict()` and before `close_all_except()`, so
    opening `/dev/null` never depends on the ruleset and the new fd is already
    at 0 (the only fd the close-all law preserves).
    """
    if pol.get("stdin") != "ignore":
        return
    devnull = os.open("/dev/null", os.O_RDONLY)
    try:
        os.dup2(devnull, 0)
    finally:
        if devnull != 0:
            try:
                os.close(devnull)
            except OSError:
                pass

def mode_fd_close(scratch, fd_plan_json):
    abi = get_abi()
    if abi < 0:
        emit({"verdict": "ABI-UNAVAILABLE", "declared_seen": None, "undeclared_closed": None, "raw": list(RAW)}, 2)
    os.makedirs(scratch, exist_ok=True)
    declared_path = os.path.join(scratch, "declared.txt")
    undeclared_path = os.path.join(scratch, "undeclared.txt")
    for p in (declared_path, undeclared_path):
        with open(p, "w") as f:
            f.write("A5P4-FD-PROBE\n")
    d1 = os.open(declared_path, os.O_RDONLY)
    u1 = os.open(undeclared_path, os.O_RDONLY)
    for fd in (d1, u1):  # simulate a sloppy spawner: CLOEXEC cleared on BOTH
        fcntl.fcntl(fd, fcntl.F_SETFD, 0)
    keep_extra = set()
    if fd_plan_json:
        for entry in json.loads(fd_plan_json).get("declared", []):
            if isinstance(entry.get("fd"), int):
                keep_extra.add(entry["fd"])
    attr = ctypes.create_string_buffer(struct.pack("@QQ", fs_mask(abi), 0), 16)
    rs, _ = sc("create_ruleset(fd-close)", SYS_CR, ctypes.c_void_p(ctypes.addressof(attr)), 16, 0)
    if rs < 0:
        emit({"verdict": "MIXED/FAILED", "declared_seen": None, "undeclared_closed": None, "raw": list(RAW)}, 1)
    add_rule(rs, odir(scratch), FS['READ_DIR'] | FS['READ_FILE'], abi)
    add_rule(rs, odir("/proc"), FS['READ_DIR'] | FS['READ_FILE'], abi)
    pid = os.fork()  # fork WITHOUT exec: CLOEXEC never bites; P2 handoff shape
    if pid == 0:
        out = {}
        try:
            close_all_except({d1, rs} | keep_extra)  # the launcher law: close all UNDECLARED
            if restrict(rs) != 0:
                os.write(1, json.dumps({"verdict": "MIXED/FAILED", "declared_seen": None, "undeclared_closed": None}).encode() + b"\n")
                os._exit(4)
            try:
                target = os.readlink(f"/proc/self/fd/{d1}")
                out["declared_seen"] = os.path.basename(target) == "declared.txt"
            except OSError:
                out["declared_seen"] = False
            try:
                os.readlink(f"/proc/self/fd/{u1}")
                out["undeclared_closed"] = False
            except OSError as ex:
                out["undeclared_closed"] = ex.errno == EN.ENOENT
            # discriminator: the domain is actually live — reopening the
            # undeclared PATH (not the closed fd) must be refused... it IS in
            # the scratch allow rule, so use the deny side: /etc/shadow-style
            # path OUTSIDE any rule except /etc READ_FILE:
            probe = chk("NEG reopen /etc/hostname (outside scratch rules)",
                        lambda: os.close(os.open("/etc/hostname", os.O_RDONLY)), "EACCES")
            out["domain_live"] = probe["match"]
            out["verdict"] = ("FD-CLOSURE-CONFIRMED"
                              if out["declared_seen"] and out["undeclared_closed"] and out["domain_live"]
                              else "NO-ENFORCEMENT")
        except Exception as ex:  # noqa: BLE001 — the leg must answer, never crash silently
            out = {"verdict": "MIXED/FAILED", "declared_seen": None, "undeclared_closed": None, "err": repr(ex)}
        line = (json.dumps(out, separators=(",", ":")) + "\n").encode()
        os.write(1, line)
        os._exit(0)
    _, st = os.waitpid(pid, 0)
    rc = os.waitstatus_to_exitcode(st)
    sys.exit(rc)


# Every execution arm shares this installer. Only the three probes above may
# experiment with partial rules. An ABI below v3 cannot mediate truncation.
ACCESS = {name.lower(): FS[name] for name in (
    "EXECUTE", "WRITE_FILE", "READ_FILE", "READ_DIR", "REMOVE_DIR",
    "REMOVE_FILE", "MAKE_DIR", "MAKE_REG", "TRUNCATE")}
FILE_ACCESS = FS["EXECUTE"] | FS["READ_FILE"] | FS["WRITE_FILE"] | FS["TRUNCATE"]
SYSTEM_LINKS = ("/bin", "/lib", "/lib64", "/sbin")
RUNTIME = ("/usr", "/etc", "/proc", "/dev", *SYSTEM_LINKS)


def within(path, root):
    return path == root or path.startswith(root + "/")


def check_host_mounts(mounts, mountinfo):
    """The outer sandbox may bind the workspace itself at the grant root."""
    outer_seen = False
    for line in mountinfo:
        target = (line.split()[4].replace("\\040", " ").replace("\\011", "\t")
                  .replace("\\012", "\n").replace("\\134", "\\"))
        # A single enclosing root introduces no second path into the grant.
        # Still reject nested mounts and aliases across independent roots.
        if not outer_seen and target in mounts and all(within(path, target) for path in mounts):
            outer_seen = True
            continue
        if any(within(target, root) for root in mounts):
            raise ValueError(f"host mount overlapping data grant: {target}")


def open_target(path, expected=None, *, masked=False, runtime_program=False):
    """Bind classification and grant to ONE file description. Reject aliases."""
    if not path.startswith("/") or path.startswith("//") or path == "/" or os.path.normpath(path) != path:
        raise ValueError(f"not a canonical absolute grant: {path}")
    # openat2(RESOLVE_NO_SYMLINKS) also rejects symlinks in ancestor components.
    how = ctypes.create_string_buffer(struct.pack("=QQQ", O_PATH | os.O_CLOEXEC, 0, 0x04))
    fd = libc.syscall(437, -100, ctypes.c_char_p(os.fsencode(path)), ctypes.byref(how), 24)
    if fd < 0:
        raise OSError(ctypes.get_errno(), "cannot pin sandbox path", path)
    s = os.fstat(fd)
    kind = "directory" if stat.S_ISDIR(s.st_mode) else "file" if stat.S_ISREG(s.st_mode) else None
    actual = {"kind": kind, "dev": str(s.st_dev), "ino": str(s.st_ino)}
    # bwrap's --ro-bind-data masks are anonymous files with no hard links.
    # A package store may share the actual executable. Only the exact
    # read/execute grant for argv[0] qualifies, never a data or mask rule.
    packaged = runtime_program and kind == "file" and (s.st_mode & 0o111) != 0 and s.st_nlink > 0
    if not kind or (kind == "file" and not packaged and s.st_nlink != (0 if masked else 1)):
        raise ValueError(f"unsupported type or hard link: {path}")
    if expected and any(k in expected and str(expected[k]) != v for k, v in actual.items()):
        raise ValueError(f"sandbox target changed: {path}")
    return fd, actual


def access_mask(entry):
    bits = entry["bits"]
    if any(k not in ACCESS or type(v) is not bool for k, v in bits.items()):
        raise ValueError("unknown or malformed sandbox access bit")
    mask = sum(ACCESS[k] for k, v in bits.items() if v)
    if entry["kind"] == "file":
        mask &= FILE_ACCESS
    if not mask:
        raise ValueError("no applicable access bits")
    return mask


def checked_entries(pol):
    for entry in pol.get("allow", []):
        path = entry["path"]
        if pol.get("runtime_base", True) and any(within(path, p) for p in RUNTIME):
            if any(v for k, v in entry["bits"].items() if k not in ("read_file", "read_dir", "execute")):
                raise ValueError(f"runtime paths cannot receive data writes: {path}")
            if path in SYSTEM_LINKS or path == "/usr":
                continue  # materialized with the trusted runtime below
        program = (path == pol["argv"][0] and entry.get("kind") == "file"
                   and "dev" in entry and "ino" in entry
                   and {k for k, v in entry["bits"].items() if v} == {"execute", "read_file"}
                   and not any(within(path, other["path"]) and other["bits"].get("write_file")
                               for other in pol["allow"]))
        entry["runtime_program"] = program
        fd, actual = open_target(path, entry, runtime_program=program)
        entry.update(actual)
        yield entry, fd, access_mask(entry)


def build_ruleset(pol):
    abi = get_abi()
    if abi < 3:
        raise ValueError(f"Landlock ABI v3 required (measured {abi})")
    attr = ctypes.create_string_buffer(struct.pack("@QQ", fs_mask(abi), 0), 16)
    rs, err = sc("create_ruleset(exec)", SYS_CR, ctypes.c_void_p(ctypes.addressof(attr)), 16, 0)
    if rs < 0:
        raise OSError(err, "landlock_create_ruleset failed")
    if pol.get("runtime_base", True):
        # Explicit runtime only. Never authorize /, the user's home, or /dev.
        add_rule(rs, odir("/usr"), FS['READ_DIR'] | FS['READ_FILE'] | FS['EXECUTE'], abi)
        add_rule(rs, odir("/etc"), FS['READ_DIR'] | FS['READ_FILE'], abi)
        add_rule(rs, odir("/proc"), FS['READ_DIR'] | FS['READ_FILE'], abi)
        for device in ("/dev/null", "/dev/tty"):
            add_rule(rs, odir(device), FS["READ_FILE"] | FS["WRITE_FILE"], abi)
    readable = []
    for entry, fd, mask in checked_entries(pol):
        add_rule(rs, fd, mask, abi)
        if mask & FS["READ_DIR" if entry["kind"] == "directory" else "READ_FILE"]:
            readable.append(entry)
        os.close(fd)
    if restrict(rs) != 0:
        raise OSError(ctypes.get_errno(), "landlock_restrict_self failed")
    os.close(rs)
    # A successful add_rule is insufficient on filesystems with unstable
    # inodes (notably WSL host drives). Reopen without reading any bytes.
    for entry in readable:
        path = entry["path"]
        flags = os.O_RDONLY | os.O_CLOEXEC | os.O_NOFOLLOW | os.O_NONBLOCK
        if entry["kind"] == "directory":
            flags |= os.O_DIRECTORY
        try:
            fd = os.open(path, flags)
        except OSError as ex:
            raise OSError(ex.errno, "Landlock read grant could not be verified", path) from ex
        s = os.fstat(fd)
        os.close(fd)
        if str(s.st_dev) != entry["dev"] or str(s.st_ino) != entry["ino"]:
            raise ValueError(f"Landlock target changed after installation: {path}")


def send_status(fd, status):
    if fd is not None:
        os.write(fd, (json.dumps(status, separators=(",", ":")) + "\n").encode())


def sealed_bytes(data):
    fd = os.memfd_create("dsh-launch", os.MFD_ALLOW_SEALING)
    with os.fdopen(fd, "wb", closefd=False) as f:
        f.write(data)
    fcntl.fcntl(fd, fcntl.F_ADD_SEALS, fcntl.F_SEAL_WRITE | fcntl.F_SEAL_GROW |
                fcntl.F_SEAL_SHRINK | fcntl.F_SEAL_SEAL)
    os.lseek(fd, 0, os.SEEK_SET)
    return fd


def reject_link_aliases(fd):
    # An existing second name of a protected inode may be outside the mask.
    if stat.S_ISDIR(os.fstat(fd).st_mode):
        def failed(exc):
            raise exc
        for _, _, names, root in os.fwalk(".", dir_fd=fd, onerror=failed):
            for name in names:
                if os.stat(name, dir_fd=root, follow_symlinks=False).st_nlink > 1:
                    raise ValueError("hard link in protected subtree")


def bwrap_exec(pol, report_fd, terminal):
    """Build an empty-root view, then re-enter only trusted isolated Python.

    No policy file, launcher directory or original cwd is mounted for setup.
    Bind sources are pinned, and both masks and mounts are verified again
    inside the final namespace before any user environment is applied.
    """
    if not pol.get("runtime_base", True) or pol.get("fd_plan", {}).get("declared"):
        raise ValueError("bwrap requires the runtime base and no inherited descriptors")
    args = ["/usr/bin/bwrap", "--unshare-user", "--disable-userns", "--unshare-pid",
            "--die-with-parent", "--cap-drop", "ALL", "--chdir", "/", "--proc", "/proc",
            "--dev", "/dev", "--ro-bind", "/usr", "/usr", "--ro-bind", "/etc", "/etc"]
    for alias in SYSTEM_LINKS:
        if os.path.exists(alias):
            if os.path.realpath(alias) != "/usr" + alias:
                raise ValueError(f"unsupported runtime layout: {alias}")
            args += ["--symlink", "usr" + alias, alias]
    if pol.get("network") == "deny":
        pol["host_net"] = net_ns_inode_of()
        args.append("--unshare-net")
    entries = list(checked_entries(pol))
    reads = [e["path"] for e, _, m in entries if m & FS["READ_FILE"]]
    writes = [e["path"] for e, _, m in entries if m & FS["WRITE_FILE"]]
    if any(not any(within(w, r) for r in reads) for w in writes) and not pol.get("require_landlock"):
        raise ValueError("write-only mounts require Landlock")
    programs = {e["path"] for e, _, _ in entries if e["runtime_program"]}
    mounts = {}
    identities = set()
    for entry, fd, mask in entries:
        path = entry["path"]
        if any(within(path, root) for root in RUNTIME):
            os.close(fd)
            continue
        identity = entry["dev"], entry["ino"]
        if identity in identities:
            raise ValueError(f"duplicate mount identity: {path}")
        identities.add(identity)
        writable = any(within(path, root) for root in writes)
        if not pol.get("require_landlock"):
            read = FS["READ_FILE"]
            write = FS["WRITE_FILE"] | FS["TRUNCATE"]
            if entry["kind"] == "directory":
                read |= FS["READ_DIR"]
                write |= FS["MAKE_DIR"] | FS["MAKE_REG"] | FS["REMOVE_DIR"] | FS["REMOVE_FILE"]
            # Inherited grants count as well. Mounting a partially writable
            # directory would also enable operations the policy did not name.
            effective = 0
            for parent, _, m in entries:
                if within(path, parent["path"]):
                    effective |= m
            if effective & read != read or (effective & write and effective & write != write):
                raise ValueError(f"partial grant cannot be mounted: {path}")
        mounts[path] = (fd, writable)
    # Carry protected source descriptors through the namespace transition.
    # A valid mask at the right name alone would not catch a rename that
    # moved the original secret to a newly visible sibling during setup.
    pol["protected"] = {}
    for path in pol.get("read_only", []):
        if not any(within(path, root) for root in reads):
            raise ValueError(f"read-only override would disclose ungranted path: {path}")
        if any(within(w, path) for w in writes):
            raise ValueError(f"writable mount beneath read-only override: {path}")
        fd, actual = open_target(path)
        reject_link_aliases(fd)
        anchor = os.dup(fd)
        os.set_inheritable(anchor, True)
        pol["protected"][path] = anchor
        mounts[path] = (fd, False)
    with open("/proc/self/mountinfo") as f:
        check_host_mounts(mounts, f)
    pol["mounted"] = {}
    for path in sorted(mounts, key=len):
        fd, writable = mounts[path]
        s = os.fstat(fd)
        pol["mounted"][path] = {"dev": str(s.st_dev), "ino": str(s.st_ino), "rw": writable,
                                "runtime_program": path in programs and not writable}
        os.set_inheritable(fd, True)
        args += ["--bind-fd" if writable else "--ro-bind-fd", str(fd), path]
    pol["hidden"] = {}
    for path in pol.get("mask", []):
        if not any(within(path, root) for root in mounts) or any(within(root, path) for root in mounts):
            raise ValueError(f"mask conflicts with mount set: {path}")
        fd, actual = open_target(path)
        reject_link_aliases(fd)
        os.set_inheritable(fd, True)
        pol["protected"][path] = fd
        pol["hidden"][path] = actual
        if actual["kind"] == "directory":
            args += ["--perms", "000", "--tmpfs", path, "--remount-ro", path]
        else:
            args += ["--perms", "000", "--ro-bind-data", str(sealed_bytes(b"")), path]
    with open(__file__, "rb") as source:
        script = sealed_bytes(source.read())
    policy = sealed_bytes(json.dumps(pol).encode())
    if report_fd is not None:
        os.set_inheritable(report_fd, True)
    args += ["--remount-ro", "/", "--", "/usr/bin/python3", "-I", "-B", "-S",
             f"/proc/self/fd/{script}", "--mounted", str(policy), str(report_fd or -1), str(int(terminal))]
    os.execve(args[0], args, {})


def verify_view(pol):
    for path, fd in pol["protected"].items():
        s = os.fstat(fd)
        if (os.readlink(f"/proc/self/fd/{fd}") != path or
                (stat.S_ISREG(s.st_mode) and s.st_nlink != 1)):
            raise ValueError(f"protected source changed during setup: {path}")
        reject_link_aliases(fd)
        os.close(fd)
    for path, expected in pol["mounted"].items():
        fd, _ = open_target(path, expected, runtime_program=expected["runtime_program"])
        if bool(os.fstatvfs(fd).f_flag & os.ST_RDONLY) == expected["rw"]:
            raise ValueError(f"wrong mount access: {path}")
        os.close(fd)
    for path, expected in pol["hidden"].items():
        fd, actual = open_target(path, masked=True)
        if (actual == expected or actual["kind"] != expected["kind"] or
                not os.fstatvfs(fd).f_flag & os.ST_RDONLY or os.fstat(fd).st_mode & 0o777):
            raise ValueError(f"mask not applied: {path}")
        os.close(fd)


def launch(pol, report_fd, terminal=False, mounted=False):
    backend = pol.get("backend", "landlock")
    if backend not in ("landlock", "bwrap"):
        raise ValueError("unknown sandbox backend")
    if backend == "landlock" and (pol.get("mask") or pol.get("read_only")):
        raise ValueError("Landlock cannot subtract a nested grant")
    if not mounted and backend == "bwrap":
        bwrap_exec(pol, report_fd, terminal)
    if mounted:
        verify_view(pol)
    if libc.prctl(38, 1, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "no_new_privs failed")
    net = {"applied": False, "reason": "the policy requests no network confinement"}
    if pol.get("network") == "deny":
        if mounted:
            host, current = pol["host_net"], net_ns_inode_of()
            net = {"applied": bool(host and current and host != current), "mechanism": "netns",
                   "host_net_ns_inode": host, "net_ns_inode": current, "no_new_privs": _no_new_privs()}
        else:
            net = enter_netns()
        sockets = inherited_socket_fds()
        if sockets:
            net = {"applied": False, "reason": "a declared inherited fd is a live socket, which a network namespace cannot revoke", "sockets": sockets}
        if not net["applied"]:
            send_status(report_fd, {"network_unenforced": True, "network": net})
            os._exit(125)
    layered = backend == "landlock" or pol.get("require_landlock", False)
    if layered:
        build_ruleset(pol)
    os.chdir(pol["cwd"])
    argv, env = pol["argv"], dict(pol.get("env", []))
    if terminal:
        if mounted:
            # The bwrap monitor is outside this PID namespace. Give the real
            # shell its own foreground group before it can perform terminal I/O.
            os.setpgid(0, 0)
            previous = signal.signal(signal.SIGTTOU, signal.SIG_IGN)
            os.tcsetpgrp(0, os.getpgrp())
            signal.signal(signal.SIGTTOU, previous)
        if os.tcgetpgrp(0) != os.getpgrp() or not all(os.isatty(n) for n in (0, 1, 2)):
            raise ValueError("PTY foreground ownership not established")
    send_status(report_fd, {"ready": True, "pid": os.getpid(), "backend": backend,
                            "landlock": layered, "network": net})
    if report_fd is not None:
        os.close(report_fd)
    os.execve(argv[0], argv, env)


def run_payload(pol, report_fd, terminal=False, mounted=False):
    try:
        keep = {report_fd}
        if mounted:
            keep.update(pol["protected"].values())
        elif not terminal:
            keep.update(e["fd"] for e in pol.get("fd_plan", {}).get("declared", []))
        close_all_except(keep)
        launch(pol, report_fd, terminal, mounted)
    except Exception as ex:
        failure = {"launcher_error": str(ex)}
        if "Landlock ABI" in str(ex):
            failure["abi_unavailable"] = True
        try:
            send_status(report_fd, failure)
        except OSError:
            pass
        print(f"sandbox refused: {ex}", file=sys.stderr)
        os._exit(125)


# ---------------------------------------------------------------------------
# R-1 STREAM ARM — same confined-exec policy, live pipes instead of out-files.
# The handshake travels on HANDSHAKE_FD (fd 3), a launcher-owned channel:
# the payload never inherits it and the parent never keeps a payload pipe fd.
# ---------------------------------------------------------------------------

HANDSHAKE_FD = 3


def hs_write(obj):
    try:
        os.write(HANDSHAKE_FD, (json.dumps(obj, separators=(",", ":")) + "\n").encode())
    except OSError:
        pass


def hs_close():
    try:
        os.close(HANDSHAKE_FD)
    except OSError:
        pass


def hs_close_quiet(*fds):
    for fd in fds:
        try:
            os.close(fd)
        except OSError:
            pass


def mode_confined_exec(policy_path, out_dir, streaming=False, exit_passthrough=False):
    def fail(answer):
        if streaming:
            hs_write(answer)
            sys.exit(4)
        emit(answer, 4)
    try:
        if streaming:
            os.fstat(HANDSHAKE_FD)
        with open(policy_path) as f:
            pol = json.load(f)
        os.makedirs(out_dir, exist_ok=True)
    except (ValueError, OSError) as ex:
        fail({"launcher_error": str(ex)})
    out_path = os.path.join(out_dir, "out")
    err_path = os.path.join(out_dir, "err")
    reader, writer = os.pipe()
    pid = os.fork()
    if pid == 0:
        os.close(reader)
        if streaming:
            hs_close()
        else:
            for path, n in ((out_path, 1), (err_path, 2)):
                fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                os.dup2(fd, n)
                os.close(fd)
        apply_stdin_policy(pol)
        run_payload(pol, writer)
    os.close(writer)
    with os.fdopen(reader) as pipe:
        try:
            answer = json.loads(pipe.readline())
        except ValueError:
            answer = {"launcher_error": "no trusted sandbox readiness report"}
    if not answer.pop("ready", False):
        os.waitpid(pid, 0)
        fail(answer)
    answer["pid"] = pid  # bwrap's externally visible supervisor, not its namespaced child
    if not streaming:
        _, st = os.waitpid(pid, 0)
        emit(dict(answer, executed=True, rc=os.waitstatus_to_exitcode(st), out_ref=out_path, err_ref=err_path))
    hs_write(dict(answer, stream=True))
    hs_close()
    hs_close_quiet(0, 1, 2)
    _, st = os.waitpid(pid, 0)
    rc = os.waitstatus_to_exitcode(st)
    try:
        with open(os.path.join(out_dir, "exit.json"), "w") as f:
            json.dump({"pid": pid, "rc": rc}, f)
    except OSError:
        pass
    if not exit_passthrough:
        # THE DEFAULT LAW, byte-for-byte unchanged: the streaming face completes with
        # 0 and the payload's own code stays inside exit.json as bookkeeping. Every
        # consumer that did not ask for a code (glob, search) proves completion from
        # the stream itself and pins that there is no payload exit code on its face.
        sys.exit(0)
    # B2 --exit-passthrough: the payload's completion state IS this process's exit
    # code, taken from the waitpid status and from nothing else — never guessed from
    # stderr text, never flattened to 0 because a run "looked like it finished".
    #
    # A NEGATIVE rc means the payload never exited: waitpid reports -signum for a
    # child that was killed. The consumer contract reserves a non-number for that
    # gap — packages/tools/a5p5-tools/src/types.ts:144-151 says `exitCode === null`
    # means NOT OBSERVED ("never a fabricated 0 and never conflated with
    # 'stopped'"). Here the end WAS observed, it just had no exit code, so pushing
    # it into the null bucket would erase the difference between "killed by
    # SIGKILL" and "we never saw an end at all". Reported instead in the convention
    # /bin/sh itself uses for this case: 128 + signum (SIGTERM -> 143,
    # SIGKILL -> 137).
    #
    # WHAT THAT NUMBER DOES NOT PROVE, said out loud because the mapping is
    # constructive and one-way: a payload that returns 137 BY ITSELF (the literal
    # `exit 137`, or any wrapper re-reporting a child's signal status) leaves the
    # NON-negative branch above with the same 137. So the 128..159 range does not
    # identify a cause of death, and a caller cannot read "killed by signal N" off
    # the exit code — this process knows which branch it took and the exit status
    # does not carry that. The mapping is there to avoid the two errors its
    # alternatives commit (fabricating a 0 for a run that never returned, or
    # claiming no end was observed when one clearly was), not to make signal death
    # detectable. Where the difference matters, the record that DOES carry it is
    # <out-dir>/exit.json above: its "rc" is the raw waitpid-derived value,
    # NEGATIVE for a killed payload and the plain number for a returned one.
    # Pinned as leg A5 of `a5b2-exit-code-fidelity.test.ts`.
    sys.exit(rc if rc >= 0 else 128 + (-rc))


def main():
    a = sys.argv[1:]
    if not a:
        emit({"verdict": "MIXED/FAILED", "raw": ["no mode given"]}, 4)
    def flag(name):
        return a[a.index(name) + 1] if name in a else None
    if a[0] == "--abi-probe":
        mode_abi_probe()
    elif a[0] == "--enforce-leg":
        mode_enforce_leg(a[1], flag("--scratch"))
    elif a[0] == "--fd-close":
        mode_fd_close(flag("--scratch"), flag("--fd-plan-json"))
    elif a[0] == "--net-leg":
        mode_net_leg(flag("--scratch"))
    elif a[0] == "--confined-exec":
        mode_confined_exec(flag("--policy"), flag("--out-dir"))
    elif a[0] == "--confined-exec-stream":
        mode_confined_exec(flag("--policy"), flag("--out-dir"), True, "--exit-passthrough" in a)
    elif a[0] == "--pty-exec":
        options, argv = a[:a.index("--")], a[a.index("--")+1:]
        report = int(options[options.index("--ready-fd")+1]) if "--ready-fd" in options else None
        with open(options[options.index("--policy")+1]) as f:
            pol = json.load(f)
        pol["argv"] = argv
        run_payload(pol, report, terminal=True)
    elif a[0] == "--mounted":
        with os.fdopen(int(a[1])) as f:
            pol = json.load(f)
        run_payload(pol, int(a[2]) if int(a[2]) >= 0 else None, bool(int(a[3])), mounted=True)
    else:
        emit({"verdict": "MIXED/FAILED", "raw": [f"unknown mode {a[0]}"]}, 4)


if __name__ == "__main__":
    main()
