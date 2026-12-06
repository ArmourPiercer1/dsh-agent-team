# 真实浏览器试用报告 · r20261207070000（rc.5 + v0.3.0-trial.48，受治团队 · 第七轮）

- 轮次：`r20261207070000`（07:00 定时试用，独立试用会话，用户离线）
- 试用包：`github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48`（peel `3f7fa25eb`），`+ dsh-agent-team 0.3.0-trial.48`，`Done in 24.7s`
- 测量宿主：`tests/deepseek-harness-next` = DSH **0.2.2-rc.5**（`9c2670d3bc`），端口 **3185**
- 安装：从 pristine tag 解包（`.artifacts/r20261207070000/pristine`，全量 `git archive v0.3.0-trial.48`）执行 `docs/trial/install-trial-profile.sh`；`TRIAL-PROFILE-PREFLIGHT: PASS (135 row/service pairs … selected: a5sf-governed-member)`、`ALPHA6: opted in`、`TRIAL-PROFILE-WRITTEN`
- DSH_HOME：`tests/homes/r20261207070000-bsk/w1`（工作区内），`XDG_DATA_HOME=…/r20261207070000-bsk/xdg`；bsk home = `.artifacts/bsk/home`；Chrome 扩展 `554edb29`，1 browser connected
- 蓝图：`trial-team` **rev 4**（tag blob `76bd746b…`），`dsh.subprocess/bash = ask`、`reviewRouting` 指向 Officer、`whenOfficerUnavailable: hold`
- 本轮目标：上一轮报告里"未覆盖"的分支 —— 空初始任务、表单默认值、hold 上的人类 **deny**、reload/host 重启后的**裁决后**状态、以及"本轮改动"归属。

## 0. 结论一句话

受治团队的 allow/deny/hold 三条裁决车道在 rc.5 上都能跑通且耐久；本轮新发现的是**建完即失联的默认路径**（初始任务留空 → 停在空首页，团队不可达，已作为 #859 的新触发点补进评论）和**改动归属错误**（团队回复下挂着外部进程写的 evidence 文件，新开 #865），以及 hold 通知在裁决后仍以旧文案挂在对话里（#861 补评论）。

## A. 首启 / GUI

- 首次打开先弹 `预览版说明` 模态（`vom/A1-first-boot.txt`、`screens/A1-first-boot.png`），点 `继续` 后进入 `探索未至之境` 首页（`vom/A2-home-after-continue.txt`、`screens/A2-home-after-continue.png`）。
- 首屏**没有** `团队` 区域（与 #835/#859 一致）；此时 durable 已有自动创建的 `team-root`（`team_sessions 1` / `member_instances 2` / `operations 1`）。
- `logs/host-boot.log`：`dsh web: http://127.0.0.1:3185/?token=<redacted>`、`[dsh-agent-team] remote mount: MOUNTED channel=/team-remote`。

## B. 新建团队（蓝图 + 初始任务）

- 弹窗（`vom/B1-dialog.txt`、`screens/B1-dialog.png`）：`团队蓝图` 初始为空（`选择蓝图…`），`运行时预设`**默认 `standard`**，选项里同时有 `ptc / minimal / cordis / a5sf-governed-member / team-standard / team-cordis`；`初始任务（可选）`。
- 选 `trial-team (rev 4)` 后出现 `修订 4`，选 `a5sf-governed-member` 后 `兼容性 ✓ 就绪`（`vom/B2-bp-preset.txt`、`screens/B2-bp-preset.png`）。
- 填初始任务 `先用一句话报告当前团队成员数，然后停在那里等我下一步指令。`（`vom/B3-filled.txt`），点 `创建并发送`：6 秒后已进入对话（`vom/B4-creating-6s.txt`、`screens/B4-creating-6s.png`），会话标题取的是 `报告当前团队成员数`（初始任务的前半句）。
- 对话首条用户消息仍是内部信封（`vom/C1-initial-answer.txt`）：
  `[team-root-work requestToken=team-work-114a5d66-a7d9-4c4f-a451-504b8ad33931] 先用一句话报告当前团队成员数，…`
  （#851，rc.5 再次复现；本轮不重复评论）
- Leader 回答（2 秒）：`当前团队共 2 个成员实例：Leader（inst-leader）与 Officer（inst-10ckuw315k7g，生命周期 CREATED）；blueprint 中的 worker 尚未创建。` —— 与 durable 一致（worker 在 delegate 时才创建）。

## C. Leader → team_delegate → 审批 → 结果

