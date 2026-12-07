## 现象（trial.49 / rc.5，真实浏览器实测）

hold 与「已决议」通知在对话里都渲染成同一张**默认折叠**的卡片，标题固定是「收到执行请求」：

- 无法从标题区分「hold 通知」和「hold 已解除（决议）」通知，也无法看出涉及哪个 request；
- 展开后正文只有约 100px 高的内滚动框，`decision / decider / decisionSequence / decidedAt` 全部落在折叠线以下（截图里正好停在 `decision: allow` 一行）；
- 结果是 #861(b) 已经写进通知的四个关键字段**存在但默认不可见**，用户必须「展开 + 再滚动」才能读到谁批的、第几次、什么时候。

## 复现

1. 用 trial 团队（Officer 归档，`whenOfficerUnavailable: hold`）让 Worker 跑任意 bash，产生 hold；
2. 在「治理介入」里对人类允许/拒绝一次；
3. 回到「对话」页看通知卡片：标题「收到执行请求」，展开后正文先被截断为三行，需要在内层滚动框里继续滚动才看到 `decision:/decider:/decisionSequence:/decidedAt:`。

## 期望

- 卡片标题体现通知类别（如「审批已裁定 · allow · #23」/「审批仍挂起」），至少带 request 短 id 或工具名；
- 决定类字段默认可见（取消内滚动框或给足高度），`decision / decider / decisionSequence / decidedAt` 与「This notice decides nothing」同屏可读。

## 证据

- `dev/agent-workflow/evidence/r20261207090000-bsk-trial/screens/F3-notices-expanded.png`（展开后底部被截断）
- `dev/agent-workflow/evidence/r20261207090000-bsk-trial/vom/F3-notice-expanded.txt`
- `dev/agent-workflow/evidence/r20261207090000-bsk-trial/logs/F3-notice-inventory.txt`（3 个 request 各 1 条 hold + 1 条 resolved，字段齐全）
- 关联：#861（b 已修，但通知可见性仍打折）
