# 27 执行面（Execution Plane）

> 本篇承载 `04-decision-register.md` 的 13 条当前裁决：T3 #19、T5 #5–#6 / #14、T6 #5 / #6 / #8 / #20；第 230 轮补入 5 条：T4 #7、T5 #9、T5 #10、T5 #15、T5 #17。按两条执行路径重排；逐主题台账是 04 的对应 T 行。

**范围**：一次调用被判"可用"之后如何变成真实副作用——两条真实执行路径（Service 侧受控 Provider、OS 侧受限子进程）、两轴上界如何编译进这两条路径、assurance 轴的设计与现行闭合表、执行面与权限判定的先后、证据状态。**非范围**：权限层级模型见[第 23 篇](23-permission-layers.md)，加载期有效天花板算式见[第 24 篇](24-blueprint-permission-computation.md)，单次调用判定见[第 25 篇](25-single-call-permission.md)；Blueprint 字段表与代数演进见[第 21 篇](21-blueprint-language.md)；upstream seam 与 `CORE_SEAM_BLOCKER` 判据见[第 30 篇](30-host-seams.md)。

执行面回答的问题只有一个：一次调用已经被判定为"可用"之后，这个判定如何变成一个真实的副作用，以及在这个副作用发生的那一刻，谁还有权拒绝它。它不重新裁定权限，也不产生权限事实；它的全部输入是上游编译好的有效策略，全部输出是"放了"或"一个带类型的拒绝"。设计文档 architecture.md §14.1 Enforcement 段原文是这样一段话：受控 FS 服务受信的进程内 DSH 文件操作，受限子进程服务 subprocess 支撑的 ripgrep、Bash/pwsh、PTC 与 LSP，其中包含真实的读限制、写限制与任何承诺过的网络规则；外部 Web/HPC/MCP 与 domain 操作必须由真正的远端或受信 Provider 检查，本地进程沙箱对远端副作用没有任何力量；**所有必需的强制都从有效策略派生**，可选 assurance 声明不得削弱它（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:184`）。

这段话确立了两件事：执行面有**两条真实路径**而不是一条抽象路径；两条路径的强制都必须由有效策略派生，而不能由声明派生。另有一条关于粒度的判断需要先摆出来，因为它决定了后文所有"在哪里检查"的讨论：每次权限检查不等同于每次启动沙箱，Trusted Provider 在 I/O 检查时调用身份与策略代际，OS Runner 在 spawn 前编译不可突破的权限上界，持久进程重用同一上界；单次 OS 扩权新建执行域，权限收紧对旧进程需停止或排空，不能声称既有副作用被撤销（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:34`）。

## 1 两条真实执行路径：Service 侧与 OS 侧

### 1.1 为什么是两条而不是一条

一条执行路径无法同时满足两类工具。进程内的原生工具（`read`、`write`、`edit`、`grep`、`glob`）在 Host 自己的进程里通过 `ctx.fs` 干活，它们的副作用由 Provider 方法产生，因此只能在 Provider 边界上拦；Bash/pwsh 之类的工具把字符串交给一个子进程，副作用发生在另一个进程的地址空间里，进程内的任何检查都管不住它打开什么、连什么。设计文字把这条分工写成"controlled FS for trusted in-process DSH file operations; confined process for subprocess-backed …"（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:184`），并在同一段里给出三条必须一起读的限定：外部 Web/HPC/MCP 与 domain 操作必须由真正的远端或受信 Provider 检查；必需的强制全部派生自有效策略；可选 assurance 声明不得削弱它。

两条路径共享同一个上游产物。两轴上界先被编译成一份按 member × tool 求交的有效策略（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:42`），Service 侧拿它构造受控 Provider，OS 侧拿它编译执行 profile；两条路径的拒绝必须是同源决策链的不同端点，而不是两套各自成立的规则。ADR 的验收条款把这一点写成硬要求：P1–P4 的验收还必须覆盖 Member × Tool × Call 三者的相同身份/策略代际、实际 Provider consulted 记录和真实 I/O 结果，不能因为插件已 apply 或调用已获审批就宣称 I/O 限制生效（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:149`）；同时允许"调用批准但具体 I/O 因 ceiling 被拒绝"，但必须给出可解释的同源决策链（同处）。这四条保证的适用范围是**受治的 opt-in 路径**，不是默认行为：受治 preset 与它的 governed realm 开关（均见该文件 §0 D1）未装配时，默认 `standard` 路径保留 Alpha.4 envelope 与宿主原生授权，**不宣称**受 Alpha.5 confined I/O 上界治理，也不纳入逐工具矩阵；本卷早期「默认路径 I/O 上界照常生效」的读法已由 2026-11-09 勘误撤回（`docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:14-24`）。

两条路径各自对应一种无法用另一条路径补救的失败模式。进程内一侧，强制的唯一位置在工具体之外：设计把这条写成 `A5-BOUNDARY-01`——由 Team 的可信受限 Service Provider 或真实 OS 受限执行边界管理读/写/网络，不得依赖 LLM 或原生工具自行诚实声明；并明确 `service-mediated` 本质上是**部署者信任工具代码**，不隔离同进程直接 `node:fs` / `node:net` 的恶意调用（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:49`）。进程一侧，约束只能来自真实的 OS 边界：`os-confined` 仅约束真正进入受限进程及其后代的效果（同处）。过渡计划把这条限制作为已知冲突写进表里，措辞是"仅在已测条件下未观察到越界；受信 JS 不抗恶意旁路"（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:11-18`）。

两条路径也不改变工具本身。`A5-NATIVE-01` 禁止修改、Fork、复制、vendor 改造或重新实现任何 DSH 模型可见原生工具 `ToolDefinition` 的业务逻辑，允许的只是通过配置、上下文服务和通用代理引用原生工具定义（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:45`）；`A5-NATIVE-02` 要求接入新执行环境时参数、返回类型、输出呈现、流、取消、错误分类、后台/终端生命周期与同版上游正向行为对照，若通用接入使个别工具不兼容，记录 UNSUPPORTED 或明确条件降级，而不是复刻工具（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:47`）。因此执行面替换的是**环境**：同一个工具体，换一个受控的 `ctx.fs`，或者换一次受限 spawn。`leaf-process` 与 `whole-tool` 不是第三、第四种模式，而是 `os-confined` 的两种**内部形态**——前者就在受限子进程里做 I/O，后者必要时才在独立进程加载完整工具运行时（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:58`）；据此 `whole-tool` 的全功能隔离**不是本轮交付承诺**，过渡计划把它写进禁止项：不得做成本轮强制交付，也不得因原有开发投入与历史任务数而扩大需求（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:85`）。对既不能表达为 Provider 方法、也不能进入受限进程的未知同进程 JS 工具，结论是 `UNSUPPORTED` 或明确条件降级（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:47`），不是「待接线」，也不是为它复刻一份业务实现。

前三条边界之外还有一条失败关闭不变式：

- `A5-FALLBACK-01`（No Silent Bypass）：声称受限的路径在不可验证时失败关闭，不换未受限上游 Provider、不先执行后拒绝、不把一次性权限遗留给下一调用、不自动重放（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:51`）。

宿主侧的接缝清单被单列，装配时只允许走公开 seam：架构文档给出 DSH seams 表（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:50-62`），过渡计划把实施路线写成四步——公开 Provider/原版装配 → 零复制 `apply`/Context/Service wrapper → 具名缺口时最小基础设施 Fork → **绝不修改 Core/原生 ToolDefinition**（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:35`）。执行面的两条路径都落在前两步。

### 1.2 Service 侧：受信进程内的 `ctx.fs` 受控面

Service 侧所在的层是**进程内的 Provider 替换**，不是网络服务，也不是独立进程。装配入口在 `install.ts` 里以一次 isolate 调用开始：`root.isolate('fs', label)`（`packages/runtime/team-services/src/install.ts:5`），随后沿 fs → subprocess → web → terminals 的顺序逐面装配，一次 isolate 调用只装一个 service（`packages/runtime/team-services/src/install.ts:499-527`）。fs 面在装配时构造两件东西：守卫对象 `createMemberFsGuard(policy, undefined, input.approvedAskAuthority)`（`packages/runtime/team-services/src/install.ts:520`），以及一个可选的观察守卫加受控 Provider 类 `createConfinedFileSystemClass(...)`（`packages/runtime/team-services/src/install.ts:530`）。这条 isolate 的语义边界不能读宽：`ctx.isolate()` 隔离的是 Cordis 服务作用域，**不**隔离同进程内任意 Node I/O——同一 realm 里的其他代码仍能直接碰文件与网络，因此产品保证只能来自受控 Provider 本身，不能来自「已经 isolate 过」（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:62`）。

这一层验证的是**"这个 member 用这个工具碰这个定位符是否被允许"**，也就是数据面对象上的授权，而不是"这个路径在真实文件系统里能被打开"。受控类的实现方式被明确约束为不得重写宿主 Provider：每个被守卫的方法先向 scope 询问准入，再调用 `super.<method>`；准入在 `this.processPath(target)` 上求值，即 Provider 解析出的规范宿主路径，因此一个位于 lane 内、指向 lane 外的 symlink 会在解析后的路径上被拒绝（`packages/tools/src/native-fs-binding.ts:486-493`）。准入谓词本身是一个公开的纯函数 `laneAdmits(roots, hostPath)`，委托给 `withinAny`（`packages/tools/src/native-fs-binding.ts:478-480`）。

路径之外，这一层还区分读与写两个轴。守卫的决策点分布在 `evaluateLocatorAccess`（`packages/runtime/team-services/src/fs.ts:16`）与各方法的咨询位点上（`packages/runtime/team-services/src/fs.ts:248`、`:280-281`、`:323`、`:337`）；`ask` 的语义在这里兑现为一个**在 `super.<method>` 之前**抛出的带类型拒绝（`packages/runtime/team-services/src/fs.ts:36`），而不是一个等待用户点确认的挂起。失败返回值是闭合的拒绝码集合：`IO_READ_DENIED`、`IO_WRITE_DENIED`、`IO_WRITE_REQUIRES_READ`、`IO_POLICY_UNSUPPORTED`、`IO_ASK_REQUIRES_APPROVAL`、`IO_ASK_RECEIPT_REFUSED`、`NETWORK_UNCONFINED_REALM`、`NETWORK_PROOF_FACE_MISMATCH`、`WEB_DESTINATION_FORBIDDEN`、`WEB_REQUEST_MALFORMED`、`WEB_PROVIDER_UNAVAILABLE`（`packages/runtime/team-services/src/types.ts:27-118`），装配期另有 `MEMBER_POLICY_UNAVAILABLE`、`MEMBER_POLICY_STALE`、`SERVICE_MOUNT_FAILED` 一类的安装码（`packages/runtime/team-services/src/types.ts:120` 起）。每次咨询都会落一条可观察事实，schema 为 `a5sf-guard-consult/1`（`packages/runtime/team-services/src/guard-observability.ts:46`），这正是 ADR 要求的"实际 Provider consulted 记录"的载体。

同一装配链上还有两处值得单列的语义。终端面拒绝双重终端：`TERMINALS_DOUBLE_TERMINAL_REFUSED`（`packages/runtime/team-services/src/install.ts:470-486`）。以及只装 fs 的绑定 realm，它在 `faces` 上把其余三个面显式写成 `null`——`fs: 'confined'`，`subprocess: null`、`web: null`、`terminals: null`（`packages/runtime/team-services/src/install.ts:927`），让挂载 seam 对进程消费者直接拒绝，而不是留下一个可以临时补上的空位。

装配期的失败关闭是这一层的第二个职责。策略不可得或已过期时，装配不完成，返回 `MEMBER_POLICY_UNAVAILABLE`、`MEMBER_POLICY_STALE` 一类安装码，而不是装一个说话更松的守卫（`packages/runtime/team-services/src/types.ts:120` 起）。这与执行面"可否决但不放行"的总体方向一致：装配失败的结果是"没有服务工作"，不是"服务以默认权限工作"。

第三个职责是可解释性。每次咨询落一条 `a5sf-guard-consult/1` 事实（`packages/runtime/team-services/src/guard-observability.ts:46`），拒绝码再被映射回它所属的 lane：`IO_POLICY_UNSUPPORTED`、`IO_ASK_REQUIRES_APPROVAL`、`IO_ASK_RECEIPT_REFUSED` 归到 `ask`，其余归到 `deny`（`packages/runtime/team-services/src/guard-observability.ts:273`）。这条映射让"调用被批准但 I/O 被拒绝"能给出可读的同源决策链，而不是一个孤立的错误串。

该层还覆盖 fs 之外的两个面。web 面与 terminals 面同样以 isolate 装配，一次装一个（`packages/runtime/team-services/src/install.ts:499-527`）；web 面持有的是 egress 绑定，不持有远端行为，因此它只能拒绝"这个目的地/这个请求形状不允许"，不能声称远端实际做了什么（`packages/runtime/team-services/src/types.ts:27-118` 的 `WEB_*` 与 `NETWORK_PROOF_FACE_MISMATCH`）。

本层的拒绝面按类别可以列成五项，各有自己的类型：

