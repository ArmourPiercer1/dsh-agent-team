# v0.3.4 试用验收 · 2026-12-16

从 v0.3.3（0c137660b）创建 codex/issues-909-911，工作树为 fix34/dsh-agent-team。
环境为 Linux x64，WSL wsl-dsh-dev，Node 24.22.3，pnpm 11.7。
宿主 0.3.0-rc.1 为 bb6cdc38265d7e445b9ae6e18ff025cc918a9b87。
旧版 0.2.0-rc.2 为 639ed015397290b3745d163aafe02ffee4aa3f84。

## 验证范围

- 5c310f7e1 上执行 `node scripts/candidate-acceptance-gate.mjs --hosts rc31`，退出 0。
  四组各启动两次且一致，31/31 通过。WSL 系统时间跳变，沿用 v0.3.3 的进程内单调时钟锚点。
  原始结果在隔离测试副本的 dev/agent-workflow/evidence/candidate-acceptance-gate/2026-12-16T09-37-40-486Z。
- 在 tests/homes 下使用独立 web profile，安装该提交的 npm pack 产物并启动 13199。
  Chrome 插件页显示已安装 dsh-agent-team 和新建团队入口，无同步失败提示，控制台错误为零。
  旧挂载测试传入配置对象时复现截图的 trim 异常，修复后同时支持字符串和同步引用。
- `pnpm typecheck` 退出 0。下列六组测试在 rc.1 上 203/203 通过，退出 0。
  主机日志、凭证和临时 profile 不提交。测试日志保存在测试副本 .artifacts/test34.log。
- #909 使用本地 HTTP 测试端点和合成凭证。缺失、宽权限、多行令牌均拒绝。未连接实际评分服务。
- #910 首审发现别名指向禁区仍可读。补测先红后绿，解析异常也拒绝。
  在真实 rc.1 的 LocalFileSystem 和插件发货包上另行执行 .artifacts/spill34.mjs，
  通过准入、调用守卫和 streamText 读回 7,349,408 字节，替换后拒绝，退出 0。
  未给常驻终端增加读取权限。模型可见的分页和截断仍由宿主 read 决定。
- #911 普通 Leader 调用通过。用带非 JSON 元数据的写入返回值复现了结果失真，
  收窄成功回执后通过。没有原报告运行时的对象快照，无法确认当时引发异常的字段。

```bash
TEAM_TEST_HOST=rc31 pnpm exec vitest run \
  packages/client/test/client-plugin-mount.test.ts packages/tools/test/p6t6-actions.test.ts \
  packages/runtime/test/{team-spill-local,mcp-supply-config,multi-mcp-wiring,u6-mcp-017-regression}.test.ts
```

## 交付

按用户授权推送同名工作分支，向 master 发起草稿审查。最终提交、审查与 CI 结果以 PR 的结算评论为准。
通过后推送带注释的 v0.3.4 标签，不合入 master 或 stable。试用回滚可重新安装 v0.3.3。
