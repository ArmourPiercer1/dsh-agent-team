# 05 — 蓝图 v6：把“成员能做什么”和“工具是什么”分开

> 本文回答 PR 审查的阻塞项 **B1**，并落实用户 2026-12-08 的两条裁决：
> **更新一版蓝图语法、明确不再支持旧版；#855 的相关工作纳入本轮计划，不另开一轮。**
>
> 结论先行：v6 不是新增设计，而是让语法追上已经冻结的公式——
> `EffectiveIO(member, tool, call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member, tool)`
> （`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md` 与 `ADR.md`，引文见 #855）。
> 今天的语法把“工具是什么”（登记信息）和“这个成员用它时能碰什么”（权限范围）**混在同一张表里**，
> 于是一没有成员维度，二没有共享词汇。v6 把这两件事拆开。

---

## 0. 裁决摘要（2026-12-08）

| 事项 | 结论 |
| --- | --- |
| 蓝图语法 | **升到 v6**，结构重排：新增顶层 `registry` 与 `teamTemplate`；成员按“选定子集 + 范围”声明 |
| `capabilities.permissions` | **从语法中退役**（旧字段是工具清单与权限的混合体，正是本次要拆开的东西） |
| 旧版蓝图（v3/v4/v5） | **明确不支持**：解析期拒绝，无迁移、无退化映射、无 `legacy: true` |
| v3→v4 的 `toolBindings` 合成 | **删除**（`migration-report.ts`），不再有“系统替作者猜 lane”的分支 |
| 平台 | **只承诺 Linux**（用户裁决）。其他平台 fail-closed，见 04 问题 6 |
| #855 工作包 | A（载体）、B（进程类逐工具执行面）、C（grep/glob 接入）、D（运行时收窄）**全部纳入本轮** |
| 单独一轮 #855 | **不安排**：#855 只解决“载体”一半，单独做会再次分裂成“声明 ≠ 生效” |
| 已知实例 | 绑定旧蓝图的既有 Team 实例**不可加载**；处置 = 用 v6 蓝图重建，不是迁移 |

“不安排单独一轮”的理由：#855 的期望 1/2/3 是一个整体——**可声明、可执行、可运行时收窄**。
只做 A 会得到“写得出来但执行面拒绝”的新一轮 `声明 ≠ 生效`，正是 #842/#843/#855 记录的同一类缺陷。

### 0.1 与用户草图的三处偏差（请优先看这里）

用户给的结构是：

```yaml
registry: { tools: [...], skills: [...], mcps: [...] }
teamTemplate: { leader: …, member: { id, persona, tools: { read: { allow: … } } } }
```

本文按此实现，但有三处为了“校验可闭合、引用可解析”必须落成具体形状，语义不变：

| 偏差 | 草图 | 本文 | 原因 |
| --- | --- | --- | --- |
| 1 | `member:`（单数） | `members:`（列表） | 一个团队有 N 个成员模板；单数键装列表与全文其它键（`members`、`toolBindings`）不一致 |
| 2 | `- read: {effect: …}` | `- name: read` + `effect: …` | 单键映射没法做“闭集字段校验”（键本身就是字段名），错误信息也无法指向 `registry.tools[3].name` |
| 3 | `tools: { read: { allow: … } }` | `tools: { read: { authorization, io: {read,write,network} } }` | 一个工具可能“读 A、写 B”，扁平的 `allow` 装不下；`io` 是 v4 已冻结的三段式 lane，校验器现成、零归一化规则一致 |

另外 registry 条目多一个 **`source`** 字段（工具实现来自哪里）。它不是权限字段，是装配期
“该挂哪个模块”的依据——v4 的 `toolBindings[].owner` 就承担这个职责，搬进 registry 而已。

---

## 1. 缺陷的准确形状

现状（a1-cut）的实际公式是：

```text
EffectiveIO(member, tool) = ceiling(template(member)) ∩ restriction(团队级单条 binding)
```

三处证据：

