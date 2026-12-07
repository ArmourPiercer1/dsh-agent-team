# 本轮 issue 动作（r20261207190000，trial v0.3.0-trial.49）

| 动作 | 编号 | 链接 | 说明 |
| --- | --- | --- | --- |
| 评论（第三次独立复现） | #876 | https://github.com/ArmourPiercer1/dsh-agent-team/issues/876#issuecomment-7480512836 | 重启后允许遗留待裁决：决策落库、pending 消失，挂起 bash 调用不恢复；本轮附"不重启 allow 2 秒内恢复"的对照组 |
| 新建 | #882 | https://github.com/ArmourPiercer1/dsh-agent-team/issues/882 | hold 通知在人工裁决落地后才送达 Leader（晚 8.2 秒），Leader 把已放行的 hold 当待处理事件、整轮解释 |
| 新建 | #883 | https://github.com/ArmourPiercer1/dsh-agent-team/issues/883 | 安装失败真实原因 pnpm store SQLite 不可写，dsh 无条件提示改 allowBuilds（错误补救指引） |

F1/F2/F3 = PASS，F4 = 未观察到 → 未对 #860/#861/#862 追加评论。
#866（默认 preset standard）本轮再次出现，但已有 issue 覆盖，未重复开。
