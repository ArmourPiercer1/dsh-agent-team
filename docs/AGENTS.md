# AGENTS.md — 文档标准

本文件定义文档结构、Markdown 分层、写作规则与 `verify-doc-budgets` 上限，是本仓文档管理体系的唯一标准正文；迁移进度、DSH↔本仓的逐项对照与各层落地顺序记在 `docs/plans/active/docs-reconstruction/`，不写在这里。设计裁决的引用格式（`path:line`、轮次、PR）与设计集自身的验收判据见 `docs/design/CANON.md`。

## 文档结构

以下规则约束人读文档；`.agents/notes/**` 不受其结构约束。postmortem 是事件作用域的 reference：时间线记录证据，不是教学序列。文档的**主题与树中位置**决定取景：只按合适深度写自己的主题，对直接子层只写用途与高层行为，更低层链接到拥有它的子文档；文档类型不放大取景，reference 只对自己的主题穷尽。测试机制、fixture、harness 放在拥有它的最低层。

每篇在册文档必须归类为 **tutorial** 或 **reference**。tutorial 沿有序路径走到结果，每步只引入该步需要的概念；reference 界定查找范围与当前行为，没有教学顺序。两者的实质内容分开写；任一侧篇幅很小就在小节标题上标明。写 tutorial 前先判定读者起点与每个概念的难度级别，前置概念先行、难度递进、用不上的高级内容后移。

写作顺序：定位文档 → 定允许的细节深度 → 选 tutorial 或 reference → 排概念顺序 → 把子层细节移出去 → 把低层解释换成指向拥有者的链接。

## 分层归属：一个事实只有一个家

每个事实只有一个家 —— 负责它的那一层；其它地方一律链接过去。

| 层 | 职责 | 不属于这里 |
| --- | --- | --- |
| 根 `AGENTS.md` | 常设命令：每个会话都必须进上下文的规则，一条一到三行，链接到它的家 | 故事、完整示例、情境化流程、从被链接处复述的内容 |
| 子树 `AGENTS.md`（`docs/`、`.agents/notes/`） | 只属于该子树的命令 | 根文件已承载的全仓规则 |
| `docs/architecture.md` | 有序地图：包组合、运行生命周期、宿主 seam、扩展点；改 `packages/` 前先读 | 类型定义（→ subsystems）、包级细节（→ 包 README）、决策理由（→ notes）、实现状态标注 |
| `docs/subsystems/` | 一子系统一页 reference：类型定义、语义、生成的 Cordis API | 行为叙述（→ `docs/architecture.md`） |
| `docs/design/` | **唯一权威设计集**：产品行为／架构／UI／约束的裁决，每主题给「当前裁决 + 出处 + 被取代的历史版本」 | 落地步骤（→ `docs/plans/active/`）、实现进度 |
| `.agents/notes/` | 活的决策记录：为什么、放弃了什么、必须验什么；`implemented/` 用现在时写已发货的现实 | 迁移计划、验收清单、已发货后仍在"应该…"的规格语；`archived/` 是冻结历史，从不具当期权威 |
| `docs/correspondence/` | 原始设计文档（2026-12-01 之前）到中心文档的段落级对应性台账：覆盖范围、状态闭集（A／B／G／OPEN／OUT-OF-SCOPE／RETRACTED／N-A-PROCESS／MISSING）判据、取代链与证据边界 | 新的设计裁决（→ `docs/design/`）；改写历史文档正文 |
| `docs/defensive-patterns/` | 评审中强制执行的规则，按产物分页：一个通用缺陷类页 + 各域页 | 类型定义与语义（→ subsystems）、决策理由（→ notes） |
| `docs/postmortem/` | 事故故事——唯一允许战争叙事的层 | — |
| `docs/persistence-changes/` | 类型变更确认、发布间比较、历史格式 schema | 纯行为变更；当前运行期契约 |
| `docs/cookbook/` | 带编号验证步骤的操作指南 | 设计理由（→ 该指南链接的决策记录） |
| `docs/user/` | 面向产品的使用指南（双语对） | 生成的参考表、贡献者流程、决策史 |
| `docs/upgrade-guide/` | 版本间升级步骤与破坏性变更清单 | 发布裁决（→ `docs/design/`） |
| `docs/i18n/` | 双语对契约：配对范围、结构镜像、术语表、记录格式 | 产品内容本身 |
| `docs/plans/` | 执行层：`active/` 受设计集约束，`finished/` `memo/` `paused/` `issue-fix/` `third-party/` 是只追加的历史与证据 | 设计裁决（→ `docs/design/`）；改写已归档正文 |
| `docs/ROUTER_RULES.md` / `docs/TEST_METHODS.md` | 执行协议 / 测试基础设施约束 | 产品行为裁决（→ `docs/design/`） |
| 包 README | 包契约：配置、语义、限制、扩展点 | JSDoc 复述、别的包的事 |
| Skills（`.agents/skills/`） | 可复用工作流与专门的判断标准 | 产品与运行期契约（→ 文档或源码） |

