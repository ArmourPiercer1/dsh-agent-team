# 26 生命周期与控制面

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

进入条件：ADMIT_WORK 从 CREATED 或 SETTLED 迁入（Architecture §30.3 `:2152-2166`；`operations.ts:93`）。RUNNING 描述逻辑工作活动，不要求把每个底层 micro-step 变成生命周期转换（Architecture `:2055-2059`）。

可执行操作：SETTLE（当前被准入的工作结束）、DISPOSE、以及再次 ADMIT_WORK（同一成员上的叠加工作单元不要求重新走状态机：目标已是 RUNNING 时准入跳过转换，`effects.ts:1227-1249`）。ARCHIVE 在 RUNNING 上不是一条边，而是一个复合过程：quiesce → 提交 SETTLE → 提交 ARCHIVE（两次耐久写，`packages/runtime/lifecycle/archive.ts:14-17`）。

退出条件：结算写入 `RUNNING→SETTLED`。生产路径上唯一的结算写者是工作执行链，它在交付与活动区间关闭之后做 CAS 转换并写 `member-lifecycle-changed` 事实（`packages/runtime/action-router/work-execution.ts:6-13`）。

失败态：交付失败不产生业务结果，结算事实按 fail-closed 写入且不携带 `memberResult`（`work-execution.ts:108-119`）；此时控制面 `settled: true` 不蕴含 `succeeded`（`work-execution.ts:105-106`）。归档过程中 quiesce 失败则整过程以零耐久写中止，并保留驻留（`archive.ts:22-33`）。

### 1.3 SETTLED

进入条件：RUNNING 上写入 SETTLE（`operations.ts:94`）；或 RESTORE 从 ARCHIVED 回到此处（`operations.ts:96`）。可执行操作：ADMIT_WORK（新工作或续接）、ARCHIVE、DISPOSE。

SETTLED 保留 child Session、会话上下文、身份，允许后续 follow-up；live Agent 可能在也可能不在（Architecture `:2061-2071`）。驻留被回收后下一次工作走冷恢复再准入（Architecture `:2184-2208`），这条路径不产生额外的生命周期状态。

退出条件：ARCHIVE、DISPOSE 或被新工作重新推入 RUNNING。失败态：SETTLED 上的 RESTORE 非法（RESTORE 的来源只有 ARCHIVED，`operations.ts:96`）。

### 1.4 ARCHIVED

进入条件：ARCHIVE 只从 SETTLED 迁入，且必须先 quiesce 再耐久提交（Architecture §30.1 `:2103-2130`；`operations.ts:95`）。可执行操作：RESTORE（→ SETTLED）、DISPOSE（→ DISPOSED）。

归档保留 instanceId、成员史、child Session / transcript、上下文与恢复能力，默认 UI 可折叠但不可删除（Architecture `:2073-2085`）。归档过程在关闭准入之后、提交之前持有进程内准入关闭标记；该标记不是耐久状态，进程重启即失效（`packages/runtime/lifecycle/admission-state.ts:33-37`、`:107-121`）。

退出条件：RESTORE 只恢复耐久可用性，回到 SETTLED，绝不直接回 RUNNING，也不调用模型、不发 prompt、不起 turn（Architecture §30.2 `:2132-2150`；`operations.ts:96`）。

失败态：归档期间的崩溃窗口不会产生中间态——若进程在 SETTLE 提交与 ARCHIVE 提交之间死亡，成员耐久停在 SETTLED，重试重新规划后只提交 ARCHIVE（`archive.ts:35-39`）。准入关闭期间的委派以 `LIFECYCLE_ADMISSION_CLOSED` 拒绝，错误消息点名关闭原因而非把故障说成策略拒绝（`admission-state.ts:62-82`）。

### 1.5 DISPOSED

