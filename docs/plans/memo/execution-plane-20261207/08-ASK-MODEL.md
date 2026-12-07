# 08 — ask（审批）模型：实现级规格

> **状态**：DESIGN PROPOSAL / 可实现、可验收规格（2026-12-08）。
> **需求正本**：`04-OPEN-QUESTIONS.md` 问题 5（2026-12-08 用户裁决 + 同日二次修正）。
> **上位约束**：`01`（准入层与执行器分层）、`02`（策略模型 §2/§5.2）、`03`（验收 A16 等）、
> `05`（v6 `io` 冻结形状）。**本文只补“怎么做、失败报什么”，不重定义它们的结论。**
> **红线**：CORE PATCH BUDGET = 0。本文不新增 upstream 字段、不改宿主工具 schema。
> **证据**：a1-cut 的 `admission.ts` / `admission-port.mjs` / `approved-ask-receipt.ts` /
> `approval-takeover.ts` / `permission-mutation.ts` / `control/service.ts` 只读引用，标“现状”。

---

## 0. 术语与一句话结论

| 术语 | 定义 | 触发者 |
| --- | --- | --- |
| **进程级 ask**（P-ask） | `tools.<tool>.authorization: ask`：这次工具调用**能不能执行** | harness 自动，模型无法跳过（对无进程执行器等价于“调用级”） |
| **权限 ask**（S-ask） | 模型显式声明“这次调用可能触碰的读/写范围”；声明必须落在有效策略的 **ask 区** 内 | **模型**，通过 `permission_ask` 声明工具 |
| **有效策略** `E` | `ceiling(member) ∩ applyLive(lane(member,tool), R)`，`R` = 已生效 leader 运行时变更状态 | 编译器每次编译时计算 |
| **声明**（declaration） | 一次调用级、一次性、不可重放的 `(tool, read[], write[], reason)` 记录 | 模型 |
| **调用级 plan** | `E` 再叠加“本次声明的 ask 区临时转 allow”，仅对 `callId` 有效 | 编译器 |
| **P-ask/S-ask 合并交互** | 一个面板、一次批准、一条审计记录同时覆盖两个 gate | 准入层 |

**一句话**：ask 是**交互**，不是**凭据**。批准是布尔值，权限内容永远来自“当前有效策略 +
本次声明”；因此没有令牌、不能重放、不能延后兑换，等待期间策略变了就跑变后的那一份。

**固定管线（唯一顺序，所有场景按此展开）**：

```text
[1] 身份/代际/binding 校验          → 失败：ADMISSION_*（01 §6.2）
[2] 读当前 R 与 E，做声明校验        → 失败：PERMISSION_ASK_MALFORMED / POLICY_ASK_REQUIRED
    （校验先于任何交互：必然被拒的调用绝不开面板）
[3] 判定 P-ask 与 S-ask 的 gate 集合   → deny 任一侧：立即拒绝，零交互
[4] 合并为一次交互（0 或 1 次）       → 等待；超时/撤销/Stop 走 5.2
[5] 重新读 R（可能已变），重校验       → 失败：POLICY_ASK_WITHDRAWN / POLICY_REAUTHORIZATION_REQUIRED
[6] 编译调用级 plan（含 S 的一次性放行）→ 失败：PLAN_UNEXPRESSIBLE / SANDBOX_UNAVAILABLE
[7] 执行 → 结算（ExecutionFact）
```

---

## 1. A. 有效策略的合成算法

### 1.1 三个输入层

| 层 | 来源 | 形态 | 可变性 |
| --- | --- | --- | --- |
| `C` ceiling | `teamTemplate.members[].ioCeiling` | 三态分区（`read`/`write` 各一套） | 蓝图，运行期不变 |
| `L0` baseline lane | `tools.<tool>.io`，缺省 = `C` | 三态分区 | 蓝图，运行期不变 |
| `R` live runtime state | leader 在 `permissionMutationEnvelope` 内的持久变更 | 有序、只追加的规则记录 + 撤销记录 | **运行中即时生效** |

**`R` 的模型（按用户 2026-12-08 更正）**：运行时权限调整**不产生新 revision、不产生新 plan 文件、
不产生新团队、不产生新会话**。它就是一组当前生效的规则：

```ts
interface RuntimePermissionRule {
  readonly ruleId: string            // 稳定身份；撤销按 ruleId，不按“反向规则”
  readonly teamSessionId: string
  readonly memberInstanceId: string
  readonly toolBinding: string       // `${owner}/${toolName}`，与 plan.identity 同一坐标
  readonly operationClass: 'read' | 'write'
  readonly matcher: { kind: 'exact' | 'subtree'; path: string }   // 与 envelope 同语法
  readonly effect: 'allow' | 'ask' | 'deny'
  readonly direction: 'tightening' | 'expansion'
  readonly envelopeRuleIndex: number // direction='expansion' 时必填
  readonly approvalId?: string       // direction='expansion' 时必填（批准该变更的 control 行）
  readonly actor: string
  readonly stateSeq: number          // 追加序号，仅用于重放排序与 CAS，不是“策略 revision”
}
```

- 记录**只追加**；撤销写一条 `revoked(ruleId, actor, stateSeq)`，不改旧行。
- 不变量：**同一 `(binding, operationClass, matcher)` 上，后写的允许不会推翻先写的拒绝**——
  生效值取“覆盖该 cell 的所有未撤销规则里最严格的那一个”。要放宽必须先显式撤销限制规则（可审计），
  这消除“加一条 allow 就悄悄放宽”的路径。
