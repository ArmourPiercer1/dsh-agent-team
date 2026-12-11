# 40 — 实现状态：设计断言 × 代码实际（逐条）

> 本篇承载 `04-decision-register.md` 的 3 条当前裁决：T11 #28；第 230 轮补入 2 条：T9 #15、T11 #22。本篇是状态卷，不裁决设计——它引用 20–30 的条目作为「声称」，逐主题台账是 04 的 T11 行；T11 #28 括号里的「35 符合 / 6 不符」是 IS-03 翻正前的快照（该枚举还缺 `证据不足` 2 与 `文档滞后` 3，35+6+6+8+2=57≠62），当前基数见 §7.1 = 36 / 5 / 6 / 8 / 2 / 2 / 3。

本文把"设计文档断言了什么"与"这棵树里的代码实际是什么"放在同一行上核对。每行一条断言，共 62 条，编号 `IS-01`–`IS-62`。编号一经写出即冻结：后续文件引用该编号时，其含义与本节表格中的行保持不变。

## 0. 阅读约定

### 0.1 七个状态值

每个状态值只按下面的判据使用，不按"重要程度"或"是否值得修"使用。七个值互斥：同一条只取一个。

- **符合**：设计断言的内容能在代码里找到一一对应的结构，且该结构的语义与断言同向。判据是"断言的全部要件都能指到代码"，不是"大体一致"。
- **不符**：代码里有对应结构，但其内容与断言相反，或断言涉及的两个要件在代码里互相矛盾。判据是"存在可指认的相反事实"，不是"措辞不同"。两种权限模型混用导致的相反结论也记此态，但须在证据列写明"模型差异，非缺接线"——它不是"东西没插上"。
- **未接线**：结构在代码里存在且完整，但没有生产调用方把它接进活路径；或活路径上只有一个占位注释而无可执行的读点。与"未设计"的区别是：**未接线指"东西造好了没插上"**，实现本身不缺。
- **未设计**：代码接受某个键名或形状，但设计文档里找不到与之对应的裁决——键名、条目形状、取值集合三层中至少一层无源。与"未接线"的区别是：**未设计指"没有可引用的设计裁决"**，接线与否不是本条的问题。
- **部分**：断言由多个要件组成，其中一部分在代码里成立、另一部分在代码里同样可指认地不成立。判据是"两个要件各自都有自己的证据"，与"证据不足"的区别是：部分的两侧都查过了。
- **证据不足**：该条所需的事实本轮没有查全——未逐行读、未逐一清点，或检索面未覆盖某一层，因此不作真假判定。它描述的是检查覆盖程度，不是"疑似不符"，也不是"程度较轻的不符"；一条经补查可能落到任何一个其他状态。
- **文档滞后**：设计侧原文自带时点限定（"at PR1""through PR1""for the temporary … bridge only"这类），按写作时点读为真，与本刻代码的取值不对应。因为不存在同一时点上的相反事实，故不记"不符"；因为按此刻读已对不上，也不记"符合"。

状态值描述的是**这一刻的静态事实**，不是缺陷分级，也不含"应否如此"的判断。

### 0.2 两个证据强度值

- **实测**：通过命令观察到的文件存在性、缺失、计数、行号定位、调用方检索结果。这类事实由 `ls` / `find` / `grep -rn` / `sed -n` 直接给出，不依赖对语义的解读。
- **静态阅读**：由逐行阅读代码或文档得出，未经运行、未执行测试、未启动任何实例。凡涉及"运行时会发生什么""活路径是否真的走到"的句子，即使读起来很确定，也记静态阅读。

本文全部条目**没有一条**来自运行、构建、测试或实例观察。

修复陈述必须明示三条边界：是否在 tag 里、是否有人在真实宿主或浏览器里看过、哪些半边不解决。
`inferred` 与 `observed` 分开写，无证据处写 UNKNOWN，不用默认语气补空。
（`dev/agent-workflow/SESSION_ROUTER_LOG.md:14003`、`:14034`）

诊断调用链的两个强度值要分开读：静态描述为 DELIVERED，live 行为为 NOT_VERIFIED。
DELIVERED 只表示「链上代码在」，不表示「live 已验证」；两者不得互相顶替。
（`docs/DIAGNOSIS-CALL-CHAIN.md:3`）

### 0.3 锚点与术语

- 代码锚点写成 `相对仓库根集合的路径` 加 `:` 再跟单个行号或 `起始-结束` 行号区间，只指向树内实存文件；同一文件再次出现时可省去目录部分、只留文件名与行号。包内文件按仓库实际布局给出（例如 `packages/runtime/tool-admission/` 不在 `src/` 下）。树内存在同名文件时，本文第一次引用即给足以唯一确定的路径，后文对它的简写才成立。
- 设计锚点直接指向设计正本或作者面文档（`docs/plans/**`、`docs/BLUEPRINT-VERSIONS.md`、`.agents/skills/**`），每一条都经第一手回读；代码锚点只出现在「代码实际」列。仍无法在第一手设计文件里落点的断言，逐项登记在 `## 证据边界` C 节。
- 对象模型是 `TeamBlueprint` → `TeamSession` + `TeamDomain` → `MemberInstance`；成员标识字段名是 `MemberInstance.id`。
- 三族 envelope 不互为改名：操作令牌族（`teamEnvelope` / `memberEnvelopes`）、权限上界族（`permissionMutationEnvelope` / `teamHardEnvelope` / 运行时 `AuthorityEnvelope`）、I/O 上界族（`memberIoCeilings`）。
- 数量一律取经复核的基线：12 条 merge-gate leg、11 条 product leg、16 个团队工具、10 张表、104 条权限约束。勘测报告中被推翻的旧值不在本文使用（清单见 `## 证据边界` D 节）。

### 0.4 状态值与证据强度的组合读法

状态与证据强度是两个独立维度。本文 62 条实际落在下表这十一种组合里，逐种给出读法；表外组合在本轮没有对应条目，本文不对"组合总数"作任何全称断言。

| 组合 | 读法 | 本文实例 |
| --- | --- | --- |
| 符合 + 静态阅读 | 断言的全部要件可逐行指到代码 | IS-01、02、03、04、05、08、11、26、27、28、30、31、32、44、47、48、50、51、53、54、61 |
| 符合 + 实测 | 结论由常量字面量、文件存在性或调用点检索直接给出 | IS-09、10、24、25、35、41、42、49、52、56、57、58、59、60、62 |
| 不符 + 静态阅读 | 两侧文本可直接对读，相反事实由锚点本身给出 | IS-06、07、22、34、45 |
| 未接线 + 实测 | 否定性结论由检索给出，检索范围见证据边界 B 节 | IS-33、36、38、39、40、46 |
| 未设计 + 静态阅读 | 代码侧已读，设计侧缺源由设计正本的沉默证明 | IS-15、16、17、18、19、20、21、23 |
| 部分 + 静态阅读 | 断言拆成的两个要件各有自己的结论，且两侧都查过 | IS-29 |
| 部分 + 实测 | 同上，其中一侧由导入点或调用点检索给出 | IS-37 |
| 证据不足 + 实测 | 已查的那一面是检索事实（行号、调用点），缺的那一面未检索 | IS-43 |
| 证据不足 + 静态阅读 | 已读的部分不足以作真假判定 | IS-55 |
| 文档滞后 + 静态阅读 | 时点限定由原文自身给出，与本刻代码的差异可直接对读 | IS-12、14 |
| 文档滞后 + 实测 | 差异的代码一面由文件存在性或计数给出 | IS-13 |

两条可核对的经验事实：`未接线` 在本轮只与 `实测` 组合——判"未接线"必须至少有一个检索事实支撑，若只有阅读而无检索，只能记静态阅读下的"未观察到调用"，本文不把"未观察到"写成"未接线"；`未设计` 在本轮只与 `静态阅读` 组合，因为它的判据是"设计侧缺源"，与检索面无关。

## 1. 蓝图声明面与文档版本（IS-01–IS-14）

