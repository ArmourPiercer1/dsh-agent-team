# Team presets（本插件随包 ship 的两个 Member preset）

**一句话：`team-standard` / `team-cordis` 以宿主 `0.2.2-rc.5` 的 `standard` / `cordis` base 为 body
源，把「TeamSession 中心之外的旁路」和「改宿主安装」两类 row 真正从 preset 里删掉；rc.5 才有、rc.2
没有的 row 不删，而是带一条 Loader 级**可用性 guard**——包在就挂、包不在就跳过，两个受支持宿主都能
把 preset 挂起来，较新的宿主一个工具都不丢。**

这两个 preset 是**新增的两行** `@deepseek-ai/dsh-agent-preset`，随 `cordis.patch.yml` 的生成块一起
install；它们**不替换**宿主默认的 `standard` / `cordis`（宿主默认行仍在，id 不同，`order` 不同）。
一个 Team 行用 `memberPresetId`（root 用 `rootPresetId`）显式选它，才算用上。

> 为什么不能只 pin 一个宿主、也不能把差异 row 删掉：本插件 `package.json` 的 `peerDependencies` 同时
> 支持 `0.2.0-rc.2 || 0.2.2-rc.5`，而两个宿主编排的 base row **不同**（rc.5 多出 `time-context` /
> `tool-schedule` / `tool-office` / `tool-plugin-market`；rc.2 多出 `tool-subagent-list-agents` /
> `-codex` / `-claude-code` / `tool-ralph`）。只 pin rc.5 会把 rc.2 上不存在的 row 发出去，这些 row 拿
> 不到 fiber（宿主 `agent-preset-registry` 报 `never started`），**整个 preset** 被判 broken，客户端把
> 两个 preset 一起过滤掉（R167 缺陷）。反过来，把 rc.5-only row 直接删掉，rc.5 上本来能用的
> `tool-schedule` / `tool-office` 会被静默剥掉——这是同一种 bug 的另一半。所以采用 guard：同一份
> shipped row 在两个宿主上都能挂载，较新宿主保持全量。

> 删除 ≠ 策略。删掉的 row 不会出现在 Member 的工具目录里；即使某个 Member 以别的方式拿到了这些
> 名字，宿主的工具路由也只会回 `unknown tool "<name>"`（typed refusal），没有执行路径。见
> §4 的对照与证据。

---

## 1. 两个 preset、它们基于谁、删了什么

| preset id | 基于宿主 preset | 被删的 row（reason code） | 为什么必须删 | 适合的成员角色 |
| --- | --- | --- | --- | --- |
| `team-standard`（`order: 60`，row id `preset-team-standard`） | `standard`（rows + body 取 `0.2.2-rc.5`；shipped 20 个顶层 row，其中 3 条带可用性 guard） | `tool-subagent-control`（`SIDE_CHANNEL`）、`tool-subagent`（`SIDE_CHANNEL`）、`tool-subagent-fork`（`SIDE_CHANNEL`）、`workflow-ptc`（`PTC_UNSUPPORTED`）、`tool-workflow`（`SIDE_CHANNEL`）、`tool-plugin-manager`（`HOST_MUTATION`）、`tool-plugin-market`（`HOST_MUTATION`） | 见 §2 逐条：三行委派/子代理 + workflow 都是 TeamSession 中心**不记录**的旁路；plugin-manager / plugin-market 写的是**宿主安装**，不是 workspace；`workflow-ptc` 被产品裁决关闭。`tool-plugin-market` 同时是 rc.2 缺失 row，但命中了 `HOST_MUTATION` 规则，因此按规则删除、不需要 guard | implementer / reviewer / tester |
| `team-cordis`（`order: 61`，row id `preset-team-cordis`） | `cordis`（rows + body 取 `0.2.2-rc.5`；shipped 19 个顶层 row，其中 2 条带可用性 guard） | 上面的 7 行，**再加** `tool-cordis`（`HOST_INSPECTION_SIDE_CHANNEL`） | 同上；`tool-cordis` 把宿主 `cordisInspect` 服务直接注入 Member，读的是**宿主实时服务/事件/slot 状态**，本插件没有任何 lane 审批、拒绝或记录这类调用——它不是「危险」，而是**未被中心治理的宿主可见性旁路** | plugin-author / composition-reviewer |

