# 04 — 待裁决问题

> 每个问题给出：背景、选项、推荐、影响。审查时只需对“推荐”逐条 同意/反对/改选。
> 已裁决项保留原文，结论写入文末裁决表。**11 个问题已于 2026-12-08 全部裁决**；
> 未裁决前实施停在 P0（影子编译，无行为变更）——此约束现在解除，但 P2 仍被 PoC S-1 拦住。

---

## 问题 1：confiner 用哪个后端？——**已裁决：适配器 + 可选后端**

**背景**：需要表达“读 A、写 B 和 C、执行允许的程序、禁网”。
用户提出的疑问是：当初选 Landlock 是因为 PoC 认为 bwrap 不能“拒读”；**bwrap 现在能力够了吗？**
如果够了，能不能改成“沙箱适配器 + 可选后端”，让架构尽可能简单、灵活？

**2026-12-08 重新实测（原样输出见 [`poc/RESULTS-SANDBOX.md`](./poc/RESULTS-SANDBOX.md)）**：

| 问题 | 结论 |
| --- | --- |
| bwrap 能“拒读”吗？ | **能，但只是“按路径点名隐藏”，不是属性级拒读。** `--tmpfs PATH` 让目标变成 ENOENT，`--bind /dev/null PATH` 让它变成 EACCES，二者都是内核强制（bwrap 0.11.1 实测） |
| 那当初的 PoC 结论错了吗？ | **当时的问题问错了**：问的是“有没有 deny 维度”，答案是“没有属性级/模式级 deny”。真正的需求是“在允许的父目录里藏掉一个已知子目录”，bwrap 能做 |
| bwrap 能禁网吗？ | 能（`--unshare-net`）。但**这条已经不需要它**：`landlock-prelauncher.py` 自己用 `unshare(CLONE_NEWUSER\|CLONE_NEWNET)` 就能禁网（ctypes，无 bwrap 依赖） |
| bwrap 能用在不 fork 的 PTY 上吗？ | **不能。** 实测 bwrap 必然多 fork 一层：launcher（sid=7）→ bwrap → bash（pid=9，tpgid=9）。bash 会自己抢回前台所以“看起来能用”，但这正好违反 01 §5 的“终端单一所有者”不变量，且把正确性押在 payload 的作业控制实现上（pwsh 无证据） |

**裁决（用户授权本提案自定）：适配器 + 可选后端。**

```ts
interface SandboxBackend {
  readonly id: 'landlock' | 'mount'          // 可增：seatbelt / acl（未来）
  readonly capabilities: {
    readAllowList: boolean        // 读白名单（默认拒绝）
    writeAllowList: boolean
    execAllowList: boolean        // 可执行程序白名单
    hideSubtree: boolean          // 在允许的父目录里藏掉已知子路径
    networkDeny: boolean
    ptySafe: boolean              // 能否在不 fork 的前提下成为终端所有者
  }
  probe(): { ok: true } | { ok: false; reason: string }
  build(plan: ExecutionPlan): LaunchSpec | Refusal
}
```

- **编译期选后端**，不在运行期试错：`requiredCapabilities(plan)` → 选第一个
  `probe().ok && 覆盖所需能力 && (executor !== 'sandbox-pty' || ptySafe)` 的后端；
  一个都没有 → `SANDBOX_BACKEND_UNAVAILABLE`（**拒绝执行，不降级**）。
- **`landlock` 是默认后端**：无外部依赖、不用装东西、在禁 userns 的环境里也能跑、
  `ptySafe: true`（自锁后原地 `execve`）。它缺的只有 `hideSubtree`。
- **`mount`（bwrap）是可选后端**：只在 plan 需要 `hideSubtree` 时被选中，
  且 `ptySafe: false` ⇒ **PTY 类 plan 不允许用它**。v1 若出现“PTY + 需要隐藏子树”，
  编译期拒绝，并提示“把范围拆成兄弟目录，或改用一次性子进程工具”。
- 适配器**不改变**启动器协议：两个后端都产出同一个 `LaunchSpec`（argv + 策略文件 + fd 3 握手），
  `terminal-pty` / `subprocess` 只知道 `LaunchSpec`，不知道后端是谁。

**为什么这样更简单**：只有一条选择路径（能力集合 → 后端），没有“先试 A 不行再试 B”的运行期回退；
网络拒绝被收进默认后端，bwrap 从“必需依赖”降级为“只有一种形状才需要的可选依赖”；
将来加 macOS seatbelt 只是新增一个实现，不动编译规则。

**影响**：P2 的探测/选择逻辑；测试矩阵 = 默认后端全覆盖 + `mount` 只覆盖隐藏子树用例。
`mount` 后端在禁用 userns 的机器上不存在，因此**不得成为任何默认路径的前提**。

---

## 问题 2：PTY 换会话在哪一层触发？

**背景**：代际变化后旧会话必须失效。可以在 PTY face 内部 kill+respawn，
也可以在 `member-execution` 层统一 dispose 整个 realm 再 remount。

**选项**：

- A. face 内换：快，只影响 PTY；但与 FS/subprocess 的换法不一致，且容易漏掉别的 face。
- B. realm 级统一换：所有执行器在同一时刻换，语义一致；但代价是整间“房间”重建，
  正在跑的其他调用也要等。
- C. B 为主，A 作为“同一 realm 内快速路径”（仅当只有 PTY 的 plan 变了）。

**推荐：C。** 默认走 realm 级（一致、可审计），face 内换作为后续优化，不在 v1 承诺。

**影响**：P2 需要 `member-execution` 提供“按代际 remount”的入口与 drain 语义。

---

## 问题 3：换会话时回放什么状态？

**背景**：新终端是全新进程，`cd` / `export` / 历史都没了。

**选项**：

- A. 全丢，只给模型一条可见提示。
- B. 只回放 `cwd`（若在新 plan 的读/写范围内）。
- C. 回放 `cwd` + 环境变量白名单（只回放显式允许的键）。

**推荐：B，C 作为可选。** `cwd` 可验证（是否在 plan 范围内）；环境变量可能含密钥或
指向旧路径，回放等于绕过新 plan 的一部分，默认不做。回放与否都要在结果里告诉模型。

**影响**：`pty-session.ts` 的 snapshot 结构；蓝图可增加“允许回放的 env 键”字段（后续）。

---

## 问题 4：PTY 路径上的宿主双层沙箱怎么处理？

**背景**：`terminal-bash` 后端自己会 `ctx.sandboxPolicy.resolve` + `ctx.sandbox.confine`；
如果我们在 argv 前面再加 Team 启动器，就会变成“外层 bwrap + 内层 Landlock”两层。

**选项**：

- A. 保留双层。外层兜底，内层精确；但两层语义叠加，诊断困难，且外层会把整盘挂成只读。
- B. realm 内提供直通 `sandbox` face：`confine(argv)` 原样返回，让内层启动器成为唯一沙箱。
- C. 关掉宿主的 confine（改配置），只留内层。

**推荐：B。** 它在公开 seam 内（提供 service），不依赖宿主配置，且“谁能改 argv”只有一处。
C 依赖后端配置，脆弱；A 会让“读不到”到底是谁拒绝的变得不可回答。

**影响**：`terminal-pty.ts` 的 backendCtx `get('sandbox')` 改为返回直通 provider；
需要一条测试证明外层没有再加 bwrap。

---

## 问题 5：`ask` 应该在哪一层判定？——**已裁决：两类 ask，进程级自动、权限级由模型声明**

**背景**：`ask` 今天既用于“允许起进程”，也用于“允许写某个路径”。前者是进程级，
后者是路径级；路径级 ask 需要知道目标，而 PTY 的目标在执行前不可知。

**选项**：

- A. 全部放在准入层。实现简单；但 PTY 的路径级 ask 只能靠声明，不准确。
- B. 进程级 ask 在准入，路径级 ask 交给 provider/沙箱的“拒绝后升级”流程。
- C. 取消路径级 ask，只保留 deny/allow。

**裁决（2026-12-08，用户；2026-12-08 二次修正）**：**保留两类 ask，各自有明确触发者；
禁止的只是“工具调用过程中的自动回退与提权”，不是“agent 不能提权”。**

### (1) 两类 ask 必须分开命名

| 类别 | 回答什么问题 | 触发者 | 决定对象 |
| --- | --- | --- | --- |
| **进程级 ask** | 这次工具调用**能不能执行** | harness 自动（来自 `tools.<name>.authorization: ask`） | 一次调用的准入 |
| **权限 ask** | 这次调用**能不能触碰这些路径/这个范围** | **模型显式声明** | 一次调用的有效范围 |

两者的区别不是实现细节：进程级 ask 是“要不要起这个进程”，权限 ask 是“起了之后能碰什么”。

### (2) 进程级 ask 在准入层，由 harness 自动触发

模型无法跳过、也无法自行发起：`authorization: ask` 就是“每次调用都要人点一下”。

### (3) 权限 ask 完全由模型决定

- **判定依据是“有效策略”，不是蓝图原文**：`有效策略 = per-member-per-tool 的静态配置`
  **∩ 已生效的 leader 运行时权限变更**（`permissionMutationEnvelope` 范围内、已持久化的
  overlay 快照代际 `generation`；**没有 revision 概念**，见 07 §0）。
  所有效应计算完成之后的结果，才是模型与编译器共同看到的那个策略。
- 模型若认为本次调用需要触碰有效策略中标记为 **ask** 的区域，就在 payload 里显式附带：
  **ask + 读/写范围 + 原因摘要**（三者缺一即拒绝，`PERMISSION_ASK_MALFORMED`）。
- **没有 ask**：按当前有效策略编译并执行；碰到 ask 区域就被拒绝
  （`POLICY_ASK_REQUIRED`，不自动改走审批）。
- **有 ask**：等这个 ask 的结果；**拿到结果后立即按当前有效策略编译并执行**。
  等待期间策略变了，跑的就是变后的那一份；批准不携带权限内容，没有令牌、不能重放。
- 声明的范围必须**落在有效策略的 ask 区域内**（`ASK_SCOPE_NOT_ASKABLE`）：
  allow 区域不需要 ask，deny 区域永远不能 ask，超出 ask 区域的部分一律拒绝。
  否则模型可以靠“声明一个大范围”把 deny 变成“问一下就行”。
- **合并**：若同一次调用同时命中进程级 ask 与权限 ask，合并为**一次**交互
  （一个面板、一次批准、一条审计记录），不出现“先问一次再问一次”。

### (4) 禁止什么、不禁止什么（这一条最容易被误读）

