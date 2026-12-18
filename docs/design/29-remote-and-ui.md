# 29 · 远程面与 UI 面

> 本篇承载 `04-decision-register.md` 的 11 条当前裁决：T9 #1–#7 / #11 / #13–#14；第 230 轮补入 1 条：T9 #12。按远程面与 UI 面重排；逐主题台账是 04 的 T9 行。T9 #8 的调用者作用域裁决在 `26-lifecycle-and-control.md`，本篇只写呈现面。
> 观察点：代码与 `docs/` 历史文档为 2026-12-09 当前树（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径）；`docs/design/` 内的互引按本卷当前树复核。
> 本篇只陈述仓内**已经存在**的契约与代码事实：远程面有哪些端点、UI 面有哪些视图与 slot、两者之间的每一跳长什么样、每一跳失败如何回到用户。不提出新契约，不给建议。
> 语义**来源**是 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md`——按 2026-12-09 裁决它是**历史基线**，不是语义权威；它的论题上若有更晚的决策，当前裁决以 `docs/design/04-decision-register.md` 的 T9 行为准。形状权威是当前 `packages/` 代码。两者冲突处，本篇同时给出两侧锚点并说明哪一侧已被后续阶段改写。
> 边界：执行面（成员如何被调度、工具如何被裁决）不在此展开；宿主 seam 法不在此展开；实现状态表不在此展开。本篇只写"面"与"面之间的跳"。

## 0. 范围与用语

本篇的 **remote 面**指 Team 插件对外暴露的那一条 RPC 通道及其端点契约；**UI 面**指 client 包在宿主 UI 里占用的 slot、视图与呈现规则；**hop** 指一次用户可见动作或一次刷新从 UI 出发到 runtime 权威、再回到 UI 的每一段可失败路径。

三条用语约束贯穿全文：

- 产品名是 **Team mode**，代码里的 `team` 前缀就是这个意思；冻结文档文件名里的那个前缀只属于文件名，不是产品名（`AGENTS.md:6`）。
- 对象身份是 `MemberInstance.id`，`(rootSessionId, instanceId)` 是复合身份；`memberId` 不是身份字段。
- 端点名、版本号、字段名一律照抄代码，不做中文化，不做重命名。

远程面与 UI 面之间没有第二套协议：UI 只经 `packages/client/src/transport/team-remote-client.ts` 组装 `{version, params}` 并点名通道（`packages/client/src/transport/team-remote-client.ts:1-50`），除此之外没有任何代码路径能构造远程信封。

## 1. 远程面

### 1.1 一条通道、一个请求体、九个合约版本

通道常量只有一处定义：`REMOTE_RPC_CHANNEL = '/team-remote'`（`packages/remote/src/handlers/register.ts:36`）。挂号入口是 `registerRemoteHandlers`（`packages/remote/src/handlers/register.ts:72-93`，导出点 `packages/remote/src/index.ts:433`）。

请求体形状是 `{version, params}`（代码里叫 request envelope；与治理面的三个 envelope 族不是同一件事），`version` 是合约版本号，`params` 是闭字段集；响应是 typed 结果，promise 从不 reject（`packages/remote/src/handlers/dispatch.ts:1-36`）。九个版本的常量由 `packages/remote/src/index.ts:67-81` 一次导出，v1 到 v9 全部同时可用——高版本不废弃低版本方法，只做加法（`packages/remote/src/contracts/catalog.ts:171-176`）。

### 1.2 合约版本与新增端点

每个版本只新增一个闭集，旧方法在新版本里继续可用。下表是"从该版本起才存在"的端点，锚点是该闭集的定义行：

| 版本 | 该版本起新增的端点 | 锚点 |
| --- | --- | --- |
| v1 | 36 个条目扣掉下面 13 个后的 23 个 | `packages/remote/src/contracts/catalog.ts:80-133` |
| v2 | `team.admitInitialWork` | `packages/remote/src/contracts/catalog.ts:176` |
| v3 | `team.listRoots`、`team.ensureRootLive` | `packages/remote/src/contracts/catalog.ts:186-189` |
| v4 | `team.resolveControl` | `packages/remote/src/contracts/catalog.ts:202` |
| v5 | `team.prepareOrdinaryOpen` | `packages/remote/src/contracts/catalog.ts:214` |
| v6 | `team.getReadState` | `packages/remote/src/contracts/catalog.ts:228` |
| v7 | `override.mutatePermission`、`override.getPermission` | `packages/remote/src/contracts/catalog.ts:238-240` |
| v8 | `intervention.*` 三个 + `override.getPermissionAdministration` | `packages/remote/src/contracts/catalog.ts:252-256` |
| v9 | `team.listCorruptControlLegs` | `packages/remote/src/contracts/catalog.ts:276-278` |

版本升级的语义边界写在闭集注释里：v2 是 `team.create` 的参数从"内嵌初始工作"改为"workspace"的那次升级（`packages/remote/src/contracts/params.ts:209-215` 对 `:226-241`）；v3 是 Team UI dedicated-mode 那一对；v4 是人工裁决命令，且参数里**没有** caller / role / principal 字段，人类主体由宿主从受信会话所有权推导（`packages/remote/src/contracts/catalog.ts:193-202`）。

### 1.3 三十六个端点

方法目录是闭集，共 **36** 个端点，分属 10 个 category（`packages/remote/src/contracts/catalog.ts:22-46` 定义 category，`:80-133` 列出全部条目）。目录里每个条目只携带 `category` 一个字段（`packages/remote/src/contracts/catalog.ts:56-58`）。

下表的"参数要点"只写闭字段集的骨架，完整字段与可选性以 `packages/remote/src/contracts/params.ts` 为准；"返回"只写外层形状。每一组表格下方的"参数锚点"行给出该组每一行参数的逐行出处。

**catalog（2）**

| 端点 | 参数 | 返回 | 用途 |
| --- | --- | --- | --- |
| `catalog.list` | `{}` | `{data:{blueprints}}` | 列已保存蓝图身份与迁移态 |
| `catalog.get` | `{blueprintId, blueprintRevision?}` | `{data:{blueprint}}` | 取某 revision 的完整快照 |

参数锚点：`catalog.list` `packages/remote/src/contracts/params.ts:188-189`；`catalog.get` `packages/remote/src/contracts/params.ts:191-195`。

**intent（1）**

| 端点 | 参数 | 返回 | 用途 |
| --- | --- | --- | --- |
| `intent.probe` | `{blueprintId, blueprintRevision?, environmentFacts}` | 兼容性报告 | 建队前环境探测 |

参数锚点：`packages/remote/src/contracts/params.ts:198-203`。这条形状本身承载 T9 #6：`environmentFacts` 必填、可为空数组，客户端先取宿主事实并自己组装，再调 `intent.probe`；宿主不替客户端合并权限事实（`docs/design/04-decision-register.md:263`）。组装点 = `packages/client/src/ui/TeamCreationPanel.tsx:34-38`、`:489-493`；「缺事实按 `available: false` 处理」的约定与事实类型 = `packages/client/src/model/team-intent-model.ts:423-450`。

**team（10）**

| 端点 | 参数 | 返回 | 用途 |
| --- | --- | --- | --- |
| `team.create` | v1 内嵌 `initialWork?`；v2 起改带 `workspace?` | 建队结果 | 铸出 TeamSession |
| `team.admitInitialWork` | `{rootSessionId, requestToken, prompt, attachedContext?}` | 准入结果 | 首次工作准入 |
| `team.listRoots` | `{}` | 根身份清单 | 专属模式列出 Team 根 |
| `team.ensureRootLive` | `{teamSessionId}` | live 保证 | 打开即进入 Team 模式 |
| `team.resolveControl` | `{teamSessionId, requestId, decision, note?}` | 裁决结果 | 人类裁决控制链 |
| `team.prepareOrdinaryOpen` | `{teamSessionId}` | 打开准备 | 普通打开路径 |
| `team.getReadState` | `{sessionId}` | 三态关系 union | 读状态探针 |
| `team.getProjection` | `{teamSessionId}` | 投影 DTO | 唯一 UI 消费数据源 |
| `team.getLedgerPage` | `{teamSessionId, afterSequence, limit}`（默认 0 / 50） | 账页 | 耐久账本前向分页 |
| `team.listCorruptControlLegs` | `{teamSessionId}` | 损坏控制段清单 | 暴露不可解控制链 |

参数锚点：`team.create` v1 `packages/remote/src/contracts/params.ts:209-214`、v2 `packages/remote/src/contracts/params.ts:226-235`；`team.admitInitialWork` `:246-257`；`team.ensureRootLive` `:281-284`；`team.resolveControl` `:311-320`；`team.prepareOrdinaryOpen` `:337-340`；`team.getReadState` `:347-350`；`team.getProjection` `:353-355`；`team.getLedgerPage` `:358-362`；`team.listCorruptControlLegs` `:2644-2650`；`team.listRoots` 参数是一个空对象类型（`packages/remote/src/contracts/params.ts:268`）。

`team.resolveControl` 的 `decision` 是闭合两值 `allow` / `deny`，参数里没有 caller / role / principal（`packages/remote/src/contracts/params.ts:311-320`）。`team.getReadState` 的返回值是一个显式 union，不是"有/无"两态：`team-root`、`team-member`（带 `disposed`）、`none`；失败绝不折叠成 `none`（`packages/remote/src/contracts/types.ts:207-210`、`:161-205`）。这一点是读链的失败语义基石。`team.getProjection` 从 v6 起返回代际 + live token 的新鲜度对，形状见 `packages/remote/src/contracts/types.ts:100-123`。

**member（6）**

| 端点 | 参数 | 返回 | 用途 |
| --- | --- | --- | --- |
| `member.create` | `{teamSessionId, caller, requestToken, …}` | 实例 | 从模板铸实例 |
| `member.send` | `{teamSessionId, caller, recipientInstanceId, body, …}` | 投递结果 | 首次委派 |
| `member.followup` | `{teamSessionId, caller, targetInstanceId, …}` | 投递结果 | 续聊 |
| `member.archive` | `{teamSessionId, instanceId}` | 生命周期结果 | 归档（身份保留） |
| `member.restore` | `{teamSessionId, instanceId}` | 生命周期结果 | 恢复归档实例 |
| `member.dispose` | `{teamSessionId, instanceId}` | 生命周期结果 | 提交 DISPOSED 终态（身份与历史保留、不可恢复）；释放驻留是 runtime 的可逆动作，不是 dispose 的语义 |

参数锚点：`member.create` `packages/remote/src/contracts/params.ts:365-373`；`member.send` `:375-384`；`member.followup` `:386-393`；`archive` / `restore` / `dispose` 共用同一个生命周期闭集 `:395-399`。前三个端点都带一个 `caller: RemoteCaller` 字段（`packages/remote/src/contracts/params.ts:137`），生命周期三个不带。

生命周期与驻留是两条不同的轴，且 dispose 只属于前者：`archive/restore` 动的是身份可见性，`dispose` 提交的是 **DISPOSED 终态**，不可恢复、不可接收新工作（`docs/design/05-product-definition.md:246`、`docs/design/26-lifecycle-and-control.md:55` 两处都写「DISPOSED 是终态」，`05` 另写明历史会话、轨迹与团队账本不删除）；释放驻留句柄是 runtime 的可逆动作，既不是 dispose 的语义，也不随 dispose 被表达。远程层用同一个 `{teamSessionId, instanceId}` 闭集承载 archive / restore / dispose，语义差异在 runtime 侧（`packages/remote/src/contracts/params.ts:395-399`）。

**override（6）**

| 端点 | 参数 | 返回 | 用途 |
| --- | --- | --- | --- |
| `override.get` | `{teamSessionId, capability, scope?, targetInstanceId?}` | 覆盖现状 | 读覆盖（读不带 actor） |
| `override.set` | `{teamSessionId, capability, value, actor, scope?, targetInstanceId?}` | 覆盖现状 | 写覆盖（代际护栏） |
| `override.reset` | `{teamSessionId, capability, actor, scope?, targetInstanceId?}` | 覆盖现状 | 撤销覆盖 |
| `override.mutatePermission` | `{teamSessionId, memberInstanceId, kind, mutationId, reason, actor, rules[]}` | 权限现状 | 权限覆写唯一写入口 |
| `override.getPermission` | `{teamSessionId, memberInstanceId}` | 权限现状 + 审计 | 权限覆写读半（读不带 actor） |
| `override.getPermissionAdministration` | `{teamSessionId, memberInstanceId?}` | 管理视图 | v8 权限管理读 |

参数锚点：`override.get` `packages/remote/src/contracts/params.ts:401-406`；`override.set` `:409-416`；`override.reset` `:419-425`；`override.mutatePermission` `:1492-1509`；`override.getPermission` `:1517-1520`；`override.getPermissionAdministration` `:2510-2513`。

三个 override 字段集的共同约定：`targetInstanceId` 只在 `scope === 'instance'` 时出现（`packages/remote/src/contracts/params.ts:408`、`:418`）；读（`get` / `getPermission`）没有 `actor`，写（`set` / `reset` / `mutatePermission`）带 `actor` 作为"客户端声明"，权威仍由服务端重导（`packages/remote/src/contracts/params.ts:1498-1500`）。v7 只给 `set` / `reset` 各加一个可选 `expectedGeneration`（`packages/remote/src/contracts/params.ts:433-444`）。

`override.getPermissionAdministration` 归在 override category，因为读的是同一平面的文档；它的 handler 负责"剥离投影"法则——绝不携带可回环的裁决字段（`packages/remote/src/contracts/catalog.ts:128-132`）。

**policyState（2）** / **compatibility（3）** / **handoff（2）** / **legacy（1）** / **intervention（3）**

| 端点 | 参数 | 返回 | 用途 |
| --- | --- | --- | --- |
| `policyState.get` | `{teamSessionId}` | 状态字符串 | 读根策略态 |
| `policyState.set` | `{teamSessionId}` + 目标态 | 状态字符串 | 写根策略态 |
| `compatibility.get` | `{teamSessionId}` | 聚合兼容性 | 徽标唯一来源 |
| `compatibility.ack` | `{teamSessionId, requirementId, …}` | 确认结果 | 逐条确认警告 |
| `compatibility.reprobe` | `{teamSessionId, trigger}` | 兼容性 | 重新探测（`trigger` 取五值闭词表，`packages/remote/src/contracts/params.ts:99-106`、`:472-476`） |
| `handoff.prepare` | `{sourceSessionId}` | 预备结果 | 从普通会话接管 |
| `handoff.create` | `{sourceSessionId, requestToken, staged?}` | 建队结果 | 接管建队 |
| `legacy.inspect` | `{dshHome, workspaceCwd?, projectDir?}` | 清单 | legacy 只读检视 |
| `intervention.list` | `{teamSessionId}` | 干预清单 | 读待处置面 |
| `intervention.get` | `{teamSessionId, interventionId}` | 干预详情 | 读单条 |
| `intervention.act` | `{teamSessionId, interventionId, action, note?}` | 处置结果 | 单一动词入口 |

参数锚点：`policyState.get` / `policyState.set` `packages/remote/src/contracts/params.ts:448-458`；`compatibility.get` `:460-462`；`compatibility.ack` `:464-470`；`handoff.prepare` `:479-482`；`handoff.create` `:484-489`；`legacy.inspect` `:491-497`；`intervention.list` `:2480-2483`；`intervention.get` `:2486-2490`；`intervention.act` `:2497-2506`。

`intervention.act` 的 `action` 是闭集，不是自由字符串（`packages/remote/src/contracts/params.ts:2472-2477`）；合法动作由服务端在 `intervention.get` 的投影里推导，客户端不得自行判定（`packages/remote/src/contracts/catalog.ts:121-127`）。

治理写入面是一个显式闭集，共 **7** 个方法：`override.set`、`override.reset`、`policyState.set`、`override.mutatePermission`、`intervention.act`、`team.resolveControl`、`compatibility.ack`（`packages/remote/src/contracts/catalog.ts:304-311`）。这个集合的用途是把"会改变耐久治理事实的端点"与只读端点机械区分开。

### 1.4 `catalog.list` 与 `catalog.get` 的契约细节

这两个端点有两个互不相干的消费者：UI 的建队面板与作者工具链。它们的契约因此必须同时满足"表单要填什么"和"作者要验证什么"。

**形状**。`catalog.list` 的参数是空对象，production port 从 `catalog.blueprintIds` 与 `listRevisions` 拼行，每行是 `{blueprintId, revisions, revisionStates[{revision, schemaVersion, migrationState, broken?}]}`（`packages/runtime/src/plugin/s6-remote.ts:2780-2812`）。`catalog.get` 的参数是 `{blueprintId, blueprintRevision?}`，port 走 `resolveBlueprint` 再经 `blueprintToRecord` 序列化，产出 `{schemaVersion, blueprintId, revision, contentHash, leader, members, requirements, policyStates, displayName?, description?, quotas?}`（`packages/runtime/src/plugin/s6-remote.ts:1810-1848`）。

**语义**。list 是身份级列举，不解析文档内容，因此它对损坏的蓝图仍能给出身份行与 `migrationState`；get 才给可用的快照文档。两者都**不是**强解析：损坏文件在 list 里表现为状态字段，在 get 里表现为解析失败，真正的解析失败点在 RESOLUTION（`.agents/skills/team-blueprint-authoring/SKILL.md:53-57`、`:493-496`）。

**消费差异**。UI 侧只用 `catalog.list` 填选择器、用 `catalog.get` 填选中的那一份（`packages/client/src/ui/TeamCreationPanel.tsx:3-4`、`:151-152`）；作者工具链用同一对端点做保存后自检，payload 固定为 `{"version":4,"params":{}}` 与 `{"version":4,"params":{"blueprintId":"example-team","blueprintRevision":1}}`（`.agents/skills/team-blueprint-authoring/SKILL.md:483-491`）。作者侧的硬规则是：live 检查之前先跑静态 `blueprint-validate`，因为 live 端点不承诺强解析（`.agents/skills/team-blueprint-authoring/SKILL.md:456-464`、`:496`）。

**live facade**。production 的 catalog port 背后是一层 stateless rescan 的 facade：每次调用重新扫盘，不做缓存，身份级列举与逐 revision 解析分离（`packages/runtime/src/plugin/blueprint-live-catalog.ts:1-26`、`:105`）。这解释了为什么 list 能在文件损坏时仍然可用。

### 1.5 dispatch 的七条不变量、错误词表与 provenance

dispatcher 有七条不变量，逐条对应一个可失败的关卡（`packages/remote/src/handlers/dispatch.ts:1-36`）：

1. 未知端点 → `unknown-method`，这道门在信封之前（`packages/runtime/src/plugin/s6-remote.ts:5109-5116`）。
2. 信封解析失败 → `malformed-request` / `contract-version-unsupported`（`packages/runtime/src/plugin/s6-remote.ts:5132-5134`）。
3. 按请求版本的闭参数校验失败 → `method-version-unsupported` / `malformed-params` / 镜像的 P3 码（`packages/runtime/src/plugin/s6-remote.ts:5135-5140`）。
4. 带闭词表 `code` 的 typed 领域错误 → 原码直传，来源身份放 `details.cause`；`code` 不在词表里的 `Error` 降级到第 5 条（`packages/runtime/src/plugin/s6-remote.ts:5014-5043`）。
5. 未经类型化的抛出 → `internal-error`，通用文案不泄漏（`packages/runtime/src/plugin/s6-remote.ts:5045-5051`）。
6. 成功值先过 lossless-JSON 检查，不过即 `internal-error`（`packages/runtime/src/plugin/s6-remote.ts:5144-5149`）。
7. 返回的 promise 从不 reject，最外层 try/catch 把每条失败路径变成错误结果（`packages/runtime/src/plugin/s6-remote.ts:5153-5154`）。

**额外的门**。效应边界（代码注释标 ROUND 74）不在七条之内：它同样在信封、参数与所有 handler 之前，按一张闭表把非控制面命令拒掉（`packages/runtime/src/plugin/s6-remote.ts:5117-5131`）。

成功响应带 provenance（`packages/runtime/src/plugin/s6-remote.ts:5144-5149`），catch 分支只做一次归一化（`packages/runtime/src/plugin/s6-remote.ts:5150-5152`）。错误侧的词汇表是闭的，但它是**一张必须完整的白名单，不是「兜底也算过」**：激活族（29 个）、治理族（8 个）、插件族（15 个）共 52 个码必须在表内原样过网，且 `details.cause.code` / `message` / `details` 三层都保留；把这三族漏在表外、任由兜底改写成 `internal-error` 是**缺陷而不是设计**（`packages/runtime/src/plugin/s6-remote.ts:4998-5052`，词表本体 `packages/remote/src/handlers/dispatch.ts:187`、集合形式 `:644-645`；裁决与实测见 `docs/trial/TRIAL-REPORT.md:68`、`:125`——2026-12-10 修正：本行此前只描述兜底机制，未给出「哪些族不得被兜底吞掉」的裁决，读起来像在把该缺陷当成设计）。

人类主体不是参数：dispatcher 在入口处要求 principal 上下文已存在，否则拒绝（`packages/runtime/src/plugin/s6-remote.ts:5099-5108`）。因此 v4 的 `team.resolveControl` 参数里没有 caller / role / principal 字段，人类主体由宿主从受信会话所有权推导（`packages/remote/src/contracts/params.ts:300-309`、`packages/remote/src/contracts/catalog.ts:193-202`）。member 系列的 `caller: RemoteCaller` 是另一回事，本篇只记录该字段存在，不解释其信任语义。

### 1.6 生产侧是异步镜像，不是另一个契约

冻结的 remote 库提供同步 dispatcher 加十二个注入 port（`packages/remote/src/handlers/register.ts:68`）；生产实现是同一 wire 不变量下的异步镜像，`S6RemotePorts` 有 **23** 个字段（`packages/runtime/src/plugin/s6-remote.ts:1043-1111`），覆盖建队、投影、账本、生命周期、治理、干预、messaging、读状态、live token 与损坏控制段。多出来的这些不改变契约形状，只改变"权威在哪里"：每个 port 都是 runtime 权威之上的宿主适配器，不引入新的裁决逻辑（`packages/runtime/src/plugin/s6-remote.ts:4288-4293`、`:2097`）。

36 个端点各自落到一个 `case` 分支：接线入口的说明在 `packages/runtime/src/plugin/s6-remote.ts:4288-4298`，首个分支 `:4299`，最后一支 `:4914`；抽查的中间分支（如 `:4562` 的 `team.listCorruptControlLegs`、`:4902`）与目录条目对应。registration 由 `createS6RemoteRegistration` 铸出（`packages/runtime/src/plugin/s6-remote.ts:5203-5213`），它返回的 mount 闭包把通道交给 `connection.rpc.handle`（`packages/runtime/src/plugin/s6-remote.ts:5292-5308`），宿主侧入口在 `packages/runtime/src/plugin/host.ts:58`、`:1836-1866`。

**就绪门**。通道 mount 后有一个 `mounted` 就绪门：未就绪时非 catalog 端点返回 `runtime-not-ready` 的 typed `internal-error`，catalog 读与就绪无关，未知端点不经过这道门（`packages/runtime/src/plugin/s6-remote.ts:5222-5290`）。这条豁免是建队面板能在冷启动早期工作的原因。

**执行平面边界**。`team.ensureRootLive` 的端点、闭参数与宿主 port 都已接：port 声明在 `packages/runtime/src/plugin/s6-remote.ts:839-859`，生产实现在 `packages/runtime/src/plugin/vnext/root.ts:5636-5664`（先过 `requireBoundBlueprintStartable` 治理门，再 `live.ensureLiveAgent`），port 缺失时在产生任何 agent 副作用之前 fail closed 为 `TEAM_REMOTE_TEAM_ROOT_LIVE_PORT_UNAVAILABLE`（`packages/runtime/src/plugin/s6-remote.ts:2279-2289`）。仍存的那道边界在分类平面：`team.ensureRootLive` 被判为 `AGENT_EXECUTION`（`packages/runtime/src/plugin/s6-command-classification.ts:117-121`），因此它不是「端点存在而实现未接」，而是「实现已接、执行平面拒绝」。

### 1.7 push 包只有算法，没有通道

`packages/remote/src/push/` 合计约 1056 行，全部是纯同步判定：代际裁决、拉取、v6 投影同步评估、重连退避、账页锚点校验。包自述"引擎负责算 verdict、上限、延迟、游标迁移"，不含通道（`packages/remote/src/push/index.ts:1-12`、`packages/remote/src/push/generation.ts:12`、`packages/remote/src/push/ledger-page.ts`）。

因此远程面里**没有服务端推送端点**：所有数据获取都是 UI 侧发起的拉取（`packages/client/src/plugin/team-mount-core.ts:1-45` 明写 "no live push"）。v6 的服务端贡献是"新鲜度对"，不是推送（`packages/remote/src/contracts/types.ts:100-123`）。

## 2. UI 面

### 2.1 四个 slot、一个 ESM client module、两处显式不注册

UI 面在宿主里只占四个公开 slot，全部经 `packages/client/src/plugin/team-mount-core.ts:1966-2045` 注册：

| slot | id | order | 落点 |
| --- | --- | --- | --- |
| `settings.section` | `team` | 50 | `TeamSettingsSection` |
| `conversation.view` | `team` | 20 | `TeamView`（Team Tab） |
| `conversation.input.dock` | `team` | 15 | `TeamDock` |
| `sidebar.footer.action` | `team-new` | 10 | `NewTeamEntry` |

client 侧只有一个普通 ESM client module（`packages/client/src/plugin/client.ts:1-19`）：单一 `.` export subpath、无 bundler、无 module-loader handoff（`packages/client/test/client-bundle.client.spec.ts:9-13`）；插件对象就是 `name` / `inject` / `Config` / `apply` 四件（`packages/client/src/plugin/client.ts:7-9`、`:59-60`、`:72-82`），`index.ts` 只导出包身份标记 `PACKAGE_ID`（`packages/client/src/index.ts:9-20`）。两处**显式不注册**写在 mount-core 头部：`conversation.chat.node` 与合成 trajectory 都不注册（`packages/client/src/plugin/team-mount-core.ts:26-28`）。这两处空缺是设计决定，不是遗漏。

`TeamView` 只渲染 `section` 元素，顺序固定为 Timeline → Members → governance（条件渲染）→ Activity → ledger，五段共享同一个输入（`packages/client/src/ui/TeamView.tsx:1-11`、`:1638-1687`）。设计里的第五段叫 Events，代码里的段名是 `ledger`（`data-team-section="ledger"`）。

### 2.2 视图清单：设计锚点与实际落点

| 视图 | 设计锚点 | 实际落点 | 呈现的状态 |
| --- | --- | --- | --- |
| Team Tab 骨架（五段固定序） | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:698-712` | `packages/client/src/ui/TeamView.tsx:1638-1687` | 投影 + 治理（条件）+ 账本 + 活动 |
| 零状态 / 归属行 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1718-1735` | `packages/client/src/ui/TeamView.tsx:1455-1505` | ownership 词表 + 根清单 |
| 根清单行 | 无对应条款（见第 6 节） | `packages/client/src/ui/TeamView.tsx:1167-1215` | `rootSessionId`、`blueprintId@revision`、workspace、成员数、创建时间、冷/未 live 注记 |
| 状态行与陈旧横幅 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2017-2063`；重连/恢复文案与「乐观不等于耐久」在 §36.3 `:1971-1985` | `packages/client/src/ui/TeamView.tsx:1524-1580` | 单一固定状态槽 + `code: message`；重连与恢复只显示 `Reconnecting…` / `Recovering Team state…`，旧投影不得在新 generation 到达后覆盖新状态，action submit 不得仅凭本地乐观更新宣称 lifecycle 已 durable commit |
| 损坏控制段条 | 冻结侧无对应节；最近的完整性呈现是 §36.2 Binding corruption（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1959-1969`），论的是绑定不一致而不是控制链损坏 | `packages/client/src/ui/TeamView.tsx:1592-1637`、`packages/remote/src/contracts/params.ts:2644-2650` | 不可解控制链 |
| Dock | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:787-840` | `packages/client/src/ui/TeamDock.tsx:1-13` | `团队 · N 运行中 · M 待裁决` |
| Timeline | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:842-921` | `packages/client/src/ui/TeamTimeline.tsx:1-9` | 耐久事实时间线；冻结侧的对象语义是「TeamDomain 里可观察的 Member work activity interval」——bar = 该 instance 的 RUNNING 区间、同一 lane 可有多根 bar、Archive / Dispose 不删除历史 bar，且它**不是**把各 child Session log 按 timestamp 合并出的「全局执行真相」（冻结 UI 设计 §15.1-§15.3 `:844-886`）；§15.4 把八项交互列为「必须保留当前成熟能力」：zoom、pan、pointer-centered wheel zoom、keyboard pan/zoom/reset、hover 显示精确起止与时长、running interval 随当前时间延伸、idle gap、点 bar 打开对应 Member Session（`:888-900`） |
| Members（模板分组） | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:925-986` | `packages/client/src/ui/TeamMembers.tsx:1-20`、`:497-498` | 五态 + 等待徽标；Template row 的 `+` 打开 `Create MemberInstance` 对话框：Template 只读、Label 可填、Group 可选、Workspace 与 Initial work 可选、Advanced 折叠（冻结 UI 设计 §17.1 `:989-1005`）；admission blocked 时五处必须同时呈现且标准文案固定为「New Team work is paused until compatibility issues are resolved. / Existing admitted work may continue to settle.」，**不得**把已经 RUNNING 的 Member 显示成「已停止」（§10.3 `:640-660`） |
| 实例行 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:958-973` | `packages/client/src/ui/TeamMembers.tsx:341-359`、`:361-380` | 状态点 + 状态文案 + `currentAction` + 等待徽标 + 动作 |
| 治理卡 | 兼容性徽标 §10.2（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:622-631`）、有效配置 §18.1/§18.2（`:1033-1094`）、PolicyState 选择器按冻结位置属 Team Header（§21.1 `:1187-1193`、§13.3 `:771`），卡内选择器是实现偏差（`docs/design/29-remote-and-ui.md:445`） | `packages/client/src/ui/TeamGovernance.tsx:216-222`、`:548-560` | 徽标 + 有效配置 lanes |
| Activity | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1402-1439` | `packages/client/src/ui/TeamActivity.tsx:1-9` | 当前工作行 |
| 账本 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1494-1575` | `packages/client/src/ui/TeamLedger.tsx:1-6`、`:192-201` | 分类过滤 + 裁决入口；事件行本身是一条 UI 裁决：默认紧凑一行（时间 + actor + summary），展开给十项 event type / ledger sequence / timestamp / actor instance / related instance-template / correlation id / summary / safe payload-detail / related Session navigation / provenance（冻结 UI 设计 §27.3 `:1528-1549`） |
| 干预面 | 无对应条款（见第 6 节） | `packages/client/src/ui/TeamInterventions.tsx:1-15`、`TeamInterventions.tsx:203-237`、`:396-437` | list/get/act |
| 建队面板 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:214-352` | `packages/client/src/ui/TeamCreationPanel.tsx:3-4` | 选择器 + preflight + 创建 + 接管；picker 每行至少显示 display name / revision / source / short description 或 role summary / validation status（冻结 UI 设计 §6.1 `:356-366`），source 至少分 project-local / global-user / shipped-system / legacy synthesized 四类且**同 display name 不得 silent shadow**（§6.2 `:387-396`），选中后 catalog current revision 变化必须提示 `Blueprint changed since selection` 并给 `Use rev18` / `Keep selected rev17` / `Review` 三选一，只有旧 revision 仍能被 catalog/source 正确 resolve 才允许 Keep（§6.3 `:398-422`）；workspace 字段的显示名是 `Default workspace` 而不是 `Team location`（§8.1 `:495-509`）；`Create & Send` 后若 host creation 成功而 initial work admission 失败，UI 必须保留已创建的真实 TeamSession、不得假装创建没发生，错误显示在真实 Root Session 里并可修复/重试（§4.3 `:304`） |
| 新建入口 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:155-212` | `packages/client/src/ui/NewTeamEntry.tsx:1-40` | sidebar 按钮 + 建队面；五条创建旁路一律禁止：把某个 AgentPreset 叫作 `team` 后自动进 Team、修改当前普通 Session 的 mode、从某个 Member child Session fork 后自动认作 Team、在普通 New Session hero 用 DOM hack 插入 Team mode、用路由 URL 参数绕过 TeamIntent/preflight 直接建出 operational Team（冻结 UI 设计 §3.3 `:202-210`）；同一页面运行内未提交的 TeamIntent draft SHOULD 保留、只有显式 `Discard` 才清空、刷新后不承诺恢复、未创建不得在 Sidebar 留「幽灵会话」（§5.3 `:343-350`） |
| 设置段 | 无对应条款：§45 的 public seam 表只列七个 surface，不含设置段（冻结 UI 设计 `:2339-2373`；见第 6 节） | `packages/client/src/ui/TeamSettingsSection.tsx:1-11` | 说明文案 |

