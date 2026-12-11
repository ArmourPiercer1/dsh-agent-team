# 23 权限层级模型

> 本篇承载 `04-decision-register.md` 的 13 条当前裁决：T2 #9 / #16、T3 #1–#3 / #7 / #10、T4 #2 / #4–#5、T5 #2 / #4、T8 #3，按 L0–L4 层重排；逐主题台账是 04 的对应 T 行。

本文定义 Team mode 的权限层级模型：L0–L4 五层各由什么对象承载、能表达与不能表达哪些判词、谁写谁读、与相邻层的边界，以及越界后落到代码里的具体后果。三个信封概念族、两个平面、`policyStates` 的三份存在、`requiredAuthority` 的语义各自成章。本文不推导算式：加载期有效天花板的计算见 `24-blueprint-permission-computation.md`，单次调用判定式见 `25-single-call-permission.md`，两条真实执行路径见 `27-execution-plane.md`，表与快照的存储细节见 `28-persistence-and-authority.md`。

## 1 「层」是承载者上界链，不是时序

**定义**：本文的「层」指**权限判词的一份承载者**，以及该承载者对下层施加的**上界**。五层按上界关系排列——L0 是最外层（最容易被误认为"最后一个检查"，实际是第一个被固化的边界），L4 是最贴执行的一层。层与层之间是 `上界(outer) ⊇ 上界(inner)` 的包含关系，不是"调用时先过哪一层、后过哪一层"的顺序。

**为什么不是时序**。一次工具调用并不会依次经过五个检查点：L0 与 L1 在**加载期**就被编译进同一份成员绑定，L2 在**决策时刻**叠加，L3 把绑定与叠加结果算成一个判词，L4 在真实系统调用点复读一次。代码上四件事分处四个模块：编译是 `packages/runtime/member-io-policy/src/compile.ts:176`，决策是 `packages/runtime/governance/service.ts:1405` 的 `judgeCeilingPoint`，单次判定是 `packages/runtime/operation-permission/permission-resolver.ts:231`，执行面复读是 `packages/runtime/controlled-fs/src/open-at-exec.ts:5-13`。把这四段读成"时序"会得出"L4 可以重新判断 L3"的错误结论；把层读成"上界链"才会得出正确结论：L4 只能**再确认** L3 的判词，不能改写它。

**「越界」的两种形态**。其一，**表达越界**：某一层试图表达只有另一层才能表达的判词（例如让 L4 表达 `ask`）。其二，**入口越界**：绕过某层的唯一写入口直接改其载体（例如绕过 L2 的治理变更入口直接写 `permission_overlays` 表）。两种越界在代码里都有对应的事实结构，下文逐层给出。

**上界方向的验证点**。`BOUND_AUTHORITY_DOCUMENTS` 表把"哪个 authority 位置被哪份文档绑住"写死为闭合表（`packages/runtime/governance/authority-ceiling.ts:291-309`）：Leader 同时被 `teamHardEnvelope` 与 `permissionMutationEnvelope` 绑住，Human User 只被 `teamHardEnvelope` 绑住，Human Admin 不被任何文档绑住。这张表就是"层是上界链"的最小证据——同一份文档对不同位置的上界不同，因为它绑的是**位置的上界**，不是**调用的一步**。

## 2 L0 租户硬界

### 2.1 承载者

L0 的载体是蓝图文档的顶层字段 `teamHardEnvelope`，它从来不是可选字段（`packages/domain/blueprint/src/schema.ts:405-408`）；v3 的要求性变化落在 `permissionMutationEnvelope` 上，要求性本身在 `packages/domain/blueprint/src/validate.ts:1574-1577` 检查。写进文档时走 authoring 校验名 `BlueprintAuthorityEnvelope`（`packages/domain/blueprint/src/types.ts:352`），进入运行时后换成视图名 `AuthorityEnvelope`（`packages/domain/authority-envelope/src/authority-envelope.ts:253`）。三个名字指同一套语法：字段集 `{rules}`（`schema.ts:272`）、规则集 `{operationClass, matcher, maximumEffect}`（`schema.ts:275-279`）、matcher 种类 `exact | subtree | fingerprint`（`schema.ts:303-307`）、效果阶梯 `allow | ask | deny`（`schema.ts:310-314`）。两份 envelope 一经装入即在 `TeamSession` 生命周期内不可变，且对每次 one-shot 调用始终收窄（T8 #3，`docs/design/04-decision-register.md`:245）。

v3 的必填性是**要求**而非**形状**：`schema.ts:400-409` 明写 v3 = v2 加恰好一个键，`permissionMutationEnvelope` 停止可选、`teamHardEnvelope` 从来不空；要求性在 `packages/domain/blueprint/src/validate.ts:1574-1577` 检查——`schemaVersion === 3` 时两个字段都用 `requireField` 取，缺失即类型化拒绝，绝不使用默认值。这一点是 L0 与 L1 最根本的分界：L1 的 `permissions` 可以不写（有 `default` 兜底），L0 在 v3 上不可不写。

### 2.2 能表达什么

L0 只能表达一件事：**对某个 `(operationClass, matcher)` 组合，权限最多可以被改到哪一档 effect**。这是"改动的上界"，不是"某次调用的判决"。表达力的三个维度都闭合：

- 操作类闭合为七个工具名 `read | read_image | write | edit | lsp | bash | pwsh`（`schema.ts:483-491`），不是开放字符串；
- matcher 闭合为三种，且与类配对：文件类只配 `exact`/`subtree`，shell 类只配 `fingerprint`（`schema.ts:281-301` 的注释 + `validate.ts:781-792` 的强制配对拒绝）；
- effect 闭合为三值，`maximumEffect` 就是该规则的**上限**（`schema.ts:309-314`）。

三个维度都闭合带来一个重要后果：L0 的规则集**不存在"通配一切"的写法**。语法里没有 `any`，matcher 必须是 `exact`/`subtree`/`fingerprint` 之一（`validate.ts:772-778` 拒绝第四种值）。因此"给整个租户开一个万能上限"在 L0 语法上不可表达——这是设计选择，不是遗漏。

### 2.3 不能表达什么

| 判词 | 可表达 | 原因锚点 |
| --- | --- | --- |
| `allow` | 可（作为上限） | `schema.ts:310-314` |
| `ask` | 可（作为上限） | 同上 |
| `deny` | 可（作为上限） | 同上 |
| "本次调用就是 allow" | 不可 | L0 产出 `EffectiveCeiling`，不是判决（`authority-envelope.ts:345-350`） |
| "本次调用免审批" | 不可 | ask 只能压低上限，审批与否由 L3 的 ladder 决定（`service.ts:1405`） |
| "按成员实例区分" | 不可 | 文档级载体，无实例维度（`schema.ts:272` 只有 `rules`） |
| "无规则 = 拒绝" | 不可（语义归平面） | 同一份 `{rules: []}` 在两平面上含义相反（见 §9） |

**"能表达 ask 但不能表达免审批"是 L0 最容易被误读的一格**。`maximumEffect: 'ask'` 的意思是"这个资源上的权限改动最高只能改到 ask 档"，不是"这个资源上的调用需要审批"。后者是 L3 的 ladder 与审批平面的事。把两件事混起来，就会写出"L0 里的 ask 等于审批要求"这种既不成立也无法落到代码的断言。

### 2.4 唯一写入口

L0 的写入口**只有一个**：把 `teamHardEnvelope` 写进一份蓝图文档并通过 authoring 校验。运行时没有任何工具能改写它——十六个团队工具的闭集是 `CENTRE_TOOL_NAMES`（`packages/runtime/src/plugin/vnext/admission.ts:105-122`），其中 14 个是字面 spec（`packages/tools/src/tools.ts:532-1415` 的十三份 + `:1729-1898` 的 `team_shell_task`）、授权与撤回两个由该文件 `:1529` 的 `toolName` 生成，里面没有"改硬界"这一项，L2 的 `team_grant_permission` 描述里也明写"Does NOT change the Leader's own permissions"（`tools.ts:1531`）。

文档一旦被接受即成为 hash-bound 快照：content hash 由 `deriveContentHash` 对规范化后的文档算出（`packages/domain/blueprint/src/blueprint-v4.ts:655`），运行时读数带着 `blueprintContentHash`（`packages/runtime/src/plugin/permission-plane.ts:1004`）。因此"改 L0"在运行时的正确形态不是"写一个字段"，而是"装入另一份蓝图"——那是生命周期操作，不是权限变更操作。

### 2.5 唯一读入口

L0 的读取有且只有一条链：authoring 文档 → `buildAuthorityEnvelope` 做**唯一一次** AST→runtime 规范化 → 交给 ceiling 读函数。`buildAuthorityEnvelope` 在 `packages/runtime/src/plugin/permission-plane.ts:557-588`，其文档注释在 `:533-556`，明写两份 v3 文档都过这一个函数、"identical mapping, identical provider discipline, one place for a reviewer to audit"。规范化之后，domain 侧的 `effectiveAuthorityCeiling` 与 `narrowingForApproval` 只接受 runtime 形状（`authority-envelope.ts:494`、`:524`），不再接触声明形状。

装载进运行时的唯一注入点是 `createAuthorityCeilingReader`（`permission-plane.ts:1003-1010`），它的入参 `facts` 被 `Pick` 成四个字段：`teamHardEnvelope`、`permissionEnvelope`、`blueprintSchemaVersion`、`blueprintContentHash`。这四字段的选取本身就是一条边界声明：`facts` 只暴露两份文档、schema 版本与 content hash 四个读取器，不暴露策略编译产物、不暴露路径解析、不暴露成员角色。成员实例 id 不是被暴露的 facts——它是返回的读取函数的**入参**（`permission-plane.ts:1005-1009`），只用来定位该成员绑定的文档。

