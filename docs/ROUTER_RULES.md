# SESSION_ROUTER — Team-mode 无人值守开发：路由与门禁要求

**文档状态**：执行路由协议 / 对当前会话主代理与其拉起的全部子代理有约束力
**适用任务**：维护线沿用本文。仅[目标范围](plans/active/v0.4.0-health/scope.json)匹配且计划获批时，重构线按[独立计划](plans/active/v0.4.0-health/README.md)执行。看可信的目标分支，未知或未批准沿用维护线。宿主约束、稳定环境隔离和不可改写历史在两线均有效。
**日期**：2026-08-29（改写版）；2026-10-07 执行协议裁决轮（见 §0）；2026-10-29 R-DM-1 裁决轮（见 §8.5）；2026-10-30 R-DM-1 机器执法轮（见 §8.5.6，审计 P1-1）；2026-10-30 证据绑定禁 rebase 轮（见 §8.5.7，审计 P0）；2026-10-30（真实 UTC）R-CLOCK-1 时钟锚点轮（见 §8.5.8，外部日常审计；注意：本行此前两处「2026-10-30 轮」及审计 #3 起若干日志头为会话日历（真实 UTC=标签−1 天），映射正本 = `dev/agent-workflow/gates/CLOCK-ANCHOR-20261030.md` §3）；2026-11-09 dev-live 启动授权裁决轮（见 §0.1 第 4 条）

> 本文档是把 Team-mode 开发计划作为**无人值守长任务**运行的路由与门禁协议。
> 它只规定四件事：**谁执行、允许尝试几次、门禁如何验收、状态如何流转**。
> 它不修改设计裁决对语义、兼容性、UI、开发顺序的任何要求；**但设计裁决的正本不是那四份 20260829 冻结文档**（2026-12-09 owner 裁决）：
>
> **权威设计集 = `docs/design/`**（入口 `README.md`，引用规范 `CANON.md`）。后续一切开发的设计权威在那里，不在任何 `docs/plans/**`。
>
> **判定规则（唯一）：同一主题以最晚出现的那一次决策为准（last decision wins）。** 文档自称「冻结 / final / 语义唯一权威 / 只读」**不构成例外**——晚出现的决策覆盖先出现的决策，与所在目录、篇幅、措辞强度无关。
> - 合法的决策出处**不设目录等级**：`docs/plans/{finished,active,memo,issue-fix,third-party}/`、`docs/design/`、`SESSION_ROUTER_LOG.md`、ADR 与 `dev/engineering/registry.yaml` 决策登记、已合并 PR 描述与审查结论。
> - **沉默不是废止**：后文未提及 ≠ 作废；只有显式「取代 / 否决 / 停用 / supersedes」才构成废止，且必须写清替代出处并登记。
> - **同日或日期不可判定** → 载体级别兜底：owner 当轮直接裁决（含日志逐字记录）> 已合并计划 / ADR / 决策登记 > memo / 设计草案 > 一次性分析 / 审查意见 / 第三方建议；仍判不了 = **OPEN**，登记后升级 owner，**禁止按方便实现的那份办**。
> - **外部约束不被覆盖**：upstream 公开契约是外部事实，内部决策与其冲突时按 `CORE_SEAM_BLOCKER` 处理。
> - 完整判定细节与冲突处理程序见 `AGENTS.md` §文档权威序。
>
> **历史出处（已降级为历史基线 + 证据，不再是权威；保留路径仅供追溯）**：
>
> 1. `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`（当时标注 Architecture Frozen）
> 2. `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md`（当时标注 UI Frozen）
> 3. `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md`（当时的迁移计划）
> 4. `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`（当时的执行编排）
>
> **路径留痕（2026-09-04 R123；2026-10-25 U2）**：四份文档 2026-09-02 由 `docs/plans/active/` 移入 `paused/`，2026-10-07 移入 `docs/plans/finished/`（tracked，@ b5c8d1dab）。**此处原写"语义、冻结地位与冲突裁决顺序均不变"，该句已被 2026-12-09 裁决废止**：冻结地位现在只意味着"历史文档不再改写、只追加标注"，不再意味着"压过更晚的决策"。
>
> **本文档与设计裁决冲突时**：设计裁决（`docs/design/`）优先——本文档只规定执行协议（谁执行 / 几次 / 门禁 / 流转），不裁决产品语义；冲突记入执行日志（§7）。
>
> **改写说明（历史）**：2026-08-29 版对齐的是当时那四份文档与 `G0–G10` 门禁序列，取代旧版（旧版引用 20260828 计划与 `G0–G12`）。旧版操作条款（模型路由、执行上限、对抗式审查、补充计数、风险台账、无人值守纪律）继续有效。**该对齐关系自 2026-12-09 起仅为历史陈述**。

---

# 0. 阶段化执行协议（2026-10-07 用户裁决，最高优先）

**裁决内容**：自 Alpha.4 起，**当期已验收的阶段计划自带的执行协议优先于本文档**；本文档写于上一组模型与旧任务分包体系之下，其部分条款已过时。

> **【2026-11-02 维护线当期计划指向】** 当期计划 = `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`（待办唯一入口 `ALPHA5-SANDBOX-BACKLOG.md`，逐工具验收 `TOOL-ACCEPTANCE-MATRIX.md`）；设计需求正本 = `docs/plans/memo/alpha5-sandbox-first-20261101/`（**该 memo 是 2026-11-01/02 的决策出处；其结论自 2026-12-08 起已被 `docs/design/` 吸收为当前裁决，两者冲突时以更晚的 `docs/design/` 为准**）。下一段所列 Alpha.4 计划为历史先例，只用于说明 §0 的裁决方式，不再是当期执行协议。

