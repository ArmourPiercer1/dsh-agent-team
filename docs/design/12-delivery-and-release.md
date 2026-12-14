# 12 — 交付与发布

> 观察点：`13d6d2bd1`（2026-12-09 的仓库树）。
> 本篇承载 `04-decision-register.md` 的 23 条当前裁决（T10 #1–#22 与 T6 #7——前者是该主题全部登记行，后者是受治 Member 预设的默认面，写在 §2.5），按机制重排；逐主题台账是 `04` 的 T10 段。

范围：分支策略、tag 纪律、release candidate 的定义与保护、`release BLOCKED` 的含义、trial 线与 release 线的边界、支持宿主声明面、`verifiedFor` 两轨申报、提升环（promotion ring）。非范围：门禁腿与判词语言归 `11-gate-and-verdict-law.md`，宿主 seam 与 fork 登记归 `30-host-seams.md`，逐条实现状态归 `40-implementation-status.md` 与 `41-audit-findings.md`。本篇只转录已裁决的结论，不新增裁决。

---

## 1. 分支与 tag 纪律

分支与 tag 是交付面的第一层形状：哪些 ref 存在、各自承载什么、什么动作允许改写它们。这一层没有脚本判红（`docs/design/10-constraints.md:273` 把 B-03 记为「无自动判定」），所以结论必须以陈述句固定下来。

### 1.1 仓库与工作区拓扑

**Team 的开发落在独立仓库 `dsh-agent-team`，不再在 `deepseek-harness` fork 中开发；本地拓扑是四个职责分离的 checkout/worktree**（T10 #1；出处 `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:113`、`:326-331`）。

四个工作区的分工在同处定死：`deepseek-harness-upstream/` 只承载宿主兼容性与 0-core 核验、不得承载 Team patch，`deepseek-harness-fork/` 保留用户自己的通用 fork 功能但 Team 不以它为 required host，`dsh-agent-team/` 是唯一 active Team 开发仓库，`legacy-team-reference/` 是只读参照点（`:326-350`）。

被取代：交付序列「11 Phase / 10 Gate（P0 → G0 → … → P10 → G10）」与分支模型 `main + feat/*`（同文 `:1689-1743`、`:3761-3786`、`:3647-3665`，2026-08-29）。前者被 per-PR 合并门与阶段计划取代，后者被 §1.2 的分支策略取代。

### 1.2 四条分支与 tag 纪律

**`master` 是 alpha 开发线，`stable` 只跟踪已经裁决发布的 RC，任务线是 `task/*`，集成线是 `int/*`；annotated tag 永不移动，gated 历史禁止 force-push；每次 push 需显式授权并在执行日志记录 ref、SHA 与 `ls-remote` 核验结果**（T10 #2；出处 `docs/BRANCHING.md:5-11`、`:15-20`）。

| ref | 用途 | 允许进入的内容 | 锚点 |
| --- | --- | --- | --- |
| `master` | alpha 开发线 | 下一 alpha 的持续开发与已过阶段 Gate 的集成结果 | `docs/BRANCHING.md:7` |
| `stable` | RC 稳定线 | 已裁决发布的 RC 基线，以及从独立 task/int 线验收通过的 RC 修复 | `docs/BRANCHING.md:8` |
| `task/*` | 单任务开发线 | 一个任务、一个 worktree、一个 writer | `docs/BRANCHING.md:9` |
| `int/*` | 阶段或修复集成线 | 经 task review 后用 `cherry-pick -x` 集成的候选变更 | `docs/BRANCHING.md:10` |
| 版本 tag | 不可移动的发布快照 | 与发布版本同名，如 `0.1.0-rc.1` | `docs/BRANCHING.md:11` |

推进规则里与本篇直接相关的五条：`stable` 不跟随 `master` 自动前进，未经 RC 裁决的 alpha 提交不得直接合入（`:16`）；RC 修复从当前 stable 基线切出独立 `task/*` 或 `int/*`，过测试与 Gate 后再进入 `stable`（`:17`）；每个 RC 发布提交创建 annotated tag，tag 与 gated history 禁止 force-push 或移动（`:18`）；push 仍需用户明确授权并记录 ref、SHA 与 `ls-remote` 结果（`:19`）；首个正式 release 之后本策略不自动延续，长期分支策略由新的发布决策重新定义（`:20`）。

### 1.3 PR/合并消息卫生

**squash 合并前必须移除 `DO NOT MERGE` 标题（R-C-05）；被替代的裁决段必须在 squash 消息里就地标注 `SUPERSEDED @<定案 SHA>`（R-C-06）**（T10 #3；出处 `docs/BRANCHING.md:24-25`）。

两条各有成因：#257 以 `DO NOT MERGE` 标题被 squash 合并且标题留到合并之后，纯 API 视角构成「被阻塞状态下合并」的误读（`:24`）；授权链有两个载体（GitHub 事件与 squash message），中间裁决段不标注会让 `grep BLOCKED` 命中过期结论（`:25`）。

