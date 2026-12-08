rc.5 上补充一条更早的触发点：**不需要刷新，也不需要有"首条消息"这一步——只要新建团队时「初始任务」留空（这是弹窗的默认），创建完成后就停在空首页，团队再也进不去。**

rc.5 (`9c2670d3bc`) + `v0.3.0-trial.48`，蓝图 `trial-team` rev 4，preset `standard`（弹窗默认值），DSH_HOME `tests/homes/r20261207070000-bsk/w1`：

1. `新建团队` → 选 `trial-team (rev 4)` → 初始任务不填 → `创建团队`。
2. 创建后页面回到 `探索未至之境` 首页（`vom/E2-standard-created.txt`、`screens/E2-standard-created.png`），**没有跳进任何对话**。
3. 首页只有一个 `团队` 徽标，展开团队概览显示 `Officer 已创建` / `leader 运行中`（`vom/E2c-team-overview.txt`、`screens/E2c-team-overview.png`），但没有任何入口进入 Leader 对话；composer 仍是普通模式（`描述你想要构建的内容`，`发送消息` 禁用）。
4. 侧边栏（`vom/E2d-sidebar.txt`、`screens/E2d-sidebar.png`）只有 `trial-workspace` / `新会话`（选中）/ 上一个会话，**刚建的这个团队没有任何会话条目**。
5. durable 里这个团队确实建成了：`team_sessions 3`、`member_instances 7`（第三次创建时间 `2026-12-06T23:11:47.891Z`），只是 UI 上不可达。

也就是说 #859 描述的"首条消息前团队没有身份"在本轮是**立即可见**的默认路径（初始任务为空），而不是刷新才发生；用户此时除了"新开一个团队并记得填初始任务"之外没有任何补救提示。

另附一个可能相关的观察：同一个弹窗的默认「运行时预设」是 `standard`（非团队预设），选定蓝图后 `兼容性` 仍显示 `✓ 就绪`、`创建团队` 可用（`vom/E1-standard-preset.txt`、`screens/E1-standard-preset.png`）。用这个默认值建出来的团队是否具备 team_* 能力，由于上一条不可达，本轮无法验证。
