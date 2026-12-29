# 当前状态

[v0.4.0](https://github.com/ArmourPiercer1/dsh-agent-team/releases/tag/v0.4.0) 面向 Linux x64 与 DSH 0.3.0-rc.1。Team 提供团队协作、审批和成员工具权限。Session Guard 为新建的普通会话提供受限预设。两个包可以分别安装，也可以一起安装。安装与回退见[安装说明](INSTALL.md)。

## 升级与使用范围

升级前停止旧实例并备份 `DSH_HOME` 和工作区。可识别的 v0.3.6 旧团队在原目录只读归档。旧会话可查看历史，不能继续执行。旧授权、任务和团队蓝图快照不迁移。未知、损坏或混合数据请保留原件，按[恢复步骤](INSTALL.md#同-home-升级目录不兼容与切回)处理。

蓝图 v9 支持登记外部插件工具。成员的技能挂载不授予工具权限。无界面 profile 支持启动与预设登记，一次性运行器不能接管团队会话。

## 相对 alpha.12 的变化

[PR #1085](https://github.com/ArmourPiercer1/dsh-agent-team/pull/1085) 修复了成员激活、MCP 工具登记、授权目录写入、技能诊断、模型上下文耗尽及消息存储上限等问题。邮箱会压缩已结算历史。积压消息的可见性与合并、团队级暂停和恢复、工作区会话托管及健康监测仍属后续需求，见 [#1078](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1078)、[#1082](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1082)、[#1083](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1083)、[#1084](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1084)。

## 验收

本轮覆盖 Team 和 Session Guard 的分别安装、双装、单独卸载、旧数据隔离、同代恢复、GitHub 直接安装、大于 4 MiB 的合法旧单文件只读兼容、`dsh --profile headless` 启动与外部插件工具的登记、调用和生命周期控制，并在隔离 rc.1 中复核两包构建物、热重载和真实 Git 安装。各项问题的验证范围见[工单对照](developer/v040-issues.md)。正式版另行核验[主线合入与发布](plans/active/v0.4.0-health/acceptance.md)。

## 历史

[原始状态快照](https://github.com/ArmourPiercer1/dsh-agent-team/blob/v0.3.6/docs/STATUS.md)保留在 v0.3.6 的同名文件中。逐次执行记录见[日志](../dev/agent-workflow/SESSION_ROUTER_LOG.md)。