| 行为 | 是否允许 | 说明 |
| --- | --- | --- |
| 进程被内核拒绝后**自动**放宽、重试、提权 | **禁止** | 这就是“工具调用过程中的自动回退与提权”；拒绝即 `PLAN_DENIED_AT_KERNEL` |
| 模型**重新发起一次调用**，payload 带 ask + 范围 + 原因 | **允许** | 这是“单次授权”，走 (3) 的流程，有审计记录 |
| 模型给 leader 发信，请求调整自己的权限 | **允许** | 前提是落在 `permissionMutationEnvelope` 内；由 leader 直接生效为运行时变更，**不产生新 revision / 新团队 / 新会话**；超出信封的调整必须停下改蓝图开新团队 |
| 运行中的进程自己改策略 | **禁止** | 策略只能由蓝图或 leader 的受控变更改动 |

也就是说：**agent 在运行中提权是可行的，但必须是一次新的、显式的、被记录的动作**；
不可行的是“同一次调用偷偷扩大自己的范围”。

**影响**：
- 蓝图需要能表达“ask 区域”——就是 `io` 三段式里的 `ask: [...]` 定位器列表（已冻结形状）；
  静态 allow/ask/deny 与 leader 运行时变更的合成规则必须写进 06（蓝图语法）与 02（编译规则）。
- `admission` 的 ask/grant 流程改为“await → compile → run”；receipt 只作审计，
  **不再作为执行凭据**。
- 新增拒绝码：`POLICY_ASK_REQUIRED`、`PERMISSION_ASK_MALFORMED`、`ASK_SCOPE_NOT_ASKABLE`。
- 验收：A16（等待期间收窄）、A18（无 ask 撞 ask 区域被拒）、A19（越界 ask 被拒）、
  A20（两类 ask 合并为一次交互）。

## 问题 6：Windows / macOS 怎么办？——**已裁决：只承诺 Linux**

**背景**：Landlock 是 Linux；bwrap 是 Linux。Windows 有 ACL 沙箱，macOS 有 seatbelt。

**选项**：

- A. v1 只承诺 Linux；其他平台 governed PTY 直接拒绝，文档明示。
- B. v1 用现有 `sandbox-windows-acl` 做退化实现（只有写限制，无读轴）。
- C. 暂不决定，等 Linux 路径稳定。

**裁决（2026-12-08，用户）**：**A，本轮只做 Linux。** 其他平台在编译期拒绝
（`SANDBOX_PLATFORM_UNSUPPORTED`），不做“看起来受控、实际没有读轴”的退化实现。
适配器接口（问题 1）为将来留了位置：新增平台 = 新增一个后端实现，不改编译规则。

**影响**：`plan-compile` 需要平台能力表；文档需要平台支持矩阵；A14 覆盖“非 Linux 被拒”。

---

## 问题 7：旧蓝图（v3/v4/v5）怎么处理？——**已裁决**

**背景**：现有蓝图只声明 `mode` 与 `workspaceRoot`，且 `toolBindings` 没有成员维度。

**选项**：

- A. 拒绝，要求作者按 v6 重写。破坏兼容，但语义唯一。
- B. 退化映射：`read = workspaceRoot`、`write = workspaceRoot`，标记 `legacy: true` 并警告。
- C. 默认 `read = 整盘`、`write = workspaceRoot`，尽量接近旧行为。

**裁决（2026-12-08，用户）**：**A。明确不再支持旧版蓝图**；升到 v6，旧版本解析期拒绝，
无迁移工具、无退化映射、无 `legacy: true`。v3→v4 的 `toolBindings` 合成路径一并删除。

**理由**：可选字段会让“团队级”与“模板级”两种语义并存，读者必须每次判断用的是哪一种；
合成路径会让旧蓝图静默获得团队级 lane，正是 #855 记录的“声明 ≠ 生效”的根因。
断代让每一份蓝图都必须被人工重看一遍，代价明确、可审计。

**影响**：既有 Team 实例需重建；仓库内 trial 蓝图与夹具全部改写（见 05 §6）。

---

## 问题 8：允许 bash 的 lane 比其他工具更窄吗？——**已随 v6 解决**

**背景**：bash 是通用工具，可以自己跑 `grep`/`cat`。若 bash 只能读 A、grep 能读 B，
模型可以用 grep 绕开 bash——这是蓝图作者的配置结果，不是插件缺陷。

**选项**：

- A. 允许作者自由声明；不警告。
- B. 允许，但默认 `bash` lane = ceiling；窄 lane 必须显式 opt-in，并在创建 team 时警告
  “bash 是通用工具，窄 lane 会造成工具间能力不一致”。
- C. 强制 bash lane = 该 member 所有工具 lane 的并集。

**结论（随 v6 生效）：A，但必须文档化一条规则**——每个工具的 lane 只约束它自己，
**不存在跨工具继承或并集**；bash 读不到 grep 的 B，grep 也读不到 bash 的 A。
这不是“不一致”，正是逐工具上界的定义。B 的警告会把目标本身说成异常；C 会悄悄扩大权限。

**影响**：蓝图作者文档需要一段“逐工具 lane 不是分层授权”的说明；校验器不额外警告。

---

## 问题 9：逐工具的进程面能否落地？（PoC S-1 门）——**已裁决：A，以 PoC 为门**

**背景**：现有实现有一条刻意写下的前提——每成员一个 process face（BL-16/BL-17）。
v6 要求每个 process 类工具一个面，且各自执行自己的 lane。

**选项**：

- A. 每工具一个面（一个 realm 挂该工具专属的 `terminals`/`subprocess`）。
- B. 保持一个面，面内再按工具分流（需要面内多策略共存，等于把沙箱变成多租户）。
- C. 放弃进程类逐工具 lane，只对 FS/Web 生效。

**裁决（2026-12-08，用户）**：**A。** 执行仍以 **PoC S-1**（05 §6「PoC S-1 判据」）为门：
同一成员、`bash→scratch`、`grep→src`，四条读写断言 + 一条反向对照。
S-1 失败则回到 B/C 并重写 05 §6——**结论由实测决定，不由本表决定**。

**影响**：P2 的可行性、BL-16/BL-17 测试改写、面数量上限。

---

## 问题 10：PTY 的终端归谁？——**已裁决**

**背景**：流式启动臂 `--confined-exec-stream` 会 fork 一个子进程再 exec；
PTY 若复用它，payload 就不是 pty 的会话首进程，作业控制取决于 payload 会不会
`setpgid` + `tcsetpgrp` 抢回前台。

**裁决（2026-12-08，本提案自定 + 微 PoC）**：**不 fork**。新增 `--pty-exec`：
自锁、写一次 fd 3 握手、原地 `execve`；shell 就是 pty 的子进程与会话首进程。

**依据**：实测 bash 在 fork 形状下会自己抢回前台（`sid=launcher`、`tpgid=bash`），
所以 bash 能用；但正确性依赖 payload 的作业控制实现，pwsh 与未来 shell 无证据。
不 fork 消除这个依赖，并让宿主看到的 pid 就是 shell 的 pid。
代价是 PTY 不再有 `exit.json`（PTY 本来也不消费退出码）。
完整实测与原样输出见 [`poc/RESULTS.md`](./poc/RESULTS.md)。

**影响**：P2 新增启动臂；A11 是关闭条件（Ctrl-C、SIGWINCH、`tcgetpgrp`、`jobs`、`exit`）。

---

## 问题 11：`grep`/`glob` 能被点名吗？——**已裁决：退役 `capabilities.permissions`，改用 registry**

**背景**：`capabilities.permissions` 的闭集只有 7 个名字
（`read`/`read_image`/`write`/`edit`/`lsp`/`bash`/`pwsh`），`grep`/`glob` 不在其中；
它们目前只在平面层按 `fs.read` 类规则受裁。v4 的 `toolBindings` 可以写 `owner: dsh.search`，
但“写得出来”不等于“装配时会挂载并消费”。

**选项**：

- A. 不扩闭集；以“是否被挂载消费”为准（未消费即 `REALM_DECLARATION_UNCONSUMED_TOOL`）。
- B. 扩闭集，加入 `grep`/`glob`（以及未来工具）。
- C. 允许任意点名，不做挂载对账。

**裁决（2026-12-08，用户）**：**A/B/C 都不选——`capabilities.permissions` 本身是历史包袱，
从 v6 语法中退役。** 它把“有哪些工具”（词汇）和“这个成员能用多少”（范围）混在一个封闭枚举里，
每加一个工具都要改枚举，正是 `grep`/`glob` 今天无处安放的原因。

v6 改成“一张可信登记表 + 成员按名选子集”（细节见 05 §2）：

| 层 | 记什么 | 不记什么 |
| --- | --- | --- |
| `registry.tools/skills/mcps` | `name`、`source`、`effect`、`constraintMethod` | **任何权限范围** |
| `teamTemplate.members[].tools` | 选中的工具名 + `authorization` + 可选 `io` lane | 词汇本身 |
| `teamTemplate.members[].ioCeiling` | 该成员的上界 | 逐工具差异 |

**理由（用户原话）**：“团队设计的核心是 member 而不是工具”；把各成员的范围写在工具字段下
会让人以为那是工具自身的属性。登记表只回答“它是什么”，成员只回答“我选了什么、多大范围”。

**影响**：`grep`/`glob` 只需在 registry 里各占一行（`constraintMethod: subprocess`），
不扩任何闭集；`capabilities` 块整体退役（05 §2.10）。仍需 PoC S-1 第 4 步证明
“点名之后装配真的会消费它”（`REALM_DECLARATION_UNCONSUMED_TOOL` 是对账手段）。

---

## 裁决记录（审查时填写）

| # | 结论 | 裁决人 | 日期 |
| --- | --- | --- | --- |
| 1 | **适配器 + 可选后端**：能力集合 → 后端；`landlock` 默认、`mount` 仅 `hideSubtree` 且非 PTY；无后端即拒绝 | 用户授权自定 | 2026-12-08 |
| 2 | **C**：realm 级统一换会话为主，face 内快速路径不承诺 | 用户 | 2026-12-08 |
| 3 | **B**：只回放 `cwd`，env 白名单不默认做 | 用户 | 2026-12-08 |
| 4 | **B**：realm 内提供直通 `sandbox` face，内层启动器为唯一沙箱 | 用户 | 2026-12-08 |
| 5 | **两类 ask**：进程级 ask 由 harness 在准入自动触发；权限 ask 由模型在 payload 声明（ask + 范围 + 原因），范围须落在有效策略的 ask 区内；无令牌、无自动回退/提权；两类可合并为一次交互 | 用户 | 2026-12-08 |
| 6 | **A：只承诺 Linux**，其他平台编译期拒绝 | 用户 | 2026-12-08 |
| 7 | **A：升 v6，旧版蓝图不再支持，无迁移** | 用户 | 2026-12-08 |
| 8 | **A（随 v6）：逐工具 lane 各自独立，无继承/并集；文档说明** | 用户（范围裁决） | 2026-12-08 |
| 9 | **A：每 process 工具一个面**；以 PoC S-1 为门，失败即改 B/C | 用户 | 2026-12-08 |
| 10 | **不 fork：新增 `--pty-exec`，shell 即会话首进程** | 本提案（用户授权自定） | 2026-12-08 |
| 11 | **`capabilities.permissions` 退役**：v6 改 `registry` + 成员选定子集，registry 不记范围 | 用户 | 2026-12-08 |

