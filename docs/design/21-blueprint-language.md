# 21 蓝图语言与各代字段、闭合表和解析分派

> 本篇承载 `04-decision-register.md` 的 13 条当前裁决，涵盖 T2 #1–#2 / #5–#7 / #9 / #11–#14 / #18、T3 #26、T6 #12。2026-12-12 增补沙箱后端选择。各版本的作者参考见 [蓝图版本说明](../BLUEPRINT-VERSIONS.md)。
> 锚点基线：2026-12-09 当前树（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径）。本文的代码与 `docs/` 历史文档锚点都在当前树上亲自回读的行号，`docs/design/` 内的互引按本卷当前树复核（该集入库于其后的 `aaff8cc49`）；跨代引用一律写全相对路径，不加 `./`。
>
> 责任边界：本文只写"语言的形状"——字段、闭合表、必填性、解析分派、禁则与哈希绑定。权限的**计算语义**（L0–L4 分层、加载期有效天花板、单次调用判定）不在此展开，按 `CANON.md:137-139` 的分工引 23/24/25 三篇。

## 0 结论先行

蓝图使用单一解析入口，各代字段表独立闭合。v3–v5 的形状和解析保持不变，v6 增加一个可选顶层键。每一代委托上一代解析继承字段，新增键不得写进低版本。本篇表格记录维护线。重构线按 T15 #3 默认写 v7，读取和运行 v3–v7，拒绝 v1、v2。

## 1 版本常量与退役

### 1.1 三个集合，三种事实

版本问题上有三个集合，它们回答三个不同的问题，代码里刻意不合并：

| 集合 | 值 | 定义位置 | 它回答的问题 |
| --- | --- | --- | --- |
| `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS` | `[3, 4, 5, 6]` | `packages/domain/blueprint/src/schema.ts:95` | 这个构建**会运行**哪些版本 |
| `DEFINED_BLUEPRINT_DOCUMENT_VERSIONS` | `[1, 2, 3, 4, 5, 6]` | `packages/domain/blueprint/src/schema.ts:121` | 这个产品**曾经定义**过哪些版本 |
| `RETIRED_BLUEPRINT_DOCUMENT_VERSIONS` | `DEFINED − SUPPORTED` = `[1, 2]` | `packages/domain/blueprint/src/schema.ts:148-151` | 哪些版本"读得出身份、但不再运行" |

退役集是**派生**的，不是手写常量：`DEFINED.filter(v => !SUPPORTED.includes(v))`（`schema.ts:148-151`）。注释说明了派生为何是硬约束——`5` 必须同时进入 `DEFINED` 与 `SUPPORTED`，否则 `DEFINED − SUPPORTED` 会把一个本代正在运行的版本算成"退役"，而"从未定义"探针按 `max(DEFINED) + 1` 构造，会把本代版本渲染成假拒绝（`schema.ts:108-112`）。

由此，1 与 2 的退役不是"代码删除"，而是**两个集合的差集**：v1（Alpha.1/2 文档）与 v2（v1 加 `teamRequirements` 的文档）仍在 `DEFINED` 里（`schema.ts:99-107`），因此它们的身份仍可被读出，只是不再进入运行分支。

### 1.2 "拒绝"而不是"忽略"：退役版本为什么必须被看见

退役版本在两条边界上被**拒绝**，而不是被静默丢弃：

- 弱读边界（目录/发现面）：`inspectBlueprintSource()` 先解析身份、最后才问版本；命中退役集返回 `migration-required` 并**带着身份**返回（`packages/domain/blueprint/src/inspect.ts:291-308`）。注释把这条顺序的动机写死：若先问版本，退役版本文档永远到不了身份检查，于是返回 `rejected` 而被目录丢弃——"操作者仍需迁移的那一份蓝图，恰好是迁移 runbook 看不到的那一份"（`inspect.ts:297-304`）。
- 强读边界（解析/启动面）：`validateBlueprintDocument()` 对不在 `SUPPORTED` 中的版本抛 `SCHEMA_VERSION_MISMATCH`，错误详情携带 `supported` 全集（`packages/domain/blueprint/src/validate.ts:1322-1331`）。

"忽略"（当作未知/不存在）在语义上不可用：那会把 `[1, 2]` 与"从未定义的版本"混为一谈，而这两类文档要求操作者做不同的事——前者迁移、后者替换或换构建。`schema.ts:114-119` 直接写明这个区分是 ADR A1-21 的内容；`inspect.ts:309-323` 则把"从未定义"分支固定在 `schemaVersion-unsupported` 上，并显式拒绝把它命名成 `BLUEPRINT_MIGRATION_REQUIRED`（同一三态裁决见 `docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:769`、`:774`）。

### 1.3 两个拒绝名，不是两个同义词

版本边界有两个**类型化**拒绝名（`packages/domain/blueprint/src/schema.ts:178-181`）：

- `BLUEPRINT_MIGRATION_REQUIRED`：读者**读懂了**文档，身份已知，产品不运行它；动作是迁移（`schema.ts:166-169`）。
- `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`：文档声明了一个本产品从未定义的版本，没有身份可迁移；动作是退役/替换文档，或换一个定义了它的构建（`schema.ts:170-173`）。

注释给了封闭性约束："第三种答案不存在：两个名字都不会产给一个受支持版本的文档"（`schema.ts:175-176`）。全集以 `BLUEPRINT_VERSION_REFUSAL_CODE_VALUES` 导出供成员钉住（`schema.ts:188-189`）。

### 1.4 派发门的位置

版本校验与派发都在同一个函数体内，顺序是硬性的：

1. 整棵文档必须是 lossless-JSON 值（拒绝 `!!timestamp` 之类解码成非 JSON 类型的标签），然后断言是普通记录、并禁止旧字段深扫描：`validate.ts:1305-1307`。
2. `schemaVersion` 必须是正整数，否则 `SCHEMA_VERSION_UNSUPPORTED`：`validate.ts:1310-1321`。
3. 不在运行集 → `SCHEMA_VERSION_MISMATCH`：`validate.ts:1322-1331`。
4. `4` → 第四个解析器：`validate.ts:1345-1346`。
5. `5` → 第五个解析器：`validate.ts:1357-1358`。
6. `6` → 第六个解析器（`packages/domain/blueprint/src/validate.ts:1362-1364`）。
7. 其余（此刻只剩 3）→ 落到版本门控的顶层闭合表：`validate.ts:1361-1371`。

派发注释里有一张真值表，逐臂写明"1/2 已定义退役 → 上方 MISMATCH，迁移归操作者；3 冻结分支 → 运行；4 定义且运行 → 在此运行；从未定义 → 上方 MISMATCH，UNSUPPORTED/迁移两臂不被本派发触碰"（`validate.ts:1340-1344`）。这张表就是"退役版本必须拒绝"的代码化表述：它们被路由到 MISMATCH 臂，而不是被当作未知。

## 2 逐字段闭合表（按代）

### 2.1 读表方法

下表每行一个顶层字段，四列分别是该字段在 v3 / v4 / v5 / v6 中的**闭合表成员资格与必填性**。"闭合表"指该代顶层键集；"必填"指缺失即抛错。"引入代"指该键第一次进入某个闭合表的代。所有跨代断言都可由第 2.2 节的表直接对照代码行核实。

### 2.2 顶层字段全表

字段级事实如下表。`v3` 列对应 `schema.ts:411-414`（= v2 表 + `teamHardEnvelope`），`v4` 列对应 `blueprint-v4.ts:93-97`（= v3 表 + 两个 v4 族），`v5` 列对应 `blueprint-v5.ts:47-50`（= v4 表 + `reviewRouting`）。v6 的闭合表见 `packages/domain/blueprint/src/blueprint-v6.ts:11-16`。

