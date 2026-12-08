# 08 — ask（审批）模型：实现级规格

> 2026-12-08 修订：载体改为"携带 tool_call payload 的 permission_ask"，批准即执行，取消原「模型声明 → 批准 → 模型再发一次调用」的两步模型。

> **状态**：DESIGN PROPOSAL / 可实现、可验收规格（2026-12-08，S5 裁决后修订）。
> **需求正本**：`04-OPEN-QUESTIONS.md` 问题 5（2026-12-08 用户裁决 + 同日 S5 载体裁决）。
> **上位约束**：`01`（准入层与执行器分层）、`02`（策略模型 §5.2）、`03`（验收 A16 等）、
> `05` §2.5.3（ask 区语法；蓝图只表达"哪些区域是 ask 区"，载体负责申报）、`07` §1（权限八层）。
> **本文只补"怎么做、失败报什么"，不重定义它们的结论。**
> **红线**：CORE PATCH BUDGET = 0。本文不新增 upstream 字段、不改宿主工具 schema、不要求宿主支持输入改写。
> **证据**：a1-cut 的 `admission.ts` / `admission-port.mjs` / `approved-ask-receipt.ts` /
> `tool-executor-mount.mjs` / `permission-mutation.ts` / `control/service.ts` 只读引用，标"现状"。

---

## 0. 术语与一句话结论

| 术语 | 定义 | 触发者 |
| --- | --- | --- |
| **进程级 ask**（P-ask） | `tools.<tool>.authorization: ask`：这次工具调用**能不能执行** | harness 自动，模型无法跳过 |
| **权限 ask**（S-ask） | "这次调用能触碰哪些读/写/web 范围"；范围必须落在有效策略的 **ask 区**内 | **模型**，通过 `permission_ask` 工具申报 |
| **载体调用**（carrier call） | 一次 `permission_ask` 工具调用；它**携带**一个完整的目标 tool call | 模型 |
| **内嵌调用**（payload call） | carrier call 的 `tool_call` 描述的那一次真实执行；由 harness 在批准后发起 | harness |
| **有效策略** `E` | `ceiling(member) ∩ applyLive(lane(member,tool), R)`，`R` = 已生效 leader 运行时变更状态 | 编译器每次编译时计算 |
| **调用级 plan** | `E` 再叠加"本次申报范围 ∩ 当前 ask 区"临时转 allow，只对该 `innerCallId` 有效 | 编译器 |
| **合并交互** | 一个面板、一次批准、一条审计记录同时覆盖 S-ask 与目标工具的 P-ask | ControlService |
| **carrier scope** | 批准后打开、只允许**一个**与 `payloadDigest` 完全一致的 inner call 通过 gate 的一次性作用域 | 准入层 |
| **批准** | 一次 `ControlDecision`；它满足 gate，不携带权限内容、不是凭据 | 人类 / Leader / Officer |

**一句话**：`permission_ask` 是**一个工具调用**，入参是"权限请求 + 原因摘要 + 目标 tool call 的完整 payload"；批准后由 harness 用**同一条工具 dispatch 路径**把那个 payload 执行**恰好一次**。因此同步执行模型不变：一次 `permission_ask` 调用 = 一次交互 + 一次执行，模型侧不需要两步。没有令牌、不可重放——**内嵌 payload 本身就是那一次调用**。

**与原两步模型的差别（本轮取代）：**

| 维度 | 旧（两步） | 新（本文） |
| --- | --- | --- |
| 模型动作 | ①`permission_ask` 写声明 ②再发目标调用 | 一次 `permission_ask`，payload 在内 |
| 声明与执行的关系 | 靠 `matchRule: next-call-of-tool` 时序配对 | 结构绑定：批准的就是 payload digest |
| 失败模式 | 声明悬空/被别的调用消费（`PERMISSION_ASK_UNBOUND`） | 无悬空：没有 payload 就没有声明 |
| 目标能否被掉包 | 可以（声明只认工具名） | 不可（payloadDigest 不符即拒绝） |
| 竞态面 | 声明槽、消费顺序、并发绑定 | 只剩"批准后策略变了" |

**固定管线（唯一顺序）：**

```text
[0] 模型发出一次 permission_ask 调用
[1] 载体自身准入：binding / 代际 / 工具面          → 失败：ADMISSION_*（01 §6.2）
[2] 校验链 V1–V11（全部在交互之前）               → 失败：PERMISSION_ASK_* / ASK_SCOPE_NOT_ASKABLE / TOOL_NOT_SELECTED
[3] 计算 gate 集 = S-ask ∪ 目标 P-ask             → 任一侧 deny：LANE_DENY，零交互
[4] 一次交互（ControlService 请求 + 单一等待桥）   → 超时/撤销/Stop 见 §5
[5] 重读 R/E，用批准时的同一 payloadDigest 重校验  → 失败：POLICY_ASK_WITHDRAWN / POLICY_REAUTHORIZATION_REQUIRED / …
[6] 打开一次性 carrier scope → dispatchGovernedToolCall
    → 内层调用重新走同一条 pre-execute / guard / body
[7] 内层结算 + carrier closure
```

---

## 1. A. 有效策略的合成算法（未变，供 04/05 引用）

### 1.1 三个输入层

| 层 | 来源 | 形态 | 可变性 |
| --- | --- | --- | --- |
| `C` ceiling | `teamTemplate.members[].ioCeiling` | 三态分区（`read`/`write` 各一套） | 蓝图，运行期不变 |
| `L0` baseline lane | `tools.<tool>.io`，缺省 = `C` | 三态分区 | 蓝图，运行期不变 |
| `R` live runtime state | leader 在 `permissionMutationEnvelope` 内的持久变更 | 有序、只追加的规则记录 + 撤销记录 | **运行中即时生效** |

```ts
interface RuntimePermissionRule {
  readonly ruleId: string            // 稳定身份；撤销按 ruleId，不按"反向规则"
  readonly teamSessionId: string
  readonly memberInstanceId: string
  readonly toolBinding: string       // 与 plan.identity 同一坐标（v6 用 registry 工具名，见 05 §5）
  readonly operationClass: 'read' | 'write'
  readonly matcher: { kind: 'exact' | 'subtree'; path: string }   // 与 envelope 同语法
  readonly effect: 'allow' | 'ask' | 'deny'
  readonly direction: 'tightening' | 'expansion'
  readonly envelopeRuleIndex: number // direction='expansion' 时必填
  readonly approvalId?: string       // direction='expansion' 时必填（批准该变更的 control 行）
  readonly actor: string
  readonly stateSeq: number          // 追加序号，仅用于重放排序与 CAS，不是"策略 revision"
}
```

- 记录**只追加**；撤销写一条 `revoked(ruleId, actor, stateSeq)`，不改旧行。
- 不变量：同一 `(binding, operationClass, matcher)` 上，**后写的允许不推翻先写的拒绝**——生效值取覆盖该 cell 的未撤销规则里最严格的一个。要放宽必须先显式撤销限制规则（可审计）。
- `stateDigest = hash(canonical(未撤销规则按 (operationClass, matcher, effect, ruleId) 排序))`，是**内容指纹**，不产生文档、不产生会话。

### 1.2 分区算法（唯一实现）

```text
输入：C、L0、R（已按 memberInstanceId + toolBinding 过滤）、stateDigest
1. 取三条分区的全部边界，切成有限个 cell（cell = 不可再分的路径子树/点）
   —— 复用现状 permission-mutation.ts 的 region partition（laminar、不含资源枚举）
2. 对每个 cell c：
     rules(c) = { r ∈ R | r.matcher 覆盖 c }
     laneVal(c) = rules(c) 为空 ? L0(c) : min_by_ladder(rules(c).effect)   # deny < ask < allow
     E(c) = min_by_ladder(C(c), laneVal(c))                               # §1.3 真值表
3. E = 这个分段映射；同时产出 askCells(E) / allowCells(E) / denyCells(E)
```

- **`R` 作用在 lane 上，不作用在 ceiling 上**：leader 能调整"这个工具还要再小多少"，不能调整"这个成员最多能做什么"。
- **幂等**：同 `(C, L0, R)` 必得同 `E` 与同 `stateDigest`；无时钟、无文件系统顺序依赖。

### 1.3 三态真值表（`C × laneVal`，阶梯上的取小）

| ceiling \ lane | `allow` | `ask` | `deny` |
| --- | --- | --- | --- |
| **`allow`** | `allow` | `ask` | `deny` |
| **`ask`** | `ask` | `ask` | `deny` |
| **`deny`** | `deny` | `deny` | `deny` |

