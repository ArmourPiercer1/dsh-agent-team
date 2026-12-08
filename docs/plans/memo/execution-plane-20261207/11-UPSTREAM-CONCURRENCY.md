# 11 — 上游并发/串行机制核查（S8 依据）

> **状态**：只读核查记录，2026-12-08。作者：核查子代理 `upstream-concurrency`。
> **范围**：回答 S8「上游的并发机制是什么、我们插件的『同成员同一时刻只有一条命令在途』与上游是否一致」。
> **纪律**：本次核查**未修改任何既有文件、未改代码、未 commit**；本文件是唯一新增文件。
> **不做什么**：不裁决 S8，只给事实与判据；裁决权在 `04-OPEN-QUESTIONS.md` §S8 的 owner。
> **被核查对象**：上游 DSH 宿主（两个基线）+ 本仓库 `packages/runtime/**` 的并发相关锁。

---

## 0. 源约定与版本（先读这段再看引用）

本文件所有 `文件:行号` 都相对于下表某个仓库根。引用写作 `[标签] 路径:行号`，**标签本身携带仓库名与版本**，因此不会与另外两棵树混淆。

| 标签 | 仓库 / 树 | 版本与 pin | 本文件中的角色 |
| --- | --- | --- | --- |
| `[test-use]` | `deepseek-harness-test-use`（pristine 上游测试运行时，位于主仓库 `tests/deepseek-harness-test-use/`） | **0.2.0-rc.2** @ `639ed015397290b3745d163aafe02ffee4aa3f84`（`tests/paths.mjs` 的 `DSH_BASELINE_VERSION` / `TEST_USE_BASELINE_SHA`） | **legacy 基线**：现有插件与全部 characterization 实际运行的那棵树。默认引用源。 |
| `[host-next]` | `deepseek-harness`（`/home/armourpiercer/deepseek-harness`，当前 DSH 实现 checkout） | **0.2.2-rc.5** @ `9c2670d3bc`（`tests/paths.mjs` 的 `NEXT_HOST.shortSha`） | **next host**：package.json peer 的另一端（`0.2.0-rc.2 \|\| 0.2.2-rc.5`），并发声明在这一代**有实质变化**（§2.5、§6.1）。 |
| `[plugin]` | 本仓库 `dsh-agent-team`（worktree `ute-a1-cut-analysis`） | 当前 `master` alpha 线工作树 | 我们自己的锁与执行面。 |

环境事实（供复现）：`/srv/workspace/dsh-stable-3-0.2.0-rc.2/deepseek-harness` 在本机**不存在**（`ls` 报 No such file），因此本核查以 `[test-use]` 作为 0.2.0-rc.2 的可读 pristine 源；`tests/deepseek-harness-test-use/` 在本 worktree 未克隆，但在主仓库根存在且 porcelain 为空、detached 在 pin 上。`[host-next]` 同为只读使用，未 build、未改动。

阅读顺序建议：§0 结论先行 → §1 调度链 → §2 有状态工具 → §3 我们的锁 → §4 风险 → §5 成文结论 → §6 附录（版本差异与复核命令）。

---

## 0.1 结论先行（七个问题各 1–2 行）

1. **一次 assistant turn 里的多个工具调用：既可能并行也可能串行，由「每个工具自己声明的分类」决定，不是全局开关。** 同一 step 内连续 `parallel` 调用组成滚动池（默认上限 10）可重叠；任何 `exclusive` 调用是单元素组 + **顺序屏障**；策略阶段（pre/post-execute）与 `tool/result` 提交**永远按模型顺序**。`[test-use] packages/core/agent-loop/src/tool-calls.ts:85-100`、`:122-247`；设计正本 `[test-use] .agents/notes/implemented/feature/2026-07-10-parallel-tool-call-execution.md:27-47`。
2. **同一个工具连续调用两次：同一 step 内由分类决定，没有「工具级互斥」。** `exclusive` 工具第二次必然等第一次 commit（屏障）；`parallel` 工具两次**可以重叠**，上游不做同工具去重。跨 turn 的串行由「每 agent 同时只有一个 turn」保证，不是 mailbox/工具锁。`[test-use] .../tool-calls.ts:147-161`、`:165-197`。
3. **`bash` 这类有状态工具：上游自己串行，且是「等待」而非「拒绝」，另有一道服务端硬拒绝兜底。** 持久实现 `tool-bash-persistent` 内置 **per-Agent 命令队列**（`serialized()`，按 owner 链式排队）；`TerminalSessionService.startSend` 在服务端对并发 send 抛 `SEND_ACTIVE`（旁路者拿到 typed error，不会交错写入同一 PTY）。`[test-use] packages/shell/tool-bash-persistent/src/index.ts:399-413`、`:431`；`[test-use] packages/terminal/terminal/src/index.ts:243-252`。
4. **有，且是核心不变量：每个 agent/session 同时只有一个 driver/turn 在跑。** `runMaintenance()` 在非 idle 时直接 `already has active work` 抛错；`wakeDriver()` 只在 idle 才起 driver，运行中到达的输入写进 **durable inbox**，由活着的 driver 在下一个 turn/step 边界自己 claim。**因此「同一成员同一时刻只有一条命令在途」是上游不变量的自然结果，不是我们额外加的锁**（准确说是三层叠加：单 turn × exclusive 屏障 × 持久 bash 的 per-agent 队列）。`[test-use] packages/core/agent-loop/src/agent.ts:183-186`、`:214-232`、`:252-262`、`:296-330`；`[test-use] packages/core/agent-loop/src/inbox.ts:109-114`。
5. **我们的锁是「重复实现同一契约」，不是「补上游没有的保证」；而且产品路径上根本不经过它。** `[plugin] packages/runtime/team-services/src/terminal.ts:525-527` 的 `session.active` 是对 pinned `TerminalSessionService` 同款 per-session `SEND_ACTIVE` 契约的**再实现**（该 confined face 自己实现整个 `terminals` service，所以必须自带这道闸），而它已在 `:54` 明确标注 **RETIRED FROM THE PRODUCT PATH**；产品路径走 `terminal-pty.ts`，**该文件零锁**、纯委派给 pinned 服务。`member-execution.mjs` 也没有锁。`[plugin] .../terminal.ts:54`、`:525-527`、`:588-598`；`[plugin] packages/runtime/team-services/src/terminal-pty.ts:523-540`；`[plugin] packages/runtime/src/plugin/vnext/member-execution.mjs:159-202`。
6. **`bash`（exclusive）与 `grep` 在上游调度器里根本不会并发，因为 bash 是屏障。** 要真并发只有两条路：改上游 bash 的分类（= CORE PATCH，红线禁止），或在 `tools.execute` 批量调度之外自己派发单调用（= 重写调度器，丢掉有序提交/屏障/abort drain）。判据不是「文件是否被写」，而是**共享 session 状态、事件序号、结算顺序**这三件事由谁拥有（§4 逐条）。`[test-use] .../tool-calls.ts:89-93`、`:204-206`；`[host-next] packages/core/tools/src/batch.ts:80-83`、`:187-193`。
7. **成文结论（可直接进设计文档）**：并发语义归上游调度器所有；我们只声明「一个 member 的一个 agent 同时只有一个 turn，一个持久 shell 同时只有一条 send」，不新增 member 级锁。**「要不要 member 级锁」的答案 = 不要**；仅当 `X` = 「插件自己在上游 batch 之外并发派发 tool body，且这些 body 共享 member 级可变状态（同一 PTY / 同一结算目录 / 同一 session 写入点）」成立时才需要，而当前三条都不成立。详见 §5。

