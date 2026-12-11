# `a5sf-shell-task-browser` — 真实浏览器 + 真实模型下的单次授权链

<!-- evidence-record: 2026-12-11 · recordClass DEV-LIVE (not candidate evidence) -->

范围：在 GUI 里从**保存的蓝图源**新建团队，让真实 Member 自然命名地申请一次权限，Leader 在 GUI 里 `allow`，随后一个**后续回合**用 `team_shell_task` 花掉那张 allow、在自己的任务终端上执行、被 `list`/`read` 观察、被 `kill` 终止，并且常驻 shell 全程不受影响。非范围：多 Team 并行、策略修订后的旧任务域回收（见 §6）。

测量面：真实 Host（pinned pristine 树 `639ed01539` 的 `node apps/cli/lib/bin.js web`）+ 真实 `bsk` 驱动的 Chromium（运维机扩展）+ 真实模型（`.env` `DEEPSEEK_API_KEY`，`deepseek-official/deepseek-v4-flash`）。唯一 fixture 是蓝图文档：它先作为 `blueprintDir` 里的保存源落盘，其余全部在 UI 里完成（UI 没有 YAML 编辑器，这是发现，不是 fixture）。

---

## 1. 怎么跑

```bash
# 1) 无宿主预检：蓝图文本、组合行、patch 层
node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs --plan

# 2) 起一个世界并挂住（写 serve.json，STOP 文件或 SIGTERM 结束）
rm -f dev/agent-workflow/evidence/a5sf-shell-task-browser/STOP
node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs --serve

# 3) 打印这一轮的 GUI 指令（路径已按 serve.json 填好）
node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs --gui-steps 5

# 4) GUI 跑完后，断言耐久半边
node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs --verify 5 --action-name long-foreground-kill
```

`--gui-steps`/`--verify` 是这一轮补进来的：浏览器半边由人或 agent 操作，可复现的产物是**指令 + 断言**，而不是点击脚本（点击脚本会是 UI 的第二份、会漂移的实现）。`--verify` 读 `$DSH_HOME/storages/team_domain.json` 的 `tables.ledger`，断言「一条以成员自己命名的申请行 + 一条匹配 allow + 恰好一次消费」；任务记录本身是 hub 的内存态（重启后 `list` 为空，设计如此），所以终态由成员 transcript 与本文件的 §4/§5 承载。

## 2. 第一轮：链路通过（2026-12-11 18:5x）

GUI 里新建团队：蓝图 `team.a5sf.br.main` + preset `a5sf-governed-member`，兼容性检查 `✓ 就绪` 后 `创建团队` 可用。随后 Leader 依次：

| 步 | 结果 |
| --- | --- |
| `team_delegate`（async=false） | `inst-1gxuc3b1epcm`，`ledgerSequence` 3 |
| 成员 `team_request_control` | `ctrl-1gcqkfq0wv4ku30kuslxo0tb`，correlation `br-corr-1` |
| Leader `team_resolve_control allow` | `decisionSequence` 9 |
| 后续回合 `team_shell_task run` | `shell-task-1` / `pty-1` 写出 `BROWSER_E2E_OK`（14 字节，磁盘核对） |
| 同一 allow 重放 | `APPROVAL_ALREADY_CONSUMED` |
| 真后台任务 | `shell-task-3` / `pty-4` 持续 `running`，成员常驻 bash 同时打印 `MEMBER_PTY_ALIVE_3` |

这一轮同时暴露了两个产品缺陷，都已在同一分支修掉并有单测锁定。

## 3. 缺陷一：前台静默命令被当成"完成了"

现场：成员用 `team_shell_task` 跑 `sleep 300; printf BG_DONE > bg-sentinel.txt`（前台，非 `run_in_background`）。`run` 之后 **3.2 秒**，任务记录已是 `completed`；随后 `kill` 答 `{"killed":false}`，因为记录早就结算了；而命令在 18:33:28（**约 5 分钟后）真的写出了 `bg-sentinel.txt`。

根因：runner 把 `operation.done` 的 `waitReason === 'inferred_idle'` 当成完成。PTY 的"看起来空闲"对一个静默命令毫无信息量 —— 它和一个提示符一模一样。