---

## 补充裁决项 S1–S13（详细说明）

> 本节为 2026-12-08 三份核查文档落地后的补充裁决队列；每项自带证据与后果，可独立判断。

上一版这里只有两张表（S1–S8 与 S9–S13），每项一行摘要。这一版把两张表合并成一张总表，并把每一项展开成七段：**现状（带 `file:line`）→ 为什么必须现在裁 → 选项（语义、示例、改动面、工作量、可逆性、风险）→ 推荐与理由 → 反方最强论点 → 选错的代价 → 判断标准**。目标是：读 `### S<n>` 一节就能裁决，不必先读 `07`/`08`/`09`/`05`。

13 项之间只有三处硬依赖，正文已点明：**S1 → S6**（放宽是否生效取决于合成算法）、**S2 → S11**（matcher 种类由 operationClass 的词汇决定）、**S5 → S9**（`permission_ask` 的来源标签）。

| 编号 | 一句话 | 推荐 | 卡住了什么 |
| --- | --- | --- | --- |
| S1 | 运行时放宽（耐久 `allow`/`ask`）是否对下一次调用生效 | **B 接通** | `07` G1/G2、P6 门、"运行中提权"是否成立 |
| S2 | `permissionMutationEnvelope` 是否加 tool-level `any` matcher | **A 不加** | `07` G3、P6 验收范围 |
| S3 | `policyState.set` 的 `cells` 由谁给 | **B 蓝图闭合** | `07` G5、PolicyState 可审计性 |
| S4 | `instanceGeneration` 复用 overlay `generation` | **A 登记 + 一次实测** | `07` G7、P6 生成号语义 |
| S5 | 权限声明用什么载体 | **A 新增第 16 个产品工具** | `08` §11、ask 区的载体 |
| S6 | 有效权限合成算法（交集 vs 阶梯取小） | **B 阶梯取小** | `08` §1、S1 的语义基础 |
| S7 | PoC S-1 停止条件"一个 realm 挂两个 `terminals`"怎么读 | **B 按意图改写** | `09` §1、P2 是否启动 |
| S8 | 多面之后 `bash` 与 `grep` 能否并发 | **A 允许** | `09` §6、P2 验收 |
| S9 | `registry.tools[].source` 是否增加 `team-centre` | **A 增（5 值）** | `05` §2.3、装配期来源判定 |
| S10 | `leaderExceptions[].tool` 是否改 registry 名单串、配额是否前移 | **A 改 + 前移** | `05` §2.9、审批异常是否生效 |
| S11 | `operationClass` 是否改用 registry 工具名 | **A 改用** | `05` §2.7、运行期能否对 `grep`/`glob` 扩权 |
| S12 | `capabilityPolicy` 是否收窄为 5 域 + deny only | **A 收窄** | `05` §2.10、惰性字段 |
| S13 | `requirements` 是否合并为一套结构化词汇 | **A 合并** | `05` §2.11、作者与探针各读一套 |

表中"卡住了什么"一律指 P0 / P2 / P6 的哪道门或哪条验收，不是泛泛的"文档一致性"。

---

### S1 运行时放宽是否本轮接通（推荐 B：接通）

**1. 现状是什么**

运行时唯一生效的 overlay 判定是 deny-only 供应商：`overlay-decision.mjs:31-37` 写死 "the admission port's contract is `deny | no-opinion | undefined`"，并明说 **A durable ALLOW can never widen the compiled lane**。合并决策面 `TeamPermissionPlane.decisions` 在 `root.ts:905-912` 的注释里被称为"pre-execute 决策点会读它"，但全仓生产代码**零处**读 `.decisions`（`root.ts:3611` 读的是 `state.decisions`，另一回事），命中全在 `packages/runtime/test/`。编译输入也不含 overlay 规则内容：`compile.ts:132-147` 的 revision 材料只有 read/write/network + `authorityRevision`（外加身份与蓝图哈希），overlay 只以 generation 形式进哈希。写路径反而是通的：`team_grant_permission` → `tools.ts:1584-1595` → `service.ts:1137-1400` → `permission-overlays.ts:141-186`，追加行、generation+1、绑定按新代重编。

所以今天的形状是"**写了、涨了代、重新挂了，但读不到**"。

**场景（这条场景就是本项要裁的东西）**：成员 M 的 `bash` lane 只读 `./src`，运行中 leader 想让 M 临时读 `./docs` 做调研。

- 今天：leader 调 `team_grant_permission`，规则只能写成 `{operationClass:'read', matcher:{kind:'subtree', value:'./docs'}, effect:'allow'}`——因为 `bash` 属于 shell 类，shell 类在信封语法里**只允许 fingerprint matcher**（`validate.ts:695-760`，注释 "no subtree, no any"），路径放宽只能挂在 `read` 这一操作类上。结果：durable 行写入、generation+1、M 的 realm 下次 mount 重编译，但 `read` **不进入** `compile.ts` 的 lane，`overlay-decision` 对 allow 保持沉默 → M 下一条 `cat docs/x.md` 仍被拒。leader 真正可行的路只剩"改蓝图 → 开新 Team → 重造成员"，会话与上下文全丢。
- 接通后：同一条 grant 命令，pre-execute 读到 `decisions` 的 allow，plan 按 `E` 重编译，**下一条命令**生效；leader 一次工具调用，零重建，成员会话连续。

**2. 为什么必须现在裁**

P6 是 `03` 里"运行期逐工具收窄"的阶段；`02` §5.2 与 `05` §2.13⑤ 已经按"下一次调用生效"写，`08` §9 的 A25/A26 也是按这个语义设计的验收。不裁，P6 的门就没有可写的判据；而选 A 就必须回头改这三处措辞并删两条验收。同时 04 自己的 Q5 裁决（"模型给 leader 发信请求调整自己的权限"）也依赖它：**收窄不需要请求**，请求机制的动机几乎全在放宽。

**3. 选项**

**A. 只做收窄（现状口径）**：语义 = 运行期只能 deny/ask 收紧，放宽一律"改蓝图 + 新 Team"；overlay 的 allow 行继续只进哈希、不进判定。落地方式 = 把 `02` §5.2、`05` §2.13⑤ 改成"运行期只收窄"，删 `08` §9 的 A25/A26。改动文件：纯文档 4 处。工作量约 1 天。可逆：是（以后接通不破坏语法）。风险：Q5 的意图落空，"运行中提权"作为产品能力消失，P6 只剩收窄一条腿。

**B. 接通合并决策面**：要同时做三件事，缺一件都不算接通——(i) pre-execute 改读 `decisions` 的三值（allow/ask/deny），旧 deny-only 供应商要么删除、要么降级成 `decisions` 的一个输入；(ii) plan 编译输入改为 `E`（`08` §1.2：`laneVal(c) = R covers c ? min(R.effect) : L0(c)`，`E(c) = min(C(c), laneVal(c))`），否则 allow 进不了 `visibility`，沙箱照样 EACCES；(iii) `policyRevision`/`stateDigest` 覆盖 `R`（`08` §1.5），旧 plan 自动失效。改动文件：`admission-port.mjs`、permission plane 暴露 `decisions`、`root.ts:905-912` 填 ref、plan 编译、`a5sf-governed-realm.mjs`/`host.ts` 的 revision。工作量：本设计最大的一项，含验收约 2–3 周。可逆：建议挂 flag（`EXEC_PLAN=merged-decisions`），失败回 A 不需要动语法。风险：首次把 allow/ask 放进 live 路径；`R` 与两层 ceiling 的优先级一旦写错就是越权，必须有 A29 式负控。

**C. 半接通（下次 mount 生效）**：只做 (ii)+(iii)，pre-execute 仍 deny-only，放宽在"下一次重建 plan"时生效（成员重挂/重启）。改动文件比 B 少一个 `admission-port`。工作量 1–1.5 周。可逆同 B。风险：语义变成"重启后生效"，与 `02` 已写口径不符；而且没有 `decisions` 的 allow，`E` 的输入还得另开一个来源，等于绕回 B。

**4. 推荐 + 理由**

选 **B**。三条理由：一，Q5 已裁决成员可以请求 leader 调整自己的权限，而收窄是成员自己能做的，请求机制的存在理由就是放宽；二，`08` §1 的 `E` 已经把 `R` 定义成 lane 的覆盖层，不接通等于公式写进文档却不算数；三，A25/A26 已经把"下一条调用"写成验收，选 A 是删验收而不是推迟验收，代价更高。

**5. 反方最强论点**

"P6 已经是最晚阶段，再往 live 判定路径塞一个决策源，等于在收尾期改判定内核；`overlay-decision.mjs` 的 deny-only 是刻意的最小面（模块头明说不建第二权威、不解释 carrier 语法），接通就是把它拆掉。" 回应：接通不是新增第二权威——`decisions` 是 Alpha.3 已有的合并面，deny-only 才是临时接法；做法是**替换**接线并在同一个 PR 里删掉旧入口，用一条 grep 断言"pre-execute 只咨询一个决策源"。风险用 flag + 负控兜住，而不是靠不接线来规避。

**6. 选错的代价**

选 A：`02` §5.2、`05` §2.13⑤、`03` P6 门、`08` §9 A25/A26 四处级联改写；Q5 的裁决理由要重写；将来想接通要重开一次同规模的 P6。选 B 而实现失败：用 flag 回退，但 `decisions` 的 allow 语义已经写进 `02`，文档要同步降级；已写入的 durable overlay 行不受影响（行本身与决策面解耦）。选 C：最尴尬——文档承诺"下一次调用"、实现是"下一次重启"，两种口径并存，验收无法写。

**7. 判断标准（可观测）**

