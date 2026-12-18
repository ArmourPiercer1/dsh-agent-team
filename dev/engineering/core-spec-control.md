# 核心设计规范控制台账（`06` 的效力、修订与冲突）

> 本卷是 `docs/design/06-core-design-specification.md` 的**记账面**：它不复制 `06` 的任何规范性句子，只记三件事——谁是当前字节、每次改动是什么、与谁冲突以及怎么处置。判据 = `scripts/verify-core-spec.mjs`（`pnpm run docs:check` 第七腿）。

## 范围

- 写：`06` 的效力（`04-decision-register.md` T14 #1–#3 的记账形态）、逐次修订的字节摘要、与其它文档或实现的冲突及其处置与状态、以及这些记录的证据边界。
- 非范围：设计裁决本身（→ `06` 的 A–E 与 `04` 的 T14）；实现状态（→ `40-implementation-status.md` / `41-audit-findings.md`）；「冲突是否已被全部发现」的保证（→ §4）。

## 1 效力

owner 于 2026-12-10 裁决三件事，正本在 `04-decision-register.md` 的 T14，本卷只承接它们的记账形态：

1. **唯一权威**（T14 #1）：`06` 是产品形态与功能描述的唯一权威。`docs/design/` 其余各篇、`docs/plans/**`、任何实现对 A–E 覆盖的论题给出不同结论时，以 `06` 为准；「两处口径都留着」不再是合法形态。
2. **冲突必须登记并排期**（T14 #2）：冲突进 §3，一行一个，写清 `06` 条款、对方位置（`path:line`）、性质、判定、处置、状态与登记日期。判定是闭集（矛盾 / 中心更弱 / 中心更强 / 对象挂错），状态是闭集（OPEN / 已排期 / 已修 / 已裁决）。闭集的作用是让「登记了但没人管」可见：`OPEN` 与 `已排期` 都计入 `verify-core-spec` 的 `open=` 计数。
3. **变更必须记账**（T14 #3）：任何对 `06` 的字节改动，必须先在 §2 追加一行修订（新 `sha256` + 摘要 + 变更范围），否则 gate 判 `LEDGER_DIGEST_STALE`。修订 id `R<n>` 连续、不复用：两道改动共用一个 id 时，「R4 到底批了哪份字节」就没有答案。

## 2 修订记录

| 修订 | 日期 | 摘要 | 变更范围 | `06` 的 sha256 | 记录人 |
| --- | --- | --- | --- | --- | --- |
| R1 | 2026-12-10 | 原文首次落库：owner 交付的《DSH Agent Team — Core Design Specification》A–E 正文逐字入库，加篇首承载清单（T14 #1–#3）、`## 范围`、`## 效力`、`## 证据边界`；`docs/review/` 下的交付副本删除，`06` 成为唯一正本 | 全文（首次入库；A–E 的 210 行逐字未改） | a82d238ab4b5f36d3d9c1e1add87113ef80e28fdfd9706b5469ce06292d80561 | lead |
| R2 | 2026-12-11 | `## 效力` 追加第 5、6 条：C7 的 `teamEnvelope` → `teamHardEnvelope` 术语对照、C8 的 C3.6 判轴范围限定；A–E 正文一字未改 | `## 效力` 第 5–6 条（新增 2 行） | e2122acfa7f6d6e0d3ed7c828ea7401bf891cda229df21c8c3328b79c4be6e23 | lead |
| R3 | 2026-12-18 | 明确重构线的两个产品、Web 管理范围和数据代际 | 效力第 7 条，A–E 原文不变 | 99a67e5561b235078fc3f06bdfaa340a04655813d89ec234dab73bc00c36b502 | lead |

## 3 冲突登记