1. `toolBindings[]` 的闭集是 `['owner','name','authorization','io','execution']`，
   **没有成员维度**；`owner` 是工具来源，不是成员身份（`packages/domain/blueprint/src/blueprint-v4.ts`）。
2. `memberIoCeilings[]` 的闭集是 `['templateId','io']`——只有**上界**，没有“这个工具在这个模板下的 lane”。
3. 装配把**同一个** `toolRestrictions` 数组挂给每个成员，注释原文 “carries no template association”
   （`packages/runtime/team-services/src/product-assembly.ts`，见 #855 的引文）。

后果不是“策略被拒绝”，而是**策略无处可写**；即使写出来，进程类还会被装配层拒绝：

```text
product-assembly.ts:1322-1353
  ToolBinding '…' declares a process-class execution boundary AND an IO lane narrower
  than the Member ceiling; … the narrower lane would be a claim no code path enforces
```

这段拒绝本身是**诚实**的：它宁可报错，也不发布一个没人执行的收窄。v6 要做的不是删掉这句话，
而是让“更窄的 lane”真的有代码路径执行它（§4 的逐工具进程面），然后这句话才可以被删除。

还有第四个缺陷，是用户这次点出来的：**权限挂在工具字段下面**。今天的 `toolBindings[].io`
读起来像“这个工具本身的属性”，但它实际是“某个成员用这个工具时的范围”。团队设计的最小单位是
**成员**，不是工具；工具只是被成员选中的东西。所以 v6 让 registry 只回答“工具是什么”，
成员回答“我选了哪些、各自多大范围”。

---

## 2. v6 语法

### 2.1 三个结构变化

```diff
 schemaVersion: 6

+# ① 共享登记表：可信词汇，只有“是什么”，没有任何权限
+registry:
+  tools:
+    - name: bash
+      source: dsh-native
+      effect: write
+      constraintMethod: pty
+
-teamTemplate 之外散落的 leader / members / toolBindings / memberIoCeilings
+teamTemplate:
+  leader:
+    templateId: leader
+    ioCeiling: {…}
+    tools: {…}
+  members:
+    - templateId: worker
+      ioCeiling: {…}          # ② ceiling 就写在成员身上，不再是一张按 templateId 索引的旁表
+      tools:                  # ③ 成员选定子集 + 每个工具的范围
+        bash:
+          authorization: ask
+          io: {…}
```

- `registry`：全队共享，**内容默认可信**（它由产品/部署提供，不是作者现场发明的）。
  条目只记四件事：`name`、`source`、`effect`（碰哪个 IO 轴）、`constraintMethod`（靠什么机制约束）。
  **registry 里没有 scope、没有 allow/deny、没有成员引用**。
- `teamTemplate`：`leader`（单个）+ `members`（列表），沿用 `templateId` 作为引用键
  （`memberEnvelopes[].templateId` 仍然指向它）。
- `memberIoCeilings` 删除，并入成员的 `ioCeiling`（**必填**，不再有“缺省 = 没上界”）。
- 成员的 `tools` / `skills` / `mcps` 是 registry 对应小节的**选定子集**：
  键必须存在于 registry（`BLUEPRINT_UNKNOWN_REGISTRY_REF`），没写 = 这个成员没有这个工具。
- 成员的工具清单是**完整白名单**：宿主默认工具集会被裁到“恰好这些名字”。
  这条取代了旧的 `capabilities.teamTools` 与 `capabilities.builtinToolDeny`——
  一个“默认给一堆、再列黑名单减掉”的模型，与“成员是自己选的子集”是两种相反的默认值。

### 2.2 registry 条目

| 字段 | 闭集 | 含义 |
| --- | --- | --- |
| `name` | 自由字符串，同小节内唯一 | 工具/技能/MCP 的名字；成员的 `tools:` 用它作键 |
| `source` | `dsh-native` \| `team-trusted-extension` \| `standalone-runner` \| `remote-provider` | 实现来自哪里（装配期决定挂哪个模块） |
| `effect` | `read` \| `write` \| `network` \| `no-persistent-effect` | 这个工具主要碰哪个 IO 轴 |
| `constraintMethod` | `fs` \| `subprocess` \| `pty` \| `none` | 约束靠什么落地（见下表） |