---

## 1. 上游调度机制：调用链逐步展开

### 1.1 入口：assistant message 完成 → 取 tool calls

- step 等待 assistant message 完整落盘后才取 tool calls，**不在流式过程中启动工具**：`[test-use] packages/core/agent-loop/src/agent.ts:532-540`（`message.content.filter(block => block.type === 'tool-call')` → `executeToolCalls(...)`）。
- 设计正本明确这一点是刻意的（改变它会动到 assistant-message 权威与 replay）：`[test-use] .agents/notes/implemented/feature/2026-07-10-parallel-tool-call-execution.md:89`（Alternatives: "Start calls while the model streams"）、`:29`（"The loop waits for the complete assistant message"）。

### 1.2 计划：每个调用一个独立 exec 对象，参数只解析一次

- `planned = toolCalls.map(block => ({ block, exec: { callId, name, arguments: parseArguments(...), agent, signal } }))`：`[test-use] packages/core/agent-loop/src/tool-calls.ts:72-81`。
- 设计正本要求「每个调用一个不同的 `ToolExecution`」（包装器可能替换 `exec.signal`，不能共享对象）：`[test-use] .../tool-calls.ts:71` 注释；`[test-use] .agents/notes/.../2026-07-10-parallel-tool-call-execution.md:43`。

### 1.3 分类：`executionMode()`，fail-closed 到 exclusive

- 分类只认「定义上存在 `isConcurrencySafe` 且对本次参数返回**严格 `true`**」；未知工具、隐藏工具、未声明、参数非法、分类器抛异常，**一律 exclusive**：`[test-use] packages/core/tools/src/index.ts:1296-1313`。
- 类型契约（unary、同步、纯、只读参数）：`[test-use] packages/core/tools/src/index.ts:270-282`（`isConcurrencySafe?(args: unknown): boolean`）、`packages/core/tools/src/schema.ts:508`；`defineTool` 在调用用户分类器前先校验参数、非法即 `false`：`[test-use] packages/core/tools/src/schema.ts:626-631`。
- 设计正本的取舍（为什么不做 sibling-aware / resource-aware 分类）：`[test-use] .agents/notes/.../2026-07-10-parallel-tool-call-execution.md:21`（关系型规则无法表达 ⇒ 依赖 sibling 的调用保持 exclusive）、`:81`（sibling/resource-aware 分类被否：需要跨工具的资源身份与冲突语义）。

### 1.4 分组：连续 parallel 成组，exclusive 单元素 + 屏障

- `const group = mode === 'parallel' ? planned.slice(next) : [first]`，`next += outcome.consumed` 后重新分类：`[test-use] packages/core/agent-loop/src/tool-calls.ts:85-100`。
- 组内**惰性再分类**：启动下一个之前重读 `executionMode`，一旦翻成 exclusive 就停止补池、等当前池排空，留作下一个屏障：`[test-use] packages/core/agent-loop/src/tool-calls.ts:199-214`（`if (nextToStart > 0 && mode === 'parallel' && ... !== 'parallel') break`）。
- 例子（`[parallel, parallel, exclusive, parallel]` → 三组）：`[test-use] .agents/notes/.../2026-07-10-parallel-tool-call-execution.md:36-41`。
- 注意：**registry 变更会改变未启动调用的分类**（工具注册是调度边界）：`[test-use] packages/core/agent-loop/src/tool-calls.ts:86-87` 注释。这正是「多个执行面各自注册同名/不同名工具」必须尊重的边界。

### 1.5 并发上限：每个 step 一个滚动池，默认 10，配置 1 = 全串行

- 默认值：`[test-use] packages/core/agent-loop/src/constants.ts:6`（`DEFAULT_MAX_PARALLEL_TOOL_CALLS = 10`）。
- 配置面（volatile，可热更新；`min(1)`）：`[test-use] packages/core/agent-loop/src/index.ts:294-297`、`:334-335`、`:359`。
- 池的推进：`while (... inFlight.size < maxParallelToolCalls)` + `Promise.race` 收割 + 继续补池：`[test-use] packages/core/agent-loop/src/tool-calls.ts:199-214`、`:219-231`。
- 「exclusive 组就是容量为 1 的池，cap=1 全串行」：`[test-use] .agents/notes/.../2026-07-10-parallel-tool-call-execution.md:43`；单测 `[test-use] packages/core/agent-loop/tests/tool-calls.spec.ts:311`（`maxParallelToolCalls: 1 is fully serial`）。

### 1.6 有序阶段 vs 重叠阶段：只有 dispatch/body 重叠

- `prepare`（pre-execute / guard / policy）在**单一有序 lane** 里 await，之后 `dispatch` 才并发展开；`commitReady()` 用模型序游标逐个 `finalize/finish`：`[test-use] packages/core/agent-loop/src/tool-calls.ts:147-161`、`:165-197`、`:199-214`。
- 设计正本的原话："Only dispatch and the tool body overlap. `tools/pre-execute` and `tools/post-execute` run in model order because middleware may maintain ordering-sensitive state."：`[test-use] .agents/notes/.../2026-07-10-parallel-tool-call-execution.md:45`。
- **对我们的直接含义**：若我们让两个 tool 在「不同执行面」并发，而它们都挂 `tools/pre-execute` 监听（我们的 centre 就挂），那么 pre-execute 的**模型序假设**会被打破 —— 除非我们仍然走同一个 `tools.execute` 批量入口（它内部保证）。

