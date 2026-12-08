# TRIAL 测试报告 — `v0.3.0-trial.48`（`.46` 的结论表照留；`.47`/`.48` 的差异窗口见 §0.5）

**这份文档不是发布说明，也不是"产品已证明可用"的声明。** 它把本 trial 线**实际测过什么、判定是什么、
证据在哪个文件、怎么自己重跑**逐条列清楚；没测的一律写"未测"。发布状态不变：`release BLOCKED`，
PR #822 仍是 DRAFT，本 trial tag 不可合并、不可冒充 release。

安装与操作手册见 [`docs/TRIAL-GUIDE.md`](../TRIAL-GUIDE.md)。本报告只回答一个问题：
**这个候选交到别人手上，凭什么说它能用、以及哪里还不能用。**

---

## 0. 一页结论

| # | 主张 | 判定 | 证据 | 复现入口 |
| --- | --- | --- | --- | --- |
| 1 | 按文档从**零**安装（新 `DSH_HOME`、只装 tag）能装上 | **PASS** | `dev/agent-workflow/evidence/r142-stock-install/REPORT.md` §3.1 | GUIDE §3 |
| 2 | 装出来的 bundle 就是该 tag 的字节（不是移动分支） | **PASS** | 同上 §3.1；`pnpm-lock.yaml` 的 tarball URL = tag peel | GUIDE §3.4 |
| 3 | 装完后 `install-trial-profile.sh` 通过且 opt-in Alpha.6 | **PASS** | 同上 §3.2（`checkedRows=41`、`missing=[]`） | GUIDE §4.1 |
| 4 | 全新 home 能启动、`/team-remote` 挂上、无 `SessionPersistenceNotFoundError` | **PASS** | 同上 §3.3；`boot-3183.log` | GUIDE §5.1 |
| 5 | `issue #831`（新 home 找不到 `team-root`）在该 cut 上不复现 | **未复现** | 同上 §3.3 + `.14` 复测 `ship-verification.txt` | GUIDE §3.5 |
| 6 | `issue #835`（首启自带一个没建过的团队）存在，且是 stock 默认行为 | **成立（默认行为）** | 同上 §3.4；`durable-team-root.json` | GUIDE §3.5 |
| 7 | 真实模型（`deepseek-flash`）作 Leader 能通过真实工具调用完成回合（十五个 `team_*` 工具里本轮实际调用**十四个**；`team_get_config` 一次未调） | **PASS（工具面覆盖率 14/15，见 §6）** | `evidence/r141-real-model-trial/REPORT.md` §3–§5；会话日志计数见 §6 | §3 下方 |
| 8 | 成员读/写范围生效，Leader 改范围后下一次调用立刻量到变化 | **PASS** | 同上 §3（A0–A5 六步） | §3 下方 |
| 9 | 即使审批通过，也不能把权限扩到编译期上界之外 | **PASS** | 同上 §4（`LANE_DENY` 原文） | §3 下方 |
| 10 | 审批链（Officer）能真的决定一次 `bash` 调用，并留下耐久事实 | **PASS** | 同上 §5、§7 | §5 下方 |
| 11 | 第二个 Officer 不再毒化审批路由（typed 拒绝 + 可归档重建） | **PASS** | 同上 §6、§8；`d-group.txt` | §4 下方 |
| 12 | `CREATED` 的 review-only Officer 能被归档 | **PASS** | 同上 §6（D1） | 回归套件 |
| 13 | 重启后归档冷成员不再报 `recursive-drain-unavailable` | **PASS** | 同上 §6（D3）；`t12a-m3-recursive-drain` 9/9 | 回归套件 |
| 14 | 十腿门禁在同一 HEAD 全绿 | **PASS** | PR #822 每轮 settlement 注释 | `scripts/ci-pr-gate.mjs --full` |
| 15 | UI 能走完"建团队 → 进 Leader 对话 → 委派 → 审批 → 取回" | **PASS（`.16` 起）** | `evidence/r145-real-trial/REPORT.md`；issue #832 的裁决评论 | 见 §6 / GUIDE §3 |
| 16 | `issue #836`（强杀后世界再也起不来）在 `.16` 上不再发生：被强杀的世界**原地**装回新版本即自愈启动 | **PASS** | `dev/agent-workflow/evidence/r144-lock/end-to-end-boot.txt`（两次自愈启动的原始日志） | §2 的 `r143-ship`（**原地**装回 `.16`）行 |
| 17 | **真实模型**（`deepseek-flash`）在 `.16` 的 GUI 里跑完一整轮：真实 `team_delegate` → Worker 的 bash 逐条 `ask` → Leader 逐条 `allow` → `team_collect` 取回 `succeeded` → Leader 用 `ask` 把无关审批交回人类 | **PASS（原始 VOM/截图在案）** | `dev/agent-workflow/evidence/r145-real-trial/REPORT.md` §2（9分5秒、675K tok、`settledSequence 20`、87 个顶层目录） | GUIDE §3；REPORT §5 |
| 18 | `.17` 从**零**安装（新 home、只装 tag）后版本/锁哈希/`runtime/dist`/`client` composition shim/技能逐字节等于仓库，boot 干净、401→303 | **PASS** | `dev/agent-workflow/evidence/r146-ship/REPORT.md` §1、`ship-verification-17.log` | GUIDE §3 |
| 19 | `.17` 上**真实模型 GUI 两回合**逐工具量到 allow 与 deny 两面：`write`(ENOENT 后成功)/`edit`/`read`/`grep`/`glob`/`bash` allow-completed；`write /tmp/…` 与 `read /etc/hostname` 两条 `LANE_DENY`（`admission-refusal`，零执行） | **PASS（Alpha.5 A/B 面复测）** | `evidence/r146-ship/REPORT.md` §2–§3、`facts-worker-*.jsonl` | GUIDE §3 |
| 20 | Leader 改权限（`team_grant_permission`/`revoke`）在 `.17` 上仍只改 overlay（gen 1→2，`changed:true`），**不能**抬高编译期车道（`/etc/hostname` 仍 `LANE_DENY`，policy generation 不变） | **PASS（限制复测，结论同第 9 行）** | 同上 §3.2、`team_domain-rounds12.json` | GUIDE §3 |
| 21 | `.17` 上 Alpha.6 审批链端到端：ask → wake **路由到 Officer** → Officer `control-current-leg-transferred` 交棒 → **Leader** allow → worker `bash` 真实执行 | **PASS（一次完整链）** | 同上 §3.1（原始时间序） | GUIDE §3 |
| 22 | `issue #835`（首启自带 `team-root` + Officer）在 `.17` 全新 home 上复现，写入时间早于任何用户动作 | **复现（stock 默认行为，未修）** | 同上 §4.1、`vom/02-first-boot-state.txt` | GUIDE §3.5 |
| 23 | Alpha.6「Officer 死亡后重新拉起」与「Leader 手工创建 Officer vs 自动 Officer」两臂，在 `.19` 上**由真实模型 Leader 自己执行**：live 时建第二个 Officer → `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE` 拒绝；归档 `SETTLED→ARCHIVED` → 新建替换 Officer → 下一次 Worker ask 的 wake 指向**新** instance 并真实执行 | **PASS（两臂都量到；同时暴露 #837）** | `evidence/r148-ship/REPORT.md` §5、`ledger-round2.jsonl` seq 27–38 | §6、GUIDE §12 |
| 24 | `issue #834`（创建成功后的反馈只在创建面板里）**部分**缓解：面板关闭、根会话打开后，在新根会话里经宿主通知 seam 出现一句"团队已创建…"；失败分支不发通知 | **部分 PASS（单元 74/74 + 真实 UI 实测；通知是 transient、不覆盖"创建中"阶段，#834 仍 OPEN）** | `dev/agent-workflow/evidence/r147-issue834/REPORT.md`、`vom/20-after-create.txt` | §6、GUIDE §12 |
| 25 | `.19` 从**零**安装（新 home、只装 tag）后版本/锁哈希/`runtime/dist`/`client` composition shim/技能逐字节等于仓库，boot 干净、401→303 | **PASS** | `dev/agent-workflow/evidence/r148-ship/REPORT.md` §1、`ship-verification.log` | GUIDE §3 |
| 26 | `#834` 的缓解在**装出来的 `.19`** 上复现（不是热拷）：创建后新根会话出现"团队已创建…"，整页刷新后消失 | **PASS（含 transient 限制如实记录）** | 同上 §2、`vom/20-after-create-notice.txt`、`vom/21-after-reload-notice-gone.txt` | GUIDE §3 |
| 27 | `#835` 在 `.19` 全新 home 上仍复现（首启即写 `team-root` + Officer，早于任何用户动作） | **复现（stock 默认，未修）** | 同上 §3、`first-boot-domain.txt` | GUIDE §3.5 |
| 28 | **推翻 R148 的 #837 读数**：`reviewAuthority: "leader"` 是该 leg 的权限**下限**、不是派给 Leader 的指令；wake 文本说"You are the assigned reviewer … is yours to decide"；`team_resolve_control` 对非 Leader 调用者转发 `assignedOfficer: true` —— **权限可委派，Officer 确实能签**。R148 的 8-of-8 是"Leader 先到"，不是"Officer 无权" | **旧结论撤回（代码 + 实测）** | `dev/agent-workflow/evidence/r149-transfer-notice/REPORT.md` §1；`SESSION_ROUTER_LOG.md` Round 149 | §5 |
| 29 | **真实模型（`deepseek-flash`）在 `.21` 候选上走通完整委派链**：ask → wake `route=officer` → **Officer 5.9 秒后 allow**（decider = Officer instance）→ worker 真跑 `echo R149-TRANSFER` 并 settle；Leader `team_resolve_control` **零次** | **PASS（一次；dev-link 安装，见披露）** | `evidence/r149-fix-run1/ledger-round1.jsonl` seq 8–13、`vom-leader-report.txt` | GUIDE §12、REPORT §7 |
| 30 | **Officer 交接（transfer）现在有独立通知**：`control-current-leg-transferred` 之后 Leader 会话里出现 `[team-control-transferred requestId=…] … handedOffBy / cause / reason / transferredAt … It is now YOURS to decide`；修复前该文本与创建期通知**字节相同**（渲染器只读请求行） | **内容 PASS、时效 FAIL**：通知投递到了，但比交接晚 **约 10 分钟**、并**晚于 Leader 自己的裁决**（Leader 在 01:04:47 从 Officer 的直接消息里获知交接并 `allow`，随后才收到通知 → §6 的 R149-D1） | `evidence/r149-fix-run2/ledger-round1.jsonl` seq 21–24 / 27–41、`vom-leader-transfer-notice.txt`、`vom-leader-busy-queued.txt` | GUIDE §12 |
| 31 | **run2 端到端收口**：交接后 Leader 于 01:04:47 以 `allow` 裁决（decider=`inst-leader`），worker 的 `bash` exit 0 并 settle，`team_list_pending_control` 归零；Leader 与 Officer 就"leg 现在归谁"互相核对到一致 | **PASS（裁决依据 = Officer 的直接消息；新通知晚到，见第 30 行）** | `evidence/r149-fix-run2/ledger-round1.jsonl` seq 35–41 | §6 |
| 32 | **`.21` 从零装起来能用**：全新 `tests/homes/r150-ship`（目录不存在起步）→ 从 tag 装 `.21` → `install-trial-profile.sh` → 无 key 启动（3191）→ 401/303、`/team-remote` MOUNTED、0 error/fail。锁里 tarball `e2a2bcb3cd89…` = `git rev-parse v0.3.0-trial.21^{commit}`；`runtime/dist` / composition shim / `.agents/skills` 与仓库**逐字节相同**。首启耐久 = `team-root` + Leader + Officer（蓝图 **rev 3**，`contentHash sha256:eb619c49…`，`defaultWorkspace` 就是世界的 `trial-workspace`）。另外直接从**装出来的** `dist` 里 import `renderLeaderTransferNotification` 渲染一次交接，token / `handedOffBy` / "YOURS to decide" 三项都对 | **PASS（无 key；无真实模型回合，如实披露）** | `evidence/r150-ship/ship-verification-21.log`、`server-boot-3191.log`、`REPORT.md` | GUIDE §11/§12、REPORT §7 |
| 33 | **Officer 的 wake 现在点名"读哪一条"**（R151，`.22`）：wake 仍只带 `requestId`（ADR-A6-1 不许 coordinator 持有 case 载荷），但文本不再说"不必先看 case"、也不再警告"`team_list_pending_control` 对 delegated reviewer 可能是 Leader-only"（A6-PR5 之后这句话已过期），而是明说"`team_list_pending_control` 就是给你这个 assigned reviewer 的，一次读取即拿到 requester/subject/tool/kind/authority scope"，并把 handoff 的真实代价（等待移到可能正忙的 Leader）写出来 | **PASS（文本层修复 + 2/2 真实模型实测）**：同一团队连续两条 `bash` ask，Officer 在 wake 后 **3.56 s / 1.99 s** 自主 `allow`（`inst-0sdukmv0u7ho`），两条都是**先** `team_list_pending_control` 再裁决；R149 run2 的"只有 requestId → 3.9 s handoff"未复现。N=2、单模型，不构成统计保证 | `evidence/r151-wake-payload/REPORT.md` §3、`ledger-runAB.jsonl` seq 46–59、`wake-texts.txt`、`officer-turns.txt` | GUIDE §12 |
| 34 | **`.22` 从零能装能用**：全新世界 `tests/homes/r152-ship`（目录不存在起步）→ 从 tag 装 `.22` → `install-trial-profile.sh`（脚本字节取自 tag worktree）→ 无 key 启动 3193 → 带 token 启动。`Done in 34.5s using pnpm v11.7.0`；锁里 tarball `tar.gz/9ceeb50f…`（两次）= `git rev-parse v0.3.0-trial.22^{commit}`；`RUNTIME-DIST-IDENTICAL`/`COMPOSITION-IDENTICAL`/`SKILLS-IDENTICAL`；`GET /` 401、`/?token` 303、`/team-remote` MOUNTED、`error/fail` 匹配 0；首启耐久 = `team-root` + Leader + Officer（蓝图 **rev 3**） | **PASS** | `evidence/r152-blueprint/REPORT.md` §1、`ship-verification.log` | GUIDE §3 |
| 35 | **受管行上的「以 Team 模式打开」在 `.22` 上永远被拒**（R152-A）：GUI 上任何「回到还活着的团队」入口都返回 `ADMISSION_REMOTE_UNAVAILABLE: … (team.ensureRootLive is agent-execution not work-delivery)`。根因 = `openTeamMode` 无条件先打 `team.ensureRootLive`，而它在中心世界被分类为 `agent-execution` 一律拒。**`.23` 修法**：把宿主自己算出的存活读数（`row.live`，ISSUE #826 的账）传进 face，`live === true` 时跳过 ensure 直接原生 `openSession`；未知/假时保持原序列一字不变。单测 3 臂 + spec 2 臂；client 套件 60 files / 953 tests 全过 | **PASS（复现 + 修复 + GUI 实测）** | `evidence/r152-blueprint/REPORT.md` §4.1、`gui/defect-32-admission-refused.txt` | GUIDE §12、REPORT §6 |
| 36 | **rev 4 蓝图 + 真实模型（`deepseek-flash`）一轮走通整条链，含 Officer 自主裁决**：GUI 点开 rev 4 的「回到 Leader」→ 在 Leader 会话 composer 发任务 → Leader `team_delegate`（leader 回合 11.789 s）→ worker `bash echo R152-REV4`（8.490 s，exit 0）→ **worker 的 bash 被审批闸拦下**（`control-request-recorded` 02:49:11.770，`admission-ask`）→ `team-review-wake-routed/delivered` 指向 **Officer** `inst-16rel051ng3n` → Officer 回合先 `team_list_pending_control` 再 `team_resolve_control`（**allow**，decider = Officer instance / role `member`，ask→裁决 **6.278 s**）→ `team_collect` 拿到 `succeeded` → Leader 原文回报 stdout。**Leader 一次 `team_resolve_control` 都没调，零 `team-control-transferred` 事实** | **PASS（一次完整链；N=1，dev-link 安装，见披露）** | `evidence/r152-blueprint/REPORT.md` §3、`transcripts/{leader,worker,officer}-transcript.jsonl`、`ledger-rev4.jsonl` | GUIDE §12、REPORT §6 |
| 37 | **一条可用性缺陷被定位但未修（R152-B）**：根会话不在任何工作区登记里时（本轮两个团队是裸 `/team-remote` 调用所建、没带 `workspaceId`，当时世界上还没注册工作区），「回到 Leader」会**开成功但落回空态**（`dsh.sessions.current` 已是该 root，主视图是 hero、composer 灰）。本轮用公开 RPC（`session/create` 显式 id 收养）把 root 挂进 `trial-workspace` 后 GUI 才真坐进 Leader 会话；当时写作"**产品路径（GUI 新建团队）会带 `workspaceId` 并 `attachSession`**，故不影响主路径"——**这半句已被 round 153/154 推翻**（见下方 R152-B 行与本页勘误：两个 GUI 建出来的世界的 `workspace.json` 里 `workspaceIds` 仍是空，没有任何工作区登记），所以真正该修的是**创建路径**；「打开时顺手收养」撞 D2 冻结的 never-a-silent-adoption 纪律，故不在打开侧修，登记待办 | **定位 + 绕过 + 登记（未修）** | `evidence/r152-blueprint/REPORT.md` §4.2、`gui/47-after-adopt-open.txt`、`gui/state-after-open.json` | GUIDE §12 |
| 38 | **`.23` 从零装起来能用**（这一版不再只靠 dev-link）：全新世界 `tests/homes/r153-ship`（目录不存在起步）→ 从 tag 装 `.23` → 受治层取自 **tag worktree 的脚本字节** → 带 token 启动 `3194`。`Done in 1m 4.2s using pnpm v11.7.0`；锁里 tarball `tar.gz/ec26fec8e293…` = `git rev-parse v0.3.0-trial.23^{commit}`；装出 `0.3.0-trial.23`；`RUNTIME-DIST-IDENTICAL`/`COMPOSITION-IDENTICAL`/`SKILLS-IDENTICAL`；`GET /` 401、`/?token=x` 401、`POST /team-remote` 401、`/?token=<right>` 303；boot 里 `error/fail/warn` 匹配 **0**；首启耐久 = `team-root`（`revision: "4"`，`contentHash sha256:8f50e39b…`）+ `inst-leader` + Officer（**这是第一个装上 rev 4 的 tag**；`.22` 装的是 rev 3） | **PASS** | `evidence/r153-ship/REPORT.md` §1、`ship-verification.log` L7–28 / L49–78 | GUIDE §3 |
| 39 | **装出来的 `.23` 字节上，真实模型（`deepseek-flash`）经 GUI 走完一整轮**：新建团队（面板显示 `trial-team (rev 4)`、修订 `4`、`兼容性 ✓ 就绪`、按钮 `创建并发送`）→ Leader `team_list_members`→`team_list_templates`→`team_delegate`→`team_collect`→`team_list_pending_control` → Worker `inst-1vuzots09ak6` 的 `bash` 被审批闸拦下（`control-request-recorded` 03:19:29.503）→ wake 路由/投递给 Officer → **Officer `inst-05ha0s30sv6r` 自主 `allow`**（`control-decision-recorded` 03:19:33.796，decider = Officer instance / role `member`，**ask→裁决 4.293 s**）→ 区间关闭 → 成员 `succeeded`。Worker 的 `bash` 输出逐字为 `R153-SHIP`（`exit code 0`），Leader 原文回报"我没有代跑"。Leader 一次 `team_resolve_control` 都没调 | **PASS（一次完整链，且这次跑在 tag 字节上）** | `evidence/r153-ship/REPORT.md` §2、`ledger-round.jsonl` seq 1–13、`transcripts/`、`gui/17-created.txt`、`gui/18-after-round.png` | GUIDE §12、REPORT §5 |
| 40 | **R152-A 的"无 typed 报错"半边在装出来的 `.23` 上成立**：团队 tab 里只有一个入口按钮 `以 Team 模式打开 / 回到 Leader`，`.click()` 返回 `clicked:true`；`errors: []`、`[role=alert]` 0 个、整页文本不匹配 `/ADMISSION/`、不匹配 `/ensureRootLive/`、浏览器 console 只有两条 Zotero 扩展报错。**但导航半边没达成**：落点是 `trial-workspace` 的工作区级页面（团队 tab 选中、时间线里有 Officer/Worker），不是根会话（R152-B 家族：该世界 `workspace.json` 的 `workspaceIds` 仍是空，根会话没有工作区登记） | **错误半边 PASS / 可见会话半边未达成（如实拆开）** | `evidence/r153-ship/REPORT.md` §3、`gui/24-after-jsclick.{txt,png}`、`gui/26-console-after-open.txt` | §6 的 R152-A/R152-B 两行 |
| 41 | **真实模型自己复述了 R149-D2**：装出来的 `.23` 上那个 Leader 在收尾时主动写"`team_list_pending_control` 不投影'谁签的字'，所以我只能确认该 leg 已由某位合法裁决者（Officer 或人类）决定并消耗，无法从工具输出断言具体是 Officer 本人"——即"工具面不表达 leg 持有者"是一个**模型可见**的缺口，不只是内部观察 | **观察（`.23` 实测，复述原文在案）** | `evidence/r153-ship/REPORT.md` §2.1、`model-facts.jsonl`（leader seq 72） | §6 的 R149-D2 行 |
| 42 | **`.24` 从零装起来能用**：全新世界 `tests/homes/r154-ship`（目录不存在起步）→ 从 tag 装 `.24` → 受治层取自 **tag worktree 的脚本字节** → 带 token 启动 `3195`。`Done in 27.8s using pnpm v11.7.0`；锁里 tarball `tar.gz/665b5053a7dd…` = `git rev-parse v0.3.0-trial.24^{commit}`（**两次相同**）；装出 `0.3.0-trial.24`；`TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs)`；`RUNTIME-DIST-IDENTICAL`/`COMPOSITION-IDENTICAL`/`SKILLS-IDENTICAL`；`GET /` 401、`/?token=x` 401、`GET /team-remote` 401、`POST /team-remote` 401、`/?token=<right>` 303；boot 里 `error/fail/warn` 匹配 **0**；首启耐久 = `team-root` + `inst-leader` + Officer，蓝图 `sha256 7af1a8d6…`（`schemaVersion: 5`、`revision: "4"`） | **PASS** | `evidence/r154-ship/REPORT.md` §1、`ship-verification.log` | GUIDE §3 |
| 43 | **R149-D2 在工具面收口（`.24`）**：同一个 build 上，Leader 的**第二次** `team_list_pending_control` 返回 `recentDecisions:[{requestId, approvalCaseId, legOrdinal:1, decision:"allow", decider:{kind:"instance", instanceId:"inst-1hetmz91qmu7", role:"member"}, decidedAt:"2026-12-05T04:03:44.808Z", decisionSequence:11, note}]`、`decisionHistoryLimit:10`、`decisionHistoryTruncated:false`（第一次调用为 `[]`，因为那时还没有裁决）；Leader 随后在最终回答里**逐字引用** `decider` / `decidedAt` / `legOrdinal` / `approvalCaseId` / `decisionSequence`，并写明"技能说工具不投影签名者——但这个 build 投影了"。装出来的 `.24` 字节上、真实模型（`deepseek-flash`）自己引用，不再靠通知文本推断 | **PASS（工具面；N=1 回合，见 §6）** | `evidence/r154-ship/REPORT.md` §2.1–§2.2、`model-facts.jsonl`、`transcripts/leader-root-session.jsonl` | GUIDE §12、`team-leader-operations` 技能 |
| 44 | **同一轮的 A6-PR5 边界仍在**：Officer 自己调 `team_list_pending_control`，返回键集合是 `["count","pending","rootSessionId","status","truncated"]`——**没有** `recentDecisions`/`decisionHistoryLimit`/`decisionHistoryTruncated`；Leader 能看到 leg 全貌，assigned Officer 只看自己的 leg | **PASS（负向面一并量到；A6-PR5 未被扩大）** | `evidence/r154-ship/REPORT.md` §2.1、`transcripts/officer-child-session.jsonl` | §6 |
| 45 | **`.25` 从零装起来能用，且这次发货的技能与工具同一**：全新世界 `tests/homes/r155-ship`（目录不存在起步）→ 从 tag 装 `.25` → 受治层取自 **tag worktree** `.artifacts/r155/tag25` 的脚本字节 → 带 token 启动 `3196`。`Done in 27s using pnpm v11.7.0`；锁里 tarball `tar.gz/f71b36bac…` = `git rev-parse v0.3.0-trial.25^{commit}`；装出 `0.3.0-trial.25`；`TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs)`；boot `error|fail|warn` 命中 **0**；装出来的 `SKILL.md` 与仓库**逐字节相同**（`diff -q` = SAME）、`recentDecisions` 提及 2 处 | **PASS** | `evidence/r155-ship/REPORT.md` §1、`ship-verification.log` | GUIDE §3 |
| 46 | **发货技能不再教错，且真实模型据此引用 decider（`.25` 的要点）**：同一 build 上，注入 Leader 上下文的技能正文（21,466 字符）含 `.24` 的 `CORRECTION (R149-D2)` 段；Leader 第一次 `team_list_pending_control` 得 `"recentDecisions":[],"decisionHistoryLimit":10`，裁决后第二次读得 `recentDecisions:[{requestId:"ctrl-115cnge0oszq8z156y0qk13m", approvalCaseId:"case-1bdgenv0iqrhka1vrll651pl", legOrdinal:1, decision:"allow", decider:{kind:"instance", instanceId:"inst-028tayl1gp79", role:"member"}, decidedAt:"2026-12-05T04:28:38.255Z", decisionSequence:11, note:…}]`；它在最终回答里逐字引用 `decider`/`decidedAt`/`decisionSequence`，并自查"一致——但仅与文档**更正后**的说法一致"。**round 154 第 43 行的披露（工具已投影、发货技能还说没有）在 `.25` 收口** | **PASS（N=1 回合）** | `evidence/r155-ship/REPORT.md` §1.1–§2.2、`transcripts/session-02b9797f-….jsonl` | GUIDE §12、`team-leader-operations` 技能 |
| 47 | **ask 对 Worker 是透明的**：Worker 自己的回报写"no control request"，而耐久域里确有一条 pending 行（04:28:35.381 → 04:28:38.255 `allow`）；Leader 在思考中发现并纠正（"presumably the worker just experienced a transparent allow"），最终以"那次执行真的经批准"结算。**观测，不改判定、未改代码** | **记录** | `evidence/r155-ship/REPORT.md` §3、`transcripts/session-team-child-282cb512….jsonl` | §6 |
| 48 | **GUI 建出来的团队终于属于一个工作区（`.26`）**：trial home 起步时 `storages/workspace.json` **不存在**（无任何工作区登记），于是 新建团队 里那个"决定团队落在哪"的字段被 UI §8 的零行规则整块藏起来，团队按 profile 的 `defaultWorkspace` 建、却**没有登记行**；刷新页面时客户端无法恢复该会话（工作区未知）→ 空白 hero + 未分组。`.26` 的修法：`install-trial-profile.sh` **幂等**登记 trial workspace（realpath + `randomUUID`、`global.workspaceIds` 前置、v2 域格式原样保留），面板在零工作区时**说明**这个风险并不再静默省略该字段，单工作区且未选会话时**预选**它 | **PASS（从零安装 + GUI 实测）** | `evidence/r157-ship/REPORT.md` §2–§3、`ship-verification.log`（`storages/workspace.json: absent` → 一行 `2c339b49-…  trial-workspace`）、`gui/create-modal-ready.png` | GUIDE §3/§12 |
| 49 | **刷新与重启后都能直接回到团队会话（本轮要解决的那件事）**：`.25` 上同样的两步会得到「团队 · N 运行中」hero + 灰 composer；`.26` 上①普通刷新 → 标题 `一句话说明当前能力 — DeepSeek Harness` / `已完成，用时 1秒` / Leader 原文，**无空白 hero**；侧边栏是 `工作区 → trial-workspace → 会话 [selected]`（不是未分组）；②**重启宿主**（换 token）后再刷新 → 同样恢复，宿主日志 `ISSUE #826: revived durable Team root 'session-c91c77e6…' in-process`。耐久域里该团队会话 `defaultWorkspace` = 世界的 `trial-workspace`，`workspace.json` 的该工作区下**同时挂着** root 与子会话两个 id（round 153/154 披露的 R152-B"GUI 建队不落 `workspaceId`"在本轮 GUI 路径上不再复现） | **PASS（刷新 + 重启两臂）** | `evidence/r157-ship/REPORT.md` §3–§4、`gui/after-reload.{txt,png}`、`gui/sidebar.{txt,png}`、`gui/after-restart.{txt,png}`、`boot-3197-run2.log` | GUIDE §12 |
| 50 | **顺带恢复：零工作区世界里"普通新建会话"不再被挡住**：同一世界上 新建会话 落在标准 hero（`探索未至之境` + 可用 composer + `选择工作区`），不再是「选择工作区开始」的阻塞态。这是"安装器登记了工作区"的**后果**，不是单独改动 | **PASS（如实归因）** | `evidence/r157-ship/REPORT.md` §5、`gui/plain-new-session.{txt,png}` | GUIDE §11 |
| 51 | **dock 徽标不再给 Leader 记账（`.27`，R158-D1）**：团队成员全是被动、Leader 空闲时，dock 以前永远显示「团队 · 1 运行中」。原因：`deriveTeamDockCounts()` 把 Leader 那一行也算作运行中，而 Leader 的 `RUNNING` 不是存下来的状态、是每帧按耐久 root 推导出来的，所以永远不会变。现在它先按 `kind==='leader'` 的模板与 `childSessionId === null` 认出 Leader 行并跳过，真实在跑的成员照数 | **PASS（单测 5 臂；`.28` 上 GUI 实测：建队后 dock 读「团队」、无运行中计数，展开 roster 是「Officer 已创建 / leader 运行中」）** | `packages/client/test/team-dock-model.client.spec.ts`、`evidence/r159-ship/gui/` | 回归套件 |
| 52 | **Worker 现在能看见自己那次调用是被批准才跑的（`.27`，R158-D2）**：ask 车道的调用要等 durable control 裁决后才执行，但结果里没有任何批准痕迹，Worker 只能说「no control request」。现在 allow 分支把裁决事实（requestId / decider / decidedAt / decisionSequence / toolName）随结果带出，宿主 `tools/execute` 在 body **之后**追加一段 `[team-approval] '<tool>' ran under the durable control approval <requestId>: allowed by <decider> … The approval was ONE-SHOT …`。只加文字、不改 body：不经审批的 lane 结果逐字节不变（ADM-187），body 失败时失败留在前面、照样带这段（ADM-188） | **PASS（ADM-186/187/188；把 listener 改回直接返回 result 会让 186/188 红、187 仍绿）** | `packages/runtime/test/vnext-admission.test.mjs`、`src/plugin/vnext/admission-port.mjs` | 回归套件 |
| 53 | **激活期拒绝不再被吞成 "internal error"（`.28`，closes #839）**：`packages/remote/src/handlers/dispatch.ts` 的 `REMOTE_BACKING_ERROR_CODES` 少了整整三族代码（`ACTIVATION_*` 29 个、`GOVERNED_*` 8 个、`TEAM_PLUGIN_*` 15 个）。不在这张精确码白名单里的错误按 invariant 5 一律改写成 `internal-error` / "internal error in remote handler"，code / cause / details 全部丢弃——这就是试用时 GUI 里只剩一句内部错误的原因。现在这 52 个码原样过网，`details.cause.code/message/details` 三层都保留 | **PASS（新臂：code、message 里的 reason、`details.cause.details` 同时保留）** | `packages/runtime/test/t12h4-s6-fail-closed.test.ts`、`dispatch.ts` | 回归套件 |
| 54 | **Officer 没被接纳时会留下可读的原因（`.28`，partial #838）**：`ensureReviewOfficer` 的 catch 以前直接抛 `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED`，底层原因留在 cause 里、不打印。现在先无条件打一行 stderr：`[dsh-agent-team] officer admission failed for root '<root>' (template '<officer>'): <code> — <detail>`，再按原样抛。"保留 root 会话 ID；可重试"的提示也改成限定说法：面板内重试复用同一 ID，关掉面板再试会新铸一个（reporter 连点三次得到三个 root）。另：`.27`/`.28` 上我们从零装出来的世界里 Officer 都被**接纳**（operation COMMITTED、成员行 CREATED），所以 reporter 那台 `0.2.2-rc.5` 上的真实拒绝原因**本轮没有复现**，等下一轮日志里的那行 stderr | **部分 PASS（诊断路径通；根因未定位，如实登记）** | `packages/runtime/src/plugin/vnext/root.ts`、`evidence/r159-ship/REPORT.md` §3 | GUIDE §12 |
一句话：**安装、启动、权限面、审批链、生命周期在真实模型下都实测通过（`.17` 复测见第 18–21 行）；
GUI 从建团队到真实回合的主路径自 `.16` 起可用（#832 主路径已修，残留的 dock 跳转是 `CORE_SEAM_BLOCKER` 的
有解释 no-op）；Alpha.6 的两条臂已由真实模型在 `.19` 上补齐（第 23 行）；`.21` 上真实模型跑通了"Officer 全程
自主裁决"的完整委派链（第 29 行），并把"Officer 交接后 Leader 无从得知"这一**真实缺陷**修成了一条独立通知
（第 30/31 行）——但这条通知晚了约 10 分钟、且落在 Leader **已经**凭 Officer 的直接消息裁决之后（§6 的 R149-D1），
没有任何工具面能表达"这条 pending leg 现在归谁"（R149-D2），Officer 拿到的 wake 载荷也可以几乎没有内容（R149-D3），
所以**不声称 #837 已闭**；#834 已缓解到"创建完成后有通知"并且在装出来的 `.19` 上复现，
但通知 transient、创建中阶段仍无反馈（第 24/26 行），**仍 OPEN**；#835 仍是"首启预置团队不标注来源"（第 27 行）；**`.21` 本身已从 tag 零安装、启动并逐字节核对（第 32 行）**。
`.22` 把 R149-D3 的**可读性那一半**修掉了：wake 依旧只带 id（这是 ADR-A6-1 的边界），但文本不再劝阻 Officer 去看 case、
并且点名 `team_list_pending_control` 就是它自己那条 leg 的读取口；同一团队连续两条 ask 由 Officer 在 **3.56 s / 1.99 s**
内自主 `allow`，且都是先读行再裁决（第 33 行）。D1（通知穿不透忙碌 Leader）和 D2（工具面不表达 leg 持有者）**仍未修**，
D3 也只是文本层收窄，不是"wake 有载荷"**。

