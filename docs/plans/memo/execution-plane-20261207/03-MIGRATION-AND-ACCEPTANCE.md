# 03 — 迁移、验收与回退

> 本文把提案落到“改哪些文件、分几步、每步怎么证明、怎么退回去”。
> 原则：**每一阶段都能独立合并、独立回退；任何一阶段都不出现“新旧两套同时当边界”。**
>
> 范围更新（2026-12-08 裁决）：本轮计划**同时包含**蓝图 v6 断代（05）与
> #855 的 A/B/C/D 工作包；#855 **不另开一轮**（理由见 05 §0）。

---

## 1. 与 a1-cut 的逐文件差异

### 1.1 新增

| 文件（提案路径） | 作用 |
| --- | --- |
| `packages/domain/blueprint/src/blueprint-v6.ts` | v6 闭集、`memberTemplateId` 校验、版本戳与哈希参与字段 |
| `packages/runtime/member-io-policy/src/execution-plan.ts` | `ExecutionPlan` 类型、digest 计算、canonical 序列化 |
| `packages/runtime/member-io-policy/src/plan-compile.ts` | `compilePlan(ceiling(template), lane(template, tool), deployment) → plan \| refusal` |
| `packages/runtime/team-sandbox/src/plan-rules.ts` | plan → 启动器策略文件（读/写/执行/网络），复用 `profile.ts` 的 Landlock 编译 |
| `packages/runtime/team-services/src/pty-session.ts` | PTY 会话状态机：键、drain、snapshot、respawn、mutex |
| `packages/runtime/team-services/src/pty-launcher.ts` | 把 plan 变成 `spawnTerminal` 的 argv 前缀（`--pty-exec` + 策略文件 + `--` + shell） |
| `docs/plans/memo/execution-plane-20261207/**` | 本文档集（含 `poc/`） |

### 1.2 修改

| 文件 | 改动 | 为什么 |
| --- | --- | --- |
| `packages/domain/blueprint/src/index.ts` | 版本路由只认 6；v3/v4/v5 → `BLUEPRINT_VERSION_UNSUPPORTED`（P5 完成） | 断代：不再支持旧版蓝图 |
| `packages/runtime/member-io-policy/src/compile.ts` | 右因子按 `(member.templateId, toolName)` 选取；缺 binding = 未绑定 | 恢复 `ToolRestriction(member, tool)` 的成员维度 |
| `packages/runtime/team-services/src/product-assembly.ts` | 按模板过滤 `toolRestrictions`；新增“未消费 binding”对账；**P2 删除 `:1322-1353` 的进程类窄 lane 拒绝** | 拒绝的理由（没有代码路径执行）在 P2 不再成立 |
| `packages/runtime/team-services/src/install.ts` | 每个 process 类 binding 安装一个受限面（不再“每成员一个”） | #855 B：逐绑定进程面 |
| `packages/runtime/team-services/src/terminal-pty.ts` | 头注释“ceiling IS the lane”作废；lane 来自 binding；会话键加 binding 身份 | 同一成员可有多个 process 面 |
| `packages/runtime/src/plugin/vnext/admission.ts` | 删除 `TOOL_AXES` / `locatorOf`；改为读 `ExecutionPlan`；路径检查降级为提示 | 消除按工具名枚举的控制面 |
| `packages/runtime/src/plugin/vnext/admission-port.mjs` | 事实里加 `planDigest`；guard 校验 digest 与代际；ask 只做授权 | 让“代际不可复用”可执行 |
| `packages/runtime/src/plugin/vnext/centre-install.mjs` | 挂载描述增加 `executor`；plan 缓存按代际 | 执行器类别来自挂载 |
| `packages/runtime/src/plugin/vnext/member-execution.mjs` | 代际变化时统一 dispose/remount（所有执行器一致） | PTY 换会话与 FS 换 realm 同一时刻发生 |
| `packages/runtime/src/plugin/vnext/realm-lane.mjs` | 挂载记录里带上 `executor` 与注入的 face；其它不变 | 不改替换机制，只加元数据 |
| `packages/runtime/team-services/src/subprocess.ts` | 声明式归因降级为提示；profile 来自 plan；grep/glob 的 lane 来自 binding（PD-16 的路由保留） | 消除“用预测当边界” |
| `packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py` | 新增 `--pty-exec`：不 fork，自锁后原地 `execve`，握手走 fd 3 | 终端单一所有者（poc/RESULTS.md） |
| `packages/runtime/team-sandbox/src/profile.ts` | 增加 exec 白名单与多写根输出 | plan 的字段需要内核表达 |
| `docs/trial/*.yaml`、`tests/**` 夹具 | 全部改写为 v6；删除 v5 文件 | 断代后没有双份 |

