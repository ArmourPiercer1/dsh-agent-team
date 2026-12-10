# 20 对象模型：TeamBlueprint、TeamSession、TeamDomain、MemberInstance

> 本篇承载 `04-decision-register.md` 的 15 条当前裁决：T1 #1–#5 / #16–#17、T2 #4、T3 #8、T12 #12；第 230 轮补入 5 条：T1 #7、T1 #9、T1 #10、T1 #11、T2 #10。按对象与不变量重排；逐主题台账是 04 的对应 T 行。
> 锚点基线：2026-12-09 当前树（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径）。本文的代码与 `docs/` 历史文档锚点按当前树回读；`docs/design/` 内的互引行号按本卷当前树复核（该集入库于其后的 `aaff8cc49`）。语义**来源**是 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`（下称「20260829 Architecture」）——按 2026-12-09 裁决它是**历史基线**，不是语义权威；它的论题上若有更晚的决策，当前裁决以 `docs/design/04-decision-register.md` 的 T1–T4 行为准。形状权威是当前 `packages/` 代码。
>
> 责任边界：本文只写四个概念的**定义、身份、不变量、彼此的生命周期关系与命名法则**。蓝图逐字段闭合表归 21，权限的层级与算式归 23–25，成员/工作单元的状态机与控制请求归 26，存储域与日志归 28，remote/UI 的身份呈现归 29，「设计声称 vs 代码实际」的逐条表归 40/41（本文只在 §7 给指针，不展开）。

## 0 结论先行

Team mode 的对象模型是一条单向的**归属链**，不是四个并列实体：

```text
TeamBlueprint（可保存、可版本化的定义）
      ↓ 被冻结为一个不可变快照
TeamSession（= Root Session 的 Team 绑定） + TeamDomain（durable control-plane sidecar）
      ↓ 在其上产生
MemberInstance（durable Team 身份 + 一个 child Session + 0..1 个活 Agent）
```

四个概念各自守一条边界：`TeamBlueprint` 只回答「这支团队是谁、允许怎样产生和治理运行实例」（冻结 Architecture `:302-304`），不回答「这次运行发生了什么」；`TeamSession` 只回答「哪个 Root Session 绑定了哪一份确定的蓝图 revision」（`:582-593`），不持有成员生命周期；`TeamDomain` 只回答「跨 Session 的 Team 事实存在哪里」（`:1020-1030`），不是第二个 Agent Session 数据库；`MemberInstance` 只回答「团队里哪个可寻址、可继续对话、可被治理的执行实体」（`:731-740`），不等于 DSH 的 continuable subagent activation（`:789-796`）。

身份与可变性可以压缩成一句话：**蓝图内容冻结成哈希，TeamSession 冻结成快照引用，成员冻结成组合键；运行期可变的只有生命周期、活动版本与蓝图之外的派生记录。**

## 1 四个概念各自回答什么

### 1.1 TeamBlueprint / 可保存、可版本化的团队定义

冻结 Architecture 给的原文定义是「一个完整、稳定、可复用、可版本化的团队定义」，并显式排除两种误读：「它不是某次运行，也不是某个 workspace 的 roster」（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:298-306`）。这句话决定了它的归属：蓝图描述**可能产生什么实例**，不描述**已经存在哪些实例**。

代码里的 `TeamBlueprint` 是一个已验证、规范化、深冻结的纯数据接口（`packages/domain/blueprint/src/types.ts:402-409`）。它的身份三字段是 `blueprintId`、`revision`、`contentHash`（`types.ts:435-439`），文件顶部注释把「TeamSession 把它冻结为不可变快照」写成该对象的用途（`types.ts:404-408`）。语义面其余字段是 `leader`、`members`、`requirements`、`teamRequirements?`、`teamEnvelope?`、`memberEnvelopes`、`permissionMutationEnvelope?`、`teamHardEnvelope?`、`policyStates`、`quotas?`、`capabilityPolicy?`、`metadata`、`toolBindings?`（`types.ts:441-515`）。`schemaVersion` 的现行联合类型是 `3 | 4 | 5`（`types.ts:433`），支持集与退役集见 `packages/domain/blueprint/src/schema.ts:95`、`:148-150`。

蓝图在作者侧是**可保存的源文档**，不是内存对象：作者写 YAML、本地校验、再交给 host 作为 blueprint authority，落点是「文档文本 → 解析 → 规范化 → hash → 快照 ref」（解析流水线见 `packages/domain/blueprint/src/validate.ts:1768-1804`，哈希与快照引用见 `packages/domain/blueprint/src/hash.ts:167-181`、`packages/domain/blueprint/src/snapshot.ts:27-39`）。这解释了为什么同一个「蓝图」在不同层有不同形态：磁盘上是文本，解析后是深冻结对象，绑定时是三元组引用（§2.7）。

版本法对身份有直接影响：一份文档只声明一个 `schemaVersion`，不存在两版共存，也不存在原地升级，要改就写新 revision（`docs/BLUEPRINT-VERSIONS.md:18`、`:28-31`）；现行推荐 `5`，`3`、`4` 为 accepted legacy，`1`、`2` 为 defined-but-retired 且被拒为 `BLUEPRINT_MIGRATION_REQUIRED`（`docs/BLUEPRINT-VERSIONS.md:10-16`）。对对象模型而言这意味着：**版本是内容身份的一部分，不是解析器的偏好**（§2.5）。

它明确**不拥有**六样东西：raw Cordis composition、plugin package graph、DSH AgentPreset implementation、live Agent handles、Session history、runtime MemberInstance roster（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:362-371` 的排除表逐项列出，与「不是某次运行，也不是某个 workspace 的 roster」同源）；下面四条不是另一份清单，而是这四个对象边界上的展开。

- **没有运行实例**。冻结 Architecture 的「不是某次运行」（`:306`）是语义裁决；代码侧的证据是 `TeamBlueprint` 里没有任何 `instanceId`、`childSessionId`、`lifecycle`、`AgentPreset` 字段（`types.ts:409-518` 整段）。
- **没有活体 Agent 或 Session 句柄**。解析结果是纯数据，`parseBlueprint()` 以 `deepFreeze` 收尾（`packages/domain/blueprint/src/validate.ts:1790-1804`）。
- **不拥有运行期权限现状**。源文档全冻结，运行期变化只发生在派生记录上（`validate.ts:1804` 的 `deepFreeze`、`packages/runtime/activation/checks.ts:170-181`）。
- **不拥有 workspace 路径与显示名作为身份**。文件路径、workspace 路径、cwd、`displayName`、AgentPreset id 都被冻结 Architecture 列为「不能定义 Blueprint identity」的项（`:321-331`），代码侧一致：`displayName` 的注释是「not an identity」（`types.ts:440`）。

### 1.2 TeamSession / 一个 Root Session 对一份确定蓝图的不可变绑定

冻结 Architecture 的定义是一句带基数的句子：`TeamSession` 表示「某个 Root DSH Session 对某一个确定 Blueprint revision 的不可变 Team runtime binding」，并且 `Root Session -> 0 or 1 TeamSession`、`TeamSession -> exactly 1 Blueprint snapshot`（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:582-593`）。

代码里的记录形状与这句话一一对应：`TeamSessionRecordDto` 只有 `rootSessionId`、`blueprint`（快照引用）、`defaultWorkspace?`、`createdAt`、`generation`、`handoffSourceSessionId?`（`packages/contracts/src/dto/team-session-record.ts:70-95`），闭合字段集在 `:51-60`，注释把 `rootSessionId` 直接标成「which is the TeamSessionId」（`:69-70`）、把 `blueprint` 标成「immutable ... binding」（`:71-72`）。

它拥有的是 Team 级的绑定与治理上下文（冻结 Architecture `:609-625` 列出的 `rootSessionId`、不可变蓝图快照、`defaultWorkspace`、当前 `currentPolicyState`、模板覆盖、人类覆盖、compatibility/admission 状态、Leader 身份、成员归属、配额计数、Team ledger、handoff 溯源）。它**不拥有**：

- **成员生命周期**。`CREATED/RUNNING/SETTLED/ARCHIVED/DISPOSED` 是 `MemberInstance` 的生命周期，TeamSession 的「是否允许产生新 Team work」由 admission state 管理；冻结 Architecture 为此单列一节并写明「不要把 TeamSession 塞入 Member lifecycle FSM」（`:672-676`）。
- **额外的 TeamSession UUID**。`TeamSessionId = RootSessionId`，不建立第二个 id（`:597-601`）；代码侧 `team-root` 绑定的 `sessionId` 就是 TeamSession id，「no second field」（`packages/contracts/src/dto/session-binding.ts:5-17`）。
- **可替换的蓝图绑定**。已正式绑定的 `blueprintId@revision` 不能原地换成另一个蓝图；要换就换 TeamIntent / Root Session（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:628-643`）。

还有一条与对象身份直接相关的正交关系：`AgentPreset` 与 TeamSession 正交（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:216`），但 AgentPreset 不能在运行历史任意阶段变化。允许切换的窗口是 `PresetSwitchAllowed = RootHasNoTurn AND NoMemberProvisioningEverStarted`，一旦首个 Root turn 或首个成员 provisioning 发生，AgentPreset 对该 TeamSession 锁定（`:644-660`、`:660-671`）；而在该窗口内切换 AgentPreset 时必须重新执行 compatibility probe（`:658`）。因此 preset 的锁定是**绑定窗口事实**，不是成员身份的一部分：成员身份仍是 `(rootSessionId, instanceId)`，与用哪个 preset 装配无关。

