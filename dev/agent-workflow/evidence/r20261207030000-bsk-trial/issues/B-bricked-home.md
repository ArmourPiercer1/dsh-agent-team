## 现象（真实 boot，非推断）

受治 trial 第一次启动失败后（原因见关联 issue：rc.2 上 Officer 准入 `NETWORK_UNCONFINED_REALM`），**同一个 `DSH_HOME` 从此永久不可再用**：

- `storages/team_domain.json`：`team_sessions` = **0**，`member_instances` = **0**，`session_bindings` = 0，`ledger` = 0，只剩 1 条 `phase: "PREPARED"` 的 `provision-member-instance` operation；
- 但会话存储里已经落下 anchor 会话文件：
  `sessions/--home-…-trial-workspace--/team-root/session.v4.jsonl.zstd`
- 之后每次启动都得到：

```
[dsh-agent-team] bootstrap FAILED: SessionAlreadyExistsError: session "team-root" already exists
  at Proxy.create (.../session-persistence-jsonl/lib/index.js:2438:114)
[dsh-agent-team] REMEDY: the Team data unit 'team_domain' for this home is missing or empty,
  but the anchor session 'team-root' still exists under <DSH_HOME>/sessions, so the host
  cannot recreate it. Restore the unit from your copy or backup, or start with a fresh empty
  DSH_HOME. Do not delete the session store to work around this — it holds every conversation
  in this home.
```

用户没有任何"副本/备份"可恢复（这是首次启动），按提示只能**丢弃整个 home**、重新安装。复活路径也没有：团队会话从来没有被提交，UI 里也没有团队可操作。

## 复现步骤

1. 全新 `DSH_HOME`，按 TRIAL-GUIDE §3+§4 装 `v0.3.0-trial.48`（rc.2 宿主）。
2. 第一次 `dsh web --port <318x>`：触发 `bootstrap FAILED`（Officer 准入拒绝）。
3. 停止宿主，再启动同一个 `DSH_HOME`：`SessionAlreadyExistsError: session "team-root" already exists`。
4. 再启动 N 次，错误不变；`team_sessions` 始终 0 行。

本轮在 w1 / w4 两个全新 home 上得到同一形状（2/2），`REMEDY` 文本逐字相同。

## 期望 vs 实际

- 期望：一次失败的团队初始化要么**原子回滚**（anchor 会话也撤掉，下一次 boot 等同全新），要么能自动收敛（检测到"空 unit + 已有 anchor"时重建/接管），并在 UI 上给出可执行的恢复动作。
- 实际：耐久层停在"半个团队"（anchor 已写、team unit 为空、operation 永久 `PREPARED`），`REMEDY` 只给"从备份恢复或换空 home"；对首次启动的用户来说两条都不可执行。

## 影响

- **一次失败的启动 = 一个孤立的 home**：用户必须删掉整个 `DSH_HOME` 重装（连同该 home 里其它会话/配置），且没有任何 UI 提示怎么做。
- 与关联 issue 叠加时，rc.2 用户按文档操作的第一分钟就会撞上：起不来 → 重启更坏 → 只能换 home。

## 关联

- 触发源：本目录 `A-rc2-governed-boot-network.md` 对应的 issue（rc.2 受治 boot 的 `NETWORK_UNCONFINED_REALM`）。
- 历史相邻：#831（anchor 会话缺失导致 boot 挂）、#835（stock 首启自建 team-root）、#836（写者锁误判）。

## 界面完全无感（真实浏览器，同一 w1 home 第三次启动）

bricked home 的 GUI 看起来一切正常：预览版说明弹窗 → 点「继续」→ 首页空态「探索未至之境」、`trial-workspace` / `标准模式`、输入框可用、`发送消息` [disabled]。
**没有团队区、没有任何错误、没有任何"团队层已死"的痕迹**（对照组 w2 正常 home 的首页有 `region "团队"`，bricked home 完全没有这一块）。

用户视角：装好了、启动了、界面正常，只是永远没有团队；等到想用团队时才发现唯一可行路径是**丢掉整个 home**。host 的 `bootstrap FAILED` 只出现在终端 stdout 里。

## 证据

- `.../logs/host-boot2.log`（`SessionAlreadyExistsError` + 原始 `REMEDY`）
- `.../logs/host-boot.log`、`.../logs/host-boot-w4-rc2.log`（第一跳）
- 耐久读数（w1）：`team_sessions 0 / member_instances 0 / session_bindings 0 / ledger 0 / operations 1 (PREPARED)`
- `.../logs/durable-summary-w1.txt`（耐久读数机器可复核）
- `.../logs/host-boot3-w1-rc2.log`（第三次启动，仍是 `SessionAlreadyExistsError`）
- `.../vom/A2-rc2-bricked-gui.txt` + `.../screens/A2-rc2-bricked-gui.png`（界面无感的对照证据）
- 与 #844 的区分：#844 是"被拒的 member.create 留下 PREPARED operation / 孤儿子会话"（多余痕迹，但 host 仍能启动）；本 issue 是**锚 root 会话与空 team unit 的错位让 host 再也起不来**，严重度更高一档。
- 与 #831 的区分：#831 是 `SessionPersistenceNotFoundError: session "team-root" not found`（锚缺失）；本 issue 恰好相反——`SessionAlreadyExistsError`（锚在、unit 空）。


