# 41 — 审计归类：62 条断言按 40 的状态值分组

> 本篇不承载 `04-decision-register.md` 的任何当前裁决行：它是差异归类与未接线清单（职责见 `00-authority-and-generations.md` §6 与 `CANON.md` §6 的边界矩阵），逐字声明「不裁决两侧应当改哪一处」。设计裁决在 10–30 与 `04`，本篇只引用它们作为「声称」。

范围：把 `40-implementation-status.md`（下称 40）的 62 行状态表按其七个状态值分组，对 26 条非符合逐条给"差异落在哪一层"与成因，并按"会让调用方相信错误事实"排序。分组名与成员集合逐条沿用 40，不重判、不改名。

非范围：不复述 40 的逐条证据与原文对读（逐条证据归 40 §1–§6，原文对读归 §10）；不裁决两侧应当改哪一侧；不估修复成本、不排先后；不新增或改写 `IS` 编号。

基线：内容快照 = 2026-12-09 当前树（编纂起点为 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径（代码与 `docs/` 历史文档面在该快照上不变；`docs/design/` 自身入库于其后的 `aaff8cc49`，其互引行号按本卷当前树复核，首版交付文本即 `aaff8cc49` 上的 `docs/design/`）；40 为 477 行。代码与文档锚点均逐行回读，40 行号由 `grep -n '^| IS-'` 取得。

## 0. 读法与计数

### 0.1 分组名取自 40 的状态值

40 的七个状态值互斥、每条只取一个（`40-implementation-status.md:9-21`）。去掉 `符合` 后剩六个，本篇的分组就是这六个，组名即状态值本身：`未设计` 8、`未接线` 6、`不符` 5、`文档滞后` 3、`部分` 2、`证据不足` 2。组内编号与 40 §7.1 的编号串逐条相等（`40-implementation-status.md:245-252`），因此"未接线"在两篇里指同一组六条，"文档滞后"指同一组三条。

分组数是六个，不是五个：40 的七个状态值减去 `符合` 正好六个。这样做的直接后果是同一个词只在两篇里指一组条目——不存在"组名与状态值同名、成员却是另一批"的情形。

### 0.2 分布表

| 40 状态 | 条数 | 条目 | 40 锚点 |
| --- | --- | --- | --- |
| 符合 | 36 | IS-01、02、03、04、05、08、09、10、11、24、25、26、27、28、30、31、32、35、41、42、44、47、48、49、50、51、52、53、54、56、57、58、59、60、61、62 | `40-implementation-status.md:245` |
| 不符 | 5 | IS-06、07、22、34、45 | `40-implementation-status.md:246` |
| 未接线 | 6 | IS-33、36、38、39、40、46 | `40-implementation-status.md:247` |
| 未设计 | 8 | IS-15、16、17、18、19、20、21、23 | `40-implementation-status.md:248` |
| 部分 | 2 | IS-29、37 | `40-implementation-status.md:249` |
| 证据不足 | 2 | IS-43、55 | `40-implementation-status.md:250` |
| 文档滞后 | 3 | IS-12、13、14 | `40-implementation-status.md:251` |
| 合计 | 62 | — | `40-implementation-status.md:252` |

非符合合计 26 = 5 + 6 + 8 + 2 + 2 + 3；`62 − 36 = 26` 与逐行相加一致。`符合` 不在本篇分组内，理由见 §6。

### 0.3 两个 marker 集合怎么从这张表读出

- `【设计空白】` = 状态为 `未设计` 的条目，8 条：IS-15、16、17、18、19、20、21、23，即 §0.2 表第 4 行。
- `【实现空白】` = 状态为 `未接线` 的条目，6 条：IS-33、36、38、39、40、46，即 §0.2 表第 3 行。
- 8 + 6 = 14。40 §7.3 已把这两个集合写成"由状态列直接推出、与 §7.1 逐条相等，不是另一套计数口径"（`40-implementation-status.md:264-273`）。本篇 §1、§2 就是这两个集合，逐条一一对应。

### 0.4 与 40 的对读方式

三步。第一步取 40 §7.1 的编号串（`40-implementation-status.md:245-251`）作为唯一裁决。第二步在 §10 的对读表里查该编号：表给出 40 状态、本篇所在节、40 行号三列。第三步回 40 的该行读证据列。

反向也成立：从本篇某一节出发，§10 表能列出该节的全部编号与它们在 40 里的行号。一条编号在 §7、§8 再次被讨论时，那是对同一事实的另一角度引用，归属仍以 §10 的"所在节"列为准；IS-45 与 IS-29 是仅有的两条会这样重复出现的条目。

本篇对 40 的唯一加工是"把同一条的差异定位到某一层"，不改状态、不换编号、不合并行。行号随 40 现况回读，不复用任何旧引用。

### 0.5 七个状态值各自的判据

分组之所以能直接沿用，是因为 40 给每个状态值都写了可操作的判据，且判据之间互斥。下表是这些判据的要点，以及本篇引用的行号；判据本身不属于本篇的加工面。

| 状态 | 判据要点 | 40 行 |
| --- | --- | --- |
| 符合 | 断言与代码一致，且没有可指认的反例 | `40-implementation-status.md:13` |
| 不符 | 存在可指认的相反事实，或两个要件在代码里互相矛盾 | `40-implementation-status.md:14` |
| 未接线 | 结构存在且完整，但生产路径上没有调用方 | `40-implementation-status.md:15` |
| 未设计 | 代码接受某形状，设计里找不到对应裁决 | `40-implementation-status.md:16` |
| 部分 | 断言多个要件，一部分成立、另一部分可指认地不成立 | `40-implementation-status.md:17` |
| 证据不足 | 所需事实没有查全，因此不作真假判定 | `40-implementation-status.md:18` |
| 文档滞后 | 原文自带时点限定，按写作时点读为真、按此刻读已过期 | `40-implementation-status.md:19` |

这七条判据的排序也有意义：`不符` 与 `未设计` 的分界是"有没有断言"，`未设计` 与 `未接线` 的分界是"有没有名字和形状"，`部分` 与 `证据不足` 的分界是"两侧都查过没有"。本篇 §3 与 §1 的相邻关系、§5 内部的两分，都直接来自这几条分界，而不是重新定义。

## 1. 设计空白（`未设计` 8 条）

### 1.1 判据

代码接受某个键名或形状，而设计文档里找不到与之对应的裁决——键名、条目形状、取值集合三层中至少一层无源（`40-implementation-status.md:16`）。判这一类只需证明"语义裁决 → 键名裁决 → 形状裁决"这条链缺一环；语义层已有裁决不妨碍判它，40 的措辞是"语义层可能已有裁决，键名与条目形状层无裁决"（`40-implementation-status.md:104`）。