| id | `06` 条款 | 对方位置 | 冲突性质 | 判定 | 处置 | 状态 | 登记日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | C3.2「不能仅根据 Member Template 或工具名称决定所有实例的最终资源访问权限」、C3.3「同一 Template 创建的不同 Instance，可以具有不同的工具权限」 | `docs/design/22-capabilities-and-tool-io.md:278`、`docs/design/26-lifecycle-and-control.md:1504` | IO 权限的作用单元不同：`06` 要求逐实例可不同；中心集把 `toolBindings` 定为 Team 级、`memberIoCeilings` 按 `templateId` 取，并明文「同一 MemberTemplate 的所有实例在启动时规则完全一致」「实例级规则属于当前 Blueprint 不定义的未来能力」 | 矛盾 | 以 `06` 为准：`22` §7.1 与 `26` §G.78 改写为「逐实例 IO 差异在当前 Blueprint 语法里不可表达（`【设计空白】`）；`06` C3.2/C3.3 是产品要求，落地需新增编辑器语言族，登记为待设计项」，不得再把 Team 级限制说成满足 C3（本提交：`22` §7.1 加【设计空白】说明、`26` §G.78 加表达力上限说明） | 已修 | 2026-12-10 |
| C2 | A2.7「任何针对运行中成员的操作，都必须指向具体 Member Instance，不能仅凭 Template 身份确定操作对象」 | `docs/design/26-lifecycle-and-control.md:1070` | 寻址单元不同：`06` 要求操作落到实例；中心集允许 Control subject 取 `template` 与 `team` | 中心更弱 | 以 `06` 为准但保留环境处置：`26` §G.41 补限定句——`template` / `team` subject 只用于不作用于运行中成员的环境处置（§G.52 的 template disable），对运行中成员的治理动作必须 `instance` subject；冲突处按本条判 `06` 优先（本提交：`26` §G.41 加限定句） | 已修 | 2026-12-10 |
| C3 | C4「登记的工具必须具有：调用名、来源、作用效果 `{read, write, web, none}` 的子集、管理模式 `{fs, subprocess, pty, web, none}`」 | `docs/design/21-blueprint-language.md:141`、`:145` | 词汇与宿主不同：语言层 `toolBindings` 条目闭合为 `{owner, name, authorization, io, execution}`，`io` 车道是 `read/write/network`，`execution.executionBoundary` 闭合为 `trusted-host` / `confined-subprocess` / `delegated-remote` 三值；`06` 的 `web` / `none` 与「管理模式」四值在语言层无同名落点 | 对象挂错 | 以 `06` 为准补对照、不改词：`21` §2.9 与 `22` §7.2 增一张「C4 四属性 → `toolBindings` / `memberIoCeilings` 字段与取值」对照表，写明 `web` = `network` lane、`none` = 不登记到任何 lane 的落点；`06` 原文不改（T14 #1），词汇差异按对照表读（本提交：`21` 新增 G.10 对照表、`22` 新增 G.72 车道读法） | 已修 | 2026-12-10 |
| C4 | B3.5「Dispose 是终态，不能恢复」、B3.7「Member 的持久身份不依赖其 Agent 是否正在内存中运行」 | `docs/design/29-remote-and-ui.md:98`、`:102` | 动作对象不同：`29` 把 `member.dispose` 的用途写成「释放驻留」，并在 `:102` 把两轴定成「`dispose` 动的是驻留句柄」；`06` 把 dispose 定为不可恢复的生命周期终态，把释放运行时资源定为可逆事件 | 对象挂错 | 以 `06` 为准：`29` §1.3 的 `member.dispose` 行用途改为「提交 DISPOSED 终态」，`:102` 那段改写为「dispose 动的是生命周期、终态不可恢复；驻留释放是 runtime 的另一件事、可逆，不是 dispose」；判据引 `05-product-definition.md:246` 与 `26-lifecycle-and-control.md:55`（本提交：`29` §1.3 行与 `:102` 段改写） | 已修 | 2026-12-10 |
| C5 | C2.1「Leader 可以在 permissionMutationEnvelope 内任意改变 Member 的持久权限，包括放宽和收窄」 | `docs/design/23-permission-layers.md:147`、`docs/design/25-single-call-permission.md:195`、`:197` | 放宽的通行条件不同：`06` 允许 Leader 在信封内**直接**放宽；中心集把 L2 overlay 定为 deny-only（`23:147`「只允许往紧的方向覆写，放宽必须走 L0 的扩张审批」），并写明持久 allow「永远不能加宽编译车道」（`25:197`），overlay 的返回域是 `deny / no-opinion / undefined`（`25:195`） | 矛盾 | 以 `06` 为准：`23` §2 的 overlay 段与 `25` §4.2 各补一句「信封内放宽仍须走 L0 扩张审批，overlay 只能收紧」不构成对 `06` 的偏离——即把「为什么 Leader 不能直接写 L2 放宽」从实现耦合改写成**审批路径差异**：`06` 的「任意改变」指结果可落在信封内任一位置，不等于可绕过审批写入；`23` / `25` 需显式写出这层解释，消除「两处口径都留着」（本提交：`23` §2 与 `25` §4.2 各加合读说明） | 已修 | 2026-12-10 |
| C6 | C3.8「未明确授权的资源访问必须按照配置的默认行为处理，不得默认放行」 | `docs/design/27-execution-plane.md:208` | 第二层存在**允许**方向的实测 allowance：OS 侧允许 `/bin /usr /lib /lib64`、程序目录与 `runtime_base` 的 `/usr /etc /proc`，因此内核「确实会」在 allowance 内服务 `cat /etc/passwd`，只拒绝 lane 之外路径 | 矛盾 | 2026-12-18 重构线按本轮技术设计授权将无关系统目录的默认读取认定为需收敛的实现偏差。v0.4.0 只保留显式、可核验的最小运行依赖，详见 [31 的运行依赖](../../docs/design/31-v040-rebuild.md) 和 [R2.3](../../docs/plans/active/v0.4.0-health/implementation.md)。此前仅披露的处理仍是旧版现状。保持已排期，待两后端真实执行和拒绝对照通过后再结案 | 已排期 | 2026-12-10 |
| C7 | C2.3「User 可以在 teamEnvelope 范围内任意改变 Member 的持久权限」 | `docs/design/24-blueprint-permission-computation.md:169`、`docs/design/23-permission-layers.md:301`、`:313` | 族名挂错：`teamEnvelope` 是**操作令牌族**（一次委派/请求携带的范围令牌，`23:301`），与权限天花板族「不互读、无变换」（`23:313`）；Human User 的硬上界是 `teamHardEnvelope`（`24:169`） | 对象挂错 | 以 `06` 为准、只改阅读方式不改原文：`06` C2.3 的 `teamEnvelope` 按 `teamHardEnvelope` 读（C2.2/C2.4/C2.5 上下文已把 User 的升级对象写成 `teamHardEnvelope`，C2.3 是同一角色的范围陈述）；在 `06` 的 `## 生效` 或台账侧记一条术语对照，避免读者把操作令牌当成权限天花板；不修改 `06` 字节（T14 #1 + #3）（本提交：`06` §效力第 5 条，字节摘要见 R2） | 已修 | 2026-12-10 |
| C8 | C3.6「权限管理控制且仅控制工具的读取、写入、网络连接功能，三者独立组合」 | `docs/design/25-single-call-permission.md:80`、`:85`、`docs/design/27-execution-plane.md:200` | 轴数不同：中心集在 read/write/network 三车道之外有**第四条判轴**——进程类（`bash` / `pwsh` / `run_code`）走 `AdmitProcess = ToolAuthorized ∧ MemberValid ∧ SandboxReady ∧ BindingValid`，由 `authorization` 与 `execution` 判定，三车道不参与（`25:80`）；`authorization === 'deny'` 在任何 ask 与执行器检查前胜出（`25:85`），`27:200` 更把进程类单列进「按哪条轴判」的表 | 中心更强 | 以中心集为准补 `06` 的边界说明：`06` C3.6 的「仅控制」是就**三车道族**立论，不排除进程轴；在 `06` 的 `## 生效` 里加一句「C3.6 的范围限定于读写网三车道，进程类另按执行授权判定（`25` §2.3）」，或等价地在台账 C8 行登记为已裁决映射。注意这是**对 `06` 字节的改动**，必须先追加 §2 修订行（本提交：`06` §效力第 6 条，字节摘要见 R2） | 已修 | 2026-12-10 |
| C9 | C2.7「Leader 可以将其收窄至该范围内，但不能将其扩大，也不能将其收窄到仍高于该范围的位置」 | `docs/design/27-execution-plane.md:179` | 收窄的终点条件不同：中心集的口径是「收紧立即生效；扩权需要绑定 Blueprint 的 permissionMutationEnvelope 载体覆盖」，对**收紧后的落点**不设下界检查；`06` 额外禁止「收窄到仍高于该范围的位置」 | 中心更弱 | 以 `06` 为准：`27` §7.4 的收窄句补一个失败分支——收紧结果仍高于 `permissionMutationEnvelope` 时视为未完成收窄（需要继续收紧或按扩权路径处理），把它写成准入的显式分支而不是留给实现推断；判定不涉及放宽路径（那条已由 C5 覆盖）（本提交：`27` §7 收窄落点条件） | 已修 | 2026-12-10 |
| C10 | A1 团队身份、C5 Web 管理及 E 非目标 | `docs/design/05-product-definition.md:13`、`docs/design/05-product-definition.md:96`、`docs/design/05-product-definition.md:109`、`docs/design/22-capabilities-and-tool-io.md:403`、`docs/design/28-persistence-and-authority.md:22`、`docs/design/29-remote-and-ui.md:443`、`docs/design/31-v040-rebuild.md:66-68`、`docs/design/32-v040-experience.md:47` | 将 Team 的普通会话正交承诺延伸至另装且主动启用的独立预设，会排除用户已选定的第二入口。沿用旧共用开关与数据布局会误接另一工具或旧会话 | 对象挂错 | 仅重构线由 T15 #1、#2 明定产品扩展，05 分别说明适用对象。06 效力第 7 条限定组织语义，T15 #6 和 #7 分清 Web 开关与数据代际，保留本代重启恢复 | 已修 | 2026-12-18 |

