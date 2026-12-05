# Round 152 — `.22` 从零装起来、rev 4 蓝图、真实模型审批链、以及 GUI 回不到活团队的缺陷

日期：2026-12-05（Asia/Shanghai）。被测产品字节：`v0.3.0-trial.22`（tag peel
`9ceeb50f5561f65ea787761df727fc0daa3c4df9`）+ 本轮工作树（round 152）的客户端修复与新蓝图。
本轮产出的是 **`v0.3.0-trial.23` 的候选**：`.23` = `.22` 的产品字节 + R152 客户端修复（本文件 §4）。
**不合并、不发布、不是 PRODUCT-PROVEN**；`release BLOCKED`、PR #822 仍是 DRAFT。

本文件只写**这一轮量到了什么**。`.22` 及以前的历史见 `docs/trial/TRIAL-REPORT.md`。

---

## 1. `.22` 从零安装（装的是 tag 的字节，不是工作树）

世界 `tests/homes/r152-ship` 从"目录不存在"开始；宿主机上没有任何源 checkout 参与安装：

```
export PATH=$PWD/.artifacts/pnpm-117/bin:$PATH DSH_HOME=$PWD/tests/homes/r152-ship XDG_DATA_HOME=$PWD/.artifacts/xdg-data
rm -rf $DSH_HOME && mkdir -p $DSH_HOME
pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.22'
DSH_HOME=$DSH_HOME bash .artifacts/r152/tag22/docs/trial/install-trial-profile.sh   # 脚本字节取自 tag 的 worktree
```

原始 transcript：`ship-verification.log`（本目录）。

| 量到的 | 值 |
| --- | --- |
| 安装耗时 | `Done in 34.5s using pnpm v11.7.0` |
| 装到的版本 | `0.3.0-trial.22` |
| 锁里的 tarball | `tar.gz/9ceeb50f5561f65ea787761df727fc0daa3c4df9`（两次出现）= `git rev-parse v0.3.0-trial.22^{commit}` |
| 受治层 preflight | `TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs, presets: a5sf-governed-member)`、`checkedRows=41`、`missing=[]` |
| Alpha.6 opt-in | `ALPHA6-OPT-IN: present — Officer review routing is ENABLED`（`alpha6ReviewRouting = true`） |
| 字节一致性 | `RUNTIME-DIST-IDENTICAL` / `COMPOSITION-IDENTICAL` / `SKILLS-IDENTICAL`（`runtime/dist`、`client/composition-shim`、`.agents/skills` 与仓库 tracked 字节逐字节相同） |
| 装到的蓝图 | `sha256:729ec4cd6b3796b65baf9ad5744e8bd2b457e8075e4f8513bfe049f392e70c29`，`revision: "3"` |
| 无 key 启动（3193） | `GET /` → **401**、`GET /?token=x` → 401、`GET /team-remote` → 401、`error/fail` 匹配 **0** |
| 带真 token 启动 | `GET /?token=<boot token>` → **303**、`GET /team-remote`（无 auth）→ 401、`[dsh-agent-team] remote mount: MOUNTED channel=/team-remote` |
| 首启耐久 | `team-root`（`trial-team@3`，`contentHash sha256:d9a47a46…3ae1`）+ Leader + Officer（`inst-0se2hmp1dfk5`），早于任何用户动作（= #835 的 stock 默认，未修） |

**披露（同一文件里也写着）**：随后为了让世界上出现 rev 4，用**round-152 工作树**的
`docs/trial/install-trial-profile.sh` 又跑了一次；这一层的 `hostRoot` 是工作树，不是 tag。
`.22` 只装 rev 3；rev 4 是 `.23` 要带的东西。

---

## 2. rev 4 蓝图（`docs/trial/trial-team.v5.yaml`）

- 冻结校验：`BLUEPRINT-VALIDATE ACCEPTED blueprintId=trial-team revision=4 schemaVersion=5 contentHash=sha256:231bd21879e64bc38042c68023a9dadeb97450ab5794739ae103e80d9d638168`
- 世界里的 `blueprints/trial-team.yaml`（由 preflight 生成）= `594fd9eaaad8b4d87085254ae2749e769ece68106a4efc1029ff3cc445de4774`，`revision: "4"`
- 域内冻结：`trial-team@4`，`contentHash sha256:33395f087b064e4ded9fadccc4b404efacf4decb721070770991cbd85380ce23`
  （**域哈希按世界/域计算，不能与别的世界比**）
- rev 4 相对 rev 3 改了：Leader 段落（点位：谁负责把 ask 交给 Officer、Leader 不再代裁）+ Officer persona 重写（点名
  `team_list_pending_control` 是它自己的读取口、一次读取拿到 requester/subject/tool/kind/authority scope）

