## 现象

在 Web GUI「新建团队」里填写**初始任务（可选）**并创建团队（stock 蓝图 `my-team-bp-1`、preset `standard`、工作区已登记），团队创建成功、Leader 1 秒内正常回复，但**用户自己那条消息气泡的正文原样带着内部投递信封**：

```
[team-root-work requestToken=team-work-9ab7f335-2f7b-41ca-9f03-0f194a97721d] 用一句话确认你收到了初始任务；不要调用任何工具。
```

截图（`screens/B7-after-create2.png`，2× DPR 原始像素）中该串在气泡第一行完整可见。会话标题 / 团队 tab 的 `ctx` 是干净的「确认收到初始任务」，说明标题提取路径剥离了信封，而消息渲染路径没有。

## 环境

- DSH `0.2.0-rc.2+639ed015`（宿主 `tests/deepseek-harness-test-use`，pristine）
- 插件 `dsh-agent-team@v0.3.0-trial.48`（tag peel `3f7fa25ebf412e73937476a80fc9f70b8ce55b28`），从 GitHub 安装
- Linux，Chromium 157（bsk 0.6.0），视口 2422×1508 物理像素

## 复现步骤

1. 新建团队 → 选任一 stock 蓝图（如 `my-team-bp-1 (rev 1)`）→ 保持 preset `standard`、工作区已选。
2. 在「初始任务（可选）」里填任意文本，例如 `用一句话确认你收到了初始任务；不要调用任何工具。`。
3. 按钮变为「创建并发送」，点击 → 等待团队创建完成。
4. 观察对话中自己那条用户消息：正文以 `[team-root-work requestToken=team-work-<uuid>] ` 开头，原样显示。

## 期望

用户消息正文只显示初始任务原文；内部 `requestToken` / 信封前缀不应出现在任何用户可见的会话内容里（至少应在渲染/持久化前剥离，与标题提取同规则）。

## 影响

- 用户看到内部 `requestToken`，会误以为需要理解、复制或保存该 token；也容易被截图/转发外泄。
- 若用户以该消息作为后续上下文继续对话，内部串会持续留在会话历史里。
- 与标题干净的行为不一致，属于“同一份内容两条路径处理不同步”。

## 证据

- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/screens/B7-after-create2.png`
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/B7-after-create2.txt`（对应 `StaticText` 为原文）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/B7-creating.txt`（创建中 `正在创建…`，说明走的是正常创建路径）
- 同一首启环境下的另一条团队任务（普通 chat 消息，不带初始任务）**没有**该前缀：`vom/C1-sent.txt`

## 备注 / 非重复

- #824 是“受治行上初始任务投递失败（ADMISSION_REMOTE_UNAVAILABLE）”；本单是 **stock/standard 行投递成功但正文泄漏信封**，不同路径、不同现象。
- 团队创建反馈、Leader 进入、委派/collect 均正常，本单只针对可见消息正文。
