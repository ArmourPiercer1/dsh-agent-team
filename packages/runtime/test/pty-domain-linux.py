"""Run in Linux with python3. Verify kernel IO and the lifetime of detached jobs."""
import json
import os
from pathlib import Path
import pty
import select
import signal
import tempfile
import time
import unittest

LAUNCHER = Path(__file__).resolve().parents[1] / "sandbox-provider" / "launcher"


class Domain(unittest.TestCase):
    def test_domain(self):
        for backend in ("landlock", "bwrap"):
            with self.subTest(backend=backend), tempfile.TemporaryDirectory() as root:
                allowed = Path(root, "work")
                allowed.mkdir()
                Path(allowed, "public").write_text("READ_MARK")
                secret = Path(root, "secret")
                secret.write_text("FORBIDDEN_MARK")
                policy = {"backend": backend, "runtime_base": True, "cwd": str(allowed),
                          "allow": [{"path": str(allowed), "kind": "directory",
                                     "bits": {"read_file": True, "read_dir": True,
                                              "write_file": True, "make_reg": True, "truncate": True,
                                              "make_dir": True, "remove_dir": True, "remove_file": True}}]}
                pid, fd = pty.fork()
                if not pid:
                    os.execv("/usr/bin/unshare", ["unshare", "--user", "--map-current-user", "--pid",
                             "--fork", "--kill-child=KILL", "--mount-proc", "/usr/bin/python3", "-I",
                             str(LAUNCHER / "pty-supervisor.py"), str(LAUNCHER / "landlock-prelauncher.py"),
                             json.dumps(policy), "/bin/bash", "--noprofile", "--norc", "-i"])
                output = b""
                try:
                    os.write(fd, f"cat public; cat {secret}; echo ok > result; setsid /bin/sh -c 'echo live > live; sleep 1; echo stale > stale' & echo done\n".encode())
                    end = time.monotonic() + 6
                    while time.monotonic() < end and not Path(allowed, "live").exists():
                        if select.select([fd], [], [], 0.05)[0]:
                            try:
                                output += os.read(fd, 4096)
                            except OSError:
                                break
                    self.assertEqual(Path(allowed, "result").exists(), True, output)
                    self.assertTrue(Path(allowed, "live").exists(), output)
                    self.assertIn(b"READ_MARK", output)
                    self.assertNotIn(b"FORBIDDEN_MARK", output)
                    time.sleep(0.2)
                finally:
                    os.kill(pid, signal.SIGKILL)
                    os.waitpid(pid, 0)
                    os.close(fd)
                time.sleep(1.15)
                self.assertFalse(Path(allowed, "stale").exists())


if __name__ == "__main__":
    unittest.main()
