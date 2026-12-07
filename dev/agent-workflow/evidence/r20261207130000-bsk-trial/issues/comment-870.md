`v0.3.0-trial.49` 再复现（真实 Chromium，2026-12-07 13:26 +08:00，round `r20261207130000`），这次是在**人类真正要裁决**的那一刻：

「治理介入」里待裁决的卡片对人类暴露的全部信息是：

```
@e119 button "approval · open · wait-for-response"
@e120 button "leader → leader"
@e121 button "kind=operation · operationFingerprint=sha256:737632ae51da71815128fc63a60b9e1579208a4cac219bd63310d244d9c1d6bc"
@e122 button "request ctrl-0yyo74z18hc69816shzsl0jx · leg 1"
@e123 button "允许"      @e124 button "升级"      @e125 button "拒绝"
```

人类要裁的那条命令 `ls -1ap .` **在卡片上读不到**；它只出现在下面 `审阅载荷 reviewPayload（线载 JSON 全文）` 的**原始 JSON 字符串**里：

```
{ "authorityScope": { "matcher": { "kind": "fingerprint", "resource": "sha256:737632ae…" }, "operationClass": "bash" },
  "intent": { "command": "ls -1ap .", "operationClass": "bash", "workdir": ".../trial-workspace" } }
```

即：`reviewPayload.intent` 已经在 GUI 的 DOM 里（模型面/线载都能读），但干预卡片仍然只显示 `sha256:` 指纹与状态机枚举，
人类必须自己去读一段未渲染的 JSON 才能知道自己在批准什么。这与 #870 描述的「只显示 sha256」一致，`.49` 未修。

（同一张卡片上的 `approval · open · wait-for-response` / `leader → leader` 属于 #873 的枚举文案问题，这里不重复计数。）

证据：`dev/agent-workflow/evidence/r20261207130000-bsk-trial/vom/C6-team-tab.txt`（117-125 行 + 157 行 reviewPayload）、
`screens/C6-team-tab.png`；`vom/D4-after-restart-team.txt` 显示同一卡片在宿主重启后仍只显示指纹。
