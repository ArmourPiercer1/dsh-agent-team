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
| `packages/domain/blueprint/src/blueprint-v6.ts` | v6 闭集（`registry` + `teamTemplate`）、§2.5 全部校验、版本戳与哈希参与字段 |
| `packages/runtime/member-io-policy/src/execution-plan.ts` | `ExecutionPlan` 类型、digest 计算、canonical 序列化 |
| `packages/runtime/member-io-policy/src/plan-compile.ts` | `compilePlan(ceiling(member), lane(member, tool), deployment) → plan \| refusal` |
| `packages/runtime/team-sandbox/src/plan-rules.ts` | plan → 启动器策略文件（读/写/执行/网络），复用 `profile.ts` 的 Landlock 编译 |
| `packages/runtime/sandbox-provider/src/backend.ts` | `SandboxBackend` 适配器接口、能力表、编译期选择（04 问题 1；`landlock` / `mount` 两个实现） |
| `packages/runtime/team-services/src/pty-session.ts` | PTY 会话状态机：键、drain、snapshot、respawn、mutex |
| `packages/runtime/team-services/src/pty-launcher.ts` | 把 plan 变成 `spawnTerminal` 的 argv 前缀（`--pty-exec` + 策略文件 + `--` + shell） |
| `packages/tools/src/permission-ask.ts` | 权限 ask 的载体：`permission_ask(permission_request{read[],write[],web}, reason, tool_call{tool_name,payload})`，in-process、无 io、仅在 `askCells(E) ≠ ∅` 时挂载；批准后由 harness 经宿主 dispatch 执行内嵌 `tool_call` 恰好一次；**不属于** 15 个 `team_*` 协调工具闭集 | 
| `docs/plans/memo/execution-plane-20261207/**` | 本文档集（含 `poc/`、`07`–`09` 三份核查） |

### 1.2 修改

| 文件 | 改动 | 为什么 |
| --- | --- | --- |
| `packages/domain/blueprint/src/index.ts` | 版本路由只认 6；v3/v4/v5 → `BLUEPRINT_VERSION_UNSUPPORTED`（P5 完成） | 断代：不再支持旧版蓝图 |
| `packages/runtime/member-io-policy/src/compile.ts` | 右因子按 `(member.templateId, toolName)` 从 `tools.<name>.io` 取；不写 = ceiling；未选中 = 不可用 | 恢复 `ToolRestriction(member, tool)` 的成员维度 |
| `packages/runtime/team-services/src/product-assembly.ts` | 按成员过滤挂载与工具清单（完整白名单）；新增“未消费选中项”对账；**P2 删除 `:1322-1353` 的进程类窄 lane 拒绝** | 拒绝的理由（没有代码路径执行）在 P2 不再成立 |
| `packages/runtime/team-services/src/install.ts` | 每个 process 类工具安装一个受限面（不再“每成员一个”） | #855 B：逐工具进程面 |
| `packages/runtime/team-services/src/terminal-pty.ts` | 头注释“ceiling IS the lane”作废；lane 来自 `tools.bash`；会话键加工具身份 | 同一成员可有多个 process 面 |
| `packages/runtime/src/plugin/vnext/admission.ts` | 删除 `TOOL_AXES` / `locatorOf`；改为读 `ExecutionPlan`；路径检查降级为提示；`ask` 改为“等结果 → 再编译”（04 问题 5） | 消除按工具名枚举的控制面；消除一次性令牌的竞态 |
| `packages/runtime/src/plugin/vnext/admission-port.mjs` | 事实里加 `planDigest` 与 `laneSource`（**两者当前全仓无实现，属本设计新增**，现状 facts 只有 `policyRevision` / `policyGeneration`）；guard 校验 digest 与代际；批准只作审计记录，不作执行凭据 | 让“代际不可复用”可执行，且批准不能被兑换 |
| `packages/runtime/src/plugin/vnext/centre-install.mjs` | 挂载描述增加 `executor`（**新增**）；plan 缓存按代际（现状按 `policyRevision`/`policyGeneration`） | 执行器类别来自挂载 |
| `packages/runtime/src/plugin/vnext/member-execution.mjs` | 代际变化时统一 dispose/remount（所有执行器一致）；remount 只换 realm/面，**不等于换会话** | 权限变更对所有执行器同时生效，语义一致 |
| `packages/runtime/src/plugin/vnext/realm-lane.mjs` | 挂载记录里带上 `executor` 与注入的 face；其它不变 | 不改替换机制，只加元数据 |
| `packages/runtime/team-services/src/subprocess.ts` | 声明式归因降级为提示；profile 来自 plan；grep/glob 的 lane 来自成员 `tools`（PD-16 的路由保留） | 消除“用预测当边界” |
| `packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py` | 新增 `--pty-exec`：不 fork，自锁后原地 `execve`，握手走 fd 3 | 终端单一所有者（poc/RESULTS.md） |
| `packages/runtime/team-sandbox/src/profile.ts` | 增加 exec 白名单与多写根输出 | plan 的字段需要内核表达 |
| `packages/domain/blueprint/src/schema.ts` | `capabilities` 块的字段集从 v6 读取路径中移除（旧常量保留给旧解析器，P5 一并删） | 04 问题 11：`capabilities.permissions` 退役 |
| `packages/domain/blueprint/src/*` | `registry.tools[].source` 由枚举改**开放字符串**（只登记说明、不参与装配与校验）；成员 `tools.<name>` 新增 `route: self\|leader`；删除 `reviewRouting.ordinaryToolApprovals.leaderExceptions[]` | S9：装配与限制只看 `constraintMethod`；S10：审批例外并入格子内 `route`（05 §2.3/§2.5.1/§2.12） |
| `packages/runtime/src/plugin/live/a5sf-governed-realm.mjs` + `packages/runtime/member-io-policy/src/compile.ts` | S4 拆分两个计数器：`instanceGeneration`（成员实例创建次数）与 overlay `generation`（权限变更次数）不再复用；一次性迁移 + 双读过渡（`legacy-generation-reuse`），过渡期后删除旧分支 | 指纹材料变化 → 已持久化版本号与缓存键失效一次；见 05 §2.13、07 G7 |
| `docs/trial/*.yaml`、`tests/**` 夹具 | 全部改写为 v6（`registry` + `teamTemplate`）；删除 v5 文件 | 断代后没有双份 |

