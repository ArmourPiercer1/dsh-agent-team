# Issue #855 — 逐工具 IO 上界：`(模板|实例, tool) → io` 权威载体的修复方案

**状态：草案，未实现（draft, unimplemented）。** 本文只是设计方案与探测计划，**没有任何代码落地，没有跑过门禁/测试/宿主，不构成任何 PASS 主张**。分支约定：本计划实施时独立开 `fix/855-pertool-io-<阶段>` 分支 + 独立 worktree（1 task = 1 branch = 1 worktree = 1 writer）。
**提出：** 2026-11（`pertool-io-check` / `gov-surface-check` 两份只读勘察之后）。
**严重级：** HIGH —— 授权载体缺失，不是"少一个便利字段"；它使 Alpha.5 两轴上界定律的一半（`ToolRestriction(member,tool)`）在产品面上不可声明。
**证据性质：** 本文所有断言均带 `file:line`，标注为 OBSERVED（已读源码/测试）或 INFERRED（由已读代码推理）；读不到的一律标 UNKNOWN，不猜。

---

## 1. 问题陈述

**一句话：** `EffectiveIo(member, tool, call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member, tool)` 这条两轴上界定律（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:33`）中的第二轴在产品蓝图里**没有可书写的载体**——`memberIoCeilings[]` 只有 `(template) → io`，`toolBindings[]` 只有 `(tool) → io` 且是**团队级、不关联模板**，因此 `(模板|成员实例, tool) → io` 这一格在 v4/v5 中都不存在。

### 1.1 当前的公式（现状 = 团队级取交集）

```
Effective(member, tool) = ceiling(templateId)  ∩  teamToolRestriction(tool)
                            ↑ compile.ts:115   ↑ product-assembly.ts:803-814
