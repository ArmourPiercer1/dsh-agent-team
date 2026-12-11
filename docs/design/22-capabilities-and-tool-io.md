# 22 能力声明与工具 IO

> 本篇承载 `04-decision-register.md` 的 20 条当前裁决：T1 #15、T2 #8 / #15、T3 #13–#15 / #23、T4 #6 / #9、T5 #1 / #7–#8 / #11–#13 / #16 / #18–#19、T6 #10 / #18，按能力与 IO 族重排；逐主题台账是 04 的对应 T 行。
> 锚点基线：2026-12-09 当前树（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径）。本文的代码与 `docs/` 历史文档锚点都在当前树上亲自回读的行号，`docs/design/` 内的互引按本卷当前树复核（该集入库于其后的 `aaff8cc49`）；跨代引用一律写全相对路径，不加 `./`。
>
> 责任边界：本文只写三件事——模板 `capabilities` 五个部分各自的形状与去向、十六个团队工具的对外语义、以及工具 IO 上界与 spill 的设计要求。**单次调用的权限判定式**不在本篇（引 25）；权限分层与三个信封概念族的逐层展开在 23；加载期有效天花板的计算在 24；实现审计与未接线清单在 41。

## 0 结论先行

`capabilities` 不是一份"权限配置"，而是**五个彼此不同构的字段被放进同一个闭合块**：其中三个（`teamTools` / `skills` / `mcp`）是同一套 allow/deny 值、经六层优先级解析成策略单元后进入物化面；`builtinToolDeny` 是一条普通字符串表，**结构上不在优先级链里**，在解析之后作为一次 `tools.restrict({deny})` 施加；`permissions` 是唯一可选的部分，且**不经能力值映射**——模板的这个块不交给 `selectiveToTemplatePolicyValues`，而是被生产读取面直接读成参数级权限策略（`packages/domain/blueprint/src/schema.ts:361-367`、`packages/domain/policy/src/static-capability-source.ts:118-127`、`packages/runtime/src/plugin/permission-plane.ts:1202`）。

十六个团队工具在实现上是**十四份字面 spec + 两份由同一个工厂生成的 spec**，后者只差一个动词参数（`tools.ts:1519-1680`、`:1901-1918`）；第十四份字面 spec 是 2026-12-11 加入的 `team_shell_task`（`tools.ts:1729-1898`）。工具层自己不持有团队状态：每个工具都把调用交给 Runtime 的 facade / 控制服务 / 消息协调器 / 活动账本（`tools.ts:1-50`）。

## 1 `capabilities` 的位置：逐模板，不是逐团队

### 1.1 它挂在模板上

`capabilities` 是模板闭合字段表的最后一项，与 `templateId` / `displayName` / `description` / `persona` / `modelPreference` / `contextPolicy` 并列（`packages/domain/blueprint/src/schema.ts:350-359`）。`LeaderTemplate` 与 `MemberTemplate` **共用同一份模板 schema**，Leader 只由位置区分，不由字段区分（`packages/domain/blueprint/src/schema.ts:343-349` 的注释）。

因此"某成员能用哪些团队工具"这个问题的答案，位置在**模板**上，不在团队级。团队级另有一个 `capabilityPolicy` 字段（逐能力名给 `allow|deny`），它与模板的 `capabilities` 是两个不同的东西：前者只产出 `deny` 值，后者才是逐项声明（见 §5.3）。

### 1.2 五个字段的闭合与必填性

```ts
export const BLUEPRINT_CAPABILITIES_FIELDS: readonly string[] = [
  'teamTools', 'builtinToolDeny', 'skills', 'mcp', 'permissions',
]
```

（`packages/domain/blueprint/src/schema.ts:361-367`）

闭合检查在 `assertNoUnknownFields(record, BLUEPRINT_CAPABILITIES_FIELDS, ...)` 一处完成，五个字段之外的键一律被拒（`packages/domain/blueprint/src/validate.ts:969`）。

`capabilities` 本身又是模板的闭合字段之一：模板字段表把 `capabilities` 与 `templateId` / `persona` / `contextPolicy` 等并列（`packages/domain/blueprint/src/schema.ts:350-358`，`capabilities` 在第 357 行）。因此它是**逐模板**的声明，蓝图层没有同名的团队级键——团队级只有一个 `capabilityPolicy`（§5.3），两者的关系是"团队层收窄、模板层声明"。

必填性分两档：

| 字段 | 类型 | selective 模式下 | legacy 模式 |
| --- | --- | --- | --- |
| `teamTools` | `AllowEntry \| DenyEntry` | 必填（`packages/domain/blueprint/src/validate.ts:971`） | 整块缺席，五字段都不存在 |
| `builtinToolDeny` | `readonly string[]` | 必填（`packages/domain/blueprint/src/validate.ts:977-980`） | 同上 |
| `skills` | `AllowEntry \| DenyEntry` | 必填（`packages/domain/blueprint/src/validate.ts:972`） | 同上 |
| `mcp` | `AllowEntry \| DenyEntry` | 必填（`packages/domain/blueprint/src/validate.ts:973`） | 同上 |
| `permissions` | `TemplatePermissionPolicy` | **可选**（`packages/domain/blueprint/src/validate.ts:1039-1045`） | 同上 |

类型定义在同处声明了这一点：`permissions` 带 `?`，其余四个不带（`packages/domain/blueprint/src/types.ts:149-160`）。类型注释把五者的分工写成一句话——三个 allow/deny 域、一条内置工具禁表、一个可选的静态权限策略（`packages/domain/blueprint/src/types.ts:137-148`）。

### 1.3 两种形态与它们的后果

`capabilities` 缺席 = **legacy 模式**，`staticCapabilitiesOf` 返回 `{ mode: 'legacy' }`，物化面走 0.1.0-rc.1 的行为（`packages/domain/policy/src/static-capability-source.ts:71-73`）。`capabilities` 存在 = **selective 模式**，返回一个逐字段结构（同文件 `:74-80`）。

两种形态在物化面上是"全量"与"按声明"的差别，不是一个开关的两档松紧：legacy 模式下团队工具目录**全量注册**，selective 模式下只注册 `teamTools` 允许的那些（`packages/runtime/src/plugin/vnext/agent-bindings.mjs:2164-2169`，2026-12-08 复核）。这条差别是 alpha.1 的既定行为，注释就写在选择器调用点上方。

### 1.4 空 allow 是一个独立的值，不是"未指定"

selective 模式下三个值性字段**即使 `allow(items: [])` 也显式进入** `TemplatePolicy.values`，注释给出的理由是：显式空 allow 是"全部拒绝"这一独立策略值，若省略，低优先级的 Blueprint / PolicyState 会赢得优先级（`static-capability-source.ts:140-152`）。

生产读取面还要多做一步归一化：领域映射器把空 allow 原样吐出，而冻结的解析器把空 allow 视为 malformed（"use kind:'deny' for no items"），所以 `readTemplatePolicy` 把空 allow 改写成 `{kind:'deny'}`（`packages/runtime/src/plugin/vnext/root.ts:2707-2724`，2026-12-08 复核）。这是**形状归一**，不是语义改写：两侧都表示"零项"。

## 2 三个 allow/deny 单元：`teamTools` / `skills` / `mcp`

### 2.1 一套语法，两个形状

三个字段共用同一个类型：

```ts
export interface AllowEntry { readonly kind: 'allow'; readonly items: readonly string[] }
export interface DenyEntry { readonly kind: 'deny' }
```

（`packages/domain/blueprint/src/types.ts:162-171`）

`deny` 形状**不允许携带任何额外键**：校验器在 `kind === 'deny'` 分支列出除 `kind` 外的键并拒绝（`packages/domain/blueprint/src/validate.ts:912-921`）。这一条决定了表达能力：**不存在"允许全部、除了 X"的写法**。要么列举允许集，要么整域置空。同理，allow 分支只允许 `kind` + `items` 两个键（`packages/domain/blueprint/src/validate.ts:943-950`）。

单项名字上限 `CAPABILITY_ITEM_MAX_LENGTH = 128`（`packages/domain/blueprint/src/schema.ts:549-550`），校验器逐项检查非空、长度、类型（`packages/domain/blueprint/src/validate.ts:933-941`）。

### 2.2 值的语义：集合成员关系，没有通配

`teamTools` 的值由 `selectTeamTools` 消费，语义只有两条：`deny` 返回空集；`allow(items)` 按**名字成员关系**过滤，保序、去重，目录里不存在的名字被静默忽略（`packages/tools/src/tool-selector.ts:13-18`、`:34-49`）。没有通配符、没有正则、没有前缀匹配——`allowed.has(tool.name)` 是唯一的判定（同文件 `:44-48`）。

`allow(items: [])` 与 `deny` 在这个消费点上结果相同（都为空集），但两者在优先级链上**不是同一个值**（见 §1.4、§5.2）。

### 2.3 `skills` 的物化

团队技能有两层：插件自带的技能目录由 `TeamSkillsProvider` 以 rank 550 注册在同一进程的 `skills` 服务上（高于所有用户可控根 100–500，低于 DSH 自带可信根 600，`packages/runtime/src/plugin/team-skills.ts:26-29`）；模板的 `skills` 字段则在这之上做一次目录查找式过滤，`allow(items)` = 按 id 查目录，`deny` = 零技能，未知 id **跳过并记一条 observation**，不崩 agent（`packages/runtime/src/plugin/vnext/agent-bindings.mjs:2175-2186`，2026-12-08 复核）。

"跳过而不是拒绝"是这一处的稳定性选择：物化发生在 agent setup 内，跳过让一个写错 id 的模板仍能启动，代价是模板里的拼写错误只在 observation 里可见。

### 2.4 `mcp` 的物化与初始授权

MCP 的物化是**逐服务器求交**：一个服务器被挂载，当且仅当它的模板条目允许它、且它的耐久策略视图允许它（`agent-bindings.mjs:3344-3349`，2026-12-08 复核）。模板条目与耐久决策都只是必要条件的另一半，任何一半说不，就不挂。

模板层的初始 MCP 授予由 `initialMcpGrantOf` 派生，规则写在函数注释里：只有显式 `allow` 且**点名了至少一个服务器**才产生授予；`allow(items: [])`、`deny`、legacy 模板都贡献空（`static-capability-source.ts:84-112`）。这条规则与 §1.4 的空 allow 归一化是两码事：前者管"是否产生一个授予",后者管"如何把空 allow 交给冻结解析器"。

## 3 `builtinToolDeny`：一条不在优先级链上的禁表

### 3.1 它在结构上就不是一个策略值

`builtinToolDeny` 的类型是 `readonly string[]`，不是 `AllowEntry | DenyEntry`（`packages/domain/blueprint/src/types.ts:152-153`）。它也不产生任何 values 单元——`selectiveToTemplatePolicyValues` 的注释直说了原因：解析器没有"负向工具单元"，禁表**在解析之后**施加，而不是作为一个优先级值（`static-capability-source.ts:118-127`）。

这一点决定了它与 `teamTools` 的叠加不是"两个 deny 比大小"，而是**两种不同机器的串联**：`teamTools` 是值（可被更高层放宽，见 §5.2），`builtinToolDeny` 是解析后的一次减法（无法被任何层放宽，因为它不在链上）。

### 3.2 施加时机：冻结顺序里的第四个位置

物化顺序被逐字写在代码里：model selection → `agentPresets.mount` → A5-PR1 Guard → `builtinToolDeny` → Team tools → Team skills → MCP（`agent-bindings.mjs:2025-2031`，2026-12-08 复核）。

`tools.restrict({deny})` 的作用面是**继承来的**工具（父作用域 / 全局 / 预置基座），而团队工具是在该 agent 的 own scope 里注册的（`agent-bindings.mjs:2015-2022` 与 `:2164-2169`）。所以代码注释把结论写成一句硬话：**禁表永远不是团队工具禁表，它无法隐藏一个团队工具**（`:2018-2022`，2026-12-08 复核）。

由此得到本节最重要的叠加事实：`builtinToolDeny` 与 `teamTools` 作用在**两个不相交的名字集合**上——前者只能减内置工具，后者只能减团队工具。二者不会互相遮蔽，也不会互相补足。**"deny" 必须按面读，它有两个不重叠的含义**：在**物化面**，`capabilities.teamTools` 的 `deny` 让该模板注册零个团队工具，名字根本不出现在模型可见的工具表里，这是**隐藏**（`docs/design/20-object-model.md:232`）；在**判定面**，`builtinToolDeny` / `tools.restrict({deny})` 只让一次调用被判成拒绝，工具仍然可见、仍然可被模型请求，这是**拒绝执行**，而它按上一条根本无法作用于团队工具（本节上一段）。两者不可互换：把"模型看不到"当成"被判拒绝"会低估一次越权尝试已被拦下的事实，把"被判拒绝"当成"看不到"会以为能力被移除了——实际它只是每次都要重新过判定（判词与三种拒绝的区分见 `docs/design/25-single-call-permission.md:169-178`）。

### 3.3 可禁名字的面：全局 ∪ 预置祖先