| 字段 | 类型 | v3 | v4 | v5 | v6 | 闭合表/条目表 | 引入代 | 语义（一行） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `schemaVersion` | 正整数 | 必填（值=3） | 必填（值=4） | 必填（值=5） | 必填（值=6） | 标量，无条目表 | v1 | 选择解析器与哈希投影的唯一开关 |
| `blueprintId` | `BlueprintId` | 必填 | 必填 | 必填 | 必填 | 由 `parseBlueprintId` 约束 | v1 | 内容身份的第一段 |
| `revision` | `BlueprintRevision` | 必填 | 必填 | 必填 | 必填 | 由 `parseBlueprintRevision` 约束 | v1 | 内容身份的第二段；绑定快照的键 |
| `displayName` | string（有长度上限） | 可选 | 可选 | 可选 | 可选 | 无 | v1 | 展示名，不参与语义 |
| `description` | string（多行、有上限） | 可选 | 可选 | 可选 | 可选 | 无 | v1 | 描述，不参与语义 |
| `leader` | `LeaderTemplate` | 必填 | 必填 | 必填 | 必填 | `BLUEPRINT_TEMPLATE_FIELDS` + v2 模板表 | v1 | 恰好一个 Leader 模板 |
| `members` | `MemberTemplate[]` | 可选（缺省 `[]`） | 可选 | 可选 | 可选 | 同上 | v1 | 0..N 个成员模板 |
| `requirements` | `CapabilityRequirement[]` | 可选（缺省 `[]`） | 可选 | 可选 | 可选 | `BLUEPRINT_REQUIREMENT_FIELDS` | v1 | 能力需求清单（旧机制） |
| `teamRequirements` | `BlueprintRequirement[]` | 可选 | 可选 | 可选 | 可选 | `BLUEPRINT_V2_REQUIREMENT_FIELDS` | v2 | 团队级结构化需求 `【设计空白】` |
| `teamEnvelope` | `MutationEnvelope` | 可选 | 可选 | 可选 | 可选 | `BLUEPRINT_ENVELOPE_FIELDS` | v1 | 操作令牌族的团队侧载体 |
| `memberEnvelopes` | `MemberEnvelopeEntry[]` | 可选（缺省 `[]`） | 可选 | 可选 | 可选 | `BLUEPRINT_MEMBER_ENVELOPE_ENTRY_FIELDS` | v1 | 操作令牌族的成员侧载体 |
| `permissionMutationEnvelope` | `BlueprintPermissionMutationEnvelope` | **必填** | 必填（继承） | 必填（继承） | 必填（继承） | `schema.ts:272-314` | v1（v3 起必填） | 权限天花板族的 Leader 扩张上限 |
| `teamHardEnvelope` | `BlueprintAuthorityEnvelope` | **必填** | 必填（继承） | 必填（继承） | 必填（继承） | 与上同一套闭合集（别名） | v3 | 权限天花板族的 Human User 硬界 |
| `policyStates` | `PolicyStateDefinition[]` | 可选（缺省 `[]`） | 可选 | 可选 | 可选 | `BLUEPRINT_POLICY_STATE_FIELDS` | v1 | 可引用的策略状态 `【设计空白】` |
| `quotas` | `QuotaSpec` | 可选 | 可选 | 可选 | 可选 | `BLUEPRINT_QUOTA_SPEC_FIELDS` / `BLUEPRINT_QUOTA_FIELDS` | v1 | 实例数/并发数配额 |
| `capabilityPolicy` | `CapabilityPolicy` | 可选 | 可选 | 可选 | 可选 | `CAPABILITY_POLICY_DECISIONS` | v1 | 团队自有能力策略 `【设计空白】` |
| `metadata` | `BlueprintMetadata` | 可选（缺省 `{}`） | 可选 | 可选 | 可选 | 键/值各自的模板与长度 | v1 | 解释性元数据 |
| `toolBindings` | `V4ToolBindingAuthoring[]` | 不存在（未知字段） | 可选 | 可选 | 可选 | `blueprint-v4.ts:99-131` | v4 | 逐工具的授权与执行事实 |
| `memberIoCeilings` | `V4MemberIoCeilingAuthoring[]` | 不存在（未知字段） | 可选 | 可选 | 可选 | `blueprint-v4.ts:87-90` | v4 | I/O 天花板族的成员载体 `【设计空白】` |
| `reviewRouting` | `ReviewRouting` | 不存在（未知字段） | 不存在（未知字段） | 可选 | 可选 | `blueprint-v5.ts:53-67` | v5 | Alpha.6 复核路由的**唯一**作者载体 |
| `sandboxBackend` | `landlock` 或 `bwrap` | 未知字段 | 未知字段 | 未知字段 | 可选 | `packages/domain/blueprint/src/sandbox-paths.ts:5-6` | v6 | 团队固定使用所选后端，省略即 Landlock |

表的读法：`v3` 列来自 `schema.ts:411-414`，该集合本身由 `BLUEPRINT_TOP_LEVEL_FIELDS_V2` 派生（`schema.ts:394-397`），而 v2 集又由基集派生（`schema.ts:241-257`），因此"v1 基集 15 键、v2 16 键、v3 17 键"是构造出来的，不是手写重复。v4 与 v5 同样以展开方式派生（`blueprint-v4.ts:93-97`、`blueprint-v5.ts:47-50`），后一代不可能漏掉前一代的表项。

### 2.3 身份与团队字段的必填性从哪来

上表"必填"一格并非全部来自闭合表——闭合表只回答"键允不允许出现"，必填性在别处检查，注释明确区分这两个问题："Requiredness is checked in `validate.ts` — closedness and requiredness are different questions with different diagnostics"（`schema.ts:408-409`）。

- `schemaVersion`、`blueprintId`、`revision`、`leader`：由 `requireField` 取用，缺失即抛（`validate.ts:1310`、`:1374-1375`、`:1388-1389`）。
- `members`、`requirements`、`memberEnvelopes`、`policyStates`：缺失即空数组，因为用的是 `takeArray(...) ?? []`（`validate.ts:1396`、`:1414`、`:1447`、`:1590`）。
- `metadata`：缺失即空对象（`validate.ts:1699-1700`）。
- 两个权限天花板信封在 v3 起必填，是**显式**的两行 `requireField`（`validate.ts:1574-1577`），而不是表派生的副作用。

### 2.4 `requirements` 与 `teamRequirements`

旧机制 `requirements` 是 `{domain, name, optional}` 的数组，字段集闭合在 `schema.ts:370`，重复项按 `domain/name` 二元组拒绝（`validate.ts:1414-1429`）。语义边界与形状分开：requirement 只表达「环境必须满足什么」，**不表示「请 Team plugin 自动安装这个 capability」**（冻结 Architecture `:1425-1427`）。

新机制 `teamRequirements` 只有 v2 起才被接受，取值用 `schemaVersion >= 2` 门控（`validate.ts:1435-1436`），条目闭合集是 `{requirementId, type, subjects, complete}`（`schema.ts:379-384`），并且 `complete` 缺省为 `false`（`schema.ts:377`）。这一点让 v1 文档不可能"顺带"带上 v2 字段：v1 的闭合表里没有这个键，出现即未知字段拒绝，而 v1 校验器不会因为 v2 出现而被收紧（`schema.ts:386-393`）。

**`【设计空白】`**：`teamRequirements` 这个**键名**在设计正本中不出现，只出现在代码与作者技能里——设计正本只按层级列出需求载体（`docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:741-746`），本次检索 `docs/` 也复核到该键名只落在 `.agents/skills/team-blueprint-authoring/SKILL.md:84`。该键的条目形状同样没有设计文档，闭合集只由 `packages/domain/blueprint/src/schema.ts:379-384` 定义。因此它的形状是**代码先定义、作者文档追认**，不是设计裁决的产物；本文只登记形状，不对语义补裁决。

### 2.5 两个权限天花板信封：同一语法、两个文档

`permissionMutationEnvelope` 与 `teamHardEnvelope` 是同一套语法：块内只有 `rules`（`schema.ts:272`），一条规则是 `{operationClass, matcher, maximumEffect}`（`schema.ts:275-279`）；`operationClass` 选择 matcher 形状——文件类（`read`/`read_image`/`write`/`edit`/`lsp`）配 `{kind, path}`（`schema.ts:284-296`），shell 类（`bash`/`pwsh`）只配 `{kind, fingerprint}`（`schema.ts:288-300`）；matcher 种类闭合为 `exact|subtree|fingerprint`，**没有 `any`**（`schema.ts:302-307`）；上限词表是 `allow|ask|deny`（`schema.ts:309-314`）；指纹长度上限 256（`schema.ts:343`）。

两个文档**不是两份实现**：`BLUEPRINT_AUTHORITY_ENVELOPE_*` 六个名字是同一批冻结数组的第二个名字（`schema.ts:316-340`），注释写明"一个语法改变按构造同时落在两个文档上，命名碰撞记录在此而不是在调用点临时发明"（`schema.ts:324-328`）。

必填性的时间线必须分开说：v3 之前两者都**缺省即不存在**，且缺省时键从 core（因而从内容哈希）中**省略**，所以旧的 v1/v2 文档哈希逐字节不变（`validate.ts:1558-1563`）；到 v3，`permissionMutationEnvelope` 从"每一代都可选"变成"硬要求，不是保留项"（`validate.ts:1566-1568`），`teamHardEnvelope` 则是"只存在于 v3、从来没有可选过"（`validate.ts:1569-1571`）。理由文本给出的是同一条：默认化的硬天花板就是 ADR §5.1 禁止的隐式宽授权（`validate.ts:1570-1571`）。这两个信封作为 L0 承载者的位置、以及它们作为上界而非规则表的语义，属于权限语义，见[第 23 篇](23-permission-layers.md) §2 与[第 24 篇](24-blueprint-permission-computation.md) §3.4。

### 2.6 `policyStates` 与可引用字段白名单

`policyStates` 的条目闭合集是 `{id, description, fields}`（`schema.ts:431`），`id` 有长度与模式约束、重复即拒绝（`validate.ts:1598-1608`、`:1609-1615`），`description` 走统一的字符串读取（`validate.ts:1618-1622`），`fields` 必须是白名单内的字段名、不得重复（`validate.ts:1624-1652`）。

白名单本身是**冻结的 v1 视角**：`leader / members / requirements / teamEnvelope / memberEnvelopes / policyStates / quotas / capabilityPolicy / metadata / displayName / description`（`schema.ts:445-457`），不含 identity 三键（`schema.ts:442-444`），也不含后来新增的 `teamRequirements`、`teamHardEnvelope`、`toolBindings`、`memberIoCeilings`、`reviewRouting`。白名单集合不随后代新增家族扩展，是否属有意设计，文档没有说明。