### 1.3 删除

| 删除项 | 时机 | 替代 |
| --- | --- | --- |
| `TOOL_AXES`（`admission.ts`） | P4 | 挂载描述里的 `executor` 字段 |
| `locatorOf` 的按工具名参数键表 | P4 | plan 的可见性 + provider/沙箱的真实目标 |
| PTY 路径上的宿主 `sandbox.confine` 双层包裹 | P4 | 启动器单层（见 04 问题 4） |
| `narrowSandboxPolicy` 的单写根逻辑 | P2 | plan → 启动器策略 |
| v3/v4/v5 解析路径 | P5 | v6（无迁移） |
| `migration-report.ts` 的 v3→v4 `toolBindings` 合成 | P5 | 无；系统不再替作者猜 lane |
| `product-assembly.ts:1322-1353` 的窄 lane 拒绝 | P2 | 逐绑定进程面真的执行它 |

> 注意：**不删除** `admission` 的 ask/grant/receipt 机制、不删除 realm、不删除事实与结算。
> 这些是保留资产，只是换了输入。

---

## 2. 分阶段（每阶段一个可合并 PR）

**每阶段的安全姿态**（回应审查 C1：必须能回答“这一步到底新增了什么强制”）：

| 阶段 | 安全姿态是否变化 | 新增的强制 |
| --- | --- | --- |
| P0 | **否**。纯影子编译 + 语法解析 + PoC | 无；只让“声明与实际”的差异可见 |
| P1 | **否**。控制面收拢 | 无新增隔离面；grep/glob 的读轴已由 PD-16 的受限面强制，P1 只是让它消费 binding lane |
| P2 | **是** | bash/pwsh 的读轴与逐工具 lane 第一次被内核强制；进程类窄 lane 从“被拒绝”变为“被执行” |
| P3 | **否**（等价性） | 无新增；把 FS/Web 的判定收拢到同一 plan，消除两个评估器 |
| P4 | **否**。纯删除 | 无；删除的是已无消费者的枚举与双层包裹 |
| P5 | **否**。默认值与断代 | 无；旧语法路径消失，v6 成为唯一入口 |
| P6 | **是** | 运行时逐工具收窄第一次可持久执行 |

### P0 — 工件、v6 语法、影子编译、可行性 PoC（零行为变更）

- 新增 `execution-plan.ts` / `plan-compile.ts`。
- 新增 `blueprint-v6.ts` 与版本路由（v6 优先；仓库内蓝图与夹具**全部改写为 v6**，
  不再有 v4/v5 消费者；旧解析器保留到 P5 删除）。
- 对每次装配，**额外**编译一份 plan 并写日志；不消费它。
- **PoC S-1**（05 §4.3）：同一成员两个受限进程面、互不越界；失败即停，P2 不启动。
- 门：对仓库中全部 v6 蓝图，`plan.visibility === 现有 EffectiveIo 投影`，差异为 0；
  对不可表达的形状，`plan` 给出与现有逻辑一致的拒绝码；S-1 通过；
  `git grep` 断言仓库内不再存在 `schemaVersion: 4|5` 的蓝图文件。
- 反向对账：任何 binding 若没有被挂载消费，`REALM_DECLARATION_UNCONSUMED_BINDING`。

**回退**：删除新文件与日志调用，零影响。

### P1 — subprocess 类切到 plan（含 grep/glob 的 binding lane）

- `subprocess.ts` 的 profile 来自 plan；声明式归因只用于提前拒绝与事实。
- `grep`/`glob` 的受限面（PD-16 已接上）改为消费该 binding 的 lane，而不仅是成员 ceiling。
- `admission` 对 `sandbox-process` 类不再做路径判定（只做进程/网络/身份）。
- 开关：`EXEC_PLAN=subprocess`（默认关）。

- 门：A1/A2/A6/A7/A10（子进程部分）在开关打开时全绿；关闭时旧行为逐字节不变。

