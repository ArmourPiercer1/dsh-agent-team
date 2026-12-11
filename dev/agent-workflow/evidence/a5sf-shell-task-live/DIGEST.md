# `run-ledger` 的结论与摘要（原文件 `run-ledger.jsonl`）

- **为什么没有原文件**：2026-11-27 之后新增的 `*.jsonl` 属于「逐字批量运行输出」，`scripts/eb3-evidence-guard.mjs` 的 `EVIDENCE_VERBATIM_ARTIFACT` 判红（合并门 `ci-integration` 实测）。按该规则的指引，这里提交**结论 / 索引 / 摘要（digest）**，批量原文留在被 gitignore 的本地内容寻址库。
- **digest**：`sha256:1e0627b11c4b5bbc6481fad9bcc6333f44e8202c6c705321f56280b8832c7e6a`
- **bytes**：1646
- **rows**：4
- **本地 blob**（不入库）：`.artifacts/evidence/blobs/1e/1e0627b11c4b5bbc6481fad9bcc6333f44e8202c6c705321f56280b8832c7e6a`（repo 公共根下）
- **它是谁**：a5sf-shell-task-live（`team_shell_task` 在已启动 Host 上的两轮 boot：intent + 每轮启动行）
- **怎么重建**：原文可由同一 driver 重跑得到；重跑后 `sha256sum` 必须等于上面的 digest，否则说明驱动或世界有漂移。
- **本 digest 钉住哪一轮**：`284b523fcd7c3dbabceecd1be393f3d7b29ca900`（2026-12-11 23:07 的 `--boots 2`）。`run-ledger.jsonl` 每次运行从空开始，因此本表只覆盖这一轮；更早两轮（`1d762c8e8` 的 `sha256:54d61281004b5b6c1ef79a83894c24c4e46589991543150407500caa90993733`、`7b7a804bd` 的前一轮）留在 git 历史与本目录 README §8/§9。

## 行索引（逐行摘要，字段与原文同名，未改写值）

| at | runId | phase | world | headCommit | kind |
| --- | --- | --- | --- | --- | --- |
| `2026-12-11T15:07:34.155Z` | `a5sf-shell-task-live-2026-12-11T15-07-34-120Z-b1` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `284b523fcd7c3dbabceecd1be393f3d7b29ca900` | `budget-intent` |
| `2026-12-11T15:07:35.688Z` | `a5sf-shell-task-live-2026-12-11T15-07-34-120Z-b1` | `a5sf-shell-task-live-boot1` | `u5u5a5sfsub1-20261211T15-07-34Z` | `` | `` |
| `2026-12-11T15:07:48.528Z` | `a5sf-shell-task-live-2026-12-11T15-07-48-491Z-b2` | `a5sf-read-dev-live-intent` | `intent:devlive-subprocess-1` | `284b523fcd7c3dbabceecd1be393f3d7b29ca900` | `budget-intent` |
| `2026-12-11T15:07:48.539Z` | `a5sf-shell-task-live-2026-12-11T15-07-48-491Z-b2` | `a5sf-shell-task-live-boot2` | `u5u5a5sfsub1-20261211T15-07-48Z` | `` | `` |
