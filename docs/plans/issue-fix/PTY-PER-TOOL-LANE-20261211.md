# PTY 控制链：逐工具车道进不了 shell（2026-12-11）

## 1. 症状

Alpha.5 的第一条设计要求是"权限可按 **MemberInstance × Tool** 独立配置，并在**每一次真实工具调用**上落地"。`fs`、一次性 `subprocess` 两条路径做到了，**受管 PTY 没有**：给 `bash` 这个 ToolBinding 写一条比成员天花板更窄的 `io`，蓝图在装配期被直接拒绝，成员拿不到任何 shell。

拒绝码是 `REALM_DECLARATION_INVALID`，理由是"进程类 binding 的 lane 比天花板窄"。也就是说：**逐工具的 shell 权限不是"没生效"，而是"不可表达"** —— 用户能写出来，系统不接。

## 2. 根因：三处，缺一不可

1. **装配期拒绝**。`packages/runtime/team-services/src/product-assembly.ts:1417` 之前的实现把 `executionBoundary === 'confined-subprocess'` 的 binding 的 `effective` 与天花板比较，更窄即 `REALM_DECLARATION_INVALID`。窄 lane 因此进不了编译产物。
2. **realm 只用天花板**。`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs` 里 shell 车道取自 `compiledMember.policy.value`（成员天花板），注释写的是"a shell is not a tool binding"。即使装配期放行，那条 lane 也到不了进程面。
3. **install 把天花板交给 PTY**。`packages/runtime/team-services/src/install.ts:613` 之前把 `policy.read/write`（天花板）交给 `createGovernedPtyTerminalFace`。

PTY 的 OS 档案本身**已经是按注入 lane 编的**：`narrowSandboxPolicy(base, effective)` 只用 `effective.write` 的 `allow`/`deny`（`packages/runtime/team-services/src/terminal-pty.ts:274-311`）。所以链断在"lane 是什么"，不在"lane 怎么用"。

## 3. 修法

三处各改一处，方向都是"把 lane 当作真实的车道携带并强制执行"：

- `product-assembly.ts:1417-1435`：不再拒绝，改为折叠 + 携带。进程类 binding 的 `effective` 进入编译产物，理由与新注释同址。
- `a5sf-governed-realm.mjs:438-471`：`shellLane` = 成员天花板 ∩ 每一个进程类 binding 的 `effective`（`intersectPathRuleSets`，网络轴 deny 获胜），`shellBindingIdentity` 在单一 binding 时就是它自己。
- `install.ts:613-625`：PTY 面收 `input.subprocess.effective`（即上面折出来的 shell lane），只在缺失时回退天花板。

**为什么是折叠而不是"每个 binding 一个面"**：预设只在 agent 作用域注册**一个** `bash` 定义，isolate 在那里会**遮蔽**它，没有第二个 `terminals` 服务可以把第二个 shell 工具路由过去。两个进程类 binding 因此必然共用一个 shell，对任何一条敲进去的命令都为真的 lane 只有交集；交集只可能更窄，不存在反向扩权。发货形状只有一个 `bash` binding，折叠结果就正好是它声明的那条 lane。

## 4. 实测：四界对照与同修订复用（真 PTY，真模型）

证据：`dev/agent-workflow/evidence/pty-percall-20261211/per-tool-lane/`（`verdict.json` = `PROVEN`，`failing` 空；外加 `world-A.json`、`world-B-lane-root.json`、`world-B-disjoint.json` 与各自 boot log）。四个 world 都跑在独立 DSH 进程里（端口 3181 族、专用 `DSH_HOME`），无一触碰 `:3080`。