---

## 3. 真实模型（`deepseek-flash`）在 rev 4 上跑通整条链 —— 含 Officer 自主裁决

**怎么起的**：host `3193`，`DSH_HOME=tests/homes/r152-ship`，`DEEPSEEK_API_KEY` 由启动 shell 从仓库根 `.env`
读入（不进 argv、不进日志）。**怎么点的**：GUI（bsk 驱动的真实 Chromium），团队页 → rev 4 行的
"以 Team 模式打开 / 回到 Leader" → 进入 Leader 会话 → 在 composer 里发一条任务（原文见 `gui/49-filled2.txt`）：
"Use team_delegate to have the worker run this shell command: echo R152-REV4 . Do not run any shell command
yourself. Then call team_collect and report exactly what the worker printed."

**三个 agent 都是真实模型回合**（`deepseek-official / deepseek-flash`，`reasoningEffort: high`，`maxTokens: 256000`）：

| 角色 | 实例 / 会话 | 回合耗时 | 干了什么 | 证据 |
| --- | --- | --- | --- | --- |
| Leader | `inst-leader` / `session-d424f68c-…6042` | 11.789 s | `team_delegate`（`requestToken r152-rev4-delegate-echo-1`、`delegationTemplateId worker`、`async:false`）→ `team_collect` → 原文回报 | `transcripts/leader-transcript.jsonl`、`leader-facts.jsonl` |
| Worker | `inst-05lanao0kpuv` / `session-team-child-2fed66b61db2285279bebbbf7ecd6939` | 8.490 s | `bash {"command":"echo R152-REV4"}` → `R152-REV4`，exit 0 | `transcripts/worker-transcript.jsonl` |
| Officer | `inst-16rel051ng3n` / `session-team-child-6c316878265ca4313fb258c0bf7e47d7` | 7.882 s | 收到 `[team-review-wake …]` → `team_list_pending_control` → `team_resolve_control`（**allow**） | `transcripts/officer-transcript.jsonl` |

**耐久事实（`team_domain.json` 的 ledger，rev-4 root 的 10 条，原文见 `ledger-rev4.jsonl`）**：

| seq | factType | 时间（UTC） | 关键字段 |
| --- | --- | --- | --- |
| 3 | `provision-member-instance` | 02:49:11.107 | `inst-05lanao0kpuv`，`templateId worker`，`op-1ggbqv81srrxt50gan3ma1xw` |
| 4 | `team-work-admitted` | 02:49:11.133 | `action: delegate`，caller `inst-leader` |
| 5 | `activity-interval-opened` | 02:49:11.143 | `correlation r152-rev4-delegate-echo-1` |
| 6 | `control-request-recorded` | 02:49:11.770 | `actionName: admission-ask`，`approvalCaseId case-1suvcnc0g4ly2t0nnvdsi11h` |
| 7 | `team-review-wake-routed` | 02:49:11.789 | `deliveredToSessionId …6c316878…` |
| 8 | `team-review-wake-delivered` | 02:49:11.890 | `deliveredToInstanceId inst-16rel051ng3n` |
| 9 | `control-decision-recorded` | 02:49:18.048 | `decider {instanceId inst-16rel051ng3n, kind instance, role member}` |
| 10 | `activity-interval-closed` | 02:49:19.664 | worker 的 leg 收口 |
| 11 | `member-lifecycle-changed` | 02:49:19.693 | `action: delegate` |

**读数（只写量到的）**：

- worker 的 `bash` 真的被**审批闸**拦过：`admission-ask` 在 02:49:11.770 记录，`control-decision-recorded`
  在 02:49:18.048 —— **ask → 裁决 6.278 s**；worker 的 tool/result 落盘在 02:49:18.630（裁决之后）。
- 裁决者是 **Officer 实例**（`role: member`），**不是** Leader：本轮 Leader 一次 `team_resolve_control` 都没调，
  ledger 里也没有 `team-control-transferred` 事实。
- Officer 的回合里，**先** `team_list_pending_control`（t=18.481，即 wake 后 0.545 s）**再** `team_resolve_control`
  （t=18.006… 见 transcript 的 seq 17/23 与时间戳）——与 R151 的文本修复一致，**N=1**。
- `team_collect` 拿到的 `status: succeeded`、`admittedSequence 4`、`settledSequence 11`；Leader 最后原文回报
  worker 的 stdout。

