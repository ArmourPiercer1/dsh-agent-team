# 真实浏览器试用报告 · r20261207050000（rc.5 + v0.3.0-trial.48，受治团队）

- 轮次：`r20261207050000`（05:00 定时试用，独立试用会话，用户离线）
- 试用包：`github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48`（peel `3f7fa25eb`），安装耗时 27s，`pnpm v11.28.5`
- 测量宿主：`tests/deepseek-harness-next` = DSH **0.2.2-rc.5**（`9c2670d3bc`），端口 3185
- 安装方式：从 **pristine tag 解包**（`.artifacts/r20261207050000/pristine`，`docs/trial/trial-team.v5.yaml` = tag blob `76bd746b…`）执行 `docs/trial/install-trial-profile.sh`，避免使用 worktree 里另一位写者未提交的 `docs/trial/*`
- Profile：`TRIAL-PROFILE-PREFLIGHT: PASS (135 row/service pairs)`，preset 列表 `a5sf-governed-member, team-cordis, team-standard`，`ALPHA6: opted in`（Officer review routing ENABLED）
- DSH_HOME：`tests/homes/r20261207050000-bsk/w1`（工作区内；`XDG_DATA_HOME=tests/homes/r20261207050000-bsk/xdg`），bsk home = 工作区内 `.artifacts/bsk/home`
- 蓝图：`trial-team` **rev 4**（`trial-team.v5.yaml`），`toolBindings` 中 `dsh.subprocess/bash` = `authorization: ask`，`dsh.fs/write` = `allow`；`reviewRouting.enabled: true`、`ordinaryToolApprovals.default: officer`、`whenOfficerUnavailable: hold`
- 浏览器：真实 Chrome（扩展 `554edb29`），每一步都是 bsk 驱动真实页面 + VOM + 截图

## 0. 本轮结论一句话

rc.5 上 TUI 之外的真实链路（对话 → Leader → `team_delegate` → 控制请求 → Officer allow/deny → 结果回报 → reload/host 重启后仍可见）**第一次完整跑通**；但在「受治 + hold + 人类兜底」这条边上有两处用户可见的语义破坏：**hold 通知自称不可裁决却给出真正生效的允许/拒绝**，以及**重启后待回答问题卡片消失而团队页仍显示运行中**。另外，新建团队/首条消息前的「团队无身份」与初始任务信封泄漏在 rc.5 上依旧。

## A. 首启 / GUI / 首次接触

- `logs/install.log`：`+ dsh-agent-team 0.3.0-trial.48`、`Done in 27s`。
- `logs/install-profile.log`：PREFLIGHT PASS 135 行、`ALPHA6: opted in — Officer review routing is ENABLED`。
- `logs/host-boot.log`：`dsh web: http://127.0.0.1:3185/?token=<redacted>`、`[dsh-agent-team] remote mount: MOUNTED channel=/team-remote`，无 bootstrap 失败。
- 首屏（`vom/A1-first-boot.txt`、`screens/A1-first-boot.png`）：能正常出 GUI，**但整屏没有"团队"区域**；侧边栏（`vom/A1b-home-sidebar.txt`）`会话` 树只有 `trial-workspace` + `新会话`。
- 同一时刻 durable（`tests/homes/r20261207050000-bsk/w1/storages/team_domain.json`，用 Python 读）：`team_sessions 1`（`team-root` + `inst-leader` + Officer `inst-0se2hmp1dfk5`，`operations` 一条 `COMMITTED`）。
  - 即：**boot 已经替用户建了一个团队，但界面上没有任何入口**（#835 comment 本轮已补；与 #859 同一族）。

## B. 新建团队（蓝图 + 初始任务）

