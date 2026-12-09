# 66 条无承载裁决行的归卷路由（2026-12-09，第 229 轮）

**这份文件是什么**：`docs/design/04-decision-register.md` §6 第 7 项登记了「232 条当前裁决里有 66 条没有任何一篇 `docs/design/` 正文承载」。本文件把这 66 条逐行分诊：能落到既有篇的给出篇名、节标题与行号；属执行纪律而非设计裁决的给出正主与越界后果；判不了的升级 owner。它是**工作清单**，不是裁决：任何一行的结论与 `04` §2 冲突时以 `04` §2 为准，本文件不许被引用为某个设计问题的答案。

**它为什么不在 `docs/design/` 里**：设计集那 21 篇的每一格表格受 `CANON.md` §1 第 9 项约束（≤ 90 字），而路由依据需要写清楚「该卷哪个节已有同一机制」。这张表是施工图，不是设计正文。

**口径**：行集合取自 `.artifacts/authority-set-v2/banners-228.md` §17 的 66 条（另 22 条 T10 已由 `12` 承载，不在此表）。本文件只做路由，不改写任何裁决、不新增裁决；裁决内容一律照 `docs/design/04-decision-register.md` 的原文压缩。行号基准 = 当前 `master`（2026-12-09 工作树），节标题逐字照抄各卷。

**字数口径**：「当前裁决」列按汉字计（反引号内的仓库标识符、码名、路径不计数，因为本仓术语不得翻译／改写，强制翻译会改语义）；实测最长 31 汉字，全表均在 45 字以内。

**判定方法**：先在 20–30 与 00–12 里按 `CANON.md` §6 的「唯一职责／不要写」逐卷核对职责面，再对每条的关键 token 做 `grep -rn` 复核；「全卷零命中」均指除 `04` 之外的 `docs/design/` 各卷。凡判「现有节可收」必给出节标题与 `:line`；凡判「不进任何卷」必在第 3 节给出正主与越界后果。

## 1. 逐行路由表

