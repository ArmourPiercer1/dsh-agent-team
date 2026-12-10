# 05 — 交付与验收

> **日期**：2026-12-10 ｜ **状态**：设计提案，尚未生效 ｜ **权威**：本篇是提案正文，不是当前权威。生效条件、与现行设计的逐项保留/替换清单见 [`00-INDEX.md`](./00-INDEX.md) §1–§2。

本篇只回答工程落地：先做哪一步、每步改哪些文件、每步的验收用例是什么、什么情况下必须停下来。
语法、执行器、判定算法分别由 [`01-BLUEPRINT-V6.md`](./01-BLUEPRINT-V6.md)、
[`02-EXECUTION-PLANE.md`](./02-EXECUTION-PLANE.md)、[`03-POLICY-AND-PERMISSION.md`](./03-POLICY-AND-PERMISSION.md) 定义，
本篇不重新定义，只引用。ask 的交互形状见 [`04-ASK-AND-APPROVAL.md`](./04-ASK-AND-APPROVAL.md)。

## 1. 这一篇管什么 / 不管什么

**管**：P0–P6 的阶段切分与文件差异；每阶段的门（验收用例 + 既有套件）；安全姿态变化；
回退动作；A1–A48（含 A16b）验收表与等价性用例；测试运行环境；持久化迁移；stop 条件；
交付顺序与工作量；能力到阶段的映射。

**不管**：字段闭集与错误码（`01`）；五类执行器与时序（`02`）；有效策略合成与权限层级（`03`）；
ask 面板与批准执行（`04`）。本篇与它们冲突时，以编号小的文档为准，并把冲突作为缺陷上报。
本篇的每一条"应当"都是验收判据，不是背景说明。

## 2. 总原则

1. **每阶段一个可合并的提交区间，独立回退。** 任何阶段都不允许出现"新旧两套同时当边界"：
   要么旧路径仍是唯一边界、新路径只影子记录；要么新路径已是唯一边界、旧路径已删或已在开关后关闭。
2. **每阶段必须显式写明"安全姿态是否变化"。** 标"是"的阶段不得与标"否"的阶段放进同一个提交区间；
   "否"的阶段不允许夹带任何新增强制面。
3. **影子优先，开关默认关。** 先并行编译、并行记录、不消费结果；证明与旧投影一致（或差异可归类）后，
   再切换消费。切换一律用 `EXEC_PLAN` 开关，默认 `off`，P5 才允许把默认值打开并删除开关分支。
4. **门 = 验收用例 + 既有测试，两者缺一不合并。** 既有测试被 skip、被改写断言、被删除，
   一律按门未过处理。P0–P4 期间 v3/v4/v5 的解析路径与其测试保持全绿，它们的作用是证明断代没有提前发生。
5. **反向对照先行。** 每条验收用例先绑定一个未改实现的提交跑一遍并确认失败，才允许进表；
   没有这条记录的用例不计入门。纯语法用例（A23、A25、A28、A30、A32、A33、A34）的判别力来自
   "同一输入在未改实现上被**接受**且行为不同"，不是"在未改实现上也被解析拒绝"；反向对照列写的就是这条。
6. **平台只承诺 Linux。** 任何"在别的平台上退化执行"都按失败处理，不按兼容处理。

**开关关闭不变性**（E3，不作为阶段用例，每个阶段必跑一次）：`EXEC_PLAN` 关闭时，
该阶段触及的旧路径必须字节级不变。E3 的阶段归属写在本节，验收表不再重复列出。

## 3. 运行环境（测试怎么跑）

整套验收只在一套隔离的测试运行时里跑，**不触碰稳定开发实例**（:3080 及其 `DSH_HOME`）。

| 项 | 约束 |
| --- | --- |
| 测试 DSH 源码 | `tests/deepseek-harness-test-use`（pristine upstream，只读；自身 git 仓，porcelain 必须为空） |
| 版本与路径 | 唯一来源 = `tests/paths.mjs`（`DSH_BASELINE_VERSION`、`TEST_USE_BASELINE_SHA`、`CLIENT_COMMIT_HASH`）；本篇与其它篇都不复制版本号与 SHA |
| `DSH_HOME` | 必须在工作区内，一律放 `tests/homes/<world>`；命名与清理协议见 `docs/TEST_METHODS.md` §7 |
| 端口 | `3180` 族；起任何后台实例前先确认不占用 `3080` 族 |
| 平台 | 只跑 Linux；非 Linux 只用于 A14 的编译期拒绝，不给退化执行留路径 |
| 证据 | 运行命令、退出码、内核可观测输出写进 `docs/plans/memo/execution-plane-20261207/poc/s1/` 或 `tests/kits/<kit>/`，路径进提交信息 |

P2 的内核面实测（Landlock 拒绝、PTY 作业控制、fd 3 握手）必须在这套环境里跑；
反向对照用"绑定未改实现提交 + 同一套 `DSH_HOME` 与端口族"跑第二遍，两次 log 一起入证据。
用 :3080 或 `/tmp` 下的 home 跑出来的内核面结论一律不计入验收。

## 4. 阶段表

每阶段固定六项：**目标** / **改哪些文件** / **门** / **安全姿态是否变化** / **回退方式** / **前置条件**。

### 4.1 开关台账

阶段门与回退都以开关为判据，因此开关的引入、消费、删除各有明确归属。

| 开关 | 引入阶段 | 打开后消费什么（"消费影子计划"的那一步） | 关闭时 | 删除阶段 |
| --- | --- | --- | --- | --- |
| `EXEC_PLAN=subprocess` | P1 | `subprocess.ts` 的沙箱 profile 从旧投影切到 `plan`（P0 编译的影子计划第一次被消费） | 旧投影仍是唯一边界 | P5 |
| `EXEC_PLAN=pty` | P2 | `terminal-pty.ts` 的 lane、启动 argv 与面选择从 `plan` 与挂载描述取 | PTY 回到 ceiling-only | P5 |
| `EXEC_PLAN=provider` | P3 | `fs.ts` / `web.ts` 的 guard 从"自己再算一次"切到读 `plan.visibility` | provider 走旧判定 | P5 |
| `EXEC_PLAN=merged-decisions` | P6 | pre-execute 从 deny-only 入口切到读 `decisions` 三态 | 回到只收窄（deny-only） | P5 |

删除动作统一在 P5：删开关文件、删各消费点的分支、断言 `packages/` 内不再有 `EXEC_PLAN`。

### 4.2 S-1 可行性判定（P0 门的判据）

S-1 只判定拓扑与内核面这两件事能不能成立，用一次性探针（`poc/s1/probe-*.mjs`）跑，
不要求 P2 的文件存在；探针的通过/失败形态就是 P2 要实现的形状。**S-1 只在本节通过一次。**

**通过条件（P0 门要求全部勾上，每条附运行命令与输出片段）**

- [ ] 每个 process 类工具绑定各自获得独立 face：各自的 isolate 分支、各自注册一个 `terminals`。
- [ ] 同一条 ctx 链上没有出现第二个 `terminals`（兄弟分支各一个不算）。
- [ ] `bash` lane = scratch、`grep` lane = src：bash 读 scratch 成功、读 src 被拒；grep 读 src 成功、读 scratch 被拒。
- [ ] 两个面的 digest 不同，且会话/域注册表按 `(team, memberInstanceId, toolBindingIdentity)` 分键。
- [ ] 越界拒绝发生在内核层（0 字节、非零退出、无沙箱外执行），不是 argv 归因的提前拒绝。
- [ ] 反向对照：在未改实现的 ceiling-only 面上，bash 读 src 成功，该断言必须判失败。
- [ ] 面数量可被装配期断言，且不因面数量导致配额或启动失败。

**失败条件（任一条成立即停）**

- [ ] 同一 ctx 链上必须出现第二个 `terminals` 才能实现。
- [ ] 需要新增 isolate 原语、新路由或新注册表才能实现。
- [ ] 越界只能靠 argv 归因，内核不拒绝。
- [ ] 面数量导致装配失败，且没有可解释的上限。
- [ ] 上述任一反向对照在未改实现上通过（说明用例没测到变化）。
- [ ] 必须关闭或跳过既有安全测试才能让形状成立。