**从旧仓取码的 PR 另有一条独立门槛。** 任何从旧 repo 拿代码的 PR 必须逐条回答十一问：① 源路径 + legacy SHA；② 为何可复用；③ 是否编码了 `memberId` 运行时身份；④ 是否读写 Team SessionEvents；⑤ 是否把 `SubagentRuntime` 当作 Member 原语；⑥ 是否把 cwd roster 当权威；⑦ 是否 import `SessionController` 的 Team 镜像；⑧ 是否依赖 fork-only 权限包；⑨ 实现了哪个新目标契约；⑩ 适配了哪些 legacy 测试；⑪ 刻意删除了哪些架构假设（开发计划:3369-3385 清单原文）。**缺一项就不应标记为 `migration`，应重新审查**（开发计划:3385）。这条与 `04-decision-register.md:69` 的「不复制 legacy `packages/team` 源码」是两条不同约束：后者禁复制，前者管移植时是否把假设交代清楚。另有四类取码形态直接禁止，与十一问并列而非其子集：不得在 fork 的 fork 上继续开发、不得把 legacy `packages/team` 子树整块复制进本仓、不得把多轮改动压成一个提交再声称「一次移植」、不得只在本 fork 里给宿主打补丁（开发计划 `:128-140`）。**实现授权与生产权威切换是两个正交决定**：Feature-Flag 打开某条 Team 路径只表示该路径可以被启用，不等于生产 Authority 指针已切换，两者各需独立裁决与独立证据，一条通过不能代替另一条（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:62`）。

### 1.4 版本行与 tag 的分发形态

**Alpha.5 / Alpha.6 是工程阶段名，不是产品版本：二者不出现在包版本、tag 或分发名里；版本行是 `0.1.6`，分发 = annotated Git tag + GitHub Release + `pnpm pack` 产物**（T10 #9；出处 `docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:3-7`、`:15-16`）。版本行的**语义**另有独立裁决，未被任何更晚决策废止：Team 使用自己的 semver 与 release cadence，**不要求 Team version == DSH version**，与宿主的关系只由显式的 peer/support matrix 表达（开发计划:3219-3229）。本仓的实例就是那张 matrix——`engines.dsh` 与 18 个 peer 同串（§6.5）；当前 trial 版本行对宿主 `0.2.0-rc.2` 正是解耦后的正常形态，不是不一致（版本行取值见 `package.json:3`）。因此「版本号必须与宿主同号」从来不是约束：约束落在受支持宿主的声明面上，不落在 Team 自己的版本号上。

同一段把三条边界写死：tag 只由发布裁决切，说明本身不切 tag（`:4`）；不做 npm publish，root package 保持 `private: true`（`:6-7`）；两个工程平面装进同一个 artifact，Alpha.6 不因在场而成为默认（`:18-20`）。

### 1.5 `master` 的保护形态

**`master` 受保护（必需 `pr-gate` / `ci-required` / `pr-settlement-gate`，且 `enforce_admins`），dev 线并入 `master` 只能走 PR 的 merge commit，不直推**（T10 #21；出处 `dev/agent-workflow/SESSION_ROUTER_LOG.md:14155`）。

同一条记录附带一个否定事实：仓库没有 `main` 分支，长期线就是 `master`（`:14155`）。保护形态存在的原因是把「能不能直推」变成平台的拒绝，而不是纪律的自觉。

### 1.6 交付事实的两种时态

**发布页按「会不会随合并漂移」把事实分成两类：构造上稳定的事实（annotated tag 不移动、`stable` 只由记在案的 RC 裁决前进）直接写值；易变事实只写命令与期望形状，值交给带 base SHA 的 receipt**（T10 #2、T10 #5 的页面纪律；出处 `docs/RELEASE.md:18-37`）。

理由不是洁癖：写进页面的 SHA 在下一次合并后就过期，而读页面的人无从知道它是什么时候的（`docs/RELEASE.md:5-9`）。receipt 的头部自带 base SHA 与时间，于是「值」永远有一份带时间戳的载体，页面只承担「怎么读」这一半。

| 事实 | 时态 | 页面写什么 | 锚点 |
| --- | --- | --- | --- |
| RC 基线 tag | 稳定 | `0.1.0-rc.1`（annotated；peel `b0e5aeb482e27242d523b85129a899dc322d1154`）与 `stable` 当时等于该 peel | `docs/RELEASE.md:25-26` |
| `stable` 是否为 `master` 祖先 | 易变 | 命令 `git merge-base --is-ancestor origin/stable origin/master`，期望 exit 0 | `docs/RELEASE.md:33` |
| `master` 领先 `stable` 多少提交 | 易变 | 命令 `git rev-list --count origin/stable..origin/master`，期望一个只增的计数 | `docs/RELEASE.md:34` |
| `master` 版本 | 易变 | 命令 `node -p "require('./package.json').version"` | `docs/RELEASE.md:35` |
| `master` 宿主 pin | 易变 | 命令读取 `peerDependencies`，期望精确 pin | `docs/RELEASE.md:36` |
| 当期 phase / matrix | 易变 | `node scripts/current-authority.mjs status`，期望 `ok:true`、六个字段、`two_current_findings: []` | `docs/RELEASE.md:37` |

一处**期望形状滞后**要按事实写出来：`docs/RELEASE.md:35` 的期望形状是「an `-alpha.N` version」，而当前版本行是 trial 行（`package.json:3`）。这不是裁决冲突——版本行的格式由 T10 #18 的 `v0.3.0-trial.xx` 管，发布页那句写于 alpha 线时期；读者应按「命令 + 当期版本行」取事实，不要把 `-alpha.N` 读成对 trial 行的限制。

被取代：把易变值抄进发布页、或以「页面上写着某个 SHA」充当发布证据的写法作废（`docs/RELEASE.md:5-9`）。

---

## 2. 候选、冻结与 `release BLOCKED`

候选（candidate）是发布线的计量单位：一个被冻结的 SHA 加一份不可变清单。发布线本身当前闭合，所以本节一半篇幅在说明「闭到哪里」。

### 2.1 候选必须记成元组

**release candidate 必须记成元组：Team SHA、Host SHA、toolchain/lockfile digest、plugin 包 sha256、profile/config digest 与受信工具源 digest、world/oracle/authority digest；每一次 RUN 引用同一份快照**（T10 #4；出处 `docs/RELEASE.md:39-47`）。

| 组 | 字段 | 锚点 |
| --- | --- | --- |
| 产品与宿主 | Team SHA、Host SHA、toolchain / lockfile digest、plugin package sha256 | `docs/RELEASE.md:45` |
| 配置面 | Profile / config digest、trusted tool-sources digest | `docs/RELEASE.md:46` |
| 快照面 | World / Oracle / Authority digest | `docs/RELEASE.md:47` |

候选的定义与「谁承载它」是两件事：候选元组的记录不移动 Authority 指针（§2.4）。

### 2.2 `release BLOCKED` 的含义

**发布线是「被描述、未被执行」：Alpha.5 release = `BLOCKED`；E5 PASS 从不等于 release，发布需要显式用户裁决**（T10 #5；出处 `docs/RELEASE.md:3-9`；`docs/STATUS.md:53-58`）。

`BLOCKED` 不是「还没写」：发布页把每个提升步骤都写成 `UNRUN` 且 approval-gated（`docs/RELEASE.md:5-6`），而 RC tag 与移动 `stable` 的前置都是记录在案的发布裁决（`:94-101`）。2026-12-09 的当期快照把这条边界重申为「`.50` 没有移动、本轮不产生新 tag、不产生 release、`release BLOCKED` 不变」（`docs/STATUS.md:57`）。

### 2.3 已释放与未释放的边界

**G4 保留为有条件通过（conditional，风险与条件照留）；U7 余项工程工作释放；G5 正式 PRODUCT-GATE PASS 与 Alpha.5 release 均未释放**（T10 #6；出处 `docs/plans/memo/unified-baseline-alpha5-20261025/gates/USER-RULING-20261029.md:10-14`）。

裁决原文对「有条件通过是否解锁发布路径」的回答是「仅对 U7 工作与 G5 准备范围答 YES」，明确排除 G5 正式验收与 release（`:16-18`）。因此「G4 有条件通过」与「发布线闭合」同时成立，二者不矛盾。

### 2.4 候选轨：独立冻结与两轨申报

**候选轨是独立冻结候选：`candidate/<lane>-<n>` 命名、每个候选在 `dev/engineering/candidates/<candidate-id>.json` 有一份不可变清单、ref 一旦指向 `candidate_commit` 即不再前进；带候选 SHA 进 master 必须保留真实 merge ancestry（merge commit 或 `git merge --no-ff`），禁止 squash / rebase / cherry-pick 冒充；两轨申报写作 `verifiedFor: <candidate-id>@<40-hex sha>`，只允许与 `V@B=no` 同用，`V@B=yes` + `verifiedFor` 是具名 RED，候选 PASS 永不得提升为「latest master PASS」**（T10 #7；出处 `dev/agent-workflow/SESSION_ROUTER_LOG.md:7948-7961`；`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:106-175`；`PR #611 body:5`、`body:10`、`body:12`）。

冻结语义的四条后果：master 继续开发，但没有新内容自动进入冻结候选（`current-implementation-plan.md:125-127`）；禁止在既有 candidate identity 下改产品代码，修复产生新 `candidate_id` 与新 sha，旧 ref / 清单 / run record 原样保留（`:131-134`）；重新验收范围只限修复实际触及的产品面，未触及行必须写新候选版本 + 新 sha 并注明 `reacceptance: preserved`（`:135-138`）；候选 PASS 只证明该行在候选树上成立（`:154-156`）。

ancestry 规则的判据是可达性而不是观感：squash 会让候选 SHA 从 master 不可达，而清单仍宣称产品 SHA（`current-implementation-plan.md:147-149`）。两轨申报的合法组合是 `V@B=no` + `verifiedFor`；`V@B=yes` + `verifiedFor` 是矛盾声明，拒绝与 drift 无关，是本方案的负控核心（`:170-175`）。