**`【设计空白】`**：条目形状在代码里是闭合的，但语义与条目形状没有设计文档；设计正本里只有 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:385`（§5.5「PolicyState 不引用不存在的字段」）一句约束。因此"policy state 到底约束什么"在语言层不可判，本文只登记可引用集合。

### 2.7 `quotas`

`quotas` 是 `{team?, members?}`（`schema.ts:434`），每个配额是 `{maxInstances, maxConcurrent}`（`schema.ts:437`）。两级各自独立校验，整体用 `stripUndefined` 组装（`validate.ts:1657-1668`）。这一点与 `members` 等"缺省即空数组"不同：`quotas` 缺省就是 `undefined`，键不会进入 core。

**字段面不承载生命周期预算。** 冻结层要求蓝图至少能表达 per-template `maxConcurrent`、per-template `maxTotal`、team `maxConcurrent` 与「possibly unlimited」四种量，并逐条给语义：`maxConcurrent` 是同时处于活动运行 / 占用定义范围内的实例上限，`maxTotal` 是该 TeamSession 生命周期内从该 template 成功创建的 `MemberInstance` 总预算，team 级配额对所有 template 聚合（20260829 Architecture `:2212-2223`，§32）；配额属 Team autonomy boundary，human override 不得越过宿主真实资源 / hard limit，并发 create 必须以 durable / idempotent 方式避免 race 超额（`:2231-2235`）。当前语言面每个配额只有 `{maxInstances, maxConcurrent}`，没有 `maxTotal` 的承载字段。**裁决**：`maxInstances` 只量实例数，不得被读成、也不得顶替 `maxTotal`；语言面缺该字段是缺口，不是替代授权。是否新增 `maxTotal` 字段属于语言面扩张，本篇不裁；语义侧的对照与计数窗口的空白见 `26-lifecycle-and-control.md` §9.4。

### 2.8 `capabilityPolicy` 与 `metadata`

`capabilityPolicy` 是域到决策的映射，键必须是小写 slug 且不超过长度上限（`validate.ts:1676-1685`），值闭合为 `allow|deny`（`schema.ts:460`、`validate.ts:1686-1693`）。它没有条目对象，因此"闭合表"退化为"值域 + 键模式"。

**`【设计空白】`**：该字段的语义只在债务登记册里被事后记录（`docs/plans/memo/post-alpha4-debt-register.md:94`、`:162`），且登记册把它判为冻结语义、代码与 spec 披露充分、仅作者技能未披露；设计正本一侧只有 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:358` 的类别名「Team-owned ordinary capability policy」。即该语义是被事后登记的，而不是由设计正本先行裁决。

`metadata` 是字符串到字符串的映射，键与值都有长度上限、值超长即拒绝、缺省为空对象（`validate.ts:1698-1726`）。它的语义是"解释性"的——注释与类型定位都把它放在语义字段之外（`validate.ts:1698` 的分节标题即"interpretation metadata"）。

### 2.9 `toolBindings`（v4 第一族）