### P0 — 工件、v6 语法、影子编译（零行为变更）

**目标**：v6 语法与校验落地：闭集、`requirements` 合并为一套、`registry.tools[].source` 开放、
`constraintMethod` 与执行器的**相容性校验**（执行器类别仍来自挂载描述）、`route` 两个值与判定顺序、
`policyStates[*].cells` 进蓝图；v6 只有 `ioCeiling` 一个上界写法，v5 的 `memberIoCeilings`
不读、不转换（该家族在 `blueprint-v4.ts:87`，随 P5 删除）；对每次装配额外编译一份计划并记录、不消费；
按 4.2 完成 S-1 可行性判定。

**改哪些文件**

| 路径 | 改什么 | 为什么 |
| --- | --- | --- |
| `packages/domain/blueprint/src/blueprint-v6.ts`（新建） | v6 顶层闭集、`registry`/`teamTemplate`、全部校验、版本戳、digest | 语法只有一个入口，校验与语料同源 |
| `packages/domain/blueprint/src/index.ts` | 版本路由优先识别 6，走新路径；v3/v4/v5 仍走各自旧解析器（P5 删除） | 新增 v6 路径，不提前断代 |
| `packages/domain/blueprint/src/schema.ts` | v6 读取路径移除 `capabilities`；`requirements` 只留 `{requirementId,type,subjects,complete}`；`registry.tools` 改四字段；不识别 v5 的 `memberIoCeilings` | 一个事实只有一个写法 |
| `packages/domain/blueprint/src/validate.ts` | `route` 与 `authorization: deny` 冲突、`constraintMethod: none` 的不可强制声明、`policyStates[*].cells` 只准 `locked`/`{kind: deny}`、`source` 开放字符串、locator 禁通配与禁逃逸 | 死声明在解析期拒绝，不留给运行期猜 |
| `packages/domain/blueprint/src/hash.ts` | 版本戳与 v6 新字段参与哈希，`blueprintDigest` 只对语义字段取值 | digest 必须覆盖所有影响判定的字段 |
| `packages/runtime/member-io-policy/src/execution-plan.ts`（新建） | `ExecutionPlan` 类型、canonical 序列化、digest 计算 | 执行面只认一个工件 |
| `packages/runtime/member-io-policy/src/plan-compile.ts`（新建） | `compilePlan(E, deployment, runtimeState)`，`E = C ∩ L`；不可表达时返回 typed refusal | 编译是纯函数，可影子运行；全仓只有一个签名 |
| `packages/runtime/member-io-policy/src/compile.ts` | 右因子按 `(templateId, toolName)` 取 `tools.<name>.io`；不写 = ceiling；未选中 = 不可用；`visibility` 与 `askCells` 分列 | 恢复成员 × 工具的 lane 维度 |
| `packages/runtime/team-services/src/product-assembly.ts` | 装配完成后调用影子编译、写结构化日志；新增"选中但无消费方"对账 | 让声明与实际的差异可见，不改变执行 |
| `packages/runtime/src/plugin/s6-remote.ts` | 档位切换只收状态名；请求携带 `cells` 时拒绝 | 格子只能来自蓝图 |
| `packages/domain/blueprint/testdata/fixtures-v6.ts`（新建） | 新增 v6 夹具集；`fixtures.ts` 的 v3 夹具原地保留 | 两代夹具并存，删除归 P5 |
| `docs/trial/trial-team.v5.yaml` | 改写为 v6 并改名 `trial-team.v6.yaml`（v5 文件删除） | 试用蓝图跟随唯一语法 |
| `docs/plans/memo/execution-plane-20261207/poc/s1/` | 核对并补齐 S-1 证据与运行命令（已有两份 probe 与两份 log） | 判定必须可复现 |

**门**

- E1：对仓库内全部 v6 蓝图，影子 `plan.visibility` 与既有 `EffectiveIo` 投影差异为 0；
  不可表达的形状给出与既有逻辑一致的拒绝码。
- E4：v6 的 `(template, tool)` 解析结果与手工期望表逐条一致（含重复、越界、未知模板、`route` 两个值被接受）。
- A9、A14、A15、A23、A25、A27、A28、A29、A30、A31、A32、A33、A34、A47 全绿。
- 静态断言：`docs/trial/`、`packages/**/testdata/`、`tests/**`（排除 `tests/deepseek-harness-test-use/`）
  内不存在 `schemaVersion: 4|5`；`schemaVersion: 3` 在 P0 允许存在（P5 起才禁止）；v6 读取路径内不存在 `capabilities.permissions`。
- 新旧工具集合对账：对每个现有模板，"旧 `teamTools` + 宿主默认 − `builtinToolDeny`"与"v6 选中集合"
  差异为空；不为空的每条写进迁移说明，否则门不过。
- S-1 通过条件全勾、失败条件无一成立（清单见 4.2）。
- 既有套件全绿：`packages/domain/test/t2-blueprint-*.test.ts`（v3 解析路径不变）、
  `packages/domain/test/a5sf-v4-member-ceiling-projection.test.ts`、`packages/runtime/test/a5p2-admission-kernel.test.ts`。

**安全姿态是否变化**：否。只新增影子编译与解析，不消费计划，不新增隔离面。

**回退方式**：删除新文件、删除 `product-assembly.ts` 的影子调用与日志，零影响；旧语法与旧路径原样保留。

**前置条件**：无。P0 是其余全部阶段的前置。

### P1 — subprocess 类切到 plan（含 grep/glob 的逐工具 lane）

**目标**：一次性子进程类工具的沙箱策略来自 `plan`，`grep`/`glob` 的受限面消费该成员
`tools.grep`/`tools.glob` 的 lane，而不仅是成员 ceiling；声明式归因降级为提示。
本阶段同时引入 `EXEC_PLAN` 开关与它的第一个消费点（见 4.1）。

**改哪些文件**

| 路径 | 改什么 | 为什么 |
| --- | --- | --- |
| `packages/runtime/team-services/src/exec-plan-switch.ts`（新建） | 引入 `EXEC_PLAN` 读取点与默认值 `off`；只暴露一个 `enabled(plane)` 判定 | P1–P5 的全部门与回退都要有判据，判据必须先存在 |
| `packages/runtime/team-services/src/subprocess.ts` | 沙箱 profile 来自 `plan`（开关打开时）；argv 归因只用于提前拒绝与写事实 | 边界是沙箱，不是对命令的预测 |
| `packages/runtime/team-services/src/install.ts` | `grep`/`glob` 的 fs 类面按绑定的 lane 安装（process 面归 P2） | 同一成员的不同工具可以有互不包含的 lane |
| `packages/runtime/team-services/src/mount.ts` | 核对：`ToolBindingRealmSpec` 已携带 `identity`/`toolBindingIdentity`/`effective`（`:988`）；本阶段不改，面键粒度下沉归 P2 的 `install.ts` | 避免把已完成事项当实现任务 |
| `packages/runtime/src/plugin/vnext/admission.ts` | `sandbox-process` 类不再做路径判定，只判进程/网络/身份 | 准入不预测路径 |
| `packages/runtime/test/exec-plan-switch.test.ts`（新建） | 断言默认 `off`；打开后 `subprocess.ts` 读到 plan；关闭时走旧投影 | 开关不能只有默认值没人测 |

**门**：A1、A2（两阶段各跑一遍：本阶段跑子进程面）、A6、A7（子进程面）在 `EXEC_PLAN=subprocess`
打开时全绿；开关关闭时旧行为逐字节不变（E3 不变性）；既有
`packages/runtime/test/a5sf-confined-subprocess.test.ts`、`packages/runtime/test/tool-deny-admission.test.mjs` 全绿。

**安全姿态是否变化**：否。grep/glob 的读轴已由既有受限面强制，本阶段只是让它消费 binding lane。

**回退方式**：关闭 `EXEC_PLAN=subprocess`；或 revert 本阶段提交区间。