### 1.7 结算：`tool/call` 先落，`tool/result` 按模型序提交并引用 call seq

- 每个 started call 在 pre-execute 之前 append `tool/call` 并保存 seq：`[test-use] packages/core/agent-loop/src/tool-calls.ts:263-266`。
- 结果与 call 成对：`session.append('tool/result', ..., { surfaceOp: 'append', sourceEventSeqs: [callSeq] })`：`[test-use] packages/core/agent-loop/src/tool-calls.ts:269-289`。
- 提交游标只在槽位就绪时前进，`additionalContexts` 同序收集：`[test-use] packages/core/agent-loop/src/tool-calls.ts:147-161`。
- 会话日志是唯一权威，历史始终按**调用顺序**观察结果，与完成顺序无关：`[test-use] .agents/notes/.../2026-07-10-parallel-tool-call-execution.md:13`、`:47`。
- 崩溃/失败恢复依赖这张配对表（`ToolCallRecovery` 在 `step/end` 丢弃 pending，在 `tool/result` 命中后删除）：`[test-use] packages/core/session/src/repair.ts:105-150`（尤其 `:118-123`、`:131-144`）。

### 1.8 取消与调度器失败：先排空、再合成未启动调用的结果

- abort 时停止补池，已启动的按序提交，未启动的追加合成错误结果（`tool call aborted before dispatch`），随后才返回：`[test-use] packages/core/agent-loop/src/tool-calls.ts:238-243`、`:249-260`。
- 调度器内部失败：停止新派发、`Promise.allSettled(inFlight)` 排空、再抛第一个错误；由 step 记录保守恢复结果：`[test-use] packages/core/agent-loop/src/tool-calls.ts:232-236`；`[test-use] packages/core/agent-loop/src/agent.ts:333-360`（`ToolCallRecovery.results()` 回填）。
- 设计正本："An abort stops replenishment, waits for already-started calls, commits their results in order, drains accepted batch context after those results, and records synthetic aborted call/result pairs for undispatched calls."：`[test-use] .agents/notes/.../2026-07-10-parallel-tool-call-execution.md:49`。

### 1.9 turn 级不变量：每 agent 同时只有一个 driver

- phase 是互斥状态机（`idle` / `maintenance` / `running`）：`[test-use] packages/core/agent-loop/src/agent.ts:46-54`。
- `runMaintenance()` 在非 idle 时**直接抛** `agent "..." already has active work`：`[test-use] packages/core/agent-loop/src/agent.ts:183-186`。
- `wakeDriver()`：非 idle 时**不**起新 driver，只把 wake 闩住（maintenance / aborted 才有闩）；idle 时才建 AbortController + running phase + `kick()`：`[test-use] packages/core/agent-loop/src/agent.ts:214-232`。
- 运行中到达的输入全部落到 durable inbox；driver 在 turn/step 边界自己 claim（`claim()` 一次消费 next-step 全部 + 至多 1 个 next-turn）：`[test-use] packages/core/agent-loop/src/agent.ts:154-176`；`[test-use] packages/core/agent-loop/src/inbox.ts:109-114`。
- driver 主循环 `while (await this.turn()) {}`，turn 内 `while (true)` 走 step：`[test-use] packages/core/agent-loop/src/agent.ts:252-262`、`:296-330`。
- **这就是「同一成员只有一条命令在途」的上游根**：不是某个工具锁，而是「每 agent 单 driver」这个全局不变量。

### 1.10 0.2.2-rc.5 的迁移（语义不变，位置与 API 变了）

- 调度器从 `agent-loop/src/tool-calls.ts` 迁到 **`packages/core/tools/src/batch.ts`**，模块注释与 rc.2 逐字一致：`[host-next] packages/core/tools/src/batch.ts:1-12`。
- 调用点改为 `this.loopCtx.tools.execute({ calls: toolCalls, signal, agent, log, maxParallelToolCalls, toolSet })`：`[host-next] packages/core/agent-loop/src/agent.ts:594-608`；`tools.execute` 在 rc.5 是**批量**入口（rc.2 是单调用入口）。
- 分组/屏障/惰性再分类/有序提交逻辑等价：`[host-next] packages/core/tools/src/batch.ts:72-96`、`:120-235`（`:187` 池上限、`:192` 屏障重分类）。
- 分类实现等价（fail-closed）：`[host-next] packages/core/tools/src/pipeline.ts:106-114`。
- **对我们的直接含义**：任何「包住 `tools.execute`」的 seam 必须同时理解两种形状（单调用 / `{calls}` 批量）。本仓库已经有了这个形状判定与 typed 拒绝：`[plugin] packages/runtime/src/plugin/vnext/tool-executor-mount.mjs:350-429`（拒绝把 batch 塞进单调用 seam，`:403-429` 按宿主的形状派发）。

### 1.11 把一个 step 的完整时序连起来（以 `[parallel A, parallel B, exclusive bash]` 为例）

把 §1.1–§1.8 串成一条时间线，便于在设计文档里直接描述「我们在哪一环插进去」：

| 步 | 发生什么 | 归属 | 证据 |
| --- | --- | --- | --- |
| 1 | assistant message 完整落盘，取出三个 tool-call block | 上游 agent-loop | `[test-use] agent.ts:532-540` |
| 2 | 为每个调用建独立 `exec`（callId / 已解析参数 / agent / signal） | 上游 | `[test-use] tool-calls.ts:72-81` |
| 3 | 对三个调用各跑一次 `executionMode()`：`A=parallel`、`B=parallel`、`bash=exclusive` | 上游 + 工具分类器 | `[test-use] tool-calls.ts:85-100`；`packages/core/tools/src/index.ts:1296-1313` |
| 4 | 第一组 = `[A, B]`（连续 parallel），`bash` 留作下一组的单元素屏障 | 上游 | `[test-use] tool-calls.ts:89-93` |
| 5 | **有序 lane**：A 的 `tools/pre-execute` → A 的 `tool/call` append（得 `callSeqA`）→ 启动 A 的 body | 上游（串行） | `[test-use] tool-calls.ts:147-161`、`:263-266` |
| 6 | 同样有序地 prepare B、append `tool/call`（得 `callSeqB`）、启动 B 的 body —— **只有 body 与 A 重叠** | 上游 | 同上；`.agents/notes/...:45` |
| 7 | A、B 各自完成，`commitReady()` 按模型序等 A 先就绪：append `tool/result(A)` 带 `sourceEventSeqs:[callSeqA]`，再 B | 上游 | `[test-use] tool-calls.ts:147-161`、`:269-289` |
| 8 | 第一组排空后，`bash` 的组才开始：prepare → `tool/call` → body（此刻**没有**其它 body 在途） | 上游（屏障） | `[test-use] tool-calls.ts:89-93`、`:199-214` |
| 9 | bash 的 body 内部：`serialized(owner, ...)` —— 即使有第二个 bash 调用，也在此排队等待 | 工具自身 | `[test-use] tool-bash-persistent/src/index.ts:399-413`、`:431` |
| 10 | bash 结果提交后，step 关闭，进入下一 step 或 turn 结束 | 上游 | `[test-use] agent.ts:296-330` |

