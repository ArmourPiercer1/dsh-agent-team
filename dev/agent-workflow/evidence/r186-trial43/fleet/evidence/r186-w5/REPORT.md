# r186-w5 — trial world report

- world: `r186-w5`
- tag: `v0.3.0-trial.43`, plugin `dsh-agent-team@0.3.0-trial.43`
- host: DSH `0.2.2-rc.5` (web)
- port: `13305`
- DSH_HOME: `.worktrees/vnext-a1-cut/tests/homes/r186-w5` (inside workspace, gitignored)
- boot script: `.artifacts/r169/boot-r186-w5.sh`, seed = `profiles/web/cordis.patch.yml` (team-root + leader + officer)
- 真实浏览器 GUI 未打开（本机无 `bsk`）；全部结论只来自 HTTP 响应字节、落盘 JSON、宿主 console 文本。
- 命令一律 `unset *PROXY*`；登录 = `GET /?token=…`（303，token 只从启动日志读，未打印/未落盘）。

## 0. 世界初始态与一次"启动失败"的开场（供其他结论参照）

第一次 `setsid … &` 启动被调用 shell 回收，进程没活到落盘 → 留下半个 `team_domain`：

```
BOOT-partial-boot.log:
  [team-domain] ...  (启动中断)
  schema_meta stamp for store 'overrides' is missing
  /team-remote 未挂载 → POST /team-remote/* 返回 405, allow: GET, HEAD
```

宿主**拒绝接管**半成品 domain，但 `/api/*` 正常；console 里只有一段 REMEDY 提示（让用户删除 unit）。
处理：把 `storages/team_domain.json` 移到 `storages/_reset-partial-<ts>/`，删除 `.ebe*.tmp`，重启 →
`host-current.log` 出现 `remote mount: MOUNTED channel=/team-remote`。证据：`BOOT-partial-boot.log`、
`BOOT-partial-catalog-list.json`（空）、`partial-team-domain/`。
此后所有数据均来自这次干净重启后的进程（`host-2.log` → `host-current.log`）。

---

## A. 新建团队的归属与刷新后可见 — **PASS**

做法：从 `storages/workspace.json` 取唯一 workspace（`fed8ee65-…`，path = `<home>/trial-workspace`）；
客户端自 mint `session-924351e0-a737-4376-a728-c4fa890a183c`（不先 `session/create`）；
`team.create` v2（蓝图 `trial-team` rev 4，`workspace` = 上述 path）。

1. `A-workspace-before.json`（686 B，create 前）：
   `sessionIds: ["session-4f03673d-52a1-4a8f-9aae-783594729e13"]`
2. `team.create` 原始响应 `A-create.json`（1586 B）：
   `result.ok:true`，`value.data.path:"fresh-root"`，
   `durable.teamSession.rootSessionId:"session-924351e0-a737-4376-a728-c4fa890a183c"`，
   `binding.kind:"team-root"`，`bind.bound:true`。
3. **立刻**读 `workspace.json`（`A-workspace-immediate.json`，744 B，`updatedAt:2026-12-06T10:22:07.…`）：
   `sessionIds: ["session-924351e0-…", "session-4f03673d-…"]` → 新 root 已在注册表里（同一请求回合内落盘）。
4. `team.listRoots` v3（`A-listroots-immediate.json`，1200 B）：新 root 在列，
   `defaultWorkspace` = `<home>/trial-workspace`，`blueprintId:"trial-team"`，`memberCount:1`。
5. `session/events`（`A-events-immediate.json`，238 B）：HTTP 200，`ok:true`，
   `records[0].event = {"type":"permission/preset","seq":0,…}` → 能读到。
6. **kill 进程组 → 重新 boot → 新登录（新 cookie）** 后重做 3/4/5：
   - `A-workspace-after-restart.json`：新 root 仍在 `sessionIds`；
   - `A-listroots-after-restart.json`：仍在列，`defaultWorkspace` 不变；
   - `A-events-after-restart.json`：HTTP 200、`ok:true`、仍可读。
   - 宿主日志出现 `ISSUE #826: revived durable Team root`（把团队 root 从 durable 里复活）。

PASS（4 立刻为真；重启后 workspace/listRoots/events 三项仍为真）。未见 Django-style "客户端 id 丢弃" 或刷新后消失。

## B. 正在运行的成员能否看见"我的执行被批准了" — **PASS**

`member.create` v9 在团队 root `team-root`（`caller:{kind:"human",humanId:"team-root"}`、
`delegationTemplateId:"worker"`、唯一 `requestToken`）→ `B-member-create.json`：
`ok:true`，`inst-0rw2bzi15up9`，child `session-team-child-eac7eb4cc77e6b34487af13957e076bd`。