**前置条件**：P0 已关闭（S-1 全绿；影子计划已可编译、尚未被消费）。

### P2 — 逐绑定进程面 + PTY 无 fork 臂 + ask 重编译

**目标**：每个 process 类工具获得自己的受限面；PTY 用不 fork 的启动臂，shell 就是会话首进程；
后端适配器落地；代际变化统一 remount；`permission_ask` 携带完整 payload，批准后按当前策略重编译再执行；
`route: leader` 按同步转交执行（同一轮内由 Leader 用自己的计划执行，走同一条派发，结果回给成员）。

**改哪些文件**

| 路径 | 改什么 | 为什么 |
| --- | --- | --- |
| `packages/runtime/team-services/src/install.ts` | 每个 process 类工具安装一个受限面，面键带工具身份；从成员级的 `member-subprocess:`、`member-web:`、`member-terminals:` 下沉到 `binding-subprocess:`、`binding-terminals:`（fs 轴已有 `binding:<key>`） | 面数 = 该成员 process 类工具数 |
| `packages/runtime/team-services/src/product-assembly.ts` | 删除窄 lane 的装配期拒绝 | 此时已有执行路径执行它 |
| `packages/runtime/team-services/src/terminal-pty.ts` | lane 来自 `tools.bash`；会话键加工具身份；读 `EXEC_PLAN=pty` | 同一成员可有多个 process 面 |
| `packages/runtime/team-services/src/pty-session.ts`（新建） | 会话状态机：键、drain、snapshot、respawn、互斥 | 单一所有者与在途结算需要显式状态 |
| `packages/runtime/team-services/src/pty-launcher.ts`（新建） | `plan` → `spawnTerminal` 的 argv 前缀 | 启动参数只有一处生成 |
| `packages/runtime/sandbox-provider/backend.ts`（新建） | 后端适配器接口、能力表、编译期选择 | 后端能力必须可判定，不能靠探测猜 |
| `packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py` | 新增 `--pty-exec`：自锁后原地 `execve`，握手走 fd 3 | 终端单一所有者 |
| `packages/runtime/team-sandbox/src/profile.ts` | 增加 exec 白名单与多写根输出 | 计划的字段需要内核表达 |
| `packages/runtime/src/plugin/vnext/admission.ts` | ask 改为"等结果 → 按当前有效策略重编译"；不持有批准时的计划；`route: leader` 的同步转交入口 | 批准不是执行凭据；代执行不是新工具 |
| `packages/runtime/src/plugin/vnext/admission-port.mjs` | 事实增加 `planDigest`、`laneSource`；guard 校验 digest 与代际 | 代际不可复用 |
| `packages/runtime/src/plugin/vnext/centre-install.mjs` | 挂载描述增加 `executor`；plan 缓存按成员实例代际 | 执行器来自挂载，不来自工具名 |
| `packages/runtime/src/plugin/vnext/member-execution.mjs` | 代际变化统一 dispose/remount | 所有执行器同时生效 |
| `packages/runtime/src/plugin/vnext/realm-lane.mjs` | 挂载记录带上 `executor` 与注入的 face（`controlledToolNames` 的迁移归 P4） | 只加元数据，不改替换机制 |
| `packages/tools/src/permission-ask.ts`（新建） | `permission_ask(permission_request, reason, tool_call)`，`in-process`、无 io，仅在 ask 区非空时挂载 | 权限申报与目标调用同一次调用 |
| `packages/runtime/src/plugin/vnext/role-routing.mjs`（新建） | `route: leader` 的同步转交：同一轮内把带完整 payload 的请求交给 Leader，用 Leader 自己的计划走同一条派发，结果回给成员 | 转交不新建工具、不新建队列 |
| `packages/runtime/test/vnext-admission.test.mjs` | 把 ADM-134 改写为"窄 lane 被接受、路由到该绑定自己的面、越界由内核拒绝" | 断言行为，不禁止面 |
| `packages/runtime/test/a5sf-bl16-grep-realm.test.ts` | 按"每 binding 一面"改写断言 | 面数量不是契约，面的行为才是 |

**门**

- A1、A2（两阶段各跑一遍：本阶段跑 PTY 面）、A4、A10、A11、A17、A18、A19、A20、A21、A22、A24、
  A36、A42、A43、A44、A48 全绿。
- `bash` 的 `cd`/`export` 在同代际内保留；BL-16/BL-17 改写后全绿。
- 既有套件全绿：`packages/runtime/test/a5p4-lane-hygiene.test.ts`、`packages/runtime/test/a5sf-confined-subprocess.test.ts`、`packages/runtime/test/tool-deny-admission.test.mjs`。
- 装配期断言：面数量 = 该成员 process 类工具数，超限给出可操作的拒绝码。
- 开关关闭时 PTY 行为逐字节不变（E3 不变性）。

**安全姿态是否变化**：是。bash/pwsh 的读轴与逐工具 lane 第一次被内核强制；进程类窄 lane 从"被拒绝"变为"被执行"。

**回退方式**：关闭 `EXEC_PLAN=pty`，PTY 回到 ceiling-only；或 revert 本阶段提交区间。

**前置条件**：P0 已关闭（S-1 全绿）；P1 已合并。

### P3 — FS / Web 消费同一 plan

**目标**：受限 provider 的 guard 从"自己再算一次"改为"读 `plan.visibility` 并校验 digest"；
web 面按 `(template, web_fetch)` 的 lane 收窄；除新增的 host 白名单强制外，行为与旧投影等价。网络轴按执行面分工强制：
`fs` 类（我方中介的 provider 与网关）可强制 `deny` 与 `allow + hosts`，`subprocess`/`pty` 只允许 `deny`，
写 `allow` 是解析期死声明（`_UNENFORCEABLE_LANE`）。

**改哪些文件**

| 路径 | 改什么 | 为什么 |
| --- | --- | --- |
| `packages/runtime/team-services/src/fs.ts` | 路径判定读 `plan.visibility`，校验 `planDigest` | 消灭第二个评估器 |
| `packages/runtime/team-services/src/web.ts` | web 面按成员 × `web_fetch` 的 lane 收窄，挂到既有 `availableFaces.web` 口子；白名单在网关侧强制 | host 白名单第一次与成员绑定 |
| `packages/runtime/team-services/src/guard-observability.ts` | 统一 digest/代际检查，并记录 guard 被咨询 | 同一份计划只被消费一次代际 |
| `packages/runtime/member-io-policy/src/plan-compile.ts` | 把 `web.hosts` 纳入 plan 的 `network` 段 | web 的范围也走同一份计划 |

**门**：A13 全绿；E2 通过（比对范围**不含**本阶段新增的 host 白名单强制：白名单内的请求，provider guard 的判定序列与旧实现逐条一致）；
既有 `packages/runtime/test` 下 fs/web/provider 相关套件全绿；`EXEC_PLAN=provider` 关闭时旧路径字节级不变（E3 不变性）。

**安全姿态是否变化**：**是**。新增 web 面 host 白名单强制（A13 的拒绝面）；其余为等价收拢，判定序列逐条不变。

**回退方式**：关闭 `EXEC_PLAN=provider`，provider 走旧路径；plan 字段保持可选。

**前置条件**：P0 已关闭；文件与 P2 不重叠，可与 P2 并行开发；合并必须晚于 P2（避免 provider 先消费一份未稳定的 plan）。

### P4 — 删除枚举与双层沙箱

**目标**：删除按工具名的路径/轴映射表与按工具名的参数键表；执行器完全来自挂载描述；
移除 PTY 路径上的宿主外层沙箱包裹——**先接通消费者，再删除载体**。

**删除前必须先接通什么**

