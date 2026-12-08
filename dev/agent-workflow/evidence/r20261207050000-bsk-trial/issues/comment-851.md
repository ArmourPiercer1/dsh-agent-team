复现确认：**rc.5 + `v0.3.0-trial.48` 仍然把内部信封原样显示成用户消息**（不是在 rc.2 上才有的）。

环境：host `tests/deepseek-harness-next` = DSH 0.2.2-rc.5 (`9c2670d3bc`)，plugin `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48`，蓝图 `trial-team (rev 4)` + preset `a5sf-governed-member`，DSH_HOME = 工作区内临时 home。

步骤：`新建团队` → 选 `trial-team (rev 4)` / `a5sf-governed-member` / 工作区 `trial-workspace`，初始任务填 `确认收到初始任务并报告成员数` → `创建并发送`。

对话里第一条用户消息（`vom/B4-after-create.txt`、`screens/B4-after-create.png`）是：

```
[team-root-work requestToken=team-work-5fd8f291-3f90-419d-a657-5e34599f6e04] 请用一句话确认你已经收到这条初始任务，并告诉我当前团队成员一共有几个。
```

`requestToken=…` 是运行时内部信封，不是用户写的内容；用户看到的第一屏就是这串东西。随后 Leader 的回答里也把它当成任务正文（回答正常，但用户消息已被污染）。

同时该项在本轮还伴随另一个观察（见 #862 的兄弟现象）：这条内部信封在页面 reload 和 host 重启后仍然保留，也就是它已经被持久化成了对话内容本身。
