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

### 开发用中心文档（`central/`，开发只读这一套）

| 文件 | 回答什么 |
| --- | --- |
| [`central/00-INDEX.md`](./central/00-INDEX.md) | 阅读顺序、权威边界、术语表、全篇共同约定 |
| [`central/01-BLUEPRINT-V6.md`](./central/01-BLUEPRINT-V6.md) | 蓝图 v6 语法权威：字段、闭集、错误码、完整示例 |
| [`central/02-EXECUTION-PLANE.md`](./central/02-EXECUTION-PLANE.md) | 一条调用在哪执行：五类执行器、逐绑定执行面、PTY、沙箱后端、执行计划 |
| [`central/03-POLICY-AND-PERMISSION.md`](./central/03-POLICY-AND-PERMISSION.md) | 允许/询问/禁止由哪一层决定；运行时改权限改的是什么 |
| [`central/04-ASK-AND-APPROVAL.md`](./central/04-ASK-AND-APPROVAL.md) | 两类询问、`permission_ask` 载体、批准即执行、审批路由 |
| [`central/05-DELIVERY-AND-ACCEPTANCE.md`](./central/05-DELIVERY-AND-ACCEPTANCE.md) | P0–P6 阶段、逐文件改动、A1–A27 验收、停止条件 |

### 过程档案（设计怎么来的，开发不需要读）

| 文件 | 回答什么 |
| --- | --- |
| [`01-EXECUTION-ARCHITECTURE.md`](./01-EXECUTION-ARCHITECTURE.md) | 目标调用链逐步展开；五类执行器的时序；PTY 会话生命周期、终端归属（不 fork）与状态回放；六条不变量 |
| [`02-POLICY-MODEL.md`](./02-POLICY-MODEL.md) | `ExecutionPlan` 字段与编译规则；沙箱适配器（`landlock` 默认 / `mount` 可选）与表达能力矩阵；运行时白名单；已知漏洞表 |
| [`03-MIGRATION-AND-ACCEPTANCE.md`](./03-MIGRATION-AND-ACCEPTANCE.md) | 与 a1-cut 的逐文件差异；P0–P6 阶段与回退；验收用例 A1–A21 与 E1–E4；风险账本 |
| [`04-OPEN-QUESTIONS.md`](./04-OPEN-QUESTIONS.md) | 11 个主问题（**2026-12-08 全部裁决**）+ **补充裁决项 S1–S13**（每项自带证据、选项与代价，可独立裁决；S3/S4/S7/S9/S10/S12 已改写成大白话版）。当前状态：**S1–S13 全部落定**（S1=B、S2=进程类 matcher 放开、S3=B、S4=B、S5=payload 载体、S7=B、S9=开放 source、S10=per-member route、S12=A、S13=A 合并；S8 已答 `11`、S11 已答 `10`、S6 经 `10` 确认历史已定） |
| [`05-BLUEPRINT-V6.md`](./05-BLUEPRINT-V6.md) | v6 语法（`registry` + `teamTemplate`）与校验、断代理由与代价、逐工具进程面（PoC S-1）、运行时逐工具收窄 |
| [`07-PERMISSION-AUTHORITY.md`](./07-PERMISSION-AUTHORITY.md) | 权限层级的**代码事实核定**（八层三轴）：谁能改、写在哪、生效点、哪些必须开新团队；现状缺口与文档矛盾清单 |
| [`08-ASK-MODEL.md`](./08-ASK-MODEL.md) | 两类 `ask` 的完整机制：合成算法与真值表、payload、竞态、合并交互、事实与审计、PTY 不精确性、反例与拒绝码 |
| [`10-PERMISSION-VOCABULARY-ARCHAEOLOGY.md`](./10-PERMISSION-VOCABULARY-ARCHAEOLOGY.md) | 考古：**有效权限合成算法**（分层取胜，最早出处 2026-08-29）与 **`operationClass` 的来世今生**（四套词表、24 文件 221 处消费者、删字段 vs 删闭集）。结论是"S6 与 S11 都是伪问题"，并诊断了文档系统为何读到自相矛盾 |
| [`11-UPSTREAM-CONCURRENCY.md`](./11-UPSTREAM-CONCURRENCY.md) | 核查：**上游并发机制**（逐工具 `isConcurrencySafe` 分类、滚动池 10、独占屏障、有序提交）；我们的锁是重复实现而非补缺口；`bash∥grep` 在上游不可达；成员级锁**不要** |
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
| **两个取小不是一回事**：外层封顶是 `E(c)=min(C(c), laneVal(c))`（两轴求小；运行时对 lane 覆盖即替换）；而**效应轴的分层合成是"分层取胜"**（第一个含匹配普通规则的层决定，同层 `deny>ask>allow`），**不是交集、不是并集、不是阶梯取小**——`10` 已考古到 2026-08-29 的最早出处。批准不扩权，但声明 + 批准定义**调用级 plan** | `08` §1、`02` §5.2、`10` §1、`03` §5 |
| **PoC S-1 有条件可行**：面早已按绑定存在，真断点是 `mount.ts:970-993`；判据拆 `S-1-src`（过）/ `S-1-kernel`（pending） | `09`、`05` §4.3、`04` S7 |
| 拒绝码分散在四张表，新增码先查表；平台与后端不可用是两个码 | `02` §8 |

