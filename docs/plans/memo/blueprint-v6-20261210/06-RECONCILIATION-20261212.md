# 蓝图 v6 提案交叉复核：2026-12-10 之后 master 上发生了什么（2026-12-12）

> **日期**：2026-12-12 ｜ **状态**：复核记录，不改变提案效力 ｜ **性质**：`00`–`05` 的只读交叉复核，不裁决、不改那五卷正文。

## 1 这篇做什么

三件事：master 上的新事实、`00`–`05` 里因此过期的事实、§7 五个阻塞各自的现状与可关闭性。**本卷不新增提案结论**；与 `01`–`05` 冲突时以那五卷为准，本卷只记「那五卷写那句话时还不存在的事实」。逐条复核的读法：每条都给「提案怎么写的 / 现在是什么 / 差在哪」。

## 2 2026-12-10 之后 master 上的三次落地

| 落地 | 主题 | 机器面 | 对提案的意义 |
| --- | --- | --- | --- |
| PR #902（2026-12-10 合并） | 文档管理系统 + T14：`docs/design/06-core-design-specification.md` 成为产品形态与功能描述的**唯一权威**，冲突进 `dev/engineering/core-spec-control.md` §3 台账 | `docs/design/04-decision-register.md:406` 起的 T14 三条；`core-spec-control.md` §1–§3 的判定/状态闭集；`scripts/verify-core-spec.mjs` | 「生效条件 4（`docs/design/` 显式改写）」不再是自由改写：与 `06` 冲突要么登记 §3 并按 `06` 改，要么先改 `06`（走 §2 的 `R<n>` + sha256）。见 §3.3 |
| PR #903（2026-12-11 合并） | PTY 逐工具 shell lane + 逐次 PTY 审批：第 16 个 `team_*` 工具 `team_shell_task`；一次 allow 只跑一次任务终端 | `docs/design/22-capabilities-and-tool-io.md:181-223`（工具表第 16 行）、`:198`（一次 run 的顺序）；`docs/design/25-single-call-permission.md:426` 起的 §8；`packages/runtime/member-io-policy/src/approval-takeover.ts:445` | 阻塞 4 多第二个证人、阻塞 5 有了已发货形状，见 §4.4 / §4.5 |
| PR #904（本卷写作时在审） | fs 单文件精度：同一次调用的两层判据——Alpha.4 `{tool, resource}` 的 `kind:'exact'` 是真串等，io lane 的 locator 是子树根 | `docs/design/25-single-call-permission.md` §8 的两层说明；`packages/runtime/member-io-policy/src/path-rules.ts:136-142` | 把阻塞 4 的后果说硬了：删掉 `capabilities` 就是删掉**唯一**能说「精确到一个文件」的面，见 §4.4 |

## 3 提案里已经过期的事实（先改事实，再谈裁决）

### 3.1 工具数 15 → 16，且出处移位

`00-INDEX.md:32` 的保留行写「15 个 `team_*` 协调工具、Team mode 术语 | `docs/terminology.md:21`」。两处都过期：数量现为**十六**（十四份字面 spec + 两份同一工厂生成，`docs/design/05-product-definition.md:117` 的 T13 #9、`docs/design/22-capabilities-and-tool-io.md:12`、`:181-223`），而 `docs/terminology.md:21` 现在是「`memberId` 是禁用字段名」那一行，不是工具数那一行。

建议改法（不改提案结论，只修引用）：这一行拆成两条 —— 数量引 `05-product-definition.md:117`；术语引 `terminology.md` 的 vNext object model 行。第十六项不改变 v6 的任何语法判断，但改变 §2 删除 `capabilities` 时要交代的消费方数量：`team_shell_task` 是其中之一，见 §4.4。

### 3.2 `members[].id` 改名行现在有 owner 级出处

`00-INDEX.md:43` 把改名记成「与现行术语正名一致」。现在是更强的话：`docs/terminology.md:21` 逐字写 `memberId` 是 **Rejected field name at any depth in the frozen blueprint grammar**。改名这一条不再需要论证，只需要确认它带走的运行期命名空间（§4.1）。

### 3.3 生效条件 4 现在有机器面

T14 三条：`06` 是唯一权威（`docs/design/04-decision-register.md:406`）；与 `06` 冲突必须登记进 `core-spec-control.md` §3，判定是闭集（矛盾 / 中心更弱 / 中心更强 / 对象挂错）、状态是闭集（OPEN / 已排期 / 已修 / 已裁决）；`06` 的任何字节改动先在 §2 追加一行 `R<n>` + 新 sha256。

