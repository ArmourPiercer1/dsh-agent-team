# 文档体系复刻与产品设计重建计划（R232 起）

> 状态：active。本计划是执行层，受 `docs/design/` 约束；它不产出设计裁决，只产出文档体系、迁移动作与产品裁决的重建产物。

## 1. 目标与不可颠倒的顺序

三件事，先后有依赖，不能交换：

1. **系统整理历史文档架构**：对 `docs/`、`docs/plans/**`、`.agents/notes/**`、`dev/agent-workflow/**`、`dev/engineering/**` 的全部历史文档做可核查清单 —— 每个文件给「路径 / 行数 / 决策日期 / 文档类型 / 主题 / 它做出的产品决定 / 当前状态 / 取代关系」。
2. **在本工作区 1:1 复刻 DeepSeek Harness 的文档管理体系**：分层归属、`docs/AGENTS.md` 标准、写作规则、词数预算、门禁脚本（`pnpm docs:check`）、双语配对、归档封存；并按该体系彻底清理 `docs/`。
3. **按盘点从历史文档中重建产品设计**：每个主题给出「当前裁决 + 出处 + 被取代的历史版本」，写进 `docs/design/`（唯一权威设计集）；不是把权威"搬迁"到某个目录，而是把历史里做过的裁决重新读出来、判谁更晚、写清被否掉的版本。

第 3 步是真正的交付物；第 2 步是它的骨架，第 1 步是它的证据。本轮（R232）只做第 1、2 步并让门禁全绿，第 3 步按主题在后续轮次推进。**判断第 3 步是否成功的口径只有一个**：对任意一个产品主题，能从 `docs/design/` 得到一条陈述句裁决、它的出处（`path:line` 或轮次／PR）、以及此前被取代的版本及其理由。做不到三件套 = 没重建。

## 2. DSH↔本仓 1:1 对照表

复刻对象 = `/home/armourpiercer/deepseek-harness` 的文档管理体系。逐项对照与"本仓做不到时的替代"：

| DSH 机制 | 本仓落点 | 状态 |
| --- | --- | --- |
| 根 `AGENTS.md`（常设命令，≤2080 词） | 根 `AGENTS.md` | 本轮只在其中加「文档标准」三行指向 `docs/AGENTS.md` 与 `pnpm docs:check`；**不做根拆分**（见 §4 步骤 1） |
| 子树 `AGENTS.md`（`docs/`、`.agents/notes/`） | `docs/AGENTS.md`（本次新建）、`.agents/notes/` 已有前置元数据机检 | 已落地 |
| 文档标准正文 | `docs/AGENTS.md`：分层归属表、tutorial/reference、写作规则、预算、反垃圾清单、仓库引用 | 已落地 |
| `architecture.md`（有序地图） | `docs/architecture.md` + `docs/architecture.en.md`（双语对） | 已落地 |
| `docs/subsystems/`（一子系统一页 reference） | 目标位置相同；当前等价物是 `docs/design/20–30` 与包 README | 未迁移，占位在步骤 2 |
| 决策记录 `.agents/notes/{proposed,implemented,rejected,archived}` | 同名同构，已有 6 份记录 + 前置元数据机检 | 已合规 |
| `docs/defensive-patterns/` | 已建：README + 通用缺陷类页 + 账本投影域页 + 文档门禁域页 | 首三页已迁移，其余域按步骤 3 继续 |
| `docs/postmortem/` | 已建：README（收口范围与结构）+ 事故首篇 2026-09-27 投影读取侧 | 首篇已迁移，其余等价物（`docs/plans/issue-fix/**` 的复盘）按步骤 4 继续 |
| `docs/cookbook/` | 待建；当前等价物是 `docs/INSTALL*.md`、`TRIAL-GUIDE.md` 的操作段 | 未迁移，步骤 5 |
| `docs/persistence-changes/` | 待建；当前等价物是 `docs/migration/**` 与 `docs/design/28` | 未迁移，步骤 6 |
| `docs/upgrade-guide/` | 待建；当前等价物是 `docs/RELEASE.md`、宿主升级轮的升级计划 | 未迁移，步骤 6 |
| `docs/user/`（双语对） | `docs/user/index.md` + `index.en.md` | 已落地（索引层） |
| `docs/i18n/`（配对契约） | `docs/i18n/README.md`、`translation-rules.md`、`style-samples.md` | 已落地 |
| 词数预算 `doc-budgets.manifest.json` | `scripts/doc-budgets.manifest.json` + `verify-doc-budgets.mjs` | 已落地 |
| `verify-md-wrap` / `verify-md-links` / `verify-doc-refs` | 同名 `.mjs`，共享 `scripts/doc-standard.scope.json` | 已落地 |
| `verify-translation-pairing` | `scripts/verify-translation-pairing.mjs` + `translation-pairing.manifest.json` | 已落地 |
| 门禁汇总（DSH 用 `run-gates.ts` 的 `doc-quick`/`doc-sync`/`i18n`） | 本仓无 `run-gates` 通用框架，用 `pnpm docs:check` 串六条脚本 + 已有 `docs:probe`/`docs:controls` | 已落地（形态不同，能力等价） |
| `doc-typecheck`（围栏 ts 块必须编译） | 未复刻；本仓文档几乎不含 ts 示例，且已有 `typecheck` 覆盖源码 | 缺口，见 §5 |
| 文档站与站点片段门禁（`docs:build`、`verify-doc-site-fragments`、`project-doc-site`） | **不适用**：本仓不发布文档站 | 已声明不适用 |
| `gen-doc-graphs` / `verify-doc-graphs` | **不适用**：无模块图与依赖图页面 | 已声明不适用 |
| 文档写作技能 `dsh-doc-writing` / `dsh-prose-standard` | 未复刻；本仓 `.agents/skills/` 现只有两个团队技能 | 缺口，见 §5 |
| 归档封存门禁（`docs/plans/finished/**` 只追加的机器判定） | 未复刻；当前靠 `docs/ROUTER_RULES.md` 的纪律条款 | 缺口，见 §5 |
| 双语上的术语表 `i18n/terminology.md` | 本仓等价物 = `docs/terminology.md` + `docs/glossary.md`（已存在，未纳入 `docs/i18n/`） | 待归位 |