**不声称**：这不是"审批链在统计上可靠"的证明（N=1、单模型、单团队、单会话、dev-link 安装，见 §4.3）。
也不声称 Officer 的判断质量（它 approve 的依据是请求行本身，这轮没有出现需要 handoff 的模糊 case）。

---

## 4. 本轮测出来的两个真实缺陷

### 4.1 R152-A（严重）：受管行上的"以 Team 模式打开"永远报 `ADMISSION_REMOTE_UNAVAILABLE`

原始读数（`gui/defect-32-admission-refused.txt`，`.22` 产物）：

```
以 Team 模式打开失败：ADMISSION_REMOTE_UNAVAILABLE: S6 remote command is explicitly unavailable in the A1 cut:
a command that executes a tool/shell, starts an executor with no delivery to acknowledge, or awaits another
agent's turn (round 83: only `team.admitInitialWork`/`team.ensureRootLive`) has no member Binding for UTE to
admit, so serving it would be a second execution authority; DELIVERY is served as a handover into the Member's
own governed path (team.ensureRootLive is agent-execution not work-delivery)
```

原因：`packages/client/src/plugin/team-mount-core.ts` 的 `openTeamMode` **无条件**先打 `team.ensureRootLive`，
而这条命令在 `packages/runtime/src/plugin/s6-command-classification.ts` 里被分为 `agent-execution`，在中心配置过的
（受管）世界里一律拒。后果：GUI 上**没有任何入口能回到一个还活着的团队**（普通模式入口开出来的是普通会话）。

修法（`0.3.0-trial.23`）：`openTeamMode(rootSessionId, liveness?)` 接受"宿主自己算出来的存活读数"，
当 `liveness.live === true`（ISSUE #826 的账）时**跳过** ensure，直接走原生 `openSession`；`live !== true`（未知/假）
时保持原序列一字不变（typed 失败、不开、不打标、不 refresh）。这不是放宽策略、也不是改分类：
round-83 的表本来就写着"client 只在存活真正未知时才调它"。改动只在本仓 `packages/client/**`，`CORE PATCH BUDGET = 0` 成立。

单测：`packages/client/test/d2-open-team-mode.test.ts` 新增 describe「R152 (client mount): a LIVE root needs no ensure」
三臂（live=true 不产生 ensure 载体调用 / 序列只有 `{op:'open'}`、结果 `{ok:true}` 且打开的是该 root / live=false 仍走
ensure 并保留 typed 失败）；`packages/client/test/d2-team-mode-entry.client.spec.tsx` 把断言改成
`toHaveBeenCalledWith(PICKER_ROOT, { live: false })` 并新增一条 live 行传 `{ live: true }` 的臂。
`npx tsc -p packages/client/tsconfig.json --noEmit` 干净；client 套件 **60 files / 953 tests** 全过；
`pnpm build` EXIT=0；`pnpm build:composition` 重新生成了 tracked 的 `packages/client/composition-shim/client-bundle.js`。

### 4.2 R152-B（可用性，未改代码，如实登记）：根会话不在任何工作区里时，入口"开成功但界面是空态"

修完 A 之后的第一手读数（`gui/defect-38-after-fix-attempt.txt` 是**旧包**仍报 A 的那次；
`gui/47-after-adopt-open.txt` 是修好之后）：typed 错误消失、`dsh.sessions.current` 也被写成该 root
（`gui/state-after-open.json`），但主视图落回首页 hero，composer 是灰的（"选择一个工作区开始"）。

根因读数（耐久文件，不是猜测）：`tests/homes/r152-ship/storages/workspace.json` 里
`sessionIds` 只登记了 `session-455c667f…`；两个团队根（`team-root`、`session-d424f68c…`）**都不在任何工作区**。
原因是这两个团队是本轮用**裸 `/team-remote` 调用**建的（`issue-825-officer` 的 operation，没带 `workspaceId`），
而世界的工作区是 **02:16:57** 才注册的、团队是 **02:12/02:14** 建的 —— 建团队时世界上还没有工作区可挂。
上游 SPA 对"不属于任何工作区的会话"没有 workspace 绑定，于是渲染空态。

处置（本轮的取舍，写清楚）：**本轮不改代码去"就地收养"**。产品路径（GUI「新建团队」）会带 `workspaceId`，
`team.create` 随即 `attachSession`；而 R152-A 那条路径的注释里冻结的纪律是"never a silent open, never a silent
adoption"，在"打开"这个动作里顺手把根会话塞进某个工作区，正好撞上这条纪律。于是这一轮：
1. 用**公开 RPC**（`session/create` 的显式 id 收养，`{workspaceId, sessionId}` —— 客户端自己 `reuseBlank` 的同一招）
   把该 root 挂进 `trial-workspace`，让 GUI 能真的坐进 Leader 会话；
