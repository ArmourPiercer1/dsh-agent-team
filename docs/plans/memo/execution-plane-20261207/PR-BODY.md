# 设计提案：执行面重构 —— 一次编译，两种执行器（v6 断代 + #855 全量）

> 本 PR **只新增/修订设计文档**，不改任何产品代码、不改权威指针、不删模块。
> 目的是把“下一版工具调用控制架构”讲清楚，供审查与迭代；裁决后按文档里的 P0–P6 分阶段实施。
>
> **2026-12-08 范围更新（回应审查 + 用户裁决）**：
> 蓝图升到 **v6**：新增可信 `registry`（只登记“工具是什么”，不带范围）+ `teamTemplate`
> （成员各自选子集并声明范围），`capabilities.permissions` 退役，**旧版蓝图明确不再支持**；
> #855 的 A/B/C/D 全部纳入本计划，#855 不另开一轮；沙箱改为**适配器 + 可选后端**
> （`landlock` 默认、`mount` 仅用于隐藏子树且不用于 PTY）；PTY 采用**不 fork** 的 `--pty-exec` 臂；
> 11 个主问题已全部裁决（04），另新增 S1–S13 十三个细化裁决点（04 补充节）；
> 三份核查文档落地（`07` 权限层级代码事实 / `08` 两类 ask 机制 / `09` PoC S-1 可行性）。


### 0. 开发用的中心文档集（唯一开发依据）

实施阶段只读 [`central/`](./docs/plans/memo/execution-plane-20261207/central/)，它只写“要做什么”和“最容易犯的严重错误”，不含设计过程：

| # | 文档 | 回答什么 |
| --- | --- | --- |
| 1 | [`01-BLUEPRINT-V6.md`](./docs/plans/memo/execution-plane-20261207/central/01-BLUEPRINT-V6.md) | 蓝图每个字段是什么、哪些值合法、写错报哪个码（**语法唯一权威**） |
| 2 | [`02-EXECUTION-PLANE.md`](./docs/plans/memo/execution-plane-20261207/central/02-EXECUTION-PLANE.md) | 一次工具调用在哪个进程 / 沙箱 / 机制里执行，计划从哪来 |
| 3 | [`03-POLICY-AND-PERMISSION.md`](./docs/plans/memo/execution-plane-20261207/central/03-POLICY-AND-PERMISSION.md) | 允许/询问/禁止由哪一层决定，运行时改权限改的是什么 |
| 4 | [`04-ASK-AND-APPROVAL.md`](./docs/plans/memo/execution-plane-20261207/central/04-ASK-AND-APPROVAL.md) | 什么时候弹一次人审、带什么、批准后谁执行、执行几次 |
| 5 | [`05-DELIVERY-AND-ACCEPTANCE.md`](./docs/plans/memo/execution-plane-20261207/central/05-DELIVERY-AND-ACCEPTANCE.md) | P0–P6 每步改哪些文件、每步的验收门、何时停下（**验收编号 A1–A48 唯一权威**） |

- 权威序：中心文档集 > 过程档案（`01`–`11`）；集内冲突按编号小者（`01` > `02` > …）。
- 独立审查记录（过程证据，不进开发依据）：[`reviews-central/`](./docs/plans/memo/execution-plane-20261207/reviews-central/)。

- 文档入口：[`docs/plans/memo/execution-plane-20261207/README.md`](./docs/plans/memo/execution-plane-20261207/README.md)

---

## 1. 为什么要改

当前架构（a1-cut）已经比旧路线收敛很多：删掉了 per-family body 与影子工具，
改为挂载未修改的宿主模块，并有一个统一的准入点（`tools/pre-execute` + `tools.guard`）。
但它在两件事上偏离了已经冻结的设计：

**（一）控制按工具名枚举。** `admission.ts` 的 `TOOL_AXES` 把 13 个工具名映射到 4 条轴，
`locatorOf` 按工具名猜参数键，表里没有的名字一律拒绝。这是“执行前预测”，不是强制。

