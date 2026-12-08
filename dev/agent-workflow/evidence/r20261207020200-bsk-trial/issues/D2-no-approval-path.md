## 现象

`v0.3.0-trial.48` 的 stock 试用流程**没有可用的审批面**：

1. 「新建团队」的「运行时预设」下拉里，唯一带 ask 车道的受治选项是灰的，可见 label 被截断：
   ```
   a5sf-governed-member（不可用：tool-web (dsh-agent-tea…
   ```
   从 DOM 的 option 全量文本读到：
   ```
   a5sf-governed-member（不可用：tool-web (dsh-agent-team/web-tool): never started）
   ```
   该 option 为 `disabled`，无法选择。

2. 默认蓝图 `my-team-bp-1`（rev 1）没有任何 ask 车道 / `toolBindings`，因此 Leader 委派成员执行真实任务时**审批从未出现**。Leader 自己两次轮询的结论（团队页 VOM 原文）：
   > 本次没有产生任何审批请求。成员执行的是只读的目录统计，走的是通道里被判定为 allow 的路径，没有触发 ask 车道。我两次 `team_list_pending_control` 都是 `pending: [], count: 0`，`recentDecisions` 也为空。

3. 团队页「治理介入」始终显示 `当前没有介入项`；即使让成员写工作区外的 `/tmp/...`（`write` 工具）也返回 `Created file`，无审批、无拒绝。

4. 因此任务里“成员请求控制 → 用户在 UI 里点 allow → collect”的路径在 stock 安装下**结构上不可达**；这不是操作问题，也没有替代入口。

## 环境

- DSH `0.2.0-rc.2+639ed015`（host `tests/deepseek-harness-test-use`，pristine）
- 插件 `dsh-agent-team@v0.3.0-trial.48`（tag peel `3f7fa25ebf412e73937476a80fc9f70b8ce55b28`），`corepack pnpm@11.7.0 dsh plugin --profile web add github:...#v0.3.0-trial.48`
- 隔离 `DSH_HOME`，端口 3191，Chromium 157 / bsk 0.6.0

## 复现步骤

1. 干净 profile 安装 trial tag，首启后新建团队：蓝图 `my-team-bp-1 (rev 1)`、preset `standard`。
2. 打开「运行时预设」下拉：观察 `a5sf-governed-member` 为 disabled，label 截断，原因是 `tool-web … never started`。
3. 在 Leader 会话布置需要审批的任务（例如让成员写工作区外路径、或明确要求成员“需要审批就发起并等待”）。
4. 轮询团队页 pending / 治理介入：永远 `pending: [], count: 0`、`当前没有介入项`；没有 allow/deny 按钮出现过。

## 期望（任一即可）

- 受治 preset 在 stock 安装下可用（`tool-web` 能启动），或在按钮旁给出可操作的原因/安装指引，而不是截断的 `never started`；
- 若 stock 试用确实不提供审批，UI 应明确说明“本试用不包含审批体验”，并隐藏/禁用相关入口，而不是让用户反复等待；
- 或默认蓝图提供一条最小 ask 车道 + 一个可点的 approval 面板，使用户能在 UI 完成 allow。

## 影响

- 这是试用指南里期望用户走的主流程之一（审批体验），当前完全缺失；用户会把“没审批”误判为 bug 或误以为自己操作失败。
- 与 #830（无 `toolBindings` → bash 一律 `ADMISSION_EXECUTION_UNAUTHORIZED`）、#827（治理 preset 缺 `terminals` 组合）互相叠加：用户既拿不到受治 preset，也拿不到审批面。

## 证据

- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/E8-governed-preset.txt`（disabled option + 截断 label）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/logs/E8-preset-options.json`（option 全量文本 `tool-web (dsh-agent-team/web-tool): never started`）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/screens/E8-governed-preset.png`、`screens/E8b-preset-dropdown.png`
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/C4-team-panel.txt`（Leader 原话：`pending: [], count: 0`）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/C1-sent.txt`、`vom/C5-team-tab.txt`（委派执行但无待审批）
- `dev/agent-workflow/evidence/r20261207020200-bsk-trial/vom/E3-oob-poll3.txt`（越界写 `/tmp` 成功，仍无审批）

## 交叉引用

#827（治理 member preset 缺 `terminals` 组合）、#830（trial 蓝图无 toolBindings → bash 不可用）、#850（a5sf native tool shadow 失效）、#847（审批面拿不到操作内容）。本单聚焦“stock 试用根本没有可用的审批入口”这一用户可见结果。