### 2.6 与 L1 的边界，与越界后果

L0 与 L1 都在同一种蓝图文档里，但作用完全不同：L1 声明"初始三车道"，L0 声明"这些车道上的权限之后最高能被改到哪"。L0 不读 L1（`schema.ts:260-271` 的 "The two envelopes NEVER read each other" 虽写的是权限天花板族与操作令牌族，但同样的"不互读"纪律在 `permission-mutation.ts:15-36` 的 D2 裁定里被重申到全部信封概念上）。

**越界后果 A：把 L0 当判决用**。代码上表现为把 `EffectiveCeiling` 直接当 `Admission` 返回。两者的形状不兼容：前者是 `decided | no-authority | undetermined` 三态（`authority-envelope.ts:345-350`），后者是 `allow | ask | deny` 三态加拒绝码（2026-12-08 该文件路径如此：`packages/runtime/src/plugin/vnext/admission.ts:316-319`）。类型系统会拦下直接赋值，但用 `as` 可以绕过，绕过之后 `no-authority` 会落进 `deny` 分支——把"没有授权可谈"误报成"被拒绝"，这正是 `authority-envelope.ts:363-367` 的注释警告的那件事（"`deny` is an answer to a request that was considered"）。

**越界后果 B：运行时改 L0**。任何"临时放宽硬界"的实现都必须改写 hash-bound 文档或绕过 `blueprintContentHash` 校验。前者破坏快照不可变性，后者让 L0 与实际文档脱钩；`permission-plane.ts:1040-1041` 的 `blueprintContentHash === undefined` 分支直接返回不可读上下文（fail-closed），就是为堵这条缝而存在的。

## 3 L1 蓝图声明权限

### 3.1 承载者

L1 的载体是模板的 `capabilities.permissions` 块：`capabilities` 的闭合字段集是 `teamTools | builtinToolDeny | skills | mcp | permissions`（`schema.ts:361-367`），`permissions` 的闭合字段集是 `default | allow | ask | deny`（`schema.ts:511`）。它是**模板级**载体：Leader 模板与成员模板共用一套 schema（`schema.ts:345-358`），差异由位置与角色参数表达，不由字段表达。

三车道是数组，每条规则是 `{tool, resource}`（`schema.ts:514`），`resource` 是 `exact | subtree | any`（`schema.ts:508`）。`default` 是唯一兜底值，闭合为 `ask | deny`（`schema.ts:493-498`）。

L1 还有第二个**形状载体**，它不是三车道：`BlueprintPolicyEnvelope.autonomyEnvelope`（`packages/domain/policy/src/types.ts:304-315`）是逐 cell 的 item 上限——"what the Team's own agents may autonomously reach"，缺省或 `deny` 的 cell 边界为空，任何 overlay 都不能在该 cell 内授予（`:307-315` 的注释；invariant 36/37）。它与模板 envelope **联合**生效，不是替代：`capabilities.permissions` 说"这个位置能走哪条车道"，`autonomyEnvelope` 说"这个 Team 的 agent 在某个 cell 上最多能自主到哪"；它随 `EffectivePolicyInput.blueprint` 进入纯解析器（`:379-380`）。它属于 L1 而不属于 §8 的五名三族：那五名是操作令牌族、权限天花板族、I/O 天花板族，`autonomyEnvelope` 既不含 token 集合，也不含 ceiling 的 `{operationClass, matcher, maximumEffect}` 规则形，也不是 I/O 车道。

### 3.2 能表达什么

L1 是五层里**三值表达力最完整**的一层：`allow`、`ask`、`deny` 三个车道都能写规则，`default` 能在两值里选，资源粒度能到路径（`exact`）、路径子树（`subtree`）、整工具（`any`）。同一份策略里三种粒度可以混用，校验保留声明顺序、允许重复规则（`validate.ts:1087-1100` 的 `lane` 构造，声明顺序保留在 `:1096`）。

shell 类是唯一的例外轴，且是**角色相关**的：成员模板的 `allow` 车道不允许 shell 类规则，`exact` shell 资源在任何角色的任何车道都被拒（`schema.ts:463-482`）；Leader 模板的 `allow` 车道可以用整工具 `any` 写 shell 规则，但那条规则**不自动生效**——它还要 Leader 的有效操作令牌信封携带对应 token（`'bash'`/`'pwsh'` 分别计），否则运行时把 allow 降级到 `user-approval` 的 ask 路径（`schema.ts:470-476` 的 exec-autonomy-contract 条款）。这条"声明了的 allow 也可能不生效"是 L1 与 L0 之外的第三个上界来源，但在层模型里它属于 L1 的**生效前提**，不是独立一层。

### 3.3 不能表达什么

| 判词 | 可表达 | 原因锚点 |
| --- | --- | --- |
| `allow` | 可（车道 + 规则） | `schema.ts:511`、`:514` |
| `ask` | 可 | 同上 |
| `deny` | 可 | 同上 |
| `default: allow` | 不可 | `validate.ts:1082` 逐字拒绝："a default of 'allow' is rejected: no silent privilege expansion" |
| 按成员实例的特例 | 不可 | 模板级载体（`schema.ts:345-358`） |
| 运行时追加/撤销 | 不可 | 无写入口（§3.4） |
| 二值能力开关里的 ask | 不可 | `capabilityPolicy` 只有 `allow | deny`（`schema.ts:460`） |

`default` 禁止 `allow` 是 L1 最重要的一条表达力缺口，也是层模型里"缺省不是授权"的唯一硬编码点。它把"我什么都没声明"永远钉在 `ask` 或 `deny` 上：`default` 是 `ask` 时，未匹配调用进入审批；`default` 是 `deny` 时，未匹配调用直接拒绝。二者都不产生静默放行。

`capabilityPolicy` 与 `permissions` 是 L1 里**两套不同词汇**，不可互译：前者是"能力域 → allow/deny"的二值映射（`packages/domain/blueprint/src/types.ts:393`），后者是工具调用的三车道。把 `capabilityPolicy` 的 `allow` 当成 `permissions` 的 `allow` 会把 `ask` 这一档抹掉，因为二值映射根本没有第三值可写。

### 3.4 唯一写入口

L1 的写入口是 authoring 校验：`validatePermissionPolicy`（`validate.ts:1070-1107`）在装入蓝图时逐字段检查闭合性、`default` 集合、车道数组、规则配对。运行时没有第二处能改它——L2 的 overlay 是**加法层**，不改写 L1 的载体；L0 只约束 L1 之上还能改多高。

这一点与 L2 形成清晰分工：要改"某成员的权限现状"，走 L2 的治理变更入口；要改"初始授权"，只能重新装入蓝图。把两者混起来（例如在运行时 patch 一份已装入的策略对象）会让 `blueprintContentHash` 与策略内容脱钩。

### 3.5 唯一读入口

L1 的读入口在决策期是**唯一**的：`resolveOperationPermission`（`permission-resolver.ts:231`）。它接受三样输入——规范化后的策略、规范化后的操作、以及已把路径换成 canonical key 的规则集——然后按冻结优先级给出 `PermissionDecision`（`:201`）。`PermissionLane` 的闭合值就是 `allow | ask | deny`（`:143`）。

读入口的唯一性有一处必须说清：resolver 不解析路径、不分类工具名（`permission-resolver.ts:21-33` 明列"NOT a path resolver / NOT a tool-name classifier"）。它只比较 canonical key、只消费上游算好的 `containsOperation` 布尔。因此"L1 的读"严格说是"读编译产物"，不是"读文档"。文档到产物的那一步属于 `24-blueprint-permission-computation.md` 的范围。

### 3.6 与 L2 的边界，与越界后果

L1 是**声明**，L2 是**变更**。二者的层间关系是一条单向叠加：L2 的 overlay 规则在决策时叠在 L1 的编译结果之上，L1 的 `deny` 不会因为 L2 写了 `allow` 而消失（L2 的写入本身要过 L0 的扩张平面，见 §4.6）。反过来，L2 的 `deny` 可以在 L1 的 `allow` 之上再加一层拒绝。

**越界后果**：把 L1 的三车道当成"最终状态"来读，会漏掉 L2 的叠加；把 L2 的 overlay 当成"能覆盖 L1"来读，会以为可以撤销 L1 的 deny。两种误读在代码上的分界很清楚——`resolveOperationPermission` 只吃策略与规则集，overlay 的叠加发生在调用它的上层（`packages/runtime/governance/service.ts:602` 的 `mutatePermission` 与 `judgeCeilingPoint`），resolver 本身对 overlay 一无所知。

## 4 L2 运行时耐久变更

### 4.1 承载者

L2 的载体是 `team_domain` 存储域里的第十张表 `permission_overlays`（`packages/storage/schema/stores.ts:92`）。域名为 `team_domain`（`:42`），schema 版本为 v2（`:61`），十张表的规范顺序由 `TEAM_DOMAIN_STORES` 固定（`:98`）。这张表是**加法加入**的：它不改变 schema 版本号，只是在同一版本内多加一张表（`:51-58` 的注释给出理由）。

行是**全量快照**，不是增量：每一代存一份完整 overlay 状态，当前权威是 generation 最高的那一行，其余行仅供审计，读侧不做重放（`packages/storage/schema/permission-overlay.ts:30-40`）。规则形是 `{operation, resource, effect}`（`permission-overlay.ts:235-242`），effect 的闭合词汇是 `allow | ask | deny`（`:127`）。