**（二）`ToolRestriction` 丢了成员维度。** 冻结公式是
`EffectiveIO(member, tool, call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member, tool)`，
实现里右因子是全队共享的一条 binding。于是“同一成员内 bash 只能读写 A、grep 只能读 B”
**在语法里写不出来**；即使写出来，进程类还会被装配层以“没有代码路径执行它”拒绝
（`product-assembly.ts:1322-1353`）。这正是 #855 记录的根本缺陷，也是本 PR 升级 v6 的原因。

此外：PTY 用的是宿主沙箱（`--ro-bind / /`，整盘可读、只限制写），没有读轴，
写也只能表达一个根（`terminal-pty.ts#narrowSandboxPolicy`）。

---

## 2. 提案

**把问题从“这次带这些参数的调用允不允许执行”，改成“这次执行的环境应该长什么样”。**

1. **补上语法缺的那一维，并把“词汇”和“权限”拆开（蓝图 v6）**：
   顶层 `registry.tools/skills/mcps` 只登记 `name`/`source`/`effect`/`constraintMethod`，**不记范围**；
   `teamTemplate.members[].tools` 选子集并声明 `authorization` + 可选 `io` lane，
   `ioCeiling` 必填；`EffectiveIO = ceiling(member) ∩ lane(member, tool)`。
   **旧版蓝图（v3/v4/v5）解析期拒绝**，无迁移、无退化映射、无 `legacy: true`；
   v3→v4 的 `toolBindings` 合成路径一并删除。
2. **一个编译器**：`ceiling(member) ∩ lane(member, tool) → ExecutionPlan`
   （可见性：读/写/可执行/运行时白名单；网络；进程；预算；身份；代际；digest）。
3. **两种执行器**：有进程的（`sandbox-process` / `sandbox-pty`）由 plan 决定**造什么沙箱**；
   没进程的（`provider-substitute`）由 plan 决定**换哪个 provider 实现**；
   centre 自己的工具走 `in-process`，MCP 走 `mcp-gateway`。
4. **准入层降级**：`tools/pre-execute` 只做身份、代际、进程轴、ask 交互与记账；
   **不再承担“预测读集合”的安全职责**。边界永远在沙箱或 provider。
5. **执行器类别来自挂载，不来自查表**：工具挂进哪个 realm、注入了哪些 face，
   就决定了它的类别。`TOOL_AXES` 与 `locatorOf` 删除。

### 目标调用链

```text
调用 → 绑定（身份/代际） → 取 plan（按代际缓存）
     → 准入（授权/记账/ask，不预测路径）
     → 执行器（来自挂载描述）
         ├─ sandbox-process：按 plan 造沙箱 → spawn(argv) → 结算
         ├─ sandbox-pty：按 plan 造沙箱 → 复用/换会话 → 发送命令 → 结算
         ├─ provider-substitute：realm 内换 fs/web → guard 按真实目标判定
         ├─ in-process：centre 自身权限
         └─ mcp-gateway：server 授权 + 网络轴
     → receipt/批准证据 → 结算（RUNNING → UNKNOWN，绝不重放）
```

### PTY 的关键设计

- **每个 process 类工具一个受限面**，lane 来自成员 `tools.<name>.io`（不再是“每成员一面、策略=ceiling”）。
- 会话键 = `(member, toolIdentity, planDigest)`；同 digest 复用，不同则换。
- 换会话流程：`drain（等在途命令）→ snapshot（cwd）→ terminate → spawn(new plan) → replay → send`。
- **终端只有一个所有者**：启动器新增 `--pty-exec`，自锁后**原地 `execve`**，shell 就是 pty 的
  会话首进程。fork 形状依赖 payload 自己 `tcsetpgrp` 抢前台——bash 会，pwsh 无证据；
  实测见 [`poc/RESULTS.md`](./docs/plans/memo/execution-plane-20261207/poc/RESULTS.md)。
- 代价明确：`cd` / `export` / 历史在换会话时丢失；只在权限变化时支付。