**这张表就是「最小必要改动」的边界图**：我们唯一合法插入点在第 5/6 步**外层的批量入口**（即 `tools.execute` 的调用方或包装），不能落在第 5–9 步之间重排顺序，也不能在第 10 步之后追加第二套提交。

---

## 1.12 一个必须说清的点：`isConcurrencySafe` 的分类是「逐参数」而非「逐工具名」

这点决定了我们能不能通过「配置」让某个工具变成并发：**不能**。分类器拿 `args` 判定，且只有「严格返回 `true`」才算并行，其它一切（未声明 / 抛错 / 返回非 true）落到 exclusive：

- 契约：`isConcurrencySafe?(args: unknown): boolean`，unary、同步、纯函数、必须读 `args` 决定（`[test-use] packages/core/tools/src/index.ts:270-282`）。
- 参数在分类器之前已经解析并校验；校验失败直接 `false`：`[test-use] packages/core/tools/src/schema.ts:626-631`。
- 未提供分类器 ⇒ 不挂 `TOOL_RUNTIME_SCHEDULER` 的分类能力 ⇒ 一律 exclusive：`[test-use] packages/core/tools/src/schema.ts:573`、`:508`。
- 兜底：`executionMode()` 的 try/catch + 白名单判定：`[test-use] packages/core/tools/src/index.ts:1296-1313`。

**推论**：想让 `bash` 变并发，只能改上游源码（`CORE_SEAM_BLOCKER`）或在插件里注册一个**替代实现的 bash 工具**（违反 A5-NATIVE-01/02：不得替换工具定义）。两者都在红线内，因此「bash 并发」不是可配置项。

---

## 2. 有状态工具（bash 类）的并发处理

### 2.1 两个 `bash` 实现，两套并发答案

| 实现 | 分类 | 进程模型 | 命令级串行机制 |
| --- | --- | --- | --- |
| `@deepseek-ai/dsh-tool-bash`（非持久） | **exclusive**（未声明分类器） | 每次调用 spawn 独立子进程（无共享 shell 状态） | 仅靠调度器屏障；工具自身无命令队列（后台作业走 jobs 注册表，本核查未展开） |
| `@deepseek-ai/dsh-tool-bash-persistent`（持久 PTY） | **exclusive**（未声明分类器） | 每 Agent 一个持久 shell（`WeakMap<Agent, ...>`） | **工具内 per-Agent 队列**（等待）+ **服务端 `SEND_ACTIVE` 硬拒绝**（兜底） |

证据：非持久工具定义 `[test-use] packages/shell/tool-bash/src/index.ts:373-380`；持久工具定义 `[test-use] packages/shell/tool-bash-persistent/src/index.ts:414-448`；两者在 `packages/shell/*/src/` 中**均无 `isConcurrencySafe`**（`grep -rn isConcurrencySafe packages/shell/*/src` 空结果，两代同）。

### 2.2 持久 bash 的 per-Agent 队列（等待语义）

```ts
const queues = new WeakMap<Agent, Promise<void>>()
const serialized = async <T>(owner: Agent, operation: () => Promise<T>): Promise<T> => {
  const prior = queues.get(owner) ?? Promise.resolve()
  const run = prior.then(operation, operation)
  const tail = run.then(() => undefined, () => undefined)
  queues.set(owner, tail)
  ...
}
```
`[test-use] packages/shell/tool-bash-persistent/src/index.ts:399-413`；工具 body 整体包在 `serialized(owner, ...)` 里：`:431`。**关键**：第二个命令**排队等待**，不会报错。`[host-next]` 同款仍在：`[host-next] packages/shell/tool-bash-persistent/src/index.ts:403-413`、`:435`。

### 2.3 每 Agent 一个 shell，创建是单飞

- `pending = new WeakMap<Agent, Promise<TerminalSessionId>>()`、`live = new Map<Agent, TerminalSessionId>()`：`[test-use] packages/shell/tool-bash-persistent/src/index.ts:223-227`；`get()` 命中 `pending` 直接复用：`:250-253`。
- 含义：并发到达的两个 bash 调用不会各自开一个 shell；它们先共享同一次创建，再在 `serialized()` 里排队。

### 2.4 服务端兜底：`SEND_ACTIVE`（拒绝语义）

- pinned 服务：`if (record.active !== undefined) throw new TerminalError('... already has an active send', 'SEND_ACTIVE')`，settle 后清空：`[test-use] packages/terminal/terminal/src/index.ts:243-252`（`:246` 抛）。
- 后端 session 自身**再**有一道：`[test-use] packages/terminal/terminal-bash/src/session.ts:328-340`（`:337` 抛，且区分 draining write / foreground interrupt）。
- `[host-next]` 同款：`[host-next] packages/terminal/terminal/src/index.ts:227`。
- **含义**：即使有人绕过工具的队列直接 `startSend`，也只会得到 typed `SEND_ACTIVE`，**不会**把两条命令交错写进同一个 PTY。这是上游自己提供的「安全失败」而不是「额外锁」。

### 2.5 rc.5 新增：per-Session 的 `workingDirectory` 串行链