`constraintMethod` 决定执行器与“哪些 lane 可声明”，这一条是硬校验，不是提示：

| `constraintMethod` | 执行器（01 §2 的五种之一） | 可声明并强制的 lane | 说明 |
| --- | --- | --- | --- |
| `fs` | `provider-substitute`（FS） | `read`、`write` | 进程内的库调用，只能换掉 `ctx.fs`；`network` 只能 `deny` |
| `subprocess` | `sandbox-process` | `read`、`write`、`network` | 一次性子进程（`grep`/`glob` 由 PD-16 已接到这条面上） |
| `pty` | `sandbox-pty` | `read`、`write`、`network` | 持久终端；终端单一所有者，见 01 §3.2 |
| `none` | `in-process` | `read`、`write`、`network` | 工具体必须只经 `ctx.fs` / `ctx.web`；A9 面审计兜底 |

`effect` 与 `constraintMethod` 必须相容，否则拒绝（`BLUEPRINT_CONSTRAINT_EFFECT_MISMATCH`）：

- `pty` ⇒ `effect: write`（shell 什么都能干）；
- `none` + `effect: no-persistent-effect` ⇒ 纯内存/团队状态操作（`team_*`、技能）；
- **MCP 例外**：`source: remote-provider` 的条目，其范围由该服务自己实现，
  我们不中介。选中它 = 显式信任该服务，`io` 必须缺省，plan 里记 `laneSource: 'trusted-server'`。
  这一条必须写进作者文档，不能让它看起来像“已被约束”。

`skills` 小节只有 `name`：技能是提示词资源，不产生 IO，也就没有范围可声明。
`mcps` 小节是 `name`、`source`、`effect` 三个字段，**没有 `constraintMethod`**：
我们不为 MCP 提供任何机制级约束，写一个 `constraintMethod` 只会让人以为它被约束了。

### 2.3 成员：选定子集 + 范围

成员的 `tools` 是一个映射：键 = registry 里的工具名，值 = 这个成员用它的条件。

```yaml
tools:
  bash:
    authorization: allow | ask | deny      # 必填：起进程前要不要问人
    io:                                    # 可选：不写 = lane 等于该成员的 ceiling
      read:    { mode: …, allow: […], ask: […], deny: […] }
      write:   { … }
      network: { … }
```

`io` **可选**的必要性：`team_*` 这类工具没有“文件范围”可写。规则写清楚：

> 成员选定一个工具但没写 `io`，表示**该工具的 lane 就是该成员的 ceiling**。
> 这不是“无限制”，也不是“继承团队级”，而是一个明确的、可审计的取值；
> 编译器在 plan 里记 `laneSource: 'ceiling'`，事实里看得见。

`io` 三段式、三种 mode、locator 规则、零归一化**全部沿用 v4 已冻结的校验器**
（`BLUEPRINT_V4_IO_FIELDS` / `IO_RW_MODES` / `NETWORK_MODES`），不新造第二套语言。

### 2.4 完整例子（#855 的场景）

