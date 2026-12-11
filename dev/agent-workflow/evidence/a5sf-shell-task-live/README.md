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
| 脚本模型请求 | 每次启动 23 个（脚本模型的回合数会浮动，前一轮同规模跑出过 25；判据不看这个数） |

两次启动的 `verdicts.json` 逐子句一致：`preApproval` 6 子句、`oneShot` 9、`background` 10、`admission` 7、`resident` 6。

回合编排（全部经产品工具，不经测试探针）：

1. Leader `team_create_member` + `team_delegate` 拉起 governed Member；Member 第一回合：`team_list_members` 取自身 id → 一次**未授权**的 `team_shell_task`（必须被拒）→ 两个 `team_request_control`（`actionName` 为 `write-once-live-target` / `write-once-live-target-bg`、`toolName: team_shell_task`，correlation 分别为 `a5sf-st-corr-allow-once` / `a5sf-st-corr-background`；注意这里是**成员自己起的名**，不是 hub 的缺省，理由见 §7）。
2. Leader `team_resolve_control` 两条 `allow`；再 `team_follow_up` 进第二回合。
3. Member 第二回合：同一 correlation 的授权运行（一次）→ 原样重放（必须拒）→ `run_in_background` 的 `sleep 600` 任务 → 普通 `bash` 常驻调用 → `list`/`read`/`kill` 自己的任务。

## 2. 六个 case 各自的判据

| case | 判据（子句 id） |
| --- | --- |
| `st:pre-approval-refused` | 结果非错误、`task.ok=false`、`code=APPROVAL_DENIED`、无 `taskId`、授权目录里的目标文件在批准前为零字节 |
| `st:one-shot-allow-runs-once` | 运行成功、`taskId`/`cwd` 落地、定位文件恰为任务字节、重放 `APPROVAL_ALREADY_CONSUMED`、重放不写盘 |
| `st:task-domain-not-resident` | 任务 `sessionId=pty-2` ≠ 成员常驻 `session-team-child-…`，且注册表登记的就是它 |
| `st:background-task-isolated` | 任务 `running`、域是新的、常驻 bash 在任务存活期间仍应答、`list` 里能看到它、`read` 读到任务**自己已打印的字节**且不含包装标记、`kill` 为真、长命令不死后继续 |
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

修复把"scope 从哪来"这件事正过来：工具层按 correlation（= 申请时的 `requestToken`）读回该成员的耐久请求行，把它的 `actionName` / `toolName` / `operationFingerprint` 逐字交给 hub（`packages/tools/src/tools.ts:1925` 的 `resolveShellTaskApprovalScope`，读的是 `readControlState` 的无锁快照——只作报告，不作授权），hub 原样装进 scope（`packages/runtime/team-services/src/shell-task-hub.ts:229`）。没有单一行匹配时才回落到缺省，此时权威自己的 `no-request` 照样生效，fail-closed 不变。

同一处还有第二个名字空间冲突：耐久行里的 `toolName` 是成员要调的工具（`team_shell_task`），而这个 lane 的编译绑定是 `bash`，takeover 的"scope 的工具名必须等于 lane 绑定"会误拒。现在它接受**绑定名或真正花掉这张 allow 的工具名**（`packages/runtime/team-services/src/install.ts:738` 声明后者），第三个名字仍是 `APPROVAL_SCOPE_MISMATCH`。

本轮两次启动把 driver 的请求名改成成员自然命名后再跑（`--boots 2`），结果仍是 `RESULT PASS (2/2 boots)`、6/6 case，即"耐久行决定 scope"在活链路上成立；`pre-approval-refused` 同时仍绿，说明未获批仍然被拒。单测钉子：`packages/runtime/test/shell-task-hub.test.ts:151`（scope 逐字取耐久行）、`packages/tools/test/team-shell-task.test.ts:170`（按 correlation 解析，含歧义不猜）、`packages/runtime/test/shell-task.test.ts:695`（consuming tool 名）。

## 8. 审查第二轮（2026-12-11）：按新契约重测，并补上两条读数

