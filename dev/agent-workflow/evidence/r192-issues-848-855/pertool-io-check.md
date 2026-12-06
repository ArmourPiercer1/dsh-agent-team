# 逐工具 I/O 粒度核查 — `(member, tool) → io` 授权载体是否存在

调查范围：只读。未修改产品源码/测试/文档；本文件为唯一写入。
对象：`vnext/a1-cut` worktree（HEAD 分支 `vnext/a1-cut`）。

---

## §1 结论摘要

**用户的怀疑成立（部分确认）**：本仓当前的权限粒度确实不是"任意工具可声明任意读/写 I/O"，而是"**先对成员整体做 I/O 上界，再按工具整体放行/拒绝**"——具体地，`(memberTemplateId, tool) → io` 这个授权载体**在 v4 与 v5 蓝图语法里都不存在**：`memberIoCeilings[]` 是 `(template) → io`（该模板**所有**工具共享），`toolBindings[]` 是 `(tool) → io` 但**Team 级、无 template 关联**（代码显式写明"carries no template association"）。运行时 `EffectiveIo = 成员 ceiling ∩ 单条 team 级工具限制`，因此"bash 读/写 A 拒绝 B，同时 grep 读/写 B 拒绝 A"这种**同一成员内两工具互补**的编排无法表达。原设想未实现。

---

## §2 编号证据

### 2.1 [item 1] 用户原话的"逐工具任意 I/O"是否存在授权语法入口？

**OBSERVED — 不存在 `(template, tool)` 载体。**

- `packages/domain/blueprint/src/blueprint-v4.ts:62-66` 注释明确两族分工：「The SECOND v4-only family: the per-Member global I/O ceiling... `toolBindings[].io` is PER-TOOL; `toolBindings[].owner` is the tool's authoring source, **NOT a MemberIdentity**」。
- `blueprint-v4.ts:204` `readonly toolBindings?: readonly V4ToolBindingAuthoring[]` — 顶层 Team 级数组，元素形如 `{owner, name, io, ...}`（`:99`），**没有 `memberTemplateId` / `templateId` 字段**。
- `blueprint-v4.ts:643-648` `findMemberIoCeiling(core, templateId)` 是唯一的模板级查找：返回首个 `memberIoCeilings[]` 中匹配 `templateId` 的条目，与"哪个工具"无关。
- **OBSERVED** `packages/runtime/team-services/src/product-assembly.ts:797-806` 显式裁决：
  > "TEAM-SCOPED TOOL BINDINGS APPLY TO EVERY MEMBER. `toolBindings[]` carries no template association (it is a Team-level tool restriction), and the two-axis law intersects it with EACH Member's ceiling per call. Attaching the SAME declared entries to every derived Member is therefore not a new declaration source"
- **OBSERVED** `product-assembly.ts:809-814` 实现：`selected.map(entry => ({templateId, instanceGeneration, ceiling: entry.io, toolRestrictions}))` — 同一个 `toolRestrictions` 数组被挂到**每一个** derived member 上。
- **OBSERVED** `product-assembly.ts:196-200` 残留 token `blueprint-tool-bindings-not-member-scoped`，说明性文字：「which v4 gives NO MemberTemplate association; the derived declaration therefore derives CEILINGS only and does not invent a per-Member binding」。

### 2.2 [item 2] 蓝图语法版本与"新语法是否已激活"

**OBSERVED**

