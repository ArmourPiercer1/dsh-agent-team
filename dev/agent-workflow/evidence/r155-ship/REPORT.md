# Round 155 — `v0.3.0-trial.25`: the shipped skill can finally agree with the shipped tool

日期：2026-12-05（+08）｜分支 `vnext/a1-cut`｜tag `v0.3.0-trial.25`（annotated，peel = `f71b36bacc6b0ea1a1a8241ab738575f11548df5`）
世界：`tests/homes/r155-ship`（从目录不存在起步）｜端口 `3196`｜模型 `deepseek-official / deepseek-flash`（`deepseek-v4.1-flash`）

---

## 0. 这一轮修的是什么

round 154 发货了 `.24`，并在报告第 43 行留了一条披露：**`.24` 的工具已经投影 `recentDecisions`，
但随 tag 发货的 `team-leader-operations` skill 还写着"工具面不投影 decider"**。`SKILL.md` 的更正落在
tag 之后一个提交（`f405f9a42`），而 `.agents/skills` 在 root `package.json#files` 里 —— 也就是说
**`.24` 教给每个操作者的结论与它自己的行为相反**。

`.25` 只做一件事：把那份更正文本装进 tarball。产品字节不动。

| 事实 | 读数 |
| --- | --- |
| 产品字节 | `packages/` 与 `.24` 逐字节相同（本提交只改 `package.json` 的 `version`） |
| 产品门禁（不变的那棵树） | `4d13b93f3` 全量十腿 `pass=10 fail=0 skip=0 legs=10`，census `611f/7535l` 两次、`compared=1971 drift=0`（round 154） |
| 本 head 门禁 | `f71b36bac` 快进十腿 `pass=9 fail=0 skip=1 skipped=census legs=10 seconds=73.4`，`artifacts-at-head` `verdict=ok compared=1971 drift=0`（原文 `gates/01-ci-pr-gate-fast-f71b36bac.log`） |

## 1. 从零安装（`tests/homes/r155-ship`，端口 3196）

原文见 `ship-verification.log`。

| 检查 | 读数 |
| --- | --- |
| 安装命令 | `pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.25'`（`DSH_HOME=$PWD/tests/homes/r155-ship`、`XDG_DATA_HOME=$PWD/.artifacts/xdg-data`，目录先 `rm -rf`） |
| 用时 | `Done in 27s using pnpm v11.7.0`；无 ECONNRESET |
| 锁里 tarball | `…/tar.gz/f71b36bacc6b0ea1a1a8241ab738575f11548df5` = `git rev-parse v0.3.0-trial.25^{commit}` |
| 装上版本 | `0.3.0-trial.25`；profile spec = `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.25` |
| profile 层 | 由 **tag worktree** `.artifacts/r155/tag25` 的 `docs/trial/install-trial-profile.sh` 写入（`hostRoot` 字段指向它） |
| preflight | `TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs, presets: a5sf-governed-member)`、`ALPHA6-OPT-IN: present`、`missing: []` |
| 启动 | `127.0.0.1:3196` 单监听；`/`、`/team-remote`、`/api/health` 均 `401`（无 token），`/blueprints` `404`；启动日志 `error|fail|warn` 命中 **0** |
| 技能注册 | `registered 2 bundled team skill(s) from …/tests/homes/r155-ship/profiles/web/node_modules/dsh-agent-team/.agents/skills` |

### 1.1 本轮的关键字节检查

```
installed skill = 2 mentions of recentDecisions
repo skill      = 2 mentions
SKILL byte同    = SAME      # diff -q 仓库 .agents/skills/team-leader-operations/SKILL.md 与装出来的副本
```

注入到真实模型上下文里的技能正文（21,466 字符）里那段原文：

> **CORRECTION (`0.3.0-trial.24`, R149-D2)**: the older sentence here said
> `team_list_pending_control` "does not project the decider" — that is no longer true and
> was measurably wrong on `.24`. The Leader view now returns `recentDecisions`; the
> assigned-Officer view deliberately does not (A6-PR5 scope). If another agent or an
> older note tells you the decider is unavailable, verify with one read before believing it.

**披露**：会话里打印的技能 base directory 是 checkout 路径 `.agents/skills/team-leader-operations`，
不是 home 下的副本路径；启动日志只有 bundle 那一条注册。两份字节经 `diff -q` 判定相同，所以读到的
内容必然是发货文本，但"为何路径显示为 checkout"**我没有解释**，照实记录。

## 2. 装出字节上的真实模型一轮（GUI 建队）

- GUI：`新建团队` → 蓝图 `trial-team (rev 4)` → 预设 `a5sf-governed-member` → `创建并发送`；
  `已完成，用时 50秒`（`gui/07-after-round.txt`）。团队行：`blueprint.revision "4"`、
  `contentHash sha256:df953e1abcf864d61e76e96deab34e2c51f8c9fa57d8f3814486552d0f9438cc`、
  `defaultWorkspace = …/tests/homes/r155-ship/trial-workspace`。
- root `session-02b9797f-d0fe-452e-bb4c-d837f1cfc01a`；Officer `inst-028tayl1gp79`
  （子会话 `session-team-child-8ec2e8e24e13109c2ccf289d948b25d2`）；Worker `inst-0l7rmxx1xb6i`
  （子会话 `session-team-child-282cb51265ba1436c9b5e671298ebab9`，由 Leader 用 `delegationTemplateId: "worker"` 现建）。

### 2.1 原始时间序（`ledger-round.jsonl`，13 行）

