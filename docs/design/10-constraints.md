# 10 · 开发约束：全量表达与边界读法

> 本篇承载 `04-decision-register.md` 的 15 条当前裁决：T3 #22、T4 #1、T6 #1、T11 #25、T12 #19 / #23–#26 / #37–#38；第 230 轮补入 4 条：T6 #19、T11 #2、T11 #4、T11 #5。按约束编号重排；逐主题台账是 04 的对应 T 行。T6 #1 与 `30-host-seams.md` 双承载，正本在本篇 §2。

本文覆盖 104 条开发约束的全量清单（A–I 九类）、主机 seam 三条规则 R1–R3（`CORE PATCH BUDGET = 0` 的退役与替代形态，§2）、"约束不可扩大也不可缩小"的边界读法，以及 48 条无自动判定约束各自靠什么保证。非范围：12 条门禁腿的逐腿机制、verdict 语言、waiver 与证据界机制归 `11-gate-and-verdict-law.md`；产品行为、权限分层与执行面归卷 2。约束的规范性正本是 `AGENTS.md`、`docs/ROUTER_RULES.md`、`docs/TEST_METHODS.md` 与当期计划，本文是索引与读法，不是正本。

---

## 1. 三档判定状态与本文口径

### 1.1 三档的定义

一条约束的"自动判定状态"指：**是否存在脚本或门禁腿能把它判红，且不需要人先取数**。

| 档位 | 定义 | 例 |
| --- | --- | --- |
| 全自动 | 有门禁腿或脚本按该约束判红，人不必先做任何判断 | `state-freshness` 判 `TWO_CURRENT_AUTHORITY`（`scripts/ci-pr-gate.mjs`:2439） |
| 部分 | 有脚本覆盖面，但只覆盖该约束的一个切面，或需人先抓取快照/身份等前提 | C5 的 porcelain 快照需操作方先抓（`scripts/verify-zero-core.mjs`:504） |
| 无自动判定 | 只有散文规则；判定依赖 reviewer 对照原文、发布裁决、或计划自身的执行协议 | "是否需要 host 源码改动"是语义判断（`AGENTS.md`:6） |

三档之分是**设计事实**，不是缺陷。一条约束没有自动判定，通常是因为它的对象是**人的行为**（等待、评审独立性、汇报纪律）或**语义判断**（是否构成"放宽"、是否真的需要 patch），而不是因为门禁遗漏了它。

### 1.2 104 条的分布

| 类别 | 条数 | 全自动 | 部分 | 无自动判定 |
| --- | --- | --- | --- | --- |
| A · 主机 seam（R1–R3）与 upstream 边界 | 14 | 3 | 2 | 9 |
| B · git / 分支 / worktree 纪律 | 12 | 2 | 1 | 9 |
| C · 只追加与历史不可变 | 6 | 3 | 2 | 1 |
| D · 文档约束 | 16 | 10 | 0 | 6 |
| E · 门禁与证据 | 19 | 18 | 0 | 1 |
| F · 测试与运行时 | 10 | 0 | 0 | 10 |
| G · 等待与协作纪律 | 12 | 0 | 1 | 11 |
| H · 临时标记与词汇 | 9 | 9 | 0 | 0 |
| I · Blueprint 授权与保存源 | 6 | 3 | 2 | 1 |
| **合计** | **104** | **48** | **8** | **48** |

口径：三列之和 = 104，每条约束只归一类，不重复计入。"部分自动"的判据是**存在脚本面但没有门禁腿按名判它**，或**判定需要人工先取数**（C5 的 status/diff 快照是典型：脚本只比对，不自己取数）。

自动化率最高的是 H 类（9/9）与 E 类（18/19），D 类居中（10/16）；最低的是 F 类（0/10）与 A 类（3/14）。这个分布与约束的对象吻合：能被脚本判的约束，判的几乎都是**仓库内的字节与声明**；不能被脚本判的约束，判的几乎都是**代理在会话里的行为**或**一句中文陈述是否成立**。

---

## 2. 专章一：主机 seam —— `CORE PATCH BUDGET = 0` 的退役与 R1–R3

### 2.1 一句口号退成了三条可判定的规则

被引用了十个月的原文（2026-12-09 起退出生效表述，仅作历史保留）：

> 本仓库是 DSH Team-mode 的 authoritative repository。**CORE PATCH BUDGET = 0**：upstream DSH 保持 clean，全部能力通过外部插件 + 公开 seam 提供；任何需要 upstream source patch 的路径都是阻塞（`CORE_SEAM_BLOCKER`），不是待办。

它退役的原因不是措辞不够好，而是作为**字面断言已经为假**，且两处证伪都在仓库里：

1. **发货的装配层关掉了上游一行。** `cordis.patch.yml`:49-50 是 `- id: spill-local` + `disabled: true`；同一份 assembly 在 `:730-731` 插入 `team-spill-local`（`dsh-agent-team/spill-local`）。宿主 checkout 的字节仍然干净（这正是 R1 保下来的东西），但"全部能力通过外部插件提供"从来不是无替换：spill 存储被整体换掉了。
2. **设计正本自己允许 fork。** Alpha.5 ADR §D6 的标题就叫"基础设施有限 Fork，CORE_SEAM=0"（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md`:81），正文 `:83` 写"不变……`CORE PATCH BUDGET=0`"，`:85` 紧接着写"**允许**……可最小化 Fork DSH 执行基础设施插件"，并点名 `sandbox-local`、`terminal-bash`、`bash-sandbox`、`fs-sandbox`、`subprocess-local`。这两句不能同时按字面成立；退役的是口号，不是 D6 的许可。

所以生效的不再是"预算为零"，而是三个**能判红、也不依赖人先取数**的规则（锚点 `AGENTS.md`:6）：

| 规则 | 一句话 | 机器面 | 红码 |
| --- | --- | --- | --- |
| **R1** 宿主树永不被写 | clone / install / build / 诊断只读宿主；产物只落本仓、`DSH_HOME` profile 层与运行期组合 | C1a / C1b / C2 / C3 / C5 | `patch-package-lifecycle`、`writing-lifecycle-script`、`patch-own-source`、`patchedDependencies-own`、`dirty-git-*`、`git-snapshot-missing` |
| **R2** 只用公开面 | 只经宿主 `package.json#exports` 进入；每个发货包必须有一条 C4 断言 | C4a–C4c + `--require-coverage` | `private-relative-escape`、`private-subpath`、`unresolved-upstream-scope`、`SEAM_C4_UNCOVERED` |
| **R3** fork 整体替换且登记 | mode-B 替换必须一行一插件登记，含退出条件；登记了却已无人使用也是红 | `--forks` 对 `dev/engineering/forked-upstream-plugins.yaml` | `FORK_REGISTER_MISSING`、`FORK_REGISTER_UNUSED`、`FORK_REGISTER_INCOMPLETE`、`FORK_REGISTER_UNPARSEABLE` |

三条规则的分工不是"三种合规姿势"，而是三个不同的问题：R1 问"宿主字节有没有被改"，R2 问"我们是从门里进还是翻墙进"，R3 问"翻墙进来的那次替换有没有留下回程票"。零 fork 之所以不能当规则，是因为它**无法被证伪**（没有机器能证明将来不会 fork），而且已经被证伪一次——可判的只能是形状。

R1 的四种物理形态仍照旧被枚举（判定实现见 `scripts/verify-zero-core.mjs`:303 起，形态词汇见 `:137`）：

| 形态 | 可检的痕 | 判红处（`scripts/verify-zero-core.mjs` 行号） |
| --- | --- | --- |
| lifecycle 脚本改写 | 项目 `package.json` 的 preinstall/install/postinstall/prepare 引用 `patch-package` | C1a（`verify-zero-core.mjs`:303） |
| `patches/` 目录命中 host 自身包 | `*.patch` 文件名 `<name>@<version>` 的 `name` 属 host 工作区包 | C1b（`:289`） |
| `pnpm.patchedDependencies` | 上述同一判据的声明式形态 | C2（`:289`） |
| 写文件的 lifecycle 脚本 | 脚本串含 `pnpm patch` / `git apply` / `git am` / 原地 `sed`/`perl` / `patch` / 内联 fs 写 | C3（`:137`） |

第五种形态走 import 面：`C4a` 判相对 import 逃出插件根（与声明的 base），`C4b` 判 bare import 走了 host 包 `exports` 之外的子路径，`C4c` 判无法解析的 `@deepseek-ai/*` scope（`:425`）。C4 只在传 `--plugin <dir>` 时启用；`--require-coverage <dir>` 再把"有没有被扫"本身变成判据（`scripts/verify-zero-core.mjs`:532）。

### 2.2 允许什么：外部插件 + 公开 seam，以及三种已登记的例外形态

"budget = 0"容易被读成"什么都不许碰"。允许面由同一条原文的第二半句给出——**外部插件 + 公开 seam**——并按 R1–R3 展开成下列可枚举项：

