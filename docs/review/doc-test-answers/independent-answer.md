# 独立考生答卷：DSH Agent Team 设计语义考试

## 阅读路径

先读 `docs/design/README.md` 找到篇目入口与边界，再读 `docs/design/CANON.md` 取引用格式（`path:line`）、术语正名与 L0–L4 层名（`CANON.md:121-135`），因为后面每一题的「依据」都要落成这套格式。

读正文的顺序是：`20` 对象模型（身份与可变性）→ `21` 蓝图语言（版本、闭合表、模板）→ `22` 能力与工具 IO（工具面、capabilities、I/O 天花板）→ `24` 加载期权限计算 → `23` 五层权限模型 → `25` 单次调用判定 → `26` 生命周期与控制 → `27` 执行面 → `04` 决策台账 → `05` 产品定义 → `28` 持久化与权威。

只读 `docs/design/` 能回答 16 题里 14 题的主体：身份、模板与实例、生命周期、委派、通信隔离、权限分层、审批与执行分离、协调事实与第一人称事实、与 workflow 的边界，都在中心集内有唯一裁决句。

剩下的两题落在中心集自己声明的缺口上：3.3 的「逐 Instance × 逐工具」配置在中心集内没有作者载体（`04` 已把它登记为 OPEN），3.4 的四属性框架在中心集内连词表都不存在，只有相邻的 `effectKind` 七值、两执行轴与「无 I/O 声明按 UNKNOWN 不放行」这类真实裁决。

因此本卷对这两题给「中心文档集未定义」，不给猜测的合成答案；其余题目的每一句都能指到 `docs/design/NN-*.md:行号`。

## 第一部分：组织与身份模型

**问**：1.1 Team 是什么？它与一次 Agent 执行有什么区别？Team 的身份由什么决定？Team 是否可以跨 Leader 的多个对话轮次存在？工作目录变化是否影响 Team 身份？Blueprint 更新是否会自动改变已经创建的 Team？

**答**：Team 是 TeamSession + TeamDomain + MemberInstance 三个耐久对象的组合：TeamSession 表示某个 Root DSH Session 对某一个确定 Blueprint revision 的不可变 runtime binding，TeamDomain 是 Team 自己拥有的、建立在 DSH StorageDomain 之上的控制面 sidecar 权威（不是第二套 Agent Session 数据库），MemberInstance 是团队里可长期运行、可继续对话、可被寻址和被治理的执行实体。一次 Agent 执行只是某个 Agent 的一段第一人称执行，落在宿主的 native Session 里；Team 不是某次运行、不是某个 workspace 的 roster、也不是一个 workflow 实例，两条平面的分工是 Team control plane → TeamDomain、Agent first-person execution → native DSH Session。Team 的身份由 Root Session 决定：`TeamSessionId = RootSessionId`，不建立第二个 id，`team-root` 绑定只存一个 `sessionId`；成员身份是 `(rootSessionId, instanceId)` 组合键；蓝图身份是 `blueprintId` + `revision` + `contentHash`。同一个 Root Session 的所有对话轮次共用这一个 TeamSession，Team 的寿命是 Root Session 的寿命，不是某一次 turn 的寿命，所以跨 Leader 的多个对话轮次存在的是同一个 Team。cwd / workspace / 工作目录的变更不产生新的 TeamSession，也不产生新的成员身份：文件路径、workspace、cwd、`displayName` 都不是身份，身份只锚在 `(rootSessionId, instanceId)` 上，运行期 `workspace` 只在创建期可变、首次 RUNNING 后冻结。Blueprint 更新不会自动改变已经创建的 Team：已绑定的 `blueprintId@revision` 不能原地替换，发布新 revision 后既有 Team 仍绑旧 revision，同 `(id, revision)` 改内容被哈希拒绝，Blueprint hot upgrade / rebind 在十六项否定清单内。

**依据**：docs/design/20-object-model.md:45-58, 59-64, 65-76, 105-106, 109-116, 119-121, 133-163；docs/design/05-product-definition.md:13-19, 42

**自评**：清楚

**问**：1.2 Blueprint、Leader Template、Member Template、Member Instance 分别是什么？一个 Blueprint 对 Leader 的数量有什么要求？一个 Template 可以创建多少个 Instance？同一 Template 创建的两个 Instance 是否具有独立身份？同一 Template 的不同 Instance 是否可以同时运行？哪些操作必须针对具体 Instance，而不能只针对 Template？必测场景：Researcher Template 创建 A1、A2，A1 与 A2 同时工作、各有独立工作空间与会话历史，Leader 向 A1 发 follow-up，为什么不能把这次 follow-up 实现为重建 A1，或直接操作整个 Researcher Template？

**答**：Blueprint 是「一个完整、稳定、可复用、可版本化的团队定义」，是已验证、规范化、深冻结的纯数据，它描述可以产生什么实例、不描述已经存在哪些实例，也不是某次运行、不是某个 workspace 的 roster。LeaderTemplate 与 MemberTemplate 是蓝图里的模板记录，二者共用同一套字段与校验函数、靠 `role` 区分；`leader` 不是一个数组而是一个记录。MemberInstance 是模板实例化出的耐久执行实体，结构等于「TeamDomain 里的耐久 Team 身份 + 一个耐久 DSH child Session + 零或一个当前驻留的 live Agent」。一个 Blueprint 恰好一个 LeaderTemplate，这一点由形状保证（`leader` 是单条记录），且模板身份在整份蓝图内唯一、Leader 也参与唯一性检查。一个 Template 可产生 0..N 个 Instance；同一 Template 的两个 Instance 身份完全独立，因为身份是 `(rootSessionId, instanceId)`，`templateId` / `label` / `groupId` 都不是运行时身份，同一个模板同一个 label 的两个实例仍是完全不同的 persistent 成员。同一 Template 的不同 Instance 可以同时运行：各有独立 child Session、独立生命周期与独立活动区间，同一成员上还可以重叠两个工作单元（成员与工作单元是 1:N 的时间关系）。必须针对具体 Instance 而不能只针对 Template 的操作是：`team_follow_up`（`targetInstanceId`）、`team_inspect_config`（`targetInstanceId`）、`team_archive_member`（`targetInstanceId`）、`team_send_message`（`recipientInstanceId`）、`team_report_progress`（`instanceId`）、续作形态的 `team_delegate`（`delegationInstanceId`）、以及按 `requestToken` 归属的 `team_collect`。follow-up 不能实现为重建 A1：重建会铸出新的 `instanceId` 与新的 child Session，等于换掉持久身份与一段第一人称历史，而持久实例的默认 `contextPolicy` 是 `persistent`，同一 instance 的后续 work 必须继续同一个 child Session，禁止静默换 Session。也不能「直接操作整个 Researcher Template」：模板是静态定义、不持有运行态，操作模板无法寻址 A1 的实例身份、生命周期与 child Session，改模板不改变既有实例（发布新 revision 后既有 Team 仍绑旧 revision）。

