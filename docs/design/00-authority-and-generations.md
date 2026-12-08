# 00 — 权威序与代际

<!-- authority-superseded: 2026-12-09 -->

> **⚠ 2026-12-09 owner 裁决：本文下的"权威序"段落已作废，勿据此裁决。**
>
> 本集原先按「upstream 契约 → 四份 20260829 冻结文档（自称语义唯一权威）→ `active/` → …」的**载体等级**排序，并把 `docs/design/` 定位为"不是权威层"。该排序**已被 owner 2026-12-09 裁决废止**，替换为唯一规则：
>
> **同一主题以最晚出现的那一次决策为准（last decision wins）。** 文档自称「冻结 / final / 语义唯一权威 / 只读」不构成例外；后出现的决策覆盖先出现的决策。沉默不是废止（只有显式「取代 / 否决 / 停用」才是废止，且须写清替代出处）；同日或日期不可判定时按载体级别兜底（owner 当轮裁决 > 已合并计划/ADR/决策登记 > memo > 一次性分析），仍判不了 = OPEN 升级 owner。完整程序见 `AGENTS.md` §文档权威序。
>
> 由此：**`docs/design/` 就是本仓唯一的权威设计集**（后续开发的设计权威在此，不在任何 `docs/plans/**`）；四份 20260829 文档降级为**历史基线 + 证据**。本文余下描述该旧排序与旧代际框架的文字**保留为历史记录**（只追加标注、不改写正文），正在按"每主题 = 当前裁决 + 出处 + 被取代历史版本"三件套重写。


本文覆盖 Team mode 的**文档权威结构**：八级文档权威序、执行协议自带的第二套七级序、代际三层（冻结语义 / 阶段设计 / 形状）、当前合同六字段的指针加不可变快照机制、冻结与只追加边界，以及 `docs/design` 各篇接管的职责。本文**不覆盖**任何产品语义、蓝图字段表、权限算式或实现状态——它们分别由 20–30 与 40/41 承担；也不复述 02 的逐文件清单与 03 的否决史。锚点格式为仓库相对路径加行号，行号只在本文写作时的 HEAD `d3f5e9a47` 上成立。

---

## 1. 八级文档权威序

`AGENTS.md:20` 是全仓唯一一处把整条文档权威链一次写全的条文；段标题在 `AGENTS.md:18`。该行同时给出裁决规则与记录义务：「冲突时按此序裁决，科学/设计理由需显式记录。」（`AGENTS.md:20` 末句）以下逐级展开的是这条链每一级**实际能决定什么**，不是对原文的改写。

### 1.1 第 1 级：upstream 公开契约

第一级是 upstream DSH 的公开契约，不是本仓库的任何文件。根约束写在 `AGENTS.md:6`，2026-12-09 起是三条可判红的规则：宿主树永不被写（R1）、只用公开面且每个发货包须有 C4 断言（R2）、mode-B fork 整体替换且登记（R3）；任何需要 upstream source patch 的路径仍是阻塞（`CORE_SEAM_BLOCKER`），不是待办。旧口号「`CORE PATCH BUDGET = 0`」已于同日退役，理由见 `10-constraints.md` §2.1。红线段再次禁止修改 upstream 源码、import 私有 API、patch-package/postinstall 改写（`AGENTS.md:50`）。

这一级能决定：宿主公开类型、公开方法、生命周期 seam 的语义边界。它不能由本仓库的冻结文档、计划或 ADR 扩大——本仓库只能选择「用哪个 seam」和「拒绝哪条路径」。因此凡是「upstream 行为如何」的断言，依据只能是 upstream 公开契约或本仓库实测二选一（`CANON.md:42`）；本仓库的文档不能作为 upstream 行为的证据。

### 1.2 第 2 级：四份 20260829 冻结文档

第二级是一个**打包条目**：`docs/plans/finished/` 下的四份 20260829 文档，括号内写明「只读、语义唯一权威」（`AGENTS.md:20`）。同一行记录了三次路径搬迁与最终落点：2026-09-02 由 `docs/plans/active/` 移入 `docs/plans/paused/`，2026-10-07 归档整理时移入 `docs/plans/finished/`（tracked，@ `b5c8d1dab`），冻结基线地位不变，路径引用以该行为准。

四份文件与各自自述的性质：

- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:13-18`：规定对象模型、所有权、持久化边界、运行时语义、信息流、权限模型、生命周期、兼容性与恢复/fork 语义；同处明确**不规定**文件路径、package 拆分、具体类名、函数签名、Phase、提交顺序或 coding task。
- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:3-8`：UI / Interaction 权威基线，核心 UI 语义冻结，上游架构基线指向 Architecture 文档。
- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:3-6`：代码迁移、仓库重构与实现路线权威计划。
- `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:3-9、:450`：任务卡、状态机与审查协议；执行编排角色。

这一级能决定：产品可观察语义、对象身份、权限模型的**类别**、UI 行为、开发顺序的原始要求。它不能决定：文件路径、类名与函数签名（`Architecture:14`）、今天实际合法的字段键名与闭合表（`packages/domain/blueprint/src/blueprint-v4.ts:87-97`、`docs/BLUEPRINT-VERSIONS.md:37-39`）、实现是否完成（40/41 的职责）。它也不能被后续阶段文档静默改写：`Architecture:52-70` 用一张表列出本文明确取代的旧语义，取代必须逐条写出，而不是默认继承。

### 1.3 第 3 级：`docs/plans/active/` 当期执行计划

第三级是当期执行计划（`AGENTS.md:20`）。目录性质在 `AGENTS.md:30`：当前是 `alpha5-sandbox-first/` 三份当前态文件（`current-implementation-plan.md`、`ALPHA5-SANDBOX-BACKLOG.md`、`TOOL-ACCEPTANCE-MATRIX.md`），用户/主 Agent 产物、禁 worker 改动，阶段完成即移入 `finished/`。当期计划文件自身把设计需求正本指向 memo，把机器权威指向指针快照（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:8-12`）。

这一级能决定：任务分解、并行 lane 与文件所有权、审查组成与顺序、每个 PR 的合并门、临时语义披露、证据目录（`docs/ROUTER_RULES.md:31`）。它不能决定：与冻结语义相反的产品行为。`AGENTS.md:20` 把冻结四份排在当期计划之上，因此计划与冻结文档冲突时，冻结语义优先；计划能覆盖的是执行协议，不是语义基线。`ROUTER_RULES.md:9` 也从协议侧声明本文档不修改上游文档对语义、兼容性、UI、开发顺序的任何要求。

### 1.4 第 4 级：`docs/ROUTER_RULES.md`

第四级是执行协议（`AGENTS.md:20`），括号内特别标注「其 **§0 = 当期计划优先**裁决」。协议自述只规定四件事：谁执行、允许尝试几次、门禁如何验收、状态如何流转（`docs/ROUTER_RULES.md:7-8`）。§0 的标题即写明「2026-10-07 用户裁决，最高优先」（`docs/ROUTER_RULES.md:25`），裁决内容是「当期已验收的阶段计划自带的执行协议优先于本文档」（`docs/ROUTER_RULES.md:27`）。