- **读** host 树。扫描器头部自述 "reads the host tree strictly read-only and uses no upstream API at all"（`scripts/verify-zero-core.mjs`:33-37）。读、`git status`、`git log`、`git ls-remote` 都不产生痕。
- **写自己的仓库**。Team 侧的一切代码、测试、脚本、文档写在 Team 仓库内，不受此约束。
- **通过 `exports` map 使用 host 公开面**。`exports` map 就是公开面白名单；扫描器在扫描前读遍 host 树每个非 `node_modules` 的 `package.json` 来构造它（`scripts/verify-zero-core.mjs`:335）。这是 R2 的唯一入口。
- **第三方依赖的 patch**。pristine upstream 自带 `patches/node-pty@…` 供 pnpm 使用，这是 upstream 自己的正当做法，扫描器对它们报 `INFO` 而非 finding（`:289`）。
- **不改源码的运行期组合**。组合层写在 profile 侧而非 host 树内：`kit-home-guard` 腿守 kit 的 home 边界，`cordis.patch.yml` 是 last-write-wins 的配置补丁而非源码补丁。
- **providing a seam from outside**。当期计划明写"通过公开 seam 提供 provider"（`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`:22-23）。
- **整体替换 + 登记（R3 的 mode B）**。关掉一个上游行、插入一个 Team 行，只要在 `dev/engineering/forked-upstream-plugins.yaml` 有对应行且写明退出条件。当前树里这种行只有一条：`spill-local` → `team-spill-local`。
- **在 Member 隔离域里 shadow 一个服务（R3 的 mode A2）**。`root.isolate('<service>', label)` 是公开 seam，隔离域内换实现不改宿主文件；`fs`/`subprocess`/`web`/`terminals` 四个面走这条路（`packages/runtime/team-services/src/install.ts`:499、`:507`、`:513`、`:519`），四条都在登记表里。
- **由包的测试代码驱动 pristine 测试运行时**。这是 C4a 唯一被裁掉的形状，且要同时满足两条：import 方是 `test`/`tests`/`__tests__` 段或 `*.test.*` 文件，目标落在 `tests/deepseek-harness-test-use` 内（`scripts/verify-zero-core.mjs`:419、`:414）。它按 `INFO` 报出、不静默丢弃；同一条 import 出现在 `src/` 里照样红——当前唯一的实例是 `packages/client/test/s3-client-generation-spike.test.ts`（证据型 spike，非产品代码）。

因此本约束的准确读法是：**宿主树的字节不变，能力从树外接进去；接进去的替换要么走公开实例替换，要么整体替换并留下退出条件**。它不禁"扩展 host"，禁的是"改写 host"与"未经登记的整体替换"。公开面还规定了**依赖的形状**：production 依赖只能经宿主已发布的 `package.json#exports` 入口进入；不得用相对路径直捅源码（`../../deepseek-harness/packages/...`）或宿主私有子路径，不得把 upstream 源码以 `git submodule` 拉进本仓，运行期也不许用 monkey patch 或原型改写冒充接口（开发计划:3395-3406，该节把允许面写成 `Cordis public package API` + `standard npm dependencies`，禁止面写成五种手段）。这三条禁令与 A-04 的"不得修改 upstream 源码"并列相加，不是同一条的复述：前者管**依赖与运行期改写的形状**，后者管**宿主树字节**，因此"五种手段齐了"不能读成穷举，也不是对 A-04 的收窄。

### 2.3 `CORE_SEAM_BLOCKER` 的判据

一条路径要被认定为 `CORE_SEAM_BLOCKER`，必须走完五步，缺一步就不是 blocker 而是普通的实现问题：

1. **最小复现**；
2. **记录 upstream SHA**；
3. **定位精确缺失的 public behavior**；
4. **证明无既有 public composition path**；
5. **分类受影响 feature** → 停掉该 feature。

锚点 `docs/ROUTER_RULES.md`:206。第 4 步是这条判据的重心：它要求先证明"现有公开面确实拼不出来"，而不是"我没找到"。少了这一步，"我觉得得改 upstream"就变成了对 R1 的绕过。

R3 不是 blocker 的对立面，而是它的邻居：blocker 说"这里必须改宿主源码才有救"，R3 说"这里不改宿主源码、用整体替换顶上，但替换是债，退出条件写清楚"。一个 fork 若写不出退出条件，它不是被批准的方案，而是一笔丢了发票的债。

停掉 feature 之后仍有继续空间：不阻塞 Gate 出口判据的 `CORE_SEAM_BLOCKER` 不单独停下来等用户——按 §5.1 记录、停掉受影响 feature 后，继续其他不受影响的任务，并入下一次用户汇报（`docs/ROUTER_RULES.md`:253）。

### 2.4 固定格式：八项必填（`ROUTER_RULES.md`:206 的七项是另一张模板）