`delegation` 这个 `cordis:group` 组在 base 里的子行**全部**属于被删集合，因此整组一起消失；
不会留下一个「空 mount」的组 row。

### 1.1 明确保留、且是成员真正干活的工具面

`persona`、`agent-instructions`、`tool-bash`、`tool-pwsh`、`tool-fs`（read/write/edit）、
`tool-fs-search`（glob/grep）、`tool-jobs`、`skill-filesystem`、`tool-skill`、
`command-goal` + `tool-goal`、`plan-mode`、`compaction-basic` + `command-compact`、
`tool-result-pruner`、`tool-ask-user`、`tool-todo`、`tool-web`、`present`。
`team-standard` 另含 `time-context`、`tool-schedule`、`tool-office`；`team-cordis` 另含
`time-context`、`tool-schedule`（`cordis` base 在 rc.5 本身不含 office）。

**实际宿主要求的精确表述**：这两个 shipped preset 在 rc.5 上按 base 原样挂载（所有 row enabled）；
在 rc.2 上同样挂载成功，但 `time-context` / `tool-schedule` / `tool-office` 三条 row 各自带
`disabled: !!js` guard，rc.2 缺哪个 plugin 包就跳过哪个。已实测（§4 的 `R133-MOUNT`）：rc.2 上
`tool-schedule` / `tool-office` 被跳过（无 fiber），`time-context` 因为 rc.2 **确实有该包**而正常挂载；
两个 preset 的 `resolve(id).broken` 都是 `undefined`。rc.5 上三条全 `enabled === true`（§4 的
`R133-MOUNT-RC5`）。因此「本插件要求宿主 rc.2 还是 rc.5」的答案是：**两者都支持，能力随宿主自动
收敛，不需要用户改 preset**。

**guard 的实现与依赖**：guard 表达式是
`ctx.get('pluginPackages')?.packageOf('<pkg>', baseUrl) === undefined`，由
`@deepseek-ai/cordis-plugin-loader` 在挂载前以 `!!js` 求值；`pluginPackages` 是公开的 profile 解析
服务（`@deepseek-ai/dsh-app-boot` 的 `PluginPackages`），真实 CLI 在
`apps/cli/src/profile-boot.ts` 的 prepare 阶段、**任何 preset entry 挂载之前**安装它。若某个嵌入方
直接 boot 而没有安装该服务，guard 求值为 `undefined` → 该 row 被跳过（安全方向，preset 不会 broken）：
此时 rc.5 上这几条 rc.5-only row 会被保守跳过，这是刻意的失败安全，不是 host 版本硬编码。

**保留 row 的判定与真实模块解析是两条独立证据**：row 进入 shipped preset 的判定来自 pin 记录的
base row（§3），而「能不能真加载」由 `R133-SURFACE-POSITIVE` 用真实 `createRequire` 在**两个**受支持
host 上逐 row 解析（解析不到 = FAIL，不 skip；宿主树缺失同样 FAIL）。解析根有两个，都是宿主安装里
真实存在的图：`<hostTree>/apps/cli/package.json`（trial 启动的 CLI 入口）与
`<hostTree>/packages/bundle/web-app/package.json`（真正 ship 这些 preset 的 bundle，例如它把
`@deepseek-ai/dsh-tool-office` 声明为 workspace 依赖）。一条 row 只要任一图能解析就算可加载；
两个图都解析不到才是 FAIL。为什么不能只拿 bundle 的 `dependencies` 当证据：依赖列表里有不等于该
row 在另一个 host 的 base 里（例如 rc.2 的依赖列表里仍有 `@deepseek-ai/dsh-tool-subagent-control`、
`@deepseek-ai/dsh-plugin-manager`，而 rc.5 已不再编排它们）。

逐 host 的事实：