### 1.3 删除

| 删除项 | 时机 | 替代 |
| --- | --- | --- |
| `TOOL_AXES`（`admission.ts`） | P4 | 挂载描述里的 `executor` 字段 |
| `locatorOf` 的按工具名参数键表 | P4 | plan 的可见性 + provider/沙箱的真实目标 |
| PTY 路径上的宿主 `sandbox.confine` 双层包裹 | P4 | 启动器单层（见 04 问题 4） |
| `narrowSandboxPolicy` 的单写根逻辑 | P2 | plan → 启动器策略 |
| v3/v4/v5 解析路径 | P5 | v6（无迁移） |
| `capabilities` 块（`teamTools`/`builtinToolDeny`/`permissions`） | P5 | `registry` + 成员 `tools`/`skills`/`mcps` |
| `memberIoCeilings` 旁表 | P0（并入成员 `ioCeiling`） | 成员自带的必填 `ioCeiling` |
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
- 新增 `blueprint-v6.ts`（`registry` + `teamTemplate`）与版本路由（v6 优先；
  仓库内蓝图与夹具**全部改写为 v6**，不再有 v4/v5 消费者；旧解析器保留到 P5 删除）。
- **S9**：`registry.tools[].source` 改为开放字符串（只登记、不参与装配与校验）；
  新增 `constraintMethod` → 装配方式的映射校验（`fs`→换 provider、`subprocess`→一次性沙箱子进程、
  `pty`→持久沙箱终端、`none`→宿主原路径、装置不接管），并让影子编译对 `none` 工具
  **不产 plan 条目**、事实记 `governed: false`。
- **S10**：新增成员 `tools.<name>.route: self|leader` 字段与判定顺序
  （`authorization: deny` → `route: leader` → `authorization: ask` → 编译 → 执行）；
  删除 `reviewRouting.ordinaryToolApprovals.leaderExceptions[]`；同格 `deny`+`route: leader`
  在解析期报 `_ROUTE_CONFLICTS_DENY`。
