# 24 蓝图权限的加载期算式：从 L1 声明到每成员有效天花板

> 本篇承载 `04-decision-register.md` 的 6 条当前裁决：T3 #20 / #25、T4 #3 / #11 / #12；第 230 轮补入 1 条：T3 #11。按加载期算式重排；逐主题台账是 04 的对应 T 行。本篇是算式卷：L0–L4 的层模型在 `23-permission-layers.md`，单次调用判定在 `25-single-call-permission.md`。
> 锚点基线：2026-12-09 当前树（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径）。本文的代码与 `docs/` 历史文档锚点写的是当前树上亲自回读的**行区间**：左端取论断所在注释或函数的首行，右端取论断结束处；一个区间圈住论断，不声称每个区间只服务一个命题。跨文件引用写全相对路径，不加 `./`。
>
> 责任边界：本文只写**加载期**——一份蓝图文档从被解析到"每个成员此刻能拿到什么权限形状"的算式。单次工具调用的判定式（L3 判定 + L2 覆写 + 效果合法性）不在此展开，按 `CANON.md:137-139` 的边界矩阵留给 25；L0–L4 每层"能表达什么、谁写、谁读"留给 23；I/O 上界（`memberIoCeilings`、`toolBindings`）只在与权限面**区分**时出现，其编译属于 22/27。
>
> 记号：`【设计空白】` = 设计侧没有给出裁决；`【实现空白】` = 设计有裁决、代码未实现或未接线；`【示例增补】` = 本文算例里为演示而加、**真实文档没有**的内容。

## 0 结论先行

1. 加载期真正发生的只有四件事：**按代解析并校验**一份文档、**定位**被绑定模板、把该模板的 `capabilities.permissions` **编译成两种运行期工件**、把两份 L0 文档**编译成运行期信封**（但不拿它裁剪 L1 规则）。`permissionMutationEnvelope` 与 `teamHardEnvelope` 在加载期只做**形状校验**，不做规则裁剪：`## 23. Explicit non-goals` 明确把 `automatic mutation clipping` 与 `per-template/per-member Team Hard envelope` 列为非目标（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1034-1045`）。
2. 权限面**没有 preset 叠加**这一层：宿主 preset 提供的是"哪些工具存在"（工具面），不提供任何权限规则；权限规则的唯一声明者是模板的 `capabilities.permissions`（`packages/domain/blueprint/src/types.ts:149-159`）。"preset 与蓝图同名 key 的合并方向"在 I/O 面有可读答案（蓝图为减法方），在权限面**没有合并函数**，因此这一条是 `【设计空白】`（见 §3.5）。
3. 编译出两种**不可互换**的工件：决策器用的 `PermissionStaticLayerFacts`（三车道 + `exact|subtree|any`）与准入内核用的 `ToolPolicyDocument`（效果类 + `maximumEffect`）。前者是**判定表**，后者是**效果上界表**；把两者当成"同一张表的两种写法"会立刻读错语义（§1.2、§3.4）。
4. 成员的"有效天花板"不是单个标量，而是两个平面的两个答案：**审批面** `grantCeiling`（无匹配规则 = 恒等，不收窄）与**扩展面** `expansionCeiling`（无匹配规则 = `no-authority`，零授权）（审批面 `packages/runtime/governance/authority-ceiling.ts:566-575`；扩展面同文件 `:395-426`；两平面的语义函数在 `packages/domain/authority-envelope/src/authority-envelope.ts:494-538`）。把两个平面折成一个 `min()` 被设计文本明确禁止（`alpha4-permission-governance-spec.md:1070`）。
5. 每一步都只能**收窄**或**原样搬运**，没有任何加载期步骤能扩大权限：解析只接受已声明内容；preset 只提供工具面；模板定位只决定"读哪一份"；编译的一侧是 1:1 搬运、另一侧允许收紧并在无法表达时**拒绝**；L0 只在"上升"这一侧夹逼（§2.6 的逐步表）。

## 1 输入与产物：四种工件

### 1.1 层名固定，不得自创

本文只用 `CANON.md:121-135` 的层名：**L0 租户硬界**（`teamHardEnvelope`）、**L1 蓝图声明权限**（`capabilities.permissions`）、**L2 运行时耐久变更**（`permission_overlays`）、**L3 单次调用判定**、**L4 执行面**。加载期算式跨 L0 与 L1，产出物供 L3 读取；它不写 L2、不碰 L4。

### 1.2 工件甲：`TemplatePermissionPolicy`（声明形状）

这是 L1 的**唯一**权限形状，挂在模板的 `capabilities` 下，是可选字段；缺席 = "没有任何参数级权限语义"（legacy 行为，逐字节不变，`packages/domain/blueprint/src/types.ts:145-159`）。

- 字段闭合为 `default allow ask deny`（`packages/domain/blueprint/src/schema.ts:511`）；规则字段闭合为 `tool resource`（`schema.ts:514`）。
- `default` 必须是 `ask` 或 `deny`，闭合表是 `PERMISSION_POLICY_DEFAULTS = ['ask', 'deny']`（`schema.ts:498`）。
- `tool` 是封闭七值 `read read_image write edit lsp bash pwsh`（`schema.ts:483`），资源种类是封闭三值 `exact subtree any`（`schema.ts:508`）。
- 归一化是确定性的：三车道保持**声明顺序**、**重复规则合法且保留**、不做跨车道搬运、`exact.path` 只做 trim（`types.ts:113-122`；`packages/domain/blueprint/src/validate.ts:1053-1067`、`:1087-1100`）。

形状（逐字取自上列声明）：

```ts
interface TemplatePermissionPolicy {
  readonly default: 'ask' | 'deny'
  readonly allow: readonly PermissionRule[]
  readonly ask: readonly PermissionRule[]
  readonly deny: readonly PermissionRule[]
}
type PermissionRule = { tool: PermissionTool; resource: PermissionResource }
type PermissionResource =
  | { kind: 'exact'; path: string }
  | { kind: 'subtree'; path: string }
  | { kind: 'any' }
