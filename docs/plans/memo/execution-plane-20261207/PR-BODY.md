# 设计提案：执行面重构 —— 一次编译，两种执行器（v6 断代 + #855 全量）

> 本 PR **只新增/修订设计文档**，不改任何产品代码、不改权威指针、不删模块。
> 目的是把“下一版工具调用控制架构”讲清楚，供审查与迭代；裁决后按文档里的 P0–P6 分阶段实施。
>
> **2026-12-08 范围更新（回应审查 + 用户裁决）**：
> 蓝图升到 **v6**（`toolBindings` 增加必填 `memberTemplateId`），**旧版蓝图明确不再支持**；
> #855 的 A/B/C/D 全部纳入本计划，#855 不另开一轮；PTY 采用**不 fork** 的 `--pty-exec` 臂。

- 设计基线：`origin/vnext/a1-cut` @ `6bd11edb9`（R158）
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

1. **补上语法缺的那一维（蓝图 v6）**：`toolBindings[]` 增加必填 `memberTemplateId`，
   闭集引用本蓝图的模板；`EffectiveIO = ceiling(template) ∩ lane(template, tool)`。
   **旧版蓝图（v3/v4/v5）解析期拒绝**，无迁移、无退化映射、无 `legacy: true`；
   v3→v4 的 `toolBindings` 合成路径一并删除。
2. **一个编译器**：`ceiling(template) ∩ lane(template, tool) → ExecutionPlan`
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

- **每个 process 类 binding 一个受限面**，lane 来自该 binding（不再是“每成员一面、策略=ceiling”）。
- 会话键 = `(member, toolBinding, planDigest)`；同 digest 复用，不同则换。
- 换会话流程：`drain（等在途命令）→ snapshot（cwd）→ terminate → spawn(new plan) → replay → send`。
- **终端只有一个所有者**：启动器新增 `--pty-exec`，自锁后**原地 `execve`**，shell 就是 pty 的
  会话首进程。fork 形状依赖 payload 自己 `tcsetpgrp` 抢前台——bash 会，pwsh 无证据；
  实测见 [`poc/RESULTS.md`](./docs/plans/memo/execution-plane-20261207/poc/RESULTS.md)。
- 代价明确：`cd` / `export` / 历史在换会话时丢失；只在权限变化时支付。

---

## 3. 改哪些文件

**新增**：`blueprint-v6.ts`、`execution-plan.ts`、`plan-compile.ts`、`plan-rules.ts`、
`pty-session.ts`、`pty-launcher.ts`。

**修改**：`blueprint/index.ts`（只认 v6）、`member-io-policy/compile.ts`（按模板选 binding）、
`product-assembly.ts`（按模板过滤 + 未消费对账 + P2 删除窄 lane 拒绝）、`install.ts`（逐绑定面）、
`admission.ts`（删表）、`admission-port.mjs`（digest/代际）、`centre-install.mjs`
（挂载描述加 executor）、`member-execution.mjs`（代际统一 remount）、`terminal-pty.ts`
（plan + 启动器 + 会话键）、`subprocess.ts`（归因降级为提示）、
`landlock-prelauncher.py`（新增 `--pty-exec`）、`team-sandbox/profile.ts`（exec 白名单、多写根）、
`docs/trial/*.yaml` 与测试夹具（改 v6）。

**删除**：`TOOL_AXES`、`locatorOf` 的参数键表、PTY 路径上的宿主双层沙箱、
v3/v4/v5 解析路径、`migration-report.ts` 的 v3→v4 合成。

**不删**：ask/grant/receipt、realm、耐久事实、结算、崩溃恢复语义。

---

## 4. 分阶段（每阶段可独立合并/回退）

| 阶段 | 内容 | 门 |
| --- | --- | --- |
| P0 | plan 工件 + v6 语法 + 影子编译 + **PoC S-1**，无行为变更 | 全部蓝图 plan 投影与现有一致；S-1 通过 |
| P1 | subprocess 类切 plan（含 grep/glob 的 binding lane） | A1/A2/A6/A7/A10 |
| P2 | **逐绑定进程面** + `--pty-exec`；删窄 lane 拒绝 | A3/A4/A10/A11；BL-16/BL-17 改写后全绿 |
| P3 | FS/Web 消费同一 plan（含 web 逐模板 lane） | 等价性测试 + A13 |
| P4 | 删表、执行器来自挂载、去双层沙箱 | A5/A8 |
| P5 | 默认打开、删除 v3/v4/v5 解析路径 | 全量套件 + A12 |
| P6 | 运行时逐工具收窄（#855 D） | 收窄后换会话、事实含 binding 与新 revision |

验收用例（含反向对照）见
[`03-MIGRATION-AND-ACCEPTANCE.md`](./docs/plans/memo/execution-plane-20261207/03-MIGRATION-AND-ACCEPTANCE.md) §3。

**可行性门**：P2 依赖 **PoC S-1**（同一成员两个受限进程面、互不越界，见 05 §4.3）。
S-1 失败即停，P2 不启动，并回到 04 问题 9 重选 B/C。

---

## 5. 明确不做

