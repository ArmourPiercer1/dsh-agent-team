# #914 按成员控制 Web 工具

2026-12-16 从 v0.3.4（f31740987）创建 codex/issue-914-web，独立工作树 web914/dsh-agent-team。
本轮只在本地验证。候选代码 9de9241ee，WSL Linux x64，Node 24.22.3，pnpm 11.7。
DSH 0.3.0-rc.1 的只读测试树为 bb6cdc38265d7e445b9ae6e18ff025cc918a9b87，验证后 git status 为空。

## 回归和独立审查

- 修复前，在 Web 尚未就绪时，创建校验拒绝已注册名称。允许联网的搜索被判为 ADMISSION_TOOL_UNBOUND。
  仅补齐网络判定后，允许搜索的成员仍调用了宿主提供方。路由修复后，同一测试由成员提供方返回内容。
- 覆盖 Leader 与成员使用不同预置、未知名称、提供方反复切换、同名重新注册和释放限制。
  覆盖四种搜索与抓取组合。计划模式只验证禁表能识别动态名称，未开放新能力。
- 独立审查复现缺少 Web 服务和缺少挂载模块时各有一次宿主搜索，以及冷启动下的可见性误判。
  修复后复审通过。冷启动和已就绪两组中，缺失配置时两个工具均不可见，宿主调用数为零，普通读取仍可用。
  动态 MCP 仍服从原网络策略。Team 预置的子代理移除规则未改。
- 旧版 N5 负控首次因额外守卫改变错误类型而失败。将新增守卫限定在有动态注册表的宿主后，
  旧版恢复原有的 unknown tool，rc.1 的同名后注册仍被拦截，复审通过。

## 验收

- `node scripts/candidate-acceptance-gate.mjs --hosts rc31` 退出 0。
  4 组各启动 2 次且一致，31/31 判据通过。隔离目录的判定记录在
  `dev/agent-workflow/evidence/candidate-acceptance-gate/2026-12-16T12-47-51-353Z/verdict.json`。
  长时验收和本地 CI 使用测试进程内的单调时钟校正 WSL 墙钟跳变。
- `node scripts/ci-local.mjs --base f31740987` 退出 0，6 步通过，覆盖范围已判定。
  Vitest 455 文件、5084 用例通过。Node 228 通过、6 跳过。构建、类型检查、文档检查和临时标记检查通过。
- rc.1 上执行下列定向测试。Node 两组分别 90 通过、1 跳过和 5 通过。
  跳过的是该测试环境未授权的 Bash 正向用例。Vitest 7 文件共 139 通过。
  旧版测试使用另一个含 rc.2 与 rc.5 的隔离目录，避免把针对 rc.5 编写的断言套在 rc.1 上。

```bash
export TEAM_TEST_HOST=rc31
node --test packages/runtime/test/{tool-deny-*,vnext-b-probe-ladder,vnext-fs-slice,vnext-realm-lane}.test.mjs
node --test --test-name-pattern='web_search uses|^ADM-(32|33|14|13) ' packages/runtime/test/vnext-admission.test.mjs
pnpm exec vitest run packages/tools/test/{t2-tool-selector-deny,rc2-team-deny-least-privilege,issue2-builtin-deny-focused}.test.ts \
  packages/runtime/test/{issue823-tool-deny,p8s4b-mcp-facet,multi-mcp-wiring,u6-mcp-017-regression}.test.ts
```

## 网络与边界

使用本地 HTTP 端点和合成凭证，实测发货传输层加载 rc.1 的公开抓取提供方和插件自己的 Exa 依赖。
收到一次 GET /doc 和一次 POST /search。页面正文与搜索结果标题校验通过。未使用公网或真实搜索凭证。
旧 PD30 的十项传输测试在其原定宿主上通过。强制其在 rc.1 下混跑时有三项失败，
旧测试加载器把插件自带的 Exa 依赖也交给了宿主解析，rc.1 宿主树不含该包。独立传输测试按发货依赖解析。
运行代码如下，入口为仓库根的 Node ESM。

```js
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import {pathToFileURL} from 'node:url'
import {resolveSelectedHostModule} from './tests/next-host/host-select.mjs'
import {loadTransports} from './packages/runtime/dist/packages/runtime/src/plugin/live/a5sf-web-transport.mjs'
const calls=[]
const server = createServer((req,res)=>{
 calls.push(req.method+' '+req.url)
 if (req.url==='/search') {
  res.writeHead(200,{'content-type':'application/json'})
  res.end(JSON.stringify({results:[{url:'https://example.org/',title:'Result',highlights:['Local result']}]}))
 } else {
  res.writeHead(200,{'content-type':'text/plain'})
  res.end('Local fetch')
 }
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const url='http://127.0.0.1:'+server.address().port
try{
 const {fetchProvider,searchProvider,searchReason}=await loadTransports({
   fetchModule:pathToFileURL(resolveSelectedHostModule('@deepseek-ai/dsh-web-fetch-http',process.cwd(),'rc31')).href,
   search:{apiKey:'synthetic',baseURL:url}, testEndpoints:[url]
 })
 assert.equal(searchReason,null)
 const f=await fetchProvider.fetch({url:url+'/doc'})
 assert.ok(JSON.stringify(f).includes('Local fetch'))
 const s=await searchProvider.search({query:'offline',maxResults:1})
 assert.equal(s.sources[0].title,'Result')
 assert.deepEqual(calls,['GET /doc','POST /search'])
 console.log('PASS rc31 fetch and package dependency Exa via loopback',calls)
}finally{server.close()}
```

## 其他检查

- 默认 `pnpm ci:local` 以 origin/master 为参照，7 步零失败，覆盖范围未判定，退出 2。
  上述按 v0.3.4 复跑的结果只覆盖本次改动。
- `node scripts/verify-zero-core.mjs --selftest` 21/21 通过。
  九包扫描在 v0.3.4 和候选上均只报告 shellTasks 缺少登记。
- `node scripts/check-install-manifest.mjs` 两版均报告 12 项，去除行号后内容相同，锁文件通过。
  以上两项遗留失败均未豁免。未推送或打标签，未更改 Issue 自动监控。

## v0.3.5 试用交付

2026-12-16 用户授权推送修复、创建 PR 并在 CI 通过后打标签。
从 dd4856028 推送 codex/issue-914-web，创建 [PR #915](https://github.com/ArmourPiercer1/dsh-agent-team/pull/915)。
安装清单和指南同步至 0.3.5。候选提交与 CI 判据以 PR 上按提交记录的验收结果为准。
试用版回滚可安装 v0.3.4。Issue 监控保持暂停。