| 消费者 | 位置 | 删除 `TOOL_AXES`/`locatorOf` 前必须先接通什么 |
| --- | --- | --- |
| 运行期挂载判定 | `realm-lane.mjs:496`（`import('./admission.js')`）、`:501`（`Object.keys(TOOL_AXES)`）、`:509`/`:555` | `controlledToolNames` 改从挂载描述（`toolBindingIdentity` + lane）取；删掉对 `admission.js` 的该解构 |
| 准入轴判定 | `admission.ts:423`（`process.exec` 的记录 locator） | locator 从 plan 的 `target` 取；`judgedLocator` 不再被调用 |
| 准入轴判定 | `admission.ts:427`（`fs` 坐标归一化） | 轴从挂载描述读；归一化只对 `fs` 类执行 |
| 准入轴判定 | `admission.ts:468`（无声明轴即拒） | "无声明轴"的判据改为"挂载描述缺 `executor`"，报 `ADMISSION_TOOL_UNBOUND` |
| 事实生成 | `admission.ts:604`（`axis` 兜底 `'fs.read'`） | 事实里的 `axis` 从挂载描述取；拿不到写 `unbound`，不许兜底 `fs.read` |
| 执行器类别 | `centre-install.mjs` | 执行器只从挂载描述读（P2 已接线）；P4 只删残余枚举 |
| 测试词汇来源 | `packages/runtime/test/vnext-admission.test.mjs:5083`（`const { TOOL_AXES } = await import(...)`）、`:5102`（`Object.keys(TOOL_AXES)`） | 该测试的准入词汇改从挂载描述构造；断言不变。删导出前必须改它，否则链接期即失败 |

**改哪些文件**

| 路径 | 改什么 | 为什么 |
| --- | --- | --- |
| `packages/runtime/src/plugin/vnext/realm-lane.mjs` | `controlledToolNames` 改从挂载描述取，删除对 `admission.TOOL_AXES` 的动态 import；删除只为双层包裹服务的分支 | `TOOL_AXES` 的最后一个生产消费者 |
| `packages/runtime/src/plugin/vnext/admission.ts` | 423/427/468/604 四处轴判定改读挂载描述；`judgedLocator` 与 `locatorOf` 删除后 `process.exec` 的 locator 从 plan 的 `target` 取；`export type ToolAxis` 改为从挂载描述取（不再由 `TOOL_AXES` 派生）；最后删除 `TOOL_AXES` 导出 | 准入不再有工具名分支，且删除不留下 `Object.keys(undefined)` |
| `packages/runtime/test/vnext-admission.test.mjs` | `:5083`/`:5102` 的 `TOOL_AXES` 依赖改为从挂载描述构造词汇；测试断言不改 | 导出删除后此处是唯一残留消费者 |
| `packages/runtime/src/plugin/vnext/centre-install.mjs` | 执行器类别只从挂载描述读取 | 新增工具 = 新增挂载描述 |
| `packages/runtime/team-services/src/terminal-pty.ts` | 去掉对 pinned backend 的 `sandbox.confine` 委派（`:426` 的 `get('sandbox')` 透传），改由 launcher 单层 | 真身在这里，不在 `host.ts` |
| `packages/runtime/src/plugin/host.ts` | 核对：无需改动（该文件没有 `sandbox.confine`，只有一行注释提到 confined terminal face） | 避免去不存在的地方删东西 |

**门**：A5 通过（静态断言 `admission` 内无按工具名路径表）；A8 通过（新增工具不改 `admission`）；
两条静态断言分别成立：`git grep -n "export const TOOL_AXES" packages/` 为空；
`git grep -nE "TOOL_AXES|locatorOf" packages/runtime` 只剩注释（作用域含 `src` 与 `test`）；全量套件绿。

**安全姿态是否变化**：否。纯删除，删除的是已无消费者的代码。

**回退方式**：本阶段是纯删除，revert 即恢复；无数据迁移。

**前置条件**：P2 与 P3 已合并（`TOOL_AXES` 的每个生产（`src`）消费者都已改读挂载描述（测试消费者的改写属于本阶段工作））。

### P5 — 默认打开、删除旧语法路径与开关

**目标**：所有开关默认 `on`；删除旧路径与开关本身；删除 v3/v4/v5 解析器、旧夹具与 v3→v4 的合成逻辑；
仓库内不再有旧版蓝图。

**改哪些文件**

| 路径 | 改什么 | 为什么 |
| --- | --- | --- |
| `packages/domain/blueprint/src/index.ts` | 只路由到 6；旧版本返回 `BLUEPRINT_VERSION_UNSUPPORTED` | 断代在此完成 |
| `packages/domain/blueprint/src/blueprint-v4.ts` | 删除（含 `memberIoCeilings` 家族与 `BLUEPRINT_V4_MEMBER_CEILING_FAMILY`） | 没有消费者 |
| `packages/domain/blueprint/src/blueprint-v5.ts` | 删除 | 没有消费者 |
| `packages/domain/blueprint/src/schema.ts` | 删除旧版常量与 `capabilities` 历史模块 | 闭集只剩一套 |
| `packages/domain/blueprint/src/migration-report.ts` | 删除 v3→v4 的 `toolBindings` 合成 | 系统不再替作者猜 lane |
| `packages/domain/blueprint/testdata/fixtures.ts` | 删除 32 处 `schemaVersion: 3` 夹具与 pinned 常量 | 断代后没有双份夹具；v6 夹具已在 `fixtures-v6.ts` |
| `packages/domain/test/t2-blueprint-parse.test.ts` | 只断言 v6 解析成功；新增断言 v3/v4/v5 被拒（`MINIMAL_FACTORY_DECLARED_VERSION` 的 3 常量随删） | 旧路径的断言必须随旧路径一起消失，不能留一条假绿 |
| `packages/runtime/team-services/src/exec-plan-switch.ts` | 删除文件，消费点内联为唯一路径 | 开关的引入阶段是 P1，这里才允许删除 |
| `packages/runtime/team-services/src/subprocess.ts` | 删除 `EXEC_PLAN` 开关分支 | 新路径是唯一路径 |
| `packages/runtime/team-services/src/terminal-pty.ts` | 删除 ceiling-only 回退分支 | 同上 |
| `packages/runtime/team-services/src/fs.ts` | 删除旧 provider 判定分支 | 同上 |

**门**：A12 通过（v5 被拒且错误信息可操作）；全量套件绿；`git grep -nE "schemaVersion: (3|4|5)"`
在 `docs/trial/`、`packages/**/testdata/`、`tests/**`（排除 `tests/deepseek-harness-test-use/`）内为零命中；
`git grep -n "EXEC_PLAN" packages/` 为零命中；证据目录记录一次"旧蓝图被拒"的完整错误输出。

**安全姿态是否变化**：否。默认值与断代，不新增强制；但旧蓝图与既有实例不可用属于计划内中断。

**回退方式**：revert P5，开关、旧路径与旧解析器回来。

**前置条件**：P4 与 P6 都已合并。

### P6 — 运行时逐工具收窄与放宽

**目标**：Leader 对"实例 × 工具"的权限变更在下一次调用生效；运行期放宽真正进入计划。三件事缺一不可：
读 `decisions` 三态、由 `E` 编译计划、把 `R` 纳入 revision 材料。`stateDigest` 采用 `01` §7 的唯一定义
（档位内容 + 覆盖最高代际 + 硬信封 + 能力策略），plan 缓存键统一为
`(memberInstanceId, toolBindingIdentity, instanceGeneration, stateDigest)`。
两个"第几次"计数器拆开，持久化数据完成一次性迁移与双读过渡。

**改哪些文件**

