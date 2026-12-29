# 05 产品定义：我们在做什么产品、做到哪、不做什么

> 本篇承载 `04-decision-register.md` 的 12 条当前裁决：T13 #1–#12。它是全卷的**产品面**：把 20–30 各篇的机制组装成「用户拿到的是什么产品」。机制细节不在本篇——对象归 20，蓝图归 21，能力与工具归 22，权限归 23–25，生命周期与控制归 26，执行面归 27，存储归 28，界面与 remote 归 29，宿主 seam 归 30。
> 锚点基线：2026-12-09 当前树（`docs/design/` 各篇回读点；编纂起点快照 `d3f5e9a47` 的代码面此后已移动 89 个非 `docs/` 路径）+ 本文新增引用按当前工作树回读。产品侧的历史正本是 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`（下称「20260829 Architecture」）与 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md`（下称「20260829 UI」）；按 `AGENTS.md` 权威序，它们是**历史基线 + 证据**，在其论题被更晚决策覆盖处由本篇给出当前裁决。

## 范围

- 写：产品是什么（定位与价值）、给谁用（角色）、入口与界面骨架、一次完整使用的旅程、能力的对外形状、明确不做的清单、以及这些结论各自的决策日期与替代关系。
- 不写：任何字段语义、任何算式、任何实现状态。字段归 21/22，算式归 24/25，实现状态归 40/41。

## 0 结论先行

**v0.4.0 扩展为两个可独立安装的插件。** Team 提供组织与协作，普通会话权限插件提供可选受限环境。两者同源，互不要求安装。重构线的产品范围、入口和正交条件按 T15 #1 取代 T13 #5、#6 的入口与交互限制，按 T15 #2 取代 T13 #1、#5、#8 的单产品解释，维护线仍只交付 Team。本文其余团队职责只约束 Team。它在 DSH 之上提供三件宿主本身不提供的东西：**持久的团队身份**（团队/成员跨进程、跨重启存在，而不是一次会话里的若干 subagent）、**可治理的授权**（每次调用能被上限、审批、审计三层约束，并能解释为什么被拦）、**可settle 的协作**（委派有耐久的工作单元与终态，能收集、能归档、能被审计）。产品的竞争力来自这三件事，不来自「并行更多 agent」或「更多工具」。

| | 是 | 不是 |
| --- | --- | --- |
| 形态 | 挂在 DSH 上的一层（independent external plugin + Web client package） | DSH 的 fork / 打了 patch 的宿主 / 另一套 Session 体系 |
| 单位 | TeamSession + TeamDomain + MemberInstance（三者均为耐久对象） | 一次对话里的若干 subagent；也不是一个 workflow 实例 |
| 价值 | 持久身份、可治理授权、可结算协作 | 并行加速；工具数量；自动流程编排 |
| 边界 | 只消费宿主公开面（`package.json#exports`） | 复制宿主内部实现；改宿主源码；依赖宿主私有 API |

## 1 产品定位：重建边界，不是加功能

**当前裁决（T13 #1）**：Team vNext 的目标**不是**为既有 Team Mode 增加更多工具，而是重新建立**身份、所有权、持久化与运行时边界**；衡量一个改动是否属于本产品，先问它是否落在这四件事上。