这一级能决定：执行细节的默认值、blocker 语义、只追加日志纪律、无人值守纪律、git 纪律（`docs/ROUTER_RULES.md:37`）。它不能决定：语义、UI、开发顺序的实体要求（`:9`），也不能压过当期计划已声明的执行协议（`:27`、`:31`）。§0 的取代是**范围受限的取代**，不是整文档废止：未与计划冲突的条款继续有效（`:32` 的括注），计划未覆盖的细节按本文档补齐（`:39`）。

### 1.5 第 5 级：`docs/TEST_METHODS.md`

第五级是测试约束（`AGENTS.md:20`）。它约束测试运行时用哪棵树、DSH_HOME 放哪里、端口族、测试后必须复核什么：测试日志/产物写入 `dev/agent-workflow/evidence/<task>/`，测试运行后必须确认 `tests/deepseek-harness-test-use` 的 `git status --porcelain` 仍为空且 HEAD 仍等于基线（`docs/TEST_METHODS.md:57`）。证据体积政策与祖父条款也落在这里（`docs/TEST_METHODS.md:100`）。

这一级能决定：测试基础设施的形状与证据落点。它不能决定产品语义，也不能放宽第 1–3 级的约束；测试方法冲突时的记录义务与权威序其余部分相同。

### 1.6 第 6 级：`docs/migration/`

第六级是 legacy inventory / reuse map，参考性质（`AGENTS.md:20`）。它登记旧行为的清单与可复用面，用于解释迁移来源。它能决定：某项 legacy 行为「当时是什么」的参考描述；不能决定今天的需求。`ROUTER_RULES.md:18` 对 legacy 的定性更直接：legacy code 是「证据与参考，不是需求来源」。

### 1.7 第 7 级：legacy 代码

第七级是 legacy 代码，仅证据（`AGENTS.md:20`）。代码在这里的作用是回答「旧实现曾怎么做」，不是回答「新系统应该怎么做」。把 legacy 行为当需求来源会直接越过第 2–3 级；`AGENTS.md:51` 的红线把这条具体化：不得把 legacy Team SessionEvent 词汇当 Team mode 权威，对象模型以 Architecture 文档为准。

### 1.8 第 8 级：实现便利

第八级是最后一级，也是唯一没有文档载体的「级」。它的含义是：当以上七级都没有规定、且不存在语义冲突时，实现可以选择更方便的写法。它不能反过来修改任何一级；一旦某个实现选择需要触碰上层，冲突裁决就回到第 1–7 级，并按 `AGENTS.md:20` 末句记录科学/设计理由。

| 级 | 载体 | 能决定 | 不能决定 |
| --- | --- | --- | --- |
| 1 | upstream 公开契约 | 宿主 seam 语义 | 本仓库产品语义 |
| 2 | 四份 20260829 冻结文档 | 产品可观察语义 | 字段键名、路径、类名 |
| 3 | `docs/plans/active/` 当期计划 | 执行协议与任务分解 | 与冻结语义相反的行为 |
| 4 | `docs/ROUTER_RULES.md` | 执行默认值与纪律 | 语义、UI、开发顺序实体 |
| 5 | `docs/TEST_METHODS.md` | 测试与证据基础设施 | 产品行为 |
| 6 | `docs/migration/` | legacy 参考描述 | 今天的需求 |
| 7 | legacy 代码 | 旧实现证据 | 新系统需求 |
| 8 | 实现便利 | 未被规定的实现细节 | 任何上层决定 |

### 1.9 冲突裁决程序

`AGENTS.md:20` 只给出一句程序性规定，没有给操作步骤。把该句与相邻条文并置，可以还原出四步：

1. **定位两侧载体。** 先确认冲突的两句话各自属于哪一级。同一份文件内部也可能跨级（例如一份计划里引用冻结语义的句子与它自己的执行条款）。
2. **取较高一级。** 按 1→8 的顺序，编号小的一侧胜出。第 2 级内部还有一套更细的排序（见 §2）；第 3 级内部以当期计划三份文件的分工为准。
3. **显式记录理由。** 「科学/设计理由需显式记录」（`AGENTS.md:20`）。记录载体不是权威序段本身指定的：全仓被指定为逐轮事实唯一来源的是 `dev/agent-workflow/SESSION_ROUTER_LOG.md`（`AGENTS.md:24`、`AGENTS.md:64`），协议侧则明确要求「冲突必须记入执行日志（§7）并报告用户」（`docs/ROUTER_RULES.md:19`）。
4. **不能由脚本代判。** 语义优先级没有执行器：`scripts/doc-checks.mjs` 的检查清单是链接（`:111`）、被引路径（`:189`）、废弃词（`:252`）、契约形状（`:300`）、claim-evidence（`:333`）、id 唯一性（`:363`）、契约锚点（`:390`）、`eb-plan` 引用块（`:429`）与 ratification（`:469`）——`:407` 只决定全量检查的文档集合、`:514` 只按源路径选归属文档——没有一项判权威序、§0「以计划为准」、四裁决词或理由记录义务；其中 `checkPlanCitationBlocks` 只判 `eb-plan` 块引用的路径是否存在、baseline commit 是否为仓库对象、`phase_id` 是否与镜像冲突（`:429-464`）。因此裁决的可靠性来自评审与日志，不来自门禁。

【设计空白】「科学/设计理由需显式记录」没有指定记录位置。`AGENTS.md:20` 自身只写义务不写落点；落点是从 `AGENTS.md:24` 与 `docs/ROUTER_RULES.md:216` 的「只追加执行日志」推出来的，而不是由权威序段规定。

### 1.10 同级的两种特殊情况

**同一级内部冲突。** 第 2 级是四份文件的打包条目，其内部顺序由第二套序给出（§2）。第 3 级内部冲突以当期计划的 `current-implementation-plan.md` 为入口，待办与矩阵是它的下位入口（`AGENTS.md:30`、`current-implementation-plan.md:10-11`）。

**冻结文档自我取代。** `Architecture:52-70` 用「旧语义 / 最终语义」两列表明确取代旧文档与旧代码语义；这是冻结层内部唯一被制度化的取代形式。冻结文档之间的冲突不通过改写解决，只能由该表或后续明确裁决处理。

---

## 2. 第二套七级序：执行协议内部的冲突顺序

### 2.1 条文与逐级

`docs/ROUTER_RULES.md:18` 给出第二套、更细的冲突裁决顺序：

> upstream public contract → Architecture 文档 → UI 文档 → 开发计划 → 任务分包文档 → legacy code（证据与参考，不是需求来源）→ 实现便利。

上一行 `docs/ROUTER_RULES.md:11-14` 先逐条列出四份冻结文档及其角色：Architecture Frozen、UI Frozen、权威迁移计划、执行编排（任务卡、状态机、审查方法）。再下一行 `docs/ROUTER_RULES.md:19` 给出自我定位与记录义务：本文档与上游文档冲突时上游文档优先，冲突必须记入执行日志（§7）并报告用户。

七级与八级的差别集中在三处：

