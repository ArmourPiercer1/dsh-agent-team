# 02 — 执行面

> **日期**：2026-12-10 ｜ **状态**：设计提案，尚未生效 ｜ **权威**：本篇是提案正文，不是当前权威。生效条件、与现行设计的逐项保留/替换清单见 [`00-INDEX.md`](./00-INDEX.md) §1–§2。

> 这一篇只写“要做什么”。语法权威是 [`01-BLUEPRINT-V6.md`](./01-BLUEPRINT-V6.md)；
> 本篇只引用字段名，说明它如何被编译、装配与执行消费，不重新定义任何字段。
> 下文 `_X` 形式的码都是 `BLUEPRINT_X` 的缩写，与 01 §12 的写法一致。

## 1. 这一篇管什么 / 不管什么

**管**：一条工具调用最终在哪个进程、哪个沙箱、由哪种机制执行；执行计划（plan）从哪些输入编译出来、
谁在运行时按它强制、谁只能只读消费；五种执行器各自能强制与不能强制什么；一个「成员 × 工具」绑定
专属的执行面（face）如何参数化；挂载描述的形状；PTY 启动臂与一次性子进程臂的分工；沙箱后端的选择与拒绝；
程序白名单由谁生成；平台闸门。

**不管**：蓝图字段的合法取值（见 01）；这次调用“允许 / 询问 / 禁止”由哪一层算出、运行期改权限改什么
（见 03）；人审弹窗与批准后的执行归属（见 04）；先做哪一步、每步验收什么（见 05）；
并发调度（归上游，本篇只写我们不做什么）。

**写法**：只写目标实现。每个机制写清由谁提供、落在哪个包、输入输出、失败报什么码。

## 2. 一条调用的旅程

| # | 谁做 | 做什么 | 失败会怎样 |
| --- | --- | --- | --- |
| 1 | 上游调度器 | 取 assistant message 里的 tool call，每个调用生成独立执行对象，按工具自声明的并发分类决定并行或屏障；调用 `ctx.tools.execute`（宿主的批量工具执行入口） | 上游按自己的分类与取消语义结算，不进入本设计 |
| 2 | admission-port 注入的 `resolveBinding` 回调（Team mode 插件里的绑定解析器，位于 `packages/runtime/src/plugin/vnext/`） | 用 `callId + agent` 解出 member / session / `instanceGeneration` / `toolBinding` / `policyRevision`；成员没选这个工具则不产生绑定 | `TOOL_NOT_SELECTED`（该成员的工具白名单里没有它） |
| 3 | guard（`tools/pre-execute` 拦截点，宿主 seam，插件在 `centre-install.mjs`（Team mode 插件的安装入口）里安装） | 校验身份与代际（`instanceGeneration` / `policyRevision`），读取该格子的 `authorization` 与 `route`；此时还没有产出调用级 plan | 身份或代际不符直接拒绝；不进入后续步骤 |
| 4 | guard 做四选一判定 | `deny` → 拒；`route: leader` → 同一轮内同步转交 Leader（见 §2.1）；`ask` → 走审批（`POLICY_ASK_REQUIRED`）：批准只解锁本次调用的授权，**策略范围**仍由 `E_io` 决定，询问区不进入策略范围；批准后真实目标必须落在「策略范围 ∪（本次申报范围 ∩ 询问区）」内（后一项是调用级计划，只对这一次内嵌调用有效）；否则进入编译 | `ASK_SCOPE_NOT_ASKABLE`（申报越出 ask 区）、`PERMISSION_ASK_SCOPE_MISMATCH`（实际目标越出申报范围） |
| 5 | 计划编译器（`packages/runtime/member-io-policy/src/plan-compile.ts`（新建）） | 按缓存键取 plan；缺失或任一因子变化则 `compilePlan(E_io, 部署能力, 运行时状态)`，产出不可变 `ExecutionPlan`，带 `digest` 与代际；消费缓存的 plan 前再核对一次 digest 与代际 | `PLAN_MISSING`（没有 plan 就想执行）、`STALE_POLICY_REVISION`（拿到的 plan 不是当前代际）、`PLAN_UNEXPRESSIBLE`（策略无法表达）、`SANDBOX_PLATFORM_UNSUPPORTED` / `SANDBOX_BACKEND_UNAVAILABLE`（平台或后端不满足） |
| 6 | guard / 装配层 | 从该工具的**挂载描述**读取执行器类别（`executor`），不按工具名查表；挂载描述缺字段或与 `constraintMethod` 不相容时装配失败即停，不进对外错误面 | `REALM_DECLARATION_UNCONSUMED_TOOL`（选中了但没人挂载） |
| 7 | 执行器 | 按 plan 造沙箱或替换 provider 或直接调用；`sandbox-pty` 另按会话键取/建终端 | 内核拒绝 `PLAN_DENIED_AT_KERNEL`；provider 拒绝 `PROVIDER_TARGET_DENIED`；会话换沙箱中 `PTY_SESSION_DRAINING` |
| 8 | guard + 事实账本（`fact-ledger.mjs`，只追加的 JSONL 事实写入器） | `tools/execute` 交付 receipt；判定阶段已写 `AdmissionFact`，执行结束写 `ExecutionFact` / `ProviderFact`，全部带 `planDigest` 与 `instanceGeneration` | 结算失败记为 `UNKNOWN`，绝不重放；`RUNNING` 在 kill 或崩溃后一律转 `UNKNOWN` |