- **rc.2（`0.2.0-rc.2`）**：`time-context` / `tool-schedule` / `tool-office` / `tool-plugin-market` 的
  row 不在 base 里；其中前三个包在 rc.2 磁盘上是否存在并不统一——`time-context` 存在（因此 guard 在
  rc.2 上也 enable 它），`tool-schedule` / `tool-office` 不存在（guard 跳过）。三者都由同一条 guard
  表达式决定，没有逐 host 硬编码。
- **rc.5（`0.2.2-rc.5`）**：rc.2 独有的 `tool-subagent-list-agents` / `tool-subagent-codex` /
  `tool-subagent-claude-code` / `tool-ralph` 的 row 不再存在；因为 shipped base 以 rc.5 为 body 源，
  这些 row 不会进入 shipped preset（它们记录在 pin 的 `hostOnlyRows`，不是静默消失）。
- `planning` / `compaction` 是 `cordis:group` 组合行，不是 plugin 包，不会出现在任何 bundle 的
  `dependencies` 里；它们保留是因为 base 声明了同名 group（子行逐一走同样的删除规则）。

### 1.2 两个 preset 都不引用 `tool-bash-persistent`

`team-standard` / `team-cordis` 从宿主 base 继承的是**普通** `tool-bash`（每条命令一个 fresh
child），**没有** `tool-bash-persistent` row，因此**不依赖**祖先 `terminals`。这仍然成立。

另一条 preset —— trial 蓝图实际用的 `a5sf-governed-member` —— 确实带 `tool-bash-persistent`，
它的 plugin 声明 `inject = ["tools","terminals"]`，**必须**有祖先作用域提供 `terminals`；而
`terminals` 只由部署组件 `@deepseek-ai/dsh-terminal` 提供。issue #827 的根因就是 stock trial 的
`install-trial-profile.sh` 只装本插件、没组合 `@deepseek-ai/dsh-terminal`，于是 Member 绑定失败
（`TEAM_RUNTIME_DURABLE_WRITE_FAILED` / `ACTIVATION_CHILD_SESSION_CREATION_FAILED`，以及表层看到的
`RemoteError: tool-bash-persistent`）。

**#827 已在 round 134 修复，且只在安装器层修复**：`docs/trial/install-trial-profile.sh` 现在把
`- id: terminal` / `name: '@deepseek-ai/dsh-terminal'` 写进 profile 层**根部**（ancestor scope，不是某个
preset 组里），并在落地前跑 `scripts/trial-profile-preflight.mjs` 对照真实 `--dump-config` 验证每个
preset 注入的 service 都有祖先提供者；缺任何一个就 FAIL 并点名（负控见
`dev/agent-workflow/evidence/r134-issue827/`）。两个 Team preset 的 row 与生成块**没有改动**：
`team-standard` / `team-cordis` 依旧不引用持久 bash，`a5sf-governed-member` 的 row 也依旧原样——
变的只是安装器现在满足了它一直声明的祖先依赖。

`scripts/trial-profile-preflight.mjs` 的 preset 面覆盖 **bundle 里全部 shipped preset**，不止
`selectedPresetIds` 选中的那几个：一个没被本轮选中、但仍在 bundle 里发布的 preset 如果 broken，也
是安装后会被客户端过滤掉的产物，preflight 同样 FAIL（负控见 §4 第 7 条）。

### 1.3 可用性 guard（rc.5 有、rc.2 没有的 row）

shipped base 以 rc.5 为 body 源。下表列出 rc.5 base 声明、但 rc.2 不编排的 row。**它们都保留在
shipped preset 里**，并在 row 上带一条按 plugin 包名生成的 guard；缺失方与逐行说明同时记录在
`team-preset-bases.json` 的 `hostGuards.<base>`，生成块注释也会点名。

| base | 受 guard 的 row | 缺失的宿主 | guard 用的 plugin 包 | rc.2 实测 |
| --- | --- | --- | --- | --- |
| `standard` | `time-context` | `0.2.0-rc.2` | `@deepseek-ai/dsh-time-context` | 包存在 → row **enabled 且已挂载** |
| `standard` | `tool-schedule` | `0.2.0-rc.2` | `@deepseek-ai/dsh-tool-schedule` | 包不存在 → row 跳过、无 fiber |
| `standard` | `tool-office` | `0.2.0-rc.2` | `@deepseek-ai/dsh-tool-office` | 包不存在 → row 跳过、无 fiber |
| `cordis` | `time-context` | `0.2.0-rc.2` | `@deepseek-ai/dsh-time-context` | 同上（enabled） |
| `cordis` | `tool-schedule` | `0.2.0-rc.2` | `@deepseek-ai/dsh-tool-schedule` | 同上（跳过） |