### 4.2 能表达什么

结构上，L2 能表达三值全部：overlay 行的 effect 词汇就是三值（`permission-overlay.ts:127`），写入工具的规则 schema 也写 `effect: allow|ask|deny`（`packages/tools/src/tools.ts:1540`）。matcher 有两种形态：文件类的 `{kind: exact|subtree, value}` 与执行类的 `{kind: exec, intent}`（`tools.ts:1540` 的规则描述）。

结构上的三值 ≠ 语义上的三值。这是 L2 最需要分代说明的一处，见 §4.3。

### 4.3 不能表达什么（含一处设计/代码并列）

先给矩阵，再给并列。

| 判词 | 可表达 | 原因锚点 |
| --- | --- | --- |
| `allow` | 结构可，语义受门 | `permission-overlay.ts:127`；写入需过扩张平面（`tools.ts:1531`） |
| `ask` | 结构可 | 同上 |
| `deny` | 可，且写入即生效 | 收紧不需要信封覆盖（`service.ts:591-596`） |
| 改 L0 / L1 本身 | 不可 | overlay 是叠加层（`tools.ts:1531` 末句"Does NOT change the Leader's own permissions"） |
| 跨团队继承 | 不可 | 行按 `(teamSessionId, memberInstanceId)` 定址（`permission-overlay.ts:226-232`、`:138`） |

**并列（不可统一，按 CANON §0.6 两侧写出）**：

- 一侧是 **Alpha.4 起的当前语义裁决：overlay 在语义上是 deny-only**（`docs/design/CANON.md:129`、`docs/design/01-design-history.md:155`）。Alpha.3 的 `PermissionOverlaySnapshot` 原本是权限的**来源**；Alpha.4 之后它只能是**覆写**，且只允许往紧的方向覆写，放宽必须走 L0 的扩张审批。另一侧不是"现行代码"，而是**存储形状与写入工具语法仍接受三值**这一语法事实——语义与存储形状是两件事，两句话都要留。对 `06` C2.1「信封内可任意改变，包括放宽」必须与这两条合读：结果**位置**可以落在信封内任一层，但把某条规则往宽的方向写仍然只能走 L0 的扩张审批，overlay 写入路径本身不放宽（登记见 `dev/engineering/core-spec-control.md` 的 C5）。
- 另一侧是 **现行代码结构：overlay 行的 effect 词汇是三值，写入工具的规则也接受三值**（`permission-overlay.ts:127`、`tools.ts:1540`），而"放宽"这件事由 L0 的扩张平面在**写入路径上**拦截，不是由存储形状禁止。

两侧为何能同时成立：设计口径约束的是**语义**（没有 L0 覆盖就不许写扩张），代码结构承载的是**语法**（这一列能存三值）。把语法当语义会得出"overlay 能放宽"的错误结论；把语义当语法会得出"存了 allow 的行不可能存在"的错误结论，而 `permission-overlay.ts:52-57` 明写存储校验**故意不做**语义判断：一份结构合法但语义禁止的快照要能存下，拒绝必须发生在治理权威层，否则拒绝不可审计。autonomy overlay 的读法受同一条约束：PolicyState 变严时，已记录的 overlay 只能「stored but suppressed」、不得 destructive delete，放宽后重新成为 effective（T3 #10，`docs/design/04-decision-register.md`:121）。**抑制只对自治 overlay 成立，对显式人工覆盖不成立**：Explicit Human Override 与 Autonomy Overlay 必须可区分（两个独立的不变量，冻结 UI 设计 `:2410`、`:2415`），前者**不被 PolicyState suppress**——PolicyState 决定的是自治面能做什么，不是用户显式设定的耐久覆盖是否作废；被抑制的 overlay 必须可见，不得假装已被删除（`:2411`）。

### 4.4 唯一写入口

L2 的写入口是一条三段链，且只有一个入口工具对：

1. 工具层：`team_grant_permission` / `team_revoke_permission`（`tools.ts:38-39` 的工具表行，`:1526` 的 `toolName` 赋值）。这两个名字由 `verb` 生成，不是两份独立实现。撤销也走同一对工具：描述里明写" A removal can itself be an EXPANSION"（`tools.ts:1532`）——撤销让更宽的剩余规则生效时，按扩张处理。
2. 权威层：`mutatePermission`（`packages/runtime/governance/service.ts:602`）是"唯一的权限变更权威"。它的流水线注释在 `service.ts:587-596`：认证、校验、串行化、对每个 Leader 扩张要求信封覆盖、提交一份新全量快照。
3. 持久层：`append` 写入新 generation 行（`packages/storage/repositories/permission-overlays.ts:118` 列出存储面 `store | append | latest | history | at`）。

存储校验故意不判断"谁在调用""是否有信封覆盖""是扩张还是收紧"（`permission-overlay.ts:38-48`），因为唯一权威是治理服务。

### 4.5 唯一读入口

L2 的耐久读入口是 `latest()`（`packages/storage/repositories/permission-overlays.ts:175`），返回最高 generation 的快照或 `undefined`。它不做行折叠、不做重放（`:187` 的注释明写"nothing here folds the rows together"）。

运行时侧把它包成 port：`packages/runtime/permission-governance/overlay-repository.ts:74` 把 `latest` 适配成异步读。治理写入路径自己也读它做 CAS 与"变更前后"比较（`service.ts:800`、`service.ts:1135`）。

### 4.6 与 L3 的边界，与越界后果

L2 写的是"该成员的可做范围"，L3 读它并把 L1 的编译结果、L2 的 overlay、L0 的上界算成一个判词——这是**设计口径**，格运算里 L2 的耐久 deny 优先于 lane 的 ask。现行代码在 `ask` 车道上的实际求值顺序与此不同：`25-single-call-permission.md` §4.4 的结论是"一条 lane 判 ask 的调用，从判定到执行都不会评估 L2 的耐久 deny"，同篇 §6.4 的分支树（`25:374-380`）把每个落点逐条排除，并把该组合记为不可达组合。两侧并列、不作统一：设计上 L2 参与判词，现行实现里 ask 分支不评估 L2。分界点在"谁证明这次变更是合法的"：L2 的写入合法性由 `judgeCeilingPoint`（`service.ts:1405`）在**写入时**证明；L3 的调用合法性由 resolver/admission 在**调用时**证明。两处都要证明，不能互相代劳。

**越界后果**：直接写 `permission_overlays` 表绕过 `mutatePermission`，会让一份扩张不经过任何信封覆盖检查就落地。存储层不会拦（§4.4），所以这条路径在代码里是**静默的**：下一次调用读到的就是新快照，L0 的上界从未参与。这正是 `permission-overlay.ts:38-48` 把"拒绝必须发生在权威层"写成设计理由的原因——不是"存储不该管"，而是"存储管了就没有可审计的拒绝"。

## 5 L3 单次调用判定

### 5.1 承载者

L3 没有持久载体：它是一对纯函数。当前仓库里同时存在**两个代际的判定内核**，这是层模型必须并列写清的事实。

- **内核 A（静态权限判定，Alpha.4 语境）**：`resolveOperationPermission`（`permission-resolver.ts:231`），冻结优先级 `deny → ask → allow → policy.default`（`:118-119`），产出 `PermissionDecision`（`:201`）。
- **内核 B（两轴 I/O 判定，Alpha.5 语境）**：`admit()`（2026-12-08 该路径如此：`packages/runtime/src/plugin/vnext/admission.ts:436`），产出 `Admission`（`:316-319`）；路径侧的音量判定在 `packages/runtime/member-io-policy/src/path-rules.ts:136-141` 的 `matchLocator`，优先级 `deny > ask > allow`，**无覆盖 allow 即 deny**。

两个内核不是同一层的两个版本，而是同一层的两个**判定对象**：A 判"这个工具+资源该走哪个车道"，B 判"这次调用的 I/O 轴是否被允许"。两者都在单次调用边界上工作，都不写状态。

### 5.2 能表达什么

L3 能表达三值判词，以及"判不了"的拒绝码。`Admission` 的闭合形状是 `{kind:'allow'} | {kind:'ask', reason} | {kind:'deny', code, reason}`（`admission.ts:316-319`），`AdmissionDenialCode` 把 lane 拒绝、网络拒绝、以及"根本无法判定"的拒绝码分开（`:314`）。`PermissionLane` 同样是三值（`permission-resolver.ts:143`）。

"判不了"在 L3 是一等公民，不是异常路径：`admit` 在无绑定时返回 `ADMISSION_NO_BINDING`，注释明写"Not 'no policy says no': there is no binding, so there is no governing authority for this call"（`admission.ts:442-445`）。这句话是 L3 与 L0 的分水岭——L0 的 `no-authority` 是"没有授权可谈"，L3 的拒绝码是"这次调用没有治理权威可用"，两者都不是 `deny`。

### 5.3 不能表达什么

| 判词 | 可表达 | 原因锚点 |
| --- | --- | --- |
| `allow` | 可 | `admission.ts:316-319` |
| `ask` | 可（内核 A 与 B 都可） | `permission-resolver.ts:143`、`path-rules.ts:136-141` |
| `deny` | 可 | 同上 |
| `no-authority` / `undetermined` | 不可作为判决值 | 这两个状态属于 ceiling 域（`authority-envelope.ts:345-350`） |
| 扩张/收紧分类 | 不可 | L3 是纯函数，不写状态（`permission-resolver.ts:10-12`） |
| 修改任何上界 | 不可 | 无写入口 |