条目闭合为 `{owner, name, authorization, io, execution}`（`blueprint-v4.ts:99-100`）。`authorization` 闭合为 `allow|ask|deny`（`blueprint-v4.ts:103`）。`io` 有三个车道 `read / write / network`（`blueprint-v4.ts:105`），其中 rw 车道的模式是 `all|restricted`，且两种模式的**允许键集不同**：`all` 只允许 `{mode, deny}`，`restricted` 允许 `{mode, allow, ask, deny}`（`blueprint-v4.ts:107-112`），注释点名这是 D-03 的"无默认值"；network 车道模式是 `allow|restricted|deny`，`default` 只允许 `ask|deny`，三种模式各自的键集也分别闭合（`blueprint-v4.ts:114-120`）。network 车道另有一条未来兼容裁决：连接目标（DNS / IP / 域名 / URL / 端口）**只预留版本化的策略扩展接口，本轮不解析、也不承诺任何目的地白名单**；已写在文档里的 `restricted` 必须继续如实解析，不得把它当 `allow`，也不得以「反正没实现」为由静默放宽（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:37`、`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:17`）。

`execution` 块的闭合集是 `{implementationOrigin, executionBoundary}`（`blueprint-v4.ts:122-123`）；`implementationOrigin` 闭合为四值 `dsh-native|team-trusted-extension|standalone-runner|remote-provider`（`blueprint-v4.ts:124`），`executionBoundary` 闭合为三值 `trusted-host|confined-subprocess|delegated-remote`（`blueprint-v4.ts:125`）。被**按名拒绝**的 v2 提案字段是 `shadowExecute`（entry）与 `kind/adapterId/runnerId`（execution）（`blueprint-v4.ts:127-131`）。

### 2.10 `memberIoCeilings`（v4 第二族）

条目闭合为 `{templateId, io}`（`blueprint-v4.ts:89-90`）；`io` 的车道与模式校验与 `toolBindings[].io` **是同一批校验函数**，唯一的新事实是 `templateId` 是对本文档模板（含 Leader）的闭合引用（`blueprint-v4.ts:75-81`）。缺省语义被写死为"什么都没声明"：没有行的成员没有天花板，且**绝不合成** `read: all`（`blueprint-v4.ts:83-85`）。同一 `templateId` 出现两行不是合并、也不是按声明顺序取首个，而是整份文档拒绝（`blueprint-v4.ts:143-149`）。

在运行侧，`memberIoCeilings` 不是纯文档面：受治理的 realm 会编译每个成员的天花板，而受治理行里的 v3 文档会被类型化拒绝（`docs/BLUEPRINT-VERSIONS.md:38`、`:39`）。

**`【设计空白】`**：键名与条目形状没有设计文档。Alpha.5 设计正本只有一句"只有在缺少 Member ceiling 表达时，增加**最少作者字段和映射**，重用 v4 三轴词汇/路径匹配/工具绑定；若封闭 Schema 需要新版本，只做加法式版本与显式迁移，不构建完整第二套语言"（`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:69`），全文不出现 `memberIoCeilings` 这个名字；键名与闭合条目形状由 `packages/domain/blueprint/src/blueprint-v4.ts:62-97` 定义，作者文档（`.agents/skills/team-blueprint-authoring/SKILL.md:90`）只是追认。这条链是"计划层一句最小字段 → 代码定义键名与形状 → 作者文档追认"。本文同意只登记这一事实，不把作者文档升级为设计裁决。

### 2.11 `reviewRouting`（v5 唯一新增族）

块内闭合为 `{enabled, officerTemplateId, ordinaryToolApprovals, whenOfficerUnavailable}`（`blueprint-v5.ts:52-58`）。`enabled` 只允许字面 `true`，缺整个块才是"关"（`blueprint-v5.ts:177-184`）；`officerTemplateId` 必须指名一个 **MemberTemplate**，指名 Leader 会被单独命名成 `officer-not-member`（`blueprint-v5.ts:186-201`）；`ordinaryToolApprovals` 的 `default` 只能是 `officer`，理由写死为"Leader 默认会静默绕过专职 Officer"（`blueprint-v5.ts:203-216`）；`leaderExceptions` 的条目是 `{memberTemplateId, tool:{owner,name}}`（`blueprint-v5.ts:61-67`），`memberTemplateId` 必须解析到本文档的成员模板（`blueprint-v5.ts:152-168`），三元组重复拒绝（`blueprint-v5.ts:222-238`）；`whenOfficerUnavailable` 闭合为 `hold|leader`（`blueprint-v5.ts:243-251`）。

`ordinaryToolApprovals` 与 `leaderExceptions` 都是**必填**的：缺任一项都会落进最终拒绝（`blueprint-v5.ts:253-262`），`leaderExceptions` 缺省不是默认空，而是要求显式 `[]`（`blueprint-v5.ts:219-220`）。

`reviewRouting` 的缺省与「受治 trial」是两个层面：一般蓝图**省略**整个块仍是合法 v5 或 v6 文档（只是关闭 Alpha.6 路由）；只有文档自行 opt-in 了 `alpha6ReviewRouting: true` 却没写或关掉该族时，运行时才按 `ADMISSION_ALPHA6_ROUTING_REQUIRED` 拒绝（T2 #7，2026-12-03，`docs/design/04-decision-register.md:94`）。
受治 trial 蓝图须使用 v5 或 v6 并启用 `reviewRouting.enabled: true`。（`docs/TRIAL-GUIDE.md:999-1000`、`:658`；`docs/BLUEPRINT-VERSIONS.md:25-26`）

### 2.12 模板字段按代

模板（Leader 与 Member 共用一套语法，靠位置区分——`schema.ts:345-349`）的字段集：`{templateId, displayName, description, persona, modelPreference, contextPolicy, capabilities}`（`schema.ts:350-358`）。v2 起增加 `requirements`（`schema.ts:416-422`），且 v3 原样继承 v2 模板形状（`validate.ts:414-419`）。

必填性：`templateId` 必填（`validate.ts:422`），`persona` 必填且是多行字符串（`validate.ts:432-436`），其余可选；`modelPreference` 若出现必须是合法模型令牌（`validate.ts:441-450`）。

### 2.13 `capabilities` 按代

`capabilities` 块在全部代保持同一形状，闭合为 `{teamTools, builtinToolDeny, skills, mcp, permissions}`（`schema.ts:360-367`）。块**整体可选**，缺席即旧式行为（`validate.ts:456-460`）；一旦出现，`teamTools / skills / mcp / builtinToolDeny` 是必填的（`validate.ts:971-983`），`permissions` 仍可选（`validate.ts:1041-1045`）。`builtinToolDeny` 的条目必须是精确的内建工具名：控制字符与不可见格式字符在解析期就拒绝，因为下游按精确字符串匹配（`validate.ts:992-1017`）。

### 2.14 `permissions`（L1 声明层的语法）

`permissions` 是闭合的 `{default, allow, ask, deny}`（`schema.ts:510-511`）。`default` 必填且只允许 `ask|deny`（`schema.ts:493-498`、`validate.ts:1078-1085`）；三个车道都是必填数组、可以为空（`validate.ts:1087-1100`）；车道的声明顺序保留、重复项合法（`validate.ts:1096-1099`）。规则闭合为 `{tool, resource}`（`schema.ts:513-514`），工具词表是七个名字 `read / read_image / write / edit / lsp / bash / pwsh`（`schema.ts:483-491`），资源种类是 `exact|subtree|any`（`schema.ts:500-508`）。

shell 类的两条结构性禁则写在语法层：shell 工具 + `exact` 资源在**任何角色的任何车道**都拒绝（`validate.ts:1174-1187`）；**成员模板**的 `allow` 车道不得携带整工具 `any` 规则（`validate.ts:1209-1215`），Leader 例外受运行时双门约束（`schema.ts:469-481`）。`permissions` 的三车道如何编译成运行期规则、以及单次调用如何匹配车道，属于权限语义，见[第 24 篇](24-blueprint-permission-computation.md) §3.1 与[第 25 篇](25-single-call-permission.md) §2.4。

### 2.15 缺失字段在 core 与哈希中的存在性

"可选"在蓝图语言里有两种截然不同的实现，混淆它们会算错哈希：

**第一种：缺省成结构值。** `members`、`requirements`、`memberEnvelopes`、`policyStates` 缺省为 `[]`，`metadata` 缺省为 `{}`（`validate.ts:1396`、`:1414`、`:1447`、`:1590`、`:1699-1700`）。这些键**始终存在**于 core 中，只是值为空结构。

**第二种：缺省即键不存在。** 组装 core 时用 `stripUndefined` 包裹整个对象，被省略的键是 `undefined`，于是**不进入 core**（`validate.ts:1728-1761`）。注释把这条纪律的理由写死：`teamRequirements` 缺省时省略键，使 v1 文档的 core 与哈希逐字节等同于 §E.2 之前（`validate.ts:1728-1733`）；两个权限天花板信封同样是"只在声明时出现"，因此 v1/v2 文档的哈希逐字节不变（`validate.ts:1744-1755`）。注释还专门否定了另一种写法：给缺席文档写 `teamHardEnvelope: null` 会移动每一份 v1/v2 文档的内容哈希，正是该条款禁止的（`validate.ts:1750-1754`）。

v4/v5 两个新增族沿用第二种，并且做得更彻底——连"空对象占位"都不写：

- v4 在没有声明任何 v4 族时**提前返回**，core 就是盖了 4 的 v3 core（`blueprint-v4.ts:591-593`）；有声明时用条件展开只放入已解析的族（`blueprint-v4.ts:613-619`）。
- v5 在没有 `reviewRouting` 时提前返回（`blueprint-v5.ts:291-293`），有声明时才在返回对象里加该键（`blueprint-v5.ts:296-297`）。该族的常量与闭合集定义在 `blueprint-v5.ts:41-73`。

因此三份文档——(a) 根本没有该键、(b) 键存在但值为 `undefined`、(c) 键存在且为空结构——在 v4/v5 族的层面上，(a)(b) 等价于"未声明"（`blueprint-v5.ts:287` 用 `!== undefined` 判声明），(c) 是"声明了空"。这与 3.5 的"未声明族 ≠ 声明了空族"是同一个事实的两面。

### 2.16 各代必填集汇总

把 2.2 的"必填"列按代汇总，得到下表；"必填集"只列顶层字段，模板与条目内部必填单列。

| 代 | 必填顶层字段 | 模板/条目内必填 | 锚点 |
| --- | --- | --- | --- |
| v1 | `schemaVersion`、`blueprintId`、`revision`、`leader` | 模板：`templateId`、`persona` | `validate.ts:1310`、`:1374-1375`、`:1388-1389`、`:422`、`:432-436` |
| v2 | 同 v1 | 同 v1（另接受可选 `requirements`） | `schema.ts:394-397`、`:416-422` |
| v3 | v1 集 + `permissionMutationEnvelope`、`teamHardEnvelope` | 同 v2 | `validate.ts:1574-1577` |
| v4 | 同 v3（继承自 v3 分支） | `toolBindings` 条目：`owner`、`name`、`authorization`、`io` 三车道、`execution` 两轴；`memberIoCeilings` 条目：`templateId`、`io` 三车道 | `blueprint-v4.ts:434-444`、`:398-418`、`:347-383`、`:89-90` |
| v5 | 同 v4 | `reviewRouting` 块：`enabled`、`officerTemplateId`、`ordinaryToolApprovals`（含 `default`、`leaderExceptions`）、`whenOfficerUnavailable` | `blueprint-v5.ts:41-73`、`:177-262` |
| v6 | 同 v5 | 可选顶层标量 `sandboxBackend` | `packages/domain/blueprint/src/blueprint-v6.ts:11-16` |

v4/v5/v6 的顶层必填集不是由自己的表给出的，而是由 `blueprint-v4.ts:590` 的盖版本递归从 v3 分支取得——详见 3.4 与 6.3。

### 2.17 `sandboxBackend`（v6 唯一新增键）

**维护线**　`sandboxBackend` 仅在 v6 顶层接受 `landlock` 和 `bwrap` 两个小写字符串。省略固定使用 Landlock，选定后端不可用时拒绝运行。解析器只将显式选择写入内容哈希。修改后端须创建新 revision，已有绑定和旧版本哈希保持不变。重构线的 v7 继承此键，见 31 §3。

强校验对每个可执行的受限进程绑定分别求成员上界和工具限制的交集，检查未批准及单次批准的范围，失败时给出成员、工具、规则位置和原因。受控文件工具仍逐操作判断。路径类型、挂载和系统能力留到实际部署和启动时核验。旧版仍按原语法解析，启动时按 Landlock 检查。

**出处**　2026-12-12 owner 当轮裁决，登记于 T2 #18。字段和哈希见 `packages/domain/blueprint/src/blueprint-v6.ts:86-118`。

**被取代**　[双后端计划](../plans/active/alpha5-sandbox-first/PTY-SANDBOX-BACKEND-IMPLEMENTATION-PLAN.md) §选择与执行第 1 条建议按需求自动选择。本次裁决固定缺省为 Landlock，不接受 `auto`。

## 3 单一解析入口与派发链

### 3.1 两种读法：弱读与强读

同一个源文本有两条读路径，能力与失败行为都不同：

- **弱读** `inspectBlueprintSource(source)`：永不抛错，非字符串也是一种分类拒绝（`inspect.ts:255-267`）。它只回答"这是不是一个格式上成立、身份可提取的蓝图"，返回 `ok` 时带最小身份 `{schemaVersion, blueprintId, revision}`（`inspect.ts:291-295`）。
- **强读** `parseBlueprint(source)`：全有或全无——任一违规抛 `TeamContractError`，不返回部分结果（`validate.ts:1764-1775`）。

弱读服务于目录/发现面（退役版本仍可见），强读服务于运行面（不可运行即拒绝）。这条分工是"退役必须被看见"能成立的前提（见 1.2）。

### 3.2 单一入口

`parseBlueprint()` 是唯一生产入口（`validate.ts:1776`），流水线写在文档注释里：frontmatter 切分 → YAML 解码 → 整文档强校验 → 内容哈希派生 → 深冻结（`validate.ts:1768-1770`）。三个调用点逐一展开：`splitFrontmatter`（`validate.ts:1777`，定义在 `parse.ts:61`）、`decodeYamlFrontmatter`（`validate.ts:1778`，定义在 `parse.ts:120`）、`validateBlueprintDocument`（`validate.ts:1779`）。

`splitFrontmatter` 的规则是硬性的：必须以 `---` 开头、必须被后一个 `---` 闭合、闭合后的正文 trim 后必须为空——"Team-mode 蓝图没有 freeform 散文段，包括每一份 persona 在内的全部语义都是结构化 frontmatter 字段"（`parse.ts:44-54`、`:99-107`）。

### 3.3 派发链

派发链只有三层，且每层只认识自己那一代的族：

1. `validateBlueprintDocument()` 读 `schemaVersion`，`4` → `validateBlueprintV4Document(record)`（`validate.ts:1345-1346`），`5` → `validateBlueprintV5Document(record)`（`validate.ts:1357-1358`）。
2. `validateBlueprintV4Document()` 检查版本必须是 4（`blueprint-v4.ts:576-582`），剥离两个 v4 族（`blueprint-v4.ts:583-587`），把 core 重新盖成 3 后递归调用**冻结的** `validateBlueprintDocument`（`blueprint-v4.ts:588-590`）。
3. `validateBlueprintV5Document()` 检查版本必须是 5（`blueprint-v5.ts:279-285`），剥离 `reviewRouting`（`blueprint-v5.ts:287-289`），盖成 4 后调用**冻结的** `validateBlueprintV4Document`（`blueprint-v5.ts:290`）。
4. `validateBlueprintV6Document()` 剥离 `sandboxBackend` 后委托 v5 解析继承字段，再检查所选后端的能力（`packages/domain/blueprint/src/blueprint-v6.ts:86-109`）。

因此 v5 的解析路径是 5 → 4 → 3 → v1/v2/v3 字段表，每一跳都"剥离本代新增、盖回上一代、委托"。两个委托点各写了动机，但不是同一句：v5 派发点的注释写成 v1/v2/v3 分支保持逐字节行为、且"每个版本恰好一个解析器——运行时没有第二个事实来源"（`validate.ts:1349-1356`），v4 委托点的注释写成"冻结的 v3 校验器拥有其余全部字段，v4 不增加任何 core 面自由，因此冻结分支在结构上仍然成立"（`blueprint-v4.ts:588-589`）。两句共同的效果才是逐字节不变。

### 3.4 为什么先剥高代字段再委托

剥离不是风格选择，而是**闭合表可能性的前提**。低代解析器会对整份文档执行 `assertNoUnknownFields(record, topLevelFields, ...)`（`validate.ts:1371`），而 v3 的闭合表里没有 `toolBindings`、`memberIoCeilings`（`schema.ts:411-414`），v4 的闭合表里没有 `reviewRouting`（`blueprint-v4.ts:93-97`）。若把整份 v4/v5 文档直接交给低代解析器，它会先把高代字段当作未知字段拒绝，委托就永远走不到。

剥离之后，低代解析器看到的是一份"合法的上一代文档"，于是它能继续行使它唯一该行使的权力：检查**低代字段的必填性**。这带来一个容易忽略的后果——v4/v5 **继承** v3 的必填要求：因为 v4 把版本盖成 3 再递归（`blueprint-v4.ts:590`），v3 分支里的两行 `requireField`（`validate.ts:1574-1577`）同样作用于 v4/v5 文档。v4 文档省略 `permissionMutationEnvelope` 时，报错来自 v3 分支，而不是 v4 的族校验。

### 3.5 哈希按派发投影，不按单一投影

`parseBlueprint` 按文档版本选择哈希投影（`packages/domain/blueprint/src/validate.ts:1781-1796`）。v6 复用 v5 投影并恢复版本号 6，只在作者声明时加入 `sandboxBackend`。

投影本身的构造也是同一模式：v4 投影 = 冻结 v3 投影（盖回 3）+ 已声明的族（`blueprint-v4.ts:626-636`）；v5 投影 = 冻结 v4 投影（盖回 4）+ 已声明的 `reviewRouting`（`blueprint-v5.ts:300-311`）。两者都用"存在才写入"的展开，因此**未声明**族与"声明了空族"在哈希上是两回事。

### 3.6 两条读路径的判定清单

弱读与强读对同一份文档可以给出不同的判定，这不是不一致，而是两个面回答不同问题。弱读可返回的状态与诊断：

| 弱读结果 | 触发条件 | 锚点 |
| --- | --- | --- |
| `ok` + identity | 身份可提取且版本在运行集 | `inspect.ts:291-295`、`:326` |
| `migration-required` + identity | 身份可提取且版本在退役集 | `inspect.ts:305-308` |
| `rejected`（`blueprintId-invalid`） | `blueprintId` 不合法 | `inspect.ts:273-278` |
| `rejected`（`revision-invalid`） | `revision` 不合法 | `inspect.ts:282-288` |
| `rejected`（`schemaVersion-unsupported`） | 版本从未定义 | `inspect.ts:315-323` |

非字符串输入不是抛错，而是被分类为拒绝（`inspect.ts:258-262`）。强读则只有两个出口：返回冻结的 `TeamBlueprint`，或抛 `TeamContractError`；版本问题在强读里对应 `SCHEMA_VERSION_UNSUPPORTED`（非正整数，`validate.ts:1310-1321`）与 `SCHEMA_VERSION_MISMATCH`（不在运行集，`validate.ts:1322-1331`）两个码，其余语法问题一律 `MALFORMED_DTO`。

因此退役版本在两个面上的呈现是"看得见但跑不了"：弱读把它列出来并给出身份与迁移标记（`inspect.ts:297-308`），强读拒绝运行（`validate.ts:1322-1331`）。这正是 1.2 那条"拒绝而不是忽略"的机制落地。

## 4 身份 frontmatter、模板与草稿

### 4.1 identity 三元

身份的权威读法是强读路径：`blueprintId` 与 `revision` 都由 `requireField` 取出后交给各自的 contracts 解析器（`validate.ts:1374-1375`），`schemaVersion` 由版本段取出（`validate.ts:1310`）。弱读路径给出同样的三元组，但只做标量解析（`inspect.ts:264-295`）。

### 4.2 恰好一个完整 `LeaderTemplate`

`leader` 不是数组，而是**一个**记录，因此"恰好一个"由形状保证：`requireField(record, 'leader', '$')` 直接取该对象（`validate.ts:1388-1393`），代码注释把这条不变量指向 Architecture §5.3。`LeaderTemplate` 与 `MemberTemplate` 共用同一套字段与校验函数，靠 `role` 参数区分（`validate.ts:402-407`），唯一的语法差异在权限规则的 shell 类 allow 车道上（唯一分叉是 `validate.ts:1209` 的 `role !== 'leader'` 判定，详见第 5 节）。

### 4.3 members 与模板身份唯一性

`members` 缺省为空数组（`validate.ts:1396`）。模板身份在**整份文档**内唯一，Leader 也参与：先以 `leader.templateId` 播种集合，再逐个成员检查重复（`validate.ts:1401-1411`），错误文本明确写"模板身份必须在整份蓝图内唯一（含 Leader）"（`validate.ts:1406`）。

### 4.4 草稿文件约定

作者环的载体是 `<blueprintId>.draft.yaml`。`stage` 只写/保留这个文件，**不做校验**：已存在的草稿逐字节保留（作者在自己编辑器里改），只有文件名安全性检查（路径分隔符与 `..`）会拒绝（`scripts/blueprint-authoring.mjs:121-160`）。新草稿的骨架是一份最小闭合的 v3 文档，两个权限天花板信封都写 `rules: []`——最窄的诚实声明（"什么都不扩张"），作者显式加宽而不是默认加宽（`scripts/blueprint-authoring.mjs:86-119`）。

草稿对目录不可见：`*.draft.yaml` / `*.draft.yml` 在索引扫描时被忽略，"草稿永远不会进入目录、永远不算重复"（`packages/runtime/src/plugin/blueprint-source-index.ts:24-25`、`:131`）。只有 `validate-save` 把它提升成 `<blueprintId>.yaml`（`scripts/blueprint-authoring.mjs:281-287`）。

`validate-save` 的能力边界必须精确：它做**格式检查器（弱读）+ 身份提取 + 条件性冻结守卫 + 原子替换**，不做强语义校验——"检查器接受但强解析器拒绝的文档会被写入、被目录列出，并在解析时以强解析器的精确诊断失败关闭"（`scripts/blueprint-authoring.mjs:185-190`）。原子替换是同目录 tmp 文件 + `rename`，崩溃不会留下半写目标（`scripts/blueprint-authoring.mjs:163-175`、`:281-286`）。

索引按需扫描：装载时才读目录，不引入文件 watcher，也不引入第三方 parser 依赖。
草稿忽略与按需扫描是同一条装载纪律的两面，都不改变「谁是权威文档」的判定。
（`docs/plans/issue-fix/issue#2/dsh-agent-team-alpha2-blueprint-loading-parallel-repair-plan.md:156`）

