# 交付物 E：未决设计清单

- 依据：`docs/review/dsh-agent-team-doc-test.md:360`（§5.3「未决设计清单」）、`:362`（「所有仍然没有确定的产品行为」）、`:364`（「至少检查」四项）、`:371-375`（三档状态词）、`:377`（「不得自行替用户作出产品决策」）。
- 口径：本文只登记状态，不做取舍。每一条都给出「最晚一次相关裁决的日期 + `path:line`」；没有裁决的，写明检索范围与无命中这一事实，不把缺席读成允许（`AGENTS.md:27` 判定细节 2「沉默不是废止」；同日/无日期冲突按载体级别兜底，仍判不了 = OPEN）。
- 三档状态词（依 `:371-375`）：**已确定** / **待用户裁决** / **明确不属于当前版本**。
- 本文不重复 `docs/design/04-decision-register.md` §3.2 已有的 19 行台账，只对其做结构化重排（§2）；§3 收录的是「设计集自己声明了缺口、但没有进 `04` 台账」的那一类。

---

## §1 四个点名领域

### 1.1 一等公民 Task / WorkItem

**状态：明确不属于当前版本。**

1. **这个词不是设计术语。** 在 `docs/design/` 全目录与 `dev/engineering/registry.yaml`、`dev/agent-workflow/SESSION_ROUTER_LOG.md` 内检索 `WorkItem` 零命中；`20-object-model.md` 只有 `:373` 一处以历史名 `TeamTasks` 出现，且该处正是「它不是任务 DAG、也不是 workflow 权威」的否定句——`20` 没有把 `task` 当设计术语定义过。点名字面只在考题里出现（`docs/review/dsh-agent-team-doc-test.md:304`、`:366`），因此「一等公民 Task/WorkItem」在现行设计里没有对应物，谈「已确定/待裁决」之前须先说明这一点。
2. **最晚一次相关裁决是 2026-08-29 的十六项排除表**，其中与「Task 对象」直接相关的四项：`formal WorkstreamInstance`、`WorkflowState`、`automatic task-completion inference`、`DAG scheduler`；原文写「命中即不得『顺手做掉』，改表 = 新裁决」（`docs/design/04-decision-register.md:391`，2026-08-29 / owner；同表 `docs/design/05-product-definition.md:31-52` 与代码块 `:36-38`；历史出处 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:137-163`）。该行自己的登记写明「清单自建立以来未被删项；按判定细节 2，后续文档不再提它仍然有效」。
3. **工作单元被明确定义为「一次准入」，不是对象**：`docs/design/20-object-model.md:239`「对象模型里没有 `WorkUnit` 这个 durable 实体，也没有第五个核心对象」；`:239-249` 给出身份 = `requestToken`、可重叠、与成员是 1:N 时间关系。同一卷 `:282` 规定跨成员共享只能显式 relay。
4. **活动面/进度面被显式排除在任务引擎之外**：Activity 看板不是 task DAG/工作流权威（`docs/design/04-decision-register.md:73`，T1 #10，2026-08-29，原名 `TeamTasks` 已更名 Activity）；Activity telemetry 与 Progress 不是权威事实、不是任务 DAG（`04:221`，T7 #3，2026-08-29）。
5. **无更晚裁决推翻它。** `05:13` 把产品定位为 Team 模式层而非 workflow engine，三条价值里提到「耐久的工作单元」，那是 §10 行为承诺的语言（`05:140-150` §10.1 讲的是 TeamSession/MemberInstance/TeamDomain 的形态），不是「新增 Task 对象」的裁决；2026-12-08/09/10 的设计集补入（`04:420`、`04:520`、`27:421`、`27:429`、`03:630-`）均未触及 Task 对象。
6. **边界提醒（不构成裁决）**：`05:148` 把「零成员团队是否可交付」列为【设计空白】，说明「一件工作能否被交付」这一语义本身仍有空洞；但空洞在「可交付性」，不在「是否新建 Task 实体」。

---

### 1.2 Member 直接通信的具体规则

**状态：已确定（机制层，2026-08-31 合并决策），附一条「设计集未收编」的文档缺口。**

0. **载体性质先说清**：本项的依据是**实现裁决**（合并 commit `0e7e060cb`，2026-08-31）与执行证据（`dev/agent-workflow/evidence/P6-T3/findings.md:63-71`），不是设计集条款。下面的代码行号只用来定位载体，不用来论证判据——判据本身是「谁可以直投、谁必须经 Leader、取不到授权怎么办」这三问的产品答案。
1. **规则本体**（五条，逐条可执行）：
   - 人（操作者）→ 任意成员：直投；
   - Leader → 成员：直投；
   - 成员 → Leader：直投（上行永不被中介）；
   - 成员 → 同伴：仅当**发送者自身最高代**实例的 autonomy overlay 带 `values.messagingPeerDirect === true` 时直投，否则经 Leader 中介；
   - 其余/取不到授权：fail closed（不直投，不自动转发）。
   出处：`packages/runtime/messaging/mediation.ts:1-48`（模块头把五条规则与「runtime 从不自动转发」「授权由更高权威写入，不得自我升级」写在一起）、`:52`（`PEER_DIRECT_GRANT_KEY = 'messagingPeerDirect'`）、`:63-66`（拒绝原因常量，含 `member-to-member-default-mediation`）、`:111`（取授权的判定）、`:168`（投递点）。
2. **落地日期与载体**：运行时变更 `feat(runtime): P6-T3 instance-addressed send/relay through the TeamRuntime facade`，commit `0e7e060cb`，2026-08-31；证据 `dev/agent-workflow/evidence/P6-T3/findings.md:63-71`（同一文件 commit `3d59b1434`，2026-08-31），其中写明「中介只决定路径，协调事实始终记录发送者想发的对象」「权威永远压过中介」。
3. **设计集侧只写到「实例寻址 + 治理投递」，没写这条中介规则**：`docs/design/05-product-definition.md:197`（§10.8：按 `fromInstanceId`/`toInstanceId` 寻址；投递前校验成员关系、权限、准入；团队域先记意图；带署名 relay；消息不授予历史读取）、`docs/design/26-lifecycle-and-control.md:380`（动作表「发送消息」行：收发双方存在且未关闭 / 生命周期不变 / **Leader 或成员（`team_send_message`）**）、`26:388`（消息只做投递与关联，不推状态机）、历史原文 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1786-1819`（§24.1 寻址、§24.2 五段投递流、§24.3 不授予共享历史）。
4. **为什么仍判「已确定」而不是「待裁决」**：按 last-decision-wins，2026-08-31 的合并实现决策晚于 2026-08-29 的设计基线（`AGENTS.md:27` 规则 1：仓库内合并 PR/执行日志/代码决策也是合法出处）；且设计集 `26:380` 已承认成员可用 `team_send_message` 直接发，方向不冲突。故产品语义层面没有「两边主张」，只有一份实现裁决。
5. **残留缺口（文档债，不是产品未决）**：`04` 台账没有为这条规则设行，设计集 20/22/26 也都没有「成员→同伴默认中介、可用 `messagingPeerDirect` 直连」的条款；若不做收编，下一轮读者只能从 `packages/runtime` 读产品语义——这与 `AGENTS.md:27`「设计三件套」要求不一致。此项应在设计集补条款，不应作为 OPEN 让 owner 选边。