修法：`run` 把 payload 包成一物理行（START → `eval -- $'…'` → `$?` → END+状态码，`packages/runtime/team-services/src/shell-task.ts:315`、`:335`），只有读到 END 行才结算（`:344`、`:517-560`），否则保持 `running` 并按 150 ms 重发空观察（`:242`）。`inferred_idle` / `stdin_read` 不再参与结算；`payload.run_in_background` 因此不再改变结算。

归档：`bug-foreground-idle/`（`team_domain.json` 37 行 ledger、`bg-sentinel.txt` 7 字节、`browser-ask-target.txt` 14 字节）。

## 4. 缺陷二：被杀的任务被标成 `failed` / exit 137

修完缺陷一后再测同样的形状：`kill` 答 `killed:true`，但紧接着的 `list` 是 `failed`，`exitStatus: 137`。根因：watcher 先看到了 PTY 退出，`setStatus('killed')` 后到，终态被覆盖成失败 —— 而 137 是我们自己 `SIGINT` 的退出码，不是命令的结果。

修法：`closing` 集合在停任务之前置位（`packages/runtime/team-services/src/shell-task.ts:387`、`:487`），watcher 见到它就交还状态权（`:530`）；于是调用者的 `kill` 拥有终态：`killed`，**不是** `failed`，且**不带** `exitStatus`（不把我们的信号伪装成命令的结局）。

## 5. 第二轮：`running` → `kill` → `killed`（2026-12-11 18:57，check #5）

同一世界、新 correlation `br-corr-5`、成员自命名 `actionName: "long-foreground-kill"`：

| 步 | 原始结果（成员逐字回报，GUI 截图见 §7） |
| --- | --- |
| (a) `run` | `task.ok:true`，`shell-task-1`/`pty-1`，`status:"running"`，`mode:"workspace-write"` |
| (b) `list`（约 5 s 后） | `status:"running"`，`endedAt` 不存在 |
| (c) `read` | `output.text:"dsh> \n"`，`status:"running"` |
| (d) `kill` | `killed:true` |
| (e) `list` | `status:"killed"`，`lastOutput`，`endedAt`，**无 `exitStatus` 字段** |
| (f) 哨兵 | `fg-sentinel.txt` **不存在** |

耐久半边（`--verify 5` 的读数）：`VERIFY OK` —— `requestId=ctrl-0jfcxp50tfkvu61i4vjbv0d3`、`allow=1`、`consumed=1`、`ledgerRows=15`。allow 在 follow-up 里被消费（`control-allow-consumed` @ 10:57:07Z），而 `run` 的 scope 就是成员自己申请的那一行（`actionName`/`toolName` 逐字取自耐久行），这正是 §8 那条「耐久行才是 scope」规则的活证据。

归档：`bug-kill-label/team_domain.json`、`bug-kill-label/DIGEST.md`（成员会话 69 行的**结论与摘要**：本次全部 8 次工具调用的入参与结果原文逐条摘录，含 `kill` 的 `killed:true` 与 `list` 的 `status:"killed"`；`*.jsonl` 原文按合并门的逐字产物规则不入库，留本地内容寻址库，`DIGEST.md` 首行给 `sha256`）。

## 6. 已知边界（明确不主张）

- **不主张点击可复现**：GUI 步骤由人或 agent 执行，机器面是 `--gui-steps` 的指令与 `--verify` 的耐久断言。
- **任务记录不是耐久件**：`shell-task` 记录活在 hub 内存里，Host 重启后 `list` 为空。跨重启的"谁授权过什么"由 ledger 承载，任务终态只在本进程内可观测。
- **策略修订后的旧任务域未测**：需求 4 的否定半边（策略修订 ⇒ 旧域被杀、`PTY_POLICY_STALE`）仍只有单元/装配面，没有浏览器证据；`world-B-doubleprime-disjoint-lane-is-read-only` 仍是披露的限制。
- **被杀任务的 `exitStatus` 不可观测**是**设计选择**，不是遗漏：那是我方信号的退出码。

## 7. 浏览器产物与门禁