- 冻结四份在八级序里是**一个**条目，在七级序里被拆成 Architecture → UI → 开发计划 → 任务分包四个连续位次（`AGENTS.md:20` 对 `docs/ROUTER_RULES.md:18`）。
- 当期计划不在七级序的行内；它由 `docs/ROUTER_RULES.md:25-39` 的 §0 单独裁决。
- `docs/TEST_METHODS.md`、`docs/migration/` 不在七级序里；它们分别是执行协议的测试约束与参考层，由八级序定位。

### 2.2 两套序各管什么

两套序不是互相竞争的两份「总权威表」，而是回答不同问题的两张表。

**八级序管文档**：哪一份文档的内容在语义上更高。它的典型用法是「计划说 A，冻结文档说 B，谁改谁」以及「memo 与 active 谁说了算」。它把执行协议本身也当作文档排在第四级，所以它同时能回答「ROUTER_RULES 能不能改冻结文档的要求」。

**七级序管执行**：在执行协议的语境里，遇到引用冲突时按什么顺序取信。它的第一级与八级序相同（upstream 公开契约），中间四级是冻结包内部的细分，后两级是证据与便利。该序不引入新的语义来源，也不把 legacy 提升为需求。

两条可直接引用的分工判据：

- `docs/ROUTER_RULES.md:9` 声明协议「不修改上游文档对语义、兼容性、UI、开发顺序的任何要求」，并在 `:19` 自认「本文档与上游文档冲突时，上游文档优先」。
- `AGENTS.md:20` 把 `docs/ROUTER_RULES.md` 排在冻结四份与当期计划**之后**，所以协议文本本身不能反向覆盖前三级。

### 2.3 冲突时谁先

把两套序叠在一起，冲突按**冲突类型**分派，而不是按「哪张表更长」：

1. **产品语义冲突**（对象模型、权限类别、UI 行为、生命周期语义）→ 八级序第 2 级；第 2 级内部按七级序的 Architecture → UI → 开发计划 → 任务分包取先（`AGENTS.md:20`、`docs/ROUTER_RULES.md:18`）。当期计划与 memo 都不能改写这一层（`Architecture:52-70` 只允许显式取代表）。
2. **执行协议冲突**（任务分解、lane、文件所有权、审查组成、合并门、证据目录）→ 当期计划优先（`docs/ROUTER_RULES.md:31`），未被计划覆盖的细节回落到协议默认条款（`:39`）。八级序第 3 级高于第 4 级，与 §0 同向。
3. **upstream 行为冲突**→ 永远第 1 级；两套序在此完全一致，且协议要求记录并报告用户（`docs/ROUTER_RULES.md:19`）。
4. **同属冻结包、但分属不同文件**→ 七级序内部细分；`docs/ROUTER_RULES.md:16` 的路径留痕声明「语义、冻结地位与冲突裁决顺序均不变」，即搬迁不改变这条内部顺序。
5. **legacy 与现设计冲突**→ legacy 只作证据（`AGENTS.md:20`、`docs/ROUTER_RULES.md:18`），不得反向成为需求。

一个容易读错的点：`docs/ROUTER_RULES.md:27` 的「计划优先于本文档」**不等于**「计划优先于冻结文档」。§0 的优先范围被限定在计划自带的执行协议（`:31`），而执行协议不是语义基线；语义冲突仍回第 1–2 级。协议自己也在 `:37` 声明红线与 R1–R3 不被取代。

### 2.4 §0 的受限取代结构

`docs/ROUTER_RULES.md:32-36` 逐条点名被取代的条款，并限定「仅在其与当期计划冲突的范围内失效；计划未覆盖处仍适用」。被点名的四类：模型路由、每任务 ≤3 次上限、每 Gate 三个互不可见审查子代理、「重审必须重做整个 Gate」。不被取代的清单在 `:37`：红线与 R1–R3、§5 阻塞语义、§6 风险台账、§7 只追加日志、§8.1 无人值守纪律、§8.3 git 纪律实质、§3.2 四裁决词表。

这种「逐条点名失效」而不是「整文档废止」的结构，是协议仍能对未覆盖事项生效的机制基础：一个条款只有被计划明确冲突时才失效，否则默认继续（`:39`）。

---

## 3. 代际三层

`CANON.md:87-103` 把设计分成三层。层与层之间不是版本先后，而是**权威种类**不同：冻结层回答「语义是什么」，阶段设计层回答「这一代新增/改变了什么」，形状层回答「今天什么能通过解析」。

### 3.1 冻结语义层

**属于这一层的文件：**

- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`
- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md`
- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md`
- `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`

四份的自述见 §1.2。同目录还有 G8 审计报告与 P8-S 收束计划，但 `AGENTS.md:32` 的措辞把「语义唯一权威」限定在四份冻结文档上，G8 与 P8-S 是归档的审计/收束输入，不是语义基线。

**它能决定：** 对象模型与身份、所有权与持久化边界、运行时语义、权限模型的类别划分、生命周期的状态语义、恢复与 fork 语义（`Architecture:13-14`）；UI 可观察行为的语义权威是 UI Design 文档本身（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:3-8`），Architecture 只把它列为范围内的一类，不展开。它也决定「哪些旧语义被取代」——但只能通过显式的旧/新对照表（`Architecture:52-70`）。

**它不能决定：** 具体文件路径、package 拆分、类名与函数签名、Phase 与提交顺序（`Architecture:14`）；今天合法的字段键名与闭合表（`packages/domain/blueprint/src/blueprint-v4.ts:87-97`、`docs/BLUEPRINT-VERSIONS.md:37-39`）；某项实现是否已经落地（40/41）；执行协议细节（`docs/ROUTER_RULES.md:7-8`）。它也不能被编辑：只读地位写在 `AGENTS.md:20`。

### 3.2 阶段设计层

**属于这一层的文件（按代累积）：**

- **pre-alpha3**：`docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:1-3`（把 governance / policy / compatibility / MCP / Control / Recovery 收敛为单一 authority graph）、同目录 `dsh-agent-team-pre-alpha3-refactor-plan.md`、`dsh-agent-team-pre-alpha3-grilling-ADR.md`。
- **alpha2 能力补完**：`docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:1-8`（Capability Completion / Static Authorization Closure），以及同目录的 hardening 与 permission-boundary 两份补充计划。
- **alpha4 硬治理**：`docs/plans/active/alpha4-permission-governance/` 三份——`ADR-alpha4-hard-governance.md:3-5`（Status: Accepted，2026-10-07，三轮 review）、`alpha4-permission-governance-spec.md`、`alpha4-implementation-plan.md:5-12`（目标、架构、spec/ADR 指针）。
- **alpha5 沙箱优先**：`docs/plans/memo/alpha5-sandbox-first-20261101/` 的五份设计正本（ADR / ARCHITECTURE / IMPLEMENTATION-PLAN / TOOL-ADOPTION-MATRIX / TRANSITION-PLAN），加 `docs/plans/active/alpha5-sandbox-first/` 的 18 份执行文件（`CANON.md:95-96`；目录实测同数）。
- **alpha6 评审分离**：`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:3-6`（ACCEPTED，2026-11-03，只定契约与数据流）。

