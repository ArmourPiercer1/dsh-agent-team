# 世界测试员简报（v0.3.0-trial.40 舰队，六世界并行）

你是**使用方测试员**，不是开发者。目标只有一个：**在真实世界里把产品用坏**，把坏在哪、怎么坏的，按可复现的方式交回来。

这一版 `.40` **只改了启动失败时的补救话文本**（见第七节 J），代码路径、wire、错误码都没有变。所以你这轮的任务是：在 **`.40` 装出来的字节**上，把 `.34`/`.35` 修过的那四条用户报错（#838 / #831 / #839 / #826 残留）**回归一遍**——确认新版本没把它们弄回去——并且让其中两个世界**独立复现** `.40` 的补救话端到端（J）。

## 一、环境（你的世界）

把下面占位符换成你自己那份：

- 世界目录 `$W` = `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/<WORLD>`
- 宿主 `<HOST>`：`rc2` = DSH 0.2.0-rc.2；`rc5` = DSH 0.2.2-rc.5（真实用户宿主）
- 端口 `<PORT>`；启动脚本 `.artifacts/r169/boot-<WORLD>.sh`（**先读它**，不要自己拼启动命令）
- 蓝图目录 `$W/blueprints`（4 份：`r169-deny-officer.yaml`、`r169-deny-broad.yaml`、`r169-complex-perm.yaml`、`r169-legacy-plain.yaml`）
- 证据目录 `.artifacts/r181/fleet/evidence/<WORLD>/`（**只写这里**）
- 仓库根 = `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`

## 二、铁律（违反一条，本轮证据作废）

1. **不许改任何仓库源码**（`packages/**`、`scripts/**`、`docs/**`、`.agents/**` 只读）。你只写你世界目录内、你的证据目录内。**不许** `git add/commit/push/tag/merge/checkout`。
2. **不许碰** `:3080`、`~/.dsh`、`~/.bsk`、别的世界。不许装/换 DSH 版本。
3. 证据**必须脱敏**：`?token=`、`lt-v1-…`、API key 一律 `token=<redacted>`。key 只能用 `set -a; . /home/armourpiercer/projects/dsh-agent-team/.env; set +a`（boot 脚本已做），**不许 echo**。
4. **UNKNOWN / 环境缺失 / 跳过 一律不算 PASS**。没跑到的写"没跑到，原因 X"。
5. 收工前**必须停掉你起的宿主**，端口回到 `000`。
6. **一次 bash 调用里跑完整条流程**（起宿主 → 等就绪 → 探接口 → 关宿主 → 查端口），不要让宿主悬在两次调用之间。长流程放到你证据目录的脚本里，一条 `bash` 调一次 `run-once.sh`。
7. 每份证据写盘后自查 token 泄漏：`grep -rE 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' <你的证据目录>` 必须无命中（除了 `token=<redacted>`）。

## 三、认证与探接口（照抄，只换端口/token）

1. 起宿主：`LOG=$WT/.artifacts/r181/fleet/evidence/<WORLD>/host.log`；`bash .artifacts/r169/boot-<WORLD>.sh > "$LOG" 2>&1 &`
2. 等 URL：`grep -o 'http://127.0.0.1:<PORT>/?token=[A-Za-z0-9._~-]*' "$LOG" | head -1`（**注意**：URL 里是 `?token=`，把它拆成 `TOKEN`）
3. 就绪判据：`POST http://127.0.0.1:<PORT>/api/agentPresets/list` 带 `Authorization: Bearer $TOKEN` 返回 200。
4. 团队面：`POST http://127.0.0.1:<PORT>/team-remote`，body `{"method":"<方法>","params":{…}}`（vNext 远程协议，`.33` 的世界里都是这么打的；先打 `catalog.list` 确认通）。
5. 关宿主：`kill -TERM <pid>`，等 3 s，再确认 `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:<PORT>/` = `000`，并 `ss -ltnp | grep :<PORT>` 无输出。

## 四、测试项（A–E 回归 + F–I 回归 + J 本轮改动；每条都要有结论）