补充事实：

- `tool-plugin-market` 也在 `hostGuards` 里被记录（rc.2 缺失），但它同时命中 `HOST_MUTATION` 规则，
  按规则删除，不进入 shipped preset，也就不需要 guard。pin 保留这条记录是为了「host 差异无一遗漏」，
  生成器按规则优先过滤。
- rc.2 独有的 `tool-subagent-list-agents` / `-codex` / `-claude-code` / `tool-ralph` 不会出现在
  shipped preset（body 源是 rc.5），它们记录在 `hostOnlyRows`，不是被静默丢弃，也没有 guard 可言
  （rc.5 上没有可挂载的 body）。
- guard 只对**保留**的 row 生成。被规则删除的 row 永远不 ship，因此也不会带 guard。

### 1.4 两个宿主 body 不同、但被保留的 row（body 取 rc.5）

pin 按 **row id + plugin name** 判定 row，两个宿主对同一 row 的 `config` 可能不同。此时 pin **固定取
rc.5 的 body**（即 shipped preset 的 body 就是 rc.5 原样），差异逐条记录在
`team-preset-bases.json` 的 `bodyDifferences.<base>`（含两个宿主的 row-body sha256、差异字段、
`chosenFrom: 0.2.2-rc.5`），生成块注释也会写 `bodies differ between hosts (0.2.2-rc.5 body pinned)`。
当前涉及：

- `persona`：rc.2 的 persona 带 `suffix: Your working directory is {{cwd}}.`，rc.5 没有。derivation 的
  既有规则是「保留 base 前缀逐字节，Team 前缀 + Team 后缀包在外面」——`persona.suffix` 会被 Team
  后缀替换，因此这两个宿主的 cwd 后缀**都**不会出现在 shipped preset。这是 persona 唯一被修改的 row
  的既有语义，此处显式记录，不是静默丢失。
- `tool-fs`：rc.2 不带 `applyPatch` 配置；rc.5 带 `applyPatch: false`。shipped body 取 rc.5（`false`）。
- `skill-filesystem`（仅 `standard`）：rc.2 不带 `customSkillDirs`；rc.5 带内置 skills 目录。
- `planning` 组内的 `plan-mode`：两宿主 `section` 文本不同；取 rc.5 文本。
- `tool-plugin-manager` / `tool-subagent*`：body 不同但被规则删除，不影响 shipped preset；仍记录在
  `bodyDifferences` 里供审计。

---

## 2. 逐条原因（删除的唯一理由）

`reason code` 是封闭词表，唯一实现 = `packages/runtime/src/plugin/vnext/team-preset-tools.mjs`
的 `REASON_CODES`；每条 row 的 `why` 也在这个文件里，**不允许**出现「我们不用它」这种理由。

| row | reason | 具体旁路 / 宿主写入 |
| --- | --- | --- |
| `tool-subagent-control` | `SIDE_CHANNEL` | `send_message` / `interrupt_agent` 能去戳一个不是 TeamSession 创建的 agent；`list_agents` 还能枚举那棵树。中心一条都记不到。 |
| `tool-subagent` | `SIDE_CHANNEL` | `subagent` 起一个自己的 provider/session 子代理：不在 team 里、没有 delegation 记录、没有预算、没有 archive。 |
| `tool-subagent-fork` | `SIDE_CHANNEL` | `subagent_fork` 把当前对话复制成一个中心永远看不到的子代理——Member 回合的一个 fork 落在 TeamSession 记录之外。 |
| `workflow-ptc` | `PTC_UNSUPPORTED` | 产品裁决 `docs/reviews/20261124-0151.txt` §PTC（2026-11-24）关闭本代 PTC/`run_code`；preset 不声明一个只能失败的能力。 |
| `tool-workflow` | `SIDE_CHANNEL` | `workflow` 在脚本里 fan-out 出一堆子代理，子代理和结果都不经过 TeamSession 中心。 |
| `tool-plugin-manager` | `HOST_MUTATION` | install/remove/enable 写的是**宿主 profile**——Member workspace lane 看不见、也撤不回的持久宿主变更。 |
| `tool-plugin-market` | `HOST_MUTATION` | marketplace 安装做的是同一种宿主 profile 写入；从远端 catalog 选包不是 Team 的决定。 |
| `tool-cordis` | `HOST_INSPECTION_SIDE_CHANNEL` | 注入宿主 `cordisInspect`：读宿主实时 service/event/slot，本插件没有 lane 能审批或记录。 |