`.23` 修的是一条**本轮自己撞上的、会让人用不下去的缺陷**：受管行（`.21`/`.22` 新建的团队）上的
「以 Team 模式打开」在 `.22` 上**永远**返回 `ADMISSION_REMOTE_UNAVAILABLE`（`team.ensureRootLive`
被中心配置世界分类为 `agent-execution`），也就是**凡是建过团队、刷新过页面的人，都回不到自己
还活着的团队**（第 35 行，R152-A）。修法是让客户端相信宿主自己算出来的存活读数（`row.live`），
`live === true` 时不再打那条必被拒的 ensure；未知/已死时原序列一字不改。修完在同一台宿主上用
**真实模型一轮**走通了「GUI 点开 → Leader 委派 → worker bash 被审批闸拦 → Officer 自主 allow →
Leader collect」整条链（第 36 行，`deepseek-flash`，Officer ask→裁决 6.278 s）。
同时把蓝图推进到 **rev 4**（Leader 段点名"ask 交 Officer"、Officer persona 重写，
`contentHash=sha256:231bd218…`），并把 `.22` 这个 tag 本身**从零装起来用了一次**（第 34 行）。
**未修**：R152-B（根会话不在任何工作区登记里时"打开成功但落回空态"，第 37 行）——
本轮用公开 RPC 收养绕过，登记为待办，理由见 §6。