同一处正交关系还有一条所有权切法：**persona 的 text 与 semantics 分属两侧**。Blueprint 只拥有 `LeaderTemplate.persona text` 与 `MemberTemplate.persona text`；persona 的 assembly semantics、`complete` semantics、runtime-context assembly behavior 都属 AgentPreset / persona subsystem（20260829 Architecture `:958-974`，§13.3）。两侧组合成最终 Team identity，前提是该 preset 能被 scoped persona shadow / Team identity 正常组合（`:976-986`，§13.4）。当 AgentPreset 的 effective persona 为 `complete=true` 时，该 section 是唯一 system prompt，且完整 section 在 assemble waterfall 后仍被恢复，外部 middleware 不能可靠地只替换 text；0-core 下 Team 不实现通用 persona-text override core seam，于是结论固定为 `TEAM_PERSONA_COMPLETE_PRESET_CONFLICT` + Structural FATAL，用户不能 Continue Anyway（`:988-1004`，§13.5）。普通非 Team Session 继续正常使用该 preset（`:1004`）。五条绕法被逐条禁止：Team 强制把 `complete:true` 改成 false、Team 忽略 Blueprint persona、Team 解析并复制 `dsh-persona` 私有语义、patch upstream persona package、post-first-prompt 再补 Team identity（`:1006-1014`，§13.6）。

### 1.3 TeamDomain / Team control-plane 的 durable sidecar 权威

冻结 Architecture 的定义是「Team plugin 自己拥有的 durable sidecar domain，优先建立在 DSH StorageDomain 之上」，并同时给出否定式：「它不是第二套 Agent Session 数据库」（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1020-1030`）。两条平面的分工也被写死：`Team control plane -> TeamDomain`、`Agent first-person execution -> native DSH Session`（`:1046-1047`）。

代码里它是一个 `StorageDomain`（`team_domain`），schema 版本 v2，十张声明表（`schema_meta`、`team_sessions`、`member_instances`、`session_bindings`、`overrides`、`compatibility`、`operations`、`ledger`、`blueprint_registry`、`permission_overlays`）由 `TEAM_DOMAIN_STORES` 拼出（`packages/storage/schema/stores.ts:1-15`、`:98`）。这是 CANON §2 已核实的「1 域 / 10 表 / schema v2」的代码落点；域级戳、per-store 戳与 additive 追加规则见 `:55-61`、`:17-22`，机制归 28。

### 1.4 MemberInstance / 团队里可长期运行的执行实体

冻结 Architecture 的定义是一句能力句：「团队中真正可以长期运行、继续对话、被寻址和被治理的执行实体」，一个 `MemberTemplate` 可以产生 `0..N` 个实例（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:731-740`）。结构式定义更硬：`MemberInstance` 不等于 DSH 的 continuable subagent activation，而是「durable Team identity in TeamDomain + one durable DSH child Session + zero or one currently resident live Agent handle」三层（`:789-808`）。普通 DSH subagent 与成员并存，且不因并存而变成成员：它们不进入 Team membership、没有 `MemberInstance` identity、不继承独立 `MemberTemplate`、仍由 DSH ordinary subagent 语义管理（`:809-826`，§10.5）。

代码侧的 durable 形状是 `MemberInstanceRecordDto` 的闭合字段集：`schemaVersion`、`rootSessionId`、`instanceId`、`templateId`、`label`、`groupId?`、`childSessionId`、`workspace?`、`lifecycle`、`createdAt`、`activityVersion`（`packages/contracts/src/dto/member-instance-record.ts:102-114`、`:160-178`）。概念属性清单（含 creation-time effective configuration、contextPolicy、runtime/autonomy overlay、explicit user instance override、current compatibility/admission impact）见冻结 Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:769-787`；注意那是**概念**清单，不是列清单。

`LeaderInstance` 是这个对象模型里的唯一特殊成员，不是第五个概念：`LeaderTemplate → LeaderInstance = Root Agent + Root Session`（`:680-692`），每个 TeamSession 恰好一个，没有 `childSessionId`，不能另生 leader，不能独立 archive/dispose（`:693-711`）。代码把这个结构差别写进了字段集：`LeaderInstanceRecordDto` 是成员字段集**减去** `childSessionId` 与 `lifecycle` 两项，且注明「those keys are absent, never optional」（`packages/contracts/src/dto/member-instance-record.ts:117-129`），创建输入的闭合集在 `:134-144`。

它**不拥有**：自己的蓝图定义（从模板实例化而来，`templateId` 是静态定义而非身份）、自己的 root Session（那属于 TeamSession）、以及「跑过 turn 就算存在」的自动生命周期（lifecycle 事实必须由显式提交点产生，`packages/runtime/alpha6/reviewer-activity.ts:1-47` 与提交 `ffd1bf23d` 记录 D1 的实测结论）。

lifecycle 与 residency 也是两件事。冻结 Architecture 在 `SETTLED` 一节写「live Agent may or may not be resident」（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2070`），并把 runtime eviction 单列成节：被驱逐的成员保留 child Session 与身份，**不改变 lifecycle**（`:2184-2196`）。因此「成员在 `RUNNING`」不等于「有活 Agent 驻留」；把两者当一个状态位，会把 eviction 读成生命周期变化。

### 1.5 类型面比内容面窄：不是所有字段都在 `TeamBlueprint` 上

`toolBindings` 在基础接口上（`packages/domain/blueprint/src/types.ts:515`），但 `memberIoCeilings` 与 `reviewRouting` 不在：它们只存在于 `TeamBlueprintV4Core` / `TeamBlueprintV5Core`，解析分派处把 v4 直接返回、把 v5 core 断言回基础类型（`packages/domain/blueprint/src/validate.ts:1346-1348`、`:1357-1358`）。

这带来一个对象模型层面的事实：`parseBlueprint()` 的返回类型声明看不到 v4/v5 家族字段，但这些字段确实在返回值里，并且参与哈希投影（`validate.ts:1790-1804` 按分派选择投影）。因此任何「按接口字段枚举一份蓝图的全部内容」的读法都会漏掉两族；判断这两族是否存在，必须按 `schemaVersion` 走分派，而不是按接口属性表。字段语义归 21，本文只记「类型面 ≠ 内容面」这条身份事实。

## 2 身份与不变量

### 2.1 蓝图身份是一个三元组，`contentHash` 是派生量

冻结 Architecture 给出概念身份：`blueprintId`（stable logical identity）、`displayName`、`revision`、`contentHash`（machine content identity）、`source`、`metadata`（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:310-322`），随即列出五项「不能定义 identity」的东西：filesystem path、workspace path、current cwd、displayName、AgentPreset id，并规定移动文件或重命名显示名不得改变 `blueprintId`（`:321-331`）。注意这里存在一处设计面的内部张力：`displayName` 同时出现在「至少包含」与「不能定义 identity」两侧（`:314` 与 `:327`）；两侧可以并存，因为前者是概念属性清单、后者是 identity 判据清单，但读的时候不能把 `displayName` 当身份键。

代码把三元组做成一个独立值对象：`BlueprintSnapshotRef` 的闭合字段是 `blueprintId`、`revision`、`contentHash`（`packages/contracts/src/dto/blueprint-snapshot.ts:35-51`），展示键是 `blueprintId@revision`（`:95-100`），快照引用的构造函数由已验证蓝图生成而非从原始文本拼装（`packages/domain/blueprint/src/snapshot.ts:27-39`），展示键由同一 ref 序列化得出（`:40-42`）。

`contentHash` 的语义是**派生**，不是源字段：

- `TeamBlueprintCore` 被定义成 `Omit<TeamBlueprint, 'contentHash'>`（`packages/domain/blueprint/src/types.ts:522`），即哈希前对象不含哈希本身。
- `deriveContentHash()` 对「可哈希投影」做规范化 JSON 再取 SHA-256，注释写明投影排除派生字段，所以身份不依赖自身（`packages/domain/blueprint/src/hash.ts:167-181`）。
- `parseBlueprint()` 先校验出 core，再**按版本分派**选择投影（v5 走 v5 投影、v4 走 v4 投影、其余走冻结投影），最后 `deepFreeze({ ...core, contentHash })`（`packages/domain/blueprint/src/validate.ts:1790-1804`）。分派的理由写在同段注释里：若 v4 文档用 v3 投影算哈希，只差 `toolBindings` 的两份文档会得到同一个哈希，内容身份就被洗掉（`validate.ts:1780-1784`）。

三处代码把「哈希相等」当作硬边界，而不是提示：

- 激活期解析绑定蓝图后必须哈希相等，否则 `BLUEPRINT_HASH_MISMATCH`，错误文本点明「the snapshot is immutable」（`packages/runtime/activation/checks.ts:168-186`）。
- 权威冻结时，已冻结的 `(blueprintId, revision)` 若收到不同 `contentHash` 一律拒绝并提示「publish a NEW revision instead」（`packages/runtime/src/plugin/blueprint-authority.ts:940-957`）；源文件在解析与冻结之间被改写则 `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH`（`:978-1000`）。
- 读路径上 registry 行的 `contentHash` 与行内源文本的解析结果必须一致，否则视为行完整性破坏（`blueprint-authority.ts:785-801`）。

因此「身份三元组」的实际法律是：`(blueprintId, revision)` 是**人可读的寻址键**，`contentHash` 是**内容同一性判据**；两者同时绑定，任何一侧变化都必须走新 revision，而不是原地修改。快照冻结的边界也被冻结 Architecture 限定过：它冻结的是 Blueprint 自己拥有的语义，不冻结外部环境（`:391-422`）。

排他面同样明确：文件路径、workspace、cwd、`displayName` 都不是蓝图身份，改名或换目录不产生新身份。
反过来，`revision` 或 `contentHash` 变化必然产生新身份。
（`04` §2 `T2 #10` 行出处：冻结 Architecture `:308-331`）

