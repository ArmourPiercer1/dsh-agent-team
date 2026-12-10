# 03 被否决、撤回与被取代的设计

> 本篇不承载 `04-decision-register.md` 的「当前裁决」行（本篇是「被否决」卷：§三 为解释 v2 提案为何被拒而复述 T5 #18 的两个作者字段，并把台账出处写在句子里——那是引用，T5 #18 的载体是 `21-blueprint-language.md`）：本卷逐条给出「某设计被否决」的证据与现行替代，对应同主题行「被取代的历史版本」列（T1–T9）。
本文覆盖：Team mode 设计史上被**否决**、**撤回**或**取代**的设计项，逐条给出主张、出处锚点、原文否决理由、
否决者与现行替代指向。非范围：现行设计本身（见 `docs/design/` 各篇）、代码实现状态（见 `40-implementation-status.md`）、
门禁与判词机制（见 `11-gate-and-verdict-law.md`）、现存设计文档清单（见 `02-design-inventory.md`）。
凡本文计为"被否决"，都以仓库内可引的裁定或可检的机器强制为准。两侧都有权威文本支撑而无人裁决的，只能登记为 OPEN 并升级 owner——本卷现无此类条目；第三节曾被写成这种形态，已改判为【实现空白】。

---

## 读法：三种强度、五栏、以及判定顺序

**五栏**。每个条目固定五栏：**主张**（一句话）、**出处**（提出该设计的锚点）、**否决理由**（原文引用 + 锚点）、
**否决者**（用户裁决 / ADR / 计划 / 历史基线 / 机器强制）、**现行替代**（指向 `docs/design/` 哪一篇）。
五栏缺一栏即视为未完成条目。

**三种强度**，不可混写：

| 强度 | 含义 | 判据 |
| --- | --- | --- |
| 否决 | 提出即不被接受，落笔即被拒 | 有明文拒绝或拒绝码 |
| 撤回 | 曾写入正式文本，后被作者/上级条款收回 | 有 supersedes/retired 字样 |
| 取代 | 两代文本并存，后一代覆盖前一代同一语义 | 有 precedence 或代际声明 |

强度的判定顺序是**显式 precedence > 后修**；此前的"代际"一项已按 2026-12-09 owner 裁决废止（见本篇 §七）。Alpha.4 ADR 自带的全局优先级把这条写成硬规则：
"**A5 > A4 > A3 > A2 > A1 > the amendment-free body**"（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:848`），
并同时规定"撤销限制的读法一定是错的"（同文件 `:849`）。因此凡本文判"取代"，先看有没有这种次序条款；
没有次序条款、只有两代文本并存时，按 last decision wins 判：取各自决策日期，晚者胜；日期不可判定时按载体级别兜底（owner 当轮裁决 > 已合并计划/ADR > memo > 一次性分析），
仍判不了 = OPEN，登记进 `04-decision-register.md` §3.2 并升级 owner（`AGENTS.md:27`、`:33`）。

**否决者与权威序不是同一件事**。四份 20260829 文档是历史基线，`docs/plans/active/` 是执行计划；两者都不因所在层获得等级，只按裁决日期排序。
一条设计被计划否决、而 20260829 基线从未表态时，本文写"计划裁决"，不写成"基线否决"。

**一条纪律**：本文只写否决关系，不写现行设计内容。要让读者知道"现在是什么"，看第五节索引表的替代指向。

---

## 一、裁定否决（owner 裁决或合同层机器强制）

### 1.1 legacy Team SessionEvent 词汇不是 Team mode 的权威

**主张**：Team 的协调事实（成员绑定、进度、控制请求、控制决定、消息）用 Team 专属的 DSH SessionEvent 写进
upstream session log，事件名以 `team/` 前缀命名。

**出处**：legacy fork 的做法本身，以及合同层对它的登记——`packages/contracts/src/legacy-vocabulary.ts:4-9` 复述
legacy 实现"addressed members by a `memberId` that doubled as definition AND runtime identity, and expressed Team
coordination facts as Team-specific DSH SessionEvents … written into the upstream session log"；五个事件名逐字冻结点在
`packages/contracts/src/legacy-vocabulary.ts:50-56`（`team/member-bound`、`team/progress`、`team/control-request`、
`team/control-decision`、`team/message`）。

**否决理由（原文）**：
- "- **no Team-specific DSH SessionEvent vocabulary** (invariant 42, Architecture §14.2): Team control-plane facts
  live in the TeamDomain durable sidecar (TeamLedger / operation journal), never in session events."
  （`packages/contracts/src/legacy-vocabulary.ts:13-15`）
- "Team mode itself defines NO team session event names in this contract."（`packages/contracts/src/legacy-vocabulary.ts:26-27`）
- 20260829 基线把它写成不变量 #42："**禁止新增 Team-specific DSH SessionEvent vocabulary。**"
  （2026-12-08 复核 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2897`），并在 §14.2 的对象表里
  逐行对照："为 Team 新增 `team-session/*`、`team-instance/*` 等 DSH SessionEvent"对"**禁止新增 Team-specific
  DSH SessionEvent vocabulary**"（同文件 `:60`）。

**否决者**：20260829 基线不变量 #42（历史裁决）+ 仓库红线
（`AGENTS.md:80`：不得把 legacy Team SessionEvent 词汇当 Team-mode 权威）+ 合同层机器强制。

**机器强制的形态**：这五个名字被降级为**探测词汇**，只用于只读 legacy import 路径识别历史记录，任何经 Team-mode
表面发射同名事件的尝试都以 `LEGACY_TEAM_SESSION_EVENT_REJECTED` 失败（`packages/contracts/src/legacy-vocabulary.ts:21-27`
与 `:70-76`）。"识别"与"授权"是两件事：词汇存在不等于它可以被写。

**现行替代**：`docs/design/20-object-model.md`（`TeamDomain` 作为 Team control-plane 的耐久权威）与
`docs/design/28-persistence-and-authority.md`（TeamLedger / operation journal 作为事实落点）。

---

### 1.2 `memberId` 作为成员标识字段名

**主张**：成员用一个标量 `memberId` 标识，且该 id 同时承担"定义"与"运行时身份"两职。

**出处**：legacy 实现（`packages/contracts/src/legacy-vocabulary.ts:4-6` 记"a `memberId` that doubled as definition
AND runtime identity"）；术语侧把它列为被禁旧词（`docs/terminology.md:21`）。

**否决理由（原文）**：
- 术语表的"do not write"列直接写 `memberId`，理由是"Rejected field name at any depth in the frozen blueprint grammar."
  （`docs/terminology.md:21`）——"at any depth"是这句的关键：不是顶层键禁，是任意深度禁。
- 形状层复述并给出正确字段名："`MemberInstance.id` is the field name; `memberId` is a rejected legacy word enforced by
  terminology.md"（`docs/CONVENTIONS.md:62-63`），并说明该表是机器读的（同文件 `:63-64`）。
- 合同层把拒绝做成常量与拒绝码：`LEGACY_FORBIDDEN_FIELDS` 的唯一成员就是 `'memberId'`
  （`packages/contracts/src/legacy-vocabulary.ts:41`），蓝图校验对任意深度的该键抛
  `LEGACY_MEMBER_ID_REJECTED`，文案说明运行时身份是 `(rootSessionId, instanceId)` 的复合、绝非 legacy `memberId`
  （`packages/domain/blueprint/src/validate.ts:361-364`）。

**否决者**：terminology 第四列（机器读、由 `docs:probe` 强制，`docs/terminology.md:6-13`）+ Alpha.3 P3-T1 的验收
反模式（`packages/contracts/src/legacy-vocabulary.ts:11-12` 原文"contracts must not carry legacy MemberId authority"）
+ 合同常量。

**为什么"任意深度"是承重的**：这条如果只禁顶层，`members[].memberId` 会从模板继承面漏过去；
`assertNoLegacyFieldsDeep` 对数组与记录递归（`packages/domain/blueprint/src/validate.ts:355-369`），
才使"在任意深度携带 legacy 身份权威"这件事真的被拒。

**现行替代**：`docs/design/20-object-model.md`（`MemberInstance.id` 是唯一字段名；身份是
`{blueprintId, revision, contentHash}` 引用三元组，不是标量 id）。

