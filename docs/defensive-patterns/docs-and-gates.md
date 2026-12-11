# 域页：文档与门禁

> 域 = 文档本身与守着文档的门禁脚本。这里的规则在**改文档**的评审里执行；写代码的评审用 [ledger-and-projection.md](ledger-and-projection.md) 与 [closed-sets-and-guards.md](closed-sets-and-guards.md)。标记基线类的集合等式判据在通用页 D5，这里只写它与文档改动的关系。

## G1 锚点行号是亲手读过的行

**规则**：文档里的 `path:line` 必须是作者亲自读过的行，写完回读核对；行号漂移按缺陷处理，不按"排版误差"处理。

**判据**：新增或修改锚点，必须能在目标文件那一行读到引用文字所述内容；区间不得倒置；文件不存在时写明不存在，不给行号。

**反例**：先按记忆写 `:216` 再补内容，实际那一行是另一段 —— 引用看起来齐备，审阅者按行号找不到任何对应物。

**机器面**：`scripts/verify-design-anchors.mjs`（存在性、行号范围、区间方向；另有 `ANCHOR_BLANK_START`、`ANCHOR_HEADING_ONLY` 等警告族）。

**证据**：`docs/design/CANON.md:39-49`。

## G2 历史层只追加

**规则**：归档与日志层只追加、不改写：`docs/plans/finished/**`、`docs/plans/memo/**`、`dev/agent-workflow/evidence/**`、`SESSION_ROUTER_LOG.md`、`docs/STATUS.md` 的 dated 行。需要表态就在这些文件里**加标注**并指向新裁决，不动正文。

**判据**：diff 里出现删除行、正文改写、行序调整即红；新裁决要么进 `docs/design/`，要么作为一条追加的 dated 条目。

**反例**：为了"保持一致"把归档计划里的旧结论改写成新结论 —— 历史与证据同时消失，冲突程序失去可比对的两端。

**机器面**：`scripts/check-append-only-log.mjs`（base 字节必须是 head 的精确前缀，截断与重排分别报 `LOG_TRUNCATED_OR_REWRITTEN`、`LOG_REORDERED_OR_REWRITTEN`）。

**证据**：`docs/design/00-authority-and-generations.md:285-313`、`AGENTS.md:45`。

## G3 预算只降不升，抬顶要先移走或压缩

**规则**：已冻结的词数上限不得上涨；超顶先移走属于别层的内容，再压缩本层内容；确实需要更高上限时，先完成移走／压缩，再同时改 `budgets` 与 `frozen` 并在变更说明里交代理由。

**判据**：diff 只抬 `budgets` 不抬 `frozen` 即红（棘轮拒绝）；抬 `frozen` 而没有同一次改动里的移走／压缩即红；目标值应留至少 5% 余量。

**反例**：为了塞进新段落直接把上限从 3350 抬到 4000 —— 上限变成"当前实测值的镜像"，护栏失去意义。

**机器面**：`scripts/verify-doc-budgets.mjs`（`BUDGET_EXCEEDED`、`BUDGET_FROZEN_RAISED`）。

**证据**：`scripts/doc-budgets.manifest.json` 的 `_frozen_note`、`_calibration_note`。

## G4 迁移与扫描范围同一次改动

**规则**：把一个文件迁进分层目录，就在**同一次改动**里把它从 `scripts/doc-standard.scope.json` 的 `legacy` 挪进 `include`；新目录建起来的那次改动同时登记它的预算上限。

**判据**：新目录里有文件而 scope 仍把它列在 `legacy` 即红 —— 门禁根本没扫它，"全绿"是假绿。反方向也判红：`include` 指向不存在的目录。

**反例**：先把十几份文档搬进新目录、下一轮再改 scope —— 中间态的门禁通过率与文档质量无关。

**机器面**：六个门禁脚本共用 `scripts/doc-standard.scope.json`；`verify-doc-budgets.mjs` 对未登记文件报 advisory 计数。

**证据**：`scripts/doc-standard.scope.json`、`docs/AGENTS.md` 的「仓库引用」节。

## G5 一段一物理行，链接只在目标存在时写

**规则**：正文段落一个物理行写完，换行交给编辑器软换行；markdown 链接只在目标确实存在时写，不确定就写纯文本路径。

**判据**：段落内出现硬换行即红；相对链接指向不存在的文件即红。表格、代码块、列表结构不受软换行要求约束。

**反例**：把一行长段落手折成五行"便于阅读"，下一次改动只改其中一行，diff 看起来像改了一个词 —— 评审失去整段上下文。

**机器面**：`scripts/verify-md-wrap.mjs`、`scripts/verify-md-links.mjs`、`scripts/verify-translation-pairing.mjs`（双语对结构镜像）。

**证据**：`docs/AGENTS.md` 的「写作规则」节。