依据：现状 `path-rules.ts#intersectPathRuleSets` 已冻结这条法则（deny 取并、ask 两侧都 permit 才存活、ask 永不提升为 allow），`admission.ts` 的 `matchLocator` 复述为 "precedence is deny → ask → allow"。本文不改它，只把它明确成**唯一**合成算子。

- `R × L0` **不是**这个表：`R` 是"覆盖即替换"（否则运行期永远无法把 `deny` 放宽到 `ask`），再被 `C` 用 min 钳制。

### 1.4 运行时能收窄，也能放宽——边界与最终裁决

| 方向 | 允许？ | 条件（全部满足） | 违反时的码 |
| --- | --- | --- | --- |
| 收窄 | ✅ | 仅需 leader 的 `team_grant_permission` 授权 | `PERMISSION_MUTATION_UNAUTHORIZED_ACTOR` |
| 放宽到 `ask`/`allow` | ✅ | envelope 覆盖整个变更 cell、`maximumEffect` 足够、该变更走批准、目标 effect ≤ `C(c)` | `PERMISSION_ENVELOPE_EXPANSION_DENIED` / `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` |
| 越过 `permissionMutationEnvelope` | ❌ | 必须停下当前团队，改蓝图 → **新团队** | `PERMISSION_ENVELOPE_EXPANSION_DENIED`，`details.remedy = 'new-blueprint-new-team'` |
| 越过 `teamHardEnvelope` / 成员 `ioCeiling` | ❌ | 人类上界与成员上界只由蓝图定义 | `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` |
| 下层事实不可判 | ❌ | 不许把 UNKNOWN 当 `deny`，也不许当 allow | `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` |
| CAS 失效（并发变更） | ❌ | 零写入，重读后作为**新动作**重试 | `PERMISSION_OVERLAY_GENERATION_CONFLICT` |

```text
E(c) = min( C(c), R(c) 若 R 覆盖 c，否则 L0(c) )
```

- `R` 的写入门在**变更时**判定；写入成功即"已生效"，不需要第二次编译批准。
- 若某条 `R` 在编译期被判定不可信（`envelopeRuleIndex` 越界、`approvalId` 不存在、语法不可解析）→ **整个编译拒绝** `POLICY_RUNTIME_REVISION_UNTRUSTED`，**不回退到 `L0`**。
- 若 `R(c)` 在合法写入后仍高于 `C(c)`（只可能来自损坏重放）→ 按 `min` 收窄，并在 plan 里记 `clampedRuntimeCells`，**不静默**。

### 1.5 谁在什么时候读什么

| 时刻 | 读者 | 读什么 | 用途 | 读不到时 |
| --- | --- | --- | --- | --- |
| 载体调用进入 body（交互前） | `permission_ask` 工具体 | `E` 的 `askCells`/`allowCells`/`denyCells`、`stateDigest`、目标工具的 `authorization` | 校验链 V6/V7/V8 | `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` / `POLICY_RUNTIME_REVISION_UNTRUSTED` |
| 交互批准后（编译前） | 同一工具体 + 准入层 | 重新读 `R` / `stateDigest` / `E`、目标 binding 选择状态 | 重校验 + 编译内层 plan | 拒绝，不沿用旧值 |
| 内层调用进入 `pre-execute` | `admission-port` 的 pre-execute listener | 当前 carrier scope、binding、`E`、`stateDigest` | 放行或拒绝内层 gate | 无 scope → 按普通调用判定（通常是 `POLICY_ASK_REQUIRED`） |
| 执行期 | 沙箱/provider | **只读内层调用级 plan**（含 `planDigest`） | 内核/守卫强制 | 无 plan 不执行（01 §5.3） |
| 结算 | 事实写入者 | 内层 `planDigest`、`stateDigest`、`callId`、`carrierCallId` | 事实关联 | 记 `UNKNOWN`，不重放 |

---

## 2. B. 载体：`permission_ask`

### 2.1 为什么必须是一个携带 payload 的工具调用

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| 给 `bash`/`read`/`write` args 加 `permissionAsk` 字段 | ❌ | 需宿主接受未知字段并透传；CORE PATCH = 0 下不可保证 |
| 声明工具 + 模型再发一次目标调用（旧方案） | ❌ | 声明与执行靠时序配对；目标可被掉包；两次模型动作 |
| 在 `tools/pre-execute` 里改写 tool 名/参数 | ❌ **宿主契约不允许** | `PreToolDecision` 只有 `allow`/`deny`/`cancel`/`ask`，注释写明 "Input rewriting is excluded because arguments are already logged and presented"（`packages/core/tools/src/contracts.ts`）。因此替换调用不能发生在 pre-execute |
| 复用 `ask_user_question` / 扩展 `team_request_control` | ❌ | 前者是向人提问；后者 15 工具闭集不含"调用级范围" |
| **产品工具 `permission_ask`（`in-process`、`constraintMethod: none`、无 io lane），工具体在批准后经 host dispatch 执行内嵌 payload** | ✅ | 外部插件注册、不改 upstream、独立 schema；批准与执行由同一工具调用承载，天然单次 |

### 2.2 工具定义与挂载条件

- 名称 `permission_ask`；`in-process`；`constraintMethod: none`；**无 io lane**；`tools.<name>.authorization` 不适用（不在蓝图里出现）。
- **不属于** 15 个 `team_*` 协调工具闭集；`packages/tools/src/tools.ts` 的 15 个唯一名不变。准入层为它增加一个封闭分类 `product-carrier`（与 `TOOL_AXES`、`CENTRE_TOOL_NAMES` 并列），只要求 binding，不做路径轴判定——**它本身不触碰任何 I/O**。
- **挂载条件（唯一）**：该成员任一 tool binding 的 `askCells(E) ≠ ∅`。`= ∅` 时工具从模型可见面消失（可 grep）。理由：没有 ask 区就没有可申报的 S-ask；P-ask 不需要载体。
- 工具描述固定为："本工具携带一个将要**立即执行**的 tool call 与它需要的权限范围。批准后 payload 会被执行一次；拒绝则一次都不执行。它不是声明、不是凭据、不能被复用。"

### 2.3 入参 schema（封闭字段集）

```json
{
  "permission_request": {
    "read":  ["./some_dir", "./some_other_dir"],
    "write": ["./write_out_dir"],
    "web":   "none"
  },
  "reason": "读取两份构建配置并写出诊断结果；不做网络访问。",
  "tool_call": { "tool_name": "bash", "payload": { "command": "…", "description": "…" } }
}
```

（`{workspace}` 在 v6 语法里就是 workspace 相对定位器 `./…`；`@WORKSPACE@` 令牌在当前实现不存在，05 §2.5.2 已改口径，本文一律用 v6 定位器。）

| 字段 | 类型 | 必填 | 规则（上限即硬边界） | 失败码 |
| --- | --- | --- | --- | --- |
| `permission_request` | object，闭集 `{read,write,web}` | ✅ | 三个键**都必须出现**（`[]` 是显式空集，零归一化）；多一个键即拒绝 | `PERMISSION_ASK_MALFORMED` |
| `permission_request.read` | `string[]` | ✅（可 `[]`） | 0–16 项；每项 1–1024 字符；v6 locator 语法：`./x`、`~/x`、绝对路径；**禁止** glob、`*`、`..` 逃逸、尾随空格；去重后与原文一致（重复项直接拒绝） | `PERMISSION_ASK_MALFORMED` |
| `permission_request.write` | `string[]` | ✅（可 `[]`） | 同上 | `PERMISSION_ASK_MALFORMED` |
| `permission_request.web` | `"none"` \| `{ "hosts": string[] }` | ✅ | `"none"` 常量或闭集 `{hosts}`；`hosts` 1–8 项，精确 hostname，小写，无通配、无端口、无路径、无 scheme | `PERMISSION_ASK_MALFORMED` |
| `reason` | string | ✅ | 去空白后 8–280 字符；不得含控制字符（`\n`/`\t` 除外）；**逐字节保留** | `PERMISSION_ASK_MALFORMED` |
| `tool_call` | object，闭集 `{tool_name,payload}` | ✅ | 两个键都必须出现 | `PERMISSION_ASK_MALFORMED` |
| `tool_call.tool_name` | string | ✅ | 必须被该成员**当前选中**；必须在 `TOOL_AXES` 里（有 I/O 轴）；不得为 `permission_ask`、`run_code`、任何 `team_*` | `TOOL_NOT_SELECTED` / `PERMISSION_ASK_UNBOUND` / `PERMISSION_ASK_TARGET_FORBIDDEN` / `PERMISSION_ASK_RECURSIVE` |
| `tool_call.payload` | object | ✅ | 必须通过目标工具本身的闭集 schema（`additionalProperties: false`）；canonical JSON ≤ **16 KiB**；嵌套深度 ≤ 8；纯 lossless JSON；敏感键检测见 §2.4 | `PERMISSION_ASK_PAYLOAD_INVALID` / `PERMISSION_ASK_PAYLOAD_TOO_LARGE` / `PERMISSION_ASK_PAYLOAD_SENSITIVE` |

