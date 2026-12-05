# R139 / ISSUE #824 — creating a Team with an initial task is unusable on a governed row

**Round:** 139 (programme `dsh-agent-team`)
**Issue:** #824 — "Team + initial task" is refused on a governed (remote/centre) row, so the product's
first-run path is unusable on every governed host.
**Worktree:** `.worktrees/vnext-a1-cut` (branch `vnext/a1-cut`)
**Base:** `2009a06e02fe6bd0098a6cb57caa9a846dcd15f0` (== tag `v0.3.0-trial.10`)
**Host pin under test:** `legacy` / `0.2.0-rc.2` @ `639ed015397290b3745d163aafe02ffee4aa3f84`
(`tests/deepseek-harness-test-use`, `CLIENT_COMMIT_HASH` = `639ed01539`)
**CORE PATCH BUDGET:** 0 — no upstream file was read for modification, patched, or vendored. All work
lives in `packages/runtime`, `packages/client`, and `tests/world-factory`.

Everything below marked **OBSERVED** was executed in this worktree and is reproducible from the quoted
command; everything marked **INFERRED** is a reading of code or of a log produced elsewhere.

---

## 1. The defect and its root cause

**OBSERVED (pre-fix, RED).** On a governed row the v2 `team.admitInitialWork` remote command was
answered with the host-surface refusal `ADMISSION_REMOTE_UNAVAILABLE`. A governed row is a host row
whose config sets `centreStatePath`; that config makes `root.ts` build
`hostSurfaceRefusalPoint('remote')` and install `refuseExecutionCommand` as the remote hook. The
`team.create` call itself succeeds (governed *creation* is served), and the very next step — handing
the initial task to the freshly created root — is refused. Net effect: `Team + initial task` can never
complete on a governed row, while `Team` (no initial task) works.

**Root cause (INFERRED from code).** `team.admitInitialWork` was classified in
`packages/runtime/src/plugin/s6-command-classification.ts` as `AGENT_EXECUTION`, and a governed row
refuses exactly that class. Round 83 had a defensible reason to put it there: the then-current seam
(`deliverRootWork`) resolved only after the root's turn had **finished**, which is *observation of an
executor turn* — the governed plane must never do that. So the command could not honestly be called a
delivery: it blocked the served command on an agent turn, then materialised the session and settled
the admission while the caller waited. The classification was a symptom; the seam was the defect.

---

## 2. The decision (frozen for this round — not re-opened here)

**Option C — acceptance-boundary root-work handover.**

1. **Phase A** (`team-work-admitted`) stays under the team lock, unchanged.
2. **Phase B returns at the inbox-acceptance boundary.** Reconciliation + requirement verdict +
   `createUserMessage` + `idle ? followup : steer`, then return. No `whenIdle`, no
   `ensureMaterialized` inside the served command. The durable
   `team-root-work-delivered` fact is recorded **at acceptance**, not at turn end.
3. **Phase C becomes a detached, drained, fault-fact-writing tail:** idle-wait + materialisation +
   terminal settlement. It is drained at close (so nothing is orphaned), and if the work never runs it
   writes the durable `team-root-work-delivery-fault` fact — the delivery is never silently lost.
4. `team.admitInitialWork` is reclassified to **work-delivery** (served on a governed row).
5. The v1 `team.create`'s `initialWork` uses the same boundary (it routes through the same
   `admitRootWorkMapped`).
6. Companion invariant (client lane): a retry must never mint a new `rootSessionId` after a successful
   create — pinned by test.

**The delivery law this satisfies** (round-83 comment, still in the file and quoted in the ADM-86
commit message):

> `team.ensureRootLive` STAYS REFUSED. It delivers NO work at all: it starts/ensures a live Agent and
> returns no delivery acknowledgement. It is an executor start, not a delivery, and `team.create`
> already starts the root through the governed creation path; the client only calls it when liveness is
> genuinely unknown (a cold row opens ordinary mode without it).