A25 端到端过：deny → ask → 声明 + 批准 → 执行；以及 deny → allow 在**下一条**调用生效（不是下一次重启）。A26 过：`maxEffect: ask` 的 ceiling 下 allow 被拒。再加一条结构断言：`grep -rn "\.decisions" packages/runtime/src/plugin` 的生产命中只有一处，且就是新入口。

---

### S2 `permissionMutationEnvelope` 是否加 tool-level `any` matcher（推荐 A：不加）

**1. 现状是什么**

信封 matcher 的闭集是 `exact | subtree | fingerprint`，且按类配对：shell 类（`bash`/`pwsh`）只允许 `fingerprint`，fs 类（`read`/`read_image`/`write`/`edit`/`lsp`）只允许 `exact|subtree`。拒绝文案直接写着 "no subtree, no any"（`permission-mutation.ts:384-399`，`:388`；fs 侧 `:396`）。`any` 在解析层就死：`validateMatcher` 的 kind 闭集判断（`permission-mutation.ts:373-382`）注释是 "This is also where `any` dies"。蓝图侧同一闭集：`validate.ts:695-760`（envelope rule 的 `operationClass` 必须 ∈ 7 个权限工具名，shell 只配 fingerprint）。所以现状能表达的"整类"其实分两档——fs 类可以用指向 workspace 根的 `subtree` 覆盖整个 workspace，进程类只能逐条 fingerprint（每次执行一个指纹）。**"放开整类工具"今天对 fs 类近似可用，对 subprocess 类根本不可表达**（S11 会把这一点放大）。

另外 runtime 侧也不消费 allow（见 S1），所以即便加了 `any`，不接通 S1 它也只是一个更宽的惰性声明。

**2. 为什么必须现在裁**

matcher 种类是**语法**（`05` §2.7.5），P0 解析器要冻结闭集。P5 之后再加，要动 v6 revision + schema + 覆盖判定 + 一整组负控，成本是现在的数倍。P6 的 A25/A26 也需要先知道"整类放开"是否在验收范围内。

**3. 选项**

**A. 不加（保持三值）**：语义不变，"整类放开"留给蓝图（改 lane 而不是改 overlay）。附带一条文档澄清：fs 类的"整个 workspace"用 `subtree ./` 表达，进程类没有等价物，只能逐指纹。改动文件：`05` §7、`07` §6.2 的措辞。工作量 0 代码。可逆：是。风险：leader 无法在运行期"给这个成员开 grep"，只能对已知命令逐个授权。

**B. 加 `{kind:'any'}`**：语义要回答两个问题——它覆盖该 operationClass 的哪些坐标（全部？还是除已 deny 的？），以及它与 `teamHardEnvelope` 覆盖判定的关系（`any` 是否 ≤ 一条更窄的信封规则，还是必须信封也写 `any`）。示例：`{operationClass: grep, matcher: {kind:'any'}, maximumEffect: allow}`。改动文件：`types.ts`、`schema.ts`、`validate.ts`、`permission-mutation.ts` 的覆盖判定、`team_grant_permission` 语法、测试。工作量 1–2 周 + 一套负控。风险：把通配引进唯一的权限信封，一次写错就是全开；"哪条规则更具体"在 any/subtree/exact 之间没有自然全序。

**C. 只给 fs 类加 `any`**：等于承认进程类仍需指纹，但两套 matcher 语义分裂，收益只是 `subtree ./` 的别名。工作量 1 周，风险与 B 同级。不推荐。

**4. 推荐 + 理由**

选 **A**。`any` 的唯一增量是"少写一个路径或指纹"，代价是把通配引入唯一的权限信封，而信封的全部价值是**覆盖可判定**（`07` §2.2 的 rise 判定逐坐标做包含）。"整类放开"本来就是蓝图决策——改 lane 要新 Team，这跟"运行期补丁"是两种授权，不该混。

**5. 反方最强论点**

真实运维里 leader 经常想说的是"这个成员现在可以用 grep 了"，逐指纹不可行（命令空间无限）。回应：那正是改蓝图的场景——lane 是蓝图事实，运行期 overlay 是补丁，补丁不该有无限宽度。若确实需要，方向是 S11 让 grep 的 operationClass 至少能被寻址，而放宽仍落在蓝图；运行期只保留"对已知命令授权"这一档，并在 `05` §7 明说这是有意的能力边界。

**6. 选错的代价**

选 B：信封覆盖判定要重写（现有 `judgeCeilingPoint` 的 width 判定假设 matcher 有偏序），`05` §3 要加一类错误码；发布后撤回意味着已写的 `any` 蓝图全部失效。选 A 而将来必须支持：一次语法 revision（P5 之后成本高于现在），但没有语义债，也没有已发布文档需要撤回。选 C：两套 matcher 语义，作者要记"fs 可以 any、exec 不行"，比 A 更难解释。

**7. 判断标准（可观测）**

一条负控：v6 文档写 `matcher: {kind:'any'}` → 解析期类型化拒绝（`matcher-kind-outside-closed-set` 或 v6 同族码），`team_grant_permission` 的描述里仍写死 `exact|subtree|fingerprint`。同时 fs 类的 `subtree ./` 能覆盖 workspace 内任意路径（现有测试已证），证明"整类"并非完全不可表达。

---

### S3 `policyState.set` 的 `cells` 由谁给（推荐 B：蓝图闭合）

**1. 现状是什么**

入参是 `target: {stateId, cells?}`，`cells` 是客户端可选的 `Record<RemoteCapability, RemotePolicyStateCellValue>`（`packages/remote/src/contracts/params.ts:172-175`）。handler 原样透传（`handlers/policy-state.ts:31-46`），S6 端口再透传（`s6-remote.ts:3843-3900`），governance 只校验 `stateId` 是否在绑定蓝图的闭集里（`service.ts:522-529`），然后**把 `target` 原样写进 durable transition**（`service.ts:553-559`、`:567`）。而蓝图的 `policyStates` 字段闭集只有 `['id','description','fields']`（`schema.ts:385`，校验 `validate.ts:1505-1569`）——**蓝图里没有 `cells`**。

解析侧更关键：`resolve.ts:171-178` 把 `state.cells[capability].value` 直接作为 POLICY_STATE 层候选参与优先级，**不做 envelope 检查**（envelope 只检查 autonomy overlay，`resolve.ts:211-236`）。也就是说 state 的 cells 不仅可以由客户端给，还可以比蓝图更宽——客户端能借 `policyState.set` 静默放宽权限。

**2. 为什么必须现在裁**

P0 解析器要决定 `policyStates[*].cells` 是不是合法字段。如果按现状实现，durable transition 里就存了客户端 cells；之后再改成蓝图闭合，要迁一次已写入的数据，还要处理"同一 stateId 在不同机器上含义不同"的历史行。`07` G5 已经把这件事列为开放；`02`/`05` 的"PolicyState 只收紧"（invariant 40 的延伸）目前只是约定，不是结构。

**3. 选项**

**A. 现状（客户端每次给）**：语义 = state 是 `(id + cells)` 的客户端快照，`cells` 缺省则不改变任何 cell。示例：`{"stateId":"locked","cells":{"tools":{"value":{"kind":"deny"}}}}`。改动文件：0。可逆：是。风险：state 可越权放宽（`resolve.ts` 不查 envelope）；同一 stateId 在不同请求里可以是不同内容，ledger 不可复现；蓝图不再是唯一权威。

**B. 蓝图闭合**：`policyStates[*]` 增加 `cells`（5 域，每个 cell 只允许 `locked: true` 或 `value: {kind: deny}`，与 `05` §2.8 一致），解析期校验；`policyState.set` 只收 `stateId`，收到 `cells` 即拒。示例：蓝图 `policyStates: [{id: locked, cells: {tools: {locked: true}, skills: {value: {kind: deny}}}}]`，请求 `{"stateId":"locked"}`。改动文件：`schema.ts`、`validate.ts`、`params.ts`（去掉或标记 deprecated）、`s6-remote.ts`（形状校验）、`service.ts`（从 bound blueprint 取 cells）、`resolve.ts`（改用蓝图 cells）、fixtures。工作量 4–6 文件 + 一批 fixture。可逆性：协议形状变化，一旦有外部客户端就难退；可先"接受但必须等于蓝图值"过渡一版。

**C. 混合（客户端给，服务端按蓝图允许集校验）**：保留灵活性，但"允许集"本身又要一张表，变成两个真源；审计时要回答"这个 cell 值到底来自谁"。工作量介于 A/B。不推荐。

**4. 推荐 + 理由**

选 **B**。PolicyState 的语义是"预先声明的状态，运行期只能选"（invariant 40），cells 是状态的内容，必须与 id 同源。现在 `resolve.ts` 对 state 完全不做 envelope 检查，只有蓝图闭合才能让"state 只收紧"成为结构事实，而不是靠人记得。

**5. 反方最强论点**

去掉 `cells` 会让"operator 临时定义一个状态"变不可能，某些运维场景确实想运行期组合状态。回应：invariant 40 本来就是"只能选已声明的"，临时状态 = 改蓝图；而且现在客户端给的 cells 根本不进蓝图哈希，重启或换机后同一 stateId 的语义会漂移——那不是灵活性，是不可复现。

**6. 选错的代价**

选 A：`07` G5 永久开放；`05` §2.8 与 `02` §5 都要写"state 可被客户端定义"，与 invariant 40 冲突；A31 的"state 只收紧"验收写不出来。选 B：老客户端要改（`p8s7r2-*`、`p7t2-*` 测试族），若已有 durable 行带客户端 cells，需要一次迁移或兼容读（可拒绝并要求重放）。选 C：两个真源，G5 只是换了个形式继续开放。

**7. 判断标准（可观测）**

一次 `policyState.set` 带 `cells` → 类型化拒绝（不是静默忽略）；写入路径 0 处读客户端 `cells`；durable transition 的 cells 恒等于绑定蓝图里该 state 的声明；同一 stateId 在两台机器上 resolve 出相同 cells（因为都来自蓝图内容哈希）。

---

### S4 `instanceGeneration` 复用 overlay `generation`（推荐 A：登记 + 一次实测）

**1. 现状是什么**

`governedAuthorityReference` 把 overlay generation **直接当** `instanceGeneration` 用：`a5sf-governed-realm.mjs:126-146` 返回 `{revision: 'a4:overlay-generation:<gen>', admitted, instanceGeneration: generation}`。`host.ts:2294-2323` 的 `readGovernedAuthority` 从 `permissionOverlay.latest(...)` 取 generation，交回同一个数。编译器拿它判 stale：`compile.ts:103` 抛 `MEMBER_GENERATION_STALE`；`compile.ts:146` 又把它写进 revision 材料。结果是：**任何一次权限变更都会让"成员实例代"变大**，而 `MEMBER_GENERATION_STALE` 的文案说的是"这个成员被重建了"。`07` G7 已记录。