**整请求** canonical JSON ≤ 24 KiB（超过 → `PERMISSION_ASK_PAYLOAD_TOO_LARGE`）。所有校验都作用在宿主已经 deep-frozen 的解析参数上，**工具体再校验一次**，使用与宿主 schema 相同的码——同一个缺陷不会出现两个码。

### 2.4 上限与规范化（为什么这些数）

| 规则 | 值 | 理由 |
| --- | --- | --- |
| 单数组项数 | read ≤ 16、write ≤ 16、hosts ≤ 8 | 面板与 ControlRequest 摘要必须在一次屏幕内读得完；超过说明模型在批量申报，应当拆成多次调用 |
| 定位器长度 | 1–1024 | 路径长度上限；避免用超长字符串掩盖真实目标 |
| payload | ≤ 16 KiB、深度 ≤ 8 | 面板逐字展示 payload（摘要 + digest）；再大就不是"人能审的调用" |
| 敏感键检测 | 键名匹配 `(^|_)(token|secret|password|passwd|credential|credentials|api_?key|private_?key|authorization|cookie)(_|$)`（任意深度，大小写不敏感） | payload 会被逐字复制进面板、`ControlRequest.summary` 与耐久事实；出现凭据形状的键说明这次申报会把秘密写入审批账本。这是**披露规则，不是保密保证**：命令串里的秘密检测不到，文档不得声称能检测 |
| 原因摘要 | 8–280 字符 | 面板必须有一句可读理由；`reasonDigest = sha256(reason 原文)` |

### 2.5 响应形状

```ts
type PermissionAskResult =
  | { status: 'executed'
      carrierCallId: string; innerCallId: string            // 内层 id = `ask:<carrierCallId>:1`（确定性）
      requestId: string; decider: string; decidedAt: string // 一条 ControlDecision 的坐标
      gates: readonly ('permission-scope' | 'process-authorization')[]
      planDigest: string; stateDigestAtRequest: string; stateDigestAtExecute: string
      scopeKind: 'exact' | 'upper-bound'
      scopeChangedDuringWait: boolean
      result: unknown }                                    // 目标工具的原始结果，逐字转交
  | { status: 'refused'; code: string; message: string; details?: Record<string, unknown> }
```

- `status: 'refused'` 必须作为 **isError 结果**返回，`error.info.code` = 上表的码；模型侧只认码，不解析文案。
- `status: 'executed'` 时 `result` 是内层结果的逐字转交（`isError`/`content`/`value` 不被包装、不被改写），所以模型对目标工具的输出格式无感知差异。
- 结果末尾附一行批准回执（沿用现状 R158-D2 的 `withApprovalNote` 形状）：`requestId`、`decider`、`decidedAt`、`planDigest` 短格式。它是**证据**，授予不了任何东西。

### 2.6 与蓝图的关系（不改 `05`）

`05` §2.5.3 只表达"哪些区域是 ask 区"（`io.<lane>.ask` 与 `network.default: ask`），载体负责**申报本次要用的那一片**。因此：

- 蓝图**没有** `permission_ask` 字段，`registry` 里**没有**这个工具，`tools:` 里写它 → `BLUEPRINT_UNKNOWN_REGISTRY_REF`。
- 申报范围是 ask 区的**子集**（§3 V6）；ask 区本身不变。
- `ask` 永不进入 `visibility`；载体也不改变 `E`，它只产生一个只对一个 `innerCallId` 有效的调用级 plan。

---

## 3. C. 校验链（全部先于任何交互）

> 原则：**必然被拒的调用绝不开面板**。校验顺序固定，第一条失败即返回，后续步骤不执行、不写事实、不产生 ControlRequest。

| # | 谁 / 什么时候 | 校验什么 | 失败码 |
| --- | --- | --- | --- |
| V0 | 准入层，载体调用进入 `pre-execute` | binding 存在、成员代际、工具面、`callId` 未重放 | `ADMISSION_*`（01 §6.2）、`ADMISSION_REPLAY` |
| V1 | 工具体，body 第一行 | 闭集字段、类型、长度/数量/体积/深度、locator 语法、`web` 形状、`reason` 长度、未知键 | `PERMISSION_ASK_MALFORMED` / `PERMISSION_ASK_PAYLOAD_TOO_LARGE` |
| V2 | 工具体 | 三块范围不能同时为空（read/write 皆 `[]` 且 `web: "none"`） | `PERMISSION_ASK_EMPTY_SCOPE` |
| V3 | 工具体 | `tool_name` 在该成员**当前**选中的工具面里 | `TOOL_NOT_SELECTED` |
| V4 | 工具体 | `tool_name` 有 I/O 轴（在 `TOOL_AXES`），不是 `permission_ask`、不是 `run_code`、不是 `team_*` | `PERMISSION_ASK_UNBOUND` / `PERMISSION_ASK_RECURSIVE` / `PERMISSION_ASK_TARGET_FORBIDDEN` |
| V5 | 工具体 | payload 通过目标工具闭集 schema；纯 JSON；敏感键检测 | `PERMISSION_ASK_PAYLOAD_INVALID` / `PERMISSION_ASK_PAYLOAD_SENSITIVE` |
| V6 | 工具体，读当前 `E` | 每个申报定位器都被 **askCells(E)** 覆盖；allow 区、deny 区、区外一律不可申报 | `ASK_SCOPE_NOT_ASKABLE`（`details.outside` 列出越界定位器与 `regionClass`） |
| V7 | 工具体，用 payload 的目标参数 | 目标工具的真实目标落在申报范围内（`read`/`write`/`edit`/`delete_file`/`move_file`/`patch_text` 的 path、`web_fetch` 的 host、`grep`/`glob` 的 path）；`bash`/`pwsh` 不可预知 → 记 `scopeKind: 'upper-bound'`，跳过此项 | `PERMISSION_ASK_SCOPE_MISMATCH` |
| V8 | 工具体，读 `tools.<target>.authorization` | 目标 P-gate：`deny` → 立即拒绝（零交互）；`ask` → 并入 gate 集；`allow` → 只有 S-gate | `LANE_DENY` |
| V9 | 工具体 | `E`/`envelope`/`stateDigest` 可读；运行时规则可信 | `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` / `POLICY_RUNTIME_REVISION_UNTRUSTED` |
| V10 | 工具体 | 同一成员实例没有在途的载体交互（单飞；见 §5 D7） | `PERMISSION_ASK_ALREADY_PENDING` |
| V11 | 工具体 | 当前不在另一个 carrier scope 内（禁止载体套载体） | `PERMISSION_ASK_RECURSIVE` |

`requestDigest = sha256(canonical({permission_request, reason, tool_call}))`，在 V1 通过后立即计算并贯穿全程（面板、批准行、事实、内层 scope）。它是**这次调用的身份**。

---

## 4. D. 执行语义：批准即执行

### 4.1 内嵌执行复用的是哪一条既有路径

批准后，工具体只做一件事：把**已经冻结、已经批准**的 payload 交给宿主自己的 dispatch 入口。

```text
工具体（批准后）
  → runWithCarrierScope({ carrierCallId, innerCallId, payloadDigest, declaredScope, gatesSatisfied, approvalId }, …)
  → dispatchGovernedToolCall(tools, { callId: innerCallId, name: tool_name, arguments: payload, agent, signal })
       （现状 packages/runtime/src/plugin/vnext/tool-executor-mount.mjs：本仓对 host `tools.execute` 的唯一 product seam）
  → host 的 pre-execute waterfall → 本仓 admission listener → guard → 工具 body
```

