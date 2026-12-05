# Round 138 — issue #830 / #825: a trial blueprint that actually authorises a governed Worker run

Status: **FIXED and verified live on a real host**, stock install (round-134 installer layout),
isolated `DSH_HOME` inside the worktree, port 3187.

- Issue #830: `docs/trial/trial-team.v5.yaml` declared **no** `toolBindings[]` and no execution
  boundary, so no tool-level execution authorization was ever compiled and a Worker's `bash` was
  refused `ADMISSION_EXECUTION_UNAUTHORIZED`.
- Issue #825 gap: `memberIoCeilings.ask` was empty, so an authored `io.ask` lane was refused
  `LANE_DENY` and no Alpha.6 case leg could exist on the trial document.

Both are fixed on the shipped trial document, and the whole path is measured end to end
(31/31 automated checks, transcript in `live/`).

---

## 1. What the blueprint now authorises (OBSERVED)

`docs/trial/trial-team.v5.yaml` (still **v5**, one `schemaVersion`), diff in `blueprint.diff`
(126 lines). Two header sections state the contract in the document itself:
*"WHAT THIS DOCUMENT AUTHORISES (issue #830)"* and *"THE APPROVAL LANE"*.

Two `toolBindings[]` entries — the minimum that makes the trial task runnable and nothing more:

| # | owner / name | authorization | io ceiling | execution boundary | why it is there |
|---|---|---|---|---|---|
| 1 | `dsh.subprocess` / `bash` | `allow` | read `all`, write `all`, network `allow` | `implementationOrigin: dsh-native`, `executionBoundary: confined-subprocess` | without it a Worker cannot run *any* shell command: the process class needs a binding **and** an execution boundary, otherwise admission answers `ADMISSION_EXECUTION_UNAUTHORIZED` (#830) |
| 2 | `dsh.fs` / `write` | `allow` | read restricted `allow: ["@WORKSPACE@"]`; write restricted `allow: ["@WORKSPACE@"]` + **`ask: ["@WORKSPACE@/approvals"]`**; network `deny` | `implementationOrigin: dsh-native`, `executionBoundary: trusted-host` | carries the one approval lane: `approvals/` writes are not allowed outright, they raise an admission ask that becomes a real Alpha.6 case leg (#825 gap) |

Where the boundary is, stated precisely:

- The **execution** authorization is `bash` limited to the product's confined-subprocess backend.
  It is *not* a host shell: the process runs under the product's confinement, and the Member's own
  io lanes still apply on top (admission = Member ceiling ∩ tool binding).
- The **read/write** authorization is the single `@WORKSPACE@` subtree (the installer substitutes
  the absolute trial-workspace path). Network for the fs tool is `deny`.
- The **one** place a governed write is *not* allowed outright is `<workspace>/approvals/`. It sits
  deliberately **inside** the allow-covered subtree: an ask locator outside the allow subtree is
  dropped by the lane intersection and degrades to a plain `LANE_DENY` with no reviewable request.
- The ask lane rides the **write** lane on purpose. Per-call ask on the process class is
  unsupported by product ruling; read asks have no consumer; `dsh.fs/write` ask is consumable
  (`authorizeAskWithReceipt` in the member fs guard spends a one-shot grant before the body runs).
- Everything else stays **deny-by-default**: no allow lane was widened, no deny relaxed, no
  approval weakened, no ask converted into a hold-then-grant.
- `reviewRouting` is unchanged (`enabled: true`, `officer`, `leaderExceptions: []`,
  `whenOfficerUnavailable: hold`), and the install layer keeps `alpha6ReviewRouting: true` +
  `alpha6WakeIntentPath` (round 137's opt-in; the installer now writes both and prints
  `ALPHA6-OPT-IN: present — Officer review routing is ENABLED in this generated layer.`).

Tool bindings are **Team-scoped** (no per-template association in v5), so both entries apply to
the Officer too. That is disclosed in the blueprint comments rather than hidden.

## 2. Chain of custody: the live run used *this* document (OBSERVED)

`contentHash` is computed over the parsed document, so the placeholder form and the substituted
form hash differently. Both are recorded, and the link between them is byte-exact:

| form | file | `contentHash` |
|---|---|---|
| shipped (placeholder, as committed) | `docs/trial/trial-team.v5.yaml` | `sha256:d8cb5f2fb2bd403c357b9e4cd2f0c47a0df53c1c4dca721216be1fad97183dd7` |
| installer-substituted (what the host parsed) | `sed 's\|@WORKSPACE@\|<abs trial-workspace>\|g'` | `sha256:d572c5767b5e2920bc821761ae487e8692ee402df61b5a2ad65735f05310d07e` |

Evidence: `gates/01-blueprint-validate.log` shows both ACCEPTED lines; and

```
$ sed 's|@WORKSPACE@|<abs trial-workspace>|g' docs/trial/trial-team.v5.yaml > substituted.yaml
$ diff -q substituted.yaml <live run's saved source, extracted from the host store>
SUBSTITUTED==LIVE-SOURCE (byte identical)
```

The live run's saved source was extracted from the durable store
(`.artifacts/r138-live/home/storages/team_domain.json` → `blueprint_registry["trial-team@1"].source`),
and its `contentHash` is exactly the substituted hash above — the same value that appears in every
durable case leg, decision row and session row of the run. So the evidence belongs to the shipped
file, modulo the documented installer substitution, and to no other revision.

**Every pinned `contentHash` for the trial blueprint is re-recorded this round** — the pinned value
is now `sha256:d8cb5f2fb2bd403c357b9e4cd2f0c47a0df53c1c4dca721216be1fad97183dd7`
(`scripts/blueprint-validate.mjs`, gate log above).

## 3. The live run (OBSERVED) — `live/`

Setup, all stock paths:

- `live/../install/provision.sh`: fresh `DSH_HOME` at `.artifacts/r138-live/home`,
  `dsh plugin --profile web add "file:$PWD"` (log: `install/plugin-add.log`), then
  `TRIAL_WORKSPACE=$DSH_HOME/trial-workspace docs/trial/install-trial-profile.sh`
  (log: `install/trial-profile.log`, preflight `TRIAL-PROFILE-PREFLIGHT: PASS`).
  No hand-edited config, no patched layer, no fake rows.
- Host: `node_modules/.bin/dsh web --port 3187 --host 127.0.0.1 --no-open` with
  `DSH_HOME=.artifacts/r138-live/home`; model = scripted mock via `DEEPSEEK_BASE_URL`
  (labelled: **the Worker's turn is a scripted mock, not a real-model turn** — see §7).
- Driver: `.artifacts/r138-live/e2e-driver.mjs` (copy in `live/e2e-driver.mjs`).
- Result: **`E2E PASSED: 31/31 checks`** (`live/run.log`, full transcript `live/transcript.json`).

Selected measured facts (ids are real, from the run):

- Handoff root session `session-handoff-b535c3ede7a803c3b31d5a923f8f8d1b4d25b84a`; Leader
  `inst-leader`; **Officer** `inst-1o0yg0b0lhng` (`session-team-child-0e17896292614e61424c043c042b4e7a`);
  **Worker** `inst-0i1vgby1vb7f` (`session-team-child-442f329644753d2491f60a1f6b7ec400`,
  `lifecycle: RUNNING`, workspace = the trial workspace). Leader → Worker creation went through
  `team_delegate` (`admissionCode: ADMISSION_OPEN`).
- **Worker shell execution is real** (`live/worker-bash.json`): the mock Worker called `bash`; the
  tool result is a normal result, not a refusal, carrying the `printf` sentinel:

  ```
  R138-BASH-mx936as1b7654e
  [Command finished with exit code 0]
  ```

  and the sentinel was read back from disk —
  `<trial-workspace>/r138-sentinel.txt` = `R138-BASH-mx936as1b7654e`
  (`sentinelOnDisk` in the same file). **This is the check that #830 used to fail.**
- **Alpha.6 case leg: YES, two of them** (allow arm and deny arm):
  - allow arm: request `ctrl-1usspca16mjzqd132rujo0hf`, case `case-1avwzef0rbvkig0xid81t1fj`,
    tool `dsh.fs/write`, target `<workspace>/approvals/ack.txt`, `executionCoupling: inline`,
    `reviewAuthority: leader`, durable wake routed → delivered to the Officer;
  - deny arm: request `ctrl-1xqwpwo1jgynn91a9518e00p`, case `case-0y24mg60rtvmvl1evxfu0008`,
    target `<workspace>/approvals/denied.txt` — **a case per ask, never a reused identity**.
- **Routing reached the Officer and was confirmed durably**: `team-review-wake-routed`
  (`recipientInstanceId: inst-1o0yg0b0lhng`, `deliveredToSessionId: session-team-child-0e17…`) and
  `team-review-wake-delivered` (`factSequence: 7`, joined by `requestToken`); the Officer child
  session actually holds the wake input, and the rendered wake text is the round-136
  `[team-review-wake wakeId=…]` form.
- **Leader visibility is honest**: Alpha.6 sends no Leader push; the Leader saw the pending case
  through `team_list_pending_control` (`status: pending`, `summary: admission ask: write (…)`).
  Durable ledger summary: `control-request-recorded: 2, team-review-wake-routed: 2,
  team-review-wake-delivered: 2, control-decision-recorded: 2`, plus work/lifecycle facts.
- **Officer decision path is real and distinguishable, not fabricated**:
  - allow → `decision: allow, decider.role: member, effectiveReviewAuthority: leader`; the granted
    write then executed for real: `<workspace>/approvals/ack.txt` = `R138-ACK-mx936as1b7654e`;
  - deny → `decision: deny`; the write was refused
    `ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-…" is deny; the call is
    refused` and **no file exists on disk** afterwards.
  A deny is a decision, not a fault: the refusal names the durable decision code.
- `team.getProjection` reports the real instance ids `["inst-0i1vgby1vb7f","inst-1o0yg0b0lhng",
  "inst-leader"]` (`live/projection.json`).
- Listener hygiene (`gates/00-listener-proof.log`): no listener on the 3180 band before boot;
  after `dsh web --port 3187` the socket is
  `LISTEN 0 511 127.0.0.1:3187 … users:(("MainThread",pid=8,fd=21))`, `GET / -> HTTP 404`
  (the server answers; the Web entry is not served at `/`), SIGTERM by pid, then **none**.

## 4. Three real defects found by running it, and fixed (not worked around)

All three are genuine plugin-side defects, fixed in `packages/runtime/**` — **CORE PATCH BUDGET = 0
is untouched**: upstream DSH is not patched, all fixes are in this repository's own plugin.

1. **A mounted ToolBinding realm broke host boot** (`runtime-fixes.diff`, `realm-lane.mjs`).
   `SERVICE_MOUNT_FAILED: native tool module [null] registered UNCOVERED name(s) ["write"]` —
   declaring `dsh.fs/write` as a Team tool binding makes the governed preset lane mount `tool-fs`,
   and the mount partitioning did not scope per-realm mounts. Fix: `partitionMounts(specs, realm)`
   + `mountOf(spec)`, with explicit refusals `BINDING_REALM_INVALID`, `BINDING_OWNER_UNRESOLVED`,
   `BINDING_OWNER_AMBIGUOUS`. Regression: `ADM-183` in
   `packages/runtime/test/vnext-admission.test.mjs` (suite 172 pass / 0 fail), plus a clean
   `boot-smoke` run.
2. **An over-long refusal reason masked the refusal** (`runtime-fixes.diff`,
   `settlement-port.mjs`). The settlement store caps `reason` at 512 chars
   (`SETTLEMENT_INPUT_INVALID`). A 516-char admission-ask reason surfaced as
   `ADMISSION_SETTLEMENT_FAULT … reason is longer than 512 characters` instead of the true
   `IO_ASK_RECEIPT_UNPREPARABLE` / `PATH_RESOLUTION_UNSUPPORTED`. Fix: `REASON_MAX = 512` +
   `boundedReason()` (leading prose + ` … sha256:<16 hex>` digest) at the three store call sites.
   The refusal still fails closed and still reports its real code. Regression: `ADM-183b`.
   (The underlying *behaviour* is correct and now documented: preparing an approved-write receipt
   canonicalises the **parent** path, so `<workspace>/approvals/` must exist; the trial task
   creates it first.)
3. **The first routed ask permanently broke `team.getProjection`** (`projection-fix.diff`,
   `packages/runtime/src/plugin/projection-source.ts`). The closed `FACT_TYPE_CATEGORY` map had no
   row for `team-review-wake-routed` / `team-review-wake-delivered`, so every projection read after
   any Alpha.6 ask threw `TEAM_PROJECTION_SOURCE_LEDGER_CATEGORY_UNKNOWN` — and because the ledger is
   append-only, that break was permanent for that Team. (Round 136 passed only because it read the
   projection before any ask existed; the closed-set guard test scans tracked `.ts` only and was
   blind to the `.mjs` writers.) Fix: two constants + two `control` map rows.
   New test `packages/runtime/test/r138-review-wake-projection.test.ts` (4 tests) builds a world,
   appends both wake facts, reads through the real domain read port; proven **RED** before the fix
   (`TEAM_PROJECTION_SOURCE_LEDGER_CATEGORY_UNKNOWN … 'team-review-wake-routed'`) and green after.

## 5. Tests added / changed (OBSERVED)

| file | test | result |
|---|---|---|
| `packages/testkit/test/round130-skill-contract.test.ts` | `the shipped trial declares the tool-level execution authorization a Worker run needs (issue #830)` | 10/10 in that file |
| `packages/runtime/test/vnext-admission.test.mjs` | `ADM-183 — a mounted ToolBinding realm partitions the governed native mount…`, `ADM-183b — an over-long refusal reason does not mask the refusal (round 138, issue #830)` | 172 pass / 0 fail |
| `packages/runtime/test/r138-review-wake-projection.test.ts` | wake facts project as `control`; unknown-fact guard still closed | 4 pass (RED proven first) |
| `scripts/trial-profile-preflight.test.mjs` | `PASS reports the Alpha.6 opt-in the shipped layer writes (round 138)` | 5/5 |

### 5.1 The full root suite found four more things — two of them product requirements

The `--full` root suite at the round-138 head was not green on the first pass. Every finding was
real; none was silenced:

1. **`p4t6-session-event-scan`** — the new spec is a scannable path and must be BOOKED. Added lane
   `ROUND138ISSUE830` (`packages/testkit/test/p4t6-bookings/round138issue830.json`), 1341 → 1342,
   with the measured arithmetic in the booking's `tieNote`. The ledger's RED-first controls still
   prove it reddens on any unbooked new file.
2. **`a4pr0a-fact-type-closed-set` C3 — a real PRODUCT requirement**: the client's ledger summary
   classifies over its OWN mirror map (`packages/client/src/model/ledger-adapter.ts`), so the two
   wake fact types had to be mirrored there too. Without it the client summary computes exactly the
   unknown-category break the host fold had. The **client product bundle**
   (`packages/client/composition-shim/client-bundle.js`, tracked install surface) is **rebuilt in the
   same commit** by `scripts/build-client-composition.mjs`; `check-artifacts-committed` reports
   `verdict=ok … 1959 files` at the final head.
3. **`a4pr0a` C1b** — the residual (registered-but-not-derived) pin gains the wake pair, with the
   measured reason recorded in the test: their writer is the `.mjs` half of the runtime, which that
   `.ts`-only production-writer derivation cannot see — the same blind spot that let the types live
   unregistered until the live run threw.
4. **`a6-pr3-lane-hygiene`** — the law is "no production file imports or references the lane", with
   exemptions BY EXACT PATH. The two projection **categorisers** (host fold + client mirror) and the
   **generated bundle built from the client mirror** are exempt by name, because they name the fact
   type strings only: they import nothing, route nothing, deliver nothing. Every hand-written
   consumer is still a finding.

Result at the final head: **`Test Files 607 passed (607)` / `Tests 7494 passed (7494)`**
(`gates/09-full-root-suite.log`). The first-pass failures are visible in the git history (the
`fix(guards)` commits), not hidden.

## 6. Docs updated

- `docs/TRIAL-GUIDE.md` — "run a real task" instructions rewritten to the measured workflow
  (the `ALPHA6-OPT-IN` / `ALPHA6: opted in` preflight lines, the tool-level execution authorization
  row, the write-ask lane, the parent-directory realpath requirement, "no Leader push — poll
  `team_list_pending_control`", the `approvals/`-first ordering), plus §11 (limitations, including
  the wake-projection defect found and fixed) and §12 (evidence row, tag refs `trial.10`).
- `docs/BLUEPRINT-VERSIONS.md` — v5 and v4 rows corrected: `toolBindings` authorization **plus**
  `execution.executionBoundary` are what create tool-level execution authorization; absence is
  `ADMISSION_EXECUTION_UNAUTHORIZED` (#830). The old "document-face binding only, not an executed
  effect plane" wording was false and is gone.
- `.agents/skills/team-blueprint-authoring/SKILL.md` — what `toolBindings[]` authorises, how to
  author a real fs-write ask lane, the parent-directory rule, the Team-scoped caveat; §10 rewritten.
- `.agents/skills/team-leader-operations/SKILL.md` — "Officer review depends on the install layer"
  (an Officer row alone is not a promise; check the ask lane exists).

## 7. Limitations — UNVERIFIED / UNFIXED (explicit)

- **The Worker's turn in this run is a scripted mock**, not a real-model turn: no model key was
  available to this session. The *execution* itself is real (a real `bash` tool call admitted,
  executed and its file side effect read back), but the decision to call it was scripted. A
  real-model repetition remains **UNVERIFIED**.
- `pwsh` shell-class execution on the trial document is **UNVERIFIED** (Linux host; only `bash`
  was exercised).
- A real **hold** end-to-end (`whenOfficerUnavailable: hold`, Officer unavailable) is **UNVERIFIED**.
- Issue **#829** (`builtinToolDeny` chicken-and-egg) remains **open / UNFIXED** — no `builtinToolDeny`
  rows were added, per constraint.
- Issue **#831** remains **open / UNFIXED**.
- Issue **#824** remains **open / UNFIXED**.
- The approved-write receipt path canonicalises the parent directory: writing into a
  non-existent directory yields `IO_ASK_RECEIPT_UNPREPARABLE` / `PATH_RESOLUTION_UNSUPPORTED`
  (now reported honestly thanks to fix 2). The trial task creates `<workspace>/approvals/` first;
  a product-side improvement is not part of this round.
- Tool bindings are Team-scoped, so the fs-write ask lane applies to the Officer as well. It is
  disclosed in the blueprint; a per-template binding scope does not exist in v5.

## 8. Gates at the final head (OBSERVED)

Every transcript below was produced at head `655cd4d75e61c3ce05ccf427d136068f7eae418e` (the
version-bump commit; the evidence commit that follows it changes no product, test or doc-semantics
byte, so the settlement covers the head carrying these logs). Each file names the head and the exact
command in its first two lines.

| gate | command | result |
|---|---|---|
| `ute-vnext-a1` dispatch | `node scripts/dispatch-tests.mjs --leg ute-vnext-a1 --run` | exit 0, `suites=10 files=10`, set `sha256:1f22964acad6e88b4f097d536a0ffb18c9b0179bd235b0bc46e0667c285abd0f` |
| blueprint validation | `node scripts/blueprint-validate.mjs docs/trial/trial-team.v5.yaml` + the `@WORKSPACE@`-substituted form | both **ACCEPTED**: shipped `contentHash=sha256:d8cb5f2fb2bd403c357b9e4cd2f0c47a0df53c1c4dca721216be1fad97183dd7`, substituted `sha256:d572c5767b5e2920bc821761ae487e8692ee402df61b5a2ad65735f05310d07e`; substituted file is **byte-identical** to the source the live run loaded (`SUBSTITUTED==LIVE-SOURCE`) |
| test catalog | `node scripts/test-catalog.mjs --allow-uncollected` | `tests=799 digest=sha256:29655fc1…b2664 refused=0 findings=0`; UNCOLLECTED 38 unchanged (pre-existing, reported not refused) |
| cut closure | `node scripts/ute-cut-closure.mjs --check` | `UTE-CUT-CLOSURE pass deleted=148 … findings=0` |
| P0 assets | `node scripts/ute-p0-assets.mjs --check` | `UTE-P0-ASSETS pass modules=37 files=180 lines=69512 … findings=0` |
| docs sync | `node scripts/docs-sync.mjs --check` | `findings=0 blocking=0 contracts=20 pairs compared`, authority pointer digest verified |
| full root suite | `npx vitest run` | **`Test Files 607 passed (607)` / `Tests 7494 passed (7494)`** |
| merge gate | `node scripts/ci-pr-gate.mjs --full --census-captures 2` | **`DSH-CI-VERDICT pass pass=10 fail=0 skip=0 refused=0`**; `artifacts-at-head` `verdict=ok compared=1959 drift=0`; census captured 607f/7494l twice with identical identity sets |
| listener proof | boot/capture/kill/re-check inside one call | band clear → `127.0.0.1:3187` LISTEN (pid captured from `ss -ltnp`) → SIGTERM → band clear; `gates/00-listener-proof.log` |

The one command that is *not* part of the standard battery is the listener proof: it exists because
this round started a real host, and the round's own rule is that every listener started is killed and
the empty band is proven afterwards, not asserted.

## 9. Files in this evidence directory

- `blueprint.diff` — the trial blueprint change (authorisation + boundary, 126 lines).
- `runtime-fixes.diff` — `realm-lane.mjs` + `settlement-port.mjs` + the two admission tests.
- `projection-fix.diff` — the wake-fact projection fix.
- `preflight.diff` — the installer/preflight Alpha.6 opt-in reporting.
- `install/` — `provision.sh`, `plugin-add.log`, `trial-profile.log`, `provision.log`.
- `live/` — `run.log` (31/31), `transcript.json`, `allow-arm.json`, `deny-arm.json`,
  `worker-bash.json`, `durable-facts.json`, `team-domain.json`, `projection.json`,
  `handoff.json`, `installed-layer.json`, `host.log`, `e2e-driver.mjs`.
- `gates/` — `00-listener-proof.log`, `01-blueprint-validate.log`, and the round-138 gate logs.
