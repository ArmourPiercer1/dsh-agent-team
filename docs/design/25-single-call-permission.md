# 25 单次工具调用的权限如何计算

> 本篇承载 `04-decision-register.md` 的 4 条当前裁决：T3 #12 / #16、T5 #3、T11 #15，按单次判定式重排；逐主题台账是 04 的对应 T 行。本篇是判定式卷，不承载 T3 的层模型（见 `23-permission-layers.md`）。

覆盖：一次工具调用在判定点上的完整走向 —— 谁在什么时机进 `admit()`、`admit()` 的输入与 lane 匹配、返回 `Admission` 之后每个分支的结局、L2 耐久覆写的叠加位置与语义、效果合法性与批量全或无的设计要求与接线状态、以及两个平面在这一次调用上的落点。非范围：lane 本身如何被加载期算出来（见 24）、层级模型与三个信封族（见 23）、执行面与 sandbox（见 27）、审批案件的生命周期与控制请求（见 26）。

本文的权限分层名沿用 `CANON.md:121-135` 的 L0–L4 骨架：L3 是单次调用判定，L2 是 `permission_overlays` 表承载的耐久覆写。所有锚点相对仓库根，代码锚点按 2026-12-09 当前树回读，`docs/design/` 内的互引按本卷当前树复核。

## 1. 判定点：一次调用只有两个 `admit()` 调用点

### 1.1 宿主给出的三个时机

宿主按固定顺序执行：所有 `tools/pre-execute` 监听器 → 所有已注册的 guard → 工具体本身（`packages/runtime/src/plugin/vnext/admission-port.mjs:4-6`）。这两个阶段能力不同且都必须存在：guard 只能返回拒绝理由或不返回，没有 "allow"，所以下游无法把拒绝翻回许可，强制点因此放在 guard；pre-execute 监听器可以返回 `{kind: 'ask'}`，宿主会把它变成一次审批请求，而 guard 不能 ask（同上 `:6-10`）。这个分工是本章全部结论的物理基础：**判定（decide）在 pre-execute 完成，强制（enforce）在 guard 完成**。

### 1.2 `admit()` 是纯函数

`admit()` 的契约写在函数头：pure，无 I/O、无时钟、不改 binding；需要让判定依赖状态的调用方必须把状态作为参数传进来（`packages/runtime/src/plugin/vnext/admission.ts:432-435`）。输入是三个值：`binding`、`toolName`、`arguments`（`admission.ts:436-440`）。返回 `Admission`，是一个三值闭合联合：`{kind:'allow'}` / `{kind:'ask', reason}` / `{kind:'deny', code, reason}`（`admission.ts:316-319`）。注意它**不含**任何执行令牌、不含审批人、不含世代号 —— 这些不在判定值里。成员身份不作为匹配输入参与判定：`instanceId` / `agentId` 只进入持久事实记录（`admission.ts:328-341`），匹配读的是编译好的 lane；资源也不单独传参，而是由 `arguments` 按 `LOCATOR_KEYS` 抽出 locator（`admission.ts:197-198`、`:541`）。

### 1.3 两个调用点

| 调用点 | 所在函数 | 触发时机 | 锚点 |
| --- | --- | --- | --- |
| 调用点一 | `evaluate(exec)` | pre-execute 首次判定；guard 在 memo 缺失时也会再次调用它 | `admission-port.mjs:745` |
| 调用点二 | `recheck(entry, exec)` | guard 在即将进入工具体前，用此刻的 binding 重判 | `admission-port.mjs:1082` |

`evaluate` 自己有两个入口：pre-execute 监听器（`admission-port.mjs:1169`）和 guard（`:1290`）。`recheck` 有两个入口：无 capability 的普通 allow 路径（`:1305`）与有 capability 的批准路径（`:1317`）。所以一次分发里 `admit()` 至多被执行两次：pre-execute 一次；guard 一次。guard 那次可能经由 `evaluate`（memo 未命中时），也可能经由 `recheck`，但同一次分发里只会有其中一处真正判定 —— memo 命中时 `evaluate` 直接返回条目（`admission-port.mjs:724-730`）。

调用点一之前还有四个短路，它们不经过 `admit()`，但属于同一次调用的判定：

- `retired`：点已移除，返回无意见（`admission-port.mjs:1275`）。
- memo 命中且执行对象相同：直接复用上一次判定，因为宿主会对同一次执行咨询 guard 多次（`admission-port.mjs:724-730`）。
- memo 命中但执行对象不同：同一 `callId` 的第二次执行是重放，拒绝 `ADMISSION_REPLAY`（`admission-port.mjs:731`、`:630-634`）。
- Stop 已落地：在 lane 之前就拒绝，码为 `ADMISSION_STOPPED`，理由是"被操作员取消的调用不能被报告成车道拒绝"（`admission-port.mjs:732-736`、`:591-601`）。

### 1.4 `Binding` 里被判定读取的字段

`Binding` 是编译产物在运行时的投影，判定只读它，不重算任何 lane（`admission.ts:236-238` 的注释："The compiled lanes. Never recomputed here; `member-io-policy` produced them"）。逐字段：

| 字段 | 判定用途 | 锚点 |
| --- | --- | --- |
| `read` / `write` | 成员级 `fs.read` / `fs.write` 车道（天花板） | `admission.ts:237-238` |
| `perTool[tool].read/write` | 逐工具的 `EffectiveIo`；存在即优先于上面两条 | `admission.ts:243-262`、`:560-573` |
| `perTool[tool].network` | 逐工具网络轴，`'unsupported'` 也在此 | `admission.ts:257` |
| `network` | 绑定级网络轴；缺席不等于 allow | `admission.ts:241-242` |
| `perTool[tool].authorization` | 进程类工具的执行授权（`allow/ask/deny`），不是 I/O 车道 | `admission.ts:258-259`、`:250-252` |
| `perTool[tool].execution` | 声明的执行边界与实现来源 | `admission.ts:260-261` |
| `executors` | 组合对该边界报告的就绪事实；缺席 = unknown = 不就绪 | `admission.ts:263-270` |
| `workspaceRoot` | 省略 locator 时的实际 locator 基准 | `admission.ts:239-240`、`:220-223` |
| `policyGeneration` | 只进入拒绝/询问文案，不参与匹配 | `admission.ts:273-274` |

### 1.5 两个调用点看到的 binding 可能不同

调用点一在 `evaluate` 里通过 `resolveBinding(exec)` 取 binding 后立刻判定（`admission-port.mjs:744-745`）；调用点二在 guard 里重新 `resolveBinding(exec)`（`:1081-1082`）。`admission-port.mjs:1073-1078` 的注释把这件事写成规则：pre-execute 的判定是一个时刻而不是许可，ask 与工具体之间策略可能被重编译、成员可能被撤销、lane 可能被收窄，所以 guard 是工具体前最后一个位置，必须用**此刻**的 binding 重判。

### 1.6 执行顺序固定，且一次 allow 永不可复用

本章承载的另一条裁决（T11 #15，alpha4 治理阶段，`docs/design/04-decision-register.md:323`）是：单次操作的执行顺序固定为 **canonicalize → capability preflight → permission resolve → authority resolve → 若 ask 则走 approval chain**，而且**一次 allow 永不可复用**。顺序固定的理由是每一步的输入都是上一步的产物：资源必须先规范化，否则同一次调用的 deny 与 allow 会按两种写法各判一次；能力预检必须在权限判定之前，否则「没有这个能力」会被记成「没有这个权限」。不可复用是安全属性而不是优化——复用一次 allow 等于把一次审批扩成多次执行。

活路径上的落点：`admit()` 是权限判定的那一步（`packages/runtime/src/plugin/vnext/admission-port.mjs:745`），耐久覆写只在 lane 已放行之后才被问（`:759-771` 的注释逐字写明「the overlay is asked only about calls the lane would otherwise ALLOW」），一次性 grant 在授权到位时才铸造（`:751-752`、`:838`），并在 guard 阶段被 `binder.consume` 消费后**立刻置空**（`:1102-1111`，`entry.capability = undefined`）——即「不可复用」在活路径上由 consume-once 承载，不靠缓存状态。

## 2. `admit()` 内部：早退面、lane 匹配与 ask 的产生点

### 2.1 四条不查 lane 的早退面

`admit()` 不是"先看车道再看别的"，而是先按工具族分流，只有落到 I/O 轴的工具才进入 lane 匹配。

| 分支 | 条件 | 结论 | 锚点 |
| --- | --- | --- | --- |
| 无绑定 | `binding === undefined` | deny `ADMISSION_NO_BINDING` | `admission.ts:442-445` |
| 中心工具 | `toolName ∈ CENTRE_TOOLS`（15 个 `team_*`） | allow，不咨询任何 lane | `admission.ts:105-121`、`:447-449` |
| 宿主能力工具 | `toolName ∈ HOST_CAPABILITY_TOOLS`（8 个） | allow，其 I/O 是宿主服务自己的 | `admission.ts:162-173`、`:451-454` |
| 未分类工具 | `TOOL_AXES[toolName] === undefined` | deny `ADMISSION_TOOL_UNBOUND` | `admission.ts:468-470` |

无绑定这一支的注释值得单独抄出："THE UNWIRED RULE. Not 'no policy says no': there is no binding, so there is no governing authority for this call"（`admission.ts:443-445`）。缺席不是"没人反对"，而是"没有可依据的权威"。中心工具之所以不查 lane，是因为它们不是 I/O 操作：它们请求中心动作，权威在中心内部（Leader-only 检查、ControlService、投递）执行（`admission.ts:96-104`）。

### 2.2 MCP 与网络轴