### A. 装出来的身份
- `$W/profiles/web/node_modules/dsh-agent-team/package.json` 的 `version` 是否 = `0.3.0-trial.34`。
- 启动日志里 `[dsh-agent-team] registered N bundled team skill(s)` 路径是否指向 `$W/profiles/web/node_modules/dsh-agent-team`（**不是**仓库 symlink）。
- 启动日志里 `remote mount: MOUNTED channel=/team-remote`（headless 组合下可能是 SKIPPED，照实写）。

### B. 两套 preset 可用（回归，别退化）
- `POST /api/agentPresets/list`：`team-standard` / `team-cordis` **不得**出现 `broken`（rc5 上该字段存在；rc2 上若整个响应没有 `broken` 字段，写"无该字段"，**不要**写成"broken: null"）。
- `POST /api/agentPresets/read` payload `{"agentPreset":"team-standard"}`：行数、是否含 `tool-schedule`/`tool-office` 行、该行是否带宿主包守卫（`disabled: !!js ctx.get('pluginPackages')?...`）。team-cordis 同样读一次。

### C. 建队（回归 + #838 的 deny×binding 修复）
对 4 份蓝图逐个 `team.create`，**每份都用新铸的 `rootSessionId`**：
```json
{"method":"team.create","params":{"rootSessionId":"<新 id>","blueprintId":"<id>","workspace":"<绝对路径>"}}
```
- `r169-deny-officer.yaml` 是 #838 的关键回归：它 `builtinToolDeny` 掉 `write/edit/read_image` **并且**绑定 `dsh.fs/write`。`.31/.32` 会以 `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED … BINDING_OWNER_UNRESOLVED` 失败。**`.40` 必须建队成功、Officer 必须 `CREATED`**。失败就抄完整错误链（外层码 + `details.cause` 全链）。
- 其余三份也必须 SUCCESS。
- 成功后读耐久域 `$W/storages/team_domain.json`（parquet/json？先 `find $W -name 'team_domain*'`；`.33` 世界是 `$W/storages/team_domain.json`，结构是 `tables.<name>.<key>` 字符串）：`team_sessions` 有记录、成员含 Leader + Officer、`operations` 全部 `COMMITTED`（**不得**残留 `PREPARED`）。

### D. 建队失败时的可重试性
任何失败：root 会话是否保留、同一 root 重试是否成功、是否留孤儿 child session、是否留 `PREPARED` operation。

### E. `team.listRoots` / 面板只读面（`team.listRoots` 或 `team.list` 之类根列表方法，先 `catalog.list` 通后探一下方法名；方法不存在就写 UNKNOWN）
- 手工重启一次宿主后：已建 root 是否被 revive（日志 `ISSUE #826: revived durable Team root`），`live` 字段是否为真。

---

### F. 【回归 1 / #838】boot 窗口内 `team.create` 必须成功 ← 首要
复现旧故障：宿主**刚起来、还没就绪**时立刻发 `team.create`，`.33` 会返回 HTTP 200 `internal-error`（`details.reason=runtime-not-ready`），错误码被吞成 `internal-error`。
`.34` 的修法是 boot 就绪等待有上界（10 s）；`.40` 没有动这里。**正确行为**：在启动后**立刻**（不等就绪）发 `team.create`，请求最多等 ~10 s，然后**成功**建队；**不得**返回 `internal-error / runtime-not-ready`。
做法：
1. 起宿主后**立刻**（同一 shell，不等 URL，或拿到 URL 后 0.2 s 内）用 `curl -m 20` 发 `team.create`（新 root + `r169-deny-officer`）。
2. 记录：HTTP 码、响应体里的 `code`/`details.reason`、耗时秒数；再查该 root 是否真的建成（`team.listRoots` 或耐久域里有 TeamSession、无 `PREPARED`）。
3. 至少重复 2 次（两次不同 root）。
- 判定：`SUCCESS`（≤10 s 内建队完成、无残留）= PASS；`internal-error/runtime-not-ready` 或超时 = FAIL，把原文抄下来。