## 3. 历史文档架构盘点（方法）

盘点不是"列目录"，而是把每份文件还原成一次或多次决策。对每个文件记录：`path`、`lines`、`last_commit_date`（决策日期的最佳可得代理）、`kind`（finished／active／memo／issue-fix／design／snapshot／log／evidence／reference）、`topics`、`decisions`（它真正做出的产品决定，≤5 条陈述句）、`status`（current-authority-in-effect／historical-evidence／open-question／status-snapshot／superseded／execution-log）、`supersedes` / `superseded_by`。

盘点分两条线并行，产物存 `.artifacts/doc-standard/inventory/`：

- `plans.json` / `plans.md` — `docs/plans/**`（≈230 份）。
- `rest.json` / `rest.md` — 其余全部：`docs/*.md` 20 份、`docs/design/**` 23 份、`docs/contracts/**`、`docs/migration/**`、`docs/ideas/**`、`docs/issues/**`、`docs/repairs/**`、`docs/runbooks/**`、`docs/trial/**`、`.agents/notes/**`、根 `README.md` 与 `AGENTS.md`。

**已发现的权威冲突（每条都要在 `docs/design/` 有落点，未裁定的登记 OPEN）：**

表里的编号就是证据文件的编号（`.artifacts/doc-standard/inventory/rest.md` §(c)），不另立一套——**引用冲突时必须用同一个号，否则两处说法谁也追不回去**。