**依据**：docs/design/20-object-model.md:28-42, 45, 65-76, 117-121, 239-250；docs/design/21-blueprint-language.md:267-277；docs/design/22-capabilities-and-tool-io.md:207-215；docs/design/26-lifecycle-and-control.md:144-145

**自评**：清楚

**问**：1.3 Leader 的身份是什么？Leader 与普通 Member 的区别是什么？Member 是否可以自动获得 Leader 的组织管理权？Member 能否向 Leader 请求管理操作？

**答**：Leader 的身份不是特例类型，而是同一个成员构造器加一个保留 `instanceId`：`LEADER_INSTANCE_ID = 'inst-leader'`，结构是 LeaderTemplate → LeaderInstance = Root Agent + Root Session，每个 TeamSession 恰好一个，不能另生 leader，不能独立 archive/dispose。Leader 与普通 Member 的结构差别有三层：记录形状上 Leader 行没有 `childSessionId`、没有 `lifecycle`（它的 child 就是 root，生命周期跟随 Root Agent/Session）；工具可见性上每个 agent 注册哪些 `team_*` 由模板的 `capabilities.teamTools` 白名单决定，`selective` 只注册名单内的、`deny` 注册零个，所以「成员有没有 team 工具」不是结构常量；管理面门禁上真正只对 Leader 开放的是管理动作，并且是工具层的显式运行期门——`team_archive_member` 在 guard 与任何效果之前拒绝非 Leader（`TEAM_TOOL_ARCHIVE_NOT_LEADER`），`team_grant_permission` / `team_revoke_permission` 同样（`TEAM_TOOL_PERMISSION_NOT_LEADER`），`team_list_pending_control` 不是 Leader-only 而是按调用者分流。Member 不会自动获得 Leader 的组织管理权：member 不是被 L0 绑住的阶梯位置，读它直接抛错；成员能拿到的只是按模板白名单下发的执行面工具子集（`team_report_progress`、`team_send_message`、`team_request_control`）。Member 可以向 Leader 请求管理操作：控制请求的发起者定义里就含「想申请 Team 内变更的一方」，请求种类是闭集、可决角色是闭集，且执行者不得裁决自己的操作，所以成员只能发起、不能自裁。

**依据**：docs/design/20-object-model.md:121, 227-238；docs/design/22-capabilities-and-tool-io.md:207-221；docs/design/23-permission-layers.md:446-448；docs/design/26-lifecycle-and-control.md:174

**自评**：清楚

## 第二部分：工作与协作模型

**问**：2.1 新建 Member 与向 Member 委派工作是否是同一件事？Leader 如何向新 Member 委派工作？Leader 如何向已有 Member 委派后续工作？如何创建一个来自相同 Template、但具有全新上下文的 Member？如何支持同一 Template 下多个 Member 并行工作？

**答**：不是同一件事。`team_create_member` 只做成员创建，必填 `delegationTemplateId` 与 `label`，同步、结果为 `executed`，它不携带 prompt、不产生工作单元；`team_delegate` 做工作准入，必填 `label`、`prompt` 与「恰好一个」`delegationTemplateId` 或 `delegationInstanceId`，带 `delegationTemplateId` 时一次调用同时实例化成员并准入首件工作。向新 Member 委派工作有两条路：`team_delegate` 带 `delegationTemplateId`（一步到位），或先 `team_create_member` 再对 `delegationInstanceId` 委派。向已有 Member 委派后续工作用 `team_follow_up`（`targetInstanceId`、`prompt`，默认异步、经末段守卫），或 `team_delegate` 的续作形态（`delegationInstanceId`，仅续作形态有守卫）。要一个同 Template 但全新上下文的 Member 就新建实例：`contextPolicy` 的 `fresh_per_delegation` 是实例创建策略——每次新委派创建一个新实例、从而获得干净上下文——不是同一实例的上下文切换开关，混写会得到「同一 instance 被换掉会话」这种不存在的状态。并行支持靠实例化而不是模板复制：每个 Instance 有独立身份、独立 child Session、独立生命周期与独立活动区间，工作单元以调用方的 `requestToken` 为身份、同一成员上可以重叠两个工作单元，因此同 Template 的 N 个实例各自带 token 并行推进。

**依据**：docs/design/22-capabilities-and-tool-io.md:207-210, 242；docs/design/26-lifecycle-and-control.md:375-376, 144-147；docs/design/20-object-model.md:119, 239-250；docs/design/04-decision-register.md:76

**自评**：清楚

**问**：2.2 同步委派的返回值代表什么？异步委派的初始返回值代表什么？异步工作完成后如何通知 Leader？Leader 如何在后续对话轮次获取结果？异步任务的接收回执是否等于最终执行结果？必测场景：Leader 异步委派 A1 一项耗时研究，A1 未完成时 Leader 处理其他工作，随后 A1 完成——Leader 是否必须一直等待？如何知道完成？如何取得结果？进入新对话轮次后是否还能跟进？

