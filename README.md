# DSH Agent Team

在 DSH 中把任务交给多个成员，或只给普通会话划定文件和工具权限。这两项功能可以分别安装。

| 想做什么 | 选择 | 从哪里开始 |
| --- | --- | --- |
| 分工、看进度、处理审批 | `dsh-agent-team` | [第一次创建团队](docs/user/team.md) |
| 限制普通会话的访问范围 | `dsh-session-guard` | [新建受限会话](docs/user/index.md) |

在 Leader 会话顶部选择 **团队**，即可在与 **对话**、**轨迹** 同级的标签里持续看指挥台。审批更新不会把你带离正在看的页面。点击成员先查看详情，需要进入会话时再选择进入。

## 安装前

本分支用于 v0.4.0 重构。试用 `v0.4.0-alpha.12` 前请查看[发布状态](docs/STATUS.md)和[四个小任务](docs/developer/v040-trial.md)。准备 Linux x64、DSH 0.3.0-rc.1，按[安装说明](docs/INSTALL.md)选择产品；只需要 Team 时，可在插件页直接填写 `github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.12`，安装只下载运行时与包源文件，不包含测试、文档或历史证据；无界面 profile 支持、外部插件工具登记与旧版大单文件修复见[安装说明](docs/INSTALL.md)；首次验证可用独立空环境，已知合法的 v0.3.6 旧 Team 数据也可在原 `DSH_HOME` 只读共存升级。

**旧版团队与会话不迁移。** 旧团队、成员、任务、授权、审批和旧蓝图快照不接续。已知合法的 v0.3.6 旧 Team 数据只读保留，旧会话历史可看但禁止新的模型步骤、工具执行和后台恢复，团队页说明版本不兼容并可新建团队；新团队在独立数据域运行。未知、损坏、链接或不完整的旧数据仍要求保留原样并改用独立空位置。停旧实例后再启用新版；切回先停新版，再由旧版打开原目录。旧版与新版不能同时运行。

[English guide](docs/user/index.en.md) · [Installation](docs/INSTALL.en.md)

## 本地开发

在 Linux x64 的干净检出中使用 Node 24.22.3 和 pnpm 11.7.0。先读[测试环境要求](docs/TEST_METHODS.md)。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm v040 check policy
```

继续阅读[架构导读](docs/architecture.md)、[维护指南](docs/developer/v040.md)和[贡献步骤](docs/ROUTER_RULES.md)。问题复核与后续证据见[进展清单](docs/developer/v040-918.md)和 [#918 分析](docs/plans/active/v0.4.0-health/review.md)。
