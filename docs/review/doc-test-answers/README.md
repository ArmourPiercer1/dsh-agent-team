# 试卷交付物索引

本目录是 `docs/review/dsh-agent-team-doc-test.md` 的交付物落点。试卷第六部分要求 A–E 五件，逐件对应如下。

| 交付物 | 内容 | 落点 |
| --- | --- | --- |
| **A 中心设计文档集** | 唯一权威设计集，22 篇编号正文 + 入口 + 引用契约 | `docs/design/`（入口 `docs/design/README.md`，引用契约 `docs/design/CANON.md`） |
| **B 语义追踪矩阵** | 逐条产品语义的权威文档、章节、相关原始文档、状态与证据 | `docs/correspondence/MATRIX.tsv`（数据）+ `docs/correspondence/MATRIX.md`（口径与分布） |
| **C 文档冲突与清理报告** | 五类必查项的判定、4 条冲突的五栏记录、10 组易误读并列、本轮清理与剩余项 | `docs/review/doc-test-answers/C-conflicts.md` |
| **D 逐题答案** | 第一至第四部分逐题作答，每题给依据行号与可答性判定 | `docs/review/doc-test-answers/D-answers.md`（一、二、四部分）+ `part3-governance.md`（三部分） |
| **E 未决设计清单** | 已确定 / 待用户裁决 / 明确不属于当前版本三档，逐项给最晚裁决日期与出处 | `docs/review/doc-test-answers/E-open-designs.md` |

## 对应性核查（本轮的判定基础）

"中心文档涵盖了历史裁决"这句话本身不可判定。可判定的是逐段对读，台账在 `docs/correspondence/`：契约 `README.md`、覆盖统计 `COVERAGE.md`、逐段明细 `data/correspondence-p.tsv` / `-s.tsv`（共 30,144 个行为段单元，全部判过）。判为"应补"的 544 条已写进 `docs/design/` 各篇的「附录 G 对应性补充」。

## 独立作答

`independent-answer.md` 是一个**只读 `docs/design/`**、未接触本目录任何其他文件、也未读试卷第五至第七部分的独立代理，在同一份试卷第一至第四部分上的作答。它不是交付物的一部分，是给阅卷人对照"读者只拿中心文档集能答成什么样"的实测样本。

## 证据边界

- 本目录的判定不构成设计裁决；裁决在 `docs/design/`，冲突与缺口登记只做定位。
- 所有 `path:line` 以 2026-12-10 的本 worktree 版本为准，文档改版后会漂移。
- 独立作答的代理与本目录其他文件在时间上隔离，但它与出题方共享同一份 `docs/design/`；因此它测得的是"文档可答性"，不是"文档正确性"。
