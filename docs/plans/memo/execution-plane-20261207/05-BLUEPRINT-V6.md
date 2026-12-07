# 05 — 蓝图 v6：把 `ToolRestriction(member, tool)` 真正落到语法里

> 本文回答 PR 审查的阻塞项 **B1**，并给出用户 2026-12-08 的裁决：
> **更新一版蓝图语法、明确不再支持旧版；#855 的相关工作纳入本轮计划，不另开一轮。**
>
> 结论先行：这不是新增设计，而是**实现追上已经冻结的公式**。两轴法则从一开始写的就是
> `EffectiveIO(member, tool, call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member, tool)`
> （`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md` 与 `ADR.md`，引文见 #855）。
> 实现里右因子丢了 `member` 维度，于是“同一成员内 bash 只能读写 A、grep 只能读 B”写不出来；
> v6 把这一维加回去。

---

## 0. 裁决摘要（2026-12-08）

| 事项 | 结论 |
| --- | --- |
| 蓝图语法 | **升到 v6**；`toolBindings[]` 增加必填的 `memberTemplateId` |
| 旧版蓝图（v3/v4/v5） | **明确不支持**：解析期拒绝，无迁移、无退化映射、无 `legacy: true` |
| v3→v4 的 `toolBindings` 合成 | **删除**（`migration-report.ts` 的合成路径），不再有“系统替作者猜 lane”的分支 |
| #855 工作包 | A（载体）、B（进程类逐绑定执行面）、C（grep/glob 接入）、D（运行时收窄）**全部纳入本轮阶段计划** |
| 单独一轮 #855 | **不安排**。#855 只解决“载体”这一半，留下进程面与运行时通道，单独做会再次分裂 |
| 已知实例 | 升级后绑定旧蓝图的既有 Team 实例**不可加载**；处置 = 用 v6 蓝图重建，不是迁移 |

“不安排单独一轮”的理由：#855 的期望 1/2/3 是一个整体——**可声明、可执行、可运行时收窄**。
只做 A 会得到“写得出来但执行面拒绝”的新一轮 `声明 ≠ 生效`，正是 #842/#843/#855 反复记录的同一类缺陷。

---

## 1. 缺陷的准确形状

现状（a1-cut）的实际公式是：

```text
EffectiveIO(member, tool) = ceiling(template(member)) ∩ restriction(team 级单条 binding)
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
而是让“更窄的 lane”真的有代码路径执行它（§4 的逐绑定进程面），然后这句话才可以被删除。

---

## 2. v6 语法

### 2.1 变更（只加一个字段，但语义是断代）

```diff
 toolBindings:
   - owner: dsh.subprocess
     name: bash
+    memberTemplateId: worker
     authorization: ask
     io: { read: …, write: …, network: … }
     execution: { implementationOrigin: dsh-native, executionBoundary: confined-subprocess }
```

- `memberTemplateId` **必填**，闭集引用本蓝图 `templates[].id`（含 leader 模板）；
  不是自由字符串，不从 argv/cwd 推断。
- 其余字段、`io` 三段式、零归一化规则、`memberIoCeilings` 的形状**全部不变**。
- v6 = v5 + 这一个字段；`schemaVersion: 6`。

### 2.2 完整例子（#855 的场景）

```yaml
schemaVersion: 6

templates:
  - id: worker
    # …（其余模板字段不变）

