# 当前状态

v0.4.0-alpha.9 是独立重构线的试用版，在 alpha.8 的基础上新增蓝图 v8 技能库与成员挂载治理，继续保持 GitHub `github:` 直接安装只下载运行时与包源文件，不下载测试、文档、脚本和历史证据。以[远端标签](https://github.com/ArmourPiercer1/dsh-agent-team/tags)和[相应标签的验证结果](https://github.com/ArmourPiercer1/dsh-agent-team/actions/workflows/v040-release.yml)为准。看到同名标签并确认检查通过后，请按[安装说明](INSTALL.md)试用：首次验证可用独立空环境；已知合法 v0.3.6 旧 Team 数据也可在原 Home 只读共存、旧会话归档，新团队在独立数据域运行。未知/损坏/链接/不完整的旧数据仍保留原样并改用独立空位置；旧版与新版本不得同时运行。原有环境继续使用 [v0.3.6](https://github.com/ArmourPiercer1/dsh-agent-team/tree/v0.3.6)。本次新增 `v0.4.0-alpha.9` 试用标签；既有 `v0.3.6` 与 `v0.4.0-alpha.8` 标签及其回执保留，不移动或删除。

从旧版环境误装新版时，请查看[恢复步骤](INSTALL.md#同-home-升级目录不兼容与切回)。alpha.9 在 alpha.8 的审计、并发、同 Home 兼容与旧会话归档行为上，新增蓝图 v8 的技能库与成员挂载治理：技能库按登记哈希校验，成员只看到当前有效挂载；库条目更新后旧挂载标为过期，须显式更新挂载；成员不能自管，挂载不授予工具权限且正文不落库。同时保留已知 v0.3.6 旧 Team 数据只读识别、旧会话宿主历史只读归档与模型/工具执行保护、Team 标签不兼容说明、历史团队新旧分组以及 v3–v8 独立蓝图复用校验；旧数据不迁移，旧授权/任务/蓝图快照不接续。

## 验收

本轮覆盖 Team 和 Session Guard 的分别安装、双装、单独卸载、旧数据隔离、同代恢复与 GitHub 直接安装，并在隔离 rc.1 中复核两包构建物、热重载和真实 Git 安装。各项问题的验证范围见[工单对照](developer/v040-issues.md)。正式版另行核验[主线合入与发布](plans/active/v0.4.0-health/acceptance.md)。

## 历史

[原始状态快照](https://github.com/ArmourPiercer1/dsh-agent-team/blob/v0.3.6/docs/STATUS.md)保留在 v0.3.6 的同名文件中。逐次执行记录见[日志](../dev/agent-workflow/SESSION_ROUTER_LOG.md)。