**答**：同步委派的返回值是结算后的工作结果：工具结果直接包含 `memberResult`，调用者等待结算后一次性拿到，同步工作不产生完成通知。异步委派的初始返回值是耐久准入收据：至少含 `requestToken`、目标成员身份、`workStatus: 'admitted'`、`settled: false`，且不得虚构尚未发生的完成/结果字段；收据返回后所有权转移给 Team runtime，调用者 turn 的 abort 不得取消后台成员工作。异步完成后以 `[team-work-settled requestToken=<token>]` 唤醒提示通知 Leader，但这条提示不是结算事实、不是账本、不承载结果，渲染器是纯函数、无裁决权、不写状态、不留台账。Leader 在后续对话轮次用 `team_collect` 以同一个 `requestToken` 批量读回：按 token 报告「仍在跑」或终态 `memberResult`，1..64 个 token，只读、不写、不投递。接收回执不等于最终执行结果：异步结果只通过 collect 读取，因为收据里没有结果；通知也不是失败通道，没收到通知有两种成因——未结算、未送达——两种情况都只能回到 collect 判定。四个追问的答案是：Leader 不必一直等待（异步把 Phase B/C 脱离调用者 turn）；靠唤醒提示知道完成、靠 collect 确认；用同一个 token 走 collect 取结果；进入新对话轮次后仍能跟进，因为工作单元、结算事实与结果都是耐久的、能活过重启，且寻址按 `instanceId` 与 `requestToken` 而不是按会话轮次。

**依据**：docs/design/26-lifecycle-and-control.md:121-142, 89；docs/design/22-capabilities-and-tool-io.md:242-246

**自评**：清楚

**问**：2.3 请给出完整生命周期状态及其允许的状态转换，并回答：CREATED、RUNNING、SETTLED、ARCHIVED、DISPOSED 分别代表什么？Archive 是否意味着立即丢弃成员历史？Restore 是否自动开始执行？Restore 和 Resume 有什么区别？Dispose 是否允许恢复？Agent 运行时资源被释放后 Member 是否仍然存在？已有 Member 如何恢复原有会话上下文？必测场景：A1 完成工作进入 SETTLED，系统释放其运行时 Agent，Leader 再次向 A1 委派工作——A1 是否仍是原来的 Member？是否需要新建 Member Instance？是否应当恢复原有会话上下文？

**答**：五态闭集是 CREATED / RUNNING / SETTLED / ARCHIVED / DISPOSED，操作词汇是 ADMIT_WORK / SETTLE / ARCHIVE / RESTORE / DISPOSE，25 个有序状态对中只放行 9 条边：CREATED→RUNNING、SETTLED→RUNNING（ADMIT_WORK）；RUNNING→SETTLED（SETTLE）；SETTLED→ARCHIVED（ARCHIVE）；ARCHIVED→SETTLED（RESTORE）；CREATED/RUNNING/SETTLED/ARCHIVED→DISPOSED（四条 DISPOSE）。逐态语义：CREATED 是身份、绑定与创建配置已耐久提交但尚未进入第一个有效 work turn；RUNNING 描述逻辑工作活动，不要求把每个 micro-step 变成状态转换；SETTLED 是当前被准入的工作已结算，保留 child Session、会话上下文与身份，允许后续 follow-up，live Agent 可以不在；ARCHIVED 是已 quiesce 并耐久提交的归档，保留 instanceId、成员史、child Session / transcript、上下文与恢复能力；DISPOSED 是终态，运行时实体被释放、不再可恢复、不再接收新工作，而历史 Session / Trajectory 与 Team 台账仍可读。Archive 不立即丢弃历史，它丢的是「能不能产生新工作」，不是「曾经授过什么」。Restore 不自动开始执行：RESTORE 只恢复耐久可用性并回到 SETTLED，绝不直接回 RUNNING，不调用模型、不发 prompt、不起 turn，且绝不复用宿主 `agents.resume`。Restore 与 Resume 的区别是决策归属与触发条件不同：Restore 是 Team 自己的耐久生命周期边（来源只有 ARCHIVED），Resume 的触发只有一个——真正有新的 work 被 admitted，迁移固定为 `SETTLED → ensure child Agent residency (resume if cold) → deliver/admit work → RUNNING`，对象仍是同一个成员。Dispose 不允许恢复：从 DISPOSED 出发的转换在规则层被拒，非法边抛 `ILLEGAL_TRANSITION`、从 DISPOSED 出发一律抛 `TERMINAL_STATE`。运行时资源被释放后 Member 仍然存在：驻留与生命周期是两个独立维度，SETTLED 的耐久实例可以失去 live Agent 驻留而不改变 lifecycle，驻留回收后下一次工作走冷恢复再准入，这条路径不产生额外的生命周期状态。已有 Member 恢复原有会话上下文靠耐久 child Session 绑定：child Session 永不改指，一个 child Session 只能绑一个成员，冷恢复按成员既有身份重建驻留后再走 deliver/admit work。场景三问：A1 仍是原来的 Member（同一个 instanceId 与同一条 child Session）；不需要新建 Member Instance；需要恢复原有会话上下文，因为默认 `contextPolicy` 是 `persistent`，后续 work 继续同一个 child Session。

**依据**：docs/design/26-lifecycle-and-control.md:9-58, 65-75, 144-147；docs/design/20-object-model.md:114, 123-127

**自评**：清楚

**问**：2.4 Leader 能否向 Member 发送消息？Member 能否向 Leader 汇报？Member 之间能否显式传递信息？Member 是否默认继承 Leader 的完整历史？Member 是否默认继承其他 Member 的完整历史？如何实现显式信息共享？是否要求完整的信息流安全？必测场景：A1、B1 各研究一个方向，Leader 已知 A1 结果并决定发给 B1——B1 能否自动读取 A1 的完整历史？Leader 能否主动向 B1 分享 A1 的研究结论？显式分享和默认继承历史有什么区别？