**2. 为什么必须现在裁**

P6 接 decisions 之后，authority 的 `revision`/`instanceGeneration` 会被更多消费者读；S1 与 S4 同时改，等于在 live 路径上一次动两个语义。而且一旦有人开始按 `instanceGeneration` 做缓存或事件去重，含义混淆就会变成实打实的 bug，而不只是可读性问题。

**3. 选项**

**A. 登记为已知语义复用 + 一次实测**：不改代码，把"`instanceGeneration` = 当前权限代"写进 `07` §3 的表与 `02` §2 identity 的注；补一条 live 测试：grant 后下一次 mount 的 policyRevision 变、旧调用被 `STALE_POLICY_REVISION` 拒；规则集相等的第二次 grant 不涨代。改动文件：文档 2 处 + 1 条测试。工作量约 1 天。可逆：是（以后加独立字段时语义不变）。

**B. 引入独立实例代**：durable MemberInstance 加 `instanceGeneration`（创建 +1），overlay generation 只留在 `authority.revision`。示例：`{revision: 'a4:overlay-generation:7', instanceGeneration: 2}`。改动文件：`a5sf-governed-realm.mjs`、`host.ts`、`compile.ts` 的材料与拒绝码语义、MemberInstance 存储/适配器、fixtures。工作量 1–2 周，且改变所有已存 revision 哈希。可逆性差（已写数据）。

**C. 只改名（`authorityGeneration`），值为 overlay generation**：消除"实例代"的误导，但 revision 材料的内容变了，所有持久化 revision 与缓存键失效一次。工作量 3–5 天，收益只是可读性。

**4. 推荐 + 理由**

选 **A**。这一轮要的是"权限宽度"，不是"身份代次"；把两个概念拆开是一次数据迁移，收益是可读性，成本是所有 revision 失效 + 一整套 fixture。用一节文档 + 一条实测把含义锁死，未来拆分时只需加字段并双读，不必现在付迁移成本。

**5. 反方最强论点**

一个字段两种含义是定时炸弹：任何按 `instanceGeneration` 做缓存的消费者都会在权限变更时被无谓失效（性能），任何按它判断"成员是否重建"的逻辑会误判。回应：当前消费者只有两处——`compile.ts:103` 的 stale 判断与 `:146` 的 revision 材料；编译器要问的正是"这份 authority 是否还对得上当前成员状态"，权限变更让它失效是**正确**行为。把它登记成契约，比悄悄改名更安全。

**6. 选错的代价**

选 B 而错了：durable MemberInstance 形状变更，回滚要迁回；所有已存在的 `a4:overlay-generation:*` revision 与缓存键失效一次。选 A 而将来发现真的需要区分：加一个字段 + 双读，成本远小于现在做 B。选 C：哈希变一次、测试全改，语义没变，收益最低。

**7. 判断标准（可观测）**

一条 live 断言：grant 一次 → 下一次 mount 的 policyRevision 变化且旧 invocation 被 `STALE_POLICY_REVISION` 拒；再 grant 同一规则集 → generation 不变（无新行）。结构断言：`grep -rn instanceGeneration packages/runtime --include=*.ts` 的消费者数 = 2（stale 判断 + revision 材料），没有第三处按它做缓存。

---

### S5 权限声明用什么载体（推荐 A：新增第 16 个产品工具 `permission_ask`）

**1. 现状是什么**

成员侧有 15 个 `team_*` 协调工具（`packages/tools/src/tools.ts` 的 15 个唯一名：`archive_member`/`collect`/`create_member`/`delegate`/`follow_up`/`grant_permission`/`inspect_config`/`list_members`/`list_pending_control`/`list_templates`/`report_progress`/`request_control`/`resolve_control`/`revoke_permission`/`send_message`）。全仓 **0 处** `permission_ask`。host 工具的入参 schema 由各模块自己用 `defineTool({parameters})` 声明（例：`node_modules/@deepseek-ai/dsh-tool-fs-search/lib/index.js:781-798`），CORE PATCH=0 下**没有**"给任意工具加一个公共参数并透传"的 seam。现有审批通道是 control/approval（`team_request_control` → Officer review → receipt），它的语义是"交互 + 一次性授权"，不是"声明"；`08` §2 明确声明是一次性的、不可重放的，`08` §10 C7/C8 明确"批准不是凭据、receipt 退出授权"。

`08` §11 已经把三个候选列出来了（独立工具 / 塞进 args / 复用现有通道），并明确 `permission_ask` **不属于** 15 个 `team_*` 闭集。

**2. 为什么必须现在裁**

P4/P6 的 ask 区实现要先有载体。载体一定，`03` §1.1 的新文件清单（`packages/tools/src/permission-ask.ts` 已列为"待裁决 S5"）、`08` §11 的接口点、验收编号都跟着定。若先复用 approval 通道再改，会把"声明"与"授权"两套语义焊死，回退要动 `08` 的两节。

**3. 选项**

**A. 新增第 16 个产品工具 `permission_ask`**：in-process、无 io、仅当 `askCells(E) ≠ ∅` 时挂载；入参闭集 `{kind, tool, target, reason}`（`kind` 的具体词表待 S11 定），返回 durable 声明 id + 状态。示例：

```yaml
# 成员在一次 bash 被拒后调用
permission_ask: {kind: read, tool: bash, target: ./docs, reason: "调研需要读文档"}
```

改动文件：新增 `packages/tools/src/permission-ask.ts`、product assembly 挂载、声明存储（新表或复用 fact ledger）、admission 读声明。工作量 2–3 周含验收。可逆：工具可下线，已写声明保留为审计事实。风险：开"产品工具可扩展"的先例；模型误用（把"声明"当"授权"）。

**B. 塞进各工具 args**：`bash({command, permissionAsk: {...}})`。语义上最贴近调用点；但 host 工具 schema 是上游模块自己声明的（上引 `defineTool`），要让 `bash` 接受未知字段并透传给 admission，必须改上游或包一层——前者违反 CORE PATCH=0，后者改变工具身份/schema（同样是 host 改动）。结论：**当前 seam 下不可行**，不是"难"，是"没有入口"。

**C. 复用现有通道**：C1 扩 `team_request_control` 加 `permissionScope` kind——该工具在 15 闭集内，扩语义会让协调工具承载权限声明，且 `request_control` 是对 leader/officer 的交互，声明必须在目标调用之前且不要求对端在线；C2 复用 approval receipt——Q5 已裁决"批准不是凭据"，复用它等于把一次性授权重新变成 token，PTY 场景下"批准时还不知道要执行什么"的问题原样回来（`08` §6.2/§10 C7）。工作量 C1 约 1 周（且要改 skill 文档），C2 约 2 周（且要推翻两节）。

**D. 不提供声明，只保留 deny**：成员无法解释为什么被拒，ask 区没有出口。作为对照项列出，工作量 0，产品可用性最差。

**4. 推荐 + 理由**

选 **A**。只有 A 同时满足三条硬约束：不需要 upstream patch、不动 15 个 `team_*` 闭集、把"声明"与"批准"分开（`08` §2 的一次性、不可重放）。B 是不可行项而非选项；C 会把已经裁决的语义倒回去。

**5. 反方最强论点**

"产品工具可扩展"一旦成立，每个新特性都会加一个工具，模型可见面膨胀、工具选择准确率下降；15 个 `team_*` 闭集的承诺也会被读成"随时会变"。回应：闭集承诺的原文是"协调动词闭集"，`permission_ask` 是产品能力不是协调动词；可以在本节写死准入条件（in-process、无 io、条件挂载、声明不授予任何权限），并加一条程序约束——**新增产品工具必须在本节登记**，否则不进 `registry`。

**6. 选错的代价**

选 B：走不通，最多退回 A，浪费一次调研。选 C1：15 闭集与 `team-leader-operations` skill 文档要改，`request_control` 语义被污染，且成员未必被授予该工具。选 C2：`08` §6/§10 两节推翻重写，PTY 的"目标未知先批准"缺陷回归。选 A 后反悔：下线工具，已写声明作为审计事实保留，成本可控。

**7. 判断标准（可观测）**

`askCells(E) ≠ ∅` 时成员工具面出现 `permission_ask`，`= ∅` 时消失（工具清单可 grep）；一次声明 + 一次目标调用只产生一个面板（计数 = 1）；`git grep "permission-ask" packages/runtime/src/plugin` 里没有任何 upstream 改动；声明本身不改变任何 lane（E 在批准前不变）。

---

### S6 有效权限合成算法（推荐 B：阶梯取小）

**1. 现状是什么**

`path-rules.ts` 的 `intersectPathRuleSets` 已经冻结了一套语义：deny 并集、ask 只在两边都允许时存活、allow 取更窄子树、ask 永不升为 allow；admission 的 locator 匹配按 `deny → ask → allow` 优先级。有效策略装配器走的却是**层优先级**（`resolve.ts:14-24` 的 `TEAM_LAYER_ORDER`：blueprint < policyState < template < templateOverlay < instanceOverlay < humanOverride），同层 `deny > ask > allow`，**不是**逐层取交。`02` §5 与 `07` §5#7 有一处措辞写"∩"（交集），与装配器的优先级语义不一致——这是文档矛盾，不是两套实现。

`08` §1.2 给的是阶梯：`E(c) = min(C(c), laneVal(c))`，`laneVal(c) = R covers c ? min(R.effect) : L0(c)`；`R` 内部对同一坐标取最严，放宽必须显式撤销（`08` §1.1）；`deny(0) < ask(1) < allow(2)`。

**2. 为什么必须现在裁**

S1 一旦接通，`E` 的算法就是 live 决策的语义，两套（交集 vs 覆盖）不能共存。P6 的 A25/A26 直接测这个；`08` §9 的真值表也是按某一套写的。不裁，实现者会照 `02` 的"∩"写，然后 A25（放宽生效）永远过不了。

**3. 选项**

**A. 交集（∩）**：语义 = 运行时只能更严，`R` 与 `L0` 逐坐标取更严，再与 ceiling 取一次。示例：`L0(bash, ./src)=allow`，`R(read, ./docs)=allow` → 交集下 `./docs` 不在 lane 里，结果 allow 不出现。优点：单调、易证、与 `path-rules.ts` 的冻结语义一致。缺点：allow 永不可能生效（deny 一旦出现就赢），S1=B 失去意义。改动文件：一个合成函数。工作量约 1 周。可逆：是。风险：与 Q5 冲突。

