# 01 — 目标调用架构

> 本文描述“实施完成后”一次工具调用应该怎样流动。所有代码符号名都是**提案名**，
> 不是现状；现状对照见 `03-MIGRATION-AND-ACCEPTANCE.md`。
>
> 阅读顺序：§1 全局图 → §2 五类执行器 → §3 各类时序 → §4 准入层的新职责 →
> §5 不变量 → §6 事实与失败。

---

## 1. 全局图

```text
模型发出一次工具调用 tool(args)
        │
        ▼
[1] centre.resolveBinding(agent, callId)
        │   身份：member / session / instanceGeneration / toolBinding / policyRevision
        ▼
[2] plan = planCache.get(binding, toolBinding)
        │   缺失或代际过期 → PlanCompiler.compile(ceiling ∩ toolLane) → ExecutionPlan
        │   plan 不可变、带 digest、带代际
        ▼
[3] admission.preExecute（tools/pre-execute）
        │   只回答四件事：身份对不对、代际新不新、进程轴允不允许、网络声明够不够
        │   需要时发起 ask（耐久请求 + 一次性 grant）
        │   写 AdmissionFact（含 planDigest）
        │   ★ 不预测“这条命令会读哪些路径”
        ▼
[4] executor = mountDescriptor(tool).executor
        │   ★ 来自“它被挂载时装了什么”，不来自工具名查表
        │
        ├── sandbox-process ──▶ [5a] 按 plan 造沙箱 → spawn(argv) → 等退出
        ├── sandbox-pty     ──▶ [5b] 取/建会话（planDigest 相同则复用）→ 发送命令 → 等标记
        ├── provider-substitute ▶ [5c] 宿主 body 在 realm 内跑 → provider guard 按真实目标判定
        ├── in-process      ──▶ [5d] centre 自己的权限（Leader-only、ControlService…）
        └── mcp-gateway     ──▶ [5e] 网关按 server 授权 + 网络轴
        │
        ▼
[6] tools/execute
        │   receipt 交付；批准证据追加到结果（R158-D2 语义保留）
        ▼
[7] settle
            ExecutionFact（planDigest + exit/settlement）；失败 → UNKNOWN，绝不重放
```

与现状的差别只有四处，但都是根本性的：

| 现状 | 目标 |
| --- | --- |
| `admission.ts` 用 `TOOL_AXES` + `locatorOf` 猜每条轴和每个路径 | 准入不猜；轴与路径由 `ExecutionPlan` 声明，由执行器强制 |
| 所有工具走同一套“参数检查 + provider 替换” | 按“有没有进程”分流：有进程用沙箱，没进程用 provider |
| 工具权限挂在工具字段下、全队共享一张表，进程类窄 lane 被装配层拒绝 | 蓝图 v6：`registry` 只记“工具是什么”，成员按 `(成员, 工具)` 声明范围；每个 process 工具一个受限面 |
| PTY 用宿主沙箱（整盘只读、无读轴、单写根） | PTY 用 Team 自己的受限启动器，plan 决定可见性 |

---

## 2. 五类执行器

分类的**唯一依据**是“这次调用会不会创建进程、进程归谁管”，不是工具名。

| 执行器 | 什么时候用 | 强制手段 | 例子 |
| --- | --- | --- | --- |
| `sandbox-process` | 工具每次调用拉起一个短命子进程 | 每次 spawn 一个沙箱（读白名单、写根、可执行白名单、netns） | `grep`、`glob`、`run_code`、`pwsh`（非持久） |
| `sandbox-pty` | 工具把命令写进一个长期存活的终端 | 每个 process 工具一个面；每次**会话**一个沙箱；代际变化时换会话；终端只有单一所有者（§3.2） | `bash`（persistent）、`pwsh`（persistent） |
| `provider-substitute` | 工具不开进程，只调用宿主进程内的服务 | 在隔离 realm 里替换 `fs` / `web` 服务；guard 按真实目标判定 | `read`、`write`、`edit`、`read_image`、`apply_patch`、`web_fetch` |
| `in-process` | 工具就是 centre 自己 | centre 内部的 Leader 校验、ControlService、投递 | 15 个 `team_*` |
| `mcp-gateway` | 工具由外部 MCP server 提供 | 网关层 server 授权 + 网络轴；不假设 server 内部行为 | `mcp__<server>__<tool>` |

