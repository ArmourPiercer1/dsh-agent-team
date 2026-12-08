# 09 — PoC S-1 可行性判定：每个 process 类工具一个受限进程面

- **作者**：预研子代理 `poc-s1`
- **日期**：2026-12-08
- **分支 / worktree**：`design/execution-plane-20261207` @ `.worktrees/ute-a1-cut-analysis`
- **状态**：PoC S-1 结论（源码证据为主体，运行期测量为辅）
- **证据等级标记**：【源码】= 读源码得出（附 `file:line`）；【实测】= 本会话真实运行时探测（日志在 `poc/s1/`）；【推断·需实测】= 逻辑成立但本环境测不了（内核隔离、全量套件）。

**证据等级总览**：本 worktree **没有** `node_modules`、**没有** `tests/deepseek-harness-test-use`，
因此**未**启动完整 DSH 世界、**未**运行 Landlock/PTY 内核面、**未**执行测试套件。
运行期测量仅限两个用绝对路径只读 import 共享安装（`@deepseek-ai/cordis@4.0.4` +
`@deepseek-ai/dsh-terminal@0.2.0-rc.2`）的隔离探针，无内核层禁用。
凡涉及"内核拒绝/0 字节/退出码"的断言，一律标【推断·需实测】，**不是**伪造证据。

---

## 1. 结论先行

### 1.1 一句话结论

**有条件可行（Conditionally feasible）** —— 不是"不可行"，因为 05 §6「PoC S-1 判据」的停止条件
（"必须让一个 realm 同时挂两个 `terminals` 服务才能实现"）在**实现层不成立**：本仓库
已经为每个 `(member, toolBinding)` 建了**独立 isolate 链**，不同链各挂一个 `terminals`
在 Cordis 层面完全合法（实测 11/11 一致）；也不是"可行"，因为**今天的数据通路把
process 类绑定整个跳过**（`mount.ts:970-993`），"窄 lane 无法执行"这个前提必须先拆掉
四层代码，才谈得上 PoC 的四条断言。

> **2026-12-08 更正（S7 = B 裁决）**：上句引用的停止条件措辞已作废（见 §1.4）。
> 正确判据 = **每个 process 类工具绑定各自获得一个独立 face（兄弟 isolate，各自注册一个
> `terminals`）**；**同一条 ctx 链**上出现第二个 `terminals` 才失败，**兄弟分支各一个不算失败**。

### 1.2 三条关键证据

1. **面已经是逐绑定的，只是只挂 `fs`**（【源码】`install.ts:881`、`:904`、`:924-927`）。
   binding realm 的 key 就是 `${memberInstanceId}#${toolBindingIdentity}`，ctx 是
   `root.isolate('fs', Symbol('binding:'+key))`，`faces` 是**全量回答**
   `{ fs:'confined', subprocess:null, web:null, terminals:null }`。
   即"每工具一个面"的**载体已经存在**，缺的是第二个/第三个 face 的安装代码，不是新架构。

2. **Cordis 注册表按 `(serviceName, isolate label symbol)` 分键，同链二次 provide 才抛错**
   （【源码】`@deepseek-ai/cordis@4.0.4` `src/context.ts:121-125`、`src/reflect.ts:238-292`；
   【实测】`poc/s1/log-probe-cordis-isolate.txt`）：兄弟 isolate 各自 `provide('terminals')`
   双双成功且互不可见（`a sees: A` / `b sees: B` / `root sees: null`），
   同一链二次 provide 抛 `service "terminals" has been registered at <d1>`，
   嵌套可 shadow 外层（`nested: inner shadows outer terminals label: true`）。
   **"realm 能否挂两个终端服务"的答案是：同一 ctx 链不行，同一 isolate 树的两个分支可以。**

3. **会话/域注册表早已按 `(member, tool)` 分键，in-flight 串行是 per session**
   （【源码】`team-sandbox/src/terminal.ts:31-34`、`:152`；`team-services/src/terminal.ts:91`、`:520-524`；
   【实测】`poc/s1/log-probe-two-pty-domains.txt`）：PTY 域注册表键 =
   `teamId/memberInstanceId/toolBindingIdentity`；两个 face 各自 `nextId` 从 `pty-1` 起、
   各自 registry 只持有自己那一条（`A list length: 1`）、跨实例读别人的 id 得 `NO_SESSION`。
   "一条命令在途"的锁是**每条会话一把**，不是每成员一把 → 多面**不破**该协议，
   但它把并发粒度从 per-member 放宽到 per-(member,tool)，这是**语义决定**，不是破坏。

### 1.3 代价与边界（一张表）

| 项 | 值 | 证据 |
| --- | --- | --- |
| 必须改的产品文件 | 5 个（`mount.ts` / `install.ts` / `a5sf-governed-realm.mjs` / `a5sf-realm-row.mjs` / `product-assembly.ts`）+ 1 个 centre 文件 | §3 |
| 必须删/改的类型化拒绝 | 2 处（`product-assembly.ts:565`、`:1322-1353`） | §2.3 |
| 硬失败测试 | **1**（ADM-134，`vnext-admission.test.mjs:7387-7433`） | §2.4 |
| 条件失败测试 | **1**（PA4，取决于设计选项 A/B） | §2.4 |
| 需改注释/命名 | 3 处 | §2.4 |
| BL-16/BL-17 行为测试 | 全绿（断言"面行为"，非"面数量"） | §2.4 |
| 新增/拆除的框架机制 | **0**（无新 isolate 原语、无新路由、无新注册表） | §2.1、§2.2 |
| CORE PATCH BUDGET | **0**（全部落在本仓库插件与 team-services 包内） | 全文 |