### 2.2 TeamSession 身份就是 Root Session 身份

不变量只有一句：`TeamSessionId = RootSessionId`（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:597-601`）。代码的首字段注释与之一致（`packages/contracts/src/dto/team-session-record.ts:70-72`），binding 表也只存一个 `sessionId`：`team-root` 行的闭合字段是 `schemaVersion`、`kind`、`sessionId`（`packages/contracts/src/dto/session-binding.ts:100-104`），模块注释明确「in a `team-root` binding the `sessionId` IS the TeamSession id; no second field」（`:15-16`）。

由「不 detach、不绑第二个 root、生命周期与 Root Session 历史身份一致」三条理由支撑（冻结 Architecture `:603-607`），派生出一条对对象模型很关键的结论：**TeamSession 不能被「转移」给另一个 root**；跨 root 的复用只能新建 TeamSession。基数约束在写入侧由 `bindFreshTeamRoot` 承担：先读 session-kind（`packages/runtime/root-binding/fresh-root.ts:133-145`），再写/校验 TeamSession 行（`:147-190`）。这条 id 同一性同时决定了两件易被读错的事：**同一个 Root Session 的所有对话轮次共用这一个 TeamSession**——Team 的寿命是 Root Session 的寿命，不是某一次 turn 的寿命；**cwd / workspace / 工作目录的变更不产生新的 TeamSession，也不产生新的成员身份**，因为身份只锚在 `(rootSessionId, instanceId)` 上（§2.3），而运行期 `workspace` 只在创建期可变、首次 RUNNING 后冻结（§2.4）。

记录形状本身也证明 TeamSession 不持有成员：`TeamSessionRecordDto` 的闭合字段集里没有任何 roster 或成员集合字段（`packages/contracts/src/dto/team-session-record.ts:51-60`），成员集合只能按 `rootSessionId` 在 `member_instances` 上列出（`packages/storage/repositories/member-instances.ts:98-103` 的 `list(rootSessionId)`）。因此「这个 TeamSession 有几个成员」不是 TeamSession 的属性，而是一次查询。

### 2.3 成员身份是组合键，Leader 有一个保留 id

运行时身份使用系统生成的稳定 `instanceId`，概念身份是 `(rootSessionId, instanceId)`；`instanceId` 在一个 TeamSession 内唯一，组合键保证跨 TeamSession 不混淆（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:741-751`）。`templateId`、`label`、`groupId` 都不是运行时身份，同一个模板同一个 label 的两个实例仍是完全不同的 persistent 成员（`:753-761`）。

代码把它做成一个冻结值对象与一个序列化键：`MemberIdentity { rootSessionId, instanceId }`（`packages/contracts/src/identity.ts:38-43`）、身份键构造函数用规范化 JSON 拼键且注释写明「a different rootSessionId always changes the key」（注释 `:51-53`，函数 `:57-63`）、`createMemberIdentity()` 返回深冻结值（`:126-132`）。Leader 的身份不是特例类型，而是同一构造器加一个保留 `instanceId`：`LEADER_INSTANCE_ID = 'inst-leader'`（`:45-46`），`leaderMemberIdentityOf()` 直接复用它（`:138-140`）。

三条与身份相关的不变量在写入侧被强制：

- **child Session 永不改指**。`ensureMemberRecord()` 对已存在的行比较 child，相同则跳过、不同则报错「the durable child is never re-pointed」（`packages/storage/provisioning/coordinator.ts:515-534`）。
- **一个 child Session 只能绑一个成员**。`session-binding.ts` 模块注释把它列为不变量并要求 `assertChildSessionBindingUnique` 执行（`packages/contracts/src/dto/session-binding.ts:18-22`）。
- **成员行必须早于 binding、且必须携带 child**。`ensureMemberRecord` 的注释把这两条写成 binding 服务的前置条件（`coordinator.ts:518-521`）。

`groupId` 不在身份之列，也不承担任何语义（T1 #3，2026-08-29 owner，`docs/design/04-decision-register.md:66`）：它是可选的 opaque 分组标签，**无身份、无 owner、无状态机、无权限、无生命周期、无完成语义**，不得用于寻址、授权、生命周期判断或完成判定（出处 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:889-919`、`:2875`）。它只是创建期可写、之后冻结的展示分组（模式 `creation-mutable`，见 §2.4）。

### 2.4 字段可变性按 mutation mode 记，不写成统一二分

本篇承载的裁决（`docs/design/04-decision-register.md:119`，T3 #8，2026-08-29 owner）是：字段可变性按 8 种模式区分，**不得用统一的「可变 / 不可变」二分**。冻结 Architecture §21.1（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1585-1600`）给出八个模式名——`immutable` / `creation-mutable` / `immutable-after-start` / `turn-step-mutable` / `runtime-mutable-for-future-operations` / `bounded` / `tighten-only` / `inherit`——并写明「这些语义差异必须保留」。本篇的四个对象用到其中五档（`immutable` / `tighten-only` / `immutable-after-start` / `creation-mutable` / `runtime-mutable-for-future-operations`），逐字段登记如下；其余三档（`turn-step-mutable` / `bounded` / `inherit`）描述的是成员运行期字段、不是蓝图语言的语法，**不归 21**（21 只管语言面：字段、闭合表、解析分派）：`model` 属 `turn/step-mutable`（Architecture §21.3 `:1621-1626`），`workspace` 未声明时按 `inherit` 取 `TeamSession.defaultWorkspace`（§21.2 `:1611-1614`），`bounded` 对哪个字段成立历史未给 ⇒【设计空白】。

| 对象 | 字段 / 内容 | 模式 | 锚点 |
| --- | --- | --- | --- |
| 解析后的 `TeamBlueprint` | 整棵对象（深冻结） | `immutable` | `packages/domain/blueprint/src/validate.ts:1804` |
| 快照引用 | `{blueprintId, revision, contentHash}` 三元组 | `immutable` | `packages/contracts/src/dto/blueprint-snapshot.ts:35-51` |
| `TeamSession.blueprint` | 绑定本身；只允许同一 `blueprintId` 的 revision 修复，不可换蓝图 | `tighten-only` | `packages/storage/repositories/team-sessions.ts:178-203` |
| `MemberInstance` 身份 | `(rootSessionId, instanceId)` | `immutable` | `packages/contracts/src/identity.ts:38-43` |
| `MemberInstance.childSessionId` | 首次绑定后不得改指 | `immutable-after-start` | `packages/storage/provisioning/coordinator.ts:522-534` |
| 创建期配置 | `label` / `groupId` / `workspace` / `contextPolicy` | `label`/`groupId` = `creation-mutable`；`workspace` = `creation-mutable`、**首次 RUNNING 后冻结**；`contextPolicy` = 创建后即冻结 | `packages/runtime/activation/checks.ts:620-680`；冻结时点 = Architecture `:1607-1608`、不变量 28 `:2883`（workspace）与 29 `:2884`（contextPolicy） |

成员行上的可变字段只有两处，且都不是「可随意改」：`lifecycle` 只能按生命周期操作表迁移（状态机意义上的可变，`packages/contracts/src/dto/member-instance-record.ts:102-114`）、`activityVersion` 是纯 CAS 版本号。成员级配置的运行期变更另分两档，不能因为「不在成员行上」就被读成没有语义：`model` 属 `turn/step-mutable`，只在 policy 允许的安全 request/step 边界生效，in-flight request 不变、identity 与 conversation 不变（Architecture §21.3 `:1621-1626`、不变量 30 `:2885`）；tools / permissions / skills / MCP 属 `runtime-mutable-for-future-operations`，**只影响 future operations**，不得事后把已执行的 tool call 判成未授权，即将 dispatch 而未执行的调用应在公开 pre-execute/guard 边界重查（`:1641-1665`、不变量 31 `:2886`）。这两档的耐久载体是**蓝图之外的派生记录**（`overrides`、`compatibility`、`operations`、`ledger`、`permission_overlays` 五张表，`packages/storage/schema/stores.ts:72-98`），但它们不改成员身份、也不改蓝图绑定。

变更的失效面是本文最容易被读错的一段，需要分开说：