进入条件：DISPOSE 可从 CREATED / RUNNING / SETTLED / ARCHIVED 任一非终态进入（`operations.ts:97`）。DISPOSED 是终态：不可恢复、不可接收新工作、不再被当作可恢复运行时实体，但历史 Session / Trajectory 与 Team 台账仍可读（Architecture `:2087-2097`）。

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

**(b) 结算事实（settlement fact）。** 与状态写入配套的耐久事实，可携带已持久化的 `memberResult`（`work-execution.ts:108-119`）。业务终态 `succeeded | failed | unavailable` 只能从这份持久化结果读出，`settled: true` 单独从不映射为业务状态（`work-execution.ts:944-972`）。控制面的 settled 与业务的成功是两件事，代码注释明确写"settled 从不蕴含 succeeded"（`work-execution.ts:105-106`）。

**(c) 完成通知。** `[team-work-settled requestToken=<token>]` 是唤醒提示，不是结算事实、不是账本、不承载结果：渲染器是纯函数、无裁决权、不写状态、不留台账（`packages/runtime/work-completion-notification/notification.ts:1-21`），正文只指向 `team_collect` 与目标成员（`notification.ts:56-76`），摘要上界 512（`notification.ts:32`）。

不要把这三件事混成一个"结算"事件：状态是耐久权威，事实是结果载体，通知只是一次尽力唤醒。

结算不是可自由裁量的动作。没有任何团队工具能直接写 SETTLE：工具面覆盖成员列举、模板列举、配置检查、创建、委派、续接、收集、消息、上报、控制请求、裁决、待决列举与归档（`tools.ts:532-1379`），其中没有 SETTLE，SETTLE 由工作链在交付结束、活动区间关闭之后自己执行（`work-execution.ts:6-13`）。这意味着"成员停在 RUNNING"只有两种解释：工作确实还在进行，或者工作链在没有写入结算事实的情况下中断了——后者用同一 token 重新委派会续跑（`work-execution.ts:77-89`），而不是把成员永久钉在 RUNNING。

结算的顺序也是契约的一部分：先关闭活动区间，再做状态的 CAS 转换，最后让结算事实携带结果（`work-execution.ts:6-13`、`:108-119`）。反过来做会让"SETTLED 却没有结果"和"有结果却仍 RUNNING"这两种中间态可被外部读到。

另有一个同名不同义的模块必须排除：`packages/runtime/settlement/index.ts` 处理的是派发结算（dispatch settlement），文件头直接写明"未接入任何生产路径，今天没有任何模块 import 它"（`packages/runtime/settlement/index.ts:1-10`）。本文件所说的"结算"不含该模块。

### 2.3 采样工作时序时的三种读态

`team_collect` 的描述把读数结果定义为三种（`packages/tools/src/tools.ts:809-810`），参数是 1..64 个 requestTokens（`tools.ts:819-838`），实现为 `WORK_STATUS` 动作（`tools.ts:839-846`）：

1. **进行中**：`running`。工作仍在内，或执行链在结算前崩溃——后者用同一 token 重新委派会 RESUME 而不是重做（`.agents/skills/team-leader-operations/SKILL.md:81-84`）。
2. **业务终态**：`succeeded | failed | unavailable`，只从结算事实的持久化 `memberResult` 读出（`work-execution.ts:944-972`）。
3. **不可判定**：`unavailable` 加封闭诊断码 `WORK_TOKEN_UNKNOWN` / `WORK_RESULT_NOT_PERSISTED` / `WORK_DELIVERY_FAILED`（`work-execution.ts:939-942`）。第三个码表示交付失败导致的 fail-closed 结算，是交付故障而不是业务结果。

`scanWorkStatus` 是纯读：不写、不投递、不碰活对象（`work-execution.ts:944-972`）。issue #871 之后它额外接受一个可选的存活探针，探针缺省时报"无存活信息"而不是编造一个（`work-execution.ts:958-969`）。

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