格式是强制的：必填字段是冻结任务分包的**八项**；`docs/ROUTER_RULES.md`:206 那一行另给七项，是开发计划 §32 的**另一张模板**（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md`:3461-3469），不是同一张表的摘要——两表只有四类重叠，`:206` 末句「按开发计划 §32 / 任务分包 §26 处理」只作委派指向（裁决 = `docs/design/04-decision-register.md`:423，`04` §3.1 第 26 项）：

| # | 字段 | 它回答什么 |
| --- | --- | --- |
| 1 | `Observed` | 宿主实际做了什么（可观测，不是推断） |
| 2 | `Expected public behavior` | 产品期望宿主提供的公开行为（不是内部目标） |
| 3 | `Minimal reproduction` | 如何复现第 1 项 |
| 4 | `Public APIs tested` | 已试过哪些公开面，才判定该 seam 缺失 |
| 5 | `Why private/source patch would be required` | 为什么公开面确实不够、只能改宿主源码 |
| 6 | `Affected tasks` | 哪几个任务因它冻结 |
| 7 | `Affected frozen invariant` | 触犯哪条 **frozen** 不变量（对应 A-08 的六条之一） |
| 8 | `Possible already-approved fallback, if any` | 不改宿主时最好的替代；没有也必须显式写「无」 |

七项的 `seam 名`、`Host SHA`、`Required behavior`、`Observed public behavior`、`Minimal reproduction`、`Affected invariant`、`可能的 upstream generic seam proposal` 与上表并列都必填：前三类与 `可能的 proposal` 回答「这个 seam 在哪、算不算既有提案」，写了不违反八项；而 `Public APIs tested`、`Why private/source patch would be required`、`Affected tasks`、`Possible already-approved fallback` 四项七项里没有对应，只照七项提交即缺四项不合格（逐字段对照见 `docs/design/30-host-seams.md`:335-347）。

第 8 项常被漏。它把阻塞从"报错"变成"可裁决"：写不出已批准的 fallback 就得显式写「无」，之后才轮到升级 Human Owner——冻结块同时给了主 Agent 四步动作：冻结全部依赖任务、允许无关任务继续、指派独立复现审查者、复现成立且无冻结回退时升级（`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`:506-513）。

- 锚点：字段表正文 = `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`:493-504；另一张模板 = `docs/ROUTER_RULES.md`:206（开发计划 §32 = `:3461-3469`）；裁决 = `docs/design/04-decision-register.md`:423；并排对照 = `docs/design/30-host-seams.md`:313-349。被取代的读法是"七项是八项的摘要、照摘要漏项不算缺"。
- 并存：`docs/plans/issue-fix/OWNER-DECISIONS-20261207.md`:6 给同一纪律加了另一半——凡需要改宿主源码的一律标 `CORE_SEAM_BLOCKER` 并给出"不改宿主时最好的替代"。这一半已由第 8 项吸收为字段，故两处不互相取代：字段表管"如何举证"，这句管"必须给替代方案"。

### 2.5 什么不算违反

以下场景**真实发生过或真实可发生**，且都不构成对 R1–R3 的违反：

| 场景 | 为什么不算 | 依据 |
| --- | --- | --- |
| 读 host 树任意文件（含源码、`dist`、`node_modules`） | 约束对象是写，不是读；扫描器自己就是纯读的 | `scripts/verify-zero-core.mjs`:33-37 |
| 在 host 树里跑 `git status` / `git log` / `git ls-remote` | 不改变工作树字节；C5 要比对的是 porcelain/diff 快照 | `:504` |
| 用 `node <脚本>.mjs` 形式包装 lifecycle 脚本 | C3 只认改写标记，包装器不带标记 | `:137` |
| 第三方依赖的 `patches/` 条目 | upstream 自己的正当做法，报 INFO | `:289` |
| 在 Team 仓库里放一个 host 的 pristine clone | 那是测试运行时（`AGENTS.md`:73 的 `tests/` 行），不是被改写的 host | `docs/TEST_METHODS.md`:11 |
| 用 `--exclude <name>` 跳过目录 basename | 扫描范围参数，用于避免 fixture 树自匹配 | `:164` 起 |
| 组合层的 `cordis.patch.yml` | 配置补丁落在 profile 侧，不写 host 源码 | `AGENTS.md`:8-9 的 R1/R2（产物只落 profile 层、只用公开面） |
| 给 upstream 提 issue / 提 PR | 提案不是 patch；约束禁的是在本仓内 patch upstream | `docs/ROUTER_RULES.md`:206 |
| 关掉一行上游、插入 Team 行并登记退出条件 | 这是 R3 的合规形态（mode B），不是 R1 违反 | `cordis.patch.yml`:49-50、`dev/engineering/forked-upstream-plugins.yaml` |
| Member 隔离域里 shadow `fs`/`subprocess`/`web`/`terminals` | 公开 `isolate` seam，宿主文件未动，且已登记 | `packages/runtime/team-services/src/install.ts`:499 |

反过来，四个容易被当成"不算"、实际算违反的场景：在 host 树里跑一次格式化（porcelain 变非空，C5 红）；把 host 的包复制进来再改（vendored 改版，`AGENTS.md`:51 明禁）；把 `patch-package` 挂到 Team 自己的 `package.json` 上去改 host（C1a 直接命中）；在 Team 插件里从相对路径 import 宿主源码（C4a 直接命中，测试代码驱动 pristine 测试运行时是唯一例外）。

### 2.6 为什么是"阻塞"而不是"待办"

`AGENTS.md`:6 的措辞是"阻塞（`CORE_SEAM_BLOCKER`），不是待办"。这个区分有三层实际后果：

1. **优先级不同**。待办可以排期，阻塞必须**停掉受影响 feature**（`docs/ROUTER_RULES.md`:253）。待办允许"先做别的、以后再说"；阻塞不允许把 feature 挂在半成品状态继续往下推。
2. **举证责任不同**。待办只需要一句描述；阻塞需要八项举证 + "不改宿主时最好的替代"（`OWNER-DECISIONS-20261207.md`:6）。
3. **可解除性不同**。阻塞的解除需要用户介入或上游补齐 seam；待办只需自己动手。把它写成待办，等于把一个需要外部条件的判断伪装成内部工作量。

若把"不改宿主"读成"待办"，最常见的退化路径是：先 patch 一下让测试变绿，再承诺以后改。这条路径在物理上被 C1–C3 拦住，在叙述上被"禁止在 Team 仓库内 patch upstream"拦住（`docs/ROUTER_RULES.md`:206）。趁着阻塞叙事退化的第二条路径是"反正允许 fork"：R3 登记表就是为这条路径准备的——不登记的替换是红，登记了却没人用的也是红。

### 2.7 机器证明的边界

`scripts/verify-zero-core.mjs` 是 R1–R3 的唯一机器面（脚本头部自述"the executable form of the host-seam rules"并逐条列出 R1/R2/R3 与红码，`scripts/verify-zero-core.mjs`:2-30）。它的能力边界必须说清：

- 覆盖 **C1a / C1b / C2 / C3**（host 树单独扫）、**C4a–C4c**（需 `--plugin`）、**R2 覆盖**（需 `--require-coverage`）、**R3 登记**（需 `--forks`）；**C5** 只比对由操作方抓好的 status/diff 快照，脚本自己不取数（`:504`）。
- `--selftest` 是它对自己的负向控制：在 `mkdtemp()` 下造一棵合成树，逐条断言每个 finding 码都能开火，并断言两个精度负向控制（仓库内 sibling import、文档散文里的 `"@deepseek-ai/…"` 字面量）不开火。当前 21 个用例全绿（`:849`）。一条没人见过变红的检查，形状可能已经烂成安静通过——这是它存在的理由。
- 它**只读**、不 spawn 子进程、不依赖外部库，因此在 spawn 受限的沙箱里也能跑；唯一的写操作是 `--selftest` 在系统临时目录里造 fixture 并删掉。
- 它报 PASS 的语义是 "0 findings"，不是"证明完毕"：C4 不传 `--plugin` 时整个 import 面未被检查；`SEAM_C4_UNCOVERED` 的存在就是让"没被扫"与"扫过且干净"分开。反过来，C4a 的 `INFO C4a-exempt` 行是**已知例外**而非通过：读输出的人应当能看到它，而不是被吞掉。
- R3 判的是**声明与装配的一致性**，不是替换的正确性：登记表能证明"关掉的行有人认领、shadow 的服务有人认领、退出条件非空"，不能证明那个替换在运行期行为正确（那是 §2 之外的产品验收面）。
- 静态扫描看不到的东西：模板字符串里拼出来的 specifier、运行期动态 `import()`、通过 `require` 之外的反向依赖、以及"代码没变但宿主升级后语义变了"。这些仍是 reviewer 的判断面。

这条脚本的门禁位置见 §5.3——它**不在**合并门的 12 条腿里。完整的跑法是 `node scripts/devex.mjs run security`：`--selftest` → 9 个 `--plugin` + `--plugin-base .` + `--require-coverage packages` + `--forks …` 的全量判定（当前 0 findings / 6 条 C4a-exempt INFO）→ lint 身份 diff → 诊断自检。

---

## 3. 专章二：约束不可扩大，也不可缩小

### 3.1 读法三条

1. **按对象读，不按形容词读**。"不得修改 upstream 源码"的宾语是"源码"，不是"upstream"；判断落在**该文件是否属于 host 树的工作区源码**上，而不是落在"是否与 host 有关"上。
2. **按可检的痕读**。一条约束的边界就是它判红处能看到的痕。看不到痕的行为，即使意图可疑，也不构成该条约束的违反；它可能违反另一条。
3. **不可缩小同样是缺陷**。把 A-04 缩成"只禁 patch-package"，会放过 postinstall 内联 fs 写；把 C-06 缩成"不删证据"，会放过重写既有证据。缩小的读法与扩大的读法一样会造成漏判。

### 3.2 二十条边界例

| 约束 | 算违反 | 不算违反 |
| --- | --- | --- |
| A-01 host 树只读（R1） | 在 host 树内 `sed -i` 改一行；porcelain 非空 | 读该文件；对树跑 `git status` |
| A-04 lifecycle | postinstall 里含 `git apply` 或内联 `fs.writeFile` | `node <脚本>.mjs` 形式的包装 |
| A-04 patch 目录 | `patches/` 里有命中 host 自身包的 `*.patch` | upstream 自带的第三方包 patch（INFO） |
| A-05 公开面 | import host 包 `exports` 之外的子路径 | import `exports` 内声明的子路径 |
| A-05 相对逃逸 | 插件内 `../../` 走进 host `src` | 插件自己目录内的相对 import |
| A-06 C5 快照 | 前后 porcelain 或 diff 不一致 | 操作方没抓快照（应判"未测"，不是"通过"） |
| A-01 `--exclude` | 用它把 host 自身包排除出扫描 | 用它跳过 fixture 树避免自匹配 |
| B-02 push | `git push` 到任意远端（无一次性许可） | 本地 commit / 建分支（不出仓） |
| B-04 force-push | 对 gated 分支 `--force` | 在自己 task 分支上改写后 force |
| B-05 冻结锚点 | 移动 `AGENTS.md`:53 点名的那条冻结分支 | `git ls-remote` 读取该 ref |
| C-01 只追加 | 改写或删除既有日志行 | 在日志末尾追加新条目 |
| C-03 冻结文档 | 编辑四份 20260829 冻结文档正文 | 引用、摘录其片段 |
| C-05 dist | 手改 `packages/**/dist/**` | 重新构建生成 dist |
| C-06 证据 | 删除或重写既有证据文件 | 新增证据（超限时走 allowlist 带 reason） |
| D-09 镜像 | 手改 `current-state.json` 的值 | 由 `docs:sync --write` 重新生成 |
| D-11 禁用词 | 把旧词用作字段名/标识符/键 | 在带 ISO 日期的考古句里引述 |
| E-12 体积上限 | 新增 >1 MiB 证据且无 allowlist 条目 | 截止日之前已存在的祖父条目 |
| F-01 稳定实例 | 启动/停止/重建 :3080，或写其 DSH_HOME | 只读探测该端口是否在听 |
| F-06 端口保留 | WorldFactory 把 3180 租给某个 World | §2 手动启动或 kit 使用 3180 |
| H-05 标记位置 | 标记进路径、标识符、测试名、用户可见串 | 带 ISO 日期的注释、冻结证据目录 |

### 3.3 每条例的边界为什么长这样

上表每一行的边界都不是任意的，它由判红处的实现决定。举三例：

- **C-06 的边界在 diff 过滤器**。`eb3-evidence-guard` 只判新增（diff 的 `A`），删除与改写不在它的判定范围（`scripts/eb3-evidence-guard.mjs`:40-41 明写 "WHAT IT DOES NOT DO. It does not grade modifications, renames or files outside the evidence…"）。所以"新增证据"是自动判定的，"改写既有证据"不是——后者靠 reviewer 读 diff。这也正是 C-06 被归为**部分自动**的原因。
- **F-01 的边界在"谁承担后果"**。:3080 是人的稳定开发实例，脚本能表达的是常量 `STABLE_INSTANCE_PORT = 3080`（`tests/paths.mjs`:138）与若干拒答文案，不能表达"你刚才是不是动了它"。所以违反的判定只能靠人：证据目录里是否出现了对 :3080 的启停记录。
- **D-11 的边界在词形，不在词**。被禁的是 Camel 形式的 member 标识（`docs/CONVENTIONS.md`:62-64），不是"任何提到该概念的句子"。当成字段名是违反，当成历史引述不是。这条区分由 `docs/terminology.md` 的机器读表与 `loadDeprecatedTerms()` 共同强制（同处）。

### 3.4 一条约束的两个方向都不能动

以 A-04 为例，它的五种手段在同一行里并列：

> 不得修改 upstream 源码；不得 import/使用 upstream 私有/内部 API；不得使用 patch-package / pnpm patch / postinstall 改写 upstream；不得 git apply Team patch 到 upstream/host 树；不得 vendored 修改过的 upstream 副本。

锚点 `AGENTS.md`:51。五种手段各自对应扫描器的一段：手段 1 由 C5（porcelain 空）兜底，手段 2 由 C4 兜底，手段 3 由 C1a/C1b/C2/C3 兜底，手段 4 由 C3 的 `git apply`/`git am` 标记兜底，手段 5 无独立扫描面（vendored 副本的"是否被改过"需要与 upstream 逐字节比对，仓库内没有这条腿）。

因此正确读法是"五种都要禁，其中四种有机器面、一种只有人面"，而不是"有机器面的才算禁"。把没有机器面的第五种读掉，就是缩小。

第五种手段的机器面缺口是【实现空白】：约束文本禁 vendored 改版（`AGENTS.md`:79），而 `scripts/verify-zero-core.mjs`:2-45 列举的 C1–C5 里没有"与 upstream 逐字节比对"这一项。缺口本身不改变约束的效力，只改变它的判定方式。

### 3.5 明确非目标：不承诺不是缺口

**当前裁决**：本产品对受管执行边界的承诺范围是「受信同进程工具在受限 Service 或真实 OS 边界下的常规使用方法」。ADR 在 D1 末尾把这条承诺的边界写成九项**明确非目标**（新工具算法、重写 `ToolDefinition`、逐工具 `EffectSet` / 完整效果类型系统、跨平台完全等价、远端云服务内部 I/O 沙箱化、事务回滚、形式化安全证明、消除文件 hardlink 全局别名、所有未知 JS 插件即插即强隔离），并另起一句单列「**工具调用频率不进入架构或信任边界决策**」；其中四项最常在评审里被当成缺口报上来：**频率那句**、**无事务回滚**、**无形式化安全证明**、**无跨平台完全等价**。

- 依据：`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:41`（D1 「明确非目标」整句，含末句「工具调用频率不进入架构或信任边界决策」）。
- 被取代：无。此前各阶段没有把这几项写成产品目标，D1 是第一次把它们显式写成非目标；本条不改写任何早期文档正文。

读法有三条，缺一条就会把非目标读回成待办。第一，**非目标不是"做不到"的自认**，而是范围裁决：以「没实现跨平台完全等价」「没有形式化证明」为由提出的 finding 不成立，除非能指出某条现行裁决**隐含依赖**该项（例如把某条约束的效力建立在"回滚保证"上）。第二，**非目标不能被反向读成放宽**：它只说明不承诺到哪一层，不说明承诺层内可以少做——承诺层内的读 / 写 / 网络边界仍由 A5-NATIVE / A5-BOUNDARY / A5-FALLBACK 三条不变量强制（`ADR.md:45-51`）。第三，**频率这条要单独看**：不受治理的只有「调用得多快」，不是「调用得对不对」；单次调用的准入与 I/O 上界仍在治理面内（`25-single-call-permission.md`、`22-capabilities-and-tool-io.md`），把频率非目标扩张成"调用准入也不管"是缩小约束。

这四项在本卷 §4 的 104 条里**没有对应条目**，不是因为漏收，而是因为它们不是约束：约束是"必须做到"，非目标是"不要求做到"。同理它们也不进 §5 的 48 条无自动判定清单——那一节的对象是"有约束但没有机器面"，不是"没有约束"。

---

## 4. 全量 104 条

以下九张表逐条列出编号、要点、来源锚点、自动判定状态与判定工具。"判定工具"列给的是**判红处**的名字；每条腿判什么、失败码全表、waiver 语义归 `11-gate-and-verdict-law.md`。锚点行号均已回读；标注"脚本注释"的条目，其规范正文不在本仓库。

### 4.1 A · 主机 seam（R1–R3）与 upstream 边界（14 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| A-01 | host 树保持 clean（R1），能力经外部插件 + 公开 seam | `AGENTS.md`:6 | 全自动 | `scripts/verify-zero-core.mjs` C1a–C5（不在门禁腿内） |
| A-02 | 需 host 源码改动 = 阻塞，不是待办 | `AGENTS.md`:6 | 无自动判定 | 语义判断；物理痕迹由 A-01 覆盖 |
| A-03 | `CORE_SEAM_BLOCKER` 八项固定格式 | `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`:493-504 | 无自动判定 | 无解析器；reviewer 对照八项（七项是并列的定位模板，见 §2.4） |
| A-04 | 五种 patch upstream 手段全禁（R1） | `AGENTS.md`:79 | 全自动 | `verify-zero-core.mjs` C1a/C1b/C2/C3 |
| A-05 | 禁 import/使用 upstream 私有/内部 API（R2），每个发货包须有 C4 断言 | `AGENTS.md`:9 | 全自动 | `verify-zero-core.mjs` C4a–C4c + `--require-coverage`（需 `--plugin`） |
| A-06 | 禁 vendored 改版；禁 Team patch 进 host 树 | `AGENTS.md`:79 | 部分 | C5 需人工先抓 status/diff 快照 |
| A-07 | 需改 host 时须给"不改 host 的最好替代" | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md`:6 | 无自动判定 | 散文规则 |
| A-08 | 六条核心不变量（I/O 上界 ⊆ 天花板 ∩ 限制等） | `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`:16-26 | 无自动判定 | host-free 臂逐条钉，无腿按名判 |
| A-09 | 审批只决定是否执行，不改写硬上界 | 同上 `:18` | 无自动判定 | host-free 臂 + 评审 |
| A-10 | 不可用即拒绝（`ENFORCEMENT_UNAVAILABLE` 等） | 同上 `:19-20` | 无自动判定 | 运行时路径产出，无腿解析该码 |
| A-11 | 无第二权威 / 第二 launcher / 第二策略编译器 | `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`:21-22 | 部分 | `state-freshness` 判 `TWO_CURRENT_AUTHORITY` |
| A-12 | 历史绿 ≠ 新验收 | 同上 `:26` | 无自动判定 | 叙述行为 |
| A-13 | CONDITIONAL 不得改写为 PASS | 同上 `:54-57` | 无自动判定 | 表格文本状态无解析器 |
| A-14 | 明列的不在范围的放宽项不得放宽 | 同上 `:326-328` | 无自动判定 | "是否构成放宽"需人判 |

A 类的结构值得注意：自动化率最低的一类，恰好是产品语义最重的一类。三条全自动（A-01/A-04/A-05）判的全是**host 树的物理痕迹与 import 面**（R1 与 R2）；九条无自动判定里，A-08 到 A-14 全部来自当期计划的核心不变量与阶段路线，判的是"这条工程断言是否仍然成立"。R3 的登记面不新增条目：它判的是 A-01 的"整体替换"形态是否被认领，红码落在同一支脚本的 `FORK_REGISTER_*`。

### 4.2 B · git / 分支 / worktree 纪律（12 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| B-01 | 1 task = 1 branch = 1 worktree = 1 writer | `AGENTS.md`:12 | 无自动判定 | 无三元组比对腿 |
| B-02 | 禁 push（用户一次性许可除外） | `AGENTS.md`:53 | 无自动判定 | 远端无脚本判"谁推的" |
| B-03 | `master` = alpha 线；`stable` = 已裁决 RC | `AGENTS.md`:55 | 无自动判定 | 分支语义不在脚本内 |
| B-04 | gated 历史禁 force-push | `AGENTS.md`:53 | 无自动判定 | 仓库无 pre-receive 钩子 |
| B-05 | 冻结分支与冻结锚点不得移动 | `AGENTS.md`:43、`:51` | 无自动判定 | 每轮 `git ls-remote` 人工复核 |
| B-06 | 不得重写 legacy 历史 | `AGENTS.md`:53 | 无自动判定 | `append-only-log` 不覆盖 legacy |
| B-07 | 落后 master 时在草稿态 update-branch（C2） | `docs/ROUTER_RULES.md`:295 | 无自动判定 | 草稿态不同步不会红 |
| B-08 | Ready 后禁 push（head 冻结） | `docs/ROUTER_RULES.md`:296 | 全自动 | `pr-settlement-gate` 判 settlement 覆盖 head |
| B-09 | 一次只做一个状态切换 | `docs/ROUTER_RULES.md`:297 | 无自动判定 | 判定丢失无因果脚本 |
| B-10 | 三上下文同 head success + CLEAN + squash + 钉 SHA | `docs/ROUTER_RULES.md`:292 | 全自动 | `ci-required` 聚合腿 |
| B-11 | 禁五种"为省时而绕过" | `docs/ROUTER_RULES.md`:299 | 部分 | `ci-defer-full` 有面；其余四项无检查 |
| B-12 | 单 PR 墙钟上限 2 小时 | `docs/ROUTER_RULES.md`:300 | 无自动判定 | 无计时器 |

B-08 与 B-10 是 B 类唯二的全自动条目，两条都落在**PR 元数据**上：settlement 是否覆盖当前 40-hex head、三个必需上下文是否在同一 head 上 success。其余十条要么对象是远端配置（B-02/B-04），要么对象是时间与顺序（B-09/B-12），仓库内没有可读证据面。

冻结面的另一半：fork 中旧 Team 实现被冻结为只读历史参考分支与锚点，并记录 upstream / legacy SHA（名称与 SHA 见 `04` §2 `T6 #19` 行出处）。
禁止在该冻结面上继续开发；「作废」不等于删除，历史只追加、不改写。
（`04` §2 `T6 #19` 行出处：冻结开发计划 `:398-452`）

### 4.3 C · 只追加与历史不可变（6 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| C-01 | 执行日志只追加（字节前缀等式） | `scripts/check-append-only-log.mjs`:31-57 | 全自动 | `append-only-log` 腿 |
| C-02 | 修正 = 新的 dated 评论，不得编辑旧评论 | `scripts/pr-settlement-gate.mjs`:140-167、`:196` | 部分 | 判覆盖当前 head，不判"编辑旧评论" |
| C-03 | 四份 20260829 冻结文档只读 | `AGENTS.md`:20 | 无自动判定 | 无按路径拒写的腿 |
| C-04 | memo 文件名为冻结、内容仍受门禁 | `scripts/check-temporary-markers.mjs`:123 | 全自动 | `temporary-markers` 腿 |
| C-05 | `packages/**/dist/**` 不得被改写为产物仓库 | `docs/CONVENTIONS.md`:75 | 全自动 | `artifacts-at-head` 腿 |
| C-06 | 证据只追加，不得删除或重写 | `scripts/eb3-evidence-guard.mjs`:18-40 | 部分 | 只判新增（diff `A`） |

C-01 的判法是"字节前缀等式"：旧内容必须是新内容的字节前缀，否则红码是 `LOG_TRUNCATED_OR_REWRITTEN`（`scripts/check-append-only-log.mjs`:57）。这个判法只覆盖 `dev/agent-workflow/SESSION_ROUTER_LOG.md` 一个文件——C-03 的冻结文档、C-06 的既有证据都不在它的覆盖内。

### 4.4 D · 文档约束（16 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| D-01 | ~~八级文档权威序~~ **已废止（2026-12-09 owner 裁决）**：同一主题以最晚出现的那一次决策为准，载体不设等级、自称冻结不构成例外（当前形态见 `docs/design/04-decision-register.md` T12 #1–#9） | `AGENTS.md`:25-47、`:45`（冲突处理程序四步） | 无自动判定 | 无脚本可判「哪份更晚」；判不了 = §3 OPEN 并升级 owner，不得按便利选一份 |
| D-02 | 当期计划优先（`ROUTER_RULES` §0） | `docs/ROUTER_RULES.md`:35-49 | 无自动判定 | 同上 |
| D-03 | 当前合同 = 两键指针 + 不可变快照 | `AGENTS.md`:47、`:67` | 全自动 | `state-freshness` 腿 Q1–Q8 |
| D-04 | 禁指针与 `graph.yaml#current_contract` 并存 | `scripts/current-authority.mjs`:63 | 全自动 | `state-freshness` 红码 `TWO_CURRENT_AUTHORITY` |
| D-05 | 指针写唯一入口 `switch-authority` | `dev/engineering/README.md`:33-38 | 全自动 | `state-freshness` + `docs:probe` 判 `phase-*` |
| D-06 | 快照唯一写入 `publish-authority` | `dev/engineering/README.md`:36-38 | 全自动 | `state-freshness` 判 digest 与指针一致 |
| D-07 | `registry.yaml` 只写不可推导决策；`current-state.json` 不得手改 | `dev/engineering/README.md`:5-8 | 全自动 | `state-freshness` + `docs:sync --check` |
| D-08 | `verified_*` 必须有现存 `verification_artifacts` | `scripts/gen-current-state.mjs`:226 | 全自动 | `FAKE_VERIFICATION` → exit 1 |
| D-09 | 六字段镜像只复制、不解析 | `dev/engineering/README.md`:46-52 | 全自动 | `LEGACY_MIRROR_VALUE` → exit 1 |
| D-10 | 术语首用与状态词表 | `docs/CONVENTIONS.md`:44-60 | 无自动判定 | 首用无解析器；`docs:probe` 的 `TERMINOLOGY_DEPRECATED` 只读 `docs/terminology.md` 第 4 列（`scripts/doc-checks.mjs`:252-271），不读 `CONVENTIONS.md`:44-60 的 `status` 列 |
| D-11 | 禁用词：Camel 形式的 member 标识 | `docs/CONVENTIONS.md`:62-64 | 全自动 | `docs:probe` + `docs:sync --check` |
| D-12 | memo 顶部必须有 dated banner | `AGENTS.md`:57 | 无自动判定 | 无腿或脚本判；`scripts/check-temporary-markers.mjs`:22-28 的 memo 豁免 (b) 只跳过路径扫描，不要求 dated banner |
| D-13 | 标识唯一 + 引用可解析 | `docs/CONVENTIONS.md`:84-96 | 全自动 | `docs:probe` 判 `id-uniqueness`（`scripts/docs-probe.mjs`:223） |
| D-14 | 计划缺项先补计划，禁口头约定替代 | `docs/ROUTER_RULES.md`:49 | 无自动判定 | 无解析器 |
| D-15 | 文档是快照而非权威，冲突当轮修正 | `AGENTS.md`:91 | 无自动判定 | `docs:sync` 只判可推导视图一致 |
| D-16 | `AGENTS.md` 不保留 SHA 副本 | `AGENTS.md`:1-2、`:23` | 全自动 | `state-freshness` Q6 判 `phase-baseline-ref`（`scripts/ci-pr-gate.mjs`:424-432） |

D 类的 10 条全自动分落在三个判定面上：权威指针三脚本——`scripts/current-authority.mjs` 读、`scripts/switch-authority.mjs` 写指针、`scripts/publish-authority.mjs` 写快照（`dev/engineering/README.md`:33-38）；`docs:probe` 的 `id-uniqueness`（`scripts/docs-probe.mjs`:223）；`state-freshness` 的 Q6（`scripts/ci-pr-gate.mjs`:424-432）。唯一读入口 + 唯一写入口 + 不可变快照，使"指针指向谁"成为可判的字节事实，而不是可争议的约定。

### 4.5 E · 门禁与证据（19 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| E-01 | 12 条 leg 与规范顺序（cheap-first） | `scripts/ci-pr-gate.mjs`:167-180 | 全自动 | `LEG_ORDER` 驱动 `LEGS`（`:2363`） |
| E-02 | 每条 leg 必须吐 `DSH-CI-LEG` 行 | `scripts/ci-pr-gate.mjs`:196-197 | 全自动 | `--check-transcript`（`:1382-1449`） |
| E-03 | 缺 `DSH-CI-VERDICT` = fail，不是"没跑" | `scripts/ci-pr-gate.mjs`:201-207 | 全自动 | 同上 |
| E-04 | skip 必须点名，不得静默 | `scripts/ci-pr-gate.mjs`:201-207 | 全自动 | `--check-transcript` 核 `skipped=` |
| E-05 | `--full` 下任何 skip 即失败 | `dev/ci/eb3-ci-manifest.json`:580 | 全自动 | `ci-product` 层命令带 `--full` |
| E-06 | refused 双向校验（说了没拒 / 拒了没说） | `scripts/ci-pr-gate.mjs`:1412-1432 | 全自动 | `--check-transcript` |
| E-07 | refused 合法仅当显式 `--allow-refused <leg>` | `scripts/ci-pr-gate.mjs`:692-699 | 全自动 | 策略表外的 leg 不能声明 |
| E-08 | refused 在最终裁决里折算为 fail | `scripts/ci-pr-gate.mjs`:692-699 | 全自动 | 折算后计数核对 |
| E-09 | 四裁决词表（通过/补充/阻塞/投机通过） | `docs/ROUTER_RULES.md`:161-167 | 无自动判定 | 评审结论无解析器；台账靠人记 |
| E-10 | census 默认可选、`--full` 下必需 | `scripts/ci-pr-gate.mjs`:189 | 全自动 | `OPTIONAL_BY_DEFAULT` |
| E-11 | transcript 文件名的净化规则 | `scripts/ci-pr-gate.mjs`:774-786 | 全自动 | `--self-test` 自测不安全路径 |
| E-12 | 证据单文件 1 MiB 上限 | `scripts/eb3-evidence-guard.mjs`:82 | 全自动 | `eb3-evidence-guard` exit 1 |
| E-13 | 禁提交 raw capture 命名 | `scripts/eb3-evidence-guard.mjs`:23-26 | 全自动 | `isRawCaptureName` |
| E-14 | 禁提交逐字机读产物（含祖父线） | `scripts/eb3-evidence-guard.mjs`:43-53 | 全自动 | `isVerbatimArtifactName` |
| E-15 | allowlist 条目必须带非空 reason | `scripts/eb3-evidence-guard.mjs`:134-138 | 全自动 | `EVIDENCE_ALLOWLIST_INVALID` |
| E-16 | `artifacts-at-head` 四答案；无 token 即 refusal | `scripts/check-artifacts-at-head.mjs`:61 | 全自动 | `artifacts-at-head` 腿（`:255-270`） |
| E-17 | settlement 必须覆盖当前 head；`DO-NOT-MERGE` 拒合 | `scripts/pr-settlement-gate.mjs`:194-197 | 全自动 | `pr-settlement-gate`（脚本注释） |
| E-18 | CI 声明与 workflow 必须一致 | `scripts/eb3-ci-required.mjs`:11-21 | 全自动 | `eb3-ci-required`（ci-integration 层） |
| E-19 | host 拒绝例外必须是带 `why` 的对象形式 | `scripts/eb3-ci-required.mjs`:728-758 | 全自动 | `CI_HOST_REFUSAL_WAIVER_*` 系列红码 |

E 类是自动化率最高的一类（18/19），因为它约束的对象就是门禁自身：leg 的声明、leg 的输出、verdict 的记账、证据的体积与命名。唯一无自动判定的是 E-09——四裁决词是**评审者的结论词**，没有解析器能判"这个'通过'是否有充分证据"。

E-17 的约束原文引自脚本注释而非规范正文：`§8.5.1`–`§8.5.5` 的条款本体不在本仓库（`scripts/pr-settlement-gate.mjs`:194-197 引用它们）。

### 4.6 F · 测试与运行时（10 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| F-01 | 一切运行时验证用专用测试实例，绝不碰 :3080 | `docs/TEST_METHODS.md`:3-5、`:53` | 无自动判定 | 常量 + 拒答文案，无腿 |
| F-02 | 只允许 pristine upstream 作测试运行时源码 | `AGENTS.md`:45 | 无自动判定 | 无腿校验被 boot 的树是否 pristine |
| F-03 | 基线 pin 唯一来源 `tests/paths.mjs`，禁硬编码代次 | `AGENTS.md`:45 | 无自动判定 | 无 lint 规则禁字面量 SHA |
| F-04 | DSH_HOME 必须在会话工作区内 | `docs/TEST_METHODS.md`:13 | 无自动判定 | 沙箱拒绝 ≠ 门禁判定 |
| F-05 | 端口族（3180-3199 / 3491-3500 / 13000-13099 / 13100-13199） | `tests/paths.mjs`:118-131 | 无自动判定 | 常量是数据；无腿校验实际绑定 |
| F-06 | 3180 不租给 World | `tests/paths.mjs`:96-99 | 无自动判定 | 常量 + 注释表达规则 |
| F-07 | :3080 只允许只读探测 | `tests/paths.mjs`:138 | 无自动判定 | 常量表达；无腿 |
| F-08 | alpha host 只做测量，拒跑无豁免 | `docs/TEST_METHODS.md`:386-396 | 无自动判定 | 文档级约束 |
| F-09 | 测试树 porcelain 必须为空 | `docs/TEST_METHODS.md`:16 | 无自动判定 | C5 需人先抓快照 |
| F-10 | 构建/安装链固定写法（`--ignore-scripts`、经 pnpm） | `docs/TEST_METHODS.md`:20-30 | 无自动判定 | 无腿解析构建命令 |

F 类是全表唯一**零自动化**的一类。原因在对象：这十条约束的对象是"某一次运行用了哪棵树、哪个端口、哪个 home、哪条命令"。仓库里有常量（`tests/paths.mjs`）、有拒答文案、有文档，但没有一条腿能观测"你刚才实际启动了什么"。违反的表现不是文件差异，而是**运行痕迹**——所以只能靠证据目录里的人读。

测试基础设施的落点固定为四件事：`tests/homes/<world>`（DSH_HOME 必须在工作区内）、pristine 运行时、端口回归 3180 族、file policy `workspace-write`。
pristine 运行时落在 `tests/deepseek-harness-test-use`；另有两条同时成立：测试实例默认跑真实模型，key 经环境变量或 `$DSH_HOME/.credentials.yaml` 供给、不进仓也不打印。
（落点/端口/home 见 `docs/TEST_METHODS.md:5`、`:13`、`:37`；`workspace-write` 的沙箱实测见 `:70`；凭据边界见 `docs/TRIAL-GUIDE.md`:1150-1175）

一切需要运行中 DSH 实例的验证——host smoke、插件 composition、Gate 复跑、E2E——必须用专用测试实例。
稳定开发实例 `:3080` 及其 `DSH_HOME` 严禁影响，这一条没有例外窗口。
（`docs/TEST_METHODS.md:3`）

端口族 = `3180-3199`、`3491-3500`、`13000-13099`、`13100-13199`（唯一来源是 `tests/paths.mjs` 的 `TEST_PORT_RANGES`；第四段 `13100-13199` 由 2026-12-03 round 129 的三代端口分区补入，alpha host 租 `13100-13149`，见 `tests/paths.mjs:106-127`）；`3080` 禁用。
`3180` 永不租给 World，留给手动启动与 kit；`DSH_HOME` 必须在工作区内，这是 workspace-write 的硬约束。
（`docs/TEST_METHODS.md:14`、`:13`）

### 4.7 G · 等待与协作纪律（12 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| G-01 | 用 `bash sleep` 在当前轮内等待，不空转 goal 轮次 | `AGENTS.md`:59 | 无自动判定 | 会话行为无脚本可判 |
| G-02 | sleep 时长按被等任务的实际复杂度 | `AGENTS.md`:59 | 无自动判定 | 同上 |
| G-03 | 醒后检查任务实际落点 | `AGENTS.md`:59 | 无自动判定 | 同上 |
| G-04 | 禁"本轮无进展"式短轮次 | `AGENTS.md`:60 | 无自动判定 | 同上 |
| G-05 | 同一 PR 连续 3 轮 review 未收敛 → 阻塞 | `docs/ROUTER_RULES.md`:44、`:129` | 无自动判定 | 无轮次计数脚本 |
| G-06 | 评审独立性：审查者不得参与本 PR 实现 | `docs/ROUTER_RULES.md`:151-152 | 无自动判定 | settlement 只判覆盖，不判身份 |
| G-07 | 不得自行关闭用户 issue | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md`:490 | 无自动判定 | GitHub 侧无检查 |
| G-08 | 会话/子任务开始必读三份文档（含 workflow 代理） | `AGENTS.md`:16 | 无自动判定 | 无痕迹可检 |
| G-09 | 文件所有权：每个任务只有一个 writer | `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md`:315-324 | 无自动判定 | 无 CODEOWNERS 式检查 |
| G-10 | `docs/plans/active/` 禁 worker 改动 | `AGENTS.md`:31 | 无自动判定 | 计划所有权靠人守 |
| G-11 | 分档执行，大改动先出计划 PR | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md`:486-489 | 无自动判定 | "是否夹带"需人判 diff |
| G-12 | 裁决落地：写执行日志 + `STATUS.md` | `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md`:485 | 部分 | `append-only-log` 判只追加，不判内容 |

G-12 是 G 类唯一的"部分"：`append-only-log` 腿能保日志**只追加**，但不能保"裁决真的被记下来了"。后者是内容判断。

### 4.8 H · 临时标记与词汇（9 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| H-01 | 8 个 marker family | `scripts/check-temporary-markers.mjs`:66-107 | 全自动 | `temporary-markers` 腿 |
| H-02 | 3 类 kind：path / identifier / prose | `scripts/check-temporary-markers.mjs`:109 | 全自动 | `kindOf()`（`:153-154`） |
| H-03 | 每个 (marker,file,kind) 三元组集合等式 | `scripts/check-temporary-markers.mjs`:383、`:395` | 全自动 | `MARKER_NEW` / `MARKER_STALE_BASELINE` |
| H-04 | `--write-baseline` 拒增长，除非 `--allow-growth` | `scripts/check-temporary-markers.mjs`:497 | 全自动 | 红码 `BASELINE_GROWTH` |
| H-05 | 标记只许出现在带日期注释/冻结证据里 | `docs/CONVENTIONS.md`:11-19 | 全自动 | `kind` 判定 + 日期豁免 |
| H-06 | 不使用百分比阈值 | `docs/CONVENTIONS.md`:21-27 | 全自动 | 无阈值参数可放宽 |
| H-07 | 五条豁免（历史文件、memo 等） | `scripts/check-temporary-markers.mjs`:22-28 | 全自动 | 豁免表（`:123`、`:208`） |
| H-08 | 退出码三态 + `DSH-MARKERS-VERDICT` 单行 | `scripts/check-temporary-markers.mjs`:412 | 全自动 | 单行解析；exit 2 ≠ 通过 |
| H-09 | 自测入口固定 | `docs/CONVENTIONS.md`:95-96 | 全自动 | `pnpm check:markers:controls` |

H 类是唯一**全自动**的一类。原因是它的对象是纯文本 + 集合等式：8 族 × 3 kind × (file) 的三元组计数与基线逐项比，增长红 `MARKER_NEW`、消失红 `MARKER_STALE_BASELINE`（`scripts/check-temporary-markers.mjs`:383、`:395`）。没有"阈值"这个可调项，因此也没有缩小的空间。

### 4.9 I · Blueprint 授权与保存源（6 条）

| 编号 | 约束要点 | 来源锚点 | 自动判定 | 判定工具/依赖 |
| --- | --- | --- | --- | --- |
| I-01 | Blueprint 是一个 YAML frontmatter 文档，无 markdown 正文 | `.agents/skills/team-blueprint-authoring/SKILL.md`:8-12 | 全自动 | `validate-save` 结构检查器 |
| I-02 | 强校验码三件套：整份文档 or 全部拒绝 | `.agents/skills/team-blueprint-authoring/SKILL.md`:10-12 | 全自动 | `BLUEPRINT-VALIDATE REFUSED code=<...>` |
| I-03 | 保存源只认 `*.yaml`/`*.yml`；`*.draft.*` 是暂存面 | `.agents/skills/team-blueprint-authoring/SKILL.md`:28-43 | 部分 | 索引 + 路径分隔符拒绝 |
| I-04 | `validate-save` 是 inspector，不是强解析器 | `.agents/skills/team-blueprint-authoring/SKILL.md`:48-54 | 无自动判定 | 取证行为（是否把 PASS 当强校验） |
| I-05 | 一文档一 `schemaVersion`，字段集闭合；退役平面不得再写 | `.agents/skills/team-blueprint-authoring/SKILL.md`:61-65、`:14-19` | 部分 | `MALFORMED_DTO`；退役平面需人判 |
| I-06 | `blueprint-fence` 不得新增 offending path | `scripts/ci-pr-gate.mjs`:2587 | 全自动 | `verify-blueprint-version-clean.mjs` |

I-04 与 I-06 的关系是本类最容易读错的地方：I-06 的腿能判"有没有新增 offending path"，但**一条被测试调用的脚本才是门禁**；`scripts/verify-blueprint-version-clean.mjs`:16 自己就拿 `scripts/verify-zero-core.mjs` 当反面先例（"a script no test calls"）。这条自省正是 A-01 与 §5.3 所述事实的同一面。

---

## 5. 专章三：48 条无自动判定

### 5.1 清单与保证来源

48 条按类分布：A 9、B 9、C 1、D 6、E 1、F 10、G 11、I 1。"靠什么保证"一列指的是**判定的实际承担者**，不是理论上的承担者。

| 编号 | 约束要点 | 靠什么保证 |
| --- | --- | --- |
| A-02 | 需 host 源码改动 = 阻塞而非待办 | reviewer 判"是否真的需要"；痕迹由 A-01 工具兜底 |
| A-03 | `CORE_SEAM_BLOCKER` 八项格式 | reviewer 逐项对照；缺项即退回 |
| A-07 | 须给"不改 host 的最好替代" | reviewer 判替代方案是否存在且成立 |
| A-08 | 六条核心不变量 | reviewer + host-free 臂的证据文件 |
| A-09 | 审批不改写硬上界 | reviewer + host-free 臂的拒绝证据 |
| A-10 | 不可用即拒绝 | reviewer + 运行时路径的结构化错误证据 |
| A-12 | 历史绿 ≠ 新验收 | 主 Agent 汇报纪律；不得把旧矩阵折算等级 |
| A-13 | CONDITIONAL 不得改写为 PASS | reviewer 对照计划表的原始状态 |
| A-14 | 明列放宽项不得放宽 | owner 裁决；"是否构成放宽"由人判 |
| B-01 | 1 task = 1 branch = 1 worktree = 1 writer | 计划 lane 所有权 + reviewer 核对 |
| B-02 | 禁 push（一次性许可除外） | 主 Agent 授权；远端审计事后发现 |
| B-03 | `master`/`stable` 语义 | 主 Agent 的 Gate 与发布裁决 |
| B-04 | gated 历史禁 force-push | 远端历史复核；无钩子可依 |
| B-05 | 冻结分支/锚点不移动 | 每轮 `git ls-remote` 复核并留痕 |
| B-06 | 不重写 legacy 历史 | legacy 所有者裁决 + reviewer |
| B-07 | 草稿态 update-branch（C2） | reviewer 核对 PR 状态与 base |
| B-09 | 一次只做一个状态切换 | 主 Agent 自身纪律；判定丢失靠人察觉 |
| B-12 | 单 PR 墙钟 2 小时 | 主 Agent 停工上报 |
| C-03 | 四份冻结文档只读 | reviewer 读 diff；`docs:sync --write` 声明不覆盖 |
| D-01 | 单一时间规则（2026-12-09 起；「八级权威序」已废止） | 冲突时主 Agent 判「谁更晚」并记下两侧出处与日期；判不了 = 进台账 §3 OPEN 升级 owner |
| D-02 | 当期计划优先 | 同上；计划与协议冲突时按 §0 裁决 |
| D-10 | 术语首用与状态词表 | reviewer 对照 `CONVENTIONS.md`:44-60 的 `status` 词表与术语首用；无脚本读该列 |
| D-12 | memo 顶部 dated banner | reviewer 逐文件读顶部 banner；无腿或脚本检查 |
| D-14 | 计划缺项先补计划 | 主 Agent 补计划文档后再执行 |
| D-15 | 文档是快照，当轮修正 | 主 Agent 发现冲突即当轮改文档 |
| E-09 | 四裁决词表 | reviewer 给出且仅给出四词之一；台账人记 |
| F-01 | 绝不碰 :3080 | 人读证据目录有无启停记录 |
| F-02 | 只允许 pristine upstream 运行时 | 人核对被 boot 的树与 pin |
| F-03 | pin 唯一来源、禁硬编码代次 | reviewer 读常量引用 |
| F-04 | DSH_HOME 在工作区内 | 人看启动命令与 home 路径 |
| F-05 | 端口族 | 人看实际绑定端口 |
| F-06 | 3180 不租给 World | 人看 WorldFactory 分配记录 |
| F-07 | :3080 只读探测 | 人看探测方式 |
| F-08 | alpha host 只测量 | 人判某次运行是否越界到产品面 |
| F-09 | 测试树 porcelain 空 | 人先抓 `git status --porcelain` 再看结果 |
| F-10 | 构建/安装链固定写法 | 人比对构建命令与产物 |
| G-01 | `bash sleep` 当前轮内等待 | 会话行为；协调者自守 |
| G-02 | sleep 时长按复杂度 | 同上 |
| G-03 | 醒后检查真实落点 | 同上 |
| G-04 | 禁"无进展"短轮次 | 同上 |
| G-05 | 3 轮未收敛即阻塞 | 协调者计数并转 §5 阻塞 |
| G-06 | 评审独立性 | settlement 中如实披露有无独立席位 |
| G-07 | 不得自行关闭用户 issue | 用户或作者复核后关闭 |
| G-08 | 会话开始读三份文档 | 主 Agent 检查；无痕迹可检 |
| G-09 | 每任务一个 writer | 计划 lane 所有权 + reviewer 核对 diff |
| G-10 | `docs/plans/active/` 禁 worker 改动 | 计划所有权；diff 里的人判 |
| G-11 | 分档执行、先计划 PR | owner 分档裁决；reviewer 判是否夹带 |
| I-04 | `validate-save` 是 inspector | reviewer 判取证方式，不接受 inspector PASS 当强校验证据 |

### 5.2 48 条不是缺陷清单

把 48 条读成"门禁有 48 个洞"是错的。它们可以按对象分三组：

- **对象是人的行为**（G 类 11 条、B-09、B-12、G-07）：等待、状态切换节奏、issue 关闭权。这些行为发生在会话与远端，仓库里没有痕迹面。
- **对象是语义判断**（A-02、A-03、A-07、A-12、A-13、A-14、D-01、D-02、D-10、D-12、D-14、D-15、E-09、I-04）：是否"真的需要"、是否"构成放宽"、是否"有充分证据"。这些判断本身就是评审的产出，能被脚本判掉的话评审就没有内容了。
- **对象是某一次运行的环境**（F 类 10 条、C-03、B-01、B-05、B-06、B-07）：用了哪棵树、哪个端口、哪个 home、哪个分支。可枚举成常量，不可观测成判定。

三组的共同点是：**判定需要仓库外的信息**（会话行为、远端配置、运行痕迹）。加一条腿并不能把它们变自动，只会把人的判断挪进脚本里。

### 5.3 一个硬事实

`scripts/verify-zero-core.mjs` 是 R1–R3 的机器面，但它不在 12 腿内，也不在 `dev/ci/eb3-ci-manifest.json` 里。它只在 `scripts/devex.mjs` 的 security profile 运行（`--selftest` + 9 包全量判定 + 登记表），因此 A-01 / A-04 / A-05 的"全自动"可运行但不在必过路径。这个缺口是**已知且被写下来的**：把它变成门禁腿需要 CI 侧有一棵 pristine 宿主树，而 12 腿全部 host-free（见 §5.1 与 `11-gate-and-verdict-law.md`）。

---

## 6. 证据边界

1. **v4 报告的锚点行号与本卷基线有系统性漂移，本文未复现 v4 的原始行号。** 例：`AGENTS.md` 红线首条 v4 引 `:53`，本卷引 `:79`；目录表的 `docs/plans/active/` 行 v4 引 `:34`，本卷引 `:31`；`docs/ROUTER_RULES.md` 的 PR 协议区 v4 引 `:281-284`，本卷引 `:292-300`。凡与 v4 不一致处，本卷一律按 `CANON.md` §8 声明的行号快照取，逐条回读过一次。
2. **A-07 的"最好的替代"只在两处读到。** `docs/plans/issue-fix/OWNER-DECISIONS-20261207.md`:6 与当期计划 `:14-26`，未在第三处复核其完整措辞。
3. **E-17 的约束原文引自脚本注释。** `§8.5.1`–`§8.5.5` 的规范正文不在本仓库，只在 `scripts/pr-settlement-gate.mjs`:194-197 以注释形式被引用；其正本位置未能定位。
4. **D-11 的禁用词未逐字复写。** 逐字形式在 `docs/CONVENTIONS.md`:62-64，并由机器读表强制；本文只陈述到"Camel 形式的 member 标识"这一层。`docs/terminology.md` 的机器读表本身未打开核对。
5. **F-01 的分类存在报告内部不一致。** v4 在 F-01 的"违反的判定方式"里写"部分自动"（理由是端口常量与拒答文案存在），但同一报告的统计表把 F 类计为 10 条全无自动判定。本文按统计表归类；差异记于此，不下结论。
6. **B-02 / B-04 的"无自动判定"只对仓内可读证据成立。** 远端分支保护（required checks、禁 force-push、推送者限制）的配置在仓库内不可读；若 GitHub 侧存在保护规则，这两条的判定面需按远端配置修正。
7. **`ci-census` 层未逐条读。** 本文只读了 manifest 的 `ci-product` 层（`dev/ci/eb3-ci-manifest.json`:570-595）并对全库检索了 `verify-zero-core`；`ci-census` 的 13 条 leg 未逐条核对，故"不在 manifest 任何 layer"这一断言的依据是检索而非逐层阅读。
8. **12 腿逐腿细节属 11 篇。** 本文只到"哪条腿、哪个红码"的粒度，未展开每腿的失败码全表、waiver 合法性与 transcript 重判器的全部规则。
9. **15 个 host 公开服务与 seam 清单引自 v5 报告，未回读 upstream 源码。** 本文提到"公开 seam"时依据的是本仓库的约束文本与扫描器实现；upstream 侧的公开面细节以 upstream 公开契约为准，属外部事实。
10. **标记基线数（文件数 / 出现次数 / `growth_waivers` 条数）不写死，唯一取值 = `node scripts/check-temporary-markers.mjs` 的 `DSH-MARKERS-VERDICT` 行（与 `CANON.md:60` 同款口径），本轮未重跑复核。** H 类的判定机制我回读了脚本，数值本身不回填。
11. **未核对 `packages/tools` 与产品侧的 15 个工具实现。** 本文不需要该数字；若读者需要工具面约束，见 `22-capabilities-and-tool-io.md`。
12. **A-06 的"vendored 副本"无独立扫描面。** 五种 patch 手段中第五种（vendored 改版）在 `scripts/verify-zero-core.mjs` 里没有对应检查项；本文据此说它有机器面缺口，这一判断依据的是脚本头部列举的 C1–C5 不含该面，而非发现了某个被禁用的检查。
13. **R3 登记表的"退出条件"是声明，不是验证。** `dev/engineering/forked-upstream-plugins.yaml` 的每条退出条件都由人写成散文，扫描器只判它非空且不是 `none`/`n/a`/`tbd`（`scripts/verify-zero-core.mjs`:737）；"这个退出条件是否真的可达"仍是 reviewer 的判断面，没有任何机器读得懂那句英文。
14. **旧 token 只活在冻结层、历史条目与代码注释里，不在生效表述里。** 改写面 = 规范性/读者面：`AGENTS.md`:6、`docs/ROUTER_RULES.md`:47、`docs/design/**`、根 `README.md`、`docs/CONVENTIONS.md`:80、`docs/INSTALL.md`:19、`docs/RELEASE.md`、`docs/TEST_METHODS.md`:142、`docs/PREVIEW-STOP-SEMANTICS.md`:8、`docs/RECOVERY.md`:91、`docs/TRIAL-GUIDE.md`:291、7 个 `packages/*/README.md` 与根 `package.json:5` 的包描述；这些位置只把旧 token 用作「已退役」的引用。原样保留面 = `docs/plans/**`（含 ADR §D6 的 `:83`）、`docs/STATUS.md` 的 dated 条目、`dev/agent-workflow/**`、`docs/trial/**`、`docs/repairs/**`、`docs/contracts/**`、`docs/alpha2-capability-completion-code-review.md`，以及 `packages/**/src`、`tests/**`、`scripts/**` 里的注释。截至 2026-12-09 全仓仍有 1813 个文件带该 token（`dev/agent-workflow/**` 1624、`docs/**` 96、`tests/**` 68、`packages/**` 22、`scripts/**` 1，`.github/**` 0）。**没有做全仓替换**：其中绝大多数是证据与历史，删改等于改写记录；代码注释不构成放行依据（判红的是 `scripts/verify-zero-core.mjs` 与 `AGENTS.md`:79 的红线），逐条改写只会把教义变更混进实现改动里。
15. **C4a 的测试运行时例外只核到当前唯一实例。** 例外判据（测试段 + 目标落在 `tests/deepseek-harness-test-use` 内）由 `scripts/verify-zero-core.mjs`:414-425 给出，当前树上命中 1 个文件 6 条 import；是否有别的分支或分支外工作树存在同类但不满足判据的形状，未核。


## 附录：历史裁决补录（2026-12-10）

- **恢复场景有四类恒禁，且「动历史」是审批门不是冷启动步骤**。**当前裁决**：任何重写共享历史、移动权威指针或删除一个 world 的操作，必须被写下来并标 `UNRUN` 加理由——它们是 **approval-gated 操作，不是冷启动步骤**；每次尝试前都要在 `dev/agent-workflow/SESSION_ROUTER_LOG.md` 里留下显式授权记录。恢复中**永远禁止**：force-push 已 gated 的历史、手改 `dev/engineering/current-authority.json` 或其快照、碰 3080 端口或 `~/.dsh`、patch pristine 宿主树。**出处/依据**：`docs/RECOVERY.md:3-10`、`:78-79`、`:89-91`；单条红线在别处的锚点见本篇正文（force-push = `docs/design/10-constraints.md:274` B-04，端口 = `docs/design/10-constraints.md:205` F-01）。**被取代版本**：无——此前本篇只有逐条红线，没有「恢复场景的聚合禁区 + 历史移动逐次授权」这条聚合裁决，读者容易把 revert 当常规修复。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **机制增长前必须先证明「既有事实确实缺失」**。**当前裁决**：在引入任何新的装配发现、运行时追踪或注册语义之前，必须先检查既有的工具注册表、工具运行时、Provider 与 OS 后端**是否已经掌握该事实**；只有信息确实缺失时才扩展机制。审查者除找所选方案的漏洞，还必须回答「这个方案原本是否必要」。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md:31`（2026-11-03 owner 架构审查项第 5 条）。**被取代版本**：无——这是新增的审查项，此前设计集没有任何一条约束「机制增长」本身的必要性证明。