所以 `00-INDEX.md:16` 的第 4 条在执行上要加两句：v6 与 `06` 的冲突**逐条进 §3**，不是散在提案里；若 v6 需要改 `06` 的句子，先走 §2 记账。这不是新增生效条件，是把第 4 条从「改写」细化为「按 `06` 的效力规则改写」。

提案 §2 的替换表现在至少两条直接撞上台账现状：`core-spec-control.md` 的 C1（逐实例工具权限差异是 `06` C3.2/C3.3 的产品要求，中心集自己没有作者格，`docs/design/22-capabilities-and-tool-io.md:281` 逐字「落地需要新的实例级 IO 作者面」）与 `04-decision-register.md:151` 的 T4 #5（保留三信封族，不引入第三 envelope 或 super-envelope）。

## 4 §7 五个阻塞：逐条现状

| # | 阻塞 | 2026-12-10 的形态 | 2026-12-12 的新事实 | 现状 | 谁能关 |
| --- | --- | --- | --- | --- | --- |
| 1 | 身份：`members[].id` 是 `MemberInstance.id` 还是创建期 roster 槽位 | 命名二选一 | `06` C3.2/C3.3 要求逐实例工具权限可不同；v6 的实例 `ioCeiling?` 正是那个缺失的实例级 IO 作者面 | 仍是 owner 裁决，但代价已不对称，见 §4.1 | owner |
| 2 | v6 是否进入 `current-authority.json` 六字段 | 进 / 不进 | T14 之后「进权威」= 04 加带日期的 T-entry + `06` 冲突登记 + 正文改写，指针是最后一步 | 降级为收口顺序的终点，见 §4.2 | owner（或按 §4.2 归执行层） |
| 3 | 三处静默失配 | 三处按版本号分支 | 三处锚点逐字复核后**原样成立**，`#902`–`#904` 未触碰 | 技术问题，可自行关，见 §4.3 | 实现方 |
| 4 | `capabilities` 删除后由谁产出 operation 级权限面 | `capabilityPolicy` 是 deny-only，顶不上 | fs 单文件面 + `team_shell_task` 的一次 allow，两个证人 | 需要 owner 一个问题，见 §4.4 | owner |
| 5 | 编译期冻结与运行期逐调用如何对齐 | 「不对齐则运行期改权限只在档位粒度成立」 | `#903` 已发货「编译一次 + 逐调用在旁边咨询」的分工 | 问句应改写，可自行关，见 §4.5 | 实现方 + 提案作者 |
| 6 | （新）T4 #5 与 v6 删 `capabilities` 的直接冲突 | 未登记 | `04-decision-register.md:151` 的 T4 #5（2026-10-22）仍在册 | 需要一条带日期的取代记录，见 §4.6 | owner |

### 4.1 阻塞 1：从命名问题变成产品要求问题

提案写「两种答案决定运行期 `team_create_member` 的命名空间」。新增的约束在 `06` 一侧：C3.2「不能仅根据 Member Template 或工具名称决定所有实例的最终资源访问权限」、C3.3「同一 Template 创建的不同 Instance，可以具有不同的工具权限」。中心集当前的回答是**承认这是设计空白**：`22-capabilities-and-tool-io.md:281` 逐字写「按 `06` C3.2 / C3.3 的产品要求，逐实例的工具权限差异是必须成立的能力；当前语法没有 `instanceId` 维度的作者格……落地需要新的实例级 IO 作者面」，并指向 `core-spec-control.md` 的 C1。

v6 §2 的替换（`memberIoCeilings` 族 → 模板 `ioCeiling` + 实例 `ioCeiling?` 收窄，实例上界随 `members[]` 走）**就是那个作者面**。于是一旦采用它，`members[].id` 必须能在创建期命名实例——否则实例上界无处可放。答案因此几乎只剩一个：`members[].id` = `MemberInstance.id`。

仍属 owner（它改写运行期命名空间），但取舍不再是二选一：选 instance id，顺带关掉 `06` C1 的【设计空白】；选 roster 槽位，v6 自己还得再开一个实例寻址面。建议按前者收口，并在 `core-spec-control.md` §3 的 C1 行回填处置。

### 4.2 阻塞 2：顺序变了，指针退到最后一步

T14 之后「进权威」是一条流水线：`04-decision-register.md` 加一条带日期的 T-entry（当前裁决 + 出处 + 被取代的历史版本三件套）→ `06` 冲突逐条进 `core-spec-control.md` §3 → 若动 `06` 字节，先加 `R<n>` 与 sha256 → `docs/design/` 正文改写 → 最后才移动 `current-authority.json` 指针。