| 编号 | 设计断言（设计锚点） | 代码实际（代码锚点） | 状态 | 证据强度 |
| --- | --- | --- | --- | --- |
| IS-01 | 顶层闭合表按代分层叠加，v2/v3 只增不改 | `packages/domain/blueprint/src/schema.ts:241`、`:394-397`、`:411-414` 三段展开 | 符合 | 静态阅读 |
| IS-02 | v3 相对 v2 的形状差恰为 `teamHardEnvelope` 一键 | `schema.ts:411-414` 只追加该键 | 符合 | 静态阅读 |
| IS-03 | v4 = v3 的冻结核心面 + 两个可选 v4 族 `toolBindings` 与 `memberIoCeilings`（T13 #12，`docs/design/04-decision-register.md:401`；`docs/BLUEPRINT-VERSIONS.md:38`）；更早的 v4 Schema ADR 只列 `toolBindings` 一族（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:49-52`），该单族读法已被取代（`04` T2 #5） | `blueprint-v4.ts:93-97` 同时追加 `toolBindings` 与 `memberIoCeilings` | 符合 | 静态阅读 |
| IS-04 | v5 相对 v4 的形状差恰为一个 `reviewRouting` | `blueprint-v5.ts:47-51` 只追加该键 | 符合 | 静态阅读 |
| IS-05 | `reviewRouting` 族的闭合字段为 `enabled`、`officerTemplateId`、`ordinaryToolApprovals`、`whenOfficerUnavailable` 四项（`docs/BLUEPRINT-VERSIONS.md:37`；作者面示例见 `docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:167-180`） | `blueprint-v5.ts:53-58` 定义四字段闭合集，`:175-247` 对缺失逐字段拒绝（全部必填由代码施加） | 符合 | 静态阅读 |
| IS-06 | 执行面是三个轴，含 `assurance`（CAND D-05，`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:52-54`；D-08 点名 `assurance.level`，`:77-79`） | `blueprint-v4.ts:123` 闭合表只有两键 | 不符 | 静态阅读 |
| IS-07 | 拒绝文案应与闭合表一致 | `blueprint-v4.ts:349`、`:354` 仍写"三轴含 `assurance`" | 不符 | 静态阅读 |
| IS-08 | v2 提案的执行面三键按名拒绝（D-02…D-11「删除字段按名拒」，`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:110`） | `blueprint-v4.ts:127-131` 列表 + `:352-355` 逐键 `removed-field` | 符合 | 静态阅读 |
| IS-09 | 运行集为 3/4/5（CANON §2） | `schema.ts:95` = `[3, 4, 5]` | 符合 | 实测 |
| IS-10 | 定义集 1–5（CANON §2） | `schema.ts:121` = `[1, 2, 3, 4, 5]` | 符合 | 实测 |
| IS-11 | 退役集由 `DEFINED − SUPPORTED` 派生 | `schema.ts:148-151` 为 `filter` 派生，实得 `[1, 2]` | 符合 | 静态阅读 |
| IS-12 | 文档与常量一致（同一 docblock 记录集合演进） | `schema.ts:58-62` 写 `[1,2,3]`，但同句自带限定"for the temporary PR1-PR6 implementation bridge only"；`:95` 本刻为 `[3,4,5]` | 文档滞后 | 静态阅读 |
| IS-13 | 版本围栏由独立脚本承担（`packages/domain/blueprint/src/schema.ts:64-67` 称其在 PR1 尚不存在） | `scripts/verify-blueprint-version-clean.mjs` 在树内，1,501 行（`scripts/verify-blueprint-version-clean.mjs:1`）；原文限定"at PR1" | 文档滞后 | 实测 |
| IS-14 | v5 解析器的激活状态以该文件头部叙述为准（`blueprint-v5.ts:4-10`） | 头部以过去时叙述一次激活（"was DORMANT through PR1" → "adds `5`" → "joins … at the two dispatch points"）；本刻 `schema.ts:95` 已含 `5`、`packages/domain/blueprint/src/validate.ts:137-146` 已导入 | 文档滞后 | 静态阅读 |

### 1.1 逐条说明

- **IS-01**：三段闭合表用展开运算符串联（`...BLUEPRINT_TOP_LEVEL_FIELDS`、`...BLUEPRINT_TOP_LEVEL_FIELDS_V2`），后代段只在自己的数组里追加，因此"只增不改"在语法层成立，不需要逐键比对。
- **IS-02**：v3 段（`schema.ts:411-414`）在 v2 段基础上只多一个字符串元素，`:399-409` 的注释把"闭合性"与"必填性"分开写，说明这两件事在两个不同的校验处落地。
- **IS-03**：代码侧两族（`blueprint-v4.ts:93-97`），注释自述"the SECOND v4-only family"（`blueprint-v4.ts:62-64`）；设计侧当期裁决同样是两族（T13 #12，2026-12-03 定 v4 = v3 + 可选 `toolBindings` + 可选 `memberIoCeilings`）。更早的 v4 ADR 只列 `toolBindings` 一族（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:49-52`），已被取代。本条曾按该 ADR 的"单族"表述判不符，翻正理由见 §10.1。
- **IS-04**：v5 段（`blueprint-v5.ts:47-51`）同样只追加一个键，`:43-45` 的注释把该族称作"the one additive v5 top-level family"。
- **IS-05**：四字段闭合集在 `:53-58` 定义；`:175-247` 的逐字段校验对缺失分别抛出，因此"全必填"是可逐字段验证的，不是由注释声明的。
- **IS-06**：`blueprint-v4.ts:122` 的注释里 "three" 指**被移除**的三个键（`kind`/`adapterId`/`runnerId`），`:123` 的数组只有 `implementationOrigin` 与 `executionBoundary` 两项，`assurance` 不在其中，也不在 `:124-125` 的任何枚举里。
- **IS-07**：`:349` 写 "must be a record declaring the three-axis axes"，`:354` 的 `removed-field` 文案把 `assurance` 与两个现存轴并列为合法三轴。同一文件的 `:123` 与 `:349`/`:354` 因此互相矛盾，无需外部证据即可判定。
- **IS-08**：拒绝是**按名字**进行的：`:352-355` 遍历 `exec` 的键，命中 `:127-131` 的三个被移除名字即推 `removed-field`。这与"未知字段一律拒绝"是两种不同机制，本条只断言按名拒绝这一支成立。
- **IS-09**：`schema.ts:95` 处的数组字面量就是运行集本身，`:87-93` 的注释记录 v5 通过"与 v4 翻档同一个一行式加入"进入该集合。
- **IS-10**：`:121` 的数组字面量为 `[1, 2, 3, 4, 5]`；`:108-112` 解释 `5` 必须同时进两个集合，否则 `max(DEFINED) + 1` 的探针会渲染出本 build 已能运行的版本。
- **IS-11**：`:148-151` 直接对 `DEFINED` 做 `filter`，减去 `SUPPORTED` 的成员。这是"派生而非手写"的唯一实现点，两条注释（`:130-141`）逐条说明了派生带来的两个后果。
- **IS-12**：`schema.ts:55-93` 是一段按时间顺序累积的 docblock，`3` 那一节（`:57-62`）把本集合的取值限定为"for the temporary PR1-PR6 implementation bridge only"，即该句只对一个已经过去的实施桥接期成立。同一 docblock 的后续段（`:75-93`）继续记录 `[3,4]` 与 `[3,4,5]` 两次翻档，`:95` 是此刻的常量。按写作时点读无相反事实，按此刻读则文本已过期，故记文档滞后。
- **IS-13**：`:64-67` 的时点限定是原文自身给的（"which PR7 owns and which DOES NOT EXIST YET at PR1"），句尾的祈使"do not go looking for it"也只指向 PR1 那个时点。脚本已在树内且规模可测（1,501 行），说明该限定描述的是过去状态而非当前矛盾。
- **IS-14**：`blueprint-v5.ts:4-10` 先写"this parser was DORMANT through PR1"（过去时），紧接写明激活轮"adds `5` … and joins this parser at the two dispatch points in validate.ts"。这是对激活动作的记述，不是"自述休眠"的当前状态声明；对照 `schema.ts:95` 已含 `5`、`packages/domain/blueprint/src/validate.ts:137-146` 已导入 `validateBlueprintV5Document`，三处一致。

## 2. 没有权威 YAML 形状的字段（IS-15–IS-23）

本节的共同结构是：**语义层可能已有裁决，键名与条目形状层无裁决**。判为"未设计"指的是后两层，不是"整个字段凭空出现"。

