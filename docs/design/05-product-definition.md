# 05 产品定义：我们在做什么产品、做到哪、不做什么

> 本篇承载 `04-decision-register.md` 的 12 条当前裁决：T13 #1–#12。它是全卷的**产品面**：把 20–30 各篇的机制组装成「用户拿到的是什么产品」。机制细节不在本篇——对象归 20，蓝图归 21，能力与工具归 22，权限归 23–25，生命周期与控制归 26，执行面归 27，存储归 28，界面与 remote 归 29，宿主 seam 归 30。
> 锚点基线：2026-12-09 当前树（`docs/design/` 各篇回读点；编纂起点快照 `d3f5e9a47` 的代码面此后已移动 89 个非 `docs/` 路径）+ 本文新增引用按当前工作树回读。产品侧的历史正本是 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`（下称「20260829 Architecture」）与 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md`（下称「20260829 UI」）；按 `AGENTS.md` 权威序，它们是**历史基线 + 证据**，在其论题被更晚决策覆盖处由本篇给出当前裁决。

## 范围

- 写：产品是什么（定位与价值）、给谁用（角色）、入口与界面骨架、一次完整使用的旅程、能力的对外形状、明确不做的清单、以及这些结论各自的决策日期与替代关系。
- 不写：任何字段语义、任何算式、任何实现状态。字段归 21/22，算式归 24/25，实现状态归 40/41。

## 0 结论先行

**产品是一层「Team mode」，不是一个新宿主、不是一个新 IDE、也不是一个 workflow engine。** 它在 DSH 之上提供三件宿主本身不提供的东西：**持久的团队身份**（团队/成员跨进程、跨重启存在，而不是一次会话里的若干 subagent）、**可治理的授权**（每次调用能被上限、审批、审计三层约束，并能解释为什么被拦）、**可settle 的协作**（委派有耐久的工作单元与终态，能收集、能归档、能被审计）。产品的竞争力来自这三件事，不来自「并行更多 agent」或「更多工具」。

| | 是 | 不是 |
| --- | --- | --- |
| 形态 | 挂在 DSH 上的一层（independent external plugin + Web client package） | DSH 的 fork / 打了 patch 的宿主 / 另一套 Session 体系 |
| 单位 | TeamSession + TeamDomain（耐久）+ MemberInstance（运行时） | 一次对话里的若干 subagent；也不是一个 workflow 实例 |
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

- 依据：部署者信任界限的当期读法 = `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:67-71`（D4 受信工具登记；20260829 Architecture 没有 D4 段，也没有部署者登记条款，故这一层不来自 2026-08-29 基线）；Leader 的十五个工具面见 `docs/design/22-capabilities-and-tool-io.md:181-196`；审批面的角色闭集与「执行者不得裁决自己的操作」同见 `docs/design/26-lifecycle-and-control.md:164`（可决角色是闭集 `types.ts:194-198`、`tools.ts:997-998`）。
- 决策日期与决策者：2026-11-03（operator 登记制）与 2026-10-07（审批面角色）两次 owner 裁决；角色划分本身沿用 2026-08-29 基线。
- 被取代：早期把「Member 也能审批」写成默认的读法作废（Leader 自审成员目标扩张 = 既定设计，见 `docs/design/04-decision-register.md` §3.1 第 7 项与 T3 #4）。但绝对化的反向表述同样已退役：「Member 永不是 resolver」不再成立——裁决权按 case/leg 归属决定，禁止的是执行者自裁，见 T3 #20。

## 5 入口与界面骨架

**当前裁决（T13 #5）**：原生 `New Session` **保持不变**；Team 提供**独立的 `New Team` 入口**与 Team 自有的创建面板（overlay / modal / panel 均可，但不得接管原生 New Session 流），另允许恰两个 contextual 入口。产品不得把 Team 做成原生新建流里的一级切换。

- 依据：20260829 UI `:77`（左列「原生 `New Session` hero 内 `[Agent] [Team]` 一级切换」，右列「原生 New Session 保持不变；Team 插件提供独立 `New Team` 入口与 Team-owned creation panel」= 被采纳的一侧）、`:155-190`（全局 `New Team` 入口 + 两个 contextual 入口的许可）、`:218`（`New Team` 打开 Team-owned overlay / modal / panel）、`:2345`（Team Tab 以 additive `conversation.view` 形式接入）。
- 决策日期与决策者：2026-08-29，owner（UI 正本）。
- 被取代：`:77` 左列的「一级切换」方案 → 被同页右列取代（同一天、同一文档内两方案并列，取文档明确采纳的一侧；理由：`Ordinary DSH remains ordinary`，见下条）。