---

### 1.3 Quick / ad-hoc Team 创建

**状态：待用户裁决。**

1. **设计集当前只规定了「蓝图绑定」这一条创建形态**：`docs/design/05-product-definition.md:97`（旅程第 2 步「建队」= 选择/载入一份蓝图 → 生成 TeamSession + TeamDomain，其前态是 `TeamIntent`）、`docs/design/20-object-model.md:52-55`（TeamSession 绑定一份不可变蓝图快照；要换蓝图只能新建 TeamIntent/Root Session）、`05:189`（§10.7 所有创建统一经 ActivationProvider，不存在第二条创建路径）、`04:394`（T13 #5，2026-08-29：原生 `New Session` 不变，Team 提供独立 `New Team` 入口 + Team 自有创建面板，禁止做成原生流里的一级切换）、`05:74` 同向。
2. **创建面板的已定字段**：Team Blueprint 身份 + Workspace + Runtime preset + Compatibility + 可选初始工作（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:218-260`）；`:200-214` 已裁决的禁用入口路径（AgentPreset 命名 team、改普通会话模式、成员子 fork、DOM hack、绕开 TeamIntent/preflight 的 URL）。
3. **「quick / ad-hoc / 默认蓝图 / 临时团队 / 空白蓝图 / ad-hoc team」在 `docs/design/`、`docs/plans/**`、`registry.yaml` 内均无规则性命中**（唯一沾边的是 2026-12-07 的真机试用记录里提到一份被称作「默认蓝图」的蓝图，`dev/agent-workflow/SESSION_ROUTER_LOG.md:13786`——那是试用世界的说法，没有被赋予产品地位，也没有条款约束它）。即：**「能不能不写/不选蓝图就开一个队」从未被裁决**。
4. **所以未决的是三个具体问题**（都要 owner 一句话）：
   - 是否提供**出厂一键蓝图/默认蓝图**路径？若提供，它算「选了一份蓝图」还是算「另一种创建形态」（后者与 `05:189`「不存在第二条创建路径」冲突，需显式裁决）？
   - 是否允许**不落盘的 inline 组合**（现场拼模板再建队）？`20:52-55` 的不可变快照要求是否仍适用于它？
   - 是否允许**空白蓝图 + 事后编辑**？`20:53` 明确「绑定后不能原地换蓝图」，故事后编辑只能走「新建 + 迁移」，这是成本问题还是禁止问题未定。
5. **无论怎么裁都不会松动的部分**（已裁决，不属于待决）：TeamSession 必须绑定一份不可变蓝图快照（`20:52-55`）、必须过 compatibility/preflight（UI `:218-260`）、必须经 ActivationProvider（`05:189`）、入口形态受 `04:394` 约束。若 quick 路径要绕过其中任何一条，那是**新裁决**，不是本项的选项。

---

### 1.4 其他历史上讨论但没有正式冻结的产品能力

- `docs/design/04-decision-register.md` §3.2 已登记 19 条「待 owner 裁决」（`:425` 标题、`:427` 判不了的两类原因、`:431-449` 逐行）。这 19 条是**已登记**的未决，本文全部在 §2 重排，不在此重复。
- 还有一类**没有进 `04` 台账**的缺口：设计集自己用【设计空白】/【未裁决】声明了「这里没规定」，但 `04` §3.2 没有给它编号。按 §3 表实有 11 行，其中 A1–A9 是待裁决（9 项）、A10 是文档债（1 项），合计 10 项；A11 自判为「实现空白、不算未决」，不计入。它们比 §2 更弱一档：§2 至少被登记、有人知道要问；§3 连「要问什么」都还散落在各卷正文里。
- 已排除项不在本文范围：`04:391` 的十六项、`04:68`（Team 专属 `SessionEvent` 词汇无此物）、`20:282`（跨成员共享只能显式 relay）等属「明确不属于当前版本」，不再列入未决。

---

## §2 `04` §3.2 OPEN 台账（19 条，2026-12-09 收口后）

> 说明：编号沿用 `04` 原编号（3/7/8/18/24/25/26 已于 2026-12-09 结案且不复用，`04:520`）。「主张 A/B」是把该行「争点」还原成两个可判真假的对立命题，出处照抄该行「两边出处」列；「需 owner 回答」照抄该行末列；「可选方案」只把该行已写出的路子并列，不加推荐、不新增设计。

| 编号 | 主题 | 争议点 | 主张 A（出处） | 主张 B（出处） | 需 owner 回答的问题 | 可选方案（中立并列） |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | T1 | 全新 home 首次 boot 自动铸 `team-root` 团队，是产品行为还是应被披露/惰性化的宿主副作用 | A：这是产品行为，只需在文案上披露（该行称「B」）——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:37`、`docs/plans/issue-fix/ISSUE-835-PHANTOM-ANCHOR-TEAM.md:1-62` | B：应把 `team-root` 做成显式概念（该行称「D」）；设计侧仅登记事实 `bootPhase: "create-or-open"` + `rootSessionId: "team-root"`——`docs/design/30-host-seams.md:164` | 「走 B（只改文案披露）还是 D（把 `team-root` 变成显式概念）？」 | ①只改文案披露；②显式 `team-root` 概念；③改成惰性创建（首次进入 Team 面才铸，等于新增一条宿主 seam 行为） |
| 2 | T1 | `team-root` 的产品语义 = 用户可见、可命名的系统团队，还是不可见内部门（anchor） | A：用户可见、可命名的系统团队——`docs/plans/issue-fix/ISSUE-835-PHANTOM-ANCHOR-TEAM.md:62`（原文要求 owner 决定其语义身份） | B：不可见 anchor，只是 `rootSessionId` 的一个取值——`docs/design/30-host-seams.md:164` | 「`team-root` 是系统团队还是 anchor？」 | ①可见系统团队；②不可见 anchor；③可见但不可命名/只读展示 |
| 4 | T3 | #863 `run_sim` 能跑任意成员脚本：审批维度看命令形状，还是连脚本内容一起看 | A：只看命令形状（现状：白名单按命令形状放行）——`docs/design/23-permission-layers.md:466-472`；`27` 同 | B：应把脚本内容纳入审批维度（词表收窄）——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:35` | 「是否把脚本内容纳入审批维度（词表收窄）？」 | ①保持命令形状；②纳入脚本内容；③双轴（命令形状放行 + 脚本内容另需一次审批） |
| 5 | T3 | 越界 grant（提案时没被拦）应当：提案期拒绝 / 标 `enforceable` / 自动收窄 | A：提案期就报错（该行称「D1-A」）——`docs/plans/issue-fix/PERMISSION-GRANT-ENFORCEABILITY-PLAN.md` §D1 | B：标注 `enforceable: no/yes/unknown`（「D1-B」），提交成功后才由内核 `LANE_DENY`；设计侧写「扩权需 `permissionMutationEnvelope` 载体覆盖，否则带类型拒绝且零写入」「没有任何审批案能拓宽 ceiling」——`docs/design/27-execution-plane.md:179`（差异实测见 `docs/design/41-audit-findings.md:419`、`:440`） | 「D1-A（提案期就报错）还是 D1-B（标注是否可执行）？」 | ①D1-A 提案期拒绝；②D1-B 标注可执行性；③自动收窄到 ceiling 后再提交 |
| 6 | T3 | 是否新增可选 `kernelCeiling` 运行期端口，使授权面能在提案期对账 | A：加——`docs/plans/issue-fix/PERMISSION-GRANT-ENFORCEABILITY-PLAN.md` §D2 | B：不加（新增端口属 wire/port 面扩张，设计集未提）——同上 §D2 自述的「必须 owner 点头」边界 | 「加不加这个端口？」 | ①加；②不加，只做文档披露；③只加只读诊断面（不进授权判定链） |
| 9 | T4 | 信封族定名与「五个错误码」表由哪份文档持有 | A：需要一份定名裁决，当前检索无命中——`docs/design/04-decision-register.md:436`（限定范围内检索 `信封族`/`五个错误码`/`envelope family`） | B：数量已冻结即可，名字不是裁决对象——`docs/contracts/freeze-confirmation.md`（只冻结「恰好 20 个错误码」这一数量） | 「信封族与五个错误码的定名由哪份文档持有？」 | ①在 `docs/design` 新开一节定名；②在 `docs/contracts` 增补；③明确「不定名，沿用实现名」 |
| 10 | T5 | 蓝图没有 `(成员模板, 工具) → io` 载体：改语法还是维持现状 | A：v4 `memberIoCeilings[]` 内加可选 `toolRestrictions[]`——`docs/plans/issue-fix/PER-TOOL-IO-SCOPE-PLAN.md:1-336` | B：维持现状，把文档公式改成「Team 级限制」（事实：`toolBindings[]` 是 Team 级、被原样复制给每个成员）——`docs/design/22-capabilities-and-tool-io.md:278`；`dev/agent-workflow/SESSION_ROUTER_LOG.md:13782-13784` | 「选 A 还是 B？」 | ①A 改语法；②B 改文档口径；③先跑该计划自设的 P0 探测再定（计划内 GO/NO-GO 门） |
| 11 | T5 | #855/#849 越界：提案期报错，还是提交后由内核静默 `LANE_DENY` | A：提案期就报错——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:32` | B：提交成功后由内核静默 `LANE_DENY`——`docs/design/27-execution-plane.md:179` | 「先修对账（D1），还是先做载体（D3）？」 | ①先 D1 对账；②先 D3 载体；③两步一起、以 D1 为门 |
| 12 | T5 | #864 成员 shell 读轴：只做披露 / 做 fs 面 / fail-closed 开关 | A：只做文档披露（该行称「④」）——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:29` | B：投 fs 面（「②」）或给 fail-closed 开关；三条只差读车道的 lane 已实测产出逐字节相同的 sandbox policy、pinned 宿主 `SandboxPolicy` 只有 `{mode, workspaceRoot}`——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:92`、`:94` | 「只做 ④ 披露，还是投 ② 做 fs 面？」 | ①④披露；②②fs 面；③fail-closed 开关（默认关） |
| 13 | T5 | #860 MCP 默认超时：保持 15 s 并写清怎么调，还是追平上游 60 s | A：保持 15 s，补文档说明怎么调——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:36` | B：追平上游 60 s；「单服务器超时透传」已随 `.49` 发货（`6526d4e1f`）但默认值未被回答 | 「15 s 默认保持不变？」 | ①15 s；②60 s；③15 s 但 preflight 可配 |
| 14 | T5 | 不变量 I6「新增字段只有两态：接受即生效或类型化拒绝，禁止接受但忽略」是否升为通用不变量 | A：应升为通用不变量写入设计集——`docs/design/21-blueprint-language.md:28`（§1.2 拒绝而不是忽略）、`:263`（机制） | B：仅是该计划草案的自述不变量（PLAN ONLY / 未实现）——`docs/plans/issue-fix/PER-TOOL-IO-SCOPE-PLAN.md`（I6） | 「I6 是否写进 `docs/design/21` 作为通用不变量？」 | ①写入 21 作通用不变量；②保持草案；③写入但限蓝图语言族（不推广到其他 wire 面） |
| 15 | T5 | 工具 I/O 字节上限：数值裁决不存在，宿主侧真实上限 = `CORE_SEAM_BLOCKER` | A：需给数值裁决，且要落到一份载体——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:494`、`docs/STATUS.md:31` | B：不落数值，只写 fail closed——`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:51`（「不可验证 → fail closed」，无数值） | 「字节上限的结论落到哪份载体？」 | ①落 `docs/design`（数值 + 来源）；②落 `docs/contracts`；③明确不设数值、只 fail closed |
| 16 | T6 | #865 `workspace-changes` 把外部进程写的文件列成 Leader 改动：披露 + 换 cwd，还是要求上游补丁 | A：披露 + 换 cwd（不动宿主）——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:31`；设计侧登记为未裁决 `docs/design/26-lifecycle-and-control.md:478-480` | B：要求上游补丁（宿主每顶层 turn 对整树 `git add --all`，收窄已判为 `CORE_SEAM_BLOCKER`）——同上 `:31`、`26:478-480` | 「接受『披露而非修正』吗？」 | ①披露 + 换 cwd；②上游补丁（阻塞）；③披露且把外部文件从 changes 列表剔除（显示层过滤） |
| 17 | T6 | #857 rc.2 受治 boot 不支持：是否把 rc.5 写成唯一支持宿主并在 preflight 硬拦 | A：收窄到 rc.5 + preflight 硬拦——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:34` | B：继续支持 rc.2（连取证都未闭合，需 owner 亲自删 rc.2 的 symlink）——同上 `:34` | 「收窄到 rc.5 并 preflight 硬拦？」 | ①rc.5+ 硬拦；②维持 rc.2；③收窄但只软警告 |
| 19 | T7 | #862(A) 重启后 pending 问题卡丢失：是否重建问题卡 | A：重建——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:30` | B：不重建；同族 #862(B)（成员徽标不再自称运行中）已修并发货，但 (B) 落地不等于 (A) 已裁决，且重建还要宿主配合一半——同上 `:30` | 「走选项 A 重建问题卡吗？」 | ①A 重建；②不重建 + 披露；③等宿主 seam 就绪后再重建 |
| 20 | T7 | #850/#848 `wait_agent` 被 surface 抖动卸载：是否给卸载豁免，headless 是否单独立项 | A：给豁免（先止血：`wait_agent` 不随 surface 卸载），headless 单独立项——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:33` | B：维持卸载；设计集只把该主题登记为「未裁决」而非解法——`docs/design/26-lifecycle-and-control.md:474-476`、`30` 未登记 | 「D1 先止血（`wait_agent` 不随 surface 卸载）吗？」 | ①豁免；②维持；③豁免 + headless 立项 |
| 21 | T9 | #859 团队建完空白根、无可见身份：A + C′ / C（自动注入首条工作）/ D（宿主 `selectView` seam） | A：A + C′（`hintTeamTab` 一类不耗模型 turn 的可见身份）——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:28`、`docs/plans/issue-fix/ISSUE-859-BLANK-ROOT-REACHABILITY.md:1-93` | B：C 自动注入首条工作（会消耗一次真实模型 turn）/ D 要求宿主 `selectView`（服务级 `selectView` 不存在 = `CORE_SEAM_BLOCKER`）——`docs/design/29-remote-and-ui.md:243-245` | 「选 A + C′ 吗？」 | ①A + C′；②C 注入首条工作；③D 宿主 seam（阻塞） |
| 22 | T9 | #851 初始信封进气泡：只支持 rc.5+ 并如实披露（②③代价更大） | A：只支持 rc.5+ 并披露——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:38`（落地动作 `542227e8b` 已随 `.49` 发货） | B：兼容更广（②③代价更大）——同上 `:38` 的备选 | 「与第 17 项一并裁决：支持面收窄到 rc.5+？」 | ①rc.5+ 披露；②兼容更广；③与第 17 项合并成一条裁决 |
| 23 | T9 | `openTeamTab` 是否「已记录的无操作」 | A：是已记录的无操作——`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:53` | B：非无条件 no-op：非当前会话时直接 native open，当前会话是该根时才只能 `hintTeamTab`——`docs/plans/issue-fix/ISSUE-859-BLANK-ROOT-REACHABILITY.md:33-34`；更晚的设计文档只记现役机制 `docs/design/29-remote-and-ui.md:243-245`（2026-12-08） | 「`openTeamTab` 当期语义是什么？」 | ①记为 no-op；②记为条件式 open；③记为 hint-only |

---

## §3 其他历史讨论但未冻结的能力（设计集自认缺口、未进 `04` 台账）

> 判据：正文出现【设计空白】/【未裁决】，但 `docs/design/04-decision-register.md` §3.2 没有对应编号行。这些不重复计数 §2 的 19 条。日期一律取该卷正文或附录的 dated 记载，不取本文写作日期。

| # | 能力/语义 | 设计集状态与原文位置 | 为什么算「未冻结」 | 建议归类 |
| --- | --- | --- | --- | --- |
| A1 | 零成员团队是否可交付 | 【设计空白】`docs/design/05-product-definition.md:148`（成员数为零是合法瞬态，但「历史没有对零成员团队是否可交付给过裁决」） | 有形态裁决（零成员合法），无「可交付」裁决；`20:239-249` 的工作单元准入也不回答「没有成员时交付给谁」 | 待用户裁决 |
| A2 | 恢复 / 销毁的操作者身份 | 【设计空白】`docs/design/26-lifecycle-and-control.md:63`、`:528`；工具面「无工具入口，操作者未规定」`26:369-370` | 能力在服务层存在、暴露面只到归档；「谁能发起 restore/dispose」从未裁决 | 待用户裁决 |
| A3a | 模型面委派的缺省是异步还是同步 | `docs/design/22-capabilities-and-tool-io.md:242` 把缺省异步写成机制事实；`docs/design/04-decision-register.md:222`（T3 #4，2026-09-27 / owner）已裁决「模型面委派缺省为异步」 | 这一半**已确定**，不是未决：`26` 的【设计空白】标签只对冻结 Architecture 成立，对当期裁决不成立（见 `docs/design/26-lifecycle-and-control.md:105` 的【历史缺口】） | 已确定（出处 `04:222`） |
| A3b | 同步/异步委派「执行语义」的归属卷（CCR-1 那一半） | `26:529` 的执行语义仍只在 issue #1 修复计划里；`04:222` 自记废止范围仅限模型面 | 执行语义那一半既没被写入设计集，也没被显式否决；且两卷对「有没有设计裁决」口径不同 | 待用户裁决（先定归属卷） |
| A4 | 通知账本的语义（记什么、留多久、谁裁剪） | 【设计空白】`docs/design/26-lifecycle-and-control.md:259`、`:532` | 现存实现承担该职责（无状态投递、不重投、幂等靠「重复通知指同一请求」），但设计从未定义账本；「实现这样做」不等于「设计这样定」 | 待用户裁决 |
| A5 | 归档 vs 委派/follow-up、恢复 vs follow-up 的串行化顺序与胜者 | 【设计空白】`docs/design/26-lifecycle-and-control.md:418`、`:533`；只被列为必须测试的竞争（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:2987-3000`） | 验收只给四条不变量（不得越权/双创建/状态回退/stale overwrite），没有逐竞争规则；审计见过 follow-up 读到 SETTLED、归档提交 ARCHIVED 的交错（`G8_Major_Issue_Audit_Report_20260831.md:1620-1640`） | 待用户裁决 |
| A6 | 同一成员上多个开放控制案：数量上限、先关哪个、对归档阻断是否叠加 | 【设计空白】`docs/design/26-lifecycle-and-control.md:430`、`:534` | 冻结请求字段只有 `requestId`…`correlation` 九项、无基数/优先级字段（Architecture `:1840-1848`）；治理规范只定义可见性与可放弃（`alpha4-permission-governance-spec.md:1074`） | 待用户裁决 |
| A7 | 配额口径：`maxInstances` 与冻结 `maxTotal` 的关系；占用计数窗口与并发创建预留 | 【设计空白】`docs/design/26-lifecycle-and-control.md:452`、`:535-536` | 两套名字并存、计数窗口未定；并发创建是否预留名额无规则 | 待用户裁决 |
| A8 | 设置段是否存在、段内写什么 | 【设计空白】`docs/design/29-remote-and-ui.md:471`；冻结 UI §45 的 public seam 只有七个 surface，无 settings（冻结 UI 设计 `:2339-2373`） | `settings.section` 注册点与 `TeamSettingsSection` 是**实现事实**，不是已定 seam；渲染的是 legacy 文案 | 待用户裁决 |
| A9 | 逐成员 Stop（一等公民的 per-member 停止控制） | 设计集只有「打断（Stop）」= 操作者、且「无 `team_stop`」（`docs/design/26-lifecycle-and-control.md:378`）；计划层提出 PD-34 一等公民 per-member Stop（`docs/plans/active/alpha5-sandbox-first/PREVIEW-READINESS-2026-11-15.md:25`，2026-11-15） | 计划层诉求未被设计集收编，也没被显式否决；`26:378` 的「操作者 / 无工具入口」与「逐成员控制」不是同一件事，两者关系未裁 | 待用户裁决（先裁是否要 per-member 面） |
| A10 | member→member 中介规则的设计集收编 | 已确定的机制（§1.2），但设计集 20/22/26 无条款、`04` 无行 | 不是产品未决，是「已裁决却未写进权威设计集」；按 `AGENTS.md:27` 三件套要求属不合格 | 文档债（补条款，不选边） |
| A11 | `assurance` 第三执行轴 | 设计侧要求存在、代码闭合表不接受 ⇒【实现空白】（`docs/design/03-rejected-designs.md:404-460`、`docs/design/21-blueprint-language.md:353`、`:399`） | **不计入未决**：设计已给出形状（三轴、五值、严格枚举、零授权），缺的是实现与版本归属，属实现/交付议题 | 不算未决（实现空白） |

补一句边界：`04:391` 的十六项排除清单里已含 `formal WorkstreamInstance`、`WorkflowState`、`automatic workflow transition`、`automatic task-completion inference`、`DAG scheduler` 等，因此 A1–A9 都**不能**用「做一个工作流引擎/任务图」来回答——那是已被排除的方向。

---

## §4 证据边界

**逐行读过并以 `path:line` 引用的文件**
`docs/review/dsh-agent-team-doc-test.md`（§5.3 `:360-379`、Q4.3.5 `:304`、交付物 E `:426-429`）；`docs/design/04-decision-register.md`（§3.2 头部 `:425-430` 与 19 行 `:431-449` 全文逐行；引用到的 `:68`、`:73`、`:221`、`:391`、`:394`、`:420`、`:520`）；`docs/design/05-product-definition.md`（`:13`、`:31-52`、`:74`、`:97`、`:148`、`:189-200`、`:212`）；`docs/design/20-object-model.md`（`:20`、`:52-55`、`:239-249`、`:282`）；`docs/design/21-blueprint-language.md`（`:28`、`:263`、`:345-360`、`:395-405`）；`docs/design/22-capabilities-and-tool-io.md`（`:211`、`:220`、`:242`、`:278`）；`docs/design/23-permission-layers.md`（`:466-472`）；`docs/design/26-lifecycle-and-control.md`（`:63`、`:105`、`:259`、`:369-370`、`:378-390`、`:418`、`:430`、`:452`、`:470-480`、`:528-536`）；`docs/design/27-execution-plane.md`（`:156-157`、`:179`、`:397`、`:404`、`:421`、`:429`）；`docs/design/29-remote-and-ui.md`（`:217`、`:243-245`、`:286`、`:465-475`）；`docs/design/30-host-seams.md:164`；`docs/design/03-rejected-designs.md`（`:39-460` 的节标题与 `:404-460`、`:630-`）；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`（`:137-163`、`:582-593`、`:1786-1819`、`:1840-1848`、`:2913-2915`）；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md`（`:77`、`:113-214`、`:218-260`、`:2339-2373`）；`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md`（`:28-38`、`:53`、`:92`、`:94`、`:494`）；`dev/agent-workflow/evidence/P6-T3/findings.md:63-71`；`packages/runtime/messaging/mediation.ts:1-48`、`:52`、`:63-66`；`dev/engineering/registry.yaml`（全文 173 行）。

**只做过定向检索、未逐行通读的文件**（结论只用于「有无该主题」，不用于语义引用）
`docs/plans/**`（`memo/`、`finished/`、`active/`、`issue-fix/`）、`dev/agent-workflow/SESSION_ROUTER_LOG.md`、`docs/contracts/freeze-confirmation.md`、`docs/STATUS.md`、`docs/plans/finished/...G8_Major_Issue_Audit_Report_20260831.md`、`alpha4-permission-governance-spec.md`、`docs/plans/active/alpha5-sandbox-first/PREVIEW-READINESS-2026-11-15.md`（仅 `:25` 一带）。

**检索无命中的声明（限定范围，不等于全仓不存在）**
在 `docs/design/`、`docs/plans/**`、`dev/engineering/registry.yaml`、`dev/agent-workflow/SESSION_ROUTER_LOG.md` 内检索 `WorkItem`、`ad-hoc`、`ad hoc`、`quick team`、`Quick Team`、`默认蓝图`、`临时团队`、`空白蓝图`：除 `SESSION_ROUTER_LOG.md:13786`（2026-12-07 试用记录里的「默认蓝图」一词，非条款）与 `docs/design/02-design-inventory.md:43`（对 20260829 任务卡文档的目录条目）外，无规则性命中。`20-object-model.md` 无 `task` 作为设计术语的定义，唯一出现处 `:373` 是否定句（历史名 `TeamTasks` 不是任务权威）。

**日期来源规则**
本文出现的每个日期都来自被引文件的 dated banner（`## … — 2026-MM-DD`）、决策登记行的日期列、或该文件/提交的合并日期；无一处按记忆或按文件名推断。实际用到的日期只有：2026-08-29、2026-08-31、2026-11-15、2026-12-07、2026-12-08、2026-12-09、2026-12-10。

**未做的判断（明确留白）**
- 未对 19 条 OPEN 中任何一条选边，未给「推荐」标记；「可选方案」只是把该行已经存在的出路并列，第三条若来自该行上下文（如「先探测再定」「软警告」）也仅作并列项，不代表本文倾向。
- 未把 `docs/plans/finished/**` 的 20260829 文档当作权威引用：凡引用均注明其「历史基线 + 证据」定位（`AGENTS.md` 文档权威序段、`docs/design/02-design-inventory.md:43`）。
- 未统计「已实现但未文档化」的项：那属于 `docs/design/40-implementation-status.md` / `41-audit-findings.md` 的职责，不在本清单的产品未决口径内。
