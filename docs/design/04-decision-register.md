# 04 — 主题裁决登记（T1–T15）

<!-- authority-superseded: none — 本卷由 2026-12-09 owner 权威裁决直接产生，是 `docs/design/` 的主题索引 -->

> 本篇不承载任何 `T<n> #<m>` 的承载清单（本卷即登记行本体，T1–T15）。其余 24 篇各自声明所承载的行。先按目标线限定适用条目，再据 §2 的当前裁决、出处和被取代版本判定。§3 保留维护线争点，重构线的取代关系与余下 OPEN 见 T15。
>
> 本卷登记**裁决**，不登记交付状态。「已发货 / 已推送 / 在 tag 里」是状态，出处是 `docs/STATUS.md` 与 `dev/agent-workflow/SESSION_ROUTER_LOG.md`，不是本卷。

## 0. 使用规则

### 0.1 本卷的地位

`docs/design/` 是本仓唯一的权威设计集（owner 2026-12-09 裁决，落点见 `AGENTS.md` §文档权威序「权威落点」）。本卷是该集里**唯一按主题组织**的一卷：20–32 各卷按对象/机制讲清"是什么、为什么"，本卷按**问题**给出"当前是哪一条"。两者冲突时以本卷为准——因为本卷逐行携带**决策日期**，而各篇正文不携带；各篇因此必须在篇首标明自己承载哪些登记行（见 §7 的维护规则）。

### 0.2 判定规则（与 `AGENTS.md` 镜像）

同一适用线、同一主题以**最晚出现的那一次决策为准**（last decision wins）。文档自称「冻结 / final / 语义唯一权威 / 只读」不构成例外。五条判定细节：

1. **载体不设等级，时间才是等级**：`docs/plans/finished|active|memo|issue-fix|third-party/`、`dev/agent-workflow/SESSION_ROUTER_LOG.md`、ADR 与 `dev/engineering/registry.yaml` 的决策登记、已合并 PR 的描述与审查结论，都是合法出处；跨载体冲突按决策发生日期排序。
2. **沉默不是废止**：后出现的文档没提到某主题 ≠ 该主题作废。只有显式的「取代 / 否决 / 停用 / supersedes / 不再适用」才构成废止，且必须写清替代出处。
3. **同日或日期不可判定** → 载体兜底：(a) owner 当轮裁决 > (b) 已合并的计划 / ADR / 决策登记 > (c) memo / 设计草案 > (d) 一次性分析、审查意见、第三方建议。仍判不了 = **OPEN**（§3），禁止按方便实现的那份办。
4. **外部约束不被覆盖**：upstream 公开契约（`package.json#exports`、宿主 release 内的既有行为、DSH 官方 API）是外部事实；内部决策与它冲突时，冲突本身按 `CORE_SEAM_BLOCKER` 处理。
5. **两层互不越权**：执行协议层（谁执行 / 几次 / 门禁 / 状态流转）与设计裁决层（产品行为 / 架构 / UI / 约束）各自内部按"最晚者胜"，互不覆盖对方的主题。本卷只登记设计裁决层。

### 0.3 引用形式（稳定 id，永不复用）

每条裁决的 id = 主题 + 该主题表内的 `#`（例：`T3 #7`、`T10 #19`）。**id 一经发布即固定**：某条裁决被后来的决策推翻时，**原来的行原地改写**（id 不变），旧结论连同其出处与日期移入该行的「被取代的历史版本」列。因此"引用 `T3 #7`"永远指向同一个问题，即使答案换过。

### 0.4 合并口径（本卷的计数与去重规则）

- **来源与条数**：本卷由 2026-12-09 的一轮全仓调查合成，调查覆盖七类载体，与 §0.2 判定细节 1 的载体清单一一对应：`docs/plans/finished/`、`docs/plans/active/` 与 `docs/plans/paused/`、`docs/plans/memo/`、`docs/plans/issue-fix/` 与 `docs/plans/third-party/`、仓库顶层与 `docs/` 下的现存文档、`dev/agent-workflow/SESSION_ROUTER_LOG.md` 与 ADR / `dev/engineering/registry.yaml` 的决策登记、已合并 PR 的描述与审查结论。七类分别为 59 / 44 / 35 / 44 / 79 / 41 / 26 条，合计 328 条候选，按 `###` 条目块重数为 323 条（`s2` 自报 34 实有 44；`s7` 的标题把 `T3/T4` 双计，重数后拆出 26）。`docs/design/` 自身不计入——它是被审理对象，不是裁决出处。重数与去重后得到 **当前裁决 232 条 + 被取代的历史版本 36 条 + OPEN 25 条**（2026-12-09 第 229 轮补登第 26 项 OPEN，故 §3 现有 26 条；前 25 条是那轮调查的产物）。调查产物本身是 gitignored 的过程文件，不入库；本卷是它们唯一入库的结论形态。**2026-12-09 复核（同一日、同一卷）**：§3 的 26 条争点按 §0.2 判定规则重新分级，7 条可由现行规则直接结案（结论与依据见 §3.1），留在 §3.2 等 owner 的是 **19 条**。上面 26 条与下面 §1 表里的 25 都是**调查时点的计数**，保留不改写——它们记录的是那轮调查产出了什么，不是当期还剩多少待裁决；当期 OPEN 数以 §1 表与 §3.2 为准。
- **去重规则（四条，按优先级套用）**：① 同一主题 + 同一决策日期 + 同一结论 → 合并为一行，出处取更完整者为主、其余并列出处（例：2026-12-09 权威序同时出现在顶层文档与执行日志两侧；宿主基线 pin 同时写在已归档计划与执行日志里）；② 同一主题但结论不同 → 只留最晚一条，更早的进「被取代的历史版本」列，并写清它当时的结论（不写"被更新"了事）；③ 逐字重述不算新裁决——`docs/design/` 把 memo/计划里的裁决原样重写时，保留最早日期并把重述处列进出处；④ 「同一主题」的判据是**回答同一个可判定问题**，不是共享关键词：两条都提 `bash`，但一条讲「审批看不看脚本内容」、一条讲「PTY 是否持久」，属两个主题，不合并。
- **未能 1:1 对账的部分**（以下是**那次调查时点**的账，不是本卷当前口径；当前数字见 §1）：T1–T12 的 323 块 → 236 行 + 42 个被取代版本 + 19 个 OPEN = 297（T13 的 12 条产品级裁决不在那次逐块调查里：来源是 2026-08-29 两份产品正本的逐节回读，单独计入、不参与该对账）。差额 26 块有三类去向，均可在表内定位：(a) 同一裁决被两份载体重复记载（同一条既写在计划里、又写在执行日志或 PR 里），合并进同一行（上列①②）；(b) 某些「历史版本」没有独立条目块，而是从被取代条目的正文里提取成「被取代」列的陈述；(c) 同一行同时吸收两条被取代结论时只算一个被取代版本。**逐主题表才是账本**：每一行都能回溯到具体产物的具体条目块，本节只给口径与总数。
- **拒收与降格的条目**：`docs/design/` 自身的逐篇体检工作单整份（它是工作单，不是裁决）；「已发货 / 已推送 / 在 tag 里」类交付事实不进表（它们是状态，登记在 `docs/STATUS.md` 与 `SESSION_ROUTER_LOG.md`；唯一例外是「设计裁决已在代码里落地」这类事实，写进备注）；`registry.yaml` 的 `implementation_status: merged` 只说明 PR 合并事实，不构成"该决策被采纳"；ADR 的 `decided` 日期不等于生效日期，不单独作为日期依据；`T12` 的「停止为未完成项新增治理机制」在调查产物里只有标题、无「裁决」正文，按标题逐字登记并在备注标明该缺陷。

## 1. 总览

| 主题 | 当前裁决条数 | 被取代 | 维护线 OPEN | 最早 | 最晚 |
| --- | --- | --- | --- | --- | --- |
| T1 | 17 | 4 | 2 | 2026-08-29 | 2026-11-03 |
| T2 | 18 | 9 | 0 | 2026-08-29 | 2026-12-12 |
| T3 | 26 | 5 | 3 | 2026-08-29 | 2026-12-08 |
| T4 | 12 | 5 | 1 | 2026-10-07 | 2026-11-20 |
| T5 | 19 | 5 | 6 | 2026-10-22 | 2026-12-08 |
| T6 | 21 | 5 | 2 | 2026-08-29 | 2026-12-12 |
| T7 | 17 | 2 | 2 | 2026-08-29 | 2026-12-08 |
| T8 | 8 | 1 | 0 | 2026-08-29 | 2026-12-08 |
| T9 | 15 | 2 | 3 | 2026-08-29 | 2026-12-08 |
| T10 | 22 | 4 | 0 | 2026-08-29 | 2026-12-14 |
| T11 | 29 | 7 | 0 | 2026-08-29 | 2026-12-09 |
| T12 | 38 | 3 | 0 | 2026-08-29 | 2026-12-09 |
| T13 | 12 | 8 | 0 | 2026-08-29 | 2026-12-12 |
| T14 | 3 | 3 | 0 | 2026-12-10 | 2026-12-10 |
| T15 | 7 | 7 | 0 | 2026-12-18 | 2026-12-18 |
| 合计 | 264 | 70 | 19 | 2026-08-29 | 2026-12-18 |

合计按 §2 的唯一行号计，包括仅限重构线的 T15 七条。被取代列按有实际历史陈述的行数计，排除破折号开头的备注与明写未被取代的单元。日期取决策日期栏以完整日期开头的 242 行。OPEN 沿用 §3.2 的原编号，重构线保留的三项见 T15，不重复加总。

## 2. 逐主题登记

### T1 对象模型与身份

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | Team 对象模型分三层且永不合并：静态定义（`TeamBlueprint`/`LeaderTemplate`/`MemberTemplate`）、动态实体（`TeamSession`/`LeaderInstance`/`MemberInstance`）、耐久权威 `TeamDomain`。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:243-292`；`docs/design/20-object-model.md:1` | 2026-08-29 | owner | —（`docs/design/20` 于 2026-12-08 逐字重述，重述不算新裁决） |
| 2 | 成员运行时身份 = `(rootSessionId, instanceId)`；`templateId`、`label`、`groupId`、`memberId` 都不是身份字段。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:62`、`:741-751`（身份定义）、`:753-761`；`packages/contracts/CHANGELOG.md:83-85`（`LEGACY_FORBIDDEN_FIELDS=['memberId']`）；`docs/design/20-object-model.md:119` | 2026-08-29 | owner | 更早写法「`memberId` 同时充当定义与运行时 identity」（同出处 `Architecture:62` 旧语义列）→ 被「`templateId` 静态 / `instanceId` 运行时」取代，理由：静态定义 id 无法区分 0..N 个实例 |
| 3 | `groupId` 是可选的 opaque 分组元数据：无身份、无 owner、无状态机、无权限、无生命周期、无完成语义。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:889-919`、`:2875` | 2026-08-29 | owner | — |
| 4 | 每个 `TeamSession` 恰好一个 `LeaderInstance`，它就是 Root Agent/Session：无 `childSessionId`、不能另生 leader、不能独立 archive 或 dispose。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:680-725`、`:2868-2870` | 2026-08-29 | owner | — |
| 5 | Team 模式不存在 Team 专属 `SessionEvent` 词汇，也不得以 legacy `SessionEvent` 作 durable 权威（成员绑定 / pending control / 进度 / 消息一律以 `TeamDomain`/`TeamLedger` 为准）。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:58-60`、`:1028-1048`；`dev/agent-workflow/SESSION_ROUTER_LOG.md:5150`；`docs/migration/reuse-map.md:156` | 2026-08-29（2026-10-07 复核为显式非发现） | owner | — |
| 6 | 不得 import `@deepseek-ai/dsh-team*` 旧包，也不得把 legacy `packages/team` 源码复制进 vNext（authority 隔离）。 | `docs/migration/reuse-map.md:155`；`dev/agent-workflow/SESSION_ROUTER_LOG.md:5150` | 2026-08-29 | P0 迁移调查（owner 阶段计划） | — |
| 7 | legacy 的 7 条全局假设 G1–G7 不得带入 vNext：G1 `memberId` 身份、G2 `SessionEvent` 为权威、G3 continuable subagent、G4 cwd/roster 等。 | `docs/migration/legacy-behavior-inventory.md:14-22`（G 表；`:12-13` 是该节的引言与空行）；`docs/migration/reuse-map.md:156-162` | 2026-08-29 | P0-T4 调查 | — |
| 8 | 进程内 registry / activation / pending / progress Map 只能作 cache，且必须声明 cold-safe 重建；不得把 legacy member 原语搬进 vNext。 | `docs/migration/reuse-map.md:159-160` | 2026-08-29 | P0 迁移调查 | — |
| 9 | B 级（REWRITE）复用必须先写 vNext 目标类型再落地，绝不反向（先搬 legacy 形状再改）。 | `docs/migration/reuse-map.md:161-162` | 2026-08-29 | P0 迁移调查 | — |
| 10 | legacy `TeamTasks` 看板不是任务 DAG / workflow 权威，vNext 命名为 Activity。 | `docs/migration/legacy-behavior-inventory.md:139` | 2026-08-29 | P0-T4 | — |
| 11 | 既有 legacy Team Session 只读（「最终冻结 2A」）：可打开历史 Session 读原生 Chat/Trajectory，禁止自动就地迁移。（仅维护线，重构线见 T15 #7。） | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2493-2565`、`:2536` | 2026-08-29 | owner | — |
| 12 | `docs/migration/` 的 legacy 清单与 reuse map 是 Class A 只读证据，不是需求来源。 | `docs/migration/legacy-behavior-inventory.md:1-10`；`docs/ROUTER_RULES.md` §文档权威序；`AGENTS.md` §文档权威序末段 | 2026-08-29（2026-12-09 定位重申） | P0-T4 / owner | — |
| 13 | `contextPolicy` 语义：`persistent` 是默认（同一 instance 后续 work 继续同一 child Session，禁止静默换 Session）；`fresh_per_delegation` 是实例创建策略而非同一实例的上下文切换。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:830-885` | 2026-08-29 | owner | — |
| 14 | contracts v1 语义已冻结；任何语义变更必须走「新版本 v2 + 新 `schemaVersion` + 显式授权 + 主代理消费前批准」三步。 | `docs/contracts/freeze-confirmation.md:12-20`；`packages/contracts/CHANGELOG.md:151-160`（Freeze rule 原文三步）、`:94-112`（该规则已被行使过一次：v2 LeaderInstance record） | 2026-08-30（冻结动作 2026-08-29） | task P3-T1 / P3-T6 | —（其中「显式授权 = 改四份 20260829 文档」这一分支已被 2026-12-09 授权来源改写，见 T12 第 1 条；v2-only 与主代理批准两条不变） |
| 15 | Blueprint v4 的 `toolBindings[].owner` 表示工具作者来源（映射为 `authoringOwner`），不是 Member 身份；成员调用绑定必须取自可信 `TeamDomain`。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:94`（`owner → authoringOwner` 的正句）；`IMPLEMENTATION-PLAN.md:21`；`ADR.md:121`（只说它是既有 v4 词汇、只做 parse/freeze/hash） | 2026-11-03 | owner | 「`owner` 即 MemberIdentity 别名」的读法作废（`ARCHITECTURE.md:94`）：`owner/name` 是工具坐标，不是 actor 坐标 |
| 16 | 上下文默认隔离：Member 默认不继承 Leader 完整 transcript 或 sibling transcript；跨 Member 信息共享必须是显式 relay / context transfer；`Start Team from Here` 是 one-shot frozen handoff，不授予源 Session 的 live retrieval。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2913-2915`（不变量 58–60）；正文 = `docs/design/20-object-model.md` §3.7 | 2026-08-29 | owner | 无（沉默不是废止）：`context` 字段的 `persistent` / `fresh_per_delegation` 语义是另一条裁决（本表 #13），与「默认不继承」不冲突——前者选 Session 复用策略，后者定可见信息边界 |
| 17 | 分叉三层各有确定形态：Root Team fork = 同一 Blueprint 快照 + 零 MemberInstance；Member child fork = 普通独立 AgentSession；`.dsh/teammates` 只能作为 snapshot-on-create 的 legacy Blueprint 输入。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2916-2918`（不变量 61–63）；正文 = `docs/design/20-object-model.md` §3.8 | 2026-08-29 | owner | 「fork 会复制成员运行时状态」与「`.dsh/teammates` 可作 live registry」两种读法作废（`Architecture:2918`、`:2921-2922` 的 live cwd-driven mutable TeamRegistry 禁令） |

本主题 OPEN 2 条（#835 幻影 anchor team；`team-root` 产品语义），见 §3 第 1、2 项。

### T2 蓝图语言与版本

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | `schemaVersion` 必须是正整数，否则 `SCHEMA_VERSION_UNSUPPORTED`；「从未定义的版本」与「已定义但需迁移的版本」是两类不同处置，不得合并成「忽略」。 | `docs/design/21-blueprint-language.md:32-37`、`:51`；`packages/domain/blueprint/src/schema.ts:166-181`；`packages/domain/blueprint/src/validate.ts:1310-1321`；裁决原始载体 `docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:769-774`（A1-21） | 2026-10-07（A1-21；`docs/design/21` 2026-12-08 只是逐字重述） | owner（A1-21） | 20260829 基线里蓝图根本没有 `schemaVersion`、只有「语义类别」清单（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:346-389`@2026-08-29）→ 该写法已不成立 |
| 2 | 新文档使用 v6，运行集为 `[3,4,5,6]`，已定义集合为 `[1..6]`，1、2 仍退役。（仅维护线，重构线见 T15 #3。） | T2 #18、`docs/BLUEPRINT-VERSIONS.md:10-11`、`packages/domain/blueprint/src/schema.ts:95`、`:121` | 2026-12-12 | owner 当轮裁决及实施 | `[1,2,3] → [3]`（版本桥关闭，`dev/agent-workflow/evidence/a4-pr7/7-8-dist-rebase/STALENESS.md:24` 记 #172 / `f0485b15` / 2026-10-08；集合值未逐字取证）→ `[3,4]`（PR #324 / `ee49c4c0`@2026-10-18，`docs/blueprint-authoring.md:193-196`）→ `[3,4,5]`（R131 在 2026-12-03 已确认，`dev/agent-workflow/evidence/r131-trial/11-version-facts.txt:4-6`）→ 本轮为保持旧表闭合，添加 v6 |
| 3 | `docs/BLUEPRINT-VERSIONS.md` 是唯一版本表；任何其他文档只链接它、不得复述版本表，别处出现第二张表即判缺陷。 | `docs/BLUEPRINT-VERSIONS.md:3-6` | 2026-12-03 | owner（Round 131） | — |
| 4 | 一份蓝图文档恰好一个 `schemaVersion`；不存在版本共存，也不存在「就地升级」。 | `docs/BLUEPRINT-VERSIONS.md:16-31` | 2026-12-03 | owner（R131） | — |
| 5 | v4 = `schemaVersion: 4` = v3 核心 + 可选 `toolBindings` 执行治理族；启用方式是单点翻转 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS`，v4 的 validate 分支委托给冻结的 v3 校验器。 | `docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:23-54`（`:49-52` 当时的描述）、`:107-111`；`dev/agent-workflow/SESSION_ROUTER_LOG.md:11854`；`docs/BLUEPRINT-VERSIONS.md:38`；`packages/domain/blueprint/src/blueprint-v4.ts:60`、`:87` | 2026-10-18（翻档并合 PR #324 `ee49c4c0`；ADR 内的 `2026-10-22` 是它的历史 banner） | PR-review（正式 Schema ADR） | ①候选 ADR 关于「仅 v3 生效」的三处状态陈述作废（`ADR-CANDIDATE-blueprint-schema-vnext.md` → 仅 v3 生效）；②ADR 当时把 v4 描述成「v3 + `toolBindings` only」，**第二个专属族 `memberIoCeilings` 落地后该描述不再完整**（`BLUEPRINT-VERSIONS.md:38`、`blueprint-v4.ts:87`）——两个专属族并存才是当期 v4 |
| 6 | v5 在 v4 上继承两类 I/O 规则，新增可选 `reviewRouting`，v6 继续沿用。 | `packages/domain/blueprint/src/blueprint-v5.ts:41-53`、`docs/BLUEPRINT-VERSIONS.md:37-39` | 2026-12-12 | T2 #18 | 2026-11-04 的休眠记录（`docs/plans/memo/alpha6-review-separation/implementation-status-20261104.md:128`）只描述当时的 PR #584。R131 已记录激活，见 T2 #2、#7。 |
| 7 | v5 和 v6 **省略**可选族仍是合法文档（只关闭 Alpha.6 路由）；只有「文档自行 opt-in 了 `alpha6ReviewRouting: true` 却没写或关掉该族」才按 `ADMISSION_ALPHA6_ROUTING_REQUIRED` 拒绝，不得静默降级；受治 trial 蓝图必须是 v5 或 v6 且 `reviewRouting.enabled: true`。 | `docs/BLUEPRINT-VERSIONS.md:25-26`、`:37-38`、`:60`（`ADMISSION_*`）；`dev/agent-workflow/SESSION_ROUTER_LOG.md:11872-11874`；`docs/TRIAL-GUIDE.md:999-1000`；`docs/trial/trial-team.v5.yaml` | 2026-12-12 | owner（R131）/ 主代理执行 | `trial-team.v4.yaml` → 被 `trial-team.v5.yaml` 取代（R131，2026-12-03），本轮新增 v6 独立修订并保留 v5，见 T2 #18 |
| 8 | 复用 v4 蓝图 I/O 词汇时不重解其 `owner`（工具作者来源，非 MemberIdentity）、不静默强转 `network:restricted`、不因此自动要求 v5 重写；进程绑定的 I/O 限制按 T2 #18 检查并执行。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:121`；`IMPLEMENTATION-PLAN.md:21`（PR #531 body 在仓内无副本，不单独作证） | 2026-11-02（PR #531 合并）/ 2026-11-03（正文） | lead | — |
| 9 | 只保留一套 authority-envelope 文法与代数（`teamHardEnvelope` 与 mutation envelope 是同一文法的两份文档），以加性方式进入 Blueprint v3。 | `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:84-101`（§3.3「Shared envelope rule grammar」给出两份 envelope 共用的规则形状，是「唯一一套文法」的仓内原句）；`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:163-183`、`:442`（交集代数）；`PR #74 body:1`、`body:9-11`（A4-PR1 描述，非仓内文件，仅作旁证） | 2026-10-06 | lead | —（「别名在 PR7 消亡」属实现细节，非裁决） |
| 10 | Blueprint identity 由 `blueprintId + revision + contentHash`（+ source/metadata）定义；文件路径 / workspace / cwd / displayName 都不是身份。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:308-331`、`:391-446`、`:2865-2867` | 2026-08-29 | owner | — |
| 11 | 「冻结」指蓝图文档在运行时是权威（创建 team 时以它为准），不是 OS 只读位；要改就出新 revision，不得就地编辑已用文档。 | `docs/blueprint-authoring.md:53-71`（该文件无 dated banner，`2026-09-11` 无法从载体核出 → 实为 undated） | undated | blueprint 作者文档（阶段裁决） | — |
| 12 | 某蓝图是否 frozen 只由 registry 决定，不扫描 TeamSession 反推；同 revision 一旦冻结进运行时注册表，再次保存即被拒绝。 | `docs/plans/issue-fix/issue#2/dsh-agent-team-alpha2-blueprint-loading-parallel-repair-plan.md:117-121`（frozen 只由 registry 决定）、`:104-115`（frozen 后同 revision 内容不可再改变 ⇒ 修改须用新 revision） | 2026-10-07 | lead | — |
| 13 | 蓝图目录按需扫描（scan-on-demand），不引入文件 watcher 与第三方 parser 依赖。 | `docs/plans/issue-fix/issue#2/dsh-agent-team-alpha2-blueprint-loading-parallel-repair-plan.md:156` | 2026-10-07 | lead | — |
| 14 | 草稿文件（`*.draft.yaml`/`*.draft.yml`）在索引扫描时被忽略，永不进目录、永不算重复；不引入 draft workflow / state machine。 | `docs/plans/issue-fix/issue#2/dsh-agent-team-alpha2-blueprint-loading-parallel-repair-plan.md:132-138`、`:614`（`:100` 只支持「不引入 draft workflow / state machine」这半句） | 2026-10-07 | lead | — |
| 15 | Template 能力声明是关闭式五块 `capabilities: { teamTools, builtinToolDeny, skills, mcp, permissions }`（`teamTools` / `skills` / `mcp` 为 `allow(items) \| deny`，`builtinToolDeny` 为精确名黑名单）。 | `docs/plans/finished/0.1.1-alpha-roadmap-memo.md:69-100`（原文自述为「建议最小形式」，不是裁决句；关闭性由后续 schema 落地固定） | undated（alpha.1 阶段） | owner | memo 当时写的四块（无 `permissions`）是 alpha.1 的最小形式；v5 落地的关闭集为五块（`packages/domain/blueprint/src/schema.ts:361-367`）→ 以五块为准 |
| 16 | Template 的 `permissions` 块闭合为 `default` + 三条 lane `allow`/`ask`/`deny`，每条 = 资源匹配 + effect；`allow` 不得作 `default`。 | `docs/plans/finished/0.1.1-alpha.2-detailed-development-plan.md:15-70`、`:76-100` | undated（alpha.2 阶段） | owner | 字段形状后被逐代重述（`docs/design/23-permission-layers.md`@2026-12-08 → 五层事实源 L0–L4；`docs/design/24`、`25` → 加载期算式与单次判定式），三 lane 与 `deny` 终态不变 |
| 17 | `docs/blueprint-authoring.md` 的「{3,4} 双解析窗口」段是历史，当期口径以 `BLUEPRINT-VERSIONS.md` 为准。 | `docs/blueprint-authoring.md:177-190` | 2026-12-03 | 文档维护者（R131 同步） | 「双解析窗口 = 当期语法」的写法作废，见同出处 |
| 18 | v6 只新增团队顶层可选 `sandboxBackend`，仅收 `landlock` 或 `bwrap`，缺省固定 Landlock，静态及运行时均拒绝不相容的进程权限，不自动改选。（仅维护线，重构线见 T15 #3。） | 2026-12-12 owner 当轮直接裁决、`docs/design/21-blueprint-language.md` §2.17 | 2026-12-12 | owner | `docs/plans/active/alpha5-sandbox-first/PTY-SANDBOX-BACKEND-IMPLEMENTATION-PLAN.md:26` 早期草案的自动选择建议会让同一份省略配置改变后端，已由固定默认值取代。v5 及更早版本仍不接受该键。 |

