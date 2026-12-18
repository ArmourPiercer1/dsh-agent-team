# 00 — 权威序与代际

<!-- authority-basis: 2026-12-09 单一时间规则（last decision wins；owner 裁决，规则本身见 `AGENTS.md` §文档权威序） -->

> 本篇承载 `04-decision-register.md` 的 23 条当前裁决：T1 #12、T8 #4–#5、T11 #13、T12 #1–#9 / #13 / #15–#17 / #20 / #22；第 230 轮补入 4 条：T1 #14、T3 #24、T12 #10、T12 #14。按机制重排；逐主题台账是 04 的对应 T 行。
> **本文已于 2026-12-09 按 owner 裁决改写。** 旧文本的八级／七级载体等级序已废止，本文不再复述它，只保留"它错在哪"的表（§1.6）。现行规则只有一条：**同一主题以最晚出现的那一次决策为准**；`docs/design/` 是本仓唯一的权威设计集。

本文覆盖 Team mode 的**文档权威结构**：2026-12-09 起的单一时间规则与五条判定细节、冲突处理程序、代际三层、当前合同六字段的指针加不可变快照机制、冻结与只追加边界，以及 `docs/design` 各篇接管的职责。逐主题的「当前裁决 + 出处 + 被取代历史版本」台账在 `04-decision-register.md`；本文只写规则与机制，**不复述任何主题的结论**。本文**不覆盖**产品语义、蓝图字段表、权限算式或实现状态——它们分别由 20–30 与 40/41 承担；也不复述 02 的逐文件清单与 03 的否决史。锚点格式为仓库相对路径加行号，行号以 2026-12-09 的树为准（`AGENTS.md` 行号按 PR #892 之后的版本计）。

---

## 1. 权威序：单一时间规则

### 1.1 规则

**同一个问题上，以最晚出现的那一次决策为准（last decision wins）**（`AGENTS.md:27`，owner 2026-12-09 裁决）。文档自我声明「冻结 / final / 语义唯一权威 / 只读」不构成例外：一份 20260830 的决策覆盖 20260829 的决策，哪怕后者自称冻结。

规则只有一条，是因为排序键只有一个：**决策发生的日期**。任何第二排序键（载体、篇幅、措辞强度、是否自称冻结）都会被"把话说得更硬"钻空子，而日期不会——它可以从载体机械取出（§2.2）。

### 1.2 合法决策载体：不设等级

七类载体都出裁决，彼此**没有**高低（`AGENTS.md:31`）：

| 载体 | 决策长什么样 | 日期取自 |
| --- | --- | --- |
| `docs/plans/finished/**` | 里程碑计划里的一节、冻结文档里的旧/新语义对照表 | 文首 dated banner；无 banner 时取**该决策段落（或整份文件）的引入 commit** 日期，不取「归档搬家」那次 commit |
| `docs/plans/active/**` | 当期计划里的裁决段 | 计划文首 banner / 该段的引入 commit |
| `docs/plans/memo/**` | ADR 的 `Status: Accepted` 与决策段 | ADR 头部日期行 |
| `docs/plans/issue-fix/**` | 复盘结论段 | 计划标题里的日期 |
| `docs/plans/third-party/**` | 外部建议（只是输入，采不采由本仓决策决定） | 文档日期 |
| `docs/design/**` | 本集各篇的裁决句、`04-decision-register.md` 的行 | 行内携带的决策日期 |
| `SESSION_ROUTER_LOG.md` / ADR / `dev/engineering/registry.yaml` / 已合并 PR | 逐字记录的 owner 裁决、`Status` 行、`decided` 字段、PR 描述与审查结论 | 日志条目标题 / `decided` / PR `merged_at` |

「载体不设等级」不等于「一切载体都记裁决」：`third-party/` 的建议在无人采纳时不是决策；`registry.yaml` 的 `implementation_status: merged` 只说明 PR 合并，不说明该决策被采纳（`04-decision-register.md` §0.4 的拒收口径）。

### 1.3 五条判定细节

缺任一条，§1.1 就会退化成"挑方便实现的那份"（`AGENTS.md:29`）：

1. **载体不设等级，时间才是等级**（`AGENTS.md:31`）：跨载体冲突按决策日期排序，晚者胜。
2. **沉默不是废止**（`AGENTS.md:32`）：后出的文档没提某主题 ≠ 该主题作废。只有**显式**的「取代 / 否决 / 停用 / supersedes / 不再适用」构成废止，且必须写清替代出处；否则"新文档没提"会被读成"旧规则失效"，这等于把责任推给沉默。
3. **同日或日期不可判定 → 载体兜底**（`AGENTS.md:33`）：(a) owner 当轮直接裁决（含执行日志逐字记录）> (b) 已合并的计划 / ADR / 决策登记 > (c) memo / 设计草案 > (d) 一次性分析、审查意见、第三方建议。仍不能判定 = **OPEN**，升级 owner；**禁止**按方便实现的那份办。兜底只在日期判不出来时启用，不是第二条排序键。
4. **外部约束不被覆盖**（`AGENTS.md:34`）：upstream 公开契约（`package.json#exports`、宿主 release 内的既有行为、DSH 官方 API）是外部事实，内部决策不能"否决"它；冲突本身按 `CORE_SEAM_BLOCKER` 处理，不得改写为"按内部文档办"。
5. **两层互不越权**（`AGENTS.md:35`）：执行协议层（`docs/ROUTER_RULES.md` §0 + 当期计划自带协议 + `docs/TEST_METHODS.md`）与设计裁决层（产品行为 / 架构 / UI / 约束）各自内部按"最晚者胜"，互不覆盖对方的主题（§2.6）。

