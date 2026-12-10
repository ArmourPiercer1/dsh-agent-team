# 04 — 询问与审批

> **日期**：2026-12-10 ｜ **状态**：设计提案，尚未生效 ｜ **权威**：本篇是提案正文，不是当前权威。生效条件、与现行设计的逐项保留/替换清单见 [`00-INDEX.md`](./00-INDEX.md) §1–§2。

本篇回答四个问题：**什么情况下弹一次人审、弹的时候带什么、批准之后谁执行、执行几次。**

语法（`authorization`、`reviewRouting`）以 [`01-BLUEPRINT-V6.md`](./01-BLUEPRINT-V6.md) 为准；允许/询问/禁止的判定与有效策略合成以
[`03-POLICY-AND-PERMISSION.md`](./03-POLICY-AND-PERMISSION.md) 为准。本篇不重新定义任何字段，也不重新推导任何判定算法，
只描述"询问"这条路径：它怎么被触发、怎么被校验、批准之后发生什么。

## 1. 这一篇管什么 / 不管什么

- **管**：两类询问的触发条件；`permission_ask`（权限询问工具）的入参与校验；批准后的派发与单次执行；
  审批请求路由给谁；交互期间调用处于什么状态；超时/取消/会话结束时怎么办；留哪些事实；报哪些码。
- **管**：一次调用最多产生几次交互，以及什么情况下**不**弹面板（能先拒绝的，绝不先询问）。
- **不管**：语法字段怎么写（`01`）；有效策略 `E` 怎么合成、询问区 `askCells(E)` 怎么算（`03`）；调用在哪个沙箱执行（`02`）。
- **不管**：权限怎么改。**询问不改变权限**——批准只决定"这一次调用可以继续往下走"，不写入任何策略、不放宽任何区域、
  不留下任何可复用的东西。要改权限走 `team_grant_permission`（运行时改权限的工具），那条路径有自己的批准与审计。
- 一句话边界：**询问不改变权限，只决定要不要人点一下。**

## 2. 两类询问

本篇统一用三个词，不再造同义词：

- **询问区**（`askCells(E)`）：有效策略里效应为 `ask` 的那部分范围，也就是"需要人点头"的区域（定义与用途见 `03` §4.2）。
- **载体**（询问语境下专指 `permission_ask` 这次调用）：模型发起的这次申报调用本身。
- **内嵌调用**：载体里携带的那个目标工具调用。

| 维度 | ① 进程级询问（P-ask） | ② 权限询问（S-ask） |
| --- | --- | --- |
| 触发来源 | 某个成员的某个工具格子写了 `authorization: ask` | 模型自己判断这次要触碰"询问区"，主动调用 `permission_ask` |
| 谁发起 | **harness 自动**：guard（工具调用进入执行前的拦截点）在 pre-execute 拦下并开一条审批请求 | **模型**：一次工具调用，入参里带权限请求、原因摘要、目标调用的完整 payload |
| 批的是什么 | "这个成员的这一格工具，这一次调用能不能执行" | "申报的读/写/网络范围 + 将要执行的那一份 payload" |
| 批完发生什么 | 这次调用照常进入计划编译与执行，**恰好一次** | harness 用同一条派发路径执行载体里那份 payload，**恰好一次**，结果逐字回给模型 |
| 能否被模型跳过 | **不能**：没有批准就执行不了，模型侧无旁路 | **不能靠省略绕过**：目标落在询问区而不包裹 → `POLICY_ASK_REQUIRED`，零执行、零面板 |
| 一次调用要几次交互 | 1 次 | 1 次（若目标工具本身是 `ask`，两个 gate 合并进同一次交互，不弹第二个面板） |

两条硬规则：

1. **两类询问不混用**。P-ask 回答"能不能执行"，S-ask 回答"能碰哪些范围"。任何一侧为 `deny` 都先出结果
   （`LANE_DENY`），零交互——不存在"问一下能不能越过 deny"。
2. **合并只发生在一种情形**：S-ask 载体包裹的目标工具自身是 `authorization: ask`。此时一条审批请求的 `gates`
   （审批关卡：一项需要被人批准的事由）同时含 `permission-scope` 与 `process-authorization`，**一条决定**同时覆盖两项。
   目标为 `allow` 时只有 S-gate，不得凭空多问一次进程授权。

## 3. `permission_ask` 的入参规范

工具定位（由 `01` 的字段集与 `02` 的装配规则共同决定，蓝图里**没有**这个工具）：

- `permission_ask` 是产品工具，`in-process`，`constraintMethod: none`（不接管约束方式），**无 io 车道**。
- **不属于** 15 个 `team_*` 协调工具，`registry` 里不登记；写进 `tools:` 会报 `BLUEPRINT_UNKNOWN_REGISTRY_REF`。
- 该成员任一工具格子的 `askCells(E) ≠ ∅` 时才挂载；询问区为空时工具从模型可见面消失。
- 它自身不触碰任何 I/O，因此准入层只做 binding/代际校验，不做路径轴判定。

字段全表（闭集；多一个键即拒绝，`[]` 是显式空集，不做归一化）：

