# Team presets（本插件随包 ship 的两个 Member preset）

**一句话：`team-standard` / `team-cordis` 是宿主 `standard` / `cordis` 的删减版——把「TeamSession 中心之外
的旁路」和「改宿主安装」两类 row 真正从 preset 里删掉，而不是用 `builtinToolDeny` 再拦一道名字。**

这两个 preset 是**新增的两行** `@deepseek-ai/dsh-agent-preset`，随 `cordis.patch.yml` 的生成块一起
install；它们**不替换**宿主默认的 `standard` / `cordis`（宿主默认行仍在，id 不同，`order` 不同）。
一个 Team 行用 `memberPresetId`（root 用 `rootPresetId`）显式选它，才算用上。

> 删除 ≠ 策略。删掉的 row 不会出现在 Member 的工具目录里；即使某个 Member 以别的方式拿到了这些
> 名字，宿主的工具路由也只会回 `unknown tool "<name>"`（typed refusal），没有执行路径。见
> §4 的对照与证据。

---

## 1. 两个 preset、它们基于谁、删了什么

| preset id | 基于宿主 preset | 被删的 row（reason code） | 为什么必须删 | 适合的成员角色 |
| --- | --- | --- | --- | --- |
| `team-standard`（`order: 60`，row id `preset-team-standard`） | `standard`（0.2.2-rc.5；23 个顶层 row） | `tool-subagent-control`（`SIDE_CHANNEL`）、`tool-subagent`（`SIDE_CHANNEL`）、`tool-subagent-fork`（`SIDE_CHANNEL`）、`workflow-ptc`（`PTC_UNSUPPORTED`）、`tool-workflow`（`SIDE_CHANNEL`）、`tool-plugin-manager`（`HOST_MUTATION`）、`tool-plugin-market`（`HOST_MUTATION`） | 见 §2 逐条：三行委派/子代理 + workflow 都是 TeamSession 中心**不记录**的旁路；plugin-manager/market 写的是**宿主安装**，不是 workspace；`workflow-ptc` 被产品裁决关闭 | implementer / reviewer / tester |
| `team-cordis`（`order: 61`，row id `preset-team-cordis`） | `cordis`（0.2.2-rc.5；含插件编写技能） | 上面的 7 行，**再加** `tool-cordis`（`HOST_INSPECTION_SIDE_CHANNEL`） | 同上；`tool-cordis` 把宿主 `cordisInspect` 服务直接注入 Member，读的是**宿主实时服务/事件/slot 状态**，本插件没有任何 lane 审批、拒绝或记录这类调用——它不是「危险」，而是**未被中心治理的宿主可见性旁路** | plugin-author / composition-reviewer |

`delegation` 这个 `cordis:group` 组在 base 里的子行**全部**属于被删集合，因此整组一起消失；
不会留下一个「空 mount」的组 row。

### 1.1 明确保留、且是成员真正干活的工具面

`persona`、`agent-instructions`、`time-context`、`tool-bash`、`tool-pwsh`、`tool-fs`（read/write/edit）、
`tool-fs-search`（glob/grep）、`tool-jobs`、`tool-schedule`、`skill-filesystem`、`tool-skill`、
`command-goal` + `tool-goal`、`plan-mode`、`compaction-basic` + `command-compact`、
`tool-result-pruner`、`tool-ask-user`、`tool-todo`、`tool-web`、`present`；`tool-office` 只在
`team-standard`（`cordis` base 不含它）。这些 row 的 plugin 都在宿主 web-app bundle 的依赖里
（正控见 §4）。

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

---

## 3. 单一事实源与生成 / 防漂移

| 层 | 文件 | 作用 |
| --- | --- | --- |
| 规则（唯一） | `packages/runtime/src/plugin/vnext/team-preset-tools.mjs` | `UNSUPPORTED_TOOL_ROWS`（8 条：row id、reason、为什么）、`RETAINED_ROWS`、`TEAM_PRESET_SPECS`（两个 preset 的 id/order/base/角色）、Team persona 前缀与后缀 |
| 宿主 base pin | `packages/runtime/src/plugin/vnext/team-preset-bases.json` | 0.2.2-rc.5 的 `standard` / `cordis` preset row 逐字节快照 + sha256；由 `node scripts/team-preset-bases.mjs --extract [hostTree]` 提取，`--verify` 复核 |
| 生成器 | `scripts/gen-team-presets.mjs` | 把规则 + pin 组合成 `cordis.patch.yml` 生成块（`GENERATED …` 标记之间，两个 `@deepseek-ai/dsh-agent-preset` row）；`--check` 在 `build:composition` 里失败于任何手改或 pin/规则漂移 |
| 断言 | `tests/world-factory/team-presets.test.mjs` | 规则封闭性、派生等同、漂移、负控/正控、pin、typed refusal（见 §4） |

派生方式：`deriveTeamPresetRow(base, spec)` 递归收集 base 的 row id，删掉规则里的 row id；一个
`cordis:group` 的子行若全被删则整组删；`persona` 是唯一被**修改**的 row——base 的前缀逐字节保留，
外面包 Team 前缀 + 后缀。两个 preset 都从同一规则派生，所以不可能出现「一个 preset 删了、另一个忘了」。

生成块在 `cordis.patch.yml` 里有明确注释：`base`、被删 row 列表、每条 reason、以及 `order` 60/61。
它插在既有 `- insert:` 列表里，**不替换**宿主默认 preset 行。

---

## 4. 怎么证明（测什么，在哪看）

证据目录：`dev/agent-workflow/evidence/r133-presets/`。

1. **规则 / 派生 / 漂移**（`R133-RULE`、`R133-DERIVATION`、`R133-DRIFT`）：shipped row 与「pin + 规则」
   派生结果 deep-equal；生成块与生成器输出逐字节相同；手改生成块 = 红。
2. **负控（removed 必须不在）**：`R133-SURFACE` 断言两个 shipped preset 都不含任何被删 row id / 工具名，
   且 `delegation` 组整体消失；`R133-SURFACE-CONTROL` 断言 **pin 的宿主 base 里确实有**这些 row——删除有源，
   不是对着空气写规则。
3. **正控（留下的必须可用）**：`R133-SURFACE-POSITIVE` 断言每个保留 row 的 `name` 都是宿主 web-app
   bundle 的依赖（即 install 真的提供这个 plugin）。
4. **typed refusal**：`R133-TYPED-REFUSAL` 对 `subagent` / `subagent_fork` / `workflow` / `plugin_add` /
   `cordis_inspect_query` 断言宿主返回 `unknown tool "<name>"`——名字即便送到路由也没有执行路径。
5. **live Member 目录**（boot，逐 preset）：`tests/world-factory/drivers/r133-presets/run-boot.mjs` 用
   rc.5 宿主 + 本仓 shipped row，分别以 `team-standard`、`team-cordis` 和**宿主原生 `standard` 负控**启动；
   记录 Member 收到的真实 `tools` 数组、persona 命中、以及对 `subagent` 的 typed refusal。
   负控预期：`subagent` 等名字**在** Member 目录里（证明这份对照不是空转）。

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
能写插件 / 读 composition，但没有 `tool-cordis` 的宿主检查面，也没有任何委派旁路。

相关文档：[`TRIAL-GUIDE.md`](TRIAL-GUIDE.md)（试用手册）、[`BLUEPRINT-VERSIONS.md`](BLUEPRINT-VERSIONS.md)
（蓝图版本）。
