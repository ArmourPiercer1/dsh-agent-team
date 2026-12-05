# R149 — the Officer's handoff exists; the Leader's notice did not say so

Round: 149 · Programme: `dsh-agent-team` (DSH Team-mode vNext / UTE) · Branch: `vnext/a1-cut`
Date: 2026-12-05 (Asia/Shanghai) · Model: `deepseek-v4.1-flash` (catalog id `deepseek-flash`), provider `deepseek-official`
Blueprint: `trial-team (rev 3)` — `docs/trial/trial-team.v5.yaml` `revision: "3"`, `blueprintContentHash: sha256:5b26947ed9e3bc88b11cbb8cadc70a407173ed8187d5e71ba26dc71739570f78`

This is the raw-evidence report for one question: **when the Officer hands a leg back to the
Leader, how does the Leader find out?** Everything below is either a durable ledger fact, a
byte of product code with a path and a line, or text the model itself printed in the session.

---

## 1. What the round started from (R148's closing claim)

R148's report (§6.1) claimed *"the wake grants attention, not authority"*: the reading was that
the Leader could not decide a delegated leg, which was offered as the explanation for 8-of-8
Leader decisions in the R148 world.

That claim does not survive the code:

| Fact | Where it is | What it says |
| --- | --- | --- |
| The ask row is created as `kind: "leader-approval"` with `reviewAuthority: "leader"` | `packages/runtime/src/plugin/vnext/alpha6-ask-case.mjs` (hard-coded) | the request's authority FLOOR is the Leader — by construction, for every ask |
| The wake is routed to the Officer | `packages/runtime/review-router/router.ts` `routeReview` | attention goes to the Officer; the row keeps saying `leader` |
| The wake text says the leg is the reviewer's | `packages/runtime/review-wake/delivery.ts` `renderReviewWake` | "You are the assigned reviewer for these legs: … is yours to decide" |
| `team_resolve_control` accepts the Officer's call | `packages/tools/src/tools.ts` (`assignedOfficer: true` when the caller is not the Leader) | authority IS delegable — the Officer can decide, and did |

So: authority is delegable, and BOTH readers are told a different story about the same leg. R148's
"wake grants attention, not authority" is withdrawn in `dev/agent-workflow/SESSION_ROUTER_LOG.md`
(Round 149 entry) and in `docs/trial/TRIAL-REPORT.md`.

---

## 2. The measured defect: a transfer is not distinguishable from a creation

Pre-fix world `tests/homes/r148-ship` (host on `:3189`, tag `v0.3.0-trial.20` bytes, blueprint rev 3),
root session `session-5f3430be-cbb4-44d4-acd2-9c8a9fffc7a2`, Officer `inst-1chahk7171qy`,
worker `inst-0fdf63u0ig0q`. Raw ledger: `dev/agent-workflow/evidence/r149-rev3/ledger-round1.jsonl`.

```
 seq  at (UTC)              fact                                detail
  67  00:29:10.815  control-request-recorded   ctrl-01429i41wha6bv1m1igy61ci  legOrdinal=1
  68  00:29:10.840  team-review-wake-routed    route=officer (recipient inst-1chahk7171qy)
  69  00:29:10.865  team-review-wake-delivered
  70  00:29:21.011  control-current-leg-transferred  actor=officer cause=officer-handoff
                    reason="Ask is only a bash fingerprint: no command text, workdir, or stated
                    purpose to judge safety/scope. Leader has the task context to decide."
  71  00:38:13.613  control-decision-recorded  decision=allow decider=inst-leader
  72  00:38:15.096  activity-interval-closed   inst-0fdf63u0ig0q
  73  00:38:15.133  member-lifecycle-changed   inst-0fdf63u0ig0q → SETTLED
```

