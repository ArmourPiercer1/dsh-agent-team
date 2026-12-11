# `a5sf-shell-task-live` — `team_shell_task` executed on a booted Host

<!-- evidence-record: 2026-12-11 · recordClass DEV-LIVE (not candidate evidence) -->

范围：`team_shell_task` 的**单次授权 → 独立任务终端 → 系统归属 → 后台隔离 → 调用方控制权**这条链，在一次真实启动的 Host 上由真实 Member 走过一遍。非范围：图形界面的蓝图创作（本 driver 预置蓝图并由宿主行挂载）、真实浏览器 E2E、策略版本变更后的旧任务域回收（见 §7）。

测量面：脚本化模型（`packages/tools/harness/mock-deepseek.mjs`）驱动 Member 的两个回合，真实工具调用全部落到产品路径，成员自己的耐久 transcript 是结果的唯一读数来源。

---

## 1. 怎么跑、跑了什么

一条命令、两次启动、成对一致：

```bash
node tests/world-factory/drivers/a5sf-shell-task-live/run-boot.mjs --boots 2
```

| 项 | 值 |
| --- | --- |
| 结果 | `RESULT PASS (2/2 boots)`，每次 6/6 case PASS |
| 宿主 | pristine `tests/deepseek-harness-test-use`，pin `639ed015397290b3745d163aafe02ffee4aa3f84` |
| 端口 | 实例 3181、mock 3491（`:3080` 未触碰） |
| 记录类 | `DEV-LIVE`；`candidateClaimEligibility.eligible=false`（不是候选证据） |
| 宿主树 | 运行前后 `git status --porcelain` 均为空 |
| 脚本模型请求 | 每次启动 23 个 |

两次启动的 `verdicts.json` 逐子句一致：`preApproval` 6 子句、`oneShot` 9、`background` 9、`admission` 7、`resident` 6。

回合编排（全部经产品工具，不经测试探针）：

1. Leader `team_create_member` + `team_delegate` 拉起 governed Member；Member 第一回合：`team_list_members` 取自身 id → 一次**未授权**的 `team_shell_task`（必须被拒）→ 两个 `team_request_control`（`actionName` 为 `write-once-live-target` / `write-once-live-target-bg`、`toolName: team_shell_task`，correlation 分别为 `a5sf-st-corr-allow-once` / `a5sf-st-corr-background`；注意这里是**成员自己起的名**，不是 hub 的缺省，理由见 §7）。
2. Leader `team_resolve_control` 两条 `allow`；再 `team_follow_up` 进第二回合。
3. Member 第二回合：同一 correlation 的授权运行（一次）→ 原样重放（必须拒）→ `run_in_background` 的 `sleep 600` 任务 → 普通 `bash` 常驻调用 → `list`/`read`/`kill` 自己的任务。

## 2. 六个 case 各自的判据

| case | 判据（子句 id） |
| --- | --- |
| `st:pre-approval-refused` | 结果非错误、`task.ok=false`、`code=APPROVAL_DENIED`、无 `taskId`、定位文件在批准前为零字节 |
| `st:one-shot-allow-runs-once` | 运行成功、`taskId`/`cwd` 落地、定位文件恰为任务字节、重放 `APPROVAL_ALREADY_CONSUMED`、重放不写盘 |
| `st:task-domain-not-resident` | 任务 `sessionId=pty-2` ≠ 成员常驻 `session-team-child-…`，且注册表登记的就是它 |
| `st:background-task-isolated` | 任务 `running`、域是新的、常驻 bash 在任务存活期间仍应答、`list` 里能看到它、`read` 读到命令、`kill` 为真、长命令不死后继续 |
| `st:caller-controls-task` | `list` 的记录 `memberIdentity` 全部等于调用方实例，无外域记录 |
| `st:resident-shell-unaffected` | 任务前后两次普通 `bash` 返回同样的 marker 字节，任务输出不进入常驻会话 |