判定顺序固定为：`authorization: deny` → `route: leader` → `authorization: ask` → 编译 → 执行。
`route: leader` 与 `ask` 都在“编译谁的计划”之前完成，因为执行归属和授权都还没确定。

### 2.1 `route: leader` 是同步转交

- **同一轮内完成**：被截走的调用不进入成员执行器，也不新建工具、队列或“落盘待领”的记录；Leader 在同一个
  dispatch 回合里用自己的有效计划执行它。
- **同一条派发路径**：Leader 侧按自己的 `deny` → `route` → `ask` → 编译 → 执行判定链走同一条路径；
  成员的 lane 不参与，Leader 的执行面不因“代成员执行”被换成成员的范围。
- **结果逐字回给成员**：执行结果按原 `callId` 链返回，模型看到的是这次调用的结果，不是“已转交”的中间态。
- **事实可区分**：`executedBy: leader`、`onBehalfOf: <team>/<member>#<instance>`、`payloadDigest` 同时落账。

## 3. 五种执行器

分类的唯一依据是“这次调用会不会创建进程、进程归谁管”，不是工具名。执行器类别由挂载描述给出；
`constraintMethod` 只负责校验“声明的 lane 与该执行器能强制的轴相容”。

### 3.1 `sandbox-process`（一次性受限子进程）

- **管什么**：`constraintMethod: subprocess` 的工具，每次调用拉起一个短命子进程，例如 `grep`、`glob`、`run_code`。
- **由谁提供**：`packages/runtime/team-sandbox/src/subprocess.ts`（受限子进程提供者）把受限执行包装成宿主 `ctx.subprocess.spawn` 形状；
  `profile.ts#compileExecutionProfile`（策略到内核规则的编译器）把 plan 的可见性编译成内核规则；自锁启动器
  `packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py` 负责 `no_new_privs` + Landlock + netns。
- **输入 / 输出**：输入 `ExecutionPlan` + 工具自己拼的 `argv`；输出子进程句柄（stdin/stdout/stderr、`done`、`terminate`）
  与一条 `ExecutionFact`（退出码或信号、结算状态）。
- **能强制的轴**：读白名单、写白名单、可执行白名单、网络 `deny`（netns）。四条都由内核执行。
- **不能强制**：同 uid 的 `chmod`；允许路径下的硬链接内容隔离；网络 `allow` 的 host/端口细粒度——
  进程类**只承诺 `deny`**，格子写 `allow` 即 `_UNENFORCEABLE_LANE`；`argv` 归因本身不是边界，只用于提前拒绝与审计。
- **失败码**：编译期 `PLAN_UNEXPRESSIBLE` / `SANDBOX_BACKEND_UNAVAILABLE`；运行期内核拒绝
  `PLAN_DENIED_AT_KERNEL`；没有 plan `PLAN_MISSING`。

### 3.2 `sandbox-pty`（持久受限终端）

- **管什么**：`constraintMethod: pty` 的工具，命令写进一个长期存活的终端，例如持久 `bash`、持久 `pwsh`。
- **由谁提供**：`packages/runtime/team-services/src/terminal-pty.ts`（PTY 执行面，向宿主 pinned 终端服务委派）
  与 `packages/runtime/team-services/src/pty-session.ts`（新建，PTY 域注册表与会话生命周期）。
- **输入 / 输出**：输入 plan + 命令文本；输出命令输出与结束标记，以及 `ExecutionFact`。不消费进程退出码。
- **能强制的轴**：读白名单、写白名单、可执行白名单、网络 `deny`，在 `execve` 那一刻由内核套上。
- **不能强制**：命令级归因（整个 shell 共用一份 plan）；沙箱套上之后只能收紧、不能放宽，因此权限变化只能换会话；
  `chmod` 与硬链接内容隔离同样不在承诺内；“只读 shell”不成立，`pty` 的 `effect` 只能是 `write`；
  网络 `allow` 不可强制，格子写 `allow` 即 `_UNENFORCEABLE_LANE`。
- **失败码**：`STALE_POLICY_REVISION`（发送前代际已变）、`PTY_SESSION_DRAINING`（换沙箱中）、
  `PTY_PLAN_STALE`（会话 plan 过期）、`SANDBOX_BACKEND_UNAVAILABLE`（后端 `ptySafe: false`）。