| id | 当前裁决（压缩成一句陈述句，≤45 字，不得改写语义） | 建议归属卷 | 落点 | 置信度 | 判断依据 / 判不了的理由 |
| --- | --- | --- | --- | --- | --- |
| T1 #6 | 不得 import 旧 `@deepseek-ai/dsh-team*` 包，也不得复制 legacy `packages/team` 源码 | 02-design-inventory.md | §12 已不存在或已退役的路径（:340，`legacy packages/team` 行 :353） | 高 | 该卷 §12 已有一行专记该禁令，:305 原文引 `AGENTS.md:71`「禁止把它的源码复制进来」，只需补 import 一句。 |
| T1 #7 | legacy 的 7 条全局假设 G1–G7 不得带入 v-next 世代 | 20-object-model.md | §6 与 legacy 词汇的边界（:325） | 中 | 20 §6 只覆盖其中 G3 一句（成员≠continuable subagent），「G1–G7」清单在 20–30 全卷零命中，需在该节补一句。 |
| T1 #8 | 进程内 registry/activation/pending/progress Map 只能作 cache，且必须声明 cold-safe 重建 | 28-persistence-and-authority.md | 需新增节：§5.6 进程内缓存与 cold-safe 重建 | 中 | 28 §5 只讲 §5.4 一处缓存（:383-391，权限 overlay 按代失效），`cold` 全卷零命中，现有的节无一装得下「进程内 Map 只是缓存」。 |
| T1 #9 | B 级（REWRITE）复用必须先写 v-next 目标类型再落地，绝不反向 | 20-object-model.md | §6 与 legacy 词汇的边界（:325） | 中 | 20 §6 开篇即「语义取代＋机器拒收的双线，不是命名迁移」，复用顺序属同一边界；但「B 级 REWRITE」字样在 20–30 零命中，需在该节加一段。 |
| T1 #10 | legacy `TeamTasks` 看板不是任务 DAG 权威，v-next 命名为 Activity | 20-object-model.md | §6 与 legacy 词汇的边界（:325） | 中 | 20 §6 是 legacy→现行词汇对照的唯一一节；`TeamTasks` 在 20–30 全卷零命中，落点需在该节补一行对照。 |
| T1 #11 | 既有 legacy Team Session 只读，可读原生 Chat/Trajectory，禁止自动就地迁移 | 20-object-model.md | §6 与 legacy 词汇的边界（:325） | 中 | 20 §6 已裁 legacy SessionEvent 不是权威（:321 起），「历史 Session 只读」是同一边界的延伸；该句本身在 20–30 零命中。 |
| T1 #13 | `context` 默认 persistent，同一 instance 继续同一 child Session；`fresh_per_delegation` 是实例创建策略 | 26-lifecycle-and-control.md | §3 同步与异步委派（:101） | 中 | 26 §3 专讲委派的会话归属；`fresh_per_delegation` 在 20–30 全卷零命中，需在该节把「实例创建策略」与「上下文切换」分开写。 |
| T1 #14 | contracts v1 语义已冻结，变更须走 v2＋新 `schemaVersion`＋显式授权＋主代理批准 | 00-authority-and-generations.md | 需新增节：§5.6 contracts v1 冻结与 v2 变更程序 | 中 | 00 §5 的唯一职责就是「冻结与只追加边界」（:271，CANON §6 00 行），但 §5.1–§5.5（:275/:281/:289/:295/:303）逐条只覆盖五个文档目录，`contracts` 在 00 全卷零命中，v2 变更程序无处可挂。 |
| T2 #3 | `docs/BLUEPRINT-VERSIONS.md` 是唯一版本表，别处出现第二张表即缺陷 | 02-design-inventory.md | §6 蓝图语法族：版本法、编写环路、随包预设（:158；:162） | 高 | 02 §6 的 :158 已逐字写「别的表都是缺陷」，并把该文件定为版本问题的单点出处，本条已被收编。 |
| T2 #7 | v5 缺 `reviewRouting` 按准入码拒绝，受治 trial 蓝图必须 v5 且 `enabled: true` | 21-blueprint-language.md | §2.11 `reviewRouting`（v5 唯一新增族）（:153） | 中 | 21 §2.11 是该字段的唯一节，但它写「缺整个块才是关」，与「受治 trial 缺块即 `ADMISSION_*` 拒绝」是两个层面，需在同节划清。 |
| T2 #10 | 蓝图身份 = `blueprintId`＋`revision`＋`contentHash`；路径/workspace/cwd/displayName 都不是身份 | 20-object-model.md | §2.1 蓝图身份是一个三元组，`contentHash` 是派生量（:83） | 高 | 20 §2.1 标题即本条断言，同节已把三类非身份字段排除。 |
| T2 #11 | 「冻结」指蓝图文档在运行时是权威，不是 OS 只读位；要改就出新 revision | 21-blueprint-language.md | §4.5 `contentHash` 绑定的后果（:289） | 中 | 21 §4.5 讲 contentHash 绑定的后果，「冻结＝运行时权威、改就出新 revision」是其直接推论；`冻结` 的 OS 读法在 21 无对应句。 |
| T2 #13 | 蓝图目录按需扫描（scan-on-demand），不引入文件 watcher 与第三方 parser | 21-blueprint-language.md | §4.4 草稿文件约定（:277） | 中 | 21 §4.4 已管索引扫描时忽略草稿，按需扫描与不引 watcher 是同一条装载纪律；`watcher` 在 20–30 零命中。 |
| T2 #17 | `docs/blueprint-authoring.md` 的「{3,4} 双解析窗口」段是历史，当期口径以版本表为准 | 02-design-inventory.md | §6 蓝图语法族：版本法、编写环路、随包预设（:158） | 中 | 02 §6 已登记该文件的现行职责，但未标该段为历史；须在该节补一句，否则读者仍会把历史段当当期。 |
| T3 #11 | 资源含 `subtree` 并端到端落地；`fs.contains` 是唯一 containment 判定，matcher 保持纯函数 | 24-blueprint-permission-computation.md | §3.2 `exact` / `subtree` / `any` 的匹配语义（:225） | 高 | 24 §3.2 就是三种匹配的语义节，containment 与纯函数 matcher 是该节算式的构件。 |
| T3 #21 | 被委派 Officer 的复核能力必须由唯一纯函数 `evaluateReviewCapability()` 铸出 | 26-lifecycle-and-control.md | §6 审批面（治理干预）设计要求（:225） | 中 | 26 §6 是审批面设计的唯一节；`evaluateReviewCapability` 在 20–30 全卷零命中，需在该节补「谁能铸出能力」一条。 |
| T3 #24 | 「对任意 member 的任意工具做 I/O 管制」是 owner 直接指令，不是方案作者的推荐 | 00-authority-and-generations.md | §1.3 五条判定细节（:36） | 中 | 00 §1.3 的五条细节就是「谁说了算」的兜底序（owner 当轮裁决 > memo/审查意见），本条是该序的一次应用。 |
| T4 #7 | 新执行路径保留宿主原生结构化 `FsError` 码，不改名进 legacy `IO_*` 词汇 | 27-execution-plane.md | §4 OS 侧与 Service 侧的能力差别（逐项）（:190） | 中 | 27 §4 逐项写两条路径各自治理什么，原生 `FsError` 属其读/写两项；`FsError` 在 20–30 全卷零命中。 |
| T4 #10 | 同类缺陷一律要求 typed 拒绝＋RED→GREEN defect pin，不接受一次性修补 | 不进任何卷 | — | 中 | typed 拒绝半句已由 T4 #1 在 24/25 承载；defect-pin 半句是测试与审查纪律，设计集无对应节（正主见第 3 节）。 |
| T5 #9 | `read_image` 仅当模型路由声明 `image` 才可用，拒绝发生在任何 provider 调用之前 | 27-execution-plane.md | §4 OS 侧与 Service 侧的能力差别（逐项）（:190） | 中 | 27 §4 的读类映射已含 `read_image`（:194），可用性条件属同一节；但 `27:237` 现有归因不同（延迟项≠路由条件），须在该节改述。 |
| T5 #10 | `web_fetch` 已交付；`web_search` 仅在有后端时交付，默认 typed `WEB_PROVIDER_UNAVAILABLE` | 27-execution-plane.md | §4 OS 侧与 Service 侧的能力差别（逐项）（:190） | 中 | 27 §4 把 `web_fetch` 映射到 `net.fetch`（:195），交付态是该节逐项要回答的事实；`web_search` 的交付态在 20–30 全卷零命中。 |
| T5 #15 | 原生 `write` 先 `read` 是宿主契约；Team 代数不加 `write⇒read`，只写不读登记 BL-38 延后 | 27-execution-plane.md | §4 OS 侧与 Service 侧的能力差别（逐项）（:190） | 高 | 27 §4「工作区文件写入」段已写「读写不互相蕴含」与运行期码 `IO_WRITE_REQUIRES_READ`（:203-205），与本条同一机制。 |
| T5 #16 | 任何组装优化前先做 P0 执行准入门；`TrustedToolRegistry` 是工具归属主输入 | 不进任何卷 | — | 中 | `TrustedToolRegistry` 在 20–30 全卷零命中；组装顺序与工具归属是当期计划与 PR #572 的实施策略，设计集不裁 boot 顺序。 |
| T5 #17 | 省略 `path` 时由 seam 补默认工作区，不 patch upstream；差异登记 `SD-SEARCH-1` | 27-execution-plane.md | §4 OS 侧与 Service 侧的能力差别（逐项）（:190） | 中 | 27 §4 的原则是「能由 Provider 方法表达的 Service 侧有话语权」（:192），补默认 cwd 属此；§7.4 只有「记录，不裁定」的旧差异。 |
| T6 #3 | 缺必需 public seam 时输出结构化 `CORE_SEAM_BLOCKER:<SEAM>` 并阻塞该行为；字段清单未定（§3 第 26 项） | 30-host-seams.md | §4.2 固定书写格式（:311） | 高 | 30 §4.2 已把两份字段表逐字段并排摆出；取舍本身已按 §7 规则 3 登记为 `04` §3 第 26 项（2026-12-09 第 229 轮），路由不选边。 |
| T6 #9 | `dsh headless --session-id <team-root>` 仍是 `CORE_SEAM_BLOCKER`，未修、不得称已修 | 30-host-seams.md | §4.5 历史案例（:370） | 中 | 30 §4.5 是 blocker 案例表（现仅 PD-23/24/30），headless 属同类案例；`headless` 在 20–30 全卷零命中。 |
| T6 #11 | 窗口裁决 W1–W6：W1/W2 按设计关闭并留 `freshCreate` 例外，W3–W6 全部 fail-closed | 26-lifecycle-and-control.md | §9 并发与竞争（:379） | 低 | 26 §9 是并发与竞争的唯一节，但六个窗口各属哪个对象（建团、注册、恢复中的哪一步）在设计集无任何记载，判不了落点。 |
| T6 #17 | #869 根因 `MIXED`：上限修改属上游 transport = `CORE_SEAM_BLOCKER`，插件侧只结构化裸异常 | 30-host-seams.md | §4.5 历史案例（:370） | 中 | 同 T6 #9：这是 blocker 案例，30 §4.5 是唯一案例表；`512` 在 20–30 无该断言（仅 :226 等无关行号命中）。 |
| T6 #19 | 把 fork 中旧 Team 实现冻结为只读参考分支与锚点，禁止在该冻结面上继续开发 | 10-constraints.md | §4.2 B · git / 分支 / worktree 纪律（:256；B-05 :264） | 高 | 10 §4.2 的 B-05 已逐字写「冻结分支与冻结锚点不得移动」，本条是同一约束的另一面。 |
| T7 #13 | 旧执行体系退役改为「退役先于开发」，不再证明逐族等价 | 01-design-history.md | §5.3 为什么被后段改写（:318） | 中 | 01 §5.3 记的正是阶段四（Alpha.5/6）被判据改写的几处，本条是同一阶段的一次改写；但该节现有三处改写不含本条。 |
| T7 #14 | 计划冻结为 A0→A1→B→C→D，删除边界 146 文件 / 36,522 行 | 不进任何卷 | — | 高 | 阶段编排与删除边界是执行计划，正本在 `docs/plans/active/` 与 memo；00/T12 #15 已定计划不承载设计裁决（正主见第 3 节）。 |
| T9 #9 | Preview 的 Stop 是 Preview 语义、不是 release 契约；会话级与成员级两个入口不得混为一谈 | 26-lifecycle-and-control.md | §6.4 超时与取消边界（:261） | 中 | 26 §6.4 是取消边界的唯一节，两个 Stop 入口属取消语义；02 §13 只有该指南的指针行（:333），不含裁决。 |
| T9 #10 | `team-standard` / `team-cordis` 是新增预设行；仅 rc.5 可用的行由 Loader 可用性守卫挡住 | 02-design-inventory.md | §6 蓝图语法族：版本法、编写环路、随包预设（:158；:166） | 高 | 02 §6 的 :162 已逐字登记 `TEAM-PRESETS.md` 为「随包两个 Member preset 的行构成与删除理由」，预设行归属该族。 |
| T9 #12 | 内部 `requestToken` 信封用宿主 PUBLIC `ctx.uiConversation.userText` 隐藏，rc.2 缺则降级 | 29-remote-and-ui.md | §2.2 视图清单：设计锚点与实际落点（:206） | 中 | 29 §2.2 是呈现面的清单，本条是「不呈现什么」的呈现规则；`userText`/`uiConversation` 在 20–30 全卷零命中。 |
| T9 #15 | 诊断调用链的 DELIVERED 是静态，live 行为为 NOT_VERIFIED，不得读成 live 已验证 | 40-implementation-status.md | §0.2 两个证据强度值（:23） | 中 | 40 §0.2 的两个强度值正是「静态阅读 vs 实测」，本条是它的一种标注；但 40 用「实测/静态阅读」，本条用 DELIVERED/NOT_VERIFIED。 |
| T11 #1 | 仓库根 `packages/` 的 9 个 production package 结构冻结，禁复制 legacy `packages/team` | 不进任何卷 | — | 中 | 9 包结构属仓库布局，正本 `AGENTS.md` 目录约定已逐字写全九个包名；10 的 A 类只裁 upstream 边界（正主见第 3 节）。 |
| T11 #2 | 测试落点固定 `tests/homes/<world>`、pristine 运行时、3180 族端口、file policy `workspace-write` | 10-constraints.md | §4.6 F · 测试与运行时（:343） | 高 | 10 §4.6 的 F-01/F-03/F-04/F-07（:343-349）已逐条覆盖本条四个要件，同节即其约束形态。 |
| T11 #4 | 一切需运行实例的验证必须用专用测试实例，严禁影响稳定开发实例 `:3080` 及其 `DSH_HOME` | 10-constraints.md | §4.6 F · 测试与运行时（:343；F-01 :347） | 高 | 10 §4.6 F-01（:343）逐字写「一切运行时验证用专用测试实例，绝不碰 :3080」。 |
| T11 #5 | 端口族 3180-3199 / 3491-3500 / 13000-13099；`3080` 禁用，`DSH_HOME` 须在工作区内 | 10-constraints.md | §4.6 F · 测试与运行时（:343；F-05 :351、F-06 :352） | 高 | 10 §4.6 F-05/F-06 已列同一端口族与「3180 不租给 World」，`3080` 由 F-07 单列。 |
| T11 #8 | 同一原因连续失败 3 次必须升级，不得继续重试 | 不进任何卷 | — | 中 | 10 是 104 条全量（CANON §2 数字基线），新增一条即改基线；本条是 `docs/TEST_METHODS.md` §10.4 的测试协议纪律（正主见第 3 节）。 |
| T11 #10 | 审计严重度三分：S0 = STOP-SHIP、S1 = MUST-FIX BEFORE P9、S2 = FOLLOW-UP / HARDENING | 不进任何卷 | — | 中 | 41 的分组名取自 40 的状态值，§7.1 明写「这不是严重性排序」（:366）；S0/S1/S2 在全书零命中（正主见第 3 节）。 |
| T11 #11 | G8-S PASS 须同时满足 Level A Semantic / B Durable / C / D 四层 DoD | 不进任何卷 | — | 中 | 这是已退役门禁的验收定义（T11 #14 记 G0–G10 已被 12 腿 CI 取代），正本在 finished 计划（第 3 节）。 |
| T11 #12 | `docs/contracts/g3-report.md` 是 Gate G3 的 PASS 报告与证据，不是裁决 | 02-design-inventory.md | §8 执行协议与制度族：执行、测试、评审、操作（:219；:228） | 高 | 02 §8 的 :196 已逐字登记该文件为「历史／门禁结论记录」，本条已被收编。 |
| T11 #16 | 矩阵等级是封闭枚举，`V@B` 与等级正交，Q7 只校验等级由证据源生成 | 11-gate-and-verdict-law.md | §11.7 验收等级与四值判定（:334） | 中 | 11 §11.7 是验收等级的唯一节，等级与 `V@B` 正交属同一节的判词语义；该枚举（`LIVE-CONFIRMED` 等）全书零命中。 |
| T11 #17 | green preflight 只表示「计划诚实且完整」，不得作为行为证据 | 11-gate-and-verdict-law.md | §11.7 验收等级与四值判定（:334） | 中 | 11 §11.7 讲「一个 PASS 表示什么」，preflight PASS 不构成行为证据属同一节；该措辞全卷零命中。 |
| T11 #18 | 矩阵与 backlog 的文本是生成器的输入而非产物（三步仪式） | 不进任何卷 | — | 中 | 生成器仪式是矩阵文档的工程治理（EF-05），设计集无生成器节；正主为 `docs/plans/active/` 计划与 memo（第 3 节）。 |
| T11 #19 | 冻结合同每条断言须带四类标记之一（`[OWNER-DECIDED]` 等），F1–F6 为冻结项 | 不进任何卷 | — | 中 | 四类标记是冻结实施合同的写作纪律，正本见 `04` §2 `T11 #19` 行出处（2026-11-20 的标记纪律 memo §0）；设计集的标记纪律是 10 §4.8 的另一套（8 个 marker family）。 |
| T11 #20 | `packages/**` 新增文件必须在 booking 中登记文件数，否则扫描门禁红 | 不进任何卷 | — | 高 | booking 是扫描门禁的登记要求，正本见 `04` §2 `T11 #20` 行出处（两份测试基础设施 memo）；设计集无该门禁。 |
| T11 #22 | 修复必须明示三条边界；`inferred` 与 `observed` 分开写，无证据处写 UNKNOWN | 40-implementation-status.md | §0.2 两个证据强度值（:23） | 中 | 40 §0.2 的两个强度值是同一区分（40 写「实测/静态阅读」）；三条边界不是设计事实，只有强度标注这半句有落点。 |
| T11 #26 | `docs/design/` 21 篇里 19 篇是旧快照、2 篇新写；本轮没有为它建自动漂移门 | 02-design-inventory.md | §0 登记口径（:8） | 中 | 02 §0 已声明「行号按 2026-12-08 回读的仓库现状」（:8），快照时点与无漂移门的披露属同一节。 |
| T11 #27 | 2026-12-09 提升头上所有门禁绿；dual check-suite 失败随关闭 #822 解决 | 不进任何卷 | — | 高 | dated 状态事实，正本是 `docs/STATUS.md` 2026-12-09 段与执行日志；设计集不承载状态快照（第 3 节）。 |
| T11 #29 | 本轮只改 `README.md` 的 Release status 段与新增 Design documentation 入口，其余未改 | 不进任何卷 | — | 高 | 同 T11 #27：改动清单是状态记录，正本 `docs/STATUS.md` 与 `SESSION_ROUTER_LOG.md`。 |
| T12 #10 | TaskDoc 只细化谁做/何时做/如何隔离审查，不重新定义产品语义 | 00-authority-and-generations.md | §2.6 与执行协议层的关系（:127） | 高 | 00 §2.6 就是「与执行协议层的关系」，本条正是该分层边界；其后半（9 包、shadow review、WIP、`LOCKED_SURFACE`）已落 10 §4.1–§4.7。 |
| T12 #11 | 新仓库自己拥有架构/UI/计划/schema/Remote/操作/迁移/兼容矩阵文档 | 不进任何卷 | — | 中 | 仓库文档所有权是 `AGENTS.md` 目录约定的分工；02 §6–§9 只登记已有文件，不裁所有权（第 3 节）。 |
| T12 #13 | 停止为未完成项新增治理机制，开放项不得靠再补一篇治理文档来关闭 | 不进任何卷 | — | 中 | 这是「开放项如何关闭」的过程约束，正本 `ALPHA5-END-STATE.md:40-41`；T12 #6 已定两层互不越权，设计集承载裁决内容而非治理程序。 |
| T12 #14 | 文内修订优先级 `A5 > A4 > A3 > A2 > A1 > 正文`；歧义取限制性读法 | 00-authority-and-generations.md | §1.3 五条判定细节（:36） | 中 | 00 §1.3 是文内/跨文档判定的兜底序（:36），文内修订优先级是同一族的第六组细节。 |
| T12 #18 | 命名与术语以 `docs/design/CANON.md` 正名判据为准；memo 树对这些命名没有裁决 | 02-design-inventory.md | §7 词汇与写作规范族：含义、写法、标记（:186） | 中 | 02 §7 是词汇族的登记处；但 `CANON.md` 在 02 全卷只有 :309 一句指针、无登记行，需在该节补一行「正名判据在 CANON」。 |
| T12 #20 | `ROUTER_RULES.md` §0.1 规定 capability-face 的角色分工，运营解释见操作指南 | 不进任何卷 | — | 高 | 角色分工属执行协议层（T12 #6 两层互不越权），正本 `docs/ROUTER_RULES.md` §0.1 与 `docs/DEV-LIVE-OPERATOR-GUIDE.md`；设计集全卷无该裁定。 |
| T12 #21 | `docs/plans/` 纳入 git 跟踪，已完成计划移入 `finished/`，`.gitignore` 只留 `*:Zone.Identifier` | 不进任何卷 | — | 高 | 一次性 VCS 跟踪事实，正本 `AGENTS.md` 目录约定表与 `.gitignore`；设计集不裁 git 跟踪面。 |
| T12 #30 | 不可逆重命名（分支名、预设 id、已发布 tag、dist 目录名、`tests/homes/<world>`）属 owner 决策 | 02-design-inventory.md | §7 词汇与写作规范族：含义、写法、标记（:186；CONVENTIONS 行 :190） | 中 | 02 §7 已把 `CONVENTIONS.md` 登记为持久词汇状态的唯一处（:174），其 §4 属同一族；00 §1.3 是另一候选，但它只判同日冲突谁赢、不判决策权归属。 |
| T12 #31 | 术语扫描只扫当前态文档；历史文本保留原样，新增禁用 token 须带 concept id | 02-design-inventory.md | §7 词汇与写作规范族：含义、写法、标记（:186；terminology 行 :189） | 中 | 02 §7 的 terminology 行给了写法唯一处（:173），扫描范围是其规则面；该节现有文字不含扫描边界一句。 |
| T12 #32 | `docs/glossary.md` 的 C-EB-0001…0008 是重述，0009…0013 是 `proposed-not-ratified` | 02-design-inventory.md | §7 词汇与写作规范族：含义、写法、标记（:186；glossary 行 :188） | 中 | 02 §7 的 glossary 行给了 `C-EB` id 唯一分配处（:172），逐段状态是该行的补注。 |
| T12 #33 | `docs/contracts/engineering-baseline/` 不是已批准法律，所有 id 均 `proposed-not-ratified` | 02-design-inventory.md | §8 执行协议与制度族：执行、测试、评审、操作（:219；:241） | 高 | 02 §8:209 已逐字写「18 条…均带 `proposed-not-ratified`」「已登记不等于已批准」，本条已被收编。 |
| T12 #34 | 概念晋升阶梯 Idea→Decision→REQ/INV→AC→TEST→RUN，批准须指向一条存在的决策记录 | 02-design-inventory.md | §8 执行协议与制度族：执行、测试、评审、操作（:219；:233） | 中 | 02 §8 的 :201 已登记 `promotion-rules.md` 为「Idea → Contract 晋级的机器判定规则」；阶梯与四个错误码需在该行补一句。 |
| T12 #35 | `plan-citation-interface.md` 的引用块是「offered, not adopted」，不取执行权威 | 02-design-inventory.md | §8 执行协议与制度族：执行、测试、评审、操作（:219；:232） | 高 | 02 §8 的 :200 已逐字登记该文件「自述 'offered, not adopted'」，本条已被收编。 |
| T12 #36 | 审查与差异读取有硬上界 64 MiB，超界即 `DIFF_UNREADABLE`（fail-loud，不截断后假装读完） | 11-gate-and-verdict-law.md | §11.6 证据边界：1 MiB、截止日、原始捕获命名（:302） | 中 | 11 §11.6 就是证据边界的唯一节，64 MiB 是同一族的第二条体积界；`64 MiB`/`DIFF_UNREADABLE` 在全书零命中。 |

