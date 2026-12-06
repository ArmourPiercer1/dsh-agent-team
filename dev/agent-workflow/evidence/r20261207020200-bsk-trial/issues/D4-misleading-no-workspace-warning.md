## 现象

当 profile 里还没有登记任何工作区时，「新建团队」弹窗显示黄色警告：

> 当前没有登记任何工作区：团队会运行在运行时默认目录，且不会归入工作区（侧边栏显示为「未分组」，刷新后可能无法恢复对话）。建议先关闭本窗口，在侧边栏「添加工作区」登记该目录后再创建。

按该状态直接创建团队后，实际结果是：

- 团队创建成功，Leader 可进入；
- 新会话**自动归入工作区 `deepseek-harness-test-use`**（侧边栏分组显示，`vom/B7-after-create2.txt` / `vom/D2-sidebar.txt`），不是「未分组」；
- 页面刷新后对话与团队页正常恢复（`vom/D1-after-refresh.txt`）；
- 宿主重启后团队根会话、Leader、成员与团队页仍然恢复（`vom/D8-team-after-restart.txt`，boot 日志 `[dsh-agent-team] ISSUE #826: revived durable Team root …`）。

也就是说警告里“不会归入工作区 / 刷新后可能无法恢复对话”的两条断言，在 stock 试用流程里都不成立；它会促使用户中断创建、先去做一次不必要的「添加工作区」。

## 环境

- DSH `0.2.0-rc.2+639ed015`，插件 `dsh-agent-team@v0.3.0-trial.48`（GitHub 安装）
- 全新隔离 `DSH_HOME`（`tests/homes/r20261207020200-bsk/w1`），首次启动、未手动添加工作区

## 复现步骤

1. 干净 `DSH_HOME` 首启 GUI，不添加工作区。
2. 新建团队：选 `my-team-bp-1`，保持默认工作区 combobox 显示 `(未选择)`，观察黄色警告文案。
3. 不做任何“先关闭窗口/添加工作区”的动作，直接创建。
4. 创建后观察侧边栏分组；刷新页面；重启宿主后再看团队是否恢复。

## 期望

- 警告文案与实际行为一致：若创建会自动登记运行时默认目录并把会话归入该工作区，就直说“将自动使用并将本目录登记为工作区”；
- 若确实存在“刷新后丢失”的风险，应给出可复现条件，而不是笼统建议用户先关闭窗口。

## 影响

- 首启用户最容易遇到的路径就是“无工作区”；这条警告会让用户误判为危险操作，增加一次不必要的设置步骤，或直接放弃创建。
- 反向也会削弱用户对其它警告（如兼容性/治理提示）的信任。

## 证据

- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/B1-new-team-dialog.txt`（警告原文）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/screens/B1-new-team-dialog.png`
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/B7-after-create2.txt`（创建后侧边栏 `deepseek-harness-test-use` 分组）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/D1-after-refresh.txt`（刷新后恢复）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/D8-team-after-restart.txt` + `logs/host-restart.log`（重启后恢复）

## 备注

- 这是 copy/行为一致性问题（severity low），不是数据损坏；团队数据实际是持久的。
- 若产品决定“无工作区时不自动登记”，则应让创建真的走未分组路径，使警告成立；两者取其一即可。