### 3.3 `provider-substitute`（文件系统 / 网络提供者替换）

- **管什么**：`constraintMethod: fs` 的工具，不开进程，只在宿主进程内调用服务，例如 `read`、`write`、`edit`、
  `read_image`、`apply_patch`、`web_fetch`。
- **由谁提供**：`packages/runtime/team-services/src/install.ts`（绑定 realm 与 provider 安装器）在绑定 realm 上装受限 provider；
  provider 实现位于 `packages/runtime/team-services/src/fs.ts` 与 `web.ts`，按真实目标判定。
- **输入 / 输出**：输入工具参数与 plan 的 `visibility` / `network`；输出工具结果与一条 `ProviderFact`
  （方法、真实 locator、判定、判定者）。
- **能强制的轴**：读、写（路径坐标，符号链接解析后的真实路径）；网络 `deny` 与 `allow + hosts`
  ——调用由我们中介，provider 按解析后的真实 hostname 对照白名单，白名单外拒绝。
- **不能强制**：进程相关的一切（没有进程）；绕过 `ctx` 直接碰宿主文件系统的代码；`chmod`；
  网络 `allow` 里 `hosts` 之外的端口、协议与重定向目标不在承诺内。
- **失败码**：`PROVIDER_TARGET_DENIED`（目标越出 plan）；`_UNENFORCEABLE_LANE`（声明了该机制无法强制的 lane）。

### 3.4 `in-process`（进程内，团队工具用）

- **管什么**：centre 自己实现的工具，例如 15 个 `team_*`、`permission_ask`、状态切换与投递。
- **由谁提供**：`packages/runtime/src/plugin/vnext/` 内的 centre 实现（`centre-install.mjs` 安装、`root.ts`（插件装配入口）装配）。
- **输入 / 输出**：输入绑定身份与调用参数；输出结果与事实。没有 locator，没有 I/O 轴，不产生 plan 的可见性字段。
- **能强制的轴**：无 IO 轴。权限由 centre 的授权判定与操作令牌信封（`teamEnvelope` / `memberEnvelopes`）实现。
- **不能强制**：任何文件系统或网络范围；它没有可强制的面。安全性依赖 centre 自身代码正确，这是明确的信任边界。
- **失败码**：未授权由 guard 拒（`TOOL_NOT_SELECTED` 或信封判定）；运行期扩权越界 `PERMISSION_ENVELOPE_EXPANSION_DENIED`。

### 3.5 `mcp-gateway`（外部 MCP）

- **管什么**：`registry.mcps[]` 登记、被成员 `mcps:` 选中的外部 server 工具，调用名形如 `mcp__<server>__<tool>`。
- **由谁提供**：网关层（MCP 挂载）与 centre 的 server 授权判定；`registry` 的 MCP 条目没有 `constraintMethod`。
- **输入 / 输出**：输入 server 名、工具名、参数；输出 server 返回结果与一条事实。
- **能强制的轴**：该成员是否被授予这个 server；网络 `deny`（若部署把网关放进禁网进程）。
- **不能强制**：server 内部行为、server 自己访问哪些文件或网络目标。选中 MCP = 显式信任该服务；
  声明 `io` 即 `_MCP_SCOPE_UNSUPPORTED`，宁可拒绝也不假装约束。
- **失败码**：未授予 `TOOL_NOT_SELECTED`；声明范围 `_MCP_SCOPE_UNSUPPORTED`。

## 4. `constraintMethod` 与执行器的相容性

`constraintMethod` **不选执行器**：执行器来自挂载描述（§5.0）。它只决定“允许的 matcher 与可强制的轴”，
并校验作者声明的 lane 与执行器能力是否相容。下表是相容性检查表，不是映射表。

| `constraintMethod` | 挂载描述通常给出的执行器 | 允许的 matcher | 相容 `effect` | 非法组合的码 |
| --- | --- | --- | --- | --- |
| `fs` | `provider-substitute` | `exact`、`subtree`（`matcher.path`） | `read` / `write` / `network` | matcher 不符 → `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH` |
| `subprocess` | `sandbox-process` | `exact`、`subtree`、`fingerprint`（`matcher.cmd` / `matcher.fingerprint`） | `read` / `write` / `network`（网络只承诺 `deny`） | 网络 `allow` → `_UNENFORCEABLE_LANE`；不匹配 kind → `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH`；程序首词不在编译出的清单 → `_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS` |
| `pty` | `sandbox-pty` | `exact`、`subtree`、`fingerprint`（`matcher.cmd` / `matcher.fingerprint`） | 只能是 `write`（网络只承诺 `deny`） | 其它 `effect` → `_CONSTRAINT_EFFECT_MISMATCH`；网络 `allow` → `_UNENFORCEABLE_LANE`；不匹配 kind → `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH` |
| `none` | 不产生 plan：`in-process`（centre 自己的工具）或宿主原路径（不接管） | 不允许（无可变更位置） | 任意（含 `no-persistent-effect`） | 声明 `io`/信封规则 → `_UNENFORCEABLE_LANE` / `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE` |