**答**：Leader 能向 Member 发消息：`team_send_message` 按 `recipientInstanceId` 寻址，同步返回 `delivered`。Member 能向 Leader 汇报：上行协调从不中介，成员→Leader 是直投，`team_report_progress` 返回 `progress-recorded`，消息与进度都不推动生命周期。Member 之间能显式传递信息，但默认经 Leader 中介：只有当发送者本人最高 generation 的实例级 autonomy overlay 严格携带 `messagingPeerDirect === true` 时才直投，否则经 Leader 中介（`deliveredToInstanceId = LEADER_INSTANCE_ID`，原因码 `member-to-member-default-mediation`），被取代的低代授予不算、更高代没带这个键即视为撤销、缺失或畸形一律 fail closed。Member 默认不继承 Leader 的完整历史，也默认不继承其他 Member（sibling）的完整历史：默认 context 是隔离的，起点只有它自己的第一人称执行历史加上显式传给它的材料。显式信息共享只有一条通道——显式 relay / context transfer；Team ledger 提供的是顺序权威，不是内容可见性，收到 relay 也不授予对来源会话的 live 读/搜能力。产品不要求完整的信息流安全：`cross-route mandatory information-flow control` 在十六项否定清单内。场景三问：B1 不能自动读取 A1 的完整历史；Leader 能主动向 B1 分享 A1 的研究结论（作为 relay 文本投递，投递路径按上面的直投/中介规则）；显式分享与默认继承的区别是——分享是对被投递材料的显式授予、可见性由这次投递决定，默认继承是「启动时自动把别人的 transcript 装进上下文」，后者被默认隔离的不变量明确禁止。

**依据**：docs/design/20-object-model.md:279-297；docs/design/05-product-definition.md:41, 301-303；docs/design/22-capabilities-and-tool-io.md:214-215

**自评**：清楚

**问**：2.5 Member 是否具有独立工作环境？同一 Template 创建的不同 Instance 是否可以使用不同工作空间？工作空间是否决定 Team 身份？不同 Member 的工作空间是否默认共享？

**答**：Member 具有独立工作环境：每个实例行带 `workspace?` 字段，成员 Agent 启动时的 cwd 是该成员实例的有效 workspace，Root Agent 的 cwd 是 Team creation / TeamSession 的 default/effective workspace，两者都取自绑定对象自身的有效 workspace，不得被 `DSH_HOME` 或部署级目录覆盖（`DSH_HOME` 只是宿主自身的配置根，不是任何 Team 或成员的 workspace），并且观测点固定在真实 Agent 创建边界、不得用投影字段自证。同一 Template 的不同 Instance 可以使用不同 workspace：`workspace` 是创建期配置（`creation-mutable`，首次 RUNNING 后冻结），逐实例写入，`workspace` 未声明时按 `inherit` 取 `TeamSession.defaultWorkspace`，路径里可用 `@WORKSPACE@` 占位；workspace 的回退只在契约明确指定 fallback 时成立，不得由实现自选目录。工作空间不决定 Team 身份：文件路径、workspace、cwd、`displayName` 都不是身份，改目录不产生新 TeamSession、也不产生新成员身份。不同 Member 的工作空间默认不保证彼此隔离：未声明时全部 `inherit` 到同一个 `TeamSession.defaultWorkspace`，所以默认落点是同一个 Team 默认目录，独立路径必须在创建期显式声明；另有一条实现面边界——workspace / scratch 当前不按 Team 作用域隔离（`NOT_WIRED`），scratch 根是部署级目录而不是每个 Team 的子树。

**依据**：docs/design/20-object-model.md:105-106, 113, 133, 142, 420-436；docs/design/27-execution-plane.md:167

**自评**：清楚

## 第三部分：治理与权限模型

**问**：3.1 Leader 可以管理哪些事项？Member 可以请求哪些事项？Leader 能否批准超出自身授权范围的请求？Leader 能否批准自己的请求？Human 在 Team 内部治理体系中处于什么位置？Team 内部批准能否绕过宿主的 External Hard Policy？审批决定与实际操作执行有什么区别？

**答**：Leader 可管理的事项是成员、工作与治理三类：建成员（`team_create_member`）、委派与续作（`team_delegate` / `team_follow_up`）、收结果（`team_collect`）、发消息（`team_send_message`）、归档成员（`team_archive_member`，Leader-only）、权限授予与撤销（`team_grant_permission` / `team_revoke_permission`，Leader-only 前置）、裁决控制请求（`team_resolve_control`）、列出待决（`team_list_pending_control`，按调用者分流），以及由用户或被授权的 Leader 显式切换策略状态。Member 可请求的是控制请求（请求种类是闭集，发起者定义里就含「想申请 Team 内变更的一方」）与由被拦下调用转成的耐久审批 leg，外加执行面的上报进度与发消息。Leader 不能批准超出自身授权范围的请求：`reviewAuthority` 只是这条 leg 的权限地板而不是「必须由 Leader 决定」的指令，裁决必须落在裁决者自身的两个 ceiling 之内，且 `grantCeiling` 是 restriction-only、批准永不成为 ceiling override。Leader 不能批准自己的请求：执行者不得裁决自己的操作（`the executor never decides its own operation`）；对 Leader 自身权限变更另有两路分流——自我收紧与身份类变更可直接提交、`requiredAuthority` 不得高于 leader，自我扩张必须交由严格更高权威复核、`requiredAuthority` 必须严格高于 leader。Human 在治理体系中的位置是审批阶梯的上两档：human-user 只被 `teamHardEnvelope` 绑住，human-admin 不被任何文档绑住、是阶梯最顶端；但 Alpha.4 没有生产可用的 Human Admin 解析者，现存受信 human/operator 一律归一化为 human-user，落到 human-admin 的变更为 `authority-unavailable` 终局。Team 内部批准不能绕过宿主的 External Hard Policy：外部硬策略在 Team 自有平面之外、在本卷 L0–L4 之上，任何 Team actor（含 human override）都不能越过它，human-admin 对团队硬界的突破也必须携带独立 bypass provenance 且对 externalHard 无效。审批决定与实际操作执行的区别是两层权威：裁决权威回答「这条 leg 由谁签」，执行权威永远在宿主外部硬守卫手里——Team 内批了不等于能执行，宿主放行也不等于 Team 已批准，两者都成立才发生效果，缺任一即不发生；拒绝也不可被外来同意反转。