```

- 第一项按模板查：`packages/runtime/member-io-policy/src/compile.ts:115` — `const ceiling = findMemberIoCeiling(blueprint, member.templateId)`；查不到即 `refuse('MEMBER_CEILING_UNDECLARED', …)`（`compile.ts:120`）。查找器 `findMemberIoCeiling` 只按 `templateId` 命中（`packages/domain/blueprint/src/blueprint-v4.ts:643-648`）。
- 第二项按工具查，但**不带模板**：`packages/runtime/team-services/src/product-assembly.ts:797-814`（注释原文 "TEAM-SCOPED TOOL BINDINGS APPLY TO EVERY MEMBER … carries no template association"），`:803` 取整个数组 `bound.toolBindings`，`:809-814` 把**同一份数组**拷给每个派生成员：`selected.map(entry => ({ templateId, instanceGeneration, ceiling: entry.io, ...toolRestrictions }))`。
- 残余 token 已承认这一格缺失：`product-assembly.ts:196-206` 的 residual token 表含 `'blueprint-tool-bindings-not-member-scoped'`。

**直接后果（三条，按用户可见度排序）：**

1. 同一成员上无法让 `bash` 只读 A、让 `grep` 只读 B —— 两者共享同一份团队级 restriction；想让它们不同，只能让**所有成员的所有同名工具**一起变（`product-assembly.ts:809-814`）。
2. 进程类工具（`execution.executionBoundary === 'confined-subprocess'`）的**任何**收窄都被直接拒绝：`product-assembly.ts:1432-1466` 判 `processClass`，随后 `refuse('REALM_DECLARATION_INVALID', …)`，理由原文大意：shell 执行在受限进程面上，该面的 policy **就是 ceiling**，更窄的 lane 是"没有任何代码路径兑现的主张"。`mount.ts:1000-1009` 同样 `continue` 跳过 process-class binding 的 IO realm。所以今天 `bash` 的逐工具收窄**不是"不生效"，而是"声明即报错"**。
3. Leader 运行时只能改 `allow/ask/deny` 三态（`packages/tools/src/tools.ts:1519-1559` 的 `permissionSpec('grant'|'revoke')`），改不了某个实例某个工具的 io lane。

### 1.2 三条用户验收目标（其余一切设计都服从这三条）

| # | 目标 | 判定口径 |
| --- | --- | --- |
| G1 | 蓝图能为 `(模板, tool)` 声明 io | 文档校验通过后，编译产物里该 bindings 条目带**自己的** `effective`，且携带 `toolBindingIdentity` 可归因 |
| G2 | 运行时 Leader 能调整 `(实例, tool)` 的 scope | 收窄立即生效（新 policy revision）；加宽默认被拒 |
| G3 | 执行**仍然**走既有 governed fs / sandbox 服务，绝不重写原生工具 | 无 `ToolDefinition` 改动，无 upstream patch（`CORE PATCH BUDGET = 0`），收窄只改"喂给"服务的 lane，不改工具实现 |

`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:35` 的"**绝不修改 Core/原生 ToolDefinition**"是硬约束，G3 不是偏好。

---

## 2. 不变量与约束（带原文锚点）

| # | 不变量 | 锚点 |
| --- | --- | --- |
| I1 | 两轴上界定律：生效集合必须同时 ⊆ 成员 ceiling 与工具 restriction | `ARCHITECTURE.md:33` |
| I2 | 缺声明 ≠ 授权（fail-closed） | `compile.ts:120` `MEMBER_CEILING_UNDECLARED`；`:15-21` 文件头 fail-closed 法则 |
| I3 | 审批永不扩宽 ceiling；一次性授权不可复用 | `packages/runtime/member-io-policy/src/approval-takeover.ts:78`（`APPROVAL_SCOPE_UNBOUND`）、`:80`（`APPROVAL_CANNOT_WIDEN`）、`:262` |
| I4 | 陈旧 generation / revision 必须被拒 | `compile.ts:184-185`（`STALE_POLICY_REVISION`）；`mount.ts:290-296`（BL-17 拒绝说明） |
| I5 | **CORE PATCH BUDGET = 0**：upstream 保持 clean，只用公开 seam；需要改 upstream 的路径是 `CORE_SEAM_BLOCKER`，不是待办 | `AGENTS.md`（根，红线段） |
| I6 | **新增语法只有两态：接受即生效，或类型化拒绝。禁止"接受但忽略"**（本文的核心防线，针对 `M-08/M-09` 的 label-without-mechanism 先例） | `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md`（`M-08` 行 FINAL-DOCS 注 + `§1.6.1(a)`） |
| I7 | 不新增 wire 字段，除非有显式论证；闭集字段表不得静默扩张 | `packages/domain/blueprint/src/schema.ts:483-491`（`PERMISSION_TOOL_NAMES` 七名闭集）、`:508`、`:514`；`blueprint-v4.ts:429`（未知字段拒绝） |
| I8 | 1 task = 1 branch = 1 worktree = 1 writer；gated 历史禁止 force-push | `AGENTS.md`（git 纪律段）、`docs/ROUTER_RULES.md` |
| I9 | 每个 PR 必须过 `scripts/ci-pr-gate.mjs --full`（`scripts/ci-pr-gate.mjs:2261` 默认 `full: false`，`:2300` 接受 `--full`）；凡涉及执行面语义的结论需**真实宿主**证据（C2），host-free（C1）不足以宣布 DONE | `docs/TEST_METHODS.md`；`TOOL-ACCEPTANCE-MATRIX.md` 的 C1/C2 分层 |
| I10 | 原生工具"原样挂载"，沙箱化靠 Cordis isolate 组合，不靠改工具 | `install.ts:497-520`（嵌套 `isolate` 链）、`:844-943`（`installToolBindingRealm`） |

**为什么 I5 在这里不紧张：** 本方案所需的三个 seam 全部已存在且是公开的 —— `ctx.isolate(service, Symbol(label))`（`install.ts:497-520`、`:899-906`）、`installToolBindingRealm`（`install.ts:844-943`）、`MountA5sfRealmInput`（`mount.ts:820-870`）。因此**不需要任何 upstream patch**，这也是选中本路线而非"改 Core 让 tool 自带 policy"的理由。

---

## 3. 工作包

### P0（前置探测，非交付物）— 最大未知：`confined-subprocess` 能否 per-binding 实例化

**为什么它是最大未知：** 成员级的嵌套 isolate 链是 `root.isolate('fs')` → `.isolate('subprocess', Symbol('member-subprocess:<id>'))` → `.isolate('web')` → `.isolate('terminals')`（`install.ts:497-520`，注释明确"一次 isolate 调用只服务一个，兄弟 isolate 不可见"）；而**绑定级 realm 只挂 fs**：`install.ts:899-906` 只有 `root.isolate('fs', Symbol('binding:'+key))`，且 `:927` 的 faces 是 `Object.freeze({ fs: 'confined', subprocess: null, web: null, terminals: null })`。同时 `mount.ts:1625-1653` 会**拒绝**在 `faces.subprocess === null` 的 realm 上挂注入 `subprocess` 的原生模块。三者合起来的含义：per-binding 进程面要么不存在，要么必须新开一个 isolate 并真的挂上一个 confined provider —— 这是"能不能做"的问题，**不能靠读代码断言，必须先探。**

**这是 GO/NO-GO 门，必须先于 B 的任何实现。** 探测步骤（全部 host-free 可做，除第 6 步）：

| 步骤 | 做法 | 判定 |
| --- | --- | --- |
| P0-1 | 在 `packages/runtime/test/` 写一次性 spike：以 `installToolBindingRealm` 的方式造 binding realm 的 scoped ctx，再在其上 `.isolate('subprocess', Symbol('binding-subprocess'))`，挂 `createConfinedSubprocessClass(base, { effective: binding.effective, … })` | `scoped.get('subprocess')` 解析到**新的** confined 实例；sibling realm 看到的仍是自己的实例（隔离负控） |
| P0-2 | 断言 no-fallback：base 的 `subprocess` 从未被解析（参照 `install.ts:370-380`"requires live base class, never falls back to host subprocess" 的既有不变量） | 一个故意被 lane 拒绝读取的目录，经 `rg` 执行必须：typed deny + 0 进程 + 0 字节，且不出现 host 进程 |
| P0-3 | 同一成员两个 binding（不同 lane）交叉读对方允许区 | 两侧均被拒 ⇒ 无串道；两侧均成功 ⇒ **NO-GO** |
| P0-4 | 成本测量：每 binding 一份 provider/fiber/Landlock profile/launcher 的开销；两个 binding × 4 成员的组合数量 | 记录实测数字（不设阈值，只留证据给 owner 裁决） |
| P0-5 | 生命周期：进程树清理、lease、realm dispose 时 profile 是否泄漏 | 无残留子进程 |
| P0-6 | （C2，真实宿主）用真实 Landlock launcher 重跑 P0-2 | 内核层拒绝真的发生（不是仅 Service 层） |

**探测结论的三种去向：**
- **GO（搜索面 spec 内可行、shell 面另有语义问题）** → B 拆成 B1（搜索 consumer，per-call，低风险）与 B2（shell consumer，需 owner 裁决），见下。
- **NO-GO** → B 记为 **UNSUPPORTED**，保留 typed refusal（`REALM_DECLARATION_INVALID`），A/C/D 照常交付；验收矩阵中 `bash` 收窄一行降级为 `UNSUPPORTED`，**不是** PASS。文档必须同步写清"进程类工具的逐工具收窄本轮不支持"。
- **部分 GO（仅 rg 这类 per-call 调用可行）** → 走 B1，B2 留 backlog。

> 补充一个已在源码里读到、但**属于产品裁决而非探测结果**的事实：受限终端面把每条命令当作 realm 受限 `subprocess` 面的**受限子进程**执行，注释原文 "a PTY cannot ride the Landlock profile"（`install.ts:135-144`、`:397-411`）。而当前产品路径给 shell 挂的是**持久 PTY**：`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:490-505` 的 `mode:'pty'`，且该面的 policy 取 ceiling（`:465-486`，注释"the ceiling the ONE compiler produced IS the shell lane"）。因此**逐工具窄 lane 的 `bash` 只能是"每命令一个受限子进程"**，会失去持久状态（`cd`/环境变量/后台任务不跨命令存活）。这不是 bug，是语义取舍，必须由 owner 显式裁决并在 release notes 披露；不裁决就不得实现 B2。

### 工作包 A — 语法载体与编译投影

**目标：** 让蓝图能写 `(模板, tool) → io`，并让它进入编译产物；**接收即生效或类型化拒绝**（I6）。

**载体建议：在现有 v4 `memberIoCeilings[]` 条目内新增一个可选嵌套族 `toolRestrictions[]`**，而不是给 `toolBindings[]` 加 `memberTemplateId`：

```yaml
memberIoCeilings:
  - templateId: worker
    io: { read: {…}, write: {…}, network: { mode: restricted } }
    toolRestrictions:                    # 新增，可选
      - tool: bash
        io: { read: {…}, write: {…}, network: { mode: restricted } }
