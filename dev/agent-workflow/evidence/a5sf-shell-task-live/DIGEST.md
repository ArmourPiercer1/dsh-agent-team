# `run-ledger` 的结论与摘要（原文件 `run-ledger.jsonl`）

- **为什么没有原文件**：2026-11-27 之后新增的 `*.jsonl` 属于「逐字批量运行输出」，`scripts/eb3-evidence-guard.mjs` 的 `EVIDENCE_VERBATIM_ARTIFACT` 判红（合并门 `ci-integration` 实测）。按该规则的指引，这里提交**结论 / 索引 / 摘要（digest）**，批量原文留在被 gitignore 的本地内容寻址库。
- **digest**：`sha256:f6486e18de43197cdc85546fa60814587828d5161dbc9058cbdc8e5fb8be2f35`
- **bytes**：18929
- **rows**：46
- **本地 blob**（不入库）：`.artifacts/evidence/blobs/f6/f6486e18de43197cdc85546fa60814587828d5161dbc9058cbdc8e5fb8be2f35`（repo 公共根下）
- **它是谁**：a5sf-shell-task-live（`team_shell_task` 在已启动 Host 上的两轮 boot：intent + 每轮启动行）
- **怎么重建**：原文可由同一 driver 重跑得到；重跑后 `sha256sum` 必须等于上面的 digest，否则说明驱动或世界有漂移。

## 行索引（逐行摘要，字段与原文同名，未改写值）