**依据**：docs/design/22-capabilities-and-tool-io.md:207-221；docs/design/26-lifecycle-and-control.md:174, 176-190；docs/design/23-permission-layers.md:446-448, 460, 510-512, 519-531；docs/design/05-product-definition.md:203, 210

**自评**：清楚

**问**：3.2 请完整写出权限层级（Admin → teamHardEnvelope → User → permissionMutationEnvelope → Leader → Member），并回答：Leader 在 permissionMutationEnvelope 内可以进行哪些权限变更？Leader 希望变更后的权限高于 permissionMutationEnvelope 时，需要谁批准？User 在 teamEnvelope 内拥有什么权限？User 希望变更后的权限高于 teamEnvelope 时，需要谁批准？Admin 鉴权尚未实现时，实际生效的权限上限是什么？为什么判断权限变更是否合法时，必须检查变更后的结果，而不能只检查变更前的状态？必测场景 A：Member 初始权限高于 permissionMutationEnvelope，Leader 收窄它但收窄后的结果仍高于 permissionMutationEnvelope。场景 B：Member 初始权限高于 permissionMutationEnvelope，Leader 收窄至 permissionMutationEnvelope 内。场景 C：Member 当前位于 permissionMutationEnvelope 内，Leader 希望扩大到该范围之外。

**答**：层级的读法不是「一个管理员压一份文档」，而是「位置 + 该位置被哪些文档绑住」：human-admin 不被任何信封绑住（阶梯最顶、无信封绑定它）；human-user 只被 `teamHardEnvelope` 绑住；leader 同时被 `teamHardEnvelope` 与 `permissionMutationEnvelope` 两份绑住，其扩张上界是两者的交集；member 不是被 L0 绑住的梯级位置。层是载体不是阶段，层序是上界包含关系而不是时间顺序，一次调用不会依次经过五层。逐问作答：1）Leader 在 `permissionMutationEnvelope` 内可做的是——对成员权限做收紧、把成员权限变更到该信封覆盖范围之内的档位、直接提交自我收紧与身份类变更；自我扩张不在其内，必须交给严格更高权威。2）变更后高于 `permissionMutationEnvelope` 时 `requiredAuthority` 抬到更高一档，即 human-user。3）User 在 `teamEnvelope` 内拥有审批与 override 能力：可在团队自治边界之外施加 human override，但不能越过外部硬策略、也不能创造不存在的 capability，其审批上界受 `teamHardEnvelope` 约束。4）变更后高于 `teamEnvelope` 时只有 human-admin 能接住；而 human-admin 无生产解析者，结局是 `authority-unavailable`，不得降级为更低档位的批准，也不得因无人可签而放行。5）Admin 鉴权未实现时，实际生效的权限上限是 `teamHardEnvelope`：它在团队自有平面里最外、最不可绕过且总被评估，审批阶梯在生产上最高到 human-user，落到 human-admin 的请求一律 `authority-unavailable`。6）必须检查变更后的结果，因为信封表达的是「对某个 (operationClass, matcher) 组合，权限最多可以被改到哪一档 effect」这个上界，判定对象是变更后的有效权限而不是变更动作本身或变更前的状态：合法与否看结果是否仍落在信封覆盖内，所以「收紧」这个方向本身不构成豁免。场景 A 不合法：收窄后的结果仍高于 `permissionMutationEnvelope`，结果越界，即使动作方向是收紧；扩张平面对「无匹配规则」给的是 `no-authority`，拿不到授权就不能把结果写到信封之上。场景 B 合法：收窄后的结果落在 `permissionMutationEnvelope` 内，结果未越界且方向是收紧，Leader 可直接提交。场景 C 需要严格更高权威：先抬到 human-user；若结果同时越过 `teamHardEnvelope` 则需 human-admin，而 human-admin 不可达，结局是 `authority-unavailable` 终局，既不放行也不降级。

**依据**：docs/design/23-permission-layers.md:21-27, 323, 446-448, 459-465, 510-512, 519-531；docs/design/25-single-call-permission.md:385-402

**自评**：清楚

**问**：3.3 为什么权限不能只绑定 Template？为什么权限不能只绑定工具名称？如何区分不同 Member Instance 使用同一工具的权限？如何区分同一 Member Instance 使用不同工具的权限？如何分别控制读取和写入路径？如何定义未授权资源的默认行为？必测场景：A1 使用 bash、A2 使用 bash、A1 使用 grep，要求同时成立「A1 + bash 允许读 dir_read_allow_A1_bash、允许写 dir_write_allow_A1_bash、其他默认 deny」「A2 + bash 允许读 dir_read_allow_A2_bash、允许写 dir_write_allow_A2_bash、其他默认 ask」「A1 + grep 允许读 dir_read_allow_A1_grep、写入按独立配置、其他默认 deny」，请解释为什么三者不能被合并为同一份权限配置。

