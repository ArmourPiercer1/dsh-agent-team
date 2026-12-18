# AGENTS.md — dsh-agent-team 仓库代理规则
<!-- phase-baseline-ref: dev/engineering/current-authority.json — 当前基线唯一权威=该指针解析到的快照 baseline 字段；本文件只引用、不复制 SHA（tested/历史 SHA 不受此限） -->
<!-- phase-identity: alpha5-sandbox-first -->


本仓库是 DSH Team-mode 的 authoritative repository。**主机 seam 的三条可判定规则 R1–R3**（2026-12-09 起取代"`CORE PATCH BUDGET = 0`"这一口号：该口号作为字面断言不成立——发货 bundle 关掉了上游 `spill-local` 行（`cordis.patch.yml`:49-50），且 Alpha.5 ADR §D6 早已允许五个宿主插件的最小 fork——故按可判定的形态重述，理由与边界见 `docs/design/10-constraints.md` §2）：

- **R1 宿主树永不被写**：clone / install / build / 诊断只读宿主；产物只落本仓、`DSH_HOME` profile 层与运行期组合。机器判定 C1a / C1b / C2 / C3 / C5。
- **R2 只用公开面**：能力只经宿主 `package.json#exports` 进入，不走私有子路径、不 import 宿主内部文件；**每个发货包必须有一条 C4 断言**，缺断言 = 红（`SEAM_C4_UNCOVERED`）——"没人扫"与"扫过且干净"不是一回事。
- **R3 mode-B fork 必须整体替换且登记**：`dev/engineering/forked-upstream-plugins.yaml` 一行一插件，含退出条件；未登记 = 红，登记了却已无人使用也是红（`FORK_REGISTER_*`）。

判据的唯一机器面 = `scripts/verify-zero-core.mjs`（`--selftest` 逐条自证每个 finding 能开火；完整跑法 = `node scripts/devex.mjs run security`）。任何需要 upstream source patch 的路径仍是阻塞（`CORE_SEAM_BLOCKER`），不是待办；fork 不是阻塞的对立面，登记过、带退出条件的整体替换才是它的合规形态。

## 会话开始必读（提示词注入要求）

在本仓库工作的一切 agent（主 Agent、任务子代理、review 子代理、workflow 拉起的任意代理），**会话/子任务开始后的第一步**必须读取：

1. `docs/ROUTER_RULES.md` — 无人值守执行协议：**先读 §0（当期计划优先裁决）**，其余条款为默认底线：blocker 类型与固定格式（含 `CORE_SEAM_BLOCKER`、禁止 patch upstream）、只追加执行日志、无人值守纪律、git 纪律（1 task=1 branch=1 worktree=1 writer、gated 历史禁止 force-push、master=alpha 线 / stable=已裁决 RC）。
2. `docs/design/`（入口 `docs/design/README.md`，引用规范 `docs/design/CANON.md`）— **唯一权威设计集**：产品行为 / 架构 / UI / 约束这类"做什么、为什么"的裁决只从这里取。与任何 `docs/plans/**` 冲突时以它为准；其中标 OPEN 的主题是待 owner 裁决项，不得自行选边。
3. 当期阶段计划（现为 `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`；有效待办唯一入口 = 同目录 `ALPHA5-SANDBOX-BACKLOG.md`，逐工具验收 = 同目录 `TOOL-ACCEPTANCE-MATRIX.md`）— 当期任务分解、并行 lane 与文件所有权、审查组成与顺序、每 PR 合并门、临时语义披露；与 ROUTER_RULES 冲突处以计划为准。
4. `docs/TEST_METHODS.md` — 测试基础设施约束：测试 DSH 源码 = `tests/deepseek-harness-test-use`（pristine upstream，基线 **0.2.0-rc.2 @ `639ed01539`**（2026-10-03 起，宿主升级轮；锚点 = fork 分支 `stable-3-0.2.0-rc.2` tip，fork 无该 tag；此前 0.1.7-rc.1 @ `46a7f68b09`（2026-09-24 … 2026-10-03）、0.1.5-rc.2 @ `fb2c4b9e69`（2026-09-17 起）；**DSH 0.1.2 不再支持**；版本/路径唯一来源 = `tests/paths.mjs`：`DSH_BASELINE_VERSION` / `TEST_USE_BASELINE_SHA` / `CLIENT_COMMIT_HASH`），DSH_HOME = `tests/homes/<world>`（**必须工作区内**，workspace-write 沙箱约束；命名/清理协议见其 §7），port = `3180` 族；构建/启动链与沙箱实测见其 §2/§5；**严禁影响稳定开发实例**（:3080 及其 DSH_HOME）。

