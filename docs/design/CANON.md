# CANON — 中心设计文档集契约（引用格式、术语正名、验收标准）

<!-- authority-basis: 2026-12-09 单一时间规则（last decision wins；owner 裁决，规则本身见 `AGENTS.md` §文档权威序） -->

> **本契约已于 2026-12-09 按 owner 裁决改写。** 旧文本按「载体等级」排序（四份 20260829 文档 = 语义唯一权威、`docs/design/` 不属于权威层），该排序已废止。现行规则只有一条：**同一主题以最晚出现的那一次决策为准**；`docs/design/` 是本仓唯一的权威设计集。旧序原文与"它错在哪"见 `00-authority-and-generations.md` §1.6。

本文件是 `docs/design/` 全集成文的共同契约，也是核对这批文档的判据。它固定：语言与禁止项、引用格式、
已核实数字基线、术语正名、代际与三层定位、权限分层骨架、文档边界矩阵、验收标准。

锚点一律相对仓库根（`packages/runtime/...`、`docs/plans/finished/...`）。行号以本卷当前所在提交为准：代码与 `docs/` 历史文档面按当前树回读（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径）
；两者不再声称相同，核对直接用工作树路径，不再用 `git show d3f5e9a47:<path>`；`docs/design/` 自身入库于该快照之后的 `aaff8cc49`，其互引行号只按本卷当前树复核。文件被设计文档
提到但仓库里不存在时（例如 `packages/permission/**`），写成纯文本路径、不带行号，并在同句说明它不存在。
本契约不含设计内容：设计在 00–41 各篇，本契约只规定它们怎么写、怎么核。

§2 的数字基线是全篇共用的唯一数字表；任何一篇与 §2 冲突即为缺陷。
成文期的勘测底稿不随本集交付，正文引用一律指向仓库内的第一手锚点（冻结文档、代码、提交、证据）。

---

## §0 语言与禁止项

1. 正文中文，标识符/路径/字段名/判词 token 保持原文（`permissionMutationEnvelope`、`DSH-CI-VERDICT`）。
2. 禁止任何关于"任务书/指令措辞"的元评论。禁止"用户说 X 但仓库是 Y""术语不一致""映射关系"这类段落。
   字段名以仓库真实名字为准，直接用。
3. 禁止空话开场（"本文旨在…""随着系统演进…"）、禁止总结性废话段、禁止"综上所述"。
   第一段直接写**范围**（本文覆盖什么）与**非范围**（本文不覆盖什么、去哪看），不超过 6 行。
4. 禁止编造。没有证据的句子要么删掉，要么显式标注：`【设计空白】`（设计文档没有规定）/
   `【实现空白】`（设计有、代码没有）/`【示例增补】`（算例里为演示而加、真实文档没有的内容）。
   前两者不可混写：设计空白不是缺陷，实现空白才是；`【示例增补】`须逐处打标、不替代前两者计数。
5. 禁止把设计沉默推断成规范。"代码这样做，所以设计如此"是禁止推理；代码只是证据。
6. 同一主题的两处**设计**结论不得并列保留：按 `AGENTS.md:27` 的「最晚决策胜」判定唯一当前裁决，
   判不了即登记 OPEN 并升级 owner（`AGENTS.md:45`）；结论写入 `04-decision-register.md` 对应行并给出取代记录，`03-rejected-designs.md` 只登记已否决方案。
7. 不写"未来计划""建议""下一步该做什么"。审计结论只描述**状态**（符合/不符/未接线/未设计）。
8. 禁止新造 stable id（`C-EB-xxxx`、`PD-NN`、`EB-ADR-xxxx`）。只能引用仓库里已存在的 id。
9. 禁止 markdown 表格里塞长段落；表格每格 ≤ 90 字，细节另起小节。
10. 每个文件结尾必须有 `## 证据边界` 一节：列出你**没能**核实的断言、原因、以及读者应当去哪里核。
    没有这一节视为未完成。

## §1 引用格式（强制）

- 代码/文档锚点写成 `路径:行号`，多行区间写 `路径:起-止`（例 `packages/domain/blueprint/src/schema.ts:95`、`:88-95`）；路径相对仓库根、无前导 `./`。
  行号必须是你**亲自读过**的那一行；写完必须回读核对，行号漂移 = 缺陷。
