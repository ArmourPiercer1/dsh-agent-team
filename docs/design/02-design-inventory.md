# 设计文档总目录

> 本篇承载 `04-decision-register.md` 的 16 条当前裁决：T1 #6、T2 #3 / #17、T9 #10、T11 #12 / #18 / #26、T12 #11 / #18 / #21 / #30–#35。本卷是**文档登记簿**——把每份文档映射到「它回答哪个问题」，只在「某份文件是否权威、某段是否仍是当期口径」这类问题上给裁决；某份文件对应哪些登记行，读 `04-decision-register.md` 的 T 段与 `README.md` 的问答索引。
手上有一份设计文档、不确定它今天还算不算数时，查这里。每个文件登记四件事：它是什么性质的文档、唯一负责回答哪个问题、现在是现行还是历史、被谁取代或取代了谁。非范围：代码、脚本、`tests/` 与 `dev/agent-workflow/evidence/**` 的证据字节不登记（登记口径见 §0 末）；判断某条设计**内容**该去哪读，用 `README.md` 的问答索引，不用本目录。

判据不是目录名，也不是载体等级。四份 20260829 文档物理上在 `docs/plans/finished/`，按 2026-12-09 裁决只是历史基线 + 证据，不再是语义权威；反过来，`docs/plans/active/` 下也有整目录已经是历史（`AGENTS.md:59` 记明 `alpha5-tool-io-governance/` 与 `unified-baseline-alpha5/` 留存为历史）。所以每行都给出该文件自述状态的行号，并指向 `docs/design/04-decision-register.md` 的主题裁决。

## 0. 登记口径

**性质**只有七类，按"它回答什么问题"分，不按格式分：

| 性质 | 回答什么 | 能不能当需求源 |
| --- | --- | --- |
| 历史基线（语义） | 20260829 基线记录的对象、字段、交互语义 | 只能作历史证据；引用前先查 `04-decision-register.md` 的当前裁决 |
| 阶段设计 | 某一阶段的机制为什么这样设计、约束是什么 | 能，限该阶段语义；计划身份随阶段结束退役 |
| 形状 | 一张表的列、一个索引的结构、一份清单的分组方式 | 不能单独当需求；它描述已有事实的形状 |
| 执行计划 | 谁在什么顺序做什么、每步的验收判据 | 能，限当期；被下一期计划取代即失效 |
| memo | 阶段开始前的设计正本与选型结论 | 能，作为设计需求正本；不构成运行时权威 |
| 指南 | 怎么操作：安装、试用、编写、提交、排查 | 能，限操作面；不定义产品语义 |
| 记录 | 某时点测到了什么、裁决了什么、审出了什么 | 不能；它是证据与历史，不是义务 |

**状态**只有三值：

- **现行**：其负责的问题今天仍以它为准。
- **历史**：其负责的问题已由别处回答，或其所指阶段已关闭；保留为证据与追溯。
- **部分被取代**：文件整体仍在用，但其中某个面的权威已转移。例如执行计划身份已退役、而其权限语义仍是现行语法契约（`docs/BLUEPRINT-VERSIONS.md:39` 记 v3 就是 "The Alpha.4 authority form"）。

**状态不按目录或载体等级判定**，只按决策日期：同一主题以最晚的显式裁决为准。`docs/plans/finished/` 只是"已归档"这一行政事实（`AGENTS.md:61`）：归档既不使文档自动作废，也不使它继续保有权威；`docs/plans/active/` 是"当期执行"这一行政事实，移出即失效（`AGENTS.md:59`）。

**路径**一律相对仓库根、无反引号外的修饰；唯一例外是表头写作"路径（相对节标题所指目录）"的表格，列内只写文件名、目录见该节标题；行号按 2026-12-08 回读的仓库现状。**范围**只含设计与制度文档；`dev/agent-workflow/evidence/**` 的证据文件、代码、脚本、`tests/` 不属于本目录。

登记口径还要披露漂移风险：`docs/design/` 的 25 篇里 19 篇是既有树上的回读快照，`04` / `05` / `12` 三卷是后写的，`06` 是 owner 交付的规范原文（刻意不带代码锚点），`31` 与 `32` 是独立重构线的目标规范。
这套文档没有自动漂移门，漂移只能靠下一次人工回读发现。
（`dev/agent-workflow/SESSION_ROUTER_LOG.md:14142`）

## 1. 20260829 历史基线：`docs/plans/finished/` 的四份 20260829 与两份归档输入