设计侧的范围是冻结文档与阶段 memo。冻结文档的顶层字段块给的是**语义清单**：`LeaderTemplate`、`MemberTemplates`、`capability requirements`、`Team autonomy/mutation envelope`、`Member mutation envelopes`、`PolicyState definitions (optional)`、`instance/team quotas`、`Team-owned ordinary capability policy`、`metadata`（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:350-360`）。九行语义名、零个 YAML 键，这就是本节八条缺的那一层。

### 1.2 逐条

- **IS-15**（`40-implementation-status.md:108`）：族名无裁决。阶段计划只要求"增加**最少作者字段和映射**"（`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:69`），v4 的正式 Schema ADR 的增量清单只列 `toolBindings` 一族（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50`）；族名 `memberIoCeilings` 的唯一来源是代码 `blueprint/src/blueprint-v4.ts:87`。
- **IS-16**（`40-implementation-status.md:109`）：条目形状无裁决。代码闭合为两键 `templateId` / `io`（`blueprint/src/blueprint-v4.ts:90`），接口在 `:184-191`；`:74-81` 的注释自述 "REUSE, NOT A SECOND LANGUAGE"，即形状从 `toolBindings[].io` 的词汇借来。借来的形状不是裁决。
- **IS-17**（`40-implementation-status.md:110`）：键名无裁决。设计只裁决三级 requirements 的语义与"v1 reader 不变"（`docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:738-746`），顶层键名 `teamRequirements` 不在其中；代码侧 `blueprint/src/schema.ts:394-397` 接受该键，`blueprint/src/validate.ts:1435-1440` 仅在 `schemaVersion >= 2` 时取数组。
- **IS-18**（`40-implementation-status.md:111`）：条目形状与 `id` 唯一性无裁决。设计只有一句"PolicyState 不引用不存在的字段"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:385`）与语义项 "PolicyState definitions (optional)"（`:356`）；代码把三件事分落三处——`blueprint/src/validate.ts:1590-1591` 取数组、`:1596` 的 `assertNoUnknownFields` 施加闭合、`:1597` 的 `requireField` 施加必填。
- **IS-19**（`40-implementation-status.md:112`）：引用白名单的扩展规则无裁决。代码把 `policyStates[].fields` 限制在白名单内（`blueprint/src/schema.ts:445-457`），白名单冻结在 v1 视角；设计侧只有"不引用不存在的字段"这一句（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:385`），v4 增量清单也只列一族（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:49-52`）。40 因此把它记为 `未设计`：没有"应当随代际扩展"的断言，就没有"相反"，只有"缺"（`40-implementation-status.md:124`）。
- **IS-20**（`40-implementation-status.md:113`）：键名、取值与优先级都无裁决。设计只有语义项 "Team-owned ordinary capability policy"（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:358`）与一条语义结论"team 级 `capabilityPolicy` 不是 ceiling"（`docs/plans/memo/post-alpha4-debt-register.md:94`）；代码是开放域到 allow / deny 的二值映射（`blueprint/src/validate.ts:1671-1683`）。
- **IS-21**（`40-implementation-status.md:114`）：可照抄的条目形状无裁决。设计侧主动把示例标为"**不是现有合法 YAML**"（`docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:167-180`）；唯一精确文法在代码 `blueprint/src/blueprint-v5.ts:53-58`、`:175-247`。
- **IS-23**（`40-implementation-status.md:116`）：不变量"`ask` 必须有 `request-control`"无文档位置。它存在、带豁免边界（Leader 豁免、`permissions.default: 'ask'` 不触发），只落在 `blueprint/src/validate.ts:1502-1556`，拒绝码在 `:1550` 的 `MEMBER_ASK_WITHOUT_CONTROL`；顶层字段清单没有写这条约束（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:350-360`）。

### 1.3 结构性成因：形状层跑在语义层前面

八条同形：语义裁决先落纸，键名与条目形状先落在实现里。三处可指认的结构原因。

1. **写作顺序是"先实现、后注释"**。`memberIoCeilings` 的族名（`blueprint/src/blueprint-v4.ts:87`）、`toolBindings[]` 的五键（`:100`）、`reviewRouting` 的四字段（`blueprint/src/blueprint-v5.ts:53-58`）都是先写成常量与校验，再回头补一句"这是作者面"的叙述。设计语料记住的是"要加一个字段"，没记住"字段叫什么、长什么样"。
2. **设计语料以语义裁决为单位写作**，隐含一个分层假设：键名与条目形状属工程细节。冻结文档的顶层字段块就是样本——九行语义名、零个 YAML 键（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:350-360`）。这个假设在形状成为对外合约之后失效：v4 的两族与 v5 的 `reviewRouting` 一旦要求作者手写，形状就必须有裁决处，而语料里没有这个位置。
3. **版本加法放大了缺口**。每加一代就多一族或一轴，而形状裁决没有同步的落点：v4 段只追加两个族名（`blueprint/src/blueprint-v4.ts:93-97`），v5 段只追加一个族名（`blueprint/src/blueprint-v5.ts:47-51`），两处都不含形状来源。40 第二节的清单一共八条、覆盖六族一约束，全部落在 v4/v5 新增面（`40-implementation-status.md:102-116`）。

这一类不是 `未接线`：未接线的前提是名字与结构都在、只缺从设计到代码的那一步；这里连"该叫什么、长什么样"都没有，通路无从谈起。也不打 `【实现空白】`：实现空白的前提是设计已有规定，而这一类缺的正是规定。

### 1.4 八条落在七处缺口

| 条目 | 缺的层 | 代码里的唯一来源 | 40 行 |
| --- | --- | --- | --- |
| IS-15 | `memberIoCeilings` 的族名 | `blueprint/src/blueprint-v4.ts:87` | `40-implementation-status.md:108` |
| IS-16 | 该族的条目形状 | `blueprint/src/blueprint-v4.ts:90`、`:184-191` | `40-implementation-status.md:109` |
| IS-17 | `teamRequirements` 的键名 | `blueprint/src/schema.ts:394-397` | `40-implementation-status.md:110` |
| IS-18 | `policyStates` 条目形状与 `id` 唯一性 | `blueprint/src/validate.ts:1590-1597` | `40-implementation-status.md:111` |
| IS-19 | 引用白名单的扩展规则 | `blueprint/src/schema.ts:445-457` | `40-implementation-status.md:112` |
| IS-20 | `capabilityPolicy` 的键名、取值、优先级 | `blueprint/src/validate.ts:1671-1683` | `40-implementation-status.md:113` |
| IS-21 | `reviewRouting` 可照抄的形状 | `blueprint/src/blueprint-v5.ts:53-58` | `40-implementation-status.md:114` |
| IS-23 | `ask` → `request-control` 的文档位置 | `blueprint/src/validate.ts:1502-1556` | `40-implementation-status.md:116` |

表里没有"语义层"一列，因为八条的语义层都在：缺的从来不是"要不要这个字段"，而是"这个字段在 YAML 里长什么样、缺了它该拒绝哪一句"。

### 1.5 为什么这八条不是 `未接线`

这八条都"在代码里存在"，因此很容易被读成"造好了没插上"。两者的判别点只有一个：有没有设计规定。`未接线` 的前提是设计已把名字与形状写死，代码也照着造成，只缺调用方；本节八条的族名或形状本身只存在于代码，缺的不是调用方，而是"该长什么样"的裁决。

| 条目 | 若按 `未接线` 读会错在哪 |
| --- | --- |
| IS-15 | `memberIoCeilings` 的名字没有任何设计句可回指，谈"接线"等于先假设了一个没有来源的名字 |
| IS-16 | 两键形状是从 `toolBindings[].io` 借的（`blueprint/src/blueprint-v4.ts:74-81`），借来的形状不是规定，接线接不上 |
| IS-17 | `teamRequirements` 的键名无裁决，接线只能接到一个自造的名字上 |
| IS-18 | `id` 唯一性在代码里是 `assertNoUnknownFields` 加 `requireField`，设计侧只有一句"不引用不存在的字段" |
| IS-19 | 白名单的扩展规则缺位，接任何调用方都改变不了"按哪个代际解释引用"这个未决问题 |
| IS-20 | 取值域与优先级未规定，接线只会把一个未定义的映射暴露给调用方 |
| IS-21 | 设计侧自己标明示例"不是现有合法 YAML"，形状只能从代码读 |
| IS-23 | 不变量没有文档位置，接线也无法让作者知道"`ask` 必须配 `request-control`" |

反过来说，八条也不能记 `不符`：`不符` 需要一个被代码违反的断言，而这八条的设计侧没有写出可被违反的句子。40 的措辞把这一点固定为"没有应当扩展的断言，就没有相反，只有缺"（`40-implementation-status.md:124`）。

### 1.6 八条的可证伪点

每一条都能被一份具体的文本推翻，判断标准是"是否出现可回指的裁决"。

- 族名或键名出现在一份冻结文档或阶段设计的字段块里，且不是叙述而是可照抄的键——IS-15、17、20 即可改记 `不符`（若代码与该键不同）或 `符合`（若相同）。
- 条目形状出现可照抄的代码块或文法，且与代码闭合一致——IS-16、18、21 同理。
- 白名单出现"随代际扩展"的明文规则——IS-19 从"缺"变成"有规定"，届时按代码是否遵守重新判。
- `ask` → `request-control` 的约束出现在顶层字段块或校验清单里——IS-23 同理。

这些推翻条件都不需要读代码，只需在设计语料里找到位置；这正是本节"缺的是裁决、不是调用方"的另一面。

## 2. 实现空白（`未接线` 6 条）

### 2.1 判据

结构在代码里存在且完整，但没有生产调用方把它接进活路径，或活路径上只有一个占位注释而无可执行的读点（`40-implementation-status.md:15`）。这是"东西造好了没插上"，实现本身不缺。六条的证据强度全部是 `实测`（`40-implementation-status.md:55`）：调用方集合是有限集，检索面能枚举。

### 2.2 逐条