"哪些名字可以被禁"不是一份硬编码白名单，而是运行时读出来的观测：可禁面 = 全局工具 ∪ 该 agent 的预置祖先作用域名字；`scopeOnly` 名字是 agent 自己的注册（不可 restrict）；`complete: false` 表示还没看到任何 agent/preset 作用域，此时必须拒绝而不是猜（`packages/runtime/src/plugin/s6-remote.ts:1156-1164`）。

同一份观测有两个消费者：授权期的探测（`intent.probe` / validate-save）与 boot 期的分流。名字不在可禁面时，boot **不拒绝整行**，而是把该名字丢弃并记一条降级事实，原因是修复前一个过期名字会让 leader 的 setup 失败、readiness 永久 `failed`（`agent-bindings.mjs:2037-2068`，2026-12-08 复核）。两个 typed 码分别覆盖"名字未知"与"面不可读"（`packages/runtime/src/plugin/types.ts:796-812`）。

面不可读时是 fail closed，代码里没有合成名字的路径：注释明确写着名字从不被合成、`readDocument` 行从不被解析成工具名（`packages/runtime/src/plugin/host.ts:2205-2236`）——模块到工具的映射不是公开契约。

### 3.4 名字是精确名，不做清洗

校验器把每条 `builtinToolDeny` 当**精确内置工具名**处理，并给出三条拒绝理由，全部在 parse 期发生：控制字符、空白（含内嵌）、C1 与不可见/格式码点（`packages/domain/blueprint/src/validate.ts:999-1035`）。注释给出的逻辑是链条式的：执行侧把条目原样交给 `tools.restrict({ deny })`，后者按字符串相等匹配实时可禁集，因此带空白或控制字符的名字**不可能**存在于那里；清洗会静默改变"禁的是哪个工具"，所以宁可拒绝（`packages/domain/blueprint/src/validate.ts:989-998`）。

不 trim、不折叠大小写、不改写：合法名字原样进入哈希（同段注释）。

## 4 `permissions`：唯一可选的部分，且不经能力值映射

`permissions` 是五部分里唯一带 `?` 的（`packages/domain/blueprint/src/types.ts:158-159`）。缺席的含义被写死："该模板完全没有参数级权限语义"（legacy / alpha.1 行为，逐字节不变，`packages/domain/blueprint/src/types.ts:147-148`）；物化面上，缺席 = 不装 permission listener（`agent-bindings.mjs:1713-1726`，2026-12-08 复核）。

存在时它是一个闭合的四字段块：`default` / `allow` / `ask` / `deny`（`packages/domain/blueprint/src/schema.ts:511`），`default` 只接受 `ask` 或 `deny`——`allow` 不是合法默认值，理由是默认 allow 会静默扩权（`packages/domain/blueprint/src/schema.ts:493-498`）。规则的 `tool` 被闭到七个工具名（`packages/domain/blueprint/src/schema.ts:483-491`），`resource` 被闭到 `exact` / `subtree` / `any` 三个资源种类（`packages/domain/blueprint/src/schema.ts:501-508`）。

它与信封层之间有一条**跨字段的组合约束**：成员模板若声明了至少一条 `ask` 规则，其 `memberEnvelopes` 条目必须在 `allow` 里带 `request-control`，否则整份文档在加载期被拒，子码 `MEMBER_ASK_WITHOUT_CONTROL`（`packages/domain/blueprint/src/schema.ts:196-230`、`:225-227`）。理由写在注释里：一个 hold 住的调用能否走 Alpha.6 approval case，取决于宿主的路由配置与编译后的 `toolBindings`——那是蓝图看不见的事实，所以规则采取保守但静态可判的形态。

这里要区分两件事：**模板的这个块**不经能力值映射；但**解析器的能力名集合里确实有** `permissions`（`packages/domain/policy/src/types.ts:77-83`），那个单元由 `capabilityPolicy` 等别的来源写入，与本块不是同一条通道。

`permissions` 的**语义**（三值可表达性、lane 叠加、单次调用的判定）不在本篇：分层见 23，加载期计算见 24，单次判定式见 25。

## 5 谁压过谁：叠合规则

### 5.1 六层，升序

Team 自有值层是一份固定顺序的数组：`blueprint` < `policyState` < `template` < `templateOverlay` < `instanceOverlay` < `humanOverride`（`packages/domain/policy/src/types.ts:101-150`）。解析器逐单元取最高优先级的候选，一个 Team 层都没给的单元 fail closed 为 deny（`packages/domain/policy/src/resolve.ts:14-24`）。

### 5.2 `deny` 是普通值，可以被更高层放宽

这一点与直觉相反，但在代码与注释里都是明文：`deny` 是优先级序列里的一个普通值，**不是单调收窄**；更高层可以合法放宽低层的 deny，例如一次显式人类 override 重新授予蓝图拒绝过的东西（`packages/domain/policy/src/types.ts:85-96`）。

因此 `teamTools: {kind:'deny'}`（模板层）与 `capabilityPolicy.<cell>: 'deny'`（蓝图层）在解析里是可比的两个候选，模板层更高，模板的 allow 会赢（`packages/domain/policy/src/types.ts:101-150`）。这正是"团队级只产 deny、模板级才是逐项声明"这一分层设计的机制基础。

### 5.3 团队级的 `capabilityPolicy` 只写 deny

`capabilityPolicy` 是蓝图顶层字段（`packages/domain/blueprint/src/schema.ts:255`、`packages/domain/blueprint/src/types.ts:502`），但它是逐能力名的 `allow | deny` 决策表（`packages/domain/blueprint/src/validate.ts:1671-1686`）。生产读取面只把 `deny` 变成 values 单元，`allow` 被丢弃：

```ts
for (const capabilityName of CAPABILITY_NAME_VALUES) {
  if (policy[capabilityName] === 'deny') values[capabilityName] = { kind: 'deny' }
}
```

（`packages/runtime/src/plugin/vnext/root.ts:546-557`，2026-12-08 复核）

读取入口 `readBlueprintEnvelope` 把这份 values 当作蓝图层交出去（`packages/runtime/src/plugin/vnext/root.ts:2674-2677`，2026-12-08 复核）。"团队级只能收窄、不能授予"不是文档口号，而是这段代码的形状。

循环遍历的 `CAPABILITY_NAME_VALUES` 是解析器的**五个**闭合能力名，规范顺序为 `model` / `tools` / `permissions` / `skills` / `mcp`（`packages/domain/policy/src/types.ts:77-83`）。所以 `capabilityPolicy.permissions: 'deny'` 同样会铸出一个 `permissions` 单元。能力名与 `capabilities` 字段不是同一套集合：`model` 没有对应字段，`builtinToolDeny` 不是能力名，模板的 `capabilities.permissions` 块也不写入这个单元（§4）；模板侧的能力域映射表只覆盖三个单元格（`tools` / `skills` / `mcp`，`static-capability-source.ts:30-37`）。`capabilityPolicy` 的键不要求落在闭合集合内，不在集合里的名字在读取面被跳过（`packages/runtime/src/plugin/vnext/root.ts:543-544`，2026-12-08 复核）。

### 5.4 外部硬事实在第二阶段求交

六层之上还有一组非 Team 的事实：宿主天花板与能力存在性探测。它们不属于任何 Team 层，**任何 Team 行为者（含人类 override）都不能绕过**（`packages/domain/policy/src/types.ts:336-345`）。解析器把它们放在第二阶段做交集，与本篇的五部分无直接结构关系，但决定了"上层赢"这件事的天花板。

### 5.5 三条规则并置后的完整叠合

把 §3 与 §5 合起来，五个部分在运行时是**三条互不交叉的路径**：

1. **值路径**：`teamTools` / `skills` / `mcp` → 三个策略单元 → 六层解析 → 物化（`static-capability-source.ts:145-152`、`packages/runtime/src/plugin/vnext/root.ts:2699`、`agent-bindings.mjs:2164-2186`，2026-12-08 复核）。
2. **解析后减法路径**：`builtinToolDeny` → `tools.restrict({deny})` → 只作用于继承面（§3.2）。
3. **直读路径**：模板的 `capabilities.permissions` 块 → 静态策略 → permission listener（§4）。

三条路径的读取源也不同：值路径的解析结果来自 `PolicyReader`（`packages/runtime/src/plugin/vnext/root.ts:2668-2703`，2026-12-08 复核），而物化调用点接收的是 `staticCapabilitiesOf(...)` 的返回值，即**模板静态块本身**（`agent-bindings.mjs:1733`、`:2164`，2026-12-08 复核）。因此在代码里，"解析面"与"物化面"是两个读取处：模板层的改动对两者同时生效，更高层（`policyState` / overlay / `humanOverride`）出现在解析结果中，而物化路径不读它们。

这不是本篇的推断，而是两个调用点的参数来源差异；其后果（哪些单元在何处可见）属于 24 的加载期计算范围。

## 6 十六个团队工具

### 6.1 目录：十三份字面 spec + 两份生成 spec

工厂里的 spec 列表有十六项（`tools.ts:1901-1918`）。其中十四项是各自独立的函数，返回值直接写死名字与描述；后两项是同一个工厂的两次调用：

```ts
    permissionSpec('grant'),
    permissionSpec('revoke'),
```

（`tools.ts:1916-1917`）

工厂签名是 `function permissionSpec(verb: 'grant' | 'revoke'): ToolSpec`（`tools.ts:1519-1521`），名字在函数体内由动词构造：`const toolName = verb === 'grant' ? 'team_grant_permission' : 'team_revoke_permission'`（`tools.ts:1529`）。名字、描述、拒绝文案里的自称都绑在同一个 `toolName` 上（`tools.ts:1557`），所以两个工具除了动词之外没有第二处差异。

`TeamToolSet` 的文档注释说明这个集合**不是冻结的十三**：C1、归档轮、PR4 round 5 各自扩展过它，2026-12-11 的 `team_shell_task` 是最新一次扩展（`tools.ts:1683-1694`）。这是"十六"这个数字的来源，也是代码对自己**不是闭集**的自我声明。**不在表内的名字按裁决处置，不是遗漏**：`exit_plan_mode` 由 2026-11-21 owner 裁决**删除**——宿主只有 `claude-code-mods` 的名字映射、从无原生工具，重建 plan-mode 状态机不在范围内，plan mode 也不被承认为 Team 能力；因此该名不进 §6 的全表，delegated Member 上也不存在把 `plan/mode` 置为 active 的 seam，它只能落在「未激活即类型化拒绝」那一支（`docs/plans/memo/ute-p0-20261121/06-CAPABILITY-CONTRACT.md:51`、`docs/plans/memo/ute-p0-20261121/05-IMPLEMENTATION-PLAN.md:61`、`docs/plans/memo/ute-p0-20261121/01-ASSET-INVENTORY.md:210`；裁决前的验收读数见 `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:854`、`:963`）。

`team_shell_task` 的语义不能由它自己的参数读出来，因为**它从不接收 lane**：工具体只转发工具名、payload、单次申请范围（`scope.locator` + `access`）与原因（`tools.ts:1729-1898`），lane 由成员装配时 attach 到每个成员的入口带着（`install.ts:755`）。一次 `run` 的固定顺序是：入口为该成员现造一个 `ControlOperationScope`（`shell-task-hub.ts:181`）→ registry 用已注入的权威把编译 lane 上的**一个** authored `ask` locator 移到 `allow` 并消费一次耐久 allow（`shell-task.ts:471` 调 `approval-takeover.ts:436`）→ 由终端面 `spawnTaskDomain` 在 payload 的 cwd（被批准 locator）上开一个独立的任务 PTY（`shell-task.ts:517`、`terminal-pty.ts:575`）→ 立即返回 `taskId`（默认异步）。`list` / `read` / `kill` 只作用于调用者自己的实例。拒绝面是闭合的两族码：`SHELL_TASK_*`（任务 lane）与 `APPROVAL_*`（审批 lane），从不回落到不受治的 shell。

### 6.2 全表

`rootSessionId` 与 `requestToken` 是十六个工具共有的必填参数，下表不再重复。"守卫"列指是否经过末段 guard 咨询（§6.4）。

| # | 工具名 | 其余必填参数 | 守卫 | 同步/异步 | 结果 `status` |
| --- | --- | --- | --- | --- | --- |
| 1 | `team_list_members` | — | 无 | 同步 | `executed` |
| 2 | `team_list_templates` | — | 无 | 同步 | `executed` |
| 3 | `team_inspect_config` | `targetInstanceId` | 无 | 同步 | `executed` |
| 4 | `team_create_member` | `delegationTemplateId`、`label` | 无 | 同步 | `executed` |
| 5 | `team_delegate` | `label`、`prompt`（+ 恰好一个 `delegationTemplateId` / `delegationInstanceId`） | 仅续作形态 | 默认异步 | `executed` |
| 6 | `team_follow_up` | `targetInstanceId`、`prompt` | 有 | 默认异步 | `executed` |
| 7 | `team_collect` | `requestTokens` | 无 | 同步 | `executed` |
| 8 | `team_send_message` | `recipientInstanceId`、`body` | 有 | 同步 | `delivered` |
| 9 | `team_report_progress` | `instanceId`、`subject`、`progress` | 有 | 同步 | `progress-recorded` |
| 10 | `team_request_control` | `kind`、`targetInstanceId`、`actionName` | 无 | 同步 | `control-requested` |
| 11 | `team_resolve_control` | `requestId`、`decision` | 无 | 同步 | `control-resolved` / `control-escalated` / `control-transferred`（`decision: handoff` 走 transferCurrentLeg，产出路由事实而非审批结论） |
| 12 | `team_list_pending_control` | — | 无 | 同步 | `pending-control-listed` |
| 13 | `team_archive_member` | `targetInstanceId` | 有（+ Leader-only） | 同步 | `executed` |
| 14 | `team_grant_permission` | `targetInstanceId`、`rules` | 无（仅 Leader-only 前置 + 未接线拒绝） | 同步 | `permission-mutated` |
| 15 | `team_revoke_permission` | `targetInstanceId`、`rules` | 无（仅 Leader-only 前置 + 未接线拒绝） | 同步 | `permission-mutated` |
| 16 | `team_shell_task` | `action`（run / list / read / kill；run 另需 `tool`、`payload`、`scope`、`reason`，可选 `approvalCorrelation`） | 无（只消费既有耐久 allow） | 默认异步 | `shell-task` |