| # | 主题 | 冲突双方 | 处理 |
| --- | --- | --- | --- |
| C1 | 蓝图版本表归属 | `docs/BLUEPRINT-VERSIONS.md:3`（2026-12-03 自称 single source of truth）与 `docs/TRIAL-GUIDE.md:657`／`:995`（2026-12-09 仍称唯一权威 = 该文件）vs `docs/design/21` 篇首＋`design/02` §6（2026-12-09 版本治理归 `02`） | 两处都自称权威、且 `BLUEPRINT-VERSIONS` 从未被显式取代 ⇒ 同日不可判定，载体兜底仍打平 ⇒ **OPEN**，`04` §3 需补一行。清理时按「保留为唯一版本表 + 两侧加指针」处置，不选边 |
| C2 | `ROUTER_RULES.md` 自我否证 | 同文件 `:9`（2026-12-09：权威设计集 = `docs/design/`）vs 同文件 `:154`／`:167`／`:181`（仍要求审查 brief 附"四份冻结文档"、冲突时不得执行）；与 `AGENTS.md:43` 直接相反 | 同一份文件内部未改完 ⇒ 改 `ROUTER_RULES.md` 三处（执行协议层，属 owner 裁决面，本轮只登记不擅改） |
| C3 | 「编排状态唯一来源」 | `docs/STATUS.md:569-570` 与 `AGENTS.md:89` 说 `graph.yaml`；`AGENTS.md:67` 说合同六字段唯一权威 = `current-authority.json`；`design/00` §4.7 记 `current_contract` 已于 2026-10-25 退役 | 主题不同（编排状态 vs 合同六字段）⇒ 在 `design/00` 写清两句话各自的域，避免"同一事实两个唯一权威" |
| C4 | 分支／发布纪律 | `docs/BRANCHING.md:3-8`（2026-10-19，基线停在 `0.1.0-rc.1`／`0.1.1-alpha.2`）vs `design/12` §1（2026-12-09，接管分支纪律但未点名 BRANCHING） | `BRANCHING.md` 未标 superseded ⇒ 补取代记录并归档；这是清理时的头号候选 |
| C5 | 蓝图版本常量 | `docs/blueprint-authoring.md:195`（`SUPPORTED = [3,4]`）vs `docs/design/21`（运行时已 `[3,4,5]`） | `04` §3 #3 已自认判不了 ⇒ **OPEN 保持**，禁止自行选边 |
| C6 | 术语正名 | `docs/glossary.md:3` + `docs/terminology.md:6`（2026-12-09，第 4 列由 `scripts/doc-checks.mjs` 机读）vs `docs/design/CANON.md` §3（同日，「写错即缺陷」） | 同日、同题、互不引用，兜底仍打平 ⇒ **OPEN**，`04` §3 未登记需补；且机器面只执行 `terminology.md` 第 4 列，`CANON` §3 无执行器 ⇒ 效力不对称需写明 |
| C7 | contracts v1 冻结 | `docs/contracts/freeze-confirmation.md:3-4`（P3-T6 一次性冻结确认）vs `design/00` §5.6（第 230 轮新建的冻结/变更程序正本） | 程序已归 `00`，确认书降为证据但无 superseded 标注 ⇒ 加标注后归档 |
| C8 | 试跑版本 `.50` vs `.48` | `docs/TRIAL-GUIDE.md:1`（2026-12-09，标题里的候选版本号末位为 `.50`）vs `docs/trial/TRIAL-REPORT.md:1`（2026-12-08，末位为 `.48`） | 非同一主题（指南 vs 报告快照），但「当前候选测过什么」无单一口径 ⇒ 在 `design/12` 写明"测过的版本"唯一来源，报告补一句"不覆盖 .49/.50" |
| C9 | `CORE PATCH BUDGET = 0` 仍活 | `README.md`／`AGENTS.md` 已按 2026-12-09 裁决改写为 R1–R3 并自述该口号不成立，但 `docs/contracts/g3-report.md:238`、`docs/repairs/team-projection-recovery-20260927.md:4` 仍以口号为断言 | 历史层只追加 ⇒ 不改正文，在 `design/10` §2 里作为被取代版本登记；两处补 dated superseded 注 |
| C10 | `AGENTS.md` 自身滞后 | `AGENTS.md:3` 的 `phase-identity: alpha5-sandbox-first` 与同文 §当前阶段的自述「指针仍指向 alpha5、事实开发线已到 trial 线」并存 | 不是两处冲突而是自我披露；但任何自动读者把它当事实就会读错阶段 ⇒ 在指针切换那一步一并修，或在注记里写明不可机读 |
| C11 | 模块级删除豁免族级谓词（未决） | 同日 2026-11-21：UTE 阶段的 `RETIREMENT.md` 与 `RELEASE-REQUEST` 判「8 族 0/8 满足 `RetireAllowed`、31 处 blocking semantic 未签」vs `03-RETIRE-KEEP.md` 冻结删除 146 文件 / 36,522 行 | 同日打平 ⇒ **OPEN**，必须 owner 裁定「模块级删除是否豁免族级谓词」；重建时**不得替 owner 选边**，只能把两侧原文并列 |

**从 docs 无法复原的主题（= 第 3 步的硬骨头，必须先补正文再谈重建完成）：**

- **model-routing**：只有"钉死路由已废止（2026-10-07）+ harness 指派"的否定式，没有一条陈述句说现在按什么办；`04` T12 #19 只有一行。它是 `docs/plans/**` 里**最小的决策簇（7 条）**且**无设计卷承载**。
- **build-tooling**：`docs/design/` 零承载；工具链事实只在 `INSTALL*`／`RELEASE`／`CONVENTIONS`，且 `STATUS` 自述环境侧仍红。
- **blueprint-language 的版本常量**：见 C5。
- **delivery-release 的"当前 trial 测过哪一版"**：见 C8。
- **`docs/plans/**` 里 10 条「无承载裁决」**：`plans.md` §4 逐条给了 path＋日期＋一句话，其中 6 条在设计集里关键词零命中（`RetireAllowed`／blocking semantic／`ToolsService`／Agent State／Home 命名空间／模型路由评审），2 条部分承载但否决理由只存在于 memo，2 条是"载体存在、裁决不存在"。
- **取代关系本身不闭合**：`plans.md` 数出 12 条取代链（≥2 节点）、**3 条未闭合**，其中 1 条是"实质取代但无逐字语句"（U6 中心装配架构 → 同一阶段的 `05` 号决策 memo）——**这一条正是「沉默不是废止」的活样本**：它按事实被取代了，但没有任何一句显式取代声明，所以按现行规则只能记 `historical-evidence`，不能记 `superseded`。