| 字段 | 类型 | 必填 | 上限 / 规则 | 越界码 |
| --- | --- | --- | --- | --- |
| `permission_request` | object，闭集 `{read,write,web}` | ✅ | 三个键**都必须出现** | `PERMISSION_ASK_MALFORMED` |
| `permission_request.read` | `string[]` | ✅（可 `[]`） | 0–16 项；每项 1–1024 字符；v6 定位器（`./x`、`~/x`、绝对路径）；禁 glob、`*`、`..` 逃逸；不得有重复项 | `PERMISSION_ASK_MALFORMED` |
| `permission_request.write` | `string[]` | ✅（可 `[]`） | 同上 | `PERMISSION_ASK_MALFORMED` |
| `permission_request.web` | `"none"` \| `{hosts: string[]}` | ✅ | `hosts` 1–8 项；精确 hostname、小写；无通配、无端口、无 path、无 scheme | `PERMISSION_ASK_MALFORMED` |
| `reason` | string | ✅ | 去空白后 8–280 字符；除 `\n`/`\t` 外不含控制字符；逐字节保留并计算 `reasonDigest` | `PERMISSION_ASK_MALFORMED` |
| `tool_call` | object，闭集 `{tool_name,payload}` | ✅ | 两个键都必须出现 | `PERMISSION_ASK_MALFORMED` |
| `tool_call.tool_name` | string | ✅ | 必须在该成员**当前**选中的工具面里；必须有 I/O 轴；不得为 `permission_ask`、`run_code`、任何 `team_*` | `TOOL_NOT_SELECTED` / `PERMISSION_ASK_UNBOUND` / `PERMISSION_ASK_TARGET_FORBIDDEN` / `PERMISSION_ASK_RECURSIVE` |
| `tool_call.payload` | object | ✅ | 通过目标工具自己的闭集 schema；canonical JSON ≤ 16 KiB；嵌套深度 ≤ 8；纯 JSON；任意深度不得出现凭据形状的键 | `PERMISSION_ASK_PAYLOAD_INVALID` / `PERMISSION_ASK_PAYLOAD_TOO_LARGE` / `PERMISSION_ASK_PAYLOAD_SENSITIVE` |
| 整个请求 | object | ✅ | canonical JSON ≤ 24 KiB | `PERMISSION_ASK_PAYLOAD_TOO_LARGE` |

- 三块范围不能同时为空（`read`/`write` 皆 `[]` 且 `web: "none"`）→ `PERMISSION_ASK_EMPTY_SCOPE`：没有范围要申报，应当用普通调用。
- `requestDigest = sha256(canonical({permission_request, reason, tool_call}))`，通过第一轮校验后立即计算并贯穿全程
  （面板、批准行、事实、内层作用域）。它是**这次调用的身份**，不是授权。
- 敏感键检测是**披露规则**：payload 会被逐字复制进面板与耐久事实，出现凭据形状的键说明这次申报会把秘密写进审批账本。
  它不承诺能识别命令串里的秘密，文档不得声称能识别。

**合法示例**：

```json
{
  "permission_request": { "read": ["./src"], "write": [], "web": "none" },
  "reason": "读取构建配置以生成诊断；不写盘、不访问网络。",
  "tool_call": { "tool_name": "read", "payload": { "path": "./src/config.ts" } }
}
```

**越界示例**：

```json
{
  "permission_request": { "read": ["./"], "write": [], "web": "none" },
  "reason": "读取整个工作区。",
  "tool_call": { "tool_name": "read", "payload": { "path": "./secrets/prod.env" } }
}
```

两处越界：`./` 超出询问区（询问区只有 `./src`）→ `ASK_SCOPE_NOT_ASKABLE`，`details.outside` 给出定位器与 `regionClass`；
即使申报合法，payload 的真实目标 `./secrets/prod.env` 也不在申报范围内 → `PERMISSION_ASK_SCOPE_MISMATCH`。
校验按固定顺序执行、**第一条失败即返回**，本示例报 `ASK_SCOPE_NOT_ASKABLE`；零交互、零执行。

## 4. 派发语义

固定管线（唯一顺序；前四步全部在交互之前）：

```text
[0] 模型发出一次 permission_ask 调用
[1] 载体自身准入：binding / 成员代际 / 工具面 / callId 未重放   → 失败：ADMISSION_*
[2] 入参校验链（闭集、上限、询问区、目标一致性、目标 P-gate）    → 失败：PERMISSION_ASK_* / ASK_SCOPE_NOT_ASKABLE
[3] 计算 gate 集 = S-ask ∪ 目标 P-ask                          → 任一侧 deny：LANE_DENY，零交互
[4] 一次交互（一条请求、一条决定、一个等待桥）
[5] 重读运行时状态与 E，用批准时的同一份 requestDigest 重校验     → 失败：POLICY_ASK_WITHDRAWN / POLICY_REAUTHORIZATION_REQUIRED
[6] 合成调用级计划 = 策略范围 ∪ （本次申报范围 ∩ 询问区），打开载体作用域 → 经宿主同一套工具派发入口执行内嵌 payload
[7] 内层结算 + 载体结算
```

**批准即执行**：批准与执行是同一次交互的两个阶段，不是两次动作。模型只发一次 `permission_ask`，面板只弹一次，
人只点一次；点"批准"之后，harness 立刻拿载体里那份**已经冻结**的 payload，走宿主同一套工具派发入口执行**恰好一次**，
再把内层结果逐字回给模型。没有第二次模型动作，没有"批准后再调一次"，也没有任何可被复用、转交、延后兑换的东西：
**不存在任何一次性凭证，也不需要重放——被批准的那份 payload 本身就是那一次调用。**
因此模型侧看到的是"一次调用、一个结果"，与普通调用读文件/跑命令没有结构差异。

