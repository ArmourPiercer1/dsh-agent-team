# 28 持久化与权威

> 本篇承载 `04-decision-register.md` 的 7 条当前裁决：T4 #8、T8 #1–#2 / #6–#8；第 230 轮补入 1 条：T1 #8（合计 7 条）。T3 #10 与 T8 #3 的语义面在 `23-permission-layers.md` §2/§4，本篇不重复裁决句。按存储域与世代重排；逐主题台账是 04 的对应 T 行。T8 #4–#5 的正本在 `00-authority-and-generations.md` §4，本篇只写存储机制侧面。

本文只写 Team mode 的落盘结构与写入机制：单一存储域、十张逻辑表、操作日志、generation 与
compare-and-set、权威文件在磁盘上的形态，以及成员记录的真实写入路径。权威文件的排序与代际叙事归
[第 00 篇](00-authority-and-generations.md)。

本文把"存储层知道什么、不知道什么"当作一条独立结论来写。存储层不理解 Team 语义，这一点由该层自己的两条自述固定。
存储层只校验闭合形状、语义求值留在 P3 policy domain；本文逐表说明的写入口与读入口，最终都落在这一句上
（`packages/storage/repositories/compatibility.ts:9-10`、`packages/storage/schema/override.ts:29`）。

文中所有 `path:line` 都是在该快照上实际读过的位置。
`packages/storage/src/schema/stores.ts` 这个路径在树中不存在，
真实位置是 `packages/storage/schema/stores.ts`；同一行还以裸写 `roster.ts:140` 引用成员 mint
（`:188`），它并不含目录层，真实位置是 `packages/domain/member/src/roster.ts`。路径差异集中记在文末的证据边界里，正文一律使用真实路径。

## 1 一个存储域，十张表

### 1.1 维护线以 `team_domain` 为唯一控制平面域

维护线 Team 的耐久控制面只有一个公开 DSH StorageDomain，名字是 `team_domain`
（`packages/storage/schema/stores.ts:42`）。它通过 `createTeamDomainSeamSpec()` 交给宿主 seam，
spec 里带三个字段：域名、版本、表清单（`packages/storage/schema/stores.ts:141-146`）。重构线改用 [31 §6](31-v040-rebuild.md) 的 `dsh-team-v040` 私有事务域，T15 #7 取代本篇旧域、表布局与建库流程的适用性。

表清单常量 `TEAM_DOMAIN_STORES` 是基线九张表加一张追加表的拼接，顺序即规范创建顺序
（`packages/storage/schema/stores.ts:98`）。seam 打开时只认识这份清单：非法表名一律拒绝，错误文本里
会把十张表逐个列出（`packages/storage/schema/stores.ts:107-127`）。因此"十张表"不是文档措辞，而是
seam 层的封闭集合。

每张表都有对应的 repository，构造函数接收同一个 `StorageDomainHandle`（例如
`packages/storage/repositories/session-bindings.ts:42-47`）。写链因此是"一个域一条写链"：`TeamDomain`
门面把同一个 handle 分发给各 repository，跨表操作共享串行化，而不存在跨表事务
（`packages/storage/repositories/team-domain.ts:166-170`）。这一层边界的直接后果是：多记录
写入在任意两个耐久边界之间都可能被崩溃截断，恢复只能靠重放把状态推到目标，而不是回滚
（`packages/storage/operations/journal.ts:8-18`）。这个形状对测试有直接要求：TeamDomain operation journal 必须拥有**确定性故障点**，验收**不得只用随机 kill 进程**（开发计划:3108-3110）；`packages/testkit` 的必供清单里也把 `fault injection` 列为一件（开发计划:1536-1547）。随机 kill 只覆盖「任意时刻断电」的一个样本，无法证明某条重放路径在具体耐久边界上的正确性；确定性故障点把「第 N 条 journal 写入之后崩」变成可复现用例，因此它是崩溃恢复的**验收手段**，不是测试工具的偏好项。

### 1.2 三层版本

版本控制分三层，每层解决不同的问题（`packages/storage/schema/version-policy.ts:6-26`）。下文把这三层记作
"存储层 1 / 存储层 2 / 存储层 3"：这套编号只表示存储版本层级，与权限分层骨架的 L0–L4
（`docs/design/CANON.md:121-135`）无关。

存储层 1 是 seam 级：持久化的域自带版本号，打开时若不等于受支持集合，直接以 mismatch 失败。受支持集合在
v2 是单元素数组 `[2]`（`packages/storage/schema/stores.ts:64`），判定函数是
`isSupportedTeamDomainSchemaVersion`（`packages/storage/schema/version-policy.ts:60-62`）。

存储层 2 是表级：`schema_meta` 里每张表一行戳，记录该表写入时的域版本
（`packages/storage/schema/version-policy.ts:12-22`）。打开一个已存在的域要逐表核对戳；基线九张表的
戳只核对、绝不补写，缺戳或异版本都按部分创建或损坏失败（`packages/storage/schema/stores.ts:66-70`）。

存储层 3 是记录级：每条记录自带 `schemaVersion`，读的时候逐条校验
（`packages/storage/schema/version-policy.ts:23-26`）。权限覆盖快照的注释把这个"机械字段"讲得最清楚：
它被钉在 `TEAM_DOMAIN_SCHEMA_VERSION`，和其余九张表的行取同一个值
（`packages/storage/schema/permission-overlay.ts:14-21`）。

三层之间没有联动升级机制。策略文件明确写了"没有内建迁移"（`packages/storage/schema/version-policy.ts:28-36`），
断言函数在拒绝时把这句话写进错误文本（`packages/storage/schema/version-policy.ts:72-82`）。

### 1.3 v2 的边界

v2 相对 v1 的全部变化是加入了第九张表 `blueprint_registry`；前八张表保持 v1 的名字与规范顺序，
新表追加在最后（`packages/storage/schema/stores.ts:44-50`）。

v1 介质在 v2 下打开是设计好的响亮失败 `SCHEMA_VERSION_MISMATCH`，并且计划里写明"永远没有 v1→v2
迁移"（`packages/storage/schema/stores.ts:53-59`）。这不是遗漏，而是版本策略的一部分：受支持集合只有
`[2]`，没有迁移分支（`packages/storage/schema/version-policy.ts:72-79`）。

## 2 十张表逐表

本节按 `TEAM_DOMAIN_STORES` 的规范顺序逐表写：存什么、谁写、谁读、生命周期
（`packages/storage/schema/stores.ts:98`）。

### 2.1 `schema_meta`

存的是域级与表级版本戳。它是基线九张表中的第一张（`packages/storage/schema/stores.ts:72-82`）。

写入口只有两个：创建域时给十张表逐张盖章——十次单写耐久写，中途崩溃只留下可由 `openTeamDomain` 精确诊断的部分域（`packages/storage/repositories/team-domain.ts:5-7`、`:272-290`），
以及打开旧介质时给追加表补一行戳（`packages/storage/repositories/team-domain.ts:220-255`）。