### 4.5 `contentHash` 绑定的后果

`contentHash` 不是源字段：它在解析末尾由投影派生，并与 core 一起深冻结（`validate.ts:1790-1804`）。由此产生三条可观察后果：

- 同一个源文本的哈希与格式、字段顺序、哈希自身无关，因为投影是 canonical JSON（`validate.ts:1806-1814`）。
- 未声明族与声明了空族哈希不同（投影用"存在才写入"，见 3.5），所以"加一条空声明"也是一次内容变更。
- 一旦身份被冻结进运行时注册表，**同 revision 的再次保存**被拒绝，理由写死为"冻结意味着权威不再改变，而不是 OS 只读位；同 revision 写入被拒，使它永远无法改动已绑定 Team 的快照"（`scripts/blueprint-authoring.mjs:196-204`、`:232-241`；同一冻结定义的文档表述见 `docs/blueprint-authoring.md:55-71`）。

第三条的边界同样要说清：独立 CLI 没有到活动运行时注册表的公开耐久 seam，因此该守卫是**条件性**的（存在 `registryProbe` 才检查）；缺席时注册表仍是权威，对已冻结文件的误编辑不会改变任何 Team/运行时权威（`scripts/blueprint-authoring.mjs:196-204`）。

「冻结」不是文件系统只读位：它指蓝图文档在运行时是权威，创建 team 时以它为准。
因此要改只能出新 revision；就地编辑一份已用文档不会生效，只会制造身份与内容不一致。
（`docs/blueprint-authoring.md:53-71`）