| at | runId | phase | world | headCommit | kind |
| --- | --- | --- | --- | --- | --- |
| `2026-12-11T07:42:32.291Z` | `a5sf-shell-task-live-2026-12-11T07-42-32-254Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T07:42:33.825Z` | `a5sf-shell-task-live-2026-12-11T07-42-32-254Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T07-42-32Z` | `` | `` |
| `2026-12-11T07:52:53.589Z` | `a5sf-shell-task-live-2026-12-11T07-52-53-557Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T07:52:55.119Z` | `a5sf-shell-task-live-2026-12-11T07-52-53-557Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T07-52-53Z` | `` | `` |
| `2026-12-11T07:59:26.559Z` | `a5sf-shell-task-live-2026-12-11T07-59-26-523Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T07:59:28.082Z` | `a5sf-shell-task-live-2026-12-11T07-59-26-523Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T07-59-26Z` | `` | `` |
| `2026-12-11T08:00:35.075Z` | `a5sf-shell-task-live-2026-12-11T08-00-35-039Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:00:36.604Z` | `a5sf-shell-task-live-2026-12-11T08-00-35-039Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-00-35Z` | `` | `` |
| `2026-12-11T08:13:19.280Z` | `a5sf-shell-task-live-2026-12-11T08-13-19-243Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:13:20.813Z` | `a5sf-shell-task-live-2026-12-11T08-13-19-243Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-13-19Z` | `` | `` |
| `2026-12-11T08:14:14.779Z` | `a5sf-shell-task-live-2026-12-11T08-14-14-743Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:14:16.311Z` | `a5sf-shell-task-live-2026-12-11T08-14-14-743Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-14-14Z` | `` | `` |
| `2026-12-11T08:14:57.280Z` | `a5sf-shell-task-live-2026-12-11T08-14-57-244Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:14:58.812Z` | `a5sf-shell-task-live-2026-12-11T08-14-57-244Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-14-57Z` | `` | `` |
| `2026-12-11T08:16:10.738Z` | `a5sf-shell-task-live-2026-12-11T08-16-10-687Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:16:12.269Z` | `a5sf-shell-task-live-2026-12-11T08-16-10-687Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-16-10Z` | `` | `` |
| `2026-12-11T08:17:09.756Z` | `a5sf-shell-task-live-2026-12-11T08-17-09-716Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:17:11.287Z` | `a5sf-shell-task-live-2026-12-11T08-17-09-716Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-17-09Z` | `` | `` |
| `2026-12-11T08:18:26.906Z` | `a5sf-shell-task-live-2026-12-11T08-18-26-871Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:18:28.437Z` | `a5sf-shell-task-live-2026-12-11T08-18-26-871Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-18-26Z` | `` | `` |
| `2026-12-11T08:19:24.923Z` | `a5sf-shell-task-live-2026-12-11T08-19-24-889Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:19:26.453Z` | `a5sf-shell-task-live-2026-12-11T08-19-24-889Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-19-24Z` | `` | `` |
| `2026-12-11T08:21:02.629Z` | `a5sf-shell-task-live-2026-12-11T08-21-02-591Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:21:04.158Z` | `a5sf-shell-task-live-2026-12-11T08-21-02-591Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-21-02Z` | `` | `` |
| `2026-12-11T08:22:28.466Z` | `a5sf-shell-task-live-2026-12-11T08-22-28-432Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:22:29.997Z` | `a5sf-shell-task-live-2026-12-11T08-22-28-432Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-22-28Z` | `` | `` |
| `2026-12-11T08:27:39.562Z` | `a5sf-shell-task-live-2026-12-11T08-27-39-529Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:27:41.093Z` | `a5sf-shell-task-live-2026-12-11T08-27-39-529Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-27-39Z` | `` | `` |
| `2026-12-11T08:28:27.632Z` | `a5sf-shell-task-live-2026-12-11T08-28-27-594Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:28:29.163Z` | `a5sf-shell-task-live-2026-12-11T08-28-27-594Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-28-27Z` | `` | `` |
| `2026-12-11T08:34:21.736Z` | `a5sf-shell-task-live-2026-12-11T08-34-21-703Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:34:23.267Z` | `a5sf-shell-task-live-2026-12-11T08-34-21-703Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-34-21Z` | `` | `` |
| `2026-12-11T08:38:08.157Z` | `a5sf-shell-task-live-2026-12-11T08-38-08-123Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:38:09.687Z` | `a5sf-shell-task-live-2026-12-11T08-38-08-123Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-38-08Z` | `` | `` |
| `2026-12-11T08:46:06.419Z` | `a5sf-shell-task-live-2026-12-11T08-46-06-384Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:46:07.949Z` | `a5sf-shell-task-live-2026-12-11T08-46-06-384Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-46-06Z` | `` | `` |
| `2026-12-11T08:53:53.151Z` | `a5sf-shell-task-live-2026-12-11T08-53-53-114Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:53:54.684Z` | `a5sf-shell-task-live-2026-12-11T08-53-53-114Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-53-53Z` | `` | `` |
| `2026-12-11T08:54:28.549Z` | `a5sf-shell-task-live-2026-12-11T08-54-28-512Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:54:30.078Z` | `a5sf-shell-task-live-2026-12-11T08-54-28-512Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T08-54-28Z` | `` | `` |
| `2026-12-11T08:54:41.734Z` | `a5sf-shell-task-live-2026-12-11T08-54-41-696Z-b2` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `8e5c1f504` | `budget-intent` |
| `2026-12-11T08:54:41.744Z` | `a5sf-shell-task-live-2026-12-11T08-54-41-696Z-b2` | `a5sf-shell-task-live-boot2` | `u5u5a5sfsub1-20261211T08-54-41Z` | `` | `` |
| `2026-12-11T10:09:50.061Z` | `a5sf-shell-task-live-2026-12-11T10-09-50-023Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `c312e5166` | `budget-intent` |
| `2026-12-11T10:09:51.592Z` | `a5sf-shell-task-live-2026-12-11T10-09-50-023Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T10-09-50Z` | `` | `` |
| `2026-12-11T10:10:03.363Z` | `a5sf-shell-task-live-2026-12-11T10-10-03-324Z-b2` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `c312e5166` | `budget-intent` |
| `2026-12-11T10:10:03.373Z` | `a5sf-shell-task-live-2026-12-11T10-10-03-324Z-b2` | `a5sf-shell-task-live-boot2` | `u5u5a5sfsub1-20261211T10-10-03Z` | `` | `` |

## 读了这张表能得到的事实

- 每一次启动都有 `budget-intent` 行在前、启动行在后，二者都带 `recordClass: DEV-LIVE` 与 `grantId`——授权链在本文件里可见，而不是只写在 README 里。
- `headCommit` 列把每条记账钉在当时那个提交上；README 引用的 `allow=1 / consumed=1` 等结论来自同一轮的 team ledger，不在这张表里。