表列依据：名字与必填数组逐项来自 `tools.ts:532-1410`（十三份字面 spec）、`tools.ts:1729-1898`（`team_shell_task` 的第十六份）与 `tools.ts:1533-1544`（生成 spec 的属性块与必填数组）；守卫列以各 `run` 内是否调用 `executeGuarded` 为准（`tools.ts:353` 定义）、不以模块头注释为准：`tools.ts:38-41` 仍把两个权限工具写成 "guarded on the target, SD-GUARD; leader only"，与 `permissionSpec` 工厂体内无守卫、全文仅五处 `executeGuarded` 的代码事实相反，那段注释是过时注释，全文只有五处：`:737`（delegate）、`:785`（follow_up）、`:874`（send_message）、`:964`（report_progress）、`:1367`（archive_member）——`permissionSpec` 的整个工厂体内没有守卫调用（`tools.ts:1519-1680`）；`status` 列来自结果联合的定义（`packages/tools/src/types.ts:126-258` 的 12 条臂；同文件 `:102-125` 的 JSDoc 概述只列了其中 7 个 status，已滞后，不能当 status 全集的正本）。

### 6.3 公共入口：每个工具都先过四道同一道闸

十六个 spec 被包成定义时共用同一个包装器（`tools.ts:461-527`）：参数必须是 JSON 对象；`rootSessionId` 必填（上限 255，`tools.ts:146`）；`requestToken` 经 `validateRequestToken` 校验；调用者身份从执行上下文解析（`tools.ts:278-300`）。参数模式固定为 `additionalProperties: false`（`tools.ts:468-473`），所以多传一个键是 schema 级拒绝，不是静默忽略。

第四道闸是**调用根绑定**：调用会话自己的所属根必须等于请求里写的根，否则在 `spec.run` 之前返回 `TEAM_TOOL_CALLER_ROOT_MISMATCH`（`tools.ts:495-512`、码定义 `packages/tools/src/tokens.ts:64`）。注释说明了它防的具体错：每个团队的 leader 都解析成同一个 `inst-leader`，没有这道闸时 A 队 leader 指向 B 队根会被当成 B 队 leader 重新校验。

渲染方式只有一种：结果整体 `JSON.stringify` 成一段文本（`tools.ts:474-478`）。这就是"结果是无损 JSON"的实现含义——没有摘要、没有字段裁剪。

### 6.4 守卫：末段咨询，拦截即零副作用

被守卫的操作在**执行前一刻**咨询控制服务的末段 guard（`packages/tools/src/guard.ts:1-36`）。裁决只有两类：`allowed: true`（允许已被消耗，恰好一次）与 `no-request`（该精确 scope 没有耐久请求，落到 Runtime facade，由 facade 继续强制身份、权限、信封与配额）→ 继续；其余原因（`request-pending` / `decision-deny` / `request-stale` / `allow-consumed` / `scope-mismatch` / `target-stale`）→ fail closed，Runtime **永不被调用**，零副作用（`guard.ts:12-20`、`:44-56`）。

包装器 `executeGuarded` 的规则是：目标 id 匹配 instance-id 文法 → 必须咨询，裁决为最终；不匹配（标签、模板 id）→ 不咨询，直接交给 delegate，由 Runtime 的实例寻址解析在**不执行**的前提下 live-reject（`tools.ts:353-391`）。工具层不加第二道检查、不加缓存、不留旁路——控制服务仍是审批状态的唯一权威（`guard.ts:28-30`）。

`team_send_message` 与 `team_report_progress` 的守卫目标是**接收者/被报者**，不是调用者（`tools.ts:874`、`:964`）；归档的守卫目标是被操作者（`tools.ts:1367`）——**两个权限工具不经过守卫**：`permissionSpec` 体内没有 `executeGuarded` 调用，治理面的末段咨询不由工具层承担。

拦截不是异常：`blocked` 是结果联合里的一个普通成员，形状固定为 `toolName` + `correlation`（即请求 token）+ `reason`（闭合的 `ControlGuardBlockReason`），外加可选的 `requestId` / `decisionSequence`（`packages/tools/src/types.ts:226-233`）。模块头把设计意图写成一句：有类型的业务拒绝与守卫拦截都**以结果结案**，模型看到的是普通控制流，只有非预期错误才 throw（`tools.ts:70-73`）。所以"被拦住"与"工具崩了"在模型面上是两种不同的东西。

### 6.5 异步：默认不等待，结果靠同一个 token 读回

`team_delegate` 与 `team_follow_up` **默认异步**：不带 `async` 参数时，调用在 Phase A 耐久准入提交后立刻返回，effect 携带 `workStatus: 'admitted'`、`settled: false`、没有结果；工作单元在 Team runtime 里分离执行，调用方信号不再取消它；终态由 `team_collect` 用**同一个 request token** 读回，且该耐久结果能活过重启。只有显式 `async: false` 才回到同步 alpha.2 行为（`tools.ts:43-58`）。

代码里的判据是一行三目：`const execution = args['async'] === false ? 'sync' : 'async'`（`tools.ts:717`、`:784`）。工具层**总是**显式发送 `execution`，因此 facade 自己的"缺席=同步"默认在模型面上不可达（同段注释）。

`team_collect` 是这条链路的读端：它按 token 批量报告"仍在跑"或终态成员结果，对运行中的单元额外给出子会话最后活动、停机时长与持续 LLM 失败；它**只读**——不写任何东西、不投递任何东西（`tools.ts:806-826`）。批量上限 64 个 token（`tools.ts:820-824`）。

### 6.6 request token 纪律

`requestToken` 是调用方的**稳定逻辑操作令牌**：同一逻辑操作的多次重试必须用同一个 token，不同逻辑操作必须不同；它同时是 facade 的幂等/审计身份与控制面的关联身份（`packages/tools/src/tokens.ts:1-12`）。空 token 或超长 token 在**任何 runtime 调用之前**被拒（上限 128，`tokens.ts:21`、`:166-168`）。

控制面上这条纪律是显式的：`team_request_control` 把 `correlation: ctx.requestToken` 交给控制服务，注释写明"请求 token 就是关联"——它把请求、裁决与之后那次受守卫的执行绑成**一个**逻辑操作（`tools.ts:1033-1046`）。

同步工具的重试因此是安全的：同一个 token 重发同一个操作，被 facade 的幂等面吸收；跨工具复用同一个 token 则不是"重试"，是把两个操作声明成同一个。

长度上有两条互不相干的纪律：token 上限 128（`tokens.ts:21`），`rootSessionId` 上限 255（`tools.ts:146`）。前者是逻辑操作身份的长度，后者是会话标识的长度，两个常量各自独立，不存在把 token 塞进会话标识的换算。

### 6.7 返回的 `changed` 是什么意思

`changed` 只出现在 `permission-mutated` 这一个结果形态上，类型注释写的是"耐久效果（治理面的去重感知答案）"（`packages/tools/src/types.ts:126-135`）。它的赋值是严格相等比较：`changed: settled.value['changed'] === true`（`tools.ts:1650`）。

它回答的问题是"这次调用是否真的改变了一条耐久规则集"，而不是"调用是否成功"。两个 `changed: false` 的来源都在工具层注释里：规则集相等的重放是内核 no-op（`tools.ts:1615-1620`），以及一次上升被转成耐久审批提案时**什么都没写**（`tools.ts:1652-1672`）。后者还附带一条 `hint`，说明同一个变更必须在审查者记录 `allow` 之后**重投**才会提交，pending 结果本身永远不是授予（`tools.ts:1660-1672`）。

### 6.8 Leader-only 的三个工具

`team_archive_member`、`team_grant_permission`、`team_revoke_permission` 在任何效果之前先检查调用者是不是 Leader，不是就返回 `rejected`——归档这一道更在守卫咨询之前（`tools.ts:1353-1365`），权限工具的工厂体内没有守卫，这道检查就是它的第一道闸（`tools.ts:1546-1556`）。三个拒绝只有两个码：归档是 `TEAM_TOOL_ARCHIVE_NOT_LEADER`（`tokens.ts:43`），授权与撤回共用 `TEAM_TOOL_PERMISSION_NOT_LEADER`（`tokens.ts:48`）。注释点明了为何这道检查必须在最前：一个把该工具授予成员的蓝图，不能因此物化出一个成员侧的归档或权限变更（`tools.ts:1353-1356`）。

`team_grant_permission` / `team_revoke_permission` 还有第二个前置：宿主没有注入治理端口时返回 `TEAM_TOOL_PERMISSION_UNWIRED`，零写入（`tools.ts:1557-1564`、`tokens.ts:50-52`）。规则语法是闭合的：`operationClass` 取七个工具名（不是 `fs.read` 这类 lane 拼写），`matcher` 取 `exact` / `subtree` / `exec`，单次最多 32 条（`tools.ts:1394-1397`、`:1520-1524`）。

## 7 工具 IO 上界

### 7.1 上界有两个乘数，不是一个

Alpha.5 的权限计算前提被写成一条包含关系：每次实际受限调用遵守 `EffectiveIo(member,tool,call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member,tool)`（`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:5`）。工具级 `allow all` 不是成员天花板的提升，未声明的工具限制也不能超过成员天花板（同处）。

`memberIoCeilings` 就是这条关系里的**左乘数**。它的存在理由被写在字段定义里：`toolBindings[].io` 是逐工具的，`toolBindings[].owner` 是工具的作者来源而不是成员身份，a4 的 `memberEnvelopes` 携带的是变更操作令牌而不是文件/网络 IO，所以这条关系需要一个"逐成员"的作者载体，而它此前不存在（`packages/domain/blueprint/src/blueprint-v4.ts:62-80`）。

右乘数没有「逐成员 × 逐工具」的作者格，这一点必须与公式一起读：`toolBindings[]` 不携带任何模板关联，它是**Team 级**工具限制，推导时被原样挂到每个派生成员上（`packages/runtime/team-services/src/product-assembly.ts:797-805` 的模块注释逐字写明「TEAM-SCOPED TOOL BINDINGS APPLY TO EVERY MEMBER」）。因此 `ToolRestriction(member,tool)` 对同一工具在团队内每个成员上是同一个值，逐调用的差异只来自左乘数与该次调用本身；把这条关系读成「每个成员每个工具各有一格」会去找一个不存在的数据结构（`docs/design/04-decision-register.md:184`）。按 `06` C3.2 / C3.3 的产品要求，逐实例的工具权限差异是必须成立的能力；当前语法没有 `instanceId` 维度的作者格（`blueprint-v4.ts:89-90` 的 `templateId` 引用是闭合的），运行期实例 overlay 也只能收窄、不能新增授权——这是【设计空白】，不是「Team 级限制即为设计意图」，落地需要新的实例级 IO 作者面（登记见 `dev/engineering/core-spec-control.md` 的 C1）。

### 7.2 它治理什么：三条 lane，一套共享语法

`memberIoCeilings` 是 v4 的第二个专属族，族名常量为 `BLUEPRINT_V4_MEMBER_CEILING_FAMILY = 'memberIoCeilings'`（`blueprint-v4.ts:87`）。每个条目的闭合形状只有两个键：`templateId` 与 `io`（`blueprint-v4.ts:89-90`）。`io` 内部是三条 lane：`read` / `write` / `network`（`blueprint-v4.ts:105`）。

三条 lane 的模式集是闭合的：读写两轴只有 `all` 与 `restricted`（`blueprint-v4.ts:107-112`），网络轴有 `allow` / `restricted` / `deny`（`blueprint-v4.ts:114-120`）。每个模式**必须且只能**携带自己那组键——没有默认值，`restricted` 必须显式给出 `allow` / `ask` / `deny` 三个列表（同处，注释标为 "D-03, no defaults"）。读与写因此是两条**独立轴**、各自有上界；BL-38 要的「写权限不蕴含读权限」是更强的语义，2026-11-09 的 D4 裁决为**推迟 + 类型化例外**，不并入同一上界判断（`docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:46-51`）。类型化例外另有一条硬登记义务：每个例外必须绑定**具体工具 + 义务格 + 拒绝行为 + 证据**，且机器可核对（引用义务清单的行号），不能把未完成的必交安全义务批量改名成「例外」——「未测」与「例外」在审计里不是一回事（`docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:97-103`、`:188`）。

