# Issue 动作（r20261207210000, tag v0.3.0-trial.49）

| # | 动作 | 对象 | 依据 |
|---|---|---|---|
| 1 | 追加复现评论（第 4 次，含对照组）→ https://github.com/ArmourPiercer1/dsh-agent-team/issues/876#issuecomment-7483242782 | **#876** 重启后人工 allow，工作流不恢复 / 无 settled 通知 | logs/D-persistence.txt、logs/F-notices.txt、vom/D4-* / D5-* |
| 2 | 不重复开单，仅记录 | #866 新建团队默认 preset = `standard`（非团队推荐 preset） | vom/B1-dialog-defaults.txt |
| 3 | 本轮未复现，不评论 | **#882** 裁决后仍收到过期 hold 通知（本轮 hold 通知均早于决策；13:11:51 allow 后无新 hold 通知） | logs/F-notices.txt 时间序 |
| 4 | 无新缺陷 | 其余 | — |

## 未新开 issue 的原因
本轮没有出现「此前未登记、且用户可见」的新缺陷：

- 越界 `@` 引用静默接受（logs/E-error-surface.txt E1）：属于 upstream composer 的 mention 解析面，
  在产品侧看不到任何 trial 层的拒绝/提示文案；trial 插件不接管该输入路径，缺少可归因的插件代码位置，
  故只作为观察记录，不单开 issue（避免把 upstream 行为记成 trial 回归）。
- 安装/启动/持久化（A–D 前半）本轮全部通过。

## #876 评论要点（详见评论正文）
1. 第 4 次复现，`.49`，rc.5 宿主，端口 3189，全新 DSH_HOME。
2. **对照组（本轮新增）**：同一会话内、未重启路径，allow 13:08:07 → `team-work-settled followup-ls-…` 13:08:29（22s 落定）；
   重启后 allow 13:11:51 → 至 13:16 无 settled，Worker 徽章仍 `已激活`。
3. Worker 子会话冻结证据：seq 51 `tool/call bash {"command":"pwd"}`，无 `tool/result`。