- 提交锚点：反引号包 9 位 sha，如 `d3f5e9a47`。
- 文件不存在但被设计文档提到：写成 `packages/permission/**`（不存在的路径，纯文本，不加行号），
  并在同句说明它**不存在**（这是审计事实，不是笔误）。
- 外部事实（upstream DSH 行为）：写明依据是 upstream 公开契约还是本仓库实测，二选一。
- **markdown 链接只有在目标确实存在时才可写**：`[x](../plans/active/…/file.md)`。
  无法确认存在就用纯文本 `docs/plans/...`，不要用链接。门禁 `checkLinks` 会因悬空链接判红。
- 每个小节至少 1 个锚点。纯粹的定义/原则小节可以只有 1 个（指向定义处）。

## §2 已核实数字基线（直接用这些数，不要用报告里的原始数）

| 事实 | 值 | 锚点 |
| --- | --- | --- |
| 合并门腿数 | 12 | `scripts/ci-pr-gate.mjs:167-180` |
| 产品腿（manifest 11 条 host-free） | 11 | `dev/ci/eb3-ci-manifest.json:595-607` |
| Team 工具总数 | 15（13 字面 + 2 生成） | `packages/tools/src/tools.ts:532-1341`、`:1516`、`:1526` |
| 蓝图文档版本 | 支持 3/4/5，退役 1/2 | `packages/domain/blueprint/src/schema.ts:95`、`:148-150` |
| 标记族/种类/控制数 | 8 / 3 / 10 | `docs/CONVENTIONS.md:31-41`、`scripts/check-temporary-markers.mjs:665-742` |
| 标记基线 | 由 `dev/engineering/vocabulary-baseline.json` 的逐文件计数承载；文件数 / 出现次数 / `growth_waivers` 条数随每次重生成变化 | `dev/engineering/vocabulary-baseline.json`；唯一取值 = `node scripts/check-temporary-markers.mjs` 的 `DSH-MARKERS-VERDICT` 行（`files=` / `occurrences=`），本卷不复制会漂移的数字 |
| 证据单文件上限 | 1 MiB | `scripts/eb3-evidence-guard.mjs:95` |
| 宿主 pin | `0.2.0-rc.2` @ `639ed01539` | `tests/paths.mjs:70-72` |
| 权限约束条目 | 104（48 全自动 / 8 部分 / 48 无自动判定） | `docs/design/10-constraints.md:25-36`（逐条锚点自同文件 `:209` 起） |
| 历史文档前缀 | 11（历史文档不参与链接检查） | `scripts/doc-checks.mjs:57-70`、`:73-75` |
| `packages/permission/**` | 不存在；必须 SPLIT，不得误当 Team 底座 | `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:1055`、`:1061` |
| 存储表 | 1 个 StorageDomain `team_domain`，10 张表，schema v2 | `packages/storage/schema/stores.ts:42`、`:61`、`:98` |
| 权威快照 | 6 份，当前指针 `as20261109r1` | `dev/engineering/current-authority.json` |

## §3 术语正名（写错即缺陷）

- 产品名 **Team mode**（不是 vNext）。`vNext` 只作为历史标签出现在带日期的考古句里。
- 对象模型：`TeamBlueprint` → `TeamSession` + `TeamDomain` → `MemberInstance`；字段名 `MemberInstance.id`
  （`memberId` 是被禁的旧词）。
- **信封（envelope）是三个互不相干的概念族，代码里有五个名字。永远不要把它们写成"同一族的改名"：**

