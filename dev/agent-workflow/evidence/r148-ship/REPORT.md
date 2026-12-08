# R148 — `.19` from zero + real model: the two outstanding Alpha.6 arms (#834 re-check, #835 re-check)

- Round: 148 · branch `vnext/a1-cut` · worktree `.worktrees/vnext-a1-cut`
- Date: 2026-12-05 (+08) · world `tests/homes/r148-ship` · port **3189**
- Tag: `v0.3.0-trial.20` (docs/evidence only — product bytes = `.19`)
- Model: real `deepseek-flash` (catalog `deepseek-flash`), key from the repo-root `.env`

## 0. Verdict codes

| Arm | Code | Meaning |
| --- | --- | --- |
| `.19` from-zero install | `INSTALL-IDENTICAL` | version/lock/tree match the tag; boot clean; 401→303 |
| #834 on the installed tag | `NOTICE-AFTER-CREATE` | the create notice appears in the new root on a stock install (and is gone after reload) |
| #835 on a fresh home | `FIRST-BOOT-TEAM-ROOT` | a never-used home already carries `team-root` + one Officer before any user act |
| Alpha.6 auto Officer | `WOKE-ADVISORY-LEADER-DECIDED` | worker ask → wake routed to the auto Officer; the durable leg stayed `leader`; the auto Officer looped on its own `bash` asks |
| Alpha.6 second-Officer guard | `OFFICER-ALREADY-LIVE-REFUSED` | creating a second Officer while one is live is refused with an actionable typed error |
| Alpha.6 Officer death → re-launch | `ARCHIVE-THEN-CREATE` | archive (SETTLED→ARCHIVED) then create → the wake of the next ask is addressed to the **new** Officer instance and it executes |

## 1. From-zero install of `v0.3.0-trial.19`

Fresh `tests/homes/r148-ship` (directory absent) → `pnpm dsh plugin --profile web add
'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.19'` → `install-trial-profile.sh`.

```
+ dsh-agent-team github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.19
Done in 29.3s using pnpm v11.7.0

0.3.0-trial.19
tar.gz/30fa47c86c0d1180f74b540422857350113ada64     # = git rev-parse v0.3.0-trial.19^{commit}
RUNTIME-DIST-IDENTICAL
COMPOSITION-IDENTICAL
SKILLS-IDENTICAL
dep: github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.19
bundles: ["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app","dsh-agent-team"]

GET / -> 401
GET /?token -> 303
error/fail matches: 0
```

Full transcript (commands + raw output): `ship-verification.log`. The installer also reported the
Alpha.6 opt-in line (`alpha6ReviewRouting = true`, wake-intent dir under `centre/`).

## 2. #834 on the installed tag — the round-147 caveat is closed

Round 147 measured the notice with a **hot-swapped** bundle and explicitly did not claim the installed
tag behaved that way. This round measured the stock install:

1. sidebar `新建团队` → dialog with no blueprint: `status "兼容性 先选择一个团队蓝图：选定后会自动运行兼容性检查，创建按钮才会启用。"` + disabled `创建团队` (the #833 fix, still live) — `vom/10-dialog-hint-no-blueprint.txt`;
2. `团队蓝图` → `trial-team (rev 2)` → `status "兼容性 ✓ 就绪"` — `vom/12-dialog-ready.txt`;
3. `创建团队` → overlay closes, the new root opens, and the notice appears:

```
status "团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。"
button "团队 1 运行中"
```

(`vom/20-after-create-notice.txt`.) After a full page reload the notice is gone — `vom/21-after-reload-notice-gone.txt`
has no `团队已创建`, which is exactly the transient limitation written in R147. **#834 keeps its partial
status**: the "creation finished" trace exists on a real install; "creation in progress" feedback and
durability are still missing.

## 3. #835 on the fresh `.19` home

Before any user action, the durable store already contained:

```
tables.team_sessions keys: team-root
team_session team-root -> createdAt 2026-12-04T23:41:47.029Z, blueprint trial-team rev 2
member_instance inst-leader
member_instance inst-0se2hmp1dfk5 -> templateId officer, lifecycle CREATED, childSessionId session-team-child-e899c402…
```

(`first-boot-domain.txt`, `vom/02-first-boot-state.txt`.) Same as `.17` in round 146: stock `bootPhase:
create-or-open` materialises a team before the user does anything, with no provenance label. #835 is
**not** a regression of this round, it is a standing trial-layer design gap.

## 4. Round 1 — the auto Officer arm (real model)

Team created through the dialog with an **initial task** (the documented root-work delivery, so the task
is not lost if the tab closes). Root `session-e8408336-7b41-4b06-8b20-c14ac5e166f6`; created members:
`inst-0qjzdvf0xwl0` Officer (auto), later `inst-08854u61mzif` worker `Worker-R148-ARM-A`.

The real-model Leader drove the round itself (6 turns / 66 steps / 2.7M tok). Durable ledger (24 rows for
this root, `ledger-round1.jsonl`) in sequence order:

```
  9 23:47:31.208 control-request-recorded     ctrl-1rzlkml00jijb81kl70x30yd   (worker bash ask)
 10 23:47:31.228 team-review-wake-routed      requestId ctrl-1rzlkml…-  recipientInstanceId inst-0qjzdvf0xwl0  routeRole officer
 11 23:47:31.249 team-review-wake-delivered   deliveredToInstanceId inst-0qjzdvf0xwl0
 12 23:47:34.505 control-request-recorded     ctrl-1a1lihd0hcggom1krbf9310z   (Officer's own bash ask)
 13 23:47:35.717 control-decision-recorded    ctrl-1rzlkml…  allow  decider inst-leader
 16 23:47:58.798 control-decision-recorded    ctrl-1a1lihd…  allow  decider inst-leader
 17 23:48:00.321 control-request-recorded     ctrl-1ljdklu1qc712d0h9b9dw1i6   (Officer asks again)
 18 23:51:28.064 control-decision-recorded    ctrl-1ljdklu…  deny   decider inst-leader   (answered by the human as a policy choice)
 19 23:51:31.148 control-request-recorded     ctrl-1eixs7r0hotmwc0giy1yx1y7   (Officer again)
 20 23:51:49.452 control-decision-recorded    ctrl-1eixs7r…  deny   decider inst-leader
 23 23:51:53.912 control-request-recorded     ctrl-0pw7pqz1psyggg1ksh05t0qp   (late Officer ask)
 24 23:52:29.969 control-decision-recorded    ctrl-0pw7pq…  deny   decider inst-leader
 25 23:52:33.555 control-request-recorded     ctrl-03666rm0778wuh0tn5tyg198    (late Officer ask)
 26 23:53:39.591 control-decision-recorded    ctrl-03666rm… deny   decider inst-leader
```

What the worker actually ran (its own result, quoted by the Leader): `bash` → stdout `R148-ARM-A`,
`[Command finished with exit code 0]`, `是否进入审批等待：否` — while the ledger shows the call was
gated by `ctrl-1rzlkml00jijb81kl70x30yd`; the member's view does not expose the wait (documented gap,
round 146 saw the same).

The auto-created Officer behaved as a reviewer that cannot sign: it was woken for the worker's ask, but
the case's durable leg was `leader` (`reviewAuthority: "leader"`, `requiredAuthorityAtCreation: leader`),
so instead of deciding it began running `bash` itself and produced four more asks — two denied, one
denied after the Leader asked the **human** a question ("Officer 正在循环 … 这个新 case 怎么处理？",
`vom/34-human-ask-officer-loop.txt`), and the operator answered **deny**. The Leader then sent the Officer
a coordination message and the Officer self-reported stopping (`team-coordination-recorded` seq 21,
`team-message-delivered` seq 22; final Officer lifecycle SETTLED, worker SETTLED).

