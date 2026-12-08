# round 189 舰队汇总 — `v0.3.0-trial.45` 六世界复测

**一句话**：上一轮修的东西**在发货字节上成立**——六个世界、两个宿主代，一个被永久拒绝的成员激活，
它的耐久操作行都收成了终态 `FAILED` 并带可读诊断，**六个世界一个 `PREPARED` 残留都没有**；
但舰队同时把一处**我们自己造的错误身份**钉死在线上：同一个 `requestToken` 重放时，
返回的是 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`（"存储坏了"），而这条路径**一次写都没有发生**。
六个世界 6/6 复现，rc.5 和 rc.2 都是。这是本轮唯一的产品缺陷，已修（见 `../r190-trial46/`）。

## 1. 世界与判定

| 世界 | 宿主 | 端口 | A 归属/重启可见 | B 成员看到"已批准" | C1–C3 拒绝身份+副作用+收尾 | **C4 同 token 重放** | C5 新 token | C7 正常流程 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r189-w1 | rc.5 | 13505 | PASS | PASS | PASS | **FAIL** | PASS | PASS |
| r189-w2 | rc.2 | 3295 | PASS | PASS | PASS | **FAIL** | PASS | PASS |
| r189-w3 | rc.5 | 13507 | PASS | PASS | PASS | **FAIL** | PASS | PASS |
| r189-w4 | rc.2 | 3297 | PASS | PASS | PASS | **FAIL** | PASS | PASS |
| r189-w5（只测 C） | rc.5 | 13509 | — | — | PASS | **FAIL** | PASS | PASS |
| r189-w6（只测 C+重启） | rc.2 | 3299 | — | — | PASS | **FAIL** | PASS | PASS |

其余项：D（ask 无 `request-control` 的蓝图）在 w1–w4 **4/4 PASS**；E（真实委派链 + 两套 team preset）
**4/4 PASS**；F（账本自检）**6/6 `PREPARED=none`**；G（徽标数据源）见 §3；H（已知边界）见 §4。
六个世界收工后端口全部回 `000`、`ss` 为空、宿主进程组已 kill；证据里没有原始 token / API key。

## 2. 本轮唯一的 FAIL：C4 的原始字节

同一个 token 重放（w5 的原文，`C04-replay-TK1.json`；其余五个世界逐字段一致）：

```
result.ok  = false
result.error.code    = TEAM_RUNTIME_DURABLE_WRITE_FAILED      ← 错在这里
result.error.message = activation: the durable operation 'op-0opy3vw11f10sx015c2su0rx'
                       for this logical activation is terminally FAILED … start a new
                       logical activation …
result.error.details.cause.details = {
  source: "activation-provider",
  providerCode: "ACTIVATION_OPERATION_FAILED",                 ← 真身份
  operationId: "op-0opy3vw11f10sx015c2su0rx",
  failureDiagnostic: "activation: step 13 (child-session creation) was permanently
                      refused … never created … start a new logical operation"
}
```

两件事实摆在一起就说明这是缺陷，而不是"设计如此"：**消息文本**明确告诉调用方"换一个新的逻辑操作"，
**外层错误码**却说是存储故障；而这条路径在 `provider.ts` 里是**团队锁之前的只读预检**，
不发任何写。三个世界（w1/w2/w3）在自己的报告里独立把根因指到了同一处源码分支：
`mapActivationError` 没有 `OPERATION_FAILED` 分支，落进 `default:` 就变成了 `DURABLE_WRITE_FAILED`。

**判定口径说明**：本轮的简报要求重放返回"终止语义"的错误码。`.45` 装出来的封闭码表里根本没有
`TEAM_RUNTIME_OPERATION_FAILED` 这个标识符（w2/w3 都 `grep` 过，0 命中），所以六位测试员
都是按"期望码不存在 → 现行码是存储故障 → FAIL"判的。这条 FAIL 归产品，不归测试。

## 3. G（徽标）不是产品缺陷，是简报口径 —— 已复核

三个世界（w2/w3/w4）都观察到：委派链早就跑完、worker/Officer 都 `SETTLED`、`session/list.running` 为空，
但 `team.getProjection` 里 **Leader 那一行** 6/6 采样恒为 `RUNNING`，而且 `lastActivityAt` 每次采样都被刷成"现在"。

只读源码复核（不依赖测试员结论）得到三条，全部可指到行号：

1. **Leader 的 `RUNNING` 是每帧推导出来的，不是存下来的状态**：
   `packages/runtime/src/plugin/projection-source.ts:782`（v1 行）与 `:822`（v2 行）在每次投影构造时写死；
   Leader 行耐久上**没有** lifecycle，而且被两道闸门禁止做生命周期变更
   （`packages/runtime/lifecycle/resolve.ts:88-91` → `LIFECYCLE_LEADER_NOT_OPERABLE`；
   `packages/storage/repositories/member-instances.ts:203-209` → `cas-leader-not-operable`）。
   冻结文档只规定"Leader 没有 Member 生命周期"（Architecture 不变量 14/15），**没有**任何文档规定
   投影必须报 `RUNNING`；后者是实现侧的推导默认值，代码里有注释说明。
2. **徽标本身早就把 Leader 行排除了**：`packages/client/src/model/team-dock-model.ts:110-123` 只数
   **非 Leader** 的 `RUNNING` 成员行，`:94-99` 的 `isLeaderRow` 就是排除逻辑；渲染
   `packages/client/src/ui/TeamDock.tsx:136-141` 用的正是这个计数。这是 `v0.3.0-trial.27`（R158-D1）
   就改过的，`docs/trial/TRIAL-REPORT.md:66` 有记录。
3. **`lastActivityAt` 是"投影读取时刻"，不是活动时刻**：`packages/runtime/src/plugin/s6-live-overlay.ts:124`
   在每次读取时按 `now()` 盖章，投影服务本身是纯读（`projection/service.ts:26`），
   **没有写放大**；三个成员行共用同一个时间戳且等于 `generatedAt`，六个世界的证据都能对上。
   `docs/STATUS.md` 已把它登记为已知 smell。

所以：**世界里的数据源是清楚的，变"脏"的是我们简报里那句"任何 RUNNING ⇒ FAIL"**。
三位测试员按字面判 FAIL 是对的（他们只能按字面判），但产品侧不需要为此改代码。
**边界**：真实浏览器 GUI 这一轮仍然一次都没打开过，所以"徽标显示 0 运行中"这句话本轮**没有**被验证，
只能说源码头和数据源都指向它。

## 4. 已知边界：rc.5 的空孤儿子会话

按落盘对差集（子会话文件 vs 账本 `session_bindings` + `member_instances.childSessionId`）：

| 世界 | 宿主 | 未引用的子会话 |
| --- | --- | --- |
| r189-w1 | rc.5 | 2 |
| r189-w3 | rc.5 | 2 |
| r189-w5 | rc.5 | 4 |
| r189-w2 / w4 / w6 | rc.2 | 0 / 0 / 0 |

形状一致：几百字节、只有 header（`isSeeded:false`）、投影缓存里 `seq` 全 `-1`、
不在 `workspace.json#sessionIds`、没有成员绑定。原因上一轮已经定位并独立复核过：
rc.5 的宿主在 `packages/core/agent-loop/src/index.ts:628-631` 是
`sessions.enter` → `sessions.announce(...)` → `await setup?.(...)`，**先公告再装配**，
装配失败就留下一个已公告的会话；rc.2 是反过来（装配在发布之前），所以干净。
这是**上游行为**，修它需要 upstream patch，`CORE PATCH BUDGET = 0` 下不可做 →
登记为边界，不修（详见 issue #844 后半段）。