| 命题 | 结果 |
| --- | --- |
| 窄于天花板的进程类 lane 能编译并启动（旧实现的拒绝消失） | 成立：`world-a-compiles-and-boots`，`realmDeclarationInvalid=false` |
| A：天花板 `[workspace, escape]`、`bash` lane `[workspace]`、cwd=workspace → workspace 写落地 | 成立：20 字节 + sha256 |
| A：同一 world，`escape` 写被拒 | 成立：`Read-only file system`，文件不存在 |
| B'：lane 改成 `[escape]`、cwd 落在 `escape` → `escape` 写落地 | 成立：`escape` 存在，20 字节 + sha256 |
| B'：同一 world，天花板里另一个根 `ceiling-other` 写被拒 | 成立：文件不存在 + EROFS |
| B''：lane `[escape]` 但 cwd 在 workspace（无声明根包含 cwd） | shell 起来即只读：两处写全被拒，`bash-text` 全为 EROFS |
| 结算 | A / B' / B'' 全部 `COMPLETED` |

**B' 是这条链的关键一界**：lane 换成 `[escape]` 后，可写根跟着换成 `escape`、天花板里另一个根反而被拒。同一个天花板、同一个命令、只改 tool binding 的 lane，写权限跟着 lane 走 —— 这就是"逐工具车道真的落在了 OS 档案上"，而不是"天花板碰巧更宽"。

**B'' 是单根形状的第三次确认**：lane 里没有任何根包含 shell 的 cwd 时，`narrowSandboxPolicy` 给出 `writeRoot=null`，shell 以只读起来。driver 在 B'' 上 `exit=3`：它自己的 17 条 judge 假设"shell 可写"，所以这一界按设计判红；被测量的事实是"这条 lane 下 shell 只读"，不是"shell 该可写"。本文件不把那个 `exit=3` 当通过。

早先一界（`bash` lane 放宽到与天花板相同的 `[workspace, escape]`、cwd=workspace）只让 workspace 可写、`escape` 仍被拒。那一界现在不必引用：B' / B'' 已经把"根由 lane 决定"和"单根不可表达两个不相交根"分别测实。

**要求 4（同一成员两次 PTY 调用之间权限未变时，行为应与宿主直连一致）另出两份证据**：`verdict-persistent.json`（`PROVEN`，`failing` 空）+ `world-C.json` / `world-C2.json`。

| 命题 | 结果 |
| --- | --- |
| 连续两次调用是同一个 shell | 成立：两次调用测到的 shell PID 都是 2（`shellPidEqual=true`） |
| 第一次 `cd` + `export` 的状态在第二次可见 | 成立：第二次打印出 `.../workspace/lane/kept` 与第一次的 nonce |
| 两次调用之间没有权限修订变化 | 成立：`permissionRevisionChanged=false`，`PTY_POLICY_STALE` 零次 |
| 后台任务跨调用存活 | 成立：`sleep 300` 在调用 2 的 `jobs -p` / `ps` 里仍在（PID 5） |
| 调用者能终止它 | 成立：`kill` 后 `jobs` 计数为 0，输出 `Terminated  sleep 300` |
| 五次调用结算 | 全部 `COMPLETED`，同一个修订下 |

原始 PTY 的 `sessionId` 不出现在任何耐久文件里，因此"同一个 shell"是用 PID + 状态 + 后台任务三条独立事实证明的，而不是靠一个内部 id。这一点由 `world-C.json` 的 `sessionIdNote` 自述。

## 5. 已知边界（不夸大）

- **PTY 的写轴是单根**：一个 shell 只有一个可写根（包含其 cwd 的那条声明根），其余路径只读；lane 里没有根包含 cwd 时 shell 直接只读。要在一个不相交的根里写，必须开一个 **cwd 在该根内的新终端**。这不是缺陷，是"单次权限申请必须落在独立沙箱终端"的直接理由（见 §6）。三次实测见 §4（A / B' / B''）。
- **PTY 不声明读轴**：`narrowSandboxPolicy` 只编写轴与模式，OS 无法完整遮蔽读。读轴的独立可配置性在 `fs` Provider 路径上成立，在 PTY 上**不声明**（`terminal-pty.ts` 文件头同此；披露正本见 `docs/design/25-single-call-permission.md` §8）。
- **网络轴只到 provider**：本机 Landlock ABI v7 的 network 探测报未强制，所以 deny 只在探测为已强制时成立。

## 6. 单次 PTY 权限申请：已实现的形状