MCP 工具名形如 `mcp__<server>__<tool>`，中心只能判断产品声明实际说过的一件事：该成员能否触达这个 server（`admission.ts:126-130`）。三种结局：server 名为空 → `ADMISSION_TOOL_UNBOUND`（`:457-460`）；网络轴不是 `allow` → `NETWORK_DENY`（`:461-465`）；否则 allow（`:466`）。`net.fetch` 轴同理，取 `perTool.network ?? binding.network`，不是 `allow` 就 `NETWORK_DENY`（`:543-550`）。两句拒绝文案都写明"unset axis is not a permission"（`:464`、`:548`）。

### 2.3 进程轴：执行授权而不是路径车道

进程类（`bash`、`pwsh`、`run_code`）走另一套判定。注释把算式固定为 `AdmitProcess = ToolAuthorized ∧ MemberValid ∧ SandboxReady ∧ BindingValid`，并声明三个输入都是编译期已存在的事实，三个 lane 不参与（`admission.ts:500-512`）。分支顺序：

1. `authorization` 或 `execution` 缺席 → `ADMISSION_EXECUTION_UNAUTHORIZED`（"ABSENCE IS NOT PERMISSION"，`:516-519`）。
2. `authorization === 'deny'` → `ADMISSION_EXECUTION_DENIED`，注释强调 deny 在任何 ask 与任何执行器检查之前胜出，因为"reviewer 绝不能被要求批准一个声明本身禁止的调用"（`:521-524`）。
3. 执行边界不在闭合词汇内 → `ADMISSION_EXECUTION_UNAUTHORIZED`（`:526-528`）。
4. 组合报告的执行器不是 `ready` → `ADMISSION_EXECUTOR_UNAVAILABLE`（`:530-534`）。
5. `authorization === 'ask'` → ask（`:536-537`）。
6. 其余 → allow（`:539`）。

`run_code` 更早一步被拒：它是 PTC 入口，按 owner 裁定属"本代不支持"的范围决策，拒绝发生在工具体之前，所以升级路径不可达（`admission.ts:472-498`）。这个拒绝带 `unsupported-by-product-ruling` 状态，与"缺 provider/配置错误"是可区分的两件事（`admission.ts:346-353`）。

### 2.4 lane 匹配：deny → ask → allow，无匹配 = deny

落到 `fs.read` / `fs.write` 轴之后，locator 由参数抽取；`grep`/`glob` 省略路径时默认成员 workspace root，因为"无 locator"不等于"不可判定"（`admission.ts:213-223`、`:541`）。locator 缺席则 `ADMISSION_NO_LOCATOR`（`:552-553`）。

逐工具条目存在时，用它；不存在时用绑定的 read/write 车道（`admission.ts:555-582`）。**逐工具条目存在但该轴没有编译值**时，拒绝 `ADMISSION_AXIS_UNSUPPORTED`，不允许天花板"填上编译器留下的洞"（`:561-563`，注释明确纠正了曾经的 `perTool?.read ?? binding.read` 读法）。

函数主体只有五行，顺序即法律：显式子树的 deny 先赢；然后 ask（永不提升为 allow）；然后 `mode === 'all'`；然后覆盖该 locator 的 allow；**没有 allow 覆盖 = deny —— "absence of an allow is never permission"**（`packages/runtime/member-io-policy/src/path-rules.ts:127-142`）。同一文件另有 `laneCoversAsk`，用于单独判断某个 locator 是否落在 ask 半边，因为只读 allow/deny 两半会把"要求审批"的位置静默提升成 allow（`path-rules.ts:108-122`）。

### 2.5 ask 只从三个地方产生

`admit()` 全函数只有三处返回 ask，且都来自编译期写好的作者规则，没有一处来自运行时权威计算：

| # | 产生条件 | 锚点 |
| --- | --- | --- |
| 1 | 进程轴 `authorization === 'ask'` | `admission.ts:536-537` |
| 2 | 逐工具车道 `matchLocator(compiled, locator) === 'ask'` | `admission.ts:565-569` |
| 3 | 绑定车道 `matchLocator(binding.read/write, locator) === 'ask'` | `admission.ts:574-579` |

三者共享同一种文案形状：`<axis> <locator> requires approval under policy generation <g>`（`admission.ts:537`、`:569`、`:579`）。设计侧的 ask 产生链是四步（resolver 产生 ask → 权威解析算最小审批人 → 路由选当前审查权威 → 兼容载体填请求种类），原文见 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:445-448`。代码侧只落实了第一步（产生 ask），且产生者不是 resolver，而是 `admit()` 的上述三处；权威解析、路由与载体三步在活路径上没有对应实现（活路径的 ask 消费者是控制面请求与一次性 grant，`packages/runtime/src/plugin/vnext/admission-port.mjs:12-24`、`:804-842`；2026-12-11 起另有编译 lane 上的一个生产消费者，见 §8）。

## 3. `Admission` 之后的四个分支结局

`admit()` 返回的 `Admission` 不是最终决定。`admission-port.mjs:746-750` 写明：`admit` 可以答 ask，而一个本端口无法变成可消费批准的 ask 就是拒绝，所以事实与结算必须记录**被强制**的拒绝，而不是被推翻的 ask。真正的决定值放在 `decision` 变量里，初始化为 `admission`（`:750`）。

### 3.1 allow

lane 或早退面给出 allow 之后，端口先问 L2 覆写（`admission-port.mjs:771`，详见第 4 节）。覆写不否决时，`commit` 把决定写成事实记录（`:664-675`），并把 memo 条目设为 `preExecute: {kind:'allow'}`、`guard: undefined`（`:704-713`）。guard 阶段该条目走无 capability 分支：先 `recheck`，无漂移则把结算推进到 RUNNING 并放行（`:1304-1315`）。

- 模型看到什么：工具体的正常输出；如果这次调用是在一次 durable 批准下跑的，还会多一段 `[team-approval]` 证据块（`admission-port.mjs:30-37`、`:111-116`）。
- 谁记录：`record(invocationFactsOf(...))`，一次调用一条记录，包括 allow（`admission-port.mjs:25-28`、`:664-675`）。
- 谁恢复：无需恢复；allow 是一次性的判定，guard 会重判一次。

### 3.2 ask

ask 的结局取决于端口拿到了哪些能力，三分支写在 `admission-port.mjs:804-842`：

| 分支 | 条件 | 结局 | 锚点 |
| --- | --- | --- | --- |
| 无审批能力 | `grants === undefined` 或 `binding === undefined` | 改写成 deny `ADMISSION_ASK_UNWIRED` | `:805-808` |
| 有耐久审批权威 | `approvals.request` 是函数 | 交回 `{ask}`，由 pre-execute 完成 | `:809-813` |
| 宿主原生 ask | 其余 | 铸造一次性 grant；铸不出则拒绝 | `:815-841` |

"有耐久审批权威"这一支不返回给宿主：pre-execute 监听器拿到 `first.ask` 后 `await completeAsk(...)`，只有完成后的 `preExecute` 才返回（`admission-port.mjs:1169-1179`）。`completeAsk` 依次检查中心是否已关闭（`:857-860`）、成员身份是否完整（`:861-870`），把 ask 记成 Control 请求并等待耐久决定，最后 `commit` 一个 **allow 且 `wanted: 'ask'`** 的决定（`:1028-1041`，注释："the enforced decision is an allow whose fact keeps `laneDecision: ask`"）。

"宿主原生 ask"这一支则把 `preExecute: {kind:'ask'}` 交给宿主（`admission-port.mjs:699-701`），同时把铸造好的 capability 附在 memo 条目上（`:843-848`）。宿主把 ask 变成审批提示；guard 阶段该条目走有 capability 分支，先 `recheck` 再 `spend`（`:1316-1330`）。

- 模型看到什么：耐久审批路径下，模型先等待、再看到工具输出加审批证据块；宿主原生路径下，模型看到的是宿主自己的审批交互。
- 谁记录：`commit` 记录一次；被批准的 ask 记录的是 allow + `laneDecision: 'ask'`（`admission-port.mjs:669-670`）。
- 谁恢复：审批权威（ControlService）恢复挂起；端口用 `pending` 表避免同一执行被重复问一次（`:1161-1164`）。

### 3.3 deny

lane 拒绝或早退面拒绝时，`commit` 走 deny 分支：把 `code` 拼进 reason，写成 `${code}: ${reason}`（`admission-port.mjs:693-698`）。注释解释了为什么必须带码："a refusal that reads like prose cannot be grepped or counted, and cannot be told from a body failure later"（`:694-696`）。

- 模型看到什么：这条 reason 作为工具结果错误文本，模型据此知道被拒以及拒绝码（`:694-697` 提到 "the model and the durable `tool/result` see"）。
- 谁记录：一条 deny 事实；结算按 store 自己的规则把出生即拒绝的记录关闭为 REFUSED（`:656-660`）。
- 谁恢复：不恢复。deny 是终局，重放会被 `ADMISSION_REPLAY` 挡住（`:630-634`）。

### 3.4 guard-blocked

guard 的签名决定了它只能返回拒绝理由或什么都不返回（`admission-port.mjs:6-10`）。"guard-blocked"因此不是 `Admission` 的第四个值，而是**已经判定过 allow 的调用在工具体前被 guard 拦下**这一类结局，共有五种来源：

| 来源 | 条件 | 码/文案 | 锚点 |
| --- | --- | --- | --- |
| Stop 后置 | allow 已定，Stop 在 guard 前落地 | `ADMISSION_STOPPED`，结算按 CANCELLED 关 | `:1278-1283`、`:1244-1270` |
| 中心关闭 | 未判定过的调用到达已关闭中心 | `ADMISSION_MEMBER_CLOSED` | `:1284-1289`、`:603-628` |
| ask 未完成 | ask 到达 guard 时没有记录在案的批准 | `ADMISSION_APPROVAL_PENDING` | `:1291-1297` |
| 重判漂移 | `recheck` 得到的 kind 与预执行时不同 | `ADMISSION_RECHECK_<KIND>` | `:1079-1092`、`:1305-1306`、`:1317-1318` |
| grant 花不掉 | 批准后策略世代变了等 | `ADMISSION_GRANT_<CODE>` | `:1319-1325`、`:1148-1150` |

被 guard 拦下的调用**不进入工具体**，且拒绝本身要留痕：`refuseBeforeBody` 会在结算里追加一条新的耐久 deny 决定，同一个 `callId`、同一个 `executionId`、同一个拒绝它的策略世代，而原先那条 allow 不被改写 —— "both decisions are the history"（`admission-port.mjs:1043-1053`、`:1054-1070`）。若这条 deny 也写不下去，调用仍然被拒，持久化故障单独上报（`:1050-1052`）。

- 模型看到什么：guard 的理由字符串，作为工具错误文本；理由本身已经带码。
- 谁记录：二次决定，allow 与 deny 两条并存。
- 谁恢复：不恢复；下一次分发会重新走 pre-execute。

### 3.5 三种"拒绝"不是一回事

同一篇里同时存在三套拒绝语义，混写会把可观测面弄错：

- **lane 拒绝**：判定阶段的值，`Admission.kind === 'deny'`，码是 `LANE_DENY`/`NETWORK_DENY`/各 `ADMISSION_*` 拒绝码（判定值联合在 `admission.ts:316-319`，码集本身在 `:314`）。
- **端口改写**：ask 因缺少审批能力被改写成 deny（`admission-port.mjs:808`），或 overlay 故障/命中被改写成 deny（`:780-795`）。
- **guard 拦截**：判定结果为 allow 的调用在工具体前被拦，码是 `ADMISSION_RECHECK_*`/`ADMISSION_GRANT_*`/`ADMISSION_STOPPED` 等（`:1088`、`:1148`、`:1259`）。

另有一个同名但不同层的词：团队工具自己的 last-mile guard 会返回 `blocked` 结果类型，理由集合是闭合的（`packages/tools/src/guard.ts:19-25`，结果联合见 `packages/tools/src/types.ts:102-126` 的 `blocked` 一项）。它管的是团队工具的操作许可消费，不是本章 `admit()`/`tools.guard` 的准入判定；两者同名，层级不同。

## 4. L2 耐久覆写的叠加位置与语义

### 4.1 位置：只在 lane 已经放行之后

叠加点只有一处：`if (admission.kind === 'allow' && typeof overlayDecision === 'function')`（`packages/runtime/src/plugin/vnext/admission-port.mjs:771`）。注释把顺序写成明文规则：overlay 只在车道本来会放行的调用上被询问，因此它永远不能把 ask 升级为 allow；抛错按拒绝处理而不是"没有意见"（`:758-761`）。覆写本身是"紧挨着车道结论的限制器，永远不是第二个权威，且只能移除权威"（`:753-757`）。

三种结局：

| overlay 的答案 | 端口动作 | 事实里的 `overlayOutcome` | 锚点 |
| --- | --- | --- | --- |
| 抛错 | deny `ADMISSION_OVERLAY_FAULT` | `fault` | `:780-787` |
| `'deny'` | deny `ADMISSION_OVERLAY_DENY` | `deny` | `:789-795` |
| `'no-opinion'` 或 `undefined` | 维持 allow | `no-opinion` | `:796-801` |

`ADMISSION_OVERLAY_DENY` 的条件里还有 `decision === admission`（`:789`）：只有当此刻的 `decision` 仍是 lane 给出的 allow 时才改写，避免覆盖前一步已经写入的其它拒绝。

### 4.2 deny-only：它不能表达 allow，也不表达 ask

overlay 的返回域是 `'deny' | 'no-opinion' | undefined`，模块头明确写：ask 与 allow 的 overlay 规则不在此表达，因为端口的契约是"限制，或显式弃权"；持久 allow 永远不能加宽编译车道，持久 ask 也不会被这个模块转成 deny（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:30-37`）。解码侧同样如此：`viewOf` 只收 `effect === 'deny'` 的规则，其余静默跳过（`:72-83`），但不合法资源的 deny 规则会抛错而不是丢弃 —— "dropping a durable deny rule would silently retire it"（`:61-65`、`:74-80`）。