- **没有**第二条执行通路：工具体不 import 任何工具实现，不直接 `node:fs` / `node:child_process`，不解释 payload，不自己拼命令。
- 内层调用是宿主眼里的**一次正常调用**：同一个 `tools.execute`、同一组 `pre-execute` listener、同一个 `guard`、同一个执行器选择、同一个 plan 消费点、同一份事实账本。
- `dispatchGovernedToolCall` 现状只传 `{signal, callId, name, arguments, agent}`；本轮要求给这个**本仓自己的** seam 增加两个可选字段 `parent`（外层 `exec.token`）与 `rootCallId`（外层 `rootCallId`），把内层调用标成嵌套调用。宿主若不支持（当前 rc.2 的 batch 路径不透传），事实里记 `parentTokenAttached: false`，**id 关系不依赖该能力**（内层 id 是确定性的，见 §4.4）。这是产品代码改动，不是 upstream patch。
- 若 seam 报告没有 dispatch 契约/执行器（`A5SF_TOOL_EXECUTOR_CAPABILITY_MISSING` / `…_UNAVAILABLE`）→ 返回 `PERMISSION_ASK_DISPATCH_UNAVAILABLE`，**绝不**改用任何进程内直调作为回退。

### 4.2 carrier scope 是唯一的放行点

carrier scope 是一个 `AsyncLocalStorage` 作用域（现状已有同构先例：`approved-ask-receipt.ts` 的 `runWithApprovedAskExecutionScope` / `EXECUTION_SCOPE`）。它在 admission 的**同一个** pre-execute listener 里被读取，规则是四元组全等：

| 条件 | 不满足时 |
| --- | --- |
| `scope.state === 'open'` | `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND` |
| `exec.name === scope.toolName` | `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND` |
| `payloadDigestOf(exec.arguments) === scope.payloadDigest` | `PERMISSION_ASK_PAYLOAD_TAMPERED` |
| `exec.callId === scope.innerCallId` | `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND` |

四条全等 → **消费** scope（先置 `consumed` 再放行）并把 `gatesSatisfied` 里列出的 gate 视为已满足，然后继续走正常的 plan 编译与 guard。任何一条不等 → 拒绝，scope 保持未消费或直接作废（按失败侧决定，二者都是拒绝）。

`gatesSatisfied` 只允许两种取值：`['permission-scope']` 或 `['permission-scope','process-authorization']`。后者仅当 V8 判定目标 P-gate = `ask` 且该 gate 写进了同一次批准。

carrier scope **不做**的三件事：不修改 `E`、不替代 guard、不向 provider 发放任何 receipt。调用级 plan 的放行范围仍然只是 `declaredScope ∩ askCells(E)`（在**执行时**的 `E` 上取交），所以策略收窄会自动变成更小的上界。

### 4.3 为什么这不构成第二条执行通路（可验收的不变量）

| # | 不变量 | 检查方式 |
| --- | --- | --- |
| I1 | 只有宿主 dispatcher 能到达工具 body；载体模块不 import 工具实现，也不 import `node:fs`/`node:child_process` | A5/A9 式静态断言 + 依赖图 |
| I2 | 内层 plan 由**同一个**编译器从**同一份** `E` 编译；载体自己没有可见性计算 | 代码审查 + plan digest 复算 |
| I3 | 强制点不变：guard、provider、内核；carrier scope 只回答 gate，不回答"能不能碰这个路径" | 同一次执行同时产生 `ProviderFact`/`KernelDenialFact` |
| I4 | 一次执行只有一条 `ExecutionFact(executionKind='payload')`；carrier 的 `ExecutionFact(executionKind='carrier')` 复制结算，任何"执行次数"统计必须过滤 `payload` | 计数型验收（A30/A31） |
| I5 | 无回退：dispatch 不可用即失败，绝不直调 | 注入"无 dispatch"世界 |
| I6 | fail-closed：scope 缺失/不符/已消费一律拒绝 | A32/A34 |

### 4.4 id 关系与 plan

```text
carrierCallId        = 宿主分配（模型这一次工具调用）
innerCallId          = `ask:${carrierCallId}:1`      // 确定性：同一次批准只可能有一个内层调用
innerCall.rootCallId = carrierCall.rootCallId
innerCall.parent     = carrierCall.token（宿主支持时；否则事实记 parentTokenAttached:false）
```

- 确定性 id 的作用：**同一次批准不可能执行出第二个内层执行**。重放同一个 `carrierCallId` 会在 V0 被 `ADMISSION_REPLAY` 拒绝；重放同一个 `innerCallId` 会在内层准入被拒。
- 内层 plan 的 `planDigest` **额外**覆盖 `requestDigest` 与 `innerCallId`，所以"同一策略 + 同一 payload + 另一次批准"必然不同 digest，不能被复用。

### 4.5 结果如何回到模型

一次 `permission_ask` 调用最终只产生**一条**模型可见的工具结果：`status: 'executed'` 时是内层结果的逐字转交 + 一行批准回执；`status: 'refused'` 时是 isError 结果 + 稳定码。因此模型侧看到的是"一次调用、一个结果"，与用普通工具调用读文件/跑命令没有结构差异。

---

## 5. E. 拒绝 / 超时 / 取消 / 等待期变更

### 5.1 顺序不变量

1. 校验链（§3）先于任何交互；`deny` 判定先于 `ask` 判定；`ask` 判定先于执行器选择。
2. 交互结束后**必须**重读 `R` 与 `E`，用**批准时的同一个** `requestDigest`/`payloadDigest` 重校验，再编译，再执行；三步之间没有第二次交互。
3. 一个 `carrierCallId` 只有一次准入；一次批准只服务一个 `innerCallId`；`carrier scope` 只能被消费一次。

### 5.2 场景表（逐场景，无"取决于时序"）

| # | 场景 | 确定性行为 | 码 / 事实 |
| --- | --- | --- | --- |
| D1 | 等待期 leader **收窄**，未触及申报范围 | 批准有效；按新 `E` 编译内层 plan；`planDigest`/`stateDigest` 变化；不重新批准 | `executed` + `stateChangedDuringWait: true` |
| D2 | 等待期申报范围的**实际目标**落入 deny | 零执行；scope 不打开；不产生内层 plan | `POLICY_ASK_WITHDRAWN`；closure `refused` |
| D3 | 等待期申报范围整片变成 **allow** | 不再需要放行；按普通调用编译执行；事实里记 `approvalExercised: false` | `executed` |
| D4 | 等待期申报范围**部分**变成 allow | 只对仍为 ask 的部分放行；allow 部分本就不需要批准 | `executed` |
| D5 | 等待期目标 P-gate 由 `allow` 变 **ask**（批准集里没有这个 gate） | 不执行；要求新的完整交互（新载体调用） | `POLICY_REAUTHORIZATION_REQUIRED` |
| D6 | 等待期目标 `authorization` 变 **deny** | 立即拒绝，批准作废 | `LANE_DENY` |
| D7 | 同成员并发两个载体调用 | 单飞：第二个被拒；不同成员各自独立 | `PERMISSION_ASK_ALREADY_PENDING` |
| D8 | **拒绝**（ControlDecision = deny） | 内层调用一次都不执行；`innerCallId` 从不生成 | `PERMISSION_ASK_DENIED`；closure `denied` |
| D9 | 请求被 **Stop / abandon** | 耐久 abandon 为终态；不执行；迟到的决定不能复活 | `ADMISSION_APPROVAL_WAIT_ABORTED` / `ADMISSION_APPROVAL_ABANDONED` |
| D10 | **超时** | `deadline` 到点 → abort → 耐久 abandon（`ask-timeout`）→ 拒绝；迟到 decision 报 `CONTROL_REQUEST_ABANDONED` | `PERMISSION_ASK_TIMEOUT` |
| D11 | 进程在等待中**退出/崩溃** | 载体调用结算 `UNKNOWN`，绝不重放；boot 恢复把上一代 `inline` 未决请求一律 abandon（`boot-recovery`） | `ADMISSION_APPROVAL_ABANDONED` + `UNKNOWN` |
| D12 | 成员 close / 代际变化 | 交互关闭，拒绝；已打开的 scope 作废 | `ADMISSION_MEMBER_CLOSED` / `ADMISSION_GRANT_STALE` |
| D13 | 等待期目标工具被**取消选中** | 拒绝；不再有任何执行 | `TOOL_NOT_SELECTED` |
| D14 | 批准后、dispatch 前 Stop 到达 | 检查 `signal` 后拒绝，零 dispatch | `ADMISSION_APPROVAL_WAIT_ABORTED` |
| D15 | 内层执行中 Stop / kill | 内层按执行器语义结算（kill → `UNKNOWN`）；carrier 返回中止结果；**绝不重派** | `ExecutionFact.settlement='UNKNOWN'` |
| D16 | 重放同一 `carrierCallId` | 拒绝；不产生第二次批准、第二次执行 | `ADMISSION_REPLAY` |
| D17 | 同一批准被用来执行第二个 payload / 第二次 `innerCallId` | 拒绝；scope 已消费 | `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND` |