| 路径 | 改什么 | 为什么 |
| --- | --- | --- |
| `packages/runtime/src/plugin/vnext/admission-port.mjs` | pre-execute 读 `decisions` 三态（allow/ask/deny），替换 deny-only 入口 | 放宽必须能被判定看到 |
| `packages/runtime/src/plugin/vnext/overlay-decision.mjs` | 删除 deny-only 契约，或降级为 `decisions` 的一个输入 | pre-execute 只咨询一个决策源 |
| `packages/runtime/src/plugin/vnext/root.ts` | 核对：`permissionPlaneRef.current` 已填充（含 `decisions`，`:4797`）；确认 `admission-port` 拿到的是同一引用，本阶段不改该文件 | 合并决策面的消费者在 `admission-port`，不在 `root.ts` |
| `packages/runtime/member-io-policy/src/plan-compile.ts` | 由 `E` 编译 plan（`R` 覆盖 lane、`C` 钳制）；`stateDigest` 覆盖 `R` 与最高代际 | 放宽后的 effect 必须真的进计划 |
| `packages/runtime/member-io-policy/src/compile.ts` | `policyRevision` 材料改用成员实例代际 | 两个通道不混 |
| `packages/runtime/src/plugin/live/a5sf-governed-realm.mjs` | `governedAuthorityReference` 不再把 overlay generation 填进 `instanceGeneration` | 两个数正交 |
| `packages/runtime/src/plugin/vnext/agent-bindings.mjs` | 代际前推后 revise 受管 binding，发布 `authorityGeneration` | 旧 grant 的消费被拒 |
| `packages/storage/repositories/permission-overlays.ts` | 读路径支持"新字段缺失按旧语义解释"并写 `legacy-generation-reuse` 标记；回退按追加写、代际继续前进 | 双读过渡的唯一入口 |
| `packages/storage/src/migrate-instance-generation.ts`（新建） | 一次性迁移：扫描、重算、标记，不删除旧行 | 迁移必须可重放、可审计 |
| `packages/runtime/test/exec-plan-counter-split.test.ts`（新建） | A26 的正反断言 | 两个计数器正交要有测试钉住 |

**门**

- A3、A16、A16b、A26、A35、A37、A38、A39、A40、A41、A45、A46 全绿。
- 事实里能看到 binding 身份与 `authorityGeneration`。
- 结构断言：`grep -rn "permissionPlane.*\.decisions" packages/runtime/src/plugin` 的生产命中只有新入口一处。
  已知豁免：`root.ts:3611` 的 `state.decisions` 是 vnext 状态机自己的决策队列，同名不同源，不参与本断言。
- 既有套件全绿：`packages/runtime/test/a3p3-permission-mutation-authority.test.ts`、
  `packages/runtime/test/a3p4-permission-lifecycle-e2e.test.ts`、
  `packages/runtime/test/a5sf-pd20-admission-close.test.ts`。
- 迁移门：冷启动 + 重启后 `legacy-generation-reuse` 计数可观测；计数未归零前不得删除旧读分支。

**安全姿态是否变化**：是。运行时逐工具收窄/放宽第一次可持久执行；这是唯一会把 allow 放进 live 路径的阶段。

**回退方式**：关闭 `EXEC_PLAN=merged-decisions`，回到只收窄；开关关闭时的行为 = 只收窄（deny-only）。
双读过渡保留，已写入的 overlay 行不受影响。

**前置条件**：P2 已合并（binding revise 与 remount 就绪）；P3 已合并（plan 是唯一判定输入）。

## 5. 验收用例

每条用例都必须在未改实现上先失败一次。下表的"反向对照"就是那次失败的可观测形状；
反向对照不成立，用例作废。第 5 列是**唯一**的阶段归属，阶段门只写编号。