这与 CANON 对 L2 的定性一致：overlay 是 deny-only，能表达 allow/ask 的只有 L1 的编译结果（`CANON.md:127-129`）。设计侧则把最新快照当成完整规则集（allow/ask/deny 都可能出现），所以"持久 allow 在活路径上无决策侧效果、持久 ask 被忽略"是两种模型混用的结果（完整快照模型见 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:345-346`）。因此 `06` C2.1 的「任意改变」只约束**变更完成后的目标权限落在哪一层**，不改变实现路径上的两个事实：持久 allow 不能加宽编译车道，放宽必须过 L0 扩张审批（登记见 `dev/engineering/core-spec-control.md` 的 C5）。

### 4.3 按世代缓存规则视图，每次调用重读行

- 行按调用重读：`prepare` 每次执行都 `await overlay.latest({teamSessionId, memberInstanceId})`（`overlay-decision.mjs:247`）。
- 视图按世代缓存：`views.get(generation)`，未命中才 `viewOf(snapshot)` 并写入（`:249-253`）。模块头把理由写成规则："THE ROW IS READ PER CALL, THE RULE VIEW IS CACHED PER GENERATION"，缓存不能以绑定的编译修订为键，否则会继续供应变更前的规则（`:24-29`）。
- 世代本身是缓存键，不是判词：快照缺失时返回 0，快照在场而世代不是有限非负数则抛错（`overlay-decision.mjs:86-96`，`:88` 返回 0、`:90-93` 抛错）。
- 异步/同步切分：`prepare(exec)` 在中心监听器**之前**注册的监听器里跑，把行与规范操作按调用解析一次、存在参数对象下；同步的 `decide(facts)` 只读该条目并调用冻结的 resolver（`overlay-decision.mjs:11-22`、`:263-288`）。注册点在 `packages/runtime/src/plugin/vnext/agent-bindings.mjs:1859-1883`。

### 4.4 设计后果：lane 判 ask 的调用永不评估耐久 deny

这是本章必须写明的推论，依据是上文的**条件顺序**而不是任何单条注释：

1. overlay 的调用被 `admission.kind === 'allow'` 守卫（`admission-port.mjs:771`）。
2. lane 判 ask 时，端口进入 `:804-842` 的 ask 分支，不再回到 `:771`。
3. 批准之后执行的调用，其 guard 阶段只调 `recheck`，而 `recheck` 只重跑 `admit()`（`admission-port.mjs:1079-1082`），不重跑 overlay。
4. `recheck` 比较的是 kind 是否仍等于 `wanted`（`:1083`）；被批准的 ask 期望 `'ask'`，而 lane 仍答 ask，于是"无漂移"（`:1080`）。
5. 执行前的 `spend` 只校验 grant 的身份与 `policyRevision`（`:1101-1110`）；overlay 的 `metadata.generation` 与绑定的 `policyGeneration` 是两个独立代数（`overlay-decision.mjs:24-29`），因此 overlay 变更不触发 `CAPABILITY_REVISION_MISMATCH`。

结论：**一条 lane 判 ask 的调用，从判定到执行都不会评估 L2 的耐久 deny。** 它意味着三件事，逐条陈述：

- 在"作者规则 ask + 持久 deny 同时覆盖同一 locator"这个输入组合上，实际结局是**去问审批人**，而不是直接拒绝。设计侧的格运算是 deny 优先（`deny < ask < allow`，四例见 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:927-930`），两者方向不同。
- 治理方在这个调用等待审批期间写入的 deny，不改变这次调用的判定；该调用仍按审批结果执行。
- 唯一还能拦住它的是 guard 的 `recheck`，但 `recheck` 只看 lane，所以它拦不住只在 overlay 里出现的 deny。

同一份观察在设计侧的对照是：代码的 ask 在 overlay deny 存在时仍会走审批，因为 overlay 只在 allow 后评估；设计里 deny 与 ask 在格上取 min（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:927-929`）。

【设计空白】设计把持久规则描述成与编译规则同格的一份完整规则集（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:345-346` 把写入建模为构建计划中的完整快照），没有规定"编译车道 + 每调用限制器"两段式叠加的执行顺序。拆分后的顺序决定了 ask 与 deny 谁先被看到，而这个顺序在设计条文里没有落点；本节只能给出代码顺序及其后果，不能替设计补一条规则。

### 4.5 overlay 与 `permissionPlane.decisions` 的关系

`permissionPlane.decisions` 是完整的合并判定器：装配时用 `createPermissionDecisionLane`，注入 overlay 仓储、内核的载体语法解析器与内核自己的纯有效答案（`packages/runtime/src/plugin/permission-plane.ts:283-291`）。它**没有生产调用者**：`root.ts` 里唯一提到它的是构造期填引用的一段注释（`packages/runtime/src/plugin/vnext/root.ts:926-934`），而实际活路径用的是 `overlay-decision.mjs` 这个 deny-only 限制器（`agent-bindings.mjs:1859-1883`、`:1899-1900`）。`root.ts:931` 那句"the live glue consults `permissionPlaneRef.current.decisions` at the pre-execute decision point"描述的是过期状态。

【实现空白】完整合并判定器已构造但无生产读者，单次调用因此只得到 deny-only 的覆写。逐条状态见 `40-implementation-status.md:157`（`IS-33`：全仓 `.decisions.decide` 只命中测试文件，生产目录为零）与同文件 `:241-252` 的分布表（`:243` 表头、`:245-251` 数据行）；差异落层的归类见 `41-audit-findings.md:208`（`IS-34`：`root.ts:931` 的注释断言与实际接线相反），该条在 41 汇总表里的行是 `:514`（正文对读见 `40-implementation-status.md:350-354`）。

## 5. 效果合法性与批量全或无：设计要求与接线状态

### 5.1 设计要求