**超时参数**：`deadline = 交互开始 + permissionAskTimeoutMs`，闭集 `[60000, 3600000]`，默认 `600000`（10 分钟）。超时不是"询问失败"，是**这次调用失败**：模型必须发起**新的**载体调用（新的 `requestDigest`、新的批准），这是显式的、被记录的动作。

### 5.3 内嵌 payload 在等待期间**不可**被修改（结论与理由）

结论：**不可，任何方向都不可**——不允许把它改宽，也不允许改窄，更不允许替换工具。

| 理由 | 说明 |
| --- | --- |
| 批准的对象就是具体 payload | 面板展示的是 `tool_name` + 逐字 payload 摘要 + `payloadDigest`；人能批准的唯一对象是那一份。改动后"人看到 X、机器执行 Y" |
| 改窄同样有害 | 改窄会静默替换**将要运行的程序**（例如换一条同范围但不同副作用的命令），审计里看不出差别，因为范围没变 |
| 技术上已经不可能 | 宿主在 policy 之前把参数 deep-frozen（见 `ToolExecution` 注释），载体只持有一份 canonical 副本，`payloadDigest` 已写入批准行；内层准入按 §4.2 四元组重算 digest |
| 尝试的表现 | 任何不一致 → `PERMISSION_ASK_PAYLOAD_TAMPERED`，零执行、scope 作废、closure `refused` |

要换一个 payload，唯一合法路径是**新的载体调用**（新交互、新批准）。这不是限制，而是"批准=对这一次执行负责"的定义。

---

## 6. F. 审计事实

### 6.1 事实清单

| 事实 | 写入者 / 时机 | 关键字段 | 谁读 | 保留 |
| --- | --- | --- | --- | --- |
| `PermissionAskCarrierRequestFact` | 工具体，交互发起前 | `carrierCallId`、`toolBinding`、`tool_name`、`requestDigest`、`payloadDigest`、`permission_request`（规范化）、`reason`+`reasonDigest`、`gates[]`、`stateDigestAtRequest`、`deadline`、`controlRequestId` | 复核 UI、审计、还原 | 与 TeamSession 耐久存储同寿命 |
| `ControlRequest` / `ControlDecision`（现状） | ControlService | `requestId`、`summary`（含 `tool_name` + payload 摘要 + 申报范围 + `requestDigest`）、`correlation = carrier:<carrierCallId>`、`decider`、`decidedAt`、`decision` | pending-list、路由、UI | 现状不变 |
| `PermissionAskCarrierClosureFact` | 工具体，出口唯一 | `carrierCallId`、`outcome ∈ executed/denied/timeout/aborted/withdrawn/refused/invalid`、`requestDigest`、`innerCallId?`、`dispatchAttempts`、`refusalCode?` | 审计、计数 | 同上 |
| `AdmissionFact`（载体，扩展） | 准入层 | `callId`（载体）、`role='carrier'`、`decision`、`refusalCode` | 结算、审计 | 同上 |
| `AdmissionFact`（内层，扩展） | 准入层 | `callId`（内层）、`role='payload'`、`carrierCallId`、`requestDigest`、`planDigest`、`stateDigestAtExecute`、`gatesSatisfiedFrom`、`decision` | 结算、审计、模型错误呈现 | 同上 |
| `ExecutionFact`（内层） | 执行器 | `callId`=内层、`executionKind='payload'`、`carrierCallId`、`planDigest`、`exit`、`settlement` | 结算、计数、审计 | 同上 |
| `ExecutionFact`（载体） | 执行器 | `callId`=载体、`executionKind='carrier'`、`innerCallId`、`settlement`（复制内层） | 结算 | 同上 |
| `KernelDenialFact`（新） | 执行器，观察到权限拒绝时 | `callId`、`planDigest`、`observedPath?`、`regionClass ∈ ask/deny/outside/unknown`、`source ∈ stderr/exit/provider` | 模型提示、审计 | 同上 |
| `ProviderFact` / guard consult（现状） | provider guard | `method`、`locator`、`decision`、`code`、`planDigest` | 复核、A9 面审计 | 同上 |

- **分区原则**：一个事实只回答一个问题。请求 ≠ 批准 ≠ 执行 ≠ 内核拒绝，四者可独立检索。
- **不新增"审批账本"**：批准仍只由 ControlService 的行表示，避免第二权威（BL-09 既有约束）。
- **计数规则（必须写进查询）**："执行了几次"只能数 `ExecutionFact(executionKind='payload')`；载体自身那条不是一次 I/O 执行。

### 6.2 与 receipt 的关系（现状 `approved-ask-receipt.ts`）

| 项 | 新语义 |
| --- | --- |
| receipt | **可继续写，仅作审计**；不得作为执行凭据，不得作为 provider 的授权输入 |
| `RECEIPT_NOT_IN_SCOPE` | 不再是授权拒绝码；provider 的授权来源是**调用级 plan**（`planDigest` + 执行作用域） |
| `ADMISSION_GRANT_*` 一次性 grant | 退出权限 ask 路径；carrier scope 是**gate 满足**的凭据，不是权限内容的凭据，且只对 `innerCallId` 有效 |
| 重放 | 由 `carrierCallId` 唯一性 + scope 一次性 + `innerCallId` 确定性三重保证 |

### 6.3 三个 digest 的分工

`stateDigest` 覆盖未撤销运行时规则集（策略身份、缓存键、等待期变化判定）；`requestDigest` 覆盖这一次载体调用的**全部输入**（`permission_request` + `reason` + `tool_call`）；`planDigest` 覆盖编译产物（`E` 的投影、`askCells`、`clampedRuntimeCells`、预算、身份）并**额外**覆盖 `requestDigest` 与 `innerCallId`。三者都不是凭据。

### 6.4 如何从事实还原"这次执行是谁批准的、范围是什么"

固定四跳，顺序不可换：

1. `ExecutionFact(callId=innerCallId, executionKind='payload')` → 取 `carrierCallId`、`planDigest`、`settlement`。
2. `PermissionAskCarrierRequestFact(carrierCallId)` → 取 `requestDigest`、`payloadDigest`、`permission_request`、`reasonDigest`、`controlRequestId`。
3. `ControlRequest/ControlDecision(requestId=controlRequestId)` → 取 `decider`、`decidedAt`、`decision`、`summary`。
4. `AdmissionFact(callId=innerCallId, role='payload')` → 取 `planDigest`、`stateDigestAtExecute`、`gatesSatisfiedFrom`。

四跳回答四个不同问题：**执行了什么**（payloadDigest + planDigest）、**申报了什么**（permission_request + reasonDigest）、**谁批的**（decider/decidedAt）、**按哪份策略跑**（stateDigestAtExecute）。任何一跳缺失即视为审计不完整，**不得**用另一跳推测补齐（`UNKNOWN` 是结果，不是异常）。

---

## 7. G. 与进程级 ask 的关系

### 7.1 两层 ask 合并为一次交互（唯一形态）

| 层 | 回答什么 | 来源 | 本次调用里的表现 |
| --- | --- | --- | --- |
| S-ask | 能触碰哪些路径/host | 载体 `permission_request` + `E.askCells` | gate `permission-scope` |
| P-ask | 这次目标工具调用能不能执行 | `tools.<target>.authorization` | gate `process-authorization` |

- 合并条件：V8 判定目标 P-gate = `ask`。此时**一个** ControlRequest 的 `gates` 同时含两项，**一条** ControlDecision 同时覆盖两项。
- 目标 P-gate = `allow`：只有 S-gate；不得凭空多问一次进程授权。
- 目标 P-gate = `deny`：`LANE_DENY`，零交互（不存在"问一下能不能越过 deny"）。
- **不合并的路径不存在**：如果内层准入在执行时算出一个不在 `gatesSatisfied` 里的 ask gate（例如等待期新增），结果是 `POLICY_REAUTHORIZATION_REQUIRED` 拒绝，而**不是**开第二个面板。理由：模型侧一次调用只能承受一次交互；出现第二个面板就意味着"批准后还能再问一次"，同步执行模型被破坏。

### 7.2 谁做决定

不新造裁决者：沿用 ControlService 现有的路由与 case/leg 机制（现状 `requestControl` / `requestApprovalLeg`，`executionCoupling: 'inline'`，`correlation = carrier:<carrierCallId>`，`actionName = 'permission-ask'`）。默认 `leader-approval`；需要人类时 `user-approval`。载体只负责把两个 gate 写进同一个请求，**从不**自己决定、不缓存决定、不把决定转成 token。

### 7.3 面板显示什么（字段即事实字段）