- `stateDigest = hash(canonical(未撤销规则按 (operationClass, matcher, effect, ruleId) 排序))`。
  它是**内容指纹**，不是 revision：不产生文档、不产生会话；只进事实与缓存键。

### 1.2 分区算法（唯一实现）

```text
输入：C、L0、R（已按 memberInstanceId + toolBinding 过滤）、stateDigest
1. 取三条分区的全部边界，切成有限个 cell（cell = 不可再分的路径子树/点）
   —— 复用现状 permission-mutation.ts 的 region partition（laminar、不含资源枚举）
2. 对每个 cell c：
     rules(c) = { r ∈ R | r.matcher 覆盖 c }
     laneVal(c) = rules(c) 为空 ? L0(c)
                              : min_by_ladder(rules(c).effect)      # deny < ask < allow
     E(c) = min_by_ladder(C(c), laneVal(c))                        # §1.3 真值表
3. E = 这个分段映射；同时产出 askCells(E) / allowCells(E) / denyCells(E) 三个 cell 集合
```

- **`R` 作用在 lane 上，不作用在 ceiling 上**：leader 能调整“这个工具还要再小多少”，
  不能调整“这个成员最多能做什么”。ceiling 是成员身份的一部分，只能改蓝图。
- **幂等**：同 `(C, L0, R)` 必得同 `E` 与同 `stateDigest`；无时钟、无文件系统顺序依赖。
- **O(cells)**：cell 数量由声明边界数决定（`|C| + |L0| + |R|` 的边界并集），不做逐调用重算。

### 1.3 三态真值表（`C × laneVal`，即两轴 meet）

| ceiling \ lane | `allow` | `ask` | `deny` |
| --- | --- | --- | --- |
| **`allow`** | `allow` | `ask` | `deny` |
| **`ask`** | `ask` | `ask` | `deny` |
| **`deny`** | `deny` | `deny` | `deny` |

结论：**三态合成是阶梯 `deny(0) < ask(1) < allow(2)` 上的取小（meet）**。
依据：现状 `path-rules.ts#intersectPathRuleSets` 已冻结这条法则（deny 取并、ask 两侧都 permit 才存活、
ask 永不提升为 allow、allow 取更窄子树），`admission.ts` 的 `matchLocator` 复述为
“precedence is deny → ask → allow”。本文不改这条法则，只把它明确成**唯一**合成算子。

- `R` 与 `L0` 之间的关系**不是**这个表：`R` 是“覆盖即替换”，见 §1.4。
  理由：若 `R × L0` 也取小，运行时永远无法把 `deny` 放宽到 `ask`，
  与用户“允许 leader 在 envelope 内调整”的裁决冲突；而 `C` 之上的取小保证放宽不会越过成员上界。

### 1.4 运行时能收窄，也能放宽——边界与最终裁决

| 方向 | 允许？ | 条件（全部满足） | 违反时的码 |
| --- | --- | --- | --- |
| 收窄（`allow→ask`、`ask→deny`、`allow→deny`） | ✅ | 仅需 leader 的 `team_grant_permission` 授权 | `PERMISSION_MUTATION_UNAUTHORIZED_ACTOR` |
| 放宽到 `ask`（`deny→ask`） | ✅ | (a) `permissionMutationEnvelope` 有 `operationClass` + `matcher` 覆盖**整个**变更 cell；(b) `maximumEffect` ≥ `ask`；(c) 该变更走批准（`approvalId`）；(d) 目标 effect ≤ `C(c)` | `PERMISSION_ENVELOPE_EXPANSION_DENIED` / `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` |
| 放宽到 `allow`（`deny/ask→allow`） | ✅ | 同上，且 `maximumEffect = allow` | 同上 |
| 越过 `permissionMutationEnvelope` | ❌ **运行中不可完成** | 必须停下当前团队，改蓝图 → **新团队**（不是新会话、不是新 revision） | `PERMISSION_ENVELOPE_EXPANSION_DENIED`，`details.remedy = 'new-blueprint-new-team'` |
| 越过 `teamHardEnvelope` | ❌ | 人类上界，任何主体都不可越 | `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` |
| 越过成员 `ioCeiling` | ❌ | 成员上界只由蓝图定义 | `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT`，`details.dimension = 'member-ceiling'` |
| 下层事实不可判（envelope/static 未注入） | ❌ | 不许把 UNKNOWN 当 `deny`，也不许当 allow | `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` |
| CAS 失效（并发变更） | ❌ | 期望 `stateSeq` 已移动 → 零写入，重读后重试（新动作） | `PERMISSION_OVERLAY_GENERATION_CONFLICT` |

**最终裁决规则（唯一）**：

```text
E(c) = min( C(c), R(c) 若 R 覆盖 c，否则 L0(c) )
```

- `R` 的写入门在**变更时**判定（envelope / ceiling / 批准）。写入成功即“已生效”，不需要第二次编译批准。
- 若某条 `R` 记录在编译期被判定为**不可信**（`envelopeRuleIndex` 越界、`approvalId` 不存在、
  规则语法不可解析）→ **整个编译拒绝** `POLICY_RUNTIME_REVISION_UNTRUSTED`，**不回退到 `L0`**：
  静默回退会让一条未经批准的放宽消失、也会让一条已批准的放宽变成未知，两者都不可审计。
- 若 `R(c)` 在合法写入后仍高于 `C(c)`（只可能来自损坏的重放）→ 编译按 `min` 收窄，
  并在 plan 里记 `clampedRuntimeCells`（数量 + 摘要），**不静默**。