**答**：1）不能只绑 Template：同一模板产生 N 个身份独立的实例（身份是 `(rootSessionId, instanceId)`），而模板是静态定义、不持有运行态；但中心文档集当前的逐成员作者载体只有 `memberIoCeilings`（按 `templateId` 声明）与实例级 `permission_overlays`（只能 deny），「逐 Instance 分别给一套 allow 路径」在中心集内没有载体。2）不能只绑工具名：同一个工具落在多个效果轴上（read / write / network / process），资源维度是 `exact` / `subtree` / `any`，路径匹配决定同一次调用里哪些 locator 落在哪条车道；只写工具名表达不了「这个工具只能读这棵子树」。3）区分不同 Member Instance 用同一工具：现行唯一可用手段是 L2 的实例级 `permission_overlays`（耐久、只 deny、只在车道已放行之后叠加）再叠该实例的有效 workspace；同一模板两个实例在同一工具上的 allow 路径与 `default` 行为没有逐实例载体，因为 `toolBindings[]` 是 Team 级、被原样复制给每个成员，`ToolRestriction(member,tool)` 对同一工具在每个成员上取同一个值——这一缺口被 `04` 明确登记为 OPEN（修法 A 与 B 待 owner）。4）区分同一 Instance 用不同工具：`toolBindings[]` 是逐工具条目（`owner`、`name`、`authorization`、`io` 三车道、`execution` 两轴）；`admit()` 先按工具族分流，逐工具条目存在时用它、不存在时回退到绑定的 read/write 车道，逐工具条目存在但该轴没有编译值则 `ADMISSION_AXIS_UNSUPPORTED`，不允许天花板去填编译器留下的洞。5）分别控制读与写：`memberIoCeilings[].io` 与 `toolBindings[].io` 是同构三车道 read / write / network，读写模式只有 `all` 与 `restricted` 两个，`restricted` 下用 `exact` / `subtree` 规则，路径可用 `@WORKSPACE@` 占位并在目标成员工作区规范化成键。6）未授权资源的默认行为：L1 的 `permissions.default` 只接受 `ask` 或 `deny`（`allow` 不是合法默认值），车道内没有 allow 覆盖即 deny（`absence of an allow is never permission`），L4 未声明 ceiling 编译成类型化拒绝、绝不合成 `read: all`，`ToolPolicyDocument` 里没被任何投影规则覆盖的效果默认关闭。必测场景：三个配置不能按字面同时成立，原因逐条可指——`A1` 与 `A2` 同出 Researcher Template，则 `memberIoCeilings` 按 `templateId` 命中同一份天花板、`toolBindings` 是 Team 级同一份工具限制、`permissions.default` 是模板级同一个值，三者都不随实例变；实例级 overlay 只能 deny，能做出「A1 被 deny、A2 走模板默认 ask」这一种差异，但给不出两套不同的 allow 目录；bash 属进程轴，判据是 `ToolAuthorized ∧ MemberValid ∧ SandboxReady ∧ BindingValid`，read/write 车道不参与，所以「A1 + bash 允许读 dir_read_allow_A1_bash、写 dir_write_allow_A1_bash」这种按路径白名单在 bash 上不可表达；grep 不在 L1 规则可命名的封闭七值（`read read_image write edit lsp bash pwsh`）内，它只在 L3 按 `fs.read` 轴取 locator（省略路径时默认成员 workspace root），因此「A1 + grep 的独立配置」没有作者载体。于是三者无法被正确合并成一份配置，也无法被正确拆成三份——中心文档集未定义逐 Instance × 逐工具的权限格，已定义的只有「Team 级工具限制（右乘数）× 按模板的天花板（左乘数）× 实例级 deny-only overlay」这一层组合。

**依据**：docs/design/23-permission-layers.md:230-236, 323；docs/design/24-blueprint-permission-computation.md:30, 266, 292；docs/design/25-single-call-permission.md:61-111, 179-233；docs/design/22-capabilities-and-tool-io.md:145-160, 272-294；docs/design/04-decision-register.md:166, 184, 437

**自评**：缺失

**问**：3.4 请列出每个工具必须具备的四个属性：调用名、来源、作用效果、管理模式，并解释「作用效果：read / write / web / none 的子集」与「管理模式：fs / subprocess / pty / web / none 五选一」为什么不同，至少用 bash、write、grep、goal 四个工具说明其作用效果。

**答**：中心文档集未定义「每个工具必须具备的四个属性」这一框架：全篇没有「管理模式」这个词，没有把「作用效果」当作属性名，也没有题面这两组词表（`read / write / web / none` 的作用效果子集、`fs / subprocess / pty / web / none` 的管理模式五选一），因此题面这两条属性的行为无从给出，两个属性「为什么不同」在中心集内也没有对应裁决句。中心集里与四属性相邻、且真实存在的词汇是另外几套：工具名的可寻址面是闭合的——L1 权限规则的 `tool` 闭到七个值 `read read_image write edit lsp bash pwsh`，`builtinToolDeny` 按精确内置工具名处理，十五个 `team_*` 中心工具的名字由字面 spec 写死、且该集合自我声明「不是冻结的十三」；来源面是 `toolBindings[].owner`（工具的作者来源而不是成员身份）；效果面是准入内核的 `effectKind` 封闭七值 `tool-invoke read write list meta connect domain-ref`，配合 `maximumEffect` 复用 `allow / ask / deny` 阶梯，以及「没有任何投影规则覆盖这个效果即拒绝」的默认关闭；执行面是两个作者轴 `implementationOrigin`（`dsh-native` / `team-trusted-extension` / `standalone-runner` / `remote-provider`）与 `executionBoundary`（`trusted-host` / `confined-subprocess` / `delegated-remote`），更早的 `kind` / `adapterId` / `runnerId` 三键被按名拒绝；持久受治 PTY 属执行面事实（受管 PTY 与进程收容），不是逐工具的管理模式取值。按题面四个工具落到这些真实闭集上：bash 在 L1 可命名、属进程轴，进程轴判据不含 read/write 车道、缺 `authorization` 或 `execution` 即拒绝；write 在 L1 可命名并落在 `fs.write` 轴；grep 不在 L1 封闭七值内，只在 L3 按 `fs.read` 轴取 locator；goal 在中心集内没有效果声明、没有车道、也不在 L1 封闭七值内，唯一相关规定是「工具 Schema 中没有文件或网络参数不等于该工具没有 I/O，`present` / `skill` / `goal` 一类工具按实际 tool/service 轨迹归类为受控 FS 或具名 trusted-host delegation，无 I/O 声明的工具必须给出实际轨迹分类，缺分类按 UNKNOWN 不放行」，另有裁决否决 Team 自有的 Goal 工具适配器。结论：题面的四属性表与两组词表在中心集内不存在，只给了相邻术语与闭集，未定义题面要求的行为。