- **IS-33**（`40-implementation-status.md:157`）：权限面接口声明 `decisions` 字段（`packages/runtime/src/plugin/permission-plane.ts:147-157`），装配处把 `createPermissionDecisionLane` 的返回值挂上（`:283`）；而全仓 `.decisions.decide` 的 32 处命中全在 `packages/runtime/test/` 下三个测试文件，生产目录为零（`40-implementation-status.md:175`）。
- **IS-36**（`40-implementation-status.md:160`）：`packages/runtime/tool-admission/` 六模块齐备，barrel 自述休眠——原文 "DORMANT-BY-DEFAULT like its siblings: no shipped glue imports this barrel yet"（`packages/runtime/tool-admission/index.ts:30-32`）。
- **IS-38**（`40-implementation-status.md:162`）：统一 admission kernel 无生产 import，唯一命中是诊断脚本的路径表与注释（`packages/runtime/tool-admission/admission-kernel.ts:117-128` 是包内汇合点，汇合点自身无外部调用方，`40-implementation-status.md:181`）。
- **IS-39**（`40-implementation-status.md:163`）：per-effect 合法性与批量全或无的实现在 `approval-case.ts` 内完整，无生产 import。
- **IS-40**（`40-implementation-status.md:164`）：assurance 等级的运行时先验在 `assurance-runtime.ts` 内完整，无生产 import。
- **IS-46**（`40-implementation-status.md:170`）：成员铸造点唯一，`createMemberInstance` 定义在 `packages/domain/member/src/roster.ts:140`，调用方只有 `packages/testkit/domain/src/scenario.ts:155` 与测试目录（`40-implementation-status.md:187`）。

### 2.3 成因

这一类是"分层建成 + 验收只看建成"的产物，不是谁忘了接。

1. **两套范式并存**。活的一套是端口注入式的纯函数，休眠的一套是内核加组装的 `tool-admission`；后者的包自述把自己称作"the reviewed PR2 consumer"，于是"建成"这个里程碑对两套都成立，"通电"只对其中的一套发生（`packages/runtime/tool-admission/index.ts:30-32`）。
2. **里程碑把"结构齐备"当作可验收项**。接口有、装配有、实现有、README 有、层次审计清单里也有——五件事都能静态核对，唯独"谁调用它"不在任何检查里。40 §7.2 正是把这三种结构列成"最易被误读为已具备"（`40-implementation-status.md:256-262`）。
3. **注释替代码承担举证责任**。`packages/runtime/src/plugin/vnext/root.ts:927-932` 一句注释宣称活胶水在 pre-execute 点读 `decisions`，这句话让 IS-33 看起来已经接上；同一机制让 IS-36 的休眠声明读起来像"暂时未启用"而不是"无人调用"。

与 §1 的分界：这一类的族名与形状都在、设计也有明文要求，缺的只是调用方；§1 的八条连形状都没有。因此两者在同一个状态轴上是相邻的两种"缺"，不能互推。

### 2.4 检索面与"零"的含义

"零生产调用方"是相对检索面成立的。40 的检索面是 `packages/` 全树、`scripts/`、`tests/` 下的 `*.ts` / `*.mjs` / `*.json`，排除 `dist/` 与 `node_modules/`（`40-implementation-status.md:458`）；不覆盖 `*.cjs`、`*.js`、JSON 配置里的动态加载、运行时字符串拼出的模块名（`:460`）。因此六条的严格结论是"在上述范围内零命中"，不是"任何地方都没有调用方"。这个限定不改变归类。

### 2.5 六条各自缺的调用方位置

"缺调用方"不是抽象状态，六条各有一个具体的缺口位置。下表把缺口写出来，便于核对 40 的检索面是否覆盖到那里。

| 条目 | 缺口位置 | 现状证据 |
| --- | --- | --- |
| IS-33 | pre-execute 决策点本应读 `decisions`，实际只读编译车道 | `packages/runtime/src/plugin/vnext/root.ts:927-932` |
| IS-36 | 没有任何 `packages/` 生产模块 import 该 barrel | `packages/runtime/tool-admission/index.ts:30-32` |
| IS-38 | kernel 只在包内被汇合，包外无 import | `packages/runtime/tool-admission/admission-kernel.ts:117-128` |
| IS-39 | per-effect 与批量语义只有测试消费者 | `40-implementation-status.md:163` |
| IS-40 | assurance 先验没有运行时入口 | `40-implementation-status.md:164` |
| IS-46 | 铸造点只有测试工具与测试目录 | `packages/domain/member/src/roster.ts:140` |

IS-33 与 IS-36 的缺口不同：IS-33 的接口已经挂在权限面上（`packages/runtime/src/plugin/permission-plane.ts:283`），缺的是读它的那一步；IS-36 是整个包没有外部 import，缺的是进入点。一个是"接上了但没人读"，一个是"没有入口"，两者同记 `未接线` 是因为判据只问"活路径上有没有调用方"。

### 2.6 六条为什么不是 `部分`

`部分` 要求断言由多个要件组成，其中一端成立、另一端可指认地不成立（`40-implementation-status.md:17`）。本节六条的设计侧断言是"这个能力要被使用"，代码侧是"能力完整但没人用"——不是"一半要件成立"，而是同一个要件的两端：规定成立、使用不成立。判 `未接线` 而不是 `部分`，是因为缺口只有一个（调用方），且它是可枚举的（检索面能列出零命中）。

IS-37 是这条分界的反例：它的可达性取决于注入的 glue，因此"是否被使用"本身有两个答案，才记 `部分`（见 §5.2）。本节六条没有这个二义性。

## 3. 不符（5 条）

### 3.1 判据

代码里有对应结构，但其内容与断言相反，或断言涉及的两个要件在代码里互相矛盾（`40-implementation-status.md:14`）。判据是"存在可指认的相反事实"，不是"措辞不同"。两条模型混用导致的相反结论也记此态，但须写明"模型差异，非缺接线"。

### 3.2 五条差异落在哪一层

| IS | 差异落在哪一层 | 代码锚点 | 40 行 |
| --- | --- | --- | --- |
| IS-06 | 执行面轴数 | `blueprint/src/blueprint-v4.ts:123` | `40-implementation-status.md:75` |
| IS-07 | 拒绝文案与闭合表互斥 | `blueprint/src/blueprint-v4.ts:349`、`:354` | `40-implementation-status.md:76` |
| IS-22 | 作者面键名的层错位 | `blueprint/src/blueprint-v4.ts:100` | `40-implementation-status.md:115` |
| IS-34 | 注释断言不存在的接线 | `packages/runtime/src/plugin/vnext/root.ts:927-932` | `40-implementation-status.md:158` |
| IS-45 | 持久规则的权威时点 | `packages/runtime/src/plugin/vnext/overlay-decision.mjs:31-37` | `40-implementation-status.md:169` |

### 3.3 逐条

