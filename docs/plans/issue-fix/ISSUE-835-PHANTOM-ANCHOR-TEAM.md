# ISSUE #835 方案：全新 home 的「幽灵团队」——boot 阶段就铸出 team-root 身份并 admit Officer

> 状态：**方案（无产品代码变更）**。需要 owner 裁决 1 项、确认 1 项。
> 相关：issue #835（本方案）、#825（Officer 在 create 期 admit）、#826（anchor 复活）、#831（anchor 会话缺失）、
> #858（create-or-adopt，已进 `.49`）、#859（空白根不可达）。

## 1. observed（都在代码/配置里，可逐行核对）

| 事实 | 位置 |
| --- | --- |
| 发货的宿主行是 `bootPhase: "create-or-open"`、`rootSessionId: "team-root"` | `cordis.patch.yml:94-95` |
| `create-or-open` 在**全新 medium** 上解析成 `create`（这是重启安全的修法：stamped 域 adopt，fresh 域初始化八 store 并铸身份） | `packages/runtime/src/plugin/host.ts:2062-2110`（首次创建 ⇒ `resolvedPhase = 'create'`，`:2091-2092`） |
| `create` 阶段在生产路径上调用 `createAndStartTeam({ rootSessionId: 'team-root', … })`——**铸出 TeamSession + team-root binding + Leader 实例** | `packages/runtime/src/plugin/vnext/root.ts:6096-6114` |
| 同一次 boot 随后 `ensureReviewOfficer(rootSid, { strict: true })`——**把蓝图声明的 Officer 也真的 admit 出来**（#825 的语义：不留 Officer-less Team） | `root.ts:6268-6276` |
| 因此全新 home 在用户点任何东西之前，durable 里已有 1 条 `rootSessionId: team-root` 的 TeamSession + 1 个 Officer 子会话 | issue #835 的 `team_domain.json` 行与 `01-shell.png`（`v0.3.0-trial.10` 取证） |
| 用户再建一个团队 ⇒ `team_sessions` 2 行，而 UI 卡片只反映**当前会话绑定**的那个团队 ⇒ 仍显示「团队 1」 | 同上 REPORT 的 counting-trap 段 |

**推断（与观察分开）**：`.49` 上这个形状**应当仍然成立**——`cordis.patch.yml` 自 `a87b41199`（round 133）以来未改（`git log --oneline -5 -- cordis.patch.yml`），而 `create-or-open` 与 `ensureReviewOfficer` 的代码路径都没变。**但我没有在 `.49` 上重跑取证**，所以这是推断。下一轮真实浏览器 trial 的第一屏就是这条的判定点（见 §5）。

## 2. 为什么这不是"写错了"，而是设计张力的暴露

两件事各自都是**正确的修法**，叠在一起就产生一个用户可见的错误事实：

1. `create-or-open`（round 138 的 restart-safe 修法）必须让 fresh medium 走 `create`，否则首次启动撞 `SCHEMA_STAMP_MISSING`，回头客撞 `TEAM_DOMAIN_EXISTS`（`host.ts:2062-2074` 的注释就是这段历史）。
2. #825（round 136）必须让**创建期**就 admit Officer，否则第一个 ask 会被静默丢掉。

问题在于：**"团队的创建"被绑在了"进程的启动"上**。启动 = 建团队，于是"启动成功"就等于"你有一个团队"。

## 3. 方案空间

### A. 惰性 anchor（推荐，但改动最大）
boot 只做 `create-or-open` 的**域**部分（stamp/adopt），**不铸 anchor 身份**；第一次真正的团队动作（`team.create`、团队面板打开、或第一条 team 工具调用）时才 mint + admit Officer。
- 好处：全新 home 真的什么都没有，UI 首屏干净，#835 与 #859 的"幽灵/空白"两条一起消失。
- 代价：boot 之后存在"域已 stamp、无 anchor 身份"的合法中间态，所有假设"anchor 一定存在"的路径都要重新过一遍（`reviveDurableTeamRoots`、readiness、`teamRoot.ready`、客户端 team 列表、#858 的 adopt 分支）。**这是真正的架构改动**，需要单独分支 + 分阶段落地 + 新测试，不能与本轮其它修复混在一起。
- 风险：中间态一旦处理不当，会把 #858 刚修好的"半砖"重造成另一块半砖。