异步在耐久准入成功之后立即返回收据，把 Phase B / C 脱离调用者 turn（CCR-2 `:204-235`）。收据至少包含 `requestToken`、目标成员身份、`workStatus: 'admitted'`、`settled: false`；不得虚构尚未发生的完成 / 结果字段（同处；工具侧形态见 `tools.ts:718-730`，会话层描述见 `.agents/skills/team-leader-operations/SKILL.md:72-86`）。

所有权在收据返回后转移给 Team runtime：调用者 turn 的 abort 不得取消后台成员工作（CCR-4 `:249-267`）。路由层按此分流——异步分支以 `staged.complete(undefined)` 结束调用、把任务登记进在场集合、在 fulfill 与 reject 两条路径上都注销并触发终态通知，通知本身从不进入在场集合，通知故障被吞掉（`packages/runtime/action-router/router.ts:1266-1344`）；同步分支把调用者信号接进 Phase B（`router.ts:1339-1341`）。

异步结果只通过 collect 读取（CCR-3 `:237-247`），因为收据里没有结果。完成通知只在耐久终态结算之后发出：通知函数重新扫描耐久状态，只有存在 `settledSequence` 才投递（`router.ts:115-137`）。

### 3.4 两种模式共享的不变量

同一 token 的重放语义与模式无关：已存在 SETTLED 事实则整链重放、零写入；只有准入事实则从断点续跑；两者都没有则完整执行（`work-execution.ts:77-89`）。重放的结果形态是 `status: 'unavailable'` 加 `error.code: 'WORK_REPLAYED'`（`work-execution.ts:91-106`），而不是重复一次副作用。

### 3.5 异步调用者看到的失败面

异步收据一去不返，所以失败必须从耐久读里看出来，而不是从返回值里看出来。三条路径：后台链在结算前失败或崩溃，下一次读取仍是 `running`（`.agents/skills/team-leader-operations/SKILL.md:81-84`）；链在结算前被中止，同 token 重新委派续跑（`work-execution.ts:77-89`）；结算完成但交付失败，读到 `unavailable` 加 `WORK_DELIVERY_FAILED`（`work-execution.ts:939-942`）。

通知不是失败通道：它只在耐久终态结算之后触发一次，并且在 fulfill 与 reject 两条路径上都会触发（`router.ts:1266-1344` 的注销块），故障被吞掉。因此"没收到通知"既可能是没结算，也可能是没送到——两种情况都只能回到 collect 判定（§2.3）。

## 4. 请求令牌纪律

令牌同时是控制关联与工作单元身份：每个新操作必须用新令牌；只有同一操作在瞬时失败后重试才复用原令牌；同一令牌重放被当成同一次准入的续接或重放（`.agents/skills/team-leader-operations/SKILL.md:20-32`）。把令牌用于不同操作会被寻址拒绝（同处，`ACTION_ADDRESSING_REJECTED`）。

三个必守点：

1. **新工作 = 新令牌。** 令牌是工作单元身份（`packages/runtime/work-completion-notification/types.ts:6-9`），复用即声明"这是同一件工作"，会走重放或续接而不是新准入（`work-execution.ts:77-89`）。
2. **重试 = 原令牌。** 瞬时失败的同一操作沿用原令牌，才能命中"零写入重放"或"断点续接"分支（`work-execution.ts:77-89`）。
3. **控制请求的令牌是关联，不是裁决。** 控制请求以作用域身份幂等，令牌用于把请求、通知与后续读取关联起来（`packages/tools/src/tools.ts:997-998`、`:1034-1045`），它不投票、不授权、不预占结果。

读取侧一次最多 64 个令牌（`tools.ts:819-838`）。集合很小，因此实现按每 root 一遍台账扫描（`work-execution.ts:944-972`），这不是性能契约，只是当前实现事实。