需求形状：一个 team 工具，入参 = 工具名 + 工具 payload + 单次申请范围 + 原因，默认异步；批准后把 payload 当作普通工具调用 payload 在**独立沙箱终端**里执行，结果回给调用者。

三条已存在的机制决定了它的正确形状，而不是新造一套：

1. **审批只能解锁 `ask`**：`packages/runtime/member-io-policy/src/approval-takeover.ts:436` 的 `resolveAskClassOnCompiledLane` 把编译 lane 上**一个**已授权的 `ask` locator 移到 `allow`，其余不动；耐久 allow 与一次性消费仍在 `ControlService.guardOperation`。
2. **它此前没有生产调用者**：`resolveAskClassOnCompiledLane` 在 `packages/` 里除了测试无调用点，`provider-capabilities.ts:427` 因此对一个"有 ask 却无审批消费者"的平面**拒绝**而不是自动放行。这段缺口由本分支补上：`packages/runtime/team-services/src/shell-task.ts:471` 是它的生产调用者。
3. **单根档案要求独立终端**：§5 的第一条决定了被批准的范围必须成为**新终端的 cwd 所在根**，这正好就是需求里"独立沙箱终端"的字面含义。

接线状态：**已实现**（分支 `feat/pty-percall-20261211`，PR #903）。落点：

| 步骤 | 落点 |
| --- | --- |
| 拿编译两半与调用权威 | `install.ts:718` 把 `compiled` 两半交给 registry |
| 消费耐久 allow | `shell-task.ts:471` 调 `approval-takeover.ts:436`，只调一次 |
| 任务级 PTY 面（lane = takeover 结果，cwd = 被批准根） | `shell-task.ts` 的 `spawnTaskDomain` / `startSend` |
| 工具本体 + 任务登记 | `packages/tools/src/tools.ts:1729` 的 `team_shell_task`；登记在 `shell-task.ts:291` |
| 每成员一个入口（带该成员的 lane + 权威） | `packages/runtime/team-services/src/shell-task-hub.ts:117`；`install.ts:755` attach |
| 运行时装配 | `root.ts:5937`、`agent-bindings.mjs:1826`、`a5sf-realm-row.mjs:874` |

四条保证与机制对应：

1. **一次性**：`guardOperation` 的耐久 allow 恰好消费一次；重放被拒 `APPROVAL_ALREADY_CONSUMED`，运行本身不落任何耐久规则。
2. **后台与长任务**：任务面自己的 PTY session，`run_in_background` 与 `timeoutMs` 原样交给 `bash` payload；调用默认异步返回，不等命令结束。
3. **互不干扰**：任务 session 在独立的任务登记表里，与成员常驻 shell 的 `terminals` 注册表不相交；长后台任务不占成员下一次 PTY 调用。
4. **可见与可终止**：`action: list|read|kill` 只作用于**调用者自己**的实例，`read` 不回卷、不等待，`kill` 终止单个任务。

工具从不接收 lane：入口在成员装配时带着**这个成员**的编译 lane、任务登记与审批权威被 attach（`install.ts:755`），每次调用由入口现造 `ControlOperationScope`（`shell-task-hub.ts:173`），所以调用者无法自报 lane 或提权。

## 7. 未验证

- §6 的链已实现并有单元/装配测试（`packages/runtime/test/shell-task.test.ts`、`shell-task-hub.test.ts`、`packages/tools/test/team-shell-task.test.ts`），但**没有活体端到端证据**：一个真正在 `capabilities.teamTools` 里带 `team_shell_task` 的成员、一条 authored `ask` locator、一次耐久 allow 的真实调用尚未跑过。
- `resolveAskClassOnCompiledLane` 的两个已知限制仍是限制：`ask` subtree 的子路径被拒（`APPROVAL_SCOPE_UNBOUND`），`deny` 永不可解锁（`APPROVAL_CANNOT_WIDEN`）。
- 要求 4 的**负半**（修订变化时必须换终端并抛 `PTY_POLICY_STALE`，见 `packages/runtime/team-services/src/terminal-pty.ts:635`，码表在 `:71`）没有本轮实测：现有证据只覆盖"修订不变则复用"。
- 任务终端的 spawn 仍走第 99 轮的过程权威闸；`ShellTaskRunRefused.code` 是 `string`（`APPROVAL_*` 原样透出），这两点是有意保留的披露，不是遗漏。