### 4.6 `validate-save` 的四种拒绝

`validateAndSave` 的结果是封闭的：`saved` 或四种 `rejected` 之一，后者各带稳定 `reason`。docblock 的 `@returns` 只列三种拒绝因（`scripts/blueprint-authoring.mjs:205-206`），第四种 `tool-deny-refused` 由强解析后的 deny 面检查返回（`scripts/blueprint-authoring.mjs:275`，检查块 `:260-280`）。

| 结果 | 触发条件 | 锚点 |
| --- | --- | --- |
| `rejected` / `draft-not-found` | 草稿路径不可读 | `scripts/blueprint-authoring.mjs:209-218` |
| `rejected` / `inspection-rejected` | 弱读拒绝（诊断逐条附上） | `scripts/blueprint-authoring.mjs:219-229` |
| `rejected` / `frozen-revision` | `registryProbe` 对 (id, revision) 返回行 | `scripts/blueprint-authoring.mjs:232-241` |
| `rejected` / `tool-deny-refused` | 强解析通过，但 `builtinToolDeny` 名不在调用方提供的可拒绝面 | `scripts/blueprint-authoring.mjs:260-280` |
| `saved` | 以上皆过；原子替换目标 `<blueprintId>.yaml` | `scripts/blueprint-authoring.mjs:281-287` |

第四项有一个刻意的条件结构：deny 面检查**只在文档强解析通过时**执行，因为"检查器接受但强解析拒绝的文档仍会被写入——目录的逻辑损坏容忍性要求解析期再报"（`scripts/blueprint-authoring.mjs:246-249`）。这与 4.4 的"不做强语义校验"是同一设计的两面：保存环不替运行环做裁决，但一旦它**有能力**做静态判定（deny 名可判定），它就不把未检查的 deny 名放过去（`scripts/blueprint-authoring.mjs:250-253`）。

## 5 禁则：`permissions.default` 拒绝 `'allow'`

`permissions.default` 的合法集是 `['ask', 'deny']`（`schema.ts:493-498`），校验点是一处标量成员检查，错误文本把理由固定为"默认值 `'allow'` 被拒绝：不做静默提权"（`validate.ts:1078-1085`）。同一句理由在类型注释里重复（`schema.ts:495-496`），在 CANON 的 L1 描述里也以同一措辞登记（`CANON.md:126`）。

这条禁则是**语法层**的，不是运行期判定：它不关心某条具体规则是否命中，只在声明处禁止"未命中即放行"的默认值。禁则的作用域也要说准：它禁的是 `default` 的取值，不是 `allow` 车道本身——`allow` 仍是必填车道之一，且规则可以合法地落在其中（`schema.ts:510-511`、`validate.ts:1087-1100`、`:1102-1107`）。

它也不是孤例——同一套"不静默扩张"的思路还体现在：shell 类 `exact` 资源在任何车道都拒绝（`validate.ts:1174-1187`）、成员模板不允许整工具 `any` 的 allow（`validate.ts:1209-1215`）、以及两个权限天花板信封在 v3 起不得缺省（`validate.ts:1574-1577`）。

权限的计算语义不在此篇：L0–L4 分层见[第 23 篇](23-permission-layers.md)，有效天花板算式与本节这条拒绝在加载期的位置、阻断范围见[第 24 篇](24-blueprint-permission-computation.md)（§3.4、§3.6），单次调用判定见[第 25 篇](25-single-call-permission.md)（`CANON.md:121-135`、`:137-139`）。

## 6 形状嵌套 ⊃ 闭合表独立

### 6.1 两个命题同时成立

命题 A（嵌套）：后一代的**键集**是前一代的超集——v2 = v1 + `teamRequirements`（`schema.ts:394-397`），v3 = v2 + `teamHardEnvelope`（`schema.ts:411-414`），v4 = v3 + `toolBindings` + `memberIoCeilings`（`blueprint-v4.ts:93-97`），v5 = v4 + `reviewRouting`（`blueprint-v5.ts:47-50`）。四步都是展开派生，因此"v5 的键集 ⊃ v4 的键集 ⊃ v3 的键集"是构造性事实。

命题 B（独立）：**每一代的表各自闭合、各自生效**。一份文档只按它声明的 `schemaVersion` 对应的那张表解析（`packages/domain/blueprint/src/validate.ts:1347-1376`），不存在"按最宽表解析"的路径。CANON 把这句写成"形状嵌套关系成立，但每一代的表是各自闭合的：v5 的字段集不等于 v4 的超集语义"（`CANON.md:117`）。

两个命题不矛盾：A 说的是"v5 文档允许出现的键集包含 v4 允许的键集"，B 说的是"同一个键在不同代里的**含义与必填性**由那一代的规则决定，不由最宽的那张表决定"（A 由 `blueprint-v5.ts:47-50` 的展开派生给出，B 由 `validate.ts:1361-1371` 与 `blueprint-v4.ts:590` 的版本分支给出）。

### 6.2 反例一：`reviewRouting` 在 v4 下不是"可选字段"，而是未知字段

v4 闭合表只有 v3 的字段和两个 I/O 族。声明 `schemaVersion: 4` 却带有 `reviewRouting` 会触发未知字段拒绝。只有 v5 和 v6 可声明该块。

这就是"嵌套 ≠ 等价"的第一个具体形态：v5 文档里的一个合法键，在 v4 文档里连"存在的资格"都没有——v4 的顶层闭合表不含该键（`blueprint-v4.ts:93-97`），写入即被 `assertNoUnknownFields` 拒绝（`validate.ts:1371`）。

### 6.3 反例二：同一个信封，v2 可选、v3 必填

`permissionMutationEnvelope` 在 v1/v2 的闭合表里**存在但可选**（`schema.ts:241-257`、`:394-397`），v3 的表里也**存在**（`schema.ts:411-414`）——表的成员资格没有变化，变化的是必填性：v3 分支显式 `requireField` 两行（`validate.ts:1574-1577`）。

于是同一串字节 `schemaVersion: 2` + 缺两条天花板信封字段 = 合法；改成 `schemaVersion: 3` = 拒绝。若认为"v3 只是 v2 加大门"，就会把必填性误判成形状差异。注释特意把这两件事分开："闭合性与必填性是两个不同问题、有不同诊断"（`schema.ts:408-409`）。

v4/v5 继承这条必填性，不是通过复制校验代码，而是通过 3.3 的盖版本委托（`blueprint-v4.ts:588-590`）。因此"v4 的必填集"不能从 `blueprint-v4.ts:93-97` 单独读出——那张表只给键集，必填性在 v3 分支。

### 6.4 反例三：`assurance` 被文案承认、被闭合表否认

`toolBindings[].execution` 的闭合表只有两个轴 `implementationOrigin` + `executionBoundary`（`blueprint-v4.ts:122-123`）。但同一个文件里，拒绝被移除字段的文案写"v4 记录**三个**轴（implementationOrigin / executionBoundary / assurance），而不是 kind/adapter/runner（D-05）"（`blueprint-v4.ts:354`），另一处诊断文本也称该块为"three-axis axes"（`blueprint-v4.ts:349`）。

因此 `assurance` 处于第三种状态：它既不是"v4 接受的可选字段"（闭合表不含它，写入会得到 unknown-field），也不是"被移除的 v2 提案字段"（`BLUEPRINT_V4_REMOVED_FIELDS` 只列 `shadowExecute` 与 `kind/adapterId/runnerId`，`blueprint-v4.ts:127-131`）。它是**文案里有、表里没有**的轴。第 7 节并行记录这条差异，本节只把它作为"嵌套不推出等价"的第三个证据：即便某天 `assurance` 进入 v5 的闭合表，也不能反推 v4 文档可以携带它。

### 6.5 每代闭合表的位置（一张索引）

| 代 | 顶层闭合表 | 条目级闭合表 |
| --- | --- | --- |
| v1 | `schema.ts:241-257`（15 键） | 模板 `schema.ts:350-358`；capabilities `schema.ts:360-367`；信封 `schema.ts:272-314`；策略状态 `schema.ts:431`；配额 `schema.ts:434-437`；权限 `schema.ts:510-514` |
| v2 | `schema.ts:394-397`（= v1 + `teamRequirements`） | 模板 `schema.ts:416-422`；v2 需求 `schema.ts:379-384` |
| v3 | `schema.ts:411-414`（= v2 + `teamHardEnvelope`） | 模板沿用 v2；信封沿用同一套 |
| v4 | `blueprint-v4.ts:93-97`（= v3 + 两族） | `toolBindings` `blueprint-v4.ts:99-131`；`memberIoCeilings` `blueprint-v4.ts:87-90` |
| v5 | `blueprint-v5.ts:47-50`（= v4 + 一族） | `reviewRouting` `blueprint-v5.ts:52-67` |
| v6 | `packages/domain/blueprint/src/blueprint-v6.ts:11-16` | 可选标量 `sandboxBackend` |

