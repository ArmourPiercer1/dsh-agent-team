# v0.4.0 规划前的基线验证

2026-12-18 · [审查入口](../../../../docs/plans/active/v0.4.0-health/README.md) · [原始问题 #918](https://github.com/ArmourPiercer1/dsh-agent-team/issues/918) · [合并 PR #917](https://github.com/ArmourPiercer1/dsh-agent-team/pull/917)

## 从干净检出复查

原始五份 #918 报告在已查路径、Git 历史与 issue 评论中均未取得。此目录保留替代性观察，不还原缺失报告。下方三代宿主结果依赖旧的本地检出和安装，不具备同一环境重放条件，不能作为已证实缺陷、产品支持或 R0 的前提。以下脚本在独立 Linux 检出运行，不需要复制那个世界或安装 DSH。

检出本 PR，保留 v0.3.6 的 Git 对象，在仓库根用 Node 24.22.3 和 pnpm 11.7.0 安装锁定依赖。若浅克隆缺对象，先取回 v0.3.6 的历史。验证阶段不需要真实会话、账号、网络服务或模型。请勿在已改变产品源码的检出运行旧版函数样例。

```bash
pnpm install --frozen-lockfile
evidence=dev/agent-workflow/evidence/v040-review-20261218
node "$evidence/verify-plan.mjs"
node "$evidence/baseline.mjs"
node "$evidence/observations.mjs"
```

| 入口 | 输入与生成方式 | 本轮独立副本的预期输出摘要 |
| --- | --- | --- |
| [verify-plan](verify-plan.mjs) | 读取范围、台账、实验、节点与[写入路径](../../../../docs/plans/active/v0.4.0-health/ownership.json)，验证真实选线程序及反例 | 264 条裁决、23 项任务、A–I 九项实验、38 个节点。检查无主、未排序的写入路径、遗漏双装、环和不可达项。这里只核对声明与选线逻辑，实际文件差异、移交回执和验收在 R1.1 接入 |
| [baseline](baseline.mjs) | 由 Git 读取 v0.3.6 的跟踪文件，用 TypeScript 6.0.3 解析 | 586 个文件、214082 行。跨目录值引用 268、类型引用 326。三个多文件循环分别含 4、8、2 个文件。脚本打印具体文件和前五个中心的统计 |
| [observations](observations.mjs) | 使用同版随包 JS。代码内构造主体 m、许可范围、打开和关闭标记、缺省工具、进程预检错误、越界工作目录和提前退出。只调用守卫和测试替身 | 见下表。脚本断言描述的是旧实现的可见结果，包括其缺陷，不能用作修复后的正向验收 |

原定向环境需要 `tests/paths.mjs` 声明的相应只读宿主、锁定依赖和原生构建产物。未提供其世界副本与原始日志，不凭摘要宣称已重放。R0.1 从空的测试目录生成独立样例，保留输入清单、生成命令、宿主版本、产物摘要和脱敏逐项结果。真实闭环分别由 A–I 验证。

## 首轮环境与版本

从 master `6280d6762b8ba4d96e1cb57d7e0bc3cf73e0589f` 建立 `codex/v040-system-review`，使用独立工作树 health04。原工作区有一份已修改的 PTY 计划，未用于审查结论。GitHub 仅查询 Issue 和更正评论。本轮未操作稳定实例、宿主源码、远端分支或标签。

Linux 复测使用既有隔离世界 `tests/homes/approval-wait-1218/ship`，Node 24.22.3、TypeScript 6.0.3。该镜像提交 `3cc6809f8` 与 v0.3.6 的 Git 树均为 `18e85ad7e017d41dabe7bbec2663c18ca5c77f89`。该目录已有历史测试证据变化，查验 packages、scripts、docs、tests/paths.mjs 与根清单未见工作区差异。下列八个 JS 文件分别对比了镜像文件与主线 Git blob 的 SHA-256，全相同。宿主测试前后只读核对，无本轮宿主源码改动。

```text
packages/runtime/dist/packages/runtime/
src/plugin/host.js                 8ba714b21b6d
team-services/src/fs.js            41509d0367fa
team-services/src/subprocess.js    da8271d7237a
team-services/src/web.js           dc97c7ad2243
team-services/src/shell-task-hub.js 061a51f42e49
team-services/src/shell-task.js    e4ca22a475d9
team-services/src/terminal-pty.js  994239847ff5
lifecycle/admission-state.js       30df1484c41c
```

## 三代宿主的定向回归（仅历史环境观测）

| 选择 | 真实宿主版本和提交 | 通过 | 失败 |
| --- | --- | --- | --- |
| legacy | 0.2.0-rc.2 · 639ed01539 | 183 | 0 |
| next | 0.2.2-rc.5 · 9c2670d3bc | 179 | 4 |
| rc31 | 0.3.0-rc.1 · bb6cdc3826 | 179 | 4 |

在具备相应只读宿主和依赖的隔离检出中运行。这里是使用宿主模块的定向测试，不是完整 DSH 安装验收。未向远端模型、Web 服务发请求，未执行全量 CI。

```bash
files=(
  packages/runtime/test/{shell-task,shell-task-hub,pty-per-tool-lane,pty-launch}.test.ts
  packages/runtime/test/{i871-work-liveness,a5sf-pd20-admission-close,a5sf-approval-takeover}.test.ts
  packages/runtime/test/{a3p3-revoke-reveal-semantics,t12a-b3-external-deny}.test.ts
  packages/domain/test/blueprint-v6-sandbox.test.ts
)
for h in legacy next rc31
do
  TEAM_TEST_HOST="$h" node_modules/.bin/vitest run --no-cache --maxWorkers=2 "${files[@]}"
done
```

1. `pty-launch.test.ts:45,60` 取不到 agents，测试在 register 和 enter 之前失败。新两代的 AgentRegistry 需要 sessionProjections，rc.1 的 SessionProjection 还需要 sessionData。独立内存探针按依赖顺序添加公开插件，rc.1 先加载 `@deepseek-ai/dsh-session-data-persisted`，新两代再加载 `@deepseek-ai/dsh-session-projection`，三代最后加载 AgentRegistry。结合发货的 `startTerminalOnCreation`，三次均只命中真正的 owner 一次，启动抛错后三次均拒绝激活。原套件未改动，失败仍应修复。
2. `t12a-b3-external-deny.test.ts:138,145` 在 `observeAssembly` 找不到旧事件后读变量失败。分别通过宿主公开包导入 `installModelSelection`，提供只记录事件名称的上下文。旧版接受两个参数，注册 `system-prompt/assemble`、`agent/request`、`agent/pre-step`。新两代只接收上下文，只注册 `agent/pre-step`。新两代 `AgentModel.current()` 先读已记录的选择，再看创建选项，`select()` 会记录选择。需在真实请求边界验证插件覆盖和拒绝是否落实。不能仅修正监听器测试。

## 已发货文件的边界探针

以下记录以独立副本的函数级复查为准。首轮配置校验只在既有世界执行过。Web 没有传输，子进程没有启动器，没有执行实际命令。早退样例把清理已确认和未确认分开。首轮片段没有返回清理确认值，不能据此证明任务已失败。

| 场景 | 可复查观察 |
| --- | --- |
| 准入打开、关闭、重新打开 | 打开与重新打开均通过。关闭时 FS 抛 LIFECYCLE_ADMISSION_CLOSED，子进程与 Web 的直接检查通过 |
| 记录的 toolName 缺省、bash、team_shell_ask | 送达 registry 的名称分别为 bash、bash、team_shell_ask |
| 早退，未确认清理 | 仍为 running，记录 terminal cleanup unconfirmed |
| 早退，确认清理 | 状态 failed，输出仍含内部包装标记 |
| 未授权的工作目录 | 消费替身被调用 1 次，启动 0 次，返回 SHELL_TASK_LOCATOR_UNBOUND |
| 进程预检抛错 | 消费 0 次，启动 0 次，返回 SHELL_TASK_APPROVAL_FAILED。尚需真实进程回执与授权库验证 |
| 合法配置、错拼字段、非法 bootPhase（首轮环境观测） | 分别通过、保留错拼键、拒绝。未在本次独立副本确认，留 R5.1 复核 |

## 结构统计方法

固定上述提交。对 `git ls-files` 中 packages 下的 ts、tsx、mjs 用 TypeScript 6.0.3 的 createSourceFile 建树，排除 dist、test、__tests__、tests、e2e、harness、testkit、legacy、fixtures、composition-shim 目录及带 .test.、.spec.、.config.、.d. 的文件。行数含注释，去尾空白。函数取有函数体节点 getStart 至 end 所在行，首尾均计入，嵌套函数不相加。此口径不等同于所有发货字节。

- 共 586 个文件、214,082 行，runtime 占 150,068 行。超过 1,000 行的文件 40 个，超过 2,000 行的 13 个。超过 500 行的函数 27 个，超过 1,000 行的 11 个。
- 扫描 import 声明、带来源的 export、字符串字面量动态导入。按相对路径解析，.js 同时查 .ts 和 .tsx。排除无源码目标的 12 个样式表。按每处声明计 594 条跨目录边，其中值边 268 条，显式仅类型边 326 条。未计无法静态识别的运行期字符串、宿主服务关系与依赖注入。
- 去掉显式仅类型导入和导出后，在文件图按强连通分量查多节点循环。动作、生命周期、控制 8 个文件，蓝图解析 4 个，存储 2 个。聚合到顶层包时还出现 runtime 与 tools 双向。第一类问题要处理真实代码引用，第二类要处理职责归属。
- 执行 `git log -n 300 --no-merges --name-only --format=@@%h 6280d6762 -- packages`。每次提交与上述源码集合取交集。207 次非空，其中涉及五个最大文件的 75 次，至少涉及两个的 27 次。合并策略与提交颗粒影响这项观察，不能据此推断全部历史的故障率。

## 工程与文档检查

| 检查 | 结果与边界 |
| --- | --- |
| `node scripts/current-authority.mjs status` | 摘要可验证，快照 as20261109r1，采集日 2026-11-10。`git rev-list --count cb2e41483af..6280d6762` 得 744 |
| `node scripts/check-install-manifest.mjs` | Linux 488 次访问报 12 项，锁文件检查通过。根清单直接依赖缺 1 项，动态导入 6 项、URL 构造 5 项需辨别。不能等同于 12 个安装故障 |
| `node scripts/check-artifacts-committed.mjs` | 独立 LF 树 2,023 个文件、44 个放置项相同。主检出存在 CRLF 源文件与 LF 产物的字节差异。独立重建脚本尝试创建临时工作树时受权限限制，未完成重建验证 |
| `node scripts/check-temporary-markers.mjs` | 独立树通过。主目录因本地 PTY 计划内容不同出现 7 处差异，不计为发布问题 |
| `node scripts/verify-design-anchors.mjs` | 25 份文件、7,928 处引用。Windows LF 独立树报 22 错 1,870 警告，Linux 带测试宿主镜像报 8 错 926 警告。两边扫描目录、路径实现均有差异，未分离全部原因。命中越界须先核对引用解析，不能直接认定每条都是文档错误 |
| `node scripts/verify-doc-budgets.mjs` | 两环境根 AGENTS.md 均为 4,106 / 3,900。应拆短入口，不提高预算 |

## DSH 0.3.0-rc.1 的公开接入依据

按测试宿主相对路径记录只读观察。实现时仅用包公开导出，禁止直接导入下列内部文件。

- `packages/preset/agent-preset-registry/README.md:56-62` 和 `src/index.ts:147-162,288-315` 说明预设修订可共享且会保留。提供者和消费者须处于同一个隔离组。`agentPresets.serviceFor` 用来查已保留的组成，不会改变默认查找。
- `packages/core/agent/src/index.ts:209-215,632` 说明创建通知先于释放排队工作。创建失败会触发清理。预设选择还可能重组已有 Agent，不能只在创建时做一次授权。
- `packages/fs/tool-fs/src/index.ts:27` 依赖 fs，`packages/fs/tool-fs-search/src/index.ts:75` 依赖 subprocess，`packages/shell/tool-bash-persistent/src/index.ts:445` 依赖 terminals，`packages/web/tool-web/src/index.ts:28` 依赖 web 和 agents。服务依赖是可行性依据，无法单独证明没有旁路。
- `packages/interaction/tool-ask-user/src/index.ts:18-35` 的模式默认 legacy。`packages/interaction/user-questions/src/index.ts:163-194` 与该包 README 的回答规则限定了可继续提问。普通审批不会自动转为可继续提问。恢复回复可以开启新一轮，不能复活已结束的调用。
