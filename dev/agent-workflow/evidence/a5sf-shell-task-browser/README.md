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
