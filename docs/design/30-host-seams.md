# 30 · 宿主 seam：upstream 公开契约、R1–R3 与宿主 pin

> 本篇承载 `04-decision-register.md` 的 12 条当前裁决：T6 #1–#2 / #4 / #13–#16、T9 #11、T11 #3；第 230 轮补入 3 条：T6 #3、T6 #9、T6 #17。按 seam 与登记表重排；逐主题台账是 04 的对应 T 行。T6 #1（R1–R3）与 `10-constraints.md` §2 双承载，正本在 10。
> 观察点：代码与 `docs/` 历史文档为 2026-12-09 当前树（编纂起点快照 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径）；`docs/design/` 内的互引按本卷当前树复核。
> 本篇只陈述仓内**已经存在**的契约与代码事实，不提出新契约，不给建议。
> 证据强度沿用记账式写法：**observed** = 本人逐行读过该行；**inferred** = 由多条 observed 行合成，行号本身不直接陈述该结论。
> 本篇有两套字母级，互不指代：seam 稳定性 **A/B/C** 在 §2 定义，证据强度 **E1–E4** 在 §6 定义。

## 0. 范围、用语与三代宿主

本篇的 **seam** 指 upstream 宿主（DSH）对外暴露的、Team 插件可以从外部合法使用的接入面。它必须同时满足两条：Team 仓库能用它，且**不需要**改动宿主源码（`AGENTS.md:6`）。任何 Team 能力若找不到这样的面，结论不是"先打补丁"，而是 `CORE_SEAM_BLOCKER`（`docs/ROUTER_RULES.md:206`）。

"代次"在本篇指宿主版本，不是一个版本内的历史层。仓内同时存在**三代** pin，且它们是并列的具名常量，不是同一个常量的连续值：legacy 世界（0.2.0-rc.2）、`NEXT_HOST`（0.2.2-rc.5）、`ALPHA_HOST`（0.2.3-alpha.3）（`tests/paths.mjs:70-72`、`:224`、`:292`）。旧一代常量**不随**新一代块移动，这是文件内的明文（`tests/paths.mjs:203-215`）。

本篇不覆盖 legacy 的 Team SessionEvent 世界。那个世界的事件词汇在本仓被明确禁止充当 Team-mode 权威（`AGENTS.md:80`）。

## 1. upstream 公开契约清单

七个接口面、一类组成面，另加一个客户端模块面。每节写四栏：**提供什么** / **Team mode 如何使用** / **稳定性依据** / **代码锚点**。另有第八个面不在四栏体例内：**客户端模块发现**——宿主 client module graph 动态发现声明 `dsh.client` 且导出 `./client` 的外部包（Architecture §40.6 `:2666-2672`），本仓消费点 = `packages/client/composition-shim/package.json:8-16`（`dsh.client.platform = web`），安装面把它列为 Client 挂载点（`docs/INSTALL.md:147`），因此 Team UI 不进 upstream bundle；`deployment:persona` slot 由 agent bindings 使用（`packages/runtime/src/plugin/vnext/agent-bindings.mjs:2286`），而 §40.1 的 pre-publication `setup(agentCtx)` 与 §40.2 的 `agent/pre-step` 在本仓无注册点，接线状态记【设计空白】。

### 1.0 逐 seam 清册

先给同一批 seam 的逐项账，再按接口面展开。**契约出处**指它属于哪一类 upstream 公开面（插件协议 / 公开事件 / 公开服务 / 方法契约 / 部署提供）；**在用**指本仓当前是否有消费点。组成面（bundle patch）单列在 §1.8，不进本表。

| seam | 契约出处 | 在用 | 本仓消费点 |
| --- | --- | --- | --- |
| 命名导出 `name` | 插件协议 | 是 | `host.ts:1199` |
| `inject` | 插件协议 | 是 | `host.ts:1219` |
| `apply(ctx, config)` | 插件协议 | 是 | `host.ts:1255` |
| `ctx.get(name)` | 公开服务读取 | 是 | `host.ts:2006`（`agents`）、`:2038`（`storageDomain`）、`:1907`（`connection` 轮询） |
| `ctx.provide(name, value)` | 公开服务提供 | 是 | `host.ts:4004`（`teamRoot`）、`:4014`（artifact authority 桥） |
| `ctx.effect(factory, label)` | 生命周期 | 是 | `host.ts:4020-4070` |
| `ctx.on('internal/get')` | 公开事件（waterfall） | 是 | `host.ts:1373-1378` |
| `ctx.on('agent/created')` | 公开事件（awaited） | 是 | `host.ts:1309-1319` |
| `ctx.on('agent/disposed')` | 公开事件（fire-and-forget） | 是 | `host.ts:1320-1326`、`:2757-2763` |
| `ctx.on('approval/request')` | 公开事件（waterfall） | 是 | `host.ts:2752-2756` |
| `tools.register(def)` | 公开服务方法 | 是 | `agent-bindings.mjs:2172` |
| `tools.restrict({deny})` | 公开服务方法 | 是 | `builtin-deny.ts:50`（契约类型 `:32`）；`agent-bindings.mjs:2029`、`:3226` 为注释锚点 |
| `tools.guard(fn)` | 公开服务方法 | 是 | `admission-port.mjs:1272` |
| `tools/pre-execute` | 公开事件（waterfall） | 是 | `admission-port.mjs:1154` |
| `tools/execute` | 公开事件（可写注记） | 是 | `admission-port.mjs:1196` |
| `tools/result` | 公开事件（观测） | 是 | `admission-port.mjs:1232` |
| `agents` 服务 | 公开服务 | 是 | `host.ts:2006-2012` |
| `storageDomain` | 公开服务 | 是 | `host.ts:2038-2054` |
| `sessions.flush(session)` | 公开服务方法 | 是 | `host.ts:1420-1432` |
| `sessionPersistence.stat(id)` | 公开服务方法 | 是 | `host.ts:1434-1449` |
| `workspaceRegistry`（`resolveByPath` / `list`） | 公开服务方法 | 是 | `host.ts:2024-2026`、`workspace-attach.ts:63-81` |
| `agentPresets`（`defaultId` / `mount` / `composedPreset`） | 公开服务方法 | 是 | `host.ts:2132-2145`、`:1470-1493` |
| `skills.registerProvider(fn)` | 公开服务方法 | 是 | `team-skills.ts:333`、`a5sf-skill-provider.mjs:233` |
| `agentDefaultModel.currentSelection()` | 公开服务方法 | 是（apply 期取一次） | `host.ts:2779-2781` |
| `subagents` 服务 | 公开服务 | 是（apply 期取一次） | `host.ts:2790` |
| `jobs` 服务 | 公开服务 | 是（按调用懒读） | `host.ts:2796` |
| `goals` 服务（`GoalService.disarm`） | 公开服务 | 是（按调用懒读） | `host.ts:2804` |
| `fs.resolve` / `fs.contains` | 公开服务方法 | 是（按调用懒读） | `host.ts:1643-1660` |
| `connection.rpc.handle(channel, mounted)` | 方法契约 | 是 | `s6-remote.ts:5294`；`host.ts:1907-1924` 轮询接入 |
| `webServer` 属性读 | 属性读兼容 seam（经 `internal/get`） | 是 | `host.ts:1376` |
| `terminals` | 部署提供的宿主服务 | 是（组成要求） | `cordis.patch.yml:230-233` |

这张表里没有一项是 Team 自己发明的：最后一列的每个消费点都只读宿主已经公开的名字。`terminal-pty` 不是宿主的一行，而是 Team 提供给 `a5sf-governed-shell` 的 backend 模块（`packages/runtime/team-services/src/terminal-pty.ts`）；宿主自己的行是 `tool-bash-persistent`（`cordis.patch.yml:378-380`），本表消费的宿主侧 seam 仍是它 inject 的 `terminals` 服务（`:231-233`）。

### 1.1 插件入口与生命周期

**提供什么。** Cordis 的命名导出协议：`name`（行 id）、`inject`（硬服务依赖数组）、`apply(ctx, config)`。`ctx` 不是 upstream 的 `Context` 类型，而是本入口刻意保留的**结构投影**，只有 `get` / `provide` / `effect` / `on` 四个成员（`packages/runtime/src/plugin/host.ts:227-230`、`:259`）。投影的理由写在同处：入口保持对 upstream 包的类型独立（`host.ts:233-241`）。

**Team mode 如何使用。** 行 id 声明为 `'dsh-agent-team'`（`host.ts:1195-1199`）。硬依赖是五个服务：`agents`、`storageDomain`、`sessions`、`sessionPersistence`、`workspaceRegistry`（`host.ts:1219`）。Loader 在依赖齐备之前**不让这行激活**，齐备后才 `apply` 一次（`host.ts:1201-1218`）。这里有一个已知的注释残留：注释写的是 "until all four exist"，而 `inject` 实际列了五个——M2 把 `workspaceRegistry` 加进硬依赖时没有回改这半句（`host.ts:1203` 与 `:1219` 对读）。`apply` 的第一件事不是打开存储，而是装上 activation fence——因为 fence 必须早于 bootstrap 的第一个 `await`（`host.ts:1256-1264`）。收尾由 `ctx.effect` 承担，label 是 `'dsh-agent-team production cleanup'`，先释放 `/team-remote` 通道所有权，再关域（`host.ts:4020-4071`）。

**稳定性依据。** `inject` 是 Loader 层的硬契约：少一个服务只是"停车"，不会半挂载（`host.ts:1211-1213`）。`effect` 的所有权语义是"listener/effect 随本行 fiber 一起释放"，这条在 `on` 的注解里被显式写出（`host.ts:231-241`）。强度：**A**。

**代码锚点。** `packages/runtime/src/plugin/host.ts:227-230`、`:259`、`:1195-1199`、`:1219`、`:1255`、`:4020-4071`。

### 1.2 工具面

**提供什么。** 三个能力加三个事件：

- `tools.register(def)` 注册一个工具定义，返回 disposer；
- `tools.restrict({ deny })` 对 agent **继承来的**工具名做遮罩；
- `tools.guard(fn)` 装一个只能拒绝、不能放行的守卫，返回 disposer；
- 事件 `tools/pre-execute`（waterfall，可返 `{kind: 'ask'}`）、`tools/execute`（进入 body，可写注记）、`tools/result`（结果发射后的观测点）。

**Team mode 如何使用。** 每个成员的工具在 `agentCtx.tools.register(def)` 处注册，disposer 进 `toolDisposers`（`packages/runtime/src/plugin/vnext/agent-bindings.mjs:2172`）。遮罩用 `tools.restrict`：产品代码里的直接调用只在 `packages/tools/src/builtin-deny.ts:50`（契约类型 `:32`），两个调用方是预设级 deny（`agent-bindings.mjs:2075`，解释锚点 `:2029`）与 MCP 面遮罩（`:3280`，解释锚点 `:3226`），应用期拒绝的记录文本在 `:2090-2094`。治理守卫在 `admission-port.mjs:1272` 安装，且**必须**拿到 disposer，否则抛 `DISPOSER_MISSING`（`:1336`）——一个拆不掉的 guard 会活得比它服务的绑定更久。`{kind: 'ask'}` 的铸造点在 `:700`，由 `tools/pre-execute` 监听器（`:1154`）返回。`tools/result` 只做观测（`:1232`）。