- 路径准入：`PATH_NOT_ALLOWED`、`PATH_SYMLINK_ESCAPE` 一类的定位符拒绝，集中在 `PATH_GUARD_REFUSAL_CODES`（`packages/runtime/member-io-policy/src/provider-capabilities.ts:192-208`），求值入口是 `evaluateLocatorAccess`（`packages/runtime/member-io-policy/src/provider-capabilities.ts:454-473`）。
- 能力缺失：Provider 不具备所需方法时返回 `PROVIDER_CAPABILITY_MISSING` 或 `PROVIDER_CAPABILITY_UNKNOWN`（`packages/runtime/member-io-policy/src/provider-capabilities.ts:75-78`）。
- ask：`IO_ASK_REQUIRES_APPROVAL` 与 `IO_ASK_RECEIPT_REFUSED`（`packages/runtime/team-services/src/types.ts:27-118`）。
- 网络与远端：`NETWORK_UNCONFINED_REALM`、`NETWORK_PROOF_FACE_MISMATCH`、`WEB_DESTINATION_FORBIDDEN`、`WEB_REQUEST_MALFORMED`、`WEB_PROVIDER_UNAVAILABLE`（`packages/runtime/team-services/src/types.ts:27-118`）。
- 装配：`MEMBER_POLICY_UNAVAILABLE`、`MEMBER_POLICY_STALE`、`SERVICE_MOUNT_FAILED` 一类安装码（`packages/runtime/team-services/src/types.ts:120` 起）。

### 1.3 OS 侧：受限子进程

OS 侧所在的层是**Host 进程之外的一次受限 spawn**。它的入口拒绝一切退化：`runner.ts` 的模块文档写明它绝不回落到裸 `spawn`，且 `danger-full-access` 的提前返回被夹紧（`packages/runtime/team-sandbox/src/runner.ts:8-11`）。拒绝码只有三个：`PROFILE_REFUSED`、`ENFORCEMENT_UNAVAILABLE`、`EMPTY_ARGV`（`packages/runtime/team-sandbox/src/runner.ts:34`）。

这一层验证的是**"这个子进程在真实操作系统里究竟能碰到什么"**，属于能力而非授权。执行计划分四步：空 argv 检查、profile 编译、`provider.probe()`、按维度逐个比对 `enforced` 档位（`content-read`、`write`、`network-destination`），任一维度不达成就返回带类型拒绝（`packages/runtime/team-sandbox/src/runner.ts:64-99`）。profile 的编译器把有效策略折叠成一组 `allowPaths` 加读/写位掩码，并在 `network.access === 'deny'` 时才产出 `networkProfile: 'deny'`，其余情况该字段为 `undefined`（`packages/runtime/team-sandbox/src/profile.ts:128`）。这里有两个表达力硬边界：`mode: 'all'` 被拒绝为 `PATH_LANE_UNRESTRICTED`，理由是默认拒绝的 OS 规则集无法在不改变策略的前提下表达"无白名单"；带 `ask` 的轴被拒绝为 `PATH_LANE_UNSUPPORTED`，理由是 ask 不是 OS 授予，profile 从不会把它升级（`packages/runtime/team-sandbox/src/profile.ts:85-89`）。第三条同类边界在 deny 上：Landlock 规则是叠加式的、没有负规则，因此一个严格位于某条 allow 之下的 deny 根本无法表达，编译器只保留"等于或祖先"的情形，其余拒绝而不是静默授予被拒子树（`packages/runtime/team-sandbox/src/profile.ts:95-103`）。

在真实的 subprocess 服务里，OS 侧不是每次调用都重新编译。`compileExecutionProfile(effective)` 在每个 realm 上只编译一次，且拒绝会被记住（`packages/runtime/team-services/src/subprocess.ts:1473`），随后是 lane 守卫与写 lane 守卫（`packages/runtime/team-services/src/subprocess.ts:1474-1477`）、归因队列与 `admissionGuard`（`packages/runtime/team-services/src/subprocess.ts:1479-1506`）。这条"编译一次、拒绝记忆"的形态直接对应 1.1 引用的粒度判断：持久进程重用同一上界。

按维度比对这一步值得单说，因为它决定了失败的样子。runner 不是"整体可用/整体不可用"的二元判断，而是逐维度读 `provider.probe()` 的档位，只有该维度达到 `enforced` 才放行该维度的承诺（`packages/runtime/team-sandbox/src/runner.ts:77-85`）。这解释了为什么 P1-07 的探针表可以把 `content-read`、`write` 判为强制，同时把 `directory-metadata`、`alias`、`network-destination` 判为不支持（`dev/agent-workflow/evidence/a5sf-p1-07/OS-RUNNER-EVIDENCE.md:7-20`）：同一后端在不同维度上给不出同等保证，执行面如实按维度收敛承诺，而不是取最弱一环就整体拒绝、或取最强一环就整体宣称。

拒绝记忆带来一个生命周期后果：一旦某个 realm 的 profile 编译失败，该 realm 内的后续调用不会"再试一次看看能不能成"（`packages/runtime/team-services/src/subprocess.ts:1473`）。这与 `A5-FALLBACK-01` 的"不得自动重放可能已产生副作用的操作"同向（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:51`），但落点不同：后者管的是已执行的调用，前者管的是未成立的边界。

OS 侧没有并行的第二条实现。subprocess 服务只把"准入"与"OS 约束"分成两个层次，模块文档明确这是两层而不是两套机制：任进程创建之前的准入，以及其后真正的 OS 收容（`packages/runtime/team-services/src/subprocess.ts:1-29`）。第二层的能力边界被实测固定下来，正反两半都有对应证据（`dev/agent-workflow/evidence/a5sf-bl16-grep/README.md`），因此这一节引用的"内核会服务哪些读"不是推测，而是被断言臂验证过的行为。

四步计划里每一步挡的东西可以分开看：

- 空 argv 检查挡的是"没有程序可执行"这一类退化，返回 `EMPTY_ARGV`（`packages/runtime/team-sandbox/src/runner.ts:34`）。
- profile 编译挡的是"策略无法用该后端表达"，返回 `PROFILE_REFUSED`，具体理由来自编译器的拒绝码集合（`packages/runtime/team-sandbox/src/profile.ts:38-44`）。
- `provider.probe()` 挡的是"后端声称支持但实际不可用"，返回 `ENFORCEMENT_UNAVAILABLE`（`packages/runtime/team-sandbox/src/runner.ts:34`）。
- 逐维度 `enforced` 门挡的是"后端支持但只支持一部分"：该维度不达成就把该维度的承诺收回（`packages/runtime/team-sandbox/src/runner.ts:77-85`）。

### 1.4 责任边界与重叠

Service 侧决定"这个 member 用这个工具是否被允许碰这个定位符"，OS 侧决定"这个进程实际能到达哪里"。两者都不是策略来源：有效策略由上游编译，两条路径只消费。这正是设计文字"所有必需的强制都从有效策略派生"在实现上的落点（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:184`）。

重叠面是 subprocess 支撑的工具。以 `grep` 为例，调用准入在进程创建之前就按 `fs.read` 判过一次（`packages/runtime/src/plugin/vnext/admission.ts:77-92`），子进程启动后又受 OS 上界约束（`packages/runtime/team-services/src/subprocess.ts:1473`）。两次拒绝都失败关闭，且都读同一份有效策略，因此不存在"谁先谁后"的依赖；重叠不是冗余，因为两次拒绝覆盖的是不同的攻击面：前者拦"这个定位符不在 lane 里"，后者拦"这个子进程在 lane 之外仍然能打开"。

不重叠面同样明确。OS 侧没有审批概念——`ask` 在 profile 编译器里直接被拒绝，因为"ask is not an OS grant and the profile never upgrades it"（`packages/runtime/team-sandbox/src/profile.ts:88-89`）。Service 侧不能约束进程——只装 fs 的绑定 realm 把 `subprocess` 写成 `null`（`packages/runtime/team-services/src/install.ts:927`），受控面服务的封闭集合是 `['fs','subprocess','web','terminals']`（`packages/runtime/src/plugin/vnext/realm-lane.mjs:31-34`），挂载 seam 对进程消费者拒绝。远端面既不归 Service 侧也不归 OS 侧：本地进程沙箱对远端副作用没有力量，必须由真正的远端或受信 Provider 检查（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:184`）。已交付的受管 realm 在同一处把这条限制写成披露：受限子进程跑在 HOST 的网络命名空间里（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:47`）。

把三层分开写便于检查：策略来源在上游（编译产物），Service 侧与 OS 侧是消费者，远端 Provider 是第三方责任方。任何一次越界事故都能被定位到这三层之一，而不是笼统地归给"沙箱没生效"。这也是 ADR 为什么要求记录"实际 Provider consulted"——它把"哪一层被问过"从推断变成事实（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:149`）。

重叠面还需要一条限定：它只发生在 subprocess 支撑的工具上，而且两侧问的不是同一个问题。调用准入按工具轴判"这个工具在这次调用里被允许执行什么类别"，OS 上界判"这个进程能到达哪里"；两者都对同一个有效策略求值，但前者的对象是工具调用，后者的对象是操作系统原语。因此两边同时拒绝时不构成矛盾，只有一边拒绝时也不构成遗漏（`packages/runtime/src/plugin/vnext/admission.ts:77-92`、`packages/runtime/team-services/src/subprocess.ts:1473-1477`）。

## 2 两轴上界如何编译进两条路径

### 2.1 上界的形式

上界是一个交集，不是一个数：`MemberCeiling(member) ∩ ToolRestriction(member,tool)`（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:18`）。产品语义把它写成三条：Member ceiling 是所有工具共享的硬上界；工具级 v4 限制可以进一步收窄，不能反向扩权；最终 `EffectiveIo(member,tool,call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member,tool)`，且工具调用审批不扩大这两个硬上界（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:33`）。同一段还规定了两件事：确需调整 ceiling 时走明确授权的策略变更并更新代际；InvocationAuthority 从现有一次性审批借用，不建立第二个 GrantStore（同处）。

交集这个形式有两个容易被忽略的性质。其一，它是单调的：任何一侧收紧都会使结果收紧，任何一侧放宽都不会使结果放宽到超出另一侧——这正是"工具级限制可以进一步收窄，不能反向扩权"的算术含义（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:33`）。其二，它是逐轴的：读、写、网络各自求交，不存在"整体取最严"的合并，`A5-GENERIC-02` 的表述是"read / write / network 每轴独立求交，所有 FS/Web/Subprocess/PTY/OS runner 遵守同一硬上界"（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:61`）。

同一段文字还规定了两个"不做"：不新建第二个 GrantStore，以及单次批准只在硬上界**内部**对这次调用生效（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:33`、`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:61`）。两条合起来排除了"把审批当成策略来源"的整类设计，也就解释了为什么执行面从不向审批系统要一个更宽的答案（见第 6 节）。同处还钉死调用身份的来源：`InvocationAuthority` 必须按这次调用的可信上下文绑定，`memberId`、工具定义身份、`callId`、`policyRevision` 在准入到 Service / OS 后端之间一路一致；**不得**用 argv、cwd、环境变量或全局可变 `currentMember` 充当唯一身份，否则同一进程内两次调用可以互相借用授权（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:33`、`:100`）。

### 2.2 `memberIoCeilings` 在 Blueprint 里的位置

`memberIoCeilings` 是 v4 顶层的一个**家族名**，不是工具字段：常量 `BLUEPRINT_V4_MEMBER_CEILING_FAMILY = 'memberIoCeilings'`（`packages/domain/blueprint/src/blueprint-v4.ts:87`），作为可选字段挂在 `TeamBlueprintV4Core` 上（`packages/domain/blueprint/src/blueprint-v4.ts:206`），v4 顶层形状 = v3 加两个 v4 家族（`packages/domain/blueprint/src/blueprint-v4.ts:92-97`）。它的每个条目是闭合的 `['templateId','io']`（`packages/domain/blueprint/src/blueprint-v4.ts:89`），即"某成员模板 → 一条 I/O 上界"，因此它是**按成员模板**声明的文档，而不是按工具。另一条轴在工具绑定里：`BLUEPRINT_V4_TOOL_BINDING_FIELDS`（`packages/domain/blueprint/src/blueprint-v4.ts:100`）与 `BLUEPRINT_V4_IO_FIELDS = ['read','write','network']`（`packages/domain/blueprint/src/blueprint-v4.ts:105`），读写模式只有 `['all','restricted']` 两个，各有必填键与允许键集、闭集之外即拒绝（`packages/domain/blueprint/src/blueprint-v4.ts:108-113`），网络模式是 `allow | restricted | deny`（`packages/domain/blueprint/src/blueprint-v4.ts:115-121`）。两个家族共用同一个 `validateIoBlock`（`packages/domain/blueprint/src/blueprint-v4.ts:392-419`），这就是"同一套 I/O 语法、两个声明面"的机制来源。

`memberIoCeilings` 的校验把 `templateId` 闭合到该 Blueprint 自己的模板集合（含 leader），重复条目被拒绝（`packages/domain/blueprint/src/blueprint-v4.ts:479-530`，问题码 `duplicate-member-ceiling` 见 `packages/domain/blueprint/src/blueprint-v4.ts:143-150`）。有一条关于"缺省"的规则必须与上界一起读：该家族是可选的、只在其存在时进入哈希，缺省表示没有 ceiling，绝不会被综合成 `read: all`（`packages/domain/blueprint/src/blueprint-v4.ts:63-86`）。

三处细节值得展开。第一，家族名是常量而不是字面量散落，下游按名字取家族的代码因此有单一来源（`packages/domain/blueprint/src/blueprint-v4.ts:87`）。第二，条目的键是 `templateId` 而不是成员实例 id：上界按模板声明，具体成员在创建时按模板绑定，因此同一个模板的多个成员共享同一条上界，上界本身不随实例变化（`packages/domain/blueprint/src/blueprint-v4.ts:89`，模板集合闭合见 `:479-530`）。第三，leader 也在闭合集合里，不是例外（`packages/domain/blueprint/src/blueprint-v4.ts:479-530`）。

缺省语义还有一层后果需要与 2.1 的交集一起看：若某模板没有 ceiling 条目，编译期得到的是带类型拒绝，而不是"该成员不受限"（`packages/runtime/member-io-policy/src/compile.ts:115-121`）。也就是说"没写"与"写了 all"在结果上都通向拒绝，区别只在于拒绝的理由。这消除了"忘记声明即获得全权"的整类事故，代价是任何新模板都必须显式声明上界才能跑起来。

### 2.3 编译产物

编译器分三级。`compileMemberPolicy` 把成员上界编译成一份成员策略（`packages/runtime/member-io-policy/src/compile.ts:87-161`）；未声明 ceiling 时返回带类型拒绝而不是综合出一个全开策略（`packages/runtime/member-io-policy/src/compile.ts:115-121`）；`network: restricted` 在这一代不受支持，直接拒绝（`packages/runtime/member-io-policy/src/compile.ts:128-130`）。`compileEffectiveIo` 做逐轴求交（`packages/runtime/member-io-policy/src/compile.ts:176-245`），工具侧的 `network` 落到 `'unsupported'`（`packages/runtime/member-io-policy/src/compile.ts:190-192`）。`projectToolIoRestriction` 把授权面与执行面的携带关系一并产出，`network` 同样落到 `'unsupported'`（`packages/runtime/member-io-policy/src/compile.ts:246-286`，落点 `:281`）。

编译产物带一个可引用的修订标识：`derivePolicyRevision` 产出 `a5sf1:<sha256 前 32>` 形式的串（`packages/runtime/member-io-policy/src/compile.ts:77-79`）。这个标识被下游**逐字节消费**而非重新推导：`createProductRealmProvider.compiledFor` 把身份原样传入（`packages/runtime/team-services/src/product-assembly.ts:1346-1405`）。模块文档同时写死了四条失败关闭定律：未声明 ceiling 返回带类型拒绝、`network: restricted` 不受支持、代际/修订/成员/绑定过期一律拒绝、读与写不互相蕴含（`packages/runtime/member-io-policy/src/compile.ts:1-24`）。

产物分三级而不是一级，原因在于三个消费者的诉求不同。成员策略面向"这个成员的上界是什么"（`packages/runtime/member-io-policy/src/compile.ts:87-161`）；有效 I/O 面向"这一次 member × tool × call 的交集是什么"（`packages/runtime/member-io-policy/src/compile.ts:176-245`）；工具侧投影面向"这个工具被允许的效果集合是什么、哪些面被降级为不支持"（`packages/runtime/member-io-policy/src/compile.ts:246-286`）。三者共享同一个修订串（`packages/runtime/member-io-policy/src/compile.ts:77-79`），因此任何一次拒绝都能指回同一代策略。

还有两条边界条件值得记下。其一，代际/修订/成员/绑定的过期检查在编译期完成（`packages/runtime/member-io-policy/src/compile.ts:1-24`），执行面不重复做身份推断——它拿到的就是一份已经绑定过身份的产物。其二，`toolBindings[].io` 的语法虽然与成员上界共用同一个校验器（`packages/domain/blueprint/src/blueprint-v4.ts:392-419`），但语义位置不同：成员上界是硬天花板，工具级限制只能收窄（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:33`）。共用校验器保证两种声明用同一种语法说话，不保证它们具有同一种权威。

