# DSH Agent Team

在 DSH 中把任务交给多个成员。团队协作、成员任务与审批由 `dsh-agent-team` 提供。普通会话的权限管理由独立的 `dsh-session-guard` 插件提供；Team 的强化（受管）模式可选使用它。

| 想做什么 | 选择 | 从哪里开始 |
| --- | --- | --- |
| 分工、看进度、处理审批 | `dsh-agent-team` | [第一次创建团队](docs/user/team.md) |
| 限制普通会话的访问范围 | `dsh-session-guard`（独立仓库） | [Session Guard](https://github.com/ArmourPiercer1/dsh-session-guard) |

在 Leader 会话顶部选择 **团队**，即可在与 **对话**、**轨迹** 同级的标签里持续看指挥台。审批更新不会把你带离正在看的页面。点击成员先查看详情，需要进入会话时再选择进入。

## 安装前

v0.4.1 支持 Linux x64 和 DSH 0.3.0-rc.1。Team 在插件页填写 `github:ArmourPiercer1/dsh-agent-team#v0.4.1`；离线验证、从旧版升级和强化模式说明见[安装说明](docs/INSTALL.md)。Session Guard 从[独立仓库的 v0.1.1 发布](https://github.com/ArmourPiercer1/dsh-session-guard/releases/tag/v0.1.1)安装，Team 不再内嵌该产品。另见[当前状态](docs/STATUS.md)和[验证任务](docs/developer/v040-trial.md)。

**旧版团队与会话不迁移。** 旧团队、成员、任务、授权、审批和旧蓝图快照不接续。已知合法的 v0.3.6 旧 Team 数据只读保留，旧会话历史可看但禁止新的模型步骤、工具执行和后台恢复，团队页说明版本不兼容并可新建团队；新团队在独立数据域运行。未知、损坏、链接或不完整的旧数据仍要求保留原样并改用独立空位置。停旧实例后再启用新版；切回先停新版，再由旧版打开原目录。旧版与新版不能同时运行。

[English guide](docs/user/index.en.md) · [Installation](docs/INSTALL.en.md)

## 本地开发

在 Linux x64 的干净检出中使用 Node 24.22.3 和 pnpm 11.7.0。先读[测试环境要求](docs/TEST_METHODS.md)。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
node --test tests/v040/team/*.test.mjs
```

继续阅读[架构导读](docs/architecture.md)、[维护指南](docs/developer/v040.md)和[贡献步骤](docs/ROUTER_RULES.md)。问题复核与后续证据见[进展清单](docs/developer/v040-918.md)和 [#918 分析](docs/plans/active/v0.4.0-health/review.md)。
