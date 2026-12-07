# Issue 动作（r20261207230000, tag v0.3.0-trial.49）

| # | 动作 | 对象 | 依据 |
|---|---|---|---|
| 1 | 追加第 5 次复现评论（重启 + 人类 allow 后 Worker 不恢复） | **#876** | logs/D-persistence.txt、logs/F-notices.txt、vom/D4-* / D5-* |
| 2 | 复现但不再开单 | **#866**（新建团队默认 preset = `standard`，仍未预选团队 preset） | vom/B1-dialog-defaults.txt |
| 3 | 未新开 issue | 越界 `@` 引用静默接受 | logs/E-error-surface.txt（upstream composer 面，无 trial 插件可归因位置） |
| 4 | 明确不记 | 538×340 视口下治理按钮被遮挡 | 1280×900 下同一点击成功 → 测试环境现象，不是产品缺陷 |

## 结论
本轮无新增「用户可见 + 可归因」缺陷；#876 第 5 次复现，#866 复现未新开。

## #876 评论要点
1. `.49` + rc.5，端口 3190，全新 home，真实远端安装。
2. hold `ctrl-11uhdrq0pbji571lptxek10l`（Officer 归档后 officer-availability-unconfirmed）→ 宿主重启（15:28:22，`revived durable Team root`）→ pending 存活 → 人类 allow 15:33:33。
3. allow 后 60s+：无 `活动结束`、无 `team-work-settled`、Worker 仍 `已激活`、`lead-followup-pwd3-1` 仍 `running`、Worker 子会话停在 seq 78 `tool/call bash pwd`（无 result）。
4. 对照：同轮不重启路径两次 allow 都在 ~15–20s 内 settled（15:08:44、15:09:42、15:20:07）。