```

### 1.3 工件乙：`PermissionStaticLayerFacts`（决策器可比的静态层）

决策侧（治理服务的静态事实读取）把工件甲编译成这个形状：`{ layers: [{ label?, default, rules }] }`，每条规则是 `{ operationClass, matcher, effect }`，其中 `effect` 是三值效果、`matcher` 允许 `exact|subtree|fingerprint|any`（`packages/runtime/governance/permission-mutation.ts:751-758`）。

三件事决定了它的语义，且都写在类型注释里：

- `layers` 按**优先级升序**排列，`[blueprint?, template?]`，最后一条赢（`permission-mutation.ts:768-784`）。
- 三种状态**互不冒充**：`undefined` = UNKNOWN；`layers: []` = DECLARED-NONE（可判定，等价于故障关闭的 `deny` 兜底）；非空 = 已声明（`permission-mutation.ts:772-780`）。
- 上限：每层最多 256 条规则、最多 4 层（`permission-mutation.ts:786-790`、`:821-823`）。

### 1.4 工件丙：`ToolPolicyDocument`（准入内核的效果上界表）

准入内核读取的是另一种文档：`{ rules: [{ realmId, effectKind, matcher, maximumEffect }] }`（`packages/domain/tool-governance/src/planes.ts:56-66`）。`effectKind` 来自封闭七值 `tool-invoke read write list meta connect domain-ref`（`packages/domain/tool-governance/src/effects.ts:42-43`），`maximumEffect` 复用 Alpha.4 的权威效果阶梯（`planes.ts:49-50`）。

它**不是**"规则 → 允许/询问/拒绝"的判定表：它给的是"某个效果类在某个 resource 上，最多能被允许到哪一档"。默认关闭由 `coversEffect`（"有没有任何投影规则覆盖这个效果"）承担，没覆盖即拒绝（`packages/runtime/tool-admission/admission-kernel.ts:788-789`、`:1046-1053`）。

### 1.5 工件丁：`AuthorityEnvelope`（L0 的运行期形态）

L0 的两份文档共享一套语法：作者侧是 `{ operationClass, matcher, maximumEffect }`，`matcher` 为 `exact|subtree`（文件类，带 `path`）或 `fingerprint`（外壳类，带规范化指纹），**没有 `any`**（`packages/domain/blueprint/src/types.ts:311-344`）。运行期形态把 `path`/`fingerprint` 折叠成 `resource`，且这次折叠在全仓只发生一次（折叠语义 `packages/domain/authority-envelope/src/authority-envelope.ts:228-243`；唯一折叠点 `packages/runtime/src/plugin/permission-plane.ts:557-588`）。

加载期对它的工作只有：闭合字段校验（`packages/domain/blueprint/src/schema.ts:259-300`）、以及把路径在**目标成员的工作区**规范化成键、指纹**逐字**搬运（`permission-plane.ts:557-588`）。不做裁剪（§2.5）。

## 2 逐步算式

### 2.0 总表

| 步 | 输入 | 操作 | 输出 | 失败码/判定 | 能扩大吗 |
| --- | --- | --- | --- | --- | --- |
| 1 声明解析 | YAML/`!!js` 值 | 按代派发、闭合表校验、归一化 | 工件甲 | `MALFORMED_DTO` / `SCHEMA_VERSION_MISMATCH` | 不能 |
| 2 preset 叠加 | 宿主 preset 声明行、工件甲 | 取工具面；不合并权限规则 | 工具面 + 工件甲（原样） | 工具面不可得 → 拒绝启动该成员 | 不能 |
| 3 模板定位/继承 | TeamSession 绑定快照、成员持久行 | 定位 Leader/Member 模板 | 被绑定模板对象 | `capability-template-unresolved` | 不能 |
| 4 编译 | 工件甲 + 成员 cwd + 角色 | 两条编译器各出一份 | 工件乙 + 工件丙 | `IO_POLICY_UNSUPPORTED` 等 | 只能收紧 |
| 5 L0 读取 | 工件丁（两份文档） | 校验 + 规范化，不裁剪 | 运行期信封（审批/扩展用） | `MALFORMED_ENVELOPE` / `unavailable` | 只收窄 |
| 6 有效天花板 | 工件乙/丙 + 工件丁 | 逐平面求值 | 两平面答案（见 §2.6） | `undetermined` 吸收 | 只收窄 |

### 2.1 步骤 1：L1 声明解析

**输入**：一份完整蓝图文档的值（已通过 lossless-JSON 断言与版本门，`validate.ts:1305-1331`）。

**操作**：`validateTemplateCapabilities`（`validate.ts:963`）从模板的 `capabilities` 记录里 `takeRecord(record, 'permissions', path)`（`validate.ts:1041`），交给 `validatePermissionPolicy`（`validate.ts:1070`）：断言普通记录、禁止未知字段、要求 `default` 存在且落在 `['ask','deny']`、要求三车道都是数组、逐条走 `validatePermissionRule`（`validate.ts:1076-1105`、`:1150-1218`）。

**输出**：工件甲；若 `capabilities.permissions` 缺席，输出 `undefined`（不是空策略），下游根本不会安装权限监听器（`packages/runtime/src/plugin/vnext/agent-bindings.mjs:206-208`、`:1718-1722`）。

**失败判定与码**：全部是 `MALFORMED_DTO` + `path` 明细（如 `…permissions.default`、`…permissions.allow[2].resource.kind`），`validate.ts:1082`、`:1184`、`:1199`、`:1212`。版本不在 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3,4,5]`（`schema.ts:95`）时在更早的派发门就抛 `SCHEMA_VERSION_MISMATCH`（`validate.ts:1322-1331`）。

**能扩大吗**：不能。这一步只做"接受已声明内容 + 拒绝其它一切"；没有任何默认值补全，也没有从别处继承权限。

### 2.2 步骤 2：preset 叠加（工具面，不是权限面）

**输入**：宿主侧的 preset 声明行（本插件随包 ship 的两行，row id 为 `preset-team-standard` / `preset-team-cordis`，`docs/TEAM-PRESETS.md:31-32`、`:1`）与工件甲。

**操作**：preset 决定**哪些工具存在**：它的子行（`tool-bash`、`tool-pwsh`、`tool-fs`、`tool-fs-search`、`tool-jobs`…）构成"该 preset 下成员全部可用工具的宿主侧来源"（`docs/TEAM-PRESETS.md:39-44`）。治理单位是 preset 声明行而不是会话（`docs/plans/memo/alpha5-tool-io-governance/ADR-alpha5-tool-io-governance.md:16`、`dev/agent-workflow/evidence/dsh-020rc2-upgrade/05-preset-seam-migration.md:31-33`）。Team 侧对工具面只有两种合法动作：**减法**（`deny` / allow-list）与**重定向**（把原生模块挂到 realm 内的受限 provider）；没有"加法"路径能造出宿主不认识的能力（`packages/tools/src/tool-selector.ts:9-13`、`packages/runtime/team-services/src/mount.ts:87-99`）。

权限规则在这个步骤**不参与任何合并**：`agent-setup/preset` 模块只承载 persona 与 preset 基底事实（`packages/runtime/agent-setup/preset/index.ts:14-47`），不读、不写 `capabilities.permissions`。

**裁决依据（这一步在权限面为什么不存在）**：代码事实是 preset 模块的整个导出面只有 persona 与基底事实、没有任何 `permissions` 读取（同上 `:14-47`），而 L1 的唯一声明点是模板的 `capabilities.permissions`（`packages/domain/blueprint/src/types.ts:149-159`）；设计侧把加载期的权限计算限定为"编译 L1 + 校验 L0"，并把 `automatic mutation clipping` 与 `per-template/per-member Team Hard envelope` 明确列为非目标（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1044-1045`）。因此这一步的"不存在"是**代码事实 + 设计非目标**的联合结论，不是"没有检索到"。

**输出**：工具面（成员的"世界里存在哪些工具"）+ 原样的工件甲。

**失败判定**：`builtinToolDeny` 里的名字必须落在将要运行该队的 profile 的可拒绝面（全局工具 + 该 agent 继承的 preset 工具）上；探测不可用时非空名单被拒 `TOOL_DENY_SURFACE_UNAVAILABLE`，未知名被拒 `TOOL_DENY_UNKNOWN_NAME`（`.agents/skills/team-blueprint-authoring/SKILL.md:96-103`）。这是**工具面**的失败，不是权限规则的失败。

**能扩大吗**：不能。preset 只"提供存在性"，Team 侧只能做减法与重定向；`deny` 必须先于 mount（`packages/runtime/team-services/src/mount.ts:105-112`）。

### 2.3 步骤 3：成员模板继承

**输入**：TeamSession 的**绑定快照**（durable 行 → 绑定修订 → 解析后的 `TeamBlueprint`），以及成员实例的持久行（`templateId`）。

**操作**：`locateTemplate` 先按所属 team root 解析绑定蓝图（`packages/runtime/src/plugin/vnext/template-binding.mjs:100-130`），再分派：根会话就是 Leader，直接取 `blueprint.leader`；成员则按**持久行**的 `templateId` 找 `blueprint.members` 里的模板（`template-binding.mjs:157-230`）。fresh-create 窗口允许 `templateIdHint` 桥接，冷恢复/请求边界没有持久行则**故障关闭**，不降级（`template-binding.mjs:200-230`）。

**输出**：被绑定的模板对象本身（不是静态能力投影——权限策略要直接从这个对象上读，投影故意不带 `permissions`，`template-binding.mjs:216-227`）。

**失败判定**：抛 `capability-template-unresolved`，`reason` 为 `blueprint-unavailable` / `leader-missing` / `template-id-missing` / `template-not-found` 之一（`template-binding.mjs:157-200`、`:230-250`）。解析失败回滚未发布的 agent，绝不让一个"权限模板"以 legacy 全量工具目录启动（同文件 `:134-155` 的注释）。

**能扩大吗**：不能。这一步只回答"读哪一份声明"，不解释声明内容。

### 2.4 步骤 4：编译成运行时规则

**输入**：工件甲（该成员的 `TemplatePermissionPolicy`）、该成员的工作区 `cwd`、注入的 `canonicalize(path, cwd)` 与布局 seam（`permission-plane.ts:697`、`:707`），以及投影侧的 `realmId` / `definitionOwnerAuthority` / `sourceVersion`（`admission-kernel.ts:721-777`）。

这里有**两条互不替代**的编译路径，喂给两个不同的消费者。

#### 2.4.1 路径 A：工件甲 → 工件乙（判定表）

`buildStaticFacts`（`packages/runtime/src/plugin/permission-plane.ts:697-719`）按 `allow → ask → deny` 的车道顺序遍历（车道内保持声明顺序），逐条映射：

- `resource.kind === 'any'` → `{ operationClass: rule.tool, matcher: { kind: 'any' }, effect: lane }`（`permission-plane.ts:703-705`）。
- 其它 → 先在**该成员的工作区**用注入的 `canonicalize(path, cwd)` 取规范化键；键为空即抛错（"provider 没有为这个路径给出规范化键"，`permission-plane.ts:707-712`），然后 `{ kind: rule.resource.kind, resource: key }`（`:713`）。
- 整份输出包成 `parsePermissionStaticLayerFacts({ layers: [{ label: templateId, default, rules }] })`（`permission-plane.ts:716-719`）。
- 策略缺席 → `DECLARED_NONE`（`layers: []`），**零 fs 调用**（`permission-plane.ts:482`、`:697-700`；同一纪律在 `packages/runtime/src/plugin/host.ts:379`、`:2393` 有独立记述）。

注意：生产读取器只为**一个**模板产出一层，`label` 就是 `templateId`；`blueprint` 槽没有生产填充者（见 §5 的 `【实现空白】` 第 3 条）。

#### 2.4.2 路径 B：工件甲 → 工件丙（效果上界表）

`deriveTeamPolicyAuthority`（`packages/runtime/tool-admission/admission-kernel.ts:818-1056`）是这条路径，它的规则映射是**按资源种类分叉的**：

| 输入规则 | 产出的条目 | 锚点 |
| --- | --- | --- |
| `any` + 文件类 + `deny` 车道 | 拒绝：PR0 家族没有资源级 catch-all，部分投影会削弱 deny | `admission-kernel.ts:934-938` |
| `any` + 外壳类 + `allow` + 成员 | 拒绝：成员语法不接受外壳 allow | `admission-kernel.ts:940-942` |
| `any` + 外壳类 + `allow` + Leader | `leader-exec-gate`（读时再判 token），或降为 `ask` | `admission-kernel.ts:944-951` |
| `any` + 其它情况 | 只产一条 `tool-invoke` 臂，matcher 为 `<realm>|tool:<tool>` | `admission-kernel.ts:906`、`:954-957` |
| `exact` / `subtree` + 外壳类 | 拒绝：外壳只有整工具 `any` | `admission-kernel.ts:963-965` |
| `exact` / `subtree` + 文件类 | matcher 为 `<realm>|<规范化键>`，按 `RESOURCE_EFFECT_KINDS` 展开效果类 | `admission-kernel.ts:983-1000`、`:703-708` |

`RESOURCE_EFFECT_KINDS` 的映射是：`read → read|meta|list`、`read_image → read|meta`、`write → write|meta`、`edit → write|meta`；`lsp` 没有资源效果映射，只投影 `tool-invoke` 臂并留下 disclosed note（`admission-kernel.ts:703-708`、`:988-994`）。

**允许收紧、不允许发明**的两处显式规则：

- 文件类的整工具 `allow`（`any`）只投影 `tool-invoke` 臂，资源级效果落回"无授权 ⇒ Ask"，注释写明这比声明**更紧**，且必须披露（`admission-kernel.ts:954-957`）。
- `allow` 车道的路径规范化失败 → **跳过该规则**并记 note（"一个定位不到的路径绝不产生一个被发明出来的 allow"）；`ask` / `deny` 车道同样失败 → **拒绝整份投影**（"丢掉它就是把权限放宽"）（`admission-kernel.ts:976-981`）。

**输出**：`{ templateDefault, buildDocument(), denySources(), notes, coversEffect }`（结果对象 `admission-kernel.ts:1032-1055`；类型 `:780-790`）。`denySources()` 的 `sourceRef` 形如 `<templateId>#deny[<i>]`（`admission-kernel.ts:1042`）。