- **IS-03（已翻正，不计入本节五条）**：闭合表同时含 `toolBindings` 与 `memberIoCeilings`（`blueprint/src/blueprint-v4.ts:93-97`），注释自述 "the SECOND v4-only family"（`:62-64`）。原先据 v4 Schema ADR 的单族表述记为 `不符`（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50`）；T13 #12（2026-12-03）把 v4 定为 v3 + 可选 `toolBindings` + 可选 `memberIoCeilings`（`docs/design/04-decision-register.md:401`），该 ADR 的单族读法因此成为被取代版本，40 已改判 `符合`（`40-implementation-status.md:72`、`:328-333`）。本节按 40 当期状态分组，故 §3 只剩五条。
- **IS-06**：闭合表把执行面定为两键 `implementationOrigin` / `executionBoundary`（`blueprint/src/blueprint-v4.ts:123`），而设计把执行面写成三个独立字段，第三项是 `assurance`（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:54`），并要求 `assurance.level` 严格枚举（`:79`）。差异落在**执行面轴数**：轴的名字与语义都在，承载它的位置不在。40 的对读见 `40-implementation-status.md:335-341`。
- **IS-07**：同一文件内两句互斥——`blueprint/src/blueprint-v4.ts:349` 的拒绝文案写 "must be a record declaring the three-axis axes"，`:354` 的 `removed-field` 文案把 `assurance` 与两个现存轴并列为合法三轴，而 `:123` 的闭合数组只有两项。差异落在**拒绝文案与闭合表互斥**，是文本层的相反事实；40 判 `不符`，本篇不改这个状态，只在 §3.4 说明它为何不落进 §4。
- **IS-22**：作者面绑定键在代码里是五键 `['owner', 'name', 'authorization', 'io', 'execution']`（`blueprint/src/blueprint-v4.ts:100`），设计把作者绑定身份写成概念四元组 `(realmId, memberScopeKey, owner, toolName)`（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:45`）。差异落在**作者面键名的层错位**：代码注释明确否认 `owner` 承担成员身份（`blueprint/src/blueprint-v4.ts:66-68`），两侧对"作者该怎么写"给出不同答案。40 的对读见 `40-implementation-status.md:343-348`。
- **IS-34**：`packages/runtime/src/plugin/vnext/root.ts:927-932` 的注释断言 "The live glue consults `permissionPlaneRef.current.decisions` at the pre-execute decision point"，而同一检索否证它——`.decisions.decide` 的命中全在测试文件（`40-implementation-status.md:158`）。差异落在**注释断言了不存在的接线**：本树里唯一声称"活路径会读它"的文字与代码互斥。40 的对读见 `:350-354`。
- **IS-45**：设计把持久规则的权威时点写在提交成功之后——"PermissionOverlay authority appears only after successful commit"（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1007`），提交路径是"读最新快照并 CAS → 构建计划全量快照 → 追加"（`:341-349`），快照规则可带三种 effect；代码侧活路径叠层只表达 deny，原文 "A durable ALLOW can never widen the compiled lane"（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:31-37`，视图默认 `allow` 在 `:52`、空视图的空 `deny` 在 `:55`）。差异落在**持久规则的权威时点**：设计说提交即有权威，叠层说提交只增加一条限制。40 把它记为 `不符` 并注明"模型差异，非缺接线"（`40-implementation-status.md:169`、`:186`）。

### 3.4 IS-07 为什么仍记 `不符`

IS-07 的相反事实由同一份文件的两处文本给出：闭合表在 `:123`，文案在 `:349` 与 `:354`（`blueprint/src/blueprint-v4.ts:123`、`:349`、`:354`）。它读起来像"文档滞后"，因为消解手段是改一句文案；但 40 的判据只问"是否存在可指认的相反事实"，而不问"改哪一侧更省事"，因此它记 `不符` 而不是 `文档滞后`（`40-implementation-status.md:14`）。

本篇沿用这个判定，并额外标明它落在**文本层**：`assurance` 没有被写进闭合表，也没有被任何枚举接受，作者照 `:354` 的文案写 `assurance` 会得到 unknown-field 拒绝。这条的差异位置与 IS-06 相邻但不同层——IS-06 缺的是位置，IS-07 多的是一句错话；两者状态相同，处置面不同，但本篇不改它们的组。

### 3.5 五条的共同结构

五条都能写成同一个句式：**设计写明了 A，代码在 A 的同一位置做出非 A**。差别只在"A 是什么"。

| 条目 | 设计写明的 A | 代码里的非 A |
| --- | --- | --- |
| IS-06 | 执行面三轴 | 执行面两键 |
| IS-07 | 三轴是合法写法 | 闭合表拒绝第三轴 |
| IS-22 | 作者面四元组 | 五键绑定面 |
| IS-34 | 活路径读 `decisions` | 生产目录零读点 |
| IS-45 | 提交后即有权威 | 提交只加 deny |

这个句式说明了为什么它们不能并入 §1：§1 的八条写不出"A 是什么"，只能写"设计没写"。同一个位置、两种缺法，正是 `不符` 与 `未设计` 的分界。

### 3.6 五条为什么都不是 `未接线` 或 `未设计`

- 不是 `未接线`：IS-06/07/22 的消费者是校验器与作者（`blueprint/src/validate.ts:1596` 的 `assertNoUnknownFields` 就在活路径上）；IS-45 的消费者是执行链。IS-34 不按「调用方存在」归类——它判定的是注释不得断言不存在的接线，而生产目录对 `decisions` 零读点，40 因此记 `不符`（`40-implementation-status.md:158`）。缺的是"内容对不对"，不是"有没有人用"。
- 不是 `未设计`：设计侧都有明文，五条的锚点在表中逐条给出（§3.2）。八条 `未设计` 的共同点是"找不到那句明文"，五条正好相反——明文在，代码反着做。
- 不是 `文档滞后`：四条没有时点限定；唯一带时点语感的是 IS-07，但它的相反事实来自同一时刻的两处文本互斥（`blueprint/src/blueprint-v4.ts:349` 与 `:354`），不是"旧文本过期"。

### 3.7 五条被误读的代价

| 条目 | 最可能的误读 | 误读后果 |
| --- | --- | --- |
| IS-06 | "`assurance` 只是没写进 schema" | 作者照候选 ADR 写 `assurance`，被 unknown-field 拒绝 |
| IS-07 | "改一句文案即可" | 文案改了、闭合表没改，拒绝依旧 |
| IS-22 | "`owner` 就是成员" | 作者把成员身份写进 `owner`，落成自造名字 |
| IS-34 | "活路径已经在读 `decisions`" | 不再追查调用方，缺口被注释封存 |
| IS-45 | "`changed:true` 就是已生效" | 有效判定未变，调用方据此安排后续动作 |

五条里前三条落在作者面（写 YAML 的人），后两条落在调用面（读返回值的人）。这个分布与 §7 的排序键一致：落在调用面的两条排得更前，因为它们的错误事实以成功形状返回。

## 4. 文档滞后（3 条）

### 4.1 判据

设计侧原文自带时点限定（"at PR1""through PR1""for the temporary … bridge only"这类），按写作时点读为真，与本刻代码的取值不对应；不存在同一时点上的相反事实，故不记 `不符`；按此刻读已对不上，也不记 `符合`（`40-implementation-status.md:19`）。

### 4.2 逐条

- **IS-12**（`40-implementation-status.md:81`）：`blueprint/src/schema.ts:55-93` 是按时间累积的 docblock，`:58-62` 那一节写 `[1,2,3]` 并自带限定 "for the temporary PR1-PR6 implementation bridge only"；此刻常量在 `:95` = `[3, 4, 5]`，同一 docblock 的后续段继续记录 `[3,4]` 与 `[3,4,5]` 两次翻档。按写作时点读无相反事实，按此刻读则文本已过期。
- **IS-13**（`40-implementation-status.md:82`）：`blueprint/src/schema.ts:64-67` 的时点限定是原文自给的——"which PR7 owns and which DOES NOT EXIST YET at PR1"，句尾的祈使只指向 PR1 那个时点；脚本 `scripts/verify-blueprint-version-clean.mjs` 已在树内（`40-implementation-status.md:82` 记 1,501 行）。限定描述的是过去状态，不是当前矛盾。
- **IS-14**（`40-implementation-status.md:83`）：`blueprint/src/blueprint-v5.ts:4-10` 以过去时叙述激活——"this parser was DORMANT through PR1" 紧接 "adds `5` … and joins this parser at the two dispatch points in validate.ts"。这是对激活动作的记述，不是"自述休眠"的当前状态声明；对照 `blueprint/src/schema.ts:95` 已含 `5`、`blueprint/src/validate.ts:137-146` 已导入 v5 校验器，三处一致。

### 4.3 成因

三条同形：限定词活得比它所限定的时点久，且没有机制在翻档时回头清理。`blueprint/src/schema.ts:55-93` 是累积式追加，旧节保留、新节往下加，同一段文本里同时存在三个时点的真话；`blueprint/src/blueprint-v5.ts:4-10` 把"曾经休眠"的记述与"已经激活"的事实写在同一段里，读者按当前状态读才出错。

这也解释了它为什么不该记 `不符`：三条都能按写作时点读为真，缺少的是"这一句只对某个时点成立"的标记，而不是两个互相排斥的事实。消解手段是改文本，行为不必动。

### 4.4 三条的时点各在哪一刻

三条的时点限定不是同一种写法，回读时容易混。

- IS-12 的时点是**显式条件式**："for the temporary PR1-PR6 implementation bridge only"（`blueprint/src/schema.ts:58-62`）。它限定的是"这个数组只在桥接期有效"，桥接期已过，条件不再成立。
- IS-13 的时点是**叙述性现在时**："which PR7 owns and which DOES NOT EXIST YET at PR1"（`blueprint/src/schema.ts:64-67`）。"at PR1" 把整句钉在 PR1，PR1 之后这句就不再描述现实，但仍是对历史的正确记述。
- IS-14 的时点是**过去时**："this parser was DORMANT through PR1"（`blueprint/src/blueprint-v5.ts:4-10`）。它记述的是激活前的状态，同一段紧接的 "joins this parser at the two dispatch points" 已经说明当下是激活的。

三种写法共同说明：这三条的文本不是"错了"，而是"只对某一刻成立"。把它们记 `文档滞后` 而不是 `不符`，等于承认"按写作时点读为真"这一读法，同时不假装它们此刻还有效。

### 4.5 三条的对照点

| 条目 | 文本位置 | 此刻的事实 | 40 行 |
| --- | --- | --- | --- |
| IS-12 | `blueprint/src/schema.ts:58-62` | 常量在 `:95`，值为 `[3, 4, 5]` | `40-implementation-status.md:81` |
| IS-13 | `blueprint/src/schema.ts:64-67` | 脚本 `scripts/verify-blueprint-version-clean.mjs` 已在树内 | `40-implementation-status.md:82` |
| IS-14 | `blueprint/src/blueprint-v5.ts:4-10` | `5` 已进常量表，v5 校验器已导入 | `40-implementation-status.md:83` |

三条都有一句"这句话写作时是对的"，也都有一处"此刻已经不是"。对照点在于：判断时看的是文本自身的时点语，不是文本与代码谁更新。

## 5. 部分与证据不足（2 + 2 条）

### 5.1 判据

`部分`：断言由多个要件组成，其中一部分在代码里成立、另一部分在代码里同样可指认地不成立；判据是"两个要件各自都有自己的证据"（`40-implementation-status.md:17`）。`证据不足`：该条所需的事实本轮没有查全，因此不作真假判定；它描述的是检查覆盖程度，不是"程度较轻的不符"（`:18`）。两者相邻但不同：前者的两侧都查过，后者只查了一侧。

### 5.2 部分（IS-29、IS-37）

- **IS-29**（`40-implementation-status.md:139`）：断言有两个要件——"判定读最新文档"与"交叠是逻辑的、活的"（设计侧原文 "Envelope intersection is logical and live; never enumerate descendants into a frozen allow-list"，`docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:24`）。代码侧 `packages/runtime/src/plugin/vnext/overlay-decision.mjs:1-10` 的模块头自述只补 deny 一侧：旧适配器随执行路线退役后，持久 deny 在决策侧失效，本模块只补 deny；`OVERLAY_POLICY` 的默认值在 `:52`、空视图的空 `deny` 在 `:55`。因此"读最新文档"成立，"交叠是逻辑的、活的"只对持久 deny 成立（`40-implementation-status.md:148`）。
- **IS-37**（`40-implementation-status.md:161`）：`grant-mint.ts` 被包外按文件直接导入——`packages/runtime/src/plugin/live/ptc-escalation-row.mjs:85` 导入 `mintOperationGrant`，再经 `packages/runtime/src/plugin/host.ts:2749-2750` 可选装配，`packages/runtime/src/plugin/vnext/agent-bindings.mjs:440` 转出该工厂。barrel 零导入、其余五个模块无生产导入方；可达性取决于注入的 glue，因此记 `部分` 而不是 `未接线`（`40-implementation-status.md:179-180`）。

### 5.3 证据不足（IS-43、IS-55）

- **IS-43**（`40-implementation-status.md:167`）：`packages/runtime/team-services/src/product-assembly.ts:23` 的模块头称其为唯一编译入口；直接标识符检索只命中 `:109` 的导入与 `:1379` 的调用。缺的是三层事实——`packages/runtime/dist/` 的编译产物、经 barrel 再导出后的别名调用、运行期动态 import 拼出的模块图，缺任一层都不能断言"只有一个"（`40-implementation-status.md:184`）。
- **IS-55**（`40-implementation-status.md:201`）：`packages/storage/schema/stores.ts:84-91` 的注释给出三重要件（只对该表、只在表为空时、只 bootstrap 一条 L2 stamp 行），实装在 `packages/storage/repositories/team-domain.ts`；本轮只确认该文件存在、未逐行读。声明侧读了、实现侧没读，故不作真假判定（`40-implementation-status.md:213`）。

两条的共同点是"缺的是检查覆盖"，不是"缺的是接线"或"缺的是规定"。这决定了它们在 §10 的对读表里没有下游结论，也决定了 §7 不给它们危险位次——危险排序只排已知事实。

### 5.4 四条各自缺的那一层

`部分` 与 `证据不足` 的区别，具体到条目就是"缺的是哪一层证据"。

| 条目 | 已知的一侧 | 缺的一侧 |
| --- | --- | --- |
| IS-29 | 判定读最新文档（`overlay-decision.mjs:24-29` 每次调用读一次） | 交叠只对 deny 生效（`:31-37`） |
| IS-37 | 包外按文件导入可达（`packages/runtime/src/plugin/live/ptc-escalation-row.mjs:85`） | 装配是否注入 glue 取决于宿主（`packages/runtime/src/plugin/host.ts:2749-2750`） |
| IS-43 | 模块头自称唯一入口（`packages/runtime/team-services/src/product-assembly.ts:23`） | `dist/` 产物、再导出别名、动态 import 三层未查 |
| IS-55 | 注释给出三重要件（`packages/storage/schema/stores.ts:84-91`） | 实装文件未逐行读（`packages/storage/repositories/team-domain.ts`） |

前两行的"缺"是**二义性**：同一事实有两种读法，代码里两种读法的证据都在，所以记 `部分`。后两行的"缺"是**盲区**：一侧读了、另一侧没读，所以记 `证据不足`。二义性不会因为再读一遍而消失，盲区会——这个差别决定了两者能否被后续轮次收口。

### 5.5 四条为什么不进危险排序

危险排序的键是"会让调用方相信错误事实"。`部分` 的两条确实包含错误事实（IS-29 的"交叠是活的"只对 deny 成立），但它们已在 §7 的三项里以别的条目出现（IS-45 的返回值面），重复计入会虚增风险。`证据不足` 的两条没有判定，谈不上"让调用方相信"。

因此 §7 只排已知事实，§8 只合读一对；这四条在 §10 有归属、在 §5 有判据，不进入排序。

## 6. 「符合」36 条为什么不成章

36 条 `符合` 的编号串见 `40-implementation-status.md:245`。它们不成章，原因有三，逐条都有可指认的对照。

1. **分组是"差异的形态"的分组，而符合没有差异**。26 条非符合可以按"缺规定 / 缺调用方 / 相反事实 / 文本时点 / 一半成立 / 未查全"定位到不同的层；`符合` 只回答"这一句被代码兑现"，不提供层的信息。把它们单列一章，会让读者以为它也是一种"差异"。
2. **符合不是"没问题"**。IS-44 判符合（叠层只 REMOVE，三处一致，`40-implementation-status.md:168`），而它的直接后果正是 IS-45 的 `不符`；IS-52/53/54 判符合（版本号与追加表，`:198-200`），而 IS-55 是 `证据不足`（`:201`）。同一条断言可以自身成立、同时把问题推到邻条，这正是它不能当"安全"读的原因。
3. **口径会混**。40 的七个状态值已经是一次全划分；若再把 `符合` 立成一章，本篇就会出现"62 条全划分"的第二个计数口径，而 §0.3 的两个 marker 集合（8 + 6 = 14）与 §9 的 26 只对非符合成立，两个口径混用会让"8 + 6 = 14"失去可对读性。

因此 36 条只在 §0.2 与 §10 被列出，不参与分组，也不进入危险排序。

### 6.1 十条样本：符合的"符合"各不相同

`符合` 不是一个均质的桶。抽十条看，兑现方式至少有四种；它们都不提供"差异落在哪一层"的信息，这正是不能成章的原因。

| 条目 | 兑现的是什么 | 锚点 |
| --- | --- | --- |
| IS-01 | 顶层闭合表按代分层叠加，v2/v3 只增不改 | `blueprint/src/schema.ts:241` |
| IS-08 | v2 的执行面三键按名拒绝（`removed-field`） | `40-implementation-status.md:77` |
| IS-24 | Team 自治边界由三层 envelope 共同定义 | `packages/runtime/admission/envelope.ts:100` |
| IS-30 | Member 上界须有作者载体，缺席即拒 | `packages/runtime/member-io-policy/src/compile.ts:115` |
| IS-44 | 持久规则只应 REMOVE，不应放大 | `packages/runtime/src/plugin/vnext/overlay-decision.mjs:31-37` |
| IS-47 | 成员记录的持久化发生在供给链 | `40-implementation-status.md:193` |
| IS-52 | 域 schema 版本号 | `packages/storage/schema/stores.ts:61` |
| IS-54 | 追加表的 L2 stamp 可 bootstrap | `packages/storage/schema/stores.ts:95-96` |
| IS-56 | 合并门单命令、单 verdict token、固定 leg 序 | `40-implementation-status.md:223` |
| IS-58 | 第 12 条 leg 不进产品门 | `40-implementation-status.md:225` |

四种兑现方式：表与常量命中（IS-01、52、54）、语义一致（IS-24、44）、拒绝路径命中（IS-08、30）、结构事实成立（IS-47、56、58——"这件事确实发生在这一层"）。它们共享一个性质——**没有可指认的相反事实**，因此也不产生"层"的信息。

IS-44 是最能说明问题的一条：它判 `符合`，却正是 IS-45 那个 `不符` 的另一半（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:31-37`）。同一条代码，一侧符合、一侧不符，取决于断言问的是"只做 REMOVE 吗"还是"提交后有权威吗"。`符合` 只回答前一个问题。