- `browser/lifecycle-kill-labels.png`：第二轮成员的 (d)/(e) 原始结果与 §4 哨兵结论。
- `browser/lifecycle-raw-results.png`：`(e) list after kill → status:"killed", no exitStatus` 的原文。
- `DIGEST.md`、`logs/`、`runs/boot-*`：lease、启动、teardown 记录的**行索引与 digest**（原 `run-ledger.jsonl` 的 `sha256` 与逐行摘要，原文留本地内容寻址库）；`host-tree-porcelain.txt` = `empty`（R1 未写宿主树）。
- 本轮新增的 `*.jsonl` 一律**不入库**：`scripts/eb3-evidence-guard.mjs` 把 2026-11-27 之后新增的逐字批量运行输出判红（`EVIDENCE_VERBATIM_ARTIFACT`），合并门 `ci-integration` 实测过这条红；按该规则的指引只提交结论/索引/digest。
- `serve.json` 含 host-only bearer token（`tokenHostOnly`），**永不入库**；`STOP` 同样是本地产物。

## 8. 合并门：本分支引入的两条红及其清除（2026-12-11）

- **`blueprint-fence`**：`OFFENDING packages/runtime/test/vnext-admission.test.mjs :: L4938=v5, L8286=v5` → `L4938=v5, L8289=v5`。ADM-134 的断言在 `ad0dbd271` 里被改写（旧断言钉的是拒绝 `REALM_DECLARATION_INVALID`，per-tool 通道落地后同一臂改为断言"binding 的编译 lane = 交集"），这次改动在**第二个 v5 fixture 之上**净加三行，于是同一个字面量从 L8286 平移到 L8289（L4938 未动）。按既有先例**重录基线并写明理由**（文件头部 2026-12-11 条目），没有新身份：前后都是 22 文件 / 22 身份。
- **`lint-identities`**：`error @typescript-eslint/no-unused-vars scripts/pty-percall-pertool-lane.mjs`——证据脚本自身的三个未使用变量（`CEILING_OTHER_TEXT` 与 B'/B'' 两个日志别名；该负例由 `ceilingOther.exists === false` 断言，不靠文本常量）。删除后重跑：`new 0`。
- 重跑命令与判定行：`node scripts/ci-pr-gate.mjs --only blueprint-fence,lint-identities` → `DSH-CI-VERDICT pass pass=2 fail=0`。本地无 flag 全跑时 `install` / `typecheck` / `artifacts-at-head` 三条因本机 pnpm 11.28.5 与配置 11.7.0 不符而红——那是环境不符（同一原因使 CI 侧这三条为绿），不是本分支的产品红。

## 9. 合并门：第三条红——census 人口基线（2026-12-11）

- **症状**：`ci-integration` 的 `tinf-instruments` 腿（step 里是 `dispatch-tests --leg tinf-instruments` 与 `test-catalog`）红，三条断言：`deriveRoots: the root set is the 11 roots the current census population reports`、`F-02: each plan root carries a sorted file list…`、`F-02 CLI: --write-population-baseline…`。三条都断言同一个数：本仓的"census 人口"（根 `vitest.config.ts` 派生出的受测文件总数）。
- **原因**：本分支新增四个测试文件（`packages/runtime/test/{pty-per-tool-lane,shell-task,shell-task-hub}.test.ts`、`packages/tools/test/team-shell-task.test.ts`），人口 624 → 628。人口**增长本身是允许的并会被报告**（`POPULATION_GREW`），但两处**被钉住的数**不会自己更新：`dev/ci/census-population-baseline.json`（生成物）与 `scripts/census-plan.test.mjs` 里的常量。
- **修法（不是把红调绿，而是按规则重录）**：① `node scripts/census-plan.mjs --write-population-baseline --accepted-by armourpiercer1 --accept-population-change "<四个文件名 + 纯增长、无根增删、无等数量替换>"`——不带 reason 会被 `POPULATION_BASELINE_REASON_MISSING` 拒绝，理由即"复核行为"；② `scripts/census-plan.test.mjs` 的四处 `624` 改 `628`，并按该文件既有体例补一段"624 → 628 于 2026-12-11（PR #903）：纯增长、0 删除，复核行为 = 逐个点名这四个文件"。
- **重跑**：`node --test scripts/census-plan.test.mjs` → **50/50 pass**；`A5SF_REQUIRE_PINNED_HOST=1 node scripts/dispatch-tests.mjs --run --leg tinf-instruments` 不再有 `✖`；`node scripts/test-catalog.mjs --max-uncollected 41 --max-excluded 7` → `tests=824 … refused=0 findings=0`。
- **披露**：`accepted_by` 默认取本机 git `user.name`（本次为 `armourpiercer`），与基线里前一条的署名不一致，故显式传 `--accepted-by armourpiercer1` 对齐既有署名；这不是换人签字，是本机身份与仓库署名不一致。