`tools/execute` 另有一条用途：把一个**已经发生的**耐久裁决渲染成调用者可见的一行注记，追加在本次调用的结果里，作为独立的 `text` 内容块，工具自身输出保持逐字节不变（`admission-port.mjs:30-35`、`:119-121`）。这条注记不是审批通道的一部分，它是"审批发生过"的可见性补丁；唯一的读者是受限 Provider（`:52`）。

**稳定性依据。** 宿主固定的执行顺序写在模块头部：先所有 `tools/pre-execute` listener，再所有 guard，最后 body（`admission-port.mjs:4-9`）。这条顺序是整个 ask/guard 分工的前提：pre-execute 能"请求审批"，guard 只能"拒绝"。这条"只能拒绝"在执行面上的落点与失败关闭后果见[第 27 篇](27-execution-plane.md) §6.2。强度：**A**。

**代码锚点。** `packages/runtime/src/plugin/vnext/admission-port.mjs:4-9`、`:700`、`:1154`、`:1232`、`:1272`、`:1336`；`packages/runtime/src/plugin/vnext/agent-bindings.mjs:2029`、`:2075`、`:2090-2094`、`:2172`、`:3226`、`:3280`；`packages/tools/src/builtin-deny.ts:32`、`:50`。

### 1.3 事件面

四个具名事件，语义各不相同。

| 事件 | 宿主语义 | 方向 |
| --- | --- | --- |
| `internal/get` | 属性读 waterfall，0.1.5 `webServer` 兼容 seam | 被读方 |
| `agent/created` | **awaited** 激活公告，listener 拒绝即回滚 | 否决点 |
| `agent/disposed` | fire-and-forget 销毁公告 | 回滚屏障 |
| `approval/request` | 审批应答 waterfall | 见 §1.5 |

`internal/get` 只在 `/team-remote` 挂载窗口内应答 `webServer` 这一个属性，其余一律 `next()`（`packages/runtime/src/plugin/host.ts:1371-1379`）。窗口用 `teamRemoteMountInFlight` 标记，避免在非挂载期劫持属性读（同处）。

`agent/created` 是 0.1.7 起的 awaited 串行 seam：listener 的拒绝会传播进 create/resume，upstream AgentLoop 负责把未发布的 agent 回滚（`host.ts:1268-1274`）。Team 的 fence 就装在这里，并以 `{global: true}` 注册（`host.ts:1308-1324`），因此它看得到**所有** agent，不只有本行的。回滚侧读 `team-session-activation.ts:12-30`、`:55`、`:94`、`:118`。

`agent/disposed` 是"精确代次的回滚屏障"，注释明确它是 fire-and-forget，不是可等待的竞态点（`host.ts:249-252`）。`approval/request` 的安装点**顺带**镜像这个事件，用来同步撤销成员面（`host.ts:2731-2740` 的注释与 `:2752-2764` 两处 `ctx.on`）。

**稳定性依据。** 三个生命周期事件（另 `internal/get` 亦在同一重载中命名）都在 `TeamPluginHostContext.on` 的结构重载里被逐一命名并写出语义（`host.ts:245-257`），这是本入口与宿主之间的显式契约清单。`agent/created` 是其中唯一的 awaited 否决点，因此也是唯一"拒绝即回滚"的面。强度：**A**。

**代码锚点。** `host.ts:245-257`、`:1268-1274`、`:1310-1312`、`:1371-1379`；`packages/runtime/src/plugin/team-session-activation.ts:12-30`、`:55`、`:94`、`:118`。

### 1.4 存储与会话

**提供什么。** 三个服务加一个服务包装：

- `storageDomain`：行拥有的域模块（或由位置推导的默认）；
- `sessionPersistence`：耐久会话读写，含 `stat(id)`；
- `sessions`：stock 会话服务，`flush(session)` 是 upstream ACP 自己的物化入口；
- `workspaceRegistry`：按路径解析已注册工作区，并把已物化的根会话 attach 上去。

**Team mode 如何使用。** 存储 seam 先尝试注入的服务，否则用 `storageDomain` 构真实的 seam：`ctx.get('storageDomain')`，缺失时抛带稳定码的错误并点名它由 `seamUrl` 构建（`host.ts:2029-2054`）。会话物化包装是**惰性**的：按调用 `ctx.get('sessions')`（`host.ts:1422`），`ensureMaterialized` 的替代是 `sessions.flush(session)`（`host.ts:1398-1403`），`exists` 由 `stat(id) !== undefined` 合成（`host.ts:1405-1419`）。工作区 attach 交给 upstream 契约，不重实现：`createWorkspaceAttach(assertWorkspaceRegistryLike(ctx.get('workspaceRegistry')))`（`host.ts:2017-2027`），注释写明 attach 幂等由 `Workspace.attachSession` 承担（`host.ts:2018-2021`）。

**稳定性依据。** 有一个真实的历史断裂点被记录下来：rc.1 移除了 `sessionPersistence.ensureMaterialized`，而 `sessions.flush` 在两代宿主都存在，所以"等 `sessions`"只会延迟、不会死锁（`host.ts:1201-1213`、`:1398-1403`）。这说明该 seam 的稳定性不是靠单一方法名，而是靠"两代同形"的替代面。强度：**A**（storage/workspace）；`sessionPersistence` 的包装层是 Team 自己的，不是宿主契约，不占 §2 的档位。

**代码锚点。** `host.ts:1201-1213`、`:1398-1422`、`:2017-2054`。

### 1.5 审批通道

这里必须区分**两层**，混为一谈会把"暂停点"当成"裁决权威"。

**第一层：宿主的 `approval/request` waterfall。** 契约是：返回一个 outcome 表示认领该请求，或调 `next()` 交给后面的 listener；outcome 词表是宿主封闭的四值 `'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'`（`host.ts:253-257`）。Team 的安装是"每行激活一次、`{global: true, prepend: true}`"，理由是治理成员的上报必须在任何 UI answerer 组合到前面之前被认领（`host.ts:2720-2757`）。路由器初始为空，成员资格在绑定作用域门之后，所以非 Team 安装看到的是"每个请求原样委托"，零扩张是结构性的而不是运行期分支（`host.ts:2724-2729`）。

**第二层：Team 自己的耐久 Control 行。** ask 被转成耐久 Control request，然后经**既有的** `ControlService.awaitControlDecision` 等待（`admission-port.mjs:14`、`:216`、`:422`）。这个桥在本仓的定义处写明：`awaitControlDecision({ rootSessionId, requestId, signal? })` 是 Team 自己的耐久等待（`packages/runtime/control/index.ts:92-93`），并且它在 P6-T6 接线里被称为"last-mile seam — no CORE_SEAM_BLOCKER"（`control/index.ts:54`）。one-shot grant 在 `tools/pre-execute` 铸造、在 guard 花费（`admission-port.mjs:1272-1290` 段）。

**稳定性依据。** 第一层的词表封闭且有类型镜像（`host.ts:299-301` 附近的注释把四值称为"宿主封闭词表"）；第二层不是宿主契约，是 Team 的存储契约，所以它的稳定性由本仓自己的耐久行保证，不由宿主版本保证。强度：第一层 **A**；第二层按仓内存储契约计，不占 §2 的宿主 seam 档位。

**代码锚点。** `host.ts:253-257`、`:2720-2757`、`:299-301`；`packages/runtime/src/plugin/vnext/admission-port.mjs:14`、`:216`、`:422`、`:1272-1290`；`packages/runtime/control/index.ts:54`、`:92-93`。

### 1.6 模型、预设、技能与派生子代理

**提供什么。** `agentPresets`（预设注册表，含 `defaultId` 与组合清单）、`agentDefaultModel`（当前选择）、`skills.registerProvider`（技能供给注册）、`subagents`（派生子代理）、`fs`（每 agent 的 fs seam）、`jobs` 与 `goals`（宿主域服务）。

**Team mode 如何使用。** 预设面被明确称为"DSH public agentPresets seam — the F14 closed seam, NO CORE_SEAM_BLOCKER"（`host.ts:2116-2119`）。默认预设 id 是**懒读**的：`ctx.get('agentPresets').defaultId`，服务缺席时回退到 `SHIPPED_STATE_DEPLOYMENT_DEFAULT_PRESET_ID`，生产路径（服务在、`defaultId` 在）保持活值逐字节不变（`host.ts:2132-2145`）。七项可选服务都不进硬 inject，但读取时机分两类。五项按调用懒读：`jobs`（`host.ts:2796`）、`goals`（`:2804`）、`agentPresets`（`:2809`，访问器本体在 `:1470-1493`）、`fsBackend`（`:2813`，访问器本体在 `:1643-1660`）、`a5sfRealmProvider`（`:2823-2825`）。另两项在 apply 期直接 `ctx.get` 一次：`agentDefaultModel`（`:2779-2781`）与 `subagents`（`:2790`）；两者读不到时值是 `undefined`，`agentDefaultModel` 的缺席语义写在 `:2774-2777`（在第一步失败，而不是 apply 期停车）。不进硬 inject 的代价与理由写在每一段注释里：世界没有该服务时保持逐字节相同，桥按调用返回有类型的拒绝，而不是启动失败（`host.ts:2791-2795`、`:2798-2803`）。

技能的注册是 `skills.registerProvider(() => provider)`，且**同步**发生在第一帧、永不 reject；缺 `skills` 服务时只降级并 `console.warn`（`packages/runtime/src/plugin/team-skills.ts:306-333`，`:319`、`:324`、`:327`）。另一处供给在 `packages/runtime/src/plugin/live/a5sf-skill-provider.mjs:233`。

目标域的复用有一条必须在仓内自测的语义：成员被停止后不得再开一轮，Team 通过 upstream 的 `GoalService.disarm` 收回，而不是自建第二台状态机（`host.ts:2797-2803`）。这条"复用域服务"的代价写在 `cordis.patch.yml:289-296`。

**稳定性依据。** 预设面是唯一被注释直接判为"closed seam, 无 blocker"的一项；其余六项中四项按调用懒读、`agentDefaultModel` 与 `subagents` 两项在 apply 期直读，缺席一律交给 glue 侧的既有路径降级，代价是它们不属于 `inject` 的硬契约，宿主可以移除而不让本行停车。强度：**B**（除 `agentPresets` 的 F14 判词为 **A**）。

**代码锚点。** `host.ts:2116-2119`、`:2132-2145`、`:2779-2825`；`team-skills.ts:306-333`；`a5sf-skill-provider.mjs:233`；`cordis.patch.yml:289-296`。

### 1.7 RPC 出口

**提供什么。** `connection.rpc.handle(channel, mounted)`，返回 `RemoteRegistration`（含 `channel` 与 `dispose`）。

**Team mode 如何使用。** 通道常量来自 `REMOTE_RPC_CHANNEL`（`packages/runtime/src/plugin/s6-remote.ts:149` 导入、`:5293` 使用），值是 `'/team-remote'`（`packages/remote/src/handlers/register.ts:36`）。注册返回函数或对象两种形状都被接住，dispose 幂等（`s6-remote.ts:5292-5307`；对象形状的 passthrough 在 `:5307`）。拆行时先释放通道再关域（`host.ts:4042-4046`），因为底层 effect 的销毁跑在 connection 的 fiber 上——这两处锚点指向两段不同的代码：`s6-remote` 那段是把宿主返回值包成带幂等 dispose 的注册对象，`host.ts` 那段是行拆除时先调这层 dispose 的顺序。