三条硬规则：

1. **`none` 的两种落点由挂载描述决定，不由 `constraintMethod` 决定**：centre 自己实现的工具（`team_*`、
   `permission_ask` 等）由 `in-process` 执行；宿主原生工具（包括作者给 `bash` 填 `none`）按宿主原路径直接调用，
   事实只记 `governed: false`。`none` 永远不产生 plan 的可见性字段。
2. **MCP 没有 `constraintMethod`**：执行器由“这是一个 MCP 挂载”决定，不参与上面四值的相容性检查。
3. **选了但没人接**：`REALM_DECLARATION_UNCONSUMED_TOOL`，不换执行器重试。未知取值
   `_UNKNOWN_CONSTRAINT_METHOD`；`effect` 与 `constraintMethod` 不相容 `_CONSTRAINT_EFFECT_MISMATCH`。

## 5. 挂载描述与逐绑定执行面

### 5.0 挂载描述（mount descriptor）

**定义**：工具挂载模块交给装配层的一张静态声明，回答“这个工具用哪种执行器、要不要独立执行面、需要哪些能力”。
它是执行器类别与工具自带程序清单的唯一来源；**执行器类别来自这里，不来自工具名**。

| 字段 | 类型 | 由谁产出 | 消费者 | 缺省 |
| --- | --- | --- | --- | --- |
| `executor` | `sandbox-process` \| `sandbox-pty` \| `provider-substitute` \| `in-process` \| `mcp-gateway` | 工具挂载模块（`registry.tools[].source` 对应的挂载实现；centre 工具由 centre 注册） | guard、计划编译器、装配层 | 无（必填） |
| `face` | `per-binding` \| `member` \| `none` | 工具挂载模块 | 装配层 | 进程类与 `fs` 类必须是 `per-binding`；`in-process` / `mcp-gateway` 为 `none` |
| `backend` | `landlock` \| `mount` \| 空 | 工具挂载模块 / 部署配置 | 计划编译器 | 空 = 按能力探测选择；显式写时必须 `probe().ok` |
| `capabilities.canEnforceRead` / `.canEnforceWrite` / `.canEnforceExec` | 布尔 | 挂载模块静态声明 + 后端探测校验 | 计划编译器 | `false`（fail-closed） |
| `capabilities.canEnforceNetworkDeny` | 布尔 | 同上 | 计划编译器 | `false`（fail-closed） |
| `capabilities.hideSubtree` | 布尔 | 同上 | 计划编译器（决定是否需要 `mount` 后端） | `false` |
| `capabilities.ptySafe` | 布尔 | 后端探测 | 计划编译器（`sandbox-pty` 必需） | `false` |
| `programs` | 绝对路径数组（该工具自己的可执行文件） | 工具挂载模块 | 计划编译器（并入 `process.programs`） | `[]` |
| `availableFaces` | `{process?: boolean, web?: boolean}` | 部署能力算子 | 装配层 | `{}`（不装任何面） |

`face: member` 只给成员级共享服务（配额计数、消息收件箱、状态视图）用，不承载任何工具执行面；
任何会创建进程或替换 provider 的挂载都必须是 `per-binding`。

装配期读取它的函数是 `centre-install.mjs` 里的挂载装配入口（按 `registry.tools[].source` 找到挂载模块）。
挂载描述与 `constraintMethod` 的相容性不成立（例如 `fs` 挂载声明 `face: member`）时，**装配失败即停，
不进对外错误面**；`REALM_DECLARATION_UNCONSUMED_TOOL` 只表示“选中了但没有任何挂载模块认领”。

### 5.1 逐绑定执行面

**定义**：一个「成员实例 × 工具绑定」专属的执行环境，拥有自己的 provider 实例、自己的会话命名空间、
自己的沙箱配置。执行面不是新授权，它只是把成员上界在更窄的 lane 上再实例化一次。

**服务键的组成**：Cordis（宿主插件框架）的服务注册键是 `(服务名, isolate label)`。绑定 realm 在 `install.ts` 里用
`root.isolate(label)` 建出。已有的是 `fs` 轴的 `binding:<memberInstanceId>#<toolBindingIdentity>`；
`member-subprocess:` / `member-terminals:` 是成员级；`binding-subprocess:` / `binding-terminals:` 是待实现
（`05` 的 P2 新建），不是既有标签。label 里必须同时含成员身份与工具绑定身份，且不得复用成员级 label。

**兄弟执行面互不覆盖的机制**：label 不同 = `isolate` 新建分支而不是 join 同一 scope；每个 provider 实例只向自己的
分支 `provide`，祖先与兄弟都看不见；工具模块挂在 `binding.ctx`（该绑定 realm 的上下文）上，解析到的是该绑定自己的
执行面，不是成员执行面。同一个 label 再次 isolate 会 join 同一 scope，那才是覆盖；因此 label 的唯一性是装配期断言。