The served command now returns at inbox acceptance and never executes or observes a turn; the plane
still does not run agents. The durable `team-work-admitted` + `team-root-work-delivered` pair keeps the
accepted handover replay-safe, and `team-root-work-delivery-fault` makes a never-run handover visible
instead of lying about it. **No invariant was relaxed, nothing in the refusal set was weakened, and
`team.ensureRootLive` was not touched.**

---

## 3. Change inventory

Two commits, both on `vnext/a1-cut` (no force-push, no amend): `c9fc4b9e6` — the acceptance-boundary
change itself; `4c11fae2b` — the compile-surface correction the full build gate demanded (§5.6).

Runtime (behaviour):

| File | Change |
| --- | --- |
| `packages/runtime/src/plugin/vnext/root-delivery.mjs` | new `deliverRootWorkAccepted(input) -> { settle(signal?) }`: validation, closing gates, `ensureLiveAgent`, `prepareAgentForRequest`, requirement-verdict block, `createUserMessage` (`source: {kind:'user'}`), `machineInputs.note`, `idle ? followup : steer`; `settle` races `whenIdle` vs abort then `sessionPersistence.ensureMaterialized`. |
| `packages/runtime/src/plugin/types.ts` | optional `deliverRootWorkAccepted` on the plugin bindings. |
| `packages/runtime/src/plugin/vnext/agent-bindings.mjs` | wires/passes `deliverRootWorkAccepted` (incl. `closing: () => closing === true`). |
| `packages/runtime/action-router/root-initial-work.ts` | `deliverRootInitialWork` takes the accepting path only when a drain owner exists; `completeRootInitialWorkAfterAdmission` B → C → detached tail; new `createRootWorkDetachedTails({repositories, now, onFaultWriteFailure?})` with `run` + `drain`; `FACT_ROOT_WORK_DELIVERY_FAULT`; replay result carries `delivery: 'accepted'`. In `4c11fae2b`: structural `RootWorkAbortChannel` + hand-rolled `createRootWorkAbortSwitch()` replace `AbortSignal`/`AbortController`, and the fault-write failure goes to `onFaultWriteFailure` instead of `console` (§5.6). |
| `packages/runtime/action-router/index.ts` | exports the new factory, fact id, and types (incl. `RootWorkAbortChannel`). |
| `packages/runtime/src/plugin/vnext/root.ts` | builds the accepted-delivery glue (adapts its structural abort channel to the live `AbortSignal` once); constructs `rootWorkTails` with a `console.error` fault sink; passes `detachedTails`; close order `live.close()` → `rootWorkTails.drain()` → `domain.close()`. |
| `packages/runtime/src/plugin/s6-command-classification.ts` | `team.admitInitialWork` → `WORK_DELIVERY` with the R139 rationale comment; `team.ensureRootLive` unchanged. |
| `packages/runtime/src/plugin/s6-remote.ts` | comment-only note on the v1 `team.create` path. |
| `packages/runtime/src/plugin/projection-source.ts` | `FACT_ROOT_WORK_DELIVERY_FAULT` in the closed fact-type set + `FACT_TYPE_CATEGORY`. |
| `packages/client/src/model/ledger-adapter.ts` | client mirror of the closed set gains `'team-root-work-delivery-fault': 'team'`. |
| `packages/runtime/dist/**`, `packages/client/composition-shim/**` | rebuilt artifacts (tracked on purpose; committed in the same commit). |

Tests / drivers:

| File | Change |
| --- | --- |
| `packages/runtime/test/r139-824-initial-work-acceptance.test.ts` | **new** — 6 arms (A–F) against the real production dispatcher with the governed `refuseExecutionCommand` trip-wire, real world, real ports. |
| `packages/runtime/test/vnext-admission.test.mjs` | ADM-86 literals: delivery set now `['member.create','member.followup','member.send','team.admitInitialWork']`; refused set is the single `['team.ensureRootLive']`; new arm 2d dispatches the v2 `team.admitInitialWork` through the governed dispatcher. |
| `packages/runtime/test/tcm-g1-s6-integration.test.ts` | asserts `delivery: 'accepted'` on the fresh and replay results. |
| `packages/runtime/test/a3p4-pr4-production-entry-regression.test.ts` | refusal loop narrowed to `['team.ensureRootLive']`; no-refusal loop gains `team.admitInitialWork`. |
| `tests/world-factory/drivers/r139-824-initial-work/run-boot.mjs` | **new** live driver (host-booting; `--plan` host-free) that reproduces the governed-row create-with-initial-task end to end. |
| `tests/world-factory/drivers/d-boot-feasibility/run-boot.mjs` | updated for R139 (see §7 disclosure). |