| 区块 | 内容 |
| --- | --- |
| 身份 / 调用 | 成员实例 id、`templateId`、`sessionId`、`instanceGeneration`、`carrierCallId`、目标工具名、`innerCallId` |
| Gate 列表 | `['permission-scope']` 或 `['permission-scope','process-authorization']`；每项带自己的理由 |
| 申报范围 | `read[]` / `write[]` 规范化后的定位器；`web` 的 `none` 或 host 列表；`scopeKind: 'upper-bound'`（PTY/subprocess）或 `'exact'`（FS/web） |
| 将要执行的调用 | `tool_name` + **逐字 payload 摘要**（≤ 2 KiB 预览，附完整 `payloadDigest`）+ 目标工具的 `authorization` 值 |
| 理由 | `reason` 原文 + `reasonDigest` 短格式 |
| 策略 | `stateDigestAtRequest` 短格式、预测的 `planDigest`（批准后以重编译为准） |
| 时效 | `deadline`、剩余秒数 |
| 明示 | "批准后 payload 会执行**一次**；拒绝则一次都不执行；批准只覆盖这一次调用与这两个 gate；等待期间策略可能变化，执行按变化后的策略；payload 在等待期间不可修改" |

### 7.4 一次批准覆盖什么 / 不覆盖什么

| 覆盖 | 不覆盖 |
| --- | --- |
| 该 `carrierCallId` 的 S-ask（申报范围 ∩ 执行时 ask 区） | 任何其他 `carrierCallId` 或 `innerCallId` |
| 该载体调用在 V8 时并入的 P-ask（仅当值为 `ask`） | 之后才出现的 gate（D5） |
| 一次内层执行 | 两次执行、重试、延后兑换 |
| — | 任何权限内容、任何令牌、任何 grant |

---

## 8. H. 边界与反例

### 8.1 PTY 的不精确性（`scopeKind: 'upper-bound'`）

对 `sandbox-pty`（以及任何声明式归因不可信的执行器）：`内层可见集合 = allowCells(E) ∪ (申报范围 ∩ askCells(E))`。

- 申报范围是**上界**：批准它不等于"这些路径会被访问"，只等于"最多可以访问到这里"。
- 实际路径由内核按内层可见集合放行/拒绝。超出上界 → 内核拒绝（`EACCES`），**不自动放宽、不重试、不提示"再加一点"**。
- 被拒时模型看到：

```text
status: executed（内层确实跑了）
→ 内层结果 error.info.code = PLAN_DENIED_AT_KERNEL
→ KernelDenialFact.regionClass ∈ ask | deny | outside | unknown
```

- 面板与文档文案**不得**声称 PTY 的申报"精确覆盖了实际访问"；`unknown` 表示不可观测，不表示"没问题"。
- `bash`/`pwsh` 的 payload 里如果包含网络动作而 `permission_request.web` 是 `"none"`，这不是校验期能判定的（V7 跳过），由网络轴在执行期拒绝；事实里同时有 `KernelDenialFact` 或 `ProviderFact`。

### 8.2 web / network 轴

- `web: {hosts:[…]}` 的每个 host 必须被 **network ask 区**覆盖（`network.ask` 列出，或 `default: ask` 且不在 `allow`/`deny`），否则 `ASK_SCOPE_NOT_ASKABLE`。
- `tool_name = web_fetch` 时，`payload` 里的 host 必须落在申报 hosts 内（或其后缀精确匹配同一条 host 规则），否则 `PERMISSION_ASK_SCOPE_MISMATCH`——这一项在**交互前**就能判定。
- `web: "none"` 时 `tool_name` 不得是 `web_fetch` → `PERMISSION_ASK_SCOPE_MISMATCH`；`bash` 里的网络访问留给执行期。

### 8.3 反例清单（看起来合理，必须拒绝）

| # | 调用形状 | 为什么必须拒绝 | 错误码 |
| --- | --- | --- | --- |
| H1 | `tool_call.tool_name = "permission_ask"` | 载体套载体：一次批准会变成任意深的执行树，交互次数失控 | `PERMISSION_ASK_RECURSIVE` |
| H2 | 申报 `read: ["./"]`（整个工作区），而 ask 区只有 `./src` | 申报不是 ask 区子集；允许它等于"问一下就把 allow/deny 区一并放开" | `ASK_SCOPE_NOT_ASKABLE` |
| H3 | 申报只落在 allow 区（"多问一次更安全"） | allow 区不需要问；把 allow 当 ask 会制造可被拒绝的正常调用 | `ASK_SCOPE_NOT_ASKABLE` |
| H4 | 在 deny 区申报（静态或运行时 deny） | deny 区永不可问，批准不能越过 deny | `ASK_SCOPE_NOT_ASKABLE` |
| H5 | 申报 `read: ["./src"]`，payload 是 `read {path:"./secrets/x"}` | 申报与真实目标不符；V7 在交互前就应拒绝 | `PERMISSION_ASK_SCOPE_MISMATCH` |
| H6 | `tool_name: "bash"` 的 payload 里带 `read`/`write` 之外的工具语义（想顺手调 `web_fetch`） | 载体只执行一个具名工具；跨工具批量不是一次调用 | `PERMISSION_ASK_PAYLOAD_INVALID` |
| H7 | `tool_name` 未被该成员选中 | 未装配的工具不能作为执行目标；这不是"隐藏"，是未绑定 | `TOOL_NOT_SELECTED` |
| H8 | `tool_name: "team_grant_permission"` / `"team_resolve_control"` | 权威变更不得搭载审批面板；批准面板不能变成"批一次就改权限" | `PERMISSION_ASK_TARGET_FORBIDDEN` |
| H9 | `tool_name: "run_code"` | PTC 由产品裁决不支持；包一层会复活嵌套 dispatch 提权路径 | `PERMISSION_ASK_TARGET_FORBIDDEN` |
| H10 | payload 带未知键（如 `payload.authorization = "allow"`） | 目标工具 schema 是闭集；越界字段会变成"用 payload 请求权限" | `PERMISSION_ASK_PAYLOAD_INVALID` |
| H11 | payload 含 `apiKey` / `password` / `token` 形状的键 | payload 会被逐字复制进面板与耐久事实；凭据不得进入审批账本 | `PERMISSION_ASK_PAYLOAD_SENSITIVE` |
| H12 | payload 20 KiB 或深 12 层 | 超出人能审的边界；用体积掩盖真实副作用 | `PERMISSION_ASK_PAYLOAD_TOO_LARGE` |
| H13 | `read: []`、`write: []`、`web: "none"` | 没有任何范围要申报，应当直接用普通调用或 P-ask | `PERMISSION_ASK_EMPTY_SCOPE` |
| H14 | 复用上一次的 `requestDigest` / 重发同一个 `carrierCallId` | 批准绑定 payload 摘要与调用身份；重放会变成第二次执行 | `ADMISSION_REPLAY` / `PERMISSION_ASK_PAYLOAD_TAMPERED` |
| H15 | 同一成员连发两个载体调用 | 单飞：审批队列与执行都可读；并发会在一次执行里塞两次批准 | `PERMISSION_ASK_ALREADY_PENDING` |
| H16 | `web: {hosts: ["*.example.com"]}` | 通配不进入闭集；host 必须精确 | `PERMISSION_ASK_MALFORMED` |
| H17 | 内核拒绝后在同一次调用里改 payload 重试 | 禁止"调用内的自动回退与提权"；只能新调用 + 新批准 | `PLAN_DENIED_AT_KERNEL`（无自动重试） |

---

## 9. I. 验收用例（输入 → 期望观察值）

> 每条都要有**反向对照**（旧实现应失败）。编号接 `03` §3；本轮同时改写 A16/A16b/A18–A21，并新增 A30–A36。