**失败判定**：`TOOL_BINDING_UNVERIFIED`（形状/角色/未规范化规则/缺 containment seam）、`IO_POLICY_UNSUPPORTED`（无法投影的 deny、或 `lsp` 资源级 deny）、`projection-document-rejected`（投影出的文档过不了冻结解析器，属 bug 态）（`admission-kernel.ts:821-843`、`:911-935`、`:1004-1006`、`:1026-1030`）。

**能扩大吗**：不能。这一路径要么 1:1 映射、要么收紧（并披露）、要么拒绝；没有任何"补一条 allow"的分支。

### 2.5 步骤 5：L0 硬界裁剪——加载期只校验、不裁剪

**输入**：蓝图顶层的 `permissionMutationEnvelope`（Leader 扩展上界）与 `teamHardEnvelope`（Human User 硬上界）（`packages/domain/blueprint/src/types.ts:476`、`:496`）。

**操作**（加载期）：闭合字段校验（`schema.ts:259-300`）；读取时把文件匹配器在目标成员工作区规范化、指纹逐字搬运（`permission-plane.ts:557-588`）；`permissionMutationEnvelope` 侧则把 `absent` 与 `{ rules: [] }` 折叠成同一个 `NO_ENVELOPE`（`permission-plane.ts:734`），其状态读取器只产出 `declared` / `unavailable` 两态（`:821-832`）——**三分只属于 `teamHardEnvelope`**：缺席报 `absent`、在场但空报 `declared` 的空文档、读失败或绑定漂移报 `unavailable`（`:741-761`、`:753-761` 的注释）。

**输出**：运行期信封，交给治理车道的 `staticLayers` / `permissionEnvelope` 与权威事实的三态孪生 `permissionEnvelopeState`（`permission-plane.ts:800-806`、`:808-814`、`:816-832`），以及审批面的天花板读取器 `createAuthorityCeilingReader`（同文件 `:1003`）。

**关键事实：它不裁剪 L1。** 三条独立证据：

1. 工件丙的投影输入里根本没有信封字段：`TemplatePolicyProjectionInput` 的字段清单从 `permissionPolicy` 到 `knownEffectClasses`，无 `envelope`（`admission-kernel.ts:721-777`）。
2. 工件乙的构建只读 `policyOfTemplate` 的结果，不读任何信封（`permission-plane.ts:697-719`；`policyOfTemplate` 见 `:1196-1203`）。
3. 连"上升"分类都**不读**信封：`classifyPermissionRise` 的注释逐字写明 `envelope` 字段"没有任何分类规则读过它"，载体文档"只在 v3 天花板的 claim point 上被判定"（`permission-mutation.ts:1257-1266`）。