**依据**：docs/design/24-blueprint-permission-computation.md:30, 61；docs/design/25-single-call-permission.md:77-89；docs/design/22-capabilities-and-tool-io.md:120-124, 172-181, 276, 1065；docs/design/23-permission-layers.md:230-240；docs/design/03-rejected-designs.md:636

**自评**：缺失

**问**：3.5 网络管理通过什么模块实施？不经过 web 模块的工具是否默认受到 web 模块控制？未授权路径访问如何处理？工具可用性是否意味着所有参数和资源访问都获准？

**答**：网络管理由网络轴与受控 web service 面实施：`memberIoCeilings[].io.network` 与 `toolBindings[].io.network` 的模式是 `allow | restricted | deny`，编译产物里的 `effective.network.access` 由产品装配的网络消费点读取（`packages/runtime/team-services/src/web.ts`）；Service 侧受控面服务的封闭集合是 `['fs','subprocess','web','terminals']`，按 fs → subprocess → web → terminals 逐面 isolate 装配；MCP 工具名形如 `mcp__<server>__<tool>`，中心只判断该成员能否触达这个 server，网络轴不是 `allow` 就 `NETWORK_DENY`，`net.fetch` 轴取 `perTool.network ?? binding.network` 后同样在非 `allow` 时拒绝。不经过 web 模块的工具不因「没走 web 模块」就被 web 模块默认控制：网络车道只对落在网络轴的调用生效，其他调用按工具族分流——中心工具（15 个 `team_*`）allow 且不咨询任何 lane、宿主能力工具（8 个）allow 且其 I/O 是宿主服务自己的、未分类工具 `ADMISSION_TOOL_UNBOUND`；两条网络拒绝文案都写明「unset axis is not a permission」。未授权路径访问按 fail-closed 处理：车道内没有 allow 覆盖即 deny（`absence of an allow is never permission`），locator 缺席则 `ADMISSION_NO_LOCATOR`，逐工具条目存在但该轴没有编译值则 `ADMISSION_AXIS_UNSUPPORTED`；执行面的错误类别闭集是 `denied | hidden | undetermined`，其中没有 `ask`（真实系统调用只有做与不做）；终局拒绝不再向上游 lane 征询第二次意见，也不回落到「再问一次权限面」。工具可用性不意味着所有参数与资源访问都获准：工具可用只等于工具族存在，参数与资源还要过 locator 提取、车道匹配与效果覆盖；没有任何投影规则覆盖的效果默认关闭，未声明 ceiling 编译成类型化拒绝、绝不合成 `read: all`；进程轴同样「缺席即拒绝」（`ABSENCE IS NOT PERMISSION`）。

**依据**：docs/design/24-blueprint-permission-computation.md:67；docs/design/25-single-call-permission.md:61-89；docs/design/23-permission-layers.md:230-245；docs/design/27-execution-plane.md:31, 80, 334

**自评**：勉强

## 第四部分：配置与系统边界

**问**：4.1 Blueprint 在什么时候确定？既有 Team 是否自动继承新版 Blueprint？哪些配置可以在运行时发生变化？谁可以改变这些配置？Template 默认值与 Instance 覆盖有什么区别？

**答**：Blueprint 在建 Team 时确定：TeamSession 在建立那一刻把 `blueprintId@revision` 冻结成快照引用，绑定是 immutable 的，不能原地换成另一个蓝图（要换就换 TeamIntent / Root Session）。既有 Team 不自动继承新版 Blueprint：发布新 revision 后既有 Team 仍绑旧 revision，同 `(id, revision)` 再保存被拒（冻结意味着权威不再改变，同 revision 写入被拒使它永远无法改动已绑定 Team 的快照），要改只能出新 revision，而新 revision 只有新 Team 才用得上；`Blueprint hot upgrade / rebind` 在十六项否定清单内。运行时可变的配置都在蓝图之外的派生记录上：成员 `lifecycle` 与 `activityVersion`、团队级治理覆盖（`overrides` 表）、`permission_overlays`、`policyStates` 的当前状态、实例级自治与消息 overlay、human override、以及成员实例的有效模型变更（按实例级模型控制呈现，在飞请求不切换，界面要分别说清「当前请求用什么」与「下一请求用什么」）。谁可以改：`lifecycle` 由 lifecycle authority 的 CAS 改；权限覆盖由治理写路径改（Leader 的 grant/revoke 加 L2 overlay，且 overlay 是 deny-only）；策略状态由用户或被授权的 Leader 显式切换；human override 可在团队边界之外施加但不能越过外部硬策略、也不能创造不存在的 capability；创建期配置（`label` / `groupId` / `workspace` / `contextPolicy`）创建后无人可改。Template 默认值与 Instance 覆盖的区别在解析优先级与授权方向上：Team 自有值层的固定升序是 `blueprint` < `policyState` < `template` < `templateOverlay` < `instanceOverlay` < `humanOverride`，解析器逐单元取最高优先级的候选、一个 Team 层都没给则 fail closed 为 deny；但 I/O 与权限面上实例级 `permission_overlays` 只能收窄、不能授予新的 allow，而 `deny` 在值层是普通值、更高层可以合法放宽低层 deny——两条不是同一机制，读的时候不能互相代入。

**依据**：docs/design/20-object-model.md:109-114, 133-163, 339-357；docs/design/21-blueprint-language.md:291-303；docs/design/22-capabilities-and-tool-io.md:143-160；docs/design/25-single-call-permission.md:195-199；docs/design/05-product-definition.md:42, 123, 203

**自评**：清楚

**问**：4.2 请分别列举至少五种 Team 协调事实、至少五种 Agent 第一人称执行事实，并解释为什么两者需要关联，但不能相互冒充。