---

### 1.3 `permissions.default` 取 `'allow'`

**主张**：模板 `capabilities.permissions` 的 `default` 可以是 `'allow'`，即"未列出的工具默认放行"。

**出处**：该字段自 Alpha.2 起可选（`packages/domain/blueprint/src/validate.ts:1039-1040` 记"Optional permission
policy (alpha.2 A1…)"），而其取值集合被收窄为两值（`packages/domain/blueprint/src/schema.ts:498`：
`PERMISSION_POLICY_DEFAULTS: readonly string[] = ['ask', 'deny']`）。

**否决理由（原文）**：
- 校验器拒绝文案："permission policy ${path}.default must be one of ${PERMISSION_POLICY_DEFAULTS.join(' | ')}
  (a default of 'allow' is rejected: no silent privilege expansion), got …"
  （`packages/domain/blueprint/src/validate.ts:1082`）。
- 约束清单同句："`default` is REQUIRED and must be `ask` or `deny` (`allow` rejected — no silent privilege expansion)"
  （`packages/domain/blueprint/src/validate.ts:1054-1055`）。

**否决者**：Alpha.2 计划 §6.3 的约束组（代码注释自标"alpha.2 plan §6.3 — all constraints"，
`packages/domain/blueprint/src/validate.ts:1052`），并由宽松度原则统一收口："Ceilings are never relaxed by
ambiguity"（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:849`）。

**理由的实质**："缺省即宽"把"作者忘了写"与"作者刻意放行"变成同一份文档，审计面无法区分；`default: 'allow'`
是把这种不可区分性写成条文。同样的理由在 v4 家族里被重述为"无隐式默认：缺省字段永不展开为权限"
（2026-12-08 复核 `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:34-36`，D-03）。

**现行替代**：`docs/design/21-blueprint-language.md`（`permissions.default` 的封闭取值）与
`docs/design/24-blueprint-permission-computation.md`（禁 `allow` 在加载期算式里的位置）。

---

### 1.4 蓝图文档版本 `1` / `2` 继续被接受

**主张**：Alpha.1/2 与 Alpha.3 的需求形态（文档版本 `1` 与 `2`）作为可运行文档继续保留在 run set 里。

**出处**：`docs/BLUEPRINT-VERSIONS.md:40` 的版本表行——"`1`, `2` *(retired)* | Historic Alpha.1/2 and Alpha.3
requirement forms."；退役集由派生而非手写（`packages/domain/blueprint/src/schema.ts:121`、
`:148-150`：`RETIRED = DEFINED − SUPPORTED`）。

**否决理由（原文）**：
- 版本表的处置列："Refused `BLUEPRINT_MIGRATION_REQUIRED` (defined but retired) vs
  `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` (never defined). Author a new revision as v5."
  （`docs/BLUEPRINT-VERSIONS.md:40`）
- 两个名字不可互相顶替："Typed names stay distinct: `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` /
  `BLUEPRINT_MIGRATION_REQUIRED` are new codes; overloading `SCHEMA_VERSION_UNSUPPORTED` /
  `SCHEMA_VERSION_MISMATCH` is forbidden."（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:806`，A1-21）

**否决者**：Alpha.4 迁移裁决（ADR A1-21 与 A3-11，后者把 PR7 的落点写死：
"PR7 therefore uses A1-21's `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` / `BLUEPRINT_MIGRATION_REQUIRED`"，
`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:875`）。

