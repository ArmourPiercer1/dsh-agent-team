## 复现（`r20261207110000-bsk-trial`，`v0.3.0-trial.49`，rc.5）

一次会话里累积了 **6 张**「收到执行请求」折叠卡片（`vom/E4-hold-for-restart.txt` 6 处、`vom/E3-deny-surface.txt` 5 处、`vom/D1-after-reload.txt` 6 处）。展开前后差别就是 #868 说的那样：

- 折叠态用户只读到一行「收到执行请求 + 时间」，看不出这是 hold 通知、终局通知还是 work-settled 通知；
- 展开后 `decision / decider / decisionSequence / decidedAt` 落在一个内层滚动框里，默认视口（538×340 CSS px）里一次只能看到前两三个字段；
- 本轮 3 个 hold 各自产生 1 条 hold 通知 + 1 条 `team-review-hold-resolved` 终局通知（计数见 `logs/F2-F3-notice-inventory.txt`），也就是同一次裁决在时间线上至少占两张都要展开的卡片，"这条通知不构成决定"这句关键声明正好在滚动框下面。

建议（沿用 #868 的方向，补一条）：折叠态标题按通知类型分色/分文案（`hold` / `hold-resolved` / `work-settled`），并把 `decision`+`decider`+`sequence` 提到折叠态首行。
