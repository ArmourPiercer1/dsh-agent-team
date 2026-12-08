## 复现（`r20261207110000-bsk-trial`，`v0.3.0-trial.49`，rc.5，真实浏览器）

同一份 VOM 里，人类审批面**仍然只有指纹**，且这次连状态胶囊都是未翻译英文：

```text
治理介入
  [approval · open · wait-for-response]
  [leader → leader]
  [kind=operation · operationFingerprint=sha256:06dc5822f51a8158139611573fe7ed18e563966807f6ab09ee86ae6515ae8b51]
  [request ctrl-1jeqd3x1wgjwpc101g77z1lo · leg 1]
  [允许] [升级] [拒绝]
```

同一时刻，Leader 侧（模型面）是读得到意图的 —— 它在会话里逐字写出「命令 `echo d-restart-1`」、`intent` 与 `requestId` 对得上，人类按"允许"时却只能对着 `sha256:06dc5822…` 点头。与 #870 描述的 `blockScopeOf()` 投影缺口完全一致，本轮不是"已修"，而是**仍在**。

补充一条本轮新观察（同属投影层，不是新 issue）：这行里三个字段全是英文/原始标识 —— `approval · open · wait-for-response`（状态机枚举）、`leader → leader`（权限边）、`kind=operation · operationFingerprint=…`。中文界面里人类审批者要把它们当"界面文案"读，读不出这还是强制结构名。建议与 intent 修复一起做：状态与权限边给中文名，指纹降级为可展开的"身份（非权威展示）"。

证据：
- `vom/D2-team-pending.txt`、`vom/D3-after-restart-team.txt`（面板原文）
- `vom/E3-deny-surface.txt`（Leader 侧同一 request 的命令原文，`echo oob-test > /tmp/dsh-trial-oob-r20261207110000.txt`）
- 台账：`control-request-recorded` seq 24 / `review-held` seq 25 / `control-decision-recorded` seq 26（deny, decider.kind=human）

验收可复用：本轮人类真实按了 `允许`（seq 19）与 `拒绝`（seq 26）各一次，都在点按钮前无法自述批的是哪条命令。

## 附带观察（同一面板，证据不完整，供参考）

同一面板的折叠/展开态看起来是"身份"与"按钮"互换，两次快照：

- `vom/D2-team-pending.txt`（11:33，pending）：chips + `kind=operation · operationFingerprint=sha256:9e18…` + `request ctrl-… · leg 1` + `允许/升级/拒绝` 同时可见；
- `vom/D4-panel-expanded.txt`（11:53，点过一次 chip 之后）：只剩 `允许 / 升级 / 拒绝` 三个按钮，`request ctrl-…` 字符串在该份 VOM 里出现 **0** 次。

若这确实是展开态（而不是客户端状态更新竞态），那意味着**展开后人类连"批的是哪个 request"都读不到**——比只显示指纹更糟。本轮无法排除竞态（该请求已在 11:46:10 由人类 allow 落账，seq 19），所以不单独立 issue，先记录在此，建议修 intent 时顺手核对折叠态的字段保留。