读入口是打开域的 `verifyStamps`：先核对基线九张表，再处理追加表，任何异常都在写入前失败
（`packages/storage/repositories/team-domain.ts:220-255`）。

生命周期是"创建时写满、每次打开核对、只允许追加表补一次"。补戳有三个前提：基线戳全部存在且受支持、
该表完全没有戳行、该表零行；有行无戳按损坏处理，问题名是 `rows-without-stamp`
（`packages/storage/repositories/team-domain.ts:245-253`）。注释同时声明这不是迁移：版本不变、没有行
被读取改写或删除（`packages/storage/repositories/team-domain.ts:28-30`）。

### 2.2 `team_sessions`

存 TeamSession 记录，键是 root session id，一个 team 一行
（`packages/storage/repositories/team-sessions.ts:1-9`）。

写入口有四个：`put`（`:53`）、`advanceGeneration`（`:125`）、`rebindBlueprint`（`:178`）、
`delete`（`:216`）。新建 team 时第一次 `put` 写入 generation 1
（`packages/runtime/src/plugin/vnext/root.ts:4492-4500`）。正常生产路径上，一类 generation 推进由 ledger repository 在事实落盘后调用 `advanceGeneration` 完成
（`packages/storage/repositories/ledger.ts:214`）；兼容性重探会单独再推进一次
（`packages/runtime/compatibility/probe.ts:340`）。

读入口是 `get`（`:84`）与 `list`（`:97`），以及上层把这一行当成"耐久 generation 载体"的读状态查询
（`packages/runtime/src/plugin/team-read-state.ts:140-160`）。

生命周期有一条不对称：`advanceGeneration` 是原子的读改写，先落盘再更新内存，单调递增；行不存在时
按 seam 的 `missing-key` 以 `SEAM_FAILURE` 失败，而不是静默跳过
（`packages/storage/repositories/team-sessions.ts:117-148`）。`delete` 存在，但唯一生产调用点是首次
建队失败时的启动回滚（`packages/runtime/src/plugin/vnext/root.ts:6345-6356`）。

### 2.3 `member_instances`

存 MemberInstance 记录，键是 `(rootSessionId, instanceId)` 组成的规范身份键。instance id 在 team 内
唯一，跨 team 可以重名（`packages/storage/repositories/member-instances.ts:1-10`）。

写入口是 `put`（`:57`）与 `commitTransition`（`:171`），另有 `delete`（`:254`）。真实成员创建走的是
provisioning coordinator 的 `ensureMemberRecord`，它在记录不存在时调用 `memberInstances.put`，记录
存在且 child 相同则跳过，child 不同则响亮冲突（`packages/storage/provisioning/coordinator.ts:515-541`）。

读入口是 `get`（`:88`）与 `list`（`:103`）。生命周期由生命周期状态机约束，`commitTransition` 带
`expectedActivityVersion` 与 `from` 双重前置条件，成功后 `activityVersion` 恰好加一，`lifecycle`
变成 `to`（`packages/storage/repositories/member-instances.ts:171-239`）。

### 2.4 `session_bindings`

存 session 与 kind 的耐久绑定，键是 session id，一个 session 一行
（`packages/storage/repositories/session-bindings.ts:1-10`）。

kind 是封闭三值：`ordinary`、`team-root`、`team-member`；`team-member` 行额外携带 root session id
与 instance id（`packages/storage/repositories/session-bindings.ts:5-9`）。这行就是"成员子会话属于某个
team"的耐久记录，Team mode 没有 Team SessionEvents 可依赖
（`packages/storage/repositories/session-bindings.ts:8-10`）。

写入口是 `put`（`:60`），读入口是 `get`（`:104`）与 `listByKind`（`:121`），删除是 `delete`（`:142`）。
生命周期是"绑定一次"：同一个 session 重复绑定 `team-member` 会以 `SESSION_ALREADY_BOUND` 失败，换
kind 重复绑定是表级 `session-already-bound` 问题
（`packages/storage/repositories/session-bindings.ts:11-17`）。

### 2.5 `overrides`

存治理覆盖，键是规范身份键 `governanceOverrideKey({kind, recordId, scope, rootSessionId, instanceId?})`
（`packages/storage/repositories/overrides.ts:1-10`）。

它刻意把四种状态分开：autonomy-overlay 的 team 作用域与 instance 作用域、human-override 的 team
作用域与 instance 作用域。`origin` 对 autonomy-overlay 必填、对 human-override 禁止，从字段层面杜绝
"代理行为伪装成人覆盖"这类不可追溯补丁（`packages/storage/schema/override.ts:1-31`）。

写入口是 `put`（`:47`），读入口是 `get`（`:82`）与 `list`（`:92`），删除是 `delete`（`:113`）。生产写入
经 runtime 端口落到治理服务，`overrides.put` 的端口在
`packages/runtime/src/plugin/vnext/root.ts:4626`，治理侧的写入与墓碑在
`packages/runtime/governance/service.ts:395` 与 `:477`。

### 2.6 `compatibility`

存环境兼容性状态，键是 root session id，一行一个 team
（`packages/storage/repositories/compatibility.ts:1-40`）。

写入口是 `put`（`:46`）与 `replaceIfGeneration`（`:132`）。后者是条件写：`expectedGeneration` 为 0
表示"调用方读到的就是没有行"，属于冷创建；非零表示热更新，行已前进则报
`stale-generation-compatibility-state`（`packages/storage/repositories/compatibility.ts:118-150`）。

读入口是 `get`（`:200`）与 `list`（`:217`），删除是 `delete`（`:237`）。生命周期里有一个已披露的残余：
seam 层没有条件创建原语，所以"冷创建"在并发下可能被另一个创建者占位；这个残余以 `CORE_SEAM_BLOCKER`
的名义写在文件里，并没有被 enact（`packages/storage/repositories/compatibility.ts:100-118`）。

### 2.7 `operations`

存操作日志行，键是 operation id，只追加、不删除
（`packages/storage/repositories/operations.ts:1-17`）。

写入口是 `put`（`:53`），读入口是 `get`（`:99`）与 `list`（`:113`）。生产写入者只有 journal 引擎
（`packages/storage/operations/journal.ts:80`）；表级冲突语义由 repository 固定：终态行不可变，同字节
重放是幂等空操作，非终态行重放必须同 `idempotencyKey` 且 generation 严格增大
（`packages/storage/repositories/operations.ts:1-17`）。

生命周期因此是单向的：`PREPARED` 可以被重放修复，`COMMITTED` 与 `FAILED` 一旦落盘就不再改写
（`packages/storage/repositories/operations.ts:1-17`）。`FAILED` 行必须带 `failureDiagnostic`，非
`FAILED` 行禁止携带该字段（`packages/storage/schema/operation.ts:170-181`）。