- **改蓝图内容** = 改 `contentHash` = 必须发布新 `revision`；已绑定该 revision 的 TeamSession 不会因此改变，因为绑定冻结在 `{blueprintId, revision, contentHash}` 上（`packages/runtime/src/plugin/blueprint-authority.ts:940-957`，`packages/runtime/activation/checks.ts:168-186`）。
- **改蓝图 identity 引用**（把 TeamSession 从 `AIUED-ALGO@17` 原地切到另一个蓝图）被冻结 Architecture 禁止，要求新 TeamIntent / 新 Root Session（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:628-643`）。代码在仓库层留了一条**只允许同 `blueprintId` 修复**的窄路：`rebindBlueprint()` 在 `blueprintId` 变化时抛 `RECORD_INVALID`，错误文本是「a repaired REVISION of the SAME blueprint is the only legal repair」（`packages/storage/repositories/team-sessions.ts:196-201`）。设计禁止「换蓝图」，代码允许「同蓝图换 revision」，两者不冲突，但也不等价：后者是修复通道，不是 rebind 语义。
- **改成员 label/template** 不改身份（冻结 Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:751-753`），也不存在生产写路径去改已提交行的 `templateId`/`label`：`MemberInstancesRepository.put()` 是整行写入（`packages/storage/repositories/member-instances.ts:57`），没有字段级 patch 入口。
- **改生命周期**是唯一有专门权威的字段变更：五个操作名冻结在 `packages/domain/lifecycle/src/operations.ts:47-55`，合法边由 `LIFECYCLE_OPERATION_RULES` 派生（`:84-100`），矩阵注释声明「9 legal edges of 25 possible pairs」（`:105`）。任何绕过它的写入都是对 FSM 的破坏。

把「改什么 → 什么失效」写成矩阵，比逐条记更不易误读：

| 变更 | 既有 TeamSession | 既有成员行 | 需要新 Root Session |
| --- | --- | --- | --- |
| 同 `(id, revision)` 改内容 | 冻结/激活两侧都拒绝（哈希不等） | 不受影响 | 否，但要新 revision |
| 发布新 revision | 仍绑旧 revision（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:442-443`） | 不受影响 | 否；新 Team 才可用新 revision |
| 删除源文件 | registry 仍可解析 | 不受影响 | 否（`packages/runtime/src/plugin/blueprint-authority.ts:47-49`） |
| 改成员 label/groupId | 不受影响 | 无写路径；身份不变 | 否（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:753-761`） |
| archive / restore 成员 | 不受影响 | `lifecycle` 变，绑定的 child 不变 | 否（`operations.ts:47-55`） |

矩阵的读法：前三行是**蓝图身份**的失效规则，后两行是**成员身份**的失效规则；两组之间没有传递性——蓝图换 revision 不会让成员行失效，成员 archive 也不会让 TeamSession 的绑定失效。

### 2.5 身份绑定语法：`schemaVersion` 也在哈希里

`toHashableBlueprint()` 的投影第一个字段就是 `schemaVersion`（`packages/domain/blueprint/src/validate.ts:1817`），因此版本一换内容哈希必换。可选块的纪律是「存在才写键、缺席不写 `null`」：`teamRequirements` 等可选承载者在投影里用的是条件展开，未声明时键根本不出现（`validate.ts:1829-1848`）。这两条合起来给出一个反直觉但关键的事实：**加一个可选字段对旧文档的哈希是加法（不变），但只要作者写了它，哈希就变**——「可选」不等于「不影响身份」。

由此可以判死一类误读：「把 v3 文档按 v2 读」不是宽松解析，而是身份错误，因为版本与字段族都已经进了哈希投影。这条裁决的设计来源与回归控制见 `dev/agent-workflow/evidence/a4-pr7/7-3-decision/Dossier.md:15` 与 `packages/domain/test/a4p7-v3-identity-binds-grammar.test.ts:1-24`、`:201-206`：v3 文档的 `contentHash` 已经提交到语法上，不需要第二条身份判据，而 `blueprintId` 不是版本判别器。对对象模型的意义是：身份三元组里的 `contentHash` 已经隐含「这份内容按哪一代语法解释」，不需要再存一个 `schemaVersion` 到快照引用里（`packages/contracts/src/dto/blueprint-snapshot.ts:35-51` 的三字段也确实是闭合的）。

### 2.6 `instanceId` 是逻辑操作的确定性函数，不是随机 id

成员的 `instanceId` 由调用方的**逻辑操作身份**确定性分配（字段与哈希绑定的细节见 21），而不是从可变创建字段（`label`、`templateId`、`groupId`）派生——后三者不是身份（`packages/runtime/activation/identity.ts:5-7`）。公式写在模块注释里：

```text
activationKey  = rootSessionId \u0000 source \u0000 requestToken
instanceId     = 'inst-' + deterministicToken(activationKey, 12)
operationId    = provisioningOperationId(rootSessionId, instanceId)
idempotencyKey = provisioningIdempotencyKey(rootSessionId, instanceId, requestToken)
```

（`packages/runtime/activation/identity.ts:8-13`，实现见 `:60-87`、`:110-121`。）

这个设计解决两个方向的问题：同一次逻辑操作的重试收敛到同一个 `instanceId`、同一个 operation id、同一个 idempotency key，journal 因此不会在重试时重复建成员；不同的逻辑操作（即使同模板、同 label、并行）得到不同的 id（`identity.ts:22-31`）。分配结果随后由 journal 的 PREPARED 行耐久预留（`:33-36`），providers 在团队锁内再对已提交成员与在飞预留做碰撞检查（`:31-36`）。

对对象模型有三条直接后果：

- **身份的稳定性来自 `requestToken`**，不是来自创建参数；改 label 不会改 id，换 token 就是另一个成员。
- **Leader id 是保留字**：分配器显式拒绝落到 `LEADER_INSTANCE_ID`（`identity.ts:113-120`），所以「成员身份是组合键」这条规则不会被一次哈希碰撞破坏。
- **并发创建不是特例**：`0..N` 个同模板实例在对象模型上就是 N 个不同 `instanceId`，没有「按模板去重」的语义（冻结 Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:733-739` 的基数句）。

### 2.7 同一份蓝图的四种表示，不能互换

| 表示 | 形态 | 产出者 | 锚点 |
| --- | --- | --- | --- |
| 源文档 | YAML 文本 | 作者 | `docs/BLUEPRINT-VERSIONS.md:18` |
| 解析对象 | 深冻结 `TeamBlueprint` | `parseBlueprint()` | `packages/domain/blueprint/src/validate.ts:1776-1804` |
| 快照引用 | `{blueprintId, revision, contentHash}` 值对象 | `toBlueprintSnapshotRef()` | `packages/domain/blueprint/src/snapshot.ts:27-39` |
| registry 行 | 源文本 + `contentHash` | `freezeSnapshot()` | `packages/runtime/src/plugin/blueprint-authority.ts:943-1000` |

四者的职责严格分层：只有解析对象能做语义判断（模板、信封、配额都在它上面），只有快照引用能绑定 TeamSession（`packages/contracts/src/dto/team-session-record.ts:71-72`），而冻结之后的权威是 registry 行而不是磁盘——「the registry, not the disk, is the authority of a frozen revision」，删掉源文件不会孤立一个已绑定的 TeamSession（`blueprint-authority.ts:47-49`）。因此「蓝图被删了，团队还能不能启动」这类问题的答案不在源文档层，而在 registry 层。

### 2.8 身份只能朝一个方向反查

绑定表把任意相关 DSH Session 解析成三类：`ordinary`（无 Team 绑定）、`team-root`（`sessionId` 即 TeamSession id）、`team-member`（带 `rootSessionId` 与 `instanceId`）（`packages/contracts/src/dto/session-binding.ts:54-72`、`:100-104`）。member 绑定的方向是固定的：**从 child Session 一定能回到 `(rootSessionId, instanceId)`**——这是 cold resume、成员导航、fork 判别与完整性检查的基础（冻结 Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1089-1103`）。

反方向不成立：给定 `instanceId` 不能直接得到 child Session，必须先读成员行；给定 `rootSessionId` 也只能得到「这个 Team 有哪些成员行」，不能得到某个成员的 child。这就是为什么 `childSessionId` 必须写在成员行上，而 binding 只存反查方向所需的三字段。两侧的一致性由不变量共同保证：成员行必须携带 child（`coordinator.ts:518-521`）、一个 child 只能绑一个成员（`packages/contracts/src/dto/session-binding.ts:18-22`）。

## 3 对象之间的生命周期关系

### 3.1 谁创建 TeamSession：root binding，且只有它

创建链是 `bindFreshTeamRoot()` 的六步，前五步是 durable 写入的主体：步骤 1 校验输入（`packages/runtime/root-binding/fresh-root.ts:126-133`）、步骤 2 读 session-kind（`:135-143`）、步骤 3 写或校验 TeamSession 行（`:145-187`）、步骤 4 写 `team-root` 绑定行且注释强调「record committed first」（`:189-200`）、步骤 5 mint Leader 行（`:202-250`）。步骤 6 交给 binder 做 agent 装配，durable 状态在其中已经是权威（`:252-262`）。

创建之前还有一道「零持久写」的闸：`enforceCreationPreflight` 在冻结 registry 与任何 durable 写入之前做前置校验，失败时明确「no TeamSession record, no binding row, no leader mint, no fact row」（`packages/runtime/src/plugin/vnext/root.ts:2443-2456`）。这把「创建」拆成「先证明能创建，再写行」，是对象模型里唯一一处「创建前必须全绿」的硬边界。

`TeamSession` 没有 Member 式生命周期，所以它的「状态」不是 FSM 状态而是 admission state（冻结 Architecture `:672-676`）；它也没有创建工具——15 个 Team 工具里没有 `team_create_session`（`packages/runtime/src/plugin/vnext/admission.ts:105-121` 的闭集），创建入口是 root 绑定，不是团队工具。

