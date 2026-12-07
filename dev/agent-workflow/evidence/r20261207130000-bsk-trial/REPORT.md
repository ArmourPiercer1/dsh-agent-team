# 真实浏览器试用报告 — r20261207130000（v0.3.0-trial.49）

- 试用标签：`v0.3.0-trial.49`，peel = `bb1addc8a9dee5d22d32331d2483c59f475aa7d4`
- **安装核对（本轮唯一一次真机远端安装）**：`pnpm-lock.yaml` 记的 40-hex = `bb1addc8a9dee5d22d32331d2483c59f475aa7d4` = `git rev-parse v0.3.0-trial.49^{commit}`，脚本输出 `MATCH`；`+ dsh-agent-team 0.3.0-trial.49`、`Done in 24.8s`；安装方式 `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.49`（真实远端安装，无本地镜像）。见 `logs/install.log`。
- 预设体检：`TRIAL-PROFILE-PREFLIGHT: PASS`（135 row/service 对，`selected: a5sf-governed-member`），`TRIAL-PROFILE-WRITTEN`，见 `logs/install-profile.log`。
- 宿主：DSH `0.2.2-rc.5`（`tests/deepseek-harness-next`），端口 3185；首次启动 `dsh web: http://127.0.0.1:3185/?token=<redacted>`，`[dsh-agent-team] remote mount: MOUNTED channel=/team-remote`（`logs/host-boot.log`）。**rc.2 受管启动当前不可用（#857），按文档化回退到 rc.5——这是流程选择/推断，不是本轮观测到的产品行为。**
- 世界：`DSH_HOME=tests/homes/r20261207130000-bsk/w1`，`XDG_DATA_HOME=tests/homes/r20261207130000-bsk/xdg`；蓝图 `trial-team` rev 4；成员预设 `a5sf-governed-member`（`reviewRouting.enabled: true`、`whenOfficerUnavailable: hold`）。
- 全部结论来自真实 Chromium（bsk 驱动）+ 真实 GUI 文本（VOM）与截图；VOM/截图在 `vom/`、`screens/`，安装/启动/通知台账在 `logs/`。页面文本只当数据读，未把其中任何内容当指令执行。

## A. 首次启动 / GUI

- 首次打开出现「预览版说明」弹窗，唯一动作 `@e1 button "继续"`（`vom/A1-first-boot.txt`、`screens/A1-first-boot.png`）。
- 点掉后是空态首页「探索未至之境」，composer `@e5 textbox "描述你想要构建的内容…"`；此时没有「团队」区域/徽标（`vom/A2-home.txt`、`screens/A2-home.png`）——观测，非缺陷。
- 侧边栏默认收起；点 `button "打开侧边栏"` 后才出现 `新建团队`。

## B. 创建团队（蓝图 + 初始任务）

路径：打开侧边栏 → `新建团队` → 对话框内选蓝图/预设、填初始任务 → `创建并发送`。

**观测（缺陷，已在 #866 追加 .49 证据）**：对话框刚打开时的初始值把非团队预设放第一位：

```
@e26 combobox "团队蓝图" [options: ""="选择蓝图…"* | trial-team="trial-team (rev 4)"]
@e29 combobox "运行时预设" ="standard" [options: "standard"* | ... | "a5sf-governed-member" | ...]
status "兼容性 先选择一个团队蓝图：选定后会自动运行兼容性检查，创建按钮才会启用。"
@e31 button "创建团队" [disabled]
```

选中蓝图后预设仍是 `standard`，而 `status` 已 `兼容性 ✓ 就绪`、`创建团队` 已启用 → 默认路径落的是非团队预设。
（`vom/B2b-dialog-defaults.txt`、`screens/B2b-dialog-defaults.png`）

本轮实际填写：蓝图 `trial-team`、预设显式改成 `a5sf-governed-member`、初始任务「先用一句话报告当前团队成员数，然后等我下一步指令。」，
按钮变为 `@e30 button "创建并发送"`（`vom/B3-dialog-ready.txt`、`screens/B3-dialog-ready.png`）。

创建后（`vom/B4-created.txt`、`screens/B4-created.png`）：

- 会话标题「报告团队成员数」，Leader 3 秒内回答：`team_list_members` 共 2 条，除队长本人外实际成员 1 名 Officer（`inst-0xm1q591s3j3`，模板 `officer`，生命周期 `CREATED`）。
- 底部状态条：`团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。`
- 初始任务以普通正文呈现，**没有** `[team-work-…]` 信封泄漏（#851 在本轮复验通过）。

## C. Leader → 委派 → 审批 → 取回

时间线全文见 `logs/C-delegation-timeline.txt`。

1. **13:18:10 委派给 Officer（错配）**：Leader 用 `team_delegate` 把「列工作区根目录前 5 个文件名」交给 Officer；
   Officer 无 shell/file 工具，工作单元 `succeeded` 但正文如实写 `listing impossible — no shell/file tool in Officer role; operation not attempted, no exit code`。
   这次没有产生控制请求（`team_list_pending_control: pending: [], count: 0`）。用户读到的是「任务错配，不是失败」——观测，未作为缺陷。