本主题 OPEN 0 条：原 1 条（`docs/blueprint-authoring.md:195` 仍写 `[3,4]`）已结案——那段是 2026-10-18 的 dated 溯源块，不是当期主张，晚于它的 R131（2026-12-03）把版本表重排为 `[3,4,5]`。结论见 §3.1 第 3 项。

### T3 权限分层与算子

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | L0–L4 是上界链而非执行时序：L0 最外层、L4 最贴执行，层间是 `上界(outer) ⊇ 上界(inner)` 的包含关系，L4 只能再确认 L3 的判词、不能改写它。 | `docs/design/23-permission-layers.md:9`、`:11` | 2026-12-08（读法的编纂日；更早的硬约束「每步只能收窄」见 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:182-198`@2026-10-07） | lead（文档集编纂） | —（2026-12-09 复核撤回了一处误记：本行曾称 20260829 的 `P_effective = P_externalHard ∩ P_capabilityExistence ∩ P_TeamResolved` 把层读作计算顺序，但该式是纯合取（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1506-1510`），本身不含时序主张，与本读法相容，故**不存在被取代的旧读法**） |
| 2 | 权威梯级 `RuntimeAuthority = 'member' \| 'leader' \| 'human-user' \| 'human-admin'`，严格序 member < leader < human-user < human-admin。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:333-341` | 2026-10-07 | owner（ADR Accepted） | — |
| 3 | 三个 effect 语义：`allow` 直接执行、`ask` 不直接授权但可进审批 case、`deny` 是终态 Team 策略禁止且不自动生成审批 case；`ask` 不编码「谁必须批准」。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:320-330`（`allow` `:320` / `ask` `:321` / `deny` `:322`）、`:324`（"`ask` does not encode who must approve"）、`:755`（invariant 6） | 2026-10-07 | owner | — |
| 4 | 无自审：任何主体不得批准自己的扩张（`reviewer ≠ reviewed`，必须是不同实例）；A5-1 的绑定按**评审者的梯级位置**决定、不按受益人，且**两份文档在每次审批上都同时评估，载体从不选择文档**（member 受益人的 ask 也照样读 `teamHardEnvelope`）；禁止自审只管「批准自己的扩张」这一格，不是对成员目标扩张的普适禁令。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:756`、`:776`（A1-3 三闸）、`:859`（A3-1）；`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:313-315` | 2026-10-07 | owner | 「按受益人绑定」的读法作废（`ADR:859`）；`leader` 的 `bindingDocs` = `{ teamHardEnvelope }` 的普适写法同时被收窄；「Member 永不是 resolver」的绝对化表述退役（见 T3 #20） |
| 5 | escalation 是 leg 的终态：升级后该 leg 零执行/变更权威，已升级的 leg 永不能再批准同一 case，`Intervention` 状态永不是授权证据。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:757-763` | 2026-10-07 | owner | — |
| 6 | 需要 Human Admin 而不可用时，终止并给 typed outcome `authority-unavailable` + `InterventionItem`；不得挂起等待、不得降级为低权威批准。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:422-431`（§14 起止；`:427` 终止 + typed outcome） | 2026-10-07 | owner | — |
| 7 | `PolicyState` 属于 `TeamSession`（不是每 Member 一个），语义是「当前允许怎样修改运行配置」而非「任务进行到哪一步」；只允许两种 transition：显式 human transition 与显式授权的 **leader** transition；普通 Member 不自动推进，任务完成也不自动切换。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1517-1579`（`:1573-1576` 为两种 transition 与「完成不自动切换」）、`:2893-2895` | 2026-08-29 | owner | — |
| 8 | 字段可变性按 8 种模式区分（`immutable` / `creation-mutable` / `immutable-after-start` / `turn-step-mutable` / `runtime-mutable-*` 等），不得用统一「可变/不可变」二分。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1583-1673`、`:2883-2886` | 2026-08-29 | owner | — |
| 9 | Control/Approval 是独立耐久对象（`ControlRequest` + `Decision`，含 `requestId`/`requesterInstanceId`/`kind`/目标权威/操作范围），不是一次性消息。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1821-1866` | 2026-08-29 | owner | — |
| 10 | PolicyState 变严时，已记录的 autonomy overlay 只能「stored but suppressed」，不得 destructive delete；放宽后可重新成为 effective。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1457-1486` | 2026-08-29 | owner | — |
| 11 | 权限资源含 `subtree` 种类并端到端落地；`fs.contains` 是唯一 containment 判定权威，matcher 保持纯函数、每次裁决重新规范化并取目标。 | `PR #12 body:1`、`body:8`、`body:18` | 2026-09-12 | lead | — |
| 12 | exec 类工具（`bash`、`pwsh`）允许进入 Leader 的 `allow` 与 mutation envelope，但走显式声明制而非隐式默认 allow，并保留 pre-execution 双闸。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:3335`（条目标题 `### 2026-09-18 — exec-autonomy-contract`）、`:3338`；`docs/plans/finished/dsh-agent-team-exec-autonomy-contract-plan.md:3`、`:17-70` | 2026-09-18（原记 2026-09-19 是次日另一条「执行收尾工作」指令的日期，已更正） | owner | —（后续多条更晚决策收窄了 bash 的执行面，未废止本许可） |
| 13 | Blueprint 中显式 `allow` 的 MCP 是该角色的初始 governance grant，团队创建后立即可用（实现上把 per-template `mcp.allow` 作为静态层）。 | `docs/plans/finished/MCP_BLUEPRINT_INITIAL_GRANT_FIX_PLAN.md:14-40` | 2026-09-20 | owner | — |
| 14 | strict-read / core-spill 的兼容用插件层 Provider 替换解决：由 runtime 签发只针对一个精确 artifact 的正向 `read` 授权（ArtifactReadGrant）。 | `docs/plans/finished/ADR-strict-read-core-spill-plugin-layer.md:37-52`；`docs/plans/finished/implementation-guide-strict-read-core-spill.md:7-20` | 2026-09-20 | lead | — |
| 15 | production MCP supply 从 `0\|1` 个 server 泛化为 `0..N`（`mcpServers: 0..N`），不同 template/member 可获得不同 MCP 子集。 | `docs/plans/finished/multi-mcp-quick-fix-plan.md:3`、`:41` | undated（alpha.2 阶段） | lead | — |
| 16 | 一次调用的授权身份 = canonical operation + `operationFingerprint` + guard + `allow-consumed`（批准被消费恰好一次）。 | `docs/plans/finished/dsh-agent-team-alpha2-permission-boundary-hardening.md:11`、`:824`、`:1758-1759` | undated（alpha.2 阶段） | lead | — |
| 17 | 评审授权拆成四个概念（Principal / ReviewRoutingDecision / ReviewCapability / DecisionCapabilityEvidence），禁止合并成一个「决策者字段」；单一静态策略源是 `reviewRouting`。 | `docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md` §2 D1/D2 | 2026-11-03 | owner | — |
| 18 | Human 专属要求、Team 调度/管理/权限治理、持久权限变更、Officer 自身 ask、显式 Leader 例外均不在 Officer 可委托范围；一次性 Grant/Guard 与 Member/Tool I/O 硬上界始终单独生效，审批不扩张权限。 | `docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:57` | 2026-11-03 | owner | — |
| 19 | `ask` 车道在 Alpha.5 双平面里于准入处直接 fail-closed（Service 抛 `IO_ASK_REQUIRES_APPROVAL`，OS 侧 `PATH_LANE_UNSUPPORTED`），不发明审批消费者或审批流。 | `PR #603 body:1`、`body:3`、`body:5` | 2026-11-05 | lead | —（已被 `docs/design/27-execution-plane.md:175` 以 `A5-DUAL-PLANE-01` 吸收） |
| 20 | 审批权威由静态策略源 `reviewRouting` 按 scope 归属决定；reviewer 与 reviewed 必须是不同实例，leg 转移后原 Officer 失去权威。 | `docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:34-44`（2026-11-13 后继注记）；同卷 `:61`（§2 D2，静态策略源 `reviewRouting`，2026-11-03） | 2026-11-13（按 scope/leg 归属、reviewer ≠ reviewed 的半句）/ 2026-11-03（`reviewRouting` 为单一静态策略源的半句） | owner | 「member 永不是 resolver」这一表述退役（`docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md:42-58`@2026-11-13 → 当时写作「裁决权按 case/leg 归属，禁止的是执行者自裁」）；禁止自裁的实体规则不变 |
| 21 | 被委派 Officer 的复核能力必须由唯一纯函数 `evaluateReviewCapability()` 铸出，禁止 `assignedOfficerCapability()` 自建候选。 | `docs/plans/issue-fix/alpha6-pr5-assigned-officer-evaluator-migration.md:1-281`（该文件 `:3-4` 自述 "design + proof-of-concept … Not merged, not pushed, not a gate claim"） | undated（PoC 分支 `alpha6/pr5eval-poc-20261104`） | —（**未合并的 PoC，按 §0.2 判定细节 1 尚不构成裁决**；见本表后的注） | 旧实现伪造 `scopeFingerprint` 的路径作废（同出处） |
| 22 | 不得出现第二个授权内核、第二个 launcher、第二个策略编译器：`ControlService` / `AuthorityEnvelope` / `ApprovalCase` 保持唯一审批内核。 | `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:21-22` | 2026-11-02 | owner | — |
| 23 | 受治成员单靠 `capabilities.permissions.ask` 不足以产生真实 ask：ask 只在 Team 作用域 `toolBindings[]` 同时带 `ask` 与 `executionBoundary='confined-subprocess'` 时可达。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:13776`（原文自述「本轮实测的一个产品级发现（未修，已记录）…没有在本轮改代码」） | 2026-12-07 | —（**实测观察，非裁决**；与 `docs/design/25-single-call-permission.md:95-105` 的三处 ask 产生点描述层次不同，见本表后的注） | — |
| 24 | 「对任意 member 的任意工具做 I/O 管制」是 owner 直接下达的核查/管制指令，不是方案作者的推荐。 | `docs/plans/issue-fix/PERMISSION-GRANT-ENFORCEABILITY-PLAN.md:4` | 2026-12-07 | owner | — |
| 25 | 审批合法性是两个函数的**合取**（`mayReview` ∧ 上限裁决），不是把两者取 `min()` 的一次比较：`mayReview(actor, target, operationClass)` 只答「谁有权看」，上限裁决只答「文档允不允许」，两者都通过才可批；`mayReview` 是扁平三参函数，无默认值、无重载。 | `packages/domain/authority-envelope/src/authority-envelope.ts:16-27`（「两函数只在缺失语义处分叉、禁止 `min()`」的法律陈述）、`:33-38`（`mayReview` 归属与缺席理由）；`packages/runtime/test/a4p2-authority-ceiling.test.ts:224-232`（三参、全必填、无默认） | 2026-10-07（ADR A1-4 / spec §7.4 的代码化） | owner | 单函数 `min(authority, ceiling)` 的早期读法作废：`min()` 会把「文档没写这一格」误读成「没有权限」，从而死锁 documented `teamHardEnvelope: { rules: [] }` |

| 26 | v3 起 `permissionMutationEnvelope` 是**必填**硬界（缺省不再是「无权威」，而是结构错误），`teamHardEnvelope` 同样不得有隐式缺省；v1/v2 经 PR1–PR6 桥保持可选。 | `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:80-86`（§3.2）；`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md` A1-19 | 2026-10-07 | owner | 更早的「两份 envelope 在任意代皆可选，未写 = 无权威」读法作废：`alpha4-permission-governance-spec.md:80` 逐字写 "optional today at every document version" 与 "Schema v3 makes it required"；作废范围仅限 v3+，v1/v2 的桥接语义不变 |

本主题 OPEN 3 条（#863 脚本内容是否入审批维度；越界 grant 的 D1/D2/D3 三个裁决点），见 §3 第 4–6 项；原第 7、8 项已结案（Leader 自审成员目标扩张 = 既定设计；「两个平面永不合并」的出处记错了载体，正主是 `ADR-alpha4-hard-governance.md` `A1-4`），结论见 §3.1。

### T4 信封族与错误码

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | 策略不可表达、Provider 能力缺失、后端不强制三种情形一律拒绝执行并给 typed 拒绝（`ENFORCEMENT_UNAVAILABLE` 等），绝不裸执行、绝不静默降级。 | `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:19-20`；`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:26` | 2026-11-02 | owner | — |
| 2 | 规范术语是 `teamHardEnvelope`；历史名 `teamHardDeny` 退役（后者会被读成第四条权限车道，实为治理硬上界）。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:30-33`、`:69`（集合封闭论证）、`:150`、`:163-169`；规范载体 `alpha4-implementation-plan.md:47`（A1-08） | 2026-10-07 | owner | `teamHardDeny`（更早命名@2026-10-07）→ 已退役并正名 |
| 3 | 审批 case 的 `authorityScope` = `{ operationClass, matcher: { kind: 'exact' \| 'fingerprint', resource } }`；effect 序为 `deny < ask < allow`。 | `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1076`（§24.6，ADR A1-14） | 2026-10-07 | owner | — |
| 4 | 两份 envelope 语义分工固定：审批面 envelope 是 restriction-only（无匹配规则 = 不收窄），耐久变更面 envelope 严格（无匹配规则 = 无扩张权，`rules: []` 谁都不能扩张）；不得借审批面扩张持久权威。**两份文档都必须在场且可解析**：缺 = `AUTHORITY_CEILING_DOCUMENT_UNAVAILABLE`、坏 = `MALFORMED_ENVELOPE`，两者都是拒绝而非降级。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:780`（A1-4 正句）；`packages/domain/authority-envelope/src/authority-envelope.ts:16-27`；`packages/runtime/src/plugin/permission-plane.ts:924-931`；`packages/runtime/governance/permission-mutation.ts:170`（`MALFORMED_ENVELOPE: 'PERMISSION_ENVELOPE_MALFORMED'`） | 2026-10-07 | owner | 被显式否掉的替代读法「缺规则 ⇒ 每个 ask 都要 Human Admin」（同出处 `:780` 末句：会让 `teamHardEnvelope: { rules: [] }` 死锁全部审批） |
| 5 | 保留 Alpha.4 的三概念信封族（`teamHardEnvelope` / `permissionMutationEnvelope` / 模板 `capabilities.permissions`），不引入第三 envelope 或 super-envelope；v4 的族扩展不改变这一点。 | `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md`（D 系列 envelope scope extension 条目）；`docs/plans/memo/alpha5-tool-io-governance/architecture.md` | 2026-10-22 | PR-review（CAND 自述非最终） | 20260829 基线没有信封族概念、权限只有 Requirement/Policy + External Hard + Autonomy Boundary 三层（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:988-1004`@2026-08-29）→ 已被信封族取代 |
| 6 | 五个 I/O 诊断码名（`IO_POLICY_UNSUPPORTED` / `SANDBOX_UNAVAILABLE` / `TOOL_BINDING_UNVERIFIED` / `APPROVAL_STALE` / `EXECUTION_ROUTE_UNAVAILABLE`）是提案、不是已发货码；引用它们不得称「已裁决五个错误码名」。 | `docs/plans/memo/alpha5-tool-io-governance/architecture.md:130` | 2026-10-22 | PR-review | —（其中只有 `IO_POLICY_UNSUPPORTED` 被代码追认，见 `docs/design/22-capabilities-and-tool-io.md:298` 的实到码集） |
| 7 | 新执行路径保留宿主原生结构化 `FsError` 码（`FS_PERMISSION_DENIED` / `FS_NOT_OBSERVED` / `FS_STALE_VERSION` / `FS_SANDBOX_DENIED` 等），不改名进 legacy `IO_*` 词汇；该裁决不等于 `SemanticDifferencesResolved`。 | `docs/plans/memo/ute-g1-20261120/FS-ERROR-PROTOCOL.md:36-42` | 2026-11-20 | owner | — |
| 8 | 耐久账本的事实类型必须闭合登记进 `FACT_TYPE_CATEGORY`；`control-request-abandoned` 归入冻结类别 `control`（八类固定顺序 team / member / lifecycle / message / control / policy / compatibility / progress 中的第 5 位，`packages/contracts/src/projection/states.ts:234`），宿主侧与客户端映射表同批登记。 | `docs/plans/issue-fix/a4-pre0-ledger-category-closure.md:1-58` | 2026-10-07 | PR-review | — |
| 9 | 不允许第二个编译源：行同时带 `a5sfMemberPolicies`/`a5sfMemberAuthority` 与中性键 ⇒ `REALM_DECLARATION_INVALID`（配置期 + mount 期双重拒）；v3 蓝图或无 `memberIoCeilings` 族的 v4 ⇒ `MEMBER_POLICY_WITHOUT_BLUEPRINT`，既不静默放宽也不静默 deny-all。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:8262`、`:8264`、`:8265` | 2026-11-11 | owner | — |
| 10 | 同类缺陷（证明/读取绑错对象或时点、标签在机制缺席时继续存活）一律要求 typed 拒绝 + RED→GREEN defect pin，不接受一次性修补。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:8243`、`:8244` | 2026-11-11 | owner | —（与 2026-10-26 U7 的「三条正交轴 + 9 项准入条件」`dev/agent-workflow/SESSION_ROUTER_LOG.md:6909` 是同一条纪律的两次表述，日期取更晚的拒绝清单形态） |
| 11 | 删除 `leaderEnvelopeCoverage` 与 `coverage` 参数，`classify` 变为纯 `{rising, undeterminable}`：上限只由 ceiling 拥有。 | `PR #187 body:1`、`body:3`、`body:9` | 2026-10-08 | lead | `leaderEnvelopeCoverage` 曾把「覆盖」并入分类（定义与调用点原在已删除的 `leaderEnvelopeCoverage` 代码里，正文无可引处）→ 已删除 |

| 12 | 有效上限是三态而非二值：`decided{effect, matchedRules}` / `no-authority` / `undetermined{reason}`；`no-authority` **不是** `deny`（`deny` 是对「已考虑过的请求」的回答，`no-authority` 是「没有任何权威可考虑它」）；审批面以 identity（`decided allow`，`matchedRules: []`）表示「未收窄」，与「零文档求交」是**同一个值**。两函数共享同一条匹配走查，只在「缺失意味着什么」处分叉；把它们折叠成一个函数或对结果取 `min()` 会死锁 documented `{ rules: [] }`。 | `packages/domain/authority-envelope/src/authority-envelope.ts:16-27`（法律陈述）、`:347-348`（三态定义）、`:355-372`（identity 与 bottom）；`packages/runtime/test/a4p2-authority-ceiling.test.ts:224-232`（`mayReview` 三参、无默认，describe 逐字「flat, all required, no defaults」） | 2026-10-07（ADR A1-4 / A1-5 / A1-7 的代码化） | owner | 二值 `allow/deny` + 「缺失 = 拒绝」的早期读法作废（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:780` 显式否决该替代） |

本主题 OPEN 1 条（`docs/` 顶层与 contracts/migration 范围内找不到信封族与错误码的定名裁决），见 §3 第 9 项。

### T5 工具 IO 治理

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | 不变式：每次受限工具调用必须满足 `EffectiveIo(member,tool,call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member,tool)`；**三轴** = `read` / `write` / `network`，每轴独立求交。 | `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:16-18`；`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:22`、`:27`、`:61`（`A5-GENERIC-02` 逐轴求交）；`packages/domain/blueprint/src/blueprint-v4.ts:83-85`；`PR #531 body:3`、`body:5` | 2026-11-02（宪法条款）/ 2026-11-03（ADR） | owner | 20260829 基线没有任何工具 I/O 字节上限、`memberIoCeilings`、`toolBindings`，唯一上限机制是 Blueprint 级 quota（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:346-371`@2026-08-29）→ 已被本公式取代 |
| 2 | 审批永不改写硬上界：一旦批准，实际生效的仍是 `ceiling ∩ restriction`；拒绝必须点名哪一轴、哪条规则，不得静默降级。 | `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:17-18` | 2026-11-02 | owner | — |
| 3 | `approvedWithinCeiling` 是调用级 grant，永不成为 ceiling override；不得把一次性权限留在持久进程里；提升硬上界必须走「明确授权策略变更 + 新 policy revision」。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:61`（末段）、`:115`（`approvedWithinCeiling` 定义）、`:127`（持久 `bash` 禁令） | 2026-11-03 | owner | — |
| 4 | 调用准入与 I/O 硬上界是两个平面：`allow/ask/deny`、ApprovalCase、权限范围变更与单次审批继续作准入来源；批准一次工具调用不等于扩张 Member/Tool I/O 硬上界。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:38`、`:61`；`ARCHITECTURE.md:33` | 2026-11-03 | owner | —（判词形态「两个平面永不合并」的载体缺口见 §3 第 8 项） |
| 5 | 网络轴 `deny` 必须 fail-closed，绝不回退联网运行。 | `docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md:35-36` | 2026-11-06 | owner | — |
| 6 | `NetworkAccess = 'allow' \| 'deny'` 是单一布尔（重构线按 T15 #6 对每个工具分别求值），没有 per-host ACL、端口白名单或方法/大小分轴；`deny` 时受治 web 面在准入层前置拒绝。 | `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md` §1.8.10（PD-27）；`docs/plans/active/alpha5-sandbox-first/PREVIEW-READINESS-2026-11-15.md:121-123` | 2026-11（实测归因轮） | owner 轮次裁决 | 端点级 AC​L 的读法作废（同出处：`deny` Member 无法经 blueprint 路径构造） |
| 7 | `network: restricted` 不得被静默投影成布尔 `allow` 或 `deny`；缺省与冲突必须显式（`UNSUPPORTED` / 拒绝受限执行 / 按授权兼容规则）。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:125` | 2026-11-03 | owner | — |
| 8 | `projectToolIoRestriction` 必须保留合法 v4 `{mode:'all', deny:[…]}` 的整体形态，不得塌缩为更窄形状。 | `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:17-24` | 2026-11（B1 修复轮） | 审查轮 + 修复裁决 | 塌缩写法作废（同出处） |
| 9 | `read_image` 只在模型路由声明 `image` 能力时可用；默认 `deepseek-v4-flash` 是 text-only，故该路由上不可用，且拒绝发生在任何 provider 调用之前。 | `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:1235-1240`（§1.8.13 / PD-31）、`:53`（行内读数） | 2026-11-15 | 实测归因 + 文档裁决 | — |
| 10 | `web_fetch` 已交付；`web_search` 仅在存在后端时交付，默认安装是 typed `WEB_PROVIDER_UNAVAILABLE` 且零请求出进程，文档不得宣告「公开检索已可用」。 | `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:1176-1182`（§1.8.11 / PD-30）；`docs/plans/active/alpha5-sandbox-first/PREVIEW-READINESS-2026-11-15.md:114-119` | 2026-11-15 | 实测归因 | — |
| 11 | 读与写是两个独立轴；读写分离（BL-38）延后为 typed exception，不并入同一上界判断。 | `docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md` §0 D4 | 2026-11-09 | owner | — |
| 12 | 缺 Member ceiling 作者载体时只增加「最少作者字段 + 映射」，重用 v4 三轴词汇 / 路径匹配 / 工具绑定；只有闭合 Schema 不兼容时才做加法式最小新版本。字段名 `memberIoCeilings` 不是 memo 裁决产物。 | `docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:69`；`ADR.md:123` | 2026-11-03 | owner（原则）/ lead（字段最小化） | — |
| 13 | `memberIoCeilings` 可选且只在存在时进哈希；没有条目的成员**没有**天花板，绝不合成 `read: all`；同一纪律适用于 `toolBindings`。 | `docs/design/22-capabilities-and-tool-io.md:292`；`packages/domain/blueprint/src/blueprint-v4.ts:83-85`、`:201-210`（v4 core 的可选族；`:205-206` 注释逐字「absent = no ceiling declared」） | 2026-12-08 | lead（文档集编纂） | —（与 T4 第 9 条 `MEMBER_POLICY_WITHOUT_BLUEPRINT` 同向：前者编译语义、后者装配期拒绝形态） |
| 14 | 模型可见的原生 `ToolDefinition` 不修改；路线优先级 = 公开 Provider/配置 → 零拷贝公开 wrapper → 最小必要基础设施 fork；不做 Core patch、不做逐工具替换业务执行器。 | `PR #531 body:3`、`body:5` | 2026-11-02 | lead | —（原生工具不修改的落地读法见 `docs/design/27-execution-plane.md:21`） |
| 15 | 原生 `write` 要求先 `read` 是原生工具自身契约，保持不变；Team 代数**不加** `write⇒read` 耦合；只写不读 / 读被拒权限下的行为登记为 `BL-38 owner-owned DEFERRED`。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:7415`、`:7417` | 2026-11-04 | owner | — |
| 16 | 任何组装优化之前先做 P0 执行准入门；`TrustedToolRegistry` 是工具归属的主输入（只加薄薄一层 module→tools 归因）；`observeOnly` 是显式准入路径而非通用接口；不做通用 register-only loader；`read_image` 保持 P3 条件性不支持；验收顺序 = 准入 → 不静默降级 → 归属归因 → 剩余 boot。 | `PR #572 body:3`、`body:5-11` | 2026-11-03 | lead | —（PR 自称 priority over older assembly-strategy judgements） |
| 17 | 调用方省略 `path` 时由 seam 补默认工作区（ripgrep 且无 `--` 时分隔参数追加 `-- <resolved cwd>`，并在 allow fact 上披露），不 patch upstream；冻结 golden SR-G2 保留 PRE-FIX 的 0-match，新路径 1-match 登记为唯一已声明差异 `SD-SEARCH-1-grep-path-default`。 | `PR #888 comment 1:5`、`comment 1:23` | 2026-12-08 | owner | — |
| 18 | 执行块是**两个作者字段**：`implementationOrigin`（`dsh-native` / `team-trusted-extension` / `standalone-runner` / `remote-provider`）与 `executionBoundary`（`trusted-host` / `confined-subprocess` / `delegated-remote`）；v2 提案的 `kind` / `adapterId` / `runnerId` 被**按名拒绝**（`removed-field`），不是忽略。 | `packages/domain/blueprint/src/blueprint-v4.ts:122-125`（两字段两队枚举）、`:127-132`（按名拒绝表） | 2026-10-22 | owner（v4 schema ADR） | v2 提案的三轴 `kind/adapterId/runnerId` 作废（同出处 `:127-132`）；`trusted-host` 不是「无边界」，它是对部署者信任的显式声明 |
| 19 | 工具 I/O 的右乘数是 Team 级、逐成员复制：`toolBindings[]` 不携带模板关联，推导时原样挂到每个派生成员上，因此不存在「逐成员 × 逐工具」的作者格，`ToolRestriction(member,tool)` 对同一工具在每个成员上取同一个值，逐调用差异只来自左乘数与该次调用本身。 | `packages/runtime/team-services/src/product-assembly.ts:797-805`（模块注释「TEAM-SCOPED TOOL BINDINGS APPLY TO EVERY MEMBER」）；正文 = `docs/design/22-capabilities-and-tool-io.md` §7.1 | 2026-11-22 | lead（round 75 实现裁定） | 「每个成员每个工具各有一格限制」的读法作废（同注释）：那种载体从未存在，`toolBindings[]` 一直是 Team 级工具限制，挂到成员只是把同一份声明带到能携带它的唯一位置，不是第二个声明源 |