【实现空白】读取点声明在 `state-freshness` 的 `checkContractValues` Q5 行循环（`current-implementation-plan.md:176-178`），`scripts/ci-pr-gate.mjs` 中没有该解析器；负控测试在场（`tests/s2-authority/candidate-track-negative-control.test.mjs:2-10`），其注释写明「不为改变 gate 语义而实现」（`:2-3`）。设计面与代码面的差额按状态记录，不按缺陷改写。

### 2.5 验收范围是受治路径

**G3–G5 的验收范围 = opt-in 受治预设（`a5sf-governed-member` + `a5sfGovernedRealm`），不承诺默认 `standard` 路径的同等行为**（T10 #12；出处 `docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:14-21`）。

同一裁决附带一条撤回记录：初稿写「默认路径 I/O 上界照常生效」是错的，已由 2026-11-09 勘误撤回——confined realm 只在显式受治装配下存在（`:18-21`）。

**受治预设还有第二条裁决（T6 #7）。** 它是**在默认之外增加**的：`standard` 仍是默认，shipped layer 不选预设、也不写 `rootPresetId` / `memberPresetId`，预设本身只声明 `network: allow`、不宣称 network deny（`dev/agent-workflow/SESSION_ROUTER_LOG.md:8251`、`:8258`、`:8260`、`:8266`）。同一轮授权里对受治 `bash` 形状的表述（每条命令一个 fresh confined child、具名读按编译出的读 lane 准入、无持久 shell 状态、无后台作业，`:8252-8253`）**已被发货实况取代**：当期产品行为是持久受治理 PTY（T6 #20，`docs/design/04-decision-register.md:211`；`27-execution-plane.md:156`）。两句同时成立——「预设是 opt-in」说的是准入面，「受治 bash 是 PTY」说的是执行面，不得用前者推出后者不是 PTY。

### 2.6 安装面完整性：同一 SHA 上可重跑的证据形状

**一个 SHA 的安装面完整性由五条可重跑命令组成：产物漂移、安装清单、组装冒烟、零核验，以及把前四者与 `--selftest` 合成一条的 `devex run security`；它们证明「这个 SHA 装得上、没漂移、没越界」，不产生任何等级或发布结论**（T10 #4、T10 #5；出处 `docs/RELEASE.md:49-79`）。

| 证据 | 命令形状 | 健康判词 | 锚点 |
| --- | --- | --- | --- |
| 产物漂移 | `pnpm check:artifacts:head` | `subject=commit … verdict=ok drift=0`（HEAD 在 scratch 重建后逐字节比对） | `docs/RELEASE.md:54` |
| 安装清单 | `pnpm check:install-manifest` | exit 0，`OK check-install-manifest: graph=<n> visits …` | `docs/RELEASE.md:55` |
| 组装冒烟 | `node scripts/composition-smoke.mjs` | `PASS composition-smoke` | `docs/RELEASE.md:56` |
| 零核验 | `verify-zero-core --host <pristine> --plugin <9 个发货包> --require-coverage packages --forks <登记>` | `RESULT: PASS verify-zero-core (0 findings)`：C1–C3 在 pristine 宿主、C4a–C4c 在 9 个发货包、R2 覆盖完整、R3 登记一致 | `docs/RELEASE.md:57-67` |
| 合成 | `node scripts/devex.mjs run security` | 先 `--selftest`（21 个用例）、再九包全量、再 `lint-identities` 与 `diag-call-chain --self-test` | `docs/RELEASE.md:78-79` |

三个参数各承担一条判据，不是可选装饰：`--host` 把 C1–C3 指向 pristine 宿主树；`--plugin` 对每个目录跑 C4 私有 import 扫描；`--plugin-base .` 规定这些 import 必须留在哪个根内；`--require-coverage packages` 把「某个发货包没人扫描」变成 `SEAM_C4_UNCOVERED`（`docs/RELEASE.md:69-72`）。`--forks` 交叉核对 fork 登记与 `cordis.patch.yml`、`packages/runtime/team-services/src/install.ts`：闭掉的上游行没人认领是 `FORK_REGISTER_MISSING`，登记行指向不存在的服务是 `FORK_REGISTER_UNUSED`，mode-B 退出条件为空是 `FORK_REGISTER_INCOMPLETE`（`docs/RELEASE.md:73-76`）。

历史观测与判据不是一回事：早年的 addendum 记录过 `--plugin packages/runtime/dist` → 0 finding、`--plugin packages/client/composition-shim` → 2 条（都在 JSDoc 文本里的 `import(...)`）、`--plugin .` → 10 条（全在测试与负控夹具里，故意伸手进宿主）；今天前两类由 C4a 测试运行时豁免与 `--plugin-base .` 承载，而 `src/` 里的私有相对 import 仍然判红（`docs/RELEASE.md:81-88`）。

被取代：—（本节转录 2026-10-26 起的既有判据，不含新裁决）。

---

## 3. 两条轨：trial / dev 线与 release 线

两条轨的差别不在「是否认真」，而在「谁能闭合什么」：dev/trial 线可以自行发放启动、可以打 trial tag，release 线只能由候选与用户裁决闭合。

### 3.1 开发启动：`DEV-LIVE` 自授权

**开发期真实 Host 启动改为 `DEV-LIVE` 自授权：持有面级 `scope: "dev-live"` 即可在自己的隔离 test World 内反复启动，不再需要固定累计预算与 Integration Owner 逐次授权，每机并发上限 2（`DEV_LIVE_SLOT_LIMIT` 是唯一机器可读来源）；该自授权明确排除稳定实例 `:3080`、真实外部系统、共享 Authority 指针与 release candidate，候选证据仍冻结、正式验收要求不降**（T10 #8；出处 `docs/ROUTER_RULES.md:82-87`；`docs/TEST_METHODS.md:197-211`）。

排除项不是附注：它们与自授权写在同一段里，所以「开发可以自己起 Host」不能被读成「候选验收也放宽」（`docs/ROUTER_RULES.md:86-87`）。

被取代：P2-04 的五次启动池算术（5 allocated / 5 spent / 0 remain，`docs/plans/active/alpha5-sandbox-first/ALPHA5-END-STATE.md:28-32`，2026-11-16）——只保留为历史分配记录，不再是未来开发预算；`CANDIDATE-C2` 仍需冻结 + 独立复核 + 独立验收（同处 `:32`）。

### 3.2 「stable」是支持声明

**本仓语境里的「stable」是对被冻结的 Alpha.5 Preview 契约及其点名 live 证据的支持声明，不是仓库等级或验收矩阵等级的移动**（T10 #10；出处 `docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:68-71`）。

同一段把边界写全：这些说明不改变任何 `V@B` 单元格，也不构成 `CANDIDATE-C2` claim（`:70-71`）。所以「stable」一词在发布说明里不指分支等级，§1.2 的 `stable` 分支另按分支策略读。

### 3.3 随包发出的两个工程平面

**Alpha.6 审批路由平面整体是 opt-in 实验性、默认关闭；opt-in 缺失或为 `false` 时，交给 control service 的对象与 Alpha.5 接线逐字节相同**（T10 #11；出处 `RELEASE-NOTES-0.1.6.md:18-20`、`:38-40`）。

「同时在场」不等于「默认生效」：两个平面装进同一个 artifact，Alpha.6 不因在场而成为默认（`:18-20`）；激活只由显式 opt-in 触发，缺失时 Alpha.6 的 parse、member read 与端口都不存在（`:38-40`）。