令牌不承载身份、不承载权限：调用者由请求里的 caller 字段单独给出，令牌只解决"这是哪一件工作 / 哪一次请求"（`tools.ts:718-730` 的请求形状里 `requestToken` 与 `caller` 是两个独立字段）。因此伪造或复用令牌不会提升任何权限——最坏结果是撞上别人的工作单元并被重放保护挡回（`work-execution.ts:77-89`），而权限判定在准入与守卫两处各看自己的依据（`tools.ts:997-998` 的执行者不得自裁一条，层定义见 `23-permission-layers.md`）。

## 5. 控制请求状态机

### 5.1 三套状态词汇不得混用

- **耐久请求行状态**：`pending | decided | abandoned`（`packages/runtime/control/types.ts:1715`）。
- **审批案状态**：`open | decided | abandoned`（`types.ts:562`）。
- **裁决值**：`allow | deny | stale-denied`（`types.ts:210-223`），闭集，三个值。

升级不是第四个裁决值。升级是本 leg 的终局拒绝（reason `escalated`）加一条只追加的 leg 结果，再加一个后继 leg（alpha4 规范 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:495-499`；`types.ts:329-337` 的传递阶梯、`types.ts:415-427` 的 leg 终局原因）。正因如此，等待方在本 leg 关闭时得到的是一个 deny 而不是永远挂起（同规范 `:495-499`）。

### 5.2 发起（request）

发起者是"被拦下的那次调用"或"想申请 Team 内变更的一方"。执行者不得裁决自己的操作，工具描述把这一点写在首句（`tools.ts:997-998`）。请求种类是闭集（`types.ts:164-171`），可决角色也是闭集（`types.ts:194-198`）。

概念上一条请求至少有这些字段：请求身份、根会话身份、请求者实例身份、种类、目标权威、被请求操作的摘要或载荷引用、创建时刻、状态、关联（Architecture §25.2 `:1835-1849`）。其中"目标权威"是这条 leg 的权限地板而不是裁决结果，它回答"最低由谁可签"，不回答"会不会被批准"（§5.3）。"被请求操作的摘要或载荷引用"意味着请求本身不是授权凭证：它携带的是描述与引用，真正的执行仍要在消费点重新过守卫（Architecture §25.3 `:1851-1862`）。

路由决定这条请求落在谁面前：只有蓝图开启评审路由、且宿主选择了评审面时，普通工具 ask 才会开出一个带 leg 的案，leg 指派给 Officer；从未被准入过的 Officer 与"存在但当前不可用"的 Officer 处理不同，后者的 `whenOfficerUnavailable` 才生效，前者无条件 hold（`SKILL.md:143-156`）。hold 是通知：只写一条耐久事实并告知 Leader，不授予也不拒绝任何东西（同处）。

零可审 leg 的案不允许停在"假 pending"：终局在一次事务里写出生即终局的 leg 与拒绝（`packages/runtime/control/service.ts:5683-5700`）。请求行以 `status: 'pending'` 耐久落库（`service.ts:2821-2839`）；Leader 的存活通知在锁释放之后发出，属于 liveness 语义，失败不回滚、不伪造裁决（`service.ts:2856-2898`）。

### 5.3 裁决（resolve）

**谁能签。** 请求行上的 `reviewAuthority` 是这条 leg 的权限地板，不是"必须由 Leader 决定"的指令；被唤醒的 Officer 或其上的 Leader 都可以裁决，先到者赢，后来者得到 `CONTROL_REQUEST_DECIDED`（`SKILL.md:163-169`）。代码在权限包络之前先判案与 leg 的权威（`service.ts:3248-3304`），并拒绝在更早的 leg 上动手（`service.ts:3305-3321`）；被移交的 leg 不可由原 Officer 裁决（`types.ts:190-193`）。

**裁决的四种审阅动作**：allow / deny / escalate / handoff（`tools.ts:1054-1056`）。allow 对这一精确作用域授权恰好一次，由最后一公里守卫在函数体之前消费，不存在长期授权（`SKILL.md:197-201`）；deny 是终态拒绝（`alpha4-permission-governance-spec.md:450-456`）；escalate 关闭本 leg 并上移（`alpha4-permission-governance-spec.md:495-499`）；handoff 把 Leader leg 转给 Leader 本人，原 Officer 失去该案的签署权（`SKILL.md:206-207`）。

**裁决落层的边界。** 裁决改变的是 Team 自有的准入与自治（L1 / L2 / L3），不改变租户硬界；它落在 L0–L4 的哪一层、为什么，层定义见 `23-permission-layers.md`，判定公式见 `25-single-call-permission.md`，本文件都不重述。两条硬边界：裁决本身不等同于工具执行（Architecture `:1851-1862`），且任何 Team 侧裁决都不能绕过外部硬策略——最终操作仍必须通过宿主的外部硬守卫（Architecture `:1864-1866`）。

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

通知通道本身被刻意做成无状态：投递端口是一次尽力唤醒，没有重投、没有确认、没有重试（`packages/runtime/work-completion-notification/types.ts:53-68`）；通知只带最小元数据，耐久结果留在 collect（`types.ts:10-12`）；目标联合当前只有 Leader 一项（`types.ts:20-33`）。幂等来自"重复通知指同一个请求"，不来自账本（`SKILL.md:157-159`）。

唤醒的来源契约是既有信封族，不是新总线：`[team-work-settled requestToken=…]` 属于已存在的引导信封之一，文档明令不要新增通用通知总线（`PR21_work_completion_wakeup_final_fix_guide.md:55-83`）。

【设计空白】没有任何设计文档定义"通知账本"应记录什么、保留多久、由谁裁剪。上面三点是现存实现承担该职责的方式，不是设计规定的账本语义。

### 6.4 超时与取消边界

**超时。** 设计给的是一条有限正数配置，缺省 600000 毫秒，并且"超时只停止等待，永不裁决、永不消费"（`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:177-178`）。本 worktree 的代码面只有校验：配置项 `alpha6WaitTimeoutMs` 被检查为有限正数，非法时报 `TEAM_PLUGIN_CONFIG_INVALID` / `alpha6-wait-timeout-invalid`（`packages/runtime/src/plugin/vnext/root.ts:3295-3302`，2026-12-08 复核），字段在配置类型里声明（`packages/runtime/src/plugin/types.ts:251`）；本 worktree 源码内没有该值的消费点。

**源对源冲突。** `dev/agent-workflow/evidence/a6-acceptance-20261105/timeout-and-queue.md:6-22` 记录该值已有消费点：`PaControlBridgeDeps.waitTimeoutMs` 由 `pa-control-bridge.ts:539` 承担，并有真机 `A6-19` / `A6-20` 证据（有界等待后请求仍 pending、零消费、迟到 allow 被 fail-closed 为 deny）。该证据文件自标 HEAD `1e50d55fc`，与本 worktree 不同，且本 worktree 内不存在 `pa-control-bridge.ts`。两份源就此并列：本 worktree 代码无消费点，证据树有消费点；哪一份代表产品当前态不在本文裁定范围。

【实现空白】设计规定了超时语义；在本 worktree 的代码面，受控等待没有超时生效点。实现进度与缺陷状态见 `40-implementation-status.md`、`41-audit-findings.md`，此处不展开。

**取消。** Stop 是操作者的打断，不是团队工具（没有 `team_stop`）：被取消的调用在函数体之前以 `ADMISSION_STOPPED` 拒绝；在执行中的调用被中止，结算事实记录停止阶段（`stops[]`，终态 `CANCELLED`）；正在等待的审批被耐久放弃（`control-request-abandoned`），此后永不变成 allow；Stop 不是回滚，已执行的效果保留（`SKILL.md:208-212`）。

取消与裁决的先后是有明确规则的：放弃压过更早的耐久 allow——放弃记录之后再来裁决会得到 `CONTROL_REQUEST_ABANDONED`（`types.ts:1788-1808`）。守卫消费点上的取消是执行生命周期事件而不是审阅者的裁决：耐久 allow 保持原样、零消费、不写 `control-allow-consumed`、函数体不执行，请求以普通终局 `control-request-abandoned`（reason `invocation-cancelled-before-consumption`）关闭（`types.ts:1949-1963`）。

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

## 证据边界

锚点约定：同一文件首次出现给完整仓库相对路径，之后用文件名短锚（如 `operations.ts:93`）；`Architecture :NNNN` 指 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`；`规范 :NNNN` 指 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md`；`types.ts` 在 §2.3、§6.3 指 `packages/runtime/work-completion-notification/types.ts`，在 §6.2 指 `packages/runtime/intervention/types.ts`，其余（§5–§7）指 `packages/runtime/control/types.ts`。

本文件的锚点全部来自本人逐行读取的以下内容：

- 冻结设计：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md` §23–§31；`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md` 的 P3-T3、P5、P6-T4、P6-T5、P7-T3 段；`docs/plans/finished/PR21_work_completion_wakeup_final_fix_guide.md:55-83`、`:697-698`。
- 治理规范：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md` §9–§13；`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:166-180`。
- 缺陷计划：`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md` §4、§11–§13、§17；`dev/agent-workflow/evidence/a6-acceptance-20261105/timeout-and-queue.md:6-22`（源对源冲突的另一份源，见 §6.4）。
- 运行时与域代码：`packages/domain/lifecycle/src/operations.ts`、`transitions.ts`；`packages/contracts/src/dto/member-instance-record.ts`；`packages/runtime/lifecycle/{types,archive,admission-state}.ts`；`packages/runtime/action-router/{work-execution,effects,router}.ts`；`packages/runtime/control/{types,errors,service}.ts`；`packages/runtime/intervention/types.ts`；`packages/runtime/work-completion-notification/{types,notification}.ts`；`packages/runtime/settlement/index.ts`；`packages/runtime/coordination/index.ts`；`packages/tools/src/tools.ts`；插件装配入口与配置类型（锚点见 §6.4）。
- 会话操作手册：`.agents/skills/team-leader-operations/SKILL.md` §1–§8。

未读或不作为证据的部分：

- 测试文件：只按名称检索过与 Stop 相关的断言，未逐行读取，不作设计证据；文中所有结论均不依赖测试。
- `packages/runtime/{settlement,activity,review-wake,member-residency,admission,governance,permission-governance}` 只读了入口或文件头，除 `settlement/index.ts` 的"未接线"陈述外未引用。
- 存储层 schema 与 `permission_overlays` 的字段细节未逐行读取，涉及 L2 的内容一律指向 `23-permission-layers.md` 与 `25-single-call-permission.md`。
- 客户端 / UI 未读，因此"默认 UI 可折叠"只作为冻结架构的引用，不描述实现。
- 宿主外部硬守卫只按设计引用，未读宿主源码；本文件不声称其实现状态。

本文件共 6 处标记，均已在正文给出双向锚点：

- 【实现空白】RESTORE / DISPOSE 有服务无工具入口（§1.6）。
- 【设计空白】restore / dispose 的操作者身份未规定（§1.6）。
- 【设计空白】同步 / 异步委派语义只在修复计划层存在，冻结架构未定义（§3.1）。
- 【实现空白】受控等待的超时设计有，本 worktree 代码面无消费点（§6.4，另一份源相反）。
- 【实现空白】等待层无耐久等待者，重连后的恢复只在数据层成立（§6.1）。
- 【设计空白】通知账本作为对象没有语义定义（§6.3）。

本文件不包含性能数字、容量估算与时间预期；未在任何地方声称某个缺陷已被修复——正文只描述代码当前的可观察行为与设计文本的对照。