放置：缺陷 → postmortem；理由 → notes；流程 → cookbook；类型定义 → subsystems；包契约 → README；常设命令 → 根 `AGENTS.md` 并附理由链接；评审强制规则 → defensive-patterns；产品行为裁决 → `docs/design/`。

## 写作规则

- **只写当前状态。** 历史留在 commit、PR、决策记录、postmortem 或限定范围的历史记录里。其它正文写活着的机制的名字，不写"曾经／将来改成"。版本号、SHA、日期只在版本专属契约、示例或证据里保留。
- **一个段落一个物理行**（`verify-md-wrap`）：显示交给编辑器软换行，文件里不存换行。代码块、表格、列表结构保持原格式，代码注释仍受 linter 列宽限制。
- **围栏 `ts` 块必须能编译**；逐字粘贴的类型声明与它的原 JSDoc 用 ` ```ts type-equiv `，剥掉函数体的公开类声明用 ` ```ts public-api `，两者都登记进清单，任何一侧都不许漂移。
- **文档化的类型改动，其拥有页在同一次变更里更新**：`verify-type-equiv` 只能抓到漂移的粘贴，抓不到从未写过的新类型。
- **双语对同改**：`docs/user/**` 与 `docs/architecture.md` 是双语范围，中文为正文，英文走 `foo.en.md`，配对记录 `foo.i18n.yaml` 由 `verify-translation-pairing --write` 重录；改一侧必须同改另一侧并重录，契约见 `docs/i18n/README.md`。
- **注释与 JSDoc 写完整契约，不写推理过程。** 保留行为、失败、时机、所有权、模态、例外、后果与非显然的取向；删掉叙述、测试走查、评审分析与代码复述。本地的契约留在本地，理由给链接。
- **直接写**：点名主体与事实，`seam` 只指已定义的能力；写清确切的检查、类型、API、操作或行为，不用"门禁""词汇""面"这类比喻替代。

## 词数预算

`scripts/doc-budgets.manifest.json` 设定常驻文档的上限；`pnpm run verify-doc-budgets` 拒绝超额与缺失文件。

门禁红了按序处理：**移走**属于别层的内容，必要时留一行链接；**压缩**属于本层但可更短的内容；**提高**上限只在字数确实需要时，并在 PR 里交代清单 diff 的理由 —— 上限过低是预算 bug。

上限是护栏，不是压缩目标。等于或低于目标时至少留 5% 余量；高于目标时冻结上限，直到移走或压缩把它带回目标以内。只有在文档仍有空间时才下调上限。目标值：根 `AGENTS.md` ≤ 900（根拆分前冻结在当前实测值，只降不升）；`docs/architecture.md` ≤ 2200；本文 ≤ 1600；子树 `AGENTS.md` ≤ 600；`docs/user/index.md` ≤ 700。未进清单的层由评审把关。

## 反垃圾清单

任何文档都要按这份单子抓：

- **重复规则**：搜一句有辨识度的话，留一个家，其余改链接。
- **历史出现在不被允许的层**：写当前事实，链接历史的拥有者。
- **正文或图里的实现状态标注**（"已实现！""将来：…"）：状态会腐烂，树结构与包清单承载它。
- **手抄目录**：源码或生成器已是权威时手写测试、包、状态清单。
- **推理转写**：逐步实现叙述、显然分支的证明、测试走查、被否掉的局部备选；留结论与耐久理由，删推导路径。
- **理由在兄弟方法旁重复**，而非在拥有该能力的页上写一次。
- **段落墙**：一段塞进多条规则和括号补充；拆开或降细节到它的家。
- **强调通胀**：满屏粗体、大写、"关键的是"，等于没有重点；强调只留给改变行为的那一句。
- **`implemented/` 里的规格语**："应该"、迁移计划、验收清单；已实现的决策记录按现在时写它是什么。

## 仓库引用

当前文件用相对 Markdown 链接，历史引用用 tag 或 PR 号；`verify-md-links` 检查本地目标。引用 commit 只用十进制纯数字 token：含十六进制字母的标识与外域 URL 在维护文件里一律拒绝，十进制也不会与普通数字相撞。

机器面汇总在 `pnpm run docs:check`：`verify-md-wrap`（段落换行）、`verify-md-links`（相对链接）、`verify-doc-refs`（源码注释引用的文档路径必须存在）、`verify-design-anchors`（`docs/design/` 里每个 `path:line` 引用的文件存在、行号在文件内、区间不倒置）、`verify-doc-budgets`（本文件的上限）、`verify-translation-pairing`（双语结构镜像）。扫描范围唯一来源 = `scripts/doc-standard.scope.json`，其中 `legacy` 列出尚未迁入分层目录的语料；把一份文件从 `legacy` 挪进 `include` 就是一次迁移。