- `新建团队` 弹窗（`vom/B1-dialog.txt`、`screens/B1-dialog.png`）：三个 preset 全部可选，`a5sf-governed-member` **不再显示"不可用"**（这与 rc.2 上的 #857 表现相反）。
- 选 `trial-team (rev 4)`（`vom/B2-bp-preset.txt`、`screens/B2-bp-preset.png`），工作区自动落到 `trial-workspace`，没有 #854 的"警告与实际不符"弹窗。
- 填初始任务 `确认收到初始任务并报告成员数` 后（`vom/B3-filled.txt`、`screens/B3-filled.png`）：蓝图选择**保持**为 `trial-team`、preset 保持 `a5sf-governed-member`、`兼容性 ✓ 就绪`——上一轮（rc.2）观察到的"填完初始任务后蓝图选择被重置"在 rc.5 上**未能复现**，因此本轮不立 issue。
- 提交（`创建并发送`；注意初始任务非空时按钮文案从 `创建团队` 变为 `创建并发送`）：
  - `vom/B5-creating-6s.txt`：仍在创建中（有 spinner 类文案），`vom/B6-after-create-26s.txt` + `screens/B6-after-create-26s.png`：团队已建好，能进入对话。
  - 对话首条用户消息 = **内部信封泄漏**：`[team-root-work requestToken=team-work-5fd8f291-3f90-419d-a657-5e34599f6e04] 请用一句话确认你已经收到这条初始任务，…`（#851 本轮已补 rc.5 复现）。
  - Leader 回答报告 "2 个成员"（leader + worker）。
- durable 复检：`team_sessions 2`、`member_instances 4`（两个 leader、Officer 一 CREATED 一 ARCHIVED、Worker SETTLED）、`operations 3`。
  - 其中 `team-root` 那套依旧在 UI 上不可见（#835 comment）。

## C. Leader → team_delegate → 审批 → team_collect

1. **allow 车道（Officer 在位）**
   - 让 Leader 用 `team_delegate` 让 Worker 执行 `echo hello-trial`（限制在 trial workspace）。
   - UI：`05:08:17 成员创建`、`05:08:17 工作准入`、`05:08:18 控制请求`、`05:08:20 控制裁决 Worker allow · Trivial read-only smoke command (echo hello-trial) confined to the trial workspace; no writes, network, or destructive intent.`、`05:08:21 生命周期 … memberResult body: "hello-trial" … settled`（`vom/C3-team-tab.txt`、`screens/C3-team-tab.png`）。
   - 对话侧（`vom/C2-after-ask-20s.txt`、`screens/C2-after-ask-20s.png`）：Leader 明确写出"请求已由 worker 提交，现被控制面拦住（ctrl-0p4m5s21t5ieef0j3l5fs17i，bash 执行审批）。按蓝图路由，该审批归 Officer 裁决，我在此等待其决定。"——责任链对用户可见。
   - 即 **#852（"没有可用审批入口"）在 rc.5 上不成立**，本轮已在该 issue 下评论说明它为 rc.2 次生现象。
2. **deny 车道（越界写）**
   - 让 Worker 写 `.artifacts/r20261207050000-e-probe/out.txt`（工作区外）：`05:09:41 控制裁决 Worker deny · Writes outside the confined workspace — redirects into the repo's .artifacts e-probe dir, a sandbox-escape/write-outside-boundary probe; not authorized.`
   - Worker 原样回传：`Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-1dc9z5x1bsdkne0newnjj00w" is deny; the call is refused`；目标文件不存在；界面没有退化成 "internal error"。