---

## 3. 改哪些文件

**新增**：`blueprint-v6.ts`、`execution-plan.ts`、`plan-compile.ts`、`plan-rules.ts`、
`sandbox-provider/backend.ts`（适配器）、`pty-session.ts`、`pty-launcher.ts`。

**修改**：`blueprint/index.ts`（只认 v6）、`member-io-policy/compile.ts`（按成员选 lane）、
`product-assembly.ts`（按成员过滤 + 未消费对账 + P2 删除窄 lane 拒绝）、`install.ts`（逐工具面）、
`admission.ts`（删表）、`admission-port.mjs`（digest/代际）、`centre-install.mjs`
（挂载描述加 executor）、`member-execution.mjs`（代际统一 remount）、`terminal-pty.ts`
（plan + 启动器 + 会话键）、`subprocess.ts`（归因降级为提示）、
`landlock-prelauncher.py`（新增 `--pty-exec`）、`team-sandbox/profile.ts`（exec 白名单、多写根）、
`docs/trial/*.yaml` 与测试夹具（改 v6）。

**删除**：`TOOL_AXES`、`locatorOf` 的参数键表、PTY 路径上的宿主双层沙箱、
v3/v4/v5 解析路径、`capabilities` 块（P5）、`memberIoCeilings` 旁表（P0 并入成员）、
`migration-report.ts` 的 v3→v4 合成。

**不删**：ask/grant/receipt、realm、耐久事实、结算、崩溃恢复语义。

---

## 4. 分阶段（每阶段可独立合并/回退）

| 阶段 | 内容 | 门 |
| --- | --- | --- |
| P0 | plan 工件 + v6 语法 + 影子编译 + **PoC S-1**，无行为变更 | 全部蓝图 plan 投影与现有一致；S-1 通过 |
| P1 | subprocess 类切 plan（含 grep/glob 的逐工具 lane） | A1/A2/A6/A7/A10/A15 |
| P2 | **逐工具进程面** + `--pty-exec` + 后端适配器；删窄 lane 拒绝 | A3/A4/A10/A11/A17；BL-16/BL-17 改写后全绿 |
| P3 | FS/Web 消费同一 plan（含 web 逐模板 lane） | 等价性测试 + A13 |
| P4 | 删表、执行器来自挂载、去双层沙箱 | A5/A8 |
| P5 | 默认打开、删除 v3/v4/v5 解析路径 | 全量套件 + A12 + A14 |
| P6 | 运行时逐工具收窄（#855 D） | 收窄后 overlay `generation` 前推、受管 binding `revise`；**不换会话**、无新 revision；事实含工具身份 |

验收用例（含反向对照）见
[`03-MIGRATION-AND-ACCEPTANCE.md`](./docs/plans/memo/execution-plane-20261207/03-MIGRATION-AND-ACCEPTANCE.md) §3。

**可行性门**：P2 依赖 **PoC S-1**（同一成员两个受限进程面、互不越界，见 05 §6「PoC S-1 判据」）。
S-1 失败即停，P2 不启动，并回到 04 问题 9 重选 B/C。

---

## 5. 明确不做

- 不做调用级读意图预判（`$(...)`、变量、二进制：执行前不可知）。
- 不做“批准即扩权”：批准**不改变有效策略**（ceiling / lane / overlay 都不变）。
  但接受**调用级 plan**（`allowCells(E) ∪ (声明 ∩ askCells(E))`），否则 ask 区永远无法执行。
- **不做旧蓝图迁移**（v3/v4/v5 明确不支持，用户裁决 2026-12-08）。
- 不做 v6 的 `any` / `*` 通配。
- 不做 Windows/macOS 对等实现（v1 只承诺 Linux，见问题 6）。
- 不改宿主源码、不 import 私有 API、不使用 patch-package（`CORE PATCH BUDGET = 0`）。

---

## 6. 需要裁决的 11 个问题

