# 03 — 迁移、验收与回退

> 本文把提案落到“改哪些文件、分几步、每步怎么证明、怎么退回去”。
> 原则：**每一阶段都能独立合并、独立回退；任何一阶段都不出现“新旧两套同时当边界”。**

---

## 1. 与 a1-cut 的逐文件差异

### 1.1 新增

| 文件（提案路径） | 作用 |
| --- | --- |
| `packages/runtime/member-io-policy/src/execution-plan.ts` | `ExecutionPlan` 类型、digest 计算、canonical 序列化 |
| `packages/runtime/member-io-policy/src/plan-compile.ts` | `compilePlan(ceiling, toolBinding, deployment) → plan \| refusal` |
| `packages/runtime/team-sandbox/src/plan-rules.ts` | plan → 启动器策略文件（读/写/执行/网络），复用 `profile.ts` 的 Landlock 编译 |
| `packages/runtime/team-services/src/pty-session.ts` | PTY 会话状态机：键、drain、snapshot、respawn、mutex |
| `packages/runtime/team-services/src/pty-launcher.ts` | 把 plan 变成 `spawnTerminal` 的 argv 前缀（启动器 + 策略文件 + `--` + shell） |
| `docs/plans/memo/execution-plane-20261207/**` | 本文档集 |

### 1.2 修改

| 文件 | 改动 | 为什么 |
| --- | --- | --- |
| `packages/runtime/src/plugin/vnext/admission.ts` | 删除 `TOOL_AXES` / `locatorOf`；改为读 `ExecutionPlan`；路径检查降级为提示 | 消除按工具名枚举的控制面 |
| `packages/runtime/src/plugin/vnext/admission-port.mjs` | 事实里加 `planDigest`；guard 校验 digest 与代际；ask 只做授权 | 让“代际不可复用”可执行 |
| `packages/runtime/src/plugin/vnext/centre-install.mjs` | 挂载描述增加 `executor`；plan 缓存按代际 | 执行器类别来自挂载 |
| `packages/runtime/src/plugin/vnext/member-execution.mjs` | 代际变化时统一 dispose/remount（所有执行器一致） | PTY 换会话与 FS 换 realm 同一时刻发生 |
| `packages/runtime/src/plugin/vnext/realm-lane.mjs` | 挂载记录里带上 `executor` 与注入的 face；其它不变 | 不改替换机制，只加元数据 |
| `packages/runtime/team-services/src/terminal-pty.ts` | 不再用宿主 `sandboxPolicy` 作为边界；改为 plan + 启动器；引入 `pty-session.ts` | 补上读轴与多写根 |
| `packages/runtime/team-services/src/subprocess.ts` | 声明式归因降级为提示；profile 来自 plan | 消除“用预测当边界” |
| `packages/runtime/team-services/src/install.ts` | PTY 分支改传 plan；不再要求 `baseSubprocess` 之外的东西 | 装配变化 |
| `packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py` | 新增 `--confined-exec-tty`：保留继承的 0/1/2（tty），握手走 fd 3 或 `--out-dir` | PTY 需要“自锁后 exec，但不重定向” |
| `packages/runtime/team-sandbox/src/profile.ts` | 增加 exec 白名单与多写根输出 | plan 的字段需要内核表达 |

### 1.3 删除（P4 之后）

| 删除项 | 替代 |
| --- | --- |
| `TOOL_AXES`（`admission.ts`） | 挂载描述里的 `executor` 字段 |
| `locatorOf` 的按工具名参数键表 | plan 的可见性 + provider/沙箱的真实目标 |
| PTY 路径上的宿主 `sandbox.confine` 双层包裹 | 启动器单层（见 04 问题 4） |
| `narrowSandboxPolicy` 的单写根逻辑 | plan → 启动器策略 |

> 注意：**不删除** `admission` 的 ask/grant/receipt 机制、不删除 realm、不删除事实与结算。
> 这些是保留资产，只是换了输入。

---

## 2. 分阶段（每阶段一个可合并 PR）

### P0 — 计划工件与影子编译（无行为变更）

- 新增 `execution-plan.ts` / `plan-compile.ts`。
- 对每次装配，**额外**编译一份 plan 并写日志；不消费它。
- 门：对仓库中全部蓝图，`plan.visibility === 现有 EffectiveIo 投影`，差异为 0；
  对不可表达的形状，`plan` 给出与现有逻辑一致的拒绝码。

**回退**：删除两个新文件与日志调用，零影响。

### P1 — subprocess 类切到 plan

- `subprocess.ts` 的 profile 来自 plan；声明式归因只用于提前拒绝与事实。
- `admission` 对 `sandbox-process` 类不再做路径判定（只做进程/网络/身份）。
- 开关：`EXEC_PLAN=subprocess`（默认关）。

- 门：A1/A2/A6/A7（如下）在开关打开时全绿；关闭时旧行为逐字节不变。

**回退**：关开关；或 revert 本阶段提交区间。

### P2 — PTY 类切到 plan

