# [trial.48][rc.5] hold 通知自称「不可允许/不可拒绝」，但「治理介入」同时给出「允许/拒绝」，点击真的落成人类裁决并放行执行

## 环境
- host: `tests/deepseek-harness-next` = DSH **0.2.2-rc.5** (`9c2670d3bc`)
- plugin: `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48` (peel `3f7fa25eb`)
- 蓝图: `trial-team` rev 4（`trial-team.v5.yaml`），preset `a5sf-governed-member`，`reviewRouting.enabled: true` / `ordinaryToolApprovals.default: officer` / `whenOfficerUnavailable: hold`
- DSH_HOME: `tests/homes/r20261207050000-bsk/w1`（工作区内临时 home）

## 复现步骤（真实浏览器）
1. 用蓝图 `trial-team (rev 4)` + `a5sf-governed-member` 新建团队，初始任务 `确认收到初始任务并报告成员数`。
2. 在对话里让 Leader `team_delegate` 一个 `bash` 任务（`echo hello-trial`）。此时 Officer 在位，`05:08:18` 产生 `控制请求`，`05:08:20` 产生 `控制裁决 allow`（rationale 可见），Worker 返回 `hello-trial`。
3. 打开 `团队` 标签页 → 成员组 → `Officer · 0 活跃` → `归档` → 确认「归档该成员？」。Officer 变成 `已归档`（`05:14:36 生命周期 Officer … to ARCHIVED`）。
4. 再让 Leader 用同一个 Worker 跑 `echo hold-test`（`05:15:05 工作准入`、`05:15:06 控制请求`）。
5. 看 `团队` 标签页的 `治理介入` 区域。

## 实际看到什么
- 时间线里出现一条 `team-review-hold requestId=ctrl-1vvijg51nst3uk13uobun1cu` 通知，正文明确写着：
  - `A Team review is ON HOLD — this is a NOTICE, not an approval request.`
  - `No reviewer was chosen (no Officer wake, no Leader fallback); nothing may be approved or denied from this notice.`
  - `hold: officer-availability-unconfirmed`
  - `reason: the admitted Officer row is missing`
  - `Inspect the durable request with team_list_pending_control.`
  - `The hold is durable; it clears only when routing can name a reviewer.`
- **同屏**的 `治理介入` 区域却给出这条请求的 `允许` / `拒绝` 按钮（`请求方 Worker 请求类型 leader-approval 请求操作 admission-ask 工具 bash … 创建时间 05:15`），顶部概览写 `团队 1 运行中 · 1 待裁决`。
- 点 `允许` 后：`团队事件` 里确实出现 `05:16:55 控制裁决 Worker allow`，工作立即继续，`05:16:56` Worker 返回 `hold-test`、`SETTLED`；durable 里同时落了一条 `control-decision-recorded`，`decider.kind = "human"`、`decision = "allow"`、`requestSequence = 25`。
- 点 `允许` 之后的几秒内，`治理介入` 变成 `当前没有介入项。`，而概览的 `1 待裁决` 还在（随后才随 05:16:55 的事件消失）。

## 期望
两种表述只能有一个是对的：
- 若 hold 真的「不可允许/不可拒绝」，`治理介入` 就不该给出可点击的 `允许/拒绝`（应给出「如何恢复审查通道」的指引，例如重新创建 Officer），并且人类点击不应被记成 `control-decision-recorded`;
- 若人类确实可以在 hold 上裁决（现网行为如此，且裁决真的放行了受限命令），通知正文就不该写 `nothing may be approved or denied from this notice`，而应说明「可人工介入 = 真实授权，会落成人类裁决」。

现状是：文案说「不可裁决」、控件可点、点击真的产生人类授权并执行——用户无法判断这条 hold 到底谁有权放行，审计上也难解释（Officer 路由失败，最后由人类兜底）。

## 证据（本轮 evidence dir）
- `vom/G6-hold-team-tab.txt`：通知正文 + 同屏 `允许/拒绝` + `1 待裁决`（第 195–209、190–191 行）
- `vom/G7-after-hold-allow.txt` / `screens/G7-after-hold-allow.png`：点击后 `治理介入` = `当前没有介入项。`，概览仍 `1 待裁决`
- `vom/G8-conv-after-allow.txt` / `screens/G8-conv-after-allow.png`：`05:16:55 控制裁决 Worker allow` → `05:16:56 生命周期 … body: "hold-test" … settled`
- durable: `tests/homes/r20261207050000-bsk/w1/storages/team_domain.json` ledger 第 27 条 `control-decision-recorded`（`humanId`/`decision: allow`/`requestSequence: 25`）

## 影响
- 治理语义自相矛盾：同一屏既说「不可裁决」又提供裁决入口，且入口真的生效。
- 人类兜底路径存在但没有被文案承认：合规/审计上会把「hold 期间的执行」写成无授权者。
- 反过来也危险：如果用户相信「不可裁决」而不点，Worker 会一直停在 `1 待裁决`（本轮 05:15:06 起，直到 05:16:55 人工点击才结束）。

## 范围备注
本轮测量宿主为 **rc.5**（rc.2 上受治 boot 直接失败，见 #857）。hold 走的是 `whenOfficerUnavailable: hold` 分支，与宿主版本无强绑定；rc.2 上未能验证同一路径。
