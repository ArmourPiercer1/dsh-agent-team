# 当前状态

v0.4.0-alpha.12 是独立重构线的试用版，在 alpha.11 的基础上新增蓝图 v9 的外部插件工具登记：已安装插件提供的工具经蓝图 `externalTools` 登记后才可进入团队，受控文件与 Web 工具复用成员现有控制，`none` 工具保持宿主原路径。创建后安装的新工具不自动暴露，登记工具的定义变化须升级蓝图并启动新团队，插件卸载后团队继续运行但隐藏该工具。alpha.12 保留 alpha.11 的 `dsh --profile headless` 支持：Team 随 profile 启动并登记团队预设与所需工作区服务，无 Web/HTTP 时不等就绪；普通无界面会话保留宿主技能工具，Team 成员只看到预设作用域内的技能工具，一次性 `dsh headless` 运行器仍不能接管已记录团队预设的会话。继续支持 GitHub `github:` 直接安装只下载运行时与包源文件，不下载测试、文档、脚本和历史证据。以[远端标签](https://github.com/ArmourPiercer1/dsh-agent-team/tags)和[相应标签的验证结果](https://github.com/ArmourPiercer1/dsh-agent-team/actions/workflows/v040-release.yml)为准。看到同名标签并确认检查通过后，请按[安装说明](INSTALL.md)试用：首次验证可用独立空环境；已知合法 v0.3.6 旧 Team 数据也可在原 Home 只读共存、旧会话归档，新团队在独立数据域运行。未知/损坏/链接/不完整的旧数据仍保留原样并改用独立空位置；旧版与新版本不得同时运行。原有环境继续使用 [v0.3.6](https://github.com/ArmourPiercer1/dsh-agent-team/tree/v0.3.6)。本次新增 `v0.4.0-alpha.12` 试用标签；既有 `v0.3.6`、`v0.4.0-alpha.8`、`v0.4.0-alpha.9`、`v0.4.0-alpha.10`、`v0.4.0-alpha.11` 标签及其回执保留，不移动或删除。

从旧版环境误装新版时，请查看[恢复步骤](INSTALL.md#同-home-升级目录不兼容与切回)。alpha.12 在 alpha.11 的无界面 profile 与 alpha.10 的合法旧单文件只读兼容基础上新增外部插件工具登记，并保留 alpha.9 的蓝图 v8 技能库与成员挂载治理：技能库按登记哈希校验，成员只看到当前有效挂载；库条目更新后旧挂载标为过期，须显式更新挂载；成员不能自管，挂载不授予工具权限且正文不落库。同时保留已知 v0.3.6 旧 Team 数据只读识别、旧会话宿主历史只读归档与模型/工具执行保护、Team 标签不兼容说明、历史团队新旧分组以及 v3–v9 独立蓝图复用校验；旧数据不迁移，旧授权/任务/蓝图快照不接续。

## 验收

本轮覆盖 Team 和 Session Guard 的分别安装、双装、单独卸载、旧数据隔离、同代恢复、GitHub 直接安装、大于 4 MiB 的合法旧单文件只读兼容、`dsh --profile headless` 启动与外部插件工具的登记、调用和生命周期控制，并在隔离 rc.1 中复核两包构建物、热重载和真实 Git 安装。各项问题的验证范围见[工单对照](developer/v040-issues.md)。正式版另行核验[主线合入与发布](plans/active/v0.4.0-health/acceptance.md)。

## 历史

[原始状态快照](https://github.com/ArmourPiercer1/dsh-agent-team/blob/v0.3.6/docs/STATUS.md)保留在 v0.3.6 的同名文件中。逐次执行记录见[日志](../dev/agent-workflow/SESSION_ROUTER_LOG.md)。