- 依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:90-95`（「目标不是…而是重新建立身份、所有权、持久化和运行时边界」，并列四个基本目标：静态定义与动态实体分离 `:96-107`、与普通 Agent 基础设施正交 `:108-119`、耐久身份不依赖进程内 registry `:120-123`、运行时可变性必须有 authority 与生命周期 `:124-136`）。
- 决策日期与决策者：2026-08-29，owner（架构正本）。此后无替代，本卷沿用。
- 被取代：—。本条不是对某条更早裁决的推翻，而是 20260829 正本自己的目标陈述；`docs/plans/paused/` 的四份 alpha.1 文件决策日是 2026-09-09（**晚于**本条），因此不可能是被本条取代的对象（`docs/design/04-decision-register.md` §3.1 第 25 项）。

**推论（不是新裁决，是上面四条的算术）**：凡是「多一个工具、多一个界面、多一条自动流程」的提案，都要能回答它强化了四件事中的哪一件；答不出的不进入产品，只进入 backlog 的 ideas 区。

## 2 明确不做：十六项否定清单

**当前裁决（T13 #2）**：本版本明确**不实现**以下十六项；任何新需求先查这张表，命中即不得以「顺手做掉」的方式进入实现，要进入必须由 owner 显式改这张表（改表 = 新裁决，不是实现细节）。

```text
formal WorkstreamInstance              WorkflowState
automatic workflow transition          automatic task-completion inference
DAG scheduler                          router-driven automatic activation
arbitrary transition effects           Git branch/worktree lifecycle management
cross-route mandatory information-flow control
Blueprint hot upgrade / rebind         per-member AgentPreset
instance conversation cloning          cross-Session live memory/history search
Team-specific DSH SessionEvent vocabulary
core/host/client patch dependency
official private experimental Agent Teams runtime dependency
```

- 依据：20260829 Architecture `:137-163`（「为避免 Team vNext 膨胀成 workflow engine」+ 上述清单 + 「未来 Router / Workflow / Workstream 可以建立在本文保留的扩展缝之上，但不能反向污染本版本的核心对象模型」）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：无（清单自建立以来未被任何决策删项）。**注意「沉默不是废止」在这里反向使用**：清单没被删，就仍然有效，哪怕后续文档不再提它。
- 边界说明：清单里两项在实现侧另有专门登记——`Team-specific DSH SessionEvent vocabulary` 的禁令写在 `AGENTS.md` 红线段；`core/host/client patch dependency` 由 R1–R3 承接（`docs/design/10-constraints.md:44`）。它们**没有**被 R1–R3 取代，R1–R3 只是把「零 patch」这个口号重述成可判定形态。

## 3 所有权边界：宿主拥有什么、我们拥有什么

**当前裁决（T13 #3）**：宿主拥有 Agent 工厂与生命周期原语、Session 与第一人称耐久执行史、AgentPreset 组合、模型选择与 provider/model/effort 路由、System Prompt 组装、工具注册与执行管线、Skills 注册表、MCP 底座、权限/硬限制底座、通用 Subagent、存储域基础设施、Remote/Typert、客户端模块图、对话与轨迹、原生 Session fork。**Team 只消费这些公开能力，不复制它们的内部实现。** Team 拥有的部分是：蓝图书目与不可变快照、`TeamIntent`、TeamSession 绑定、模板/实例、TeamDomain 耐久状态、准入、策略解析、兼容状态、生命周期、协作消息、控制/审批状态、进度与活动事实、账本、聚合投影、Remote API、Team UI、legacy adapter。

- 依据：20260829 Architecture `:164-190`（upstream 拥有清单）、`:191-215`（Team plugin 拥有清单）、`:216-242`（AgentPreset 与 TeamSession 正交）。
- 决策日期与决策者：2026-08-29，owner；2026-12-09 由 R1–R3 补上机器判据（`docs/design/30-host-seams.md:229`、`AGENTS.md:6`）。
- 被取代：无。R1–R3 是**同一结论的可判定化**，不是替代（见 T6 #1 的「被取代」列：被取代的是 `CORE PATCH BUDGET = 0` 这个字面口号）。

**产品含义**：模型是宿主的，不是我们的（我们只声明「用哪个路由」，不拥有 provider）；对话史是宿主的，不是我们的（我们不重建 Chat/Trajectory 存储）；Agent 生命周期原语是宿主的（我们编排它，不改它）。

## 4 用户与角色：三类人在同一个产品里

**当前裁决（T13 #4）**：产品的用户面就三类角色，界面与文档不得发明第四类。**operator**（部署者：装插件、登记可信工具、选择受治预设、决定网络准入）、**Leader**（一个 Team 的执行负责人：建成员、委派、收集、请求控制、归档）、**Human Admin / reviewer**（审批面上的人：对越界请求给 allow / deny / 升级）。Member 不是用户角色，是被治理的执行体。

- 依据：部署者信任界限的当期读法 = `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:67-71`（D4 受信工具登记；20260829 Architecture 没有 D4 段，也没有部署者登记条款，故这一层不来自 2026-08-29 基线）；Leader 的十五个工具面见 `docs/design/22-capabilities-and-tool-io.md:181-196`；审批面的角色闭集与「执行者不得裁决自己的操作」同见 `docs/design/26-lifecycle-and-control.md:174`（可决角色是闭集 `types.ts:194-198`、`tools.ts:997-998`）。
- 决策日期与决策者：2026-11-03（operator 登记制）与 2026-10-07（审批面角色）两次 owner 裁决；角色划分本身沿用 2026-08-29 基线。
- 被取代：早期把「Member 也能审批」写成默认的读法作废（Leader 自审成员目标扩张 = 既定设计，见 `docs/design/04-decision-register.md` §3.1 第 7 项与 T3 #4）。但绝对化的反向表述同样已退役：「Member 永不是 resolver」不再成立——裁决权按 case/leg 归属决定，禁止的是执行者自裁，见 T3 #20。

## 5 入口与界面骨架

**维护线（T13 #5）**：Team 不接管原生 `New Session`，普通会话行为不变。Team 提供**独立的 `New Team` 入口**与 Team 自有的创建面板（overlay / modal / panel 均可，但不得接管原生 New Session 流），另允许恰两个 contextual 入口。产品不得把 Team 做成原生新建流里的一级切换。重构线按 T15 #1、#2。

- 依据：20260829 UI `:77`（左列「原生 `New Session` hero 内 `[Agent] [Team]` 一级切换」，右列「原生 New Session 保持不变；Team 插件提供独立 `New Team` 入口与 Team-owned creation panel」= 被采纳的一侧）、`:155-190`（全局 `New Team` 入口 + 两个 contextual 入口的许可）、`:218`（`New Team` 打开 Team-owned overlay / modal / panel）、`:2345`（Team Tab 以 additive `conversation.view` 形式接入）。
- 决策日期与决策者：2026-08-29，owner（UI 正本）。
- 被取代：`:77` 左列的「一级切换」方案 → 被同页右列取代（同一天、同一文档内两方案并列，取文档明确采纳的一侧；理由：`Ordinary DSH remains ordinary`，见下条）。

**当前裁决（T13 #6）**：`Team Tab` 是 Team 的 **aggregate control plane**，**段序与五个区都固定**：Team Header / Timeline / Members / Activity / Events（20260829 UI `:698-712`、`:2399`）；代码里的第五段键 `ledger` 就是 `Events` 这一面、不是第六个区，条件性 governance 是附加段、不占五区之一，Team Header 当前无独立视图 = 实现空白；维护线的团队协调只在 Team Tab 展示。重构线按 T15 #1 在当前团队会话提供审批卡，与面板共享状态。

- 依据：20260829 UI `:2392`（「Team Tab 是 Team aggregate control plane」）、`:107`（「Control plane stays aggregate」）、`:698-760`（§12 总体段序）；现行五段成员与其代码落点见 `docs/design/29-remote-and-ui.md` §4.1 首条与 §4.2 的 §17 行。
- 决策日期与决策者：control-plane 定位 = 2026-08-29 owner（P9 GO 2026-09-04、R118 全局入口覆盖缺口修复两次实现轮都只动实现）；五段成员的改写来自实现轮，登记在 `docs/design/29-remote-and-ui.md` §4.2。
- 被取代：—（原写「五区成员以实现为准、由实现轮改写」的读法作废：那是让代码决定设计，违反 `docs/design/CANON.md` §0）。三处差异都不是取代：§13 的独立 Team Header 当前无视图 = **实现空白**（`29-remote-and-ui.md` §4.2.3）；第五段的代码段键 `ledger` 与对象名 `Team Events` 指同一面、不是更名也不是两个对象；条件性 governance 是**附加段**、不占五区之一（`29-remote-and-ui.md` §4.2.2）。段序与五区名这一半仍按 2026-08-29 原文 binding。

**当前裁决（T13 #7）**：产品对**普通用户**的门槛是「不需要理解任何 policy layer 就能开始工作」；高级控制（信封、上限、审批策略）是**次要层**，默认路径不要求先配它。

- 依据：20260829 UI `:109`（「Advanced controls are secondary：常见用户无需理解所有 policy layer 才能开始工作」）、`:102-109`（八条产品 UI 原则：Identity first / Read-effective-first / Provenance visible / No silent fallback / First-person stays first-person / Control plane stays aggregate / Ordinary DSH remains ordinary / Advanced controls are secondary）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：无。与 §2 的「不做 workflow engine」同向：产品不为完备性牺牲首用路径。

## 6 一次完整的产品旅程

这一节不引入新裁决，只把 T13 #1–#11 与 20–30 的机制按用户实际经历的顺序排一遍；每一步给「用户看到什么」与「哪一篇是权威」。

1. **装与开**　维护线只装 Team，普通会话行为不变（T13 #5、#7）。重构线的两个独立入口见 T15 #1、#2。
2. **建队**：用户从 `New Team` 进入 Team 自有创建面板，选择/载入一份蓝图，得到 `TeamSession` + `TeamDomain`（不是一次对话）；创建前的暂态对象是 `TeamIntent`（`20-object-model.md` §0、`21-blueprint-language.md`）。
3. **Leader 就位**：蓝图层必须完整包含 Leader（20260829 Architecture `:333-345`），Leader 拿到十六个 `team_*` 工具面（`22-capabilities-and-tool-io.md:181-223`）。
4. **建成员**：`team_create_member` 走模板 → 运行时 `MemberInstance`；静态定义与运行时实体分离，`memberId` 不得充当运行时身份（`04` T1 #2；`20-object-model.md:119`）。
5. **委派与等待**：`team_delegate` / `team_follow_up` 默认**异步**，返回 `admitted` 而非结果；工作单元耐久、能活过重启；`team_collect` 用同一 token 批量读终态，上限 64 token，且只读不写（`22-capabilities-and-tool-io.md:242-246`）。
6. **被拦下时**：单次调用按判定树得到 allow / ask / deny / guard（`25-single-call-permission.md`）；ask 开出申请，走 `team_request_control` → 审批面 → `team_resolve_control`（`26-lifecycle-and-control.md:162-190`）；批准只在硬上界内生效，绝不改写上界（T5 #2）。
7. **看进度**：Team Tab 五区给出时间线、成员、治理（条件）、活动与 ledger（T13 #6）；零态不用一句「没有团队」了事，而是七个具名词（`29-remote-and-ui.md:269`）。
8. **收尾**：成员归档（`CREATED → RUNNING → SETTLED → ARCHIVED`，`26-lifecycle-and-control.md:9-57`），Team 级归档走 quiesce → SETTLE → ARCHIVE；数据仍在存储域里可查（`28-persistence-and-authority.md`）。

旅程的**验收口径**不是「跑通了」，而是第 5/6/8 步各自的终态可读、可审计、重启后仍成立（`11-gate-and-verdict-law.md`）。

## 7 四个产品承诺

**维护线（T13 #8）**：产品对用户承诺四件事，缺任一件都算产品缺陷而不是体验瑕疵：**正交**（装不装这层，普通 Agent 核心交互不变）、**耐久身份**（团队与成员的身份不依赖进程内 registry，重启后仍指同一实体）、**可解释的拒绝**（任何被拒的调用都能说清是哪一层、哪条规则、哪个轴）、**无静默回退**（不可用 / 被拒 / 被抑制 / 已降级 / 结构错误必须分开说，绝不合并成一句失败）。重构线的正交范围按 T15 #2。

- 依据：20260829 UI `:102-109`（八条原则）；20260829 Architecture `:120-123`（耐久身份不依赖进程内 registry）；`docs/design/29-remote-and-ui.md:377`（Unavailable / Denied / Suppressed / Locked / Degraded / Action required / Structural error 七个不互替的说法，`DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2017-2063`）；拒绝必须点名轴与规则见 T5 #2。
- 决策日期与决策者：2026-08-29（正交、耐久、无静默回退），2026-11-02 起补「拒绝必须点名轴与规则」（T5 #2，owner）。
- 被取代：把「降级」与「拒绝」合并成一条错误提示的早期写法作废（同 `:2017-2063` 的七词判据）；「静默回退到不受治路径」在任何版本里都没有被允许过。

## 8 能力的对外形状

**当前裁决（T13 #9）**：团队能力面对外就是**十六个 `team_*` 工具**（十四份字面 spec + 两份同一工厂生成），共同必填参数是 `rootSessionId` 与 `requestToken`；「十六」来自代码的自我声明，**不是冻结闭集**——扩集必须同时更新工具表、验收矩阵与 `capabilities` 契约。2026-12-11 的 `team_shell_ask` 是最近一次扩集，同批更新了这三处。

- 依据：`docs/design/22-capabilities-and-tool-io.md:12`（十四 + 两工厂）、`:181-223`（十六项来源与「不是冻结的十三」的自我声明，`tools.ts:1901-1918`、`:1683-1694`）、`:200-223`（工具表，末行是 `team_shell_ask`）。
- 决策日期与决策者：2026-08-29 基线（工具面成立），2026-11 多轮扩展（C1、归档轮、PR4 round 5）后由 owner 认可；2026-12-11 的 `team_shell_ask` 扩集按同一条规则处理。
- 被取代：早期把工具集读成「冻结十三」的写法作废（`tools.ts:1683-1692` 自述扩集史）。

**当前裁决（T13 #10）**：模型不由 Team 提供。Team 只声明「用宿主的哪个路由 / 哪个 effort」，模型选择与 provider 路由属于宿主；因此**「换模型」不是本产品的路由能力**，产品能承诺的只有「在同一路由上治理调用」。但**成员实例的有效模型变更本身是 Team 自有的受权动作**，不是「换一个 provider」：它按实例级模型控制呈现（`29-remote-and-ui.md` §4.1 的模型控制条），在飞请求不切换，界面必须分别说清「当前请求用什么」与「下一请求用什么」——把「不是功能项」读成「不存在成员级模型变更」是错的。

- 依据：20260829 Architecture `:164-190`（`ModelSelection / provider-model-effort routing` 列在 upstream 拥有清单）；`04-decision-register.md` T13 #3。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：无（Alpha.4 期「模型路由解绑」是执行协议层裁决，见 `AGENTS.md` 的 2026-10-07 用户裁决，不改变本条）。

**当前裁决（T13 #11）**：界面刷新是**客户端固定节拍拉取**（默认 3 000 ms），产品不依赖 server push；「有没有团队」只能由权威读回答，客户端缓存与投影不得代替它。

- 依据：`packages/client/src/state/team-refresh-coordinator.ts:152-154`（tick cadence，frozen default 3000）、`:331`（`tickMs` 缺省 3000）；`docs/design/29-remote-and-ui.md:267`（七个零态词的存在本身是设计断言：只有权威读能说「没有团队」）。
- 决策日期与决策者：2026-11（client 侧实现轮，lead 执行 owner 的「无 push」约束）；2026-12-08 由设计集回读固定为产品陈述。
- 被取代：以轮询间隔充当「实时性承诺」的写法作废——3 s 是刷新节拍，不是延迟上限；产品不承诺「3 秒内可见」。

## 9 产品代际：交付物属于哪一代

**当前裁决（T13 #12）**：产品同时存在三代蓝图语法，任何对外交付物必须说明它属于哪一代：v3（冻结核心）、v4（v3 + 可选 `toolBindings` + 可选 `memberIoCeilings`）、v5（v4 + 可选 `reviewRouting`）。受治 trial 蓝图是 v5；`SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS` 的当前集合以 `04` T2 #2 为准（=`[3,4,5]`），不以任何单篇作者文档为准。

- 依据：`docs/design/21-blueprint-language.md`、`docs/BLUEPRINT-VERSIONS.md:10-11`、`04-decision-register.md` T2 #2 与 T2 #5。
- 决策日期与决策者：2026-10-08 / 2026-10-18 / 2026-12-03 三次翻档（逐次见 T2 #2 的被取代列）。
- 被取代：`[1,2,3] → [3]` 的版本桥已关闭；把 v4 描述成「只有 `toolBindings` 一个专属族」的写法已被 `memberIoCeilings` 落地取代（T2 #5）。

## 10 产品面逐项：用户能依赖的行为

这一节把 20260829 两份历史正本的逐节结论抬到产品高度：每一小节给一条可依赖的行为承诺、它的原始出处、以及它是否被更晚的决策取代。机制怎么实现不在本节（对象 `20`、蓝图 `21`、能力 `22`、权限 `23`–`25`、生命周期与控制 `26`、执行面 `27`、存储 `28`、界面与 remote `29`、宿主 seam `30`）。主锚点是 20260829 Architecture 的 §42 不变量清单（Architecture `:2852-2922`，下称「不变量」），该清单在原文里的定位是「后续 UI、API、开发计划、测试与 code review 的硬约束」（`:2854`）。

**10.1 一个团队的形态：恰好一个 Leader、零到多个成员、一个耐久域。**
**当前裁决**：一个 TeamSession 等于一个 Root Session（同 id），恰好绑定一份不可变蓝图快照，恰好一个 LeaderInstance，零到多个持久 MemberInstance，并恰好一个 TeamDomain 承载团队侧耐久权威。绑定之后不能原地换蓝图；Leader 不能独立归档或处置。成员数为零是合法瞬态（刚建好、只有 Leader），但**历史没有对「零成员团队是否可交付」给过裁决** ⇒【设计空白】：不得把实现里某一侧的做法写成设计结论。
- 依据：Architecture 不变量 `:2863-2866`（8–11：一个 Root Session 最多一个 TeamSession、`TeamSessionId = RootSessionId`、恰好一份不可变快照、绑定后不可原地换）、`:2868-2870`（13–15：蓝图必须含恰好一个完整 LeaderTemplate、Leader 是 Root 且是唯一特殊成员、不可独立 archive/dispose）；对象模型三层分离 `:243-292`；Leader 的固定约束原文 `:693-710`。
- 决策日期与决策者：2026-08-29，owner（架构正本）。此后无替代。
- 被取代：—。
- 机制归属：`20-object-model.md`（身份与聚合）、`21-blueprint-language.md`（蓝图完整性）、`28-persistence-and-authority.md`（耐久权威）。

**10.2 模板与实例：模板不是执行体。**
**当前裁决**：蓝图里的 LeaderTemplate / MemberTemplate 只是静态定义，不是运行时角色；一个 MemberTemplate 可以生成 0..N 个持久 MemberInstance。产品不会给模板配「状态」「进度」「队列」——那些只属于实例。
- 依据：Architecture 不变量 `:2871-2872`（16、17）；模板不是 runtime actor 的原文 `:496-513`、模板语义类别 `:452-495`。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把模板当成可复用执行体、用模板名承载进度与状态的早期读法作废（同一模型下「一个成员定义对应一条可替换 activation」的旧结构被实例化模型取代，见 `:832-841`）。
- 机制归属：`21-blueprint-language.md`。

**10.3 运行时身份与寻址：`(rootSessionId, instanceId)`。**
**当前裁决**：成员运行时的唯一身份是系统生成的 `instanceId` 与根会话 id 的组合；`label`、`templateId`、`groupId` 都不是身份。两个成员可以同名同模板而仍然是两个完全不同、历史互不相通的实例。所有运行时消息与审批按实例寻址，名称只用于展示。
- 依据：Architecture 不变量 `:2873-2878`（18–21、23：组合键、三者非身份、MemberInstance = Team 自有的 Agent + Session、每个实例绑定一个耐久 child Session）；实例身份原文与同名反例 `:741-767`；实例属性清单 `:769-787`；消息地址 `:1788-1797`。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：用成员名或模板名当寻址键的早期做法作废（`:1797` 明确「transport/audit 不依赖 label/templateId」）。
- 机制归属：`20-object-model.md`、`26-lifecycle-and-control.md`。

**10.4 `groupId` 只是展示分组。**
**当前裁决**：`groupId` 是没有身份、没有 owner、没有状态机、没有权限语义、没有生命周期、没有自动激活、没有完成语义的分组标签；它只表达「这些实例在展示上属于同一条路线」。产品不得据此推断任何工作流含义。
- 依据：Architecture 不变量 `:2875`（20）；原文七条「没有」`:906-912`（identity / owner semantics / state machine / permission semantics / lifecycle / automatic activation / completion semantics）；未来若引入正式 WorkstreamInstance 才作为迁移线索 `:919`。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—（本条与 §2 的「不做 workflow engine」同向）。
- 机制归属：`20-object-model.md`。

**10.5 工作区与上下文：默认隔离，共享必须显式。**
**当前裁决**：新成员的初始上下文只来自模板 persona、本次激活的提示、显式附上的上下文与必要的结构性团队身份；默认**不**继承 Leader 的完整转录、兄弟成员的转录、其他组的转录。跨成员共享只经显式 relay 或上下文附加发生。工作区不是团队身份的一部分：成员工作区在创建期可变、首次进入 RUNNING 后冻结；`contextPolicy` 在实例创建后冻结。产品**不**承诺强制信息不干扰——隔离的目标是文件系统、工具/权限与默认上下文，不是信息流安全系统。
- 依据：Architecture 不变量 `:2882-2884`（27–29）、`:2913-2914`（58、59）；原文 `:1676-1697`（默认继承与四项不自动继承）、`:1699-1708`（`default isolate / explicitly share when needed`）、`:1710-1722`（明确不承诺强制 noninterference）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把「隔离」宣传成信息流管控的读法作废（`:1720-1722` 原文否掉）。
- 机制归属：`20-object-model.md`、`22-capabilities-and-tool-io.md`。

**10.6 持久实例不变量：同一个 `instanceId` 永远是同一条历史。**
**当前裁决**：实例一旦创建就绑定一条耐久 child Session；此后对该 `instanceId` 的任何跟进都继续这条 Session 与这段身份历史，禁止「悄悄换成新会话再假装历史是新的」。`persistent` 就是这个默认行为；`fresh_per_delegation` 的正确含义是**建实例策略**——每次新委派创建一个新实例、从而获得干净上下文——而不是重置既有实例。
- 依据：Architecture 不变量 `:2879-2880`（24、25）；原文 `:843-853`（persistent instance invariant 与三条禁止）、`:855-861`（`persistent` 为默认）、`:863-885`（`fresh_per_delegation` = 实例创建策略，`Delegation #1 -> inst-A` / `#2 -> inst-B`，对 `inst-A` 的跟进永远继续 Session A）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：旧 `fresh_per_delegation` 读作「重置既有实例上下文」的解释作废（`:839`、`:863-885`：旧解释建立在「一个成员定义对应一条可替换 activation」上，与持久实例身份冲突）。
- 机制归属：`20-object-model.md`、`21-blueprint-language.md`。