两行的"无对应条款"各有一处最接近的设计句，但都不覆盖实际面：§35.1 只规定真实 Root Session 作为普通 first-class Session 出现在宿主 Sidebar、MAY 加团队徽标，不涉及 Team 面内的根清单（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1904-1917`）；§26 只规定待裁决控制与审批的呈现，不覆盖 `intervention.*` 的 list/get/act 面（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1443-1492`）。两处因此都记在设计空白（第 6 节）。

治理卡的两块有设计出处：兼容性徽标是 §10.2（`:622-631`），有效配置 lanes 是 §18.1-§18.3（`:1033-1094`）；PolicyState 选择器的冻结位置是 Team Header 的 §21.1（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1187-1193`、§13.3 `:771`），卡内选择器是实现偏差而非设计落点（`docs/design/29-remote-and-ui.md:445`）；§19 的 override 编辑不在卡内，是独立缺口（第 5 节）。

设置段（`packages/client/src/ui/TeamSettingsSection.tsx:1-11`）目前渲染的是 legacy markdown 文案，没有刷新——这不是远程面能解决的问题，属于该段自身的内容债务。

零状态里的"已存在 Team 根清单"（`packages/client/src/ui/TeamView.tsx:1167-1215`）在冻结设计里没有对应条款：§31 只规定了一句归属文案与一个 `Start Team from Here` 入口（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1720-1733`），没有规定已存在的 Team 根如何列出（见第 6 节）。