| 概念族 | 代码名字 | 管什么 | 锚点 |
| --- | --- | --- | --- |
| 操作令牌族 | `teamEnvelope`、`memberEnvelopes` | 一次委派/请求携带的操作范围令牌 | 字段在顶层闭合表 `packages/domain/blueprint/src/schema.ts:241-257`（两名字在 `:250-251`） |
| 权限天花板族 | `permissionMutationEnvelope`、`teamHardEnvelope`（runtime 视图名 `AuthorityEnvelope`；authoring 校验名 `BlueprintAuthorityEnvelope`，同一套语法） | 权限可以被改到什么程度的上界 | 家族闭合集 `schema.ts:260-279`；"两份权威文档一套语法"的成对声明 `schema.ts:316-330` |
| I/O 天花板族 | `memberIoCeilings`（v4 引入） | 成员工具输入输出体量上界 | 不在 `schema.ts`：家族名与条目闭合形状在 `packages/domain/blueprint/src/blueprint-v4.ts:87`、`:90` |

  `schema.ts:260-270` 明写 "The two envelopes NEVER read each other"。唯一真实的改名：
  `teamHardDeny → teamHardEnvelope`；执行面三键 → 两轴；另有历史名 `mutationEnvelope`（alpha.1 的 Leader 治理天花板，`docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:170-180`）→ 现行字段 `permissionMutationEnvelope`，只作溯源、不再是可用名。除此之外没有改名关系。
- **两个平面必须并列写，永不合并**：
  - 审批平面：**没有匹配规则 = 不做任何收窄**（absence imposes no narrowing）；
  - 扩张平面：**没有匹配规则 = 没有扩张授权**（fail-closed）。
    `{rules: []}` 这个输入在两张平面上同时给出"零扩张 + 零收窄"，两句话都要留。
- 测试口语 C1/C2/C3 定义在 `docs/glossary.md:19`（`C-EB-0009`），写法定名在 `docs/terminology.md:17`；
  `docs/TEST_METHODS.md` 里**没有**这三个词。

## §4 代际与三层定位（描述性分组，不是权威等级）

设计文档按**时间**分组，不按权威等级分组。三层只回答"这份文件回答哪一类问题"，不产生优先级；优先级只有 §4.1 那一条。

1. **历史基线层（20260829）**：`docs/plans/finished/` 的四份 20260829 文档（Architecture / UI / Development Plan /
   Task Decomposition）。价值是记录当时的完整方案与被排除的选项；在它们各自被覆盖的论题上已由更晚的决策取代
   （`AGENTS.md:43`）。引用时必须标 superseded 并指向 `04-decision-register.md` 的对应行；**不得**再写成"语义唯一
   权威"或"冻结层在上"。
2. **阶段设计层**（按代累积，后一代不自动推翻前一代的未涉及条款）：pre-alpha3 / alpha2 能力补完 / alpha4 硬治理（spec +
   ADR + implementation plan）/ alpha5 沙箱优先（`docs/plans/memo/alpha5-sandbox-first-20261101/` 五份设计正本 +
   `docs/plans/active/alpha5-sandbox-first/` 18 份执行文件）/ alpha6。这一层是裁决最密集的来源：本集 20–30 的语义多数
   由它产生，再逐条登记进 `04-decision-register.md`。
3. **形状层**（字段与文件形状的现行说明）：`docs/BLUEPRINT-VERSIONS.md`、
   `.agents/skills/team-blueprint-authoring/SKILL.md`、`docs/trial/trial-team.v5.yaml`、
   `docs/blueprint-authoring.md`。

### §4.1 跨层冲突怎么判

只有一条规则：**同一主题以最晚出现的那一次决策为准**（`AGENTS.md:27`）。层只用来判断"该到哪里找"，不用来判断"谁赢"；
同日或日期不可判定时按 `AGENTS.md:33` 的载体兜底，仍判不了 = OPEN（`04-decision-register.md` §3）。完整程序见
`00-authority-and-generations.md` §2。

### §4.2 每个引用必须同时带"哪一代"与"哪一天"