### 1.4 停止条件（**已裁决：S7 = B 按意图改写**，2026-12-08）

> **裁决**：接受按**意图**读——"一个 realm"= 一棵 isolate 子树，兄弟 label 各挂一个面。
> 停止条件改写为判据：**每个 process 类工具绑定各自获得一个独立 face（兄弟 isolate，
> 各自注册一个 `terminals`）**。因此 S-1 判为**有条件通过**；05 §6 的判据已据此重写，
> 并拆为 `S-1-src` / `S-1-kernel`。

**改写后的判据（P0 以此判定 S-1）**：

| 实测形态 | 判定 |
| --- | --- |
| 每个 process 类工具绑定各自获得一个独立 face：各自的 isolate 分支、各自注册一个 `terminals` | **通过**（兄弟分支各一个，不算失败） |
| **同一条 ctx 链**上出现第二个 `terminals`（同一 slot 二次 `provide`） | **失败**，P2 停 |
| 一个 realm（一条 ctx 链）里同时挂两个 `terminals` | **失败**（与上一行是同一条技术不可能） |

**为什么这样读**：真正的技术不可能是"同一条 ctx 链的同一个 `terminals` slot 上挂两个
provider"（Cordis `reflect.ts:238-292` 会直接抛 `service "terminals" has been registered`，
见 §5.1 探针 1）；而兄弟 isolate 各挂一个**已实测合法**（§5.1 的 11/11 观察、§5.2 的两面探针）。

**历史记录（保留，不删除）**：05 §6 旧稿原文：

> **失败/停止条件**：必须让一个 realm 同时挂两个 `terminals` 服务才能实现……

- **按字面读旧稿**：该条件**看起来被触发**。一个成员的两个进程面，其祖先树里确实存在两个
  `terminals` 服务实例（member 的 `terminals` 在 `memberRoot → isolate('fs') → isolate('terminals')`
  这条支；binding 的 `terminals` 在 `memberRoot → isolate('fs', Symbol('binding:…')) → isolate('terminals')`
  另一条支）。
- **按意图读旧稿**：该条件**未被触发**。它想排除的是"一个 ctx 链上需要一个 slot 装两个 provider"
  那种真正的不可能（API 层 `reflect.ts:238-292` 会直接抛错）。而实现路径不需要：
  两面在**不同 isolate label** 上，各自可见、互不覆盖。

> **更正注记（2026-12-08，S7=B 裁决后）**：上引"一个 realm 挂两个 `terminals`"的措辞**已作废**。
> 该句按字面读会把"兄弟 isolate 各挂一个"误判为触发停止条件；正确判据见本节顶部表格：
> **同一条 ctx 链**上出现第二个 `terminals` 才失败，**兄弟分支各一个不算失败**。

**裁决结果（S7=B）**：接受把"一个 realm"的语义从"一条 ctx 链"放宽为"一棵 isolate 子树
（每个 `(member, toolBinding)` 一枝）"；S-1 通过（有条件），`05` §6 的判据已据此改写。

---

## 2. 五个问题的逐条回答

### 2.1 Q1 — realm 多实例 `terminals`/`subprocess` + Cordis 服务注册键

**答案**：**可行，且不需要新机制**；限制条件是"一个 ctx 链一个 slot"，不是"一个 realm 一个服务"。

**注册键的确定机制**【源码】：
`cordis/src/reflect.ts:238-292` 中 `provide` 以 `this.ctx[symbols.isolate][name]` 作为
注册/查找键；`context.ts:121-125` 的 `isolate(name, label)` 生成
`Object.create(this[symbols.isolate])` 并 `extend` 出子上下文，即**子上下文继承祖先的键，
新增的 label 只影响本层及后代**。因此：

| 场景 | 结果 | 依据 |
| --- | --- | --- |
| 同一 ctx 链两次 `provide('terminals')` | **抛错** `service "terminals" has been registered at <fiber>` | 【实测】probe 1 |
| 两个 sibling isolate 各 `provide('terminals')` | **均可**，各自可见，祖先不可见 | 【实测】probe 1（`a sees A` / `b sees B` / `root sees null`） |
| 子 isolate 再 `provide('terminals')` | **shadow 外层**，外层 `fs` 标签不变 | 【实测】probe 1 |
| 用**同一个** label symbol 再 isolate | 同一 scope，join 而非新建 | 【实测】probe 1（`same label joins scopes: true`） |

**本仓库的链结构**【源码】：

```
memberRoot                                   ← mount.ts:921 installMemberIoProviders({root})
└─ isolate('fs',     Symbol('member:<id>'))  install.ts:496
   └─ isolate('subprocess', Symbol('member-subprocess:<id>'))   install.ts:504-506
      └─ isolate('web',      Symbol('member-web:<id>'))         install.ts:510-512
         └─ isolate('terminals', Symbol('member-terminals:<id>')) install.ts:517-519
            └─ 该 ctx 上 plugin(Confined) 并 provide 各面；模块挂在这里（mount.ts:1803-1818）

memberRoot
└─ isolate('fs', Symbol('binding:<memberId>#<toolBinding>'))   install.ts:904  ← binding realm
   └─ （今天到此为止：只 provide fs）
```