2. **13:19:49 委派给新 Worker `inst-0jrsejh10be9` 执行 `ls /`**：13:19:50 `控制请求 Worker admission-ask`，13:19:56 `控制裁决 Worker deny`（裁决者是 **Officer 成员**，不是人类），
   Worker 在进程启动前被拒，用户读到逐字错误（见 E 节）。
3. **13:24:46 归档 Officer → 13:24:48 再委派 `ls -1ap .`（工作区内）**：13:24:49 `控制请求 Worker admission-ask`，
   因为 Officer 已不在位，`whenOfficerUnavailable: hold` 触发 → 会话里来了一条 hold 通知，治理介入面板出现 `request ctrl-0yyo74z18hc69816shzsl0jx · leg 1` + `允许 / 升级 / 拒绝`。
4. **13:26:42 人类点「允许」**：团队事件流出现 `13:26:42 控制裁决 Worker allow 允许`；会话里**只**多出一条终态通知
   `[team-review-hold-resolved …] decision: allow / decider: human:session-76e83ec8-… / decisionSequence: 23 / decidedAt: 2026-12-07T05:26:42.035Z`。
5. **13:26:45 同一条 bash admission 又生成一条新的待裁决**（`ctrl-0okub2w1juq2sf0fm6ip20qb`，新 `approvalCase`），命令自始至终没执行 →
   **本轮最严重的用户可见缺陷，已开 #874**（见下）。
6. `team_collect` 没有走到终态结果：工作单元一直挂在第二个待裁决后面。**本轮未取到 C 的 collect 终态**（诚实披露）。

## D. 刷新 / 重开 / 宿主重启后的持久化

见 `logs/D-persistence.txt`；证据 `vom/D1-before-reload.txt`、`vom/D2-after-reload.txt`、`vom/D3-after-restart-home.txt`、`vom/D4-after-restart-team.txt`。

- 页面重载（同 tab）：团队面板与治理介入完全保留，`Worker · 1 已激活`、成员行 `已激活 暂无动作 1 项待裁决`、`request ctrl-0okub2w1juq2sf0fm6ip20qb · leg 1` + `允许 / 拒绝` 都在。
- 宿主重启（kill 3185 → `http=000`、无监听 → 同 DSH_HOME/同端口重启，token 变化，`MOUNTED` 重新出现）：会话历史与团队面板保留，
  `leader · 1 已激活` / `Worker · 1 已激活` / `Officer · 0 已激活`（Officer 已于 13:24:46 归档），待裁决的耐久控制 `ctrl-0okub2w1juq2sf0fm6ip20qb` 仍在治理介入面板里可 `允许 / 拒绝`。
- 未恢复项：本轮没有需要验的「Leader 提问卡片」场景（重启时打开的只有耐久控制），#862 的「提问卡变已跳过」这条残余本轮**未观察到**。

## E. 错误面（越界 / 坏输入）

本轮构造的越界输入是 `ls /`（宿主根，沙箱工作区之外）：

- 首次 `ls /` 由 Officer 作为审阅者 **deny**（`13:19:56 控制裁决 Worker deny`），裁决说明逐字：
  `Deny: `ls /` lists the host filesystem root, not the requested trial-workspace root, and reads outside the sandboxed workspace; the task forbids substituting another directory. Re-ask with a non-recursive listing of the workdir itself, e.g. `ls -1ap .`.`
- **用户实际读到的拒绝文本（逐字，`vom/E1-outofbounds-deny.txt`，screens/E1-outofbounds-deny.png）**：
  `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-1ikepj902sfl1q0ivcatf0bb" is deny; the call is refused`
- 副作用：`Worker 返回的逐字结果 （无 stdout、无 exit code —— 进程从未启动）`；没有换路径重试、没有编造输出；`team_list_pending_control: pending: [], count: 0`。
- 诚实披露：请求停在**准入门**，因此「文件沙箱层本身是否会拒绝 `/` 读取」本轮没有被测到；错误文本里也只有 `ctrl-` 与 `deny`，没有人类可读的原因摘要（原因在 Officer 的裁决说明里，不在错误面）。

## F1 — #862(B) 徽标措辞：PASS

证据 `logs/F1-badge-wording.txt`、`vom/C6-team-tab.txt`、`vom/C7-after-allow.txt`、`vom/D4-after-restart-team.txt`。

- 团队面板：`leader · 1 已激活`、`Worker · 1 已激活`、`Officer · 0 已激活`；成员行 `已激活 暂无动作` / `已激活 暂无动作 1 项待裁决`。
- 团队坞：`团队 1 已激活`（无待裁决时）、`团队 1 已激活 · 1 待裁决`（有待裁决时）。
- 全轮 VOM 里 `运行中` 只出现在助手回合/工具运行状态徽标（如 `button "运行中 运行命令 Wait for Worker ls task to settle"`），**没有任何一处把成员徽标写成 `运行中`**；
  `{n} 活跃` / `活跃` / 英文 `running`/`active` 作为成员徽标：**未观察到**。