| 编号 | 设计断言（设计锚点） | 代码实际（代码锚点） | 状态 | 证据强度 |
| --- | --- | --- | --- | --- |
| IS-15 | 设计未规定 `memberIoCeilings` 条目的**闭合字段**：族名与语义有裁决（`docs/BLUEPRINT-VERSIONS.md:38` 的 "per-Member read/write/network ceiling, closed `templateId` reference"），`io` 子形状没有（`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:61-69` 只写"加最小作者字段"） | `blueprint-v4.ts:87` 定义族名、`:90` 定义闭合条目 `['templateId', 'io']` | 未设计 | 静态阅读 |
| IS-16 | 同上，无条目形状裁决 | `blueprint-v4.ts:90` 两键 + `:184-191` 接口 | 未设计 | 静态阅读 |
| IS-17 | v2 只裁决三级 requirements 语义，不出现键名（`docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:725-757`） | `schema.ts:394-397` 接受；`validate.ts:1435-1440` 校验 | 未设计 | 静态阅读 |
| IS-18 | 架构只给"不引用不存在的字段"，无条目形状（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:385`） | `validate.ts:1590-1591` 只 `takeArray`；闭合字段集在 `:1596` `assertNoUnknownFields`，`id` 必填在 `:1597` `requireField` | 未设计 | 静态阅读 |
| IS-19 | 设计文档未规定 `policyStates.fields` 引用白名单是否随代际扩展（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:49-52` 的 v4 增量清单只列 `toolBindings` 一族；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:385` 对 PolicyState 只要求"不引用不存在的字段"） | `schema.ts:445-457` 白名单冻结在 v1 视角 | 未设计 | 静态阅读 |
| IS-20 | `capabilityPolicy` 无键名/取值/优先级裁决（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:358`） | `validate.ts:1671-1683` 开放域到 allow 或 deny 的映射 | 未设计 | 静态阅读 |
| IS-21 | 设计侧精确 YAML 被自标"不是现有合法 YAML"（`docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:167-180`） | `blueprint-v5.ts:53-58` 与 `:170-247` 为唯一精确文法 | 未设计 | 静态阅读 |
| IS-22 | 作者绑定键是概念四元组，不得把内部类型名当 YAML 键（CAND D-04，`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:43-50`） | `blueprint-v4.ts:100` 五键，无 `realmId`/`memberScopeKey` | 不符 | 静态阅读 |
| IS-23 | 设计正本的强校验清单与作者面示例均不解释"ask 必须有 `request-control`"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:380-388`、`.agents/skills/team-blueprint-authoring/SKILL.md:330-342`） | `validate.ts:1502-1556` 整文档拒绝 | 未设计 | 静态阅读 |

### 2.1 逐条说明

- **IS-15**：判"未设计"只需证明"语义裁决 → 键名裁决 → 形状裁决"这条链缺一环。此处的族名与语义都有设计侧裁决（`docs/BLUEPRINT-VERSIONS.md:38`），缺的是条目闭合字段与 `io` 子形状两层；代码侧 `blueprint-v4.ts:90` 的 `['templateId', 'io']` 是这两层的唯一来源。
- **IS-16**：条目闭合为两键（`blueprint-v4.ts:90`），接口在 `:184-191`。注释 `:74-81` 自述"REUSE, NOT A SECOND LANGUAGE"，即复用 `toolBindings[].io` 的词汇——这说明形状是从相邻族借来的，不是新裁决的。
- **IS-17**：设计侧给的是"Team/Leader/MemberTemplate 三级 requirements"的语义与"v1 reader 不变"的裁决，键名不在其中。代码侧 `schema.ts:394-397` 接受该键，`validate.ts:1435-1440` 仅在 `schemaVersion >= 2` 时取数组。
- **IS-18**：架构只给一句"PolicyState 不引用不存在的字段"，条目形状（`id` / `description` / `fields`）与 `id` 唯一性规则都不在其中。代码侧三件事分三处：`:1590-1591` 只取数组，闭合字段集由 `:1596` 的 `assertNoUnknownFields` 施加，`id` 必填由 `:1597` 的 `requireField` 施加。
- **IS-19**：`:445-457` 的白名单不含 `teamRequirements`，也不含任何 v3/v4/v5 新族。因此后加字段无法被 policy state 引用——这是白名单未随代际扩展的直接后果。设计侧没有任何规定这条白名单是否随代际扩展：v4 ADR 的增量清单只写 `toolBindings` 一族，Architecture 的强校验清单对 PolicyState 只有"不引用不存在的字段"一句。故记"未设计"，不记"不符"——不存在可指认的相反裁决。
- **IS-20**：设计侧把它列为语义类别"Team-owned ordinary capability policy"，不给键名、取值，也不给它与模板 `capabilities` 的优先关系。代码侧是开放的域到二值映射，`:1682` 的文案只约束键为小写 slug。
- **IS-21**：特殊之处是设计侧主动声明自己的示例非法（`docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:167`）。于是"唯一可照抄的形状"落在作者文档而非设计正本，判未设计而非不符。
- **IS-22**：两侧描述的是不同层——设计说的是解析期概念键，代码给的是作者面 YAML 键。记"不符"而非"未设计"，因为设计文档把两层混写成了同一个键，这是可指认的相反事实。注释 `:66-72` 明确 `owner` 不是 `MemberIdentity`。
- **IS-23**：锚点同时给出豁免边界（Leader 豁免、`permissions.default: 'ask'` 不触发），说明该不变量是有意设计的硬约束，只是没有落到任何设计文档。`packages/domain/blueprint/src/validate.ts:1550` 的拒绝码是 `MEMBER_ASK_WITHOUT_CONTROL`。

## 3. 三个 envelope 族与判定期读取（IS-24–IS-30）

| 编号 | 设计断言（设计锚点） | 代码实际（代码锚点） | 状态 | 证据强度 |
| --- | --- | --- | --- | --- |
| IS-24 | Team 自治边界由 Blueprint envelope、MemberTemplate envelope、PolicyState envelope 共同定义，Leader/router/automation 不得越过 Team autonomy envelope（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1443-1456`、`:2891`；设计语义经代码注释转述） | `schema.ts:241-257` 接受；`admission/envelope.ts:100`/`:111` 读 deny/allow，`:205`/`:213` 于 `leaderExecEnvelopeOps` 再读；`activation/checks.ts:575`/`:578` 于 `computeOverlayBounds` 读两者 | 符合 | 实测 |
| IS-25 | 成员上界是 Team envelope 与模板 envelope 的交；MemberTemplate 不越模板 envelope（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1443-1456`、`:1562`；设计语义经代码注释转述） | `schema.ts:251` 接受；`admission/envelope.ts:104` 按 `templateId` 查找，`:207` 取 Leader 模板条目；`activation/checks.ts:573` 同 | 符合 | 实测 |
| IS-26 | v3 起 `permissionMutationEnvelope` 必填 | `validate.ts:1574-1576` 两个 `requireField` | 符合 | 静态阅读 |
| IS-27 | v3 起 `teamHardEnvelope` 必填、无隐式默认 | `validate.ts:1574-1576`、`:1583-1587` | 符合 | 静态阅读 |
| IS-28 | 两份 envelope 的诊断互不指错 | `validate.ts:696-702` 分段，refusal 不跨族 | 符合 | 静态阅读 |
| IS-29 | 判定期应读当前文档（设计"交叠是逻辑的、活的"，`docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:24`） | `overlay-decision.mjs:1-10` 自述只能 REMOVE，判定读编译冻结绑定 | 部分 | 静态阅读 |
| IS-30 | Member 上界须有作者载体并被解析 | `compile.ts:115` 调 `findMemberIoCeiling`，缺席即 `MEMBER_CEILING_UNDECLARED` | 符合 | 静态阅读 |

### 3.1 逐条说明

- **IS-24/IS-25**：设计侧给出的是边界层级——Team 自治边界由 Blueprint envelope、MemberTemplate envelope、PolicyState envelope 共同定义（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1443-1456`），Leader/router/automation 不得越过 Team autonomy envelope（`:2891`）；"Team ∩ 模板 ∩ 实例覆写"这一精确交叠公式只写在代码模块头（`packages/runtime/admission/envelope.ts:1-31`），设计语义经代码注释转述。代码侧有两套独立读点：调用方判定在 `admission/envelope.ts:100`（team deny）、`:104`（按 `templateId` 找成员条目）、`:111`（team allow）三处，函数是 `callerEnvelope`（`admission/envelope.ts:89`）；Leader 的 exec 令牌上界在 `:205`、`:207`、`:213`（`leaderExecEnvelopeOps`）。另一处读点在激活侧：`activation/checks.ts:572` 的 `computeOverlayBounds` 在 `:573` 找成员条目、`:575` 取 team deny、`:578` 遍历 team allow，函数头注释写着"in-bounds only when BOTH envelopes allow it"。因此两族是"schema 接受 + 生产读取"。这两个读点都不在 `packages/runtime/src/` 下：`packages/runtime/` 除 `src/` 外还有 `admission/`、`activation/`、`governance/`、`mutation/`、`messaging/`、`review-wake/` 等并列目录，本轮检索面覆盖全部这些目录（范围见证据边界 B 节）。
- **IS-24/IS-25 的术语边界**：这两个族与 `permissionMutationEnvelope` 不是同一概念，也不能按改名关系互推——前者是操作令牌的集合交，后者是每规则权限上界 `{operationClass, matcher, maximumEffect}`；`schema.ts:260-270` 记下了"两者不互读、无变换"的裁决。这一点由两侧读点各自独立落地：操作令牌族读在 `admission/` 与 `activation/`，权限上界族读在 `validate.ts:1574-1587`。
- **IS-26/IS-27**："必填"由同一处两条 `requireField` 实现，`:1566-1573` 的注释说明必填性是 v3 引入、而非形状引入。这是"形状差一个键、必填差一个键"两件事分开校验的落点。
- **IS-28**：`:696-702` 的注释写明"refusal inside `teamHardEnvelope` never blames `permissionMutationEnvelope`"，即两族的诊断是分段的。这让"看到某个 envelope 的拒绝文案"不会指向错误的族。
- **IS-29**：判"部分"是因为断言由两个要件组成——"读最新文档"与"交叠是逻辑的"。`overlay-decision.mjs:1-10` 的模块头明确写了持久 deny 在旧适配器被切除后失去决策侧效果，本模块只补 deny 一侧（`OVERLAY_POLICY` 的 `default: 'allow'` 在 `:52`，`EMPTY_VIEW` 的空 `deny` 在 `:55`）。因此第二个要件只对持久 deny 成立。
- **IS-30**：本节唯一把"设计空白"与"实现完整"连起来的条目——族名无设计源（IS-15），但一旦声明，解析与拒绝路径完整。`compile.ts:116-120` 对缺席的处理是显式拒绝，不是静默放行。

## 4. 权限面：L0–L3 与休眠内核（IS-31–IS-46）