## 2. 按卷汇总

| 卷 | 条数 | 其中「现有节可收」/「需新增节」 |
| --- | --- | --- |
| 00-authority-and-generations.md | 4 | 3 / 1（§5.6 contracts 冻结与变更程序） |
| 01-design-history.md | 1 | 1 / 0 |
| 02-design-inventory.md | 13 | 13 / 0 |
| 10-constraints.md | 4 | 4 / 0 |
| 11-gate-and-verdict-law.md | 3 | 3 / 0 |
| 20-object-model.md | 5 | 5 / 0 |
| 21-blueprint-language.md | 3 | 3 / 0 |
| 24-blueprint-permission-computation.md | 1 | 1 / 0 |
| 26-lifecycle-and-control.md | 4 | 4 / 0 |
| 27-execution-plane.md | 5 | 5 / 0 |
| 28-persistence-and-authority.md | 1 | 0 / 1（§5.6 进程内缓存与 cold-safe 重建） |
| 29-remote-and-ui.md | 1 | 1 / 0 |
| 30-host-seams.md | 3 | 3 / 0 |
| 40-implementation-status.md | 2 | 2 / 0 |
| 不进任何卷 | 16 | — |
| **合计** | **66** | 48 / 2（另 16 条不进任何卷） |

`03` / `04` / `12` / `22` / `23` / `25` / `41` 在本轮 66 条里为 0 条，理由可复核：`03` 只收被否方案（这 66 条都是现行裁决）；`04` 本身就是台账，不属于「哪一卷应当承载」；`12` 已被 22 条 T10 占满（banners §17 首段）；`22`/`23`/`25` 管的是 15 个 team 工具与权限算式，而 T5 这五条讲的是宿主原生工具（`read_image`/`web_fetch`/`web_search`/`write`/`grep`）的逐项能力，落 `27` §4 的逐项表；`41` 是差异归类，§7.1 明写其排序不是严重性排序。