第一轮实现被判 BLOCK 的四个必修项里，两项改变了**被测契约**（写授权单位、allow 绑定），一项只改内部（kill/failed 竞态），一项是对外披露（读轴）。所以本轮**必须重跑**，而不是重述；`--boots 2` 在新契约下重跑的结果是 `RESULT PASS (2/2 boots)`、6/6 case、五组判据全 PROVEN（`preApproval` 6 / `oneShot` 9 / `background` 10 / `admission` 7 / `resident` 6 子句），每次启动 23 个脚本模型请求（上一轮同规模为 25，浮动来自脚本模型的回合数，与判据无关）。

**驱动为契约改了什么**：蓝图里 `bash` 的 `write` lane 的 ask 从文件（`ask-target.txt`）改成**目录**（`ask-grant/`），setup 会 `mkdirSync` 它并把目标文件放在里面；成员的三条请求行（`pre`/`req1`/`req2`）与两次运行都逐字声明同一个执行元组（`tool: 'bash'` + 精确 `payload` + `scope: {locator: <目录>, access: 'write'}`），重放 `run1b` 用的是与 `run1` **逐字相同**的元组——否则重放会先撞 `APPROVAL_SCOPE_MISMATCH`，一次性消费就测不到了。实测读数因此变成：运行成功且 `cwd === writeRoot === 授权目录`、`mode: workspace-write`；重放 `APPROVAL_ALREADY_CONSUMED`；未获批的第一次调用 `APPROVAL_DENIED`（no-request）。

**补上的两条读数**（第一轮测不到或测得不对）：

1. **"调用方看得见自己的长任务"原来测的是回显**。包装命令把结算标记写在同一行，`withoutWrapper` 按标记过滤整行，调用方因此读不到自己命令的回显——第一轮那条 `read` 判据在旧包装下偶然通过，在新包装下必然失败。现在后台命令**先打印自己的字节再长睡**（`printf 'A5SF_ST_BACKGROUND_RUNNING\n'; sleep 600; …`），判据改成"`read` 读到任务自己已打印的字节且 `status=running`"，并新增 `read-keeps-harness-internals-out`：调用方看到的文本里不得出现包装标记（`__DSH_TEAM_SHELL_TASK`）。这是把"可见"落到任务**自己的输出**上，而不是落到 harness 输入的回显上。
2. **长命令"没跑到下一句"原来验的是一个错的路径**。任务的 cwd 现在是授权目录，哨兵文件也落在授权目录里；旧驱动仍在 workspace 根上找它，于是 `before=false after=false` 恒真、判据空转。现在哨兵与任务在同一个 cwd 里，`kill` 前后的两次读数才有意义（仍为 `false/false`，但这次是**真的**没跑到）。

**第三次重跑（同一份证据，只换 head）**：CI 在 `72b14ef23` 上报出 `packages/tools` 的构建错误（`src/tools.ts(105,28): error TS2591: Cannot find name 'node:crypto'`）——该包没有 `@types/node`，而摘要函数要算 sha256。修法不是加依赖（见该提交说明：`packages/tools/src/node-min.d.ts` 按 `packages/runtime/src/plugin/node-min.d.ts` 的先例声明唯一用到的 Node 面），顺带把一直被同一个错误掩盖的 `typecheck` 也修绿（`TeamToolsResult` 的 `control-requested` 分支补上实现早已返回的 `binding` / `operationFingerprint`）。因为**改的是被测包的构建输入**，`--boots 2` 在 `1d762c8e8` 上整轮重跑：`RESULT PASS (2/2 boots)`、6/6 case、五组判据仍全 PROVEN、每次 23 个请求、host porcelain 前后皆空。`run-ledger.jsonl` 的 digest 随之变为 `sha256:54d61281004b5b6c1ef79a83894c24c4e46589991543150407500caa90993733`（两行 `headCommit` 均为 `1d762c8e8e280c1b5a53fae7b00f8b79cdac4d8e`），`runs/boot0{1,2}/*` 与 `driver.log` 同步刷新；上一次读数（`7b7a804bd`）留在 `archive/2026-12-11T13-59-39-026Z/`。