两条支**互不为祖先**，所以 binding realm 挂 `terminals`/`subprocess` 时
既不会撞键、也不会遮住 member 的面；`mountNativeToolModules` 把模块挂在
`binding.ctx`（`mount.ts:1803-1812` `const target = binding?.ctx ?? memberTarget`），
模块因此只解析到**该绑定自己的**面。这正是"每工具一面"需要的拓扑，**今天就已具备**。

**反例澄清**（避免误读）：`mount.ts:1451-1463` 的
`input.members.length !== 1` 拒绝，理由是两个 Member 共享同一 agent scope key 会在
同一 scope 层撞名 —— 它约束的是"两个成员"，**不约束"一个成员的多个面"**，不是障碍。

### 2.2 Q2 — `PtyDomain` / 域注册表是否按 `(member, tool)` 分键；对"一条命令在途"的影响

**答案**：**已经是按 `(member, tool)` 分键**；`PtyDomain` 不是第二道屏障；"一条命令在途"
是 **per session** 的，多面不破协议，但会新增跨工具并发。

本仓库有**三个名字相近、语义不同**的东西，必须先分开：

| 名字 | 位置 | 键 | 语义 | 多面影响 |
| --- | --- | --- | --- | --- |
| PTY 域注册表 / `domains` | `team-sandbox/src/terminal.ts:152`、`:164-167` | `teamId/memberInstanceId/toolBindingIdentity` | 谁拥有哪个 PTY 会话（acquire/reuse/kill） | **无需改动**，键已含工具身份 |
| `PtyDomain` | `team-services/src/terminal-pty.ts:218-224`、`:353` | `sessionId` | face **内部**的 revision/writeRoot/mode 记录 | 每个 face 自带一份，**互不相干** |
| in-flight 锁 | `team-services/src/terminal.ts:91`、`:520-524` | `session.active` | "一条命令在途"（pinned law） | **per session**，多面不冲突 |

**实测**（`poc/s1/log-probe-two-pty-domains.txt`）：两个 face 各自的后端列表都是
`["a5sf-governed-shell"]`，各自 spawn 出的会话 id 都是 `pty-1`（per-instance 计数器），
motd 分别 `A:pty-1` / `B:pty-1`，两边 registry 各 1 条且是**同一个 owner**，
`A` 读 `B` 未公开的 id 得 `NO_SESSION`；在 `chainA` 上再挂第二个 `terminals`
抛 `service "terminals" has been registered at <root>`。
→ 结论：多实例共存**可以**，同链重复**不可以**；两实例的 id 命名空间**互相独立**。

**唯一需要主设计者裁决的语义**：多面之后，同一成员可以同时有 `bash` 在跑、`grep` 在跑。
- 若判定"per-member 串行"是产品不变量 → 需要**新增** member 级 gate（新机制，超出 S-1 范围，
  且与 `terminal.ts:91` 的现有注释"one at a time, pinned law"冲突需重写）；