**裁决依据**：上述三条是代码事实；设计侧把 `automatic mutation clipping` 与 `per-template/per-member Team Hard envelope` 明确列为非目标（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1044-1045`）。也就是说，加载期"用 L0 裁 L1"这一步是**被裁决为非目标**，不是悬而未决，也不是遗漏；任何暗示存在这一步的文本都属于文本漂移。

**被取代的那一版**：早期 `classifyPermissionRise` 曾把「覆盖」（`leaderEnvelopeCoverage`，一个可注入的 actor-specific coverage judge 与它的 `unmet` 数组）并入分类，使分类结果多带一份「Leader 信封有没有盖住这次上升」的判定；A4-PR7 §7.5 把这份判定整体删除（代码注释逐字留着「Before A4-PR7 §7.5 a third array (`unmet`) carried the Leader envelope's whole-matcher coverage verdict; it is DELETED」，`packages/runtime/governance/permission-mutation.ts:1231-1236`、`packages/runtime/governance/permission-mutation.ts:1247-1249`）。因此今天 `classify` 只返回 `{rising, undeterminable}`，上限只由 v3 天花板在 claim point 拥有（`docs/design/04-decision-register.md:156`）。

**真正的裁剪发生在哪**：审批/扩展**逐点**求值。`grantCeiling(reviewer, docs, scope)` = 对各绑定文档的"审批收窄"取 meet（`packages/runtime/governance/authority-ceiling.ts:566-575`）；`expansionCeiling` = 对各绑定文档的"扩展天花板"取 meet，无匹配即 `no-authority`（`authority-ceiling.ts:395-426`）。绑定表是位置化的：Leader 绑**两份**、Human User 只绑硬界、Human Admin 一份不绑、Member 根本不是 reviewer（`authority-ceiling.ts:291-309`、`:319-353`）。

**失败判定**：文档形状错 → `MALFORMED_ENVELOPE`（码定义 `packages/runtime/governance/permission-mutation.ts:170`；信封解析 `:638-639`、静态事实解析 `:796-797`）；读取漂移/提供者故障 → `unavailable`，消费者必须故障关闭而不是当成"空文档"（三分语义的类型注释 `permission-plane.ts:590-614`、`:741-752`；`authority-ceiling.ts:406-413` 对 `unavailable` 抛 `AUTHORITY_CEILING_DOCUMENT_UNAVAILABLE`）；广度不可判 → `undetermined`，而 `undetermined` 在 meet 里**吸收**一切（`authority-envelope.ts:398-423`；表格见 `alpha4-permission-governance-spec.md:1061-1075`）。

**能扩大吗**：不能。信封是天花板族：`deny < ask < allow` 取最小（`alpha4-permission-governance-spec.md:182-198`），且"加一条匹配规则不能抬高有效天花板"是设计明写的单调性（同文件 `:200-206`）。

### 2.6 步骤 6：每个成员的有效天花板

"有效天花板"必须按平面分开答，否则会得到互相矛盾的结论。对同一个 `(team, member)`：

| 平面 | 问句 | 无匹配规则时 | 绑定文档 | 锚点 |
| --- | --- | --- | --- | --- |
| 审批面 | 这个 reviewer 最多能批到哪档 | 恒等（不收窄） | Leader=两份；Human User=硬界 | `authority-ceiling.ts:363-373`、`:566-575` |
| 扩展面 | 这个位置最多能扩到哪档 | `no-authority`（零授权）；**零绑定位置是例外，见下** | 同上表 | `authority-ceiling.ts:389-393`、`:395-426` |

**输入**：该成员的工件乙/丙、两份文档读取结果（`teamHardEnvelope` 与 `permissionMutationEnvelope`，各自是 `present` / `absent` / `unavailable`）、问询 scope `{ operationClass, matcher }`（**审批面的等价形状是 `authorityScope`：`matcher.kind` 只允许 `exact` | `fingerprint`，永远不是 `subtree` 或 `any`**——审批只能按精确身份或指纹下判，subtree matcher 属信封一侧；T4 #3，`docs/design/04-decision-register.md:148`），以及"位置"本身（`ProposalAuthorityPosition`，不是成员 id）。

零绑定的例外必须写在表后面，否则这张表会被读成普适法则：`expansionCeiling` 在绑定文档数为 0 的位置**直接返回恒等**（`authority-ceiling.ts:401-402`，注释 `:392-393`「Human Admin binds nothing, so its expansion ceiling is the identity — the ladder's own reach, unmodified」）。因此 `no-authority` 只适用于「绑定了文档但没有匹配规则」（`CEILING_NO_AUTHORITY`，`:389-391`）与「文档 `absent`」两种情形；`human-admin` 的扩展天花板是阶梯自身可达范围，不是零授权。

**操作**：审批面 `grantCeiling` 对绑定文档逐个取 `narrowingForApproval` 再 meet（`authority-ceiling.ts:566-575`）；扩展面 `expansionCeiling` 对绑定文档取 `effectiveAuthorityCeiling` 再 meet，`absent` 计入 `CEILING_NO_AUTHORITY`，`unavailable` 直接抛（`:395-426`）。绑定文档由位置常量决定：`leader` 两份、`human-user` 只有硬界、`human-admin` 空、`member` 空（`:291-309`）。

**输出**：两个平面各一个 `EffectiveCeiling`（`decided` / `no-authority` / `undetermined`），`decided` 带文档内 `matchedRules` 索引集；**不**产出"成员规则表"。

**失败判定与码**：位置非法、或把 `member` 当 reviewer → `BINDING_DEFECT`，`reason` 为 `position-is-not-a-reviewer`（码 `:76`、`reason` 常量 `:95`、抛出点 `:333-351`）；扩展面文档读不出来 → `DOCUMENT_UNAVAILABLE` / `document-read-unavailable`（码 `:82`、`reason` 常量 `:97`、抛出点 `:406-413`）；广度不可判 → `undetermined`，一旦出现就在 meet 里吸收（`authority-envelope.ts:398-414`）。

**能扩大吗**：不能。绑定表是常量、meet 取更小、`undetermined` 吸收；`mayReview` 只按阶梯排名（`authority-ceiling.ts:512-520`），不读文档，所以也不存在"读一份文档把天花板抬高"的支路。

`ProposalAuthorityPosition = 'member'` 这个**位置词**不绑任何证据文档：绑定表里 `member: []`，且 `boundDocumentNames('member')` 直接抛 `position-is-not-a-reviewer`（`authority-ceiling.ts:291-309`、`:347-351`）。但「Member 永不是 reviewer」这一绝对化表述已于 2026-11-13 退役（T3 #20，`docs/design/04-decision-register.md:131`）：v5 `reviewRouting` 可以把普通审批按 scope 路由给某个成员实例——预设的 `officer` 本身就是一个 MemberTemplate——只要求 reviewer 与 reviewed 是不同实例。因此「谁是 reviewer」由静态策略源决定，不能从位置词表反推；对成员的**有效天花板**而言依旧只有一种含义：它的 L1 编译结果（工件乙/丙），加上「它能被谁批到哪一档」这一外部事实。

## 3 逐项语义

### 3.1 三车道如何编译成运行期规则

三车道在两种工件里的落点不同，这是最容易读错的一处：

| 车道 | 工件乙（判定表） | 工件丙（效果上界表） |
| --- | --- | --- |
| `allow` | 规则进 `allow` 车道，命中即 `allow` | 条目 `maximumEffect: 'allow'`（外壳 Leader 走 `leader-exec-gate`） |
| `ask` | 规则进 `ask` 车道，命中即 `ask` | 条目 `maximumEffect: 'ask'` |
| `deny` | 规则进 `deny` 车道，命中即 `deny` | 条目 `maximumEffect: 'deny'` + 一条 deny source |
| `default` | 无规则命中时的兜底 | 文档不带 default；未覆盖 = 默认拒绝 |

判定表的同层优先级是冻结的 `deny > ask > allow > policy.default`，先收齐三车道所有匹配规则再比（`packages/runtime/operation-permission/permission-resolver.ts:221-268`）。"证据"指向**决定胜负**的那条：deny 赢时 provenance 指 deny 车道里第一条匹配规则（同文件 `:260-275`、`:323-339`）。工件丙没有"车道优先级"这一层：每条规则独立携带 `maximumEffect`，由内核按效果求值，未覆盖则默认关闭（`admission-kernel.ts:1008-1025`、`:1046-1053`）。

### 3.2 `exact` / `subtree` / `any` 的匹配语义

判定表一侧（工件乙 → 决策器）的匹配是**对规范化键**做的，规则如下（`permission-resolver.ts:278-331`）：

- 先比 `tool`：工具不同直接不匹配（文件规则永不匹配 shell 操作，反之亦然）。
- `any`：工具相等即匹配，不看资源。
- `exact`：规则键与操作资源键**字符串相等**；不做大小写折叠、不做 `startsWith`、不解析路径。且只匹配 `kind: 'file'` 的资源。
- `subtree`：只看 `containsOperation` 这个布尔值——它由 A5 适配器用公开的 `FileSystem.contains` 在**同 provider** 上逐次计算；`rootKey` 只是证据/调试字段，匹配器**从不**比较它（`permission-resolver.ts:37-45`、`:313-321`）。

因此三个具体例子：

| 规则 | 操作 | 结果 | 理由 |
| --- | --- | --- | --- |
| `{read, exact: /work/a/out.txt}` | `read /work/a/out.txt` | 命中 | 键相等 |
| `{read, subtree: /work/a}` | `read /work/a/f` | 命中 | `contains` 判为真 |
| `{read, subtree: /work/a}` | `read /work/ab` | 不命中 | 段边界；`/work/a` 不是 `/work/ab` 的前缀段 |
| `{read, exact: /work/a/out.txt}` | `read /work/a/out.txt/` | 取决于 provider | 键由 provider 给，匹配器不做归一化 |
| `{bash, any}` | `bash` 调用 | 命中 | 工具相等，`resource.kind='tool'` |

表中第三行的段边界法在 I/O 族里有独立实现：`coversLocator` 要求"每个父段都是子段的前导段，且绝对/相对一致"，`/work/a` 覆盖 `/work/a` 与 `/work/a/f` 但不覆盖 `/work/ab`（`packages/domain/blueprint/src/path-rules.ts:63-79`）。**权限面的 subtree 不走这个比较器**：它走 provider 的 `contains`（`permission-resolver.ts:303-321`）。两者结论通常一致，但权威不同——把 `keyCovers` 当成权限 subtree 的判据是把 I/O 族的法则误搬到权限族。另外 `..` 在比较键里从不折叠（`path-rules.ts:51-53`）。

信封一侧（工件丁）的匹配多一条法则、少一条资源种类：`exact`/`subtree`/`fingerprint`，**没有 `any`**；`fingerprint` 只与 `fingerprint` 相等比较；`subtree` 先比根相等，再交给注入的 containment 谓词，谓词缺失时返回"不可判"而不是"不匹配"（`packages/domain/authority-envelope/src/authority-envelope.ts:298-316`）。

`subtree` 是权限资源的正式种类、须端到端落地；containment 只有一个判定权威 `fs.contains`。
matcher 保持纯函数：每次裁决重新规范化并把目标取出来，不缓存规范化结果、不在 matcher 里做 I/O。
（`PR #12 body:1`、`body:8`、`body:18`）

