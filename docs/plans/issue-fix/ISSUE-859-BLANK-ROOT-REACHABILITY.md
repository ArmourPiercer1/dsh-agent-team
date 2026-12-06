# ISSUE #859 — 建团后的“空白根会话”让团队不可达：方案与裁决请求

状态：**PLAN ONLY（2026-12-07，round 201）**。未改产品代码。本文回答三件事：
哪些是宿主事实、插件侧哪一段可以自己修、以及**两处必须 owner 裁决**的点。

## 1. observed（有 file:line，可复核）

### 1.1 团队本身是耐久、正确的
- 建团把 TeamSession + member rows 写进 TeamDomain；`team.listRoots` 从耐久域回答
  （`packages/client/src/transport/team-remote-client.ts:193-205`，v3 方法；行形
  `{rootSessionId, blueprintId, revision, defaultWorkspace?, createdAt, generation, memberCount}`，
  #826 起可选 `live?: boolean`：`packages/client/src/ui/TeamView.tsx:139-146,236-257`）。
- 07:00 试用（`r20261207070000`，`a9f83bbba` 证据）里 create → 委派 → 收集全部成功，
  刷新/宿主重启后根会话仍可恢复。

### 1.2 不可达的机制在宿主客户端，不在团队插件
- `session/list` **照常返回**零回合会话，只是标 `blank: true`
  （`tests/deepseek-harness-next/packages/api/session-controller/src/list.ts`：`blank` 在
  行投影里 `:134` 取 `metadata.blank`、缓存未命中投影 `:190` 取 `metadata?.blank ?? false`，
  初始态 `:95` 为 `{ blank: true, … }`，schema `:28` 声明该字段；`blank` 的翻转条件是
  `turn/start`（`:51`），即“发了第一条消息就不再空白”）。
- 客户端侧栏把 `blank && id !== current` 全部隐藏
  （`tests/deepseek-harness-next/packages/client/ui-workspace/src/client/tree.ts:236`，另见同函数
  `:235` 的 subagent 过滤）⇒ 一个没有首回合的团队根 **不出现在侧栏**，刷新后用户找不到它。
- 空白会话 `hideChrome = blank` 压掉整条 header/tab 条，三处注入点（宿主 `ui-conversation`，
  `src/client/skeleton/` 下）：`ConversationHeader.tsx:26`、`ConversationSession.tsx:119`、
  `DefaultConversationViews.tsx:32`；而 `conversation.view`（团队面板挂在那里，插件侧
  `packages/client/src/plugin/team-mount-core.ts:1980-1991`，id `team`，order 20）
  只能从这条 tab 条进入 ⇒ **空白根上看不到“团队”视图**。
- 视图切换服务级 seam 不存在：`ctx.get('uiConversation')` 只有 `binding.activate`
  （只填 data-target，不写 tab 的 `view` cell），上游没有 `selectView` 服务；
  走私有 store / DOM / 新框架扩展都属 CORE PATCH BUDGET 之外。这一条是 #832 已记录的同一条阻塞。
- 插件侧入口 `openTeamTab`（`team-mount-core.ts:1504-1516`）**不是**无条件 no-op：非当前会话时它
  直接 native open；**当前会话就是该根**时只能给一条提示（`hintTeamTab`），因为 tab 条根本不在屏上。
- hero 态确认（宿主 `…/ui-conversation/src/client/skeleton/ConversationMainPanel.tsx:33-37` 的
  `hero` 判定 → `ConversationContent.tsx:143,168` 的 `variant: 'hero'` 注入）：空白会话渲染
  **composer**（hero variant），所以用户“可以发第一条消息”，只是没有任何界面告诉他这一点，
  也没有队伍面板可看。

结论（observed）：**“团队不可达”= 空白根在侧栏被隐藏 + 空白会话 chrome 隐藏。第二半是宿主规则，
插件不能改**。能在插件侧改的只有“让用户重新找到并进入这个根”。

## 2. 候选修法