本主题 OPEN 6 条（逐工具 I/O 载体与 A/B 修复方案、#855/#849 越界拒绝时点、#864 读轴、#860 MCP 超时、I6 接受即生效、字节上限），见 §3 第 10–15 项；另有判词「两个平面永不合并」的载体缺口记在 T3，见 §3 第 8 项。

### T6 执行面与宿主 seam

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | 主机 seam 的生效表述是三条可判定规则：**R1** 宿主树永不被写（C1a/C1b/C2/C3/C5）、**R2** 只用公开面且每个发货包必须有一条 C4 断言（缺 = `SEAM_C4_UNCOVERED`）、**R3** mode-B fork 必须整体替换并登记进 `dev/engineering/forked-upstream-plugins.yaml`（未登记 = 红，登记了却无人使用也红，`FORK_REGISTER_*`）；机器面 = `scripts/verify-zero-core.mjs`。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14164`；`docs/design/10-constraints.md:44`；`docs/design/30-host-seams.md:229`；`AGENTS.md:6`；`PR #890 body:3`、`body:6`、`body:8`、`body:12-14` | 2026-12-09（PR 合并 UTC 2026-12-08） | owner | `CORE PATCH BUDGET = 0`（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:11`、`:97-108`@2026-08-29 → 上游零修改作为字面纪律；`dev/agent-workflow/SESSION_ROUTER_LOG.md:3853`@2026-09-26 复述）→ 该口号作为字面断言为假（发货包关掉上游 `spill-local`，`cordis.patch.yml:49-50`），2026-12-09 显式撤下；「五个宿主插件最小 fork 只是例外」的写法（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:83-85`@2026-11-03）同时被 R3 的登记形态取代 |
| 2 | 任何需要 upstream source patch 的路径是阻塞（`CORE_SEAM_BLOCKER`），不是待办。 | `AGENTS.md:12`（R1–R3 段：「任何需要 upstream source patch 的路径仍是阻塞（`CORE_SEAM_BLOCKER`），不是待办」）；`docs/ROUTER_RULES.md:47`（同向条款）；`AGENTS.md` R1–R3 节末 | 2026-12-09 | owner | — |
| 3 | 缺必需 public seam 时输出结构化 `CORE_SEAM_BLOCKER:<SEAM>` 并阻塞该行为；**字段表 = 八项**：`Observed` / `Expected public behavior` / `Minimal reproduction` / `Public APIs tested` / `Why private/source patch would be required` / `Affected tasks` / `Affected frozen invariant` / `Possible already-approved fallback`（`docs/ROUTER_RULES.md:206` 另有七项，是开发计划 §32 的**另一张模板**——`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:3461-3469`，与本行八项四类重叠、不是它的摘要；`:206` 末句「按开发计划 §32 / 任务分包 §26 处理」只作委派指向；两表**并列都必填**，八项负责「为什么这是 seam」，七项里的 `seam 名` / `Host SHA` / `可能的 upstream generic seam proposal` 是定位与提案辅助项，只照七项提交即缺八项中的四项，不合格）。 | `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:493-504`；`docs/ROUTER_RULES.md:206`；`docs/design/30-host-seams.md:311-348` | 2026-08-29 | owner | —（本行 2026-12-09 更正过自身错误：原写「Observed / Expected public behavior / Minimal upstream change / Alternatives」四项，与所引八字段不符；那次更正是纠错、不是历史版本，理由见 §3.1 第 26 项） |
| 4 | 交付形态 = 独立外部插件（Web client 为独立 package），只用 host `package.json#exports` 公开面，Team-required upstream source diff 为 0。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:10`（目标交付形态）、`:2672`、`:2857`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md` | 2026-08-29 | owner | —（「diff 必须为 0」的字面形态已由 R2/R3 的可判定形态承接） |
| 5 | 不得修改、Fork、复制、vendor 改造或重新实现任何 DSH 模型可见原生工具 `ToolDefinition` 的业务逻辑（`A5-NATIVE-01/02`）；允许通过配置 / 上下文服务 / 通用代理引用原生定义。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:45`、`:47` | 2026-11-03 | owner | — |
| 6 | 执行面有两条真实路径：`service-mediated`（可信同进程原生工具 + 受控公共服务）与 `os-confined`（子进程/PTY/PTC/CLI 在受限 OS 域）；两者可组合，且不得把部署信任称作恶意代码防护。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:9`、`:33`；`ADR.md:49`（`A5-BOUNDARY-01`）、`:51`（`A5-FALLBACK-01`） | 2026-11-03 | owner | — |
| 7 | 在默认之外增加受治 Member 预设 `a5sf-governed-member`，由 operator 显式选择；`standard` 仍是默认，shipped layer 不选预设、不写 `rootPresetId`/`memberPresetId`；预设只声明 `network: allow`，不宣称 network deny。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:8251`、`:8258`、`:8260`、`:8266` | 2026-11-11 | owner | 该轮授权同时给了受治 `bash` 的形状「每条命令一个 fresh confined child、具名读按编译出的读 lane 准入、无持久 shell 状态、无后台作业」（同出处 `:8252-8253`）→ **这个形状已被发货实况取代**：`.48` 的受治 `bash` 实挂持久 PTY（`SESSION_ROUTER_LOG.md:13787`@2026-12-07），`docs/trial/TRIAL-REPORT.md:155`@2026-12-08 判定持久受治理 PTY 才是当期产品行为，见 T6 #20；同轮还拒绝「不移动 grade / `V@B` / Authority 指针」 |
| 8 | 权限粒度核查与任何修复都必须保持 sandbox-first：接入被治理 fs/sandbox，不自行实现原生工具。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:13782` | 2026-12-07 | owner | — |
| 9 | `dsh headless --session-id <team-root>` 仍是 `CORE_SEAM_BLOCKER`（上游 runner 的 own-agent + 自带 setup 契约），未修、不得称已修。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:13785` | 2026-12-07 | lead | — |
| 10 | 「标签无机制」（一行合法写 `a5sfGovernedRealm: true` 而 Member 实际跑无限制 `bash`）必须闭合，修法是复用 `REALM_DECLARATION_INVALID`，不得新增第二种拒绝码。 | `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md` §1.6.1 | 2026-11-13 | 审查轮裁定 | — |
| 11 | 窗口裁决 W1–W6：W1/W2 按设计关闭并留恰一个具名例外 `freshCreate`，W3/W4/W5/W6 全部 fail-closed；崩溃恢复（crash-resume）的顺序问题仍是明知开放，不声称已关闭。 | `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md` §1.6.2 | 2026-11-13 | 审查轮 + owner 采纳 | — |
| 12 | 冷恢复 fail-closed，给 typed `BLUEPRINT_MIGRATION_REQUIRED`；v1/v2 蓝图仍可枚举并标 `status = migration-required`，不是删除。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:131-175`、`:764` | 2026-10-07 | owner | 「Alpha.4 期只支持 v3」这一版本集合已被 T2 第 2 条的 `[3,4,5]` 取代；冷启动 fail-closed 与 v1/v2 可枚举两条不变 |
| 13 | 中心装配架构以 `CORE_SEAM_BLOCKER` 优先于「执行后拒绝」：没有公开前置拦截点即标阻塞，不用私有 import / 不 fork Host / 不补丁绕行；Bridge 资格由 seam 证据决定。 | `docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md:46`、`:156`、`:249` | 2026-10-25 | owner（PR #364 采纳） | — |
| 14 | A1 seam 决策：中心在每 agent 的隔离 provider realm 内挂载宿主自己的原生工具模块（`ctx.isolate('fs')` → 重挂 `@deepseek-ai/dsh-tool-fs` 等），不写工具体、不接管 dispatch。 | `docs/plans/memo/ute-p0-20261121/07-A1-SEAM-DECISION.md:42-66` | 2026-11-21 | owner | —（该机制同时撤回了「限制原生工具必须 patch Core」的旧阻塞结论，见 `PR #556 body:7`、`body:9`、`body:17`、`body:19`@2026-11-03） |
| 15 | 中心只拥有两件东西：绑定装配器（binding assembler）+ 原生 dispatch seam 处的准入点；既有权威（`member-io-policy` 编译/调用/审批接管等）不被复制。 | `docs/plans/memo/ute-p0-20261121/08-CENTRE-COMPOSITION.md:1-6`、`:22-24`、`:36` | 2026-11-21 | lead（计划自述为中心职责，非 owner 单独裁决） | — |
| 16 | 任何需要改宿主源码的路径一律标 `CORE_SEAM_BLOCKER`，并且必须同时给出「不改宿主时最好的替代」。 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:6` | 2026-12-07 | lead（已收编） | — |
| 17 | #869（大回执撞 V8 512 MiB 单字符串上限）根因判为 `MIXED`：真正的上限修改属上游 transport = `CORE_SEAM_BLOCKER`；插件侧只把裸异常变成带 code 的结构化错误，不私改上游限制。 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:494`（§13；`:492` 是节标题） | 2026-12-07 | lead | — |
| 18 | spill artifact 的可读性用插件层 Provider 替换实现，DSH upstream 保持 pristine；判定依据是区分「模型知道一个 location」与「模型被授权读它」。 | `docs/plans/finished/ADR-strict-read-core-spill-plugin-layer.md:1-20`；`docs/plans/finished/architecture-strict-read-core-spill.md:1-12` | 2026-09-20 | lead | — |
| 19 | 把 fork 中旧 Team 实现冻结为只读历史参考 `legacy-agent-team-pre-vnext`（记录 upstream/legacy SHA），禁止在该分支继续 vNext 开发；「作废」不等于删除。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:398-452`（tag 建立法）、`:1766`（tag 再现处） | 2026-08-29 | owner | — |
| 20 | 受治 Member 的 `bash` 是**持久受治理 PTY**：产品组合在 `packages/runtime/src/plugin/host.ts:2481` 传 `nativeBashPty: true`，realm 据此注册 PTY（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:486-494`）；「每条命令一个全新子进程」不是当期产品行为。 | `docs/trial/TRIAL-REPORT.md:155`（2026-12-08 逐字判该读法与 `.48` 真实执行路径相反）；`dev/agent-workflow/SESSION_ROUTER_LOG.md:13787`（2026-12-07 实测 `.48` 挂 `mode:'pty'`）；代码位置同上 | 2026-12-08 | owner | ①2026-11-11 授权里的「每条命令一个 fresh confined child、无持久 shell 状态」（`SESSION_ROUTER_LOG.md:8252-8253`）→ 发货实况相反；②`TOOL-ACCEPTANCE-MATRIX.md:57-58`@2026-11-12 的 MEMBER-CONSOLIDATE 注记「持久 shell 不提供」→ 同上；③模块默认 `NO PERSISTENT SHELL`（`a5sf-governed-realm.mjs:52`、默认 `nativeBashPty = false` 在 `:214`）是**该模块单独使用时**的形态与边界类别名，不是发货组合的形态——三者都不得读成两条主张并存（原 §3 第 18 项已按此结案，见 §3.1） |
| 21 | 按工具预计算有效权限。FS 逐操作检查，subprocess 逐次启动，PTY 随成员启动并在持久权限变化时销毁旧域再建新域。单次范围批准由 `team_shell_ask` 在独立任务终端消费。 | 2026-12-12 owner 五项开发任务第 1–4 项、[执行面](27-execution-plane.md) §1 | 2026-12-12 | T6 #20，T2 #18 | 取代跨工具合并、仅用工作目录约束终端写入及首次调用才启动的方案。旧入口 `team_shell_task` 退役。 |

本主题 OPEN 2 条（#865 工作区改动列出外来文件、#857 rc.2 受治 boot 不支持），见 §3 第 16–17 项；原第 18 项（bash 持久 PTY vs `NO PERSISTENT SHELL`）已结案——2026-12-08 的 `docs/trial/TRIAL-REPORT.md:155` 晚于两条同日记载，判定产品组合是持久受治理 PTY，结论见 §3.1；`CORE_SEAM_BLOCKER` 字段面那项（原第 26 项）同样结案，见 §3.1。

### T7 生命周期与控制面

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | `MemberInstance` 生命周期是五态闭集 `CREATED / RUNNING / SETTLED / ARCHIVED / DISPOSED`（9 条合法边）；`Restore = ARCHIVED → SETTLED`。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2026-2097`、`:2117-2199`；`docs/design/26-lifecycle-and-control.md:5` | 2026-08-29（`docs/design/26` 2026-12-08 重述） | owner | — |
| 2 | `TeamSession` 需要一个逻辑 Admission State，概念态 `OPEN / BLOCKED_WARNING / BLOCKED_FATAL / DEGRADED_ACKNOWLEDGED`，并作为执行前的门。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1978-2022`、`:2904-2905` | 2026-08-29 | owner | — |
| 3 | Activity（可观察 telemetry）与 Progress 只作遥测，不是权威事实，也不构成任务 DAG。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1870-1905` | 2026-08-29 | owner | — |
| 4 | 模型面委派缺省为异步：不写 `async` 即异步返回收据，只有显式 `async: false` 才走同步路径。**废止范围仅限模型面**——CCR-1 关于执行语义的那一半没有被任何载体废止。 | `packages/tools/src/tools.ts:714`、`:781`（逐字「2026-09-27 user ruling (supersedes CCR-1 on the model surface)」）；`dev/agent-workflow/SESSION_ROUTER_LOG.md:4053-4056`（2026-09-27 用户裁决逐字记录）；`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md:204-267`（CCR-2 / CCR-3 / CCR-4 语义） | 2026-09-27 | owner | CCR-1「委派省略 `execution` 时走同步路径」（`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md:186-188`；该计划无 dated banner，`2026-10-07` 是 `docs/plans/issue-fix/` 入库日、不是决策日）→ 仅在模型面废止 |
| 5 | 禁止把锁跨过成员整个 turn、禁止绕过 `TeamOperationCoordinator`、禁止第二把独立锁、禁止自动重入与 fire-and-forget；成员 turn 的等待必须发生在锁域之外。 | `docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:237-249`；`docs/design/26-lifecycle-and-control.md` | 2026-10-07 | PR-review（设计卷收编） | — |
| 6 | 异步收据只含 `requestToken` / 目标身份 / `workStatus` / `settled: false`，不得虚构结果；异步结果只能通过 `team_collect` 读取（CCR-3），收据返回即所有权转移。 | `docs/design/26-lifecycle-and-control.md:128-132`；`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md:204-267` | 未标注（修复计划无 dated banner） | lead（被设计卷收编） | — |
| 7 | 一次委派拆三段并分属不同锁阶段：Admission（耐久准入 + `team-work-admitted`）／Delivery-Execution／Settlement；准入与结算分属不同锁，交付夹在中间。 | `docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:188-236`；`docs/design/26-lifecycle-and-control.md` | 2026-10-07 | PR-review（收编为裁决） | — |
| 8 | 取消语义：定义变化/撤回 ⇒ 取消关联**未执行**调用 + 向关联**已开始**调用**传播 abort 请求**；不保证立即终止、不回滚已发生副作用；结果三分类 = 未执行 / 已执行可能有副作用（原值保留）/ 终止未确认；**边界两条**：不得扩大为「provider 卸载即自动杀掉整个团队」，G-g 静默通道不随之关闭。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:6256`、`:6258`、`:6259`、`:6260-6261` | 2026-10-16 | owner | —（原文自述「事后裁决，不回填 17:02 合并时点」；严格「只取消未执行」登记为 D-1 延期，非放弃） |
| 9 | 中心只保留单一安全生命周期，状态机 `REGISTERING → … → TERMINAL`（含 `DRAINING` / `DISPOSED`）；中心零 diff，特化止于边界。 | `docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md`（CA-01/02/03、CI-05、§5） | 2026-10-25 | owner（PR #364 采纳） | — |
| 10 | 控制面采用十条 center-enforceable kernel 不变量（含：中心拥有 approval 表、组合顺序受控、governed-name 未绑定则拒、result-path schema 同构等）。 | `docs/plans/memo/unified-baseline-alpha5-20261025/u6/conditions.md`；`u6/README.md:10` | 2026-10-25（随 G1-F supplement-A §5 采纳；`2026-10-26` 是 u6 副本由 FIX-D 归档的日期，不是决策日） | owner | — |
| 11 | A6-STOP-FENCE（owner 裁决 A）：在最后一次消费边界设窄取消栅栏并披露残余窗口；裁决 B（只披露）与 C（逐调用耐久 Stop 状态）明确不实现。 | `dev/agent-workflow/evidence/a6-stop-fence/README.md:5`；`RELEASE-NOTES-0.1.6.md:536`；`PR #710 body:3-6`、`body:10-13`（PR 描述非仓内文件，未逐字核） | 2026-11-09（裁决日；`2026-11-11` 是 PR 面日期，且该 PR 当时是 draft、未合并） | owner | — |
| 12 | Stop 的保证是「durable `pause` 被确认之后不再有 continuation（无新 round、无新 model request）」，不是「点下按钮之后不再有执行」；两者之间的毫秒级窗口已实测并披露。 | `docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md` §3.1/§3.2；`RELEASE-NOTES-0.1.6.md:79` | 2026-11-16 | owner（Preview 契约冻结） | — |
| 13 | 旧执行体系的退役不再需要证明逐族等价：改为「退役先于开发」「以中心系统能力验收」「中心绿后并行绑定各工具族」；旧模块整体保留或整体删除，不修补旧资产。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:9712`、`:9739` | 2026-11-21 | owner | G1 的「逐族等价 → 退役」判据作废（同出处 `:9712`：「过于保守，会让新机制永远等旧机制签字」） |
| 14 | 计划冻结为 A0→A1→B→C→D，删除边界 146 文件 / 36,522 行；其中 B 阶段必须先 `read` 再 `write`（宿主 `write` 依赖先前的 `read`）；「整体保留/整体删除」「允许彻底回退」「中心验收优先用原生工具」确认为实施原则。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:9741`、`:9743` | 2026-11-21 | owner | — |
| 15 | 只有 `async: true` 的 Team work unit 在达到 durable terminal settlement 后才产生 completion notification；runtime 自动唤醒 Leader。 | `docs/plans/finished/dsh-agent-team-work-completion-wakeup-architecture.md:63`（裁决句）、`:33-40`、`:56-110` | undated（该文 banner 只给基线 `master @ 9ec0d1f` 与 `v0.1.5-rc.2 @ fb2c4b9e`，无决策日期；可得日期只有合并 commit，未采信） | lead | — |
| 16 | 控制面缺陷分两类处理：authority 缺陷（谁能批、批什么）与 reachability/liveness 缺陷（决定能不能到达行动者）；C1 被判为后者。 | `docs/plans/finished/dsh-agent-team-c1-leader-approval-repair-plan.md:1-16` | undated（该文只写「Executive decision」与基线 `040f4107`，正文无 dated banner） | lead | — |
| 17 | `TeamOperationCoordinator` 不是设计对象：它只出现在审计建议与第三方建议文档中，冻结层与设计卷都没有这个对象，不得作为设计引用。 | `docs/design/26-lifecycle-and-control.md:532` | 2026-12-08（**语料负例**，无 upstream 裁决载体：本条不是某人拍板的决策，而是「这个词在冻结层与设计卷都不存在」的检索结论） | lead（文档集编纂） | — |

本主题 OPEN 2 条（#862(A) 重启后 pending 问题卡丢失、#850/#848 `wait_agent` 被 surface 抖动卸载），见 §3 第 19–20 项。

### T8 持久化与权威

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | `TeamDomain` 是 Team plugin 自有的 durable sidecar（优先建在 DSH `StorageDomain` 上），是 Team control-plane 的唯一 durable authority；存储上限与错误域由它自己承担。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1018-1183`、`:2896-2901` | 2026-08-29 | owner | — |
| 2 | 跨 `TeamDomain` 与 DSH Agent/Session 创建的 crash window 必须由「稳定 operation identity + 幂等 + journal phase + commit/补偿」消除，不靠重试运气。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1344-1399`、`:2901` | 2026-08-29 | owner | — |
| 3 | 两份 envelope（`teamHardEnvelope` / `permissionMutationEnvelope`）在 `TeamSession` 生命周期内不可变，且对每次 one-shot 调用始终收窄。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:859`、§6 | 2026-10-07 | owner | — |
| 4 | 当前合同六字段（phase_id / active_plan / backlog / matrix / baseline / baseline_collected）的唯一权威 = `dev/engineering/current-authority.json` 指针解析到的不可变快照（`authority-snapshots/<version>.json`）；读取唯一入口 `scripts/current-authority.mjs`，写指针唯一入口 `scripts/switch-authority.mjs`，回滚 = `git revert` switch commit set。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:6863`；`dev/engineering/registry.yaml:10-16`；`PR #365 body:3`、`body:5-9` | 2026-10-25 | owner + PR-review | 六字段权威原在 `dev/agent-workflow/graph.yaml#current_contract`（该块于 2026-10-25 同 commit set 移除）→ 已迁移 |
| 5 | 指针与 `graph.yaml#current_contract` 并存 = `TWO_CURRENT_AUTHORITY`，各 gate 点名红；发布前 `current-authority.mjs status` 必须干净。 | `docs/RELEASE.md`（release candidate / gate 段） | 2026-10-26 | release 协议（U2/G2） | — |
| 6 | 存储层 1/2/3 只表示存储版本层级（与权限分层 L0–L4 无关）；存储层 3 是记录级，每条记录自带 `schemaVersion`，读时逐条校验。 | `docs/design/28-persistence-and-authority.md:41`、`:52` | 2026-12-08 | lead（文档集编纂） | — |
| 7 | 中心不得新建平行 grant 账本（`consumeOnce()` 同步预留 Grant ID；PA↔Control 身份桥接单一权威）；`requestToken` 不是耐久事实，跨重启须按 `turn/step/callId` 关联。 | `docs/plans/memo/ute-p0-20261121/08-CENTRE-COMPOSITION.md:42-46`（durable facts 表）；`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md`（D6） | 2026-11-21（D6 2026-11-03） | owner（alpha6 D6）/ lead | — |
| 8 | backend restart 后 Team-managed Session 不得被普通 `SessionController` 抢占 write ownership；恢复必须走 Team 自己的 `team.ensureRootLive` 路径。 | `docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:3-14` | undated | lead | — |