**10.7 创建工作单元：统一入口、耐久意图、幂等重试。**
**当前裁决**：所有成员创建统一经过 ActivationProvider，不存在第二条创建路径；创建过程必须能处理跨 TeamDomain / Session 的崩溃窗口与幂等重试；进程内 registry、缓存与在跑 Agent 都不是耐久权威。产品的承诺是「崩溃后不会出现半个成员」。
- 依据：Architecture 不变量 `:2881`（26）、`:2900-2901`（45、46）；激活来源与创建提交点 `:1267-1343`；provisioning 与崩溃一致性 `:1344-1400`。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—。
- 机制归属：`28-persistence-and-authority.md`、`30-host-seams.md`。

**10.8 消息：实例寻址、投递经过治理、消息不授予历史权限。**
**当前裁决**：运行时消息按 `fromInstanceId` / `toInstanceId` 寻址，Leader 使用保留身份；投递前由团队运行时校验成员关系、权限与准入，团队域先记协调意图，再由目标会话收到带署名的 relay；收到一条消息**不**等于获得来源会话的实时读取或检索能力。
- 依据：Architecture 不变量 `:2897-2899`（42–44）；原文 `:1788-1797`（地址）、`:1799-1813`（投递五段流）、`:1815-1817`（不授予共享历史权限）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—。
- 机制归属：`26-lifecycle-and-control.md`。

