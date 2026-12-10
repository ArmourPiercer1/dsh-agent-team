# 设计与代码缺口登记册（`06` 条款 × 代码实际）

> 本卷是**缺口登记**，不是裁决：它逐条记「设计声称什么 / 代码实际做什么 / 差在哪一层 / 谁该动」，裁决仍在 `docs/design/`。判据面 = 每条给可回读的 `path:line`；无可回读行号的条目不得登记为缺口。

## 范围

- 写：`docs/design/` 的设计句与当前树代码之间的缺口——设计承诺未实现、实现与设计相反、设计锚点失效、代码自述与设计不符——各给类型、严重度、处置与状态。
- 非范围：重判 `40-implementation-status.md` 的 62 行 `IS` 状态（本册只做交叉索引，见 §3）；重写设计裁决（→ `docs/design/`）；估修复成本或排期先后；「缺口已被全部发现」的保证（→ §6）。

## 1 口径

### 1.1 与 40 / 41 的分工

`40` 的 62 行管「一条设计断言在产品面上是否成立」，`41` 是那 62 行按状态值的归类；两者都**不重判**。本册登记的是另一批事实：在逐条把设计句对到代码时新发现的、`40` 的 62 行未覆盖的缺口（`40` 全文对 `restore` / `dispose` / `timeout` / `waiter` / 端点计数零命中，复核见 §3）。

分批口径：第一批 = 生命周期 / 远程面 / 宿主 seam（`26` `27` `29` `30` 对码）→ `GAP-01`～`GAP-04`；第二批 = 权限与 IO 面（`06` `21` `22` `23` `24` `25` 对码）→ `GAP-05`～`GAP-07`，另有一批「设计已自述」条目只补代码锚点（§5）。第二批里凡 `40` / `41` 已有 `IS` 行的，按 §4.2 交叉索引，不重复登记。

### 1.2 缺口类型（闭集）

| 类型 | 判据 |
| --- | --- |
| `已偏离` | 设计句与代码行为**相反或过强**：按设计句读代码会得到错误事实 |
| `实现空白` | 设计给了承诺，代码面不存在生效点（`26` / `27` 已自述者进 §5，不重复登记） |
| `锚点失效` | 设计里的 `path:line` 指向的不是它声称的那段代码 |
| `文档滞后` | 代码自述（注释 / 文件头）落后于设计与实现本身，不改行为但误导维护 |

### 1.3 严重度

- `high`：可从产品面直达的未授权变更入口，或安全语义在产品面上不可保证。
- `medium`：设计承诺在产品面上不可观察或不可执行，或设计自证链断在锚点上。
- `low`：注释 / 自述与实现不符，不改运行行为。

### 1.4 状态（闭集）

`待裁`（需 owner 在两条合规形态里选一条）/ `待修`（改动方向已定，未落）/ `已修`（同一提交落地）/ `仅登记`（设计已自述为缺口，本册只补代码锚点）。

## 2 缺口总表

七项合计：`待裁` 1、`待修` 5、`已修` 1。行序按严重度降序，同严重度按发现顺序；ID 只增不复用。