### G. 【回归 2 / #838】坏蓝图必须"列出来 + 带原因"，不许整表失败
`.33` 之前的毛病：`catalog.list` 只做身份级读取，坏文档看起来 `current`，只有 `catalog.get` 时才失败；或者整表读取失败。
做法（在 `$W/blueprints` 里放一份故意坏的，**这是世界内文件，允许**）：
1. 复制一份 `r169-legacy-plain.yaml` 为 `r181-broken.yaml`，把里面某处 `permissions` 资源改成非法值（例如 `{kind: value, path: /tmp}`，`kind` 只允许 `exact|subtree|any`）。
2. 重启宿主（或等 catalog 重扫；不确定就重启）。
3. `catalog.list`：**必须整体成功**；返回里应有该蓝图的记录，`revisionStates[]` 至少一条 `migrationState: "unreadable"` 且 `broken` 是非空字符串（宿主自己的原因）。4 份好蓝图仍应是 `migrationState: "current"`。
4. `catalog.get` 该蓝图：应被拒绝，记录外层码（期望 `TEAM_BLUEPRINT_FILE_UNREADABLE` 或同类可读码；**不许**是 `internal-error`）。
- 判定：三小条都满足 = PASS。任何一条不满足 = FAIL + 原文。

### H. 【回归 3 / #831】anchor 的 Session 日志丢了，boot 仍要活
旧行为：anchor（宿主自己 boot 的那个 durable team root）的 Session log 被删 → `bootAttempt()` 直接 `BOOT_FAILED`，整个宿主起不来。
做法：
1. 先正常 boot 一次，`team.listRoots` 拿全部 `kind=team-root` 的 root（含世界自带 trial root = anchor）。找出 **anchor**：`$W/storages/session_bindings.json`（或 `find $W -name 'session_bindings*'`）里 `kind: team-root` 的最早一条，或 boot log 里 revive 列表**之外**的那个。
2. 关宿主。删掉 anchor 的 Session 日志文件：`$W/sessions/<anchorSessionId>*.jsonl`（zstd 压缩的，一样删）。**只删这一个**。
3. 重启宿主：`/team-remote` 必须能响应（`catalog.list` 200），`team.create` 必须能成功建一个新队，启动日志应出现 `ISSUE #838: the anchor Team root ... is COLD (session-persistence-not-found ...)` 而不是 `BOOT_FAILED`；`team.listRoots` 里该 anchor 应显示 cold（`TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE` / `session-persistence-not-found`）。
- 若你**无法**确信哪个是 anchor：不要乱删别人的 root。改为删一个你自己刚建的 root 的 session log 测 #826 非 anchor 路径，并如实写 "anchor 未定位，H 只测了非 anchor 路径"。
- 判定：boot 活 + create 成功 + 日志有 COLD 行 = PASS。

### I. 【回归 4 / #839】插件层拒绝必须给**自己的**码，不许降级成 `internal-error`
远程不变量：不在 `REMOTE_BACKING_ERROR_CODES` 闭集里的码会被降级成 `internal-error: internal error in remote handler`。`.34` 补了 7 个码（`.40` 没有动错误码表），其中与你能触发相关的：`TEAM_BLUEPRINT_DIR_UNREADABLE`、`TEAM_BLUEPRINT_FILE_UNREADABLE`、`TEAM_BLUEPRINT_REVISION_DUPLICATE`、`TEAM_BLUEPRINT_REVISION_FROZEN`、`TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE`、`TOOL_DENY_SURFACE_UNAVAILABLE`、`TOOL_DENY_UNKNOWN_NAME`。
能稳定触发的三个，逐个做：
1. **G 里那份坏蓝图**：`team.create` 用 `blueprintId` 指向它 → 期望 `TEAM_BLUEPRINT_FILE_UNREADABLE`（**不是** `internal-error`）。
2. **不存在的 blueprintId**（`does-not-exist-xxx`）→ 记录实际码（已知缺口：可能仍是 `MALFORMED_DTO`；**照实写**，别当 PASS）。
3. **目录不可读**：给 `$W/blueprints` 之外再传一个不存在的目录？若 `team.create` 有 `blueprintDir`/工作区参数能触发 `TEAM_BLUEPRINT_DIR_UNREADABLE` 就试；触发不了写 UNKNOWN。
- 判定：每个能触发的场景，错误码 = 上述具名码（含 `details.cause`）而非 `internal-error` = PASS。