### A. 会话独立的“打开已有团队”入口（插件，小；推荐）
- 复用**已存在且已验证**的 session-independent 槽 `sidebar.footer.action`
  （`team-mount-core.ts:2012-2042` 的 `team-new` 就是这个槽），新增第二个 action
  `team-open`（order 11），面板列出 `roots.listRoots()` 的行（id/label/时间/`live`），
  选中后走既有 `openTeamMode(rootSessionId, { live: row.live })`
  （`team-mount-core.ts:1030-1061`：`live===true` 跳过 `ensureRootLive`，否则先 ensure；
  失败走既有 typed error lane）。零新 wire 字段、零宿主补丁。
- 收益：刷新/重启后**即使侧栏隐藏了空白根**，用户也能从固定入口看到并打开全部团队；
  这也把 `.48` 上“找不到刚建的团队”这条实测痛点直接消掉。
- 边界（必须写进 issue 与文档）：选中后仍落在空白会话，**团队面板仍要等第一条消息后 tab 条出现**。
  本项修的是“找不到/进不去”，不是“空白会话里直接看面板”。

### B. 空白根上的 Team 面板（插件，中；不建议本阶段做）
- 在 hero/content 里自绘一块“这是 Agent Team 根”的面板，或复制 TeamView。
  需要新的 UI 面（用户可见新增更大）、有双份面板/状态分叉风险，且真正正确的修法是 A 之外的宿主
  `selectView` seam。**建议不做**，除非 A 落地后试用仍报同一痛点。

### C. 空初始任务时自动注入一次初始回合（插件，小改；行为影响最大）
- create 成功但用户没给初始任务时，由插件调用既有 `teamAdmitInitialWork`（创建面已持有该能力，
  `team-mount-core.ts:2026`）注入一条初始 Leader 工作 ⇒ 根会话不再是 `blank`
  ⇒ 侧栏可见、chrome 出现、团队 tab 可达。
- 代价：**真的花一次真实模型回合**（用户没要求的工作）、可能触发 Leader 的工具调用/授权；
  且改变“建团成功即可见”的时序（首回合可能在用户读面板前就跑完）。**必须 owner 裁决**。

### D. 宿主侧完整修复（CORE_SEAM_BLOCKER）
- 空白会话的 chrome 规则、或提供 `selectView` 服务级 seam；都要上游补丁 ⇒ 不在预算内。

## 3. 需要 owner 裁决的两点

1. **是否接受 A（多一个固定入口）**：这是用户可见的 UI 新增（侧栏 foot 多一个“打开团队”按钮），
   实现约为一个组件 + 一个 slot 注册 + 复用 `listRoots`/`openTeamMode`，无新 wire 字段。
2. **是否允许 C（空任务时自动注入一次初始回合）**：直接消掉“空白根不可达”的根因路径，
   但会花真实推理并可能自动执行 Leader 的首个动作。若不允许，则空白根上的团队面板要等
   宿主 seam（D），我们只能做 A。

## 4. 若裁决为“A（+不改 C）”的实施与验收计划

- 代码：`packages/client/src/plugin/team-mount-core.ts` 注册第二个 `sidebar.footer.action`
  （id `team-open`）；`packages/client/src/ui/OpenTeamEntry.tsx` 新组件（列表 + 打开 + typed error）；
  注入 `roots.listRoots` 与 `openTeamMode`（两者已在同一 factory 作用域）。
- 测试：client 单测覆盖“空列表 / 有行 / `live` 缺省走 ensure / ensure 失败不打开不标记 /
  成功后 `openModeByRoot` 标记为 team”，放**既有** client 测试文件（不新建被扫描文件）。
- 真机验收：下一次 bsk trial 里在**刷新后的空白页面**打开入口 → 看到团队行 → 打开 → 发一条消息 →
  tab 条出现 → 团队面板可见（这才能说“可达”）。移动端/窄屏不在本轮。
- 门禁：`pnpm typecheck` + client 测试先跑，随后**单独**跑全量门禁；绿才推。
- 不声称：A 落地不等于“空白会话直接显示团队面板”；那一半仍是 D（宿主）。

## 5. 发布门
不改 `v0.3.0-trial.48`、不动 tag、不合并 PR #822、无上游补丁、无新 wire 字段。