**它能决定：** 每一代**新增**的语义裁决。v3 把两份权威上界变成必填并给出统一 `{rules}` 文法（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:71-118`）；v4 引入 per-tool 执行面 `toolBindings` 族，并确立「新族只 parse/hash、I/O 执行另轮」的分层（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50-52`、`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:21`），per-Member ceiling 载体在同轮计划里另按「最少新增字段」裁决（同计划 `:69`）；v5 引入唯一静态评审策略源 `reviewRouting`（`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:61`）。计划层还决定该代的阶段约束、验收门与执行顺序（`docs/ROUTER_RULES.md:31`）。

**它不能决定：** 已经被冻结层覆盖的语义（层序上冻结在上）；字段的精确键名与闭合表（`docs/BLUEPRINT-VERSIONS.md:37-39`、`.agents/skills/team-blueprint-authoring/SKILL.md:80-91`、`packages/domain/blueprint/src/blueprint-v4.ts:87-97`）；它也不能自行宣布成为运行时权威。alpha5 的 ADR 在 `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:3-5` 自述「在 PR #531 中仍为 DRAFT DESIGN，未成为运行时权威」，`:18` 明确「不是当前机器 Authority 或 `registry.yaml` 的替代品」。运行时权威只由 §4 的指针与快照承担。

**后一代不自动推翻前一代的未涉及条款。** 这是层内累积语义，不是版本覆盖：`CANON.md:93-96` 的表述是「按代累积，后一代不自动推翻前一代的未涉及条款」。因此引用时必须带代际，不能把 v5 的字段面当成对 v3 语义的重新裁决。

### 3.3 形状层

**属于这一层的文件：**

- `docs/BLUEPRINT-VERSIONS.md:3-6`：自述 living reference、单源回答「一份蓝图文档用哪个 `schemaVersion`」；`:10-11` 给推荐 5、接受 legacy 3/4、1/2 退役；`:28-31` 给版本法：一份文档只声明一个版本，语法是嵌套超集 v5 ⊃ v4 ⊃ v3，不能并存、不能原地升级。
- `docs/blueprint-authoring.md:3-6`：本地作者循环，明确本轮不交付完整 Web 编辑器与 Blueprint CRUD Remote。
- `.agents/skills/team-blueprint-authoring/SKILL.md:8-12`：作者面的对象定义与校验的 all-or-nothing 语义（任一违规整份拒绝）。
- `docs/trial/trial-team.v5.yaml:5-13`：随仓库发布的 v5 实例，注明 v5 文档就是 v4 面加上可选 `reviewRouting` 族。

**它能决定：** 今天合法的形状与版本选择；作者流程（stage / validate-save / refresh）；闭合字段集与示例；哪一代是推荐版本。它能决定「什么能通过解析」，这是作者与工具的直接依据。

**它不能决定：** 为什么某项语义如此。形状层没有 ADR 权威：`memberIoCeilings` 的权威链是计划层一句「最少作者字段和映射」（`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:69`，该计划全文不出现 `memberIoCeilings`）→ 代码定义键名与形状（`packages/domain/blueprint/src/blueprint-v4.ts:87-97`）→ 作者文档追认（`docs/BLUEPRINT-VERSIONS.md:38`、`.agents/skills/team-blueprint-authoring/SKILL.md:90`）；把 `VERSIONS`/`SKILL` 当作「设计已裁决」的引用会把事后追认误当事前授权。形状层也不能改写冻结语义或阶段裁决；它与代码同为**现行形状的证据**，而代码不是设计（`CANON.md:25`）。

### 3.4 关键事实：不存在一份文档同时覆盖字段与语义

Alpha.4 spec 写于只支持 v3 的时点：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:55-59` 的原文是「Alpha.4 supports Blueprint schema v3 only」，代码块为 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3]`。今天代码是 `[3, 4, 5]`：`packages/domain/blueprint/src/schema.ts:95`；退役集由支持集反算，`schema.ts:148-151`。

这个时间差不是矛盾，而是政策快照：运行集 `[3, 4, 5]`（`packages/domain/blueprint/src/schema.ts:95`）、推荐版本 5（`docs/BLUEPRINT-VERSIONS.md:10`）与 Alpha.4 当时的运行集 `[3]`（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:58`）分属三个时点，同一份文件里不会同时成立，引用时必须带时间点。它也解释了为什么任何一句「蓝图支持 X」都必须补上「哪一代、哪一天的运行集」。

由此得到本文要立的关键事实：**不存在任何一份文档同时覆盖「字段」与「语义」。**

- 冻结层只有**类别**：`Architecture:13-14` 规定语义范围，但不给键名；`Architecture:350-360` 的蓝图层清单逐行是类别（`PolicyState definitions (optional)`、`Team-owned ordinary capability policy`），不是键名表。
- 阶段设计层只有**增量裁决**：alpha4 spec/ADR 覆盖两份权威文档（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:71-118`、`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:11-30`），v4 与 v5 的 ADR 只覆盖新增族（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50-52`、`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:61`）。
- 形状层只有**现行合法形状**：`BLUEPRINT-VERSIONS.md` 给版本选择，`SKILL.md` 给闭合字段与示例，二者都不回答语义「为什么」。

完整描述设计中的产品行为，最小引用集是「三层五份」：冻结层（`Architecture:350-360`）、阶段设计层按族分工（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:71-118`、`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50-52`、`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:61`）、形状层（`docs/BLUEPRINT-VERSIONS.md:37-39`、`.agents/skills/team-blueprint-authoring/SKILL.md:80-91`）；且 `memberIoCeilings`、`teamRequirements`、`policyStates`、`capabilityPolicy`、`assurance` 这五项的三条腿分散在不同文件——`memberIoCeilings` 的设计句在 `docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:69`、键名与闭合表在 `packages/domain/blueprint/src/blueprint-v4.ts:87-97`；`assurance` 的设计要求在 `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:52-54`、代码只收两键（`packages/domain/blueprint/src/blueprint-v4.ts:123`）；`teamRequirements` 的语义在 `docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:725-757`、键名在 `packages/domain/blueprint/src/schema.ts:394-397`；`policyStates` 与 `capabilityPolicy` 在冻结架构里只有类别（`Architecture:350-360`），条目形状分别在 `packages/domain/blueprint/src/schema.ts:431` 与 `packages/domain/blueprint/src/validate.ts:1671-1696`（决策值闭合于 `schema.ts:460`）。没有一份文档能一次给出「设计裁决 + 精确形状 + 示例」三件套。`memberIoCeilings` 就是其中一例：族名与条目闭合表只定义在 `packages/domain/blueprint/src/blueprint-v4.ts:87-97`，正式 v4 Schema ADR 只承认 `toolBindings` 一族（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50-52`，全文不出现 `memberIoCeilings`）。

形状嵌套成立，闭合表不嵌套：v5 ⊃ v4 ⊃ v3 是形状超集（`docs/BLUEPRINT-VERSIONS.md:28-31`），但每一代有自己的闭合表与 parser：v4/v5 先剥掉新族、把版本号盖回前一代、再委托旧的冻结 parser（`packages/domain/blueprint/src/blueprint-v4.ts:586-590`、`packages/domain/blueprint/src/blueprint-v5.ts:288-291`）。因此「v5 的字段集不等于 v4 的超集语义」——一个键在上一代合法，不代表它在下一代按同一语义生效。

---

## 4. 六字段当前权威机制

当前合同的六个字段是 `phase_id`、`active_plan`、`backlog`、`matrix`、`baseline`、`baseline_collected`（`AGENTS.md:22`；镜像清单见 `dev/engineering/README.md:46-48`）。这六个字段的**唯一可编辑当前权威**是一条指针，不是一个文件树里的某份文档。

### 4.1 两键指针

指针文件是 `dev/engineering/current-authority.json`。全文一行：

`{"content_digest":"sha256:d85fdc1a78f055dc460799a6ff560daab541d0d7f96bb48294ff3dee76a398b3","snapshot_version":"as20261109r1"}`（`dev/engineering/current-authority.json:1`）

载体约束是机器强制的，不只是约定：

- 恰好两个键 `content_digest`、`snapshot_version`，按字典序比较；第三个键被拒绝，拒绝文本的理由是「a third key is a second authority smuggled into the pointer」（`scripts/current-authority.mjs:33`、`:87-88`）。
- `snapshot_version` 必须匹配 `asYYYYMMDDrN`（`scripts/current-authority.mjs:38`、`:90`），`content_digest` 必须匹配 `sha256:<64 hex>`（`:39`、`:91`）。
- 指针必须是普通文件；symlink 直接拒绝（`scripts/current-authority.mjs:82`），不得跟随。

### 4.2 不可变快照

`snapshot_version` 是唯一变成路径组件的指针值，拼接为 `dev/engineering/authority-snapshots/<version>.json`（`scripts/current-authority.mjs:93-96`）。当前目录有六份快照：`as20261025r1`、`as20261026r1`、`as20261102r1`、`as20261105r1`、`as20261105r2`、`as20261109r1`（目录实测；`CANON.md:63` 记录同一事实：6 份，当前指针 `as20261109r1`）。

一份快照的字段形状可以直接从当前快照读出（`dev/engineering/authority-snapshots/as20261109r1.json:1`）：`schema_version`、`snapshot_version`、`supersedes`、`authored_from`、`published_by`、`published_utc`、`content_digest`、`current_phase_statement`，以及 `current_contract` 下的六字段。当前快照自述 `supersedes: as20261105r2`，`authored_from: previous-snapshot:as20261105r2@e78bfd8af...`，`published_by: main agent: owner ruling D7 (2026-11-09)`，`published_utc: 2026-11-10T14:00:12Z`；六字段的 `baseline` 是 `cb2e41483af8447700fb3c2a25c2686705320692`，`active_plan` 指向 `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`。

首份快照 `as20261025r1` 的 `authored_from` 指向已退役的 `dev/agent-workflow/graph.yaml#current_contract@56b62dfbe...`，`supersedes` 为 `null`（`dev/engineering/authority-snapshots/as20261025r1.json:1`）。这条链本身记录了权威从 graph 块迁移到快照的历史。