1. **优先范围**：当期计划（当前 = `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`）中关于**任务分解与合并顺序、并行 lane 划分与文件所有权、审查组成与审查顺序、每个 PR 的合并门、临时语义披露、证据目录**的规定，构成当期执行协议。与本文档冲突时**以计划为准**，无需逐案再问用户。
2. **被取代的本文档条款**（仅在其与当期计划冲突的范围内失效；计划未覆盖处仍适用）：
   - §1 模型路由：`qiyuan-self/qwen3.8-27b` 的钉死路由与"启动时核验路由、不符即停"**废止**。执行模型 = 当次会话/ preset 由 harness 指派的模型；审查子代理继承同一 harness，独立性由**独立会话**保证，不由模型标识保证。
   - §2 每任务 ≤3 次执行上限：由计划的 **PR 级 review → fix → 复审循环**承担；仍禁止无上限自我重试——同一 PR 连续 3 轮 review 未收敛即按 §5 转阻塞。
   - §3.1 "每 Gate 3 个互不可见独立审查子代理"：由计划声明的审查组成取代（阶段计划 = lane 自检 → 集成协调者 → 独立 code-review 子代理 → 指定 PR 追加 security reviewer）。**独立性、审查者不得参与本 PR 实现、裁决必须基于代码与测试而非协调者摘要**这三条不变。
   - §3.3.3 "重审必须重做整个 Gate 且 brief 不得含上轮意见"：修正为——**同一轮评审内的修复**只需复审该轮 findings（须逐条给出关闭证据）；**新的高层交付（下一个 PR / 阶段验收）**仍须全新独立评审，其 brief 不得注入前轮意见。
3. **不被取代、全局有效**：AGENTS.md 红线与**主机 seam 三条可判定规则 R1–R3**（R1 宿主树永不被写 / R2 只用公开面且每个发货包必须有一条 C4 断言 / R3 mode-B fork 必须整体替换并在 `dev/engineering/forked-upstream-plugins.yaml` 登记退出条件；2026-12-09 起取代原 `CORE PATCH BUDGET = 0` 口号，理由与机器面见 `docs/design/10-constraints.md` §2）；§5 阻塞语义与 blocker 类型（含 `CORE_SEAM_BLOCKER` 固定格式与"禁止在 Team 仓库内 patch upstream"）；§6 风险台账；§7 只追加执行日志；§8.1 无人值守纪律（不向用户发中间确认）；§8.3 的 git 纪律实质部分（一任务一分支一 worktree 一写者、gated 历史禁止 force-push、`master` = alpha 线 / `stable` = 已裁决 RC）；§3.2 四裁决词表仍是全仓默认（计划的 PASS / SUPPLEMENT / BLOCK 按 通过 / 补充内容 / 阻塞 映射，"投机通过"继续可用并继续触发 §6 台账）。
4. **交付授权**：按仓库根目录 `AGENTS.md`「每轮开发默认交付」执行。用户 2026-12-18 的长期授权取代原先逐轮申请推送许可的规定。用户当轮的特殊要求优先。授权仅覆盖本轮开发的正常交付，审查、CI、分支保护和发布验收照常执行。
5. **落地要求**：当期计划若未规定某项执行细节（证据目录、分支/worktree 归属、复审轮次上限、失败重试），按本文档默认条款补齐；补齐事实写入执行日志。计划自身缺项被发现时，先补计划文档再执行，不得用口头约定替代。

---

## 0.1 能力面角色与所有权（2026-11-06 owner 指令）

开发按**能力面**（capability face）组织，不按“每个工具一条流水线”。三个角色，互不兼任：

| 角色 | 拥有什么 | 不得做什么 |
|---|---|---|
| **Capability Implementer** | 一个能力面的产品实现 + 该面的 C1 测试 + 自己的证据目录 | 不得触碰共享 Host 装配、产品入口、Authority、Member 生命周期；不得改等级/`V@B`；不得改 Q7/CI |
| **Integration Owner** | 集成轨（`master`）、候选轨的冻结与**候选**启动、**唯一**可改共享 Host 装配/产品入口/Authority/Member 生命周期的人 | 不得代做面实现；不得在没有 PASS preflight 时花一次 start；**不再**逐面执行开发 boot 调试（2026-11-09 起归 Capability Implementer 的 dev-live 自授权） |
| **Acceptance-Reviewer** | 独立判定 A/B/C 三层，复跑探针与负控，产出 verdict | 不得是同一 PR 的实现者；不得改矩阵等级（等级是 owner 资产的编辑权） |

**规则（本阶段全部 PR 适用）：**

1. **共享文件单一所有权**：`install.ts` / `mount.ts` / `index.ts` / `product-assembly.ts` /
   产品行（`a5sf-realm-row.mjs`）/ 产品入口 / Authority 指针与快照 / Member 生命周期文件，
   **只有 Integration Owner** 可写。每个共享文件在同一批次内**只有一个 owner**，写在当期计划的
   下一批任务表里；两个任务同时声明同一共享文件 = 未分配，不是并行。
2. **新能力面先设计最小正/负测试，再做首个产品实现**。一个面的 A 层（面 × 权限轴安全性）至少要有
   一条 allow 臂与一条 deny 臂的**契约测试**在首个产品提交之前存在并被评审；没有它，产品代码不得
   合入。理由：面的共享边界一旦写错，所有骑在其上的工具一起错，事后补测买不回已经花掉的 boot。
3. **面内独占**：一个批次内一个面一个 implementer；跨面的改动归 Integration Owner，不得由一个面的
   implementer 顺手改另一个面的共享边界。
