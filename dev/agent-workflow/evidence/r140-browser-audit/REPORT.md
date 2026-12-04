# r140 browser-smoke adversarial audit (2026-12-05)

Auditor: `b140-audit` (independent subagent). Target under audit:
`dev/agent-workflow/evidence/r140-browser-smoke/AVAILABILITY.md`.

Method: hostile re-execution on the auditor's own scratch area
(`.artifacts/r140-audit/`) and the auditor's own ports (52801/52802/52812/52813).
The shared daemon on `:52800` and the shared homes were never killed, restarted or
reconfigured; the pinned `v050/bin4` was never written. Raw logs are in `raw/`
beside this file.

Environment constraint that shapes C2/C3/C4: every shell command runs in a fresh
`bwrap --unshare-pid --die-with-parent` sandbox, so a daemon started by one command
is gone by the next; every `bsk` invocation auto-starts its own daemon. A daemon can
only be observed by keeping the shell alive in the same command.

---

## C1 — release asset + digests

**Verdict: PASS**

Command (scratch dir `.artifacts/r140-audit/`):

```sh
curl -fsSL -o bsk-v0.5.0-x86_64-unknown-linux-musl.tar.gz \
  https://github.com/Tencent/BrowserSkill/releases/download/cli-v0.5.0/bsk-v0.5.0-x86_64-unknown-linux-musl.tar.gz
sha256sum bsk-v0.5.0-x86_64-unknown-linux-musl.tar.gz
tar tzf bsk-v0.5.0-x86_64-unknown-linux-musl.tar.gz      # -> bsk
tar xzf ... -C extract && sha256sum extract/bsk
extract/bsk --version
```

Measured (raw: `raw/c1-download.log`):

```
4e4f14183511f8d03487cad93549c9db8ea10360ac01a9aa35876b184bc3ea07  bsk-v0.5.0-x86_64-unknown-linux-musl.tar.gz
15ba6080f9c7979318b7d4b60a18c650ae41088083ea3c17814f44593c27aed2  extract/bsk
bsk 0.5.0
```

Both claimed digests reproduce exactly from a fresh download; the tarball contains a
single file `bsk` and the extracted binary runs and self-reports 0.5.0.

**What this does not prove:** only that the bytes served at that URL on 2026-12-05
match the claimed hashes. It does not prove upstream immutability/release signing
(no signature/attestation check), does not prove the binary is safe, and — because
the tarball is not stored in the evidence directory — the digest cannot be
re-derived from the repository alone later.

---

## C2 — 0.5.0 daemon auto-upgrade; 0555 blocks it

**Verdict: PASS**

Setup: fresh 0.5.0 binary (`sha=15ba60…`) copied to
`.artifacts/r140-audit/c2-writable/bin/` (mode 0755) and
`.artifacts/r140-audit/c2-readonly/bin/` (dir `chmod 0555`), each with a fresh
`BSK_HOME`. Daemonized start (the path the wrapper notes describe — *not*
`--foreground`), own ports 52812/52813, `BSK_AUTO_UPDATE=false` set in both cases.

Commands:

```sh
BSK_HOME=$PWD/c2-writable/home BSK_AUTO_UPDATE=false \
  ./c2-writable/bin/bsk daemon start --port 52812 --daemon-idle 2m
# then poll for 18 s: stat -c%s, sha256sum, bsk --version, cat update-state.json

BSK_HOME=$PWD/c2-readonly/home BSK_AUTO_UPDATE=false \
  ./c2-readonly/bin/bsk daemon start --port 52813 --daemon-idle 2m
# then poll for 15 s the same way
```

Measured writable dir (raw: `raw/c2-writable-timeline.log`,
`raw/c2-writable-daemon.log`, `raw/c2-writable-update-state.json`):

```
before: 21036784 bytes  bsk 0.5.0  15ba6080…aed2
t=1s:   23158856 bytes  bsk 0.6.0  36c48f84…2f99   (already upgraded)
daemon log: "new bsk executable installed and checked; starting the replacement daemon"
            "replacement daemon is serving; exiting ... version 0.6.0"
update-state.json: "result":"succeeded", "daemon_version":"0.6.0", "daemon_pid":40
```

Measured read-only dir with `chmod 0555` (raw: `raw/c2-readonly-timeline.log`,
`raw/c2-readonly-daemon.log`, `raw/c2-readonly-update-state.json`): binary stayed
21,036,784 bytes / `bsk 0.5.0` / `15ba60…` for all 15 s; daemon log:
`a new bsk version is available, but bsk cannot install it next to its executable …
Permission denied (os error 13)`; `update-state.json`: `"result":"skipped",
"skip_reason":"not_writable"`.

`BSK_AUTO_UPDATE=false` did **not** prevent the daemon-path upgrade in the writable
dir (observed upgrade while it was set).

Nuance found while trying to falsify: `bsk daemon start --foreground` does **not**
self-upgrade — it records `"skip_reason":"host_managed"` and logs
"this daemon belongs to its terminal or supervisor, so run `bsk update` and restart
it there" (`raw/c2-writable-foreground-note.log`). The AVAILABILITY text describes
the daemonized path, which is what reproduces.

