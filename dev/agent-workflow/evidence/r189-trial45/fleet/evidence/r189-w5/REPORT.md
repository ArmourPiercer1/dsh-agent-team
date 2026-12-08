# r189-w5 — FOCUSED-C 报告（trial.45 / 宿主 0.2.2-rc.5 / :13509）

- 世界：`r189-w5`，home `tests/homes/r189-w5`，插件 `dsh-agent-team@0.3.0-trial.45`，宿主 `0.2.2-rc.5`。
- 证据目录：`.artifacts/r189/fleet/evidence/r189-w5/`；GUI **未打开**（无 bsk，未做浏览器验证）。
- 环境注入：每命令前 `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY`。
- 夹具：`.artifacts/r189/fixtures/C-ask-unenforceable.yaml` **在本轮不存在**（`ls` 报 No such file or directory）。
  改用 `.artifacts/r188/fixtures/C-ask-unenforceable.yaml` 原字节复制到 `$DSH_HOME/blueprints/`，
  两者 sha256 完全一致：`24916254e2d25f9b69f84f6102b318f1975d4de871b1e3f7658623266acf7adc`（见 `C-fixture-sha256.txt`）；夹具未被修改。
- 世界启动：验收开始时 :13509 不在监听（`ss` 为空、boot pidfile 为陈旧值），按 `boot-r189-w5.sh` 重启后 200/303 登录成功；
  boot 日志见 `.artifacts/r189/logs/boot-r189-w5.log`（token 已 redact）。`catalog.list` 与 `catalog.get`（`r186.ask.unenforceable` rev 1）均 ok。
- `team.create`（蓝图 C）成功：root `session-003d545c-5182-4997-8ed8-d7a181d3a320`。

## 判决表

| 项 | 判决 | 依据 |
|---|---|---|
| C1 拒绝身份 | **PASS** | 外层 `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`；`details.cause.details.causeCode=MEMBER_ASK_UNENFORCEABLE`；`causeName=TeamServiceInstallError`；`providerCode=ACTIVATION_CHILD_SESSION_CREATION_FAILED` |
| C2 副作用为零 | **PASS** | `getProjection` 无目标实例（原始 members=1，仅 `leader`；worker=0）；`intervention.list.items=[]`；`/work/report.md` 与 workspace 下均不存在 |
| C3 账本收尾（核心） | **PASS** | 该 op `phase=FAILED`、`failureDiagnostic` 含 `MEMBER_ASK_UNENFORCEABLE`/`step 13`/`never created`、`childSessionId=null`；且当时账本无 PREPARED |
| C4 同 token 重放 | **FAIL（仅错误码断言）** | 实际外层 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`（期望 `TEAM_RUNTIME_OPERATION_FAILED`）；但 `details.cause.details.failureDiagnostic` 与 C3 字节相同、宿主日志无第二/任何 `TeamServiceInstallError`、账本无新行（2→2） |
| C5 新 token 重试 | **PASS** | `TK-2` 再次 `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + `MEMBER_ASK_UNENFORCEABLE`，新增一条 `FAILED` 行 |
| C6 配额未被吃掉 | **PASS** | 同蓝图第二个团队创建成功，`member.create` 仍被策略拒（非 `QUOTA_EXCEEDED`），新行 `FAILED` |
| C7 可重试仍留 PREPARED（防过度收口） | **PASS** | 正常 `trial-team` rev 4：team.create + `member.create`(TK-5) 同步成功（outcome executed，`inst-0t3dpw11w5tc`），该团队两条 op 均 `COMMITTED`，无 `PREPARED`；全账本 `PREPARED=none` |
| C8 孤儿子会话 | **记录（已知边界，不计 FAIL）** | 4 个孤儿，详见下节 |

## 用户加码：同一团队三次不同 requestToken + replay

| 请求 | requestToken | 外层码 | causeCode | 账本新行 | phase | 成员数 |
|---|---|---|---|---|---|---|
| TK-1 | `2256a3dd-2ccd-4bda-8e84-538af7c4e5f0` | `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` | `MEMBER_ASK_UNENFORCEABLE` | `op-0opy3vw11f10sx015c2su0rx` | FAILED | members=1(leader), worker=0 |
| TK-2 | `f90ee596-393b-433f-a5f5-6c20dd82f230` | `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` | `MEMBER_ASK_UNENFORCEABLE` | `op-0r812jl00dxhww141wiw309r` | FAILED | members=1(leader), worker=0 |
| TK-3 | `06ed1986-d59b-47b0-b5e5-0731f1b848c3` | `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` | `MEMBER_ASK_UNENFORCEABLE` | `op-0c9gkh10ojuxas0naqr330i4` | FAILED | members=1(leader), worker=0 |
| TK-1 原样重放 | 同上 TK-1 | `TEAM_RUNTIME_DURABLE_WRITE_FAILED`（**不是** `TEAM_RUNTIME_OPERATION_FAILED`） | 无 causeCode；diagnostic 在 `details.cause.details.failureDiagnostic` | 无新行（2→2） | — | members=1(leader), worker=0 |

三次均 `FAILED`（无一条 PREPARED）；三次都未生成目标实例。重放的 `failureDiagnostic` 与 C3 完全一致（sha256 相同）。
注意：投影原始成员数为 **1（leader 由 team.create 建立）**，并非字面 0；目标 worker 实例数始终为 0。C2 的“成员数不含该实例”成立。

## 原始错误（一字不改）

C1 外层 message（全文，一次）：

