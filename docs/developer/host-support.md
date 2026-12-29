# DSH 版本核对

Team 和 Session Guard 在 Linux x64 上使用 DSH 0.3.0-rc.1。Team 需要宿主公开导出的 `McpClientHost`，由[会话装配](../../packages/runtime/src/composition/mcp.ts)为各个成员分别管理外部工具。使用宿主共享连接会改变同名工具的归属和释放时点。

| 与宿主同版的 `@deepseek-ai/dsh-mcp-client` | 根入口 `McpClientHost` | 原型方法 `mount` |
| --- | --- | --- |
| 0.2.0-rc.2 | 未导出 | 不可用 |
| 0.2.2-rc.5 | 未导出 | 不可用 |
| 0.3.0-rc.1 | 构造函数 | 函数 |

2026-12-21 按[固定版本](../../tests/paths.mjs)逐一核对上游发布点和 npm 实物。两个旧版都有会话视图扩展入口，缺少完整 Team 所需的上述接口。未对旧版作普通受限会话支持承诺。升级时使用独立的空环境，见[安装说明](../INSTALL.md)。

## 无界面 profile

DSH 0.3.0-rc.1 的 `headless` profile 不提供 `workspaceRegistry`、`webServer` 或 `deviceHub`。Team 的包补丁只为该 profile 激活一个补充的 `@deepseek-ai/dsh-workspace` 行，其他 profile 保持该行禁用；Team 预设仍拥有自己的隔离技能服务和 `skill` 工具。宿主全局 `skill` 工具只在 Team 预设作用域确实拥有并遮蔽它、且不会向成员泄漏全局技能条目时共存，否则继续按 `SKILL_HOST_UNSUPPORTED` 拒绝。一次性 `dsh headless` 运行器仍不能接管已记录团队预设的会话，本版不提供无界面建团入口。

## 模型上下文与长任务成员

Team 成员的模型请求由宿主 DSH 发出；上下文容量与自动压缩由宿主的模型适配器和 compaction 策略决定，Team 不修改宿主容量，也不为没有声明 `contextWindow` 的 provider/model 猜测上限。要让长任务触发自动压缩，先在宿主 provider 配置中声明正确的模型容量与输出上限。`modelPreference` 只选择路由，不改变该容量。

如果成员最终仍以 provider 的上下文超限错误结束（例如 `400` / `maximum context length`），Team 会把该成员当时处于 `RUNNING` 的工作以 `{ failed: true, code: "CONTEXT_WINDOW_EXCEEDED", message }` 结算为 `SETTLED`，并向 Leader 的邮箱发送包含 work ID 的停止通知。Leader 应归档这个已经耗尽上下文的成员，再创建替代成员继续任务；Team 不自动清空或迁移旧会话历史，也不自动创建替代成员。Leader 自身会话的模型上下文错误不在成员工作结算范围内；当前服务仍只提供成员工作结算，不提供预先的模型上下文预算显示。

## 复验导出

下面的命令只在临时目录安装三份公开包，不启动 DSH。分别核对 npm 包版本和实际根导出。当前版本还需在真实宿主上运行[成员之间的工具隔离测试](../../tests/v040/team/external.test.mjs)。

```sh
set -eu
root=$(mktemp -d)
for version in 0.2.0-rc.2 0.2.2-rc.5 0.3.0-rc.1
do
  mkdir "$root/$version"
  (
    cd "$root/$version"
    printf '%s\n' '{"private":true}' > package.json
    npm install --ignore-scripts --no-save --no-fund --no-audit "@deepseek-ai/dsh-mcp-client@$version"
    node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import * as api from '@deepseek-ai/dsh-mcp-client'
const file = 'node_modules/@deepseek-ai/dsh-mcp-client/package.json'
console.log(JSON.parse(readFileSync(file, 'utf8')).version,
  typeof api.McpClientHost, typeof api.McpClientHost?.prototype?.mount)
JS
  )
done
```

成功时前两个版本分别输出两个 `undefined`，最后一个版本输出两个 `function`。下载失败只能说明环境尚未准备好。