不可变性的两个来源：

- **写入面唯一。** 快照只由 `scripts/publish-authority.mjs` 发布；该脚本的可写面被限定为 `dev/engineering/authority-snapshots` 一个相对路径模式，且明确「从未实现指针」「publish does not switch, switching does not publish」（`scripts/publish-authority.mjs:4-13`、`:26-28`）。
- **读取时校验。** 加载器把「指针声明的 digest」与「快照重算的 F0 digest」比对，并把快照自带 digest 也纳入校验；三层不一致即拒绝（`scripts/current-authority.mjs:66-72`、`:96-98`）。

### 4.3 唯一读入口

所有消费方只经 `scripts/current-authority.mjs` 读取六字段（`AGENTS.md:22`；`dev/engineering/README.md:38-41`）。读取律有四条硬边：

1. **失败即关闭。** 指针存在但无效（digest 不匹配、版本非法、多键、schema 违规、symlink）一律结构化拒绝，绝不回退到 `graph.yaml` 或 `dev/engineering/current-state.json`（`scripts/current-authority.mjs:11-23`、`:73-97`）。指针缺失是 `ABSENT`，只在切换前是合法状态；切换后按调用方语境判红（`:14-19`）。
2. **不读派生视图。** 加载器从头到尾不引用 `current-state.json`；拒绝文本明写「the derived mirror is not a source and was not consulted」（`scripts/current-authority.mjs:77`）。
3. **绝对路径拼接安全。** 版本语法是路径拼接前的唯一闸门（`scripts/current-authority.mjs:93-94`）。
4. **CLI 退出码自述语义。** `status` 模式 exit 0 表示指针可解析，3 表示 `ABSENT`（合法 pre-switch），2 表示 invalid 或 two-current（`scripts/current-authority.mjs:137`、`:160`）。`--print-baseline` 只从已验证的指针加快照取一行 baseline，失败 exit 2，不读 graph、不读镜像、不给默认值（`:145-151`）。

### 4.4 唯一写入口

移动指针只经 `scripts/switch-authority.mjs`（`AGENTS.md:22`）。这个脚本执行一个五步事务，步骤写在文件头（`scripts/switch-authority.mjs:10-24`），实现对应 `:139-229`：

1. **前置条件。** 旧指针的字节摘要必须等于 `--expect-pointer-digest`，或 `--expect-pointer-absent` 与现实一致；前置失败「touches ZERO bytes」（`:12-13`、`:150-158`）。
2. **先验目标快照。** 写入前用与读者同一套 `loadCandidateAuthority` 校验 schema、记录 digest、F0 digest、statement 语义；「a pointer can never be written that its own readers would refuse」（`:14-15`、`:160-165`）。
3. **原子写。** 同目录临时文件用 `O_EXCL|O_NOFOLLOW` 创建，`fsync(file)`，rename 覆盖，`fsync(dir)`；已存在指针必须是普通文件且 `nlink == 1`，symlink 与硬链接一律拒绝（`:16-19`、`:98-123`、`:158`）。
4. **重读并验证。** 落盘字节必须哈希回新指针，加载器必须解析指针→快照→六字段（`:20-21`、`:181-187`）。
5. **失败精确恢复。** 第 3 步之后任何失败都恢复旧字节（按 digest 验证）或恢复「不存在」；恢复失败是本工具最响的失败（`:22-24`、`:201-228`）。

两个脚本的分工是刻意的：发布与切换分离，发布只创建不可变历史，切换只移动唯一可编辑指针（`scripts/switch-authority.mjs:5-8`）。

### 4.5 `TWO_CURRENT_AUTHORITY` 是点名红

两当前守卫的判据是「指针存在 **且** `graph.yaml` 顶层出现 `current_contract:` 行」：`scripts/current-authority.mjs:60-64` 返回 `TWO_CURRENT_AUTHORITY: ... exactly one current is allowed; the graph block was retired at the switch and must not come back (revert the switch commit set to roll back, never re-add the block beside the pointer)`。`graphBlockPresent()` 只认顶层 `^current_contract:`（`:49-55`）。

