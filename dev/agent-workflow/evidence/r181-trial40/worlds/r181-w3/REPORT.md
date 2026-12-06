# r181-w3 使用方测试报告（HOST rc5 / DSH 0.2.2-rc.5 / port 13093）

运行时间：2026-12-06 13:23–13:26 +08:00。世界：tests/homes/r181-w3。安装版本：0.3.0-trial.40。
所有请求经 `POST /team-remote/<method>` 的 client-request 信封；认证走 launch URL 换取的 browser cookie。token 已脱敏。

## A 身份 — PASS
- `profiles/web/node_modules/dsh-agent-team/package.json` → `version: 0.3.0-trial.40`。
- `boot-remedy.js` 位于世界自己的 node_modules 内，`grep -c 'Do NOT delete it'` = 1（≥1）。
- 启动日志：`registered 2 bundled team skill(s) from .../tests/homes/r181-w3/profiles/web/node_modules/dsh-agent-team/.agents/skills`（世界安装副本，不是仓库 symlink）；`remote mount: MOUNTED channel=/team-remote`。
- 证据：A-identity.txt、A-boot-lines.txt、host.log。

## B preset — PASS（但本宿主响应里没有 broken 字段）
- `agentPresets/list` HTTP 200；`team-standard` / `team-cordis` 条目只有 `{id, order, isDefault}`，**无 `broken` 字段**。
- `agentPresets/read` 均 ok=true：team-standard 100 行，含 tool-schedule 与 tool-office 行，两行都带 `disabled: !!js ctx.get('pluginPackages')?.packageOf(...) === undefined` 守卫；team-cordis 97 行，含 tool-schedule 行（同样带守卫），**没有 tool-office 行**。
- 证据：presets-list.json、preset-team-standard.json、preset-team-cordis.json。

## C 建队 — PASS（4/4）
同一已注册 workspace（`.../tests/homes/r181-w3/trial-workspace`），每个新 root：
- r169-deny-officer → SUCCESS（durable 成员 leader,Officer；operations COMMITTED）
- r169-deny-broad → SUCCESS（leader,Officer；COMMITTED）
- r169-complex-perm → SUCCESS（leader,Worker；COMMITTED）
- r169-legacy-plain → SUCCESS（leader；COMMITTED）
- team_domain：team_sessions=5（anchor team-root + 4），member_instances=9，operations=4 全部 `COMMITTED`，`PREPARED`=0。
- #838 关键回归：deny-officer 的 `builtinToolDeny`+`dsh.fs/write` 绑定不再触发 REVIEW_OFFICER_NOT_ADMITTED，Officer 已 CREATED（domain 行与 create 返回 durable 均可证）。
- 证据：team.create-r169-*.json、C-create-summary.txt、team_domain.after-create.json、C-durable-summary.txt、team.listRoots.json。

## D 可重试性
4 份全部首建成功，本轮没有失败请求，因此重试/保留 root/孤儿 child/PREPARED 路径未触发（未观测，不作 PASS）。

## E 根列表/revive — PASS
重启宿主后 `/team-remote` 正常；`team.listRoots` 返回 5 个 root（4 个新建 + anchor team-root），全部 `live=true`；host-3.log 有 4 条 `ISSUE #826: revived durable Team root ...`。
证据：E-team.listRoots.json、E-summary.txt、E-revive-lines.txt、host-3.log。

## F boot 窗口 create — UNKNOWN
未执行（本轮优先级 A/G/I/C）；无证据，不判 PASS。

## G 坏蓝图 — PASS（附注：catalog.get 的码不是专用码）
- 生成 `tests/homes/r181-w3/blueprints/r173-broken.yaml`：复制 r169-complex-perm（该文件才有 `permissions` 资源；r169-legacy-plain 没有 permissions 资源块），blueprintId 改为 r173-broken，第一条 allow 的 `resource.kind: subtree` → `value`。
- 重启后 `catalog.list` HTTP 200 整体成功；`r173-broken@1 migrationState=unreadable`，`broken="permission resource $.leader.capabilities.permissions.allow[0].resource.kind must be one of exact | subtree | any, got \"value\" (source: r173-broken.yaml)"`。
- 4 份好蓝图（+ trial-team）都仍是 `migrationState=current`。
- `catalog.get` 该蓝图被拒绝：外层码 `MALFORMED_DTO`（可读、非 internal-error，但**不是** `TEAM_BLUEPRINT_FILE_UNREADABLE`），details.cause 保留同一解析消息。
- 证据：G-broken-file-line.txt、catalog.list.json、G-catalog-extract.txt、catalog.get-broken.json、G-catalog-get-http.txt、host-2.log。

## H anchor COLD — UNKNOWN
未执行（本轮未定位/删除 anchor 的 Session 日志）。

## I 具名错误码 — FAIL（场景 1 未给专用码）/ 场景 3 UNKNOWN
- 坏蓝图 `team.create` → 外层 `MALFORMED_DTO`（cause 同 G，可读、未降级 internal-error），**不是**期望的 `TEAM_BLUEPRINT_FILE_UNREADABLE`。
- 不存在的 blueprintId `does-not-exist-xxx` → `MALFORMED_DTO`（message: `blueprint not found in catalog`），已知缺口感照实记录。
- 目录不可读 `TEAM_BLUEPRINT_DIR_UNREADABLE`：`team.create` v2 的封闭参数只有 rootSessionId/blueprintId/blueprintRevision/workspace，没有 blueprintDir 参数；无法从 wire 触发 → UNKNOWN。
- 证据：I-team.create-broken.json、I-team.create-missing.json、I-codes.txt、I-create-*-http.txt。

## J 补救话 — UNKNOWN
未运行 `.artifacts/r179/check-remedy-180.sh`（该驱动会四次起停并删/恢复 unit，本轮未授权优先项）。端口已归零。

## 停宿主
13093 → `000`（curl final=000；`ss -ltnp` 无该端口）。

## 脱敏自查
`grep -rE 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' .` 仅命中 `token=<redacted>`，无真实 token 残留。

## 证据文件（绝对路径）
- /home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r181/fleet/evidence/r181-w3/host.log
- .../host-1.log、host-2.log、host-3.log
- .../A-identity.txt、A-boot-lines.txt
- .../presets-list.json、preset-team-standard.json、preset-team-cordis.json
- .../team.create-r169-deny-officer.json、team.create-r169-deny-broad.json、team.create-r169-complex-perm.json、team.create-r169-legacy-plain.json
- .../C-create-summary.txt、team_domain.after-create.json、C-durable-summary.txt、team.listRoots.json
- .../catalog.list.json、G-catalog-extract.txt、catalog.get-broken.json、G-catalog-get-http.txt
- .../I-team.create-broken.json、I-team.create-missing.json、I-codes.txt
- .../E-team.listRoots.json、E-summary.txt、E-revive-lines.txt
- .../port-final.txt