- `WorkingDirectoryService.serialize()`：以 `session` 为键的 promise 链，`ensure()`/`set()` 全走这条链：`[host-next] packages/session/working-directory/src/index.ts:239-255`（`:155`、`:189` 调用点）。
- 谁在用：持久 bash 创建 shell 前 `await ctx.workingDirectory.ensure(owner, ...)`：`[host-next] packages/shell/tool-bash-persistent/src/index.ts:258`，静态注入声明 `:445`；`grep`/`read` 同样走 `search-core.ts`：`[host-next] packages/fs/tool-fs-search/src/search-core.ts:208`。
- **含义**：rc.5 里「工具 body 直接写 session」这件危险事（append `working-directory/change` + `agent.inject` 通知）已经被上游自己按 session 串行化了：`[host-next] packages/session/working-directory/src/index.ts:211-236`。这是「并发安全工具可以共享 session 写入点」的官方范式——**串行化放在服务里，不放在调度器里**。

### 2.6 rc.2 没有这层

`[test-use] packages/session/` 下无 `working-directory` 包（`ls` 结果中不存在）；rc.2 的 `grep`/`bash` 各自用 session header 的 cwd / 自身 PTY cwd，不共享这个写入点。因此 **rc.2 上「允许并发」比 rc.5 更缺一层保护**（§6.1）。

---

## 3. 我们插件现有的锁：位置、语义、与上游的重叠/缺口

### 3.1 逐处核对

| 位置 | 语义 | 与上游的关系 | 判定 |
| --- | --- | --- | --- |
| `[plugin] packages/runtime/team-services/src/terminal.ts:374`、`:525-527` | `TerminalSessionRecord.active`；同一 session 第二次 `startSend` 抛 `TERMINALS_SEND_ACTIVE`（**拒绝**） | **再实现** pinned `TerminalSessionService` 的同款 per-session `SEND_ACTIVE` 契约（`[test-use] packages/terminal/terminal/src/index.ts:246`）。因为该 confined face 自己 provide 整个 `terminals` service，必须自带这道闸 | 重复实现同一契约；**不是** member 级锁 |
| 同上 `:588-598`、`:629-641` | settle 时清 `active`；`kill()` 先 `await active.done` 再删 session | 与 pinned 服务的 settle/close 顺序同构 | 重复实现；语义一致 |
| 同上 `:54-59`（文件头 banner） | **RETIRED FROM THE PRODUCT PATH**（2026-11-11） | 产品 composition 改声明 `terminal: { mode: 'pty' }` | 产品路径**不经过**此锁 |
| `[plugin] packages/runtime/team-services/src/terminal-pty.ts:523-540` | `startSend` 只做 policy 代际检查后 **纯委派** `raw.startSend(...)` | `raw` = pinned `TerminalSessionService`，`SEND_ACTIVE` 由上游抛 | **零锁**；上游语义 |
| 同上 `:470-521` | `spawn`：owner 绑定 + policy revision + process 授权（deny/ask/allow）+ 记录写入根 | 与并发无关；是权限代际闸 | 不参与串行 |
| `[plugin] packages/runtime/src/plugin/vnext/member-execution.mjs:159-202` | centre 安装、settlement store（per member 目录）、崩溃恢复 | **无锁**。`settlementStore.recoverUnsettled()` 在 bind 时把 RUNNING 变 UNKNOWN | 无并发控制；bind 时假定静默（§4 R6） |
| `[plugin] packages/runtime/team-sandbox/src/terminal.ts:214-216` | `pending.get(key)` 单飞：同一 `(team, member, toolBinding)` 的并发 `acquire()` 合并为一次 spawn | 与上游 `persistentShells` 的 `pending` 单飞同构（`[test-use] .../tool-bash-persistent/src/index.ts:223-227`、`:250-253`） | **幂等去重**，不是命令串行；方向正确 |

### 3.2 产品路径上真正生效的三道（全部来自上游）

1. **每 agent 单 turn**：`[test-use] packages/core/agent-loop/src/agent.ts:183-186`、`:214-232`。
2. **exclusive 屏障**（bash 两实现都未声明并发安全）：`[test-use] packages/core/agent-loop/src/tool-calls.ts:85-100`、`:199-214`；`:1296-1313` fail-closed。
3. **持久 bash 的 per-Agent 队列 + 服务端 `SEND_ACTIVE`**：`[test-use] packages/shell/tool-bash-persistent/src/index.ts:399-413`；`[test-use] packages/terminal/terminal/src/index.ts:246`。

三道都**不在**我们的代码里；我们没有任何一行代码是「产品路径上的并发保证」。

### 3.3 缺口核查：上游没有、我们也没补的

| 关注点 | 上游是否提供 | 我们是否补 | 结论 |
| --- | --- | --- | --- |
| 同 member 不同工具之间的互斥 | **无**（不设计这种锁；粒度是「工具分类」） | 无 | 一致；不需要 |
| 同一 tool binding 的重复 shell | 上游 per-Agent 单飞 | 我们 per-binding 单飞 | 冗余但无害（两层键不同：Agent vs binding identity） |
| 结算记录并发写 | per-进程 single-writer 锁（同 pid 可重入）：`[plugin] packages/runtime/settlement/execution-settlement.ts:1473-1487`、`:1855-1866` | — | 同进程内并发**不是**冲突；跨进程才 `SETTLEMENT_WRITER_CONFLICT` |
| 工具 body 写 session | rc.5 由 `workingDirectory` 服务串行；rc.2 无 | 无 | **rc.2 上这是缺口**（§4 R1） |

### 3.4 三个「看起来像锁、但不是命令串行」的机制（避免误判）

审查时容易把下面三处当成为我们提供并发保证，实际它们解决的是别的问题：

| 机制 | 它实际解决的问题 | 为什么不是命令串行 | 证据 |
| --- | --- | --- | --- |
| 结算目录的 writer lock | **跨进程**互斥写入（同一目录只允许一个活 writer；**同 pid 可重入**） | 我们插件全部跑在同一个 Host 进程内，同 pid 重入 ⇒ 进程内并发写**不会**被它挡住 | `[plugin] packages/runtime/settlement/execution-settlement.ts:1473-1487`、`:1852-1866`；`:88`「single-writer premise」 |
| spawn 单飞（`pending`/`inFlight` dedupe） | **幂等**：同一个 `(team, member, toolBinding)` 并发 acquire 只 spawn 一次 | 它把「N 个并发请求」合并成「1 次创建 + N 个使用者」，之后这 N 条命令仍然并发 | `[plugin] packages/runtime/team-sandbox/src/terminal.ts:214-216`；上游同构 `[test-use] tool-bash-persistent/src/index.ts:223-227`、`:250-253` |
| fact ledger 的同步落盘 | **原子性**：`node:fs` 同步写 + 单线程事件循环 ⇒ 单条记录不会交错 | 保证的是「每条 fact 完整写下去」，不保证「两条 fact 的先后符合模型序」 | `[plugin] packages/runtime/src/plugin/vnext/fact-ledger.mjs:44-56` |