| ID | `06` 条款 | 设计断言（`docs/design/`） | 代码事实 | 类型 | 严重度 | 状态 | 登记 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GAP-01 | B3 + C1 | `26-lifecycle-and-control.md:400`「暴露面只到归档」；`:61`「只有 Leader 可调用」是**工具面**的限定 | `packages/runtime/src/plugin/s6-remote.ts:4676-4683` 的 `member.archive` / `restore` / `dispose` 三分支直调 `ports.lifecycle.*`，不解析调用者、不过准入；同文件 `:4653-4671` 的 `member.followup` 先 `principal()` 再 `ports.admission.performAction` | 已偏离 | high | 待裁 | 2026-12-11 |
| GAP-02 | —（`10-constraints.md` R1–R3 的机器锚点） | `30-host-seams.md:267` C1b 行把 `patch-own-source` 的锚点写成 `:289` | `scripts/verify-zero-core.mjs:289` 是 C2 的 `checkPatchKey`；C1b 的真实发射点在 `:1126`，属 `:1114` 起的 `for (const dir of patchDirs)` 循环 | 锚点失效 | medium | 已修 | 2026-12-11 |
| GAP-03 | —（该面正本 = `29-remote-and-ui.md:49`） | `29-remote-and-ui.md:49`「方法目录是闭集，共 36 个端点，分属 10 个 category」 | `packages/remote/src/contracts/catalog.ts:11` 自述「9 categories」、`:71` 自述「31 methods total」；实际 `REMOTE_METHOD_CATALOG` 有 36 个条目、10 个 category（`:79-133`、`:22-46`） | 文档滞后 | low | 待修 | 2026-12-11 |
| GAP-04 | —（该面正本 = `29-remote-and-ui.md:374`） | `29-remote-and-ui.md:374`「代码里是五个 `section`……第五段由 Events 更名为 ledger」 | `packages/client/src/ui/TeamView.tsx:1638-1687` 渲染五段（timeline / members / governance / activity / ledger），而模块头 `:3` 与 `:10-11` 仍写「four sections … Timeline → Members → Activity → Events」 | 文档滞后 | low | 待修 | 2026-12-11 |
| GAP-05 | C2 | `06:149`「Leader 可以将其收窄至该范围内，但不能将其扩大，也不能将其收窄到仍高于该范围的位置」（设计侧已由 `dev/engineering/core-spec-control.md` C9 修到 `27:179` 的显式失败分支；本行登记的是**代码侧**未落） | `packages/runtime/governance/permission-mutation.ts:1553` 起只对 `rising` 求值（注释自述「Only RISES are gated」），`governance/service.ts:1289-1300` 只把 `ceilingClassification.rising` 送入 `authorizeCeilingBoundedPermissionRise`；纯收窄不产生 `rising` 区域，因此「收窄后仍在 `permissionMutationEnvelope` 之外的残余区」无判定点 | 已偏离 | medium | 待修 | 2026-12-11 |
| GAP-06 | C2 | `06:145`「User 可以在 teamEnvelope 范围内任意改变」、`06:146`「超过 teamHardEnvelope 必须向 Admin 请求授权」、`06:147`「Admin 鉴权未实现时 teamHardEnvelope 构成有效上限」；同向且有更硬的出处：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:907`（Amendment A5-1，2026-10-07）`bindingDocs(human-user) = { teamHardEnvelope }` | `packages/runtime/governance/service.ts:1164` 的 `if (actor === 'leader')` 把 envelope 判定只挂在 Leader 分支；`operator` 归一为 `human`（`:622`、ADR `:346`「The current authenticated operator maps to human-user」），该分支不读任何 envelope，`:588` 注释自述「Human mutations skip the envelope check (ADR §7)」，随后直接在第 5 步提交（`:1337`） | 已偏离 | medium | 待修 | 2026-12-11 |
| GAP-07 | —（该面正本 = `22-capabilities-and-tool-io.md:350-352`） | `22:350-352`「授予的产出侧已接管，但『成员读回自己那份 spill』没有生产消费者」（【实现空白】） | `packages/runtime/src/plugin/artifact-grant-bridge.ts:10-12` 反过来断言「the live glue's permission lane consults it at read time」；全仓读取面调用点为零（`22:352` 的检索结论），`TEAM_ARTIFACT_AUTHORITY_SERVICE` 由 `host.ts:4033` 提供、唯一写入方是 `team-spill-local.ts:54` | 文档滞后 | low | 待修 | 2026-12-11 |

## 3 逐条说明

### GAP-01 生命周期三动作在 Remote 面没有操作者限定

设计把生命周期写成「工具面只到归档、操作者身份是已知空白」：`26:61` 说 `team_archive_member` 是唯一进入生命周期的团队工具，其描述限定「只有 Leader 可调用」（`packages/tools/src/tools.ts:1341-1379`）；`26:400` 把同一事实概括为「暴露面只到归档」，并同句承认 RESTORE 与 DISPOSE「操作者身份在冻结设计里缺失」。

代码在另一条产品面上否掉了这两句的前半句。`s6-remote.ts` 的 `member` 分派对 `archive` / `restore` / `dispose` 三个方法都是同一种形状：取 `teamSessionId` 与 `instanceId`，直接调对应 lifecycle 端口并回结果（`:4672-4683`）。三个方法都在闭集目录里（`packages/remote/src/contracts/catalog.ts:97-98`），客户端也在 `ARCHIVED` 状态给出 `restore` / `dispose` 动作（`packages/client/src/model/team-member-commands.ts:62`，wrapper 见 `packages/client/src/transport/team-remote-client.ts:570`）。同文件的 `member.followup` 恰好展示了另一条基线形状：先 `principal({ method, request: envelope })` 解析调用者，再交 `ports.admission.performAction`（`:4653-4671`）。三个生命周期分支既没有 `principal()`，也没有准入闸。

因此「只有 Leader 可调用」只对工具面成立：任何触达 Remote 面的调用方都能让成员进入 `DISPOSED`，而 `06` B3 第 5 条把 `DISPOSED` 定为不可恢复的终态。这不是「设计空白」，是设计句与代码事实相反。

处置二选一，均需 owner 裁决后登记：其一，给三个分支补上与工具面相同的操作者限定与准入闸，并把 `26:400` 的「暴露面只到归档」改写为「工具面只到归档、Remote 面已暴露三动作」；其二，若判定 Remote 面本就不该有这三个端点，从闭集移除是契约破坏（36 → 33），须走版本裁决而不是静默删除。裁决落地前，`06` B3 的终态语义与 C1 的层级授权在 Remote 面上不可保证。

### GAP-02 C1b 与 C2 共用了一个锚点（已修）

`30:267` 的 C1b 行写 `:289`，同一张表 `:269` 的 C2 行也写 `:289`。回读该行只能读到 `checkPatchKey`（`pnpm.patchedDependencies` 的 key 检查，即 C2 的面），C1b 的 `patch-own-source` 无法用被引行自证。

真实发射点是 `verify-zero-core.mjs:1126`：它在一个遍历 `patchDirs` 的循环里解析 `.patch` 文件名、按 `ownNames` 判定后推 `patch-own-source`（循环体 `:1114-1136`）；`:908` 那处同名码属 selftest fixture，不检查树。本次把 C1b 的锚点改为 `:1113-1136`（发射点 `:1126`）并在同格写明「`:289` 是 C2 的 `checkPatchKey`，两行不得共用锚点」。

### GAP-03 目录自述停在 v7 口径

`catalog.ts` 的模块头列了九个 category 名并以「9 categories. Adding a method or category is a remote contract change」收尾（`:8-11`），`:71` 又以「31 methods total」结束 v7 的增量说明。实际的 `REMOTE_METHOD_CATALOG` 是 36 个条目（`grep -c 'category: REMOTE_CATEGORIES\.'` = 36）与 10 个 category（多出 `INTERVENTION`，`:22-46`），与设计 `29:49` 的 36 / 10 一致。

对读代价：按文件头读代码的人会把 v8 的 intervention 类与 v9 增量排除在「闭集」之外，而该文件自己正是「加方法必须改版本」的判据来源。处置是把两处自述同步为 10 类 / 36 方法并列出 v8、v9 的增量，不改任何行为。

### GAP-04 客户端段序注释与渲染树矛盾

`TeamView.tsx` 的模块头写「the four sections are the UI §12.1 fixed order — Timeline → Members → Activity → Events」（`:10-11`），开头也说「Every section — zero state, timeline, members, activity, and the durable ledger Events surface」（`:3-4`）。实际渲染树是五个 `section`：timeline、members、governance、activity、ledger（`:1638-1687`），第五段已由 Events 更名为 ledger。

设计侧是对的（`29:374` 记的就是五段与更名），滞后的是客户端注释。处置是把 `:1-15` 的段序说明改成五段并点名 ledger；风险在于按头部注释改这个文件的人会删掉 governance 段或复用已废弃的段名。

### GAP-05 收窄到「仍在 envelope 之外」的位置没有判定点

`06:149` 是 C2 里唯一同时约束两个方向的条款：Leader 可以把一个初始高于 `permissionMutationEnvelope` 的 Member 收窄**进**该范围，但「不能将其扩大，也不能将其收窄到仍高于该范围的位置」。前一句允许，后一句禁止，两句都以**变更完成后的结果**为准（同节 `06:147`：「上述约束仅判断某次持久权限变更完成后的结果」）。

代码的判定对象是**差分**而不是结果。`permission-mutation.ts` 的 `classifyPermissionRise` 产出 `rising` 区域集，闸门 `authorizeCeilingBoundedPermissionRise` 只遍历这些区域；函数头注释把这条边界写成有意选择：「Only RISES are gated. A ceiling caps EXPANSION … a tightening commits no new authority, so requiring a grant to remove one would make a Team harder to restrict the more authority-free its actor is」，并把边界交给「PR 报告」承载。

这条论证对「要求一份 grant 才能收窄」成立，对 `06:149` 的后半句不成立：一次把 `read:/a` 收窄为 `read:/a/b` 的变更，若结果区仍高于该 Member 的 `permissionMutationEnvelope`，它不产生任何 `rising` 区域，于是三级判定（`service.ts:1289-1300` 的 ceiling 闸、`authorizeLeaderPermissionMutation` 的 envelope 覆盖）全部不触发，提交直接成功。注释所辩护的是「收窄不该被**拒绝**」，而 `06:149` 要求的是「收窄到某类结果不该被**允许**」——两者不是同一命题，本册按设计句登记为偏离。

严重度取 `medium` 而非 `high`：这条路径不新增任何权限，残余区仍受 `teamHardEnvelope` 与宿主外部限制约束（`06` C1 第 8 条），不存在未授权入口；它破坏的是「持久规则集恒在 envelope 内」这个不变量，使后续的 ceiling 判定在一个已经越界的状态上继续运算。

处置不需要再裁决方向：`dev/engineering/core-spec-control.md` C9（2026-12-10，已修）已经把设计侧的处置定成「`27` §7.4 的收窄句补一个失败分支——收紧结果仍高于 `permissionMutationEnvelope` 时视为未完成收窄」。本行登记的是那条裁决的代码侧未落：实现需要对 `plan.rules` 逐区域求一次 envelope 覆盖，仅拒绝「结果越界」的收窄，并与现有闸门共用同一 `authorityCeilingJudge`。若实现侧选择不落，唯一合规形态是回头改 C9 的判定，而不是让注释与本行并存。

### GAP-06 Human 覆写不读 envelope，`teamHardEnvelope` 对最高本地 authority 不生效

`06` 的 C2 把权限层级写成一条链：**Admin → teamHardEnvelope → User → permissionMutationEnvelope → Leader → Member**（`06:135`），并给出三条判定：User 在 `teamEnvelope` 内可任意改变（`06:145`）、超过 `teamHardEnvelope` 必须向 Admin 请求授权（`06:146`）、Admin 鉴权未实现时 `teamHardEnvelope` **构成有效上限**（`06:147`）。

代码的 actor 闭集是 `leader` / `operator`（`governance/service.ts:551` 把 `operator` 定义为 Human 覆写 actor）。envelope 判定的装配点是 `if (actor === 'leader')`（`:1164`）：Leader 分支读 `lane.permissionEnvelope`、跑 `classifyPermissionRise` 与 ceiling 闸；`operator` 分支不读任何 envelope，`:588` 的管线注释逐字写明「Human mutations skip the envelope check (ADR §7)」，`case 'operator'`（`:622`）只补 provenance（actor / mutationId / 时间戳 / reason），不做上限判定。

因此 Human 可以在产品面上把 Member 的持久规则写到 `teamHardEnvelope` 之上，而 `06:146` 要求的那次 Admin 授权请求在产品面上不存在（Admin 鉴权亦未实现，`06:147` 已预告这一状态）。这不是「按旧 ADR 的既有形态」：被引的 ADR 自己写的是相反口径，见下。

处置方向已由两处文档同时定死，不需要 owner 再选边。代码注释把豁免挂到「ADR §7」，但同一份 ADR 的 Amendment A5-1（2026-10-07）写的是**按审查者阶梯位绑定天花板**：`bindingDocs(leader) = { teamHardEnvelope, permissionMutationEnvelope }`、`bindingDocs(human-user) = { teamHardEnvelope }`、`bindingDocs(human-admin) = { }`（`ADR-alpha4-hard-governance.md:905-909`），并明确 `human-admin` 在 Alpha.4 无生产解析器（`:348`）。也就是说 `human` 分支该读的恰恰是 `teamHardEnvelope`——「Human mutations skip the envelope check」与它自称的出处相反，不是另一条被采纳的裁决。

最小修法是给 `human` 分支补一次 `teamHardEnvelope` 判定（只绑这一份文档，不绑 `permissionMutationEnvelope`），越界即 typed 拒绝。「向 Admin 请求授权」这条升级路径仍无实现，但那已由 `06:147` 自述（Admin 鉴权未实现时 `teamHardEnvelope` 即有效上限），属于 `06` 侧已披露的状态，不在本行重复登记。

严重度取 `medium`：`operator` 是插件内的最高本地治理 authority（`06` C1 第 6 条），所以这不是「未授权入口」而是「特权方少了它自称受其约束的那道上限」——按 §1.3 的判据，`high` 需要未授权方直达，此处不满足。

### GAP-07 桥文件自述「读时咨询」，与设计自述的「无生产消费者」互斥

`22:350-352` 把 spill 授予的读回侧写成【实现空白】：授予的**产出**侧已接管，但「成员读回自己那份 spill」没有生产消费者，`ArtifactGrantRegistry` 由 `packages/runtime/artifact-read/index.ts:36` 导出后无人问它。

`packages/runtime/src/plugin/artifact-grant-bridge.ts:10-12` 的文件头给出相反事实：「the live glue's permission lane consults it at read time」。同一桥文件的其余部分与设计一致：`TEAM_ARTIFACT_AUTHORITY_SERVICE` 由宿主行 `host.ts:4033` 提供、同步暴露一个可变 bridge，唯一写入方是 `team-spill-local.ts:54`（`saveText` 记录工件）。也就是说**写入侧有消费者、读取侧没有**，而注释把「读取侧」写成已接线。

严重度 `low`（不改运行行为），但代价不小：这段注释正是实现读回时的入口说明，按它读代码的人会认为授权判定已经在读路径上发生，从而把「补读回判定」误判为「已完成的接线」。处置是把 `:10-12` 改为「唯一消费者是 spill 产出侧的 `saveText`；读回侧的判定尚未接线（`22:350-352`）」，与该文件自身 `:20-22` 关于「无 authority 时按 UNMANAGED 处理」的保守口径保持一致。

## 4 与 40 / 41 的交叉索引

### 4.1 第一批（`GAP-01`～`GAP-04`）

`40` 的 62 行没有本册 `GAP-01`～`GAP-04` 的任何一条：全文对 `restore`、`dispose`、`timeout`、`等待`、`waiter`、端点计数均零命中（`docs/design/40-implementation-status.md` 全文检索）。两条相邻但不同主题的 `IS` 行记录在此以免被误当作重复：

- `IS-33 / 36 / 38 / 39 / 40 / 46`（`未接线`）管的是权限判定器与成员铸造点「结构齐备、活路径无生产调用方」，与 GAP-01 的「有生产调用方但缺授权闸」方向相反：前者是没接上，后者是接上了却没闸。
- `IS-36`（`40:160`）里 `tool-admission` barrel 的休眠声明与 GAP-01 无关：`s6-remote` 调的是 `ports.lifecycle`，不经 `tool-admission`。

### 4.2 第二批（`GAP-05`～`GAP-07`）

第二批的多数候选在 `40` / `41` 里已有行，按本册口径只索引不重登：

- `IS-33`（`40:157`，`.decisions.decide` 全仓 32 处命中、全在测试文件）与 `IS-34`（`41:208`，`root.ts:927-932` 注释断言活路径在预执行点读 `decisions`）**就是** `25:232` 与 `24:476` 第 2 条的同一缺口：判定器已构造、无生产读者。本册不为它新开行。
- `IS-36`（`40:160`，`tool-admission` barrel 自述 dormant）、`IS-38`（统一 admission kernel 全仓无生产 import）、`IS-39`（`approval-case.ts` 无生产 import）、`IS-40`（`assurance-runtime.ts` 无生产 import）覆盖 `24:473-475` 第 1 条「`deriveTeamPolicyAuthority` / `createProductionAdmissionAssembly` 只在包内导出」的同一事实。
- `40` 全文对 `spill` / `artifact` 只有 `IS-56` 一处无关命中（该行讲的是十二项实测数组），因此 `GAP-07` 的「桥文件注释过头」是新增登记；其下层的「读回无消费者」由 `22:350-352` 自述，见 §5。

`41` 是 `40` 的归类卷，故本册与 `41` 亦无重复行。

## 5 本轮复核确认的既有自述（不新增登记）

以下九条在 `docs/design/` 正文里已自述为缺口，本册不重复登记，只补代码锚点供实现时定位；`40` 未覆盖它们（`IS` 行的情况见 §4.2），属于「设计已披露、实现未落」，与 §1.4 的 `仅登记` 同义。

| 设计自述 | 代码锚点 | 复核结论 |
| --- | --- | --- |
| `26:277`「设计规定了超时语义；在本仓的代码面，受控等待没有超时生效点」 | `packages/runtime/src/plugin/vnext/root.ts:3295-3302` 只对 `alpha6WaitTimeoutMs` 做数值校验后丢弃；等待实现在 `packages/runtime/control/service.ts:4697-4705`，按 250 ms 轮询、无超时参数 | 与自述一致：字段在产品面上只表现为一条启动校验 |
| `26:241`「没有耐久等待者调度器，也没有跨进程续接」 | `packages/runtime/control/service.ts:357` 的 `DEFAULT_WAIT_POLL_INTERVAL_MS = 250` 是唯一节奏来源；`awaitControlDecision` 的引用全是同进程轮询 / `AbortSignal` 形态，无耐久注册面 | 与自述一致：重连后的恢复只在数据层成立 |
| `27:183`「『网络目的地作为可执行约束』在两条路径上都没有实现」 | `packages/runtime/member-io-policy/src/compile.ts:190-192` 对 `tool.network === 'unsupported'` 直接 `refuse('TOOL_NETWORK_UNSUPPORTED')`，`:281` 把非 allow/deny 的网络模式一律编译为 `unsupported` | 与自述一致：两侧都没有「发往哪里」的可执行判定 |
| `22:278`「右乘数没有『逐成员 × 逐工具』的作者格」 | `packages/domain/blueprint/src/blueprint-v4.ts:89-90` 的 `memberIoCeilings` 只按 `{templateId, io}` 寻址，无 instance 轴；逐实例覆写走 `packages/runtime/repositories/permission-overlays.ts:95-140` 的独立 overlay 面 | 与自述一致：逐实例粒度由 overlay 承载，不由 blueprint 的 ceilings 承载 |
| `21:511`「`pty` 在 `06` C4 的管理模式闭集里没有对应取值（词汇层缺口）」 | `blueprint-v4.ts:125` 的 `BLUEPRINT_V4_EXECUTION_BOUNDARIES` = `['trusted-host','confined-subprocess','delegated-remote']`，无 `pty`；词汇缺口的裁决登记在 `dev/engineering/core-spec-control.md` C3 | 与自述一致：缺口在词汇映射，不在执行面语义 |
| `22:302`「`a5sfMemberPolicies` 这条声明面在产品配置里存在，但没有任何 shipped 组合声明它（机制在、产品未启用）」 | `packages/runtime/src/plugin/live/a5sf-realm-row.mjs:17-19` 与 `:306-316` 把「声明面」列为三条使能键之一，并注明派生路径 `a5sfMemberAuthority` 才是 PRODUCT PATH；全仓 `.yml/.yaml/.json` 的命中全在 CI 清单、测试固定件与 `evidence/` 负控，发货组合无声明 | 与自述一致：声明面是例外通道，产品走派生通道 |
| `22:350-352`「成员读回自己那份 spill 没有生产消费者」 | `packages/runtime/artifact-read/index.ts:36` 导出 `ArtifactGrantRegistry`；`TEAM_ARTIFACT_AUTHORITY_SERVICE` 由 `src/plugin/host.ts:4033` 提供、唯一写入方 `src/plugin/team-spill-local.ts:54`；读路径无调用点（`GAP-07` 登记的是桥注释声称已接线，不是这条空白本身） | 与自述一致：产出侧接管、读回侧空白 |
| `25:218-232`「一条 lane 判 ask 的调用，从判定到执行都不会评估 L2 的耐久 deny」 | overlay 只在 allow 之后评估（`packages/runtime/src/plugin/permission-plane.ts:269` 起的 lane 构造）；ask 通道不读 overlay，`recheck` 只看 lane | 与自述一致：`deny < ask < allow` 的格运算在产品面上不成立 |
| `24:473-475`「`deriveTeamPolicyAuthority` / `createProductionAdmissionAssembly` 只在包内导出，全仓非测试调用点为空」 | `packages/runtime/tool-admission/index.ts:73-78` 为纯 re-export barrel，无宿主 glue 导入 | 与自述一致：工件丙无生产调用者 |

## 6 证据边界

- 全部结论来自静态阅读，未启动运行时、未跑任何测试或 `--selftest`；因此「代码路径存在」不等于「语义已在运行中被验证」。
- 行号基准 = 本 worktree 提交 `268be6e04`（2026-12-11）。任何行号漂移都应重跑 §3 的回读命令，而不是改信旧号。
- 分批口径：第一批覆盖**生命周期、远程面与宿主 seam**（`26` / `27` / `29` / `30` 四卷对码，`GAP-01`～`GAP-04`）；第二批覆盖**权限与 IO 面**（`06` C2 / `21` G.10 / `22` / `23` / `24` / `25` 对码，`GAP-05`～`GAP-07` 与 §5 的六条）。两批已并入；未并入前本册不构成任一面缺口的完整登记，并入后仍不构成。
- 未覆盖面（两批共同）：`26` 附录 G 的七十余条只按标题抽样读了四条；`27` §4 的两路径能力逐项表未对码；`28` 的 `:401-704` 未读；`29` 的 §6 / §7（可访问性、布局、窄视口）未对码；「租约（lease）」主题在 26–30 未找到独立成节的裁决段，`packages/domain/lifecycle/src/transitions.ts` 与 `packages/domain/member/src/roster.ts` 未读；`06` C1 / C4 / C5 只对到 C4 的管理模式与 C5 的网络两处，C1 的九条与 C4 的其余属性未逐条对码；`23-permission-layers.md` 与 `06` C2 的层级差异（`23` §8.2 的「互不读取」与 `06` C2 的单一链）仍是一个设计内部问题，但它不阻塞 `GAP-06` 的处置（`06` C2.4/C2.5 与 ADR A5-1 在该点上同向），故本册不在该问题上选边。
- 严重度的重定：第二批有两处候选在原报告里是 `high`，本册按 §1.3 改为 `medium`（`GAP-05` 不新增权限、`GAP-06` 的 actor 是特权方），改动理由写在各条 §3 正文里；这是本册自己的判定，不是对原报告的复述。