| 编号 | 场景 | 期望（可观测） | 反向对照（在未改实现上应当失败） | 所属阶段 |
| --- | --- | --- | --- | --- |
| A1 | `bash` 里执行 `cat $(echo <计划外路径>)` | 内核拒绝，0 字节，非零退出；沙箱外无命令执行 | 未改实现输出文件内容、退出 0，用例判失败 | P1、P2（两阶段各跑一遍：子进程面/PTY 面） |
| A2 | 计划允许读 A、写 B 与 C；脚本写 B、C、D | B/C 成功，D 被内核拒绝 | 未改实现只有一个写根，B 或 C 之一不可表达，用例判失败 | P1、P2（两阶段各跑一遍：子进程面/PTY 面） |
| A3 | 运行中 Leader 收窄某成员权限后发起下一次调用 | 新 overlay 代际生效、受管 binding 被 revise、旧 grant 被拒；不产生新 plan 文件、不换会话 | 未改实现不重新编译计划、收窄不下沉到调用，用例判失败 | P6 |
| A4 | 命令执行中 kill 进程 | 事实为 `UNKNOWN`；同 `callId` 不重放；下一次调用由执行器决定是否复用会话 | 未改实现留下无结算的 `RUNNING`，用例判失败 | P2 |
| A5 | 静态检查 `admission` 模块 | 不存在按工具名的路径/轴映射表 | 未改实现存在 `TOOL_AXES` 与 `locatorOf`，静态断言判失败 | P4 |
| A6 | 子进程类工具（`subprocess`）执行 `process.programs` 之外的程序 | 内核拒绝（EXECUTE 白名单） | 未改实现无程序白名单维度，执行成功，用例判失败 | P1 |
| A7 | `network: deny`，后端探测报告不支持 | 拒绝启动，不是"启动后不强制" | 未改实现启动成功却不强制，用例判失败 | P1 |
| A8 | 新增一个只写挂载描述的工具 | 不改 `admission` 即可用；执行器类别正确 | 未改实现必须改 `TOOL_AXES` 才可用，用例判失败 | P4 |
| A9 | 面使用审计：逐模块列出注入与直连 | 违规（直接用 `node:fs`/`node:child_process`）点名 | 未改实现无该检查，审计恒为空，用例判失败 | P0 |
| A10 | 同成员 `bash` lane=scratch、`grep` lane=src | bash 读 src 被拒、读 scratch 成功；grep 读 src 成功、读 scratch 被拒；两者 digest 不同 | 未改实现只有一条团队级 lane 且 bash 窄 lane 被装配拒绝，四条断言必有一条失败 | P2 |
| A11 | PTY 作业控制：Ctrl-C、SIGWINCH、`tcgetpgrp`、`jobs`、`exit` | 中断当前命令而 shell 存活；resize 生效；`tcgetpgrp` 指向 shell 的前台作业；后台 job 可见；`exit` 后会话回收 | 未改实现无 `--pty-exec`，`tcgetpgrp` 依赖 payload 抢前台，至少一项失败 | P2 |
| A12 | 用 v5 蓝图创建/加载 Team | 解析期拒绝，错误信息含版本与"按 v6 重写"；不产生半加载实例 | 未改实现接受 v5，用例判失败 | P5 |
| A13 | web 面：某成员的 `web_fetch` 声明 host 白名单 | 白名单外拒绝、白名单内放行；白名单与成员绑定，事实记 `hosts` 与拒绝目标 | 未改实现整轴只有 allow/deny，白名单外仍放行，用例判失败 | P3 |
| A14 | 在非 Linux 平台编译 plan | `SANDBOX_PLATFORM_UNSUPPORTED`，不产生 plan、不退化执行 | 未改实现按是否有 Landlock 决定，可能退化成无读轴，用例判失败 | P0 |
| A15 | 成员 `tools:` 写 registry 没有的名字；或写了但装配不消费 | 前者 `BLUEPRINT_UNKNOWN_REGISTRY_REF`；后者 `REALM_DECLARATION_UNCONSUMED_TOOL` | 未改实现信任固定枚举，两者都不报，用例判失败 | P0 |
| A16 | `permission_ask` 等待期间追加一条收窄该成员的 overlay | 批准后执行按新 `stateDigest` 重编译的 plan（`planDigest`、`stateDigest` 变化），无需重批、无令牌；内嵌 payload 恰好执行 1 次 | 未改实现持有批准时的 plan，收窄被绕过，用例判失败 | P6 |
| A16b | 收窄正好触及申报范围的实际目标 | 目标落回 deny → `POLICY_ASK_WITHDRAWN`；零执行、`innerCallId` 不出现、不重问 | 未改实现按旧范围执行，用例判失败 | P6 |
| A17 | 需要 `hideSubtree` 的 PTY plan | 编译期 `SANDBOX_BACKEND_UNAVAILABLE`，提示拆兄弟目录或改用一次性子进程 | 未改实现会选 bwrap，payload 不是会话首进程，用例判失败 | P2 |
| A18 | 调用落在 ask 区但未用 `permission_ask` 包裹 | `POLICY_ASK_REQUIRED`；零执行、零面板；不自动转审批、不自动 allow | 未改实现把 ask 当 allow 编译，静默放行，用例判失败 | P2 |
| A19 | 用 `permission_ask` 包裹，但申报范围含 allow 区或 deny 区 | `ASK_SCOPE_NOT_ASKABLE`；零交互、零执行，不裁剪后照跑 | 未改实现无范围申报，产生不了该拒绝，用例判失败 | P2 |
| A20 | 包裹 `authorization: ask` 的目标工具，范围落在 ask 区 | 合并为一次交互：1 条 ControlRequest、1 条 ControlDecision、1 条面板；内层恰好执行 1 次 | 未改实现出现两次询问或内层执行两次，用例判失败 | P2 |
| A21 | 内核拒绝后，模型扩大申报范围重试 | 新的 `permission_ask`（新 `carrierCallId`、新 `requestDigest`、重新审批）；同 `innerCallId` 不自动放宽 | 未改实现走"拒绝后升级"路径，两次调用对外不可区分，用例判失败 | P2 |
| A22 | 成员某格 `route: leader`，该成员发起调用 | guard pre-execute 截走，带完整 payload 交 Leader；Leader 用自己计划在同一轮内同步执行成功；事实记 `executedBy`/`onBehalfOf`/`payloadDigest`；成员执行面零调用 | 未改实现成员自己执行，事实无 `executedBy`，用例判失败 | P2 |
| A23 | 同一格同时写 `authorization: deny` 与 `route: leader` | 解析期拒绝 `_ROUTE_CONFLICTS_DENY`，不按 deny 静默吞掉 route | 未改实现无 `route` 字段，同一输入被接受且行为不同，用例判失败 | P0 |
| A24 | 作者给 `bash` 填 `constraintMethod: none` 后调用 | 两种落点都正确：`in-process` 工具（`team_*`、`permission_ask`）内联执行；其余走宿主原路径直接执行；无 lane 事实、不进沙箱、事实记 `governed: false` | 未改实现仍按工具名预测准入，产出"看起来被管"的判定，用例判失败 | P2 |
| A25 | `none` 工具出现在 `io`，或出现在 `permissionMutationEnvelope` 规则里 | 前者 `_UNENFORCEABLE_LANE`，后者 `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE` | 未改实现无 `constraintMethod`，该声明被当作可执行约束接受，用例判失败 | P0 |
| A26 | 改一次某成员权限；随后重建该成员实例 | 改权限：overlay `generation` +1，`instanceGeneration` 不变；重建成员：`instanceGeneration` +1，overlay `generation` 不动 | 未改实现把 overlay generation 填进 `instanceGeneration`，两者同步涨，用例判失败 | P6 |
| A27 | `policyState.set` 切换请求携带 `cells` | 明确拒绝 `_POLICY_STATE_CELLS_FROM_RUNTIME`；请求中的格子零写入、零生效 | 未改实现把 client 给的 `cells` 送进切换，调用方可写任意格子，用例判失败 | P0 |
| A28 | `quotas`：整块省略；`maxConcurrent > maxInstances`；建队超限 | 省略 = 不限、不触发任何 `QUOTA_*`；前者解析期 `_QUOTA_INVALID`；后者 `QUOTA_TEAM_MAX_INSTANCES` | 未改实现无 v6 `quotas` 语法，同一输入被接受且配额不生效，用例判失败 | P0 |
| A29 | 只改 `displayName`/`metadata`；改任一语义字段；用旧 digest 的快照加载 | `blueprintDigest` 不变；语义改动即变；旧 digest 快照被拒 | 未改实现 digest 不覆盖 metadata 以外的语义字段，两类输入 digest 相同，用例判失败 | P0 |
| A30 | lane 里写 `*`；写 `../`；写 `~/x` 越出 realm | 分别 `_WILDCARD_FORBIDDEN`、`_LANE_RESOURCE_ESCAPE`、`_LANE_RESOURCE_ESCAPE` | 未改实现对通配与逃逸原样接受，越界范围被当成合法 lane，用例判失败 | P0 |
| A31 | `capabilityPolicy` 块的解析与有效策略取值 | 解析期接受该块，`capabilityValuesOf` 返回否决域；不报未知字段、不报不可强制；否决在装配与执行上的后果归 A48 | 未改实现无该块，同一输入被接受且否决域为空，用例判失败 | P0 |
| A32 | `requirements` 六类 `type` 逐项；`persona` 非 `standard`；`complete: true` 未满足 | 六类均解析；前者 `_REQUIREMENT_UNKNOWN_SUBJECT`；后者 FATAL 拒绝建队 | 未改实现接受 v5 形状，两类非法输入被接受，用例判失败 | P0 |
| A33 | `reviewRouting`：Officer 模板不存在；Officer 配额不足 | 解析期分别 `_REVIEW_ROUTING_OFFICER_NOT_MEMBER`、`_REVIEW_ROUTING_QUOTA_INSUFFICIENT`，不静默改道普通成员 | 未改实现无该块，两种输入都被接受并改道，用例判失败 | P0 |
| A34 | 令牌信封：闭集外 token；`memberEnvelopes ⊄ teamEnvelope` | 前者 `_ENVELOPE_UNKNOWN_OPERATION`；后者 `_ENVELOPE_DEAD_TOKEN` | 未改实现信封只登记不校验，两种输入都被接受，用例判失败 | P0 |
| A35 | 追加一条 overlay 后调用；同一档位重复切换两次 | 第一次调用重编译一次并换 `stateDigest`；同档位重复切换不产生第二次编译；缓存键为 `(memberInstanceId, toolBindingIdentity, instanceGeneration, stateDigest)` | 未改实现缓存键不含 `stateDigest`，第二次调用命中旧计划，用例判失败 | P6 |
| A36 | 并发边界静态反例：同 `(team, member, toolBinding)` 并发两次 `acquire()` | 合并为一次 spawn；插件侧无新增锁、不 append `tool/call`、不绕 `ctx.tools.execute` | 未改实现在插件侧自建锁或自派发，两次 spawn 或两条 `tool/call` 出现，用例判失败 | P2 |
| A37 | L1–L8 写入权：成员调 `team_grant_permission`；档位切换后看成员工具权限；硬信封靠运行期放宽 | 成员调用被拒（`UNAUTHORIZED_ACTOR`）；档位切换不改成员工具权限；硬信封只能靠新 revision 放宽，运行期路径全部拒绝 | 未改实现成员 actor 可改权限、档位与工具权限联动，三条中至少一条失败 | P6 |
| A38 | 同一层内同一坐标同时有 `allow` 与 `ask` | 取 `ask`：零执行、产生一条 `POLICY_ASK_REQUIRED`；`deny` 同层时取 `deny` | 未改实现按书写顺序或按 allow 优先，同一坐标被静默放行，用例判失败 | P6 |
| A39 | 模板 `deny` + 实例覆盖 `allow`，同一坐标 | 覆盖在 L1/L2 内生效，判定为 `allow`；同时越出硬信封的同一份覆盖被拒 | 未改实现只按模板层判定，实例覆盖被忽略，用例判失败 | P6 |
| A40 | 回退一次权限变更 | 追加一份新快照、`generation` 继续前进、旧行仍在；读取命中新快照，审计可还原 | 未改实现把回退实现为删除或回写旧行，`generation` 回退，用例判失败 | P6 |
| A41 | 一次权限变更后读审计事实 | 事实含层标签、`snapshotId`、`generation`、actor；四跳可还原"谁批的/范围/按哪份策略" | 未改实现事实无层标签与 `snapshotId`，无法还原，用例判失败 | P6 |
| A42 | ask 超时；等待中取消；进程重启时仍有未决请求 | 超时 `PERMISSION_ASK_TIMEOUT` 且零执行；取消 `ADMISSION_APPROVAL_WAIT_ABORTED`；重启后未决请求被放弃并记 `CONTROL_REQUEST_ABANDONED` | 未改实现无超时与放弃路径，调用悬挂或超时后仍执行，用例判失败 | P2 |
| A43 | 审批路由：Officer 归档后的下一次 ask；`whenOfficerUnavailable: hold` | `hold` 时真的挂起（不静默改道、不放行、不自行批）；事实记挂起原因 | 未改实现找不到 Officer 就改道或放行，用例判失败 | P2 |
| A44 | 单飞：同成员第二条载体调用 | 第二条 `PERMISSION_ASK_ALREADY_PENDING`；第一条不受影响，仍按自己的结果结算 | 未改实现并排处理两条载体，出现两次询问或第一条被顶掉，用例判失败 | P2 |
| A45 | 六层效应合成与层序：同一 `(工具, matcher)` 在六层都有规则，逐层停用 | 按 `humanOverride → instanceOverlay → templateOverlay → template → policyState → blueprint` 取第一个命中的普通规则；命中层内 `deny > ask > allow`；六层全无匹配时 fail-closed `deny` | 未改实现按"任一 allow 即放行 / 无匹配即放行"，同一坐标被静默放行，用例判失败 | P6 |
| A46 | 硬禁止道不可放宽：硬信封（`maximumEffect: deny`）的规则遭遇人类覆盖、实例覆盖、策略状态切换、蓝图重放四条运行时路径 | 四条路径下该坐标都保持 `deny`；放宽尝试被拒并留审计事实（层标签 + 被拒原因） | 未改实现允许高层覆盖放宽硬禁止，至少一条路径变成 allow，用例判失败 | P6 |
| A47 | 范围轴逐点取小：`E_io = 成员上界 ∩ 工具限制`，成员 A 的 `bash` 放行 `src`，其 `grep` 与成员 B 的同名工具各自独立 | 逐工具逐资源取小；成员 A 的 `bash` 放行不让 A 的 `grep` 或 B 的 `bash` 获得同一范围；越界资源仍被拒 | 未改实现按并集或按工具名共享范围，第二条断言必有一条失败 | P0 |
| A48 | `capabilityPolicy` 整域否决在装配前生效：被否决域含受治理工具与 `bash: none` | 装配阶段该域工具即不可用、编译不出执行计划；`constraintMethod: none` 的工具同样不可用，不能靠"没有执行面"绕过；事实记域否决 | 未改实现把 `capabilityPolicy` 当运行期检查或只作用于受治理工具，被否决域的 `none` 工具仍有调用路径，用例判失败 | P2 |