**C1 allow 车道（Officer 在位）**
- 用户消息："请用 team_delegate 让一个 worker 在 trial 工作区执行 echo hello-trial，然后把成员回报的原始 stdout 贴给我。"
- 团队事件（`vom/C3c-team-tab.txt`）：`07:04:42 成员创建 Worker` → `07:04:42 工作准入` → `07:04:43 控制请求 admission-ask` → `07:04:43 team-review-wake-routed / delivered` → `07:04:45 控制裁决 Worker allow · Benign read-only echo inside the worker's own trial workspace; confined-subprocess bash …` → `07:04:47 消息 … raw stdout: hello-trial` → `07:04:48 活动结束` / `生命周期 … SETTLED`（`screens/C3c-team-tab.png`、`screens/C3-team-tab.png`）。
- 也就是说审批、路由唤醒、裁决 rationale、成员回报全部用户可见（#852 在 rc.5 不成立，上一轮已评论）。

**C2 hold + 人类 deny（本轮新覆盖）**
- 团队页归档 Officer（`已归档 暂无活动`，`vom/G1-officer-archived.txt`、`screens/G1-officer-archived.png`）。
- 再派 `echo hold-deny`：`07:07:23 工作准入` → `控制请求 admission-ask 等待裁决`；对话里出现 `team-review-hold … this is a NOTICE, not an approval request … nothing may be approved or denied from this notice`（`hold: officer-availability-unconfirmed` / `reason: the admitted Officer row is missing`），同屏 `治理介入` 给出 `允许/拒绝`，概览 `团队 1 运行中 · 1 待裁决`（`vom/G3-hold-team-tab.txt`、`screens/G3-hold-team-tab.png`）。
- 点 `拒绝`：`07:08:07 控制裁决 Worker deny 拒绝`；durable ledger `control-decision-recorded`、`decider.kind=human`、`decision=deny`、`requestId=ctrl-08ybyi402nww6v1r8q39i18m`。
- Worker 的回报（`vom/G5-hold-deny-events.txt` 第 153 行）：`Command echo hold-deny was refused before execution: ADMISSION_APPROVAL_DENIED, requestId ctrl-…, decision=deny. No stdout, no exit code produced.`；`进度 … 受阻`；`生命周期 … settled`。
- Leader 的最终回答（`vom/C4-delegate-final.txt`）：引用了 `team_list_pending_control` 的 `recentDecisions`（deny 由 human 在 23:08:07 裁决），并说"这只是一条信息性通知，不构成可执行授权"。**注意 Leader 读到的仍是那条旧 hold 文案**，与用户刚点过的 deny 冲突（#861 补评论）。
- 结论：hold 上的人类 allow/deny 两个方向都真实生效；通知文案两条都说"不可裁决"，且裁决后不更新状态（#861 的核心矛盾，本轮再确认并扩展）。

## D. 持久化

- **D1 页面 reload**（`vom/D1-after-reload.txt`、`screens/D1-after-reload.png`）：回到同一会话（`报告当前团队成员数`），`团队` 标签页保留 `leader · 1 活跃`、`Officer · 已归档`、`Worker · 0 活跃`、`治理介入 = 当前没有介入项。`（`vom/D1b-team-after-reload.txt`、`screens/D1b-team-after-reload.png`），控制裁决 deny 与"受阻"进度都在。
- **D2 host 重启**（kill + 同一 DSH_HOME/端口重启，`logs/host-restart.log`，新 token）：打开后直接恢复到同一会话的 `团队` 标签页；`07:08:07 控制裁决 Worker deny`、`07:08:10 消息 … blocked`、`07:08:10 进度 … 受阻`、Officer `已归档` 全部保留（`vom/D2-after-restart.txt`、`screens/D2-after-restart.png`）。
- 结论：**裁决结果、成员生命周期、事件时间线都耐久**；不耐久/不一致的是 hold 通知的**状态**（见 #861 与新观察）与"本轮改动"归属（#865）。

## E. 错误面 / 坏输入

- **空初始任务（默认值）**：选蓝图（preset 用默认 `standard`）→ `创建团队`（初始任务留空）→ **创建成功但停在空首页**：页面是 `探索未至之境`，只有 `团队` 徽标，展开概览显示 `Officer 已创建`/`leader 运行中`，composer 仍是普通模式且 `发送消息` 禁用；侧边栏只有 `新会话` 与上一个会话，**刚建的团队没有任何入口**（`vom/E2-standard-created.txt`、`screens/E2-standard-created.png`、`vom/E2c-team-overview.txt`、`screens/E2c-team-overview.png`、`vom/E2d-sidebar.txt`、`screens/E2d-sidebar.png`）。durable 里是第 3 个 team_session（`2026-12-06T23:11:47.891Z`），`team_sessions 3` / `member_instances 7`。
  - 作为 #859 的新触发点写了评论：**不需要刷新**，空初始任务就是默认路径。