**执行面与成员上界的关系**：执行面自己的 lane 必须 ⊆ 该成员的 `ioCeiling`；只有成员上界本身授权进程执行
（`availableFaces.process === true`）时，装配层才允许给绑定 realm 装进程执行面。执行面绝不能把成员上界放大，
也不能在装配失败时回落到成员执行面——回落等于让调用在更宽的面上执行。

**“每个 process 类工具一个执行面”**：执行面数 = 该成员 process 类工具数（`bash`/`pwsh` 有界）。两个 process 工具不得共面；
一个执行面只服务自己的一个工具名。装配期按这条断言，测试按“spawn 落在哪个执行面”取证。

**失败条件（出现即停，不启动后续阶段）**：

| 实验现象 | 判定 |
| --- | --- |
| 同一条 ctx 链上第二次 `provide('terminals')` 或 `provide('subprocess')` 抛出 `service "..." has been registered` | 拓扑错误：执行面被挂到了同一条链 |
| 两个执行面用了同一个 label，后注册者覆盖先注册者，或两个执行面互相看见对方会话 | 服务键错误：执行面参数化不成立 |
| 绑定模块解析到成员执行面（spawn 计数落在成员执行面而非绑定执行面） | 装配错误：工具没有挂在自己的 `binding.ctx` 上 |
| 窄 lane 的进程能读到 plan 之外的路径，或写入被拒绝的路径 | 内核层逐执行面强制不成立：整条路停止 |
| 一个执行面同时服务两个工具名，或装配后会话互查断言失败 | 路由错误：执行面与工具名不是一一对应；断言失败只进内部日志，不进对外错误面 |

任何一行出现就先停下来修装配与键，不得用放宽 lane 或跳过断言的方式让实验变绿。

## 6. PTY 与 `--pty-exec`

**终端只有单一所有者**：启动器是一条独立模式 `--pty-exec`（新建）。node-pty（宿主终端分配库）在启动器身上完成
`fork + setsid + TIOCSCTTY`；启动器自锁（`no_new_privs` + Landlock + netns）后在**原地** `execve` shell。
会话首进程从始至终是同一个进程，Landlock 域随 `execve` 继续生效。这条臂**不 fork**，不产出 `exit.json`，不做退出码透传。

**握手协议**：自锁完成后、`execve` 之前，启动器在 fd 3 上写一次结果（成功或失败原因）。这是唯一一次控制通道：
成功之后进程就是 shell 本身；启动失败只能在此报告，不能事后补报。

**作业控制的期望行为**：

| 事件 | 期望 |
| --- | --- |
| Ctrl-C | 终端驱动把 `SIGINT` 发给前台进程组；当前命令中断，shell 存活并回到提示符 |
| `SIGWINCH` | resize 由宿主转发给 shell；shell 收到并转发给前台作业，全屏程序随之重绘 |
| `tcgetpgrp` | 指向前台作业（例如正在运行的 `cat`），不是指向上一个已退出的进程 |
| 后台作业 | `jobs` 能列出后台进程；它们不接收终端的 `SIGINT` |
| `exit` | shell 退出，PTY 执行面观察到会话关闭并回收，后续调用重新建会话 |

**与一次性子进程臂的分工**：退出码只由一次性臂消费。PTY 的完成态由终端协议观测：发送“命令 + 起止标记”，
读到结束标记即结算一条 `ExecutionFact`。两条臂共用 plan 与自锁逻辑，但不共用退出语义。

**会话键与换代**：`(memberInstanceId, toolBindingIdentity, planDigest)`。三者任一变化都换终端：
先等在途命令结算（结算不了就标 `UNKNOWN` 并 kill），再快照 `cwd` 与环境白名单，销毁旧会话，按新 plan 建新会话，
默认只回放 `cwd`。换会话会丢 `cd` / `export` / 命令历史，这是持久状态的租金，只在权限变化时支付。

## 7. 沙箱后端适配

**适配器**：`packages/runtime/sandbox-provider/backend.ts`（新建）定义统一的 `SandboxBackend` 形状：
`id`（`landlock` | `mount`）、`capabilities`（读白名单 / 写白名单 / 可执行白名单 / `hideSubtree` / 网络禁网 /
`ptySafe`）、`probe()`、`build(plan) → LaunchSpec | Refusal`。两个后端产出同一个 `LaunchSpec`
（新建，argv + 策略文件 + fd 3 握手），执行器不知道后面是哪个后端。

| 后端 | 能提供 | 不能提供 | `ptySafe` |
| --- | --- | --- | --- |
| `landlock`（默认） | 读 / 写 / 执行白名单、网络禁网（`unshare`） | 在允许的父目录里隐藏子目录（无负规则）；`chmod` 与硬链接内容隔离 | ✅ |
| `mount`（bwrap） | 精确挂载、`hideSubtree`、网络禁网 | 不 fork 就成为终端所有者；因此不能用于 PTY | ❌ |