### 1.5 谁在什么时候读什么

| 时刻 | 读者 | 读什么 | 用途 | 读不到时 |
| --- | --- | --- | --- | --- |
| 声明工具调用时 | centre（声明服务） | `E` 的 `askCells`、`stateDigest`、envelope | 校验声明是否 askable | `POLICY_RUNTIME_REVISION_UNTRUSTED` / `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` |
| 目标调用进入准入时 | `admission.preExecute` | binding、声明槽、`E`、`stateDigest` | 决定 gate 集合 | 无声明 → 按 `E` 判定 |
| 交互批准后（编译前） | `admission` | 重新读 `R` / `stateDigest` / `E` | 重校验 + 编译调用级 plan | 同上（拒绝，不沿用旧值） |
| 执行期 | 沙箱/provider | **只读调用级 plan**（含 `planDigest`） | 内核/守卫强制 | 无 plan 不执行（01 §5.3） |
| 结算 | `ExecutionFact` 写入者 | `planDigest`、`stateDigest`、`callId` | 事实关联 | 记 `UNKNOWN`，不重放 |

---

## 2. B. ask 区域的语法载体

### 2.1 v6 已有形状（不改）

`05` §2.3 已冻结：`tools.<tool>.io.read/write` 是三段式 `{ mode, allow[], ask[], deny[] }`，
`ask` 定位器列表自 v4 起就在闭集字段里。**不需要新语法**：

```yaml
tools:
  bash:
    authorization: ask          # P-ask：每次调用都要人点
    io:
      read:  { mode: restricted, allow: ["@WORKSPACE@/scratch"], ask: ["@WORKSPACE@/src"], deny: ["@WORKSPACE@/secrets"] }
      write: { mode: restricted, allow: ["@WORKSPACE@/scratch"], ask: [], deny: [] }
```

编译产物（对 bp-grammar 的**需求**，不是改写语法；`02` §1.2 的 plan 增加一个授权段，可见性字段不变）：

```ts
authorization: {
  readonly processGate: 'allow' | 'ask' | 'deny'          // 来自 tools.<t>.authorization
  readonly askCells: readonly PathCell[]                  // 只用于授权判定，绝不进 visibility
  readonly askSource: 'lane' | 'ceiling'                  // 与 laneSource 同构
  readonly shadowedAskCells: number                       // 被 C 或 deny 覆盖而失效的 ask
  readonly runtimeStateDigest: string
}
```

### 2.2 `ask` 定位器必须满足的条件

| # | 条件 | 若不满足 |
| --- | --- | --- |
| 1 | 与 `allow`/`deny` **同一套 locator 语法**：`exact`/`subtree`、`@WORKSPACE@` 展开、`..` 永不折叠、无 `any`/`*` 通配 | 非语法定位器 → `PERMISSION_ASK_MALFORMED`（声明侧）；蓝图侧 → 既有 `BLUEPRINT_*` 校验码 |
| 2 | 一个 `ask` 定位器**不得被同车道的 `deny` 完全覆盖** | 校验期拒绝 `BLUEPRINT_ASK_SHADOWED`（新，归 bp-grammar 所有） |
| 3 | 允许**部分重叠**：`ask: /work` + `deny: /work/secret` 合法，`/work/secret` 只是不可问 | 模型声明 `/work` → `ASK_SCOPE_NOT_ASKABLE`（声明范围含 deny 区） |
| 4 | `ask` **不得进入** `visibility.read/write`（即不得被当 allow 编译） | 编译器拒绝 `PLAN_UNEXPRESSIBLE`（02 §2.3 既有规则） |
| 5 | `io` 缺省时 `ask` 区来自 `C`；`C` 的 `ask` 同样受 1–4 约束 | 与 `laneSource: 'ceiling'` 同源记录 |
| 6 | 无文件范围的执行器（`in-process`、`mcp-gateway`）**没有** ask 区 | 声明它们 → `PERMISSION_ASK_UNBOUND` |

**语义澄清（易误读）**：`ask` 区不是“半允许”。它是**授权判定区**：默认拒绝执行，除非模型声明 +
交互批准；一旦批准，**本次调用**的可见集合才包含声明范围。见 §4/§8。

---

## 3. C. payload 形状

### 3.1 载体：为什么是独立声明工具，而不是工具参数里的新字段

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| `bash`/`read`/`write` args 加 `permissionAsk` 字段 | ❌ | 需宿主接受未知字段；**CORE PATCH = 0** 下不可保证 |
| 复用 `ask_user_question` / 扩展 `team_request_control` | ❌ | 前者是向人提问，后者 15 工具闭集不含“调用级范围” |
| **产品工具 `permission_ask`**（`in-process`、`constraintMethod: none`、无 io） | ✅ | 外部插件注册、不改 upstream、独立 schema；只在 `askCells(E) ≠ ∅` 时挂载 |

`permission_ask` 只**写声明**，不发起审批、不等待、不产生任何授权。真正的交互发生在目标调用上
（§5）。这样“一个面板、一次批准”成立，而声明本身是一次廉价的耐久写入。

### 3.2 请求结构

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| `kind` | `"permission-ask"` | ✅ | 常量即“ask”标记；大小写敏感 |
| `tool` | string | ✅ | 必须等于随后目标调用的工具名（绑定维度之一） |
| `read` | string[] | 至少一侧非空 | 定位器数组；每项必须满足 §2.2 条件 1 |
| `write` | string[] | 至少一侧非空 | 同上 |
| `reason` | string | ✅ | 去空白后 8–280 字符；不得含控制字符；**逐字节保留** |