读取之后才可执行任务；不得以"上下文已熟悉"为由跳过，不得违反其中禁止项。

## 文档权威序（2026-12-09 owner 裁决改写：此前"四份冻结文档 = 语义唯一权威"的权威序**已废止**）

**唯一裁决规则：同一个问题上，以最晚出现的那一次决策为准（last decision wins）。** 文档自我声明「冻结 / final / 语义唯一权威 / 只读」**不构成例外**——晚出现的决策覆盖早出现的决策，与它写在哪个目录、篇幅多长、措辞多强都无关。一份 20260830 的决策覆盖 20260829 的决策，**哪怕后者自称冻结**。这是 owner 2026-12-09 的直接裁决，取代本文件此前按"载体等级"排序的旧序。

**判定细节（缺任一条就会退化成"挑方便实现的那份"）：**

1. **载体不设等级，时间才是等级**：`docs/plans/finished/`、`active/`、`memo/`、`issue-fix/`、`third-party/`、`docs/design/`、`dev/agent-workflow/SESSION_ROUTER_LOG.md`、ADR 与 `dev/engineering/registry.yaml` 决策登记、已合并 PR 的描述与审查结论，**都是合法的决策出处**。同一主题跨载体冲突 → 按"决策发生的日期"排序，晚者胜。
2. **沉默不是废止**：后出现的文档没有提到某主题 ≠ 该主题作废。只有**显式**的「取代 / 否决 / 停用 / supersedes / 不再适用」才构成废止；显式废止必须同时写清**替代出处**，并登记进被取代清单（见下）。
3. **同日或日期不可判定** → 按载体级别兜底：(a) owner 当轮直接裁决（含执行日志里逐字记录的裁决）> (b) 已合并的计划 / ADR / 决策登记 > (c) memo / 设计草案 > (d) 一次性分析、审查意见、第三方建议。仍不能判定 = **OPEN**，登记后升级 owner 裁决；**禁止按方便实现的那份办**。
4. **外部约束不被覆盖**：upstream 公开契约（`package.json#exports`、宿主 release 内的既有行为、DSH 官方 API）是外部事实，任何内部决策都不能"否决"它；内部决策与它冲突时，**冲突本身按 `CORE_SEAM_BLOCKER` 处理**，不得悄悄改写成"按内部文档办"。
5. **两层互不越权**：执行协议层（谁执行 / 几次 / 门禁 / 状态流转 = `docs/ROUTER_RULES.md` §0 + 当期计划自带协议 + `docs/TEST_METHODS.md`）与设计裁决层（产品行为 / 架构 / UI / 约束）各自内部按"最晚者胜"排序，互不覆盖对方的主题。

**权威落点（2026-12-09 owner 裁决）：`docs/design/` 是本仓唯一的权威设计集，后续所有开发的设计权威转移到它**，不再以任何 `docs/plans/**` 文档为权威。该集对每个主题必须给出三件东西，缺一即不合格：

- **当前裁决**：唯一一条陈述句，不带"可能 / 建议 / 待定"；
- **出处**：`path:line` 或轮次 / PR 编号，可回溯到原始决策；
- **被取代的历史版本**：此前各版本及其当时结论（含被否掉的理由），以及取代它的那条更晚决策。

**历史基线的定位（不再是权威）**：`docs/plans/finished/` 的四份 20260829 文档（Architecture / UI / Development Plan / Task Decomposition）是**历史基线 + 证据**——价值在于记录当时的完整方案与被排除的选项；在它们各自被覆盖的论题上，已由更晚的决策取代，**不得再被引用为"语义唯一权威"**。同类定位：`docs/plans/finished/`、`docs/plans/paused/`、`docs/plans/memo/`、`docs/plans/third-party/` = 决策输入与历史证据，不是当期需求来源；`docs/plans/active/` = **受权威设计集约束的执行计划**（怎么落地），不是设计裁决的出处（做什么、为什么）。