**Redelivery observation**: after the round's terminal state the same `[team-root-work
requestToken=team-work-a2fb53ef-…]` message was delivered **five** times into the Leader session, each
delivery starting a new turn in which the model re-read the ledger and re-reported "state unchanged"
(`vom/38-round1-redelivery.txt` counts five `收到执行请求 07:55` blocks). It stopped by itself with no
action taken (the Leader correctly refused to re-decide terminal legs: `CONTROL_REQUEST_DECIDED`). This is
the at-least-once delivery contract showing up as duplicate turns — no dedupe by the session layer.

## 5. Round 2 — Officer death → re-launch, and the duplicate-Officer guard

Same root session, follow-up message. The real-model Leader executed all seven steps in 1 min 18 s and
quoted the raw tool output for each. Durable ledger (`ledger-round2.jsonl`, rows 27–38):

```
 27 23:56:31.917 member-lifecycle-changed  action archive-member  inst-0qjzdvf0xwl0  SETTLED -> ARCHIVED
                steps: close-admission, interrupt, drain-descendants, wait-quiescence, release-residency, commit-archive
 28 23:56:33.340 provision-member-instance inst-0j8nhg507zoa  label Officer-R148-B  templateId officer
 31 23:56:36.016 control-request-recorded  ctrl-0djsgwy1l3rsfj1kqy7as1fw   (worker bash ask)
 32 23:56:36.036 team-review-wake-routed   recipientInstanceId inst-0j8nhg507zoa  routeRole officer
 33 23:56:36.058 team-review-wake-delivered deliveredToInstanceId inst-0j8nhg507zoa
 35 23:56:52.368 control-decision-recorded ctrl-0djsgwy…  allow  decider inst-leader
 38 23:56:54.489 control-decision-recorded ctrl-1ek6vsx0s20efi1ss6r3n1rq  deny  decider inst-leader