### 6.2 36 条在本文里的唯一用途

36 条在本文只做两件事：一是让 §0.2 的合计 62 可复算（62 − 36 = 26）；二是让 §10 的对读表可以回答"某条编号为什么不在表里"——它在 `符合` 列，见 `40-implementation-status.md:245`。

除此之外，36 条不参与任何判断。把它们立成一章，会让读者把"被兑现"读成"无需关注"，而 §6.1 的 IS-44 与 IS-45 恰好证明这两件事不等价。

## 7. 危险排序

### 7.1 排序键

排序键是"会让调用方相信错误事实"的强度，拆成三个因子。

1. **错误信号是否以成功形状返回**：返回值、状态行、回执、`decided` 落库。成功形状最危险，因为它不触发任何补救动作。
2. **调用方能否从其他证据察觉**：有没有日志、类型、拒绝码、可读的注释。能察觉的降一档。
3. **后果落在权限或执行面，还是落在一句话上**：落在权限与执行面的升一档。

这不是严重性排序。一个明确的拒绝比一个成功形状的静默失真更不危险——前者会被处理，后者会被当成已完成。

### 7.2 第一项：权限变更返回 `changed:true`，而有效车道未变

证据链如下，全部为静态阅读，只有第 5 条是已记录的测量（本轮未重跑）。