**10.9 策略分层：要求不是策略，团队边界不是宿主上界。**
**当前裁决**：产品里同时存在四层且不得互相顶替——外部硬策略（宿主侧，谁都不能越过）、团队自治边界（团队侧声明）、自治叠加（Human override 可在团队边界之外、但**不能**越过外部硬策略，也不能创造不存在的 capability）、有效团队策略（前三者求值后的结果）。团队拥有的策略先在团队域求值，再落成宿主 guard 的输入。策略状态属于 TeamSession，只治理运行时变更，不表示工作进度，且只由用户或被授权的 Leader 显式切换。
- 依据：Architecture 不变量 `:2887-2896`（32–41，含 34「human override 可以超过团队自治边界但不能超过外部硬策略」、35「不能创造不存在的 capability」、36「Leader/router/自动化永远不能越过团队自治信封」、37「成员不能无界自升权」、38–40 PolicyState 归属与切换权）；原文 `:1401-1516`（要求与策略分离、外部硬策略、自治边界、叠加、显式人工覆盖、有效策略）、`:1517-1582`（PolicyState）。
- 决策日期与决策者：2026-08-29，owner；2026-11-02 起补「任何拒绝必须点名轴与规则」（`04-decision-register.md` T5 #2）。
- 被取代：Architecture 原文：把「审批通过」当成「绕过宿主硬限制」的读法从未被允许（`:1864-1866`）；把 PolicyState 当工作流状态的用法作废（不变量 39）。
- 机制归属：`23-`–`25` 三篇（判定树、单次调用、团队策略）、`26-lifecycle-and-control.md`。