### 3.4 trial ≠ release

**trial tag 不可合并、不可发布；`0.3.0-trial.*` 不是 `PRODUCT-PROVEN`，不产生 grade / `V@B`**（T10 #13；「不可合并」的字面出处 = `docs/trial/TRIAL-REPORT.md:5`；trial ≠ release 的定义 = `docs/TRIAL-GUIDE.md:683-690`；`docs/INSTALL.md:7-9`）。

三处独立表述同向：试用指南说本 tag 是「可以装、可以起、可以回滚」的试用候选，不是 `PRODUCT-PROVEN`、不是 release candidate、不携带任何等级或发布结论（`docs/TRIAL-GUIDE.md:683-686`）；`PRODUCT-PROVEN` 仍由发布保护规则决定（冻结 candidate SHA + version gate 在该 SHA 上 Required 且 green + 可核验的 `version-gate-receipt.json`），装了这个 tag、跑通指南不产生任何结论（`:687-690`）；安装指南写明它是 trial、不是 release，不产生 `PRODUCT-PROVEN`，也不改变 release 安装语义（`docs/INSTALL.md:7-9`）。

### 3.5 trial 报告的证据地位

**`docs/trial/TRIAL-REPORT.md` 是证据类产物（不是发布说明），其结论不构成发布或需求裁决；被推翻的判读以新证据为准**（T10 #17；出处 `docs/trial/TRIAL-REPORT.md:3-6`）。

报告自己划定的边界（2026-12-07 当时的表述）：`release BLOCKED`、PR #822 仍是 DRAFT、本 trial tag 不可合并也不可冒充 release（`docs/trial/TRIAL-REPORT.md:5-6`）。此后唯一变化的是 #822：2026-12-09 它已按 superseded 关闭（`04` T11 #27；`docs/STATUS.md`:56-57），`release BLOCKED` 与 trial≠release 两条不变。

### 3.6 开发线的合并与 trial tag 纪律

**新修复通过审查与 CI 后可合并。试用标签沿用 `v0.3.0-trial.xx`。2026-12-13 owner 对 PR #906 单次指定 `v0.3.1`，通过审查和 CI 后用于实机试用，不改变正式发布门禁**（T10 #18；出处 `dev/agent-workflow/SESSION_ROUTER_LOG.md:14071`）。

被取代：同日更早的发布门红线「PR #822 仍 DRAFT；no merge / no release / no new tag」（`dev/agent-workflow/SESSION_ROUTER_LOG.md:13854`、`:14067`、`:14054`，2026-12-07）——对 tag 主题失效；对 `release` 的闭合仍有效（`dev/agent-workflow/SESSION_ROUTER_LOG.md:14161` 佐证）；「#822 转绿」一条已于 2026-12-09 由关闭 #822 收口（`04` T11 #27）。两条并存不矛盾，因为它们管的不是同一件事：一条管 trial 线的交付节奏，一条管 release 线的闭合。

| 维度 | trial / dev 线 | release 线 | 锚点 |
| --- | --- | --- | --- |
| tag | `v0.3.0-trial.NN`，可按实际情况打 | annotated `v<version>`，只在发布裁决后切 | `SESSION_ROUTER_LOG.md:14071`；`docs/RELEASE.md:99` |
| 合并 | 过审查与 CI 即可合并 | 候选冻结 + E5/G5 + 发布裁决 | `SESSION_ROUTER_LOG.md:14071`；`docs/RELEASE.md:96-99` |
| 等级 | 不产生 grade / `V@B` / `PRODUCT-PROVEN` | `PRODUCT-PROVEN` 由冻结 candidate SHA + version gate + receipt 决定 | `docs/TRIAL-GUIDE.md:685-690` |
| 当前状态 | 活跃 | `BLOCKED` | `docs/RELEASE.md:3-4` |

---

## 4. 支持宿主声明面与宿主升级

声明面回答的是「本仓对外承诺在哪些宿主人上成立」。它是一个闭集，不是一个区间描述，因为 evaluator 按它拒绝，而不是按它提示。

### 4.1 声明面

**支持宿主声明面 = `0.2.0-rc.2 || 0.2.2-rc.5 || 0.3.0-rc.1`（`engines.dsh` 与 18 个 peer 逐字节同串）；「最新」只算 RC 线；`0.2.3-alpha.3` 是 MEASUREMENT-ONLY，真实 evaluator 按声明 `REFUSED`，无 exemption**（T10 #14，2026-12-14 适配最新 RC，取代 round 130 双 RC 列表，见 `docs/TEST_METHODS.md` §13）。

| 宿主 | 代际角色 | 在声明面内 | 锚点 |
| --- | --- | --- | --- |
| `0.2.0-rc.2` | legacy 构建/测试代 | 是 | `docs/TEST_METHODS.md:386-388` |
| `0.2.2-rc.5` | next host | 是 | `docs/TEST_METHODS.md:386-388` |
| `0.3.0-rc.1` | rc31 | 是 | `tests/paths.mjs` 的 `RC31_HOST` |
| `0.2.3-alpha.3` | 第三台 pinned host，只作测量 | 否（按声明 `REFUSED`） | `docs/TEST_METHODS.md:386-391` |

拒绝是诚实的：产品在 alpha.3 上可能仍能跑，但本仓不再这样声明（见 `docs/TEST_METHODS.md:386-391`）。

### 4.2 下一代宿主 pin

**下一宿主 = `0.2.2-rc.5` @ `9c2670d3bce5275e0d1610272958121af87787bb`，目录 `tests/deepseek-harness-next`，端口段 `13000-13049`，CI 腿顺序 = materialize → assets → tests**（T10 #15；出处 `docs/TEST_METHODS.md:243-259`、`:313-320`、`:348-350`）。

三个字段各有单一来源：版本、tag、commit 与「fork 不带该 tag」都在 §11.1 的 pin 表里（`:251-259`）；端口按代际分区，第二台 pinned host 只租 `13000-13049`，与 legacy 的 `3181-3199` 不相交（`:316-320`）；CI 侧的三个 leg 是 `--materialize` → `--assets` → `node --test … tests/next-host/…`（`:348-350`）。

### 4.3 原生资产的传输方式

**测试运行时的原生资产用固定发布包的 tar.gz 传输（`@deepseek-ai/node-addon-system-linux-x64@0.1.2`，sha256 `77fb771b…`），pin `landlock-run` 与 `glibc/system.node` 两个文件；本机构建字节被拒**（T10 #16；出处 `docs/TEST_METHODS.md:144-153`）。

裁决定语是「固定发布产物是标准，runner 的构建不是」（`:151`）：runner 自身构建产出的 `bin/glibc/system.node` 与 pin 不同（`dfa6d586…` vs `54a9c25c…`），所以传输方式改为取发布包 tarball 并在校验后安装同一组字节，而不是放行本地构建（`:146-153`）。

### 4.4 声明面的表达形态

**声明面不是文档里的区间描述，而是 `package.json` 的两处字段：`engines.dsh` 与 18 个 `peerDependencies` 写着同一个串 `0.2.0-rc.2 || 0.2.2-rc.5`，18 个 peer 全部标 `optional: true`**（T10 #14；出处 `package.json:10`、`package.json:66-83`、`package.json:85-140`）。