2. 把"裸 RPC 建团队 → 根会话不被工作区登记 → GUI 打开落空态"登记为**待办**（R152-B），而不是声称已修。

处置之后：`/home/…/storages/workspace.json` 的 `sessionIds` = `[session-d424f68c…6042, session-455c667f…]`；
GUI 主视图变成该 root（标题「Delegate echo command to worker」）、composer 可用（`gui/47-after-adopt-open.txt`、
`gui/49-filled2.txt`）；随后 §3 的整条真实链就是从这个 composer 发出去的。

### 4.3 披露

- 为了验证 A 的修复，`tests/homes/r152-ship/profiles/web/node_modules/dsh-agent-team` 从"tag 的打包副本"换成了
  **指向 round-152 工作树的符号链接**（dev-link）。所以 §3 那一轮跑的是**工作树字节**，不是 `.22` 的 tag 字节；
  §1 的"从零安装/逐字节核对"是对 `.22` 做的，两者不能混着说。
- `.22` 的 tag 只带 rev 3 蓝图；§3 用的是工作树里 rev 4 的层（§2）。`.23` 才把 rev 4 打进 tag。
- GUI 的 host 日志里能看到 `UTE2-WRITER-LOCK reclaimed previousPid=…` 与
  `ISSUE #826: revived durable Team root 'session-d424f68c-…' in-process (live Leader + team tool surface)`
  （`gui/boot-3193-keyed-r3.log`）——这也是 A 能被触发的前提：root 是**活的**，`row.live = true`。

---

## 5. 本轮改动的文件

| 文件 | 改什么 |
| --- | --- |
| `packages/client/src/plugin/team-mount-core.ts` | `openTeamMode` 增加 `liveness?` 参数与"live 时跳过 ensure"的分支 + R152 注释块 |
| `packages/client/src/ui/TeamView.tsx` | 行内按钮把 `row.live` 算成 `{ live }` 传给 face |
| `packages/client/test/d2-open-team-mode.test.ts` | 新增 R152 三臂 describe + 两个 module 级场景 |
| `packages/client/test/d2-team-mode-entry.client.spec.tsx` | 断言带 `{ live: false }`；新增 live 行臂 |
| `packages/client/composition-shim/client-bundle.js` | `pnpm build:composition` 重建（tracked 产物） |
| `docs/trial/trial-team.v5.yaml` | revision 4（Leader 段落 + Officer persona） |
| `docs/trial/TRIAL-REPORT.md`、`docs/TRIAL-GUIDE.md`、`docs/STATUS.md`、`README.md`、`dev/agent-workflow/SESSION_ROUTER_LOG.md` | 本轮事实与入口 |
| `package.json` | `0.3.0-trial.23` |

## 6. 不声称

- 不声称 R152-A 的修复在**所有**宿主/所有世界都成立：只在一个世界、一个宿主（`0.2.0-rc.2`）、一条 dev-link 安装上实测。
- 不声称 R152-B 已修；它只是被定位、被绕过、被登记。
- 不声称审批链 / Officer 裁决在统计上可靠（N=1）。
- 不声称 `PRODUCT-PROVEN`、不合并、不发布：`release BLOCKED`，PR #822 DRAFT。

## 7. 门禁

本轮在**文档提交的 head** 上跑一次全量十腿（`node scripts/ci-pr-gate.mjs --full --census-captures 2
--store-dir .artifacts/r136-impl/pnpm-store`，pnpm 11.7.0）：

```
DSH-CI-VERDICT pass pass=10 fail=0 skip=0 skipped=none legs=10 refused=0 refusedlegs=none seconds=370.7
```

被判定的提交 = `a9dd0b9a3`（产品 + 测试 + tracked bundle + 蓝图 + 文档 + 证据同一个提交）。
十腿全 pass，`seconds=370.7`；census 两次捕获 `611f/7531l`（round 151 是 `611f/7528l`，+3 = 本轮新增的三臂），
身份集合与已发布基线完全相同；`artifacts-at-head` = `compared=1971 drift=0`、`rev=HEAD`。
比较 JSON = `dev/agent-workflow/evidence/a4-pr7/ci-gate/scratch/census-comparison-20261205T025938Z-3.json`。

十腿 = `graph-parse` / `kit-home-guard` / `state-freshness` / `append-only-log` / `install` /
`blueprint-fence` / `typecheck` / `lint-identities` / `artifacts-at-head` / `census`。
原文 transcript = `gates/01-ci-pr-gate-full.log`。
