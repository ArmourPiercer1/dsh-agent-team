本轮在 **rc.5** 上做了对照实验，结论是：**这张 issue 描述的审批缺失是 rc.2 受治 boot 失败（#857）的次生现象，在 rc.5 上审批车道是通的**，因此建议把 #852 的严重度/适用范围收敛为「rc.2 + 默认 stock 蓝图」，而不是「trial.48 没有审批入口」。

rc.5 实测（`trial-team` rev 4 + `a5sf-governed-member`，DSH 0.2.2-rc.5 `9c2670d3bc`）：

1. 弹窗里 preset `a5sf-governed-member` **可选**，不再显示「不可用」（`vom/B2-bp-preset.txt`）；创建后 `兼容性 ✓ 兼容`。
2. Leader `team_delegate` 一个 `bash` 任务 → Worker 出现 `05:08:18 控制请求 admission-ask` → Officer 裁决 `05:08:20 控制裁决 Worker allow · Trivial read-only smoke command (\`echo hello-trial\`) confined to the trial workspace; …` → Worker 返回 `hello-trial`，`SETTLED`（`vom/C3-team-tab.txt`、`screens/C3-team-tab.png`）。
3. 拒绝侧也可见：越界写 `.artifacts/…/out.txt` → `05:09:41 控制裁决 Worker deny · Writes outside the confined workspace — …not authorized.`，Worker 原样回传 `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-1dc9z5x1bsdkne0newnjj00w" is deny; the call is refused`，没有文件被创建，界面也没有退化成 "internal error"。

也就是说「Officer 在位时的 allow/deny 双车道」在 rc.5 上是用户可见、可用的。遗留的真问题不是「没有入口」，而是 hold 分支的文案与控件自相矛盾（新开 #861）以及 Officer 归档后人类兜底语义不清。