同串与 optional 各有后果。同串意味着声明面只有一个版本集合：改一台受支持宿主就得同时改 `engines.dsh` 与 18 行 peer，只改一处会让声明面自相矛盾（`package.json:10`、`package.json:66-83`）。optional 只影响安装期的满足检查——缺 peer 不使安装失败，能力仍只经宿主 `package.json#exports` 进入，R2 不因 optional 而放宽（`package.json:85-140`；R1–R3 的定形见 `docs/design/10-constraints.md` §2）。

三个宿主在声明面上的位置是闭集不是区间：`0.2.0-rc.2` 是 legacy 构建/测试代，`0.2.2-rc.5` 是 next host，`0.2.3-alpha.3` 只作测量、真实 evaluator 按声明直接 `REFUSED` 且没有 exemption；「最新」只算 RC 线（T10 #14；出处 `docs/TEST_METHODS.md:386-391`、`docs/TRIAL-GUIDE.md:660-664`）。拒绝是诚实的：产品在 alpha.3 上可能仍能跑，本仓不再这样声明（`docs/TRIAL-GUIDE.md:660-664`）。

### 4.5 换一台 pinned 宿主：四道断言先于构建

**物化一台 pinned 宿主是四道断言加一次构建：远端 tag 的 commit 必须等于 pin（`TAG_DRIFT`）、clone 后 HEAD 必须等于 pin（`HEAD_DRIFT`）、树自身 `version` 必须等于 pin（`VERSION_DRIFT`）、构建后 `git status --porcelain` 必须为空（`TREE_DIRTY`）；任何一步失败 = `NEXT-HOST-REFUSED` + exit 1，绝不 skip**（T10 #15；出处 `docs/TEST_METHODS.md:266-271`）。

顺序不是仪式：先断言远端 ref 再 clone，才能区分「pin 写错了」与「clone 到了别的树」；先构建再断言 porcelain，才能区分「树本来脏」与「构建写了树」（`docs/TEST_METHODS.md:266-271`）。包管理器按树自己 pin 的版本取（该树 `pnpm@11.28.5`，本仓是 11.7.0），不按本仓的版本——手工链与 CI 命令在这一点上是同一条（`docs/TEST_METHODS.md:276-284`）。

拒码是一张闭集，不是散落的报错文案：`TREE_MISSING` / `NOT_BUILT` / `NOT_A_GIT_CHECKOUT` / `HEAD_DRIFT` / `VERSION_DRIFT` / `VERSION_UNREADABLE` / `PIN_INVALID` / `ASSET_MISSING` / `ASSET_DIGEST_DRIFT` / `ASSET_BYTES_DRIFT` / `ASSET_MODE_DRIFT` / `MODULE_UNRESOLVED`，没有 skip 分支（`docs/TEST_METHODS.md:343-345`）；`provisioning-controls.test.mjs` 用 fixture 逐码开火，正控证明它们不是「永远拒绝」，13/13 在 4 秒内 host-free 跑完（`docs/TEST_METHODS.md:351-352`）。

被取代：此前「这条通道不进 CI，因为 census runner 没有这台树的构建」的理由作废——2026-11-19 起 runner 负责物化它，`ci-census` 的三条 leg（`--materialize` → `--assets` → `node --test … tests/next-host/{boot,native-api,provisioning-controls}.test.mjs`）已声明、不可 skip、能把层判红（`docs/TEST_METHODS.md:346-350`）。

---

## 5. 提升环（promotion ring）

提升环只有一次实际样本，因此本节同时写「规则」与「那一次落地成什么形状」。规则是首选形状与禁用动作，样本是可否证伪的落点。

### 5.1 提升的首选形状

**后续开发从 `v0.3.0-trial.50` 开始：把 `vnext/a1-cut` 的 tip 提升为长期线 `master`，产品字节 = `.50` 线字节；不动 `stable`、不打新 tag、不发 release；提升首选 fast-forward（零新提交、不改写 SHA），GitHub 不接受时用 merge commit，squash 与 rebase 都不用**（T10 #19；出处 `PR #888 body:3`、`body:5`、`body:7`、`body:29-30`；落账 `dev/agent-workflow/SESSION_ROUTER_LOG.md:14153-14161`）。

落地样本把两条合到一起：`master` 是受保护分支，不能直推，因此经 PR #888 记为一次 merge commit，该 merge commit 的树与那次快进逐字节一致，没有任何提交被重写，也没有 force-push（`docs/STATUS.md:53-58`；`dev/agent-workflow/SESSION_ROUTER_LOG.md:14155`）。

| 提升步骤 | 首选形状 | 备选 | 锚点 |
| --- | --- | --- | --- |
| 内容搬运 | fast-forward（零新提交） | 受保护分支下用 merge commit | `docs/STATUS.md:53`；`SESSION_ROUTER_LOG.md:14155` |
| 历史形状 | 真实 ancestry 保留 | 无（squash / rebase 都不用） | `PR #888 body:29-30`；`current-implementation-plan.md:145-150` |
| `stable` | 不动 | 无（只由 RC 裁决前进） | `docs/STATUS.md:53`；`docs/BRANCHING.md:16` |
| tag / release | 本轮都不产生 | 无 | `docs/STATUS.md:57`；`SESSION_ROUTER_LOG.md:14161` |

### 5.2 一次性具名认可（grandfather）

**提升时对早于 verbatim 规则生效前提交的 61 个 trial transcript 做一次性具名认可，写入 `dev/ci/evidence-verbatim-grandfather.json`；只承认这 61 个精确路径，清单外仍按名称拒绝，不移动时间边界**（T10 #20；出处 `PR #888 body:11-17`；`dev/ci/evidence-verbatim-grandfather.json:1-3`）。

清单文件的自我限定有三条：它只服务 `scripts/eb3-evidence-guard.mjs` 的 `EVIDENCE_VERBATIM_ARTIFACT` 规则，不是尺寸 allowlist，也不能豁免 `EVIDENCE_RAW_CAPTURE`（`dev/ci/evidence-verbatim-grandfather.json:3`）；`GRANDFATHER_BEFORE` 的时间边界没有被移动（`:3`）；条目需要 `{path, bytes, reason}`，缺 reason 或 bytes 非正整数即 `EVIDENCE_GRANDFATHER_INVALID`（`:3`）。清单当前 61 条（本文件的 `entries` 长度）。

### 5.3 发布程序的六步与四条禁用

**RC 发布是六步串行：定一个候选元组 → E5 工程验收 → G5 产品验收 → 打 annotated RC tag → 从过门的 `int/*` 并入 `stable` → push；每一步都按同一张表读「在此之前必须成立什么」，不按当时的方便重排**（T10 #4、T10 #5、T10 #19；出处 `docs/RELEASE.md:90-101`）。

| 步骤 | 命令形状 | 此步之前必须成立 | 锚点 |
| --- | --- | --- | --- |
| 定一个候选 | 把候选元组写进 evidence README | U7 PASS，且所有 REQUIRED 行都有 C3 输入 | `docs/RELEASE.md:96` |
| 工程验收（E5） | 独立评审者在固定 SHA 上验收 | EB-01…15 在该 SHA 上成立 | `docs/RELEASE.md:97` |
| 产品验收（G5） | 正式安装包 + 真实 Host，同一 SHA | E5 不能代替 G5 | `docs/RELEASE.md:98` |
| RC tag | `git tag -a <version> <sha> -m …` | 发布裁决已记进 `SESSION_ROUTER_LOG.md` | `docs/RELEASE.md:99` |
| 移动 `stable` | 从过门的 `int/*` 线正常合并 / PR | 该线已过 RC 门；alpha 提交不得直入 `stable` | `docs/RELEASE.md:100` |
| push | `git push origin <tag>` / 正常推 `stable` | 显式、记账、一次性授权；`ls-remote` 结果入账 | `docs/RELEASE.md:101` |