- **默认 preset 是 `standard`（非团队预设）且兼容性显示 ✓ 就绪、创建按钮可用**（`vom/E1-standard-preset.txt`、`screens/E1-standard-preset.png`）。用这个默认值建出的团队是否具备 team_* 能力无法验证（建完即不可达，见上一条）——记为观察。
- **拒绝面文案**：hold deny 下 Worker 回传逐字 `ADMISSION_APPROVAL_DENIED … is deny; the call is refused`，没有堆栈、没有 "internal error"，进度标记 `受阻` 且 Leader 复述一致（`vom/G6-hold-deny-conversation.txt`、`screens/G6-hold-deny-conversation.png`）。
- **未执行**：本轮**没有**再构造一次越界写/越界命令（上一轮已覆盖 deny 面）；也没有做超长初始任务、坏蓝图 YAML 这类表单级畸形输入。见 §未覆盖。

## 观察 / 新缺陷

- **#865（新开）**：团队对话里 Leader 回复下方出现「在侧边栏查看本轮改动」，列出的 8 个文件全部是本轮**浏览器自动化进程**写入的 evidence 截图/VOM（`dev/agent-workflow/evidence/r20261207070000-bsk-trial/...`），这些文件既不在团队工作区 `trial-workspace` 内，也不是任何成员工具调用写的（Worker 只 echo）。上一轮那个"幻影改动卡"（文件 mtime 未变）怀疑同源，本轮为稳定复现版本。证据 `vom/C4-delegate-final.txt` 第 53–58、111–121 行。
- **#861（补评论）**：hold 上人类 deny 真实生效；且裁决后 hold 通知仍原样留在对话里（reload/重启后都在），文案继续写"不可裁决 / 只有路由能解除"，Leader 据此判断"没有可裁决的 leg"，与既成裁决冲突。
- 会话标题取初始任务首句（`报告当前团队成员数`），而蓝图/团队名不可见——多团队并存时用户难以区分（#859/#835 族，记录不新开）。

## 本轮最影响体验的三件事

1. **默认路径建完即失联**：新建团队时「初始任务」留空（默认），创建成功后停在空首页，团队只在概览里显示 `leader 运行中`，侧边栏无条目、无对话入口，也没有任何补救提示（#859 本轮新触发点）。
2. **hold 的裁决语义自相矛盾且裁决后不收敛**：同一屏"不可允许/不可拒绝"的通知 + 真能生效的 `允许/拒绝`；点完之后通知还在，Leader 仍然照着旧文案告诉用户"这只是信息性通知"（#861）。
3. **「本轮改动」把外部进程写的文件算成 Leader 的改动**：用户会以为团队成员改了自己的 evidence/源码（#865）。

## 偏离与披露

1. **测量宿主 rc.5 而非 TRIAL-GUIDE 默认的 rc.2**：rc.2 受治 boot 失败（#857），无法承载受治流程。所有结论均标注 rc.5；未在 rc.2 上复验。
2. **安装源为 pristine tag 全量解包**（`.artifacts/r20261207070000/pristine`，`trial-team.v5.yaml` sha256 前缀 `76bd746b…` = tag blob），不使用 worktree 中另一位写者未提交的 `docs/trial/*`。
3. **GitHub 可达**（`git ls-remote` 与 `gh issue create` 均成功），未使用本地 bare mirror。
4. **无产品源码改动**；`~/.dsh`、`~/.bsk`、稳定实例 `:3080` 未触碰；API key 仅从仓库根 `.env` 读入环境，未回显、未进 argv、未落盘（证据日志已 `token=<redacted>` 处理）。
5. 浏览器 daemon 在每次 bash 调用末尾被回收、扩展约 3s 重连，因此所有浏览器动作都在单次 bash 调用内完成（daemon start → open → sync → act → sync）。

## 未覆盖（下一轮建议）

- 越界写/越界命令在 Officer 在位与 hold 两种路由下的 deny 文案对照（本轮只走了 hold deny）。
- 表单级畸形输入：超长初始任务、坏 YAML 蓝图、未选蓝图时点击创建（#833 已知）的当前表现。
- `team_collect` 在成员任务**失败/超时**（非拒绝）时的呈现（本轮只覆盖成功与 blocked）。
- 用默认 `standard` preset 建出的团队是否真的没有 team_* 能力（需要先解决"建完不可达"才能验证）。
- 多团队并存时的切换/区分（本轮 durable 已有 3 个 team_session，UI 只暴露 1 个可进入的）。

## 清理（teardown）

见 `teardown.json`：host 进程终止、3185–3199 无监听、bsk 无活跃 session、无 daemon、`~/.dsh`/`~/.bsk`/`:3080` 未触碰；所有产物仅在本轮临时 home 与 evidence 目录。