**没有别的删除。** 如果 reviewer 在表里看不出旁路或宿主写入，那这条就是错的，应该改规则而不是留 row。

宿主版本差异**不是**一种 reason code：一个 row 只在某个受支持宿主上不存在，不等于它该被删——它带
可用性 guard 继续 ship（§1.3）。所以封闭词表只有上面四类，`HOST_VERSION_SPECIFIC` 已从词表移除；
「某宿主缺这个包」这一事实由 pin 的 `hostGuards` / `hostOnlyRows` 记录，生成器据此注入 guard。

---

## 3. 单一事实源与生成 / 防漂移

| 层 | 文件 | 作用 |
| --- | --- | --- |
| 规则（唯一） | `packages/runtime/src/plugin/vnext/team-preset-tools.mjs` | `UNSUPPORTED_TOOL_ROWS`（8 条：row id、reason、为什么）、`RETAINED_ROWS`、`TEAM_PRESET_SPECS`（两个 preset 的 id/order/base/角色）、Team persona 前缀与后缀、封闭词表 `REASON_CODES`（4 条）、以及 guard 的两条纯函数：`hostAvailabilityGuard(pkg)` 生成表达式、`applyHostGuards(row, guards)` 把 guard 注入派生 row |
| 宿主 base pin | `packages/runtime/src/plugin/vnext/team-preset-bases.json` | 两个受支持宿主（body 源 `0.2.2-rc.5`=`b`，对照 `0.2.0-rc.2`=`a`）的 `standard` / `cordis` preset 文件路径 + sha256；`bases` = **rc.5 的完整 row + body**；`hostRows` = 两宿主逐 row 身份 + body sha256；`hostGuards` = rc.5 有、rc.2 缺的 row（含 `package` / `presentOn` / `absentFrom` / `why`）；`hostOnlyRows` = 单宿主 row（含 rc.2-only 与同名不同包）；`bodyDifferences` = 两宿主 body 不同的 row（`chosenFrom: 0.2.2-rc.5`）。`schemaVersion: 3`。由 `node scripts/team-preset-bases.mjs --extract --host-a <rc.2 tree> --host-b <rc.5 tree>` 提取，`--verify` 同时复核两棵树 |
| 生成器 | `scripts/gen-team-presets.mjs` | 把规则 + pin 组合成 `cordis.patch.yml` 生成块（`GENERATED …` 标记之间，两个 `@deepseek-ai/dsh-agent-preset` row）；先 `applyHostGuards` 注入可用性 guard，再渲染。`--check` 在 `build:composition` 里失败于任何手改、pin/规则漂移、pin 不是 body 源 rc.5、guard 缺失/多余、或未记录的 host-only row |
| 断言 | `tests/world-factory/team-presets.test.mjs` | 规则封闭性、派生等同、**guard**、漂移、负控/正控、两宿主 mount、pin（两宿主）、typed refusal（见 §4） |