### 3.2 谁创建 MemberInstance：激活提供者，工具只是入口

成员创建有两条入口、一条收敛路径：工具/远程入口 `team_create_member`（`packages/tools/src/tools.ts:608`）与 v5 的评审官入口，都收敛到 `performAction({action:'create-member'})`，再由 `runCreateMember()` 组装 `MemberActivationRequest` 并调用注入的 ActivationProvider（`packages/runtime/action-router/effects.ts:590`、`:1132-1143`）。provider 的步骤 12 只是 journal 预留（步骤 13 之前的第一笔耐久写，`packages/runtime/activation/provider.ts:1261-1269`），步骤 13–15 才是成员事实的三次写入：child Session、binding、成员行（`packages/runtime/activation/provider.ts:1306`、`:1326`、`:1329`），真正的行写入落在 `coordinator.ts:534`。

调用者权威在激活期第 4 步校验：`leader-explicit` / `leader-delegate` 两个 source 要求调用者就是 `LEADER_INSTANCE_ID`，否则 `ACTIVATION_CALLER_AUTHORITY_DENIED`（`packages/runtime/activation/checks.ts:226-240`）。这解释了为什么「成员创建」在对象模型上只由两类主体发起：人类（`human-ui`，无 agent 权威要求）或 Leader。

创建不是一次写入，而是「先有行、后有提交」两步。成员行的写入由 binding 的前置保证：`ensureMemberRecord()` 在行已存在且 child 相同时跳过、不同时 loud 报错（`packages/storage/provisioning/coordinator.ts:515-534`）；`commitInstance()` 先把 journal 驱动到终态、再读回成员行（`coordinator.ts:436-443`）。因此「成员行存在」不等于「创建已提交」：提交事实在 journal 的 PREPARED/COMMITTED，而不是成员行的存在本身。

### 3.3 Leader 与成员的结构差别：同一对象模型，不同字段集与不同管理面

结构差别有三层，逐层都有代码锚点：

- **记录形状**：Leader 行没有 `childSessionId`、没有 `lifecycle`（`packages/contracts/src/dto/member-instance-record.ts:117-129`），因为它的 child 就是 root、生命周期跟随 Root Agent/Session（冻结 Architecture `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:703-709`）。honest 的 mint 输入只带 `rootSessionId`、`instanceId`、`templateId`、`label`、`createdAt`、`activityVersion`（`packages/runtime/root-binding/fresh-root.ts:240-248`）。
- **工具可见性**：每个 agent 注册哪些 `team_*` 工具由模板的 `capabilities.teamTools` 白名单决定——`selective` 模式只注册名单内的工具，`deny` 注册零个，名单外的名字永不物化（`packages/runtime/src/plugin/vnext/agent-bindings.mjs:2151-2170`）。所以「成员有没有 team 工具」不是结构常量，而是每个模板的声明结果。
- **管理面门禁**：真正只对 Leader 开放的是管理动作，并且在工具层是**显式运行期门**而不是文档约定：`team_archive_member` 在 guard 与任何效果之前拒绝非 Leader（`packages/tools/src/tools.ts:1353-1364`，错误码 `TEAM_TOOL_ARCHIVE_NOT_LEADER`）、`team_grant_permission` / `team_revoke_permission` 同样（`:1546-1556`，`TEAM_TOOL_PERMISSION_NOT_LEADER`）、`team_list_pending_control` **不是** Leader-only：它只拒绝非实例调用者（`:1226-1237`；错误码 `TEAM_TOOL_PENDING_LIST_NOT_LEADER` 的实际判据是 `caller.kind !== 'instance'`），随后按调用者分流——Leader 看全部 open case 的当前 leg（`:1243-1259`），被指派评审实例只看自己的 leg（`:1260-1266`），当下无 leg 的实例拿到空列表而不是拒绝（T9 #8，2026-11-16，`docs/design/04-decision-register.md:265`）。成员创建另由激活期权威校验兜住（`checks.ts:226-240`）。

因此「只有 Leader 有 team 工具」这句话在对象模型里要写成两级：**管理面（archive、grant/revoke、create-member 的调用者权威）只对 Leader 开放，pending-control 列表按调用者分流；执行面的工具子集（如 `team_report_progress`、`team_send_message`、`team_request_control`）按模板白名单下发给成员**。这两级不能合并成一句「成员没有 team 工具」，否则会与 `agent-bindings.mjs:2151-2170` 的白名单机制直接矛盾。

Leader 仍纳入统一成员模型的理由也在对象模型层：persona identity、effective model metadata、effective Team policy、runtime overrides、message attribution、Team ledger actor identity、UI 成员呈现、audit provenance 这组信息都走同一套 identity/projection/policy 语义，目的是避免「Leader 是一个外部特殊物体，而 Member 又是另一套对象」的长期不对称（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:712-725`）。因此 Leader 的「特殊」只落在两处：字段集（无 `childSessionId`、无 `lifecycle`）与管理面门禁；身份构造、归属与投影语义与成员一致。

### 3.4 成员与工作单元：工作单元没有自己的对象，只有一次准入

对象模型里没有 `WorkUnit` 这个 durable 实体，也没有第五个核心对象。工作单元是**一次被准入的执行**，它的身份是调用方给的 `requestToken`：`work-execution.ts` 的模块注释把整条链写成「dedup scan → required+CAS ADMIT_WORK (`CREATED`/`SETTLED` → `RUNNING`) → `team-work-admitted` fact → activity interval open (correlation = requestToken) → 模型可见投递 → interval close → `settleAdmittedWork` → `RUNNING` → `SETTLED` CAS + `member-lifecycle-changed` fact」（`packages/runtime/action-router/work-execution.ts:1-20`），并在重试协议里把 `requestToken` 定义为「the stable operation identity」（`:77`）。

三处实现细节决定了它与成员的关系：

- **工作单元落在成员行上，不新建行**。准入是 `applyLifecycleOperation(fresh, ADMIT_WORK)` 的 CAS（`work-execution.ts:515-537`），结算走 `settleWorkLocked()`（`:650`）；成员行是唯一载体。
- **同一成员可以重叠两个工作单元**。Phase B 不持链，第二个工作单元可在第一个投递期间被准入，两者各自带 admission fact 与 interval，结算时通过 fresh-read 收敛（`work-execution.ts:60-79`；`packages/runtime/coordination/index.ts:38-52` 从锁拓扑角度记同一事实）。
- **活动区间用 `requestToken` 做 correlation**，而不是用成员 id：同一成员的两次准入在区间账本上是两条独立区间（`work-execution.ts:8`、`:64-66`）。

所以「成员 ↔ 工作单元」是 1:N 的**时间关系**，不是持有关系：成员持有身份、child Session 与生命周期；工作单元只是一次准入 + 一次结算，两次提交之间没有独立对象；依据是准入与结算都只 CAS 成员行（`packages/runtime/action-router/work-execution.ts:515-537`、`:650`）。

投递失败时的顺序同样是对象模型事实：失败闭合结算**先**耐久提交，`WORK_DELIVERY_FAILED` 的抛出在结算之后（N3：throw-after-settle），因此不存在「假的 RUNNING」，Leader 收到的 typed rejection 总是落在一个已经结算的成员上（`packages/runtime/action-router/work-execution.ts:44-50`）。换句话说，失败不会在成员行上留下一个「看起来还在跑」的状态，也不会出现「错误已返回但行还是 RUNNING」的窗口。

### 3.5 谁能销毁谁：正常路径没有删除，只有状态与回滚

冻结 Architecture 没有给 TeamSession 或 MemberInstance 规定「删除行」的语义：TeamSession 的绑定不可原地替换（`:628-643`），成员的生命周期以 `DISPOSED` 为终态（`packages/domain/lifecycle/src/operations.ts:55`），而 `DISPOSED` 是状态，不是删行。

代码侧的删除只有两类：

- **仓库能力**：`TeamSessionsRepository.delete(rootSessionId)`（`packages/storage/repositories/team-sessions.ts:216`）与 `MemberInstancesRepository.delete(rootSessionId, instanceId)`（`packages/storage/repositories/member-instances.ts:254`）。
- **唯一的生产调用者是失败首启的回滚**：create 阶段首次启动失败时，删除「本次尝试 mint 的行」——非预先存在的成员行、binding、compatibility、TeamSession 行（`packages/runtime/src/plugin/vnext/root.ts:6338-6356`）；已有行不能回滚，只能记录 typed failure（`:6357-6360`）。

这条回滚不是「销毁 Team」，而是「不留下半成品」：它只删本次尝试新建的行，且明确注释「no dirty durable write on a failed first boot」（`root.ts:6339-6341`）。除此之外，成员从 `ARCHIVED` 到 `DISPOSED` 的路径在工具面上没有入口（§7）。

成员被 Archive/Dispose 时，仍 resident 的 generic subagent 必须参与 descendant drain（`:826`）；它们不是成员，却受成员的销毁边界管辖——这是并存关系的唯一跨界后果。

回滚的删除顺序同样体现归属链：本次新建的成员行先删，然后是 `sessionBindings`、`compatibility`，最后才是 TeamSession 行（`packages/runtime/src/plugin/vnext/root.ts:6349-6356`）。清理从子对象走向父对象，与创建时「成员记录必须早于 binding」的方向相反。

### 3.6 TeamSession 的 admission state 与成员的 FSM 不是一套状态

对象模型里有两个「能不能继续干活」的概念，它们的载体不同：

- **成员级**：由 `MemberInstance.lifecycle` 表达，五个状态与五个 operation 是唯一词汇（`packages/domain/lifecycle/src/operations.ts:47-55`）。`ARCHIVED` 的成员不再接受新的 Team work，直到被显式 restore（`packages/tools/src/tools.ts:1345` 的 archive 描述原文：「The archived member no longer accepts new Team work until it is explicitly restored」）。
- **Team 级**：由 admission state 表达，冻结 Architecture 明说 TeamSession 的「是否允许产生新 Team work」由 Admission State 管理，而不是把 TeamSession 塞进成员的 FSM（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:672-676`）。