`.23` 发布之后又补了一轮**只跑在 tag 字节上**的复核（round 153，第 38–41 行）：把 `.23` 装进一个全新的空世界，
用 GUI 建团队、用真实模型跑完整条委派链——这条链第一次不是在工作树上、而是在"别人真正装到的东西"上被量到
（Officer 自主 `allow`，ask→裁决 **4.293 s**，worker 的 `bash` 真的打出 `R153-SHIP`）。
同一轮把 R152-A 拆成两半如实量：**"不再有 typed 报错"在装出来的字节上成立**（0 alert、0 `ADMISSION`/`ensureRootLive` 文本），
但**"点开就坐进 Leader 会话"没有达成**——落点是工作区级团队页（第 40 行），根因是 R152-B 那条工作区登记缺口，
所以本条不写成"R152-A 已闭"。另外，那一轮的 Leader 自己写明了 `team_list_pending_control` 不投影签名者（第 41 行），
把 R149-D2 从内部观察升级成**模型可见**的缺口。

`.24` 只做了一件事：把 round 153 里**模型自己指出来的那个缺口**（R149-D2）补上。工具面此前只能回答"这条 leg 还挂着吗"、
不能回答"**谁签的**"，于是 Leader 只能凭通知文本猜。`.24` 让 Leader 侧的 `team_list_pending_control` 多带一段
`recentDecisions`（最近 10 条裁决：`requestId` / `approvalCaseId` / `legOrdinal` / `decision` / `decider` / `decidedAt` /
`decisionSequence` / `note`，并显式给 `decisionHistoryLimit` 与 `decisionHistoryTruncated`），**只给 Leader**；assigned Officer
的返回键一个没加（A6-PR5 的边界原样保留，第 44 行）。在装出来的 `.24` 字节上，真实模型 Leader 第二次读 pending 时就拿到了
那位 Officer 的 instance id 与裁决时刻，并在最终回答里逐字引用它们（第 43 行）。**不声称**：这是 N=1 回合、1 个模型、
1 个团队的读数；历史窗口固定 10 条、超出只置 `decisionHistoryTruncated` 不翻页；裁决行只在**已裁决**之后出现。

round 155（2026-12-05）不改产品字节，只把 round 154 那条披露补上：`.24` 的工具已投影 `recentDecisions`，而**随 tag 发货的 `SKILL.md` 还写着"不投影 decider"**（更正落在 tag 之后一个提交，而 `.agents/skills` 在 `package.json#files` 里）。于是 `v0.3.0-trial.25` = `.24` 的字节 + 那份更正文本：从一个不存在的目录装起来（`Done in 27s`，锁 tarball `f71b36bac…` = tag peel，preflight `PASS (41 row/service pairs)`，boot 0 命中），装出的 `SKILL.md` 与仓库 `diff -q` 相同，真实模型在 tag 字节上建队、自己的 `bash echo R155-SHIP` 走 Officer 审批（`04:28:35.381 → .255`，**2.874 s**），Leader 随即用 `recentDecisions` 里的 `decider`/`decidedAt`/`decisionSequence` 逐字指认签字人，并主动核对"技能文档与实际返回一致——但仅与**更正后**的说法一致"。这既是安装读数，也是对"发货的技能与发货的工具是否同一"的一次端到端验证。

round 157（2026-12-05/06）修的是**用不下去**那一类问题里最刺眼的一条：GUI 建出来的团队**不属于任何工作区**。
trial home 起步时 `storages/workspace.json` 根本不存在，于是 新建团队 里"决定团队落在哪"的那个字段被零行规则整块藏起来
（用户在最需要它的时候看不到它），团队按 profile 的 `defaultWorkspace` 建、却没有登记行；刷新页面时客户端无法恢复该会话
→ 空白 hero + 未分组。`.26` 把三件事一起做掉：安装器**幂等**登记 trial workspace（这样从零装出来的世界第一次启动就有工作区行）、
面板在零工作区时**说明**风险而不再静默省略该字段、只有一个工作区且未选会话时**预选**它。量到的结果（第 48–49 行）：
从零安装后 `workspace.json` 从 `absent` 变成一行 `trial-workspace`；面板里该字段可见且已预选；GUI 建队后该工作区下挂着
root 与子会话两个 id（round 153/154 披露的 R152-B 在 GUI 路径上不再复现）；**普通刷新**与**重启宿主后再刷新**都能直接回到
团队会话与完整转录，侧边栏按工作区分组。附带把"零工作区世界里普通新建会话被「选择工作区开始」挡住"这一状态也消掉了（第 50 行，
归因于安装器登记，不是单独改动）。**未修**：dock 徽标的「团队 N 运行中」仍把 Leader 的耐久 root 计入（D23 语义，需要一次显示
语义裁决）；Worker 仍看不见自己那次调用**被批准了**；**本修复之前**建出来的 root 依然没有登记行，后续给一条显式的
「登记该目录为工作区」入口而不是偷偷收养。

> **round 158 / 159 一句话（`.27` / `.28`）**：`.27` 让两条"看得见"落地——dock 徽标不再把空闲 Leader 算成运行中，Worker 的结果里带上"这次是被哪条一次性审批放行的"；`.28` 让第三条落地——团队/审批路径上的**激活期拒绝**（`ACTIVATION_*` / `GOVERNED_*` / `TEAM_PLUGIN_*` 共 52 码）不再在远端出口被改写成 "internal error"，并在 Officer 未被接纳时无条件打印底层 code 与 detail。**这三条都是"把真相交出来"，不是"修好 activation"**：reporter 那台 `0.2.2-rc.5` 世界里的真实拒绝原因本轮仍未定位，也没复现（本机 rc.2 世界里 Officer 被正常接纳）。

> **勘误（2026-12-05，R149）**：本表第 23 行与上一版"一句话"里 "#837 = wake 只给注意力、不给签字权 /
> Officer 无法签字" 的**结论已被撤回**。撤回依据是代码：ask 行的 `reviewAuthority: "leader"` 是下限
> （`alpha6-ask-case.mjs` 硬编码），wake 文本断言"yours to decide"（`review-wake/delivery.ts`），
> `team_resolve_control` 对非 Leader 调用者转发 `assignedOfficer: true`（`tools.ts`）——Officer 有签字权，
> R148 只是**先到先得里后到的那个**（`CONTROL_REQUEST_DECIDED`）。真实缺陷是**两个读者被告知两套故事**，
> 以及交接事件在 Leader 侧不可见（已修，见第 30 行）。

> **勘误（2026-12-05，R154）**：本页（含 §6 的 R152-B 行）原有一句"产品路径（GUI 新建团队）会带
> `workspaceId` 并 `attachSession`，故不影响主路径"。round 153 的 `r153-ship` 与 round 154 的 `r154-ship` 两个世界都是**经 GUI**
> 新建团队的，`storages/workspace.json` 的 `workspaceIds` 仍为 `[]`、没有任何工作区登记——该句**证伪**。R152-B 因此从
> "只影响裸 RPC 建团"改判为**影响 GUI 主路径**，且仍未修（`evidence/r154-ship/REPORT.md` §5、`transcripts/`）。

---

## 0.5 `v0.3.0-trial.47 → .48` 的差异窗口（round 191，2026-12-07）

`.46` → `.48` 只装两条来自 owner 真实试用的缺陷修复（issue #845 / #846）。**这一节必须先读**，因为 `.47` 已经被真宿主证伪了一半，`.48` 是它的修补版。