```yaml
schemaVersion: 6
blueprintId: exec-plane-demo
revision: 1
displayName: 执行面演示
description: 同一成员内 bash 只能碰 scratch、grep 只能读 src

registry:
  tools:
    - { name: read,   source: dsh-native, effect: read,    constraintMethod: fs }
    - { name: write,  source: dsh-native, effect: write,   constraintMethod: fs }
    - { name: edit,   source: dsh-native, effect: write,   constraintMethod: fs }
    - { name: grep,   source: dsh-native, effect: read,    constraintMethod: subprocess }
    - { name: glob,   source: dsh-native, effect: read,    constraintMethod: subprocess }
    - { name: bash,   source: dsh-native, effect: write,   constraintMethod: pty }
    - { name: web_fetch, source: dsh-native, effect: network, constraintMethod: none }
    - { name: team_create_member, source: dsh-native, effect: no-persistent-effect, constraintMethod: none }
  skills:
    - { name: code-review }
  mcps:
    - { name: fs-server, source: remote-provider, effect: read }

teamTemplate:
  leader:
    templateId: leader
    displayName: Leader
    persona: 协调者
    ioCeiling:
      read:    { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      write:   { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      network: { mode: deny, default: deny }
    tools:
      read:  { authorization: allow }
      bash:  { authorization: ask }
      team_create_member: { authorization: allow }

  members:
    - templateId: worker
      displayName: Worker
      persona: 实现者
      ioCeiling:                       # 必填：这个模板最多能做什么
        read:    { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
        write:   { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
        network: { mode: deny, default: deny }
      tools:
        # worker 的 bash：只能碰 scratch
        bash:
          authorization: ask
          io:
            read:    { mode: restricted, allow: ["@WORKSPACE@/scratch"], ask: [], deny: [] }
            write:   { mode: restricted, allow: ["@WORKSPACE@/scratch"], ask: [], deny: [] }
            network: { mode: deny, default: deny }
        # worker 的 grep：只能读 src（写为空）
        grep:
          authorization: allow
          io:
            read:    { mode: restricted, allow: ["@WORKSPACE@/src"], ask: [], deny: [] }
            write:   { mode: restricted, allow: [], ask: [], deny: [] }
            network: { mode: deny, default: deny }
        # 没写 io：lane = ceiling
        read: { authorization: allow }
      skills: [code-review]
      mcps:
        fs-server:
          authorization: allow
          # MCP 的 io 必须缺省（范围由服务自己实现，见 §2.2）
```

编译结果（同一成员、同一时刻）：

```text
EffectiveIO(worker, bash) = ceiling(worker) ∩ lane(worker, bash) = scratch
EffectiveIO(worker, grep) = ceiling(worker) ∩ lane(worker, grep) = src
EffectiveIO(worker, read) = ceiling(worker) ∩ ceiling(worker)    = @WORKSPACE@
```

bash 与 grep 的可见集**互不包含**，这正是“同一成员内不同工具互补 I/O”的表达能力，
也是今天缺的那一维。而 `read` 那一行说明“不写 io”不是漏洞，是一个有名字的取值。

### 2.5 校验规则（全部 fail-closed）

| 规则 | 拒绝码 |
| --- | --- |
| `schemaVersion` 不是 6 | `BLUEPRINT_VERSION_UNSUPPORTED`（错误信息含“请按 v6 重写”） |
| 同小节内 `name` 重复 | `BLUEPRINT_DUPLICATE_REGISTRY_NAME` |
| `effect` / `constraintMethod` 不在闭集 | `BLUEPRINT_UNKNOWN_EFFECT` / `BLUEPRINT_UNKNOWN_CONSTRAINT_METHOD` |
| `effect` 与 `constraintMethod` 不相容（如 `pty` + `read`） | `BLUEPRINT_CONSTRAINT_EFFECT_MISMATCH` |
| 声明了该执行器无法强制的 lane（如 `fs` + `network: allow`） | `BLUEPRINT_UNENFORCEABLE_LANE` |
| MCP 条目或选中项声明了 `io` | `BLUEPRINT_MCP_SCOPE_UNSUPPORTED`（宁可拒绝，不假装约束） |
| 成员 `tools`/`skills`/`mcps` 的键不在 registry | `BLUEPRINT_UNKNOWN_REGISTRY_REF` |
| 成员没有 `ioCeiling` | `BLUEPRINT_MEMBER_WITHOUT_CEILING`（不合成 `read: all`） |
| 某工具的 lane 比该成员 ceiling 更**宽** | `BLUEPRINT_LANE_EXCEEDS_CEILING`（宽出来的部分永远不会生效） |
| 两个成员用同一个 `templateId` | `BLUEPRINT_DUPLICATE_MEMBER_ID` |
| 装配期：某选定工具没有被任何挂载消费 | `REALM_DECLARATION_UNCONSUMED_TOOL`（“选了但没人接”必须可见） |