## 4 证据边界

- 本卷只证明「登记与记账一致」，不证明冲突已找全。§3 的覆盖面等于扫描方法：以 `06` 的 A–E 五节 16 个子节、100 条编号条款为索引，逐条对 `docs/design/` 的 20–30、05、10、12 各篇做定点检索与逐行回读（扫描分三组并行，命中项由主 Agent 逐条回读被引用的 `path:line` 后才登记，未回读的不登记）；`docs/plans/**` 与 `packages/**` 只作「是否还有别的口径」的抽查，不作登记对象——它们是下层载体，按 T14 #1 以下层身份对待。2026-12-18 扩至 31、32 的目标契约。C10 对照 A1、C5、D、E 复核 05、22、27–32，按维护线和重构线分别判定。
- 未能核实：`06` 与实现的偏离只有 C1–C4 四条落在文档层可判定；`io`、`execution`、`dispose` 在代码里的实际行为由 `40` / `41` 取证，本卷不重复判定。E 节排除的议题（存储、并发、迁移、API、UI 布局）本卷不登记冲突——它们不在 `06` 的规范范围内，冲突概念不成立。
- 状态口径：`已排期` 表示处置已写清目标文件与改法、正文尚未改；`OPEN` 表示处置本身还要 owner 裁决（当前 0 条）；`已修` 表示目标正文已改且可在提交里核；`已裁决` 表示 owner 已就冲突给出取代结论（登记进 `04` 后本行改此状态）。本卷不产生产品断言，任何「已修」都必须有对应提交。
