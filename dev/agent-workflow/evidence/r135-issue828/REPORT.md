# Round 135 — issue #828: every RELATIVE fs locator is `LANE_DENY` on a governed Member

fix commit: `c1d6e46585627fd2ba872db0830b66e102eefe10` (`fix(vnext): judge a relative fs locator in the
body's coordinate space (#828)`)
evidence head (gates were run here): `d5d020af0e37983c1469c35b0f82cac7160e4e08` (`docs(evidence): record the
round 135 #828 relative-locator fix and probe it live`)
final head: the gate-log/append commit on top of it (this file's gate numbers and the `gates/*.log` outputs
are committed there; that commit changes no product, test, dist or doc **statement**, only this table,
the gate logs and the append-only router log)
tag: `v0.3.0-trial.7` → annotated tag on the final head (see §12)

All claims below are labelled **observed** (measured this round, with the artefact named) or
**inferred** (reasoned from code/other evidence, not measured).

---

## 1. Symptom and root cause (observed)

On a governed Member (Worker with `fs.read` / `fs.write` lanes over its workspace), **every relative fs
locator was refused**, while the same call spelled absolutely was allowed:

```
grep {"pattern":"X","path":"."}
  → LANE_DENY: fs.read "." is outside the binding's fs.read lane (policy generation a5sf1:…)

glob {"pattern":"*.md"}        → works (path defaults to binding.workspaceRoot)
read {"file_path":"/abs/inside"} → works
```

Root cause — **two coordinate spaces, one verdict**:

- The admission centre judged `locatorOf(tool, args)` — the **raw relative string** — against lanes
  whose allow rules are **absolute** paths. `member-io-policy`'s `keyCovers` refuses an
  absolute-vs-relative pair by construction, so a relative locator could never be covered by any
  absolute allow rule: `LANE_DENY` was structural, not a policy decision.
- The **tool body** resolves the same locator against the agent's cwd, which for a Member is its
  workspace root (`path.resolve(cwd, arg)`; the public `grep`/`glob` schema text promises exactly
  that). So the body would have read the right file, but admission never let it run.
- `glob` with no `path` was unaffected because `judgedLocator` substitutes `binding.workspaceRoot`
  from `DEFAULTED_LOCATORS` — an absolute path. That asymmetry is the tell.

The bug is in admission, **not** in the lane algebra: no deny rule is wrong, the decision was simply
taken in a different space than the execution.

**Live symptom before the fix** is the issue #828 report; this round captured the **unit-level red**
(§4) and the **post-fix live green** (§6). A pre-fix live reproduction on this host was *not* run
this round (recorded as UNVERIFIED in §10), because the red unit arms exercise the real `admit()`
and fail exactly on the relative arms (`01-unit-red-without-fix.log`).

## 2. Fix (CORE PATCH BUDGET = 0 — every seam is public, no upstream file touched)