最后一条是**反向对账**：v6 让蓝图能写的东西变多，就必须同时能回答
“这条声明到底被哪条执行路径接住了”。没有消费方的选中项不允许静默存在。

### 2.6 合并与冲突

一个成员对一个工具只能有一条声明（映射的键天然唯一）。若作者想“大部分工具照旧、只收窄 bash”，
就在 `tools:` 里只给 bash 写 `io`，其余工具不写（= ceiling），**不需要重复抄 ceiling**。
v6 **不引入** `any` / `*` 通配：一个通配会立刻制造“哪条更具体、冲突怎么合并”的第二套语义，
正是本次要消灭的东西。若将来确实需要，作为语法扩展单独裁决，不改 v6 语义。

### 2.7 为什么必须断代，而不是给 v4/v5 加可选字段

三种语义并存的风险：

- `toolBindings`（团队级）与 `members[].tools`（成员级）**都合法**时，每个读者都要先判断这条规则属于哪一层；
- 旧的 v3→v4 合成路径会继续替作者猜 lane，旧蓝图升级后静默获得团队级语义；
- `capabilities.permissions` 与 `members[].tools` 并存时，同一个成员有**两套工具清单**，
  谁覆盖谁必须靠约定——这正是 #855 描述的“看起来生效、实际无效”的根源。

所以：**v6 解析器只接受 6**；v3/v4/v5 一律 `BLUEPRINT_VERSION_UNSUPPORTED`。
没有迁移工具，没有双解析，没有 `legacy` 标记。代价见 §6。

---

## 3. 编译与装配的改动

| 位置 | 改动 |
| --- | --- |
| `packages/domain/blueprint/src/blueprint-v6.ts`（新） | `registry` + `teamTemplate` 闭集、上表全部校验、版本戳、哈希参与字段 |
| `packages/domain/blueprint/src/index.ts` | 版本路由：只认 6；其余版本给 `BLUEPRINT_VERSION_UNSUPPORTED` |
| `packages/domain/blueprint/src/migration-report.ts` | **删除** v3→v4 的 `toolBindings` 合成路径 |
| `packages/domain/blueprint/src/schema.ts` | `capabilities` 块退役（`teamTools`/`builtinToolDeny`/`permissions` 不再被 v6 读取） |
| `packages/runtime/member-io-policy/src/compile.ts` | 右因子按 `(member.templateId, toolName)` 从成员 `tools` 取；缺省 = ceiling；未选中 = 该工具对该成员不可用 |
| `packages/runtime/team-services/src/product-assembly.ts` | 按成员过滤挂载与工具清单；新增未消费选中项对账；**P2 删除 `:1322-1353` 的进程类窄 lane 拒绝** |
| `packages/runtime/team-services/src/terminal-pty.ts` | 头注释 “A shell is not a ToolBinding… the ceiling IS the lane”**作废**；lane 来自成员 `tools.bash` |
| `docs/trial/*.yaml`、测试夹具 | 全部改写成 v6；v5 文件删除，不保留双份 |

`ioCeiling` 保留的理由：它是**授权来源**（上限），`tools.<name>.io` 是**收窄阀**。
如果把两者合并成一张表，“上限”就消失了，任何一条工具声明都会变成该模板的完整授权——
这会违反“只能收窄”的不变量，也会让“新增工具默认无权限”退化成“新增工具默认继承上限”。

`capabilities` 整体退役而不是改名：它原本就是“工具清单 + 权限 + 技能 + MCP”四件事的混合体，
这四件事在 v6 里分别落在 `registry`（词汇）、`tools`（选定与范围）、`skills`、`mcps`。

---

## 4. 逐工具的进程执行面（#855 B，本轮最大未知）

### 4.1 目标形状