内部 `requestToken` 信封的隐藏走宿主 PUBLIC 的 `ctx.uiConversation.userText` display seam：`display: ''` 只影响绘制。
存储、复制、持久化与模型输入字节都不变；rc.2 无 `userText` 时降级为旧渲染，而不是挂载失败。
（`dev/agent-workflow/SESSION_ROUTER_LOG.md:13790`）

### 2.3 身份呈现

身份呈现的第一条规则是 Identity-first：Blueprint / Template / Instance 三层身份不混淆（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:102-108`）。冻结文档给的是三层身份的名单，不是"先身份、再状态、再动作"的呈现顺序——"顺序"读法已作废。落到代码上，身份只允许来自冻结 id，标签永远不做身份（`packages/client/src/model/team-ui-snapshot.ts:21-24`）。

**视角**。同一次渲染必须声明视角：`team-root` 或 `member-child{memberInstanceId}`，视角不同则两次解析不同（`packages/client/src/state/team-session-resolution.ts:51-58`、`:120-132`）。根行显示 `rootSessionId` 与 `blueprintId@revision`（`packages/client/src/ui/TeamView.tsx:1167-1215`）；成员行不显示标签，只显示状态点、状态文案、`currentAction`、等待徽标与动作（`packages/client/src/ui/TeamMembers.tsx:341-359`、`:361-380`）。

**首条消息之前**。零 turn 是设计明确处理过的边界：`Create Team` 的结局是"打开 Root Session、尚无 Root turn"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:274-290`），且设计禁止用假的 blank Session 承载这一状态（`:146`）；创建完成后用户回到的是标准会话壳，Team 只是该壳里的一个段（`:676-690`）。这一边界上设计额外允许的交互只有 pre-first-turn 窗口内的 runtime preset 显示（`:775`）。实现侧的硬约束是宿主 blank chrome：`session.blank` 时 `hideChrome: true`，tab strip 只有出现首条消息才出现；服务级 `selectView` 不存在，因而是 `CORE_SEAM_BLOCKER`（`packages/client/src/plugin/team-mount-core.ts:1488-1498`）。这条约束意味着"创建后立刻能看到 Team Tab"在当前宿主下只能靠提示（`hintTeamTab`，经 `conversation.input.for(actx).notify`，`packages/client/src/plugin/team-mount-core.ts:1472-1487`），不能靠强制切视图。

**创建后的会话壳**。`openCreatedSession` 在创建成功后打开根会话（`packages/client/src/plugin/team-mount-core.ts:1440-1450`），外壳仍是宿主自己的会话页，Team 不做第二套会话壳（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:676-690`）。

**重复标签**。成员标签可以重复，但 UI **不得**用 label 作为 selection key 或唯一导航文本；同名时**可**（MAY，不是要求）附加辅助短 id（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:974-984`）；当前实例行不渲染标签，这条禁令与短 id 一起未落（见第 5 节）。**导航切分**是另一条独立裁决：Members row 上 `click row` 只做 `select contextual detail`，只有显式 `Open Session` 才 `navigate to child Session`；Timeline bar 的 `click` 落点是 `Open corresponding Session`（§30 `:1699-1714`，另 §15.4 `:899`）。把「选中」与「跳转」合并成一个动作不成立。

### 2.4 待裁决控制的呈现

待裁决计数只有一个权威来源：投影里的 `ledgerSummary.pendingControlCount`，Dock 直接读它，**从不**按行求和（`packages/client/src/model/team-dock-model.ts:16`、`:122`；模型侧口径 `packages/client/src/model/team-ui-snapshot.ts:167-169`、`:83-87`）。Dock 折叠态文案是 `团队 · N 运行中 · M 待裁决`（`packages/client/src/ui/TeamDock.tsx:1-13`）。

实例级等待徽标有一个完整性前提：只有在账本已知完整时才允许按实例挂徽标，否则只能给团队级计数。这条规则在投影适配层表现为 `pendingControlCount` 在该层为 `null`（`packages/client/src/model/projection-adapter.ts:1-40`），在成员视图里表现为"完整性感知的等待徽标"（`packages/client/src/ui/TeamMembers.tsx:1-20`）。

**裁决入口**。Allow / Deny 只在 v4 及以上的面上出现，且受只读与代际规则约束（`packages/client/src/ui/TeamLedger.tsx:71-103`、`:491-561`）。裁决动作走 `team.resolveControl`（`packages/client/src/ui/TeamLedger.tsx:412-425`），参数只有 `{teamSessionId, requestId, decision, note?}`——没有"我是谁"，因为主体由服务端推导（`packages/remote/src/contracts/params.ts:311-322`）。

**外部硬策略**。设计给的文案是"Team decision: Allowed / Execution: Blocked by managed policy"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1481-1490`）；实现里对应的是账本行的决策徽标（`packages/client/src/ui/TeamLedger.tsx:309-313`）。

**损坏控制段**。不可解的控制链必须在 UI 上有独立出口，不能被静默丢弃（`packages/client/src/ui/TeamView.tsx:1592-1637`），数据来自 `team.listCorruptControlLegs`（`packages/remote/src/contracts/params.ts:2644-2650`）。

**宿主自有的呈现。** 控制通知卡的标题与折叠高度由宿主渲染器决定，插件改不了：标题来自宿主 `ui-chat/src/client/chat/turn-trigger.ts` 第 42 行的 `message.trigger.request`（出处 `dev/agent-workflow/SESSION_ROUTER_LOG.md:13984`；该文件在宿主源码树内，本仓无法核对）⇒ 记为宿主侧 blocker，不当插件缺陷修（T9 #11）。

### 2.5 失败呈现

错误词表是七个词，且"没有理由不得出现灰按钮"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2017-2063`）。落地形态并不统一：只有归属与裁决两处把 code 拼进文案（`packages/client/src/ui/locales.ts:390`、`:448`），其余错误行只带 `{message}`（`locales.ts:528`、`:562`）；出现位置是状态行（`packages/client/src/ui/TeamView.tsx:1524-1580`）。

**归属状态词表**。零状态不再用一句"没有团队"了事，而是七个具名词：`view.ownership.loading|none|teamLoading|error|malformed|transport|stale`（`packages/client/src/ui/locales.ts:34-40`、`:387-393`）。旧键 `view.zero` 已被移除（`packages/client/src/ui/locales.ts:20`）。这七个词的存在本身是一条设计断言：只有权威读能说"没有团队"。

**陈旧**。刷新失败不清屏：保留上一个好帧，挂陈旧横幅，并给出重试（`packages/client/src/ui/TeamView.tsx:1524-1580`）。这条规则和 store 侧的"坏帧不合并"是同一件事的两侧（`packages/client/src/state/team-projection-store.ts:1-58`）。

**坏帧与断流**。传输丢失是一种独立失败，不与远程错误混为一谈：客户端只把 `PushTransportLossError` 当作传输丢失，其余一律原样返回 typed `RemoteResponse`（`packages/client/src/transport/team-remote-client.ts:1-50`、`:617-640`）；读状态解析里，坏形状绝不降级成 `none`（`packages/client/src/state/team-read-state.ts:1-50`）。

**不可用但可解释**。当一个动作在线上缺半边时，按钮不是灰的，而是"禁用 + 原因"。实例见 `compatibility.ack`：它需要 `requirementId`，而可读的兼容性读是聚合的，拿不到逐条 id，于是 ack 在当前 wire 下被禁用并给出原因（`packages/client/src/ui/TeamGovernance.tsx:28-31`）。

### 2.6 响应式：两套布局，一套业务模型

**当前裁决**：桌面与窄屏各有布局，但**不建立另一套简化业务模型**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2215-2233`）。桌面侧 Timeline 全宽、Members 与 Instance Detail 可分栏、Events 可 table/list 混排、创建面板为宽 modal、provenance 可两列；窄屏/移动侧创建面板变全屏 sheet、Timeline 支持水平触控 pan/zoom、Instance Detail 下沉到 Members 之后、Team Dock 保持单行、Events 详情用 disclosure。

- 依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2215-2233`（§41 两节原文）。
- 被取代：无。该节自 2026-08-29 建立以来没有被任何更晚决策显式废止；代码落点本轮未逐条核对，按 `docs/design/40-implementation-status.md` §0.1 的状态值记为**证据不足**（不含真假判定），不声称已实现、也不声称实现空白。