复用的关键在注释里：一个条目的 `io` 块与 `toolBindings[].io` **形状相同、模式变体相同、locator 法则相同、零归一化相同**，lane 校验器是同一份代码；唯一的新事实是那个闭合的 `templateId` 引用（`blueprint-v4.ts:62-80`）。它不是一个第二语言。

这套词汇也不只属于 v4：v5 core 是 `extends Omit<TeamBlueprintV4Core, 'schemaVersion'>` 再加一个 `reviewRouting`（`packages/domain/blueprint/src/blueprint-v5.ts:101-104`），所以同一份 ceiling 作者面、同一组 lane 校验器、同一个编译器覆盖两个 schema 版本。升版没有为 IO 上界引入第二套写法，`memberIoCeilings` 在两个版本里是同一个族。

### 7.3 缺席 = 没有天花板，不合成

`memberIoCeilings` 是可选的，且只在存在时进哈希；注释明确：**一个没有条目的成员没有天花板**，绝不会被合成成 `read: all`（`blueprint-v4.ts:83-85`、`:201-210`）。同一条纪律也写在 `toolBindings` 上（`blueprint-v4.ts:83-85`）。

### 7.4 从作者载体到真实执行面

把作者载体变成真实执行面的路径在 `product-assembly`：它的输入是 v4 词汇已经有的两个族（`memberIoCeilings[].io` 与 `toolBindings[]` 的 `io` + `execution`），做法是把声明转成一份 v4 蓝图**源**，交给**同一个**已发布解析器与**同一个**编译器（`compileMemberPolicy` / `projectToolIoRestriction` / `compileEffectiveIo`），然后通过证据行用的同一批 seam 挂载（`packages/runtime/team-services/src/product-assembly.ts:11-24`）。

模块注释同时列出这个面**不拥有**的维度，并且是拒绝而不是降级：`confined-subprocess` 的绑定需要进程面，而 binding realm 只拥有 `fs`，所以以 `SUBPROCESS_UNCONFINED_REALM` 拒绝；`delegated-remote` 与任何收窄网络轴的声明以 `NETWORK_UNCONFINED_REALM` 拒绝；越出本行自己绑定蓝图的声明以 `REALM_DECLARATION_EXCEEDS_BLUEPRINT` 拒绝（`product-assembly.ts:36-57`）。这条映射的名字是闭合的五个：`service-mediated:*`（可信同进程工具 + 受控公共服务）、`os-confined:leaf`（真实子进程 / PTY / 本机 CLI）、`os-confined:whole-tool`（完整工具运行时隔离，未实施时不得提供伪保证）、`trusted-delegation`（Provider 在远端执行，本机禁网入口管不到远端文件与网络效果，无远端保证即 `UNSUPPORTED`）与 `UNSUPPORTED` 本身；`hash` 登记只是来源确认，**不是** sandbox，未知同进程第三方 JS 默认走 whole-tool 或 `UNSUPPORTED`，不得按工具名字猜测它没有 I/O（`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:28-31`）。