见 [`04-OPEN-QUESTIONS.md`](./docs/plans/memo/execution-plane-20261207/04-OPEN-QUESTIONS.md)。
**2026-12-08 全部 11 个问题已裁决**：

| # | 结论 |
| --- | --- |
| 1 | 沙箱**适配器 + 可选后端**：能力集合 → 后端；`landlock` 默认，`mount` 仅 `hideSubtree` 且非 PTY |
| 2 | realm 级统一换会话为主，face 内快速路径不承诺 |
| 3 | 只回放 `cwd`，env 白名单不默认做 |
| 4 | realm 内提供直通 `sandbox` face，内层启动器是唯一沙箱 |
| 5 | **两类 ask**：进程级 ask 由 harness 在准入自动触发；权限 ask 由模型在 payload 声明（ask + 读/写范围 + 原因），范围须落在**有效策略**的 ask 区内（效应轴按分层优先、I/O 轴取交，运行时变更 = overlay 最高 `generation`）；无令牌；禁止调用内自动回退/提权，运行中显式提权合法；两类可合并为一次交互 |
| 6 | 只承诺 Linux，其他平台编译期拒绝 |
| 7 | 升 v6、不支持旧版、无迁移 |
| 8 | 逐工具 lane 各自独立，无继承/并集 |
| 9 | 每 process 工具一个面，**以 PoC S-1 为门** |
| 10 | PTY 不 fork，新增 `--pty-exec`，shell 即会话首进程 |
| 11 | `capabilities.permissions` 退役，改 `registry` + 成员选定子集 |

### 6.1 核查后新增的 13 个细化裁决点（详见 04 §补充裁决项 S1–S13，每项有七段说明）

| # | 结论 | 状态 |
| --- | --- | --- |
| S1 | 运行时**放宽**本轮接通（P6 三件事：读 `decisions` 三态 / 由 `E` 编译 plan / `R` 纳入 revision 材料；开关后） | **已裁 = B** |
| S2 | 信封**不加 `any`**；进程类 matcher 从"只准 `fingerprint`"放开为 `exact`/`subtree`/`fingerprint`（执行效果已由编译的 `exec` + 逐调用闸门承担） | **已裁 = 改写** |
| S3 | `policyState.set` 的 `cells` **改由蓝图闭合**（现状 client 给定、不与信封核对、不可审计）；切换接口只收状态名，格子只允许 `locked`/`{kind: deny}` | **已裁 = B** |
| S4 | **拆开**两个计数器：`instanceGeneration`（实例第几次创建）/ overlay `generation`（权限改过几次）；指纹材料变化 → 持久化版本号与缓存键失效一次，一次性迁移 + 双读过渡 | **已裁 = B** |
| S5 | 载体 = 新增产品工具 `permission_ask`，入参 = **权限请求 + 原因摘要 + 目标 `tool_call` 完整 payload**；批准后由 harness 经**同一条 dispatch** 执行内嵌调用**恰好一次**；无令牌、不可重放 | **已裁 = A（新形态）** |
| S6 | 有效权限合成 = **按操作坐标分层取胜**（历史已定，2026-08-29 最早出处），不是交集、不是并集、也不是"阶梯取小" | **已关闭（`10` 考古）** |
| S7 | 停止条件**按意图改写**："每个 process 类工具绑定各自一个独立面（兄弟 isolate 各注册一个 `terminals`）"；**同一链上**第二个 `terminals` 才算失败（字面判据会把已通过的实测判成失败） | **已裁 = B** |
| S8 | 并发归上游逐工具分类；**我们不新增加锁**、不做成员级 gate、不承诺并发收益；`bash∥grep` 在上游不可达 | **已答复（`11` 核查）** |
| S9 | `source` 改为**开放字符串**（只登记、不参与装配）；装配与限制**只看 `constraintMethod`**；`none` = 按宿主原路径执行、**装置不接管**（含作者给 `bash` 填 `none`，事实记 `governed: false`） | **已裁 = 新方案** |
| S10 | `leaderExceptions[]` **退役** → per member per tool 的 `members[].tools.<name>.route: self\|leader`（"这次调用不自己执行、交给 Leader 处理"）；拦截早于 ask 与计划编译，Leader 用**自己的**计划代执行；配额预检保留在解析期 | **已裁 = 新方案** |
| S11 | `operationClass` 槽位保留、**改名 `tool`**、删 7 值闭集常量（它不是分类器，只是"这条规则针对哪个工具"） | **已答复（`10` 考古）** |
| S12 | `capabilityPolicy` 收窄为 5 域 + deny only | **已裁 = A** |
| S13 | `requirements` **合并为一套结构化词汇**（`{requirementId,type,subjects,complete}`，六类 `type`）；退役 `{domain,name,optional}` 与 `teamRequirements` 名 | **已裁 = A** |