1. 两个提交分支都返回成功形状：`packages/runtime/governance/service.ts:993` 与 `:1339` 均为 `return { changed: true as const, snapshot }`。无变更走另一支——`:1155-1162` 在 `!plan.changed` 时返回 `{ changed: false as const, reason: 'no-change' as const }`。
2. 工具层原样转出：`packages/tools/src/tools.ts:1646-1652` 返回 `status: 'permission-mutated'`、`changed: settled.value['changed'] === true`。工具描述自己写着 "a granted proposal still faces the compiled lane, which refuses the call"（`packages/tools/src/tools.ts:1531`）。
3. 持久叠层只表达 deny：`packages/runtime/src/plugin/vnext/overlay-decision.mjs:31-37` 原文 "A durable ALLOW can never widen the compiled lane, and a durable ASK is not turned into a deny by this module"。
4. revoke 也会被读成"收紧了"：`packages/runtime/governance/permission-mutation.ts:84-92` 写明，若 revoke 让更松的剩余规则作答（reveal），该变更在扩张轴上按 expansion 处理——即 `changed:true` 并不等于"更严"。
5. 已记录的测量：`docs/STATUS.md:400` 记 grant 回 `{"status":"permission-mutated","verb":"grant","changed":true}`、overlay 落 gen 1，worker 重试 `read /etc/hostname` 仍是同一条 `LANE_DENY`、同一 policy generation；同段明写"这是设计法，不是回归"。编译车道的拒绝本身在 `docs/STATUS.md:398` 有两条 `LANE_DENY` 的记录。

为什么排第一：`changed:true` 是成功形状，而且往往是调用方唯一能读到的字段。错误事实是"权限已生效"，而有效判定没有变化。第 5 条同时限制了这条的读法——它不是回归、不是已确认缺陷，而是"返回值语义与有效权限不一致"这一事实本身。

### 7.3 第二项：治理介入审批通过后，调用永不恢复

1. 终态标记优先于决议：`packages/runtime/control/service.ts:3230-3240` 的注释写明 durable abandon 是终态标记、在 decided 检查之前、零耐久副作用；命中即抛 `CONTROL_REQUEST_ABANDONED`，原文 "an abandoned request can never become an allow"。
2. 启动结算会主动放弃：`packages/runtime/src/plugin/vnext/root.ts:3742-3747` 对未消费的请求调 `abandonControlRequest`，reason 按 `consumed` 取 `execution-outcome-unknown` 或 `invocation-abandoned`。
3. 等待桥按类型拒绝，不是超时：`packages/runtime/control/service.ts:4833-4844` 在轮询里先查 abandon 再查 decision，命中即 typed reject；随后 `:4845-4848` 才查 decision。
4. 没有跨进程续接：`packages/runtime/control/service.ts:4694-4703` 自述 "Minimal alpha.2 implementation: poll the durable control state … No durable waiter scheduler, no cross-process continuation"；默认 250 ms 的轮询只是进程内 cadence。
5. 恢复路径只有重新发起：`docs/plans/active/alpha5-sandbox-first/V016-RC1-GO-NO-GO.md:110`（O9）写 "recovery is re-issue, no auto-redelivery"。
6. PD-39 的原始状态词照录，不转述：`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:107` 原文 "(PARTIAL — Gap 1 FIXED/merged `f5dcb9952`/#693; Gap 2 CLOSED by re-measurement 2026-11-12: the accepted-not-claimed window now ends decidable-pending … narrowed promise + operator runbook + P2 surface landed, no redelivery)"。

为什么危险：审批者看到 allow 落库（成功形状），发起方看到的是终态拒绝或永不 settle；两侧对"这一请求的命运"持有不同事实。`docs/plans/active/alpha5-sandbox-first/V016-RC1-GO-NO-GO.md:110` 把它定为 "Low (disclosed, by design)"——这是发布裁决，不是测量；它降低的是发布风险，不是调用方误读风险。

### 7.4 第三项：成员→Leader 的 relay 只按 turn 交付，无溢出策略、无未交付回执