### 2.4 编译产物进入两条路径的落点与生效步骤

Service 侧的落点是守卫构造。`createMemberFsGuard(policy, undefined, input.approvedAskAuthority)` 接收编译产物（`packages/runtime/team-services/src/install.ts:520`），此后每个被守卫方法在 `processPath` 上求准入（`packages/tools/src/native-fs-binding.ts:486-493`），决策点见 `packages/runtime/team-services/src/fs.ts:248`、`:323`、`:337`。

OS 侧的落点是执行 profile。`compileExecutionProfile(effective)` 把同一份有效策略折叠为 `allowPaths` 与读写位（`packages/runtime/team-sandbox/src/profile.ts:79-133`），在 realm 装配时调用一次并记住拒绝（`packages/runtime/team-services/src/subprocess.ts:1473`）；spawn 前再经四步计划（`packages/runtime/team-sandbox/src/runner.ts:64-99`）。

生效时刻因此有四个，且都不是"每次调用重新编译策略"：装配期（`packages/runtime/team-services/src/install.ts:499-530`，绑定 realm 见 `:851-939`）、每次调用进工具体之前（`packages/runtime/team-services/src/fs.ts:36`、`packages/tools/src/native-fs-binding.ts:666` 起、`packages/runtime/src/plugin/vnext/admission.ts:436`）、每次 spawn 之前（`packages/runtime/team-sandbox/src/runner.ts:64-99`）、以及 realm 生命周期内（`packages/runtime/team-services/src/subprocess.ts:1473` 的拒绝记忆）。

还有一条防"声明代偿"的规则落在装配期：process 类绑定不得比 ceiling 更窄，否则以 `REALM_DECLARATION_INVALID` 拒绝，措辞是"declare the ceiling lane … or drop the binding instead of shipping an unenforced narrowing"（`packages/runtime/team-services/src/product-assembly.ts:1432-1450`）。它挡的是"用一条更窄的声明掩盖没有真正上界"的做法。

生效点分散在四处，但它们不是四份策略。四处消费的都是同一次编译的产物，差异只在检查的对象：装配期检查"这个 realm 的声明是否比 ceiling 更窄"；调用前检查"这个定位符/这个工具是否在 lane 里"；spawn 前检查"这个 profile 能否被后端表达"；realm 生命周期内检查"上一次失败是否已经作废了这个 realm"。这样分工的好处是每个检查点只回答一个问题，坏处是任何一个检查点缺席都不会被另一个点补上——这也是为什么 1.4 强调重叠只成立于 subprocess 支撑的工具上。

还有一条时序事实值得单列：编译产物在装配期就固定下来，而不是每次调用重新读取 Blueprint。`compiledFor` 把身份逐字节消费、再调用编译器的形态（`packages/runtime/team-services/src/product-assembly.ts:1346-1405`）意味着一次装配绑定一个代际；代际变了，装配必须重做，而不是让旧 realm 继续按旧策略跑。

## 3 `sandbox_permissions` 三态与成员无审批通道的设计后果

### 3.1 三态与升级阶梯

`SandboxMode` 在宿主沙箱包里是三个值：`'read-only' | 'workspace-write' | 'danger-full-access'`（`@deepseek-ai/dsh-sandbox@0.2.0-rc.2` 的 `lib/types/index.d.ts:19`）。升级关系写成显式表：`read-only → ['workspace-write','danger-full-access']`，`workspace-write → ['danger-full-access']`（同包 `lib/index.js:30-33`）。升级目标集合是 `['workspace-write','danger-full-access']`（同包 `lib/index.js:42`），而校验发生在**执行时而非 schema 时**（同包 `lib/index.js:26-29`）。

三态配一张有向升级表，含义是：升级只能向上、只能到表里列出的目标、且必须经过一次显式的批准动作。宿主实现把批准做成一个有序的失败关闭流程，先取批准再执行（同包 `lib/types/escalation.d.ts:5-8` 的批准顺序与 `:35-40` 的成对约束）。表在执行时检查、从不烘进工具 schema，此处的理由是 schema 为 registry 全局而有效模式是每次调用的事实（同包 `lib/types/escalation.d.ts:19-24`）。这条顺序与本文第 6 节讨论的执行面顺序属同一类约束：批准不能发生在副作用之后。

三态与 Team 的 I/O 上界由不同模块各自处理，交界处靠显式拒绝而不是靠换算。模式一侧，`danger-full-access` 的提前返回被夹紧，不允许它成为绕过上界的入口（`packages/runtime/team-sandbox/src/runner.ts:8-11`）；上界一侧，`mode: 'all'` 的轴被拒绝为 `PATH_LANE_UNRESTRICTED`，理由是默认拒绝的 OS 规则集无法表达无白名单（`packages/runtime/team-sandbox/src/profile.ts:85-86`）。两处都选择拒绝，而不是把一方的宽窄折算成另一方的宽窄。

三态与升级表的可判定内容有三条：

- 状态只有三个值，没有第四个（`@deepseek-ai/dsh-sandbox@0.2.0-rc.2` 的 `lib/types/index.d.ts:19`）。
- 升级只能沿有向表前进：`read-only → workspace-write`、`read-only → danger-full-access`、`workspace-write → danger-full-access`（同包 `lib/index.js:30-33`）。
- 目标集合固定为 `['workspace-write','danger-full-access']`，且判定发生在执行时（同包 `lib/index.js:42`、`:26-29`）。

### 3.2 谁能发起升级

发起者是**工具的调用方**，前提是该工具的入参 schema 暴露了 `sandbox_permissions` 且与 `justification` 成对出现；`approveEscalation` 以失败关闭的顺序穿过用户批准，并且发生在执行之前（同包 `lib/types/escalation.d.ts:35-40` 的成对约束与 `:5-8` 的批准顺序）。不是每个组合都提供这条通道：pwsh 的实现里明写"`sandbox_permissions` is not available in this composition (no sandboxing executor to escalate)"（`tests/deepseek-harness-test-use/packages/shell/tool-pwsh/src/index.ts:249-250`），即通道是否存在取决于装配，而不是取决于模型是否想用。

通道的存在性是装配属性，这带来一个容易误读的后果：模型在 schema 里看不到 `sandbox_permissions`，并不等于"这个环境没有沙箱"，也可能等于"这个环境没有可升级的执行器"。宿主 pwsh 的拒绝文本正好把两种情况区分开——它抛出的是"这个组合里没有可升级的沙箱执行器"，而不是"不需要升级"（`tests/deepseek-harness-test-use/packages/shell/tool-pwsh/src/index.ts:249-250`）。

### 3.3 成员调用面没有这条通道

受管 realm 里的受限终端只注册 `command / description / workdir` 三个参数，模块文档把这条与另外两条并列披露：`NO PERSISTENT SHELL`（每条命令都是一个全新的受限子进程）、`NO BACKGROUND JOBS / TIMEOUT / ESCALATION`（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:52-54`）。这三条里只有后两条是当期产品行为；`NO PERSISTENT SHELL` 描述该模块默认关闭时的形态，产品组合置 `nativeBashPty: true` 后不适用，理由与取代记录见下一段。实测侧的断言臂与参数面一致：`no-sandbox_permissions`、`no-timeoutMs`、`no-run_in_background`、`params-command-description-workdir`（`tests/world-factory/drivers/a5sf-live-member/run-boot.mjs:650-668`）；持久性不在参数面断言之列，它由组装决定。

这里的当期裁决由产品组合决定，不由 realm 模块的默认值决定：受治 Member 的 `bash` 是**持久受治理 PTY**。产品组合在 `packages/runtime/src/plugin/host.ts:2481` 传 `nativeBashPty: true`，realm 据此注册 `{ mode: 'pty' }`（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:486-494`），因此「每条命令都是一个全新的受限子进程」不是当期产品行为（2026-12-08 owner 裁决，`docs/design/04-decision-register.md:211`；`docs/design/04-decision-register.md:420` 为结案条目）。
被取代的历史版本有两层，取代它的是 2026-12-08 的那条裁决：一是 2026-11-11 授权文本里的「fresh confined child、无持久 shell 状态」，发货实况与之相反（`dev/agent-workflow/SESSION_ROUTER_LOG.md:8252-8253`）；二是同一模块的 `NO PERSISTENT SHELL` 自述与 `nativeBashPty = false` 默认值（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:52`、`:214`），它描述的是该模块**单独使用时**的默认形态，产品组合显式置真后不再适用。

受管 realm 的其余事实来源值得单列，因为它决定了上文的披露是否可信。provider 的每一个事实都取自真实 Team 事实：解析绑定的 Blueprint、读取耐久权威代际，再经 `deriveProductRealmPlanFromBlueprint` → `parseProductRealmDeclaration` → `compileMemberPolicy`（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:15-34`）。它的 realm id 是固定串 `a5sf-governed-member`（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:76`），shell 绑定名是 `dsh.subprocess/exec`（`:79`），web 绑定名是 `dsh.web/egress`（`:88`）。

该 realm 把"不交付什么"单列成一段（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:45-46`），可以逐条列出：