**B. 阶梯取小**：`deny(0) < ask(1) < allow(2)`；lane 内 `R` **覆盖** `L0`（替换，不是取小），`R` 内部取最严；再与 ceiling 取小。示例：`L0(bash, ./src)=allow`，`R(read, ./docs)=ask` → `laneVal=ask` → `E=ask`（面板）；若 `R` 显式撤销 deny 并给 allow → `laneVal=allow` → `E=allow`。改动文件：合成函数 + 真值表测试 + `02` §5 措辞统一。工作量 1–2 周。可逆：纯函数 + flag。风险：两层操作符（`R` 覆盖、`C` 取小）容易写错。

**C. 逐调用判定（plan 只当 I/O 上界）**：`decisions` 每次用 `R` 现算 `E`，compiled lane 不重建；权限判定与 I/O 判定分离。优点：无 plan 失效、无 revision churn。缺点：同一个"能不能读 docs"由两个地方回答——`decisions` 说 allow，而 lane 的 visibility 里没有 docs，沙箱仍会 EACCES；除非 lane 也在同一调用内重算，那就退回 B。工作量 2 周。风险：两个评估器共存，`07` §5#7 的矛盾永久化。

**4. 推荐 + 理由**

选 **B**。它是唯一同时满足"信封内可放宽"与"ceiling 必定夹紧"的算法；`08` §1.3 的真值表已经按它写；`path-rules.ts` 的冻结语义正是"`R` 内部取最严"，B 复用它而不是新造。A 会让 S1 直接失去对象。

**5. 反方最强论点**

两层操作符违反"一个 cell 一个赢家"的直觉：读者会问"`R` 覆盖 `L0`，那 `C` 为什么不是覆盖"。回应：`C` 是外部硬约束（ceiling），按定义只能取交；`R` 是 Team 域内的运行期补丁，按定义是覆盖。把两个操作符写在同一行公式里，并在 `02` §5 用一张 3×3 真值表固定，比"到处取交"更不容易错。

**6. 选错的代价**

选 A：S1 必须退回 A，`08` §1.4/§9 的 A25/A26 删除，`05` §2.15 C 改写——四份文档级联。选 B 而实现错：纯函数 + flag，可回退；但已按 B 写的验收要重写。选 C：两个评估器共存，`07` §5#7 的矛盾永久化，而且 P6 会同时维护两条判定路径。

**7. 判断标准（可观测）**

真值表测试：`C ∈ {deny,ask,allow}` × `lane ∈ {deny,ask,allow}` 9 格全过；A25/A26 过；一条负控——`R` 给 allow 而 `C=ask` 时结果必须是 ask，且 detail 带 clamped 标记（不是静默）。

---

### S7 PoC S-1 停止条件怎么读（推荐 B：按意图改写）

**1. 现状是什么**

Cordis 的服务键是 `(serviceName, isolate label symbol)`：`reflect.ts:238-292` 用 `ctx[symbols.isolate][name]` 存取，`context.ts:121-125` 的 `isolate()` 返回一个继承父链、只对自身与后代可见的新 ctx。实测 11/11（`poc/s1/log-probe-cordis-isolate.txt`）：兄弟 isolate 各 provide 同名服务合法，`a` 只见 A、`b` 只见 B、root 见 null；**同链同 slot 重复 provide 抛** `service "terminals" has been registered at <d1>`；同 label 会合并作用域。

现状安装链：每个成员一条 `memberRoot → isolate('fs', Symbol('member:<id>')) → isolate('subprocess') → isolate('web') → isolate('terminals')`（`packages/runtime/team-services/src/install.ts:496-519`）；绑定 realm 是 `memberRoot` 的**另一个**子节点 `isolate('fs', Symbol('binding:<member>#<tool>'))`（`install.ts:904`），今天 faces 硬编码"只有 fs"（`install.ts:925-927`：`{fs:'confined', subprocess:null, web:null, terminals:null}`）。

所以"每个工具一个 terminals"= 在 `memberRoot` 下再挂 N 条兄弟链、每条链里一个 terminals。**字面条件"一棵 realm 子树里有两个 terminals"会被满足**，但技术上不冲突——冲突只在同链同 slot。

**2. 为什么必须现在裁**

`S-1` 是 P2 的前置门（`03` §2）。按字面读 = 已触发 = 判失败 = P2 不启动 = Q8/Q10 的逐工具进程面全部作废。`05` §6:863-866 已经把判据改写成"同一条 ctx 链的同一个 `terminals` slot"，并把门拆成 `S-1-src`（已有证据）/`S-1-kernel`（pending）。04 若维持旧措辞，文档自相矛盾：05 已按新读法写死，04 的 Q9 仍引用旧句。

**3. 选项**

**A. 按字面判失败**：停止条件写的是"一个 realm 挂两个 terminals"，现在要每工具一个 → 触发。语义后果：逐工具进程面不做，P2 只做逐工具 lane（fs/web），`bash`/`grep` 共享成员面。改动文件：`05` §6、`03` P2、`04` Q8/Q9/Q10 改写。工作量 2–3 天文档，0 代码。可逆：是（以后可重启该方向）。风险：放弃 Q8/Q10 的一半目标，`#855` 的 B 方案作废。

**B. 按意图改写**：把 "realm" 定义为"一条 isolate 链"，停止条件改为"同链同 slot 双 provide"。`S-1-src` 用 11/11 探测勾选；`S-1-kernel` 保留 boot 链四条断言（每面各自 confined、跨面不可见、撤权按代、崩溃不串）。改写后的条件文本（`05` §6:865 已落地）：

> 真正的技术不可能是"**必须在同一条 ctx 链的同一个 `terminals` slot 上挂两个 provider**"（cordis `reflect.ts:238-292` 会直接抛 `service "terminals" has been registered`）。兄弟 isolate 各挂一个 `terminals` **合法且已实测**（键 = `(serviceName, isolate label)`，11/11 一致）。

改动文件：`05` §6（已改）、`03` P2 门、`09` §1.4（已改）；代码量在 P2 实现里。可逆：`S-1-kernel` 不过就退回 A，此时只损失 P2 的实现时间。风险：被读成"移动球门"。

**C. 拆门但保留旧措辞**：留一句"一个 realm 挂两个 terminals 视为失败"在文档里，同时按 B 执行——语义自相矛盾，任何人都能引用旧句否决 P2。不推荐。

**4. 推荐 + 理由**

选 **B**。停止条件的目的是提前发现"技术上不可能"，而实测证明不可能性只在同链同 slot；把"没写过"误判成"不可能"，代价是整条 P2 线。同时 B 没有降低门槛——`S-1-kernel` 仍然 pending，内核层不通过就不发。

**5. 反方最强论点**

看到条件被触发之后改写条件，是典型的 goalpost moving；原始意图可能是"一个 realm = 一个 sandbox 进程边界"，那兄弟链就是两个边界，与"一面"的产品承诺冲突。回应：原始措辞里的 "realm" 在代码里有明确定义（一条 isolate 链，`install.ts:496-519` 的 `scoped`），不是"进程边界"；P2 的产品承诺本来就是"每个 process 类工具一个执行面"，要多边界。为防改写变成自助，B 把判据写成两条可执行断言，并保留 kernel 门。

**6. 选错的代价**

选 A：`#855` B 的逐工具 PTY 不做，`05` §6、`03` P2/P3、`04` Q8–Q10、`09` §2 全部改写。选 B 而 kernel 层过不了：P2 实现时间沉没，退回 A 时文档要再改一次；但 `S-1-kernel` 是 boot 前门，不会把错误带到发布。选 C：文档自相矛盾，等于把裁决权交给"引用哪一句"。

**7. 判断标准（可观测）**

改写后的条件文本被 grep 到，且旧措辞 0 命中（`05` §6:865 已如此）；`S-1-src` 由 11/11 探测勾选；`S-1-kernel` 四条断言在 boot 链上全绿才允许 P2 合并。

---

### S8 多面之后 `bash` 与 `grep` 能否并发（推荐 A：允许）

**1. 现状是什么**

in-flight 锁是 per session：`packages/runtime/team-services/src/terminal.ts:91` 定义 `TERMINALS_SEND_ACTIVE`，判定读 `session.active`（`:520-524`）——一个 session 同时只有一条命令。PTY 域注册表按 `(teamId, memberInstanceId, toolBindingIdentity)` 建键（`packages/runtime/team-sandbox/src/terminal.ts:152-156`），撤权按成员代（`:154`）。实测（`poc/s1/log-probe-two-pty-domains.txt`）：两个面各有注册表、`pty-1` 互不相干、跨实例 `NO_SESSION`。

今天一个成员只有一个进程面（`a5sf-governed-realm.mjs` 每成员一份 subprocess/terminal 面，绑定身份常量 `GOVERNED_SHELL_BINDING`），所以"per session"事实上等于"per member"；P2 之后变成 per `(member, tool)`——**并发粒度是一次语义变更，不是协议破坏**。

**2. 为什么必须现在裁**

P2 的验收（A10 类）要写清"两个工具能否同时跑"；`09` §2.2 把它列为 S-1 的语义决定；`01` §5 的 pinned law 原文是 "one command in flight"，必须先确认它约束的是 session 还是 member，否则实现者会二选一地猜。

**3. 选项**

**A. 允许并发**：不动代码；两个工具各自 session、各自锁；同一工具内仍串行。改动文件：无（行为自然出现）+ `01` §5 措辞澄清 "per session"。工作量 0。可逆：以后加成员级 gate 即可。风险：两个 shell 同时写同一 workspace 会丢更新；测试若假设全局串行会 flaky。

**B. 加成员级串行 gate**：新机制（per-member mutex 包住进程类调用）；`terminal.ts:91` 的注释与 `01` §5 要改写。工作量 1–2 周。可逆性中等（gate 可关）。风险：同一成员的两个工具互相阻塞，与"逐工具独立 lane"的初衷相反；"A 等 B 输出"的死锁面需要额外规则。

**C. 允许但加 workspace 写锁**：新机制，把并发问题从进程层搬到文件层，收益不明。工作量 2 周。不推荐。

**4. 推荐 + 理由**

选 **A**。现有锁的粒度就是 session（代码事实），A 只是不改它；加成员级 gate 是新机制，而且会抹掉逐工具面的收益。写冲突应该由 lane（蓝图里的 write 范围）解决，不是并发 gate——那是把策略问题塞进机制层。

**5. 反方最强论点**

"one command in flight" 是产品 pinned law，两个工具并发就破了它；同一 workspace 的两个 shell 会互相踩。回应：pinned law 的载体是 `session.active`，一个 session 一条命令——A 没有破它，只是承认多个 session；写冲突是 lane 设计问题（作者可以给两个工具不同 write 范围，或都设只读）。