### 3.3 外壳类为什么单独处理，规则形态是什么

`bash` / `pwsh` 是**工具级**权限：它们的操作资源是 `{ kind: 'tool', key: <工具名> }`，`bash` 的键固定为 `'bash'`（`packages/runtime/operation-permission/canonical-operation.ts:208`、`:211-216`；分类见 `:265-271`，外壳类成员集合见 `packages/runtime/operation-permission/types.ts:90-93`）。"外壳权威 ≠ pwsh 权威"由"工具名就是键"构造性成立。

单独处理的原因有三层，每一层都独立成立：

1. **路径不约束进程**：`exact` / `subtree` 对 shell 在两车道里都被拒绝——"shell 不携带路径资源，而一个 cwd 从不界定一个进程会打开什么"（`SKILL.md:130-134`；语法拒绝见 `validate.ts:1176-1205`）。
2. **没有参数级 allow**：成员的外壳 `allow`（`any`）在语法层就被拒（`validate.ts:1209-1219`）。Leader 有一个**角色专属例外**：允许整工具 `any` 的 allow，但它在运行期是**惰性**的——除非 Leader 的有效变更信封携带匹配的 exec token（`bash` / `pwsh` 是两个 token），否则预执行双闸把 allow 降级为 `user-approval` 询问路径（`validate.ts:1114-1135`；`SKILL.md:136-140`）。
3. **信封只用指纹**：文件类用 `exact|subtree`，外壳类只配 `fingerprint`，逐字搬运、不做规范化（`types.ts:327-337`；`permission-plane.ts:565-572`）。

编译后的形态：工件乙里是 `{ operationClass: 'bash', matcher: { kind: 'any' }, effect }`（`permission-plane.ts:703-705`）；工件丙里**只有** `tool-invoke` 臂，`maximumEffect` 为车道或 `leader-exec-gate`（`admission-kernel.ts:944-957`）。

### 3.4 `permissionMutationEnvelope` 是上界，不是规则表

这是本文最需要说清的一句。两者的差别不是"粒度"，而是**回答的问题不同**：

- 规则表（工件甲/乙/丙）回答："这次调用该判 allow、ask 还是 deny？"——它是**判定**，对每个操作给一个结果。
- 信封（工件丁）回答："把有效效果从 X 抬到 Y，这件事最多能被允许到哪一档？"——它是**天花板**，只对"上升"这一动作给上界，且无匹配时的含义随平面而变（审批面恒等、扩展面无授权）。

四个可验证的推论：

1. 信封不产生判定。审批面的合法性是 `mayReview(...) AND desiredEffect <= grantCeiling(...)`，设计明写"两个函数，绝不是一个 `min()`"（`alpha4-permission-governance-spec.md:300-314`、`:1070`）。
2. 信封不参与 L1 编译（§2.5 三条证据）。
3. `{ rules: [] }` 只有一个含义：**没有扩展授权**；在审批面它"不收窄任何东西"（`authority-envelope.ts:494-538`；`types.ts:313` 把 `rules: []` 直接注为"NO expansion authority"）。
4. `no-authority` 在 meet 里**吸收**，而恒等不吸收；这就是"同一份空文档在两个平面上答案相反"的代数根源（`authority-envelope.ts:398-423`；`alpha4-permission-governance-spec.md:1061-1075`）。

### 3.5 preset 与蓝图同名 key 的合并方向

按"同名 key"逐个回答，不把三件事混成一句：

| 同名 key | 谁声明 | 合并方向 | 性质 |
| --- | --- | --- | --- |
| `capabilities.builtinToolDeny` | 模板 | 蓝图对 preset 工具面做**减法** | 事实；`SKILL.md:96-103` |
| `capabilities.permissions` | 只有模板 | **没有合并**：preset 无权限声明 | `【设计空白】`（权限面） |
| `capabilities.teamTools/skills/mcp` | 模板 | 蓝图对成员可见面做 allow/deny | 事实；`types.ts:149-160` |

也就是说：如果"preset 叠加"指的是宿主 preset 与蓝图各自带一份权限配置再合并，那么**这个机制不存在**——权限面的唯一声明点是 `capabilities.permissions`，`agent-setup/preset` 不读它（`packages/runtime/agent-setup/preset/index.ts:14-47`），代码里也不存在"preset 权限层"这一层名（层名只有 `blueprint` / `template` / `overlay`，`packages/runtime/effective-policy/permission-assembler.ts:137-160`）。

唯一真实存在的"多层合并"是运行期装配器的三层：查找顺序 `overlay > template > blueprint`，兜底取**最低声明层**的 `default`，一层都没有则故障关闭为 `deny`（`permission-assembler.ts:156-161`、`:479-507`、`:537-601`）。注意 `overlay` 是 L2 的耐久变更快照，不是 preset（`CANON.md:127-129`）。

### 3.6 `permissions.default: 'allow'` 在哪一步被拒、阻断什么

**位置**：步骤 1，`validatePermissionPolicy` 的 `default` 检查（`validate.ts:1078-1085`）。判定式是"必须是字符串且落在 `['ask','deny']` 里"，否则抛 `MALFORMED_DTO`，文案逐字为"a default of 'allow' is rejected: no silent privilege expansion"（`validate.ts:1082`）。

**阻断什么**：阻断**整份文档**——不是那一条规则、也不是那个成员模板。解析抛错意味着该蓝图不能被解析成 `TeamBlueprint`，于是拿不到绑定快照、没有模板可定位、没有成员可创建（`template-binding.mjs:100-130` 的"绑定快照缺失即故障关闭"）。同一纪律在投影侧还有第二道防线：`deriveTeamPolicyAuthority` 对非 `ask|deny` 的 default 直接拒绝整份投影（`admission-kernel.ts:834-837`），注释写明"default allow 被蓝图语法拒绝——没有静默提权"。

**为什么**：`default` 是"没有规则命中"时的答案；若允许 `allow`，任何未被作者想到的调用都会自动放行，即"未声明的授权"。这是设计对 L1 的唯一硬性禁止项之一（`CANON.md:126`）。

## 4 完整算例：`docs/trial/trial-team.v5.yaml` 的真实形状

### 4.1 真实文件里有什么、没有什么

已回读的事实（行号均为该文件内行号）：

| 事实 | 锚点 |
| --- | --- |
| `schemaVersion: 5`，`blueprintId: trial-team`，`revision: "4"` | `docs/trial/trial-team.v5.yaml:110-112` |
| Leader 模板只有 `templateId` + `persona`，**无 `capabilities`** | `trial-team.v5.yaml:115-147` |
| 成员 `worker` / `officer` 各有 `templateId`、`displayName`、`persona`，**均无 `capabilities`** | `trial-team.v5.yaml:148-192` |
| `memberEnvelopes.worker.allow` 含 `request-control` | `trial-team.v5.yaml:197-201` |
| `memberEnvelopes.officer.allow` 含 `request-control` 与 `resolve-control` | `trial-team.v5.yaml:202-205` |
| `permissionMutationEnvelope: { rules: [] }` | `trial-team.v5.yaml:217-218` |
| `teamHardEnvelope: { rules: [] }` | `trial-team.v5.yaml:219-220` |
| `memberIoCeilings` 两个模板，读写 `restricted` + `@WORKSPACE@` | `trial-team.v5.yaml:221-245` |
| `toolBindings`：`bash` `authorization: ask`、`write` `authorization: allow` | `trial-team.v5.yaml:257-300` |
| `reviewRouting.enabled: true`、`officerTemplateId: officer`、`whenOfficerUnavailable: hold` | `trial-team.v5.yaml:302-308` |

**结论**：这份文档**没有 `capabilities`**，因此三个模板都**没有工件甲**。加载期的结果是"无参数级权限语义"：不安装参数级监听器，`buildStaticFacts` 返回 `DECLARED_NONE`（`layers: []`），且零 fs 调用（`permission-plane.ts:482`、`:697-700`；`agent-bindings.mjs:206-208`、`:1718-1722`）。

