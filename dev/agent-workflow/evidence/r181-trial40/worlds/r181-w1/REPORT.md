# r181-w1 使用方测试报告（v0.3.0-trial.40 / rc5 / :13091）

世界 r181-w1（rc5，端口 13091）
A 身份：PASS + `package.json` version=`0.3.0-trial.40`；安装树 boot-remedy.js `grep -c 'Do NOT delete it'`=1（路径 `$W/profiles/web/node_modules/dsh-agent-team`，非仓库 symlink）；host.log `remote mount: MOUNTED channel=/team-remote`。
B preset：PASS + `agentPresets/list` 200，team-standard/team-cordis 均无 `broken` 字段（**无该字段**）；read 200：team-standard 100 行、含 tool-schedule(L32-34)/tool-office(L97-99) 两行且均带 `disabled: !!js ctx.get('pluginPackages')?.packageOf(...)` 守卫；team-cordis 97 行、tool-schedule 带守卫、**无 tool-office 行**。
C 建队：
  r169-deny-officer → SUCCESS（Leader+Officer CREATED，operations COMMITTED）root=de0265c9…
  r169-deny-broad → SUCCESS（Leader+Officer CREATED，COMMITTED）root=f471e319…
  r169-complex-perm → SUCCESS（Leader+Worker CREATED，COMMITTED）root=7772e71b…
  r169-legacy-plain → SUCCESS（仅 Leader，无 operation）root=e435d9e9…
  耐久域 `tables.team_sessions` 6 条、成员 11 条、operations 5 条且 phase 全 `COMMITTED`、PREPARED=0。
D 可重试性：本轮无 `team.create` 失败。唯一非 200 是 F 首次在 /team-remote 路由挂载前打到的 HTTP 405（fallback，未进入 create），未留 root/child/PREPARED；同 root 重试未做。
E 根列表/revive：PASS。重启后日志 `ISSUE #826: revived durable Team root` ×3（deny-broad/complex/legacy），后一次再 revive de0265…；`team.listRoots` 全部 `live=true`（含 anchor `team-root`）。
F boot 窗口 create：PASS（两次不同 root）。rep2：URL 后路由 492 ms 挂载，create HTTP 200 SUCCESS，耗时 950 ms，root=de0265c9…；rep3：470 ms，HTTP 200 SUCCESS，1009 ms，root=6c321c27…；无 `internal-error`/`runtime-not-ready`。附注：URL+116 ms 的第一次打点路由尚未挂载（405），故按路由挂载点触发。
G 坏蓝图：PASS（带码偏差）。catalog.list 整体 200；r181-broken `revisionStates=[{revision:1,schemaVersion:5,broken:"permission resource $.leader.capabilities.permissions.allow[0].resource.kind must be one of exact | subtree | any, got \"value\" (source: r181-broken.yaml)",migrationState:"unreadable"}]`；4 份好蓝图均 `current`；catalog.get 被拒，码 `MALFORMED_DTO`（可读，非 internal-error，但不是 TEAM_BLUEPRINT_FILE_UNREADABLE）。
H anchor COLD：UNKNOWN（未执行）。`session_bindings` 显示 anchor=`team-root`；为避免在 J 之前毁掉世界，未删其 session log，H 未测。
I 具名错误码：坏蓝图 team.create → `MALFORMED_DTO`（FAIL：非期望 TEAM_BLUEPRINT_FILE_UNREADABLE，但未降级 internal-error）；不存在的 blueprintId → `MALFORMED_DTO`（已知缺口，不当 PASS）；目录不可读 → UNKNOWN（team.create 无 blueprintDir 参数可触发）。
J 补救话：FAIL（驱动 `ok=False`，变体 B；唯一 FAIL 为 `boot3_restored_home_keeps_its_rows`：期望 2,3,2，实际 6,11,6；属驱动硬编码世界形状，**UNKNOWN: 驱动问题**，其余 15 项 PASS）。boot1 stamps=10 rows=6,11,6；boot2 `bootstrap FAILED: schema_meta stamp for store 'member_instances' is missing` + REMEDY 同时写明两种现场、点名 `tests/homes/r181-w1/storages/team_domain`、明说带行时 “do not delete it”；boot3 http_up=1 recovered=1 failures=0 rows=6,11,6；boot4 `SessionAlreadyExistsError` + anchor 补救话点名 `'team-root'`、`/sessions`、“Restore the unit…”、“Do not delete the session store…”。
停宿主：端口 13091 → 000（curl=000，ss 无监听；J 四次 boot 后亦 000）。
UNKNOWN：H（未执行，理由见上）；I-目录不可读（无法触发）；J 的 `boot3_restored_home_keeps_its_rows`（驱动硬编码 2,3,2 与本世界 6,11,6 不符，驱动问题）。
证据：
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1/host.log
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1/f-rep2.json
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1/f-rep3.json
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1/create-r169-deny-broad.json
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1/team_domain-after-f-rep3.json
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1/G-catalog-list.json
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1/I-create-broken.json
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1-remedy-B/00-RESULT.json
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1-remedy-B/diagnosis.txt
  /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w1-remedy-B/anchor-diagnosis.txt