---

## 2026-12-08 裁决轮（第二轮：口头裁决 + 两份新核查）

| 裁决 | 内容 | 落点 |
| --- | --- | --- |
| **S1 = B** | 运行时放宽**本轮接通**：P6 把"读 decisions 三态 + 由 `E` 编译 plan + 把 `R` 纳入 revision 材料"三件事一起做，放在开关后 | `07` G1/G2、`03` P6、`05` §2.13 |
| **S2 = 改写** | **不加 `any`**，但进程类 matcher 从"只准 `fingerprint`"放开为 `exact`/`subtree`/`fingerprint`（原限制的唯一理由是执行效果当时无法约束，现已由 §2.14 编译的 `exec` + 逐调用闸门承担） | `05` §2.7.5、§7、`04` S2 |
| **S12 = A** | `capabilityPolicy` 收窄为 5 域 + **deny only**，`allow` 解析期拒绝 | `05` §2.10、`04` S12 |
| **S3 = B** | `policyStates[*].cells` **写进蓝图**（档位的名字与内容同源，可审计）；切换接口只收状态名，带格子直接拒绝；格子只允许 `locked` / `{kind: deny}` | `05` §2.8、`04` S3、`03` §3 |
| **S4 = B** | **现在就拆**两个计数器：`instanceGeneration`（成员实例第几次创建）与 overlay `generation`（权限改过几次）不再复用；代价是指纹材料变化 → 已持久化版本号/缓存键失效一次，需一次性迁移 + 双读过渡（`legacy-generation-reuse`） | `05` §2.13、`04` S4、`03` P6、`07` G7 |
| **S5 = A（新形态）** | 载体 `permission_ask` = 权限请求 + 原因摘要 + **目标 `tool_call` 完整 payload**；批准后 harness **直接执行**内嵌调用恰好一次。**没有令牌、不可重放**，同步模型不变 | `08`（全量重写）、`02` §5.2、`03` §1.1/§3 |
| **S11 = 答复** | 槽位**保留**（规则必须有主语），字段**改名 `operationClass` → `tool`**，删掉 7 值闭集常量 | `05` §2.7/§2.7.5、`04` S11、`10` §3.2 |
| **S6 = 关闭** | 合成语义**历史上早已定案**（分层取胜）；`04` 原来的"阶梯取小"是误称 | `04` S6、`05` §0.1、`10` §1 |
| **S8 = 答复** | 并发归上游分类；**我们不新增加锁**、不做成员级 gate、**不承诺并发收益**；"`bash∥grep` 并发"从上验收条件里删除 | `04` S8、`05` §0.1、`09` §2.2、`01` §5、`11` |
| **S7 = B** | PoC S-1 的停止条件**按意图改写**：判据 = "每个 process 类工具绑定各自获得一个独立面（兄弟 isolate 各注册一个 `terminals`）"，**同一链上**第二個 `terminals` 才算失败。字面判据会把已通过的实测判成失败 | `09` §1、`03` P2、`05` §0.1 |
| **S9 = 新方案** | `source` 改为**开放字符串**（只做登记说明，不参与装配、不校验）；装配与限制**只看 `constraintMethod`**：`fs` / `subprocess` / `pty` / **`none` = 按宿主原路径执行、装置不接管**（作者给 `bash` 填 `none` 就是放弃管制，事实记 `governed: false`） | `05` §2.3、`04` S9、`03` §3、`07` |
| **S13 = A** | `requirements` 只留一套结构化词汇（`{requirementId, type, subjects, complete}`，六类 `type`）；退役 `{domain,name,optional}` 与 `teamRequirements` 名 | `05` §2.11、`04` S13 |
| **S10 = 新方案** | `leaderExceptions[]` **退役**；改为 **per member per tool** 的 `members[].tools.<name>.route: self\|leader`——意思是"这个成员的这次调用**不自己执行、直接交给 Leader 处理**"；拦截在 guard pre-execute，早于 ask 与计划编译；Leader 用**自己的**计划代执行。配额预检那一半保留在解析期 | `05` §2.5.1/§2.12、`04` S10、`02`、`03` §3 |

两份新核查的净效果：**S6/S11/S8 三个"看起来要裁决"的问题，其实都是"当期提案没读历史"**（`10` §4 对这一点的诊断是本轮最重要的产出之一）。

---

## 与既有计划的关系

- 本文是 **UTE-P0（`docs/plans/memo/ute-p0-20261121`）之后**的“执行侧”设计输入：
  P0 回答“删哪些、留哪些”，本文回答“留下的那套怎么执行”。
- 本文**承接 #855**（`(成员模板, 工具) → io` 载体缺失）的全部工作包，并把它升格为
  蓝图 v6 断代 + 逐工具进程面 + 运行时逐工具收窄；#855 不再单独排期。
- 它不修改 `docs/plans/active/alpha5-sandbox-first/` 的任何当前态文件；
  是否升级为当期计划，由审查后的裁决决定。