### 4.2 增补（`【示例增补】`，真实文档没有）

为了演示算式，下面给三个模板各加一份 `capabilities.permissions`。**这三块是本文加的**，不在 `trial-team.v5.yaml` 里；除此之外引用的路径 `/work/trial` 也是**记号**（真实文件用 `@WORKSPACE@` 占位，见 `trial-team.v5.yaml:226`），不是本机路径。

```yaml
# 【示例增补】——真实 trial-team.v5.yaml 无此块
leader:
  capabilities:
    permissions:
      default: deny
      allow:
        - {tool: read, resource: {kind: subtree, path: /work/trial}}
        - {tool: bash, resource: {kind: any}}   # Leader 专属例外
      ask: []
      deny: []
```

```yaml
# 【示例增补】
- templateId: worker
  capabilities:
    permissions:
      default: ask
      allow:
        - {tool: read,  resource: {kind: subtree, path: /work/trial}}
        - {tool: write, resource: {kind: subtree, path: /work/trial}}
        - {tool: edit,  resource: {kind: subtree, path: /work/trial}}
      ask:
        - {tool: bash, resource: {kind: any}}   # 成员只能 ask/deny 外壳
      deny:
        - {tool: write, resource: {kind: exact, path: /work/trial/.env}}
```

```yaml
# 【示例增补】
- templateId: officer
  capabilities:
    permissions:
      default: deny
      allow:
        - {tool: read, resource: {kind: exact, path: /work/trial/report.md}}
      ask: []
      deny:
        - {tool: read, resource: {kind: any}}   # 文件类整工具 deny：见 §4.3 步骤 4
```

### 4.3 逐步中间结果

**步骤 1（解析）**：三份都合法。

- Leader 的 `bash` + `any` + `allow` 只在 `role === 'leader'` 时放行（`validate.ts:1140-1148` 的注释与 `:1209-1219` 的判定）。
- Worker 的 `bash` + `ask` 合法（外壳只允许 `any`，ask/deny 两车道皆可，`validate.ts:1176-1205`）；它的 `ask` 规则还触发了**跨字段检查**：成员模板只要有 `ask` 规则，就必须在 `memberEnvelopes` 里允许 `request-control`，否则解析期就抛 `MALFORMED_DTO`（`validate.ts:1475-1545`）。本文件 `worker` 的 envelope 正好允许（`trial-team.v5.yaml:200`），所以通过。
- Officer 的 `read` + `any` + `deny` 在**蓝图层**合法：`any` 对任何工具都允许（`validate.ts:1220-1240`），外壳专属限制不适用于 `read`。
- 三份的 `default` 都是 `ask`/`deny`，无一提权。

**步骤 2（preset）**：工具面由宿主 preset 提供；本步对三份工件甲**零改动**。`toolBindings` 在这里不改权限规则——它是执行授权（`bash` 的 `authorization: ask`，`trial-team.v5.yaml:258-260`），与 `capabilities.permissions` 是两套词汇（`SKILL.md:142-152`）。

**步骤 3（模板继承）**：`leader` 走根会话分支；`worker`/`officer` 各按持久行的 `templateId` 命中（`template-binding.mjs:157-230`）。三份工件甲随模板对象一起被取出（`permission-plane.ts:1196-1203`）。

**步骤 4A（工件乙）**：三份都能 1:1 编译。中间结果（`/work/trial` 在成员工作区规范化后记作 `K`）：

| 成员 | `default` | `allow` 条目 | `ask` 条目 | `deny` 条目 |
| --- | --- | --- | --- | --- |
| leader | `deny` | `read@subtree(K)`、`bash@any` | — | — |
| worker | `ask` | `read@subtree(K)`、`write@subtree(K)`、`edit@subtree(K)` | `bash@any` | `write@exact(K/.env)` |
| officer | `deny` | `read@exact(K/report.md)` | — | `read@any` |

**步骤 4B（工件丙）**：两份成功、一份**拒绝**。

- Leader：`read@subtree` 产出 `tool-invoke` + `read|meta|list` 四条臂，matcher 为 `<realm>|K`；`bash@any` 因角色是 leader 进入 `leader-exec-gate`（若未注入 `leaderExecTokenPresent`，则降为 `ask` 并记 note，`admission-kernel.ts:944-951`）。注意 `read` 的 `list` 臂会**额外**给出目录列举授权的效果类（`RESOURCE_EFFECT_KINDS`，`admission-kernel.ts:703-708`）。
- Worker：`write@subtree` 展开为 `write|meta`，`edit@subtree` 同样展开为 `write|meta`（两条规则的效果类相同，但作为两条规则独立存在，重复是合法的）；`bash@ask` 只产 `tool-invoke` 臂，`maximumEffect: 'ask'`；`write@exact(K/.env)` 的 `deny` **在此成员上不可投影**吗——不，`write` 有 `RESOURCE_EFFECT_KINDS`，所以可以投影，产出 `write|meta` 两条 `deny` 臂并各带一条 deny source（`admission-kernel.ts:995-1000`）。
- Officer：`deny` + 文件类 + `any` 命中"PR0 家族没有资源级 catch-all"的拒绝分支，整份投影返回 `IO_POLICY_UNSUPPORTED`，`refusal` 为 `projection-deny-unprojectable`，文案要求作者改用 `exact`/`subtree`（`admission-kernel.ts:934-938`）。**这一步失败 = 该成员没有可用的准入策略文档**，不是"少了一条规则"。

**步骤 5（L0）**：保持真实文件的 `{ rules: [] }` 时：

| 问句 | 答案 | 依据 |
| --- | --- | --- |
| Leader 还能把权限往上扩吗 | 不能，任何 scope 都是 `no-authority` | `rules: []` + 扩展面无匹配语义 |
| Leader 审批被夹到多低 | 不被夹，`grantCeiling` = 恒等 | 审批面无匹配 = 恒等 |
| Human User 的硬上界 | 零扩展授权 | `teamHardEnvelope.rules: []` |
| 上述结果会不会裁掉 L1 的 `allow` | 不会 | 信封不参与编译 |

`【示例增补】`变体：若把 `permissionMutationEnvelope` 写成一条 `{operationClass: bash, matcher: {kind: fingerprint, fingerprint: FP(op)}, maximumEffect: 'ask'}`（`FP(op)` 是记号，表示某次具体调用的规范化指纹），则 Leader 的 `bash@any` 只在**这个指纹**上被允许扩到 `ask`，其它指纹仍是 `no-authority`；`read` 的子树规则完全不受影响。这演示了"指纹是精确身份、没有 subtree、没有 any"（`types.ts:327-337`）。

### 4.4 最终有效权限表

**表 A：真实文件（无 `capabilities.permissions`）**。每一格都是同一事实，不是"三车道判定为空"：

| 成员 | read / write / edit / lsp | bash / pwsh | 说明 |
| --- | --- | --- | --- |
| leader | 无静态权限策略 | 无静态权限策略 | 不安装参数级监听器 |
| worker | 无静态权限策略 | 无静态权限策略 | 同上 |
| officer | 无静态权限策略 | 无静态权限策略 | 同上 |

**表 B：`【示例增补】`后的逐格判定**（列 = 命中车道 → 最终效果；`default` 表示无规则命中）：

| 成员 | 工具 | 操作（记号） | 判定表命中 | 最终 |
| --- | --- | --- | --- | --- |
| leader | read | `/work/trial/x` | allow（subtree） | allow |
| leader | read | `/etc/passwd` | 无 → `default` | deny |
| leader | bash | 任意命令 | allow（any） | 双闸后 ask 或 allow |
| worker | read | `/work/trial/x` | allow（subtree） | allow |
| worker | read | `/etc/passwd` | 无 → `default` | ask |
| worker | write | `/work/trial/x` | allow（subtree） | allow |
| worker | write | `/work/trial/.env` | deny（exact 优先于 allow） | deny |
| worker | bash | 任意命令 | ask（any） | ask |
| officer | read | `/work/trial/report.md` | allow（exact） | allow |
| officer | read | 其它任意路径 | deny（any） | deny |
| officer | write | 任意路径 | 无 → `default` | deny |

表中 Leader 的 `bash` 一行的"双闸后"不是模糊表述：工件丙把它投影成 `leader-exec-gate`，读取时若没有对应 exec token 就答 `ask`（`admission-kernel.ts:944-951`、`:1008-1025`）；而本文件的 `permissionMutationEnvelope` 是 `{ rules: [] }`，因此**真实答案就是 ask**——即便工件甲写了 allow。这正是"L1 允许 ≠ 实际执行允许"的最小例子，也是"信封是上界而非规则表"的可观察后果。