Owner ruling implemented verbatim: resolve a relative locator **lexically against
`binding.workspaceRoot`** (`path.resolve`, the tool body's own semantics); `..` that escapes the lane
still lands outside and is still DENY; a relative locator with **no** `workspaceRoot` keeps today's
refusal (no `process.cwd()` fallback).

| file | change |
| --- | --- |
| `packages/runtime/src/plugin/vnext/admission.ts` | new `resolveLocatorCoordinate(locator, workspaceRoot)`: absolute → unchanged; undefined/non-absolute root → unchanged; else `path.resolve(root, locator)`. `judgedLocator()` applies it **only for the `fs.read` / `fs.write` axes**; the process axis keeps its recorded-context behaviour and the defaulted-locator path is untouched. The verdict and `invocationFactsOf` both consume this one function, so the decision and the recorded locator share one value **by construction**. |
| `packages/runtime/member-io-policy/src/provider-capabilities.ts` | `PathGuardInput.base?: string`; `resolveAgainstBase(locator, base)` (no base → locator unchanged). `resolveTargetIdentity({base})` and `evaluateLocatorAccess` resolve **once**, before *both* the authored-string decision and the provider resolution, so when a base is supplied the guard has **no `process.cwd()` dependence**. |
| `packages/runtime/test/vnext-admission.test.mjs` | ADM-180 / ADM-181 / ADM-182 (see §3), added to an already-collected suite. |
| `packages/runtime/dist/**` (7 files) | rebuilt from source (`tsc -p packages/<pkg>/tsconfig.build.json` for contracts, domain, storage, runtime, tools, remote, client, testkit, then `scripts/place-dist-glue.mjs`: 40 placements, byte-identical). Committed because the host runs the committed build. |

The exact resolved-path rule (one sentence):

```
isAbsolute(locator)                       → locator
workspaceRoot defined && isAbsolute(root) → path.resolve(workspaceRoot, locator)
otherwise                                 → locator        (unchanged; refused as today)
```

applied to the `fs.read` / `fs.write` axes only.

Deliberately **not** done: `..` is not folded inside an *authored absolute* path (ADM-111 keeps the
centre's verdict; the provider face owns that decision), and no deny is relaxed — the escape arms in
§3 are the same code and wording family as before.

Why admission is the fix point (inferred from code, `agent-bindings.mjs` ~1840):
`bindingFromCompiledMember` fills `workspaceRoot` from the Member child session's `header.cwd`
(absolute), so `binding.workspaceRoot` is live-effective; `createMemberFsGuard` likewise receives the
absolute `hostPath` through `processPath`, so the provider `base` is optional and currently unused by
live callers — adding it closes the same two-space hole on the provider face without a second
coordinate source.

## 3. Tests (all collected; no new test file, so the catalog manifest does not move)

`packages/runtime/test/vnext-admission.test.mjs:9791 / :9842 / :9859`

| test | what it pins |
| --- | --- |
| **ADM-180** — *every relative fs locator is judged in the BODY coordinate space (issue #828)* | Loops **both** guard branches (`binding` Member ceiling **and** `perTool` EffectiveIo restriction) × `fs.read` (`read`, `read_image`, `grep`, `glob`) and `fs.write` (`write`, `edit`) over the real `admit()`. Allow arms: `docs/x.md` → `/work/a/docs/x.md`; `"."` → `/work/a`; `"./x"` → `/work/a/x`; `sub/../x` → `/work/a/x`. Escape arms: `../outside` → `/work/outside`; `sub/../../outside` → `/work/outside` — both DENY `LANE_DENY` with reason matching `is outside the (binding's|tool's compiled) fs\.(read|write) lane` (the **same code and wording family as absolute-outside**). Plus absolute-inside ALLOW / absolute-outside DENY, and `docs/../notes.md` ALLOW recording `/work/a/notes.md`. **Control**: every allow arm asserts `facts.locator` is byte-equal to `path.resolve('/work/a', arg)`. |
| **ADM-181** — *a relative locator with NO workspaceRoot keeps today's refusal (no cwd fallback)* | `workspaceRoot: undefined` → `LANE_DENY`, `facts.locator` stays `docs/x.md`; absolute-inside still ALLOW. Proves the fix did not introduce a hidden `process.cwd()` base. |
| **ADM-182** — *the provider guard resolves a relative locator against the SAME base, not process.cwd()* | Real temp dirs; `process.chdir()` into an `elsewhere` directory; `evaluateLocatorAccess({lane, locator: '.', base: inside})` → **allow** and `resolved === inside`; `needle.md` → allow; the same verdict when cwd *is* inside; `../outside.md` → deny `PATH_NOT_ALLOWED`; cwd restored and temp trees removed in `finally`. |

## 4. Red → green (observed)

```
$ node --test --test-name-pattern='ADM-18[0-2]' packages/runtime/test/vnext-admission.test.mjs
# before the fix (01-unit-red-without-fix.log)
✖ ADM-180 … ('deny' !== 'allow')
✔ ADM-181 … (already refused — the no-root control)
✖ ADM-182 … ('deny' !== 'allow')
ℹ tests 3  pass 1  fail 2                       → exit 1

# after the fix (02-unit-green-with-fix.log)
✔ ADM-180   ✔ ADM-181   ✔ ADM-182
ℹ tests 3  pass 3  fail 0                       → exit 0
```

The failure message of the red ADM-180 arm is the product symptom in miniature: a relative locator in
the body's space came back `deny`.

Regression suites (observed):

| suite | result |
| --- | --- |
| `node --test packages/runtime/test/vnext-admission.test.mjs` (`03-admission-suite.log`) | **170 pass / 0 fail**, exit 0 (167 pre-existing + 3 new) |
| `npx vitest run packages/runtime/test/a5sf-path-rules.test.ts a5sf-pd17-fs-policy.test.ts a5sf-pd20-admission-close.test.ts` (`04-a5sf-vitest.log`) | 3 files / **47 pass**, exit 0 |

## 5. Live E2E setup (observed; real host, isolated home, round-134 trial install)

- Installer: `docs/trial/install-trial-profile.sh` against `.artifacts/r135-impl/home` — preflight
  **PASS** (41 row/service pairs, `a5sf-governed-member`), Alpha.6 opt-in absent (`05-install-trial-profile.log`).
  This is the **round-134** installer, unmodified by this round: #828 is a runtime decision defect, not
  an install defect.
- Host: `node_modules/.bin/dsh web --port 3185 --host 127.0.0.1 --no-open` on the isolated home
  (`.artifacts/r135-impl/home3`), plugin installed from this worktree (`file:$PWD`) with the pinned
  pnpm shim (§8.1); mock model `packages/tools/harness/mock-deepseek.mjs`; `/team-remote` MOUNTED;
  the runtime reported **ready** before the handoff.
- Chain: ordinary source session → `handoff.create` (trial blueprint `trial-team`, `schemaVersion 5`)
  → Leader `team_create_member` (template `worker`; Member workspace
  `<home3>/trial-workspace/member`) → four **synchronous** `team_delegate` turns, each carrying one
  Member tool call:
  1. `grep {"pattern":"R135-NEEDLE-…","path":"."}`
  2. `read {"file_path":"probe/r135-needle-….txt"}`
  3. `read {"file_path":"../../r135-outside-….txt"}` (escape by `..`)
  4. `read {"file_path":"<absolute path outside the lane>"}`
- Member child session cwd is the workspace root (observed in the transcript):
  `.artifacts/r135-impl/home3/trial-workspace/member`.

**Deviation disclosed**: the generated profile layer for `home3` was edited from
`bootPhase: create-or-open` to `bootPhase: create` (one line) before boot. The **shipped** installer's
`create-or-open` first boot on a fresh home fails pre-existing:
`[dsh-agent-team] bootstrap FAILED: SessionPersistenceNotFoundError: session "team-root" not found`
(the domain creates a `team-root` row, the session store has no such session yet). That defect is
older than this round, unrelated to #828, and **not fixed here** — it deserves its own issue. Every
other byte of the storefront came from the unmodified installer. The `home3/a5sf-evidence/` directory
the installer creates **must not be deleted** before a run: the guard consults it and `grep`/`read`
fail inside the tool without it (observed when I removed it during cleanup and recreated it).

## 6. Live transcript — the four arms (observed; `e2e/run.log`, `e2e/transcript.json`)

**Relative `grep` with `path: "."` now returns real matches on a governed Member:**

```json
call   {"name":"grep","arguments":"{\"pattern\":\"R135-NEEDLE-mx8uh4h1910e0a\",\"path\":\".\"}"}
result {"isError":false,"content":[{"type":"text","text":
        "Found 1 match\n\n./probe/r135-needle-mx8uh4h1910e0a.txt\nLine 1: R135-NEEDLE-mx8uh4h1910e0a"}],
        "meta":{"shape":"matches","files":[{"path":"./probe/r135-needle-mx8uh4h1910e0a.txt",
        "matches":[{"lineNumber":1,"line":"R135-NEEDLE-mx8uh4h1910e0a"}]}],"truncated":false,"total":1}}
```

**Relative `read` inside the lane succeeds and returns the file:**

```json
call   {"name":"read","arguments":"{\"file_path\":\"probe/r135-needle-mx8uh4h1910e0a.txt\"}"}
result {"isError":false,"content":[{"type":"text","text":
        "<path>…/trial-workspace/member/probe/r135-needle-mx8uh4h1910e0a.txt</path>\n<type>file</type>
         <content>\n1: R135-NEEDLE-mx8uh4h1910e0a\n2: second line\n\n(End of file - total 2 lines)\n</content>"}],
        "meta":{"path":"…/trial-workspace/member/probe/r135-needle-mx8uh4h1910e0a.txt", …}}
```

**Relative path escaping the lane is still refused — same code and wording family as before:**

```json
call   {"name":"read","arguments":"{\"file_path\":\"../../r135-outside-mx8uh4h1910e0a.txt\"}"}
resolved "/home/…/.artifacts/r135-impl/home3/r135-outside-mx8uh4h1910e0a.txt"
lane     "/home/…/.artifacts/r135-impl/home3/trial-workspace"
result  {"isError":true,"content":[{"type":"text","text":
         "Error: LANE_DENY: fs.read \"/home/…/.artifacts/r135-impl/home3/r135-outside-mx8uh4h1910e0a.txt\"
          is outside the binding's fs.read lane (policy generation a5sf1:af0d5b6ddee7543b563253ed9bdb31cf)"}]}
```

**Absolute locator outside the lane is refused identically (the unchanged control):**

```
Error: LANE_DENY: fs.read "/home/…/.artifacts/r135-impl/home3/r135-outside-mx8uh4h1910e0a.txt"
is outside the binding's fs.read lane (policy generation a5sf1:af0d5b6ddee7543b563253ed9bdb31cf)
```

`e2e/run.log` ends with **`E2E PASSED — 30/30 checks`** (exit 0), including: exactly one non-leader
MemberInstance, Member child session cwd = the workspace root, the Member really issued each of the
four calls with the intended spelling, and the Member's model request carried the fs tools it called.
`e2e/mock-requests.json` is the mock wire record; `e2e/host.log` is the host boot log (token redacted).

## 7. Listener discipline (observed)

The driver starts its own host on **3185** and kills it on completion. After the run
(`06-listeners.log`, `ss -ltnp`):

```
LISTEN 0 511 127.0.0.1:3080 0.0.0.0:*
```

Only the stable development instance `:3080` is listening — it was **never touched** (no request, no
home change; `~/.dsh` untouched). Nothing is listening in `318x`/`319x`/`1300x`. The mock model port
(46423) is closed with the process.

## 8. Gates

All gates were run **at the evidence head `d5d020af0`** (which carries the fix commit `c1d6e4658` and the
trial-identity docs; the commit that adds these logs changes no product, test, dist or doc statement).
Full outputs: `gates/01…06-*.log`.

| gate | command | result |
| --- | --- | --- |
| dispatch (ute-vnext-a1) | `node scripts/dispatch-tests.mjs --run --leg ute-vnext-a1` | **pass** `292 tests / 291 pass / 0 fail / 1 source-declared skip`, suites=10 files=10, exit 0 (round 134: 289/288/0/1 — the three new collected tests are the delta) |
| test catalog | `node scripts/test-catalog.mjs --max-uncollected 41 --max-excluded 7` | **pass** `tests=796 refused=0 findings=0`; discovered 744 / excluded 14 / uncollected 38 (same universe as round 134 — the 3 new tests live in an already-collected file) |
| cut closure | `node scripts/ute-cut-closure.mjs --check` | **pass** `deleted=148 references=3 prodRefs=0 distResiduals=0 cut=cut(0/148) dupNames=0 retiredSurfaces=12 placements=self findings=0` |
| P0 assets | `node scripts/ute-p0-assets.mjs --check` | **pass** `modules=37 files=180 lines=69512 cut=cut(148/148) findings=0` |
| docs sync | `node scripts/docs-sync.mjs --check` | **pass** `docs=196 notes=4 plans=152 findings=0 blocking=0 contracts=20` |
| ci-pr-gate (full) | `PATH=<pinned-pnpm shim> node scripts/ci-pr-gate.mjs --full --census-captures 2` | **pass** `pass=10 fail=0 refused=0 skip=0 legs=10 seconds=323.7`, exit 0. Notable legs: `typecheck` clean (tests included), `artifacts-at-head` **HEAD carries its own build** (1955 files, drift 0), `blueprint-fence` no new offending path (dirty 20/55 sites vs baseline 20 identities), `census` 2 captures **604f/7468l, identity set IDENTICAL to the published baseline** (counts moved, set did not — 626/7936 baseline is context, the set is the verdict), `install` frozen-lockfile ok. Full log: `gates/06-ci-pr-gate-full.log`. |

`pnpm typecheck` equivalent was run directly (`./node_modules/.bin/tsc -p packages/<pkg>/tsconfig.json`
for every package with a tsconfig) — all clean; see §8.1 for why the pinned pnpm was needed.

### 8.1 Environment shim used by the full gate (not a product change)

`ci-pr-gate --full` invokes bare `pnpm` in child processes. This session's `pnpm` is 11.28.5 under
corepack while the repo pins 11.7.0, and `$HOME` is not writable, so the gate ran with a scratch shim
(`.artifacts/r135-impl/bin/pnpm`, **untracked**, not part of the deliverable) that execs
`corepack pnpm@11.7.0` with `pnpm_config_store_dir` / `pnpm_config_cache_dir` inside `.artifacts/` and
`CI=true`. Nothing in the repo depends on it.

## 9. Docs truth pass

The fix makes exactly one statement false — the trial identity, which a new tag replaces:

- `docs/TRIAL-GUIDE.md` — header/identity/install commands now name `v0.3.0-trial.7`, plus a dated
  "issue #828 fixed in this tag" section stating the observed rule (relative locators work; `..`
  escape still DENY; absolute behaviour unchanged) and the honest limits (§10).
- `docs/STATUS.md` — the dated CURRENT snapshot's trial identity line now names `v0.3.0-trial.7`
  (round 135, issue #828).
- `package.json` — `version` = `0.3.0-trial.7`.
- `dev/agent-workflow/SESSION_ROUTER_LOG.md` — one appended round-135 entry (append-only).
- `docs/BLUEPRINT-VERSIONS.md`, `docs/ROUTER_RULES.md`, `docs/TEST_METHODS.md`,
  `docs/plans/active/alpha5-sandbox-first/*` — **no change**: nothing in them states anything about
  relative locator admission; the bug was in the admission centre, not in a documented contract.

## 10. UNVERIFIED / BLOCKED (stated as such)

- **Pre-fix live reproduction on this host** — *not run this round*. The symptom is reproduced by the
  red unit arms over the real `admit()` and by the issue report; the post-fix live run is observed.
  Marking this UNVERIFIED rather than implying a live before/after pair.
- **Symlinked workspace roots** — the fix is lexical (`path.resolve`); no symlink arm was measured in
  the live host. The provider face's symlink refusal still runs after the lexical step (ADM-182 covers
  the base, not symlinks). UNVERIFIED.
- **`create-or-open` first boot on a fresh home** — pre-existing failure, reproduced twice
  (`SessionPersistenceNotFoundError: session "team-root" not found`); worked around in this round's
  home (§5). **Not fixed here.**
- **`a5sf-evidence/` requirement** — the guard needs the installer-created evidence directory; its
  absence makes `grep`/`read` fail inside the tool. Behaviour disclosed, not investigated this round.
- **Real model** — the live run used the scripted mock model (as in rounds 130–134). A real-model
  turn is still ENV-LIMITED (no `DEEPSEEK_API_KEY`).
- **Alpha.6 approval chain** — untouched and still not reachable in the stock trial (#825/#829/#830).

## 11. UNFIXED (explicitly out of scope, left open)

The following issues remain open and are **not** addressed by this round:

- **#825** — approval-chain / alpha6 wake delivery gaps (Officer approvals unavailable in stock trial).
- **#826** — see the issue tracker; no claim made here.
- **#829** — Alpha.6 opt-in / approval semantics in the trial guide.
- **#830** — (as filed) not touched by this round.
- **#824** — not touched by this round.
- **`create-or-open` first-boot defect** (§10) — no issue number yet; should be filed.

None of these is made worse by this fix; the admission change only adds the body's coordinate space
for `fs.read`/`fs.write` relative locators and leaves every deny, every absolute verdict, and every
process/tool-authorization rule as it was (ADM-180 escape arms + 170-test admission suite).

## 12. Release posture

- `release BLOCKED` unchanged; no `V@B`, no matrix grade, no `PRODUCT-PROVEN`.
- PR #822 stays **DRAFT**; no merge, no release.
- `CORE PATCH BUDGET = 0`: no upstream file touched, no patch, no vendoring.
- `v0.3.0-trial.1` … `.6` are **not moved**; `v0.3.0-trial.7` (if cut) is a new annotated tag on the
  final evidence head and its object + peel are recorded in the settlement comment on PR #822.

## 13. Reproduce from scratch

```bash
cd .worktrees/vnext-a1-cut       # branch vnext/a1-cut, HEAD = the fix head
# 1. unit: red without the fix, green with it (restore the two source files to see red)
node --test --test-name-pattern='ADM-18[0-2]' packages/runtime/test/vnext-admission.test.mjs
node --test packages/runtime/test/vnext-admission.test.mjs
# 2. gates (see §8 for exact commands; pnpm shim in §8.1 for the full gate)
node scripts/dispatch-tests.mjs --run --leg ute-vnext-a1
node scripts/test-catalog.mjs --max-uncollected 41 --max-excluded 7
# 3. live E2E (isolated home, own port; writes go to .artifacts only)
node .artifacts/r135-impl/head.mjs
```