缺任一必填、`read`/`write` 同时为空、`kind` 不符 → `PERMISSION_ASK_MALFORMED`（零写入）。

### 3.3 响应结构

```ts
type PermissionAskResponse =
  | { ok: true
      declarationId: string; declarationDigest: string      // id 一次性；digest = hash(kind,tool,read,write,reason)
      reasonDigest: string; stateDigest: string             // sha256(reason 原文)；校验时的 E 指纹
      matchRule: 'next-call-of-tool'                        // 唯一的匹配规则（确定性，非时序）
      deadline: string }                                    // ISO-8601；超过即声明失效
  | { ok: false, code: PermissionAskRefusalCode, reason: string }
```

**匹配规则（唯一）**：声明只对**同一 session 内、紧接其后的第一次 `tool` 调用**有效。
中间若发生任何其他工具调用、turn 结束、会话关闭，声明即关闭（`PERMISSION_ASK_UNBOUND`），
消费与关闭都写耐久 closure fact。该规则不含“等一会儿”“看情况”，也不依赖墙钟先后。

### 3.4 示例

正常：

```json
{ "kind": "permission-ask", "tool": "bash",
  "read": ["@WORKSPACE@/src"], "write": [],
  "reason": "需要读取 src 下的构建配置以定位编译失败；不做写入。" }
```

```json
{ "ok": true, "declarationId": "pa_01J...", "declarationDigest": "sha256:9f2c…",
  "reasonDigest": "sha256:41ab…", "stateDigest": "sha256:7d10…",
  "matchRule": "next-call-of-tool", "deadline": "2026-12-08T03:04:05Z" }
```

畸形（缺 `reason`）→ `PERMISSION_ASK_MALFORMED`，`details.missing = ["reason"]`，零写入。

### 3.5 原因摘要要不要 digest？——**要，但它不是凭据**

| 理由 | 说明 |
| --- | --- |
| 完整性 / 可比较 | 面板、`ControlRequest.summary`、`AdmissionFact` 三处引用同一 `reasonDigest`；复核可回答“人看到的理由”与“事实里记的理由”是否同一份，而不必信任可变文本 |
| 体积 | 事实行只存 digest + 截断文本；完整文本留在声明行 |
| 边界 | digest **不参与**授权判定、不可被兑换；与 `planDigest`/`stateDigest` 同为内容指纹 |

---

## 4. D. 竞态与顺序（逐场景，无“取决于时序”）

### 4.1 顺序不变量

1. 声明校验先于任何交互；`deny` 判定先于 `ask` 判定；`ask` 判定先于执行器选择。
2. 交互结束后**必须**重读 `R` 与 `E`（禁止沿用交互开始时的快照），再编译，再执行；三步间没有第二次交互。
3. 一个 `callId` 只有一次准入（宿主重放 → `ADMISSION_REPLAY`）；一个声明只服务一个 `callId`，消费不可逆。

### 4.2 场景表

| # | 场景 | 确定性行为 | 码 / 事实 |
| --- | --- | --- | --- |
| D1 | 等待期 leader **收窄**，未触及 `S` | 批准有效；重读后按新 `E` 编译；`planDigest` 与 `stateDigest` 变化；无需重新批准 | `ADMISSION_ALLOW` + `stateChangedDuringWait: true` |
| D2 | 等待期 `S` 落入 **deny** | 批准不执行；声明关闭；不产生 plan、不执行 | `POLICY_ASK_WITHDRAWN`（新）；`ExecutionFact` 不写，`AdmissionFact.decision='deny'` |
| D3 | 等待期 `S` 变成 **allow** | 无需放行；按普通调用编译执行；批准记为“未行使” | `ADMISSION_ALLOW` + `approvalExercised: false` |
| D4 | 等待期 `S` 变成 **部分 allow / 部分 ask** | 只放行仍为 ask 的部分；allow 部分本就不需要批准 | 同上 |
| D5 | 等待期 `P-ask` 由 `allow` 变 **ask**（交互开始时不存在的 gate） | 调用不执行；要求新的完整交互（新声明 + 新批准） | `POLICY_REAUTHORIZATION_REQUIRED`（新） |
| D6 | 等待期 `authorization` 变 **deny** | 立即拒绝，批准作废 | `LANE_DENY`（现状码），`overlayOutcome` 同记 |
| D7 | 同 binding **并发两个调用**都要 S-ask | 声明槽单例：第二个声明被拒；第二个调用无声明 → 拒绝。不同 binding 各自独立交互 | `PERMISSION_ASK_ALREADY_PENDING` / `PERMISSION_ASK_UNBOUND` |
| D8 | 请求被 **Stop / abandon** | 耐久 abandon 为终态，永不可能变 allow；调用拒绝、不执行 | `ADMISSION_APPROVAL_ABANDONED` / `ADMISSION_APPROVAL_WAIT_ABORTED` |
| D9 | **超时** | `deadline` 到点：等待以 abort 结束 → 耐久 abandon（reason `ask-timeout`）→ 拒绝；迟到的决定不能复活 | `PERMISSION_ASK_TIMEOUT`（新）；随后 resolve 报 `CONTROL_REQUEST_ABANDONED` |
| D10 | 进程在等待中**退出/崩溃** | 该调用结算为 `UNKNOWN`，绝不重放；boot 恢复把上一代 `inline` 未决请求一律 abandon（reason `boot-recovery`） | `ADMISSION_APPROVAL_ABANDONED` + `ExecutionFact.settlement='UNKNOWN'` |
| D11 | 成员 close / 代际变化 | 交互关闭，调用拒绝；旧声明作废 | `ADMISSION_MEMBER_CLOSED` / `ADMISSION_GRANT_STALE` 语义由代际校验承担 |
| D12 | 声明后调用**另一个工具** | 声明关闭（未消费），目标调用按 `E` 判定 | `PERMISSION_ASK_UNBOUND` |
| D13 | 声明被**重复提交** | 第二次提交在前一个未消费时被拒；已消费后提交是新声明（新 digest），不是重放 | `PERMISSION_ASK_ALREADY_PENDING`；已消费 → 正常受理新声明 |