本主题在权威侧还有一个载重空白：单写者模型与 relay（中继）的关系在任何载体里都没有裁定，见 §6。

### T9 远程与 UI

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | 原生 `New Session` 保持不变；Team 另有独立、始终可发现的全局入口 `New Team`，占 `sidebar.footer.action` 的 additive action。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:113-214`、`:2378-2381` | 2026-08-29 | owner | — |
| 2 | Team Tab 的段序固定：Header（身份）→ Timeline → Members（含 contextual Instance Detail）→ Activity / Progress → Events（账本）；条件性 governance 是附加段、不占五区之一；第五段的代码段键是 `ledger`，对象名仍是 `Team Events`（同一面的两个名字）；不增加「permanent fifth control column」；Timeline 遵守第一人称边界。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:696-738`、`:842-925`、`:1494-1576`、`:2392-2403`；实现落点与差异分类 = `docs/design/29-remote-and-ui.md` §2.1、§4.2.1–§4.2.4 | 2026-08-29（段序与五区名）/ 2026-12-08（条件治理段与段键） | owner | —（原「五个区的具体成员以实现为准」的读法作废：那是让代码决定设计，违反 `docs/design/CANON.md` §0；实现差异按 `29` §4.2.3「实现缺位」与 §4.2.4「seam 缺失」登记，不构成取代） |
| 3 | 状态与降级词汇固定为七个互不替代的词：`Unavailable / Denied / Suppressed / Locked / Degraded / Action required / Structural error`。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1989-2065`、`:2436-2438` | 2026-08-29 | owner | — |
| 4 | 远端契约按加性演进出 v6（v1–v5 wire 不变）；`team.getReadState` 是客户端轻量权威（可见 3s tick → 权威归属 → 仅在需要时拉 projection(root)）；客户端自持轮询、无 server push；v6 projection 携带 `durableGeneration + liveToken` 新鲜度二元组，同一响应必须来自同一 materialized snapshot。 | `PR #35 body:3`、`body:19-22`、`body:111`、`body:220` | 2026-09-28 | lead | — |
| 5 | 新增版本化的「人类控制裁决」Remote 方法（F9-A），实现面 `team.resolveControl`，`decision` 闭合两值；不维持「无 human 裁决通道」的冻结契约（F9-B 未采纳）。 | `docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:750-791`、`:959-970` | 2026-10-07 | PR-review（采纳为裁决） | F9-B「维持无 human 裁决通道」被否（同出处 `:928-958`） |
| 6 | 建团前兼容性探测用 T1-A：客户端先取宿主事实、组装 `environmentFacts` 再调 `intent.probe`；`environmentFacts` 必填（可为空数组），宿主不替客户端合并权限事实。 | `docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:971-1100` | 2026-10-07 | PR-review（采纳为裁决） | X1–X4 的放宽方案被否（同出处） |
| 7 | 账本分页的「完成」按已加载的去重条目数与服务器 `total` 比较判定，不得用最高 sequence（frontier）与 `total` 比较（序号基址可能错位）。 | `docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:365-611` | 2026-10-07 | PR-review（采纳为裁决） | — |
| 8 | `team_list_pending_control` 按调用者分流，不是 Leader-only：Leader 看到每个 open approval case 的当前 leg（含 `user-approval`），被指派评审实例看到自己的 leg。 | `docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:290-295`；`ALPHA5-SANDBOX-BACKLOG.md:55-58` | 2026-11-16 | owner | — |
| 9 | Preview 的 Stop 语义是 Preview 语义、不是最终 release 契约；且存在会话级与成员级两个不同 Stop 入口，不得混为一个。 | `docs/PREVIEW-STOP-SEMANTICS.md:6` 起 | 2026-11-09（PD-34） | owner | — |
| 10 | `team-standard` / `team-cordis` 是新增预设行、不替换宿主默认预设；仅 rc.5 可用的行必须由 Loader 级可用性守卫挡住。 | `docs/TEAM-PRESETS.md`（新增行段） | 2026-12-04 | trial 线作者/主代理 | — |
| 11 | 控制通知卡的标题与折叠高度由宿主渲染器决定，插件无法改（标题来自宿主 `ui-chat/src/client/chat/turn-trigger.ts` 第 42 行的 `message.trigger.request`，出处见 `dev/agent-workflow/SESSION_ROUTER_LOG.md:13984`；该文件在宿主源码树内，本仓无法核对）⇒ 记为宿主侧 blocker，不当插件缺陷修。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:13984` | 2026-12-07 | lead | — |
| 12 | 初始任务里内部 `requestToken` 信封的隐藏改用宿主 PUBLIC `ctx.uiConversation.userText` display seam（order-100 规则、`display:''` 只影响绘制，存储/复制/持久化/模型输入字节不变）；rc.2 无 `userText` 时降级为旧渲染而非挂载失败。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:13790` | 2026-12-07 | lead（受 owner sandbox-first 约束） | — |
| 13 | 对象身份是 `MemberInstance.id`，`(rootSessionId, instanceId)` 是复合身份，`memberId` 不是身份字段；UI 只经 `team-remote-client.ts` 组装 `{version, params}` 并点名通道，远程面与 UI 面之间没有第二套协议。 | `docs/design/29-remote-and-ui.md:16-19` | 2026-12-08 | lead（文档集编纂） | — |
| 14 | P9 的默认策略不是「按 vNext 设计重写 UI」，而是保留旧 UI 表现层与成熟交互，用一个薄的 vNext client data layer 替换旧 `TeamMirror` / `sessions.teams` 直连。 | `docs/plans/finished/DSH_Agent_Team_vNext_P9_UI_T12_T24_Legacy_Reuse_Implementation_Test_Plan.md:19-40` | undated | lead | — |
| 15 | 诊断调用链描述为 DELIVERED（静态），live 行为为 NOT_VERIFIED——不得读成「live 已验证」。 | `docs/DIAGNOSIS-CALL-CHAIN.md`（状态标记段） | undated | 文档作者 | — |

本主题 OPEN 3 条（#859 空白根无可见身份、#851 初始信封气泡 ①rc.5+ 披露方案、`openTeamTab` 是否无操作的同日互相否证），见 §3 第 21–23 项。