四条禁用与六步同级：移动或 force-push tag 与 gated 历史；从分支局部的 C2 提升（必须 merged-head C2）；因为「调用全被拒绝」就把工具标成已发布；把 `NOT_VERIFIED` / `UNKNOWN` 单元格刷成绿色（`docs/RELEASE.md:103-105`）。四条的共同点是把「观感上的通过」排除在判据之外——它们不是流程建议，而是发布面不得出现的动作。

被取代：—（程序页自 2026-10-26 起为 `UNRUN` + approval-gated，六步与四条禁用未被更晚决策改写；T10 #5 的 `BLOCKED` 是它的当期状态）。

### 5.4 回滚与向前滚

**回滚分四面，每面都用「一次新的提交」声明撤销：代码面 `git revert -m 1 <merge sha>` 走 PR（永不 force-push）；权威面 revert 整组 switch commit（永不手改指针、永不从 `dev/engineering/current-state.json` 重建）；数据面不承诺无条件降级；用户世界面任何发布都不碰 `:3080`、`~/.dsh` 或人的 DSH_HOME**（与 T10 #2「gated 历史禁止 force-push」同向；出处 `docs/RELEASE.md:107-116`）。

四面里三面有对称动作，数据面没有：持久 TeamDomain 行不保证可降级，所以「改耐久形状」的发布必须自带 roll-forward 或迁移说明，页面也不许诺无条件降级（`docs/RELEASE.md:114-115`）。这条不对称正是它必须写成裁决的原因——一旦把它当成「有备份就能回」，回滚就会被计划成一件不存在的能力。

被取代：—（回滚形状与 §2.2 的 `BLOCKED` 不冲突：前者撤销已发生的事，后者说的是尚未发生）。

---

## 6. 本轮状态与本轮不做的事

**2026-12-09 该轮不产生 tag、不产生 release；`release BLOCKED` 不变；`stable` 未动**（T10 #22；出处 `dev/agent-workflow/SESSION_ROUTER_LOG.md:14161`、`:14170`；`docs/STATUS.md` 的 2026-12-09 快照 `:1-7`）。

这条与 §3.6 不矛盾：trial tag 不是 release，二者构成「trial 线自由、release 线封闭」的双轨（同源 `dev/agent-workflow/SESSION_ROUTER_LOG.md:14161`）。本轮的实际形状是：`master` 已是 trial 线的字节（§5.1），`stable` 仍在 `b0e5aeb4`，`release BLOCKED` 未变（`docs/STATUS.md:57`；`SESSION_ROUTER_LOG.md:14161`）。

| 交付面 | 2026-12-09 的状态 | 锚点 |
| --- | --- | --- |
| `master` | trial 线经 PR #888 的 merge commit 提升，产品字节 = `v0.3.0-trial.50` | `docs/STATUS.md:53` |
| `stable` | 未动，仍 `b0e5aeb4`（0.1.0-rc.1 冻结） | `docs/STATUS.md:53`、`:57` |
| release | `BLOCKED`，本轮不产生 release | `docs/RELEASE.md:3-4`；`SESSION_ROUTER_LOG.md:14170` |
| tag | 本轮不产生新 tag；`.50` 未移动 | `docs/STATUS.md:57` |
| 候选轨 | 冻结候选与 manifest 机制在场，`verifiedFor` 解析器不在 gate 里 | `current-implementation-plan.md:106-140`、`:176-178` |

本篇不做三件事：不重述 12 条门禁腿的判据（归 `11-gate-and-verdict-law.md`），不重述宿主 seam 的 R1–R3 与 fork 登记（归 `30-host-seams.md`），不对任何条目做实现状态判定（归 `40-implementation-status.md` 与 `41-audit-findings.md`）。

### 6.1 交付面三本账

**交付事实分三本账，不许互相冒充：裁决在 `04-decision-register.md` 的 T10 段（22 行），状态在 `docs/STATUS.md` 的 dated 快照与 `dev/agent-workflow/SESSION_ROUTER_LOG.md`，程序在 `docs/RELEASE.md`（全部 `UNRUN`、approval-gated）**（出处 `docs/design/04-decision-register.md:303`、`docs/RELEASE.md:3-9`）。

「已发货 / 已推送 / 在 tag 里」永远是状态，不是裁决：它可以被 dated 快照记录、被日志追加，但不新增裁决行；反过来，程序页写的是「怎么走」，不写「走到哪」，所以它不因某一步跑过而改判词（`docs/design/04-decision-register.md:303`、`docs/RELEASE.md:5-9`）。

三本账的边界也解释了本篇的写法：凡给出「当前裁决」的段落必能回指某条 `T10 #<m>`；凡只有程序形状的段落（§2.6、§5.3、§5.4）明确标为程序面，不与裁决面混排。

---

## 7. T10 台账与本篇的映射

**本篇承载 T10 全部 22 条与 `T6 #7`；下表逐行给出登记行、本篇落点与该行的一句话结论，两个方向都能查：从 `T10 #<m>` 找本篇哪一节写了它，或从某一节回指到它的登记行**（出处 `docs/design/04-decision-register.md:280-301`、`docs/design/04-decision-register.md:198`）。