**说明**：D9 的默认 `deadline` = 声明时刻 + `permissionAskTimeoutMs`，
闭集取值 `[60000, 3600000]`，默认 `600000`（10 分钟）。超时不是“询问失败”，是
**这次调用失败**：模型必须重新声明、重新交互（新的、显式的动作，符合 04 问题 5 §(4)）。

---

## 5. E. 两类 ask 的合并交互

### 5.1 谁发起、什么时候

- **发起者**：成员侧的准入层（`admission`），在目标调用到达 `tools/pre-execute` 时。
- **发起条件**：`P-gate = ask` **或** `S-gate = ask`（即本次调用带合法声明且声明范围非空）。
- **绝不发起**的情形：任一侧 `deny`；声明畸形；声明不可 ask；目标未选中；binding 不完整；
  同一 binding 已有未决交互。
- 发起动作 = 现状 `ControlService.requestControl`（或 Alpha.6 的 `requestApprovalLeg`），
  `executionCoupling: 'inline'`、`correlation = admission:<callId>`、`actionName = 'admission-ask'`。

### 5.2 面板显示什么（字段即事实字段）

| 区块 | 内容 |
| --- | --- |
| 身份 / 调用 | 成员实例 id、templateId、`sessionId`、`instanceGeneration`、`callId`、工具名、一行参数摘要（不含正文） |
| Gate 列表 | `['process-authorization']`、`['permission-scope']` 或两者；每项带自己的理由 |
| 声明范围 | `read[]` / `write[]` 的**规范化后**路径；`scopeKind: 'upper-bound'`（PTY）或 `'exact'`（FS） |
| 理由 | `reason` 原文 + `reasonDigest` 短格式 |
| 策略 | `stateDigest` 短格式、`planDigest`（交互时为预测值，批准后以重编译为准） |
| 时效 | `deadline`、剩余秒数 |
| 明示 | “仅覆盖本次调用；不产生 grant；批准后不可重放；等待期间策略可能变化，执行按变化后的策略” |

### 5.3 一次批准覆盖什么 / 不覆盖什么

| 覆盖 | 不覆盖 |
| --- | --- |
| 该 `callId` 的 `P-gate` | 任何其他 `callId` |
| 该 `callId` 的、**声明范围内的 `S` 放行** | 声明范围之外的任何路径 |
| 该次交互两个 gate 的**同时**满足 | 之后才出现的 gate（D5） |
| — | 任何权限内容、任何令牌、任何延后兑换 |

### 5.4 审计记录（一条）

```json
{ "fact": "admission", "callId": "call_…", "instanceId": "inst-…", "sessionId": "sess-…",
  "toolBinding": "team/worker/bash", "planDigest": "sha256:…", "stateDigest": "sha256:…",
  "interaction": { "requestId": "req_…", "gates": ["process-authorization","permission-scope"],
                   "declarationId": "pa_…", "declarationDigest": "sha256:…", "reasonDigest": "sha256:…",
                   "decider": "leader", "decidedAt": "2026-12-08T02:40:11Z", "decision": "allow" },
  "decision": "allow", "policyRevision": "state:sha256:…" }
```

**一条** = 一条 ControlRequest 行 + 一条 ControlDecision 行 + 一条 AdmissionFact；
不写第二条“合并说明”，不再为第二个 gate 追加记录。

---

## 6. F. 审计与耐久事实

### 6.1 事实清单

| 事实 | 写入者 / 时机 | 关键字段 | 谁读 | 保留 |
| --- | --- | --- | --- | --- |
| `PermissionAskDeclarationFact` | 声明服务，声明受理时 | `declarationId/Digest`、`reason`+`reasonDigest`、`read/write`、`stateDigest`、`deadline`、`matchRule` | 准入、复核 UI、审计 | 与 TeamSession 耐久存储同寿命 |
| `PermissionAskClosureFact` | 声明服务/准入，消费或关闭时 | `declarationId`、`outcome ∈ consumed/expired/refused/unbound`、`callId?` | 审计、复核 | 同上 |
| `ControlRequest` / `ControlDecision`（现状） | ControlService | `requestId`、`summary`（含两 gate）、`correlation`、`decider`、`decision` | 现有 pending-list / 路由 / UI | 现状不变 |
| `RuntimePermissionChangeFact` | 权限变更服务，每次 grant/revoke | `ruleId`、`operationClass`、`matcher`、`effect`、`direction`、`envelopeRuleIndex`、`approvalId?`、`stateSeq` | 编译、审计、复核 | 同上（只追加） |
| `AdmissionFact`（扩展） | 准入，每次判定 | `callId`、`planDigest`、`stateDigest`、`decision`、`interaction`、`refusalCode` | 结算、审计、模型错误呈现 | 同上 |
| `ExecutionFact`（现状） | 执行器，结束/失败/被杀 | `callId`、`planDigest`、`exit`、`settlement` | 结算、审计 | 同上 |
| `ProviderFact` / guard consult（现状） | provider guard，每次调用 | `method`、`locator`、`decision`、`code`、`planDigest` | 复核、A9 面审计 | 同上 |
| `KernelDenialFact`（新） | 执行器，观察到权限拒绝时 | `callId`、`planDigest`、`observedPath?`、`regionClass ∈ ask/deny/outside/unknown`、`source ∈ stderr/exit/provider` | 模型提示、审计 | 同上 |