## 3. 判为「不应当进任何设计卷」的 16 条

下列每条给出正主与越界后果。边界判据统一取 `CANON.md` §6 的「不要写」列：设计集承载产品行为/架构/UI/约束的裁决，执行协议层（谁执行、几次、门禁、状态流转、VCS 与计划编排）归 `docs/ROUTER_RULES.md` §0 + 当期计划 + `docs/TEST_METHODS.md`；`04` §6 第 7 项也把这类行指定为「不属设计集，正本是 `docs/TEST_METHODS.md` / `AGENTS.md`」。

1. **T4 #10**（typed 拒绝＋RED→GREEN defect pin）。正主：`docs/TEST_METHODS.md`（测试纪律）与 `docs/ROUTER_RULES.md`（审查纪律）。越界后果：设计集会开始规定「测试怎么写、缺陷桩怎么打」，而 10/11 只裁「判定语言与证据界」，不裁补丁过程；typed 拒绝那半句已由 T4 #1 落在 24/25，拆开后无内容可丢。
2. **T5 #16**（P0 执行准入门 + `TrustedToolRegistry` + 组装顺序）。正主：`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md` + PR #572 body。越界后果：会让设计集承载 boot 装配顺序，而 `00` §2.6 已把「何时做、如何隔离」划给执行协议层。
3. **T7 #14**（A0→A1→B→C→D 计划冻结、146 文件 / 36,522 行删除边界）。正主：`docs/plans/active/alpha5-sandbox-first/` 与 memo 的 TRANSITION-PLAN。越界后果：计划冻结与删除边界属执行编排（`00` §2.6、T12 #15），写进设计集等于把一次性编排固化成设计承诺。
4. **T11 #1**（9 个 production package 结构冻结）。正主：`AGENTS.md` §目录约定（已逐字写全 `contracts/domain/storage/runtime/tools/remote/client/legacy/testkit`）+ TaskDoc §11。越界后果：`10` 的 A 类只裁 upstream 边界与 R1–R3，包内分解属仓库布局，写进 10 会与「A 类 = 主机 seam 与 upstream 边界」的类目定义冲突。
5. **T11 #8**（同一原因连续失败 3 次必须升级）。正主：`docs/TEST_METHODS.md` §10.4。越界后果：`10` 是 104 条全量与按类别分的九张表（CANON §2 数字基线），新增一条即改基线；本条与已有的 G-05（3 轮 review 未收敛）是不同计数对象，不能顶替。
6. **T11 #10**（S0/S1/S2 审计严重度三分）。正主：`04` §2 `T11 #10` 行出处（G8 重大缺陷审计报告 `:251-307`）。越界后果：`41` 的分组名取自 `40` 的七个状态值，且 §7.1 明写「这不是严重性排序」；再引入一套严重度枚举会让 `41` 出现两套并行排序。
7. **T11 #11**（G8-S 四层 DoD）。正主：`04` §2 `T11 #11` 行出处（P8-S 后端收束计划 `:340-416`）。越界后果：G0–G10 门禁已被 12 腿 CI 取代（T11 #14），把退役门禁的 DoD 写进 `11` 会让判定法里出现一条无对应腿的历史条款。
8. **T11 #18**（矩阵与 backlog 文本是生成器输入）。正主：`docs/plans/active/alpha5-tool-io-governance/ALPHA5-EFFECTIVE-BACKLOG.md:60`（EF-05）+ 计划。越界后果：生成器仪式是矩阵文档的工程治理，`11` 只裁门禁与判词，写进去会与「不要写单条产品约束正文」相反——变成写工具链内部的写作流程。
9. **T11 #19**（`[OWNER-DECIDED]` 等四类标记）。正主：`04` §2 `T11 #19` 行出处（2026-11-20 的标记纪律 memo §0）。越界后果：`10` §4.8 已有一套 8 个 marker family 的机器面，两套标记纪律同名不同物，合并即制造「同一个词两种计数」。
10. **T11 #20**（booking 登记文件数）。正主：`04` §2 `T11 #20` 行出处（两份测试基础设施 memo，其一提 `:146`）+ booking 扫描门禁。越界后果：设计集不含该门禁的腿，写进去会出现一条没有任何判定工具的「约束」，与 10 §5 的「48 条无自动判定」清单口径冲突。
11. **T11 #27**（2026-12-09 提升头门禁全绿）。正主：`docs/STATUS.md` 2026-12-09 (3) 段 + `SESSION_ROUTER_LOG.md`。越界后果：这是 dated 状态事实；`02` §9 已把 `STATUS.md` 定为「记录，非权威源」，搬进设计集会把它升格成裁决。
12. **T11 #29**（本轮实际改动文档清单）。正主：`docs/STATUS.md` 2026-12-09 (5) 段。越界后果：同第 11 条；「本轮」是一次性时间限定，设计集不承载时点记录（`02` §0 的状态三值也不含「本轮」）。
13. **T12 #11**（新仓库自己拥有哪几类文档）。正主：`AGENTS.md` §目录约定 + `docs/design/02-design-inventory.md` §6–§9 的逐文件登记。越界后果：文档所有权是仓库分工，`02` 的职责是「逐文件登记职责/状态/被谁取代」（CANON §6），写所有权会滑向历史叙述与分工裁决。
14. **T12 #13**（停止为未完成项新增治理机制）。正主：`docs/plans/active/alpha5-sandbox-first/ALPHA5-END-STATE.md:40-41`。越界后果：这是「开放项如何关闭」的过程约束，T12 #6 已定执行协议层与设计裁决层互不越权；写进设计集会让设计集自己规定自己的关闭方式。
15. **T12 #20**（§0.1 capability-face 角色分工）。正主：`docs/ROUTER_RULES.md` §0.1 + `docs/DEV-LIVE-OPERATOR-GUIDE.md`。越界后果：角色分工是执行协议层主题，`02` §13 只登记该指南为操作指南；写进设计集会与 T12 #6 的两层划分直接冲突。
16. **T12 #21**（`docs/plans/` 纳入 git 跟踪）。正主：`AGENTS.md` §目录约定表 + `.gitignore`。越界后果：VCS 跟踪面不是产品/架构/UI/约束任一主题，`02` §0 的范围写死「只含设计与制度文档」，git 面在范围之外。