这个二分在运行期的可观察后果是：archive 一个成员时，归档流程会「在该请求处关闭新 work 准入」，让成员的下一个工具边界以 `LIFECYCLE_ADMISSION_CLOSED` 被拒，从而保证请求之后不再有新命令、spawn、搜索或写文件开始（`packages/tools/src/tools.ts:1345` 的描述）；但这条关闭是**成员级准入关闭**，不是 TeamSession 的 admission state 变成 `ARCHIVED`。读「一个成员为什么不能接活」时必须同时看两处：成员行的 `lifecycle` 值，以及是否存在针对它的 admission 关闭事实；只看其中一处会得出错误结论。

### 3.7 上下文与信息流：默认隔离，共享必须显式

三条不变量共同定义「一个成员能看见什么」。它们不在任何一行的字段里，而在信息流上，所以只能写成裁决句：

- **默认 context 是隔离的**：成员启动时**不继承** Leader 的完整 transcript，也**不继承**同 team 其它成员（sibling）的 transcript（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2913`，不变量 #58）。默认起点只有它自己的第一人称执行历史，加上显式传给它的材料。
- **跨成员共享只有一条通道**：显式 relay / context transfer（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2914`，不变量 #59）。不存在「读一下隔壁的日志」这种隐式通道；Team ledger 提供的是顺序权威（§3.4），不是内容可见性。
- **`Start Team from Here` 是一次性冻结 handoff**：它把 source Session 的当下状态冻成新 Team 的起点，**不授予**新 Team 对 source Session 的 live retrieval（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2915`，不变量 #60）。handoff 之后 source 继续演进，那些变化不会流进新 Team。

被取代：无。三条自 2026-08-29 建立以来没有被任何更晚决策显式废止，按「沉默不是废止」仍然 binding。信息流的机制面（谁在哪一层被拒）见 `25-single-call-permission.md`。

### 3.7.1 成员之间发消息走哪条路

上面三条不变量说的是「能不能看见」，成员之间**发消息**是另一层：它不改可见性，只决定投递路径。当前裁决是四句，缺任一句都会退化成"谁都能直连"或"一律卡 Leader"。

- **按实例寻址，不按名字**：收件人永远是 `MemberInstance` id（Leader 用保留的 LeaderInstance identity，人类用 `human:<id>`）；label 只出现在给人看的渲染里（`<instanceId> (label: <label>)`），**不进入** transport 或审计的收件人字段（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1788-1797` 的 §24.1 寻址规则、`dev/agent-workflow/evidence/P6-T3/findings.md:41-48` 的归属字段）。
- **投递路径的四条判定**（`dev/agent-workflow/evidence/P6-T3/findings.md:52-77`，落定于 R41 / P6-T3 轮，2026-08-31，`dev/agent-workflow/SESSION_ROUTER_LOG.md:610-612`）：人类 → 直投（人类无界，invariant 34）；Leader → 直投（role `leader` 或伪 instanceId）；成员 → Leader → **直投**（上行协调从不中介，invariant 14/18）；成员 → 另一成员，**只有**当**发送者本人**最高 generation 的实例级 autonomy overlay **严格**携带 `values.messagingPeerDirect === true`（键名 `messagingPeerDirect`）时才直投，否则**经 Leader 中介**（`deliveredToInstanceId = LEADER_INSTANCE_ID`，原因码 `member-to-member-default-mediation`）。**默认是中介，直投是例外**——这与 §3.7 的"默认隔离"同源：可见性默认关，投递也默认绕路。
- **授予按发送者算，且只认最高代**：收件人的 overlay 状态与路径无关；被取代的低代授予**不算**；更高代没带这个键即视为**撤销**（latest generation wins）；缺失或畸形一律 fail closed（按中介处理）。同一份 overlay 里既有这个授予又有对该动作的 `envelope.deny` 时，结果仍然是**拒绝**——**权威永远压过中介**：信封 / 配额 / 权限的拒绝发生在投递计划**之前**，零写入（`dev/agent-workflow/evidence/P6-T3/findings.md:64-77`、`:78-83`）。
- **中介只改路径，不改意图**：协调事实（A1）记录的永远是**意图收件人**，中介**不改写**它；确认事实（A2）记录实际走的路径，两笔分开（`dev/agent-workflow/evidence/P6-T3/findings.md:44-50`、`:62-74`）。收到 relay **不**授予对来源会话的 live 读/搜能力（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1815-1825` 的 §24.3）。

被取代：无。`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1799-1813` 的 §24.2 只给「校验 → 记录意图 → 带归属转达 → 对账」四步，**没有**区分直投与中介；直投 / 中介的判定由 P6-T3 轮首次落定，此前不存在相反裁决，之后也没有更晚文档显式改写它。实现侧的再推导规则（R1：投递时对耐久意图重算计划；R2：意图已落而确认缺失 = pending delivery）见 `dev/agent-workflow/evidence/P6-T3/findings.md:87-99`，属机制面，不改本节语义。

### 3.8 分叉（fork）在三层上各是什么

- **Root Team fork** = 同一份 Blueprint 快照 + 零 MemberInstance（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2916`，不变量 #61）。fork 出来的不是一个「原 Team 的运行态副本」，而是同一份蓝图的新 TeamSession。
- **Member child fork** = 普通独立 AgentSession（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2917`，不变量 #62）。它不因为是 fork 产物而获得 Team 内的特殊身份，也不因此获得对原成员会话的读取权。
- **`.dsh/teammates`** 只能作为 snapshot-on-create 的 legacy Blueprint 输入（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2918`，不变量 #63）：它在建团那一刻被读一次，之后不是活配置，也不能被当作现行 authoritative 载体。
- **Root fork 不改宿主 fork 语义**：Team 侧不得 patch `session.fork`；识别与对账只依据公开的 Session lineage/parent 信息加 TeamDomain binding，做幂等的 sidecar 识别（20260829 Architecture `:2332-2344`，§35.2）。若必要的 lineage 对外不可观察、以致该冻结行为无法实现，结论是 `CORE_SEAM_BLOCKER: FORK_LINEAGE_VISIBILITY`，而不是修改 upstream fork core（同处）。判据（Q3「需要改宿主源码吗」）与 blocker 固定格式见 `30-host-seams.md` §3.2 / §4.2。

被取代：无（同上）。与 legacy 词汇的边界见 §6，与 legacy Team Session 只读的边界见 §6 末条。

## 4 字段命名：`MemberInstance.id` 是对象模型的唯一字段名

### 4.1 一个字段名，三层名字

对象模型层面只承认一个字段名：`MemberInstance.id`。这句话的书写形由术语表固定——`docs/terminology.md:21` 的「对象模型」行把 English preferred 写成 `MemberInstance` id，并在第 4 列把旧单 id 词列为无条件禁写；该列由 `scripts/doc-checks.mjs` 机器读取并强制执行（`docs/terminology.md:6-12`），所以它不是风格偏好，而是可判红的门禁。

代码里有三层名字，必须分清，否则会把「字段名」读成「列名」：

- **对象模型字段名**：`MemberInstance.id`（本文与术语表使用的书写形）。
- **wire/DTO 列名**：`instanceId`（`packages/contracts/src/dto/member-instance-record.ts:102-114`、`:160-178`）。没有任何 DTO 带字面 `id` 字段；成员的 addressable 列就是 `instanceId`。
- **身份构造器**：`MemberIdentity { rootSessionId, instanceId }`（`packages/contracts/src/identity.ts:38-43`），序列化键是两字段的规范化 JSON（`:57-62`）。

旧单 id 词被三层拦截：闭合字段集不允许它出现（`member-instance-record.ts:102-129`）、DTO 校验器先跑 `assertNoLegacyFields`（`:261-263`）、契约层把该词冻结为 `LEGACY_FORBIDDEN_FIELDS` 并在任意深度命中时抛 `LEGACY_MEMBER_ID_REJECTED`（`packages/contracts/src/legacy-vocabulary.ts:41`、`:90-100`）。它甚至不会被当作「旧字段的别名」兼容——命中即拒绝，没有迁移读法。

### 4.2 `templateId` 是定义，`instanceId` 是身份

