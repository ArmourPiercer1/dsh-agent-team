# [trial.48][rc.5] host 重启后 Leader 的待回答问题卡片直接消失：对话显示「任务已停止」，团队页仍是「leader · 1 活跃 / 运行中」，用户再也无法回答

## 环境
- host: `tests/deepseek-harness-next` = DSH **0.2.2-rc.5** (`9c2670d3bc`)
- plugin: `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48` (peel `3f7fa25eb`)
- 蓝图 `trial-team` rev 4 + preset `a5sf-governed-member`，DSH_HOME `tests/homes/r20261207050000-bsk/w1`

## 复现步骤（真实浏览器）
1. 建团队后，把唯一 Officer 归档（团队页 → Officer → 归档 → 确认），使后续 member 审批落入 hold。
2. 让 Leader 再派一个 `bash` 任务。Leader 在本轮结束前**主动向用户提问**，界面上出现一张问题卡片：
   `Officer 实例已 ARCHIVED，导致后续 member 审批只能落入 hold。是否要我用 officer 模板新建一个 Officer 实例来恢复独立审查通道？`
   选项：`新建 Officer 实例` / `保持现状，不动成员` / `先不动，我稍后处理`，带 `输入你的答案` 文本框、`跳过`、`提交`。这是本轮少见的「系统自己提出补救」的好行为。
3. **先只做页面 reload**：卡片仍在（`vom/D1-after-reload.txt` 第 151–158 行），可回答。
4. 改为**重启 host**（同一 DSH_HOME、同一端口 3185，`node apps/cli/lib/bin.js web`），刷新页面。

## 实际看到什么
- 对话页底部换成一条系统提示：`任务已停止` / `DSH 进程在本轮完成前退出（例如被强制结束、崩溃或关闭超时），重新启动后本轮已中止。未完成的工具调用结果未知。`
- 那张问题卡片**完全消失**：`对话` 里只剩 `向用户提出了问题` 的步骤按钮（`@e167`），没有选项、没有输入框、没有 `提交`；composer 虽然可用，但用户已经不知道原问题是什么、也无法在原上下文里作答（`vom/D3-after-restart-conversation.txt` 末尾）。
- 同时 `团队` 标签页的成员组仍显示 `leader · 1 活跃`、`运行中 暂无动作`（disabled），概览按钮只写 `团队`，不带「运行中」（`vom/D2-after-restart-home.txt`、`screens/D2-after-restart-home.png`）。
- 侧边栏里会话本身还在（`确认收到初始任务并报告成员数 5分钟`），团队事件、控制裁决、归档状态都还在——也就是**耐久数据没丢，丢的是「等人回答」这个交互状态**。

## 期望
- 重启后要么恢复待回答问题（重新渲染同一张卡片、可作答，答案进入原轮次），要么在对话里留下一条明确的「有一个未回答的问题：<问题文本>」并可继续作答；
- 至少 `团队` 页面不该在 turn 已被宿主中止后继续显示 `leader · 1 活跃 / 运行中`。

## 证据
- `vom/D1-after-reload.txt`：reload 后卡片仍在（对照）
- `vom/D2-after-restart-home.txt` / `screens/D2-after-restart-home.png`：重启后团队页 `leader · 1 活跃`、`运行中 暂无动作`、`Officer · 已归档`、事件历史完整
- `vom/D3-after-restart-conversation.txt` / `screens/D3-after-restart-conversation.png`：`任务已停止 … 重新启动后本轮已中止`，`向用户提出了问题` 但无任何可作答控件
- `vom/D4-sidebar-after-restart.txt` / `screens/D4-sidebar-after-restart.png`：会话仍在侧边栏
- `logs/host-restart.log`：重启同一 home，`UTE2-WRITER-LOCK reclaimed previousPid=3`

## 影响
- 团队模式下 Leader 用「提问」推进治理补救（本题是恢复 Officer 通道）时，一次 host 重启就把问题吞掉，用户只能重开话题；团队会继续处在「Officer 已归档 + 后续审批 hold」的状态。
- 「任务已停止」措辞让用户以为只是本轮失败，不会意识到有一个待回答的问题已经被丢弃。

## 范围备注
- 提问卡片本身是宿主 `ask_user_question` 面（可能不是 team 插件实现），但用户可见损失发生在团队会话里，且团队页的 `leader · 1 活跃` 由 team 视图给出。
- 测量宿主为 rc.5（rc.2 受治 boot 不可用，见 #857）。