`admission` 判据（`judgeCentreDecision`）不读 guard sink：中心审批是一次 Control consult，`guard-facts.json` 因此**合法为空**（0 条）。判据落在请求 → 决策 → 运行三段记录本身：`requestId` 存在、`decision=allow`、决策指名同一请求、correlation 一致、运行被接纳且携带调用方实例、`list` 只含本实例记录。

## 3. 本 lane 抓到并修掉的产品缺陷：`kill` 会放走命令列表的剩余部分

第一版驱动把后台任务写成 `sleep 600; printf … > ask-target.txt`，于是判据里多了一条"任务存活期间该文件里不该有 marker"。首次带该判据的启动给出：

```text
long-command-still-blocked: sentinel before the kill=false after=true
```

即：`kill` 之前的哨兵文件不存在，`kill` 之后立刻出现。任务终端里的 shell 是交互式 shell，交互式 shell 忽略 `SIGTERM`；`close()` 只终止前台进程，`sleep` 死掉之后 shell 继续执行 `;` 后面的 `printf`。也就是说，调用方"终止一个长任务"这个动作会亲手跑完它本该阻止的命令——这正好落在 `team_shell_task` 对调用方的第 4 条保证上。

修复在 `packages/runtime/team-services/src/shell-task.ts`：新增 `stopTaskSession`（`packages/runtime/team-services/src/shell-task.ts:386`），先向会话的前台进程组递 `SIGINT`（job-control 的打断语义：shell **放弃**剩余命令列表，而不是继续），再走既有的 `killTask`/`kill` 关闭会话；`closeTask`（`:410`）与 `disposeAll`（`:639`）共用它。现场没有 `signal` 面的会话照旧只关闭。

单测锁住顺序与降级：`packages/runtime/test/shell-task.test.ts:414` 断言先 `SIGINT` 后关闭；`packages/runtime/test/shell-task.test.ts:427` 断言没有 signal 面的 face 仍能关闭。修复后同一判据在两次启动里都为 `before=false after=false`。

## 4. 驱动自身修掉的两处测量缺陷

| 缺陷 | 现象 | 现在 |
| --- | --- | --- |
| 同回合里取错任务 id | 一次授权运行的结果也形如 `{taskId, status:'running'}`，扫全回合文本会拿到 `shell-task-1` | 只从 run-2 的结果里取，且只取一次（`probe.task2`） |
| 脚本模型抛错不可见 | `Mock` 记为 `reply: null`，Member 回合静静停住，看起来像产品挂死 | `decide` 包一层，抛错时把栈写成 `A5SF_ST_MOCK_SCRIPT_ERROR` 并进 `driver.log` |

第二条是被第一条连累测出来的：一次 `task2` 越界引用让回合无声停住，正是它暴露了"脚本模型失败不可读"这个测量盲区。

## 5. 证据文件

| 文件 | 内容 |
| --- | --- |
| `driver.log` | 全部启动的逐行日志（含修好之前那几次失败的判据） |
| `results.json` | 两次启动的 case 级结果 |
| `runs/boot0N/verdicts.json` | 五组判据的逐子句明细 |
| `runs/boot0N/member-transcript.txt` | 成员耐久 transcript 的可读渲染（工具调用 + 结果全文） |
| `runs/boot0N/calls.json` | 驱动侧记录的调用/结果对 |
| `runs/boot0N/guard-facts.json` | 本案为空，原因见 §2 |
| `plan-patch.yml` | 组合出来的宿主层（无 World 的 plan 输出） |
| `DIGEST.md` | DEV-LIVE 记帐（意图 + 每次启动）的**行索引与 digest**；原 `run-ledger.jsonl` 按逐字产物规则不入库（`sha256` 在文件首行） |
| `host-tree-porcelain.txt` | `empty` |

## 6. 两处实现事实（读代码得到，不是本次跑出来的）

- 审批永远发生在 spawn 之前：`packages/runtime/team-services/src/shell-task.ts` 的 `run` 先向注入的 authority 换一次 allow，拒绝即返回，之后才解析定位根、spawn 任务域。
- 任务域按"授权后的 lane"narrow 成单一可写根：`packages/runtime/team-services/src/terminal-pty.ts` 的 `spawnTaskDomain` 把 lane 交给 `narrowSandboxPolicy`，本地实测的 `mode` 为 `workspace-write`、`writeRoot` 等于授权根。