设计对一次调用携带多个 Effect 时的要求，原文分四处，逐条引用其锚点（不转述为规范）。**当前裁决**：逐 `EffectSet` 的审批系统是**明确非目标**、不得复活——ADR 把它列入 D1 的九项非目标（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:41`），过渡计划把「逐 EffectSet 系统」写进禁止项、把既有 `EffectSet` 实现归入只继承测试与证据经验的 C 类、并禁止「为复用旧模型而重新引入 `EffectSet`」（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:85`、`:96`、`:98`）；当期的有效交付范围是唯一的 read/write/network 三轴交集（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:17`）。因此下面四条与 §5.2 是**历史设计要求与其实现形状**，不是待接线的当期需求；被取代的版本是 `alpha5-tool-io-governance` 阶段把 `EffectSet` 当作交付范围的旧口径（`docs/plans/memo/alpha5-tool-io-governance/alpha5-s0-pr0-pr8-implementation-plan.md:85-95`）。

- 从工具调用、文件读写/目录/metadata、网络目的地与 domain reference 建立不可变 `RequestedEffectSet`；一次调用多个 Team Ask 使用**同一逻辑 Alpha.4 ApprovalCase**，每个 Effect 独立检验 reviewer 的审批位置和 Envelope 覆盖，"不用简单取最大 rank 代替合法性"（`docs/plans/memo/alpha5-tool-io-governance/alpha5-s0-pr0-pr8-implementation-plan.md:85`）。
- 禁止批准包含确定 deny/undetermined Effect 的请求（同文件 `:87`）。
- 测试项包含"批量 Effect 中任一超天花板整组拒绝"（同文件 `:91`）。
- PoC-2 明确不给"每 Effect 分散批准后拼凑执行"的旁路（同文件 `:95`）。

同一套法律在实现文件头被逐句固定：每个 Effect 独立检查 `mayReview` 与 `grantCeiling`；覆盖部分 Effect 的批量批准必须**整组拒绝**，没有"批准已覆盖子集并执行"；最高 rung 只是**一个案件开启的位置**，永远不是让每个 Effect 合法的东西（`packages/runtime/tool-admission/approval-case.ts:1-34`）。

### 5.2 实现的形状

| 函数 | 做什么 | 锚点 |
| --- | --- | --- |
| `evaluateEffectSetExpansion` | 逐 Effect 求扩张平面上界，分入 allowed / needsApproval / policyDenied；一个 undetermined 就让整个请求 unapprovable | `approval-case.ts:179-206` |
| `planEffectSetApproval` | 为需审批的 Effect 逐个算 rung，在最高 rung 开**一个**案件 | `approval-case.ts:238-262` |
| `toolAskApprovalCaseId` | 案件身份 = 团队 + 实例 + 效果集指纹 + 权威世代，绝不含 `callId` | `approval-case.ts:226-236` |
| `verifyEffectSetApproval` | 执行时逐 Effect 重验：文档读不出、undetermined、reviewer 位置不合法、rung 上升、reviewer 自身天花板不足，任一不满足即 stale | `approval-case.ts:446`、`:478-516` |

批量全或无的判词在 `approval-case.ts:513` 的 stale 理由里："envelope coverage is checked per effect, and a batch is all-or-nothing (no partial-run of a covered subset)"。`undetermined` 的整组失败在 `:484-486`：一旦某 Effect 在执行时变得不可判定，曾经覆盖它的批准不再存活。

### 5.3 接线状态

【实现空白】上述实现整包未接线，而且按 §5.1 的当前裁决它**不应被接线**：桶文件自述 `DORMANT-BY-DEFAULT like its siblings: no shipped glue imports this barrel yet`（`packages/runtime/tool-admission/index.ts:30-32`），导出的 `evaluateEffectSetExpansion` / `planEffectSetApproval` / `verifyEffectSetApproval` 因此在活路径上无人调用（`index.ts:49-57`）。活路径消费的是 `admit()` 的**单 Effect** 判定：一次调用一个 locator、一个 kind，没有「效果集」这个概念（`admission.ts:436-440`、`:541-582`）——这是裁决后的实现形态，不是缺口；把该桶接进活路径等于复活被禁止的系统，属回归。

逐条状态见 `40-implementation-status.md:163`（`IS-39`：per-effect 合法性 + 批量全或无，模块完整、无生产 import）与同文件 `:174-176` 的三条共用检索说明；整包休眠另记在 `:160`（`IS-36`），分布表在 `:241-252`。归类清单见 `41-audit-findings.md:507`。

### 5.4 活路径上"合法性"由谁负责

活路径没有代码判据：ask 被消费成一次控制面请求，人工或 Leader 的决定落成耐久决策行，端口只负责铸造并消费一次性 grant（`admission-port.mjs:12-24`）。观察的实质是：端口只把 ask 记成耐久 Control 请求并等待决定、再铸一次性 grant，合法性由谁审谁负责，不由代码算；编译 lane 上的那一个生产消费者（§8）同样只消费既有决定，不计算合法性。Alpha.6 案件路径补上了阶梯与路由，但仍没有逐 Effect 的 `grantCeiling` 检查（`packages/runtime/operation-permission/approval-routing.ts:40-46` 只做阶梯翻译、不读文档）。

## 6. 判定树

### 6.1 主判定树（`admit()` 内，输入组合 → 结论 → 锚点）

结构化文本，缩进表示分支层级；`A*` 是分支编号，仅用于本节内部交叉引用。

```
admit({binding, toolName, arguments})                       admission.ts:436-440
├─ A0  binding === undefined
│      → deny ADMISSION_NO_BINDING                          admission.ts:442-445
├─ A1  toolName ∈ CENTRE_TOOLS（15 个 team_* 工具）
│      → allow（不咨询任何 lane）                            admission.ts:447-449
├─ A2  toolName ∈ HOST_CAPABILITY_TOOLS（8 个宿主能力工具）
│      → allow（I/O 属宿主服务）                             admission.ts:451-454
├─ A3  toolName 以 mcp__ 开头
│   ├─ A3a server 名解析不出 → deny ADMISSION_TOOL_UNBOUND    admission.ts:457-460
│   ├─ A3b 网络轴 ≠ 'allow'  → deny NETWORK_DENY              admission.ts:461-465
│   └─ A3c 网络轴 = 'allow'  → allow                          admission.ts:466
├─ A4  TOOL_AXES[toolName] === undefined
│      → deny ADMISSION_TOOL_UNBOUND                          admission.ts:468-470
├─ A5  toolName === 'run_code'
│      → deny（PTC 码 + unsupported-by-product-ruling）       admission.ts:496-497
├─ A6  axis === 'process.exec'（bash / pwsh）
│   ├─ A6a authorization 或 execution 缺席
│   │      → deny ADMISSION_EXECUTION_UNAUTHORIZED            admission.ts:516-519
│   ├─ A6b authorization === 'deny'
│   │      → deny ADMISSION_EXECUTION_DENIED                  admission.ts:521-524
│   ├─ A6c executionBoundary ∉ 闭合词汇
│   │      → deny ADMISSION_EXECUTION_UNAUTHORIZED            admission.ts:526-528
│   ├─ A6d executors[boundary] ≠ 'ready'
│   │      → deny ADMISSION_EXECUTOR_UNAVAILABLE              admission.ts:530-534
│   ├─ A6e authorization === 'ask'  → ask                     admission.ts:536-537
│   └─ A6f 其余                     → allow                   admission.ts:539
├─ A7  axis === 'net.fetch'
│   ├─ A7a network ≠ 'allow' → deny NETWORK_DENY              admission.ts:546-548
│   └─ A7b network = 'allow' → allow                          admission.ts:550
└─ A8  axis ∈ {fs.read, fs.write}
    ├─ A8a locator 缺席（且非 grep/glob 默认）
    │      → deny ADMISSION_NO_LOCATOR                        admission.ts:552-553
    ├─ A8b perTool[toolName] 存在
    │   ├─ A8b1 该轴编译值缺席 → deny ADMISSION_AXIS_UNSUPPORTED
    │   │                                                  admission.ts:561-563
    │   └─ A8b2 matchLocator(perTool[tool].read|write, locator)
    │       ├─ 'deny'  → deny LANE_DENY（逐工具车道）        admission.ts:570-571
    │       ├─ 'ask'   → ask（产生点 2）                     admission.ts:568-569
    │       └─ 'allow' → allow                               admission.ts:566-567
    └─ A8c perTool 缺席 → matchLocator(binding.read|write, locator)
        ├─ 'deny'  → deny LANE_DENY（绑定车道）              admission.ts:580-581
        ├─ 'ask'   → ask（产生点 3）                         admission.ts:578-579
        └─ 'allow' → allow                                   admission.ts:576-577
```

`matchLocator` 自身的子判定（A8b2 / A8c 的下沉）：deny 子树命中 → `deny`；ask 命中 → `ask`；`mode === 'all'` → `allow`；allow 覆盖 → `allow`；否则 → `deny`（`packages/runtime/member-io-policy/src/path-rules.ts:136-142`）。

### 6.2 覆写与 ask 消费树（`Admission` 之后）

```
B0  admission.kind === 'allow'                              admission-port.mjs:771
├─ B0a 未注入 overlayDecision 端口 → 不评估，allow
├─ B0b overlay 抛错
│      → deny ADMISSION_OVERLAY_FAULT                       admission-port.mjs:780-787
├─ B0c overlay 答 'deny'（且 decision 仍是这个 allow）
│      → deny ADMISSION_OVERLAY_DENY                        admission-port.mjs:789-795
└─ B0d overlay 答 'no-opinion' / undefined
       → allow，事实记 overlayOutcome='no-opinion'           admission-port.mjs:796-801