### J. 【本轮唯一改动 / #838】`.40` 的补救话端到端（用现成驱动，别自己写）

`.39` 的补救话是**错的**：它对 baseline stamp 缺失一律说「这个 unit 还没建完、没有团队数据，删掉安全」，而实测这种 home 可能还持有真实行；按那句话删掉 unit 后 anchor `team-root` 还在，此后每次 boot 都死在 `SessionAlreadyExistsError` 且无提示。`.40` 改成：两种现场都写明 + 给 anchor 冲突单独一条补救话。**它是提示，不是自动修复。**

驱动（只接受一个世界，自己会起停宿主、自己脱敏）：

```bash
bash .artifacts/r179/check-remedy-180.sh <WORLD> <HOSTDIR> <PORT> <A|B> .artifacts/r181/fleet/evidence
```

- `<HOSTDIR>`：rc2 = `tests/deepseek-harness-test-use`；rc5 = `tests/deepseek-harness-next`
- 变体 **A**（首次启动被打断的 home）：boot2 必须失败并打出**同时含两种现场**的补救话；boot3 按"删"的建议走，宿主必须**干净起来**（HTTP 有响应、0 条 `bootstrap FAILED`、stamp 补齐）。
- 变体 **B**（跑过团队、丢一个 stamp 的 home）：boot2 的补救话必须**禁止**删可能带行的 unit；boot3 恢复副本后必须干净启动且行数仍是 `2,3,2`；boot4 硬删 unit 后必须命中 `SessionAlreadyExistsError` **并且**打出 anchor 补救话（点名 `team-root`、`sessions` 根、两条出路、不要删 session 存储）。
- 判定：驱动输出的 `REMEDY-E2E ... ok=True` 且逐条 PASS。**驱动打印 `ok=False` 时不要改判**，把 FAIL 行和你的观察照抄回来；如果 FAIL 的原因是驱动本身（例如它在宿主还没起来时就判结论），写成 `UNKNOWN: 驱动问题` 并说明。
- **J 必须放在最后**：它会把世界改坏（删/恢复 unit、boot 四次）。做完 J 之后不用管世界状态，但**端口必须回到 000**。

## 五、交付格式（固定，中文，≤40 行）

```
世界 <WORLD>（<HOST>，端口 <PORT>）
A 身份：PASS/FAIL + 一句证据
B preset：PASS/FAIL + 两套 preset 的 broken 状态原文（无该字段就写"无该字段"）
C 建队：逐蓝图一行 `<蓝图> → SUCCESS(成员 N, operations 全 COMMITTED) | FAIL(<外层码> ← <内层码>)`
D 可重试性：<只写你实际看到的>
E 根列表/revive：PASS/FAIL/UNKNOWN + 一句
F boot 窗口 create：PASS/FAIL + HTTP 码/码名/耗时（两次）
G 坏蓝图：PASS/FAIL + catalog.list 里该条的 migrationState/broken 原文 + catalog.get 的码
H anchor COLD：PASS/FAIL/UNKNOWN(未定位) + boot 是否活 + 日志关键行
I 具名错误码：逐场景 `<场景> → <码>`；降级成 internal-error 的标 FAIL
J 补救话：PASS/FAIL + 变体（A/B）+ 逐 boot 一行（boot1/boot2/boot3/boot4 的关键观察）
停宿主：端口 <PORT> → <000/其他>
UNKNOWN：<逐条，没有就写"无">
证据：<你写下的文件绝对路径列表>
```

任何一条没把握，就在对应行写 `UNKNOWN: 我没验证到 X`。**不要为了让报告好看把没跑的写成 PASS。**

---
