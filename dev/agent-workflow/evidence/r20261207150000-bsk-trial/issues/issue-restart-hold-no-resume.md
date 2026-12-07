## 环境

- 试用标签 `v0.3.0-trial.49`（peel `bb1addc8a9dee5d22d32331d2483c59f475aa7d4`；`pnpm-lock.yaml` 的 40-hex 与 `git rev-parse v0.3.0-trial.49^{commit}` 一致）
- 宿主 DSH `0.2.2-rc.5`（`tests/deepseek-harness-next`），端口 3186，`DSH_HOME=tests/homes/r20261207150000-bsk/w1`
- 团队：蓝图 `trial-team` rev 4，成员 preset `a5sf-governed-member`，`reviewRouting.enabled: true`、`whenOfficerUnavailable: hold`
- 全程真实 Chromium（bsk）+ 真实 GUI；人（我）在「治理介入」面板裁决

## 现象（一句话）

**宿主机进程重启后，对重启前遗留的待裁决点「允许」：决策被成功记录、待裁决卡片消失，但被挂起的 bash 调用没有恢复执行 —— 工作单元永远停在 `running`，成员仍显示「已激活」，Leader 只能无限等待，界面没有任何错误或超时提示。**

## 复现步骤

1. 建团队（`trial-team` rev 4 + `a5sf-governed-member`），用对话让 Leader `team_archive_member` 归档 Officer，使 review 路由无人可派 → 走 `whenOfficerUnavailable: hold`。
2. 让 Leader 给已存在的 Worker-1（`inst-0utsdi91j2o6`）下一条 shell 任务（`pwd` 然后 `ls -1ap .`）。
   - 15:25:49 工作准入（`admittedSequence: 29`），15:25:51 产生 durable control `ctrl-151ypa714gv1ww1b0uowt081`（`case-0ao5ec115cjo261nol8cf1ta`，`hold: officer-availability-unconfirmed`），界面显示「1 项待裁决」。
   - Worker 会话最后一条记录 = `tool/call bash {"command": "pwd"}`，停在 **15:25:51**，等待裁决。
3. **杀掉宿主进程并重启**（同一 `DSH_HOME`、同一端口 3186）。
   - 重启日志：`UTE2-WRITER-LOCK reclaimed previousPid=3 ... at=2026-12-07T07:29:18.380Z`、`remote mount: MOUNTED channel=/team-remote`、`ISSUE #826: revived durable Team root 'session-4a8b19a0-...' in-process`。
4. 用新 token 重新打开页面：团队/成员/时间线/待裁决项都还在（「1 项待裁决」，卡片 `request ctrl-151ypa714gv1ww1b0uowt081 · leg 1` 带「允许/升级/拒绝」）—— 这一步是**正常**的。
5. 点「允许」。

## 实际观察

- 决策确实落库：时间线出现 `15:34:18 控制裁决 Worker-1 allow 允许`；通知 `[team-review-hold-resolved requestId=ctrl-151ypa714gv1ww1b0uowt081] decision: allow / decider: human / decisionSequence: 33 / decidedAt: 2026-12-07T07:34:18.624Z`。
- 界面状态：`项待裁决` 归 0，卡片消失 —— 看起来「处理完了」。
- **但之后什么都没有发生**：时间线没有 `活动结束`，Worker 不再产出，没有任何错误提示或「已恢复」提示。
- Worker 会话文件 `session-team-child-5ca78640635fde8ce2ff8d785e186156/session.v4.jsonl.zstd` 的 mtime 冻结在 **15:25:51**；最后两条记录是 `assistant/message`（seq 63）+ `tool/call bash {"command":"pwd"}`（seq 64），**没有对应的 `tool/result`，也没有后续 turn**。
- Leader 反复 `team_collect`，从 allow 前到 allow 后拿到的是同一份状态（UTC 时间）：
  - 07:26:13 / 07:26:22 / 07:34:42 / 07:35:16 / 07:36:01 / 07:37:06 / 07:38:40 / 07:40:17 / 07:42:22
  - 全部为 `{"requestToken":"lead-followup-worker-0019","status":"running","instanceId":"inst-0utsdi91j2o6","admittedSequence":29,"resumePossible":true}`
- Leader 自己的判断（会话原文摘要）：`Worker is RUNNING (actively working). So it's still in-flight.` → 它只能 `sleep` 轮询，没有别的入口。
- 即：从 allow 起 **≥ 8 分钟**（07:34:18 → 07:42:22，仍在继续）没有任何执行、结束或失败信号。

## 对照（说明不是「allow 本身不生效」）

- 同一轮、同一团队、**不重启**的情况下：15:10:40 对 `ctrl-1ka1r2m0am9y2n05634uc0q9` 允许，`pwd` 正常执行并返回 `exit code: 0`（`./`、`../`）。
- 所以 allow 的执行恢复链路在「进程没重启」时是通的；**只有「重启后再裁决」这条路径是死的**。

## 期望

二选一即可，但不能静默悬挂：

1. 重启后对被恢复的 durable control 裁决时，能重新拉起被暂挂的调用（`resumePossible: true` 已经这么承诺了）；或
2. 如果重启导致执行上下文丢失、无法恢复，那么裁决后必须立刻给出明确结果（例如工作单元以 `aborted` / `resume-impossible` 结束，成员不再显示「已激活」），并让 Leader 的 `team_collect` 立即拿到结构化失败，而不是永远 `running`。

## 影响

- 用户看到「0 项待裁决 + 成员已激活」，会认为团队在干活，实际上该工作单元永远不会结束；Leader 会一直 sleep 轮询，烧 token 且再也无法交付这条任务。
- `team_collect` 返回 `resumePossible: true` 与事实相反，把「无法恢复」伪装成「正在恢复」。
- 重启是本轮 D 类验收的常规操作（发布/升级/崩溃恢复都会触发），这条路径不可用意味着**任何跨重启的治理待裁决都是一次性的黑洞**。

## 与既有 issue 的区别（不是重复）

- #874 说的是「允许后 3 秒同一条 admission 又冒出新待裁决」——本轮复核后确认当时第二条是**另一条命令**（`pwd` → `ls -1ap .; echo "EXIT:$?"`），我会在 #874 里更正；与本条无关。
- #862 说的是「重启后待回答的问题卡片消失 / 徽章用词」——本条的卡片**没有消失**，裁决**也成功记录**了，坏的是「裁决之后的执行恢复」。
- #871 说的是「成员被 LLM 流卡住，collect 恒 running」——本条的成员卡在**审批恢复**上（worker 会话最后是待裁决的 `tool/call`，不是 LLM 流）。

## 证据

- 证据目录：`dev/agent-workflow/evidence/r20261207150000-bsk-trial/`
- `logs/D-persistence.txt`（重启全流程时间线 + worker/leader 会话取证）
- `vom/D3-pending-before-restart.txt`（重启前「1 项待裁决」）
- `vom/D4-after-restart.txt`（重启后待裁决仍在）
- `vom/D6-after-allow-post-restart.txt`、`vom/D8-after-second-reload.txt`（allow 后 0 待裁决、无「活动结束」）
- `screens/D3-pending-before-restart.png`、`screens/D4-after-restart.png`、`screens/D8-after-second-reload.png`
- `logs/host-restart.log`
- 通知清单：`logs/F2-F3-notice-inventory.txt`（3 条 hold / 3 条 resolved，通知面本身正常）