- **谁执行**：harness，经 `dispatchGovernedToolCall`（本仓对宿主工具派发的唯一封装入口，
  `packages/runtime/src/plugin/vnext/tool-executor-mount.mjs`）。工具体不 import 任何工具实现，不直接 `node:fs` /
  `node:child_process`，不解释 payload，不自己拼命令。内嵌调用在宿主眼里就是一次正常调用：同一个派发入口、
  同一组 pre-execute 监听、同一个 guard、同一个执行器选择、同一份事实账本。
- **为什么恰好一次**（五条同时成立才成立）：
  1. 内嵌调用 id 确定性：`innerCallId = ask:<carrierCallId>:1`，同一次批准只可能对应一个内嵌调用；
  2. 载体作用域四元组全等才放行（作用域打开、工具名一致、payload 摘要一致、内层 id 一致），且**先置已消费再放行**；
  3. 重放同一个 `carrierCallId` 在准入层被 `ADMISSION_REPLAY` 拒绝；
  4. payload 摘要在批准后不一致 → `PERMISSION_ASK_PAYLOAD_TAMPERED`，零执行、作用域作废；
  5. 没有第二条执行通路：派发入口不可用时直接失败，**绝不**改用进程内直调作为回退（`PERMISSION_ASK_DISPATCH_UNAVAILABLE`）。
- **如何防止递归**：`tool_name` 不得是 `permission_ask`（`PERMISSION_ASK_RECURSIVE`）；当前已处于某个载体作用域内时，
  再发载体调用同样报 `PERMISSION_ASK_RECURSIVE`。载体因此最多一层，一次批准不会变成任意深的执行树。
- **载体失效时**：作用域缺失、已消费或身份不符 → `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND`；没有 dispatch 契约或没有选中
  执行器 → `PERMISSION_ASK_DISPATCH_UNAVAILABLE`。两者都是**拒绝**：**不回落**到任何备用执行方式，不降级为直调。
- **结果形状**：`status: 'executed'` 时是内层结果的逐字转交（`isError`/`content`/`value` 不被包装），末尾附一行批准回执
  （`requestId`、`decider`、`decidedAt`、`planDigest` 短格式）——回执是证据，授予不了任何东西；`status: 'refused'` 时是
  isError 结果 + 稳定码，模型只认 `error.info.code`，不解析文案。

## 5. 范围校验：策略范围与调用级计划

### 5.1 两级概念（不变量）

- **策略范围**（`E_io`）：由蓝图格子与运行时状态算出，**永远不含询问区**；它回答"不需要问就能做多大"。
- **调用级计划**：只对**这一次内嵌调用**有效，= 策略范围 ∪ （本次申报范围 ∩ 询问区）；它回答"这次已经被批准，最多能到哪"。

三句话必须同时成立：

1. 询问区**不会因为被标成"需要问"就自动可见**；
2. 批准**只**把"本次申报的那部分询问区"加进**这一次调用**的计划；
3. 下一次调用回到策略范围，不留任何残留。

- **与 `01` §14、`03` §4.2 的关系**：那两处"ask 不进可见范围"约束的是**策略计划**——编译产物按 `E_io` 产出、可缓存、被 `planDigest`
  覆盖，`visibility` 只出现 allow/deny 坐标（`askCells(E)` 单独成列）；调用级计划不落地、不进缓存、不进 `stateDigest`、不改 `planDigest`，只在这次内嵌调用的执行作用域内生效。
- **三处不得混**：把询问区并进 `E_io`、把调用级计划缓存给下一次调用、或用批准回执当执行凭据，都是把"一次授权"做成"持久扩权"。
- **事实里要能区分来源**：内层每条被放行的坐标带 `scopeOrigin: 'policy' | 'approval'`——`policy` 表示它本来就在策略范围内，
  `approval` 表示它只因为本次批准才放行；两者同时覆盖时记 `policy`，不借用批准。审计据此回答"这条路径是本来就有的，还是这次加的"。

### 5.2 申报范围必须落在询问区内

- **申报范围必须落在询问区内**：每个申报定位器都要被 `askCells(E)`（有效策略里的询问区格子集）覆盖。
- **落在允许区**：拒绝，`ASK_SCOPE_NOT_ASKABLE`。允许区不需要问；把它当询问区会制造"正常调用反而可能被拒"的假面。
- **落在禁止区或区外**：拒绝，同一个码，用 `details.regionClass` 区分 `deny` / `outside`。
- **绝不裁剪后照跑**：申报里只要有一项越界，整个请求拒绝，不部分放行、不静默取交集——裁剪会让模型以为申报成功，面板与事实里也看不出范围被改过。
- **申报与真实目标必须一致**：对可预知目标的工具（读/写/编辑/删除/移动/打补丁按 path、`web_fetch` 按 host、`grep`/`glob` 按 path），
  payload 的真实目标必须落在申报范围内，否则 `PERMISSION_ASK_SCOPE_MISMATCH`——这一项在交互前判定。

### 5.3 上界型申报（`scopeKind: 'upper-bound'`）