Officer 一行需要单独说明：表 B 的 `deny（any）` 是**判定表**（工件乙）的答案；若同时要求工件丙可用，则该成员在步骤 4B 就被拒（`IO_POLICY_UNSUPPORTED`）。两个工件对同一份策略给出"一个能编、一个不能编"的结果不是矛盾，而是两种消费面的表达力不同：判定表能表达整工具 deny，效果上界表不能。

## 5 事实、`【设计空白】` 与 `【实现空白】`

### 5.1 设计事实（读自现行设计文档）

| 断言 | 设计锚点 |
| --- | --- |
| `permissions.default` 拒绝 `allow`，理由是"不得静默提权" | `CANON.md:126`、`alpha4-permission-governance-spec.md:1061-1075` 的层级骨架 |
| 同层优先级 `deny > ask > allow > default` | `packages/domain/blueprint/src/types.ts:109-111` 的政策注释 |
| 信封两平面语义（审批=收窄、扩展=授权） | `alpha4-permission-governance-spec.md:300-314`、`:1070` |
| 审批合法性 = `mayReview ∧ desiredEffect <= grantCeiling` | `alpha4-permission-governance-spec.md:305-310` |
| 单调性：加规则不能抬高天花板 | `alpha4-permission-governance-spec.md:200-206` |
| `no-authority` / `undetermined` 的 meet 表 | `alpha4-permission-governance-spec.md:1061-1075` |
| L0 不自动裁剪变更（非目标） | `alpha4-permission-governance-spec.md:1044-1045` |
| 外壳类只有整工具 `any`；Leader allow 例外靠双闸 | `SKILL.md:127-138` |

### 5.2 代码事实（加载期实际做什么）

| 断言 | 代码锚点 |
| --- | --- |
| 解析/归一化保持声明顺序、重复保留 | `validate.ts:1062-1065`、`:1096-1099` |
| 权限缺席 = 零监听器、零 fs 调用 | `agent-bindings.mjs:206-208`、`host.ts:379`、`host.ts:2393` |
| 静态层只从被绑定模板读 | `permission-plane.ts:697-719`、`:1196-1203` |
| 静态层生产形态是**单层** | `permission-plane.ts:716-718` |
| 信封在目标成员 cwd 规范化、指纹逐字 | `permission-plane.ts:557-588` |
| 投影的 allow 不可定位即跳过，deny/ask 不可定位即拒绝 | `admission-kernel.ts:976-981` |
| 文件类整工具 deny 不可投影即拒绝 | `admission-kernel.ts:934-938` |
| `undetermined` 吸收 | `authority-envelope.ts:398-423` |

### 5.3 `【设计空白】`

1. **preset 权限叠加**：设计文档把治理单位定为 preset 声明行（`docs/plans/memo/alpha5-tool-io-governance/ADR-alpha5-tool-io-governance.md:16`），但**没有**定义"preset 侧的一份权限文档"以及"它与蓝图同名 key 的合并规则"。代码里也没有这个层（层名只有 `blueprint`/`template`/`overlay`，`permission-assembler.ts:137-160`）。因此 §3.5 中"`capabilities.permissions` 无合并"是**代码事实**，"应当如何合并"是设计空白。
2. **加载期 L0 裁剪后的"每成员有效规则表"**：设计明确把 `automatic mutation clipping` 与 `per-template/per-member Team Hard envelope` 列为非目标（`alpha4-permission-governance-spec.md:1044-1045`），也就没有定义"裁剪后的静态表"这一工件。有效答案在运行期逐点求值（`authority-ceiling.ts:566-575`、`:395-426`），不存在"加载期算好的一张表"。
3. **跨层 `default` 的方向**：装配器规定"取最低声明层的 `default`"（`permission-assembler.ts:493-502`），但 alpha.4 spec 的正文没有把"多层各自带 default 时谁兜底"写成需求条目；该方向目前只有实现注释作为依据。

### 5.4 `【实现空白】`

1. **工件丙没有生产调用者**：`deriveTeamPolicyAuthority` / `createProductionAdmissionAssembly` 只在包内导出（`packages/runtime/tool-admission/index.ts:76-77`），全仓非测试调用点为空；现有调用集中在测试与 `dev/agent-workflow/evidence/` 的一次性脚本里。也就是说，本节 §2.4B 的编译在加载期**尚未接入生产启动链**。
2. **决策 lane 没有生产调用者**：`createTeamPermissionLanes` 构造了 `decisions`（`permission-plane.ts:269-293`，`decisions` 在 `:283`），`root.ts` 的注释声称"live glue 在预执行判定点 consult `permissionPlaneRef.current.decisions`"（`packages/runtime/src/plugin/vnext/root.ts:926-933`），但全仓非测试代码里没有 `decisions.decide` 的调用点；调用只出现在测试（如 `packages/runtime/test/a3p4-pr4-production-entry-regression.test.ts:359`）。
3. **`staticFacts.blueprint` 槽无生产填充者**：决策请求的类型允许 `blueprint?` 与 `template?` 两个静态槽（`packages/runtime/permission-lifecycle/types.ts:278-282`），而生产读取器只产出单层 `template`（`permission-plane.ts:716-718`）。"蓝图基线层"在类型上存在，在加载期没有来源。
4. **preset 侧没有权限读取路径**：`agent-setup/preset` 的导出面只有 persona 与基底事实（`packages/runtime/agent-setup/preset/index.ts:14-47`），没有 `permissions` 相关读取；与 §5.3 第 1 条配套。

## 证据边界

1. **行号基线**：代码与 `docs/` 历史文档的锚点取自 2026-12-09 当前树（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径），`docs/design/` 互引按本卷当前树，逐条回读。本文只承认自己回读的区间；仓库内既有文档存在已知行号漂移（例如 `docs/BLUEPRINT-VERSIONS.md` 一类文档的旧行号本文未采用）。本文引用既有文档时按回读结果校正过一处：`CANON.md:126` 把 `default` 拒绝锚到 `validate.ts:1082`，与本文回读一致。
2. **算例的构成**：§4 的表 A 与"真实文件"行号全部来自 `docs/trial/trial-team.v5.yaml` 的回读；表 B、§4.2 的三块 YAML、`/work/trial` 与 `FP(op)` 均为**记号/增补**，逐处带 `【示例增补】`，不得被读成该文件的实际内容。该文件确实没有 `capabilities`（回读 `:148-192` 成员块与 `:115-147` Leader 块）。
3. **未覆盖**：单次调用判定（L3）、L2 覆写写入路径（`team_grant_permission` / `team_revoke_permission`）、L4 执行面（`memberIoCeilings` 的 `intersectPathRuleSets` 编译、`toolBindings` 的执行边界）、`policyStates` 的语义、审批案卷的持久化，均不在本篇；这是 `CANON.md:137-139` 的边界分工，不是遗漏。
4. **`【设计空白】` 的判定方法**：依据是对 `docs/`、`.agents/skills/` 与相关源码的检索，加上设计文本自己的"非目标"清单（`alpha4-permission-governance-spec.md:1034-1045`）。严格含义是"当前树 的文档树里没有裁决"，不是"从未存在过"。
5. **`【实现空白】` 的判定方法**：依据是"定义存在、调用点缺失"的检索结果（`tool-admission/index.ts` 的导出面、`decisions.decide` 的全仓检索、`PermissionDecisionStaticFacts` 的双槽与生产单层读取器的对照）。本文**没有**检查是否存在尚未合并的分支或外部插件补上了这些接线。
6. **两处刻意不合并的并列**：一是"判定表能编译、效果上界表不能编译"（§4.3 步骤 4B 的 Officer），二是"扩展面 `no-authority`、审批面恒等"（§4.3 步骤 5）。两处都按 CANON 的并列纪律处理，不替设计选边，也不把代码行为写成规范。
7. **未读文件**：`references/` 目录在本环境不存在，本文不含任何来自冻结 legacy fork 的断言；`docs/plans/memo/` 下的 Alpha.5 设计正本未逐份回读，本文引用的 `ADR-alpha5-tool-io-governance.md:16` 已直接回读。


## 附录：历史裁决补录（2026-12-10）