门禁侧，`scripts/ci-pr-gate.mjs:518-519` 在 `checkPointerCurrentContract` 里调用同一函数，命中即 `refused: 'TWO_CURRENT_AUTHORITY'`；该检查被折进 `state-freshness` 腿（`scripts/ci-pr-gate.mjs:2439`、`:2455` 起的 folded-in 判定）。`dev/engineering/README.md:43` 的措辞是「pointer + block coexisting = TWO_CURRENT_AUTHORITY, RED by name everywhere」。

### 4.6 回滚方式

回滚不是编辑指针、不是重新加回 graph 块，而是 `git revert` 切换 submit set（`AGENTS.md:22`；`dev/engineering/README.md:43-44`）。`graph.yaml:99-100` 的退役注记给出同一句话：回滚是 `git revert` switch commit set，「never re-adding the block beside the pointer」。

因此回滚的粒度是**提交集**：快照 `as20261025r1`、指针创建、graph 块移除发生在同一批提交里（`dev/engineering/README.md:41-44`、`:58-59`）。这也解释了为什么 `switch-authority.mjs` 不在两当前时拒绝写入，而是记 `two_current_pending: true`：graph 块的移除必须与指针进入同一提交，「graph block + pointer are one transaction at the git level」（`scripts/switch-authority.mjs:26-31`、`:198`）。

### 4.7 `graph.yaml#current_contract` 已退役的事实

`dev/agent-workflow/graph.yaml:84-104` 保留的是**退役说明**，不是块本身。原文：`current_contract REMOVED HERE 2026-10-25 (U2 / G2 switchover; snapshot as20261025r1 carries the six values byte-for-byte)`（`:91-92`），并写明唯一可编辑当前权威变成指针，读只经加载器、写只经事务脚本，块若重现即 `TWO_CURRENT_AUTHORITY`（`:92-100`）。该文件顶层的 `current_contract:` 键在 HEAD 上不存在；`grep -n '^current_contract' dev/agent-workflow/graph.yaml` 无匹配，只有上述注释与 `state_convergence` 的历史句（`:105`）。

切换提交号在 `dev/engineering/README.md:42` 记录为 `f44ca07dd23a62ee67d891afd02d1e1413dd0f3a`，快照为 `as20261025r1`。当前 `graph.yaml` 仍保留编排状态职责：`current_phase`、`state_pointers`、`ready`/`blocked`、轮次记录（`dev/engineering/README.md:44-45`、`AGENTS.md:41`）。六字段与编排状态的分界是：**六字段走指针，编排状态仍在 graph**。

### 4.8 派生视图不是权威

`dev/engineering/current-state.json` 是由 `node scripts/gen-current-state.mjs` 生成的只读装配视图，标记为 Generated、Never hand-edit，范围是存在性与静态事实，不证明运行时行为（`dev/engineering/README.md:5-8`）。六字段在视图的 `legacy_authority` 下**只复制、不解析**：`baseline` 保持冻结记录的 SHA 而不是变成 live HEAD，`matrix` 保持路径而不是变成工具表；这条由 `checkLegacyMirror()` 的 `LEGACY_MIRROR_VALUE` 在每次 `docs:sync --check` 强制（`dev/engineering/README.md:46-53`）。视图不能反推权威，生成器也没有任何路径写 `graph.yaml`（`:57-58`）。

`registry.yaml` 是另一类载体：只写不可推导的决策与引用，由人在 PR 里写（`dev/engineering/README.md:5-8`），不是六字段当前值。

---

## 5. 冻结与只追加边界

五个位置的边界性质不同：前三个是计划/设计文档目录，后两个是历史载体。它们的共同点是**写权限与写入方式受限**，但受限方式不是同一种。

### 5.1 `docs/plans/finished/**`

性质：已完成/已关闭计划与指南归档，只追加历史，不再作为当期需求来源；20260829 冻结四份、G8 审计报告、P8-S 收束计划现居此目录，四份冻结文档仍是语义唯一权威（`AGENTS.md:32`）。冻结文档的只读地位在 `AGENTS.md:20` 再次声明。

理由：语义权威必须稳定，否则任何后续计划都能通过「归档时顺手改写」改变基线。`docs/ROUTER_RULES.md:16` 记录了四份文档三次搬迁并声明「语义、冻结地位与冲突裁决顺序均不变」，即**目录位置可变、字节与地位不可变**。`dev/engineering/README.md:64-76` 还记录了一次冷读缺陷：早前一条「四份文档不在提交历史里」的断言是错的，错因是搜索了搬移前的 `paused/` 路径；该段同时给出纠错原则「a claim of absence must name the paths actually searched」。这说明 finished 的边界同时承担「路径解析正确性」的证据责任。

### 5.2 `docs/plans/memo/**`

性质：阶段设计/选型 memo 集（tracked）；现期是 `alpha5-sandbox-first-20261101/` 的五份设计正本，`AGENTS.md:31` 要求各文件顶部带 dated banner；当前五份正本中仅 ARCHITECTURE 带日期（标题 `2026-11-03`）。目录里实有 8 份 `.md`：五份正本加三份历史件（`docs/plans/memo/alpha5-sandbox-first-20261101/DELTA-POC-AFTER-B2R.md:40`、`docs/plans/memo/alpha5-sandbox-first-20261101/FORK-POC-RESOLUTION-PROPOSAL.md:1`、`docs/plans/memo/alpha5-sandbox-first-20261101/POC-PLAN.md:24` 均自述归档/历史地位）。