**What this does not prove:** the "~10 s" figure is not a fixed latency — in this
run the swap completed in <1 s (update manifest network fetch was fast); a slow or
offline host could take longer or never upgrade. 0555 blocks the updater's
"sibling temp file" strategy; it does not prove resistance to a writable binary file
inode, a package manager, or a user running `chmod u+w` themselves. The test used
fresh homes/binary copies, not the shared home.

---

## C3 — 0.6.0 daemon vs installed extension: live reproduction

**Verdict: UNREPRODUCIBLE** (on the auditor's own port; corroborated, not
generated, by a pre-existing log)

Commands: fresh 0.6.0 binary (copied from the writable-upgrade result) with fresh
homes, daemonized on **own** ports only, then log inspection:

```sh
BSK_HOME=$PWD/c3/home  ./c3/bin/bsk daemon start --port 52802 --daemon-idle 3m; sleep 40
BSK_HOME=$PWD/c3b/home ./c3/bin/bsk daemon start --port 52801 --daemon-idle 3m; sleep 35
BSK_HOME=$PWD/c3/home  ./c3/bin/bsk status --json
```

Measured (raw: `raw/c3-own-port-52802-daemon.log`,
`raw/c3-own-port-52801-daemon.log`): both daemons report
`daemon_version 0.6.0`, `protocol_version 2.0`, `browsers: []`. In 40 s (52802) and
35 s (52801) the logs contain **no** ws connection attempt and **no**
`protocol major mismatch` line — only daemon start and the update-check line. The
installed extension probes only `:52800` (default); the task forbids touching that
shared daemon, so the rejection text could not be produced on an auditor-owned
port. I did not fake it.

Shared daemon's view of the extension, read-only through the pinned wrapper
(command exactly as prescribed; raw: `raw/shared-home4-observation.log`):

```json
"browser_name":"chrome", "browser_version":"157.0.0.0",
"extension_version":"0.5.0", "extension_protocol_version":"1.9"
```

`bsk doctor` on home4: `ok protocol compatible daemon protocol 1.9 (app 0.5.0)`,
`ok extension connected 1 browser(s) connected`, plus the expected
`WARN auto-update` (bin4 is 0555).

Corroboration only (not produced by this audit): a pre-existing 0.6.0 daemon log
from an earlier round on `:52800` contains repeated
`kicked: protocol major mismatch (peer=1.9, local=2.0)` lines
(`raw/c3-preexisting-0.6.0-mismatch.log`, source
`.artifacts/browser-skill/home/daemon.log.2026-12-04`, read only).

**What this does not prove:** the incompatibility claim is supported by someone
else's log and by the version numbers (extension 0.5.0/1.9 vs 0.6.0 daemon/2.0),
but this audit did not witness the live kick. It does not prove the extension would
fail to connect to a 0.6.0 daemon on a *different host/profile*, nor that the
pre-existing log came from the same build the installer would fetch today.

---

## C4 — drive a real browser through the pinned wrapper, own scope

**Verdict: PASS**

Command (single command, own scope `r140-audit`; raw:
`raw/c4-drive-run.log`, image `raw/iana-audit.png`):

```sh
export BSK_SCOPE=r140-audit
BSK=.artifacts/browser-skill/bsk
$BSK open "https://www.iana.org/help/example-domains"
$BSK screenshot --out $PWD/.artifacts/r140-audit/c4/iana.png
$BSK close --all
```

Measured: session `iixw`, `tab=330535962`, URL
`https://www.iana.org/help/example-domains`; VOM line (pasted verbatim):

```
RootWebArea "Example Domains"
  ...
        heading "Example Domains"
```

Screenshot exit 0, file `raw/iana-audit.png`, **1176×746 px, 79,288 bytes**
(sha256 `c929f3…df26`); `[closed session=iixw]`; `close --all` exit 0. As an
additional check the PNG was opened visually and shows the IANA "Example Domains"
page (IANA logo, "Domains Protocols Numbers About", "Example Domains" heading) —
not example.com.

**What this does not prove:** one page, one scope, one run. The screenshot tool's
help says it targets the *Agent Window's active tab*; the CLI output does not echo
the tab id for the capture, so "this PNG is that session's tab" is inferred from the
session-scoped command plus the visual match, not from a cryptographic binding. It
proves nothing about concurrency with other scopes, about tabs the user owns, or
about any other profile/host. `bsk sessions` does not exist (it is `bsk session`),
so the transcript contains one harmless CLI usage error instead of the intended
session listing.

---

## C5 — what `bsk screenshot --scope` means

**Verdict: PASS (with a wording correction)**

Command and measured help text (raw: `raw/c5-help.log`):

```sh
.artifacts/browser-skill/bsk screenshot --help | grep -- '--scope'
```

```
      --scope <SCOPE>              Full-page range: follow appended content, or capture the initial document height [possible values: follow, current]
```

And the caller-scope probe:

```sh
.artifacts/browser-skill/bsk screenshot --scope r140-audit
# error: invalid value 'r140-audit' for '--scope <SCOPE>'
#   [possible values: follow, current]
```