- **分区原则**：一个事实只回答一个问题。声明 ≠ 批准 ≠ 执行 ≠ 内核拒绝，四者可独立检索。
- **不新增“审批账本”**：批准仍只由 ControlService 的行表示，避免第二权威（BL-09 的既有约束）。

### 6.2 与 receipt 的关系

| 项 | 新语义 |
| --- | --- |
| receipt | **可继续写，仅作审计**；不得作为执行凭据，不得作为 provider 的授权输入 |
| `RECEIPT_NOT_IN_SCOPE` | 不再是授权拒绝码；provider 的授权来源是**调用级 plan**（`planDigest` + 执行作用域） |
| `ADMISSION_GRANT_*` 一次性 grant | 退出权限 ask 路径；`approved-ask-receipt.ts` 的 `prepare*/mint*/spend` 链路不再承担授权 |
| 重放 | 由 `callId` 唯一性 + 声明一次性 + inline abandon 三重保证，不再由 receipt 的消费位保证 |

### 6.3 两个 digest 的分工

`stateDigest` 覆盖未撤销运行时规则集（有效策略身份、缓存键、等待期变化判定）；
`planDigest` 覆盖编译产物 `C ∩ lane`、`askCells`、`clampedRuntimeCells`、预算与身份
（执行凭据、事实关联、PTY 会话键，见 01 §3.2）。调用级 plan 的 digest **额外**覆盖
`declarationDigest` 与 `callId`，因此“同一策略 + 不同声明”必然不同 digest，不能被另一个调用复用。

---

## 7. G. PTY 的不精确性如何披露

### 7.1 上界语义（唯一）

对 `sandbox-pty`（以及任何声明式归因不可信的执行器）：
`调用级可见集合 = allowCells(E) ∪ ( declaredScope ∩ askCells(E) )`。

- 声明范围是**上界**：批准它不等于“这些路径会被访问”，只等于“最多可以访问到这里”。
- 实际路径由内核按 `调用级可见集合` 放行/拒绝（Landlock/挂载）。
- 超出上界的访问 → 内核拒绝（`EACCES`），**不自动放宽、不重试、不提示“再加一点”**。

### 7.2 用户看到什么

| 时刻 | 面板 / 通知内容 |
| --- | --- |
| 批准前 | “PTY 的目标路径在执行前不可知；以下范围是**上界**。实际访问超出上界会被内核拒绝，不会自动放宽。” |
| 执行后（正常） | 无额外提示；`ExecutionFact` 记录 `scopeKind='upper-bound'` |
| 执行后（越界） | “命令尝试访问 `<observedPath>`，不在批准的上界内，已被内核拒绝（`PLAN_DENIED_AT_KERNEL`）。要扩大范围，请重新声明并重新审批。” |

### 7.3 事实里记什么

| 字段 | 取值 | 说明 |
| --- | --- | --- |
| `Declaration.scopeKind` | `'exact'`（FS，目标即参数） / `'upper-bound'`（PTY/subprocess 声明式） | 另写入 `AdmissionFact.scopeKind`，让复核者一眼分清“批准了路径”还是“批准了上界”，并可据此筛审计 |
| `Declaration.declaredRead/Write` | 规范化后的定位器 | 与面板逐字一致 |
| `KernelDenialFact.regionClass` | 若 `observedPath` 可解析：`ask`（在 ask 区但超声明）/`deny`/`outside`；否则 `unknown` | **`unknown` 表示不可观测，不表示“没问题”** |

**披露原则**：不精确性写在**声明与事实**里，不写进“权限结论”里。任何文档、面板、错误文本
都不得声称 PTY 的声明“精确覆盖了实际访问”。

---

## 8. H. 反例清单（看起来合理，必须拒绝）

| # | 调用形状 | 为什么必须拒绝 | 错误码 |
| --- | --- | --- | --- |
| H1 | 声明 `read: ["@WORKSPACE@"]`（整个工作区），而 ask 区只有 `src` | 声明范围不是 ask 区的子集；允许它等于把 allow/deny 区一并“问一下”就放开 | `ASK_SCOPE_NOT_ASKABLE` |
| H2 | 声明只落在 allow 区（“多问一次更安全”） | allow 区不需要问；把 allow 当 ask 会制造可被拒绝的正常调用 | `ASK_SCOPE_NOT_ASKABLE` |
| H3 | 在 deny 区声明（静态 deny 或运行时 deny） | deny 区永不可问，批准不能越过 deny | `ASK_SCOPE_NOT_ASKABLE` |
| H4 | 复用上一次的批准 / 重发同一个 `declarationId` | 声明一次性；批准不携带权限内容，无令牌可兑换 | `PERMISSION_ASK_UNBOUND`（已消费或不属于本调用） |
| H5 | 声明 `tool: "bash"`，却用它执行 `grep` | 声明与目标绑定必须一致 | `PERMISSION_ASK_UNBOUND` |
| H6 | FS 调用：声明 `/work/a`，实际参数是 `/work/a/../b` | 声明范围必须覆盖真实目标；`..` 永不折叠，实际目标不在范围内 | `PERMISSION_ASK_SCOPE_MISMATCH` |
| H7 | 不带声明直接调用，目标落在 ask 区（FS 可预知） | 不自动转审批；模型必须显式声明 | `POLICY_ASK_REQUIRED` |
| H8 | 等待期间 leader 把 `S` 收窄掉，仍按批准时的范围执行 | 执行必须用重读后的 `E`；旧范围已不可 ask | `POLICY_ASK_WITHDRAWN` |
| H9 | 尝试用 `permission_ask` 声明 `read: ["**"]` / `"@WORKSPACE@/.."` | 非语法定位器 / 越界上跳 | `PERMISSION_ASK_MALFORMED` |
| H10 | 内核拒绝后在同一调用内自动放宽参数重试 | 禁止“调用内的自动回退与提权”；只能新调用 + 新声明 | `PLAN_DENIED_AT_KERNEL`（且无自动重试） |
| H11 | 同一 binding 连发两个声明，想批量覆盖两个并发调用 | 声明槽单例，一次一个调用 | `PERMISSION_ASK_ALREADY_PENDING` |
| H12 | leader 在运行中把某路径设成 allow，但 envelope 的 `maximumEffect` 只有 `ask` | 运行中不能越 envelope；必须改蓝图开新团队 | `PERMISSION_ENVELOPE_EXPANSION_DENIED` |