## 7. 第二轮：耐久请求行才是 scope（2026-12-11，真实浏览器 E2E 抓到的产品缺陷）

第一版的两次启动全绿，但那一版**自己给自己发了 hub 的缺省名**：`team_request_control` 传的是 `actionName: 'shell-task'`、`toolName: 'bash'`，而 hub 合成的 scope 恰好是同一对缺省（`packages/runtime/team-services/src/shell-task-hub.ts:229`）——于是"耐久 allow 被消费"这件事看起来成立，实际只是因为两边的默认值撞上。

真实浏览器 E2E 里的模型不知道自己该猜缺省：它按语义把请求写成 `actionName: 'write-once-browser-target'`、`toolName: 'team_shell_task'`，Leader 的 `allow` 落库、未被消费，随后的 `team_shell_task` 仍然被拒：

```text
APPROVAL_DENIED  the existing approval authority refused (no-request)
```

根因是 `guardOperation` 按**完整 scope 身份**匹配耐久行（root + subject + `actionName` + `toolName` + correlation + fingerprint，`packages/runtime/control/service.ts:1719`），而 `team_request_control` 强制调用方自报 `actionName`（`packages/tools/src/tools.ts:1035`）。用缺省值去凑一行由别人命名的记录，等于要求成员猜内部常量。

修复把"scope 从哪来"这件事正过来：工具层按 correlation（= 申请时的 `requestToken`）读回该成员的耐久请求行，把它的 `actionName` / `toolName` / `operationFingerprint` 逐字交给 hub（`packages/tools/src/tools.ts:1756` 的 `resolveShellTaskApprovalScope`，读的是 `readControlState` 的无锁快照——只作报告，不作授权），hub 原样装进 scope（`packages/runtime/team-services/src/shell-task-hub.ts:229`）。没有单一行匹配时才回落到缺省，此时权威自己的 `no-request` 照样生效，fail-closed 不变。

同一处还有第二个名字空间冲突：耐久行里的 `toolName` 是成员要调的工具（`team_shell_task`），而这个 lane 的编译绑定是 `bash`，takeover 的"scope 的工具名必须等于 lane 绑定"会误拒。现在它接受**绑定名或真正花掉这张 allow 的工具名**（`packages/runtime/team-services/src/install.ts:738` 声明后者），第三个名字仍是 `APPROVAL_SCOPE_MISMATCH`。

本轮两次启动把 driver 的请求名改成成员自然命名后再跑（`--boots 2`），结果仍是 `RESULT PASS (2/2 boots)`、6/6 case，即"耐久行决定 scope"在活链路上成立；`pre-approval-refused` 同时仍绿，说明未获批仍然被拒。单测钉子：`packages/runtime/test/shell-task-hub.test.ts:151`（scope 逐字取耐久行）、`packages/tools/test/team-shell-task.test.ts:170`（按 correlation 解析，含歧义不猜）、`packages/runtime/test/shell-task.test.ts:695`（consuming tool 名）。

## 证据边界

- 模型是脚本化的（`packages/tools/harness/mock-deepseek.mjs`），所以"模型会按这五步走"不是本证据的结论；被测的是工具链在给定调用序列下的行为。
- 只覆盖 `tool: bash`、一个授权定位文件、一条后台命令形状（`sleep 600; …`）。其他工具、其他命令形状未测。
- 策略版本变更（`PTY_POLICY_STALE`）之后旧任务域的回收**未测**；本 lane 全程同一 revision。
- `guard-facts.json` 为空是设计使然（中心审批走 Control consult），但这也意味着本证据不能用来断言"fs/subprocess 守卫看见过这次调用"。
- 图形界面蓝图创作、真实浏览器 E2E 不在本 lane：蓝图由驱动预置并经宿主行 `blueprintSource`/`blueprintDir` 挂载。
- 结论只到 `recordClass: DEV-LIVE`；候选声明资格为 `false`，不得引用为候选证据。