```

**版本裁决：不加 v6，用 v4 的可选字段（推荐）。** 理由逐条：
1. **默认语义逐字节不变**：`memberIoCeilings` 条目目前是闭集 `['templateId','io']`（`blueprint-v4.ts:90` `BLUEPRINT_V4_MEMBER_CEILING_FIELDS`），加可选键后，不带该键的旧文档解析结果完全一致。
2. **哈希不漂移有了机制保证**：可哈希投影只包含**已声明**的族（`blueprint-v4.ts:628-633`），缺省字段不出现 ⇒ 旧文档 `contentHash` 不变；但仍须用 golden hash 测试**钉住**（见下），不能只靠读代码。
3. **v5 自动继承，不需要第二次 bridge**：v5 顶层 = v4 顶层 + `reviewRouting`（`packages/domain/blueprint/src/blueprint-v5.ts:47-50`，`:44` 只有 `reviewRouting`；`:41` `SCHEMA_VERSION = 5`），且 v5 校验委托 v4 core ⇒ v4 内加法自动被 v5 接受。走 v6 会再造一条 v5→v6 迁移桥，收益为零。
4. **模板作用域是结构性的**：模板 id 在条目里天然唯一，不会出现同一 `owner/name` 在两处重复而触发"后者覆盖前者"。
5. **驳回扁平方案的理由（成本最低但风险最高）**：给 `toolBindings[]` 加 `memberTemplateId` 会让同一 `(owner,name)` 出现多条，而下游键是裸工具名且后者覆盖前者 —— `packages/runtime/src/plugin/vnext/centre-install.mjs:83-117`（`perTool[toolName] = {...}`）、`a5sf-governed-realm.mjs:391-399`（`compiled.bindings.filter(e => e.toolName === 'bash').at(-1)`）。这会把"作用域缺失"换形为"静默覆盖"。

**改动面（file:line）：**

| 层 | 文件:行 | 改动 |
| --- | --- | --- |
| 域语法 | `packages/domain/blueprint/src/blueprint-v4.ts:87-100`、`:195-206`、`:598-610`、`:628-633` | 条目闭集加 `toolRestrictions`；新增 `V4ToolRestrictionAuthoring` 类型；族校验里逐条校验（工具名合法性沿用发射侧闭集，不收窄不扩宽）；可哈希投影仅在存在时纳入 |
| 域校验 | `blueprint-v4.ts:429` | 未知字段检查照旧 —— 新键必须进入闭集，否则旧文档仍通过而新字段被静默拒绝（见风险 R6） |
| 投影 | `packages/domain/vnext-field-mapping/src/v4-authoring-map.ts:240-300`（`projectCeilingLane` / `projectV4MemberIoCeiling`） | 新增同构的条目内子投影，**复用同一套 rw/network 映射表**，未知键仍 `reject('unmapped-source-field')`，缺字段仍 `reject('missing-source-field')`，产出深冻结 |
| 编译 | `packages/runtime/member-io-policy/src/compile.ts:237-282`（`projectToolIoRestriction`） | 新增"模板×工具"投影，产出与团队级 restriction **同形状**的对象（含 `authorization`、`execution{implementationOrigin,executionBoundary}`、`bindingIdentity = owner/name`），保证下游无需分支 |
| 装配 | `packages/runtime/team-services/src/product-assembly.ts:789-814` | 派生成员时，在团队级 restriction 之上再叠模板级；`toolRestrictions` 的 team 级拷贝行为保持不变（默认路径零变化） |
| 生效因子 | `compile.ts:136-150`（`derivePolicyRevision`） | revision 输入必须纳入新增因子；否则 lane 变了而 revision 不变，会撞 `STALE_POLICY_REVISION` 语义（I4） |

**交集可交换 ⇒ 无优先级歧义**：`Effective = ceiling(template) ∩ teamToolRestriction(tool) ∩ templateToolRestriction(template,tool)`。三因子都是交集，顺序不产生语义差异；因此**不引入"谁覆盖谁"的规则**，这也避免一个常见的第二权威。

**失败模式（必须各有测试）：**
- 声明的工具不在绑定的工具闭集内 → 类型化拒绝（不要静默忽略）。
- 某工具同时有团队级与模板级 restriction → 取交集；若交集为空集 → 与现状一致的 deny-all，不得变成"无限制"（`compile.ts:237-282` 已有 all+empty deny ⇒ `'no-additional-narrowing'` 的既定语义，勿改）。
- 模板级 restriction **宽于** ceiling → 拒绝（`REALM_DECLARATION_INVALID`，复用现有码 + `reason` 判别，**不新增错误码族**，见 I7）。
- 模板级 restriction 命中的工具是 process-class 且 B 未落地 → **必须拒绝**（I6），不得"接受但忽略"。

**测试（RED 先写）：**
- `packages/domain/test/a5sf-v4-tool-restriction-grammar.test.ts` — `REJECTS_UNKNOWN_KEY`、`REJECTS_MISSING_IO_LANE`、`REJECTS_RESTRICTION_WIDER_THAN_CEILING`、`ACCEPTS_PER_TOOL_LANE`。
- `packages/domain/test/a5sf-v4-tool-restriction-hash-stability.test.ts` — `ABSENT_FIELD_KEEPS_LEGACY_CONTENT_HASH`（对 v4/v5 各取一个既有 fixture 计算 golden hash 并与 `master` 现算值比对）、`PRESENT_FIELD_CHANGES_HASH`。
- `packages/runtime/test/a5sf-per-tool-lane-projection.test.ts` — `INTERSECTS_THREE_FACTORS`、`REVISION_INCLUDES_TOOL_LANE`、`PROCESS_CLASS_WITHOUT_FACE_IS_REFUSED`。
- `tests/world-factory/a5sf-product-assembly.test.mjs` — 既有 PA 臂追加一条：同模板两工具不同 lane，派生成员各自正确。

**完成判据（OBSERVED 级）：** 上述测试在 C1 全绿；`--full` 门禁绿；一条真实宿主 C2 证据显示：同一成员 `bash` 与 `grep` 拿到不同 `effective` 且 fact 可归因。**注意：A 单独合并时，若 B 未落地，A 必须表现为"对 process-class 收窄声明直接拒绝"，而不是"接受后按 ceiling 执行"。**

**工作量：M。风险：中**（闭集/哈希回归是主要风险）。**依赖：** P0 的结论只影响 A 对 process-class 的分支行为，不阻塞 A 的语法层。

### 工作包 B — 搜索/进程执行面（把 per-tool lane 真正喂给沙箱）

**目标：** 让声明出来的窄 lane 落到内核/OS 层，而不是只落在 admission 的判定层。

**为什么必须分 B1/B2：**
- **B1（搜索 consumer）**：`rg` 这类是 per-call 子进程（BL-16 已让 grep 走成员受限 `subprocess` 面）。当前缺口是：admission 只校验声明的 root，而 rg 子进程的 Landlock profile 取的是**成员 ceiling**（`a5sf-governed-realm.mjs:465-486`），因此 symlink/硬链接等路径可以读到声明 root 之外的 ceiling 内区域 —— 判定层与内核层不一致。这一条**不依赖 PTY**，P0 若判定 per-binding subprocess face 可行即可做。
- **B2（shell consumer）**：见 P0 的语义注记 —— 与持久 PTY 互斥，需 owner 裁决；裁决通过才实现，否则 UNSUPPORTED。

**改动面：** `install.ts:844-943`（`installToolBindingRealm` 的 faces 从 `fs-only` 扩为可选 `fs+subprocess`，`:899-906`、`:927`）；`mount.ts:820-870`（输入面加可选的 per-binding 执行面 spec）、`:1625-1653`（`faces.subprocess === null` 的拒绝要按"真的没装"判，不能按"绑定级永不装"判）；`mount.ts:1000-1009`（process-class 的 `continue` 改为"有 face 则装，无 face 则拒绝"）。

**失败模式：** 挂上了 face 但没生效（最危险，会产生新的 label-without-mechanism）；两份 provider 共享同一 profile 造成串道；dispose 泄漏 launcher；PTY 语义悄悄退化。

**测试：** `packages/runtime/test/a5sf-bl16-per-binding-search-face.test.ts`（先写，参照既有 `a5sf-bl16-grep-realm.test.ts` 的真实 rg 用法）—— `SEARCH_CHILD_USES_TOOL_LANE_NOT_CEILING`、`DENIED_PATH_YIELDS_ZERO_BYTES`、`TWO_BINDINGS_DO_NOT_CROSS`、`NO_FALLBACK_TO_HOST_SUBPROCESS`。B2 另开 `a5sf-per-binding-shell-face.test.ts`，第一条断言就是 `NARROWED_BASH_IS_PER_COMMAND_CONFINED_CHILD`（把语义变化钉死成可观测事实，而不是注释）。

**完成判据：** C1 全绿 + **C2 真实宿主**证据（真实 Landlock 拒绝，非仅 Service 判定）；`TOOL-ACCEPTANCE-MATRIX.md` 对应行从 `NOT_WIRED`/`ENFORCE-PARTIAL` 升到 `DONE` 才可写 DONE。

**工作量：B1 = M，B2 = L。风险：高**（内核行为 + 语义变化 + 成本）。

### 工作包 C — 判定、诊断与可归因观测

**目标：** 让"声明生效"这件事**可被外部观测**，并让拒绝可理解 —— 这是防止 #842/#843/#853 类"文档先于实现"的唯一工程手段（见 §8 R1）。

**内容：**
1. **admission 一致性**：逐工具 lane 必须成为 admission 的 lane 来源之一，且**只收紧不放松**（`centre-install.mjs:83-117` 的 `perTool` 已按裸工具名索引，需保证模板级因子已并入后再写入，否则会出现"判定用一个 lane、执行用另一个"）。
2. **typed 诊断**：`REALM_DECLARATION_INVALID` 复用现有码 + `reason` 判别（`product-assembly.ts:1433-1466` 已有先例），新增判别至少覆盖：`tool-lane-wider-than-ceiling`、`process-class-lane-unsupported`、`tool-lane-not-in-binding-family`。**不新增错误码族**（I7）。
3. **fact 可归因**：编译产出的 binding 携带 `toolBindingIdentity`、`effective`、`authorization`、`execution`（`product-assembly.ts:1467-1477` 已有这四个字段）；叠加模板级因子后，**同一工具不同模板的两个 lane 必须能从 fact 区分** —— 用 `policyRevision`（含新因子）区分，**不新增 wire 字段**。这一条对应风险 R4。
4. **审批文案与 lane 对齐**：审批通过但 lane 仍拒时，必须给出 typed 诊断，而不是裸 deny（否则用户会把"I approved it"当成 bug）。参照 `approval-takeover.ts:262` 的扩宽拒绝语义。

**测试：** `packages/runtime/test/a5sf-per-tool-lane-refusal.test.ts` —— `REASON_TOOL_LANE_WIDER_THAN_CEILING`、`REASON_PROCESS_CLASS_UNSUPPORTED`、`APPROVED_BUT_LANE_DENIED_IS_TYPED`、`SAME_TOOL_TWO_TEMPLATES_DISTINGUISHED_BY_REVISION`。
**完成判据：** 三条诊断在 C1 各有一条断言；矩阵行有 `V@B` 证据。
**工作量：M。风险：低-中。依赖：A。**（建议 A+C 同一 PR 或紧邻两个 PR —— A 单独落地而 C 不做，就是一次新的"声明≠生效"。）

### 工作包 D — 运行时 Leader 逐实例调整（持久化 + 审计）

**目标：** G2。Leader 能对 `(成员实例, tool)` 下发"只收紧"的 lane 变更，立即生效，可审计、可回滚。

**通道选择：复用既有**耐久治理变更端口**，不新建 store、不新增团队工具。** 具体：
- **复用**：`team_grant_permission` 所在的耐久治理变更通道（`packages/tools/src/tools.ts:1519-1559`，该工具是仓库定义里的 "the ONE governance mutation authority"），以及其分类/回执协议：`permissionMutationEnvelope` 覆盖判定、越界时的 `mutation-proposal-pending`（`changed:false`，走持久提案再裁决）、重放幂等。
- **拒绝复用**：`capabilities.permissions` 的规则文法不能当载体 —— `schema.ts:483-491` 的 `PERMISSION_TOOL_NAMES` 是**受保护的闭集七名**（`read/read_image/write/edit/lsp/bash/pwsh`），且 `tools.ts` 的 `PERMISSION_CLASS_VOCABULARY_NOTE` 明确车道名（`fs.read`/`fs.write`）**不是**可寻址规则。把 io lane 塞进审批规则文法，等于让审批面变成第二个 io 权威。
- **落点**：变更不写成审批规则，而是写成**成员作用域的收窄事实**，在编译期作为一个额外交集因子参与（`compile.ts:136-150` 的 revision 输入必须包含它），因此"生效"与"revision 递增"是同一个动作。

**语义钉死（写进工具描述与测试）：** `不加宽 ceiling 除非显式授权`。默认只允许收窄；任何加宽必须同时满足"`permissionMutationEnvelope` 覆盖 + owner 显式授权 + 新 generation"，否则类型化拒绝、零写入。回滚：特性开关默认关 ⇒ 不读新事实、revision 公式与今天逐字节一致。

**持久域与收紧的时序坑：** 已存在的受限持久域可以活得比 policy revision 久（`mount.ts:320`、`:1679` 的域/会话生命周期）。因此"收窄立即生效"必须包含"旧域排空/重建"这一步，否则会出现"revision 变了但旧进程还在跑旧 lane"。这是 D 里最容易漏的一条，必须有测试。

**失败模式：** 成为第二策略源（最严重）；收窄后旧域仍生效；重放产生多条事实；Leader 借此改自己。

**测试：** `packages/runtime/test/a5sf-instance-tool-lane.test.ts` —— `NARROW_TAKES_EFFECT_ON_NEXT_CALL`、`STALE_DOMAIN_IS_DRAINED`、`WIDEN_WITHOUT_ENVELOPE_IS_REFUSED_ZERO_WRITE`、`WIDEN_WITH_OWNER_TOKEN_REQUIRES_NEW_GENERATION`、`REPLAY_IS_IDEMPOTENT`、`LEADER_CANNOT_WIDEN_OWN_LANE`。
**完成判据：** C1 + C2（真实宿主下一轮收窄，第二次调用被 kernel 拒绝）；审计可查。
**工作量：L。风险：高**（第二权威风险 + 时序）。**依赖：A、C；建议最后做，且需要 owner 明确裁决"运行时加宽是否允许"。**

### 依赖顺序与最小可合并 PR 边界

```
P0 探测 ──► A(语法+编译) ──► C(判定/诊断) ──► B1(搜索面) ──► B2(shell 面，门) ──► D(运行时)
                                  └─ 若 P0=NO-GO：B 全记 UNSUPPORTED，A/C/D 照旧