| ID | 输入 | 期望观察值 |
| --- | --- | --- |
| **A16** | 载体等待期把**不相关**路径收窄；批准后执行 | 执行的是收窄后的 `E`：`planDigest`、`stateDigestAtExecute` 与交互开始时不同；**不需要**第二次批准；事实 `stateChangedDuringWait=true`；无任何 grant/token 行 |
| **A16b** | 等待期把申报范围的**实际目标**移入 deny | 零执行；`POLICY_ASK_WITHDRAWN`；closure `outcome='refused'`；`innerCallId` 不出现；`ExecutionFact` 不写 |
| **A17** | （03 既有，未改）需要 `hideSubtree` 的 PTY plan | `SANDBOX_BACKEND_UNAVAILABLE`，不退化 |
| **A18** | 目标的实际参数落在 ask 区，模型**没有**用 `permission_ask` 包裹 | 零执行、零交互面板；`POLICY_ASK_REQUIRED`；不自动转审批 |
| **A19** | 载体申报范围越出 ask 区（含 allow 或 deny 部分） | `ASK_SCOPE_NOT_ASKABLE`；零交互、零执行；`details.outside` 列出越界定位器与 `regionClass` |
| **A20** | 载体包裹 `authorization: ask` 的 `bash`，且申报 write 在 ask 区 | 恰好 **1** 条 ControlRequest、**1** 条 ControlDecision、**1** 条面板；`gates` 含两项；内层恰好执行 **1** 次；无第二次询问 |
| **A21** | 内核拒绝后，模型改大申报范围重试 | 重试是**新的**载体调用（新 `carrierCallId`、新 `requestDigest`、新交互）；旧 `innerCallId` 不重放（`ADMISSION_REPLAY`）；事实里两次可区分 |
| **A22** | 重发已执行过的 `carrierCallId` | `ADMISSION_REPLAY`；无第二次批准、无第二次执行；`dispatchAttempts` 仍为 1 |
| **A23** | 同成员并发两个载体调用 | 第二个 `PERMISSION_ASK_ALREADY_PENDING`；第一个不受影响；两者不合并 |
| **A24** | 交互超时（`deadline` 到点） | `PERMISSION_ASK_TIMEOUT`；耐久 abandon（`ask-timeout`）；迟到的 decision 报 `CONTROL_REQUEST_ABANDONED`；零执行 |
| **A25** | 运行中把 `deny` 放宽到 `ask`（envelope 允许），随后载体申报并批准 | 放宽前：申报该路径 → `ASK_SCOPE_NOT_ASKABLE`；放宽后：可申报、可批准、可执行；`stateDigest` 变化；无新会话/新团队/新 plan 文件 |
| **A26** | 运行中把 `deny` 放宽到 `allow`，但 `maximumEffect=ask` | 变更被拒 `PERMISSION_ENVELOPE_EXPANSION_DENIED`，`remedy='new-blueprint-new-team'`；`E` 不变 |
| **A27** | PTY：批准上界 `./src`，命令读 `./src/../secrets/x` | 内核拒绝；`PLAN_DENIED_AT_KERNEL` + `KernelDenialFact.regionClass='deny'` 或 `outside`；无自动重试；面板文案含"上界" |
| **A28** | 策略重放损坏：某 `RuntimePermissionRule.approvalId` 不存在 | 编译拒绝 `POLICY_RUNTIME_REVISION_UNTRUSTED`；**不回退**到 `L0`；零执行 |
| **A29** | 静态检查：`admission`/provider 源内不得出现 `receipt` 作为授权判据 | grep 断言：`receipt` 只出现在审计写入路径；`RECEIPT_NOT_IN_SCOPE` 不再由 guard 抛出 |
| **A30** | 载体被批准，payload 是普通 `read` | 目标工具**恰好执行 1 次**：`ExecutionFact(executionKind='payload')` 计数 = 1、`dispatchAttempts = 1`、closure `executed`；模型收到内层结果 + 一行批准回执 |
| **A31** | 载体被**拒绝** | 目标工具**零次执行**：无 `innerCallId` 的 `ExecutionFact`、无 `AdmissionFact(role='payload')`、目标工具体的 spy 调用数 = 0；closure `denied`；模型收到 `PERMISSION_ASK_DENIED` |
| **A32** | 批准后，测试钩子在 dispatch 前改动内层参数（模拟篡改） | `PERMISSION_ASK_PAYLOAD_TAMPERED`；零执行；scope 作废；closure `refused` |
| **A33** | 内层调用尝试第二个 payload（同 scope 再 dispatch 一次） | `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND`；第二次零执行；第一次的 `ExecutionFact` 不受影响 |
| **A34** | 注入"无 dispatch 契约"的 tools 服务 | `PERMISSION_ASK_DISPATCH_UNAVAILABLE`；**没有**任何进程内直调回退；静态断言：载体模块不 import 工具实现、不 import `node:fs`/`node:child_process` |
| **A35** | payload 含 `apiKey` 键 / 体积超限 / 未知键 | 分别在交互前 `PERMISSION_ASK_PAYLOAD_SENSITIVE` / `PERMISSION_ASK_PAYLOAD_TOO_LARGE` / `PERMISSION_ASK_PAYLOAD_INVALID`；零交互、零执行 |
| **A36** | `web_fetch` 的 payload host 不在申报 hosts 内 | `PERMISSION_ASK_SCOPE_MISMATCH`；零交互、零执行；`details` 给出 host 与申报集合 |

**反向对照要点**：A18 在旧实现会"自动弹审批"（错误）；A20 在旧实现会走两次交互；A22 在旧实现可凭 receipt 复用（错误）；
A30/A31 在旧两步模型里无法表达"批准即执行"，只能验证"模型再发一次"（错误）；A34 若实现成直调工具函数，A31 的 spy 计数会变成 1 且 A34 无码可报。

---

## 10. 与现有文档 / 实现的冲突（不改原文件，只登记）

| # | 位置 | 原文 / 现状 | 与本文的冲突 | 建议 |
| --- | --- | --- | --- | --- |
| C1 | `04` 问题 5 §(3) | "已生效的 leader 运行时权限变更（…已持久化的 revision）" | "revision"暗示新版本策略；用户更正为运行中直接生效，**无新 revision** | 改为"已生效的运行时变更状态"，以 `stateDigest` 标识 |
| C2 | `04` 问题 5 §(4) 表 | "产生新 revision、新 plan、新会话" | 同上，且"新会话"与"不产生新团队/会话"矛盾 | 改为"产生一条持久变更记录；立即生效" |
| C3 | `02` §5.2 | "（须落在 `permissionMutationEnvelope` 内 → 新 revision → 新 plan → 新会话）" | 同 C2 | 同上 |
| C4 | `01` §4 | "ask 是交互，不是边界…若沙箱看不见目标，批准也没用" | 本文要求"调用级 plan = `allow ∪ (申报 ∩ ask)`"，否则 ask 区永远无法执行 | 改为"批准不改变策略；**申报**定义本次调用的可见上界，沙箱仍按该上界拒绝超界访问" |
| C5 | `03` §5 | "不做'批准即扩权'。批准只解除暂停，不改变 plan" | 同 C4 | 改为"批准不改变**策略 plan**；调用级 plan 由申报确定，且只含 ask 区" |
| C6 | `02` §2.5 | "缓存粒度 `(member, tool, generation)`；不做每调用编译" | 运行时状态可任意时刻变化，且交互后必须重编译 | 缓存键补 `stateDigest`；同 digest 复用，digest 变化才重编译 |
| C7 | 现状 `admission-port.mjs:863-873` | 批准把 `policyRevision` 绑进 grant，"策略在批准与执行之间重编译则 spend 时拒绝" | 与"等待期间策略变了就跑变后的那份"相反 | 权限 ask 路径不再 mint grant；重编译读取当前 `stateDigest`，只重校验申报范围 |
| C8 | 现状 `approved-ask-receipt.ts` | provider 以 receipt 为授权输入 | 与"receipt 只作审计"冲突 | guard 改为读调用级 plan；receipt 保留写入、退出判定 |
| C9 | `03` §3 | 表止于 A17，无 A18–A21 | `04` 已引用 A18–A20 | **本轮已改**：03 §3 补 A16/A16b/A18–A21 |
| C10 | `03` §3 A16/A16b | 只写"收窄后按新 plan 执行"，A16b 用 `ASK_SCOPE_NOT_ASKABLE` | 与 08 的 `POLICY_ASK_WITHDRAWN`（批准后落入 deny）不一致 | **本轮已改**：03 两行按载体语义重写 |
| C11 | `03` §1.1 | `permission_ask(name, read[], write[], reason)` 旧签名 | 新载体是 `permission_ask(permission_request, reason, tool_call)` | **本轮已改**：03 §1.1 该行 |
| C12 | `02` §5.2 | "模型在 payload 里附带 ask + 范围 + 原因摘要"（两步） | 新载体一次调用承载申报 + 执行 | **本轮已改**：02 §5.2 改"用 `permission_ask` 包裹目标调用"，其余保留 |
| C13 | 宿主 `packages/core/tools/src/contracts.ts` | `PreToolDecision` 明确不含输入改写 | 决定了"批准后执行"不能靠 pre-execute 替换调用，只能由载体在 body 内经宿主 dispatch 发起嵌套调用 | 本文 §2.1/§4.1 已按此定形；不需要宿主改动 |
| C14 | `04` S5 七段 | 仍按"声明"语义写（声明 id、matchRule、消费） | 与"批准即执行"的一步语义不同 | 另一子代理修订 04；本文不依赖其措辞 |
| C15 | `05` §2.5.3 | "声明**载体待定**（推荐 A…）" | 载体已描述旧形态 | **本轮已改**：`05` §2.5.3 改为"载体已定（S5 裁决）"并写明 payload 形态；语法与本文一致（蓝图只表达 ask 区） |