`bash`/`pwsh` 的真实访问不可预知，此时 `scopeKind: 'upper-bound'`（上界）：批准它只等于"最多可以访问到这里"，
不是"会访问到这里"。实际访问由内核按 §5.1 的调用级计划放行或拒绝：策略范围之外、申报范围之内的坐标只对这一次内嵌调用可见，
内核越界即拒（`PLAN_DENIED_AT_KERNEL`）；`exact` 型申报只是 `upper-bound` 的特殊情形，两者都不得把申报范围写回任何持久结构。

### 5.4 与内核拒绝的关系

内核拒绝（`PLAN_DENIED_AT_KERNEL`）之后，**不允许**在同一次调用内改大申报范围或改 payload 重试。
唯一合法路径是发起**新的**载体调用（新 `carrierCallId`、新 `requestDigest`、新交互、新批准）；旧内嵌调用不重放。
被拒时事实里记一条内核拒绝事实，`regionClass ∈ ask/deny/outside/unknown`，`unknown` 表示不可观测，不表示"没问题"。

### 5.5 等待期间策略变化

交互结束后必须重读，不是沿用旧值：

| 等待期发生 | 行为 |
| --- | --- |
| 收窄，未触及申报范围 | 批准有效；按新 `E` 重编译策略计划并重算调用级计划；不重新批准 |
| 申报范围的实际目标落入禁止区 | 零执行；`POLICY_ASK_WITHDRAWN`；批准作废 |
| 申报范围整片或部分变成允许 | 按普通调用执行；事实记 `approvalExercised: false`；该片坐标 `scopeOrigin: policy` |
| 目标 P-gate 由允许变询问（批准集里没有这个 gate） | 不执行；`POLICY_REAUTHORIZATION_REQUIRED`，需新的载体调用 |
| 目标 `authorization` 变禁止 | 立即拒绝；`LANE_DENY` |
| 目标工具被取消选中 | 拒绝；`TOOL_NOT_SELECTED` |

## 6. 审批路由（`reviewRouting`）

`reviewRouting` 是蓝图里的可选块，只处理"普通工具审批交给谁"。字段、闭集与解析期错误码以 `01` §10/§12 为准，
本篇只说明消费行为。四个字段：

| 字段 | 闭集 / 规则 | 消费行为 |
| --- | --- | --- |
| `enabled` | 字面量 `true` | 开关只有"开"这一种写法：要关闭就整块省略。`enabled: false` 这种形态不存在，也不会被解析成关闭 |
| `officerTemplateId` | 必须命中**成员模板**，不能是 Leader | Officer（专职审批的成员模板）由该模板的实例担任；命中 Leader 或不存在 → `_REVIEW_ROUTING_OFFICER_NOT_MEMBER` |
| `ordinaryToolApprovals.default` | 字面量 `officer` | 普通工具审批交给 Officer；写 `leader` 会让专职 Officer 被静默绕过，闭集里不存在该取值 |
| `whenOfficerUnavailable` | `hold` \| `leader` | Officer 不可用（未创建、已归档、额度不够）时：`hold` 挂起等待，`leader` 交 Leader；两种都留痕，不静默改道 |

越界取值 → `_FIELD_TYPE_INVALID`（闭集取值不符）。

三件事必须说清：

1. **`reviewRouting` 只处理普通工具审批**，即 `authorization: ask` 的进程级询问。权限询问那一次交互的批准人不由这张表
   决定；路由也不改变询问区、不改变任何范围。
2. **"控制请求"是运行期对象，不是蓝图字段。** 它指运行期提出的、需要审批权威点头才能继续的请求（`team_request_control`
   那一类治理请求）。它的审批走 ControlService（`packages/runtime/control/index.ts`，审批请求与决定的服务）的同一条
   请求/决定通道，与本篇的审批请求共用待决列表、决定与放弃语义；但它**不经过** `ordinaryToolApprovals`，也不出现在任何
   工具格子里——一个回答"这次工具调用谁批"，另一个回答"这次治理请求谁批"。
3. **不存在"把某些成员的某些工具审批固定交给 Leader"的全局例外名单。** 该语义已并入工具格子里的 `route: leader`，
   且语义更强：它决定的不只是"谁批"，而是"谁执行"（Leader 用自己的有效计划代执行）。判定顺序是
   `deny` → `route: leader` → `authorization: ask`，被 `route: leader` 截走的调用根本轮不到审批路由。
   要表达"这一格不用 Officer 批"，正确写法是改格子里的 `route`，不是加例外行。

路由**不能**做的事（一条都不行）：

1. 不改变"批什么"：命中的调用仍然要批，路由只决定"谁批"，不能让一次需要审批的调用变成不需要审批。
2. 不改变执行归属：谁执行只由格子里的 `route` 决定，见上一条。
3. 不放宽范围：不能扩大询问区、不能把禁止区改成可问、不能替询问区里的申报决定范围。
4. 不改目标：不能替换 payload、不能换目标工具、不能让 payload 通过本应失败的 schema 校验。
5. 不改权限：路由不是权限变更通道；它不产生任何运行时规则，也不改动有效策略。