第二条命名法则是 `templateId` 与 `instanceId` 的分工：前者是静态定义，后者是运行时身份，冻结 Architecture 把两者混用列为被取代的旧语义（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:52-70` 中 `:62` 那行），架构正文再用一组同模板同 label 不同 instanceId 的例子把它钉死（`:753-761`）。所以正确写法是「`MemberTemplate.templateId` 产生 0..N 个 `MemberInstance.instanceId`」，而不是「一个 template 一个 id」。

### 4.3 同一个值在不同表里可以有不同的列名

列名随承载对象变化，这不违反「唯一字段名」的规则——规则约束的是**对象模型字段名**，不是物理列名：

| 概念 | 对象模型写法 | 代码列名 | 锚点 |
| --- | --- | --- | --- |
| TeamSession 的 id | `TeamSessionId = RootSessionId` | `rootSessionId` | `packages/contracts/src/dto/team-session-record.ts:70-72` |
| 成员的对象模型字段 | `MemberInstance.id` | `instanceId` | `packages/contracts/src/dto/member-instance-record.ts:102-114` |
| 成员所属 Team | `rootSessionId` | `rootSessionId`（成员行与 binding 一致） | `packages/contracts/src/identity.ts:38-43` |
| 成员的 child Session | `childSessionId` | `childSessionId`（成员行）/ `sessionId`（`team-member` binding） | `packages/contracts/src/dto/session-binding.ts:100-104` |
| 绑定的蓝图 | `BlueprintSnapshotRef` | `blueprint`（复合引用，不是字符串 id） | `packages/contracts/src/dto/team-session-record.ts:71-72` |

读这张表的三条纪律：第一，`team-member` binding 的 `sessionId` 与成员行的 `childSessionId` 是同一个值的两个列名，不能据此认为存在第二个 child 概念；第二，`blueprint` 列是**复合引用**（`blueprintId` + `revision` + `contentHash`），不是把三者拼成一个字符串，所以不能用字符串比较替代三元组比较；第三，任何一层都不得造出旧单 id 词这样的列名，`LEGACY_FORBIDDEN_FIELDS` 在 DTO 入口就是拦这个的（`packages/contracts/src/legacy-vocabulary.ts:41`）。

## 5 对象 × 持有者 × 谁能改 × 变更路径

| 对象/字段 | 持有者（store/权威） | 谁能改 | 变更路径与锚点 |
| --- | --- | --- | --- |
| `TeamBlueprint` 源文档 | 宿主文件 + `BlueprintAuthority` 索引 | 人类作者 | 编辑文件即新内容哈希；发布新 revision（`blueprint-authority.ts:940-957`） |
| 冻结快照三元组 | `blueprint_registry` 行 | 无人（不可变） | 只追加新 `(id, revision)`；同 revision 异哈希被拒（`blueprint-authority.ts:943-957`） |
| `BlueprintSnapshotRef` 值 | TeamSession 行内字段 | 无人 | 与上同源；展示键 `blueprintId@revision`（`blueprint-snapshot.ts:95-100`） |
| `TeamSession` 行 | `team_sessions` | root binding 创建；失败首启回滚删除 | `fresh-root.ts:147-190`、`root.ts:6356` |
| `TeamSession.blueprint` | 同上 | 仅同 `blueprintId` 的 revision 修复 | `team-sessions.ts:178-203`；换蓝图须新 Root Session |
| `SessionBinding` 行 | `session_bindings` | binding 服务写；回滚删除 | `session-binding.ts:100-104`、`fresh-root.ts:192-209` |
| 成员身份 `(root, instanceId)` | `member_instances` 主键 | 无人（创建后不变） | `identity.ts:38-43`、`coordinator.ts:522-534` |
| 成员 `childSessionId` | 同上 | 无人（不得改指） | `coordinator.ts:522-534` |
| 创建期配置（label/groupId/workspace/contextPolicy） | 同上 | 无人（创建时冻结） | `checks.ts:620-680` |
| 成员 `lifecycle` / `activityVersion` | 同上 | lifecycle authority（CAS） | `operations.ts:84-100`、`work-execution.ts:515-537` |
| `LeaderInstance` 行 | `member_instances`（`inst-leader`） | root binding mint；回滚删除 | `fresh-root.ts:240-248`、`root.ts:6349-6353` |
| 团队级治理覆盖 | `overrides` 表 | 治理写路径 | `stores.ts:72-83`；权限覆盖另见 `permission_overlays` |
| 成员生命周期事实 | `ledger` 表 | 事实写入者 | `work-execution.ts:7-13`（admission/settlement fact） |

两条读表注意：第一，「谁能改」列里的「无人」指对象模型层面没有变更语义，不等于数据库层没有 `delete`/`put` 能力（§3.5 的回滚就是仓库能力）；第二，`ledger` 与 `overrides` 的具体写入口分别归 28 与 23–25，本表只标归属（仓库层确有 `delete`/`put`：`member-instances.ts:254`、`coordinator.ts:534`）。

第三条注意：「持有者」是 durable 权威所在与「写入者」是过程角色，两者可以分离。成员行由 `member_instances` 持有，但写入发生在 provisioning 的 `put()` 调用里（`packages/storage/provisioning/coordinator.ts:534`），而 `lifecycle` 字段的写入由 lifecycle authority 的 CAS 完成（`packages/runtime/action-router/work-execution.ts:515-537`）。读表时应把「谁持有」与「哪个过程写」分开问。

## 6 与 legacy 词汇的边界

边界是一条**语义取代 + 机器拒收**的双线，不是命名迁移。

语义侧：冻结 Architecture §0.3 是一张「旧语义 → 现行语义」的对照表，与对象模型直接相关的四行是——Root Session log 不保存 Team control-plane state（`:58`）、child Team event 不保存 Member self-binding（`:59`）、禁止新增 Team-specific DSH SessionEvent 词汇（`:60`）、成员不等于 continuable subagent activation（`:61`）（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:52-70`）。这四行合起来就是「TeamDomain 是 control-plane 权威、child Session 只保存第一人称执行史」的分工。

机器侧：契约包把 legacy 事件名冻结成只读常量，并注明「DETECTION ONLY. Team mode has no Team SessionEvents」，这些名字（`team/member-bound`、`team/progress` 等五个）只用于在只读导入路径上识别并拒绝旧值（`packages/contracts/src/legacy-vocabulary.ts:43-56`）。旧单 id 词同样被冻结为 `LEGACY_FORBIDDEN_FIELDS`（`:41`），并由 `assertNoLegacyFields()` 在 DTO 校验入口拒收（`:90-100`）。术语表把「legacy vocabulary」行单列为 prose-only、不机器强制，理由是「naming it correctly in a red line is legitimate」（`docs/terminology.md:25`）——意思是这条边界允许在讲禁令时提到旧词汇，但不允许把旧词汇当作现行对象的名字。

因此对象模型对 legacy 的态度可以精确表述为：**legacy 的 Team SessionEvent 从来不是权威，也不是现行对象的另一个名字**；它是只读导入路径上的被识别物，命中就拒绝或隔离，不参与任何现行语义（冻结 Architecture `:58-60`；`legacy-vocabulary.ts:37-49`）。

还有一条直接约束对象模型的取代关系：跨 Session 的 mutable current-team authority 被禁止，`ctx.team` 作为可变 current roster 的旧语义被取代（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:52-70`）。所以「团队当前成员列表」不是某个对象的字段，而是按 TeamDomain 的成员行计算出的投影；任何缓存成员列表并把它当作权威的读法都违反这条取代关系。

legacy `TeamTasks` 看板既不是任务 DAG，也不是 workflow 权威；现行世代给可观察工作记录起的名字是 Activity。
Activity 与 Progress 只作遥测，读看板得到的是显示序，不是依赖序。
（`docs/migration/legacy-behavior-inventory.md:139`）

既有 legacy Team Session 是只读历史：可打开读原生 Chat 与 Trajectory，但禁止自动就地迁移成现行 `TeamSession`。
迁移只能由显式动作发起；把读路径当迁移入口的写法违反这一条。
（`04` §2 `T1 #11` 行出处：冻结 Architecture `:2493-2565`、`:2536`）

legacy 的七条全局假设 G1–G7 整体不得带入现行世代：`memberId` 作身份、`SessionEvent` 作权威、continuable subagent、cwd/roster 目录逐条排除。
本节各条取代关系是这七条的反面；清单只作历史证据，不是现行默认值。
（`docs/migration/legacy-behavior-inventory.md:12`、`:14-22`、`docs/migration/reuse-map.md:156-162`）

复用分级里只有 B 级（REWRITE）有顺序要求：先写下现行目标类型，再把算法落进去。
反向顺序——先照抄 legacy 形状再换类型——会先把旧假设固化成类型，此后每次改动都在替旧形状做兼容。
（`docs/migration/reuse-map.md:161-162`）

## 7 设计声称与代码实际的缺口

只列对象模型这一层的缺口，每条给一个指针，逐条状态表与归因在 40/41。