### 2.7 无障碍：状态一律有文字标签

**当前裁决**：八条必须项同时成立（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2236-2249`）：所有状态都有 text label（不靠颜色单独表意）；Timeline 支持键盘 pan / zoom / reset；Member disclosure 可键盘展开折叠；lifecycle action 有 accessible name；icon-only rail 的 `New Team` 有 tooltip 与 aria label；warning / FATAL 用文字说明；Dialog 的 focus trap / Escape / return focus 与既有 DSH modal 行为一致；pending change 与 blocked reason 对 screen reader 可读。

- 依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2236-2249`。
- 被取代：无；代码落点本轮未逐条核对，状态记为 `40-implementation-status.md` §0.1 的**证据不足**。

### 2.8 微文案与术语：对象名、禁用词、`Restore ≠ Resume`

**当前裁决**：三张表同时是硬约束。对象名（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2253-2270`）：Team Blueprint / Team / Member Template（Role）/ Member / Member instance id（仅 advanced）/ Runtime preset / Policy / Compatibility / Team Events / Activity（Progress）；普通 UI 可把 `MemberInstance` 显示成 `Member`，但 detail 与 diagnostics 必须能同时显示 template 与 instance identity。禁用词（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2272-2286`）：Team Preset、Reset member、Restart member、Delete member、Workflow state、Workstream、Inherited full history —— 每一条都对应一个具体的语义混淆，不是风格偏好。`Restore` 与 `Resume` 不得互换（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2288-2299`）：Restore = 让归档成员重新可用且**不调用模型**；Resume = 给 settled 成员派新工作，可冷启其 Agent 后进 RUNNING。

- 依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2253-2299`（§43.1 / §43.2 / §43.3）。
- 被取代：无；代码落点本轮未逐条核对，状态记为 `40-implementation-status.md` §0.1 的**证据不足**。

### 2.9 准入门呈现：structural FATAL 不可越过

**当前裁决**：三条禁令一起构成建团准入门的人读面。`complete:true` 的 AgentPreset 对 Team 是 **structural FATAL**，界面必须显示 FATAL 且**不提供 Continue Anyway**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2386`，对应 Architecture 不变量 #48 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2903`）；**FATAL 禁用 Create**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2389`）；WARNING 的确认必须显式，不得默认忽略（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2388`）。这三条与 Architecture #47「Compatibility structural FATAL 不可 Continue Anyway」（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2902`）是同一条不变量在两层的写法：机器侧是 admission state 的四态门（`04-decision-register.md` 的 admission 行），人读侧就是这三个界面后果。

- 依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2386-2389`；Architecture `:2902-2903`。
- 被取代：无。它是禁令簇，按「沉默不是废止」始终 binding；代码侧的 FATAL 呈现本轮未核，状态记为 `40-implementation-status.md` §0.1 的**证据不足**。

### 2.10 明确不进入 vNext UI 的十七项

**当前裁决**：以下十七项**不进** vNext UI（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2446-2467`）：修改或替换原生 New Session hero；Workflow DAG editor；Workstream tree / state machine；per-member AgentPreset picker；Blueprint live editor + save-back；Blueprint hot upgrade / rebind；source Session live recall/search UI；Global Team Trajectory；Git worktree manager；arbitrary capability severity editor；在 Chat 里合成 TeamDomain event；在 Trajectory 里合成 TeamDomain event；自动合并多个 TeamLedger event 形成不可寻址的 aggregate identity；删除 disposed member 的历史；自动迁移已存在的 legacy Team Session；把 Team UI 私有 DOM click hack 当作正式导航 contract；替换已发货的 conversation / sidebar owner 以取得「更原生」的视觉位置。旧团队相关例外仅用于维护线。重构线按 T15 #7 关闭全部旧团队入口。

- 依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2446-2467`。
- 被取代：无。这十七项是排除项而不是待办，任何人要动其中一项都必须先有一条显式裁决把它移出本清单。

## 3. 跳：UI → remote → runtime

### 3.1 读链

读链是一条三步的链，节奏由 client 自己定，不由服务端推。

**第一步：时钟**。默认 3 秒一跳（`packages/client/src/state/team-refresh-coordinator.ts:1-70`、`:152`、`:331`）。轮 = 一次 `team.getReadState` 探针 → 条件性 `team.getProjection`。探针返回 `none` 则该绑定结束；探针失败（远程错误 / 坏形状 / 传输丢失）则 fail-closed。同时只有一个 in-flight 轮，其余置 dirty 标志；scope epoch 变更作废旧轮；手动刷新、变更后刷新、恢复刷新、连接恢复都是强制轮（同上）。

**第二步：两个端点**。`team.getReadState` 给三态关系（`packages/remote/src/contracts/types.ts:207-210`）；只有关系仍是 team 才发 `team.getProjection`，后者返回代际 + live token 的新鲜度对（`packages/remote/src/contracts/types.ts:100-123`）。

**第三步：落库**。投影经冻结的 `assessProjectionSync` 判定后才可应用，store 保存 `appliedGeneration` 与 `appliedLiveToken` 两个新鲜度值；live-only 应用不推进代际；重连走冻结退避；丢失陈旧性按请求序号判定（`packages/client/src/state/team-projection-store.ts:1-58`）。store 本身与 wire 契约无关。

**第四步：成型**。纯函数把 `TeamProjectionDto + perspective` 变成 `TeamUiSnapshot`（`packages/client/src/model/projection-adapter.ts:1-40`），五态显示映射与 `currentAction` 回退都在这一层；`childSessionId` 永不推导（同上）。`TeamUiSnapshot` 是 UI 的唯一输入（`packages/client/src/model/team-ui-snapshot.ts:150-175`）。

**账本是另一条链**。`team.getLedgerPage` 用前向游标分页，`sequence > afterSequence`，一个绑定一个 tracker，序号去重，被拒的页绝不合并（`packages/client/src/state/team-ledger-store.ts:1-42`）。UI 侧另有 200 行上限与分类 / 实例过滤（`packages/client/src/ui/TeamLedger.tsx:1-6`）。完成判定是 COUNT 域规则，不是序号域比较：`tailReached || (total !== null && loadedUniqueEntryCount >= total)`，绝不用 `completeThrough`（序号域）与 `total` 比（T9 #7；`packages/client/src/state/team-ledger-store.ts:28-39`、`:254-258`；`docs/design/04-decision-register.md:264`）。

### 3.2 写链

一次用户动作要穿过十段，每段都可失败，每段都返回 typed 结果而不是抛：

1. **UI 动作**：按钮 / 表单在视图层（如 `packages/client/src/ui/TeamLedger.tsx:742` 的 allow 按钮）。
2. **参数装配**：视图不给端点名，给的是语义调用。
3. **语义 wrapper**：`createTeamRemoteClient` 的语义表共 **36** 个 wrapper，覆盖 **34** 个不同端点；多出的两个是同一端点的两个视图——`team.create`（v1 内嵌工作 / v2 workspace）与 `team.getProjection`（legacy / v6）（`packages/client/src/transport/team-remote-client.ts:516-610`）。`override.mutatePermission` 与 `override.getPermission` 在客户端**没有** wrapper。
4. **版本戳**：`version` 只在 transport 一处写死，wrapper 不碰（`packages/client/src/transport/team-remote-client.ts:466-478`、`:499-500`）。
5. **通道点名**：`/team-remote`，客户端在 carrier 调用处点名（`packages/client/src/transport/team-remote-client.ts:477`），常量定义在服务端（`packages/remote/src/handlers/register.ts:36`）。
6. **传输**：返回 typed `RemoteResponse`；只有 `PushTransportLossError` 被包装成传输丢失（`packages/client/src/transport/team-remote-client.ts:475-493`）。
7. **入口门**：principal 上下文（`packages/runtime/src/plugin/s6-remote.ts:5099-5108`）与就绪门（`packages/runtime/src/plugin/s6-remote.ts:5222-5290`）。
8. **dispatcher 四道关**：未知端点 → 效应边界 → 信封 → 参数（`packages/runtime/src/plugin/s6-remote.ts:5109-5140`）。
9. **category case → port**：36 个分支各自调用 `S6RemotePorts` 的某一个 port（`packages/runtime/src/plugin/s6-remote.ts:4288-4298`、`:4914`、`:1043-1111`）。
10. **权威**：port 只是 runtime 权威之上的宿主适配器（`packages/runtime/src/plugin/s6-remote.ts:20`、`:4288-4293`）。

写链的返回值不是"成功/失败"两态：成功带 provenance，失败带闭词表里的 code 与 message（`packages/runtime/src/plugin/s6-remote.ts:5144-5155`）。UI 侧据此决定显示、重试或禁用。

### 3.3 每一跳失败如何回到用户

| 跳 | 失败形态 | 用户可见结果 | 锚点 |
| --- | --- | --- | --- |
| UI → wrapper | 参数缺失（视图未填全） | 按钮禁用 + 原因，不发请求 | `packages/client/src/ui/TeamGovernance.tsx:28-31` |
| wrapper → 传输 | 无可用连接 | 传输丢失，陈旧横幅 + 重试 | `packages/client/src/transport/team-remote-client.ts:460-493` |
| 传输 → 通道 | 通道未 mount | 传输丢失（无响应） | `packages/runtime/src/plugin/host.ts:1836-1866` |
| 入口门 | 未就绪（非 catalog） | `runtime-not-ready` 的 `internal-error` | `packages/runtime/src/plugin/s6-remote.ts:5222-5290` |
| dispatcher | 未知端点 / 效应边界 / 信封 / 参数 | typed 错误，`code: message` | `packages/runtime/src/plugin/s6-remote.ts:5109-5140` |
| handler → port | 权威拒绝 | typed 错误，闭词表 code | `packages/runtime/src/plugin/s6-remote.ts:4998-5052` |
| handler | 未类型化异常 | `internal-error` | `packages/runtime/src/plugin/s6-remote.ts:5045-5052` |
| 读探针 | 坏形状 / 远程错误 | fail-closed，保留旧帧 | `packages/client/src/state/team-read-state.ts:1-50` |
| 投影应用 | 代际倒退 / token 不新 | 丢弃该帧，不推进代际 | `packages/client/src/state/team-projection-store.ts:1-58` |
| 账页 | 游标不连 / 重复 | 拒绝该页，不合并 | `packages/client/src/state/team-ledger-store.ts:1-42` |
| 未实现端点 | 闭词表仍保留 `TEAM_REMOTE_TEAM_ROOT_LIVE_NOT_IMPLEMENTED`，但**没有 dispatch 分支返回它**（`packages/runtime/src/plugin/s6-remote.ts:353` 只剩常量与滞后注释 `:4394`） | 不出现：冷根调用直达 port（`:4389-4405` → `packages/runtime/src/plugin/vnext/root.ts:5657-5663`） | 已无桩返回 |

### 3.4 刷新、重试与陈旧

刷新是 client 的职责，不是服务端推送的补偿：coordinator 持有自己的 3 秒 tick、in-flight 与 dirty 标志、scope epoch，以及四类强制轮（`packages/client/src/state/team-refresh-coordinator.ts:1-70`）。远程侧只提供两件东西：一个便宜的探针端点与一对新鲜度值（`packages/remote/src/contracts/types.ts:100-123`）。这正是 push 包只装算法的原因——判定在库里，节奏在客户端（`packages/remote/src/push/index.ts:1-12`）。

重连走冻结的退避辅助函数，不由 UI 层自己计时（`packages/client/src/state/team-projection-store.ts:1-58`）。

**投影的输入面与规模边界（当前裁决）。** 投影的权威输入是 TeamDomain 聚合，另加一份可选的当前 live residency/activity overlay；**不得**扫描 Root 与全部子会话日志来重建 Team control truth（开发计划 `:2744-2760`）。规模边界是它的性能推论而非另一条裁决：第一版不追求 benchmark 极致，但**不得存在明显的 `O(all logs)` 设计**；`TeamProjection` 不得每次 UI 刷新都扫描所有 Agent Session 的完整历史（开发计划:3006、:3020）。验收基线是四组容量——10 实例、50 实例、100+ 账本事件、1000+ 账本事件——外加冷投影、重复打开 Team Tab、高频 activity 更新三个场景（开发计划:3010-3018）。这条约束规定的是「必须能在这个规模上工作」，不规定实现细节，也不是对当前实现性能的宣称：本设计集不含 benchmark 数据，任何「已达标」的说法都必须另给证据。

## 4. 设计条款的有效性

### 4.1 仍然有效

- **Identity-first**：Blueprint / Template / Instance 三层身份不混淆，不是"身份→状态→动作"的呈现顺序（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:102-108` 原句是三层身份的名单；顺序读法已作废），代码里体现为身份只取冻结 id（`packages/client/src/model/team-ui-snapshot.ts:21-24`）。
- **Team Tab 的固定段序（段序不变，成员改写见 §4.2）**：设计给的是 Team Header → Timeline → Members（含 contextual Instance Detail）→ Activity / Progress → Events（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:698-712`）；代码里是五个 `section`：timeline / members / governance（条件）/ activity / ledger，第五段由 Events 更名为 ledger（`packages/client/src/ui/TeamView.tsx:1638-1687`）。
- **账本是唯一时间序**：耐久事实行是唯一可排序的序列，事件流不再充当第二套时间线（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1494-1575` 对 `packages/client/src/state/team-ledger-store.ts:1-42`）。
- **Chat 与 Trajectory 的边界**：Team 事实不进 chat 节点，不合成 trajectory（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1576-1643`、`:1645-1677` 对 `packages/client/src/plugin/team-mount-core.ts:1-45` 的显式不注册）。
- **§38 的七词语义 + 无理由不灰按钮**：Unavailable / Denied / Suppressed / Locked / Degraded / Action required / Structural error 是七个不互替的说法（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2017-2063`）；前五个落在有效配置的状态词表（`packages/client/src/model/team-governance.ts:529-539` 对 §18.3 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1083-1094`），Action required 与 Structural error 落在兼容性徽标（`packages/client/src/ui/locales.ts:968-971`）；"没有理由不得出现灰按钮"落在 ack 的禁用加原因（`packages/client/src/ui/TeamGovernance.tsx:28-31`）。
- **生命周期动作矩阵（§40）**：五态 × 七动作的可用性表（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2191-2211`），代码只落了其中五列（send / followup / archive / restore / dispose）的逐态允许表（`packages/client/src/model/team-member-commands.ts:43-64`、`:66-73`）；Open Session / Create child instance / Edit runtime config 三列不在该表内，分别由打开、`member.create` 与字段变更生命周期承载。远程侧承载生命周期命令的字段集是 `{teamSessionId, instanceId}`（`packages/remote/src/contracts/params.ts:394-398`）；矩阵里的 `Yes` 只表示生命周期本身允许，policy 仍可在准入处拒绝（同表 `:2211`）。
- **外部硬策略的两句式文案**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1481-1490` 对 `packages/client/src/ui/TeamLedger.tsx:309-313`）。
- **Dock 的团队级读数**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:787-840` 对 `packages/client/src/model/team-dock-model.ts:16`、`:122`）。
- **宿主 seam 表**（冻结文档该节标题为「CORE PATCH BUDGET = 0 与 seam 表」，口号已于 2026-12-09 退役；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2339-2373` 对 `packages/client/src/plugin/team-mount-core.ts:1966-2045` 的四个公开 slot）。
- **状态来源表**：Team Header 是 Team 聚合投影，不读成员会话（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1989-2016` 对 `packages/client/src/model/team-ui-snapshot.ts:150-175`）。该章的正面规定同一条：**UI 不自行复算业务 authority**——Team 面的授权与策略只读 Team aggregate projection / Team policy resolver 的输出，禁止 client 用 Blueprint JSON、事件流或本地猜测重算 effective permission / policy（冻结 UI 设计 §37 `:1991`、`:2011-2013`）。
- **Member 的模型控制与 `pending next boundary`**：MemberInstance 的模型控制是 **Team 自有面**，不得把通用 addressed-subagent 的模型选择器当成权限绕过路径（冻结 UI 设计 §22.2 `:1225-1257`）；成员有在飞请求时切换模型，界面必须分别显示「当前请求：模型 A」与「下一请求：模型 B」，不得让人以为生成中的请求已经换模型（同处 §22.3）。这与 Architecture 不变量 30「模型在安全请求/步骤边界变化、在飞请求不变」是同一件事的两层写法（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2885`）。Root/Leader 的模型仍走宿主普通模型控制，Team UI 只在有效配置里显示其团队来源与约束（同处 §22.1）。

### 4.2 设计条款与实现的差异分类

判据只有一条：设计条款只能被**更晚的设计裁决**取代，且须带日期、决策者与替代出处（`AGENTS.md` §文档权威序判定细节 1–3）。代码与设计不一致本身**不是**裁决，更不能反推设计——`docs/design/CANON.md` §0 明确禁止「代码这样做，所以设计如此」。因此下面按四类分开登记，每类的处置不同。

- **真改写**：存在更晚裁决；冻结侧条款作废，改写侧必须写明裁决日期与决策者。
- **新增**：冻结侧没有可比条款；「改写」这个词用错了，应写成本轮新增的裁决。
- **实现缺位**：设计仍然 binding，代码没有接上；登记进 §5「实现空白」，**不构成取代**。
- **seam 缺失**：宿主公开面没有该能力；按 `docs/design/30-host-seams.md` 记 `CORE_SEAM_BLOCKER`，同样**不构成取代**——「做不出来」与「改主意了」是两件事。

#### 4.2.1 真改写（有更晚裁决）

| 设计条款 | 冻结侧 | 改写侧（裁决出处） | 裁决日期与决策者 | 理由 |
| --- | --- | --- | --- | --- |
| 整篇按冻结设计重写 UI 这条路线 | 冻结 UI 设计整体 | `docs/plans/finished/DSH_Agent_Team_vNext_P9_UI_T12_T24_Legacy_Reuse_Implementation_Test_Plan.md:19-66` | 2026-09（P9 裁决） / owner | P9 裁决改为「legacy 视图层保留 + 薄数据层 + 归一化 `TeamUiSnapshot`」，重写路线被否 |
| §31 零状态固定文案 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1718-1735` | `packages/client/src/ui/locales.ts:34-40`、`:387-393`（七归属词） | 2026-12-08 / owner | 单一固定文案无法表达七种归属事实；七词各自承担一种归属，且「只有权威读能说没有团队」本身是设计断言（§2.5） |
| §26.3 裁决词表（开放五值） | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1469-1479`（`allow` / `deny` / `escalate` / `request revision` / `other`） | 控制裁决闭集 `allow`/`deny`/`escalate`/`handoff`（`packages/tools/src/tools.ts:1074-1076`）、治理干预闭集 `allow`/`deny`/`escalate`/`acknowledge`（`packages/remote/src/contracts/params.ts:2472-2477`） | 无带日期的 owner 裁决：现值为两个闭集，属 §26.3 那句委派的实现事实 | 冻结侧把 label 集**委派**给最终 runtime vocabulary（§26.3 `:1471`），因此本行不是取代而是该委派的落地：开放词表在代码里被拆成两个**互不互换**的闭集：控制裁决的第四值是 `handoff`（把 leg 交给下一个审阅者），干预动作的第四值是 `acknowledge`（确认一条 WARNING）。冻结侧的 `request revision` 与 `other typed decision` 都**不单设值**：前者由 `deny` + 理由承载，后者由「闭集之外不接受」承载。冻结侧另一半仍 binding：decision 是协调事实、不等同实际 tool/model operation，`allow` 之后的真实 tool call 仍出现在该成员 Session 的 Trajectory（`docs/design/26-lifecycle-and-control.md:188`）。线上值只选择一个入口，从不构成权限（`packages/remote/src/contracts/params.ts:2463-2471`） |

#### 4.2.2 新增（冻结侧无可比条款，不是取代）

- **待裁决计数的口径**：§26.1 只规定「Team Header 与 Dock 显示 `1 pending decision`」与「点击进入 Team Events 的 pending-control filter」（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1447-1453`），**没有**规定这个数字怎么来。因此「只认投影的 `ledgerSummary.pendingControlCount`、禁止逐行求和」是 2026-12-08 的**新增裁决**（理由：账本不完整时逐行求和会虚增），不是对 §26.1 的取代；§26.1 的显示与「点击进入已过滤视图」仍 binding，跳转落地仍是实现空白（§5 末条）。
- **条件性 governance 段**：冻结侧五区里没有治理段；它是 additive 新增，不占五区之一，也不改变段序（§2.1）。
- **第五段的代码段键 `ledger`**：对象名仍是 `Team Events`（冻结侧 §43.1，`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2253-2270`），代码里的段键是 `ledger`（`packages/client/src/ui/TeamView.tsx:1638-1687`）。这是**同一面的两个名字**，不是更名裁决，也不是两个对象；§2.8 的对象名表因此仍然逐字有效。