**10.10 控制与审批：决定不是执行。**
**当前裁决**：成员遇到超出自身自治边界、但可由更高权限决定的操作时开出申请；决定本身耐久、按实例寻址、在重连与冷投影后仍可恢复，但它只是一次授权/拒绝，不等于工具被执行——真正的执行仍记在执行者自己的第一人称会话里。**任何审批都不能绕过外部硬策略**：Leader 或用户的团队侧决定只改变团队自有的准入与自治面。
- 依据：Architecture 不变量 `:2888-2889`（33、34）、`:2896`（41）；原文 `:1823-1833`（目的）、`:1835-1849`（申请字段）、`:1851-1862`（决定耐久、`ControlDecision` 与真实操作分列两段）、`:1864-1866`（不得借 approval 绕过 External Hard Policy）。
- 决策日期与决策者：2026-08-29，owner；可决角色闭集与「执行者不得裁决自己的操作」为 2026-10-07 起（`docs/design/26-lifecycle-and-control.md:174`）。
- 被取代：Architecture 原文：把审批通过读作「操作已完成」的写法作废（`:1855-1862`）。
- 机制归属：`26-lifecycle-and-control.md`、`25-single-call-permission.md`。

**10.11 Progress 与 Activity 是两类事实，Progress 不驱动状态机。**
**当前裁决**：Activity 是可观察遥测（当前/最近动作、运行区间、最近活动时间、是否驻留、当前工作关联）；Progress 是成员主动报告的结构化协调事实（主题/状态/摘要/关联）。Progress **不是**权威工作流状态，因此不得自动切换策略状态、自动激活审查者、自动归档成员、自动标记工作完成或推进 DAG。
- 依据：Architecture 不变量 `:2894`（39「PolicyState 只治理运行时变更，不表示 workflow progress」）；原文 `:1872-1882`（Activity 五项）、`:1884-1904`（Progress 字段与五条「不得自动」、`UI 可以展示 progress，但不能把它提升为本版本不存在的 task engine`）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—（与 §2 十六项否定清单里的 `automatic task-completion inference`、`automatic workflow transition` 同源）。
- 机制归属：`26-lifecycle-and-control.md`、`29-remote-and-ui.md`。

**10.12 兼容性：可确认的警告与不可继续的结构错误是两回事。**
**当前裁决**：蓝图快照冻结蓝图自有语义，**不**冻结外部环境；因此外部环境漂移必须被重新评估。结果分两级：WARNING 可由用户显式确认后继续，且新出现的不匹配必须重新评估；结构性 FATAL 没有「仍然继续」这个选项（含 AgentPreset 有效 persona 为 `complete:true` 这一情形）。
- 依据：Architecture 不变量 `:2867`（12）、`:2902-2905`（47–50）；原文 `:1908-1934`（类型化要求域与结果分级）、`:1935-1960`（WARNING / FATAL 语义）、`:1978-1993`（兼容与生命周期分离）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把 FATAL 也给出「继续」出口的早期实现读法作废（不变量 47）。
- 机制归属：`28-persistence-and-authority.md`、`29-remote-and-ui.md`。

**10.13 准入状态：拦新工作，不回滚在飞工作，末端仍要查。**
**当前裁决**：团队有一个独立于生命周期的准入状态，决定「能否接收新的团队工作」；存在未处理警告/结构错误时，拦截根会话新提示、Leader 新建与委派、新成员激活、既有成员新跟进、已结算成员新工作、以及需要当前兼容性的团队敏感变更。已经准入的工作**不回滚**——兼容漂移不自动取消正在执行的模型/工具操作；即使上层入口漏检，真正进入下一步或关键团队变更前仍要经公开 guard seam 做最终检查。
- 依据：Architecture 不变量 `:2905`（50）；原文 `:1982-1993`（准入状态语义）、`:1995-2006`（拦截范围六项）、`:2008-2016`（不回滚在飞工作）、`:2018-2022`（last-mile guard 是架构安全属性，不要求改 AgentLoop）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把「拦新工作」实现成「取消在跑工作」的读法作废（`:2008-2016`）。原文声明概念枚举名可在实现设计里调整、语义固定（`:1993`），故现行枚举名不构成取代。
- 机制归属：`28-persistence-and-authority.md`、`29-remote-and-ui.md`。

**10.14 生命周期五态，且必须先静默再提交。**
**当前裁决**：成员生命周期只有 `CREATED / RUNNING / SETTLED / ARCHIVED / DISPOSED` 五态。归档与处置都不是「改个枚举」：必须先关闭新准入、打断当前活动、排空驻留的普通后代、等待静默、按需释放驻留句柄，最后才提交状态；禁止先写状态再设法停下 Agent。
- 依据：Architecture 不变量 `:2906-2907`（51、52）；原文 `:2026-2100`（五态逐条）、`:2103-2130`（归档时序与禁止的倒序）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—。
- 机制归属：`26-lifecycle-and-control.md`。

**10.15 Restore、Resume、Dispose 是三个不同动作。**
**当前裁决**：Restore 把 ARCHIVED 恢复成 SETTLED，只恢复耐久可用性——不调用模型、不发提示、不启动回合、不为恢复而创建或恢复驻留、不直接跳到 RUNNING。真正有新工作被准入时才恢复驻留并进入 RUNNING。Dispose 同样是先关准入、打断、静默排空、释放资源，再提交 DISPOSED；DISPOSED 是终态，但历史会话、轨迹与团队账本都**不删除**。
- 依据：Architecture 不变量 `:2908-2911`（53–56）；原文 `:2132-2150`（Restore 的五条禁止）、`:2152-2166`（Resume 与 Restore 是两个动作）、`:2168-2180`（Dispose 时序与「不删除历史」）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把 Restore 当作「重新开跑」的读法作废（`:2142-2150`）。
- 机制归属：`26-lifecycle-and-control.md`、`28-persistence-and-authority.md`。