> **为什么 FS / Web 不能也用沙箱？** 因为它们**没有进程**。`read` 是宿主进程里的一次
> 函数调用，沙箱管不到一个函数调用。对它们唯一能换的是“它调用的那个实现”，
> 也就是 realm + provider guard。这不是历史包袱，是这两类工具的本质。

---

## 3. 各类的详细时序

### 3.1 `sandbox-process`（subprocess 类）

```text
plan = compile(...)                       # 每个 (binding, generation) 一次
argv = 工具 body 自己要执行的命令           # 例如 ["rg","--no-config","--","<root>"]
sandbox = confiner.build(plan, {kind:"oneshot"})
spawn(sandbox.wrap(argv))                 # 公开 seam：ctx.subprocess.spawn
wait exit → ExecutionFact
```

要点：

- **安全边界是沙箱**，不是 argv 归因。argv 归因只用于两件事：
  (a) 提前拒绝并给模型一个清楚的错误；(b) 写一条审计事实。
- 同一个 `rg` 即使被 `sh -c` 包一层、即使路径来自变量，只要目标在 plan 的可见集合外，
  内核就会拒绝。这是本提案相对现状最重要的行为改进。
- 现状的 `subprocess.ts` 已经做了 80%：它有 `compileExecutionProfile`（读白名单）、
  Landlock 启动器、网络探测。要改的是：把“声明式归因”从**边界**降级为**提示**，
  并把 plan 作为唯一输入。

### 3.2 `sandbox-pty`（PTY 类）——本文重点

**会话键**：`(memberInstanceId, toolBindingIdentity, planDigest)`。
同一 member 的同一个工具、同一份 plan，复用同一个终端；三者任一变化都换终端。

**会话状态机**：

```text
ABSENT ──acquire──▶ STARTING ──ready──▶ READY
                                            │
                    planDigest 变化 / 代际变化 │
                                            ▼
                                       DRAINING（等在途命令结算）
                                            │
                                            ▼
                                       SNAPSHOT（cwd / 环境白名单）
                                            │
                                            ▼
                                       TERMINATED ──▶ STARTING（新 plan）
```

**一次调用的流程**：

```text
call(args)
  │
  ├─ plan = planCache.get(binding, bashBinding)
  ├─ session = sessions.get(key(plan.digest))
  │
  ├─ 若 session 存在且 digest 相同：
  │     assert plan 仍为当前代际（装配时钉入 fact）
  │     send(command + start/end marker) → read until end marker
  │     settle(ExecutionFact)
  │
  └─ 若 session 不存在或 digest 不同：
        drain（若在途命令未结算，先等它；等不到则标记 UNKNOWN 并 kill）
        snapshot(cwd, env 白名单)
        terminate(old)
        spawn(new): spawnTerminal({ argv: confiner.wrap([shell]) })
        replay(snapshot)      # 默认只回放 cwd；见 04 问题 3
        send(...) → settle
```

**终端归属：启动器不 fork（2026-12-08 决定）。**

PTY 的执行臂是一条**独立的启动器模式**（提案名 `--pty-exec`），它和一次性子进程用的
流式臂有本质区别：

```text
一次性子进程（grep/glob）：  launcher ──fork──▶ payload   # 需要 exit.json、需要监督者
PTY（bash/pwsh）：          launcher ──execve（原地）──▶ shell
```