**回退**：关开关；或 revert 本阶段提交区间。

### P2 — 逐绑定进程面 + PTY 无 fork 臂（#855 B，最大未知）

- `install.ts` 为每个 process 类 binding 安装一个受限面；会话键加 binding 身份。
- 删除 `product-assembly.ts:1322-1353` 的窄 lane 拒绝（此时已有执行路径）。
- 启动器新增 `--pty-exec`；`terminal-pty.ts` 用 `pty-launcher` + `pty-session`。
- 代际变化由 `member-execution` 统一 remount（不只在 face 内 kill）。

- 门：A3/A4/A10/A11；并证明 `bash` 的 `cd`/`export` 在同代际内保留；
  BL-16/BL-17 的测试按“每 binding 一面”改写后全部通过。

**回退**：开关 `EXEC_PLAN=pty` 关闭；PTY 回到 ceiling-only 模式（现状）。
**停止条件**：PoC S-1 若在 P0 已失败，本阶段不启动。

### P3 — FS / Web 消费同一 plan（含 web 的逐模板 lane）

- 受限 provider 的 guard 从“自己再算一次”改为“读 plan.visibility”，并校验 digest；
  行为预期不变（等价性测试）。
- web 面按 `(template, web_fetch)` 的 lane 收窄；PD-30 的 `availableFaces.web` 已是现成口子。

- 门：现有 `team-services` 全部套件 + 等价性断言（同输入同判定）+ A13（web 窄 lane 生效）。

**回退**：provider 仍可用旧路径；plan 字段可选。

### P4 — 删除枚举与双层沙箱

- 删 `TOOL_AXES` / `locatorOf`；
- 执行器来自挂载描述；
- 移除宿主 `sandbox.confine` 在 PTY 路径上的外层包裹。

- 门：A5（静态断言：admission 内无按工具名路径表）+ A8（新挂载一个工具，不改 admission）。

**回退**：本阶段是纯删除，revert 即恢复；无数据迁移。

### P5 — 默认打开、删除旧语法路径

- 所有开关默认 `on`；删除旧路径与开关。
- 删除 v3/v4/v5 解析器与 `migration-report.ts` 的合成逻辑；仓库内不再有旧版蓝图。
- 门：全量套件 + A12（旧蓝图被拒且错误信息可操作）+ 证据目录。

**回退**：revert P5（开关、旧路径与旧解析器回来）。

### P6 — 运行时逐工具收窄（#855 D）

- 复用既有 policy revision 通道：Leader 对**实例 × 工具**的收窄持久化、可审计、可回退。
- 门：收窄后同一会话不被复用（代际变化）、事实里能看到 binding 身份与新 revision。

**回退**：关闭实例级收窄开关，回到“只能整成员收窄”。

---

## 3. 验收用例

每个用例都要有**反向对照**（在旧实现上应当失败），否则不能证明测到了变化。