---

## 4. RED baseline (honest, pre-fix)

**OBSERVED.** Command:

```
./node_modules/.bin/vitest run packages/runtime/test/r139-824-initial-work-acceptance.test.ts
```

against the base sources (before any fix) — log `.artifacts/r139-824/RED-baseline.log`:

```
 ❯ test/r139-824-initial-work-acceptance.test.ts (6 tests | 6 failed) 8ms
     × R139-824-A: create is served and the governed row does NOT refuse team.admitInitialWork 5ms
     × R139-824-B: the handover answers at inbox ACCEPTANCE (delivery: accepted) inside the bound 1ms
     × R139-824-C: the durable two-fact pair is committed before the acknowledgement 1ms
     × R139-824-D: the acceptance port is driven exactly once; the awaiting legacy seam is never touched 0ms
     × R139-824-E: the identical retry is a terminal replay — zero new facts, zero further port calls 0ms
     × R139-824-F: the detached tail is drained at close and leaves a durable delivery-fault fact 0ms
     Tests  6 failed (6)
```

The trip-wire explains *why*, and it is not an artefact of the test's wiring:

```
AssertionError: expected [ 'team.admitInitialWork', …(1) ] to deeply equal []
+ Received
+ [
+   "team.admitInitialWork",
+   "team.admitInitialWork",
+ ]
 ❯ test/r139-824-initial-work-acceptance.test.ts:311:31
    311|     expect(captured.tripwire).toEqual([])
```

The governed `refuseExecutionCommand` hook was invoked twice, i.e. the production dispatcher classified
the handover as `agent-execution` and refused it with `ADMISSION_REMOTE_UNAVAILABLE`. Arm C then shows
the consequence on the durable record: `expected +0 to be 1` for both `team-work-admitted` and
`team-root-work-delivered` — the handover never happened at all.

---

## 5. GREEN evidence

### 5.1 Targeted suite — 64 tests, 5 files (`.artifacts/r139-824/targeted-green.log`)

```
 Test Files  5 passed (5)
      Tests  64 passed (64)
```

covering the new acceptance test (A–F), ADM-86 (`node --test`), the S6 integration test, the A3P4
production-entry regression, and the fact-closed-set negatives.

### 5.2 ADM-86 governance test — 172 tests, 6 arms

```
node --test packages/runtime/test/vnext-admission.test.mjs
ℹ tests 172
ℹ pass 172
ℹ fail 0
```

The governance commit's message is exactly the argument of this report: the delivery law is satisfied
at the acceptance boundary, the closed table gains one *delivery* member, and the single *execution*
refusal (`team.ensureRootLive`) is untouched — **no invariant relaxed**.

### 5.3 Full runtime suite

```
./node_modules/.bin/vitest run --root packages/runtime          # run from the repo root (cwd matters)
 Test Files  1 failed | 415 passed (416)
      Tests  1 failed | 4568 passed (4569)
```

The single failure is **environmental and pre-existing**, not R139:

```
FAIL test/a5rbn-runtime-base-narrow.test.ts > ... > N3 REAL: whole-tree NAME enumeration is kernel-refused
```

This arm asserts that the kernel refuses a whole-tree `ls /home` / `ls /` enumeration; in this sandbox
the enumeration is permitted, so the arm times out. It does not touch the team/remote/action-router
code paths, and it failed identically on the base tree before the fix. **UNKNOWN/ENV_BLOCK is not
PASS:** this arm is reported as an environment limitation, not as a green test.

### 5.4 Client suite — 945 tests