| 编号 | 设计断言（设计锚点） | 代码实际（代码锚点） | 状态 | 证据强度 |
| --- | --- | --- | --- | --- |
| IS-31 | 权限面须暴露一个完整合并判定器 | `permission-plane.ts:147-157` 声明 `decisions` 字段 | 符合 | 静态阅读 |
| IS-32 | 判定器在装配时构造 | `permission-plane.ts:283` `decisions:` 实参 | 符合 | 静态阅读 |
| IS-33 | 判定器应被活路径调用（`root.ts:931` 注释如此断言） | 全仓 `.decisions.decide` 共 32 处，全部在 `packages/runtime/test/` 下 3 个测试文件（`a3p4-permission-lifecycle-e2e.test.ts` 21 处、`a3p4-pr4-production-entry-regression.test.ts` 10 处、`a4p7-live-descendant-authority.test.ts` 1 处）；生产目录为零 | 未接线 | 实测 |
| IS-34 | 注释不得断言不存在的接线 | `root.ts:931` 称活路径在 pre-execute 点读 `decisions` | 不符 | 静态阅读 |
| IS-35 | Alpha.5 P2 内核应作为真实构件维护 | `packages/runtime/tool-admission/` 六个 `.ts` 模块齐备 | 符合 | 实测 |
| IS-36 | 内核应被装配进产品 | `tool-admission/index.ts:30-32` 自述 dormant、无 shipped glue 导入 | 未接线 | 实测 |
| IS-37 | 单次授予应走 grant mint/consume | `ptc-escalation-row.mjs:85` 导入 `mintOperationGrant`，经 `host.ts:2749-2750` 可选装配 | 部分 | 实测 |
| IS-38 | 统一 admission kernel 应被调用 | 全仓无生产 import（仅 `diag-call-chain.mjs` 的路径表与注释） | 未接线 | 实测 |
| IS-39 | per-effect 合法性 + 批量全或无应生效 | `approval-case.ts` 存在且完整，无生产 import | 未接线 | 实测 |
| IS-40 | assurance 等级须运行时先验 | `assurance-runtime.ts` 无生产 import | 未接线 | 实测 |
| IS-41 | `packages/permission/**` 必须 SPLIT，不得当作 Team 必备基座（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:1055` 标题、`:1180` 分类表；`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:870`） | `ls packages` 得九个顶层包（client / contracts / domain / legacy / remote / runtime / storage / testkit / tools），无 `permission` | 符合 | 实测 |
| IS-42 | 权限实现按层分散在 `packages/{domain,runtime,tools}`，不集中到单一包（`03-rejected-designs.md:391-398`） | 权限文件分布在 `runtime/operation-permission/`、`permission-governance/`、`permission-lifecycle/`、`permission-notification/`、`src/plugin/permission-plane.ts`、`vnext/overlay-decision.mjs`、`effective-policy/`、`governance/`，管理面另有 `client/src/model/permission-administration.ts` | 符合 | 实测 |
| IS-43 | 编译入口应只有一个（`product-assembly.ts:23` 模块头称其为 the ONE 编译入口） | 直接标识符检索只命中 `product-assembly.ts:109` 导入、`:1379` 调用 | 证据不足 | 实测 |
| IS-44 | 持久规则只应 REMOVE，不应放大 | `overlay-decision.mjs:2-9`、`:52`、`:55` 三处一致 | 符合 | 静态阅读 |
| IS-45 | 持久规则在提交成功后取得权威：设计把提交路径写成"读最新快照并 CAS → 构建计划全量快照 → 追加"（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:341-349`），并写"PermissionOverlay authority appears only after successful commit"（`:1007`） | 活路径叠层只表达 deny：`overlay-decision.mjs:31-37` 写"A durable ALLOW can never widen the compiled lane"（模型差异，非缺接线） | 不符 | 静态阅读 |
| IS-46 | 成员创建应有唯一铸造点 | `roster.ts:140` 无生产调用方（调用方仅 testkit 与测试） | 未接线 | 实测 |

### 4.1 逐条说明

