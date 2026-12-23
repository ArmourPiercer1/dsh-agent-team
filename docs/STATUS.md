# 当前状态

v0.4.0-alpha.7 是独立重构线的完整功能试用版，主要新增同一 `DSH_HOME` 升级兼容与旧 Team 会话归档。以[远端标签](https://github.com/ArmourPiercer1/dsh-agent-team/tags)和[相应标签的验证结果](https://github.com/ArmourPiercer1/dsh-agent-team/actions/workflows/v040-release.yml)为准。看到同名标签并确认检查通过后，请按[安装说明](INSTALL.md)试用：首次验证可用独立空环境；已知合法 v0.3.6 旧 Team 数据也可在原 Home 只读共存、旧会话归档，新团队在独立数据域运行。未知/损坏/链接/不完整的旧数据仍保留原样并改用独立空位置；旧版与新版本不得同时运行。原有环境继续使用 [v0.3.6](https://github.com/ArmourPiercer1/dsh-agent-team/tree/v0.3.6)。

从旧版环境误装新版时，请查看[恢复步骤](INSTALL.md#同-home-升级目录不兼容与切回)。alpha.7 保留 alpha.6 的审计与并发修复，并新增已知 v0.3.6 旧 Team 数据只读识别、旧会话宿主历史只读归档与模型/工具执行保护、Team 标签不兼容说明、历史团队新旧分组以及 v3–v7 独立蓝图复用校验；旧数据不迁移，旧授权/任务/蓝图快照不接续。

## 验收

本轮覆盖 Team 和 Session Guard 的分别安装、双装、单独卸载、旧数据隔离和同代恢复，并在隔离 rc.1 中复核上述修复、两包构建物、热重载和真实 Git 安装。各项问题的验证范围见[工单对照](developer/v040-issues.md)。正式版另行核验[主线合入与发布](plans/active/v0.4.0-health/acceptance.md)。

## 历史

[原始状态快照](https://github.com/ArmourPiercer1/dsh-agent-team/blob/v0.3.6/docs/STATUS.md)保留在 v0.3.6 的同名文件中。逐次执行记录见[日志](../dev/agent-workflow/SESSION_ROUTER_LOG.md)。