## 4. 需要 owner 决断的行

路由不可判的：**0 条**。66 条都有可指出的落点或正主。

内容本身需要 owner 裁一项的：**1 条**（路由已给，冲突不选边）：

- **T6 #3**（`CORE_SEAM_BLOCKER` 的字段集）。**已于 2026-12-09 第 229 轮登记为 `04-decision-register.md` §3 第 26 项**（OPEN）：两份格式并存（`ROUTER_RULES.md:206` 七项 / 冻结任务分包 `:493-504` 八项），同日不可判、两层互不越权，故不选边。同轮把 `04` T6 #3 原来的四字段写法按 §7 规则 2 原地更正（那是与所引出处不符的转录错误，不是第三种裁决），并在最后一列记明更正。

## 5. 落地记录（2026-12-09，第 230 轮）

- **50 条已搬入正文**：48 条写进既有小节、2 条各新建一个小节（`00` §5.6 contracts v1 冻结与 v2 变更程序、`28` §5.6 进程内缓存与 cold-safe 重建），合计 14 篇、+207 行；`docs/design/04-decision-register.md` §6 第 7 项据此从「有裁决行、无承载篇」改为「已修」。
- **篇首清单同步**：`docs/design/` 的 `> 本篇承载 …` 清单由 16 篇 / 168 格扩到 **18 篇 / 218 格**（`01` 由否定式转为承载 `T7 #13`，`02` 承载 13 条）；只剩 `03`/`41` 两篇是否定式。逐篇数字见 `04` §6 第 4 项与 `CANON.md` §7 第 9 项。
- **行号漂移**：本文件第 1 节 48 行的落点 `:line` 已按各篇位移量逐处重算（旧行文本 == 新行文本自证），基准从第 229 轮树更新为第 230 轮树。
- **仍挂 owner 的 1 条**：`T6 #3` 的字段面（`04` §3 第 26 项）——路由给了落点，写什么仍无裁决，不因搬入正文而关闭。
- **16 条不进任何设计卷的判定不变**：第 3 节逐条正主与越界后果仍成立；本轮没有把它们改判进设计集。