- 网络：受限子进程跑在 HOST 网络命名空间；声明路径对收窄的网络 lane 在任何 realm 出现之前就以 `NETWORK_UNCONFINED_REALM` 拒绝，因此该 provider 从不申请 netns，也不声称 BL-42 的证明（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:47-51`）。
- 持久 shell：模块默认形态不提供（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:52-53`），但产品组合置 `nativeBashPty: true` 后走持久 PTY，该条已进入被取代记录（见 3.3）。
- 后台任务 / 超时 / 升级：不提供，受限终端只注册 `command`/`description`/`workdir` 三个参数（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:54-55`）。
- 动态读取：`$(...)`、反引号、`$VAR` 拼出的路径不能在词法上归因，也**不在准入处拒绝**（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:56-57`）。
- workspace / scratch：不按 Team 作用域隔离（`NOT_WIRED`），scratch 根是一个部署级目录而不是每个 Team 的子树（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:58-59`）。

最后两条与执行面的关系最直接：当路径由符号动态拼出时，"这个调用读到了什么"无法被证明，而执行面能给的只是"这个进程被允许到达哪里"。

**shell 的 lane 是工具级的，不是 ceiling 级的（2026-12-11）。** PTY 是进程类 `ToolBinding` 的执行载体，因此它编译 OS profile 用的 lane 就是那个 binding 已编译的 effective lane——`install.ts` 把 `input.subprocess.effective`（受限子进程面持有的同一条 lane）交给 `createGovernedPtyTerminalFace`（`packages/runtime/team-services/src/install.ts:654-668`），不装配受限子进程面的组合才退回 ceiling。进程类 binding 之间是**折叠**而不是"一条 binding 一个终端面"：一个 preset 只注册一份 `bash` 定义，isolate 只会遮蔽它而不会路由出第二个 `terminals` 服务，所以共享同一个 shell 的多条进程类 binding 取交集——对其中任一名字都是真的唯一 lane，绝不宽于 ceiling（`packages/runtime/team-services/src/product-assembly.ts:1421-1436`）。单一进程类 binding（今日发货形态）得到的就是它自己声明的 lane。

OS profile 的形状由 `narrowSandboxPolicy` 决定，规则只有三条（`packages/runtime/team-services/src/terminal-pty.ts:274-311`）：`mode` 取 `min(base.mode, ceiling)`，ceiling 永远到不了 `danger-full-access` 且 `read-only` 保持 `read-only`；`workspaceRoot` 取**包含 session cwd 的最深声明写根**，是唯一可写根；cwd 不在任何声明根内则没有可写根 → `read-only`（shell 仍能启动，只是写不了，reason = `no-writable-root`）。也就是说 PTY 面只主张**写轴**，读轴在 `narrowSandboxPolicy` 里没有对应机制——这是本卷要披露的限制，不是"读已被保证"。任务终端走同一函数，但用被批准的那个 locator 自己算 profile（见 3.5）。

### 3.4 设计后果

成员在调用时刻不能自己打开审批通道，这不是缺陷而是这套设计的第一性后果：ceiling 是策略事实，不是每次调用的可协商项。`ask` 在执行面上只有两个消费点，都在进程类执行路径上，都以"先有耐久允许、再消费一次"为前提（见 3.5）；Service 侧的 fs / 子进程 guard 仍然没有消费者。

第一条后果是 guard 平面上的 `ask` 的语义被压成拒绝。Service 侧在 `super.<method>` 之前抛出 `IO_ASK_REQUIRES_APPROVAL`（`packages/runtime/team-services/src/fs.ts:337`、`packages/runtime/team-services/src/subprocess.ts:1032`），因为这条 guard 平面里没有审批消费者（`packages/runtime/team-services/src/types.ts:27-118` 的 `A5-DUAL-PLANE-01` 注记）；定位符求值同样以 `IO_ASK_REQUIRES_APPROVAL` 与 `IO_POLICY_UNSUPPORTED` 收尾（`packages/runtime/member-io-policy/src/provider-capabilities.ts:454-473`）。OS 侧连这个语义都不接受：带 `ask` 的轴被拒绝为 `PATH_LANE_UNSUPPORTED`（`packages/runtime/team-sandbox/src/profile.ts:88-89`）。

第二条后果是"表达不出来的就不假装表达"。`mode: 'all'` 拒绝为 `PATH_LANE_UNRESTRICTED`（`packages/runtime/team-sandbox/src/profile.ts:85-86`）；嵌套 deny 拒绝为 `PATH_NESTED_DENY_UNEXPRESSIBLE`（`packages/runtime/team-sandbox/src/profile.ts:95-103`）；没有命名子树可作为 lane 时拒绝为 `NO_NAMED_SUBTREE`（`packages/runtime/team-sandbox/src/profile.ts:38-44`）。三条都选择拒绝而不是"取近似"。

第三条后果是扩权必须走策略变更，而不是走调用参数。耐久授权工具 `team_grant_permission` 是这条路径的唯一治理变更权威（`packages/tools/src/tools.ts:1526` 起），其描述里把三条硬规则写死：收紧立即生效；扩权需要绑定 Blueprint 的 `permissionMutationEnvelope` 载体覆盖，否则带类型拒绝且零写入；在 schemaVersion-3 Blueprint 上，扩权还必须同时落在 Team 的 `teamHardEnvelope` 与 Leader 自己的载体之内，越界拒绝为 `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT`（同处；两面各自求值且永不合并的求值规则属本卷权限判定诸篇，此处不复述）。该描述还有一句"需要更高权威本身就是拒绝，永不成为待批请求——**没有任何审批案能拓宽 ceiling，即便提案被批准，仍要面对编译好的 lane**"（`packages/tools/src/tools.ts:1526` 起的工具描述文本）。收窄另有一个落点条件：若收紧后的结果仍高于 `permissionMutationEnvelope`，视为**收窄未完成**，必须继续收窄或改走扩权路径，不得就此生效（`06` C2.7，登记见 `dev/engineering/core-spec-control.md` 的 C9）。后半句是这一节最关键的设计后果：审批只在硬上界**内部**对这一次调用生效，不能把上界往上推（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md` 的 `A5-GENERIC-02`，见 `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:61`）。

第四条后果是网络面不靠参数放宽。`network: restricted` 在编译期即不受支持（`packages/runtime/member-io-policy/src/compile.ts:128-130`）；受管 realm 在 HOST 网络命名空间里跑受限子进程，产品路径对"被收窄的网络 lane"以 `NETWORK_UNCONFINED_REALM` 拒绝（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:47`）。设计正本对这一代的网络对象只承诺"预留为版本化策略扩展"，明确不在本轮实现 DNS/IP/域名/URL/端口目的地 ACL（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:37`）。`restricted` 的收口方式是**类型化例外**，不是静默降级：能力表只承诺 `allow` / `deny` 两态，`restricted` 必须显式判 `UNSUPPORTED` 并在已知限制里点名；netns 后端搁置期间该判定不变，且 shell 的 `network: deny` 不得被呈现为 OS 级隔离（`docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:36-40`、`:63-66`、`:195`）。

【实现空白】上一条意味着"网络目的地作为可执行约束"在两条路径上都没有实现：OS 侧只有 `network.access === 'deny'` 时产出 `networkProfile: 'deny'`（`packages/runtime/team-sandbox/src/profile.ts:128`），Service 侧把工具网络一律视为 `'unsupported'`（`packages/runtime/member-io-policy/src/compile.ts:190-192`、`:281`）。

第五条后果是审批系统只有一个。过渡计划明确 Alpha.4 的工具 allow/ask/deny、ApprovalCase、单次 Grant、Control/Authority Envelope、Guard 保留为调用准入与授权治理来源；单次批准不扩大 Member/Tool I/O 硬上界；合法硬上界变更须明确的策略变更与代际更新；不新建第二审批系统（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:22-27`）。执行面因此没有自己的授权库，也不存在"执行面的批准"这种第二权威。

第六条后果是失败关闭被写成一组可判定的条件，而不是一句原则。`A5-FALLBACK-01` 列举的情形是：Member、调用、策略代际、Trusted Binding 或所需 Provider 不可验证，OS 后端不可用，或单次扩权无法隔离；此时对**声称受限**的路径失败关闭，不得改用未受限上游 Provider、不得先执行后拒绝、不得把一次性权限遗留给下一调用、不得自动重放可能已产生副作用的操作（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:51`）。同一段还补了一句边界：非 Team 普通路径保留原生行为，但须独立装配而非受限路径 fallback（同处）。这一句把"执行面拒绝"与"整个产品拒绝"区分开：拒绝只作用于声称受限的那条路径。

第七条后果是能力不足时的处置被预先规定，不能静默退化。bwrap `--ro-bind / /` 加目录掩码不是默认拒绝的 read allowlist，VFS 0300/0200 不能阻止同 UID 文件 owner 的 `chmod`，严格独立读写执行的生产首选是 Landlock 文件规则；若目标环境无法兑现受管策略，不得静默退化到 VFS 或权限更宽的 bwrap，必须拒绝或标出明确支持子集（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:33`）。这与 7.3 的"未接线"是两件事：前者是没装，后者是装了但不承诺。

### 3.5 一次批准在执行面上的两个消费点（2026-12-11）

进程类调用的 `ask` 有两个消费点，二者都不改写 lane。第一个在 spawn 之前：受治 PTY 面持有一份取自同一 `toolBindings[]` 条目的编译后进程处置（`packages/runtime/team-services/src/terminal-pty.ts:203-206`），`deny` 在任何 receipt 被读之前就拒绝为 `PTY_PROCESS_DENIED`，`ask` 必须出示覆盖**这一次执行**的 approved-ask receipt，验证入口是 `authorizeProcessAskWithReceipt`（`packages/runtime/member-io-policy/src/approved-ask-receipt.ts:1041`），失败统一为 `PTY_PROCESS_RECEIPT_REFUSED` 并透出子码（`RECEIPT_NOT_IN_SCOPE`、`RECEIPT_MEMBER_MISMATCH`、`RECEIPT_REUSED`、`RECEIPT_CLOSED` 等），`allow` 即此前的行为。receipt **不返回策略**：OS profile 仍是 `narrowSandboxPolicy(base, lane)`，所以批准永远不能放松已编译的写根（`packages/runtime/team-services/src/terminal-pty.ts:498-531`）。

第二个在一次自成一体的任务终端上：`team_shell_task` 从不接收 lane，它把一个闭合的 `bash` payload 交给成员装配时 attach 的入口（`packages/runtime/team-services/src/install.ts:718`、`packages/runtime/team-services/src/shell-task-hub.ts:181`），入口用该成员**已编译**的 lane 为这一次调用现造控制作用域，登记处经 `resolveAskClassOnCompiledLane`（`packages/runtime/member-io-policy/src/approval-takeover.ts:436`）恰好消费一个耐久 allow，再在一个**全新的**受治 PTY 任务域里运行被批准的 payload，cwd 就是被批准的定位符（`packages/runtime/team-services/src/shell-task.ts:471`、`:517`）。全新域是关键：长跑的后台任务不与成员的常驻 shell 共享进程状态，因此不影响它随后的 PTY 调用；任务的 `list` / `read` / `kill` 只对调用者自己的实例可见，长任务因此既可见也可终止。终止不是"关掉会话"：任务 shell 是交互式 shell，交互式 shell 忽略 `SIGTERM`，直接关会话会让它在被杀的前台命令结束之后继续执行 `a; b` 列表的剩余部分——活的实测里 `sleep 600; printf … > sentinel` 就是在 `kill` 的那一刻写出哨兵的。因此 `kill` 先向会话前台进程组递 `SIGINT` 让 shell 放弃剩余列表，再关闭会话（`packages/runtime/team-services/src/shell-task.ts:386`），单元断言锁住这个顺序（`packages/runtime/test/shell-task.test.ts:414`）。判定四步与类型化拒绝的完整清单见 `25-single-call-permission.md` §8。

这两个消费点也解释了"没有权限变更时终端行为与在宿主里直接调用一致"：面是同一个面，策略代际在调用边界读（`revisionNow`），代际一旦变化，旧域的下一句输入就以 `PTY_POLICY_STALE` 拒绝并终止该域（`packages/runtime/team-services/src/terminal-pty.ts:635`）。因此在没有策略变更的区间内，同一个调用得到的 OS profile 逐字节相同；跨过一次变更，旧终端不被复用，而是被拒绝。被取代的版本：2026-11-05 的 `A5-DUAL-PLANE-01` 曾把"这个平面里没有审批消费者"写成执行面对 `ask` 的全部处置（`packages/runtime/team-services/src/types.ts:36-45`），今日该断言只对 guard 平面成立，进程类执行路径上另有上述两个消费者。

## 4 OS 侧与 Service 侧的能力差别（逐项）

逐项列出，每项指明由哪条路径治理。原则只有一条：能由 Provider 方法表达的，Service 侧有话语权；只能由内核/进程边界表达的，OS 侧有话语权；两者都不能表达的，如实标 `UNSUPPORTED` 或以披露方式记录，而不是用另一侧的声明代偿。

工具轴到 lane 的映射是这张清单的分类依据，宿主侧把它写成一张封闭表（`packages/runtime/src/plugin/vnext/admission.ts:77-92`）：

- 读类：`read`、`read_image`、`grep`、`glob` → `fs.read`。
- 写类：`write`、`edit`、`delete_file`、`move_file`、`patch_text` → `fs.write`。
- 网络取回：`web_fetch` → `net.fetch`。
- 进程类：`bash`、`pwsh`、`run_code` → `process.exec`。

这张表只决定"按哪条轴判"，不决定"由哪条路径强制"；后者是下面每一项要回答的问题。新工具在进这张表之前先选执行模式，依据是执行模式本身而不是工具名字或调用频率：可独立执行者首选 OS runner；没有可信服务约束可依赖的未知同进程 JS 必须做整工具隔离，做不到即 `UNSUPPORTED`；文件 / 网络数据面之外不产生 I/O 的宿主状态工具（Goal / Todo / Jobs / Present 一类）只受既有调用准入约束，不为它们新增专用业务管制，也不把业务工具限制提升成宿主内部规则（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:38`、`:63`，A5-GENERIC-03）。

**工作区文件读取。** 两条路径都治理。Service 侧在规范化宿主路径上判 lane（`packages/tools/src/native-fs-binding.ts:478-480`、`:486-493`），OS 侧用 Landlock 读位限制子进程能打开什么（`packages/runtime/team-sandbox/src/profile.ts:79-133`）。