1. 设计侧的交付目标是"收件箱/会话收到"：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1810`（§24 概念流："target Agent inbox/session receives attributed relay/context"）。
2. 交付原语的成败边界是"会话接受输入"，不是"模型看到"：`packages/runtime/messaging/coordinator.ts:494-507` 写明 port 的 success boundary 是 acceptance，收件方的模型 turn 不被等待——"messaging is an input delivery primitive, not a work execution primitive"。
3. `followup` 一律拼到下一 turn：`packages/runtime/src/plugin/vnext/agent-bindings.mjs:3785-3793` 原文 "ALWAYS splices into the recipient's NEXT-TURN inbox … the input is queued BEHIND it — possibly forever"；返回体在 `:3854-3861` 给 `inboxTarget: 'next-turn'`、`queuedBehindOpenTurn`、`visibleAfterTurnEnd`。
4. 确认事实记的是"已投递"，不是"已读到"：`packages/runtime/messaging/coordinator.ts:564-576` 的 `confirmationPayload` 九键（`action`、`requestToken`、`factSequence`、`fromHumanId`/`fromInstanceId`、`recipientInstanceId`、`deliveryMode`、`deliveredToInstanceId`、`deliveredToSessionId`、`at`）里没有读回执字段；落点三字段在选择分支追加（`:712-721`），而它们自己的注释说 "This is a snapshot, not a liveness guarantee"（`packages/runtime/src/plugin/vnext/agent-bindings.mjs:3792-3793`）。
5. 已披露的测量：`docs/STATUS.md:66` 记 "**#878 未修**（成员→Leader 的 relay 一轮 24 条只到场 1 条）"；`docs/TRIAL-GUIDE.md:43` 记 `.50` 的披露 "**未声称**：#878（长 turn 下 `next-turn` 一次只 claim 1 条）**没有**修"。

为什么危险：`delivered` 与 `queuedAtIndex` 是成功形状，而"入队了"与"模型看到了"是两件事。那里补的是"回执照说落点"，不是交付保证；`next-turn` 队列在长 turn 下的消费速率没有设计规定，也没有未交付回执。

### 7.5 第 4–7 位

- **第四：闭合表少一个位置**（IS-06；IS-03 已按 T13 #12 翻正，不再计入）。调用方按设计写 YAML 会被闭合表拒绝，拒绝是明确形状，能立刻被察觉，故低于前三；但错误事实是"设计说可以这么写"。锚点：`blueprint/src/blueprint-v4.ts:93-97`、`:123`。
- **第五：实现空白**（IS-33、36、38、39、40、46）。缺调用方，读代码即可发现；没有成功形状在说谎，因为端口从来没有返回值。锚点：`packages/runtime/tool-admission/index.ts:30-32`。
- **第六：文本层与文本时点**（IS-07、IS-34、IS-12、IS-13、IS-14）。注释与文案说谎，行为正确；代价是误导读者与下一轮实现者，不是误导调用方。锚点：`packages/runtime/src/plugin/vnext/root.ts:927-932`、`blueprint/src/blueprint-v4.ts:349`。
- **第七：证据不足的两条**（IS-43、IS-55）。尚未判定，风险是"不知道"而不是"相信错"。锚点：`packages/storage/schema/stores.ts:84-91`。

### 7.6 前三项的可核对形状

三项都有一条"看到什么就以为成了"的具体形状。把它们写出来，是为了让读者能对照自己手里的证据判断处在哪一步。

| 项 | 看到的形状 | 缺的那一步 | 一句话核对 |
| --- | --- | --- | --- |
| 权限 | `changed:true`（`packages/runtime/governance/service.ts:993`） | 有效判定重算（`docs/STATUS.md:400` 记仍是 `LANE_DENY`） | 变更后拿同一请求再跑一次，看拒绝码是否变化 |
| 审批 | allow 落库（`packages/runtime/control/service.ts:4845-4848`） | 等待方恢复（`:4833-4844` 先判 abandon，`:3230-3240` 终态优先） | 查请求是否已进入 abandon 终态 |
| 消息 | `deliveredToSessionId`（`packages/runtime/messaging/coordinator.ts:564-576`） | 模型读到（`packages/runtime/src/plugin/vnext/agent-bindings.mjs:3785-3793` 的 NEXT-TURN 队列） | 查 `queuedBehindOpenTurn` 与 `visibleAfterTurnEnd` |

三行的核对动作都不需要重跑整套门禁，只需要在现有返回值之外多看一眼第二字段；这也是三项排在最前的原因——它们离"被察觉"只差一个查询。

### 7.7 排序的稳定性

三项的次序不依赖"谁更严重"的主观判断，只依赖三个可复算的因子：成功形状（三项都取最高档）、能否从其他证据察觉（权限与审批要读源码或读状态记录，消息有一行确认字段，故消息排第三）、后果是否落在权限与执行面（三项都在）。

因此次序会变动的条件是可枚举的：若某天 `changed:true` 被替换为带范围的返回（如"仅记录，不生效"），第一项降到文本层；若等待方能在终态之外恢复，第二项降为"disclosed by design"；若 `next-turn` 出现溢出策略与未交付回执，第三项降为实现空白。反过来，任何新增的"成功形状 + 有效行为未变"组合都应插到这三项之前或之间，而不是另起一节。

## 8. 最危险的一类：IS-45 与 IS-29 这一对

### 8.1 结论

最危险的不是某一组条目，而是**IS-45 与 IS-29 这一对**：一端是三效果授权模型，另一端是 deny-only 覆写模型，两端的产物都对外呈现为成功。

- **IS-45**（`40-implementation-status.md:169`）：设计把持久规则的权威时点写在提交成功之后（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1007`），快照可带 allow / ask / deny 三种 effect；代码侧叠层只表达 deny（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:31-37`）。
- **IS-29**（`40-implementation-status.md:139`）：断言要求"判定读最新文档"与"交叠是逻辑的、活的"两个要件（`docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:24`）；代码侧前一个成立，后一个只对持久 deny 成立（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:1-10`、`:52`、`:55`）。

两条合读才出现的命题是：**授权确实存在，有效判定确实没变**。`changed:true` 由 `packages/runtime/governance/service.ts:993` 给出，同一时刻的 `LANE_DENY` 由 `docs/STATUS.md:400` 记录；两个事实都不假，而"授权生效"这个结论只在前者成立。

### 8.2 为什么不给它们新类名

IS-45 记 `不符`、IS-29 记 `部分`，这两个值是 40 的裁决，也是本篇的分组依据。给这一对另立类名（例如"模型冲突"）会立刻制造两个问题：那个类名与 40 的任何状态值都不对应，于是同一个词会在两篇里指不同条目；而 `不符`/`部分` 两条本身已经完整描述了"两端各自成立、合读不一致"。

因此这一节做的是**合读**，不是分组：两条仍留在 §3 与 §5，§10 的归属列不变。危险度可以叠加，状态不能改。

### 8.3 为什么它比单个条目更危险

排序键的三个因子在这里同时取到最高档。

1. **成功形状**：`changed:true` 是返回值里唯一的结论字段（`packages/runtime/governance/service.ts:993`、`:1339`），调用方没有第二个字段可读。
2. **难以察觉**：叠层侧的 deny-only 是模块头的设计声明（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:1-10`），不在工具结果里；察觉到它需要读源码或读到 `docs/STATUS.md:400` 那条测量。
3. **落在权限与执行面**：错误事实直接改变"下一次调用会不会被允许"的判断，而不是改变一句话的措辞。

与 §7 的前三项是同一族：第一项是 IS-45 的返回值面，第二项是审批面的终态，第三项是消息面的成功形状。三项里最靠前的这一项，正是 IS-45 与 IS-29 合读的那一面。

### 8.4 可证伪点

如果出现下述任一证据，本节的"最危险"结论应被推翻：

- `changed:true` 的返回值在调用侧被明确限定为"仅记一行、不代表生效"，且有类型或拒绝码强制这一读法；
- 编译车道与持久叠层被合并为单一权威点，或两者之间出现一条声明过的合成规则（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1007` 的权威时点被改写为"两条权威并存"）；
- `docs/STATUS.md:400` 的测量在后续轮次被推翻，即同一 `changed:true` 之后的有效判定确实改变。

三条都不来自"谁更该改"的判断，只来自"错误事实是否还会以成功形状返回"。

### 8.5 这一对与 §1、§2 的关系

