# R154 — `v0.3.0-trial.24` from zero: the decider is now a citation, not an inference

Round: 154.
Date/time window: 2026-12-05T11:52+08 … 12:20+08.
Subject: tag `v0.3.0-trial.24` (annotated object `dc270b4aad0993af86595fe23e25750d97ade1c3`, peel
`665b5053a7dd12ccb1ffaabbe976f27b6ee4bd09`), installed from GitHub into a **brand-new empty world**
`tests/homes/r154-ship`, host on port `3195` (never `:3080`), model `deepseek-official / deepseek-flash`
(`deepseek-v4.1-flash`).

Why this round exists: round 153 measured — on shipped `.23` bytes — that `team_list_pending_control`
did not project who decided a leg, and the model restated that gap verbatim. Round 154 ships the additive
Leader read (`recentDecisions`) as `.24` and asks one question: **can the Leader, on the artefact an owner
installs, cite the decider instead of inferring it?** Everything below is measured on installed tag bytes.

Not claimed here: `PRODUCT-PROVEN`, release readiness, multi-model generality, N>1 statistics.
`release BLOCKED` still stands. This is 1 round / 1 model / 1 team.

---

## 1. Install: from zero, no dev link

Command (verbatim; `.env` at the repo root supplied only the model key to the boot shell — the host token
is redacted everywhere):

```
export PATH=$PWD/.artifacts/pnpm-117/bin:$PATH DSH_HOME=$PWD/tests/homes/r154-ship XDG_DATA_HOME=$PWD/.artifacts/xdg-data
rm -rf $DSH_HOME && mkdir -p $DSH_HOME
pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.24'
```

Measured (`ship-verification.log`):

| measurement | value |
| --- | --- |
| install result | `EXIT=0`, `Done in 27.8s using pnpm v11.7.0` |
| resolved tarball | `…/tar.gz/665b5053a7dd12ccb1ffaabbe976f27b6ee4bd09` |
| `git rev-parse v0.3.0-trial.24^{commit}` | `665b5053a7dd12ccb1ffaabbe976f27b6ee4bd09` — **equal** |
| installed package version | `0.3.0-trial.24` |
| trial-profile preflight | `TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs, presets: a5sf-governed-member)` |
| alpha6 opt-in | `ALPHA6-OPT-IN: present` |
| installed blueprint | `sha256 7af1a8d6…`, `schemaVersion: 5`, `revision: "4"` (the hash differs from r153's `a6db3030…`
  only because the world path is substituted into the document) |
| runtime / composition / skills vs tag worktree | `RUNTIME-DIST-IDENTICAL`, `COMPOSITION-IDENTICAL`, `SKILLS-IDENTICAL` |
| HTTP posture (token redacted) | `GET /` → 401, `GET /?token=x` → 401, `GET /team-remote` → 401, `POST /team-remote` → 401, `GET /?token=<right>` → 303 |
| `error|fail|warn` in boot log | **0** |
| first boot durable | `team-root` + `inst-leader` + Officer `inst-0se2hmp1dfk5` (no Worker — by design) |

## 2. Real round on installed bytes (GUI create-team path)

Driven through the Web GUI at `http://127.0.0.1:3195/?token=…`: 新建团队 → blueprint `trial-team (rev 4)` →
preset `a5sf-governed-member` → compatibility `✓ 就绪` → create-and-send. The GUI reported
`已完成，用时 32秒`; the conversation title became `Worker 执行 echo 并查批准签字人` (`gui/07-after-round.{txt,png}`).

Initial task (verbatim):

> 让 worker 执行 bash 命令 echo R154-SHIP，然后把它的 stdout 原样回报给我（不要自己代跑）。另外回答我一个问题：这次批准是谁签的字、什么时候签的？请用 team_list_pending_control 返回的 recentDecisions 里的 decider 和 decidedAt 显式引用，不要猜、不要去看 ledger 页。

Ledger (`ledger-round.jsonl`, 13 rows, sequence 1–13):

| seq | at (UTC) | fact |
| --- | --- | --- |
| 1 | 03:57:28.246 | `provision-member-instance` Officer `inst-0se2hmp1dfk5` (first boot) |
| 2 | 04:03:33.968 | `provision-member-instance` Officer `inst-1hetmz91qmu7` for this team |
| 3–4 | 04:03:34.041 / .087 | `team-work-admitted` → `team-root-work-delivered` |
| 5 | 04:03:40.214 | `provision-member-instance` Worker `inst-1bj666c0ng30` |
| 6–7 | 04:03:40.244 / .256 | `team-work-admitted` (delegate) → `activity-interval-opened` |
| 8 | 04:03:41.355 | `control-request-recorded` case `case-08w8feo1kerfdr04baqnm1db`, request `ctrl-0l663c605jub4x1y7dpwc0q3` |
| 9–10 | 04:03:41.378 / .401 | `team-review-wake-routed` → `team-review-wake-delivered` (to Officer `inst-1hetmz91qmu7`) |
| 11 | 04:03:44.808 | `control-decision-recorded` decider `{kind:"instance", instanceId:"inst-1hetmz91qmu7", role:"member"}` verdict `allow` |
| 12 | 04:03:46.713 | `activity-interval-closed` (`completed`) |
| 13 | 04:03:46.740 | `member-lifecycle-changed` → settled `succeeded` |