**工作区文件写入。** 两条路径都治理。裁决是读写相互独立、双向都不自动赠送：写只能经过该 Member 与该工具的最终授权路径或子树，读不因写授权而赠送，写也不以读授权为前提（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:36`，D1 第 2 条）；编译期定律见 `packages/runtime/member-io-policy/src/compile.ts:1-24`，OS 侧对应独立的写位（`packages/runtime/team-sandbox/src/profile.ts:79-133`）。运行期另有一个拒绝码 `IO_WRITE_REQUIRES_READ`（`packages/runtime/team-services/src/types.ts:27-118`）：它要求先有读授权才放行写，方向与本裁决相反，因此它是**现状偏差**、不是设计口径也不构成证据；处置登记为 `BL-38` 的 owner-owned DEFERRED（见本节下文「Team 代数不加 `write⇒read` 耦合」一段），裁决前不得据此反推读写互相蕴含。

**运行时目录的读取（`/usr`、`/etc`、`/proc` 一类）。** 由 OS 侧治理，而且是**允许**方向。`packages/runtime/team-services/src/subprocess.ts` 用一个整节披露第二层的实测边界：允许 `/bin /usr /lib /lib64`、程序目录与 `runtime_base` 的 `/usr /etc /proc`，因此内核**确实会**在这个 allowance 内服务 `cat /etc/passwd`，只拒绝 lane 之外的路径（`packages/runtime/team-services/src/subprocess.ts:31-50`）。同一文件的运行时 allowance 与受管 `search-background` 行已交付的 allowance 同源（`SYSTEM_RX(...)`；见 `packages/runtime/team-services/src/subprocess.ts:124-127`）。这个 allowance 还解释了两层为何必须并存：一个**已声明**的 `/etc`、`/usr` 或 `/proc` 根会被第一层拒绝，尽管第二层本来会允许它（`packages/runtime/team-services/src/subprocess.ts:45-47`）；而 lane 内的 symlink 指向 `/etc/passwd`、或 lane 内既有 hardlink 指向外部 inode，则会被内核服务，因为 hardlink 的解析是 inode 基准的、而路径落在 lane 内（`packages/runtime/team-services/src/subprocess.ts:37-40`）。按 `06` C3.8「未明确授权的资源访问必须按照配置的默认行为处理，不得默认放行」，这条 allowance 只能解释为 OS 侧的**已声明允许位**：它不是默认放行，也不是设计口径下的授权；是否把它收敛进 lane 内判定待 owner 裁决，登记见 `dev/engineering/core-spec-control.md` 的 C6。

**目录元数据与枚举语义。** OS 侧 `UNSUPPORTED`，Service 侧可表达。探针实测把 `directory-metadata` 与 `alias` 归为不支持（`dev/agent-workflow/evidence/a5sf-p1-07/OS-RUNNER-EVIDENCE.md:7-20`），而 Service 侧的方法集里包含 `contains`、`streamText`、`readByteRange` 一类的受管方法（`packages/runtime/member-io-policy/src/provider-capabilities.ts:51-65`）。

**symlink 逃逸。** Service 侧治理：解析后的路径在 lane 外即以 `PATH_SYMLINK_ESCAPE` 拒绝（`packages/runtime/member-io-policy/src/provider-capabilities.ts:454-473`），这条判定建立在 `processPath` 之后而不是之前（`packages/tools/src/native-fs-binding.ts:486-493`）。另一条同源义务覆盖替换语义：原生 atomic-write 的 `rename` 必须保留——替换的是目录条目而非就地覆写，因此任何按「文件被原地修改」实现的检查都会读错这一面（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:36`）。

**hardlink 别名。** 两条路径都**不能**拒绝，且这是已披露事实而非缺陷。Provider 能力面明确写成路径基准而非 inode 基准、不做 `nlink` 检查，hardlink 别名"被披露，不被重新定义为拒绝——见 ADR D5"（`packages/runtime/member-io-policy/src/provider-capabilities.ts:21-29`）。ADR 侧对应 D5 的口径是把 `nlink===1` 的检查从 Member 工作区退役，改为路径基准（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:73-79`，D5 全节）。这条放行的边界与它同时给出的义务必须一起读：放行只覆盖 Member 工作区文件 I/O，不取消 Team 权威指针、审批账本、provenance 与 Evidence 的完整性保护；测试必须保留、记录并披露跨路径硬链接别名的实际影响，不得据此判红，也不得删除泄露证据（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:77-79`）。同一条 D5 钉死两件容易被写成更强承诺的事：`writeText` 的原生原子替换可能更换目录条目 inode，因此不得要求任意写操作一定作用于硬链接的另一个名字；文件名与 metadata 侧信道属于必须据实披露的已知面，不得为「看起来更安全」扩大承诺或新增隐式拒绝（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:73-79`）。

**`chmod` 之类的模式位变更。** 两条路径都不治理。Landlock 不约束 `chmod`（`packages/runtime/team-sandbox/src/profile.ts:8-26`），证据文件把这一点单列为缺口（`dev/agent-workflow/evidence/a5sf-p1-07/OS-RUNNER-EVIDENCE.md:53-58`）。

**进程创建与 argv。** 只由 OS 侧治理。`admission.ts` 的模块文档把"进程执行不是一个 I/O 轴"写成裁定（owner ruling 20261122-1536 §1），并明确没有 `io.process` lane（`packages/runtime/src/plugin/vnext/admission.ts:1-52`）；`bash`/`pwsh`/`run_code` 在工具轴表里映射到 `process.exec`（`packages/runtime/src/plugin/vnext/admission.ts:77-92`），进程类授权的拒绝走 `ADMISSION_EXECUTION_UNAUTHORIZED`（`packages/runtime/src/plugin/vnext/admission.ts:499-530`）。真正的 argv/程序约束由 OS 侧的四步计划与 profile 完成（`packages/runtime/team-sandbox/src/runner.ts:64-99`）。

**子进程内的网络。** 两条路径都**不承诺**拒绝。已交付 realm 的受限子进程跑在 HOST 网络命名空间（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:47`）；产品路径对收窄网络 lane 以 `NETWORK_UNCONFINED_REALM` 拒绝（`packages/runtime/team-services/src/types.ts:27-118`）；OS 侧只有 `deny` 才产出网络 profile（`packages/runtime/team-sandbox/src/profile.ts:128`）。设计正本对此的表述是"本地进程沙箱对远端副作用没有任何力量"，远端必须由真正的 Provider 检查（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:184`）。网络面另有三条必须写进设计口径的边界：禁网是 Member 工具的**数据面**，不得连带关掉主 Host 的模型网络；Unix socket、host bridge、预打开 FD 与 remote-MCP 的执行边界必须真实披露，不能靠「进程里没看到 socket」反推；已承诺类别的 OS 禁网必须包含 TCP/UDP/DNS/IPv4/IPv6 的负控，后端给不出就 `UNSUPPORTED`，不得用更弱的后端冒充（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:35`）。

**远端 HTTP / MCP 等 Web 面。** 只由真正的 Provider 治理。Service 侧只保留拒绝码 `WEB_DESTINATION_FORBIDDEN`、`WEB_REQUEST_MALFORMED`、`WEB_PROVIDER_UNAVAILABLE` 与 `NETWORK_PROOF_FACE_MISMATCH`（`packages/runtime/team-services/src/types.ts:27-118`），即它对"证明面"负责而不是对远端实际行为负责。受管 realm 的 web 绑定名是 `dsh.web/egress`（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:88`）。

**`ask` 与审批。** 只由 Service 侧治理，且治理方式是把 ask 变成拒绝（`packages/runtime/team-services/src/fs.ts:36`、`packages/runtime/team-services/src/guard-observability.ts:69` 的 ask 事实定律）。OS 侧没有这个概念（`packages/runtime/team-sandbox/src/profile.ts:88-89`）。

**持久 shell / 后台任务 / 超时。** 持久 shell 已交付：产品组合置 `nativeBashPty: true` 后终端以 `{ mode: 'pty' }` 注册（见 3.3 与 `docs/design/04-decision-register.md:211`）；后台任务与 `timeoutMs` 仍不在终端面注册，模型可见参数只有 `command` / `description` / `workdir` 三个（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:52-54`），实测臂逐项断言 `no-timeoutMs`、`no-run_in_background` 缺席（`tests/world-factory/drivers/a5sf-live-member/run-boot.mjs:650-668`）。

**scratch / 临时区归属。** 未接线。受管 realm 自述不把 scratch 归到 Team 作用域，标注 `NOT_WIRED`（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:58-59`）。

**检查粒度。** 不由某一侧独占：Service 侧按调用、OS 侧按 spawn 并重用同一上界（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:34`）。

**删除 / 移动 / 补丁类写操作。** 按写轴治理。工具轴表把 `delete_file`、`move_file`、`patch_text` 与 `write`、`edit` 一起归到 `fs.write`（`packages/runtime/src/plugin/vnext/admission.ts:77-92`），Service 侧因此复用同一套写准入与 `IO_WRITE_REQUIRES_READ` 语义（`packages/runtime/team-services/src/types.ts:27-118`），OS 侧对应写位（`packages/runtime/team-sandbox/src/profile.ts:79-133`）。

**只读系统面与可写面的区分。** 只由 OS 侧治理，而且是分权限位而不是分目录：allowance 以读位进入，写根单独给出（`packages/runtime/team-services/src/subprocess.ts:31-50`、`packages/runtime/team-sandbox/src/profile.ts:79-133`）。Service 侧不表达"系统目录只读"，因为那属于后端能力而非成员上界。

**终端 / PTY 面。** 由 OS 侧治理，且持久性由产品组装决定而不是由模块默认值决定：受管 realm 的终端面登记程序为 `/bin/bash`、`shellClass` 为 `['bash']`（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:96-101`），模型可见的终端接 `command` / `description` / `workdir` 三个参数（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:52-54`），而进程形态是持久 PTY（`docs/design/04-decision-register.md:211`）。lane 是工具级的：面编译 OS profile 用的是进程类 `ToolBinding` 已编译的 effective lane（`packages/runtime/team-services/src/install.ts:654-668`），不是裸 ceiling，且只有写轴可被表达（`packages/runtime/team-services/src/terminal-pty.ts:274-311`，见 3.3）。被取代：模块单独使用时的「按命令受限、无持久 shell」（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:52`、`:214`），见 3.3；以及 2026-11-05 至 2026-12-10 间的「shell lane 就是 ceiling」——那段时期 `PtyCeilingLane` 的 JSDoc 明写"shell 不是 `ToolBinding`，没有 `ToolRestriction` 项可求交"（`packages/runtime/team-services/src/terminal-pty.ts:146-149`，原件已按本轮事实改写）。

**PTC / `run_code` 一类代码执行。** 由 OS 侧治理，但当前装配不对它作承诺。`run_code` 在准入里走独立分支、并在 `process.exec` 分支之前直接返回它自己的拒绝码（`packages/runtime/src/plugin/vnext/admission.ts:496-497`，码值 = `ADMISSION_PTC_UNAVAILABLE`，见 `packages/runtime/src/plugin/vnext/host-surface-refusal.mjs:111-112`），因此 `bash`/`pwsh` 的进程类授权检查（`packages/runtime/src/plugin/vnext/admission.ts:499-530`，`ADMISSION_EXECUTION_UNAUTHORIZED`）不适用于它；产品裁定把它标为不受支持，理由是 worker 的 OS profile 取的是 HOST 会话的 `{mode, workspaceRoot}`，`danger-full-access` 会跳过收容（`packages/runtime/src/plugin/vnext/admission.ts:1-52`）。

**图像与二进制范围读取。** 当前为延迟项。逐工具状态表把 `read_image` 标为 `BOUNDED-DEFER`（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:30-38`），而 Service 侧的方法集里已有 `readByteRange` 一类的受管方法（`packages/runtime/member-io-policy/src/provider-capabilities.ts:51-65`）。两者不在同一状态上：一个是未验收，一个是已可表达。

**`grep` 归到哪一侧。** 这是本文原先并列记录的四组之一；两侧陈述分属不同层次、不互相否证，答案按层给出。工具采纳矩阵给 `grep` 的形态是 `service-mediated:subprocess` 加 `os-confined:leaf`（`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:11-31`）；而调用准入的模块文档坚持"`grep` 不是进程工具"，按 `fs.read` 判（`packages/runtime/src/plugin/vnext/admission.ts:1-52`），工具轴表也把它列为 `fs.read`（`packages/runtime/src/plugin/vnext/admission.ts:77-92`）。两者不互相否证——一个说的是执行形态，一个说的是准入轴——因此「`grep` 由哪条路径治理」分两层回答：读授权与 lane 判定走 Service 侧的 `fs.read`，程序的受限执行走 OS 侧的 leaf；两层同时生效，不存在需要择一的当期裁量。

新执行路径保留宿主原生的结构化 `FsError` 码（`FS_PERMISSION_DENIED` / `FS_NOT_OBSERVED` / `FS_STALE_VERSION` / `FS_SANDBOX_DENIED` 等）。
这些码不改名进 legacy `IO_*` 词汇；保留原名不等于 `SemanticDifferencesResolved`，语义差异仍各自登记。
（`04` §2 `T4 #7` 行出处：2026-11-20 的 FS 错误协议 memo `:36-42`）

`web_fetch` 已交付；`web_search` 只在存在后端时交付。
默认安装下 `web_search` 是 typed `WEB_PROVIDER_UNAVAILABLE` 且零请求出进程，文档不得宣告「公开检索已可用」。
（`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:1176`）

原生 `write` 要求先 `read`，那是原生工具自身的契约，保持不变。
Team 代数不加 `write⇒read` 耦合；只写不读、读被拒权限下的行为登记为 `BL-38` 的 owner-owned DEFERRED。
（`dev/agent-workflow/SESSION_ROUTER_LOG.md:7415`、`:7417`）

调用方省略 `path` 时由 seam 补默认工作区：ripgrep 且无 `--` 时分隔参数追加 `-- <resolved cwd>`，并在 allow fact 上披露。
这仍在 Provider 方法能表达的范围内，不 patch upstream。
冻结 golden SR-G2 保留 PRE-FIX 的 0-match，新路径 1-match 登记为唯一已声明差异 `SD-SEARCH-1-grep-path-default`。
（`PR #888 comment 1:5`、`comment 1:23`）

`read_image` 的可用性由模型路由决定：路由声明 `image` 能力才可用；默认 `deepseek-v4-flash` 是 text-only，故该路由上不可用。
拒绝发生在任何 provider 调用之前，因此不计为 provider 侧失败。
（`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:1235`）

## 5 assurance 轴：设计要求与现行闭合表的差距

### 5.1 设计要求一侧