## 4. 迁移台账（清理 `docs/` 的七个步骤）

每一步都是"源 → 目标 + 同一次改动里把该文件从 `scripts/doc-standard.scope.json` 的 `legacy` 挪进 `include`（必要时登记预算）"，并且**历史层只加标注、不改写正文**：`docs/plans/finished/**`、`docs/plans/memo/**`、`dev/agent-workflow/evidence/**`、`SESSION_ROUTER_LOG.md`、`docs/STATUS.md` 的 dated 行都是只追加。

1. **根拆分**：根 `AGENTS.md` 的「文档权威序」全文迁到 `docs/design/00-authority-and-generations.md`（该卷已拥有权威序／冲突程序／代际／冻结边界，且现在反向引用 `AGENTS.md:27`），根里只留三行常设命令 + 链接；同步改 `design/00` 里的 `AGENTS.md:27` 锚点；根 `README.md` 重写为中文正文 + `README.en.md`，并把这一对纳入配对范围。前置：`design/00` 的锚点重定向必须先做，否则断链。**本轮未做**，原因：动根文件会同时动引用它的 20+ 处 `path:line`，必须与第 3 步的裁决重写一起做才不产生二次漂移。
2. **`docs/subsystems/`**：把 `docs/design/20–30` 里"类型定义 + 语义 + 生成的 API"部分按包归位到 `docs/subsystems/<subsystem>.md`，`design/20–30` 只保留裁决与理由并链接过去；新增各文件预算。
3. **`docs/defensive-patterns/`**：从 `.agents/skills/`、`docs/design/11`、审查结论里抽出"评审中强制执行的规则"，按产物分页。
4. **`docs/postmortem/`**：把 `docs/plans/issue-fix/**` 里含根因与时间线的复盘迁入，原文件保留为历史并标注指向。
5. **`docs/cookbook/`**：把 `INSTALL.md`／`INSTALL-COLD-START.md`／`TRIAL-GUIDE.md`／`blueprint-authoring.md` 的操作段拆成带编号验证步骤的 how-to，设计理由仍留 `docs/design/`。
6. **`docs/persistence-changes/` 与 `docs/upgrade-guide/`**：`docs/migration/**` 的格式史与 `RELEASE.md`／宿主升级计划按 DSH 的两层拆分。
7. **`docs/STATUS.md`、`docs/ideas/**`、`docs/issues/**`、`docs/trial/**` 三处收口**：状态快照保持 living 但只留最近 N 个 dated 行（更早的进 `docs/plans/finished/status-archive/`）；`ideas/` 并入 `.agents/notes/proposed/`；`issues/` 并入 `docs/postmortem/` 或 `issue-fix/`。

七个步骤之外，`docs/` 顶层还有 20 个平铺文件，逐一给去向：`ROUTER_RULES.md`／`TEST_METHODS.md` 留原处（执行协议层）；`CONVENTIONS.md` 的规范词汇并入 `docs/i18n/terminology.md`，临时标记规则并入 `defensive-patterns/`；`BLUEPRINT-VERSIONS.md` 按 C1 裁决归 `design/02`；`TRIAL-*.md`、`TEAM-PRESETS.md`、`PREVIEW-STOP-SEMANTICS.md`、`RECOVERY.md`、`DEV-LIVE-OPERATOR-GUIDE.md` 归 `docs/user/`；`PARALLEL-INTEGRATION.md`、`BRANCHING.md`、`RELEASE.md` 归 `upgrade-guide/` 与 `design/12`。

## 5. 本轮已落地与缺口

**已落地（可复核）**：`docs/AGENTS.md`（1996/2100）、`docs/architecture.md`（1006/2200）+ `.en.md`（760/1200）、`docs/user/index.md`（496/700）+ `.en.md`（371/600）、`docs/i18n/`（README + translation-rules + style-samples）、六条门禁脚本 + 两个清单 + `tests/doc-standard/` 自测、`pnpm docs:check`、根 `AGENTS.md` 的「文档标准」三行。