**`route: leader` 不在本篇的询问路径上**：它在 guard pre-execute 截走，早于 `authorization: ask`，因此被路由的调用
**不产生载体调用、不产生本篇的审批请求、不弹面板**；即使该格同时写着 `authorization: ask`，成员侧的 P-ask 也被跳过。
它是**同一轮内的同步转交**：被截走的调用带着完整 payload 直接交给 Leader，Leader 用**自己的**有效计划、在同一轮内
走同一条派发路径执行，结果逐字回给发起成员；**不新建工具、不新建队列、不落盘待领，没有"先挂起、下一轮再取"的中间态**。
事实记 `executedBy: leader`、`onBehalfOf`、`payloadDigest`。Leader 拒绝或计划不可表达时，成员侧收到与本地被拒相同的
错误形状。`route` 只能写在蓝图里，运行期不可改。判定顺序与截走语义以 `01` §5 为准；本篇只钉住：这条路径不触发任何
审批交互、不占用审批单飞名额、成员侧零执行。

**Officer 配额预检**（全部在解析期，不留到建队时）：

- `officerTemplateId` 必须命中成员模板，不能是 Leader → `_REVIEW_ROUTING_OFFICER_NOT_MEMBER`。
- 该模板 `quotas.members.maxInstances ≥ 1`，且团队容量容得下（Leader + roster + Officer）→ `_REVIEW_ROUTING_QUOTA_INSUFFICIENT`。
- roster 长度装不下 → `_ROSTER_EXCEEDS_QUOTA`。配额是容量不是权限：超限 = 拒绝创建，绝不截断、绝不驱逐。

**审批请求的生命周期**（发起 → 待决 → 决定 → 记录，四段都落事实）：

1. 发起：载体调用通过全部前置校验后，开**一条**审批请求，`correlation = carrier:<carrierCallId>`，`actionName = 'permission-ask'`，
   `gates` 写全（1 项或 2 项），`deadline` 一并写入。
2. 待决：请求出现在待决列表里，携带成员实例、工具名、申报范围、payload 摘要、原因、策略摘要、剩余时间。
   同成员同时只允许一条在途请求（单飞，见 §7）；不同成员各自独立。
3. 决定：一条决定覆盖该请求的全部 gate；批准不携带权限内容，拒绝不产生内嵌调用。迟到的决定落到已放弃请求上时
   → `CONTROL_REQUEST_ABANDONED`，不能复活。
4. 记录：请求与决定都是耐久行，不新增第二份"审批账本"；载体侧再写请求事实与结算事实，四者可独立检索。

## 7. 交互模型

- **同步等待**：整个 `permission_ask` 调用在等待桥上阻塞，模型这一轮没有结束；批准/拒绝后才产生唯一的工具结果。
- **一次调用最多一次交互**：两个 gate 合并成一条请求；不允许"批准之后再问一次"——执行时算出批准集之外的询问 gate
  → `POLICY_REAUTHORIZATION_REQUIRED` 拒绝，而不是开第二个面板。
- **交互期间的状态**：载体调用处于 `pending-interaction`；内嵌调用尚未存在（没有 `innerCallId`、没有计划、没有执行事实）。
  拒绝路径下内层 id 从不生成。
- **超时**：`deadline = 交互开始 + permissionAskTimeoutMs`。`permissionAskTimeoutMs` 从**部署配置**读取
  （团队服务启动参数里的同名键，不是蓝图字段、不是环境变量的自由格式），闭集 `[60000, 3600000]` 毫秒整数，默认 `600000`（10 分钟）；
  越界或非整数 → **拒绝启动**（fail-closed，不回落默认值、不截断、不夹紧）。每次交互开始时读取一次并冻结进 `deadline`，
  交互进行中改配置不影响已开的请求。到点 → 中止等待 → 耐久放弃（原因 `ask-timeout`）→ 拒绝 `PERMISSION_ASK_TIMEOUT`。
  超时不是"询问失败"，是**这次调用失败**；模型要重来必须发起新的载体调用（新身份、新批准）。
- **取消 / Stop**：取消只作用于"尚未派发"的状态——等待桥中止或派发前检查到中止信号 → `ADMISSION_APPROVAL_WAIT_ABORTED`，
  **零执行**、`innerCallId` 从不生成。已派发的内层执行被取消/杀进程按执行器语义结算，结算为 `UNKNOWN`，**绝不重派、绝不补发**。
- **会话结束 / 进程退出**：载体调用结算 `UNKNOWN`，不重放；重启时把上一代未决的同步请求一律放弃（`ADMISSION_APPROVAL_ABANDONED`）。
  成员关闭 → `ADMISSION_MEMBER_CLOSED`；策略代际不符 → `STALE_POLICY_REVISION`；两种情况都已打开的作用域作废。
- **单飞**：同一成员实例同一时刻**只允许一个待决询问**，P-ask 与 S-ask 共用这一个名额。第二个载体调用在交互之前被
  `PERMISSION_ASK_ALREADY_PENDING` 拒绝，第一个的 `deadline`、决定与结算都不受影响，也不排队、不合并。
  不同成员的询问各自独立，各一条面板、一条决定，绝不合并。

## 8. 事实与审计

每次询问必须留下（一个事实只回答一个问题，五类可独立检索）：