这一对不是"缺规定"也不是"缺调用方"：两端的结构都在、都在被调用（`packages/runtime/governance/service.ts:993` 是活路径上的提交分支），缺的是两侧对"权威时点"的共同约定。因此它既不能并入 §1（设计侧有明文：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1007`），也不能并入 §2（调用方存在）。

这正是本篇把它单列一节而不是单列一章的原因：它没有新的状态，只有新的读法。若把它升格成一个组，组内两条会分别从 §3 与 §5 里被抽走，§0.2 的分布表就不再等于 40 的 §7.1——那正是本篇一开始要避免的错位。

## 9. 计数自检

| 检查 | 期望 | 实际 |
| --- | --- | --- |
| §1 条数 | 8 | 8（IS-15、16、17、18、19、20、21、23） |
| §2 条数 | 6 | 6（IS-33、36、38、39、40、46） |
| §3 条数 | 5 | 5（IS-06、07、22、34、45） |
| §4 条数 | 3 | 3（IS-12、13、14） |
| §5 条数 | 2 + 2 | 2（IS-29、37）+ 2（IS-43、55） |
| 26 = 5 + 6 + 8 + 2 + 2 + 3 | 26 | 26 |
| 非符合 = 62 − 符合 | 26 | 62 − 36 = 26 |
| `【设计空白】` + `【实现空白】` | 8 + 6 = 14 | 14 |
| 组名与 40 状态值 | 六个，逐条相等 | `未设计` 8、`未接线` 6、`不符` 5、`文档滞后` 3、`部分` 2、`证据不足` 2 |

逐条点名可查：§1 八条、§2 六条、§3 五条、§4 三条、§5 四条，26 个编号互不重复，也没有落在组外的非符合条目（§0.2 表与 §10 表可互查）。`符合` 36 条按 §6 不参与。

## 10. 归类对读表

26 条非符合压成一张表（另附 `符合` 的 IS-03 一行，见 §3.3）：40 状态与 40 行号是裁决与位置，本篇所在节是归属。行号由 `grep -n '^| IS-'` 在本轮取得的 40 上逐行回读（40 共 477 行）。

| IS | 40 状态 | 本篇所在节 | 40 行号 |
| --- | --- | --- | --- |
| IS-15 | 未设计 | §1 | `40-implementation-status.md:108` |
| IS-16 | 未设计 | §1 | `40-implementation-status.md:109` |
| IS-17 | 未设计 | §1 | `40-implementation-status.md:110` |
| IS-18 | 未设计 | §1 | `40-implementation-status.md:111` |
| IS-19 | 未设计 | §1 | `40-implementation-status.md:112` |
| IS-20 | 未设计 | §1 | `40-implementation-status.md:113` |
| IS-21 | 未设计 | §1 | `40-implementation-status.md:114` |
| IS-23 | 未设计 | §1 | `40-implementation-status.md:116` |
| IS-33 | 未接线 | §2 | `40-implementation-status.md:157` |
| IS-36 | 未接线 | §2 | `40-implementation-status.md:160` |
| IS-38 | 未接线 | §2 | `40-implementation-status.md:162` |
| IS-39 | 未接线 | §2 | `40-implementation-status.md:163` |
| IS-40 | 未接线 | §2 | `40-implementation-status.md:164` |
| IS-46 | 未接线 | §2 | `40-implementation-status.md:170` |
| IS-03 | 符合（已翻正） | §3 | `40-implementation-status.md:72` |
| IS-06 | 不符 | §3 | `40-implementation-status.md:75` |
| IS-07 | 不符 | §3 | `40-implementation-status.md:76` |
| IS-22 | 不符 | §3 | `40-implementation-status.md:115` |
| IS-34 | 不符 | §3 | `40-implementation-status.md:158` |
| IS-45 | 不符 | §3 | `40-implementation-status.md:169` |
| IS-12 | 文档滞后 | §4 | `40-implementation-status.md:81` |
| IS-13 | 文档滞后 | §4 | `40-implementation-status.md:82` |
| IS-14 | 文档滞后 | §4 | `40-implementation-status.md:83` |
| IS-29 | 部分 | §5 | `40-implementation-status.md:139` |
| IS-37 | 部分 | §5 | `40-implementation-status.md:161` |
| IS-43 | 证据不足 | §5 | `40-implementation-status.md:167` |
| IS-55 | 证据不足 | §5 | `40-implementation-status.md:201` |

读表四点：

1. 全表 27 行（26 条非符合 + `符合` 的 IS-03 一行），按状态列数回去：`未设计` 8、`未接线` 6、`不符` 5、`文档滞后` 3、`部分` 2、`证据不足` 2，与 §0.2 两列相等，与 §9 的逐节条数相等。
2. 磁盘上的 40 在 §2 表 `:112` 与 §7.1 `:248` 都把 IS-19 记为 `未设计`，两处一致；40 §7.3 `:268` 的"共 **8** 条"正是这八条。因此 `【设计空白】` = 8、`【实现空白】` = 6、8 + 6 = 14，本文与磁盘 40 没有差一格。
3. 40 §7.3 `:273` 把 `不符`、`部分`、`证据不足` 排除在两个 marker 集合之外。本文的分组正是沿这条排除边界展开：§1、§2 是集合内，§3、§4、§5 是集合外，所以"14"与"26"是两个互相可对读而不互相替代的数。
4. IS-45 与 IS-29 在 §7、§8 再次被讨论，归属仍为 §3 与 §5；合读不改变行号，也不改变状态。

## 证据边界

### A. 本轮读过的

- 全文通读：`40-implementation-status.md`（477 行）。
- 设计侧按行窗口读：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:348-362`、`:383-388`、`:1806-1814`；`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:45-55`；`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:43-55`、`:77-79`；`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:59-70`；`docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:722-758`；`docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:165-182`；`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:337-352`、`:1003-1010`；同目录 `alpha4-implementation-plan.md:20-28`；`docs/plans/memo/post-alpha4-debt-register.md:92-96`。
- 代码按行窗口读：`blueprint/src/blueprint-v4.ts:59-68`、`:85-101`、`:120-132`、`:182-190`、`:345-356`；`blueprint/src/schema.ts:390-398`、`:443-459`；`blueprint/src/blueprint-v5.ts:46-60`；`packages/domain/member/src/roster.ts:136-144`；`packages/runtime/src/plugin/permission-plane.ts:146-158`、`:280-292`；`packages/runtime/tool-admission/index.ts:26-36`；`packages/runtime/src/plugin/vnext/root.ts:925-935`、`:3738-3750`；`packages/runtime/src/plugin/vnext/overlay-decision.mjs:1-60`；`packages/runtime/src/plugin/live/ptc-escalation-row.mjs:85`；`packages/runtime/src/plugin/host.ts:2749-2750`；`packages/runtime/src/plugin/vnext/agent-bindings.mjs:3780-3800`、`:3848-3864`；`packages/runtime/messaging/coordinator.ts:490-515`、`:560-580`、`:708-725`；`packages/runtime/admission/envelope.ts:96-114`；`packages/runtime/activation/checks.ts:570-580`；`packages/runtime/member-io-policy/src/compile.ts:110-122`；`packages/runtime/governance/service.ts:985-998`、`:1150-1165`、`:1332-1344`；`packages/runtime/governance/permission-mutation.ts:80-95`；`packages/runtime/control/service.ts:3226-3242`、`:4690-4706`、`:4828-4850`；`packages/tools/src/tools.ts:1526-1536`、`:1640-1662`。
- 记录与仓库文档按行窗口读：`docs/STATUS.md:1-10`、`:396-402`；`docs/TRIAL-GUIDE.md:40-47`；`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:104-112`；`docs/plans/active/alpha5-sandbox-first/V016-RC1-GO-NO-GO.md:106-114`。

### B. 行号的回读方式

- 40 的 `IS` 行号：`grep -n '^| IS-' 40-implementation-status.md`，逐行取得，未复用 40 内的任何自述行号。
- 代码与文档锚点：`sed -n` 逐窗口回读；凡本文与 40 引用同一锚点，以本文回读到的行号为准。40 的条内证据（例如 `.decisions.decide` 的 32 处命中、`product-assembly.ts:109`/`:1379`、`stores.ts` 的实现侧）本轮未重跑，仍按 40 的记录引用，并在 C 节点名。
- 只有 `docs/STATUS.md:400`、`:398`、`docs/STATUS.md:66`、`docs/TRIAL-GUIDE.md:43`、`PRODUCT-DEBT-REGISTER.md:107`、`V016-RC1-GO-NO-GO.md:110` 这六处是"已记录测量"的引用；其中前两处与第三处是别人的测量记录，不是本轮实测。

### C. 没读、因此不作判定的

- `packages/storage/repositories/team-domain.ts` 只确认存在，未逐行读——IS-55 的 `证据不足` 不覆盖实现侧是否真的只在表为空时 bootstrap。
- `packages/runtime/team-services/src/product-assembly.ts:109`、`:1379` 未亲自读，引用来自 40 的检索记录（`40-implementation-status.md:184`）；IS-43 因此保持 `证据不足`，不升级为"存在第二个编译入口"。
- `packages/runtime/control/service.ts` 只读了 abandon、等待桥、boot settlement 三处，未读 `requestControl` 与 `recordExecutionResult` 的完整路径。
- `packages/tools/src/tools.ts` 只读了工具描述与 grant/revoke 结果映射两段，未读其余工具的结果形状；§7.4 的"成功形状"结论只覆盖消息与权限两个面。
- 运行时实测一律未做：本工作树未启动实例、未跑门禁、未跑任何 trial。

### D. 结论强度

- §1–§5 的条目级结论是 40 状态列的**重排与落层说明**，不新增真假判定；每个锚点都指向两侧之一，读者可逐条复核。
- §8 的合读依赖"两处都在做"这一形态判断；形态本身有锚点（`packages/runtime/governance/service.ts:993`、`packages/runtime/src/plugin/vnext/overlay-decision.mjs:31-37`），但"两端都自称权威"是解释性判断，不是测量。
- §7 的三项证据链末环都是"已记录测量"，不是本轮实测；三项都不构成"问题已消失"或"已确认回归"的判断。
- §10 的计数与 §0.2 同源；若换一份 40，计数会随之变化，本文的行号以本轮回读的这一份为准。

### E. 负向检索的范围

本篇不新增负向检索断言，六条 `未接线` 的"零生产调用方"沿用 40 的范围与限定：`packages/` 全树、`scripts/`、`tests/` 下的 `*.ts` / `*.mjs` / `*.json`，排除 `dist/` 与 `node_modules/`；不覆盖 `*.cjs`、`*.js`、JSON 配置里的动态加载、运行时字符串拼出的模块名（`40-implementation-status.md:458`、`:460`）。因此本文的"零"与 40 的"零"是同一个范围下的零，不能读成"任何地方都没有调用方"。
