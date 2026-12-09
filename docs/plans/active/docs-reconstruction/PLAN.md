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
| `docs/defensive-patterns/` | 待建；当前等价物是审查结论与 `.agents/skills/` 内的判断标准 | 未迁移，步骤 3 |
| `docs/postmortem/` | 待建；当前等价物是 `docs/plans/issue-fix/**` 的复盘 | 未迁移，步骤 4 |
| `docs/cookbook/` | 待建；当前等价物是 `docs/INSTALL*.md`、`TRIAL-GUIDE.md` 的操作段 | 未迁移，步骤 5 |
| `docs/persistence-changes/` | 待建；当前等价物是 `docs/migration/**` 与 `docs/design/28` | 未迁移，步骤 6 |
| `docs/upgrade-guide/` | 待建；当前等价物是 `docs/RELEASE.md`、宿主升级轮的升级计划 | 未迁移，步骤 6 |
| `docs/user/`（双语对） | `docs/user/index.md` + `index.en.md` | 已落地（索引层） |
| `docs/i18n/`（配对契约） | `docs/i18n/README.md`、`translation-rules.md`、`style-samples.md` | 已落地 |
| 词数预算 `doc-budgets.manifest.json` | `scripts/doc-budgets.manifest.json` + `verify-doc-budgets.mjs` | 已落地 |
| `verify-md-wrap` / `verify-md-links` / `verify-doc-refs` | 同名 `.mjs`，共享 `scripts/doc-standard.scope.json` | 已落地 |
| `verify-translation-pairing` | `scripts/verify-translation-pairing.mjs` + `translation-pairing.manifest.json` | 已落地 |
| 门禁汇总（DSH 用 `run-gates.ts` 的 `doc-quick`/`doc-sync`/`i18n`） | 本仓无 `run-gates` 通用框架，用 `pnpm docs:check` 串五条脚本 + 已有 `docs:probe`/`docs:controls` | 已落地（形态不同，能力等价） |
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

| # | 主题 | 冲突双方 | 处理 |
| --- | --- | --- | --- |
| C1 | 蓝图版本表归属 | `docs/BLUEPRINT-VERSIONS.md`（2026-12-03 自称 single source of truth）与 `docs/TRIAL-GUIDE.md`（2026-12-09 仍称唯一权威 = 该文件）vs `docs/design/21` 篇首＋`design/02` §6（2026-12-09 版本治理归 `02`） | 三方均无取代声明 ⇒ 按日期判 `design/02` 更晚者胜，但需补一条显式取代记录并把旧处标 superseded；登记 OPEN 直到写入 `04` |
| C2 | `ROUTER_RULES.md` 自我否证 | 同文件 2026-12-09 改写句（权威设计集 = `docs/design/`）vs 同文件 `:154`/`:181` 仍要求审查 brief 附"四份冻结文档"且冲突时不得执行 | 与 `AGENTS.md:43` 直接相反 ⇒ 改 `ROUTER_RULES.md` 两处（执行协议层，属 owner 裁决面，本轮只登记不擅改） |
| C3 | 「编排状态唯一来源」 | `docs/STATUS.md` 与 `AGENTS.md:89` 说 `graph.yaml`；`AGENTS.md:67` 说合同六字段唯一权威 = `current-authority.json`；`design/00` §4.7 记 `current_contract` 已退役 | 主题不同（编排状态 vs 合同六字段）⇒ 在 `design/00` 写清两句话各自的域，避免"同一事实两个唯一权威" |
| C4 | 分支／发布纪律 | `docs/BRANCHING.md`（2026-10-19，基线停在 `0.1.0-rc.1`）vs `design/12` §1（2026-12-09） | `design/12` 未点名 BRANCHING ⇒ 补取代记录（`design/12` 的章节 + `BRANCHING.md` 头部 superseded 注） |
| C5 | 术语正名 | `docs/glossary.md` + `docs/terminology.md`（2026-12-09，第 4 列由 `scripts/doc-checks.mjs` 机读）vs `docs/design/CANON.md` §3（同日） | 同日打平 ⇒ 按 `AGENTS.md:33` 载体兜底仍打平 ⇒ **OPEN**，`04` §3 未登记，需补 |
| C6 | 版本常量 `[3,4]` vs `[3,4,5]` | `docs/blueprint-authoring.md:195` vs 运行时 | `04` §3 #3 已自认判不了 ⇒ OPEN 保持 |
| C7 | 试跑版本 `.50` vs `.48` | `docs/TRIAL-GUIDE.md` vs `docs/TRIAL-REPORT.md` | 非同一主题（指南 vs 报告快照）⇒ 在 `design/12` 写明"测过的版本"唯一来源 |
| C8 | `CORE PATCH BUDGET = 0` 仍活 | `AGENTS.md` 顶部已按 2026-12-09 裁决改写为 R1–R3，但 `docs/plans/finished/g3-report*`、`docs/repairs/**` 仍以口号为断言 | 历史层只追加 ⇒ 不改正文，在 `design/10` §2 里作为被取代版本登记 |