| 登记行 | 本篇落点 | 该行的一句话结论 | 决策日期 |
| --- | --- | --- | --- |
| `T10 #1` | §1.1 | 独立仓库 `dsh-agent-team` 开发，四工作区拓扑（upstream / fork / team / legacy 参照） | 2026-08-29 |
| `T10 #2` | §1.2 | `master` 是 alpha 线、`stable` 只跟已裁决 RC；annotated tag 不移动、禁 force-push、push 需显式授权 | 2026-09-09 |
| `T10 #3` | §1.3 | squash 前移除 `DO NOT MERGE`；被替代的裁决段就地标 `SUPERSEDED @<定案 SHA>` | 2026-10-19 |
| `T10 #4` | §2.1、§2.6、§5.3 | 候选必须记成元组（Team / Host SHA、toolchain、plugin sha256、profile、world/oracle/authority） | 2026-10-26 |
| `T10 #5` | §2.2、§5.3 | 发布线是「被描述、未被执行」：E5 PASS ≠ 已发布，发布要显式用户裁决 | 2026-10-26（2026-12-09 复核仍适用） |
| `T10 #6` | §2.3 | G4 是有条件通过；U7 释放；G5 正式 PASS 与 release 均未释放 | 2026-10-29 |
| `T10 #7` | §2.4 | 候选轨独立冻结；`verifiedFor` 只与 `V@B=no` 同用；候选 PASS 不得升为 latest master PASS | 2026-11-06（UTC 2026-11-05） |
| `T10 #8` | §3.1 | 开发期 Host 启动改 `DEV-LIVE` 自授权，排除 `:3080`、真实外部系统、共享 Authority 指针与候选 | 2026-11-06（裁决 2026-11-09 写入 `ROUTER_RULES`） |
| `T10 #9` | §1.4 | Alpha.5 / Alpha.6 是工程阶段名；版本行 `0.1.6`；分发 = annotated tag + GitHub Release + `pnpm pack` | 2026-11-16 |
| `T10 #10` | §3.2 | 「stable」是对被冻结 Alpha.5 Preview 契约的支持声明，不移动任何 `V@B` 单元格 | 2026-11-16 |
| `T10 #11` | §3.3 | Alpha.6 审批路由平面整体 opt-in、默认关闭；缺失时与 Alpha.5 接线逐字节相同 | 2026-11-16 |
| `T10 #12` | §2.5 | G3–G5 验收范围 = opt-in 受治预设，不承诺默认 `standard` 路径同等行为 | 2026-11-09 |
| `T10 #13` | §3.4 | trial ≠ release：trial tag 不可合并不可发布，`0.3.0-trial.*` 不产生 grade / `V@B` | 2026-11-27 |
| `T10 #14` | §4.1、§4.4 | 支持宿主声明面 = `0.2.0-rc.2 \|\| 0.2.2-rc.5`；alpha.3 只作测量并按声明 `REFUSED` | 2026-11-29 |
| `T10 #15` | §4.2、§4.5 | 下一宿主 = `0.2.2-rc.5` @ `9c2670d3…`，端口 `13000-13049`，CI 腿序 materialize → assets → tests | 2026-11（§11 引入轮） |
| `T10 #16` | §4.3 | 原生资产用发布包 tar.gz（`…node-addon-system-linux-x64@0.1.2`，sha256 `77fb771b…`），拒绝本机构建字节 | 2026-11-16 |
| `T10 #17` | §3.5 | `docs/trial/TRIAL-REPORT.md` 是证据类产物，其结论不构成发布或需求裁决 | 2026-12-05 |
| `T10 #18` | §3.6 | 新修复过审查与 CI 即可合并；试用标签格式的单次例外为 PR #906 的 `v0.3.1` | 2026-12-13 |
| `T10 #19` | §5.1 | 把当期 trial 线的 tip 提升为 `master`；首选 fast-forward（零新提交、不改写 SHA），受保护分支用 merge commit | 2026-12-08 |
| `T10 #20` | §5.2 | 对 61 个既有 trial transcript 做一次性具名认可，写入 `evidence-verbatim-grandfather.json`，不移动时间边界 | 2026-12-08 |
| `T10 #21` | §1.5 | `master` 受保护（`pr-gate` / `ci-required` / `pr-settlement-gate` + `enforce_admins`），dev 线只能走 PR merge commit | 2026-12-09 |
| `T10 #22` | §6 | 本轮不产生 tag、不产生 release；`release BLOCKED` 不变；`stable` 未动 | 2026-12-09 |
| `T6 #7` | §2.5 | 在默认之外增加受治 Member 预设，`standard` 仍是默认；shipped layer 不选预设 | 2026-11-11 |

`T6 #7` 是台账里唯一跨主题落在本篇的登记行：它属 T6（执行面与宿主 seam）的问题，但答的是「交付物默认给谁验收」，所以由本篇 §2.5 承载；`04` 的台账里它仍在 T6 段，不在 T10 段（`docs/design/04-decision-register.md:198`）。

---

## 证据边界

- **逐行回读过的锚点**：`docs/BRANCHING.md`（全文 33 行）、`docs/RELEASE.md:3-116`、`docs/STATUS.md:53-58`、`docs/INSTALL.md:1-14`、`docs/TRIAL-GUIDE.md:656-692`、`docs/trial/TRIAL-REPORT.md:1-12`、`docs/TEST_METHODS.md:144-160`、`:192-198`、`:243-259`、`:313-320`、`:344-352`、`:380-395`、`docs/ROUTER_RULES.md:76-92`、`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:1-20`、`:38-40`、`:64-72`、`docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md:14-22`、`docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:106-205`、`docs/plans/active/alpha5-sandbox-first/ALPHA5-END-STATE.md:24-34`、`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:108-120`、`:326-382`、`:1685-1695`、`:3645-3670`、`:3755-3790`、`docs/plans/memo/unified-baseline-alpha5-20261025/gates/USER-RULING-20261029.md:1-24`、`dev/agent-workflow/SESSION_ROUTER_LOG.md:7946-7965`、`:13852-13856`、`:14054`、`:14065-14071`、`:14104`、`:14145-14170`、`dev/ci/evidence-verbatim-grandfather.json:1-3`、`tests/s2-authority/candidate-track-negative-control.test.mjs:1-8`。
- **PR 描述不是仓内文件**：T10 第 7 行的 `PR #611 body:5`、`body:10`、`body:12`，T10 第 8 行的 `PR #631 body:5-7`、`body:9-15`，T10 第 19/20 行的 `PR #888 body:3-30` 均无法在本仓库内逐行核对。本篇对这些条目的正文只依据仓内落账（`SESSION_ROUTER_LOG.md` 与 `docs/STATUS.md`）复核；PR 描述的行级说法沿用登记表，未逐字比对。因此 §5.1「GitHub 不接受时用 merge commit、squash 与 rebase 都不用」这半句的原文载体不在仓内，只有落地形态（`docs/STATUS.md:53`）可复核。
- **三处登记表锚点已校正，本篇与台账同源**：① T10 第 1 行的第二个锚点 `DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md:3219-3231` 讲的是 Pinned/Supported 与 versioning，不承载「四工作区拓扑」——台账与本篇同改为同文 `:326-331`。② T10 第 6 行的第二出处 `USER-RULING-20261029B.md` item 3 是 Alpha.5 产品范围（read_image / pwsh / workflow），不承载 G4/G5 的释放结论——台账与本篇同改为 `USER-RULING-20261029.md:10-13`。③ T10 第 18 行被取代列原引 `dev/agent-workflow/SESSION_ROUTER_LOG.md:14115` 是「未落地 / 未做」清单，不含「no merge / no release / no new tag」；一度改到 `:14104`，该行只有「`PR #822` 仍 DRAFT（`isDraft=true`、`mergeStateStatus=BLOCKED`）」半句且属 2026-12-08 的 Round 221——现改为 2026-12-07 的 `:14054`，逐字含整条红线。
- **`verifiedFor` 是设计面在场、代码面不在场**：解析点与 provider 只在 `current-implementation-plan.md:176-201` 里声明，`scripts/ci-pr-gate.mjs` 中没有该实现（按 grep 结果，不在本篇给出否定锚点）；负控测试 `tests/s2-authority/candidate-track-negative-control.test.mjs:2-10` 在场，并明写它按当前 gate 运行、不改 gate 语义。这一差额按 `【实现空白】` 记，不按缺陷或建议改写。
- **61 条具名认可只核了形状**：`dev/ci/evidence-verbatim-grandfather.json` 的 `schema` / `note` / `entries` 三个键与 `entries` 长度 61 已核；61 条路径是否与 `PR #888 body:11-17` 的清单逐条一致，未与 PR 描述比对（PR 描述不在仓内）。
- **`04-decision-register.md` 与本篇同批入库（PR #893）**：本篇成文时该卷尚未提交，故当时无法回读；合并后回读核对——该卷 T10 段的 22 行与本篇 22 条一一对应（编号 1–22 无缺、无增益，本篇每个 `T10 #<m>` 都能在该段找到同名行）。逐主题台账以该卷为准，本篇只按机制重排。
- **未运行任何门禁或脚本**：本篇是文档转录，未跑 `scripts/ci-pr-gate.mjs`、`scripts/doc-checks.mjs` 或锚点检查器；锚点正确性依赖上述逐行回读，不依赖门禁判词。远端 ref 状态（`origin/master`、`origin/stable`）未取数，§6 的状态行只复述 `docs/STATUS.md` 的 dated 快照。


## 附录：历史裁决补录（2026-12-10）