- **六个层名仍在，但它们求解的是能力值，不是 Alpha.4 之后的权限规则**。**当前裁决**：`blueprint < policyState < template < templateOverlay < instanceOverlay < humanOverride` 这份六层升序数组仍是 Team 自有值层的求解顺序（`packages/domain/policy/src/types.ts:101-150`，见 `22-capabilities-and-tool-io.md:141`）；但**权限规则**的求解由运行期装配器的三层承担——查找顺序 `overlay > template > blueprint`，兜底取最低声明层的 `default`，一层都没有则故障关闭为 `deny`（本篇 `:294`；`permission-assembler.ts:156-161`、`:479-507`、`:537-601`）。装配器的层名**只有** `blueprint` / `template` / `overlay` 三个；`PolicyState` / `TemplateOverlay` / `InstanceOverlay` / `HumanOverride` 在**权限规则**面上不是层名，`HumanOverride` 作为人类覆盖经控制面与 L2 覆写生效，不由权限层梯求解。**出处/依据**：本篇 `:294`、`22-capabilities-and-tool-io.md:141`、`03-rejected-designs.md:264-298`（「运行时 grant 即权限」被否决）。**被取代版本**：alpha.1 的六层权限阶梯——「按层从高到低搜，第一个带匹配普通规则的层决定结果」（`docs/plans/paused/permission-system-design-0.1.1-alpha.1.md:339-354`，同义 `docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:231-242`）。它被 Alpha.4 的「装配器三层 + 规则集 + 双平面」取代，但六层名作为值层顺序保留下来——两个面不得再混读。

- **`permissionMutationEnvelope` 是 `mutationEnvelope` 的现行名**。**当前裁决**：alpha.1 的 `mutationEnvelope`（Leader 可对受治 Member 行使的耐久权限权威上界，含「`ask` 但超出信封则 Leader 只能 deny 或升级给 Human」）就是现行字段 `permissionMutationEnvelope`；改名关系已在 `CANON.md:83` 补记，检索 alpha.1 文档时必须按此映射读。**出处/依据**：`docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:170-180`、`docs/design/CANON.md:83`。**被取代版本**：`mutationEnvelope` 这个名字（alpha.1 用法）——概念未被否决，名字被后续代际改掉。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **提案指纹不得绑定子树的后代枚举**。**当前裁决**：变更提案的指纹**不得**把一棵子树的后代枚举纳入输入——否则同一请求会随子树成员增减而换身份，身份级抑制与审批链可达性同时被破坏。**出处/依据**：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:379`（变更提案身份一节）。**被取代版本**：无——`docs/design/24-blueprint-permission-computation.md:51` 只列 matcher 的四形态（精确 / 子树 / 指纹 / 任意），从没说过指纹能绑哪些输入。

- **授权覆盖闸：模型可见最终工具面上的每一个工具都必须有明确的权威归属**。**当前裁决**：判据是「最终 model-facing 工具面上的每一个工具，是否有一个明确的 authority owner」；六类归属逐项判定，**不允许 warning-only**；严格模式仅在模板**声明了**权限块时才启用；取舍是**不做自动隐藏**（未归属仍出现在面上，只是判红）。**出处/依据**：`docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:701`、`:703`、`:825`。**被取代版本**：无——设计集此前零落点，`docs/design/40-implementation-status.md:426` 自己承认这条后果只有事后债务登记写过；本条把它提升为设计裁决，同时保留 `40` 的如实披露。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 文件权限键对 Team 侧不透明

当前裁决：文件权限身份一律按 pinned upstream 契约把 `FsTarget.targetKey` 当作不透明键，包含判定只走文件系统服务公开的 contains 谓词（父、子两个规范化目标，且必须在同一个 provider 上），禁止用 `startsWith`、大小写折叠、分隔符归一化或「它是一条本地绝对路径」这类假设来推断包含关系。

子树授权只能由一次 contains 的布尔结果给出：键相同不等于路径相等，键前缀不构成后代关系，跨 provider 的两个键之间不可比较，因此这种比较必须答「不可判」而不是「不包含」。解析键本身既不能建立后代授权，也不能为规则键生成一个看起来等价的替代键。

出处：docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:167-186、:1035-1049
被取代：无
覆盖：64#47

### G.2 read 的省略参数与显式默认值不共享授权身份

当前裁决：read 调用的授权身份按「参数是否被显式给出」折叠：省略的 `limit` 记为 null（不等于任何显式值，包括显式 2000），省略的 `offset` 记为 1，二者不得折叠成同一个操作身份；因此 `read(file)` 与 `read(file, limit=2000)` 是两个不同身份。

即使某个部署的实际读取上限恰好也是 2000，也只允许产生保守的不复用：省略调用上取得的 allow-once 不能被显式 2000 的调用消费，反向同样不行；显式值之间按值区分（100 与 200 不同），资源或 offset 变化同样改变身份。

边界：这条规则不读部署私有默认、不引入对运行期读取上限的依赖、不改变 read 工具本身的参数语义；省略 `offset` 折为 1 以 pinned upstream 复核仍确认该默认为前提，若该假设失效则整条身份折叠必须重新裁决而不是就地改写。

出处：docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:964-1027
被取代：无
覆盖：64#297, 64#300

### G.3 路径资源字段的校验与 exact 对齐

当前裁决：`subtree.path` 与 `exact.path` 受同一套字段校验——必填、必须是字符串、做 trim、trim 后非空、使用相同的长度上限与控制字符限制；任一校验不过即整份蓝图解析失败，不存在「退化成 any」或「退化成精确匹配」的兜底。

`kind: 'any'` 不携带 path，因此不参与这条校验。trim 是该校验唯一的改写：声明里的路径不做大小写折叠、不做分隔符归一化、不做绝对化，共用的那份上限也不因资源种类不同而放宽。

出处：docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:1051-1068
被取代：无
覆盖：64#319

### G.4 工具面取不到时覆盖闸失败关闭

当前裁决：严格权限模式下若取不到该 Agent 的工具面或身份（显式 setupAgent、上下文的 agent、作用域解析三者皆无），覆盖闸必须以 `alpha2-permission-coverage-surface-unavailable` 失败关闭，不得跳过闸、不得改读全局工具面、不得静默降级后照常启动该成员。

闸看到的必须是实际准备交给模型的最终工具面，而不是 preset 的配置字符串：判据只在工具生产组合基本完成后成立——preset 挂载与工具 deny 先落地，Team 工具与 Team 技能随后注册，MCP 挂载与调和再完成，闸排在最终工具面之后、参数级权限监听器安装之前。

边界：严格判定只在模板声明了 `capabilities.permissions` 时才启用；未声明权限块的模板不触发这条闸，但也不因此获得任何参数级授权语义。

出处：docs/plans/finished/fix-agentsetup-explicit-agent-compat-prompt.md:464-488、docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:703-727
被取代：无
覆盖：79#157

### G.5 权威归属的六个判定类

当前裁决：最终模型可见工具面上的每个工具都逐项判入六类之一——MANAGED_OPERATION_PERMISSION（工具落在最终参数级权限工具集内，没有显式规则也算有主，调用时由 `permissions.default` 决定）、OTHER_MANAGED_TEAM_TOOL（工具由当前 Team 工具目录选中并注册，权威属于 teamTools 能力与 Team 运行控制面）、OTHER_MANAGED_MCP（只有能证明该工具由当前被允许且实际挂载的 MCP 面引入才可归此类）、SAFE_UNMANAGED（仅限经 pinned upstream 源码审查证明不具备敏感效果的封闭精确名单）、KNOWN_SENSITIVE_UNMANAGED（已知工具、已知有敏感效果，但没有参数级适配器或其它足够权威归属）、UNKNOWN_UNMANAGED（插件完全不知道其语义的工具）。

后两类出现在最终工具面上即 FATAL，不允许 warning-only，也不允许由闸自动隐藏；合法修复只有两条：用 `builtinToolDeny` 把它从实际工具面移除，或为它实现并声明经过审查的 authority owner。

归属判据是可判事实而不是名字：MCP 归属不得靠名字前缀猜测，须用在挂载前后记录的实际工具面增量或上游公开的 MCP 工具归属元数据来证明；「名字看起来安全」不构成 SAFE_UNMANAGED 的证据，该名单的准入条件是源码审查逐项证明它不具备文件内容读写、进程/外壳/代码执行、网络出站、任意 MCP 或工具派发、通用子 agent 编排、job 进程控制、跨 Team 治理的通用消息与控制等明显外部副作用。

出处：docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:701-703、:729-825、:854-870
被取代：无
覆盖：64#217