The claim's **operative point** is true: `--scope` here is not caller scope — caller
scope is selected by `BSK_SCOPE`/session (`open --scope` is the caller-scope flag),
and `r140-audit` is rejected by this flag. The description "tab scope" is imprecise:
current help calls it a **full-page range** selector (`follow|current`) used with
`--full-page`; it is not a tab selector.

**What this does not prove:** the runtime difference between `follow` and `current`
was not exercised; help text is not behavior.

---

## C6 — evidence hygiene of `r140-browser-smoke/`

**Verdict: FAIL — numeric rows check out, but the package is not reproducible from
the repository**

Checks (raw: `raw/c6-smoke-artifact-checks.log`, `raw/c6-example-open.log`):

| AVAILABILITY statement | measured |
| --- | --- |
| `example.png` PNG 1176×746, 91,988 bytes | `file`/IHDR = 1176×746, `stat` = 91988, sha256 `f52b43d3…38fb` — **true** |
| `bsk doctor` → `ok protocol compatible`, `ok extension connected 1 browser(s)`, `ok browser protocol compatible`, `ok feature availability` | re-ran on home4: same four `ok` lines (plus the documented auto-update WARN) — **true** |
| `bsk browsers` lists `chrome 157.0.0.0`, `EXT 0.5.0` | re-ran: `browser_name chrome`, `browser_version 157.0.0.0`, `extension_version 0.5.0`, `extension_protocol_version 1.9` — **true** |
| `bsk open https://example.com` → VOM `@e1 link "Learn more"` | re-ran: `@e1 link "Learn more" [→ iana.org]` — **true** |
| sha256 of tarball / binary | verified against a fresh download (C1) — **true**, but no asset or checksum file exists in the evidence directory |
| "Artifacts in this directory: `example.png` …, plus the command transcripts quoted in the round report" | **false**: the directory contains exactly two files (`AVAILABILITY.md`, `example.png`); a search for the claim strings (`protocol major mismatch`, `4e4f1418`, `91988`, `bsk screenshot`) across `dev/agent-workflow/evidence/` found no r140 browser-skill transcript. The whole directory is untracked (`git status`: `?? dev/agent-workflow/evidence/r140-browser-smoke/`) |
| "`~/.local/bin` and `~/.bsk` are read-only on this host" | **untested** (out of bounds by the audit's red lines) |

The PNG is at least a genuine example.com capture: opening it shows the current
localized example.com text (`该域名仅用于文档示例…` + "This domain is for use in
documentation examples…"), matching a fresh `bsk open https://example.com`.

Flags (claims resting on nothing on disk today):

1. **No command transcripts.** The doctor output, the VOM, the screenshot command,
   the 0.5.0→0.6.0 auto-update observation and the `protocol major mismatch` text are
   all quoted only inside AVAILABILITY.md; the raw runs (including the ones this
   audit re-performed) are not in the package. The sentence promising transcripts "in
   the round report" has no on-disk referent.
2. **Provenance is external + scratch.** The digest lines are true but only
   re-derivable by re-downloading from GitHub; the pinned binary/home live in
   `.artifacts/` (gitignored scratch, not evidence), and home4 is shared mutable
   state owned by another round.
3. **Timing claim mismatch.** AVAILABILITY says ~8 s; this audit measured <1 s. Not
   false, but it shows the number was environment-dependent and is unpinned.
4. The `example.png` bytes are real and correctly described; the *command* that
   produced them is not preserved.

**What this does not prove:** I cannot prove the missing transcripts never existed
outside the repo (e.g. in a chat report), only that they are absent from the
repository now. Nor can I prove `example.png` was captured by the same 0.5.0 run
described — only that it is a plausible, correct-sized example.com capture.

---

## Side effects / hygiene of this audit

- Wrote only under `.artifacts/r140-audit/` and
  `dev/agent-workflow/evidence/r140-browser-audit/`.
- Own ports used: 52801, 52802 (0.6.0 tests), 52812, 52813 (C2). No process was left
  listening after any command (last check: `ss -ltn` showed no `:528*` listeners).
- `v050/bin4` untouched (still `dr-xr-xr-x`, binary sha `15ba60…`); no shared daemon
  was killed or restarted by me. Honest disclosure: `bsk status/browsers/doctor`
  against `BSK_HOME=…/v050/home4` auto-started daemons inside this sandbox's
  per-command pid namespace, which appended normal log lines / rewrote
  `daemon.json` in home4 (the CLI does this when it cannot reach a daemon). No
  configuration, pairing or binary was changed there; `update-state.json` remained
  `skipped/not_writable`.
- No git commit/push/tag/merge; nothing staged.

## Bottom line

The pinned-pair story is operationally real on this host (C1, C2, C4, C5 confirm;
C3 is the one live claim I could not reproduce because the extension probes only the
forbidden shared port). The evidence package, however, is a conclusion plus one PNG,
not a raw-evidence pack (C6): the version-skew and auto-update claims survive
re-testing, but a trial user cannot audit them from the repository.
