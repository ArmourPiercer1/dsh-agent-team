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

## 问题 5：`ask` 应该在哪一层判定？——**已裁决：准入一次判定，无令牌，无“拒后升级”**

**背景**：`ask` 目前既用于“允许起进程”，也用于“允许写某个路径”。前者是进程级，
后者是路径级。路径级 ask 需要知道目标，而 PTY 的目标在执行前不可知。

**选项**：

- A. 全部放在准入层。实现简单；但 PTY 的路径级 ask 只能靠声明，不准确。
- B. 进程级 ask 在准入，路径级 ask 交给 provider/沙箱的“拒绝后升级”流程。
- C. 取消路径级 ask，只保留 deny/allow。

**裁决（2026-12-08，用户）**：**B 的判定分层，但删掉“拒后升级”，改成无竞态的形状；
不引入一次性权限令牌。** 具体：

1. **判定只有一次，在执行之前**，由准入层完成：
   `decide(call, revision) → allow | ask | deny`（外加“这次调用的目标集合”，仅当目标可由参数确定）。
2. **没有 ask → 立刻按当前策略编译并执行。**
3. **有 ask → 等这个 ask 的结果；拿到结果后，按当前策略编译并执行。**
   关键是“拿到结果**之后**才编译”：等待期间策略变了，执行的就是变后的那一份。
4. **没有一次性令牌**（没有 receipt 可兑换、没有“批准过的 plan”可复用）。
   批准只回答一个问题：“这次调用允许继续吗”；它不携带任何权限内容，
   所以不存在“批准 A 却执行了 B”，也不存在令牌被重放/过期判定的竞态。
5. **删除运行中的“拒绝后升级”**：进程已经在跑，被内核拒绝的路径就是拒绝，
   返回带路径与规则的 typed refusal（`PLAN_DENIED_AT_KERNEL`）。
   想让某个路径可用，只能改蓝图（产生新 revision、新 plan、新会话），是一条被审计的正规路径。
6. **PTY 的路径级 ask 不做**：shell 命令执行前不可知，声明一个“可能问到”的集合等于假装精确。
   PTY 只有进程级 ask（`tools.bash.authorization`）；路径判定由内核做，拒绝即拒绝。

**为什么删“令牌”**：令牌把“批准”变成一份可以延后消费的权限，必须回答有效期、
绑定哪个 revision、能否重放、并发两次用同一令牌怎么办——四个问题各自都是一个竞态来源。
第 3 条的“先等结果、再按当前策略编译”用一次顺序执行消掉了全部四个。

**影响**：`admission` 的 ask/grant 流程改为“await → compile → run”，receipt 只保留审计用途
（记录谁在什么时候批准了哪个 `callId`），不再作为执行凭据；04 问题 3 的会话回放与本条无关。

---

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

**裁决（2026-12-08，用户）**：**A。** 执行仍以 **PoC S-1**（05 §4.3）为门：
同一成员、`bash→scratch`、`grep→src`，四条读写断言 + 一条反向对照。
S-1 失败则回到 B/C 并重写 05 §4——**结论由实测决定，不由本表决定**。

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
不扩任何闭集；`capabilities` 块整体退役（05 §3）。仍需 PoC S-1 第 4 步证明
“点名之后装配真的会消费它”（`REALM_DECLARATION_UNCONSUMED_TOOL` 是对账手段）。

---

## 裁决记录（审查时填写）

| # | 结论 | 裁决人 | 日期 |
| --- | --- | --- | --- |
| 1 | **适配器 + 可选后端**：能力集合 → 后端；`landlock` 默认、`mount` 仅 `hideSubtree` 且非 PTY；无后端即拒绝 | 用户授权自定 | 2026-12-08 |
| 2 | **C**：realm 级统一换会话为主，face 内快速路径不承诺 | 用户 | 2026-12-08 |
| 3 | **B**：只回放 `cwd`，env 白名单不默认做 | 用户 | 2026-12-08 |
| 4 | **B**：realm 内提供直通 `sandbox` face，内层启动器为唯一沙箱 | 用户 | 2026-12-08 |
| 5 | **B 的判定分层 + 无令牌**：无 ask → 按当前策略编译并跑；有 ask → 等结果后按当前策略编译并跑；无一次性令牌；无运行中“拒后升级” | 用户 | 2026-12-08 |
| 6 | **A：只承诺 Linux**，其他平台编译期拒绝 | 用户 | 2026-12-08 |
| 7 | **A：升 v6，旧版蓝图不再支持，无迁移** | 用户 | 2026-12-08 |
| 8 | **A（随 v6）：逐工具 lane 各自独立，无继承/并集；文档说明** | 用户（范围裁决） | 2026-12-08 |
| 9 | **A：每 process 工具一个面**；以 PoC S-1 为门，失败即改 B/C | 用户 | 2026-12-08 |
| 10 | **不 fork：新增 `--pty-exec`，shell 即会话首进程** | 本提案（用户授权自定） | 2026-12-08 |
| 11 | **`capabilities.permissions` 退役**：v6 改 `registry` + 成员选定子集，registry 不记范围 | 用户 | 2026-12-08 |