### 6.6 反例四：v3 文档"缺" v4 族不是缺陷

从"v4 ⊃ v3"容易滑向另一个误读：v3 文档没有 `toolBindings` / `memberIoCeilings`，所以它"缺字段"。语言层的事实相反——这两个键在 v3 的闭合表里**根本不存在**（`schema.ts:411-414`），因此 v3 文档不是"声明了空族"，而是"没有这门语法"。同一个缺席在 v4 里有第三种含义：族可以存在但为空数组，此时"空数组什么都声明，与缺席不同——但非数组是缺陷"（`blueprint-v4.ts:599-601`）。

三种状态必须分开：

- v3 文档：键不在表内，写入即未知字段拒绝（`validate.ts:1371`）。
- v4 文档、无该键：未声明，不合成任何上界（`blueprint-v4.ts:83-85`）。
- v4 文档、空数组：显式声明"没有行"，哈希与无键不同（见 2.15、3.5）。

运行侧还有一层独立判定：受治理的 realm 会拒绝 v3 文档（`docs/BLUEPRINT-VERSIONS.md:39`），理由是 realm 要求该文档能声明成员 I/O 天花板。这是**运行策略**，不是语法判定；把它读成"v3 语法不完整"会混淆两个平面（`docs/BLUEPRINT-VERSIONS.md:38` 同时记载 v4 文档可编译这些族）。

## 7 并行记载：第三执行轴（`assurance`）

本节只并列两侧证据，**不做裁决**。两侧各有自己的锚点，任一侧都不能被另一侧"解释掉"。

### 7.1 设计侧：执行面是三个轴

候选设计 D-05 把 schema 的执行事实定义为**三个独立字段**：`implementationOrigin`（四值枚举）、`executionBoundary`（三值枚举）、以及 `assurance`——后者"逐能力记录机制/作用 Realm/可信根/证据，取值 `enforced | author-trusted | partial | unsupported | untested`"（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:54`）。同一份候选的 D-08 要求全部枚举严格成员检查，并**点名** `assurance.level`（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:79`）。

