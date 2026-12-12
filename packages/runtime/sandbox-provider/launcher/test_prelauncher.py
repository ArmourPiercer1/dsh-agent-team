"""Linux C1 tests. Run with python3 test_prelauncher.py on a bwrap + Landlock host."""
import errno
import json
import os
from pathlib import Path
import pty
import select
import runpy
import subprocess
import sys
import tempfile
import unittest

LAUNCH = [sys.executable, "-I", "-B", str(Path(__file__).with_name("landlock-prelauncher.py").resolve())]
READ = {"read_file": True, "read_dir": True}
WRITE = {"write_file": True, "make_reg": True, "remove_file": True,
         "make_dir": True, "remove_dir": True, "truncate": True}
RW = {**READ, **WRITE}


def grant(path, bits):
    s = path.stat()
    return dict(path=str(path), bits=bits, dev=str(s.st_dev), ino=str(s.st_ino),
                kind="directory" if path.is_dir() else "file")


class LaunchTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name)
        self.work = self.base / "work"
        self.secret = self.work / ".hidden"
        self.secret.mkdir(parents=True)
        self.token = self.secret / "token"
        self.token.write_text("private")
        self.drop = self.base / "drop"
        self.drop.mkdir()
        (self.drop / "old").write_text("old")
        self.policy = self.base / "policy"

    def invoke(self, policy, script, mode="sync"):
        argv = script if isinstance(script, list) else ["/bin/bash", "--norc", "--noprofile", "-c", script]
        self.policy.write_text(json.dumps(dict(cwd="/", argv=argv, env=[["PATH", "/usr/bin:/bin"]], **policy)))
        args = ["--policy", str(self.policy)]
        if mode == "pty":
            reader, writer = os.pipe()
            pid, master = pty.fork()
            if pid == 0:
                os.set_inheritable(writer, True)
                os.execv(LAUNCH[0], LAUNCH + ["--pty-exec", *args, "--ready-fd", str(writer), "--", *argv])
            os.close(writer)
            self.addCleanup(os.close, reader)
            self.addCleanup(os.close, master)
            self.assertTrue(select.select([reader], [], [], 6)[0])
            line = os.read(reader, 4096)
            if not line:
                self.fail(os.read(master, 4096))
            result = json.loads(line)
            self.assertTrue(result["ready"], result)
            self.assertGreater(os.tcgetpgrp(master), 0)
            data = b""
            while select.select([master], [], [], 6)[0]:
                try:
                    chunk = os.read(master, 4096)
                except OSError as ex:
                    if ex.errno == errno.EIO:
                        break  # Linux pty master after the slave is closed.
                    raise
                if not chunk:
                    break
                data += chunk
            else:
                os.kill(pid, 9)
                os.waitpid(pid, 0)
                self.fail(f"PTY timed out: {data!r}")
            self.assertEqual(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]), 0, data)
            self.assertIn(b"PASS", data)
            return result
        if mode == "stream":
            # Duplicate the reserved handshake descriptor from the parent in
            # a short-lived process, independent of unittest's own fd table.
            command = ["sh", "-c", 'exec 3>"$1"; shift; exec "$@"', "sh", str(self.base / "hs"),
                       *LAUNCH, "--confined-exec-stream", *args, "--out-dir", str(self.base), "--exit-passthrough"]
            r = subprocess.run(command, timeout=6, capture_output=True)
            handshake = json.loads((self.base / "hs").read_text())
            self.assertTrue(handshake["stream"], handshake)
            self.assertEqual(r.returncode, 0, r)
            self.assertIn(b"PASS", r.stdout)
            return handshake
        r = subprocess.run([*LAUNCH, "--confined-exec", *args, "--out-dir", str(self.base)],
                           timeout=6, capture_output=True)
        self.assertTrue(r.stdout, r)
        return json.loads(r.stdout)

    def test_hardlinked_runtime_program_is_not_a_data_grant(self):
        # pnpm installs the bundled binary as a hard link to its package store.
        program = self.work / "echo"
        program.write_bytes(Path("/bin/echo").read_bytes())
        program.chmod(0o755)
        os.link(program, self.base / "store-copy")
        rx = {"read_file": True, "execute": True}
        for backend in ("landlock", "bwrap"):
            with self.subTest(backend=backend):
                policy = dict(backend=backend, allow=[grant(program, rx)])
                r = self.invoke(policy, [str(program), "PASS"])
                self.assertEqual(r.get("rc"), 0, r)
                # An unrelated executable, data grant or any requested write
                # must still fail before launch, even for this very same inode.
                for bits, argv in [(rx, ["/bin/true"]), (READ, [str(program)]),
                                   ({**rx, "write_file": True}, [str(program)])]:
                    policy["allow"] = [grant(program, bits)]
                    refused = self.invoke(policy, argv)
                    self.assertIn("hard link", str(refused), refused)
                policy["allow"] = [grant(self.work, RW), grant(program, rx)]
                self.assertIn("hard link", str(self.invoke(policy, [str(program)])))
                for field in ("dev", "ino", "kind"):
                    item = grant(program, rx)
                    item.pop(field)
                    policy["allow"] = [item]
                    self.assertIn("hard link", str(self.invoke(policy, [str(program)])))
                policy["allow"] = [{**grant(program, rx), "ino": "-1"}]
                self.assertIn("target changed", str(self.invoke(policy, [str(program)])))
                program.chmod(0o644)
                try:
                    policy["allow"] = [grant(program, rx)]
                    self.assertIn("hard link", str(self.invoke(policy, [str(program)])))
                finally:
                    program.chmod(0o755)

    def test_exact_file_and_directory(self):
        for backend in ("landlock", "bwrap"):
            with self.subTest(backend=backend):
                target = self.work / "allowed"
                target.write_text("hello")
                policy = dict(backend=backend, allow=[grant(target, RW), grant(self.drop, RW)])
                r = self.invoke(policy, f"""
                    set -e
                    test "$(cat {target})" = hello
                    echo ok > {target}
                    mkdir {self.drop}/dir
                    rmdir {self.drop}/dir
                    if cat {self.token} || echo fail > {target}2; then exit 44; fi
                    echo PASS
                """)
                self.assertEqual(r.get("rc"), 0, r)
                self.assertEqual(target.read_text(), "ok\n")
                self.assertFalse((self.work / "allowed2").exists())

    def test_no_run_on_replacement_or_invalid_rule(self):
        target = self.work / "allowed"
        target.touch()
        rule = grant(target, RW)
        target.unlink()
        target.mkdir()
        for backend in ("landlock", "bwrap"):
            for item in (rule, grant(self.work, {"typo": True})):
                with self.subTest(backend=backend, rule=item):
                    r = self.invoke(dict(backend=backend, allow=[item]), f"echo FAIL > {target}/new")
                    self.assertTrue(r.get("launcher_error"), r)
                    self.assertFalse((target / "new").exists())

    def test_nested_masks_and_persistent_terminal_ownership(self):
        for mode in ("pty", "stream", "sync"):
            for backend, stacked in (("landlock", True), ("bwrap", False), ("bwrap", True)):
                with self.subTest(mode=mode, backend=backend, stacked=stacked):
                    new = self.work / f"new{mode}{backend}{stacked}"
                    policy = dict(backend=backend, allow=[grant(self.work, RW)], network="deny")
                    script = f"""
                        set -e
                        mkdir {new}
                        echo public > {new}/file
                        test "$(cat {new}/file)" = public
                    """
                    if backend == "bwrap":
                        policy["mask"] = [str(self.secret)]
                        policy["read_only"] = [str(self.drop / "old")] if not stacked else []
                        if not stacked:
                            policy["allow"].append(grant(self.drop, RW))
                            script += f'if echo bad > {self.drop}/old; then exit 41; fi\n'
                        script += f'if cat {self.token} || echo bad > {self.token}; then exit 42; fi\n'
                        script += """
                            for file in /proc/{1,self}/fd/*/token; do
                                if cat "$file"; then exit 45; fi
                            done
                        """
                    if stacked:
                        policy["require_landlock"] = True
                        policy["allow"].append(grant(self.drop, WRITE))
                        script += f"""
                            echo delivery > {self.drop}/new
                            chmod 600 {self.drop}/new
                            if ls {self.drop} || cat {self.drop}/old || cat {self.drop}/new ||
                               exec 4<> {self.drop}/new || mv {self.drop}/old {new}/copied; then exit 43; fi
                        """
                    if mode == "pty":
                        script += 'python3 -c "import os; assert os.tcgetpgrp(0)==os.getpgrp()"\n'
                    r = self.invoke(policy, script + "echo PASS", mode)
                    if mode == "sync":
                        self.assertEqual(r.get("rc"), 0, (r, (self.base / "err").read_text()))
                    self.assertEqual(r.get("landlock"), stacked, r)
                    self.assertTrue(r["network"]["applied"])
                    self.assertEqual(self.token.read_text(), "private")
                    if stacked:
                        self.assertEqual((self.drop / "new").read_text(), "delivery\n")

    def test_foreground_without_shell_job_control(self):
        for backend in ("landlock", "bwrap"):
            with self.subTest(backend=backend):
                r = self.invoke(dict(backend=backend, allow=[grant(self.work, RW)]),
                                ["/usr/bin/python3", "-I", "-c",
                                 "import os; assert os.tcgetpgrp(0)==os.getpgrp(); print('PASS')"], "pty")
                self.assertEqual(r["backend"], backend)

    def test_file_mask_and_symbolic_alias(self):
        alias = self.work / "visible"
        alias.symlink_to(self.token)
        policy = dict(backend="bwrap", allow=[grant(self.work, RW)], mask=[str(self.token)])
        r = self.invoke(policy, f"""
            if cat {alias} || echo bad > {alias} || echo bad > {self.token}; then exit 1; fi
            echo PASS
        """)
        self.assertEqual(r.get("rc"), 0, (r, (self.base / "err").read_text()))
        self.assertEqual(self.token.read_text(), "private")

    def test_undeclared_descriptor_cannot_cross_into_payload(self):
        with self.token.open("rb") as secret:
            for backend in ("landlock", "bwrap"):
                with self.subTest(backend=backend):
                    self.policy.write_text(json.dumps(dict(
                        backend=backend, allow=[grant(self.drop, RW)], cwd="/",
                        argv=["/bin/bash", "-c", f"test ! -e /proc/self/fd/{secret.fileno()}"])))
                    p = subprocess.run([*LAUNCH, "--confined-exec", "--policy", str(self.policy),
                                        "--out-dir", str(self.base)], timeout=6, capture_output=True,
                                       pass_fds=(secret.fileno(),))
                    self.assertEqual(json.loads(p.stdout).get("rc"), 0, p)

    def test_no_rule_or_abi_fallback(self):
        # A real failed add_rule syscall is an installation failure, not an
        # answer that the requested profile has been installed.
        module = runpy.run_path(LAUNCH[-1])
        with self.assertRaises(OSError):
            module["add_rule"](-1, -1, 1, 7)
        build = module["build_ruleset"]
        build.__globals__["get_abi"] = lambda: 2
        with self.assertRaisesRegex(ValueError, "ABI"):
            build({})

    def test_substitution_during_namespace_setup(self):
        # The destination may be securely masked but its original source
        # renamed to a visible sibling before setup completed.
        module = runpy.run_path(LAUNCH[-1])
        run = module["bwrap_exec"]
        policy = dict(backend="bwrap", allow=[grant(self.work, RW)], mask=[str(self.secret)],
                      argv=["/bin/bash", "-c", f"cat {self.work}/moved/token"], cwd="/")
        result = self.base / "setup"
        pid = os.fork()
        if pid == 0:
            old_exec = os.execve
            def race(*args):
                self.secret.rename(self.work / "moved")
                self.secret.mkdir()
                old_exec(*args)
            os.execve = race
            try:
                with result.open("wb") as output:
                    os.dup2(output.fileno(), 1)
                    os.dup2(output.fileno(), 2)
                    run(policy, None, False)
            finally:
                os._exit(100)
        _, status = os.waitpid(pid, 0)
        self.assertNotIn(b"private", result.read_bytes())
        self.assertIn(b"changed", result.read_bytes())
        self.assertEqual(os.waitstatus_to_exitcode(status), 125)

    def test_outer_workspace_mount_does_not_authorize_nested_or_sibling_mounts(self):
        check = runpy.run_path(LAUNCH[-1])["check_host_mounts"]
        root = "/team work"
        outer = "1 0 0:1 / /team\\040work rw"
        nested = "2 1 0:1 / /team\\040work/alias rw"
        check([root, root + "/readonly"], [outer])
        with self.assertRaisesRegex(ValueError, "host mount overlapping"):
            check([root], [outer, outer])
        with self.assertRaisesRegex(ValueError, "host mount overlapping"):
            check([root], [outer, nested])
        with self.assertRaisesRegex(ValueError, "host mount overlapping"):
            check([root, root + "/alias"], [outer, nested])
        with self.assertRaisesRegex(ValueError, "host mount overlapping"):
            check([root, "/elsewhere"], [outer])

    def test_partial_mount_permissions_refused(self):
        for bits in ({"read_file": True}, {**READ, "write_file": True, "truncate": True}):
            policy = dict(backend="bwrap", allow=[grant(self.work, bits)])
            self.assertTrue(self.invoke(policy, "echo FAIL").get("launcher_error"), policy)

    def test_unrepresentable_or_ambiguous_masks_refused(self):
        link = self.work / "link"
        link.symlink_to(self.secret)
        policy = dict(backend="bwrap", allow=[grant(self.work, RW)])
        for p in [
            dict(policy, mask=[str(link)]),
            dict(policy, mask=[str(self.work / "missing")]),
            dict(policy, backend="landlock", mask=[str(self.secret)]),
            dict(policy, allow=[grant(self.drop, WRITE)], require_landlock=False),
        ]:
            self.assertTrue(self.invoke(p, "echo FAIL").get("launcher_error"), p)
        os.link(self.token, self.work / "alias")
        self.assertTrue(self.invoke(dict(policy, mask=[str(self.secret)]), "echo FAIL").get("launcher_error"))


if __name__ == "__main__":
    unittest.main()