理由：memo 是**设计需求正本**，但不是运行时权威。alpha5 的 ADR 自述 DRAFT DESIGN、未成为运行时权威，且「不是当前机器 Authority 或 `registry.yaml` 的替代品」（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:3-5`、`:18`）。dated banner 的作用是把「哪一版设计、哪一天」固定在文件顶部，避免 memo 被当成持续更新的权威。

【设计空白】memo 在八级序里**没有对应级位**：`AGENTS.md:20` 从冻结四份直接跳到 `docs/plans/active/`，全文未提 memo。memo 的效力来自 `AGENTS.md:22` 与 `AGENTS.md:31` 把它标为「设计需求正本」，以及当期计划把它列为设计正本（`current-implementation-plan.md:8-9`）；它与 active 计划的相对位次只能由「设计需求正本 vs 执行计划」的语义推出，权威序本身没有写。

### 5.3 `docs/plans/active/**`

性质：当期执行计划；用户/主 Agent 产物，禁 worker 改动；阶段完成即移入 finished（`AGENTS.md:30`）。当前 `alpha5-sandbox-first/` 的三份当前态文件是 `current-implementation-plan.md`、`ALPHA5-SANDBOX-BACKLOG.md`、`TOOL-ACCEPTANCE-MATRIX.md`（`AGENTS.md:30`、`current-implementation-plan.md:10-11`）。

理由：一个阶段只能有一个可编辑的「当前」，否则执行者会读到两份互相竞争的待办。与六字段机制同构：六字段的唯一可编辑权威是指针（`AGENTS.md:22`），计划层的唯一可编辑当前是 active 入口。禁 worker 改动把写入权收敛到用户/主 Agent，避免 lane 执行者在自己的任务里顺手改写计划；计划缺项的处理是「先补计划文档再执行，不得用口头约定替代」（`docs/ROUTER_RULES.md:39`），这条只有在写入权集中时才可执行。

### 5.4 `dev/agent-workflow/SESSION_ROUTER_LOG.md`

性质：只追加执行日志（`AGENTS.md:24`、`AGENTS.md:64`、`AGENTS.md:41`）。协议侧规定主代理维护该日志，至少记录八类事实，且「日志随每轮工作落盘提交，不得只保存在会话记忆中」（`docs/ROUTER_RULES.md:216`、`:227`）；§7 属于 §0 声明「不被取代、全局有效」的条款（`docs/ROUTER_RULES.md:37`）。

理由：它是逐轮事实的唯一来源之一（`AGENTS.md:24`），也是冲突理由的实际记录载体（`docs/ROUTER_RULES.md:19`）。只追加由前缀法机械执行：base 版本的字节必须是 head 版本的精确前缀；缩小、改写、重排三种都失败（`scripts/check-append-only-log.mjs:14-17`）。失败不是 warn：`missing > 0` 报 `LOG_TRUNCATED_OR_REWRITTEN`，只在最后一行分歧报 `LOG_REORDERED_OR_REWRITTEN`（`:48-58`）；读不到 base/head 是 `refused` 而不是 pass（`:69-88`）。

该检查存在的原因是实测事故：两次 squash merge 各自用自身条目替换日志，#800 把 9276 行变成 26 行，#801 把它变成 48 行，且 `state-freshness` 只判最新 heading 与指针一致，因此「保留最新 heading、丢掉旧行」仍能通过（`scripts/check-append-only-log.mjs:3-21`）。自述边界也写在同处：前缀检查只保证保留，不保证新条目为真（`:19-21`）。

### 5.5 `dev/agent-workflow/evidence/**`

性质：证据目录 `evidence/<task>/`（`AGENTS.md:41`）；测试日志/产物写入这里（`docs/TEST_METHODS.md:57`）。可复用 kit 进 `tests/kits/`，任务专属 kit 留在 `evidence/<task>/` 作为自包含证据（`docs/TEST_METHODS.md:65`）。

理由：证据的功能是「证明某轮发生过什么」，因此它必须能保留当时的原始形状，包括后来被判定为临时标记的词。`docs/CONVENTIONS.md:14-15` 明写临时标记允许出现在 dated comment 与冻结证据中，包括 `dev/agent-workflow/evidence/` 下的文件；`docs/CONVENTIONS.md:87-88` 要求冻结证据「Leave it byte-identical」。这与文档规范化方向相反：文档正文要去标记，证据不去。

同时，新增证据受机械边界约束，不是无限制写入：committed evidence 只保留结论/索引/digest/文本 gate 日志，批量机器输出不提交；超过 1 MiB 且未具名豁免是 `EVIDENCE_OVERSIZED`，raw capture 名是 `EVIDENCE_RAW_CAPTURE`，cutoff 之后新增的 verbatim 机器产物名是 `EVIDENCE_VERBATIM_ARTIFACT`（`docs/TEST_METHODS.md:100`）。历史证据的搬迁不回改写历史：PR #366 把 20,148 个 tracked evidence 文件 `git rm` 出当前树，索引为 `RELOCATED-MANIFEST.tsv`，内容存本地内容寻址库（`docs/TEST_METHODS.md:97`）。

| 位置 | 写入方式 | 谁能写 | 边界理由 |
| --- | --- | --- | --- |
| `docs/plans/finished/**` | 只追加归档 | 主 Agent / 用户 | 冻结语义不可改写 |
| `docs/plans/memo/**` | 新目录 / dated banner | 设计轮作者 | 设计正本非运行时权威 |
| `docs/plans/active/**` | 覆盖当前态 | 用户 / 主 Agent | 一个阶段一个当前 |
| `SESSION_ROUTER_LOG.md` | 仅尾部追加 | 主代理 | 逐轮事实不可截断 |
| `evidence/**` | 新增文件 | 执行任务 | 证据字节不可清理 |

---

## 6. `docs/design` 各篇接管的职责

这一节只写职责划分，不写排期或写法。划分依据是 `CANON.md:124-147` 的文档边界矩阵；每篇的「不写什么」与「写什么」同等重要。职责按契约陈述，不按各篇正文的自述反推——判断一篇是否越界，用它自己的标题与锚点去对矩阵，而不是用它承诺自己写了什么。

### 6.1 卷 0：权威与历史（00–03）

- `README.md`：读法、目录、权威序指针、每篇一句话。它不写任何设计内容；权威序只指向 `AGENTS.md:20` 与 `docs/ROUTER_RULES.md:18`，不复制条文。
- `00-authority-and-generations.md`（本文）：八级序、七级序、代际三层、六字段指针机制、冻结/只追加边界、各篇职责。它不写逐篇摘要（那是 02），不写设计史（01），不写否决理由（03）。
- `01-design-history.md`：设计主线四阶段与每次转折的原因。它接管「为什么变成今天这样」的叙事，但不接管「今天代码是什么状态」——后者是 40/41。
- `02-design-inventory.md`：现存设计文档总目录，逐文件登记职责、状态、被谁取代。它接管「有哪些文档、各是什么性质」的登记，不重述历史叙述。
- `03-rejected-designs.md`：否决/撤回/取代清单及否决理由。它接管「不再成立的设计」的档案，不写现行设计。

这四篇都不构成语义权威：它们描述权威结构，不生产产品语义。`00` 能被引用为「权威序怎么读」，但不能被引用为「权限模型是什么」。

### 6.2 卷 1：约束与门禁（10–11）

- `10-constraints.md`：104 条开发约束全量，按 A–I 分类，逐条给自动判定状态；单列 48 条无自动判定约束；完整表达 R1–R3、退役口号的两处证伪与 `CORE_SEAM_BLOCKER` 判据。
- `11-gate-and-verdict-law.md`：12 腿逐腿、verdict 语言、waiver、证据界、验收等级。

这两篇接管**执行法**，其上位来源是 `docs/ROUTER_RULES.md`、`docs/TEST_METHODS.md`、`docs/CONVENTIONS.md` 与 CI 脚本，不是冻结语义。它们不生产产品行为；`10` 的单条约束正文与 `11` 的门禁机制细节互为禁越界项。

### 6.3 卷 2 的对象与语言（20–22）

- `20-object-model.md`：`TeamBlueprint`、`TeamSession`、`TeamDomain`、`MemberInstance` 的定义、身份与不变量；不写蓝图字段表。它的语义来源是冻结 Architecture（`Architecture:13-14`、`:52-70`），对象名与字段名以仓库真实名字为准：`MemberInstance.id`。
- `21-blueprint-language.md`：v3/v4/v5 全部字段、闭合表、解析分派、禁则；单列「形状嵌套但每代闭合表各自成立」。它接管形状层的**字段面**，因此必须显式引用 23–25 处理权限语义，不能把权限语义塞进字段表。
- `22-capabilities-and-tool-io.md`：`capabilities`、15 个团队工具、工具 IO 上界与 spill；不写单次调用判定。它接管工具面的形状与 IO 上界，判定式归 25。

20–22 合起来补的是「字段 + 对象 + 工具面」：它们让读者能回答「这个字段是什么、属于哪个对象、对应哪个工具」，但语义裁决仍要回 01/02 登记的阶段文档与 23–25。

### 6.4 卷 2 的权限三篇（23–25）

- `23-permission-layers.md`：L0–L4 层级模型本身——每层的承载者、能表达什么、谁写、谁读、层的边界。层名固定为 L0 租户硬界 / L1 蓝图声明权限 / L2 运行时耐久变更 / L3 单次调用判定 / L4 执行面（`CANON.md:107-118`）。
- `24-blueprint-permission-computation.md`：加载期从 L0/L1 到有效天花板的完整算式，含 preset 叠加与硬界裁剪；不写单次调用。
- `25-single-call-permission.md`：单次工具调用的权限计算——L3 判定加 L2 覆写加效果合法性，逐分支给判定式；不写加载期。

三篇共用同一套层名，不得自创（`CANON.md:105`）。它们接管的是**语义**里最容易被字段表吞掉的部分：`21` 给字段，`23–25` 给「字段如何变成一次判定的结果」。这也是「字段与语义分离」在本套文档内部的具体落法。

### 6.5 卷 2 的生命周期、执行、持久化、远端、宿主（26–30）

- `26-lifecycle-and-control.md`：成员/工作单元生命周期、控制请求、审批面；不写权限判定。
- `27-execution-plane.md`：两条执行路径、sandbox/OS、assurance；不写权限层级。
- `28-persistence-and-authority.md`：存储域/表/日志/世代/权威快照；不写对象语义。它与本文 §4 的分工是：本文写六字段指针机制与边界，28 写存储与世代本身。
- `29-remote-and-ui.md`：remote 面、UI 面、身份呈现；不写执行面。
- `30-host-seams.md`：upstream 公开 seam、R1–R3 的落地链路与 fork 登记表、阻塞判据；不写产品行为。

这五篇把冻结语义里的「运行时、持久化、UI、宿主」拆成可核对的面，并各自与代码状态保持距离：它们描述设计面，代码状态集中在 40/41。

### 6.6 卷 2 的实现状态两篇（40–41）

- `40-implementation-status.md`：逐条「设计声称 vs 代码实际」状态表。
- `41-audit-findings.md`：差异归类、最危险项、未接线清单。

这两篇接管**审计**，不是设计。它们可以引用 20–30 的条目作为「声称」，但不得在生产差距的同时改写声称；差异归因与逐条表分居两篇，避免一张表同时承担两种职责。

### 6.7 这套划分如何补上「字段 + 语义」

把 §3.4 的缺口映射到职责上：

| 缺口 | 接管篇 | 不接管的邻近篇 |
| --- | --- | --- |
| 字段键名、闭合表、解析分派 | 21 | 23–25 不写字段表 |
| 对象身份与不变量 | 20 | 21 不写对象生命周期 |
| 权限层模型与两段算式 | 23–25 | 21 只给字段 |
| 工具面与 IO 上界 | 22 | 25 只写调用判定 |
| 设计声称 vs 代码 | 40/41 | 20–30 不写状态表 |

`00` 的职责是把这张映射的**权威依据**写清：读者知道 21 的字段表为什么可以合法（形状层 + 代码证据），知道 23–25 的语义为什么可以合法（阶段裁决 + 冻结类别），知道两者冲突时按 §1–§2 裁决。它不替任何一篇做裁决。

---

## 证据边界

本文的断言分四类，核实程度不同：

1. **逐行读过的条文与代码**：`AGENTS.md`、`docs/ROUTER_RULES.md`（文首、§0、§7）、`docs/CONVENTIONS.md`、`docs/TEST_METHODS.md:57/97/100`、`docs/BLUEPRINT-VERSIONS.md`、`docs/blueprint-authoring.md`、`.agents/skills/team-blueprint-authoring/SKILL.md`、`docs/trial/trial-team.v5.yaml`、`dev/engineering/README.md`、六份快照中的两份、`scripts/current-authority.mjs`、`scripts/switch-authority.mjs`、`scripts/publish-authority.mjs` 头部、`scripts/ci-pr-gate.mjs:495-525/2439-2455`、`scripts/check-append-only-log.mjs:5-22`、`dev/agent-workflow/graph.yaml:82-105`、`packages/domain/blueprint/src/schema.ts:90-151`、alpha4 spec 的 `:55-59`、四份冻结文档的头部与 Architecture 的 `:12-18`/`:52-70`、alpha5 memo ADR 的 `:1-18` 与当前计划 `:1-22`、pre-alpha3/alpha2/alpha4 ADR/alpha4 实施计划/alpha6 ADR 的头部。行号在 HEAD `d3f5e9a47` 上成立。

2. **只读了头部或章节图、未逐行通读的文档**：`docs/plans/active/alpha5-sandbox-first/` 的 18 份（只核了入口计划与目录清单）、`docs/plans/memo/alpha5-sandbox-first-20261101/` 的另外四份正本与三份历史件、`docs/plans/memo/alpha6-review-separation/` 的其余四份、`docs/STATUS.md`（只核了 `:594` 与 `:768` 两处时间锚，未把它当状态来源）。因此关于「memo 五件套分工」与「alpha6 关联正本」的细节仍是 UNRESOLVED，本文不把它们写成断言。

3. **原先只到报告层、现已亲手回读的事实**：「权威序、§0、四裁决词、理由记录均无脚本执行」已按 `scripts/doc-checks.mjs:111-514` 的导出检查清单与 `:429-464` 的 `checkPlanCitationBlocks` 核实；「精确键名与闭合表不在设计文档里」已按 `docs/BLUEPRINT-VERSIONS.md:37-39`、`.agents/skills/team-blueprint-authoring/SKILL.md:80-91`、`packages/domain/blueprint/src/blueprint-v4.ts:87-97` 核实；「memo 目录 8 份、正本 5 份」已按目录清点与三份历史件头部（`docs/plans/memo/alpha5-sandbox-first-20261101/DELTA-POC-AFTER-B2R.md:40`、`docs/plans/memo/alpha5-sandbox-first-20261101/FORK-POC-RESOLUTION-PROPOSAL.md:1`、`docs/plans/memo/alpha5-sandbox-first-20261101/POC-PLAN.md:24`）核实。这三条不再依赖转述。

4. **按缺失判断的事实**：`graph.yaml` 顶层无 `current_contract:` 键，依据是 `grep -n '^current_contract'` 无匹配加 `:84-104` 的退役注释；目录内 6 份快照依据 `ls`。缺失判断的证据强度低于逐行读取，读者应到 `dev/agent-workflow/graph.yaml` 与 `dev/engineering/authority-snapshots/` 复核。

5. **本文刻意不写的**：产品语义与字段表（20–30）、逐文件清单（02）、否决史（03）、门禁腿细节（11）、代码实现状态（40/41）、任务排期。另按体例，本文不引用任何其它检出或任务工作树；锚点一律相对仓库根，行号按 `CANON.md` §8 的行号快照生效。

6. **`docs/design` 各篇的职责划分**来自 `CANON.md:124-147` 的边界矩阵，不是来自各篇正文的自我描述；因此 §6 不给各篇内部的章节行号，越界判断以矩阵为准。