派生方式：`--extract` 以 rc.5 的 base 为 body 源，记录 rc.2 的全部 row 身份差异（`hostGuards` /
`hostOnlyRows` / `bodyDifferences`）；生成时 `deriveTeamPresetRow(base, spec)` 递归收集 base 的 row id，
先删规则里的 row id（一个 `cordis:group` 的子行若全被删则整组删），再 `applyHostGuards` 给
`hostGuards` 里仍然保留的 row 注入 guard（row 已有宿主 `disabled` 时用 `(<宿主条件>) || (<guard>)`
合成，绝不覆盖宿主条件；`disabled: true` 保持 `true`）；`persona` 是唯一被**修改**的 row——base 的
前缀逐字节保留，外面包 Team 前缀 + 后缀（base 的 `suffix` 会被 Team 后缀替换，见 §1.4）。
两个 preset 都从同一规则派生，所以不可能出现「一个 preset 删了、另一个忘了」；规则、guard、base
三者彼此独立记录，所以既不会把 rc.5-only row 硬塞给 rc.2，也不会为「兼容」静默剥掉 rc.5 的工具。

生成块在 `cordis.patch.yml` 里有明确注释：body 源 rc.5、被删 row 列表、每条 reason、
`availability guards (absent on 0.2.0-rc.2, enabled where the package resolves)`（点名 row + 包名）、
保留 row 的已知 body 差异、`order` 60/61。它插在既有 `- insert:` 列表里，**不替换**宿主默认 preset 行。
生成块里的 guard 一律由 `hostAvailabilityGuard()` 生成，禁止手写 `!!js`。

---

## 4. 怎么证明（测什么，在哪看）

证据目录：`dev/agent-workflow/evidence/r133-presets/`（R167 修复另见
`dev/agent-workflow/evidence/r167-presets/`，如果协调者落盘）。

1. **规则 / 派生 / 漂移**（`R133-RULE`、`R133-DERIVATION`、`R133-DRIFT`）：shipped row 与「pin + 规则 +
   guard」派生结果 deep-equal；生成块与生成器输出逐字节相同；手改生成块 = 红。`R133-RULE` 断言封闭
   词表恰好 4 条、每条 rule 有 ≥40 字的旁路说明、且没有 rule row 同时出现在 `RETAINED_ROWS`。
2. **guard**（`R133-GUARD`，替换旧的 `R133-INTERSECTION`）：断言 pin `schemaVersion === 3` 且
   `bodySource === 'b'`；每个 pinned row 的 id + plugin name 来自 rc.5，body hash 等于 rc.5；
   rc.2 body 不同的 row 必须出现在 `bodyDifferences` 且 `chosenFrom === 0.2.2-rc.5`；每个 rc.5 有、
   rc.2 缺的保留 row 必须有 `hostGuards` 条目，且 shipped row 的 `disabled.$js` 精确等于/包含
   `hostAvailabilityGuard(package)`（已有宿主条件时断言原条件仍在表达式内）；每个 host-only row 要么
   被 guard、要么被规则删除、要么记录为不 ship；`tool-plugin-market` 这类规则删除行虽在 pin 记录但不
   出现在 shipped preset。这条 leg 完全离线（读 pin + shipped YAML），CI 没有宿主 checkout 也照跑。
3. **负控（removed 必须不在）**：`R133-SURFACE` 断言两个 shipped preset 都不含任何被删 row id / 工具名、
   且 `delegation` 组整体消失；同时断言**受 guard 的 row 确实在**（带 guard）、不是被静默删除。
   `R133-SURFACE-CONTROL` 断言两个受支持宿主 base 合起来确实有这些被规则删除的 row——删除有源，不是
   对着空气写规则。
4. **正控（留下的必须可用，两个宿主各自解析）**：`R133-SURFACE-POSITIVE` 对 shipped 两个 preset 的
   **每一条** row（含 `cordis:group`，group 断言 name 就是 `cordis:group`、不解析），用真实
   `createRequire`（`<host>/apps/cli/package.json` + `<host>/packages/bundle/web-app/package.json`，
   任一可解析即算可加载）在 rc.2 和 rc.5 上解析 module；rc.5 上**任何** row 解析不到 = FAIL；rc.2 上
   只有「受 guard 且正是被 guard 的那个包缺失」才允许缺席，其它缺席 = FAIL；宿主树缺失同样 FAIL（不
   skip）。两个宿主路径都来自 `tests/paths.mjs`。