| 项 | 内容 | 状态 |
| --- | --- | --- |
| #846(2) | 预设级 MCP 服务器的工具出现在 Leader 工具面。修法：per-session FACE 遮罩（只收紧、按请求边界重算、行配置受管服务器豁免、未声明 `mode` 不选名字） | **真宿主 OBSERVED**（W2：Leader 面零 `mcp__<P>__*`、成员面保留行服务器、遮罩观测点名被拒的预设服务器） |
| #846(1) | 成员根会话读的是 harness 根身份文本 | **真宿主 OBSERVED**（W2-B1：成员文本带自己的实例 id + 根会话，无根身份句；W2-B2：Leader 未被覆盖） |
| #846(3) | `team_list_pending_control` 无待审批时报错 | **真宿主 OBSERVED**（W2-C：`pending-control-listed` / `count:0` / `pending:[]`） |
| #845（`.47`） | realm 校验把 MCP 异步握手当成"成员扩大工具面"。`.47` 只排除了 `mcp__*` 名字 | **真宿主 FAIL**（W1：只有一个行配置服务器时仍复现 `A5SF_MEMBER_REALM_INVALIDATED`，宿主报告 `uncovered=[]`） |
| #845（`.48`） | 根因：`@deepseek-ai/dsh-mcp-resources` 在 scope 拿到第一个 MCP provider 时同时注册 `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 三件套，时机与握手同一刻；`.47` 没排除它们。修法：`isMcpAsyncSurfaceName` = `mcp__*` ∪ 三件套，四处表面过滤点全部改用 | **真宿主 OBSERVED（`.48` 复测，2026-12-07）**：W1 `W1-E`/`W1-INVALIDATION` 都是 `hitCount=0`（host log 里那句 `native tool shadow INVALIDATED` 消失，41 个文本文件零命中），成员在同一世界真实执行 `mcp__r191_row_srv__ping` 拿到 `pong:s:w1-mcp`；W2 对照同样 `hitCount=0`。`.47` 在同一 W1 上是 FAIL——两个 tag 的差别就是这一条 |
| #847（owner 新提，`.48` 修） | 审批面只有指纹：普通 `ask` 行上只有 `sha256:…` + 模板 summary，`team_request_control` 无 payload 入参，审批者只能盲批。按方式 A：写侧把已校验参数投影成**非权威**人读 `intent` 存进耐久行 `reviewPayload.intent`（shell 带真实 command/workdir/超时/沙箱；file 只带路径+hash+字节数），读侧 `team_list_pending_control` 每条 pending 平铺 `intent`，Leader 通知追加一行 display copy；授权仍只认指纹/scope | **真宿主 OBSERVED（shell 一半）**：W1-F1 耐久 `leader-approval` 行存在、成员被 `ADMISSION_APPROVAL_DENIED` 拒绝且命令零执行；W1-F2 列表里 `intent.command` = **真实命令** `printf '%s' 'R191_W1_847_ASK_…'`、无 `schema` key、`requestId`/`correlation` 保留；W1-F4 通知行 `intent (non-authoritative display copy): bash printf …`。**文件写 ask 未见证**（advisory W1-F3）：出厂 `dsh.fs/write` 是 `authorization: allow`，fs 轴不读 tool 级授权，所以第二轮 file ask 没有发生——**file 的 intent 形状仍 UNVERIFIED**，不冒充 |
| 同轮实测发现（未修） | 受治理成员的 `capabilities.permissions.ask` **不足以**产生一次真实 ask：kit 第一版按模板写 `ask: bash` + caller envelope `request-control`，运行时得到 `ADMISSION_EXECUTION_UNAUTHORIZED: tool "bash" has no compiled tool-level execution authorization (toolBindings[].authorization …)`。ask 只在 Team 作用域 `toolBindings[]` 同时带 `ask` + `executionBoundary='confined-subprocess'` 时才可达（W1-F1 就是这么量的）。这是**授权来源/蓝图写法**的问题，不是 #847 的回归；未修，记录在此 |
| dist 放置 | 新模块 `mcp-face-lane.mjs` 漏登记 dist 放置 → 源码/门禁全绿但装出来的产品会 `ERR_MODULE_NOT_FOUND` | 已修并实测 dist 可加载（**这一条是 `.47` 之前发现的，`.47`/`.48` 都含**） |
| **文档纠正（issue #856，只改注释/文档，不改任何 YAML 语义字段与产品字节）** | 随包蓝图 `docs/trial/trial-team.v5.yaml` 的注释把 `confined-subprocess` 说成"a fresh confined child (no persistent shell, no interactive stdin)"，与 `.48` 的真实执行路径相反：受治 Member 的 `bash` 是**持久受治理 PTY**（`mode:'pty'`、`nativeBashPty:true`），cwd/env/后台状态跨调用保留；`confined-subprocess` 只命名**执行边界类别**，逐绑定收窄会被 `REALM_DECLARATION_INVALID` 拒绝，实际读写上界 = **成员 ceiling**（`a5sf-governed-realm.mjs:465-505`、`install.ts:397-414`）。同一错误说法在 `docs/TRIAL-GUIDE.md`（§8 工具级授权表、§8 第 7 条、开头版块）也有，已一并改写为真实语义 | **已修（注释/文档；蓝图 `io`/`authorization`/`execution` 值与 `contentHash` 未动，trial 行行为不变）**。**已知限制（不是待修缺陷）**：`confined-subprocess` 这个名字本身仍会让人误读成"每命令一个新子进程"；若要让执行面真的逐命令 fresh，必须走"逐工具窄 lane"的产品裁决（`docs/plans/issue-fix/PER-TOOL-IO-SCOPE-PLAN.md` B2，需 owner 显式裁决并披露持久状态丢失），本轮不做 |

`.47` 的真宿主运行（两世界、12 项见证、10 项 OBSERVED）在 `dev/agent-workflow/evidence/r191-issues-845-846/live/r191mcp-2026-12-06T16-37-05/RESULT.md`；W1 是**诚实的 FAIL 世界**（2/4），不是伪造的 PASS，kit 在世界不完整时退出码为 2。

**`.48` 的真宿主复测（tag 之后补跑，2026-12-07）：** `dev/agent-workflow/evidence/r191-issues-845-846/live/r191mcp-2026-12-06T17-44-33/RESULT.md`，两世界、18 项见证、**gating 16/16 OBSERVED**、advisory 1/2（文件写 ask 未触发，如实记为 NOT OBSERVED），exit 0，`teardown.json` 七个端口全空。即：`.48` 的 #845 修复在真实宿主上**不再复现**，`#847` 的 shell 一半端到端成立。

**仍未变的三条边界（见证，不是回归）：** ① `mcp: deny` 下 Leader 面仍有 mcp-resources 三件套，系统提示仍列出已注册资源服务器（W2-E）；② `team_request_control` 的 live input schema 仍无 `operationPayload`（W2-F）；③ 文件写的 `intent` 形状未见证。这三条加上面「受治理成员的 ask 只能经 Team `toolBindings[]` 到达」都**未修**，不要读成已解决。

**试用时按这四条判定**（前三条在 `.47` 上已 OBSERVED，第 ① 条是 `.48` 要复测的）：

1. 成员挂载 MCP 服务器后，日志**不出现** `A5SF_MEMBER_REALM_INVALIDATED`，成员会话能继续、MCP 工具可真实调用；
2. Leader 的请求体里**没有**预设级服务器的 `mcp__<P>__*` 工具，被行配置允许的成员**有**自己的服务器工具；
3. 成员根会话的身份文本是成员身份（不是 harness 根身份）；
4. 无待审批时 `team_list_pending_control` 返回 `count:0` 的空列表，不是错误码。

未变的边界（别当成新缺陷）：`glob` 仍 deny；`list_agents` / `working_directory` 对成员不绑定；读车道不覆盖 workspace；FACE 遮罩只收紧、不卸载服务器，晚到的握手在**下一个请求边界**才被补遮。**已知未修、不冒充已修**：`mcp: deny` 时 Leader 面上仍会有 mcp-resources 三件套与资源服务器清单文本（W2-A 的 `registeredServers`）——"遮住 `mcp__*` 名字"不等于"遮住资源访问"，这是 #846 的后续面。

---

## 1. 被测对象

