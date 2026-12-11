# 域页：账本与投影

> 域 = 账本事实、投影折叠与客户端投影读取。通用的关闭集判据在 [closed-sets-and-guards.md](closed-sets-and-guards.md)，这里只写这个域的具体检查项。事故背景见 [2026-09-27 投影读取侧](../postmortem/2026-09-27-team-projection-recovery.md)。

## P1 一张事实表，两个类别表

**规则**：新增一条账本事实时，写入点、宿主类别表、客户端类别表三处在同一次改动里齐备；宿主表在 `projection-source`，客户端表在 `ledger-adapter`，两表对同一事实必须给出同一个类别。

**判据**：看到新的 `putEntry`／事实常量，就去两张表里各找一次；只改一张即红。客户端渲染层已有 `case '…'` 而类别表缺项的，属于典型半改状态 —— 行能渲染，摘要降级。

**反例**：`control-request-abandoned` 先有客户端渲染分支、后补类别表；中间态里该事实既让宿主投影读取抛错，又让客户端摘要算不出类别。

**机器面**：`packages/runtime/test/a4pr0a-fact-type-closed-set.test.ts`（对两张表同时断言）。

**证据**：`packages/runtime/src/plugin/projection-source.ts:323`、`packages/client/src/model/ledger-adapter.ts:89`。

## P2 八类是冻结闭集，不为新语义开第九类

**规则**：投影类别固定为八类，新语义并入最接近的既有类别并在注释里写清为什么；不许新增类别、不许改类别名。

**判据**：diff 触碰 `LEDGER_CATEGORIES` 或类别计数类型即红，唯一例外是 owner 明确裁决扩类（当前没有）。

**反例**：为授权事实新建 `grant` 类别会连带改动计数契约、UI 过滤器与既有 ledger 消费者，是一次数据面破坏。

**机器面**：`packages/contracts/src/projection/states.ts` 的八值声明（唯一来源）。

**证据**：`packages/contracts/src/projection/states.ts:224-242`、`packages/runtime/src/plugin/projection-source.ts:343`。

## P3 类别不是计数语义

**规则**：`byCategory` 是分类计数，不是业务计数；`control` 类别含授权事实，与"人工审批数"、"待裁决数"都不是同一个数，任何界面都不得把三者互相当作来源。

**判据**：看到 `byCategory.control` 被用来显示待裁决数即红；待裁决数的唯一来源是投影里的 `ledgerSummary.pendingControlCount`，Dock 直接读它，**不按行求和**。

**反例**：把 grant 事实计入 `control` 之后，若某处仍按类别数推导 pending，待裁决数会随授权次数增长。

**机器面**：`packages/client/test/ledger-adapter.test.ts`（混合账本只计真实 pending）。

**证据**：`packages/client/src/model/team-dock-model.ts:16`、`:122`。

## P4 折叠不变量必须有断言

**规则**：`totalEntries == sum(byCategory)` 是折叠的硬不变量，每个投影测试都要断言它，不许只在文档里成立。

**判据**：新增或修改投影折叠的 PR，测试里必须出现"对 `byCategory` 全值求和并与 `totalEntries` 比较"的断言；只断言单个类别值的，评审要求补。

**反例**：未登记事实被跳过时，单类断言全过，总数与类别和对不上 —— 这是计数错误的唯一可见征兆。

**机器面**：`packages/runtime/test/p8s7r2-disposed-history.test.ts`、`packages/runtime/test/a4pr0a-abandon-projection-closure.test.ts`。

**证据**：`packages/runtime/src/plugin/projection-source.ts:48`、`packages/runtime/test/a4pr0a-abandon-projection-closure.test.ts:82`。

## P5 读路径返回封闭裁决，resolve 不等于成功

**规则**：投影拉取的返回值是封闭裁决集（应用／重复／过期／他队／不一致／RPC 错／传输丢失），调用方必须检查裁决；只返回"完成"的接口不合格。

**判据**：看到拉取结果被 `void` 掉、或调用方只判断 `catch` 即红。裁决集必须能区分"读到旧代际"与"读失败"，因为前者视图仍是最新、后者必须显示失败面。

**反例**：`Promise<unknown>` 时代，pull 失败被当成成功，治理命令的 post-mutation 刷新静默无效。

**机器面**：`packages/client/test/team-governance.client.spec.tsx`（mutation 成功 + pull 失败 → 该命令 lane 渲染分离结果且不重发 mutation）。

**证据**：`packages/remote/src/push/types.ts:120-142`。

## P6 陈旧性只由请求序判定

**规则**：一次传输丢失是否陈旧，只看"它之后是否有更新的一次读取完成过"（`lastCompletedSeq > seq`）；通道状态事件（连接／断开／恢复通知）永远不是读取证据。

**判据**：任何把恢复事件当作"已读到"的逻辑即红；恢复事件只允许触发一次重读并重置重试计数。

**反例**：恢复事件先到、它触发的那次 pull 失败 —— 若恢复事件清掉错误态，视图停在"看起来正常"，且没有重试在排队。

**机器面**：`packages/client/test/team-projection-store.test.ts`（六场景，含上述事故形态）。

**证据**：`packages/client/src/state/team-projection-store.ts:48-58`、`:330-345`。

## P7 零状态不得断言"没有对象"

**规则**：没有投影帧只能渲染成"读取中／尚未成功加载／加载失败"，不能渲染成"当前会话未加入任何团队"；要下"无关联"这种肯定结论，必须有一个权威 resolver 作为来源。

**判据**：任何零状态的肯定式文案即红；他队（foreign）情形必须用中性文案并保留创建入口，不许改写成"无团队"。

**反例**：冷读失败时视图直接断言"未加入任何团队" —— 耐久域里团队完好无损，界面却给出了一个它无权给出的事实，用户唯一能做的合理动作是重新建团。

**机器面**：`packages/client/test/team-view.client.spec.tsx`（冷开 = 加载中且不显示肯定式"未加入"）。

**证据**：`packages/client/src/ui/TeamView.tsx:1300-1345`。