alpha.4 spec 写于 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3]` 时；今天支持 3/4/5。
**因此不存在任何一份旧文档同时覆盖"字段"与"语义"**——把两者放进同一篇，是本卷（`docs/design/`）成文的起点。
形状嵌套关系 v5 ⊃ v4 ⊃ v3 成立，但**每一代的表是各自闭合的**：v5 的字段集不等于 v4 的超集语义。

引用一层里的结论时，只答"哪一代"或只答"哪一天"都不是可核对的引用。

## §5 权限分层骨架（23/24/25 三篇必须共用这套层名，不得自创）

- **L0 租户硬界**：`teamHardEnvelope` 承载的硬上界（runtime 侧），authoring 侧同名语法
  `BlueprintAuthorityEnvelope` 做加载期校验。越过 L0 的任何路径都是拒绝，且不可由蓝图扩大。
- **L1 蓝图声明权限**：`capabilities.permissions`（allow/ask/deny 三车道、exact/subtree/any 资源、
  shell 类规则）。`permissions.default` 拒绝 `'allow'`（`validate.ts:1082`，"no silent privilege expansion"）。
- **L2 运行时耐久变更**：`permission_overlays` 表（`packages/storage/schema/stores.ts:92`，注意 `packages/storage/` 下**没有** `src/` 这一层）承载
  deny-only 覆盖；`team_grant_permission` / `team_revoke_permission` 两个生成工具是唯一写入口。
  overlay 的**语义**是 deny-only：能表达 allow/ask 的只有 L1 的编译结果，这是设计选择不是缺陷；但**语义不是存储形状**——effect 列词汇是三值、写入工具的规则也接受三值（`packages/storage/schema/permission-overlay.ts:127`、`packages/tools/src/tools.ts:1540`），放宽由 L0 的扩张平面在**写入路径**上拦截，把语法当语义会推出"存了 allow 的行不可能存在"的错论（详见 `docs/design/23-permission-layers.md` §4.3）。
- **L3 单次调用判定**：`admit()`（`packages/runtime/src/plugin/vnext/admission.ts:436`）按
  deny → ask → allow 顺序匹配（`packages/domain/blueprint/src/path-rules.ts` 的
  `matchLocator()`，序言 `:132-140`、函数 `:141-147`，无匹配 = deny；注意 `plugin/vnext/path-rules.ts` 不存在），
  之后才叠加 L2 的耐久 deny。返回 `Admission`（`admission.ts:316-319`）。
- **L4 执行面**：`memberIoCeilings` 与 assurance 轴（sandbox / OS 两条真实执行路径）。
  L4 的合法性表与 L3 是两张不同的表。

三篇的分工：`23` 写**层级模型本身**（每层的承载者、能表达什么、谁写、谁读、层的边界）；
`24` 写**蓝图权限如何被计算**（加载期从 L0/L1 到有效天花板的完整算式，含每一步"这一步能不能扩大"的裁决）；
`25` 写**单次工具调用的权限如何计算**（L3 判定 + L2 覆写 + 效果合法性，逐分支给判定式）。

## §6 文档边界矩阵（越界即缺陷）

| 文件 | 唯一职责 | 不要写 |
| --- | --- | --- |
| `README.md` | 读法、目录、权威序指针、每篇一句话 | 任何设计内容 |
| `00-authority-and-generations.md` | 单一时间规则与五条判定细节、冲突处理程序、代际三层、六字段指针机制、只追加边界、各篇职责 | 逐主题裁决（那是 04）、逐篇摘要（那是 02） |
| `01-design-history.md` | 设计主线四阶段与每次转折的原因 | 代码状态 |
| `02-design-inventory.md` | 现存设计文档总目录：逐文件登记职责/状态/被谁取代 | 历史叙述 |
| `03-rejected-designs.md` | 否决/撤回/取代清单及否决理由 | 现行设计 |
| `04-decision-register.md` | 逐主题（T1–T15）台账：当前裁决 + 出处 + 被取代历史版本；OPEN 清单；覆盖缺口 | 机制说明（那是 00）、实现状态（那是 40/41） |
| `06-core-design-specification.md` | 产品形态与功能描述的唯一权威（A–E 五节规范句，owner 原文逐字）；效力声明与「冲突以本篇为准」 | 机制、算式、实现状态、字号/布局（那些是 20–30、40/41）；修订史与冲突清单（那是 `dev/engineering/core-spec-control.md`） |
| `05-product-definition.md` | 产品定义：定位、十六项不做清单、所有权边界、三类角色、入口与 Team Tab 五区、一次完整旅程、四承诺、能力面与刷新模型、代际，以及 §10 的 28 条产品面逐项承诺（机制归属留给 20–30） | 机制细节（那是 20–30）、实现状态（那是 40/41）、阶段事实（那是 `STATUS.md` 与指针） |
| `10-constraints.md` | 104 条约束全量 + 无自动判定的 48 条清单 | 门禁机制细节（那是 11） |
| `11-gate-and-verdict-law.md` | 12 腿、verdict 语言、waiver、证据界、验收等级 | 单条产品约束正文 |
| `12-delivery-and-release.md` | 交付与发布：分支与 tag 纪律、候选冻结、trial/release 两线、支持宿主声明面、提升环 | 门禁腿（那是 11）、宿主 seam（那是 30） |
| `20-object-model.md` | 四个概念（TeamBlueprint/TeamSession/TeamDomain/MemberInstance）与不变量 | 蓝图字段表 |
| `21-blueprint-language.md` | v3/v4/v5 全部字段、闭合表、解析分派、禁则 | 权限语义（引 23-25） |
| `22-capabilities-and-tool-io.md` | capabilities、15 个工具、工具 IO 上界与 spill | 调用判定 |
| `23-permission-layers.md` | L0–L4 层级模型 | 具体算式（那是 24/25） |
| `24-blueprint-permission-computation.md` | 加载期有效天花板算式 | 单次调用 |
| `25-single-call-permission.md` | 单次调用判定式 | 加载期 |
| `26-lifecycle-and-control.md` | 成员/工作单元生命周期、控制请求、审批面 | 权限判定 |
| `27-execution-plane.md` | 两条执行路径、sandbox/OS、assurance | 权限层级 |
| `28-persistence-and-authority.md` | 存储域/表/日志/世代/权威快照 | 对象语义 |
| `29-remote-and-ui.md` | remote 面、UI 面、身份呈现 | 执行面 |
| `30-host-seams.md` | upstream 公开 seam、R1–R3 的落地链路、fork 登记、阻塞判据 | 产品行为 |
| `31-v040-rebuild.md` | 重构线产品边界、授权、执行、持久化与支持条件 | 现有版本的实现审计 |
| `32-v040-experience.md` | 新版用户操作和可见结果 | 内部实现与工程排程 |
| `40-implementation-status.md` | 逐条"设计声称 vs 代码实际"状态表 | 差异归因 |
| `41-audit-findings.md` | 差异归类、最危险项、未接线清单 | 逐条表（那是 40） |

## §7 文档集验收标准（逐条自检清单）

1. 每条事实断言有锚点；锚点行号回读过。机器面 = `node scripts/verify-design-anchors.mjs`（`docs:check` 第六腿）：文件不存在 / 行号越界 / 区间倒置三类判红，指向空行、只覆盖标题等七类只告警（边界见脚本头部与 §8）。它只证明引用不悬空，不证明那一行支持那句话——"回读过"仍是人的义务。
2. 没有 `memberId`、没有"vNext 是产品名"、没有把三个信封族混写、没有把两个平面合并成一句。
3. 没有编造的数字。引用 §2 的数字与锚点。
4. 没有关于任务书措辞的元评论、没有建议/计划/下一步。
5. `## 证据边界` 存在且具体（不是"可能存在偏差"）。
6. 取证型正文限定为 00–05、10–12、20–30、40–41。每篇至少 350 行且没有注水段落，每 100 行至少覆盖 3 个不同源文件的锚点。06 沿用核心规范体例。
7. 没有 markdown 链接指向未确认存在的文件。
8. 没有裸标记词出现在标题、路径、标识符位置（标记家族清单与豁免规则见 `docs/CONVENTIONS.md:31-41`）；
   若必须提到族名，同一行带 ISO 日期（如 `2026-12-08: …`）。
