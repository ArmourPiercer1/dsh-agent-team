# r181-w4 用户侧测试报告（DSH 0.2.0-rc.2，端口 3233，v0.3.0-trial.40）

生成时间：2026-12-06 13:25 +08:00
世界目录：`tests/homes/r181-w4`；宿主：rc2（0.2.0-rc.2）；证据目录：`.artifacts/r181/fleet/evidence/r181-w4/`

```
世界 r181-w4（rc2，端口 3233）
A 身份：PASS — 装出 version=0.3.0-trial.40；boot-remedy.js `grep -c 'Do NOT delete it'`=1；skills 路径指向 homes/r181-w4/profiles/web/node_modules/dsh-agent-team；`remote mount: MOUNTED channel=/team-remote`
B preset：PASS — presets/list 无 broken 字段（team-standard/team-cordis 仅 id/order/isDefault，故"无该字段"）；team-standard 100 行、tool-schedule/tool-office 各带 `disabled: !!js ctx.get('pluginPackages')?...` 守卫；team-cordis 97 行、tool-schedule 带守卫、无 tool-office 行
C 建队：r169-deny-officer → SUCCESS(成员 2: leader+officer CREATED, operations 全 COMMITTED)
         r169-deny-broad → SUCCESS(成员 2: leader+officer CREATED, operations 全 COMMITTED)
         r169-complex-perm → SUCCESS(成员 2: leader+worker CREATED, operations 全 COMMITTED)
         r169-legacy-plain → SUCCESS(成员 1: leader, operations 全 COMMITTED)
D 可重试性：坏蓝图 create 失败后同 root 换合法蓝图重试成功（HTTP 200 ok=true）；operations 0 条 PREPARED；失败 root 是否留孤儿 child session 未单独核（见 UNKNOWN）
E 根列表/revive：PASS — 正常重启后 4 个自建 root 各打 `ISSUE #826: revived durable Team root ...`，team.listRoots 全部 live=true；anchor team-root 亦 live=true
F boot 窗口 create：PASS — F1 HTTP 200 / 1.08 s / 启动后 3.33 s（早于就绪）成功；F2 HTTP 200 / 1.04 s / 3.06 s 成功；无 internal-error/runtime-not-ready，durable 建根、ops COMMITTED、PREPARED=0
G 坏蓝图：PASS — catalog.list HTTP 200 整体成功；r181-broken 的 revisionStates[0] = `migrationState:"unreadable"`, `broken:"permission resource $.leader.capabilities.permissions.allow[1].resource.kind must be one of exact | subtree | any, got \"value\" (source: r181-broken.yaml)"`；4 份好蓝图仍 current；catalog.get 拒绝码=MALFORMED_DTO（非 FILE_UNREADABLE，但非 internal-error）
H anchor COLD：PASS — anchor=`team-root`（session_bindings 最早 kind=team-root）；只删其 sessions 目录后 boot 存活（HTTP up、catalog.list 200、team.create 新队成功）；日志 `ISSUE #838: the anchor Team root 'team-root' is COLD (session-persistence-not-found ...)`，无 BOOT_FAILED；listRoots 该行 live=false + `TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE`/session-persistence-not-found
I 具名错误码：坏蓝图 create → MALFORMED_DTO（FAIL，期望 TEAM_BLUEPRINT_FILE_UNREADABLE）；不存在 blueprintId → MALFORMED_DTO（已知缺口，照实记）；目录不可读 → UNKNOWN（未触发）
J 补救话：PASS — 变体 A，驱动 `REMEDY-E2E r181-w4 variant=A ok=True`，12/12 PASS；boot1 stamps=10 rows=9,16,8；boot2 bootstrap FAILED + REMEDY 同时含两种现场；boot3 http_up=1、0 条 bootstrap FAILED、unit 重新补齐；boot4 变体 A 跳过
停宿主：端口 3233 → 000
UNKNOWN：I.3 `TEAM_BLUEPRINT_DIR_UNREADABLE` 无可触发入口；D 的孤儿 child session 未核；无其他
证据：/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w4/
```

## 补充观察（不算改判）

- 简报 A 节文字写的是 `0.3.0-trial.34`，但本世界实际装的是 `0.3.0-trial.40`（与委派说明一致）；按实际字节记 .40。
- 建队成员数按耐久域 `member_instances` 计：team.create 只预建 Leader + 需 review 的 Officer（或首个 member）；其它模板未预建，未观察到失败。
- `catalog.get` 与 `team.create` 对坏蓝图都返回 `MALFORMED_DTO`（含细节 cause/path/sourceName），是可读具名码但**不是** .34 补入闭集的 `TEAM_BLUEPRINT_FILE_UNREADABLE`；按 I 的判定记 FAIL。
- J 驱动运行后世界被重置/删除 unit，故 D 的孤儿 session 检查窗口已过；报告按已观测内容写。

## 关键证据文件

- `host.log` / `host2.log` / `host3.log` / `hostF1.log` / `hostF2.log` / `hostG.log`
- `team.listRoots.raw.json`、`team.listRoots.host2.json`、`team.listRoots.host3.json`
- `H-bindings-order.txt`、`H-anchor-id.txt`、`H-paths-before-delete.txt`、`H-paths-after-delete.txt`、`H-cold-markers.txt`
- `A-identity.txt`、`presets-list.raw.json`、`preset-team-standard.json`、`preset-team-cordis.json`
- `create-*.json`、`team_domain.after-create.json`、`C-summary.txt`、`GI-operations.txt`
- `G-catalog-list.json`、`G-catalog-get-broken.json`、`I-create-broken.json`、`I-create-nonexistent.json`
- `J-driver.out`；驱动证据目录 `../r181-w4-remedy-A/`（`00-RESULT.json`、`host-1..3.log`、`diagnosis.txt`）