**"三值与五态不要混"** 是 L3 最容易出错的一格。ceiling 域有五个状态（decided 的三种 effect 加上 `no-authority`、`undetermined`），判决域只有三种 effect 加拒绝码。把 `undetermined` 塞进判决域，等于让"算不出来"变成一个可以执行的判词；代码里 `Admission` 没有这个臂，正是为了让这种误读在类型层就不成立。

### 5.4 唯一写入口

L3 **没有写入口**。两个内核都是纯函数：`resolveOperationPermission` 的模块头明写"PURE and synchronous: no I/O, no `node:` imports, no timers, no randomness"（`permission-resolver.ts:10-12`），`admit` 的注释写"Pure: no I/O, no clock, no binding mutation"（`admission.ts:433-435`）。

这一点在层模型里是承重的：L3 的"无写入口"意味着**任何一次调用都不能改变下一次调用的权限**。要改变，必须回到 L2（变更 overlay）或重新装入蓝图（改 L0/L1）。把"这次允许了"记成"以后都允许"，在结构上没有承载者。

### 5.5 唯一读入口

L3 的读入口就是这两个函数本身——它们是下层产物的**唯一消费点**。`resolveOperationPermission` 消费三样：策略、canonical operation、canonical rules（`permission-resolver.ts:55-80`）。`admit` 消费 binding、工具名、参数（`admission.ts:436-439`）。

读入口的边界由"不做什么"定义得比"做什么"更清楚：resolver 不解析路径、不分类工具（`permission-resolver.ts:21-33`）；`admit` 不做授权推导、不读文档（它连 ceiling 类型的 import 都没有）。因此在 L3 内部重新计算一次 ceiling 是不可能"顺手"发生的——要发生必须显式引入新的 import，而那是层越界。

### 5.6 与 L4 的边界，与越界后果

L3 给判词，L4 执行。边界处的规则只有一条：**L4 只能复读 L3，不能改写 L3**。`open-at-exec.ts:5-13` 把这个复读写成两条独立法则：policy re-read（把 check 时刻的判词在 exec 时刻再确认一次）与 object re-read（把打开的 fd 与 check 时刻的快照比对）。

**越界后果 A：把 L3 的判词当成 L4 的保证**。check 与 use 之间存在时间窗，文件身份可能在窗内变化。`open-at-exec.ts:16-30` 用 `readlink /proc/self/fd`、`fstat` 的 `(dev, ino)` 相等、`nlink === 1` 三条检查把这个窗堵窄；读错成"L3 已经判过了所以 L4 不用再看"，就是放弃这三条检查。这三条检查的适用范围必须分开读：`nlink === 1` 的**拒绝**语义只对 Team 自身的权威指针、审批账本、资产 provenance 与 Evidence 的完整性/原子性保护成立（实例见 `00-authority-and-generations.md:253` 的指针原子写），对 **Member 工作区文件 I/O 已按 ADR D5 退役**，改为路径基准、硬链接别名只披露不判红（`27-execution-plane.md:214`、`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:73-79`）；退役不可外推成"L4 不再做 object re-read"——`readlink /proc/self/fd` 与 `(dev, ino)` 两条在两侧都仍然承重。

**越界后果 B：在 L3 里下推 L4 的能力判断**。L3 无法知道某个 provider 是否支持 `subtree`、是否支持网络轴的 `restricted`。这类"能力不支持"的判定归 L4/provider 层，L3 只表达判词。把 provider 能力写进 L3 的判定式，会让同一份策略在不同 provider 上给出不同判词——那是 L4 的差异，不该泄漏成 L3 的语义。

## 6 L4 执行面

### 6.1 承载者

L4 的载体有两部分。

其一是**成员 I/O 天花板**：`memberIoCeilings`，v4 引入的家族（`packages/domain/blueprint/src/blueprint-v4.ts:87`）。条目形是 `{templateId, io}`（`:89-90`），`io` 块复用工具绑定的同一套三车道形状（`:105-120` 的闭合表），因此它不是第二种 I/O 语言，而是同一套 lane 表加一个模板引用（`blueprint-v4.ts:74-86` 的 REUSE 条款）。

其二是**执行面两轴**：`implementationOrigin` 与 `executionBoundary`（`blueprint-v4.ts:123`）。这两个轴取代了更早的三键写法——`kind | adapterId | runnerId` 现在被按名拒绝（`:128-131` 的 `BLUEPRINT_V4_REMOVED_FIELDS`，`:127` 的注释"the refusal names the removal"）。这是全套文档里**唯一两处真改名之一**（另一处是 `teamHardDeny → teamHardEnvelope`，见 §8.4）。

### 6.2 能表达什么

L4 表达的是**执行与不执行**，以及"执行面上不可判"的类别。`memberIoCeilings` 编译成 `EffectiveIoPolicy` 的路径是 `compileEffectiveIo`（`packages/runtime/member-io-policy/src/compile.ts:176`）；执行面的错误类别闭集是 `denied | hidden | undetermined`（`packages/runtime/controlled-fs/src/cf-errors.ts:33`）。

注意这三个类别的命名：`denied`、`hidden`、`undetermined`。没有 `ask`。这不是遗漏，是执行面的表达力上限：真实系统调用只有"做"与"不做"，没有"先问一下"。`hidden` 是"存在但不告诉你"（`cf-errors.ts` 所在模块的契约要求 hidden 永不静默），`undetermined` 是"身份无法确立"——两者都不是 ask。

### 6.3 不能表达什么

| 判词 | 可表达 | 原因锚点 |
| --- | --- | --- |
| 执行 | 可 | `cf-errors.ts:33` 的补集 |
| 不执行 | 可（`denied`/`hidden`） | 同上 |
| `ask` | **不可** | 错误类别里没有 ask；审批已在 L3 完成 |
| 权限阶梯 | 不可 | L4 不读 authority 位置 |
| 策略变更 | 不可 | 无写入口 |
| "没有声明" | 不可 | 未声明 ceiling 编译为类型化拒绝，不合成 `read: all`（`compile.ts:16-22`） |

"未声明 = 拒绝"是 L4 很重要的一条：`compile.ts:16-20` 的失败律第一条明写"an undeclared Member ceiling compiles to a TYPED REFUSAL, never to a synthesized `read: all` (absence is not permission)"。这与 L1 的 `default` 禁 allow 是同一条原则在两个层的两次落地。

### 6.4 唯一写入口

L4 **没有写入口**。它不写权限状态，只执行。编译产物是派生的：`compileEffectiveIo` 的入参是已编译的成员策略、工具限制、以及调用授权（`compile.ts:176-180`），三者的来源都在上层。

唯一可以称为"写"的动作是执行本身产生的副作用（写文件、起进程），而那不是权限状态。层模型要强调的是：**L4 的副作用不是权限记录**。把一次成功执行记成"这个成员以后可以这样做"，在结构上没有承载者——权限记录只在 L2 的表里。

### 6.5 唯一读入口

L4 的读入口是各 provider 在真实操作点对编译产物的读取。生产装配点在 `packages/runtime/team-services/src/product-assembly.ts:1399`（调 `compileEffectiveIo`），网络轴的消费在 `packages/runtime/team-services/src/web.ts:18`（消费 `effective.network.access`）。执行面的复读入口是 `open-at-exec.ts:5-13`。

读入口的唯一性在这里体现为"**只有一个编译器**"：`compile.ts:170-175` 的注释把等式写成 `EffectiveIo ⊆ MemberCeiling(member) ∩ ToolRestriction(member, tool)`；`approval-takeover.ts:20-23` 明写"its only lane input is the already-compiled one"，并有一条测试在第二个编译器被 import 时变红。层模型上这意味着 L4 不存在"第二套 I/O 判定"。

### 6.6 与 L3 的边界，与越界后果

L3 判"这次调用该不该发生"，L4 判"这次调用的字节/进程该怎么落地"。二者的分界是**判词与执行事实**，不是"先/后"。

**越界后果 A：把 ask 下推到 L4**。执行面没有 ask 这个类别，下推的唯一结果是把 ask 变成"卡住"（挂起）或"拒绝"。前者让一次调用无限期悬挂，后者让 ask 静默降级为 deny——两种都与 L3 的语义不符。

**越界后果 B：在 L4 重新推导 L1/L2 的规则**。若 provider 自己读蓝图重算一遍车道，就会出现两个编译器、两套 canonical key、两种 provider 调用纪律。`compile.ts:1-24` 的失败律与 `approval-takeover.ts:20-23` 的"single compiler"约束正是为禁止这件事而写。

## 7 三值可表达性：跨层汇总

把五层放进一张表，只回答一个问题：**这一层的载体能不能写出 allow / ask / deny 三个判词**。

| 层 | allow | ask | deny | 该层真正缺的那一档 |
| --- | --- | --- | --- | --- |
| L0 | 可（上限） | 可（上限） | 可（上限） | 无"本次判决"这一档 |
| L1 | 可 | 可 | 可 | 无"运行时变更"这一档 |
| L2 | 可（受门） | 可 | 可 | 无"改上界"这一档 |
| L3 | 可 | 可 | 可 | 无"扩张/收紧"这一档 |
| L4 | 执行 | **不可** | 不执行 | 无 ask 这一档 |

三条从表里读出来的结论：