**稳定性依据。** 这是一个**方法**级契约，不是事件：宿主只要求 `rpc.handle` 存在并返回能被调用的 disposer。强度：**A**。

**代码锚点。** `s6-remote.ts:149`、`:5292-5307`；`packages/remote/src/handlers/register.ts:36`；`host.ts:4042-4046`。

### 1.8 复用与关闭 upstream row（组成面）

**提供什么。** DSH 的 bundle patch 机制本身：`cordis.patch.yml` 按 `id` 覆盖、插入或关闭一行。

**Team mode 如何使用。** 关闭：`- id: spill-local` / `disabled: true`（`cordis.patch.yml:49-50`）。插入：`a5sf-web-transport` 行加载宿主自己的 provider 包名 `dsh-web-fetch-http` / `dsh-web-search-exa`，并提供可选服务 `teamA5sfWebTransport`（`cordis.patch.yml:58-96`）。产品行 `dsh-agent-team` 用 `bootPhase: "create-or-open"` 与 `rootSessionId: "team-root"`（`:91-95`）。另有 `team-spill-local` 与客户端行（`:730-733`）。

**稳定性依据。** 这是**组成**契约，不是源码契约：被关闭的行源码不动，被插入的行是 Team 自己的包。它与 R1–R3 的关系见 §3.2 的 Q4 与 §3.3 第 3、4 项：复用 upstream row 不产生登记行，关闭一行并插入 Team 行则是 mode B 整体替换。强度：**A**（机制），**C**（"关闭一行是否等价于能力减半"只能逐行判断，`cordis.patch.yml:198` 起逐条列出）。

**代码锚点。** `cordis.patch.yml:49-50`、`:58-96`、`:730-733`；`package.json:12-14`。

## 2. seam 稳定性分级

三档不是审美分层，而是"宿主改动时先坏哪一档"的排序。

| 档 | 形态 | 缺失时的行为 | 代表 |
| --- | --- | --- | --- |
| A | 硬 inject、公开 waterfall、具名事件 | 行停车或 fail-closed | `agents`、`approval/request` |
| B | 懒读可选服务 | 降级、按调用拒绝 | `jobs`、`goals`、`fs` |
| C | 部署组成前提 | 预设绑定被拒 | `terminals` |

A 档的清单就是 `host.ts:1219` 的五个服务，加上 §1.3 的四个事件名。B 档的清单是 §1.6 的七项可选服务：五项按调用懒读（`jobs`、`goals`、`agentPresets`、`fsBackend`、`a5sfRealmProvider`），`agentDefaultModel` 与 `subagents` 两项在 apply 期直读、缺席降级。C 档目前只有一个已被实测的条目：持久化 `terminals` 行 INJECT 宿主服务，因此预设注册表要求部署在**祖先作用域**提供 `terminals`，否则报 `agent-preset/invalid` … `'waiting for terminals'`，而"等待中的行不是休眠行"（`cordis.patch.yml:233-234`）。这一条不是 API 契约，是部署契约——它不会因为宿主升级而自动保持成立。

五个硬 inject 逐个看，缺任何一项都落在 §2.1 第 1 类（停车，没有错误码）：`agents`（`host.ts:1219`，`apply` 内的形状复查在 `:2006-2012`）、`storageDomain`（`:1219`，构建真实 seam 时缺失抛 `TEAM_PLUGIN_SERVICE_MISSING`，`:2038-2043`）、`sessions`（`:1219`，惰性包装按调用读，`:1420-1430`）、`sessionPersistence`（`:1219`，`exists` 走 `stat`，`:1434-1447`）、`workspaceRegistry`（`:1219`，代码级复查在 `workspace-attach.ts:63-81`）。

### 2.1 A 档内部也有三种断法

把 A 档当成同质的一层会低估第一种断法的代价。同样是"宿主没提供"，代码的反应分三类：

1. **行不激活。** 硬 `inject` 缺一项，Loader 让整行停车（`host.ts:1201-1218`、`:1219`）。这是唯一"什么都不发生"的断法：没有错误码，没有半挂载，产品面直接不存在。
2. **`apply` 内 fail-closed。** 服务存在但形状不对时，入口自己抛稳定码，例如 `agents` 缺席抛 `TEAM_PLUGIN_SERVICE_MISSING`（`host.ts:2006-2011`），guard 没有 disposer 抛 `DISPOSER_MISSING`（`admission-port.mjs:1336`）。这是"起不来但说得清"。
3. **awaited 否决。** `agent/created` 的 listener 拒绝（`host.ts:1268-1274`）。这是唯一"已经走到一半再回滚"的断法，代价最高，所以它只用在成员激活这一个点上。

三者对应的可观测现象完全不同：第一种在日志里通常只有"等待某服务"，第三种在宿主日志里是一次被拒绝的 create/resume。把两者混读会把"没装上"误判成"装上了但坏了"。

### 2.2 22 行能力表的逐行依赖与退化锚点

§6 的表每行给一个能力、一个依赖 seam 与一个结论。这里把同一批行的**依赖点**与**缺失时的退化行为**各自落到一个可回读的锚点上；退化形态与 §2.1 的三类断法对应。

1. **插件挂载与拆行** — 依赖 `inject`（`host.ts:1219`）；退化：缺一项即停车，没有错误码（`host.ts:1210-1213`）。
2. **工具注册** — 依赖 `tools.register`（`agent-bindings.mjs:2172`）；退化：装哪些由 `teamTools` 的选择决定，选空即一个都不装（`agent-bindings.mjs:2165-2172`）；`:3258` 的 `agentCtx.tools` 判形属 MCP face 遮罩路径，不是这条注册路径的守卫。
3. **工具遮罩** — 依赖 `tools.restrict`（`builtin-deny.ts:50`，契约类型 `:32`；预设级 deny 的调用方在 `agent-bindings.mjs:2075`）；退化：被拒绝的遮罩记成 observation，不中断绑定（`agent-bindings.mjs:2090-2094`）。
4. **治理守卫** — 依赖 `tools.guard`（`admission-port.mjs:1272`）；退化：拿不到 disposer 抛 `DISPOSER_MISSING`（`:1335-1336`）。
5. **审批 ask** — 依赖 `tools/pre-execute` 返 `{kind:'ask'}`（`admission-port.mjs:700` 铸造、`:1154` 安装）；退化：没有审批权威时是带码拒绝，不是 allow（`:216-219`）。
6. **审批裁决权威** — 依赖 Team 自己的耐久 Control（`control/index.ts:92-93`），非宿主 seam；退化：Control 服务缺席或请求写不进时同样是拒绝（`admission-port.mjs:216-219`）。
7. **沙箱升级治理** — 依赖 `approval/request`（`host.ts:2752-2756`）；退化：路由器空表时每个请求原样委托（`:2726-2729`）。
8. **会话物化** — 依赖 `sessions.flush`（`host.ts:1420-1432`）；退化：服务缺席或没有 `flush` 抛 `TEAM_PLUGIN_SERVICE_MISSING`（`:1426-1430`）。
9. **耐久存在性** — 依赖 `sessionPersistence.stat`（`host.ts:1434-1449`）；退化：缺失或形状不对抛同一个稳定码（`:1439-1447`）。
10. **存储域** — 依赖 `storageDomain`（`host.ts:2038-2054`）；退化：缺席抛同码并点名它由 `seamUrl` 构建（`:2039-2043`）。
11. **工作区绑定** — 依赖 `workspaceRegistry`（`host.ts:2024-2026`）；退化：缺席或畸形抛同码（`workspace-attach.ts:63-79`）。
12. **成员派生子代理** — 依赖 `subagents`（`host.ts:2790`）；退化：apply 期读不到即 `undefined`，不进硬 inject。
13. **模型选择** — 依赖 `agentDefaultModel`（`host.ts:2779-2781`）；退化：同样 `undefined`，失败点落在第一步而不是 apply（`:2774-2777`）。
14. **预设组合** — 依赖 `agentPresets`（`host.ts:2809`）；退化：首次 mount 抛 `TEAM_PLUGIN_SERVICE_MISSING`（`:1476-1480`）；F14 判词在 `:2116-2119`。
15. **技能供给** — 依赖 `skills.registerProvider`（`team-skills.ts:333`）；退化：服务缺席时 `console.warn` 并返回 false（`:319-323`）。
16. **受治理技能体读取** — 依赖"可换 `fs` 的注册面"（`cordis.patch.yml:300-307`）；退化：FAIL-CLOSED 移除，`tool-skill` 只留名字（`:308-311`）。
17. **受治理 deliverable** — 依赖"受限 `fs` 能交给预设级行"（`cordis.patch.yml:265-273`）；退化：先移除，PD-26 再以路由读恢复（`:275-282`）。
18. **任务管理** — 依赖 `jobs`（`host.ts:2796`）；退化：桥按调用返回有类型拒绝，不是启动失败（`:2791-2795`）。
19. **目标收回** — 依赖 `goals`（`host.ts:2804`）；退化：没有该服务即保持 pre-PD-29 行为（`:2797-2803`）。
20. **成员 RPC** — 依赖 `connection.rpc.handle`（`s6-remote.ts:5294`）；退化：`connection` 未出现时轮询等待，出现畸形时记 `failed`（`host.ts:1907-1924`）。
21. **web 面** — 依赖组成行提供的 `teamA5sfWebTransport`（`cordis.patch.yml:58-62`）；退化：不挂该行即回到 pre-PD-30 的"有沙箱、无 web 面"（`:67-68`）。该组合仅属维护线。重构线的原生工具按 T15 #6 核实调用所属会话的公开服务，不能以共享传输实例替代工具身份。
22. **持久终端** — 依赖祖先作用域的 `terminals`（`cordis.patch.yml:230-233`）；退化：预设注册被拒 `agent-preset/invalid … 'waiting for terminals'`（`:233-234`）。

这 22 行里，除第 16、17（缺面）与第 22（部署前提）外，其余十九行缺的都是**可选性**：要么放进硬 inject 让行停车，要么按调用降级。第 22 行是第三种：面在、但部署没提供，于是预设注册在绑定期就被拒。

## 3. 主机 seam 的落地链路：R1–R3 与登记表

### 3.1 生效表述有三处，退役口号只有一处

同一约束在三个位置以**可判定规则**的形态出现：`AGENTS.md:6`（R1 宿主树永不被写 / R2 只用公开面且每个发货包必须有 C4 断言 / R3 mode-B fork 整体替换且登记）、`docs/ROUTER_RULES.md:47`（把它列为"不被当期计划取代、全局有效"）、`package.json:5`（包描述 "public-seam only"）。