> C4/C5 是**语义级**冲突，不是措辞问题：不修正的话，实施者会做出"批准后仍无法执行 ask 区"的死锁，或"把 ask 当 allow 编译"的静默放宽（`02` §2.3 明令禁止）。

---

## 11. 需要对齐的接口点（6 条）

| # | 对齐对象 | 需要确认的内容 |
| --- | --- | --- |
| 1 | `bp-grammar` | `io.read/write.ask` 保持 v4 冻结形状；新增校验 `BLUEPRINT_ASK_SHADOWED`（ask 定位器被同车道 deny 完全覆盖即拒绝）；部分重叠合法 |
| 2 | `bp-grammar` | 编译器必须输出 `authorization.askCells` 与 `visibility` 分列；`ask` 永不进入 `visibility`（`02` §2.3）；`askSource` 与 `laneSource` 同构 |
| 3 | 主设计者 / 产品装配 | `permission_ask` 作为第 16 个产品工具（`in-process`、无 io、条件挂载、不属于 15 个 `team_*` 闭集）；准入层增加 `product-carrier` 分类；`03` §1.1 已列 `packages/tools/src/permission-ask.ts` |
| 4 | 主设计者 / ControlService | 批准行需承载 `requestDigest`、`payloadDigest`、`permission_request`、`gates[]`、`stateDigestAtRequest`；仍是**一条**请求 + **一条**决定；`actionName = 'permission-ask'` |
| 5 | 主设计者 / dispatch seam | `tool-executor-mount.mjs#dispatchGovernedToolCall` 增加可选 `parent` / `rootCallId`（本仓代码，非 upstream patch）；缺失时事实记 `parentTokenAttached:false`，id 关系仍成立 |
| 6 | 主设计者 | `RuntimePermissionRule` 持久形状、`stateDigest` 定义、撤销语义（按 `ruleId` 显式撤销，禁止反向规则）；与 P6 逐工具收窄通道合并为同一条记录流 |

---

## 12. 附：拒绝码总表（本文定义/引用，完整）

> 规则（`02` §8）：一个原因一个码；同义码禁止并存；每个码要有触发条件、英文模板与槽位。

| 归属 | 码 | 触发条件 | 英文消息模板（槽位） |
| --- | --- | --- | --- |
| 载体工具体（零交互、零执行） | `PERMISSION_ASK_MALFORMED` | 闭集字段缺失/多余、类型错、locator 非法、`reason` 长度、`web` 形状、通配 host | `permission request is malformed: {field} {problem}; expected {expected}` |
| 同上 | `PERMISSION_ASK_EMPTY_SCOPE` | `read`/`write` 皆 `[]` 且 `web: "none"` | `permission request declares no scope; use the process ask instead` |
| 同上 | `PERMISSION_ASK_UNBOUND` | `tool_name` 无 I/O 轴（`in-process`/`mcp-gateway`/`team_*`） | `tool {tool} has no I/O axis and cannot be wrapped in a permission ask` |
| 同上 | `PERMISSION_ASK_TARGET_FORBIDDEN` | `tool_name` 为 `permission_ask`/`run_code`/权威变更或 control 工具 | `tool {tool} may not be executed through a permission ask: {why}` |
| 同上 | `PERMISSION_ASK_RECURSIVE` | `tool_name = permission_ask`，或当前已在 carrier scope 内 | `a permission ask cannot be nested inside another permission ask` |
| 同上 | `PERMISSION_ASK_PAYLOAD_INVALID` | payload 未通过目标工具闭集 schema / 非纯 JSON / 深度超限 / 未知键 | `payload for {tool} is invalid: {field} {problem}` |
| 同上 | `PERMISSION_ASK_PAYLOAD_TOO_LARGE` | 请求 > 24 KiB 或 payload > 16 KiB | `payload is {bytes} bytes; the limit for a reviewable call is {limit}` |
| 同上 | `PERMISSION_ASK_PAYLOAD_SENSITIVE` | payload 任意深度出现凭据形状的键 | `payload contains credential-shaped field {path}; the payload is copied into the approval record` |
| 同上 | `ASK_SCOPE_NOT_ASKABLE` | 申报定位器不被 `askCells(E)` 覆盖（allow/deny/区外） | `declared scope is not askable; outside: {locators}` |
| 同上 | `PERMISSION_ASK_SCOPE_MISMATCH` | 内嵌 payload 的真实目标越出申报范围（FS path、web host） | `actual target {target} is outside the declared scope` |
| 同上 | `TOOL_NOT_SELECTED` | `tool_name` 不在该成员当前工具面 | `tool {tool} is not selected for member {member}` |
| 同上 | `LANE_DENY` | 目标 `authorization: deny` | `tool {tool} is denied by authorization for member {member}` |
| 同上 | `PERMISSION_ASK_ALREADY_PENDING` | 同成员已有在途载体交互 | `an approval for member {member} is already pending ({requestId}); one at a time` |
| 同上 | `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` | `E`/envelope/`stateDigest` 不可读 | `the effective policy context is unavailable; refusing instead of guessing` |
| 同上 | `POLICY_RUNTIME_REVISION_UNTRUSTED` | 运行时规则不可信（envelope 越界、`approvalId` 不存在、语法不可解析） | `runtime permission state is untrusted: {ruleId} {problem}` |
| 等待 / 结算 | `PERMISSION_ASK_DENIED` | ControlDecision = deny | `the permission ask for {tool} was denied by {decider} at {decidedAt}` |
| 同上 | `PERMISSION_ASK_TIMEOUT` | `deadline` 到点 | `the permission ask for {tool} timed out at {deadline}; nothing was executed` |
| 同上 | `ADMISSION_APPROVAL_ABANDONED` | 耐久 abandon 为终态 | `the approval request {requestId} was abandoned ({reason}); nothing was executed` |
| 同上 | `ADMISSION_APPROVAL_WAIT_ABORTED` | Stop / signal 中止等待或 dispatch 前中止 | `the wait for approval {requestId} was aborted; nothing was executed` |
| 同上 | `CONTROL_REQUEST_ABANDONED` | 迟到的 decision 落到已 abandon 的请求 | `control request {requestId} was already abandoned ({reason})` |
| 同上 | `POLICY_ASK_WITHDRAWN` | 批准后申报范围（或实际目标）落入 deny | `the declared scope for {tool} is no longer askable after the policy changed; the approval is void` |
| 同上 | `POLICY_REAUTHORIZATION_REQUIRED` | 出现批准集外的 ask gate | `a gate not covered by the approval appeared ({gate}); a new permission ask is required` |
| 同上 | `PERMISSION_ASK_PAYLOAD_TAMPERED` | 内层参数 digest 与批准时不一致 | `the payload digest changed after approval; refusing to execute an unapproved call` |
| 同上 | `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND` | scope 缺失/已消费/身份不符 | `the carrier scope for {carrierCallId} is not available (state: {state})` |
| 同上 | `PERMISSION_ASK_DISPATCH_UNAVAILABLE` | 无 dispatch 契约或无选中执行器 | `the host dispatcher is unavailable ({code}); the payload was not executed` |
| 准入 / 既有 | `ADMISSION_REPLAY` | 同一 `callId` 第二次准入 | `call {callId} was already admitted; replay is refused` |
| 同上 | `ADMISSION_MEMBER_CLOSED` / `ADMISSION_GRANT_STALE` | 成员关闭 / 代际过期 | 沿用现状文案 |
| 执行器 / 既有 | `PLAN_DENIED_AT_KERNEL` | 内核拒绝越界访问 | `the kernel denied {operation} on {path}; it is outside the approved upper bound` |
| 编译 / 蓝图 | `PLAN_UNEXPRESSIBLE` | 策略无法被 confiner 表达 | 沿用 01/02 文案 |
| 同上 | `BLUEPRINT_ASK_SHADOWED` | ask 定位器被同 lane deny 完全覆盖（解析期） | `ask locator '{locator}' at '{path}' is fully shadowed by deny` |
| 同上 | `POLICY_ASK_REQUIRED` | 无载体申报但目标可预知落在 ask 区 | `target is inside the ask zone; a permission ask is required` |