```
cd packages/client && ../../node_modules/.bin/vitest run
 Test Files  60 passed (60)
      Tests  945 passed (945)
```

(Run from inside `packages/client`; `--root packages/client` from the repo root fails with a
`/@fs/...tests/next-host/host-version-guard.mjs` resolution error that is a pnpm/vitest cwd artefact,
not a test failure. The client green includes the `FACT_TYPE_CATEGORY` mirror and the rebuilt
composition shim.)

### 5.5 Repo gates

| Gate | Command | Result |
| --- | --- | --- |
| Typecheck | `pnpm run typecheck` (pnpm pinned to 11.7.0, see note) | **PASS** — 8/8 packages `typecheck: Done`, exit 0 (`.artifacts/r139-824/typecheck.log`) |
| Artifacts committed | `node scripts/check-artifacts-committed.mjs` | **PASS** — `verdict=ok compared=1959 glue=40`, tree == index for both install surfaces (`.artifacts/r139-824/check-artifacts.log`) |
| Composition build | `pnpm run build:composition` | **PASS** — `DSH-ARTIFACT-VERDICT … verdict=ok compared=1959 glue=40` (`.artifacts/r139-824/build-composition3.log`) |
| Identity lint | `node scripts/lint-identities.mjs` | **PASS** — `123 identity lines, 63 distinct`, `0 of them gitignored`, exit 0 (`.artifacts/r139-824/lint-identities.log`) |
| Repo lint | `pnpm run lint` | **RED — pre-existing, not from this change.** 97 errors / 26 warnings across the tree; untouched files alone (e.g. `test/team-session-durability.test.ts`, `test/requirement-facts.test.ts`, `packages/tools/harness/plugin.mjs`) already carry errors on the base tree. All R139-touched files are clean except pre-existing errors in `a3p4-pr4-production-entry-regression.test.ts` whose lines (50, 267, 547, 1039, 1155, 1324, 1958, 2042, 2084, 2251, 2256, 2397) are outside the hunks this round edited. `lint` is not part of `ci:local`. |

Note on pnpm: this environment's corepack shim is 11.28.5 while the repo pins 11.7.0, so any nested
`pnpm` call fails the version gate. The gates above were run with `~/.cache/node/corepack/v1/pnpm/11.7.0`
first on `PATH` (wrapper in `.artifacts/r139-824/bin/pnpm`). The same pin was used for the builds.

### 5.6 The cross-package BUILD gate caught what typecheck could not (fixed in `4c11fae2b`)

Disclosed in full because it changes what "typecheck green" is worth on this codebase.

The first cut of this round (`c9fc4b9e6`) passed `pnpm run typecheck` 8/8 **and failed the real
`pnpm run build`**, at `packages/tools`:

```
../runtime/action-router/root-initial-work.ts(...): error TS2304: Cannot find name 'AbortSignal'.
../runtime/action-router/root-initial-work.ts(...): error TS2304: Cannot find name 'AbortController'.
../runtime/action-router/root-initial-work.ts(...): error TS2584: Cannot find name 'console'.
```

Cause is a **compile-surface asymmetry, not a type error**. `action-router` sources are compiled into
more than one program: `packages/runtime/tsconfig.build.json` sets `"types": ["node"]`, but
`packages/tools/tsconfig.build.json` does not, and `packages/tools/src/types.ts` → `runtime/control` →
`action-router` pulls these same files into the tools program. `typecheck` runs each package against
its own tsconfig (so runtime was clean); `build` compiles the tools graph as well. `check-artifacts-at-head`
reported `reason=build` — and per this round's own rule, `verdict=not-run` or a mid-build failure is
**not** a pass.

Fix (commit `4c11fae2b`, behaviour-identical — no literal, classification or governance line moved):

* `RootWorkAbortChannel` is declared **structurally** (`aborted`, `addEventListener`/`removeEventListener`
  for `'abort'`) rather than naming `AbortSignal`; the live glue in `root.ts` adapts a real
  `AbortSignal` once (`signal as AbortSignal | undefined`).
