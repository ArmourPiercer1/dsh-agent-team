本轮（rc.5）补充两条同一矛盾的实测，其中第二条是本轮新观察：

**1) hold 上的人类「拒绝」同样真的生效。** Officer 归档后派 `echo hold-deny`（`07:07:23 控制请求`），同屏既有"nothing may be approved or denied from this notice"的 `team-review-hold` 通知，也有 `治理介入` 的 `允许/拒绝`。点 `拒绝` 后：`07:08:07 控制裁决 Worker deny 拒绝` 上屏，Worker 收到 `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-08ybyi402nww6v1r8q39i18m" is deny; the call is refused`，`07:08:10` 以 `blocked` 上报，durable ledger 里落成 `control-decision-recorded`、`decider.kind=human`、`decision=deny`。即 allow 和 deny 两个方向都能被人类在 hold 上裁决，而通知文案两个方向都说"不可裁决"。

**2) 裁决之后通知仍然挂在对话里，且仍然写着「不可裁决/只有路由能解除」。** deny 之后刷新页面（`vom/D1-after-reload.txt`）和重启 host（`vom/D2-after-restart.txt`）都正常保留了裁决结果（`07:08:07 控制裁决 Worker deny`、`进度 … 受阻`），但对话里那条 `team-review-hold … this is a NOTICE, not an approval request … nothing may be approved or denied … The hold is durable; it clears only when routing can name a reviewer.` 仍然原样存在，没有任何"已由人类裁决为 deny"的替代标记。Leader 读到的就是这个旧文案，于是在回复里写"这只是一条信息性通知，不构成可执行授权……没有可 allow/deny 的开放 leg"，与用户刚刚在团队页点过的 deny 相冲突。

建议一并修：hold 通知在裁决后应更新为终态（或由 `控制裁决` 事件取代），并让文案与"人类可裁决"的现网行为一致。