9. 每篇篇首标明自己承载哪些登记行（`04-decision-register.md` 的 `T<n> #<m>` 形式）；不承载任何登记行的篇必须写明原因。
   2026-12-09（第 228–229 轮）起 21 篇正文全部落地：第 229 轮 16 篇逐主题列出 id（合计 168 格 = 146 格 + `12-delivery-and-release.md` 的 T10 全 22 条；其中 146 格 = 144 条不同 id + 2 条双承载），`01`/`02`/`03`/`41` 四篇写成显式否定式并给原因；第 230 轮把 50 条原本「无承载篇」的裁决行写进 14 篇正文后，清单同步为 **18 篇列 id 合计 218 格**（`01` 转为承载 T7 #13 一条，`02` 承载 13 条），只剩 `03`/`41` 两篇是否定式，本卷（`04`）自述为登记行本体；句式固定两种——`> 本篇承载 …` 与 `> 本篇不承载 …（原因）`；新增或改写登记行时必须同步改篇首清单（见 `04-decision-register.md` §7 规则 4）。**2026-12-09（第 231 轮）起该条由机器判定，不再靠肉眼**：`node scripts/docs-probe.mjs` 的 `design-banners` 规则（实现 `scripts/doc-checks.mjs` 的 `checkDesignBanners()`）按 `04-decision-register.md` 的登记行逐篇核对篇首清单，八条判据全部 blocking（`BANNER_` 前缀已进 `BLOCKING_PREFIXES`）——篇首没有清单 `BANNER_MISSING`；句式不属上述两种 `BANNER_FORM`；`不承载` 未给原因 `BANNER_REASON_MISSING`；`04` 自称承载 `BANNER_SELF_CARRIER`；只写篇名没有任何 id `BANNER_NO_IDS`；没有 `的 N 条当前裁决` 计数 `BANNER_NO_COUNT`；计数与实际 id 不符 `BANNER_COUNT_MISMATCH`；引用不存在的登记行 `BANNER_UNKNOWN_ROW`。登记行**没有任何篇承载**只出 advisory `BANNER_UNCOVERED` 逐个列出，不上红：「某行暂时没篇写」是编辑缺口，「篇首写错」是关于权威的假陈述，两者不得混为一谈。2026-12-09 第 233 轮（`05-product-definition.md` 落地 `T13` 全 12 条后）：**22 篇 / 248 行 / 已被篇首承载 228 行 / 未承载 20 行 / 篇首缺陷 0**（第 231 轮的同口径读数是 21 篇 / 232 行 / 216 / 16，差异来自新增一篇与新增登记行）。2026-12-09 第 234 轮（把 5 篇的篇首清单与正文里**本已存在**的承载对齐——`00` +2、`02` +3、`11` +5、`22` +1——并给 `T6 #7` 补出真正载体 `12-delivery-and-release.md:121` 后）：**22 篇 / 252 行 / 已被篇首承载 247 行 / 未承载 5 行 / 篇首缺陷 0**。与第 233 轮的差别来自两处：台账在第 231–232 轮新增了 4 行（`T1 #16`、`T1 #17`、`T3 #26`、`T5 #19`），以及上述 11 格清单同步。未承载的 5 行各有裁定，不是编辑缺口——`T3 #21` 是未合并 PoC（`26` §6.6 只作候选实现登记），`T7 #14`、`T11 #11 / #27 / #29` 按 §7 第 7 项判为不属设计集（正本 `dev/engineering/register-coverage-routing.md`）。