原先的形态是一句口号 `CORE PATCH BUDGET = 0`，2026-12-09 退役：它作为字面断言已被两处事实证伪——发货装配关掉了上游 `spill-local` 行（`cordis.patch.yml`:49-50）并在同处插入 Team 行（`:730-731`），而 Alpha.5 ADR §D6 自己就允许对五个宿主插件做最小 fork（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md`:83、`:85`）。退役的完整理由与逐条替代见 `10-constraints.md` §2.1；旧 token 在冻结层（`docs/plans/finished/**`、`docs/plans/memo/**`、`docs/STATUS.md` 历史条目、证据目录）按原样保留。

### 3.2 四问链路

任何能力落地前，按顺序问四问；**第三问一旦为"是"，该能力就不是待办，而是 blocker；第四问一旦为"是"，它就必须有一条登记行**。

| 问 | 判据 | 出口 |
| --- | --- | --- |
| Q1 能力是什么 | 能用现有 Team 包表达吗 | 能 → 进 Q2 |
| Q2 依赖哪个 seam | 必须是 §1 的具名面 | 有 → 进 Q3 |
| Q3 需要改宿主源码吗 | 含私有 API、内部路径 | 是 → `CORE_SEAM_BLOCKER` |
| Q4 替换了哪个上游行或服务 | 关闭上游行并插入 Team 行，或在隔离域内换服务实现 | 是 → 登记行 + 退出条件（R3） |

Q3 的"需要"必须是最小复现证明的，不是推测：`docs/ROUTER_RULES.md:206` 要求"最小复现 → 记录 upstream SHA → 定位精确缺失的 public behavior → 证明无既有 public composition path → 分类受影响 feature → 停掉该 feature"。

Q3 已有一个具名实例，用来固定"不要为了省事改宿主 fork"这条线：Root Team fork 不得 patch `session.fork`，识别与对账只依赖公开的 Session lineage/parent 信息加 TeamDomain binding，做幂等 sidecar；若必要的 lineage 对外不可观察、以致该冻结行为无法实现，结论固定写成 `CORE_SEAM_BLOCKER: FORK_LINEAGE_VISIBILITY`，而不是修改 upstream fork core（20260829 Architecture `:2332-2344`，§35.2）。对象模型侧的对应陈述在 `20-object-model.md` §3.8。

Q4 是 R3 之后新增的一问，它回答的是另一类事实：**没有改宿主源码，但也没有原样使用宿主**。当前树上这类替换有五种：一条 mode B（`spill-local` → `team-spill-local`）与四条 mode A2（Member 隔离域内的 `fs`、`subprocess`、`web`、`terminals`）。全部登记在 `dev/engineering/forked-upstream-plugins.yaml`。

### 3.3 允许的做法（逐一锚定）

1. **外部插件行。** 行 id 与包名都指向本仓（`cordis.patch.yml:91-92`、`:730-731`），宿主只负责加载。
2. **公开 provide。** 本行对外只提供两个名字：`teamRoot`（`host.ts:4004`）与 `TEAM_ARTIFACT_AUTHORITY_SERVICE`（`host.ts:4014`）。两者都是本仓自己的服务名，不是对宿主命名空间的占用。
3. **复用 upstream row。** 直接以包名挂载宿主自己的行，例如 `@deepseek-ai/dsh-tool-bash`（`cordis.patch.yml:365-367`）与持久定义 `@deepseek-ai/dsh-tool-bash-persistent`（`:378-380`）。复用不产生登记行：没有行被关闭，也没有实现被替换。
4. **关闭 upstream row 并插入 Team 行。** `disabled: true`（`cordis.patch.yml`:49-50）是减法；同一 assembly 里的 `team-spill-local`（`:730-731`）是加法。两者成对时是 R3 的 mode B，必须有一条登记行与退出条件（`dev/engineering/forked-upstream-plugins.yaml`）。
5. **在 Member 隔离域里换服务实现。** `root.isolate('<service>', label)` 是公开 seam：`fs`（`packages/runtime/team-services/src/install.ts`:499）、`subprocess`（`:507`）、`web`（`:513`）、`terminals`（`:519`）各在自己的隔离域内被替换，宿主文件不动。同一个 isolate 面也是 A1 的工具装配 seam：中心在每 agent 的隔离 provider realm 内挂载宿主自己的原生工具模块（`ctx.isolate('fs')` → 重挂 `@deepseek-ai/dsh-tool-fs` 等），不写工具体、不接管 dispatch；中心因此只拥有两件东西——绑定装配器与原生 dispatch seam 处的准入点，既有权威（`member-io-policy` 的编译、调用与审批接管）不被复制（`docs/plans/memo/ute-p0-20261121/07-A1-SEAM-DECISION.md:42-66`、`docs/plans/memo/ute-p0-20261121/08-CENTRE-COMPOSITION.md:1-6`）。四条都是 R3 的 mode A2。
6. **peer 声明。** 宿主版本以精确枚举出现在 `engines.dsh`（`package.json:10`）与各 `@deepseek-ai/*` peer（`package.json:65-66` 起）。
7. **生成段。** 预设基座由脚本生成，文件头写明 "do not edit by hand"（`cordis.patch.yml:476-480`）。

### 3.4 禁止的做法与机器检查

`AGENTS.md`:79 一条列出五种：改 upstream 源码、用私有/内部 API、`patch-package` / `pnpm patch` / `postinstall` 改写、`git apply` Team patch 到宿主树、vendored 修改副本。

这些不是口头约束。`scripts/verify-zero-core.mjs` 自称"the executable form of the host-seam rules"，把五种拆成 C1–C5 并各给红码（脚本头部 `:1-77`）：脚本这五个码与开发计划 §33 的发布门 C1–C7 是两套编号，不可互换：脚本 C1–C5 是「宿主树零写」的静态与快照检查面；发布门 C1–C7 是发布合规清单，其中 C1 pristine Host、C2 no private import、C3 no patch mechanism、C4 no fork-only hard dependency 与脚本侧重叠，而 C5 no Team SessionEvent、C6 dormant invariance、C7 frozen semantic assertions 三项在脚本里没有对应检查，由语义不变量门承担（开发计划 §33 `:3485-3552`）。

| 面 | 检查 | 红码 | 实现锚点（均在 `scripts/verify-zero-core.mjs`） |
| --- | --- | --- | --- |
| C1a | 生命周期脚本引用 `patch-package` | `patch-package-lifecycle` | `verify-zero-core.mjs`:303 |
| C1b | `patches/*.patch` 指名宿主工作区包 | `patch-own-source` | `:1113-1136`（发射点 `:1126`；`:289` 是 C2 的 `checkPatchKey`，两行不得共用锚点） |
| C2 | `pnpm.patchedDependencies` / `pnpm-workspace.yaml` 顶层块 | `patchedDependencies-own` | `verify-zero-core.mjs:289` |
| C3 | 写文件的生命周期脚本（`pnpm patch`/`git apply`/`sed -i`/内联 fs 写） | `writing-lifecycle-script` | `verify-zero-core.mjs:137` |
| C4a–C4c | 私有相对 import / `exports` 外子路径 / 无法解析的 `@deepseek-ai/*` | `private-relative-escape`、`private-subpath`、`unresolved-upstream-scope` | `verify-zero-core.mjs:425` |
| C5 | 操作方抓好的 status/diff 快照非空或缺失 | `dirty-git-*`、`git-snapshot-missing` | `verify-zero-core.mjs:504` |

R2 与 R3 各自多一条判据，二者都不是"更严"，而是把两种"安静通过"堵掉：

- **R2 覆盖**：`--require-coverage packages` 把 `packages/` 下每个带 `package.json` 的子目录当发货包，没被任何 `--plugin` 覆盖到的直接红（`SEAM_C4_UNCOVERED`，`scripts/verify-zero-core.mjs`:532）。"没人扫"与"扫过且干净"由此分开。
- **R3 登记**：`--forks <register>` 读登记表与装配，双向判：装配关掉的行没人认领 = `FORK_REGISTER_MISSING`；登记行认领的行/服务在装配里不存在 = `FORK_REGISTER_UNUSED`；mode B 的退出条件为空 = `FORK_REGISTER_INCOMPLETE`；文件或装配读不成声明的形状 = `FORK_REGISTER_UNPARSEABLE`（`scripts/verify-zero-core.mjs`:737）。

两个精度例外必须写明，否则红码会被当成噪声：

- **C4a 的测试运行时例外**：包自己的测试代码按相对路径驱动 pristine 测试运行时（`tests/deepseek-harness-test-use`）时，报 `INFO C4a-exempt` 而不判红——判据要同时满足"import 方在 test/tests/`__tests__` 段或 `*.test.*` 文件"与"目标落在该 checkout 内"（`:414-425`）。同一条 import 出现在 `src/` 里照样红。当前唯一实例是 `packages/client/test/s3-client-generation-spike.test.ts`（6 条 import）。
- **第三方依赖 patch**：pristine upstream 自带的 `patches/*.patch` 与 `pnpm-workspace.yaml` 的第三方 `patchedDependencies` 报 `INFO`（`:289`），不计 finding。

**自证**：`--selftest` 在临时目录造合成树，逐条断言每个红码能开火、两个精度负向控制不开火（`scripts/verify-zero-core.mjs:849`，当前 21 例）。一条没人见过变红的检查，形状可能已经烂成安静通过。

**位置**：这支脚本不在合并门的 12 条腿里，只在 `scripts/devex.mjs` 的 security profile 运行（`--selftest` + 9 个 `--plugin` + `--plugin-base .` + `--require-coverage packages` + `--forks …`）。原因是 12 腿全部 host-free，而 C1–C3 需要一棵 pristine 宿主树。

另一条独立腿管**声明面**：每条 `@deepseek-ai/*` peer 必须与 `@deepseek-ai/dsh` 的声明**逐字节一致**，且必须是精确 semver 或精确 semver 的 `||` 枚举，`engines.dsh` 存在时必须枚举**同一集合**（`scripts/check-install-manifest.mjs:24-28`）。这条让"偷偷放宽到宿主任意版本"在机器上不可能。

## 4. `CORE_SEAM_BLOCKER`

### 4.1 判据

三条同时成立才算，缺一条就只是"实现困难"：

1. 目标行为在宿主**公开**面上无法表达（不是"没找到"，是"证明不存在"）；
2. 在 Team 仓库内**不能**通过 composition 绕开（外部插件、行装配、懒读降级都不行）；
3. 唯一出路是改宿主源码或使用其内部路径。

`docs/ROUTER_RULES.md:205` 把它列为五种 blocker 类型之一，并规定它"升级到 Gate 级（阻塞对应 Gate 出口判据）"。`docs/ROUTER_RULES.md:206` 给出处置链与"禁止在 Team 仓库内 patch upstream"。

五种类型并排列在 `docs/ROUTER_RULES.md:205` 一行里，各自的判据写在任务分包 §6.1–§6.5；落点一律是只追加执行日志的 blocker 记录（`docs/ROUTER_RULES.md:240`），其中只有 `CORE_SEAM_BLOCKER` 另有格式与代码注释先例：

| 类型 | 形式（触发条件） | 落点 | 当轮处置 | 锚点 |
| --- | --- | --- | --- | --- |
| `CORE_SEAM_BLOCKER` | 目标行为在宿主公开面无法表达，且仓内无法用 composition 绕开 | 执行日志 + 被降级行旁注释 + 状态快照 | 停掉受影响 feature，升级到 Gate 级 | `ROUTER_RULES.md:206`；任务分包 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:489-513` |
| `CONTRACT_CHANGE_REQUEST` | worker 需要改共享 DTO / schema / public export | 执行日志 + contract owner | 交给 contract owner，禁止 worker drive-by 编辑 | 任务分包 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:515-523`；`ROUTER_RULES.md:255` |
| `SPEC_CONFLICT` | 两份冻结文档产生不可同时满足的语义 | 执行日志 | 记录证据、停止对应任务、不跨 Gate | 任务分包 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:525-527`；`ROUTER_RULES.md:204` |
| `DEPENDENCY_BLOCKER` | 依赖任务未合入，或预期 symbol 不存在 | 执行日志 | 不得复制内部实现绕开 | 任务分包 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:529-531` |
| `TEST_INFRA_BLOCKER` | 测试基础设施缺失（与产品 seam 缺失分开报告） | 执行日志 | 分开报告，不得当作通过 | 任务分包 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:533-535` |

五条里只有第一条有固定输出格式（`:493-504`），其余四条各自只有一两句判据，没有字段清单——这决定了 §4.2 只能按 `CORE_SEAM_BLOCKER` 写。它的判据在[第 10 篇](10-constraints.md) §2.3；§2.4 已按八项字段表同步（`docs/design/10-constraints.md`:110-130），字段表的裁决句在本节末，理由见 `04` §3.1 第 26 项。

### 4.2 固定书写格式

先看另一张模板：`docs/ROUTER_RULES.md:206` 一行给出七个字段（顺序即表），**必填字段是冻结任务分包的八项**；两表并列、非派生，裁决与对照见本节末与下方并排表：

| 字段 | 回答什么 |
| --- | --- |
| seam 名 | 缺的是哪个公开面（必须是 §1 的具名项或其缺失） |
| Host SHA | 在哪个宿主代次上复现 |
| Required behavior | 目标行为一句话 |
| Observed public behavior | 实测到的公开行为，含错误码/日志 |
| Minimal reproduction | 最小可复现步骤 |
| Affected invariant | 被破坏的是哪条不变量 |
| 可能的 upstream generic seam proposal | 通用化的接入面提案（不是 Team 专用口子） |

这七项的出处是 `docs/ROUTER_RULES.md:206` 一行内的括号枚举；同句自己写明「按开发计划 §32 / 任务分包 §26 处理」，所以它是开发计划 §32 的第二张模板，而不是八项的摘要。注意第七项限定为"generic"：一个只对 Team 有用的口子不算 proposal。

冻结的任务分包给的是字段表正文：它的 `CORE_SEAM_BLOCKER:<SEAM>` 块写八项字段（块首 `<SEAM>` 是占位，不算字段），与上面的七项不是同一组名字：`Observed`、`Expected public behavior`、`Minimal reproduction`、`Public APIs tested`、`Why private/source patch would be required`、`Affected tasks`、`Affected frozen invariant`、`Possible already-approved fallback, if any`（`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:493-504`），并规定主 Agent 的四步动作：冻结全部依赖任务、允许无关任务继续、指派独立的复现审查者、复现成立且无冻结回退时升级到 Human Owner（`:506-513`）。

这份取舍已经裁决，不是 OPEN：`04` §3.1 第 26 项判**八项为举证字段表**、`ROUTER_RULES.md:206` 的七项为**并列的定位模板**——`:206` 末句只声明委派（「按开发计划 §32 / 任务分包 §26 处理」），没说七项是摘要，四类重叠也不足以支撑派生关系。因此下面的并排表是两张并列清单的对照，不是正文与摘要的差集；被取代的读法是"七项是八项的摘要、照摘要漏项不算缺"（`04-decision-register.md:452` 记了逐条理由）。

对照两份清单：ROUTER_RULES 七项里的 `seam 名`、`Host SHA`、`可能的 upstream generic seam proposal` 在冻结块里没有同名字段；冻结块的 `Public APIs tested`、`Why private/source patch would be required`、`Affected tasks`、`Possible already-approved fallback` 四项在 ROUTER_RULES 的括号枚举里也没有。两边共有的只有"观察到的行为 / 期望行为 / 最小复现 / 受影响不变量"这四类。这份取舍的裁决见本节末，不在别处；本表只读差集。

逐字段并排（"有"指该清单里存在同义字段，"无"指只能从别处补）：

| 字段 | `docs/ROUTER_RULES.md:206` 七项 | 冻结块八项 |
| --- | --- | --- |
| seam 名 | 有 | 无（只有块首 `<SEAM>` 占位） |
| Host SHA | 有 | 无 |
| Required behavior | 有 | 有，名为 `Expected public behavior` |
| Observed public behavior | 有 | 有，名为 `Observed` |
| Minimal reproduction | 有 | 有（同名） |
| Affected invariant | 有 | 有，名为 `Affected frozen invariant` |
| 可能的 upstream generic seam proposal | 有 | 无 |
| Public APIs tested | 无 | 有 |
| Why private/source patch would be required | 无 | 有 |
| Affected tasks | 无 | 有 |
| Possible already-approved fallback, if any | 无 | 有 |

两处措辞差异不是纯命名：`Affected invariant` 在 ROUTER 侧指任意不变量，冻结侧限定为 `frozen` 的那一类；`Required behavior` 在 ROUTER 侧是"目标行为"，冻结侧是"期望的公开行为"——前者允许目标本身不是公开面。

缺必需 public seam 时的输出形态已定：结构化 `CORE_SEAM_BLOCKER:<SEAM>` 并阻塞该行为，不得降级成「执行后拒绝」。**每个 seam 的证明义务是逐项特征化，不是一次跑通**：先写探针、再按失败码登记，矩阵是 19 行——18 个阻塞码 `AGENT_CREATE_SETUP`、`AGENT_RESUME_SETUP`、`ROOT_COLD_BINDING`、`ADMISSION_PRESTEP`、`MODEL_SELECTION`、`PERSONA_SCOPE`、`PRESET_COMPOSITION`、`TOOLS_SCOPE`、`TOOL_GUARD`、`SKILL_SCOPE`、`MCP_SCOPE`、`STORAGE_DOMAIN`、`FORK_LINEAGE_VISIBILITY`、`DESCENDANT_DRAIN`、`TEAM_REMOTE`、`CLIENT_MODULE`、`TEAM_VIEW_SLOT`、`NEW_TEAM_ENTRY`，加 input dock 一行非关键 UI 回退项（有等价公开席位即不阻塞）；顺序是探针先行、矩阵在后，「先写产品代码再补证据」不接受（开发计划 §14.1 `:1995-2004` 与 §15 `:2010-2030`）。
**字段清单的裁决**：必填字段 = 冻结任务分包的八项（`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:493-504`；精确字段名与四步处置动作见本节上方）。`docs/ROUTER_RULES.md:206` 的七项是开发计划 §32 的另一张模板（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:3461-3469`），两表并列都必填：`seam 名`、`Host SHA`、`可能的 upstream generic seam proposal` 属定位与提案辅助项；而 `Public APIs tested`、`Why private/source patch would be required`、`Affected tasks`、`Possible already-approved fallback` 四项七项里没有对应，只照七项提交即缺四项不合格。
- 依据：`04-decision-register.md:452`（`04` §3.1 第 26 项，T6 主题结案行：两表并列、非派生）。
- 被取代：本节此前「字段清单本身不裁 … 两套格式并存」「本卷不裁该取舍」两句作废，以及"七项是八项的摘要"这一读法作废（两表只有四类重叠，`ROUTER_RULES.md:206` 末句只作委派指向）。

### 4.3 写在哪

三个落点，各自作用不同：

- **执行日志**（只追加）：`dev/agent-workflow/SESSION_ROUTER_LOG.md`。§7 第 7 项要求记录"blocker 类型、触发原因与证据、`CORE_SEAM_BLOCKER` 固定格式输出"（`docs/ROUTER_RULES.md:240`）。
- **代码内注释**：把判词留在被降级的那一行旁边，读者不会走丢。先例是 `cordis.patch.yml:271-273`（"That is a `CORE_SEAM_BLOCKER`；预算内唯一诚实的处置是 FAIL-CLOSED REMOVAL"）与 `:306-307`（"a confined provider needs a `CORE_SEAM_BLOCKER`-class seam"）。
- **状态快照**：`docs/STATUS.md` 的 dated 快照段记录当轮"仍不成立/未修"的清单，属于同一证据链的下游，不是权威源（`docs/STATUS.md:1-3` 自述权威 = `graph.yaml` + 日志）。

【实现空白】三个落点之间没有索引关系：代码注释里点名的 blocker 不会自动出现在日志或快照里，反之亦然。仓内没有脚本核对"注释里有一个 blocker，日志里必须有一条"。

### 4.4 为什么是阻塞而不是待办

因为待办的前提是"能做，排队"。blocker 的前提是"在公开面（R2）与已登记 fork（R3）之外不能做"。`AGENTS.md:12` 把这条写成定义句（"是阻塞，不是待办"），`docs/ROUTER_RULES.md:206` 把动作写成"**停掉该 feature**"，并在同一行接写"若其阻塞对应 Gate 出口判据 → 按本节转为阻塞；若仅影响非 Gate 关键 feature → 该任务标记 `BLOCKED`，继续其他不受影响的任务"。进入阻塞之后的动作另起一条：停止一切后续开发、记录执行日志、等用户解除（`docs/ROUTER_RULES.md:207-210`）。

这个区分的实际后果是可观察的：被停掉的能力会以**能力减退**的形式留在产品里，而不是以"半成品"形式。`cordis.patch.yml:197-198` 把这类删除逐条标为 "FAIL-CLOSED capability regression, not a fix that keeps the capability"。

### 4.5 历史案例

| 案例 | 缺的 seam | 处置 | 锚点 |
| --- | --- | --- | --- |
| PD-23 skills loader | 受限 provider 需要能换 `fs` 的注册面 | 整个 skills 面移除，`tool-skill` 降为占位 | `cordis.patch.yml:300-310` |
| PD-24 deliverables | 受限 `fs` 不能被交给预设级行 | 先移除 `present`，PD-26 再以路由读恢复 | `cordis.patch.yml:265-278` |
| PD-30 web 面 | 无（用宿主 provider 包名组成） | 组成解决，不构成 blocker | `cordis.patch.yml:58-70` |

三个案例的对比正是判据的用法：PD-23/24 是"缺公开面"，PD-30 是"缺的只是组成选择"。PD-30 的解法是加载宿主自己的 `dsh-web-fetch-http` / `dsh-web-search-exa` 并以可选服务 `teamA5sfWebTransport` 提供给产品行（`cordis.patch.yml:60-66`、`:84-85`）。此处是维护线的组成证据。重构线的开关与服务验收见 31 §3。

逐案回读判据：PD-23 缺的不是方法名，而是"预设级行拿不到 Member 的 `fs` provider"——预设行挂在 registry generation 作用域，任何交给预设的 ctx 都换不掉 body 的 `fs`（`cordis.patch.yml:300-304`），因此删除面是 skills loader 与 `tool-skill`（`:305-308`）；PD-24 的缺面是同一形状，删除面是 `present`（`:261-273`），恢复方式是路由改挂 confined 工具（`:275-282`）；PD-30 的"缺"只是没有一条传输行，用宿主自己的 provider 包名组成即解（`:58-62`、`:84-90`）。三案都没有动宿主源码，这正是判据第 3 条的反面。

另一个容易误读的条目：PTC / `run_code` 被裁决为"本代不支持"，但 `approval/request` 的安装线**保留**（`host.ts:2741-2747`）。这不是 blocker，是**工具关闭 + 接线保留**：该线治理的是"所有沙箱升级请求"，不只是 PTC 工具面（同处）。

大回执撞 V8 512 MiB 单字符串上限的根因判为 `MIXED`：真正的上限修改属上游 transport，标 `CORE_SEAM_BLOCKER`。
插件侧只把裸异常变成带 code 的结构化错误，不私改上游限制。
（`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md:494`）

`dsh headless --session-id <team-root>` 仍在 blocker 案例表里：上游 runner 的 own-agent 与自带 setup 契约使其成为 `CORE_SEAM_BLOCKER`。
未修即不得称已修；它与本节其余案例同属 seam 阻塞面。
（`dev/agent-workflow/SESSION_ROUTER_LOG.md:13785`）

## 5. 宿主 pin

### 5.1 三元组与唯一来源

三个常量，一个文件：

```text
DSH_BASELINE_VERSION   = '0.2.0-rc.2'
TEST_USE_BASELINE_SHA  = '639ed015397290b3745d163aafe02ffee4aa3f84'
CLIENT_COMMIT_HASH     = '639ed01539'
```

`tests/paths.mjs:70-72`。文件头 `:2` 声明自己是测试基础设施路径的单一来源；`:52-56` 把宿主版本与基线 pin 也指到本文件（版本串与两个 SHA 常量）。`AGENTS.md:21` 在会话必读摘要里写明"版本/路径唯一来源 = `tests/paths.mjs`"，并把这三个名字再点一次。第三个常量是**构建期**注入的短 SHA：`DSH_CLIENT_COMMIT_HASH` 环境变量让构建跳过一次 git spawn（`tests/paths.mjs:54-57`）。

三元组不是"版本 + 校验"，是三个不同层的身份：版本字符串给 manifest 与 peer 比对，全 SHA 给 checkout，短 SHA 给构建产物标记。三者的消费面也不同：版本串被 `package.json` 的 `engines.dsh` 与 peer 枚举读取（`package.json:10`、`:65-66` 起），全 SHA 是 `boot-preflight` 的 `declared` 输入（`tests/kits/_shared/boot-preflight.mjs:278-298`），短 SHA 只作为 `DSH_CLIENT_COMMIT_HASH` 注入构建（`docs/TEST_METHODS.md:27`、`tests/paths.mjs:54-57`）。任何一处漂移，`boot-preflight.mjs:278-298` 的 `host.pin` 臂就会给出 `FAIL` / `ENV_BLOCK` / `PASS` 三出口之一：checkout 与声明不一致报 `HOST_PIN_MISMATCH`（`:292`），工作树脏报 "porcelain not empty"（`:295-296`），读不出声明或 checkout 缺失则进 `ENV_BLOCK`（`:280-288`）。

### 5.2 三代并存

| 代次 | 常量 | 版本 | 短 SHA | 位置 |
| --- | --- | --- | --- | --- |
| legacy | 三个裸常量 | `0.2.0-rc.2` | `639ed01539` | `tests/paths.mjs:70-72` |
| next | `NEXT_HOST` | `0.2.2-rc.5` | `9c2670d3bc` | `tests/paths.mjs:224` |
| alpha | `ALPHA_HOST` | `0.2.3-alpha.3` | `841f76d3c5` | `tests/paths.mjs:292` |

`NEXT_HOST` 与 `ALPHA_HOST` 各有十一个键：`version`、`sha`、`shortSha` 三键给出身份，加上 `id`、`tag`、`url`、`treeRel`、`manifestKey`、`nativeAddonVersion`、`homeSuffix`、`portBands` 八个**隔离参数**（`tests/paths.mjs:224-248`、`:292-315`）——也就是说，一代宿主不只是 SHA，它连带一整套隔离参数（home 后缀、端口段）一起被钉住。两个 helper `alphaHostTree()` / `alphaHostHomeDir()` 在 `:318-325`。

关键约束：legacy 三常量是"legacy 世界的 pin"，`NEXT_HOST` 加进来时不移动它们（`tests/paths.mjs:203-215`、`:263`）。所以"三代并存"不是三个版本的迁移状态，而是三套并行世界的各自 pin。

### 5.2.1 每代次的隔离参数

两个辅助 block 不只钉 SHA：一代宿主的"世界身份"由十一个键一起决定——`version`/`sha`/`shortSha` 三键给出身份，其余八个是隔离参数，逐项对照如下（每行两个锚点各取一行窗口；升级一代时整列一起改）。

| 参数 | next（`NEXT_HOST`） | alpha（`ALPHA_HOST`） |
| --- | --- | --- |
| `id` | `next`（`tests/paths.mjs:225`） | `alpha`（`:293`） |
| `tag` | `dsh-v0.2.2-rc.5`（`:229`） | `dsh-v0.2.3-alpha.3`（`:297`） |
| `url` | 上游 remote（`:231`） | 上游 remote（`:299`） |
| `treeRel` | `tests/deepseek-harness-next`（`:233`） | `tests/deepseek-harness-alpha`（`:301`） |
| `manifestKey` | `0.2.2-rc.5@9c2670…87bb`（`:235`） | `0.2.3-alpha.3@841f76…2079`（`:303`） |
| `nativeAddonVersion` | `0.1.2`（`:237`） | `0.1.2`（`:305`） |
| `homeSuffix` | `-next`（`:239`） | `-alpha`（`:307`） |
| `portBands` | 13000–13049（`:247`） | 13100–13149（`:314`） |

三处值得点明：`manifestKey` 是"版本@全 SHA"的复合键而不是版本号，所以同一个版本若换了 SHA，资产清单的键也跟着换；两代的 `nativeAddonVersion` 都是 `0.1.2`，与已发布的原生资产包一致，升级宿主本身不等于要换原生资产；端口段是按段租赁而非交错——rc.5 段取宿主端口带上限且 legacy 段不再租（`:240-247`），alpha 段与 rc.5 段、mock 段、legacy 段都不相交并注明"Never 3080"（`:308-314`）。home 后缀与端口段合起来保证两代世界即使并行也不会共享 `DSH_HOME` 或撞端口。

### 5.3 升级时需同步什么

一次宿主代次升级会同时触碰下面六处，漏一处就会有一条腿红：

1. `engines.dsh` 的精确枚举（`package.json:10`）。
2. 全部 `@deepseek-ai/*` peer 的同集合枚举（`package.json:65-66` 起），因为 `check-install-manifest.mjs:24-28` 要求逐字节一致。
3. `devDependencies["@deepseek-ai/dsh"]` 的精确值（`package.json:142`）。
4. 预设基座的 provenance：`schemaVersion`、`generatedBy` 里的双宿主路径、以及两台宿主各自两个文件的 sha256（`packages/runtime/src/plugin/vnext/team-preset-bases.json:1-37`）。基座由 `scripts/team-preset-bases.mjs --extract --host-a … --host-b …` 生成（同文件 `:3`），校验入口是 `package.json:61-63` 的三条脚本。
5. `cordis.patch.yml` 的生成段：边界是 `:476`（`# >>> GENERATED`）到 `:729`（`# <<< GENERATED`），期间两个预设 id 为 `preset-team-standard`（`:507`）与 `preset-team-cordis`（`:627`）。
6. 测试基础设施侧：`docs/TEST_METHODS.md:16` 的落位方法与 `:27` 的客户端 hash 注入，以及第二台/第三台宿主的 pin、物化、原生资产与隔离参数（`docs/TEST_METHODS.md` §11、§12）。

组成文件的完整性另有一条检查：启动前算一次 `composed-profile-<digest>.patch.yml` 的摘要，启动后从**被启动的文件**再算一次，不一致报 `composedProfileDigestMismatch`（`tests/world-factory/lib/binding-digests.mjs:402`、`:415`、`:422-435`）。

### 5.3.1 三代各自的升级点

一次升级只动被升级的那一代，其余两代的 pin 与树保持字节不动——这是三个 block 的明文约束（`tests/paths.mjs:203-215`、`:261-264`）。下面按代次写清"谁改、改哪里、旧代为何不动"。

**legacy（0.2.0-rc.2）。** 改的是 `tests/paths.mjs:70-72` 的三个裸常量与 `TEST_USE_REL`（`:38`）；树上的构建按 `docs/TEST_METHODS.md:21-31` 注入 `DSH_CLIENT_COMMIT_HASH`；声明面同步 `engines.dsh`（`package.json:10`）、peer 集合（`:65-66` 起）与 `devDependencies`（`:141-142`）；预设基座的 `hosts.a` 摘要要重取（`team-preset-bases.json:7-19`）。旧代为何不动：文件里没有"更旧的一代"，但 `NEXT_HOST` 与 `ALPHA_HOST` 两个 block 各钉自己的一代，明文写着不随本代改变（`tests/paths.mjs:203-206`、`:261-264`）。

**next（0.2.2-rc.5）。** 改的是 `NEXT_HOST` 整个对象（`tests/paths.mjs:224-248`）：版本、tag、SHA、短 SHA、树、manifest key、原生资产版本、home 后缀 `-next`、端口段 13000-13049；物化与验收走 `scripts/provision-next-host.mjs --materialize/--verify` 及 `docs/TEST_METHODS.md:264-285` 的手工等价链，原生资产按已发布 0.1.2 包取（`:292-301`）；选择器在 `tests/next-host/host-select.mjs:4-15`。旧代为何不动：legacy 三常量与 `TEST_USE_REL` 被明文排除（`tests/paths.mjs:203-206`），这样 next 升级不可能反向重指 legacy 套件。

**alpha（0.2.3-alpha.3）。** 改的是 `ALPHA_HOST`（`tests/paths.mjs:292-315`）：树 `tests/deepseek-harness-alpha`、home 后缀 `-alpha`、端口段 13100-13149；物化三条命令在 `docs/TEST_METHODS.md:410-422`。这一代有另两代没有的约束：它是 measurement-only，不进声明面（`tests/paths.mjs:266-273`、`docs/TEST_METHODS.md:386-396`），真实 evaluator 按声明拒绝 alpha.3（`:388-390`）。旧代为何不动：加入本代时 legacy 与 `NEXT_HOST` 都不动（`tests/paths.mjs:261-264`）。

三代的共同点：每代只在自己 block 里改，唯一入口仍是 `tests/paths.mjs`；跨代共享的东西只有 `TEST_PORT_RANGES` 的分段租赁与 `DSH_HOME` 的后缀约定。

### 5.4 基线代差怎么看

"代差"有两个互不相同的含义，混用会导致错误的红。

**含义一：pin 与实际 checkout 的差。** 由 `boot-preflight.mjs:278-298` 判定，三出口码固定（`ENV_BLOCK` / `FAIL` / `PASS`）。这是"环境对不对"。

**含义二：宿主产品行为在两代之间的差。** 只能靠逐行读宿主源码或跑对照世界得到，没有常量能表达。仓内的做法是给每一代单独一棵树（`treeRel`）并单独跑，而不是在同一棵树上比较。正因为如此，`team-preset-bases.json` 才要同时记录 `hosts.a` 与 `hosts.b` 的版本与文件摘要（`:7-19`、`:21-33`），并把 `bodySource` 指向 `b`（`:5`）。

**含义三（易误读）：legacy 常量是否代表"当前支持的最老版本"。** 不代表。它代表 legacy 世界那套测试的 pin；`NEXT_HOST` 与 `ALPHA_HOST` 块各钉自己的一代（`tests/paths.mjs:203-215`、`:263`）。把它读成"最低支持版本"会得出"0.2.0-rc.2 是唯一的兼容下限"这个结论，而 `package.json:10` 的枚举里同时有 `0.2.2-rc.5`。

【设计空白】三代 pin 之间的**升级顺序**（先移哪一台、旧代何时退役）没有任何一份文档规定。`docs/TEST_METHODS.md` 分别描述了每台宿主的落位与验收，但没有"代次推进的先后约束"。

### 5.5 pin 漂移的三种可见形态

同一件事（pin 漂了）在三个层各有自己的报法，读错层就会找错文件：

1. **环境层。** checkout 的 SHA 与声明的 SHA 不一致 → `HOST_PIN_MISMATCH`，detail 里同时给出两个短 SHA（`boot-preflight.mjs:292`）；工作树脏 → "porcelain not empty"（`:295-296`）；声明缺失或 checkout 读不出 → `ENV_BLOCK`（`:280-288`）。这一层修的是环境，不是代码。
2. **声明层。** `engines.dsh` 与某条 `@deepseek-ai/*` peer 的枚举集合不一致，或用了比较符/通配符 → `check-install-manifest.mjs:24-29` 直接拒绝。这一层修的是 `package.json`，环境看起来完全正常。
3. **产物层。** 组成文件在被启动前后摘要不一致 → `composedProfileDigestMismatch`（`binding-digests.mjs:415`、`:422-437`）。这一层修的是生成物，前两层都可以是绿的。

三层的检测器互不替代，这也是为什么一次代次升级要同时动 §5.3 的六处：只改 `engines` 会让环境层红，只改 checkout 会让声明层红，只改生成段会让产物层红。

## 6. 能力 × 依赖 seam × 是否阻塞 × 证据强度

"证据强度"用本表自己的四级 **E1–E4**，与 §2 的 seam 稳定性 **A/B/C** 三档无关——后者回答"宿主改动时先坏哪一档"，前者回答"这条断言有多少执行证据"。E1 = 生产路径真实执行且有可指认的锚点；E2 = 由 Team 自建的包装层承载，宿主侧只有替代面；E3 = 代码路径与契约注释在，但没有本轮独立运行证据；E4 = 只有注释/报告陈述，未见消费点。§0 只定义 observed / inferred，不定义这四级。

| 能力 | 依赖 seam | 阻塞 | 强度 |
| --- | --- | --- | --- |
| 插件挂载与拆行 | `inject` + `apply` + `ctx.effect` | 否 | E1 |
| 工具注册 | `tools.register` | 否 | E1 |
| 工具遮罩 | `tools.restrict({deny})` | 否 | E1 |
| 治理守卫 | `tools.guard` | 否 | E1 |
| 审批 ask | `tools/pre-execute` → `approval/request` | 否 | E1 |
| 审批裁决权威（Team 内部契约，非宿主 seam） | Team 耐久 Control + `awaitControlDecision` | 否 | E2 |
| 沙箱升级治理 | `approval/request` waterfall | 否 | E2 |
| 会话物化 | `sessions.flush` 替代 `ensureMaterialized` | 否 | E2 |
| 耐久存在性 | `sessionPersistence.stat` | 否 | E1 |
| 存储域 | `storageDomain` | 否 | E1 |
| 工作区绑定 | `workspaceRegistry` | 否 | E1 |
| 成员派生子代理 | `subagents`（apply 期直读） | 否 | E3 |
| 模型选择 | `agentDefaultModel`（apply 期直读） | 否 | E3 |
| 预设组合 | `agentPresets`（F14 closed） | 否 | E1 |
| 技能供给 | `skills.registerProvider` | 否（但见 PD-23） | E2 |
| 受治理技能体读取 | 需能换 `fs` 的注册面 | **是** | E4 |
| 受治理 deliverable | 受限 `fs` 交给预设级行 | **是** | E4 |
| 任务管理 | `jobs`（懒读） | 否 | E3 |
| 目标收回 | `goals` + `GoalService.disarm` | 否 | E2 |
| 成员 RPC | `connection.rpc.handle('/team-remote')` | 否 | E1 |
| web 面 | `teamA5sfWebTransport`（组成） | 否 | E3 |
| 持久终端 | 部署提供祖先作用域 `terminals` | 否 | E4 |

表的"阻塞"列只有两行是"是"（第 16、17 行），它们的强度都是 E4：这两条是**缺失面**，代码里只剩下注释与降级路径，没有可执行的消费点。第三行的 E4 是第 22 行持久终端——它不构成 blocker（面在），但同样只有"部署必须提供"这一条断言，没有本轮运行证据，所以强度同为 E4、阻塞列写"否"。这正是 blocker 与低证据能力的区别：E4 只描述证据有多少，阻塞列描述缺的是不是面本身，两者不能互相推断。阻塞列回答的是"宿主面在不在"；成员与工具两轴的上界如何编译进两条真实执行路径，见[第 27 篇](27-execution-plane.md) §2，信封概念的三族划分见[第 23 篇](23-permission-layers.md) §8。

四档的落点形状各不相同，逐个说清：

- **E1（十行）** 都是宿主公开面（服务、方法契约、公开 waterfall）上的直接消费点：第 1、10、11 行在硬 inject，第 5 行在公开 waterfall，其余第 2、3、4、9、14、20 行落在公开服务方法或方法契约上（第 14 行本篇明确不进硬 inject）。锚点落在 `host.ts`、`admission-port.mjs`、`agent-bindings.mjs` 与 `builtin-deny.ts` 的实际调用行上（§2.2 第 1–5、9–11、14、20 行）。
- **E2（五行）** 的共同点是"宿主只提供替代面，行为由 Team 自己的包装层给出"：`sessions.flush` 顶替被移除的 `ensureMaterialized`、Team 耐久 Control 顶替审批权威、`approval/request` 上挂 Team 自己的路由器、`skills.registerProvider` 由 Team 注册 provider、`goals` 经 `GoalService.disarm` 收回（§2.2 第 6、7、8、15、19 行）。
- **E3（四行）** 是"代码在、注释给出理由，但本轮没有独立运行证据"：两项 apply 期直读的可选服务（`subagents`、`agentDefaultModel`）、`jobs` 的按调用拒绝、以及组成行提供的 web 传输（§2.2 第 12、13、18、21 行）。
- **E4（三行）** 见上段，是缺失面与部署前提。

强度只对"这条断言有多硬"负责，不对"这个能力重不重要"负责：E3/E4 的行里有 web 面与持久终端这类产品必需项，它们弱在证据，不在设计。

## 7. 证据边界

本篇的断言分三类，边界各不相同。

**第一类：逐行读过的代码事实。** 本篇的代码行号锚点全部取自 2026-12-09 当前树（编纂起点快照为 `d3f5e9a47`，此后代码面已移动 89 个非 `docs/` 路径），落点分布如下（每项给出被读的行窗，不含未读行）：

1. `packages/runtime/src/plugin/host.ts`：§1.1/§2.1 的 `name`、`inject`、`apply`（`:1195-1199`、`:1201-1219`、`:1255`）、§1.3 的围栏监听（`:1308-1327`）与 `internal/get`（`:1372-1379`）、§1.4 的惰性包装（`:1394-1450`、`:1470-1493`、`:1643-1660`）、§1.5/§1.6 的镜像与可选服务接线（`:2720-2764`、`:2774-2825`）、§1.6 的预设判词（`:2116-2145`）、§3.3 的对外 provide（`:4004`、`:4014`）与拆行清理（`:4020-4070`）。
2. `packages/runtime/src/plugin/vnext/admission-port.mjs`：§1.2/§1.5 的全链（`:4-9`、`:30-37`、`:52`、`:216-219`、`:422`、`:700`、`:1154`、`:1196`、`:1232`、`:1272-1290`、`:1335-1336`）。
3. 八个只读行窗的文件：`s6-remote.ts`（`:149`、`:5292-5307`）、`team-session-activation.ts`（`:12-30`、`:55`、`:94`、`:118`）、`team-skills.ts`（`:319-333`）、`vnext/agent-bindings.mjs`（`:2029`、`:2075`、`:2090-2094`、`:2172`、`:3226`、`:3258`、`:3280`）、`packages/tools/src/builtin-deny.ts`（`:31-50`）、`live/a5sf-skill-provider.mjs`（`:233`）、`workspace-attach.ts`（`:63-81`）与 `packages/runtime/control/index.ts`（`:92-93`）。
4. `cordis.patch.yml`：§1.8/§3.1–§3.4/§4.2/§4.5/§5.3 的全部行窗（`:3-8`、`:49-50`、`:52`、`:58-96`、`:197-198`、`:230-234`、`:261-282`、`:289-310`、`:365-380`、`:459-480`、`:507`、`:627`、`:729-733`）。
5. 协议与冻结文档：`docs/ROUTER_RULES.md`（§0 的不被取代条款、§3 审查组成、§4 补充计数、§5 阻塞语义、§7 只追加日志、§8.3 git 纪律）、`docs/TEST_METHODS.md`（`:16`、`:20-31`、`:27`、`:264-285`、`:386-396`、`:410-422`）、冻结任务分包（`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:489-513`、`:515-535`）。
6. 声明面与门禁：`package.json`（`:5`、`:10`、`:12-14`、`:55-63`、`:65-66`、`:142`）、`scripts/check-install-manifest.mjs`（`:20-23`、`:24-28`）、`scripts/verify-zero-core.mjs`（`:12-27`、`:137`、`:289`、`:303`、`:414-425`、`:504`、`:532`、`:737`、`:849`）、`tests/kits/_shared/boot-preflight.mjs`（`:278-298`）。
7. pin 与基座：`tests/paths.mjs`（`:38`、`:52-57`、`:70-72`、`:203-215`、`:224-248`、`:261-273`、`:292-325`）、`team-preset-bases.json`（`:1-37`）、`tests/world-factory/lib/binding-digests.mjs`（`:402-437`）、`tests/next-host/host-select.mjs`（`:4-15`）。

这份清单同时也是本篇的断言边界：`host.ts`（约 4000 行）、`cordis.patch.yml`（约 700 行）、`s6-remote.ts`、`agent-bindings.mjs` 都只读了上面列出的行窗与紧邻段落，其余部分没有逐行读；本文不对清单外的行号作断言，也没有把"未读"当成"不存在"。

**第二类：由多条 observed 合成的判断（inferred）。** 全部标了位置或措辞：§2 的三档分级、§3.2 的四问链路、§4.1 的三条判据、§5.4 的三个含义。它们是**读法的组织**，不是仓内某一行文字的原话。特别是 §2 的 A/B/C 分档：仓内没有"seam 稳定性分级"这一节，档位是我按"缺失时的行为"归的类。

**第三类：明确未证实、本文不写成结论的内容。** 下列各项只有间接线索，本篇没有把它们当事实用：

1. 复用的 `jobs` / `goals` 域服务在**所有**宿主代次上的行为一致性——只看到注释与懒访问器，没有跨代对照运行。
2. `agentPresets` 的"closed seam" 判词是 0.2.0-rc.2 语境下的注释（`host.ts:2116-2119`），它在 `NEXT_HOST` / `ALPHA_HOST` 上是否仍成立，未见独立证据。
3. `approval/request` 的 `prepend: true` 在所有 composition 下都保证"治理先于 UI"——注释给了理由（`host.ts:2724-2728`），但没有列出反例搜索。
4. `teamA5sfWebTransport` 的 web 面：`cordis.patch.yml:58-70` 描述的是"默认行为与预 PD-30 相同"，本轮没有运行证据。
5. 二十二行表里强度为 E4 的三行（两个 blocker 加一条部署前提），其"缺失面"的证明来自注释引用（`cordis.patch.yml:271-273`、`:306-307`、`:230-234`），不是我自己做的最小复现。
6. `docs/STATUS.md` 的 dated 快照（如 `:1-3` 的权威声明）只用于说明"快照非权威"，未用于任何能力判断。

**范围外。** 本篇不评价 `docs/TEST_METHODS.md` 的端口段与 `DSH_HOME` 协议细节（属测试基础设施篇），不评价合并门的腿数与治理脚本（属门禁篇），不评价 legacy 世界的 seam（属 legacy 篇）。三代 pin 的"升级顺序"缺口与"blocker 三落点无索引"缺口已分别标为设计空白与实现空白，本篇不提出解法。

还有一类边界既不是"证据不足"也不是"部署没给"，而是**能力不在本仓**：控制通知卡的**标题与折叠高度**由宿主渲染器决定，标题取自宿主 `ui-chat` 的 `message.trigger.request`（`04` T9 #11，`dev/agent-workflow/SESSION_ROUTER_LOG.md:13984`；宿主源码树不在本仓，该行号无法在本仓复核）。处置是**记为宿主侧 blocker，不当插件缺陷修**——插件改不动渲染器的标题与折叠，硬改只能走私有子路径，正是 R2 禁止的形态。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 第二个原生模块的装配准入

当前裁决：第二个原生工具模块只有在三条同时成立时才被准入——模块的注册是同步的，或存在延迟依赖但该依赖可在 mount 前解析并 settle；模块注册的工具名与既有模块完全不相交；模块所需的 provider 在 mount 前已解析。三条缺一即拒绝装配，不得以"装上之后再观察"替代准入判定。

逐条落点：每个被 mount 的工具绑定必须恰好由一个已配置模块注册，两个模块同时认领同一个名属歧义失败而不是后者覆盖前者；模块实际 mount 的注册集合必须复现它的归属观测；settle 之后才落地的注册必须折叠入账并使该成员的既有观测失效，失效后该成员的受管调用必须在准入处被拒，不得回落到预设定义。事件驱动的条件注册不在上述三条覆盖范围内，按 G-30-2 处置。

出处：docs/plans/active/alpha5-sandbox-first/NATIVE-SOURCE-INVENTORY.md:143-161

被取代：无

覆盖：6#30

### G.2 事件驱动条件注册的定位与处置

当前裁决：事件驱动的条件注册是与同步注册、延迟注册并列的第三种形状，不是延迟注册的子类；它在 mount 时给出的转发集合为空，该空集不得被读成"这个模块没有工具"。

处置三条：provider 必须在该条目 mount 之前解析；带配置的受管模块若在 settle 边界零转发即默认拒绝装配；只有显式声明期望工具集、或显式声明接受空集合，才允许这种未经验证的空前沿。provider 在 mount 之后出现时落地的注册必须折叠入账并触发该成员失效，失效后该名在准入处被拒；同一事件派发内因预设先注册导致执行体中途被拆的情形，必须在 mount seam 处按"延后拆除、准入时折叠"处理，而不是让注册抛错回滚。

出处：docs/plans/active/alpha5-sandbox-first/NATIVE-SOURCE-INVENTORY.md:195-209、:143-155

被取代：无

覆盖：6#40

### G.3 工具遮罩的解除句柄与方法契约

当前裁决：工具遮罩方法对 agent 继承来的工具名生效，并返回一个只解除该次遮罩的 exact disposer；这个返回值就是解除遮罩的唯一载体，按方法契约计强度 A，与工具注册、治理守卫同类。

遮罩只能收窄继承集合，不提供放行能力；每个调用方各持自己的 disposer，预设级 deny 与 MCP 面遮罩这两条调用方不得共享一个句柄。把返回值当 void 丢弃，就等于放弃解除能力，而"装上了但拆不掉"不因为看不见而变成合规。

出处：docs/plans/finished/0.1.1-alpha.1-hardening-fix-and-test-plan.md:219-225

被取代：无

覆盖：30#56、30#57、30#58

### G.4 遮罩的解除义务

当前裁决：遮罩必须由持有者显式解除；未解除的遮罩会活得比它服务的绑定更久，破坏显式清理与绑定生命周期契约，后果形态与拆不掉的治理守卫同级。

判据是绑定拆除时该遮罩的 disposer 已被调用。以"Agent scope 整体销毁时会一起消失"为由不解除不成立：绑定拆除与 scope 销毁不是同一时点，中间那段窗口里遮罩仍在生效，后续动态收紧或放松也无法安全复用同一句柄。

出处：docs/plans/finished/0.1.1-alpha.1-hardening-fix-and-test-plan.md:227

被取代：无

覆盖：30#59

### G.5 宿主能力的三分归类

当前裁决：任何宿主能力在落地前必须先归入三类之一——必需结构 seam（缺即 `CORE_SEAM_BLOCKER`）、可选增强能力（缺则降级为警告，不阻断建队）、蓝图要求（由环境满足，插件不代为安装）。

三类的缺失后果不同：可选增强的缺失是普通能力不匹配，用户确认后在已确认降级状态下继续；必需结构 seam 的缺失是结构性契约不成立，不允许确认继续；蓝图要求只允许声明可真实探测的域，未知域是蓝图校验错误，且它由环境事实解析器判定，插件既不安装也不代填。因此判 `CORE_SEAM_BLOCKER` 之前必须先确认该能力属必需结构 seam——三类之间不因实现代价高低或用户需要程度自动升降。

出处：docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:3413-3441，docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1910-1952

被取代：无

覆盖：35#967

### G.6 MCP 客户端按 Agent 隔离而非全 Team 单例

当前裁决：MCP 客户端 fiber 必须挂在该 Agent 自己的作用域上；禁止用一个覆盖全 Team 的单例 fiber 绕过重复 serverName。

三个后果同时构成禁令的判据：工具注册作用域失去 Agent 隔离、按角色的 MCP 允许无法可靠物化、动态拒绝与卸载产生跨 Team 影响。为绕开重名而合并成一条全局 fiber，即使工具名看起来还能用，也已经破坏了蓝图里逻辑 MCP 身份的稳定性——重名只能按每个 Agent 自己的作用域处理，不能靠共享一条客户端绕过。

出处：docs/plans/finished/PR23_MCP_INITIAL_GRANT_REVIEW_FIX_GUIDE.md:576-584

被取代：无

覆盖：47#167

### G.7 会话激活所有权标记的覆盖范围

当前裁决：Team 发起的每一次 create 与 resume 都必须处于 ownership 标记内；无标记且无普通打开许可的 `agent/created` 一律按 foreign activation 拒绝并回滚。

覆盖范围是全部 Team 发起的生命周期入口，不是其中某一个便于修改的入口：只修一个入口，fence 就会把 Team 自己的其余激活当成外来激活拒掉。判据是每个入口都带 owned guard，且 fence 与 glue 看到的是同一份标记，而不是各自维护一份"谁开的会话"。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:356-369

被取代：无

覆盖：76#89

### G.8 普通打开许可的判据

当前裁决：普通打开许可是进程内、一次性、不写入 TeamDomain、不跨后端重启、带过期时间的放行凭据，由 `agent/created` 消费，而不是由发起调用完成时消费。

ownership 标记优先于许可：同一会话同时具备两者时按 Team 自有激活处理。许可不构成第二个所有权权威，它只回答"这一条普通激活是否被预先允许"；把消费点提前到发起调用完成时，会让一次未被激活的普通会话耗掉许可，从而在真正的 `agent/created` 到来时失去放行。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:500-531

被取代：无

覆盖：76#130

### G.9 唯一 ownership 解析算法

当前裁决：会话到 Team root 的归属只由一个解析算法给出——boot root 归自身；有 TeamSession 行的 dynamic root 归自身；成员子会话遍历其 owning root 的 memberInstances；其余未解析即 `undefined`。

host 侧 fence 与 glue 侧查询必须共用同一实现，glue 只能是薄包装或经依赖注入拿到同一解析器。在 fence 里再写一套 TeamDomain 遍历就是第二套所有权权威：同一会话会在 fence 与 glue 之间得到两个答案，拒绝与放行的判定随之分叉。

出处：docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md:535-575

被取代：无

覆盖：76#145

### G.10 每次认证宿主升级复核公开 seam

当前裁决：每次认证宿主升级都必须复核该 fork 所对应的公开上游 seam，并在等价时迁回、更新退出条件；未复核即红。

等价判据是公开 seam 能支撑独立适配器、工具行为等价且全部安全保证成立，并且集成测试通过——只出现新 API 不算证据。迁回必须在专门的受审 PR 内删除被复制的实现与兼容路径，重跑等价与对抗门，然后以宿主版本/提交与移除提交把该债务标为已偿还。

出处：docs/plans/memo/alpha5-tool-io-governance/tool-fork-debt.md:36

被取代：无

覆盖：124#12

### G.11 登记状态必须与证据一致

当前裁决：登记的 fork 状态必须与证据一致——被阻塞的实现不得记为已偿还，仅处于提案的 fork 不得报为已生效；状态与证据不符即红。

判据是登记行的状态能被该行自己的证据复现：已偿还必须带宿主版本/提交与移除提交，已生效必须带实际替换的装配事实。把提案写成已生效、把阻塞写成已偿还属同一类缺陷——登记表从此不能再用于判断哪些上游行仍被替换，而未登记的替换正是 R3 要堵的那一类。

出处：docs/plans/memo/alpha5-tool-io-governance/tool-fork-debt.md:38

被取代：无

覆盖：124#13

### G.12 删除实现不删除安全语义

当前裁决：删除旧执行实现不得连带删除它承载的安全语义；闭世界守卫与准入判定必须先迁移到中心装配器与准入点，删除才允许发生。

硬判据是删除前后同一调用的拒绝码与守卫事实不减少：路径读写上界、网络允许/拒绝、Control 权威与 Stop 四项在删除后仍由中心承担。删除的是各族自己的工具体、重复的策略计算与历史等价要求，不是它们执行过的安全不变量；任何"dropped"标记必须点名作出该裁决的 owner，没有 owner 裁决的删除按静默能力丢失处理。

出处：docs/plans/memo/ute-p0-20261121/06-CAPABILITY-CONTRACT.md:54-63、:86-90

被取代：无

覆盖：208#8