理由是**终端只能有一个所有者**。pty 的 session leader 是 node-pty 在启动 launcher 时
就已经设好的那个进程；再 fork 一层，payload 就落进“监督者的会话、自己的进程组”，
作业控制能否正确，取决于 payload 自己会不会 `setpgid` + `tcsetpgrp` 抢回前台。
bash 会抢（实测见 [`poc/RESULTS.md`](./poc/RESULTS.md)），pwsh 与未来的 shell 没有证据。
不 fork 则不需要任何接管：自锁（`no_new_privs` + Landlock + netns）→ 写一次 fd 3 握手 →
`execve`，会话所有者从始至终是同一个进程，Landlock 域随 `execve` 继续生效。

代价：这条臂不产出 `exit.json`，也不做退出码透传——PTY 的完成态由终端协议观测，
本来就不消费进程退出码。一次性子进程继续走 fork 的流式臂，两者不共用退出语义。
B2 的关闭条件是 03 的 A11，不是本段文字。

**为什么“换会话”而不是“改沙箱”**：沙箱是在 `exec` 那一刻套上去的，套上之后只能收紧、
不能放宽。要让同一个 shell 从“读 A”变成“读 A 和 B”，唯一的办法是**新进程**。
这不是实现选择，是内核语义。

**换会话的代价**：`cd` / `export` / 命令历史丢失。这是 PTY 类为“持久状态”支付的租金；
本提案把它变成**只在权限变化时支付**，而不是每次调用都支付。

**并发**：同一会话同一时刻只允许一条命令在途 —— 这条约束由**上游**提供（`bash` 申报独占，构成调度屏障；持久 `bash` 另有 per-agent 队列与服务端 `SEND_ACTIVE`），**插件不再重复加锁**（`11` 核查）。`bash` 在途时其他工具不会开始；kill 之后绝不重放。

### 3.3 `provider-substitute`（FS / Web 类）

```text
realm（隔离的服务房间）内：
  ctx.fs    → 受限 fs provider（按 plan.visibility 检查真实路径）
  ctx.web   → 受限 web provider（按 plan.network 检查目标）
工具 body 不变（宿主原生模块，未修改）
每次 provider 调用 → guard 检查 → 一条 fact → 拒绝则抛 typed error，零字节
```

要点：

- realm 的存在理由不是“多一层抽象”，而是**公开 seam 只允许这样替换**：
  宿主 tool body 在 `apply()` 时就把 `ctx` 记死了，运行时不会重新找服务。
- 一个 realm 只能有一个 `fs`。所以两个工具若要不同的 fs 权限，必须两个 realm。
  这是“per-tool realm”的成本，无法消除。
- 对 FS 类，“提前拒绝”是可能的（路径是显式参数），所以这里保留准入层的路径检查，
  但**以 provider 的真实目标为准**（真实路径、符号链接解析后）。

### 3.4 `in-process` 与 `mcp-gateway`

- `in-process`：没有 locator、没有 I/O 轴；权限在 centre 内部实现。
  它们仍然需要 binding（未绑定的 agent 不能代表团队说话），但不需要 plan 的可见性字段。
- `mcp-gateway`：centre 无法知道 server 工具做什么，只判定两件产品声明过的事：
  该 member 是否被授予这个 server、网络轴是否允许。server 自身的行为不在承诺范围内。

---

## 4. 准入层的新职责

`tools/pre-execute` + `tools.guard` + `tools/execute` 三个 seam **保留**，语义收窄：

| 职责 | 现状 | 目标 |
| --- | --- | --- |
| 身份与代际校验 | 有 | 保留（更严格：planDigest 必须匹配当前代际） |
| 进程轴 `allow/ask/deny` | 有 | 保留 |
| 网络声明 | 按工具名判断 | 按 plan.network 判断 |
| `ask` 流程 | 有（耐久请求 + 一次性 grant + R3 回执） | 保留，但只用于“授权”，不用于“路径预测” |
| 路径/读集合判定 | **安全边界** | **降级为提示**：只用于提前拒绝与审计；边界在沙箱/provider |
| 写事实 | 有 | 保留，事实里加 `planDigest` |
| 选择执行器 | 无（全走一条路） | 从挂载描述读取，不查表 |

一句话：**准入回答“允不允许”，执行器回答“能碰到什么”。**