**6. 选错的代价**

选 B：`01` §5 的 pinned law 要改写成 per-member，P2 范围扩大，与 Q8 的"各工具独立"冲突；若以后发现不需要，删 gate 是行为回退。选 A：若实际使用中频繁丢更新，需要补 lane 或 gate，属于使用层修正，不改协议。选 C：两处锁，语义叠加，最难解释。

**7. 判断标准（可观测）**

一个长跑 `bash` + 一个 `grep` 并发，两者各自完成、输出归属正确；同一 session 的第二次 send 仍被 `TERMINALS_SEND_ACTIVE` 拒（per-session 语义未被破坏）。

---

### S9 `registry.tools[].source` 是否增加 `team-centre`（推荐 A：增，5 值）

**1. 现状是什么**

v4/v5 的 `source` 闭集是 4 值：`BLUEPRINT_V4_IMPLEMENTATION_ORIGINS = ['dsh-native','team-trusted-extension','standalone-runner','remote-provider']`（`packages/domain/blueprint/src/schema.ts:124`）。v6 的 `registry.tools[]` 恰好四个字段 `{name, source, effect, constraintMethod}`（`05` §2.3），其中 `source` 的消费者是装配层（`product-assembly.ts` 选挂载路径）。`team_*` 工具由团队中枢在进程内注册，既不是宿主内建模块，也不是受信扩展包——四值里没有它的位置。归到 `dsh-native` 会让装配层走 `mountNativeToolModules`，而中枢工具根本没有宿主模块可挂（`05` §0.2 D4 已登记该偏差）。

今天没有 v6 解析器，所以改动只落在语法 + 新解析器，不涉及存量数据；`_UNKNOWN_SOURCE` 这个码在 05 已存在（当前用于 `mcps[].source`），可直接复用。

**2. 为什么必须现在裁**

P0 解析器要冻结 `source` 枚举，而 `source` 决定装配路径——错一个值就是"工具在模型面可见、但装配期解析不到 provider"。`05` §2.3 已按 5 值写死；04 若仍写 4 值，两份文档对同一字段给出不同闭集。

**3. 选项**

**A. 增 `team-centre`（5 值）**：语义 = 由 Team 中枢在进程内注册、无持久副作用、`constraintMethod: none`。示例：`{name: team_delegate, source: team-centre, effect: no-persistent-effect, constraintMethod: none}`。改动文件：v6 枚举、`05` §2.3、v6 示例。工作量约 0.5 天。可逆性差（发布后删除要重写所有含 `team_*` 的蓝图），但现在无存量。

**B. 并入 `dsh-native`（4 值）**：装配层只能靠名字前缀 `team_` 猜来源——正是 Q11 要消灭的"工具名白名单"；或者再加一个 `injected: true` 字段，那就是换个名字的第五值，还多一个字段。

**C. 单列 `registry.centreTools` 段**：结构更大，registry 的"作者可选"语义被拆成两段，`teamTemplate.members[].tools` 要能引用两处；`_DUPLICATE_REGISTRY_NAME` 的唯一性也要跨两段维护。工作量 3–5 天。不推荐。

**4. 推荐 + 理由**

选 **A**。一个词汇表对应一个真实来源，source 的用途是装配期选路径——5 个来源就该有 5 条路径。用名字前缀推断会把 S9 的缺陷原样复制到装配层；现在加零成本，发布后加要重写蓝图。

**5. 反方最强论点**

registry 是"作者可选工具"表，而中枢工具不是作者可选的（它们总是给 leader），混在一张表里会让"registry 名字唯一"约束承担两种对象。回应：`05` §2.4 的 leader `tools` 列表示例里就写了 `team_create_member` 等，说明作者确实在选它们；唯一性约束对两类都有益。若担心混淆，用 `effect: no-persistent-effect` 与 `constraintMethod: none` 区分即可，不必删 `source` 值。

**6. 选错的代价**

选 B：装配层出现 `startsWith('team_')`，与 Q11 的裁决直接冲突，`05` §0.1 要加一条例外，且每加一个中枢工具就要同步一个前缀规则。选 A 而将来中枢工具改为宿主模块挂载：改一个枚举值 + 迁移蓝图，是一次语法 revision，代价小于 B 的长期债。选 C：两段 registry，所有引用完整性检查翻倍。

**7. 判断标准（可观测）**

v6 示例（含 15 个 `team_*` 与若干宿主工具）解析通过；装配层对 `source` 的 switch 覆盖 5 值且 0 处名字前缀判断；`team-centre` 条目的 `effect` 只能是 `no-persistent-effect`、`constraintMethod` 只能是 `none`（`_CONSTRAINT_EFFECT_MISMATCH` 兜底）。

---

### S10 `leaderExceptions[].tool` 是否改 registry 名单串、配额是否前移（推荐 A：改 + 前移）

**1. 现状是什么**

v5 的 `leaderExceptions[].tool` 是 `{owner, name}` 二元组（`packages/domain/blueprint/src/blueprint-v5.ts:61-95`；闭集 `BLUEPRINT_V5_TOOL_COORDINATE_FIELDS = ['owner','name']`）。运行期匹配要求 owner 与 name **都相等**：`packages/runtime/review-router/policy.ts:46-58`（`entry.tool.owner === tool.owner && entry.tool.name === tool.name`）。

v6 退役 `toolBindings[].owner`，工具坐标改用 registry 名（`05` §0.2 D6、§2.7）。于是 v6 的异常项只有两种结局：仍写 `{owner,name}`——owner 没有来源，`operationOwnerTemplateId` 与 `tool.owner` 永远对不上，**异常项永远不生效**；或写字符串——当前语法不接受。

Officer 配额今天在运行期检查：`packages/runtime/src/plugin/vnext/root.ts:1373-1390` 抛 `officer-quota-team-max-instances` / `-member-max-instances` 等。结果是"蓝图能存、建队才失败"，`05` §3.3 已把这几个运行期码列入退役清单。

**2. 为什么必须现在裁**

P0 解析器决定 `leaderExceptions` 的形状；这是"语法接受但永远不生效"的典型，而且失效**是静默的**——审批会落到 Officer，没有任何错误码，只有事后看审批记录才发现。配额前移则决定"死声明解析期拒绝"这条总原则是否适用于路由块。

**3. 选项**

**A. 改 registry 名单串 + 配额前移**：`leaderExceptions: [{memberTemplateId, tool: bash}]`，匹配只比 name；`officer-quota-*` 在解析期算，超配额直接 `_REVIEW_ROUTING_QUOTA_INSUFFICIENT`。示例：

```yaml
reviewRouting:
  enabled: true
  officerTemplateId: officer
  ordinaryToolApprovals:
    default: officer
    leaderExceptions: [{memberTemplateId: worker, tool: bash}]
```

改动文件：v6 类型/校验、`review-router/policy.ts`、`root.ts` 去掉运行期预检、`05` §2.12、示例。工作量 3–5 天。可逆性中等（字段类型变化，发布后要 revision）。

**B. 保留 `{owner,name}`**：v6 必须给 owner 造一个来源（registry 的 source？常量？），否则匹配恒 false——静默失效不可接受；若造来源，等于把退役的 owner 又请回来，与 S9/S11 的"单一坐标"相反。

**C. 改字符串但配额留运行期**：蓝图可保存，创建时才拒；两个错误码并存，作者体验差，且违反"死声明解析期拒绝"（`05` §3.2）——`_REVIEW_ROUTING_QUOTA_INSUFFICIENT` 与 `officer-quota-*` 都得留。

**4. 推荐 + 理由**

选 **A**。v6 的工具坐标只剩 registry 名（与 S11 同源），异常项必须用同一坐标；配额是静态可判定的事实（officer 模板的 `quotas.members.maxInstances ≥ 1`、团队容量容得下），放在解析期才符合"死声明在解析期拒绝"的总原则。

**5. 反方最强论点**

去掉 owner 会丢失"同名不同源"的区分能力——两个扩展包都注册 `bash` 时，异常项无法只对其中一个生效。回应：registry 名在 v6 内**唯一**（`_DUPLICATE_REGISTRY_NAME`，`05` §3.1），同名不同源在解析期就死了，运行期不需要再区分；若将来真的允许同名，那是 registry 唯一性规则的变更，不是 `leaderExceptions` 的事。

**6. 选错的代价**

选 B：审批异常永远不生效，治理行为静默改变（本该 Leader 批的落到 Officer），且没有错误码——这是最难发现的一类缺陷，测试也只能靠"审批走了谁"来发现。选 C：两份错误码、两处配额逻辑，`05` §3.3 的退役清单作废，且作者在建队时才被拒。选 A 而将来需要按源区分：加可选 `source` 字段即可，向后兼容。

**7. 判断标准（可观测）**

v6 文档里 `leaderExceptions: [{memberTemplateId: worker, tool: bash}]` 解析通过；路由对 `worker × bash` 返回 leader（`isLeaderException` 为 true）；Officer 配额为 0 时**解析期**被拒且码是 `_REVIEW_ROUTING_QUOTA_INSUFFICIENT`，创建 Team 之前就失败。

---

### S11 `operationClass` 是否改用 registry 工具名（推荐 A：改用）

**1. 现状是什么**

`operationClass` 的闭集是 7 个权限工具名：`PERMISSION_TOOL_NAMES = ['read','read_image','write','edit','lsp','bash','pwsh']`（`packages/domain/blueprint/src/schema.ts:437`；信封校验 `validate.ts:738-742` 要求 token 属于该集合）。`team_grant_permission` 的描述也写死这 7 个（`packages/tools/src/tools.ts:1483-1486`，`:1502` 的 vocabulary note 明确"lane 名字（`fs.read`/`fs.write`）不是可寻址规则"）。mutation kernel 用 `classifyPermissionOperationClass` 把它归到 `fs`/`exec` 两类（`permission-mutation.ts:283-297`），未知 token 直接拒（`:542-565`）；matcher 种类由类决定：`exec` 只 `fingerprint`，`fs` 只 `exact|subtree`（`:380-400`）。

后果：`grep`/`glob`/`web_fetch` 在 v6 的 lane 里可以有名字，但运行期 overlay **无法给它们写规则**（`07` G3）；再叠加 S2=A（不加 `any`），进程类工具只能按精确执行指纹授权，不能按路径放宽。

**2. 为什么必须现在裁**