```
activation: child-session creation failed for member 'inst-11zf51312iwx': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.
```

`failureDiagnostic` 全文（C3，C4 重放字节相同）：

```
activation: step 13 (child-session creation) was permanently refused for member 'inst-11zf51312iwx' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created, and retrying under the same logical operation cannot succeed; fix the blueprint/template and start a new logical operation (a new requestToken)
```

C4 重放外层 message：

```
activation: the durable operation 'op-0opy3vw11f10sx015c2su0rx' for this logical activation is terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row); start a new logical operation with a new requestToken
```

## 账本清单（op id / phase / diagnostic 前缀）

| op id | phase | label | diagnostic |
|---|---|---|---|
| `op-0a90hps0sqeuf30i98vsa1nm` | COMMITTED | Officer | — |
| `op-0opy3vw11f10sx015c2su0rx` | FAILED | probe-c1-worker (TK-1) | `activation: step 13 (child-session creation) was permanently refused...` |
| `op-0r812jl00dxhww141wiw309r` | FAILED | probe-c5-worker (TK-2) | 同上（instance `inst-1q2jkcm06ypu`） |
| `op-0c9gkh10ojuxas0naqr330i4` | FAILED | probe-c5b-worker (TK-3) | 同上（instance `inst-1gbxgya1kiez`） |
| `op-0vybwqd1h4eki41dr4sef1xl` | FAILED | probe-c6-worker (第二团队) | 同上（instance `inst-1n4udx913zzg`） |
| `op-1vg4sxa1khkpp312r95b013u` | COMMITTED | Officer (trial-team) | — |
| `op-15ga5fk08759xh0so9szi04g` | COMMITTED | probe-c7-worker (TK-5) | — |

全账本 phase 统计：COMMITTED=3，FAILED=4，`PREPARED=none`。所有 FAILED 行 `childSessionId` 均为 null。

## C8 孤儿子会话（4 个，均为 rc.5 已知边界形态）

`session_projcache/sessions/` 共 7 个 `session-team-child-*`，账本 `session_bindings` + `member_instances.childSessionId` 已知 3 个，差集 4 个：

| id | bytes | seq 全 -1 | 在 workspace.json#sessionIds |
|---|---|---|---|
| `session-team-child-2eff44082b668d9c18e04d82a5d842e2` | 5688 | 是（maxSeq=-1） | 否 |
| `session-team-child-602afe0b5b3ca70739173c5c81d38225` | 5688 | 是 | 否 |
| `session-team-child-a72072567ff818fb209ef9c3ea2c1aaf` | 5688 | 是 | 否 |
| `session-team-child-c3b0e18a36271f7a74722934fa5ad2b1` | 5688 | 是 | 否 |

4 个 `createdAt`（epoch ms 1796560391278/435568/441000/448719）正好落在四次被永久拒绝的 `member.create` 附近，
疑似每次 step 13 拒绝都留下一个空壳子会话；数字 4 与四次策略拒绝（TK-1/TK-2/TK-3/C6）吻合。仅记录，不判 FAIL。

## UNKNOWN

- **C7 的“由 Leader 本体建 worker”**：本轮用绑定 root 的 HTTP `member.create` 成功路径验证（返回 executed/COMMITTED），
  未通过会话内 Leader 工具链（需真实模型对话）复跑；`PREPARED` 断言本身有直接账本证据，方法差异如实披露。
- **C4 的第二种解释**：不排除 brief 期望的 `TEAM_RUNTIME_OPERATION_FAILED` 在另一分支/另一版本才出现；本世界实际字节是
  `TEAM_RUNTIME_DURABLE_WRITE_FAILED`，按合同记 FAIL，未做代码侧判断（本轮不读代码）。
- 宿主日志中 **没有** `TeamServiceInstallError` 行（0 次），所以“没有第二次”是“空集成立”，无法证明只打一次。
- GUI 未打开，任何 GUI 结论都没有。

## 诚实性

- **看到的**：所有 HTTP 原始响应（`C0*.json`）、账本快照与逐 op 解析（`C03-team_domain-snapshot.json`、`C09-operations-all.jsonl`）、
  子会话文件字节/seq/workspace 成员关系（`C08-*`）、teardown 的 `portAfter`/`ss`。
- **推断的**：4 个孤儿子会话与 4 次拒绝的一一对应（时间戳吻合，非强绑定）；配额未被吃掉只由“第二团队仍按策略拒而非 QUOTA”间接证明。
- **UNKNOWN**：见上节；`PREPARED` 状态：**`PREPARED=none`**。
- 未修改任何 tracked 文件、未 git、未触碰 `:3080`/`~/.dsh`/`~/.bsk`/其他世界；仅写本世界 home 与证据目录。

## 收尾（teardown）

```
$ .artifacts/r189/teardown-r189-w5.sh
no live pid for r189-w5 (already down?)
teardown r189-w5: portAfter=000 ss=EMPTY
exit=0
```

独立复核：`portAfter=000`，`ss=EMPTY`（见 `port-after.txt`、`teardown.txt`）。
说明：首次直接跑 teardown 时宿主的 boot pidfile 含的是另一 PID 命名空间里的编号，脚本 `kill -TERM -- -PID` 打到了调用者自身
（exit 143、无输出）；随后用任务管理器停掉该后台宿主、删除本世界陈旧 pidfile，再按原脚本跑出上面这次 `000/EMPTY` 的正式结果。
最终端口状态与脚本断言一致。