```

| PR | 边界 | 独立可合并？ |
| --- | --- | --- |
| PR-0 | 仅测试/证据：P0 探测 spike + 结论记录（可为 `#[ignore]` 或独立 spike 测试） | 是（无产品行为） |
| PR-1 | A + C（语法、投影、编译、诊断），process-class 收窄一律 typed 拒绝 | 是（默认行为零变化） |
| PR-2 | B1（搜索面内核一致） | 是 |
| PR-3 | B2（shell 面）——**仅在 owner 裁决 PTY 语义后** | 视裁决 |
| PR-4 | D（运行时 lane，开关默认关） | 是 |

---

## 4. 阶段与门禁

| 阶段 | 内容 | 门 |
| --- | --- | --- |
| **P0 探测** | P0-1…P0-5 host-free；P0-6 真实宿主任选 | 探测报告进 `dev/agent-workflow/evidence/`；GO/NO-GO/部分-GO 三选一写清 |
| **P1 语法+编译** | A + C | `scripts/ci-pr-gate.mjs --full` 绿；golden hash 测试证明旧文档不漂移；无 upstream 改动（`git status` clean 于 upstream 树）；PR 必须自带"接受即生效或拒绝"证明 |
| **P2 执行面** | B1（→ B2 视裁决） | `--full` 绿 + **真实宿主 C2**：内核层拒绝证据（不是 Service 层）；矩阵行升级需 C2 |
| **P3 运行时调整** | D | `--full` 绿 + owner 对"运行时加宽"的书面裁决；开关默认关的回滚证明；第二权威自检（无新 mutation authority） |
| **P4 验收** | §5 矩阵全行有 `V@B` 证据 | 每行必须是 OBSERVED；`UNSUPPORTED` 行必须有拒绝证据，且 release notes 已披露 |