### 2.8 `ledger`

存只追加的事实账本，键是序号的字符串形式，没有删除
（`packages/storage/repositories/ledger.ts:1-9`）。事实类型必须闭合登记进 `FACT_TYPE_CATEGORY`（`packages/runtime/src/plugin/projection-source.ts:323` 起的映射表；未登记即 fail-closed，`:887-893` 在投影折叠上抛 `LEDGER_CATEGORY_UNKNOWN`）：冻结类别是八类固定顺序 team / member / lifecycle / message / control / policy / compatibility / progress，`control-request-abandoned` 归入第 5 位 `control`（`packages/contracts/src/projection/states.ts:224-240`，`:234` = `control`；运行时映射 `packages/runtime/src/plugin/projection-source.ts:344`），不是第九类。宿主侧与客户端映射表必须同批登记（`packages/client/src/model/ledger-adapter.ts:89-127`，`:111` = `control`）。

写入口是 `allocateSequence`（`:89`）、`put`（`:139`）与 `putPreTeam`（`:162`）。
`put` 与 `putPreTeam` 都落到私有的 `putEntry`（`:167`）。序号分配用 seam 的原子 `update`，计数器行不
存在时用相同字节的幂等 `put` 引导，只有自增这一步不幂等并因此被写链串行化
（`packages/storage/repositories/ledger.ts:9-20`）。

读入口是 `get`（`:225`）、`list`（`:241`）、`gaps`（`:257`）、`entryCount`（`:276`）。journal 用
`list()` 线性扫描找某个 operation 的事实（`packages/storage/operations/journal.ts:131-136`），
`lastApplied()` 也是在账本上取本 team 最大序号（`packages/storage/operations/journal.ts:486-496`）。

生命周期允许缺口：`putEntry` 只要求序号不大于计数器，不要求连续；计数器已增、条目未落盘的崩溃会留下
一个缺口，后续写入可以填上（`packages/storage/repositories/ledger.ts:5-9`）。事实落盘后，同一写链上
再把 `team_sessions.generation` 推进一格（`packages/storage/repositories/ledger.ts:22-30`、`:214`）。

### 2.9 `blueprint_registry`

存冻结的 Blueprint 快照身份，schema v2 新增，键是 `blueprintId@revision`
（`packages/storage/repositories/blueprint-registry.ts:1-13`）。

写入口只有一个 `freeze`（`:80`），读入口是 `get`（`:130`）与 `list`（`:139`）。没有 update、没有
delete、没有 unfreeze、没有 replace；能改行的基元刻意不暴露
（`packages/storage/repositories/blueprint-registry.ts:5-12`）。

生命周期是"一次冻结，终身不变"：同一身份同内容哈希是幂等空操作，同身份不同哈希是响亮失败；新 revision
是新行，绝不重写旧行（`packages/storage/repositories/blueprint-registry.ts:12-22`）。runtime 侧读取该
注册表的端口在 `packages/runtime/src/plugin/host.ts:2283`。

### 2.10 `permission_overlays`

本节与 §3 的权限断言只到形状层：行的形状来自 **Alpha.3 动态权限治理代的 PR1**
（`packages/storage/schema/permission-overlay.ts:1-6` 自述 “Alpha.3 Dynamic Permission Governance, PR1
PermissionOverlay Foundation”；`packages/storage/schema/stores.ts:85` 同样写 “Alpha.3 PR1”），语义层仍是 20260829 冻结架构；执行面的权限
判定不在本文范围，代际框架见 `docs/design/CANON.md:91-105`。

存权限覆盖的完整快照，按身份与 generation 追加；它是十张表里的第十张，也是 `TEAM_DOMAIN_ADDITIVE_STORES` 里唯一的表
（`packages/storage/schema/stores.ts:84-98`）。

行结构是身份、状态、元数据、来源四段，外加两个机械字段 `schemaVersion` 与 `snapshotId`；`snapshotId`
由身份与 generation 派生，不允许调用方提供（`packages/storage/schema/permission-overlay.ts:1-27`）。

写入口是 `append`（`packages/storage/repositories/permission-overlays.ts:156`），读入口是 `latest`
（`:175`）、`history`（`:191`）、`at`（`:205`）。`latest` 直接取最高 generation 那行，`history` 只用于
审计、按 generation 升序，`at` 读指定代（`packages/storage/repositories/permission-overlays.ts:168-207`）。

生命周期是"只追加、只增代"：同字节重放幂等，绝不覆盖、绝不删除；generation 1 必须
`previousSnapshotId = null`，后续代必须链到前驱。三张 CAS 失败表分别是
`generation-conflict`、`previous-snapshot-id-mismatch`、`predecessor-not-durable`
（`packages/storage/repositories/permission-overlays.ts:1-70`、`packages/storage/schema/permission-overlay.ts:442-451`）。

存储层在这里只做结构校验，不判断调用者是谁、有没有权限变更 envelope、规则是收紧还是放宽；语义拒绝
属于治理变更 authority（`packages/storage/schema/permission-overlay.ts:42-60`）。

## 3 第十张表加入时版本没有升

### 3.1 事实

`permission_overlays` 的常量定义在 `packages/storage/schema/stores.ts:92`，被列入追加表数组
`:95`，并进入十表清单 `:98`。与此同时 `TEAM_DOMAIN_SCHEMA_VERSION` 仍然是 2
（`packages/storage/schema/stores.ts:61`），受支持集合仍然是 `[2]`（`:64`）。表的模块头把原因写成
上游语义："同版本加表是追加式的"（`packages/storage/schema/stores.ts:15-27`）。

版本策略文件把这个判断提炼成一句规则："A new STORE is not a new VERSION"
（`packages/storage/schema/version-policy.ts:38-46`）。

### 3.2 迁移后果：没有迁移

因为版本号没变，这次加表不触发任何版本迁移路径；策略层本来就没有内建迁移
（`packages/storage/schema/version-policy.ts:28-36`）。旧介质带着 v2 戳，在新代码下仍按 v2 打开
（`packages/storage/schema/stores.ts:53-59`）。

打开旧介质时唯一发生的事情是给这张新表补一行存储层 2 戳，且只在新表零行、基线九戳齐全时发生
（`packages/storage/repositories/team-domain.ts:199-214`）。这段代码自己声明：没有版本变化，没有任何行
被读取、改写或删除（`packages/storage/repositories/team-domain.ts:28-30`）。所以"迁移"在这条路径上
不存在，存在的只有"补戳"。

### 3.3 兼容后果：旧介质读出来是什么

