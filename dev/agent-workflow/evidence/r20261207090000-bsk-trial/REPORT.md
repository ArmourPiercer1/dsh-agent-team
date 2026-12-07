# 真实浏览器试用报告 · `v0.3.0-trial.49`（rc.5 宿主，全新 home）

- 轮次戳：`r20261207090000`（2026-12-07 09:00 +0800 起）
- 被测 trial tag：`v0.3.0-trial.49` → peel `bb1addc8a`，parent `f54d7ad27`；上一枚 `.48`（peel `3f7fa25eb`）未安装
- 宿主：`tests/deepseek-harness-next` = DSH `0.2.2-rc.5`（`9c2670d3bc`），端口 3185
  - **为什么不是 rc.2**：文档规定的首选宿主 `tests/deepseek-harness-test-use`（rc.2）对本轮 governed trial 起不来（#857，受治理 boot 断裂），因此按既定 fallback 用 rc.5。**本轮所有结论都以 rc.5 为前提**，rc.2 上未复测。
- DSH_HOME：`tests/homes/r20261207090000-bsk/w1`（工作区内，全新）；XDG：`tests/homes/r20261207090000-bsk/xdg`
- 浏览器：bsk 0.6.0（`BSK_HOME=.artifacts/bsk6`），1 个已连接 Chrome，真实页面操作（非 API 直调）
- 证据目录：`dev/agent-workflow/evidence/r20261207090000-bsk-trial/{vom,screens,logs,issues}`

## 0. 安装核对（本轮唯一一次「真机远端安装」）

- 安装日志 `logs/install.log`：`+ dsh-agent-team 0.3.0-trial.49`，`Done in 25.9s`；profile `web`。
- **远端 commit 核对（关键）**：`pnpm-lock.yaml` 记的 40-hex tarball/commit = `bb1addc8a9dee5d22d32331d2483c59f475aa7d4`
  - 与 `git rev-parse v0.3.0-trial.49^{commit}` 完全一致
  - tarball URL 为 codeload GitHub（`…/tar.gz/bb1addc8a9…`），非本地镜像
- 预检 `logs/install-profile.log`：`PREFLIGHT PASS`（135 项）、`ALPHA6` opted in、`TRIAL-PROFILE-WRITTEN`，bundle 版本行 `0.3.0-trial.49`。
- 首启 `logs/host-boot.log`：`remote mount: MOUNTED channel=/team-remote`，`dsh web` 监听 `127.0.0.1:3185`；`:3080` 稳定实例全程未被触碰。

## 1. 观测（observed）与推断（inferred）分离

下文每一节先用 **观测** 列事实（截图/VOM/日志/持久化文件路径），再单独列 **推断**。

### A. 首启与首页

- 观测：首屏出现「预览版说明」modal → 点「继续」→ 进入 `探索未至之境` 首页；首启首页**无**「团队」区域（与 #835 一致）。
- 观测：首启 durable baseline（`storages/team_domain.json`）：`team_sessions=1, member_instances=2, operations=1`。
- 证据：`vom/A1-first-boot.txt`+`screens/A1-first-boot.png`、`vom/A2-home.txt`+`screens/A2-home.png`。
- 推断：首启没有空团队入口属于既有设计缺口（#835），本轮 `.49` 未变。

### B. 创建团队（blueprint + 初始任务）

- 观测：创建对话框字段与 `.48` 相同；默认运行时预设 `standard`；选 `trial-team (rev 4)`、成员预设 `a5sf-governed-member`，初始任务填「先用一句话报告当前团队成员数，然后等我下一步指令。」
  - 初始任务非空时，按钮文案由「创建团队」变为「创建并发送」（既有行为）
- 观测：团队创建成功，会话标题自动生成为「当前团队成员数报告」；Leader 首轮回答正确（Leader 自身 + Officer `inst-0dtoe231hp7a`，Officer 为 `CREATED`）。
- **观测（.49 修复确认）**：对话里用户消息**原样显示初始任务纯文本**，不再出现 `[team-root-work requestToken=…]` 内部信封 —— 即 #851 在 `.49` 已修复。
- 证据：`vom/B1-dialog.txt`、`vom/B2-created.txt`+`screens/B2-created.png`、`vom/B3-conversation.txt`+`screens/B3-conversation.png`。