CAND 决定 D-05 的标题就是"三正交轴取代 `execution.kind` 互斥枚举"，正文要求该代 schema 用三个独立字段表达执行事实：`implementationOrigin`（`dsh-native | team-trusted-extension | standalone-runner | remote-provider`）、`executionBoundary`（`trusted-host | confined-subprocess | delegated-remote`）、`assurance`（逐能力记录机制/作用 Realm/可信根/证据，取值 `enforced | author-trusted | partial | unsupported | untested`）（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:52-54`）。同一决定明写旧 `native/custom/shadow-run` 不作为该代的互斥安全等级字段出现（同处）。

CAND 决定 D-08 进一步规定：未知枚举值是**带类型拒绝** `SCHEMA_UNKNOWN_ENUM`，不得强转为 deny（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:77-86`）。CAND 决定 D-10 规定 assurance 与诊断**只作诊断，永不参与授权求值**（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:93`）。

设计侧的历史脉络支持这三轴：V1 的互斥"安全等级"被降级为历史路线，§14.3 给出三条正交轴 `implementationOrigin` / `executionBoundary` / `assurance`，并附一句关键限定——`implementationOrigin` **不隐含隔离**（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:217`）；`native/custom/shadow-run` 必须被拆成这三轴的理由也单列成一条演进条目（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:221`）。与 D-10 相呼应的是设计正本那句"可选 assurance 声明不得削弱强制"（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:184`）。

三轴各自回答一个不同的问题，可以逐条对照：

- `implementationOrigin` 回答"这段执行代码是谁写的"：DSH 原生、Team/受信扩展、standalone runner 到 remote provider，并明确**不隐含隔离**（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:217`）。
- `executionBoundary` 回答"效果发生在哪里"：受信 Host、受限进程、委派远端（同处）。
- `assurance` 回答"凭什么相信它"：逐能力记录机制、作用 Realm、可信根与证据（同处；取值见 `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:54`）。

### 5.2 现行闭合表一侧

现行 v4 的执行块只有**两个**字段：`BLUEPRINT_V4_EXECUTION_FIELDS = ['implementationOrigin','executionBoundary']`（`packages/domain/blueprint/src/blueprint-v4.ts:123`），取值词表见 `packages/domain/blueprint/src/blueprint-v4.ts:124-125`。同一文件的校验器只校验这两个字段（`packages/domain/blueprint/src/blueprint-v4.ts:361-382`），其余任何键走 `unknown-field` 拒绝，措辞是"field '`${key}`' is outside the closed execution block"（`packages/domain/blueprint/src/blueprint-v4.ts:384-387`）——也就是说，今天在 YAML 里写 `assurance` 会被 schema 判为未知字段。

同一文件里还存在一段**文本与闭合表不一致**的内容：某处的提示语称该块"必须是一个声明三轴 axis 的记录"（`packages/domain/blueprint/src/blueprint-v4.ts:349`），详细说明文本更是直接写出"three axes (implementationOrigin / executionBoundary / assurance)"（`packages/domain/blueprint/src/blueprint-v4.ts:354`），而实际字段表与校验器只有两轴（`packages/domain/blueprint/src/blueprint-v4.ts:123`、`:361-382`、`:384-387`）。这是同一文件内的文本—代码不一致，其定性归蓝图语言卷：设计要求存在、代码闭合表不接受，标记为 `【实现空白】`（`docs/design/21-blueprint-language.md:401`）。

现行 `execution` 块的闭合形态与 21-blueprint-language.md 的字段表同源，写法与代数演进那里已给出，此处只留与本节并置有关的两点：

- 闭合面：字段表只有两个名字、各自封闭词表、校验器只读这两个字段、其余键走 `unknown-field` 拒绝（`packages/domain/blueprint/src/blueprint-v4.ts:123`、`:124-125`、`:361-382`、`:384-387`）。
- 文本面：文件内另有两处文本声称该块是三轴（`packages/domain/blueprint/src/blueprint-v4.ts:349`、`:354`）。

### 5.3 并置与指引

设计要求（三轴，含逐能力 assurance 与五个取值）与现行闭合表（两轴，`assurance` 为 unknown-field）是两个不同层面的现状，不是两种可选口径：设计要求是设计侧已给出的形状，现行闭合表是代码侧当前的接受集，差距本身已由蓝图语言卷判为 `【实现空白】`（`docs/design/21-blueprint-language.md:401`）。因此在字段面只有一条当期事实可写——作者今天写 `assurance` 会得到 `unknown-field`；设计要求不会因此消失，也不会被当作已可用的字段。相关的写法约定与字段表归属见 21-blueprint-language.md；本卷 40 已把"`assurance` 第三轴（CAND D-05/D-08 vs `blueprint-v4.ts:123`）"登记为已知差异之一。

需要在执行面语境里说清的只有一点：无论 assurance 最终是否获得作者面字段，它都不得反过来削弱强制。实践中的 assurance 标签集合是 `TESTED_NO_BYPASS_OBSERVED` / `TRUSTED_ONLY` / `NOT_TESTED` / `UNSUPPORTED`，且 `ENV_BLOCK` 不是 PASS（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:65`）；证据边界被定义为"在注明 Host SHA、操作系统/后端、工具来源、成员策略、正反测试的实验范围内，未观察到越界案例"，不代表普遍证明（同处）。工具采纳矩阵把 assurance label 作为验收表的固定列之一（`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:46`）。

设计要求一侧还有一条与执行面直接相关的承载规则：新操作类型（fs read/write/metadata、network destination、Domain reference）通过**扩展 Alpha.4 两份 authority envelope 的 Scope 语法**获得表达能力，不引入第三 envelope、不引入 super-envelope、不改 Role Ladder、不改已绑定 Blueprint 的生命周期（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:60` 的 D-06 段）。这条把"I/O 事实的表达"与"权力的层级"分开：执行面需要描述更多资源形状，但不需要更多审批层级。

实践中的标签集合与 CAND 的枚举并不完全同形：现行证据用 `TESTED_NO_BYPASS_OBSERVED` / `TRUSTED_ONLY` / `NOT_TESTED` / `UNSUPPORTED`（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:65`），CAND 的 `assurance` 取值是 `enforced | author-trusted | partial | unsupported | untested`（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:54`）。两套词表都表达证据强度、词项并不一一对应；当期被引用的是前者——验收表以现行证据标签为取值（`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:46`），后者是尚未被 schema 容纳的候选词表（同 §5.2 的 `【实现空白】`），本文不做映射。

【设计空白】`assurance` 是否成为作者面契约字段，目前只存在于 CAND 决定（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:52-54`），尚无已接受设计文本把它定稿；同时，v4 提示语声称三轴（`packages/domain/blueprint/src/blueprint-v4.ts:354`）与实际关闭表（`:123`）之间的差异没有一份设计文本给出裁决。本文不填补这两处。

## 6 执行面与权限判定的先后

### 6.1 上游顺序

权限判定先于执行面。工作流是七步：归一化 → 能力/环境前置检查 → 权限解析 → 审批链 → 新鲜权威复核 → 末段能力/环境复核 → 执行（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:600-616`，§22）。同段给出两条非对称规则：前置检查失败**不产生审批案**；耐久权限变更跳过那道前置检查（同处，另见 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:537-556` 关于耐久变更审批的说明：`allow` 是耐久治理决定，本身不是变更权威）。

因此执行面的位置是"末段"：在新鲜权威复核与末段能力/环境复核之后，它才拿到那次调用。它不能提前，也不能替上游做决定。

七步里有两步是"再检查一次"：新鲜权威复核与末段能力/环境复核（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:600-616`）。这两步的存在说明上游并不假设中间没有变化，因此执行面拿到的"可"是一个刚刚成立的可，而不是一次早先的批准。耐久权限变更的例外也要读准：跳过的是那道能力/环境前置检查，不是权限解析本身（同处，另见 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:537-556`）。

七步可以逐条写成一张流水，每步的失败都有各自的去处：

- 归一化：把调用形状收敛到可判定的输入（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:600-616`）。
- 能力/环境前置检查：不满足即失败，且**不产生审批案**（同处）。
- 权限解析：得到本次调用的授权结论（同处）。
- 审批链：需要人裁决时进入；`allow` 是耐久治理决定，本身不是变更权威（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:537-556`）。
- 新鲜权威复核：确认授权在等待期间没有失效（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:600-616`）。
- 末段能力/环境复核：在执行之前再确认一次（同处）。
- 执行：交给执行面（同处），此后只剩"拒绝或放行"，没有新的授权事实产生。

### 6.2 执行面只能拒绝，不能放行

方向是单向的。上游说"可"，执行面才轮到说"不可"；执行面说"可"不构成任何授权，因为它不产生权限事实——受控类只做"准入后调 `super`"（`packages/tools/src/native-fs-binding.ts:486-493`），OS 侧只做"编译 profile 后 probe 后比对 enforced 档位"（`packages/runtime/team-sandbox/src/runner.ts:64-99`）。调用被批准但具体 I/O 因 ceiling 被拒绝，是设计允许且要求可解释的结果（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:149`）。

### 6.3 执行面失败不回落到权限判定

这是本文必须给出精确答案的一条。"回落"在此处有三种可能的读法，三种都被设计否掉。

其一，不回落到更宽的 Provider。runner 绝不回落到裸 `spawn`，且 `danger-full-access` 的提前返回被夹紧（`packages/runtime/team-sandbox/src/runner.ts:8-11`）；profile 编译失败在 realm 上被记住，不会被下一次调用"重试成可执行"（`packages/runtime/team-services/src/subprocess.ts:1473`）。这条对应 ADR 的 `A5-FALLBACK-01` 不变式：失败关闭，不使用无约束的上游 Provider，不先执行后拒绝，不重放，不把一次性权限留给下一次调用（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md` 的 D2 节）。

其二，不回落到"再问一次权限面"。执行面拒绝之后不会重新进入权限解析去要一个更宽的答案；准入侧对无绑定的情形直接以 `ADMISSION_NO_BINDING` 拒绝（`packages/runtime/src/plugin/vnext/admission.ts:436-448`），而不是去上游补齐。重放拒绝是终局：已经终局的拒绝不再向 lane 征询第二次意见（`packages/runtime/src/plugin/vnext/admission-port.mjs:1302-1305`）。

其三，不回落到"待批"。执行面失败不会生成一个待批请求——没有任何审批案能拓宽 ceiling，扩权必须走策略变更（`packages/tools/src/tools.ts:1526` 起）。这与 6.1 的第二条非对称规则同源：前置检查失败不产生审批案（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:600-616`）。

### 6.4 唯一会被"再问一次"的相邻环节

需要区分"执行面失败"与"审批后的新鲜复核"。后者是权限面内部的一个**真实的第二次提问**：`resolveCompiledAnswer` 让审批后复核成为一个真正的问题而不是形式（`packages/runtime/src/plugin/vnext/member-execution.mjs:57-64`），复核点是授权被花掉的那一刻（`packages/runtime/src/plugin/vnext/admission-port.mjs:1044-1065`），并且 lane 会把"这个 lane 曾经被问过"记下来，以便复核时向同一 lane 问同一个问题（`packages/runtime/src/plugin/vnext/admission-port.mjs:703`）。这属于权限判定链，不属于执行面回退。

### 6.5 执行面失败的落点

拒绝以带类型的码返回调用方，并进入结算记录；结算层是 `packages/runtime/settlement/execution-settlement.ts`（`docs/plans/memo/ute2-settlement-20261120/README.md:7`），崩溃安全的口径是信封/改名/fsync 三段（`docs/plans/memo/ute2-settlement-20261120/README.md:118-140`）。成员执行单元自身明确不拥有"工具体、策略编译、审批决定"三项（`packages/runtime/src/plugin/vnext/member-execution.mjs:1-26`），因此它也不可能在这里替执行面做一次策略级的挽回。

把四处落点合起来看，执行面失败的可观察形态是三个字段：拒绝码（哪一类拒绝）、咨询事实（哪个 Provider 被问过、问了什么）、结算记录（这次调用以什么状态结束）。ADR 要求的"可解释的同源决策链"就落在这三者的可对齐上（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:149`）。缺少任何一项，"被拒绝"都会退化成一句无法追责的结论。

还有一处看似相邻、实则不同的"再问一次"要注意区分：执行面自身没有重试语义。runner 的四步计划是一次性的判定序列（`packages/runtime/team-sandbox/src/runner.ts:64-99`），没有"失败后换个后端再试"的分支；受控 Provider 的方法也是"判一次、放行或抛"（`packages/runtime/team-services/src/fs.ts:36`）。唯一带"第二次提问"性质的环节在权限面，见 6.4。

## 7 证据状态

按强度分三档写，用词遵循本卷合同的证据强度词。

### 7.1 有实测证据的项

OS 侧机制有实测。P1-07 的探针表逐维度给出结果：`content-read` 与 `write` 为 enforced，`directory-metadata`、`alias`、`network-destination` 为 unsupported，`inherit-cancel` 为 author-trusted（`dev/agent-workflow/evidence/a5sf-p1-07/OS-RUNNER-EVIDENCE.md:7-20`）；同文件的定律表把真实 OS 腿单列（`:24-40`），复核跟进记录了两件事：嵌套 deny 的 BLOCKER 已修，真实 OS 测试在不强制的内核上是 SKIP 而不是 pass（`:45-52`）。

环境事实是实测的：WSL2 内核 `6.18.33.2-microsoft-standard-WSL2`、Landlock ABI v7、PoC 的 `EBADF` 未复现（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:40-42`，2026-11-06 观测）。这里的当期结论按最晚决策取「本内核可用、他内核重测」：ADR 记录的 `landlock_add_rule` 返回 `EBADF` 并标记 `ENV_BLOCK` 是**被测环境专属事实**，在本内核已被推翻（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:139` 为被取代的一方）；反过来，「任何其它内核同样可用」也不成立，P1 的 OS 证据只覆盖本机这一内核，换内核必须重跑能力探测而不是继承本条（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:41-42`）。

