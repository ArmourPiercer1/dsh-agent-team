# DSH 版本核对

Team 和 Session Guard 在 Linux x64 上使用 DSH 0.3.0-rc.1。Team 需要宿主公开导出的 `McpClientHost`，由[会话装配](../../packages/runtime/src/composition/mcp.ts)为各个成员分别管理外部工具。使用宿主共享连接会改变同名工具的归属和释放时点。

| 与宿主同版的 `@deepseek-ai/dsh-mcp-client` | 根入口 `McpClientHost` | 原型方法 `mount` |
| --- | --- | --- |
| 0.2.0-rc.2 | 未导出 | 不可用 |
| 0.2.2-rc.5 | 未导出 | 不可用 |
| 0.3.0-rc.1 | 构造函数 | 函数 |

2026-12-21 按[固定版本](../../tests/paths.mjs)逐一核对上游发布点和 npm 实物。两个旧版都有会话视图扩展入口，缺少完整 Team 所需的上述接口。未对旧版作普通受限会话支持承诺。升级时使用独立的空环境，见[安装说明](../INSTALL.md)。

## 无界面 profile

DSH 0.3.0-rc.1 的 `headless` profile 不提供 `workspaceRegistry`、`webServer` 或 `deviceHub`。Team 的包补丁只为该 profile 激活一个补充的 `@deepseek-ai/dsh-workspace` 行，其他 profile 保持该行禁用；Team 预设仍拥有自己的隔离技能服务和 `skill` 工具。宿主全局 `skill` 工具只在 Team 预设作用域确实拥有并遮蔽它、且不会向成员泄漏全局技能条目时共存，否则继续按 `SKILL_HOST_UNSUPPORTED` 拒绝。一次性 `dsh headless` 运行器仍不能接管已记录团队预设的会话；普通无界面会话则获得仅在无 Web 的 headless profile 中注册的 `team_owner` 工具，以与 Web 所有者相同的权限登记工作区、创建和管理团队并向 Leader 或成员投递消息、等待回复。该工具不向 Team 成员、Web 或 SDK profile 暴露。Team 的 `wait_agent` 在成员作用域遮蔽宿主同名工具，登记后仍核对有效定义。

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
