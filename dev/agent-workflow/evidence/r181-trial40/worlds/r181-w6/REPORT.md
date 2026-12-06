# r181-w6 交叉复核报告（使用方测试员，trial .40 / rc2 / :3235）

角色：交叉复核（A 身份 → 连续链路 → 重启 → 幂等 → D 可重试性 → E 根列表 → J 补救话）。
本 lane 只跑 A / 连续链路 / D / E / J；简报里的 B、F、G、H、I 未分配给本 lane，未测，不写成 PASS。

## 0. 环境与时间
- 仓库根：`/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`
- 世界：`tests/homes/r181-w6`；宿主 rc2（DSH 0.2.0-rc.2）；端口 3235
- 启动脚本：`.artifacts/r169/boot-r181-w6.sh`（唯一启动入口；未自拼命令）
- 证据目录：`.artifacts/r181/fleet/evidence/r181-w6/`；J 驱动自身写 `.artifacts/r181/fleet/evidence/r181-w6-remedy-A/`
- 链路窗口：2026-12-06T13:25:11+08:00 → 13:25:24+08:00；J：13:26:27 → 13:26:58
- 认证：rc2 的 `Authorization: Bearer <token>` 打 `/api/*`、`/team-remote/*` 一律 401；
  必须先用 `GET /?token=…` 换 `dsh-auth-*` cookie 再请求（cookie 200）。这是本驱动的第一个坑，
  已记入 `debug-auth.log`，非产品缺陷（TRIAL-GUIDE §5.1 的“无 token 裸 GET / = 401”同源）。
- 一次 bash 调 `run-chain.sh` 跑完整条两 boot 链路；J 由现成驱动单独跑（其自己起停宿主）。

## 1. A 身份（PASS）
- `profiles/web/node_modules/dsh-agent-team/package.json` → `"version": "0.3.0-trial.40"`。
- 装进去的 `packages/runtime/dist/packages/runtime/src/plugin/boot-remedy.js` 中
  `Do NOT delete it` 出现 **1** 次（`grep -c` 语义 = 1）。
- 启动日志注册路径 = `$W/profiles/web/node_modules/dsh-agent-team/.agents/skills`（不是仓库 symlink）；
  `[dsh-agent-team] remote mount: MOUNTED channel=/team-remote`。
- 证据：`a-identity.json`、`host-boot1.log`。

## 2. 连续链路（重点）
| # | 步骤 | 结果 |
|---|---|---|
| 1 | `catalog.list` | HTTP 200 `ok:true`，5 份蓝图，全部 `migrationState: current`（含 trial-team、r169-*） |
| 2 | `catalog.get {blueprintId:r169-deny-officer}` | HTTP 200 `ok:true`；`schemaVersion:5`、`revision:"1"`、`contentHash:sha256:abf4c834…` |
| 3 | `team.create {rootSessionId:w6-chain-deny-officer, blueprintId:r169-deny-officer, workspace:<绝对路径>/trial-workspace}` | HTTP 200 `ok:true`，322 ms，`data.path:"fresh-root"`，`durable.wrote:true`，leaderRow 落盘 |
| 4 | `team.listRoots` | HTTP 200 `ok:true`，2 个根：`team-root`(trial-team) + `w6-chain-deny-officer`，`live:true` |
| 5 | 同一 root 再发一次 `team.create`（幂等） | HTTP 200 `ok:true`，76 ms，`data.path:"cold-root"`，`durable.wrote:false`；同一 `teamSession.createdAt`；域内行数不变：sessions 2→2、members 4→4、operations 2→2 且全 `COMMITTED`；无重复根/重复成员 |
| 6 | 关宿主 | 端口 3235 → `curl=000`、`ss=<none>` |
| 7 | 重启宿主（同 DSH_HOME） | URL 2026 ms、ready 2122 ms；日志出现 2 条 `ISSUE #826: revived durable Team root …`（`w6-chain-deny-officer`、`w6-d-retry`） |
| 8 | 重启后 `team.listRoots` | HTTP 200 `ok:true`，3 个根（team-root、w6-chain-deny-officer、w6-d-retry），**无丢失、无重复 id**，全部 `live:true` |
| 9 | 重启后 `catalog.list` | HTTP 200 `ok:true`，5 份蓝图仍全部 `current` |
| 10 | 关宿主 | 端口 3235 → `curl=000`、`ss=<none>` |

补充观察（非 bug，但用户会看到）：
- `listRoots.memberCount` 只数非 leader 成员：`team-root`/`w6-chain-deny-officer` 各 1（officer），
  leader-only 的 `w6-d-retry` 为 0；与耐久域行数（1 leader）不矛盾。