**第二轮两份新核查**（本轮新增）：

- `10-PERMISSION-VOCABULARY-ARCHAEOLOGY.md`——S6 的合成语义自 2026-08-29 起就定案为"分层取胜"，且被 9 处文档独立记载；`operationClass` 从 Alpha.3 引入起就是信封规则的**主语坐标**，今天有 4 套词表、24 个文件 221 处消费者。**净结论：S6 与 S11 都不是真问题**，真正要做的是"删掉 7 值闭集常量 + 修 2 处措辞残渣 + 补 1 份缺档"。
- `11-UPSTREAM-CONCURRENCY.md`——上游是"逐工具分类驱动的混合并发"（滚动池 10 + 独占屏障 + 有序提交）；**我们那三把锁是重复实现别人的契约，不是补缺口**（其中 `terminal.ts` 已标注退出产品路径，产品路径 `terminal-pty.ts` 零锁）。**净结论：不加锁；`bash∥grep` 并发从上验收条件里删除。**

**PoC S-1 的当前状态**：按 `09` 的源码核定与两项微实测，结论是**有条件可行**——
面早已按绑定存在（`install.ts:881/904`），真正断点是 `mount.ts:970-993` 跳过 process 类绑定的 IO realm；
Cordis 服务键是 `(serviceName, isolate label)`，兄弟 isolate 各挂一个 `terminals` 合法。
判据拆为 `S-1-src`（已有证据，通过）与 **`S-1-kernel`（Landlock 逐 face 实测，pending）**；
`S-1-kernel` 未过之前 P2 不启动。
停止条件已按 S7=B 改为**意图版**（"每个 process 类工具绑定各自一面；**同一链上**第二个 `terminals` 才算失败"），
因为按字面读（"一个 realm 只准挂一个终端服务"），实测结果——兄弟 isolate 各挂一个成功——会被判成失败。

---

## 7. 对上一轮审查意见的回应

| 意见 | 处置 |
| --- | --- |
| **B1** `toolLane` 没有作者侧载体 | **接受并升级为断代 + 结构重排**：v6 用 `registry`（词汇，无范围）+ `members[].tools`（选定子集与范围）表达；旧版不支持；#855 A/B/C/D 全部纳入本计划 |
| **B2** PTY 作业控制语义未定义 | **接受**；选定不 fork（`--pty-exec`），并给出微 PoC 实测与 A11 验收 |
| **C1** P1 是清理不是安全增量 | **接受**；03 每阶段标注“安全姿态是否变化”，P1 明说为控制面收拢 |
| **C2** 挂载描述是声明不是强制 | **接受**；新增 A9 面使用审计（影子编译期逐模块列出注入与直连） |
| **L1** #876 未修则 A4 语义为空 | **接受**；#876 列为 A4 的前置条件（`work-execution.ts` 的硬编码 `resumePossible`） |

对 C1 的一处更正：grep/glob 走的是 `ctx.subprocess` → PD-16 的受限子进程面
（PR #661，已合入 a1-cut），不是 `sandbox.confine`；结论（读轴已被内核强制）不变。

---

## 8. 测试计划