## 5. 独立复核（不依赖六位测试员的结论）

`r189-trial45/scan-evidence.py` 把六个世界的落盘账本与全部 wire 信封重新解析了一遍：

```
六个世界：internal-error = 0 次
六个世界：operations 里的 PREPARED 行 = 0（非 COMMITTED 行全部是 FAILED 且带 step-13 诊断）
孤儿：w1=2 w3=2 w5=4（rc.5）；w2=w4=w6=0（rc.2）
C4：6/6 是 DURABLE_WRITE_FAILED + providerCode=ACTIVATION_OPERATION_FAILED
```

脚本对"C4 这一对码"会报 PROBLEM（它按 round 187 的口径写死"`MEMBER_ASK_UNENFORCEABLE` 不得与
`DURABLE_WRITE_FAILED` 同现"）；它报的 20 条 PROBLEM **全是同一件事**——六个世界的 C4 重放。
这正是本轮要找的缺陷，不是脚本噪声。本轮的验收线因此在 round 190 改为
`TEAM_RUNTIME_OPERATION_FAILED`（见 `../r190-trial46/`）。

注意脚本的 `OPERATION_FAILED captures` 计数**不可作为判据**：测试员在自己的 `REPORT.md` 里写了
"应返回 `TEAM_RUNTIME_OPERATION_FAILED`"这句话，脚本按字符串计到了——`.45` 的安装字节里没有这个码。

## 6. 三件次要的记账项（非产品缺陷）

1. **宿主日志里没有安装期拒绝的痕迹**：六个世界全程 `TeamServiceInstallError` / `MEMBER_ASK_UNENFORCEABLE`
   在宿主日志里 **0 次**，连第一次拒绝都没有。诊断只活在账本与 wire 里。这让人没法用日志证明
   "没有发生第二次安装"（只能用 operation 行数不变与子会话数量不变间接证）。属可观测性缺口，已记账。
2. **`catalog.get` 的 revision 参数名是 `blueprintRevision`**：w3 按简报写 `revision` 得到
   `malformed-params`。是简报写错，不是产品错。
3. **`.artifacts/r189/fixtures/` 一开始不存在**（简报点名的路径），六个世界都用了字节一致的
   `.artifacts/r188/fixtures/`（sha256 已核，本轮已把它们补进本目录 `fixtures/`）。基建疏漏，已修。

## 7. 结论与下一步

- 上一轮的产品改动（永久拒绝 → 终态 `FAILED` + 诊断，可重试仍留 `PREPARED`）**成立**：6/6 世界，0 残留。
- 六世界共同证伪了**我们自己**在 `.45` 上的错误身份映射：C4 是产品缺陷，**已修**并出了
  `v0.3.0-trial.46`，两个世界复测（见 `../r190-trial46/`）。
- 三项首批试用目标的本轮状态：①新建团队的归属与重启后可见 —— 6/6 PASS（RPC + 落盘 + 重启后仍在）；
  ②徽标"1 运行中" —— 源码与数据源证明徽标已排除 Leader 行，**但真实浏览器仍未验证**；
  ③成员看到自己的执行被批准 —— 6/6 PASS（`[team-perm-changed …]` 被拼进运行中成员的会话，seq 与内容都留了原始字节）。
- 仍然没做的：真实浏览器 GUI（本机无 `bsk`）、`PREPARED → FAILED` 的瞬时中间态、跨世界汇总之外的推断。
