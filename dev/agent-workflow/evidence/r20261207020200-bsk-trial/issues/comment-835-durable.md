独立复现补充（bsk 真实浏览器 + stock trial 安装，非代码推断）：

环境：DSH `0.2.0-rc.2+639ed015`（pristine host），`dsh-agent-team@v0.3.0-trial.48`（tag peel `3f7fa25ebf412e73937476a80fc9f70b8ce55b28`），全新隔离 `DSH_HOME`，端口 3191。

durable 层（`$DSH_HOME/storages/team_domain.json`）在用户创建自己的团队之后：
- `team_sessions 2`：
  - `team-root`，`createdAt 2026-12-06T18:05:45.219Z`，`generation 2`，`defaultWorkspace = tests/deepseek-harness-test-use`
  - `session-7367e810-ff04-4f78-936d-e1d0cc83a561`，`createdAt 2026-12-06T18:09:23.185Z`（**用户点击「新建团队」后产生**）
- `member_instances 3`：`inst-leader` ×2（分别挂在 `team-root` 与用户团队）+ `inst-1uxawd20u0wh`（worker `md-counter`，用户委派）

关键时间关系：`team-root` 的创建时间（02:05:45 本地）早于用户第一次创建团队的时间（02:09:23 本地），且此时 GUI 首屏快照（`vom/A1-after-continue.txt`）里侧边栏还只有「添加工作区」，没有任何工作区/团队条目——也就是说这一行不是用户操作产生的。

另外，重启后 boot 日志出现：
```
[dsh-agent-team] ISSUE #826: revived durable Team root 'session-7367e810-…' in-process (live Leader + team tool surface)
```
revive 的是用户团队（`session-7367e810-…`），不是 `team-root`；`team-root` 在该 GUI 里始终没有可见入口，符合本 issue 描述的“幽灵团队”观感。

证据目录：`dev/agent-workflow/evidence/r20261207020200-bsk-trial/logs/durable-summary.txt`、`logs/durable-members.txt`、`vom/A1-after-continue.txt`、`logs/host-restart.log`。

补充：本环境同时观察到用户团队在刷新/宿主重启后能正常恢复（`vom/D1-after-refresh.txt`、`vom/D8-team-after-restart.txt`），所以本 issue 的影响主要是“多出一行用户没建过的团队 + UI 计数不一致”，不是用户团队丢失。