| 事实 | 写入者 / 时机 | 必须包含 |
| --- | --- | --- |
| 载体请求事实 | 工具体，交互发起前 | `carrierCallId`、成员与工具坐标、`requestDigest`、`payloadDigest`、规范化后的权限请求、`reason` + `reasonDigest`、`gates[]`、请求时策略摘要、`deadline`、`controlRequestId` |
| 审批请求 / 决定（既有） | ControlService | `requestId`、摘要（工具名 + payload 摘要 + 申报范围 + `requestDigest`）、`correlation`、`decider`、`decidedAt`、`decision` |
| 载体结算事实 | 工具体，出口唯一 | `carrierCallId`、结果（`executed`/`denied`/`timeout`/`aborted`/`withdrawn`/`refused`/`invalid`）、`requestDigest`、`innerCallId?`、`dispatchAttempts`、拒绝码? |
| 准入事实（载体 / 内层两条） | 准入层 | 载体侧 `role='carrier'`；内层侧 `role='payload'`、`carrierCallId`、`requestDigest`、`planDigest`（策略计划，不因批准变化）、执行时策略摘要、`approvalScope`（本次批准的坐标集）、每条放行坐标的 `scopeOrigin ∈ policy\|approval`、哪些 gate 由批准满足 |
| 执行事实（内层 / 载体两条） | 执行器 | 内层 `executionKind='payload'`、`planDigest`、`settlement`；载体 `executionKind='carrier'` 复制内层结算 |
| 内核拒绝事实 | 执行器观察到权限拒绝时 | `callId`、`planDigest`、观测路径?、`regionClass`、`scopeOrigin`、来源（stderr/exit/provider） |

- **"执行了几次"只能数执行事实里 `executionKind='payload'` 的那些**：载体自身那条不是一次 I/O 执行。
- **来源必须可区分**：`scopeOrigin` 只记在准入事实与内核拒绝事实上，不另建"批准账本"；同一坐标同时被策略范围与批准覆盖时记 `policy`。
- **还原"谁批的、范围是什么"固定四跳**：内层执行事实 → 载体请求事实 → 审批请求/决定 → 内层准入事实。
  四跳分别回答：执行了什么（payload 摘要 + 计划摘要）、申报了什么（权限请求 + 原因摘要）、谁批的（`decider`/`decidedAt`）、
  按哪份策略跑的（执行时策略摘要）。任何一跳缺失即审计不完整，不得用另一跳推测补齐；`UNKNOWN` 是结果，不是异常。
- 批准回执只作审计，不得作为执行凭据，也不得作为 provider 的授权输入；provider 的授权来源是调用级计划与执行作用域。

## 9. 本篇的错误码

`01` §12 是错误码总表，本节是 **ask 子系统**的唯一细节正本（触发条件 / 归属环节 / 消息模板）。出处列约定：
`01` §12.3 = 共用码，触发条件与消息模板**逐字照抄** `01`，本篇只在表后补"典型来源"（不改触发条件）；
**本篇** = 本子系统码，模板文字只在本节定义，`01` §12.3 的总码表按名收编（一行一码：码 / 一句含义 / 细节所在节），
`01` 不重复模板文字；**既有** = 运行期已有码，文案沿用现状、不由本篇重写。两处冲突以 `01` §12.3 为准。

**自检口径**：本篇定义的 16 个 ask 子系统码已在本文 §9 给出完整定义，并已登记于 `01` §12.3 总码表；表内另有 8 个共用码（逐字照抄 `01`）与 6 个既有码（沿用现状）。本文不重复 `01` 的语法裁定，冲突以 `01` §12.3 为准。

本篇引用的解析期码全部在 `01` §12.1：`_REVIEW_ROUTING_OFFICER_NOT_MEMBER`、`_REVIEW_ROUTING_QUOTA_INSUFFICIENT`、
`_ROSTER_EXCEEDS_QUOTA`、`_FIELD_TYPE_INVALID`、`_UNKNOWN_REGISTRY_REF`；写 `BLUEPRINT_` 前缀时按 `01` §12 的规则补全。

