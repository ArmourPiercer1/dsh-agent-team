# r181-w5 世界测试报告（v0.3.0-trial.40 / rc5 0.2.2-rc.5 / port 13095）

- 世界：`tests/homes/r181-w5`；宿主源码：`tests/deepseek-harness-next`
- 启动脚本：`.artifacts/r169/boot-r181-w5.sh`（只调用，未改）
- 全部操作只写世界目录与 `.artifacts/r181/fleet/evidence/r181-w5/`、`.../r181-w5-remedy-B/`；无仓库改动、无 git 操作。
- 接口认证：rc5 的 `?token=` 需先 303 换 HttpOnly cookie（`Set-Cookie`）；只带 Bearer 会 401。remote 线格式为
  `POST /team-remote/<method>`，body `{"type":"client-request","rpcId","method","payload":{"version":N,"params":{...}}}`；
  `/api/*` 的 payload 为 `{"args":{...}}`。这一版与简报里"直接 POST /team-remote + params"的写法不同，已按实际 wire 适配。

## A 身份 PASS
- `profiles/web/node_modules/dsh-agent-team/package.json` version = `0.3.0-trial.40`。
- 装配字节 `packages/runtime/dist/packages/runtime/src/plugin/boot-remedy.js` 中 `grep -c 'Do NOT delete it'` = 1。
- boot 日志 skill 路径指向世界内 `profiles/web/node_modules/dsh-agent-team/.agents/skills`（非仓库 symlink）；
  `remote mount: MOUNTED channel=/team-remote`。
- 证据：`A-identity.txt`、`A-skillpath.txt`、`A-remotemount.txt`、`host.log`。

## B 两套 preset PASS（附注）
- `agentPresets/list` 200；列表项只有 `id,order,isDefault`（`standard/ptc/minimal/cordis/a5sf-*`），
  `team-standard`/`team-cordis` 不是列表 id，列表项无 `broken` 字段 → 按简报记"无该字段"。
- `agentPresets/read`：team-standard 200、100 行，含 `tool-schedule`/`tool-office` 行且带
  `disabled: !!js ctx.get('pluginPackages')...` 守卫；team-cordis 200、97 行，含 `tool-schedule`、无 `tool-office` 行，
  守卫字段同样存在。
- 证据：`B-presets-summary.txt`、`preset-team-standard.json`、`preset-team-cordis.json`。

## C 建队（4 蓝图）全 SUCCESS
每次新铸 rootSessionId，workspace=`$W/trial-workspace` 绝对路径，contract version=2。

| 蓝图 | 结果 | 成员（durable） | operations |
| --- | --- | --- | --- |
| r169-deny-officer | SUCCESS | leader, officer:CREATED | COMMITTED（1/1） |
| r169-deny-broad | SUCCESS | leader, officer:CREATED | COMMITTED |
| r169-complex-perm | SUCCESS | leader, worker:CREATED | COMMITTED |
| r169-legacy-plain | SUCCESS | leader | 无 operation |

- #838 关键回归：deny-officer `builtinToolDeny(write/edit/read_image)` + 绑定 `dsh.fs/write` 不再报
  `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED`；Officer 行 `lifecycle=CREATED`。
- 全表 `operations` 仅 `{"COMMITTED":4}`，无 `PREPARED`。
- 证据：`create-r169-*.json`、`team_domain.after-create.json`、`C-summary.txt`、`C-operations-summary.txt`。

## D 失败可重试性 PASS
坏 `blueprintId=does-not-exist-r181` 的 create（新 root）：
- HTTP 200，`result.ok=false`，`code=MALFORMED_DTO`，cause `blueprint-not-found`（`blueprintId=does-not-exist-r181`）。
- 失败后：root 的 session 目录**不存在**；`team_domain.json` 中该 root 的
  team_sessions/member_instances/session_bindings/operations/ledger 行均为 **<none>**；operations 仍只有 COMMITTED（无 PREPARED）。
- 同一 root 重试（换 `r169-legacy-plain`）**成功**：session 目录与 binding 出现，leader 成员建立。
- 无孤儿 child session（失败路径未建 child）。
- 证据：`D2-create-bad.json`、`D2-retry-same-root.json`、`D2-retryability.txt`、`D-create-bad-blueprint.json`、`D-retry-same-root.json`。

## E 根列表 / revive PASS
- 停宿主后第二次 boot：日志出现 5 条
  `ISSUE #826: revived durable Team root '<id>' in-process (live Leader + team tool surface)`。
- `team.listRoots` 200，返回 6 个 root（anchor + 本世界建的 5 个），全部 `live=true`，`memberCount` 1/1/1/0/0/1。
- 证据：`E-revive.txt`（运行后重数，脚本内首次 grep 早于日志 flush）、`E-roots.txt`、`host2.log`。

## F boot 窗口 create（#838 回归）PASS
在拿到 launch token 后立刻发 `team.create`（deny-officer，新 root），两次独立 boot：
- F1：boot→响应 5844 ms（token@3934 ms），HTTP 200，`ok=true`，root 持久化，members leader+officer:CREATED，ops COMMITTED。
- F2：boot→响应 4236 ms（token@2245 ms），HTTP 200，`ok=true`，同上。
- 两次均**无** `internal-error` / `runtime-not-ready`；boot 日志无该关键词。
- 证据：`F-create-1.json`、`F-create-2.json`、`F-1-summary.txt`、`F-2-summary.txt`、`F-host-1.log`、`F-host-2.log`。