**从 docs 无法复原的主题（= 第 3 步的硬骨头，必须先补正文再谈重建完成）：**

- **model-routing**：只有"钉死路由已废止（2026-10-07）+ harness 指派"的否定式，没有一条陈述句说现在按什么办；`04` T12 #19 只有一行。
- **build-tooling**：`docs/design/` 零承载；工具链事实只在 `INSTALL*`／`RELEASE`／`CONVENTIONS`，且 `STATUS` 自述环境侧仍红。
- **blueprint-language 的版本常量**：见 C6。
- **delivery-release 的"当前 trial 测过哪一版"**：见 C7。
- **`04` §4 自认有一批裁决只在 PR 与执行日志里，docs 无正文承载**（条数未在篇首给出，需逐条复算）。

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

**已落地（可复核）**：`docs/AGENTS.md`（1996/2100）、`docs/architecture.md`（1006/2200）+ `.en.md`（760/1200）、`docs/user/index.md`（496/700）+ `.en.md`（371/600）、`docs/i18n/`（README + translation-rules + style-samples）、五条门禁脚本 + 两个清单 + `tests/doc-standard/` 自测、`pnpm docs:check`、根 `AGENTS.md` 的「文档标准」三行。

**本轮同时修掉的历史债**：README 的 6 处硬换行段落已按"一段一物理行"合并；13 处源码注释把已归档计划仍写成 `docs/plans/active/...` 的失效引用已改指 `docs/plans/finished/...`；2 处引用了不存在的路径（宿主树的 `docs/tool-catalog.md`、已删除的 `docs/local-issues/*`）已改写为不冒充本仓路径的表述。

**缺口（有意不做，不做不等于忘了）**：

- `doc-typecheck`：本仓文档不含 `ts` 示例，先不引入；等 `docs/subsystems/` 开始粘贴类型声明时必须补，否则粘贴会漂移。
- 文档写作技能（DSH 的 `dsh-doc-writing`／`dsh-prose-standard`）：本仓 `.agents/skills/` 未复刻；反垃圾清单暂由 `docs/AGENTS.md` §反垃圾清单 承载，人读执行。
- 归档封存门禁：`docs/plans/finished/**` 的"只追加"目前靠纪律与评审，无机器判定；补 `verify-archive-seal.mjs` 时须先建立每个归档文件的 content digest 基线。
- `docs/*.md` 仍整体留在 `legacy`（20 份平铺文件），迁移完成前它们不受分层规则约束；这是**已知的、被声明的例外**，不是遗漏。
- 根拆分与 `README` 双语对按 §4 步骤 1 的依赖推迟。

## 6. 产品设计重建（下一阶段的方法）

对每个主题（如"审批 ask 的语义"、"成员工具集"、"蓝图版本治理"）执行四步，产物直接写进 `docs/design/` 对应卷的对应小节：

1. **取全部候选证据**：从盘点里筛出所有做过该主题决定的行（`decisions` 命中 + `topics` 命中），含计划、memo、issue-fix、执行日志、ADR、PR。
2. **排序**：按决策日期；同日按 `AGENTS.md` §文档权威序 的载体兜底；判不了的登记 OPEN 并升级 owner，**禁止按实现便利选一份**。
3. **落三件套**：当前裁决（一条陈述句，无"可能／建议／待定"）／出处（`path:line` 或轮次・PR）／被取代的历史版本（此前各版本 + 当时结论 + 被否掉的理由 + 取代它的那条更晚决策）。
4. **闭环**：在 `04-decision-register.md` 登记行；旧处加 superseded 标注并指向新裁决；跑 `pnpm docs:check`。

主题清单先取 §3 的 C1–C8 与"无法复原的四个主题"，再按 `docs/design/20–30` 的卷序补完 `04` §4 自认只在 PR／日志里的那批裁决。

## 7. 验收判据

- `pnpm run docs:check` 全绿（五条腿：`verify-md-wrap`、`verify-md-links`、`verify-doc-refs`、`verify-doc-budgets`、`verify-translation-pairing`），`node --test tests/doc-standard/*.test.mjs` 全绿。
- `scripts/doc-standard.scope.json` 的 `include` 覆盖本轮新增的全部文件；`legacy` 里剩下的每一条都有 §4 的去向。
- 盘点产物 `plans.json`／`rest.json` 覆盖 `docs/` 与 `.agents/notes/` 的每个文件（计数对得上 `git ls-files`）。
- 产品重建的验收不看结构，只看三件套：任取一个主题，`docs/design/` 里能读出唯一一条当前裁决、它的出处、以及被取代的版本与理由。