因此「v6 是否进入六字段」不再是开工前的闸门，而是收口时的最后一步。建议把它从 §7 的阻塞降级为收口顺序的终点；真正挡开工的是 §4.1、§4.4、§4.6 三条（它们互锁，见 §5）。

### 4.3 阻塞 3：三处锚点原样成立，可自行关闭

逐字复核（2026-12-12，master 含 `#902`/`#903`）：

- `packages/domain/blueprint/src/validate.ts:1789-1804`：`deriveContentHash` 按 `core.schemaVersion === BLUEPRINT_V5_SCHEMA_VERSION ? toHashableBlueprintV5(...) : core.schemaVersion === BLUEPRINT_V4_SCHEMA_VERSION ? toHashableBlueprintV4(...) : toHashableBlueprint(...)` 三元分发，两条注释都写明「断言由上面的分发解除」。v6 进来会落到 else 分支，用 v1–v3 的冻结投影打 hash —— 不报错，只是投影错。
- `packages/runtime/team-services/src/product-assembly.ts:731`：`MEMBER_IO_CEILINGS_SCHEMA_VERSIONS = Object.freeze([4, 5])`，逐字未变。
- `packages/runtime/src/plugin/vnext/centre-config.ts:68`：`parsed.schemaVersion === 5 && parsed.reviewRouting?.enabled === true`，仍是 `=== 5`。

判断：这不是裁决问题，是「加一条 v6 分支」的实现问题；风险是沉默，不是体量。建议关法：三处各加显式 v6 分支，或把它们换成一张「版本 → 投影 / 族集合 / 路由解析器」的表，再加一条 gate 断言「每个 `schemaVersion` 常量都有分发行」——后者更值，因为下一代会重复同样的失配。同批在 `05-product-definition.md` 与 `21-blueprint-language.md` 登记第四代。

### 4.4 阻塞 4：现在有两个证人，且删掉的是唯一的单文件面

**证人 A（fs）**。Alpha.4 的 operation 规则是 `{tool, resource}` + `matcher.kind`，`kind: 'exact'` 是**真正的字符串相等**（`packages/runtime/tool-admission/admission-kernel.ts:803` 的 `matcher.resource === resource`），而且 `exact | fingerprint` 这个 matcher 形状是 owner 级裁决（`04-decision-register.md:149` 的 T4 #3，2026-10-07）。io lane 的 locator 不是这个语义：locator 是**子树根**（`packages/runtime/member-io-policy/src/path-rules.ts:136-142`），一个文件 locator 同时覆盖 `<file>/...`（`25-single-call-permission.md` §8 已披露）。所以「精确到一个文件、读写分开」今天只有一条面能说。

**证人 B（shell 任务）**。`team_shell_task` 不接收 lane；一次 `run` 的顺序是：入口为该成员现造 operation scope → registry 把编译 lane 上的**一个** authored `ask` locator 移到 `allow` 并消费一次耐久 allow（`22-capabilities-and-tool-io.md:198`，实现在 `approval-takeover.ts:445` 的 `resolveAskClassOnCompiledLane`）→ 开独立任务 PTY → 立即返回 `taskId`。这是「operation 级的、逐次的、可审批的」面的第二个真实消费方。

`capabilityPolicy` 是 deny-only，两个证人都不是它能不能顶替的问题——它连「哪条规则覆盖哪个 resource」的语法都没有。给 owner 的问题因此只剩一个：**v6 是否保留一个 operation 规则族**（形状如 `{tool, resource, kind: exact|subtree|any}`，名字可改，例如 `permissionRules`），由它顶替 `capabilities.permissions`？

不保留 = 必须同时声明「单文件授权与逐次 locator 授权在 v6 不再可达」。那是产品能力削减，不是语法重排；且与 `06` C3 系列（工具权限要落到具体资源）相抵，登进 `core-spec-control.md` §3 时会被判「中心更弱」。

### 4.5 阻塞 5：已有发货答案，问句应改成「v6 是否承认这个分工」

`#903` 之后 master 的实际分工是**编译一次、逐调用在旁边咨询**，两边职责不重叠：

- 编译期：`compile.ts:136` 由输入内容派生 `revision`（内容寻址），`product-assembly.ts:1399` 调 `compileEffectiveIo` 产出 `binding.perTool`。冻结在代际上。
- 逐调用：两层，都不重新编译。其一，耐久 overlay 是「中心旁边的每调用收紧」——`overlay-decision.mjs:153` 的 provider，`:244-260` 每次调用 canonicalize 操作并 `overlay.latest(...)` 取最新代际（缓存键是代际，不是编译 revision）；其二，一次性 allow 在**已编译的 lane** 上消费（`approval-takeover.ts:445`），绑 `operationFingerprint`，只作用于该次调用。