文内修订优先级是判定细节的第六组：`A5 > A4 > A3 > A2 > A1 > 正文`；早期序言的「supersedes the text above」不因此获得额外权威。
同组另三条：歧义时保留限制的读法胜出；改变语义的条款必须就地应用到实施者当作任务的章节；已核实事实优先于审查者主张。
（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:846-852`）

判定细节要区分 owner 指令与方案作者的意见：对任意 member 的任意工具做 I/O 管制是 owner 直接下达的核查/管制指令，不是方案作者的推荐。
因此它可以约束方案；方案不能以「推荐未采纳」为由绕开。
（`docs/plans/issue-fix/PERMISSION-GRANT-ENFORCEABILITY-PLAN.md:4`）

### 1.4 权威落点：`docs/design/` 与三件套

`docs/design/` 是本仓唯一的权威设计集，后续开发的设计权威在此，不在任何 `docs/plans/**`（`AGENTS.md:37`）。落到每一篇的硬要求是**三件套，缺一不合格**（`AGENTS.md:39-41`）：

- **当前裁决**：唯一一条陈述句，不带"可能 / 建议 / 待定"；
- **出处**：`path:line` 或轮次 / PR 编号；
- **被取代的历史版本**：此前各版本及其当时结论（含被否掉的理由），以及取代它的那条更晚决策。

**规范性词的力度不由本节的条款给出，也不因本节改写而变化**：四档词与它们的汉语形态固定为 MUST→必须、MUST NOT→禁止（同义写法"不得"）、SHOULD→应当、MAY→可以，力度逐字取自 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:24-27`——MUST 是「违反即属于架构错误；实现不得自行降级」、MUST NOT 是「任何实现均不得采用」、SHOULD 是「默认要求；只有出现经验证的宿主限制时才可调整接线，但不能改变用户可观察语义」、MAY 是「允许的实现或产品扩展，不构成必备语义」（`:20`、`:22`）；2026-12-09 的单一时间规则只回答"同一主题哪一条更晚"，不改写任何一条决策被读出时的力度，"冻结 / final / 语义唯一权威"既不构成排序例外（`:16-18`），也不构成力度例外；被取代的读法是把这四档词当成四份 20260829 文档的专属效力（§1.5 已把它们的定位降为历史基线与证据），四档词自此属于全卷写法，任何一篇使用这四个词时按上表读。

由此产生本集的两层分工：`20`–`30` 按对象与机制讲清"是什么、为什么"；`04-decision-register.md` 按**可判定问题**逐行登记"当前是哪一条"，每行携带决策日期。两者冲突时以 `04` 为准——因为只有它携带日期（`04-decision-register.md` §0.1）。各篇因此必须在篇首标明自己承载哪些登记行（同卷 §7）。

**机器只查得动一半**：`scripts/doc-checks.mjs` 的 claim-evidence 检查判"引用的路径与提交是否存在"（`:333`），不判"这条引用是否最晚"。谁更晚由人判，由 §2.4 的记录义务承担。

### 1.5 历史基线：四份 20260829 文档

`docs/plans/finished/` 的四份 20260829 文档（Architecture / UI / Development Plan / Task Decomposition）是**历史基线 + 证据**：价值在于记录当时的完整方案与被排除的选项（`AGENTS.md:43`）。在它们各自被覆盖的论题上，已由更晚的决策取代；引用时必须标 superseded 并指向 `docs/design/` 里的当前裁决，**不得再被引用为"语义唯一权威"**。

同类定位：`docs/plans/finished/`、`paused/`、`memo/`、`third-party/` = 决策输入与历史证据，不是当期需求来源；`docs/plans/active/` = **受本集约束的执行计划**（怎么落地），不是设计裁决的出处（做什么、为什么）。

四份文件各自覆盖哪些论题、各被谁取代，逐份登记在 `02-design-inventory.md`；它们当年否决掉的设计在 `03-rejected-designs.md`。

### 1.6 已废止的旧序（历史记录）

2026-12-09 之前，本集按**载体等级**排序：一张八级序（`upstream 契约 → 四份冻结文档 → active → ROUTER_RULES → TEST_METHODS → migration → legacy → 实现便利`）回答"哪份文档内容更高"，一张七级序（执行协议内部）回答引用取信顺序，两张表并列于本文旧 §1、§2。该排序连同「`docs/design/` 不是权威层」的定位一并被废止。

废止的依据不是"新文档说不算"，而是旧序的三处机械后果各自在实测中出错：

| 旧序级位 | 旧序认为它决定 | 实际出错的方式 |
| --- | --- | --- |
| 第 2 级：四份冻结文档 | 产品可观察语义的最高位 | 「自称冻结」压住 20260829 之后的每一项裁决，包括显式推翻它的那些；而冻结文档自身的取代只能经它内部的旧/新对照表完成 |
| 第 3–4 级：计划与协议 | 只在冻结未覆盖处生效 | 冻结文档不覆盖的论题（交付发布、宿主 seam 落地、工具 IO 治理）在旧序里没有级位，裁决只能落在计划里，而旧序又说计划不是权威 → 那批裁决事实上无家可归 |
| 第 8 级：实现便利 | 七级都没有规定时的兜底 | 一旦"没规定"被读成"没有裁决"，兜底就成了绕过 §1.3 第 2 条（沉默不是废止）的通道 |

旧序原文不再保留在本文正文（`git log` 可取，`01-design-history.md` 记这次转折的叙事，`03-rejected-designs.md` 记被否决的推理）；此处只留"错在哪"的表，避免下一位读者按旧序办事。

---

## 2. 冲突处理程序

### 2.1 五步

程序写在 `AGENTS.md:45`，本节把它展开成可执行步骤：

1. **取日期**（怎么取见 §2.2）。两侧各写出"这条结论是哪一天、由谁定的"；写不出日期就跳到第 5 步。
2. **判晚者**。日期不同 → 晚者胜，进入第 3 步。
3. **登记**。把结论连同**两处出处**写进 `04-decision-register.md` 对应主题的「当前裁决」列，把较早结论连同它的日期写进同一行的「被取代的历史版本」列。
4. **标注旧处**。在较早那处加 superseded 标注并指向新裁决。**只加标注、不改写正文**：`docs/plans/finished/**` 与 `docs/plans/memo/**` 一律只追加（`AGENTS.md:45`）。
5. **判不了 → OPEN**。日期缺失、同日且载体兜底也判不出、或两侧都自称最后 → 写进 `04-decision-register.md` §3，升级 owner；**不得**自行选边。

### 2.2 日期怎么取

优先级：文首 dated banner → `Status:` / `decided` 行 → 该决策段落的引入 commit → 合并 PR 的 `merged_at`。四种都**不**给出"文档最后编辑日期"——编辑日期不是决策日期，把两者混同会让一次排版修正压过一条裁决。

日期还必须落在**决策本身**上，而不是载体上：一份 20261102 的计划若引用了 20260909 的 ADR，被引那条裁决的日期仍是 20260909。`docs/plans/paused/` 的四份 alpha.1 文件正是这种情况——`ADR-001` 的 `Status` 日期是 2026-09-09，之后没有任何显式废止，因此它们不能被断言为已被取代；且 20260829 四份的日期早于 2026-09-09，**不可能**取代它们，所以这四份保持 `historical-evidence`，各自结论分别指向 `docs/design/` 的对应当前裁决（结案见 `04-decision-register.md:451`）。

### 2.3 同日与不可判定

同日冲突是唯一启用载体兜底的场合（`AGENTS.md:33`）：owner 当轮裁决 > 已合并的计划 / ADR / 决策登记 > memo / 设计草案 > 一次性分析。兜底之后再判不出就是 OPEN，不是"取措辞更强的那份"。

同日冲突在实测里往往不是措辞问题而是**范围问题**——两条同日裁决可能各管一半；此时正确处理是拆成两行分别登记，而不是让其中一条压另一条。

### 2.4 记录义务的落点

- **台账**：`04-decision-register.md` §2 的逐主题表；判不了的进 §3。
- **旧处的标注**：只加 superseded 标记与指针，不改写历史正文；冻结与只追加边界见 §5。
- **冲突理由**：写进台账同行的「被取代的历史版本」列；执行侧的冲突仍按协议记入执行日志（`docs/ROUTER_RULES.md:29`）。
- **两条禁令**（`AGENTS.md:45`）：不得按实现便利选一份；不得两处都留着当"两种口径"。

### 2.5 没有执行器

语义先后没有机器判据。`scripts/doc-checks.mjs` 的检查清单按函数定义行逐条列为：链接 `checkLinks`（`:111`）、被引路径 `checkCitedPaths`（`:189`）、废弃词 `checkDeprecatedTerms`（`:252`）、契约形状 `contractShapeFindings`（`:302`）、claim-evidence `checkClaimsHaveEvidence`（`:335`）、id 唯一性 `checkIdUniqueness`（`:365`）、契约锚点 `checkContractAnchors`（`:392`）、`eb-plan` 引用块 `checkPlanCitationBlocks`（`:431`）与 ratification `checkRatification`（`:471`）；`allDocsForFullCheck`（`:409`）只决定全量检查的文档集合，`selectOwningDocs`（`:674`）只按源路径选归属文档。没有一项判"谁更晚"；`checkPlanCitationBlocks` 只判 `eb-plan` 块引用的路径存在性、baseline commit 是否为仓库对象、`phase_id` 是否与镜像冲突（`:431-467`）。

因此裁决的可靠性来自评审与台账，不来自门禁。台账能查的是"每行有没有出处"，查不了"这行是不是最晚"——后者只能靠人把日期写进行里。

### 2.6 与执行协议层的关系

执行协议层（谁执行、允许几次、门禁怎么验收、状态怎么流转）与设计裁决层是两个主题面，各自内部按"最晚者胜"，互不覆盖（`AGENTS.md:35`）：

- **协议侧**：`docs/ROUTER_RULES.md` 只规定四件事（`docs/ROUTER_RULES.md:7-8`）；其 §0 是**范围受限**的取代——当期已验收计划自带的执行协议优先于协议默认条款（`docs/ROUTER_RULES.md:37`、`:41`），未被计划覆盖处继续适用（`:49`），红线与 R1–R3 不被取代（`:47`）。
- **测试侧**：`docs/TEST_METHODS.md` 约束测试用哪棵树、DSH_HOME 放哪里、端口族、测试后必须复核什么；它不放宽上层约束，也不生产产品语义。
- **legacy 侧**：legacy 代码与 `docs/migration/` 是证据与参考，不是需求来源；legacy Team SessionEvent 词汇不得成为 Team mode 的对象模型权威（`AGENTS.md:80` 红线）。

---

执行协议文档的边界要说全：TaskDoc 只细化谁做、何时做、如何隔离、如何审查、何时可合并，不重新定义产品语义。
其冻结执行纪律（9 包边界、shadow 审查独立性、一轮 WIP、`LOCKED_SURFACE`、一任务一分支一 worktree 一写者、Gate 后禁 rewrite history）属协议层内容。
（`04` §2 `T12 #10` 行出处：冻结任务分包 `:14`、`:335-361`）

TaskDoc 里有一批内容本设计集**有意不接管**，理由是它们规定"一次任务怎么走"而不是"产品是什么"，写进设计集会随执行协议变动而变成产品语义：`TaskPacket` 标准与 `TaskResult` / `ReviewResult` 形状（冻结任务分包 §4，`:362-449`）、R0–R5 审查层级（§7，`:539-600`）、「Reviewer 不修代码」（§14.1，`:2223-2232`）、主 Agent 的 merge policy（§20，`:2425-2468`）、测试证据规范（§21，`:2469-2497`）。本集只保留它们**约束产物**的那一面并已落成裁决：reviewer 与被审对象必须是不同实例（`26-lifecycle-and-control.md` §6.6），合并纪律里的「Gate 后禁 rewrite history」归协议层（`AGENTS.md` git 纪律）。要执行一次任务时，机械规程按 `docs/ROUTER_RULES.md` §0 的「当期计划优先」取用，不回来这里找。

## 3. 代际三层

`CANON.md:91-105` 把设计文档分成三层。三层是**描述性分组**，不是权威等级：它们只回答「这份文件回答哪一类问题」（历史基线层记 20260829 的原方案，阶段设计层记每一代新增的裁决，形状层记今天什么能通过解析），不产生优先级——优先级只有 §1.1 那一条。

### 3.1 历史基线层（20260829）

**属于这一层的文件：**

- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`
- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md`
- `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md`
- `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`

四份各自覆盖论题的自述见 §1.5。同目录还有 G8 审计报告与 P8-S 收束计划，它们是归档的审计/收束输入，与四份一样属历史证据。

**这一层当年的覆盖面：** 对象模型与身份、所有权与持久化边界、运行时语义、权限模型的类别划分、生命周期的状态语义、恢复与 fork 语义（`Architecture:13-14`）；UI 可观察行为的当时正本是 UI Design 文档本身（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:3-8`）。这一层内部唯一被制度化的取代形式是显式的旧/新对照表（`Architecture:52-70`）——今天同一批论题谁最新，看 `04-decision-register.md` 的对应行。

**这一层从不决定：** 具体文件路径、package 拆分、类名与函数签名、Phase 与提交顺序（`Architecture:14`）；今天合法的字段键名与闭合表（`packages/domain/blueprint/src/blueprint-v4.ts:87-97`、`docs/BLUEPRINT-VERSIONS.md:37-39`）；某项实现是否已经落地（40/41）；执行协议细节（`docs/ROUTER_RULES.md:7-8`）。它也**不因自称冻结而获得否决权**：20260829 之后显式覆盖它的决策优先（§1.1）。

### 3.2 阶段设计层

**属于这一层的文件（按代累积）：**

- **pre-alpha3**：`docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md:1-3`（把 governance / policy / compatibility / MCP / Control / Recovery 收敛为单一 authority graph）、同目录 `dsh-agent-team-pre-alpha3-refactor-plan.md`、`dsh-agent-team-pre-alpha3-grilling-ADR.md`。
- **alpha2 能力补完**：`docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:1-8`（Capability Completion / Static Authorization Closure），以及同目录的 hardening 与 permission-boundary 两份补充计划。
- **alpha4 硬治理**：`docs/plans/active/alpha4-permission-governance/` 三份——`ADR-alpha4-hard-governance.md:3-5`（Status: Accepted，2026-10-07，三轮 review）、`alpha4-permission-governance-spec.md`、`alpha4-implementation-plan.md:5-12`（目标、架构、spec/ADR 指针）。
- **alpha5 沙箱优先**：`docs/plans/memo/alpha5-sandbox-first-20261101/` 的五份设计正本（ADR / ARCHITECTURE / IMPLEMENTATION-PLAN / TOOL-ADOPTION-MATRIX / TRANSITION-PLAN），加 `docs/plans/active/alpha5-sandbox-first/` 的 18 份执行文件（`CANON.md:99-101`；目录实测同数）。
- **alpha6 评审分离**：`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:3-6`（ACCEPTED，2026-11-03，只定契约与数据流）。

**它能决定：** 每一代**新增**的语义裁决。v3 把两份权威上界变成必填并给出统一 `{rules}` 文法（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:71-118`）；v4 引入 per-tool 执行面 `toolBindings` 族，并确立「新族只 parse/hash、I/O 执行另轮」的分层（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50-52`、`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:21`），per-Member ceiling 载体在同轮计划里另按「最少新增字段」裁决（同计划 `:69`）；v5 引入唯一静态评审策略源 `reviewRouting`（`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:61`）。计划层还决定该代的阶段约束、验收门与执行顺序（`docs/ROUTER_RULES.md:41`）。

**它不能决定：** 已被更晚决策覆盖的主题（那些行登记在 `04-decision-register.md`，本层只是它们的历史出处）；字段的精确键名与闭合表（`docs/BLUEPRINT-VERSIONS.md:37-39`、`.agents/skills/team-blueprint-authoring/SKILL.md:80-91`、`packages/domain/blueprint/src/blueprint-v4.ts:87-97`）；它也不能自行宣布成为运行时权威。alpha5 的 ADR 在 `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:3-5` 自述「在 PR #531 中仍为 DRAFT DESIGN，未成为运行时权威」，`:18` 明确「不是当前机器 Authority 或 `registry.yaml` 的替代品」。运行时权威只由 §4 的指针与快照承担。

**后一代不自动推翻前一代的未涉及条款。** 这是层内累积语义，不是版本覆盖：`CANON.md:99` 的表述是「按代累积，后一代不自动推翻前一代的未涉及条款」。因此引用时必须带代际，不能把 v5 的字段面当成对 v3 语义的重新裁决。

### 3.3 形状层

**属于这一层的文件：**

- `docs/BLUEPRINT-VERSIONS.md:3-6`：自述 living reference、单源回答「一份蓝图文档用哪个 `schemaVersion`」；`:10-11` 给推荐 5、接受 legacy 3/4、1/2 退役；`:28-31` 给版本法：一份文档只声明一个版本，语法是嵌套超集 v5 ⊃ v4 ⊃ v3，不能并存、不能原地升级。
- `docs/blueprint-authoring.md:3-6`：本地作者循环，明确本轮不交付完整 Web 编辑器与 Blueprint CRUD Remote。
- `.agents/skills/team-blueprint-authoring/SKILL.md:8-12`：作者面的对象定义与校验的 all-or-nothing 语义（任一违规整份拒绝）。
- `docs/trial/trial-team.v5.yaml:5-13`：随仓库发布的 v5 实例，注明 v5 文档就是 v4 面加上可选 `reviewRouting` 族。

**它能决定：** 今天合法的形状与版本选择；作者流程（stage / validate-save / refresh）；闭合字段集与示例；哪一代是推荐版本。它能决定「什么能通过解析」，这是作者与工具的直接依据。

**它不能决定：** 为什么某项语义如此。形状层没有 ADR 权威：`memberIoCeilings` 的权威链是计划层一句「最少作者字段和映射」（`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:69`，该计划全文不出现 `memberIoCeilings`）→ 代码定义键名与形状（`packages/domain/blueprint/src/blueprint-v4.ts:87-97`）→ 作者文档追认（`docs/BLUEPRINT-VERSIONS.md:38`、`.agents/skills/team-blueprint-authoring/SKILL.md:90`）；把 `VERSIONS`/`SKILL` 当作「设计已裁决」的引用会把事后追认误当事前授权。形状层也不能改写任何裁决；它与代码同为**现行形状的证据**，而代码不是设计（`CANON.md:93`）。

### 3.4 关键事实：不存在一份文档同时覆盖字段与语义

Alpha.4 spec 写于只支持 v3 的时点：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:55-59` 的原文是「Alpha.4 supports Blueprint schema v3 only」，代码块为 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3]`。今天代码是 `[3, 4, 5]`：`packages/domain/blueprint/src/schema.ts:95`；退役集由支持集反算，`schema.ts:148-151`。

这个时间差不是矛盾，而是政策快照：运行集 `[3, 4, 5]`（`packages/domain/blueprint/src/schema.ts:95`）、推荐版本 5（`docs/BLUEPRINT-VERSIONS.md:10`）与 Alpha.4 当时的运行集 `[3]`（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:58`）分属三个时点，同一份文件里不会同时成立，引用时必须带时间点。它也解释了为什么任何一句「蓝图支持 X」都必须补上「哪一代、哪一天的运行集」。

由此得到本文要立的关键事实：**不存在任何一份文档同时覆盖「字段」与「语义」。**

- 历史基线层只有**类别**：`Architecture:13-14` 规定语义范围，但不给键名；`Architecture:350-360` 的蓝图层清单逐行是类别（`PolicyState definitions (optional)`、`Team-owned ordinary capability policy`），不是键名表。
- 阶段设计层只有**增量裁决**：alpha4 spec/ADR 覆盖两份权威文档（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:71-118`、`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:12-30`），v4 与 v5 的 ADR 只覆盖新增族（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50-52`、`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:61`）。
- 形状层只有**现行合法形状**：`BLUEPRINT-VERSIONS.md` 给版本选择，`SKILL.md` 给闭合字段与示例，二者都不回答语义「为什么」。

完整描述设计中的产品行为，最小引用集是「三层五份」：历史基线层（`Architecture:350-360`）、阶段设计层按族分工（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:71-118`、`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50-52`、`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:61`）、形状层（`docs/BLUEPRINT-VERSIONS.md:37-39`、`.agents/skills/team-blueprint-authoring/SKILL.md:80-91`）；且 `memberIoCeilings`、`teamRequirements`、`policyStates`、`capabilityPolicy`、`assurance` 这五项的三条腿分散在不同文件——`memberIoCeilings` 的设计句在 `docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:69`、键名与闭合表在 `packages/domain/blueprint/src/blueprint-v4.ts:87-97`；`assurance` 的设计要求在 `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:52-54`、代码只收两键（`packages/domain/blueprint/src/blueprint-v4.ts:123`）；`teamRequirements` 的语义在 `docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md:725-757`、键名在 `packages/domain/blueprint/src/schema.ts:394-397`；`policyStates` 与 `capabilityPolicy` 在冻结架构里只有类别（`Architecture:350-360`），条目形状分别在 `packages/domain/blueprint/src/schema.ts:431` 与 `packages/domain/blueprint/src/validate.ts:1671-1696`（决策值闭合于 `schema.ts:460`）。没有一份文档能一次给出「设计裁决 + 精确形状 + 示例」三件套。`memberIoCeilings` 就是其中一例：族名与条目闭合表只定义在 `packages/domain/blueprint/src/blueprint-v4.ts:87-97`，正式 v4 Schema ADR 只承认 `toolBindings` 一族（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:50-52`，全文不出现 `memberIoCeilings`）。

形状嵌套成立，闭合表不嵌套：v5 ⊃ v4 ⊃ v3 是形状超集（`docs/BLUEPRINT-VERSIONS.md:28-31`），但每一代有自己的闭合表与 parser：v4/v5 先剥掉新族、把版本号盖回前一代、再委托旧的冻结 parser（`packages/domain/blueprint/src/blueprint-v4.ts:586-590`、`packages/domain/blueprint/src/blueprint-v5.ts:288-291`）。因此「v5 的字段集不等于 v4 的超集语义」——一个键在上一代合法，不代表它在下一代按同一语义生效。

---

## 4. 六字段当前权威机制

当前合同的六个字段是 `phase_id`、`active_plan`、`backlog`、`matrix`、`baseline`、`baseline_collected`（`AGENTS.md:47`；镜像清单见 `dev/engineering/README.md:46-48`）。这六个字段的**唯一可编辑当前权威**是一条指针，不是一个文件树里的某份文档。

### 4.1 两键指针

指针文件是 `dev/engineering/current-authority.json`。全文一行：

`{"content_digest":"sha256:d85fdc1a78f055dc460799a6ff560daab541d0d7f96bb48294ff3dee76a398b3","snapshot_version":"as20261109r1"}`（`dev/engineering/current-authority.json:1`）

载体约束是机器强制的，不只是约定：

- 恰好两个键 `content_digest`、`snapshot_version`，按字典序比较；第三个键被拒绝，拒绝文本的理由是「a third key is a second authority smuggled into the pointer」（`scripts/current-authority.mjs:33`、`:87-88`）。
- `snapshot_version` 必须匹配 `asYYYYMMDDrN`（`scripts/current-authority.mjs:38`、`:90`），`content_digest` 必须匹配 `sha256:<64 hex>`（`:39`、`:91`）。
- 指针必须是普通文件；symlink 直接拒绝（`scripts/current-authority.mjs:82`），不得跟随。

### 4.2 不可变快照

`snapshot_version` 是唯一变成路径组件的指针值，拼接为 `dev/engineering/authority-snapshots/<version>.json`（`scripts/current-authority.mjs:93-96`）。当前目录有六份快照：`as20261025r1`、`as20261026r1`、`as20261102r1`、`as20261105r1`、`as20261105r2`、`as20261109r1`（目录实测；`CANON.md:67` 记录同一事实：6 份，当前指针 `as20261109r1`）。

一份快照的字段形状可以直接从当前快照读出（`dev/engineering/authority-snapshots/as20261109r1.json:1`）：`schema_version`、`snapshot_version`、`supersedes`、`authored_from`、`published_by`、`published_utc`、`content_digest`、`current_phase_statement`，以及 `current_contract` 下的六字段。当前快照自述 `supersedes: as20261105r2`，`authored_from: previous-snapshot:as20261105r2@e78bfd8af...`，`published_by: main agent: owner ruling D7 (2026-11-09)`，`published_utc: 2026-11-10T14:00:12Z`；六字段的 `baseline` 是 `cb2e41483af8447700fb3c2a25c2686705320692`，`active_plan` 指向 `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`。

首份快照 `as20261025r1` 的 `authored_from` 指向已退役的 `dev/agent-workflow/graph.yaml#current_contract@56b62dfbe...`，`supersedes` 为 `null`（`dev/engineering/authority-snapshots/as20261025r1.json:1`）。这条链本身记录了权威从 graph 块迁移到快照的历史。

不可变性的两个来源：

- **写入面唯一。** 快照只由 `scripts/publish-authority.mjs` 发布；该脚本的可写面被限定为 `dev/engineering/authority-snapshots` 一个相对路径模式，且明确「从未实现指针」「publish does not switch, switching does not publish」（`scripts/publish-authority.mjs:4-13`、`:26-28`）。
- **读取时校验。** 加载器把「指针声明的 digest」与「快照重算的 F0 digest」比对，并把快照自带 digest 也纳入校验；三层不一致即拒绝（`scripts/current-authority.mjs:66-72`、`:96-98`）。

### 4.3 唯一读入口

所有消费方只经 `scripts/current-authority.mjs` 读取六字段（`AGENTS.md:47`；`dev/engineering/README.md:38-41`）。读取律有四条硬边：

1. **失败即关闭。** 指针存在但无效（digest 不匹配、版本非法、多键、schema 违规、symlink）一律结构化拒绝，绝不回退到 `graph.yaml` 或 `dev/engineering/current-state.json`（`scripts/current-authority.mjs:11-23`、`:73-97`）。指针缺失是 `ABSENT`，只在切换前是合法状态；切换后按调用方语境判红（`:14-19`）。
2. **不读派生视图。** 加载器从头到尾不引用 `current-state.json`；拒绝文本明写「the derived mirror is not a source and was not consulted」（`scripts/current-authority.mjs:77`）。
3. **绝对路径拼接安全。** 版本语法是路径拼接前的唯一闸门（`scripts/current-authority.mjs:93-94`）。
4. **CLI 退出码自述语义。** `status` 模式 exit 0 表示指针可解析，3 表示 `ABSENT`（合法 pre-switch），2 表示 invalid 或 two-current（`scripts/current-authority.mjs:137`、`:160`）。`--print-baseline` 只从已验证的指针加快照取一行 baseline，失败 exit 2，不读 graph、不读镜像、不给默认值（`:145-151`）。

### 4.4 唯一写入口

移动指针只经 `scripts/switch-authority.mjs`（`AGENTS.md:47`）。这个脚本执行一个五步事务，步骤写在文件头（`scripts/switch-authority.mjs:10-24`），实现对应 `:139-229`：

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

回滚不是编辑指针、不是重新加回 graph 块，而是 `git revert` 切换 submit set（`AGENTS.md:47`；`dev/engineering/README.md:43-44`）。`graph.yaml:99-100` 的退役注记给出同一句话：回滚是 `git revert` switch commit set，「never re-adding the block beside the pointer」。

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

性质：已完成/已关闭计划与指南归档，只追加历史，不再作为当期需求来源；20260829 四份、G8 审计报告、P8-S 收束计划现居此目录，四份自 2026-12-09 起是**历史基线 + 证据**（`AGENTS.md:43`），不再是语义权威。它们的正文只追加、不改写（`AGENTS.md:45`）。

理由：历史证据必须稳定，否则任何后续计划都能通过「归档时顺手改写」改写历史。`docs/ROUTER_RULES.md:27` 记录四份文档三次搬迁并保留当时的路径留痕，即**目录位置可变、字节不可变**（该行原句「语义、冻结地位与冲突裁决顺序均不变」中的「冻结地位 / 裁决顺序」已按 2026-12-09 裁决失效）。`dev/engineering/README.md:65-76` 还记录了一次冷读缺陷：早前一条「四份文档不在提交历史里」的断言是错的，错因是搜索了搬移前的 `paused/` 路径；该段同时给出纠错原则「a claim of absence must name the paths actually searched」。这说明 finished 的边界同时承担「路径解析正确性」的证据责任。

### 5.2 `docs/plans/memo/**`

性质：阶段设计/选型 memo 集（tracked）；现期是 `alpha5-sandbox-first-20261101/` 的五份设计正本，`AGENTS.md:60` 要求各文件顶部带 dated banner；当前五份正本中三份带日期（ARCHITECTURE 在标题写 `2026-11-03`，ADR 与 IMPLEMENTATION-PLAN 各在 banner 写同日 `2026-11-03`），TOOL-ADOPTION-MATRIX 与 TRANSITION-PLAN 没有 dated banner——它们的决策日期只能取合并轮次（PR #531）与正文自述的裁决日（`TRANSITION-PLAN.md:7` 记 2026-11-02 用户产品裁决），不能按 banner 排序。目录里实有 8 份 `.md`：五份正本加三份历史件（`docs/plans/memo/alpha5-sandbox-first-20261101/DELTA-POC-AFTER-B2R.md:40`、`docs/plans/memo/alpha5-sandbox-first-20261101/FORK-POC-RESOLUTION-PROPOSAL.md:1`、`docs/plans/memo/alpha5-sandbox-first-20261101/POC-PLAN.md:24` 均自述归档/历史地位）。

理由：memo 是**设计需求正本**，但不是运行时权威。alpha5 的 ADR 自述 DRAFT DESIGN、未成为运行时权威，且「不是当前机器 Authority 或 `registry.yaml` 的替代品」（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:3-5`、`:18`）。dated banner 的作用是把「哪一版设计、哪一天」固定在文件顶部，避免 memo 被当成持续更新的权威。

memo 在旧序里没有级位，这也是 2026-12-09 改写要解决的问题之一：现行规则下它只是七类合法载体之一，位次由**决策日期**决定，不由目录决定（`AGENTS.md:31`）。它与 `active/` 的分工是主题分工——memo 出设计裁决，active 出执行计划（`current-implementation-plan.md:8-9`）——不是等级分工。

### 5.3 `docs/plans/active/**`

性质：当期执行计划；用户/主 Agent 产物，禁 worker 改动；阶段完成即移入 finished（`AGENTS.md:59`）。当前 `alpha5-sandbox-first/` 的三份当前态文件是 `current-implementation-plan.md`、`ALPHA5-SANDBOX-BACKLOG.md`、`TOOL-ACCEPTANCE-MATRIX.md`（`AGENTS.md:59`、`current-implementation-plan.md:10-11`）。

理由：一个阶段只能有一个可编辑的「当前」，否则执行者会读到两份互相竞争的待办。与六字段机制同构：六字段的唯一可编辑权威是指针（`AGENTS.md:47`），计划层的唯一可编辑当前是 active 入口。禁 worker 改动把写入权收敛到用户/主 Agent，避免 lane 执行者在自己的任务里顺手改写计划；计划缺项的处理是「先补计划文档再执行，不得用口头约定替代」（`docs/ROUTER_RULES.md:49`），这条只有在写入权集中时才可执行。

### 5.4 `dev/agent-workflow/SESSION_ROUTER_LOG.md`

性质：只追加执行日志（`AGENTS.md:49`、`AGENTS.md:70`、`AGENTS.md:93`）。协议侧规定主代理维护该日志，至少记录八类事实，且「日志随每轮工作落盘提交，不得只保存在会话记忆中」（`docs/ROUTER_RULES.md:232-243`）；§7 属于 §0 声明「不被取代、全局有效」的条款（`docs/ROUTER_RULES.md:47`）。

理由：它是逐轮事实的唯一来源之一（`AGENTS.md:49`），也是冲突理由的实际记录载体（`docs/ROUTER_RULES.md:29`）。只追加由前缀法机械执行：base 版本的字节必须是 head 版本的精确前缀；缩小、改写、重排三种都失败（`scripts/check-append-only-log.mjs:14-17`）。失败不是 warn：`missing > 0` 报 `LOG_TRUNCATED_OR_REWRITTEN`，只在最后一行分歧报 `LOG_REORDERED_OR_REWRITTEN`（`:48-58`）；读不到 base/head 是 `refused` 而不是 pass（`:69-88`）。

该检查存在的原因是实测事故：两次 squash merge 各自用自身条目替换日志，#800 把 9276 行变成 26 行，#801 把它变成 48 行，且 `state-freshness` 只判最新 heading 与指针一致，因此「保留最新 heading、丢掉旧行」仍能通过（`scripts/check-append-only-log.mjs:3-21`）。自述边界也写在同处：前缀检查只保证保留，不保证新条目为真（`:19-21`）。

### 5.5 `dev/agent-workflow/evidence/**`

性质：证据目录 `evidence/<task>/`（`AGENTS.md:70`）；测试日志/产物写入这里（`docs/TEST_METHODS.md:57`）。可复用 kit 进 `tests/kits/`，任务专属 kit 留在 `evidence/<task>/` 作为自包含证据（`docs/TEST_METHODS.md:65`）。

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

### 5.6 contracts v1 冻结与 v2 变更程序

`contracts` 与 §5.1–§5.5 的五个受限载体同属冻结面：contracts v1 语义已冻结，`packages/contracts` 的既有词汇不得就地改写。
语义变更只有一条路：新版本 v2 + 新 `schemaVersion` + 显式授权 + 主代理消费前批准，三步缺一不可。
「显式授权」的授权来源已被更晚决策改写，v2-only 与主代理消费前批准两条不变。
（`docs/contracts/freeze-confirmation.md:12-20`、`packages/contracts/CHANGELOG.md:94-106`）

## 6. `docs/design` 各篇接管的职责

这一节只写职责划分，不写排期或写法。划分依据是 `CANON.md:141-166` 的文档边界矩阵；每篇的「不写什么」与「写什么」同等重要。职责按契约陈述，不按各篇正文的自述反推——判断一篇是否越界，用它自己的标题与锚点去对矩阵，而不是用它承诺自己写了什么。

### 6.1 卷 0：权威、历史与产品定义（00–05）

- `README.md`：读法、目录、权威序指针、每篇一句话。它不写任何设计内容；权威序只指向 `AGENTS.md:25-47` 与 `docs/ROUTER_RULES.md:9-18`，不复制条文。
- `00-authority-and-generations.md`（本文）：单一时间规则与五条判定细节、冲突处理程序、代际三层、六字段指针机制、只追加边界、各篇职责。它不写逐主题裁决（那是 04），不写逐篇摘要（02），不写设计史（01），不写否决理由（03）。
- `04-decision-register.md`：逐主题（T1–T15）台账——当前裁决 + 出处 + 被取代历史版本；OPEN 清单与覆盖缺口。先按[适用线](../plans/active/v0.4.0-health/scope.json)过滤，再比较同题决策。T15 与 31、32 只约束获批的重构线。它是本集里**唯一携带决策日期**的一卷，与 20–30 冲突时以它为准。它不写机制（那是 00），不写实现状态（40/41）。
- `01-design-history.md`：设计主线四阶段与每次转折的原因。它接管「为什么变成今天这样」的叙事，但不接管「今天代码是什么状态」——后者是 40/41。
- `02-design-inventory.md`：现存设计文档总目录，逐文件登记职责、状态、被谁取代。它接管「有哪些文档、各是什么性质」的登记，不重述历史叙述。
- `03-rejected-designs.md`：否决/撤回/取代清单及否决理由。它接管「不再成立的设计」的档案，不写现行设计。
- `05-product-definition.md`：产品定义——定位、十六项否定清单、所有权边界、三类角色、入口与 Team Tab 五区、一次完整旅程、四承诺、能力面与刷新模型、代际，以及 §10 的 28 条产品面逐项承诺（团队形态、模板与实例、运行时身份、`groupId`、隔离、持久实例、创建、消息、自治、控制、进度、故障分级、准入、归档、恢复、residency、模型切换、交接、根 fork、恢复边界、投影、代际、协调事实与第一人称事实、preset/persona、扩展缝、确认指纹、预设切换窗口、`complete` 的所有权等）。它接管「产品是什么」，不写机制细节（那是 20–30），也不写实现状态（40/41）。

`00`–`03` 这四篇描述权威结构，不生产产品语义：`00` 能被引用为「权威序怎么读」，但不能被引用为「权限模型是什么」。生产产品语义的是 `04`（按主题登记裁决）与 `05`（给产品定义）。

### 6.2 卷 1：约束、门禁与交付（10–12）

- `10-constraints.md`：104 条开发约束全量，按 A–I 分类，逐条给自动判定状态；单列 48 条无自动判定约束；完整表达 R1–R3、退役口号的两处证伪与 `CORE_SEAM_BLOCKER` 判据。
- `11-gate-and-verdict-law.md`：12 腿逐腿、verdict 语言、waiver、证据界、验收等级。
- `12-delivery-and-release.md`：交付与发布——分支与 tag 纪律、候选冻结、trial / release 两线、支持宿主声明面、提升环；承载 `04-decision-register.md` 的 T10 全部 22 行。

这两篇接管**执行法**，其上位来源是 `docs/ROUTER_RULES.md`、`docs/TEST_METHODS.md`、`docs/CONVENTIONS.md` 与 CI 脚本，不是冻结语义。它们不生产产品行为；`10` 的单条约束正文与 `11` 的门禁机制细节互为禁越界项。

### 6.3 卷 2 的对象与语言（20–22）

- `20-object-model.md`：`TeamBlueprint`、`TeamSession`、`TeamDomain`、`MemberInstance` 的定义、身份与不变量；不写蓝图字段表。它的语义来源是冻结 Architecture（`Architecture:13-14`、`:52-70`），对象名与字段名以仓库真实名字为准：`MemberInstance.id`。
- `21-blueprint-language.md`：v3/v4/v5 全部字段、闭合表、解析分派、禁则；单列「形状嵌套但每代闭合表各自成立」。它接管形状层的**字段面**，因此必须显式引用 23–25 处理权限语义，不能把权限语义塞进字段表。
- `22-capabilities-and-tool-io.md`：`capabilities`、15 个团队工具、工具 IO 上界与 spill；不写单次调用判定。它接管工具面的形状与 IO 上界，判定式归 25。

20–22 合起来补的是「字段 + 对象 + 工具面」：它们让读者能回答「这个字段是什么、属于哪个对象、对应哪个工具」，但语义裁决仍要回 01/02 登记的阶段文档与 23–25。

### 6.4 卷 2 的权限三篇（23–25）

- `23-permission-layers.md`：L0–L4 层级模型本身——每层的承载者、能表达什么、谁写、谁读、层的边界。层名固定为 L0 租户硬界 / L1 蓝图声明权限 / L2 运行时耐久变更 / L3 单次调用判定 / L4 执行面（`CANON.md:123-134`）。
- `24-blueprint-permission-computation.md`：加载期从 L0/L1 到有效天花板的完整算式，含 preset 叠加与硬界裁剪；不写单次调用。
- `25-single-call-permission.md`：单次工具调用的权限计算——L3 判定加 L2 覆写加效果合法性，逐分支给判定式；不写加载期。

三篇共用同一套层名，不得自创（`CANON.md:121`）。它们接管的是**语义**里最容易被字段表吞掉的部分：`21` 给字段，`23–25` 给「字段如何变成一次判定的结果」。这也是「字段与语义分离」在本套文档内部的具体落法。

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

1. **逐行读过的条文与代码**：`AGENTS.md`、`docs/ROUTER_RULES.md`（文首、§0、§7）、`docs/CONVENTIONS.md`、`docs/TEST_METHODS.md:57/97/100`、`docs/BLUEPRINT-VERSIONS.md`、`docs/blueprint-authoring.md`、`.agents/skills/team-blueprint-authoring/SKILL.md`、`docs/trial/trial-team.v5.yaml`、`dev/engineering/README.md`、六份快照中的两份、`scripts/current-authority.mjs`、`scripts/switch-authority.mjs`、`scripts/publish-authority.mjs` 头部、`scripts/ci-pr-gate.mjs:495-525/2439-2455`、`scripts/check-append-only-log.mjs:5-22`、`dev/agent-workflow/graph.yaml:82-105`、`packages/domain/blueprint/src/schema.ts:90-151`、alpha4 spec 的 `:55-59`、四份冻结文档的头部与 Architecture 的 `:13-18`/`:52-70`、alpha5 memo ADR 的 `:1-18` 与当前计划 `:1-22`、pre-alpha3/alpha2/alpha4 ADR/alpha4 实施计划/alpha6 ADR 的头部。行号在 HEAD `d3f5e9a47` 上成立。

2. **只读了头部或章节图、未逐行通读的文档**：`docs/plans/active/alpha5-sandbox-first/` 的 18 份（只核了入口计划与目录清单）、`docs/plans/memo/alpha5-sandbox-first-20261101/` 的另外四份正本与三份历史件、`docs/plans/memo/alpha6-review-separation/` 的其余四份、`docs/STATUS.md`（只核了 `:594` 与 `:768` 两处时间锚，未把它当状态来源）。因此关于「memo 五件套分工」与「alpha6 关联正本」的细节仍是 UNRESOLVED，本文不把它们写成断言。

3. **原先只到报告层、现已亲手回读的事实**：「权威序、§0、四裁决词、理由记录均无脚本执行」已按 `scripts/doc-checks.mjs:111-514` 的导出检查清单与 `:429-464` 的 `checkPlanCitationBlocks` 核实；「精确键名与闭合表不在设计文档里」已按 `docs/BLUEPRINT-VERSIONS.md:37-39`、`.agents/skills/team-blueprint-authoring/SKILL.md:80-91`、`packages/domain/blueprint/src/blueprint-v4.ts:87-97` 核实；「memo 目录 8 份、正本 5 份」已按目录清点与三份历史件头部（`docs/plans/memo/alpha5-sandbox-first-20261101/DELTA-POC-AFTER-B2R.md:40`、`docs/plans/memo/alpha5-sandbox-first-20261101/FORK-POC-RESOLUTION-PROPOSAL.md:1`、`docs/plans/memo/alpha5-sandbox-first-20261101/POC-PLAN.md:24`）核实。这三条不再依赖转述。

4. **按缺失判断的事实**：`graph.yaml` 顶层无 `current_contract:` 键，依据是 `grep -n '^current_contract'` 无匹配加 `:84-104` 的退役注释；目录内 6 份快照依据 `ls`。缺失判断的证据强度低于逐行读取，读者应到 `dev/agent-workflow/graph.yaml` 与 `dev/engineering/authority-snapshots/` 复核。

5. **本文刻意不写的**：产品语义与字段表（20–30）、逐文件清单（02）、否决史（03）、门禁腿细节（11）、代码实现状态（40/41）、任务排期。另按体例，本文不引用任何其它检出或任务工作树；锚点一律相对仓库根，行号按 `CANON.md` §8 的行号快照生效。

6. **`docs/design` 各篇的职责划分**来自 `CANON.md:141-166` 的边界矩阵，不是来自各篇正文的自我描述；因此 §6 不给各篇内部的章节行号，越界判断以矩阵为准。

---

## 附录：自查补入的裁决（2026-12-09）

本篇正文没有为下列在册裁决单设一节；为避免「`04-decision-register.md` 有、正文无」，按台账逐条补入，每条给裁决句与原出处，取代关系的完整记录仍在 `04` 的对应行。

- **T12 #13**（2026-11-08，owner）：停止为未完成项新增治理机制——开放项不得靠再补一篇治理文档来关闭（`docs/plans/active/alpha5-sandbox-first/ALPHA5-END-STATE.md:40-41`）。
- **T12 #20**（2026-11-06，owner）：`docs/ROUTER_RULES.md` §0.1 规定 capability-face 的角色分工，运营侧解释以 `docs/DEV-LIVE-OPERATOR-GUIDE.md` 为准（`docs/ROUTER_RULES.md` §0.1）。