4. **boot 与 preflight（2026-11-09 owner 裁决；取代下方历史条款）**：

   > **【2026-11-09 owner 裁决：下一条被取代，原文保留为历史依据】** 原文：「4. **boot 与 preflight**：
   > 只有 Integration Owner 授权 start；start 之前必须有一段 `scripts/a5sf-preflight.mjs` 的 PASS
   > （零 boot，见计划 §9 T-01）。没有 bundle 的 driver 运行视为 driver 缺陷，不是“环境问题”。」
   > 历史理由（每次真实 Host 启动都是稀缺的共享资源，只有集成者掌握全局预算与调度）在当期**只对
   > 候选启动**继续成立；它**不再**适用于开发启动。以下为取代条款。

   - **开发启动自授权（DEV-LIVE）**：Capability Implementer 一旦持有某个能力面的 **scope
     authorisation**（`scope: "dev-live"` 的 grant 行，具名 face 与隔离 test World），即可在**自己的
     隔离测试 World 内**、**反复且自行授权**启动真实 Host，用于开发、调试与正向/负向测试；**不再需要**
     Integration Owner 逐次批准，也**没有**固定累计次数上限。
   - **明确排除**：该自授权**不包含**触碰稳定实例（`:3080`）、真实外部系统、共享 Authority 指针、
     release candidate。这些仍归 Integration Owner / owner。
   - **并发上限**：每台机器同时最多 **2** 个开发 Host（初始值，按实测资源再调整；`DEV_LIVE_SLOT_LIMIT`
     是唯一机器可读来源）。
   - **重试纪律**：**同一失败原因**且**没有新的诊断信息**连续 **3 次** ⇒ 停止盲试并按 §5 升级。这
     取代按总次数的限制（不再有“总共只能 N 次”的预算算术）。
   - **Integration Owner 职责**：保留共享产品接线、PR 集成、资源调度与**冻结候选验收**；不再逐面执行
     boot 调试。
   - **两类记录**：`DEV-LIVE`（开发分支运行；可用于开发与 PR review，**永不**能在 master 上产出
     `V@B=yes`）与 `CANDIDATE-C2`（冻结候选验收，绑定不可变 SHA + Authority + Host + Oracle + 独立
     裁决）。`DEV-LIVE` 是**工程记录标签**，**不是**验收矩阵词汇里的新等级词（`ENFORCE-PARTIAL` 等
     等级词不变）。
   - **保留不变**：Host 隔离（`tests/homes/` 下自己的 `DSH_HOME`、自己的 workspace、自己的日志）、
     port lease、按身份 teardown、可追溯记录、独立 Reviewer、CI、Q7。start 之前仍必须有
     `scripts/a5sf-preflight.mjs` 的 PASS；没有 bundle 的 driver 运行仍是 driver 缺陷，不是“环境问题”。
     **正式候选 C2 仍需冻结、独立复核与独立验收。**
   - 操作手册：`docs/DEV-LIVE-OPERATOR-GUIDE.md`（一页）；机器实现：
     `tests/world-factory/suites/150-a5sf-read.mjs#preRegisterDevLiveBudget`、
     `tests/world-factory/lib/acceptance-claim.mjs`、`tests/world-factory/lib/dev-live-slots.mjs`。
5. **三层与两类证据**：A = 面 × 轴安全矩阵，B = 逐工具契约，C = 冻结候选跨面真 Host。`C1` = host-free，
   `C2` = live；两者互补、不可互替。判定口径见 `ALPHA5-SANDBOX-BACKLOG.md` §0.1 与
   `current-implementation-plan.md` §7（候选轨机制）与 §8（两轨的组织方式）。

---

# 1. 模型路由

> **【2026-10-07 已废止钉死路由，见 §0.2】** 本节保留为历史记录。现行规则：执行与审查均使用当次会话由 harness 指派的模型；不再钉死模型标识，不再做启动时路由核验；审查独立性由"独立会话、未参与实现、互不可见"保证。

1. **所有工作由 `qiyuan-self/qwen3.8-27b` 完成**。包括：
   - 全部开发任务（任务分包 §11 的任务卡 `Pn-Tm`）；
   - 全部审查验收（每 Gate 的 3 个独立审查子代理）；
   - 实质性补充与文档性补充；
   - 补充后的对抗式重审；
   - characterization tests、invariant test helpers 等一切辅助工作。
2. 不混用其他模型。任务分包 §2 的角色定义（Main Agent / Implementer / Characterization Worker / Reviewer / Gate Reviewer）与 §9 的 Agent 能力分级（A/B/C 类）只描述任务的难度与能力要求，所有角色由同一模型承担；**Implementer ≠ Reviewer ≠ Gate owner：可以同模型，但必须是相互独立的会话**。
3. 主代理自身运行在 `qiyuan-self/qwen3.8-27b` 上；其拉起的审查子代理与其他工作子代理继承主代理的模型路由。
4. **路由核验**：执行启动时，主代理必须核验当前会话的模型路由确为 `qiyuan-self/qwen3.8-27b` 并记录核验证据到执行日志；不满足时停止执行并报告用户，不得开始。

---

# 2. 开发任务执行上限

> **【2026-10-07 修订，见 §0.2】** 当期计划以 PR 为交付单位：执行上限由"PR 级 review → fix → 复审"循环承担；同一 PR 连续 3 轮评审未收敛即转 §5 阻塞。本节原 `Pn-Tm` 任务卡三次上限继续适用于未被当期计划覆盖的杂项任务。

1. 每个开发任务（任务卡 `Pn-Tm`，任务分包 §11）**允许重试两次，即最多执行三次**（1 次初次 + 2 次重试）。
2. 执行次数按任务在执行日志（§7）中单独记录，不跨任务结转或共享。
3. 一个任务三次执行后仍未完成或自验未通过时：
   - 若阻塞是**局部的**（只影响该任务内部实现，不改变门禁级语义或用户可观察语义，且不触碰 LOCKED_SURFACE——任务分包 §3.7），主代理可跳过该任务并记录证据、标记 TODO，继续同阶段后续任务；TODO 必须在阶段 Gate 审查前关闭，或在 Gate 报告中显式声明并记入执行日志；
   - 若阻塞**涉及 Gate 出口判据或任何用户可观察语义**，状态转为**阻塞**（§5），blocker 类型按任务分包 §6 归类。