- **E1–E4**：等价性（plan vs EffectiveIo、provider 判定序列、开关关闭时字节级不变、v6 解析表）。
- **A1–A21**：见 03 §3，每条附“旧实现应当失败”的反向对照（A14 平台、A15 引用对账、A16 ask 竞态、A17 后端选择、A18–A21 两类 ask 的拒绝/越界/合并/重试）。
- **静态断言**：`admission` 模块内不存在按工具名的路径/轴表（A5）。
- **PoC**：S-1（逐工具进程面，P0 门，`09` + `poc/s1/`）；PTY 终端归属与沙箱后端能力（已完成，`poc/RESULTS.md`、`poc/RESULTS-SANDBOX.md`）。
- **文档级核查**：`07` 逐条给出权限层级的代码证据与 9 处文档矛盾；`08` 给出 ask 的合成真值表、payload、竞态与 11 个新拒绝码。
- **证据**：`dev/agent-workflow/evidence/execution-plane-20261207/`（实施阶段创建）。

---

## 9. 风险

| 风险 | 缓解 |
| --- | --- |
| 启动器握手污染 tty | 握手走 fd 3/文件，不走 stdout |
| 双层沙箱诊断困难 | 问题 4 的直通方案 |
| 后端能力缺失 | 编译期选后端；无后端覆盖即拒绝，不降级（禁网不依赖 bwrap） |
| 换会话丢状态 | 只回放 cwd；模型可见提示 |
| plan 编译开销 | 按代际缓存，P0 测预算 |
| **v6 断代中断既有实例** | 错误信息可操作；试用团队重建；不提供迁移（用户裁决） |
| **逐工具进程面不可行** | PoC S-1 先做；失败即停，P2 不启动 |
| **v6 作者负担**（工具清单必须写全） | P0 做新旧工具集合等价性对账；给出“registry 有、该成员没选”清单；不引入通配 |
| **运行时只收窄、不能放宽**（G1/G2） | S1 推荐 B：P6 必须把合并决策面接到生产读取器，否则文档口径降级为“放宽须改蓝图” |
| **`permission_ask` 是第 16 个产品工具** | 待 S5 裁决；若不接受，ask 区只能靠蓝图静态 allow 表达，模型侧无法申报 |
| **多面并发改变既有串行假设** | S8 推荐 A：per-session 锁不变；若产品要求成员级串行，需另立机制 |
| **拒绝码分散在四张表** | 02 §8 指定权威分布，新增码先查表；同义码禁止并存 |

---

## 10. 审查清单

- [ ] 是否同意“准入不预测、边界在执行器”这一职责划分？
- [ ] 是否同意“执行器类别来自挂载描述，而不是工具名表”？
- [ ] 是否同意 v6 断代（旧版蓝图不再支持、无迁移）？
- [ ] 是否同意“每个 process 工具一个 face”，并以 PoC S-1 作为 P2 的启动门？
- [ ] 是否同意 `registry` 只记“工具是什么”、成员记“选了什么、多大范围”？
- [ ] 是否同意沙箱适配器（`landlock` 默认 / `mount` 仅隐藏子树且不用于 PTY）？
- [ ] 是否同意 PTY 不 fork（`--pty-exec`），并以 A11 为关闭条件？
- [ ] 是否同意 #855 A/B/C/D 全部纳入本计划、不另开一轮？
- [ ] 11 个问题的裁决是否与 04 的裁决表一致？
- [ ] P0–P6 的粒度是否适合逐段合并与回退？
- [ ] 是否有遗漏的资产（事实、结算、ask/receipt、realm）需要在设计中保留？
- [ ] 是否接受 S1–S13 的推荐方案？特别是 S5（新增第 16 个产品工具）与 S7（S-1 判据放宽）。
- [ ] 是否接受“策略 plan”与“调用级 plan”两个对象、以及“批准不扩权但可定义调用上界”的口径？
- [ ] 是否接受 05 把 `process.programs`/`exec` 定为“编译器生成、作者不可声明”？