The Officer behaved **well**: 10.2 s after the wake it handed the leg back with a reason, and it
never ran a shell of its own (no second ask in the ledger — rev 3's prompt works).

The Leader then printed this (verbatim, `r149-fix-run2`/`r149-rev3` VOM):

> `[team-control requestId=ctrl-01429i41wha6bv1m1igy61ci]` 这条通知我已读到，但它只是运行时“有人在等
> Leader 审批”的通用提示，**没有**任何 hold / failed-wake 事实说明 Officer 不可用。

and abstained for **8 m 52 s**, until the operator was asked (through a GUI question card) and
authorised the Leader to decide. The 8 m 52 s itself is operator-induced (the run's instruction
told the Leader to leave the leg to the Officer), so it is NOT offered as a product measurement.
What IS a product fact is the sentence above: the notice the Leader received carried **nothing**
that said the leg had moved.

### Root cause (code)

1. The transfer consumer re-notified the Leader **through the creation-time renderer**:
   `packages/runtime/src/plugin/vnext/root.ts` (`alpha6ReviewEventSink`), on
   `current-leg-transferred` → `alpha6RequestNotification.notifyLeaderRequest(record)`.
2. `renderLeaderApprovalNotification(request)` (`packages/runtime/control/leader-notification.ts`)
   projects **the request record only** — and `ControlRequestRecord` has no delegation field at
   all (checked against the real durable row:
   `dev/agent-workflow/evidence/r149-fix-run1/ledger-round1.jsonl`, payload keys listed in §5).
3. The durable transfer record (`CurrentLegTransferRecord`, `packages/runtime/control/types.ts`)
   did carry `cause`, `actor`, `transferredAt` — and the durable fact even carried a `reason` —
   but `reason` was **missing from the projection type**, so no notification code could name it.

Net effect: the Leader's only channel was byte-identical before and after a handoff. A Leader that
has been told "the Officer decides this" therefore keeps waiting for an Officer that has already
walked away.

---

## 3. The fix (this round, product bytes)

| File | Change |
| --- | --- |
| `packages/runtime/control/leader-transfer-notification.ts` (new) | `renderLeaderTransferNotification(request, transfer)` — a distinct, deterministic, non-authority notice: token `[team-control-transferred requestId=…]`, `handedOffBy: officer <id> | trusted-team-runtime`, `cause:`, `reason:`, `transferredAt:`, "It is now YOURS to decide", "that reviewer has no act left on it" |
| `packages/runtime/control/types.ts` | `CurrentLegTransferRecord.reason?: string` (the durable fact already wrote it; the type dropped it) |
| `packages/runtime/control/index.ts` | barrel export of the renderer + its deliver type |
| `packages/runtime/src/plugin/vnext/root.ts` | the transfer branch of `alpha6ReviewEventSink` now renders the transfer notice and delivers it through `live.deliverRootControlNotification` (the human-current-leg branch is untouched) |
| `packages/runtime/test/a6-pr2c-transfer-notice.test.ts` (new) | 5 pins: distinct token, not byte-identical to the creation notice, names actor/cause/reason/timestamp, trusted-runtime + no-reason form, deterministic + bounded reason |

Deliberately NOT changed: `renderLeaderApprovalNotification` (its bytes are pinned by the C1
goldens), the review wake text, the transfer fact, and any decision path. CORE PATCH BUDGET = 0 —
this is entirely inside the plugin's own package.

Unit evidence:

```
 ✓ packages/runtime/test/a6-pr2c-transfer-notice.test.ts (5 tests)
 ✓ packages/runtime/test/a6-pr6-notifier.test.ts (23 tests)
 ✓ packages/runtime/test/a6-pr2c-transfer.test.ts (5 tests)
 ✓ packages/runtime/test/c1-leader-notification-glue.test.ts (5 tests)
 Test Files 4 passed (4)  Tests 38 passed (38)
```

---

## 4. Post-fix real-model runs (world `tests/homes/r149-fix`, host `:3190`)

Build: worktree `vnext-a1-cut` at the R149 commit, installed into a **dev-link** profile
(`profiles/web/package.json`: `"dsh-agent-team": "link:/…/.worktrees/vnext-a1-cut"`, bundle
entry `dsh-agent-team` in `dsh.profile.bundles`). That is a DEV measurement, not the shipped
tag path — the zero-install/tag evidence for `.21` is produced separately (§7).

### Run 1 — the healthy delegated path (root `session-af3b8f39-0093-41c3-acb1-c78a5d8d3d0d`)

```
  8  00:51:17.751  control-request-recorded  ctrl-0ec84mo1maf3mv0k0vlsi0oj
  9  00:51:17.769  team-review-wake-routed   route=officer (inst-06zx1zd03jfp)
 10  00:51:17.788  team-review-wake-delivered
 11  00:51:23.643  control-decision-recorded decision=allow
                    decider={instanceId: inst-06zx1zd03jfp, kind: instance, role: member}
 12  00:51:25.062  activity-interval-closed
 13  00:51:25.089  member-lifecycle-changed  → SETTLED
```

The Officer decided **5.9 s** after the ask; the worker's `echo R149-TRANSFER` executed and
settled; the Leader called `team_resolve_control` **zero** times and said so in its report
(`vom-leader-report.txt`: "我一次 team_resolve_control 都没调用"). No transfer, no Leader
preemption. Full delegation works on the real model.

### Run 2 — a real handoff, and the new notice is correct (root `session-63da2054-f1d0-4271-ae1e-33ece81de955`)

```
 21  00:54:44.866  control-request-recorded   ctrl-1xbxthi0qzuxm90kzb2og0uz
 22  00:54:44.885  team-review-wake-routed    route=officer (inst-0ppehxr0bg7m)
 23  00:54:44.904  team-review-wake-delivered
 24  00:54:48.771  control-current-leg-transferred actor=officer cause=officer-handoff
                    reason="Insufficient detail to judge: only the requestId was provided — no
                    summary, toolName, kind, or authority scope. Handing the leg to the Leader."
 25  01:00:39.024  team-coordination-recorded   (Leader → member)
 26  01:00:39.066  team-message-delivered
```

3.9 s after the wake, the Officer handed off. **The Leader's session then contained the new
notice, verbatim** (`vom-leader-transfer-notice.txt`):

```
[team-control-transferred requestId=ctrl-1xbxthi0qzuxm90kzb2og0uz] The review of this Team member
operation was handed back to you. It is now YOURS to decide.
…
handedOffBy: officer inst-0ppehxr0bg7m
cause: officer-handoff
reason: Insufficient detail to judge: only the requestId was provided — …
transferredAt: 2026-12-05T00:54:48.771Z
```

Before the fix that text could not exist (the renderer had no way to name any of those fields).

### …and the case did close, but not because of the notice (residual defect R149-D1)

At `01:01:5x` the Leader's transcript showed `2 条排队消息` (two queued messages) with the
transfer notice among them, and the Leader still polling
(`vom-leader-busy-queued.txt`):

> `~6 minutes elapsed, still pending. The officer hasn't acted.`
> `Officer still SETTLED — never ran …`
> `Unchanged. The officer is SETTLED and idle — the case appears not to be actively routed.`

The Leader was inside one long turn, blocked in `team_collect` ("Longer wait for officer review
decision"). Code reason, and it is a deliberate design choice, not an accident:
`deliverRootControlNotification` awaits `whenIdle` and materializes after the delivery
(`packages/runtime/src/plugin/vnext/agent-bindings.mjs`, root-delivery comment block), while the
work-settled wake and the review wake use `followup`/`steer` acceptance-only semantics
(`deliverRootWorkCompletionNotification`, `deliverReviewWake`). So a control notice **queues**
behind a busy Leader turn instead of steering into it.

The Leader then messaged the Officer directly (`01:00:39`, seq 25–26); the Officer answered at
`01:00:47` (seq 27–28) that the leg was the Leader's, quoting the handoff fact and telling it the
ladder was closed. **The Leader decided from that message, not from the notice:**

```
 29  01:03:50.779  team-work-admitted            (a new Leader turn begins)
 35  01:04:47.720  control-decision-recorded     ctrl-1xbxthi0qzuxm90kzb2og0uz decision=allow
                    decider={instanceId: inst-leader, kind: instance, role: leader}
                    note="Officer 已 handoff 该 leg 给 Leader（durable fact: control-transferred,
                    target=leader, cause=officer-handoff）；Worker 的 bash 命令为 ls -la | head -3;
                    umask，属常规只读探测…"
 36  01:04:49.623  activity-interval-closed      inst-0d4myor1ubev
 37  01:04:49.651  member-lifecycle-changed      inst-0d4myor1ubev → SETTLED
```

So: the transfer notice's **content** is fixed and it **is** delivered, but it arrived roughly ten
minutes after the handoff and **after the Leader had already resolved the case through a direct
message**. The Leader itself reports that ordering (`ledger` seq 38: "`decisionSequence=35`，早于
事后到达的 `[team-control-transferred]` 通知"). That is a latency failure, not a content failure —
and it is exactly why R149-D1 stays open rather than being claimed fixed.

---

## 5. Residual defects (measured, NOT fixed this round)

- **R149-D1 — a control notice cannot reach a Leader that is busy.** Measured: handoff at
  `00:54:48`, decision at `01:04:47`, notice read after the decision. The transfer notice is
  correct but queues behind the running turn. Candidate fixes (plugin-side): deliver the transfer
  notice with the steer-capable wake primitive (`deliverReviewWake`-style, acceptance-only) rather
  than `deliverRootControlNotification`'s await-idle path; or make `team_collect` yield when a
  control notice is pending.
- **R149-D2 — no reader surface can express who holds a pending leg.**
  `team_list_pending_control` returns the durable row, which says `reviewAuthority: "leader"`
  always (it is the floor) and has no `decidedBy` / `delegatedReviewer` / `currentLeg` field —
  see the run-2 Leader's reasoning: "The Officer is SETTLED and idle — the case appears not to be
  actively routed". The routing fact (`team-review-wake-routed.recipientInstanceId`) and the
  transfer fact are the only durable evidence, and no tool projects them.
- **R149-D3 — the Officer wake can arrive with almost no payload.** Run 2's Officer handed off
  because "only the requestId was provided — no summary, toolName, kind, or authority scope",
  while run 1's Officer (same build, same blueprint) decided allow on the same ask shape. Correct
  escalation behaviour, but it means the Officer's decision is decided by *how much of the leg the
  wake rendered*, which the operator cannot see or control.

---

## 6. Disclosures (no PASS is claimed from these)

- The two post-fix runs used a **dev-link** profile (`link:` dependency), not the shipped
  `github:…#tag` install path. The world was `tests/homes/r149-fix`, host `:3190`, model
  `deepseek-flash`, one model, two runs. Both are real model turns; neither is a release gate.
- The team's default workspace resolved to the **repo checkout** (`dsh-agent-team`), not
  `tests/homes/r149-fix/trial-workspace`: the world's profile default workspace could not be
  created and the picker only offered existing directories (`无法创建默认工作区，请通过“选择工作区”选择文件夹`).
- Run 2's decision was recorded while this report was being edited: `allow` at `01:04:47`, worker
  settled at `01:04:49`; the final ledger was re-extracted afterwards (seq 15–41).
- Session transcripts are not readable in this environment (they are zstd frames); every quote
  above comes from the ledger, the member fact files, or the GUI's rendered transcript.

## 7. Files

| Path | What |
| --- | --- |
| `dev/agent-workflow/evidence/r149-rev3/` | pre-fix world (`r148-ship`) ledger + domain for the 8 m 52 s case |
| `dev/agent-workflow/evidence/r149-wake-authority/` | rev-2-era pathology run (Officer without a shell, self-blocked) |
| `dev/agent-workflow/evidence/r149-fix-run1/` | run 1 (delegation decided by the Officer in 5.9 s) |
| `dev/agent-workflow/evidence/r149-fix-run2/` | run 2 (real handoff; new notice bytes; busy-Leader queueing) |
| `dev/agent-workflow/evidence/r149-transfer-notice/gates/01-ci-pr-gate-full.log` | the full ten-leg gate at the round-149 head: `pass=10 fail=0` (census counts moved, identity set identical) |

---

## 8. Gates

`node scripts/ci-pr-gate.mjs --full --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store`,
measured at head `89882d9bb` (this round's commit): **`DSH-CI-VERDICT pass pass=10 fail=0 skip=0
skipped=none legs=10 refused=0 refusedlegs=none seconds=337.8`** — transcript in
`gates/01-ci-pr-gate-full.log`. Census captured `611f/7527l` twice with identical identity sets,
i.e. **the counts moved, the set did not** (the baseline document's own 626 / 7936 is context, the
identity set is the verdict); `artifacts-at-head` reports `compared=1971 drift=0`.

The FIRST `--full` attempt at this tree, before the bookkeeping fix, was RED on exactly one leg:
`DSH-CI-VERDICT fail pass=9 fail=1 skip=0 skipped=none legs=10 refused=0 seconds=357.5`, and all
**five** new red identities were in `packages/testkit/test/p4t6-session-event-scan.test.ts` — the
round's two new scannable files were unbooked and the coverage leg read `scanner counts 1349,
ledger derives 0 + 1347 = 1347`. That is the p4t6 law doing its job, not an upstream problem. Fixed
by booking both paths in `packages/testkit/test/p4t6-bookings/round149handoffnotice.json`
(1347 → 1349, measured, with the RED reading quoted in its `tieNote`); the comparison JSON from the
RED run is committed at
`dev/agent-workflow/evidence/a4-pr7/ci-gate/scratch/census-comparison-20261205T011159Z-3.json`.