| 码 | 触发条件 | 消息模板 | 出处 |
| --- | --- | --- | --- |
| `PERMISSION_ASK_MALFORMED` | 闭集字段缺失/多余、类型错、定位器非法、`reason` 长度、`web` 形状、通配 host | `permission request is malformed: {field} {problem}; expected {expected}` | 本篇 |
| `PERMISSION_ASK_EMPTY_SCOPE` | `read`/`write` 皆 `[]` 且 `web: "none"` | `permission request declares no scope; use the process ask instead` | 本篇 |
| `PERMISSION_ASK_UNBOUND` | 目标工具没有 I/O 轴 | `tool {tool} has no I/O axis and cannot be wrapped in a permission ask` | 本篇 |
| `PERMISSION_ASK_TARGET_FORBIDDEN` | 目标是 `permission_ask`/`run_code`/权威变更或 control 工具 | `tool {tool} may not be executed through a permission ask: {why}` | 本篇 |
| `PERMISSION_ASK_RECURSIVE` | 目标是 `permission_ask`，或当前已在载体作用域内 | `a permission ask cannot be nested inside another permission ask` | 本篇 |
| `PERMISSION_ASK_PAYLOAD_INVALID` | payload 未通过目标闭集 schema / 非纯 JSON / 深度超限 / 未知键 | `payload for {tool} is invalid: {field} {problem}` | 本篇 |
| `PERMISSION_ASK_PAYLOAD_TOO_LARGE` | 请求 > 24 KiB 或 payload > 16 KiB | `payload is {bytes} bytes; the limit for a reviewable call is {limit}` | 本篇 |
| `PERMISSION_ASK_PAYLOAD_SENSITIVE` | payload 任意深度出现凭据形状的键 | `payload contains credential-shaped field {path}; the payload is copied into the approval record` | 本篇 |
| `ASK_SCOPE_NOT_ASKABLE` | 申报 scope 越出 ask 区 | `declared scope is not askable; outside: {locators}` | `01` §12.3 |
| `PERMISSION_ASK_SCOPE_MISMATCH` | 真实目标越出已申报 scope | `actual target {target} is outside the declared scope` | `01` §12.3 |
| `TOOL_NOT_SELECTED` | 成员调用了未在其 `tools` 键里选中的工具（fail-closed） | `tool '{tool}' is not selected for member '{member}'` | `01` §12.3 |
| `LANE_DENY` | 目标 `authorization: deny` | 沿用现状（准入层） | 既有 |
| `PERMISSION_ASK_ALREADY_PENDING` | 同成员已有在途载体交互 | `an approval for member {member} is already pending ({requestId}); one at a time` | 本篇 |
| `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` | 下层事实未注入，无法判定 | `effect context unavailable: {missing}; UNKNOWN never masquerades as deny or allow` | `01` §12.3 |
| `POLICY_RUNTIME_REVISION_UNTRUSTED` | 运行期规则不可信（审批凭据缺失等） | `compiled runtime state is untrusted: {reason}; refusing to compile (no fallback to L0)` | `01` §12.3 |
| `PERMISSION_ASK_DENIED` | 决定为拒绝 | `the permission ask for {tool} was denied by {decider} at {decidedAt}` | 本篇 |
| `PERMISSION_ASK_TIMEOUT` | `deadline` 到点 | `the permission ask for {tool} timed out at {deadline}; nothing was executed` | 本篇 |
| `ADMISSION_APPROVAL_ABANDONED` | 耐久放弃为终态 | `the approval request {requestId} was abandoned ({reason}); nothing was executed` | 既有 |
| `ADMISSION_APPROVAL_WAIT_ABORTED` | Stop/信号中止等待或派发前中止 | `the wait for approval {requestId} was aborted; nothing was executed` | 既有 |
| `CONTROL_REQUEST_ABANDONED` | 迟到的决定落到已放弃请求 | 沿用现状（ControlService） | 既有 |
| `POLICY_ASK_WITHDRAWN` | 批准后申报范围（或实际目标）落入禁止区 | `the declared scope for {tool} is no longer askable after the policy changed; the approval is void` | 本篇 |
| `POLICY_REAUTHORIZATION_REQUIRED` | 出现批准集之外的询问 gate | `a gate not covered by the approval appeared ({gate}); a new permission ask is required` | 本篇 |
| `PERMISSION_ASK_PAYLOAD_TAMPERED` | 内层参数摘要与批准时不一致 | `the payload digest changed after approval; refusing to execute an unapproved call` | 本篇 |
| `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND` | 作用域缺失/已消费/身份不符 | `the carrier scope for {carrierCallId} is not available (state: {state})` | 本篇 |
| `PERMISSION_ASK_DISPATCH_UNAVAILABLE` | 无派发契约或无选中执行器 | `the host dispatcher is unavailable ({code}); the payload was not executed` | 本篇 |
| `ADMISSION_REPLAY` | 同一 `callId` 第二次准入 | 沿用现状（准入层） | 既有 |
| `ADMISSION_MEMBER_CLOSED` | 成员已关闭 | 沿用现状（准入层） | 既有 |
| `STALE_POLICY_REVISION` | 受管绑定的调用代际不符，或缓存 plan 与当前代际 / `stateDigest` 不符 | `policyRevision {got} is stale; the managed binding expects {want}` | `01` §12.3 |
| `PLAN_DENIED_AT_KERNEL` | 沙箱内访问越出已批准的执行计划上界 | `the kernel denied {operation} on {path}; it is outside the approved upper bound` | `01` §12.3 |
| `POLICY_ASK_REQUIRED` | 无申报但目标预知落在 ask 区 | `target is inside the ask zone; a permission declaration is required` | `01` §12.3 |

`01` §12.3 那几行在本篇的**典型来源**（补充，不改变上面的触发条件）：`PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` — 有效策略 / 信封 / 策略摘要不可读；
`POLICY_RUNTIME_REVISION_UNTRUSTED` — 规则越界、批准行不存在、语法不可解析；`ASK_SCOPE_NOT_ASKABLE` 与 `PERMISSION_ASK_SCOPE_MISMATCH` — 申报定位器或 payload 真实目标越界的两种形态；
`POLICY_ASK_REQUIRED` — 目标可预知落在询问区却没被载体包裹。

## 10. 要实现的东西清单

**现状**：`permission_ask` 工具体、载体作用域、调用级计划与 `permissionAskTimeoutMs` 都是**待实现**；`dispatchGovernedToolCall`（`tool-executor-mount.mjs`）、
ControlService（`packages/runtime/control/index.ts`）、`admission.ts` 与 `admission-port.mjs` 是既有文件。表中未标「（新建）」的路径均为既有文件。

用例编号以第 5 篇 §5 的验收表为准，下表直接给编号。

