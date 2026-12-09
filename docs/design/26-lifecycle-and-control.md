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

【设计空白】冻结 Architecture 的 §23–§31 通篇不含同步 / 异步委派语义：§23 只分协调事实与第一人称事实（`:1726-1783`），§24 只讲消息地址与投递（`:1786-1819`），§25 只讲控制与裁决（`:1821-1867`），§29–§31 只讲状态机、归档与驻留（`:2026-2208`）。现存的同步 / 异步语义唯一出处是 issue #1 的修复计划 CCR-2 / CCR-3 / CCR-4（`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md:204-267`）。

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

**触发面本身缺一半。** 恢复与销毁在工具面没有入口（§8 的两行均写"无工具入口，操作者未规定"，`docs/design/26-lifecycle-and-control.md:369-370`），两者的操作者身份在冻结设计里缺失（§1.6）。因此"恢复与委派竞争"不仅在规则上无裁决，在触发面上也缺一方：能发起的是委派，恢复只能由服务层的内部路径产生。把这种情形当成"两者并发、需要一个规则"之前，先要有一个被规定的恢复发起者；缺这一半，竞争问题本身不成立，也不能据此假定恢复一定会发生或一定不发生。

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
- 【设计空白】同步 / 异步委派语义只在修复计划层存在，冻结架构未定义（§3.1）。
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

- **Stop 之后是暂停，不是销毁，也不是继续跑**。**当前裁决**：该 Member 的后续自动回合数为 **0**；显式 `goals/resume` 可以恢复，恢复后只启动**恰好 1 个**回合，随后目标按正常规则继续。同一个 `DSH_HOME` 上 SIGTERM + 重启（团队域被 adopt）后，通过本入口停止且未被 resume 的 Member，耐久 phase 仍是 `paused`（同一 goal id、rev 不变），重启后 **0 个** goal 回合。**出处/依据**：`docs/PREVIEW-STOP-SEMANTICS.md:78-88`。**被取代版本**：无——此前正文 `docs/design/26-lifecycle-and-control.md:309` 只写作用域与结果呈现，没有恢复轮数与冷启动相位判定。

- **审批合法性的主体是待决审批腿，不是 owner 实例的相位**。**当前裁决**：判「这条待决审批是否有效」的主体是耐久的 **pending approval leg**，不是操作操作者实例的生命周期相位；`CREATED` / `SETTLED` 本身**不得**为一条对该 owner 真实待决的 leg 制造「无事实」。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:1118`、`:1123`（修复合并在 #738）。**被取代版本**：以 owner 生命周期相位当有效性判据的旧形态——它会把真实待决的腿判成无事实。

- **实验面的启用是一次显式动作，缺项即启动期拒绝**。**当前裁决**：开启该实验面要求下列各项同时成立：绝对、非空、耐久的 wake-intent 文件路径（每个 latch 一行 intent，两个 reviewer 不得互相覆盖）；宿主同时暴露 live review-wake 投递 seam 与 `live.reviewWakeInbox`；其余配置项按同一节列举。缺任一项是**启动期拒绝**（`TEAM_PLUGIN_CONFIG_INVALID`），**绝不静默回落到 Leader 路径**。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:166-176`。**被取代版本**：无——此前该前置清单只存在于发布说明，设计集无落点。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **认可永不清除版本拒绝；启动闸是三个平面，不是一个「可确认的警告」**。**当前裁决**：具体一个 v1/v2 代的 Team **不能启动、也不能冷恢复**——它在任何 agent 被创建**之前**就以 `BLUEPRINT_MIGRATION_REQUIRED` 被拒绝，**认可永不清除它**；权威文档不可读或损坏同样是启动阻断且失败关闭；认可只闸住**v3 信封一致性**这一个诊断平面。**出处/依据**：`docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:1155`；同义见 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:151`（明写「没有认可通道——这是 typed 拒绝，不是警告」）与 `:665`。**被取代版本**：无——`docs/design/04-decision-register.md:203` 只给「冷恢复失败关闭、给 typed 码」，`docs/design/26-lifecycle-and-control.md:396` 只写认可绑定指纹与代次，两处都没把版本拒绝**排除在认可之外**，也没切出「宿主可降级启动 / 具体 Team 不可启动」这条平面边界。

- **目标生命周期进入冻结的案身份；归档在提交时被发现即为 `mutation-stale`**。**当前裁决**：目标的生命周期状态**是**冻结的案/提案身份的一部分——一条在目标存活期获批的扩张，若在提交时发现目标已 `archived`，判 `mutation-stale`；只拒 `disposed` 而让「恢复保留最新覆写」自动生效的组合，**不得**在没有新裁决的情况下变成有效。**出处/依据**：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:792`（A1-13）；同义末句见 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1074`。**被取代版本**：无——`docs/design/26-lifecycle-and-control.md:221` 只覆盖**操作面**（已归档让在途目标失效、已写批准不可消费），`docs/design/23-permission-layers.md:500` 讲的是**实例级 grant** 跨归档—恢复仍是同一个 grant；两者主体不同，本条补的是**变更提交**这一格。

- **提案必须钉住基准代与基准快照，提交按最新代重新校验**。**当前裁决**：治理提案的绑定字段**必填**而不可选——基准代次与基准快照 id（空覆写历史时为代次 0 且快照 id 为空）；提交时按**最新代**重新校验，**不信任**追加期对调用方所给值的 CAS 拒绝。用基准快照 id 而不是基准内容摘要：快照身份加代次已经钉住内容，而追加路径遇到移动的基准会以 `previous-snapshot-id-mismatch` / `generation-conflict` 拒绝。**出处/依据**：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1074`；同源 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:940`（A5-18）。**被取代版本**：无——`docs/design/28-persistence-and-authority.md:227` 只给三张 CAS 失败表，`:230` 明说「语义拒绝属于治理变更权威」把这条产品语义整体推了出去；`docs/design/26-lifecycle-and-control.md:424` 里基准代次只作为去重键出现一次。

- **对「一个基准上只有一个开放案」的澄清：那是不得断言的伪保证，义务是可见性**。**当前裁决**：抑制按**身份**而不按基准；同一基准上不同的请求效应是不同身份，先前那个开放案**不被取代**、仍在待决列表里且可放弃。因此「每个（团队，目标，基准）只有一个开放案」**不是**保证，**不得**被断言或当作断言来测；本阶段的义务是**可见性与可放弃**，不是抑制。**出处/依据**：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1074`。**被取代版本**：`docs/design/26-lifecycle-and-control.md:422` 已经引用了同一条并正确否定该断言，故**不是矛盾**；需要固定的是 `docs/design/26-lifecycle-and-control.md:424` 结尾那句「当前只承诺身份级抑制」的读法——它描述的是**去重键的作用范围**，不是可对外宣称的产品保证；基准级去重与提案记录原子性仍然明确推迟。