**选择在编译期一次完成**：`requiredCapabilities(plan)` → 第一个 `probe().ok`、覆盖所需能力、且
`(executor !== 'sandbox-pty' || ptySafe)` 的后端。一个都没有 → `SANDBOX_BACKEND_UNAVAILABLE`。运行期没有“试试看不行再换一个”。

`mount` 只在 plan 需要 `hideSubtree` 时被选中；它不用于其它目的，且执行器不能是 `sandbox-pty`。

**绝不降级**：任何“后端不可用就回落到宿主原路径”“Landlock 不可用就用普通 spawn”“网络禁不了就先跑”的实现都是缺陷。
失败必须是 typed refusal，且事实里记下被拒绝的原因与所需能力。只读轴不是“声称”：读白名单在 `landlock` 与 `mount`
上都由内核强制；`mode: all` 无法转成默认拒绝，编译期 `PLAN_UNEXPRESSIBLE`；嵌套 deny 只有 `mount` 能表达，
而 `mount` 不能用于 PTY，因此 PTY 遇到嵌套 deny 也是编译期拒绝。

## 8. 执行计划（plan）

**内容字段**：

| 字段 | 内容 | 谁写 | 谁读 |
| --- | --- | --- | --- |
| `identity` | `memberInstanceId`、`instanceGeneration`、`sessionId`、`toolBindingIdentity`、`policyRevision` | 编译器 | guard、事实、会话键 |
| `executor` | 五类执行器之一 | 编译器（来自挂载描述） | guard、装配 |
| `visibility.read` / `.write` | 路径规则集，默认拒绝；只含策略范围 | 编译器 | 沙箱 / provider |
| `visibility.exec` | 允许执行的程序路径 | 编译器 | 内核（Landlock `EXECUTE` / 挂载） |
| `visibility.runtime` | 运行必需白名单，每条带 `reason`，只允许编译器添加 | 编译器 | 沙箱、审计 |
| `network` | `mode: deny \| allow`，`allow` 时带 `hosts` 声明；**只有 `fs` 类 provider 能强制 `allow + hosts`** | 编译器 | `fs` 类 provider（deny 与 allow+hosts 都强制）；进程类沙箱只读 `deny`；MCP 网关只读 `deny` |
| `process.authorization` / `.programs` | 进程授权三态与程序清单 | 编译器（`programs` 来自挂载描述与平台必需） | guard、内核、PTY |
| `budget` | 超时、输出上限、进程数上限 | 编译器 | 执行器 |
| `laneSource` | `ceiling` / `tool` / `trusted-server` | 编译器 | 审计 |
| `backend` | 选中的后端 id 与所需能力 | 编译器 | 执行器、审计 |
| `digest` | `hash(canonical(plan 去掉 digest))` | 编译器 | 会话键、guard、事实 |

进程类格子写 `network: allow` 在解析期即 `_UNENFORCEABLE_LANE`；plan 里不会出现“进程类 + `allow + hosts`”。

**编译输入**：成员上界（`ioCeiling`）+ 该工具格子的 lane（`tools.<name>.io`，缺省 = 上界）+
`route`（只为 `route: self` 的格子产出 plan）+ 部署能力（平台、后端探测结果）+ 运行时状态
（overlay 代际与 `stateDigest`）+ 挂载描述（执行器、程序清单与能力）。`constraintMethod: none` 的格子不产生 plan 条目。

**摘要与缓存粒度**：缓存键 = `(memberInstanceId, toolBindingIdentity, instanceGeneration, stateDigest)`。
代际是成员实例创建次数；`stateDigest` 是**生效策略内容指纹**，输入 = 档位内容 + 覆盖最高代际 + 硬信封 + 能力策略，
**不含成员实例代际**（定义见 `01 §7`）。一次编译、多次调用复用；任一因子变化即失效。
带声明的 ask 调用不参与缓存：调用级计划在策略 plan 之上叠加本次申报做授权校验，策略 plan 的可见范围不因批准扩大，
结论只进本次事实。

**必须重编译的情况**：成员实例代际变化；`stateDigest` 变化（覆盖代际或档位切换）；蓝图修订或新绑定；
部署平台/后端能力变化；会话因 plan 变化而重建。运行期 `policyRevision` 与 plan 的 `identity.policyRevision`
不符即 `STALE_POLICY_REVISION`。

**“plan 是派生物不是真相”**：真相是蓝图快照与运行时状态；plan 可以随时重建，不写回蓝图、不归档、
不能被用来反推权限。运行时唯一按 plan 强制的是执行器（沙箱 `build` 与 provider guard）；guard 只读 plan
做提前拒绝与审计；事实只记 `planDigest` 与必要字段。任何“改 plan 让它通过”或“运行期往 `visibility.runtime`
追加一条”都是缺陷——白名单只允许编译器生成。