旧介质打开后，`permission_overlays` 表由后端在同一个版本内初始化为空表，并得到一行戳
（`packages/storage/schema/stores.ts:84-90`）。对读路径而言，这个身份就是"还没有快照"：`latest`
返回 `undefined`（`packages/storage/repositories/permission-overlays.ts:175-189`），remote 契约里覆盖槽
的 generation 允许为 `null`，含义正是"不存在覆盖代"（`packages/remote/src/contracts/types.ts:510-518`）。

兼容性的硬边界在"有行无戳"：如果表里已经有行却没有存储层 2 戳，打开按损坏拒绝，问题名
`rows-without-stamp`，写入为零（`packages/storage/repositories/team-domain.ts:245-253`）。这条规则把
"旧介质"和"被塞过内容的介质"分开。

反向不成立：v1 介质不会因为这次加表变得可打开。v1 在 v2 下仍是
`SCHEMA_VERSION_MISMATCH`，仍然没有迁移（`packages/storage/schema/stores.ts:53-59`）。

## 4 操作日志：PREPARED 与 COMMITTED

### 4.1 PREPARED 的确切含义

`PREPARED` 是"这次操作的意图已经耐久，但效果不保证已经发生"。journal 的头部把协议写成四步：
`PREPARED operation → idempotent effects → ledger fact → COMMITTED`
（`packages/storage/operations/journal.ts:8`）。

写入 PREPARED 行的动作在 `prepareInternal`：不存在则 `put` 一行，`phase` 为 `PREPARED`，
generation 为 1；已存在则原样返回，不写、不增代（`packages/storage/operations/journal.ts:249-275`）。
如果请求带了 child session id，就把它记在行上，这一步是一次 generation 递增
（`packages/storage/operations/journal.ts:278-300`）。

在 provisioning 里，PREPARED 行就是 `ALLOCATED` 这个阶段的耐久占位，child id 一旦记上就是
`CHILD_SESSION_CREATED` 的耐久标记（`packages/storage/provisioning/coordinator.ts:12-21`）。

### 4.2 COMMITTED 的确切含义

`COMMITTED` 是"效果已经按声明顺序跑过、账本事实已经耐久、终态行已经落盘"。实现顺序在
`applyPhase`：先按声明顺序逐个 apply 效果，再在没有事实时分配序号并 `ledger.put`，最后 `put` 一行
`phase: COMMITTED`、generation 加一（`packages/storage/operations/journal.ts:325-362`）。

写入 COMMITTED 的那个提交点覆盖三件事：效果走过、事实在账本里、日志行是终态。但三件事分开看时，
只有日志行是判定入口；事后 drive 一个已终态的行时不再核对事实是否存在——终态行被原样当成结果返回
（`packages/storage/operations/journal.ts:381-387`），结果里的 `ledgerSequence` 因此允许是 `undefined`
（`packages/storage/operations/journal.ts:307-317`）。

`FAILED` 是另一条终态。它由 `fail()` 写入，带诊断，generation 加一
（`packages/storage/operations/journal.ts:436-457`）。终态集合是 COMMITTED 加 FAILED
（`packages/storage/schema/operation.ts:61-64`）。

### 4.3 崩溃恢复如何判定

判定入口是日志行的 `phase`，不是外部状态。`execute` 先读行：存在就校验 CAS、校验请求身份、校验事实
是否属于本 team，然后按 phase 走——终态直接返回耐久结果，非终态进入 `applyPhase`
（`packages/storage/operations/journal.ts:396-421`）。`drive` 只接受已存在的行，不存在就报
`operation-not-found`（`packages/storage/operations/journal.ts:425-431`）。

`applyPhase` 自身是幂等的：每个效果的 `apply` 返回 `applied` 或 `skipped`；事实先查后写；行写入用
generation + 1（`packages/storage/operations/journal.ts:325-362`）。所以"从任意崩溃点重放同一个
operation"会收敛到同一个耐久结果，这是头注释声明的唯一恢复策略
（`packages/storage/operations/journal.ts:8-18`）。

在 provisioning 层，阶段不是单独一行状态，而是从耐久状态反推：`COMMITTED` 且账本事实存在才是
INSTANCE_COMMITTED；没有 child id 是 ALLOCATED；有 child id 且绑定匹配是 CHILD_BOUND，否则是
CHILD_SESSION_CREATED（`packages/storage/provisioning/coordinator.ts:320-340`）。重入时每个阶段先补前置阶段，已有耐久标记
就跳过，外部效果已经完成就绝不重复调用适配器
（`packages/storage/provisioning/coordinator.ts:38-45`）。

### 4.4 只前滚不后滚

journal 引擎执行零删除：旁路行永不回滚，只向前和解；外部已创建但域写入没落地的子会话，靠"日志里没有
它"被诊断为孤儿（`packages/storage/operations/journal.ts:14-18`）。

这条语义的代价写在账本层：序号可以留缺口，条目落盘不要求连续
（`packages/storage/repositories/ledger.ts:5-9`）。前滚能容忍缺口，因为它按 operation id 找事实，而不是
按连续性推断完成（`packages/storage/operations/journal.ts:131-136`）。

需要区分另一套机制：首次建队失败时，boot 路径会删掉这次尝试刚铸出的行，包括成员、兼容性、绑定与
team 行（`packages/runtime/src/plugin/vnext/root.ts:6345-6356`）。这是带前置条件的补偿删除，条件是这些
行在本次尝试前并不存在，它不属于 journal 的回滚，也不改变"日志只前滚"的结论。

## 5 generation 与 CAS

### 5.1 同名不同物：至少五种代/版本载体

树里至少五套"代/版本"语义，含义各不相同，不能合并。

第一处是日志行自己的记录代：`OperationRecord.generation` 从 1 开始，重放必须严格增大
（`packages/storage/schema/operation.ts:111-112`、`packages/storage/repositories/operations.ts:9-15`）。

第二处是 TeamSession 的耐久代：`team_sessions.generation`，被读状态层当作"耐久 generation 载体"
（`packages/runtime/src/plugin/team-read-state.ts:140-160`）。

第三处是权限覆盖快照的代：`metadata.generation`，最高代即当前权威，历史代只审计
（`packages/storage/schema/permission-overlay.ts:8-10`、`packages/storage/repositories/permission-overlays.ts:168-189`）。

第四处是远端投影的整投影代：`RemoteProjectionValue.generation` 单调递增，v6 里另外命名一个恒等于它的
`durableGeneration`，并明确 `liveToken` 不折进耐久代
（`packages/remote/src/contracts/types.ts:86-87`、`:105-112`）。

第五处是 MemberInstance 的 `activityVersion`：它是 CAS 版本，不是 generation，`commitTransition`
按它做条件写（`packages/storage/repositories/member-instances.ts:171-232`）。兼容性状态也有自己的
generation 线（`packages/storage/repositories/compatibility.ts:118-150`）。

### 5.2 `team_sessions.generation` 是滞后容错的耐久戳