- `blueprint-v4.ts:57` `BLUEPRINT_V4_SCHEMA_VERSION = 4`；`:60` `BLUEPRINT_V4_TOOL_BINDING_FAMILY = 'toolBindings'`。
- `packages/domain/blueprint/src/blueprint-v5.ts:41` `BLUEPRINT_V5_SCHEMA_VERSION = 5`；`:44` v5 唯一新增族是 `reviewRouting`；`:47-50` 顶层 = v4 字段 + reviewRouting。
- `blueprint-v5.ts:64` `LEADER_EXCEPTION_FIELDS = ['memberTemplateId','tool']` — 这是 **reviewRouting 的例外字段**，与 io 无关；v5 **没有**新增 `(memberTemplateId, tool) → io` 载体，core 直接委托冻结的 v4 桥并剥掉 reviewRouting。
- **OBSERVED 但需注意**：v4/v5 解析器处于 dormant/非生产态（v4 头注释记 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS` 为 `[3]`；v5 激活演练未合并）。**INFERRED**：因此即便新增字段，"是否立即改变生产行为"还要看激活路径；语法层与运行时是两件事。

### 2.3 [item 3] 编译器的实际语义（`EffectiveIo` 怎么算出来的）

**OBSERVED**

- `packages/runtime/member-io-policy/src/compile.ts:15-21` 失败关闭律；`:18` `network: restricted` 为 UNSUPPORTED。
- `compile.ts` `compileMemberPolicy` 只经 `findMemberIoCeiling(blueprint, member.templateId)` 取 ceiling —— **仅按 templateId**。
- `compile.ts` `compileEffectiveIo(ceiling, restriction)` = ceiling ∩ 单条工具限制。
- `compile.ts:245-282` `projectToolIoRestriction(entry)` 把**一条** `toolBindings[]` 条目映射为限制，`bindingIdentity = owner/name`。
- **OBSERVED** `product-assembly.ts:1419-1466`：process class（`executionBoundary === 'confined-subprocess'`）若 lane 比 ceiling 窄，直接 `refuse('REALM_DECLARATION_INVALID', ...)`，理由是「the shell executes on the confined process face, whose policy is the CEILING, so the narrower lane would be a claim no code path enforces」。
- **OBSERVED** `packages/runtime/team-services/src/mount.ts:1009` `if (binding.execution?.executionBoundary === 'confined-subprocess') continue` —— process-class 绑定**不挂 IO realm**；`mount.ts:1000-1008` 注释：`installToolBindingRealm` 只隔离 `fs`。
- **OBSERVED** `packages/runtime/team-services/src/install.ts:851+` `installToolBindingRealm`：guard 由 `spec.effective` 构建（`:893`），且 `faces = {fs:'confined', subprocess:null, web:null, terminals:null}`（`:927`）—— 即 **fs only**。

### 2.4 [item 4] 已发货的 governed realm 里 process face 用什么策略？

**OBSERVED — 用成员 ceiling，不用工具限制。**

- `packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:430` `const effective = policy.value`（成员 ceiling）。
- `a5sf-governed-realm.mjs:465-476` `subprocess` face 的 `effective` 取自 **member ceiling**（read/write/network），注释说 shell 没有 ToolRestriction 项可交。
- `:444-454` web face 同样取 member ceiling。
- `:382-399` 关于 Team 级 `toolBindings[]` 的注释；`shellBinding` 取编译后 bindings 中「last entry for `bash` wins」。
- `:79` `GOVERNED_SHELL_BINDING = 'dsh.subprocess/exec'`；`:86` `GOVERNED_WEB_BINDING = 'dsh.web/egress'`。

**推断链（INFERRED）**：fs 类工具有 per-binding realm → 可收窄；process/web 类只有 member 级 face → 工具级收窄**无处生效**，所以装配层干脆拒绝（见 2.3），避免"声明了却没人执行"的静默放宽。

### 2.5 [item 5] `capabilities.permissions` 能管几个工具？grep/glob 是否闸得住？

**OBSERVED — 恰好 7 个，grep/glob 不在其中。**

- `packages/domain/blueprint/src/schema.ts:483-491` `PERMISSION_TOOL_NAMES = ['read','read_image','write','edit','lsp','bash','pwsh']`（**恰好 7**）；`packages/runtime/test/a3-permission-resolver.test.ts:511-513` 断言同一有序集合。
- `schema.ts:510` `PERMISSION_POLICY_FIELDS`；`:514` `PERMISSION_RULE_FIELDS = ['tool','resource']`；`:520` `PERMISSION_RESOURCE_KINDS = ['exact','subtree','any']`；shell class 只接受 `any`。
- `packages/domain/blueprint/src/types.ts:124+` `TemplatePermissionPolicy`（`default: ask|deny` + allow/ask/deny 数组）；`:159` 挂在 `TemplateCapabilities`。
- **OBSERVED** `packages/runtime/src/plugin/vnext/admission.ts:77-91` `TOOL_AXES`：read/read_image/grep/glob → `fs.read`；write/edit/delete_file/move_file/patch_text → `fs.write`；web_fetch → `net.fetch`；bash/pwsh/run_code → `process.exec`。
- **OBSERVED** `tests/world-factory/lib/u6-arc-a-assembly.mjs:194-224`：明确「the closed rule grammar cannot NAME grep/glob (`PERMISSION_TOOL_NAMES` is a protected center enum and stays untouched), so the row's `tool-invoke` arm rides the class rule through the plane-stated invokeClasses data input」——即 grep/glob 通过 `read` **类规则**在平面层受裁。

**判定**：用户说"只闸 7 个工具"= OBSERVED 正确；"glob/grep 完全闸不住"= **部分成立**——规则语法里不能点名它们，但它们仍受 `fs.read` 类规则与成员 ceiling 约束。**UNKNOWN**：是否存在生产路径把 grep/glob 的**逐工具** binding io 真正落到 confined subprocess face。`packages/runtime/test/a5sf-bl16-grep-realm.test.ts`（`~180-205`）里是由**测试手工**组合 `compileEffectiveIo(ceiling, {bindingIdentity:'dsh.search/grep', read: restrictionRead})` 再喂给 subprocess face；已发货 provider（`a5sf-governed-realm.mjs`）未见对应构造。

### 2.6 [item 6] 运行时 Leader 能否调整"实际执行范围"？

**OBSERVED — 只能改 allow/ask/deny，不能改读/写/网络 lane。**

- `packages/tools/src/tools.ts:1519-1534`：`team_grant_permission` / `team_revoke_permission` 的规则形如 `{operationClass: read|read_image|write|edit|lsp|bash|pwsh, matcher: {kind: exact|subtree, value} | {kind: exec, intent}, effect: allow|ask|deny}`，Leader-only，耐久 overlay，扩张受 `permissionMutationEnvelope` 约束。
- `packages/runtime/member-io-policy/src/approval-takeover.ts`：一次性 `ask→allow`，作用在**已编译** lane 上，无状态、不产生持久 revision，不能加宽（`APPROVAL_CANNOT_WIDEN`、`APPROVAL_SCOPE_UNBOUND`）。
- `packages/runtime/control/*`（`service.ts`/`types.ts`/`errors.ts` 等，无 `src/` 子目录）：只提供审批（request/resolve/list pending），未发现 lane 变更 API。

**INFERRED**：`team_request_control` / `team_resolve_control` 是审批接管，不是策略变更；未找到任何"按实例改 read/write/network lane"的运行时入口。

### 2.7 [item 7] 不变式（"接入我们改造过的 fs/sandbox 模块，绝不自行实现原生工具替代"）是否被守住？

**OBSERVED — 守住（本调查范围内未发现原生工具重实现）。**

- `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:45` A5-NATIVE-01 Native Tool Immutable；`:49` A5-BOUNDARY-01 Enforcement Outside Tool Body；`:83` `CORE PATCH BUDGET=0`。
- `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:3`「仅更改 Team 外部插件与服务装配，不碰 DSH 原生 ToolDefinition、Core 或宿主源码树。」；`:66` 优先级（公开 Provider/配置 → `apply`/Context wrapper → 必要的最小基础设施 Fork → Core/原生工具修改始终禁止）；`:88` 仅可 Fork 已验证公共基础设施插件。
- `ARCHITECTURE.md:33` 记两轴上界公式「`EffectiveIo(member,tool,call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member,tool)`」——**注意文档写的是 `ToolRestriction(member,tool)`，实现里是 `ToolRestriction(team,tool)`**，这是文档与实现的实质偏差，正是本问题的语法缺口。
- `docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:35`「绝不修改 Core/原生 ToolDefinition」；`:69` Service owner 可改 `team-services` 的公共 FS/Web/Sp-Provider，禁 Fork 原生 `read/web/grep` 业务。
- `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md:7`「原生工具原样接入、不重写业务执行体」。

---

## §3 对照用户三个目标：今天成立到什么程度

| # | 目标 | 状态 | 依据 |
|---|---|---|---|
| G1 | 蓝图可为**任意成员模板的任意工具**指定实际读/写范围 | **部分成立** | 按模板整体（ceiling，2.1/2.3）✅；按工具（team 级 `toolBindings`，无 template 关联，2.1）⚠️；**按 (模板, 工具) 组合** ❌ 无载体 |
| G2 | 运行时 Leader 可调整**任意成员实例的任意工具**实际执行范围 | **部分成立** | 可改 7 个 operationClass 的 allow/ask/deny（2.6）✅；不可改 read/write/network lane ❌；process/web 工具无 per-tool lane 可调 ❌ |
| G3 | 守住"经改造 fs/sandbox 模块接入、不自行实现原生工具替代" | **成立** | 全部机制都落在 Provider / Service 装配 seam；未发现原生 ToolDefinition 业务重实现（2.7）✅ |

补充可执行性矩阵（今天的实际效果）：

| 工具 | 逐工具 io 是否可生效 | 机制 |
|---|---|---|
| `read` / `read_image` | 是（受 team 级限制 + 成员 ceiling 交集） | per-binding realm（fs only），`mount.ts:1009` 不跳过 |
| `write` / `edit` | 同上 | 同上 |
| `bash` / `pwsh` | **否**（窄于 ceiling 被 `REALM_DECLARATION_INVALID` 拒；等于 ceiling 则不挂 realm） | confined subprocess face 用 ceiling，`a5sf-governed-realm.mjs:430,465-476` |
| `grep` / `glob` | **UNKNOWN/大概率否**（规则语法不可点名；生产 provider 未见逐工具 binding 落到 subprocess face） | BL-16 confined subprocess face；测试手工组合 |
| `web_fetch` 等 | 否（web face 用 ceiling） | `:444-454` |
| `lsp` | 规则语法内（7 名之一），lane 层面同 fs 类？**UNKNOWN** | 未逐条追到 face 装配 |
| `workflow` / `mcp__*` | 否——`mcp__` 在 admission 层直接 refuse 待绑定（`admission.ts:162-171`） | 无 io 载体 |

---

## §4 最小修复候选（沙箱优先框架内，CORE PATCH BUDGET=0）

> 三个候选都复用现有 `EffectiveIo` 编译器与 realm 挂载路径，都不重写原生工具。

### 候选 A：给 `toolBindings[]` 增加成员模板关联（补上 `(template, tool)` 载体）

- **改动文件**：`packages/domain/blueprint/src/blueprint-v4.ts`（新增可选字段，如 `toolBindings[].memberTemplateId`，或新增 `memberToolBindings[]` 族）；`packages/runtime/team-services/src/product-assembly.ts`（`derivedMembersOf` 按 templateId 过滤 `toolRestrictions` 而非全量复制，见 `:797-814`）；`packages/runtime/member-io-policy/src/compile.ts`（`compileEffectiveIo` 查表时按 `member.templateId` 选中对应绑定）。
- **新语法版本？** 加**可选**字段可留在 v4（缺省 = 现行 team 级语义，向后兼容）；若要坚持"闭表严格校验 + 不歧义"，则需 v6 或 v5 激活后扩族。
- **CORE PATCH BUDGET=0 影响**：无。只改本仓 domain/runtime 包。
- **风险**：中。闭表校验会拒未知字段（`blueprint-v4.ts:227` 的 `ambiguous-omission`），identity/闭表测试需同步；`product-assembly.ts:196-200` 的 `blueprint-tool-bindings-not-member-scoped` 残留 token 语义要改；reconciliation 目前只对 ceiling 做（**INFERRED**：声明的 `toolRestrictions` 未与蓝图对账），加字段后需补对账。
- **工作量**：M。

### 候选 B：为 process-class 工具挂 per-binding confined subprocess face，让编译后的更窄 lane 真正生效

- **改动文件**：`packages/runtime/team-services/src/mount.ts`（去掉/收窄 `:1009` 的 `continue`，为该 binding 走安装路径）；`packages/runtime/team-services/src/install.ts`（`installToolBindingRealm` 的 `faces` 由 fs-only 扩为可带 `subprocess`，`:927`）；`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs`（`:465-476` subprocess face 的 effective 由 ceiling 改为按 binding 交集）；`product-assembly.ts:1419-1466`（把 `REALM_DECLARATION_INVALID` 拒绝改为"接受并真正执行"）。
- **新语法版本？** 不需要（现有 `toolBindings[].io` 已能表达）。
- **CORE PATCH BUDGET=0 影响**：无。但需要确认 confined subprocess face 能否"每 binding 一份"——这是命名缺口级别的架构问题（BL-16/BL-17 的设计前提是"每位成员一个 process face"）。
- **风险**：高。涉及真实 OS 受限执行边界；`product-assembly.ts:539-568` 有"binding-scoped PROCESS face 需要 `faces.process === true`"的前置拒绝，需一并解开；测试面大。
- **工作量**：L。

### 候选 C：把 grep/glob 的逐工具 binding 交集接入 confined subprocess face（不动语法）

- **改动文件**：`packages/runtime/src/plugin/live/a5sf-governed-realm.mjs`（`shellBinding` 选中逻辑 `:382-399` 扩展为按消费工具区分 face effective）；必要时 `mount.ts` / `install.ts` 区分 per-consumer face。
- **新语法版本？** 不需要。
- **CORE PATCH BUDGET=0 影响**：无。
- **风险**：中。前提是"同一成员内不同工具能拿到不同的 subprocess effective"——可能受限于 face 是 per-member 单例；若不能，退化为候选 B 的前置条件。
- **工作量**：S/M（若 per-consumer face 可行），否则等同 B。

**推荐**：先用候选 A 补授权语法（直接回答用户"原设想未实现"），再评估 B/C；A 与 B/C 正交。

---

## §5 中文 Issue 草稿

### 标题

`[Alpha.5] 逐工具 I/O 授权缺少 (成员模板, 工具) 载体：只有成员整体 ceiling + Team 级工具限制`

### 正文

**现象（repro）**

在 v4 蓝图里尝试表达"同一成员内 `bash` 读/写 A 拒 B，`grep` 读/写 B 拒 A"：

```yaml
memberIoCeilings:
  - templateId: worker
    io: { read: {mode: all}, write: {mode: all}, network: {access: allow} }
toolBindings:
  - owner: dsh.builtin
    name: bash
    io: { read: {mode: subtree, allow: [A]}, ... }
  - owner: dsh.search
    name: grep
    io: { read: {mode: subtree, allow: [B]}, ... }
```

两类失败：

1. **`bash` 的窄 lane 被装配层拒绝**：`REALM_DECLARATION_INVALID`（`product-assembly.ts:1419-1466`），理由是 process-class 绑定由成员的 confined process face 执行，而该 face 的 policy 就是成员 ceiling，"the narrower lane would be a claim no code path enforces"。
2. **`grep` 的 binding 挂不上**：`installToolBindingRealm` 只隔离 `fs`（`install.ts:927`），`mount.ts:1009` 对 `confined-subprocess` 绑定直接 `continue`，不挂 IO realm；已发货的 governed realm 里 subprocess face 的 effective 取成员 ceiling（`a5sf-governed-realm.mjs:430,465-476`）。

**期望（expected）**

蓝图能为**任意成员模板的任意工具**声明实际读/写范围；运行时 Leader 能在实例级别调整该范围；且执行仍走既有的 fs/sandbox 受限服务，不重写原生工具。

**实际（actual）**

- `toolBindings[]` 是 **Team 级**，元素无 `memberTemplateId`（`blueprint-v4.ts:99,204`）；装配器把**同一份** `toolRestrictions` 数组挂到每一个 derived member（`product-assembly.ts:797-814`），并在注释里明确「carries no template association」。
- `memberIoCeilings[]` 是 `(template) → io`，被该模板的**所有**工具共享（`findMemberIoCeiling`，`blueprint-v4.ts:643-648`）。
- 因此 `EffectiveIo(member, tool) = ceiling(templateId) ∩ restriction(单条 team 级绑定)`。fs 类工具（read/read_image/write/edit）因此可以"逐工具"收窄，但**所有成员共享同一条限制**；process 类（bash/pwsh）与 web 类收窄无处生效，故被拒。
- `capabilities.permissions` 的闭集只有 7 个名字 `['read','read_image','write','edit','lsp','bash','pwsh']`（`schema.ts:483-491`），`grep`/`glob` 无法点名；它们靠 `fs.read` 类规则在平面层受裁（`tests/world-factory/lib/u6-arc-a-assembly.mjs:194-224`）。
- 运行时 Leader 的 `team_grant_permission`/`team_revoke_permission` 只改 allow/ask/deny overlay（`tools.ts:1519-1534`），不改 read/write/network lane；审批接管是内存内一次性 `ask→allow`（`approval-takeover.ts`），不能加宽。

**证据（evidence）**

- `blueprint-v4.ts:62-66, 99, 204, 643-648`
- `blueprint-v5.ts:41,44,47-50,64`（v5 唯一新增族是 `reviewRouting`，无 io 载体）
- `member-io-policy/src/compile.ts:15-21, 245-282` 与 `compileMemberPolicy` 的 `findMemberIoCeiling` 调用
- `team-services/src/product-assembly.ts:196-200, 539-568, 797-814, 1419-1466`
- `team-services/src/mount.ts:1000-1009`
- `team-services/src/install.ts:851+, 893, 927`
- `runtime/src/plugin/live/a5sf-governed-realm.mjs:79, 86, 382-399, 430, 444-454, 465-476`
- `runtime/src/plugin/vnext/admission.ts:77-91, 162-171`
- `domain/blueprint/src/schema.ts:483-491, 510, 514, 520`；`types.ts:124+, 159`
- `tools/src/tools.ts:1522-1531`；`runtime/member-io-policy/src/approval-takeover.ts`
- 文档：`ARCHITECTURE.md:33`（公式写 `ToolRestriction(member,tool)`，实现是 team 级 → 偏差）、`:3, :66, :88`；`ADR.md:45, 49, 83`；`TRANSITION-PLAN.md:35, 69`；`current-implementation-plan.md:7`
- 测试对照：`a3-permission-resolver.test.ts:511-513`；`a5sf-bl16-grep-realm.test.ts`（`~180-205`，逐工具 grep lane 由测试手工组合）

**影响（impact）**

1. 无法做"同一成员内不同工具互补 I/O"的编排，只能整成员收窄再逐工具拒绝。
2. process/web 类工具的工具级 io 声明要么被拒（窄于 ceiling）、要么静默等于 ceiling——**声明与实际生效之间存在不可表达区**。
3. `grep`/`glob` 只能经类规则间接治理，逐工具范围不可声明。
4. 运行时 Leader 只能调整审批语义，不能调整实际执行框。

**已观察 vs 推断**

- **OBSERVED**：语法载体缺失；装配全量复制；process-class 拒绝；fs-only realm；subprocess/web face 取 ceiling；7 名闭集；Leader 只能改 allow/ask/deny；不变式未被破坏。
- **INFERRED**：声明的 `toolRestrictions` 未与 bound blueprint 对账（reconciliation 只见 ceiling）；v4/v5 解析器 dormant 导致"加语法"不必然立即改变生产行为。
- **UNKNOWN**：是否存在另一条生产适配器把 grep/glob 的逐工具 binding 真正落到 confined subprocess face；`lsp` 在 lane 层的 face 装配路径；confined subprocess face 能否 per-binding 实例化（决定候选 B 是否可行）。