**10.16 驱逐与并发配额：生命周期不等于驻留。**
**当前裁决**：已结算的持久成员可以为了资源回收失去驻留的 Agent，而不改变生命周期；下一次工作再冷启动 Agent、重建团队作用域运行时、准入工作。并发方面蓝图必须能表达每模板并发上限、每模板总量上限与团队并发上限，配额是团队自治边界的一部分，人类放宽也不能越过宿主真实资源上限；并发创建必须耐久且幂等以避免超额竞态。
- 依据：Architecture 不变量 `:2912`（57「Agent residency 与 Member lifecycle 独立」）；原文 `:2186-2208`（`lifecycle != residency` 与冷启动三步）、`:2214-2235`（三类配额语义、配额属自治边界、并发创建幂等）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把「被驱逐」显示成「成员已死」的界面读法作废（不变量 57）。
- 机制归属：`26-lifecycle-and-control.md`、`21-blueprint-language.md`。

**10.17 模型与工具变更只影响后续步骤。**
**当前裁决**：模型选择独立于 AgentPreset 与团队身份；切换发生在安全请求/步骤边界——正在跑的请求保持它组装时捕获的模型，下一个安全步骤才用新值。工具、权限、技能、MCP 的变更同样只影响未来操作。团队域保存的是「成员运行时覆盖 / 期望的有效选择」与其来源，真正的模型调用仍由宿主的模型选择与请求契约执行；**团队不建立第二套模型调度器**。
- 依据：Architecture 不变量 `:2862`（7）、`:2885-2886`（30、31）；原文 `:2241-2254`（在飞请求不变的三行样例与「Team 不建立第二套 LLM dispatcher」）、`:1583-1673`（字段变更语义六组）。
- 决策日期与决策者：2026-08-29，owner；「换模型不是本产品的功能项」见本篇 §8（T13 #10）。
- 被取代：把模型切换读作立刻作用于在飞请求的写法作废（`:2245-2250`）。
- 机制归属：`21-blueprint-language.md`、`27-execution-plane.md`。

**10.18 Start Team from Here 是一次性冻结交接。**
**当前裁决**：允许从一个有意义的普通会话一次性创建团队并带入上下文：读取来源会话当前的冻结规范面、一次性摘要压缩、得到带出处的冻结交接上下文，再建团队。创建后**禁止**任何 live link——新团队不能读来源会话的历史、不能检索它、不共享其活记忆、不会日后重读，来源会话的变化也不改变已冻结的交接。来源会话 id 只作来源与导航元数据，不是读取授权。交接摘要失败必须显式暴露（重试 / 无交接继续 / 取消），不得静默假装成功。
- 依据：Architecture 不变量 `:2915`（60）；原文 `:2262`（目标）、`:2266-2276`（一次性交接五段）、`:2278-2290`（五条禁止与 `sourceSessionId` 定位）、`:2292-2304`（摘要路由不依赖蓝图 Leader/成员模型，失败三种出口）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把 `sourceSessionId` 当读取授权的早期读法作废（`:2290`）。
- 机制归属：`26-lifecycle-and-control.md`、`29-remote-and-ui.md`。

**10.19 fork 的三层结果。**
**当前裁决**：对团队根做宿主原生 fork，得到一个新 TeamSession，它**沿用同一份不可变蓝图快照、成员实例为零**——不复制运行时成员、策略运行时活动或子执行树。对某个成员的 child Session 做普通 fork，得到的是一个普通独立会话：不是新成员、不属于原团队、不是新 TeamSession、不是 Leader。根 fork 不得改宿主的 fork 核心，只能按公开谱系信息做幂等的旁路识别与对账；若必需的谱系对外不可观察，那是 `CORE_SEAM_BLOCKER`，不是改上游的理由。
- 依据：Architecture 不变量 `:2916-2917`（61、62）；原文 `:2310-2330`（根 fork 的对象图与「不复制」）、`:2332-2344`（0-core 边界与 `CORE_SEAM_BLOCKER: FORK_LINEAGE_VISIBILITY`）、`:2346-2365`（成员 child fork 的四条「不是」）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把根 fork 当作「连成员一起复制」的读法作废（`:2325-2328`）。
- 机制归属：`26-lifecycle-and-control.md`、`30-host-seams.md`。

**10.20 冷恢复：身份来自团队域，不依赖活目录，但要重探环境。**
**当前裁决**：恢复一个会话时，先按会话绑定判定它是普通会话、团队根还是团队成员；普通会话不装团队作用面；团队根/成员则从团队域读回团队快照、成员绑定、策略状态、运行时与用户覆盖、兼容与准入状态，然后在第一个团队敏感步骤前恢复团队作用域行为。历史团队的语义来自它自己的耐久快照，活蓝图目录被改被移都不改变已有团队身份；但 provider、模型、工具/技能/MCP 可用性与外部硬策略**不**被冻结，恢复后必须重新评估兼容与有效策略。
- 依据：Architecture 不变量 `:2867`（12）；原文 `:2371-2397`（三种判定与恢复顺序）、`:2399-2403`（不依赖活目录）、`:2405-2416`（四项「不冻结」与必须重评）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：把恢复当作「连外部环境一起冻结」的读法作废（`:2407-2414`）。
- 机制归属：`28-persistence-and-authority.md`、`30-host-seams.md`。

**10.21 投影边界：聚合面、第一人称面与轨迹各归各位。**
**当前裁决**：Team Tab 是团队聚合控制面；Chat 保持第一人称；Trajectory 是执行史。团队范围的协调顺序只来自团队账本，**禁止**把多个 child 日志按时间戳合并伪造一个总序；会话只承担对应 Agent 的第一人称耐久执行史，不得新增团队专有的宿主会话事件词汇表。
- 依据：Architecture 不变量 `:2897-2899`（42–44）；原文 `:2420-2492`（§37 五小节：Team Tab / Chat / Trajectory / 禁止跨 child log 合并总序 / 导航）。
- 决策日期与决策者：2026-08-29，owner；治理段与第五段段键 = 2026-12-08（设计集落库，owner）；差异分类与逐条依据见 `29-remote-and-ui.md` §4.2。
- 被取代：Architecture 原文：跨 child 日志按时间戳拼总序的做法作废（`:2467-2480`）。
- 机制归属：`29-remote-and-ui.md`、`28-persistence-and-authority.md`。

**10.22 仅维护线保留旧会话只读与创建期快照。**
**维护线**：`.dsh/teammates` 只能作为「创建时快照」的旧蓝图输入；不得恢复「由当前工作目录驱动的可变团队注册表」；既有旧团队会话是**只读**的，不自动迁移；本产品不依赖官方私有实验性 Agent Teams 运行时。重构线依据 T15 #7 停用旧会话入口和目录发现。用户可另选经验证的独立蓝图新建。
- 依据：Architecture 不变量 `:2918-2921`（63–66）；原文 `:2493-2566`（旧模型三类，含「既有 legacy Team Sessions 最终冻结 2A」）、`:2567-2603`（应保留的用户价值与必须淘汰的旧结构）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：cwd 驱动的可变注册表作废（不变量 64）。
- 机制归属：`packages/legacy`、`30-host-seams.md`。