## §8 文档集形态

- 编号 00–41 共 25 篇正文（00–06 / 10–12 / 20–32 / 40–41）；加 `README.md` 与本契约（`CANON.md`，不自计为篇）共 27 个文件。逐篇职责见 §6 的边界矩阵，`README.md` 是索引与读法，不含设计内容。
- 25 篇正文与 `README.md` 都以"范围/非范围"开头、以 `## 证据边界` 收尾（04 台账里有、正文各节无处安放的跨节裁决，允许放在其后的 `## 附录：自查补入的裁决（2026-12-09）` 节，该节按台账逐条给裁决句与出处，不新开正文节）；本契约是判据而非正文，以 §7 自检清单与 §8 形态条款自约束，不设 `## 证据边界`。**`06` 是 owner 规范性文本，形态条款对它只适用"范围/非范围 + 证据边界 + 篇首承载清单"三项，不适用 §7 第 6 项的行数与锚点密度**——它没有代码锚点，因为 A–E 定义的是产品语义而非实现事实；给它硬配锚点会把"谁说的"与"代码现在怎样"混成一句。它的字节记账与冲突处置在 `dev/engineering/core-spec-control.md`，不在本篇。`【设计空白】`/`【实现空白】`/`【示例增补】` 逐处打标。
- 2026-12-18 的重构文档决定（#919 第三轮复核，适用范围见 T15）。仅 `31`、`32` 属于重构目标规范，按 `06` 的规范文本形式验收，不用实现取证的行数要求填充用户旅程。每篇必须有范围、非范围、可追溯的登记行、可观察结果与证据边界。涉及现有实现的陈述仍逐项给出处。实现结论只在 40/41 或注明环境和基线的证据中验收。其余篇的 §7 要求不变。新增篇不能自行援引该例外。
- 锚点只写仓库根相对路径加行号；不写绝对路径，不写指向未确认存在目标的 markdown 链接。
- 行号以本卷当前所在提交为准；代码与脚本面按当前树回读；编纂起点快照 `d3f5e9a47` 之后代码面已移动 89 个非 `docs/` 路径（至少 `scripts/eb3-evidence-guard.mjs` 220→284 行、`dev/engineering/vocabulary-baseline.json` 已重生成、`tests/paths.mjs`、`packages/runtime/team-services/src/subprocess.ts`、`packages/contracts/src/index.ts`），因此跨分支复核读工作树，不再用 `git show d3f5e9a47:<path>`。`AGENTS.md` 的行号按 PR #892（权威序改写）之后的树计：权威序段位于 `:25-47`；`:51-54` 的「文档标准」节落地后，该节之后的引用按当前树计（目录表 `:59-75`、红线 `:79-81`）。
- 本契约不生产设计裁决，只规定各篇怎么写、怎么核；权威规则本身在 `AGENTS.md` §文档权威序，本契约只镜像它并指向它。
- 数字只认 §2；历史轮次、试验标记等考古陈述必须同句带 ISO 日期（如 `2026-12-08: …`）。
- 勘测底稿不随集交付。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 引用 Preview 证据的五条硬约束