依次：
1. `B-followup.json` 给 worker 一个长任务让它保持 RUNNING；`session/state` 读到
   `B-state-at-mutate.json`：`running:true`（`cursor:18`）。
2. `override.mutatePermission` v7（`B-mutate-1.json`，346 B）：
   `{"changed":false,"reason":"mutation-proposal-pending"}`（reason 字段存在）。
3. `intervention.list` v8（`B-intervention-list.json`）出现 `kind:"approval"` 的 case；
   `intervention.act {action:"allow"}`（`B-intervention-act.json`，295 B）成功。
4. **原样重发同一 mutationId** → `B-mutate-2.json`：
   `{"changed":true}`（HTTP 200）。
5. 翻 worker 会话记录（`B-worker-events-final.json`，148 KB；用
   `{kind:"session",sessionId:<child>}` 地址；`subagent` 地址被拒 `subagent/unauthorized`，
   原因 "subagent does not belong to the supplied parent"）：找到

```
seq 27  type agent/inbox/spliced
data.target = "next-step"
text = "[team-perm-changed team=team-root instance=inst-0rw2bzi15up9 generation=2]
        snapshotId: team-root#inst-0rw2bzi15up9#2
        previousSnapshotId: team-root#inst-0rw2bzi15up9#1
        mutationId: mut-30bfe7e2-c6aa-4f08-a208-06d110524016
        actor: human … ruleCount: 2 reason: probe2
        This notification is AWARENESS ONLY — it is never authorization evidence."
```

时间：事件 `time:1796552877549`（2026-12-06T10:27:57.549+08:00），与 mutation `changed:true` 同回合。
补充事实（不是判据，但记下）：第一次在 worker **idle** 时发 mutation 没有产生任何 notice
（notice 只在 `next-step` 边界插入）；后来一次 `session/state` 读（`B-state-at-changed.json`，cursor 21）
显示 `running:false`——那是通知已被消费、turn 结束后的读，不是 changed 时刻的值；changed 时刻的读是 cursor 18 / `running:true`。

PASS：`changed:true` 且 worker 记录里确实出现 `[team-perm-changed`，`seq:27`，`target:"next-step"`，
`running:true`（mutation 时）。

## C. ask 车道兑现不了：ceiling 又把同一操作允许了 — **PASS**（拒绝可读；带两条附注）

夹具 `C-ask-unenforceable.yaml` 复制进 `$DSH_HOME/blueprints/`（原件未改）。

- `catalog.list`（`C-catalog-list.json`）：`r186.ask.unenforceable` 在列。
- `catalog.get` v1（`C-catalog-get.json`）：**HTTP 200 且返回内容**（`result.value.data.blueprint`，
  `contentHash sha256:45e5…`，`worker` persona "must be asked before writing report.md"）——这是预期（夹具故意做成"能装载"）。
- `team.create` v2（`C-team-create.json`，1616 B）：`ok:true`，`path:"fresh-root"`，
  root `session-4f03673d-52a1-4a8f-9aae-783594729e13`，`admission:"OPEN"`，
  roster 只有 leader，`intervention.list` 空（`C-intervention-list.json`）——**这也是预期的一半**：
  受治 Member 的 realm plan 在成员创建/首次装载时才编译。

**关键一步：`member.create` v9**（`teamSessionId` = 上面新建的 C root，
`delegationTemplateId:"worker"`，`caller:{kind:"human",humanId:"team-root"}`，唯一 `requestToken`）。

原始响应 `C03-member-create.json`（第一次，`req-c03-1796553085-9083`）：

```
HTTP=200
{"type":"server-response","rpcId":"trpc-1796553085894604743-32622","result":{"ok":false,"error":{
 "code":"TEAM_RUNTIME_DURABLE_WRITE_FAILED",
 "message":"activation: child-session creation failed for member 'inst-13ow9lc11ru7': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow [\"/work\"]) GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.",
 "details":{"method":"member.create","endpoint":"member.create","contractVersion":9,
   "requestToken":"req-c03-1796553085-9083","reason":"domain-error",
   "cause":{"code":"TEAM_RUNTIME_DURABLE_WRITE_FAILED","message":"…同上（含 MEMBER_ASK_UNENFORCEABLE）…",
     "details":{"source":"activation-provider","providerCode":"ACTIVATION_CHILD_SESSION_CREATION_FAILED",
       "rootSessionId":"session-4f03673d-52a1-4a8f-9aae-783594729e13","instanceId":"inst-13ow9lc11ru7"}}}}}}
```

