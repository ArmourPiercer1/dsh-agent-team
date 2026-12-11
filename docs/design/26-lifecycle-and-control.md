# 26 生命周期与控制面

> 本篇承载 `04-decision-register.md` 的 26 条当前裁决：T3 #4–#6 / #9 / #17–#18 / #20、T7 #1–#12 / #15–#17、T9 #8；第 230 轮补入 3 条：T1 #13、T6 #11、T9 #9。T3 #21 是未合并的 PoC，按 `04` §0.2 判定细节 1 不构成裁决，只在 §6.6 作候选实现登记。按生命周期与控制面重排；逐主题台账是 04 的对应 T 行。`T6 #7`（受治 Member 预设的默认面）不归本篇，正主是 `12-delivery-and-release.md:121`。

本文件覆盖：`MemberInstance` 五态生命周期、工作单元生命周期与"结算"的确切含义、同步与异步委派差异、请求令牌纪律、控制请求状态机、审批面（治理干预）设计要求、失败与恢复分类，以及"动作 × 前置状态 × 后置状态 × 谁有权"总表。
不覆盖：权限判定公式（见 `25-single-call-permission.md`）、L0–L4 层级模型（见 `23-permission-layers.md`）、蓝图字段与权限表达式、成员驻留（residency）实现、UI 呈现。
本文件对每一处判断给出 `path:line` 锚点；未读到证据的地方不写结论。证据边界见末节。

## 1. 成员生命周期

成员生命周期是五态闭集：CREATED / RUNNING / SETTLED / ARCHIVED / DISPOSED。冻结状态图只承认 9 条有向边（`packages/domain/lifecycle/src/operations.ts:8-13`），操作词汇为 ADMIT_WORK / SETTLE / ARCHIVE / RESTORE / DISPOSE（`operations.ts:45-56`），状态值闭集与逐态注释在 `packages/contracts/src/dto/member-instance-record.ts:69-99`。

合法边由 `LIFECYCLE_OPERATION_RULES` 单点派生，25 个有序状态对中只放行 9 条（`operations.ts:93-98`、`:100-136`）。这 9 条是：CREATED→RUNNING、SETTLED→RUNNING（ADMIT_WORK）；RUNNING→SETTLED（SETTLE）；SETTLED→ARCHIVED（ARCHIVE）；ARCHIVED→SETTLED（RESTORE）；CREATED/RUNNING/SETTLED/ARCHIVED→DISPOSED（DISPOSE，四条）。凡不在此列的转向——包括 RUNNING→ARCHIVED、ARCHIVED→RUNNING、DISPOSED→任何——都不存在。非法边抛 `ILLEGAL_TRANSITION`，从 DISPOSED 出发一律抛 `TERMINAL_STATE`（`packages/domain/lifecycle/src/transitions.ts:97-118`）；终态判定只有 `state === DISPOSED`（`transitions.ts:54-56`）。除 FSM 外还有第二道闸：每个操作自带允许的来源状态集合，操作与来源不匹配同样拒绝（`transitions.ts:166-189`）。

生命周期状态与驻留是两个独立维度：SETTLED 的耐久实例可以失去 live Agent 驻留而不改变 lifecycle（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2184-2208`）。因此"没有活的 Agent"不是任何生命周期状态的定义。

### 1.1 CREATED

进入条件：成员身份、绑定与创建配置已耐久提交，但尚未进入第一个有效 work turn（Architecture `:2051-2053`）。可执行操作：ADMIT_WORK（→ RUNNING）、DISPOSE（→ DISPOSED）。退出条件：一次耐久准入把状态推到 RUNNING（`operations.ts:93`）。

创建不是状态转换：先有激活请求（来源只有 Human UI 或 Leader 显式两类，`packages/runtime/action-router/effects.ts:1136-1148`），激活结果必须回报 `activated`，然后才落 `member-activated` 事实并携带 instanceId / childSessionId / operationId / ledgerSequence（`effects.ts:1199-1211`）。激活失败时没有该事实，实例不进入可用集合。

失败态：CREATED 上的 SETTLE / ARCHIVE / RESTORE 都是非法边（`operations.ts:93-97`），拒绝发生在任何 live 效果之前；CREATED 直接 DISPOSE 是合法的（`operations.ts:97`），这是"创建后未使用即回收"的唯一路径。

### 1.2 RUNNING

进入条件：ADMIT_WORK 从 CREATED 或 SETTLED 迁入（Architecture §30.3 `:2152-2166`；`operations.ts:93`）。RUNNING 描述逻辑工作活动，不要求把每个底层 micro-step 变成生命周期转换（Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2055-2059`）。

可执行操作：SETTLE（当前被准入的工作结束）、DISPOSE、以及再次 ADMIT_WORK（同一成员上的叠加工作单元不要求重新走状态机：目标已是 RUNNING 时准入跳过转换，`effects.ts:1227-1249`）。ARCHIVE 在 RUNNING 上不是一条边，而是一个复合过程：quiesce → 提交 SETTLE → 提交 ARCHIVE（两次耐久写，`packages/runtime/lifecycle/archive.ts:14-17`）。

退出条件：结算写入 `RUNNING→SETTLED`。生产路径上唯一的结算写者是工作执行链，它在交付与活动区间关闭之后做 CAS 转换并写 `member-lifecycle-changed` 事实（`packages/runtime/action-router/work-execution.ts:6-13`）。

失败态：交付失败不产生业务结果，结算事实按 fail-closed 写入且不携带 `memberResult`（`work-execution.ts:108-119`）；此时控制面 `settled: true` 不蕴含 `succeeded`（`work-execution.ts:105-106`）。归档过程中 quiesce 失败则整过程以零耐久写中止，并保留驻留（`archive.ts:22-33`）。

### 1.3 SETTLED

进入条件：RUNNING 上写入 SETTLE（`operations.ts:94`）；或 RESTORE 从 ARCHIVED 回到此处（`operations.ts:96`）。可执行操作：ADMIT_WORK（新工作或续接）、ARCHIVE、DISPOSE。

SETTLED 保留 child Session、会话上下文、身份，允许后续 follow-up；live Agent 可能在也可能不在（Architecture `:2061-2071`）。驻留被回收后下一次工作走冷恢复再准入（Architecture `:2184-2208`），这条路径不产生额外的生命周期状态。

退出条件：ARCHIVE、DISPOSE 或被新工作重新推入 RUNNING。失败态：SETTLED 上的 RESTORE 非法（RESTORE 的来源只有 ARCHIVED，`operations.ts:96`）。

### 1.4 ARCHIVED

进入条件：ARCHIVE 只从 SETTLED 迁入，且必须先 quiesce 再耐久提交（Architecture §30.1 `:2103-2130`；`operations.ts:95`）。可执行操作：RESTORE（→ SETTLED）、DISPOSE（→ DISPOSED）。

归档保留 instanceId、成员史、child Session / transcript、上下文与恢复能力，默认 UI 可折叠但不可删除（Architecture `:2073-2085`）。归档过程在关闭准入之后、提交之前持有进程内准入关闭标记；该标记不是耐久状态，进程重启即失效（`packages/runtime/lifecycle/admission-state.ts:33-37`、`:107-121`）。**授权面与身份面同构**：instance-scoped grant 绑定的是 `MemberInstance` 身份，`RUNNING → ARCHIVED → RESTORE` 恢复的是**同一个** grant，只有 `DISPOSED` 才永久终止它的生效权威（append-only 历史可留作溯源，但不是权威）；因此归档丢的是"能不能产生新工作"，不是"曾经授过什么"（`docs/design/23-permission-layers.md:500`）。

退出条件：RESTORE 只恢复耐久可用性，回到 SETTLED，绝不直接回 RUNNING，也不调用模型、不发 prompt、不起 turn（Architecture §30.2 `:2132-2150`；`operations.ts:96`）。这条禁令有一个具名对象：**Restore 绝不复用宿主 `agents.resume`**（任务分包:1620 的实现要点原文「Restore 绝不 agents.resume」）——恢复是 Team 自己的耐久生命周期边，不是宿主 agent 生命周期的借用；走宿主 resume 会同时带回未经 Team 再准入的运行时实体与旧 turn 上下文，那正是「回到 RUNNING」的另一种写法。

失败态：归档期间的崩溃窗口不会产生中间态——若进程在 SETTLE 提交与 ARCHIVE 提交之间死亡，成员耐久停在 SETTLED，重试重新规划后只提交 ARCHIVE（`archive.ts:35-39`）。准入关闭期间的委派以 `LIFECYCLE_ADMISSION_CLOSED` 拒绝，错误消息点名关闭原因而非把故障说成策略拒绝（`admission-state.ts:62-82`）。

### 1.5 DISPOSED

进入条件：DISPOSE 可从 CREATED / RUNNING / SETTLED / ARCHIVED 任一非终态进入（`operations.ts:97`）。DISPOSED 是终态：不可恢复、不可接收新工作、不再被当作可恢复运行时实体，但历史 Session / Trajectory 与 Team 台账仍可读（Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2087-2097`）。它的两半必须一起读：**运行时实体被释放**（不再可恢复、不再接工作）与**历史仍可读**（Session / Trajectory / Team 台账）是同一动作的两个结果，不是取舍（任务分包:1620「Dispose 保历史」）。

可执行操作：无。任何从 DISPOSED 出发的转换在规则层就被拒（`transitions.ts:54-56`、`:103-107`）。失败态：对 DISPOSED 成员发起委派或归档都会被 `TERMINAL_STATE` 拒绝，这是设计内的终态语义，不是故障。

### 1.6 触发面与操作者身份的缺口

`team_archive_member` 是唯一进入生命周期的团队工具（`packages/tools/src/tools.ts:1343`），其描述写明 RUNNING 会先 SETTLE 再 ARCHIVE、CREATED / ARCHIVED / DISPOSED 在产生任何 live 效果前被拒、以及只有 Leader 可调用（`tools.ts:1341-1379`）。RESTORE 与 DISPOSE 在运行时侧是完备服务（`packages/runtime/lifecycle/types.ts:370-377`），但没有任何工具注册它们——"FSM 是完备的，触发点不完备"在实现面上仍然成立，记为【实现空白】：无工具入口的 RESTORE / DISPOSE 只能由内部调用方触及。实现进度与缺陷状态见 `40-implementation-status.md`、`41-audit-findings.md`。

【设计空白】冻结架构规定了 archive / restore / dispose 的过程与语义，却没有规定"谁有权发起 restore 与 dispose"：§30.2 与 §30.4 只描述步骤与禁止项（Architecture `:2132-2150`、`:2168-2180`），全章未出现操作者身份字段或授权层级。归档的操作者由工具层自行限定为 Leader（`tools.ts:1341-1379`），恢复与销毁没有对应限定可引用。

### 1.7 Resume（恢复）语义

Resume 的触发只有一个：真正有新的 work 被 admitted（Architecture §30.3 `:2152`、`:2154`）。状态迁移固定为 `SETTLED → ensure child Agent residency (resume if cold) → deliver/admit work → RUNNING`（`:2156-2164`）。

- **恢复不是重新创建**：Resume 在既有成员上执行 `ensure child Agent residency (resume if cold)`，迁移对象仍是同一个成员，不新建成员实例或新 Agent 身份（`:2156-2164` 的迁移序列不含创建步骤；`:2159`、`:2166`）。
- **恢复不重置权限代次**：Resume 的完整迁移序列只有 `ensure child Agent residency`、`deliver/admit work`、`RUNNING` 三步，该序列不含权限代次或有效策略重建（`:2156-2164`）。
- **恢复后身份与工作区按耐久事实重建并重新校验**：cold residency 按成员既有身份重建，新 work 必须重新走 `deliver/admit work` 才进入 `RUNNING`（`:2159`、`:2161`、`:2163`）。

被取代：无。

## 2. 工作单元生命周期与"结算"的确切含义

### 2.1 工作单元的身份

工作单元的身份是 `(rootSessionId, requestToken)`，不是生命周期转换（`packages/runtime/work-completion-notification/types.ts:6-9`）。一个成员可以同时承载多个重叠的工作单元，因此"成员 RUNNING"不说明有几件工作在进行（`work-execution.ts:61-75`）。这与"每个成员一个当前工作"的直觉不同，也是 collect 以 token 为参数的原因。

一次委派分为三段：Admission（耐久准入与 `team-work-admitted` 事实）、Delivery / Execution、Settlement（`work-execution.ts:6-13`）。三段之间不是同一把锁：准入与结算分属不同的锁阶段，交付在两者之间（`work-execution.ts:15-59`；协调面单一 promise 链与三段锁域的说明见 `packages/runtime/coordination/index.ts:40-53`）。

### 2.2 "结算"必须拆成三件事

**(a) 耐久成员状态 SETTLE。** 即 `RUNNING → SETTLED` 这一次状态写入，附带 `member-lifecycle-changed` 事实且 `to: 'SETTLED'`。生产路径上只有一个写者：`settleAdmittedWork`，它在活动区间关闭之后执行 CAS 转换（`work-execution.ts:6-13`）。它是"成员当前没有在办工作"的耐久陈述。

**(b) 结算事实（settlement fact）。** 与状态写入配套的耐久事实，可携带已持久化的 `memberResult`（`work-execution.ts:108-119`）。业务终态 `succeeded | failed | unavailable` 只能从这份持久化结果读出，`settled: true` 单独从不映射为业务状态（`work-execution.ts:945-972`）。控制面的 settled 与业务的成功是两件事，代码注释明确写"settled 从不蕴含 succeeded"（`work-execution.ts:105-106`）。

**(c) 完成通知。** `[team-work-settled requestToken=<token>]` 是唤醒提示，不是结算事实、不是账本、不承载结果：渲染器是纯函数、无裁决权、不写状态、不留台账（`packages/runtime/work-completion-notification/notification.ts:1-21`），正文只指向 `team_collect` 与目标成员（`notification.ts:56-76`），摘要上界 512（`notification.ts:32`）。

不要把这三件事混成一个"结算"事件：状态是耐久权威，事实是结果载体，通知只是一次尽力唤醒。

结算不是可自由裁量的动作。没有任何团队工具能直接写 SETTLE：工具面覆盖成员列举、模板列举、配置检查、创建、委派、续接、收集、消息、上报、控制请求、裁决、待决列举与归档（`tools.ts:532-1379`），其中没有 SETTLE，SETTLE 由工作链在交付结束、活动区间关闭之后自己执行（`work-execution.ts:6-13`）。这意味着"成员停在 RUNNING"只有两种解释：工作确实还在进行，或者工作链在没有写入结算事实的情况下中断了——后者用同一 token 重新委派会续跑（`work-execution.ts:77-89`），而不是把成员永久钉在 RUNNING。

结算的顺序也是契约的一部分：先关闭活动区间，再做状态的 CAS 转换，最后让结算事实携带结果（`work-execution.ts:6-13`、`:108-119`）。反过来做会让"SETTLED 却没有结果"和"有结果却仍 RUNNING"这两种中间态可被外部读到。

另有一个同名不同义的模块必须排除：`packages/runtime/settlement/index.ts` 处理的是派发结算（dispatch settlement），文件头直接写明"未接入任何生产路径，今天没有任何模块 import 它"（`packages/runtime/settlement/index.ts:1-10`）。本文件所说的"结算"不含该模块。

### 2.3 采样工作时序时的两种读态与一组诊断码

`team_collect` 的描述只区分两种读数：`running` 与终态 `memberResult`（`packages/tools/src/tools.ts:809-810`），参数是 1..64 个 requestTokens（`tools.ts:819-838`），实现为 `WORK_STATUS` 动作（`tools.ts:839-846`）：

1. **进行中**：`running`。工作仍在内，或执行链在结算前崩溃——后者用同一 token 重新委派会 RESUME 而不是重做（`.agents/skills/team-leader-operations/SKILL.md:81-84`）。
2. **业务终态**：`succeeded | failed | unavailable`，只从结算事实的持久化 `memberResult` 读出（`work-execution.ts:945-972`）。
3. **诊断码而不是第三种读态**：终态取值 `unavailable` 的伴随码有封闭三个 `WORK_TOKEN_UNKNOWN` / `WORK_RESULT_NOT_PERSISTED` / `WORK_DELIVERY_FAILED`（`work-execution.ts:939-943`）；第三个码表示交付失败导致的 fail-closed 结算（`workOutcome: 'delivery-failed'`），是交付故障而不是业务结果。

`scanWorkStatus` 是纯读：不写、不投递、不碰活对象（`work-execution.ts:945-972`）。issue #871 之后它额外接受一个可选的存活探针，探针缺省时报"无存活信息"而不是编造一个（`work-execution.ts:958-969`）。

读不到不等于没发生，有三种读不到必须区分：令牌从未被准入、结算事实早于结果持久化、以及 Root 的初始工作事实被扫描器有意跳过（`work-execution.ts:928-936` 的 TCM-M3 说明）。第三种是设计选择而不是缺失——Root 的初始工作不混入成员工作 collect 的范畴（`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md:848-867`）。把这三者都读成"没有结果"就会把一次设计内的排除当成故障。

## 3. 同步与异步委派

### 3.1 语义的设计出处

【历史缺口】冻结 Architecture 的 §23–§31 通篇不含同步 / 异步委派语义：§23 只分协调事实与第一人称事实（`:1726-1783`），§24 只讲消息地址与投递（`:1786-1819`），§25 只讲控制与裁决（`:1821-1867`），§29–§31 只讲状态机、归档与驻留（`:2026-2208`）。当期裁决出处是 issue #1 修复计划的 CCR-2 / CCR-3 / CCR-4 与 2026-09-27 用户裁决（`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md:204-267`；`dev/agent-workflow/SESSION_ROUTER_LOG.md:4053-4056`）；冻结 Architecture 未收该语义。

该计划自身的 CCR-1 写"默认仍为 sync"（同文件 `:184-202`），而模型面的默认已被 2026-09-27 的用户裁决改为异步：缺省 `async` 参数即异步，只有显式 `async: false` 才走同步路径（`packages/tools/src/tools.ts:714-717`，紧邻注释写明"supersedes CCR-1 on the model surface"）。两处结论相反，并存如下，不做调和：

- 计划 CCR-1：`execution omitted → sync`（`dsh-agent-team-issue-1-async-delegation-repair-plan.md:186-188`）。
- 工具层：`args['async'] === false ? 'sync' : 'async'`，即缺省异步（`tools.ts:714-717`）。

### 3.2 同步语义

调用者的信号进入 Phase B，取消语义沿用当前实现（计划 CCR-4 `:253-260`）。工具结果直接包含 `memberResult`，调用者等待结算后一次性拿到结果（CCR-1 `:186-202`）。同步工作不产生完成通知：完成通告只为耐久终态结算过的异步工作发出（`docs/plans/finished/PR21_work_completion_wakeup_final_fix_guide.md:697-698`）。

### 3.3 异步语义

异步在耐久准入成功之后立即返回收据，把 Phase B / C 脱离调用者 turn（CCR-2 `:204-235`）。收据至少包含 `requestToken`、目标成员身份、`workStatus: 'admitted'`、`settled: false`；不得虚构尚未发生的完成 / 结果字段（同处；收据形状以工具描述为准，见 `packages/tools/src/tools.ts:744-748`、`:806-810`，会话层描述见 `.agents/skills/team-leader-operations/SKILL.md:72-86`）。

所有权在收据返回后转移给 Team runtime：调用者 turn 的 abort 不得取消后台成员工作（CCR-4 `:249-267`）。路由层按此分流——异步分支以 `staged.complete(undefined)` 结束调用、把任务登记进在场集合、在 fulfill 与 reject 两条路径上都注销并触发终态通知，通知本身从不进入在场集合，通知故障被吞掉（`packages/runtime/action-router/router.ts:1266-1344`）；同步分支把调用者信号接进 Phase B（`router.ts:1339-1341`）。

异步结果只通过 collect 读取（CCR-3 `:237-247`），因为收据里没有结果。完成通知只在耐久终态结算之后发出：通知函数重新扫描耐久状态，只有存在 `settledSequence` 才投递（`router.ts:115-137`）。

### 3.4 两种模式共享的不变量

同一 token 的重放语义与模式无关：已存在 SETTLED 事实则整链重放、零写入；只有准入事实则从断点续跑；两者都没有则完整执行（`work-execution.ts:77-89`）。重放的结果形态是 `status: 'unavailable'` 加 `error.code: 'WORK_REPLAYED'`（`work-execution.ts:91-106`），而不是重复一次副作用。

### 3.5 异步调用者看到的失败面

异步收据一去不返，所以失败必须从耐久读里看出来，而不是从返回值里看出来。三条路径：后台链在结算前失败或崩溃，下一次读取仍是 `running`（`.agents/skills/team-leader-operations/SKILL.md:81-84`）；链在结算前被中止，同 token 重新委派续跑（`work-execution.ts:77-89`）；结算完成但交付失败，读到 `unavailable` 加 `WORK_DELIVERY_FAILED`（`work-execution.ts:939-942`）。

通知不是失败通道：它只在耐久终态结算之后触发一次，并且在 fulfill 与 reject 两条路径上都会触发（`router.ts:1266-1344` 的注销块），故障被吞掉。因此"没收到通知"既可能是没结算，也可能是没送到——两种情况都只能回到 collect 判定（§2.3）。

`context` 的默认值是 `persistent`：同一 instance 后续 work 继续同一个 child Session，禁止静默换 Session。
`fresh_per_delegation` 是实例创建策略，不是同一实例的上下文切换开关；混写会得到「同一 instance 被换掉会话」这种不存在的状态。
（`04` §2 `T1 #13` 行出处：冻结 Architecture `:830-885`）