## G 坏蓝图可见性 PASS
世界内新增 `r181-broken.yaml`（把 complex-perm 的 permission resource `kind: subtree` 改成非法 `kind: value`）后重启：
- `catalog.list` 整体 200 / `result.ok=true`。
- `r181-broken -> unreadable broken="permission resource $.leader.capabilities.permissions.allow[0].resource.kind
  must be one of exact | subtree | any, got \"value\" (source: r181-broken.yaml)"`。
- 其余 5 份（含 4 份好蓝图）均 `migrationState=current`。
- `catalog.get r181-broken` 被拒绝，外层码 `MALFORMED_DTO`（带 details.cause 与 path），不是 `internal-error`。
- 证据：`G-catalog-list.raw.json`、`G-catalog-summary.txt`、`G-catalog-get-broken.json`。

## I 具名错误码（照实）
- 不存在的 `blueprintId` → `MALFORMED_DTO`（cause `blueprint-not-found`）——已知缺口，未变成 `MALFORMED_DTO` 以外的具名码（简报点名的预期码未出现）。
- schema 非法的 `r181-broken.yaml` 用于 `team.create` → `MALFORMED_DTO`（sourceName 指向该文件），不是
  `TEAM_BLUEPRINT_FILE_UNREADABLE`，也不是 `internal-error`。
- `TOOL_DENY_UNKNOWN_NAME`：构造 `builtinToolDeny: [not_a_real_tool_xyz]` 的蓝图可 catalog，`team.create` **成功**（create 阶段不校验该名单）→ 无法在本轮 wire 触发，UNKNOWN。
- `TOOL_DENY_SURFACE_UNAVAILABLE`：未找到可稳定触发的 create 路径 → UNKNOWN。
- 证据：`I-create-broken.json`、`I-create-deny-unknown.json`、`D2-create-bad.json`。

## J 补救话端到端（变体 B）— 驱动 ok=False
命令：`bash .artifacts/r179/check-remedy-180.sh r181-w5 tests/deepseek-harness-next 13095 B .artifacts/r181/fleet/evidence`
输出：`REMEDY-E2E r181-w5 variant=B ok=False`（证据 `../r181-w5-remedy-B/00-RESULT.json`、`J-remedy-B.out`）。
14 项 PASS，唯一 FAIL：

```
FAIL boot3_restored_home_keeps_its_rows
```

逐 boot：
- boot1：`stamps=10 rows=8,13,6`（驱动打印；本世界 unit 是 C 建队后的 8/13/6）。
- boot2：`fail_seen=1 remedy_seen=1`；诊断为 schema_meta stamp 缺失；补救话**同时写了两种现场**、路径指向真实
  `/storages/team_domain`、未提逻辑表名，并明确 "If a Team DID run in this home before ... do not delete it"。
- boot3：按建议恢复副本 → `http_up=1 recovered=1 failures=0 rows=8,13,6`（行数未丢）。
- boot4：硬删 unit → `anchor_seen=1 anchor_remedy=1`；补救话点名 anchor `'team-root'`、`/sessions` 根、
  "Restore the unit ..." 与 "Do not delete the session store ..."。
- 结论：唯一 FAIL 是驱动硬编码 `rows3 == '2,3,2'`，而本世界 unit 为 `8,13,6`（本轮 C 建了 4 个队 + D 重试 1 个；
  即使 pristine 本世界 anchor 也只有 `1,2,2`，不可能等于 `2,3,2`）。这是驱动前提/时序问题，不是补救话文本失败：
  其余补救话与恢复/锚冲突检查全部 PASS。按简报 `ok=False` 不许改判，故 J 判 FAIL，并登记 `UNKNOWN: 驱动问题`。

## 停宿主
run1/run2/runF/J 每次结束均 `kill -TERM` + 等端口；最终
`curl http://127.0.0.1:13095/` = **000**，`ss -ltnp` 无 13095，无残留 boot 进程。

## 未跑 / UNKNOWN
- H（anchor COLD）：未跑。未在本世界确认 anchor session 日志归属，删 session 风险高且不在本轮优先项；UNKNOWN。
- I 的 `TOOL_DENY_UNKNOWN_NAME` / `TOOL_DENY_SURFACE_UNAVAILABLE`：UNKNOWN（见上）。
- J 的 rows 断言：`UNKNOWN: 驱动问题`（见上）。

## 证据清单（绝对路径）
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w5/host.log`
- `.../r181-w5/host2.log`、`.../r181-w5/F-host-1.log`、`.../r181-w5/F-host-2.log`
- `.../r181-w5/create-r169-deny-officer.json`（及 deny-broad/complex-perm/legacy-plain）
- `.../r181-w5/team_domain.after-create.json`、`.../r181-w5/team_domain.after-create.summary.txt`
- `.../r181-w5/C-summary.txt`、`.../r181-w5/C-operations-summary.txt`、`.../r181-w5/D2-retryability.txt`
- `.../r181-w5/A-identity.txt`、`.../r181-w5/B-presets-summary.txt`、`.../r181-w5/E-revive.txt`
- `.../r181-w5/G-catalog-summary.txt`、`.../r181-w5/I-create-broken.json`、`.../r181-w5/I-create-deny-unknown.json`
- `.../r181-w5/F-1-summary.txt`、`.../r181-w5/F-2-summary.txt`、`.../r181-w5/run1.out`、`run2.out`、`runF.out`
- `.../r181-w5/J-remedy-B.out`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w5-remedy-B/`（驱动证据：`00-RESULT.json`、`host-1..4.log`、`diagnosis.txt`、`anchor-diagnosis.txt`、`team_domain.real.json`）
- `.../r181-w5/REPORT.md`（本文件）