| 时刻 (UTC) | factType | 要点 |
| --- | --- | --- |
| 04:28:27.635 | —（team 行） | 建队，rev 4 |
| 04:28:27.821 | `provision-member-instance` | Officer 落位 |
| 04:28:34.630 | `provision-member-instance` | Worker 落位（Leader 委派时创建） |
| 04:28:35.381 | `control-request-recorded` | `ctrl-115cnge0oszq8z156y0qk13m`，`case-1bdgenv0iqrhka1vrll651pl`，`admission-ask`，`legOrdinal 1` |
| 04:28:35.401 / .420 | `team-review-wake-routed` / `-delivered` | 路由给 Officer `inst-028tayl1gp79` |
| 04:28:36.228 | （facts） | Officer 读 `team_list_pending_control`（allow） |
| 04:28:38.220 | （facts） | Officer `team_resolve_control`（allow） |
| 04:28:38.255 | `control-decision-recorded` | `decider {instanceId: inst-028tayl1gp79, role: member}`、`decision: allow`、`decisionSequence 11` |
| 04:28:38.771 | （facts） | Worker `bash` 执行 `completed`，`policyGeneration a5sf1:56fa2d77323b635d41715825d774b2cc` |
| 04:28:39.817 | `activity-interval-closed` | 委派单元收口 |
| 04:28:39.853 | `member-lifecycle-changed` | 委派收尾 |

ask → decision = **2.874 s**；Worker `bash` 原文结果：`R155-SHIP` + `[Command finished with exit code 0]`。

### 2.2 判定性读数：Leader 两次 `team_list_pending_control`

第一次（04:28:35 之前，尚无裁决）：

```json
"recentDecisions":[],"decisionHistoryLimit":10,"decisionHistoryTruncated":false
```

第二次（裁决之后）：

```json
"recentDecisions":[{"requestId":"ctrl-115cnge0oszq8z156y0qk13m","approvalCaseId":"case-1bdgenv0iqrhka1vrll651pl","legOrdinal":1,"decision":"allow","decider":{"kind":"instance","instanceId":"inst-028tayl1gp79","role":"member"},"decidedAt":"2026-12-05T04:28:38.255Z","decisionSequence":11,"note":"Single-fingerprint bash admission ask from worker under confined-subprocess boundary; scope is one-shot and exact, so allow."}],"decisionHistoryLimit":10,"decisionHistoryTruncated":false
```

Leader 的收尾文本（GUI 与 transcript 一致）由三部分构成：stdout 原样回报、**用上述字段指认签字人**
（"decider … 即 Officer"、"decidedAt 2026-12-05T04:28:38.255Z"、"decisionSequence 11"），以及
**对技能文档的自查**："一致——但仅与文档『更正后』的说法一致"，并引用 `.24` 的 CORRECTION 段落。
它明确没有去看 ledger 页、也没有调用 `team_resolve_control` 自己去签。

## 3. 本轮新看到的一条现象（不改判定）

Worker 自己的回报里写"no control request"，而耐久域里**确实**有一条 pending 行（04:28:35.381）并
被 Officer 允许。Leader 在思考里发现并纠正了这条（"the worker's statement … is factually
incorrect regarding the ask; presumably the worker just experienced a transparent allow"），最终
以"那次执行是真的经批准"结算。即：**ask 对 Worker 是透明的**——它看到的是等待，不是一条控制事实。
这是观测，不是缺陷判决；未改任何代码。

## 4. 披露（不做美化）

1. **N=1**：一轮、一个模型、一个队；`recentDecisions` 窗口固定 10 条、无分页。
2. **本轮不改产品字节**：`packages/` 与 `.24` 相同；本 head 只跑了快进门禁，全量十腿读数来自 round 154 的同一棵树。
3. **技能 base directory 显示为 checkout 路径**（§1.1），未解释；字节同一性是硬证据。
4. **R152-B 仍开**：GUI 主路径建队不落 `workspaceId`（`storages/workspace.json` 仍是 `{"workspaces":{}}`），
   修法需要 owner 裁决，本轮不动。
5. **R149-D1 / D3 载荷半边仍开**；#837 仍 OPEN。
6. 世界里有一个 4 行的空会话 `session-team-child-e899c4025fb8a19be3ff6cfbb626cc76`（`isSeeded:false`、
   `delegationDepth:0`），**未识别来源**，照实记录。
7. 未 merge、未 release、未动 `:3080` 与 `~/.dsh`；PR #822 仍是 DRAFT，`release BLOCKED`。

## 5. 证据索引

| 文件 | 内容 |
| --- | --- |
| `ship-verification.log` | §1 全部原文（安装/锁/版本/preflight/启动/HTTP/字节检查） |
| `gates/01-ci-pr-gate-fast-f71b36bac.log` | 本 head 快进十腿门禁原文 |
| `ledger-round.jsonl` | §2.1 的 13 行耐久事实（原文） |
| `model-facts.jsonl` | Officer 两次控制调用 + Worker `bash` 的 `decision`/`laneDecision`/`outcome` 原文 |
| `transcripts/session-02b9797f-….jsonl` | Leader 侧：技能注入原文、两次 pending 读取、收尾文本 |
| `transcripts/session-team-child-282cb512….jsonl` | Worker 侧：`R155-SHIP` + exit 0 |
| `transcripts/session-team-child-8ec2e8e2….jsonl` | Officer 侧：list → resolve |
| `gui/02…07` | 建队面板、蓝图/预设选择、任务填写、完成后画面 |
| `boot-3196-raw.log`（`.artifacts/r155/`，gitignored，含 token） | 启动原文；只把脱敏摘录写进本目录 |