1. **三值表达力不是逐层递减，而是逐层换义**。L0 的三值是"上限"，L1 的三值是"车道"，L2 的三值是"快照规则"，L3 的三值是"判词"。同样是 `ask`，在四层里是四件不同的事。层模型的价值就在于不让这四个 `ask` 互相冒充。
2. **唯一真正缺一档的是 L4**，而它缺的正好是 `ask`。这不是实现缺陷（`cf-errors.ts:33` 的闭集是明写的），而是执行面的物理事实。
3. **"不可表达"与"被禁止"要分开**。L1 的 `default: allow` 是"被禁止"（`validate.ts:1082` 拒绝），不是"不可表达"——语法里有 `default` 这一格，只是它的取值集合被收窄。L4 的 `ask` 是"不可表达"：错误类别里根本没有这一项。

再补一条横向事实：**审批与扩张在层上的分布不对称**。审批能力由 L3 的 ladder（`member < leader < human-user < human-admin`，`packages/runtime/governance/proposal-store.ts:148`）与 L0 的上界共同给出；扩张能力只由 L0 给出。因此"能审批"不等于"能扩张"——一个 leader 可以在 ladder 上够高，却在扩张平面上被 `teamHardEnvelope` 卡在零。

## 8 三个信封概念族并列

### 8.1 五个代码名字，三个概念族

"信封"（envelope）在这个仓库里**不是一族东西**，是三个互不相干的概念族，共五个代码名字。下面的表是本文的术语基线，逐格带锚点。它与 `04` T4 #5 的「三概念信封族」（`teamHardEnvelope` / `permissionMutationEnvelope` / 模板 `capabilities.permissions`，并明言不引入第三 envelope 或 super-envelope，`docs/design/04-decision-register.md:150`）不冲突：本表按**代码命名**分族（同名不同义是这里最常见的写错），T4 #5 按**权限权威的绑定文档**点数；`memberIoCeilings` 是独立的 I/O 天花板族，不是权限 envelope 的第三层的超集。

| 概念族 | 代码名字 | 管什么 | 锚点 |
| --- | --- | --- | --- |
| 操作令牌族 | `teamEnvelope`、`memberEnvelopes` | 一次委派/请求携带的操作范围令牌 | `packages/domain/blueprint/src/schema.ts:241-257` |
| 权限天花板族 | `permissionMutationEnvelope`、`teamHardEnvelope` | 权限可以被改到什么程度的上界 | `schema.ts:260-271` |
| I/O 天花板族 | `memberIoCeilings` | 成员工具输入输出的上界 | `packages/domain/blueprint/src/blueprint-v4.ts:87` |

权限天花板族的两个名字在运行时换成 `AuthorityEnvelope`（`authority-envelope.ts:253`），在 authoring 校验换成 `BlueprintAuthorityEnvelope`（`types.ts:352`）。**同一套语法、两个视图名**：`types.ts:352` 用类型别名而不是重述来实现这一点，注释在 `:340-351` 明写"a structural change to one document's grammar is a change to both"。`schema.ts:330-340` 的六个别名常量同理——它们是同一批冻结数组的第二个名字，不是第二份表。

### 8.2 `schema.ts:260-270` 的原文与它的范围

`schema.ts:260-270` 是这条注释的正文（整条注释 `:259-271`，含定界符），逐字给出两族的隔离关系，其中关键句必须原样引用：

> The two envelopes NEVER read each other; there is no transformation between them

这句话的字面范围是**权限天花板族与操作令牌族**之间：`permissionMutationEnvelope` 这份"每规则权限天花板"与 `teamEnvelope`/`memberEnvelopes` 这份"操作令牌集合"不互读、无变换。注释同时说明前者是 `{operationClass, matcher, maximumEffect}` 形状（`schema.ts:265-266`），后者是喂给 exec-token 双门的集合交集（`:263-264`）。

同一纪律在别处以更强的措辞重申：`packages/runtime/governance/permission-mutation.ts:15-36` 的 D2 裁定写"The permission plane never consults the token-capability envelope, and the capability plane never consults this envelope. One concept, one source of truth, no transformation."。**注意"不互读"不等于"不共存"**：两族字段可以同时出现在一份 v4/v5 文档里（`schema.ts:241-257` 的顶层字段集同时含 `teamEnvelope`、`memberEnvelopes`、`permissionMutationEnvelope`），共存是形状事实，互读是语义禁止。

操作令牌族的形状与用途在 `packages/domain/blueprint/src/types.ts:258-295`：`MutationEnvelope` 是 `{allow, deny}` 两个字符串数组（`:274-279`），token 既可以是变更操作也可以是执行令牌（`:262-273` 的注释），Leader 的有效信封是 `teamEnvelope ∩ leader 模板的 memberEnvelopes 条目`，缺失即 fail-closed（`:266-271`）。交集算法的落点是 `packages/runtime/admission/envelope.ts:100-120`：先取团队 allow，再按模板 allow 求交、减去两级 deny，成员还要再被实例 overlay 收窄。

### 8.3 三族逐项：管什么、谁读、在哪一层生效

**操作令牌族**。管"这个 actor 能发起哪些变更操作/执行令牌"。读者是 `packages/runtime/admission/envelope.ts` 的信封求交逻辑（`:100-120`）与 pre-execute 双门；生效层在**L1 与 L3 之间**：它不是权限判词，而是"L1 声明了 allow 之后，运行时还认不认"的前置令牌条件。`schema.ts:470-476` 把这条关系写得很直白：Leader 模板 allow 车道的 shell 规则"is inert unless the leader's effective mutation envelope carries the matching exec token"，缺 token 时降级到 `user-approval` 的 ask 路径。

**权限天花板族**。管"权限可以被改到多高"。分工是位置化的，不是一对一分配：`permissionMutationEnvelope` 只绑 Leader（约束 Leader 的扩张），`teamHardEnvelope` 绑 Leader 与 Human User 两端（Human Admin 不被绑定）——Leader 同时被**两份**绑住，其扩张上界是两者的交集；`schema.ts:316-329` 明写二者语法相同、只在运行时权威序中的位置不同。读者是 `buildAuthorityEnvelope`（`permission-plane.ts:557`）与两个 ceiling 函数（`authority-ceiling.ts:395`、`:566`）；生效层是 **L0**（`teamHardEnvelope`）与 **L2 的写入路径**（`permissionMutationEnvelope`，见 `service.ts:587-596` 的"对每个 Leader 扩张要求信封覆盖"）。

**I/O 天花板族**。管"成员的输入输出上界"。读者是 `compileEffectiveIo`（`compile.ts:176`）与 L4 的各 provider；生效层是 **L4**，但它的**声明**在 L1 的同一份文档里（v4 顶层字段，`blueprint-v4.ts:92-97`）。这是层模型里唯一"声明与生效不同层"的族：声明是蓝图字段，生效在执行面。

三族为何不能合并成"一个信封概念、多个视图"：它们回答三个不同问题（能发起什么 / 能改到多高 / 能读写到多大），读者的代码路径不重叠，生效层不同，且其中两族已被明文禁止互读。把它们写成"同族改名"会让读者以为 `memberIoCeilings` 是 `teamEnvelope` 的新名字——而前者根本没有 `allow`/`deny` 令牌集合，后者根本没有 I/O 车道。

### 8.4 唯一的改名关系

全套文档里真正成立的改名只有两处：