#### 4.2.3 实现缺位（设计 binding、代码未接；明细与逐条状态见 §5）

- **§13 独立 Team Header**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:739-785`）：根视角与成员视角两个头部是设计裁决；当前没有独立视图 = 实现空白。它不需要宿主新 seam——Team 在自己的视图里就能渲染该头部，所以这一条**不得**记成 blocker，也**不得**记成「§13 已被改写」。
- **§10.3 准入受阻的五处呈现**（`:640-661`）：五处联动是设计要求，不是可选美化。
- **Dock 的待裁决跳转**（§26.1 的「点击进入已过滤视图」）：现状只做 tab 激活。
- **§32 两个 contextual 入口的第二处**：见 4.2.4。

#### 4.2.4 seam 缺失（`CORE_SEAM_BLOCKER`，不是设计改写）

- **§32 的 `conversation.session.header.actions` 入口**：冻结侧要求把两个 contextual 入口之一挂在 ordinary Session 的 header actions（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2347`）；宿主当前未提供该注册点。这是 `CORE_SEAM_BLOCKER`——「入口方案被改写」的说法不成立，`sidebar.footer.action` 与零状态按钮只覆盖另一处，不能顶替这一处（`04-decision-register.md` T13 #5 的「恰两个」）。
- **§10.3 五处联动所需的分点阻断 seam**：组合器当前只给一条 notice seam（`packages/client/src/plugin/team-mount-core.ts:285-294`）；要真做五处呈现需要 per-site 的阻断/惰性注册点，缺它即 blocker。

#### 4.2.5 §49 遗留两项

§49 第 3、5 项（代际/重连、事件游标）在冻结侧是遗留项（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2503-2516`），已由 v6 的新鲜度对与 D-5 前向游标**补齐形状**（`packages/remote/src/contracts/types.ts:100-123`）；这是补齐，不是改写。第 5 项的游标形状还落在 `packages/client/src/state/team-ledger-store.ts:1-42`；第 3 项的代际与重连退避落在 `packages/client/src/state/team-projection-store.ts:1-58`。

### 4.3 其余仍然 binding 的逐项条款

§4.1 列的是本篇正文已展开的条款；下列各条在设计侧有明确要求、此前没有在正文里落成裁决句，因此按「沉默不是废止」逐条补齐（裁决日期与决策者均为 **2026-08-29 / owner**，载体是冻结 UI 设计；没有更晚的显式废止）。**代码状态一列只写已核过的落点**：未核对者标 `证据不足`，不据此声称缺失（判据见 `40-implementation-status.md` §0.1）。

| 条款 | 当前裁决（binding） | 依据（冻结侧） | 代码状态 |
| --- | --- | --- | --- |
| 有效配置的词表 | 有效配置用 §18.3 的八个状态词——`Inherited` / `Overridden` / `Suppressed` / `Unavailable` / `Denied` / `Locked` / `Pending next boundary` / `Degraded`，**不得统一显示为 `Disabled`**；它与 §38 的七词是两套词表（八词是字段生效状态，七词是跨面的原因词汇），不得互相顶替 | 冻结 UI 设计 §18.3 `:1083-1096`；§38 `:2017-2063` | 八词落在 `packages/client/src/model/team-governance.ts:529-539` |
| Instance Detail 的第一屏 | 默认第一屏是 **Effective Configuration** 而不是 editor，每个字段显示 value / effective state / source 或 provenance / suppressed / unavailable / deniedBy / when change takes effect | 冻结 UI 设计 §18.1 `:1033-1051`，示例 §18.2 `:1053-1081` | 未接视图，见 §5 |
| override 编辑只写显式人工覆盖 | editor 的主语义是「用户明确设置当前 TeamSession / MemberInstance 的 durable override」；Autonomy Overlay 可查看但不得伪装成「用户刚刚设置的值」；`Reset override` 只移除显式覆盖并从下层重算，**不回写 Blueprint** | 冻结 UI 设计 §19.2 `:1110-1116`、§19.4 `:1128-1143` | 未接视图，见 §5 |
| TeamIntent 是创建期暂态 | Creation Panel 打开时 TeamIntent 存在而 Root Session 与 TeamSession 都不存在：Sidebar 不增加 Session row、不切 Chat/Trajectory、不伪造 SessionId、关闭面板不需要 archive/delete；七态 `EDITING` / `CHECKING_COMPATIBILITY` / `READY` / `WARNING_REQUIRES_ACK` / `FATAL` / `CREATING` / `CREATION_FAILED` 是 creation UI 状态，不是 TeamSession lifecycle；它的对象边界由 Architecture §7.1-§7.2 钉死：`!= TeamSession` / `!= Root Session` / `!= Agent` / `!= durable Team runtime identity`，且**任何 TeamIntent storage 都不得成为已创建 TeamSession 的 authority**，是否跨刷新持久化只是 UI/product 选择（Architecture §7.1-§7.2 `:513-553`） | 冻结 UI 设计 §5.1 `:310-325`、§5.2 `:327-341`、§5.3 `:343-350` | 证据不足 |
| WARNING 逐条四要素 | 每条 warning 必须显示 requirement owner / capability 或 route id / actual observed state / what will be degraded；Acknowledge 必须是明确动作、不得默认勾选；FATAL 不提供 acknowledgement；acknowledgement 是否仍匹配当前 environment generation 由 Host / Team runtime 判断，UI 不暴露 fingerprint hash | 冻结 UI 设计 §9.2 `:548-591`、§9.3 `:593-604` | ack 逐条 id 的读面未提供，见 §5 |
| §38 七词各自有定义 | `Unavailable` = 能力 / 路由当前不存在；`Denied` = 能力存在但有效策略禁止；`Suppressed` = overlay 已存但被更高当前治理层压制而不能生效；`Locked` = 字段在该生命周期边界后不可变；`Degraded` = 当前 generation 有已显式 ack 的兼容性警告；`Action required` = 新警告阻断新 Team work 准入；`Structural error` = 契约在当前基底下无法安全运行；并且禁止把上述任一情况变成没有 reason 的灰按钮 | 冻结 UI 设计 §38 `:2017-2063` | 七词的 UI 落点见 §4.1 |
| Dock 的边界 | Dock 只做 status + alert + navigation，不是第二套 Team control plane；展开态**最多**提供 perspective、running/settled counts、pending control count、compatibility alert、`Open Team`、`Review pending decisions`；禁止放完整 Timeline、event list、Blueprint picker、完整 override matrix、复杂 lifecycle editor | 冻结 UI 设计 §14.1 `:789-799`、§14.3 `:821-838` | 折叠态读数见 §4.1，展开态未接 |
| 创建面板的信息优先级 | 视觉优先级固定为 Blueprint identity > Workspace > Compatibility / blocking state > Initial work / handoff > AgentPreset 与 advanced runtime substrate；AgentPreset **不得**与 Blueprint 做成两个同等级的「团队选择器」；显示名用 `Runtime preset` 而非 `Team preset`，详细选择放 `Advanced`，`team` 只是推荐默认、不是 Team Mode 开关 | 冻结 UI 设计 §4.2 `:253-265`、§7.1 `:436-452`、§7.2 `:454-462`、§7.3 `:464-468` | 证据不足 |
| Template 的 Session defaults | `Session defaults` 按 template 作用域解析：默认值在实例创建时快照，后续 template 变更不影响已建实例；本 TeamSession 中从该 MemberTemplate **未来创建**的新实例默认使用该 session-local override，必须显示 `Applies to future instances only.` 与 `Existing instances are not changed.`；现存实例只能经各自 Instance Detail 修改 | 冻结 UI 设计 §20 `:1159-1181`、不变量 35 `:2412` | 证据不足 |
| Template row | 至少显示 display name / role、active / total count、quota summary、create `+`、template menu、可选 description；**模板行本身没有 runtime status** | 冻结 UI 设计 §16.2 `:945-956` | 分组与实例行见 §2.2；quota summary 与 template menu 证据不足 |
| 控制面读不到时的呈现 | 显示 `Team data unavailable` 加 Retry / Diagnostics，Team mutation fail closed，原生 Chat / Trajectory 仍可读，**不伪造空 Team**、**不静默把 Team Session 转成普通 Session**；binding 不一致时显示 `Team integrity error`，且不得自动猜测 `childSessionId` / `instanceId` 映射 | 冻结 UI 设计 §36.1 `:1938-1957`、§36.2 `:1959-1969` | 通用失败呈现见 §2.5；本节两条专门文案未接 |
| Sidebar 与 Session title | 只有真实 Root Session 创建后才作为正常 first-class Session 出现在 Sidebar，并继续使用原生 Session title 机制；UI **MAY** 在 row 上加小型 Team badge，但 Blueprint name 不得强行永久覆盖 Session title；Member child Session 不要求平铺进主列表，Team plugin 不得建立第二套冲突的 Sidebar hierarchy；TeamIntent 不出现在 Sidebar | 冻结 UI 设计 §35.1 `:1904-1916`、§35.2 `:1918-1928`、§35.3 `:1930-1932` | badge 与标题优先级证据不足 |
| 账本的分页与过滤 | 过滤至少覆盖 `All` / `Members` / `Lifecycle` / `Messages` / `Controls` / `Policy / Overrides` / `Compatibility` / `Progress` 八类，并可按 instance / template 过滤；大量历史必须支持 historical pagination / load earlier；实时新事件到达**不得**让用户当前查看的旧历史窗口突然丢失或跳回顶部 | 冻结 UI 设计 §27.4 `:1551-1566`、§27.5 `:1568-1572` | 分类过滤与裁决入口见 §2.2；分页口径证据不足 |
| legacy Team Session 只读（仅维护线，重构线由 T15 #7 取代） | 检测到既有 legacy Team Session 时顶部 persistent banner 显示 `Legacy Team Session · Read only` 与三句固定文案；允许 Open Chat、Open Trajectory、legacy summary、history nav、显式 export/import；**禁止**显示可执行的 `Resume Team` / `Restore Member` / `Create Member` / `Change PolicyState` / `Edit Team override` / `Continue legacy Team mutation` / `Upgrade in place`；迁移只能是显式的 data import/export 工作流，不得做成「Continue」按钮 | 冻结 UI 设计 §34.1 `:1860-1874`、§34.2 `:1876-1882`、§34.3 `:1884-1898` | 证据不足 |；archive / legacy metadata 不可读时的降级落在信息层而非状态层：退化为原生 Chat / Trajectory 仍可读，**不得**呈现为 Team 运行期错误，也不构成 blocker（任务分包 §29 `:1680`）
| lifecycle 与 residency 两轴 | 用户主界面只显示 Member lifecycle 五态 `CREATED` / `RUNNING` / `SETTLED` / `ARCHIVED` / `DISPOSED`；Agent residency（`resident` / `cold` / `resuming`）属次级 runtime diagnostic，只在 Instance Detail / Advanced runtime status 显示；默认 Members row **不得**把 `cold` 当成 lifecycle | 冻结 UI 设计 §24 `:1372-1398` | 五态与等待徽标见 §2.2；分轴呈现证据不足 |
| PolicyState 选择器所在的面 | 冻结侧把选择器放在 Team Header（`PolicyState` 段），并规定 impact preview 与「Policy controls the runtime governance envelope, does not represent task progress」的文案、禁止画成 stage 进度图；当前代码把选择器放进治理卡。**这不构成取代**：没有带日期、带决策者的更晚裁决说「选择器搬进治理卡」，按 §4.2 的判据这属于实现偏差而不是设计改写，冻结侧的文案与禁止项继续 binding | 冻结 UI 设计 §21.1 `:1185-1222`、§21.2、§21.3 | 治理卡落点见 §2.2 |

表格三列的分工：第一列是**主题**，第二列是唯一可执行的裁决句，第三列只指路。任何一行要改判，必须按 §4.2 的判据拿出更晚的、带日期的裁决；「代码现在是另一种做法」不是判据（`CANON.md` §0）。

TeamIntent 的字段面以冻结 Architecture §7.2 的八项为准，不得把 `29-remote-and-ui.md:433` 的「创建期暂态」一句当成它的全部内容：`intentId`（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:532`）、选中的 Blueprint revision（`:533`）、选中的 AgentPreset（`:534`）、default workspace（`:535`）、staged runtime/user configuration（`:536`）、compatibility result（`:537`）、本次创建尝试的 warning acknowledgements（`:538`）、可选的 Start-Team-from-Here handoff provenance（`:539`）；这八项与 §7.3 的四个 `!=`（`:544-551`）是两个面——否定面管「它不是 durable identity」，字段面管「它持有什么」，前者不能替代后者。