## 10. 审查第二轮（2026-12-11）：契约变了，§2/§5 的浏览器证据按新契约重述

第一轮实现被判 BLOCK，其中两项改变了对外的**契约**，而不只是内部实现；这一节说明 §2/§5 的浏览器结论在新契约下**还成立什么、不再成立什么**，以及为什么 §1 的 GUI 指令被改写。

**变的是什么。**

1. **写授权的单位从"文件"变成"已存在的目录"**。OS 档案只有一个可写 ROOT（`terminal-pty.ts` 的 `narrowSandboxPolicy` 取包含任务 cwd 的最深声明根），文件 locator 只有两种结局：什么都不授予（`ok:true, status:"running"` 背后是静默 `EROFS`），或把整个父目录授予。于是本 driver 的 ask 落在 `browser-ask-grant/` 这个**目录**上（`GRANT_DIR`），目标文件在它里面；`run-boot.mjs` 的 setup 会 `mkdirSync` 该目录——目录必须**存在**，否则 `SHELL_TASK_LOCATOR_NOT_A_ROOT`（`packages/runtime/team-services/src/shell-task.ts:645-672`）在耐久 allow 被消费**之前**就拒绝。
2. **一次 allow 必须绑定到执行元组**。`team_request_control` 现在必须**全有或全无**地声明 `tool` + `payload` + `scope`；请求行据此记录 `operationFingerprint`（`packages/tools/src/tools.ts:1016-1046`），运行侧用同一个解析器重算（`:2082-2124`）。缺指纹 → `APPROVAL_SCOPE_UNBOUND`，指纹不同 → `APPROVAL_SCOPE_MISMATCH`。

**§1 的指令因此改了**：步骤 1 的 worker 提示词让 `team_request_control` 带上 `tool 'bash'`、sy 的 `payload command/workdir`、`scope locator '<held.target>' access 'write'`，且 `<held.target>` 现在是**目录**（`serve.json` 新增 `targetFile` 给文件级读数用）；步骤 2/3 的运行调用必须逐字重复同一元组，否则被 `APPROVAL_SCOPE_MISMATCH` 拒绝。`--verify N` 除了原有的"请求 → allow → 消费"三段，还断言请求行带 `sha256:` 前缀的 `operationFingerprint`——一条没有绑定的 allow 是**没人能花**的 allow。

**§2/§5 的结论分两半。**

- **仍然成立（且未被本轮改动触及）**：§2 的浏览器链路——GUI 里守住 `anchor.yaml` 后创建 `main.yaml` 蓝图、启动团队、Leader 委派、待批控制列表与 `allow` 决策的可见性；§5 的 `running → kill → killed`（无 `exitStatus`）判据。这些走的是产品既有的控制台/控制面路径，本轮没有改它们的输入。
- **不再成立（必须按新契约重测才算数）**：§2/§5 里"worker 用文件 locator + 不带元组的请求跑通一次授权任务"这一步。在**当前**产品代码下，那条流程会被 `APPROVAL_SCOPE_UNBOUND` / `SHELL_TASK_LOCATOR_NOT_A_ROOT` 拒绝——这不是回归，是第二轮修掉的缺陷（一条无绑定的 allow 可被任意任务复用；一个文件 locator 会静默不写或放大授权）。
- **测量现状（明确披露）**：本轮**没有**重新执行浏览器 GUI 流程；上面的驱动改动是新契约下的**可执行说明书**，真正的重测属于下一轮。因此本文件 §2/§5 的浏览器结论只覆盖"GUI 能创建蓝图、启动团队、看见控制流"，**不再**覆盖"一次单次授权任务在浏览器流程里跑通"——后者的端到端读数以 `dev/agent-workflow/evidence/a5sf-shell-task-live/README.md` 为准（脚本模型驱动、真实产品工具路径、新契约）。

> 上述"属于下一轮"已于 2026-12-11 23:1x 兑现：见 **§11**。

## 11. 第三轮：新契约下的真实浏览器重测（2026-12-11 23:1x，head `284b523fc`）

