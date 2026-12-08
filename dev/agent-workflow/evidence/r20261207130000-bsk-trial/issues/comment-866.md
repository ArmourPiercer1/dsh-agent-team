补充 `v0.3.0-trial.49` 复现（真实 Chromium + 真实 GUI，2026-12-07 13:10 +08:00，round `r20261207130000`）：

新建团队对话框刚打开、未做任何选择时的**初始**状态仍然把非团队预设放在第一位：

```
@e26 combobox "团队蓝图" [options: ""="选择蓝图…"* | trial-team="trial-team (rev 4)"]
@e29 combobox "运行时预设" ="standard" [options: "standard"* | "ptc" | "minimal" | "cordis" | "a5sf-governed-member" | "team-standard" | "team-cordis"]
status "兼容性 先选择一个团队蓝图：选定后会自动运行兼容性检查，创建按钮才会启用。"
@e31 button "创建团队" [disabled]
```

选中蓝图 `trial-team` 之后、还没碰预设时，预设仍是 `standard`（`@e29 ... ="standard"`），`status` 已经变成 `兼容性 ✓ 就绪`、
`创建团队` 按钮也已启用 —— 也就是说用户按默认路径点下去，落的就是 `standard` 这个非团队 preset。

- 只有显式 `select --value a5sf-governed-member` 之后才变成 `combobox "运行时预设" ="a5sf-governed-member"`。
- 本轮由此确认：`.49` 里这个默认值缺陷未修（与 `.48` 同症状）。

证据：`dev/agent-workflow/evidence/r20261207130000-bsk-trial/vom/B2b-dialog-defaults.txt`（初始态）、
`vom/B3-dialog-ready.txt`（显式选择后）、`screens/B2b-dialog-defaults.png`、`screens/B3-dialog-ready.png`。