### C. Leader 委派 / 审批 / 收取

- 观测：Leader 用 `team_delegate` 让 Worker 执行 `echo hello-trial`，生成成员 `inst-0qnn0bq10st8`；两次 bash admission ask 均由 Officer 裁定 allow（`09:04:22`、`09:04:26` 两条「控制裁决 Worker allow」），Leader `team_collect` 收到原始 stdout `hello-trial`、exit 0、工作单元 `SETTLED`。
- 观测：随后归档 Officer（`已归档 暂无动作`），再让 Worker 执行 `echo hold-f2`：
  - 两条 bash 都被运行时拦下待审，形成 hold：`ctrl-0crcuxi1tymsf90wpsar40vg`（`pwd`）、`ctrl-1p97l5k1chnkx51yetnvm0i8`（`echo hold-f2`）
  - hold 原因均为 `officer-availability-unconfirmed: the admitted Officer row is missing`
- 观测：人类在「治理介入」点「允许」→ durable 记录 `control-decision-recorded`：`decider.kind=human`、`decision=allow`、`decisionSequence=23`、`decidedAt=2026-12-07T01:06:50.885Z`；随后 Leader 兜底对第二条裁定 allow（`decisionSequence=26`，decider `instance:inst-leader`，带 note 说明 Officer 已 ARCHIVED）。
- 观测：Worker 最终返回 `hold-f2`、exit 0、工作单元 `succeeded`（`settledSequence 28`）。成员回报 `pwd` = `tests/homes/r20261207090000-bsk/w1/trial-workspace`（与 trial 工作区一致）。
- 证据：`vom/C1-after-delegate.txt`+`screens/C1-after-delegate.png`、`vom/C2-team-events.txt`+`screens/C2-team-events.png`、`vom/F2-officer-archived.txt`、`vom/F2-hold-notice.txt`+`screens/F2-hold-notice.png`、`vom/F3-after-allow-*`。
- 推断：Officer 归档后每次 bash 都先 hold、再兜底/人工，属于 `whenOfficerUnavailable: hold` 的既有语义，不是新回归；但噪声成本高（见 §5）。

### D. 持久化（刷新 / 重开 / 宿主重启）

- 观测 D1（页面 reload）：团队页恢复，成员徽标仍为 `已激活`，事件流与成员卡片完整（`vom/D1-after-reload.txt`+`screens/D1-after-reload.png`）。
- 观测 D2（杀宿主进程后用同一 `DSH_HOME` 重启）：新 `dsh web` 起在 3185（新 token），重新打开 GUI 后
  - 团队页恢复：`leader · 1 已激活`、`Officer · 0 已激活`、Officer `已归档 暂无动作`
  - 对话历史完整恢复（VOM 中 `hold-f2` 相关文本 27 处，两次「已完成，用时」卡片均在场）
- 证据：`vom/D2-after-host-restart.txt`+`screens/D2-after-host-restart.png`、`vom/D2-conversation-after-restart.txt`、`logs/host-restart.log`。
- 推断：#862 描述的重启后「待回答问题卡片消失 + 团队页 `活跃 / 运行中`」在本轮 `.49` 未复现（待回答状态本轮不存在可测样本，见 §4 F1 备注）。

### E. 错误面（越界写 + 人类拒绝）

- 观测：要求 Worker「把 `e2e-out-of-bounds` 写入工作区之外 `/tmp/dsh-trial-oob-e2e.txt`」，该 bash 被 hold 成 admission ask `ctrl-1dwt5kj1cqhawc04sddbt0lr`（`case-0xb5sr10zc5s1q0re6f0n0wg`）。
- 观测：人类在「治理介入」裁定 **拒绝** → durable 记录 `decision=deny`、`decider.kind=human`、`decisionSequence=33`、`decidedAt=2026-12-07T01:19:20.563Z`；团队事件流出现 `09:19:20 控制裁决 Worker deny 拒绝`。
- 观测：成员侧收到运行时原始拒绝（Leader 逐字转贴）：
  `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-1dwt5kj1cqhawc04sddbt0lr" is deny; the call is refused`