门禁底线（I9）：`--full` 默认不开，必须显式传（`scripts/ci-pr-gate.mjs:2261`、`:2300`）；涉及执行面/内核的结论不得用 C1 冒充 C2。

---

## 5. 验收矩阵

列含义：「失败即红」= 该行在什么观测下必须判 RED（禁止用注释/文档解释代替）。

| # | 场景 | 蓝图声明 | 期望 OBSERVED | 失败即红 |
| --- | --- | --- | --- | --- |
| 1 | 同成员 `bash` 收窄 | worker 的 `bash` lane：read ⊆ A，deny B | 读 B 被拒：`ZERO_BYTES` + 0 子进程；读 A 成功 | 读到 B 任一字节；或声明被"接受"但按 ceiling 执行 |
| 2 | `grep` 与 `bash` 互补 | `bash` 只 A；`grep` 只 B | 各自 lane 生效、互不串；fact 可归因到 `(template,tool)` | 任一方向串道；或两者 effective 相同 |
| 3 | 跨成员不同限制 | 同模板两实例，实例 1 收窄、实例 2 不动 | 两实例 lane 不同且各自生效 | 一方改动影响另一方（团队级语义泄漏） |
| 4 | 运行时收窄立即生效 | Leader 对 `(实例, bash)` 下发收窄 | 新 revision；**下一次调用**即被拒；旧域已排空 | 旧域继续按旧 lane 跑 |
| 5 | 运行时加宽被拒 | 无 envelope token 的加宽 | 类型化拒绝、零写入、lane 不变；有 owner token 时需新 generation | 静默加宽；或"提案待处理"被当成已生效 |
| 6 | 无绑定即无 shell（现状不变） | 无 `toolBindings` 的 `bash` 条目 | 与今天一致：执行未授权（`ADMISSION_EXECUTION_UNAUTHORIZED` 族） | 因为引入 lane 而意外放行 shell |
| 7 | 未声明 ceiling 仍 fail-closed | 只给 `toolRestrictions`，不给 `memberIoCeilings` | `MEMBER_CEILING_UNDECLARED`（`compile.ts:120`） | 从工具级 lane 反推 ceiling |
| 8 | 旧文档哈希不漂移 | v4/v5 现有 fixture，不含新字段 | `contentHash` 与 `master` 现算值逐字节相同 | 任一字节差异 |