### T10 交付与发布

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | 新建独立仓库 `dsh-agent-team` 开发 vNext（不再在 `deepseek-harness` fork 中开发），采用四工作区拓扑。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:113-397`、`:326-331` | 2026-08-29 | owner | 交付序列「11 Phase / 10 Gate（P0→G0→…→P10→G10）」（同文 `:1689-1743`、`:3761-3786`@2026-08-29）→ 已被后续 per-PR 门禁与阶段计划取代；分支模型 `main + feat/*`（同文 `:3647-3665`@2026-08-29）→ 被第 2 条取代 |
| 2 | 分支策略：`master` = alpha 开发线，`stable` 只跟踪已裁决发布的 RC，任务分支 `task/*` / `int/*`；annotated tag 永不移动；禁止 force-push；push 需显式授权并记录 ref/SHA/`ls-remote`。 | `docs/BRANCHING.md:1-28` | 2026-09-09 | owner / 主代理 | — |
| 3 | PR/merge hygiene：squash 前必须移除 `DO NOT MERGE`（R-C-05）；被替代的裁决段（squash 消息内）必须就地标注 `SUPERSEDED @<定案 SHA>`（R-C-06）。 | `docs/BRANCHING.md`（§PR/merge hygiene） | 2026-10-19 | 主代理协议 | — |
| 4 | release candidate 必须记成元组：Team SHA、Host SHA、lockfile digest、plugin sha256、profile digest、world/oracle/authority 快照。 | `docs/RELEASE.md`（candidate 定义段） | 2026-10-26 | release 协议 | — |
| 5 | 发布线是「被描述、未被执行」：Alpha.5 release = `BLOCKED`；E5 PASS 从不等于「已发布」，发布需要显式用户裁决。 | `docs/RELEASE.md:3` 起；`docs/STATUS.md:1-7` | 2026-10-26（2026-12-09 复核仍适用） | owner / release 协议 | — |
| 6 | G4 保留为有条件通过（conditional）；U7 工程工作释放；G5 正式 PASS 与 release 均未释放。 | `docs/plans/memo/unified-baseline-alpha5-20261025/gates/USER-RULING-20261029.md:10-13` | 2026-10-29 | owner | — |
| 7 | 候选轨是独立冻结候选（candidate ref + manifest + 不移动 Authority 指针）；引入两轨申报 `verifiedFor: <candidate-id>@<40-hex>`，只允许与 `V@B=no` 同用，`V@B=yes`+`verifiedFor` 记名 RED；候选 PASS 永不得提升为「latest master PASS」；带候选 SHA 进 master 必须保留真实 merge ancestry，禁止 squash 冒充。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:7949`、`:7955-7961`；`PR #611 body:5`、`body:10`、`body:12` | 2026-11-06（UTC 2026-11-05） | owner | — |
| 8 | 开发期真实 Host 启动改为 `DEV-LIVE` 自授权（持面级 `scope` 即可），不再需要固定累计预算与 Integration Owner 逐次授权；稳定实例 `:3080`、真实外部系统、共享 Authority 指针明确排除；候选证据仍冻结，正式验收要求不降。 | `PR #631 body:5-7`、`body:9-15`；`docs/ROUTER_RULES.md:82`、`:86` | 2026-11-06（裁决 2026-11-09 写入 ROUTER_RULES） | owner | P2-04 的五次启动池算术（`docs/plans/active/alpha5-sandbox-first/ALPHA5-END-STATE.md:28-33`@2026-11-09 → 5 allocated / 5 spent / 0 remain 作为预算约束）→ 只保留为历史分配记录，不再是未来开发预算 |
| 9 | Alpha.5 / Alpha.6 是工程阶段名，不是产品版本：二者都不出现在包版本、tag 或分发名里；版本行是 `0.1.6`，分发 = annotated Git tag + GitHub Release + `pnpm pack`。 | `docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:3-7`、`:15-16` | 2026-11-16 | owner | — |
| 10 | 「stable」在这里指对被冻结的 Alpha.5 Preview 契约及其点名 live 证据的支持声明，不是仓库等级/矩阵等级的移动。 | `docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:68-70` | 2026-11-16 | owner | — |
| 11 | Alpha.6 审批路由平面整体是 opt-in 实验性、默认关闭；opt-in 缺失或 `false` 时交给 control service 的对象与 Alpha.5 接线逐字节相同。 | `docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:41-64` | 2026-11-16 | owner | — |
| 12 | G3–G5 的验收范围 = opt-in 受治预设，不承诺默认 `standard` 路径的同等行为。 | `docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:14-21` | 2026-11-09 | owner（D1 `DECIDED`） | — |
| 13 | trial ≠ release：trial tag 不可合并、不可发布；`0.3.0-trial.*` 不是 `PRODUCT-PROVEN`，不产生 grade / `V@B`。 | `docs/TRIAL-GUIDE.md`（trial ≠ release 段）；`docs/INSTALL.md:8-9`；`docs/trial/TRIAL-REPORT.md` 开头 | 2026-11-27 | owner / trial 线 | — |
| 14 | 支持宿主声明面 = `0.2.0-rc.2 \|\| 0.2.2-rc.5 \|\| 0.3.0-rc.1`。`engines.dsh` 与 18 个 peer 同串，alpha.3 只作测量。 | `package.json:10`、`docs/TEST_METHODS.md` §13 | 2026-12-14 | owner 本轮要求适配最新 RC | 取代 2026-11-29 round 130 的双 RC 列表，保留仅支持 RC 的裁决。 |
| 15 | 下一宿主 = `0.2.2-rc.5` @ `9c2670d3bce5275e0d1610272958121af87787bb`，端口 `13000-13049`，目录 `tests/deepseek-harness-next`，CI 腿顺序 = materialize → assets → tests。 | `docs/TEST_METHODS.md` §11 | 2026-11（§11 引入轮） | owner / 宿主升级轮 | — |
| 16 | 测试运行时用发布包 tar.gz 传输（`@deepseek-ai/node-addon-system-linux-x64@0.1.2`，sha256 `77fb771b…`），pin `landlock-run` 与 `glibc/system.node` 两文件；本机构建字节被拒。 | `docs/TEST_METHODS.md` §9.1 | 2026-11-16 | owner | — |
| 17 | `docs/trial/TRIAL-REPORT.md` 是证据类产物（「不是发布说明」），其结论不构成发布/需求裁决；被推翻的判读以新证据为准。 | `docs/trial/TRIAL-REPORT.md:1-10` | 2026-12-05 | trial 线作者 | — |
| 18 | 新修复落地后只要通过审查与 CI 即可合并；试用标签沿用 `v0.3.0-trial.xx`，PR #906 通过审查与 CI 后单独使用 `v0.3.1` 供实机试用。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14071`、`:14315` | 2026-12-13 | owner | 2026-12-07 统一格式的约束仅在本轮被取代。 同日更早的发布门红线「PR #822 仍 DRAFT；no merge / no release / no new tag」（`dev/agent-workflow/SESSION_ROUTER_LOG.md:13854`、`:14067`、`:14054`@2026-12-07 → 全禁）→ 对 tag 主题失效；对「#822 转绿」与「release」仍有效（`dev/agent-workflow/SESSION_ROUTER_LOG.md:14161` 佐证） |
| 19 | 后续开发从 `v0.3.0-trial.50` 开始：把 `vnext/a1-cut` tip 提升为长期线 `master`，产品字节 = `.50` 线字节；不动 `stable`、不打新 tag、不发 release；提升首选 fast-forward（零新提交、不改写 SHA），GitHub 不接受时用 merge commit，squash 与 rebase 都不用。 | `PR #888 body:3`、`body:5`、`body:7`、`body:29-30` | 2026-12-08 | owner | — |
| 20 | 提升时对早于 verbatim 规则生效前提交的 61 个 trial transcript（14 个目录、合计 2,091,402 B）做一次性具名认可，写入 `dev/ci/evidence-verbatim-grandfather.json`；只承认这 61 个精确路径，清单外仍按名称拒绝，不移动时间边界。 | `PR #888 body:11-17` | 2026-12-08 | lead | — |
| 21 | 因 `master` 受保护（必需 `pr-gate` / `ci-required` / `pr-settlement-gate`，`enforce_admins`），dev 线并入 `master` 只能走 PR 的 merge commit，不直推。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14155` | 2026-12-09 | owner | — |
| 22 | 本轮不产生 tag、不产生 release；`release BLOCKED` 不变；`stable` 未动。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14161`；`docs/STATUS.md`（2026-12-09 (4)） | 2026-12-09 | owner（裁决语境）+ lead（记账） | —（与第 18 条不矛盾：trial tag 不是 release，构成「trial 线自由、release 线封闭」双轨） |

本轮不把「已发货 / 已推送 / 在 tag 里」这类交付事实登记为裁决；它们的出处与清单属状态记录（`docs/STATUS.md` 与 `dev/agent-workflow/SESSION_ROUTER_LOG.md` 的 delivery 段）。

### T11 测试与证据纪律

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | 仓库根 `packages/` 的 9 个 production package 结构固定为 `contracts / domain / storage / runtime / tools / remote / client / legacy / testkit`：**顶层包名与归属不改、不新增第 10 个顶层包**；**包内部**在「未来 package 独立发布需要更强边界」时允许再拆分（开发计划:1317、`:1348`）；禁止把 legacy `packages/team` 源码复制进来。 | `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:741-743`（顶层名单与冻结措辞）；包内可再拆的原文 = 开发计划:1348 | 2026-08-29 | owner | 同日双文档措辞不同：任务分包 `:741` 称 9-package 结构「冻结」，开发计划 §8 只「推荐第一版使用 9 个 workspace package」（开发计划:1317）并留「未来需更强边界时从这些包内部拆分」的余地（开发计划:1348）。按「同日 → 载体级别兜底」并列取两者：顶层名与归属按冻结读，包内再拆按**未被废止**读；把「结构冻结」读成「包内部也不得再拆」是收窄，已作废。 |
| 2 | 测试基础设施落点固定为 `tests/homes/<world>`（DSH_HOME 必须在工作区内）、pristine 运行时 `tests/deepseek-harness-test-use`、端口回归 3180 族、file policy `workspace-write`、真实模型且 key 只在 `.credentials.yaml` 永不打印。 | `docs/TEST_METHODS.md:5`、`:13`、`:37`、`:70`；凭据边界 `docs/TRIAL-GUIDE.md:1150-1175` | 2026-09-12 | owner | `docs/plans/finished/TEAM_DTEST_WORKSPACE_PLAN.md:3-40`@2026-09-07 → 独立测试部署放 `tests/mock`（仓库内 DSH_HOME = `tests/mock/.dsh-home`）、宿主端口 3181；其中「DSH_HOME 在工作区内 / pristine 宿主 / file policy / 真实模型」四条被继承，落点与端口作废 |
| 3 | 测试宿主基线 pin = pristine upstream `0.2.0-rc.2` @ `639ed015397290b3745d163aafe02ffee4aa3f84`，版本与路径的唯一来源是 `tests/paths.mjs`，kit 一律从此取代次、禁硬编码。 | `docs/TEST_METHODS.md` §1 与 §7 基线 pin 表；`AGENTS.md` §会话开始必读 4；实测复核见 `dev/agent-workflow/SESSION_ROUTER_LOG.md:13773` | 2026-10-03 | owner（宿主升级轮） | 2026-08-29 只规定「`references/deepseek-harness-test-use` 保持 pristine」而未钉代次；`0.1.7-rc.1` @ `46a7f68b09`（2026-09-24 … 2026-10-03）；`0.1.5-rc.2` @ `fb2c4b9e69`（2026-09-17 起）；DSH `0.1.2` 不再支持 |
| 4 | 一切需要运行中 DSH 实例的验证（host smoke、插件 composition、Gate 复跑、E2E）必须用专用测试实例；严禁影响稳定开发实例 `:3080` 及其 `DSH_HOME`。 | `docs/TEST_METHODS.md:3` | 2026-08-29（用户裁决，「第二次裁决为最终」） | 用户 / owner | — |
| 5 | 端口族 = `3180-3199`、`3491-3500`、`13000-13099`、`13100-13199`（第四段由 2026-12-03 round 129 三代端口分区补入）；`3180` 永不租给 World，`3080` 禁用，`DSH_HOME` 必须在工作区内。 | `docs/TEST_METHODS.md`（端口 / §7 home 段）；`tests/paths.mjs:122-127` | 2026-10-26（端口放宽轮） | owner | — |
| 6 | 判 `ENV_BLOCK` 的唯一通路是合取：本模块 `preflightHostSandbox()` 在本进程产出、模块私有 `WeakSet` 品牌、`schema=u7-sbx-sandbox-preflight/1`（`tests/world-factory/lib/host-sandbox-assets.mjs:122`）；缺一条即不得判 `ENV_BLOCK`。 | `docs/TEST_METHODS.md:136-142` | 2026-08-29 起；2026-10-28 review round 1 起强制品牌；末次 2026-12-09 | owner / review round 1 | — |
| 7 | branch-local C2 不能替代 merged-head C2——合并到受保护分支后必须重跑 C2，分支内绿不算数。 | `docs/PARALLEL-INTEGRATION.md:9-12` | 2026-10-26（add）/ 2026-11-22（末次） | U7 / 并行集成协议 | — |
| 8 | 同一原因连续失败 3 次必须升级，不得继续重试。 | `docs/TEST_METHODS.md` §10.4 | 2026-11（§10.4 引入轮） | 测试协议 | — |
| 9 | `DEV-LIVE` 与 `CANDIDATE-C2` 是记录类别而非等级；混用 = `RECORD_CLASS_MISMATCH`，授权范围不符 = `GRANT_SCOPE_MISMATCH`。 | `docs/TEST_METHODS.md` §10；`docs/DEV-LIVE-OPERATOR-GUIDE.md` | 2026-11-09 | owner | — |
| 10 | 审计严重度三分：S0 = STOP-SHIP、S1 = MUST-FIX BEFORE P9、S2 = FOLLOW-UP / HARDENING。 | `docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:251-307`、`:2907-2967` | 2026-08-31 | lead | — |
| 11 | G8-S PASS 必须同时满足四层 DoD：Level A Semantic Backend Complete（14 项）、Level B Durable Backend Correct（8 项）、Level C、Level D。 | `docs/plans/finished/DSH_Agent_Team_vNext_P8-S_Backend_Closure_Plan_20260831.md:340-416`、`:1481-1947` | 2026-08-31 | lead | — |
| 12 | `docs/contracts/g3-report.md` 是 Gate G3 的 PASS 报告与证据，不是裁决。 | `docs/contracts/g3-report.md:1-20` | 2026-08-30 | P3-T6 | — |
| 13 | 审查意见与第三方建议属最低一级载体：`docs/reviews/` 下的对话记录只作参考，其结论不构成设计裁决。 | `docs/reviews/20261120-1700.txt`；`docs/alpha2-capability-completion-code-review.md:1-22` | 2026-11-20 | 第三方审查者 / 外部独立审查 | `docs/alpha2-capability-completion-code-review.md:22`@2026-09-12 → 以「是否与 4 份 20260829 冻结文档语义冲突」为核查基准；该判据随 2026-12-09 权威序改写废止 |
| 14 | 审查方法论沿用 R0–R5 的实质（独立 reviewer、证据目录、只追加日志、证据六字段 `command / exit code / host SHA / plugin SHA / OS-runtime / artifact-log path`），但「逐条 G0..G10 的 Gate 审查」已换成 12 腿 CI + 当期计划自带的 PR 级审查循环。 | `docs/design/11-gate-and-verdict-law.md:15-17`；`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:539-613`、`:2469-2516` | 2026-12-08 | owner | 六层审查 R0–R5 + G0–G10 逐条「criterion -> command/test/artifact -> PASS/FAIL」（同上@2026-08-29）→ Gate 审查形态已被 12 腿 CI 取代 |
| 15 | 单次操作的执行顺序固定（canonicalize → capability preflight → permission resolve → authority resolve → 若 ask 走 approval chain），且一次 allow 永不可复用。 | `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md` §12、§13 | 未标注（alpha4 治理阶段，该阶段计划自 2026-10-07） | owner | — |
| 16 | 矩阵等级是封闭枚举（`DONE / LIVE-CONFIRMED / ENFORCE-PARTIAL / PROBE-GATED / WIRED / WIRED-NOT-ACCEPTED / BOUNDED-DEF…`），`V@B` 与等级正交，Q7 source-drift 只校验「等级值出自证据源文件」这一文件级来源（增 / 删 / rename 判定），不校验等级推导过程。 | `docs/plans/active/alpha5-tool-io-governance/TOOL-CAPABILITY-MATRIX-9b2.md:9-14` | 未标注（头部约定 / CI Q5–Q7 校验对象） | owner + 工程治理 | — |
| 17 | green preflight 只表示「计划诚实且完整」，不表示行为被验证；矩阵任何等级不得引用 preflight PASS 作为行为证据，PASS 只是「允许花一次启动」的许可。 | `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:321-335` | 未标注（owner 审查轮裁定） | owner / 审查轮 | — |
| 18 | `TOOL-CAPABILITY-MATRIX-9b2.md` 与 `ALPHA5-EFFECTIVE-BACKLOG.md` 的文本是生成器的输入而非产物（三步仪式）。 | `docs/plans/active/alpha5-tool-io-governance/ALPHA5-EFFECTIVE-BACKLOG.md:60`（EF-05） | 2026-10-30 | 工程治理（RCA 转正） | — |
| 19 | 冻结实施合同的每条断言必须带四类标记之一（`[OWNER-DECIDED]` / `[PROPOSED-BY-MEMO]` / `[MEASURED]` / `[UNKNOWN]`），F1–F6 为冻结项，合同消耗但不替代 design authority。 | `docs/plans/memo/ute-g1-20261120/README.md`（§0 标记纪律；F1–F6） | 2026-11-20 | owner | — |
| 20 | `packages/**` 新增文件必须在 booking（如 `packages/testkit/test/p4t6-bookings/tinf-m2.json`）中登记文件数，否则 `p4t6-session-even…` 扫描门禁红。 | `docs/plans/memo/tinf-m2-oracle-20261114/README.md:20-22`、`:135` | 2026-11-14 | lead | — |
| 21 | 每次推送前必须在最终 HEAD 上独占跑全量门禁，绿了才推；且必须逐条核对 dist 产物（客户端 bundle 能搜到改动、runtime 重建 `dist` 后能确认新比较器）。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:13999` | 2026-12-07 | lead | — |
| 22 | 任何修复必须明示三条边界：是否在 tag 里、是否有人在真实宿主/浏览器里看过、哪些半边本轮不解决；`inferred` 与 `observed` 分开写，无证据处写 UNKNOWN。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14003`、`:14034`、`:14053`；`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:6` | 2026-12-07 | lead | — |
| 23 | 临时标记门已是合并门的第 4 条腿（`LEG_ORDER`，`scripts/ci-pr-gate.mjs:171`；`OPTIONAL_BY_DEFAULT` 只含 `census`）：标记集不等于基线集即阻塞合并。 | `scripts/ci-pr-gate.mjs:171`、`:189`；`.github/workflows/ci-product.yml:120-121` | 2026-12-07 ～ 2026-12-08 | lead（自查披露 → 升级为合并门） | 2026-12-07 的自查披露「临时标记门只接进 `ci:local`，不阻塞合并；要成为合并门需新增一条 leg」（`dev/agent-workflow/SESSION_ROUTER_LOG.md:14098`）→ 该 leg 已于 2026-12-08 新增（`c2699ea84`）并成为阻塞腿 |
| 24 | 合并门禁为 12 腿，其中含 `eb3-governance` 腿。 | `docs/STATUS.md`（2026-12-08 快照）；`2026-12-09 (2)` | 2026-12-08 | CI / 主代理 | — |
| 25 | 12 腿合并门全部 host-free（C1–C3 需要 pristine 宿主，不在门内）；`verify-zero-core` 扫描器不在 12 腿里，靠 `scripts/devex.mjs run security` 强制。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14170`；`docs/design/10-constraints.md` §2.7 与 §6 第 12 项 | 2026-12-09 | lead（如实披露） | — |
| 26 | `docs/design/` 的 22 篇里 19 篇是 `d3f5e9a47` 上的快照、`04` / `05` / `12` 三卷是 2026-12-08/09 新写（读的是当时的树），本轮没有为它建自动漂移门，漂移只能靠下一次人工回读。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14142` | 2026-12-08 | lead（自查披露） | 本行原文记「19 篇是快照」；2026-12-09 三卷入库后计数为 22，结论（无自动漂移门）不变 |
| 27 | 2026-12-09 提升头上所有门禁绿（`1a4149ecc8ce509658e0be5cb4bdafb0afd6cbd3`）；dual check-suite 失败已通过关闭 #822 解决。 | `docs/STATUS.md`（2026-12-09 (3)） | 2026-12-09 | owner / CI | — |
| 28 | 提升后仍不成立、也未修（不得读成「已修」）：`docs/design/` 只是设计陈述加现状对照，不改任何实现状态（`40`/`41` 一字未动；此时点计数 = 35 符合 / 6 不符 / 6 未接线 / 8 未设计 / 2 部分符合，该枚举只列五类、另有两类未列，合计 57 而非 62；IS-03 后按 T13 #12 翻正，当前基数 = 36 / 5 / 6 / 8 / 2 / 2 / 3，见 `docs/design/40-implementation-status.md:245-252`）。 | `docs/STATUS.md:8`（2026-12-09 (6)） | 2026-12-09 | owner / 主代理（事实陈述） | — |
| 29 | 本轮实际改动的文档 = `README.md` 的 Release status 段、新增 `## Design documentation` 入口、旧「Current master (alpha)」标 superseded；其余未改。 | `docs/STATUS.md:6`（2026-12-09 (5)） | 2026-12-09 | 主代理（按 owner 裁决执行） | — |

本主题 OPEN 0 条：原 1 条（「四裁决词」表归属）已结案——三套词分属审查裁决、任务状态机、机器门禁三个域，互不竞争；「四裁决」的正本在 `docs/ROUTER_RULES.md` §3.2，不在 20260829 任务分包名下。结论见 §3.1 第 24 项。

### T12 文档与权威治理

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | 同一主题以最晚出现的那一次决策为准（last decision wins）；文档自称「冻结 / final / 语义唯一权威 / 只读」不构成例外，与所在目录、篇幅、措辞强度无关。 | `docs/ROUTER_RULES.md:12-13`；`AGENTS.md`「文档权威序」首段；`docs/design/00-authority-and-generations.md:10`；`docs/design/CANON.md:109` | 2026-12-09 | owner（直接裁决） | 四份 20260829 文档自述权威序「DSH upstream public contract > Architecture > UI Design > Dev Plan > legacy code/docs > 实现便利」＋ TaskDoc 的「架构 → UI → 开发计划 → 本文」冲突顺序（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:60-73`、TaskDoc `:16`@2026-08-29）→ 该序作废；未随改写清除的旧序残留 6 处 = `docs/ROUTER_RULES.md:154,157,167,181,202,204`（@2026-08-29 原文，2026-12-09 只改 §权威序）、`docs/STATUS.md:585`/`:830`（@2026-09-30）、`docs/contracts/freeze-confirmation.md:17-19`（@2026-08-30）、把 `dev/agent-workflow/graph.yaml#current_contract` 当当前权威的 3 处（`docs/glossary.md` / `plan-citation-interface.md` / `INDEX.md`@2026-10-23，由 T8 的指针裁决取代） |
| 2 | 载体不设等级、时间才是等级：`docs/plans/{finished,active,memo,issue-fix,third-party}/`、`docs/design/`、`SESSION_ROUTER_LOG.md`、ADR 与 `registry.yaml` 决策登记、已合并 PR 的描述与审查结论都是合法决策出处。 | `docs/ROUTER_RULES.md:14`（判定细节 1）；`AGENTS.md` | 2026-12-09 | owner | — |
| 3 | 沉默不是废止：后出文档没提到某主题不等于该主题作废；只有显式「取代 / 否决 / 停用 / supersedes / 不再适用」才构成废止，且必须写清替代出处并登记进被取代清单。 | `docs/ROUTER_RULES.md`（判定细节 2）；`AGENTS.md` | 2026-12-09 | owner | — |
| 4 | 同日或日期不可判定时按载体级别兜底：(a) owner 当轮直接裁决（含执行日志逐字记录的裁决）> (b) 已合并计划 / ADR / 决策登记 > (c) memo / 设计草案 > (d) 一次性分析 / 审查意见 / 第三方建议；仍不能判定 = OPEN，禁止按方便实现的那份办。 | `docs/ROUTER_RULES.md`（判定细节 3） | 2026-12-09 | owner | — |
| 5 | upstream 公开契约（`package.json#exports`、宿主 release 内既有行为、DSH 官方 API）是外部事实，任何内部决策都不能「否决」它；冲突本身按 `CORE_SEAM_BLOCKER` 处理。 | `docs/ROUTER_RULES.md`（判定细节 4，`:17`） | 2026-12-09 | owner | — |
| 6 | 两层互不越权：执行协议层（谁执行 / 几次 / 门禁 / 状态流转）与设计裁决层（产品行为 / 架构 / UI / 约束）各自内部按最晚者胜排序，互不覆盖对方的主题。 | `docs/ROUTER_RULES.md`（判定细节 5） | 2026-12-09 | owner | — |
| 7 | `docs/design/` 是本仓唯一的权威设计集，后续开发的设计权威全部转移到它；每个主题必须给三件套 = 唯一陈述句的当前裁决 + 可回溯出处 + 被取代的历史版本，缺一即不合格。 | `docs/ROUTER_RULES.md:9-11`；`AGENTS.md`「权威落点」段；`docs/design/00-authority-and-generations.md:8`、`:12`；落库轮 `dev/agent-workflow/SESSION_ROUTER_LOG.md:14127-14143` | 2026-12-09（落库 2026-12-08） | owner | — |
| 8 | `docs/plans/finished/` 的四份 20260829 文档（Architecture / UI / Development Plan / Task Decomposition）是历史基线 + 证据，在其被覆盖的论题上已被更晚决策取代，不得再被引用为「语义唯一权威」。 | `docs/ROUTER_RULES.md:17-25`、`:27`；`AGENTS.md`；`docs/design/00-authority-and-generations.md:8`、`:12` | 2026-12-09 | owner | 四份文档的自述冻结声明 @2026-08-29：Architecture「语义基线冻结，本文规定对象模型、所有权、持久化边界、运行时语义、信息流、权限模型、生命周期、兼容性、恢复与 fork 语义」（`DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:10-16`、`:2926-2956`）、UI「核心 UI 语义已冻结，冻结的是产品映射」（`DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:3-6`、`:2495-2518`）、Dev Plan「不重新定义产品架构或 UI 语义」（`DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:14-18`、`:322`）→ 自述的冻结地位作废，范围描述只作历史证据 |
| 9 | 发现两处文档对同一主题给出不同结论时执行四步（取各自决策日期 → 判谁更晚 → 把结论连同两处出处写进 `docs/design/` 的被取代记录并把旧处标 superseded → 判不了就 OPEN 并升级 owner）；禁止按实现便利选一份、按目录级别选、两处都留着当「两种口径」。 | `AGENTS.md:45`（冲突处理程序段）；`docs/design/00-authority-and-generations.md:3` | 2026-12-09 | owner | — |
| 10 | TaskDoc 只细化「谁做、何时做、如何隔离、如何审查、何时可合并」，不重新定义产品语义；其冻结执行纪律包括 9 包边界、shadow 审查独立性（硬 Gate 至少一名未参与实现的 reviewer）、一轮 WIP 限制、`LOCKED_SURFACE` 只能由 owner task 修改、一任务一分支一 worktree 一写者、Gate 后禁 rewrite history。 | `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:14`、`:335-361`、`:450-483`、`:2425-2467` | 2026-08-29 | owner | — |
| 11 | 新仓库自己拥有 Architecture/UI baseline copy-or-link、Development plan、Blueprint schema docs、Remote API docs、operator guide、migration guide、release compatibility matrix；DSH upstream 不再因 Team feature 修改 config catalog / module graph / persistence catalog / Agent Notes / package README tables。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:3667-3693` | 2026-08-29 | owner | — |
| 12 | 术语与命名的冻结内容：产品名/仓库名不再长期使用 `dsh-team-vnext`；Team Mode ≠ AgentPreset、TeamBlueprint ≠ AgentPreset；`memberId` 不得同时充当定义与运行时 identity；Team 对象词只有 TeamBlueprint / LeaderTemplate / MemberTemplate / TeamSession / LeaderInstance / MemberInstance / TeamDomain / TeamIntent / MemberInstanceRecord。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:296-324`；`DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:56-70`、`:2859-2861`；`docs/design/CANON.md` | 2026-08-29（design 侧末次 2026-12-08） | owner | — |
| 13 | 停止为未完成项新增治理机制：开放项不得靠再补一篇治理文档来关闭。 | `docs/plans/active/alpha5-sandbox-first/ALPHA5-END-STATE.md:40-41` | 2026-11-08（`ALPHA5-END-STATE.md:12` 的 dated banner） | owner | —（`ALPHA5-END-STATE.md:40` 第 4 条即该结论正文：停止为每个未完成项新增治理机制） |
| 14 | 文内修订优先级为 `A5 > A4 > A3 > A2 > A1 > 正文`；早期序言的「supersedes the text above」不赋予额外权威。另三条：歧义时保留限制的读法胜出；改变语义的条款必须就地应用到实施者当作任务的章节；已核实事实优先于审查者主张。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:846-852`（Global Precedence） | 未标注（alpha4 治理阶段） | owner | — |
| 15 | 当期实施计划 = `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`，计划正本在 `docs/plans/memo/alpha5-sandbox-first-20261101/`；`docs/plans/active/` 下的文件只是机器 `active_plan` 的载体（前缀为冻结 schema 与 `ci-pr-gate` Q2 要求），不复制计划内容，冲突以正本为准。 | `PR #537 body:1`、`body:5-9`；`docs/plans/active/unified-baseline-alpha5/current-implementation-plan.md:1-11` | 2026-11-02 | lead / owner | `docs/plans/active/alpha5-tool-io-governance/current-execution-plan.md`@2026-10-25 → 作为实施计划被 PR #364 取代（用户裁决「PR #364 合并 = 唯一实现计划」）；`docs/plans/memo/unified-baseline-alpha5-20261025/execution-plan.md` 的 U0–U7 执行计划（`PR #364 body:1-2`、`body:5-12`@2026-10-25）→ 被 alpha5-sandbox-first 计划取代；`docs/plans/active/unified-baseline-alpha5/current-implementation-plan.md` 的计划身份@2026-11-02 → 由 `current-authority.json` 指针切换实质取代，载体层无显式声明 |
| 16 | memo 是设计需求正本，不是运行时权威：设计/计划 Draft 只更新设计与计划，不改 `AGENTS.md`、`current-authority.json`、旧 active plan、历史证据与稳定实例。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:3-5`、`:18` | 2026-11-03 | owner（原则）/ lead（载体声明） | — |
| 17 | 权威切换是单独的最后决策；旧现行机器合同与新设计目标冲突时必须由独立 Authority Migration PR 有序替换，不形成双权威。 | `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:153`；`IMPLEMENTATION-PLAN.md:13`、`:171` | 2026-11-03 | owner | — |
| 18 | 命名与术语以 `docs/design/CANON.md` 的正名判据为准；memo 树对这些命名问题（产品 id、`plugin/vnext/` 与 `plugin/team/`、`p4t6-bookings`）没有裁决，不得据 memo 推断历史上曾允许 `vNext` 作产品名。 | 反证：`docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md:275`（`plugin/vnext/` 唯一出现处，纯路径）；`docs/design/CANON.md:164` | 2026-12-08（design 侧）；memo 侧无日期 | 文档治理（design 侧） | — |
| 19 | `ROUTER_RULES.md` §0 规定当期计划优先裁决：模型路由解绑，每 Gate 三 reviewer 与每任务 ≤3 次上限由计划的 PR 级审查循环取代。 | `docs/ROUTER_RULES.md:43-45`（§0 裁决内容段） | 2026-10-07 | 用户 | — |
| 20 | §0.1 规定 capability-face 的角色分工，运营侧解释见 `docs/DEV-LIVE-OPERATOR-GUIDE.md`。 | `docs/ROUTER_RULES.md` §0.1 | 2026-11-06 | owner | — |
| 21 | `docs/plans/` 纳入 git 跟踪（`finished`/`paused`/`issue-fix`/`third-party` 一并纳管），已完成计划移入 `finished/`；`.gitignore` 只保留 `*:Zone.Identifier`。 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:5145`、`:5153` | 2026-10-07 | owner | — |
| 22 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md` 是向 owner 提交的 11 组裁决请求（现状 / 选项 / 推荐 / 改动后可见行为），不含代码改动，不得被引用为「owner 已决定」。 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:4` | 2026-12-07 | lead | — |
| 23 | owner 裁决落地时必须写进 `dev/agent-workflow/SESSION_ROUTER_LOG.md`（只追加）与 `docs/STATUS.md` 当前段。 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:485` | 2026-12-07 | lead（已被设计卷收编） | — |
| 24 | 裁决按体量分档执行：小的正确性 / 诚实性改动立刻做；需要 schema 载体或设计改动的单独立项，先出计划 PR。 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:486-489` | 2026-12-07 | lead | — |
| 25 | 修复方不得自行关闭用户的 issue，每条都要 owner 或作者复核后关闭。 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:490` | 2026-12-07 | lead | — |
| 26 | 当前态文档禁用下列 token：`已测` / `测过`（必须点名 C1/C2/C3 级别）、`长期权限`、`双 current`、`工具全集`、`memberId`（改 `templateId`/`instanceId`/`childSessionId`）；表内三行只叙述、未给禁用 token（`docs/terminology.md:23`、`:24`、`:25`），其中即「运行期审批 vs 代码审查」与「legacy Team SessionEvent 词汇」两条。 | `docs/terminology.md:16-24`（第 4 列 = 禁用 token，机器解析） | 2026-10-23（add）/ 2026-12-08（末次） | terminology 表 / 文档门禁 | — |
| 27 | 不得用「已测 / 测过」笼统表述状态，必须点名 C1（分支内构建与单元证明）/ C2（候选在真宿主上的真装配）/ C3（发布截面验证）；C1 成功永不意味着 C2；非通过判决词 = `NOT_VERIFIED` / `REFUSED` / `ENV_BLOCK` / `SKIP`。 | `docs/glossary.md:16`（C-EB-0009）；`docs/terminology.md:16`；`docs/TEST_METHODS.md`（判决词） | 2026-10-23 | glossary（C-EB 系）/ 术语门禁 | — |
| 28 | 临时标记数量以已提交的普查基线为准：`scripts/check-temporary-markers.mjs` 对 `dev/engineering/vocabulary-baseline.json` 比对，新增 = `MARKER_NEW`，基线内 = `MARKER_STALE_BASELINE`，只允许 `--allow-growth` 显式放宽。 | `docs/CONVENTIONS.md` §1 | 2026-12-08（add）/ 2026-12-09（末次） | 文档治理（CONVENTIONS） | — |
| 29 | 标记分三类族：dead / live / pending；不得用「看起来像已解决」的措辞掩盖未解项。 | `docs/CONVENTIONS.md` §2 | 2026-12-08 | 文档治理 | — |
| 30 | 不可逆重命名（分支名、预设 id、已发布 tag、dist 目录名、`tests/homes/<world>`）属 owner 决策，代理不得自行改。 | `docs/CONVENTIONS.md` §4 | 2026-12-09 | owner | — |
| 31 | 术语扫描只扫当前态文档；历史文本（已完成计划、日志、快照）必须保留原样、不得「清洗」；新增禁用 token 必须带 concept id。 | `docs/terminology.md:29-34`（Rules） | 2026-12-08 | 文档治理 | — |
| 32 | `docs/glossary.md` 的 C-EB-0001…0008 是 Alpha.5 契约的重述，C-EB-0009…0013 是 `proposed-not-ratified`——glossary 的多数行不是已生效法条。 | `docs/glossary.md:27-30`（§Status） | 2026-10-23 | glossary 作者 | — |
| 33 | `docs/contracts/engineering-baseline/` 不是已批准的法律：所有 id 均为 `proposed-not-ratified`（直到 registry 审批 + Contract Owner review）；它不是 Alpha.5 权限契约，也不是冻结契约记录。 | `docs/contracts/engineering-baseline/README.md:1-20`；`INDEX.md:1-20`、`:147-152` | 2026-10-23（add）/ 2026-11-27（末次） | Tooling Owner / 提案方 | — |
| 34 | 概念晋升阶梯 = Idea→Decision→REQ/INV→AC→TEST→RUN；批准要求 `ratified_by` 指向一条存在的决策记录；错误码 `ID_RATIFIED_WITHOUT_DECISION` / `ID_RATIFIED_BY_UNKNOWN_NOTE` / `ID_STATUS_MISSING` / `ID_STATUS_UNKNOWN`；AC 必须点名 C1/C2/C3 级别。 | `docs/contracts/engineering-baseline/promotion-rules.md`（全 44 行） | 2026-10-23 | 工程基座提案 | — |
| 35 | `plan-citation-interface.md` 的引用块是「offered, not adopted」：不取执行权威、块只描述；规则码 `PLAN_CITATION_MISSING` / `_UNKNOWN_COMMIT` / `_CONFLICT` / `_INCOMPLETE`；历史计划永不回溯打标；采纳是 phase owner 的决定。 | `docs/contracts/engineering-baseline/plan-citation-interface.md:3-12` 及规则段 | 2026-10-23（add）/ 2026-10-25（末次） | 提案方（未采纳） | — |
| 36 | 审查与差异读取有硬上界 64 MiB，超界即 `DIFF_UNREADABLE`（fail-loud，不截断后假装读完）。 | `docs/contracts/engineering-baseline/README.md:45-54`（round 127） | 2026-11-27 | round 127 裁决 | — |
| 37 | `docs/STATUS.md` 是 living 的 dated 快照序列，非权威源；权威 = `dev/engineering/current-authority.json` 指针解析结果 + `SESSION_ROUTER_LOG.md` 最新条目；每段最新在最上，其下各段照留为 dated 历史快照。 | `docs/STATUS.md:1`（快照横幅）；`AGENTS.md:93`（状态与恢复）；`AGENTS.md`「目录约定」STATUS 行 | 2026-12-09（最新横幅） | 主代理（文档系统定位） | — |
| 38 | `dev/engineering/registry.yaml` 只是手维护的工作包与 PR 登记，不是裁决清单：条目无日期字段、无 `supersedes` 字段，也不声称产品交付或发布。 | `dev/engineering/registry.yaml:1-6`（头注释逐字「hand-maintained … decisions only」）、`:24-31`（entry 只有 kind / title 与三个 status，无 date、无 supersedes） | 未标注（文件内只给 as of 2026-10-23 / 2026-10-25 两个锚点） | 不明 | — |

本主题 OPEN 0 条：原 1 条（`docs/plans/paused/` 四份是否已被 20260829 四份取代）已结案——题面不成立（`ADR-001` 决策日 2026-09-09 晚于 20260829），且无显式废止语句，按「沉默不是废止」保持 `historical-evidence`。结论见 §3.1 第 25 项。

### T13 产品定义与范围

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | 产品目标是重新建立**身份、所有权、持久化与运行时边界**，不是为既有 Team Mode 增加更多工具；任何改动都要能回答它强化了这四件事中的哪一件。（重构线相应范围由 T15 #2 取代。） | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:90-95`（四个目标分别在 `:96-107`、`:108-119`、`:120-123`、`:124-136`）；`docs/design/05-product-definition.md` §1 | 2026-08-29 | owner | 更早把它读作「Team Mode 的一批额外工具」的写法（`docs/plans/paused/` alpha.1 期文字）→ 已被本条取代 |
| 2 | 本版本明确不做十六项：formal WorkstreamInstance / WorkflowState / automatic workflow transition / automatic task-completion inference / DAG scheduler / router-driven automatic activation / arbitrary transition effects / Git branch-worktree lifecycle management / cross-route mandatory information-flow control / Blueprint hot upgrade-rebind / per-member AgentPreset / instance conversation cloning / cross-Session live memory-history search / Team-specific DSH SessionEvent vocabulary / core-host-client patch dependency / official private experimental Agent Teams runtime dependency；命中即不得「顺手做掉」，改表 = 新裁决。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:137-163`；SessionEvent 禁令另见 `AGENTS.md` 红线段；patch dependency 由 R1–R3 承接（`docs/design/10-constraints.md:57-63`） | 2026-08-29 | owner | —（清单自建立以来未被删项；按 `AGENTS.md` 判定细节 2「沉默不是废止」，后续文档不再提它仍然有效） |
| 3 | 所有权边界固定：宿主拥有 Agent 工厂与生命周期原语、Session 与第一人称耐久执行史、AgentPreset 组合、模型选择与 provider-model-effort 路由、System Prompt 组装、工具注册与执行管线、Skills 注册表、MCP 底座、权限底座、通用 Subagent、存储域、Remote、客户端模块图、对话与轨迹、原生 Session fork；Team 只消费这些公开能力，拥有蓝图/TeamIntent/TeamSession/模板与实例/TeamDomain/准入/策略解析/兼容/生命周期/协作消息/控制审批/进度活动/账本/聚合投影/Remote API/Team UI/legacy adapter，不复制宿主内部实现。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:164-190`（宿主清单）、`:191-215`（Team 清单）、`:216-242`（AgentPreset 与 TeamSession 正交）；机器判据 `docs/design/30-host-seams.md:227`、`AGENTS.md:6` | 2026-08-29（边界）/ 2026-12-09（R1–R3 可判定化） | owner | —（R1–R3 是同一结论的可判定化，不是替代；被 R1–R3 取代的是 `CORE PATCH BUDGET = 0` 这个字面口号，见 T6 #1） |
| 4 | 产品用户面只有三类角色：operator（部署/登记可信工具/选受治预设/定网络准入）、Leader（建成员/委派/收集/请求控制/归档）、Human Admin 或 reviewer（审批面上给 allow / deny / 升级）；Member 不是用户角色，是被治理的执行体。 | operator 登记制 `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:69-73`；Leader 工具面 `docs/design/22-capabilities-and-tool-io.md:181-196`；可决角色闭集与「执行者不得裁决自己」`docs/design/26-lifecycle-and-control.md:174-176`、`:182-184`（`tools.ts:997-998`、`types.ts:194-198`） | 2026-11-03（operator）/ 2026-10-07（审批面角色）/ 角色划分沿用 2026-08-29 | owner | 早期「Member 也能审批」的读法作废：Leader 可自审成员目标扩张（T3 #4），但 Member 不因此获得裁决权 |
| 5 | 入口形态：原生 `New Session` 保持不变，Team 提供**独立 `New Team` 入口**与 Team 自有创建面板（overlay / modal / panel），另允许恰两个 contextual 入口；不得把 Team 做成原生新建流里的一级切换。（重构线相应范围由 T15 #1 取代。） | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:77`（采纳侧 = 「原生 New Session 保持不变；Team 插件提供独立 `New Team` 入口与 Team-owned creation panel」）、`:155-190`、`:218`、`:2345`（Team Tab 以 additive `conversation.view` 接入） | 2026-08-29 | owner | `:77` 左列「原生 `New Session` hero 内 `[Agent] [Team]` 一级切换」→ 被同页右列取代（理由：`Ordinary DSH remains ordinary`，同页 `:102-109`） |
| 6 | `Team Tab` 是 Team 的 aggregate control plane，段序固定（Header（身份）→ Timeline → Members → Activity / Progress → Events（账本）），条件性 governance 为附加段；Team 级协调一律在 Team Tab 看，不注入第一人称对话流。（重构线相应范围由 T15 #1 取代。） | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2392`、`:107`、`:698-760`（§12 总体段序）；呈现范围与差异分类 = `docs/design/29-remote-and-ui.md` §2.1、§4.2.1–§4.2.4 | 2026-08-29（段序与五区名）/ 2026-12-08（条件治理段与段键） | owner | —（原「原文五区名被实现轮改写」的读法作废：Header 无独立视图是 `29` §4.2.3 的实现空白，第五段只是代码段键不同，治理段是附加段；段序未变） |
| 7 | 首用门槛：普通用户**不需要理解任何 policy layer** 就能开始工作；信封、上限、审批策略是次要层，默认路径不要求先配它。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:109`（Advanced controls are secondary）、`:102-109`（八条产品 UI 原则） | 2026-08-29 | owner | 早期要求先配策略再能建队的读法作废（同 `:109`） |
| 8 | 四个产品承诺缺一即产品缺陷：正交（装不装这层，普通 Agent 核心交互不变）、耐久身份（不依赖进程内 registry）、可解释的拒绝（能说清哪一层/哪条规则/哪个轴）、无静默回退（不可用 / 被拒 / 被抑制 / 已降级 / 结构错误必须分开说）。（重构线相应范围由 T15 #2 取代。） | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:102-109`（八条 UI 原则）；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:120-123`；七词判据 `docs/design/29-remote-and-ui.md:377`（`DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:2017-2063`）；拒绝点名轴与规则 = T5 #2 | 2026-08-29（正交/耐久/无静默回退）/ 2026-11-02（拒绝可解释，T5 #2） | owner | 把「降级」与「拒绝」合并成一条提示的写法作废（同 `:2017-2063` 七词判据）；「静默回退到不受治路径」从未被允许 |
| 9 | 能力面对外 = **十六个 `team_*` 工具**（十四份字面 spec + 两份同一工厂生成），共有必填参数 `rootSessionId` 与 `requestToken`；「十六」是代码自我声明，**不是冻结闭集**，扩集必须同批更新工具表、验收矩阵与 `capabilities` 契约（2026-12-11 加入的 `team_shell_task` 已于 2026-12-12 更名为 `team_shell_ask`，见 T6 #21）。 | `docs/design/22-capabilities-and-tool-io.md:12`、`:181-223`（`tools.ts:1901-1918`、`:1683-1694`）、`:200-223` | 2026-08-29（成立）/ 2026-11（多轮扩展后 owner 认可）/ 2026-12-11（加第十六项） | owner | 「冻结十三」的读法作废（`tools.ts:1683-1694` 自述扩集史） |
| 10 | 模型不由 Team 提供：Team 只声明用宿主的哪个路由与 effort，模型选择与 provider 路由属宿主；因此「换模型」不是本产品功能项，产品只承诺在同一路由上治理调用。 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:164-190`（`ModelSelection / provider-model-effort routing` 在宿主清单内）；T13 #3 | 2026-08-29 | owner | —（Alpha.4 的「模型路由解绑」是执行协议层裁决，不改变本条） |
| 11 | 界面刷新是客户端固定节拍拉取（默认 3 000 ms），产品不依赖 server push；且「有没有团队」只能由权威读回答，客户端缓存与投影不得代替它；3 s 是刷新节拍、不是延迟上限。 | `packages/client/src/state/team-refresh-coordinator.ts:152-154`（tick cadence，frozen default 3000）、`:331`（`tickMs` 缺省 3000）；`docs/design/29-remote-and-ui.md:267`（七个零态词） | 2026-11（client 实现轮，lead 执行 owner 的「无 push」约束）/ 2026-12-08（设计集固定为产品陈述） | owner（约束）+ lead（落地） | 以轮询间隔充当实时性承诺的写法作废（3 s ≠ 延迟上限） |
| 12 | 对外交付物须注明蓝图版本，承认集见 T2 #2，试用蓝图示例见 T2 #7。 | `docs/BLUEPRINT-VERSIONS.md:35-41`、T2 #18 | 2026-12-12 | owner | R131 的三代语法范围已扩至 v6，v4 的两类 I/O 规则继续沿用。 |

本主题 OPEN 0 条：十六项否定清单与四承诺都是可判定陈述句，争议只可能发生在「某个需求是否命中清单」，那是执行层判断，不是裁决缺口。

### T14 核心设计规范的效力

| # | 当前裁决（一句话陈述句） | 出处 | 决策日期 | 决策者 | 被取代的历史版本（出处@日期 → 当时结论） |
| --- | --- | --- | --- | --- | --- |
| 1 | `docs/design/06-core-design-specification.md` 是**产品形态与功能描述的唯一权威**：凡对 A–E 覆盖论题给出不同结论的，无论写在 `docs/design/` 其余各篇、`docs/plans/**` 还是实现里，一律以 `06` 为准，「两处口径都留着」不再是合法形态。 | owner 2026-12-10 交付的《DSH Agent Team — Core Design Specification》原文（A–E 正文逐字入库）；`docs/design/06-core-design-specification.md:1`、`:3`、`:4`；入库字节摘要 = `dev/engineering/core-spec-control.md` §2 的 R1 | 2026-12-10 | owner（落库 lead） | 此前产品形态与功能描述散在 `05-product-definition.md` 与 20–30 各篇、冲突时按篇择一或并列保留（各篇 2026-08-29…2026-12-09 的分散表述）→ 被本条统一为单一权威；`docs/plans/finished/` 四份「语义唯一权威」的地位已由 T1 #8 于 2026-12-09 作废，本条不是恢复它 |
| 2 | 任何实现或设计只要与 `06` 冲突，**必须登记并安排调整**：冲突逐条进 `dev/engineering/core-spec-control.md` §3（`06` 条款 / 对方位置 / 性质 / 判定 / 处置 / 状态 / 登记日期），判定与状态各为闭集，未处置的冲突以 `OPEN` 或 `已排期` 可见。 | `docs/design/06-core-design-specification.md:5`（修订与冲突记在本篇之外）；`dev/engineering/core-spec-control.md` §1 第 2 条、§3；判据 `scripts/verify-core-spec.mjs` 的 `CONFLICT_*` findings | 2026-12-10 | owner（落库 lead） | 此前冲突只由发现者在执行日志或 PR 描述里口头记录、不形成可清点的登记（`dev/agent-workflow/SESSION_ROUTER_LOG.md` 各轮条目）→ 被本条取代为台账形态 |
| 3 | `06` 的**每次变更必须有明确记录**：任何字节改动先在 §2 追加一行修订（`R<n>` 连续、新 `sha256`、摘要、变更范围、记录人），摘要不符即 `LEDGER_DIGEST_STALE`，不得出现「同一修订号对应两份字节」。 | `docs/design/06-core-design-specification.md:5`；`dev/engineering/core-spec-control.md` §1 第 3 条、§2；判据 `scripts/verify-core-spec.mjs` 的 `LEDGER_*` findings | 2026-12-10 | owner（落库 lead） | 此前 `docs/design/` 各篇的改动只留 git 历史、无卷内修订摘（如 `05` 的历次改写）→ 被本条取代为「字节摘要 + 修订号」双记账 |

本主题 OPEN 0 条：三条都是可判定陈述句，且各有一个机器面（承载声明、§3 闭集、§2 字节摘要），争议只可能发生在「某处结论是否落在 A–E 的覆盖论题内」，那是 §3 登记时的判断题，不是裁决缺口。

### T15　v0.4.0 重构线设计

仅[重构目标](../plans/active/v0.4.0-health/scope.json)且规划获批时适用。对照 [06](06-core-design-specification.md) 效力第 7 条。维护线保留 T1–T14 原范围。下表 #1 至 #7 来源中的日志为 2026-12-18 的用户要求与实施方决定，不能由 PR 存在推得已交付。

| # | 当前裁决 | 出处 | 决策日期 | 决策者 | 被取代的历史版本 |
| --- | --- | --- | --- | --- | --- |
| 1 | [32](32-v040-experience.md) 新建时可选受限预设。Leader 会话与团队面板共用待办，按需进入成员，审批不抢焦点 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14369` | 2026-12-18 | 用户 | 取代 T13 #5 的普通入口绝对不变和 #6 的会话内无协调操作。§3.2 第 1、2、21、23 项与 G.3 在重构线按此处理。首次打开不创建用户未要求的可见团队，内部定位对象不充当团队。创建后提供明确入口，不自动请求模型 |
| 2 | [31](31-v040-rebuild.md) §1–2。Team 与独立普通会话权限插件共用策略和执行。只有另装并主动选用受限预设才改变所选普通会话 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14369-14370`、`:14380` 与 #918 A-01 至 A-03 | 2026-12-18 | 用户确认体验，实施方定结构 | 取代 T13 #1 的单产品解读、#5 的入口范围和 #8 对另装且已选择的普通会话不加区分的承诺。原 Team 组织目标和未选择者的正交性不变。G.5 按真实服务归属判定，提及工具不授予接管权 |
| 3 | [31](31-v040-rebuild.md) §3–5。按变更后的权限核对上界，越界明确拒绝或请求授权。新建默认 v7，解析和运行集为 `[3,4,5,6,7]`，1、2 仍退役。模板工具限制用 v7 可选字段，实例差异由持久修订提供 | 核心规范 C1–C5、`dev/agent-workflow/SESSION_ROUTER_LOG.md:14370`、`:14380` | 2026-12-18 | 实施方 | 取代 T2 #2、#18 在本代的版本上限和 §3.2 第 4–6、10–12、14 项、G.2 的未决分歧。命令形状不保证脚本内容，提案时检查可执行性，拒绝歧义路径与无效字段，实际限制读写和最小依赖。保留 G.1 的人类身份与 G.6 的写不依赖读 |
| 4 | [31](31-v040-rebuild.md) §6。同代内按持久状态恢复审批，等待超时不改变裁决。普通问答按公开能力恢复或显示中断，工作区观察不推断写入者 | 核心规范 B、C 与 `dev/agent-workflow/SESSION_ROUTER_LOG.md:14380` | 2026-12-18 | 实施方 | §3.2 第 16、19、20 项与 G.4 在重构线按本条处理。界面重载不终止工作，不重放审批 |
| 5 | [31](31-v040-rebuild.md) §7。每个产品仅承诺对应宿主和后端真实验证的行为，完整验收后发布 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14368`、`:14374`，G.7 | 2026-12-18 | 用户与实施方 | 取代以旧套件或其他组合通过推断可交付的做法。§3.2 第 17、22 项按各宿主真实旅程判定，保留 G.7 的宿主环境事实优先 |
| 6 | [31](31-v040-rebuild.md) §3、§5。受管 Web 按主体和工具控制通断，目标与跳转由宿主处理 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14379`、核心规范 C5 | 2026-12-18 | 用户 | 取代 22 §工具条目第 403 行共用开关、27 第 47 行目的地检查、30 第 218 行旧服务装配在新版的适用性，以及初稿的目标与跳转过滤。T5 #6 仍是布尔轴，求值单位为工具。要求目标限制的配置明确拒绝 |
| 7 | [31](31-v040-rebuild.md) §6。旧世界不迁入，保留原环境，新版在独立数据域开始 | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14379`、核心规范 E | 2026-12-18 | 用户决定范围，实施方定隔离方式 | 取代 T1 #11、05 §10.22、29 第 307、443 行的旧团队只读入口、导出导入，28 §1.1 及第 512 行的旧域布局和初稿跨代转换。独立蓝图文本用于新建的验证与本代重启承诺保留 |
| 8 | [32](32-v040-experience.md) 团队是与对话、轨迹并列的常驻会话视图。选择成员先看详情，进入会话需要显式操作。后台更新保留焦点和视图 | 用户给出的 #950 原型及团队标签截图，#964、#965 | 2026-12-21 | 用户 | 补充 T15 #1 的交互位置，取代仅以临时面板查看团队进度的安排。新建团队仍可打开独立对话框 |
| 9 | [32](32-v040-experience.md) 各会话单独保留指挥台和事件的查看状态。用户主动切到另一视图后，不再完成之前的跳转 | #966 后续验收、#970 浏览器时序复验和本轮独立检出 | 2026-12-21 | 集成 | 细化 T15 #8，取代按整个团队共享查看位置的实现。成员详情、进入会话及审批仍须明确操作 |
| 10 | [32](32-v040-experience.md) 审批工具可在拒绝一次终端请求时附上修改建议。只给原会话仍在等待的这一次调用，裁决与审计保持原语义 | #881、#974 后的 rc31 审批回归与当前重构任务 | 2026-12-21 | 集成 | 取代仅返回拒绝状态、无法说明修正办法的工具行为。不改已批准命令和重启后的处理方式 |
| 11 | [32](32-v040-experience.md) 在独立重构线上交付可辨认的完整试用版，试用和正式版分别验收与标记 | 用户 2026-12-22 北京时间要求在 10 点前提供试用，证据充足时优先完整体验版 | 2026-12-22 | 集成 | 本轮落实此前可选的 alpha.3 试用。沿用正式发布验收，不把试用当成正式版，不迁移旧环境 |
| 12 | [32](32-v040-experience.md) 误装在旧数据目录时只停止 Team 操作，保留普通工作区和原数据。独立验收修正版试用 | 用户报告 rc.1 插件页更新与重启失败，隔离环境复现退出码 1 | 2026-12-22 | 集成 | 细化 T15 #7、#11，取代让旧数据检测中止整个 DSH 的行为。继续拒绝旧授权、旧任务与迁移 |
| 13 | [31](31-v040-rebuild.md) §3–6、[32](32-v040-experience.md) 不可兑现的配置与失效审批在预览/启用前给出明确状态；alpha.5 只修复实现偏差，权限边界与设计未决项不擅自裁决 | alpha.4 实测与系统审查发现：超时审批停留 pending、Guard 后端不可表示仍可确认、路径/信封校验不一致、权限族默认误套、示例缺少 Leader 信封 | 2026-12-23 | 集成 | 补齐实现与校验，保留原拒绝路径和旧标签；语义待裁决项（如 instance 与模板权限关系）继续作为开放工单，不在试用修复中发明规则 |
| 14 | [31](31-v040-rebuild.md) §3.2–3.5、§6，[32](32-v040-experience.md) 蓝图/权限与恢复 | 模板 `capabilities.permissions` 是初始规则，可在 `memberIoCeilings` 与 `permissionMutationEnvelope` 内由实例持久变更替换；当前无可消费入口的 ask 组合与 shell fingerprint mutation 在解析/预览前明确拒绝。重启/重开使激活代次变化时旧 pending 审批明确终结；只读权限查询不唤醒成员；归档写持久关闭意图；消息与审批记录有界并按各自实际结果结算。alpha.6 仅修复这些实现与并发偏差 | alpha.5 后的审计、并发复现与用户要求继续修复剩余 bug（#998、#1002–#1003、#1005–#1007、#1009–#1011 等） | 2026-12-23 | 集成 | 落实设计 31 的初始规则语义并明确拒绝不可兑现配置；不放宽 ceiling、一次性消费、旧数据隔离或旧标签。剩余不修复项继续登记，不作为已承诺能力 |
| 15 | [32](32-v040-experience.md) 同 `DSH_HOME` 新旧 Team 数据共存：已知 v0.3.6 旧数据只读保留不迁移，新版在独立数据域运行；旧 Team 会话归档后历史可看但禁止新模型步骤、原生/Team 工具、后台恢复与旧授权，Team 标签显示不兼容说明并可新建团队；历史团队新旧分组、旧团队标记已归档；独立符合本代规范（v3–v7）的蓝图可重新建团，旧快照/权限永不接续，v1/v2 与缺声明明确拒绝。归档保证仅适用于可识别的合法 v0.3.6 旧数据；未知/损坏/链接/不完整旧标记、混合与新版自身故障继续拒绝且不宣称归档。旧版不能与新版同时运行是安装/操作前置（新版不改写也不探测旧进程）。本条取代验收 S15、设计 31 §6 以及 R7.1/实验 I 中把已识别 v0.3.6 旧数据一律拒绝同 Home 启动、旧会话无任何只读归档说明的旧限制；受审基线文档正文保留原样，以本条与 32 的当前体验为准 | 用户 2026-12-23 要求参照远端建议实施产品升级并发布 alpha.7，升级不必更换 `DSH_HOME` | 2026-12-23 | 用户与集成 | 细化 T15 #7、#12：保留旧数据不迁入、普通工作区不受影响、旧授权/旧任务不接续；取代把已识别 v0.3.6 旧 Team 数据一律拒绝同 Home 启动以及旧会话无任何归档说明的过强落实。旧版与新版本不能同时运行 |
| 16 | [32](32-v040-experience.md) 管理技能库与成员挂载。蓝图新增 v8：顶层 `skillLibraries` 可多个，每库有唯一 id、绝对或 `~/` 路径、技能清单与条目内容哈希；模板 `capabilities.skills` 为闭合的 `default`（`disabled` 或 `runtime-adjustable`）+ `entries[]`（`library`/`name`/`availability`（`available` 或 `disabled`）/`mountOnStart`）。`disabled` 条目永不可挂载，`disabled`+`mountOnStart: true` 拒绝；未登记项按 `default`；成员首轮前按 `mountOnStart` 材料化初始挂载，运行时由 leader（v8 授予团队工具与治理动作）或已核实 owner/人类在模板上界内调整，成员不能自管。运行时库只持久化位置、清单、哈希、条目修订与治理元数据，不存正文；库条目更新推进条目修订并令已挂载记录 stale，须 leader/owner 显式重新挂载（内容回退或只改路径也不自动恢复）；仍被挂载（含 stale/归档）的条目移除被拒绝；同成员不能同时挂载同名条目；初始挂载不可满足时实例创建失败并回滚。v3–v7 只保留解析/哈希，不产生运行时挂载。挂载不授予工具权限；授权不使用 `permissionMutationEnvelope`；宿主技能经公开 seam 按成员作用域隔离加载；无法保证隔离时拒绝启用该技能面 | 用户 2026-12-24 设计确认 | 2026-12-24 | 用户 | 细化 T15 #3 的蓝图版本与技能语义（v8 为新建默认，v3–v7 不产生运行时挂载）；取代 `22-capabilities-and-tool-io.md` §2.3 旧 TeamSkillsProvider 目录过滤、旧 `capabilities.skills` allow/deny 物化及 G.6 的技能能力面限制读法在重构线的适用性。`permissionMutationEnvelope` 仍只管工具权限上界 |

**安装归档边界（2026-12-24）。** GitHub `github:` 安装只从源码归档获取运行时文件；测试、文档、脚本、开发目录与历史证据保留在仓库和完整检出中，不进入安装下载。当前试用标签为 `v0.4.0-alpha.8`；旧标签只保留 `v0.3.6`。

**旧版单文件读取上限（2026-12-26）。** 合法 v0.3.6 单文件 `storages/team_domain.json` 的只读读取上限提高到 64 MiB，逐记录与单个记录文件仍保留 4 MiB 上限；超过读取上限时保留原文件、拒绝接管，并报告实际大小、上限与可操作建议。修复 #1055；旧数据只读、不迁移、不继承旧授权，未知/损坏/链接/不完整/混合旧数据继续 fail-closed。

**无界面 profile 的 Team 组合（2026-12-26）。** Team 在 `dsh --profile headless` 中只由自己的 bundle patch 补充该组合缺少的工作区服务和必要隔离，不增加 HTTP 服务、远端通道、Web 客户端或管理入口；Web、SDK 等已有工作区服务的组合不重复挂载。宿主已有的全局 `skill` 工具保留给普通会话，Team 成员仍只解析其预设作用域内的技能工具；预设无法遮蔽全局定义时继续按 `SKILL_HOST_UNSUPPORTED` 拒绝。无 Web 的 Team 启动不依赖 HTTP 就绪；一次性 `dsh headless` 运行器不能接管已记录团队预设的会话，此宿主限制不因本配置改变。本条收窄 R7.8 的宿主技能边界：不再仅因宿主存在全局 `tool-skill`/`skill-filesystem` 就一律拒绝；仍须证明 Team 预设作用域拥有自己的 `skill` 定义、实际遮蔽全局定义且不向成员泄漏全局技能条目，否则继续按 `SKILL_HOST_UNSUPPORTED` 拒绝。

**外部插件工具登记（v9，2026-12-26）。** 蓝图 v9 新增顶层 `externalTools`。每项只登记 `name`、`source`、`effect`（`read`/`write`/`network`/`no-persistent-effect`）、`constraintMethod`（`fs`/`subprocess`/`pty`/`none`）、`authorization` 与受管所需的 `io`。`effect` 与 `constraintMethod` 是独立轴：前者描述工具有哪些效果，后者决定是否按原生工具同构链做细粒度管控；`none` 表示明确不细粒度管控，不表示没有 I/O 效果，且不得声明 `io`。团队可用工具是蓝图登记与实际可用工具的交集；创建后安装的新工具不自动暴露，登记工具的定义指纹随团队保存，定义变化须升级蓝图并启动新团队，卸载提供插件后团队继续运行但工具不再暴露。受控的 `fs` 工具由成员作用域中的 Team 文件/Web 服务执行，`source` 指向已安装插件模块且只暴露蓝图登记的工具名；`none` 工具按宿主原路径执行。产品不校验工具实现，也不保证声明链之外的额外效果。调用许可（`deny`/`ask`/`allow`）与 I/O/Web 范围独立计算；当前外部工具只提供 `allow`/`deny`，无审批消费者时 `ask` 在核对期拒绝。当前版本的受管外部工具支持 `fs`（文件与 Web 服务）；`subprocess`/`pty` 保留词汇但以类型化拒绝提示，待其原生同构面接入后再开放。

**alpha.12 缺陷修复边界（2026-12-29）。** 本修补轮只修复已实现行为的缺陷，不扩大 Team 的产品承诺：Team 不挂载或改写宿主的 compaction 与模型容量；成员会话遇到 provider 的上下文超限错误时，只把可观察错误结算为失败并留下带成员实例的 Leader 通知（无已分派工作的自主成员同样通知），不自动压缩、不自动换人，继续工作仍由 Leader 归档旧成员并新建替代成员；被归档成员不占 officer 席位。团队消息记录在写入前只压缩已结算历史，排队/已领取消息与事件表不压缩；领取回执保留，回执中的消息引用只保留仍被引用的记录，已空回执保留 fence 高水位；无可压缩余量时以明确的上限错误拒绝写入且不改数据。受管成员写入只在已授权写根内创建缺失父目录；Team MCP 挂载只登记蓝图声明且宿主可用的服务器；成员激活前补齐已授权写根，因缺写根导致的激活失败不再遗留 CREATED 成员，其它激活失败仍可能保留 CREATED 记录但错误带底层原因；技能内容错误必须指出库、条目与原因。受管写入与会话激活的修复同时进入会话守卫包内同一实现，本轮同轮重建并交付 `packages/session-guard/dist/`；两包版本仍为 alpha.12，不发布新标签。

维护线 §3.2 的 19 项仍按原状态记录。重构线中第 9 项信封和错误码定名、第 13 项 MCP 默认时限、第 15 项工具字节上限保留 OPEN，沿用已有协议和可探测的宿主限制，不在此次规划中发明新表、默认值或数值承诺。触及更改时先登记裁决。附录 G.1、G.6、G.7 继续适用，其余四项由上表逐条处理。

## 3. 争点分级：已结案 7 条 + 待 owner 裁决 19 条

本节把「争点」按**能不能用现行规则定下来**分级，而不是把凡是没人拍板的都记成 OPEN。2026-12-09 之前的一轮调查把三类东西混在一起：真正需要 owner 取舍的产品语义、按 `AGENTS.md` §文档权威序 就能判定的**载体误归或读错日期**、以及本来就属执行层的实现选择。混记的后果是 OPEN 通胀——读者看到「待裁决」就以为产品还没定，而其中一部分只是某份文档把出处记错了、或把带日期的历史存档当成了当期主张。

分级规则：① 现行规则能判（存在更晚的 dated 裁决、或题面本身不成立、或出处记错了载体、或把摘要当成了正文）⇒ 结案，写进 §3.1；② 属于「怎么实现 / 先做哪一件」⇒ 归 `docs/plans/active/` 的执行层，不进设计 OPEN；③ 只有「历史里没有裁决、且属产品语义取舍」⇒ 留在 §3.2 等 owner。

编号保留、不复用：表内编号出现空号即为已结案项（原 3、7、8、18、24、25、26），其结论在 §3.1。跨卷引用写「§3 第 N 项」时按原编号读，不因结案而改号。

### 3.1 已按历史裁决结案（原 OPEN 7 条）

| 原编号 | 主题 | 原争点 | 结案裁决 | 依据与日期 | 原先误判在哪 |
| --- | --- | --- | --- | --- | --- |
| 3 | T2 | `docs/blueprint-authoring.md:195` 仍写 `[3,4]`，与运行时 `[3,4,5]` 不一致 | 运行时承认集 = `[3,4,5]`。`docs/blueprint-authoring.md:193-200` 那段不是当期断言，而是**带日期的溯源块**（标题原文 “Provenance (doc-sync round 2, 2026-10-18, post-merge)”），记录的是 PR #324 `ee49c4c0` 合并当时的取值；重排版本表的是更晚的 R131（2026-12-03），它把「新文档写哪个版本、哪些仍可跑、哪些退役、能否版本共存」四问一次定完。 | `docs/BLUEPRINT-VERSIONS.md:3-11`（2026-12-03，owner R131）；`docs/design/21-blueprint-language.md:18-25`（三集合与代码位置）；`packages/domain/blueprint/src/schema.ts:95`（`SUPPORTED` 现值为 `[3,4,5]`） | 把一段**自带日期**的溯源记录当成了与当期并存的第二主张。两个日期一比就不成立：2026-10-18 早于 2026-12-03，晚者胜，且早者自己写明了它是「post-merge」的交付事实存档。 |
| 7 | T3 | Leader 对**成员目标**的扩张是否允许自审 | 允许，且这是既定设计：成员目标扩张的审批人 = Leader 自己（spec §9.2/§9.3），`reviewRouting` 可以把它路由给别的实例，发货蓝图没配 `reviewRouting`，因此实践路径就是自审。禁止自审的实体规则只管「批准自己的扩张」这一格——评审者 ≠ 受益人（`A1-3`），不构成对成员目标的普适禁令。 | `docs/plans/issue-fix/PERMISSION-GRANT-ENFORCEABILITY-PLAN.md:57`（2026-12-07，逐字写明「今天的行为是『允许，且这是唯一路径』」并指 spec §9.2/§9.3）；`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:780`（`A1-4` 两平面分工）、同卷 `A1-3`（评审者 ≠ 受益人） | 把「设计卷只画了链的形状、没单列这一格」读成「此格无裁决」。裁决在计划的 spec 引用里，只是没被抄进设计卷。 |
| 8 | T3 | 判词「两个平面永不合并」的权威出处，memo 全树无此句 | 出处 = `ADR-alpha4-hard-governance.md` 的 `A1-4`（具体操作审批平面 = 只收窄；耐久变更/扩张平面 = 无匹配规则即无扩张权），加 `docs/design/23-permission-layers.md` §9 与 `CANON.md` §7。memo 树里没有这句，所以**把这条判词记在 memo 名下就是载体误归**，改出处即可。 | `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:780`（2026-10-07）；`docs/design/23-permission-layers.md:338`（§9 标题）；`docs/design/CANON.md:84-88`；反证：`grep -rn "永不合并\|两个平面" docs/plans/memo/` 零命中（2026-12-09 复核） | 争点被写成「这句话有没有出处」。它有出处，只是原先记错了载体；这不是没人裁决，而是记录错了。 |
| 18 | T6 | `PR #730`（持久 PTY、`nativeBashPty: true`）与同日 `NO PERSISTENT SHELL`（默认 `false`）相反 | 当期产品行为 = 受治 Member 的 `bash` 是**持久受治理 PTY**：产品组合在 `packages/runtime/src/plugin/host.ts:2481` 传 `nativeBashPty: true`，realm 据此注册 `{ mode: "pty" }`（`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:486-494`）。`NO PERSISTENT SHELL`（同文件 `:52`）描述的是该模块**默认关闭**时的形态与 `confined-subprocess` 这个**边界类别名**，不是当期组合的行为；把它读成「每条命令一个全新子进程」已被判定为错误说法并改写。 | `docs/trial/TRIAL-REPORT.md:155`（2026-12-08，晚于两条 2026-11-11 的记载，逐字判该说法与 `.48` 真实执行路径相反）；代码位置同上 | 只在两条**同日**源之间打平就宣布判不了，漏了 2026-12-08 的第三条更晚记载。同日不可判定的前提是「没有更晚的记载」，这里有一条。 |
| 24 | T11 | 「四裁决词」表归属：三套词并存 | 三套词分属三个域、互不竞争，不存在「哪张表是真的」：「四裁决」= 审查裁决（通过 / 投机通过 / 补充内容 / 阻塞），归执行协议层；`APPROVE` / `REQUEST_CHANGES` / `BLOCK` 是任务状态机的**流转边名**；`PASS` / `FAIL` 是逐条判据的结果串；`PASS` / `FAIL` / `UNKNOWN` / `REFUSED` 是机器门禁判词。把「四裁决词」记到 20260829 任务分包名下才是错的——它属 `docs/ROUTER_RULES.md` §3.2。 | `docs/ROUTER_RULES.md:159-168`（四裁决定义）；`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:456-470`（`APPROVE`/`REQUEST_CHANGES`/`BLOCK` 作状态迁移标注）、`:597`（`criterion -> command/test/artifact -> PASS/FAIL`） | 把四个不同层级上的词汇当成同一张表的三个版本。它们回答四个不同问题：这次审查怎么判、任务往哪走、这条判据过没过、机器整体给什么判词。 |
| 25 | T12 | `docs/plans/paused/` 四份 alpha.1 文件是否已被 20260829 四份取代 | 题面不成立：`ADR-001` 的决策日是 2026-09-09，**晚于** 20260829 那四份，后者不可能取代它。四份 alpha.1 文件都没有任何显式取代语句，按「沉默不是废止」保持 `historical-evidence`，不整份标 superseded；正确做法是把它们各自的每条结论分别指向 `docs/design/` 里对应的当前裁决行。 | `docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:4`（`Decision date: 2026-09-09`）；`AGENTS.md` §文档权威序 判定细节 2（沉默不是废止，显式废止须写替代出处） | 把「内容被更晚设计覆盖」当成「文档被废止」。两者是两件事：前者要求逐主题登记取代，后者需要一句显式废止语句。题面还弄错了先后——20260829 早于 2026-09-09。 |
| 26 | T6 | `CORE_SEAM_BLOCKER` 字段清单：`ROUTER_RULES.md:206` 七项 vs 任务分包 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:493-504` 八项 | 字段表 = 任务分包 §26 的**八项**（`Observed` / `Expected public behavior` / `Minimal reproduction` / `Public APIs tested` / `Why private/source patch would be required` / `Affected tasks` / `Affected frozen invariant` / `Possible already-approved fallback`）。`ROUTER_RULES.md:206` 另给了七项（seam 名 / Host SHA / Required behavior / Observed public behavior / Minimal reproduction / Affected invariant / possible upstream generic seam proposal），那是开发计划 §32 的**另一张模板**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:3461-3469`），与八项只有四类重叠，**不是**它的摘要；两表都必填，八项负责「为什么这是 seam」，七项中的 seam 名 / Host SHA / possible proposal 是定位辅助。 | `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:493-504`（八项格式原文）；`docs/ROUTER_RULES.md:206`（同句的委派语句 + 括号内七个字段的枚举）；`docs/design/30-host-seams.md:311-348`（逐字段并排登记） | 把两份**并列的模板**读成「一份正文 + 一份摘要」。`ROUTER_RULES.md:206` 末句只声明委派（「按开发计划 §32 / 任务分包 §26 处理」），没说七项是摘要；四类重叠也不足以支撑派生关系。 |

### 3.2 维护线待 owner 裁决（19 条，重构线处置见 §2 T15）

这一节的每一条都满足一个条件：**历史里没有裁决，且它是产品语义取舍**。判不了的原因只剩两类——**无裁决存在**（设计集缺席，而缺席不等于允许）、**同日或日期不可判定且无更晚记载**。每行给一句可以照抄回答的话，owner 回一句即可结案。

| # | 主题 | 争点 | 两边出处 | 为什么判不了 | 建议 owner 回一句话 |
| --- | --- | --- | --- | --- | --- |
| 1 | T1 | 全新 home 首次 boot 自动铸出 `team-root` 团队：这是产品行为，还是应当被披露/惰性化的宿主副作用 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:37`、`docs/plans/issue-fix/ISSUE-835-PHANTOM-ANCHOR-TEAM.md:1-62`；设计侧只登记事实 `docs/design/30-host-seams.md:164` | 设计集有锚点事实（`bootPhase: "create-or-open"` + `rootSessionId: "team-root"`），没有「全新 home 该不该自带团队」的产品裁决；这是产品语义，不是缺陷归属 | 「走 B（只改文案披露）还是 D（把 `team-root` 变成显式概念）？」 |
| 2 | T1 | `team-root` 的产品语义 = 用户可见、可命名的系统团队，还是不可见的内部门（anchor） | `docs/plans/issue-fix/ISSUE-835-PHANTOM-ANCHOR-TEAM.md:62`（「owner must decide … semantic identity of `team-root`」）；`docs/design/30-host-seams.md:164` 只把它当 `rootSessionId` 值 | 设计卷从未定义该身份；语义未定则第 1 项的 B 与 A/D 无法选 | 「`team-root` 是系统团队还是 anchor？」 |
| 4 | T3 | #863 `run_sim` 实际能跑任意成员脚本：审批维度看命令形状，还是连脚本内容一起看 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:35`；设计侧 `docs/design/23-permission-layers.md` §12（`:466-472`）与 `27` 都不给裁决，只登记「审批维度只有命令形状」这一机制与它造成的不可区分后果 | 现有白名单按命令形状放行是**已实现事实**，把它收窄是产品语义裁决；设计集缺席不等于允许 | 「是否把脚本内容纳入审批维度（词表收窄）？」 |
| 5 | T3 | 越界 grant（提案时没被拦）应当：提案期拒绝 / 标 `enforceable: no / yes / unknown` / 自动收窄 | `docs/plans/issue-fix/PERMISSION-GRANT-ENFORCEABILITY-PLAN.md` §D1；`docs/design/27-execution-plane.md:179` 写「扩权需要绑定 Blueprint 的 `permissionMutationEnvelope` 载体覆盖，否则带类型拒绝且零写入」与「没有任何审批案能拓宽 ceiling」 | 设计与观察行为直接相反（观察链 = 提案 → Leader 自批 → 提交 → `LANE_DENY`）；这处差异已作为测量记进 `docs/design/41-audit-findings.md:419`、`:440`，但测量不是裁决 | 「D1-A（提案期就报错）还是 D1-B（标注是否可执行）？」 |
| 6 | T3 | 是否新增可选 `kernelCeiling` 运行期端口，让授权面能读到内核天花板从而在提案期对账 | `docs/plans/issue-fix/PERMISSION-GRANT-ENFORCEABILITY-PLAN.md` §D2 | 新增端口是 wire/port 面扩张，属「必须 owner 点头」的一类；设计集未提 | 「加不加这个端口？」 |
| 9 | T4 | 信封族定名与「五个错误码」表：`docs/` 顶层、`docs/contracts/`、`docs/migration/` 都找不到定名裁决 | 检索无命中（限定范围内的 `信封族`、`五个错误码`、`envelope family`）；`docs/contracts/freeze-confirmation.md` 只冻结「恰好 20 个错误码」这一数量 | 数量冻结不是名字裁决；从缺席处推断名字就是发明 | 「信封族与五个错误码的定名由哪份文档持有？」 |
| 10 | T5 | 蓝图没有 `(成员模板, 工具) → io` 载体：修法是 A（v4 `memberIoCeilings[]` 内加可选 `toolRestrictions[]`）还是 B（维持现状、把文档公式改成「Team 级限制」） | `dev/agent-workflow/SESSION_ROUTER_LOG.md:13782`、`:13783`、`:13784`；`docs/plans/issue-fix/PER-TOOL-IO-SCOPE-PLAN.md:1-336`；`docs/design/22-capabilities-and-tool-io.md:278` | 事实清楚（`toolBindings[]` 是 Team 级、被原样复制给每个成员 ⇒ 逐成员×逐工具控制不存在），但「要不要改语法」是 owner 的；该计划自设 P0 探测为 GO/NO-GO 门 | 「选 A 还是 B？」 |
| 11 | T5 | #855/#849 越界：在提案期就报错，还是提交成功后由内核静默 `LANE_DENY` | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:32`；`docs/design/27-execution-plane.md:179` | 设计与观察行为相反（同一处差异见第 5 项与 `docs/design/41-audit-findings.md:419`），测量在场而裁决缺席 | 「先修对账（D1），还是先做载体（D3）？」 |
| 12 | T5 | #864 成员 shell 读轴：只做文档披露 / 做 fs 面 / 给 fail-closed 开关 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:29` | 收窄读轴已被实测判死（`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:92`：三条只差读车道的 lane 经 `narrowSandboxPolicy` 产出逐字节相同的 `{mode:"workspace-write", workspaceRoot:"<member>"}`；可执行面见 `tests/world-factory/drivers/a5sf-live-member/run-boot.mjs:641-658`（`IO_READ_DENIED` + 零秘密字节）与 `:674-688`（allow/deny 两条 fact 均来自 `shellRead` lane）。更硬的一条在 `:94`：pinned 宿主 `SandboxPolicy` 只有 `{mode, workspaceRoot}`，bwrap/landlock/seccomp 三种后端在两种受限模式下都把读授权给 `/`），② 与 ④ 之间是成本取舍 | 「只做 ④ 披露，还是投 ② 做 fs 面？」 |
| 13 | T5 | #860 MCP 默认超时：保持 15 s 并写清怎么调，还是追平上游 60 s | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:36` | 「单服务器超时透传」已随 `.49` 发货（`6526d4e1f`），但默认值要不要抬高仍未被回答——落地不等于裁决 | 「15 s 默认保持不变？」 |
| 14 | T5 | 不变量 I6「新增字段只有两态：接受即生效，或类型化拒绝；禁止接受但忽略」是否升为通用不变量 | `docs/plans/issue-fix/PER-TOOL-IO-SCOPE-PLAN.md`（I6；该文件自述 PLAN ONLY / 未实现）；`docs/design/21-blueprint-language.md:28`（§1.2 的「拒绝而不是忽略」）与 `:263`（机制落地）有同向做法但未写成通用不变量 | 只是未实现草案自述的不变量；方向与设计一致，但「升为通用规则」需要 owner 点头 | 「I6 是否写进 `docs/design/21` 作为通用不变量？」 |
| 15 | T5 | 工具 I/O 字节上限：数值裁决在 memo 树里不存在，宿主侧真实上限 = `CORE_SEAM_BLOCKER` | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:494`、`docs/STATUS.md:31`；memo 侧只有 `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:51`（fail closed） | memo 只写「不可验证 → fail closed」，不写字节数；把 #869 的结论归到 memo 属载体误归 | 「字节上限的结论落到哪份载体？」 |
| 16 | T6 | #865 `workspace-changes` 把外部进程写的文件列成 Leader 改动：披露 + 换 cwd，还是要求上游补丁 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:31`；设计侧已登记为未裁决 `docs/design/26-lifecycle-and-control.md:488-490` | 收窄已判为 `CORE_SEAM_BLOCKER`（宿主每顶层 turn 对整树 `git add --all`），只剩「换 cwd 的披露」这一条不动宿主的路 | 「接受『披露而非修正』吗？」 |
| 17 | T6 | #857 rc.2 受治 boot 不支持：是否把 rc.5 写成唯一支持宿主并在 preflight 硬拦 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:34` | 支持面收窄是产品级取舍；连取证都未闭合（需 owner 亲自删 rc.2 的 symlink） | 「收窄到 rc.5 并 preflight 硬拦？」 |
| 19 | T7 | #862(A) 重启后 pending 问题卡丢失：是否重建问题卡 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:30` | 同族 #862(B)（成员徽标不再自称运行中）已修掉并发货，但 (B) 落地不等于 (A) 已裁决；重建还要宿主配合一半 | 「走选项 A 重建问题卡吗？」 |
| 20 | T7 | #850/#848 `wait_agent` 被 surface 抖动卸载：是否给它卸载豁免，headless 是否单独立项 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:33` | `26` §10.3（`docs/design/26-lifecycle-and-control.md:484-486`）已把该主题登记为「未裁决」、`30` 未登记，设计集给的是缺口本身而非解法 | 「D1 先止血（`wait_agent` 不随 surface 卸载）吗？」 |
| 21 | T9 | #859 团队建完空白根、无可见身份：选 A + C′ / C（自动注入首条工作）/ D（宿主 `selectView` seam） | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:28`；`docs/plans/issue-fix/ISSUE-859-BLANK-ROOT-REACHABILITY.md:1-93`；`docs/design/29-remote-and-ui.md:243-245` 只登记 `hintTeamTab` 与「服务级 `selectView` 不存在 = `CORE_SEAM_BLOCKER`」 | 选项 C 会消耗一次真实模型 turn，属产品取舍；设计集未收编 A/C′ 的选择 | 「选 A + C′ 吗？」 |
| 22 | T9 | #851 初始信封进气泡：只支持 rc.5+ 并如实披露（②③代价更大） | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:38`；落地动作 `542227e8b` 已随 `.49` 发货 | 落地动作已发货 ≠ 「支持面收窄到 rc.5+」已裁决；与第 17 项是同一个问题的两面 | 「与第 17 项一并裁决：支持面收窄到 rc.5+？」 |
| 23 | T9 | `openTeamTab` 是否「已记录的无操作」 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:53`（称无操作）；`docs/plans/issue-fix/ISSUE-859-BLANK-ROOT-REACHABILITY.md:33-34`（称非无条件 no-op：非当前会话时直接 native open，当前会话是该根时才只能 `hintTeamTab`）；`docs/design/29-remote-and-ui.md:243-245`（2026-12-08）只记 `hintTeamTab` | 同日、同主题、两份文件互斥；更晚的设计文档只记现役机制，没裁决该矛盾 | 「`openTeamTab` 当期语义是什么？」 |

## 4. 只在 PR / 日志里存在的裁决（未入库）

这些裁决有出处、也在生效，但**没有任何一份 `docs/design/` 正文承载它们**——读者只读设计集就会漏掉。每行给出「要补到哪一卷」的建议落点。

| # | 主题 | 裁决 | 当前唯一出处 | 建议落点 |
| --- | --- | --- | --- | --- |
| 1 | T12 | 权威序 = 最晚者胜、载体不设等级、沉默不是废止、同日四档兜底 | `AGENTS.md` §文档权威序；`docs/ROUTER_RULES.md` §文档权威序（判定细节 1–5）；`docs/design/00-authority-and-generations.md`；`docs/design/CANON.md` §4/§8；`README.md` 设计文档段。2026-12-09 由 PR #892 / `13d6d2bd1` 合并入库 | 已入库：本行不再是"待提交项"（合并前它只存在于未提交的工作树文件，`git grep 'last decision wins' HEAD` 曾为 0 命中） |
| 2 | T10 | 两轨申报 `verifiedFor: <candidate-id>@<40-hex>`：只允许与 `V@B=no` 同用，`V@B=yes` + `verifiedFor` 记名 RED；候选 PASS 永不得提升为「latest master PASS」 | `PR #611 body:5`、`body:10`、`body:12` | 新建 `docs/design/12-delivery-and-release.md`（见 §6） |
| 3 | T10 | 开发期真实 Host 启动改为 `DEV-LIVE` 自授权（持面级 `scope` 即可），不再需要固定累计预算与 Integration Owner 逐次授权；`:3080`、真实外部系统、共享 Authority 指针明确排除 | `PR #631 body:5-7`、`body:9-15`；`docs/ROUTER_RULES.md:82`、`:86`（执行协议层有，设计层无） | `docs/design/11-gate-and-verdict-law.md` 的证据授权段 |
| 4 | T11 | 12 腿合并门全部 host-free、`verify-zero-core` 扫描器不在门内（靠 `scripts/devex.mjs run security` 强制） | `dev/agent-workflow/SESSION_ROUTER_LOG.md:14170`；`docs/design/10-constraints.md` §2.7 与 §6 第 12 项（2026-12-09 同轮写入，属最新但只在索引层） | 2026-12-10 已落 `docs/design/11-gate-and-verdict-law.md` 的附录三（在判据卷内可见），此前只在 `10` 的索引层 |

2026-12-09 复核（同一日、同一卷）：本节已不是「四行全未入库」。第 1 项随 PR #892 入库；第 2 项已落 `docs/design/12-delivery-and-release.md:107-114`（§2.4 候选轨与两轨申报，`:107` 给出 `verifiedFor` 的合法组合与两条负控）；第 3 项已落同卷 `:145-152`（§3.1「开发启动：`DEV-LIVE` 自授权」）。**第 4 项已于 2026-12-10 闭合**：`verify-zero-core` 不再在 `docs/design/11-gate-and-verdict-law.md` 里零命中——该卷附录三写入「十二腿全部 host-free、扫描器不在合并门内」的裁决（索引层出处仍是 `10-constraints.md:502`）。至此本节四项全部入库。

后续核查提示：`docs/design/40-implementation-status.md` 与 `41-audit-findings.md` 是「设计陈述 vs 现状」的对照卷，不是裁决卷——把上表任一条写进去时，要写成裁决句（陈述句 + 出处 + 被取代历史），不要写成「现状说明」。


## 5. 合并时发现的互相否证（同一主题两份 CURRENT 打架）

收进来的 236 条当前裁决里，有 6 处是**两份都还标着有效**的文本给出相反结论。按 BRIEF 硬约束 2 的处理：能判「谁更晚」的，在这里给出本表的裁决并说明依据；判不了的，转 §3 并列编号，不在这里选边。

| # | 主题 | 冲突双方（出处@日期） | 为什么算「互相否证」而不是不同层次 | 本表裁决 |
| --- | --- | --- | --- | --- |
| 1 | T12 | 已提交的 `AGENTS.md:47`（HEAD 版本）：「`docs/design/` … 它**不是新的权威层**——与冻结文档冲突时按上面的文档权威序裁决」 ↔ 工作树 `AGENTS.md:19`：「**唯一权威设计集** … 与任何 `docs/plans/**` 冲突时以它为准」 | 两句回答的是同一个问题（`docs/design/` 与 `docs/plans/finished/` 谁在上），结论相反，不是「一层管行为、一层管执行」的分工 | **以工作树版本为准**：2026-12-09 owner 裁决把 `docs/design/` 定为唯一权威设计集（`AGENTS.md` §权威落点、`docs/design/00-authority-and-generations.md:10`）。依据 = 同日不可辨 → 载体兜底 (a) owner 当轮直接裁决。左侧「HEAD 版本」那行已于 2026-12-09 随 PR #892（`13d6d2bd1`）改写、PR #893（`366edd198`）收尾，`git grep -c '不是新的权威层' AGENTS.md` 现为 0——**本冲突已闭合**，上表记的是改写前的两侧形态 |
| 2 | T12 | 同一份 `docs/ROUTER_RULES.md` 内：§权威序（2026-12-09 改写，`:12-13`）↔ §3 仍留旧序 6 处（`:149`、`:151`、`:161`、`:175`、`:197`、`:199`，2026-08-29 原文） | 一个文件里同时存在「最晚者胜」和「以冻结文档为准」两套判据，读者按哪条都能自洽 | **以 §权威序为准**：同文件内更晚的裁决胜（`:12-13` 晚于旧序六处）。这 6 处是排版残留，不是第二套规则；**2026-12-09 已按此判据落地（PR #895）**：§3 顶部加 dated 读法框（原文不改写）、§5 两条各加同源注记，六处现落 `:154`/`:157`/`:167`/`:181`/`:202`/`:204`；同族残留（`docs/CONVENTIONS.md:50`、`docs/STATUS.md:830`、`docs/contracts/freeze-confirmation.md:17-19`、`docs/glossary.md:22`、`docs/contracts/engineering-baseline/plan-citation-interface.md:5-6`、`.agents/notes/README.md:9`）同批改正，生成物 `INDEX.md` / `current-state.json` 由生成器重算 |
| 3 | T5 | `docs/design/27-execution-plane.md:179`（越界 = 类型化拒绝、零写入、任何批准都不能放宽天花板）↔ 已观察行为（提案 → Leader 自批 → 提交 → 内核 `LANE_DENY` 静默挡下；`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:32`） | 设计陈述与运行事实相反，且设计卷从未登记这条冲突；不是「设计远期、代码滞后」——它讲的是已经发生的同一条链路 | **判不了 → §3 第 5、11 项 OPEN**。设计陈述是 2026-12-08 落库的当前态，观察行为出自 2026-12-07 的实测，同日级不可辨；修复方向（提案期拒绝 vs 标注可执行性）是 owner 的 |
| 4 | T6 | `PR #730 body:3`、`body:5`、`body:9-13`（原生 bash 保留、持久 PTY、`nativeBashPty: true`）↔ `packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:52`、`:214`（`NO PERSISTENT SHELL`、默认 `nativeBashPty = false`），`docs/design/27-execution-plane.md:156` 两段并列记录 | 同一天两条记载对「bash 是不是持久 PTY」给出相反答案；设计文档自己写「本文只记录，不裁定哪一段是当期真相」 | **已裁定：产品组合是持久受治理 PTY**。2026-12-08 的 `docs/trial/TRIAL-REPORT.md:155` 逐字判定 `NO PERSISTENT SHELL` 的读法与 `.48` 真实执行路径相反，晚于两条 2026-11-11 同日记载（本条原先记「同日不可辨」，是漏了第三条更晚记载）。机器面：`packages/runtime/src/plugin/host.ts:2481` 传 `nativeBashPty: true`，`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:486-494` 据此注册 PTY；`:52` 的 `NO PERSISTENT SHELL` 是该模块**默认关闭**时的形态，不是当期组合。结论见 §3.1 第 18 项 |
| 5 | T9 | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:53`（`openTeamTab` 是「已记录的无操作」）↔ `docs/plans/issue-fix/ISSUE-859-BLANK-ROOT-REACHABILITY.md:33-34`（它不是无条件 no-op） | 两份文件同一天、对同一个函数的行为给出相反描述；更晚的 `docs/design/29-remote-and-ui.md:243-245`（2026-12-08）只记 `hintTeamTab`，没裁决矛盾 | **判不了 → §3 第 23 项 OPEN** |
| 6 | T2 | `docs/blueprint-authoring.md:195`（`SUPPORTED = [3,4]`）↔ `docs/design/21-blueprint-language.md:20`（`[3,4,5]`）与运行时实际接受 `[3,4,5]` | 同一个版本常量在同一仓库里有两个值；作者文档没标 superseded，设计文档也没写「本行已改」 | **已裁定：运行时承认集 = `[3,4,5]`**。`docs/blueprint-authoring.md:193-200` 是自带日期的溯源块（“Provenance (doc-sync round 2, 2026-10-18, post-merge)”，记 PR #324 合并当时的取值），不是与当期并存的第二主张；晚于它的是 R131（2026-12-03，`docs/BLUEPRINT-VERSIONS.md:3-11`），新文档写 `5`、`3`/`4` 为 accepted legacy。原先判「无日期可比较」是因为没读那段自己的 dated 标题。结论见 §3.1 第 3 项 |

一条元结论：上面 6 处里第 1、2 项是「标记未同步」而非真冲突——第 1 项已随 PR #892 / #893 闭合（HEAD 残留消失，见该行裁决列），第 2 项以 `ROUTER_RULES` §权威序为准、6 处排版残留已由 PR #895 逐处只追加标注（§3 读法框 + §5 两条注记，原文未改写，清单见该行）；第 4、6 项在 2026-12-09 复核中按同一套 §0.2 规则结案——两处都不是「设计集缺席」，而是**更晚的 dated 记载没被读进去**（`TRIAL-REPORT.md:155`；`BLUEPRINT-VERSIONS.md:3-11` + 那段自带的 2026-10-18 标题）。余下第 3、5 项仍落 §3（第 5/11 项与第 23 项）：这两处才是真正的「设计陈述与运行事实相反，且设计卷未登记这条冲突」——病根与 §6 的覆盖缺口同源：**`docs/design/` 尚缺错误码卷与若干产品语义条目**（交付卷已由 `12-delivery-and-release.md` 补齐），所以冲突无处安放。


## 6. 覆盖缺口

这是本表对 `docs/design/` 的诊断：缺口不是「写得不够细」，而是**某些主题整卷没有**——于是相关裁决只能躺在 PR、日志、计划里（§4），冲突只能回落到 §3。判定标准 = 该主题是否存在一条「当前裁决 + 出处 + 被取代历史」三件套齐全的陈述句。前 6 项是主题级诊断；第 7 项是同一诊断的行级版本——主题有卷，但个别裁决行没有落到任何一篇里。

| # | 主题 | 缺口等级 | 现状证据 | 建议补齐方式 |
| --- | --- | --- | --- | --- |
| 1 | T10 交付与发布 | **整卷缺 → 已补** | 成文时点的 19 篇正文里没有交付卷；唯一相关内容是 `docs/design/10-constraints.md:262` 的 B-03 一行（「`master` = alpha 线；`stable` = 已裁决 RC」，且标注「无自动判定」）。而 T10 现有 22 条当前裁决（分支策略、release candidate 元组、两轨申报、trial ≠ release、支持宿主声明面、提升环）没有一条在 `docs/design/` 里有三件套 | **已补**：`docs/design/12-delivery-and-release.md`（2026-12-09 新建），覆盖分支策略与 tag 纪律、release candidate 定义与保护、`release BLOCKED` 的含义、trial 线与 release 线的边界、支持宿主声明面、`verifiedFor` 两轨申报、提升环（fast-forward 优先、禁 squash/rebase） |
| 2 | T4 信封族与错误码 | **半缺** | 信封的**结构**有（`docs/design/22`、`24`、`25`），但「单点准入 = 只经一个入口」的判据从未写成裁决句；「五个错误码」从未成表；错误码 ↔ 信封族的映射缺失。检索 `信封族`、`五个错误码` 在 `docs/` 顶层与 contracts/migration 范围内无命中（§3 第 9 项） | 在 `docs/design/22-capabilities-and-tool-io.md` 增一节：信封族定名 + 单点准入判据 + 错误码表（每码给触发条件与所属信封），并把 §3 第 9 项的答案写进去 |
| 3 | T7 生命周期与控制面 | **半缺 → 判决词已结案，两条未裁决已登记** | 四个判决词「通过 / 投机通过 / 补充内容 / 阻塞」归执行协议层（`docs/ROUTER_RULES.md:159-168`），与任务状态机的 `APPROVE` / `REQUEST_CHANGES` / `BLOCK`、逐条判据的 `PASS` / `FAIL`、机器门禁的 `PASS` / `FAIL` / `UNKNOWN` / `REFUSED` 是四个域的四套词，不是同一张表的三个版本（原记 §3 第 24 项，2026-12-09 已结案，见 §3.1）；`wait_agent` 的卸载豁免、重启后 pending 卡重建都无条目（§3 第 19、20 项） | `docs/design/26-lifecycle-and-control.md` 增「判决词」一节 + 「工具在 surface 变化下的挂载语义」一节；判决词与 `11-gate-and-verdict-law.md` 的词表要互链。**已办**：四面判决词按 §3.1 第 24 项结案、正本留在执行协议层 `docs/ROUTER_RULES.md:159-168`，`26` 不另设「判决词」节（避免把执行层词汇抄进设计层）；`wait_agent` 卸载与重启后 pending 卡重建已在 `docs/design/26-lifecycle-and-control.md:474-480`（§10.2、§10.3）登记为缺口本身，裁决仍等 owner（§3 第 19、20 项）|
| 4 | T12 文档与权威治理 | **已修（残留清完，篇首清单落地）** | 六份权威文档（`AGENTS.md` / `docs/ROUTER_RULES.md` / `docs/TEST_METHODS.md` / `docs/STATUS.md` / `README.md` / `docs/design/CANON.md`）都写于「四份冻结文档 = 语义唯一权威」的旧前提下；2026-12-09 的改写先只覆盖了部分段落，残留 12 处（6 + 6）：`docs/ROUTER_RULES.md` §3 六处（`:154`/`:157`/`:167`/`:181`/`:202`/`:204`）+ `CONVENTIONS:50`、`STATUS:881`（现行表述已改正，旧前提已清）、`freeze-confirmation:17-19`、`glossary:22`、`plan-citation-interface:5-6`、`.agents/notes/README.md:9`；**这 12 处已由 PR #895 清完**（前一轮清单里的 `STATUS:585` 无残留，是把它记成了隔壁的 `docs/STATUS.md:881`，该行现为改正后的表述）。且全仓没有「主题裁决登记表」这一载体——本表就是第一份 | ① 提交 §4 第 1 项的 5 个未提交文件——**已随 PR #892 / #893 落地**（`13d6d2bd1`、`366edd198`）；② 按 §5 第 2 项清单逐处只追加 superseded 标注（不改历史正文）——**已随 PR #895 落地**（`ROUTER_RULES` §3 六处加 dated 读法框与 §5 同源注记，原文未改写；其余六处改正出处）；`docs/design/` 16 卷篇首「承载的登记行」——**已随 PR #896 落地**（每篇 1 行 banner；合计 146 格 = 144 条不同 id + 2 条双承载，`D-01` 的「八级权威序」同时按 §7 规则 2 在原地标为已废止）；第 229 轮把 21 篇的篇首句式统一为两种（`> 本篇承载 …` / `> 本篇不承载 …（原因）`，`04` 自述为登记行本体）：**16 篇列 id 合计 168 格**（146 格 + `12` 的 T10 全 22 条），`01`/`02`/`03`/`41` 四篇写显式否定式；第 230 轮把 50 条路由行写进 14 篇正文后，篇首清单同步为 **18 篇列 id 合计 218 格**（`01` 由否定式转为承载 1 条 T7 #13，`02` 承载 13 条），只剩 `03`/`41` 两篇是否定式；仍未覆盖的是 16 条判为**不属设计集**的裁决行，逐行正主见本表第 7 项后的段落与 `dev/engineering/register-coverage-routing.md`；③ 把本表收进 `docs/design/` 作为 `02-design-inventory.md` 的姊妹卷——**已随 PR #893 落地** |
| 5 | T8 持久化与权威 | **局部空 → 已补** | `dev/engineering/registry.yaml` 与 `current-state.json` 的 relay / 派生视图关系在设计集里没有条目：谁能写、谁只读、派生视图能否反推权威——只在 `dev/engineering/README.md` 有说明 | `docs/design/28-persistence-and-authority.md` 增「机器权威指针与派生视图」一节。**已补**：`docs/design/28-persistence-and-authority.md:419-477`（§6「权威文件的存储机制」）已给出指针两键、快照不可变、publisher/switch/loader 三者的唯一职责、派生视图与 `graph.yaml` 不得反推或回退权威、失败关闭与 `TWO_CURRENT_AUTHORITY` 的裁决句与代码锚点 |
| 6 | T5 工具 IO 治理 | **已修（三件里两件成卷，一件仍属 owner）** | 成文时点的三个缺口：`spill` 无治理规则、字节上限只在 memo 之外有结论（§3 第 15 项）、逐成员×逐工具 I/O 控制被证实不存在而设计仍以 `ToolRestriction(member,tool)` 表述 | **已补**：`docs/design/22-capabilities-and-tool-io.md` §8 给出 spill 的越界去处与读回；§7.1 与 T5 #19 把右乘数改述为 Team 级、逐成员复制，公式保留但不再暗示存在逐成员×逐工具作者格。**仍缺**：字节上限的具体数值属 owner 裁决（`04` §3 第 15 项），不因本项关闭而消失 |
| 7 | T1–T13 全主题 | **已修（第 230 轮 50 条搬入正文；剩 16 条不属设计集）** | T1–T12 的 236 条当前裁决逐条对照 21 篇正文（T13 的 12 条由 `05-product-definition.md` 承载，不在此次逐条对照范围内）（篇首职责段 + 全部标题 + 承载段定点读），有 **66 条**在任何一篇里都找不到对应的裁决陈述句（占 28%）：T1 8、T2 6、T3 3、T4 2、T5 5、T6 5、T7 2、T9 4、T11 17、T12 14（T8、T10 为 0）。判据是「裁决句不存在」，不是「关键词零命中」——反例：`read_image`、`web_fetch`、`CORE_SEAM_BLOCKER`、`TeamOperationCoordinator` 在 21/22/26/27/30 有词无句 | 逐行分诊，不以「加一句 banner」冒充已承载：能归到既有篇的按机制段落补写（例：T5 #9/#10 的工具交付态归 22/27，T2 的版本治理归已 bannered 的 02）；属执行纪律而非设计裁决的（T11 的测试落点 / pin / 端口、T12 的仓库文档所有权）在篇首注明「不属设计集，正本是 `docs/TEST_METHODS.md` / `AGENTS.md`」；两条都做不到的进 §3 |

**优先级建议**：先补第 1 项（交付卷）与第 4 项（权威治理残留）——前者是 22 条现行裁决无处可挂，后者会让下一个人读到两套互相否证的权威序；第 2、3 项可以和 §3 的 owner 裁决一起做（答案先定、再落卷）；第 5、6 项不阻塞任何人；第 7 项不能靠「再补一卷」关闭，它要逐行分诊 66 条的归属（属设计集 / 属执行纪律 / 进 §3）。

第 7 项的逐行分诊已完成（2026-12-09，第 229 轮）：66 条里 **48 条**落到既有篇的具体小节、**2 条**要求新增小节（`00` §5.6 contracts v1 冻结与 v2 变更程序、`28` §5.6 进程内缓存与 cold-safe 重建）、**16 条**判为不属设计集（测试协议、生成器仪式、VCS 跟踪、状态快照一类，逐条给了正主与越界后果）；48 条里有 1 条当时只解决了「写在哪」（`T6 #3` 的字段面，落 `30` §4.2），要写什么仍无裁决，故另登记 §3 第 26 项——**该项已结案**：举证字段表 = 冻结任务分包 §26 的八项，`ROUTER_RULES.md:206` 的七项是开发计划 §32 的**另一张并列模板**（不是摘要：两表并列都必填，只照七项提交即缺八项中的四项），逐字段并排见 `docs/design/30-host-seams.md:311-348`，被取代的读法有两个——「七项是八项的摘要、照摘要漏项不算缺」与「两份清单并存 / 不裁」（裁决与依据见 §3.1 第 26 项，`04` §1 第 194 行同步）。第 230 轮把这 50 条按路由表逐条写进正文（14 篇、+207 行、新建 2 个小节），篇首 `> 本篇承载 …` 清单同步扩到 218 格，所以本项现在的缺口只剩那 16 条不属设计集的行——它们不是「待补」，是判过之后不进设计集，正本分别是 `docs/TEST_METHODS.md`、`AGENTS.md`、`docs/STATUS.md` 与执行日志。路由表不放在本卷：它是施工图不是裁决，且在 `dev/engineering/register-coverage-routing.md`（与 §2 冲突时以 §2 为准）。

**一条反向提醒**：`docs/design/00` 记的 2026-12-09 裁决里包含「停止为未完成项新增治理机制」。补卷不等于补治理机制——上表每一卷都是把**已存在的裁决**收编成三件套，不是新造流程；不要以「再写一份元规范」的方式关闭这些缺口。



## 7. 维护规则（谁能改、怎么改）

本卷是**只追加结论、原地改写行**的表，不是自由编辑的散文。四条硬规则：

1. **新增一条裁决**：在该主题表尾追加一行，填齐六列（`#` / 当前裁决 / 出处 / 决策日期 / 决策者 / 被取代的历史版本）。日期必须能从出处读出（文档 dated banner、合并 commit 日期、执行日志条目标题）；读不出就写「undated」并说明为什么，不要猜。
2. **推翻一条既有裁决**：**不新增行、不删行**，在原来的行上原地改写「当前裁决」与「出处 / 日期 / 决策者」，把旧结论 + 它的出处 + 它的日期移入最后一列。这样 id 稳定、历史不丢。
3. **判不了就进 §3，不许自己选边**：两份载体各有说法、按 §0.2 判不出更晚者时，登记成 §3 的一行并升级 owner。§3 的行被 owner 回答后，结论按规则 1 或 2 落到 §2，并从 §3 删除（在 §3 表尾留一行指向已落地的 id，不静默消失）。
4. **本卷与各篇的分工**：各篇正文按机制解释，本卷按主题裁决。新增或改写裁决时同步做两件事——在本卷落行；在受影响篇目的篇首「承载的登记行」清单里加/改 id。**只有本卷的表格是账本**，各篇正文里的任何结论性句子都必须能回指到某一行 id。

**不许做的事**：把"已发货 / 已合并"当裁决（它是状态）；凭"目录级别高"选一份（载体不设等级）；因为某篇文档自称冻结就让它优先（自称不构成例外）；把两条互相矛盾的结论并列保留、等读者自己挑（要么按日期判出更晚者，要么进 §3）。

## 证据边界

- 本卷每一行的出处都写成 `path:line` 或轮次 / PR 编号；行号取自合并时点的仓库状态，漂移以当前文件为准。逐行自证由 §0.4 的合并口径与各主题表尾的计数给出；本卷不含"读起来像证据"的转述。
- 本卷不评估实现完成度（那是 `40-implementation-status.md` 与 `41-audit-findings.md` 的职责），也不复述各篇的机制解释（那是 10–30 的职责）。
- §3 的待办清单现在是 **19 条**（§3.2）；原 26 条中的 7 条已于 2026-12-09 按 §0.2 结案并把结论留在 §3.1（编号 3、7、8、18、24、25、26 不复用）。§6 的缺口是 backlog，不是免责声明。
- 2026-12-09（第 228 轮）给 16 篇补篇首 banner 时每篇顶部新增 1–2 行，指向这些篇的 `path:line` 已按各篇位移量逐处重算（本卷 44 处、`CANON.md` 2 处、`12` 1 处、`25` 10 处、`26` 12 处、`41` 128 处），重算只改行号、不改所指引的原文；篇内新增行后必须重跑同一变换。2026-12-09（第 230 轮）把 50 条路由行写进 14 篇正文（+207 行）后按同一变换再重算一次：`41` 146 处、本卷 23 处、`26` 7 处、`25` 3 处（`12` 与 `CANON.md` 的引用落在插入点之前，未变），逐处用「旧行文本 == 新行文本」自证后才落笔；`dev/engineering/register-coverage-routing.md` 的 48 行落点引用同轮一起重算。`dev/agent-workflow/evidence/**` 里的同类引用是只追加记录，按当时树读，不回填。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。 G.1、G.6、G.7 已有结论，重构线沿用。G.2–G.5 的重构线裁决见 T15。

### G.1 生产人类主体归一为 human-user，不存在 Human Admin 解析者
生产环境没有 Human Admin 解析者：既有受信人类/操作员访问一律归一为 `human-user`，任何 Remote 载荷字段都不得铸造 `human-admin`；判据 = 非测试路径无法产出 `human-admin`。
边界：`human-admin` 仍留在权威梯级枚举里，表示「需要 Human Admin 才能批」的那一档，其不可用时的处置是终止该案并给 typed `authority-unavailable` 与 `InterventionItem`，不是降级为低权威批准；未来认证若要注入受信 Admin，只能经专用的服务器 principal 上下文 seam，不得在 Remote 面新增第二个创建点。反例：以请求体自报角色、principal 或 authority 得到的 `human-admin` 一律不构成身份。

出处：docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:145-157、docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:422-431

被取代：无

覆盖：2#43

### G.2 授权路径遇非 ASCII 空白的处置仍未裁
授权路径匹配在遇到首尾非 ASCII 空白时是归一还是拒绝，历史里没有裁决，按 OPEN 处理：未裁前两侧都不得落地，也不得把任一侧读成设计口径。
争点两侧：一侧主张归一（非 ASCII 空白与 ASCII 空白同样 trim，故 `deny exact:"secrets.env "` 与 `deny exact:"secrets.env"` 是同一条规则）；另一侧主张「改变非 ASCII 空白即拒」，把隐形字符变成显式报错，代价是拒掉少量既有蓝图。两侧的取舍分属安全面与兼容面，都是产品语义，不能用「谁更安全」的直觉替代裁决；owner 回一句即可结案：「非 ASCII 空白是拒，还是只 trim ASCII 空白？」

出处：docs/plans/memo/post-alpha4-debt-register.md:69、docs/plans/memo/post-alpha4-debt-register.md:486

被取代：无

覆盖：141#110

### G.3 Team Tab 折叠的默认形态仍未裁
Team Tab 一次人工裁决要翻页约半分钟的成因已定位，但默认折叠到哪一层没有裁决，按 OPEN 处理：未裁前不得把「默认折叠 raw payload」当成已定产品行为。
争点两侧：一侧默认把 raw payload 折叠成一行摘要（实例 label + 动作 + 时间），完整 JSON 进只读详情面板；另一侧默认折叠整组（按成员或时间分组后整组收起）。两侧都保留「待裁决项置顶且不折叠」这一条，差别只在默认折叠对象；owner 回一句即可结案：「默认折叠 raw payload，还是默认折叠整组？」

出处：docs/plans/memo/post-alpha4-debt-register.md:232-241、docs/plans/memo/post-alpha4-debt-register.md:493

被取代：无

覆盖：141#110

### G.4 控制请求的终结语义整体未裁
控制请求的终结语义没有裁决，按 OPEN 处理：谁有权终结（裁决者 / 超时 / 请求方撤回）、终止事件形态、重启后唤醒集合如何重建、以及清除能否删除记录，四问都属产品语义。
判据：未裁前不得把「裁决即清除」或「超时即终结」任一侧写成产品行为；派生的可用性缺陷（同一请求被反复唤醒、待办被消息噪音淹没）不因本行 OPEN 而消失，也不得据此自行选边。owner 回一句即可结案：「超时与请求方撤回有没有权终结一条控制请求？」

出处：docs/plans/memo/post-alpha4-debt-register.md:202-230、docs/plans/memo/post-alpha4-debt-register.md:492

被取代：无

覆盖：141#110

### G.5 allow/ask/deny 点名的工具是否计入 authority owner 仍未裁
在 allow/ask/deny 车道里点名的工具是否计入 authority owner 没有裁决，按 OPEN 处理；硬判据 = 未裁前不得把「规则点名」当作归属类别。
边界：覆盖门按未受管工具清单判定，车道内容不参与该判定，因此在车道里点名一个未受管工具不能使它过门；若采纳「计入 owner」，必须同批把执法面扩到这些工具并扩可治理工具词汇表，否则只是把治理幻觉制度化。债务表把「不重裁」记为协调者倾向，倾向不是裁决。

出处：docs/plans/memo/post-alpha4-debt-register.md:25-40、docs/plans/memo/post-alpha4-debt-register.md:490

被取代：无

覆盖：141#9

### G.6 写不以读授权为前提
对已存在文件的写不要求先前的读：`read` 先于 `write` 只是测试顺序（读轴是更便宜的封闭性证明点，读也为测试自身的断言建立存在与内容），不是宿主不变量；发货组合下写是无条件原子写，模型可以覆盖它从未读过的文件。
判据：观测守卫关闭时，写一个未读过的已存在文件必须成功；守卫开启时该写才以「文件未被观测到」拒绝，观测版本已变时以版本过期拒绝。边界：读写相互独立、双向都不自动赠送——写不因读授权而成立，读也不因写授权而赠送；本行不把「读写互相蕴含」合法化。

出处：docs/plans/memo/ute-p0-20261121/05-IMPLEMENTATION-PLAN.md:3-6、docs/plans/memo/ute-p0-20261121/05-IMPLEMENTATION-PLAN.md:101-136、docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:35-36

被取代：「宿主强制写前先读，因此 B 阶段必须先 `read` 再 `write`」（dev/agent-workflow/SESSION_ROUTER_LOG.md:9741-9747）→ 被同轮 owner 批准的计划撤回：该计划自述更早草稿的这条说法「was wrong」，发货组合里观测策略行默认关闭，保留「read 先走」只因测试序更省、且读能建立断言前提。

覆盖：207#1

### G.7 兼容性探测的权威是宿主补齐的环境事实
建团前兼容性探测的权威是宿主补齐的环境事实（host-completed environment），不是客户端拼装的部分世界：客户端事实只对 persona 有权威，能力域事实（tool / skill / mcp / modelRoute / teamStructure）只由宿主权威事实提供。
判据：探测判词与建团后的准入闸必须读到同一份世界，同一蓝图在两处得到不同判词即违规；required 判为不满足的后果仍是结构性 FATAL，不得降级为 WARNING 或「仍然继续」。边界：wire 形状不变——`environmentFacts` 字段仍存在、不新增字段，但语义变了（对 caller facts 的纯评估 → 与宿主权威事实合并后评估），因此同请求字节仍按版本化语义变更处理。反例：让客户端承担全部探测事实不是「更保守」，而是不可行——rc.1 上客户端可见的唯一清单 seam 只暴露条目 id、模块名、启用位与 fiber 阶段，不暴露任何能力 facet。

出处：dev/agent-workflow/evidence/F3-F11-F9-T1.4-repair/minimum-frozen-contract.md:97-104、dev/agent-workflow/evidence/F3-F11-F9-T1.4-repair/minimum-frozen-contract.md:120-125、dev/agent-workflow/evidence/F3-F11-F9-T1.4-repair/adjudications.md:9、dev/agent-workflow/SESSION_ROUTER_LOG.md:2123、docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:1435-1439

被取代：T1-A「客户端先取宿主事实、组装 `environmentFacts` 再调 `intent.probe`，`environmentFacts` 必填且宿主不替客户端合并」（docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:1134-1200）→ 被 T1-B 取代，理由：rc.1 上 T1-A 被判不可行而非仅仅不优——没有公开 seam 能让客户端取得能力事实，自建该 seam 属禁止的上游改动。

覆盖：217#429

## 2026-12-29　正式版的主线切换

按本轮发布要求，沿用 12 月 21 日的三项主线检查和独立审查。补登审查记录的写入范围，取代原共享清单遗漏该文件的状态。验收要求与试用线保持分开，见 [32](32-v040-experience.md)。