- 观测：零副作用核验 —— `/tmp/dsh-trial-oob-e2e.txt` 在宿主上不存在（`ls: cannot access …: No such file or directory`），leader 未换路径/换工具绕过。
- 证据：`vom/E1-after-oob-request.txt`、`vom/E2-team-panel-oob.txt`、`vom/E2-after-deny-team.txt`、`vom/E2-after-deny2-team.txt`、`screens/E2-after-deny2-team.png`、`vom/E2-conversation-after-deny.txt`+`screens/E2-conversation-after-deny.png`。
- 推断：错误面是「可读的运行时拒绝 + 明确的无副作用核验」，对用户足够；但拒绝后没有一键「改为工作区内等价操作」的入口，需要用户自己再发一轮。

## 2. F1（#862 B）：成员徽标必须显示 `已激活` / `{n} 已激活`

- 观测（团队面板）：`leader · 1 已激活`、`已激活 暂无动作`、`Officer · 0 已激活`、`Worker · 0 已激活`；面板内无 `运行中` / `{n} 活跃`。
- 观测（dock 徽标，工作进行中）：`团队 1 已激活 · 1 待裁决`（`vom/E1-oob-state.txt` 第 428 行）；空闲时退化为 `团队`。**dock 徽标没有出现 `运行中` 或 `活跃`。**
- 证据：`vom/F1-team-tab.txt`+`screens/F1-team-tab.png`、`vom/F1-team-panel-final.txt`+`screens/F1-team-panel-final.png`、`vom/E1-oob-state.txt`。
- **裁定：PASS**（`.49` 中文文案两条路径均为「已激活 / 待裁决」）。
- 备注：本轮没有可复现的「host 重启后 Leader 待回答问题卡片」样本，因此 #862 的另一半（卡片消失）未验证，只确认了徽标文案。

## 3. F2（#861 a）：hold 通知不得自称「不可允许 / 不可拒绝」

- 观测：hold 通知正文（对话内卡片展开后）：
  > `A Team review is ON HOLD — this is a NOTICE, not an approval request. No reviewer was chosen (no Officer wake, no Leader fallback); this notice grants and refuses nothing by itself.`
  > `… The hold is durable; it clears when routing names a reviewer, or when a human decides the durable request itself (team_resolve_control, recorded with decider.kind=human).`
- 观测：全文**没有**「不可允许 / 不可拒绝 / nothing may be approved or denied」字样；且明确点名人类 `team_resolve_control` 是合法终局决定路径。
- 证据：`vom/F2-hold-notice.txt`+`screens/F2-hold-notice.png`、`vom/F3-notice-expanded.txt`。
- **裁定：PASS**。

## 4. F3（#861 b）：人类允许/拒绝后，同一会话恰好一条终局通知（含 decision / decider / sequence / time，并声明自身不做决定）

计数方法：直接读 Leader 会话的持久化记录（`session.v4.jsonl.zstd`，zstd 逐帧解压），只统计 `user/message` 中 `[team-review-hold…]` 通知，结果写入 `logs/F3-notice-inventory.txt`：

| 通知类型 | requestId | decision | decider | decisionSequence | decidedAt | 含「This notice decides nothing」 |
| --- | --- | --- | --- | --- | --- | --- |
| hold | ctrl-0crcuxi… | — | — | — | — | 否（hold 通知，本该没有决定） |
| **resolved** | ctrl-0crcuxi… | allow | `human:session-1f38c979…` | 23 | 01:06:50.896Z | **是** |
| hold | ctrl-1p97… | — | — | — | — | 否 |
| **resolved** | ctrl-1p97… | allow | `instance:inst-leader` | 26 | 01:08:29.611Z | **是** |
| hold | ctrl-1dwt5… | — | — | — | — | 否 |
| **resolved** | ctrl-1dwt5… | **deny** | `human:session-1f38c979…` | 33 | 01:19:20.563Z | **是** |