---

## 9. I. 验收用例（输入 → 期望观察值）

> 每条都要有**反向对照**（旧实现应失败）。编号接 03 §3；A18–A20 由 04 引用、03 尚未定义（见 §10）。

| ID | 输入 | 期望观察值 |
| --- | --- | --- |
| **A16** | 等待期把**不相关**路径收窄；批准后执行 | 执行的是收窄后的 `E`：`planDigest`、`stateDigest` 与交互开始时不同；**不需要**第二次批准；事实里 `stateChangedDuringWait=true`；无任何 grant/token 行 |
| **A16b** | 等待期把声明范围 `S` 移入 deny | 零执行；`POLICY_ASK_WITHDRAWN`；`DeclarationClosure.outcome='refused'`；`ExecutionFact` 不写 |
| **A17** | （03 既有）需要 `hideSubtree` 的 PTY plan | `SANDBOX_BACKEND_UNAVAILABLE`，不退化 |
| **A18** | 无声明，调用 `read`，目标在 ask 区 | 零执行、零交互面板；`POLICY_ASK_REQUIRED`；不自动转审批 |
| **A19** | 声明范围越出 ask 区（含 allow 或 deny 部分） | `ASK_SCOPE_NOT_ASKABLE`；零写入、零面板；错误 `details.outside` 列出越界定位器 |
| **A20** | 同一调用同时命中 P-ask 与 S-ask | 恰好 **1** 条 ControlRequest、**1** 条 ControlDecision、**1** 条 AdmissionFact；`interaction.gates` 含两项；无第二次面板 |
| **A21** | 声明后调用另一个工具 | `PERMISSION_ASK_UNBOUND`；目标调用按 `E` 判定；`DeclarationClosure.outcome='unbound'` |
| **A22** | 已消费的 `declarationId` 被重发 | `PERMISSION_ASK_UNBOUND`；无第二次授权、无第二次交互 |
| **A23** | 同 binding 并发两个声明 | 第二个 `PERMISSION_ASK_ALREADY_PENDING`；第一个仍可用；两者不合并 |
| **A24** | 交互超时（`deadline` 到点） | `PERMISSION_ASK_TIMEOUT`；耐久 abandon（`ask-timeout`）；迟到的 decision resolve 报 `CONTROL_REQUEST_ABANDONED`；零执行 |
| **A25** | 运行中把 `deny` 放宽到 `ask`（envelope 允许），随后声明并批准 | 宽松前：声明该路径 → `ASK_SCOPE_NOT_ASKABLE`；放宽后：同一路径可声明、可批准、可执行；`stateDigest` 变化；无新会话/新团队/新 plan 文件 |
| **A26** | 运行中把 `deny` 放宽到 `allow`，但 `maximumEffect=ask` | 变更被拒 `PERMISSION_ENVELOPE_EXPANSION_DENIED`，`remedy='new-blueprint-new-team'`；`E` 不变 |
| **A27** | PTY：批准上界 `@WORKSPACE@/src`，命令读 `@WORKSPACE@/src/../secrets/x` | 内核拒绝；`PLAN_DENIED_AT_KERNEL` + `KernelDenialFact.regionClass='deny'` 或 `outside`；无自动重试；面板文案含“上界” |
| **A28** | 策略重放损坏：某 `RuntimePermissionRule.approvalId` 不存在 | 编译拒绝 `POLICY_RUNTIME_REVISION_UNTRUSTED`；**不回退**到 `L0`；零执行 |
| **A29** | 静态检查：`admission`/provider 源内不得出现 `receipt` 作为授权判据 | grep 断言：`receipt` 只出现在审计写入路径；`RECEIPT_NOT_IN_SCOPE` 不再由 guard 抛出 |

**反向对照要点**：A18 在旧实现会“自动弹审批”（错误）；A20 在旧实现会走两次交互；
A22 在旧实现可凭 receipt 复用（错误）；A25 在旧实现需要新会话（错误，按本次裁决）。

---

## 10. 与现有文档 / 实现的冲突（不改原文件，只登记）

