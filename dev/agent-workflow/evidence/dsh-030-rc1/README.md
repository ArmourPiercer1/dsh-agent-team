# DSH 0.3.0-rc.1 兼容验证 · 2026-12-14

基于插件 v0.3.2（b054d836e），独立工作树 rc31/dsh-agent-team，分支 codex/dsh-030-rc1。
本轮只做本地适配与打包。未向远端写入，未更改 stable、既有版本标签或宿主源码。

## 版本和验收

- [官方 RC](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1) 的提交为
  bb6cdc38265d7e445b9ae6e18ff025cc918a9b87。npm CLI 的 next 为 0.3.0-rc.1，latest 为 0.2.2-rc.5。
- Linux x64，WSL wsl-dsh-dev。初始构建使用 Node 24.21.0，最终测试和安装使用宿主支持的 Node 24.22.3。
  宿主原生资产验证通过，verify-zero-core 自测 21/21，实测 0 findings，两个宿主 git 状态均干净。
- 真实 rc31 的 app-boot 对实装包接受 0.2.0-rc.2、0.2.2-rc.5 和 0.3.0-rc.1，
  拒绝 0.2.3-alpha.3、0.3.0-rc.2 和 0.3.0。旧版真实 evaluator 回归 15/15。
- 产品和测试提交 28bf19b4d，真实宿主配脚本模型，D、D2、D3、D4 每组两次独立启动，
  分别 6、4、4、17 项通过。共 31/31，8 份有效记录，两次判定一致。之后只调整 grep 测试及文档。
  复跑命令见 docs/TEST_METHODS.md §13。旧宿主本轮未重跑全套启动验收。
- 本机 WSL 实时时钟每约 5 秒前后跳变约 161 秒，普通运行出现 401、提前超时和记录过期。
  本地整套验收及组合 node:test 运行用临时 NODE_OPTIONS 预加载 steady-wall.mjs，
  以启动时系统时间采样中位数为基准，按 hrtime 实际流逝计时。没有调整系统时钟、超时值或验收断言。
  安装与独立 Web 启动、grep Vitest 使用原有系统时钟。
- 组合测试 51 项通过，ADM-68 所在测试世界未声明 Bash 正向执行授权，原有 1 项跳过。
  D3 实际执行 Bash 并验证崩溃恢复。绑定宿主版本的 grep 套件 27/27；
  新版在部分搜索失败时保留匹配并报告目录权限错误。测试继续断言具体被拒路径。
- 用 rc31 CLI 在隔离 web profile 安装本地 tgz。三个预设 166 项依赖检查通过，
  dump-config 包含 dsh-agent-team/host，13199 启动并挂载 /team-remote，未认证请求返回 401，随后停止。
  本轮沿用随包预设，不承诺等同于新宿主原生预设的所有工具。未做浏览器交互或付费模型测试。
- Linux 干净导出的源码通过 docs:check。包含宿主 checkout 时引用扫描还会扫到两棵宿主树中的 4 条外部引用。
  Windows 文档锚点校验另有原有 22 个越界引用，涉及引用及目标行数未变。两份变更的设计文档单验无错误。
- 独立复核通过，复查实装清单、宿主解析、拒绝样例和各启动记录。没有执行 GitHub Actions。

## 本地留痕

WSL 验证目录 /home/user/dsh-rc31-test-1twJH1。验收摘要见该目录 .artifacts/rc.log，
SHA-256 为 e9849811e552f81f41a72903be8d6f9b94b603537f6ada2432cf24be26b1b235。
启动记录在 dev/agent-workflow/evidence/candidate-acceptance-gate/2026-12-14T02-04-22-556Z。
不提交含登录凭据的原始日志。已清理该验证目录 tests/homes 下本轮 4 个安装和 CLI 临时目录，
以及 8 个失败运行残留的 u5u5a5sfdev1-*-rc31 目录。未触碰稳定实例。

本地试用包 .artifacts/dsh-agent-team-0.3.2-dsh-0.3.0-rc.1.tgz，内部版本仍为 0.3.2。
SHA-256 为 8151c38ffbe8d10cc244c281cc37914ee0d3cda8596445dee5a2d10dcd9ba0a1。

## 2026-12-16 试用版

按用户指令从 95ee7464a 准备 v0.3.3，推送 codex/dsh-030-rc1 并以 master 为审查基线。
前述 0.3.2 包摘要仅用于 12 月 14 日适配验证。试用版以根清单 0.3.3 和带注释的同名标签为准。
公开支持范围为 DSH 0.2.0-rc.2、0.2.2-rc.5、0.3.0-rc.1。

### 原生工具与搜索专项回归

```bash
TEAM_TEST_HOST=rc31 node --test tests/world-factory/a5sf-native-route-c.test.mjs packages/runtime/test/vnext-b-probe-ladder.test.mjs
TEAM_TEST_HOST=rc31 pnpm exec vitest run packages/runtime/test/a5sf-bl16-grep-realm.test.ts
```