B1  admission.kind === 'ask'                                admission-port.mjs:804
├─ B1a grants 或 binding 缺席
│      → deny ADMISSION_ASK_UNWIRED（ask 无法变成可消费批准） admission-port.mjs:805-808
├─ B1b approvals.request 存在
│      → 交回 {ask}；pre-execute await completeAsk
│        ├─ 中心已关闭 → deny ADMISSION_MEMBER_CLOSED        admission-port.mjs:857-860
│        ├─ 成员身份不完整 → deny ADMISSION_MEMBER_UNIDENTIFIED
│        │                                                admission-port.mjs:861-870
│        └─ 审批通过 → allow 且 wanted='ask'（记录 laneDecision='ask'）
│                                                    admission-port.mjs:1028-1041
└─ B1c 其余（宿主原生 ask）
       ├─ member 取不到 → deny ADMISSION_MEMBER_UNIDENTIFIED  admission-port.mjs:819-825
       ├─ grant 铸不出  → deny ADMISSION_GRANT_UNMINTABLE     admission-port.mjs:835-836
       └─ 铸出            → preExecute {kind:'ask'} + capability
                                                      admission-port.mjs:699-701、:843-848
B2  admission.kind === 'deny'
       → deny（reason = code + ': ' + reason）              admission-port.mjs:693-698
```

### 6.3 guard 阶段树（工具体之前）

```
G0  retired → 返回无意见（undefined）                        admission-port.mjs:1275
G1  memo 命中同执行对象 且 Stop 已落地
      → 返回 ADMISSION_STOPPED，结算按 CANCELLED 关          admission-port.mjs:1278-1283
G2  memo 缺席 且 中心已关闭
      → 返回 ADMISSION_MEMBER_CLOSED                        admission-port.mjs:1284-1289
G3  evaluate 返回 {ask}（无人 await 的 ask 到达这里）
      → 返回 ADMISSION_APPROVAL_PENDING                     admission-port.mjs:1291-1297
G4  条目已有 guard 结论 → 原样返回（拒绝不会被二次判定改写） admission-port.mjs:1299-1301
G5  无 capability（普通 allow）
    ├─ recheck 漂移 → ADMISSION_RECHECK_*                   admission-port.mjs:1304-1306
    └─ 无漂移 → 结算推进 RUNNING，放行进入工具体             admission-port.mjs:1307-1314
G6  有 capability（被批准的 ask）
    ├─ recheck 漂移 → ADMISSION_RECHECK_*                   admission-port.mjs:1316-1318
    ├─ spend 失败   → ADMISSION_GRANT_*（不烧掉未使用的 grant） admission-port.mjs:1319-1325
    └─ spend 成功   → 结算推进 RUNNING，放行                 admission-port.mjs:1326-1330
```

### 6.4 不可达组合：lane ask + 耐久 deny

```
D0  lane 答 ask 且 L2 存在覆盖同一 locator 的 deny 规则
    ├─ 在 admit() 内：无此分支 —— admit 不认识 overlay        admission.ts:436-583
    ├─ 在 B0：不可达 —— B0 的前件是 admission.kind === 'allow' admission-port.mjs:771
    ├─ 在 B1：不评估 overlay —— 走审批消费                    admission-port.mjs:804-842
    ├─ 在 G5/G6：不评估 overlay —— recheck 只调 admit()       admission-port.mjs:1079-1092
    └─ 实际结局：去问审批人；批准后执行，且全过程无 L2 deny 评估
```

这一格是"设计有、代码不可达"的组合：格运算与代码条件顺序在这里相反（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:927-929` 对 `packages/runtime/src/plugin/vnext/admission-port.mjs:771`）；40/41 的现有条目没有点名这一格：40 的 `IS-45`（`40-implementation-status.md:169`）记的是持久 allow 无决策侧效果，41 的 `7.3`（`41-audit-findings.md:385-397`）记的是治理介入审批后挂起的调用永不恢复 —— 两者都不涉及 ask 与耐久 deny 谁先被评估。本章未找到更具体的既有登记条目。

## 7. 两个平面在单次调用上的落点

### 7.1 平面定义（不得合并）

- 审批平面：**没有匹配规则 = 不做任何收窄**（absence imposes no narrowing）。
- 扩张平面：**没有匹配规则 = 没有扩张授权**（fail-closed）。

两句都必须留，且 `{rules: []}` 这个输入在两张平面上同时给出"零扩张 + 零收窄"（`CANON.md:85-87`）。层级模型侧的对应职责在 23（23 写层与可表达性，不推导算式）。

### 7.2 各自负责什么

| 平面 | 在单次调用上回答的问题 | 缺席语义 | 设计锚点 |
| --- | --- | --- | --- |
| 审批平面 | 这次 ask 该由谁批、他的文件是否收窄了这次操作 | 无规则 = 不收窄 | `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:313` |
| 扩张平面 | reviewer/Leader 能否把授权扩张到这次操作 | 无规则 = 无授权 | `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:195`、`:926` |

设计把两个函数分开命名并明确"这一个清单曾把两个平面写成一个查找"是错误：`effectiveAuthorityCeiling` 是扩张平面查找（无匹配 ⇒ `no-authority`），`narrowingForApproval` 是审批平面查找（无匹配 ⇒ meet 的单位元，永不 `no-authority`）（`docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:140-141`）。同一处还给了反面禁令："Fail closed on no match" 不是全局规则，不得当作一条实现（`docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md:23`）。

### 7.3 在这一次调用上，谁负责不收窄、谁负责不扩张

- **不收窄由审批平面负责**：一次调用被判 ask 之后，reviewer 的文档只按"有无匹配规则"决定是否收窄这次操作；缺席不构成拒绝理由。代码里这个 lookup 的完整形态是逐 Effect 的 `grantCeiling`（`packages/runtime/tool-admission/approval-case.ts:503-513`），它位于未接线的包里（`packages/runtime/tool-admission/index.ts:30-32`）。活路径上的 ask 消费不计算收窄，只把请求交给控制面（`admission-port.mjs:12-24`、`:804-842`）。
- **不扩张由扩张平面负责**：reviewer 自身天花板是否够到这次操作，是扩张平面的判定；代码里的对应函数是 `evaluateEffectSetExpansion` 的逐 Effect 上界（`approval-case.ts:179-206`），执行时的重验在 `:478-516`。同样未接线。Alpha.6 案件路径用 `routeOperationApproval` 算阶梯，但不算逐 Effect 的 `grantCeiling`（`packages/runtime/operation-permission/approval-routing.ts:40-46`）。
- **单次调用的 lane 不重算任何平面**：`admit()` 只读编译产物（`admission.ts:236-262`、`:555-582`），它做的 deny → ask → allow 是**规则集内部的优先级**，不是两个平面的格运算。把两者混为一谈会把"无匹配 = deny"错读成审批平面的缺席语义 —— 那正是 `path-rules.ts:127-135` 注释要挡的读法：车道内无 allow 覆盖 = deny（fail-closed 的车道），而审批平面里无规则 = 不收窄。

### 7.4 `{rules: []}` 的双零结果在单次调用上的样子

一个 reviewer 的权限文档是空规则集时：扩张平面给出零扩张授权，审批平面给出零收窄。映射到一次调用上，这两句话的后果相反且同时成立：

- 他不能凭这份文档把任何操作"扩张"到超出其阶梯位置；扩张侧没有任何一条规则可以支持这次授予（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:111-118`、`:195`）。
- 他也不能因为"文档里没有这条规则"而拒绝这次审批 —— 缺席不是收窄（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:313`）。

设计对这两个结果的合并表述是：`bindingDocs` 是位置性的（Leader 两份文档、Human User 只有硬天花板、Human Admin 都没有），无匹配规则不贡献收窄，而扩张权威对匹配规则取 `min`、无匹配 = 无（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1070`）。

### 7.5 shell 类的例外：它明确否定"无规则即不收窄"

设计对 shell 类给了一条独立裁定：一个没有 shell 类规则的 Envelope **保留今天的 fail-closed token 缺席门**，它**不**施加"no narrowing"（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1104`）。这条裁定与单次调用的进程轴代码正好对齐：`bash`/`pwsh` 没有编译好的 `authorization` 或 `execution` 时被拒绝，注释写"ABSENCE IS NOT PERMISSION"（`admission.ts:513-519`）。也就是说，进程轴的"缺席即拒绝"不是对审批平面缺席语义的违反，而是 shell 类例外被实现成的形状。

### 7.6 两个平面在本章的落点小结