- 重复 `team.create` 把 `durable.teamSession.generation` 从 1 推进到 3（live generation），
  `wrote:false`、行数不变，属设计内幂等返回。
- 重启日志的 `UTE2-WRITER-LOCK reclaimed previousPid=…` 是正常接续。

证据：`chain-01-catalog-list.json`、`chain-02-catalog-get.json`、`chain-03-team-create.json`、
`chain-04-list-roots.json`、`chain-05-team-create-dup.json`、`boot2-01-list-roots.json`、
`boot2-02-catalog-list.json`、`p1-summary.json`、`p2-summary.json`、`domain-after-p1.json`、
`domain-after-p2.json`、`host-boot1.log`、`host-boot2.log`、`p1-console.txt`、`p2-console.txt`。

## 3. D 可重试性（实测）
- 故意失败：`team.create {rootSessionId:w6-d-retry, blueprintId:does-not-exist-xxx}` →
  HTTP 200（wire）× 外层 `ok:false` / `code:"MALFORMED_DTO"` / `details.reason:"domain-error"`；
  内层 `details.cause.code:"MALFORMED_DTO"`、`cause.details.reason:"blueprint-not-found"`、
  message `blueprint not found in catalog: does-not-exist-xxx`。**不是** `internal-error`。
- 失败后：`w6-d-retry` 不在 `team.listRoots`，`team_domain` 无 TeamSession 行；`operations` 中
  `PREPARED` = 0；`sessions/` 目录数 1→1，无新增孤儿 child session。
- 同 root 重试：`team.create {rootSessionId:w6-d-retry, blueprintId:r169-legacy-plain}` →
  HTTP 200 `ok:true`、`path:"fresh-root"`、leaderRow 落盘，`listRoots` 中 `live:true`；
  `PREPARED` 仍为 0。
- 证据：`d-failure-retry.json`、`domain-after-p1.json`。

## 4. E 根列表 / revive（PASS）
- 重启后 3 个根全部 `live:true`；`team-root` 由 anchor 路径起，两个非 anchor 根各有一条
  `ISSUE #826: revived durable Team root '<id>' in-process (live Leader + team tool surface)`。
- 无 `COLD` 行、无 `BOOT_FAILED` / `bootstrap FAILED`；`catalog.list` 仍 200/5 蓝图 current。
- 证据：`host-boot2.log`、`boot2-01-list-roots.json`、`p2-summary.json`。

## 5. J 补救话端到端（最后跑；变体 A；PASS）
命令（原样）：
```
bash .artifacts/r179/check-remedy-180.sh r181-w6 tests/deepseek-harness-test-use 3235 A .artifacts/r181/fleet/evidence
```
结果：`REMEDY-E2E r181-w6 variant=A ok=True`，12/12 逐条 PASS（含 boot3 恢复、两现场文案、
不把逻辑表名当路径、不声称 unit 无数据）。逐 boot：
- boot1：首次起停，生成 10 stamps，rows=3,5,3。
- boot2：构造“只留 2 个 stamp + 删 sessions”的现场后启动 → `bootstrap FAILED`：
  `schema_meta stamp for store 'member_instances' is missing (partial create or corruption)`；
  `REMEDY:` 同时含「If this home has never run a Team … delete …」与
  「If a Team DID run … do not delete it …」。`fail_seen=1 remedy_seen=1`。
- boot3：按“删”建议删 unit 后启动 → HTTP 有响应、`bootstrap FAILED` 0 条、stamps 恢复 10、rows=1,2,2。
- boot4：变体 A 跳过。
- 注意（诚实边界）：本世界在 J 之前已建过队；驱动 A 的故障是“从真实 unit 只留 2 stamp 并删整个
  sessions 目录”，等价于首次启动被打断的现场，但并非真正未跑过团队的全新 home。12/12 判定仍成立。
- 证据（驱动写）：`.artifacts/r181/fleet/evidence/r181-w6-remedy-A/00-RESULT.json`、
  `diagnosis.txt`、`host-1.log`、`host-2.log`、`host-3.log`、`port-final.txt`、`selfcheck-token.txt`。

## 6. 未测 / 边界
- B（两套 preset）、F（boot 窗口 create）、G（坏蓝图）、H（anchor COLD）、I（其余具名错误码）
  未在本 lane 分配，未执行，不算 PASS。
- 本 lane 未修改任何仓库源码/脚本/文档；未 git 操作；只写世界目录与证据目录。
- 收工端口：3235 `curl=000`、`ss` 无监听、无 `dsh web --port 3235` 进程。
- token 自检：`grep -rE 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}'` 对两证据目录无命中；
  驱动 `selfcheck-token.txt` = clean。

## 7. 证据清单（绝对路径）
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w6/`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w6-remedy-A/`