拒绝面比上面三个码更细：收窄网络的 `network: restricted` 被编译器以 `IO_POLICY_UNSUPPORTED` 拒、以 `MEMBER_POLICY_UNAVAILABLE` 上浮（`product-assembly.ts:43-47`）；形状不合法或 `authorization: deny` 无法兑现则以 `REALM_DECLARATION_INVALID` 拒绝（`:48-52`）。模块把总则写成一句：**无法表达的声明一律拒绝，绝不被静默挂载成一个更窄的答案**（`:56-57`）。这条与 §7.3 的"不合成"是同一条纪律的两个面：一个拒绝写，一个拒绝补。拒绝面还有两条结构性禁则：一不允许第二个编译源——行同时带 `a5sfMemberPolicies`/`a5sfMemberAuthority` 与中性键即 `REALM_DECLARATION_INVALID`（配置期与 mount 期双重拒），v3 蓝图或没有 `memberIoCeilings` 族的 v4 则 `MEMBER_POLICY_WITHOUT_BLUEPRINT`，既不静默放宽也不静默 deny-all（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:228`、`:314`、`:321`）；二是 `projectToolIoRestriction` 遇到合法 v4 `{mode:all, deny:[…]}` 必须保留整体形态，只有 `deny` 为空的 all lane 才是交集恒等元，塌缩写法作废（`packages/runtime/member-io-policy/src/compile.ts:237`、`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:17-24`）。

`a5sfMemberPolicies` 这条声明面在产品配置里存在，但仓库内没有任何 shipped 组合/预置声明它（`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:55` 该格的末段，2026-12-08 复核）。这是"机制在、产品未启用"的状态，与 §8 的实现空白是两件事；而「标签在、机制不在」这一类已由 `REALM_DECLARATION_INVALID` 闭合，横切口径见 `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:628` 与 `docs/design/04-decision-register.md:201`。

### 7.5 天花板与审批不是一回事

同一个模块把边界写得比本篇需要更重，这里只取与本篇相关的一句：声明**不是**审批权威也不是授予；`approvedOnce` 在编译绑定被传成 `false`，理由是审批与硬天花板无关（`product-assembly.ts:23-30`）。也就是说，IO 上界不是"审批通过就放开"的对象——审批决定一次调用是否执行，天花板决定执行时能触及什么。

### 7.6 治理范围的边界：不承诺隔离的动作必须具名

Alpha.5 的 IO 治理按**动作**划定范围，不按工具名。`plugin_manager` 是一个名字带八个动作的宿主工具（八个动作的闭集与 `approveEscalation` 在宿主树 `packages/boot/plugin-manager/src/tools`，**该文件不在本仓**，是 upstream 事实；本仓的记录与义务表在 `docs/plans/active/alpha5-tool-io-governance/m0-closure-v3/M0-B-FAMILY-TARGET-CONTRACTS.md:136`），它的逐名行在能力矩阵里仍是 `UNKNOWN`（`docs/plans/active/alpha5-tool-io-governance/TOOL-CAPABILITY-MATRIX-9b2.md:117`）——那是"未逐名验收"，不等于"已治理"。

当前裁决分两层，晚的一层收窄早的一层。2026-10-23 的边界是：治理 `plugin_manager` 的安装/启禁/移除等**管理调用**，不为获准插件的初始化代码建通用沙箱，并保留 Team 侧的 tool/action/target 授权、参数绑定与单次撤销，以及 Host 既有的脚本与版本豁免审批；Host full-access 不得跳过 Team 准入（`docs/plans/active/alpha5-tool-io-governance/m0-closure-v3/M0-B-FAMILY-TARGET-CONTRACTS.md:215`）。2026-10-24 把它收窄到一个具名动作：Alpha.5 **不承诺**的是 `install_bundle` 在获准之后执行的**安装内部 IO**——那些文件写入、网络抓取与包初始化脚本没有对应的隔离保证（`.agents/notes/proposed/EB-ADR-0004-plugin-manager-install-action-boundary.md:53-57`）；其余七个动作的既有治理义务不变（同文件 `:58-61`），`install_bundle` 自身仍承担准确目标、真实准入判定加 Host 审批、端点新鲜度检查与 waitcancel 四类义务（同文件 `:62-63`）。

写作与解读边界：这类裁决必须写成**具名动作**，不得扩写成整个工具，也不得反向读成"这个工具的其余部分已被放宽"——那是对一句话的过度概括（同文件 `:37` 是 2026-10-24 用户答复的原话与时刻，`:58-61` 是它被收窄后仍成立的部分）。残余问题登记在 `docs/ideas/IDEA-EB-0002-install-internal-io-governance-review.md`（`docs/ideas/IDEA-EB-0002-install-internal-io-governance-review.md:15`），产品状态是"未交付、未验证"，不得写成已完成。**同一把尺子用在 `fs-sandbox` 上：它只围栏写，不围栏读**。pinned 的 `fs-sandbox` 约束的是修改（`docs/plans/memo/ute-p0-20261121/07-A1-SEAM-DECISION.md:66` 记录的 `src/index.ts` 第 7 行与第 80–141 行），原生 `read` 在**所有**模式下都不受它约束；Linux bwrap 档案以 `--ro-bind / /` 只读绑定整个根，也不构成受限业务文件读策略。因此任何「Team 已限制 Member 读取」的声明都是不可观测的：读轴的诚实标签是 `CLAIM_NOT_OBSERVABLE`，读限制为 **UNPROVEN**，不得写成已兑现，也不得用「只读绑定」代偿。本条只固定事实与措辞义务，「是否新建 fs 面」仍是 `docs/design/04-decision-register.md:439` 第 12 项的 OPEN 争点，不由本条裁决（`docs/plans/memo/ute-p0-20261121/07-A1-SEAM-DECISION.md:66`、`docs/plans/memo/alpha5-tool-io-governance/architecture.md:244`、`docs/plans/memo/ute-g1-20261120/README.md:140`）。

`surface: domain_family` 不是工具名、provider、Scope 或枚举，而是一个**表面义务类**：它覆盖 HPC / RPC / research-state / device 这四个设计语义族，且**不得**据此外推或发明 `hpc_*` 一类类名（`docs/plans/memo/unified-baseline-alpha5-20261025/u7/DOMAIN-EXCLUSION.md:33`，2026-10-26）；Alpha.5 **不承诺**这一族的任何 Domain provider、工具名、Scope 或枚举，也不承诺任何 `hpc_*` / `equipment` / research-state / RPC 接入与逐域逐名的验收行，该义务类在 Alpha.5 的发布声明里保持 **UNKNOWN / not-claimed**，登记为具名 blocker 而不是 seam 缺口（同文件 `:69-73`、`docs/plans/memo/unified-baseline-alpha5-20261025/gates/GATE-VERDICTS.md:15`）；收窄不放松既有义务：真实绑定了 Domain 权威的部署上 `Team Permit` **不得**覆盖 Domain Permit，CI-10 不变（`DOMAIN-EXCLUSION.md:76`）。**被取代版本**：无——本篇与设计集全卷此前都没有这一族的陈述句（§7.6 只以 `plugin_manager` 的 `install_bundle` 为具名动作例），缺席会让后续实现把"`domain_family` 未登记"合规地读成"无需登记"。

## 8 spill：越界结果的去处与读回

### 8.1 问题不是"结果太大"，是两套边界不一致

DSH 把 workspace-write 当作**写入**边界而不是读取边界，并且会把超限的工具结果、grep/glob 完整结果、session-reference 内容、shell 输出 spill 到工作区之外的临时位置。Team 的 strict-read 则限制 agent 读取工作区外文件。两者的交点被写成一段失败序列：DSH 产生合法 spill → 模型拿到 locator → Team strict-read 认为它是工作区外普通文件 → `read` 被拒（`docs/plans/finished/ADR-strict-read-core-spill-plugin-layer.md:12-25`）。

设计约束因此是七条并列的硬条件，其中与本篇直接相关的三条是：工作区外普通文件仍不可读；**知道 locator 不等于获得权限**；不信任 `/tmp`、spill root、`dsh-spill-*`、文本 notice 等路径启发式（同文件 `:27-36`）。

### 8.2 设计答案：逐 artifact 的正向读能力，主体是产出者

设计给出的机制是 `ArtifactReadGrant`——运行期签发的、只针对一个精确 artifact 的正向 `read` 能力；它不进入蓝图的 allow/ask/deny lane（`ADR-strict-read-core-spill-plugin-layer.md:39-41`）。主体规则是产出者专属：

```
Member A creates X -> A 可读
Leader sees X       -> 无权限
Member B sees X     -> 无权限
```

（同文件 `:66-74`）

durable 权威用既有账本新增一个 fact family `artifact-read-granted`，不新增 store、不升 schema；运行期注册表只是 durable facts 的投影/缓存（同文件 `:78-86`）。

它在权限序列里的位置、grant 与 explicit deny / 外部硬天花板的先后**属于单次判定式**，按分工在 25 展开，本篇不复制那组式子。

### 8.3 生产侧：写入路径已经接管

宿主原生的 `spill-local` 行在 bundle 层被禁用，由 Team 版 provider 取代（`cordis.patch.yml:49-50`、`:730-733`）。Team 版的行为只多一件：在 `super.saveText` 把 spill 耐久写盘之后，为产出它的 Team 实例记一条 durable 的 artifact 读授予；私有文件布局、0600/0700 纪律与清理扫描**从不被重新实现**（`packages/runtime/src/plugin/team-spill-local.ts:1-21`）。

失败语义是同一条纪律的延伸：对受 Team 管理的会话，任何授予记录失败都会**拒绝本次 `saveText`**——上游的 spill 消费者都是 best-effort，失败即退回内联结果，而文件由上游清理扫描回收；一个 artifact 绝不会在授予事实未耐久时被当作"有授予"呈现（同文件 `:23-31`）。

设计侧对 `tools/post-execute` 的直接调用还留了一条等价义务：大结果 spill 与 post-execute 的**定义对象身份判断**必须由 Team 自己的 adapter 实现或等效补足，不能指望原生 listener 在 Definition 被替换后自动处理（`docs/plans/memo/alpha5-tool-io-governance/post-poc-technical-design.md:104`）。

### 8.4 实现状态：读回没有接线

授予的**产出**侧已经接管（§8.3），但"成员读回自己那份 spill"这一侧没有生产消费者：`ArtifactGrantRegistry` 由 `packages/runtime/artifact-read/index.ts:36` 导出，生产代码里没有任何读取面调用点去问这份授予（其余引用在测试：`packages/runtime/test/artifact-read-authority.test.ts:46`、`:212`、`:223`、`:234`）。这一条与实测一致：成员读不回自己被 spill 的大结果，已复现九次（`dev/agent-workflow/SESSION_ROUTER_LOG.md:14114`）。**这是设计要求存在、读回代码未接线的空白——`【实现空白】`，逐条审计见 41。**

## 9 证据边界

1. **行号基线**：代码与 `docs/` 历史文档的锚点取自 2026-12-09 当前树（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径），`docs/design/` 互引按本卷当前树。设计史与验收矩阵类文件（`TOOL-ACCEPTANCE-MATRIX.md`、`TOOL-ADOPTION-MATRIX.md`）只在其自身行号下引用，不用于覆盖代码事实。多包同名的 `types.ts` / `schema.ts` / `root.ts` / `validate.ts` 一律写全相对路径；其余短名（`tools.ts` / `tokens.ts` / `guard.ts` / `static-capability-source.ts` / `blueprint-v4.ts` / `product-assembly.ts` / `cordis.patch.yml`）在 `packages/` 内唯一，`agent-bindings.mjs` 指 `packages/runtime/src/plugin/vnext/agent-bindings.mjs`（`dist/` 下的同名文件是构建产物；2026-12-08 复核）。

2. **未覆盖的语义**：单次调用的权限判定式（引 25）、L0–L4 分层与三个信封概念族的逐层承载者（引 23）、加载期有效天花板的计算与 `policyStates` 三份存在（引 24）、审计发现与未接线清单（引 41）、宿主 seam 的逐条判据（引 30）。这些是 CANON 边界矩阵的分工，不是遗漏。

3. **§8.4 那条空白的判定方法**：spill 读回一条依据三件事——设计要求有正本（`ADR-strict-read-core-spill-plugin-layer.md:39-86`）、产出侧已接管（`team-spill-local.ts:1-31`）、生产代码里没有读回消费者（检索范围见 §8.4 与第 6 条），并有实测复现记录（`SESSION_ROUTER_LOG.md:14114`）。检索只覆盖本仓的 `packages/`；未检查是否存在于未合并分支或本树之外的实现。

4. **设计侧没有空白登记**：五部分的形状、十五个工具的名字与语义、IO 上界的三条 lane、spill 的授予主体与范围，在设计侧都有正本或代码闭合表可依。少数"设计文本给了、代码不做"的项（如 `assurance` 轴）不属于本篇范围，未登记。

5. **未逐行回读的文件**：`docs/plans/memo/alpha5-sandbox-first-20261101/` 下除 `TOOL-ADOPTION-MATRIX.md` 与 `IMPLEMENTATION-PLAN.md` 的引用段之外未通读，因此本文对该 memo 集的引用仅限那两处；`cordis.patch.yml` 只回读了与本篇相关的行段（`:49-50`、`:335-360`、`:730-733`），未逐行核对其余 700 余行的 `disabled` 语义。

6. **"无生产消费者"类断言的含义**：§8.4 的依据是生产代码（`packages/runtime/**` 中非 `test` 路径）内没有读取面调用点去消费 `ArtifactGrantRegistry`；测试文件引用它（`packages/runtime/test/artifact-read-authority.test.ts:46`、`:212`、`:223`、`:234`）验证的是注册表本身。检索范围为本仓 `packages/`（含 `dist/` 构建产物与 `test/`）；其严格含义是"当前这棵树的生产代码里没有"，不是"从未存在过"。

7. **跨篇重复的处理**：`permissions` 的三值语法与 `MEMBER_ASK_WITHOUT_CONTROL` 组合约束在 23（分层）与 25（判定）里会再次出现；本篇只写它在 `capabilities` 里的位置与必填性，语义不在此重复。

8. **数字的来源**：本篇出现的数量词——五个字段、三个 allow/deny 单元、六层、十五个工具、十三份字面 spec、三条 IO lane、token 上限 128、会话标识上限 255、规则上限 32、批量上限 64、复现九次——全部直接来自上列锚点所在行，没有一处是按比例或经验估算的。凡无法在代码或设计正本里指到具体行的数字，本篇不写。

---

## 附录：自查补入的裁决（2026-12-09）

本篇正文没有为下列在册裁决单设一节；为避免「`04-decision-register.md` 有、正文无」，按台账逐条补入，每条给裁决句与原出处，取代关系的完整记录仍在 `04` 的对应行。

- **T5 #16**（2026-11-03，lead）：任何组装优化之前先做 P0 执行准入门；`TrustedToolRegistry` 是工具归属的主输入（只加薄薄一层 module→tools 归因）；`observeOnly` 是显式准入路径而非通用接口；不做通用 register-only loader；`read_image` 保持 P3 条件性不支持；验收顺序 = 准入 → 不静默降级 → 归属归因 → 剩余 boot（`PR #572 body:3`、`body:5-11`）。


## 附录二：历史裁决补录（2026-12-10）

本篇 2026-12-09 附录只补了台账在册裁决。以下是同轮重扫（历史文档优先、再看设计覆盖）后确认「历史已裁、本篇无陈述句」的条目，按「当前裁决 / 出处 / 被取代版本」三件套补入。

- **默认状态是 ungoverned，不是受治面失败后的降级态**。**当前裁决**：bundle 行不带受治 profile 时是 **ungoverned**——没有 `centreStatePath`，Member 跑宿主的权限模型，受治保护标记为 false，不产生任何受治 admission fact 与 settlement。它与「受治行存在但装配失败」是两种产品状态，后者按拒绝处理（见下一条）。**出处/依据**：`docs/TRIAL-GUIDE.md:831-833`。**被取代版本**：无——此前设计集只有受治 realm 的形状拒绝，没有 ungoverned 这一状态的正式陈述。

- **沙箱面不可用时受治行被拒绝，绝不退化成不受限运行**。**当前裁决**：受治 Member realm 依赖受限子进程面；该面不可用时，受治行**不会**「退化成不受限运行」——Member 在挂载结果上被 `MEMBER_CENTRE_UNWIRED` / `REALM_DECLARATION_INVALID` 类拒绝，且**拒绝发生在任何工具执行之前**。**出处/依据**：`docs/TRIAL-GUIDE.md:713-715`。**被取代版本**：无——这是 fail-closed 的补录；此前本篇只有形状拒绝的码值，没有「不足即拒绝而不放宽」这条产品约束。

- **本产物上不存在单个「全能 Member」，且不作此承诺**。**当前裁决**：一个 Member 不能同时声明 bash 的 ask lane 又拥有 Goal 工具——被管辖词表之外的 tool 在声明了 `capabilities.permissions` 的 agent 上是 fatal，ask lane 因此迫使 `builtinToolDeny` 覆盖那批未受管名字，`create_goal` / `update_goal` 随之下线。**能力必须拆到不同 Member 上，这是覆盖门强制的上限，不是架构原则**；没有任何一卷可以承诺「一个 Member 全包」。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:108`。**被取代版本**：无——此前本篇只写 `builtinToolDeny` 是解析后的减法，没有这条「产物上不存在全能 Member」的上限。

- **preset 删行的理由是封闭词表，且只有那四类**。**当前裁决**：preset 每条的 `reason code` 是封闭词表（唯一实现 = `team-preset-tools.mjs` 的 `REASON_CODES`，四个码：`SIDE_CHANNEL` / `PTC_UNSUPPORTED` / `HOST_MUTATION` / `HOST_INSPECTION_SIDE_CHANNEL`），每行 `why` 同在该文件；**不允许**出现「我们不用它」这种理由；**没有别的删除**——若 reviewer 在表里看不出旁路或宿主写入，那这条就是错的，应改规则而不是留 row；宿主版本差异**不是**一种 reason code（某 row 只在某个受支持宿主上不存在 ≠ 它该被删）。删除也不是策略：删掉后只会回 `unknown tool "<name>"`。行内容本身仍登记在 `docs/TEAM-PRESETS.md`，本篇只裁判据。**出处/依据**：`docs/TEAM-PRESETS.md:21-22`、`:154-170`。**被取代版本**：无——此前本篇把预设行整体推给 flat 文档作指针，判据因此不在权威集内。

- **`memberPresetId` 只对此后创建的 Member 生效**。**当前裁决**：一个 Team 行用 `memberPresetId`（root 用 `rootPresetId`）显式选 preset；该字段**只影响此后创建**的 Member，已创建 Member 绑定创建时那一版，不得追溯重绑。**出处/依据**：`docs/TEAM-PRESETS.md:10`、`:265-266`。**被取代版本**：无——此前设计集只在「shipped layer 不写它」处提到该字段，没有时点语义。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。
- **可分发集合必须是可治理集合的子集**。**当前裁决**：对每一个 Team Agent，`T_dispatchable(scope) ⊆ T_governed(scope)`；判定「哪些工具受治理」时**不得**把 `tools.schemas()` 的模型可见集合当作全部执行面——preset 继承行、Team 自有工具、scoped 注册、动态 MCP 与 PTC 内层调用都属可分发面，只有全部被可信绑定或被显式 `deny` 覆盖才算治理完成（**明确 `deny` 也算受治理**），发生覆盖漂移时必须阻断受影响的调用而不是放行。**出处/依据**：`docs/plans/memo/alpha5-tool-io-governance/ADR-alpha5-tool-io-governance.md:70`（2026-10-16 V2 §8.1）、`docs/plans/memo/alpha5-tool-io-governance/architecture.md:181`、`docs/plans/memo/alpha5-tool-io-governance/post-poc-technical-design.md:31`；反例登记见 `docs/plans/memo/alpha5-tool-io-governance/S0-SELECTION-MATRIX.md:81`（「未适配旁路（T_dispatchable ⊋ T_governed 缺口立即可用）」）。**被取代版本**：无——设计集此前只有 `docs/design/24-blueprint-permission-computation.md:503` 的「模型可见面每个工具都要有 authority owner」，没有「可分发面 ⊋ 模型可见面」这一层。

- **抓取与搜索共用一条编译车道，「放抓取禁搜索」在结构上不可表达**。**当前裁决**：Web 面的抓取与检索**共用**一条编译车道与**同一个** guard 实例，因此「允许 fetch、拒绝 search」这种逐工具区分**不是实现缺口，而是产品结构上不可表达**；对外不得把它登记成待排期需求。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:204-206`（明写「产品陈述，非测试缺口」）。**被取代版本**：无——`docs/design/04-decision-register.md:171` 只登记网络访问是单一布尔、`docs/design/30-host-seams.md:164` 只说该车道加载两个 provider 包，两处都没有说二者被编译进同一条车道、因而无法逐工具区分。

- **受治 Member 的原生影子失效后，「定义重新可见」不等于安全**。**当前裁决**：影子失效后必须先**拒绝该 Member 的受治工具执行准入**，再异步销毁执行纤维；「预设定义重新可见但零新事实」**不等于**安全（无陈旧影子 ≠ 无未受限执行）；执行资格只有在**完整重新装配并通过核验之后**才恢复。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md:27`（同族不变式 `A5-FALLBACK-01`）。**被取代版本**：`docs/design/27-execution-plane.md:25`、`:187` 已经把「声称受限的路径在不可验证时失败关闭」写成通则，但只枚举了 Member / 调用 / 策略代际 / 绑定 / Provider 不可验证与后端不可用这几种情形，**没有**这条失效窗口的顺序与恢复条件——本条是把它收窄到影子失效这一格，不是另立一条不变量。

- **预设级 MCP 服务器的工具必须做按会话面遮罩**。**当前裁决**：预设级 MCP 服务器带来的工具在 Leader 面上必须被 per-session 遮罩挡住——遮罩**只收紧不放松**、按请求边界重算、行内配置的受管服务器豁免、未声明 `mode` 时不选名字；成员面保留行服务器。**出处/依据**：`docs/trial/TRIAL-REPORT.md:147`（该条另记真宿主观测：Leader 面零 `mcp__<预设>__*`、遮罩观测点名被拒的预设服务器）。**被取代版本**：无——`docs/design/22-capabilities-and-tool-io.md:91` 只给「模板条目允许它、且耐久策略视图允许它」的逐服务器求交挂载判据，`docs/design/30-host-seams.md:200` 记的是宿主的工具遮罩 seam，两者都不含「预设级泄漏到 Leader 面」这一格的判据。

- **不存在冻结的工具白名单；工具基线按派生得出，未知工具必须以 `UNKNOWN` 入场并分类**。**当前裁决**：能力面**没有**一份冻结的「应有工具」名单；基线从权威源派生（已批准的宿主 pin、经审查的 Team 注册声明、可信 profile/配置、运行期实测清单），源变化就重新生成期望并产出 diff；**新发现的工具以 `UNKNOWN` 入场且必须被分类**，不得默认放行。理由是不变量式的：同名工具在不同作用域、或同名工具在新一代 Provider 后面，是**不同的执行体**，名单连身份都表达不了。**出处/依据**：`.agents/notes/rejected/EB-ADR-0002-no-frozen-tool-whitelist.md:27-32`（被否提案的裁决本体与其理由）。**被取代版本**：被否决的提案是「维护一份冻结的工具白名单作为安全基线」——否定理由是不变量与身份表达力，不是工作量；否决后保留的 93 条记录降为历史设计种子与到长期编号的导入映射。

- **`team_inspect_config` 的 `operationPermissions` 是独立字段，不是 `effective.permissions` 的别名**。**当前裁决**：参数级权限在 inspect 读面上必须是**独立字段**（实现命名可按现有 contract 风格微调），**不得**让用户或模型把通用 `effective.permissions` 读成参数权威；无该数据时走显式的「缺席」分支，不以空对象冒充。**出处/依据**：`docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:1303`（字段形状与缺席分支见同文件 `:1277-1301`）。**被取代版本**：无——`docs/design/22-capabilities-and-tool-io.md:206` 该工具行只列目标实例、无 guard、同步、已执行，读面契约此前无落点。**同轮补入的第二条**：`ask_user_question` 在 Team 面不是工作单元，也不是拒绝——宿主仍服务该名（`interaction/tool-ask-user` → `ctx.userQuestions`），发货预置里已由 PD-25 移除，Team 面因此没有「向人提问」这条能力；它一旦可达，行为是无限期阻塞调用者（legacy 模式无超时），不写 Team 状态、不产 `user/questions` 事件，所以不得计为一次待决、不得当作 Member 与人之间的往返通道，也不得据此声称一次委派已失败（`docs/plans/memo/ute-p0-20261121/02-SERVING-CENSUS.md:56`、`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:850`、`:975`、`:964`）。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 default-ask 穿透是已知限制且阻断发布
`team_bash` 在真实 ToolRuntime 加 Guard 隔离组合下的 `default-ask` 穿透是已复现的已知限制：审批请求数为零而函数体已经执行，该状态一律阻断发布。

该断言只覆盖 `team_bash` 这一条已复现路径，不外推到 grep/glob 等其它工具族；本条也不是发布阻断的唯一枚举，矩阵其余缺项各自独立阻断发布。
出处：docs/plans/active/alpha5-tool-io-governance/ALPHA5-EFFECTIVE-BACKLOG.md:9-13
被取代：无

覆盖：21#4

### G.2 未知名只丢弃并记降级，不建兼容层
可禁面观测里不存在的名字只做丢弃并记一条降级事实，不拒绝整行；不得为未知名建立兼容层、兼容引擎或名字映射。

这条边界同时封住"未知即兼容"的扩张：未知名不产生任何执行语义，也不改变其余条目的生效结果。
出处：docs/plans/finished/0.1.1-alpha.1-minimal-capability-wiring-plan.md:195-199
被取代：无

覆盖：31#42

### G.3 内置工具禁表的作用域与生命周期
`builtinToolDeny` 的遮罩按 agent 作用域生效，同进程的 sibling agent 不受影响；冷恢复后必须重新施加，dispose 后作用域效果消失，且全过程不修改全局工具注册表。

四条是同一条判据的四个可判定面：作用域不是进程级、恢复不是一次性、销毁必须回收、注册表只读。
出处：docs/plans/finished/0.1.1-alpha.1-minimal-capability-wiring-plan.md:215-221
被取代：无

覆盖：31#50

### G.4 内置工具禁表是黑名单，不是完整沙箱
`builtinToolDeny` 是黑名单而不是完整沙箱：未列入禁表的内置工具仍在，被放行工具的 I/O 不受该禁表约束。

因此"禁表已配置"不构成"成员执行面已被隔离"的声明，I/O 上界与执行隔离另由成员天花板与执行面承载。
出处：docs/plans/finished/0.1.1-alpha.1-minimal-capability-wiring-plan.md:223-231
被取代：无

覆盖：31#52

### G.5 MCP 自带 I/O 不在内置禁表覆盖内
一个被允许挂载的 MCP 服务器自带的 shell 与文件系统能力不受 `builtinToolDeny` 覆盖，必须经 `mcp` 策略逐服务器另行关闭。

禁表的名字面只含宿主内置工具，MCP 工具名不在其中；把某个 MCP 服务器放进 allow 不表示它的自带 I/O 已被治理。
出处：docs/plans/finished/0.1.1-alpha.1-minimal-capability-wiring-plan.md:225-231
被取代：无

覆盖：31#54

### G.6 技能目录的四条非目标
`skills` 的能力面只有目录过滤这一条，不得扩张成持久技能库、远程技能增删改查、技能市场或新的存储子系统。

这四项是范围边界而不是待补项：任何一项成为实现选择都超出该字段的设计语义。
出处：docs/plans/finished/0.1.1-alpha.1-minimal-capability-wiring-plan.md:754-763
被取代：无

覆盖：31#215

### G.7 MCP 通配 allow 在初始授予里原样保留
`capabilities.mcp` 的 `allow(['*'])` 在初始授予里按通配原样保留，初始化阶段不得展开为当时的服务器清单；实际可挂载集合仍由 configured supply 与耐久策略视图求交决定。

把通配在初始化时快照成清单，等于把"当时存在"写成"永久允许"，所以通配的原样保留是判据而不是优化。
出处：docs/plans/finished/MCP_BLUEPRINT_INITIAL_GRANT_FIX_PLAN.md:238-240
被取代：无

覆盖：44#62

### G.8 初始 MCP 授予单源派生，读面与挂载一致
`team_inspect_config`、activation step 8 与成员挂载 glue 必须共用同一份初始 MCP 授予派生语义，三条路径不得各写一套。

读面的 `effective.mcp` 必须与实际挂载的服务器集合逐项一致：已挂载的服务器不得显示成 `unspecified` 或 `deny`，该不一致是产品可见缺陷。
出处：docs/plans/finished/PR23_MCP_INITIAL_GRANT_REVIEW_FIX_GUIDE.md:187-195，:262-269
被取代：无
覆盖：47#51, 47#70

### G.9 授予绑定 artifact 身份与新鲜度
一条 artifact 读授予绑定 locator、目标身份摘要与版本摘要；签发时与每次使用授权时都重新 resolve 并 stat 目标，身份或版本不符即判 `inactive`。

文件被删除、被重写、目标被替换或 locator 非普通文件一律使授予失效；archive 转 dormant、restore 转 active、disposed 转终态归成员生命周期语义，本篇不重复该组判据。
出处：docs/plans/finished/PR26-supplemental-fix-guide.md:487-498，docs/plans/finished/architecture-strict-read-core-spill.md:246-273
被取代：无
覆盖：49#134, 49#135

### G.10 授予语义只有一个所有者
`ArtifactReadGrant` 的有效性判定只有一个所有者，即 Team 侧的 artifact 读授予权威；其他组件只消费其结论，不得各自重新解释一份授予是否有效。

存在第二套解释即出现两个真值来源：同一份授予在读回路径与治理读面上会得到不同结论。
出处：docs/plans/finished/architecture-strict-read-core-spill.md:155-169
被取代：无

覆盖：62#46

### G.11 授权时点复核与失效闭集
每次授权读回都必须重新 resolve 并 stat 目标，与授予记录的身份摘要比对；比对不符即判 `inactive`，不得凭记录或缓存直接放行。

失效情形是闭集五种：文件被删除、被替换、被重写、同路径复用而摘要不符、目标非普通文件，五种一律 fail closed。

上游清理删除文件后 fresh stat 必须失败并直接判 `inactive`；同路径文件被替换导致版本摘要不匹配时授予立即失效，不得因路径相同而复用旧授予。
出处：docs/plans/finished/architecture-strict-read-core-spill.md:265-273，:414-420
被取代：无
覆盖：62#67, 62#69, 62#108, 62#110

### G.12 授予永久记录，有效性每次重判
授予事实永久记录、永不删除；"有效"是每次使用时的重新判定，不是记录里的状态位。

放行需四个条件同时成立：同一主体、生命周期未终止、当前身份与新鲜度匹配、无更高优先级 deny；缺一条即不成立。
出处：docs/plans/finished/architecture-strict-read-core-spill.md:285-292
被取代：无
覆盖：62#75, 62#76

### G.13 后端重启后只从耐久事实重建
后端重启后授予注册表只从耐久事实重建，且每次授权前重新 resolve 并 stat；内存注册表不得跨进程沿用。

重建只恢复记录，不恢复"已放行"的结论：重启本身不改变任何一条授予的有效性判定。
出处：docs/plans/finished/architecture-strict-read-core-spill.md:430-432
被取代：无

覆盖：62#116

### G.14 身份与新鲜度只取自宿主文件系统面
授予身份只取自 DSH `fs` 面的解析结果，新鲜度只取自 DSH 的 `FsVersion`；Team 侧不得自造身份或新鲜度 token，也不得解析宿主路径格式。

这两条是授予不可伪造的前提：自造的摘要无法与执行面读到的对象对应。
出处：docs/plans/finished/architecture-strict-read-core-spill.md:436-445
被取代：无

覆盖：62#118

### G.15 非文件系统 spill 后端一律 fail closed
非文件系统 spill 后端一律 fail closed：不签授予、不呈现可读 locator；后台 shell 的 spill 恢复可整体推迟，不得为它解析宿主的 job 输出文本。

"推迟"只免除该条链路，不放宽已发货路径上的授予与复核义务。
出处：docs/plans/finished/architecture-strict-read-core-spill.md:466-472
被取代：无

覆盖：62#125

### G.16 spill 来源是闭集，新增来源不得被默认臂吞掉
spill source 是闭集：未登记的 source 臂必须以带类型错误拒绝，不得被默认分支静默当作既有来源；耐久授予必须无损记录来源。

新增来源时同步补齐授予侧镜像与序列化并保留穷尽检查，任一环节缺省即等于给未登记来源发放通行证。
出处：docs/plans/finished/dsh-agent-team-0.1.7-rc.1-upgrade-plan.md:656-662
被取代：无

覆盖：63#194

### G.17 配置读面的模型单元必须反映有效模型
模板声明了 `modelPreference` 时，`team_inspect_config` 的模型单元必须显示该有效模型，不得显示调用方的 `staticModel` 或 `unspecified`。

取值为完整路由，来源标 template static；模型单元必须同时反映 override 与 pending 语义，与 action-router 的当前/下一请求契约一致。
出处：docs/plans/finished/PR30-model-preference-review-supplement-fix-guide.md:605-611，:664-675，:706-720
被取代：无
覆盖：52#183, 52#204, 52#222

### G.18 模板模型授予只有一条权威链
模板的 `modelPreference` 必须铸成 template 层的 model 策略值，并复用唯一一套六层解析器；禁止第二套模型优先级机制。

唯一权威链是：绑定蓝图的模板 `modelPreference` → template 策略值 → 六层解析 → 真实请求与投影；链上任一段缺失即断链，不得用另一条旁路补齐。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:178-196，:266-303，:339-343
被取代：无
覆盖：69#55, 69#83, 69#84, 69#246

### G.19 真实请求与投影必须同值
同一次模型解析结果必须同时喂真实模型请求与 `effectiveConfig` 投影；真实请求用模板模型而读面显示 `unspecified` 或继承 `staticModel` 的状态不合格，不得进入合并。

两个消费者读同一份解析结果，是"读面可信"的最低条件；分别求值会产生两套真值。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:220-233，:266-303
被取代：无

覆盖：69#67

### G.20 staticModel 只是部署兜底，不是角色模型
`config.staticModel` 的唯一职责是所有策略层都未给 model 时的消费侧兜底，它不属于 Team 策略层，也不冒充角色模型。

`unspecified` 回落到 baseline `staticModel` 的规则保留不改；替换点只发生在模板给出 `modelPreference` 时，来源改为 template。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:305-315，:850-862
被取代：早期"全局模型即角色模型"的读法，已作废。
覆盖：69#85, 69#86, 69#87, 69#88, 69#244

### G.21 模板模型的 provenance 与禁止伪造
模板模型授予的 provenance 恒为 `layer=template`、`origin=static`、`recordId=null`。

不得为模板模型合成 durable override 或伪造 `recordId`，否则账本会把一次静态授予假报成运行时治理变更。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:345-372
被取代：无
覆盖：69#100, 69#101

### G.22 模板模型必须在首个模型请求之前安装
`team_delegate` 新建成员在首个模型请求之前已装好模板模型，这是验收判据：首轮请求就用模板模型，第二轮才对即不合格。

新成员 setup 与模型安装的次序因此是可判定项，不是实现细节。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:400-412
被取代：无
覆盖：69#111, 69#112

### G.23 三个创建与续作工具没有 model 入参
`team_create_member`、`team_delegate`、`team_follow_up` 的入参没有 `model` 字段；成员模型只能来自绑定蓝图与策略层。

若允许调用方按次传模型，同一模板的实例会变成 caller supplied model，绑定蓝图的静态权威被破坏。
出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:374-400，:1306-1313
被取代：无

覆盖：69#364

### G.24 待决控制列表带一个有界 limit 参数
`team_list_pending_control` 的可选参数 `limit` 为整数，缺省 50、下界 1、上界 100；越界或非整数按参数错误拒绝，不得静默截断。

该工具的必需参数仍为无，`limit` 不改变其同步只读语义；条数超过 `limit` 时按 `requestSequence` 确定性截断并在返回体里标记 `truncated`。
出处：docs/plans/finished/dsh-agent-team-c1-leader-approval-repair-plan.md:203-225，:229-253，:849
被取代：无
覆盖：67#73, 67#75

### G.25 `modelPreference` 是 `model` 单元的模板静态值

**当前裁决**：模板的 `modelPreference` 就是解析器 `model` 单元在 Team 值层的 `template/static` 候选值；`staticModel` 不是与它并列竞争的另一个候选，只在 `model` 单元确实为 `unspecified` 时才作为部署回退。

反例：把 `modelPreference` 当成对 `staticModel` 的覆盖，等于凭空造出一个不属于任何优先级层的隐式 precedence；已被显式指定过的单元不得在求值后被部署回退替换。

出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:2444
被取代：无
覆盖：69#715

### G.26 耐久 deny 命中 `model` 单元即无模型

**当前裁决**：模板静态模型与耐久 deny 落在同一个 `model` 单元上比较时，耐久 deny 所在层高于 `template` 层，命中后的结果是该单元无值（denied），模板的静态模型不得作为回退被重新取用。

该 deny 的层归属是 Team 六层值序中高于 `template` 的持久层，不是 `template` 层内部的另一条规则，也不是「模板值为空时才生效」的兜底；它是同一单元上一次按层序分出胜负的比较，胜出后的无值状态不因部署回退而被填回。

出处：docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:1560-1566
被取代：无
覆盖：69#443

### G.27 `team_send_message` 的 effect 是跨 agent 执行触发

**当前裁决**：`team_send_message` 在工具 effect 分类里属于「跨 agent 执行触发」，不属于纯协调：一次成功投递会把输入交给接收方并在接收方独立跑一个模型回合，因此它按执行触发计，不享受纯协调动作的豁免。

结果形态 `delivered` 只表达投递这一结果，不表示接收方未被唤醒；把它读成纯协调，会使恢复与审批语境下的消息绕开 `delegate` / `follow-up` 同级的审查。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:556, docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:566-574, docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:591
被取代：无
覆盖：70#158, 70#170

### G.28 能力状态由五层闭集组成

**当前裁决**：一项能力的运行状态由 Policy / Requirement / Supply / Readiness / Materialization 五层组成，五层是闭集且逐层取值固定：Policy 为 allowed | denied，Requirement 为 none | optional | required，Supply 为 configured | missing，Readiness 为 unknown | reachable | unreachable（每次观测附 source、observedAt、reason），Materialization 为 not-applicable | pending | mounted | failed。

五层不得合并成单一 `available` 布尔值：把「可达」与「可挂载」折成一个值，会丢掉「服务可达但本 agent 挂载失败」这一整格，也会让准入判定无法区分未探测与探测失败。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:275-295
被取代：无
覆盖：73#67

### G.29 cold member 的未知就绪与不适用物化是健康态

**当前裁决**：cold member 的 `Readiness=unknown` 且 `Materialization=not-applicable` 是健康状态，不进阻断集合，不得据此阻断 Team 准入或该 member 的普通回合。

unknown 只表示尚未探测，不表示不可达；把未知读成不可达，会把每个尚未唤醒的 member 都判成故障。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:297-307
被取代：无
覆盖：73#69, 73#70

### G.30 挂载失败与就绪分离

**当前裁决**：服务本身可达（`Readiness=reachable`）但 Agent-local 挂载失败时，状态是 `Materialization=failed`，与不可达分开建模：该 applicable work boundary 被阻断，而服务不被判成不可达。

optional 服务在运行中不可达时按 degraded 处理而不是全局阻断；两类失败的原因必须分别记录，不得合并成一个「不可达」结论。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:309-331
被取代：无
覆盖：73#72

### G.31 MCP 逐服务器独立收敛，失败不回滚健康项

**当前裁决**：MCP 收敛按服务器独立进行，每个服务器各自得到 mount 或 failed；某个 optional 服务器失败不得卸载其他已健康的服务器，也不得把整组回滚。

失败只记录在该服务器自己的失败位上，requiredness 由需求方在 applicable boundary 判定，不由收敛过程推断。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:272-279, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:337-349
被取代：无
覆盖：73#82

### G.32 MCP 失败重试：边界触发、有界冷却、恢复解块

**当前裁决**：失败服务器的重试由 setup 与 request boundary 自动触发，采用有界冷却/退避；manual recheck 可显式触发并绕过普通冷却；恢复成功后下一个 boundary 自动解除阻断。

retry 状态是 ephemeral、不落耐久存储，耐久面只写每次重要 attempt/result 的 capability 事件；自动重试不是无限重试，冷却有界且不改变该服务器当前 failed 的可见性。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:281, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:360-366
被取代：无
覆盖：71#103, 73#84

### G.33 `ObservedPersonaKind` 是四值闭集

**当前裁决**：`ObservedPersonaKind` 是四值闭集 `absent | standard | complete | unresolved`，越界值 fail closed，不得被容错成最接近的已知值。

四态表达的是观测结果而不是需求；`unresolved` 是其中独立的一态，不能折算成 `absent`，也不能与 `complete` 互相替代。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:444, docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:429-432
被取代：无
覆盖：71#168, 72#118

### G.34 preset id 不推出 persona kind

**当前裁决**：preset id 不推出 persona kind；persona kind 只能由观测得出，preset 名字不得作为 kind 的判据。

preset id 与 persona kind 之间没有映射表；由 id 反推 kind 会在 preset 组合变化时产生假阳性，且该结论无法回溯到任何观测事实。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:432-436
被取代：无
覆盖：71#164

### G.35 `unresolved` 用 typed 的 host/probe failure 表达

**当前裁决**：`unresolved` 必须由 typed 的 host/probe failure 表达，不得折算为普通 incompatibility，也不得用同一个 `available=false` 同时表示「观察到该 kind」与「不兼容」。

这两种含义一旦共用同一个否定值，下游就无法区分「基底确实不合」与「这次没求出来」，恢复后也无法判断状态是否应当改变。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:434, docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:444
被取代：无
覆盖：72#119

### G.36 persona kind 求值先消费已求值组合，求不出即 fail closed

**当前裁决**：persona kind 的求值顺序是先消费 DSH 已求值后的 effective composition；求不出时一律 `unresolved` fail closed，禁止把条件 disabled 当作 enabled 从而得出 `standard`。

把动态 disabled 猜成 standard 会产生 false OPEN，这比一个明确的 unresolved 更危险：前者会声称一个并不存在的兼容基底已经就位。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:436-440, docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:271
被取代：无
覆盖：72#121

### G.37 能力探测固定三态

**当前裁决**：能力探测的输出是 `probe(type, name) → unknown | reachable | unreachable` 三态闭集；`unknown` 不得折算为 `unreachable`，每次观测携带 source、observedAt 与 reason。

探测结果不是挂载结果：reachable 只说明服务可达，是否挂载由 Materialization 单独回答。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:458-469
被取代：无
覆盖：72#126

### G.38 capability-runtime 物化状态是 ephemeral

**当前裁决**：capability-runtime 的当前状态（policy / supply / readiness / materialization）是 ephemeral，重启后一律回到 unknown，只能由耐久事件历史回溯，不得当作可从存储读出的当前事实。

耐久的是 `capability-runtime-event` 序列而不是状态快照；把 ephemeral 状态写进耐久存储会制造一份必然漂移的第二权威。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:473-488
被取代：无
覆盖：72#134

### G.39 persona 观测的五条基准

**当前裁决**：persona 观测有五条基准：`ptc` 观测为 `standard`（composable 基底）、`minimal` 观测为 `complete`、无 persona 观测为 `absent`、动态求值失败观测为 typed `unresolved`、实际挂载的 preset 必须与观测所用的基底同源。

挂载与观测不同源时，报告里的 kind 描述的不是实际跑起来的那套基底，该观测不得用于准入判定。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:534-542
被取代：无
覆盖：72#150

### G.40 Required 与 Observed 分列，共用同一观测来源

**当前裁决**：`RequiredPersonaKind` 与 `ObservedPersonaKind` 是两个分立的枚举，不得合并；preflight、post-create、actual mount 与 persona overlay 共用同一观测来源；当前目标团队只推荐 `standard` 作为 required 值。

若将来要支持 `absent` / `complete` 作为 required 值，必须先有独立裁决与兼容矩阵，不能复用现有否定值来表达。

出处：docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:763-778, docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:444
被取代：无
覆盖：72#216

### G.41 宿主 MCP 配置契约：保留 legacy 单 server，`mcpServers` 为规范输入

**当前裁决**：宿主配置同时接受 legacy `mcpServer`（单服务器，可为 null）与规范输入 `mcpServers`（0..N），legacy 字段保留不删，`mcpServers` 是新建配置的唯一规范形态。

保留 legacy 不等于保留两套语义：旧字段在配置边界被归一化成规范形态，之后全链路只有一套输入。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:185-204, docs/plans/finished/multi-mcp-quick-fix-plan.md:244-251
被取代：无
覆盖：81#49

### G.42 MCP 供给归一化只在配置边界做一次

**当前裁决**：MCP 供给在 host config boundary 一次性归一化：有 `mcpServers` 就用它；否则 `mcpServer` 对象包成单元素数组；`mcpServer: null` 与两者都缺省都归一化为空数组。

归一化只做一次；下游任何读取点不得再各自解释两套字段，否则同一份配置会在不同路径上得到不同 server 集合。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:206-222
被取代：无
覆盖：81#53

### G.43 双字段并存是配置歧义，fail closed

**当前裁决**：`mcpServers` 与非 null `mcpServer` 同时存在即配置歧义，fail closed 并给出 `TEAM_PLUGIN_CONFIG_INVALID`（ambiguous MCP configuration），不得建立「谁覆盖谁」的隐式 precedence。

理由是任何第二套 precedence 都会让同一份配置在不同读取点得到不同的服务器集合；歧义必须在配置校验阶段结案，不留给运行期猜。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:224-231
被取代：无
覆盖：81#55, 81#57

### G.44 `mcpServers` 的字段形状与校验

**当前裁决**：`mcpServers` 必须是数组；每项必须是 `{name: string, port: number|null}`；`name` 非空且在同一配置内唯一；`port` 不要求唯一；空数组合法并明确表示无 MCP。

同一配置内 name 必须唯一，因为 serverName 同时是 MCP 工具命名空间与权限词汇的身份，重名会让两个不同的执行目标共用同一个身份。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:233-242
被取代：无
覆盖：81#59, 81#60

### G.45 同一配置内重名 server 在校验阶段拒绝

**当前裁决**：同一 `mcpServers` 列表里出现同名 server 是配置错误，在 host config validation 阶段 fail closed，不得靠「后者覆盖前者」或「两个都挂」处理。

policy identity 与 tool namespace identity 都是 serverName；同名并存会产生不可判定的策略与工具目标，因此拒绝是唯一的确定结局。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:956-973
被取代：无
覆盖：81#265, 81#266, 81#267, 81#269

### G.46 legacy 单 server 归一化为单元素集且行为不变

**当前裁决**：legacy 单 server 配置归一化为 `configured={A}`，其行为与旧配置逐项相同，不因引入多服务器输入而改变。

legacy 兼容的判据是「零行为差异」；需要保持的回归用例是旧配置照常挂载同一个 server，而不是新路径上的近似等价。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:910-926
被取代：无
覆盖：81#253

### G.47 边界收敛次序：先撤后挂，失败只回滚本轮新增

**当前裁决**：一次边界收敛的次序是先卸下不在目标集里的已挂服务器，再逐个挂载新增服务器并记入本轮 temporary 集；任一新增失败只回滚本轮新增，不恢复刚刚因 deny 撤下的服务器；全部成功后才把本轮新增提交进 state。

反之先挂后撤时，若 B 启动失败，已被新 policy deny 的 A 会继续暴露；因此撤销不再允许的能力优先于新增，这是安全次序而不是效率取舍。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:392-404, docs/plans/finished/multi-mcp-quick-fix-plan.md:414-425
被取代：无
覆盖：81#108, 81#114, 81#115

### G.48 MCP 激活失败的事务性

**当前裁决**：MCP 激活失败是事务性的：setup/boundary 整体失败，本轮新建的挂载全部回滚，不留 partial 挂载集；策略已 deny 的服务器即使新目标激活失败也必须保持移除，该 request 不执行。

「已 deny 者必须移除」与「本轮新增不成 partial」是同一次失败下的两条并行义务，前者优先：不得为了保持挂载集完整而让已撤销的能力继续暴露。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:1024-1041, docs/plans/finished/multi-mcp-quick-fix-plan.md:1043-1057
被取代：无
覆盖：81#289, 81#293

### G.49 `port=null` 的作用域限于被选中的 server

**当前裁决**：配置残缺的作用域限于被策略选中的服务器：未被选中的服务器即便 `port=null` 也不得让 setup 失败；被选中的服务器 `port=null` 时 setup/boundary fail closed，且错误必须点名该服务器。

一个未被使用的坏 server 不得阻断所有成员；反过来，被真正选中的服务器缺少可用端口时也不能被静默跳过。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:1061-1089
被取代：无
覆盖：81#300, 81#303, 81#304

### G.50 MCP 供给清单不进 TeamDomain 耐久存储

**当前裁决**：`mcpServers` 供给清单是宿主配置而不是 Team 领域数据：它不进 TeamDomain 耐久存储，也不引起 schema 或 contracts 版本变更。

存储边界的判据是「谁拥有这份事实」：供给清单的权威在宿主配置面，Team 侧只有由策略与耐久决策派生出的挂载结论。

出处：docs/plans/finished/multi-mcp-quick-fix-plan.md:1301-1311
被取代：无
覆盖：81#375

### G.51 static 模板条目只认精确服务器名，`*` 只属于耐久治理层

**当前裁决**：static 模板条目只认精确服务器名，`*` 只存在于耐久 MCP facet / 治理单元并表示治理层的通配；两层不得互相解释，治理解释不得回填成 static 授予来源。

因此在 static 层写 `items: ["*"]` 不表示「允许所有 MCP」，它只是按精确成员关系找不到任何服务器的字面名。

出处：docs/plans/finished/pr16-multi-mcp-bounded-followup.md:208-227
被取代：无
覆盖：82#72

### G.52 legacy 模板不施加 static MCP 门

**当前裁决**：legacy 模板（`capabilities` 整块缺席）不施加 static 模板 MCP 门；模板侧初始授予为空只表示没有模板层授予，挂载与否完全由耐久 MCP 决策单独决定，不做模板侧求交。

按「无模板授予即不挂」读，会在 legacy 模式下错误地把所有 MCP 关掉；selective 模板则相反，`capabilities.mcp` 参与 static 过滤，两种模式的挂载判据不同。

出处：docs/plans/finished/pr16-multi-mcp-bounded-followup.md:273-301, docs/plans/finished/pr16-multi-mcp-bounded-followup.md:313-318
被取代：无
覆盖：82#90

### G.53 legacy 模式的 MCP 挂载判据
legacy 模式下蓝图不施加 static template MCP 门：`capabilities` 整块缺席时，一个 MCP 服务器是否挂载只由耐久 MCP 策略视图决定。

该形态是既有兼容行为，求交里没有模板侧那一半参与，因此不得把 selective 模式的两条件判据套到 legacy 上。

出处：docs/plans/finished/pr16-multi-mcp-bounded-followup.md:295-300

被取代：无

覆盖：82#97

### G.54 动态来源的隔离与签发权威
动态来源在被发现时一律记为 UNKNOWN / NOT_VERIFIED 并禁止执行；只有既有授权配置权威可以签发不可变的来源准入记录，Family、Registry 与 Kernel 都不得自行提升来源状态。

准入记录只是来源准入证据，不替代每次调用自己的授权链。

出处：docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md:228

被取代：无

覆盖：187#52

### G.55 准入记录的绑定字段与凭据禁则
每条动态来源准入记录必须绑定来源 id/digest、服务器/端点或包身份、Provider digest、native names、Scope/Profile、contract 版本、允许的 capability 集合、审批主体与时间、依据证据 digest、有效期/策略代际、记录版本与撤销状态，且不得写入明文凭据。

缺任一绑定字段的记录视为未签发，不得作为放行依据。

出处：docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md:230

被取代：无

覆盖：187#53

### G.56 动态来源的晋级、失效与撤销顺序
动态来源的晋级顺序固定为：发现并隔离 → 核验来源/契约/Provider/Host seam → 由授权配置权威签发记录 → Registry 校验 digest 并产出只读候选视图 → 每次执行仍走原授权链；来源、Provider、Scope、Profile、contract 或 Host pin 变化时旧记录不自动沿用，必须使缓存与 Registry 视图失效并重新验证。

撤销顺序固定为：阻断新 dispatch 并标记来源撤销 → 递增相关 generation/revocation epoch → 使旧缓存、Binding 与未消费 Grant 失效 → 按 Provider 能力 drain/cancel 在途调用 → 确认真实终态或记录 UNCERTAIN；重新启用必须有新版本记录，Family 不得自行提升、延期、复制或撤销准入。

出处：docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md:232, :234

被取代：无

覆盖：187#54

### G.57 MCP 失联的两级恢复所有权
MCP 的短掉线由上游 supervisor 在自身重连预算内自恢复，本仓在该窗口内不重建 fiber、不判定失联；只有上游明确 exhausted 且公开工具面撤销构成 confirmed loss 之后，才由本仓接管。

接管顺序固定为 BLOCK 必需工作 → 退役 exhausted supervisor → 进入插件 cooldown → 后续边界重新 materialize；在上游自愈窗口内先行接管属于越权。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:14-20, :300-326

被取代：无

覆盖：85#5, 85#101, 85#102

### G.58 MCP 失联状态机与同一请求边界的 fail-closed
MCP 失联按 mounted → reconnect grace → confirmed loss → unreachable → BLOCK → 退役 exhausted fiber → cooldown → remount 单向推进；confirmed loss 在当前请求边界内就把 required MCP 判为 BLOCKED，同一 boundary 内不得因 reconcile 重新挂载把故障洗掉。

grace 耗尽前不得跳过中间态直接判死；cooldown 在同一 boundary 内阻止 remount，重挂只发生在后续边界。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:16-20, :328-365, :619-638

被取代：无

覆盖：85#6, 85#95

### G.59 readiness 不得以 fiber 存在为据
MCP readiness 不得以 fiber 存在或 fiber 槽位仍在为证据；fiber 存在只证明曾经 materialize 且尚未被主动 dispose，不证明 connection generation 仍 connected，stale positive 期间 required gate 不得据此放行。

readiness 只能由该 Agent 公开工具面上的能力见证判定；这是公开 seam 的观测上限，不是可由内部状态读取绕开的缺口。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:74-88, :90-108

被取代：无

覆盖：85#18, 85#21, 85#27

### G.60 能力见证书的观察对象
MCP 能力见证的观察对象是该 Agent public tool surface 上 `mcp__<serverName>__*` 的名字集合，经 `ctx.tools.schemas` 这一公开读面取得，不得读取 ToolRuntime 私有 map、fiber 内部字段或 upstream 私有实现。

名字集合为空只说明当前公开面没有该服务器的工具，是否构成 confirmed loss 由见证门与有意移除标记共同裁定。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:159-182, :447-467

被取代：无

覆盖：85#55

### G.61 能力面见证的命名层级与禁用名
检测对象是上游 supervisor 确认不可恢复后模型可见的 MCP capability surface 是否仍在；它是 capability-level witness 而不是 transport-level truth，因此不得命名为 transportConnected、socketAlive 或 connectionLiveness，可用名为 publicToolSurfacePresent、confirmedCapabilityLoss、mcpOperationalWitness。

该判词只描述能力面是否在场，不得被读成连接存活证明。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:188-210

被取代：无

覆盖：85#58, 85#60, 85#65

### G.62 能力面见证的四条并列判据
见证体系只报能力面事实，并同时守四条：只报 capability witness 不报 transport liveness；grace 窗口内允许 readiness 判为 reachable；confirmed loss 必须回收 exhausted fiber；主动移除不得报成 runtime loss。

四条缺一即会把观测上限读成故障，或把有意卸载读成事故。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:188-210, :212-239, :241-276, :278-294

被取代：无

覆盖：85#57

### G.63 grace 窗口内的乐观可用性是须披露的观测上限
在 grace 窗口内允许 readiness 判为 reachable，这是公开 seam 的观测上限而非实现缺陷，必须被接受并在对外表述中如实披露。

重连 backoff 的累计值不是 wall-clock 上界，不得据此承诺“必然数秒内检出”。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:39, :212-239

被取代：无

覆盖：85#66, 85#73, 85#75

### G.64 confirmed loss 后的回收义务
confirmed loss 后必须同时完成回收：dispose 旧 exhausted fiber、删除 fiber 槽位、把 materialization 标为 failed 并启动插件 cooldown；否则上游不再重试而插件因槽位仍在也不重挂，该服务器成为永久死槽。

只把 readiness 改成 unreachable 不算完成回收。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:241-276

被取代：无

覆盖：85#76, 85#77

### G.65 有意移除与 runtime loss 的区分
policy deny、team teardown、agent close 与正常 reconcile dispose 属有意移除，必须标记为 intentional removal，不得产生 capabilityLost、mount-failed 或 runtime-loss 遥测；policy allow → deny 只产生 policy-driven unmount。

以下三种情形同样不得产生 runtime-loss 遥测：正在 closing、该服务器已被标为有意移除、该服务器已不在当前 policy target set。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:278-294, :547-588

被取代：无

覆盖：85#87, 85#155, 85#161, 85#165

### G.66 零工具服务器的见证门
只有曾观测到至少一个该服务器工具（everToolBearing）时，整个 server-qualified 工具面消失才可以被判为 confirmed loss；成功挂载后就是零工具的服务器，其 live-disconnect 判断显式降级为 observation unavailable / unknown，不得把零工具解释成 transport dead。

支持 resource-only MCP 需要独立的 readiness strategy，不在本条内靠猜测扩展。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:469-495

被取代：无

覆盖：85#134, 85#140, 85#141

### G.67 MCP readiness 的四态判定表
MCP readiness 按四支判定：无成功 fiber 或当前 materialization 失败时沿用现有状态；有 fiber、有见证且工具面非空为 reachable；有 fiber、有见证、工具面为空、非有意移除且服务器仍在 policy target set 时为 unreachable，reason 为 `MCP_PUBLIC_TOOL_SURFACE_WITHDRAWN`；有 fiber 但无见证为 unknown。

unreachable 只在 readiness 三态域内使用，不得借用准入四态的词汇；无见证时不得伪造该判词。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:519-543

被取代：无

覆盖：85#143, 85#146

### G.68 generic readiness 域的三态与 adapter 分层
readiness domain 只认 unknown / reachable / unreachable 三态，`ctx.tools` 的细节留在插件 adapter 内，generic readiness domain 不得直接依赖 DSH ToolRuntime；插件自有 reason code 不得伪装成 upstream error code。

fiber 槽位、工具名前缀与 Cordis scope 都不得泄漏进 generic domain types。

出处：docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md:642-682

被取代：无

覆盖：85#182, 85#185, 85#189, 85#192

### G.69 builtinToolDeny 遮蔽的是继承工具
`builtinToolDeny` 的作用面是继承来的工具：被列出的继承工具从该 Agent 的模型可见面上消失（遮蔽），未列出的 base 工具不受影响，团队工具不受该禁表影响——团队工具只能由 `capabilities.teamTools` 的声明移除。

遮蔽（模型看不到）与判定面的拒绝执行不是一回事：本禁表命中的继承工具不在该 Agent 的模型可见面上，而判定面的拒绝以工具仍然可见为前提，两者不可互换。

出处：docs/plans/finished/0.1.1-alpha.1-minimal-capability-wiring-plan.md:647-658

被取代：无

覆盖：31#181, 31#182

### G.70 team_list_pending_control 的可选 limit 契约
`team_list_pending_control` 的可选参数 `limit` 是整数 1..100，缺省 50；越界或非整数按参数错误拒绝，不静默截断。

完成报告里出现过的 1..50 是错值，不构成第二版契约。

出处：docs/plans/finished/pr20-c1-final-closure-task.md:599-604, :609

被取代：无

覆盖：83#168, 83#171

### G.71 工具 Schema 无文件或网络参数不等于无 I/O
工具 Schema 中没有文件或网络参数不等于该工具没有 I/O；`present` / `skill` / `goal` 一类工具按实际 tool/service 轨迹归类为受控 FS 或具名 trusted-host delegation，无 I/O 声明的工具必须给出实际轨迹分类，缺分类按 UNKNOWN 不放行。

调用授权仍走 Alpha.4；不得因模型面“无文件参数”就假设工具没有读取用户文件。

出处：docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:248-251

被取代：无

覆盖：110#76

### G.72 `06` C4 的「作用效果」落到哪条 lane
**当前裁决**：`06` C4 把作用效果写成 `{read, write, web, none}`，这里的 `web` 就是 `io.network` 车道，`none` 是该条目不登记任何车道；四属性的完整对照表在 `docs/design/21-blueprint-language.md` 的 G.10，本卷不复述，只固定 lane 一侧的读法。
因此 `06` C4 与 `21` §2.9 之间不存在第二套词汇：`read` / `write` / `web` 三值与三条 lane 一一对应，`none` 是缺席而不是第四值；把 `none` 读成「登记了一个空车道」会让 `memberIoCeilings` 的「没有行 = 没有天花板、绝不合成 `read: all`」失去意义（`blueprint-v4.ts:83-85`）。
出处：docs/design/06-core-design-specification.md（C4）；`packages/domain/blueprint/src/blueprint-v4.ts:105`
被取代：无（`06` 2026-12-10 首次落库即按本表读）
覆盖：—（本条目由 `06` 落库轮新增，不来自历史段落）
