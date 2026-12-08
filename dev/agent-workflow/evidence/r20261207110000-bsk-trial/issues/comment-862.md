## .49 真机复验（`r20261207110000-bsk-trial`，rc.5）

**耐久控制这一半是通过的**：让 Worker 的 bash 请求在 Officer 归档后走 `officer-availability-unconfirmed` hold（`ctrl-1jeqd3x1wgjwpc101g77z1lo`），然后 kill 掉 3190 的宿主进程、用同一 `DSH_HOME` 同端口重启（token 变化，`[dsh-agent-team] remote mount: MOUNTED channel=/team-remote` 重新出现）。重启后：

- 治理介入面板仍列出该 pending 请求，`允许 / 升级 / 拒绝` 三个动作都在；
- 成员行 `已激活 暂无动作 1 项待裁决`、团队坞 `团队 1 已激活 · 1 待裁决`；
- 会话历史完整（轮次计数器连续）。

见 `logs/D-persistence.txt`、`vom/D2-after-restart-home.txt`、`vom/D3-after-restart-team.txt`。

**仍然不通过的是提问卡片这一半**：重启前 Leader 抛出的那个「你希望怎么处理？」卡片，重启后被渲染成 `已跳过`（`vom/D2-after-restart-home.txt:164-168`），用户没有回答过它，也没有"待回答 1 项"的提示；耐久控制还活着，但问题本身丢了。

另外本轮徽标措辞复验通过：团队面板 `leader · 1 已激活` / `Worker · 0 已激活`，团队坞 `团队 1 已激活 · 1 待裁决`，未出现 `运行中` / `{n} 活跃`（`logs/F1-badge-wording.txt`）。