这一代的写入顺序是"状态先耐久、戳后推进"，而不是反过来。ledger repository 在事实耐久写入之后，用同一
条 `team_domain` 写链把 `team_sessions.generation` 加一
（`packages/storage/repositories/ledger.ts:22-30`、`:214`）。

代码接受一个崩溃窗口：事实已经耐久、戳还没推进，滞后恰好一次变化，下一次变更时补上；戳先行的顺序被
明确禁止（`packages/storage/repositories/ledger.ts:22-30`）。唯一例外是建队之前的需求事实
`putPreTeam`：那时还没有 team 行可推，记录落盘时自带新代，下一条绑定后的事实再把戳补齐
（`packages/storage/repositories/ledger.ts:30-34`）。

### 5.3 CAS 失败意味着什么

日志层的 CAS 是 `expectedGeneration` 对日志行代的比较。`expectedGeneration: 0` 表示"期望行不存在"，
缺行正好满足；不匹配就报 `RECORD_INVALID`，问题名 `STALE_GENERATION`，错误文本写明期望值与实际值
（`packages/storage/operations/journal.ts:163-168`、`:238-245`）。

CAS 失败的含义是"调用方基于的耐久状态已经过时"，不是"操作非法"。`verifyGeneration` 的函数体只抛出
`staleGeneration` 错误，不写任何行；调用方要重新读行再决定（`packages/storage/operations/journal.ts:238-245`）。

成员层的 CAS 是同构的：`commitTransition` 比较 `expectedActivityVersion` 与 `from` 状态，不匹配报
`RECORD_DUPLICATE`，问题名 `cas-mismatch`（`packages/storage/repositories/member-instances.ts:171-232`）。
兼容性层的 CAS 在行已前进时报 `stale-generation-compatibility-state`
（`packages/storage/repositories/compatibility.ts:118-131`）。

权限覆盖层的 CAS 失败被治理服务翻译成类型化的 `GENERATION_CONFLICT`，调用方看不到原始存储错误
（`packages/runtime/governance/service.ts:1334-1385`）。

### 5.4 缓存失效如何使用 generation

权限判定面把"行"和"规则视图"分开：每次调用都重新读耐久行，解析后的规则视图按这一代的 generation
缓存（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:24-29`）。

注释给了理由：一次变更会推进覆盖代的 generation，若缓存键是别的东西（包括绑定的编译 revision），就会
继续提供变更前的规则；按"本次调用读到的 generation"作键则不可能过期，因为后续变更产生的是缓存从未见过
的代（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:26-29`）。覆盖缓存的展开见[第 25 篇](25-single-call-permission.md)；本文只给存储侧的依据：
缓存的对象是不可变快照的解析结果，失效的判据是代，而不是时间或绑定 revision。

同一个模式在别处换了载体：远端投影只在代严格更新时应用，重复、过期、异域各有判定
（`packages/remote/src/push/generation.ts:63-80`）；读状态把耐久代暴露给客户端作新鲜度身份
（`packages/runtime/src/plugin/team-read-state.ts:203`、`:228`）。

兼容性准入则不用缓存判新旧，而是每次读实时事实，再决定耐久代是否可信：缺失或指纹过期的行一律不信任，
在冻结触发器下就地重探（`packages/runtime/compatibility/authority.ts:11-24`）。这就是"缓存失效"与
"权威判定"两种用法的分界。

### 5.5 读不到载体时失败关闭

读状态层要求 TeamSession 的耐久行必须存在，因为它是 generation 载体；行缺失直接失败关闭，错误文本
写明"声称的 team 归属没有它的 generation 载体"
（`packages/runtime/src/plugin/team-read-state.ts:140-160`）。

`advanceGeneration` 对缺失行同样响亮：它走 seam 的 `missing-key`，以 `SEAM_FAILURE` 失败
（`packages/storage/repositories/team-sessions.ts:117-148`）。兼容性状态的热更新若行已消失，也按同一
个 seam 契约失败（`packages/storage/repositories/compatibility.ts:118-131`）。

失败关闭在这里的具体含义是：没有载体就不推断代，不把"读不到"当成"没变化"。

### 5.6 进程内缓存与 cold-safe 重建

进程内的 registry / activation / pending / progress 四类 Map 只是缓存，不是权威：权威始终是 `TeamDomain` 的耐久行。耐久权威只有一处，所以授权事实不另建账本：`consumeOnce()` 同步预留 Grant ID，PA↔Control 身份桥接只有一个权威，`requestToken` 不是耐久事实、跨重启按 `turn/step/callId` 关联（`docs/plans/memo/ute-p0-20261121/08-CENTRE-COMPOSITION.md:42-46`）；backend restart 之后，Team-managed Session 的写所有权不交给普通 `SessionController` 抢占，恢复只走 Team 自己的 `team.ensureRootLive` 路径（`docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:3-14`）。
因此每类缓存都必须声明 cold-safe 重建：冷启动从耐久行重算，读不到即按 §5.5 失败关闭，不得沿用上一进程的内存快照。
legacy member 原语不搬进现行世代，其缓存形态一并排除（`docs/migration/reuse-map.md:159-160`）。

## 6 权威文件的存储机制

### 6.1 指针与不可变快照

当前执行权威不在代码里，而在两个文件对象的组合上。指针是
`dev/engineering/current-authority.json`，恰好两个键：`{snapshot_version, content_digest}`
（`dev/engineering/README.md:33-34`、`scripts/current-authority.mjs:32-34`）。第三个键被当作"夹带了
第二个权威"拒绝（`scripts/current-authority.mjs:88`）。

指针解析到 `dev/engineering/authority-snapshots/<version>.json` 的不可变快照
（`dev/engineering/README.md:34-35`）。快照里承载当前合同的六个字段：`phase_id`、`active_plan`、
`backlog`、`matrix`、`baseline`、`baseline_collected`
（`dev/engineering/authority-snapshots/as20261109r1.json:1`、`dev/engineering/authority-snapshot.schema.json:78`）。

"不可变"有文件级实现，不只是约定：publisher 以 `O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW` 打开目标，目标
必须不存在；位置边界检查同样要求 mustBeAbsent，写入的是规范字节加一个换行
（`scripts/publish-authority.mjs:108-115`）。已存在的版本一律拒绝，不覆盖。

快照自身有内容摘要。摘要规则是 F0 规范：UTF-8 无 BOM、键按码点递归排序、数组保序、紧凑分隔符、
被摘要对象移除 `content_digest` 键、`published_utc` 参与摘要；磁盘文件字节的哈希不是这个摘要，也不得
当作它使用（`scripts/authority-snapshot.mjs:11-20`）。

当前指针的值是 `snapshot_version: as20261109r1` 与
`content_digest: sha256:d85fdc1a…a398b3`，两份文件里的值一致
（`dev/engineering/authority-snapshots/as20261109r1.json:1`、`dev/engineering/current-authority.json:1`）。