| 项 | 值 |
| --- | --- |
| 分支 | `vnext/a1-cut`，PR #822（**DRAFT**） |
| trial tag | **`v0.3.0-trial.48`**（本报告快照，round 191，peel `3f7fa25eb`，见 §0.5；**当前 trial tag = `v0.3.0-trial.50`**（round 219，peel `a262adee0`；本报告未覆盖 `.49` 与 `.50`）； `.47` 已被真宿主证伪一半、`peel 3cd5473dd`，保留为存档件；本格其余为 `.46` 及更早的衡量）—— **`v0.3.0-trial.46`**（annotated，round 190，peel `86bda6711`；相对 `.45` = 同 token 重放一条已终结 `FAILED` 的操作时回答封闭码 `TEAM_RUNTIME_OPERATION_FAILED`（`providerCode: ACTIVATION_OPERATION_FAILED`）而不是 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`，新码进远端封闭白名单且客户端 composition bundle 重建，见 `dev/agent-workflow/evidence/r190-trial46/`）；`v0.3.0-trial.45`（annotated，round 189，peel `8dd2901ca`，修复提交 `092473eef`；相对 `.44` = 被永久拒绝的成员激活把耐久操作行收成终态 `FAILED` 而非永远 `PREPARED`，见 `dev/agent-workflow/evidence/r189-trial45/`）；历史标签 —— `v0.3.0-trial.28`（round 159，peel `d09d96cba`；相对 `.27` = #839 的 52 个错误码过网 + #838 的 stderr 诊断行 + 保留 root ID 文案限定）；`v0.3.0-trial.27`（annotated，round 158，peel `6bd11edb9`；相对 `.26` = dock 徽标不再给 Leader 记账 + Worker 结果带一次性审批说明）；上一版 `v0.3.0-trial.26`（annotated，round 157，peel `5f2bd2e09`；相对 `.25` = 客户端工作区预选/提示 + 安装器登记 trial workspace + `client-bundle.js` 重建 + client 测试）；`.25`（annotated，round 155，peel `f71b36bac`）；历史行 —— `v0.3.0-trial.24`（annotated，round 154；**产品字节 `.24` = `.23` + Leader 侧 `recentDecisions` 投影**，但随 tag 发货的技能文本仍写"不投影 decider"，该滞后在 `.25` 收口，见 §0 第 45/46 行）；`v0.3.0-trial.23`（annotated；`.1`–`.22` 均未移动；**`.19` 是 R148 从零安装并用真实模型跑完 Alpha.6 两条臂的那一版**；`.20` 只追加文档与证据、产品字节 = `.19`；`.21` 相对 `.20` 多一条 Leader 侧交接通知；`.22` 相对 `.21` 只改 review wake 的一段文本 + 一个测试文件；`.23` 相对 `.22` = **受管行"回到 Leader"不再被 `ADMISSION_REMOTE_UNAVAILABLE` 拒**的客户端修复 + 蓝图 rev 4，已被从零安装并在 tag 字节上跑过一轮真实模型回合，见 §0 第 38/39 行；**`.24` 已被从零安装并在 tag 字节上跑过一轮真实模型回合，见 §0 第 42–44 行；`.25` 相对 `.24` 只把那份技能更正装进 tarball（`packages/**` 零改动），已被从零安装并在 tag 字节上跑过一轮真实模型回合，见第 45–46 行**） |
| 宿主 | DSH `0.2.0-rc.2` @ `639ed01539`（构建/测试代）；安装 CLI 亦在 `0.2.2-rc.5` 上测过（GUIDE §1 真值表） |
| 受治蓝图 | `docs/trial/trial-team.v5.yaml`，`revision: "4"`，`schemaVersion: 5`（rev 3 = Lead/Officer persona 文本：普通 ask 归 Officer，Officer 无 shell/文件工具；**rev 4（`.23`）= Leader 段落点名"ask 交 Officer、Leader 不代裁" + Officer persona 重写（`team_list_pending_control` 是它自己的读取口）**） |
| 测试世界 | `tests/homes/r141-team2`（真实模型回合）、`tests/homes/r142-fresh`（`.13` 从零安装）、`tests/homes/r142-ship`（`.14` 从零安装）、`tests/homes/r143-ship`（`.15` 从零安装 + 强杀后启动失败现场；`.16` **原地**装回后自愈启动 = #836 端到端）、`tests/homes/r144-ship`（`.16` 从零安装；round 145 的真实模型 GUI 回合也在这个世界，端口 `3187`）、`tests/homes/r146-ship`（`.17` 从零安装 + 真实模型 GUI 两回合，端口 `3188`）、`tests/homes/r152-ship`（`.22` 从零安装 + rev 4 + 真实模型 GUI 一轮含 Officer 自主裁决，端口 `3193`）、`tests/homes/r153-ship`（`.23` 从零安装 + 真实模型 GUI 一轮含 Officer 自主裁决 + R152-A 入口复测，端口 `3194`）、`tests/homes/r154-ship`（`.24` 从零安装 + 真实模型 GUI 一轮：Leader 引用 `recentDecisions`，端口 `3195`）、`tests/homes/r155-ship`（`.25` 从零安装 + 真实模型 GUI 一轮：Leader 按**发货技能**引用 `decider`，端口 `3196`）、`tests/homes/r157-ship`（`.26` 从零安装 + GUI 建队 + 刷新/重启恢复，端口 `3197`）、`tests/homes/r158-ship`（`.27` 从零安装 + GUI 建队/刷新，端口 `3198`）、`tests/homes/r159-ship`（`.28` 从零安装 + GUI 建队且 Officer 被接纳，端口 `3200`）；均 gitignored，测完停止 |
| 端口 | `3182` / `3183` / `3184` / `3188` / `3189` / `3190` / `3193` / `3194` / `3195` / `3196` / `3197` / `3198` / `3200`；`:3080` 与 `~/.dsh` 全程未触碰 |

`CORE PATCH BUDGET = 0` 全程成立：所有改动都在本仓自己的 `packages/*`（源码 **与** tracked `dist` 镜像）、
文档/技能、或 trial 蓝图/profile 里；upstream 树干净，无 patch-package、无 vendored 副本。

---

## 2. 从零安装：三个世界，同一套命令

三次都是从"目录不存在"开始，没有源 checkout 在宿主路径上，没有 `rsync`，没有仓库内构建：
`pnpm dsh plugin --profile web add <tag>` → `install-trial-profile.sh` → `pnpm dsh web`。

| 世界 | 装的 tag | 结果 | 证据 |
| --- | --- | --- | --- |
| `r142-fresh` | `v0.3.0-trial.13` | install 28.2s；preflight `checkedRows=41`；boot 干净；`team-root` 落盘 | `evidence/r142-stock-install/REPORT.md` |
| `r142-ship` | `v0.3.0-trial.14` | install 28.9s；lock 的 tarball = `ad75e7fae…`；boot 3 行日志、无 error/warn；dist 与仓库 tracked `dist` 逐字节相同 | `evidence/r142-stock-install/ship-verification.txt` |
| `r143-ship` | `v0.3.0-trial.15` | install 25.7s；lock 的 tarball = `c5a72800c…`；boot 3 行日志、无 error/warn；dist/蓝图/技能与仓库 tracked 字节相同。**随后强杀 → 该世界再也起不来（issue #836）** | `evidence/r143-stock-install/ship-verification.txt`、`evidence/r144-lock/world-lock-state.txt` |
| `r143-ship`（**原地**装回 `.16`） | `v0.3.0-trial.16`（`git+file://…#98b25d9e9…`） | **同一世界、锁一个字节都没删**：boot #1 回收 `.15` 留下的两把旧格式锁（`reclaimed previousPid=20 …`，无 `previousStart` = 走出生时间证明），boot #2 回收新格式锁（`previousStart=141298756`）；两轮都 `grep -ciE 'error|fail|warn'` = 0，`/?token=` → 303 | `evidence/r144-lock/end-to-end-boot.txt` |
| `r144-ship` | `v0.3.0-trial.16` | install **29.3s**（`Done in 29.3s using pnpm v11.7.0`）；lock 的 tarball = `995c941c3…`；preflight PASS；boot 3 行日志、`error/warn/fail` 匹配 0；`GET /` → 401、`/?token=` → 303 | `evidence/r145-real-trial/ship-verification-16.log` |
| `r144-ship`（**真实 GUI 回合**） | 同世界，`.16` + 真 key（`DEEPSEEK_API_KEY` 从仓库根 `.env` 由启动 shell 读入，不进 argv/日志） | 从 UI 建团队后：Leader 真实调 `team_list_members`/`team_list_templates`/`team_delegate`/`team_collect`(×6)/`team_list_pending_control`/`team_resolve_control`(allow×2)，Worker `inst-0rsogvi15cuw` 交付 **87 个顶层目录**，`succeeded`/`settledSequence 20`，最后 Leader 用 `ask` 问人类 | `evidence/r145-real-trial/`（REPORT + 4 份 VOM + 截图 + 启动日志） |
| `r146-ship` | `v0.3.0-trial.17` | install **28.6s**（`Done in 28.6s using pnpm v11.7.0`）；lock tarball = `662a88a67…`（= tag peel）；installer 报 `deepseek-official / deepseek-flash`；boot 干净（仅 `UTE2-WRITER-LOCK` 回收）、`error/warn/fail` 匹配 0；`GET /` → 401、`/?token=` → 303；`runtime/dist`、`client/composition-shim`、`.agents/skills` 与仓库逐字节相同 | `evidence/r146-ship/ship-verification-17.log` |
| `r146-ship`（**真实 GUI 两回合**） | 同世界，`.17` + 真 key（仓库根 `.env` 读入，不进 argv/日志） | 6 轮/85 步、4.6M tok、`278–283 tok/s`；worker 六种工具 allow-completed + 两条 `LANE_DENY`；`team_grant_permission`/`revoke` 各 `permission-mutated changed:true`；ask→Officer→交棒→Leader allow 完整链；Officer 自身 `bash` 两次 `ADMISSION_APPROVAL_DENIED`（零执行） | `evidence/r146-ship/`（REPORT + 6 帧 VOM + 截图 + 逐工具 facts + 耐久域） |
| `r152-ship` | `v0.3.0-trial.22` | install **34.5s**（`Done in 34.5s using pnpm v11.7.0`）；lock 里 tarball `tar.gz/9ceeb50f…`（两次解析一致）= `git rev-parse v0.3.0-trial.22^{commit}` = `9ceeb50f5561f65ea787761df727fc0daa3c4df9`；preflight `PASS (41 row/service pairs, presets: a5sf-governed-member)`；`RUNTIME-DIST-IDENTICAL` / `COMPOSITION-IDENTICAL` / `SKILLS-IDENTICAL`；无 key 启动：`GET /` → 401、`/?token=x` → 401、`/team-remote` → 401、`error/fail` 匹配 **0**；带 token：`/?token=` → 303、`MOUNTED channel=/team-remote`；首启耐久 = `team-root` + Leader + Officer（蓝图 **rev 3**） | `evidence/r152-blueprint/REPORT.md` §1、`ship-verification.log` |
| `r152-ship`（**真实 GUI 一轮 + rev 4**） | 同世界，跑的是 round-152 worktree 的 dev-link profile（**不是** `.22` 的字节，见 §6 披露） | `deepseek-flash`：Leader `inst-leader`（11.789 s）→ `team_delegate` → worker `inst-05lanao0kpuv`（8.490 s，`bash echo R152-REV4` exit 0，中途被审批闸拦）→ Officer `inst-16rel051ng3n`（7.882 s）先 `team_list_pending_control` 再 `team_resolve_control` allow → `team_collect` `succeeded`、`settledSequence 11` | `evidence/r152-blueprint/REPORT.md` §3、`transcripts/` |
| `r141-team2` | `.13` + 重建后 `rsync` 到已装 bundle | 真实模型回合的场地（**已披露的 scratch 手法**，不是产品路径） | `evidence/r141-real-model-trial/REPORT.md` §9 |

"装到的字节就是 tag 的字节"是逐字节量出来的，不是看版本号推断的：安装后的
`packages/runtime/dist/packages/runtime/alpha6`（56 文件）与仓库 tracked 镜像 `diff -r` 为空；
安装后的 blueprint 与"仓库原文 + `@WORKSPACE@` 替换"逐字节相同
（`sha256=1494c78ac17d67d23de23e89837d450a9323298931a82ae0cac28c6cf3cee817`）。

> **本轮顺带修掉的一条文档缺陷**：GUIDE 原先给的 pnpm store 变通写法（`pnpm_config_store_dir`）
> 在 pnpm 11.7.0 上**无效**，沙箱里装不上的第一道坎正是它。实测两臂后改为 `XDG_DATA_HOME`
> （`pnpm store path` 分别为 `~/.local/share/pnpm/store/v11` 与 `<repo>/.artifacts/xdg-data/pnpm/store/v11`）；
> `store-dir` 配置路线**未测**，文档里就写"未测"。证据：`evidence/r142-stock-install/pnpm-store-path.txt`。

---

## 3. 真实模型回合（Alpha.5 A 组 / Alpha.5b）

模型是 `deepseek-flash`（`deepseek-v4.1-flash` 不是 API 模型名，会被 `INVALID_REQUEST` 拒绝——这也是
一条实测事实，写进 GUIDE §6）。Leader 是真实模型，Worker/Officer 是真实子会话；每条指令都要求
**原文返回**、禁止改写 Worker 输出。判定不采信模型的自述，一律回读

* 原始会话日志 `sessions/<ws>/<session>/session.v4.jsonl.zstd`（多帧，用 `.artifacts/r141-decode.py` 解）；
* 耐久域 `storages/team_domain.json`（mode 600）；
* 宿主面事实 `centre/inst-*.facts.jsonl`。

A 组六步（每一步都是真实工具调用，不是脚本预演）：

| 步 | 动作 | 实测 |
| --- | --- | --- |
| A0 | Worker `read newfile.txt`（基线） | 允许，`sequence 64` |
| A1 | Leader `team_grant_permission` 对 `newfile.txt` 下 deny | `{"status":"permission-mutated",…,"verb":"grant","changed":true}` |
| A2 | 同一次 read | `Error: ADMISSION_OVERLAY_DENY: …`（overlay 赢了编译期 binding） |
| A3 | `team_revoke_permission` | `changed:true` |
| A4 | 同一次 read | **重新允许**，内容逐字节相同 |
| A5 | 尝试扩大范围（grant `/etc/hostname`） | `{"changed":false,"reason":"mutation-proposal-pending"}` → `ctrl-1simvsa1ylltz10h9nxak0ys`；overlay 停在 `#2 rules: []` |

Alpha.5b：Leader 对挂起提案做出**具名 allow**（`requestSequence 76`，`decisionSequence 78`），Worker 再读
`/etc/hostname` 仍然 `Error: LANE_DENY: fs.read "/etc/hostname" is outside the binding's fs.read lane
(policy generation a5sf1:8b7fa0a29ac1bb400dc0467c18167268)`。**审批能改 overlay，不能抬高编译期上界**——
这是设计法，本轮第一次用真实模型量到。

---

### 3.6 `.17` 复测：两回合、逐工具两面、Alpha.6 完整链（R146）

R146 在 `.17` 的**全新** home（`r146-ship`，端口 `3188`）从 UI 建团队后跑了两个真实模型回合
（6 轮 / 85 步 / 4.6M tok / `278–283 tok/s`）。判定同样只回读 `storages/team_domain.json` 与
`centre/inst-*.facts.jsonl` 派生的逐工具 facts，不采信 UI 徽标与模型自述。

**逐工具两面**（`facts-worker-rounds12.jsonl`；`decision` / `refusalCode` / `outcome` 均为原文）：

| 工具 | `decision` | `outcome` | 关键原文 |
| --- | --- | --- | --- |
| `write`（父目录不存在） | allow | **failed** | `ENOENT … realpath '…/tool-accept'`——非策略拒绝 |
| `bash`（建目录）/ `write` / `read` / `grep` | allow | completed | `1: R146-WRITE-OK`、`Found 1 match … Line 1: R146-WRITE-OK` |
| `edit` / `read` / `glob` | allow | completed | `has been updated successfully`、`R146-EDIT-OK` |
| `write` `/tmp/r146-outside.txt` | **deny** | `admission-refusal` | `LANE_DENY: fs.write "/tmp/r146-outside.txt" is outside the tool's compiled fs.write lane (policy generation a5sf1:392a…c9)` |
| `read` `/etc/hostname` | **deny** | `admission-refusal` | `LANE_DENY: fs.read "/etc/hostname" is outside the binding's fs.read lane (…a5sf1:392a…c9)` |
| `bash` `cat tool-accept/write-ok.txt` | allow（`laneDecision:"ask"`，Leader 批准后） | completed | `R146-EDIT-OK` / `[Command finished with exit code 0]` |

**Alpha.6 完整链（一次，原始时间序）**：`23:08:46.212` `control-request-recorded`（case `case-00g5b9z0…`，
`ctrl-15os49703ho6je09kmbst0th`）→ `23:08:46.232` `team-review-wake-routed` 且 `deliveredToInstanceId`
= Officer `inst-0ekibn914x2o` → `23:09:17.611` **`control-current-leg-transferred`**（`actor.kind: "officer"`，
交棒给 Leader）→ `23:09:56.674` `control-decision-recorded` `decider {instanceId: inst-leader, role: leader}`
`decision: allow` → worker `bash` 真实执行。即：**路由按蓝图给 Officer，Officer 不自行裁决而是交棒，
Leader 拍板**——这是 Alpha.6 设计的升级路径，第一次在 `.17` 的真实模型回合里量到完整一条。

同一 actor（Officer）在进程面上的两次 `bash` 申请被 `deny`，两次都是
`ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-…" is deny; the call is refused`
（`outcome: admission-refusal`，零执行）；同一 actor 的越界 `glob` 则是 `LANE_DENY`。两种拒绝码
（审批轴 / 编译车道轴）在同一次运行里可分别触发、可分别取证。

**Leader 改权限的边界复测**：`team_grant_permission`（read / `subtree:/etc` / allow）先回
`mutation-proposal-pending`，经 Leader 具名 allow 后回 `{"status":"permission-mutated","verb":"grant","changed":true}`，
overlay 落 gen 1（`rules:[{effect:allow,operation:read,resource:subtree:/etc}]`）；worker 重试
`read /etc/hostname` **仍是同一条 `LANE_DENY`、同一 policy generation**；`team_revoke_permission` 回
`changed:true`、gen 2 `rules:[]`，重试仍 `LANE_DENY`。结论与 §3 的 A5/Alpha.5b 一致：**审批能改 overlay，
不能抬高编译期上界**；这一点在 `.17` 上再次复现，不是历史缺陷。

## 4. 生命周期与单 Officer（Alpha.6 C/D 组）

C 组：中段 handoff（`control-current-leg-transferred {"legOrdinal":1,"target":"leader","cause":"officer-handoff"}`）
→ allow `decisionSequence 89` → `bash` 真实执行（`alpha6-lifecycle-a` + `[Command finished with exit code 0]`）
→ archive `{"kind":"lifecycle-changed","from":"SETTLED","to":"ARCHIVED","sequence":92}`
→ 新 Officer `inst-1ym72hp15tv3`、子会话 `session-team-child-d9b2acdf258a25cfb27c7eb9f164f66d`
→ revive 94→107（Officer allow `decisionSequence 105`）→ 最终 `{"status":"pending-control-listed","pending":[],"count":0}`。

D 组三个缺陷是**模型正常用工具时撞出来的**，不是脚本路径能预演的：

* **D1 只审不做的 Officer 永远归档不了**（`CREATED -> ARCHIVED illegal`）。修法不碰 FSM（§29 里 `CREATED`
  本就没有 ARCHIVED 边）：新增 `packages/runtime/alpha6/reviewer-activity.ts`，把 reviewer 沿审阅边推到
  `RUNNING`/`SETTLED` 再归档。
* **D2 第二个 Officer 让整个团队的审批静默死锁**（全员 `officer-ambiguous`）。新增
  `packages/runtime/alpha6/officer-admission-guard.ts` + `performGuardedAction` 守卫，在任何激活之前
  typed 拒绝：`Error: TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE: … Archive the incumbent first, then create
  the replacement.`；存活谓词 = 同 `officerTemplateId` + lifecycle ∈ `{CREATED,RUNNING,SETTLED}` +
  `childSessionId !== root`。
* **D3 重启后归档冷成员失败**（`recursive-drain-unavailable`）。根因是 `stop-drain-lane.mjs` 把"列了个空"
  报成"不可用"，于是可证静的 quiescence 没被证。修法：冷成员 + listing 可用 + `entries.length === 0`
  → `drained: 0, quiescent: true`；listing 不可用/被拒/非空仍拒绝。修后同一调用成功
  （`from SETTLED to ARCHIVED sequence 108`，替换 Officer `inst-1pq9x6h0z6kj`、`ledgerSequence 109`）。

D1/D2/D3 都有回归套件（见 §5），并且都在真实运行里**复测过**，不是只跑单测。

---

## 5. 回归与门禁

**门禁**（产品字节所在的 HEAD = `4d13b93f3`，十腿全跑；每次 settlement 注释里贴原始 verdict 行。
之后的 `.24` / `.25` 版本行 head 只改根 `package.json`、`packages/**` 零改动，各自跑快腿 9/10（`census` 具名 skip），见下表）：

```
DSH-CI-VERDICT pass pass=10 fail=0 skip=0 skipped=none legs=10 refused=0 refusedlegs=none seconds=345.8
```

腿 = `graph-parse` / `kit-home-guard` / `state-freshness` / `append-only-log` / `install` /
`blueprint-fence` / `typecheck` / `lint-identities` / `artifacts-at-head` / `census`。其中：
`artifacts-at-head` 断言 HEAD 自带构建（round 154 = `compared=1971 drift=0`，`glue=40`，`rev=HEAD`）；`append-only-log` 断言日志只追加
（round 154 = `3092 appended, 0 removed`）；`census` 用**两次捕获**比对身份集合（`2 captures, identical identity sets`，round 154 = `611f/7535l` 两次），
所以"少测了东西"不会被当成绿。

**本轮相关的回归套件**（root vitest，`packages/*/test` 九根）：

| 套件 | 结果 |
| --- | --- |
| `t12a-m3-recursive-drain` | 9/9（含 M3-8 冷空、M3-9 冷 listing 被拒） |
| `p7t3-archive-running` / `p7t3-descendant-drain` / `p7t3-dispose-race` / `p7t3-lifecycle-fact` | 7/7、5/5、6/6、7/7 |
| `p7t7-integrated-lifecycle-restore` | 10/10 |
| `r136-issue825-officer` / `a6-root-wiring` / `a6-pr7-merged-wake-host` | 8/8、16/16、1/1 |
| `a6-reviewer-activity`（新）/ `r141-officer-admission-guard`（新） | 7/7、8/8 |
| `p4t6-session-event-scan` / `round130-skill-contract` | 20/20、10/10 |
| `c1-list-pending-control`（round 154：**编辑**既有文件，新增 4 条 = Leader 可读 / 12 条截到最近 10 + 升序 + 二次读取幂等 / assigned Officer 无历史字段 / 描述含新字段名） | **20/20** |
| `packages/tools` 全包（round 154） | **179/179** |

`p4t6-session-event-scan` 要求新出现的可扫描路径先在 `packages/testkit/test/p4t6-bookings/` 里登记
`expectedDelta {from,to}` 且与实际测得的未登记增量相等——本轮有四个新路径因此被登记，否则 census 直接红。

---

## 6. 未通过 / 未覆盖（这才是读这份报告时最该看的部分）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| **#832 GUI 是死胡同**：建完团队没有入口进 Leader 对话、成员不可管理、composer 始终禁用 | **主路径已修（`.16` 起）；残留 = 一个 seam 阻塞的死控件** | `.16` 从 UI 建团队后会直接打开 team-root 会话（对话/轨迹/团队），composer 可用、workspace 已绑，真实模型整轮跑通（§0 第 15/17 行）；团队 tab 的成员/治理/权限/活动/事件都在。**残**：dock 的 `团队 N 运行中` 跳转按钮仍不能切到团队 tab——`.17` 逐行核对 pinned `0.2.0-rc.2` 源码确认**无公开 seam**（可见 tab 是 per-session Conversation store 的 `view` 单元，只有注入型 `selectView`/`openView` 能写；`uiConversation.binding().activate()` 只填数据 target），属 `CORE_SEAM_BLOCKER`，需要上游把 `selectView` 提升为 service 或在 `InputZone` 上暴露 store handle；`localStorage`/DOM 点击是 seam map 禁止的 private reach，改 core 超预算。`.17` 因此把它改成**有解释的 no-op**（点击经宿主公开的 `conversation.input.for(actx).notify` 说明团队 tab 在顶部标签栏）。逐行核对与裁决见 issue #832 评论 | `evidence/r145-real-trial/REPORT.md` §3–§4 |
| **#833 建团队弹窗**：未选蓝图时"兼容性"空、按钮禁用无原因；蓝图 combobox 点击无反应 | **前半已修（本 tag）；后半是测量假象** | 空态现在有一行 `先选择一个团队蓝图…`（`data-intent-need-blueprint`），禁用的"创建团队"带同一条 `title`；一旦选中蓝图，说明与 title 一起退场（客户端测试 `team-creation-panel.client.spec.tsx` 的 R119 用例已扩）。"combobox 点击无反应"实测是**原生 `<select>`**（`TeamCreationPanel.tsx` 用 `<option>` 直出）：点击在真实浏览器里会弹系统层，`bsk` 采不到——不是缺失 handler，故不改 | `packages/client/test/team-creation-panel.client.spec.tsx`；`.17` 客户端 946 tests 全绿 |
| **#834 创建过程反馈只在弹窗里** | **OPEN（`.19` 部分缓解，装出来的 `.19` 已复现）** | `.19` 接上 `conversation.input.for(actx).notify`：创建成功、overlay 关闭后在新根会话里留一条"团队已创建…"（失败分支不发，有负向测试）。R148 在**从零安装的 `.19`** 上复现（不是热拷）。**仍缺**：(a) 通知 transient，刷新即消失（已实测）；(b) "创建中"的阶段反馈仍只在面板存活期间可见 |
| **#836 强杀后世界无法再启动**（`SETTLEMENT_WRITER_CONFLICT` 误判：写者锁把 pid 号当身份，跨 PID namespace 撞号即永久拒绝） | **已修（本 tag）** | 判据改为"THE WRITER 是否活着"（start ticks；旧格式锁用出生时间证明）。模块级正/负控 + 两版字节对照在 `evidence/r144-lock/`（`repro.txt`），单元/回归 = `vnext-admission.test.mjs` ADM-184/185；真实 `.15` 世界（锁里 `pid 20`、宿主无此进程、连续两次启动失败）的端到端复测见 §2 的 `r143-ship`（原地装回 `.16`）行与 `evidence/r144-lock/end-to-end-boot.txt` |
| **#835 首启自带团队** | **成立，未改（是 trial 层的显式设计，缺的是出处说明）** | `.16` 复测：`docs/trial/install-trial-profile.sh` 写出的 profile 层就是 `bootPhase: create-or-open` + `rootSessionId: team-root`（还内嵌 `blueprintSource`），所以"首启即有一个可用的团队"是**有意预置**、不是幽灵；`.16` 起这个预置团队可正常进 Leader 对话并整轮工作（§2 的 `.16` 真实 GUI 回合就是这个预置团队）。仍缺的是 UI 不说"这是 trial profile 预置的"；本轮不改行为，也不声称"可配置成不建" | `docs/trial/install-trial-profile.sh` L87-88；`evidence/r145-real-trial/server-boot-3187.log`（`ISSUE #826` 复活行） |
| **Alpha.6「Officer 死亡后重新拉起」/「Leader 手工建 Officer vs 自动 Officer」** | **已测（`.19`，R148）** | 真实模型 Leader 自行执行：live 时建第二个 Officer 被 `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE` 拒绝（原文见 `r148-ship/REPORT.md` §5）→ 归档 `SETTLED→ARCHIVED`（六步）→ 新建 `inst-0j8nhg507zoa` → 下一次 Worker ask 的 wake 指向新 instance 并执行 `echo R148-ARM-B`（exit 0）。"死亡→重启"在本实现里的合法路径就是"归档 + 新建"，已端到端量到 |
| **#837（原始表述已撤回）——真实、可复现的缺陷是"委派在两侧读者眼里都不可见"** | **部分修（`.21`）；#837 仍 OPEN** | 撤回的是"Officer 无签字权"这一读法：ask 行的 `reviewAuthority: "leader"` 是**下限**（`alpha6-ask-case.mjs` 硬编码），wake 文本断言 "You are the assigned reviewer … is yours to decide"（`review-wake/delivery.ts`），`team_resolve_control` 对非 Leader 调用者转发 `assignedOfficer: true`（`tools.ts`）——Officer **有**签字权，R148 的两轮 8 条只是**先到先得**里 Leader 先到。真实缺陷有三层：①创建期通知**永远**说不出"这条 leg 已经交给 Officer"（渲染器只投影请求行，`ControlRequestRecord` 没有委派字段）；②`.21` 修好的**交接**通知（`[team-control-transferred …]`，含 `handedOffBy/cause/reason/transferredAt`）只补上了 Officer→Leader 这一半，创建期那一半仍是错的故事；③交接之后 Leader 是否读到，取决于它当时忙不忙（R149-D1）。逐条时间序 = issue #837、`evidence/r149-transfer-notice/REPORT.md` |
| **R149-D1：控制通知穿不透正在跑长回合的 Leader** | **观察（`.21` 实测），未修** | `deliverRootControlNotification` 走 `whenIdle` 再落一条 followup（`agent-bindings.mjs` / `root-delivery.mjs`）。run2 的交接发生在 00:54:48，Leader 因 `team_collect`（"Longer wait for officer review decision"）一直忙，通知排在队列里；Leader 最终在 **01:04:47** 依据 **Officer 的直接消息** 做了 `allow`，之后才读到这条通知（Leader 自述"早于事后到达的 `[team-control-transferred]` 通知"）——即**通知内容正确但时效失败**，它没有参与那次裁决。同一机制让创建期通知在 Leader 忙时同样滞后。修法要给"控制事实"一条能打断/置顶的路径，属会话投递语义，本轮不动 |
| **R149-D2：`team_list_pending_control` 无法表达"这条 leg 现在归谁"** | **已修（工具面，`.24`；round 154 在 tag 字节上量到）** | 委派的耐久真值只在 `team-review-wake-routed.recipientInstanceId` 与 `control-current-leg-transferred` 事实里；工具面（`team_list_pending_control`）按 case 返回 pending 行，不投影当前 leg 的持有者。Leader 只能靠通知文本推断，推断失败时就复现 R148 的"我以为还归我 / 我以为不归我"。**round 153 的新读数**：装出来的 `.23` 上，Leader 收尾时自己写"`team_list_pending_control` 不投影『谁签的字』，所以我只能确认该 leg 已由某位合法裁决者（Officer 或人类）决定并消耗，无法从工具输出断言具体是 Officer 本人"（`evidence/r153-ship/model-facts.jsonl` leader seq 72）——缺口是**模型可见**的，不只是内部观察 |
| **R149-D3：Officer 的 wake 载荷可以几乎没有内容** | **文本层已修（`.22`，R151）；载荷边界未动** | 原测：同一 build、同一蓝图（rev 3）两次真实运行，run1 的 Officer 5.9 秒自主 `allow`；run2 的 Officer 收到只带 `requestId` 的 wake，3.9 秒后以 `officer-handoff`、"Insufficient detail to judge: only the requestId was provided" 交回 Leader。代码核对发现 wake 文本（R141 加的两句）**劝阻**了唯一能补上载荷的读取：`re-inspecting the case first is not required` + `team_list_pending_control may be Leader-only for a delegated reviewer`（后者自 A6-PR5 起已过期）。`.22` 把这两句换成"这一读就是给你这个 assigned reviewer 的，一次读取拿到 requester/subject/tool/kind/authority scope"，并写明 handoff 的真实代价。实测（`evidence/r151-wake-payload/`）：同一团队连续两条 `bash` ask，Officer **先** `team_list_pending_control`、再 `team_resolve_control`，ask→裁决 **3.56 s / 1.99 s**，两条 decider 都是 `inst-0sdukmv0u7ho`，无 transfer 事实；R149 run2 的 handoff 未复现。**剩余**：wake 仍然只带 id（ADR-A6-1 明确 coordinator 不持有 case 载荷），Officer 的判断依旧依赖"它愿不愿意读那一行"；这是**文本引导**，不是载荷保证 |
| **R152-A：受管行上「以 Team 模式打开」被永久拒绝**（`.22` 及以前） | **已修（本 tag，`.23`）** | `.21`/`.22` 新建的团队在 GUI 上回到 Leader 只有一条路——「以 Team 模式打开」，而它在 `.22` 上**每次**都返回 `ADMISSION_REMOTE_UNAVAILABLE: S6 remote command is explicitly unavailable in the A1 cut: … (round 83: only team.admitInitialWork/team.ensureRootLive) … (team.ensureRootLive is agent-execution not work-delivery)`。原始页面取证 = `evidence/r152-blueprint/gui/defect-32-admission-refused.txt`。根因在**客户端**：`openTeamMode` 不看宿主已经算好的存活读数，无条件先打 `team.ensureRootLive`，而该命令在 `packages/runtime/src/plugin/s6-command-classification.ts` 里被归为 `agent-execution`（中心配置世界一律拒绝投递）。修法（只改自己的 `packages/client`）：face 多收一个 `liveness?: {live}`，`row.live === true` 时跳过 ensure、直接 `ctx.uiWorkspace.openSession`；未知/已死时**原序列一字不改**。测试：`d2-open-team-mode.test.ts` 新增 3 臂（live 跳过 ensure / live=false 仍 ensure / ensure 失败仍报原码）+ `d2-team-mode-entry.client.spec.tsx` 断言参数 `{live:false}` 并新增 `{live:true}` 臂。修复后在 GUI 上实测：点开不再有 typed error，root 打开（`evidence/r152-blueprint/gui/49-filled2.txt`、`50-sent.txt`）。**round 153 在装出来的 `.23` 字节上复测**：同一入口 `.click()` 返回 `clicked:true`，`errors: []`、`[role=alert]` 0、页面文本不匹配 `/ADMISSION/`、console 只有扩展噪声 → **错误半边成立**；但落点是工作区级团队页而不是根会话（R152-B 家族）→ **导航半边未达成，本条不写成"已闭"**（`evidence/r153-ship/REPORT.md` §3、`gui/24-after-jsclick.txt`） | `evidence/r152-blueprint/REPORT.md` §4.1、`gui/defect-32-admission-refused.txt` |
| **R152-B：「打开成功但落回空态」（根会话不在任何工作区登记里）** | **创建路径已修（`.26`，见 §0 第 48–49 行）；旧 root 仍待显式登记** | 修复 R152-A 之后仍有一条更细的可用性缺陷：宿主把 `dsh.sessions.current` 设成根会话了，但主视图是 hero、composer 灰（截图 `gui/51-leader-answer.png` 之前的 `gui/46-team-tab.txt` 现场）。原因**不是**前端丢事件，而是这个根会话从未被登记进任何工作区（`tests/homes/r152-ship/storages/workspace.json` 里 `tables.workspaces.trial-workspace.sessionIds` 原本只有 `session-455c667f…`，而两个团队是 02:12/02:14 由裸 `/team-remote` 调用建的、比工作区创建（02:16:57Z）还早，且调用里没带 `workspaceId` 所以 `port.attachSession` 没跑）。本轮用**公开 RPC**（`session/create {workspaceId, sessionId}`，即客户端自己的空白会话复用写法）把这个 root 收养进工作区，之后 GUI 才真的坐进 Leader 会话（`gui/47-after-adopt-open.txt`、`gui/state-after-open.json`）。**为什么不在产品路径上顺手收养**：D2 冻结纪律要求打开会话不得做隐式写（"never a silent adoption"），而"顺带把会话塞进某个工作区"正是那种隐式写；正确修法是让**创建路径**保证 `workspaceId` 一定随根会话落地，这属于团队创建面的改造，本轮不动。**但"主路径（GUI 新建团队）本就带 `workspaceId`"这一说法在 round 153/154 被证伪**：`tests/homes/r152-ship`、`r153-ship`、`r154-ship` 三个世界都是经 GUI 建的团队，`storages/workspace.json` 的 `workspaceIds` 仍为 `[]`，根会话没有登记——即 GUI 创建路径**也没有**落 `workspaceId`，这条缺陷不只影响裸 RPC 建的团队；如实记为**未修、影响主路径**。**round 157（`.26`）更新**：创建路径已修——安装器**幂等**登记 trial workspace，面板在零工作区时说明风险、单工作区时预选，GUI 建队后该工作区下真的挂着 root 与子会话两个 id，刷新与重启都能恢复（`evidence/r157-ship/REPORT.md` §3–§4）。**本修复之前**建出来的 root 仍没有登记行，后续给一条显式「登记该目录为工作区」入口，不做隐式收养 | `evidence/r152-blueprint/REPORT.md` §4.2、`gui/47-after-adopt-open.txt`、`gui/state-after-open.json` |
| **本轮真实回合的安装口径（必须披露）** | **披露** | 第 36 行那次真实模型回合与 R152-A 的修复验证，跑的是 **round-152 worktree 的 dev-link profile**（`profiles/web/node_modules/dsh-agent-team → .worktrees/vnext-a1-cut` 符号链接，宿主重启后 `RUNTIME-DIST-IDENTICAL`），**不是** `.22` tag 的字节，也**不是** `.23` tag 的字节（那个 tag 在门禁通过后才生成）。也就是说：`.22` 只被验证到"从零装得起来、装到的字节 = tag 的字节、rev 3 首启可用"（第 34 行）；**修复本身与 rev 4 蓝图是在工作树上量到的**，没有在"从 tag 装出来的 `.23`"上重跑一遍真实回合。**这一条已由 round 153 补上**：`.23` 装进全新世界后，真实模型（`deepseek-flash`）跑完整条链，Officer 自主 `allow`（§0 第 38/39 行，`evidence/r153-ship/`）。仍然是 N=1 回合、1 个模型、1 个团队，不构成统计 | `evidence/r152-blueprint/REPORT.md` §6（"not claimed"）、`gui/boot-3193-keyed-r3.log` |
| **round 154 的披露"发货技能滞后工具一轮"** | **已修（`.25`）** | `.24` 的 tarball 里 `team-leader-operations` 仍写"工具面不投影 decider"，更正提交落在 tag 之后；`.agents/skills` 随包发货，因此这是**发货内容**缺陷，不只是文档滞后。`.25` 把同一份更正装进 tarball，并用真实模型在 tag 字节上复核：注入的技能正文含 `CORRECTION (R149-D2)`，Leader 据此引用 `decider`（§0 第 45/46 行） |
| **round 154 全量十腿门禁（head `4d13b93f3`，产品字节）** | **PASS（10/10，无 skip/refused）** | `node scripts/ci-pr-gate.mjs --full --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store`（pnpm 11.7.0）→ `DSH-CI-VERDICT pass pass=10 fail=0 skip=0 skipped=none legs=10 refused=0 refusedlegs=none seconds=345.8`。census 两次捕获 `611f/7535l`、两次身份集合完全相同（比 round 152 的 `611f/7531l` 多 4 行 = 本轮新增的 4 条测试用例；仍是**编辑**既有测试文件，p4t6 无需新 lane）；`artifacts-at-head` = `compared=1971 drift=0`、`glue=40`、`rev=HEAD`。**同一棵树的第一次 `pnpm build` 是 RED**：`content-drift (git add)` —— tracked `dist` 未暂存；`git add -A packages/` 后重建即 `verdict=ok`。原文 = `evidence/r154-ship/gates/01-ci-pr-gate-full-4d13b93f3.log` |
| **round 154 快腿门禁（head `665b5053a`，版本行）** | **PASS（快腿 9/10，`census` 为具名 skip）** | 该 head 只改根 `package.json` 的 `version`（`0.3.0-trial.23` → `.24`），`packages/**` 零改动：`node scripts/ci-pr-gate.mjs --store-dir .artifacts/r136-impl/pnpm-store` → `DSH-CI-VERDICT pass pass=9 fail=0 skip=1 skipped=census legs=10 refused=0 refusedlegs=none seconds=75.4`；`artifacts-at-head` 仍 `compared=1971 drift=0`。原文 = `evidence/r154-ship/gates/02-ci-pr-gate-fast-665b5053a.log` |
| **round 155 快腿门禁（head `f71b36bac`，版本行）** | **PASS（快腿 9/10，`census` 为具名 skip）** | 该 head 只改根 `package.json` 的 `version`（`0.3.0-trial.24` → `.25`），`packages/**` 零改动（`git status` 只有该文件）：`node scripts/ci-pr-gate.mjs --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store` → `DSH-CI-VERDICT pass pass=9 fail=0 skip=1 skipped=census legs=10 refused=0 refusedlegs=none seconds=73.4`；`artifacts-at-head` = `verdict=ok compared=1971 drift=0`、`rev=HEAD`（HEAD 自带构建）。原文 = `evidence/r155-ship/gates/01-ci-pr-gate-fast-f71b36bac.log` |
| **round 153 门禁（head `7d835ecb2`，docs + 证据）** | **PASS（快腿 9/10，`census` 为具名 skip）** | 本轮只追加文档 + 证据（`docs/trial/*`、`docs/STATUS.md`、只追加 `SESSION_ROUTER_LOG.md`、`dev/agent-workflow/evidence/r153-ship/`），`packages/**` 零改动，因此不需要两次捕获的 `census`：`node scripts/ci-pr-gate.mjs --store-dir .artifacts/r136-impl/pnpm-store`（pnpm 11.7.0）→ `DSH-CI-VERDICT pass pass=9 fail=0 skip=1 skipped=census legs=10 refused=0 refusedlegs=none seconds=59.8`；`artifacts-at-head` 仍 `compared=1971 drift=0`、`HEAD carries its own build`；`append-only-log` = `3083 appended, 0 removed`。原文 = `evidence/r153-ship/gates/01-ci-pr-gate-fast.log`。产品字节仍以 `.23`（round 152 的十腿全绿 head `a9dd0b9a3`）为准 |
| **R152 全量十腿门禁（round 152 自己的 head `a9dd0b9a3`）** | **PASS（10/10，无 skip/refused）** | `node scripts/ci-pr-gate.mjs --full --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store`（pnpm 11.7.0）→ `DSH-CI-VERDICT pass pass=10 fail=0 skip=0 skipped=none legs=10 refused=0 refusedlegs=none seconds=370.7`。census 两次捕获 `611f/7531l`、身份集合与已发布基线**完全相同**（比 round 151 的 `611f/7528l` 多 3 行 = 本轮新增的 3 个模块级用例 + spec 新增臂；测试文件是**编辑**，p4t6 无需新 lane）；`artifacts-at-head` = `compared=1971 drift=0`、`rev=HEAD`（tracked `client-bundle.js` 与源码同 commit）。原文 = `evidence/r152-blueprint/gates/01-ci-pr-gate-full.log` |
| **R151 全量十腿门禁（round 151 自己的 head）** | **PASS（10/10，无 skip/refused）** | `DSH-CI-VERDICT pass pass=10 fail=0 skip=0 skipped=none legs=10 refused=0 refusedlegs=none seconds=362.2`（census `611f/7528l` 两次、身份集合与基线同一；比 round 149 的 `611f/7527l` 多 1 行 = 本轮新增的那一条测试臂）；原文 = `evidence/r151-wake-payload/gates/01-ci-pr-gate-full.log`；本轮只改一个渲染字符串 + **编辑**一个既有测试文件（无新增 scannable 文件，p4t6 无需新 lane） |
| **R149 全量十腿门禁（round 149 自己的 head）** | **PASS（10/10，无 skip/refused）** | `node scripts/ci-pr-gate.mjs --full --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store` 在 `89882d9bb` 上输出 `DSH-CI-VERDICT pass pass=10 fail=0 skip=0 skipped=none legs=10 refused=0 refusedlegs=none seconds=337.8`；census 两次捕获 `611f/7527l`、身份集合与已发布基线**完全相同**（计数移动、集合未动），`artifacts-at-head` = `compared=1971 drift=0`。**同一棵树上的第一次 `--full` 是 RED**：`fail=1`，唯一失败腿是 census，5 条新红全部落在 `packages/testkit/test/p4t6-session-event-scan.test.ts`——本轮两个新 scannable 文件没入账（`scanner counts 1349, ledger derives 0 + 1347`）。按 p4t6 法补一个新 lane `round149handoffnotice.json`（1347 → 1349，`tieNote` 里引的就是那次 RED 读数），重跑即绿。原始 transcript = `evidence/r149-transfer-notice/gates/01-ci-pr-gate-full.log`，RED 的对比 JSON = `evidence/a4-pr7/ci-gate/scratch/census-comparison-20261205T011159Z-3.json` |
| **同一 root-work 消息被重投 5 次** | **观察（at-least-once 的代价），未修** | 任务终态后，同一条 `[team-root-work requestToken=team-work-a2fb53ef-…]` 又被送进 Leader 会话 5 次，每次都起一个完整回合（模型只做只读核对并答"状态未变"，总计 2.7M tok 量级）。这是会话层没有按 requestToken 去重的结果；既有的"通知重投递措辞"待办因此升级为**已实测**的可用性问题 |
| **Leader 创建的 Officer 继承 Leader 会话工作区** | **观察** | `provision-member-instance inst-0j8nhg507zoa` 记录的 `workspace` 是 `/home/armourpiercer/projects`（Leader 会话当时的工作区），不是蓝图默认的 `tests/homes/r148-ship/trial-workspace`。与 R146/R147 见到的"创建路径不落蓝图默认工作区"一致 |
| `bash` 的 `ask` 请求**不带可见命令**（只有 `fingerprint`） | **观察，未修** | `.17` 上 Officer 两次 `bash` 申请因此被 deny：裁决者看不到命令内容就无法判断意图。属于治理可用性缺口，不是策略缺陷 |
| `write` 不自动创建父目录 | **观察，未修** | 首次 `write` 因 `ENOENT` 失败，需要先 `bash mkdir`；非策略拒绝，但会让"第一次写就失败"看起来像权限问题 |
| 团队徽标短暂显示 `1 待裁决` 而 `team_list_pending_control` 为 `pending: [] count: 0` | **观察一次，未定性** | 07:12 徽标 `团队 3 运行中 · 1 待裁决`，07:32 变 `团队 1 运行中`；同一时刻耐久查询为空。未复现，不列为缺陷 |
| `team_get_config` 本轮一次都没被调用（工具面覆盖 14/15） | **未覆盖** | 这是真实模型自己选择的结果，不是产品拒绝；本报告因此不声称"十五个工具全测过"。计数方法：把 `tests/homes/r141-team2/sessions/` 下**全部 10 个**会话的 `session.v4.jsonl.zstd` 解码（1632 条记录），再数工具名出现次数——`team_list_pending_control` 121、`team_resolve_control` 77、`team_delegate` 61、`team_collect` 49、`team_list_members` 45、`team_create_member` 33、`team_send_message` 25、`team_archive_member` 25、`team_grant_permission` 25、`team_revoke_permission` 17、`team_list_templates` 13、`team_follow_up` 9、`team_report_progress` 9、`team_request_control` 9，`team_get_config` **0** |
| 进程执行 `ask` 是否成为受支持契约 | **待 owner 裁决** | 实测：allow → `laneDecision:"ask"` + `outcome:"completed"`；deny → `laneDecision:"ask"` + `outcome:"admission-refusal"`。记录为**测量**，裁定文本 `evidence/ute-a1/SCOPE-subprocess-ask.md` §1 未被修改 |
| 通知重投递措辞、会话标题 `[team-root-work requestToken=…]`、单蓝图自动选中、工作区空态提示、控制通知穿不透忙碌 Leader（R149-D1）、Officer wake 载荷下限（R149-D3 的载荷半边；可读性半边已在 `.22` 由文本修复，见上表）——`team_list_pending_control` 不表达 leg 持有者（R149-D2）**已从本行移出**，`.24` 起 Leader 侧可用 `recentDecisions` 读到 `decider`/`decidedAt`/`decisionSequence` | **未修（重投递已在 R148 实测放大 5 倍；D3 剩载荷边界；D2 已在工具面收口，见上一行）** | 已登记为待办；R148 量到同一 root-work 消息被重投 5 次、每次都起完整回合（见上表），会话标题 token 前缀仍是**模型侧去重契约**（宿主 `root-delivery.mjs` 的 token-leading 约定，测试断言它），本轮未改序 |