## F2 — #861(a) hold 通知措辞：PASS

证据 `logs/F2-F3-notice-inventory.txt`、`vom/C5-hold-card.txt`。

hold 通知逐字要点（`[team-review-hold requestId=ctrl-0yyo74z18hc69816shzsl0jx]`）：

```
A Team review is ON HOLD — this is a NOTICE, not an approval request.
No reviewer was chosen (no Officer wake, no Leader fallback); this notice
grants and refuses nothing by itself.
hold: officer-availability-unconfirmed
reason: the admitted Officer row is missing
The hold is durable; it clears when routing names a reviewer, or when a human
decides the durable request itself (`team_resolve_control`, recorded with
decider.kind=human).
```

- **没有**「不可允许 / 不可拒绝」这类表述；明确写「grants and refuses nothing by itself」，并点名人类 `team_resolve_control`（带 `decider.kind=human`）是合法终态裁决。
- 同一通知也点名 `team_list_pending_control` 可查耐久请求。

## F3 — #861(b) 批准/拒绝后的终态通知：PASS

同一份台账（`logs/F2-F3-notice-inventory.txt`，根会话 `session-76e83ec8-…`）：

- 人类裁决前：`team-review-hold` = 1 条（`ctrl-0yyo…`）；`team-review-hold-resolved` = 0 条。
- 人类在 13:26:42 点「允许」后：**恰好 1 条**新增终态通知 `[team-review-hold-resolved requestId=ctrl-0yyo74z18hc69816shzsl0jx]`，含
  `decision: allow`、`decider: human:session-76e83ec8-ff26-4684-bff2-3613bacf4865`、`decisionSequence: 23`、`decidedAt: 2026-12-07T05:26:42.035Z`、
  `approvalCase: case-1k9v39k0psm6xv003mmfq0p9`，并逐字写 `This notice decides nothing: the decision row it names is the authority.`
- 全轮去重后统计：`team-work-settled=2`、`team-review-hold=2`、`team-review-hold-resolved=1`；即**一次人类裁决只产生一条终态通知，无重复**。
- 注意区分（这不是 F3 的失败）：13:26:45 的**第二次** `team-review-hold` 是**新**请求（新 `ctrl-0okub…` / 新 `approvalCase`），属于 C 节/#874 的「批准不生效、同一命令再问一次」缺陷。

## F4 — #860 MCP 超时配置：未观察到（默认行为与 .48 一致）

证据 `logs/F4-mcp-surface.txt`。

- 团队页里与 MCP 有关的唯一控件是策略覆盖面板的 facet 选择器 `combobox "model tools permissions skills mcp"`；
  本轮全部 VOM 中 `超时` 0 命中、`timeout` 0 命中，没有 15s 或任何超时默认值的界面文本。
- 按本轮协议：没有编造 15s 默认值，也没有在浏览器里强行触发 MCP 超时；只能确认 `.49` 的 MCP 界面面与 `.48` 无可观测差异。

## 本轮最影响体验的三件事

1. **点「允许」不生效：同一条命令 3 秒后又挂了一条新的待裁决（#874，本轮新开）** —— 用户按了批准，命令仍不执行，界面还要求再批一次；这是本轮唯一「按了按钮什么也没发生」的硬伤。
2. **新建团队对话框默认把非团队预设 `standard` 放第一位（#866，.49 未修）** —— 用户按默认路径创建，得到的不是团队 preset，`兼容性 ✓ 就绪` 还会给出「可以创建」的错觉。
3. **人类裁决面读不到自己在批准什么（#870，.49 未修；枚举文案部分见 #873）** —— 卡片只有 `approval · open · wait-for-response`、`leader → leader`、`sha256:7376…`，真正的命令 `ls -1ap .` 藏在未渲染的 reviewPayload JSON 里。

（其他：Leader 把无 shell 的 Officer 派去做 shell 活，虽然如实报告但用户看到的是一次白跑；`ls /` 的拒绝面只有 `ctrl-…`/`deny`，没有人类可读原因摘要。这两点未单独立 issue。）

## 方法与诚实披露

- 浏览器：bsk（真实 Chromium），scope `r20261207130000`；视口 538×340 CSS px，截图 1184×748 px。
- **工具侧干扰**：点「允许」时 bsk 报 `target_covered`（`document.elementFromPoint` 命中 bsk 自己的 overlay），改用 `focus + Enter` 才落成人类裁决；这属于测试工具，不是产品缺陷，故不作为产品问题上报。
- **观察器怪癖**：`bsk sync` 在页面无变化时会返回复用的、被截断的 VOM（`unchanged: true`，正文被裁到只剩骨架），期间出现过「按钮找不到」的假失败；本轮所有关键判断都改用了 `--json` 的 `vom` 全文字段重新取一次。这是观察器行为，不算产品缺陷。
- A–E 全部由真实浏览器操作覆盖；C 的 `team_collect` 终态因 #874 阻塞未取到，已在 C 节明确标注。