**冲突处理程序**：发现两处文档对同一主题给出不同结论时 ——（1）取各自决策日期（文档 dated banner / 合并 commit 日期 / 执行日志条目标题）；（2）判"谁更晚"；（3）把结论连同两处出处写进 `docs/design/` 的被取代记录，并把旧处标注 superseded（**只加标注，不改写历史文档正文**：`docs/plans/finished/**` 与 `docs/plans/memo/**` 一律只追加）；（4）判不了 → OPEN 并升级 owner。**禁止**：按实现便利选一份；按目录级别选（"finished 里那份是冻结的"）；两处都留着当"两种口径"。

**当前阶段：本文件不复述阶段事实**（任何"现在处于什么阶段 / 发到哪一版"的结论以 `dev/engineering/current-authority.json` 指针解析结果 + `SESSION_ROUTER_LOG.md` 最新条目 + `docs/STATUS.md` 最新 dated 快照为准；**2026-12-09 已知滞后**：该指针仍指向 `alpha5-sandbox-first` 那一组计划文件，而事实开发线已推进到 trial 线——这是"指针未切换"，不表示 Alpha.5 的设计仍是当前裁决；设计裁决以 `docs/design/` 为准）。**当前合同六字段（phase_id / active_plan / backlog / matrix / baseline / baseline_collected）的唯一可编辑当前权威 = `dev/engineering/current-authority.json`**——两键指针 `{snapshot_version, content_digest}`，解析到 `dev/engineering/authority-snapshots/<version>.json` 不可变快照；读取唯一入口 `scripts/current-authority.mjs`（冻结 schema + F0 摘要校验，失败即关闭，绝不回退 graph.yaml 或派生视图），写指针唯一入口 `scripts/switch-authority.mjs`（旧指针字节前置条件 + 原子写 + 失败精确恢复）。原 `dev/agent-workflow/graph.yaml#current_contract` 块已于 2026-10-25 G2 switchover（同 commit set 移除）退役为历史引用；指针与该块并存 = TWO_CURRENT_AUTHORITY，各 gate 点名红；回滚 = `git revert` switch commit set（详见 `dev/engineering/README.md`）。本文件不保留 SHA 副本。**当期唯一实施计划 = `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`；设计正本 = PR #531（`docs/plans/memo/alpha5-sandbox-first-20261101/`，2026-11-02 合并）。前一阶段（Alpha.5 工具 IO 治理 / PR #364）保留为历史与回归义务，不再是当期实施计划。**以下为前一阶段 **Alpha.4 硬治理阶段（2026-10-07，历史记录）**：当期计划集 = `docs/plans/active/alpha4-permission-governance/`（`ADR-alpha4-hard-governance.md` + `alpha4-permission-governance-spec.md` + `alpha4-implementation-plan.md`，A4-PR0…A4-PR7 串行（PR0 = 耐久治理提案基座，无产品行为变更），仅 PR4∥PR5 在 PR3 接口冻结后可并行）。**该计划自带的执行协议优先于 ROUTER_RULES 的过时条款**（用户 2026-10-07 明确裁决：模型路由解绑、每 Gate 三 reviewer 与每任务 ≤3 次上限由计划的 PR 级审查循环取代；见 `docs/ROUTER_RULES.md` §0）。R1–R3 与红线不受该裁决影响。实现机制按 superpowers 技能族执行（`subagent-driven-development` / `executing-plans` / `dispatching-parallel-agents` / `test-driven-development` / `using-git-worktrees` / `requesting-code-review` / `receiving-code-review` / `verification-before-completion`，2026-10-07 装入全局技能根 `$DSH_HOME/skills`）。

