# R190 drift test — closed runtime vocabulary vs. remote backing vocabulary

Task: add a regression test that fails when a new closed `TEAM_RUNTIME_*` code
is added to `packages/runtime/admission/errors.ts` but not to the closed remote
pass-through whitelist `REMOTE_BACKING_ERROR_CODES` in
`packages/remote/src/handlers/dispatch.ts` (unless the code is explicitly
listed as a pre-mapped exemption).

## What was done

- **No new test file** (the `p4t6-session-event-scan` scanned-file total stays
  put). The test was appended to the existing, semantically matching
  `packages/runtime/test/p6t1-recovery.test.ts`, in a new
  `P6-T1 R190-C2` describe block directly after the existing `R190-C1` block;
  C2 is the full-population version of C1c.
- **No product source changed.** `errors.ts` / `dispatch.ts` / `gate.ts` are
  byte-identical to `86bda6711` after the reverse verification was restored
  (`git checkout -- packages/remote/src/handlers/dispatch.ts`; `git status`
  clean for that path).
- Test shape (`P6-T1 R190-C2: the remote backing vocabulary covers every closed
  runtime code`):
  - `C2a` — `Object.values(TEAM_RUNTIME_ERROR_CODES)` is non-empty and has no
    duplicate values; every code must satisfy
    `REMOTE_BACKING_ERROR_CODE_SET.has(code) || PRE_MAPPED_RUNTIME_CODES.has(code)`.
    The failure value is `toEqual([])` on the `uncovered` list, so a drifted
    code is named by value rather than counted.
  - `C2b` — `covered + exempt === all`; also `covered > 0` (anti-vacuous-pass)
    and `exempt === PRE_MAPPED_RUNTIME_CODES.size` (nothing is both covered and
    exempt, and every exemption actually applies).
  - `C2c` — every exemption name still exists in the closed enum (a rename in
    `errors.ts` without an exemption-list edit rots the exemption into a no-op
    and fails here).
  - `C2d` — `ROOT_WORK_PAYLOAD_MISMATCH` is NOT on the backing set and IS on
    the exemption list; if the raw code ever joins the wire set, the pre-map
    lost its reason and someone must re-adjudicate.
  - `C2e` — the round-190 code `TEAM_RUNTIME_OPERATION_FAILED` is on the
    backing set.

## Exemption list and why

`PRE_MAPPED_RUNTIME_CODES` has exactly one entry:

- `TEAM_RUNTIME_ROOT_WORK_PAYLOAD_MISMATCH` — deliberately OFF the remote
  backing set because `packages/runtime/src/plugin/s6-remote.ts`'s
  `mapRootWorkError()` rewrites it to the TCM-M1 wire code
  `TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH` (which IS on the backing set) at
  `packages/runtime/src/plugin/s6-remote.ts:2594-2596`, before the error can
  reach the dispatcher's invariant-4b membership check. The raw code never
  passes through the wire. Note: the same mapper also rewrites
  `WORK_DELIVERY_FAILED`, but that code IS on the backing set, so it needs no
  exemption and is covered by C2a directly.

Adding a code to this list is a semantics decision (cite the pre-map
`file:line`), not a fixup.

## Test count change

- Before: `p6t1-recovery.test.ts` = **33 tests**.
- After: **38 tests** (+5 = C2a…C2e).
- Baseline run (before edit): `Tests  33 passed (33)`.
- Green run (after edit): `Tests  38 passed (38)`.

## Target test tail output (green.txt)

```
 RUN  v4.1.11 /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut

stdout | packages/runtime/test/p6t1-recovery.test.ts
HOST-VERSION-GUARD ok host=legacy resolved=0.2.0-rc.2 pin=0.2.0-rc.2 tree=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/deepseek-harness-test-use

 ✓ packages/runtime/test/p6t1-recovery.test.ts (38 tests) 8ms

 Test Files  1 passed (1)
      Tests  38 passed (38)
   Start at  21:30:03
   Duration  1.14s (transform 760ms, setup 78ms, import 972ms, tests 8ms, environment 0ms)
```

`pnpm --filter @dsh-agent-team/runtime typecheck` (`tsc -p tsconfig.json`,
which includes `test`) is clean: no output, exit 0.

## Reverse verification (must go red)

Temporarily removed the literal `'TEAM_RUNTIME_OPERATION_FAILED',` from
`REMOTE_BACKING_ERROR_CODES` in `packages/remote/src/handlers/dispatch.ts`
(nothing else), reran the target test: **exit 1, 4 failed | 34 passed (38)**.
The C1c single-code guard and three of the new C2 checks all fire:

```
FAIL  packages/runtime/test/p6t1-recovery.test.ts > P6-T1 R190-C2: the remote backing vocabulary covers every closed runtime code > C2a: every closed runtime code is on the wire vocabulary or pre-mapped
AssertionError: expected [ 'TEAM_RUNTIME_OPERATION_FAILED' ] to deeply equal []

- Expected
+ Received

- []
+ [
+   "TEAM_RUNTIME_OPERATION_FAILED",
+ ]
```

```
FAIL  packages/runtime/test/p6t1-recovery.test.ts > P6-T1 R190-C2: the remote backing vocabulary covers every closed runtime code > C2b: the covered + exempt partition adds up to the whole closed vocabulary
AssertionError: expected 28 to be 29 // Object.is equality
```

Plus C1c (`expected false to be true`) and C2e (`expected false to be true`).
Full run is `red.txt` in this directory. `dispatch.ts` was then restored with
`git checkout -- packages/remote/src/handlers/dispatch.ts`; `git status` shows
no modification to it.

## Artifacts consistency

`node scripts/check-artifacts-committed.mjs` tail:

```
DSH-ARTIFACT-VERDICT script=check-artifacts-committed subject=index verdict=ok compared=1975 glue=40
[check-artifacts-committed] OK: 1975 files — working tree equals the git INDEX for both install surfaces (incl. 40 glue placement(s)). This script does not build, so this says the tree matches what is staged, NOT that a build produced these bytes; ask `pnpm check:artifacts:head` whether the commit carries its own build.
```

`compared=1975 glue=40` matches the required tail. No dist rebuild was needed:
the change is a test-only file that is not emitted into dist.

## Commit scope

One commit on `vnext/a1-cut` on top of `86bda6711`, containing only
`packages/runtime/test/p6t1-recovery.test.ts`. Product source and dist are
untouched.