---

# 3. 门禁审查与验收

> **【2026-12-09 权威序改写：本节「4 份冻结文档」怎么读】** owner 2026-12-09 裁决废止了"四份 20260829 冻结文档 = 语义唯一权威"这一权威序（见 `AGENTS.md` §文档权威序、`docs/design/00-authority-and-generations.md`）。§3.1–§3.3 与 §5 里出现的「4 份冻结文档」「冻结基线文档」「冻结语义」，是 2026-08-29 的载体名，现在指**历史基线 + 证据**，不再是语义权威；**条文原文保留不改写**，读时套用本框：
>
> 1. **审查 brief 的权威输入** = `docs/design/` 对应卷的当前裁决（逐主题台账 = `04-decision-register.md` 的 `T<n> #<m>` 行）+ 该主题的历史基线章节。历史基线只用于理解"当时为什么这样定"，**不作为裁决依据**；与当前裁决冲突时以当前裁决为准。
> 2. **「与冻结语义冲突」** = 与该主题**已被更晚决策覆盖的历史语义**冲突，这类冲突本身**不阻塞**。只有两种情况阻塞：① 该主题不存在更晚决策（历史基线仍是最后一条），且冲突改变门禁级语义或用户可观察语义；② 存在更晚决策但代理无法判定谁更晚 → 登记 OPEN 并升级 owner，**不得按方便实现的那份办**（判据见 `AGENTS.md` §文档权威序「判定细节」）。
> 3. **「与上游冻结文档的语义冲突」** 现在指**与 upstream 公开契约**（`package.json#exports`、宿主 release 的既有行为、DSH 官方 API）的冲突 → `CORE_SEAM_BLOCKER`（§5）；upstream 是外部事实，任何内部决策都不能"否决"它。

## 3.1 审查组成

> **【2026-10-07 修订，见 §0.2】** 当期计划规定审查组成（Alpha.4 = lane 自检 → 集成协调者 → 独立 code-review 子代理 → 指定 PR 追加 targeted security reviewer，并额外要求每个 PR 声明"无新增绕过规范服务的权威写路径"）。以下原文保留为默认与独立性底线：审查者必须全新拉起、未参与该交付的实现、互不可见、独立读代码与复现，主代理不得转述自己的判断或其他审查者意见。

1. 每个 Gate（G0–G10）由独立的 `Gx-REVIEW` 任务验收（任务分包 §22 Gate ownership：审查者不得是该 Phase 的实现参与者）；无人值守执行中，`Gx-REVIEW` 由 **3 个独立审查子代理**完成。
2. 独立性要求：
   - 3 个新拉起的子代理，无会话继承、互不可见，且均未参与该 Phase 的实现；
   - 每个审查 brief 只包含：该 Gate 的定义与出口判据（开发计划 §12–23）、4 份冻结文档的相应章节、受审的 commit 区间（base → head）与复现方式、以及“独立核实证据并给出裁决”的指令；
   - 主代理不得向任何审查者转述其他审查者的意见、自己的判断或任何期望结论；
   - 每个审查者必须独立阅读代码 / diff，并实际运行或复现关键验证（测试、命令、fixture），不得仅依据主代理的摘要裁决。
3. 执行流程的过程文档（本文档、执行日志、`dev/agent-workflow/` 下的其余 orchestration artifacts——任务分包 §16）**不是**审查对象：审查者不得读取或引用它们，裁决只能基于代码、测试与冻结基线文档。

## 3.2 裁决（四选一）

每个审查子代理必须给出**且仅给出**以下四种裁决之一：

| 裁决 | 定义 |
|---|---|
| **通过** | 审查者认为有**充分证据**支持当前的开发已经实现了门禁要求，且形成了**后续开发的可靠基础**。 |
| **投机通过** | 审查者认为实际工作内容**可以通过**门禁，但**不能充分排除**后续出现问题的风险。虽然如此，审查中获取的结果支持**后续开发风险可控**的判断。 |
| **补充内容** | 审查者认为实际工作内容**不足以通过**门禁、或后续有**较明显的风险**，但可以通过**简单的补充**改善到投机通过或者通过。此时审查者应当给出**内容补充要求**，并充分说明该补充要求与之前的计划（4 份冻结文档与已验收的开发）的**兼容性**。 |
| **阻塞** | 审查者认为前面的开发有**明显的问题或重大风险项**，应当停止继续开发。 |

## 3.3 裁决汇总与流转

1. **审查通过标准：3 个审查子代理全部给出“通过”或“投机通过”，门禁才通过**，进入下一阶段（下一个 Phase / Gate）。
2. 裁决优先级：**阻塞 > 补充内容 > 投机通过 / 通过**。
   - 任一给出阻塞 → 门禁不通过，状态转为**阻塞**（§5）；
   - 无阻塞、但至少一个补充内容（即部分通过 / 投机通过 + 部分补充内容）→ 门禁暂不通过，进入“补充 + 重审”流程。
3. **补充后的对抗式重审**：
   - 主代理完成补充内容要求的补充工作（按 §4 计数）；
   - 补充完成后，主代理必须**重新拉起完整对抗式审查**：3 个全新独立审查子代理，重审**整个 Gate**（不是只审补充部分）；
   - **新的对抗式审查不能获知上一次审查内容**：重审 brief 不得包含任何上一轮审查意见、裁决、补充要求或说明；上一轮记录只保留在执行日志中，不得注入任何新审查者的 prompt；
   - 重审按 §3.1–§3.3 同样的规则裁决。
