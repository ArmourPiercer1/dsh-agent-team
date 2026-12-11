# `run-ledger` 的结论与摘要（原文件 `run-ledger.jsonl`）

- **为什么没有原文件**：2026-11-27 之后新增的 `*.jsonl` 属于「逐字批量运行输出」，`scripts/eb3-evidence-guard.mjs` 的 `EVIDENCE_VERBATIM_ARTIFACT` 判红（合并门 `ci-integration` 实测）。按该规则的指引，这里提交**结论 / 索引 / 摘要（digest）**，批量原文留在被 gitignore 的本地内容寻址库。
- **digest**：`sha256:e1728d53bea4314bb118b9cc24a83bf47e5730131afe4125e85eb8f57d6921fa`
- **bytes**：4145
- **rows**：10
- **本地 blob**（不入库）：`.artifacts/evidence/blobs/e1/e1728d53bea4314bb118b9cc24a83bf47e5730131afe4125e85eb8f57d6921fa`（repo 公共根下）
- **它是谁**：a5sf-shell-task-browser（浏览器生命周期轮：一次 intent + 一次 boot 的 DEV-LIVE 记账）
- **怎么重建**：原文可由同一 driver 重跑得到；重跑后 `sha256sum` 必须等于上面的 digest，否则说明驱动或世界有漂移。

## 行索引（逐行摘要，字段与原文同名，未改写值）

| at | runId | phase | world | headCommit | kind |
| --- | --- | --- | --- | --- | --- |
| `2026-12-11T09:29:32.687Z` | `a5sf-shell-task-browser-2026-12-11T09-29-32-612Z` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `c312e5166` | `budget-intent` |
| `2026-12-11T09:29:32.732Z` | `a5sf-shell-task-browser-2026-12-11T09-29-32-612Z` | `a5sf-shell-task-browser-boot1` | `u5u5a5sfsub1-20261211T09-29-32Z` | `` | `` |
| `2026-12-11T10:21:06.363Z` | `a5sf-shell-task-browser-2026-12-11T10-21-06-299Z` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `2d83c1b0b` | `budget-intent` |
| `2026-12-11T10:21:06.403Z` | `a5sf-shell-task-browser-2026-12-11T10-21-06-299Z` | `a5sf-shell-task-browser-boot1` | `u5u5a5sfsub1-20261211T10-21-06Z` | `` | `` |
| `2026-12-11T10:47:51.592Z` | `a5sf-shell-task-browser-2026-12-11T10-47-51-547Z` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `2d83c1b0b` | `budget-intent` |
| `2026-12-11T10:47:51.634Z` | `a5sf-shell-task-browser-2026-12-11T10-47-51-547Z` | `a5sf-shell-task-browser-boot1` | `u5u5a5sfsub1-20261211T10-47-51Z` | `` | `` |
| `2026-12-11T10:48:55.420Z` | `a5sf-shell-task-browser-2026-12-11T10-48-55-376Z` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `2d83c1b0b` | `budget-intent` |
| `2026-12-11T10:48:55.462Z` | `a5sf-shell-task-browser-2026-12-11T10-48-55-376Z` | `a5sf-shell-task-browser-boot1` | `u5u5a5sfsub1-20261211T10-48-55Z` | `` | `` |
| `2026-12-11T10:55:03.871Z` | `a5sf-shell-task-browser-2026-12-11T10-55-03-825Z` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `2d83c1b0b` | `budget-intent` |
| `2026-12-11T10:55:03.912Z` | `a5sf-shell-task-browser-2026-12-11T10-55-03-825Z` | `a5sf-shell-task-browser-boot1` | `u5u5a5sfsub1-20261211T10-55-03Z` | `` | `` |

## 读了这张表能得到的事实

- 每一次启动都有 `budget-intent` 行在前、启动行在后，二者都带 `recordClass: DEV-LIVE` 与 `grantId`——授权链在本文件里可见，而不是只写在 README 里。
- `headCommit` 列把每条记账钉在当时那个提交上；README 引用的 `allow=1 / consumed=1` 等结论来自同一轮的 team ledger，不在这张表里。