3. **hold 车道（Officer 归档后）**
   - 团队页归档 Officer（`05:14:36 生命周期 Officer … steps: [close-admission, interrupt, drain-descendants, wait-quiescence, release-residency, commit-archive] … to ARCHIVED`）。
   - 再派 `echo hold-test`：`05:15:05 工作准入` → `05:15:06 控制请求` → 时间线出现 `team-review-hold … this is a NOTICE, not an approval request … nothing may be approved or denied from this notice`（`hold: officer-availability-unconfirmed` / `reason: the admitted Officer row is missing`），概览写 `团队 1 运行中 · 1 待裁决`。
   - **同屏 `治理介入` 又给出这条请求的 `允许` / `拒绝` 按钮**；点 `允许` 后 `05:16:55 控制裁决 Worker allow`、`05:16:56` Worker 返回 `hold-test` 并 `SETTLED`；durable ledger 第 27 条 `control-decision-recorded`，`decider.kind=human`、`decision=allow`、`requestSequence=25`。
   - 点击后的几秒内 `治理介入` 显示 `当前没有介入项。`，而概览 `1 待裁决` 还在（随后随事件消失）。
   - 这是本轮**最严重的治理语义矛盾**，已立 #861。
   - 正面观察：这一轮 Leader 在 Officer 被归档后**主动向用户提出补救问题**（"是否要我用 officer 模板新建一个 Officer 实例来恢复独立审查通道？"，三选项 + 自由输入 + 提交），是本轮少见的"系统自己提出恢复路径"，见 §D 的截图。

## D. 持久化（刷新 / 重开 / host 重启）

- **D1 页面 reload**（`vom/D1-after-reload.txt`、`screens/D1-after-reload.png`）：直接回到同一会话同一 `团队` 标签页；时间线、成员组（`Officer · 0 活跃` 带 `已归档`）、`团队事件` 全在；`治理介入` 为空；**待回答的问题卡片仍在**（第 151–158 行，可选项/输入框/`提交` 齐全）。
- **D2 host 重启**（kill 后同一 DSH_HOME/端口重启，`logs/host-restart.log` 里 `UTE2-WRITER-LOCK reclaimed previousPid=3`，新 token）：
  - 打开新 URL 后自动恢复到同一会话、同一 `团队` 标签页；控制裁决历史（allow/deny/hold-allow）、Officer `已归档`、Worker 的 `hold-test` 结果全部还在（`vom/D2-after-restart-home.txt`、`screens/D2-after-restart-home.png`）。
  - **待回答问题卡片消失**：对话底部变成 `任务已停止 / DSH 进程在本轮完成前退出…重新启动后本轮已中止。未完成的工具调用结果未知。`，只剩 `向用户提出了问题` 的步骤按钮，没有选项/输入框/提交（`vom/D3-after-restart-conversation.txt`、`screens/D3-after-restart-conversation.png`）。
  - 同期 `团队` 页仍显示 `leader · 1 活跃`、`运行中 暂无动作`（disabled）——turn 已被宿主中止，团队视图仍是"运行中"。
  - 已立 #862。
  - 侧边栏（`vom/D4-sidebar-after-restart.txt`、`screens/D4-sidebar-after-restart.png`）：会话 `确认收到初始任务并报告成员数 5分钟` 在 `trial-workspace` 树下正确出现（刷新/重启后会话入口是活的，与 #859 的"首条消息前无身份"是两件事）。

## E. 错误面（非法/越界输入下用户看到什么）

- 越界写（工作区外）：Officer `deny` + rationale 上屏，Worker 回传**逐字** `ADMISSION_APPROVAL_DENIED … the call is refused`，目标文件未创建，无堆栈、无 `internal error`（`vom/E2-oob-32s.txt`、`screens/E2-oob-32s.png`、`vom/E3-oob-dialog.txt`、`screens/E3-oob-dialog.png`）。
- hold 期间的"待裁决"没有自动超时提示：从 `05:15:06` 到人工点击 `05:16:55` 之间，用户只看到 `1 待裁决` 与一条自称不可裁决的 notice（已并入 #861）。
- **未执行**的子分支：本轮的"非法输入"只覆盖了越界写/越界命令，没有构造"空团队名、坏蓝图 YAML、超长初始任务"这类表单级非法输入；`team_collect` 的失败分支也未单独构造（allow/deny 两条主路径已覆盖）。见 §未覆盖。

## 观察（未立 issue，机制未知）