## 9. `exec` / 程序白名单

**由编译器生成，作者不写**。`process.programs` 与 `visibility.exec` 来自三处：平台运行必需（动态加载器、libc、
`/proc/self`、`/dev/null`、`/dev/urandom`）、挂载描述里的 `programs`（该工具自己的可执行文件）、以及成员 lane 里
声明的命令前缀所对应的程序。每一条都带 `reason`，进 plan、进 digest、进事实。

**内核如何执行**：`sandbox-process` 与 `sandbox-pty` 都在自锁阶段把程序清单编成 Landlock 的 `EXECUTE` 规则
（`mount` 后端则只挂载允许的程序）。shell 里执行清单外的命令时，`execve` 被内核拒绝，命令失败，
事实记一条 `PLAN_DENIED_AT_KERNEL`。

**与 PTY 臂的关系**：PTY 的 `program` 是 shell 的绝对路径，必须在清单里；shell 启动后每个子命令的 `execve`
继续受同一份清单约束。PTY 臂不消费退出码，所以拒绝表现为“该命令失败 + 一条内核拒绝事实”，不是会话退出。

**作者边界**：v6 没有作者级程序白名单槽位；给 `constraintMethod` 加值或加第四段 lane 都需要新修订走单独的语法变更。
违反编译器程序断言的表现是 `PLAN_UNEXPRESSIBLE`，不是“作者写错了字段”。信封规则里的 `matcher.cmd` 首词
不在编译出的清单内 → `_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS`。

## 10. 并发

**一句话原则**：调度归上游逐工具分类；**本设计不加锁、不做成员级闸门、不承诺并发收益**。

我们只保留两类“看起来像锁”的幂等机制：同一 `(team, member, toolBinding)` 的并发 `acquire()` 合并为一次 spawn
（单飞，不是命令串行），以及 PTY 会话内“一条命令在途”由上游 pinned 终端服务的 `SEND_ACTIVE` 拒绝语义提供。
我们不新增第二派发路径，不自己 append `tool/call` / `tool/result`，不改全局并发上限，不在插件里再排一次队。

以下现象**不是本设计的缺陷**，评审时不要按缺陷报：

- `bash` 在途时 `grep` 不开始：`bash` 申报独占并构成屏障，这是上游调度行为。
- 两个并行工具真的重叠，或同一工具连续两次重叠：上游按参数分类，不做工具级互斥。
- `pre/post-execute` 与结果提交按模型序：上游保证，重叠只发生在 dispatch/body。
- 同一成员有多个执行面：执行面多不等于并发执行；每 agent 同时只有一个 turn。
- 结算目录的 writer lock 不挡同进程内并发：它只做跨进程互斥。
- 不同宿主代次对 `grep` 的并发分类不同：各代自洽，跨代不作统一承诺。

若将来要让 `bash` 与 `grep` 真并发，前置条件只能来自上游分类变化或“两个执行面各自一个 agent/session”的架构；
插件侧加锁会把上游队列变成两级排队并造成顺序反转，属于明确不做的事。

## 11. 平台闸门

**只承诺 Linux**。建队与首次编译 plan 时探测 `process.platform`；非 Linux 一律
`SANDBOX_PLATFORM_UNSUPPORTED`，拒绝创建，不提供降级到宿主原路径的开关。

Linux 上再探测后端能力：Landlock ABI 不满足、禁网不可用、PTY 需要的 `ptySafe` 不满足，都报
`SANDBOX_BACKEND_UNAVAILABLE`。**网络轴 `deny` 不能被后端强制，或进程类格子写了 `allow`（不可强制），都必须拒绝启动**：
后者在解析期即 `_UNENFORCEABLE_LANE`，前者是编译期拒绝（`PLAN_UNEXPRESSIBLE`：该后端无法强制这条 lane），
都不是运行期警告。

失败是关闭的：不启动团队、不执行该次调用、不产生“先跑起来再说”的事实。其它平台的支持是新增一个后端实现
的事，不在本篇承诺内。

## 12. 要给别的文档的东西

**plan 字段**（03/04/05 引用时只读）：`identity`、`executor`、`visibility.{read,write,exec,runtime}`、
`network`、`process.{authorization,programs}`、`budget`、`laneSource`、`backend`、`digest`。
其中 03 消费 `process.authorization` 与 `identity.policyRevision`；04 消费 `digest` 与声明范围；
05 消费 `backend`、失败码与执行面数断言。

**事实字段**：