单次调用上，两个平面都不由 `admit()` 计算：审批平面落在 ask 被消费之后的审批步骤（代码形状：控制面请求 + 一次性 grant，`admission-port.mjs:851-870`、`:1028-1041`），扩张平面落在 reviewer 天花板与阶梯判定（代码形状：未接线的 `tool-admission` 包，`approval-case.ts:179-206`、`:446-516`）。由此得出一条调用级纪律：批准是**调用级** grant（`approvedWithinCeiling`），永不成为 ceiling override，一次性权限不留在持久进程里，提升硬上界只能走「明确授权策略变更 + 新 policy revision」（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:61`、`:115`、`:127`）。因此本章能给出的最精确结论是：**单次调用的判定层（L3）只做 lane 与 deny-only 覆写；两个平面的合法性判定在活路径上不完整 —— 审批平面只有控制面请求与一次性 grant（另有 §8 的编译 lane 消费），扩张平面只有 Alpha.6 的阶梯与路由（`packages/runtime/operation-permission/approval-routing.ts:40-46`），逐 Effect 的合法性没有落点。** 这一句与 23 的平面定义不冲突 —— 23 定义"缺席意味着什么"，25 只报告"这一次调用上谁真的被执行了"。

## 8. 单次申请工具：编译 lane 上的一个 `ask → allow` 消费（2026-12-11）

`team_shell_task`（`packages/tools/src/tools.ts:1998-2212`）是 `resolveAskClassOnCompiledLane`（`packages/runtime/member-io-policy/src/approval-takeover.ts:445`）的第一个生产调用者：它把「一次批准只对这一次调用生效」做成一条可判定的路径，而不是一个新的判定层。工具本身从不接收 lane；成员装配时把该成员**已编译**的 lane、任务登记与审批权威 attach 到入口（`packages/runtime/team-services/src/install.ts:762`），调用者因此无法自报 lane 或提权。

一次 `run` 的判定顺序固定为四步，任何一步拒绝都不产生副作用：入口为该成员现造一个 `ControlOperationScope`（`packages/runtime/team-services/src/shell-task-hub.ts:242`，`targetInstanceId` 是调用者自己的实例）；这个 scope 的三个身份字段**取自耐久控制请求那一行本身**——工具层按 correlation（= 申请时的 `requestToken`）读回该成员的请求行，把 `actionName`、`toolName`、`operationFingerprint` 逐字交给入口（`packages/tools/src/tools.ts:1961`，读的是 `readControlState` 的无锁快照，只作报告、不作授权）；只有**一行都没有**匹配该 correlation 时才回落到缺省 `shell-task` / `bash`，此时权威自己的 `no-request` 裁决照样生效；**同一 correlation 出现两行以上**是 `APPROVAL_SCOPE_AMBIGUOUS`、**读快照本身抛错**是 `APPROVAL_SCOPE_UNREADABLE`（两者都在端口之前拒绝，因为那份报告已经说不出 Leader 到底批准了哪一行；2026-12-11 评审 MUST-FIX：这两种情况曾与「零行」一样回落，而缺省 scope 没有指纹，会被 guard 当作「任意资源」的匹配去花掉那张 allow）；注意 `allow` 车道的 locator 在这里同样是**拒绝**而不是放行（takeover 对非 ask 处置答 `APPROVAL_NOT_ASKED`，它本来就不需要一次性 grant，应该走常驻 `bash`）：registry 调 takeover（`packages/runtime/team-services/src/shell-task.ts:707`），后者只接受编译 lane 上 authored 的 `ask` locator——`deny` 是 `APPROVAL_CANNOT_WIDEN`，`allow` 是 `APPROVAL_NOT_ASKED`，ask 的子路径是 `APPROVAL_SCOPE_UNBOUND`；scope 的 `toolName` 还必须等于该 lane 的绑定名或**真正花掉这张 allow 的工具名**（`packages/runtime/team-services/src/install.ts:738` 为任务 lane 声明 `team_shell_task`，而它的编译绑定是 `bash`），第三个名字仍是 `APPROVAL_SCOPE_MISMATCH`；只有这三条都成立才询问既有耐久权威，耐久 allow 恰好消费一次，重放是 `APPROVAL_ALREADY_CONSUMED`；takeover 返回的 lane 只把那一个 locator 从 ask 移到 allow，其余轴、修订与身份逐字不变，任务 PTY 随后以**被批准 locator 本身**为 cwd 编译 OS 档案并 spawn（`packages/runtime/team-services/src/shell-task.ts:713-731`、`packages/runtime/team-services/src/terminal-pty.ts:575`）。

它不改变本章前七节的形状：`admit()` 的两个调用点（§1.3）与判定树（§6）不因它移动，它消费的仍是 §1.6 的「一次 allow 永不可复用」；它也不是 §5.4「合法性由谁审谁负责」的替代——takeover 不重算 lane、不读蓝图、不判断审批人资格，这些仍在审批面（`26-lifecycle-and-control.md`）。

**写轴授予的单位是目录，不是文件（2026-12-11，评审第二轮的裁决）**。任务终端的 OS 档案由**可写根**编译：`narrowSandboxPolicy` 只在 lane 声明的根里挑**包含任务 cwd 的最深一个**（`packages/runtime/team-services/src/terminal-pty.ts:276-310`），一个根就是全部可写面。因此文件 locator 的两种落法都错：lane 里没有根允许它时 shell 以只读起来，被批准的那一次写会以 `EROFS` 死掉而 `run` 仍答 `running`（"批准了但执行不了"）；父目录本来就在 allow 里时，为**一个文件**的批准让**整个目录**可写（"批准一文件、放开一目录"）。所以 `access: 'write'` 的 `scope.locator` 必须是**已存在的目录**，否则在任何 allow 被消费之前就拒绝为 `SHELL_TASK_LOCATOR_NOT_A_ROOT`（`shell-task.ts:676-700`）；spawn 之后还会复核编译出的档案确实覆盖**该目录与任务的实际 cwd**，不覆盖就杀掉半成品终端并答 `SHELL_TASK_WRITE_ROOT_UNAVAILABLE`，绝不把「写不进去」报成 `running`（`:780-804`）；这条复核发生在 spawn 之后，所以它一旦开火，那张一次性 allow **已经被消费**（拒绝文案里明写这一点）。**精确到单个文件的读写分离由文件工具车道承担**（`write_file` / `edit` 按精确路径判定与写入），shell 任务车道的授予粒度按 OS 能力就是目录 —— 这是披露的能力边界，不是遗漏；`access: 'read'` 不受此限（读轴在 shell 上不声明，见下条）。

**文件车道的单文件精度有两个面，各自可判定（2026-12-12 补证）**。上一段说 shell 的写授予单位是目录、单文件精度由文件车道承担 —— 那句"承担"要分成两层说清，否则会读成一句没有落点的承诺：

1. **操作权限面（§3 的 `{tool, resource}` 规则）是真的单路径匹配**：`resource.kind: 'exact'` 在准入内核里是**字符串相等**（`packages/runtime/tool-admission/admission-kernel.ts:803`：`matcher.resource === resource`），`subtree` 才用包含关系；读与写是**两个不同工具**（`read` vs `write`/`edit`），所以"同一个文件可读不可写"就是两条独立规则，不需要任何特例。这条早有钉子：`packages/runtime/test/a5p2-admission-kernel.test.ts` 的 production projection 用例断言 `allow: [{tool: read, resource: {kind: exact, path: A}}]` 的 `coversEffect` 对 `write@A` 为 `false`——恢复读取不会漂移成写入；逐次调用由 pre-execute 判定完成，规则每次从当前权限文档投影，不缓存"上次的答案"。
2. **受管中心的 per-tool I/O lane（v4/v5 的 `memberIoCeilings` + `toolBindings.io`）的单位是 locator，不是"文件或目录"**：判定走 `matchLocator`（`packages/runtime/member-io-policy/src/path-rules.ts:136-142`），覆盖关系是**段比较**（`coversLocator`），与 locator 指向文件还是目录无关。因此 `{read: {allow: ['/abs/notes.md']}}` 覆盖的就是这个路径：父目录、同目录兄弟、前缀相同的 `/abs/notes.md.bak`、更深层的 `/abs/sub/notes.md` 全部 `deny`；读写是两份独立规则集，同一 locator 可"可读不可写"，两条轴各自与成员上界求交（`intersectPathRuleSets`，`:207-234`），交集只会更窄——成员目录宽授权 ∩ 工具单文件授权的结果是那一个文件（`packages/runtime/test/a5sf-path-rules.test.ts` 的 P1-03 两条新用例钉住 locator 语义与交集不放大）。逐次调用这一侧的钉子是 `admit()`：它按**本次调用的工具名**取该工具的编译 lane（`packages/runtime/src/plugin/vnext/admission.ts:543-585`），换 binding 就答新 lane，没有缓存、没有会话期记忆（ADM-30b，`packages/runtime/test/vnext-admission.test.mjs`）；`delete_file` / `move_file` / `patch_text` 这类多路径或多载荷操作另有按"操作 + 路径 + 载荷"绑定的收据（ADM-166–172 七条），一次批准不能挪到另一条路径、另一个方法或另一段 hunk。

**第 2 层的代价是 locator 分不清"这是文件"（同上，披露而非遗漏）**：因为覆盖是段比较，一个**文件** locator 同时覆盖 `/abs/notes.md/<孩子>` 这类后代路径——对常态下的普通文件那是 `ENOTDIR`、不可达，但若该路径日后被换成目录（成员对父目录有写权时做得到），这条授予会随之变成子树授予。因此走 I/O lane 时的纪律是：**单文件授予只给"成员自己不能重构其父目录"的路径**；要绝对确定的"仅此文件"，用 §3 的 `exact` 规则（第 1 层），或者给 locator 加一个"这是文件"的位——后者会改语法，本轮不做。

**读轴在 shell 任务里不额外受限（同轮披露进本章）**：`narrowSandboxPolicy` 只编译写轴与模式，`effective.read` 根本不被读取（`terminal-pty.ts:276-310`），所以 `scope: {access: 'read'}` 的批准**既不放宽也不收紧**任何读 —— 常驻 `bash` 本来就能 `cat` 一个 ask 读 locator。读轴的"精确到单文件、独立于写"在文件 Provider 路径上成立（§1 的判定树与 `read` 类工具），在 PTY 上不声明；本条的批准仍然只做一件事：把该 locator 从 ask 移到 allow 一次，供这次调用使用。

**allow 必须与被批准的执行指纹绑定（同轮，评审发现的越权面）**。耐久 scope 是 `{root, subject, actionName, toolName, correlation, operationFingerprint}`，而 last-mile guard 把"两边都没有指纹"当作**匹配**（`packages/runtime/control/service.ts:1779`）。于是无指纹的请求行等于**任何资源**的 allow：成员可以只用一次批准，换成别的目录、别的命令、别的超时或后台形态去花。因此 `team_request_control` 接受 `tool` + `payload` + `scope` 三元组（三者 all-or-none），把由它算出的 `operationFingerprint` 写进请求行（`packages/tools/src/tools.ts:1016-1041`、`:1163-1205`）；`team_shell_task` 用**同一个解析器**重算指纹，行上无指纹即 `APPROVAL_SCOPE_UNBOUND`、指纹不同即 `APPROVAL_SCOPE_MISMATCH`（`:2140-2195`），两者都在端口之前拒绝。指纹绑定工作目录、是否后台、访问轴与显式超时，**描述文字不进入指纹**（附录三的裁决）；生效工作目录不同必然产生不同指纹（声明值逐字进入，所以这一条比裁决更严，永不更松）。只有「该 correlation 一行都没有」才回落到缺省 scope；`allow` 车道的 locator 即便走到那条路也**不会执行**（takeover 答 `APPROVAL_NOT_ASKED`），ask locator 在那条路上得到的是权威自己的 `no-request` 拒绝。指纹必须由**同一个解析器**从同一组字段算出：`readShellTaskTuple` 与 registry 的 `closedPayload` 现在拒绝同一组未知键、空字符串与非正有限数，两处任何一处更严都只会让调用失败关闭，不会让指纹绑定到别的东西。

**完成判定是命令自己的 END marker，不是"外壳看起来空闲了"（2026-12-11，浏览器 E2E 发现）**。`run` 把 payload 包成一物理行：先打印 START，`eval -- $'<cmd>'` 取回 `$?`，再打印带状态码的 END（`packages/runtime/team-services/src/shell-task.ts:348-350`，解析在 `finishedAt` `:357-364`）；任务只在读到该 END 行时结算（`watchCommand` `:558-625`），否则保持 `running` 并按 150 ms 重发一次空观察（`:255`、`:617`）。**END 行与命令最后一段输出在同一物理行上**，所以剥壳必须按 marker 边界裁剪而不是整行丢弃：`printf hi` 的 `hi` 与 `:0` 共用一行，整行过滤会把 `hi` 一起删掉（2026-12-11 评审 MUST-FIX，`withoutWrapper` `:377-397`；`read` 与 `lastOutput` 都走它）。PTY 的 `inferred_idle` / `stdin_read` **不是**完成证据 —— 一个静默的 `sleep 300` 读起来和一个提示符完全一样 —— 两者都不再参与结算。后果有三条：`payload.run_in_background` 不再改变结算（两种形态都终于同一个 marker），`status: "running"` 是真的在跑，`kill` 对已结算任务答 `killed: false`。修正前的形态把 `operation.done` 的 `inferred_idle` 当成完成：现场把一条 5 分钟的 `sleep 300; printf BG_DONE > …` 在 **3.2 秒**后记为 `completed`，`kill` 随即答 `{"killed":false}`，而命令在此后约 5 分钟真的写出了文件（`dev/agent-workflow/evidence/a5sf-shell-task-browser/bug-foreground-idle/`）。

**偶发的回显残片是已披露的外观残留，不是完成或授权缺陷（2026-12-11，第三轮评审后的实测）**。`read` 与 `lastOutput` 的文本来自上游终端对 scrollback 的**按行渲染**：包装行太长时会被硬换行，于是 `withoutWrapper`（`shell-task.ts:377-397`）按标记边界裁剪之后，仍可能留下一小段**回显**——即我们写进 PTY 的那条包装语句自身的尾部（实测文本 `dsh> \n<%s%s\\n' '\nA5SF_ST_BACKGROUND_RUNNING\n`，两处独立读数一致：`dev/agent-workflow/evidence/a5sf-shell-task-live/README.md` §9、`dev/agent-workflow/evidence/a5sf-shell-task-browser/README.md` §11）。它不是标记：`__DSH_TEAM_SHELL_TASK` 的 token 不出现在调用方可见文本里（`read-keeps-harness-internals-out` 子句两轮都通过），也不可能伪造完成——`finishedAt`（`shell-task.ts:357-364`）要求标记之后紧跟数字，回显里标记之后是引号。上一轮读数看起来"干净"是因为整行丢弃把命令自己的尾字节一起删了（`printf hi` 的 `hi` 消失，正是第三轮修掉的 MUST-FIX）。要彻底消掉它需要改任务域的 echo 契约（在 spawn 后于 `stty -echo` 窗口内发送包装行），本轮不做，登记为后续缺陷：调用方看到的是自己的命令回显加一段 harness 语句碎片，与宿主里直接敲命令时的回显行为同源。

**调用者的 `kill` 拥有终态**：`closing` 集合在停任务之前置位（`shell-task.ts:400`、`:521`），watcher 见到它就交还状态权（`:550`、`:558`），`closeTask` 最终答的是**落地的状态**（`return records.get(taskId)?.status === 'killed'`，`:540`：停的过程中 watcher 若已结算，`kill` 不会谎报成功），于是任务终结为 `killed`、**不是** `failed`，且**不带** `exitStatus` —— 那是我们自己 `SIGINT` 的退出码，不是命令的结果，不能当作命令的结局上报。第一版修正遗漏了这条所有权：活证据里 `kill` 答 `killed: true`，随后的 `list` 却是 `failed` / exit 137，因为 watcher 先看到了 PTY 退出；两次现场（前台静默 + 被杀标签）与 27 条单测一起锁住这条规则（`packages/runtime/test/shell-task.test.ts`，浏览器证据 `dev/agent-workflow/evidence/a5sf-shell-task-browser/bug-kill-label/`）。

同一条链上还有一处被活证据改写的实现细节：`kill` 不能只关会话。任务 shell 是交互式 shell，忽略 `SIGTERM`，直接关闭会让它在被杀命令结束后继续跑 `a; b` 的剩余部分；今日实现先 `SIGINT` 前台进程组再关闭（`packages/runtime/team-services/src/shell-task.ts:386`），顺序由单测锁定（`packages/runtime/test/shell-task.test.ts:414`），现场没有 `signal` 面的会话降级为只关闭。

已知限制与实现同处披露：takeover 只支持 authored 的精确 `ask` locator，ask 子树的子路径一律拒绝；任务 spawn 仍经过第 99 轮的过程权威闸；`ShellTaskRunRefused.code` 是 `string`，`APPROVAL_*` 与 `SHELL_TASK_*` 原样透出。


## 证据边界

- **40/41 只引已回读的行**：`40-implementation-status.md`（477 行）与 `41-audit-findings.md`（563 行）均已成文，本章只引自己回读过的条目行与汇总行 —— `40-implementation-status.md` 的 `:157`、`:160`、`:163`、`:169`、`:174-176`、`:241-252`，以及 `40-implementation-status.md:350-354`；`41-audit-findings.md` 的 `:208`、`:385-397`、`:507`、`:514`。两篇的其余结论段（如 41 的九条归类成因）未通读，故不引。
- **alpha4 设计原文已直接回读**：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:195`、`:313`、`:926`、`:1070`、`:1104` 与同目录 `alpha4-implementation-plan.md:23`、`:140-141` 的字面均已逐条核对。
- **未实测（§1–§7）**：前七节的结论没有对应的运行时证据——没有运行测试、没有启动宿主、没有构造真实调用。所有代码断言来自静态阅读；"谁来消费/谁不消费"的结论基于全仓 grep（`permissionOverlay.latest` 的读者只有 boot 探针 `packages/runtime/src/plugin/host.ts:2364`、realm 编译取世代 `:2427`、`agent-bindings.mjs:700-701`、`overlay-decision.mjs:247`、`root.ts:4863/4893/5841`），未做运行时插桩确认。
- **§8 有两条活的端到端，都不是全部**：`tests/world-factory/drivers/a5sf-shell-task-live/run-boot.mjs` 在启动的 Host 上让真实 Member 走完「未授权必拒 → 一次性允许 → 重放必拒 → 后台长任务 → 常驻 bash → list/read/kill」，两次启动 6/6 case 通过（`dev/agent-workflow/evidence/a5sf-shell-task-live/README.md`）；模型是脚本化的、记录类 `DEV-LIVE`、只覆盖 `tool: bash` 与一条后台命令形状。第二次是真实浏览器 + 真实模型的 GUI 端到端（`tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs`，证据 `dev/agent-workflow/evidence/a5sf-shell-task-browser/README.md`）：GUI 里新建蓝图与团队、Leader 委派 → 成员自然命名地申请 → Leader `allow`（decisionSequence 9）→ 后续回合的 `run` 花掉这张 allow 并在自己的 `pty-1` 上写出目标文件 → 重放 `APPROVAL_ALREADY_CONSUMED` → 静默前台长任务的 `running`/`read`/`kill`/`killed` 全链。它同时抓到并修掉本节两条实现缺陷（完成判定、kill 终态）。**第三轮（2026-12-11，head `284b523fc`，`README.md` §11）在完全相同的契约上重测**：新世界 `u5u5a5sfsub1-20261211T15-10-38Z`（端口 3181、`--serve`）、GUI 里从 `team.a5sf.br.main` + preset `a5sf-governed-member` 建成团队，读数为 `requestSequence 6` / `operationFingerprint sha256:04c11526…` / `binding scope-bound`、`allow` 于 `decisionSequence 9`；一次性 `run` 之后 `shell-task-1` 与 `pty-1` 同时在 `cwd = writeRoot = …/workspace/browser-ask-grant`、`mode:"workspace-write"` 上 `running`（即 req-3「长后台任务不阻塞后续调用」的真实读数），`list` 两行、`read` 有文本、`kill` 返回 `killed:true`、终态 `list` 为 `killed` + `endedAt` 且**无** `exitStatus`、`fg-sentinel-5.txt` 不存在，`--verify 5 --action-name long-foreground-5` → `VERIFY OK`（`allow=1 consumed=1 ledgerRows=19`）。仍未实测：ask 子树一律拒绝、`deny` 不可放宽、`allow` 不必再问只有单元与装配测试。
- **host 如何呈现 deny 文案未核实**：本章只说 reason 作为工具结果错误文本被模型看到，依据是 `admission-port.mjs:694-697` 的注释与 `:696-697` 的返回值形状；宿主渲染层（`tools/pre-execute` 返回 deny 后的展示）未读，读者应查宿主 pin `0.2.0-rc.2` @ `639ed01539` 的 pipeline 实现。
- **`vnext` 只作为真实路径的一部分出现**：`packages/runtime/src/plugin/vnext/...` 是仓库里的实际路径，锚点必须逐字引用；本章正文没有把它当作产品名使用，产品名一律写 Team mode。
- **未覆盖的实现细节**：`completeAsk` 中 Alpha.6 案件产出器（`alpha6-ask-case.mjs`）的资格四问与 leg 写入未逐行核对，本章只按 `packages/runtime/src/plugin/vnext/alpha6-ask-case.mjs:92-99` 的声明引用其存在与条件；`approved-ask-receipt` 的签名与消费语义归 27（执行面）。


