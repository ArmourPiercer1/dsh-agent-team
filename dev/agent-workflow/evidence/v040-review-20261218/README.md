# v0.4.0 规划前的基线验证

2026-12-18 · [审查入口](../../../../docs/plans/active/v0.4.0-health/README.md) · [原始问题 #918](https://github.com/ArmourPiercer1/dsh-agent-team/issues/918) · [合并 PR #917](https://github.com/ArmourPiercer1/dsh-agent-team/pull/917)

## 范围与版本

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

## 三代宿主的定向回归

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

工作目录为根下 `packages/runtime/dist/packages/runtime`，用 `node --input-type=module` 运行以下片段。路径只参与判定。Web 没有 transport，子进程没有启动器。临时终端与持久消费使用测试替身，使用发货实现的 `resolveAskClassOnCompiledLane`。下面记录关键观察值，未声称端到端复现。

| 场景 | 观察 |
| --- | --- |
| 准入打开、关闭、重新打开 | 打开与重新打开均通过。关闭时 FS 抛 LIFECYCLE_ADMISSION_CLOSED，子进程与 Web 的直接检查通过 |
| 记录的 toolName 缺省、bash、team_shell_ask | 送达 registry 的名称分别为 bash、bash、team_shell_ask |
| 合法配置、加拼写错误、非法 bootPhase | 合法通过，拼错的字段原样返回，非法 bootPhase 拒绝 |
| 早退回显 | 模拟终端退出，状态 failed，输出仍含内部包装标记 |
| 未授权的工作目录 | 消费替身被调用 1 次，启动 0 次，返回 SHELL_TASK_LOCATOR_UNBOUND |
| 进程预检抛错 | 消费 0 次，启动 0 次。另须使用真实的进程回执和授权库验证 |

```js
import {markMemberAdmissionClosed,clearMemberAdmissionClosed} from './lifecycle/admission-state.js'
import {createMemberFsGuard} from './team-services/src/fs.js'
import {createMemberSubprocessGuard} from './team-services/src/subprocess.js'
import {createWebNetworkGuard,WEB_FETCH_GUARD_METHOD} from './team-services/src/web.js'
import {createShellTaskHub} from './team-services/src/shell-task-hub.js'
const path=process.cwd(), rules={mode:"restricted",allow:[path],deny:[],ask:[]},policy={memberIdentity:"m",templateId:"worker",revision:"r",instanceGeneration:1,read:rules,write:rules,network:{access:'allow'}}
const checks=[['fs',createMemberFsGuard(policy),'readText',path],['process',createMemberSubprocessGuard(policy),'spawn',path],['web',createWebNetworkGuard(policy,{}),WEB_FETCH_GUARD_METHOD,'https://example.org/']]
for (const step of ['open','closed','reopened']){
 if(step==='closed')markMemberAdmissionClosed({childSessionId:'s',rootSessionId:'r',instanceId:'m'})
 if(step==='reopened')clearMemberAdmissionClosed('s')
 for(const [k,guard,op,f] of checks){
   try{await guard(op,f);console.log(step,k,'allowed')}catch(e){console.log(step,k,e.code,e.name,e.message.slice(0,124))}
 }
}
const hub=createShellTaskHub()
hub.attach({memberIdentity:'m',lane:policy,authority:{},registry:{run:async x=>x.controlScope}})
for(const toolName of [undefined,'bash','team_shell_ask'])console.log('hub',toolName,await hub.run({rootSessionId:'r',memberInstanceId:'m',correlation:'req',toolName:'bash',approvalScope:{actionName:'execute',operationFingerprint:'fp',...(toolName?{toolName}:{})}}))
try{
 const {validateTeamPluginConfig}=await import('./src/plugin/host.js')
 const cfg={bootPhase:'create',rootSessionId:'r',blueprintSource:'x',generation:1,seedMembers:[],staticModel:{provider:'p',model:'m'},deniedSelection:null,mcpServers:[],environmentFacts:[],externalPolicyFacts:{hard:{},capabilityExists:{}}}
 for(const patch of [{},{a5sfMemberPoliciezz:1},{bootPhase:'invalid'}])try{console.log('config',patch,validateTeamPluginConfig({...cfg,...patch}).a5sfMemberPoliciezz)}catch(e){console.log(e.code,e.message)}
}catch(e){console.log(e.message)}

import {resolveAskClassOnCompiledLane} from './member-io-policy/src/approval-takeover.js'
import {createShellTaskRegistry} from './team-services/src/shell-task.js'
import {setTimeout as pause} from 'node:timers/promises'
const root=process.cwd(), lane={memberIdentity:'m',toolBindingIdentity:'dsh.fs/bash',invocationId:'i',policyRevision:'r',read:{mode:'restricted',allow:[],ask:[root],deny:[]},write:{mode:'restricted',allow:[root],ask:[],deny:[]},network:{access:'deny'}}
for(const which of ['earlyExit','badWorkdir','processAskPrecheck']){
 let grants=0,spawns=0,echo=''
 const registry=createShellTaskRegistry({memberIdentity:'m',memberSessionId:'s',policyRevision:'r',owner:{},backendType:'test-shell',
  terminals:{
   ...(which==='processAskPrecheck'?{taskPolicy(){throw Object.assign(new Error('no process receipt'),{code:'PTY_PROCESS_RECEIPT_REFUSED'})}}:{}),
   async spawnTaskDomain(owner,req){spawns++; return {sessionId:'test',mode:'workspace-write',writeRoot:req.cwd}},
   startSend(owner,id,req){echo=req.text;return {done:Promise.resolve({sessionStatus:{kind:'exited',exitCode:1}}),cancel(){return true}}},
   read(){return {text:echo+'\nhello user\n',truncated:false}},
   async killTask(){return true},async kill(){return true},async signal(){return {delivered:true}},list(){return []}
  }, approve:async input=>resolveAskClassOnCompiledLane({...input,consumingToolName:'team_shell_ask'})
 })
 try{
 let res=await registry.run({toolName:'bash',payload:{command:'exit 1',...(which==='badWorkdir'?{workdir:'/other'}:{})},scope:{access:'read',locator:root},reason:'mock',lane,authority:async()=>{grants++;return {allowed:true,requestId:'req',decisionSequence:1}},controlScope:{rootSessionId:'r',targetInstanceId:'m',correlation:'c',actionName:'execute',toolName:'team_shell_ask'}})
 await pause(40)
 const view=res.ok?registry.read(res.taskId):{}
 console.log({which,grants,spawns,ok:res.ok,code:res.code,detail:res.detail,status:view.status,hasWrapper:/__DSH_TEAM_SHELL_TASK/.test(view.text),output:view.text?.slice(0,90)})
 }catch(e){console.log(which,e.message)}finally{await registry.disposeAll()}
}
```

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