**逐轮历史指针不再写在本文件**：逐轮事实唯一来源 = `dev/agent-workflow/SESSION_ROUTER_LOG.md`（只追加）+ `dev/agent-workflow/graph.yaml`，快照见 `docs/STATUS.md`；已完成计划归档于 `docs/plans/finished/`。

## 文档标准

写或改任何文档前先读 `docs/AGENTS.md`：分层归属、tutorial／reference 分法、写作规则、词数上限与反垃圾清单都在那里。机器面 = `pnpm run docs:check`；扫描范围唯一来源 = `scripts/doc-standard.scope.json`，迁移一份文档时在同一次改动里把它从 `legacy` 挪进 `include`。

## 目录约定

| 路径 | 性质 |
| --- | --- |
| `docs/plans/active/` | 当期执行计划（**2026-10-07 起纳入 git 跟踪**；当前 = `alpha5-sandbox-first/` 三份当前态文件：current-implementation-plan.md / ALPHA5-SANDBOX-BACKLOG.md / TOOL-ACCEPTANCE-MATRIX.md，2026-11-02 起；前一阶段 `alpha5-tool-io-governance/` 与 `unified-baseline-alpha5/` 留存为历史；用户/主 Agent 产物，禁 worker 改动；阶段完成即移入 `finished/`） |
| `docs/plans/memo/` | 阶段设计/选型 memo 集（tracked）：现期 = `alpha5-sandbox-first-20261101/`（ADR / ARCHITECTURE / IMPLEMENTATION-PLAN / TOOL-ADOPTION-MATRIX / TRANSITION-PLAN = 设计需求正本，各文件顶部 dated banner；当前态见 `active/alpha5-sandbox-first/` 入口）；`alpha5-tool-io-governance/` 与 `unified-baseline-alpha5-20261025/` 留存为历史 |
| `docs/plans/finished/` | 已完成/已关闭计划与指南归档（tracked，2026-10-07 起；**只追加历史，不是需求来源，也不是权威**。20260829 四份 + G8 审计报告 + P8-S 收束计划现居此目录：按 2026-12-09 裁决，它们只是**历史基线 + 证据**，其论题上已被更晚的决策取代，引用时必须标 superseded 并指向 `docs/design/` 里的当前裁决） |
| `docs/plans/issue-fix/` | 单点缺陷修复计划与复盘（tracked，2026-10-07 起） |
| `docs/plans/third-party/` | 第三方外部建议文档（tracked，2026-10-07 起；非需求来源，仅参考） |
| `docs/plans/paused/` | 历史暂停计划目录（tracked；现仅存 alpha.1 时代四份文件。20260829 冻结四份 + G8 审计报告 + P8-S 收束计划已于 2026-10-07 归档移入 `docs/plans/finished/`，2026-12-09 起定位为历史基线，不是权威） |
| `docs/ROUTER_RULES.md` / `docs/TEST_METHODS.md` | 执行协议 / 测试约束（用户裁决可改，改动需记录） |
| `docs/STATUS.md` | 当前状态总览（living 快照，非权威源；阶段与合同事实以 `dev/engineering/current-authority.json` 指针 + `graph.yaml` 编排状态 + `SESSION_ROUTER_LOG.md` 最新条目为准） |
| `docs/contracts/` | contracts v1 冻结确认记录（P3-T6） |
| `docs/migration/` | legacy 行为清单、reuse map |
| `docs/design/` | **中心设计文档集，也是本仓唯一的权威设计集（2026-12-09 owner 裁决；2026-12-10 补 `06`）**：23 篇编号正文（00–06 权威规则、设计史、产品定义、核心规范 / 10–12 约束、门禁与交付 / 20–30 产品行为 / 40–41 实现审计）+ `README.md` 入口 + `CANON.md`（引用格式、术语正名、验收判据）。**设计裁决以它为准**，与 `docs/plans/**` 冲突时它在上、后者在下；每主题须给「当前裁决 + 出处 + 被取代历史版本」三件套，逐主题台账 = `04-decision-register.md`（唯一携带决策日期的一卷，T1–T14，与 20–30 冲突时以它为准），交付与发布 = `12-delivery-and-release.md` |
| `dev/agent-workflow/` | 编排状态 `graph.yaml`（current_phase / state_pointers / ready / blocked / 轮次记录；其 `current_contract` 块已于 2026-10-25 switchover 退役，见文档权威序）、只追加日志 `SESSION_ROUTER_LOG.md`、证据 `evidence/<task>/` |
| `dev/engineering/` | **当前合同六字段唯一权威 = `current-authority.json` 指针 → `authority-snapshots/<version>.json` 不可变快照**（publisher 唯一写入快照，switch-authority 唯一移动指针，current-authority 唯一读取）；`registry.yaml` 决策登记 + `current-state.json` 生成视图（只读镜像，不得反推权威）；详见其 `README.md` |
| `references/deepseek-harness/` | 冻结 legacy fork 参考（只读；冻结点 = 分支 `feat/team-vnext-integration-20260829` tip 与 tag `legacy-agent-team-pre-vnext`，均锁 `a3ab319927...`（2026-09-05 复核未移动；2026-09-12 本环境再复核未移动；2026-09-17 rc2-repair 轮再复核未移动；2026-09-24 推送 stable-2 轮 ls-remote 再复核未移动；2026-09-28 文档系统对齐轮本地 tag peel + 远端 ls-remote 再复核未移动）；工作树 HEAD 现于 `stable-1-0.1.5-rc.2 @ fb2c4b9e69`（0.1.5-rc.2 官方发布点，2026-09-17 由用户切至本轮 rc.2 契约参考基线；此前本环境为 `master @ c291e7961a`（0.1.5 sync 迁移状态）；原 Windows 机为 `cd5ef814...` 基线对比检出）；**2026-09-24 用户指令**：新建分支 `stable-2-0.1.7-rc.1` @ `46a7f68b09`（upstream `deepseek-ai/deepseek-harness` 的 `dsh-v0.1.7-rc.1` 官方发布点，PR #5073；未 checkout，工作树 HEAD 不变）并连同 23 个官方 `dsh-v*` release tag 推送 origin（一次性授权，零 force-push；evidence `dev/agent-workflow/evidence/stable2-0.1.7-rc.1-sync/`）；禁止任何 vNext 开发；冻结锚点**不得移动**。**2026-10-03 复核（0.2.0-rc.2 宿主升级轮）**：`references/deepseek-harness` 在本环境不存在（`references/` 为 gitignored，环境迁移缺口，STATUS 2026-10-01 行已登记）→ 改以远端复核：`refs/heads/feat/team-vnext-integration-20260829` = `a3ab319927…` 且 tag `legacy-agent-team-pre-vnext` peel = 同 SHA，**未移动**；0.2.0-rc.2 的宿主源由**只读共享 baseline** `/srv/workspace/dsh-stable-3-0.2.0-rc.2/deepseek-harness`（分支 `stable-3-0.2.0-rc.2` @ `639ed01539`，porcelain 空）承载，各 worktree 各自 `clone --local --no-hardlinks` 出独立 pristine 运行时，共享 baseline 从不被写入） |
| `tests/` | 测试基础设施（2026-09-12 标准化，test-infra-standardization）：`characterization/`（P2 harness）、`mock/`（mock model 部署 + 证据）、`kits/`（可复用 kit 归位，tracked）、`paths.mjs`（**测试路径、宿主版本与基线 pin 唯一来源**；kit 一律从此取基线，禁硬编码代次）、`deepseek-harness-test-use/`（pristine upstream 测试运行时 checkout，**gitignored**，自身 git 仓，detached @ `639ed015397290b3745d163aafe02ffee4aa3f84` = 0.2.0-rc.2 发布点（2026-10-03 起，宿主升级轮；此前 46a7f68b09 = 0.1.7-rc.1（2026-09-24 … 2026-10-03）、fb2c4b9e69 = 0.1.5-rc.2（2026-09-17 起）；0.1.2 不再支持）；唯一允许的运行时源码；基线代差注记与 home 协议见 TEST_METHODS.md §4.2/§7）、`homes/`（一切 DSH_HOME 世界，**gitignored**）；旧 `references/.dsh-test*` 世界不迁移 |
| `.worktrees/` | 任务 worktree（gitignored；一个任务一个） |
| 根 `packages/` | Team-mode 9-package 结构（contracts/domain/storage/runtime/tools/remote/client/legacy/testkit，TaskDoc §11 冻结；P0 骨架 → P1–P9 完整实现，P9 GO 2026-09-04）；**禁止**复制 legacy `packages/team` 源码进来 |