**"退役"不是"删除"**：退役文档保留可读身份并且仍在发现面上，只是拒绝运行——"a document carrying one still has a
readable identity (`blueprintId`, `revision`, `schemaVersion`), so it stays on the discovery surface and is refused
with `BLUEPRINT_MIGRATION_REQUIRED` at the resolve/start boundary — never silently dropped, never run"
（`packages/domain/blueprint/src/schema.ts:124-128`）。这条区分了"定义过但退役"与"从未定义"两种拒绝，
也解释了为什么 `inspect.ts` 必须能列出 v1/v2（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:875`
原文"keep `inspect.ts` able to **list** v1/v2 sources"）。

**时间位移提醒**：Alpha.4 spec 写于 run set 只有 v3 的时刻，原文"Alpha.4 supports Blueprint schema v3 only."
与 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3]`（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:55-58`）；
今天的常量是 `[3, 4, 5]`（`packages/domain/blueprint/src/schema.ts:95`）。这是同一常量在两个时点的值，
不是两套版本法（见 5.3）。

**现行替代**：`docs/design/21-blueprint-language.md`（版本常量、三态拒绝臂、退役集派生）。

---

### 1.5 标记词出现在标识符、路径、preset id 里

**主张**：阶段缩写与轮次编号可以进入代码符号、目录名、preset id、测试名与用户可见字符串。规则文本自己举的例子
（2026-12-08 复核）：`a5sfRealmProvider`、`packages/runtime/src/plugin/vnext/`、`p4t6-bookings`、`ute-g1-fs`、分支/preset 里的 `v0.3.0-trial.N`。

**出处**：这些形态在仓库里真实存在过，并被逐条登记为例外——2026-12-08 复核 `docs/CONVENTIONS.md:16-17`，该处以 `a5sfRealmProvider`、`packages/runtime/src/plugin/vnext/`、`ute-g1-fs`、`p4t6-bookings` 作为"Not allowed"的示例；该族的状态见同文件 `:36`。

**否决理由（原文）**："**Temporary markers are allowed in dated comments and frozen evidence. They are never
allowed in identifiers, paths, test names, user-visible strings, or durable ids.**"（`docs/CONVENTIONS.md:11-12`）
配套的两句说明了边界：允许的形态是带日期的注释、`>` 引用的快照、`dev/agent-workflow/evidence/` 与
`docs/plans/finished/` 下的文件（`:14-15`）；带日期的注释记录"形状为什么怪"，"Deleting it destroys the only
record; normalise its wording, never its fact."（`:18-19`）。

**否决者**：owner 裁决，且**分两半**——
1. **"标记词不进新标识符"这一半已裁**，并已机器化：标记门禁是**已提交的普查**，不是容忍度；
   `scripts/check-temporary-markers.mjs` 把观测到的 `(marker, file, kind)` 计数与
   `dev/engineering/vocabulary-baseline.json` 比对，增长即 `MARKER_NEW`，消失即 `MARKER_STALE_BASELINE`，
   "There is no percentage threshold"，`--write-baseline` 拒绝增长，必须 `--allow-growth="<reason>"` 并把理由与
   ISO 日期写进 `growth_waivers`（`docs/CONVENTIONS.md:21-27`）。基线规模以 `node scripts/check-temporary-markers.mjs` 的 `DSH-MARKERS-VERDICT` 行为唯一取值（当前 `files=929`、`occurrences=17814`；
   `growth_waivers` 现 17 条，见 `dev/engineering/vocabulary-baseline.json`）——本卷不复制会漂移的数字，`docs/design/CANON.md:60` 同此规定。
2. **"把既有标记名改掉"这一半未裁**，属不可逆改名，须 owner 逐项放行（`docs/CONVENTIONS.md:66-69`）。

**为什么改名这一半要单独裁**：preset id 与蓝图字段键被身份哈希绑定——"`contentHash` and durable
`{blueprintId, revision, contentHash}` refs bind to them"（`docs/CONVENTIONS.md:72-73`）；分支名、worktree 路径、
PR base 需要"delete+recreate"（`:71`）；published tags 与 package `exports` 同理（`:74`）；`packages/**/dist/**`
是生成物（`:75`），`phase-identity` / `phase-baseline-ref` 只允许 `scripts/switch-authority.mjs` 写（`:76-77`）。
因此清理批次"does not perform any of the following, even when every occurrence is known"（`:68-69`）。

**现行替代**：`docs/design/11-gate-and-verdict-law.md`（标记门禁作为一条 CI 腿、`growth_waivers` 的披露义务）与
`docs/design/10-constraints.md`（命名禁令落入约束层）。改名本身的替代是**冻结现状**，逐项登记在
`docs/CONVENTIONS.md:57-60` 的 `pending-owner-ruling` 行里。

---

## 二、ADR 与计划层的否决、撤回与取代

### 2.1 `teamHardDeny` 这个命名

**主张**：Leader 之上的人手上界叫 `teamHardDeny`，语义上是一条"拒绝"车道。

**出处**：Alpha.4 起草期的名字，被 ADR 首节点名："The historical Alpha.4 name `teamHardDeny` is retired."
（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:30`）；
spec 的术语节同一句："Historical term `teamHardDeny` is retired."（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:47`）。

**否决理由（原文）**："the historical `teamHardDeny` wording suggests a fourth permission lane, while the intended
semantic role is a governance ceiling."（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:69`，
上下文列举 Alpha.3 遗留的五个耦合点）。理由不是"名字不好看"，而是**名字会改变读法**：一旦读成第四车道，
实现者会把它塞进 `allow/ask/deny` 三值判定，而它的真实位置是"谁能批准谁的扩张"这一层。

**否决者**：Alpha.4 ADR（Status: Accepted，2026-10-07，
`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:3`）。

**改名的落点**：ADR 规定它"uses the same conceptual grammar as Alpha.3's `permissionMutationEnvelope`"，
形如 `{ operationClass, matcher, maximumEffect }`（同文件 `:36-43`），并把两者一起升级为"an effective-ceiling
algebra supporting broad grants with narrower restrictions"（`:44-46`）。也就是说改名同时是一次**语义归位**：
从"车道"归到"上界代数"。

**边界提醒**：这是仓库里两处**真实改名**之一；另一处是执行面三键→两轴（2.2）。除此之外
`teamEnvelope` / `memberEnvelopes` / `permissionMutationEnvelope` / `teamHardEnvelope` / `memberIoCeilings`
之间**没有**改名关系（`docs/design/CANON.md:82-83`，见 5.2）。

**现行替代**：`docs/design/23-permission-layers.md`（L0 的承载者与可表达性）与
`docs/design/24-blueprint-permission-computation.md`（`teamHardEnvelope` 如何裁剪有效天花板）。

---

### 2.2 执行面"三键"：`execution.kind` + `adapterId` + `runnerId`

**主张**：一个工具绑定用三键描述执行事实——互斥枚举 `execution.kind`（`native` / `custom` / `shadow-run`）表示
"安全等级"，再配 `adapterId` 与 `runnerId` 指向实现。

**出处**：v4 起草时的"被删字段"名单把它逐名钉死：`BLUEPRINT_V4_REMOVED_FIELDS.execution` 为
`['kind', 'adapterId', 'runnerId']`（`packages/domain/blueprint/src/blueprint-v4.ts:128-131`），
注释标题即"v2-proposal fields refused BY NAME (D-05; the refusal names the removal)"（`:127`）；
候选 ADR 侧的原话（2026-12-08 复核）是"旧 `native/custom/shadow-run` **不作为** vNext 互斥安全等级字段出现；仅在迁移映射表的
「被拒旧字段」侧登记"（2026-12-08 复核 `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:54`）。

**否决理由（原文）**：拒绝文案本身："'${key}' is a REMOVED v2-proposal field: v4 records the three axes
(implementationOrigin / executionBoundary / assurance), not kind/adapter/runner (D-05)"
（`packages/domain/blueprint/src/blueprint-v4.ts:354`）；候选 ADR 的备选与被拒理由是"保留 `execution.kind` 并加可选新
字段"会让"旧枚举继续充当事实上的权限等级（S0 §3 明文禁止的旧用法），三轴退化为可选装饰 → Assurance 变第二授权开关"
（2026-12-08 复核 `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:57`）。

**否决者**：候选决策 D-05，由正式 v4 Schema ADR 采纳——"D-02…D-11（封闭表/无隐式默认/删除字段按名拒/枚举/`..`/
迁移报告/三平面映射等）| 随本 ADR **采纳**"（2026-12-08 复核 `docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:110`）。

**"三键 → 两轴"的准确形状**：现行作者面闭合表是**两个**键
`['implementationOrigin', 'executionBoundary']`（`packages/domain/blueprint/src/blueprint-v4.ts:123`），
枚举各自封闭为四值与三值（同文件 `:124-125`）。三键被删、两轴落地，这是 CANON 认定的第二处真实改名
（`docs/design/CANON.md:83`）。注意 D-05 文本写的是**三个**轴，第三个 `assurance` 并未进入闭合表——
那一处不是否决，而是【实现空白】，见第三节。

**现行替代**：`docs/design/21-blueprint-language.md`（`toolBindings[].execution` 的闭合表与"按名拒绝"文案）与
`docs/design/27-execution-plane.md`（两轴如何分别编译进 Service 侧与 OS 侧路径）。

---

### 2.3 "运行时 grant 即权限"模型

**主张**：一次运行时审批通过后发放的 grant 本身就是一条权限——它产生持续能力（standing ability），并可以抬高该
成员的天花板。

**出处**：这是 Alpha.2/Alpha.3 时期的隐含模型：Alpha.3 把 `ask` 直接按调用方角色路由到 `leader-approval` 或
`user-approval`，并给出一句自陈——"one-shot `allow_once` and durable mutation authority are not expressed through
one common authority model"（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:67`，
即两者当时未被同一套权威模型表达，正是混读的土壤）。

**否决理由（原文）**：
- "Approval is bound to the exact immutable proposal. It does not grant temporary broad authority to the initiator."
  （`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:541`）
- "no subtree matcher in a Control row, which would widen a single-shot capability into a standing ceiling"
  （同文件 `:793`，A1-14）——这句把"某一次放行"与"持续上界"用匹配器形态隔开。
- 术语层把它写成定义级否定：C-EB-0003 的"must not be confused with"列原文是"`a standing permission (there is none)`"
  （`docs/glossary.md:13`）；`grant` 一行的禁写词是"长期权限"，理由是"A grant is consumed once; a standing-ability
  word misstates the law."（`docs/terminology.md:18`）。
- Alpha.5 侧同一句："Approval of I/O access is not a standing permission mutation"（`docs/plans/memo/alpha5-tool-io-governance/architecture.md:90`）
  与"One-shot grants do not mutate standing permissions."（`docs/plans/memo/alpha5-tool-io-governance/ADR-alpha5-tool-io-governance.md:23`）。
  执行面类型里那句注释最直白：`approvedWithinCeiling: unknown; // existing Alpha.4 call-scoped grant, never a ceiling override`
  （`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:115`）。

**否决者**：Alpha.4 ADR A1-14（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:793`）
+ Alpha.5 生命周期契约 C-EB-0003/C-EB-0005（`docs/glossary.md:13-15`）。

**模型被拒后留下的三件事**（都不属本文范围，只作定位）：决策（`ApprovalCase`）、消费（consumption）、
结算（settlement）是三个独立耐久事实，任一不可充当其他的证明（`docs/glossary.md:14-15`）；
授权的合法性由 `mayReview(...) AND desiredEffect <= grantCeiling(...)` 两个函数给出，而不是一次 `min()`
（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1070`）；
耐久覆写是 deny-only（`docs/design/CANON.md:128-129`）。

**现行替代**：`docs/design/25-single-call-permission.md`（单次判定与一次性放行的落点）、
`docs/design/26-lifecycle-and-control.md`（决策/消费/结算三事实的状态机）、
`docs/design/24-blueprint-permission-computation.md`（L2 的 deny-only 语义）。

---

### 2.4 把 `undetermined` 与 `no-authority` 排进同一个五元次序

**主张**：效果格是一个五元全序 `no-authority < deny < ask < allow`，`undetermined` 作为吸收元也在格中，
`meet` 表是 5×5。

**出处**：A1-5 的原文："`EffectiveCeiling` gets a **total lattice**: `no-authority < deny < ask < allow`, with
`undetermined` **absorbing** (any meet involving `undetermined` is `undetermined`). All nine pairings of the
dual-envelope intersection are pinned by tests."（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:781`）；
spec 把这张 5×5 表逐格写出（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1058-1066`），
表下紧跟一句"`undetermined` is absorbing; the evaluator never returns resolver availability."（同文件 `:1068`）。

**否决理由（原文）**：A5-2 把格的元素集合改掉——"**A5-2 The effect lattice is total over decided values, and
`undetermined` is not a lattice element.** Ordering `deny < ask < allow`. If any binding document yields
`undetermined` for the scope …, `grantCeiling` **is** `undetermined`, the approval is not legal, and the outcome is
the typed `authority-undetermined`; it is never coerced into `deny` or `ask`, and it never silently widens."
（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:911`）

**否决者**：ADR 修订 A5-2，按 ADR 自带的全局优先级 rule 1 生效——"**A5 > A4 > A3 > A2 > A1 > the amendment-free
body.** An earlier preamble's "supersedes the text above" claim confers no extra authority; only position in this
order does."（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:848`）。
即：A1-5 的五元格被 A5-2 的三元次序取代，不是"两说并存"。

**后果没被收干净（事实，不是评价）**：A5-2 生效后，spec §24.2 的 5×5 表仍在原处
（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1066` 仍有
`| **undetermined** | undetermined | …` 整行），plan 的 X5-E4 验收项也仍写着"the full meet table including
`undetermined` absorbing"（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:1008`）。
只读 §24.2 的读者会得到被取代的形态；这正是 precedence rule 3 要防的情形（同文件 `:850`）。

**被取代的是什么，没被取代的是什么**：被取代的是"`undetermined` 与 `no-authority` 是格元素"这一句；
"任何涉及 `undetermined` 的会合结果是 `undetermined`"这个**运算结果**没有被取代——A5-2 原文仍然让
`grantCeiling` 取到 `undetermined`。把两句混成一句会读成"`undetermined` 已不存在"，那是误读。

**现行替代**：`docs/design/23-permission-layers.md`（三值 `allow/ask/deny` 的可表达性矩阵与 `no-authority` 的定位）、
`docs/design/24-blueprint-permission-computation.md`（`ceilingUndetermined` 作为独立输出通道）。

---

### 2.5 `policyStates` 的早期形态：per-Member、用工作阶段命名

**主张**：PolicyState 可以每个 `MemberInstance` 各持一个，并可以用任务阶段（`coding` / `review` / `testing`）
直接命名。

**出处**：20260829 基线 Architecture 的 §20.1/§20.2 是对这两个读法的正面否定（逐句见下），说明它们在起草期被考虑过：
"不应把：`coding` `review` `testing` 仅因为它们是任务阶段就包装成 PolicyState。"
（2026-12-08 复核 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1544-1552`）。

**否决理由（原文）**：
- 定义句把 PolicyState 的对象钉在 TeamSession 上："`> TeamSession 当前的运行治理模式。`"，并明说它回答的是
  "当前允许怎样修改运行配置？"，"而不是：……「任务进行到哪一步？」"
  （2026-12-08 复核 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1521-1535`）。
- 作用域句："`PolicyState belongs to TeamSession` / 不是每个 MemberInstance 各自一个 PolicyState。/ Member 间差异由
  MemberTemplate envelope 与 instance-specific overlay 表达。"
  （同文件 `:1556-1562`）。
- 不变量把它写成两条独立约束："38. **PolicyState 属于 TeamSession。**"、"39. **PolicyState 只治理 runtime
  mutation，不表示 workflow progress。**"（同文件 `:2893-2894`）。

**否决者**：20260829 基线不变量 #38/#39（历史裁决，出处 Architecture §20.1/§20.2）。

**落地形态**：蓝图层只保留一个**可选**顶层族 `policyStates`（`packages/domain/blueprint/src/schema.ts:253` 出现在
顶层封闭字段表里，`:18` 的注释写"`policyStates` (PolicyState definitions, optional)"），
每条的键封闭为三键 `['id', 'description', 'fields']`（同文件 `:431`），
`fields` 只能引用白名单里的顶层字段（同文件 `:445-457`）。

**一个附带的边界事实**：该白名单没有随代际扩展——它不含 v2 起的 `teamRequirements`，也不含 v3/v4/v5 的任何新族
（`packages/domain/blueprint/src/schema.ts:445-457` 逐项可数）；`policyStates` 是否因此被限制在 v1 视角，
文档未表态——`policyStates` 白名单是逐项列出的 v1 顶层字段名（`packages/domain/blueprint/src/schema.ts:445-457`），没有任何一句说明它是否随代际扩展；本文按推断记为"白名单冻结在 v1 视角"。

**现行替代**：`docs/design/23-permission-layers.md`（`policyStates` 在定义层 / 运行时视图 / 耐久转换记录上的三份存在）
与 `docs/design/21-blueprint-language.md`（该族的封闭形状）。

---

### 2.6 单一 `packages/permission/**` 包作为 Team 权限的落点

**主张**：Team 的权限能力应放在一个 `packages/permission/**` 包里（`permission/permission`、
`permission-engine`、`tool-permission-guard` 三个子系统），作为 Team 的必备基座。

**出处**：20260829 基线开发计划 §4.14 的标题与正文——"# 4.14 `packages/permission/**`：必须 SPLIT，不得误当 Team"
（2026-12-08 复核 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:1055`）；fork integration branch
里确实存在这三个子系统（同文件 `:1064-1069`），而 upstream 侧的原话是"has no packages/permission directory"
（同文件 `:1061`）。

**否决理由（原文）**："**目标**：把 `packages/permission/**` 明确归为 downstream generic capability，
而不是 Team mandatory substrate."（2026-12-08 复核 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:870`，
P1-T2 任务目标）；同一计划的分类表把该路径的处置写作 `SPLIT`，即"不进本 repo"
（2026-12-08 复核 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:1180`）。

**否决者**：20260829 基线开发计划 §4.14 + TaskDecomposition 的 P1-T2（两次有日期的否决）。原句"语义层的四份文档从未把该包列为 Team 基座"是以沉默作否定，按 last decision 规则不再作为理由。

**本仓库的现行事实**：`git ls-files 'packages/permission*'` 命中 0 条（`git ls-files 'packages/permission*' | wc -l` 输出 0），本仓库没有该目录；
Team 侧权限实现落在 `packages/{domain,runtime,tools}` 三处：`packages/runtime/permission-governance`、`packages/runtime/permission-lifecycle`、
`packages/runtime/operation-permission` 三个子系统目录可逐个 `ls` 到，入口是 `packages/tools/src/tools.ts:1713-1714` 的 `permissionSpec('grant')` /
`permissionSpec('revoke')`。
`packages/permission/**` 是不存在的路径，本文按纯文本引用、不加行号。

**一个不能混的邻句**：`packages/runtime/src/plugin/permission-plane.ts` 这个**模块名**常被读成"第三个平面"，
它只是 v1/v2 与 v3 两套代数的切换适配器；ADR 只定义两个平面（见 5.1）。

**现行替代**：`docs/design/23-permission-layers.md`（L0–L4 的承载者在 `packages/{domain,runtime,tools}` 的分布）。

---

## 三、曾被写成"未裁决"的一处：`assurance` 第三执行轴

本节**不是**否决条目，但要纠正本卷此前对它的定性：这不是"三方文本并列、没有一份裁决"的未裁决冲突，而是一处**已裁决 + 实现未跟上**的缺口。裁决已经落定在作者面字段集上（两个字段），设计要求一侧也没有被撤销；两句话同时成立，形态是【实现空白】。

**当前裁决：** 执行块只有两个作者字段——`implementationOrigin`（`dsh-native` / `team-trusted-extension` / `standalone-runner` / `remote-provider`）与 `executionBoundary`（`trusted-host` / `confined-subprocess` / `delegated-remote`）；v2 提案的 `kind` / `adapterId` / `runnerId` 被**按名拒绝**（`removed-field`），不是忽略（`04-decision-register.md:183`，2026-10-22 owner / v4 schema ADR；代码面 `packages/domain/blueprint/src/blueprint-v4.ts:122-123` 的 `BLUEPRINT_V4_EXECUTION_FIELDS`）。`assurance` 不在这个字段集里，写入会落进 `unknown-field`。

**分类：【实现空白】，不是【设计空白】。** 设计侧确实给出了 `assurance` 的形状与语义（下节 §3.2 的 D-05/D-08 与采纳链），代码侧的作者面闭合表尚未容纳它、运行时模块也未接线（§3.3），因此按 `docs/design/21-blueprint-language.md:401` 的判定它是「设计要求存在、代码不接受」。**被取代的写法**是本卷此前把本节标成「未裁决冲突 / 【设计空白】 / 三篇都只能登记冲突不能替任何一侧下结论」——它与 `21` 的【实现空白】判定直接矛盾，作废；裁决权在本设计集，不在"文档权限外"。

### 3.1 冲突的形状

一句话：执行面的设计正文说有三条轴（第三轴 `assurance`），作者面的闭合表只有两条键，而拒绝文案又把第三轴说成合法。三方文本都在现行树上；分叉点是**代码只实现了两字段**，不是"没人裁决"。裁决见上（`04-decision-register.md:183`），设计侧要求见 §3.2，代码侧现状见 §3.3。

### 3.2 设计要求一侧（`assurance` 必须存在）

- 候选决策 D-05 的正面条款（2026-12-08 复核）："vNext schema 用三个独立字段表达执行事实：`implementationOrigin`（…）、
  `executionBoundary`（…）、`assurance`（逐能力记录机制/作用 Realm/可信根/证据 + enforced | author-trusted |
  partial | unsupported | untested 五值）。"（2026-12-08 复核 `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:54`）
- D-08 把 `assurance.level` 点名纳入"未知枚举值 = 拒绝"的严格成员检查清单
  （2026-12-08 复核 `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:79`），
  另有条款写"schema 允许作者**声明** assurance 期望与 provider 绑定；求值路径上 assurance 只能由运行时探测+证据推导"
  （同文件 `:95`）——即 `assurance` 在设计中同时是**作者可写字段**与**运行时推导事实**。
- 采纳链是闭合的（2026-12-08 复核）：正式 v4 Schema ADR 声明"它**转正**候选决策集 ADR-CANDIDATE-blueprint-schema-vnext.md
  （CAND D-01…D-11：转正即采纳，条款正文以 CAND 文件为准，本 ADR 不改写其论证）"
  （2026-12-08 复核 `docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:9-11`），
  并在映射表里把 D-02…D-11 逐条记为"随本 ADR **采纳**"（同文件 `:110`）。

### 3.3 代码现行一侧（`assurance` 不是作者面字段）

- 作者面闭合表只有两键：`export const BLUEPRINT_V4_EXECUTION_FIELDS = ['implementationOrigin', 'executionBoundary'] as const`
  （`packages/domain/blueprint/src/blueprint-v4.ts:123`）。写入 `assurance` 落进 `unknown-field` 分支，
  因为校验器先按闭合表列键、再逐键判定（同文件 `:353-354` 的分支只覆盖"被删字段"三名，`assurance` 不在其中）。
- 同一文件的注释与文案自相矛盾：`:122` 的注释写"the three frozen axes (kind/adapterId/runnerId REMOVED)"——
  这里的"three"指**被移除**的三个；`:349` 的错误文案写"the execution block must be a record declaring the
  three-axis axes"；`:354` 的文案写"v4 records the three axes (implementationOrigin / executionBoundary / assurance)"
  **把 `assurance` 说成合法轴**（三处锚点：`packages/domain/blueprint/src/blueprint-v4.ts:122`、`:349`、`:354`）。
- 运行时侧存在一个名为 `assurance` 的模块 `packages/runtime/tool-admission/assurance-runtime.ts`，
  但该包整体未接线：`packages/runtime/tool-admission/index.ts:30` 自述
  "DORMANT-BY-DEFAULT like its siblings: no shipped glue imports this barrel"。
  这是"设计要求在运行时有落点、但落点未接线"的形态【实现空白】，不是"设计要求已撤销"的形态。

### 3.4 它没有被否决，也没有被推迟

否决需要一侧的文本被明文收回。这里没有：正式 ADR 采纳 D-05/D-08 的段落（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:110`）与代码闭合表（`packages/domain/blueprint/src/blueprint-v4.ts:123`）**同属现行**；ADR 没有任何一句说"v4 只记录两轴"，也没有任何一句把 `assurance` 列为被移除字段（`BLUEPRINT_V4_REMOVED_FIELDS` 只列 `shadowExecute` 与 `kind/adapterId/runnerId`，`blueprint-v4.ts:127-131`）。ADR §7 的方向性约束"先钉死的方向是「parse-accept ⇒ runtime 可映射」，本文件不制造反向裂缝"（`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:102-103`）只约束新增 token 的接受顺序，既不判"已推迟"，也不判"已拒绝"。

### 3.5 三种解释里唯一站得住的那一种

(a) `assurance` 被推迟到后续版本；(b) 被并入 `executionBoundary` 语义；(c) 文案先于实现、作者面字段集已定。按上面的裁决逐条排除：(b) 被 D-05 排除——`assurance` 的语义（逐能力记录机制/作用 Realm/可信根/证据 + 五值 level）不是 `executionBoundary` 的三值枚举能承载的；(a) 没有任何一句推迟声明，按"沉默不是废止"不能推定；(c) 与代码事实一致：作者面字段集是两字段（`04-decision-register.md:183`），三轴文案在诊断文本里，运行时模块存在但未接线。因此分类落在【实现空白】：**设计已规定，代码未实现**——`21` 的 §6.4 与 §7 给的正是这个标记，本节与它同口径。

### 3.6 读者会踩的具体形状

任何按 D-05 描述 v4/v5 执行面、并写出 `execution.assurance` 的文档，都会写出**当前被拒绝**的作者文档——
`BLUEPRINT_V4_EXECUTION_FIELDS` 不含该键（`packages/domain/blueprint/src/blueprint-v4.ts:123`），
`assurance` 也不在"被删字段"名单里（同文件 `:128-131`），所以它既不是合法键、也不是"按名拒绝"的已删键，
而是 `unknown-field`（同文件 `:353-354` 的判定顺序决定）。影响面：所有引用 D-05 的执行面文字
（`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:52-54` 与 `docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:110` 两处）。

**指向**：`docs/design/21-blueprint-language.md`（两代闭合表里 `assurance` 的真实位置与【实现空白】标记）与 `docs/design/27-execution-plane.md`（assurance 轴的设计要求与现行闭合表的差异，引 21 不重复展开）。两篇与本节同口径：**作者面两字段是裁决，`assurance` 是未实现的缺口**；实现填上那天改标记，不改裁决。

---

## 四、看似被否决、其实仍然有效

这一节存在的理由：上一节到这一节之间的边界很容易被读反。"被移出某个集合"不等于"被删除"，
"被某条禁令点名"不等于"该物失效"。以下五项在仓库里都还是有效的。

### 4.1 冻结的 preset id 仍然有效（不可改名）

`team-standard` / `team-cordis` 是随包 ship 的两个 Member preset，作为**新增行**随 `cordis.patch.yml` 的生成块
一起 install，且"它们**不替换**宿主默认的 `standard` / `cordis`"（`docs/TEAM-PRESETS.md:8-10`）。
蓝图作者面还有另一个被 evidence 引用的 preset id，2026-12-08 观测：`a5sf-governed-member`
（`docs/TEAM-PRESETS.md:89`，trial 蓝图实际使用的 preset）。

"标记词不进标识符"这条禁令（1.5）并不使这些既有 id 失效：preset id 与蓝图字段键属不可逆改名清单，
理由是身份哈希绑死——2026-12-08 复核的原文："preset ids and blueprint field keys (`a5sf-governed-member`, `a5sfGovernedRealm`) —
`contentHash` and durable `{blueprintId, revision, contentHash}` refs bind to them"
（`docs/CONVENTIONS.md:72-73`）。状态列把它们记为 `pending-owner-ruling` 而非 `historical`
（`docs/CONVENTIONS.md:58`）：既不是"已批准的新写法"，也不是"已作废的旧写法"，是"不许动"。

### 4.2 稳定判词与拒绝码仍然有效（不许改名）

- 判词：`NOT_VERIFIED` / `REFUSED` / `ENV_BLOCK` / `SKIP` 四个名字的存在理由就是"None of these may be reported as
  green; use the named verdict."（`docs/terminology.md:22`，C-EB-0013）。它们的**语义**不许被"未通过"这类
  口语替代。
- 版本边界的两个码：`BLUEPRINT_MIGRATION_REQUIRED` 与 `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` 不许互相顶替，
  也不许与 parser 层的 `SCHEMA_VERSION_UNSUPPORTED` / `SCHEMA_VERSION_MISMATCH` 混用（ADR A1-21，
  `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:806`；
  现行登记见 `docs/BLUEPRINT-VERSIONS.md:40`）。
- 合同层拒绝码 `LEGACY_MEMBER_ID_REJECTED`（`packages/domain/blueprint/src/validate.ts:363`）与
  `LEGACY_TEAM_SESSION_EVENT_REJECTED`（`packages/contracts/src/legacy-vocabulary.ts:26`）：它们是"被禁词汇"的
  **检测结果名**，词汇被禁而码长存。
- 退役项目的拒绝码同理：状态列写明"shipped codes are stable ids (do not rename)"
  （`docs/CONVENTIONS.md:36`），`historical (stable id — do not rename)`（同文件 `:55`）。

### 4.3 版本 `1` / `2` 仍然"存在"（只是不运行）

退役集是派生量，不是删除动作："`RETIRED_BLUEPRINT_DOCUMENT_VERSIONS` **保持派生、永不手写**"
（2026-12-08 复核 `docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:75`），
"翻档「向 run set 添加版本」在数学上不可能降级任何版本"（同文件 `:76`）。
这些文档仍保留可读身份并留在发现面上，被拒码是 `BLUEPRINT_MIGRATION_REQUIRED` 而非"文件不存在"
（`docs/BLUEPRINT-VERSIONS.md:40`；派生定义 `packages/domain/blueprint/src/schema.ts:148-150`）。

### 4.4 空信封 `{ rules: [] }` 仍然合法

它一度被读成"必须禁用"：把扩张平面的"无匹配 = 无授权"误用到审批平面，会让任何写了 `{rules: []}` 的团队
**零合法审批**。A1-4 明文拒绝了这个读法——"Explicitly rejected alternative: overloading expansion-absence to mean
"every `ask` requires Human Admin", which dead-locks every approval under the documented
`teamHardEnvelope: { rules: [] }`."（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:780`），
并给出两条平面法：审批平面"absence of a matching rule imposes no narrowing"、扩张平面
"no matching rule = no expansion authority，and `rules: []` = the Leader can expand nothing"（同句）。
验收侧把两个方向都钉住：`teamHardEnvelope: []` 下"an absent rule imposes no narrowing and does not rise to
Human User"（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:319`）。

### 4.5 `undetermined` 仍然是一种输出（只是不在格里）

A5-2 把 `undetermined` 移出格（2.4），但**没有**删除这个名字或这个结局：它仍是 `grantCeiling` 的取值，
"the approval is not legal, and the outcome is the typed `authority-undetermined`"
（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:911`），
且 A1-7 规定它"distinct from `denied` and from `authority-unavailable`"，不得携带 `requiredAuthority: human-admin`，
也不得铸出 admin-required 的 InterventionItem（同文件 `:783`）。把"不在格中"读成"不会发生"是本节要防的误读。

---

## 五、易被读成"取代关系"、其实不是的四项

### 5.1 `permission-plane.ts` 是模块名，不是第三个平面

ADR 只定义两个平面：审批平面与扩张平面（A1-4 整句，`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:780`）。
`packages/runtime/src/plugin/permission-plane.ts` 是 v1/v2 与 v3 两套代数的切换适配器
（登记于 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:931`：
"the single adapter that PR2 owns (`src/plugin/permission-plane.ts` …), selected by the document's `schemaVersion`"）。
冲突裁定为"表面冲突（同一词组指模块与指平面）"——`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:780` 的两个平面名与 `:931` 的模块名同词不同指；
处置是"凡出现 "plane"，须与 ADR 的两个平面名对齐，`permission-plane.ts` 是模块名而非平面名"（两处原文见
`:780` 与 `:931`）。**没有**第三个平面被否决，因为从未有第三个平面。

### 5.2 `teamEnvelope` / `teamHardEnvelope` 不是改名关系

两个名字形近而语义不相干，这一点被显式命名而不是被"统一"：A2-17 "Naming collisions are named, not improvised.
`teamHardEnvelope` sits beside the pre-existing, unrelated token envelopes `teamEnvelope` / `memberEnvelopes` —
no abbreviation in docs or code."（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:839`）。
三个信封族的归属与"NEVER read each other"的落点在 `packages/domain/blueprint/src/schema.ts:260-270`
（`docs/design/CANON.md:74-83`）。把它们写成"同族改名"会让 L0 与操作令牌面互相污染。

### 5.3 `[3]` 与 `[3, 4, 5]` 是同一常量在两个时点的值

Alpha.4 spec 的"Alpha.4 supports Blueprint schema v3 only."与 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3]`
（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:55-58`）不是被"否决"的条文，
而是写作时点的真值；今天的真值是 `[3, 4, 5]`（`packages/domain/blueprint/src/schema.ts:95`）。
CANON 把这件事写成代际框架的关键事实："alpha.4 spec 写于 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3]` 时；
今天支持 3/4/5"（`docs/design/CANON.md:115`）。因此不要把一个常量编辑读成"设计被推翻"。

### 5.4 `schemaVersion` 有三种互不相同的用法

同一个词在三个位置指三件事：蓝图**文档版本**（`1..5`，`packages/domain/blueprint/src/schema.ts:95`）、
**contract DTO 版本** `BLUEPRINT_DOCUMENT_SCHEMA_VERSION = 1`（同文件 `:43`）、以及 v5 parser 内部把 core
"重戳为 4"再委托（`packages/domain/blueprint/src/blueprint-v5.ts:272-273` 原文"The v4 core face is delegated to the
FROZEN v4 parser (restamped)"）。三者之间没有取代关系；把它们混成一个"版本号"会同时误读退役语义与哈希语义。

---

## 六、索引表

| 条目 | 强度 | 否决者 | 现行替代 |
| --- | --- | --- | --- |
| legacy Team SessionEvent 词汇 | 否决 | 20260829 基线不变量 #42 + 仓库红线 | `20-object-model.md`、`28-persistence-and-authority.md` |
| `memberId` 字段名 | 否决 | terminology 机器读列 + 合同常量 | `20-object-model.md` |
| `permissions.default='allow'` | 否决 | Alpha.2 计划 §6.3 约束组 | `21-blueprint-language.md`、`24-blueprint-permission-computation.md` |
| 文档版本 `1` / `2` 可运行 | 否决 | Alpha.4 迁移裁决（A1-21 / A3-11） | `21-blueprint-language.md` |
| 标记词进标识符/路径/preset id | 否决（改名一半未裁） | owner 裁决 + 标记门禁普查 | `11-gate-and-verdict-law.md`、`10-constraints.md` |
| `teamHardDeny` 命名 | 撤回 | Alpha.4 ADR §1 | `23-permission-layers.md`、`24-blueprint-permission-computation.md` |
| 执行面三键 `kind`/`adapterId`/`runnerId` | 否决 | CAND D-05（正式 v4 ADR 采纳） | `21-blueprint-language.md`、`27-execution-plane.md` |
| 运行时 grant 即权限 | 否决 | ADR A1-14 + C-EB-0003/0005 | `25-single-call-permission.md`、`26-lifecycle-and-control.md` |
| `undetermined` 作格元素（5×5 表） | 取代 | ADR A5-2（A5 > A1） | `23-permission-layers.md`、`24-blueprint-permission-computation.md` |
| `policyStates` 早期形态 | 否决 | 20260829 基线 Architecture §20 + #38/#39 | `23-permission-layers.md`、`21-blueprint-language.md` |
| `packages/permission/**` 单包 | 否决 | 20260829 基线开发计划 §4.14 + P1-T2 | `23-permission-layers.md` |
| `assurance` 第三执行轴 | 实现空白（非否决） | 作者面两字段裁决 = `04-decision-register.md:183`；缺口标记 = `21-blueprint-language.md:401` | `21-blueprint-language.md`、`27-execution-plane.md` |

表内每一格的锚点在上文对应小节给出，本表不重复。

**一处需要读者注意的计数**：本文列 11 条否决/撤回/取代 + 1 条实现空白（`assurance`，见第三节，不计入否决）。若按"设计项"而不是"文本条款"计数，2.1 与 2.2 是分属两份 ADR 的两处真实改名（前者在 Alpha.4 硬治理 ADR，后者在 v4 Schema ADR），5.1–5.4 四项不计入否决。

---

## 七、被 last-decision 规则翻案的条目

2026-12-09 的 owner 裁决推翻了本文"否决强度"判定所依赖的载体等级：读法里"显式 precedence > 后修 > 代际"的"代际"一项曾把"语义层 → 阶段设计层 → 形状层"当作裁决先后，该读法已废止。last decision wins 只看决策日期，自称冻结不构成例外（`AGENTS.md:27`、`:43`）。

被翻案的是**推理方式**，不是每一条结论。逐条核对后：

- **2.5 `policyStates` 早期形态**：原"否决者"栏把"冻结语义层"当作权威来源；按新规则，该结论的效力来自 20260829 Architecture §20.1/§20.2 与不变量 #38/#39 这一次**有日期的裁决**，而非它自称冻结。未发现更晚的显式取代，结论保留。
- **2.6 单一 `packages/permission/**` 包**：原论证含"语义层的四份文档从未把该包列为 Team 基座"——这是以沉默作否定，新规则明确沉默不是废止（`AGENTS.md:32`）。结论改由 20260829 开发计划 §4.14 与 TaskDecomposition P1-T2 的有日期否决支撑；"从未列为基座"不再作为理由。
- **1.1 legacy Team SessionEvent 词汇**：原"否决者"栏把"冻结 Architecture 不变量 #42（语义层）"与仓库红线、合同层机器强制并列。前者的层位标签已降为历史基线；结论仍由仓库红线与 `LEGACY_TEAM_SESSION_EVENT_REJECTED` 机器强制独立支撑，不依赖层位。

其余条目（1.2–1.5、2.1–2.4、3.x、4.x、5.x）的否决依据均为 owner 裁决、带日期的 ADR 条款、合同常量或机器强制，未发现需要改判的条目。本文没有对未列出者逐条重判；若后续发现依赖载体等级的论证，按同一口径就地改正。

## 证据边界

以下断言本文**没有**核实到可下结论的程度，逐条列出原因与复核去处。

1. **`assurance` 的最终归属 UNRESOLVED**。设计要求侧在现行树上（D-05 三轴含 `assurance`：`docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:52-54`、D-08 枚举严格性 `:79`；正式 v4 ADR 的采纳条款：
`docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md:110`），代码侧也在现行树上（`packages/domain/blueprint/src/blueprint-v4.ts:123` 的两键闭合表、`:353-354` 的
`unknown-field` 路径），没有任何文件收回另一侧。三种解释是本文件的归并，不是任何文档的裁决。复核去处：D-05/D-08 与正式 v4 ADR 原文（见上）、
`packages/domain/blueprint/src/blueprint-v4.ts:57-131`，以及同期 effect-queue 轮的行为改动记录（`dev/agent-workflow/evidence/alpha5/` 下）。

2. **`{rules: []}` 在受治 realm 的真实运行行为未实测**。本文只引 ADR 与 spec 的条款（A1-4、§7.4.1），
   没有运行受治 realm 去观察"空信封下审批仍沿阶梯上行"。复核去处：`packages/runtime/test/a4p2-ceiling-reachability.test.ts`
   系列与 `packages/runtime` 的审批链测试。
3. **`packages/permission/**` 的 SPLIT 判定只有两侧证据**：20260829 开发计划文本（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:1055`、`:1061`、`:1180`）与
   `git ls-files` 命中 0。本文没有追溯 fork integration branch 上那三个子系统的实际内容，也没有核它们是否被
   legacy import 路径引用。复核去处：20260829 开发计划 §4.14 全文（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:1055-1069`）与 SPLIT 判决表行（同文件 `:1180`）。
4. **`policyStates` 白名单"冻结在 v1 视角"是推断不是观察**。可观察的事实是白名单不含 `teamRequirements` 与
   v2+ 新族（`packages/domain/blueprint/src/schema.ts:445-457`）；"是否有意如此"没有任何文档表态
    （本文件按推断记，无文档表态可引）。复核去处：Architecture §5.5 原文与
   `packages/domain/policy/` 的运行时视图。
5. **标记基线的数字本文一个都不复制**：唯一取值 = `node scripts/check-temporary-markers.mjs` 的 `DSH-MARKERS-VERDICT` 行（`files=` / `occurrences=`），`growth_waivers` 条数取 `dev/engineering/vocabulary-baseline.json` 中该数组的长度（现 17）；`docs/design/CANON.md:60` 该行本身即规定「本卷不复制会漂移的数字」。
   `dev/engineering/vocabulary-baseline.json`。复核去处：`pnpm check:markers` 的 verdict 行与基线文件本体。
6. **本文的"现行替代"指向同目录篇目**。篇名一律写成纯文本、不加 markdown 链接（链接只在目标确实存在时写，
   见 `docs/design/CANON.md:47-48`）；被取代的条目指向的是本篇之外的正文，指向本身不构成复核。
7. **本文没有覆盖的否决项**：`alpha5-sandbox-first` 阶段的工具采用矩阵里被排除的候选工具
   （`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md`）属"工具选型被排除"，不是设计被否决，
   按 CANON §6 的边界留给 `22-capabilities-and-tool-io.md`；同一规则在不同代文档里的重复表述（陈旧副本）也不是设计被
   否决，本文只登记有裁决动作的取代关系，不逐条收录重复文本。
8. **否决者的身份按文本自述判定**，没有做提交级溯源（例如"用户裁决"与"主 Agent 裁决"的区分只按
   `docs/ROUTER_RULES.md` §0 与 `AGENTS.md` 的表述）。复核去处：`dev/agent-workflow/SESSION_ROUTER_LOG.md`
   的对应轮次条目。


## 附录：补记的被否决备选（2026-12-10）

- **「最具体匹配者胜」被否决**。**被否决的形状**：同层内让最具体的规则覆盖更粗的规则（一条 exact `allow` 穿透一条 broad `deny`）。**否决理由**：它会在同一层内打出意外的空洞，使 exact allow 穿透 broad deny。**仍然现行的替代**：同层优先级冻结为 `deny > ask > allow > policy.default`（`24-blueprint-permission-computation.md:227`、`:446`），**没有**基于具体度的例外。**出处/依据**：`docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:511-521`、`:250`；`docs/plans/paused/permission-system-design-0.1.1-alpha.1.md:364`。此前本卷的否决清单缺这一条，使同层优先级看起来像随手定的。

- **`memberInstanceId` 宽的永久撤销墓碑被否决**。**被否决的形状**：以 `memberInstanceId` 为粒度写入永久墓碑来记「该成员已被撤销」。**否决理由**：它会挡住一个合法重建的代次取得授权，与「重建应当能取得」的生命周期臂冲突。**仍然现行的替代**：撤销键按**代次**记录，`revoke` 必须收到含 `teamId`、`memberInstanceId`、`instanceGeneration` 的可信身份。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:169-176`；裁决句与寿命规则见 `23-permission-layers.md` 的 2026-12-10 附录。

- **Team 自有的 Goal 工具适配器被否决**。**被否决的形状**：由 Team 侧实现一个 Goal 工具适配器来接管 goal 权威，或在 wire 上新增第二个 `source.kind` 类字段。**否定理由**：那等于把上游的权威规则搬进 Team，既不必要也会重造一条 wire 语义。**仍然现行的替代**：按投递路径归属权威（work/root-work = `kind:'user'`，机器路径 = `plugin:dsh-agent-team`），resume 仲裁向产出者询问、默认 fail-closed。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md:1048-1055`（#692）；当前裁决见 `27-execution-plane.md` 的 2026-12-10 附录。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 create token 不可持久化不得退化为来源证明

当前裁决：当一次 create 的令牌无法耐久保存时，不得把它降级为「来源证明」来承担操作身份；操作身份必须由可持久化的操作记录给出，非持久的 client 令牌不能冒充这一身份。

边界：四条反证同时写死——一次 create 至多关联一件创建期的初始工作；同一个令牌可以承载不同意图，故令牌本身不区分意图；网络重放与用户新操作必须可区分；冷重启后的接续必须可识别。任一条无法保证，该退让即不成立，操作身份、意图、阶段与对账四项必须由耐久事实承载。

出处：docs/plans/finished/DSH_Agent_Team_vNext_Team_Create_Minimal_Fix_Plan_20260905.md:955-962

被取代：无

覆盖：42#260

### G.2 跨 Team 的成员身份投影不得靠特判、临时复合键或事后过滤挽救

当前裁决：跨 Team 的成员身份投影只能按 Team 作用域取值，或以完整成员身份作键；三种替代形态一律否决——对 leader 实例单独加特判、把全局键临时拼成「根:实例」而后续折叠仍按实例标识查、以及让调用方在碰撞发生后自行过滤。

边界：若坚持保留宿主级共享投影，唯一合法形态是把键升级为完整成员身份并同步重构折叠逻辑；只改键不改折叠、或只加特判不升键，都判违规。理由写在碰撞形状上：两个 Team 的 leader 实例标识相同，一个常驻一个冷置，按实例标识查表必然互相覆盖。

出处：docs/plans/finished/PR35_second_followup_fix_guide.md:227-236

被取代：无

覆盖：56#56

### G.3 写者占用不以锁文件的存在为判据

当前裁决：删除会话写锁文件、或以锁文件存在与否判定写者占用，二者均被否决；写者归属是活跃写句柄的权威，占用只能按当时确实存在的活跃写句柄判定。

边界：锁文件是写者归属的副产物而不是它的来源。按「看到锁文件即认为被占用」判定，会在没有活跃句柄时误判占用、在有活跃句柄而锁文件缺失时放行第二个写者；删除锁文件则直接抹掉了唯一的辅助证据，同样无效且危险。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:2107-2109

被取代：无

覆盖：76#575

### G.4 写者被占后不得以等待重试代替归属证明

当前裁决：观察到写者被他人持有后以睡眠加重试反复试探的做法被否决；没有归属证明的等待会把真正的外部持有者当成暂态竞争。

边界：允许的重试只有一次性的一次，且必须先确认对应的外部激活已经回退、写者释放栅栏已确认放行；禁止睡眠加重试的循环。判据是「能否指出占用方是谁、以及它已被释放」，而不是「这次试探是否碰巧成功」。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:2111-2113、docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:2142

被取代：无

覆盖：76#577

### G.5 不得静默接管既有的普通 Agent

当前裁决：从宿主侧取出一个已存在的普通 Agent 并静默接管，被否决；接管方拿不到该会话的生命周期句柄，接管本身就破坏了生命周期归属。

边界：Team 只持有自己经创建或经受控复活得到的句柄，这是所有权边界。「这里已经有一个可用的 Agent」不构成可接管授权；反之，把复活失败静默降级成普通 Agent 同样越界。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:2115-2117

被取代：无

覆盖：76#579

### G.6 不得对普通 Agent 重跑完整初始化来取得工具与人格

当前裁决：对已存在的普通 Agent 再跑一遍完整初始化以补装工具与人格，被否决，即使工具与人格看起来能装上。

边界：四条理由同时成立——初始化执行方仍不持有该会话的句柄；普通会话控制器已经装有自己的模型选择；重复的模型与预设语义未被证明安全；归档、移出与关闭语义被破坏。替代路径是 Team 自有的受控复活，而不是在别人的会话上重跑初始化。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:2119-2126

被取代：无

覆盖：76#582

### G.7 蓝图文档版本只做精确成员检查

当前裁决：蓝图文档版本必须以整数书写，且只对已裁决版本集合做精确成员检查；版本接受区间、向旧版双写投影、日期或语义化版本号三种形状一律否决。

边界：区间接受会把后续字段漂移静默吸进当前解析器，等价于开放字段面；双写回旧版必然引入「哪些新字段可以丢弃」的隐式默认，并篡改旧版已绑定的生命周期语义；日期或语义化版本号破坏单调整数契约以及依赖它的哈希与存储假设。版本比较不做大于等于推断，字符串形式的版本号同样拒绝。

出处：docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:14-23

被取代：无

覆盖：121#6

### G.8 闭合字段表之外的未知键一律拒绝

当前裁决：每一 schema 层级的闭合字段表中不存在的键，一律按携带完整路径与被拒原因的 typed 拒绝处理；忽略未知字段、记录诊断后放行、把未知字段透传给运行时三种形态一律否决。

边界：忽略未知字段等于把拼写错误的治理意图静默丢弃，是最危险的静默扩权通道；诊断行不是拒绝，验收要求拒绝可机检，只写诊断会让拒绝位落空；透传把封闭面问题下推到执行层，等于制造第二套策略语言。拒绝与移除是两类不同的拒绝臂，不得互相顶替。

出处：docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:25-32

被取代：无

覆盖：121#10

### G.9 安全相关字段没有隐式默认

当前裁决：安全相关面不存在任何隐式默认值，所有「宽」取值必须逐字段显式书写；缺省即宽、缺省即最窄、缺失时交互式补全三种形态一律否决。

边界：缺省即宽把「作者忘了写」读成授权，不能以表面兼容旧文档为由移植；缺省即最窄看似安全，却让「作者忘了写」与「作者刻意锁死」在迁移审计面上不可区分，并给动态绑定制造隐式拒绝误报；交互式补全在配置期没有稳定的受信任主体可问，且与启动前的一次性授予语义混淆。结构上无法消解歧义的组合（给了读允许却没有给模式）按歧义拒绝，不按任一缺省展开。

出处：docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:34-41

被取代：无

覆盖：121#13

### G.10 工具绑定的作用域取成员与域层，不取宿主工具清单

当前裁决：工具绑定的作用域按冻结对象模型挂在蓝图的模板与域层，解析后于成员作用域生效；按宿主工具清单建全局表、复用 legacy 会话事件词汇命名、把内部契约类型名直接当作者面字段名三种形态一律否决。

边界：全局表把「宿主装了」当成「Team 治理对象」，与「可分派工具集合必须是受治集合的子集」冲突；复用 legacy 词汇踩的是仓库红线，不能以「只是命名」豁免；内部类型名直接当作者字段会让内部演进绑架 schema，作者面与内部面之间必须有一层稳定的具名映射表。绑定身份取成员作用域键与工具名，不新造第二套身份语言。

出处：docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:43-50

被取代：无

覆盖：121#16

### G.11 路径在校验层只校验形状，不做归一化

当前裁决：路径文法在 schema 校验层只做形状校验，不做任何字符串归一；解析期折叠或裁剪路径、在 schema 期把家目录前缀解析成具体路径两种形态一律否决。

边界：折叠或裁剪会让判权按作者的写法而不是实际对象进行，是已知的静默归一回归通道；在静态文档里解析家目录前缀把执行 Realm 的事实写进文档，而同一字符串在两个 Realm 上并不对应等价资源。合法首尾空格保留，家目录前缀由可信执行 Realm 解析，绝对路径是有意越界授权，任何 `..` 段一律拒绝。

出处：docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:85-91

被取代：无

覆盖：121#31

### G.12 声明的保证等级不参与授权求值

当前裁决：保证等级只能由运行时探测与证据推导，作者声明的等级零授权力，诊断永不参与授权求值。

边界：两种起评形态被否决——作者写「已强制」即按已强制起评，这是把声明当授信；执行后端二进制存在即按部分起评，这是把「装了这个程序」当成「能力已具备」。两者都绕过真实探测。缓存必须绑定实际环境版本与能力，环境变了就重新探测。

出处：docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md:93-99

被取代：无

覆盖：121#34

### G.13 不实现人工裁决通道不能作为长期方案保留

当前裁决：为守住既有远程契约而不实现人工裁决通道的备选被否决，理由不是协议成本而是闭合性——该形态让审批请求在领域上可产生、在产品上永远无法完成，产品能力与领域模型不闭合。

边界：若仍维持该形态，必须同时满足三条：界面明确显示当前版本不支持人工裁决；不允许生成永远无法完成的审批请求，或在请求准入时 typed 拒绝；文档明确记为能力延后。这三条只把它标成临时缺口，不使它成为长期方案。现行替代是允许一次明确版本化的远程命令面变更，且不改既有裁决角色集合、不允许客户端自报人类主体、不改既有控制的耐久语义。

出处：docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md:928-957

被取代：无

覆盖：217#281