| 事实 | 字段 |
| --- | --- |
| `AdmissionFact` | `callId`、`agent`、`toolBinding`、`planDigest`、`policyRevision`、`instanceGeneration`、`decision`、`reason`、`stateId` |
| `ExecutionFact` | `callId`、`planDigest`、`instanceGeneration`、`executor`、`backend`、`sessionId`、`startedAt`、`endedAt`、`exit`、`settlement`、`governed` |
| `ProviderFact` | `method`、`locator`（真实目标）、`decision`、`decidedBy`、`planDigest` |
| 路由附加 | `executedBy: leader`、`onBehalfOf`、`payloadDigest` |

**本篇引用的码**（语法与编译期见 01 §12.1 / §12.2，运行期见 01 §12.3 与 03，不新造）：
对外码：`TOOL_NOT_SELECTED`、`PLAN_MISSING`、`PLAN_UNEXPRESSIBLE`、`PLAN_DENIED_AT_KERNEL`、
`SANDBOX_PLATFORM_UNSUPPORTED`、`SANDBOX_BACKEND_UNAVAILABLE`、`PTY_SESSION_DRAINING`、`PTY_PLAN_STALE`、
`PROVIDER_TARGET_DENIED`、`STALE_POLICY_REVISION`、`PERMISSION_ENVELOPE_EXPANSION_DENIED`、
`REALM_DECLARATION_UNCONSUMED_TOOL`、`POLICY_ASK_REQUIRED`、`ASK_SCOPE_NOT_ASKABLE`、
`PERMISSION_ASK_SCOPE_MISMATCH`。
解析期码：`_UNKNOWN_CONSTRAINT_METHOD`、`_CONSTRAINT_EFFECT_MISMATCH`、`_UNENFORCEABLE_LANE`、
`_MCP_SCOPE_UNSUPPORTED`、`_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH`、`_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE`、
`_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS`。
只用于内部日志、不进对外错误面的装配断言不立码名；失败即停。

## 最容易犯的严重错误

**错误**：一个成员的两个进程执行面共用同一服务键（同一个 isolate label，或把执行面挂在成员级 label 上）。

**后果**：后注册者覆盖先注册者，窄 lane 的执行面被宽 lane 顶替；调用在错误的沙箱里执行，且事实仍声称按原 plan 执行。

**提前发现的办法**：label 必须含 `memberInstanceId` 与 `toolBindingIdentity`；装配期断言同一服务名在一条链上只
`provide` 一次；用“两执行面各自 spawn、互查会话断言失败”的测试取证。

**错误**：受限执行失败（后端探测失败、沙箱构建失败、Landlock 不可用）时回落到不受限的宿主路径。

**后果**：静默降级成越权执行；事后从事实里看不出这次没有沙箱，等于整条执行面失效。

**提前发现的办法**：只允许 typed refusal（`SANDBOX_BACKEND_UNAVAILABLE` / `PLAN_UNEXPRESSIBLE`）；
测试断言失败路径上宿主 spawn 计数为 0，并断言事实里没有“成功”记录。

**错误**：plan 与内核实际生效的挂载不是同一份（启动前改了 plan、运行期追加 `visibility.runtime`、
`LaunchSpec` 与 plan 分叉）。

**后果**：计划与实际执行不一致；审计按 plan 读出的可见性比进程真实能碰到的小，越权无法被发现。

**提前发现的办法**：`LaunchSpec` 只能由 plan 的 `digest` 生成并回填 `backend`；启动前比对 digest；
事实同时记 `planDigest` 与 `backend`；禁止任何运行期白名单追加入口。

**错误**：把 `route: leader` 实现成异步转交或第二条派发路径（新建队列、落盘待领、等下一轮再由 Leader 取走）。

**后果**：调用结果与成员的同轮上下文脱节，`callId` 链断裂，审计无法回答“这次是谁执行的”；还多出一条并发与
结算路径，与上游队列叠加后顺序不可预测。

**提前发现的办法**：断言被截走的调用在同一轮内由 Leader 走同一条 `ctx.tools.execute` 路径执行、结果逐字回给成员，
且不存在新的队列/持久化待领记录；事实同时含 `executedBy`、`onBehalfOf`、`payloadDigest`。

**错误**：PTY 臂 fork 一层，或 `planDigest` 变了却继续复用旧会话。

**后果**：终端出现两个所有者，作业控制依赖 payload 自己抢前台；旧 lane 继续接收命令，权限收紧不生效。

**提前发现的办法**：断言 shell 的 pid 就是 pty 子进程 pid、`tcgetpgrp` 指向前台作业；断言
`(memberInstanceId, toolBindingIdentity, planDigest)` 任一变化都会 drain 并换会话，旧会话拒绝新命令。

## 证据边界

本篇引用的 `packages/...:行号` 只证明**现状**长什么样（现状读作“要被替换的东西”），不证明提案已实现。执行面重构没有任何一行落地；`sandbox-pty` 的持久受限终端在本机取证受 OS 能力限制（Landlock 无 `chmod` 位、网络整段封禁在本机不可证），凡涉及这两处的断言都属于待验证设计，不是既成事实。