## 8. 审查第二轮（2026-12-11）：四个必修项与落地

第一轮实现被 review 判 BLOCK，四项必修与两项应修在本轮落定。这一节记录**裁决**而不只是补丁：每一项都改变了对外行为，所以逐条写明"为什么是这个形状"。

- **MF-1 单文件写授权在本机制下不可成立**：OS 档案只有一个可写 ROOT（`terminal-pty.ts:276-310` 取包含任务 cwd 的最深声明根），一个文件 locator 只有两种结局——什么都不授予（`ok:true, status:"running"` 背后是静默 `EROFS`），或把整个父目录授予。因此 shell 类写授权的**单位是一个已存在的目录**，两种失败形态各自显式拒绝：`SHELL_TASK_LOCATOR_NOT_A_ROOT`（`statSync` 非目录，在耐久 allow 被消费**之前**拒绝，`packages/runtime/team-services/src/shell-task.ts:676-700`）与 `SHELL_TASK_WRITE_ROOT_UNAVAILABLE`（spawn 之后断言 writeRoot 非空、模式非只读、且同时覆盖 locator 与任务实际 cwd，否则先 kill 再拒绝，`:780-804`）。**单文件读写精度的独立可配置性由 `fs` 工具 lane 交付**，不由 shell 假装交付；这条边界写进设计文档 §8，不留在计划里。
- **MF-2 授权必须绑定到资源**：此前 `team_request_control` 不携带 locator，运行侧把"两边都没有"当成"匹配"，于是 allow 可被任意任务复用。现在一次 allow 由 `operationFingerprint` 绑定 = `sha256` over `[schema, tool, locator, access, workdir, runInBackground, timeoutMs, command]`（`packages/tools/src/tools.ts:1016-1041`）：请求侧全有或全无地声明 `tool`+`payload`+`scope` 并由共享解析器 `readShellTaskTuple`（`:1053`）算出指纹入行（`:1163-1205`），运行侧用**同一个解析器**重算（`:2140-2195`），无指纹 → `APPROVAL_SCOPE_UNBOUND`（`:2178`），指纹不同 → `APPROVAL_SCOPE_MISMATCH`（`:2188`）。散文（`reason`/`summary`）永不进指纹；声明值原样进入，比裁决更严而从不更松。
- **MF-3 读轴在 shell 上只能是环境性（ambient）**：OS 层无法完整遮蔽读，所以本 lane 不为 shell 任务声明读轴，并把这条**披露**写进设计文档 `docs/design/25-single-call-permission.md` §8，而不是留一条"读轴也受控"的隐性暗示。读轴的每资源独立配置仍然成立，但在 `fs` lane 上。
- **MF-4 `kill` 与 `failed` 的标签竞争**：调用方的停止动作先让 PTY 报告退出（137 / SIGKILL），这条退出通知**先于** `stopTaskSession` 返回；watcher 的两条 catch 路径谁先看到它，谁就先写 `failed`（首写者获胜，于是一次正常的终止被记成崩溃）。修法是在两条路径都先查 `closing` 集合（`closing.add` 早于停止动作，`packages/runtime/team-services/src/shell-task.ts:521`、`:550`、`:558`、`:597`），并把"这条竞态真的能红"做成受控测试（`packages/runtime/test/shell-task.test.ts` 的 `stop in flight` 组：先让第二次 send 挂起，再在 150 ms 轮询窗口内开始 kill，断言 `killed` 无 `exitStatus`）。
- 两项应修：会话在 `exited` 结算时保留滚动缓冲（`:588`，让事后 `read` 不再对"明明打印过"的任务回答 `''`）；`APPROVAL_*` 的两种新拒绝码进入码表并在工具层原样透出。

