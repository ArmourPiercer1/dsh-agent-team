rc.5 上复现确认，并补充一条本轮新看到的细节：**自动创建的 `team-root` 团队在 UI 上完全不可见，但 durable 里确实有它，而且用户新建团队后会变成 2 个 team_session。**

rc.5 (`9c2670d3bc`) + `v0.3.0-trial.48`，全新 DSH_HOME（工作区内 `tests/homes/r20261207050000-bsk/w1`）：

- 首次启动 `logs/host-boot.log` 之后，`storages/team_domain.json` 里已经有 `team_sessions 1`（`team-root`，`inst-leader`，Officer `inst-0se2hmp1dfk5`，`operations` 一条 `COMMITTED`），而首屏 `vom/A1-first-boot.txt` / `screens/A1-first-boot.png` 里 **没有 `团队` 区域**，侧边栏 `会话` 树只有 `trial-workspace` 和 `新会话`。
- 从弹窗新建第二个团队并完成初始任务后，durable 变成 `team_sessions 2` / `member_instances 4`（其中 leader 2 个）/ `operations 3`，但侧边栏和团队视图**只暴露用户新建的那个**；`team-root` 依然没有任何入口。
- 附带：这个不可见的 `team-root` 与用户团队共用同一个 `trial-workspace`，两者的 Leader 会话、Officer 实例在 durable 里并列存在，用户无法判断哪一个在生效。

证据：`vom/A1-first-boot.txt`、`vom/B4-after-create.txt`、durable `tests/homes/r20261207050000-bsk/w1/storages/team_domain.json`（`team_sessions` / `member_instances` / `operations`）。