* the detached tail builds its channel with a hand-rolled `createRootWorkAbortSwitch()` instead of
  `AbortController` (fires once, drops listeners — the `{ once: true }` semantics the settle path
  already relied on); `drain()` still aborts all, then `Promise.allSettled`.
* a failed delivery-**fault** write goes to an optional `onFaultWriteFailure` sink instead of a bare
  `console.error` inside the strategy; the production row wires `console.error` there (not
  `process.stderr`, which `root.ts` shadows with a `{ cwd(): string }` parameter). Still never an
  unhandled rejection.

Re-verified afterwards:

| Gate | Result |
| --- | --- |
| `pnpm -r run build` | **PASS** — all 8 packages `Done`, exit 0 (`.artifacts/r139-824/build-all3.log`) |
| `pnpm run build:composition` | **PASS** — `verdict=ok compared=1959 glue=40` (`.artifacts/r139-824/build-composition5.log`) |
| `pnpm run typecheck` | **PASS** — 8/8, exit 0 (`.artifacts/r139-824/typecheck3.log`) |
| `check-artifacts-at-head` @ `4c11fae2b` | **PASS** — `verdict=ok compared=1959 drift=0`; "HEAD carries its own build" (`.artifacts/r139-824/artifact-at-head2.log`) |
| Acceptance arms A–F | **PASS** 6/6 (`.artifacts/r139-824/targeted3.log`) |
| Targeted (3 R139 files) | **PASS** 37/37 |
| Full runtime suite | 4568/4569 — same pre-existing `a5rbn` ENV arm (`.artifacts/r139-824/runtime-vitest-final.log`) |
| Client suite | **PASS** 945/945 (`.artifacts/r139-824/client-vitest-final.log`) |

Lesson recorded for the next round on this codebase: **`pnpm typecheck` green does not cover the
`packages/tools` build program**; the only honest gate is a full `pnpm -r run build` plus
`check-artifacts-at-head` (which materialises HEAD and builds it in a scratch worktree).

---

## 6. Live proof on a real host with an isolated home

**OBSERVED.** Driver `tests/world-factory/drivers/r139-824-initial-work/run-boot.mjs` boots the real
pin `0.2.0-rc.2` host on an isolated home inside this worktree, with the row configured governed
(`centreStatePath` set), then drives the product path over the real remote wire. Artifact:
`dev/agent-workflow/evidence/r139-issue824/live/boot-1.json`; raw host log and diagnostics under
`live/raw/`. Command:

```
node tests/world-factory/drivers/r139-824-initial-work/run-boot.mjs
```

Selected fields from the artifact:

```
host.pin            = legacy 0.2.0-rc.2 @ 639ed015397290b3745d163aafe02ffee4aa3f84 (clientCommitHash 639ed01539)
host.port           = 3198
home                = tests/homes/u5r139initial-20261204T16-11-26Z        (inside this worktree)
governedRow.centreStatePath = <home>/centre

create.status       = 200   create.ok = true
admitInitialWork.status = 200   ok = true   code = null   delivery = accepted
admitInitialWork.data = { mode: fresh, rootSessionId: session-r139-initial-team,
                          requestToken: tok-r139-824-live,
                          payloadFingerprint: sha256:3ba3599f…,
                          sequence: 1, terminalSequence: 2, delivered: true, delivery: accepted }

rootTurn.received   = true      rootTurn.providerRequestsAdded = 2
rootTurn.lastUser   = "[team-root-work requestToken=tok-r139-824-live] R139_INITIAL_WORK: read the README and report one line"
rootTurn.reply      = R139_INITIAL_WORK_DONE

durableFacts.hits   = { team-work-admitted: 1, team-root-work-delivered: 1, team-root-work-delivery-fault: 0 }
replay              = { ok: true, delivery: accepted, mode: replay, providerRequestsAdded: 0 }
refusedRootLive     = { status: 200, code: ADMISSION_REMOTE_UNAVAILABLE, providerRequestsAdded: 0 }
elapsedMs           = 211968
```

What this establishes, in order:

1. **Served, not refused.** The governed row answered `team.admitInitialWork` with `delivery:
   'accepted'` and `delivered: true` — the #824 refusal is gone on the exact host, row shape, and wire
   the product uses.