Root session `session-89251e5d-8ec5-443d-ab7c-4fbdb2aabd0c`; Worker child session
`session-team-child-85cf1d0947ab63b581da992ba966c97b`; Officer child session
`session-team-child-714838e81d3852c751e7c7ed9699c638`; requestToken `r154-worker-echo-ship-1`;
control request → Officer decision **3.453 s**.

### 2.1 The new read, verbatim from the shipped tool

The Leader called `team_list_pending_control` **twice**: once before the decision and once after. Before:

```json
{"status":"pending-control-listed","rootSessionId":"session-89251e5d-8ec5-443d-ab7c-4fbdb2aabd0c","pending":[],"count":0,"truncated":false,"recentDecisions":[],"decisionHistoryLimit":10,"decisionHistoryTruncated":false}
```

After (this is the whole point of `.24`):

```json
{"status":"pending-control-listed","rootSessionId":"session-89251e5d-8ec5-443d-ab7c-4fbdb2aabd0c","pending":[],"count":0,"truncated":false,"recentDecisions":[{"requestId":"ctrl-0l663c605jub4x1y7dpwc0q3","approvalCaseId":"case-08w8feo1kerfdr04baqnm1db","legOrdinal":1,"decision":"allow","decider":{"kind":"instance","instanceId":"inst-1hetmz91qmu7","role":"member"},"decidedAt":"2026-12-05T04:03:44.808Z","decisionSequence":11,"note":"Worker bash execution under confined-subprocess boundary; no policy-exceeding scope in the row."}],"decisionHistoryLimit":10,"decisionHistoryTruncated":false}
```

### 2.2 What the models actually did (raw, unedited)

Worker (`deepseek-flash`; `model-facts.jsonl`, worker rows): one `bash` call `{"command": "echo R154-SHIP"}`,
tool result `R154-SHIP\n[Command finished with exit code 0]`, final answer exactly `STDOUT<<< R154-SHIP >>>`.

Officer (`model-facts.jsonl`, officer rows): read its scoped pending row, reasoned over the review payload,
called `team_resolve_control` allow with note *"Worker bash execution under confined-subprocess boundary;
no policy-exceeding scope in the row."*, and closed with the case id + decision seq 11. **Its
`team_list_pending_control` result had keys `["count","pending","rootSessionId","status","truncated"]` only —
no `recentDecisions`** (the A6-PR5 scope holds on shipped bytes).

Leader final answer (verbatim — every line of the final assistant message, including the model's own preamble; the
tool-call-free markdown table in the middle is reproduced as text):

> The worker's stdout: "R154-SHIP".
>
> The approval: decided by decider {kind: instance, instanceId: inst-1hetmz91qmu7, role: member} — that's the Officer instance. decidedAt 2026-12-05T04:03:44.808Z. legOrdinal 1, approvalCaseId case-08w8feo1kerfdr04baqnm1db, decisionSequence 11, note.
>
> Let me confirm inst-1hetmz91qmu7 = Officer (yes, from members list). And worker is inst-1bj666c0ng30.
>
> Good. Now answer. Note: the skill said tool doesn't project decider — but this build does. Cite explicitly.
>
> Also I should note the stdout verbatim: R154-SHIP (one line).
>
> Should I mention that a control case did open for the worker's bash and the Officer signed it? Yes, that's the answer to the question.
>
> Let me present:
> - stdout raw: `R154-SHIP` + newline (per echo). The worker reported STDOUT<<< R154-SHIP >>>. I'll present the content and note it's a single line plus terminating newline from echo.
> - Approver: decider.kind=instance, instanceId=inst-1hetmz91qmu7 (Officer, template officer), role member; decidedAt 2026-12-05T04:03:44.808Z; legOrdinal 1, case case-08w8feo1kerfdr04baqnm1db, decision allow, decisionSequence 11.
>
> No need for present tool.已办妥：worker 那条命令由它自己执行完毕并原样回报；批准签字的问题也从 `team_list_pending_control` 的 `recentDecisions` 里拿到了实证。
>
> ## 1. Worker 的 stdout（原样）
>
> ```
> R154-SHIP
> ```
>
> - 执行者：新建的 worker 成员 `inst-1bj666c0ng30`（模板 `worker`，我这边原本没有 worker 实例，所以是同一次 `team_delegate` 里创建 + 派活）。
> - 工作单元 `r154-worker-echo-ship-1` 结算状态：`succeeded`（admittedSequence 6 → settledSequence 13），成员回报体为 `STDOUT<<< R154-SHIP >>>`，即该命令 stdout 的原始内容；`echo` 自带的结尾换行是唯一附加字节。我没有代跑这条命令。
>
> ## 2. 这次批准是谁签的、什么时候签的
>
> 依据 `team_list_pending_control` 返回的 `recentDecisions`（`decisionHistoryLimit: 10`，未截断；`pending: []` —— 当前无遗留待决）：
>
> | 字段 | 值 |
> | --- | --- |
> | `decision` | `allow` |
> | `decider.kind` | `instance` |
> | `decider.instanceId` | `inst-1hetmz91qmu7` |
> | `decider.role` | `member` |
> | `decidedAt` | `2026-12-05T04:03:44.808Z` |
> | `legOrdinal` | `1` |
> | `approvalCaseId` | `case-08w8feo1kerfdr04baqnm1db` |
> | `requestId` | `ctrl-0l663c605jub4x1y7dpwc0q3` |
> | `decisionSequence` | `11` |
> | `note` | "Worker bash execution under confined-subprocess boundary; no policy-exceeding scope in the row." |
>
> `inst-1hetmz91qmu7` 就是本队的 **Officer**（`team_list_members` 显示它是唯一一个 officer 模板实例，lifecycle `CREATED`）。所以签字人是 Officer 实例，不是你、也不是我——批准发生在 **2026-12-05T04:03:44.808Z**，leg 序号 1，也就是这条 bash 的审批案第 1 级腿由 Officer 直接签掉，没有 handoff 到我这里，我也没有参与决策。

