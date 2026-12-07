# 执行面重构：一次编译，两种执行器（2026-12-07）

> **Status: DESIGN PROPOSAL / DECISION INPUT.** 本目录不改产品代码、不改当前权威指针、
> 不删除任何模块、不产生新的 Alpha 编号。它只回答一个问题：
> **下一版工具调用的控制架构应该长什么样。**
>
> 审查通过后，实施按 [`03-MIGRATION-AND-ACCEPTANCE.md`](./03-MIGRATION-AND-ACCEPTANCE.md)
> 的分阶段顺序进行，每一阶段可整体回退（revert 该阶段的提交区间）。

- 设计基线：`origin/vnext/a1-cut` @ `6bd11edb9`（R158，2026-12-06）。
- 本目录所在分支基于该基线，仅为按同一棵树审阅；文档内容与代码无运行时依赖。
- 当前 checkout（`master`）不含 A1 cut，请勿用 `master` 的模块名核对本文引用。

---

## 一句话

现在的架构在执行前问：

> **“这次带这些参数的调用，允不允许执行？”**

提案改成先问：

> **“这次执行的环境应该长什么样？”** —— 先把环境造出来，再让工具在里面跑。

---

## 三条观察（问题从哪来）

**观察 1：控制点按工具名枚举。**
`packages/runtime/src/plugin/vnext/admission.ts` 里有一张 `TOOL_AXES` 表，把 13 个工具名
映射到 4 条轴（`fs.read` / `fs.write` / `net.fetch` / `process.exec`），再用 `locatorOf`
按工具名去猜参数键（`path` / `pattern` / `cwd`）。表里没有的名字一律拒绝。
新增一种工具必须改这张表。这是**预测**，不是**强制**。

**观察 2：有进程的工具本该用沙箱，却仍在用参数检查。**
`grep` / `glob` / `bash` 都会拉起真实进程。让进程**看不见**某个目录，比在执行前猜
“它可能会读哪个目录”可靠得多。当前的 `grep` 已经有一半这么做了（受限 subprocess face
在 spawn 前做声明式归因 + Landlock profile），但 `bash` 这一半没有接上。

**观察 3：PTY 的沙箱没有读轴，而且表达能力只有“一个写根”。**
现在 bash 用的是**宿主**沙箱（`packages/sandbox/sandbox-local`），它的实现是
`--ro-bind / /`：**整个硬盘挂成只读、全部可读**，只限制写。策略模型也只有
“一个模式 + 一个可写根”（`terminal-pty.ts#narrowSandboxPolicy` 只挑“包含当前目录的
最深写目录”）。所以“读 A、写 B 和 C”这件事，今天在策略层就表达不出来——不是被拒绝，
是**没有字段可写**。

---

## 提案（四句话）

1. **一个编译器。** 把 `member ceiling ∩ tool lane` 编译成一份不可变的
   **`ExecutionPlan`**：可见性（读/写/可执行/运行时白名单）、网络、进程、预算、身份、代际。
2. **两种执行器。** 有进程的工具（subprocess / PTY）由 plan 决定**造一个什么样的沙箱**；
   没进程的工具（FS / Web）由 plan 决定**换一个什么样的 provider 实现**。
3. **准入层降级。** `tools/pre-execute` 只保留授权、记账、`ask` 交互；
   **不再承担“预测读集合”的安全职责**。安全边界永远在沙箱或 provider。
4. **执行器类别来自挂载，不来自查表。** 一个工具被挂进哪个 realm、注入了哪些 face，
   就决定了它属于哪一类。`TOOL_AXES` 与 `locatorOf` 删除；新增工具不需要改准入代码。

---

## 文档

| 文件 | 回答什么 |
| --- | --- |
| [`01-EXECUTION-ARCHITECTURE.md`](./01-EXECUTION-ARCHITECTURE.md) | 目标调用链逐步展开；四类执行器的时序；PTY 会话生命周期与状态回放；五条不变量 |
| [`02-POLICY-MODEL.md`](./02-POLICY-MODEL.md) | `ExecutionPlan` 字段与编译规则；Landlock 与 mount namespace 的表达能力矩阵；运行时白名单；已知漏洞表 |
| [`03-MIGRATION-AND-ACCEPTANCE.md`](./03-MIGRATION-AND-ACCEPTANCE.md) | 与 a1-cut 的逐文件差异；P0–P5 阶段与回退；验收用例 A1–A8；风险账本 |
| [`04-OPEN-QUESTIONS.md`](./04-OPEN-QUESTIONS.md) | 需要裁决的 8 个问题，每个含背景、选项、推荐与影响 |
| [`PR-BODY.md`](./PR-BODY.md) | PR 描述正文（可直接粘贴） |

---

## 不变的部分

- `EffectiveIO ⊆ AgentCeiling ∩ ToolRestriction` 的两轴法则不变。
- realm（隔离的服务房间）仍是 FS / Web 类**唯一**可行的控制手段（它们没有进程可沙箱化）。
- 耐久事实、结算、`RUNNING → UNKNOWN` 的崩溃恢复语义不变。
- `CORE PATCH BUDGET = 0`：全部通过公开 seam 完成，不改宿主源码、不 import 私有 API。

---

## 本提案明确**不**解决的问题

| 不解决 | 原因 |
| --- | --- |
| 调用级读意图预判（“这条命令会读哪些文件”） | 一条 shell 命令的读集合由运行时程序决定，执行前不可知 |
| 同一可见集合内的动态读（脚本在 A 内读什么） | 这是脚本的自由；A 本身就是授权范围 |
| 硬链接 / `/proc/<pid>/fd` 的内容走私 | 按路径检查无法识别 inode 来源；见 02 的漏洞表 |
| `chmod` 的越权修改 | Landlock 对同 uid 属主不中介；见 02 |
| Windows / macOS 的对等能力 | v1 只承诺 Linux；其他平台见 04 问题 6 |

---

## 与既有计划的关系

- 本文是 **UTE-P0（`docs/plans/memo/ute-p0-20261121`）之后**的“执行侧”设计输入：
  P0 回答“删哪些、留哪些”，本文回答“留下的那套怎么执行”。
- 它不修改 `docs/plans/active/alpha5-sandbox-first/` 的任何当前态文件；
  是否升级为当期计划，由审查后的裁决决定。