**结论**：这三处都**不能**替代「命令级串行」。真正提供命令级串行的只有 §3.2 的三道（全部来自上游）。

---

## 4. 允许 `bash`/`grep` 并发的风险清单

先给判据：**一条并发改动是否越界，只看三件事归谁所有** ——（a）session 事件序号与 `tool/result` 的模型序提交；（b）abort/turn 边界的排空责任；（c）共享可变状态（PTY、结算文件、session 写入点）。三者都仍归上游调度器 = 安全；任一被搬到我们手里 = 我们在重写调度器。

| # | 风险 | 上游是否已处理 | 我们需要做什么 |
| --- | --- | --- | --- |
| R1 | **结果乱序 / 事件序号错位**：自己 append `tool/result` 会破坏模型序提交与 `sourceEventSeqs` 配对 | 在上游调度器内部已处理（`[test-use] .../tool-calls.ts:147-161`、`:269-289`）；**调度器之外不处理** | 绝不自己 append `tool/call` / `tool/result`；一律走 `ctx.tools.execute`（rc.5 传 `{calls}`） |
| R2 | **abort 漏排空**：tool 结果落在 `step/end` 之后 → `ToolCallRecovery` 在 `step/end` 清表，result 变孤儿 | 上游 abort 分支负责 drain + 合成 skipped 结果（`[test-use] .../tool-calls.ts:238-243`；`[test-use] packages/core/session/src/repair.ts:118-123`） | 任何第二派发路径必须挂同一个 step signal，并在 step 关闭前排空 |
| R3 | **pre/post-execute 有序假设被打破**：我们的 centre 在 `tools/pre-execute` 记录 admission/execution fact；两个 body 并发会让 fact 交错 | 上游明确只让 dispatch/body 重叠（`[test-use] .agents/notes/...:45`） | 保持批量入口；不要在 seam 里并发调用 `tools.execute` 两次 |
| R4 | **同一 PTY 双写**：两个 bash 打同一 session | 已处理：工具队列等待 + 服务端 `SEND_ACTIVE`（`[test-use] .../tool-bash-persistent/src/index.ts:399-413`；`.../terminal/src/index.ts:246`） | 不要再加队列（会与上游队列形成两级排队/顺序反转）；保留上游的 typed 拒绝 |
| R5 | **权限代际竞态**：并发 send 与 policy revision 变更相撞 | 已处理：`startSend` 前查代际，旧代 kill 并抛 `PTY_POLICY_STALE`（`[plugin] .../terminal-pty.ts:523-535`） | 保持「拒绝 + kill」而非「排队重试」 |
| R6 | **结算恢复误判**：`recoverUnsettled()` 在 bind 时把在途记录判成 UNKNOWN | 未处理（该 sweep 假定 bind 时静默，`[plugin] .../member-execution.mjs:187-192`） | 若引入并发，必须保证 re-bind 不与在途执行重叠；否则会产出假 UNKNOWN |
| R7 | **workspace 语义竞态**：bash 写、grep 读同一文件 → 读到半写状态 | 内核/文件系统层不保证；这是 lane（读写范围）设计问题 | 用蓝图 lane 解决（两个工具不同 write 范围，或一个只读），**不要**用并发 gate 解决 |
| R8 | **两代宿主行为不一致**：rc.2 `grep` = exclusive，rc.5 `grep` = parallel（`[host-next] packages/fs/tool-fs-search/src/grep.ts:297`、`glob.ts:337`；rc.2 两文件均无分类器） | 各代自洽；跨代不自洽 | 若设计文档写「bash∥grep 可并发」，rc.2 上**做不到**（bash 屏障 + grep exclusive）；至少不能作为跨代统一承诺 |
| R9 | **`maxParallelToolCalls` 被我们改写**：spawn 级配置变化会改变全局并发度 | 上游配置面（`[test-use] .../index.ts:334-335`） | 不要为某个面单独调这个全局旋钮；它属于部署，不属于 member |

补充一条**非风险**：`grep` 本身是只读、无 session 观察记录（rc.5 注释 "Matches record no file observation"：`[host-next] packages/fs/tool-fs-search/src/grep.ts:296`），所以 rc.5 宣布它并发安全是有依据的；`bash` 相反，有持久 cwd/env 状态，上游明确写 "Bash has no proven input-sensitive classifier and remains exclusive"（`[test-use] .agents/notes/...:63`；`[host-next]` 同段仍在 `:63`）。

### 4.1 三条高危项的判据展开（R1 / R2 / R3）

这三项不是「概率风险」，而是**一旦自己派发就必然发生**的破坏。判据如下：

- **R1（事件序号）**：`tool/result` 的权威性来自 `sourceEventSeqs: [callSeq]` 这条边——它把结果绑回它对应的 `tool/call`。任何人都可以 `session.append`，但只有调度器手里的 `callSeq` 是对的。若我们在插件里 append，要么拿不到 `callSeq`（得到无父边界的孤儿结果），要么伪造一个（污染 session 图，`ToolCallRecovery` 会按这个伪造边配对，导致崩溃恢复错乱）。证据：`[test-use] packages/core/agent-loop/src/tool-calls.ts:263-266`、`:269-289`；`[test-use] packages/core/session/src/index.ts:696-749`（`append` 的 `surfaceOp` / `sourceEventSeqs` 形参，同步、无并发保护）。**判据：只要不自己 append，R1 不成立。**
- **R2（abort 排空）**：`ToolCallRecovery` 在 `step/end` **无条件清空 pending**（`[test-use] packages/core/session/src/repair.ts:118-123`）。若我们持有的第二个派发路径在 `step/end` 之后才返回结果，那条 result 就成了「无人认领的孤儿」——session 能落盘，但配对表里没有它。上游为此专门在 abort 分支停止补池 + 对未启动调用合成 skipped 结果（`[test-use] packages/core/agent-loop/src/tool-calls.ts:238-243`、`:249-260`）。**判据：任何第二个派发路径必须挂同一个 step signal，并在返回前排空；做不到就不要引入第二路径。**
- **R3（有序中间件）**：上游只让 dispatch/body 重叠，pre/post-execute 保持模型序，原因是「middleware 可能维护顺序敏感状态」（`[test-use] .agents/notes/...:45`）。我们的 centre 在 `tools/pre-execute` 里记录 admission / execution fact（`[plugin] packages/runtime/src/plugin/vnext/member-execution.mjs:159-186` 的安装顺序表明 fact 记在 pre-execute 阶段），所以顺序敏感状态**确实存在**。**判据：只要仍走同一个批量入口，pre-execute 的有序性由上游保证；一旦并行调两次 `tools.execute`，有序性立即丢失。**