## 4. 请求令牌纪律

令牌同时是控制关联与工作单元身份：每个新操作必须用新令牌；只有同一操作在瞬时失败后重试才复用原令牌；同一令牌重放被当成同一次准入的续接或重放（`.agents/skills/team-leader-operations/SKILL.md:20-32`）。把令牌用于不同操作会被寻址拒绝（同处，`ACTION_ADDRESSING_REJECTED`）。

三个必守点：

1. **新工作 = 新令牌。** 令牌是工作单元身份（`packages/runtime/work-completion-notification/types.ts:6-9`），复用即声明"这是同一件工作"，会走重放或续接而不是新准入（`work-execution.ts:77-89`）。
2. **重试 = 原令牌。** 瞬时失败的同一操作沿用原令牌，才能命中"零写入重放"或"断点续接"分支（`work-execution.ts:77-89`）。
3. **控制请求的令牌是关联，不是裁决。** 控制请求以作用域身份幂等，令牌用于把请求、通知与后续读取关联起来（`packages/tools/src/tools.ts:997-998`、`:1034-1045`），它不投票、不授权、不预占结果。

读取侧一次最多 64 个令牌（`tools.ts:819-838`）。集合很小，因此实现按每 root 一遍台账扫描（`work-execution.ts:945-972`），这不是性能契约，只是当前实现事实。

令牌不承载身份、不承载权限：调用者由请求里的 caller 字段单独给出，令牌只解决"这是哪一件工作 / 哪一次请求"（`tools.ts:718-730` 的请求形状里 `requestToken` 与 `caller` 是两个独立字段）。因此伪造或复用令牌不会提升任何权限——最坏结果是撞上别人的工作单元并被重放保护挡回（`work-execution.ts:77-89`），而权限判定在准入与守卫两处各看自己的依据（`tools.ts:997-998` 的执行者不得自裁一条，层定义见 `23-permission-layers.md`）。

## 5. 控制请求状态机

### 5.1 三套状态词汇不得混用

- **耐久请求行状态**：`pending | decided | abandoned`（`packages/runtime/control/types.ts:1715`）。
- **审批案状态**：`open | decided | abandoned`（`types.ts:562`）。
- **裁决值**：`allow | deny | stale-denied`（`types.ts:210-223`），闭集，三个值。

升级不是第四个裁决值。升级是本 leg 的终局拒绝（reason `escalated`）加一条只追加的 leg 结果，再加一个后继 leg（alpha4 规范 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:495-499`；`types.ts:329-337` 的传递阶梯、`types.ts:415-427` 的 leg 终局原因）。正因如此，等待方在本 leg 关闭时得到的是一个 deny 而不是永远挂起（同规范 `:495-499`）。

### 5.2 发起（request）

发起者是"被拦下的那次调用"或"想申请 Team 内变更的一方"。执行者不得裁决自己的操作，工具描述把这一点写在结尾一句——"the executor never decides its own operation"（`tools.ts:997-998`）。请求种类是闭集（`types.ts:164-171`），可决角色也是闭集（`types.ts:194-198`）。

概念上一条请求至少有这些字段：请求身份、根会话身份、请求者实例身份、种类、目标权威、被请求操作的摘要或载荷引用、创建时刻、状态、关联（Architecture §25.2 `:1835-1849`）。其中"目标权威"是这条 leg 的权限地板而不是裁决结果，它回答"最低由谁可签"，不回答"会不会被批准"（§5.3）。"被请求操作的摘要或载荷引用"意味着请求本身不是授权凭证：它携带的是描述与引用，真正的执行仍要在消费点重新过守卫（Architecture §25.3 `:1851-1862`）。

路由决定这条请求落在谁面前：只有蓝图开启评审路由、且宿主选择了评审面时，普通工具 ask 才会开出一个带 leg 的案，leg 指派给 Officer。**「Officer 不可用」是三态判据，`whenOfficerUnavailable` 只对第一态生效**：其一 **Unavailable**——耐久历史证明该 `officerTemplateId` 曾被合法创建，且当前 member row 生命周期 ∈ {`ARCHIVED`, `DISPOSED`}（或 row 缺失但历史记录仍在），此时按蓝图的 `hold` / `leader` 策略处理；其二 **配置/准入故障**——没有该 Officer 的合法创建记录、同时存在多个活跃同模板实例、或 templateId 不匹配，一律失败关闭为 hold，**不得任选实例，也不得按 Unavailable 自动转交**，这正是"从未被准入过的 Officer 无条件 hold"；其三 **未确认可用性**——crash、无 live agent、正在恢复、暂时不可达等不能证明耐久终态的情况，一律 hold 并带原因 `officer-availability-unconfirmed`，与正常 Busy 不同但**本轮都不自动触发 Leader 接管**（三态全文见 `docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:214-217`；面级口径 `SKILL.md:143-156`）。hold 是通知：只写一条耐久事实并告知 Leader，不授予也不拒绝任何东西（同处）。

零可审 leg 的案不允许停在"假 pending"：终局在一次事务里写出生即终局的 leg 与拒绝（`packages/runtime/control/service.ts:5683-5700`）。请求行以 `status: 'pending'` 耐久落库（`service.ts:2821-2839`）；Leader 的存活通知在锁释放之后发出，属于 liveness 语义，失败不回滚、不伪造裁决（`service.ts:2856-2898`）。

### 5.3 裁决（resolve）

**谁能签。** 请求行上的 `reviewAuthority` 是这条 leg 的权限地板，不是"必须由 Leader 决定"的指令；被唤醒的 Officer 或其上的 Leader 都可以裁决，先到者赢，后来者得到 `CONTROL_REQUEST_DECIDED`（`SKILL.md:163-169`）。代码在权限包络之前先判案与 leg 的权威（`service.ts:3248-3304`），并拒绝在更早的 leg 上动手（`service.ts:3305-3321`）；被移交的 leg 不可由原 Officer 裁决（`types.ts:190-193`）。

**裁决的四种审阅动作**：allow / deny / escalate / handoff（`tools.ts:1054-1056`）。allow 对这一精确作用域授权恰好一次，由最后一公里守卫在函数体之前消费，不存在长期授权（`SKILL.md:197-201`）；deny 是终态拒绝（`alpha4-permission-governance-spec.md:450-456`）；escalate 关闭本 leg 并上移（`alpha4-permission-governance-spec.md:495-499`）；handoff 把 Leader leg 转给 Leader 本人，原 Officer 失去该案的签署权（`SKILL.md:206-207`）。

**裁决落层的边界。** 裁决改变的是 Team 自有的准入与自治（L1 / L2 / L3），不改变租户硬界；它落在 L0–L4 的哪一层、为什么，层定义见 `23-permission-layers.md`，判定公式见 `25-single-call-permission.md`，本文件都不重述。两条硬边界：裁决本身不等同于工具执行（Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1851-1862`），且任何 Team 侧裁决都不能绕过外部硬策略——最终操作仍必须通过宿主的外部硬守卫（Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1864-1866`）。**所以"最终权威"是两层，不是一个**：**裁决权威**回答"这条 leg 由谁签"——被唤醒的 Officer 或其上的 Leader，先到者赢，`reviewAuthority` 只是权限地板；**执行权威**回答"这次操作能不能真的发生"——永远在宿主外部硬守卫手里，Team 内不存在能覆盖它的裁决。两层不可互相替代：Team 内批了不等于能执行，宿主放行也不等于 Team 已批准（两者都成立才发生效果，缺任一即不发生）。**拒绝也不可被外来同意反转**：Team 或 Domain 已给出的拒绝是该次调用的终态，Core/Host 侧的同意、以及更早 `tools/pre-execute` listener 提前返回的 allow，都不能把它翻成执行；终局的拒绝不再向上游 lane 征询第二次意见（`docs/plans/memo/alpha5-tool-io-governance/P0-independent-adapter-poc-implementation-guide.md:51` 的 INV-3、`docs/design/25-single-call-permission.md:149`、`docs/design/27-execution-plane.md:334`）。本条约束的是跨平面的同意，不是 Team 自有值层内部的放宽——后者按 `docs/design/22-capabilities-and-tool-io.md:145` 的升序规则求解，与外部同意是两条通道；反方向（Team 裁决不能越过外部硬策略）见 `docs/design/23-permission-layers.md:460`。

**裁决时的陈旧判定。** 裁决过程中目标已陈旧则写耐久 `stale-denied` 再抛错（`packages/runtime/control/errors.ts:94`）；外部策略拒绝同样先写耐久 deny（reason `external-policy`）再抛（`errors.ts:104`）；顺序是"先落耐久事实，再向调用者报错"，因此崩溃不会留下悬空的允许。

### 5.4 列出待决（list pending）

`team_list_pending_control` 是调用者作用域的只读投影，耐久来源有两条：当前 leg 上的开放案，以及没有案的老式 pending 行；按 `requestSequence` 排序；被放弃的请求刻意不出现；Leader 视角额外返回 `recentDecisions`（最近 `decisionHistoryLimit` = 10 条耐久裁决，含 decision、decider、decidedAt、decisionSequence 与案 / leg 标识）（`tools.ts:1141-1199`、`:1313-1319`，`SKILL.md:170-174`、`:213-214`）。

读与判分离：投影函数只读、不持有权威，非加锁读的孪生版本明确写明"不得由它派生任何裁决"（`service.ts:3739-3766`、`:3775-3793`）。因此在列表里看到什么，不等于有权决定什么。

### 5.5 状态机

```text
           发起 request
                │
                ▼
        ┌── pending ──────────────┐
        │      │        │         │
     allow    deny   escalate  abandon
        │      │        │         │
        ▼      ▼        ▼         ▼
    decided decided  本 leg 关闭  abandoned
   (一次性) (终态)   + 后继 leg   (终态)
