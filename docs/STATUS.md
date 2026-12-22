# 当前状态

v0.4.0-alpha.4 是独立重构线的完整功能试用版。以[远端标签](https://github.com/ArmourPiercer1/dsh-agent-team/tags)和[相应标签的验证结果](https://github.com/ArmourPiercer1/dsh-agent-team/actions/workflows/v040-release.yml)为准。看到同名标签并确认检查通过后，请按[安装说明](INSTALL.md)在空环境中[试用小任务](developer/v040-trial.md)。原有环境继续使用 [v0.3.6](https://github.com/ArmourPiercer1/dsh-agent-team/tree/v0.3.6)。两代数据不互通。

从旧版环境误装新版时，请查看[恢复步骤](INSTALL.md#目录不兼容或需要切回)。本次修复了插件页重用旧入口和旧团队数据导致启动中断的问题。

## 验收

本轮覆盖 Team 和 Session Guard 的分别安装、双装、单独卸载、旧数据隔离和同代恢复。新旧环境的隔离检查见[验收记录](../dev/engineering/v040/deliveries/R7.1.json)，各项问题的验证范围见[工单对照](developer/v040-issues.md)。正式版另行核验[主线合入与发布](plans/active/v0.4.0-health/acceptance.md)。

## 历史

[原始状态快照](https://github.com/ArmourPiercer1/dsh-agent-team/blob/v0.3.6/docs/STATUS.md)保留在 v0.3.6 的同名文件中。逐次执行记录见[日志](../dev/agent-workflow/SESSION_ROUTER_LOG.md)。