4. 主代理收到“补充内容”裁决后，必须先核对该补充要求与 4 份冻结文档的兼容性；**补充要求与冻结语义冲突的，不得执行**，应记录证据并转为**阻塞**（§5）报告用户。
5. “投机通过”不阻塞门禁，但触发 §6 的风险记录义务。

---

# 4. 补充计数规则

1. 补充内容分为两类：
   - **实质性补充**：改变代码、测试、持久数据或配置，影响行为或门禁证据；
   - **文档性补充**：纯文档、注释、执行日志或 Agent Note 文本，不改变行为与门禁证据。
2. **纯文档性补充不计入次数**。
3. **实质性补充按 Gate 计数**：同一 Gate 累计 3 次实质性补充后，审查仍未全部“通过 / 投机通过”，状态转为**阻塞**（§5），待用户介入处理。
4. 任何一次“补充内容”裁决对应的补充工作（无论类别）完成后，都必须按 §3.3.3 重新拉起完整对抗式审查。

---

# 5. 阻塞语义

1. 触发阻塞的情形：
   - 任一审查子代理给出**阻塞**裁决；
   - 开发任务三次执行未完成且涉及门禁级语义（§2.3）；
   - 补充要求与冻结语义冲突（§3.3.4）；**【2026-12-09 读法，见 §3 顶部框第 2 条】** 这里的「冻结语义」是该主题的历史基线口径；只有当该主题**不存在更晚决策**、或存在而无法判定谁更晚时，这类冲突才构成阻塞。已被更晚决策覆盖的历史语义冲突不阻塞。
   - 同一 Gate 3 次实质性补充后仍未全部“通过 / 投机通过”（§4.3）；
   - 发现与上游冻结文档的语义冲突（记录证据、停止对应任务、不跨 Gate）；**【2026-12-09 读法，见 §3 顶部框第 3 条】** 「上游冻结文档」= upstream 公开契约（`package.json#exports`、宿主 release 既有行为、DSH 官方 API）→ 按 `CORE_SEAM_BLOCKER` 处理；20260829 那四份内部文档不在此列（它们是历史基线，冲突按 §3 框第 2 条判断）；
   - 任务分包 §6 的任一 blocker 类型（`CORE_SEAM_BLOCKER` / `CONTRACT_CHANGE_REQUEST` / `SPEC_CONFLICT` / `DEPENDENCY_BLOCKER` / `TEST_INFRA_BLOCKER`）升级到 Gate 级（阻塞对应 Gate 出口判据）。
   - `CORE_SEAM_BLOCKER` 按开发计划 §32 / 任务分包 §26 处理：最小复现 → 记录 upstream SHA → 定位精确缺失的 public behavior → 证明无既有 public composition path → 分类受影响 feature → **停掉该 feature** → 按固定格式输出（seam 名、Host SHA、Required behavior、Observed public behavior、Minimal reproduction、Affected invariant、可能的 upstream generic seam proposal）。**禁止在 Team 仓库内 patch upstream**。若其阻塞对应 Gate 出口判据 → 按本节转为阻塞；若仅影响非 Gate 关键 feature → 该任务标记 `BLOCKED`（任务分包 §5 状态机），继续其他不受影响的任务，并在下一次用户汇报中报告。
2. 进入阻塞后：
   - **停止一切后续开发**：不跨 Gate，不启动任何“可能先做通”的任务；
   - 在执行日志记录：Gate、触发原因、全部审查裁决与关键证据、重试 / 补充历史；
   - 输出简明的阻塞报告并等待用户介入；**用户未明确解除前，主代理不得自行重试该 Gate**。
3. 用户解除阻塞后，主代理按用户指示从该 Gate 继续（重新拉起完整审查周期），或按上游文档允许的范围内调整计划并记录到执行日志。

---

# 6. 投机通过风险台账

每个给出**投机通过**的 Gate，主代理必须把以下内容记入执行日志的风险台账（§7）：

```text
Gate 编号
风险点描述（源自审查者意见的提炼）
相关文件 / 任务 / 测试证据位置
当时判定“可控”的理由
```

风险台账**只追加**，供后续 bug 排查参考：主代理处理后续 bug 时，必须先对照相关 Gate 的风险台账再定位。

---

# 7. 执行日志

主代理在 `dev/agent-workflow/SESSION_ROUTER_LOG.md`（任务分包 §16 orchestration artifacts 区域）维护**只追加**的执行日志，至少记录：

1. 模型路由核验结果（执行启动时）；
2. 每个任务：任务卡号（`Pn-Tm`）、状态机状态流转（任务分包 §5）、执行次数（1–3）、结果、证据指针；
3. 每个 Gate：Gate 号、`Gx-REVIEW` 任务记录、3 个审查者裁决与关键理由、汇总结果；
4. 投机通过风险台账（§6）；
5. 补充记录：Gate、类别（实质性 / 文档性）、实质性累计次数、内容摘要、兼容性说明；
6. 重审记录：轮次、已执行“不能获知上次审查内容”的确认；
7. blocker 与阻塞记录（如有）：blocker 类型（任务分包 §6）、触发原因与证据、`CORE_SEAM_BLOCKER` 固定格式输出（开发计划 §32）；
8. TODO 列表（§2 跳过的任务）及其关闭记录。

日志随每轮工作落盘提交（随当轮任务 / integration commit 一并提交），不得只保存在会话记忆中。

---

# 8. 无人值守执行纪律

1. 无人值守期间，主代理**不向用户发起中间确认**；用户介入仅发生在：
   - 阻塞（§5）；
   - 改变用户可观察语义的上游文档冲突（按文首冲突裁决顺序记录并报告）；
   - 目标完成。
   - 不阻塞 Gate 出口判据的 `CORE_SEAM_BLOCKER` 不单独停下来等用户：按 §5.1 记录并停掉受影响 feature 后，继续其他不受影响的任务，并入下一次用户汇报。