## 5. 实现空白

下列各项在设计里有明确要求，但当前代码里没有对应接线。每条一行，只指路，不展开，也不声称已修。此处 `【实现空白】` 取"设计有要求、代码无接线"这一宽口径，不在此文件内区分"构件缺失"与"构件存在但未接"；两者的细分判据与逐条归属见 `40-implementation-status.md` 的五个状态值与 `41-audit-findings.md` 的五类判据。

- **【实现空白】Team Header**：§13 的根头部与成员头部（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:739-785`）无独立视图，见 `40-implementation-status.md`。
- **【实现空白】准入受阻的五处呈现**：§10.3（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:640-661`）只有一条 composer notice（`packages/client/src/plugin/team-mount-core.ts:285-294`），组合器的阻断/惰性链未接。
- **【实现空白】`compatibility.ack`**：需要 `requirementId`，而可读的兼容性读是聚合的，ack 因此被禁用（`packages/client/src/ui/TeamGovernance.tsx:28-31`）；逐条 id 的读面未提供。
- **【实现空白】实例行的身份字段**：§16.3 要求标签、生命周期、活动指示、模型摘要、分组标记、实例级降级提示与当前视角高亮（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:958-973`）；实例行只渲染状态点、状态文案、`currentAction` 与等待徽标（`packages/client/src/ui/TeamMembers.tsx:341-359`），标签、模型摘要、分组标记三项都缺。
- **【实现空白】重复标签的短 id**：§16.4（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:974-986`）在实例行上无对应渲染。
- **【实现空白】Instance Detail / override 编辑 / 模型控制**：§18、§19、§22（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1031-1096`、`:1100-1155`、`:1225-1257`）无视图；`effectiveConfig` 只到数据模型与治理 lanes（`packages/client/src/model/team-ui-snapshot.ts:109`、`packages/client/src/model/team-governance.ts:530-551`）。
- **【实现空白】Fork UX**：§33 的一次性提示与 forked 成员零状态文案（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1812-1857`）无实现。
- **【实现空白】`team.ensureRootLive` 在受治理的根上端到端不可用**：端点、闭参数与宿主 port 都已接（`packages/runtime/src/plugin/vnext/root.ts:5657-5663`；port 缺失时 fail closed 为 `TEAM_REMOTE_TEAM_ROOT_LIVE_PORT_UNAVAILABLE`，`packages/runtime/src/plugin/s6-remote.ts:2279-2289`），但配置了中心的根会把非控制面命令归为 `AGENT_EXECUTION` 并拒绝（`packages/runtime/src/plugin/s6-command-classification.ts:117-121`；钩子只在 `hostSurfaceRefusalPoint("remote")` 存在时挂上，`packages/runtime/src/plugin/vnext/root.ts:5470-5486`，未配置中心的根照旧服务每一条命令，`:5468-5469`），所以「打开冷根即进入 Team 模式」在受治理的根上走不通、在未配置的根上可用——这是条件性空白，不是全局不可用。
- **【实现空白】权限覆写写读对**：`override.mutatePermission` 与 `override.getPermission` 只有端点与参数、没有客户端 wrapper（`packages/client/src/transport/team-remote-client.ts:516-610` 的语义表里两者都不在），也没有视图。
- **【实现空白】Dock 待裁决跳转**：Dock 的跳转只是 tab 激活（`packages/client/src/ui/TeamDock.tsx:1-13`），未带过滤器跳进账本。

## 6. 设计空白

冻结 UI 设计没有给出下列面的条款，因此它们既不是"已实现"也不是"实现空白"，而是设计层缺口；判据与逐条归属见 `41-audit-findings.md` 的五类判据与 `40-implementation-status.md` 的"未设计"状态值。