**当前裁决（T13 #6）**：`Team Tab` 是 Team 的 **aggregate control plane**，**段序固定、五个区的具体成员以现行实现为准**：timeline / members / governance（条件出现）/ activity / ledger；Team 级协调一律在 Team Tab 里看，不在第一人称对话流里注入。

- 依据：20260829 UI `:2392`（「Team Tab 是 Team aggregate control plane」）、`:107`（「Control plane stays aggregate」）、`:698-760`（§12 总体段序）；现行五段成员与其代码落点见 `docs/design/29-remote-and-ui.md` §4.1 首条与 §4.2 的 §17 行。
- 决策日期与决策者：control-plane 定位 = 2026-08-29 owner（P9 GO 2026-09-04、R118 全局入口覆盖缺口修复两次实现轮都只动实现）；五段成员的改写来自实现轮，登记在 `docs/design/29-remote-and-ui.md` §4.2。
- 被取代：2026-08-29 的五区成员原文「Header / Timeline / Members / Activity / Events」→ 被实现轮改写为上述五段；三条改写理由分别是：§13 的独立 Team Header 没有落地（状态与身份并入 Tab 内的状态行与根行）、Events 更名为 ledger、新增条件性的 governance 段。段序这一半没有被改写，仍按原文 binding。

**当前裁决（T13 #7）**：产品对**普通用户**的门槛是「不需要理解任何 policy layer 就能开始工作」；高级控制（信封、上限、审批策略）是**次要层**，默认路径不要求先配它。

- 依据：20260829 UI `:109`（「Advanced controls are secondary：常见用户无需理解所有 policy layer 才能开始工作」）、`:102-109`（八条产品 UI 原则：Identity first / Read-effective-first / Provenance visible / No silent fallback / First-person stays first-person / Control plane stays aggregate / Ordinary DSH remains ordinary / Advanced controls are secondary）。
- 决策日期与决策者：2026-08-29，owner。
- 被取代：无。与 §2 的「不做 workflow engine」同向：产品不为完备性牺牲首用路径。

## 6 一次完整的产品旅程

这一节不引入新裁决，只把 T13 #1–#11 与 20–30 的机制按用户实际经历的顺序排一遍；每一步给「用户看到什么」与「哪一篇是权威」。

1. **装与开**：operator 装插件（独立 package），普通 Session 行为不变（T13 #5 / #7；`30-host-seams.md`）。
2. **建队**：用户从 `New Team` 进入 Team 自有创建面板，选择/载入一份蓝图，得到 `TeamSession` + `TeamDomain`（不是一次对话）；创建前的暂态对象是 `TeamIntent`（`20-object-model.md` §0、`21-blueprint-language.md`）。
3. **Leader 就位**：蓝图层必须完整包含 Leader（20260829 Architecture `:333-345`），Leader 拿到十五个 `team_*` 工具面（`22-capabilities-and-tool-io.md:181-196`）。
4. **建成员**：`team_create_member` 走模板 → 运行时 `MemberInstance`；静态定义与运行时实体分离，`memberId` 不得充当运行时身份（`04` T1 #2；`20-object-model.md:119`）。
5. **委派与等待**：`team_delegate` / `team_follow_up` 默认**异步**，返回 `admitted` 而非结果；工作单元耐久、能活过重启；`team_collect` 用同一 token 批量读终态，上限 64 token，且只读不写（`22-capabilities-and-tool-io.md:242-246`）。
6. **被拦下时**：单次调用按判定树得到 allow / ask / deny / guard（`25-single-call-permission.md`）；ask 开出申请，走 `team_request_control` → 审批面 → `team_resolve_control`（`26-lifecycle-and-control.md:152-180`）；批准只在硬上界内生效，绝不改写上界（T5 #2）。
7. **看进度**：Team Tab 五区给出时间线、成员、治理（条件）、活动与 ledger（T13 #6）；零态不用一句「没有团队」了事，而是七个具名词（`29-remote-and-ui.md:269`）。
8. **收尾**：成员归档（`CREATED → RUNNING → SETTLED → ARCHIVED`，`26-lifecycle-and-control.md:9-57`），Team 级归档走 quiesce → SETTLE → ARCHIVE；数据仍在存储域里可查（`28-persistence-and-authority.md`）。