## 红线（全局禁止 block）

- 不得修改 upstream 源码；不得 import/使用 upstream 私有/内部 API；不得使用 patch-package / pnpm patch / postinstall 改写 upstream；不得 git apply Team patch 到 upstream/host 树；不得 vendored 修改过的 upstream 副本。
- 不得把 legacy Team SessionEvent 词汇当 Team-mode 权威（Team mode 无 Team SessionEvents；对象模型以 `docs/design/` 的对象模型章节为准：TeamBlueprint→TeamSession+TeamDomain→MemberInstance；历史出处 = 20260829 Architecture 文档，已按 2026-12-09 裁决降级为历史基线）。
- 不得重写 legacy 历史；不得移动冻结分支 `feat/team-vnext-integration-20260829`。
- **每轮开发默认交付（用户 2026-12-18 长期授权）**：除非用户另有要求，每轮开发完成后，主 Agent 必须主动推送本轮分支、创建 PR、运行并跟进 CI。必需检查和发布验收通过后，按目标发布线的流程完成合并、上线并打新的版本标签。无需逐轮再次请求授权，也不得停在本地提交或仅创建 PR。
- 当前试用线每轮递增一个 `v0.3.x` 补丁版本。发布前核对远端已有版本和待发布提交，向远端推送指向已验收提交的新注释标签，核实标签指向并跟进标签触发的 CI。交付时报告 PR、CI、上线结果、标签和提交。
- 门禁未通过时先修复并复验，确实受阻时说明原因和未完成步骤。不得绕过门禁、移动已有标签、强推受保护历史或顺带发布无关改动。`stable` 仍须满足 RC 发布裁决。
- **首个正式 release 之前的分支策略**：`master` 是 alpha 开发线，承载下一 alpha 的持续集成；`stable` 只跟踪已经裁决发布的 RC 基线。RC 修复先在独立 task/int 分支完成并过 Gate，再合入 `stable`；不得把未经 RC 裁决的 master alpha 提交直接推进到 stable。首个正式 release 之后必须通过新的发布决策重新定义长期分支策略。
- 影响面必须可逆：任何对运行实例、worktree、远端的操作在 evidence 中留痕。