- **未认可之前，发布与 Leader 激活必须等待；警告面必须服务尚未 live 的根**。**当前裁决**：在认可之前，受影响的配置操作——**发布**与 **Leader 激活**——必须等待；警告面与干预面必须能服务**尚未 live 的根**，即在冷恢复时发现的漂移必须能在该根变成 live **之前**被确认。**出处/依据**：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:800`（A1-16）。**被取代版本**：无——`docs/design/26-lifecycle-and-control.md:392-396`（§8.1）只规定闸门阻断新工作准入与认可绑定代次，不涉及发布/激活是否等待；`docs/design/29-remote-and-ui.md:212` 只在根清单行记「冷/未 live 注记」。

- **审批面必须给审批者一份非权威的人读意图，且它不构成授权**。**当前裁决**：写侧把已校验的参数投影成**非权威**的人读意图存进耐久审批行（外壳带真实命令/工作目录/超时/沙箱，文件只带路径+摘要+字节数），读侧在待决列表里逐条平铺该意图，Leader 通知追加一行展示副本；**授权仍只认指纹/作用域**，读侧**不得**据展示文本授权或判定。**出处/依据**：`docs/trial/TRIAL-REPORT.md:152`（该条另记真宿主观测：外壳一半已见证，文件写一半未见证，如实登记）。**被取代版本**：无——`docs/design/26-lifecycle-and-control.md:279` 的「审批面最小要求清单」十条里没有这一项，全卷也没有该行字段；`docs/design/25-single-call-permission.md:253` 只定**身份**（团队+实例+效果集指纹+权威世代，绝不含调用 id）。缺这条时审批面可以合法退回盲批。

- **Team 触发的再激活只有三类引导信封，且必须说明「为什么被再次激活」**。**当前裁决**：每一种由 Team 触发的激活都必须携带稳定、模型可读的来源信封，让 Leader 明确知道为什么被再次激活；本阶段直接冻结**已有三类**：控制请求信封 `[team-control requestId=<id>]`、转递信封 `[team-relay] from=<发送方> to=<接收方>`、工作结算信封 `[team-work-settled …]`；配套义务是**不得**为此新增通用通知总线。**出处/依据**：`docs/plans/finished/PR21_work_completion_wakeup_final_fix_guide.md:42`、`:48`、`:53`、`:59`。**被取代版本**：无——`docs/design/26-lifecycle-and-control.md:79`、`:257` 只写了工作结算这一类，另两类的可见前缀与「必须说明为何被激活」这条通则此前零落点；新增第四类唤醒时设计集原本无法判合规。