工具级实测以臂计数呈现：IOAXIS 19/19 加 12/12，WRITEONLY 15/15 加 13/13；B2R2 在矩阵里不记臂计数，它验证的是真实 session-mode 钳制与失效旧 PTY 风险。矩阵同时明写"不能据此标记完整权限 READY"（`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:33-35`）。第二层边界的正反两半由 BL-16 的 grep 证据固定（`dev/agent-workflow/evidence/a5sf-bl16-grep/README.md`），与 `packages/runtime/team-services/src/subprocess.ts:31-50` 的自述一致。

受管 realm 的调用面事实也是实测的：`bash-present`、`params-command-description-workdir`、`no-timeoutMs`、`no-run_in_background`、`no-sandbox_permissions`、`confined-description` 六个臂（`tests/world-factory/drivers/a5sf-live-member/run-boot.mjs:650-668`），以及 `shellRead` lane 上 `IO_READ_DENIED` 且零秘密字节（`:668-680`）。

把实测项按证据文件归拢，可以看清每条结论的出处：

- 机制探针（逐维度档位）：`dev/agent-workflow/evidence/a5sf-p1-07/OS-RUNNER-EVIDENCE.md:7-20`。
- 定律与真实 OS 腿：同文件 `:24-40`。
- 复核跟进（嵌套 deny 的 BLOCKER、SKIP 而非 pass）：同文件 `:45-52`。
- 第二层边界的正反两半：`dev/agent-workflow/evidence/a5sf-bl16-grep/README.md`。
- 调用面六臂与事实：`tests/world-factory/drivers/a5sf-live-member/run-boot.mjs:650-680`。
- 工具级臂计数：`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:33-35`。

### 7.2 只有静态阅读的项

编译链的多数结论属此类。`member-io-policy` 的模块文档自述"这里没有任何东西被接进活的 Host"，在 P1-05/P1-06 把它装到 Team preset 之后之前，这条 lane 是"可证但惰性"的（`packages/runtime/member-io-policy/src/index.ts:5-8`）。因此 `compileMemberPolicy` / `compileEffectiveIo` / `projectToolIoRestriction` 的行为（`packages/runtime/member-io-policy/src/compile.ts:87-161`、`:176-245`、`:246-286`）是读出来的，不是测出来的。`memberIoCeilings` 的校验、闭合表与缺省语义（`packages/domain/blueprint/src/blueprint-v4.ts:63-86`、`:89`、`:479-530`）同样只有静态阅读支撑。

profile 表达力三条拒绝（`packages/runtime/team-sandbox/src/profile.ts:85-89`、`:95-103`）属静态阅读：它们描述的是"编译器会拒绝什么"，运行期是否被触发取决于输入，本文未给出触发计数。

`blueprint-v4.ts` 侧的 I/O 结论全部是静态的：本文能引用的只是"这个字段被校验、被闭合、被拒绝"（`packages/domain/blueprint/src/blueprint-v4.ts:361-419`），而不是"这份 I/O 被执行过"。文件本身也只承诺"复用而非第二套语言、可选、只在存在时进哈希"（`packages/domain/blueprint/src/blueprint-v4.ts:63-86`）。

过渡计划对 v4 的当期状态有一句可直接引用的话：v4 已启用文档解析，但 I/O effect 未执行；`toolBindings.owner` 为工具来源而非 Member 身份，不能借旧字段改语义（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:35`）。这句话是 5.2 节"闭合表只有两轴"的旁证，也解释了本文为什么反复区分"字段存在"与"行为存在"：语法层的完备不构成执行面的证据。

同理，第 4 节的能力差别清单里，凡涉及 Service 侧"能表达"的条目，证据都只到方法集与拒绝码的层面（`packages/runtime/member-io-policy/src/provider-capabilities.ts:51-65`、`packages/runtime/team-services/src/types.ts:27-118`），没有逐工具的运行时计数。

### 7.3 未接线与缺口

逐工具状态表把边界写得很直白：`read` / `write` 已上活路径但状态为 `NEEDS_REVALIDATION`，`edit` / `grep` / `glob` 为 `ENFORCE-PARTIAL`，`read_image` 为 `BOUNDED-DEFER`，其余 `NOT_WIRED`（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:37`）。G1 的 5/6/8 三条判定为 CONDITIONAL（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:54-57`），G1–G5 的映射见 `:46-52`，就绪队列见 `:61-65`。阶段层面的结论因此只能是"P1 机制有证据、逐工具验收 G2–G5 未开始"，而不是阶段已闭合；六条不可协商不变式见 `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:14-26`。

网络面没有闭合：受管 realm 明写不声称 BL-42 的证明（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:47`），scratch 归属 `NOT_WIRED`（`:58-59`），PTY 端口仍是双份（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:30-38`）。

【实现空白】逐工具验收 G2–G5 尚未开始（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:46-52`），因此本文第 4 节的能力差别清单是**设计—实现对照**，不是逐工具验收结论；除 7.1 列出的实测项外，其余条目都只有静态阅读或披露文本支撑。

### 7.4 四组源对源不一致的结案与归属

原先并列记录的四组，现在各有确定归属，没有一组留作「两种口径」。

- **持久 PTY 与 `NO PERSISTENT SHELL`**：已结案，当期产品行为 = 持久受治理 PTY（2026-12-08 owner 裁决，`docs/design/04-decision-register.md:211`）；`NO PERSISTENT SHELL` 与 `nativeBashPty = false` 是模块单独使用时的默认形态，进入被取代记录（见 3.3）。
- **`grep` 的执行形态**：不是矛盾，按层回答 —— 读授权走 Service 侧 `fs.read`（`packages/runtime/src/plugin/vnext/admission.ts:1-52`、`:77-92`），受限执行走 OS 侧 leaf（`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:11-31`），见第 4 节。
- **Landlock `ENV_BLOCK` 与未复现**：已结案 —— 本内核可用（ABI v7），`ENV_BLOCK` 只对被测环境成立；他内核必须重测，不得继承结论（见 7.1）。
- **`assurance` 三轴文案与两键闭合表**：属设计侧要求存在、代码侧不接受，正本归蓝图语言卷的 `【实现空白】` 判定（`docs/design/21-blueprint-language.md:353`、`:399`），不在本篇重复裁定。

## 证据边界

本文的代码与 `docs/` 历史文档锚点均在 2026-12-09 当前树上亲自读过并核对行号，`docs/design/` 内的互引按本卷当前树复核，引用时未使用仓库根目录的过期检出。

**完整通读的来源**：`docs/design/CANON.md`；`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md`、`ADR.md`、`TRANSITION-PLAN.md`、`TOOL-ADOPTION-MATRIX.md`；`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`；`docs/TEST_METHODS.md` §2/§5；CAND 文件的 D-05/D-06/D-08/D-10 段。

**定向阅读的来源**（只读覆盖本文用到的段落，未通读全文）：`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md`（结构定位）；`packages/runtime/member-io-policy/src/{compile,index,provider-capabilities}.ts`；`packages/runtime/team-sandbox/src/{profile,runner}.ts`；`packages/runtime/team-services/src/{types,install,fs,subprocess,product-assembly,guard-observability}.ts`；`packages/runtime/src/plugin/vnext/{admission,admission-port,centre-install,realm-lane,member-execution}.mjs` 与 `.ts`；`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs`；`packages/runtime/src/plugin/host.ts`（仅 2470–2481 段）；`packages/tools/src/native-fs-binding.ts` 与 `packages/tools/src/tools.ts`（grant/revoke 描述段）；`packages/domain/blueprint/src/blueprint-v4.ts` 全文；宿主 `@deepseek-ai/dsh-sandbox@0.2.0-rc.2` 的 `lib/types/index.d.ts`、`lib/index.js` 与 `lib/types/escalation.d.ts`（仅三态、升级表、升级目标与配对上）；`dev/agent-workflow/evidence/a5sf-p1-07/OS-RUNNER-EVIDENCE.md`；`dev/agent-workflow/evidence/a5sf-bl16-grep/README.md`；`tests/world-factory/drivers/a5sf-live-member/run-boot.mjs`（裁定臂与事实段）；`docs/plans/memo/alpha5-tool-io-governance/architecture.md`（§14.1–§14.4：Enforcement 段、三轴表、历史路线段）；`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md`（§19–§20、§22）；`docs/plans/memo/ute2-settlement-20261120/README.md`（结论段与 §5 崩溃安全）。

**2026-12-11 追加的定向阅读**：为 3.3 的 shell lane 与 3.5 的两个消费点，本轮回读了 `packages/runtime/team-services/src/install.ts:620-760`、`packages/runtime/team-services/src/product-assembly.ts:1405-1440`、`packages/runtime/team-services/src/terminal-pty.ts:140-320` 与 `:495-640`、`packages/runtime/team-services/src/shell-task.ts:380-520`、`packages/runtime/team-services/src/shell-task-hub.ts:175-190`、`packages/runtime/member-io-policy/src/approval-takeover.ts:430-440`、`packages/runtime/member-io-policy/src/approved-ask-receipt.ts:1041-1075`、`packages/tools/src/tools.ts:1729-1898`。3.5 的两条路径有单元与装配测试（`packages/runtime/test/pty-per-tool-lane.test.ts`、`packages/runtime/test/shell-task.test.ts` 一类）。第二个消费点另有一次**活的端到端**：`tests/world-factory/drivers/a5sf-shell-task-live/run-boot.mjs` 在启动的 Host 上让真实 Member 走完「未授权必拒 → 一次性允许 → 重放必拒 → 后台长任务 → 常驻 bash → list/read/kill」，两次启动 6/6 case 一致通过（`dev/agent-workflow/evidence/a5sf-shell-task-live/README.md`）；该证据的模型是脚本化的、记录类为 `DEV-LIVE`，只覆盖 `tool: bash` 与一条后台命令形状。第一个消费点（spawn 前 receipt）仍只有单元与装配测试，没有活证据。凡涉及"今天能不能跑通"的结论不来自本节。

**未覆盖的部分**：本文不给逐工具验收结论（G2–G5 未开始，见 7.3）；不展开 Alpha.4 审批链与耐久治理的内部实现（属本卷权限判定诸篇）；不评估 bwrap 与 Landlock 的选型优劣（属 `docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:33` 的既有裁决范围）；不引 upstream 私有实现细节。凡本文未给出的数字，均因未在某处亲自读到，不做推算。

**本文刻意省略**：不重复 21-blueprint-language.md 的字段表与代数演进；不重复 40-implementation-status.md 的逐条状态表；不复述 ADR 的 D1–D8 全部条目，只取与执行面直接相关的 `A5-BOUNDARY-01`、`A5-FALLBACK-01`、`A5-GENERIC-02`、`A5-GENERIC-04` 与 D5、D7 的口径。

**关于数字**：本文没有引入任何未在某处读到的计数。文中出现的 12 条合并门、11 条产品门、16 个 Team 工具等基线数字若被引用，均来自本卷合同的既定基线；本文正文实际只用到不需要计数的定性事实（拒绝码集合、模式词表、臂名称），因此不构成对基线的再陈述。

**关于状态措辞**：本文不含对未完成项的完成性断言。凡涉及状态的句子，均直接引用当期计划或证据文件的原文判断（`BLOCKED`、`NOT_WIRED`、`CONDITIONAL`、`NEEDS_REVALIDATION`、`ENFORCE-PARTIAL`、`BOUNDED-DEFER`、`UNSUPPORTED`），并在第 7 节标注其证据强度。第 7.4 节列出的四组源对源不一致中，三组已按最晚决策结案、一组归蓝图语言卷，本文不给「两说并存」的引述，也不把其中任一侧当作修正另一侧的依据。

**关于一处未能解析的注释路径**：`packages/runtime/team-services/src/subprocess.ts:124-127` 的注释把 `SYSTEM_RX(...)` 的位置写成 `packages/tools/search-family/src/glob-backend.mjs`；该路径在当前树上未解析到文件（`find` 在非 `node_modules` 范围内只命中 `dev/agent-workflow/evidence/alpha5/glob-backend`）。本文因此只引用注释本身，不把该路径当作可打开的来源。


## 附录：历史裁决补录（2026-12-10）

- **命令正文对同机进程可见，这是要披露的事实**。**当前裁决**：`bash` 的命令正文经 argv（`bash -c <text>`）暴露给同机其他进程；早先「命令正文不可见」的断言**已撤回**，不得再被引用为安全承诺。模型可见参数只有 `command` / `description` / `workdir` 三个（`docs/design/27-execution-plane.md:226`），这是**模型面**的边界，不是**同机进程面**的边界，两者不得混读。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/ALPHA5-END-STATE.md:152`。**被取代版本**：旧「命令正文不可见」的断言（该行自述已由了结的勘误条目撤回）。

- **没有可信的全局回合预算**。**当前裁决**：`maxGoalRounds` 由 Member 自己可编辑，**不存在** Team 侧可覆盖它的回合预算。因此产品不作「成本/失控有全局上界」的承诺；任何面向用户的预算承诺只能是「单 Member 自设且可被该 Member 放宽」。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:192-193`。**被取代版本**：无——此前 `04` 记过 Goal 工具裁决，但没有这条限制陈述。