### 6.2 三个角色，三种唯一职责

publisher 的唯一职责是追加一份新快照。它只有 check 与 publish 两个模式，没有改指针的模式；写入位置
只有快照目录（`scripts/publish-authority.mjs:5-8`、`:27`）。

switch-authority 的唯一职责是移动指针。它不写快照、不写 registry、不写派生视图
（`scripts/switch-authority.mjs:8-9`）。它的五步事务是：按旧指针字节摘要（或"确实不存在"）做前置条件、
写入前解析并校验目标快照、同目录临时文件加 fsync 加 rename 的原子替换、重读校验、失败时精确恢复旧字节
或恢复为不存在（`scripts/switch-authority.mjs:10-24`）。前置条件不满足时"零字节被触碰"
（`scripts/switch-authority.mjs:11-13`）。

current-authority 的唯一职责是读。它是纯读加载器，默认路径三态（`POINTER` / `ABSENT` / `INVALID`）
+ 显式 override 的 `CANDIDATE` 一态（`scripts/current-authority.mjs:119-126`）；每个消费者
都只经它读（`dev/engineering/README.md:38-41`、`scripts/current-authority.mjs:13-19`）。

### 6.3 失败姿态：关闭，不回退

publisher 的失败姿态是"拒绝且不写"。目标已存在、位置边界不合、摘要或形状不符，都在写入前失败
（`scripts/publish-authority.mjs:108-115`）。它不修补旧快照，也不改指针来"让状态一致"。

switch-authority 的失败姿态是"精确恢复，恢复失败最响"。任何在第 3 步及之后的失败都要把旧字节原子写回并
按摘要校验，或恢复为不存在；恢复结果会被打印，恢复失败是这个工具最严重的失败
（`scripts/switch-authority.mjs:22-24`）。替换已存在的指针时，目标必须是常规文件且硬链接数为 1，符号
链接与硬链接一律拒绝、不跟随、不穿越（`scripts/switch-authority.mjs:17-19`、`:103`）。

loader 的失败姿态是"present-but-invalid 即红，绝不回退"。指针存在但非法时永远失败关闭；ABSENT 只在
切换前、且 graph 块仍存在时合法，切换后的消费者把"无块且无指针"判红
（`scripts/current-authority.mjs:13-19`、`:115-118`）。`graph.yaml` 与 `current-state.json` 永远不被
当作回退来源（`scripts/current-authority.mjs:115-118`）。

指针与旧 graph 块并存被命名为 `TWO_CURRENT_AUTHORITY`，每个 gate 共享同一个判定函数
（`scripts/current-authority.mjs:60-63`、`dev/engineering/README.md:41-43`）。这条判定不是"优先选一个"，
而是"两个当前同时存在就是红"。

## 7 真实写路径

### 7.1 成员记录的耐久写入在 coordinator

生产路径上，成员记录的写入发生在 `packages/storage/provisioning/coordinator.ts:522` 的
`ensureMemberRecord`：先读，同 child 则跳过，不同 child 则响亮冲突，不存在则
`memberInstances.put`，lifecycle 为 `CREATED`，`activityVersion` 为 1
（`packages/storage/provisioning/coordinator.ts:515-545`）。

这条路径的顺序是耐久协议的一部分：PREPARED 行（ALLOCATED）先落，外部创建子会话，child id 记到行上
（CHILD_SESSION_CREATED），成员记录与绑定落盘（CHILD_BOUND），最后 journal 终态（INSTANCE_COMMITTED）
（`packages/storage/provisioning/coordinator.ts:12-27`）。

runtime 的激活提供者是这个协议的唯一入口：没有行就走完整顺序，有 PREPARED 行就经 coordinator 前滚，
有 COMMITTED 行就按重放返回，有 FAILED 行就响亮报 `OPERATION_FAILED` 并要求新 token
（`packages/runtime/activation/provider.ts:1-36`、`:559-567`、`:605`）。

### 7.2 `roster.createMemberInstance` 没有生产调用者

`packages/domain/member/src/roster.ts:140` 的 `createMemberInstance` 是纯函数：校验输入、拒绝 leader
id、做 team 内 instance id 唯一性检查、做子会话全局唯一性检查，然后调用
`createMemberInstanceRecord` 造一条 CREATED 记录；它不做任何 I/O
（`packages/domain/member/src/roster.ts:140-199`）。

在 `packages/` 下检索该符号的调用点，除了 `packages/domain/member/src/index.ts:48` 的再导出，只有
testkit 的场景构造与测试目录（`packages/testkit/domain/src/scenario.ts:25`、`:155`），另有两处非调用提及
（`packages/testkit/domain/src/import-graph.ts:69` 的 marker、`packages/domain/member/src/workspace.ts:34`
的注释）；生产代码里没有调用者。这是实现事实，不是设计缺口：耐久写入的真实入口是
上面那条 coordinator 路径（`packages/storage/provisioning/coordinator.ts:522`）。两条路径的关系与
`createMemberInstance` 在领域层的定位，见[第 40 篇](40-implementation-status.md)。

### 7.3 生产状态落在宿主自己的 Home 下的插件命名空间

**维护线**：团队的生产状态写入**宿主自己 Home 下的插件私有数据命名空间** `<home>/team-state/agent-state/<realmId>/`，`<home>` 由宿主公开解析器给出——configured ?? `$DSH_HOME` ?? `~/.dsh`，未设 env 时答案即 `defaultDshHome()` 的 `~/.dsh`；团队不另立 `STATE_HOME`，不改既有布局、不迁移（`docs/plans/memo/unified-baseline-alpha5-20261025/state-home/PRODUCTION-HOME-DESIGN.md:16`、`:79-82`，2026-10-31）。**出处/依据**：方向原则由 owner 裁决「正式 Agent State 持久化于 DSH 受信任正式 Home 下之独立插件数据命名空间；测试 World 独立 Home，绝不触真实 DSH 数据」（`docs/plans/memo/unified-baseline-alpha5-20261025/gates/USER-RULING-20261029B.md:8`，2026-10-29），关闭门与六场景实测登记在 `docs/plans/memo/unified-baseline-alpha5-20261025/gates/GATE-LEDGER.md:116`（2026-10-30，状态 CLOSED：默认正式 Home、显式 Home、World 隔离、重启恢复、非法路径拒绝、持久化读回六项各指到已合并记录）；测试侧的对照是 `docs/design/11-gate-and-verdict-law.md:58` 的 choke-point 定律——`teamToolPlane.testHomeGuard` 在生产缺省关闭，每个测试 WorldFactory 在设置 `agentStateEnabled` 的同一个 row-config choke point 置 true，未设/空白 env 判 `AGENT_STATE_STORE_HOME_MISSING`、解析到操作者真实 `~/.dsh` 及以下判 `AGENT_STATE_STORE_HOME_INVALID`（`PRODUCTION-HOME-DESIGN.md:89-99`）。**被取代版本**：「生产永久拒绝 Agent State」——该方向被同一条裁决逐字否掉「'生产永久拒绝 Agent State'不是 Alpha.5 终态」（`USER-RULING-20261029B.md:8`）；本篇与设计集全卷此前都没有这一格的生产侧陈述，`11-gate-and-verdict-law.md:58` 只写测试侧定律。重构线保持宿主 Home 归属，旧状态目录停用。新版只认 `<home>/dsh-team-v040/`，完整识别规则见 31 §6。