2. Gate 执行顺序按开发计划 §11（Phase 总览）与任务分包 §10（全局 Phase DAG）：`G0 → G1 → G2 → G3 → G4 → G5 → G6 → G7 → G8 → G9 → G10`，**严格串行**；任何 Gate 未通过，不进入下一个 Phase。**G1 是硬门禁**：G1/G2 通过前不得大规模开发新的 Team capability（开发计划 §11）。Phase 内部任务并行按任务分包 §8 的六个同时条件与 §24/§25 任务簇划分判定；P9 的 UI 任务不得在 P8 的 Remote/DTO 冻结前提前执行（任务分包 §12）。
3. Git 纪律按任务分包 §3：一任务一分支（`task/Pn-Tm-*`）一 worktree 一写者；task 经 review 后由主代理 `cherry-pick -x` 进入 `int/Px-*` integration 分支；Phase Gate 通过后才进入主发布线；**gated 历史禁止 force-push**；LOCKED_SURFACE（任务分包 §3.7）只能由 owner task 修改，其他 worker 必须提出 `CONTRACT_CHANGE_REQUEST` 而非直接编辑；`legacy-team-reference`（a3ab3199 只读 worktree）绝不作为 task branch 的 base（开发计划 §3）。首个正式 release 之前，主发布线分为：`master` = 下一 alpha 的持续开发/集成线，`stable` = 仅跟踪已裁决发布的 RC；RC 修复仍须从 task/int 线经过对应 Gate 后进入 `stable`，不得把未经 RC 裁决的 master alpha 提交直接并入 stable。首个正式 release 后另行裁决长期分支模型。
4. **完成判据**：G0–G10 全部通过、开发计划 §43 Definition of Done 全部可答“是”、First Production Release 定义（开发计划 §40，12 项条件）与 Release Compliance Gates C1–C7（开发计划 §33）通过，并产出最终交付总结。
5. **PR 合并清偿门禁（settle-before-merge，R-DM-1）**【2026-10-29 用户裁决 USER-RULING-20261029B 第 5 项批准入规；本文档改动 = 用户裁决 + 记录，裁决原文见 `docs/plans/memo/unified-baseline-alpha5-20261025/gates/USER-RULING-20261029B.md` §5】：
   1. **禁并标记**：标题或正文标注 `DO-NOT-MERGE` 的 PR **不得合并**。
   2. **唯一放行前提 = 该 PR 上的 dated 清偿记录（settlement record）**：阻断态 PR 提升为可合并，必须以一条 **dated 的 on-PR 清偿记录**为正面前提，且记录四要素齐备：**审查裁决（review verdict）**、**审查者席位与模型披露（seat + model disclosure）**、**报告 / 证据引用（report / evidence citation）**、**该记录所覆盖的 head sha**；缺一即无效，不构成清偿。
   3. **机器拒绝；CI 全绿不解锁**：合并工具与执行合并的主体在阻断状态下必须**机器拒绝**合并；**不得以 CI 全绿单独作为解锁依据**——CI 状态与清偿状态相互独立，CI 通过不是清偿记录，也不产生放行效力。
   4. **阻断状态定义（标记文字与记录的关系）**：阻断状态由「标记存在**或**无有效清偿记录」两者任一构成；**仅删除标记文字而不存在有效清偿记录不构成清偿**，合并仍被禁止。清偿评论是放行的**正面前提条件**，不是阻断的辅助证据。
   5. **不得追改历史**：已发布的清偿记录**不得追改**（编辑、替换、重排均禁止）；更正一律以**新的 dated 评论**发布，原记录保持原样。
   6. **机器执法（settle-before-merge machine gate）**【2026-10-30 外部审计 intake #3 P1-1 落地：§8.5.1–8.5.5 由本项起为机器判定，不再只是人工/代理约定；实现 = `scripts/pr-settlement-gate.mjs`（判决行 `DSH-SETTLEMENT-VERDICT`，exit 0=PASS / 1=FAIL 或 BLOCKED / 2=ERROR 拒绝），由 `.github/workflows/pr-gate.yml` 的 `pr-settlement-gate` 作业在每个 pull_request 运行调用；执行合并的主体读取该判决并机器拒绝（§8.5.3），**CI 其它腿全绿不改变本判决**（§8.5.3 独立性在机器层的重述）】：
      1. **首行匹配法（first-line matching law，#455 三条教训固化为机器律）**：开放态禁并标记仅按两处识别——**PR 标题前缀**、或**正文第一行的原始 ASCII 前缀** `DO-NOT-MERGE`（U+002D 连字符、大小写敏感、token 后不接字母数字）。**正文其余位置的提及一律是散文，不构成标记**（#455 教训一：描述文本被朴素 title+body grep 误触发；教训二：「」角括号包裹仍含原始 token 子串、仍误触发——子串包含不是标记判据；教训三：全角排版变体 `DO－NOT－MERGE`（U+FF0D）是散文、永不作为标记匹配）。散文提及标记词应继续用全角或角括号形式书写，且不得放在正文第一行。
      2. **清偿记录的机器判据（对 §8.5.2 的可执行化，不改变其语义）**：标记不存在时，判决 PASS 要求存在 ≥1 条 PR issue 评论同时满足：**(a)** 其**首行**以闭合集开式起始——`**[dated settlement, <YYYY-MM-DD>…]**` 或 `**[dated label settlement, <YYYY-MM-DD>…]**`（`**` 强调可选，日期分钟位允许掩码字符）；**(b)** 评论全文含 **40 位十六进制 covered head sha**，且该 sha **等于检查时刻** API 返回的 PR head sha。任一不满足即 FAIL：head sha 前进自动使先前清偿失效（覆盖语义由 sha 相等机器判定，无需另行声明作废）；`settlement-linkage` 等非闭合集开式的补充/更正评论不构成机器可判清偿（其信息效力仍受 §8.5.2 四要素约束，但须以合规开式的**新 dated 评论**表达才计入机器判决——与 §8.5.5 更正规则一致）。
      3. **判决语义与边界**：标记存在 → `BLOCKED-BY-MARKER`（对开放中的 PR 该红是**陈述**，不是故障；本条所在 PR 自身亦受检——诚实自举）。未解决审查线程（unresolved review threads）检查由**合并代理**持有，本 gate **不重复实现**，避免同一判据两处演化。无管理员旁路；本执法不依赖也不修改分支保护。测试面（披露）：判决代数 = 脚本内 fixture `--self-test`（同 ci-pr-gate.mjs 惯例，不新增可扫描运行时测试文件）；纯函数单元 = `scripts/pr-settlement-gate.test.mjs`（node:test，scripts 测试惯例，经 `node --test` 由 CI 调用）。

   7. **证据绑定分支禁 rebase（evidence-binding law）**【2026-10-30 外部审计 intake #3 P0 落地；起因 = #458 事件：携带实机 RUN 记录的分支在 boot 之后被 rebase，孤儿化了记录 `bindings.teamSha` 所绑定的 commit；CI EB3-D 正确拒绝验收（RUN_SOURCE_UNRESOLVED）——门有效，损伤在证据可达性。整改为追加式（零历史改写）：`archive/orphan-u7r3-c2-boot12/3/4` 三条 ref 恢复被绑 commit 可达，见 PR #458 dated remediation note】：
      1. **律**：任何**已提交实机 RUN 记录（或其它以 commit sha 为绑定键的证据）**的分支，自该记录入库之时起**禁止 rebase / force-push / 任何历史重写**；前进只允许 forward-merge（`git merge` 目标基线）。绑定 sha 在远端不可达 = 该证据作废；作废的证据不能靠编辑记录抢救。
      2. **违规整改唯一正道**：以**追加 ref**（如 `archive/*`）恢复被孤儿化 commit 的可达性，并贴 dated 披露（时间线、定性、纠正措施）；禁止反向操作（编辑 run-record 的 bindings、重跑覆盖旧记录、静默删除证据）。
      3. **协调者与工具义务**：向携带已提交 RUN 记录的 lane 下达「刷新/rebase」类指令时只允许 merge；合并链与刷新的自动化实现必须走 merge 路径。清偿关联评论（head 前进后补发）必须机器审计 `settled-head → new-head` 为**纯前进 + PR-owned 路径零差异**（本仓实现 = `.artifacts/ops/linkage-settle.sh`），任一不满足即拒绝补发并退回重审。

   8. **时钟锚点律（R-CLOCK-1）**【2026-10-30（真实 UTC）外部日常审计 intake 落地；排查证据与历史标签映射正本 = `dev/agent-workflow/gates/CLOCK-ANCHOR-20261030.md`】：
      1. **唯一权威时钟** = 执行体本机 `date -u`（经与 GitHub 服务端 Date header 同场实测一致，偏差 <30s）；一切**新** dated 锚点（日志头、清偿开式、boot 预登记、dated 文件名/分支名/证据目录名、ledger 行）**必须取书写时刻的 `date -u`**，禁止从会话上下文/摘要/前文叙事继承日期分量。
      2. **历史会话日历标签冻结为标识符**：2026-10-29 21:44Z … 2026-10-30 窗口内主 Agent 产生的 +1 天日期标签（`USER-RULING-20261031`、`BOOT-BUDGET-20261031C`、`*-20261031` 分支/证据目录、若干日志头等）**不改名**（名称已被律条/证据/PR 大量引用，改名=断链）；其日期分量的真实 UTC = 标签−1 天，逐条映射见勘误正本 §3；引用这些名称时日期语义以映射为准，「10-31 的裁决」的唯一含义 = 真实 2026-10-30 下达的 USER-RULING-20261031。
      3. **机器判据不受影响之确认**：`pr-settlement-gate` 的覆盖判定 = covered head sha 40-hex 相等，不读取日历分量；现存全部清偿开式经抽验均为书写时真实 UTC。本条不追溯改写任何 published 文本（append-only）。

