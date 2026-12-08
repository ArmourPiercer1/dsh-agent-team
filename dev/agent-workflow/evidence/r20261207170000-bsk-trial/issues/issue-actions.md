# 本轮 issue 动作（r20261207170000，trial v0.3.0-trial.49）

| 动作 | 编号 | 链接 | 说明 |
| --- | --- | --- | --- |
| 评论（第二次独立复现） | #876 | https://github.com/ArmourPiercer1/dsh-agent-team/issues/876#issuecomment-7477930958 | 宿主重启 → 遗留待裁决 → 人工 allow → 决策落库、待裁决消失，但被挂起 bash 调用不恢复；Worker 冻结在 seq 69 `tool/call bash ls -1ap .`，Leader 恒 `status=running admittedSequence=29`，界面仍 `Worker · 1 已激活`、无 `活动结束`、无提示 |

未新建 issue：本轮没有新的独立用户可见缺陷（#866 默认 preset 复发属既有 issue 覆盖范围，未重复开）。
F1/F2/F3 = PASS，F4 = 未观察到，故未对 #860/#861/#862 追加评论。