- **S13**：`requirements` 只保留一套结构化词汇 `{requirementId, type, subjects, complete}`
  （六类 `type`）；`{domain, name, optional}` 与 `teamRequirements` 这个名字一并删除，
  兼容性探针只读 `requirements[]`。
- `memberIoCeilings` 并入成员 `ioCeiling`；`capabilities` 不再是 v6 的读取路径。
- 对每次装配，**额外**编译一份 plan 并写日志；不消费它。
- **PoC S-1**（05 §6「PoC S-1 判据」）：同一成员两个受限进程面、互不越界；失败即停，P2 不启动。
- 门：对仓库中全部 v6 蓝图，`plan.visibility === 现有 EffectiveIo 投影`，差异为 0；
  对不可表达的形状，`plan` 给出与现有逻辑一致的拒绝码；S-1 通过；
  `git grep` 断言仓库内不再存在 `schemaVersion: 4|5` 的蓝图文件；
  `git grep` 断言 v6 读取路径里不存在 `capabilities.permissions`。
- 反向对账：任何被选中却没有挂载消费方的工具，`REALM_DECLARATION_UNCONSUMED_TOOL`。
- **等价性对账**（v6 的完整白名单是一次静默收窄机会）：对每个现有模板，
  逐一对比“旧 `teamTools` + 宿主默认 − `builtinToolDeny`”与“v6 选中的工具名集合”，
  差异必须为空，否则逐条写进迁移说明——否则一次语法升级会悄悄削掉成员的能力。

**回退**：删除新文件与日志调用，零影响。

### P1 — subprocess 类切到 plan（含 grep/glob 的 binding lane）

- `subprocess.ts` 的 profile 来自 plan；声明式归因只用于提前拒绝与事实。
- `grep`/`glob` 的受限面（PD-16 已接上）改为消费该成员 `tools.grep/glob` 的 lane，而不仅是成员 ceiling。
- `admission` 对 `sandbox-process` 类不再做路径判定（只做进程/网络/身份）。
- 开关：`EXEC_PLAN=subprocess`（默认关）。

- 门：A1/A2/A6/A7/A10（子进程部分）在开关打开时全绿；关闭时旧行为逐字节不变；
  A15（registry 引用对账）通过。

**回退**：关开关；或 revert 本阶段提交区间。

### P2 — 逐绑定进程面 + PTY 无 fork 臂（#855 B，最大未知）

- `install.ts` 为每个 process 类工具安装一个受限面；会话键加工具身份。
- 删除 `product-assembly.ts:1322-1353` 的窄 lane 拒绝（此时已有执行路径）。
- 启动器新增 `--pty-exec`；`terminal-pty.ts` 用 `pty-launcher` + `pty-session`。
- 后端适配器落地：`landlock` 为默认；`mount` 只用于 `hideSubtree` 且拒绝 PTY（04 问题 1）。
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

- 复用既有耐久 overlay 通道（**不是** a5sf 的 `policyRevision`）：Leader 对**实例 × 工具**的
  收窄追加一条 overlay 快照（`generation + 1`），持久化、可审计、可回退（07 §1 L6）。
- 门：`generation` 前推后受管 binding 被 `revise`、旧 grant 的消费被拒；
  **不换会话**（不存在会话替换实现）；事实里能看到 binding 身份与 `authorityGeneration`。
- 门（缺口，07 G1/G2）：**已裁决 S1 = B，本轮接通**。所以 P6 必须同时做三件事，缺一件就等于没接通：
  ① 生产读取器把 `decisions` 读成**三态**（今天只表达 deny）；② **由 `E` 编译 plan**（放宽后的 effect 必须真的进计划）；
  ③ 把运行时覆盖 `R` 纳入 revision 材料（`policyRevision` 只在下次挂载重算，两个通道不能混）。
  工作量约 2–3 周，放在开关后；开关关闭时的行为 = 今天的行为（只收窄），文档必须写明当前处于哪一边。
