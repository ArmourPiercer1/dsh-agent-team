## 更正：本条标题里的「批准不生效」是误判（同一 tag `.49` 独立复测）

新一轮试用（同 tag `v0.3.0-trial.49`、全新安装、端口 3186、`DSH_HOME=tests/homes/r20261207150000-bsk/w1`，同样 `a5sf-governed-member` + `whenOfficerUnavailable: hold`）复跑了同一条路径，把两条 control 的 **intent** 读出来了：

| 时间 | 事件 | control id | intent（命令） | 结果 |
| --- | --- | --- | --- | --- |
| 15:09:59 | 控制请求 | `ctrl-1ka1r2m0am9y2n05634uc0q9` / `case-0utf2gc153kbbt12bd4wm0q2` | `pwd` | — |
| 15:10:40 | 人：允许 | 同上 | — | **`pwd` 真的执行了**：`pwd: .../w1/trial-workspace`，`exit code: 0`，输出 `./`、`../` |
| 15:10:43 | 控制请求 | `ctrl-1moybfr195fmoe13irjcp07n` / `case-0zwhgup11fqkfk0jpndff1ew` | `ls -1ap .; echo "EXIT:$?"` | 这是**下一条命令**的新审批 |
| 15:11:46 | 人：拒绝 | 同上 | — | Worker 收到 `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-1moybfr..." is deny; the call is refused` |

也就是说：**allow 是生效的**（被批准的那条 `pwd` 有 `exit code: 0` 的真实输出），3 秒后冒出来的新卡片不是「同一条 admission 重放」，而是**同一个 work unit 里的下一条 bash 命令各自要一次人裁决**。上一轮之所以判成「批准不生效」，是因为当时没有核对第二条 control 的 intent，只看到「又出现一个待裁决」+「被挡住的命令没执行」。

## 仍成立的部分（用户可见的坑）

1. **批准后没有任何执行反馈**：点「允许」后界面只多一条 `控制裁决 ... allow 允许`，用户看不到「刚才那条命令已执行、退出码 0」，紧接着又是一张新的待裁决卡片 —— 观感上非常像「刚点的允许没生效」。
2. **卡片不显示是哪条命令**：治理介入卡片只有 `approval · open · wait-for-response` / `leader → leader` / `kind=operation · operationFingerprint=sha256:…`，具体命令只在未渲染的 `reviewPayload` JSON 里（这条已在 #870 记录）。
3. 一个 work unit 里包含多条 shell 命令时，用户会在几秒内连续收到多张几乎一样的卡片，没有任何「第 2/3 条」的进度提示。

## 建议

本条按「误判」处理（可关闭），保留记录即可；上面 1/2/3 的可操作部分归到 #870（卡片不显示命令/指纹）与新的 #876（重启后裁决不恢复执行）即可。

## 证据

`dev/agent-workflow/evidence/r20261207150000-bsk-trial/`：`vom/C3-hold-notice.txt`、`vom/C5-after-allow.txt`、`vom/C6-second-ask.txt`、`vom/C9-after-deny-result.txt`、`logs/C-delegation-timeline.txt`、`logs/F2-F3-notice-inventory.txt`