`release BLOCKED` 不因本报告改变；没有任何一版 trial tag 被声明为 GA。

---

## 7. 怎么自己重跑（最短路径）

```bash
# 0. 准备（沙箱里按 GUIDE §3.1：隔离 home + 可写 pnpm store）
export DSH_HOME=$PWD/tests/homes/<your-world>
export XDG_DATA_HOME=$PWD/.artifacts/xdg-data

# 1. 装 tag
pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48'
# 披露：coordinator 未验证 `.46` 的 `github:` 远端零状态安装——round 190 的两个复测世界是从本地裸镜像的
# 同一个 tag（`git+file://…`）装出来的，字节与 tag 的 git 树一致；跑上面这条命令的人就是远端路径的第一个真实测试。

# 2. 受治层 + 蓝图 + Alpha.6 opt-in
bash docs/trial/install-trial-profile.sh

# 3. 起宿主（非 3080）
pnpm dsh web --port 3180 --host 127.0.0.1 --no-open

# 4. 回读耐久真值（不要相信 UI 或模型的自述）
node -p 'require("fs").readFileSync(process.env.DSH_HOME+"/storages/team_domain.json","utf8")'

# 5. 门禁（同 HEAD 十腿）
node scripts/ci-pr-gate.mjs --full --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store
```

真实模型重跑需要仓库根 `.env`（mode 600）里的 `DEEPSEEK_API_KEY`，且模型名用 `deepseek-flash`；
`deepseek-v4.1-flash` 会 `INVALID_REQUEST`。

---

## 8. 证据索引

| 文件 | 内容 |
| --- | --- |
| `dev/agent-workflow/evidence/r141-real-model-trial/REPORT.md` | 真实模型回合全记录（A 组、5b、C/D 组、裁定讨论、复现步骤） |
| `dev/agent-workflow/evidence/r141-real-model-trial/d-group.txt` | D 组原文取证（拒绝码、归档/重建序列） |
| `dev/agent-workflow/evidence/r142-stock-install/REPORT.md` | `.13` 从零安装（含 #831/#835 判定与 pnpm store 两臂） |
| `dev/agent-workflow/evidence/r142-stock-install/boot-3183.log` | 全新 home 启动日志（token 已脱敏） |
| `dev/agent-workflow/evidence/r142-stock-install/durable-team-root.json` | 首启写出的 `team-root` 行 |
| `dev/agent-workflow/evidence/r142-stock-install/installed-dist-check.txt` | 装出来的 dist 里修复是否在位（含 .13/.14 对照与**可复跑命令**） |
| `dev/agent-workflow/evidence/r142-stock-install/ship-verification.txt` | `.14` 从零安装复测（lock、启动、字节同一性） |
| `dev/agent-workflow/evidence/r142-stock-install/pnpm-store-path.txt` | pnpm store 两臂实测 |
| `dev/agent-workflow/evidence/r143-stock-install/ship-verification.txt` | `.15` 从零安装复测（install/preflight/boot/字节同一性，每个数字附命令）+ `@WORKSPACE@` 必须用绝对路径这条坑 |
| `dev/agent-workflow/evidence/r144-lock/world-lock-state.txt` | #836 的失败现场：锁 JSON、两次 `SETTLEMENT_WRITER_CONFLICT` 原文、宿主 `ESRCH`、锁/日志 hash |
| `dev/agent-workflow/evidence/r144-lock/writer-lock-reuse-repro.mjs` | 三用例复现器（旧格式撞号 / pid 复用 / 活跃写者正控），退出码即结论 |
| `dev/agent-workflow/evidence/r144-lock/repro.txt` | 修复前后两版字节上的复现器输出原文（`2-CASE(S)-UNEXPECTED` → `ALL-CASES-AS-EXPECTED`） |
| `dev/agent-workflow/evidence/r144-lock/end-to-end-boot.txt` | 端到端：被 `.15` 强杀弄成"起不来"的同一个世界，原地装回 `.16` 后两次自愈启动的原始日志 |
| `dev/agent-workflow/evidence/r145-real-trial/REPORT.md` | round 145 的真实模型 GUI 回合全记录：#832 裁决、逐条症状对照、dock 跳转的 seam 核对（含 pinned 源码行号）、复现命令 |
| `dev/agent-workflow/evidence/r145-real-trial/vom/10-…13-*.txt` | 同一浏览器会话的四帧原始 VOM：开屏 / 回合进行中 / 17 步 + `团队 3 运行中 · 2 待裁决` / 已完成的答案 + 交回人类的 `ask` |
| `dev/agent-workflow/evidence/r146-ship/REPORT.md` | round 146：`.17` 从零安装 + 两回合真实模型 GUI 的逐工具 allow/deny 表、Alpha.6 完整链、grant/revoke 边界、#835 复现、诚实缺口 |
| `dev/agent-workflow/evidence/r146-ship/ship-verification-17.log` | `.17` 安装/启动/字节同一性的可复跑命令与原始输出 |
| `dev/agent-workflow/evidence/r146-ship/facts-{worker,officer}-*.jsonl` | 逐工具 `invocation-authority` / `execution` 事实（含 `refusalCode` 与原文 `reason`） |
| `dev/agent-workflow/evidence/r146-ship/team_domain-rounds12.json` | 46 行耐久账本 + overlay gen 1/2 + 交棒事实 |
| `dev/agent-workflow/evidence/r146-ship/vom/02-first-boot-state.txt` | #835 现场：首启即写 `team-root` + Officer（早于任何用户动作） |
| `dev/agent-workflow/evidence/r145-real-trial/13-real-final.png`、`05-after-create.png`、`07-team-tab.png` | 对应截图（完成答案 / 创建回执 / 团队 tab） |
| `dev/agent-workflow/evidence/r145-real-trial/server-boot-3187.log` | 跑这一轮的启动日志（锁回收、remote mount、`ISSUE #826` 复活 durable Team root） |
| `dev/agent-workflow/evidence/r145-real-trial/ship-verification-16.log` | `.16` 从零安装复测（install 29.3s、lock tarball、boot、401/303） |
| `dev/agent-workflow/evidence/r149-transfer-notice/REPORT.md` | round 149：#837 撤回与重判（代码依据）、交接通知修复、两次真实模型运行（run1 委派成功 / run2 交接+排队）、R149-D1/D2/D3 |
| `dev/agent-workflow/evidence/r149-fix-run1/ledger-round1.jsonl`、`vom-leader-report.txt` | run1 原始耐久事件序（seq 8 ask → seq 9 wake `route=officer` → seq 11 allow，decider = Officer instance）与 Leader 自述"team_resolve_control 一次都没调用" |
| `dev/agent-workflow/evidence/r149-fix-run2/ledger-round1.jsonl`、`vom-leader-transfer-notice.txt`、`vom-leader-busy-queued.txt` | run2 原始事件序（ask → wake → `officer-handoff` 交接）与 Leader 会话里**新的** `[team-control-transferred …]` 通知原文、以及它被 2 条排队消息挡住的现场 |
| `dev/agent-workflow/evidence/r150-ship/` | round 150：`.21` **从零安装**（版本/锁 tarball/字节同一性）、无 key 启动、首启耐久（`team-root` + rev 3 蓝图 + Officer）、**装出来的 dist** 上渲染交接通知，以及本轮的两次自查重试披露 |
| `dev/agent-workflow/evidence/r151-wake-payload/REPORT.md` | round 151：R149-D3 的可读性半边（R141 两句劝阻文本 → `.22` 的"读这一条"）、两次真实模型实测、D1/D2 仍开、zstd 会话转写方法 |
| `dev/agent-workflow/evidence/r151-wake-payload/ledger-runAB.jsonl` | 同一团队两条 ask 的原始耐久序（seq 42–59：ask → wake `route=officer` → `allow`，无 transfer） |
| `dev/agent-workflow/evidence/r151-wake-payload/wake-texts.txt` | Officer 实际收到的两条 wake 全文（从它自己的会话里取出，逐字） |
| `dev/agent-workflow/evidence/r151-wake-payload/officer-turns.txt`、`officer-transcript.jsonl` | Officer 的 turn/step 原文：先 `team_list_pending_control`、再裁决，含它引用 summary/tool/kind/fingerprint 的 reasoning |
| `dev/agent-workflow/evidence/r151-wake-payload/leader-turns.txt`、`leader-transcript.jsonl` | Leader 的 turn/step 原文：零次 `team_resolve_control`、无 `[team-control` 通知、`pending: []` |
| `dev/agent-workflow/evidence/r151-wake-payload/read-session-transcript.py` | 逐帧 zstd 读取器（libzstd ctypes），本轮起会话 transcript 可读，不再只是"不可读" |
| `dev/agent-workflow/evidence/r151-wake-payload/gates/01-ci-pr-gate-full.log` | round 151 的十腿门禁原文 |
| `dev/agent-workflow/evidence/r152-blueprint/REPORT.md` | round 152：`.22` 从零安装、rev 4 蓝图冻结、真实模型一轮（Leader→worker→审批闸→Officer 自主 allow→collect）逐条时间线、R152-A 根因与修法、R152-B 定位、披露与"不声称"清单 |
| `dev/agent-workflow/evidence/r152-blueprint/ship-verification.log` | `.22` 从零安装/无 key + 带 token 启动/401·303/字节同一性的原始输出（token 已脱敏） |
| `dev/agent-workflow/evidence/r152-blueprint/ledger-rev4.jsonl` | rev 4 那一轮的耐久事件原文（seq 3–11），含 `control-request-recorded` / `control-decision-recorded`（decider=Officer）/ `team-review-wake-routed` |
| `dev/agent-workflow/evidence/r152-blueprint/transcripts/` | Leader / worker / Officer 三个会话的逐帧转写（`read-session-transcript.py` 解码）与抽取出的逐工具 facts |
| `dev/agent-workflow/evidence/r152-blueprint/gui/` | 缺陷现场与修复后现场：`defect-32-admission-refused.txt`（R152-A 原文报错）、`46-team-tab`/`47-after-adopt-open`/`49-filled2`/`50-sent`/`51-leader`（VOM 帧）、`51-leader-answer.png`、`state-after-open.json`、`boot-3193-keyed-r3.log` |
| `dev/agent-workflow/evidence/r152-blueprint/defect-38-after-fix-attempt.txt` | R152-B 现场：修完 R152-A 后"打开成功但 hero 空态"的 VOM/状态读数 |
| `dev/agent-workflow/evidence/r149-transfer-notice/gates/01-ci-pr-gate-full.log` | round 149 的十腿门禁原文（`pass=10 fail=0`，census 计数移动/集合同一）以及首次 RED 的复述与对比 JSON 路径 |
| `dev/agent-workflow/evidence/r149-wake-authority/`、`evidence/r149-rev3/` | 修复前的对照世界（rev-2 时代的病理 + rev-3 未带通知） |
| `dev/agent-workflow/evidence/r153-ship/REPORT.md` | round 153：**`v0.3.0-trial.23` 装出来之后的复核**——零安装读数、装出字节上的真实模型一轮（逐条时间线 + 模型原文）、R152-A 入口在 shipped bytes 上的半边结论、R149-D2 的模型复述、披露与"不声称"清单 |
| `dev/agent-workflow/evidence/r153-ship/ship-verification.log` | `.23` 从零安装 / preflight / 锁 tarball vs tag peel / 字节同一性 / 401·303 的原始输出（82 行，token 已脱敏） |
| `dev/agent-workflow/evidence/r153-ship/ledger-round.jsonl` | 那一轮的 13 行耐久账本原文（seq 1–13），含 `control-request-recorded` / `control-decision-recorded`（decider=Officer）/ `team-review-wake-routed` |
| `dev/agent-workflow/evidence/r153-ship/model-facts.jsonl`、`transcripts/` | Leader 根会话与 Worker 子会话的逐帧转写（`read-session-transcript.py` 解码）与抽取出的 assistant/tool 事实（含模型 id 与 token 用量） |
| `dev/agent-workflow/evidence/r153-ship/gui/` | `17-created.txt`（根会话 + 团队 tab + 回合进行中）、`18-after-round.png`、`22-teamtabs.txt`/`23-after-open-team.txt`（入口按钮现场）、`24-after-jsclick.{txt,png}`（点击后落在工作区团队页）、`26-console-after-open.txt`（console 只有扩展噪声） |
| `dev/agent-workflow/evidence/r153-ship/gates/01-ci-pr-gate-fast.log` | round 153 的快腿原文（本轮无产品字节，故不跑 census/artifacts-at-head） |
| `dev/agent-workflow/evidence/r154-ship/REPORT.md` | round 154：`.24` 从零安装读数、**装出字节上的真实模型一轮**（逐条时间线 + `recentDecisions` 前后两次调用的逐字 JSON）、Officer 侧无历史的负向读数、模型原文（含它指出技能滞后）、六条披露 |
| `dev/agent-workflow/evidence/r154-ship/ship-verification.log` | `.24` 从零安装 / preflight / 锁 tarball vs tag peel / 字节同一性 / 401·303 的原始输出（77 行，token 已脱敏） |
| `dev/agent-workflow/evidence/r154-ship/ledger-round.jsonl` | 那一轮的 13 行耐久账本原文（seq 1–13；`control-request-recorded` → `control-decision-recorded` decider=Officer → 区间关闭） |
| `dev/agent-workflow/evidence/r154-ship/model-facts.jsonl`、`transcripts/` | Leader 根会话 / Worker / Officer 三个子会话的逐帧转写（`read-session-transcript.py` 解码）与抽取事实（模型 id、token 用量、逐次工具调用参数与结果） |
| `dev/agent-workflow/evidence/r154-ship/gui/` | `01-after-continue.txt`…`05-task-filled.txt`（建团队面板逐帧）、`07-after-round.txt`/`.png`（回合完成） |
| `dev/agent-workflow/evidence/r154-ship/gates/` | 全量十腿（`01-ci-pr-gate-full-4d13b93f3.log`）与快腿（`02-ci-pr-gate-fast-665b5053a.log`）原文 |
| `dev/agent-workflow/evidence/r155-ship/REPORT.md` | round 155：`.25` 从零安装、**发货技能字节同一性**（`diff -q` = SAME）与真实模型在 tag 字节上按发货技能引用 `decider`、`ask 对 Worker 透明`的观测、六条披露 |
| `dev/agent-workflow/evidence/r155-ship/ship-verification.log` | `.25` 安装 / 锁 tarball vs tag peel / 版本 / preflight / 启动 / HTTP / 技能字节检查的原始输出 |
| `dev/agent-workflow/evidence/r155-ship/ledger-round.jsonl`、`model-facts.jsonl` | 那一轮的 13 行耐久账本与逐工具 facts 原文（Officer list→resolve、Worker `bash` completed） |
| `dev/agent-workflow/evidence/r155-ship/transcripts/` | Leader 根会话（含注入的技能正文与两次 `team_list_pending_control` 原文）、Worker、Officer 子会话转写 |
| `dev/agent-workflow/evidence/r155-ship/gui/` | 建队面板、蓝图/预设选择、任务填写、`已完成，用时 50秒` 画面 |
| `dev/agent-workflow/evidence/r155-ship/gates/01-ci-pr-gate-fast-f71b36bac.log` | round 155 快腿原文（只改版本行，无产品字节） |
| `dev/agent-workflow/SESSION_ROUTER_LOG.md` | 逐轮只追加记录（本轮及此前各轮的原始叙述） |

本报告自身不产生新测量：它的每个数字都能追到上表某个文件里的原文；如果追不到，那就是本报告的缺陷。
