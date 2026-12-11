# docs-replica-232 — 本轮文档线的证据

**Date:** 2026-12-11. **Branch:** `docs/doc-management-system-232`. **PR:** #902 (draft).
**Base:** `origin/master` = `f83bd281f` (fetched before the round; `git merge-base --is-ancestor f83bd281f HEAD` = 0).
**Worktree:** `.worktrees/docs-replica-232`. **Transcript:** [`gates.txt`](./gates.txt).

这个目录存在的原因是：本轮的交付物是文档，而文档改动最容易「说得比证得多」。所以这里只放
可以逐行复核的机器输出，以及一份**明确写出来的边界**（§4）——它不是「做完了」的证明。

## 1. 本轮三件事，各自落在哪个文件

| 交付物 | 落点 | 说明 |
| --- | --- | --- |
| 历史文档迁移对照与修订 | `docs/correspondence/data/correspondence-{p,s}.tsv` + `docs/correspondence/COVERAGE.md` | 33 条 `B` 行的取代链与落点补齐，覆盖表按 TSV 重算 |
| 中心文档对照核心设计语义 | `docs/design/06-core-design-specification.md`、`docs/design/27-*.md`、`dev/engineering/core-spec-control.md` §2 R2 / §3 C1–C9 | `06` 是本轮之后产品形态的唯一权威；C1–C9 九条冲突逐条给「裁决 + 依据文件 + 被取代版本」 |
| 代码缺口检查与登记 | `dev/engineering/design-code-gap-register.md` | GAP-01…GAP-07，口径（四类型 / 三级严重度 / 四态）在 §1，逐条证据在 §3 |

本轮**没有**改产品行为。除文档外动过的东西只有三处，都是让门变绿的必要修复，各有独立提交：
`scripts/verify-design-anchors.mjs` 去掉一个多余转义（eslint `no-useless-escape`）、
`packages/client/composition-shim` 与 `packages/runtime/dist` 的 install-surface 重建
（`packages/contracts/src/index.ts` 的注释改路径后未重建）、
`scripts/dispatch-tests.mjs` 与 `scripts/test-catalog.test.mjs` 里对文档门那条 CI 腿的 parity 声明。

## 2. 机器面（head `6e98ea704` 上实测，逐行原文见 `gates.txt`）

| 门 | 判定 |
| --- | --- |
| `verify-md-wrap` | 16 file(s) checked, no hard-wrapped paragraphs |
| `verify-md-links` | 318 file(s) checked, all relative cross-links resolve |
| `verify-doc-refs` | 1841 file(s) checked, all documentation references resolve |
| `verify-design-anchors` | 25 file(s), 7922 citation(s), **0 error(s)**, 553 warning(s) |
| `verify-doc-budgets` | 14 budgeted docs within ceiling |
| `verify-translation-pairing` | 2 pair(s) checked, all consistent |
| `verify-core-spec` | `DSH-CORE-SPEC-VERDICT verdict=pass rev=2 conflicts=9 open=1` |
| `check-temporary-markers` | `verdict=pass markers=8 files=936 occurrences=26431 baseline_files=936 new=0 stale=0 violations=0` |
| `docs-probe --worktree-only` | `blocking=0 non_blocking=0 advisories=1 contracts=20 pairs compared` |
| `docs-sync --check` | `docs=251 notes=4 plans=153(0 declaring) findings=0 blocking=0 contracts=20 pairs compared` |
| `node --test scripts/test-catalog.test.mjs` | `tests 28 / pass 28 / fail 0` |
| `lint-identities --diff <baseline>` | `baseline …: 76 distinct; new 0, resolved 13` |

## 3. CI（草稿态 L1）

| head | run | 结果 |
| --- | --- | --- |
| `e9397bcd0` | 48690999126 | `ci-fast` / `ci-integration` / `ci-security` pass；`ci-product` fail（`lint-identities` 报 `scripts/verify-design-anchors.mjs` 的 `no-useless-escape`，已修） |
| `6e98ea704` | 48691938612 | 四层全绿 + `ci-required-deferred` pass、`pr-gate` pass；`ci-required` fail 仅因子 `ci-census:skipped`、`pr-settlement-gate` fail 仅因尚无 dated settlement——两者是草稿态的**正常形态**（`ROUTER_RULES.md` §10.10.1 / R-DRAFT-1 C1–C7） |

L2（`ci-census` 真跑）在 `gh pr ready` 之后才会发生，本文件写作时尚未发生；
它对应的 run id 与判定行记在 PR #902 的 dated settlement 评论里（§10.9 要求的是「run id 与判定行」两件都在，不要求都在同一个文件里）。

## 4. 边界（不得读成「文档与代码已经一致」）

1. **缺口登记是静态阅读，不是运行期验证。** GAP-01…GAP-07 全部来自读源码与读文档，没有一条跑过真实团队；行号基线是提交 `268be6e04`，读时若与当前树不符，按「行号漂移、语义未变」处理，不得反推为「已修」。
2. **严重度被主动下调，理由写在登记册里。** GAP-05 与 GAP-06 由审计子代理提为 `high`，本轮改为 `medium`：GAP-05 不新增授权、仍受 `teamHardEnvelope` 限制；GAP-06 的 actor 是插件内最高权限面，不是无权限入口。下调本身是可被 owner 推翻的判断，登记册 §1.3 与 §4 都写了。
3. **`已修` 只对两条成立，且不改写历史。** GAP-02（C1b 锚点）与 GAP-03/04 之外的文档侧修正都只加标注/改锚点；设计文档正文的历史版本按只追加纪律保留。
4. **对应性台账是已发布结果，不复跑。** `correspondence-p.tsv`（17127 单元）/ `-s.tsv`（13017）由 `aggregate.py` 生成，该脚本在本环境不可重跑；TSV 与 `COVERAGE.md` 是同一批事实的两处落点，冲突时以 TSV 为准。
5. **文档门只核结构。** 它们能证伪「链接断了 / 锚点漂了 / 预算超了 / 标记新增」，不能证明「正文那句话是对的」；语义等价仍是 Contract Owner 的判断。
6. **无独立 review 席位。** 本轮没有第二个代理对整份 PR 做过对抗式复核（缺口登记册那一批有审计子代理的独立结论，范围仅限缺口）。这一点在 settlement 里如实披露，不用「已审」冒充。