## 附录：历史裁决补录（2026-12-10）

- **相对定位符的唯一解析基准是 `binding.workspaceRoot`，判定与执行必须同一坐标空间**。**当前裁决**：受治 Member 的**相对**文件系统定位符先按 `binding.workspaceRoot` 用 `path.resolve` 解析，再据此判 lane；`..` 逃逸仍落在 lane 外、仍是 `LANE_DENY`；**绝对路径行为逐字节不变**；**没有** `workspaceRoot` 的相对调用仍按原样拒绝，**没有** `process.cwd()` 回退；同一个解析值既用于判定也用于记录，二者按构造一致。**出处/依据**：`docs/TRIAL-GUIDE.md:1032-1038`。**被取代版本**：修正前的形态——admission 拿**相对字符串**去比**绝对** lane 规则，而工具本体按 Member workspace 根解析，判定与执行分处两个坐标空间；那使合法相对调用被误判为 `LANE_DENY`，是这条裁决修掉的缺陷。

- **外部硬界在 final dispatch 之前必须再复核一次**。**当前裁决**：外部硬事实可能在批准落库之后被收紧，因此即使 Leader/Human 的控制决定已写 `allow`，**final dispatch 之前仍要做一次 live 的外部硬检查**；**没有任何陈旧的 Team 侧批准可以穿透新收紧的外部天花板**。这条与 `23-permission-layers.md:460` 的「外部硬策略任何 Team actor 都不能越过」是一件事的两半：前者说层存在，本条说**在哪一刻检查**。本篇正文的 guard `recheck`（`:214-222`）只重跑 `admit()`、只读 lane 授权，**不构成**这次外部硬复核——两者不得互相替代。**出处/依据**：`docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:464-470`（不变量 13 见 `:593`）。**被取代版本**：无——此前设计集只有层级断言，没有「末次复核」这条时点裁决。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **模型可见的 MCP 工具名是稳定身份，不得被作用域后缀污染**。**当前裁决**：同一宿主进程里的多个活 Team **必须允许**使用同一个逻辑 MCP 服务器名；冲突**不得**通过给服务器名加 root / 会话后缀解决——逻辑 MCP 身份与模型可见名称必须保持稳定，形如 `mcp__<服务器名>__<工具名>`。**出处/依据**：`docs/plans/finished/PR23_MCP_INITIAL_GRANT_REVIEW_FIX_GUIDE.md:33`、`:38`。**被取代版本**：无——`docs/design/25-single-call-permission.md:78` 只描述这个名称形式，`docs/design/22-capabilities-and-tool-io.md:89-93` 只覆盖初始授予的产生条件，没有「名称是身份、不得加限定」这一条。