旅程的**验收口径**不是「跑通了」，而是第 5/6/8 步各自的终态可读、可审计、重启后仍成立（`11-gate-and-verdict-law.md`）。

## 7 四个产品承诺

**当前裁决（T13 #8）**：产品对用户承诺四件事，缺任一件都算产品缺陷而不是体验瑕疵：**正交**（装不装这层，普通 Agent 的核心交互不变）、**耐久身份**（团队与成员的身份不依赖进程内 registry，重启后仍指同一实体）、**可解释的拒绝**（任何被拒的调用都能说清是哪一层、哪条规则、哪个轴）、**无静默回退**（不可用 / 被拒 / 被抑制 / 已降级 / 结构错误必须分开说，绝不合并成一句失败）。

- 依据：20260829 UI `:102-109`（八条原则）；20260829 Architecture `:120-123`（耐久身份不依赖进程内 registry）；`docs/design/29-remote-and-ui.md:373`（Unavailable / Denied / Suppressed / Locked / Degraded / Action required / Structural error 七个不互替的说法，`DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2017-2063`）；拒绝必须点名轴与规则见 T5 #2。
- 决策日期与决策者：2026-08-29（正交、耐久、无静默回退），2026-11-02 起补「拒绝必须点名轴与规则」（T5 #2，owner）。
- 被取代：把「降级」与「拒绝」合并成一条错误提示的早期写法作废（同 `:2017-2063` 的七词判据）；「静默回退到不受治路径」在任何版本里都没有被允许过。

## 8 能力的对外形状

**当前裁决（T13 #9）**：团队能力面对外就是**十五个 `team_*` 工具**（十三份手写 spec + 两份同一工厂生成），共同必填参数是 `rootSessionId` 与 `requestToken`；「十五」来自代码的自我声明，**不是冻结闭集**——扩集必须同时更新工具表、验收矩阵与 `capabilities` 契约。

- 依据：`docs/design/22-capabilities-and-tool-io.md:12`（十三 + 两工厂）、`:181-196`（十五项来源与「不是冻结的十三」的自我声明，`tools.ts:1699-1714`、`:1683-1692`）、`:200-215`（工具表）。
- 决策日期与决策者：2026-08-29 基线（工具面成立），2026-11 多轮扩展（C1、归档轮、PR4 round 5）后由 owner 认可。
- 被取代：早期把工具集读成「冻结十三」的写法作废（`tools.ts:1683-1692` 自述扩集史）。

**当前裁决（T13 #10）**：模型不由 Team 提供。Team 只声明「用宿主的哪个路由 / 哪个 effort」，模型选择与 provider 路由属于宿主；因此**「换模型」不是本产品的功能项**，产品能承诺的只有「在同一路由上治理调用」。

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

## 10 证据边界

- 本篇的**产品骨架**（定位、不做清单、所有权、入口、Team Tab 五区、四承诺）落在 2026-08-29 的两份历史正本上；其中被更晚决策改写的只有 Team Tab 的五区成员这一处（实现轮改写，见 §5 的 T13 #6 行），其余各条**没有被任何更晚的决策显式废止**，因此今天仍是当前裁决（`AGENTS.md` §文档权威序 判定细节 2：沉默不是废止）。
- 本篇的**能力面与刷新模型**落在 2026-11 的实现轮与代码；这些是「设计已在代码里落地」的事实，不是新裁决，出处按 `path:line` 给出。
- 未取证：`New Team` 与 Team Tab 五区的**运行期**形态（截图 / DOM / E2E）没有进本卷证据；本篇只声明设计与代码锚点。`docs/design/29-remote-and-ui.md` 有呈现范围的详细读数。
- 已知滞后：`docs/STATUS.md` 的 dated 快照与 `dev/engineering/current-authority.json` 指针可能仍停在 alpha5 阶段文件，与本篇的「产品已到 trial 线」不一致；按 `AGENTS.md`，以指针解析结果 + 日志最新条目为准，本篇不复制阶段事实。