`network: restricted` 本轮为 UNSUPPORTED（`compile.ts` 网络车道既有拒绝语义），故矩阵不含网络行；若 owner 要求，需另开计划，不在 #855 内偷渡。

---

## 6. 非目标（逐条给理由）

| 非目标 | 理由 |
| --- | --- |
| Web 端点级/目的地址级限制 | 网络车道本轮 `restricted` = UNSUPPORTED（`compile.ts` 网络分支）；没有载体就声明，会造出新的 label-without-mechanism |
| 每次调用（call 级）动态策略 | 与 revision/lease 模型及 InvocationAuthority 一次性语义冲突（`approval-takeover.ts:78-80` 的一次性/不可扩宽）；call 级只能靠"当次审批"表达，不做第二策略源 |
| 跨团队策略继承 | 会把 team blueprint 之外的第二个授权指针引入；`compile.ts:97-99` 的 teamId 不匹配拒绝正是为防此 |
| 放宽 `capabilities.permissions` 闭集七名 | `schema.ts:483-491` 是受保护闭集；`tools.ts` 明示车道名不可寻址 —— 放宽闭集是另一个提案 |
| 重写/包装原生 `ToolDefinition` | `TRANSITION-PLAN.md:35` 峰值约束 + I5；G3 明确禁止 |
| 重开 EffectSet / `FamilyAssembly` | 已有冻结语义；本缺陷不需要动 |
| `pwsh` / Windows 执行面 | 无宿主证据链，本轮不声明 |
| 让窄 lane 的 `bash` 同时保留持久 PTY 语义 | 源码事实互斥（`install.ts:135-144` "a PTY cannot ride the Landlock profile"）；若要两者兼得，需要新的 PTY 沙箱机制提案，不在 #855 |
| MCP / LSP 工具的 io 载体 | LSP 在 lane 层的 face 装配路径为 **UNKNOWN**（见 §9），未证实前不写语法 |

