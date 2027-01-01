# 当前状态

[Team v0.4.2](https://github.com/ArmourPiercer1/dsh-agent-team/releases/tag/v0.4.2) 面向 Linux x64 与 DSH 0.3.0-rc.1。Team 提供团队协作、审批和成员工具权限；普通会话的权限管理由独立仓库的 [Session Guard v0.1.1](https://github.com/ArmourPiercer1/dsh-session-guard/releases/tag/v0.1.1) 提供。两个插件可以分别安装，也可以一起安装。安装与回退见[安装说明](INSTALL.md)。

## 升级与使用范围

升级前停止旧实例并备份 `DSH_HOME` 和工作区。可识别的 v0.3.6 旧团队在原目录只读归档。旧会话可查看历史，不能继续执行。旧授权、任务和团队蓝图快照不迁移。未知、损坏或混合数据请保留原件，按[恢复步骤](INSTALL.md#同-home-升级目录不兼容与切回)处理。

Team v0.4.2 不再构建或发布内嵌的 Session Guard。Team 的强化（受管）模式需要独立安装的 Session Guard v0.1.1；原生 Team 模式不需要 Guard。受管模式在新建团队时显式选择，开发入口默认关闭；模式持久化，关闭开关、卸载或版本不符不会退回普通会话。受管成员使用固定协作工具集，资源读写必须经过 Session Guard 的人工确认和资源租约。

## 相对 v0.4.1 的变化

- 受管 Team 面板显示原生/受管模式与 Guard 状态：等待验证、已连接、已释放、已过期、不兼容、不可用，并显示受管会话数量和 Guard 资源需人工确认的说明。
- 受管 Team 捕获 Guard 管理的资源大结果，供蓝图授权的 `team_read_result` 分页读取；工具执行仍由 Guard 负责。
- v0.4.2 发布 CI 增加 Team 浏览器、审批和 PTY 验收，并继续固定 Guard v0.1.1 资产。

## 相对 v0.4.0 的变化

- 拆分 Guard 组件：Team 仓库只构建 `dsh-agent-team`，Session Guard 由其独立仓库发布。
- 增加受管 Team 会话：固定协作目录、setup 内绑定、有限 TTL/续期、卸载与重启释放、权限或服务失效时封闭，并保留原生 Team 模式。
- 创建团队界面在开关启用且 Guard 可用时提供显式受管模式选择；Guard 不可用时禁用并显示原因，同时提示工作区信任共享范围。

## 验收

v0.4.2 的验收范围包括 Team 单装与 Team + Session Guard 组合、两种加载顺序、重启和卸载、真实宿主协作与受控读写、浏览器创建/成员/协作流程、构建物与干净安装。实际证据和未覆盖范围以该标签的发布说明与工作流结果为准。逐次执行记录见[日志](../dev/agent-workflow/SESSION_ROUTER_LOG.md)。

## 历史

[原始状态快照](https://github.com/ArmourPiercer1/dsh-agent-team/blob/v0.3.6/docs/STATUS.md)保留在 v0.3.6 的同名文件中。