- **IS-31/IS-32**：接口把权限面拆成三部分——`currentCallFacts`（可选）、`mutation`（写）、`decisions`（读）。`decisions` 的实现由 `createPermissionDecisionLane` 在装配处注入，`permission-plane.ts:283` 是对象字面量里的键。接口与装配都齐，这是判"符合"的依据。
- **IS-33**：检索 `.decisions.decide` 共 32 处命中，全在 `packages/runtime/test/` 下三个文件：`a3p4-permission-lifecycle-e2e.test.ts`（21 处）、`a3p4-pr4-production-entry-regression.test.ts`（10 处）、`a4p7-live-descendant-authority.test.ts`（1 处）；`packages/` 生产目录为零。这是"已造好、未插上"的典型形态，故记未接线而非不符。
- **IS-34**：`root.ts:931` 的注释原文断言"the live glue consults `permissionPlaneRef.current.decisions` at the pre-execute decision point"。这是本树里唯一声称"活路径会读它"的文字，而同一检索否证了这句话。两者只能有一个成立，故记不符。
- **IS-35**：`find packages/runtime/tool-admission -name '*.ts'` 得六个模块：`admission-kernel.ts`、`approval-case.ts`、`assurance-runtime.ts`、`clock.ts`、`grant-mint.ts`、`index.ts`，另有 `README.md`。模块齐备这一事实本身为实测。
- **IS-36**：`index.ts:30-32` 自述"no shipped glue imports this barrel yet"，这是包作者自己写下的休眠声明，与实测（barrel 无生产导入方）同向。
- **IS-37**：判"部分"而非"未接线"的原因是区分了粒度：`grant-mint.ts` 被包外的 `live/ptc-escalation-row.mjs:85` **按文件**直接导入（不是按 barrel），而 `host.ts:2749-2750` 在 `glue.createPtcEscalationRouter` 存在时装配该行，`agent-bindings.mjs:440` 转出该工厂。可达性因此取决于注入的 glue，不以静态阅读定论。
- **IS-37 的准确表述**：因此"整包零生产调用"是不准确的。准确的说法是：**barrel 零导入，`grant-mint` 一个模块经 PTC 升级行可达，其余五个模块无生产导入方**。
- **IS-38/IS-39/IS-40**：三者的检索结果相同——除 `scripts/diag-call-chain.mjs` 的路径表（`:101-102`、`:115-116`）与注释外，`admission-kernel.ts` / `approval-case.ts` / `assurance-runtime.ts` 无生产导入方。`admission-kernel.ts:117-128` 内部导入 `clock.js`、`assurance-runtime.js`、`approval-case.js`、`grant-mint.js`，即内核是全包的汇合点，但汇合点本身也没有外部调用方。
- **IS-41**：冻结计划把该路径的处置写成 `SPLIT`，并有一节专名标题"`packages/permission/**`：必须 SPLIT，不得误当 Team"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:1055`、分类表 `:1180`）；TaskDecomposition 的 P1-T2 目标是把该路径归为 downstream generic capability 而非 Team mandatory substrate（`:870`）。"单一 `packages/permission/**` 作为 Team 权限落点"已在 `03-rejected-designs.md:374-400` 记为被否决主张。本仓 `ls packages` 得九个顶层包（client/contracts/domain/legacy/remote/runtime/storage/testkit/tools），无 `permission`，即设计要求的 SPLIT 形态。
- **IS-42**：文件名检索（生产、非测试、非 `dist`）的分布就是设计要求的"按层分散"：`packages/runtime/` 下四个 permission 功能目录（`operation-permission/`、`permission-governance/`、`permission-lifecycle/`、`permission-notification/`）、`packages/runtime/src/plugin/`（`permission-plane.ts`、`s6-live-overlay.ts`、`vnext/overlay-decision.mjs`）、`packages/runtime/effective-policy/` 与 `governance/`，管理面另有 `packages/client/src/model/permission-administration.ts`。`03-rejected-designs.md:393-395` 的收束句正是"Team 侧权限实现落在 `packages/{domain,runtime,tools}` 三处"。本条只断言"分散"这一可测事实，不断言具体处数；client 侧那一件是管理界面模型，不计入三处。
- **IS-43**：已查的是直接标识符检索——`packages/`、`scripts/`、`tests/` 下 `*.ts` / `*.mjs`（排除 `dist/` 与 `node_modules/`）中 `compileMemberPolicy` 的命中：`product-assembly.ts:109` 导入、`:1379` 调用，`member-io-policy/src/index.ts:16` 再导出，其余命中在测试文件；`live/a5sf-governed-realm.mjs:33` 与 `product-assembly.ts:23` 是注释提及。缺的是三层事实，缺任一层都不能断言"只有一个"：`packages/runtime/dist/` 的编译产物、经 barrel 再导出后的别名调用、运行期动态 import 拼出的模块图。故记证据不足，不作真假判定。
- **IS-44**：`overlay-decision.mjs:2-9` 的模块头写"it can REMOVE authority, never grant it"，`:52` 的策略默认值是 `allow`，`:55` 的空视图是空 `deny` 列表。三处一致，故记符合。
- **IS-45**：与 IS-44 不矛盾，两者是同一模块的两个方向——模块作者有意只做限制器（IS-44 符合），其后果是持久 allow 在决策侧没有效果（IS-45 不符）。`overlay-decision.mjs:31-37` 把这条后果写成契约："the admission port's contract is deny | no-opinion | undefined … A durable ALLOW can never widen the compiled lane"；设计侧的提交路径是"读最新快照并 CAS → 构建计划全量快照 → 追加"（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:341-349`），并把"提交成功"写成持久规则取得权威的时点：`PermissionOverlay authority appears only after successful commit`（`:1007`）。因此这是设计断言与实现契约之间的相反事实，起因是编译期上界与运行时规则两种模型并存，不是构件缺接线；持久 allow 生效的路径是重新编译绑定，叠层不表达它。
- **IS-46**：`roster.ts:140` 是领域层唯一铸造点，调用方只有 `packages/testkit/domain/src/scenario.ts:155`、`packages/testkit/test/**`（`t6-3-lifecycle-matrix.test.ts:69`、`t6-7-fresh-per-delegation.test.ts:214/243/265`、`t6-9-negative-matrix.test.ts:138/294/307`）与 `packages/domain/test/**`，全为测试、未接线。真实写路径在存储供给链（IS-47），两者都叫"创建成员"但承担不同不变量。

## 5. 生命周期与存储（IS-47–IS-55）

| 编号 | 设计断言（设计锚点） | 代码实际（代码锚点） | 状态 | 证据强度 |
| --- | --- | --- | --- | --- |
| IS-47 | 成员记录的持久化发生在供给链 | `packages/storage/provisioning/coordinator.ts:522` `ensureMemberRecord`，由 `:389`/`:404` 调用 | 符合 | 静态阅读 |
| IS-48 | 记录写入是 check-then-apply，不重指 child | `packages/storage/provisioning/coordinator.ts:523-533` 同 child 跳过、异 child 报错 | 符合 | 静态阅读 |
| IS-49 | 仓储层用 DTO 工厂构造输入 | `repositories/member-instances.ts:61` `createMemberInstanceRecord` | 符合 | 实测 |
| IS-50 | TeamDomain 单一域 | `stores.ts:42` `TEAM_DOMAIN_NAME = 'team_domain'` | 符合 | 静态阅读 |
| IS-51 | 十张表按规范创建序 | `stores.ts:98` = 九张基线 + 一张追加 | 符合 | 静态阅读 |
| IS-52 | 域 schema 版本号 | `stores.ts:61` `TEAM_DOMAIN_SCHEMA_VERSION = 2`，`:64` 支持集 `[2]` | 符合 | 实测 |
| IS-53 | 加表应升版本，或显式声明为追加（析取） | `stores.ts:61` 版本仍为 2；`:51-53` 逐字声明"did NOT change this number: same-version table additions are additive upstream"；`:92` 表名常量、`:95` 列入 `TEAM_DOMAIN_ADDITIVE_STORES` | 符合 | 静态阅读 |
| IS-54 | 追加表的 L2 stamp 可 bootstrap | `stores.ts:95-96` 列入 `TEAM_DOMAIN_ADDITIVE_STORES` | 符合 | 静态阅读 |
| IS-55 | 追加只允许"表为空"时发生 | `stores.ts:84-91` 注释声明约束；实装在 `repositories/team-domain.ts`（本轮只确认文件存在，未逐行读） | 证据不足 | 静态阅读 |

### 5.1 逐条说明

- **IS-47**：`ensureMemberRecord` 定义在 `coordinator.ts:522`，在 `:389`（既有 child 分支）与 `:404`（新 child 分支）各调一次。这是"记录必须先于绑定存在"的实现点。
- **IS-48**：check-then-apply 排除的是"同一 (root, instance) 被重新指向另一个 child"，错误文案在 `:526-530` 写明"the durable child is never re-pointed"；同 child 直接 `return`（`:532`）表示"已应用一次，不再重写"。
- **IS-49**：`repositories/member-instances.ts:61` 调 `createMemberInstanceRecord`，即仓储层用的是契约层 DTO 工厂，不是领域层铸造点。这是 IS-46 的对照事实。
- **IS-50**：`TEAM_DOMAIN_NAME = 'team_domain'` 是域名字的唯一来源，存储以该名字开域。
- **IS-51**：`:98` 的数组是"九张基线 + 追加"的拼接，`:75-84` 的基线列表按规范创建序排列，追加表固定排在最后。
- **IS-52**：版本常量为 `2`，支持集为 `[2]`。`:57-59` 的注释说明"域级 stamp 由 seam 强制，持久域版本不同即 `SCHEMA_VERSION_MISMATCH`"。
- **IS-53**：断言是析取——"升版本"或"显式声明为追加"满足其一即可。`:51-53` 把第十张表的选择写成整句声明："The tenth store `permission_overlays` (Alpha.3 PR1) did NOT change this number: same-version table additions are additive upstream"，`:95` 又把该表登记进 `TEAM_DOMAIN_ADDITIVE_STORES`。第二支由此成立，故记符合；不升版本是有意选择，不是遗漏。
- **IS-54**：追加集合只有一个成员，它与 `TEAM_DOMAIN_ADDITIVE_STORES` 的用途是"允许 bootstrap 该一张表的 L2 stamp"。
- **IS-55**：已查的是声明侧——`stores.ts:84-91` 的注释给出三重要件（只对该表、只在表为空时、只 bootstrap 一条 L2 stamp 行），并指向 `repositories/team-domain.ts`。缺的是实现侧：本文件（`stores.ts`）不含 bootstrap 逻辑，而 `repositories/team-domain.ts` 本轮只确认存在（17,753 字节），未逐行读其"表为空"判定与写回顺序。因此"约束确实被实现"这一判断缺证据，记证据不足而非部分——不是两侧结论不同向，是只有一侧被读到。

### 5.2 四条必须一起读的断言

IS-52、IS-53、IS-54、IS-55 单独看任一条都会得出错误结论——只看 IS-52 会读成"加了表却没升版，属违规"，只看 IS-54 会读成"版本没升所以没有新表"，只看 IS-55 会把注释里的约束当成已验证的实现。四者的关系是：版本常量保持 2（IS-52 符合）、加表以整句声明为追加（IS-53 符合）、追加表显式登记（IS-54 符合）、bootstrap 只对该表且只在表为空时发生（IS-55，实现侧未读，证据不足）。`stores.ts:51-53` 把前两者写成一句"same-version table additions are additive upstream"，这是理解本节的关键句。

## 6. 合并门与工程事实（IS-56–IS-62）

| 编号 | 设计断言（设计锚点） | 代码实际（代码锚点） | 状态 | 证据强度 |
| --- | --- | --- | --- | --- |
| IS-56 | 合并门是单命令、单 verdict token、固定 leg 序 | `ci-pr-gate.mjs:167-180` 十二项常量数组 | 符合 | 实测 |
| IS-57 | 产品门只跑 11 条 leg | `eb3-ci-manifest.json:595-607` 的 `productLegs` 数组十一项 | 符合 | 实测 |
| IS-58 | 第 12 条 leg 不进产品门 | `ci-pr-gate.mjs:179` `census` 在 `LEG_ORDER` 内（`:180` 是数组收尾的 `]`）、`productLegs` 内无它 | 符合 | 实测 |
| IS-59 | 当前合同六字段有唯一指针 | `current-authority.json` 两键，`snapshot_version=as20261109r1` | 符合 | 实测 |
| IS-60 | 权威快照不可变、逐个追加 | `authority-snapshots/` 六个文件，最高为 `as20261109r1` | 符合 | 实测 |
| IS-61 | 证据文件有 1 MiB 上限 | 常量在 `scripts/eb3-evidence-guard.mjs:95`（`BOUND_BYTES = 1024 * 1024`） | 符合 | 静态阅读 |
| IS-62 | 团队工具共 16 个（14 字面 + 2 生成） | `packages/tools/src/tools.ts:1901-1918` 的 `createTeamTools` spec 数组共 16 项：`:1902-1914` 为 13 项字面 spec（函数体在 `:532` 起至 `:1396`），`:1917` 为 `shellTaskSpec()`（定义 `:1729-1898`），`:1915`/`:1916` 为两次 `permissionSpec`（定义 `:1519`，名字在 `:1529` 按动词组装）；动作名常量经 `packages/runtime/action-router/effects.ts:112` 导入 | 符合 | 实测 |

### 6.1 逐条说明

- **IS-56**：实测内容是十二项数组本身与顺序，不是门是否通过。顺序为 `graph-parse`、`kit-home-guard`、`state-freshness`、`temporary-markers`、`append-only-log`、`install`、`eb3-governance`、`blueprint-fence`、`typecheck`、`lint-identities`、`artifacts-at-head`、`census`。凡把 `append-only-log` 排在 `state-freshness` 之前的记载都与这一数组不符。
- **IS-57/IS-58**：共同定义"11 vs 12"的关系——产品门取 `LEG_ORDER` 的前十一项，`census` 只出现在完整门里。因此"11 条产品 leg、12 条合并门 leg"是同一数组的两个切片，不是两套清单。
- **IS-59/IS-60**：两个独立事实——指针文件只有一个（两键：`content_digest` 与 `snapshot_version`），快照目录六个版本并存（`as20261025r1`、`as20261026r1`、`as20261102r1`、`as20261105r1`、`as20261105r2`、`as20261109r1`）。指针指向最后一个。
- **IS-61**：上限常量 `BOUND_BYTES = 1024 * 1024` 在证据守门脚本内（`scripts/eb3-evidence-guard.mjs:95`），本条为静态阅读。
- **IS-62**：实测内容是"数得出来"这一层——`createTeamTools` 的 spec 数组是同一处的闭合字面量，16 项逐项可读：13 项直接调用字面 spec 函数（`listMembersSpec` 到 `archiveMemberSpec`，函数体自 `packages/tools/src/tools.ts:532` 起、`:1396` 止；最后一个 spec 函数声明于 `:1344`），第 14 项是 `shellTaskSpec()`（`:1729-1898`），2 项是 `permissionSpec('grant')` 与 `permissionSpec('revoke')` 两次调用，该工厂定义在 `:1519`，工具名 `team_grant_permission` / `team_revoke_permission` 在 `:1529` 由 `verb` 选出。链路一端另有 `packages/runtime/action-router/effects.ts:112` 从 `../admission/actions.js` 导入 `ACTION_NAMES`，`:394` 起逐分支消费。本行不断言任何工具的行为，只断言这 16 个名字在树内可逐一清点。

## 7. 汇总

### 7.1 状态分布

| 状态 | 条数 | 编号 |
| --- | --- | --- |
| 符合 | 36 | IS-01、02、03、04、05、08、09、10、11、24、25、26、27、28、30、31、32、35、41、42、44、47、48、49、50、51、52、53、54、56、57、58、59、60、61、62 |
| 不符 | 5 | IS-06、07、22、34、45 |
| 未接线 | 6 | IS-33、36、38、39、40、46 |
| 未设计 | 8 | IS-15、16、17、18、19、20、21、23 |
| 部分 | 2 | IS-29、37 |
| 证据不足 | 2 | IS-43、55 |
| 文档滞后 | 3 | IS-12、13、14 |
| 合计 | 62 | — |

七个状态值互斥，一行只计一次；`部分` 与 `证据不足` 分开计数——前者是两个要件各自都已查过且结论不同向，后者是查得不全、不作判定（判据见 §0.1）。

### 7.2 三处最易被误读为"已具备"的结构

| 结构 | 为什么容易被读成已具备 | 实际 |
| --- | --- | --- |
| `permissionPlane.decisions` | 接口、装配、实现三件齐备，且 `root.ts:931` 有断言性注释 | 无生产调用方（IS-33/34） |
| `tool-admission` 包 | 六模块齐备、有 README、被层次审计列入清单 | barrel 零导入，仅 `grant-mint` 一处可达（IS-36/37） |
| `policyStates.fields` 的引用白名单 | 字段自身合规、白名单看着就是"字段全集的可引用子集" | 字面量冻结在 v1 时代的键，v2 起新增的顶层与模板字段都不可被引用（IS-19） |

### 7.3 两类空白与状态计数的对照

两个集合直接由状态列推出，与 §7.1 同口径，不另设"按主题"的分组：

- `【设计空白】` = 状态为 `未设计` 的条目，共 **8** 条：IS-15、16、17、18、19、20、21、23。全部落在第 2 节，即蓝图顶层字段与 policy state 的"键名 / 条目形状 / 取值集合"三层——语义层可能有裁决，这三层没有。
- `【实现空白】` = 状态为 `未接线` 的条目，共 **6** 条：IS-33、36、38、39、40、46。全部落在第 4 节，即权限判定器与成员铸造点：结构齐备、活路径无生产调用方。

对照关系：两个集合与 §7.1 的 `未设计 8`、`未接线 6` 逐条相等（8 + 6 = 14），因此"8 + 6"可以直接与状态表对读，不是另一套计数口径。

不属任一集合的条目与理由：`不符`（5 条）两侧都有对应结构、只是互相矛盾，不是"缺"——IS-19 虽按主题邻近"设计空白"，但 §7.1 中它的状态是 `未设计`，已计入上面 8 条；`不符` 里的 IS-22 有两个代码载体（作者绑定键条目与注释），按状态列不落在 `未设计` 里；IS-24、IS-25 状态为 `符合`（生产读取在 `admission/envelope.ts` 与 `activation/checks.ts`），IS-45 状态为 `不符`（模型差异，不是缺接线），三者都不落在 `未接线` 里。`文档滞后`（3 条）是文本时点问题，`证据不足`（2 条）不作判定，`部分`（2 条）两侧要件各自成立一部分，`符合`（36 条）不构成空白。

## 8. 锚点索引（按文件）

本表用于反向查找：给定一个文件，可以定位到哪些编号引用了它。

| 文件 | 行 | 编号 |
| --- | --- | --- |
| `packages/domain/blueprint/src/schema.ts` | 58-62、64-73、95、121、148-151、241-257、251、260-270、316-336、350、394-397、411-414、422、445-457 | IS-01、02、09、10、11、12、13、17、19、24、25、29 |
| `packages/domain/blueprint/src/blueprint-v4.ts` | 62-72、87、90、93-97、100、122-131、184-191、352-355 | IS-03、06、07、08、15、16、22 |
| `packages/domain/blueprint/src/blueprint-v5.ts` | 4-10、47-51、53-58、170-247、175-247 | IS-04、05、14、21 |
| `packages/domain/blueprint/src/validate.ts` | 137-146、696-702、1310、1374、1375、1435-1440、1502-1556、1574-1576、1583-1587、1590-1597、1671-1683 | IS-01、09、17、18、20、23、26、27、28 |
| `packages/domain/member/src/roster.ts` | 140 | IS-46 |
| `packages/runtime/src/plugin/permission-plane.ts` | 147-157、283 | IS-31、32 |
| `packages/runtime/src/plugin/vnext/root.ts` | 931、1434 | IS-21、34 |
| `packages/runtime/review-authority/evaluator.ts` | 121、192 | IS-21 |
| `packages/runtime/src/plugin/vnext/overlay-decision.mjs` | 1-10、31-37、52、55 | IS-29、44、45 |
| `packages/runtime/src/plugin/live/ptc-escalation-row.mjs` | 85 | IS-37 |
| `packages/runtime/src/plugin/host.ts` | 2749-2750 | IS-37 |
| `packages/runtime/src/plugin/vnext/agent-bindings.mjs` | 440 | IS-37 |
| `packages/runtime/tool-admission/index.ts` | 30-32 | IS-36 |
| `packages/runtime/tool-admission/admission-kernel.ts` | 117-128 | IS-38 |
| `packages/runtime/admission/envelope.ts` | 1-31、100、104、111、205、207、213 | IS-24、25 |
| `packages/runtime/activation/checks.ts` | 561-572、573、575、578 | IS-24、25 |
| `packages/runtime/member-io-policy/src/compile.ts` | 87、115、116-120 | IS-30 |
| `packages/runtime/team-services/src/product-assembly.ts` | 23、109、1379 | IS-43 |
| `packages/runtime/action-router/effects.ts` | 112、394 | IS-62 |
| `packages/tools/src/tools.ts` | 532、1380、1516、1526、1699-1715 | IS-62 |
| `packages/storage/provisioning/coordinator.ts` | 389、404、522、523-533、534-545 | IS-47、48 |
| `packages/storage/repositories/member-instances.ts` | 61 | IS-49 |
| `packages/storage/schema/stores.ts` | 42、51-53、61、64、72-82、84-91、92、95、98 | IS-50、51、52、53、54、55 |
| `scripts/ci-pr-gate.mjs` | 167-180 | IS-56、58 |
| `dev/ci/eb3-ci-manifest.json` | 595-607 | IS-57 |
| `dev/engineering/current-authority.json` | 1 | IS-59 |
| `dev/engineering/authority-snapshots/` | 六个文件 | IS-60 |
| `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md` | 1055、1180 | IS-41 |
| `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md` | 870 | IS-41 |
| `docs/design/03-rejected-designs.md` | 374-400 | IS-41、42 |

## 9. 未纳入本表的相邻项

以下条目与本表的断言相邻，但按本文的判据不计入 62 条，列出以说明边界，不表示其不重要。

| 项 | 不纳入的理由 |
| --- | --- |
| `policyStates` 在领域侧的形状（`domain/policy/src/types.ts`） | 与蓝图侧同名不同义，仅靠 `id` 集合耦合，属另一个对象，不是同一断言的代码侧 |
| `memberIoCeilings` 与"不加第三 envelope/rung"裁决的关系（`pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:60-66`） | 属可误读点而非事实冲突，判据要求"相反事实"才记不符 |
| 团队工具的具体清单与逐工具验收状态 | 属逐工具验收矩阵的内容，本文只核对总数这一维度（IS-62） |
| 五个端到端链路的逐段走向 | 属运行时链路测绘的内容，本文只核对链路两端的接线事实 |
| `s6-remote.ts` 的动作分发细节 | 属动作路由测绘的内容，与本表的"设计断言 × 代码实际"配对方式不同 |

## 10. 不符条目的原文对读

本节把 5 条判为"不符"的条目逐条摊开（IS-06、07、22、34、45），另单列一条曾判"不符"、后按更晚裁决翻正的条目（IS-03）：左侧是代码原文（逐字摘引，行号已核），右侧是设计侧原文。判据是"存在可指认的相反事实"，因此每条都必须能指出**两段互相排斥的文字**，而不是措辞差异。原文自带时点限定的三条（IS-12/13/14）不在此列：它们记"文档滞后"，因为按写作时点读并不存在相反事实。

### 10.1 IS-03：v4 顶层族数（已翻正）

- 代码注释（`blueprint-v4.ts:92`）逐字：`The closed v4 top-level key set: the frozen v3 table plus the TWO v4-only families.`
- 代码数组（`:93-97`）同时含 `BLUEPRINT_V4_TOOL_BINDING_FAMILY`（值 `toolBindings`，`:60`）与 `BLUEPRINT_V4_MEMBER_CEILING_FAMILY`（值 `memberIoCeilings`，`:87`）。
- 曾据以判"不符"的设计侧原文（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:49-52`）："v4 = 冻结的 v3 核心面 + 可选的 `toolBindings` 效果治理族"，只列一族。
- 翻正理由：该 ADR 的单族表述已被更晚裁决取代——T13 #12（2026-12-03）定 v4 = v3 + 可选 `toolBindings` + 可选 `memberIoCeilings`（`docs/design/04-decision-register.md:401`），`docs/BLUEPRINT-VERSIONS.md:38` 与 T2 #5 同口径；按当期设计集读，代码的两族闭合表正是裁决内容，故本条记 `符合`，单族 ADR 记为该主题的被取代版本。

### 10.2 IS-06 / IS-07：执行面的轴数

- 闭合表（`blueprint-v4.ts:123`）逐字：`export const BLUEPRINT_V4_EXECUTION_FIELDS = ['implementationOrigin', 'executionBoundary'] as const`
- 拒绝文案（`:354`）逐字含：`v4 records the three axes (implementationOrigin / executionBoundary / assurance), not kind/adapter/runner (D-05)`
- 记录类型拒绝文案（`:349`）逐字含：`must be a record declaring the three-axis axes`
- 设计侧（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:52-54`）：D-05 把执行面定义为三个轴，含 `assurance`；同文件 `:77-79` D-08 要求所有枚举严格并点名 `assurance.level`。
- 排斥点有三层：闭合表两键 vs 文案三轴（IS-06）；文案与闭合表在同一文件内互斥（IS-07）；设计侧三轴与闭合表两键相反。作者若照文案写入 `assurance`，会得到 unknown-field 拒绝，因为该键不在闭合表里。

### 10.3 IS-22：作者绑定键

- 代码条目（`blueprint-v4.ts:100`）逐字：`['owner', 'name', 'authorization', 'io', 'execution']`
- 代码注释（`:66-68`）逐字含：`toolBindings[].owner is the tool's authoring source, NOT a MemberIdentity`
- 设计侧（`pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:43-50`）：作者绑定键是概念四元组 `(realmId, memberScopeKey, owner, toolName)`，作用域绑定 Member/Domain。
- 排斥点：三个键（`realmId`、`memberScopeKey`、per-template 归属）在代码条目里都不存在；代码注释明确否认 `owner` 承担成员身份。两者对"作者该怎么写"给出不同答案。

### 10.4 IS-34：注释断言的接线

- `root.ts:931` 逐字含："The live glue consults `permissionPlaneRef.current.decisions` at the pre-execute decision point"
- 检索事实：全仓 `.decisions.decide` 的命中全部位于 `packages/runtime/test/` 下的三个测试文件（`a3p4-permission-lifecycle-e2e.test.ts` 21 处、`a3p4-pr4-production-entry-regression.test.ts` 10 处、`a4p7-live-descendant-authority.test.ts` 1 处）。
- 排斥点：注释断言"活路径会读"，检索显示"只有测试会读"。注释与代码在同一检出内互斥；这是本表里唯一一处"注释直接断言了不存在的接线"。

### 10.5 IS-45：持久 allow 的决策侧效果

- 代码契约（`overlay-decision.mjs:31-37`）逐字含：`` `ask` and `allow` overlay rules are not expressed here `` 与 `A durable ALLOW can never widen the compiled lane`。
- 设计断言（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:341-349`）：§8.2 把持久规则提交写成"读最新快照 + CAS → 构建计划中的全量快照 → 追加"，并在 `:1007` 写 `PermissionOverlay authority appears only after successful commit`——提交成功即取得权威。
- 排斥点："持久 allow 即时生效"与"ALLOW 永不放大编译车道上界"互斥，相反事实成立，故记不符。但成因是两种模型混用而非构件缺接线，因此不记未接线。

## 11. 同名不同义的说明（不是改名表）

本节说明本文用到的术语在设计侧与代码侧各自指什么，**不是旧名→新名的改名对照**：没有一条给出"设计侧的 A 换成代码侧的 B"这种替换关系，凡标"两侧不同义"的，正是要防止把两个东西当成同一个断言。

- **声明面 / 编译 / 判定**：三词两侧同义。声明面是蓝图里作者写下的层（`schema.ts:241` 起的闭合表）；编译是把声明折成判定期可用的绑定（`compile.ts:87` 的 `compileMemberPolicy`、`:115` 取上界）；判定是单次调用得到 allow/ask/deny（`permission-plane.ts:283` 装配的 `decisions`，无生产调用方，见 IS-33）。
- **持久规则**：两侧不同义，且这一点不能靠"术语不同"消解。设计侧是"追加式快照 + 代数"，快照规则可带 `allow`/`ask`/`deny` 三种 effect（提交路径 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:341-349`；effect 集合 `packages/storage/schema/permission-overlay.ts:127`）；代码侧活路径叠层只承载 deny（`overlay-decision.mjs:52`、`:55` 的 deny-only 视图），allow 与 ask 不在其中表达。两种含义的差就是 IS-45 的相反事实。
- **权限上界**：两侧同义，载体是 `validate.ts:1574-1587` 对 `permissionMutationEnvelope` / `teamHardEnvelope` 两份 envelope 的校验。它指每规则上限 `{operationClass, matcher, maximumEffect}`，**不是** §3 的操作令牌族。
- **操作令牌 envelope**：设计侧是 Team 自治边界与成员操作集合，代码侧是 `teamEnvelope` / `memberEnvelopes` 两族，读点落在 `admission/envelope.ts:100`、`:104`、`:111`、`:205`、`:207`、`:213` 与 `activation/checks.ts:573`、`:575`、`:578`（IS-24/25）。两者与"权限上界"同处一个 schema，但互不读、无变换（`schema.ts:260-270`）。
- **I/O 上界**：两侧同义，族名在 `blueprint-v4.ts:87`，解析在 `compile.ts:115`。
- **审查路由**：两侧同义，`packages/runtime/review-authority/evaluator.ts:121`、`:192` 读 `reviewRouting`，`root.ts:1434` 取值；v5 专属。
- **休眠**：两侧同义，指"构件已造、无人装配"；代码侧的自述在 `tool-admission/index.ts:30-32`，`grant-mint` 是唯一例外（IS-37）。

### 11.1 三处必须分开写的同名

- **`permission plane` 与 `permission-plane.ts`**：前者是概念平面（审批面/操作面），后者是文件名。写作时以反引号与后缀区分，否则会被读成第三个平面。
- **`AuthorityEnvelope` 与 `BlueprintAuthorityEnvelope`**：同一文法的运行时名与作者名，不是两代。`schema.ts:316-336` 的注释把这层"命名碰撞"写成显式裁决。
- **`policyStates`**：蓝图侧是 `{id, description, fields}` 的声明，领域侧是持久视图，两者仅靠 `id` 集合耦合。本文只处理蓝图侧。

## 12. 字段清单核对

本节按字段逐项列出本文核对过的项，作为第 1–2 节的字段级索引。状态列沿用 §0.1 的状态集，指向该字段在正文中的对应条目。

字段状态是该字段的字段级结论，与 §7.1 的条数不是同一口径：一个字段可对应多条条目，行内取其中决定性的那一条（如 `reviewRouting` 由 IS-21 决定、`policyStates` 由 IS-18 决定），`capabilities` 一行的结论也不落在 62 条条目之外另计。

### 12.1 顶层字段（20 项）

| 字段 | 锚点 | 状态 | 对应条目 |
| --- | --- | --- | --- |
| `schemaVersion` | `validate.ts:1310` 起、`schema.ts:95` | 符合 | IS-09 |
| `blueprintId` | `validate.ts:1374` | 符合 | IS-01 |
| `revision` | `validate.ts:1375` | 符合 | IS-01 |
| `displayName` | `schema.ts:241` 闭合集 | 符合 | IS-01 |
| `description` | 同上 | 符合 | IS-01 |
| `leader` | `schema.ts:241` 闭合集 | 符合 | IS-01 |
| `members` | 同上 | 符合 | IS-01 |
| `requirements` | 同上 | 符合 | IS-01 |
| `teamRequirements` | `schema.ts:394-397`、`validate.ts:1435-1440` | 未设计 | IS-17 |
| `teamEnvelope` | `schema.ts:241-257`、`admission/envelope.ts:100`/`:111`、`activation/checks.ts:575`/`:578` | 符合 | IS-24 |
| `memberEnvelopes` | `schema.ts:251`、`admission/envelope.ts:104`、`activation/checks.ts:573` | 符合 | IS-25 |
| `permissionMutationEnvelope` | `validate.ts:1574-1576` | 符合 | IS-26 |
| `teamHardEnvelope` | `validate.ts:1574-1576`、`:1583-1587` | 符合 | IS-27 |
| `policyStates` | `validate.ts:1590-1597`、`schema.ts:445-457` | 未设计 | IS-18、19 |
| `quotas` | `schema.ts:241` 闭合集 | 符合 | IS-01 |
| `capabilityPolicy` | `validate.ts:1671-1683` | 未设计 | IS-20 |
| `metadata` | `schema.ts:241` 闭合集 | 符合 | IS-01 |
| `toolBindings` | `blueprint-v4.ts:93-97`、`:100` | 不符 | IS-22（IS-03 已翻正，见 §10.1） |
| `memberIoCeilings` | `blueprint-v4.ts:87`、`:90` | 未设计 | IS-15、16 |
| `reviewRouting` | `blueprint-v5.ts:47-51`、`:53-58` | 未设计 | IS-04、05、21 |

### 12.2 模板字段（8 项）

| 字段 | 锚点 | 状态 | 说明 |
| --- | --- | --- | --- |
| `templateId` | `schema.ts:350` 闭合集 | 符合 | 全文档唯一（含 leader） |
| `displayName` | 同上 | 符合 | 与顶层同名字段不同层 |
| `description` | 同上 | 符合 | 同上 |
| `persona` | 同上 | 符合 | 模板必填项 |
| `modelPreference` | 同上 | 符合 | 取值经 model token 校验 |
| `contextPolicy` | 同上 | 符合 | 创建期冻结 |
| `capabilities` | `schema.ts:350`、`:422` | 部分 | 形状有源、省略后果只有事后登记 |
| `requirements` | `schema.ts:422` | 符合 | v2 起加入模板闭合集 |

### 12.3 两处形状与语义不对称的字段

- `capabilities` 的形状与七工具枚举在代码里完整（`schema.ts:350` 的闭合集与 `:422` 的 v2 增补），但"严格 `capabilities` 却省略 `permissions` 会导致参数级闸门与 Coverage Gate 双双不装"这一后果只有事后债务登记（`docs/plans/memo/post-alpha4-debt-register.md:93` 的 PM-3），设计文档与作者文档均未写。因此该字段记"部分"：形状符合，省略语义未设计。
- `policyStates` 的 `fields` 白名单（`schema.ts:445-457`）是本文唯一一处"字段本身合规、其取值集合冻结在旧代"的项，故在 12.1 中同时指向 IS-18 与 IS-19 两条。

## 13. 断言来源的三种类型

本文 62 条断言的"设计侧"来源并不均质，读引用时需按类型区分强度。

| 类型 | 含义 | 条目 | 引用时的注意 |
| --- | --- | --- | --- |
| 设计正本直述 | 设计文档逐字给出，代码可对读 | IS-01、03、04、05、09、10、11、26、27、41、42 | 可直接引用，代码侧为唯一变量 |
| 设计语义 + 代码形状 | 语义有裁决、键名或形状无裁决 | IS-15、16、17、18、20、21、22、23、35、36 | 不可把代码形状反推为设计裁决 |
| 只有代码与作者文档 | 设计侧无对应表述，形状由实现先定 | IS-19 | 引用时须标明"无设计源"，不可写成"设计如此" |

- 第三类只剩 IS-19 是因为它的"设计空白"能被正面指认：设计正本只列 v4 的一族（`ADR-vnext-blueprint-schema-v4.md:49-52`），强校验清单又要求 `PolicyState` 不引用不存在的字段（`DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:385`），两处都没有"白名单是否随代数扩展"的规则。代码里的 `BLUEPRINT_POLICY_REFERENCEABLE_FIELDS`（`schema.ts:445-457`）因此是实现先定的形状；把它写成"设计规定白名单冻结在 v1 键"会把实现现状升格为设计意图。
- IS-35 与 IS-36 归入第二类而非第三类：`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:113` 明确要求复用 `packages/runtime/tool-admission/`，即"设计侧无对应表述"不成立；但该计划只给复用要求，未规定包内模块形状与休眠状态（休眠状态自述于 `index.ts:30-32`），故属"语义有裁决、形状由代码先定"。
- IS-22 归入第二类：作者绑定键的四元组语义由 `pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:43-50` 直述，代码条目 `blueprint-v4.ts:100` 的键名与归属是其实现形状，不能反过来当语义裁决。
- 第一类里的 IS-41/IS-42 有逐字设计锚点：冻结计划的标题"`packages/permission/**`：必须 SPLIT，不得误当 Team"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:1055`）、分类表行 `SPLIT`（`:1180`）、P1-T2 目标"把 `packages/permission/**` 明确归为 downstream generic capability，而不是 Team mandatory substrate"（`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:870`）。两者都不属"设计侧无对应表述"。
- 第二类里最容易被误引的是 IS-21：设计侧主动声明自己的 YAML 示例非法，因此"设计文档里有这个形状"这一读法直接与原文相反。
- 第一类并非"永远成立"：IS-09 与 IS-10 的值会随版本策略变化，本文记录的是这一刻的常量内容，引用时应以常量本身为准而非以本文为准。

## 证据边界

以下条目列出本文中**没有**运行证据、只由静态阅读得出的行，以及若干不可由本工作树闭合的边界。

### A. 全部条目均无运行证据

本文未执行任何构建、测试、门禁或实例启动。因此以下判断一律为静态阅读结论：IS-29 的"判定读编译冻结绑定"、IS-33 的"活路径不调用"（其调用方检索为实测，但"活路径是否以其他方式间接消费该对象"未被排除）、IS-37 的可达性、IS-44/IS-45 的决策侧效果、IS-55 的 bootstrap 条件。凡涉及"运行时会发生什么"的句子，均未观察到。

### B. 依赖检索的结论（否定与肯定）

建立在这类检索之上的条目：否定性结论为 IS-33、36、38、39、40、46；肯定性结论（读点、文件存在性、调用点、项数清点）为 IS-24、25、41、42、43、62。

检索范围：`packages/` 全树、`scripts/`、`tests/` 下的 `*.ts` / `*.mjs` / `*.json`，排除 `dist/` 与 `node_modules/`。`packages/runtime/` 下不只有 `src/`：并列的还有 `admission/`、`activation/`、`governance/`、`mutation/`、`messaging/`、`review-wake/`、`operation-permission/`、`tool-admission/`、`member-io-policy/`、`team-services/` 等功能目录，检索覆盖这些目录，不按 `src/` 切片。

否定性结论只对"这些扩展名与这些目录"成立：未检索 `*.cjs`、`*.js`、JSON 配置中的动态加载路径，未追踪运行时字符串拼接的模块名，也未纳入 `packages/runtime/dist/` 的编译产物。因此"零生产调用方"的准确含义是"在上述范围内未命中"。

### C. 设计锚点的来源状态

本文"设计断言"列不再引用勘测报告的转录，全部锚点指回设计/作者正本本身。本轮直接读过的文件：`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md`、同目录 `pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md`、`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md`、`docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md`、`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`、`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md`、`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`、`docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md`、`docs/BLUEPRINT-VERSIONS.md`、`docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md`、同目录 `alpha4-permission-governance-spec.md`、`docs/plans/memo/post-alpha4-debt-register.md`、`.agents/skills/team-blueprint-authoring/SKILL.md`。

两处断言没有正本落点，已改写而非挂虚构锚点：IS-05 的"四子字段全部必填"——设计只给字段集闭合（`docs/BLUEPRINT-VERSIONS.md:37`）与作者面示例（`alpha6-blueprint-router-wake-rebase-20261103.md:167-180`），必填性由代码（`blueprint-v5.ts:175-247`）施加，故正文把必填只记在代码列；IS-45 的"这不是 bug，是两种模型混用的必然结果"——该归因只在旧报告中出现，设计正本无对应文字，正文已删去归因，只保留设计断言与代码契约两段互斥原文。

### D. 被本条目不采信的旧值

勘测报告中若干数量断言在复核时被推翻，本文未沿用，也不把报告行号留在正文：CI leg 顺序与实际数组不符（IS-56 用 `ci-pr-gate.mjs:167-180` 的实际数组）；一处行号偏差 2；"三个布局目录 vs 总数"口径不一；"8 组"与 10 个控制项的差异；5,505 / 17,156 在树内不可追溯；`policyStates` 两义混淆。本文凡涉及计数的行，均以经复核基线与本文实测为准。

### E. 未闭合的边界

- `toolBindings` 的 `owner` 与 `MemberIdentity` 的关系（IS-22）在作者面与解析面各有一套说法，本轮未追到编译期解析实现，因此只记"两者描述不同"，不判定哪一侧为准。
- `policyStates` 在蓝图侧与领域侧是两个同名不同义的形状，仅靠 `id` 集合耦合。本文 IS-18 只处理蓝图侧；领域侧未纳入本表（见第 9 节）。
- IS-42 的分布按文件名统计，未统计同一功能跨无 `permission` 字样文件的拆分。因此本文只断言"分散"这一形态，"共十余处"这一具体数不在断言范围内。
- IS-57/IS-58 的两个清单均取自本树文件内容，未核对 CI 实际运行时使用的是哪一份清单。
