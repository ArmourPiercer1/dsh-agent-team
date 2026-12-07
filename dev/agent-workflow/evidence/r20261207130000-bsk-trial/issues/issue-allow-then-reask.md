## 环境

- 试用标签 `v0.3.0-trial.49`（peel `bb1addc8a9dee5d22d32331d2483c59f475aa7d4`，`pnpm-lock.yaml` 的 40-hex 与 `git rev-parse v0.3.0-trial.49^{commit}` 一致）
- 宿主 DSH `0.2.2-rc.5`（`tests/deepseek-harness-next`），端口 3185，`DSH_HOME=tests/homes/r20261207130000-bsk/w1`
- 团队：蓝图 `trial-team` rev 4，成员 preset `a5sf-governed-member`，`reviewRouting.enabled: true`、`whenOfficerUnavailable: hold`
- 全程真实 Chromium（bsk）+ 真实 GUI，人工作为「人类裁决者」在「治理介入」面板点按钮

## 现象

人类对一条 hold 掉的 durable control 点「允许」后，**3 秒后同一条 bash admission 又生成了新的 durable control**（新的 `ctrl-…` + 新的 `approvalCase`），状态仍是「等待裁决」；被它挡住的命令自始至终没执行。也就是说：**一次批准不生效，用户要为同一条命令按第二次「允许」，而且第二次按下去是否生效本轮没验到（工作单元一直挂在第二个待裁决上）。**

## 复现步骤

1. 建团队（`trial-team` rev 4 + `a5sf-governed-member`），Leader 就绪后先 `team_archive_member` 归档 Officer（本轮是通过对话让 Leader 做的），使 review 路由无人可派 → 走 `whenOfficerUnavailable: hold`。
2. 让 Leader `team_delegate` 给已存在的 Worker 一条 shell 任务：`ls -1ap .`（工作区内、非递归）。
3. 团队页「治理介入」出现 `request ctrl-0yyo74z18hc69816shzsl0jx · leg 1` + `允许 / 升级 / 拒绝`。
4. 点「允许」。
5. 观察团队事件流与会话通知。

## 观测到的时间线（逐字）

```
13:24:48 工作准入 Worker {... "requestToken":"lead-delegate-worker-ls1ap-dot-5e82" ...}
13:24:49 控制请求 Worker admission-ask
          （requestId=ctrl-0yyo74z18hc69816shzsl0jx, approvalCase=case-1k9v39k0psm6xv003mmfq0p9）
13:26:42 控制裁决 Worker allow 允许          <- 人类点「允许」
13:26:45 控制请求 Worker admission-ask 等待裁决
          （新的 requestId=ctrl-0okub2w1juq2sf0fm6ip20qb, 新的 approvalCase=case-1wmxnnc1jakr0j1le7tre0q0）
```

第二条控制请求卡片的原文（治理介入 / 等待裁决）：

```
请求方 Worker   请求类型 leader-approval   请求操作 admission-ask   工具 bash
原因 admission ask: bash (process.exec on "bash" requires approval under policy generation
     a5sf1:a5ea94efa2250d74101f430de7bb8ccc (executionBoundary="confined-subprocess"))
创建时间 13:26   当前状态 等待裁决   请求权限 leader / human
控制对象 instance:inst-0jrsejh10be9   请求编号 ctrl-0okub2w1juq2sf0fm6ip20qb
```

第一次 hold 的会话通知（逐字节选）写明人类可以用 `team_resolve_control` 作终态裁决；批准后也确实只来了一条终态通知：

```
[team-review-hold-resolved requestId=ctrl-0yyo74z18hc69816shzsl0jx]
decision: allow
decider: human:session-76e83ec8-ff26-4684-bff2-3613bacf4865
decisionSequence: 23
decidedAt: 2026-12-07T05:26:42.035Z
This notice decides nothing: the decision row it names is the authority.
```

但落成人类裁决之后，Worker 侧并没有拿到放行：13:26:45 的第二次 `admission-ask` 与原请求同 `tool=bash`、
同 `hold=officer-availability-unconfirmed`、同 `reason: the admitted Officer row is missing`。

## 期望

- 「允许」落成人类终态裁决后，同一条 admission（同 operation fingerprint / 同 approvalCase 谱系）应直接放行，**不应**再生成一条新的待裁决请求让人类重复批准；
- 如果确实需要为每一步重新授权，界面必须说明「刚批准的是一次性消费，还会再问一次」，而不是让同一个操作在 3 秒内第二次挂起。

## 影响

- 用户按「允许」后什么都没发生（命令仍未执行），第二次请求仍然挂着 → 用户读到的是「批准按钮没用」；
- 这两条 `ctrl-…` 在 host 重启后都还在（本条缺陷的观察对象 `ctrl-0okub2w1juq2sf0fm6ip20qb` 本轮经页面重载 + 宿主重启仍未消失），持久化没错，错的是批准没有推进状态机。

## 证据（本轮 evidence 目录，随提交落在 `vnext/a1-cut`）

`dev/agent-workflow/evidence/r20261207130000-bsk-trial/`

- `logs/C-delegation-timeline.txt` — 完整时间线
- `logs/F2-F3-notice-inventory.txt` — 会话里全部 `team-review-hold` / `team-review-hold-resolved` 通知（hold=2、resolved=1）
- `vom/C6-team-tab.txt` — 第一次待裁决的治理介入面板（`ctrl-0yyo…` + 允许/升级/拒绝）
- `vom/C7-after-allow.txt`、`vom/D4-after-restart-team.txt` — 批准后出现的第二条待裁决（`ctrl-0okub…`）
- `screens/C6-team-tab.png`、`screens/C7-after-allow.png`、`screens/D4-after-restart-team.png`
- `logs/D-persistence.txt` — 页面重载 + 宿主重启后第二条请求仍在