### 4.2 引入并发前必须能回答的四个问题（checklist）

若将来有人提「让 bash 与 grep 并发」，请先要求回答这四问；任一答不出就是 `CORE_SEAM_BLOCKER` 或设计缺口：

1. **谁提交结果？** 若答案不是「上游调度器自己」，则 R1/R2 全部暴露。
2. **第二个 body 在哪个 step signal 下运行？** 若与主 step 不同，abort 语义分叉；若相同但派发在批量之外，`ToolCallRecovery` 的边界会被跨过。
3. **共享可变状态有哪些、分别归谁串行？** 当前是：一个 PTY（上游队列 + `SEND_ACTIVE`）、一个结算目录（进程内无锁，跨进程 writer lock）、一个 session 写入点（rc.5 有 `workingDirectory.serialize`，rc.2 无）。这三者中任何一项若改由插件承担，就必须同时给出它的串行化方案。
4. **跨代是否成立？** rc.2 上 `grep` 是 exclusive、bash 是屏障 ⇒ bash∥grep **在两代都不是「上游默认可得」的行为**（rc.5 只是把 grep 变并行，bash 仍是屏障，所以仍然得不到 bash∥grep）。详见 §6.1。

---

## 5. 可直接写进设计文档的成文结论

1. **并发语义属于上游调度器，不属于 member**：DSH 对一个 assistant step 内的工具调用按「工具自声明的并发分类」分组——连续 `parallel` 进滚动池（默认上限 10），`exclusive` 是单元素组并构成顺序屏障；pre/post-execute 与 `tool/result` 提交始终按模型顺序。
2. **每个 member 的每个 agent 同时只有一个 turn**（`runMaintenance` 非 idle 即拒绝、`wakeDriver` 只在 idle 起 driver、其余输入进 durable inbox 排队），因此「同一成员同一时刻只有一条命令在途」是该不变量 + bash 的 exclusive 分类 + 持久 bash 的 per-Agent 队列三者叠加的**自然结果**。
3. **我们在产品路径上没有并发锁**：`terminal-pty.ts` 零锁并委派给 pinned `TerminalSessionService`（其 `SEND_ACTIVE` 是拒绝语义）；`terminal.ts` 的 `session.active` 是同一契约在**已退役** confined face 上的再实现；`member-execution.mjs` 无锁。
4. **不新增 member 级锁**：它会与上游的 per-agent 队列叠加成两级排队，并把「逐工具独立 lane」的并发收益清零；共享状态（PTY / 结算目录 / session 写入点）的风险应由 lane 设计与上游服务级串行解决。
5. **不新增第二派发路径**：任何绕过 `ctx.tools.execute` 的并发派发都会失去有序提交、exclusive 屏障、abort 排空与崩溃恢复配对，等价于重写调度器——这是 CORE PATCH 级别的行为变更，不是「最小必要改动」。
6. **若未来确实要 `bash`∥`grep`**：前置条件只能来自上游（bash 获得经证明的并发安全分类），或来自「两个面各自一个 agent/session」的架构（不同 agent 之间本就没有共享 turn 不变量）；插件侧不需要、也不应该自己加锁。

---

## 6. 附录

### 6.1 两代基线的并发差异（做跨代设计时必须知道）

| 维度 | `[test-use]` 0.2.0-rc.2 | `[host-next]` 0.2.2-rc.5 |
| --- | --- | --- |
| 调度器位置 | `packages/core/agent-loop/src/tool-calls.ts` | `packages/core/tools/src/batch.ts` |
| 调用入口 | `executeToolCalls(ctx, turn, step, toolCalls, signal, acceptContext)` | `ctx.tools.execute({ calls, signal, agent, log, maxParallelToolCalls, toolSet })` |
| 分类实现 | `ToolRuntime.executionMode()`（`packages/core/tools/src/index.ts:1303`） | `ToolExecutionPipeline.executionMode()`（`packages/core/tools/src/pipeline.ts:106`） |
| `grep` / `glob` | **exclusive**（无分类器） | **parallel**（`grep.ts:297`、`glob.ts:337`） |
| `bash`（两实现） | exclusive | exclusive（未变） |
| per-Session 工作目录串行 | 无该服务 | `WorkingDirectoryService.serialize()`（`packages/session/working-directory/src/index.ts:239-255`） |
| 持久 bash 队列 / `SEND_ACTIVE` | 有 | 有（未变） |
| 每 agent 单 turn | 有 | 有（未变） |

### 6.2 本次核查用到的复核命令（只读）

```bash
# 分类与调度（rc.2）
grep -n "isConcurrencySafe" packages/core/tools/src/index.ts packages/core/tools/src/schema.ts
sed -n 60,250p packages/core/agent-loop/src/tool-calls.ts
# 分类声明面（两代对比）
grep -rn "isConcurrencySafe: () => true" packages --include=*.ts | grep -v tests
# 持久 bash 队列与服务端拒绝
grep -n "const queues\|const serialized\|return serialized" packages/shell/tool-bash-persistent/src/index.ts
grep -n "SEND_ACTIVE" packages/terminal/terminal/src/index.ts packages/terminal/terminal-bash/src/session.ts
# turn 不变量
grep -n "already has active work\|private wakeDriver\|private async kick" packages/core/agent-loop/src/agent.ts
# 我们的锁
grep -n "session.active\|TERMINALS_SEND_ACTIVE" packages/runtime/team-services/src/terminal.ts
```

### 6.3 本核查**未**覆盖 / 留待后续