- **S4 拆计数器（本轮）**：`instanceGeneration`（成员实例第几次创建）与 overlay `generation`
  （权限被改过几次）**分属两个数**，不再复用。落地含三件：① `a5sf-governed-realm.mjs` 的
  `governedAuthorityReference` 不再把 overlay generation 填进 `instanceGeneration`；
  ② `compile.ts` 的 `policyRevision` 材料改用成员实例代际；③ **一次性迁移 + 双读过渡**——
  新字段缺失时按旧语义解释并标记 `legacy-generation-reuse`，过渡期结束后删除旧分支。
  代价：指纹材料变化，已持久化版本号与缓存键失效一次（05 §2.13、07 G7）。

**回退**：关闭实例级收窄开关，回到“只能整成员收窄”。

---

## 3. 验收用例

每个用例都要有**反向对照**（在旧实现上应当失败），否则不能证明测到了变化。

| ID | 场景 | 期望 | 反向对照（旧实现） |
| --- | --- | --- | --- |
| **A1** | bash 里执行 `cat $(echo <plan 外的路径>)` | 内核拒绝，0 字节，非零退出；无命令在沙箱外执行 | 旧实现返回文件内容、退出 0 |
| **A2** | plan 允许读 A、写 B 和 C；脚本写 B、写 C、写 D | B/C 成功，D 被内核拒绝 | 旧实现只有一个写根，B 或 C 之一失败/不可表达 |
| **A3** | 运行中 leader 收窄某成员权限 | 下一次调用：overlay 以新 `generation` 生效、受管 binding 被 `revise`、旧 grant 被拒；**不产生新 plan 文件、不换会话**（现状无会话替换实现） | 旧实现仅 `PTY_POLICY_STALE` 拒绝，权限收窄不落到下一次调用 |
| **A4** | 命令执行中 kill 进程 | 事实为 `UNKNOWN`；同 `callId` 不重放；下一次调用由执行器决定是否复用会话（权限变更**不是**换会话的理由） | 旧实现可能留下无结算的 `RUNNING`（#876） |
| **A5** | 静态检查 `admission` 模块 | 不存在按工具名的路径/轴映射表 | 旧实现有 `TOOL_AXES` + `locatorOf` |
| **A6** | shell 执行 `process.programs` 之外的程序 | 内核拒绝（EXECUTE 白名单） | 旧实现无此维度 |
| **A7** | `network: deny`，后端探测报告不支持 | **拒绝启动**，不是“假装拒绝” | 旧实现可能启动后不强制 |
| **A8** | 新增一个只写挂载描述的工具 | 不改 `admission` 即可用；执行器类别正确 | 旧实现必须改 `TOOL_AXES` |
| **A9** | 面使用审计：宿主工具模块是否绕过 realm 的 face（直接用 `node:fs` / `node:child_process`） | 影子编译期逐模块列出注入与直连，违规即点名 | 旧实现无此检查；C2 的“声明≠强制”不可见 |
| **A10** | 同一成员：`bash` lane=scratch、`grep` lane=src | bash 读 src 被拒、读 scratch 成功；grep 读 src 成功、读 scratch 被拒；两者 digest 不同 | 旧实现只有一条团队级 lane，且 bash 窄 lane 被装配层拒绝 |
| **A11** | PTY 作业控制：Ctrl-C、SIGWINCH、`tcgetpgrp`、后台 `jobs`、`exit` | 中断当前命令而 shell 存活；resize 生效；`tcgetpgrp` 指向 shell 的前台作业；后台 job 可见；`exit` 后会话回收 | 旧实现无 `--pty-exec`，`tcgetpgrp` 的答案依赖 payload 是否抢前台 |
| **A12** | 用 v5 蓝图创建/加载 Team | 解析期拒绝，错误信息含版本与“按 v6 重写”；不产生半加载实例 | 旧实现接受 v5 |
| **A13** | web 面：某成员的 `web_fetch` 声明 host 白名单 | 白名单外拒绝、白名单内放行；与成员绑定 | 旧实现只有网络 allow/deny 整轴 |
| **A14** | 在非 Linux 平台编译 plan | `SANDBOX_PLATFORM_UNSUPPORTED`，不产生 plan、不退化执行 | 旧实现按是否有 Landlock 决定，可能退化成“无读轴” |
| **A15** | 成员 `tools:` 写了 registry 里没有的名字；以及写了但装配不消费 | 前者解析期 `BLUEPRINT_UNKNOWN_REGISTRY_REF`；后者装配期 `REALM_DECLARATION_UNCONSUMED_TOOL`，两者都不静默 | 旧实现信任 `capabilities.permissions` 的固定枚举，越界即拒、无法表达新工具 |
| **A16** | `permission_ask` 等待期间收窄蓝图 | 批准后执行的是**收窄后**的 plan（`planDigest`、`stateDigestAtExecute` 变化），不需要重新批准，也没有可复用的令牌；内嵌 payload **恰好执行 1 次**；事实里记录批准人与两个 digest | 旧实现可能持有一份“批准时的 plan”，收窄在批准之后被绕过 |
| **A16b** | `permission_ask` 等待期间，收窄**正好触及**申报范围的**实际目标** | 批准后按收窄后的策略合成：该目标落回 deny → 整次调用被拒 `POLICY_ASK_WITHDRAWN`（不是“按旧范围跑”），**零执行**、`innerCallId` 不出现，事实记录收窄发生；不重问 | 旧实现持“批准时的 plan”，收窄被绕过 |
| **A17** | 一个需要 `hideSubtree` 的 PTY plan | 编译期 `SANDBOX_BACKEND_UNAVAILABLE`（`mount` 后端 `ptySafe: false`），提示拆兄弟目录或改用一次性子进程 | 旧实现会选 bwrap，payload 不是会话首进程，作业控制押在 payload 身上 |
| **A18** | 有效策略里某路径是 ask 区，调用**没有**用 `permission_ask` 包裹 | `POLICY_ASK_REQUIRED`；零执行、零面板；**不自动转审批、不自动走 allow** | 旧实现把 ask 当 allow 编译，静默放行 |
| **A19** | 用 `permission_ask` 包裹，但申报范围包含 allow 区或 deny 区（越界） | `ASK_SCOPE_NOT_ASKABLE`；零交互、零执行，不裁剪范围后照跑 | 旧实现无范围申报，无法表达越界 |
| **A20** | 包裹 `authorization: ask` 的目标工具，且申报范围落在 ask 区 | 合并为**一次**交互：1 条 ControlRequest、1 条 ControlDecision、1 条面板；内层**恰好执行 1 次**；不出现连续两次询问 | 旧实现只有单一 ask，无法区分两层 |
| **A21** | 内核拒绝后，模型扩大申报范围重试 | 重试是一次**新的** `permission_ask` 调用（新 `carrierCallId`、新 `requestDigest`、重新审批）；同一 `innerCallId` 不得自动放宽（`PLAN_DENIED_AT_KERNEL` 不可重放），事实里两次调用可区分 | 旧实现存在“拒绝后升级”路径，会把一次调用变成两次而对外不可见 |
| **A22** | worker 的某工具格声明 `route: leader`，该成员发起调用 | 调用在 guard pre-execute 被截走，转成携带完整 payload 的处理请求交给 Leader；Leader 用自己的有效计划代执行成功；事实记 `executedBy: leader`、`onBehalfOf`、`payloadDigest`；成员执行面零调用 | 旧实现没有 `route`，成员自己执行，事实无 `executedBy` |
| **A23** | 同一格同时写 `authorization: deny` 与 `route: leader` | 解析期拒绝 `_ROUTE_CONFLICTS_DENY`（不猜作者意图，不按“deny 优先”静默吞掉 route） | 旧实现没有 `route` 字段，无从表达这一矛盾，自然不会报错 |
| **A24** | 作者给 `bash` 填 `constraintMethod: none`（逃生舱）后调用 `bash` | 按宿主原路径直接执行；**无 lane 事实、不进沙箱、不产生 IO 事实**；事实记 `governed: false`（调用发生 + 未受管） | 旧实现仍按工具名走准入层预测（`TOOL_AXES`/`locatorOf`），产生“看起来被管”的判定 |
| **A25** | `constraintMethod: none` 的工具出现在 `io`，或出现在 `permissionMutationEnvelope` 规则里 | 解析期拒绝：前者 `_UNENFORCEABLE_LANE`，后者 `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE`（`none` 无可变更位置，写出来就是无法兑现的声明） | 旧实现没有 `constraintMethod`，工具仍可能被写进 lane/信封并被当作可执行约束 |
| **A26** | S4：改一次某成员权限；随后重建该成员实例 | 改权限：overlay `generation` +1，`instanceGeneration` **不变**；重建成员：`instanceGeneration` +1，overlay `generation` 不动。两个数正交 | 旧实现把 overlay generation 填进 `instanceGeneration`，两者同步涨（`a5sf-governed-realm.mjs:126-146` 现状） |
| **A27** | `policyState.set` 切换请求携带 `cells` | 明确拒绝，**不是静默忽略**：切换接口只收状态名，格子内容只能来自蓝图 `policyStates[*].cells`（05 §2.8）；请求中的格子零写入、零生效 | 旧实现把 client 给的 `cells` 直接送进 `switchPolicyState`，调用方可写入任意格子；v6 新码 `_POLICY_STATE_CELLS_FROM_RUNTIME` |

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
| bwrap 不可用 | 无法隐藏子树 | 启动器只对 `hideSubtree` 依赖它；不可用则拒绝该 plan，**不降级**（禁网不依赖 bwrap，见 02 §3.2） |
| 换会话丢 `cd`/`export` | 模型体验退化 | 只回放 cwd；给模型可见提示；权限变化本身应罕见 |
| plan 编译开销 | 装配变慢 | 按代际缓存；P0 影子编译测一次耗时并设预算 |
| 事实体积增长 | 存储与查询变慢 | digest 短格式；provider fact 采样/聚合（后续） |
| Windows/macOS 无 Landlock/bwrap | 平台不可用 | v1 只承诺 Linux；其他平台 fail-closed（04 问题 6） |
| **v6 断代**：旧蓝图与既有 Team 实例不可用 | 升级即中断 | 错误信息可操作；试用团队重建；不提供迁移（用户裁决） |
| **逐绑定进程面**：面数量与 BL-16/BL-17 冲突 | P2 无法落地 | PoC S-1 先做；失败即停并在 04 问题 9 记结论 |
| **v6 作者负担**：成员的工具是完整白名单 | 忘写即没有（fail-closed，但“变啰嗦”） | P0 做新旧工具集合的等价性对账；校验器给出“registry 里有、该成员没选”的清单；不为省事引入通配 |
| **PTY 无 fork 臂**：失去 exit.json | 退出码不可得 | PTY 不消费退出码；一次性子进程仍走 fork 流式臂 |
| **S9 `none` 逃生舱**：作者给 `bash` 等填 `none` 等于明确放弃管制 | 该工具的调用不受 lane 约束、不进沙箱、无 IO 事实 | 只能靠**作者文档**写明后果与**审计**（事实记 `governed: false`）兜底；监控“声明了 `none` 的进程类工具”清单，评审时逐条确认 |
| **S10 `route: leader` 是提权式路由**：代执行使用 Leader 自己的有效计划，成员 lane 不参与 | 成员的收窄被执行面绕过；运行期改路由等于改权限 | 只在蓝图里声明、**运行期不可改**（改了就是新团队）；事实强制记 `executedBy`/`onBehalfOf`/`payloadDigest`，审计逐条可查 |

---

## 5. 明确不做

- 不做“每调用重新编译 plan”。plan 是代际工件，不是调用工件。
- 不做“执行前静态分析 shell 脚本来推读集合”。这是不可能做对的，本提案不尝试。
- 不做“批准即扩权”：批准**不改变有效策略**（ceiling、lane、overlay 都不变）。
  但接受“调用级 plan”：`allowCells(E) ∪ (声明范围 ∩ askCells(E))`，否则 ask 区不可执行（08 §10 C4/C5）。
  两者是同一次调用的两个对象，不混称。
- **不做旧蓝图迁移**：v3/v4/v5 明确不支持（用户裁决 2026-12-08）。
- 不做 v6 的 `any` / `*` 通配（见 05 §2.15）。
- 不做 MCP 的范围强制：选中 MCP = 信任该服务，只做声明与审计（05 §2.5.4）。
- 不做 Windows/macOS 对等实现（v1 范围外）。
- 不改宿主源码、不 import 私有 API、不使用 patch-package。