| ID | 场景 | 期望 | 反向对照（旧实现） |
| --- | --- | --- | --- |
| **A1** | bash 里执行 `cat $(echo <plan 外的路径>)` | 内核拒绝，0 字节，非零退出；无命令在沙箱外执行 | 旧实现返回文件内容、退出 0 |
| **A2** | plan 允许读 A、写 B 和 C；脚本写 B、写 C、写 D | B/C 成功，D 被内核拒绝 | 旧实现只有一个写根，B 或 C 之一失败/不可表达 |
| **A3** | 会话进行中修改蓝图权限（收窄） | 下一次调用使用新 plan；旧会话不再接收命令；事实里 digest 变化 | 旧实现仅 `PTY_POLICY_STALE` 拒绝，不自动换会话 |
| **A4** | 命令执行中 kill 进程 | 事实为 `UNKNOWN`；同 `callId` 不重放；下一次调用新会话 | 旧实现可能留下无结算的 `RUNNING`（#876） |
| **A5** | 静态检查 `admission` 模块 | 不存在按工具名的路径/轴映射表 | 旧实现有 `TOOL_AXES` + `locatorOf` |
| **A6** | shell 执行 `process.programs` 之外的程序 | 内核拒绝（EXECUTE 白名单） | 旧实现无此维度 |
| **A7** | `network: deny`，后端探测报告不支持 | **拒绝启动**，不是“假装拒绝” | 旧实现可能启动后不强制 |
| **A8** | 新增一个只写挂载描述的工具 | 不改 `admission` 即可用；执行器类别正确 | 旧实现必须改 `TOOL_AXES` |
| **A9** | 面使用审计：宿主工具模块是否绕过 realm 的 face（直接用 `node:fs` / `node:child_process`） | 影子编译期逐模块列出注入与直连，违规即点名 | 旧实现无此检查；C2 的“声明≠强制”不可见 |
| **A10** | 同一成员：`bash` lane=scratch、`grep` lane=src | bash 读 src 被拒、读 scratch 成功；grep 读 src 成功、读 scratch 被拒；两者 digest 不同 | 旧实现只有一条团队级 lane，且 bash 窄 lane 被装配层拒绝 |
| **A11** | PTY 作业控制：Ctrl-C、SIGWINCH、`tcgetpgrp`、后台 `jobs`、`exit` | 中断当前命令而 shell 存活；resize 生效；`tcgetpgrp` 指向 shell 的前台作业；后台 job 可见；`exit` 后会话回收 | 旧实现无 `--pty-exec`，`tcgetpgrp` 的答案依赖 payload 是否抢前台 |
| **A12** | 用 v5 蓝图创建/加载 Team | 解析期拒绝，错误信息含版本与“按 v6 重写”；不产生半加载实例 | 旧实现接受 v5 |
| **A13** | web 面：某模板的 `web_fetch` 声明 host 白名单 | 白名单外拒绝、白名单内放行；与模板绑定 | 旧实现只有网络 allow/deny 整轴 |

补充的等价性用例（P0/P3）：

- **E1**：对现有全部 v6 蓝图，`plan` 与 `EffectiveIo` 的读/写投影完全一致。
- **E2**：同一输入下，provider guard 的判定序列与旧实现逐条一致。
- **E3**：关闭开关时，旧路径的字节级行为不变（快照对比）。
- **E4**：v6 蓝图的 `(template, tool)` 解析结果与手工期望表逐条一致（含重复、越界、未知模板）。

---

## 4. 风险账本

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 启动器在 tty 上写握手会污染终端 | 模型看到乱码 | 握手走 fd 3；`--pty-exec` 不复用 stdout |
| 宿主 backend 外层再包一层 bwrap | 双层沙箱、诊断困难、语义叠加 | realm 内提供直通 `sandbox` face（04 问题 4） |
| bwrap 不可用 | 无法隐藏子树/无法 netns | 启动器探测；不可用则拒绝需要该能力的 plan，**不降级** |
| 换会话丢 `cd`/`export` | 模型体验退化 | 只回放 cwd；给模型可见提示；权限变化本身应罕见 |
| plan 编译开销 | 装配变慢 | 按代际缓存；P0 影子编译测一次耗时并设预算 |
| 事实体积增长 | 存储与查询变慢 | digest 短格式；provider fact 采样/聚合（后续） |
| Windows/macOS 无 Landlock/bwrap | 平台不可用 | v1 只承诺 Linux；其他平台 fail-closed（04 问题 6） |
| **v6 断代**：旧蓝图与既有 Team 实例不可用 | 升级即中断 | 错误信息可操作；试用团队重建；不提供迁移（用户裁决） |
| **逐绑定进程面**：面数量与 BL-16/BL-17 冲突 | P2 无法落地 | PoC S-1 先做；失败即停并在 04 问题 9 记结论 |
| **v6 作者负担**：每个模板每个工具一条 binding | 蓝图变长、易漏 | 校验器给出“该模板缺哪些工具的 binding”清单；不为省事引入通配 |
| **PTY 无 fork 臂**：失去 exit.json | 退出码不可得 | PTY 不消费退出码；一次性子进程仍走 fork 流式臂 |

---

## 5. 明确不做

- 不做“每调用重新编译 plan”。plan 是代际工件，不是调用工件。
- 不做“执行前静态分析 shell 脚本来推读集合”。这是不可能做对的，本提案不尝试。
- 不做“批准即扩权”。批准只解除暂停，不改变 plan。
- **不做旧蓝图迁移**：v3/v4/v5 明确不支持（用户裁决 2026-12-08）。
- 不做 v6 的 `any` / `*` 通配（见 05 §2.4）。
- 不做 Windows/macOS 对等实现（v1 范围外）。
- 不改宿主源码、不 import 私有 API、不使用 patch-package。