1. `teamHardDeny` → `teamHardEnvelope`。退役原文在 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:30`（"The historical Alpha.4 name `teamHardDeny` is retired"）与 `alpha4-permission-governance-spec.md:47`（"Historical term `teamHardDeny` is retired"）。退役理由在 `ADR:69`：旧词暗示"第四条 lane"，而实际语义是治理上限。
2. 执行面三键 → 两轴。旧三键 `kind | adapterId | runnerId` 被按名拒绝（`blueprint-v4.ts:128-131`），新两轴是 `implementationOrigin | executionBoundary`（`:123`）。

**除此之外没有任何改名关系**。`permissionMutationEnvelope` 与 `teamHardEnvelope` 是两个文档、一套语法，不是新旧名；`AuthorityEnvelope` 与 `BlueprintAuthorityEnvelope` 是同一族的两个视图名，不是改名；`teamEnvelope`/`memberEnvelopes` 与权限天花板族是不同概念，不是改名；`memberIoCeilings` 是新引入的族（`blueprint-v4.ts:62-87` 的 WHY IT EXISTS），不是任何旧字段的改名。把"新增"读成"改名"会虚增一代的兼容义务，把"同语法两份文档"读成"改名"会让读者以为 `teamHardEnvelope` 是 `permissionMutationEnvelope` 的替代品——而 `validate.ts:694-705` 明写两者同时存在、只差运行时角色。

## 9 两个平面并列，永不合并

### 9.1 两个平面各自问什么

同一个 ceiling 文档在两个平面上被问两个不同问题。代码里这是两个函数，不是一个函数加一个参数。

| 平面 | 问的问题 | 函数 | 无匹配时 |
| --- | --- | --- | --- |
| 扩张平面 | 这个位置能不能**提交**这一档 effect | `effectiveAuthorityCeiling`（`authority-envelope.ts:494-509`） | `no-authority`（`:504-505`） |
| 审批平面 | 这个位置能不能**批准**这一档 effect | `narrowingForApproval`（`:524-538`） | identity（`:533-534`） |

两个函数共用同一次匹配游走（`evaluateMatches`，`:456-485`），差异只在"无匹配"如何解释。`authority-envelope.ts:515` 把审批平面的规则逐字写出：

> a matching envelope rule can only LOWER what a given reviewer may approve, never raise it; ABSENCE OF A MATCHING RULE IMPOSES NO NARROWING

同一段注释的下一句说明为什么这条语义是必须的：它是让文档化的 `teamHardEnvelope: { rules: [] }` 得以存活的那一半——它什么也不移除，Leader 的可批准集合仍是 ladder 给的那些。

### 9.2 `{rules: []}` 的两句话

以 `{rules: []}` 为输入，两个平面同时给出结论，两句话都要留：

第一句（扩张平面）：`{rules: []}` 意味着**零扩张**——这个 actor 一个 effect 也扩张不了，因为没有任何规则授予扩张权威（`authority-envelope.ts:504-505`，注释在 `:487-493`："`rules: []` therefore means 'this actor may expand nothing'"）。

第二句（审批平面）：`{rules: []}` 意味着**零收窄**——它对该 reviewer 的可批准范围什么也没拿走，因为审批权威的来源是 ladder 加匹配规则的 lane，信封只是限制（`authority-envelope.ts:533-534`，注释在 `:514-516`）。

两句必须都在，因为它们描述的是**同一个输入在两个不同问题上的两个答案**，不是一个答案的两种说法。

### 9.3 为什么合并成一句会杀掉一个平面

若把两个平面合并成一句（例如"没有匹配规则就不授权"），会发生两件互相独立的事故，`ADR:1034`（X7-R5）把两件都点名了：

- 若统一按**扩张平面**读（无规则 = 无授权），审批平面被杀死：任何带 `teamHardEnvelope: {rules: []}` 的团队会"holding **zero legal approvals**"，每个 Leader 审批都死锁。ADR 原文用的就是这个例子。
- 若统一按**审批平面**读（无匹配 = 不收窄），扩张平面被杀死：一个 Leader 可以扩张任何文档从未授予的东西，因为"没有规则"被读成"没有限制"。

`ADR:1034` 的结论句是"Computing one and reusing it for both ... — with PR1 already merged and green, so **no existing test could ever go red**"。这句话解释了为什么这条规则必须在层模型里写死：两侧语义都"看起来合理"，且合并后的错误不会让任何既有测试变红。

代码层面的护栏有三处：两个函数分开导出（`authority-envelope.ts:494`、`:524`）；`authority-ceiling.ts:395` 的 `expansionCeiling` 对**缺席文档**贡献 `no-authority` 而不是跳过（`:409-418` 的注释给出两侧后果）；`service.ts:1405-1420` 的 `judgeCeilingPoint` 把两个 ceiling **各算一次**并显式注明"never fused, never min()'d"，然后在 `:1459` 用同一个循环分别检查。

### 9.4 两个平面的第三个差异点：缺席文档 ≠ 空规则集

审批平面把"文档缺席"跳过（`bindingDocs` 里 `resolved !== undefined` 才收集，`authority-ceiling.ts:363-379`），所以 v1/v2 团队（无硬界字段）的审批上界是 identity。扩张平面把"文档缺席"读成 `no-authority`（`authority-ceiling.ts:395-418` 的 `absent` 分支）。

因此同一个 v1/v2 团队在审批平面上"Leader 可以在 ladder 内批准"，在扩张平面上"Leader 什么也扩张不了"。`authority-ceiling.ts:552-565` 的 `grantCeiling` 注释把这个组合写成一个警告：只读审批 ceiling 就得出"Leader 可以扩张"，是"从另一个方向重新引入融合查询漏洞"的那条路。

## 10 `policyStates` 的三份存在

`policyStates` 在三个地方各有一份存在，三份的职责、生命周期、载体都不同。把它们读成"同一份数据的三个副本"会漏掉最重要的一件事：**只有一份是权威，另两份是派生或记录**。

### 10.1 第一份：蓝图里的定义

蓝图顶层的 `policyStates` 是一个数组（`schema.ts:253` 的顶层字段集里有它），元素形是 `{id, description?, fields}`（`schema.ts:431` 的闭合字段集），类型是 `PolicyStateDefinition`（`packages/domain/blueprint/src/types.ts:363-370`）。

它的 `fields` 不是自由文本：必须引用本蓝图里真实存在的顶层字段，引用集合由 `BLUEPRINT_POLICY_REFERENCEABLE_FIELDS` 固定（`schema.ts:445-457`），身份三字段（`schemaVersion`/`blueprintId`/`revision`）不可被引用。校验在 `validate.ts:1590` 起：逐个检查 id 形、字段集闭合、引用可解析。

这一份是**声明**：它定义"有哪些状态可选"，不定义"当前是哪个状态"。状态的数量与名字属于蓝图，当前值不属于。

### 10.2 第二份：运行时视图

运行时的当前状态是 `PolicyStateView`（`packages/domain/policy/src/types.ts:211`），形是 `{stateId, cells?}`（`:220-223`）。`cells` 的每一格是 `PolicyStateCellView`（`:227-249`），带两个可选事实：`locked`（是否锁住该格，禁止自治 overlay 生效）与 `value`（该状态给这一格钉的值）。

`PolicyStateView` 的注释（`:204-210`）明确它的归属：PolicyState 属于 TeamSession，"one state for the whole session; per-member differences are expressed by the template envelope and the instance-scoped overlays"。它作为解析器的输入字段出现在 `EffectivePolicyInput.policyState`（`:384`）。

这一份是**视图**：它可以从耐久记录重建，也可以说是"当前状态的形状"。它是纯解析输入的一部分（`packages/domain/policy/src/types.ts:363-373` 明写 resolver 无 I/O、无环境状态），所以它本身不承载历史。

### 10.3 第三份：耐久转换记录与开关点

第三份是 `ledger` 里的 `policy-state-transitioned` 事实行。写入口是 `writePolicyStateTransitionRow`（`packages/runtime/src/plugin/durable-mutation-store.ts:283`），读入口是 `listDurablePolicyStateTransitions`（`:328`）。写入是 commit-before-ack：先写耐久行，再把转换追加进内存 cache（`durable-mutation-store.ts:25-36` 的写路径说明）。

写入序列由 `ledger.allocateSequence()` 分配（`:292`），因此"提交顺序"就是"序列顺序"；读侧按 sequence 排序，最后一条即当前状态（`:328-342`）。行内容只带 `entryId`、`origin`、`state`、`requestedAtStep`、`effectiveFromStep`（`:298-304`），不带完整视图——视图是读出来之后重建的。

开关点（状态切换本身）在 `packages/runtime/governance/service.ts:499` 的 `switchPolicyState`。它先做两件事再进链：拒绝普通成员发起转换（`:504-509`，invariant 40：只有显式 human / 授权 leader 的转换存在），拒绝带成员的转换请求（`:511-517`，转换 actor 是 TeamSession 级）。然后在串行链里按绑定蓝图的闭合状态集校验目标。

这一份是**记录**：它是唯一可重放的变更历史，也是"当前状态"的唯一耐久来源。运行时视图由它重建，`model-state-view.ts:89-93` 的 `transitions` 入参就是"COMMIT order，最后一条即提交状态"，`:196-208` 把它交给 resolver。

### 10.4 为什么是三份而不是一份

三份对应三个不可合并的职责：

- **声明**必须随蓝图快照冻结。它被 hash 覆盖，不能因运行时转换而变；否则同一份 blueprintId 在不同时刻会解释出不同状态集。
- **视图**必须是纯函数的输入。resolver 无 I/O（`packages/domain/policy/src/types.ts:367-368`），因此它不能自己读 ledger；视图是"把耐久记录读成解析输入"的那一步产物。
- **记录**必须只追加、可审计、可重放。它是三份里唯一有写入口的一份，也是唯一能回答"谁在什么时候把状态从 A 切到 B"的一份。

若把三者合成一份，必然要放弃其中一条：合成到声明里则记录不可追加；合成到视图里则历史不可重放；合成到记录里则 resolver 需要 I/O。三条都不是可接受的取舍，所以三份是结构性的，不是冗余。

## 11 `requiredAuthority` 的语义，与「层」的精确含义

### 11.1 `requiredAuthority` 是什么

`requiredAuthority` 是**审批提案**上的一句话：这次变更需要哪个权威位置来签。它不是"这次调用的判词"，也不是"这次调用需要谁在场"。

它的计算入口是 `evaluateAuthorityCeiling`（`packages/runtime/governance/runtime-authority.ts:206-293`）。算法结构（不是算式，算式归 25）：从受益人位置的上一位开始，沿闭合阶梯逐级向上，对每一级算该级的**审批平面** ceiling（`:259` 调 `grantCeiling`）；第一个 ceiling 能达到期望 effect 的位置就是 `requiredAuthority`（`:270`）；跳过的高位记在 `roseBecauseInsufficient` 里作为证据（`:99-103`）。

返回形里 `requiredAuthority` 是**可选**字段（`:105-112`），注释说明它在 `undetermined` 臂上**缺席而非写成 undefined 三种拼法**：读它的调用方会得到编译错误，而不是拿到一个从不可评估文档里铸出来的路由指令。这条设计直接对应 ADR 的 A1-7（`ADR:783`）。

### 11.2 它约束哪一层的操作

`requiredAuthority` 约束的是**L2 的写入操作**，不是 L1 的声明，也不是 L3 的调用。

证据链：`requiredAuthority` 的消费点是提案与审批（`packages/runtime/governance/service.ts:602` 的 `mutatePermission` 流水线，以及 `packages/runtime/tool-admission/approval-case.ts:214-216` 的 `EffectSetApprovalPlan` 形状）。它决定"这次权限变更要不要走审批、走到哪一级"，因此它坐在 **L2 写入口之前**。它不约束 L3：一次普通工具调用没有 `requiredAuthority` 字段，它的判词由 resolver/admission 给出。

这一点在 `service.ts:591-596` 的流水线注释里被写成分步：第 4 步"对每个 Leader 扩张要求信封覆盖"才是 ceiling 的用武之地；`requiredAuthority` 是"当这次扩张超出发起者自己能批准的档位时，交给谁"的答案，不是"这次扩张是否合法"的答案。

### 11.3 它与 L0 的关系

`requiredAuthority` 与 L0 的关系是**间接但决定性**的：L0 决定哪些位置被绑住，从而决定某个位置能不能"够到"某个 effect，从而决定 `requiredAuthority` 会不会被抬高。

具体链：`evaluateAuthorityCeiling` 对每一级调 `grantCeiling(rung, documents, ...)`（`:259`），而 `grantCeiling` 用 `bindingDocs` 取该位置被绑的文档（`authority-ceiling.ts:566-574`），`bindingDocs` 又用 `boundDocumentNames` 查 `BOUND_AUTHORITY_DOCUMENTS` 表（`:291-309`）。这张表是 L0 在层模型里的落点：

- `leader` 被 `teamHardEnvelope` 与 `permissionMutationEnvelope` **两份**绑住；
- `human-user` **只**被 `teamHardEnvelope` 绑住；
- `human-admin` 不被任何文档绑住（`:307` 的注释"top of ladder; no envelope binds it"，空行本身在 `:308`）；
- `member` 不是被 L0 绑住的梯级位置，读它直接抛错（`:319-343`）。这条的射程只到「文档绑定表里没有 member 这一档」，不等于「任何 member 实例在任何 case 上都无裁决权」：裁决权按 case/leg 归属，禁止的是执行者自裁（`docs/design/04-decision-register.md:131` 记录「member 永不是 resolver」这一绝对表述已退役）。

因此：一份很紧的 `teamHardEnvelope` 会同时压低 Leader 与 Human User 的审批上界，把 `requiredAuthority` 推到更高位；而 Human Admin 因为不被绑，永远是最后能接住的档位。`spec:1102` 把这件事写成一条判据：两份文档**总被评估**，但**绑定是位置相关的**——把"两份文档绑每个 reviewer"读成定义，会错误地给 Human Admin 加帽。

**反向关系也要写清**：L0 不读 `requiredAuthority`。`teamHardEnvelope` 的语法里没有"需要谁来签"这个字段；它只有 `{rules}`。`requiredAuthority` 是 L0 在审批平面上的**后果**，不是它的输入。

### 11.4 「权限层级」里的「层」到底指什么

回到 §1 的定义并把它钉死：**层 = 承载者 + 该承载者对下层施加的上界**。四个精确含义：

1. **层是载体，不是阶段**。五层不是五个执行阶段，而是五份能用 `path:line` 指认的载体：`teamHardEnvelope` 字段、`capabilities.permissions` 块、`permission_overlays` 表、两个判定函数、`memberIoCeilings` 与执行面两轴。
2. **层序是上界包含关系，不是时间顺序**。L0 在 Team 自有平面里是最外层，因为它的上界最粗、最不可绕过；L4 在最内层，因为它接触真实系统调用。但 L0 不是全局最外：Team 蓝图之外还有一层宿主侧的**外部硬策略**，任何 Team actor（含 human override）都不能越过它（Architecture `:1441`、不变量 34 `:2889`），本卷 L0–L4 不覆盖该层，也不得把它读成可由 `teamHardEnvelope` 放宽（四层划分见 `05-product-definition.md:204`）。一次调用不会"依次经过"五层；同一份绑定里同时带着 L0 与 L1 的编译结果。
3. **越界是表达越界或入口越界，不是"顺序错了"**。因为层不是时序，"在错误的时刻调用了某层"这种说法在本文里不成立；成立的只有"某层表达了不属于它的判词"与"绕过了某层的唯一写入口"。
4. **层名是 23/24/25 三篇共用的最小词汇**。`24` 写 L0/L1 到有效天花板的加载期计算，`25` 写 L3 的判定式与 L2 的叠加，两篇与本文共用 L0–L4 命名，不另立层名（`CANON.md:121` 点名的正是这三篇）。`27` 不在这套命名里：它按 Service 侧 / OS 侧两条真实执行路径叙述，全文零处出现 L0–L4，L4 的执行面在那里以路径名出现，不以层号出现。

最后一条推论，也是层模型最实用的一条：**任何一句权限断言都要能回答"哪一层的哪个载体"**。答不出载体的断言（"系统会阻止它"）在本文的框架里没有位置；答得出载体的断言（"L4 的 `CF_ERROR_CLASSES` 里没有 ask，所以执行面不能表达审批"）才是可核对的。

## 12 审批维度：命令形状与脚本内容

现行审批的匹配基础是**命令形状**，不是被调用脚本的正文，因此两种调用在准入处不可区分：`run_sim` 一类工具可以让成员跑任意脚本，而白名单按形状放行时，形状相同、内容不同的调用得到同一个判词（观测事实与提案出处：`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:35`）。

这条不是遗漏而是**尚未裁决的设计问题**：审批维度应当只看命令形状，还是把脚本内容一并纳入，本卷、`27` 与任何已合并的计划都没有给出裁决句（登记在 `docs/design/04-decision-register.md:433`，§3 第 4 项）。裁决前本卷只写两件可核对的事实：一是形状匹配是现行机制；二是"内容不可见"这一后果没有被任何披露句覆盖，所以它既不能被读成已允许，也不能被读成已禁止。

【实现空白】把脚本内容变成可审批的对象需要先有一个能表达"脚本文本"的资源形状，而 `L1` 的 `permissions` 语法只有资源匹配与 effect，没有正文谓词（本卷第 3 节）；这一层形状目前不存在，故本条不是"接线即可"的缺口。

## 13 审批不扩张硬上界

「审批」这一层能做的只有一件被明写的事：把某个 reviewer 的可批准集合**收窄**，而不是把任何上界抬高。`narrowingForApproval`（`packages/domain/authority-envelope/src/authority-envelope.ts:524-538`）的三种结果里没有「授予」这一档——`no-match` 返回 identity（`:533-534`），`matched` 返回 `decided(outcome.effect, ...)`，而那个 effect 只能是规则写下的收窄量；§9.1 的对照表把这条写成「审批平面只 LOWER，不 RAISE」。所以一次批准落地之后，实际生效的仍是 §6.5 那条包含式 `EffectiveIo ⊆ MemberCeiling(member) ∩ ToolRestriction(member, tool)`（`packages/runtime/member-io-policy/src/compile.ts:170-171`）：**审批不改写硬上界，硬上界也不因审批而重算**。这就是 T5 #2 的正文承载（台账 = `docs/design/04-decision-register.md:167`；出处 = `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:17-18`@2026-11-02，owner）——原文两句：审批只决定「是否允许执行」，不改写硬上界；批准后仍可能被 I/O 上界拒绝，且必须给出正确诊断。本卷的词汇里「正确诊断」有精确含义：拒绝必须是某个承载者的某个载体的判词（§11.4 的最后一条推论），不是一句「系统不让」。

由此得到第二句，即 T5 #4 的正文承载（台账 = `docs/design/04-decision-register.md:169`；出处 = `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:38`、`:61` 与 `ARCHITECTURE.md:33`@2026-11-03）：**调用准入与 I/O 硬上界是两个平面**。Alpha.4 原有的工具 `allow/ask/deny`、ApprovalCase、权限范围变更与单次审批继续作调用准入的来源；批准一次工具调用不等于扩张 Member/Tool I/O 硬上界；合法的硬上界变更只能走明确授权的策略变更并生成新代际（在层模型里是 **L1 的蓝图重新声明**并生成新 revision，见 §6.1；L2 的 overlay 是 deny-only 叠加层、也改不动 L0/L1 本身，见 §4.3，因此不是提升 I/O 上界的路径），不存在第三条「批着批着就长大了」的路径。两个平面在层模型上不重合：准入问「这次调用该不该发生」（L3），硬上界问「这次调用的字节与进程怎么落地」（L4，§6.6），所以「批准即授权」在这个模型里没有落点。被取代的读法：把审批通过与权限扩张读成同一件事——`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md` 的 `A1-4` 已点名否决（具体操作审批平面 = 只收窄；耐久变更/扩张平面 = 无匹配规则即无扩张权）。

## 证据边界

以下是本文**没能**亲自核实、或核实后与常见引用路径不符的部分，逐条给出原因与复查位置。

1. **`packages/storage/src/schema/stores.ts` 这条路径不存在**。本仓 storage 包没有 `src/schema/` 层，真实文件是 `packages/storage/schema/stores.ts`（`src/` 下只有 `index.ts`）。本文所有 storage 锚点都改用真实路径；CANON §2 表里的同名锚点若按 `src/` 拼写会解析不到。复查方式：`ls packages/storage/src`。
2. **`packages/runtime/src/policy/types.ts` 不存在**。`PolicyStateView` 实际定义在 `packages/domain/policy/src/types.ts:211`，`EffectivePolicyInput.policyState` 在同文件 `:384`。本文按真实路径引用；若后续有人按 `runtime/src/policy/` 检索会得到空结果。
3. **`packages/runtime/src/plugin/vnext/path-rules.ts`（2026-12-08 该路径如此）不存在**。层序里"无匹配 = deny"的真实落点是 `packages/runtime/member-io-policy/src/path-rules.ts:136-141`。本文 L3 部分按真实文件引用，并保留了那条 lane 序的原文锚点。
4. **`packages/permission/**` 不存在**。这是审计事实，不是笔误：权限代码散在 `packages/domain/blueprint`、`packages/domain/policy`、`packages/domain/authority-envelope`、`packages/runtime/governance`、`packages/runtime/tool-admission`、`packages/runtime/operation-permission`、`packages/runtime/member-io-policy`、`packages/runtime/controlled-fs`、`packages/storage/schema`、`packages/storage/repositories`、`packages/runtime/admission`、`packages/domain/blueprint/src/blueprint-v4.ts`、`packages/tools/src/tools.ts` 等十三处左右；本文没有逐一穷举这十三处的边界。
5. **alpha.4 spec §3.2 的原文未直接读到**。本文关于"v3 必须声明硬界、不得有隐式默认"的句子引的是实现侧锚点（`schema.ts:405-408`、`validate.ts:1574-1577`），它们转引了 spec §3.2；spec 原文本身在本文的阅读范围之外。复查位置：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md` 的 §3.2。
6. **执行面的 OS 级证据未核实**。L4 关于"执行与不执行二值、无 ask"的结论基于错误类别闭集（`cf-errors.ts:33`）与编译器的失败律（`compile.ts:1-24`），没有逐条读 sandbox provider 的真实系统调用实现，也没有核对 CI 证据。复查位置：`packages/runtime/sandbox-provider/`、`packages/runtime/controlled-fs/src/` 与 `27-execution-plane.md`。
7. **`memberIoCeilings` 的 v5 完整投影未读**。本文只用了 v4 的家族定义与条目形状（`blueprint-v4.ts:87-97`、`:184-191`）以及编译入口（`compile.ts:176`），没有核对该族在 v5 文档里的投影/重盖章细节。复查位置：`packages/domain/vnext-field-mapping`（2026-12-08 该路径如此）与 `packages/domain/blueprint/src/blueprint-v5.ts`。
8. **`{ rules: [] }` 的 blocking RED 落点未核实**。ADR:1034 说明"合并后无既有测试会变红"，但本文没有逐条核对当前测试套件里是否已有一条专门测 `{rules: []}` 双平面语义的用例。复查位置：`packages/runtime/test/` 下以 `a4p2` 开头的双信封测试文件。
9. **`policyStates` 的"三份存在"之间没有一致性检查代码被本文引用**。本文断言三份职责不同，但没有核实"视图与记录不一致时哪一方赢"在代码里是否有显式判定；`model-state-view.ts:89-93` 只规定入参顺序为 commit order，没有规定冲突时的裁决。这一点属于【设计空白】：三份的同步关系没有写在代码注释里。
10. **【实现空白】exec-time policy re-read 的默认是 no-op**。`open-at-exec.ts:5-13` 明写 `AdmissionRecheck` 在集成方接线之前使用诚实的 `noRecheck` 默认值，README 把它记为 pre-freeze 偏离。也就是说 L4 的"复读 L3"这条法则在当前代码里只实现了 object re-read 的一半，policy re-read 是设计有、代码未接线。复查位置：`packages/runtime/controlled-fs/README.md` §2 第 1 条。


## 附录：历史裁决补录（2026-12-10）

本篇正文给了层与上界，但没有回答三个仍在上游 ADR 里有效的授权寿命问题。三条都按「当前裁决 / 出处 / 被取代版本」补入。

- **实例级 grant 绑的是 MemberInstance 的身份，跨归档—恢复存续**。**当前裁决**：instance-scoped grant 绑定 `MemberInstance` 的身份；`RUNNING → ARCHIVED → RESTORE` 恢复的是**同一个 grant**，因为仍是同一个 `MemberInstance`；`DISPOSED` **永久终止**该 grant 的生效权威（append-only 历史可留作溯源/审计，但不是权威）。**出处/依据**：`docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:419-433`（不变量 12 见 `:592`）。**被取代版本**：无——本篇正文与 `26` 都未按生命周期谈过 grant 存续，这是补录。

- **成员撤销的键是代次，不是 member 宽墓碑**。**当前裁决**：`revoke` 必须收到可信的成员身份，含 `teamId`、`memberInstanceId` 与 `instanceGeneration`，因此即使该 member 没有 live domain 也能记录撤销键；**`memberInstanceId` 宽的永久墓碑被否决**——它会挡住一个合法重建的代次取得授权，与「重建应当能取得」的生命周期臂直接冲突。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:169-176`（同轮 `:179` 判 fixed，表 `:67` 标 FIXED）。**被取代版本**：同一登记册 §0.1 保留的早期裁决「defer the decision and keep the defect latent / 该缺陷 stays a governance hole / release stays BLOCKED」（`PRODUCT-DEBT-REGISTER.md:37-58`）——那是被 `:169-176` 显式取代并标注保留的旧口径，按最近一次决策为准取后者。

- **耐久的权限变更必须在生效边界对模型可见**。**当前裁决**：一条影响活着的下层 Agent 的耐久权限变更，必须在**新权限生效的那个模型步之前**对模型可见；通道是「耐久变更 + runtime-context 当前快照 + `agent.inject` 变更通知」，其中**权威是耐久策略，不是注入文本**，而 runtime-context 快照是重启/崩溃正确性所必需的（没有它，重启后的模型会按旧权限说话）。**出处/依据**：`docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:384-402`（不变量 11 见 `:591`）；同义并要求见 `docs/plans/paused/permission-system-design-0.1.1-alpha.1.md:607-639`、`:827`。**被取代版本**：无——L2 覆写今天仍在（本篇 §9、`25` §4），但这条「何时被模型看见」的要求此前在设计集零落点。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 Leader 对自身权限变更的两路分流
当前裁决：Leader 对自己权限状态的变更分两路——自我收紧与身份类变更可直接提交，不经更高权威，其 requiredAuthority 不得高于 leader；自我扩张必须交由严格更高权威复核，其 requiredAuthority 必须严格高于 leader。

判据是变更相对 Leader 当前上界的方向，不是变更的幅度或发起者的地位：同档批准不是自我扩张的合法路径，requiredAuthority 等于 leader 即等于把扩张留在原档；反过来，给自我收紧或身份类变更抬高到高于 leader 的档位，是把可直接提交的变更错误地送进审批。

出处：docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:502，docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:504-505
被取代：无
覆盖：0#165, 0#166

### G.2 Human Admin 档位无生产解析者，不可达即 authority-unavailable
当前裁决：Alpha.4 没有生产可用的 Human Admin 解析者——现存受信 human/operator 访问一律归一化为 human-user，Remote 载荷的任何字段都不能铸出 human-admin，因此 human-admin 只作信封之外的终局接住位，不是可路由的审批目的地；当一次变更所需的权威落到 human-admin 时，结局是 authority-unavailable，不得降级为更低档位的批准，也不得因无人可签而放行。

受信的 Human Admin 身份只经专用 server principal context seam 注入，且该 seam 是否接线都不改变判据：没有解析者时该档位不可达，缺失必须表现为「权威不可用」，不得被读成「无上界所以自动通过」。

出处：docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:155，docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:511
被取代：无
覆盖：2#45

### G.3 human-admin 的硬突破必须携带独立 provenance
当前裁决：human-admin 不被任何信封绑定，它对团队硬界的显式突破必须携带独立的 provenance（bypass 类型），不得伪装成普通 allow；外部硬策略对任何 Team actor（含 human override）仍是最终天花板，硬突破不能越过它。

两条判据分开成立：缺独立 bypass provenance 的放行即使来自 human-admin 也只是普通 allow，不构成对团队硬界的突破；带 bypass provenance 的突破只对团队硬界有效，对 externalHard 无效——外部硬策略不因突破者的档位高而被放宽。

出处：docs/plans/finished/0.1.1-alpha-roadmap-memo.md:647-651
被取代：无
覆盖：29#182

### G.4 五类消费方共用同一个标准 EffectivePolicyReader
当前裁决：model、MCP、inspect、admission 与 effective-config 五类消费方必须共用同一个标准 EffectivePolicyReader，不得各自组装策略；该 reader 统一读取绑定蓝图快照、当前耐久 PolicyState、当前覆盖胜出者与外部硬策略事实，输出 EffectivePolicy 与随附的 provenance。

inspect 与 projection 是派生读面，不得成为运行期权威；缺 provenance 的读面不能替代该 reader 充当第二套策略来源，第二套拼装（哪怕结论暂时一致）按越界读入口处理。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:153-164
被取代：无
覆盖：71#55

### G.5 Recovery 授权面是剩余原授权的子集且不得升级
当前裁决：RecoveryAuthorizedSurface ⊆ NormalAuthorizedSurface − unavailableCapabilities，且不得升级：恢复面只用剩余的原授权能力做取证与修复，禁止任何新增授权或审批豁免。

进入 Recovery 不得把 deny 变 ask、把 ask 变 allow、扩 filesystem scope、绕过 mutation envelope、绕过外部硬策略，也不得取得原来没有的 bash/write/MCP；剩余集合之外的能力在恢复期就是不可用，不是待批，也不是可由恢复语境补出的例外。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:504-507，docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:518
被取代：无
覆盖：73#121, 73#124

### G.6 runtime-context 快照只给简洁当前视图，过大时保守汇总
当前裁决：runtime-context 快照只给当前有效权限的简洁视图，不必列出全部历史规则；当 exact grant 清单过大时按保守汇总呈现，模型以 guard 为权威。

快照不得把模型对自身权限的假设引向比运行期 guard 实际提供的更宽：汇总只向保守一侧偏，被省略的条目由 guard 兜底拒绝，不用快照内容替代 guard 判定；耐久策略是权威，快照与注入文本都不是。

出处：docs/plans/paused/permission-system-design-0.1.1-alpha.1.md:708，docs/plans/paused/permission-system-design-0.1.1-alpha.1.md:722
被取代：无
覆盖：216#221, 216#225