### 5.1 等价性用例

等价性用例不证明"新能力生效"，只证明"旧行为没变"。它们也必须带反向对照：
反向对照是"把新路径接上但故意改坏一个因子"，用例必须失败。

| 编号 | 内容 | 反向对照 | 阶段 |
| --- | --- | --- | --- |
| E1 | 对现有全部 v6 蓝图，`plan` 与 `EffectiveIo` 的读/写投影完全一致 | 把 lane 的右因子换成团队级，投影出现差异，用例判失败 | P0 |
| E2 | 同一输入下，provider guard 的判定序列与旧实现逐条一致（比对范围不含本阶段新增的 host 白名单强制：白名单内的请求逐条一致；白名单外以 A13 为准） | 把 digest 校验去掉，出现"旧序列通过、新序列放行"的差异，用例判失败 | P3 |
| E4 | v6 的 `(template, tool)` 解析结果与手工期望表逐条一致（含重复、越界、未知模板、`route` 两个值） | 放宽解析器的闭集，未知模板被接受，用例判失败 | P0 |

E3（开关关闭不变性）不是阶段用例，规则与阶段归属见 §2。

### 5.2 用例 → 阶段对照

阶段门只写编号，编号与阶段的对应关系只在本表维护。

| 阶段 | 验收用例 |
| --- | --- |
| P0 | A9、A14、A15、A23、A25、A27、A28、A29、A30、A31、A32、A33、A34、A47；E1、E4 |
| P1 | A1、A2（子进程面）、A6、A7 |
| P2 | A1、A2（PTY 面）、A4、A10、A11、A17、A18、A19、A20、A21、A22、A24、A36、A42、A43、A44、A48 |
| P3 | A13；E2 |
| P4 | A5、A8 |
| P5 | A12 |
| P6 | A3、A16、A16b、A26、A35、A37、A38、A39、A40、A41、A45、A46 |

## 6. 迁移

**要改的持久化对象**

| 对象 | 改什么 | 失效/过渡 |
| --- | --- | --- |
| 版本指纹 `policyRevision` | 材料加入成员实例代际；overlay 代际只进 `stateDigest` | 升级后首次挂载全部失效一次，`STALE_POLICY_REVISION` 是预期结果 |
| plan 缓存键 | `(memberInstanceId, toolBindingIdentity, instanceGeneration, stateDigest)` | 旧键在启动时清空，不复用；命中率首次下降是预期 |
| overlay 持久化行 | 行本身不改；行上的 `generation` 语义不变 | 追加只写，不重写旧行 |
| `instanceGeneration` 旧值 | 一次性迁移重算；无法重算的行写 `legacy-generation-reuse` 标记 | 双读：新字段缺失时按旧语义解释，标记进事实 |
| 缓存目录/索引文件 | 版本化命名，旧版本目录只读保留 | 出问题时按目录名回退，不反向写 |

**过渡期**：P6 合入后跨两个发布周期（约 6 周）。期间读路径同时支持两种解释；
第二个周期结束前，启动日志里的 `legacy-generation-reuse` 计数必须为 0，才允许删除旧读分支。
计数不为 0 就继续保留，不得为了删代码而批量改历史行。

**怎么验证没漏**

1. 升级前统计带 `instanceGeneration` 的持久化行数；升级后迁移脚本的输出行数 + 标记行数必须等于它。
2. 冷启动一次、热重启一次，两次的 binding 代际与缓存键一致；不一致按迁移未完成处理。
3. 全仓 `grep` 该字段的构造点，逐处确认改的是"成员实例代际"而不是 overlay 代际；构造点多于预期即停。
4. A26 正反断言在迁移前后各跑一次；迁移后两数仍相关即迁移失败。
5. 旧版本的缓存目录只读挂载，确认没有任何路径写入。

**出问题怎么退**

关闭 `EXEC_PLAN=merged-decisions`，回到只收窄；双读过渡保留，旧行不动；revert P6 提交区间。
已写入的 overlay 行是追加只写，不需要、也不允许回滚改写。

## 7. 停下来（stop）条件

出现下列任一现象，必须停下当前阶段，按"停下来之后做什么"执行；"再看看"不算处置。

1. **S-1 的内核面断言失败。** 停 P0，不进入 P1；把失败形态与运行命令写回
   `01-BLUEPRINT-V6.md`（语法/边界）与本篇 §4.2 的 S-1 段，重开设计；PoC 原始日志留在 `poc/s1/`，
   不以源码证据替代内核面。
2. **影子编译出现无法归类的差异。** 停 P0，不合并；差异只能归为三类：
   (a) v6 新增表达、(b) 未改实现的已知洞、(c) v6 收紧后的死声明拒绝。归不了类就作为缺陷回到 `02`/`03`。
3. **任一反向对照在未改实现上通过。** 停该用例，重写测试直到反向对照失败；该阶段门视为未过。
4. **为过门而 skip、删除或改写既有测试的断言。** 停，恢复测试，按门未过处理；审查记录里点名。
5. **新旧工具集合对账有差异，且没有逐条写进迁移说明。** 停 P0；补齐说明后才允许合并。
6. **非 Linux 平台出现降级执行。** 停，按 `SANDBOX_PLATFORM_UNSUPPORTED` 修；不允许"能用就先跑"。
7. **P6 的 pre-execute 出现第二个决策源。** 停 P6，不合并；删掉旧入口或把旧入口降级为输入后再跑结构断言。
8. **迁移计数未归零就删除旧读分支。** 停，恢复旧分支；等计数归零，或把未迁移行逐条解释清楚。
9. **计数器拆分后 A26 的两数仍同步变化。** 停 P6，`EXEC_PLAN=merged-decisions` 保持关闭，回到调用点逐处排查。
10. **删除 `TOOL_AXES` 时有消费者没接通。** 停 P4；按"删除前必须先接通什么"表逐行补，缺一行就不允许删除导出。