## 8 汇总表

下表只重复前文已给出的锚点，不引入新事实；行的清单顺序见
`packages/storage/schema/stores.ts:98`，每行依据都在 §2 对应小节。

| 表 | 写入口 | 读入口 | 不变量 |
| --- | --- | --- | --- |
| `schema_meta` | 建域盖章；追加表补戳 | 打开时 `verifyStamps` | 基线戳只核不补；有行无戳即损坏 |
| `team_sessions` | `put`/`advanceGeneration`/`rebindBlueprint` | `get`/`list`/读状态 | 一 team 一行；代单调，缺行响亮失败 |
| `member_instances` | `put`/`commitTransition` | `get`/`list` | team 内 id 唯一；CAS 版本加一 |
| `session_bindings` | `put` | `get`/`listByKind` | 一个 session 绑定一次 |
| `overrides` | `put` | `get`/`list` | origin 与 kind、scope 交叉约束 |
| `compatibility` | `put`/`replaceIfGeneration` | `get`/`list` | 条件写；冷创建无 seam 原语 |
| `operations` | journal 的 `put` | `get`/`list` | 终态不可变；非终态代严格增大 |
| `ledger` | `allocateSequence`/`put`/`putPreTeam` | `get`/`list`/`gaps` | 只追加；允许序号缺口 |
| `blueprint_registry` | `freeze` | `get`/`list` | 冻结即终身；新 revision 是新行 |
| `permission_overlays` | `append` | `latest`/`history`/`at` | 只追加；最高代即当前权威 |

## 证据边界

- 路径差异一：`packages/storage/src/schema/stores.ts` 不存在；`packages/storage/src/` 下只有
  `index.ts`，`packages/storage/schema/stores.ts` 才是真实文件。本文的十表与 v2 断言一律指向它，
  版本常量与表清单均在该文件
  （`packages/storage/schema/stores.ts:42`、`:61`、`:92`）。
- 路径差异二：`packages/runtime/src/roster.ts` 不存在。`createMemberInstance` 的真实位置是
  `packages/domain/member/src/roster.ts:140`；coordinator 的真实位置是
  `packages/storage/provisioning/coordinator.ts:522`。
- "十张表"按 seam 表清单计数，包含 `schema_meta` 与 `blueprint_registry`
  （`packages/storage/schema/stores.ts:98`）。若把 `schema_meta` 视为元数据而非业务表，业务表是九张；
  本文采用 seam 的十张口径。
- `permission_overlays` 一节只陈述加入方式与既有读法，不预测未来是否升版本、是否迁移、是否改变旧介质
  的读取行为。文中给出的"旧介质读出空表 / `undefined` / `null` 代"都来自当前读路径代码
  （`packages/storage/repositories/permission-overlays.ts:175-189`、
  `packages/remote/src/contracts/types.ts:510-518`）。
- journal 的"COMMITTED 不核对事实是否存在"来自 `driveRow` 的终态短路
  （`packages/storage/operations/journal.ts:381-387`），结果里的 `ledgerSequence` 因此允许是 `undefined`
（`packages/storage/operations/journal.ts:307-317`）。本文只写这个实现事实，不评价它是否应改。
- 首次建队失败的补偿删除被单独标注为另一套机制（`packages/runtime/src/plugin/vnext/root.ts:6345-6356`），
  不与 journal 的"零删除"合并叙述；两者的边界是"日志行"与"本次尝试刚铸出的行"。
- 权威文件一节只写指针、快照、三个脚本的存储与失败机制。六个字段的语义、权威序与代际叙事不在本文
  展开，分工见[第 00 篇](00-authority-and-generations.md)。
- 本文对第 25 篇只以篇号指路，不引用其结论。所有关于缓存
  失效与权威序的事实陈述都来自代码锚点（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:24-29`、
  `packages/runtime/compatibility/authority.ts:11-24`）。
- 本文未逐一核对 `packages/storage/dist/` 的编译产物与源码是否同步；所有锚点都指向 `packages/` 下的
  源文件。`packages/contracts/dist/` 仅在检索调用者时被 grep 命中，未作为任何断言的依据。
- 本卷不引用任何其它检出或任务工作树；全部锚点相对仓库根，行号按 `CANON.md` §8 的行号快照生效。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **打开团队不得静默把根会话收养进工作区**。**当前裁决**：会话所有权冲突**不得**被静默接管——「打开时顺手把它登记进工作区」这条捷径违反「永不静默收养」纪律，因此**不在打开侧修**；需要登记就必须是一次**显式**动作，冲突未解时如实呈现为待办而不是当作已修复。**出处/依据**：`docs/trial/TRIAL-REPORT.md:52`（该条同时推翻了自己早先「产品路径会带工作区」的自辩，见同页勘误与 `:360`）。**被取代版本**：无——设计集全卷此前没有这条纪律的陈述句；它只存在于试用报告与证据里，缺席会让后续实现合规地把「打开时顺手收养」当修复方案。

- **已处置成员的保留历史不含关于它的提案，审计面必须显式披露该缺口**。**当前裁决**：提案不通过事实寻址键归属，因此一个已处置成员保留下来的历史**会漏掉关于它的提案**；这不是待修的一致性问题，而是必须在治理/审计面的 UI 契约里**明确写出**的披露义务——不得让读者自行推断「历史是完整的」。**出处/依据**：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:942`（A5-20），披露义务复述于 `:944`。**被取代版本**：无——`docs/design/28-persistence-and-authority.md:180` 只闭合登记八类事实类型，`docs/design/26-lifecycle-and-control.md:55` 只说处置后历史仍可读，`docs/design/29-remote-and-ui.md:307` 只把「删除已处置成员的历史」列为非目标；三处都没有这条**缺口披露**义务。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 重复归属是完整性失败

同一 child session 被两条或更多 member 记录同时 claim 属于完整性失败，归属读取必须以具名的归属冲突失败关闭，不得按 root 顺序命中第一条就当作成功返回。

该判定在缺 binding 的降级扫描路径上同样成立：零命中才是普通会话/无团队，恰好一命中才是成员归属，多命中必须报冲突而不是在命中项里挑一个。把重复归属静默降级为「无团队」或降级为「任一命中结果」，都是让损坏数据看起来像正常归属，两者同属违约。