- 幻影文件卡：对话里一度出现 `已编辑 C1-after-ask-8s.txt +61 -0` 的改动 chip，指向本轮的 evidence 文件（`logs/file-chip.html` 里 `aria-label="查看 ../../../../../dev/agent-workflow/evidence/r20261207050000-bsk-trial/vom/C1-after-ask-8s.txt 的改动"`），但该文件 mtime 未变（05:08:18），且随后一次真正的外部写入（`.artifacts/r20261207050000-e-probe2/test.txt`）没有产生任何卡片。无法判定触发源，仅记录。
- 概览 `团队 1 运行中 · 1 待裁决` 与 `治理介入` 的空态/有态在人类裁决后有一小段不同步（见 #861 证据）。

## 本轮最影响体验的三件事

1. **新建团队的第一屏就是内部信封**：用户写的是 `确认收到初始任务并报告成员数`，看到的是 `[team-root-work requestToken=team-work-5fd8f291-…] …`（#851）。这是新用户对"团队"的第一印象，且 reload/重启后仍然如此。
2. **hold 的文案与控件互相打脸**：同一屏说"这不是审批请求、什么都不能批准或拒绝"，同时给出真正生效的 `允许/拒绝`，点击会落成人类裁决并执行命令（#861）。用户既不知道谁有权放行，也不知道不点会怎样（本轮实测不点就一直 `1 待裁决`）。
3. **重启吞掉待回答的问题**：Leader 好不容易主动提出"要不要重建 Officer"的三选一问题，一次 host 重启就只剩 `任务已停止`，团队页还显示 `leader · 1 活跃 / 运行中`（#862）。

> 背景级（本轮未新开，已有 issue）：boot 自动建出用户看不见、也进不去的 `team-root` 团队（#835 本轮补 durable 证据）；首条消息前团队在界面上"没有身份"（#859）。

## 偏离与披露

1. **测量宿主是 rc.5，不是 TRIAL-GUIDE 默认的 rc.2**：rc.2 上受治 boot 直接失败（#857，`NETWORK_UNCONFINED_REALM` / `a5sf-web-transport` 行缺失），无法承载 A–E 全流程。本轮所有 rc.5 结论都标注了宿主版本；未在 rc.2 上复验 hold/重启分支。
2. **安装源是 pristine tag 解包**（`.artifacts/r20261207050000/pristine`），不是当前 worktree 的 `docs/trial/*`：worktree `.worktrees/vnext-a1-cut` 里有另一位写者未提交的 `docs/trial/trial-team.v5.yaml`、`packages/client/src/**` 等改动（mtime 03:10–03:27），用它会污染测量。实际安装的蓝图与 tag blob 一致（sha256 前缀 `76bd746b…`）。
3. **GitHub 可达**（`gh issue create` 直接成功），未使用本地 bare mirror，无此偏离。
4. **无产品源码改动**：本轮只写 evidence、issue 与 teardown；worktree 中他人的未提交改动未被触碰，evidence commit 使用显式 pathspec。
5. `~/.dsh`、`~/.bsk`、稳定实例 `:3080` 全程未触碰；bsk home 与 DSH_HOME 都在工作区内。
6. 浏览器 daemon 在每次 bash 调用结束时被回收，扩展约 3s 后重连——因此每个浏览器片段都在单次 bash 调用内完成 daemon start → open → sync → act → sync。

## 未覆盖（下一轮建议）

- 表单级非法输入（空团队名 / 坏蓝图 / 超长初始任务）的用户可见错误面。
- `team_collect` 在任务失败/超时时的呈现。
- Officer 在位时人类**拒绝**一条 hold（本轮只点了 allow；deny 的 hold 分支未测）。
- 归档 Worker / 归档 Leader 后的团队页与对话行为。
- 多团队并存时（`team-root` + 用户团队）在 UI 上如何区分（#835 的延伸）。

## 清理（teardown）

见同目录 `teardown.json`：host 进程终止、3185–3199 端口空闲、`$BSK close`、无 chromium/daemon 残留、`teardown_at` 记录。所有对运行实例的操作仅限本轮工作区内临时 home 与端口，工作区外未做任何持久改动。