9. **本地内环 L0（`pnpm ci:local`）**【2026-11-03 接管轮补入；实现 = `scripts/ci-local.mjs`，选择律由 `scripts/ci-local.test.mjs` 钉住并由 ci-integration 的对应 leg 收集】：
   1. 推送前跑 `pnpm ci:local`（默认 `--base origin/master`）。它执行 docs 探针、`docs:sync --check`、CI 形状检查、`pnpm typecheck`，以及**本次改动牵连到的**测试，不执行 census，也不合成 merge tree。
   2. 退出码是判据：**0 = 选中的检查全过；1 = 选中项失败；2 = 覆盖未定**。`2` 不是故障也不是通过——有改动是本工具无法命名爆炸半径的路径（未知根文件、共享测试设施、CI 族），此时必须推送让 L1/L2 覆盖，**禁止把 `2` 当绿灯、也禁止用 `--no-tests` 把它变成 `0`**。
   3. L0 绿 ≠ 可合并。合并判据只有 `ci-required` + `pr-gate` + `pr-settlement-gate` 三个必需上下文（§8.5）。

10. **CI 分层接管后的执行流（2026-11-03 用户裁决入规；CI 本身本轮不改）**：
    1. **三层语义**：**L0** 本地内环 `pnpm ci:local`（秒级，推送前必跑，判据见 §9）；**L1** 草稿轮 = draft PR 上的 `ci-required`（≈2.5 分钟，`ci-census` 显式 **skipping**，聚合 **fail-closed 红是设计**）；**L2** Ready 轮 = 非草稿且无延迟标签（≈19 分钟，census 真跑）。**必需上下文三个**：`pr-gate`、`ci-required`、`pr-settlement-gate`；分支保护为 strict，落后 master 必须 update 后重跑，旧绿灯不作数。
    2. **修复循环留在草稿态**：PR 一律 `--draft` 创建，**绝不直接开 Ready**；每次 push 只付一次 L1，**L1 绿之前不标 Ready**。L1 期间核对的是**形状**而不是“总绿”：`ci-census=skipping`、`ci-required=failing`（fail-closed）是草稿态的正常形态，`ci-required-deferred` 红才是其它层真红。
    3. **状态切换一次只做一个**（draft/ready/label 之一），等该轮跑完再做下一个；GitHub 的 pending 顶替会取消中间 run，判定随之丢失。
    4. **标 Ready 之前先发 dated settlement**（覆盖**最终** head 的完整 40-hex），**再** `gh pr ready`；顺序颠倒就要额外重跑 settlement 作业。head 前进一位即机械作废（§8.5.6.2）。
    5. **红轮归因树**：`ci-census` 红先**同 head 重跑该 job 一次**（`gh run rerun --job <job-id>`，不是整个 workflow），两次 attempt 的 transcript 都保留；**连续两次红 = 回归**，停下报告，禁止进基线或放宽规则。其它层红读 job 日志再修，草稿态优先。`BEHIND` 一律 `gh api -X PUT …/update-branch -f expected_head_sha=<40-hex>` 立刻更新，并意识到 settlement 随即失效。绿了尽快合并。
    6. **推送前预检除 L0 外必跑**：`node scripts/eb3-evidence-guard.mjs --new-since origin/master`（失败含义 = 新增裸 census capture 或 >1 MiB 未登记文件；修法 = 移到 gitignored 位置，确需大文件则进 `dev/ci/evidence-large-allowlist.json` 并写 reason）、`node scripts/ci-pr-gate.mjs --only graph-parse,state-freshness,blueprint-fence,lint-identities`、`node scripts/eb3-ci-required.mjs`；涉及 `packages/` 时用 `pnpm ci:local --json` 确认 `plan.vitest` 真的选中该包。
    7. **禁止为变绿**：`--no-tests`、放宽 union 判定、把用例塞进老红基线、绕过 settlement、管理员权限合并。做不到就停下报告。
    8. **§7 的停工上报条件扩展到本流程**：census 同 head 连续两次红；需要改 `.github/workflows/`、`dev/ci/`、`scripts/eb3-*` 或分支保护（本阶段一律不做）；需要 force-push/rebase 带证据的分支；同一 PR 超过 3 次 L2 仍红或同一 PR 内同一项故障连续 2 小时没有实质进展（2026-12-13 owner 裁决，取代单 PR 总时长限制）；三条硬规则冲突。
    9. **合并动作**：先核对 `mergeStateStatus=CLEAN` 且 head 未变，再 `gh pr merge <n> --squash --match-head-commit <40-hex>`，合并后确认 master 前进，并把 run id / 判定行写进 evidence README。