今天：**每成员一个进程面**，策略 = 成员 ceiling（`a5sf-governed-realm.mjs` 的 shell face）。
v6 之后：**每个 process 类工具一个进程面**，策略 = 该工具编译后的 lane。

一个成员最多有 `bash` / `pwsh` 两个 PTY 面，加上 `grep` / `glob` 等一次性子进程面；
数量有界，且每个面只服务一个工具名，因此**不存在“同名工具两个面”的歧义**——
模型按名字调用 `bash`，一个成员只能有一个 `bash` 声明（映射键唯一）。

web 面**不需要**这一改动：PD-30 已经让 `availableFaces.web` 决定“网络收窄能否被装配”，
装了 web 传输的组合已经可以执行逐成员的网络 lane。所以本轮的未知只剩**进程面**。

### 4.2 为什么这是未知

现有实现有一条被刻意写下的前提（BL-16/BL-17）：**每个成员只有一个 process face**。
`product-assembly.ts` 的注释把理由写得很清楚：realm 只隔离 `fs`，
`mountNativeToolModules` 按设计拒绝在 realm 上挂 `terminals`/`subprocess` 消费模块。
改成每工具一面，要回答三个问题：

1. realm 能否为某个工具提供**该工具专属**的 `terminals`/`subprocess` 面，而不是成员级那一份？
2. 会话/域注册表（`terminal-pty.ts` 的 `PtyDomain`、`team-sandbox/src/terminal.ts`）
   能否按 `(member, tool)` 键存多个域，且不影响现有的“同成员同时只有一条命令在途”协议？
3. BL-16/BL-17 的既有测试是“断言只有一个面”，还是“断言面的行为正确”？
   前者需要改写，后者应当继续通过。

先读代码可以给出**倾向**（面本身是按 lane 安装的，键里加一个工具身份在结构上不冲突），
但不能替代实测：这正是 #855 说的“修复方案里最大的架构未知”。所以设 **PoC S-1**。

### 4.3 PoC S-1（P0 门，先做，失败即停）

**问题**：同一成员能否同时拥有两个受限进程面，各自执行自己的 lane，互不越界？

**夹具**（最小，不引入新工具）：一个 worker 模板，ceiling = `@WORKSPACE@` 读写；
`tools.bash.io` → 只读写 `@WORKSPACE@/scratch`；`tools.grep.io` → 只读 `@WORKSPACE@/src`。

**步骤**：

1. 用 v6 蓝图装配一个成员，确认两个工具各自编译出不同的 `EffectiveIO` 与 digest。
2. 在 `bash` 里执行 `cat @WORKSPACE@/src/x`：**必须失败**（内核拒绝，0 字节）。
3. 在 `bash` 里执行 `cat @WORKSPACE@/scratch/y`：必须成功。
4. 调用 `grep` 搜索 `@WORKSPACE@/src`：必须成功；搜索 `@WORKSPACE@/scratch`：必须拒绝。
5. 反向对照：把两个工具的 lane 都改成 ceiling，第 2/4 步应双双成功（证明差异来自 lane，
   不是来自别的机制）。

**通过**：2/3/4 全部符合，且 guard 事实里的 `planDigest` 与工具身份可区分。
**失败/停止条件**：必须让一个 realm 同时挂两个 `terminals` 服务才能实现，或
`member-execution`/`centre` 的既有不变量无法在不改核心语义的前提下容纳多面。
失败即把 PoC 结论写回本文与 04 问题 9，P2 不启动。

**成本**：一个 worktree、一套测试世界、两份 v6 夹具；不碰产品代码（PoC 可在分支上打补丁验证）。
**产物**：`dev/agent-workflow/evidence/execution-plane-20261207/poc-s1/`（日志、事实、结论）。

---

## 5. 运行时收窄（#855 D）为何放进本轮

#855 的期望 2 是“Leader 可调整任意实例、任意工具的实际执行范围，持久、可审计、可回退”。
这条**不是**新机制：仓库已有 policy revision 通道（`policyRevision`、`assertRevisionCurrent`、
realm 重挂载）。v6 要做的只是让这条通道的**作用对象**从“成员”细化到“成员 × 工具”，
否则运行时收窄仍然只能整成员收窄，v6 的表达能力在运行期又丢一半。