| 能力 | 落点包 | 验收（第 5 篇 §5 的用例编号） |
| --- | --- | --- |
| `permission_ask` 工具体、入参闭集与全部前置校验（含 payload 体积、深度、敏感键） | `packages/tools/src/permission-ask.ts`（新建） | A19、A20 |
| 未申报就触碰询问区的判定（零面板、零执行） | `packages/runtime/src/plugin/vnext/admission.ts` | A18 |
| 产品载体准入分类（只做 binding/代际，不做路径轴） | `packages/runtime/src/plugin/vnext/admission.ts` | A18（零面板即零审批行） |
| 载体作用域（四元组全等、先消费后放行） | `packages/runtime/src/plugin/vnext/admission-port.mjs` | A20 |
| 调用级计划合成（策略范围 ∪ 本次申报∩询问区，不缓存、不写回） | guard + 计划编译器（`packages/runtime/member-io-policy`） | A16（`scopeOrigin` 断言） |
| 内嵌派发（复用宿主派发入口、嵌套标记、无回退） | `packages/runtime/src/plugin/vnext/tool-executor-mount.mjs` | A16、A20（内嵌调用恰好执行 1 次） |
| 合并 gate 的一条请求 / 一条决定 | ControlService（`packages/runtime/control/index.ts` 的 `requestControl` / `requestApprovalLeg`） | A20 |
| 等待期重读策略、撤回与重新授权 | 工具体 + 准入层 | A16、A16b |
| 请求/结算/准入/执行四类事实与计数规则 | 事实写入方（`packages/runtime` 事实层） | A20（计数断言）、A41 |
| 内核拒绝事实与不重试 | 执行器 / 事实层 | A21 |
| 等待桥、超时、放弃、迟到决定（含 `permissionAskTimeoutMs` 读取与越界拒绝启动） | 工具体 + 等待桥 + 部署配置 | A42（超时 / 取消 / 重启放弃，均零执行） |
| 审批路由解析期预检（`enabled`、Officer 模板、配额） | `packages/domain/blueprint/src/validate.ts` | A33（`_REVIEW_ROUTING_OFFICER_NOT_MEMBER` / `_REVIEW_ROUTING_QUOTA_INSUFFICIENT`） |
| `permission_ask` 挂载条件（询问区为空即不挂载） | 工具面装配（`packages/tools/src/tool-selector.ts`） | A18 |

## 最容易犯的严重错误

**错误**：让普通调用直接去碰询问区，指望 harness"发现目标在询问区就自动弹一次审批"。
**后果**：目标落在询问区的调用应当零执行（`POLICY_ASK_REQUIRED`）；若实现成自动转审批，模型从此不需要申报范围，审批面板上只有工具名没有范围，"批准的范围"与"实际执行"从第一天起就不一致。
**提前发现的办法**：构造"目标在询问区、未用载体"的用例，断言零面板、零执行、稳定码；再断言该用例不存在任何审批行。

**错误**：把"这一次调用的批准"做成可复用资产——并进策略范围与 `E_io`、存成凭据、或让它开第二条执行通路。
**后果**：询问区一旦被编进 `E_io`，"看得见"与"能批准"就混成一件事，下一次调用凭空多出范围；凭据或第二通路则让同一次批准被执行两次、或执行成另一份 payload，审批记录与执行事实失去一一对应。
**提前发现的办法**：静态断言策略计划的 `visibility` 与 `E_io` 里从不出现 ask 坐标；一次批准后 `executionKind='payload'` 恰好 1 条、`dispatchAttempts = 1`；并对载体模块断言不得 import 任何工具实现、不得 import `node:fs` / `node:child_process`。

**错误**：申报范围越界时"裁剪到询问区内再照跑"，或把落在允许区的申报当成可问。
**后果**：模型以为申报成功，面板批准的是一个比实际执行更小的范围（或反之），审计里看不出范围被改过；把允许区当询问区还会制造"正常调用反而可能被拒"的假面。
**提前发现的办法**：对同一请求同时注入"允许区一片 + 询问区一片 + 禁止区一片"，断言整体拒绝、`details.outside` 齐全、不存在"部分放行"的执行事实。

**错误**：允许载体里再包载体，或允许 payload 的目标是 `permission_ask` / `team_*` 权威变更工具。
**后果**：一次批准变成任意深的执行树，交互次数与执行次数都失控；更严重的是审批面板变成"批一次就改权限"的通道，询问路径成了放大范围的路径。
**提前发现的办法**：对 `tool_name ∈ {permission_ask, run_code, team_*}` 逐项断言 `PERMISSION_ASK_TARGET_FORBIDDEN` / `PERMISSION_ASK_RECURSIVE`，并断言在载体作用域内再次发起载体调用同样被拒。

**错误**：批准之后、派发之前允许改动 payload（哪怕只是改窄），或在同一个调用内因内核拒绝而改大范围重试。
**后果**：人批准的对象和机器执行的对象不是同一个；改窄会静默替换将要运行的程序，范围没变所以审计看不出差别；调用内重试则等于把"内核拒绝"变成"自动提权直到通过"。
**提前发现的办法**：在派发前钩子里改动内层参数，断言 `PERMISSION_ASK_PAYLOAD_TAMPERED`、零执行、作用域作废；再断言内核拒绝后同一 `carrierCallId` 不再产生任何派发。

## 证据边界

本篇描述的询问模型与**今天的实现方向相反**：今天由执行对象携带一次性审批收据（工具名 + 编译后的边界 + shell 类 + `commandSha256`），本篇改为模型申报的 `permission_ask` 载体。此差异是本提案的核心改动之一，尚未实现，也未取得任何验收证据。