```

| 迁移 | 触发者 | 耐久后果 |
| --- | --- | --- |
| − → pending | 发起者 | 请求行 pending；可选案件与 leg |
| pending → decided(allow) | 当前 leg 裁决者 | 允许事实；一次性消费 |
| pending → decided(deny) | 当前 leg 裁决者 | 终态拒绝事实 |
| pending → 本 leg deny(escalated) | 当前 leg 裁决者 | leg 结果 + 后继 leg |
| 当前 leg → 后继 leg | 裁决者 escalate | 案仍在，等待随之后继 |
| pending → pending（换 leg） | 当前 Officer handoff | leg 转 Leader；原 Officer 无权 |
| pending → abandoned | Stop / 调用取消 | 放弃事实；后续裁决被拒 |

每一行的字段级锚点见 5.2–5.4 各段；本表只固定迁移形态与责任方，不重复字段定义。

### 5.6 控制请求与生命周期的交叉

两条线会互相踩到，方向必须说清。

**待决请求会挡住归档。** `team_archive_member` 先 quiesce、再提交耐久状态；若该成员上有待决的控制请求，归档被 `blocked` 挡住而不是强行推进（`.agents/skills/team-leader-operations/SKILL.md:242-245`）。也就是说，存在待决请求时归档不会推进到耐久提交，两者在同一成员上互斥。

**已归档的成员会让在途目标失效。** 目标过期是守卫的独立原因，归档即挂起（`types.ts:1891`）；已经写下的 allow 在该目标上不再可消费。这不是双重拒绝，而是"允许是真的、被允许的那次调用已不存在"（`types.ts:1913-1920` 的同一推理）。

**Stop 同时作用于两条线。** 它既中止在途执行，又耐久放弃等待中的审批（§6.4，`.agents/skills/team-leader-operations/SKILL.md:208-212`），因此不存在"执行停了但请求还悬着"的合法状态。

## 6. 审批面（治理干预）设计要求

### 6.1 挂起调用的恢复语义

设计要求：裁决必须耐久、按实例寻址、且能在重连或冷投影之后恢复（Architecture `:1851-1862`）。"恢复"指的是裁决不随进程或连接丢失——裁决已写入，重新读到的就是它。

【实现空白】设计要求的"重连后可恢复"在数据层成立（裁决耐久、按实例寻址），在等待层不成立：实现面只有发起进程内的轮询等待，默认间隔 250 毫秒（`service.ts:357`），裁决出现即返回（`service.ts:4714-4879`），没有耐久等待者调度器，也没有跨进程续接（`service.ts:4695-4703`）。实现进度与缺陷状态见 `40-implementation-status.md`、`41-audit-findings.md`，此处不展开。

等待被打断时的行为是有规定的：内联请求在放弃时先写耐久 `abandoned`（reason `wait-aborted`），已守卫或已不存在的请求保持不动（`service.ts:4705-4751`、`:4728-4751`）。

### 6.2 审批面的读模型约束

干预投影是非权威读模型：它是耐久行上的派生视图，从不是权威来源，写路径不咨询它（`packages/runtime/intervention/types.ts:1-30`）。这条约束是结构性的——一个 lane 卫生守卫禁止评估器、权威内核、控制服务与操作守卫向 `intervention/**` 建立 import 边，所以投影字段连"被误用"的路径都不存在（同处）。

投影必须区分的几件事：

- `wait-for-response` 与 `informational`：前者是"某位审阅者被期待行动"的状态，而没有任何可能审阅者的案不得停在该状态，必须在同步终止后以 `informational` 呈现（`types.ts:70-90`）。
- `authority-unavailable` 是终局状态：该项为 informational、没有合法动作、从不计入待决（`types.ts:95-110`）。
- 没有 `abandoned` 状态：被放弃的 leg 意味着它为之存在的调用已经消失，投影用 `stale` 表达，映射只在一处记录（`types.ts:90-93`，状态词表见 `:95-110`）。
- 被扣住的东西要显式：块作用域可以是配置操作、操作指纹、主体新工作或团队新工作，`null` 表示没有活的扣留（`types.ts:116-141`）。
- 可执行动作是 allow / deny / escalate，且 escalate 是审阅者动作、从不是耐久裁决值（`types.ts:142-160`）。

### 6.3 通知账本的职责归属

"通知账本"这个对象在设计里不存在，主要由三个耐久位置承担其职责，通知通道只负责唤醒：

1. **耐久台账。** 协调事实进 Team ledger（Architecture §23.1 `:1737-1751`）。
2. **按 token 的业务结果。** 由结算事实的持久化 `memberResult` 承担（`work-execution.ts:108-119`）。
3. **按作用域的待决与历史裁决。** 由控制请求行、案与 leg 行、以及 `recentDecisions` 承担（`tools.ts:1141-1199`）。

通知通道本身被刻意做成无状态：投递端口是一次尽力唤醒，没有重投、没有确认、没有重试（`packages/runtime/work-completion-notification/types.ts:53-68`）；通知只带最小元数据，耐久结果留在 collect（`types.ts:10-12`）；目标联合当前只有 Leader 一项（`types.ts:20-33`）。幂等来自"重复通知指同一个请求"，不来自账本（`SKILL.md:157-159`）。同一无状态假设覆盖控制请求的崩溃窗口，但**按触发条件分成两种终态，不得合并成一句**。第一类：`ACCEPTED`-but-not-`CLAIMED` 的请求在重启后**仍可裁决**——2026-11-12 在同一构造上做两次 fresh-`DSH_HOME` 真机复测，观测到 wake intent 行 `1 → 0 → 0`、重启后被 claim 的唤醒回合 **0** 个、`control-request-recorded` 行仍在且既无裁决也无放弃、`pendingControlCount: 1`，boot-root 操作者 principal 的 `team.resolveControl` allow 被接受（`status: 200`、`control-decision-recorded allow`、零消费、零执行、无重复）。第二类：**裁决已落库（allow）而调用在消费前死亡**的请求，由重启时的启动结算以 `control-request-abandoned`（reason `invocation-abandoned`）终结——零消费、零执行、不复活，操作者按 runbook 重发。两类的共同承诺：**每一个被接受的审批唤醒要么被投递、要么可裁决、要么以带类型的 `control-request-abandoned` 事实终结并给出操作者可见的重发路径**；没有静默丢失，也不存在自动重投或自动重放，本面仍是 opt-in experimental（`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:379-398`（该节同时给出两次真机复测的证据目录与逐字段比对））。被取代的版本：2026-11-09 D11「未领取窗口的终态一律是放弃该请求、不留在 pending 列表」——那是裁决当时的机制描述，2026-11-12 的复测把它改写为「终态可裁决、放弃换触发条件」（`docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:110-114`）。

唤醒的来源契约是既有信封族，不是新总线：`[team-work-settled requestToken=…]` 属于已存在的引导信封之一，文档明令不要新增通用通知总线（`PR21_work_completion_wakeup_final_fix_guide.md:56-83`）。

【设计空白】没有任何设计文档定义"通知账本"应记录什么、保留多久、由谁裁剪。上面三点是现存实现承担该职责的方式，不是设计规定的账本语义。

### 6.4 超时与取消边界

**超时。** 设计给的是一条有限正数配置，缺省 600000 毫秒，并且"超时只停止等待，永不裁决、永不消费"（`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:177-178`）。本仓的代码面只有校验：配置项 `alpha6WaitTimeoutMs` 被检查为有限正数，非法时报 `TEAM_PLUGIN_CONFIG_INVALID` / `alpha6-wait-timeout-invalid`（`packages/runtime/src/plugin/vnext/root.ts:3295-3302`，2026-12-08 复核），字段在配置类型里声明（`packages/runtime/src/plugin/types.ts:251`）；本仓 源码内没有该值的消费点。

**源对源冲突。** `dev/agent-workflow/evidence/a6-acceptance-20261105/timeout-and-queue.md:6-22` 记录该值已有消费点：`PaControlBridgeDeps.waitTimeoutMs` 由宿主插件里的 `pa-control-bridge.ts` 第 539 行承担，并有真机 `A6-19` / `A6-20` 证据（有界等待后请求仍 pending、零消费、迟到 allow 被 fail-closed 为 deny）。该证据文件自标 HEAD `1e50d55fc`，与本仓不同，且本仓内不存在 `pa-control-bridge.ts`。两份源就此并列：本仓代码无消费点，证据树有消费点；哪一份代表产品当前态不在本文裁定范围。

【实现空白】设计规定了超时语义；在本仓的代码面，受控等待没有超时生效点。实现进度与缺陷状态见 `40-implementation-status.md`、`41-audit-findings.md`，此处不展开。

**取消。** Stop 是操作者的打断，不是团队工具（没有 `team_stop`）：被取消的调用在函数体之前以 `ADMISSION_STOPPED` 拒绝；在执行中的调用被中止，结算事实记录停止阶段（`stops[]`，终态 `CANCELLED`）；正在等待的审批被耐久放弃（`control-request-abandoned`），此后永不变成 allow；Stop 不是回滚，已执行的效果保留（`SKILL.md:208-212`）。

取消与裁决的先后是有明确规则的：放弃压过更早的耐久 allow——放弃记录之后再来裁决会得到 `CONTROL_REQUEST_ABANDONED`（`types.ts:1788-1808`）。守卫消费点上的取消是执行生命周期事件而不是审阅者的裁决：耐久 allow 保持原样、零消费、不写 `control-allow-consumed`、函数体不执行，请求以普通终局 `control-request-abandoned`（reason `invocation-cancelled-before-consumption`）关闭（`types.ts:1949-1963`）。

Stop 的表示要先说清属地：它是 Preview 语义，不是最终 release 契约。
且存在会话级与成员级两个不同入口，不得混为一个；两个入口各自的保证边界见本节上文。
（`docs/PREVIEW-STOP-SEMANTICS.md:6`）

### 6.5 审批面的最小要求清单

以下十条是从前四节收敛出的、任何实现都必须满足的面：少一条就不是同一个审批面。

1. 裁决耐久、按实例寻址、可在重连或冷投影后恢复（Architecture `:1851-1862`）。
2. 决定本身不等同于执行，真正的操作仍留在执行者的第一人称会话里记录（同上）。
3. 任何 Team 侧裁决都不能绕过外部硬策略（Architecture `:1864-1866`）。
4. `reviewAuthority` 是地板而不是指令；同一 leg 上先到者赢，后来者被拒（`SKILL.md:163-169`）。
5. 没有可能审阅者的案不得停在待决，必须同步终止并如实呈现（`types.ts:70-90`、`service.ts:5683-5700`）。
6. hold 只是通知：写一条耐久事实、告知 Leader，不授予也不拒绝（`SKILL.md:143-156`）。
7. allow 精确到作用域、只消费一次、消费点在函数体之前（`SKILL.md:197-201`）。
8. deny 是终态；escalate 是审阅者动作而不是第四个裁决值（`alpha4-permission-governance-spec.md:450-456`、`:495-499`）。
9. 放弃压过更早的 allow（`types.ts:1788-1808`）。
10. 投影只读且非权威，写路径不得咨询它（`packages/runtime/intervention/types.ts:1-30`）。

第 5 条与第 10 条容易被当作"体验问题"降级，其实都是安全条件：一个永远等不到答案的待决项会让调用者永久挂起，而一个可从投影反推的裁决路径会让读模型变成权威。

### 6.6 复核能力：四个概念、归属规则与候选实现

评审授权拆成四个概念，禁止合并成一个「决策者字段」：Principal、ReviewRoutingDecision、ReviewCapability、DecisionCapabilityEvidence；单一静态策略源是 `reviewRouting`（`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md` §2 D1/D2，2026-11-03 owner）。

审批权威按 scope 归属，不由「审阅者是谁」的角色标签推断；reviewer 与 reviewed 必须是不同实例，leg 转移后原 Officer 失去权威（同卷 `:34-44`，2026-11-13 后继注记）。被取代的是「member 永不是 resolver」这一绝对表述：禁止的是执行者自裁，裁决权按 case/leg 归属（`docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md:42-58`@2026-11-13）。

Officer 的可委托范围是封闭的：Human 专属要求、Team 调度/管理/权限治理、持久权限变更、Officer 自身 ask、显式 Leader 例外都不在可委托范围内；一次性 Grant/Guard 与 Member/Tool I/O 硬上界始终单独生效，审批不扩张权限（同卷 `:57`，2026-11-03 owner）。

【非裁决 · 候选实现】`evaluateReviewCapability()` 这个「由唯一纯函数铸出复核能力」的形状来自未合并的 PoC（`docs/plans/issue-fix/alpha6-pr5-assigned-officer-evaluator-migration.md:1-281`，该文件 `:3-4` 自述 "design + proof-of-concept … Not merged, not pushed, not a gate claim"）。因此它不是当期裁决，登记表按「未合并 PoC 不构成裁决」记账（`docs/design/04-decision-register.md:132`）；本卷只写设计要求（四概念 + 按 scope 归属），不把该函数名写成产品面义务，也不禁止未来用别的形状实现同一能力。


### 6.7 Stop 的保证边界与窄取消栅栏

两条当期裁决必须一起读，否则会把 Stop 读成"点下即停"。一、A6-STOP-FENCE（owner 裁决 **A**，2026-11-09，`docs/design/04-decision-register.md:229`）：在**最后一次消费边界**设窄取消栅栏，并**披露**残余窗口；裁决 B（只披露、不设栅栏）与 C（逐调用耐久 Stop 状态）**明确不实现**——不得事后把 B/C 当作"更彻底的方案"重新提出。二、Stop 的保证是「durable `pause` 被确认之后不再有 continuation（无新 round、无新 model request）」，**不是**「点下按钮之后不再有执行」；两者之间有一个毫秒级窗口，窗口内可能已有一条工具调用开始，该窗口已实测并披露（2026-11-16 Preview 契约冻结，`docs/design/04-decision-register.md:230`、`docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:159-166`；栅栏实现与 9 条 host-free 用例见 `dev/agent-workflow/evidence/a6-stop-fence/README.md:5-16`）。

作用域同样是裁决而不是实现细节：Stop **只停目标 Member**，不级联；停 Leader 的当前回合不会停已委派的异步工作；Stop ≠ Archive（`PREVIEW-CONTRACT-2026-11-16.md:168-174`）。结果收集不承诺补写未落盘的结果，中断的调用按 outcome unknown 呈现（`:176-180`）。

## 7. 失败与恢复分类

三类，判据是"同一 token 再试一次会不会得到不同结果"。

### 7.1 终态（重试无意义，必须换问题）

| 失败 | 判据锚点 |
| --- | --- |
| 请求已裁决 / 已放弃 | `errors.ts:68`、`:78` |
| 裁决时目标陈旧（已写耐久 stale-denied） | `errors.ts:94` |
| 外部策略拒绝（已写耐久 deny） | `errors.ts:104` |
| 守卫：no-request / abandoned / allow 已消费 / 作用域不匹配 | `types.ts:1868`、`:1882`、`:1884`、`:1887` |
| 目标过期（含已归档即挂起） | `types.ts:1891` |
| 裁决值不在闭集内（守卫最后一道防线） | `types.ts:1912` |
| 生命周期终态 / 非法边 | `transitions.ts:54-56`、`:97-118` |
| 准入已关闭（对已归档 / 已销毁成员） | `admission-state.ts:43`、`:62-82` |
| 工作令牌未知 / 结果未持久化 / 交付失败 | `work-execution.ts:939-942` |

最后一行的三种码严格说属于"这一件工作"的终态而非报错：它们是对已发生事实的读结论，重读不会改变。

### 7.2 同 token 可重试（结果可能不同）

- **瞬时基础设施故障后重试同一操作**：沿用原令牌即可，纪律见 §4（`SKILL.md:20-32`）。
- **准入后崩溃**：只有准入事实、没有结算事实时，同 token 重新委派从断点续跑（`work-execution.ts:77-89`）。
- **已结算后重放**：存在 SETTLED 事实时整链重放且零写入，返回 `unavailable` + `WORK_REPLAYED`（`work-execution.ts:77-106`）。这是重放，不是重试出新结果。
- **归档崩溃窗口**：SETTLE 与 ARCHIVE 之间进程死亡，重试 `archiveMember` 从耐久记录重新规划（`archive.ts:35-39`）。

### 7.3 需要人工裁决（系统不得自行猜测）

| 情形 | 判据锚点 |
| --- | --- |
| 守卫证据歧义 | `errors.ts:113`（由人裁决，绝不猜测） |
| 仅人工可为裁决者 | `SKILL.md:155-156` |
| 升级阶梯顶端 | `types.ts:329-337` |
| 权威不可用即终止，不建待决 leg | `alpha4-permission-governance-spec.md:527-533`、`types.ts:95-110` |
| 权威无法确认则失败关闭 | `service.ts:4003-4009`、`types.ts:1922-1928` |
| 权威已升高 / 作用域无权威点 | `types.ts:1921`、`:1938` |
| 权威漂移（效果已出决定者的手） | `types.ts:1947` |

共同点：这些代码都对应"不能确认"而不是"确认拒绝"，所以零消费、不执行，并把问题交回给人（`types.ts:1913-1928`、`:1938-1947`）。

### 7.4 分类的判据边界

判据看耐久事实是否已经写下，不看错误消息的措辞。已写耐久 `stale-denied`、耐久 deny、或放弃事实的，一律终态（`errors.ts:94`、`:104`、`:78`）；什么都没写就中断的，才进入可重试分支（`service.ts:4705-4751`）。

同一物理故障在不同层可以是不同分类，这不是矛盾而是层次不同：一次交付失败在工作层意味着"这一件工作没有业务结果"（终态读结论，`work-execution.ts:939-942`），在协调层是一次 fail-closed 结算（`work-execution.ts:108-119`），在新一轮操作里则是可以用新令牌重开的新工作（§4）。把三者读成同一件事，就会在"重试"与"重开"之间选错。

分类也不能由调用者降级：守卫对除 `no-request` 之外的每个原因都失败关闭（`types.ts:1903-1912`），把终态当可重试只会拿到同样的拒绝，而且多消耗一次令牌（§4）。

## 8. 动作 × 前置状态 × 后置状态 × 谁有权

| 动作 | 前置状态 | 后置状态 | 谁有权 |
| --- | --- | --- | --- |
| 创建并激活成员 | 无实例 | CREATED | Human UI 或 Leader（唯一两种来源） |
| 委派首批工作 | CREATED / SETTLED | RUNNING | Leader（`team_delegate`） |
| 续接工作 | CREATED / SETTLED / RUNNING | RUNNING 或保持 RUNNING | Leader（`team_delegate` / `team_follow_up`） |
| 结算工作 | RUNNING | SETTLED | 工作链自动写，非工具直调 |
| 归档 | SETTLED（RUNNING 先内部 SETTLE） | ARCHIVED | Leader（`team_archive_member`） |
| 恢复 | ARCHIVED | SETTLED | 无工具入口，操作者未规定 |
| 销毁 | 任一非终态 | DISPOSED | 无工具入口，操作者未规定 |
| 发起控制请求 | 活动态，被拦调用或主动申请 | 请求行 pending | 发起者；执行者不得裁决自己 |
| 裁决 allow | pending（当前 leg） | decided，一次性消费 | 当前 leg 的审阅权威：Officer 或 Leader |
| 裁决 deny | pending（当前 leg） | decided（终态拒绝） | 同上 |
| 升级 | pending（当前 leg） | 本 leg deny(escalated) + 后继 leg | 当前 leg 裁决者 |
| 移交 | pending（Officer leg） | leg 转 Leader，原 Officer 失权 | 当前 leg 的 Officer |
| 列出待决 | 任意 | 只读 | 调用者作用域（Leader / 被指派者） |
| 放弃 | pending | abandoned（终态） | Stop 或调用取消，非工具动作 |
| 打断（Stop） | 任意 | in-flight 中止；等待中审批 abandoned | 操作者（无 `team_stop`） |
| 读工作状态 | 任意 | 只读 | Leader（`team_collect`） |
| 发送消息 | 收发双方存在且未关闭 | 生命周期不变 | Leader 或成员（`team_send_message`） |
| 上报进度 | RUNNING（有在办工作） | 生命周期不变 | 成员（`team_report_progress`） |
| 权限变更 | — | 见 `25-single-call-permission.md` | 不在本文件定义 |

表中"谁有权"一列只写"谁能触发这个动作"，不写"这个动作会得到什么权限结论"——后者属于 `25-single-call-permission.md`。

读表的两个约定。第一，"后置状态"只写耐久生命周期状态的变化；标"不变"的动作不会推动状态机，即使它们影响的是同一批成员。第二，"谁有权"是与动作绑定的触发权，不是裁决权：触发一次委派不等于有权决定它是否被准入，准入是另一道闸（层定义见 `23-permission-layers.md`）。

消息与进度之所以单列，是因为它们最容易被误当成状态推进。进度属于活动面而不是工作流权威（`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:1518-1531`），消息只做投递与关联（Architecture §24 `:1786-1819`）；两者都不会把成员从 SETTLED 推回 RUNNING，也不会替一件工作写下结算（§2）。

两处"无工具入口"与操作者未规定是同一件事的两面：能力在服务层存在（`packages/runtime/lifecycle/types.ts:370-377`），暴露面只到归档（`tools.ts:1343`），操作者身份在冻结设计里缺失（§1.6）。

### 8.1 准入闸与 compatibility acknowledgement

闸的作用域先写死：它只阻止**新的** Team work admission——Root 新 prompt、Leader 新 delegate/create、新成员激活、既有成员的新 follow-up、SETTLED 成员的新工作、需要当前 compatibility 的 Team-sensitive mutation（Architecture `:1995-2006`，§28.1）。三条边界同样是裁决：在 warning 被发现前已经 admitted 的工作**不回滚**，允许它 settle，compatibility drift 不自动取消正在执行的 model/tool 操作（`:2008-2016`，§28.2）；即使上层入口漏检，真正进入下一 Agent step 或关键 Team mutation 前仍须经公开 guard seam 做最终检查——这是 architecture safety property，不要求修改 AgentLoop（`:2018-2022`，§28.3）。

acknowledgement 不是「永久忽略所有 warning」的 flag：它必须对应**具体**的 mismatch / environment generation，概念上与 requirement fingerprint 加 capability/environment fingerprint 绑定；环境或所选 AgentPreset 变化产生新 mismatch 时，旧 acknowledgement **不自动覆盖**新问题（`:1961-1974`，§27.3）。两侧的严重度分工也固定：WARNING 是 ordinary capability mismatch（如预期的 tool / MCP / model route 当前不可用），用户可 Continue Anyway，之后 Team 进入 **acknowledged degraded** 状态；FATAL 是结构性 Team contract 无法成立，五个例子是 Team durable persistence unavailable、Agent lifecycle public seam unavailable、intrinsic Leader/Member Team surface 无法建立、persona identity 无法安全安装、AgentPreset `complete:true` persona conflict，**不允许** Continue Anyway（`:1935-1959`，§27.2 末）。四态与成员生命周期分离、enum 名可在实现设计中调整而语义固定，见附录 T7 #2 的裁决句（`:1978-1993`）。

## 9. 并发与竞争

本节把"并发"限定为两个已通过前置检查的意图在同一成员或同一 `TeamDomain` 上重叠执行，且其中至少一个的耐久事实在另一个开始之后才写下。不讨论调度与吞吐（`docs/design/27-execution-plane.md`），不重复存储形状（`docs/design/28-persistence-and-authority.md`）。

### 9.1 对象级竞争：同一成员上的四种操作

**谁在场。** 归档、恢复、委派（含 follow-up）、权限变更可以指向同一成员。对象级竞争没有意图层的仲裁者；在场上的是三道机制——生命周期边、消费点锁内重检、代次 CAS。三者都只回答"这一步能不能落"，都不回答"两个意图谁该赢"。一条能替代这个空白的规则必须同时说出串行化点、失败方的返回值与重读语义；这三样当前都不存在。

**唯一有方向的优先规则。** 待决控制请求阻断归档：`team_archive_member` 先 quiesce，成员上有待决请求即以 `blocked` 结束（`.agents/skills/team-leader-operations/SKILL.md:242-245`）。反方向没有对称规则：归档不为"即将开始的委派"让路，恢复不为"已有在途委派"排队。

**消费点裁决。** 权限收紧与在途 allow 相遇时，守卫在每团队锁内用新鲜装订的权威文档重跑上界，`undetermined` 或权威上升一律零消费拒绝（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1076`；`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:793`）。这是"变更赢、允许输"的唯一明确裁决，且它只裁决"已发出的允许还能不能消费"，不裁决"两个变更谁先"。

**隔离不是仲裁。** 模型选择的并发切换在 prompt assembly 捕获，在途 request 保持旧值，后续 step 用新值，Team 不建第二套 dispatcher（`Architecture :2241-2254`）。"权限 / 模型变更与在途工作"因此有答案，答案是捕获点之后互不可见。

**兜底的两道。** 非法边抛 `ILLEGAL_TRANSITION`，从终态出发抛 `TERMINAL_STATE`（`packages/domain/lifecycle/src/transitions.ts:97-118`）；同一预期版本的两个迁移只有一个能提交（`docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:1450-1458`）。CAS 只把后到者变成"你基于的耐久状态已过时"（`28-persistence-and-authority.md:366-373`），它检测竞争，不指定胜负。两道兜底的判据都是耐久事实与代次，不是操作的到达时刻，所以它们对"谁先发生"保持沉默。

**交错的具体形状。** 归档的步骤是关准入、排空、提交 ARCHIVED（`.agents/skills/team-leader-operations/SKILL.md:242-244`），而委派的第一步就是准入；两条路径的每一步都有耐久事实，之间没有共同的栅栏。于是交错只需要"委派在关准入之前通过、在归档提交之后落下"这一个窗口，不需要任何一步失败。审计记录的 G-1 正是这个形状（`docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:1620-1640`）。

**触发面本身缺一半。** 恢复与销毁在工具面没有入口（§8 的两行均写"无工具入口，操作者未规定"，`docs/design/26-lifecycle-and-control.md:379-380`），两者的操作者身份在冻结设计里缺失（§1.6）。因此"恢复与委派竞争"不仅在规则上无裁决，在触发面上也缺一方：能发起的是委派，恢复只能由服务层的内部路径产生。把这种情形当成"两者并发、需要一个规则"之前，先要有一个被规定的恢复发起者；缺这一半，竞争问题本身不成立，也不能据此假定恢复一定会发生或一定不发生。

**空白。** 【设计空白】（冻结语义层）归档与委派 / follow-up、恢复与 follow-up 之间没有规定的串行化顺序，也没有规定谁赢。冻结层只把这些情形列为必须测试的竞争（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:2987-3000`），验收只给四条不变量——越权、双创建、状态回退、stale overwrite 均不得出现（`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:1994`）——没有逐竞争的裁决规则。后果可观察：审计记录过 follow-up 读到 SETTLED、归档提交 ARCHIVED、follow-up 继续提交这一交错，终态可能同时是 ARCHIVED 与"已准入的工作"（`docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:1620-1640`）。缺记录不等于有默认规则，尤其不得推出"后到者赢"或"两者都允许"。

### 9.2 状态机级：同一成员上的多条待决请求

**允许多条。** 治理规范明确拒绝"每个 (team, target, base) 只有一个开放案"这一断言：抑制按身份而不是按 base，身份覆盖 requestedEffect，同一 base 上不同的 requestedEffect 是不同身份，先前开放案不被取代、仍在待决列表里且可放弃（`alpha4-permission-governance-spec.md:1074`）。待决列表跨审批案而不是单一载体种类（同文件 `:1072`）。

**去重键。** 键是语义指纹折叠后的身份：指纹输入包含 requestedEffect，排除调用方自选的 `mutationId` 与 `reason`；被拒绝的语义指纹在同一 `(team, target, baseGeneration)` 上被抑制（同 `alpha4-permission-governance-spec.md:1074`）。base 级去重与提案记录原子性明确推迟到 Alpha.4 之后（同处），当前只承诺身份级抑制。

**谁赢分两种情形。** 同一 leg 上先到者赢，后来者得到 `CONTROL_REQUEST_DECIDED`（`.agents/skills/team-leader-operations/SKILL.md:163-169`；§5.3）；移交后原 Officer 失去该案签署权（`packages/runtime/control/types.ts:190-193`）。不同案之间不存在"谁赢"：它们是不同问题，不是同一裁决的候选，一个案的 allow 不消费另一个案。

**列表顺序不是优先级。** 待决列表按 `requestSequence` 排序，Leader 视角附带最近 10 条耐久裁决（§5.4，`tools.ts:1141-1199`、`:1313-1319`）；投影只读且不持有权威，非加锁读的孪生版本写明不得由它派生任何裁决（`service.ts:3739-3766`）。所以"列表里排第一"不表示"下一个该裁它"，也不表示"它优先于归档阻断"；多个开放案之间只有可见顺序，没有裁决顺序。

**空白。** 【设计空白】（冻结 §25 字段面 + 当期治理规范层）同一成员上开放案的数量上限、"先关哪个"的相对优先级、多个开放案对归档的阻断是否叠加，都没有规定。冻结的请求字段只有 requestId 到 correlation 九项（`Architecture :1840-1848`），没有基数或优先级字段；治理规范只把义务定为可见性与可放弃（`alpha4-permission-governance-spec.md:1074`）。后果：§5.6 的"待决阻断归档"在多个开放案并存时会一直生效到最后一个案关闭，而"哪个案该先被处理"没有规则；实现若不设上限，成员可被多个开放案长期钉在不可归档状态。缺记录不等于"无限允许"，也不等于"先开的先裁"。

### 9.3 持久化级：CAS 是唯一全程在场的仲裁器

并发正确性被压在"一个域一条写链"上：单 record write 在 resolve 前 durable、域内写串行化、没有跨表事务；多记录写可在任意两个耐久边界之间被崩溃截断，恢复靠重放而不是回滚（`docs/design/28-persistence-and-authority.md:33-36`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1169-1182`）。这决定了并发问题的形状：不存在"要么全做要么全不做"的原子操作，只有一串各自耐久的记录。

成员层的条件是代次：`commitTransition` 比较 `expectedActivityVersion` 与 `from`，不匹配报 `RECORD_DUPLICATE` / `cas-mismatch`（`docs/design/28-persistence-and-authority.md:375-376`）。冷创建是这条链上已披露的残余：seam 没有条件创建原语，冷创建在并发下可能被另一个创建者占位，该残余以 `CORE_SEAM_BLOCKER` 记录且未被 enact（`:160-161`）。"状态先耐久、戳后推进"把 generation 定义成可滞后一格的容错戳而不是写次数（`:357-361`），因此 CAS 失败只说明"调用方基于的耐久状态已过时"，不说明操作非法（`:366-373`）。源码：`packages/storage/repositories/member-instances.ts:224-237`。

**CAS 不是线性化点。** generation 允许在已文档化的崩溃窗口里落后一格，由下一条事实补齐（`28-persistence-and-authority.md:357-361`），域写串行化保证的是写不交错，不保证读者看到最新一代。于是并发写者的比较基准可能同源同代：一个提交、另一个拿到 `cas-mismatch` 并被迫重读（`:375-376`）。这条路径是"检测并让调用方重来"，不是"排队并让先到者生效"；把重读后成功当成"它赢得竞争"，同样是把机制当语义。

与 §9.1 的分工必须说清：持久层在四种操作上都在场，但它只产出"之一提交成功、其余响亮失败"，不产出设计语义上的胜者。把 CAS 成功反推成"该操作本应赢"是禁止的推理（`docs/design/CANON.md:30`），§9.1 的空白不能由 §9.3 填补。审计还记了一条实现面陈述：Activation / Runtime / Lifecycle / Compatibility / Mutation 各自持有独立 per-team lock，跨模块竞争可能穿透（`docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:295`）；这是审计对实现的记录，不是设计裁决。按层记结论：§9.1 的对象级顺序与 §9.4 的计数窗口缺在冻结语义层；持久层缺的不是新语义，而是条件创建原语这一 seam 能力（冷创建残余已按 `CORE_SEAM_BLOCKER` 登记，`28-persistence-and-authority.md:160-161`）。

### 9.4 配额与并发

**字段面。** `quotas` 是 `{team?, members?}`，每个配额闭合为 `{maxInstances, maxConcurrent}`（`packages/domain/blueprint/src/schema.ts:434`、`:437`），自 v1 起存在（`docs/design/21-blueprint-language.md:85`）；两级独立校验（`packages/domain/blueprint/src/validate.ts:1657-1668`），缺省为 `undefined`（`21-blueprint-language.md:129`）；形状约束只有正整数与 `maxConcurrent ≤ maxInstances`（`validate.ts:36`、`:876-893`）。

**冻结语义。** `maxConcurrent` 是"同时处于活动运行 / 占用定义范围内的实例上限"，`maxTotal` 是该 TeamSession 生命周期内从该 template 成功创建的总预算，team 级对所有 template 聚合；配额属于 Team autonomy boundary，human override 不能越过宿主真实资源 / hard limit；并发创建必须以 durable / idempotent 方式避免超额（`Architecture :2219-2235`）。冻结层回答了"两个上界各量什么"，没回答"在什么时刻、对哪些状态计数"。

**第一处并列。** 冻结 §32 要求蓝图至少能表达 per-template `maxTotal`（`Architecture :2219-2220`），当前闭合字段集只有 `maxInstances` 与 `maxConcurrent`（`schema.ts:437`），而 TeamSession 概念上拥有 "quota counters / consumed creation budget"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:623`）。冻结句与当前语言面分属不同层：前者是能力要求，后者是已冻结的文档形态；裁决是两者不是同一上界：`maxInstances` 量实例数，`maxTotal` 量该 TeamSession 生命周期内成功创建的总预算，前者存在不推出后者被满足、也不得顶替后者（`21-blueprint-language.md` §2.7）。生命周期创建预算在当前语言面仍没有承载字段——这是**语言面缺口**，不是「按 `maxInstances` 近似执行」的许可。

**两级与拒绝面。** 配额分 team 与 members 两级，两级各自独立校验（`validate.ts:1657-1668`），因此两级都给出上界时，一次创建要同时落在两个上界内；冻结层把越界定性为创建被拒，而不是运行期降级（`.agents/skills/team-blueprint-authoring/SKILL.md:233-234`）。这定义了"何时拒绝一次创建"，没有定义"两个创建同时到达时哪一次被拒"；拒绝面存在不等于竞争结果被规定，冻结层对此仍只有结果要求（避免 race 超额，`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2235`）。

**第二处并列。** 操作手册把 `quotas` 整体描述为 creation-time ceilings，超出是创建拒绝而不是运行时降级（`.agents/skills/team-blueprint-authoring/SKILL.md:233-234`），冻结 §32 把 `maxConcurrent` 定义为运行期"活动 / 占用"上限。两者可以同时成立——准入发生在创建时，计数的对象是当时的活动占用——但"活动 / 占用"的计数窗口设计没有给 → 【设计空白】（冻结语义层）：CREATED / SETTLED / ARCHIVED 哪些算占用、在飞创建是否计入、两个并发创建同时读到同一计数时靠什么预留，都没有规定；冻结层只给了"必须 durable / idempotent"的要求（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2235`），没有给机制。后果：并发创建是否可能超额不能从设计推导。缺记录不等于"以 `maxInstances` 为唯一上界"，也不等于"超额可接受"。

**代码证据的位置。** 代码面有一条自称 "documented ruling" 的注释，把 active 定义为 `CREATED|RUNNING` 并计入在飞预留（`packages/runtime/activation/checks.ts:458-462`、`:465-474`），四个拒绝码对应四种越界（`:497-522`）；`docs/` 下没有任何文档给出这条计数定义，因此它是实现证据而不是设计依据，不能填上面两处空白。冻结计划的验收只说 "quota race does not over-create"（`DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:2545`），那是结果不变量，不是计数规则。

**override 不是并发规则。** human override 的规则约束的是"上界能被放宽到哪里"，且不得越过宿主真实资源 / hard limit（`Architecture :2233`）；它不约束放宽动作与在飞创建的时间关系。把 override 当作"允许临时超额"的依据，是把授权范围读成了并发仲裁。

窗口裁决 W1–W6 的现行口径：W1 / W2 按设计关闭并留恰一个具名例外 `freshCreate`，W3–W6 全部 fail-closed。
崩溃恢复（crash-resume）的顺序问题仍是明知开放，不因 W1–W6 关闭而消失。
（`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:656-668`）

## 10. 重启与运营面：一条裁决与四条待裁

### 10.1 重启之后：人工重发，不是等唤醒

重启后的待决恢复是**人工重发**，不是等一次唤醒自己到达。冷启动后复审唤醒不会自动重投，机器承诺的只有「权威不失」：耐久请求、案与 leg 仍在，丢的是唤醒本身（`docs/runbooks/REVIEW-WAKE-ACCEPTED-NOT-CLAIMED.md:184-190`，2026-11-13 owner 裁决，披露为实验性限制并延后至 PD-44）。同日 NUDGE 更正逐字写着 **"Never wait for a wake after a restart"**，并把操作顺序改为先人工四步、`team_list_pending_control` + `team_resolve_control` 是兜底而不是第一步（同文件 `:192-222`）。

这条与 §6.3 的无状态投递端口必须一起读，否则会读出相反结论：端口没有重投、确认、重试，是因为恢复路径被裁决为人工，不是因为它会在重启后自行补投。被取代的是「重启后唤醒会自动续上」这一默认预期（同文件 `:184-190` 的 PD-44 记录）；两条更窄的 re-arm 补丁已被实测证伪，不要再期待一行修复（同处）。

### 10.2 重启后 pending 问题卡重建（【未裁决】）

现象是待回答的问题卡只活在进程内，宿主重启即消失，对话侧显示"任务已停止"（`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:30`）。同族 #862(B)（成员徽标不再自称运行中）已落地并发货，但 (B) 的落地不构成 (A) 的裁决；重建还要求插件先把 pending 落盘并需要宿主配合一半，因此该主题仍无裁决（`docs/design/04-decision-register.md:445`，§3 第 19 项）。本卷不选边，只登记「卡片会丢」这一运营事实。

### 10.3 `wait_agent` 在工具面变化时被卸载（【未裁决】）

现象是工具面一变就拆 fiber，正好拔掉 Leader 的等待；headless 里没有人能对 Leader 说话，是同一族缺陷的另一半（`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:33`）。是否给 `wait_agent` 卸载豁免、headless 是否单独立项，均无裁决（`docs/design/04-decision-register.md:446`，§3 第 20 项）。设计集此前没有该主题的条目，本节登记的是缺口本身，不是解法。

### 10.4 工作区改动归因（【未裁决】）

宿主在每个顶层 turn 对整个 git 工作树拍快照，不区分谁写的，因此外部进程写的文件会被列成 Leader 的改动（`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:31`）。收窄已判为 `CORE_SEAM_BLOCKER`（要动宿主快照逻辑），不动宿主的路只剩「披露 + 换 cwd」这一条，而是否接受「披露而非修正」仍无裁决（`docs/design/04-decision-register.md:443`，§3 第 16 项）。

### 10.5 MCP 调用超时：默认值与调整法

已发货事实是 MCP 调用默认 15 秒，且可按服务器配置覆盖：`toolCallTimeoutMs` 与 `server.toolCallTimeoutMs ?? 15_000`（`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:36`），单服务器超时透传已随 `.49` 发货。比上游 60 秒更严是当前状态，不是设计缺省值的裁决：是否抬到 60 秒仍未回答，落地不等于裁决（`docs/design/04-decision-register.md:440`，§3 第 13 项）。因此本卷只写两件事——默认 15 秒、可配；以及「更严是否合适」属未裁项。


## 11. 中心自身的生命周期

中心（装配层）有**一条**安全生命周期，与成员生命周期是两套不同的状态机，不得互相套用（T7 #9，2026-10-25 owner 采纳 PR #364，`docs/design/04-decision-register.md:227`）：

```text
REGISTERING → VERIFIED_BUT_UNPUBLISHED → ACTIVE
ACTIVE ──policy / Binding / realm change──→ DRAINING
DRAINING ──inflight settlement or bounded close──→ DISPOSED
```

一次调用随后沿 `ACTIVE → BIND / PLAN / EFFECTS → PA ADMIT / CONTROL →（deny / stale / revoke）REFUSED（body = 0）→ GRANT CONSUME / EXECUTE → TERMINAL` 推进，所有拒绝都发生在实际 Body 之前（`docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md:117-139`、`:50`；该图由阶段 1 核对现有审批/消费的真顺序，本身不授权改写它）。

同一裁决的第二、三条是**准入条件**而非风格要求：中心通用装配的产品源文件**零 diff**——新增一个此前不存在的普通 Family 只改该 Family 的实现、声明与测试以及可再生成的产物（CA-01，`:34`）；**特殊性止于边界**——真实特殊机制（PTC Transport、常驻 Realm、Jobs Lease 一类）只能经具名 Bridge 接入通用安全核心，新增差异不得让中心出现工具名特判或平行授权账本（CA-03，`:36`）。因此"只改中心一小处""各 Family 自己写一套审批"这两种做法是被裁决排除的反例，不是待议选项。

## 证据边界

锚点约定：同一文件首次出现给完整仓库相对路径，之后用文件名短锚（如 `operations.ts:93`）；`Architecture :NNNN` 指 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`；`规范 :NNNN` 指 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md`；`types.ts` 在 §2.3、§6.3 指 `packages/runtime/work-completion-notification/types.ts`，在 §6.2 指 `packages/runtime/intervention/types.ts`，其余（§5–§7）指 `packages/runtime/control/types.ts`。

本文件的锚点全部来自本人逐行读取的以下内容：

- 冻结设计：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md` §14.4、§23–§33；`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md` 的 P3-T3、P5、P6-T4、P6-T5、P7-T3 段；`docs/plans/finished/PR21_work_completion_wakeup_final_fix_guide.md:56-83`、`:697-698`。
- 治理规范：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md` §9–§13、§24.4–§24.6；`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md` A1-14；`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:166-180`。
- 缺陷计划：`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md` §4、§11–§13、§17；`dev/agent-workflow/evidence/a6-acceptance-20261105/timeout-and-queue.md:6-22`（源对源冲突的另一份源，见 §6.4）。
- 运行时与域代码：`packages/domain/lifecycle/src/operations.ts`、`transitions.ts`；`packages/contracts/src/dto/member-instance-record.ts`；`packages/runtime/lifecycle/{types,archive,admission-state}.ts`；`packages/runtime/action-router/{work-execution,effects,router}.ts`；`packages/runtime/control/{types,errors,service}.ts`；`packages/runtime/intervention/types.ts`；`packages/runtime/work-completion-notification/{types,notification}.ts`；`packages/runtime/settlement/index.ts`；`packages/runtime/coordination/index.ts`；`packages/tools/src/tools.ts`；插件装配入口与配置类型（锚点见 §6.4）；`packages/runtime/activation/checks.ts` 的配额段（§9.4，只作实现证据）。
- 会话操作手册：`.agents/skills/team-leader-operations/SKILL.md` §1–§8；`.agents/skills/team-blueprint-authoring/SKILL.md` §5（`quotas`）。
- 并发与配额（§9 新增）：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md` §23.2 与 `:2545`；`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md` P10-T2；`docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md` 的风险表行 G、§9 E-2、§11.2；`28-persistence-and-authority.md` §1、§2.6、§5.2–§5.3；`21-blueprint-language.md` §2.7；`packages/domain/blueprint/src/{schema,validate}.ts`。

未读或不作为证据的部分：

- 测试文件：只按名称检索过与 Stop 相关的断言，未逐行读取，不作设计证据；文中所有结论均不依赖测试。
- `packages/runtime/{settlement,activity,review-wake,member-residency,admission,governance,permission-governance}` 只读了入口或文件头，除 `settlement/index.ts` 的"未接线"陈述外未引用。
- 存储层 schema 与 `permission_overlays` 的字段细节未逐行读取，涉及 L2 的内容一律指向 `23-permission-layers.md` 与 `25-single-call-permission.md`。
- 客户端 / UI 未读，因此"默认 UI 可折叠"只作为冻结架构的引用，不描述实现。
- 宿主外部硬守卫只按设计引用，未读宿主源码；本文件不声称其实现状态。
- 并发测试与其落地：`packages/testkit/stress/race*`（P10-T2 声称的归属路径）未读，不知道已存在哪些 race 测试；本仓未运行任何并发测试，因此 §9 不含"已复现 / 已修复 / 已覆盖"的断言，也不提供实现层的胜者结论。
- 锁与协调器的实现细节：`packages/runtime/{mutation,permission-governance,activation}` 的锁边界只读到了引用它们的文本，未逐行读实现；`TeamOperationCoordinator` 一词只出现在审计建议与第三方建议文档中，冻结层与设计卷都没有这个对象，本文不把它当设计。
- 配额计数的数据来源（哪些表被列、在飞预留如何标记）未读实现，§9.4 因此只登记设计与注释之间的差异，不描述实际计数过程。

本文件共 10 处标记，均已在正文给出双向锚点：

- 【实现空白】RESTORE / DISPOSE 有服务无工具入口（§1.6）。
- 【设计空白】restore / dispose 的操作者身份未规定（§1.6）。
- 【历史缺口】同步 / 异步委派语义由 issue #1 修复计划 CCR-2 / CCR-3 / CCR-4 与 2026-09-27 用户裁决给出（`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md:204-267`、`dev/agent-workflow/SESSION_ROUTER_LOG.md:4053-4056`），冻结 Architecture 未收录（§3.1）。
- 【实现空白】受控等待的超时设计有，本仓代码面无消费点（§6.4，另一份源相反）。
- 【实现空白】等待层无耐久等待者，重连后的恢复只在数据层成立（§6.1）。
- 【设计空白】通知账本作为对象没有语义定义（§6.3）。
- 【设计空白】归档与委派 / follow-up、恢复与 follow-up 之间无串行化顺序与胜者（§9.1，冻结语义层）。
- 【设计空白】同一成员上开放案数量上限、相对优先级、对归档阻断的叠加无规定（§9.2，冻结字段面 + 当期治理规范层）。
- 【设计空白】`maxInstances` 与冻结 §32 的 `maxTotal` 是否同一上界未裁定（§9.4，语言形态 ↔ 冻结语义）。
- 【设计空白】配额的"活动 / 占用"计数窗口与并发创建预留机制未规定（§9.4，冻结语义层）。

本文件不包含性能数字、容量估算与时间预期；未在任何地方声称某个缺陷已被修复——正文只描述代码当前的可观察行为与设计文本的对照。

## 附录：自查补入的裁决（2026-12-09）

本篇正文没有为下列在册裁决单设一节；为避免「`04-decision-register.md` 有、正文无」，按台账逐条补入，每条给裁决句与原出处，取代关系的完整记录仍在 `04` 的对应行。这六条此前在正文里只有零散的机制句（例如 T7 #3 的状态推进边界已写在 `:388`），没有一条把裁决本身写成陈述句；清单与正文必须一致，否则篇首声明本身就是一条假陈述。

- **T7 #2**（2026-08-29，owner）：`TeamSession` 需要一个逻辑 **Admission State** 决定「能否接收新的 Team work」，四个概念态 `OPEN / BLOCKED_WARNING / BLOCKED_FATAL / DEGRADED_ACKNOWLEDGED` 语义固定、enum 名可在实现设计中调整，与成员生命周期分离；门的三条边界同样是裁决——Compatibility gate 只阻止 new Team work admission、不追溯取消已 admitted 的工作，结构性 FATAL 不可 Continue Anyway，Archive / Dispose 必须先 close admission 再 quiesce / drain、最后才提交状态（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1978-1993`、`:2905`、`:2907`；实现面自证「result carries the logical Admission State」在 `packages/domain/compatibility/src/result.ts:11-20`、四值 enum 在 `:47-53`、engine 只分类不 start / admit / cancel 在 `:22-23`，runtime 消费点 `packages/runtime/admission/gate.ts:244-248`）。**同名不同物**：`packages/runtime/lifecycle/admission-state.ts` 是成员级的准入关闭标记（§1.4 归档流程里的进程内标记，重启即失效），不是这条状态机，两者不得互相引用。
- **T7 #3**（2026-08-29，owner）：Activity（当前 / 最近动作、运行区间、最近活动时间、是否常驻、当前 admitted work 关联）是可观察 telemetry，Progress 是成员主动报告的结构化协调事实，两者都不是 authoritative WorkflowState，**不得自动**使 PolicyState 迁移、激活审阅者、归档成员、宣告 workstream 完成或推进 DAG；UI 可以展示 progress，但不得把它提升为 task engine（Architecture `:1870-1905`；实现面自证在 `packages/runtime/activity/index.ts:1-11`——「deliberately CLOSED and telemetry-only (NO workflow authority)」「Nothing lifecycle-mutating exists here — the dedicated P6-T5 negative test asserts that」）。「只作遥测」不等于「可以丢」：账本仍是耐久事实、仍要守卫写入（§2.3），只是它不产生产品语义上的状态迁移。
- **T7 #5**（2026-10-07，PR-review 收编为裁决）：四条禁令——不得把锁跨过成员整个 turn、不得绕过唯一的协调面链、不得为单个成员工具另起第二把独立锁、不得自动重入（不区分 execution phase 的可重入）与 fire-and-forget 式上报；成员 turn 期间的等待必须发生在锁域**之外**，这正是准入 / 交付 / 结算三段拆分的来由（`docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:237-249`、`:286`；代码面自证 `packages/runtime/coordination/index.ts:40-53`——INV-9.1：链在 Phase A 一次性获取、交付期间**释放**、「holding the chain across the turn is exactly the deadlock this split removes」、Phase C 重新获取同一链）。措辞已被 T7 #17（2026-12-08）收窄：本条原措辞把禁令对象写作 `TeamOperationCoordinator`，该名只出现在审计与第三方建议里、冻结层与设计卷都没有这个对象，故正文以「协调面唯一链」称之，禁令内容不变。
- **T7 #8**（2026-10-16，owner）：定义变化 / 撤回触发的取消 = 对关联的**未执行**调用**取消**、对关联的**已开始**调用**传播 abort 请求**；不保证立即终止、不回滚已发生的副作用、不把「已开始」当「未发生」；结果按**三分类**记账——未执行 / 已执行可能有副作用（原值保留）/ 终止未确认。两条边界同时是裁决：不得扩大为「provider 卸载即自动杀掉整个团队」，G-g 静默通道不因此关闭（`dev/agent-workflow/SESSION_ROUTER_LOG.md:6256`、`:6258-6259`、`:6260`；同条第三句「事后裁决，不回填 17:02 合并时点」是时点说明，不是第四条边界）。严格「只取消未执行」登记为 **D-1 延期**、非放弃（`:6264`），所以「三分类」当前是记账口径，不是「已经做到只取消未执行」的断言；与 §6.4 的分界：§6.4 的取消源是操作者 Stop（Preview 语义、会话级 / 成员级两个入口），本条取消源是定义变化 / 撤回，两者共用「传播 abort 请求」的机制但触发者与保证边界不同。
- **T7 #10**（2026-10-25，owner；随 G1-F supplement-A §5 采纳）：控制面按**十条** center-enforceable kernel 不变量验收，常被引用的四条是——审批表由中心拥有（对第三方验证只在中心自己拥有的表上才有意义）、组合顺序受控（守卫必须持有受治名的 first-precedence 交付，中心能枚举 `tools/execute` 监听者）、受治名未绑定则拒（非中心插件对受治名的任何运行期注册在 Body 之前即拒，除非中心表显式绑定）、result-path schema 同构（受治名的已准入定义共享 I/O schema，block-path 否决始终可用）（`docs/plans/memo/unified-baseline-alpha5-20261025/u6/conditions.md:1-8`、`:9-10`、`:11-13`、`:14-18`、`:19-24`；采纳登记 `docs/plans/memo/unified-baseline-alpha5-20261025/u6/README.md:10`）。两条边界：这十条是**不变量集**不是实现进度表（逐条落地见 `40-implementation-status.md`、`41-audit-findings.md`）；强制执行翻转另有前置 K1–K5 修订（`conditions.md:6-7`），「十条已采纳」不等于「十条已在跑」。
- **T7 #16**（undated，lead）：控制面缺陷分两类处理——**authority** 缺陷（谁能批、批什么；语义错）与 **reachability / liveness** 缺陷（决定能不能到达行动者；通路断）。判错类别会把「通路断」当成「要重新设计授权」，或把「语义错」当成「接根线」去遮掩。C1（Leader 审批）已判为后者：耐久控制面的授权语义本来是对的——成员侧参数权限 `ask` 生成耐久 `leader-approval` 请求、Leader 或人类可裁决、`team_resolve_control` 已存在并走同一个 `ControlService.resolveControl`、pre-execute 适配器已等待耐久裁决并做 exactly-once 最后一英里守卫——缺的是到达路径（`docs/plans/finished/dsh-agent-team-c1-leader-approval-repair-plan.md:9-18`，`:11` 逐字「The C1 defect is a **reachability/liveness defect**, not an authority defect」）。该来源无 dated banner，故台账日期记为 undated：引用它时不得把「执行决策」当成新裁决，它是对既有语义的一次归类。


## 附录二：历史裁决补录（2026-12-10）

本附录是 2026-12-10 对历史文档做「最近一次决策为准」重扫后的补录。凡本篇正文与 2026-12-09 附录没有为下列在册裁决写出陈述句的，按「当前裁决 / 出处 / 被取代版本」三件套逐条补入；被取代版本一律保留，不删历史。

- **审批唤醒的未领取窗口分两类终态**（正文 `:255` 同轮改写）。**当前裁决**：每一个被接受的审批唤醒要么被投递、要么可裁决、要么以带类型的 `control-request-abandoned` 事实终结并给出操作者可见的重发路径；`ACCEPTED`-but-not-`CLAIMED` 的请求在重启后仍可裁决（真机复测：intent 行 `1 → 0 → 0`、0 个被 claim 的唤醒回合、`pendingControlCount: 1`、boot-root 操作者的 allow 被接受），放弃只发生在「裁决已落库而调用在消费前死亡」这一类。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:379-398`（该节同时给出两次真机复测的证据目录与逐字段比对）。**被取代版本**：2026-11-09 裁决「未领取窗口终态一律放弃该请求、不留在 pending 列表」（`docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:110-114`）。

- **一个 Team 只允许一个活着的 Officer**。**当前裁决**：live Officer 恰好一个（`CREATED | RUNNING | SETTLED`，零个或多个都是拒绝，holdCode `officer-ambiguous`）；`team_create_member` 在**任何激活之前**以 typed `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE` 拒绝第二次创建，零耐久写入，details 带 incumbent instance id 与 liveCount，并明确正确流程是**先归档现任、再创建接任者**。**出处/依据**：`docs/TRIAL-GUIDE.md:25`、`docs/TRIAL-GUIDE.md:973-980`。**被取代版本**：更早只有路由期的「恰好一个」校验，创建期不拒；那个形态会让第二个 Officer 出生即 `CREATED` 且没有 `CREATED → ARCHIVED` 边，审批路由永久 hold。

- **Officer 在创建期被真实 admit，失败即创建失败**。**当前裁决**：v5 蓝图声明 `reviewRouting.enabled: true` 时，Officer 在创建期就被真实 admit，不等到第一个普通 ask 才懒加载；运行时若无法 admit Officer，创建**大声失败**并给出 typed code，绝不留下一个会静默丢掉第一个 ask 的 Team；hold 一律是 NOTICE 且有耐久事实。**出处/依据**：`docs/TRIAL-GUIDE.md:11-13`。**被取代版本**：「第一个普通 ask 触发懒加载」的旧时序（同一段落已把它写成被修复的缺陷）。

- **boot 窗口内的创建是有界等待，不是直拒**。**当前裁决**：boot 还在 `starting` 时到达的 `team.create` 只做**有界等待**（10 s 上限、boot 结算即醒），超时仍返回逐字节相同的旧信封——不新增 wire code、不 bump 协议。**出处/依据**：`docs/TRIAL-GUIDE.md:60-61`。**被取代版本**：「boot 未就绪即创建失败」的直接拒绝。

- **多 Team 根的重启复活是有序的，且失败可见**。**当前裁决**：profile 行只有一个 anchor root，其余每个 Team 各有耐久 `team-root` binding 与 TeamSession 行；重启时 anchor 先起，随后 boot 按 TeamSession `createdAt`、再按 session id 的确定顺序**逐个**把其余耐久 Team 根在进程内复活（`ensureLiveAgent`，与「在 Team 模式打开」同一条端口），**最多 8 个**。复活不了的根**不被静默降级成普通 Agent**：它以 typed **COLD**（`TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE` + 具体原因）出现在 `team.listRoots` 与 Team 面板，并且「在普通模式打开」会被拒绝。**出处/依据**：`docs/TRIAL-GUIDE.md:1133-1140`。**被取代版本**：无——此前没有任何一卷写过重启复活语义，这是补录而非改写。

- **Review wake 的停止标记是 latch-scoped，不是 session-scoped**。**当前裁决**：durable 停止标记只在该 reviewer 会话**存在 review wake latch** 时写入；between-asks 的 Stop、或重启后下一次 ask 之前的 Stop，找不到协调者，**什么也不写**并返回 false，下一次 review wake 仍可能激活那个已被「停止」的 reviewer。完整 session-scoped 持久标记**明确推迟**，不在本 Preview 承诺；任何把它写成「无条件耐久停止」的措辞都是错的。**出处/依据**：`docs/PREVIEW-STOP-SEMANTICS.md:128-134`、`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:1083`。**被取代版本**：无——此前只有「Stop 能活过一次冷启动」这一条，且文档明令不得外推到 review wake。

- **Stop 的判词是三结果类，成功判据是耐久状态**。**当前裁决**：`stopped` 仅当最后一次重读确认 `paused`；重读得到非 `paused`（例如 `active`）为 `pause-contradicted`（`observedPhase` 带矛盾值），重读被拒/抛错/无值为 `pause-unverified`。成功的判据是**耐久状态**，不是 RPC 返回码；「pause 已写入」不得显示成「已停止」，未确认一律按「未确认」呈现。**出处/依据**：`docs/PREVIEW-STOP-SEMANTICS.md:25-39`、`:59-66`；`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:1009-1020`。**被取代版本**：更早把三种「pause 已写入」混进成功、并把 pause 200 渲染成已停止的形态（该判词法修掉的那一格）。

- **Stop 之后是暂停，不是销毁，也不是继续跑**。**当前裁决**：该 Member 的后续自动回合数为 **0**；显式 `goals/resume` 可以恢复，恢复后只启动**恰好 1 个**回合，随后目标按正常规则继续。同一个 `DSH_HOME` 上 SIGTERM + 重启（团队域被 adopt）后，通过本入口停止且未被 resume 的 Member，耐久 phase 仍是 `paused`（同一 goal id、rev 不变），重启后 **0 个** goal 回合。**出处/依据**：`docs/PREVIEW-STOP-SEMANTICS.md:78-88`。**被取代版本**：无——此前正文 `docs/design/26-lifecycle-and-control.md:319` 只写作用域与结果呈现，没有恢复轮数与冷启动相位判定。

- **审批合法性的主体是待决审批腿，不是 owner 实例的相位**。**当前裁决**：判「这条待决审批是否有效」的主体是耐久的 **pending approval leg**，不是操作操作者实例的生命周期相位；`CREATED` / `SETTLED` 本身**不得**为一条对该 owner 真实待决的 leg 制造「无事实」。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:1118`、`:1123`（修复合并在 #738）。**被取代版本**：以 owner 生命周期相位当有效性判据的旧形态——它会把真实待决的腿判成无事实。

- **实验面的启用是一次显式动作，缺项即启动期拒绝**。**当前裁决**：开启该实验面要求下列各项同时成立：绝对、非空、耐久的 wake-intent 文件路径（每个 latch 一行 intent，两个 reviewer 不得互相覆盖）；宿主同时暴露 live review-wake 投递 seam 与 `live.reviewWakeInbox`；其余配置项按同一节列举。缺任一项是**启动期拒绝**（`TEAM_PLUGIN_CONFIG_INVALID`），**绝不静默回落到 Leader 路径**。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:166-176`。**被取代版本**：无——此前该前置清单只存在于发布说明，设计集无落点。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **认可永不清除版本拒绝；启动闸是三个平面，不是一个「可确认的警告」**。**当前裁决**：具体一个 v1/v2 代的 Team **不能启动、也不能冷恢复**——它在任何 agent 被创建**之前**就以 `BLUEPRINT_MIGRATION_REQUIRED` 被拒绝，**认可永不清除它**；权威文档不可读或损坏同样是启动阻断且失败关闭；认可只闸住**v3 信封一致性**这一个诊断平面。**出处/依据**：`docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:1155`；同义见 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:151`（明写「没有认可通道——这是 typed 拒绝，不是警告」）与 `:665`。**被取代版本**：无——`docs/design/04-decision-register.md:203` 只给「冷恢复失败关闭、给 typed 码」，`docs/design/26-lifecycle-and-control.md:406` 只写认可绑定指纹与代次，两处都没把版本拒绝**排除在认可之外**，也没切出「宿主可降级启动 / 具体 Team 不可启动」这条平面边界。

- **目标生命周期进入冻结的案身份；归档在提交时被发现即为 `mutation-stale`**。**当前裁决**：目标的生命周期状态**是**冻结的案/提案身份的一部分——一条在目标存活期获批的扩张，若在提交时发现目标已 `archived`，判 `mutation-stale`；只拒 `disposed` 而让「恢复保留最新覆写」自动生效的组合，**不得**在没有新裁决的情况下变成有效。**出处/依据**：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:792`（A1-13）；同义末句见 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1074`。**被取代版本**：无——`docs/design/26-lifecycle-and-control.md:231` 只覆盖**操作面**（已归档让在途目标失效、已写批准不可消费），`docs/design/23-permission-layers.md:500` 讲的是**实例级 grant** 跨归档—恢复仍是同一个 grant；两者主体不同，本条补的是**变更提交**这一格。

- **提案必须钉住基准代与基准快照，提交按最新代重新校验**。**当前裁决**：治理提案的绑定字段**必填**而不可选——基准代次与基准快照 id（空覆写历史时为代次 0 且快照 id 为空）；提交时按**最新代**重新校验，**不信任**追加期对调用方所给值的 CAS 拒绝。用基准快照 id 而不是基准内容摘要：快照身份加代次已经钉住内容，而追加路径遇到移动的基准会以 `previous-snapshot-id-mismatch` / `generation-conflict` 拒绝。**出处/依据**：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1074`；同源 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:940`（A5-18）。**被取代版本**：无——`docs/design/28-persistence-and-authority.md:227` 只给三张 CAS 失败表，`:230` 明说「语义拒绝属于治理变更权威」把这条产品语义整体推了出去；`docs/design/26-lifecycle-and-control.md:434` 里基准代次只作为去重键出现一次。

- **对「一个基准上只有一个开放案」的澄清：那是不得断言的伪保证，义务是可见性**。**当前裁决**：抑制按**身份**而不按基准；同一基准上不同的请求效应是不同身份，先前那个开放案**不被取代**、仍在待决列表里且可放弃。因此「每个（团队，目标，基准）只有一个开放案」**不是**保证，**不得**被断言或当作断言来测；本阶段的义务是**可见性与可放弃**，不是抑制。**出处/依据**：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1074`。**被取代版本**：`docs/design/26-lifecycle-and-control.md:432` 已经引用了同一条并正确否定该断言，故**不是矛盾**；需要固定的是 `docs/design/26-lifecycle-and-control.md:434` 结尾那句「当前只承诺身份级抑制」的读法——它描述的是**去重键的作用范围**，不是可对外宣称的产品保证；基准级去重与提案记录原子性仍然明确推迟。

- **未认可之前，发布与 Leader 激活必须等待；警告面必须服务尚未 live 的根**。**当前裁决**：在认可之前，受影响的配置操作——**发布**与 **Leader 激活**——必须等待；警告面与干预面必须能服务**尚未 live 的根**，即在冷恢复时发现的漂移必须能在该根变成 live **之前**被确认。**出处/依据**：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:800`（A1-16）。**被取代版本**：无——`docs/design/26-lifecycle-and-control.md:402-406`（§8.1）只规定闸门阻断新工作准入与认可绑定代次，不涉及发布/激活是否等待；`docs/design/29-remote-and-ui.md:212` 只在根清单行记「冷/未 live 注记」。

- **审批面必须给审批者一份非权威的人读意图，且它不构成授权**。**当前裁决**：写侧把已校验的参数投影成**非权威**的人读意图存进耐久审批行（外壳带真实命令/工作目录/超时/沙箱，文件只带路径+摘要+字节数），读侧在待决列表里逐条平铺该意图，Leader 通知追加一行展示副本；**授权仍只认指纹/作用域**，读侧**不得**据展示文本授权或判定。**出处/依据**：`docs/trial/TRIAL-REPORT.md:152`（该条另记真宿主观测：外壳一半已见证，文件写一半未见证，如实登记）。**被取代版本**：无——`docs/design/26-lifecycle-and-control.md:289` 的「审批面最小要求清单」十条里没有这一项，全卷也没有该行字段；`docs/design/25-single-call-permission.md:253` 只定**身份**（团队+实例+效果集指纹+权威世代，绝不含调用 id）。缺这条时审批面可以合法退回盲批。

- **Team 触发的再激活只有三类引导信封，且必须说明「为什么被再次激活」**。**当前裁决**：每一种由 Team 触发的激活都必须携带稳定、模型可读的来源信封，让 Leader 明确知道为什么被再次激活；本阶段直接冻结**已有三类**：控制请求信封 `[team-control requestId=<id>]`、转递信封 `[team-relay] from=<发送方> to=<接收方>`、工作结算信封 `[team-work-settled …]`；配套义务是**不得**为此新增通用通知总线。**出处/依据**：`docs/plans/finished/PR21_work_completion_wakeup_final_fix_guide.md:42`、`:48`、`:53`、`:59`。**被取代版本**：无——`docs/design/26-lifecycle-and-control.md:89`、`:257` 只写了工作结算这一类，另两类的可见前缀与「必须说明为何被激活」这条通则此前零落点；新增第四类唤醒时设计集原本无法判合规。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 治理变更不得部分生效

一次治理变更的语义效果整体成立或整体不成立：不得自动扣减受限期子域、不得改写请求的匹配器、不得返回部分成功，任一部分单独生效即判违规。

边界：存储层允许在任意两个耐久边界之间崩溃截断，截断后只按重放恢复；不得把崩溃截断读作部分提交合法，也不得以多记录写为由把整体失败降级成部分成功。

出处：docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:477-486

被取代：无

覆盖：0#157

### G.2 权限变更发起权按主体与目标分档

审批路由只决定由谁复核，不授予任何普遍的提案发起权；发起权按主体与目标单独限定。

主体分档：Member 不得发起耐久权限变更提案，其一次性请求只能经解析为 ask 的具体操作进入审批面；Leader 可对 Member 发起权限变更提案并进入复核，这是发起权而非批准权；Human User 可对 Member 与 Leader 发起权限变更，但受 teamHardEnvelope 约束，越出信封须交 Human Admin，无可用 Admin 时以 authority-unavailable 终结。

判据：没有发起权的主体提交提案必须被 typed 拒绝；越界且无可用 Admin 的提案必须终局不可批准。

出处：docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:488-511、docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:405-429

被取代：无

覆盖：0#159、0#161、0#164、0#168、2#124

### G.3 同一指纹的重复观察只更新元数据

同一指纹重复观察只更新 lastObservedAt 与 observationCount 等观察元数据，不得新增条目；条目身份即指纹，配置级警告与运行期具体作用域观察各用自己那一套指纹。

判据：同一指纹重复观察后条目数不增；认可只改变提醒状态，不缓存任何权威判定。

出处：docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:669-677

被取代：无

覆盖：0#222

### G.4 兼容性判定只有一个内部权威入口

compatibility 判定只允许一个内部权威入口，分类、严重度、ACK 解释与准入判定同源；其他组件与任何激活路径只能消费该权威的结论，不得复算，也不得维护第二套 WARNING/ACK 解释。

判据：同一件 new work 在不同路径上得到不同分类或不同 ACK 解释即判违规；激活路径以自行解释替代权威结论即判违规。

出处：docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:860-877

被取代：无

覆盖：37#224、37#228

### G.5 准入成功必须在所需 lifecycle 迁移耐久提交之后

只有在所需 lifecycle 迁移耐久提交之后才能对外暴露 admission 成功；提交失败或所需迁移不可用一律 fail closed，不得先暴露成功再补迁移。

判据：出现"工作已运行、耐久状态仍是 SETTLED"或未经迁移提交的 admission 成功即判违规。

出处：docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:1377-1398

被取代：无

覆盖：37#387

### G.6 Root 初始工作投递的模型可见文本固定为工作信封加提示词

Root 初始工作投递的模型可见文本固定为 `[team-work requestToken=<token>] <prompt>`，前缀、token 与提示词之间的空格与换行按此逐字保留。

该前缀是冻结投递契约的一部分；显示面隐藏该信封不改变模型可见字节，改动前缀或省略 token 的写法都不合规。

出处：docs/plans/finished/DSH_Agent_Team_vNext_Team_Create_Minimal_Fix_Plan_20260905.md:246-252

被取代：无

覆盖：42#64、42#65

### G.7 有附加上下文时 Root 投递文本沿用普通 work 拼法

有 attached context 时，Root 投递文本在提示词之后追加空行、`[attached-context]` 标记行、换行与上下文正文，拼法固定为 `<prompt>\n\n[attached-context]\n<context>`；没有附加上下文时不得追加该块。

该块与提示词同属模型可见投递字节，标记的大小写、方括号与换行位置逐字固定。

出处：docs/plans/finished/DSH_Agent_Team_vNext_Team_Create_Minimal_Fix_Plan_20260905.md:254-258

被取代：无

覆盖：42#66、42#67

### G.8 耐久事实每逻辑操作恰好一次，模型可见投递仅至少一次

耐久准入与最终成功事实对每个逻辑操作恰好一次；Root 的模型可见投递在 ambiguous accept/observe 崩溃窗口内只承诺 at-least-once，不扩为 exactly-once inbox。

后果写死：followup 已被接受而空闲等待或物化的结果丢失时，以同一 token 重试存在重复一个 Root turn 的窗口；完成判据不得承诺"重试绝不重复 Root turn"，也不得把 requestToken 当作程序性去重。

出处：docs/plans/finished/DSH_Agent_Team_vNext_Team_Create_Root_Work_Workspace_Fix_Plan_20260905.md:1599-1621、docs/plans/finished/DSH_Agent_Team_vNext_Team_Create_Minimal_Fix_Plan_20260905.md:260-276

被取代：无

覆盖：42#72、42#73、43#426

### G.9 完成通知按目标 Leader 状态选择投递模式

完成通知按目标 Leader 的当前状态选择投递模式：idle 用 followup 开一个新 turn，running 用 steer 进入下一步；不得用非唤醒的 inject 形态投递。

判据：对 running Leader 另起 followup turn、或对 idle Leader 使用 steer / inject 均判违规；投递模式在投递时按当时状态决定，不以空闲等待完成为前提。

出处：docs/plans/finished/PR21_work_completion_wakeup_final_fix_guide.md:26-37

被取代：把运行中的 Leader 一律按 inject 投递的旧形态（同文件 `:26-28`）。

覆盖：45#9

### G.10 转递信封包含中介变体且不构成第四类唤醒

转递信封另有一个合法书写形 `[team-relay:mediated via leader]`，与 `[team-relay] from=<sender> to=<recipient>` 同属转递一类，不构成第四类唤醒，也不新增通用通知总线。

判据：把中介变体登记为新唤醒类别、或为它新增专用通道即判违规。

出处：docs/plans/finished/PR21_work_completion_wakeup_final_fix_guide.md:46-74

被取代：无

覆盖：45#20

### G.11 新建成员的首个 work turn 已按模板模型路由

新建成员的首个 work turn 必须已按模板声明的模型路由生效；不存在首轮回落部署默认模型、下一轮才切到模板模型的窗口。

判据：创建加首个提示词的路径在首轮解析出静态默认模型即判违规；首轮与次轮解析结果不一致即缺陷。

出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:983-997

被取代：无

覆盖：69#273

### G.12 成员创建时冻结的有效策略已含模板模型单元

成员创建时冻结的有效策略必须已含 model 单元，其 layer 为 template、source 为 member-template；冻结之后才补算该单元即缺陷。

判据：激活结果的有效策略缺 model 单元、或该单元的层归属不是 template 即判违规；不得以运行期再次解析掩盖冻结时缺失。

出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:1588-1594

被取代：无

覆盖：69#454

### G.13 准入闸的 requirement 判定取自 live readiness 与物化事实

准入闸的 requirement 判定取自 live readiness 与 materialization 的 production 事实；静态部署配置只能作 bootstrap seed，不得作为运行时事实。

三条边界同时成立：cold / inactive 成员的 materialization 为 not-applicable，不得据此阻断；重启后 readiness 回到 unknown 并重新探测；不得从耐久 telemetry 推断当前 readiness。

判据：静态配置 available 而 live 探测不可达时按配置放行即违规；冷成员因未挂载被阻断、或重启后直接沿用最后一条耐久 telemetry 即违规。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:71-89、docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:145-160

被取代：把静态部署配置当作运行时事实的旧读法（同文件 `:160`）。

覆盖：70#15、70#37

### G.14 放弃的耐久写入失败必须传播且不得声称 abandoned

放弃请求的耐久写入失败必须按 typed close / storage failure 向上传播，不得声称 abandoned；失败后请求保持 pending，仍可再裁决。

禁止把放弃失败当尽力而为吞掉；错误封为一个 typed storage failure，调用方不得收到"已放弃"的结论。

判据：放弃写入失败而返回 abandoned、或请求行被留成不可裁决即违规。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:203-255、docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:257-282

被取代：把放弃写入失败吞掉并回报 abandoned 的旧形态（同文件 `:215-224`）。

覆盖：70#48、70#58

### G.15 建队前置校验由服务端在耐久写入前执行并覆盖全部模板

服务端必须在写任何耐久行之前，对 Team、Leader 与全部 MemberTemplate 的 requirements 求值一次；任一 required 不可用即失败，且零耐久副作用。

前置校验必须枚举 Team 级、Leader 级与全部 MemberTemplate 级 requirements，不能只校验创建输入，也不能只靠 UI 预检；即使某个模板尚无实例，也必须被检查。

判据：required 不可用仍产生耐久 Team bind，或未被使用的模板的 requirement 未被枚举即违规。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:442-450、docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:465-472、docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:490-499

被取代：把前置校验留在单元面、由 UI 预检替代服务端权威的旧形态（同文件 `:446-452`）。

覆盖：70#119、70#126

### G.16 optional requirement 缺失返回 typed 待决并按蓝图指纹耐久接受

optional requirement 不可用时，前置校验须返回 typed 待决结果，人工显式接受后才允许创建；接受记录按 Blueprint contentHash 与作用域耐久，蓝图或作用域变化后旧接受不得自动继承。

判据：无显式接受即创建、或接受记录未绑定 contentHash 与作用域即违规。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:474-483、docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:498-499

被取代：无

覆盖：70#133

### G.17 required 模板不可用必须给修复复检或显式停用两条出口

required 模板不可用时必须允许人工修复后复检，或显式停用该模板后重跑前置校验；不得静默放行。

停用必须写耐久可用性标记并作为后续前置校验的输入；Team 级 fatal 不可用不能通过停用某个模板绕过。

判据：required 不可用直接创建、或停用只改前端状态而未耐久留痕即违规。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:476-487、docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:490-499

被取代：无

覆盖：70#134、70#135

### G.18 Leader 普通模型请求前必须重算请求边界 readiness

Leader 发出普通模型请求前必须在该请求边界重算 readiness，并同时纳入 Team scope、LeaderTemplate scope 与新鲜 readiness；通过、required 阻塞、optional 降级三态分流。

Leader 自身的 template requirement 阻塞时必须挡住 Leader 的普通回合，不得用 team-scope requirement 通过来替代；Recovery 请求模式只在下一个请求边界切回 Normal，同一请求内不得中途切换。

判据：请求边界复用过期 readiness、以 team scope 替代 leader template scope、或在同一请求内切换模式即违规。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:510-542、docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:1022-1030

被取代：无

覆盖：70#144、70#148、70#153、70#312

### G.19 requirement 求值必须使用真实组合与成员自身观察

requirement 求值的 preset 观察必须取真实 rootPresetId 组合结果，声明 minimal 即不得按 standard 观察；Member 的 requirement 求值必须使用该 Member 自己的 actual observation，不得复用 root 的观察结果。

判据：观察到的 preset 与真实组合不一致、或跨成员共用观察结果即违规。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:1066-1077

被取代：无

覆盖：70#324、70#327

### G.20 运行能力按五个维度分离且 requiredness 只约束适用执行边界

运行能力必须区分 Policy、Requirement、Supply、Readiness、Materialization 五个维度，各维度不得互相代替：策略允许不推出已供应，已供应不推出当前可读，可读不推出已挂载。

requiredness 只约束适用的执行边界，不要求 Agent 全天候挂载；没有适用执行边界时不构成故障。

判据：用静态 supply 结论代替 readiness、或用长期挂载要求替代适用边界判定即违规。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:170-178、docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:186-188

被取代：无

覆盖：71#63、71#68

### G.21 Readiness 与物化状态是瞬时的且历史跃迁耐久留痕

Readiness 与 materialization 的当前状态是瞬时的，当前值每次重新观察得到；历史跃迁必须写成耐久 ledger 事实，不得用当前瞬时状态反推历史。

物化状态至少区分 not-applicable、pending、mounted、failed 四态：cold / inactive 为 not-applicable，恢复与 setup 为 pending，适用边界前挂载成功为 mounted，适用边界挂载失败为 failed 并触发阻断。

判据：把瞬时状态当耐久事实、或用四态之外的单一布尔表示物化即违规。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:180、docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:190-199

被取代：无

覆盖：71#64、71#69

### G.22 能力物化四态与适用边界

能力物化状态是四值闭集 `not-applicable | pending | mounted | failed`，required 缺失只有在 applicable execution boundary 上以 `failed` 触发阻断，requiredness 约束的是适用执行边界而不是要求成员 24×7 常驻。

冷或非活跃成员的物化态是 `not-applicable`，其 required MCP 未挂载不构成故障；resume/setup 期间为 `pending`，真正执行新工作前 required 能力物化成功才是 `mounted`。反例：把冷成员的 `not-applicable` 读成 `failed`，会让一个从未被要求使用的成员永久停在故障态。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:186-199
被取代：无
覆盖：71#70, 71#71

### G.23 optional 的两段语义：启动同意与运行期自动降级

optional requirement 的语义分启动与运行两段且互不替代：启动前必须取得用户显式的 DegradationConsent，运行期失联则自动进入 degraded 且不再要求同意。

consent 绑定同一 Team + 不可变 Blueprint contentHash + requirement scope 而耐久，重启不重复询问；运行期降级不阻塞 normal work，只把状态与事件暴露给 UI。反例：把一次 consent 当作永久免责，或在运行期失联时回头索取第二次同意，都改变了两段的分工。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:220-231, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:885-891
被取代：无
覆盖：71#84, 72#251

### G.24 建队前置校验必须全量枚举三类要求

建队前的 requirement 前置校验必须一次枚举 Team 级 requirements、Leader requirements 与全部 MemberTemplate requirements，缺任一类即不合格。

任一 required 未满足即拒绝创建并返回 typed outcome，校验发生在任何成员被创建之前。反例：先建队再逐个模板补校验，等于把启动期问题推迟到运行期暴露。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:237-243, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:821-827
被取代：无
覆盖：71#88, 71#89, 72#231

### G.25 required 缺口的出口只有修复复检与显式停用

required 缺口只有两条出口：修复后经 fresh recheck 通过，或显式停用该模板，不存在第三条旁路。

被停用的模板只能由 Human 在 fresh recheck PASS 后显式重新启用，不得自动启用；Team 级 required 缺口不得通过停用任一模板绕过，此时整个 Team 不可用于无人值守运行。optional 缺口以显式 DegradationConsent 为进入无人值守运行的前提（见 G-2-2）。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:245-248, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:835-847
被取代：无
覆盖：71#90, 71#91, 72#237, 72#239

### G.26 Requirement/Readiness 权威与治理权威分离

Requirement/Readiness 权威独占七件事：requirement 求值、startup preflight、DegradationConsent、模板启停、readiness provider、recovery 派生、当前能力运行状态。

它输出 startupDisposition 与 normalWorkAllowed 两类结论，不产出治理授权；“谁能改什么权限”不归它，因此不并入治理变更服务。反例：把 requirement 求值塞进治理变更服务，会让“缺能力”被读成“无权”。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:254-264, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:799-806
被取代：无
覆盖：71#96, 72#224

### G.27 Control 是统一耐久裁决平面，主体为三值闭集

控制主体（canonical subject）是 `instance | template | team` 三值闭集，三值各有唯一解析来源，未知值一律 fail-closed 拒绝。

Control 是统一耐久裁决平面，instance 只是三个主体之一；恢复期的 inline Human Review 复用同一平面，不新建第二套 HumanReview 服务。反例：为 template 主体另起一套审批台账，等于把“统一裁决平面”读成“instance 专用”。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:373-383, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:585-599
被取代：Control 只接受 instance 单一主体、仅为参数权限服务的旧形态（`docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:587` 记为被泛化的对象）
覆盖：71#138, 71#139, 72#162, 72#166

### G.28 旧耐久控制行不迁移，按 legacy 语义读取

旧耐久行不迁移，一律按原解析语义读取；只有新写入才使用 subject 三值。

旧 `targetInstanceId` 的 ledger 行与 API 经 adapter 归一化为 subject(instance)，对外不再以该字段为本体；旧 request 缺 subject 字段时默认 instance，缺 reviewed payload 字段时默认“无”，两者都保持 legacy 语义。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:383, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:610-616, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:618-630
被取代：无
覆盖：71#140, 72#171, 72#176

### G.29 每个控制点必须声明一种执行耦合

每个控制点必须声明两种执行耦合之一——deferred guarded approval 或 inline reviewed invocation，未声明的控制点不合格。

deferred 保留 operationFingerprint、guard、allow-consumed 这条链；inline 在同一调用栈等待 Human 审核完整的冻结载荷，不以 fingerprint 充当授权身份。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:385-388, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:632-642
被取代：无
覆盖：71#141

### G.30 deferred 控制在等待被取消或断线时耐久关闭且零效果

deferred 控制在等待被取消或断线时，必须耐久关闭或放弃该请求且零效果，下一次 attempt 必须重新审批。

不得留下可被后续裁决复用的悬空请求，也不得把“已放弃”读成“下次免审”；关闭与放弃都是耐久记账，不是等待方本地丢弃。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:390
被取代：无
覆盖：71#143

### G.31 inline 耦合的裁决三结果

inline reviewed invocation 的裁决三结果固定：allow 使当前冻结调用继续执行，deny 与 abort 均零效果并耐久记账。

abort 以增量的关闭/放弃事实落账而不是物理删除请求；被放弃的请求此后不得再被裁决为 allow。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:388, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:644-661
被取代：无
覆盖：72#184

### G.32 恢复审批耐久行必须携带六项

恢复审批的耐久行必须同时含六项：完整 normalized reviewed payload、payloadDigest、decision、principal、time、incident 关联，缺一不合格。

digest 只作审计证据，不得充当 authorization identity；授权身份取自该次调用自身的身份要素，不能由展示载荷的摘要替代。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:408-412
被取代：无
覆盖：71#153, 71#154

### G.33 Recovery 是派生读数，不是耐久模式标志

Recovery 是 requirements × readiness × materialization 三项输入的派生读数，禁止落成耐久 RECOVERY 权威标志。

允许且仅允许写 recovery-incident-opened 与 recovery-incident-closed 两条耐久事实，用途限于审计关联，恢复判定不得读它；判定只按声明式字段比对，不做“这是不是恢复工作”的语义判定。反例：把 incident 事实当成“处于恢复中”的权威，等于用审计记录回填状态机。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:315-326, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:808-817
被取代：无
覆盖：71#115, 71#117, 71#118, 71#147

### G.34 回到 normal 的两项条件与生效边界

回到 normal 仅由两项同时成立决定：fresh Blueprint requirement evaluation 通过，且 applicable materialization 成功。

恢复的生效边界是下一次 execution boundary，不改写当前 recovery turn 已经发出的执行。反例：在一次 recovery turn 中途因读数转好就改写其剩余步骤，属于越过生效边界。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:400-402
被取代：无
覆盖：71#148, 71#149

### G.35 恢复期权限只减不增

RecoveryAuthority ⊆ NormalAuthorizedSurface − UnavailableCapabilities，恢复期永不多出权限。

已经开始的工作不被追溯取消，只在下一 applicable boundary 阻塞；恢复成员即使自身 required capability 缺失，仍可使用其余仍被原授权允许的能力做取证与修复，但不得因此获得任何新增能力。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:332-347
被取代：无
覆盖：71#124

### G.36 Recovery Turn 的操作面按 effect 判定而非工具名

Leader 自身必需能力缺失时可进入 Recovery Turn，且该回合内每一次真实执行尝试都重新审批，禁止复用上一次批准。

允许面按 effect 而非工具名界定：read/inspect/collect/list-pending-control、recheck/diagnostic、lifecycle/control 以及原本就有权使用的本地恢复能力可执行；任何使另一 Agent 开始新执行的 operation（至少 delegate 与 follow-up，以及未来同等 effect 者）必须同步 Human Review。反例：以工具名白名单放行一个改名后的新执行入口，等同于绕过恢复期审批。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:353-367
被取代：无
覆盖：71#129, 71#131, 71#132

### G.37 required 中断按 Team 级与模板级分层放行

Team 级 required 中断时全部 normal work 阻断，仅 recovery/control/diagnostic/lifecycle 四条路径放行；模板级 required 中断只阻断该模板的 normal work。

模板级恢复按收窄后的原授权放行，未受影响的模板照常工作；两类中断都只在下一 applicable boundary 生效，已经开始的工作不被追溯取消。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:332-337, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:867-883
被取代：无
覆盖：72#247, 72#249

### G.38 recovery mode 下不可执行的 operation 由 runtime typed-reject 并给出提示

recovery mode 下不可直接执行的 operation 由 runtime 以 typed 拒绝挡回，并返回 model-facing 提示要求停止重复尝试、转为不依赖该 operation 的工作。

该回合不要求拼装 recovery 专用预设或隐藏全部不允许工具；模型可见面收缩只能作为纵深防御，不得替代执行期的 typed 拒绝。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:418-424
被取代：无
覆盖：71#159

### G.39 延期只允许削减 surface，不得削弱执行闸

延期只允许削减 surface（recovery 专用预置、模型可见面收缩等），execution gate 不得延后，任何延期都不得削弱当期 runtime authority。

由此，“surface 还没做”不构成放宽执行边的理由——surface 可晚做，execution gate 不能晚做。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:557
被取代：无
覆盖：71#188

### G.40 requirement 约束按 operation impact class 与依赖 scope 判定

requirement 是否约束某次操作，按该操作的 impact class 与其依赖 scope 判定，禁止仅按 ActionCategory 推断。

每个可执行动作须带明确的 requirement impact 元数据，覆盖 normal model turn、follow-up、delegate、create-member、wake-like send-message、纯协调、lifecycle、control、read/inspect；缺元数据的动作不得默认放行，也不得默认阻断。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:849-865
被取代：无
覆盖：72#242

### G.41 控制主体是 instance / template / team 三元闭集

Control 的 subject 是 `instance | template | team` 三元闭集，旧的 instance-only 语义保留为其中 instance 一支的子集，不构成第四种 subject。

template subject 按模板整体寻址，team subject 按整个 Team 寻址，instance subject 仍以单个成员身份寻址，三者不得互相顶替。`template` / `team` 两支只用于不作用于运行中成员的环境处置（如 §G.52 的 template disable）；任何针对运行中成员的治理动作必须用 `instance` subject，仅凭模板身份确定操作对象不合格（`06` A2.7，登记见 `dev/engineering/core-spec-control.md` 的 C2）。新增任何取值必须另起一条决策并同时提升 payload 版本，运行期不得扩展该闭集。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:548-557

被取代：无

覆盖：73#133, 73#135

### G.42 旧实例寻址字段只作读适配，不升级为主体

legacy 的 `targetInstanceId` 只作只读适配器输入，归一为 instance subject；适配器必须是映射式（单 id → instance subject），缺失或歧义即失败关闭。

它不写回耐久行、不做数据迁移、不改 wire，也不得被提升为第四种 subject 或与 canonical subject 并列并存。旧 instance 行与 API 保持可读可用，canonical 化只在内部加性归一，不破坏旧读。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:559-571, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:742-744

被取代：无

覆盖：73#137, 73#139, 73#190

### G.43 跨 Agent 恢复工作走同一调用内的内联复核

跨 Agent 的 Recovery 工作不走异步审批队列，复核结论作为该次执行同一调用内的前置门。

放行即继续本次调用，拒绝即零效果，断开或中止即耐久关闭或放弃且零效果；每次 Recovery 派发尝试都重新审批，不复用上一次的批准。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:573-602, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:623

被取代：无

覆盖：73#148

### G.44 复核载荷是冻结的完整规范化闭集

复核载荷是完整规范化后冻结的对象，字段缺失即拒绝，禁止部分填充或以默认值补齐。

载荷至少含工具名、根会话身份、请求令牌、subject、参数 / 工作提示 / 附带上下文、执行模式，以及绑定该规范化载荷与本次执行的 `payloadDigest`；摘要不符即拒，UI 展示的载荷与实际执行使用同一个冻结对象。作用域指纹不是授权要件，授权仍由作用域与摘要决定。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:604-621

被取代：无

覆盖：73#151, 73#152

### G.45 需求面由五个角色分担，各自只有一个写入者

需求面固定为五个角色：需求权威负责当前环境是否满足运行条件的求值，substrate 解析器给出实际将运行的 substrate plan，物化器按 per-server 的请求边界落地，需求闸按求值与 requiredness 给出 allow / block / degrade，账本遥测只记录已发生的求值与 outage 事实；五者各自只有一个写入者。

预检、创建后兼容性、实际 mount 与 persona overlay 必须消费同一个 substrate plan，UI 读取该 plan 而不是产生第二个权威；投影、remote 与 client 只是只读适配或呈现，不得反推权威。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:26-72, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:209-237, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:241-251, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:691-699

被取代：无

覆盖：73#8

### G.46 需求权威的输出是四字段闭集

需求权威对每个 scope（team / leader / template / instance）输出 requiredness、supply、readiness、materialization 四个字段，取值各为闭集。

取值枚举固定：requiredness = none / optional / required；supply = configured / missing；readiness = unknown / reachable / unreachable，且必须携带来源、观测时刻与原因；materialization = not-applicable / pending / mounted / failed。readiness 与 materialization 不是历史事实的恢复物：进程重启后重新置为 unknown / not-applicable，再做新鲜探测。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:222-235, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:280-295, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:410

被取代：无

覆盖：73#49

### G.47 需求权威不产出治理授权

需求权威不产出治理授权，也不得替代治理面对 ask / deny 的判定。

需求求值只回答当前环境是否满足运行条件；policy 的 allowed / denied 是与 requirement 并列的独立轴，两者不得互相推导，也不得用一侧的结果顶替另一侧。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:209-237, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:280-282

被取代：无

覆盖：73#50

### G.48 applicable work boundary 上物化失败即阻断普通工作

applicable work boundary 上 materialization = failed 即阻断该边界的普通工作，恢复面仍放行。

readiness = reachable 不抵消 materialization = failed：服务本身可达而 Agent-local mount 失败属于这一类，判据是物化结果而不是可达性。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:309-319

被取代：无

覆盖：73#73

### G.49 optional 依赖不可达时的运行期降级

optional requirement 不可达时，首次启动必须存在 DegradationConsent，运行中自动进入 degraded 且普通工作继续，outage 状态与原因写入耐久遥测。

可选依赖的不可达不阻断普通工作，也不升级为治理拒绝；它只改变运行状态与遥测内容，不改变 policy 的 allowed / denied。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:321-331, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:424-439, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:490-496

被取代：无

覆盖：73#75

### G.50 预检对象固定三级

预检对象固定三级：Team 级 requirements、Leader 级 requirements、全部 MemberTemplate 的 requirements；缺任一级即判预检未完成。

预检面向无人值守场景，发生在创建或进入运行之前；三级之间不得只检查其中一级就宣告预检通过。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:414-422

被取代：无

覆盖：73#96

### G.51 DegradationConsent 的字段闭集与键控

DegradationConsent 记录 rootSessionId、blueprintContentHash、scope、templateId、domain、name、acceptedBy、acceptedAt，并键控到 requirement 指纹。

同意只覆盖它签字的那一个 requirement 指纹：同一不可变 Blueprint 的同一 requirement 重启不重复询问；Blueprint 内容哈希或所选环境代次变化产生新指纹，旧记录不自动覆盖新问题。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:424-439

被取代：无

覆盖：73#99

### G.52 template disable 是耐久环境处置，不是治理拒绝

template disable 是耐久环境处置，不是治理 deny，也不得用于绕过 Team 级 required。

Team 级 required 不可用必须修复，disable 不是它的替代路径；Template 级 required 不可用才允许以 Human 显式 disable 该模板作为处置。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:441-446

被取代：无

覆盖：73#103

### G.53 恢复后不自动 re-enable

环境恢复后 recheck PASS 不自动 re-enable，必须 Human 显式 enable 才恢复普通工作；自动恢复最多推进到「可 recheck」这一步。

enable 是环境处置动作，不产生也不替代任何治理面的 allow / deny 判定。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:448-455

被取代：无

覆盖：73#105, 73#106

### G.54 Team 级与模板级 required 失败的阻断范围不同

Team 级 required 失败暂停全部普通工作准入，只保留恢复、控制、诊断、生命周期四面可用；模板级 required 失败只阻断该模板的普通工作准入，团队级与其他模板不受影响，受影响模板仍可运行恢复回合。

两级阻断的作用范围不同，不得把模板级失败上升为团队级暂停，也不得把团队级失败压缩成单模板阻断。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:475-488

被取代：无

覆盖：73#113, 73#115

### G.55 需求闸的输入必须含 action 的 effect 元数据

需求闸的判定输入必须含 action 的 requirement / execution impact metadata（影响面与依赖 scope），禁止只按 READ / WORK / CREATION / COORDINATION / LIFECYCLE 类别或工具名推断。

effect classification 本身是权威：同一入口因参数不同而落在不同 scope 时，按 effect 判定，不按类别判定。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:522-524, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:540-542

被取代：无

覆盖：73#127

### G.56 需求闸按操作类别 × requirement scope × Recovery 给结论

需求闸按「操作类别 × requirement scope × 是否处于 Recovery」三轴给出 allow / ask / deny / unavailable 之一，四类结论互斥。

控制裁决、inspect / list / collect、archive / restore / dispose、纯耐久协调与 Human recheck / governance 恒为可用；普通模型回合在工作 scope 降级时阻断，但恢复回合放行；唤醒执行的 send-message 归类为跨 Agent 工作效果并升级为同步复核；delegate / follow-up 在 Recovery 下的派发需要 Human 参与。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:526-542

被取代：无

覆盖：73#129

### G.57 Recovery Incident 只记录审计事实，不是授权来源

Recovery Incident 只记录审计事实（opened / closed），不得充当授权来源；是否允许工作只看 requirement 的重新求值。

字段闭集：opened 含 incidentId、requirement / scope、detectedAt、trigger；closed 含 incidentId、recoveredAt、duration。新增 incident 事实族必须先登记进事实类型登记表再启用。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:627-647

被取代：无

覆盖：73#157, 73#158

### G.58 动态面统一用 Desired / Committed / Application 三段表达

所有动态面统一以 Desired、Committed、Application 三段表达，禁止用单一布尔表示「已生效」。

Application 的结果闭集是 applied / blocked / failed；pending 表示尚未落地，不得当作 applied 展示或判定。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:653-662

被取代：无

覆盖：73#163, 73#164

### G.59 cold 成员的 not-applicable 是合法终态

Agent 处于 cold 时，已提交的 allow 其 Materialization = not-applicable，不得记 failed，也不得阻塞该模板的普通工作。

not-applicable 是 cold 成员的合法终态；恢复时按新求值重新落地，不补记失败、不追溯改判成 failed。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:297-307, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:664-669

被取代：无

覆盖：73#165, 73#166

### G.60 Agent resume 的落地顺序是 pending → mounted → applied

Agent resume 的落地顺序固定为 pending → mounted → applied，任一步失败停在对应态并显式披露。

不得跳过 mounted 直接 applied：mounted 是实际装配完成的事实，不能由「已提交」推得。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:671-677

被取代：无

覆盖：73#167, 73#168

### G.61 mount 失败不回写已提交，也不回滚耐久策略

mount 失败时 Committed 保持 allow、Materialization = failed，由需求闸按 requiredness 决定阻断还是降级。

materialization = failed 不得回写 Committed：已裁决与已落地是两条独立轴，回写即混淆两者。物化失败既不得回滚耐久策略，也不得继续沿旧的更宽 surface 运行，只能阻断或降级。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:679-687

被取代：无

覆盖：73#169, 73#170, 73#171

### G.62 Recovery 回合可在仍缺 required 能力时启动

Recovery 回合允许在仍缺 required capability 时启动，未被涉及的能力按原判定执行——ask 仍是 ask、deny 仍是 deny。

Recovery 的授权面是普通授权面的子集减去不可用能力，进入 Recovery 不得把 deny 变 ask、把 ask 变 allow、扩大文件系统 scope、绕过权限变更信封或外部硬界、获得原本没有的 bash / 写 / MCP；它只允许成员在剩余原授权上继续取证与修复。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:910, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:500-518

被取代：无

覆盖：72#257

### G.63 Recovery 的退出条件是三项同时成立

Recovery 的退出条件是 fresh requirement 求值 PASS、需要物化的 applicable 能力物化成功、并从下一个 boundary 起生效；退出只由重新求值决定，不设耐久 Recovery 标志位。

退出带来的是回到普通判定，不是把 Recovery 期间缺过的能力补授；中途升级授权不是 Recovery 的合法路径。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:912-916, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:647

被取代：无

覆盖：72#259, 73#159

### G.64 RecoveryState 是派生值，没有写入面

不设耐久 Recovery 模式标志；RecoveryState 的取值闭集是 none / needs-recovery / recovering / recovered，全部由 Blueprint requirements、模板可用性、新鲜 readiness 与 applicability / materialization 派生，没有写入面。

进程重启后按同一组输入重建状态，不把历史事实当作当前真值。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:918, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:459-473

被取代：无

覆盖：72#260, 73#109, 73#111

### G.65 Recovery 期间当前回合冻结，恢复只在下一个 boundary 生效

Recovery 期间当前回合冻结，恢复只从下一个 request / work 边界生效，在飞请求不切换权限面。

边界之后的新请求按恢复后的普通判定执行；在飞请求保持它被准入时的判定。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:649

被取代：无

覆盖：73#160

### G.66 Leader 存活判据与 TeamSession 缺失的陈旧裁决

Leader 的存活判据是绑定的 TeamSession 存在，残留的 leader 成员行不构成存活；TeamSession 不存在时，对 Leader 的控制裁决判为 `target-stale` 并写下耐久 `stale-denied`。

因此「有成员行」与「有 TeamSession」冲突时以后者为准：成员行残留只说明历史，不说明还存在可裁决的目标。

该判定发生在任何执行效果之前，先落耐久事实再向调用者报错，因此崩溃不会留下悬空的允许。

出处：docs/plans/finished/dsh-agent-team-rc2-repair-plan.md:231-242
被取代：无
覆盖：74#72

### G.67 完成通知的忙闲分派

完成通知的投递按目标当前忙闲二选一：目标没有在跑的 turn（idle）时以 followup 投递，并由这次投递起一个新的 turn；目标有在跑的 turn（running）时以 steer 注入当前 turn，注入点是最近的 step boundary。

两条路径不得互换、不得合并成一条：互换会让「起新 turn」与「注入当前 turn」两种效果错位，合一则等于取消忙闲这一维判据。

running 分支不得额外叠排一个完整的 future turn：通知进入当前 turn 的最近 step boundary，而不是在队列里生成一个等待执行的整轮。

出处：docs/plans/finished/dsh-agent-team-work-completion-wakeup-architecture.md:381-391，:395-402，:406-414
被取代：无
覆盖：77#116、77#117、77#120、77#123、77#124

### G.68 并行完成的自然合并

并行多笔工作完成时合并为一次唤醒：首笔完成把 idle 的 Leader 唤醒之后，其余完成一律 steer 进同一个当前 turn，形成的形态是 1 个唤醒 turn 加 N 条当前 turn 的完成输入。

可核对判据是 turn 数而不是消息数：N 笔完成不得形成 N 个排队等待执行的 future turn。

合并来自忙闲分派本身，不需要额外的 wake budget，也不需要 Team 侧另建合并状态机。

出处：docs/plans/finished/dsh-agent-team-work-completion-wakeup-architecture.md:418-449
被取代：无
覆盖：77#127、77#128、77#129、77#130、77#131、77#132

### G.69 完成通知的投递成功边界

完成通知的投递成功判据是消息被 followup 或 steer 接受；通知生命周期与目标 turn 的生命周期解耦，投递成功不要求目标 Leader 的整个新 turn 成功，目标 turn 的失败也不回收或改写通知结论。

不以目标空闲（等待 whenIdle）作为投递完成前提，也不以会话持久化落地（ensureMaterialized）作为成功条件：两者都会把「通知已送达」错绑到目标侧状态。

这一侧与「没有确认、没有重投」不矛盾：端口不确认的是目标是否处理了通知，已确认的是消息已被接受。

出处：docs/plans/finished/dsh-agent-team-work-completion-wakeup-architecture.md:455-471，docs/plans/finished/dsh-agent-team-work-completion-wakeup-implementation-plan.md:558-580
被取代：无
覆盖：77#136、77#138、77#139、77#140、77#141、78#150

### G.70 投递返回时机与被禁耦合形态

正确形态的顺序固定为：完成结算 → 入队或 steer 通知 → 投递方返回；投递在消息被接受后立即返回，不等待目标的整个 turn。

被禁形态是「结算 → 唤醒 → 等待 Leader 整个 turn → 返回」：它把通知生命周期与目标 turn 耦合，一次目标侧的长 turn 会拖住结算后的通知路径。

通知不跨越目标的 turn 边界，因此返回时机与目标 turn 的成败、时长都无关。

出处：docs/plans/finished/dsh-agent-team-work-completion-wakeup-architecture.md:473-490，:477-481
被取代：无
覆盖：77#143、77#144、77#145、77#146

### G.71 完成通知与审批通知不可合并

完成通知的唤醒投递由独立投递路径承担，不复用审批通知的根输入投递路径；两者在 provenance、忙闲调度、成功边界三处判据都不同，不得为了统一而合并成一个通用通知服务。

三处差异各自可核对：provenance 不同（两者使用不同的来源信封）；忙闲调度不同（完成通知按 followup/steer 分派，审批通知走它自己的投递顺序）；成功边界不同（完成通知以消息被接受为成功）。

当前只有这两类通知，新增类别不得为此引入通用通知总线或统一服务。

出处：docs/plans/finished/dsh-agent-team-work-completion-wakeup-architecture.md:633-660，docs/plans/finished/dsh-agent-team-work-completion-wakeup-implementation-plan.md:522-524
被取代：无
覆盖：77#201、78#140

### G.72 忙闲竞态的原生语义

投递时的忙闲竞态不加锁、不建 Team 侧状态机：按宿主的原生语义，检查到 idle 就 followup、否则 steer，检查之后的状态变化由宿主自行吸收。

两种交错的可观察结果是固定的：running → idle 之后调用 steer，宿主可以启动这个 idle agent；idle → running 之后调用 followup，消息进入 next-turn 队列。

两种结果都不是故障，因此不得为消除竞态引入第二套忙闲状态或额外锁。

出处：docs/plans/finished/dsh-agent-team-work-completion-wakeup-implementation-plan.md:584-602
被取代：无
覆盖：78#155、78#160

### G.73 Alpha.6 归属路由入口取代旧 Leader 通知器

启用 Alpha.6 的 Team 上，旧 Leader 通知器由唯一归属路由入口取代：归属由该入口按路由规则判定，不得按 request.kind 单独触发 Leader 通知，也不得让新旧两个通知器同时发送。

Handoff 与 Escalation 必须为新的接收者提供可用的 WorkChanged 唤醒源；只改归属而不供给唤醒源，会让新接收者永远收不到待办。

出处：docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:213
被取代：无
覆盖：126#49

### G.74 委托决策的三类可信主体

用于委托决策的可信输入必须区分 Reviewer、OperationOwner、Requester 三类主体，三者身份不同且各有固定来源：Reviewer 的真实实例、Template、Session 取自运行时可信身份绑定，OperationOwner 取自本次工具操作对应的可信成员与操作清单，Requester 只表明谁提交了请求。

三者不得互替：不得以 requester、工具 owner、label 或自由文本摘要替代操作所属成员的 Template；Member 委托还要求当前唯一 Officer 存在且与 Reviewer 的实例、模板一致，缺失或有多个同模板实例时失败关闭而不是任选一个。

这三类主体是概念区分而不是固定字段清单：字段形状可随实现调整，区分本身不是可选项。

出处：docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:63，:116-121
被取代：无
覆盖：125#14、125#19

### G.75 旧 Blueprint 与旧决议的兼容边界

对不含 `reviewRouting` 的旧 Blueprint、旧 Team 与旧决议行，维持既有原生审批与权限行为，字段缺席时沿用既有 decider 权威映射；但新 Officer 的决议不得因为能力字段缺席而按旧 Member 角色获批。

兼容的对象是「旧数据加原生角色路径」，不是「新角色走旧规则」：字段缺席只说明这份数据早于新语义，不构成授权依据。

出处：docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:176-177，:327
被取代：无
覆盖：125#34、125#58

### G.76 委托失败关闭清单

以下任一情形都拒绝 Member 委托：无可信 owner、无可信工具身份、无可信 Reviewer 模板、Blueprint 例外无法判定、当前 Case/leg 失配、权限代际漂移、操作效果或作用域与 PA 失配、Handoff 已改变归属；拒绝的结果是零未授权 allow、零未授权 grant、零未授权消费。

拒绝不重开审批、不伪造 Leader、不把「不能投递」当成默认批准；合法委托确实无法启用时保留待办，并按 Blueprint 的 hold/leader 策略处理。

出处：docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:279-282
被取代：无
覆盖：125#51

### G.77 审批归属的确定性优先级闭集

归属判定按固定优先级闭集求值，同一输入必得同一输出：无有效待审 leg → 无待办；权限法律要求 Human 或无合法 resolver → 原生人类路径；固定 Leader 职责 → Leader；已有有效 Handoff 或合法接管 → 覆盖后的接收者；实际 OperationOwner 的模板等于 Officer 模板（Officer 自问）→ Leader；模板 × 可信工具的显式 Leader 例外 → Leader；Officer 不可用 → 按 Blueprint 的 hold/leader 策略；Officer 状态不可判定 → hold 且不自动 Leader 接管；其余可委托的普通工具 ask → 专职 Officer；其余不可委托 leg → 原生 resolver 或 hold/不可路由。

Officer 不可用的判定必须先于默认 Officer，否则默认分支会吞掉不可用分支；自问与 Leader 例外都以实际 OperationOwner 的模板 × 可信工具为准，不得按 request.kind 单独分流。

该表是确定性判定而不是偏好排序：同一 Case、同一 leg、同一权威状态下重复求值得到相同归属与原因。

出处：docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:130-145
被取代：无
覆盖：126#33

### G.78 同模板实例规则一致与选择器禁令

同一 MemberTemplate 的所有实例在启动时规则完全一致；路由不得用 instanceId 或 label 选择器区分收件人，出现这类选择器即拒绝该配置，而不是按它挑一个实例。这条一致性是当前 Blueprint 语法的表达力上限，不是对 `06` C3.2 / C3.3 的满足：逐实例规则差异属【设计空白】，需要新增实例级作者面与编译期推导（登记见 `dev/engineering/core-spec-control.md` 的 C1）。

需要区分接收者的情形由显式的当前 leg 转交事实表达，不由实例级选择器表达；实例级规则属于当前 Blueprint 不定义的未来能力。

出处：docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:183，docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:120-121
被取代：无
覆盖：126#41

### G.79 实验面的运行时紧急停用开关

实验面必须有默认关闭的运行时开关作为紧急停用手段，其启用状态不依赖不可变 Blueprint 的可编辑性；关闭后立即停止产生新的 Officer 决议与委托，新工作按 Leader 路径处理。

回滚是关闭开关，不是回退二进制、不是编辑冻结蓝图；已进入待决的 leg 在关闭后仍可由 Leader 或 Human 合法决议，已发出的 grant 不被回滚，而交由既有守卫与消费规则处理。

对已启用新版本 Blueprint 的 Team，不得降级到不认识该版本的二进制，因此二进制回退不是本条的替代路径。

出处：docs/plans/memo/alpha6-review-separation/alpha6-execution-plan-20261102.md:211-221
被取代：无
覆盖：127#41

### G.80 恢复态的 typed 拒绝与模型指引

模型可见但当前恢复态不允许执行的工具调用，必须返回闭词表内的 typed error 并附模型可读的指引：指明当前状态不可执行该操作、不要在当前状态重试、改做恢复安全的工作；不得静默把该工具从模型可见面隐藏，也不得把它泛化成 internal-error。

该回退形态只属于「模型仍看得见、但恢复态不允许执行」这一格：工具因恢复态不可用不是策略拒绝，错误正文要说明被阻断的 requirement 尚未恢复，而不是宣称操作本身非法。

判词取值来自闭集，同一情形每次给出同一判词；把不同恢复原因压成同一条泛化错误，会让模型无法区分「现在别试」与「这次就是不行」。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:774-781
被取代：无
覆盖：73#199

### G.81 同一 boundary 的先判后评估次序

同一 request boundary 内先观测并判 confirmed loss，再做 requirement 评估并给出 fail-closed 结论；清理与退役只能作为同一 owned preparation step 的收尾，不得先删除运行时挂载再被 reconcile 在同一 boundary 重挂而把故障洗掉。

次序的可核对判据是同一 boundary 的输出：loss 已确认时该 boundary 的结论必须是 blocked / failed，而不是「已自愈」。

禁止的形态是「先移除运行时挂载 → 同一边界重新挂载 → 观测不到故障」；跨 boundary 的 fresh mount 属于正常 reconcile，不在禁令之内。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:619-633
被取代：无
覆盖：85#175

### G.82 业务就绪状态的唯一权威

业务就绪状态只由 request boundary 的 pull-probe 观测改变；工具面变化事件只能把 witness 标成 dirty / recheck-needed 并触发合并后的延迟探测，不得直接改写 readiness，也不得直接判 unreachable。

最终判定必须回到同一条 canonical probe：事件是加速感知的提示而不是状态源，把事件当状态会在一次 generation swap 的中间窗口产生假阳性。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:686-738
被取代：无
覆盖：85#194