- 不做调用级读意图预判（`$(...)`、变量、二进制：执行前不可知）。
- 不做“批准即扩权”（批准只解除暂停，不改变 plan）。
- **不做旧蓝图迁移**（v3/v4/v5 明确不支持，用户裁决 2026-12-08）。
- 不做 v6 的 `any` / `*` 通配。
- 不做 Windows/macOS 对等实现（v1 只承诺 Linux，见问题 6）。
- 不改宿主源码、不 import 私有 API、不使用 patch-package（`CORE PATCH BUDGET = 0`）。

---

## 6. 需要裁决的 11 个问题

见 [`04-OPEN-QUESTIONS.md`](./docs/plans/memo/execution-plane-20261207/04-OPEN-QUESTIONS.md)。已裁决：

- **7（已裁决）**：旧蓝图升 v6、不支持旧版、无迁移。
- **8（随 v6 解决）**：逐工具 lane 各自独立，无继承/并集；文档说明。
- **10（已裁决）**：PTY 不 fork，新增 `--pty-exec`，shell 即会话首进程。

待裁决：

1. confiner 后端：推荐 Landlock 默认 + mount 按需，能力不足则拒绝。
2. PTY 换会话触发点：推荐 realm 级统一，face 内换作为优化。
3. 换会话回放：推荐只回放 `cwd` + 模型可见提示。
4. 宿主双层沙箱：推荐 realm 内直通 `sandbox` face，只留内层。
5. `ask` 位置：推荐进程级在准入、路径级在 provider。
6. 平台：推荐 v1 仅 Linux，其他平台拒绝 governed PTY。
9. 逐绑定进程面：推荐每 binding 一面，**以 PoC S-1 结论为准**。
11. `grep`/`glob` 能否被 binding 点名：推荐按“是否被挂载消费”对账，PoC S-1 第 4 步验证。

---

## 7. 对上一轮审查意见的回应

| 意见 | 处置 |
| --- | --- |
| **B1** `toolLane` 没有作者侧载体 | **接受并升级为断代**：v6 增加 `memberTemplateId`，旧版不支持；#855 A/B/C/D 全部纳入本计划 |
| **B2** PTY 作业控制语义未定义 | **接受**；选定不 fork（`--pty-exec`），并给出微 PoC 实测与 A11 验收 |
| **C1** P1 是清理不是安全增量 | **接受**；03 每阶段标注“安全姿态是否变化”，P1 明说为控制面收拢 |
| **C2** 挂载描述是声明不是强制 | **接受**；新增 A9 面使用审计（影子编译期逐模块列出注入与直连） |
| **L1** #876 未修则 A4 语义为空 | **接受**；#876 列为 A4 的前置条件（`work-execution.ts` 的硬编码 `resumePossible`） |

对 C1 的一处更正：grep/glob 走的是 `ctx.subprocess` → PD-16 的受限子进程面
（PR #661，已合入 a1-cut），不是 `sandbox.confine`；结论（读轴已被内核强制）不变。

---

## 8. 测试计划

- **E1–E4**：等价性（plan vs EffectiveIo、provider 判定序列、开关关闭时字节级不变、v6 解析表）。
- **A1–A13**：见 03 §3，每条附“旧实现应当失败”的反向对照。
- **静态断言**：`admission` 模块内不存在按工具名的路径/轴表（A5）。
- **PoC**：S-1（逐绑定进程面，P0 门）、PTY 终端归属（已完成，`poc/RESULTS.md`）。
- **证据**：`dev/agent-workflow/evidence/execution-plane-20261207/`（实施阶段创建）。

---

## 9. 风险

| 风险 | 缓解 |
| --- | --- |
| 启动器握手污染 tty | 握手走 fd 3/文件，不走 stdout |
| 双层沙箱诊断困难 | 问题 4 的直通方案 |
| bwrap/Landlock 缺失 | 探测后拒绝，不降级 |
| 换会话丢状态 | 只回放 cwd；模型可见提示 |
| plan 编译开销 | 按代际缓存，P0 测预算 |
| **v6 断代中断既有实例** | 错误信息可操作；试用团队重建；不提供迁移（用户裁决） |
| **逐绑定进程面不可行** | PoC S-1 先做；失败即停，P2 不启动 |
| **v6 作者负担** | 校验器给出缺失 binding 清单；不引入通配 |

---

## 10. 审查清单

- [ ] 是否同意“准入不预测、边界在执行器”这一职责划分？
- [ ] 是否同意“执行器类别来自挂载描述，而不是工具名表”？
- [ ] 是否同意 v6 断代（旧版蓝图不再支持、无迁移）？
- [ ] 是否同意“每 binding 一个 process face”，并以 PoC S-1 作为 P2 的启动门？
- [ ] 是否同意 PTY 不 fork（`--pty-exec`），并以 A11 为关闭条件？
- [ ] 是否同意 #855 A/B/C/D 全部纳入本计划、不另开一轮？
- [ ] 11 个待裁决问题是否逐条给出结论？
- [ ] P0–P6 的粒度是否适合逐段合并与回退？
- [ ] 是否有遗漏的资产（事实、结算、ask/receipt、realm）需要在设计中保留？
