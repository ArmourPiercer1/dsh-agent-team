# `run-ledger` 的结论与摘要（原文件 `run-ledger.jsonl`）

- **为什么没有原文件**：2026-11-27 之后新增的 `*.jsonl` 属于「逐字批量运行输出」，`scripts/eb3-evidence-guard.mjs` 的 `EVIDENCE_VERBATIM_ARTIFACT` 判红（合并门 `ci-integration` 实测）。按该规则的指引，这里提交**结论 / 索引 / 摘要（digest）**，批量原文留在被 gitignore 的本地内容寻址库。
- **digest**：`sha256:b301676c0093a63a756030c9baba48972238883f7847fdabef2e6afe1539153a`
- **bytes**：1646
- **rows**：4
- **本地 blob**（不入库）：`.artifacts/evidence/blobs/b3/b301676c0093a63a756030c9baba48972238883f7847fdabef2e6afe1539153a`（repo 公共根下）
- **它是谁**：a5sf-shell-task-live（`team_shell_task` 在已启动 Host 上的两轮 boot：intent + 每轮启动行）
- **怎么重建**：原文可由同一 driver 重跑得到；重跑后 `sha256sum` 必须等于上面的 digest，否则说明驱动或世界有漂移。

## 行索引（逐行摘要，字段与原文同名，未改写值）

| at | runId | phase | world | headCommit | kind |
| --- | --- | --- | --- | --- | --- |
| `2026-12-11T13:30:09.260Z` | `a5sf-shell-task-live-2026-12-11T13-30-09-223Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `7b7a804bd1792289b614460cb1ccec36e36c2c7f` | `budget-intent` |
| `2026-12-11T13:30:10.793Z` | `a5sf-shell-task-live-2026-12-11T13-30-09-223Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T13-30-09Z` | `` | `` |
| `2026-12-11T13:30:23.415Z` | `a5sf-shell-task-live-2026-12-11T13-30-23-381Z-b2` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `7b7a804bd1792289b614460cb1ccec36e36c2c7f` | `budget-intent` |
| `2026-12-11T13:30:23.425Z` | `a5sf-shell-task-live-2026-12-11T13-30-23-381Z-b2` | `a5sf-shell-task-live-boot2` | `u5u5a5sfsub1-20261211T13-30-23Z` | `` | `` |