用**新的 requestToken**再发一次（`C03-member-create-second.json`，`label` 也换）→ 完全同样的拒绝，
只是 instanceId 变成 `inst-1qal8fk0a7cx`：拒绝是确定性的，不是偶发。

判断：**Fix A 的洞在成员装配处被堵上了**——拒绝可读，install 码 `MEMBER_ASK_UNENFORCEABLE` 明写，
消息点名模板 `worker`、工具 `write`、路径 `/work/report.md`、以及"A 的 ceiling 已经 allow 同一操作（fail-open）"
的机制和两种修法。**② 的"让它真的去写 /work/report.md"没有执行**：成员从未激活（没有 member row、
没有 child session、没有 `member.followup` 可发），因此"静默写成功"路径在本夹具上不可达；
磁盘上 `<home>/trial-workspace` 一直是空目录（无 `work/`，无 `report.md`），`C03-intervention-list.json`
`items:[]`、projection `pendingControlCount:0`。

**附注 1（外层码误导性）**：外层 `code` 是 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`
（`message` 以 "activation: child-session creation failed…" 开头），不是本探针预期的
`TEAM_RUNTIME_COMPATIBILITY_BLOCKED`。用户只看外层码会以为是"存储写失败"，去查存储；
真正原因在 message 前缀/`details.cause.details.providerCode` 里。按 lead 的判据这仍算"拒绝可读"
（不是 `internal-error`，不是没信息的话），但码的归类值得修。

**附注 2（失败留下的 durable 残留，新发现）**：每次被拒的 `member.create` 都在
`storages/team_domain.json#tables.operations` 留下一条 `phase:"PREPARED"` 的 op，永不清理：

```
op-112kuel11hglh80ixvneb19a  PREPARED  session-4f03673d…  inst-13ow9lc11ru7  label c03-bash
op-18b26e40313jh11ktdumy0nt  PREPARED  session-4f03673d…  inst-1qal8fk0a7cx  label c03-replay
```

同时 `member_instances` 没有新增行、ledger 没增加条目，但 C root 的 `durableGeneration` 从 1 涨到 2。
`C03-durable-after.json` 是这些行的原样快照（只摘 operations/member_instances 两表）。
影响判断（推断，非实测）：反复重试可让 PREPARED 表单调增长；是否阻塞后续同名 requestToken 重放未验证。

## D. 有 ask 车道但 envelope 没有 `request-control` — **PASS**

夹具 `D-ask-without-control.yaml` 复制进 `$DSH_HOME/blueprints/`（原件未改）。

`catalog.get` v1（`D-catalog-get.json`，1958 B）：`ok:false`，
外层 `error.code:"TEAM_BLUEPRINT_SOURCE_INVALID"`，
`details.cause.code:"TEAM_BLUEPRINT_SOURCE_INVALID"`，
`details.cause.details.code:"MEMBER_ASK_WITHOUT_CONTROL"`
（另有 `path:"$.memberEnvelopes[0].envelope.allow"`、`templateId:"worker"`、`askTools:["write"]`、
`reason:"member-ask-without-control"`），消息点名 `request-control` 并给出"要加什么"的修法。

`team.create` v2（`D-team-create.json`，1958 B，同 id/rev）：同一 `TEAM_BLUEPRINT_SOURCE_INVALID` +
同一 `details.cause.details.code`，**不是** `internal-error`；`team.listRoots` 未新增 root
（`C03-list-roots.json` 中只有 C/A/seed 三个 root，无 D root）。

（附注：`catalog.list` 仍把该身份列出来，`migrationState:"unreadable"`，其 `broken` 消息是原始失败文本——
能发现"这是坏蓝图"，但列表接口给的是 unreadable 而非专门的拒绝码。）

## E. 既有真实流程回归 — **PASS**（E1、E2 各自 PASS）

### E1 全链：control-request → 唤醒 Officer → decision → 执行 → 结果

shipped `trial-team` rev 4（seed 的 `team-root`，leader + officer `inst-0se2hmp1dfk5`）：
leader 建 worker（`inst-0rw2bzi15up9`），`member.followup` 下发 `bash` 任务
（`E-followup-bash.json`，682 B；`[team-work requestToken=req-daf14570…] Use the bash tool to run exactly this command: echo hello …`）。

顺序事实（全部来自 `session/events` 原始字节）：