11. **草稿优先 PR 状态机（R-DRAFT-1）**【2026-11-13 owner 裁决（经协调席转达 landing 席）；起因 = L2 census 实测 **≥24 min、排队后 30–40 min**，而 Ready 后每次 push 都会重付 census 并让 settlement 机械失效（§8.5.6.2）——把修复循环留在 L1 是唯一的成本正确解。**本条为协议增补，不改 CI 配置、分支保护或 Required 上下文**；完整判据表与解释表正本 = [`docs/runbooks/PR-DRAFT-FIRST.md`](runbooks/PR-DRAFT-FIRST.md)】：
    1. **一律草稿创建、草稿态只付 L1**：PR 用 `--draft` 创建；草稿态只跑四层 + deferred（`ci-census=skipping`、`ci-required=failure`（fail-closed）、`ci-required-deferred=success`）——这是**正常形态**，不是故障。
    2. **C1–C7 全满足才 `gh pr ready`，且只 ready 一次**：C1 变更完成（无未推送提交）/ C2 与 master 同步（落后则**草稿态** update-branch）/ C3 L1 四层 + deferred 全绿 / C4 独立 review PASS 且每条 finding 带证据关闭（无独立席位时必须在 settlement 中**如实披露**）/ C5 文档与证据已更新 / C6 **settlement 先写**（覆盖当前 40-hex、引用 run id 与证据路径）/ C7 head 冻结。
    3. **Ready 后禁止 push**：head 冻结，`--match-head-commit` 钉住合并。确需改动：`gh pr ready --undo` → push → 等 L1 → 重写**新的** dated settlement → 再 `gh pr ready` 一次；**禁止** Ready 态直接 push 后补 settlement（census 重付 + settlement 已失效）。
    4. **一次只做一个状态切换**（draft / ready / label）；Ready 轮期间不 push、不改 label、不切换 draft，否则 pending 轮被顶替、判定丢失。
    5. **合并判据不变**：仅 `pr-gate` + `ci-required` + `pr-settlement-gate` 三个上下文在**同一 head** 上 success，且 `mergeStateStatus=CLEAN`，才执行 `gh pr merge <n> --squash --match-head-commit <40-hex>`。
    6. **禁止为省时而绕过**：`--no-tests`、提前 Ready、最终 head 上 `ci-defer-full`、管理员权限合并、取消非 superseded 的 run。取消**已被顶替**且占着 per-ref 并发槽的 run 是允许的，但必须在 PR 上留注。
    7. **时限纪律**：正常路径 **恰好一次 L2**；仅当同一 PR 的同一项故障连续 2 小时没有实质进展时，才因排查时限按 §7 停工上报。以该故障最近一次可核验的进展为起点，不累计其他故障的排查时间，不靠加轮次、放宽判定或跳过 census 解决。