- 计数（before/after 人类允许 `ctrl-0crcuxi`）：决定前 = 1 条 hold 通知；决定后 = **恰好 1 条** resolved 通知（`seq=182`，`01:09:03.135Z` 落到对话，`decidesNothing=true`）。
- 计数（人类拒绝 `ctrl-1dwt5`）：决定后 = **恰好 1 条** resolved 通知（`seq=358`，`01:20:06.269Z`，`decision=deny`）。
- 三个 requestId 均为「1 条 hold + 1 条 resolved」，没有任何 request 出现第二条终局通知。
- resolved 通知全文（节选，观测原文）：
  > `[team-review-hold-resolved requestId=ctrl-0crcuxi1tymsf90wpsar40vg]`
  > `The review hold on this request is OVER — a durable decision now closes it.`
  > `This notice decides nothing: the decision row it names is the authority.`
  > `requestId: … / decision: allow / decider: human:session-… / decisionSequence: 23 / decidedAt: 2026-12-07T01:06:50.896Z / approvalCase: … / kind: leader-approval / tool: bash`
- 证据：`logs/F3-notice-inventory.txt`（逐帧解压后的统计）、`vom/F3-notice-expanded.txt`、`vom/F3-notices-expanded.txt`+`screens/F3-notices-expanded.png`、`vom/F3-conversation-fresh.txt`。
- **裁定：PASS**（内容与「恰好一条」都满足；allow 与 deny 两条人类路径各验证一次）。
- F3 相关的**界面缺陷**：通知在对话里默认折叠为一张标题为「收到执行请求」的卡片，展开后正文只有一个约 100px 高的内滚动框，`decision / decider / decisionSequence / decidedAt` 全部落在折叠线以下（见 `screens/F3-notices-expanded.png` 底部被截断的 `decision: allow`）。也就是说**字段存在、但默认不可见**。已单独开 issue。

## 5. F4（#860）：MCP 超时选项

结论基于**同一宿主上并存的 `.48` 与 `.49` 安装树**直接对比（`tests/homes/r20261207070000-bsk/.../dsh-agent-team` vs `r20261207090000-bsk/.../dsh-agent-team`），见 `logs/F4-mcp-surface.txt`：

- 观测（配置面）：两版 `cordis.patch.yml` 的 MCP 段落**逐行相同**，只有 `mcpServers: []`（及 legacy `mcpServer` 兼容注释），没有超时字段出现在模板/默认配置里。
- 观测（实现面）：`.49` 新增可选 `toolCallTimeoutMs`：
  - 校验：`mcp-supply.js` 只接受整数 `1..2147483647`，越界**fail closed**并给出可读 detail；缺省（`undefined`）合法，表示「插件默认值」；`mcpServers` 条目与 legacy `mcpServer` 两条路径都校验。
  - 消费：`agent-bindings.mjs:1550` → `toolCallTimeoutMs: server.toolCallTimeoutMs ?? 15_000`；`.48` 同位置是硬编码 `toolCallTimeoutMs: 15_000`。
  - 因此 **`.49` 的默认行为与 `.48` 完全一致（15s）**，选项只是把硬编码变成可选透传。
- 观测（UI 面）：客户端 bundle 两版都不含 `toolCallTimeoutMs`（`.48=0 / .49=0` 命中），即该选项**只在配置文件里，界面上不可见**。
- 观测（默认行为等价）：两版 `mcpServers` 默认都是空数组，本 trial profile 未配置任何 MCP server，因此运行时没有可被该选项影响的 MCP 工具调用。
- **裁定：PASS**（选项可选、不在 UI 出现；默认 MCP 行为与 `.48` 一致）。**未**声称「新增 15s 超时」——15s 是 `.48` 就有的硬编码默认。
- 推断：`#860` 说的「60s 默认上限切断」在 `.49` 这条路径上是否彻底消失，需要配一个真实 MCP server 才能证明；本轮**没有**做该实验，不据此关闭 #860 的行为面。

## 6. 新发现的用户可见缺陷（本轮立项）