- **不存在升级协议，回滚 = 重装旧 tarball**。**当前裁决**：本产物**没有**版本协商、**没有**数据迁移、**没有**兼容契约；回滚 = 重装上一个 tarball（逐字节替换已测）；**`0.1.5 → 0.1.6` 的升级从未测量**，因此不得声称跨版本升级受支持。这是支持范围裁决，不是待补项。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/V016-RC1-GO-NO-GO.md:107`（O6，Medium）。**被取代版本**：无——此前本篇只裁分发形态，没有「升级/回滚支持范围」。

- **哪些版本号从未存在，下一版叫什么**。**当前裁决**：`v0.1.2`、`v0.1.3`、`v0.1.4`、`v0.1.5` **从未发布、从未打 tag、也从未作为产品版本存在**，仓库内任何文字都不得被读成它们存在过；前进策略是——候选为 `v0.1.6-rc.N`，此后修复是 `v0.1.7`，更大演进是 `v0.2.0`；Alpha.5 / Alpha.6 **只是阶段名，不是版本号**。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:446-452`。**被取代版本**：无——此前本篇只固定当前版本线与「阶段名不是版本号」，没有跳版史与命名策略。

- **诊断面是只读旁路：不是权威、零写、有硬边界**。**当前裁决**：诊断输出**永远不是** Grant、ControlDecision 或审批，且**不写任何东西**——一条日志通道不得携带授权或新裁决。硬边界：输入 > 1 MiB 时**读取前**即拒绝（`INPUT_OVER_BOUND`，exit 2）；拒绝条目逐条报告且上限 12；每个自由文本字段 ≤ 160 字符，且在**脱敏之后**截断；stdout 总量 ≤ 24 KiB；副作用**无**——不起子进程、不发网络、不写文件、不占端口；脱敏不通过即整份拒绝输出，不降级输出原文。**出处/依据**：`docs/DIAGNOSIS-CALL-CHAIN.md:86`、`:109-115`、`:135-136`。**被取代版本**：无——此前本篇只引「静态 DELIVERED / live NOT_VERIFIED」，没有这条「不得写、不得裁决」的产品约束。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/评审/契约中裁决、但设计集无落点或陈述相反**的产品级条目按同一格式补入。每条仍是三件套；被判为误报或已被更晚证据取代的候选已剔除，不在此列。

- **任何 live 证据与发布声明必须写明装配形态**。**当前裁决**：一条能力声明或 live 证据必须注明它是在哪种装配形态下取得的——受治 harness 形态还是普通安装 / 打包安装形态；不得把一种形态下取得的证据表述成另一种形态的能力。**出处/依据**：`docs/plans/active/alpha5-sandbox-first/PHASE-REPORT-2026-11-10.md:80-82`（2026-11-16 安装形态更正：打包与安装机制成立、建队成立、真实模型回合成立，但任何工具调用都以 `Cannot read properties of undefined (reading 'prepare')` 结束；同一插件以链接形态装载时同样失败、不装插件的同一宿主则成功），以及报告自身逐条标注安装口径的做法 `docs/trial/TRIAL-REPORT.md:361`。**被取代版本**：该报告当初的结论「装完能跑主流程**尚未成立**」是 2026-11-16 的机制描述，其在**具体失败**上已被后续多轮从零安装实测取代（`docs/trial/TRIAL-REPORT.md:47`、`:53`、`:60` 记录从零安装后 boot 零 error、真实模型整链通过）——**缺陷关闭不等于披露义务失效**，保留下来的裁决是形态披露本身，不是「工具调用不可用」。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 两平面共存不推出逐能力受治

当前裁决：一个产物同时携带受治 I/O 平面与审批路由平面、且同一份 v5 蓝图可同时声明 `memberIoCeilings` 与 `reviewRouting`，不推出该组合下每条能力的执行都受 Member 编译出的天花板约束；发布声明只能逐能力列出受治证据，不得以两平面共存断言全能力受治。

受治判据是逐能力的：某条能力在既定组合下确实被天花板约束、并留下可核验的 guard 事实，该能力才算受治；模型可见定义是 pin 住的宿主原生定义、以及调用体确实被执行过，两者都不等于该次调用被天花板约束——它们可以同时成立而受治仍不成立。缺该事实的能力按未受治披露，不得用同一组合里其他能力的受治事实顶替；把「两平面不是互斥模式」读成「两平面互相担保」正是本条要挡的推论。

本条与「能力声明与 live 证据必须写明装配形态」是两条不同判据：写明装配形态之后，同一形态内部仍须逐能力给受治证据；把形态披露当成受治证明，等于用举证口径替换举证内容。

出处：docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:44-62

被取代：无

覆盖：12#10

### G.2 发布声明的稳定面天花板 S1–S4

当前裁决：发布声明可用的稳定面恰好是 S1–S4 四项，声明不得超出该集合：S1 是 A1 治理七条款；S2 是审批路由平面显式关闭时、在 plane-takeover 组合上得到的零回归结果，且只限于该组合的七条款；S3 是无 plane-takeover 组合的受治 `bash` 按设计被类型化关闭、以及旧 `bash` 测量臂已被取代的范围澄清；S4 是受治 `bash` 只在 plane-takeover 组合上成立的配置前提。

S1 的七条各是一条可判定的产品事实：① Member 根内的写成功且字节可读回、exit 0；② 越出 Member 天花板的写被 OS 沙箱拒绝为只读文件系统、0 字节，拒绝后真读得到 `ENOENT`；③ `cd` 与 `export` 跨连续调用保持；④ 第二个 Member 相互隔离——各自 `$PWD`、空 export、不同 shell 启动时间、Host PTY fd 数增长；⑤ 错误或带前缀的 session id 在 PTY 存在之前被拒（三条类型化拒绝，PTY fd 与模型轮次不变）；⑥ Host 的 `danger-full-access` 默认被 Member 天花板收窄——根写落地而同一 Member 的写仍不存在；⑦ 被拒的审批产生 0 次执行（`decision: deny`、0 条 `control-execution-result`、0 条 `control-allow-consumed`、目标不存在）。

S2 只覆盖 `bash` 一面，其判据是「只翻转审批路由旗标（`alpha6ReviewRouting: false`），逐条裁决与每个归一化实测细节都不变」，因此它不能被读成「Alpha.5 行为不变」，也不能外推到默认路径或 `bash` 之外的面。S3 与 S4 都不是能力行：前者记测量结论与取代关系（旧测量的失败判决保留为诚实结论），后者记前提与升级后果（未挂载 plane-takeover 的组合上受治 `bash` 以类型化不可用拒绝、不产生审批请求、不执行任何东西，直到挂载接管）；二者不得互替，也不得把 S3 的「按设计关闭」写成「该能力可用」。

天花板之外一律不得进入发布声明：比率与稳定性、真实厂商模型行为、OS 级网络隔离、升级协议、已批准 `bash` 的越界合取、操作员重发路径、以及 `Goal`、plane-takeover 与审批路由关闭三者的合取。并且天花板是语言上限而不是资格授予：四道门给出的是测量，任何一项测量通过都不构成候选级资格或发布资格。

出处：docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md:749-756，docs/plans/active/alpha5-sandbox-first/V016-RC1-GO-NO-GO.md:141-155、:193-202

被取代：旧口径「发布声明可用的稳定面 = S1–S3，Nothing more」于 2026-11-13 由同文补录扩为 S1–S4（补入 S4 配置前提），S1–S3 三项结论本身不变。

覆盖：17#31