**前几轮修掉的历史债**：README 6 处硬换行已合并；13 处源码注释里指向 `docs/plans/active/**` 的失效引用改指 `finished/**`；2 处不存在的路径引用改为不冒充本仓路径的表述。

**缺口（有意不做，不做不等于忘了）**：

- `doc-typecheck`：本仓文档不含 `ts` 示例，先不引入；等 `docs/subsystems/` 开始粘贴类型声明时必须补，否则粘贴会漂移。
- 文档写作技能（DSH 的 `dsh-doc-writing`／`dsh-prose-standard`）：本仓 `.agents/skills/` 未复刻；反垃圾清单暂由 `docs/AGENTS.md` §反垃圾清单 承载，人读执行。
- 归档封存门禁：`docs/plans/finished/**` 的"只追加"目前靠纪律与评审，无机器判定；补 `verify-archive-seal.mjs` 时须先建立每个归档文件的 content digest 基线。
- `docs/*.md` 仍整体留在 `legacy`（20 份平铺文件），迁移完成前它们不受分层规则约束；这是**已知的、被声明的例外**，不是遗漏。
- 根拆分与 `README` 双语对按 §4 步骤 1 的依赖推迟。

## 6. 产品设计重建（下一阶段的方法）

对每个主题（如"审批 ask 的语义"、"成员工具集"、"蓝图版本治理"）执行四步，产物直接写进 `docs/design/` 对应卷的对应小节：

1. **取全部候选证据**：从盘点里筛出所有做过该主题决定的行（`decisions` 命中 + `topics` 命中），含计划、memo、issue-fix、执行日志、ADR、PR。
2. **排序前先验日期来源**：`docs/plans/finished/**` 58 份与 `docs/plans/paused/**` 4 份的 `last_commit_date` **全是 2026-10-07 归档移动日，不是撰写日**——拿它排序会得出错误的先后。定序必须用「文件内 dated banner / 执行日志的裁决日期 / 显式 `superseded_by` 边」三者最早可判定者；已知 1 例日期倒挂（`active/unified-baseline-alpha5/current-implementation-plan.md` 的文件日期晚于取代它的 `execution-plan.md`，依据是执行日志裁决而非文件日期）。
3. **排序**：按决策日期；同日按 `AGENTS.md` §文档权威序 的载体兜底；判不了的登记 OPEN 并升级 owner，**禁止按实现便利选一份**。
4. **落三件套**：当前裁决（一条陈述句，无"可能／建议／待定"）／出处（`path:line` 或轮次・PR）／被取代的历史版本（此前各版本 + 当时结论 + 被否掉的理由 + 取代它的那条更晚决策）。
5. **闭环**：在 `04-decision-register.md` 登记行；旧处加 superseded 标注并指向新裁决；跑 `pnpm docs:check`。

主题清单先取 §3 的 C1–C8 与"无法复原的四个主题"，再按 `docs/design/20–30` 的卷序补完 `04` §4 自认只在 PR／日志里的那批裁决。

## 7. 验收判据

- `pnpm run docs:check` 全绿（六条腿：`verify-md-wrap`、`verify-md-links`、`verify-doc-refs`、`verify-design-anchors`、`verify-doc-budgets`、`verify-translation-pairing`），`node --test tests/doc-standard/*.test.mjs` 全绿。
- `scripts/doc-standard.scope.json` 的 `include` 覆盖本轮新增的全部文件；`legacy` 里剩下的每一条都有 §4 的去向。
- 盘点产物 `plans.json`／`rest.json` 覆盖 `docs/` 与 `.agents/notes/` 的每个文件（计数对得上 `git ls-files`）。
- 产品重建的验收不看结构，只看三件套：任取一个主题，`docs/design/` 里能读出唯一一条当前裁决、它的出处、以及被取代的版本与理由。


## 8. 产品重建补录（2026-12-10）

本轮按「最近一次决策为准」重扫五类历史（试用指南、0.1.6 发布说明、产品债务登记册、平铺功能指南、alpha.1 权限设计），把 36 条「历史已裁、设计集无陈述句」的裁决补进 12 卷的 2026-12-10 附录，并改正 1 条与 2026-11-12 复测相反的旧口径（`docs/design/26-lifecycle-and-control.md:255`）。`04` 不加行（会连锁改动计数），每条落在所在卷附录，三件套齐全；36 条候选均先回读历史出处再写入，其中「六层权限阶梯」按两面读法处理而非直接判矛盾。