5. **mount（rc.2 注册表真的能挂载，且 guard 真的在起作用）**：`R133-MOUNT` 启动 rc.2 的真实宿主组合
   （base + web-app + 四个宿主 preset 声明 + 本仓生成块），prepare 阶段按真实 CLI 的做法安装
   `PluginPackages`，`--port 0` + 临时 `DSH_HOME`；对两个 shipped preset 断言
   `agentPresets.resolve(id).broken === undefined`（客户端过滤 roster 的同一谓词），并读 rc.2 的
   `livePresetMounts` 断言：rc.2 确实缺的包（`tool-schedule` / `tool-office`）对应 row 被跳过（无
   fiber），rc.2 确实有的包（`time-context`）对应 row enabled 且已挂载。`R133-MOUNT-CONTROL` 在同一
   boot 里注册一个带不可解析 row 的 preset，断言 `broken` 非空且点名该 row：证明上一条不是「注册表忽略
   row」也能通过。端口临时、home 临时、不触碰 :3080 / 开发者 `~/.dsh`。
6. **mount（rc.5：guard 不夺走工具）**：`R133-MOUNT-RC5` 用同样的方式启动 rc.5 宿主，读公开的
   `agentPresets.compositionInventory()`，断言两个 preset 的 `broken` 为 undefined，且每条受 guard 的
   row 在 rc.5 上 `enabled === true`、带 `condition`（就是可用性表达式）、fiber state 与同 preset 的
   `persona` 一致（ACTIVE）。缺 rc.5 树 = FAIL。
7. **typed refusal**：`R133-TYPED-REFUSAL` 对 `subagent` / `subagent_fork` / `workflow` / `plugin_add` /
   `cordis_inspect_query` 断言宿主返回 `unknown tool "<name>"`——名字即便送到路由也没有执行路径。
8. **preflight 覆盖全部 preset**：`scripts/trial-profile-preflight.mjs` 的 preset 面不再只看
   `selectedPresetIds`，而是对照真实 `--dump-config` 校验 bundle 里**每一个** shipped preset（含未被
   本轮选中的）；`scripts/trial-profile-preflight.test.mjs` 有「未选中的 broken preset 也必须 FAIL」的
   负控。
9. **live Member 目录**（boot，逐 preset）：`tests/world-factory/drivers/r133-presets/run-boot.mjs` 用
   rc.5 宿主 + 本仓 shipped row，分别以 `team-standard`、`team-cordis` 和**宿主原生 `standard` 负控**启动；
   记录 Member 收到的真实 `tools` 数组、persona 命中、以及对 `subagent` 的 typed refusal。
   负控预期：`subagent` 等名字**在** Member 目录里（证明这份对照不是空转）。R167 的缺陷面是 **rc.2**
   注册表对两个 preset 的 `never started` 判定，现由上面的 `R133-MOUNT` 在 rc.2 上直接钉住，
   `R133-MOUNT-RC5` 钉住相反方向（rc.5 不得丢工具）。

> 说明：live boot 的模型是测试用 in-process scripted mock（fixture，已在证据 JSON 里披露）；host、preset
> registry、composition、tool router 都是 pinned 产品。`u5_canary` / `u6fs_probe` 是 WorldFactory 的
> instrumentation fixture，不是产品路径。

---

## 5. 怎么用

在 Team 行 config（`cordis.patch.yml` 的 profile 层或 `$DSH_HOME/profiles/web/cordis.patch.yml`）里：

```yaml
memberPresetId: team-standard   # 或 team-cordis；root 用 rootPresetId
```

`memberPresetId` 只影响**此后创建**的 Member；已创建 Member 绑定创建时那一版。选 `team-cordis` 的成员
能写插件 / 读 composition，但没有 `tool-cordis` 的宿主检查面，也没有任何委派旁路。宿主是 rc.2 还是
rc.5 不需要改这一行：同一份 preset 在两个宿主上都能挂载，rc.5 上 `time-context` / `tool-schedule` /
`tool-office` 全量可用，rc.2 上缺包的 row 自动跳过。

相关文档：[`TRIAL-GUIDE.md`](TRIAL-GUIDE.md)（试用手册）、[`BLUEPRINT-VERSIONS.md`](BLUEPRINT-VERSIONS.md)
（蓝图版本）。