### B. 铸但不可见（改动中等，语义上诚实）
保留 boot 期 mint，但让这条 anchor 在**客户端团队列表/计数/徽标**上不可见，直到它被用户真正使用（收到第一条 team 动作或显式打开）。
- 好处：零 boot 语义变更（#825/#826/#858 全不动），只动客户端投影；"团队 1 运行中"消失。
- 代价：需要一条**可判定的"这是系统 anchor 而非用户团队"**的标记。现在只有 `rootSessionId === 'team-root'`（一个约定字符串）与 `blueprintId`，两者都能被用户建的同名团队混淆 ⇒ 更稳的做法是让服务端投影出一个显式布尔（**新 wire 字段**，需一并评估协议兼容）。
- 风险：客户端不可见 ≠ 不存在；`team_sessions` 仍是 2 行，counting trap 仍在（必须继续用 pre/post 差量比较）。

### C. 只把 Officer 延后（改动最小，但只解决一半）
`ensureReviewOfficer` 保持 create 期执行（#825 的理由），但……这条其实**不成立**：Officer 是"团队存在"的证据的一部分，延后 admit 会重新打开 #825 的"第一个 ask 静默丢失"。**不推荐**，列出仅为排除。

### D. 只做披露（零代码，立即见效）
在《试用指南》§8 已知形态里写明：全新 home 自带一条 **系统 anchor 团队**（`team-root`，用于团队模式锚点与 #826 的复活），它不是用户建的团队；并写明 counting trap（比较行数必须 pre/post）。
- 好处：零风险，立刻降低误读成本。
- 代价：#835 的"用户可见层"问题不消失（用户仍会看到一个自己没建的团队）。

## 4. 需要 owner 裁决

1. **选哪条路？** 我的建议是 **先 D，再 B，A 单独立项**：D 立刻做（本轮即可），B 作为独立修复轮（要评估新 wire 字段），A 记成架构级待办不顺手做。若你认为"幽灵团队"本身就是必须马上消失的事实，那就直接排 A、接受它的改动半径。
2. **确认一条语义**：`team-root` 这条 anchor 在**用户可见的产品语义**里到底是什么？是"系统默认团队"（那就该在 UI 里有一个诚实的名字，例如「系统团队」），还是"团队模式的内部锚点"（那就该完全不可见）？这个答案决定了 B 还是 A，也决定 #859 的"空白根"到底是 bug 还是预期。

## 5. 验收与门禁（若批准 B 或 A）

- **判定点**：全新 `DSH_HOME` → 启动 → **用户零动作**时截图/VOM 里**不得**出现「团队 N」类徽标；`storages/team_domain.json` 的 `team_sessions` 行数按所选方案断言（A：0 行；B：1 行但 UI 不可见）。
- 建一个真实团队后：UI 计数为 1、`team_sessions` pre/post 差量为 +1（不是总数）。
- 回归面：`packages/runtime` 全包 + 客户端 team 面板/计数测试；#825 的"第一个 ask 不丢"leg、#826 的复活 leg、#858 的 adopt leg 必须仍是绿的。
- 门禁：全量 `ci-pr-gate --full` 单独跑，`DSH-CI-VERDICT pass pass=10 fail=0` + `artifacts-at-head drift=0`；客户端文案/投影改动必须重建 `packages/client/composition-shim/client-bundle.js` 并在同一 commit 里。
- **不声称**：本方案没有产品代码变更，也没有在 `.49` 上重跑 #835 的取证。