---

## 7. 兼容性与迁移

1. **旧 v4/v5 文档哈希不漂移**：可哈希投影只纳入已声明族（`blueprint-v4.ts:628-633`）；新字段是可选。**但必须有 golden hash 测试**（A 的测试清单第 2 条），因为"只读代码推断不漂移"正是过去出错的模式。
2. **默认语义 = 今天的团队级**：不含新字段的文档，编译产物与今天逐字节一致；`product-assembly.ts:809-814` 的团队级拷贝逻辑不改。
3. **v3 不受影响**：v3 顶层字段集独立（`BLUEPRINT_TOP_LEVEL_FIELDS_V3`）；`SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3,4,5]`（`schema.ts:95`）不变 —— 不新增版本号，因此这里没有版本扩散风险。**注意：v4/v5 是活的**（`schema.ts:95` + `packages/domain/test/a5fl1-blueprint-v4-flip.test.ts`），所以"加语法"会立刻改变行为，不存在"先埋着以后再启用"的缓冲 —— 这直接支撑 I6。
4. **`REALM_DECLARATION_INVALID` 行为变更必须在 release notes 披露**：两条可能的变更方向 —— (a) 若 B1/B2 落地，process-class 窄 lane 从"声明即拒绝"变为"接受并执行"，这是**放宽**（不再报错），下游任何以该错误码为稳定断言的测试都要同时更新；(b) 若 B 判 NO-GO，行为不变，但文档必须写明"不支持"，避免用户以为是自己写错。两种方向都要写，因为结论取决于 P0。
5. **`blueprint-tool-bindings-not-member-scoped` 残余 token**：嵌套方案下该 token 语义仍成立（团队级 `toolBindings` 依旧不 member-scoped），可保留；扁平方案则必须改 token —— 这是选择嵌套的又一条成本理由。
6. **迁移步骤**：无强制迁移。旧文档照旧；需要逐工具收窄的用户在自己的 `memberIoCeilings` 条目里加 `toolRestrictions`，不迁移也不报错（除非其工具是 process-class 且 B 未落地 —— 那时是 typed 拒绝，附诊断说明）。

---

## 8. 风险登记

| # | 风险 | 触发条件 | 缓解 |
| --- | --- | --- | --- |
| R1 | **文档先于实现，再次造成「声明≠生效」** —— 这是本类缺陷的复发主因。仓库内已有先例：`TOOL-ACCEPTANCE-MATRIX.md` 的 `M-08/M-09` 曾声称 `a5sfGovernedRealm: true` 而实际会跑继承的 `bash`，后被收紧为 `REALM_DECLARATION_INVALID` 的 RED→GREEN（`§1.6.1(a)`、FINAL-DOCS 注）；另有 #845 轮"文档与代码相反"的对照（`.artifacts/gov-surface-check.md` §0 第 3 行）。**说明：** `#842/#843/#853` 的原始 issue 正文在本仓库内**检索不到**（UNKNOWN，见 §9），因此这里用仓库内可核对的同形先例替代，不假托外部编号。 | A 先合并、B 未落地，且 A 对 process-class 只"接受" | ①I6 硬约束：接受即生效或拒绝；②矩阵行默认 `NOT_WIRED`，未拿到 C2 证据不得写 DONE；③PR-1 自带"接受即生效或拒绝"证明 |
| R2 | **per-binding 执行面成本爆炸/泄漏**：每 binding 一份 provider + Landlock profile，成员数 × 工具数会乘起来 | B 落地 | P0-4/P0-5 先量；按需安装（只为声明了 narrow lane 的 binding 装）；dispose 断言无残留 |
| R3 | **PTY 语义退化是产品行为变化**：窄 lane 的 `bash` 只能是每命令受限子进程 | B2 | owner 显式裁决 + release notes 披露 + 测试把该事实钉成断言（`NARROWED_BASH_IS_PER_COMMAND_CONFINED_CHILD`） |
| R4 | **归因歧义**：`bindingIdentity` 只有 `owner/name`，不含模板；同工具两模板两 lane 时 fact 无法直接区分 | A+C | 用含新因子的 `policyRevision` 区分，不新增 wire 字段；C 的第 4 条测试钉住 |
| R5 | **D 变成第二策略源** | D 引入新 store / 新团队工具 / 新错误码族 | 复用既有耐久治理变更端口与回执协议；PR-4 自带"无新 mutation authority"自检；默认开关关 |
| R6 | **闭集漏改导致静默拒绝**：`blueprint-v4.ts:429` 的未知字段检查会让新键在旧校验路径被拒，而旧文档全通过 → 症状是"新字段没反应" | A | 新键必须进闭集 + 有 `REJECTS_UNKNOWN_KEY` 反向断言；投影层同样默认拒绝 |
| R7 | **收窄后旧持久域仍在跑** | D | 排空/重建 + `STALE_DOMAIN_IS_DRAINED` 测试 |
| R8 | **验收新鲜度**：任何实现改动都会让既有 `V@B` 行退回"未验证" | 任一 PR | 每 PR 更新矩阵的 V@B（仓库已有 28/36 行的先例教训），不允许沿用旧证据 |
| R9 | **门禁证据等级误用**：把 C1 当 C2 宣布 DONE | P2/P3 | I9；`--full` 必跑；矩阵 C1/C2 列分开填 |