放在 **P6**（最后一段），理由：它依赖 P2 的逐工具面与 P3 的统一 plan；
在面还不存在时实现实例级 lane，会得到一个“写进 revision、没人执行”的空洞。

---

## 6. 代价（必须写清楚）

| 代价 | 说明 |
| --- | --- |
| 所有蓝图重写 | 仓库内 `docs/trial/*.yaml`、测试夹具、外部试用团队的蓝图都要按 v6 重写 |
| 既有 Team 实例不可加载 | 绑定 v5 蓝图的实例在升级后解析失败；处置是**重建**，不是迁移 |
| 工具清单必须写全 | 成员的工具是完整白名单；忘了写就是没有（fail-closed，但作者会感到“变啰嗦”） |
| BL-16/BL-17 语义改写 | “每成员一个进程面”改成“每 process 工具一个面”，相关测试与注释要同步改 |
| 进程/内存上限 | 面数量上限 = 该成员 process 类工具数（`bash`/`pwsh` 有界），需在装配期断言 |
| MCP 是信任边界 | 选中 MCP 即信任其服务；我们只能声明、不能强制，必须写进作者文档 |

前两条是用户明确选择的代价（“明确不再支持旧版蓝图”）；其余是本设计必须自己承担的。

---

## 7. 与 03 阶段计划的对应

| 阶段 | 本文件的哪部分 |
| --- | --- |
| P0 | §2 `registry` + `teamTemplate` 解析器与校验；§3 编译按成员取 lane；§4.3 PoC S-1；影子编译 |
| P1 | `subprocess` 类消费逐工具 lane（grep/glob 已由 PD-16 面接住，改为读成员 `tools` 的 lane） |
| P2 | §4 逐工具进程面；删除 `:1322-1353` 的拒绝；PTY 无 fork 启动臂（见 01 §3.2 / 04 问题 10） |
| P3 | FS/Web 消费同一 plan；web 面按成员 lane（PD-30 已有 `availableFaces.web` 口子） |
| P4 | 删 `TOOL_AXES`/`locatorOf`、去双层沙箱 |
| P5 | 默认打开；**删除 v3/v4/v5 解析路径与合成逻辑**（断代在此完成） |
| P6 | §5 运行时逐工具收窄 |

> 断代时机说明：v6 解析器在 P0 就位（这样所有新夹具从第一天就是 v6），但**旧版本解析路径
> 到 P5 才删除**。中间阶段两者并存，只用于让实施分支能跑旧测试；
> 合入 master 的最终状态只有 v6。这一点必须在 P5 的门里逐条核对，不能留“兼容分支忘了删”。

---

## 8. 未决

- **问题 9（04）**：PoC S-1 的结论决定 P2 的可行性；在结论出来前，P2 只是计划，不是承诺。
- **问题 11（04）**：`grep`/`glob` 现在通过 `registry.tools[].constraintMethod: subprocess`
  被点名，不再依赖 `capabilities.permissions` 的 7 个名字闭集；仍需 PoC S-1 第 4 步证明
  “点名之后装配真的会挂载并消费”。
- **`teamTemplate` 只收了 `leader`/`members`**：`memberEnvelopes`（按 `templateId` 索引的
  变更操作令牌）与 `policyStates` 仍是顶层。它们与本轮的 IO 法则无关，本轮不动；
  若要一并收进 `teamTemplate`，是另一次纯机械的语法整理，需单独裁决。
- **`exec` 白名单**：v6 的作者语法只有 `read`/`write`/`network` 三段（沿用 v4 冻结形状）。
  `process.programs`（02 §5.2 / A6）由编译器按平台生成，作者还不能逐工具声明。
  需要一层“允许执行哪些程序”的作者表达时，作为 lane 扩展单独裁决。