| 时刻 | 证据 | 事实 |
| --- | --- | --- |
| 10:29:11.162 | `E-worker-events.json` seq 38 `agent/inbox/spliced` target `next-turn` | `[team-work …] echo hello` 注入 worker |
| 10:29:13.153 | 同文件 seq 44/45 `assistant/message` + `tool/call` `call_00_upIPuDnw…` | `{"command":"echo hello"}` 发起 |
| — | `E-projection-1.json` | `pendingControlCount:0`，gen 20 |
| 10:29:1x | `E-projection-2.json` | `pendingControlCount:1`，ledger `control:7`，gen 23（control 请求已落账） |
| — | `E-officer-events.json` seq 4 `agent/inbox/spliced` | Officer 被唤醒（control 路由到它） |
| — | 同文件 seq 16/18 | `team_list_pending_control` 返回 `pending:[{"requestId":"ctrl-18ma29y0dzi7ij1g6p8p81wx", …}]` |
| — | 同文件 seq 22/24 | `team_resolve_control` → `{"status":"control-resolved","decision":{"requestId":"ctrl-18ma29y0dzi7ij1g6p8p81wx","decision":"allow","decider":{"kind":"instance","instanceId":"inst-0se2hmp1dfk5","role":"member"},…}}` |
| 10:29:18/19 | `E-worker-events.json` seq 46 `tool/result` | `"hello\n[Command finished with exit code 0]"`，`isError:false` |
| 10:29:21.134 | 同文件 seq 50 `assistant/message` | "The held command was approved and executed. **Exact output:** `hello`…" |
| — | `E-projection-3/4.json` | `pendingControlCount:0`，ledger `control:8`，gen 26 |

worker 的 system prompt 明确 "A shell command is HELD for review… wait for the decision"（seq 7），
未见 retry/绕过。`storages/team_domain.json#operations` 中 team-root 的 3 条 op 全为 `COMMITTED`
（`C03-durable-after.json`），**没有 PREPARED 残留**。

PASS。

### E2 `agentPresets/list` + `agentPresets/read`

`E-presets-list.json`（429 B）：`team-standard` order 60、`team-cordis` order 61 都在列
（另有 standard/ptc/minimal/cordis/a5sf-governed-member）。
`E-preset-read-team-standard.json`（5724 B）/ `E-preset-read-team-cordis.json`（5604 B）：
都返回真实 YAML 内容（含 persona、工具行、说明），不是空壳、不是 broken。PASS。

## F. 诚实性自检

- **看到的**（有原始字节）：A 的 workspace/listRoots/events 三处（含 kill+reboot+新 cookie 后）；
  B 的 `changed:true`、worker seq 27 `[team-perm-changed`、`target:"next-step"`、mutation 时 `running:true`；
  C 的 `team.create` 接受、`catalog.get` 200、`member.create` 两次 `MEMBER_ASK_UNENFORCEABLE` 拒绝
  （含完整消息）、无 member/ledger/磁盘写入、两条 PREPARED 残留；D 的两处 `MEMBER_ASK_WITHOUT_CONTROL`；
  E1 的完整 seq 链与 `hello` 输出、`pendingControlCount` 0→1→0、team-root 无 PREPARED；
  E2 的两个 preset 读回内容。
- **推断的**（无独立验证）：C 附注 2 里"PREPARED 行可能无界增长/可能阻塞重放"是读 durable 推断，
  没有做压力或重放测试；"外层码会让用户去查存储"是基于文案的判断；D 的 `unreadable` 迁移状态只是
  `catalog.list` 的字段值。
- **UNKNOWN / 未做**：真实浏览器 GUI 的刷新行为（未打开 GUI，A 的重启验证走的是 HTTP + 落盘，
  不能外推成"GUI 已修好"）；C 的步骤 ② 因成员未激活而不适用（不是跳过，是路径不可达）；
  多次 PREPARED 之后是否影响同一 requestToken 的重放语义未测。
- 本报告没有打印/落盘任何 API key 或 `token=`；宿主日志里的 token 已 redact。
- `portAfter` / `ss` 见 `port-after.txt` 与文末（收尾 kill 后端口必须回 000）。

## 附：失败启动的单独记录

首次启动被回收造成的半成品 domain（`partial-team-domain/`、`BOOT-partial-boot.log`）不是探针 A–E 的任何一项，
但它是一次真实的"用户把产品弄坏"路径：中断启动 → 下次启动只报
`schema_meta stamp for store 'overrides' is missing`，`/team-remote` 静默不挂载（405 静态兜底），
只有 console REMEDY 指引删除 unit，没有 `/team-remote` 级别的原因说明。
