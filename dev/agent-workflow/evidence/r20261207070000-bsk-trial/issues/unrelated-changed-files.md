# [trial.48][rc.5] 团队会话把「别的进程刚写的仓库文件」列进「本轮改动」：Leader 的回复下面挂着本轮 evidence 截图/VOM 的改动卡片

## 环境
- host: `tests/deepseek-harness-next` = DSH **0.2.2-rc.5** (`9c2670d3bc`)
- plugin: `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48` (peel `3f7fa25eb`)
- 蓝图 `trial-team` rev 4 + preset `a5sf-governed-member`，DSH_HOME `tests/homes/r20261207070000-bsk/w1`，团队默认工作区 `…/w1/trial-workspace`

## 复现步骤（真实浏览器）
1. 建团队并让 Leader 用 `team_delegate` 跑一个 `bash` 任务（`echo hello-trial`，Officer allow）。
2. 在本轮之外、由**试用工具链（不是团队 agent）**在仓库里写文件：浏览器自动化每次截图/VOM 都会写
   `dev/agent-workflow/evidence/r20261207070000-bsk-trial/screens/*.png`、`vom/*.txt`。
3. 看 Leader 那条回复下方的改动区。

## 实际看到什么
Leader 的回复下面出现「在侧边栏查看本轮改动」，展开后是一串**团队根本没碰过**的文件：

```
查看 ../../../../../dev/agent-workflow/evidence/r20261207070000-bsk-trial/screens/C2-after-send-20s.png 的改动
查看 ../../../../../dev/agent-workflow/evidence/r20261207070000-bsk-trial/vom/C2-after-send-20s.txt 的改动
…（另一处回复下同样列出 G3-hold-team-tab.png / G4-after-hold-deny.png / G6-hold-deny-conversation.png / G2-after-hold-ask.txt，共 8 个）
```

这些文件全部在 `dev/agent-workflow/evidence/...` 下，**不在**团队会话的 `trial-workspace` 里，也不是 Worker/Leader 的工具调用产生的（Worker 只执行了 `echo hello-trial` / `echo hold-deny`，没有写任何文件）。它们是浏览器自动化进程在时间窗内写的文件。

## 期望
- 「本轮改动」只应包含**该 agent 的工具调用**实际写入的文件；
- 至少应限定在会话工作区（`trial-workspace`）内，而不是把时间窗内任何进程在仓库里写的文件都算进来；
- 若确实无法归属，就不该显示「查看…的改动」，否则用户会以为团队成员改写了自己的证据文件/源码。

## 证据
- `vom/C4-delegate-final.txt` 第 53–58 行、第 111–121 行：两处「在侧边栏查看本轮改动」+ 逐文件「查看 … 的改动」条目，路径全部指向本轮 evidence 目录
- `screens/C4-delegate-final.png`：截图里可见
- 对照：Worker 的 `生命周期` 事件（`vom/C3c-team-tab.txt` 第 107 行）只有 `echo hello-trial` 的命令结果，没有任何写文件动作

## 影响
- 用户看到「团队改了这些文件」是错的，可能误以为成员动了源码或证据；
- 本轮之前也观察到过一个**幻影**单文件改动卡（指向 `vom/C1-after-ask-8s.txt`，但该文件 mtime 根本没变），怀疑同源（时间窗 + 外部写入），本次是稳定复现版本。

## 范围备注
- 改动归属/文件监听的实现可能在宿主（`apps/web` 的 workspace 变更面）而非 team 插件；但现象出现在团队会话里，且与团队工作区边界不一致（工作区是 `trial-workspace`，列出的文件在工作区外）。
- 测量宿主为 rc.5（rc.2 受治 boot 不可用，见 #857）。