**答**：Team 协调事实（进 TeamDomain 与团队账本）取自中心集列出的九类：谁把工作给了谁、谁向谁报告了结果、申请与决定、成员生命周期变更、策略变更、警告确认、模型覆盖、进度/活动更新，加上控制请求与裁决的耐久事实。Agent 第一人称执行事实（进对应 Agent 的会话）取自中心集列出的五类：收到 relay 文本、模型读到被注入的上下文、给出回答、调用工具、工具返回。两者必须关联：团队范围的顺序只来自团队账本，而「这件工作到底做了什么、拿到什么」只存在于执行者自己的第一人称会话，二者靠 `requestToken`、`instanceId`、actor 归属与协调事实的意图/确认两笔对齐，才能回答「谁在何时让谁做了什么、结果是什么」；投递路径的意图收件人与实际路径也刻意分成两笔记录。两者不能相互冒充：会话只承担对应 Agent 的第一人称耐久执行史，团队范围的顺序只来自团队账本，把两类事实塞进同一张表、或让会话事件充当团队时间序，都是被废止的早期做法（不变量 42、44）；决定本身不等于工具被执行，真正的执行仍记在执行者自己的第一人称会话里；Team 类型的 SessionEvent 词汇也在否定清单内。换句话说，混成一份存储权威会同时丢掉两件事：账本的可重放顺序，与执行史的逐 Agent 归属。

**依据**：docs/design/05-product-definition.md:210, 301-303；docs/design/20-object-model.md:59-64；docs/design/26-lifecycle-and-control.md:89, 188

**自评**：清楚

**问**：4.3 Team 是否是 DAG 工作流引擎？Member Progress 是否自动构成 WorkflowState？Member 报告完成是否自动触发其他 Member？是否自动推断整个 Team 的任务完成状态？一等公民 Task / WorkItem 是否已经被确定为当前版本的必需能力？

**答**：1）Team 不是 DAG 工作流引擎：产品同时给出三条否定——不提供工作流状态机、不提供 DAG 调度、不提供自动任务完成推断，且 `formal WorkstreamInstance`、`WorkflowState`、`DAG scheduler`、`automatic workflow transition` 都在十六项否定清单内。2）Member Progress 不自动构成 WorkflowState：Progress 是成员主动报告的结构化协调事实，Activity 是可观察 telemetry，两者都不是 authoritative WorkflowState，不得自动使 PolicyState 迁移、激活审阅者、归档成员、宣告 workstream 完成或推进 DAG；UI 可以展示 progress，但不得把它提升为 task engine。3）Member 报告完成不自动触发其他 Member：`router-driven automatic activation` 在否定清单内；消息与进度只做投递与关联、都不推动状态机，不会把成员从 SETTLED 推回 RUNNING，也不会替一件工作写下结算。4）不自动推断整个 Team 的任务完成状态：`automatic task-completion inference` 在否定清单内；完成是显式 SETTLE 写下的耐久结算事实，Team 级「是否还能产生新 work」由 Admission State 管，不由完成推断管，且 Compatibility gate 只阻止 new Team work admission、不追溯取消已 admitted 的工作。5）一等公民 Task / WorkItem 没有被确定为本版本的必需能力：对象模型里没有 `WorkUnit` 这个 durable 实体、也没有第五个核心对象，工作单元只是一次被准入的执行，它的身份是调用方给的 `requestToken`，成员与工作单元是 1:N 的时间关系而不是持有关系；本版本给未来 Router / Workflow / Workstream 留了扩展缝，但明文禁止为未来概念给当前对象加字段、状态、事件或激活语义，因此把 Task/WorkItem 升为一等对象属于扩展缝上的未来工作，不是已冻结的本版本必需能力。

**依据**：docs/design/05-product-definition.md:34-53, 337-338；docs/design/20-object-model.md:239-252；docs/design/26-lifecycle-and-control.md:389-400, 554-557

**自评**：清楚

## 自评统计

题目数 16；清楚 13，勉强 1（3.5），缺失 2（3.3、3.4）；中心文档之间的矛盾 0 处。

「缺失」的两题不是没找到出处，而是中心集本身没有那条语义：3.3 的逐 Instance × 逐工具权限格被 `04` 登记为 OPEN，3.4 的四属性框架与两组词表在中心集内不存在。

另有 1 处不是中心集矛盾、而是中心集自己披露的分歧（计划 CCR-1 的「默认同步」与工具层的「默认异步」并存，`26` 原文并列不调和），因为它出现在计划与实现之间而不是两篇中心文档之间，未计入矛盾数。

## 我认为最难答的五道题

- 3.3：题面要求三个配置同时成立，而中心集的 `toolBindings` 是 Team 级、`memberIoCeilings` 按 `templateId`、实例 overlay 只能 deny，写不出题面要的 allow 路径差异。
- 3.4：题面的四属性与两组词表在中心集里一个都不存在，只能改答相邻的 `effectKind` 七值、两执行轴与「缺分类按 UNKNOWN 不放行」。
- 3.5：网络轴、MCP 可达性与 `NETWORK_DENY` 都有裁决句，但「web 模块」是不是网络的唯一实施入口在中心集里没有一句总述。
- 3.2：层级顺序与绑定关系都有明文，但「为什么必须看变更后的结果」要靠 L0 的「改到哪一档 effect」语义加两平面缺席语义合成，中心集没有一句直接陈述。
- 2.5：独立工作环境、workspace 不参与身份都有明文，但「不同 Member 的 workspace 默认是否共享」要靠 `inherit` 到 `TeamSession.defaultWorkspace` 加 `NOT_WIRED` 两条推出，题面默认语与文档默认值不一致。

## 我如果只改一处

中心文档集应先裁决 `04` 的 T5 #10（逐成员 × 逐工具的 I/O 载体选 A 还是 B），因为 3.3 是唯一一处让读者按现有文档写出「文档本身表达不了的权限配置」的缺口，而其余 15 题都已有可引用的裁决句。