出处：docs/plans/finished/PR35_phase2_followup_fix_guide.md:693、:707-709

被取代：无

覆盖：55#185、55#192

### G.2 live 令牌的取值口径与确定性

live 观测令牌的映射与既有 token 语义逐字等价——成员 live 活动非空时取该实例当时的驻留取值，活动为空时取 `absent`；令牌只由 `instanceId` 与该驻留取值确定性派生，不读 `lastActivityAt`、`generatedAt` 或任何时钟字段，同一份快照必须给出同一个令牌。

映射里出现第三种取值，或把缺失活动映射成 `absent` 之外的任何东西，都是改写了 token 语义而不是重算它。令牌是快照的身份而不是时钟的函数：读时钟会让一份未变化的 live 快照产出新令牌，从而伪造出一次变化。

出处：docs/plans/finished/PR35_second_followup_fix_guide.md:337-345、:356-362

被取代：无

覆盖：56#86、56#91

### G.3 live 视图修订只随可观察 live 变化推进

live 视图的修订号只在可观察 live 事实发生变化时推进，不得以墙上时钟、`lastActivityAt` 或投影生成时间推导；live 快照按目标 team root 取，同一个实例身份属于不同团队时不得共享或串用同一份 live 数据。

可观察变化的判据是按键 `(teamSessionId, instanceId)` 标识的驻留类 live 字段本身发生改变；一轮读取里字段原样未动，修订号就不推进。为读得快而把多个团队的 live 数据合并成一份缓存视图，直接违反按 root 取快照这一条。

出处：docs/plans/finished/dsh-agent-team-repair-guide-20260927.md:440、:449

被取代：无

覆盖：75#127

### G.4 治理覆盖的重置是墓碑或整槽重发

治理覆盖的重置不物理删除当前生效行，而是写入更高代际的整槽重发或墓碑行，使被重置的取值失去当前权威而历史仍可审计；重置后当前权威必须确定地落在一条行上，不依赖读取顺序。

删除当前行会让审计面直接丢掉「曾经生效过什么」，因此删除不是重置的合法实现形态。墓碑与整槽重发都以新增代承载否定，被否定的旧代一律保留。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:113-115

被取代：无

覆盖：71#38

### G.5 治理与运行状态的四态分离

所有动态治理状态与运行状态显式区分四态——`committed`（耐久权威已写入）、`applied`（对应运行面已物化）、`pending`（等待适用边界）、`blocked/failed`（物化失败），读面按这四态分别呈现，不得把任意两态合并成一个「已生效」。

四态不是一条进度条上的刻度：`committed` 尚未 `applied` 是合法中间态，不是失败；`pending` 也不等于「稍后必然生效」。物化失败必须 fail closed，不允许继续使用范围更宽的旧运行面来掩盖 `applied` 缺失。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:138-147

被取代：无

覆盖：71#49、71#50

### G.6 能力运行事件是单一耐久事实族

能力的就绪、重试与挂载状态每发生一次跃迁，都必须写一条耐久事实；该事实类型登记为单一族 `capability-runtime-event`，事件取值是闭合词表，未列名的事件一律 fail-closed，类别归入既有的 `compatibility` 而不新增类别，每条事实按既有规则推进耐久代。

闭合词表是八个事件：`readiness-lost`、`readiness-restored`、`retry-attempted`、`retry-failed`、`mount-started`、`mount-succeeded`、`mount-failed`、`unmounted`。跃迁没有落下这条事实时不得推进代——没有耐久记录就没有可恢复的观测，事后补记不能替代跃迁当时的写入。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:287-299、:304-307、docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:510-518、:530、:532、docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:370-398

被取代：无

覆盖：71#107、71#110、72#142、72#146、73#88

### G.7 requirement 面事实归入既有类别

requirement 面的四类耐久事实——可选要求被接受、模板可用性、恢复事件开启、恢复事件关闭——归入既有的 `compatibility` 与 `control` 两个类别，事实类别集合不因这四类事实扩成九类。

归类的依据是事实语义而不是产生它的代码位置：模板可用性与可选要求接受属兼容性面，恢复事件的开启与关闭属控制面。新增第九类的写法会把一次登记动作变成一次类别集合扩张，因此被排除。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:808-819

被取代：无

覆盖：72#227

### G.8 制品读取授权事实不新建控制对象

制品读取授权登记为一条控制面事实：它归入既有的 `control` 类别，不新建控制对象、不增加待决计数，账本摘要的 `totalEntries == sum(byCategory)` 恒等式在它进入账本后仍成立。

该类别计数与「人工审批请求数」「待决计数」是三个互不替代的量：授权事实计入 `byCategory.control`，而待决计数只按精确的请求与裁决事实推导。把三者当同一个数会在读面制造出「有一堆审批待办」或「零审批」的假象。

出处：docs/repairs/team-projection-recovery-20260927.md:33-37、:152-154

被取代：无

覆盖：236#10

### G.9 工具执行结算：意图先于效果

有副作用的工具执行必须在派发之前把准入意图写成耐久记录——记录文件与其父目录都已刷盘、写入已返回之后，派发才允许开始；恢复后每条已准入的执行要么有终态事实，要么显式标为 `unknown`，不得自动重放，也不得把「没有结果」当成「没有发生」。

崩溃落在准入落盘之前时，正确结论是「派发没有发生」，因为派发被前一步闸住；崩溃落在准入之后、终态之前时，正确结论是 `unknown`，不得补写一个完成态来填空。把未确认的执行当作「从未执行」与把它当作「成功」是同一类错误的两个方向。

出处：docs/plans/memo/ute-g1-20261120/CONTRACT.md:209-242

被取代：无

覆盖：194#31

### G.10 结算等级只承认 S1

结算只承认 S1 这一级：有副作用的执行必须在开始前写下可恢复的耐久意图，恢复后每条此类执行要么已结算、要么显式 `unknown`，且永不自动重放。

S2 的定义是 S1 加上「耐久提交先于模型可见结果」；S2 蕴含 S1，S1 不蕴含 S2，因此 S2 达标不构成 S1 达标的证据，两条等级不得互相顶替。

出处：docs/plans/memo/ute-g1-20261120/CONTRACT.md:244-252

被取代：无

覆盖：194#39

### G.11 准入未耐久即拒绝调用

准入记录未达到耐久之前工具派发不得开始；存储无法让准入记录耐久时必须拒绝本次调用并返回类型化失败，不得以未落盘的状态继续执行。

硬判据只有一条：准入行不在盘上而派发已经发生，即为违约——验收看耐久事实，不看返回路径是否「最终会写」。准入记录由可信适配器依据控制请求与 guard 判决写入，模型提供的标识不得作为准入依据。

出处：docs/plans/memo/ute-g1-20261120/CONTRACT.md:225-235

被取代：无

覆盖：194#36