- **Goal 权威按投递路径归属，Team 不得接手**。**当前裁决**：work / root-work 保持 `kind:'user'`，机器路径保持 `plugin:dsh-agent-team`；新增 `packages/runtime/src/plugin/live/input-provenance.mjs` 承载冻结信封与有界账本，resume 仲裁**向产出者询问**、默认 fail-closed。**明确不做**：不打 upstream patch、不做 Team 自有的 Goal tool adapter、不在 wire 上加第二个 `source.kind` 类字段、不放松 review wake 的粘性停止规则。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:1048-1055`（合并在 `0f1106ae0`、#692）。**被取代版本**：「Team 接手上游 Goal 权威规则」与「Team 自有 Goal 工具适配器」两个形状——两者都被显式否决，不是被推迟。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。
- **Team 许可与 Domain 许可必须同时成立，任何一方都不得覆盖另一方**。**当前裁决**：受信部署绑定把 domain gate 挂在研究状态 / Job owner / 设备操作这类操作上，判据是合取而不是优先级——`TeamPermit ∧ DomainPermit`，Team 许可**不能**覆盖 domain 拒绝，domain 许可也**不能**覆盖 Team 拒绝，gate 必须在真实副作用边界处重新检查；模型无法选择退出一个必需的 domain gate，Team 也不因此新增第三层审批、domain 策略库或 super-envelope。**出处/依据**：`docs/plans/memo/alpha5-tool-io-governance/ADR-alpha5-tool-io-governance.md:75`（2026-10-16 V2 §8.6「Team permission cannot override domain denial and vice versa」）、`docs/plans/memo/alpha5-tool-io-governance/post-poc-technical-design.md:36`、`docs/plans/memo/alpha5-tool-io-governance/architecture.md:185`、`docs/plans/memo/alpha5-tool-io-governance/S0-SELECTION-MATRIX.md:61`（M-13：`TeamPermit ∧ DomainPermit`，Domain deny 不可被任何一方覆盖）。**被取代版本**：无——本卷正文只写到远端与 domain 操作必须由真正的远端或受信 Provider 检查（`docs/design/27-execution-plane.md:80`），没有写合取与不可覆盖。

- **命令行白名单是固定原生工具的纵深防御，不是 CLI 类工具的接入范式**。**当前裁决**：那条 argv allow-list 只属于**一个固定原生工具**的纵深防御，**不是**任意 shell / Python / LSP / MCP 的通用安全模型；任何把它当成「CLI 类工具都能这样接」的读法都是错的——CLI 类工具的约束必须来自其**实际消费边界上的 OS 约束**。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md:323-325`。**被取代版本**：无——`docs/design/27-execution-plane.md:218` 只说进程创建与 argv 只由 OS 侧治理，`docs/design/22-capabilities-and-tool-io.md:298` 只列受 OS 约束的叶节点类型；两处都不含这条**禁止性定位**，于是后续 CLI/LSP/MCP 接入会自然复制白名单当成「已经约束过了」。

- **「离线但可用」是可宣称的门槛，不是拒绝启动的同义词**。**当前裁决**：外壳与 CLI **只有**在真实 OS/进程边界的 deny 后端落地并通过验收后，才可以被声称「离线但可用」；该验收要求真实的外连/解析/连接尝试被拒绝（零连接）**且**放行路径仍然工作；**拒绝启动不算通过该特性的验收**。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md:38`（同族约束见 `:392` 的裁决约束第 5 条）。**被取代版本**：无——`docs/design/27-execution-plane.md:181` 只覆盖反方向（后端搁置期间判定不变、且不得把 deny 呈现为 OS 级隔离），缺的正是这条**正向宣称的门槛**；没有它，一个只会拒绝的执行面可以被写成「已隔离」。

- **类型化网络拒绝的措辞必须命名能力，不得声称任何观测**。**当前裁决**：`deny` 场景的类型化拒绝**必须**命名能力（目的地约束 / 不支持 / 能力探测），**不得**声称任何观测——出现「观测到零连接」「无流量」「已记录系统调用」任一措辞即为该验收臂失败。理由是次序：拒绝发生在任何观测**之前**，所以「我们拒绝了」推不出「因此零连接」。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:201-203`。**被取代版本**：无——`docs/design/27-execution-plane.md:296` 只给了整体表述上限（「在注明的实验范围内未观察到越界案例」是最强表述、环境阻断不是通过），没有把这条纪律落到**类型化拒绝的措辞**这个具体位置。

- **OS 档案不是全局只读白名单；读例外收窄与网络隔离是两件事**。**当前裁决**：把共享启动器允许读的路径逐项收窄（`/etc`、`/proc` 的读例外是独立的加固项，**不提供也不证明任何网络能力**，网络 deny 后端是另一项）；在该加固审计落地之前，OS 档案**不是**全局读白名单，矩阵与证据**不得**把「车道 ∪ 系统目录」表述成「全局只读白名单」或「内核把子进程限制在车道内」。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md:40`、`:339`。**被取代版本**：无——`docs/design/27-execution-plane.md:208` 只**披露**了允许项（含内核确实会服务的 `/etc/passwd`），`:234` 说服务侧不表达系统目录只读；两处都没有这条禁止性表述纪律。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 归因边界：三种机制而不是统一审计面

当前裁决：可归因指该调用在 guard fact、team_* 审计或 Goal 状态机之一留下事实，不指存在一个覆盖每次调用的统一审计面。

三种机制并列且不得合并：受治 I/O 是每条调用一条 fact 或一条带类型拒绝，team_* 是请求令牌加 envelope 加生命周期审计，Goal 三件套走上游 Goal 状态机；一次调用只命中其中一种即满足可归因，不得声称"所有调用都有 guard fact"。

出处：docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:217-229

被取代：旧句「每一次工具调用都可归因」（同文件 §5.2 已逐字收紧为三种机制）

覆盖：9#54、9#55

### G.2 拒绝早于分配

当前裁决：任何类型化拒绝必须在会话与域分配之前发生，分配之后不得以拒绝收场，判据是拒绝路径上零耐久写入且零后端会话分配。

类型化拒绝仍然发出、工具定义仍然不注册，不足以满足该不变式：被治理禁止的对象已经存在于受治 realm 内时，拒绝只是事后关闭，治理漏洞已经成立。

出处：docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:217-239

被取代：无

覆盖：11#23

### G.3 无 signal 的兼容承诺

当前裁决：未传调用信号的调用方保持逐字节历史行为，该路径不新增取消或超时语义。

判据是该路径无 probe、无 abandonment 事实，allow/deny 结论与历史一致；"已接线"按 lane 逐条验证，不得由其他 lane 的接线或全局断言推出。

出处：docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:563-571

被取代：无

覆盖：12#80

### G.4 平面接管的组合上限与失效条款

当前裁决：平面接管不使全部受治工具可用，三个 shell 条款的 REFUTED 由后续决定取代而非撤回。

组合上限须照实写出：接管后 read、write、edit、grep、glob、web_fetch、web_search、skill、present 不以平面接管为门槛，但 grep、glob 与只读最小配方不在该组合的承诺内；三个 shell 条款仍是该测量工具下的诚实判定，接管也不改变既有的失败判定或任何席位评级。

出处：docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:771-787

被取代：三个 shell 条款的 REFUTED 判定由 #744 取代（同文件 :786-787 明记 superseded，不是撤回）

覆盖：12#114

### G.5 受治成功须留治理事实

当前裁决：受治调用成功必须在该 realm 留下治理事实，判据是成功但 guard fact 为零即判缺陷并披露。

落盘字节与一条持久 succeeded 事实不能替代治理事实；以共享名字与 schema 重新实现工具本体来"通过"原生工具不变式同样判违规，治理只能位于可信 Provider 或 OS 执行边界。

出处：docs/plans/active/alpha5-sandbox-first/V016-PREVIEW-CLOSEOUT-STATUS.md:40-54

被取代：无

覆盖：16#8

### G.6 受治 bash 的组合前提

当前裁决：受治 bash 仅在平面接管组合下可用，其余组合以 A5_NATIVE_ADMISSION_UNAVAILABLE 类型化关闭。

这是配置前提陈述为产品事实，不是新能力：组合未挂载接管时受治 bash 每次调用都类型化关闭，不执行、不创建审批请求，直到按安装路径挂载接管；发布只能在该组合上宣称受治 bash。

出处：docs/plans/active/alpha5-sandbox-first/V016-RC1-GO-NO-GO.md:193-202

被取代：「稳定上限为 S1–S3」的旧表述（同文件 §5 旧 bullet），由 S4 行取代

覆盖：17#40

### G.7 LSP 两条 I/O 路径同时受控

当前裁决：tool-lsp 的宿主文件预读走受控 FS、语言服务器经持久受限子进程，两条 I/O 路径必须同时受控，只封一条即判缺陷。

不得以 workspace/applyEdit 已被宿主拒绝充当全程只读证明；两个 Agent 同名 Workspace 但读 ACL 不同时不得复用同一个危险实例，权限降级后服务器必须退出并重建，退出或取消后不得残留进程。

出处：docs/plans/memo/alpha5-tool-io-governance/P0-independent-adapter-poc-implementation-guide.md:171-175

被取代：无

覆盖：116#52

### G.8 shadow-run 是受限子进程启动器

当前裁决：shadow-run 是受限子进程启动器而不是事务影子执行，已批准可写绑定的写入立即落到真实工作区，没有自动回滚、COW 覆盖层、检查点或事务提交。

任何把 shadow-run 读成预览、可回滚、运行后 diff 再提交的用法作废；命令因缺库失败属功能失败，沙箱未能兑现请求的限制属 spawn 前拒绝，两者不得混为同一结果类。

出处：docs/plans/memo/alpha5-tool-io-governance/architecture.md:104-106，docs/plans/memo/alpha5-tool-io-governance/architecture.md:221

被取代：把 shadow-run 当作 speculative COW/transaction/rollback 执行、或当作三键互斥安全等级之一的旧读法（同文件 :221 明记三键为历史路线）

覆盖：119#23

### G.9 原生 LSP 共享池不作严格档隔离保证

当前裁决：原生 LSP 共享池按 Workspace 复用同一 PID，跨策略下服务器可自读被禁文件，因此严格档不得以原生共享池作隔离保证，默认拒绝 lsp，除非有 per-Member 或 per-Policy 独立池的实测证据。

判定依据是池键只有 Workspace identity、不含 Member 与 Policy；原生共享池的复用事实不能由"公开服务已被重装"推断为已隔离。

出处：docs/plans/memo/alpha5-tool-io-governance/post-poc-technical-design.md:132-134

被取代：无

覆盖：120#44

### G.10 LSP 池键与失效规则

当前裁决：可启用 lsp 的池键至少含 memberInstanceId、realm、provider、workspaceIdentity、policyGeneration，权限收缩即销毁重建。

判据是池键缺任一维、或未定义失效规则，即判不满足严格档；同一路径字符串不构成跨 Region 或跨 Execution Realm 共享权限身份的许可。

出处：docs/plans/memo/alpha5-tool-io-governance/post-poc-technical-design.md:136

被取代：无

覆盖：120#45

### G.11 严格档的 LSP 兜底

当前裁决：公开服务重装不足以在真实 query 路径生效时改用 Team 自有 LSP 适配器与独立池，两者皆不可行则严格档默认拒绝 lsp 并记 upstream seam，不得以 Fork 冒充。

Team 自有适配器只许用公开协议接口；Fork 的资格单独判断，不能因现有共享池危险就自动 Fork Core。

出处：docs/plans/memo/alpha5-tool-io-governance/post-poc-technical-design.md:138

被取代：无

覆盖：120#46

### G.12 Job 控制的所有权检查与终止语义

当前裁决：job_list、job_output、job_kill 须校验 Job Owner、创建时来源 Grant 或 ExecutionLease 与可信会话身份，kill 请求不等于已终止，未知状态保持不确定。

判据是缺所有权检查、或把 kill 请求当作已终止即判缺陷；Job 输出是文本不构成绕过所有权限制的理由，重试不得把不确定状态收敛成成功。

出处：docs/plans/memo/alpha5-tool-io-governance/post-poc-technical-design.md:144

被取代：无

覆盖：120#49

### G.13 观测策略关闭：写不要求先前读

当前裁决：发货组合中 fs-observation-policy 的默认值为 disabled: true，模型可覆写从未读过的文件，先读后写只在观测策略开启时成立，不是宿主不变量。

写路径默认不携带观测意图，因而执行无条件原子写；开启观测策略后，未先观测的既有文件写才得 FS_NOT_OBSERVED，观测版本已移动才得 FS_STALE_VERSION。先读后写是测试与证据顺序（读轴更便宜，并为断言建立文件存在与内容），测试须双向覆盖写未读文件在关闭态成功、开启后同类写得 FS_NOT_OBSERVED；措辞用"写既有文件不要求先前观测"，不写"写无守卫"，写路径上界、Control 准入与 OS 沙箱照常生效。

出处：docs/plans/memo/ute-p0-20261121/05-IMPLEMENTATION-PLAN.md:103-131，docs/plans/memo/ute-p0-20261121/06-CAPABILITY-CONTRACT.md:82-84

被取代：该计划早期草案的「宿主强制写前先读」断言（05-IMPLEMENTATION-PLAN.md:103-104 自记该草案为错）

覆盖：207#18、207#19、207#20

### G.14 FS 观测守卫的关闭裁决与双态测试

当前裁决：A1 组合中 FS 观测守卫关闭（owner 2026-11-21 裁决），Team 不得自建观测守卫；将来开启只开 DSH 自己的 fs-observation-policy，Team 不新增插件、不复制其逻辑。

该默认值在 A1 与 B 期间保持 disabled: true，三条理由是：A1 的目标是保持原生语义、开启会引入跨调用状态而 B 段还要同时证明它、开启会拒绝知道内容且有权写的合法工作流；改动默认值须 owner 重新裁决。C/D 双态测试是硬判据：关闭态与开启态都要测，开启态下 read→write 走同一 gate 才绿，负控覆盖未观测写被拒而关闭态被接受、读后版本移动、跨 agent 隔离、冷恢复丢弃观测。

出处：docs/plans/memo/ute-p0-20261121/06-CAPABILITY-CONTRACT.md:65-84

被取代：无

覆盖：208#11、208#12、208#13
