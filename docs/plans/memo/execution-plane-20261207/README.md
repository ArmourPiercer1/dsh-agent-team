# 执行面重构：一次编译，两种执行器（2026-12-07，修订 2026-12-08）

> **Status: DESIGN PROPOSAL / DECISION INPUT.** 本目录不改产品代码、不改当前权威指针、
> 不删除任何模块、不产生新的 Alpha 编号。它只回答一个问题：
> **下一版工具调用的控制架构应该长什么样。**
>
> **2026-12-08 范围裁决**：本提案同时承担**蓝图 v6 断代**（旧版蓝图明确不再支持）与
> #855 的全部工作包（载体 / 逐绑定进程面 / grep·glob 接入 / 运行时逐工具收窄）。
> #855 不另开一轮：它只解决“写得出来”，留下“执行面不接”的半截，会重演同一类缺陷。
>
> 审查通过后，实施按 [`03-MIGRATION-AND-ACCEPTANCE.md`](./03-MIGRATION-AND-ACCEPTANCE.md)
> 的 P0–P6 顺序进行，每一阶段可整体回退（revert 该阶段的提交区间）。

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

## 提案（五句话）

1. **补上语法缺的那一维，并把词汇和权限拆开。** 蓝图升到 **v6**：顶层 `registry` 只登记
   “工具/技能/MCP 是什么”（`name`/`source`/`effect`/`constraintMethod`，**不带范围**），
   `teamTemplate.members[]` 各自选子集并声明范围，把“同一成员内不同工具各自收窄”写进语法；
   `capabilities.permissions` 退役；**旧版蓝图不再支持**（解析期拒绝，无迁移、无退化映射）。
2. **一个编译器。** 把 `ceiling(member) ∩ lane(member, tool)` 编译成一份不可变的
   **`ExecutionPlan`**：可见性（读/写/可执行/运行时白名单）、网络、进程、预算、身份、代际。
3. **两种执行器。** 有进程的工具（subprocess / PTY）由 plan 决定**造一个什么样的沙箱**；
   没进程的工具（FS / Web）由 plan 决定**换一个什么样的 provider 实现**。
4. **准入层降级。** `tools/pre-execute` 只保留授权、记账、`ask` 交互；
   **不再承担“预测读集合”的安全职责**。安全边界永远在沙箱或 provider。
5. **执行器类别来自挂载，不来自查表。** 一个工具被挂进哪个 realm、注入了哪些 face，
   就决定了它属于哪一类。`TOOL_AXES` 与 `locatorOf` 删除；新增工具不需要改准入代码。

---

## 文档

| 文件 | 回答什么 |
| --- | --- |
| [`01-EXECUTION-ARCHITECTURE.md`](./01-EXECUTION-ARCHITECTURE.md) | 目标调用链逐步展开；五类执行器的时序；PTY 会话生命周期、终端归属（不 fork）与状态回放；六条不变量 |
| [`02-POLICY-MODEL.md`](./02-POLICY-MODEL.md) | `ExecutionPlan` 字段与编译规则；沙箱适配器（`landlock` 默认 / `mount` 可选）与表达能力矩阵；运行时白名单；已知漏洞表 |
| [`03-MIGRATION-AND-ACCEPTANCE.md`](./03-MIGRATION-AND-ACCEPTANCE.md) | 与 a1-cut 的逐文件差异；P0–P6 阶段与回退；验收用例 A1–A21 与 E1–E4；风险账本 |
| [`04-OPEN-QUESTIONS.md`](./04-OPEN-QUESTIONS.md) | 11 个主问题（**2026-12-08 全部裁决**）+ **补充裁决项 S1–S13**（每项七段：现状证据 → 为什么现在裁 → 选项与工作量 → 推荐 → 反方论点 → 选错代价 → 判断标准） |
| [`05-BLUEPRINT-V6.md`](./05-BLUEPRINT-V6.md) | v6 语法（`registry` + `teamTemplate`）与校验、断代理由与代价、逐工具进程面（PoC S-1）、运行时逐工具收窄 |
| [`07-PERMISSION-AUTHORITY.md`](./07-PERMISSION-AUTHORITY.md) | 权限层级的**代码事实核定**（八层三轴）：谁能改、写在哪、生效点、哪些必须开新团队；现状缺口与文档矛盾清单 |
| [`08-ASK-MODEL.md`](./08-ASK-MODEL.md) | 两类 `ask` 的完整机制：合成算法与真值表、payload、竞态、合并交互、事实与审计、PTY 不精确性、反例与拒绝码 |
| [`09-POC-S1-FEASIBILITY.md`](./09-POC-S1-FEASIBILITY.md) | PoC S-1 可行性预研：逐绑定面已存在、Cordis isolate 键实测、真正断点 `mount.ts:970-993`、会失败的测试清单 |
| [`poc/RESULTS.md`](./poc/RESULTS.md) | PTY 终端归属的微 PoC 实测：fork 与不 fork 两种形状的原样输出与选择依据 |
| [`poc/RESULTS-SANDBOX.md`](./poc/RESULTS-SANDBOX.md) | 沙箱后端实测：bwrap 的隐藏子树能力、bwrap 用作 PTY 时的进程归属 |
| [`PR-BODY.md`](./PR-BODY.md) | PR 描述正文（可直接粘贴） |

---

## 不变的部分

- `EffectiveIO ⊆ AgentCeiling ∩ ToolRestriction` 的两轴法则不变；v6 只是把
  `ToolRestriction` 的 **member 维度**补回实现——公式本来就是 `ToolRestriction(member, tool)`。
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
| 旧蓝图（v3/v4/v5）的迁移 | 用户裁决：明确不再支持，解析期拒绝（04 问题 7） |

---

## 2026-12-08 核查轮（三份新文档改变了什么）

作细化的三个子任务各自独立核查后，本目录新增 `07`–`09`，并把它们的结论写回了 `01`–`05`：

| 结论 | 落点 |
| --- | --- |
| **权限是八层三轴，运行期唯一可写的是 L6（成员 overlay 代际）**；区间内的调整立即生效，**不产生**新 revision / 新团队 / 新会话 | `07` §1、`02` §5.1.1、`05` §2.13 |
| **两个缺口**：live 路径只让收窄生效（G1），能表达 allow/ask 的合并决策面没有生产消费者（G2） | `07` §4、`04` S1、`03` P6 门 |
| **ask 的合成是两次取小**（`E(c)=min(C(c), laneVal(c))`，运行时对 lane 覆盖即替换）；批准不扩权，但声明 + 批准定义**调用级 plan** | `08` §1、`02` §5.2、`01` §4、`03` §5 |
| **PoC S-1 有条件可行**：面早已按绑定存在，真断点是 `mount.ts:970-993`；判据拆 `S-1-src`（过）/ `S-1-kernel`（pending） | `09`、`05` §4.3、`04` S7 |
| 拒绝码分散在四张表，新增码先查表；平台与后端不可用是两个码 | `02` §8 |

---

## 与既有计划的关系

- 本文是 **UTE-P0（`docs/plans/memo/ute-p0-20261121`）之后**的“执行侧”设计输入：
  P0 回答“删哪些、留哪些”，本文回答“留下的那套怎么执行”。
- 本文**承接 #855**（`(成员模板, 工具) → io` 载体缺失）的全部工作包，并把它升格为
  蓝图 v6 断代 + 逐工具进程面 + 运行时逐工具收窄；#855 不再单独排期。
- 它不修改 `docs/plans/active/alpha5-sandbox-first/` 的任何当前态文件；
  是否升级为当期计划，由审查后的裁决决定。
