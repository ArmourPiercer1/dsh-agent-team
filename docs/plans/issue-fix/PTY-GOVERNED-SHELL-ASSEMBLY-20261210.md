# PTY 控制链：受管 shell 没走到成员自己的终端（2026-12-10）

## 1. 症状

模型调用 `bash` 时得到：

```
Error: no PTY backend registered for "a5sf-governed-shell"
```

证据：`dev/agent-workflow/evidence/candidate-acceptance-gate/2026-11-24T17-17-46-158Z/{legacy,next}/d4/runs/boot0{1,2}/run-record.json:638`、`results.json:516/:1178`。

关键点：**一个进程都没有起来**。错误发生在受管 spawn 之前，也发生在任何校验器之前——不是"终端被拒绝"，而是"根本没找到那个终端面"。

## 2. 根因

成员侧的受管 PTY 面**是装好的**：`packages/runtime/team-services/src/install.ts:608-660` 在 `ptyTerminalSpec` 存在时把 `createGovernedPtyTerminalFace` 挂到成员的隔离作用域上，那里 `ctx.terminals` 就是成员自己的受管 PTY。`packages/runtime/src/plugin/host.ts:2481`（`nativeBashPty: true`）与 `a5sf-governed-realm.mjs:490-503` 负责把 `mode: 'pty'` 填进去。

断在**谁去用那个面**。模型看到的 `bash` 是预设行提供的宿主模块（`cordis.patch.yml:378-382`，`config.backendType: a5sf-governed-shell`），它挂在 **agent 作用域**，那里的 `terminals` 解析到部署的基础终端服务（本部署里它没有任何后端）。所以报的是"没有这个后端"。

**产品侧本来有正确路径**：`packages/runtime/src/plugin/vnext/agent-bindings.mjs:1806-1851`（SHAPE A）在行**没有**声明原生模块集合时，会从当前生效预设自己的行推导出模块集，并挂进成员的隔离作用域——那时 `ctx.terminals` 就是受管面。这条路径没被走进，因为 `a5sfNativeToolModules` 是**显式优先**的：一旦行里写了这个列表，SHAPE A 就不武装（`:1843-1851`、`:2008-2010`），而 D4 世界只写了一个元素：

```js
a5sfNativeToolModules: [HOST_TOOL_FS]
```

于是成员的隔离作用域里只注册了 `fs`，没有一个 fiber 认领 `bash`；调用落回预设的基础路径 → `NO_BACKEND`。

## 3. 为什么修在世界/装配这一侧，而不是产品代码里加推导

不是一个"懒得改产品"的选择，是两条都被堵住：

1. **语义**：显式列表替换推导，是这条 seam 已声明的语义（注释与代码同处一致）。在产品里把"显式列表"改成"显式列表 + 预设推导"会让一个已经写了精确清单的部署被追加它没要求的模块，属于行为变更，不是修复。
2. **能力**： shipped 预设同时带 `tool-bash` 与 `tool-bash-persistent`，两者都注册 `bash`。走 SHAPE A 的推导路径会撞上 `GOVERNED_NATIVE_MODULE_AMBIGUOUS`（`packages/runtime/src/plugin/vnext/realm-lane.mjs:527-760`）。所以"从预设行推导"这条现成 seam 对这一个行**本来就不够用**，不是补一行代码能解决的。

## 4. 修法

在受管 realm 的模块清单里点名宿主的持久化 `bash` 模块，配置沿用预设行同一取值：

```js
{
  url: HOST_TOOL_BASH_PERSISTENT,
  config: { backendType: 'a5sf-governed-shell' },
  expectedTools: ['bash'],
}
```

- 模块路径由 `HOST_TREE` 拼出并 `existsSync` 失败即停（与该文件既有的 `HOST_TOOL_FS` 完全同形），不写死绝对路径。
- `expectedTools: ['bash']` 让装配在"模型可见的 `bash` 定义没有被接管"时**关门**（`A5SF_EXPECTED_TOOLS_UNSHADOWED`），不留静默回落。
- 两处世界驱动同修：`probe-d4-routed-wake.mjs`（D4 验收世界）与 `run-real-model.mjs`（同一疏漏，同样会在自己的启动路径上撞到）。
- 三个拒绝保持原样、未改：`TERMINALS_LEGACY_PTY_REFUSED`、`A5SF_TERMINALS_LEGACY_PTY_REFUSED`、`A5SF_SUBPROCESS_UNCONFINED_REALM`。

**不改**：产品行为、权限模型、蓝图语法、原生模块列表的"显式优先"语义。没有新增公开 seam。

## 5. 验证

| 命令 | 结果 |
| --- | --- |
| `node --test packages/runtime/test/vnext-admission.test.mjs` | `tests 184 / pass 184 / fail 0` |
| `vitest run test/a5sf-service-install.test.ts` | `Tests 20 passed (20)` |
| `pnpm --filter @dsh-agent-team/runtime run typecheck` | `TSC_EXIT=0` |
| `node --test packages/runtime/test/vnext-b-probe-ladder.test.mjs` | `18 / 15 pass / 2 fail`（ADM-66、ADM-70，`ripgrep provider failure`） |
| `node --test packages/runtime/test/vnext-fs-slice.test.mjs` | `42 / 40 pass / 2 fail`（SLICE-28、SLICE-39，同上） |

后两条**预先存在且与本改动无关**：把改动 stash 回 pristine master 后，两组失败集合逐条相同；`@vscode/ripgrep` 可解析，剩余原因在受限子进程里 spawn `rg`。

## 6. 未验证 / 已知阻塞

**没有拿到活的验收证据。** D4 驱动在当前 HEAD 上根本跑不到启动：

1. `shippedLayer()` 用 `/!!js[ \t]+([^\n]+)/gu` 抽取 `!!js` 表达式，会被 `cordis.patch.yml:490` 注释里的字面 `!!js` 命中 → `SyntaxError: Unexpected end of input`；
2. 绕过后 `ReferenceError: ctx is not defined`（守卫行需要 `ctx`）；
3. 再绕过后 `Cannot find module '@deepseek-ai/dsh-agent-preset/package.json'`。

pristine 驱动在同一行（`probe-d4-routed-wake.mjs:296`）以同样方式崩溃，**不是本改动造成的**；引入点是更早的提交 `194da6d11`（2026-12-06）。`scripts/candidate-acceptance-gate.mjs:134,547` 调的正是这个驱动，所以**验收门在 HEAD 上独立地坏了**，与本修复无关，也不被本修复修好。

因此本修复的状态是：**装配形状与单元面已验证，活证据未取得**。`d4:ask-execute-process` 是否从 REFUTED 翻为 PROVEN，本 PR **不声称**。

## 7. 后续（不在本 PR）

- 修 D4 驱动在 HEAD 上的三处崩溃（`!!js` 抽取、`ctx` 作用域、preset `package.json` 解析）。这是活验收的前置条件。
- 跑一次 D4 双启动，确认 `no PTY backend registered` 消失、受管 spawn 真实发生。

## 证据边界

症状与错误文本来自既有验收证据文件与两次实测；根因链的每一环都有 `path:line` 锚点，锚点是定位线索，不是契约。第 5 节的结果行是本次实测输出；第 6 节的三处崩溃是在本 worktree 实测复现的。本文件**不**声称活体验收通过。
