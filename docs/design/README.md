# 中心设计文档 — 入口

本文件只规定这套文档怎么读：目录、问答索引、权威序指针、阅读约定。它不含任何设计内容——对象模型、权限层级、执行面、门禁判定都在各篇正文；权威规则本身以 `AGENTS.md:25-45` 与 `docs/ROUTER_RULES.md:9-18` 为准。

非范围：不解释任何字段语义，不复述任何约束正文，不评价实现状态；这些分别属于 20–30、10、40/41。

## 目录（23 篇正文 + 本入口 = 24 篇；`CANON.md` 是写作契约，不计入篇数）

全卷分四段：00–06 权威规则、设计史、产品定义与核心规范，10–12 约束、门禁与交付，20–30 产品行为，40–41 实现审计。表格只给职责与阅读时机，内容以各篇正文为准。

| 文件 | 一句话职责 | 什么时候读它 |
| --- | --- | --- |
| `README.md` | 入口：目录、问答索引、权威序指针、阅读约定 | 第一次打开这套文档时 |
| `00-authority-and-generations.md` | 单一时间规则与五条判定细节、冲突处理程序、代际三层、六字段当前权威机制 | 引用任何设计条文前，先确认这条结论的日期与出处 |
| `01-design-history.md` | 设计主线四阶段与每次转折的原因 | 想知道某条规则为什么长成今天这样 |
| `02-design-inventory.md` | 现存设计文档总目录：职责、被谁取代 | 手上有一份旧文档，不确定还算不算数 |
| `03-rejected-designs.md` | 被否决/撤回/取代的设计及理由 | 想重提一个方案，先查它是否已被否决 |
| `04-decision-register.md` | 逐主题（T1–T14）台账：当前裁决 + 出处 + 被取代历史版本；OPEN 清单 | 想知道某个问题上"现在按什么办"，或查"这条什么时候被谁改过" |
| `05-product-definition.md` | 产品定义：定位、十六项不做清单、所有权边界、角色与入口、一次完整旅程、四承诺、能力面、代际，以及 §10 的 28 条**产品面逐项承诺**（每条给当前裁决 + 历史原文出处 + 是否被更晚决策取代） | 想知道"我们到底在做什么产品、用户能依赖哪些行为、不做什么" |
| `06-core-design-specification.md` | 核心设计规范：产品形态与功能描述的唯一权威（A 组织与身份 / B 工作与协作 / C 治理与权限 / D 配置与系统边界 / E 范围与非目标） | 判断任何设计或实现是否与产品语义冲突时先读它；修订与冲突台账 = `dev/engineering/core-spec-control.md` |
| `10-constraints.md` | 104 条开发约束全量 + 无自动判定的 48 条 | 判断一个改动是否越线，或查某条约束由谁保证 |
| `11-gate-and-verdict-law.md` | 12 腿门禁、verdict 语言、waiver、证据界、验收等级 | 读 CI 输出、写豁免、判断 PASS 是否成立 |
| `12-delivery-and-release.md` | 分支与 tag 纪律、候选冻结、trial/release 两线、支持宿主声明面、提升环 | 要发版、要打 tag、要判断"这一版算不算发布" |
| `20-object-model.md` | 四个核心对象、身份不变量、谁能持有谁 | 需要确认某个对象或 id 的语义 |
| `21-blueprint-language.md` | v3/v4/v5 全部字段、闭合表、解析分派、禁则 | 写或校验蓝图、判断某字段属于哪一代 |
| `22-capabilities-and-tool-io.md` | capabilities、15 个团队工具、工具 IO 上界与 spill | 查工具清单、参数语义或输入输出上限 |
| `23-permission-layers.md` | L0–L4 层级模型、三信封并列、两个平面 | 任何权限断言的起点；先定位层级再看算式 |
| `24-blueprint-permission-computation.md` | 加载期有效天花板算式（preset、继承、硬界裁剪） | 问“这个成员最终能做什么” |
| `25-single-call-permission.md` | 单次调用判定式与判定树（allow/ask/deny/guard） | 问“这一次调用为什么被拦/被放行” |
| `26-lifecycle-and-control.md` | 成员生命周期、委派、控制请求、审批面 | 查创建/结算/归档/审批恢复的语义 |
| `27-execution-plane.md` | Service 与 OS 两条执行路径、sandbox、assurance | 查执行期校验、sandbox 与两侧能力差别 |
| `28-persistence-and-authority.md` | 存储域与 10 张表、journal、世代、权威快照 | 查数据落在哪、写入路径与缓存失效 |
| `29-remote-and-ui.md` | remote 端点契约、UI 呈现范围、两间数据流 | 改 remote 面或界面，或查身份/待裁决如何呈现 |
| `30-host-seams.md` | upstream 公开 seam 清单、R1–R3 落地链路与 fork 登记表 | 要碰宿主能力，先确认是否只能走公开 seam |
| `40-implementation-status.md` | 逐条“设计声称 vs 代码实际”状态表 | 想知道某条设计是否真的落地 |
| `41-audit-findings.md` | 差异归类、最危险项、未接线清单 | 评估当前实现风险或排查系统性差异 |

表中数字（104/48、12 腿、15 个工具、10 张表、v3/v4/v5）取自已核实基线 `docs/design/CANON.md:51-67`。