P6 的"运行期逐工具收窄/放宽"要能对任意 registry 工具落地；P0 解析器要决定 v6 信封的 `operationClass` 词汇。保留 7 值，v6 的 registry 名与信封名就是两套词汇，作者要记两遍，`05` §0.2 想消灭的重复词汇又回来了。

**3. 选项**

**A. 改用 registry 工具名 + 按 `constraintMethod` 限 matcher**：`fs` → `exact|subtree`；`subprocess`/`pty` → `fingerprint` only；`none` → 不许有信封规则（`_UNENFORCEABLE_LANE`）。示例：

```yaml
permissionMutationEnvelope:
  - {operationClass: grep, matcher: {kind: fingerprint, resource: '…'}, maximumEffect: allow}
```

改动文件：v6 类型/校验、`validate.ts`、`permission-mutation.ts` 的 classify（改为按 registry 查 `constraintMethod`）、`tools.ts` 的 grant schema（需读绑定蓝图 registry）、`05` §2.7.5。工作量 1–2 周。可逆性中等。

**B. 保留 7 值**：静态 lane 能写 `grep`/`glob`（lane 用 registry 名），但运行期 overlay 无对应 operationClass；`#855` D 只落一半。改动文件：仅文档回退（`05` §2.7.5 改回 7 值 + 写清限制）。工作量 0。可逆。

**C. 在 7 值上补 `grep`/`glob`/`web_fetch`**：仍是硬编码枚举，每加一个工具改一次代码——与 `capabilities.permissions` 被退役是同一个病（Q11）。

**4. 推荐 + 理由**

选 **A**。S9/S10/S11 是同一个裁决的三处：**v6 的工具坐标只有一个来源 = registry**。保留 7 值等于承认"语法用 registry、运行期用旧词表"。对进程类只能指纹这一点，是 S2=A 的直接后果，必须在 `05` §7 写清，而不是假装能按路径放宽。

**5. 反方最强论点**

让 `operationClass` 依赖文档内的 registry，等于把校验变成"文档相对"（同一条规则在 A 文档合法、B 文档不合法），错误码与引用完整性复杂度上升；而且 `team_grant_permission` 的参数校验今天不读蓝图 registry，改成读会把它从"纯参数校验"变成"需要绑定的校验"。回应：v6 本来就有 `_UNKNOWN_REGISTRY_REF` 这类文档相对的校验（`05` §3.1），引用完整性已经是语法的一部分；grant 工具本来就绑定了目标 Team（它读 ceiling 文档、读 overlay 行），加一次 registry 读取不是新依赖。

**6. 选错的代价**

选 B：`07` G3 永久开放，`05` §2.7.5 与 §7 要写"运行期不可对 `grep` 扩权"，`04` Q5 的"成员请求调整权限"对搜索类工具失效。选 A 而某工具在 registry 里是 `none` 却需要信封：语法会拒（正确行为，但作者会踩，需要文档说明）。选 C：每次新增工具改一次代码，正是本轮要消灭的模式。

**7. 判断标准（可观测）**

`operationClass: grep` + fingerprint 的 v6 文档解析通过；`operationClass: grep` + subtree → `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH`；`operationClass: 不存在的名字` → `_UNKNOWN_REGISTRY_REF`；`team_grant_permission` 对 `grep` 的指纹授权端到端生效（overlay 行写入 + `decisions` 读得到）。

---

### S12 `capabilityPolicy` 是否收窄为 5 域 + deny only（推荐 A：收窄）

**1. 现状是什么**

`capabilityValuesOf` 只映射 `deny`：`if (policy[capabilityName] === 'deny') values[capabilityName] = {kind:'deny'}`，`allow` 被跳过（`packages/runtime/src/plugin/vnext/root.ts:544-558`）。5 个域是 `CAPABILITY_NAME_VALUES`（`model`/`tools`/`permissions`/`skills`/`mcp`），v6 仍是权威；但 `capabilityPolicy` 的键今天接受任意小写 slug，写错没有消费者也不报错（`05` §2.10）。所以 `capabilityPolicy: {mcp: allow}` 现在能解析、进哈希、运行期什么都不做——**惰性字段**。解析侧真正生效的只有 `deny`（映射成 stage-1 的 deny 候选），`allow` 无对应分支。

**2. 为什么必须现在裁**

P0 解析器要冻结 `capabilityPolicy` 的形状。v6 的卖点是"语法不撒谎"（`05` §0.1），一个解析通过、运行期无效的字段与这个承诺直接冲突；而且它是"作者以为写了就生效"的典型误导。

**3. 选项**

**A. 收窄为 5 域 + deny only**：键必须在 5 域内，值只能是 `deny`。示例：`capabilityPolicy: {mcp: deny, skills: deny}`。改动文件：v6 类型/校验、`05` §2.10、示例。工作量约 0.5 天。可逆性差（删除 allow 后加回要 revision），但 v6 无存量。违反码：`_CAPABILITY_POLICY_UNKNOWN_DOMAIN` / `_CAPABILITY_POLICY_WIDENS`。

**B. 保持（5 域 + `allow|deny`）**：两个分支，`allow` 惰性；作者以为写了就生效。改动文件 0。风险：`05` §0.1 的"语法不撒谎"要开例外，且与 `02` 的"capabilityPolicy 是整域否决"表述不一致。

**C. 实现 `allow`**：给 capability 一个运行期"显式允许"语义——但默认就是允许（未声明 = 基线），`allow` 没有增量；若解释为"覆盖某个 deny"，那就是新的放宽路径，要过两层 ceiling 与审批，与 S6 的 `R` 重叠。工作量 2 周 + 新验收。

**4. 推荐 + 理由**

选 **A**。默认即允许，`allow` 在语义上是恒等操作——删掉不损失表达力。deny-only 让"写下的每个字段都生效"成为可检查的事实，也是 fail-closed 的唯一方向；`capabilityValuesOf` 只读 deny 是运行时事实，语法应当与它一致。

**5. 反方最强论点**

有些人需要一个显式的 `allow` 来表达"我确认要开这个域"，即使行为上是空操作（自文档化）。回应：自文档化可以用 `description` 或注释；语法层的冗余值会被读成"有语义"，比没有更危险——尤其当将来真的有人实现了 `allow`，语义会从"恒等"变成"放宽"，历史文档的含义就漂移了。

**6. 选错的代价**

选 B：`05` §0.1 的承诺要开例外，`07` 里同类惰性字段（`allow`）继续存在，读者要逐个确认哪些字段是真的。选 C：新的放宽路径要过两层 ceiling + 审批，等于把 S1/S6 重做一遍，而默认允许使 `allow` 没有增量。选 A 而将来真需要"显式允许"的审计痕迹：用 state/overlay 的 deny 缺口表达，不改语法。

**7. 判断标准（可观测）**

v6 文档 `capabilityPolicy: {mcp: allow}` → 解析期类型化拒绝（`_CAPABILITY_POLICY_WIDENS`）；未知域 `foo: deny` → `_CAPABILITY_POLICY_UNKNOWN_DOMAIN`；`capabilityValuesOf` 里只有一个 `deny` 分支且 5 域全部被覆盖。

---

### S13 `requirements` 是否合并为一套结构化词汇（推荐 A：合并）

**1. 现状是什么**

两套词汇并存。老的：顶层 `requirements[]` = `{domain, name, optional}`（`packages/domain/blueprint/src/validate.ts:486+` 的 `validateRequirement`），探的是"能力域"；新的：顶层 `teamRequirements[]` = `{requirementId, type, subjects, complete}`（`schema.ts:333-340`，`validateV2Requirements` `:635+`）。两套校验器同时存在（`validate.ts:1413-1439`），消费者 `domain/compatibility` 要按形状分支。

v6 要合并成一套（`05` §2.11）：退役 `{domain,name,optional}`、把 `teamRequirements` 改名为 `requirements[]`、保留 leader/members 上的同名词汇。`type` 的闭集是 Architecture §27.1 的六类：`tool`/`skill`/`mcpServer`/`modelRoute`/`persona`/`teamStructure`。

**2. 为什么必须现在裁**

P0 解析器决定字段集。两套并存意味着兼容探针要读两处、作者要记两种形状、`compatibility.ack(requirementId)` 有两种 id——而 `05` §0.1 的"一个词汇"目标正是要消灭这种重复。

**3. 选项**

**A. 合并为一套**：`{requirementId, type, subjects, complete}`，`type` ∈ 六类；退役 `domain/name/optional` 与 `teamRequirements` 这个名字。示例：

```yaml
requirements:
  - {requirementId: need-rg, type: tool, subjects: [grep], complete: true}
```

改动文件：v6 类型/校验、兼容探针输入、fixtures、`05` §2.11。工作量 2–3 天。可逆性中等。错误码：`_REQUIREMENT_DUPLICATE_ID`、`_REQUIREMENT_UNKNOWN_SUBJECT`，闭集外字段走 `_UNKNOWN_FIELD`。

**B. 两套并存**：作者选一套，探针读两套；重复 ID 与语义漂移风险，`compatibility.ack` 的 id 空间分裂。

**C. 保留两套但把 v1 形状标 deprecated（解析告警）**：v6 里警告没人看，等于 B 加噪音。

**4. 推荐 + 理由**

选 **A**。六类 `type` 是冻结 Architecture 的词汇，`domain/name/optional` 是 v1 时代的临时形状；一个 Team 的"需求"只应有一套 id 空间，否则兼容门（P3）要处理两种 id 与重复 id。

**5. 反方最强论点**

v1 的 `{domain,name,optional}` 能表达"某能力域下某个具名项可选"，六类词汇里没有直接的"能力域"维度，合并会丢表达力。回应：六类覆盖了 tool/skill/mcpServer/persona/modelRoute/teamStructure，能力域探针是 `capabilities` 时代的产物，正要随 `capabilities.permissions` 退役（Q11）；如果确有第七类，那是 Architecture revision，不是语法层的自由字段。

**6. 选错的代价**

选 B：`compatibility.ack` 的 id 空间分裂，P3 兼容门要读两套并处理重复 id；`05` §2.11 的"合并"承诺作废。选 A：v5 fixture 用了 v1 `requirements` 的要重写（v6 本来就要重写全部 fixture），成本可预期。若发现缺第七类：语法层加一个 enum 值（小改动）。

**7. 判断标准（可观测）**

v6 解析器里 `teamRequirements` 与 `{domain,name,optional}` 0 命中；`{domain,name}` 出现在 v6 文档 → `_UNKNOWN_FIELD`；兼容探针只按 `requirementId` 寻址，一条需求只有一个 id。

---

裁决后由主设计者把结论并入对应文档（01/02/03/05），并在本节表格里标注日期。