| 路径 | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md` | 历史基线 | 对象模型、四对象关系、分层与跨层契约的 20260829 语义记录 | 历史基线（:4） | 论题级当前裁决见 `docs/design/04-decision-register.md`；引用须标 superseded |
| `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md` | 历史基线 | UI 面与交互语义的 20260829 记录；冻结入口的缺口在此登记 | 历史基线（:4） | 同上；引用须标 superseded |
| `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md` | 历史基线 | 代码迁移与实现路线的 20260829 记录；P0–P9 主线与未启动的 P10 | 历史基线（:4） | 同上；引用须标 superseded |
| `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md` | 历史基线 | 任务卡、状态机、审查方法与 G0–G10 门禁序列的 20260829 记录 | 历史基线（:4） | 同上；引用须标 superseded |
| `docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md` | 记录 | G8 审计发现的问题清单，作为 P8-S 修复的输入 | 历史（:3） | 由 P8-S 收束计划承接，不再派发 |
| `docs/plans/finished/DSH_Agent_Team_vNext_P8-S_Backend_Closure_Plan_20260831.md` | 执行计划 | P8 后端补充阶段 S0–S7 的任务与冻结判据 | 历史（:3） | 由 T12/P9 后续计划承接 |

四份 20260829 文档是**历史基线 + 证据**，不是冲突裁决的等级顶点。它们与后出现的决策冲突时，按 `AGENTS.md:27` 的 last decision wins 判：决策日期晚者胜，载体不设等级；20260829 文档自身没有后续显式取代的论题，回到 `docs/design/04-decision-register.md` 的当前裁决。

最容易误判的一点：它们住在 `finished/` 里，按 2026-12-09 裁决**是历史基线，不是现行权威**，但"历史"不等于"无价值"。归档发生在 2026-10-07（`AGENTS.md:61` 的路径留痕；2026-09-02 active→paused，2026-10-07 随 G8 与 P8-S 一并移入 finished，@ `b5c8d1dab`），是行政整理。它们的对象模型仍是后代文档的出发点与证据；把"历史基线"读成"整份作废"会丢掉追溯依据，把"归档"读成"仍现行"则会绕过更晚的裁决。

G8 与 P8-S 是唯一的两个例外：它们确实是历史，因为它们的产物（CR-1..CR-14 修复项与 P8-S7 freeze）已经出表，报告本身不自带义务（`docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:4` 明写"该报告本身不代表所有问题均已修复"；`docs/plans/finished/DSH_Agent_Team_vNext_P8-S_Backend_Closure_Plan_20260831.md:3` 明写"后续 P8-S8/G8-S 按用户裁决未继续派发"）。

**"历史基线"与"已实现"是两个轴，别合并。** 四份文档的状态行自己就标出了差额：Architecture 写"语义基线已完成冻结；实现已推进至 P9/T12，未执行 P10"（`:4`）；UI 写"核心 UI 语义已冻结；P9 已实现主要 UI，部分冻结入口仍记录为后续缺口"（`:4`）；Development Plan 写"P0–P9 主线完成；T12/安装面补充已完成；P10 未启动"（`:4`）。所以引用它们时只能说"这是 20260829 的历史记录"并标 superseded，不可以说"这是已交付的实现"；实现状态问 §4 的矩阵与 `docs/STATUS.md`，不问这四份。

同样地，路径在 `finished/` 只说明"这份计划不再派发新任务"，不说明"它的语义被废止"，也不说明"它仍现行"。判断某条语义是否仍现行，看 `docs/design/04-decision-register.md` 在该主题上登记的最晚裁决，以及有没有显式取代记录；既不看目录，也不看载体等级。

## 2. 同目录其余 52 份：逐代际的修复指南与阶段计划

`ls docs/plans/finished/*.md | wc -l` = 58，减去上节 6 份即 52 份。全部为历史，全部不再作为需求来源（`AGENTS.md:61`）。它们不是设计文档，是**逐 PR、逐轮的施工记录**：同一缺陷常有 v1/v2 与"补充轮"两三个版本并存，读旧版会读到已被下一版收窄的口径。

这 52 份不逐份进主表——它们不承担任何设计权威，逐份展开会让总目录失去分辨力；按代际分组登记如下，每组的名字可在 `ls docs/plans/finished/` 的输出中逐字核对。

| 代际 | 份数 | 共性 | 组内关系 |
| --- | --- | --- | --- |
| Alpha.1 / 0.1.x | 6 | 阶段路线与宿主升级计划 | 被 Alpha.2 之后整体取代 |
| PR 级修复 | 19 | 单个 PR 的审查意见关闭 | 组内初审/补充/收尾先后覆盖 |
| D1–D6 与 DTEST | 4 | 两组专项，各有 v2 | 带 `_V2` 的是后写版本 |
| Alpha.2 | 4 | 能力完成与权限边界加固 | 被 Alpha.4 权限治理取代 |
| strict-read / core-spill | 3 | ADR → 架构 → 实施指南 | 同一机制的三段 |
| P9 / T12 / Team Create | 4 | 产品合流与生产垂直收束 | 并入 P9/T12 结项 |
| pre-alpha3 与 F15 | 4 | 目标系统设计与盘问记录 | 被 Alpha.3 实际交付取代 |
| 唤醒与杂项 | 8 | 单点缺陷的说明与修复步骤 | 互不取代，各自闭环 |

**2.1 Alpha.1 / 0.1.x 路线与升级（6 份）**：`0.1.1-alpha-roadmap-memo.md`、`0.1.1-alpha.1-hardening-fix-and-test-plan.md`、`0.1.1-alpha.1-minimal-capability-wiring-plan.md`、`0.1.1-alpha.2-detailed-development-plan.md`、`dsh-agent-team-0.1.7-rc.1-upgrade-plan.md`、`dsh-agent-team-rc2-repair-plan.md`。回答"0.1.x 时代每一轮装什么、修什么"，被 Alpha.2 之后的计划整体取代。

**2.2 PR 级审查修复指南（19 份）**：`PR21_work_completion_wakeup_fix_guide.md`、`PR21_work_completion_wakeup_final_fix_guide.md`、`PR23_MCP_INITIAL_GRANT_REVIEW_FIX_GUIDE.md`、`PR26-supplemental-fix-guide.md`、`PR26-final-supplemental-fix-guide.md`、`PR27_PR28_supplemental_fix_and_real_ui_validation.md`、`PR29-review-supplement-fix-guide.md`、`PR30-model-preference-review-supplement-fix-guide.md`、`PR34_phase1_followup_fix_guide.md`、`PR35_phase2_followup_fix_guide.md`、`PR35_second_followup_fix_guide.md`、`PR35_third_followup_fix_guide.md`、`PR35_final_closeout_fix_guide.md`、`pr16-multi-mcp-bounded-followup.md`、`pr20-c1-final-closure-task.md`、`pr31_supplemental_fix_guide.md`、`dsh-agent-team-pr37-42-review-fix-guide.md`、`MCP_BLUEPRINT_INITIAL_GRANT_FIX_PLAN.md`、`multi-mcp-quick-fix-plan.md`。回答"某个 PR 的审查意见怎么关"，是冻结文档里审查方法的执行痕迹（`docs/plans/finished/PR21_work_completion_wakeup_fix_guide.md:1`）。互相之间是"初审 → 补充 → 收尾"的先后取代。

**2.3 D1–D6 与 DTEST 专项（4 份）**：`TEAM_D1-D6_REPAIR_PLAN.md`、`TEAM_D1-D6_REPAIR_PLAN_V2.md`、`TEAM_DTEST_WORKSPACE_PLAN.md`、`TEAM_DTEST_WORKSPACE_PLAN_V2.md`。两组各有一份 `_V2`；按命名，带 `_V2` 的是后写版本。

**2.4 Alpha.2 能力与权限（4 份）**：`dsh-agent-team-alpha2-capability-completion-plan.md`、`dsh-agent-team-alpha2-hardening-followup-repair-plan.md`、`dsh-agent-team-alpha2-permission-boundary-hardening.md`、`dsh-agent-team-model-preference-routing-fix-guide.md`。前三份是 Alpha.2 权限面的直接前身，被 Alpha.4 权限治理取代；`dsh-agent-team-model-preference-routing-fix-guide.md` 不属权限面，它是 Blueprint `modelPreference` 接入真实模型选择的修复指南（`docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md:3`），结论并入「模型不由 Team 提供，Team 只声明用宿主的哪个路由与 effort」这条当前裁决（`05-product-definition.md:123`），不是被 Alpha.4 取代。

**2.5 strict-read / core-spill 插件层（3 份）**：`ADR-strict-read-core-spill-plugin-layer.md`、`architecture-strict-read-core-spill.md`、`implementation-guide-strict-read-core-spill.md`。ADR 决策 → 架构 → 实施指南的三段式，仍可作为"插件层只读与溢出"这一机制的追溯材料。

**2.6 P9 / T12 / Team Create（4 份，2026-09 归档）**：`DSH_Agent_Team_vNext_P9_UI_T12_T24_Legacy_Reuse_Implementation_Test_Plan.md`、`DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md`、`DSH_Agent_Team_vNext_Team_Create_Minimal_Fix_Plan_20260905.md`、`DSH_Agent_Team_vNext_Team_Create_Root_Work_Workspace_Fix_Plan_20260905.md`。T12 那份文件名自带 "OLD_DSH_PINNED"，是宿主代次升级前的版本，勿据其宿主 pin 作断言。

**2.7 pre-alpha3 与 F15（4 份）**：`dsh-agent-team-pre-alpha3-target-system-design.md`、`dsh-agent-team-pre-alpha3-refactor-plan.md`、`dsh-agent-team-pre-alpha3-grilling-ADR.md`、`pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md`。Alpha.3 之前的目标系统设计与盘问记录，被 Alpha.3 实际交付取代。

**2.8 唤醒、恢复与杂项修复（8 份）**：`dsh-agent-team-work-completion-wakeup-architecture.md`、`dsh-agent-team-work-completion-wakeup-implementation-plan.md`、`team_send_message_liveness_fix_guide.md`、`dsh-agent-team-c1-leader-approval-repair-plan.md`、`dsh-agent-team-exec-autonomy-contract-plan.md`、`dsh-agent-team-repair-guide-20260927.md`、`dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md`、`fix-agentsetup-explicit-agent-compat-prompt.md`。单点缺陷的架构说明与修复步骤；`restart-recovery-0.1.7-rc.1` 的宿主代次已过时。

**2.9 读这 52 份时只有三条判据成立。** 其一，看文件名里的轮次标记，不看目录名：`PR26-supplemental-fix-guide.md` 与 `PR26-final-supplemental-fix-guide.md` 是同一 PR 的两轮，`final` / `second` / `third` 这类词标出写作顺序，靠后的不是"更权威"，只是"后写"。其二，看是否带宿主代次：`DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md` 的文件名自带 `OLD_DSH_PINNED`，任何宿主 pin 断言都不能取它。其三，看是否有 `_V2`：D1–D6 与 DTEST 两组各自只有带 `_V2` 的那份是后写版本。

三条判据都不给出"哪份讲了什么"。这 52 份的内容性质是施工记录：它们记录某一轮怎么修、修完谁签字，不承担设计义务；要引用其中结论，必须回到当时的 commit 与证据目录。

## 3. Alpha.4 权限治理：`docs/plans/active/alpha4-permission-governance/`（3 份）

| 路径 | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md` | 阶段设计 | 第二重运行时权威天花板、审批归一与耐久变更提案的决策记录 | 部分被取代（AGENTS.md:47） | 计划身份由 Alpha.5 取代；v3 权限语法仍现行 |
| `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md` | 阶段设计 | 上述决策的实现契约：天花板代数、审批路由、提案语义 | 部分被取代（AGENTS.md:47） | 同上；与 ADR 同批 Accepted |
| `docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md` | 执行计划 | A4-PR0…PR7 串行任务、每 PR 审查循环与合并门 | 历史（`AGENTS.md:47`） | 被 `alpha5-sandbox-first/current-implementation-plan.md` 取代 |

这三份的"部分被取代"要分两面读。**计划身份**确实退役了：`AGENTS.md:47` 把它们记作"前一阶段 **Alpha.4 硬治理阶段（2026-10-07，历史记录）**"，当期计划集改指 `alpha5-sandbox-first/`。**权限语义**没有退役：ADR 与 spec 定义的 `permissionMutationEnvelope` + `teamHardEnvelope` 双信封正是蓝图 v3 的强制面（`docs/BLUEPRINT-VERSIONS.md:39` 记 "The Alpha.4 authority form: the base face **requires** `permissionMutationEnvelope` **and** `teamHardEnvelope`"），而 v3 至今仍是受支持的 legacy 版本（`docs/BLUEPRINT-VERSIONS.md:16`）。所以引用权限层级模型时它们仍是规范来源，引用"当期该做什么"时它们不是。

ADR 自带一条与本目录有关的事实：它的三轮审查在第 3 轮返回 BLOCK，全部阻塞项由 ADR Amendment A5 关闭，且按 A1.1 上限未跑第四轮（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:3`）。修正案优先级 `A5 > A4 > A3 > A2 > A1 >` 任务正文，写在 `docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:13`。读旧轮次的审查结论时必须先确认被哪条修正案覆盖。

## 4. Alpha.5 Sandbox-First 当期计划集：`docs/plans/active/alpha5-sandbox-first/`（18 份）

`ls docs/plans/active/alpha5-sandbox-first/ | wc -l` = 18（`find docs/plans/active/alpha5-sandbox-first/ -maxdepth 1 -type f | wc -l` 同为 18，不含子目录）。这是**当期唯一执行计划目录**（`AGENTS.md:20`），但 18 份里只有 3 份是当期计划的入口，其余是记录、台账与设计稿。

| 路径（相对节标题所指目录） | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `current-implementation-plan.md` | 执行计划 | 当期阶段的任务分解、并行 lane、文件所有权与每 PR 合并门 | 现行（:1） | 取代 alpha4 实施计划；被下一阶段计划取代前有效 |
| `ALPHA5-SANDBOX-BACKLOG.md` | 执行计划 | 有效待办的唯一入口（:1 自述 "EFFECTIVE BACKLOG"） | 现行（:1） | 未被取代；待办只在此增删 |
| `TOOL-ACCEPTANCE-MATRIX.md` | 形状 | 逐工具验收矩阵：每工具在两轴上的等级与证据 | 现行（:1） | 未被取代；等级判定以此表为准 |
| `ALPHA5-END-STATE.md` | 形状 | 诚实终态表：哪些已落地、哪些明确未落地 | 现行（:1） | 未被取代；防"看起来完成" |
| `PRODUCT-DEBT-REGISTER.md` | 记录 | 产品债登记（PD-NN 编号的唯一分配处） | 现行（:1） | 未被取代；债务清账只在此登记 |
| `PREVIEW-CONTRACT-2026-11-16.md` | 阶段设计 | 冻结的 Preview 契约，范围仅 opt-in 预设 `a5sf-governed-member`（2026-11-16） | 现行（:3） | 未被取代；范围外不适用 |
| `RUNBOOK-CONTROL-ABANDONED.md` | 指南 | 控制请求被判 `invocation-abandoned` 时的操作步骤 | 现行（:3） | 未被取代 |
| `RELEASE-NOTES-0.1.6.md` | 记录 | `0.1.6`（Alpha.5+Alpha.6 联合收口）的发布说明稿 | 现行（:1） | 未被取代；发布未发生 |
| `OWNER-DECISIONS-2026-11-09.md` | 记录 | 待裁决问题台账：每条写明为何必须由 Owner 裁决 | 现行（:3） | 未被取代 |
| `LIVE-EVIDENCE-LEDGER.md` | 记录 | 五次 P2-04 启动的实测账（:1） | 历史（:1） | 时点证据，不随代码更新 |
| `NATIVE-SOURCE-INVENTORY.md` | 记录 | pinned 宿主下 BL-21..BL-26 的原生来源清点 | 历史（:1） | 时点清点；pinned 变则失效 |
| `PHASE-REPORT-2026-11-10.md` | 记录 | 2026-11-10 阶段性开发报告 | 历史（:3） | 报告期结论，非验收 |
| `PREVIEW-READINESS-2026-11-15.md` | 记录 | Preview 就绪报告（PD-33 / `PD33-PREVIEW-E2E`），证据类 `DEV-LIVE` | 历史（:3） | 不构成候选验收 |
| `V016-PREVIEW-CLOSEOUT-PLAN.md` | 执行计划 | 从当时树到 GO/NO-GO 建议的有序工作清单 | 历史（:3） | 工作已执行，被 STATUS 记录 |
| `V016-PREVIEW-CLOSEOUT-STATUS.md` | 记录 | 四份审计与联合驱动实际确立了什么 | 历史（:3） | 被后续 GO/NO-GO 建议吸收 |
| `V016-RC1-GO-NO-GO.md` | 记录 | 给 Owner 的 `v0.1.6-rc.1` 建议；明写无 tag 无发布 | 历史（:3） | 建议记录，不产生授权 |
| `WP-AGENT-EXECUTION-REALM.md` | 阶段设计 | 下一阶段 Agent 执行域的设计稿，未实现未立项 | 现行（:3） | 未被取代；设计稿不构成计划 |
| `WP-F2-GOAL-DOMAIN-AUTHORITY.md` | 阶段设计 | 下一阶段 F-2 目标域权威的设计稿，未实现 | 现行（:3） | 同上 |

判读要点一：**"现行"不等于"入口"**。现行只说明该文件对它所回答的问题仍是当前文本。当期唯一入口是 `current-implementation-plan.md`、`ALPHA5-SANDBOX-BACKLOG.md`、`TOOL-ACCEPTANCE-MATRIX.md` 三份（`AGENTS.md:20`；`docs/ROUTER_RULES.md:39` 的 §0 当期计划指向段同此口径）。

判读要点二：**记录类文件不能当需求**。`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md` 存在不等于 0.1.6 已发布；`docs/plans/active/alpha5-sandbox-first/V016-RC1-GO-NO-GO.md:3` 自己写着 "RECOMMENDATION ONLY. NO TAG, NO RELEASE, NO npm PUBLISH, NO AUTHORITY MOVE."；`WP-*.md` 存在也不等于下一阶段已立项（`docs/plans/active/alpha5-sandbox-first/WP-AGENT-EXECUTION-REALM.md:3` 自述 "DESIGN ONLY — not implemented, not funded, not scheduled"）。

判读要点三：**矩阵与 backlog 不同权**。`TOOL-ACCEPTANCE-MATRIX.md` 判"这个工具验收到哪一级"，`ALPHA5-SANDBOX-BACKLOG.md` 判"还欠哪些工作"，两者都不能用来替代对方的结论；等级语言见 `docs/glossary.md:19` 的 C1/C2/C3。

## 5. Alpha.5 设计 memo：`docs/plans/memo/alpha5-sandbox-first-20261101/`（8 份）

`AGENTS.md:60` 点名五份为设计需求正本：ADR / ARCHITECTURE / IMPLEMENTATION-PLAN / TOOL-ADOPTION-MATRIX / TRANSITION-PLAN。`ls` 该目录得到 8 个条目——另外三份是 PoC 阶段的历史记录，同目录留存但不在这五份之内。

| 路径（相对节标题所指目录） | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `ADR.md` | memo | 产品原则裁决：Sandbox-First / Native-Immutable / 通用执行 | 现行（:3） | 原则未被取代（仍是 DRAFT DESIGN，非运行时权威）；但 `:83` 的 `CORE PATCH BUDGET=0` 字面口号已被 R1–R3 的可判定形态取代（`04-decision-register.md` T6 #1，2026-12-09） |
| `ARCHITECTURE.md` | memo | 技术架构定稿候选：仅改外部插件与服务装配，不碰宿主源码 | 现行（:3） | 未被取代；待阶段 Gate 实证 |
| `IMPLEMENTATION-PLAN.md` | memo | 五阶段可执行开发计划，逐任务 TDD 与 Gate 晋级 | 现行（:5） | 未被取代；`:5` 明写 NOT ACTIVATED |
| `TOOL-ADOPTION-MATRIX.md` | 形状 | 原生工具接入与验证矩阵的静态种子，初始全 PENDING | 现行（:3） | 未被取代；DRAFT / NOT TESTED |
| `TRANSITION-PLAN.md` | memo | 机制迁移、执行权威与独立交付门禁的草案 | 现行（:7） | 未被取代；`:7` 自述仅为目标设计 |
| `DELTA-POC-AFTER-B2R.md` | 记录 | B2-R 之后的最小差量 PoC 任务表 | 历史（:3） | 已由 B2R2/IOAXIS/WRITEONLY 收口 |
| `FORK-POC-RESOLUTION-PROPOSAL.md` | 记录 | Fork 路线复核与契约调整提案的最初判断 | 历史（:3） | 裁决已并入 `ADR.md` |
| `POC-PLAN.md` | 记录 | PoC 成果接收与差量验证的输入/验收索引 | 历史（:4） | 非第二套实施计划，被 `IMPLEMENTATION-PLAN.md` 取代 |

这套 memo 的权威位置需要精确表述：**用户已裁决方向**（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:3`），但**设计尚未成为运行时权威**（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:7` 明写 "当前机器权威仍由 `dev/engineering/current-authority.json` 指向的不可变 snapshot 决定"）。所以它是"设计需求正本"，不是"当前合同"；当前合同六字段的解析路径见 §10。

`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:5` 的状态串 "ARCHITECTURE PoC CLOSED / IMPLEMENTATION-READY DESIGN, NOT ACTIVATED" 是这份 memo 最容易被误读的一行：设计已就绪、PoC 已关闭、**实施未激活**。把它读成"计划已批准"会直接越过 `dev/engineering/current-authority.json` 的六字段权威。

`TRANSITION-PLAN.md` 另有一处引用陈旧：其正文引用的旧方案目录 `docs/plans/memo/unified-baseline-alpha5-20261025/` 仍存在，但已不是当期方案（`AGENTS.md:60` 记该目录"留存为历史"）。

## 6. 蓝图语法族：版本法、编写环路、随包预设

| 路径 | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `docs/BLUEPRINT-VERSIONS.md` | 指南 | `schemaVersion` 的唯一现答：推荐 5，legacy 3/4，retired 1/2 | 现行（:3） | 未被取代；别的表都是缺陷 |
| `docs/blueprint-authoring.md` | 指南 | 本地无 HMR 的蓝图编写环路：写文件、校验、装载 | 现行（:3） | 未被取代 |
| `.agents/skills/team-blueprint-authoring/SKILL.md` | 指南 | 逐字段的编写与预检技能：闭合字段集、lane、信封、配额 | 现行（技能目录） | 未被取代；面向操作者 |
| `docs/trial/trial-team.v5.yaml` | 形状 | 随 trial 发货的 v5 蓝样本体：受治 Member I/O + 启用 reviewRouting | 现行（:3） | 未被取代；样本随 tag 变 |
| `docs/TEAM-PRESETS.md` | 形状 | 随包两个 Member preset 的行构成与删除理由 | 现行（:3） | 未被取代 |

**版本问题的单点出处**：版本问题只问 `BLUEPRINT-VERSIONS.md`。它自称 "single source of truth for 'which `schemaVersion` does a blueprint document use?'"，并要求"若在别处发现第二张版本表，那是缺陷，改法是改为指向本文件"（`docs/BLUEPRINT-VERSIONS.md:3-4`；"若发现第二张版本表就是缺陷"在同文件 `:5-6`）。"哪几代被接受"的机器判据是 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3, 4, 5]`（同一文件 `:37` 引用 `packages/domain/blueprint/src/schema.ts:95`）；"写的时候每个字段什么含义"问 `blueprint-authoring.md` 与 SKILL.md，不问版本表。

**已知缺陷一处**：`docs/BLUEPRINT-VERSIONS.md:37-38` 把 `parseBlueprint()` 标在 `packages/domain/blueprint/src/validate.ts:1691`、v5 dispatch 标在 `:1356`、v4 dispatch 标在 `:1344`。源码实际为 `:1776`、`:1357`、`:1345`（分别偏 85 / 1 / 1，不是统一偏移）。引用这些行号时应改用 `:1776` / `:1357` / `:1345`，或只引 `packages/domain/blueprint/src/schema.ts:95` 这类未漂移的锚点。

**两份文件不矛盾，别合并**：`docs/TEAM-PRESETS.md:3` 说两个 preset 以宿主 `0.2.2-rc.5` 的 base 为 body，`docs/TEST_METHODS.md:12` 说测试运行时基线是 `0.2.0-rc.2 @ 639ed01539`。两者是不同用途的两代：`docs/TRIAL-GUIDE.md:49` 记两套随包 preset 在**两个受支持宿主代**上都可用（此前按 rc.5 的行生成），`docs/TRIAL-GUIDE.md:677` 把这两代并列为"受支持的 DSH 宿主"与"本仓构建/测试代"。论断"哪一代受支持"时以 `docs/TRIAL-GUIDE.md:677` 的真值表为准，不要拿测试基线去否定 preset 的宿主声明。

`docs/blueprint-authoring.md` 的「{3,4} 双解析窗口」段是历史记录，不是当期语法。
该文件其余部分仍是编写环路正本；凡涉及版本集合，一律回到版本表判。
（`docs/blueprint-authoring.md:177-187`）

「唯一版本表」是排他规则，不只是指路：任何文档复述版本集合、或别处出现第二张版本表，即判缺陷。
版本问题的单点出处只有 `docs/BLUEPRINT-VERSIONS.md`，其他文档一律只写链接。
（`docs/BLUEPRINT-VERSIONS.md:3-6`）

`team-standard` / `team-cordis` 是新增预设行、不替换宿主默认预设；仅 rc.5 可用的行必须由 Loader 级可用性守卫挡住。
预设行的构成与删除理由登记在 `docs/TEAM-PRESETS.md`，本卷只作指针、不复述行内容。
（`docs/TEAM-PRESETS.md:3`）

## 7. 词汇与写作规范族：含义、写法、标记

| 路径 | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `docs/glossary.md` | 指南 | 概念**含义**与稳定 id（`C-EB-NNNN`）的唯一分配处 | 现行（:3） | 未被取代 |
| `docs/terminology.md` | 指南 | 概念**写作形式**与禁用同义词：中文名、English、do not write | 现行（:3） | 未被取代；含义不在此 |
| `docs/CONVENTIONS.md` | 指南 | 临时标记的家族/种类/管控与持久词汇的三值状态 | 现行（:3） | 未被取代 |

**分界**：同一个概念在这三份里各占一角，任何一角都不能替代另一角。

- 想知道"`C1`/`C2`/`C3` 是什么"→ `docs/glossary.md:19`（`C-EB-0009`）：C1 = 分支内构建/单元证明，C2 = 真实装配（真宿主挂载 + 外部效果），C3 = 发布截面验证。**不在 `docs/TEST_METHODS.md`**——该文件 445 行、§1–§12，`C-EB-0009` 零命中（`grep -c` 为 0；`:134` 的"22 条 C1"与 `:192` 的 `CANDIDATE-C2` 是别的用法）。
- 想知道"C1 该写成什么、不许写成什么"→ `docs/terminology.md:17`：写 `C1 / C2 / C3`，**不写**"已测/测过"，理由是"未分级的 tested 正是某个只到 C1 的工具被报成可用的原因"。
- 想知道"某个字段名能不能写"→ `docs/terminology.md:21`：`MemberInstance` 的 id 按该行给定的写法，被拒的那个名字在该行原样列出，且在冻结语法里任何深度都被拒绝。
- 想知道"`current_contract` 与双 current"→ `docs/glossary.md:22`（`C-EB-0012`）给含义，`docs/terminology.md:19` 给写法（`current_contract` 一词不再指当期权威），机制详见 §10。

`CONVENTIONS.md` 管的是另一层东西：**词是不是还活着**。它的第 2 节逐族判"死/活/待 Owner 裁决"（`docs/CONVENTIONS.md:31-40`，2026-12-08 回读）：`vnext` 作为产品名已死、`a5sf` 作为阶段标签已死、`p4t6` 作为任务标签已死、`ute` 作为项目已死，而 `PD-NN` 是活 id、`RNNN` 与 `round nnn` 是历史、`trial.n` 只许出现在 tag 与版本行。第 3 节把状态定义为 `canonical` / `historical` / `pending-owner-ruling` 三值（`docs/CONVENTIONS.md:42-45`）。所以"这个词还能不能写"问 CONVENTIONS，"这个词什么意思"问 glossary，"这个词怎么拼写"问 terminology。

命名与术语的正名判据在 `docs/design/CANON.md`，不在 memo 树。
memo 对产品 id、插件目录名、booking 目录名等问题没有裁决，不得据 memo 反推「历史上曾允许某名字作产品名」。
（`docs/design/CANON.md:69`）

不可逆重命名属 owner 决策，代理不得自行改：分支名、预设 id、已发布 tag、dist 目录名、`tests/homes/<world>` 都在此列。
判据是「改完能否无痕回退」；不能无痕回退的就不是词汇微调，而是发布面变更。
（`docs/CONVENTIONS.md:66-75`）

术语扫描的范围只有当前态文档；已完成计划、日志、快照等历史文本必须保留原样，不得「清洗」。
新增禁用 token 必须带 concept id，否则扫描器无法把词与概念对上。
（`docs/terminology.md:29-34`）

`docs/glossary.md` 的多数行不是已生效法条：C-EB-0001…0008 是 Alpha.5 契约的重述，C-EB-0009…0013 标 `proposed-not-ratified`。
引用 glossary 必须带段状态，不得把重述读成新裁决。
（`docs/glossary.md:27-30`）

## 8. 执行协议与制度族：执行、测试、评审、操作

| 路径 | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `docs/ROUTER_RULES.md` | 指南 | 无人值守执行协议：§0 当期计划优先、blocker 类型、git 纪律、日志 | 现行（:3） | 未被取代；过时条款被 §0 圈定失效范围 |
| `docs/TEST_METHODS.md` | 指南 | 测试基础设施约束：基线、DSH_HOME、端口、构建链、证据类 | 现行（:3） | 未被取代 |
| `docs/runbooks/PR-DRAFT-FIRST.md` | 指南 | draft-first PR 状态机：从开 PR 到可评审的唯一合法路径 | 现行（:3） | 未被取代 |
| `docs/runbooks/REVIEW-WAKE-ACCEPTED-NOT-CLAIMED.md` | 指南 | review wake 被接受却从未被领取时的排查与恢复 | 现行（:3） | 未被取代；限 opt-in Alpha.6 面 |
| `docs/contracts/freeze-confirmation.md` | 记录 | contracts v1 冻结确认（P3-T6） | 历史（:1） | 冻结事实已成立，不产生新义务 |
| `docs/contracts/g3-report.md` | 记录 | Gate G3 报告：P3-T6 域集成与属性审查 | 历史（:1） | 门禁结论记录 |
| `docs/contracts/engineering-baseline/ids.yaml` | 形状 | 稳定 id 目录：18 条 invariant/requirement/acceptance + 2 条 idea | 现行（:3-4） | 未被取代；id 分配处 |
| `docs/contracts/engineering-baseline/README.md` | 指南 | 稳定 id 的语义契约索引与引用规则（EB1-B） | 现行（:1） | 未被取代 |
| `docs/contracts/engineering-baseline/INDEX.md` | 形状 | 由 `ids.yaml` 生成的目录视图，禁止手改 | 现行（:1） | 生成物；源自 `ids.yaml` |
| `docs/contracts/engineering-baseline/plan-citation-interface.md` | 阶段设计 | 阶段计划引用稳定 id 的接口（EB1-D） | 现行（:3） | 未被取代；自述 "offered, not adopted" |
| `docs/contracts/engineering-baseline/promotion-rules.md` | 指南 | Idea → Contract 晋级的机器判定规则（EB1-D） | 现行（:3） | 未被取代 |
| `docs/migration/legacy-behavior-inventory.md` | 记录 | legacy Team 可观察行为清单（P0-T4，只读 LEGACY） | 历史（:3） | 参考材料，非需求源 |
| `docs/migration/reuse-map.md` | 形状 | legacy → Team mode 的复用地图 | 历史（:1） | 参考材料，非需求源 |

**旧的载体等级序已废止，只剩一套文档权威序**：`AGENTS.md:27` 规定同一主题以最晚决策为准，载体不设等级；`docs/ROUTER_RULES.md` 的旧七级/八级排序（upstream → 四份冻结文档 → 当期计划 → …）按 2026-12-09 裁决失效。执行协议层与设计裁决层互不越权，但两层内部都按最晚者胜。

**§0 的效力范围**要读全：自 Alpha.4 起，当期已验收的阶段计划自带的执行协议优先于 `ROUTER_RULES.md`，被取代的只有与之冲突的条款（模型路由、每任务 ≤3 次、每 Gate 三 reviewer、重审范围）；不因 §0 失效的是 AGENTS 红线、R1–R3、§5 阻塞语义、§6 风险台账、§7 只追加日志、§8.3 git 纪律（`docs/ROUTER_RULES.md:47`）。所以"计划优先"不是"协议作废"。

**contracts 目录整体是历史**：`freeze-confirmation.md` 与 `g3-report.md` 是 P3-T6 的结项记录（`AGENTS.md:67` 记该目录为"contracts v1 冻结确认记录"），它们证明"冻结发生过"，不规定"今天该做什么"。真正仍在服役的是 `engineering-baseline/` 子目录：它是稳定 id 的分配处，18 条 invariant/requirement/acceptance 均带 `proposed-not-ratified`，2 条 idea 带 `idea-no-execution-authority`（`docs/contracts/engineering-baseline/ids.yaml:3-6`）——"已登记"不等于"已批准"。

**migration 是参考级**：`AGENTS.md` §文档权威序把历史证据与当期需求来源分开，`docs/migration/` 属前者，明写"参考"。它们回答"legacy 当时怎么表现、哪些可复用"，不回答"Team mode 应该怎样"。

`docs/contracts/g3-report.md` 的身份要写清：它是 Gate G3 的 PASS 报告与证据，不是裁决。
因此不能引它作为某条设计结论的出处；门禁结论随时间失效，证据仍留。
（`docs/contracts/g3-report.md:1-20`）

`docs/contracts/engineering-baseline/` 不是已批准的法律：所有 id 均为 `proposed-not-ratified`，直到 registry 审批 + Contract Owner review。
它既不是 Alpha.5 权限契约，也不是冻结契约记录；「已登记」不等于「已批准」。
（`docs/contracts/engineering-baseline/README.md:1-20`、`docs/contracts/engineering-baseline/INDEX.md:1-20`）

概念晋升阶梯是 `Idea → Decision → REQ/INV → AC → TEST → RUN`；批准要求 `ratified_by` 指向一条存在的决策记录。
违反形态各有码：`ID_RATIFIED_WITHOUT_DECISION` / `ID_RATIFIED_BY_UNKNOWN_NOTE` / `ID_STATUS_MISSING` / `ID_STATUS_UNKNOWN`。
AC 必须点名 C1 / C2 / C3 级别（`docs/contracts/engineering-baseline/promotion-rules.md:1-44`）。

`docs/contracts/engineering-baseline/plan-citation-interface.md` 的引用块是「offered, not adopted」：不取执行权威，块只描述。
规则码为 `PLAN_CITATION_MISSING` / `_UNKNOWN_COMMIT` / `_CONFLICT` / `_INCOMPLETE`；历史计划永不回溯打标，采纳与否是 phase owner 的决定。
（`docs/contracts/engineering-baseline/plan-citation-interface.md:3-12`）

## 9. 状态、试用与观测记录族

| 路径 | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `docs/STATUS.md` | 记录 | 当前状态总览：日期化快照，非权威源 | 现行（:1） | 未被取代；权威 = `dev/engineering/current-authority.json` 指针解析结果 + `SESSION_ROUTER_LOG.md` 最新条目（`04-decision-register.md` T12 #37） |
| `docs/TRIAL-GUIDE.md` | 指南 | 试用候选的安装、验收、回滚与不声称清单（`:1` 的 tag，2026-12-08 时点） | 现行（:1） | 未被取代 |
| `docs/trial/TRIAL-REPORT.md` | 记录 | trial `.48` 的实测结论表 | 历史（:1） | 被 `TRIAL-GUIDE.md` 的 `.50` 叙述取代 |
| `docs/reviews/20261120-1700.txt` | 记录 | 外部评审对话转录（PR #765、UTE 方案，base 0.2.2-rc.5，2026-11-20） | 历史（:2） | 外部意见，非仓库裁决 |
| `docs/repairs/team-projection-recovery-20260927.md` | 记录 | 2026-09-27 团队投影读取侧事故的阶段 1 修复 | 历史（:1） | 阶段 1 已完成，后续阶段另记 |
| `docs/issues/team-persona-requirement-preset-id-bug-report.md` | 记录 | Alpha.2 期 bug 报告：persona 需求按 preset id 精确匹配 | 历史（:3） | 缺陷记录，修复另见计划 |
| `docs/ideas/README.md` | 指南 | idea 收件箱的规则：无执行权威 | 现行（:1） | 未被取代 |
| `docs/ideas/IDEA-EB-0001-change-impact-graph.md` | 记录 | 变更影响图的构想 | 现行（:3） | 无执行权威 |
| `docs/ideas/IDEA-EB-0002-install-internal-io-governance-review.md` | 记录 | 安装期内部 I/O 治理复核的构想 | 现行（:3） | 无执行权威 |

`docs/STATUS.md` 的定位必须原样引用：它是"living 快照，非权威源"，而权威 = `dev/engineering/current-authority.json` 指针解析结果 + `SESSION_ROUTER_LOG.md` 最新条目（`AGENTS.md:66` 的 STATUS 行 + `04-decision-register.md` T12 #37）。它的第 1 行就是带日期的 CURRENT 段（2026-12-08 09:35 CST），其下全部是历史快照。**不要从 STATUS 抄数字当设计事实**，它连自己都标明"本段最新，其下各段照留为 dated 历史快照"（`docs/STATUS.md:1`）。

`docs/TRIAL-GUIDE.md` 的第一句划定了它的效力："这份文档是给 owner 的一份可执行试用说明，不是发布说明"（`:3`）；`:1` 的标题也写明"可安装、可回滚，不是 release"。它回答"这个 tag 怎么装、装出来是什么、哪些不声称"，不回答"产品是否 proven"；`PRODUCT-PROVEN` 的判据在别处（`docs/TRIAL-GUIDE.md:687-689` 引 `CANDIDATE-REPORT.md` §1.1 与 `VERSION-GATE.md`）。

`docs/reviews/` 与 `docs/repairs/` 是**观测**不是**规范**：前者是外部评审者的一次性意见（`docs/reviews/20261120-1700.txt:2` 起即 `user:` / `reviewer:` 对话），后者是事故修复的阶段记录（`docs/repairs/team-projection-recovery-20260927.md:3` 记分支与 base）。引用它们时必须带日期与范围，不能当作仍然有效的指示。

这两族都**没有编号体系**：`issues/` 用描述性标题（`docs/issues/team-persona-requirement-preset-id-bug-report.md:1`），`repairs/` 用事故日期（`docs/repairs/team-projection-recovery-20260927.md:1`）。要按编号检索缺陷与债务，只能去 §4 的 `PRODUCT-DEBT-REGISTER.md` 找 `PD-NN`；`docs/CONVENTIONS.md:37` 也把 `PD-NN` 定为"活 id，不是临时标记"。

`docs/ideas/` 的效力由它自己的 README 定义："inbox for构想 without execution authority"（`:1`）。idea 的存在不改变任何合同；晋级路径见 `docs/contracts/engineering-baseline/promotion-rules.md`。

## 10. 工程决策登记：`dev/engineering/`

这一族不是"设计文档"，而是**当前合同的机器可读权威**与**决策登记**。`AGENTS.md:47` 给出总述：六字段唯一权威 = `current-authority.json` 指针 → `authority-snapshots/<version>.json` 不可变快照。

| 路径 | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `dev/engineering/current-authority.json` | 形状 | 六字段当前权威的两键指针：`snapshot_version` + `content_digest` | 现行（:1） | 取代 `graph.yaml#current_contract`（2026-10-25） |
| `dev/engineering/authority-snapshots/` | 形状 | 不可变快照目录，指针只指向其中一份；份数以指针解析为准 | 现行 | 只追加；旧快照不删不改 |
| `dev/engineering/registry.yaml` | 记录 | 人工维护的工程决策登记；不声称产品交付或发布 | 现行（:1-7） | 未被取代 |
| `dev/engineering/current-state.json` | 形状 | 生成的只读派生视图，禁止反推权威 | 现行（:2） | 由脚本生成；非权威 |
| `dev/engineering/README.md` | 指南 | 六字段机制、读取/写入入口与回滚方式的操作说明 | 现行（:1） | 未被取代 |
| `dev/engineering/doc-ownership.yaml` | 形状 | 源文件 → 应阅读文档的映射；未知则显式 unowned | 现行（:1-16） | 未被取代 |
| `dev/engineering/vocabulary-baseline.json` | 形状 | 临时标记的出现次数基线，只许显式改基线 | 现行（:1-4） | 未被取代 |
| `dev/engineering/work-package-authorization.md` | 记录 | Owner 对 work package 的授权记录与边界 | 现行（:1） | 未被取代 |
| `dev/engineering/registry.schema.json` | 形状 | `registry.yaml` 的结构约束 | 现行 | 未被取代 |
| `dev/engineering/authority-snapshot.schema.json` | 形状 | 快照文件的结构约束 | 现行 | 未被取代 |
| `dev/engineering/candidates/` | 记录 | 6 份候选快照，尚未成为当前权威 | 现行 | 未被取代 |
| `dev/engineering/tool-obligations/` | 形状 | 逐工具的治理义务登记 | 现行 | 未被取代 |

**指针—快照两层是这套机制的全部要点**。`current-authority.json` 只有两个键（指针内容以仓库当前字节为准，本文不复述摘要与版本号），它指向 `authority-snapshots/<version>.json`；快照本身不可变，有 `authored_from` / `content_digest` / `current_contract` / `current_phase_statement` / `published_by` / `published_utc` / `schema_version` / `snapshot_version` / `supersedes` 九个键。读取唯一入口是 `scripts/current-authority.mjs`，写指针唯一入口是 `scripts/switch-authority.mjs`；两处都失败即关闭，绝不回退到 `graph.yaml` 或派生视图（`AGENTS.md:47`）。

**为什么不能读 `graph.yaml#current_contract`**：该块已于 2026-10-25 G2 switchover 在同 commit set 中移除，退役声明留在 `dev/engineering/registry.yaml:10-16`（点名 switch commit `f44ca07dd…`），术语解释在 `docs/glossary.md:22`。指针与旧块**并存**即触发 `TWO_CURRENT_AUTHORITY`，各 gate 点名红。回滚方式是 `git revert` switch commit set，不是把旧块加回来。

**registry 与 current-state 的分工**：`dev/engineering/registry.yaml:1` 自称 "hand-maintained decisions only"，`:2` 明写生成视图是 `current-state.json` 且"不要在这里或任何地方编辑那个文件"。所以"某个工程决策定过没有"问 registry，"机器现在认为状态是什么"问 current-state，而"当前六字段是什么"只问指针解析出的快照。

**快照是历史时点，不是可选版本**：目录里已有多份不可变快照，当前指向哪一份由 `dev/engineering/current-authority.json` 的解析结果给出，本文不复述版本号。换指针是受控写入动作，不是读者能选的阅读路径。

**work-package-authorization 有一条指向已消失目录的记录**：`dev/engineering/work-package-authorization.md:18-19` 把"Plan of record"写成 `docs/plans/memo/engineering-baseline/{architecture.md,execution-plan.md}` 并 pin 在 `b97ffdafd…`。该目录今天**不存在**（`test -e` 为假）。这条记录仍是 Owner 授权文本的一部分，但它引用的文档只能靠 commit 取回，见 §12。

**六字段的读取是一条链，不是读一个文件**：`current-authority.json`（两键指针）→ 摘要校验 → `authority-snapshots/<version>.json`（不可变快照）→ 快照内的 `current_contract` 六字段。链上任何一步失败都关闭，不回退（`AGENTS.md:47`）。所以"当前 baseline 是哪一代"没有本地静态答案，只有解析结果；引用 baseline 应给快照版本号（当前快照版本以指针解析结果为准），不要给一个从别处抄来的 SHA 代次。`AGENTS.md` 自己也只引用指针、不保留 SHA 副本（`AGENTS.md:2` 的 `phase-baseline-ref` 注释）。

## 11. 族间分工与阅读索引

按"我要问什么"反查，不要按目录找：

| 问题域 | 主读处 | 近邻参考 |
| --- | --- | --- |
| 对象、字段、交互应该是什么语义 | `docs/design/` 20–30 各篇 + `04-decision-register.md` 的主题行 | `docs/plans/finished/` 四份 20260829（历史基线）、`memo/alpha5-*`（设计正本） |
| 当期该做什么、做到哪一步 | `alpha5-sandbox-first/` 三份入口 | `STATUS.md`（快照）、`PHASE-REPORT`（记录） |
| 蓝图该写哪一代、每个字段什么含义 | `BLUEPRINT-VERSIONS.md` + `blueprint-authoring.md` | `TEAM-PRESETS.md`（行构成）、`trial-team.v5.yaml`（样本） |
| 一个词的含义 / 写法 / 还能不能用 | `glossary.md` / `terminology.md` / `CONVENTIONS.md` | `BLUEPRINT-VERSIONS.md`（版本词） |
| 无人值守怎么执行、冲突怎么裁 | `ROUTER_RULES.md`（§0 优先当期计划） | `PR-DRAFT-FIRST.md`、`REVIEW-WAKE-*.md`（单场景） |
| 测试怎么跑、基线是哪一代 | `TEST_METHODS.md` | `TRIAL-GUIDE.md`（宿主声明）、`TEAM-PRESETS.md`（产物构成） |
| 当前合同六字段是什么 | `current-authority.json` → 快照 | `registry.yaml`（决策）、`current-state.json`（派生） |
| 某条设计为何被否决、被谁取代 | `03-rejected-designs.md` | `01-design-history.md`（时序） |

几条容易混淆的相邻关系，逐条钉死：

1. **memo vs 历史基线**：memo 是"用户已裁决方向、设计未成为运行时权威"（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:3`、`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:7`）；四份 20260829 文档是历史基线 + 证据（`AGENTS.md:43`），不是冲突裁决的高位。两者冲突时按决策日期判最晚者，并回到 `docs/design/04-decision-register.md` 的主题行。
2. **STATUS vs 快照**：STATUS 是快照，快照是文档；六字段权威是另一个东西——`current-authority.json` 指针（`AGENTS.md:47`、`:71`）。
3. **TRIAL-GUIDE vs RELEASE-NOTES**：前者是"怎么装、装出什么"，后者是"这个版本对外说什么"。`docs/TRIAL-GUIDE.md:3` 明写自己不是发布说明；`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:1` 对应的是尚未发生的 0.1.6 发布。
4. **contracts 的两条时间线**：`contracts/` 顶层两份是 P3-T6 结项记录（历史），`contracts/engineering-baseline/` 是稳定 id 的现行分配处。同名目录下两种效力，别整目录贴标签。
5. **doc-ownership vs 权威序**：前者回答"改了某个源文件该读哪些文档"（`dev/engineering/doc-ownership.yaml:1-16` 的语义段），后者回答"两份文档冲突时谁赢"。一个是提示，一个是裁决。
6. **CONVENTIONS vs terminology**：前者判词的生命周期（死/活/待裁决），后者判词的写法（中文名/English/禁用）。`a5sf` 在 CONVENTIONS 里是"dead as a phase label"（`docs/CONVENTIONS.md:34`，2026-12-08 回读），说的是标签死了，不是"这两个字母不许出现在既有世界名里"。

## 12. 已不存在或已退役的路径

这些路径**今天不存在**，或被显式退役；登记它们的唯一理由是：仍有文档在引用它们，读到引用时要知道引用已断。

| 路径 | 曾是什么 | 现状与依据 |
| --- | --- | --- |
| `docs/plans/memo/engineering-baseline/` | E0/E1 设计正本（`architecture.md`、`execution-plan.md`） | 目录不存在（`test -e` 为假）；仍被 `dev/engineering/work-package-authorization.md:18` 引用 |
| `dev/agent-workflow/graph.yaml#current_contract` | 六字段的手工维护执行权威 | 2026-10-25 G2 switchover 移除；退役声明 registry.yaml:12-16，术语 glossary:22 |
| `docs/plans/paused/` 里的 20260829 四份 | 20260829 冻结文档的旧位置 | 2026-10-07 移入 `docs/plans/finished/`（`AGENTS.md:61`、`:64`）；目录现存 4 份 alpha.1 时代文件 |
| `docs/plans/active/alpha5-tool-io-governance/` | Alpha.5 工具 I/O 治理阶段的计划集 | 目录仍在（4 项），已非当期计划（`AGENTS.md:59`），矩阵仍被 glossary 引 |
| `docs/plans/active/unified-baseline-alpha5/` | 统一基线阶段的计划载体 | 目录仍在（`current-implementation-plan.md`），已非当期计划（`AGENTS.md:59`） |
| `docs/plans/memo/unified-baseline-alpha5-20261025/` | 统一基线阶段的设计 memo | 目录仍在，留存为历史（`AGENTS.md:60`）；被 `TRANSITION-PLAN.md` 正文引用 |
| `references/deepseek-harness/` | 冻结 legacy fork 参考树 | 本环境不存在（`AGENTS.md:72` 记 2026-10-03 复核："`references/` 为 gitignored，环境迁移缺口"） |
| legacy `packages/team` | legacy Team 的实现包 | 不存在；`AGENTS.md:75` 禁止把它的源码复制进来 |
| `docs/plans/finished/` 里的 `T12_..._V2_OLD_DSH_PINNED.md` | T12 生产垂直收束计划 | 文件仍在，但文件名自带 `OLD_DSH_PINNED`，其宿主 pin 已过时 |
| `docs/reviews/20261120-1700.txt` 的 base 声明 | 评审时点 base = 文档 `0.2.2-rc.5` | 文件在，时点已过；不是许可也不是当前基线 |

一条判断规则：**"文件还在"不等于"引用还成立"**。上表里有五行是文件仍在但身份已退役（两个 `active/` 目录、一个 memo 目录、T12 计划、reviews 转录），另有两行是路径彻底不存在（`engineering-baseline/` memo、`references/`）。前者给的是"别拿它当当期"，后者给的是"这条引用断了"。本套文档自身（`docs/design/`）不在上表：它是现行目录，职责见 `CANON.md` §6 与 `README.md`。

**12.1 三类断链的处置不同，不能一律当"删掉就好"。**

第一类，路径彻底消失：`docs/plans/memo/engineering-baseline/`、`references/deepseek-harness/`。引用它们的文本只能靠 commit 取回或改指现行文档；`dev/engineering/work-package-authorization.md:18` 是"尚未改指"的现存例子，它 pin 的 `b97ffdafd` 是唯一取回路径。`docs/design/` 不属于这一类——它是 2026-12-08 新建的现行目录，历史文档里对它的引用指向的是当时**尚不存在**的目录，读到时应按现行篇目对位，而不是当成断链。

第二类，文件仍在但身份退役：`alpha5-tool-io-governance/`、`unified-baseline-alpha5/`、`memo/unified-baseline-alpha5-20261025/`、T12 的 `OLD_DSH_PINNED` 计划、`reviews/` 转录。这些可读、可用于追溯，但不能当当期口径，也不能据其宿主 pin 断言代次。

第三类，块被移除但名字仍被解释：`dev/agent-workflow/graph.yaml#current_contract`。这个名字仍出现在 `dev/engineering/registry.yaml:12-16` 与 `docs/glossary.md:22`，出现是为了说明它已退役；把该块加回 `graph.yaml` 会与指针并存并触发 `TWO_CURRENT_AUTHORITY`，正确回滚是 `git revert` switch commit set。

`legacy` 的隔离面比「源码不复制」更宽一层：旧 `@deepseek-ai/dsh-team*` 包同样不得 import。
复制与 import 都是 authority 回流；任一条被放宽，legacy Team 词汇就重新成为现行对象模型的输入。
（`docs/migration/reuse-map.md:155`）

## 13. `docs/` 顶层其余操作指南（不在必覆盖清单内）

`docs/` 顶层的设计类文档不止前述各族。以下 14 份同属制度或操作文档，一并登记；它们不在任何强制清单上，状态行取各自首行标题。

| 路径 | 性质 | 唯一职责 | 状态 | 取代关系 |
| --- | --- | --- | --- | --- |
| `docs/AGENTS.md` | 指南 | 文档管理体系的唯一标准正文：分层归属、写作规则、词数预算、反垃圾清单 | 现行（:1） | 未被取代；机器面 `pnpm run docs:check`，扫描范围见 `scripts/doc-standard.scope.json` |
| `docs/architecture.md` | 指南 | 有序地图：包组合、运行生命周期、宿主 seam、扩展点；改 `packages/` 前先读。中文正文，`architecture.en.md` 为英文对侧（双语对，配对记录 `architecture.i18n.yaml`） | 现行（:1） | 未被取代；只画结构与入口，不写类型定义（→ `docs/subsystems/`）与裁决理由（→ `docs/design/`） |
| `docs/architecture.en.md` | 指南 | 上一条的英文对侧，结构镜像中文版 | 现行（:1） | 与 `architecture.md` 成对；改一侧必须同改另一侧并重录配对 |
| `docs/BRANCHING.md` | 指南 | git 分支与发布管理：哪条线承载哪种提交 | 现行（:1） | 未被取代；与 AGENTS 红线同源 |
| `docs/RELEASE.md` | 指南 | 发布流程（EB4-C）：候选、门禁、收据 | 现行（:1） | 未被取代 |
| `docs/RECOVERY.md` | 指南 | 恢复流程（EB4-C）：失败后回到可用态 | 现行（:1） | 未被取代 |
| `docs/INSTALL.md` | 指南 | 在独立 DSH 实例上安装并挂载本插件 | 现行（:1） | 未被取代；与冷启动篇分工不同 |
| `docs/INSTALL-COLD-START.md` | 指南 | 冷启动三段：install / build / verify（EB4-C） | 现行（:1） | 未被取代 |
| `docs/DEV-LIVE-OPERATOR-GUIDE.md` | 指南 | DEV-LIVE 面的真机开发环路：谁拥有、怎么跑 | 现行（:1） | 未被取代 |
| `docs/DIAGNOSIS-CALL-CHAIN.md` | 指南 | 调用链诊断（EB4-B）：从症状定位到环节 | 现行（:1） | 未被取代 |
| `docs/PARALLEL-INTEGRATION.md` | 指南 | 并行族贡献与短事务集成（EB4-E） | 现行（:1） | 未被取代 |
| `docs/PREVIEW-STOP-SEMANTICS.md` | 阶段设计 | Preview 的 Stop 语义（PD-34 / MEMBER-STOP） | 现行（:1） | 未被取代；债务编号见 PD 登记 |
| `docs/alpha2-capability-completion-code-review.md` | 记录 | Alpha.2 能力完成轮的代码审查与核查记录 | 历史（:1） | 被 Alpha.4 权限治理取代 |
| `.agents/skills/team-leader-operations/SKILL.md` | 指南 | 以 Leader 身份操作团队工具的技能：委派、收集、审批、归档 | 现行（技能目录） | 未被取代；与蓝图编写技能分工 |

这批文件与 §6–§9 的族有重叠但不同层。带 `(EB4-x)` 标题编号的五份（`docs/RELEASE.md:1`、`docs/RECOVERY.md:1`、`docs/INSTALL-COLD-START.md:1`、`docs/DIAGNOSIS-CALL-CHAIN.md:1`、`docs/PARALLEL-INTEGRATION.md:1`）是同一批工程基础设施文档，回答"流程怎么走"。

两份安装文档的重叠需要点明：`docs/INSTALL.md:1` 的范围是"在独立 DSH 实例上安装挂载"，`docs/INSTALL-COLD-START.md:1` 的范围是冷启动的 install / build / verify 三段。标题分工不同，本目录不判定两者在具体步骤上谁优先；遇到冲突以 `docs/TEST_METHODS.md` 的基线约束与当期计划为准。

`docs/PREVIEW-STOP-SEMANTICS.md` 是这批里唯一的阶段设计（`docs/PREVIEW-STOP-SEMANTICS.md:1` 标 PD-34 / MEMBER-STOP），性质上与 §4 的产品债登记相连：它定义 Stop 的语义，债的编号与状态在 `PRODUCT-DEBT-REGISTER.md`。

## 14. 证据边界

- **未逐份读正文的部分**：§2 的 52 份历史计划只核对了文件名与所在目录（`ls docs/plans/finished/`），其中抽样读过首部的只有 `PR21_work_completion_wakeup_fix_guide.md`、`TEAM_D1-D6_REPAIR_PLAN.md` 与带 `OLD_DSH_PINNED` 的那份 T12 计划三份，其余未开卷；按代际给的一句话性质是**文件名 + 代际推断**，不是对内容的复核。以此对某份历史指南下"它讲了什么"的结论会有偏差。
- **目录条目不逐份读**：`docs/plans/active/alpha5-sandbox-first/` 的 18 份都读了首部状态行，正文只读了 `current-implementation-plan.md` 之外的部分片段；`PRODUCT-DEBT-REGISTER.md`（1384 行）、`TOOL-ACCEPTANCE-MATRIX.md`（1257 行）、`RELEASE-NOTES-0.1.6.md`（1114 行）的条目细节未核，故表中不给 PD 编号、不给工具等级、不给发布结论。
- **`dev/engineering/` 的边界**：`registry.yaml` 只读前 20 行、`doc-ownership.yaml` 只读前 18 行、`work-package-authorization.md` 只读第 14–24 行、`vocabulary-baseline.json` 只读首 300 字节；`registry.schema.json`、`authority-snapshot.schema.json`、`candidates/`、`tool-obligations/` 只由 `ls` 确认存在，未读内容。表中它们的"唯一职责"取自文件名与 `AGENTS.md:47` 的总述，未逐条验证 schema 的约束力。
- **快照内容只核了键名**：读过当前快照 JSON 的九个键名与 `current-authority.json` 的两个键值，**没有**核对 `content_digest` 与快照内容是否真的匹配（那要跑 `scripts/current-authority.mjs`，本轮未跑）；六字段的具体值未抄录，因为本目录不复述合同内容。
- **§13 的 11 份只读了标题行**：`docs/BRANCHING.md`（33 行）、`docs/RELEASE.md`（97 行）、`docs/RECOVERY.md`（91 行）、`docs/INSTALL.md`（650 行）、`docs/INSTALL-COLD-START.md`（190 行）、`docs/DEV-LIVE-OPERATOR-GUIDE.md`（120 行）、`docs/DIAGNOSIS-CALL-CHAIN.md`（148 行）、`docs/PARALLEL-INTEGRATION.md`（304 行）、`docs/PREVIEW-STOP-SEMANTICS.md`（137 行）、`docs/alpha2-capability-completion-code-review.md`（301 行）、`.agents/skills/team-leader-operations/SKILL.md`（292 行）。表中"唯一职责"取自首行标题，未读正文，也未核对它们与 §8 各篇是否有重复条款；两份安装文档的重叠未逐步骤比对。
- **未运行任何门禁、构建或测试**；本目录自身与 `docs/design/` 各篇的相对链接由集成轮运行 `node scripts/doc-checks.mjs` 核验，不在本卷作者的复核范围内。§11 的分工表是阅读辅助，不是裁决账本；每主题的当前裁决以 `docs/design/04-decision-register.md` 为准，脚本层由谁强制执行（`docs:probe`、`docs:sync`、`ci-pr-gate` 等）未逐条核对。
- **已知的行号漂移**：`docs/BLUEPRINT-VERSIONS.md:37-38` 的 `validate.ts` 行号三处都已漂移（`packages/domain/blueprint/src/validate.ts` 的 `:1691`/`:1356`/`:1344` 对源码 `:1776`/`:1357`/`:1345`，偏移 85/1/1，详见 §6）；其余引用按 2026-12-08 回读核对，若仓库继续前进会再次漂移。
- **两处刻意不下结论**：`TEAM-PRESETS.md` 的 `0.2.2-rc.5` 与 `TEST_METHODS.md` 的 `0.2.0-rc.2` 只登记为"不同用途的两代"，未判定两者是否可以统一到一代；`docs/plans/memo/alpha5-sandbox-first-20261101/` 的"5 份设计正本 + 3 份历史记录"是按 `AGENTS.md:60` 的点名与 `ls` 的 8 个条目对照得出，未逐份判定三份历史记录是否有任何条款仍被引用。

---

## 附录：自查补入的裁决（2026-12-09）

本篇正文没有为下列在册裁决单设一节；为避免「`04-decision-register.md` 有、正文无」，按台账逐条补入，每条给裁决句与原出处，取代关系的完整记录仍在 `04` 的对应行。

- **T11 #18**（2026-10-30，工程治理）：`TOOL-CAPABILITY-MATRIX-9b2.md` 与 `ALPHA5-EFFECTIVE-BACKLOG.md` 的正文是生成器的输入而非产物，按三步仪式维护（`docs/plans/active/alpha5-tool-io-governance/ALPHA5-EFFECTIVE-BACKLOG.md:60`，EF-05）。
- **T12 #11**（2026-08-29，owner）：新仓库自己拥有 Architecture / UI baseline 的 copy-or-link、Development plan、Blueprint schema docs、Remote API docs、operator guide、migration guide、release compatibility matrix；DSH upstream 不再因 Team feature 修改 config catalog / module graph / persistence catalog（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:31-48`）。
- **T12 #21**（2026-10-07，owner）：`docs/plans/` 纳入 git 跟踪（`finished` / `paused` / `issue-fix` / `third-party` 一并纳管），已完成计划移入 `finished/`；`.gitignore` 只保留 `*:Zone.Identifier`（`dev/agent-workflow/SESSION_ROUTER_LOG.md:5145`、`:5153`）。