引用 2026-11-16 那次 Alpha.5 Preview 的判定与测量作为证据时，必须五条齐备：给出测量基线 commit、交付 tarball 的 sha256 与预设 id `a5sf-governed-member`；Stop 陈述带“durable `pause` 被 ACK 之后不再有 continuation”的限定；工具数写 34（产品）/ 36（含仪器）双数；归因写三种机制并存的整句；能力陈述点明证据所在的安装形态；缺任一条即不合格引用，不得以“Preview 可跑”“Preview 有 36 个工具”“每次调用都可归因”这类省略句替代。

五条的判据分别是：commit 与 tarball sha 必须成对指到同一次交付，同版本存在两个 tarball 读数（`bea32690ba57661f4a940b3f2f3efa71e9789818c64bbad7520db4df290ce366`，4 208 998 字节；`61fd2e48d4d78593d2d8cd16efe8c737f50d794d80d4a93b96dd8d695169efb4`，4 210 077 字节），不得只写“Preview 的 tarball”或把两个读数混用；Stop 只承诺 ACK 之后不再开始新一轮、不再发起新的模型请求，不承诺点击后立刻停止，点击到 ACK 之间的毫秒级窗口里已开始的调用不构成违约；工具数必须同时写 34 与 36，其中 2 个是 WorldFactory harness 注入的测试仪器（`u5_canary`、`u6fs_probe`），不是产品工具；归因必须逐字使用“Preview 提供的是可归因的 guard fact / typed deny，覆盖受治的 I/O 调用；`team_*` 控制工具沿用既有的 TeamDomain / envelope 审计；Goal 三件套走上游 Goal 状态服务。这是三种不同的机制，不是一种。”，不得截断成“每次调用都可归因”，也不得合并成“统一审计面”；“能跑”必须点明是 WorldFactory harness 形态还是普通安装（`dsh plugin add` + `dsh web`）形态，两种形态的读数不互相替代。

边界：0.1.6 起对外范围以 Release Notes 的 0.1.6 表述为准时，被其收窄或替换的约束在该范围内失效，归因整句与 Stop 限定语不在替换范围内、继续有效。

出处：docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:245-251，docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:18-22，docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:157-166，docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:203-210，docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:217-229，docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md:255-267

被取代：第 5 条原句“普通安装见 PD-36、当前只有 WorldFactory harness 形态有 live 证据”已由同文件 §2.3.1 的 PD-37 读数取代：普通安装（`dsh plugin add` + `dsh web`）的工具执行自该 lane 起可用（2026-11-09 两轮实测：fetch / fs / goal ≥2 轮 / Stop）。

覆盖：9#62
