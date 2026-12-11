# 通用缺陷类：关闭集、登记点与守卫自证

> 这一页管一类缺陷，不管一个模块：**开放字符串写进封闭集合时漏登记，导致读取面整体 fail-closed**。域页引用这里，不复制判据。

## D1 关闭集成员与登记点同改

**规则**：任何把开放字符串（`factType`、动作名、错误码、类别名）映射进封闭集合的新成员，其写入点与映射表项必须在**同一次改动**里出现。

**判据**：diff 里出现新的字面量写入（`factType: '…'`、新的 `case '…'`、新的码值），就到它要落进的映射表里找同名项；找不到即红，不问"以后会不会补"。写入方改不到的那张表，由表主在同一次改动里改（见 [ledger-and-projection.md](ledger-and-projection.md) 的 P1）。

**反例**：`control-request-abandoned` 的写入点随 Alpha.3 内联控制落地，宿主类别表没动；此后该团队每读一次投影都抛 `TEAM_PROJECTION_SOURCE_LEDGER_CATEGORY_UNKNOWN`，且因为事实只追加而永久不可恢复。

**机器面**：`packages/runtime/test/a4pr0a-fact-type-closed-set.test.ts`、`packages/runtime/test/a4pr0a-abandon-projection-closure.test.ts`。

**证据**：`packages/runtime/src/plugin/projection-source.ts:323`（映射表）、`:891`（拒绝消息）。

## D2 派生式清单必须解析标识符

**规则**：派生出"生产会写入的成员全集"的清单，不许只扫字面量 —— 生产多数经模块常量、查表、类型化参数写入，字面量扫描会漏。

**判据**：清单生成逻辑必须覆盖四类写入形态：内联字面量、同文件与导入常量、查表值（`OP_TO_FACT_TYPE` 一类）、以参数传入的类型；并且把**解析不出来的写入点**钉成显式清单 —— 新增一个动态写入者因此是一次评审可见的编辑，而不是静默丢失覆盖。

**反例**：按"`factType:` 字面量"定义的闭集守卫，在含 `control-request-abandoned` 的那个提交上照样通过：该事实由常量 `FACT_ABANDONMENT` 写入，字面量扫描根本看不到它。

**机器面**：`packages/runtime/test/a4pr0a-fact-type-closed-set.test.ts`。

**证据**：`packages/runtime/test/a4pr0a-fact-type-closed-set.test.ts:16-26`（`ADR A5-16` 的解析要求写在测试头注释里）。

## D3 守卫必须自证非空

**规则**：任何"全集对封闭集"的守卫，必须证明自己不是空转；三条里至少实现两条 —— 正向包含断言、不可解析面钉住、变异自证。

**判据**：正向包含 = 断言派生集**必须包含**守卫存在的理由那几个成员；不可解析面钉住 = 解析不到的写入点逐个列在测试里；变异自证 = 解析一份映射副本、删掉其中一条、要求守卫抓到。三条都缺的守卫，评审直接判红：它在空集上恒真。

**反例**：派生集因解析失败退化成空集时，"所有成员都已登记"对空集恒真 —— 守卫全绿，缺陷全放行。

**机器面**：`packages/runtime/test/a4pr0a-fact-type-closed-set.test.ts`（三条都实现）。

**证据**：`packages/runtime/test/a4pr0a-fact-type-closed-set.test.ts:26-34`。

## D4 fail-closed 只允许在读取面，且不许退化成跳过

**规则**：未登记成员一律让整次读取失败，并在错误里点名**成员与位置**；不许"跳过这一行继续算"。

**判据**：拒绝消息必须同时带位置（序号或键）与成员名，否则拿不到修复线索；不得写成只报"类别未知"。允许 fail-open 的读取面（缓存、预热、展示降级）必须在代码里显式标注降级行为，并由测试钉住。

**反例**：跳过未登记行 —— 计数看起来正常，但 `totalEntries != sum(byCategory)`，错误以"某些行神秘消失"的形态传到 UI，没有任何一处报错。

**机器面**：`packages/runtime/src/plugin/projection-source.ts:891` 的消息格式；不变量由 `packages/runtime/test/p8s7r2-disposed-history.test.ts` 守住。

**证据**：`packages/runtime/src/plugin/projection-source.ts:891`、`packages/contracts/src/projection/states.ts:224-242`（八类的唯一声明）。

## D5 集合等式判据没有百分比容差

**规则**：基线类的判据是集合等式，逐项比较；多了记新增、少了记过期，两者都判红，任何"比例容忍"都是缺陷。

**判据**：比较键必须是三元组（成员、文件、种类）而不是总数；收缩必须是显式、可评审的基线编辑（重录基线），不是"低于阈值就算了"。

**反例**：按 5% 容差放行，等于允许一次改动悄悄新增几个标记，下次再新增几个 —— 回潮完全无声。

**机器面**：`scripts/check-temporary-markers.mjs`（另有 `scripts/verify-design-anchors.mjs` 的错误计数同构）。

**证据**：`scripts/check-temporary-markers.mjs:365-409`；设计侧转述见 `docs/design/11-gate-and-verdict-law.md:386-400`。