**没变的两条披露**：要求 4 的负半（策略修订 ⇒ 旧任务域被换掉并抛 `PTY_POLICY_STALE`）仍未实测；`world-B-doubleprime-disjoint-lane-is-read-only` 仍是 DISCLOSED LIMIT。

## 9. 审查第三轮（2026-12-11）：fail-closed 的 scope 解析之后重测

第三轮 review 的三项 MUST-FIX 改的都是本 lane 会经过的代码：`resolveShellTaskApprovalScope` 从「行或 undefined」改成四种结局（零行才落 hub 缺省；两行以上 `APPROVAL_SCOPE_AMBIGUOUS`、读故障 `APPROVAL_SCOPE_UNREADABLE`），`withoutWrapper` 改成按标记边界裁剪（不再整行丢弃），`closeTask` 改答"kill 是否真的落地"。因此 `--boots 2` 在 `284b523fcd7c3dbabceecd1be393f3d7b29ca900` 上整轮重跑：

- `RESULT PASS (2/2 boots)`、6/6 case、五组判据逐子句一致：`preApproval` 6 / `oneShot` 9 / `background` 10 / `admission` 7 / `resident` 6；每次启动 23 个脚本模型请求；运行前后 host porcelain 皆空。
- 一次性消费链不变：运行成功且 `cwd === writeRoot === <workspace>/ask-grant`、`mode: workspace-write`；重放 `APPROVAL_ALREADY_CONSUMED`；未获批的第一次调用 `APPROVAL_DENIED`（no-request）。
- `kill` 仍答 `killed=true`，随后的 `list` 是 `killed` 且**无 `exitStatus`**；哨兵在 kill 前后都不存在（`long-command-still-blocked` `before=false after=false`）。
- `run-ledger.jsonl` 的 digest 变为 `sha256:1e0627b11c4b5bbc6481fad9bcc6333f44e8202c6c705321f56280b8832c7e6a`（两行 `headCommit` 均为 `284b523fc…`），`runs/boot0{1,2}/*` 与 `driver.log` 同步刷新；上一次读数（`1d762c8e8`）留在 `archive/` 与 git 历史。

**一条读数变了，且是往"更诚实"的方向**：`read`/`lastOutput` 现在可能带上调用方自己的命令**回显**的一小段——上游终端的 `read` 返回的是按屏幕行渲染的 scrollback，长包装行被硬换行后，标记边界裁剪只切掉标记及其后，于是留下 `printf '%s%s\n' '` 的尾部片段（本轮实测文本：`dsh> \n<%s%s\\n' '\nA5SF_ST_BACKGROUND_RUNNING\n`）。上一轮的读数之所以"干净"，是因为整行丢弃把命令自己的尾字节也一起丢掉了（`printf hi` 的 `hi` 会消失，这正是第三轮修掉的缺陷）。判据因此按语义而不是按外观写：`read-through-caller` 断言"读到任务自己已打印的字节且 `status=running`"，`read-keeps-harness-internals-out` 断言**结算标记 token**（`__DSH_TEAM_SHELL_TASK`）不出现；两轮都通过。该回显残片不含标记、不能伪造完成（`finishedAt` 要求标记后紧跟数字），是已披露的外观残留，不是控制链缺陷。

## 证据边界

- 模型是脚本化的（`packages/tools/harness/mock-deepseek.mjs`），所以"模型会按这五步走"不是本证据的结论；被测的是工具链在给定调用序列下的行为。
- 只覆盖 `tool: bash`、一个授权**目录**（目标文件在它里面）、一条后台命令形状（`printf …; sleep 600; …`）。其他工具、其他命令形状未测。
- 策略版本变更（`PTY_POLICY_STALE`）之后旧任务域的回收**未测**；本 lane 全程同一 revision。
- `guard-facts.json` 为空是设计使然（中心审批走 Control consult），但这也意味着本证据不能用来断言"fs/subprocess 守卫看见过这次调用"。
- 图形界面蓝图创作、真实浏览器 E2E 不在本 lane：蓝图由驱动预置并经宿主行 `blueprintSource`/`blueprintDir` 挂载。
- 结论只到 `recordClass: DEV-LIVE`；候选声明资格为 `false`，不得引用为候选证据。