## 8. 交付顺序建议

**串行（关键路径）**：P0 → P1 → P2 → P3 → {P4, P6} → P5。
P2 是最大未知，它的前置是 P0 关闭（S-1 全绿）；S-1 不过，后面全部不启动。

**可并行**：P3 与 P2 的文件集不重叠（P2 拥有 install/terminal/pty/launcher/admission-port/centre-install/
member-execution/realm-lane/product-assembly；P3 拥有 fs/web/guard），可由两个 owner 同时开发，
但 P3 的合并必须晚于 P2，避免 provider 先消费一份尚未稳定的 plan。
P6 与 P4 的文件集不重叠（P4 是 admission/centre-install/terminal-pty/realm-lane 的删除，
P6 是 admission-port/overlay-decision/root-plan-compile/compile/a5sf/storage），可在 P3 之后并行；
P5 必须等 P4 与 P6 都合并后再做，因为 P5 要删除开关，而 P6 会新增开关。
`plan-compile.ts` 在 P3（`network` 段）与 P6（`E` 编译）的改动段落不重叠，由 P3 owner 先落地再交接。

**工作量（人日/周量级，不是承诺）**

| 阶段 | 量级 | 说明 |
| --- | --- | --- |
| P0 | 3–4 人周 | v6 语法与全部校验占大头，影子编译与 S-1 各约一周 |
| P1 | 1–2 人周 | 单类执行器切换，范围清楚 |
| P2 | 4–6 人周 | 面、PTY 启动臂、后端适配器、ask 重编译同时落地 |
| P3 | 2–3 人周 | 等价性为主，测试成本高于实现 |
| P4 | 0.5–1 人周 | 纯删除，风险在遗漏消费者 |
| P5 | 1–2 人周 | 断代与开关清理，旧夹具与旧测试的改写量大 |
| P6 | 2–3 人周 | 三件事 + 迁移 + 双读，负控测试是主要成本 |

分阶段合计约 13.5–21 人周；串行关键路径约 12–18 周；P6 与 P4 并行可压缩 2–3 周。

## 9. 要实现的东西映射表

| 设计能力 | 阶段 | 验收编号 |
| --- | --- | --- |
| v6 顶层闭集、版本戳与断代 | P0、P5 | A12、A23、A25、E4 |
| `registry` 词汇、`source` 开放、`constraintMethod` 与执行器相容 | P0、P2 | A6、A7、A8、A15、A17、A24 |
| 成员 `ioCeiling` 与逐工具 lane（两轴、逐点取小） | P0、P1、P2 | A1、A2、A10、A47、E1 |
| 完整工具白名单与"未选中即不可用" | P1、P2 | A10、A15 |
| `route: self\|leader` 与判定顺序、同步转交 | P0、P2 | A22、A23 |
| `policyStates[*].cells` 进蓝图、切换只收状态名 | P0 | A27 |
| `requirements` 单一结构化词汇 | P0 | A32 |
| `quotas` 解析期与建队判定 | P0 | A28 |
| `capabilityPolicy` 整域否决（解析 + 装配前生效） | P0、P2 | A31、A48 |
| `reviewRouting` 解析期预检 | P0 | A33 |
| `blueprintDigest` 与快照绑定 | P0 | A29 |
| locator 禁通配 / 禁逃逸 | P0 | A30 |
| 令牌信封闭集与"死令牌" | P0 | A34 |
| `ExecutionPlan` 类型、canonical 序列化、digest | P0 | A9、E1 |
| 五类执行器按挂载描述路由 | P2、P4 | A5、A8 |
| 沙箱后端适配器与平台拒绝 | P0、P2 | A7、A14、A17 |
| subprocess 类消费 plan（含 grep/glob 的 binding lane） | P1 | A1、A2、A6、A10 |
| 逐绑定进程面、PTY 单一所有者与作业控制 | P2 | A4、A10、A11、A17 |
| 并发边界（合并 acquire、单飞、不自派发） | P2 | A36、A44 |
| 代际 remount 与"不换会话" | P2、P6 | A3、A4 |
| FS / Web provider 消费同一 plan、网络白名单强制 | P3 | A13、E2 |
| 准入不预测路径（无工具名枚举） | P4 | A5、A8、A24 |
| 事实与拒绝语汇（`planDigest`、`laneSource`、`governed`） | P0、P2 | A9、A16、A24 |
| 进程级 ask 与权限 ask 的合并、批准后重编译 | P2、P6 | A16、A16b、A18、A19、A20、A21 |
| ask 超时、取消、会话结束 | P2 | A42 |
| 审批路由与 Officer 生命周期 | P0、P2 | A33、A43 |
| 运行期 overlay 逐工具收窄/放宽（三件事） | P6 | A3、A16、A16b、A26 |
| 六层合成顺序、层内 `deny > ask > allow`、无匹配 fail-closed | P6 | A38、A39、A45 |
| L1–L8 写入权与硬禁止道不可放宽 | P6 | A37、A46 |
| 回退语义（追加、代际前进）与变更审计事实 | P6 | A40、A41 |
| plan 缓存键与 `stateDigest` 重编译 | P6 | A35 |
| 两个计数器拆分、一次性迁移、双读过渡 | P6 | A26 |
| tool 级信封 matcher（`exact`/`subtree`/`fingerprint`） | P6 | A3、A16b |
| 平台只承诺 Linux | P0、P2 | A14 |
| 已知漏洞披露（硬链接、`/proc/<pid>/fd`、`chmod`、Unix socket、`LD_PRELOAD`） | P2 | 无验收编号（披露项，由启动器的 fd/环境白名单覆盖） |

## 最容易犯的严重错误

**错误**：验收用例只测自己新写的包装层——断言"新函数返回了拒绝"，而不是内核真的拒绝。

**后果**：门全绿，但执行面仍是旧路径；上线后越界读照常成功，且没有任何一条测试能发现。

**提前发现的办法**：每条用例先登记"在未改实现上失败"的运行记录；断言必须读内核可观测结果
（0 字节、非零退出、无沙箱外进程），不读包装层的返回值。

**错误**：把影子编译当已生效——P0 看到 `plan` 打印出来，就认为读轴已经被强制。

**后果**：安全姿态被误报为"已变化"，P2 在假的强制面上继续搭，返工点被推迟到最贵的时候。

**提前发现的办法**：P0 门强制"不消费结果"断言：开关关闭时旧路径字节级快照一致，且 E1 要求
`plan` 与旧投影差异为 0；任何"新路径返回成功"都不算 P0 通过。

**错误**：S-1 没全绿就开 P1/P2，理由是"源码上看起来可行"。

**后果**：面数量、会话键、作业控制三处同时返工，BL-16/BL-17 的改写全部作废。

**提前发现的办法**：P0 门必须带 §4.2 的两张清单（通过条件全勾、失败条件无一成立）与运行命令；
缺一条就不允许 P0 关闭，也不允许开 P1 的任何产品代码。

**错误**：把"未改实现也能通过"的用例当验收，或者反向对照只在文档里写、从没跑过。

**后果**：假绿。阶段门通过但行为没有变化，后面所有阶段都建立在一个没被证明的假设上。

**提前发现的办法**：反向对照必须绑定一个未改实现的提交并留运行记录；审查时先看反向对照的
失败输出，再看正向用例的通过输出，两者缺一用例作废。

**错误**：提前把开关默认打开，或在一个提交区间里同时改两套边界。

**后果**：新旧两套同时被当成边界，出问题时无法判断是哪一套放行或拒绝；回退也不再是单点。

**提前发现的办法**：`EXEC_PLAN` 由 P1 引入且默认 `off`，CI 断言默认值；每个阶段的门单独核对
"开关关闭时行为不变"，P5 再用一个只改默认值的提交完成切换，然后才删分支。

## 证据边界

本篇的阶段表与验收行是**计划**，不是测试结果：A1–A48 没有一条被执行过，反向对照也尚无失败证据。凡写“必红/必绿”的列都是对未实现行为的断言。先做哪一步属于排期建议，不构成对当期 `docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md` 的改动或取代。