- 启动器新增 `--confined-exec-tty`；
- `terminal-pty.ts` 用 `pty-launcher` + `pty-session`；
- 代际变化由 `member-execution` 统一 remount（不只在 face 内 kill）。

- 门：A3/A4/A5；并证明 `bash` 的 `cd`/`export` 在同代际内保留。

**回退**：开关 `EXEC_PLAN=pty` 关闭；PTY 回到 ceiling-only 模式（现状）。

### P3 — FS / Web 消费同一 plan

- 受限 provider 的 guard 从“自己再算一次”改为“读 plan.visibility”，
  并校验 digest；行为预期不变（等价性测试）。
- 门：现有 `team-services` 全部套件 + 等价性断言（同输入同判定）。

**回退**：provider 仍可用旧路径；plan 字段可选。

### P4 — 删除枚举与双层沙箱

- 删 `TOOL_AXES` / `locatorOf`；
- 执行器来自挂载描述；
- 移除宿主 `sandbox.confine` 在 PTY 路径上的外层包裹。

- 门：A5（静态断言：admission 内无按工具名路径表）+ A8（新挂载一个工具，不改 admission）。

**回退**：本阶段是纯删除，revert 即恢复；无数据迁移。

### P5 — 默认打开、删除旧分支

- 所有开关默认 `on`；删除旧路径与开关。
- 门：全量套件 + 证据目录。

**回退**：revert P5（开关与旧路径回来）。

---

## 3. 验收用例

每个用例都要有**反向对照**（在旧实现上应当失败），否则不能证明测到了变化。

| ID | 场景 | 期望 | 反向对照（旧实现） |
| --- | --- | --- | --- |
| **A1** | bash 里执行 `cat $(echo <plan 外的路径>)` | 内核拒绝，0 字节，非零退出；无命令在沙箱外执行 | 旧实现返回文件内容、退出 0 |
| **A2** | plan 允许读 A、写 B 和 C；脚本写 B、写 C、写 D | B/C 成功，D 被内核拒绝 | 旧实现只有一个写根，B 或 C 之一失败/不可表达 |
| **A3** | 会话进行中修改蓝图权限（收窄） | 下一次调用使用新 plan；旧会话不再接收命令；事实里 digest 变化 | 旧实现仅 `PTY_POLICY_STALE` 拒绝，不自动换会话 |
| **A4** | 命令执行中 kill 进程 | 事实为 `UNKNOWN`；同 `callId` 不重放；下一次调用新会话 | 旧实现可能留下无结算的 `RUNNING` |
| **A5** | 静态检查 `admission` 模块 | 不存在按工具名的路径/轴映射表 | 旧实现有 `TOOL_AXES` + `locatorOf` |
| **A6** | shell 执行 `process.programs` 之外的程序 | 内核拒绝（EXECUTE 白名单） | 旧实现无此维度 |
| **A7** | `network: deny`，后端探测报告不支持 | **拒绝启动**，不是“假装拒绝” | 旧实现可能启动后不强制 |
| **A8** | 新增一个只写挂载描述的工具 | 不改 `admission` 即可用；执行器类别正确 | 旧实现必须改 `TOOL_AXES` |

补充的等价性用例（P0/P3）：

- **E1**：对现有全部蓝图，`plan` 与 `EffectiveIo` 的读/写投影完全一致。
- **E2**：同一输入下，provider guard 的判定序列与旧实现逐条一致。
- **E3**：关闭开关时，旧路径的字节级行为不变（快照对比）。

---

## 4. 风险账本

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 启动器在 tty 上写握手会污染终端 | 模型看到乱码 | 握手走 fd 3 或文件；`--confined-exec-tty` 不复用 stdout |
| 宿主 backend 外层再包一层 bwrap | 双层沙箱、诊断困难、语义叠加 | realm 内提供直通 `sandbox` face（04 问题 4） |
| bwrap 不可用 | 无法隐藏子树/无法 netns | 启动器探测；不可用则拒绝需要该能力的 plan，**不降级** |
| 换会话丢 `cd`/`export` | 模型体验退化 | 只回放 cwd；给模型可见提示；权限变化本身应罕见 |
| plan 编译开销 | 装配变慢 | 按代际缓存；P0 影子编译测一次耗时并设预算 |
| 事实体积增长 | 存储与查询变慢 | digest 短格式；provider fact 采样/聚合（后续） |
| Windows/macOS 无 Landlock/bwrap | 平台不可用 | v1 只承诺 Linux；其他平台 fail-closed 到 ceiling-only 或拒绝 governed PTY（04 问题 6） |
| 旧蓝图只有 mode+root | 编译不出 plan | 退化映射 `legacy: true`（04 问题 7） |

---

## 5. 明确不做

- 不做“每调用重新编译 plan”。plan 是代际工件，不是调用工件。
- 不做“执行前静态分析 shell 脚本来推读集合”。这是不可能做对的，本提案不尝试。
- 不做“批准即扩权”。批准只解除暂停，不改变 plan。
- 不做 Windows/macOS 对等实现（v1 范围外）。
- 不改宿主源码、不 import 私有 API、不使用 patch-package。