```

1. **Duplicate-Officer guard (measured before the archive)** — raw refusal, quoted by the Leader:

```
Error: TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE: review routing: this Team already has a live Officer
'inst-0qjzdvf0xwl0' (lifecycle SETTLED); α6 requires EXACTLY ONE live Officer, so a second one would make
every approval route refuse with 'officer-ambiguous' and could never be archived (a CREATED member has no
ARCHIVED edge). Archive the incumbent first, then create the replacement.
```

2. **Archive** → `SETTLED -> ARCHIVED` with the six documented steps (the review-activity fix from
   round 141 is what makes a review-only Officer archivable at all).
3. **Create the replacement** → `inst-0j8nhg507zoa` / `Officer-R148-B`.
4. **Next worker ask** (`bash`, raw stdout `R148-ARM-B`, exit 0, `succeeded`, `settledSequence 37`) →
   the wake was addressed to the **new** instance (`inst-0j8nhg507zoa`) and delivered
   (`session-team-child-c33cac1f150e6fbd0ac2b193257c7dc8`), the Leader allowed it, and the worker
   really executed.
5. The replacement Officer also tried its own `bash` and received `deny` (`ctrl-1ek6vsx…`), same policy
   as round 1 (one-shot allows, no standing approval).

Final `team_list_members` quoted by the Leader: worker `SETTLED`, `Officer-R148-B` `SETTLED`, old Officer
`ARCHIVED`, leader in place. So the "Officer death → relaunch" arm is **measured**: archive + create is the
legal replacement path, and the replacement really receives review wakes.

## 6. Findings worth carrying into the next round

1. **`wake` grants attention, not authority.** In both rounds every terminal decision was
   `decider.instanceId = inst-leader`, while the Officer was woken (`routeRole: officer`) and could only
   run tools / send messages. The durable leg was `leader` from creation (`reviewAuthority: "leader"`).
   The real-model Leader stated this itself: "wake 赋权与 durable leader leg 不一致 … 本次两轮所有终态
   决定均由 leader 作出". This is the same shape round 146 saw as `control-current-leg-transferred`
   (the Officer handing a leg that was already the Leader's). Alpha.6 as shipped therefore has **no arm
   where the Officer's decision is the terminal one** — document that honestly, do not call the Officer
   the decider.
2. **A woken review-only Officer can loop.** With no signing authority it tried `bash` (for its own
   "verification") and produced 4 extra asks in round 1; the loop only ended when the human denied one and
   the Leader interrupted it. This is a real usability/authority hazard worth an issue.
3. **At-least-once delivery has no session-level dedupe.** The same root-work message arrived 5 times and
   each copy cost a full turn (≈2.7M tok for what was one task). Deferred item "notification redelivery
   wording" is now measured, not speculative.
4. **A Leader-created Officer inherits the Leader session's workspace**, not the blueprint default:
   `provision-member-instance` for `inst-0j8nhg507zoa` records `workspace: /home/armourpiercer/projects`.
   Disclosed as a creation-path detail (round 146/147 also saw the create path ignore the blueprint
   default workspace).
5. **#835 unchanged** (first boot writes `team-root` + Officer, no provenance label) — needs the
   labelling fix, not a behaviour change.
6. The duplicate-Officer guard, the archive steps and the wake-after-replacement all behaved exactly as
   documented — no defect in that path.

## 7. Honest disclosure of this round's own setup

- The team root session's workspace was picked from the UI picker as `projects`
  (`/home/armourpiercer/projects`) because the picker cannot easily reach the deep
  `tests/homes/r148-ship/trial-workspace` path; the round-1 task was therefore sent only through the
  create dialog's **initial task** (root work), which is the path that persists even if the tab closes.
  Consequence visible in the ledger: the Leader-created worker/Officer rows carry workspaces under
  `/home/armourpiercer/projects`, while team creation itself still recorded the blueprint default
  `tests/homes/r148-ship/trial-workspace`.
- Before the task round, one team had already been created from the dialog **without** an initial task
  (`session-d414c684-c202-4975-93b9-1b2b1458c7fc`, auto Officer `inst-1k7ll9x0koah`); it was never used
  for work and is left in place as a second team (the world has three: `team-root`, `d414c684…`,
  `e8408336…`).
- The human-in-the-loop answer in round 1 (deny the Officer's third ask) was a **policy decision by the
  operator**, recorded here as such; it is not a product decision and not part of the blueprint.
- Session transcripts are not readable in this build (zstd `.v4.jsonl.zstd` decode yields a truncated
  stream); the evidence here is the durable ledger, the per-call admission facts, and the VOM frames, not
  transcript text.

## 8. Files

| File | Content |
| --- | --- |
| `ship-verification.log` | install command + raw output, version/lock/tree identity, boot probe, 401→303 |
| `first-boot-domain.txt` | fresh-home durable excerpt before any user act (#835) |
| `ledger-round1.jsonl` | 24 ledger rows of the round-1 root, sequence order |
| `ledger-round2.jsonl` | 36 ledger rows after round 2 (archive/create/wake evidence) |
| `facts-inst-0qjzdvf0xwl0.jsonl` / `facts-inst-0j8nhg507zoa.jsonl` / `facts-inst-08854u61mzif.jsonl` | per-call admission facts (decision / refusalCode / outcome) |
| `team_domain-round1.json`, `team_domain-round2.json` | full durable snapshots |
| `vom/02-first-boot-state.txt` | first-boot UI frame |
| `vom/10-dialog-hint-no-blueprint.txt`, `vom/12-dialog-ready.txt` | the #833 hint and the ready dialog |
| `vom/20-after-create-notice.txt`, `vom/21-after-reload-notice-gone.txt` | #834 on the installed tag (transient) |
| `vom/32-create-with-initial-task.txt` | create with initial task + notice |
| `vom/34-human-ask-officer-loop.txt` | the Leader's human `ask` about the Officer loop |
| `vom/37-round1-final.txt`, `vom/38-round1-redelivery.txt` | round-1 final answer and the 5× redelivery |
| `vom/41-round2-final.txt`, `vom/41-round2-final.png`, `vom/42-final-state.txt` | round-2 final answer + screenshot + final state |