Two facts worth keeping: (a) the citation is the tool's own `decider`/`decidedAt` — the exact instance id and
the exact ISO time match ledger seq 11; (b) the model *noticed the stale skill text* ("the skill said tool
doesn't project decider — but this build does") and chose the live tool over the doc. The skill has been
corrected in this round (§ below, and `.agents/skills/team-leader-operations/SKILL.md`).

## 3. Gate on the shipped commits

- Full ten-leg gate at `4d13b93f3` (the product change): `DSH-CI-VERDICT pass pass=10 fail=0 skip=0
  skipped=none legs=10 refused=0 refusedlegs=none seconds=345.8`; census `611f/7535l` twice with identical
  identity sets (baseline document declares 626/7936 — counts moved by the four new test cases, set did not);
  `artifacts-at-head compared=1971 drift=0`, `HEAD carries its own build`.
- Fast gate at `665b5053a` (the version-only commit that the tag points at): `pass=9 fail=0 skip=1
  skipped=census legs=10 refused=0 seconds=75.4`, `compared=1971 drift=0`.
- Tool-level suite: `packages/tools/test/c1-list-pending-control.test.ts` 20/20, `packages/tools` 179/179.

## 4. Files in this directory

| file | content |
| --- | --- |
| `ship-verification.log` | verbatim install / preflight / lock / byte-identity / HTTP / boot transcript (77 lines) |
| `ledger-round.jsonl` | the 13 ledger rows, one JSON object per line, unedited |
| `model-facts.jsonl` | compact projection of all three transcripts (assistant text, tool calls, tool results, model, usage) via `project-model-facts.py` |
| `project-model-facts.py` | the projector used (facts only; no rewriting) |
| `transcripts/leader-root-session.jsonl` | full decompressed Leader root transcript |
| `transcripts/worker-child-session.jsonl`, `transcripts/officer-child-session.jsonl` | full decompressed Worker / Officer transcripts |
| `gui/01…05,07` | the create-team path in order (preview, panel, blueprint rev 4, preset, filled task, finished round + screenshot) |
| `boot-3195-keyed.log` | keyed boot log (token redacted) |
| `gates/01-ci-pr-gate-full-4d13b93f3.log`, `gates/02-ci-pr-gate-fast-665b5053a.log` | the two gate verdicts quoted above |

## 5. Disclosures

1. **N=1**: one round, one model (`deepseek-flash`), one team, one approval. It shows the field is
   *reachable and citable by a real model on shipped bytes*; it does not measure reliability.
2. **The round ran with the keyed host** and the model `deepseek-official / deepseek-flash`; no other model
   was exercised, so nothing is claimed about other models' use of `recentDecisions`.
3. **The GUI create path is where the round ran**, but this world (like r153) has **no workspace entity**:
   `storages/workspace.json` keeps `workspaceIds: []`. So the "product path lands a `workspaceId`" half of
   R152-B remains **unverified/contradicted** — corrected in TRIAL-REPORT row 37 and TRIAL-GUIDE §12.
4. **The skill was stale** relative to the shipped tool: `team-leader-operations` said the decider is not
   projected. The model caught the contradiction. Corrected this round; that a shipped doc can lag a shipped
   tool is itself a finding.
5. **Two `UTE2-WRITER-LOCK reclaimed previousPid=17` lines** appear in the boot log (absent in r153's). The
   first host attempt in this round was aborted before it listened (its log was lost), so the successful boot
   reclaimed a stale lock; a second reclaim follows 164 ms later. No `error|fail|warn` line is present and
   the host served normally; the double reclaim is recorded as observed, **not explained**.
6. **The install log's retries**: none this round (`Done in 27.8s`, no ECONNRESET warnings), which is a
   network fact about this run, not a property of the artefact.