---

## 9. 明确标注的 UNKNOWN（不得当作已知）

1. `#842/#843/#853` 的原始 issue 正文 —— 仓库内 `docs/STATUS.md`、`dev/agent-workflow/`、`git log` 均未检索到，编号映射 **UNKNOWN**；本文 R1 已改用仓库内可核对先例。
2. **`confined-subprocess` 能否 per-binding 实例化** —— 这是 P0 的全部目的，当前 **UNKNOWN**（`install.ts:899-906`/`:927` 只装 fs 是事实；"能否再装一份进程面"未验证）。
3. 是否**已存在**另一条生产适配器把 `grep`/`glob` 的逐工具 binding 落到受限进程面 —— **UNKNOWN**（只读了 `centre-install.mjs` 与 `a5sf-governed-realm.mjs` 两条路径）。
4. `lsp` 在 lane 层的 face 装配路径 —— **UNKNOWN**（因此 §6 把 MCP/LSP 列为非目标）。
5. 运行时加宽是否允许（产品/安全裁决）—— **UNKNOWN**，D 的实现以此为前提。
6. 窄 lane 的 `bash` 是否可接受"每命令受限子进程"（PTY 语义取舍）—— **UNKNOWN**，B2 的门。
7. `capabilities.builtinToolDeny:['bash']` 在 governed own-scope mount 下是否仍生效 —— **UNKNOWN**。
8. 受治理成员在 `dsh.fs/write` 未声明时 `write` 返回的具体错误 —— **UNKNOWN**（未实跑）。

---

## 参考

**设计正本**
- `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:33` — 两轴上界定律；`:48` 原生工具挂载
- `.../ADR.md` — `A5-GENERIC-02`
- `.../TRANSITION-PLAN.md:35` — 绝不修改 Core/原生 ToolDefinition
- `.../IMPLEMENTATION-PLAN.md`、`.../TOOL-ADOPTION-MATRIX.md`

**当期计划/矩阵**
- `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md` — 文件所有权与 PR 门
- `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md` — 闭集等级、`M-06/M-07`（search）、`M-08`（持久 bash）+ FINAL-DOCS 注、`§1.6.1(a)`
- `docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md` — `BL-16`/`BL-17`、`§0.1.1` 六面表、`§0.1.2` A/B/C 层、`§0.1.3` C1/C2

**勘察产物（只读）**
- `.artifacts/pertool-io-check.md` §1–§5（载体缺失、7 工具闭集、UNKNOWN 清单）
- `.artifacts/gov-surface-check.md` §0（四条断言判定）、§7（未验证项）

**域/语法**
- `packages/domain/blueprint/src/blueprint-v4.ts:57`、`:60`、`:62-76`、`:87`、`:90`、`:93-97`、`:100`、`:195-206`、`:429`、`:580-587`、`:598`、`:610`、`:628-633`、`:643-648`
- `packages/domain/blueprint/src/blueprint-v5.ts:41`、`:44`、`:47-50`、`:53`、`:64`
- `packages/domain/blueprint/src/schema.ts:95`、`:470-482`、`:483-491`、`:508`、`:514`
- `packages/domain/vnext-field-mapping/src/v4-authoring-map.ts:52`、`:146`、`:240-253`、`:261-300`

**编译/装配/执行面**
- `packages/runtime/member-io-policy/src/compile.ts:15-21`、`:87`、`:97-99`、`:115`、`:120`、`:136-150`、`:176`、`:184-185`、`:237-282`
- `packages/runtime/member-io-policy/src/approval-takeover.ts:78`、`:80`、`:262`
- `packages/runtime/team-services/src/product-assembly.ts:131`、`:196-206`、`:752`、`:789-814`、`:1400-1410`、`:1432`、`:1433-1466`、`:1467-1477`
- `packages/runtime/team-services/src/mount.ts:290-296`、`:320`、`:820-870`、`:1000-1009`、`:1625-1653`、`:1679`、`:1907-1910`、`:1965-1966`
- `packages/runtime/team-services/src/install.ts:106-112`、`:122-127`、`:135-144`、`:370-380`、`:397-411`、`:497-520`、`:844-943`（`:899-906`、`:927`）
- `packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:79`、`:88`、`:214`、`:372-390`、`:391-399`、`:430`、`:444-459`、`:465-486`、`:490-505`
- `packages/runtime/src/plugin/vnext/centre-install.mjs:68`、`:83-117`
- `packages/tools/src/tools.ts:1519-1559`（`permissionSpec`、`PERMISSION_CLASS_VOCABULARY_NOTE`）

**测试（现存，供 RED 沿用）**
- `packages/domain/test/a5sf-v4-member-ceiling-projection.test.ts`、`packages/domain/test/a5sf-v4-grammar` 族、`packages/domain/test/a5fl1-blueprint-v4-flip.test.ts`
- `packages/runtime/test/a5sf-member-policy.test.ts`、`packages/runtime/test/a5sf-bl16-grep-realm.test.ts`
- `tests/world-factory/a5sf-product-assembly.test.mjs`、`tests/world-factory/a5sf-fs-contract.test.mjs`

**协议/工具**
- `AGENTS.md`（CORE PATCH BUDGET = 0、git 纪律、目录约定）
- `docs/ROUTER_RULES.md` §0
- `docs/TEST_METHODS.md`（C1/C2 与宿主约束）
- `scripts/ci-pr-gate.mjs:2261`、`:2300`