memberIoCeilings:
  - templateId: worker
    io:
      read:    { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      write:   { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      network: { mode: deny, default: deny }

toolBindings:
  # worker 的 bash：只能碰 scratch
  - memberTemplateId: worker
    owner: dsh.subprocess
    name: bash
    authorization: ask
    io:
      read:    { mode: restricted, allow: ["@WORKSPACE@/scratch"], ask: [], deny: [] }
      write:   { mode: restricted, allow: ["@WORKSPACE@/scratch"], ask: [], deny: [] }
      network: { mode: deny, default: deny }
    execution: { implementationOrigin: dsh-native, executionBoundary: confined-subprocess }

  # worker 的 grep：只能读 src（写为空）
  - memberTemplateId: worker
    owner: dsh.search
    name: grep
    authorization: allow
    io:
      read:    { mode: restricted, allow: ["@WORKSPACE@/src"], ask: [], deny: [] }
      write:   { mode: restricted, allow: [], ask: [], deny: [] }
      network: { mode: deny, default: deny }
    execution: { implementationOrigin: dsh-native, executionBoundary: confined-subprocess }
```

编译结果（同一成员、同一时刻）：

```text
EffectiveIO(worker, bash) = ceiling(worker) ∩ lane(worker, bash) = scratch
EffectiveIO(worker, grep) = ceiling(worker) ∩ lane(worker, grep) = src
```

两者**互不包含**，这正是“同一成员内不同工具互补 I/O”的表达能力，也是今天缺的那一维。

### 2.3 校验规则（全部 fail-closed）

| 规则 | 拒绝码 |
| --- | --- |
| `memberTemplateId` 缺失/非字符串/空 | `BLUEPRINT_FIELD_REQUIRED`（沿用既有闭集校验风格） |
| 引用了本蓝图不存在的模板 | `BLUEPRINT_UNKNOWN_TEMPLATE_REF` |
| 同一 `(memberTemplateId, owner, name)` 出现两次 | `BLUEPRINT_DUPLICATE_BINDING`（不取交集、不后者覆盖） |
| binding 的 lane 比该模板 ceiling 更**宽** | `BLUEPRINT_LANE_EXCEEDS_CEILING`（宽出来的部分永远不会生效） |
| 有 binding 但该模板没有 `memberIoCeilings` 行 | `BLUEPRINT_BINDING_WITHOUT_CEILING`（不合成 `read: all`） |
| 装配期：某 binding 没有被任何挂载消费 | `REALM_DECLARATION_UNCONSUMED_BINDING`（“声明了但没人用”必须可见） |

最后一条是新增的**反向对账**：v6 让蓝图能写的东西变多，就必须同时能回答
“这条声明到底被哪条执行路径接住了”。没有消费方的 binding 不允许静默存在。

### 2.4 合并与冲突

同一 `(template, owner, name)` 只允许一条 binding。若作者想“大部分工具照旧、只收窄 bash”，
就为每个工具各写一条——**重复是显式的代价**，换取零隐式默认。
v6 **不引入** `any` / `*` 通配：一个通配会立刻制造“哪条更具体、冲突怎么合并”的第二套语义，
正是本次要消灭的东西。若将来确实需要，作为语法扩展单独裁决，不改 v6 语义。

### 2.5 为什么必须断代，而不是给 v4/v5 加一个可选字段

可选字段意味着“缺省 = 团队级”，两种语义并存：

- 每个读者都要先判断“这条 binding 是团队级还是模板级”，而**两种都合法**；
- 旧的 v3→v4 合成路径会继续替作者猜 lane，旧蓝图升级后静默获得团队级语义；
- 这正是 #855 描述的“看起来生效、实际无效”的根源，不能用兼容层掩盖。

所以：**v6 解析器只接受 6；v3/v4/v5 一律 `BLUEPRINT_VERSION_UNSUPPORTED`，错误信息给出
“该版本已停止支持，请按 v6 重写”**。没有迁移工具，没有双解析，没有 `legacy` 标记。
代价见 §6。

---

## 3. 编译与装配的改动

| 位置 | 改动 |
| --- | --- |
| `packages/domain/blueprint/src/blueprint-v6.ts`（新） | v6 闭集、校验、版本戳、哈希参与字段 |
| `packages/domain/blueprint/src/index.ts` | 版本路由：只认 6；其余版本给 `BLUEPRINT_VERSION_UNSUPPORTED` |
| `packages/domain/blueprint/src/migration-report.ts` | **删除** v3→v4 的 `toolBindings` 合成路径 |
| `packages/runtime/member-io-policy/src/compile.ts` | 右因子按 `(member.templateId, toolName)` 选取；缺 binding = 未绑定 |
| `packages/runtime/team-services/src/product-assembly.ts` | 按模板过滤 `toolRestrictions`（不再“同一数组挂给所有人”）；新增未消费 binding 对账 |
| 同上 `:1322-1353` | 进程类窄 lane 的拒绝**在 P2 删除**（届时逐绑定进程面已存在） |
| `packages/runtime/team-services/src/terminal-pty.ts` | 头注释“A shell is not a ToolBinding… the ceiling IS the lane”**作废**；lane 来自 binding |
| `docs/trial/*.yaml`、测试夹具 | 全部改写成 v6；v5 文件删除，不保留双份 |

`memberIoCeilings` 保留的理由：它是**授权来源**（上限），binding 是**收窄阀**。
如果把两者合并成一张表，“上限”就消失了，任何一条 binding 都会变成该模板的完整授权——
这会违反“只能收窄”的不变量，也会让“新增工具默认无权限”退化成“新增工具默认继承上限”。

---

## 4. 逐绑定的进程执行面（#855 B，本轮最大未知）

### 4.1 目标形状

今天：**每成员一个进程面**，策略 = 成员 ceiling（`a5sf-governed-realm.mjs` 的 shell face）。
v6 之后：**每个 process 类 binding 一个进程面**，策略 = 该 binding 编译后的 lane。

一个成员最多有 `bash` / `pwsh` 两个 PTY 面，加上 `grep` / `glob` 等一次性子进程面；
数量有界，且每个面只服务一个工具名，因此**不存在“同名工具两个面”的歧义**——
模型按名字调用 `bash`，只有一个 `bash` binding 能存在（重复即 `BLUEPRINT_DUPLICATE_BINDING`）。

web 面**不需要**这一改动：PD-30 已经让 `availableFaces.web` 决定“网络收窄能否被装配”，
装了 web 传输的组合已经可以执行逐模板的网络 lane。所以本轮的未知只剩**进程面**。

### 4.2 为什么这是未知

现有实现有一条被刻意写下的前提（BL-16/BL-17）：**每个成员只有一个 process face**。
`product-assembly.ts` 的注释把理由写得很清楚：binding realm 只隔离 `fs`，
`mountNativeToolModules` 按设计拒绝在 binding realm 上挂 `terminals`/`subprocess` 消费模块。
改成每 binding 一面，要回答三个问题：

1. realm 能否为某个 binding 提供**该 binding 专属**的 `terminals`/`subprocess` 面，
   而不是成员级那一份？
2. 会话/域注册表（`terminal-pty.ts` 的 `PtyDomain`、`team-sandbox/src/terminal.ts`）
   能否按 `(member, binding)` 键存多个域，且不影响现有的“同成员同时只有一条命令在途”协议？
3. BL-16/BL-17 的既有测试是“断言只有一个面”，还是“断言面的行为正确”？
   前者需要改写，后者应当继续通过。

先读代码可以给出**倾向**（面本身是按 lane 安装的，键里加一个 binding 身份在结构上不冲突），
但不能替代实测：这正是 #855 说的“修复方案里最大的架构未知”。所以设 **PoC S-1**。

### 4.3 PoC S-1（P0 门，先做，失败即停）

**问题**：同一成员能否同时拥有两个受限进程面，各自执行自己的 lane，互不越界？

**夹具**（最小，不引入新工具）：一个 worker 模板，ceiling = `@WORKSPACE@` 读写；
两条 binding：`bash` → 只读 `@WORKSPACE@/scratch`；`grep` → 只读 `@WORKSPACE@/src`。

**步骤**：

1. 用 v6 蓝图装配一个成员，确认两条 binding 各自编译出不同的 `EffectiveIO` 与 digest。
2. 在 `bash` 里执行 `cat @WORKSPACE@/src/x`：**必须失败**（内核拒绝，0 字节）。
3. 在 `bash` 里执行 `cat @WORKSPACE@/scratch/y`：必须成功。
4. 调用 `grep` 搜索 `@WORKSPACE@/src`：必须成功；搜索 `@WORKSPACE@/scratch`：必须拒绝。
5. 反向对照：把两条 binding 的 lane 都改成 ceiling，第 2/4 步应双双成功（证明差异来自 lane，
   不是来自别的机制）。

**通过**：2/3/4 全部符合，且 guard 事实里的 `planDigest` 与 binding 身份可区分。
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

放在 **P6**（最后一段），理由：它依赖 P2 的逐绑定面与 P3 的统一 plan；
在面还不存在时实现实例级 lane，会得到一个“写进 revision、没人执行”的空洞。

---

## 6. 代价（必须写清楚）

| 代价 | 说明 |
| --- | --- |
| 所有蓝图重写 | 仓库内 `docs/trial/*.yaml`、测试夹具、外部试用团队的蓝图都要按 v6 重写 |
| 既有 Team 实例不可加载 | 绑定 v5 蓝图的实例在升级后解析失败；处置是**重建**，不是迁移 |
| 作者负担 | 每个模板的每个工具各一条 binding；工具多的蓝图会变长 |
| BL-16/BL-17 语义改写 | “每成员一个进程面”改成“每 process binding 一个面”，相关测试与注释要同步改 |
| 进程/内存上限 | 面数量上限 = 该成员 process 类 binding 数（`bash`/`pwsh` 有界），需在装配期断言 |

前两条是用户明确选择的代价（“明确不再支持旧版蓝图”）；后三条是本设计必须自己承担的。

---

## 7. 与 03 阶段计划的对应

| 阶段 | 本文件的哪部分 |
| --- | --- |
| P0 | §2 v6 解析器 + 校验；§3 编译按模板选取；§4.3 PoC S-1；影子编译 |
| P1 | subprocess 类消费 per-binding plan（grep/glob 已由 PD-16 面接住，改为读 binding lane） |
| P2 | §4 逐绑定进程面；删除 `:1322-1353` 的拒绝；PTY 无 fork 启动臂（见 01 §3.2 / 04 问题 10） |
| P3 | FS/Web 消费同一 plan；web 面按模板 lane（PD-30 已有 `availableFaces.web` 口子） |
| P4 | 删 `TOOL_AXES`/`locatorOf`、去双层沙箱 |
| P5 | 默认打开；**删除 v3/v4/v5 解析路径与合成逻辑**（断代在此完成） |
| P6 | §5 运行时逐工具收窄 |

> 断代时机说明：v6 解析器在 P0 就位（这样所有新夹具从第一天就是 v6），但**旧版本解析路径
> 到 P5 才删除**。中间阶段两者并存，只用于让实施分支能跑旧测试；
> 合入 master 的最终状态只有 v6。这一点必须在 P5 的门里逐条核对，不能留“兼容分支忘了删”。

---

## 8. 未决

- **问题 9（04）**：PoC S-1 的结论决定 P2 的可行性；在结论出来前，P2 只是计划，不是承诺。
- **问题 11（04）**：`grep`/`glob` 目前不在 `capabilities.permissions` 的 7 个名字里，
  它们靠平面层的 `fs.read` 规则受裁。v6 的 binding 对它们是否足够“点名”？
  PoC S-1 的第 4 步会顺带回答；若不够，需要扩 `capabilities.permissions` 的闭集
  （那是另一处封闭枚举，必须单独裁决）。