## 问答索引

问题按读者会问的顺序排列；概念 id 以 `docs/glossary.md:9-23` 为准，写作形式以 `docs/terminology.md:15-24` 为准。

| 我想知道 | 读哪篇 |
| --- | --- |
| 为什么没有 `packages/permission/**` 这个包（该路径不存在）？ | 23（层级模型）、03（单包方案的处置） |
| 单次工具调用被 deny，走的是哪条分支？ | 25（判定树与分支结局） |
| `teamEnvelope`、`permissionMutationEnvelope`、`memberIoCeilings` 各能干什么？ | 23（三族并列）、21（字段定义） |
| 104 条约束里哪些没有自动判定、靠什么保证？ | 10 |
| 12 条合并门腿各判什么，失败码怎么读？ | 11 |
| 宿主边界的 R1–R3 靠哪些 upstream seam 落地，fork 怎么登记，什么算 blocker？ | 30、10 |
| v3/v4/v5 的字段差在哪，为什么每代闭合表各自成立？ | 21 |
| `permissions.default` 为什么不能写 `'allow'`，它在算式哪一步被拦？ | 24 |
| 15 个团队工具是哪些，两个生成工具怎么生成？ | 22 |
| 一次 ask 之后，审批落在哪、挂起的调用怎么恢复？ | 26、25 |
| 成员归档后数据还在哪，`permission_overlays` 在哪张表？ | 28 |
| Service 侧与 OS 侧两条执行路径各校验什么？ | 27 |
| remote 端点和 UI 各呈现什么？ | 29 |
| 某条设计声称与代码实际不符，登记在哪？ | 40（逐条）、41（归类） |
| 我们到底在做什么产品、不做什么？ | 05（产品定义：定位、十六项不做清单、四承诺） |
| 两份设计文档互相矛盾时按什么读？ | 00（时间规则与冲突程序）、04（这一行谁最新） |
| 一个设计为什么被否决、后来被什么取代？ | 03、01 |
| 某个历史计划今天还算不算数？ | 02、04、00 |
| 某个结论是哪一天被谁改掉的？ | 04（每行带决策日期与出处） |
| 哪些问题还没有裁决？ | 04 §3（OPEN 清单） |
| 某个被禁用的旧字段名或旧词能不能写？ | 仓库 `docs/terminology.md:15-24`、`docs/glossary.md:9-23` |

## 权威序指针

这里只给指针，不复制条文：

- 权威规则（唯一一条）：同一主题以最晚出现的那一次决策为准；`AGENTS.md:27`，五条判定细节 `AGENTS.md:31-35`。
- 权威落点：`docs/design/` 是本仓唯一的权威设计集，`AGENTS.md:37`；三件套要求 `AGENTS.md:39-41`。
- 执行协议侧：`docs/ROUTER_RULES.md:9-18`；其 §0 规定当期计划优先（`docs/ROUTER_RULES.md:37-49`）。
- 规则怎么执行（程序、日期怎么取、哪些没有机器判据）、代际三层与六字段当前权威机制：`00-authority-and-generations.md`。
- 产品形态与功能描述的唯一权威：`06-core-design-specification.md`，与其它任何载体冲突时以它为准（`04-decision-register.md` T14 #1）；它每次改动的字节记账与冲突处置在 `dev/engineering/core-spec-control.md`。
- 某个具体问题上现在按哪一条：`04-decision-register.md`。

## 阅读约定

- 锚点一律写作 `path:line` 或 `path:line-line`，相对仓库根、无前导 `./`（`docs/design/CANON.md:41`）；行号按写作时回读的仓库现状核对，行号漂移以当前文件为准。
- `【设计空白】` 表示设计文档没有规定；`【实现空白】` 表示设计有、代码没有（`docs/design/CANON.md:27-28`）。两者不互换，前者不是缺陷，后者是。
- 判词 token 一律原样抄写，不翻译、不改写：`DSH-CI-VERDICT`、`PASS` / `FAIL` / `UNKNOWN` / `REFUSED`，以及 `NOT_VERIFIED` / `ENV_BLOCK` / `SKIP`（`docs/glossary.md:23`、`docs/terminology.md:22`）；审查四裁决为 `通过` / `投机通过` / `补充内容` / `阻塞`（`docs/ROUTER_RULES.md:159-168`）。
- 篇间引用用文件名纯文本；markdown 链接只在目标确实存在时写（`docs/design/CANON.md:47`）。

## 证据边界

- 本文件只写入口，不承载设计结论；目录表的“职责/何时读”按分卷与本篇标题给出，不是对成文内容的复核。
- 问答索引的路由做过抽样核对（18 行索引里抽 5 题实走，全部落到真节）；未抽到的行按分卷职责分配，读者应以实际篇目正文为准。
- 权威序只核对了 `AGENTS.md:25-47` 与 `docs/ROUTER_RULES.md:9-18`、`:37-49` 的文本行；这些条文在脚本层由谁执行未核，属 `00-authority-and-generations.md` 的范围（结论：无执行器，同文 §2.5）。
- 本文件与其余 23 篇同处 `docs/design/`；篇间引用写文件名纯文本，跨目录引用写仓库根相对路径。
- 未运行任何门禁、构建或测试；未核实六字段指针与快照的当前值。