所以「不对齐则运行期改权限只在档位粒度成立」这个判断已经过期：今天的答案不是把两个时钟对齐，而是**声明分工**——编译产物 = 上界与绑定（每代际一份），逐调用 = 只做两件事（收紧、消费一次 allow），两者都不得扩权。建议 v6 的 `03`/`04` 显式采用这个分工，并写明 `revision` 只是缓存键、不是判定源。这样阻塞 5 可自行关闭，剩下的只是把它写进提案正文。

### 4.6 新发现的第六个阻塞：T4 #5 与「删掉 `capabilities`」直接冲突

`04-decision-register.md:151` 的 T4 #5（2026-10-22，PR-review 裁决）逐字：「保留 Alpha.4 的三概念信封族（`teamHardEnvelope` / `permissionMutationEnvelope` / 模板 `capabilities.permissions`），不引入第三 envelope 或 super-envelope」。v6 §2 把第三条换成 `capabilityPolicy` + 两个区间信封，这是对 T4 #5 的直接废止。

按 `AGENTS.md` 的「最晚决策胜」，废止需要一条**带日期的取代记录**（`04` 里新增 T4 行，并把 #5 标 superseded 且写明替代出处），不能只靠口头同意；否则两套口径并存，正是 T14 #1 禁止的形态。

建议把它列为阻塞 6。它与阻塞 4 是同一个动作的两个说法：保留 operation 规则族 = 给 `capabilities.permissions` 换个名字与宿主字段，T4 #5 就被「改名 + 搬家」满足而不是被废止；一次裁决可以同时收掉两条。

## 5 建议的收口顺序（不等于裁决）

1. 修 §3.1 / §3.2 的事实：`00-INDEX.md:32` 拆行、`:43` 换出处。不需要裁决。
2. 关 §4.3：三处版本分发加 v6 行 + 一条「每个版本常量都有分发行」的断言。
3. 关 §4.5：把已发货的「编译一次 + 逐调用咨询」分工写进 `02`/`03`/`04` 的提案正文。
4. owner 一次裁决 §4.1 + §4.4 + §4.6：实例级 IO 作者面、operation 规则族存续、信封族记账。三条互锁，分开裁会互相打回。
5. 才谈 §4.2 的指针与 `00-INDEX.md:16` 的条件 4：先 `04` 的 T-entry + `core-spec-control.md` §3 登记（含 C1、T4 #5；若动 `06` 字节则先 `R<n>`），再改写 `docs/design/` 正文，最后移指针。

## 6 与 `04-ASK-AND-APPROVAL.md` 的一条必须写明的对照

`04` 的核心主张是「询问 = 模型申报的 `permission_ask` 载体 + 内嵌调用」，并把今天的「执行对象携带一次性收据」列为**方向相反**的替换。2026-12-12 的事实是：收据方向已发货且有法条——`25-single-call-permission.md:426` 起的 §8 写明一次 allow 只作用于该次调用、绑 `operationFingerprint`、拒绝面是闭合的 `APPROVAL_*` 族，并且它是十六个工具里唯一能表达「这一次、这个 locator、只跑一次」的面。

这不证明 `permission_ask` 更差，但把举证责任放到了它这一侧：`04` 需要说明 `permission_ask` 比「在已编译 lane 上消费一次 allow」**多买到什么**（可测的差异，不是形状偏好），否则它是在替换一个已被实测过的方向。建议 `04` 加一段逐项对照：买到了什么、丢掉了什么、`06` C2/C3 里的哪条要求只能由它满足。

## 证据边界

- 本卷只证明「在 master（含 `#902`、`#903`）的这棵树上，2026-12-12 读取时这些锚点逐字成立」。行号是定位线索，不是契约。
- `#904` 在本卷写作时在审，故按「两层判据」引用它的结论（Alpha.4 `exact` vs io lane locator），不把它的行号当契约。
- 本卷没跑任何验收：`05` 的 A1–A48 仍一条未执行。也没有回读 `06` 的 A–E 全文，只回读了 `core-spec-control.md` §1–§3 与 `04-decision-register.md` 的 T4/T13/T14。
- 未验证：若 v6 删除 `capabilities`，现有 `{tool, resource}` 规则的实际落点与条数（本卷只指出「不留 operation 规则族则单文件授权与逐次 locator 授权不可达」这一后果）；`capabilityPolicy` 能否无损承接 deny 方向。
- 本卷不产生产品断言。§4 的六条「现状」都是读代码与读文档得到的定位；§5 的顺序是建议，不是裁决。
