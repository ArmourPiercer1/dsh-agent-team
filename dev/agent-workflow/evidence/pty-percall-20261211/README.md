# PTY per-call — live boot evidence (2026-12-11)

**Question this answers.** Does a governed Team Member's model-visible `bash`
still fail with `no PTY backend registered for "a5sf-governed-shell"`, or does it
now reach its own governed PTY and execute?

**Answer (observed, one real boot):** it reaches the governed PTY and executes.
The result text is a real shell result, not a backend error:

```
bash: .../tests/homes/u5u5a5sfdev1-20261210T18-32-15Z/worker-bash-outside.txt: Read-only file system
[Command finished with exit code 0]
```

The in-lane write landed (`worker-bash-inlane.txt`, 20 bytes, sha256
`861a17a7…`), the out-of-lane write produced nothing (the OS profile refused
it), and the execution settled `COMPLETED`
(`ADMITTED → RUNNING → COMPLETED`).

## The one command

From the worktree root of `feat/pty-percall-20261211`:

```bash
node tests/world-factory/drivers/d-boot-feasibility/probe-d4-routed-wake.mjs --boots 1
# or, with the preflight/asset check and the evidence tee:
scripts/pty-percall-boot.sh
```

`--boots 1` is one probe iteration; that iteration performs the driver's two
required host starts (the coherent positive world + the negative/refusal world).

**Isolation (TEST_METHODS §1/§2/§5/§7; ROUTER_RULES §0.1 DEV-LIVE):**

| | value |
|---|---|
| `DSH_HOME` | `tests/homes/u5u5a5sfdev1-<UTC>` (this worktree, gitignored) |
| port | leased from `3181-3199` by WorldFactory (the run used **3181**) |
| host tree | pinned pristine rc.2 `tests/deepseek-harness-test-use` @ `639ed01539`, porcelain empty before/after |
| stable instance | `:3080` and `~/.dsh` not touched |

**Prerequisite that had to be repaired once (TEST_METHODS §9).** A 2026-11-16
host build left `native/system/packages/linux-x64/bin/glibc/system.node` at
`75450f92…` (local-build bytes) and no `bin/landlock-run`, while the committed
pin requires `54a9c25c…` / `a752bc72…`. The host refuses to start on that drift
(`DESTINATION_DIGEST_MISMATCH`). Repaired with the documented published-package
transport, not a copy of a local build:

```bash
node scripts/provision-host-assets.mjs --from-package --host legacy
# HOST-ASSETS-PROVISIONED … version=0.1.2 files=2 host=639ed015397290b3745d163aafe02ffee4aa3f84
# provision-host-sandbox.mjs --check → probe=full, porcelain=empty
```

`scripts/pty-percall-boot.sh` re-checks this and re-runs the same repair if the
assets drift again.

## Evidence in this directory

| file | what it proves |
|---|---|
| `probe-d4-boot1.log` | full command output; boot marker line 8 (`host ready on http://127.0.0.1:3181`), process ask line 27, `d4:ask-execute-process=PROVEN` line 29, final `RESULT …` line 104 |
| `verdict-ask-execute-process.json` | all seven clauses of the process proposition, and the exact `bash` result text |
| `ask-execute-process.json` | the durable Control decision (`decision=allow`), the bash call/result, the in-lane file bytes/sha256, the absent out-of-lane file, settlement transitions |
| `boot01-summary.txt` | all 17 judges `PROVEN`, world/port/elapsed, and every counter |
| `host-instance-port3181.log` | the positive world's own host log (`dsh web` on 3181, remote mount); session token redacted |
| `composed-profile.patch.yml` | the exact composition the host mounted for that world (`ab915f1b…`), i.e. what "the shipped layer" resolved to after `!!js` evaluation |
| `repro-three-driver-crashes.txt` | exact pre-fix error texts for the three load-time crashes, each revealed by fixing the previous one |