**为什么必须重测**：§10 说的两处契约变更（写授权单位 = 已存在目录、一次 allow 必须绑定执行元组）加上第三轮 review 的 fail-closed scope 解析，恰好把 §2/§5 那条流程的输入全部换掉了。本轮在**真实 Host + 真实 bsk 驱动的 Chromium + 真实模型**（`.env` `DEEPSEEK_API_KEY`，`deepseek-official/deepseek-v4-flash`，推理等级 high）下重跑，没有脚本模型。

**跑了什么**：`--serve` 起一个世界（`u5u5a5sfsub1-20261211T15-10-38Z`，端口 3181，`:3080` 未触碰），GUI 里从保存的蓝图 `team.a5sf.br.main` + 预设 `a5sf-governed-member` 创建团队（兼容性 `✓ 就绪`），初始任务即 `--gui-steps 5` 的文本；随后全部步骤由 Leader/Member 经产品工具完成。

| 步 | 原始读数（成员/Leader 逐字回报） |
| --- | --- |
| `team_delegate`（async=false） | `inst-0ie37su1p4vt` |
| 成员 `team_request_control` | `ctrl-00kgidl11g9zs60cu73871bp`；行上 `actionName long-foreground-5`、`toolName team_shell_task`、`correlation br-corr-5`、`requestSequence 6`、`operationFingerprint sha256:04c11526dd7e6b34d5f796219d363d4212fd74d3a9be5d2729fbbec4da09392d`、`binding scope-bound` |
| Leader `team_resolve_control allow` | `decisionSequence 9`、`decider inst-leader`、scope 带回同一 `operationFingerprint` |
| 后续回合 `(a) run` | `task.ok:true`，`shell-task-1` / `pty-1`，`status:"running"`，`cwd = writeRoot = …/workspace/browser-ask-grant`，`mode:"workspace-write"` |
| `(b) list` | `status:"running"` |
| `(c) read` | `status:"running"`；`text:"dsh> \n<%s%s\\n' '\n"`（见下面的披露） |
| `(d) list` | `status:"running"`（长命令没有被当成完成） |
| `(e) kill` | `{"status":"shell-task","action":"kill","requestToken":"br-k5-kill","killed":true}` |
| `(f) list` | `status:"killed"`、有 `endedAt`、**无 `exitStatus`** |
| 哨兵 | `fg-sentinel-5.txt` 不存在；授权目录里只有 0 字节的 `browser-ask-target.txt` |
| 常驻 shell | 成员自己的普通 `bash` 在任务存活期间仍应答（Leader 报告） |

**耐久半边**：`--verify 5 --action-name long-foreground-5` → `VERIFY OK`，`requestId=ctrl-00kgidl11g9zs60cu73871bp`、`fingerprint=sha256:04c11526…`、`allow=1`、`consumed=1`、`ledgerRows=19`。也就是说：这条 allow 是**带元组绑定**的、且恰好被那次 `run` 花掉一次。

**宿主树**：运行后 `git status --porcelain` 空（pin `639ed015397290b3745d163aafe02ffee4aa3f84`，R1 未写宿主树）；`host-tree-porcelain.txt` = `empty`。

**披露（本轮新增的一条外观残留，不是控制链缺陷）**：`(c) read` 的文本在命令自身尚未打印任何字节时，会带一小段**上游终端渲染的回显**——长包装行被硬换行后，标记边界裁剪切掉标记及其后，留下 `printf '%s%s\n' '` 的尾部片段（上表 `text` 字段原文）。它不含结算标记 token（`__DSH_TEAM_SHELL_TASK`），也不可能伪造完成（`finishedAt` 要求标记后紧跟数字）；与 `dev/agent-workflow/evidence/a5sf-shell-task-live/README.md` §9 是同一现象的两种测量面。要消掉它需要改任务域的 echo 契约（`stty -echo` 窗口），本轮不做，登记为后续缺陷。

**证据**：`runs/boot-2026-12-11T15-10-38-758Z/`（本轮 run 目录）、`logs/u5u5a5sfsub1-20261211T15-10-38Z/`（启动日志，token 行已按 `serve.json` 的 `REDACTED` 约定脱敏）、`DIGEST.md` 的 ledger 摘要（`sha256:d56347c3…`，2 行）、`round3-gui-2026-12-11T15-10-38Z/`（世界 ledger 副本与 verify 读数）。世界 home 本身（`tests/homes/u5u5a5sfsub1-20261211T15-10-38Z`）是被 gitignore 的本地证据，不入库。