设计侧还给了 `assurance` 的授权语义：schema 允许作者**声明** assurance 期望与 provider 绑定，但求值路径上 assurance "只能由运行时探测 + 证据推导"，schema 声明本身零授权力（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:95`）。CANON 的分层骨架也把 assurance 轴放在 L4 执行面，与 `memberIoCeilings` 并列（`CANON.md:134`）。

### 7.2 代码侧：闭合表只有两个轴，文案却说三个

- 闭合表只有两个字段：`BLUEPRINT_V4_EXECUTION_FIELDS = ['implementationOrigin', 'executionBoundary']`（`blueprint-v4.ts:122-123`）。作者写入 `execution.assurance` 会落进未知字段拒绝（同一份 v4 校验器对 `execution` 的键做闭合检查：已移除字段单独命名，其余每个键逐个产 `unknown-field`，`blueprint-v4.ts:384-388`）。
- 但拒绝文案与诊断文本都说三个轴：`'${key}' is a REMOVED v2-proposal field: v4 records the three axes (implementationOrigin / executionBoundary / assurance), not kind/adapter/runner (D-05)`（`blueprint-v4.ts:354`），以及 `the execution block must be a record declaring the three-axis axes`（`blueprint-v4.ts:349`）。
- `assurance` 在 `packages/domain/blueprint/src` 的**全部源码**里只出现这一次（`blueprint-v4.ts:354`）；它不在任何闭合表、不在 `BLUEPRINT_V4_REMOVED_FIELDS`（`blueprint-v4.ts:127-131`），也不是任何枚举成员（`blueprint-v4.ts:124-125`）。

### 7.3 差异只登记，不裁决成因

三轴文案与两键闭合表写在同一份校验器里（`blueprint-v4.ts:122-123` 对 `:349`、`:354`）。本文不推断哪一侧是笔误、哪一侧是意图：`assurance` 既不在闭合表、也不在 `BLUEPRINT_V4_REMOVED_FIELDS`，全源码只出现一次；"被推迟到后续版本""被并入 `executionBoundary` 语义""文案先于实现"这三种读法都没有文档裁决，本文不替设计补这层解释。

本文的立场仅限一句：这是**设计侧要求存在、代码侧不接受**的差异，所以在本篇的语言登记里，`assurance` 的标记是 **`【实现空白】`**——设计已给出形状（三轴、五值 level、严格枚举、零授权力），代码的闭合表尚未容纳它。它不是 `【设计空白】`，因为设计文本确实给出了裁决；也不是"已实现但未文档化"。

两侧并列而不合并，是 CANON 对设计矛盾的硬要求（`CANON.md:117` 的"每一代的表各自闭合"，以及 §0.6 的并列记载纪律）。

## 8 证据边界

1. **行号基线**　旧版本的核查记录以 2026-12-09 为准。v6 以 T2 #18 和本篇 §2.17 为准。

2. **未覆盖的语义**：权限分层计算（L0–L4 的算式、preset 叠加、硬界裁剪）、单次调用判定、执行面 runtime 的 assurance 求值、持久化与权威快照机制，均不在本篇；这是 CANON 边界矩阵规定的分工（`CANON.md:137-139`、`:156`），不是遗漏。

3. **`【设计空白】` 的判定方法**：键名/条目形状"无设计文档"一类断言，依据是本次对 `docs/` 的键名检索与对设计正本的回读（`docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:741-746`、`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:69`、`docs/plans/memo/post-alpha4-debt-register.md:94`、`:162`、`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:358`、`:385`）；§7.3 对 `assurance` 缺席罗列的三种解释没有第一手文档落点，本文不据此裁决。检索只覆盖 `docs/`、`.agents/skills/` 与领域包源码，**不覆盖** `references/`（该目录在本环境不存在）与 git 历史中的旧设计稿；因此"无设计文档"的严格含义是"当前树 的文档树里没有"，不是"从未存在过"。

4. **`【实现空白】` 的判定方法**：`assurance` 一条依据三件事——设计候选文本给出三轴与五值 level（`ADR-CANDIDATE-blueprint-schema-vnext.md:54`、`:79`、`:95`）、v4 闭合表只收两轴（`blueprint-v4.ts:122-123`）、以及 `assurance` 在 `packages/domain/blueprint/src` 中仅出现于拒绝文案（`blueprint-v4.ts:354`）。本文没有检查是否存在尚未合并的分支实现了它。

5. **未读文件**：`docs/trial/trial-team.v5.yaml` 未逐行回读，因此本文不含"示例文档里某字段实际取值"一类断言；对 v5 族的全部断言都来自解析器源码（`blueprint-v5.ts:47-311`）与形状文档（`docs/BLUEPRINT-VERSIONS.md:37-39`）。

6. **归属说明**：`docs/BLUEPRINT-VERSIONS.md:38`、`:39` 中关于"受治理 realm 会编译 `memberIoCeilings`、v3 文档被 `REALM_DECLARATION_INVALID` 拒绝"的陈述，来自该文档自身的记载；本次未回读 realm 编译路径的源码，因此本文只把它作为"该文档如此记载"引用，不作为本篇独立验证的事实。


## 附录：历史裁决补录（2026-12-10）

本附录按「最近一次决策为准」补入两条只活在 flat 文档、本篇无陈述句的已裁产品行为。两条都不是实现细节：它们决定同一份文件在不同入口得到的是同一个判词，还是两个。

- **递归 YAML anchor 是类型化拒绝，不是崩溃**。**当前裁决**：`metadata: &m { self: *m }` 这类文档解码出的是真正的循环对象；循环在**唯一解码点**被检测（堆有界的显式栈深搜），并以 typed `MALFORMED_DTO`（「recursive anchor — a YAML node contains itself」）拒绝。**共享但无环的 alias 复用仍然合法**。因此 `inspectBlueprintSource` 与 `parseBlueprint` 对同一个文件必须给同一个判词——「检查器说 OK、强读崩栈」是可判定的缺陷，不是可接受的差异。同族的解码失败保因（不把原因混成一句）见同一节的另一条。**出处/依据**：`docs/blueprint-authoring.md:158-166`、`:167-171`。**被取代版本**：无——此前本篇只有「其余语法问题一律 `MALFORMED_DTO`」的兜底句，没有循环检测与「两入口同判」这条不变量。

- **蓝图坏掉的三种形态是三个码，不是一类**。**当前裁决**：**内容坏**（YAML 语法/结构错）= `TEAM_BLUEPRINT_SOURCE_INVALID`，`details.cause.details.sourceName` 给文件名、`details.cause.details.domainCode` 给 `MALFORMED_DTO`；**读不出来**（权限/IO）= `TEAM_BLUEPRINT_FILE_UNREADABLE`，细节是 `{name, reason:"file-unreadable", code:"EACCES"}` 一类；**文件消失** = `TEAM_BLUEPRINT_NOT_FOUND`——不是 `FILE_UNREADABLE`，因为扫描器只收真实存在的文件，**文件消失等于身份消失**。**出处/依据**：`docs/TRIAL-GUIDE.md:134-138`。**被取代版本**：更早的文档把「文件没了」写成读不出，该段自述「早期文档在这一点上写错过」，以六个世界的实测为准。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **`modelPreference`「在场但畸形」必须与「字段缺席」后果不同**。**当前裁决**：字段**缺席**时这一次调用跳过模型参数、保留会话当前模型；字段**在场但畸形**时必须真正失败（typed / runtime error，`INVALID_TEMPLATE_MODEL_PREFERENCE`），**绝不能**与缺席一样返回 `undefined` 后静默回落静态默认模型。**出处/依据**：`docs/plans/finished/PR30-model-preference-review-supplement-fix-guide.md:16`、`:106-109`、`:157`。**被取代版本**：无——`docs/design/21-blueprint-language.md:169` 只规定作者侧「`modelPreference` 若出现必须是合法模型令牌」，把畸形当成校验问题，没有规定运行期后果；本条把「无静默回退」这条产品承诺落到模型面上。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 requirement 只接受可真实 probe 的闭合六域
**当前裁决**：`requirements` 的 `domain` 取值是闭合六域——`tools`、`skills`、`MCP servers`、`model/provider routes`、`persona/runtime-context compatibility`、`Team structural runtime capabilities`，每个域都必须是运行时能真实 probe 的对象；未知 domain 是蓝图校验错误（typed 拒绝），不得忽略，也不得降级为警告。
不可 probe 的域即使名字看似合理也不得写进蓝图；requirement 只表达「环境必须满足什么」，不表示「请 Team plugin 自动安装这个 capability」。
出处：docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1910-1923
被取代：无
覆盖：34#562, 34#563, 34#564

### G.2 两级 requirement 各自约束自己的 normal work
**当前裁决**：Team 级 requirement 只约束整个 Team 的 normal work，模板级 requirement 只约束该角色或该模板的 normal work，两级不得互相替代。
v1 读取视角把模板 requirements 视为空，是该代读取器的既定语义，不改变两级各自约束自己 normal work 的分工。
出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:205-216
被取代：无
覆盖：71#77

### G.3 `modelPreference` 同时接受裸 model 与全限定路由
**当前裁决**：`modelPreference` 的合法集合是 `model`、`provider/model`、`provider/model/with/additional/slashes` 三形式，裸 model 是一等受支持写法，不是遗留错误或待废弃形式；空串、前导 `/`、尾随 `/`、含空白的值均为非法。
把 schema 收窄为只接受 `provider/model` 会改变既有蓝图的可解析性，属破坏既有蓝图的裁决变更，须另立裁决。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:416-494，docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:1370-1397
被取代：无
覆盖：69#116, 69#117, 69#125, 69#133, 69#134

### G.4 全限定路由只在第一个 `/` 处切分
**当前裁决**：值含 `/` 时，首个 `/` 之前整体是 provider、之后整体是 model，两段都必须非空，第二个及后续 `/` 属于 model 字符串，例如 `qiyuan-self/qwen3.8-27b` 解释为 provider=`qiyuan-self`、model=`qwen3.8-27b`，`openrouter/meta/llama-x` 解释为 provider=`openrouter`、model=`meta/llama-x`。
按末个 `/` 或按通用路径规则切分会得到不同的 provider，因此不得改用后两者。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:422-435，docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:460-494，docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:1474-1487
被取代：无
覆盖：69#119, 69#120, 69#121, 69#420

### G.5 裸 model 的 provider 只由部署基线补齐，且解析期不改写原值
**当前裁决**：裸 model 解释为 provider=`config.staticModel.provider`、model=该裸值，provider 只取部署默认 provider，不从模板、实例或运行时上下文推断或继承。
解析阶段保留作者写入的原值，补全发生在派生出模型路由的时点；字段缺席不同于裸值，缺席是跳过模型参数并保留会话当前模型，裸值则明确指名部署默认 provider 下的某个 model。
出处：docs/plans/finished/PR30-model-preference-review-supplement-fix-guide.md:678-696，docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:437-462，docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:1380-1386
被取代：无
覆盖：52#213, 69#124, 69#126, 69#127, 69#128, 69#387

### G.6 已声明的 provider 不被部署基线覆盖
**当前裁决**：全限定路由里的 provider 原样保留，部署基线只在 provider 缺失时补齐，不得覆盖已给定值；全限定写法允许跨 provider 路由，因为 Team 只声明使用宿主的哪条路由，不重新定义 provider。
覆盖已声明的 provider 等于把作者写死的路由静默改成部署默认值，是同一份蓝图在不同部署下被解释成不同模型。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:460-462，docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:1460-1472
被取代：无
覆盖：69#129, 69#130, 69#416

### G.7 Leader 审批工具必须成对声明并由 Team 信封放行
**当前裁决**：需执行 Leader 级审批的 Leader 模板，其 `capabilities.teamTools` 必须同时列出 `team_list_pending_control` 与 `team_resolve_control`，且 Team 信封必须放行 `resolve-control` 操作。
只声明其中一个工具不构成合规声明；工具声明只决定可见性，不授予裁决权，裁决权仍在 ControlService 的角色闭包，信封不放行时工具可见但审批无法落地。
出处：docs/plans/finished/dsh-agent-team-c1-leader-approval-repair-plan.md:655-671
被取代：无
覆盖：67#218, 67#219

### G.8 内部概念接口不得升为 Blueprint 语法
**当前裁决**：成员 I/O 策略、工具 I/O 限制、有效 I/O 策略这类编译期概念接口只作实现契约，其签名可在 PR 内冻结，不得成为新的 Blueprint 作者语法；任何新增作者键必须先在 §2.2 顶层字段表登记并走版本翻转，否则按未知字段拒绝。
以接口类型或字段名直接扩展 YAML，会让实现签名变成作者契约，绕开闭合表与版本治理。
出处：docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:77-89
被取代：无
覆盖：110#23

### G.9 版本迁移是显式操作，三态报告缺一即不合格
**当前裁决**：版本迁移必须由作者显式发起并产出机器可读报告，逐字段给出 `carried` / `rejected` / `requires-decision` 三态；硬不变式是升级后的有效权限集不得大于升级前，出现扩权（`MIGRATION_PERMISSION_WIDENING`）即判迁移不合格。
缺三态报告、就地静默升级、把「无法映射且宽于原语义」的字段按 `carried` 处理，三者都违反同一条不变式；无法映射的字段一律 `rejected` 并要求作者决策。
出处：docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:68-75
被取代：无
覆盖：121#24

### G.10 `06` C4 四属性与 `toolBindings` 的对照
**当前裁决**：`06` C4 的四属性是**登记面**的语言，`toolBindings` 是**运行时绑定**的语言，两者不是同名同义词；读 `06` C4 时必须按下表落到具体字段，不得为它新增第二套字段。

| `06` C4 属性 | 取值 | 语言层落点 | 读法 |
| --- | --- | --- | --- |
| 调用名 | 例 `read` / `write` / `edit` / `bash` | `toolBindings[].name`（`blueprint-v4.ts:99-100`） | 同名直用；调用名与「哪个工具实际被执行」是两件事，后者由工具登记决定 |
| 来源 | 例 `dsh-native` / `self-developed` | `toolBindings[].owner`（同处） | `owner` 是工具的作者来源，不是成员身份；`dsh-native` 对应宿主原生，`self-developed` 落在 `team-trusted-extension` / `standalone-runner` 一侧，不引入新字段 |
| 作用效果 | `{read, write, web, none}` 的子集 | `toolBindings[].io` 的三条车道 `read` / `write` / `network`（`blueprint-v4.ts:105`） | `web` = `network` 车道；`none` = 该条目不登记任何车道（`io` 缺席），不是「登记了一个空车道」 |
| 管理模式 | `{fs, subprocess, pty, web, none}` | `toolBindings[].execution.executionBoundary`（`trusted-host` / `confined-subprocess` / `delegated-remote`，`blueprint-v4.ts:125`）叠加车道 | `fs` 走文件车道、执行面在 `trusted-host` 一侧；`subprocess` 对应 `confined-subprocess`；`web` 对应 `network` 车道；`pty` 与 `none` 在三值里没有同名落点，属词汇缺口 |

`pty` / `none` 的缺口是**词汇层**的，不是语义层的：`none` 可由「该工具不登记任何 io 车道、执行面取 `trusted-host`」如实表达；`pty` 在当前执行边界闭集里没有对应值，需新增取值或改 `06` 措辞（登记见 `dev/engineering/core-spec-control.md` 的 C3）。
出处：docs/design/06-core-design-specification.md（C4）；`packages/domain/blueprint/src/blueprint-v4.ts:99-125`
被取代：无（`06` 2026-12-10 首次落库即按本表读）
覆盖：—（本条目由 `06` 落库轮新增，不来自历史段落）