## 9. 审查第三轮（2026-12-11）：三个必修项与落实

第三轮 review 仍判 BLOCK，三项必修都在本轮修掉；每一项都是"控制链在真实输入下会漏"的具体形状，不是文档措辞。

- **MF-5 correlation 有多行 / 读快照抛错时不得回落缺省 scope**：`resolveShellTaskApprovalScope` 原来把"零行"、"两行以上"、"读取抛错"都答成 `undefined`，而 `undefined` 让 run 省略 `approvalScope`、由 hub 合成一个**没有指纹**的缺省 scope；last-mile guard 把"两边都没有指纹"当作匹配（`packages/runtime/control/service.ts:1779`），于是一张被批准的 allow 可以在任意命令、任意 locator 上花掉。现在返回值是四态：`no-row` 才回落，`ambiguous` → `APPROVAL_SCOPE_AMBIGUOUS`、`read-fault` → `APPROVAL_SCOPE_UNREADABLE`，两者都在端口之前拒绝。两行同 correlation 是**产品可达**的：`requestToken` 由调用者给，而幂等键含 actionName/toolName/fingerprint，所以同一 token 可以拥有"绑定的那一行 + 一行 unbound 的 `shell-task`/`bash`"。测试锁的是"两行 → 拒绝且端口零调用"与"读取抛错 → 拒绝且端口零调用"。
- **MF-6 无尾换行的输出被整行过滤吃掉**：END marker 与命令最后一段字节在**同一物理行**（`printf hi` → `hi<END>:0`），旧 `withoutWrapper` 按整行丢弃，于是 `read` 与 `lastOutput` 把 `hi` 一起删掉——结算仍对，输出是空的。现在只在 marker 边界裁剪：echo 行（同时含两个 marker 的引号源文）整行丢弃，END 行保留其前缀，START 行丢弃（`shell-task.ts:377-397`）。新增"无尾换行"用例断言 `lastOutput` 与 `read` 都留下 `hi`、都不含 marker。
- **MF-7 `kill` 不得在 watcher 已结算时谎报成功**：`setStatus` 拒绝覆盖终态是对的，但 `closeTask` 仍返回 `true`。现在返回**落地的状态**（`records.get(taskId)?.status === 'killed'`）。
- 同轮应修：`allow` 车道的 locator 在本工具上是**拒绝**（`APPROVAL_NOT_ASKED`，它不需要一次性 grant，应走常驻 `bash`），工具描述、hub 注释与设计文档 §8 的措辞已按此改正，不再暗示"allow locator 无需请求即可执行"；`team_request_control` 的 scope 描述不再声称"Leader 看到的资源"（决议面只呈现 actionName/toolName/summary，locator 需要写进 summary）；`readShellTaskTuple` 与 registry 的 `closedPayload` 对齐（未知键、空串、非正有限数一律拒绝）；`SHELL_TASK_WRITE_ROOT_UNAVAILABLE` 的"已消费 allow"成本写进设计文档。

未在本轮解决的，仍是 §7 的两条：要求 4 的负半（策略修订 ⇒ 旧任务域被换掉、抛 `PTY_POLICY_STALE`）没有实测，`world-B-doubleprime-disjoint-lane-is-read-only` 保持 DISCLOSED LIMIT。

## 证据边界

症状里的拒绝码与三处根因各有 `path:line` 锚点，锚点是定位线索，不是契约。§4 的每一行来自 `per-tool-lane/` 下的 JSON（`world-A.json`、`world-B.json`、`verdict.json`），由 D4 双界驱动在独立 DSH 进程（端口 3181 族，专用 `DSH_HOME`）里跑出，未触碰 `:3080`。§5 的三条是读代码得到的形状约束，其中单根一条同时被 WORLD B 的失败臂实测确认。§6 的落点是实现与单元/装配测试的锚点，**不含活体端到端主张**；真实浏览器的 GUI E2E 覆盖的是受治理 shell（`dev/agent-workflow/evidence/pty-percall-20261211/browser-e2e/`），不是单次申请工具本身。