- **外壳类操作指纹的构成是裁决的一部分**。**当前裁决**：外壳类操作的批准作用域由指纹界定，指纹必须绑定真实的执行效应——至少工作目录、是否后台运行、沙箱权限档、显式超时；**描述文字不进入指纹**（不同描述必须产生相同指纹，否则改一句说明就会让既有批准失效），而**有效工作目录不同就必须是不同的指纹**（否则改目录可以复用旧批准）。**出处/依据**：`docs/plans/finished/dsh-agent-team-alpha2-hardening-followup-repair-plan.md:14`、`:351`、`:412-413`。**被取代版本**：无——`docs/design/24-blueprint-permission-computation.md:264` 与 `:69` 只规定外壳类「只配指纹、逐字搬运、不做规范化」，讲的是**搬运**，从未讲**构成**；本节补的正是这个边界。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 读授予在单次判定序列中的五级位置
当前裁决：一次工具调用的判定次序固定为 canonicalization/fail-closed → 显式 Team deny → 外部硬策略末次复核 → ArtifactReadGrant → 普通 ask/allow/policy.default，高一级一经拒绝即短路，不再看低一级。

显式 deny 永远压过有效授予，外部硬策略作为最终天花板也永远压过有效授予；有效授予可以越过显式 ask 或默认 deny。规范化失败排在最前，普通 ask/allow/policy.default 只在授予也不适用时才被读到。

出处：docs/plans/finished/ADR-strict-read-core-spill-plugin-layer.md:43-62，docs/plans/finished/implementation-guide-strict-read-core-spill.md:405-428，docs/plans/finished/PR26-supplemental-fix-guide.md:475-485
被取代：无
覆盖：33#15, 49#132, 80#119

### G.2 授予与 deny / ask / 默认的胜负矩阵
当前裁决：授予只能翻转「没有显式拒绝理由」的那部分结论——显式 deny 加授予仍判 DENY，外部硬策略加授予仍判 DENY，显式 ask 加授予判 ALLOW 且不发出审批请求，默认 deny 加授予判 ALLOW，没有授予时默认 deny 仍判 DENY。

授予只适用于 `read` 类工具，对非 read 工具不产生任何放行效果；授予放行的这次执行必须打上既有的 `authorizedExecutions` 端帽标记，不新增第二道 guard。

出处：docs/plans/finished/PR26-supplemental-fix-guide.md:477-485，docs/plans/finished/architecture-strict-read-core-spill.md:340-347
被取代：无
覆盖：49#133, 62#87

### G.3 显式 deny 与默认 deny 靠判定溯源区分一次
当前裁决：显式 deny 与默认 deny 在同一次判定里由判定溯源（provenance）区分一次——结论归因到某条显式 deny 规则时该拒绝压过授予，结论来自「没有 allow 覆盖」的默认关闭时它可以被有效授予绕过。

区分只认决定胜负的那条匹配规则的来源，不认 deny 文案，也不在授予生效前把同一件事重判一遍。

出处：docs/plans/finished/architecture-strict-read-core-spill.md:306-310
被取代：无
覆盖：62#83

### G.4 restart / resume 按耐久事实重建授予并按当前文件身份重验
当前裁决：restart / resume 之后，授予权威只从耐久事实重建，并在重建时按当前文件系统身份重新核验该 artifact，不以重启前的内存状态或旧文件身份为依据。

工作区外的普通读取仍走 strict-read 策略，只有产出者自己那份逐 artifact 的认证读取走授予；另一个实例即使知道同一个 locator 也不因此获得授权。

出处：docs/plans/finished/PR26-supplemental-fix-guide.md:580-601
被取代：无
覆盖：49#158

### G.5 参数形状校验在 pre-execute 判定阶段完成并 fail closed
当前裁决：工具参数形状的校验在 pre-execute 判定阶段完成，形状不合法即 fail closed 拒绝，不得把这次校验留给工具体内部更晚发生的上游参数校验。

拒绝发生在任何工具副作用之前，不进入工具体；「工具体稍后会自己校验」不构成放行理由。

出处：docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md:520-527
被取代：无
覆盖：64#153

### G.6 跨 agent 调用按真实效果分类而非按工具名
当前裁决：跨 agent 调用按这次调用的真实效果分为纯协调、执行触发、普通工作、恢复工作四类，审批要求由所属效果类决定，不得按工具名把 coordination 类工具一律视为 always allowed。

同一个工具在不同语境下可以落入不同效果类：Recovery 期会唤醒接收方、让另一个 agent 起回合的消息投递属于恢复工作，不唤醒接收方的投递属于纯协调。分类只看这次调用实际会不会产生接收方的独立模型回合，不看工具的静态分类标签。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:558-591
被取代：无
覆盖：70#161, 70#165, 70#167

### G.7 唤醒接收方的消息调用走同步 Human Review
当前裁决：Recovery 下任何会唤醒接收方、让另一个 agent 起回合的 send_message 都必须走同步 Human Review，与 delegate / follow-up 同一道审批，不得以「消息不是委派」为由绕过。

只有既留言又不唤醒接收方的投递才落在纯协调、不额外增加审批；判据是这次调用是否产生接收方的独立模型回合。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:574-600
被取代：无
覆盖：70#164

### G.8 唤醒型跨 agent 调用被拒时零投递
当前裁决：唤醒型跨 agent 调用被 deny 或 abort 时必须零投递——不写接收方 inbox、不产生接收方输入、不起接收方回合；abort 还要留下耐久的放弃事实。

只有 allow 产生恰好一次接收方输入，拒绝后再补投与同一次调用的重复投递都不成立。

出处：docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:602-607，docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md:1050-1060
被取代：无
覆盖：70#320

### G.9 外部硬策略在三个时点各复核一次
当前裁决：外部硬策略在三个时点各复核一次——准入相关的 Team 侧变更时、决定审批时、以及 final tool dispatch 之前；末次复核是强制的，已落库的 Team 或 Human allow 不能穿透随后收紧的外部限制。

三个时点判的是同一份外部硬策略，缺任一时点，旧批准都会穿透新收紧的天花板；末次复核与 guard 阶段只重跑 lane 的 recheck 是两件事，不得互相替代。

出处：docs/plans/paused/permission-system-design-0.1.1-alpha.1.md:694-704
被取代：无
覆盖：216#217

### G.10 根规范身份漂移判 stale、子项变化实时重算
当前裁决：提案或案件的 stale 理由集必须包含「根规范身份改变」——根规范身份在提案创建与提交/执行之间发生变化时，proposal / case 一律判 stale。

根身份稳定而子项变化时不判 stale：提案继续有效，包含关系在提交/执行时按当时的子项实时重算。

出处：docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:230-243
被取代：无
覆盖：2#70, 2#71