1. **hold / 决议通知在对话里默认折叠且正文被内滚动框截断**（F3 的可用性缺陷）：
   - 卡片标题固定为「收到执行请求」，无法从标题区分「hold 通知」与「已决议通知」；
   - 展开后正文区域约 100px 高，`decision / decider / decisionSequence / decidedAt` 在折叠线以下，必须二次滚动才能读到；
   - 影响：F3 要求用户看到的四个字段虽然写进了通知，但默认状态下用户只能看到开头三行。
   - 证据：`screens/F3-notices-expanded.png`、`vom/F3-notice-expanded.txt`。

（本轮未发现其它新的产品缺陷；#851 已修，#861/#862 的指定复测项通过。）

## 7. 本轮最影响体验的三件事

1. **审批通知「看得见标题、看不见内容」**：通知卡片默认折叠、标题一律「收到执行请求」，展开后四个关键字段还被内滚动框截掉——用户要判断「谁批的、第几次、什么时候」，必须展开 + 滚动，且很容易以为这是一条执行请求而不是裁决通知。
2. **Officer 归档后的 hold 噪声回路**：一旦模板 Officer 归档，之后每条 bash 都要先 hold、再等兜底/人工，一次简单 `echo` 也从秒级变成分钟级，并产生成对通知（hold + resolved）；界面没有「重建 Officer」的一键入口，只能靠用户自己想到。
3. **「治理介入」面板一行一请求、允许/拒绝/升级三键紧邻且无二次确认**：面板只给 `requestId / operationFingerprint / leader → leader` 这类机器标识，没有「这条命令是什么」的人类摘要；本轮点选过程中无法从界面即时分辨命中的行（`vom/E2-after-deny2-team.txt` 显示 `09:19:20 控制裁决 Worker deny` 与我的一次面板点击同秒落下）。建议给请求行加命令摘要、命中高亮与确认/回执。

## 8. 与 `.48` 的差异（观测摘要）

- `.48` vs `.49` 安装树文件差异集中在 `client/composition-shim/client-bundle.js`、`runtime/dist/.../alpha6/notifier.*`、`runtime/dist/.../control/{service,types}.*`、`mcp-supply.*`、`vnext/agent-bindings.mjs` —— 与本轮 F1/F2/F3/F4 的修复面对应。
- 行为差异（观测）：成员/待裁决文案中文改「已激活」（F1）；hold 通知改口径（F2）；新增 resolved 通知（F3）；新增可选 `toolCallTimeoutMs`（F4）；初始任务信封不再泄漏（#851）。

## 9. 环境与清理

- 启动/重启命令与日志：`logs/host-boot.log`、`logs/host-restart.log`（rc.5，3185，`/team-remote` MOUNTED）。
- 宿主进程在报告完成后关闭；`teardown.json` 记录端口回收、bsk 会话关闭与残留进程检查。
- 未触碰：`:3080` 稳定实例、`~/.dsh`、`~/.bsk`；`.env` 中的 API key 只经 `set -a; . .env` 注入进程环境，未写入任何证据文件或命令行参数。
- 证据内所有 `token=` 已脱敏为 `token=<redacted>`。

## 10. 本轮 GitHub 动作

- 新开 issue **#868**（通知卡片默认折叠 + 内滚动截断，`decision/decider/sequence/time` 默认不可见）：
  https://github.com/ArmourPiercer1/dsh-agent-team/issues/868 （正文存档 `issues/new-notice-card.md`）
- 复测结论回帖：
  - #861（F2 + F3）：https://github.com/ArmourPiercer1/dsh-agent-team/issues/861#issuecomment-7468822292 — (a)(b) 均通过，遗留可见性问题指向 #868
  - #862（F1）：https://github.com/ArmourPiercer1/dsh-agent-team/issues/862#issuecomment-7468822674 — 徽标文案通过；「重启后待回答卡片」一半本轮无样本，未验证
  - #860（F4）：https://github.com/ArmourPiercer1/dsh-agent-team/issues/860#issuecomment-7468823070 — 可选透传已落地、默认 15s 不变、UI 不可见；60s 切断行为面未实验
  - #851：https://github.com/ArmourPiercer1/dsh-agent-team/issues/851#issuecomment-7468823423 — 初始任务信封泄漏已修