- **成员创建走 storage coordinator，不走领域 mint**。领域层 `createMemberInstance()` 自称「Creation is the only minting point」（`packages/domain/member/src/roster.ts:26-31`），但生产路径的真实落库是 `coordinator.ts:534` 的 `memberInstances.put(...)`，领域 mint 在生产代码里没有调用点。【实现空白】→ 40/41。
- **fixture 种子写的 Leader 行不是 honest v2 形状**。`seedBootWorld()` 用 `MemberInstanceRecordInput` 写 `inst-leader`，带 `childSessionId` 与 `lifecycle`（`packages/runtime/src/plugin/vnext/root.ts:6020-6035`），而 honest 的 v2 Leader 记录明确「those keys are absent, never optional」（`member-instance-record.ts:117-129`）。该函数只在显式 fixture 模式或旧兼容触发下可达、正常创建永不调用（`root.ts:5965-5984` 的注释），所以这是测试世界的形状偏差而不是产品路径；但它会让「Leader 行长什么样」在 fixture 世界与真实世界不同。【实现空白】→ 40/41。
- **`RESTORE` 与 `DISPOSE` 没有工具入口**。五个 operation 冻结在 `operations.ts:47-55`，但 15 个 Team 工具的闭集里没有 restore/dispose 工具（`packages/runtime/src/plugin/vnext/admission.ts:105-121`）；`team_restore_member` 只在 `docs/TRIAL-GUIDE.md:1233` 以「如蓝图/工具面允许」的措辞出现，`team_dispose_member` 在本仓为 0 命中（`docs/plans/memo/post-alpha4-debt-register.md:417` 的 E-5 行）。结果是「恢复一个已 archive 的成员」「把一个非终态成员置为 DISPOSED」在工具面上没有入口。【实现空白】→ 40/41。
- **成员行的删除只有回滚，没有成员级删除语义**。仓库有 `delete`（`member-instances.ts:254`），生产调用者只有失败首启回滚（`root.ts:6349-6353`）；冻结 Architecture 也没规定「删成员行」这一动作，只规定 `DISPOSED` 是终态。【设计空白】→ 26 与 28 分工，40/41 记录状态。
- **`TeamDomain` 的 A–G 逻辑类别与十张物理表不是一一映射**。冻结 Architecture 明说「本文不规定最终 table 名」（`:1052`），代码是十表（`stores.ts:1-15`），映射关系需要逐表读 28，本文不裁决。【设计空白】→ 28。

## 8 证据边界

- **成员行的物理 schema 未读**。本文只核对了 DTO 闭合字段集与仓库签名（`member-instance-record.ts:102-178`、`member-instances.ts:46-57`），没有读具体的 storage 序列化/建表实现；因此「DTO 字段集 = 物理列集」这一句本文没有断言。核法：`packages/storage/schema/` 与 `packages/storage/repositories/member-instances.ts` 的序列化路径，归 28。
- **`TeamDomain` A–G 与十表的逐条映射未核实**。冻结 Architecture 不给 table 名（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1052`），本文只写了两侧的清单与「不是一一映射」的判断；逐条映射需读 `packages/storage/repositories/` 下每个仓库的 store 常量。
- **`LeaderInstance` 历史行的 v1→v2 迁移未核实**。本文只读了当前 v2 字段集（`member-instance-record.ts:117-144`）与 honest mint（`fresh-root.ts:240-248`），没有验证已存在的 v1 行如何被读出或迁移；相关代码路径未读。
- **工作单元的重试/去重全语义未审**。本文只读了 `work-execution.ts:1-100` 的模块注释与三个 phase 函数签名（`:450`、`:620`、`:650`），加总编排 `executeWorkChain`（`:749`），没有审计 dedup scan、失败闭合与 fact 收敛的全部实现；细节归 26。
- **数字来源**。本文出现的「1 域 / 10 表 / schema v2」「15 个工具」「支持 3/4/5、退役 1/2」全部取自 CANON §2 的已核实基线；除 `operations.ts:105` 注释原文「9 legal edges of 25 possible pairs」外，本文没有引入其他计数。CANON §2 把存储锚点写作 `packages/storage/src/schema/stores.ts`，本仓实际路径是 `packages/storage/schema/stores.ts`（无 `src/`），本文所有存储锚点用实际路径并已回读。
- **团队工具闭集的「文档侧」没有单一常量**。本文引用的 15 个名字来自运行期常量 `CENTRE_TOOL_NAMES`（`admission.ts:105-121`）与工具 spec；`packages/contracts/src` 不导出该闭集，原因本文不裁决。
- **没有做历史行号考古**。本文只保证代码与 `docs/` 历史文档的行号在 2026-12-09 当前树内成立（`docs/design/` 互引按本卷当前树）；没有用 `git log -L` 追溯这些行在各历史 revision 下的位置，因此某条注释是何时引入的、是否曾经移动过，本文没有判断。
- **`docs/glossary.md` 不含四个对象的条目**。该文件的 C-EB 条目集中在 tool scope、ToolBinding、control scope、C1/C2/C3 等概念（`docs/glossary.md:11-19`），没有 `TeamBlueprint`/`TeamSession`/`TeamDomain`/`MemberInstance` 的独立词条；本文因此不引它作实体定义来源，只引术语表的书写规则（`docs/terminology.md:21`）。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **`complete` 压过 `type`，且事后应答不得降级**。**当前裁决**：当 `complete:true` 与一条普通工具要求同时成立时，`complete` 胜出——未满足即 FATAL `COMPLETE_REQUIREMENT_NOT_MET`；绑定到 `complete:true` FATAL 的事后应答**不得**把它降级（没有 Continue Anyway 通道）。persona 面是同构的一个子情形：effective persona 为 `complete:true` 且与 Team identity 冲突时，结论固定为 `TEAM_PERSONA_COMPLETE_PRESET_CONFLICT` + Structural FATAL。**出处/依据**：`docs/contracts/g3-report.md:135-141`；persona 子情形见 `docs/design/20-object-model.md:57` 与 `docs/design/05-product-definition.md:225`。**被取代版本**：无——设计集此前只覆盖 persona 这一个子情形，没有「`complete` 与 `type` 谁胜出」与「应答不得降级」这两条通则，因此一个已判死的成员仍可能被事后应答写成完成。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 宿主 Agent 的实际 cwd 取自该实例的有效 workspace

当前裁决：Root Agent 启动时的 cwd 是 Team creation / TeamSession 的 default/effective workspace，成员 Agent 启动时的 cwd 是该成员实例的有效 workspace；两者都取自绑定对象自身的有效 workspace，不得被 `DSH_HOME` 或部署级目录覆盖。

观测点固定在真实 Agent 创建边界——Root cwd 等于 Team 有效 root workspace、Child cwd 等于成员有效 workspace——不得用投影字段自证；`DSH_HOME` 只是宿主自身的配置根，不是任何 Team 或成员的 workspace。

出处：docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1093-1116，docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1118-1122，docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1124-1131

被取代：无

覆盖：40#334, 40#336

### G.2 workspace 回退只在契约明确指定时成立

当前裁决：workspace 的回退只有在契约明确指定 fallback 时才允许，且回退目标必须是契约点名的那一个，不得由实现自行挑一个「看起来可用」的目录，尤其不得把 `DSH_HOME` 当作正常 workspace 的回退终点。

把 `DSH_HOME` 当 workspace 会让 Team 的文件读写落在宿主配置目录而不是团队工作区，这是「cwd 取自有效 workspace」的另一面：上一条禁的是取值来源，本条禁的是缺值时的默认去向。

出处：docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1122

被取代：无

覆盖：40#337

### G.3 handoff 建队必须产出真实可运行的 Root Agent

当前裁决：从会话发起 handoff 建队时，完成条件包含 target Root Agent 已真实创建、且 handoff 的 surface/summary 已通过真实 Agent 的输入与上下文 seam 被接受；只有 TeamSession 行与 TeamDomain 行、没有 Agent 的状态不构成完成。

handoff 不得另建一套独立 Team runtime，正常建队与 handoff 建队必须共用同一套正式创建原语；每个 handoff 身份彼此独立，不同 handoff 身份之间不得互相覆盖或互相认领对方产出的 Team 与 Agent。

出处：docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:403-408，docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1415-1481

被取代：无

覆盖：40#113

### G.4 handoff 身份是 (sourceSessionId, requestToken) 的规范复合

当前裁决：handoff 的身份唯一地定义为 `canonical(sourceSessionId, requestToken)`，两个字段必须同时进入身份输入并先做规范化；`contextToken` 与 `intentToken` 都由这个复合身份派生，target root 再由 `intentToken` 确定性派生。

允许为两个 token 使用不同的 prefix 或 domain separation，但那只改变派生输出，不改变「身份输入必须是复合值」这一条；把 token 退化成仅由 `requestToken` 派生，会让不同来源的同一 token 指向同一身份。

出处：docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1381-1384，docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1388-1392，docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1394

被取代：无

覆盖：40#416, 40#423, 40#424, 40#426, 40#427, 40#428

### G.5 不同 source 的同一 requestToken 必须落到不同 target root

当前裁决：`(source A, token X)` 与 `(source B, token X)` 必须得到不同的 `contextToken`、不同的 `intentToken` 与不同的 target Team root；跨 source 复用同一个 requestToken 不得让两个 handoff 共享任何派生结果。

这是复合身份的判据面：三项派生结果里只要有任意一项相同，就说明身份输入中的 source 侧没有真正参与派生，身份退化成单字段。

出处：docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1399-1404

被取代：无

覆盖：40#425, 40#430

### G.6 同 source 同 token 的重放收敛到同一操作与同一 target

当前裁决：同一 `sourceSessionId` 配同一 `requestToken` 的重放必须收敛到同一个逻辑操作与同一个 target root，不得产生第二个 Team、第二个 Root Session 或第二份成员身份。

重放与跨源共用 token 是相反方向的两条判据，必须同时成立：同源同 token 收敛、异源同 token 分离；任一侧放错都会把「重试」与「串味」混为一谈。

出处：docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md:1406-1411

被取代：无

覆盖：40#429
