# `run-ledger` 的结论与摘要（原文件 `run-ledger.jsonl`）

- **为什么没有原文件**：2026-11-27 之后新增的 `*.jsonl` 属于「逐字批量运行输出」，`scripts/eb3-evidence-guard.mjs` 的 `EVIDENCE_VERBATIM_ARTIFACT` 判红（合并门 `ci-integration` 实测）。按该规则的指引，这里提交**结论 / 索引 / 摘要（digest）**，批量原文留在被 gitignore 的本地内容寻址库。
- **digest**：`sha256:e35100c0a39792c50bf84099e5c7f51beadb596d1ab94d8a66376344495fc596`
- **bytes**：782
- **rows**：2
- **本地 blob**（不入库）：`.artifacts/evidence/blobs/e3/e35100c0a39792c50bf84099e5c7f51beadb596d1ab94d8a66376344495fc596`（repo 公共根下）
- **它是谁**：pty-percall-20261211/browser-e2e（首次 GUI E2E 的 intent + boot 两行）
- **怎么重建**：原文可由同一 driver 重跑得到；重跑后 `sha256sum` 必须等于上面的 digest，否则说明驱动或世界有漂移。

## 行索引（逐行摘要，字段与原文同名，未改写值）

| at | runId | phase | world | headCommit | kind |
| --- | --- | --- | --- | --- | --- |
| `2026-12-11T03:57:52.725Z` | `e-browser-gui-2026-12-11T03-57-52-691Z` | `a5sf-read-dev-live-intent` | `intent:devlive-fs-search-1` | `085d0e0f4` | `budget-intent` |
| `2026-12-11T03:57:52.757Z` | `e-browser-gui-2026-12-11T03-57-52-691Z` | `e-browser-gui-boot` | `u5u5a5sfdev1-20261211T03-57-52Z` | `` | `` |

## 读了这张表能得到的事实

- 每一次启动都有 `budget-intent` 行在前、启动行在后，二者都带 `recordClass: DEV-LIVE` 与 `grantId`——授权链在本文件里可见，而不是只写在 README 里。
- `headCommit` 列把每条记账钉在当时那个提交上；README 引用的 `allow=1 / consumed=1` 等结论来自同一轮的 team ledger，不在这张表里。