- **【设计空白】干预面的 UI 条款**：`intervention.list/get/act` 是 alpha.4 引入的端点（`packages/remote/src/contracts/catalog.ts:127-129`，登记见 `:120-126`），2026-08-29 的 UI 设计不可能覆盖；当前 `TeamInterventions` 的呈现形态没有设计锚点（`packages/client/src/ui/TeamInterventions.tsx:1-15`）。
- **【设计空白】权限管理视图的 UI 条款**：`override.getPermissionAdministration` 属 v8（`packages/remote/src/contracts/catalog.ts:252-256`），同样晚于冻结基线。
- **【设计空白】零状态根清单**：§31 只给单句归属文案与入口（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1720-1733`），没有规定"已存在的 Team 根"如何列出；实现给出的 roots 列表因此没有设计锚点（`packages/client/src/ui/TeamView.tsx:1167-1215`）。
- **【设计空白】设置段本身**：冻结 UI 设计没有给设置段任何条款——§45 的 public seam 表只有七个 surface（Team Tab / Team Dock / Start Team from Here / New Team 全局入口 / 外部 client 模块 / Team Remote / 原生 Chat-Trajectory），既没有 settings 段也没有段内内容（冻结 UI 设计 `:2339-2373`；全文 `settings` 只出现在树形草图 `:171` 与一个版面 mock `:2572`）。因此「设置段该写什么」与「设置段该不该作为 Team 面存在」同属设计缺口；`settings.section` 注册点（本篇 `:197`）与 `TeamSettingsSection` 是**实现事实**，不是历史上已定的 seam；当前渲染的是 legacy 文案（`packages/client/src/ui/TeamSettingsSection.tsx:1-11`）。

## 证据边界

- 逐行读过并以 `path:line` 引用的文件：`packages/remote/src/contracts/{catalog,params,types}.ts`、`packages/remote/src/handlers/{dispatch,register,catalog,ports}.ts`、`packages/remote/src/push/{index,generation}.ts`、`packages/remote/src/index.ts`、`packages/runtime/src/plugin/{s6-remote,host,blueprint-live-catalog}.ts`、`packages/client/src/transport/team-remote-client.ts`、`packages/client/src/state/{team-refresh-coordinator,team-projection-store,team-ledger-store,team-read-state,team-session-resolution}.ts`、`packages/client/src/model/{projection-adapter,team-ui-snapshot,team-dock-model,team-governance}.ts`、`packages/client/src/plugin/{team-mount-core,client}.ts`、`packages/client/src/ui/*.tsx` 与 `packages/client/src/ui/locales.ts`、`packages/client/src/index.ts`、`.agents/skills/team-blueprint-authoring/SKILL.md`、冻结 UI 设计全文。
- 只按行列范围读取、未逐行核对的：`packages/client/src/ui/TeamCreationPanel.tsx` 只读到前段（第 1–60 行）与端点调用处；`packages/client/src/ui/TeamMembers.tsx` 的分组标题只核到 `:497-498`；`packages/client/src/ui/NewTeamEntry.tsx` 只读到前 40 行。
- `packages/remote/src/push/` 只按"是纯算法"这一断言读了包自述与两个文件，未逐行读完全部 1056 行；凡涉 push 的陈述都限缩到"没有通道、只有判定"。
- 数字断言的口径：36 个端点以 `packages/remote/src/contracts/catalog.ts:80-133` 的条目为准；36 个客户端语义 wrapper 以 `packages/client/src/transport/team-remote-client.ts:516-610` 的语义表为准，覆盖 34 个端点（`team.create` 与 `team.getProjection` 各有两个视图），另有 2 个端点无 wrapper（`override.mutatePermission`、`override.getPermission`）；production port 数量以 `packages/runtime/src/plugin/s6-remote.ts:1043-1111` 的 23 个字段为准（`:993` 写 "sixteen"、`:2081` 与 `:5191` 写 "thirteen"，与字段数不一致，未采信），冻结库的注入口是十二个（`packages/remote/src/handlers/register.ts:68`）。`packages/remote/src/contracts/catalog.ts:61-78` 的 docblock 里那串历史方法计数没有当作事实使用。
- 未做的事：没有运行任何测试或构建；没有核对 `packages/*/dist/` 编译产物；本卷不引用任何其它检出或任务工作树；全部锚点相对仓库根，行号按 `CANON.md` §8 的行号快照生效。


## 附录：历史裁决补录（2026-12-10）

本附录按「最近一次决策为准」补入 `catalog.list` 的一条已裁呈现规则。它属于列表侧最重要的误报防线：列表**不解析文档内容**（`docs/design/29-remote-and-ui.md:149`），正因如此，「解析不了」这件事必须由状态枚举说清，而不能让坏文档看起来和健康文档一样。

- **不可解析的蓝图不得冒充 `migrationState: current`**。**当前裁决**：解析不了的蓝图不再在 `catalog.list` 里冒充 `migrationState: current`——降级为既有枚举 `unreadable`，并可选地带一个**只读** `broken`（一行原因，含文件名）；**健康条目逐字节不变**。列表仍然是身份级列举、不因解析失败而消失或改 id（`docs/design/29-remote-and-ui.md:147-149` 的契约不变）。**出处/依据**：`docs/TRIAL-GUIDE.md:62`。**被取代版本**：更早的形态让不可解析者在列表里保持 `current`，从而把「坏」显示成「健康」；该形态被这条裁决推翻。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **远程 DTO 的词表是封闭的 20 个码，消费方只按 `code` 分支**。**当前裁决**：contracts 层的错误词汇表**恰好 20 个**码，是一个封闭集合；消费方**只按 `code` 分支，永不按消息文本分支**。新增或改名一个码都是契约变更，不是实现细节。**出处/依据**：`docs/contracts/freeze-confirmation.md:44`（同页 `:43` 给出身份键与 `MALFORMED_DTO` 的对照）。**被取代版本**：无——设计集此前零落点，`docs/design/04-decision-register.md:465`（T4 第 9 项，仍 OPEN）只登记「该文件只冻结了『恰好 20 个错误码』这一数量」，`docs/design/04-decision-register.md:519` 自己承认「设计集尚缺错误码卷」；本条先把**词表的存在与消费规则**钉住，逐码清单仍属 OPEN。

- **跨进程值必须过无损 JSON 检查，违规回类型化码并带路径**。**当前裁决**：远程边界上的值必须通过无损 JSON 检查，违规以 `REMOTE_VALUE_NOT_JSON` 拒绝并给出**带路径**的 `details`；规范化字符串化按**排序后的键**。这与本篇正文第 6 条的兜底不冲突，两者是不同平面：contracts 的校验器抛出的是**类型化码**（走带闭词表 `code` 的第 4 条原码直传），正文第 6 条管的是**未经类型化**的成功值。**出处/依据**：`docs/contracts/freeze-confirmation.md:50`。**被取代版本**：无——本篇此前只有第 6 条那一层，没有 DTO 级码与路径 details 的规则，无损性被破坏时会表现为静默截断或换用别的码。

- **Dock 的「运行中」计数不得把 Leader 记进去**。**当前裁决**：运行中计数的分子只含**真实在跑的成员**；Leader 那一行必须被排除——Leader 的运行状态不是存下来的状态、而是每帧按耐久根推导出来的，把它计入会让空闲团队永远显示「1 运行中」。识别方式是模板种类加「无子会话」两个条件同时成立。**出处/依据**：`docs/trial/TRIAL-REPORT.md:66`（同页 `:49` 记了修复前后的 GUI 实测）。**被取代版本**：无——`docs/design/29-remote-and-ui.md:253` 只固定了**待裁决**计数的唯一来源（直接读耐久汇总、从不按行求和），`docs/design/29-remote-and-ui.md:215`、`docs/design/29-remote-and-ui.md:380` 只给文案模板；分子该含谁此前无陈述。

- **建队面板：零工作区必须披露风险，单工作区必须预选**。**当前裁决**：工作区为零时，面板必须**说明**「团队将落在默认工作区且没有登记行」这一风险，**不得**静默省略该字段；只有一个工作区且未选会话时，必须**预选**它。**出处/依据**：`docs/trial/TRIAL-REPORT.md:63`（量化结果见同页 `:117-118`：`workspace.json` 从不存在变成一行、面板字段可见且已预选）。**被取代版本**：无——`docs/design/29-remote-and-ui.md:223` 只规定该字段显示名是 `Default workspace` 而不是 `Team location`，以及创建失败后必须保留真实 TeamSession；「零行规则藏字段」「单行预选」此前不可判定，只能靠试用报告当需求。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 从会话建队的两个入口共用同一建队面板

当前裁决：两个 contextual 入口——普通会话 Team 零状态与普通会话 header action——进入同一个 Team 拥有的建队面板，两者的差异只在预填 source Session、workspace 与 handoff 信息，不得据此产生第二套建队语义或第二个面板。

出处：docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:196-200

被取代：无

覆盖：36#51

### G.2 从会话建队的五项预填默认值

当前裁决：从会话建队时，建队面板固定预填 Default workspace = 来源会话的工作区、Source session = 来源会话、Handoff 默认开启、Blueprint 由用户选择、Runtime preset 取 team 友好默认值；这五项是默认值契约，只有用户显式改动才偏离默认。

边界：预填值不得改变建队语义，来源会话不被转换、不挂 TeamSession。

出处：docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1753-1761

被取代：无

覆盖：36#529, 36#530

### G.3 投影的最小暴露面

当前裁决：TeamProjection 的最小暴露面固定为 15 项——TeamSession、蓝图快照、Leader、MemberTemplates、MemberInstances、lifecycle、residency（若暴露）、workspace、活动区间、compatibility/admission、effective overrides/config、control state、coordination facts、Team ledger/events、legacy 只读状态；缺任一项即投影不完整，UI 不得自行补齐。

出处：docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:2019-2036

被取代：无

覆盖：37#593

### G.4 未知事实类型的账本安全行

当前裁决：账本遇到未登记或未来的事实类型时只渲染通用的安全行，字段恰为 factType、sequence、createdAt；payload 只显示 lossless-safe 的序列化摘要，不猜 actor 与会话关联，整面板不得因此抛错。

出处：docs/plans/finished/DSH_Agent_Team_vNext_P9_UI_T12_T24_Legacy_Reuse_Implementation_Test_Plan.md:886-891

被取代：无

覆盖：39#224

### G.5 账本过滤的作用域与披露

当前裁决：账本过滤只作用于已经加载的账页，不是服务端全局检索；账本不完整时必须在过滤结果处显式披露范围，固定文案为 `Showing matches in loaded history`。

边界：该披露不得被省略，也不得改写成暗示全库搜索的措辞。

出处：docs/plans/finished/DSH_Agent_Team_vNext_P9_UI_T12_T24_Legacy_Reuse_Implementation_Test_Plan.md:1190-1198

被取代：无

覆盖：39#309, 39#310, 39#311, 39#312

### G.6 handoff 的完成条件

当前裁决：`handoff.create` 返回 completed 之前，必须已经创建并启动真实的目标 Root Agent，且冻结的交接 surface / summary 已经通过真实 Agent 输入面被接受；只创建 TeamSession 与根绑定并返回身份不算完成。

边界：以「无交接继续」方式返回时，回执必须显式标注该形态，不得与带交接的 completed 同名；两个必要条件任一未满足时只能返回带类型的失败结果，不得退化为成功身份。

出处：docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1415-1432, :1463-1473

被取代：无

覆盖：40#434, 40#449, 40#450, 40#451, 40#452

### G.7 handoff 的投递身份与去重

当前裁决：handoff 身份固定为 canonical(sourceSessionId, requestToken)；同一来源会话与同一 requestToken 的重复投递必须收敛到同一目标身份，禁止静默双投，不同来源即使 requestToken 相同也必须是不同身份。

边界：若采用 at-least-once 投递，去重契约必须显式定义；调用方对同一 requestToken 观察到的是同一身份，而不是两个 Team。

出处：docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1358-1411, :1475-1481

被取代：无

覆盖：40#453, 40#454, 40#455

### G.8 工作区附加失败属于部分创建

当前裁决：Workspace attach 失败属于部分创建——已铸出的 TeamSession 与 Root 身份保留，重试只对相同 root 与相同 workspace 幂等重驱 attach，结果以带类型的建队结果表达，UI 不得自行猜测创建成败。

边界：重试不得再铸第二个 TeamSession 或第二个 Root；身份保留不等于建队完成，UI 必须按 typed outcome 区分已创建与已附加。

出处：docs/plans/finished/DSH_Agent_Team_vNext_Team_Create_Root_Work_Workspace_Fix_Plan_20260905.md:1660

被取代：无

覆盖：43#441

### G.9 内部授权事实不进入 Team Events

当前裁决：账本事实是权威与审计记录，不是用户活动；内部授权类事实（含 artifact-read-granted）只保留在 TeamLedger / raw ledger 中，不进入 Team Events 段。

边界：这类事实若必须成行，只渲染安全摘要，不得出现 locator、targetKeyDigest、versionDigest 或来源 provenance，也不得用通用 JSON 展开把内部状态倒进 Events。

出处：docs/plans/finished/PR26-supplemental-fix-guide.md:341-383, :521-525

被取代：无

覆盖：49#88, 49#92, 49#96, 49#97, 49#98, 49#99, 49#141, 49#142

### G.10 Team 面的单一内容列与宿主宽度轴

当前裁决：Team 面的 timeline、members、governance、activity、ledger 五段共用同一条内容列，宽度取自宿主会话共享的 `--dsh-chat-content-width` 轴；不得改回 JS 测量，不得给 Governance 单独打补丁，窄宽下不得出现横向溢出。

边界：section 标题与卡片必须一起跟随该宽度轴，Governance 与其它 section 的几何行为一致。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:18-24, :92-102

被取代：无

覆盖：50#5, 50#22, 50#25, 50#26

### G.11 成员命令对话框复用宿主共享 Modal

当前裁决：成员命令对话框只复用宿主共享的 Modal primitive，portal 到 document.body、mask、Escape 关闭与 role=dialog 全部由该 primitive 提供；不得自制第二套 overlay / mask / portal。

边界：窄宽下对话框内的按钮与表单控件完整可见、无右侧越界；ARCHIVED 状态的真实恢复仍按既有契约直接执行，不改成确认对话框。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:26-34, :225-248

被取代：无

覆盖：50#6, 50#62

### G.12 成员行动作簇的可收缩判据

当前裁决：成员行的 action 簇必须真正可 shrink，窄宽下所有按钮完整可见，可折行或独占第二行；判据是完整可见优先于强行排在同一行。

边界：不得裁剪按钮、不得用横向滚动兜底、不得隐藏动作或改变动作集合与顺序。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:252-327

被取代：无

覆盖：50#69, 50#84

### G.13 建队 preset 名单按宿主三值口径裁剪

当前裁决：建队面板与成员创建的 preset 名单严格按宿主 `modeSelectionEnabled` 的三值口径裁剪：显式 `false` 时只给可用且为默认（`isDefault`）的那一个 preset，`true` 或字段缺失时给全部可用 preset 并保留 chooser，缺失按启用处理、不得当作关闭。

边界：名单只能来自宿主 roster，客户端不得硬编码（例如只返回 `standard`）；关闭态下不提供模式切换、默认 preset 自动选中，UI 不得表现为「可选多个 preset」。

出处：docs/plans/finished/PR29-review-supplement-fix-guide.md:192-251, docs/plans/finished/PR29-review-supplement-fix-guide.md:265-268, docs/plans/finished/PR29-review-supplement-fix-guide.md:274-276, docs/plans/finished/PR29-review-supplement-fix-guide.md:282-285, docs/plans/finished/PR29-review-supplement-fix-guide.md:400-404

被取代：无

覆盖：51#59, 51#78, 51#85, 51#88, 51#128, 51#129, 51#91

### G.14 关闭模式选择用 default-only 表达

当前裁决：关闭模式选择的落地形态是 default-only，禁止以空 roster 表达「选择已关闭」。

边界：roster 为空只表示「宿主没有可用 preset」；「chooser 关闭」与「无可用 preset」是两种状态，UI 必须可区分，不得合并成同一个空态。

出处：docs/plans/finished/PR29-review-supplement-fix-guide.md:255-257, docs/plans/finished/PR29-review-supplement-fix-guide.md:287, docs/plans/finished/PR29-review-supplement-fix-guide.md:307

被取代：无

覆盖：51#80, 51#81, 51#92, 51#99

### G.15 无可用默认 preset 时明确失败

当前裁决：关闭模式选择且不存在可用默认 preset 时必须 fail-visible，不得静默降级，也不得回落到第一个可用 preset 或 `minimal` 之类的替代 preset。

边界：默认 preset 损坏同样走明确失败，不得因另有一个可用 preset 就替换默认行；判定「是否存在默认行」时不因该行损坏而把它当作不存在。客户端不得替宿主决定 preset policy，因此任何自动替换默认 preset 的行为都不成立。

出处：docs/plans/finished/PR29-review-supplement-fix-guide.md:348, docs/plans/finished/PR29-review-supplement-fix-guide.md:360-364, docs/plans/finished/PR29-review-supplement-fix-guide.md:419-422, docs/plans/finished/PR29-review-supplement-fix-guide.md:435-437, docs/plans/finished/PR29-review-supplement-fix-guide.md:875-879

被取代：无

覆盖：51#109, 51#114, 51#115, 51#134, 51#139, 51#272

### G.16 实例行动作的 Modal 与直接命令分界

当前裁决：实例行的动作按交互面分两类：`message`、`followup`、`archive`、`dispose`、`create` 一律经宿主共享的 Modal 原语承载，`ARCHIVED` 状态的 `restore` 是直接命令、不弹确认 Modal。

边界：`SETTLED` 行的「恢复…」是 `followup` 的 lifecycle 标签，点开的是「发送新工作 / 跟进」Modal，不得接到 restore 命令上；`restore` 的迁移是 `ARCHIVED` → `SETTLED`，不因为「每个按钮都要有视觉反馈」而加确认步骤。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:386, docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:400-406, docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:420-421

被取代：无

覆盖：50#106, 50#112, 50#113, 50#119

### G.17 主视图会话保留优先推导

当前裁决：主视图会话的推导顺序是保留优先：上一个 current id 仍被主视图保留时继续用它，否则才在目录里按 id 找新的主视图。

边界：刷新、重连与目录代际更替的窗口内，catalog 暂时缺席而保留信息仍指向该 id 时，不得清空 current，也不得清 Team 打开态标记。

出处：docs/plans/finished/PR29-review-supplement-fix-guide.md:518-534, docs/plans/finished/PR29-review-supplement-fix-guide.md:552-557, docs/plans/finished/PR29-review-supplement-fix-guide.md:885-888

被取代：无

覆盖：51#141, 51#175, 51#275

### G.18 打开态标记清理晚于保留释放

当前裁决：打开态标记只在保留真正归零后才允许清理，标记清理必须晚于保留释放；这套会话状态推导镜像宿主 ui-session 的既有模型，客户端不得另立第二套状态模型。

边界：仅当该根不再被任何主视图保留时，才复位该根的 Team / ordinary 标记；目录暂时消失不构成保留释放。

出处：docs/plans/finished/PR29-review-supplement-fix-guide.md:518, docs/plans/finished/PR29-review-supplement-fix-guide.md:520, docs/plans/finished/PR29-review-supplement-fix-guide.md:554-557, docs/plans/finished/PR29-review-supplement-fix-guide.md:892-895

被取代：无

覆盖：51#165, 51#166, 51#176, 51#277

### G.19 读链帧权威与活性权威分离

当前裁决：一次读取的响应有两个权威面——帧权威由代际判定，活性（状态与错误面）权威由请求完成顺序判定：某响应对应的请求序号已被更晚完成的请求取代、且该响应未产生可应用的帧时，它不得改写状态、错误、评估与重试面，错误响应也不例外。

边界：反向同样成立——较旧的 duplicate / stale 响应不得清除较新的错误，较旧的 foreign / inconsistent 响应不得把较新的成功降级；但旧请求返回了更高代际的权威帧时仍按代际裁决应用，不得因序号较旧而丢弃。

出处：docs/plans/finished/PR34_phase1_followup_fix_guide.md:72-105, docs/plans/finished/PR34_phase1_followup_fix_guide.md:132-155

被取代：无

覆盖：53#22, 53#25

### G.20 实例行动作列完整可见

当前裁决：实例行动作区改用换行布局时四条约束同时成立：不改变操作集合、不改变动作顺序、不隐藏任何动作、不靠横向滚动解决溢出；窄宽度下每个按钮完整可见。

边界：动作区可以独占整行、可以改成网格或第二行动作区，「完整可见」优先于「强行挤在同一行」；布局以真实浏览器截图验收，不以 CSS 推理代替。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:313-325

被取代：无

覆盖：50#86

### G.21 Team 视图与宿主共用内容列

当前裁决：Team 视图与宿主会话共用同一内容列并跟随宿主的会话内容宽度设置，五个 section 的标题与卡片左缘对齐该列，治理区不独占全宽，标题不锚定页面最左缘。

边界：内容列被拖窄时，五个 section 连同各自的 section title 与治理区同步缩窄，不得有任何区域单独留在全宽，也不得因此产生水平滚动条。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:535-538, docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:562-566

被取代：无

覆盖：50#154, 50#162

### G.22 窄视口不溢出只垂直滚动

当前裁决：窄视口下 Team 视图保持在 viewport 内，卡片与标题不被右侧裁切，不产生 48 像素级溢出，页面级滚动条只允许垂直方向。

边界：组件自身已声明的水平手势不在禁令内——窄屏 Timeline 的触控平移与缩放、创建面板的全屏 sheet 仍然成立，禁止的是由页面布局产生的横向滚动。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:592-595

被取代：无

覆盖：50#172

### G.23 读状态值的六格闭形状

当前裁决：`team.getReadState` 的返回值是六格闭形状——`relation`、`teamSessionId`、`memberInstanceId`、`disposed`、`durableGeneration`、`liveToken`；少一格或多一格都是契约缺陷。

`relation` 为 `team-root` 或 `team-member` 时，`durableGeneration` 必须是正整数、`liveToken` 必须是非空的 `lt-v1-*` 字符串；`relation` 为 `none` 时，这两格必须同为 `null`，一格非空即违约。

只有前五格、没有 `liveToken` 的形状不成立：同一 durable generation 内的 resident → cold 变化在五格下不可见，轻量探针因此测不到 live-only 变化，客户端只能每轮拉完整投影才能发现驻留变化。

出处：docs/plans/finished/PR35_phase2_followup_fix_guide.md:247-313

被取代：五格形状（`relation` / `teamSessionId` / `memberInstanceId` / `disposed` / `durableGeneration`，无 `liveToken`）——docs/plans/finished/PR35_phase2_followup_fix_guide.md:249-268 记录它无法发现同代 resident → cold，已被本形状取代。

覆盖：55#61, 55#62, 55#68, 55#74, 55#77

### G.24 同一时刻两个读端点的新鲜度逐一相等

当前裁决：同一时刻对同一个 Team 取 `team.getReadState` 与 `team.getProjection`，两者的 `durableGeneration` 必须逐一相等，`liveToken` 也必须逐一相等；任一格不等即读链缺陷，不得解释为"两个端点各看了不同快照"。

这条不变量与"单个投影响应内同快照"是两条：前者管两个端点在同一时刻的一致性，后者管一个投影响应内部的成员活动与新鲜度同源。

出处：docs/plans/finished/PR35_phase2_followup_fix_guide.md:339-350

被取代：无

覆盖：55#86

### G.25 每个读端点只取一次本 Team 的 live 快照

当前裁决：`team.getReadState` 与 `team.getProjection` 各自只对本 TeamSession 取一次 live 快照——读状态走耐久归属解析加一次本 Team 快照算 token，投影走本 Team 聚合加同一次本 Team 快照算 token，一次投影响应内的成员活动与 live token 必须描述同一份物化快照。

两个端点之间是两次独立快照，跨端点的一致性由"同一时刻两个读端点的新鲜度逐一相等"那条约束；单个端点内部不得取两次快照再拼接。

出处：docs/plans/finished/PR35_second_followup_fix_guide.md:1001-1046

被取代：无

覆盖：56#272

### G.26 策略态的可用迁移读被寻址 Team 的绑定蓝图

当前裁决：`policyState.get` 返回的 `availableTransitions` 必须读取被寻址 Team 所绑定蓝图的状态闭集，不得读取宿主启动时或默认团队的蓝图。

判据是对 B 团队读策略态只出现 B 的迁移，把 A 团队的状态名用到 B 上必须失败；同一宿主内多个 Team 各自绑定不同蓝图时，这条同时是隔离判据。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:660-694

被取代：无

覆盖：70#201

### G.27 兼容性探测绑定目标团队权威

当前裁决：`compatibility.get`、`compatibility.reprobe` 与 `compatibility.ack` 的探测必须绑定被寻址 TeamSession 的目标团队权威——目标团队绑定的蓝图、同一套仓库与环境事实——并与生产准入互斥在同一条团队操作链上。

硬判据是对 B 团队探测不得读到 A 团队的状态，也不得把 A 的确认、指纹或探测结果复制给 B；解析不到目标团队时按已登记的 typed unavailable 失败关闭，不得回退到宿主启动时的探测权威。

出处：docs/plans/finished/dsh-agent-team-repair-guide-20260927.md:142-220

被取代：无

覆盖：236#13

### G.28 普通打开准备的返回形状与放行条件

当前裁决：`team.prepareOrdinaryOpen` 的返回是闭形状 `{rootSessionId, permitted: true}`，`permitted` 为 `true` 才放行普通打开；缺该字段或值为假即不放行。

它是一次性放行凭据而不是持久状态：放行只覆盖紧接的那次普通打开，未使用即按有效期到期。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:1288-1303、:1740-1742

被取代：无

覆盖：76#320

### G.29 普通打开准备只接受 Team 自有根

当前裁决：`team.prepareOrdinaryOpen` 的 handler 必须先过 Team 归属断言，只允许 Team 自有的根；非 Team 根一律失败关闭，不发放行凭据。

归属断言先于端口调用与凭据发放；顺序颠倒会让非 Team 根拿到可用的放行。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:1305-1330

被取代：无

覆盖：76#323

### G.30 普通打开仍有一次 Team 控制面调用

当前裁决：普通打开路径不执行 Team ensure，但仍调用一次 `team.prepareOrdinaryOpen` 这条 Team 控制面 RPC，"普通打开零 team.* 调用"的说法与该事实相反。

产品可见后果是控制面不可用会挡住普通打开而不是被绕过；因此该路径的失败呈现必须落在打开动作上，不得宣称普通打开与 Team 控制面无关。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:1740-1758

被取代：无

覆盖：76#475

### G.31 环境探测的必需事实域

当前裁决：`intent.probe` 的 `environmentFacts` 必须覆盖 MCP 可用性、相关工具可用性、技能可用性、模型路由、团队结构五个域，以及蓝图声明的其余需求域。

缺域按 `available: false` 处理，不得由宿主替客户端补事实；事实由客户端先取宿主事实并自行组装，这是建队前探测的输入闭合要求，不是可选提示。

出处：docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:1186-1199

被取代：无

覆盖：217#362

### G.32 宿主写者冲突落闭词表既有码

当前裁决：宿主写者冲突——已注册 agent、`SessionAlreadyOwnedError`、`session/writer-held`、`already owned by an active write handle` 这几种形态——必须映射到闭词表里已有的码，不得被兜底改写成 `internal-error`。

优先复用既有的"根在 Team 之外"码；只有确实需要新的用户可见差异时才新增码，且新增码属于契约变更而不是实现细节。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:1419-1449

被取代：无

覆盖：76#360

### G.33 六个读面与运行期权威同源

当前裁决：配置检视、有效配置、运行期能力状态、需求与恢复状态、控制复核载荷、账本事件六个读面必须与运行期权威同源，UI 不得自行拼装或复算。

同源的含义是同一事实只有一个读出点：任一面出现与权威不同的值即为该面缺陷，而不是"另一个视图口径"。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:1027-1040

被取代：无

覆盖：72#290

### G.34 授权事实只留账本作权威与审计

当前裁决：`artifact-read-granted` 这类授权事实只以 TeamLedger 为权威与审计载体，不得进入用户可见的生命周期与活动语义，也不创建控制请求或控制裁决。

若它以通用账本行出现，必须保持默认紧凑一行，且不透明目标与版本摘要不得作为有意义的 UI 数据呈现。

出处：docs/plans/finished/implementation-guide-strict-read-core-spill.md:221-227、docs/plans/finished/dsh-agent-team-repair-guide-20260927.md:118-140

被取代：无

覆盖：80#56, 80#57

### G.35 控制类别计数不等于审批或待裁决计数

当前裁决：`byCategory.control` 包含授权类事实，因此它既不等于人工审批计数、也不等于待裁决计数；待裁决数只读投影的 `ledgerSummary.pendingControlCount`。

授权事实归入既有 control 类别并继续在 Events 面板隐藏，隐藏只作用于展示行，不触碰 raw 计数与分页，`totalEntries` 等于各分类之和这条恒等式保持成立。

不得新增"未知事实归 control"的兜底，也不得让分类为 control 推出待裁决加一。

出处：docs/plans/finished/dsh-agent-team-repair-guide-20260927.md:110-140

被取代：无

覆盖：236#31

### G.36 Recovery 复核调用必须无损展示

当前裁决：Remote 与 UI 必须无损展示 Recovery 复核调用的载荷、其摘要与裁决结果三者，不得只显示结论。

旧请求没有复核载荷字段时保持既有语义，不得伪造空的载荷或摘要。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:618-630

被取代：无

覆盖：72#175

### G.37 命令成功的业务回执与读回结果分离

当前裁决：治理命令与成员命令成功后，必须分别呈现业务回执与读回结果；读回失败只降级读面，不得重发原 mutation，也不得静默吞掉。

读回成功同样不得用一个成功提示合并两件事；读回失败必须落在该命令的状态面上，例如"重新检查已完成，但团队视图更新失败"。

出处：docs/plans/finished/dsh-agent-team-repair-guide-20260927.md:257-273

被取代：无

覆盖：75#80

### G.38 读链的帧权威与活性权威分离

当前裁决：读链的帧权威由代际裁决单独决定，UI 的活性与错误权威由请求完成顺序单独决定，两者不得合并成一条"请求序号落后即整体短路"的规则。

帧权威：可应用的权威帧才更新帧，重复或过期不修改帧，外来或不一致不应用帧；活性权威以已完成的最大请求序号为基线，不由响应到达顺序决定。

反例：较旧请求先发出、后返回代际更高的权威帧时，该帧仍应被应用；把序号落后当作整体短路会错误丢弃它。

出处：docs/plans/finished/PR34_phase1_followup_fix_guide.md:109-154、:95-105

被取代：无

覆盖：53#35, 53#42, 53#43

### G.39 账本刷新的触发与手动强制重读

当前裁决：账本的自动刷新只有一个触发条件——耐久代际前进；live-only 变化与重复 tick 都不刷账本。

手动强制刷新必须额外强制重读账本一次，即使耐久代际没有前进；否则"投影已是同代、账本上次读取失败"的用户点刷新后账本永远不重读。

出处：docs/plans/finished/PR35_phase2_followup_fix_guide.md:525-575

被取代：无

覆盖：55#131, 55#141

### G.40 归属解析先收齐全部匹配再判定

当前裁决：`team.getReadState` 的归属解析必须先收齐全部匹配再判定：零条匹配为 `none`、一条为 `team-member`、两条及以上为带类型的冲突错误；禁止首匹配即成功，也禁止把冲突折叠成 `none`。

同一个根同时出现在启动根与已列根清单里只计一次，去重不得靠"先看到就返回"实现。

冲突必须失败关闭为进闭词表的类型化错误，异常不得伪装成 `none`。

出处：docs/plans/finished/PR35_phase2_followup_fix_guide.md:700-757

被取代：无

覆盖：55#198, 55#199

### G.41 诊断只携带定位字段

当前裁决：投影诊断只携带定位字段——`teamSessionId`、`sequence`、`factType`、`sourceEpoch`、`method`、请求关联 ID——禁止携带工件正文、locator、摘要、环境秘密与完整堆栈。

业务成功与刷新失败分开呈现；未知异常按安全边界包装，内部原因与堆栈只进宿主诊断。

出处：docs/plans/finished/dsh-agent-team-repair-guide-20260927.md:540-548

被取代：无

覆盖：75#159

### G.42 live 驻留覆盖按 TeamSession 作用域取数

当前裁决：live 驻留覆盖按 TeamSession 作用域取数：读取入口的闭签名只有一个参数——本 TeamSession 标识，数据源只有本 Team 的成员驻留行，禁止维护宿主级全 Team 合并的映射。

对 Team A 的投影只能读到 Team A 的 live 命名空间，跨 Team 读取即违约；返回值不得混入其他 Team 的驻留。

若保留宿主级快照，其键必须是完整成员身份而不是队内实例标识——实例标识只在队内唯一，合并后会把两个 Team 的同名成员压成一个值。

出处：docs/plans/finished/PR35_second_followup_fix_guide.md:50-60、:100-160、:196-225

被取代：无

覆盖：56#12, 56#30, 56#31, 56#39, 56#52

### G.43 成员模型三面数值一致

当前裁决：同一成员上，实际请求所用模型、有效配置里的模型值、成员模型状态里的当前值三者必须相等；不相等即投影缺陷。

模型切换只在安全请求或步骤边界生效：在飞请求期间界面必须分别显示"当前请求：模型 A"与"下一请求：模型 B"，三面相等说的是当前请求那一面内的一致，不得把下一请求的值显示成当前请求的值。

出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:2096-2106

被取代：无

覆盖：69#623