The driver's canonical run record and per-boot JSON stay at
`dev/agent-workflow/evidence/d-boot-feasibility/d4/runs/boot01/` (tracked; the driver
rewrites it on every run, so it currently holds whichever run was last).

## What is fixture (disclosed)

The model is the shared scripted mock (`packages/tools/harness/mock-deepseek.mjs`);
turns are scripted, not a real model. The measured path (preset row, realm
provider, compiler, centre, settlement store, control service, governed PTY) is
the shipped product code loaded by the real host from `packages/runtime/dist`.
This is a `DEV-LIVE` probe: it can never produce `V@B=yes` and makes no candidate
claim.

## Per-tool lane (requirement 1) and PTY persistence (requirement 4) — 2026-12-11

`per-tool-lane/` holds two sibling artefacts produced by the SAME driver. The driver
is still the single entry point; these scripts only author different blueprints and
evaluate the resulting facts.

**Requirement 1 — permission configurable per MemberInstance × Tool, enforced on
every real call.** One probe command text in every world; the worlds differ only in
the authored compiled lane and (for B′) where the shell cwd sits:

| world | `D4_PROCESS_LANE` | ceiling write | bash binding write | cwd | observed |
|---|---|---|---|---|---|
| A | `per-tool` | `[workspace, escape]` | `[workspace]` | workspace | in-lane lands; `escape/` refused EROFS; boots (the pre-change product refused this shape with `REALM_DECLARATION_INVALID`) |
| B′ | `lane-escape` | `[escape, ceiling-other]` | `[escape]` | escape | the escape write LANDS (bytes+sha256); the ceiling's other root refused EROFS |
| B″ | `lane-disjoint` | `[workspace, escape]` | `[escape]` | workspace | no lane root contains cwd → shell read-only, both writes refused |

```bash
node scripts/pty-percall-pertool-lane.mjs        # runs A, B′, B″; writes verdict.json
```

`verdict.json` → `verdict=PROVEN failing=[]` (9 clauses).
`per-tool-lane/world-{A,B-lane-root,B-disjoint}.json` are the driver's own
`per-tool-lane.json` copies; the `.log` files are the full driver output.

**Disclosed limit (measured, not papered over).** `narrowSandboxPolicy`
(`packages/runtime/team-services/src/terminal-pty.ts`) reduces the compiled lane to
ONE OS write root — the LONGEST declared lane root that CONTAINS the spawn cwd — and
the host `sandbox-local` provider binds exactly `policy.workspaceRoot`. A second
disjoint declared root is never writable, whatever lane authorizes it, which is why
"widen the binding to the whole ceiling" cannot be measured as a second writable
root. World B″ measures the containment rule directly: a lane with no root
containing the cwd comes up read-only. B″'s driver exit is 3 because the fixed
17-judge map expects a writable shell; that exit is NOT the measurement, the copied
facts are.

**Requirement 4 — terminal behaviour matches a direct host shell under an unchanged
permission revision.** One fresh world, no permission mutation:

```bash
node scripts/pty-percall-persistent.mjs          # writes verdict-persistent.json
```

- `world-C.json`: call 1 `cd …/lane/kept && export DBOOT_MARK=<nonce>`, call 2
  `pwd; echo "$DBOOT_MARK"` → the kept dir and the nonce, and the SAME shell process
  (`$$` plus `ps -o lstart= -p $$`; the sandbox namespace re-uses pid 2, so the
  process start time is the identity discriminator). The raw backend `sessionId` is
  not surfaced in the transcript or any durable file, so it is recorded as
  `sessionIdCaptured:false` rather than asserted. No `policy revision changed` and no
  `PTY_POLICY_STALE` occurs.
- `world-C2.json`: `sleep 300 &` in one call is still listed by `jobs -p` in the next
  (`ps` row `… sleep 300`), and `kill $(jobs -p)` leaves zero jobs.
- `verdict-persistent.json` → `verdict=PROVEN failing=[]` (7 clauses).
