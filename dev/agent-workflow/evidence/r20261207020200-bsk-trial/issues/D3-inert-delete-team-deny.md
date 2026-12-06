## 现象

随包 trial 蓝图 `my-team-bp-1` 的团队信封里写着：

```yaml
teamEnvelope:
  allow: [assign-task, create-member, send-message, report-progress, archive-member, restore-member]
  deny:  [delete-team]
```

但 `delete-team` **不是运行时的操作名**：运行时准入层（`packages/runtime/.../admission/envelope.js`）的封闭变更操作词表只有 9 项，`admission/actions.js` 的 9 个 action 里没有任何一项要求 `delete-team`；team 工具 15 个，无 delete 类 spec；remote/client 均无 delete 类入口。`callerEnvelope()` 的算法是“deny 从 allow 里做减法”，而 `delete-team` 本来就不在 allow 里，所以这条 deny 永远减不到任何东西——它是**惰性数据（inert entry）**，不是一道会触发并拒绝的门。

实测侧：让 Leader 尝试触发该 deny，Leader 读源码后给出上述结论；真正触发越界的是 `team_request_control`，它返回的是可读的领域错误：

```json
{"status":"rejected","code":"TEAM_RUNTIME_ENVELOPE_OUT_OF_BOUNDS",
 "message":"TeamRuntime: operation 'request-control' (action 'request-control') is outside the caller's mutation envelope — the boundary fails closed",
 "details":{"requiredOps":["request-control"],"inBounds":["assign-task","create-member","send-message","report-progress","archive-member","restore-member"]}}
```

（这条错误面本身是好的：没有退化成 `internal error`，原样透出 code/details。）

## 环境

- DSH `0.2.0-rc.2+639ed015`，插件 `dsh-agent-team@v0.3.0-trial.48`（GitHub 安装）
- 隔离 `DSH_HOME`，preset `standard`，蓝图 `my-team-bp-1 (rev 1)`

## 复现步骤

1. stock 安装后新建团队（`my-team-bp-1` / `standard`）。
2. 阅读该蓝图 YAML 的 `teamEnvelope.deny`（或让 Leader 用 `team_inspect_config` 打印信封）。
3. 让 Leader 尝试执行名为 `delete-team` 的操作，或触发该 deny。
4. 观察：没有任何操作能命中 `delete-team`；deny 不会产生任何拒绝，团队也无法通过该路径被删除/受控。

## 期望

- 封闭词表应拒绝蓝图里未知的 `deny` / `allow` 条目（或在加载时给出可读告警/校验错误），而不是静默接受一个永远不会生效的操作名；
- 若 `delete-team` 是计划中的能力，应补齐运行时 operation/action spec 并让 deny 生效；若已废弃，应从随包蓝图移除。

## 影响

- 随包示例蓝图在教用户写一个“看起来有策略、实际没有”的 deny；用户以为团队不能被 delete-team 删除，实际策略层从未对账。
- 与 #849（grant_instance 把信封外扩张提交成功、内核再静默作废）同属“策略层与内核词表不对账”，但本条是**deny 侧惰性条目**，不重复。

## 证据

- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/E5-deny-poll2.txt`（Leader 原话：`delete-team` 是“没有任何操作映射到它的死条目”；词表 9 项；`callerEnvelope()` 减法语义；查证表 0 命中）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/E6-team-after-control.txt`（`TEAM_RUNTIME_ENVELOPE_OUT_OF_BOUNDS` 原始 code/details）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/logs/E8-preset-options.json`（同轮 outline 的 preset 状态，说明是 stock 安装而非自定义行）
- 蓝图原文引用见 `vom/E5-deny-poll2.txt` 的 `teamEnvelope` 代码块

## 说明（观察 vs 推断）

- **观察**：蓝图 YAML 里确有 `deny: [delete-team]`；运行时返回的 `inBounds` 列表不含 `delete-team`；15 个 team 工具与 9 个 action 中无 delete 类（Leader 的 grep 结果，已原样保留在 VOM）。
- **推断**：由于 `callerEnvelope()` 以 allow 为基底做减法，该 deny 永不生效。此推断来自运行时源码阅读，修复前建议由维护者在代码层复核词表位置。