`ask` 的定位要说清两层，否则会推出“ask 区永远无法执行”的死锁（08 §10 C4）：

- **策略层：批准绝不扩权。** 不发生“批准即扩权”，成员 ceiling 与工具 lane 都不变；
  批准也不是可复用凭据（无令牌）。
- **调用层：批准 + 声明共同定义本次调用的可见上界。** ask 区本身意味着
  “策略允许到这里、只是要人点一下”。批准后，模型**声明**的范围与有效策略求交，
  得到**调用级 plan**：`allowCells(E) ∪ (声明范围 ∩ askCells(E))`。
- 若目标在 ask 区之外（allow 区已允许，或 deny 区永不允许），批准不改变任何事——
  deny 区里点了“允许”也看不见目标。
- 因此“策略 plan”（按代际编译、缓存、进 digest）与“调用级 plan”（每次带声明、进事实）
  是两个对象，不能混称“plan”。

---

## 5. 六条不变量

实施后，以下六条必须能被测试直接断言（每条对应 03 的验收用例）：

1. **可见性上界**：任何被执行进程能碰到的路径 ⊆ `plan.visibility ∪ plan.runtime`。
2. **授权上界**：`plan.visibility ⊆ member ceiling`，且 `plan` 只能收窄、不能放大。
3. **无 plan 不执行**：每条 `ExecutionFact` 都携带 `planDigest` 与 `instanceGeneration`；
   缺失即拒绝，绝不“先跑再补”。
4. **代际不可复用**：代际变化后，旧 plan 的 digest 不能再被消费（guard 校验），
   旧会话不得再接收命令。
5. **准入无路径表**：`admission` 模块内不存在“按工具名的路径/轴映射表”；
   新增工具只增加一条挂载描述，不修改准入代码。
6. **终端单一所有者**：PTY 的会话首进程就是 payload 本身（启动器原地 exec）；
   任何依赖“payload 会自己抢前台进程组”的实现都不满足本条（见 01 §3.2、poc/RESULTS.md）。

---

## 6. 事实、拒绝与结算

### 6.1 三类事实

| 事实 | 何时写 | 关键字段 |
| --- | --- | --- |
| `AdmissionFact` | 准入判定后（含 allow） | `callId`、`agent`、`toolBinding`、`planDigest`、`decision`、`reason` |
| `ExecutionFact` | 执行结束/失败/被杀 | `callId`、`planDigest`、`startedAt`、`endedAt`、`exit`、`settlement` |
| `ProviderFact` | 每次 provider 调用 | `method`、`locator`、`decision`、`decidedBy` |

身份一律用 `callId + agent / turn/step` 关联，**绝不用执行期的临时 token**。

### 6.2 拒绝词表（新增/保留）

| 码 | 含义 |
| --- | --- |
| `PLAN_MISSING` | 没有 plan 就想执行（装配错误） |
| `PLAN_STALE` | plan 代际不是当前代际 |
| `PLAN_UNEXPRESSIBLE` | 策略无法被当前 confiner 表达（如嵌套 deny、`mode: all`） |
| `SANDBOX_PLATFORM_UNSUPPORTED` | 平台不是 Linux——v6 只承诺 Linux，拒绝而不降级 |
| `SANDBOX_BACKEND_UNAVAILABLE` | Linux 上没有满足要求的 backend（缺 bwrap/Landlock）——拒绝，不降级 |
| `PTY_SESSION_DRAINING` | 会话正在换沙箱，调用需重试或等待 |
| `PTY_PLAN_STALE` | 会话的 plan 已过期（防御性；正常路径应在换会话时消解） |
| `PROVIDER_TARGET_DENIED` | provider 层拒绝（保留现有 `IO_*` 语义） |

### 6.3 结算与崩溃

- `RUNNING` 事实在 kill/崩溃后一律转 `UNKNOWN`，**绝不重放**（现有语义保留）。
- 换会话时，旧会话的在途命令必须先结算或标记 `UNKNOWN`，再销毁。
- 结算失败不是“丢掉”，而是“记为未知”；未知是结果，不是异常。