- **PTC（`run_code`）内部的子派发**：设计正本写明它**不在**本调度器之内——模型只发一个原生 `run_code` 调用，`run_code` 与其内部派发队列保持串行，`mode: 'both'` 下的原生兄弟调用才走普通调度器（`[test-use] .agents/notes/.../2026-07-10-parallel-tool-call-execution.md:51`；验证段 `:71`「PTC mode coverage pins its serial boundary」）。S8 若涉及 PTC 路径需要单独一轮核查。
- **`tool-terminal` 交互式终端**的并发语义（与 `bash` 不同工具）：本次未展开。
- **后台作业（`run_in_background`）与 jobs 注册表**的容量/归属语义：本次未展开。
- **MCP / 远程工具**是否声明并发安全：本次未逐包核对。
- **实测**：本次是静态核查（源码 + 设计正本 + 单测断言），**没有**起 Host 做并发探针；§4 R1/R2 的结论来自代码路径而非运行时观测。若要升级为「已验证」，建议用 `tests/homes/` 下一个隔离 world 跑两条并发 tool call 并检查 session 日志的 `tool/call`/`tool/result` 配对与顺序（不触碰 `:3080`）。

---

## 7. 与既有 memo 表述的对齐（不是勘误，是精确化）

同一批 memo 里已经有三处在讲「一条命令在途」，措辞的**载体**（谁提供这个保证）与本次核查结论需要对齐。逐条给出原文、本次核查的事实、以及建议的精确化写法。**本文件不修改这些文件**，只登记对齐意见，交由 owner 处理。

### 7.1 `01-EXECUTION-ARCHITECTURE.md:169`

- 原文：「**并发**：同一会话同一时刻只允许一条命令在途（与现有 bash 工具协议一致）。」
- 核查事实：这句话的方向是对的（per session），但把保证的**来源**留白了。真正提供它的有三层：上游 per-agent 单 driver（`[test-use] packages/core/agent-loop/src/agent.ts:183-186`、`:214-232`）、bash 的 exclusive 分类与屏障（`[test-use] packages/core/agent-loop/src/tool-calls.ts:89-93`）、持久 bash 的 per-Agent 队列 + 服务端 `SEND_ACTIVE`（`[test-use] packages/shell/tool-bash-persistent/src/index.ts:399-413`；`packages/terminal/terminal/src/index.ts:246`）。
- 建议精确化：「同一会话同一时刻只允许一条命令在途——由上游保证（per-agent 单 turn + bash 的 exclusive 屏障 + 持久 bash 的 per-Agent 队列/`SEND_ACTIVE`），插件不重复实现。」

### 7.2 `04-OPEN-QUESTIONS.md:663-677`（S8 的「1. 现状是什么」）

- 原文（`:667`）：「in-flight 锁是 per session：`packages/runtime/team-services/src/terminal.ts:91` 定义 `TERMINALS_SEND_ACTIVE`，判定读 `session.active`（`:520-524`）。」
- 核查事实：`TERMINALS_SEND_ACTIVE` 的定义与 `session.active` 判定确实在 `[plugin] packages/runtime/team-services/src/terminal.ts:92`（拒绝码）、`:374`（record 字段）、`:525-527`（判定）；但该文件在 `:54` 已标注 **RETIRED FROM THE PRODUCT PATH**，产品 composition 声明 `terminal: { mode: 'pty' }`（`[plugin] packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:487-495`；`packages/runtime/src/plugin/host.ts:2350` `nativeBashPty: true`），派发走 `terminal-pty.ts` 的无锁委派（`:523-535`）。因此「今天生效的 in-flight 闸」在产品路径上是**上游 pinned `TerminalSessionService` 的同款闸**，不是我们这份 confined 实现。
- 结论不受影响：粒度仍然是 **per session**，S8 的选项 A 与「per session ≠ per member，多面不破协议」的推理**成立**。建议只补一句来源说明，避免后续读者以为我们在产品路径上依赖了一个退役文件。

### 7.3 `05-BLUEPRINT-V6.md:47`、`:123`

- 原文（`:123`）：「多面之后 `bash` 与 `grep` 可并发——现有 in-flight 锁本就是 **per session**，故多面**不破**该协议，只把并发粒度放宽到 `(member, tool)`。」
- 核查事实：**结论成立，但「可并发」的成立条件需要写清**。两个工具各自有独立 session/PTY 时，互不共享 `SEND_ACTIVE` 闸，确实可以同时跑；同一 session 内仍然串行。需要补的前提有两条：(a) 它们在**不同 agent 或不同 session** 下执行，因为同一 agent 的同一 step 里 bash 仍是 exclusive 屏障——若两个「面」其实共享同一个 agent，则 `bash` 会挡住后续调用（`[test-use] packages/core/agent-loop/src/tool-calls.ts:89-93`）；(b) 跨代一致性：rc.2 的 `grep` 本身就是 exclusive，rc.5 才把它声明为并发安全（`[host-next] packages/fs/tool-fs-search/src/grep.ts:297`），所以「bash∥grep 可得」在 rc.2 上只能靠「不同 agent」这一条成立。
- 建议精确化：「多面（各自 session/agent）之间不共享 in-flight 闸，故可并发；同一 agent 的同一 step 内仍受 bash exclusive 屏障约束。」

### 7.4 `09-POC-S1-FEASIBILITY.md:49`、`:146`

- 原文（`:146`）：「| in-flight 锁 | `team-services/src/terminal.ts:91`、`:520-524` | `session.active` | "一条命令在途"（pinned law） | **per session**，多面不冲突 |」
- 核查事实：与 §7.2 同——该实现已退役，产品路径用的是 pinned 服务的同款语义；表格的结论列（per session、多面不冲突）**正确**，只是「载体」一列指向了退役文件。
- 建议：载体列改为「pinned `TerminalSessionService.startSend`（`[test-use] packages/terminal/terminal/src/index.ts:246`；PTY face 经 `terminal-pty.ts:523-535` 委派）」。

### 7.5 一句话总结对齐意见

**既有 memo 的语义结论（per session、多面不破协议、允许 S8=A）与本次核查一致；需要精确化的只有「这个保证由谁提供」——答案是上游，不是我们。** 因此这些文件无需改写结论，只需在载体处补来源，避免未来有人以为插件里有一把必须维护的锁。

---

## 8. 本次核查的边界与后续

| 项 | 状态 |
| --- | --- |
| 上游源码 | 只读（两个基线均未 build、未改动；`[test-use]` porcelain 空） |
| 本仓库既有文件 | 未修改（本文件是唯一新增；`git status` 中其余变动属于其他 lane 的在途工作，不是本次产生） |
| 提交 | 无 commit、无 push |
| 稳定实例 `:3080` | 未触碰（本核查全程静态读码，未起任何 Host/端口） |
| 结论强度 | 静态证据（源码 + 设计正本 + 单测断言）；运行时并发探针留待需要时补做（§6.3 末条） |
