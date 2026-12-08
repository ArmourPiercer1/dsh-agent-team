# r181-w2 世界测试报告（使用方测试员）

世界 r181-w2（rc2 = DSH 0.2.0-rc.2，端口 3231），宿主版本 `0.3.0-trial.40`。
蓝图为世界自带 4 份；额外坏蓝图 `r181-broken.yaml` 由 `r169-deny-broad.yaml` 复制并改 `permission resource.kind: subtree → value`
（`r169-legacy-plain.yaml` 没有 permissions 块可改，故换用带 permissions 的蓝图承载同一非法值场景）。

## 结果

- A 身份：PASS。installed package version=`0.3.0-trial.40`；`boot-remedy.js` 中 `grep -c 'Do NOT delete it'`=1；
  boot 日志：`[dsh-agent-team] remote mount: MOUNTED channel=/team-remote`；
  `registered 2 bundled team skill(s) from .../tests/homes/r181-w2/profiles/web/node_modules/dsh-agent-team/.agents/skills`（世界内 node_modules，非仓库 symlink）。
- B preset：PASS。`agentPresets/list` 响应顶层**无 `broken` 字段**（条目键仅 `id,order,isDefault`）；
  `agentPresets/read` team-standard=99 行（L32 `- id: tool-schedule`、L97 `- id: tool-office`，两行均带
  `disabled: !!js ctx.get('pluginPackages')?.packageOf(...) === undefined` 守卫）；team-cordis=96 行
  （L32 tool-schedule 带同款守卫；无 tool-office 行）。
- C 建队：4/4 SUCCESS（每份新 root，绝对 workspace）：
  - r169-deny-officer → SUCCESS（成员 2：Leader + Officer `CREATED`）
  - r169-deny-broad → SUCCESS（成员 2：Leader + Officer `CREATED`）
  - r169-complex-perm → SUCCESS（成员 2：Leader + Worker `CREATED`）
  - r169-legacy-plain → SUCCESS（成员 1：仅 Leader）
  耐久域（J 前真实 unit 备份）：team_sessions=7、member_instances=13、operations=6，phase 全 `COMMITTED`，`PREPARED`=0。
- D 可重试性：全程无失败，未触发重试；未观察到孤儿 child session，也未观察到 `PREPARED` 残留。
- E 根列表/revive：PASS。手工重启后 host2.log 出现 6 条
  `ISSUE #826: revived durable Team root '<root>' in-process (live Leader + team tool surface)`；
  `team.listRoots`（v3）返回 7 个 root（含 anchor `team-root`/trial-team），`live` 全为 true。
- F boot 窗口 create：PASS。token 出现后 0.2 s 内并发发两次 `team.create`（r169-deny-officer，两个新 root）：
  均 HTTP 200、`result.ok=true`、无 `internal-error`/`runtime-not-ready`；两次合计墙钟 777 ms；两 root 之后 `live=true`。
- G 坏蓝图：PASS（list 面）。`catalog.list` 整体 200/ok；`r181-broken` 的 revisionState 为
  `{"broken":"permission resource $.leader.capabilities.permissions.allow[0].resource.kind must be one of exact | subtree | any, got \"value\" (source: r181-broken.yaml)","migrationState":"unreadable"}`；
  4 份好蓝图（+trial-team）均 `migrationState: current`。`catalog.get` 该文件被拒绝，外层码 `MALFORMED_DTO`（非 internal-error）。
- H anchor COLD：UNKNOWN：没跑到（时间不足；且 J 已按要求最后重置世界，未删 anchor session log）。
- I 具名错误码：
  - 语义坏蓝图 `team.create` → `MALFORMED_DTO`（非 internal-error，但**不是**期望的 `TEAM_BLUEPRINT_FILE_UNREADABLE`）→ 按具名码判定 FAIL
  - 不存在 blueprintId → `MALFORMED_DTO`（已知缺口，照实记录）
  - 目录不可读 → UNKNOWN（team.create v2 闭集无 blueprintDir 参数，未能构造）
- J 补救话：PASS。变体 A，驱动输出 `REMEDY-E2E r181-w2 variant=A ok=True`，12/12 PASS：
  - boot1：建出 10 stamp 的真实 unit（rows=7,13,7）
  - boot2：fail_seen=1 / remedy_seen=1；诊断 `schema_meta stamp for store`；补救话同时含
    “If this home has never run a Team … delete … team_domain” 与 “If a Team DID run … do not delete it”，
    使用真实路径 `<world>/storages/team_domain`，不含逻辑表路径，不声称“holds no Team data yet”
  - boot3：http_up=1、recovered=1、`bootstrap FAILED`=0、10 stamp 补齐（rows=1,2,2）
- 停宿主：端口 3231 → 000（`ss` 无监听；末次 curl exit 28 是端口已关导致的超时，非残留）。

## 证据
- `.artifacts/r181/fleet/evidence/r181-w2/`（host.log、host2.log、host-B.log、host-G.log、A/B/C/E/F/G/I 各响应 JSON、`C-domain-summary.txt`、`J-00-RESULT.json`、`selfcheck-token.txt`、脚本）
- `.artifacts/r181/fleet/evidence/r181-w2-remedy-A/`（J 驱动自写：00-RESULT.json、host-1/2/3.log、diagnosis.txt、team_domain.real.json、port-final.txt）
- token 自查：`TOKEN SELF-CHECK: clean`（`?token=`/`lt-v1-`/`dsh-auth-` 均已脱敏）。