| # | 位置 | 原文 / 现状 | 与本文的冲突 | 建议 |
| --- | --- | --- | --- | --- |
| C1 | `04` 问题 5 §(3) | “已生效的 leader 运行时权限变更（…已持久化的 revision）” | “revision”暗示新版本策略；用户 2026-12-08 更正：运行中直接生效，**无新 revision** | 改为“已生效的运行时变更状态”，以 `stateDigest` 标识 |
| C2 | `04` 问题 5 §(4) 表 | “产生新 revision、新 plan、新会话” | 同上，且“新会话”与“不产生新团队/会话”直接矛盾 | 改为“产生一条持久变更记录；立即生效” |
| C3 | `02` §5.2 | “（须落在 `permissionMutationEnvelope` 内 → 新 revision → 新 plan → 新会话）” | 同 C2 | 同上 |
| C4 | `01` §4 | “ask 是交互，不是边界…用户点了允许，并不会让沙箱变宽；若沙箱看不见目标，批准也没用” | 本文要求“调用级 plan = `allow ∪ (声明 ∩ ask)`”，否则 ask 区永远无法执行、批准毫无意义 | 改为“批准不改变策略；**声明**定义了本次调用的可见上界，沙箱仍按该上界拒绝超界访问” |
| C5 | `03` §5 | “不做‘批准即扩权’。批准只解除暂停，不改变 plan” | 同上：批准本身不扩权，但调用级 plan 需要包含声明范围 | 改为“批准不改变**策略 plan**；调用级 plan 由声明确定，且只含 ask 区” |
| C6 | `02` §2.5 | “缓存粒度 `(member, tool, generation)`；不做每调用编译” | 运行时状态可在任意时刻变化，且 ask 结果后必须重编译 | 缓存键补 `stateDigest`；同 digest 复用，digest 变化才重编译（仍不是“每调用”） |
| C7 | 现状 `admission-port.mjs:863-873` | 批准把 `policyRevision: binding.policyGeneration` 绑进 grant，“策略在批准与执行之间重编译则 spend 时拒绝” | 与“等待期间策略变了就跑变后的那份”**正好相反** | 权限 ask 路径不再 mint grant；重编译读取当前 `stateDigest`，只重校验声明范围 |
| C8 | 现状 `approved-ask-receipt.ts` | provider 以 receipt 为授权输入（`RECEIPT_NOT_IN_SCOPE`） | 与“receipt 只作审计”冲突 | guard 改为读调用级 plan；receipt 保留写入、退出判定 |
| C9 | `03` §3 | 表止于 A17，无 A18/A19/A20 | `04` 问题 5 已引用 A18–A20 | 03 补 A18–A20 与本文 A16b/A21–A29 |
| C10 | `03` §3 A16 | 只说“收窄后按新 plan 执行” | 未覆盖“收窄触及声明范围”这一支 | 以 A16b 补齐；A16 保留原语义 |

> C4/C5 是**语义级**冲突，不是措辞问题：如果不修正，实施者会做出“批准后仍然无法执行 ask 区”的
> 死锁，或做出“把 ask 当 allow 编译”的静默放宽（`02` §2.3 明令禁止）。必须二选一，
> 本文选择“调用级 plan 叠加声明范围”。

---

## 11. 需要 `bp-grammar` 与主设计者对齐的接口点（5 条）

| # | 对齐对象 | 需要确认的内容 |
| --- | --- | --- |
| 1 | `bp-grammar` | `io.read/write.ask` 保持 v4 冻结形状；新增校验 `BLUEPRINT_ASK_SHADOWED`（ask 定位器被同车道 deny 完全覆盖即拒绝）；部分重叠合法 |
| 2 | `bp-grammar` | 编译器必须输出 `authorization.askCells` 与 `visibility` 分列；`ask` 永不进入 `visibility`（02 §2.3）；`askSource` 与 `laneSource` 同构 |
| 3 | 主设计者 | 命名与归属：声明工具 `permission_ask`（`in-process`、无 io、仅在 `askCells(E) ≠ ∅` 时挂载）是否作为第 16 个产品工具；它**不属于** 15 个 `team_*` 协调工具闭集 |
| 4 | 主设计者 | `RuntimePermissionRule` 的持久形状、`stateDigest` 定义、撤销语义（按 `ruleId` 显式撤销，禁止反向规则）；与 P6“逐工具收窄”通道合并为同一条记录流 |
| 5 | 主设计者 | 验收编号：03 补 A18–A20；本文的 A16b/A21–A29 是否直接并入 03 §3；04 的“revision / 新会话”措辞按 C1/C2 改写 |

---

## 12. 附：拒绝码总表（本文新增部分）

| 归属 | 码与触发点 |
| --- | --- |
| 准入（零执行、零面板） | `POLICY_ASK_REQUIRED`（无声明且目标可预知落在 ask 区）、`ASK_SCOPE_NOT_ASKABLE`、`PERMISSION_ASK_UNBOUND`（无声明/别的工具/已被消费）、`PERMISSION_ASK_SCOPE_MISMATCH`（真实目标越出声明）、`POLICY_ASK_WITHDRAWN`（批准后落入 deny）、`POLICY_REAUTHORIZATION_REQUIRED`（新出现的 ask gate） |
| 声明服务（零写入） | `PERMISSION_ASK_MALFORMED`、`PERMISSION_ASK_ALREADY_PENDING`（同 session 已有未消费声明） |
| 准入（耐久 abandon 后拒绝） | `PERMISSION_ASK_TIMEOUT` |
| 编译 / 蓝图 | `POLICY_RUNTIME_REVISION_UNTRUSTED`（拒绝编译，不回退）、`BLUEPRINT_ASK_SHADOWED`（解析期拒绝） |