**10.23 团队级协调事实与第一人称执行事实是两套事实。**
**当前裁决**：团队里同时存在两种信息——进入团队域与团队账本的**协调事实**（谁把工作给了谁、谁向谁报告了结果、申请与决定、成员生命周期变更、策略变更、警告确认、模型覆盖、进度/活动更新），与进入对应 Agent 会话的**第一人称执行事实**（收到 relay 文本、模型读到被注入的上下文、给出回答、调用工具、工具返回）。两者必须能被关联，但**不得**合成一个存储权威：会话只承担对应 Agent 的第一人称耐久执行史，团队范围的顺序只来自团队账本。
- 依据：Architecture 原文 `:1728-1735`（两分与「必须关联，但不能混成一个 storage authority」）、`:1737-1751`（协调事实九类）、`:1753-1763`（第一人称事实五类）；不变量 `:2898-2899`（43、44）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—。把两类事实塞进同一张表、或让会话事件充当团队时间序的早期做法作废（不变量 42、44）。
- 机制归属：`28-persistence-and-authority.md`、`26-lifecycle-and-control.md`。

**10.24 AgentPreset 与 TeamSession 正交；persona 文本归蓝图，装配与 `complete` 语义归宿主。**
**当前裁决**：蓝图只拥有 persona 的**文本**（LeaderTemplate / MemberTemplate 各自的 persona 文本）；persona 的装配语义、`complete` 语义、运行时上下文装配归宿主的 AgentPreset / persona 子系统。所以「有效 persona 为 `complete:true`」的 preset 对 Team 是**结构性不兼容**（`TEAM_PERSONA_COMPLETE_PRESET_CONFLICT` → `Structural FATAL`，不可 Continue Anyway），而同一个 preset 在普通非 Team 会话里照常可用。五种 workaround 一律禁止：Team 把 `complete:true` 改成 false、Team 忽略蓝图 persona、Team 解析并复制 `dsh-persona` 私有语义、patch 宿主 persona 包；此外也不得在首个提示之后补 Team 身份。装配面上还有一条正面裁决：成员没有自己的 preset 选择器，`MemberInstance` **默认继承 Root AgentPreset 的 composition substrate**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:940`），`vNext` 不支持 per-member AgentPreset selector（`:942`）；唯一覆盖方式是 Team 行由 operator 显式写 `memberPresetId`（root 写 `rootPresetId`），且该字段只对此后创建的 Member 生效、已创建 Member 绑定创建时那一版（`docs/TEAM-PRESETS.md:10`、`:265-266`；`docs/design/04-decision-register.md:198`、`docs/design/22-capabilities-and-tool-io.md:391`）。
- 依据：Architecture 原文 `:923-943`（AgentPreset 职责）、`:958-975`（persona 所有权两列）、`:976-1004`（`complete` 两种取值与最终规则）、`:1006-1015`（禁止的五种 workaround）；不变量 `:2859-2861`（4–6）、`:2903`（48）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—。把 Team 自己的 persona 装配当成另一套实现的读法作废（`:1010-1013`）。
- 机制归属：`21-blueprint-language.md`、`20-object-model.md`、`30-host-seams.md`。

**10.25 成员与普通 subagent 并存。**
**当前裁决**：成员 Agent 仍然可以使用宿主的普通 subagent 与 workflow 能力。这些普通 subagent **不**进入团队成员关系、没有成员身份、不继承独立模板、仍由宿主的普通 subagent 语义管理；当所属成员归档/处置时，若它们仍然驻留，必须参与后代排空。团队不禁止成员用普通 subagent，也不把普通 subagent 当成成员。
- 依据：Architecture 原文 `:809-829`（对象图与五条性质）；不变量 `:2877`（22）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—。
- 机制归属：`20-object-model.md`、`26-lifecycle-and-control.md`。

**10.26 兼容性确认绑定到代际，不是「永远忽略」。**
**当前裁决**：警告的确认必须对应**具体的**不匹配 / 环境代际，与「需求指纹」和「能力/环境指纹」两份绑定；当环境或被选 preset 变化产生新的不匹配时，旧确认**不**自动覆盖新问题，必须重新评估。WARNING 可以确认后继续，结构性 FATAL 没有「继续」出口。
- 依据：Architecture 原文 `:1961-1974`（确认绑定两份指纹、新 mismatch 不自动覆盖）；不变量 `:2902-2904`（47–49）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—。把确认当成一个永久「忽略所有警告」开关的早期读法作废（`:1963` 原文否掉）。
- 机制归属：`26-lifecycle-and-control.md`、`28-persistence-and-authority.md`、`29-remote-and-ui.md`。

**10.27 切换窗口：preset 只能在根未开始回合且从未启动成员创建时切换，且切换必须重跑兼容探针。**
**当前裁决**：TeamSession 与 AgentPreset 正交，但 preset 不能在运行历史的任意阶段变化。允许切换的窗口恰好是「根还没有回合」且「成员创建从未开始」；窗口内每次切换都必须重新执行兼容性探针；窗口一旦关闭，就对该 TeamSession 锁定（蓝图绑定本身也不可原地替换）。
- 依据：Architecture 原文 `:644-660`（`PresetSwitchAllowed = RootHasNoTurn AND NoMemberProvisioningEverStarted`，`:658` 明确切换必须重跑 probe，`:660` 起是窗口关闭后的锁定）；不变量 `:2861`（6）、`:2866`（11）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—（「运行历史里任意阶段都能换 preset」的读法由 `:646-656` 否掉）。
- 机制归属：`20-object-model.md`、`21-blueprint-language.md`。

**10.28 保留的扩展缝：给未来留位，但不许反向污染。**
**当前裁决**：本版本为未来的 Router / Workflow / Workstream 保留了扩展缝，它们将来可以建立在这些缝之上；但**不得反向污染**本版本的核心对象模型——不得为了未来的概念给当前对象加字段、状态、事件或激活语义。产品不提供工作流状态机、不提供 DAG 调度、不提供自动任务完成推断。
- 依据：Architecture 原文 `:160`（「可以建立在本文保留的扩展缝之上，但不能反向污染本版本的核心对象模型」）；不变量 `:2875`（20 `groupId` 无 workflow 含义）、`:2894`（39 PolicyState 不是进度）；本篇 §2 的三项否定（`formal WorkstreamInstance`、`WorkflowState`、`DAG scheduler`）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：—。
- 机制归属：`20-object-model.md`、`21-blueprint-language.md`。

**10.29 不变量到机制的导航。**
上面 28 条覆盖 §42 的 67 条不变量中属于产品面的部分；余下条目按机制归属分派，读者不必在 05 里找实现：1–3（零 patch / 可作独立外部插件 / 上游源码差为 0）与 67（缺 seam 输出 blocker 而非扩 patch）归 `30-host-seams.md`，其中不变量 1 的「`CORE PATCH BUDGET = 0`」字面口号已由 R1–R3 重述（2026-12-09，见 `docs/design/10-constraints.md` §2 与 `AGENTS.md:6`）；4–6（Team Mode ≠ AgentPreset、Blueprint ≠ AgentPreset、两者在根会话上正交绑定）归 §10.24 与 `21-blueprint-language.md`；22（普通 subagent 与团队成员叠加共存）归 §10.25 与 `20-object-model.md`；其余各条（7、8、12、18–21、23–31、32–41、47–57、63–66）已在上文各小节逐一引用。
- 依据：Architecture 不变量全文 `:2852-2922`；R1–R3 的落点 `docs/design/10-constraints.md` §2、`30-host-seams.md:229`、`AGENTS.md:6`。
- 决策日期与决策者：2026-08-29，owner；R1–R3 = 2026-12-09，owner。
- 被取代：不变量 1 的字面口号（见上）。
- 机制归属：`30-host-seams.md`、`21-blueprint-language.md`、`20-object-model.md`。

## 11 证据边界

- 本篇的**产品骨架**（定位、不做清单、所有权、入口、Team Tab 段序与五区名、四承诺）落在 2026-08-29 的两份历史正本上；其中被更晚决策改写的只有 Team Tab 的**第五段命名与条件性治理段**（`29-remote-and-ui.md` §4.2.2，2026-12-08，owner），其余各条**没有被任何更晚的决策显式废止**，因此今天仍是当前裁决（`AGENTS.md` §文档权威序 判定细节 2：沉默不是废止）。`29` §4.2.1 另记两条真改写（§31 零状态固定文案 → 七归属词、§26.3 开放裁决词表 → 两个闭集），它们不属于本篇的产品骨架，本篇不重复。
- 本篇的**能力面与刷新模型**落在 2026-11 的实现轮与代码；这些是「设计已在代码里落地」的事实，不是新裁决，出处按 `path:line` 给出。
- 未取证：`New Team` 与 Team Tab 五区的**运行期**形态（截图 / DOM / E2E）没有进本卷证据；本篇只声明设计与代码锚点。`docs/design/29-remote-and-ui.md` 有呈现范围的详细读数。
- 已知滞后：`docs/STATUS.md` 的 dated 快照与 `dev/engineering/current-authority.json` 指针可能仍停在 alpha5 阶段文件，与本篇的「产品已到 trial 线」不一致；按 `AGENTS.md`，以指针解析结果 + 日志最新条目为准，本篇不复制阶段事实。


## 12 产品边界的补录索引（2026-12-10）

2026-12-10 按「最近一次决策为准」重扫历史文档，把 36 条「历史已裁、设计集无陈述句」的产品边界补进了各机制卷的附录（每条给「当前裁决 / 出处 / 被取代版本」）。本篇是产品面，**不复制裁决句**——下面只给索引，用户可依赖的完整陈述在各卷附录：

- 团队创建与控制：Officer 单活与创建期 admit、`starting` 窗口的有界等待、多 Team 根的有序复活与 typed COLD、停止的判词法与 latch 作用域 → `26-lifecycle-and-control.md` 附录二。
- 能力与工具：默认 ungoverned 状态、沙箱面不可用时挂载期拒绝、「本产物无单个全能 Member」的上限、preset 删行的封闭理由词表 → `22-capabilities-and-tool-io.md` 附录二。
- 权限：grant 跨归档—恢复的寿命、撤销键按代次、权限变更的模型可见边界、相对定位符的解析基准、外部硬界的末次复核 → `23-permission-layers.md`、`25-single-call-permission.md` 与 `24-blueprint-permission-computation.md` 的 2026-12-10 附录。
- 执行面：命令正文对同机进程可见、没有可信的全局回合预算、Goal 权威按投递路径归属 → `27-execution-plane.md` 附录。
- 蓝图与列表：递归 anchor 的类型化拒绝、坏/读不出/消失的三分界、`catalog.list` 不得冒充 `current` → `21-blueprint-language.md` 与 `29-remote-and-ui.md` 附录。
- 交付与运维：无升级协议、从未存在的版本号与前进策略、诊断面零写边界、恢复场景的四类恒禁 → `12-delivery-and-release.md` 与 `10-constraints.md` 附录。
- 被否决的备选：最具体匹配者胜、member 宽墓碑、Team 自有 Goal 工具适配器 → `03-rejected-designs.md` 附录。

这些条目没有进 `04-decision-register.md` 的行（新增行会连锁改动它自己与 `02`/`00`/`CANON`/`README` 的计数断言）；登记关系的当前落点是各卷附录，逐条都给了 `path:line` 与取代关系。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 治理警告只有三值判词
治理警告的判词只取三值之一：consistent（一致）/ mismatch（不一致）/ undetermined（不可判定）；undetermined 不得读作 consistent，也不因一次确认而固化为通过，必须重新评估后重新取值。

边界：三值只描述信封一致性诊断；v1/v2 的 migration-required 拒启不属于 warning，没有确认出口，与判词三值是两个不同问题。

出处：docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:652-658，docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:676

被取代：无

覆盖：2#188

### G.2 运行期重算治理警告但不停机
运行期每触及一条权威边界就重算治理警告，mismatch 与 undetermined 只更新警告，Team 继续运行；治理警告从不构成团队停机的理由。

边界：停机只发生在单次调用上——某一次权限判定为 undetermined 时按判权失败关闭该次调用，不放大为团队级停机；Team 启动阶段的 warning 只阻断该次启动，确认后放行该 v3 Team。

出处：docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:678-683，docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:670-674

被取代：无

覆盖：2#196

### G.3 成员有效模型的求解顺序
成员有效模型按固定顺序求解：human override > template 的 modelPreference > baseline static model；live 视图与 inspect 视图读同一个结果，不得各自给出不同值。

边界：template 的裸模型名按 baseline provider 补成限定名；三处都没有偏好时结果是 baseline static model，显示为 staticModel 而不是 unspecified。

出处：docs/plans/finished/PR30-model-preference-review-supplement-fix-guide.md:650-720

被取代：无

覆盖：52#221

### G.4 单一 resolved substrate plan 是唯一事实源
preflight、创建后兼容性检查、实际挂载与 persona overlay 消费同一份 resolved substrate plan；UI 与 runtime 都只读这份 plan，不得各自解析 preset 形成第二份事实源。

边界：决定实际挂载的 server-side preset 选择必须成为该 plan 的输入；UI 不得把不会进入创建或挂载的任意 presetId 表现为「团队将实际使用的 preset」。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:241-251

被取代：无

覆盖：73#53、73#55

### G.5 unresolved persona 是独立 typed 失败
persona 观测为 unresolved 时必须以独立的 typed 失败（unresolved persona 判词）终止，不得包装成通用的 PERSONA_INCOMPATIBLE。

边界：observed persona kind 与 required persona kind 分开建模，required 固定为 standard/composable substrate；不得因 observed 为 unresolved 就把它记成 complete 或 absent。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:253-269

被取代：无

覆盖：73#62

### G.6 disabled 求值取 DSH 已求值的 effective composition
动态 disabled 无法求值时，以 DSH 已求值的 effective composition 为事实源；该事实源缺失即 unresolved fail closed，不得默认猜 standard。

边界：Team 自行推断出的 composition 不构成事实源；求值失败只能以 typed unresolved 收口，不能被本地推断覆盖。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:271

被取代：无

覆盖：73#63

### G.7 兼容性结论要求每个必需域都有权威事实源
兼容性结论只有在每个必需的要求域都由权威环境事实源给值时成立；任一必需域缺事实，结论保持 fail-closed，不得用更宽松的裁决补缺口。

边界：补缺口的手段是补齐观测而不是放宽判词；缺必需事实时不得输出可确认继续的通过结论。

出处：docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:1536-1538

被取代：无

覆盖：217#464