## 等待纪律（用户裁决，真实 2026-10-30，直接指令）

- 等待 subagent/后台任务时**用 `bash sleep` 在当前轮内等待，不空转 goal 轮次**：sleep 时长按被等任务实际复杂度设定（轻量审查 5 分钟级；boot、全量 CI、多包实现 10 分钟或更久），醒来后检查任务实际落点（证据文件/远端分支/agent registry 状态），未落定继续 sleep；落定即在本轮内处理。
- 禁止以"本轮无进展"式短轮次反复唤醒协调者；goal 轮次保留给有实际新事实的工作。

## 状态与恢复

- 编排状态（阶段语句、恢复指针、ready/blocked、轮次记录）唯一来源：`dev/agent-workflow/graph.yaml`（不依赖会话记忆）；当前合同六字段唯一权威：`dev/engineering/current-authority.json` 指针解析到的不可变快照（读取经 `scripts/current-authority.mjs`，失败即关闭，不回退）；执行日志只追加：`dev/agent-workflow/SESSION_ROUTER_LOG.md`。
- 会话恢复后：先读 graph.yaml 定位 current_phase 与 ready 任务，再读 SESSION_ROUTER_LOG.md 末尾若干条目，然后继续；不要重建已完成的工作。
- 文档系统（`AGENTS.md` / `README.md` / `docs/STATUS.md` / `docs/ROUTER_RULES.md` / `docs/TEST_METHODS.md`）是快照而非权威：与 graph.yaml + 日志最新条目冲突时，以 graph.yaml + 日志为准，并在当轮修正文档（R123 文档对齐先例）。