- ~~我的建议：保持 per-session 语义。`bash` 等待 `cat` 的同时 `grep` 可用是用户预期；~~
  **2026-12-08 更正（`11` 核查）**：这句话的因果反了。并发不由我们决定——上游按每个工具
  自己的 `isConcurrencySafe` 分类，`bash` 两代都申报独占（屏障），所以 `bash` 在途时
  `grep` **不会**开始；多面并不提供"`grep` 同时可用"。结论改为：**不加锁、不做成员级 gate、
  不承诺并发收益**（详见 `04` S8 与 `11` §3/§5）。下面这段风险分析本身仍然成立：
  真正的风险（跨世代的进程逃逸）由 `terminal.ts:272+` 的 `assertCurrent` +
  `:190-192` 的 `revokedMembers` 按 `memberKey`(team/member#generation) 撤销覆盖，
  与面的数量无关【源码】。
- 附带风险【推断·需实测】：会话 id 在**每个实例内**从 `pty-1` 重新编号，若下游证据
  （ROUND 99 进程回执、`pd-13` 读轴）假设 `sessionId` 在成员内全局唯一，需要加
  `toolBindingIdentity` 前缀。这一条必须在 P2 首次实现后立刻验证。

### 2.3 Q3 — `product-assembly.ts:1322-1353` 是技术不可能还是设计选择

**答案**：**设计选择，建立在一个当时为真的技术前提上**。前提一旦拆掉，拒绝就必须跟着改，
否则变成"错误的拒绝"；但**不能先删拒绝再补面**，否则等于放开未受限进程（红线）。

该拒绝的推理由三段组成【源码】：

1. process 类绑定**没有自己的 IO realm**：`mount.ts:970-993` 显式
   `if (binding.execution?.executionBoundary === 'confined-subprocess') continue`
   （注释标题就是 "ROUND 76 — A PROCESS-CLASS BINDING GETS NO IO REALM"）。
2. 它的执行面是 **Member 自己的** PTY face，而该 face 的策略 = 编译后的 ceiling
   （`terminal-pty.ts:147-155` 注释："A shell is not a ToolBinding… the compiled Member
   ceiling IS the lane"；`a5sf-governed-realm.mjs:462-504` 只造一组 ceiling 级 face）。
3. 因此"工具级窄 lane 无法被执行"→ 拒绝比"装作收窄"诚实 →
   `REALM_DECLARATION_INVALID` + `/process-class/`（`product-assembly.ts:1322-1353`）。

**同族还有第二处拒绝**（P2 必须同时处理，否则会从 (b) 掉进 (a)）：
`product-assembly.ts:559-570` 的 `SUBPROCESS_UNCONFINED_REALM` —— 前提是
"realm 没有 process face"，判据是 `faces?.process === true`。P2 之后 binding realm
**自己会有** process face，这条前提同样失效。

**删除的前置条件（顺序不可颠倒）**：

| # | 前置条件 | 位置 | 改什么 |
| --- | --- | --- | --- |
| (a) | process 类绑定不再被跳过 IO realm | `mount.ts:970-993` | 删 `continue`，改为"该 binding realm 装一个 process face"；注意 round 76 注释里**实测过**的 `UNCOVERED name(s)` 失败模式：名字被 `bindingToolNames` 认领但无 fiber 服务 → 必须**同时**让 binding realm 真的 serve 该工具名 |
| (b) | binding realm 能挂 `subprocess`/`terminals` 并在 `faces` 如实上报 | `install.ts:851-939`（`ToolBindingRealmSpec` `:814-840`；`faces` 硬编码 `:924-927`） | `ToolBindingRealmSpec` 增加可选 `subprocess?: ConfinedSubprocessRealmSpec` / `terminal?: {…}`；在 `isolate('fs', Symbol('binding:'+key))` 之下按 member 的同一模式 nest `subprocess`/`terminals`；`faces` 改为按实际挂载回答 |
| (c) | 编译层产出**逐绑定**的面规格（lane 取该工具的 `EffectiveIo`） | `a5sf-governed-realm.mjs:462-504`；`a5sf-realm-row.mjs:1003-1004`、`:1070-1071` | 由"一个 ceiling 级 `subprocess`+`terminal`"改为"ceiling 面（可选）+ 每个 process 类 binding 一个面"；row 转发数组 |
| (d) | centre/member-execution 的 readiness 与 class 变 per-tool | `member-execution.mjs:132-135`；`centre-install.mjs:31-33`、`:139-141`、`:160-167` | `processFace/processClass` 单值 → `perTool[toolName].processFace`；`executorReadinessOf` 读逐工具面（fallback 到 member 面） |
| (e) | `ConfinedProcessProvider` 可跨面复用或每面一个 | `a5sf-governed-realm.mjs:255-275` | 今天每 realm **一个** provider（launcher pin）；多面共享一个 provider 还是要多个，**需实测**（见 §4.2） |
| (f) | 测试与注释同步 | ADM-134、`install.ts:828-838` 注释、`mount.ts:1546-1562` 拒绝文案 | 见 §2.4 |

**结论**：技术上可删，且 (a)-(d) 是**乘积前置**（缺一即无效）；删除 $\ge$ 前置，顺序不得倒置。

### 2.4 Q4 — BL-16/BL-17 的测试断言"只有一个面"还是"面行为正确"；哪些会失败

**答案**：**断言面行为**，不是面数量。因此绝大多数继续通过；硬失败只有 ADM-134。

| 测试 | 断言内容 | P2 后 |
| --- | --- | --- |
| `a5sf-bl16-grep-realm.test.ts:425-739`（R0–R8） | lane 内成功 / lane 外拒绝 / exit code / 拒绝时 0 spawn | **全绿**（行为不变） |
| 同上 `:820-935`（C1a–C5） | 窄 lane 的 grep 仍然可用、guard 事实可分辨 | **全绿** |
| `a5sf-subprocess-unconfined-realm.test.ts:329-440`（U1/U1b/U2/U3） | binding realm 无 `subprocess` 面时**必须拒绝**（`SUBPROCESS_UNCONFINED_REALM`），且 0 fiber / 0 provider 调用 | **全绿，前提**：P2 只为 `executionBoundary === 'confined-subprocess'` 的绑定装面。U1 的 binding 只带 `effective`、**不带** `execution`（`a5sf-subprocess-unconfined-realm.test.ts:308-311`），仍是 plain binding → 拒绝照旧 |
| `vnext-admission.test.mjs:7327`（ADM-133） | 有 `availableFaces.process` 时**接受** `confined-subprocess` 声明 | **全绿**（接受面变宽，不是变窄） |
| `vnext-admission.test.mjs:7387-7433`（ADM-134） | 有 process face 时，**窄 lane 必须被拒绝**为 `REALM_DECLARATION_INVALID` + `/process-class/` | **硬失败**：该测试钉的就是 §2.3 的三段推理；P2 的**目的**就是让这个声明被接受并执行。必须改写为"窄 lane 被接受、且路由到该绑定自己的面、执行时越界被内核拒绝"的正向测试 |
| `a5sf-product-assembly.test.mjs:436-514`（PA4 第 1 臂） | 无 process face 的组合里，`confined-subprocess` 的 grep 限制拒绝 `SUBPROCESS_UNCONFINED_REALM` | **选项 A 下全绿**（Member 未授权进程执行 → 仍拒绝）；**选项 B 下失败**（binding 可自带面 → 该声明可执行）。见下方 A/B |
| `a5sf-web-row.test.mjs:226` | web-only 组合的 `faces.subprocess === null` | 全绿（member 级面输入不变） |
| `a5sf-pd13-terminal-read-axis.test.mjs:496`、`:639` | 某组合 `faces.terminals` null / 非 null | 全绿（同上，additive API） |
| `vnext-b-probe-ladder.test.mjs:655-661` | 读 member 级 executor readiness | **需复核**：若 (d) 改成逐工具，member 级答案必须保留向后兼容字段 |

**设计选项 A / B（主设计者必须选一个，PA4 在这里分叉）**：

- **A（建议，最小语义变更）**：只有当 **Member ceiling 本身授权了进程执行**（member realm 存在 process face / `availableFaces.process === true`）时，binding realm 才允许自带 process face。依据：`01-EXECUTION-ARCHITECTURE.md` §5 不变量 2「授权上界」——binding lane 只能**收窄** ceiling，ceiling 完全不含进程执行时 binding 无从收窄。代价：PA4/U1/U1b/U3 全绿，只有 ADM-134 需改写。
- **B（放宽）**：binding 可自带 process face，即使 Member 无进程授权。代价：PA4 失败、`product-assembly.ts:565` 的整条前提消失，且需重新论证"ceiling 不含进程执行时窄 lane 为何仍受约束"（有越权风险）。

**计数（静态清查，未执行套件）**：硬失败 **1**（ADM-134）；条件失败 **0（A）/ 1（B）**（PA4）；
注释/命名需改 **3** 处（`install.ts:828-838`、`mount.ts:1546-1562`、
`a5sf-subprocess-unconfined-realm.test.ts:14` 的"documented limitation"表述）；
需复核 **1** 处（`vnext-b-probe-ladder.test.mjs:655-661`）。
**这四类之外，本子代理在 `packages/*/test`、`tests/world-factory` 全量 grep
`SUBPROCESS_UNCONFINED_REALM|process-class|faces.subprocess|faces.terminals` 未发现其他断言点；
但"未发现"不等于"套件全绿"，仍需 P2 首跑实测确认（§4.6）。**

### 2.5 Q5 — assembly 顺序：`install.ts` 能否按工具传不同 lane；lane 在哪一层算

**答案**：lane **已经在 compile 期逐 `(member, tool)` 算完了**；缺的是**面组装层**把
member 级规格提升为 `(member, tool)` 级。因此 S-1 是**管道工程**，不是策略重设计。

**lane 计算层（已就绪）**【源码】：

- `product-assembly.ts:1301-1367` 的 `compiledFor` 对**每条 restriction** 调
  `compileEffectiveIo(compiledPolicy, restriction, …)` —— 每个工具一份 `EffectiveIo` + digest；
- `product-assembly.ts:1025-1055`（`:1043` 报错）保证 **member × tool 唯一**："one Member ×
  one tool has one restriction" → 不存在"同名工具两个 lane"的歧义；
- centre 侧 `centre-install.mjs:68-105` 的 `bindingFromCompiledMember` 已经产出
  `perTool[toolName] = { read, write, network, toolBindingIdentity, authorization, execution }`
  —— **逐工具 lane 在 centre 已经存在**，只是还没被用来造面。

**面组装层（断点）**【源码】：

- `a5sf-governed-realm.mjs:399-401`：`shellBinding = compiled.bindings.filter(e => e.toolName === 'bash').at(-1)`
  （"bash 的最后一条胜出"），`:462-504` 用 member ceiling 造**一个** `subprocess` + **一个** `terminal`；
- `a5sf-realm-row.mjs:1003-1004`、`:1070-1071` 转发**单数** `compiled.subprocess` / `compiled.terminal`；
- `mount.ts:793-830` 的 `MountA5sfRealmInput` 每个 member 只接受单数
  `subprocess?` / `web?` / `terminal?`，`bindings[]` 里只有 `effective`（没有面）；
- `install.ts:497-519` 每个 member 建**一条**隔离链；`:851-939` 的 binding realm
  **今天不装任何面**。

**"install.ts 能否按工具传不同 lane"** —— 今天**不能**，因为它根本没有"逐工具面"的入口；
但**加上去是 additive 的**：`ToolBindingRealmSpec`（`install.ts:814-840`）已经是
"一个 binding 一份 spec"的结构，给它加可选的 face 规格即可，member 级 API 一个字不用改。
**不需要**把 `installMemberIoProviders` 的 member 参数改成数组。

**层级裁决**：lane 计算 = policy 层（逐工具，已完成）；面组装 = assembly 层（member 级，待提升）。
S-1 只动 assembly 层。

---

## 3. 实施路径草案（"改哪个函数、加什么参数"级）

顺序是**硬序**：S0→S1→S2→S3→S4→S5，每步都能单独跑测试，且每步之后系统**仍然安全**
（拒绝仍在，只是拒绝的理由逐层收窄）。

### S0 — 编译层产出逐绑定面规格

- 文件：`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs`
- 改：`compiledFor` 返回值在保留 `subprocess`/`terminal`（member 级，向后兼容）之外，
  新增 `bindingFaces: Array<{ toolBindingIdentity, toolName, subprocess?: ConfinedSubprocessRealmSpec, terminal?: {…} }>`。
  - 判据：`binding.execution?.executionBoundary === 'confined-subprocess'` **且**
    选项 A 下 `availableFaces.process === true`；
  - lane 取该 binding 自己的 `effective`（已是逐工具）；
  - provider：**先**复用 realm 级的那一个（`:255-275`），把"是否需要每面独立 provider"作为
    S0 的实测点而不是预设（§4.2）。
- 最小验证：`pnpm -C . vitest run packages/runtime/test/a5sf-bl16-grep-realm.test.ts`
  —— 必须**全绿**（S0 只加数据，不改行为）。这一条目前**未执行**（本 worktree 无依赖）。

### S1 — row 转发数组

- 文件：`packages/runtime/src/plugin/live/a5sf-realm-row.mjs`
- 改：`:1003-1004`、`:1070-1071`、`:1178-1188` 里 `mountA5sfRealm({...})` 的调用，
  把 `bindingFaces` 传成 `bindings[].faces`（新增字段），**保留**现有单数 `subprocess`/`terminal` 入参。
- 最小验证：`tests/world-factory/a5sf-pd13-terminal-read-axis.test.mjs` +
  `a5sf-web-row.test.mjs` 全绿（证明 additive 不回归）。

### S2 — `install.ts` 在 binding realm 上装面

- 文件：`packages/runtime/team-services/src/install.ts`
- 改 A：`ToolBindingRealmSpec`（`:814-840`）新增
  `faces?: { subprocess?: ConfinedSubprocessRealmSpec; terminal?: { provider; shellClass; program; memberScope; realmId } }`。
- 改 B：`installToolBindingRealm`（`:851`）在 `const scoped = root.isolate('fs', Symbol('binding:'+key))`
  （`:904`）之后，按 **member 的同一模式**（`:496-519`）nest：
  `scoped.isolate('subprocess', Symbol('binding-subprocess:'+key))`，
  再 `.isolate('terminals', Symbol('binding-terminals:'+key))`，并在这条 ctx 上
  `plugin(confinedProvider)` / 装 PTY 面。
- 改 C：`faces`（`:924-927`）从硬编码改为按实际挂载回答；`:828-838` 的注释改写为
  "process-class 绑定在本 realm 的隔离链上挂自己的面，`faces` 如实上报"。
- 改 D：新增与 member 侧同构的守卫 —— 若该 binding realm 的祖先链已有 legacy `terminals`
  则 `TERMINALS_DOUBLE_TERMINAL_REFUSED`（参照 `:470-481`）。注意 binding 链从
  **raw memberRoot** 分支（`mount.ts:993` 传的是 `root`，不是 member 的 `scoped`），
  所以 member 的面**不会**被它继承；此守卫是防御性的。
- 最小验证：`packages/runtime/test/a5sf-subprocess-unconfined-realm.test.ts` 全绿
  （U1/U1b/U3 的 plain binding 必须**仍然**拒绝）。

### S3 — `mount.ts` 不再跳过 process 类绑定，并让它真的 serve 该名字

- 文件：`packages/runtime/team-services/src/mount.ts`
- 改 A：删 `:970-993` 的 `continue`，改为 `installToolBindingRealm({ ..., faces: binding.faces })`。
- 改 B（**关键，round 76 的实测教训**）：`bindingToolNames` 认领了该工具名之后，
  必须有 fiber 真的 serve 它。现有路由已经能做到：`:1840-1858` 的 `forwardTool` 谓词是
  `name === ownedToolName`（`:1803-1812` 的 `ownedToolName`），即"一个 binding realm 只服务
  自己的一个工具名"。所以只要 binding realm 挂上真面，名字就不会 UNCOVERED。
  必须保留 S3 的**负控**：装配失败时回滚且不留下 shadow（参照 `:1910-1932` 的延后注入拒绝）。
- 改 C：`:1549-1562` 的 BL-17 拒绝文案改写为"该 binding realm 声明了 process 类边界但装配层
  未给它面"，条件从"binding realm 只有 fs"改为"binding realm 的 `faces.subprocess === null`"。
- 最小验证：`packages/runtime/test/a5sf-bl16-grep-realm.test.ts` 全绿 + 新增
  "process 类绑定的 grep 走 binding realm 而非 member 面"的断言（spawn 计数落在哪个 face）。
  这一步之后，round 76 注释里描述的 `SERVICE_MOUNT_FAILED 'UNCOVERED name(s)'` 必须**不再出现**——这是 S3 的验收信号。

### S4 — 放行窄 lane（删两处拒绝）

- 文件：`packages/runtime/team-services/src/product-assembly.ts`
- 改 A：`:1322-1353` 的 `/process-class/` 拒绝改为"接受，因为 binding realm 现在有面"；
  保留"窄 lane 必须 $\subseteq$ ceiling"的 `EffectiveIo` 交叉检查（拒绝理由从
  "无法执行"变为"越界 ceiling"）。
- 改 B：`:559-570` 的 `SUBPROCESS_UNCONFINED_REALM` 判据从 `faces?.process === true`（member 级）改为"该 binding 将获得自己的面"（选项 A 下 = member 级 face 存在 ∧ 边界 process）。
- 最小验证：ADM-134 改写后通过；PA4 在选项 A 下仍通过（其组合无 member 进程面）。

### S5 — centre / member-execution 逐工具 readiness

- 文件：`packages/runtime/src/plugin/vnext/centre-install.mjs`、`.../member-execution.mjs`
- 改：`processClassOf`（`centre-install.mjs:31-33`）保留为 member 级 fallback；`bindingFromCompiledMember`（`:68-105`）的 `perTool[toolName]` 增加 `processFace`/`processClass`；`executorReadinessOf`（`:160-167`）优先读逐工具面；`member-execution.mjs:132-135` 的 `processFace: answer.terminal ?? answer.subprocess` 改为"该 binding 有面则用之，否则回落 member 面"。
- 最小验证：`vnext-b-probe-ladder.test.mjs` 全绿 + `vnext-admission.test.mjs` 全绿。

### S6 — 端到端 PoC 四断言（内核层，本环境**未**做）

- 夹具：`05-BLUEPRINT-V6.md:339-360` 的 worker（ceiling = `@WORKSPACE@` rw；
  `tools.bash.io` → `@WORKSPACE@/scratch`；`tools.grep.io` → `@WORKSPACE@/src`）。
- 断言 2/3/4 + 负控 5（两条 lane 都放宽 = 全部放行）。
- 需要：完整 DSH 世界 + Landlock（`docs/TEST_METHODS.md` §2/§5 的 boot 链）。**本 worktree 无 `node_modules`、无 `tests/deepseek-harness-test-use`，此步未执行。**

---

## 4. 风险与未知（均需实测）

### 4.1 内核层逐 face 隔离是否真的成立【需实测】

面在 Cordis 层分开了，但**内核**是否对每个 face 的 lane 独立生效，取决于
`SandboxBackend`（`02-POLICY-MODEL.md` §3.2 的 landlock `ptySafe` / bwrap 不支持 PTY）
是否按 face 各起一次 prelauncher。本环境**未**跑 Landlock，**未**验证 0 字节断言。
**这是 S-1 四条断言里唯一真正未验证的一组，必须由 P2 首个实现者用 TEST_METHODS 的 boot 链补。**

### 4.2 `ConfinedProcessProvider` 跨面复用是否安全【需实测】

`a5sf-governed-realm.mjs:255-275` 今天**每 realm 一个** provider（launcher pin）。
多面共享时，`spawnStreaming` 的内部计数/PTY 分配是否按 face 分流，源码未给出结论。
两种实现都要试：共享（省资源）vs 每面一个（隔离彻底）。
验收信号：两面的 `spawnCalls` 各自计数（探针 2 已证明 `spawnStreaming` 是两个实例独立计数的）。

### 4.3 同模块两工具拆两面（`grep` + `glob`）【需实测】

`@deepseek-ai/dsh-tool-fs-search` **一个模块注册两个工具**（`grep`/`glob`），
而 `mount.ts:1840-1858` 的 `forwardTool` 谓词是"名字完全相等"。若 `grep` 与 `glob`
需要不同 lane，就得把一个模块挂两次、每次只转发一个名字的**子集**。
今天谓词不支持子集；`05-BLUEPRINT-V6.md` 未点名此场景。
**建议 P2 先只支持"每模块一面"（grep+glob 共用最窄的交集 lane），把子集转发列为后续项。**

### 4.4 `sessionId` 命名空间独立性对证据链的影响【需实测】

探针 2 已证两实例都从 `pty-1` 起编号。若 ROUND 99 进程回执 / `pd-13` 读轴假设
`sessionId` 成员内唯一，需加 `toolBindingIdentity` 前缀。**在 P2 首次实现后立刻用
`tests/world-factory/a5sf-pd13-terminal-read-axis.test.mjs` + `a5sf-pty-contract.test.mjs` 验证。**

### 4.5 `revokedMembers` / 世代撤销是否仍覆盖多面【源码·低风险】

`team-sandbox/src/terminal.ts:190-192` 按 `memberKey`(team/member#generation) 撤销，
`assertCurrent`（`:272+`）与面数量无关 → 多面不削弱撤销。但如果实现给每面独立
`memberKey`（不应如此），撤销就会漏。**实现时禁止改 `memberKey` 的构成。**

### 4.6 全量测试套件的真实失败数【需实测】

本文的"1 硬失败 + 1 条件失败"是**静态清查**结果，不是套件跑出来的数字。
必须在有 `node_modules` 的 worktree 里跑
`pnpm test`（或至少 `vnext-admission` + `a5sf-*` + `tests/world-factory`）才能定案。

### 4.7 稳定实例安全

全部工作落在单元层 + 独立 worktree，**不**触碰 `:3080` 与其 `DSH_HOME`（`DSH_HOME` 仍在工作区内）；**本会话未启动任何 DSH 服务器实例**。

---

## 5. 已完成的运行期测量（fixtures / commands / 原始观察）

**环境**：本 worktree 无 `node_modules`。探针从**只读共享安装**以绝对路径 import：
`/home/armourpiercer/projects/dsh-agent-team-lane-2/node_modules/.pnpm/…`
（`@deepseek-ai/cordis@4.0.4`、`@deepseek-ai/dsh-terminal@0.2.0-rc.2`）。
两个探针都**不**启动 DSH、**不**碰内核、**不**写共享安装。

### 5.1 探针 1 — Cordis isolate / provide 语义

- 文件：`poc/s1/probe-cordis-isolate.mjs`；原始输出：`poc/s1/log-probe-cordis-isolate.txt`
- 命令：`node docs/plans/memo/execution-plane-20261207/poc/s1/probe-cordis-isolate.mjs`
- 观察（11 条，逐字）：

| 量 | 观察值 |
| --- | --- |
| `sibling-a-provide` / `sibling-b-provide` | `ok` / `ok` |
| `a sees` / `b sees` / `root sees` | `"A"` / `"B"` / `null` |
| `a label === b label` / `a label === root label` | `false` / `false` |
| `same-chain double provide` | `threw: service "terminals" has been registered at <d1>` |
| `nested: inner shadows outer terminals label` | `true` |
| `nested: inner keeps the outer fs label` | `true` |
| `same label joins scopes` | `true` |

- 结论：注册键 = `(serviceName, isolate label)`；兄弟可共存；同链重复抛错；嵌套可 shadow
  且不破坏外层 label。

### 5.2 探针 2 — 两个 `terminals` 面 + 域注册表分键

- 文件：`poc/s1/probe-two-pty-domains.mjs`；原始输出：`poc/s1/log-probe-two-pty-domains.txt`
- 命令：`node docs/plans/memo/execution-plane-20261207/poc/s1/probe-two-pty-domains.mjs`
- 夹具：两个 `TerminalSessionService` 实例，各自 isolate 一个 `terminals` label，
  后端统一 `a5sf-governed-shell`（双重），提供 `agents` 双替身（`get` 只认自己的 owner）
  与 `ctx.effect`，让 `isLiveOwner`（`dsh-terminal/lib/index.js:229-241`）通过。
- 观察（逐字要点）：两面 `backends` 均 `["a5sf-governed-shell"]`；各自 spawn 得
  `pty-1`（per-instance 计数）；motd `A:pty-1` / `B:pty-1`；`A list length: 1`、`B list length: 1`
  且是**同一 owner**；`A refuses an unpublished id: NO_SESSION`；
  `second terminals instance on chainA: service "terminals" has been registered at <root>`；
  `A ids`/`B ids` 均 `["pty-1"]`。
- 结论：多实例共存合法、id 命名空间独立、跨实例拒绝正确。
- **负控**：探针 1 的 `root sees: null` 与 `same-chain double provide: threw`；
  探针 2 的 `NO_SESSION` 与 `second terminals instance: threw` —— 四项都证明"看不见/不允许"
  是真的被测量到，而不是碰巧没测。

### 5.3 未做（明确声明）

未启动完整 DSH 世界；未跑 Landlock/PTY 内核面；未验证 `cat` 0 字节/exit code；未跑任何测试套件；未测 `:3080`（也不需要）。因此 **§3 S6 的四条断言与 §4.1/4.2/4.3/4.4/4.6 全部为"待验证假设"**。

---

## 6. 对 P0/P2 gate 与 `:1322-1353` 的影响

### 6.1 对 03 文档 P0 gate 的影响

`03-MIGRATION-AND-ACCEPTANCE.md:86-88` 把 "S-1 pass" 列为 P0 gate 项之一。
按本文结论，S-1 的**源码/框架层**是 pass（有条件），**内核层**未测。建议把该 gate 项拆成两条：

1. `S-1-src`：面可按 `(member, toolBinding)` 参数化，且 Cordis 层可共存 —— **本文即证据，可勾**；
2. `S-1-kernel`：窄 lane 在内核层被真实执行/拒绝（四断言） —— **pending，需 boot 链**。

否则 P0 gate 会因为"测不了内核"而卡住整轮，或者被迫用假设冒充证据（后者更糟）。

### 6.2 `product-assembly.ts:1322-1353` 能否删除

**能，但只能在 S0–S3 之后、且三处同改**：

| 必须同批改 | 位置 |
| --- | --- |
| 删除/改写 process-class 拒绝 | `product-assembly.ts:1322-1353` |
| 改写 process 面的前提判据 | `product-assembly.ts:559-570` |
| 改写钉住旧行为的测试 | `vnext-admission.test.mjs:7387-7433`（ADM-134） |
| 保留"窄 lane $\subseteq$ ceiling"的交叉校验 | `compileEffectiveIo` 调用处 `product-assembly.ts:1301-1367` |
| 保留 plain binding 的 BL-17 拒绝 | `mount.ts:1546-1562`、`install.ts:924-927` |

**四条件 gate（P2 合并前必须同时成立）**：
(i) `mount.ts:970` 的 `continue` 已删且 binding realm 真的 serve 工具名；
(ii) binding realm 的 `faces` 如实上报且 `install.ts` 有对应安装代码；
(iii) ADM-134 已改写为正向执行测试且通过；
(iv) `a5sf-bl16-grep-realm.test.ts` 与 `a5sf-subprocess-unconfined-realm.test.ts` 全绿（无回归）。

### 6.3 对 04 问题 9 的影响

`04-OPEN-QUESTIONS.md:240-259` 的决策 **A（每工具一个面）** 的 gate 是 S-1。
本文给出的裁决：**A 可行，条件见 §1.4（"realm"语义）+ §2.5（策略层无需改）**；
唯一需要主设计者新增的语义决定是"跨工具并发是否允许"（§2.2）与"选项 A/B"（§2.4）。

### 6.4 对 03 P2 stop condition 的影响

`03-MIGRATION-AND-ACCEPTANCE.md:110-122` 写明 S-1 失败则 P2 不启动、BL-16 保持
"面数量 = 1"的记录。本文结论允许 P2 启动；`05` §6 的 stop condition 已按 §1.4 的意图版
改写完成（同一条 ctx 链上第二个 `terminals` 才失败，兄弟分支各一个不算失败）。

### 6.5 边界

不修改既有设计文档（01–05、README、PR-BODY、03 的 gate 文本）；不改产品代码；不 commit / 不 push；只新增本文件与 `poc/s1/` 两脚本两日志。

---

## 附：一句话交付摘要

S-1 **有条件可行**：面已经逐绑定存在（`install.ts:881/904/927`），Cordis 允许同树多面
（实测），注册表早已按 `(member, tool)` 分键（`team-sandbox/src/terminal.ts:152`），
in-flight 是 per session（`terminal.ts:91`）；真正要动的是"process 类绑定被跳过 IO realm"
这一条（`mount.ts:970-993`）加上四层管道；代价是 **1 个硬失败测试（ADM-134）**
和一条待拍板的语义裁决（"realm" = 一条 ctx 链，还是一棵 isolate 子树）。