2. **Acceptance boundary is real.** The acknowledgement arrived (`sequence: 1`, `terminalSequence: 2`)
   *before* the root's provider turn; the root turn then ran and settled, and the provider request
   carried the initial task text.
3. **Durable pair, zero fault.** Exactly one `team-work-admitted` and one `team-root-work-delivered`
   fact on disk; zero `team-root-work-delivery-fault` — with the fault arm exercised separately by test
   arm F (drained before settle ⇒ durable fault).
4. **Replay-safe.** Repeating the identical `requestToken` returned `mode: 'replay'` and added **zero**
   provider requests — no duplicate work, no minted second root session.
5. **The refusal set is intact.** `team.ensureRootLive` on the same governed row still returns
   `ADMISSION_REMOTE_UNAVAILABLE` with zero provider requests — round 83's one refusal was not
   traded away for this fix.
6. **Cleanup.** Teardown reported `homeDeleted=true`, and the host is gone (no listener on 3198; the
   lease is released). The only live listener in the 318x band after the run belonged to a different
   lane's dev-live world (`u5u5a5sfdev1-*` on 3181) and was left running.

---

## 7. Disclosed limits of this evidence

- **`d-boot-feasibility` driver not re-run live.** `tests/world-factory/drivers/d-boot-feasibility/run-boot.mjs`
  was updated because R139 changed its subject: arm (5) used to probe `team.admitInitialWork` as a
  *refusal*, and after R139 that command delivers real work — a governance arm must stay read-only, so
  the arm now judges only the `team.ensureRootLive` refusal (plus a served `member.send`) and its claim
  literal was updated accordingly. The file is syntax-checked (`node --check`) but **was not re-run
  live**: that driver needs the dev-live budget grant owned by the a5sf lane. So the claim in that
  driver is **INFERRED from the unchanged refusal semantics**, not re-observed — the R139 live proof
  above is the observed one. The a5sf lane should re-run it in its own budget.
- **Client-lane items are not in this evidence.** Retry-reuses-`rootSessionId` pinning, copy/states for
  not-admitted / admitted-but-not-accepted / accepted, `workAccepted` outcome, Team-tab live-vs-cold
  opening, `TeamView` cold buttons, and zh+en locales are the client lane's work; §5.4 only proves the
  client tree still builds and passes with the new closed-set mirror.
- **Live `create → admit` latency.** The governed boot took ~212 s end to end on this host (host boot
  dominates; the acceptance call itself returned immediately). The driver's bounds are generous on
  purpose; this is not a performance claim.
- **`team.admitInitialWork` in the v1 `team.create` path is covered by tests, not by the live driver**
  (the live arm drives the v2 remote command, which is the governed surface the client uses).

---

## 8. Reproduction

```bash
# from .worktrees/vnext-a1-cut
export PATH="$PWD/.artifacts/r139-824/bin:$PATH"     # pinned pnpm 11.7.0 shim

./node_modules/.bin/vitest run packages/runtime/test/r139-824-initial-work-acceptance.test.ts \
  packages/runtime/test/tcm-g1-s6-integration.test.ts \
  packages/runtime/test/a3p4-pr4-production-entry-regression.test.ts \
  packages/runtime/test/fact-closed-set.test.ts
node --test packages/runtime/test/vnext-admission.test.mjs
./node_modules/.bin/vitest run --root packages/runtime            # full runtime (see §5.3 for the 1 ENV arm)
(cd packages/client && ../../node_modules/.bin/vitest run)        # client
pnpm run typecheck && pnpm run build:composition
node tests/world-factory/drivers/r139-824-initial-work/run-boot.mjs --plan   # host-free shape check
node tests/world-factory/drivers/r139-824-initial-work/run-boot.mjs         # live (isolated home, :318x)
```

(Runtime suite cwd note: run `vitest --root packages/runtime` **from the repo root**; some tests shell
out to `git ls-files packages` and fail from another cwd. Client suite: run **inside** `packages/client`.)
