# 05 — 蓝图 v6 语法（冻结候选）

> 状态：**冻结候选**（2026-12-08 修订，已吸收 `07`/`08`/`09` 三份核查文档与 `04` S1–S8 裁决）。
> 读者：执行面评审者、蓝图解析器与装配层实现者、安全评审。
> 唯一职责：把"成员 × 工具"两轴权限写成一套**可校验、可编译、可审计**的语法。
> 本文件不含代码改动；每个槽位都写明**谁消费它**、**不满足时抛什么码**。
> 上游红线：`CORE PATCH BUDGET = 0`（`AGENTS.md`）。需要 upstream patch 才能落地的槽位不进语法。
> 关联：`01` §2/§3.2/§5、`02` §2/§5、`03`、`04` Q5/Q7–Q11 与 S1–S8、`07` 权限八层、`08` ask 模型、`09` PoC S-1。

结论先行：v6 不是新设计，而是让语法追上两条**已经存在**的法则。

```text
I/O 轴（可见性）：EffectiveIO(inst, tool) ⊆ MemberCeiling(inst) ∩ ToolRestriction(inst, tool)
效应轴（allow/ask/deny）：E(c) = min( C(c), laneVal(c) )，laneVal(c) = R 覆盖 c ? min(R.effect) : L0(c)
```

两轴不能混成"一个有效权限对象"——`07` §1 已核定：代码里没有任何函数同时消费这两轴。
v6 的语法必须**分别**给两轴提供声明位置，否则实施者必然把 ask 编译进 visibility（`02` §2.3 明令禁止）。

---

## 0. 裁决摘要

### 0.0 冻结条件

| # | 条件 | 检验方式 |
| --- | --- | --- |
| F1 | §2 每个闭集槽位在 §3 有对应码，§3 每个码有触发条件与消息模板 | §3.2 "槽位"列逐行回指 §2 |
| F2 | §4 的完整 YAML 在 §3 全部规则下**无一处违反** | §4.3 自检表逐条对照 |
| F3 | §8 各项获得用户裁决（**S1–S13 全部落定**） | §8 改为裁决状态表、§0.2 状态列全为"已裁决" |

### 0.1 已裁决事项（不再讨论）

| 事项 | 结论 |
| --- | --- |
| 蓝图语法 | **升到 v6**：新增顶层 `registry` 与 `teamTemplate`；成员按"选定子集 + 范围"声明 |
| `capabilities.permissions` / `builtinToolDeny` | **退役**（工具清单与权限的混合体，正是要拆开的东西） |
| 旧版蓝图（v1–v5）与 v3→v4 合成 | **明确不支持**：解析期拒绝，无迁移、无双解析；`migration-report.ts` 合成路径删除 |
| 平台 | **只承诺 Linux**；其它平台编译期 `SANDBOX_PLATFORM_UNSUPPORTED`，绝不降级 |
| #855 工作包 | A/B/C/D 全部纳入本轮；不单独开 #855 轮；已知实例 = 用 v6 重建 |
| 两类 ask（Q5/`08`） | ① 进程级 `tools.<t>.authorization: ask`（harness 自动，人批一次执行）；② 权限 ask（模型经载体声明 scope+reason，scope 必须落在生效策略的 ask 区） |
| 逐工具 lane（Q8）/ PTY（Q10）/ 一面（Q9） | 各工具 lane 独立：不继承、不并集、不互补；`--pty-exec` 单臂不 fork；每个 process 类工具一个执行面，判据拆 `S-1-src`（已有证据）与 `S-1-kernel`（pending） |
| 运行时调整 | 区间内的调整 = **立即生效的运行期状态**，不产生新 revision / 新 plan 文件 / 新团队 / 新会话 |
| 合成算法（S6，历史已决） | **按具体操作坐标分层取胜**：`humanOverride → instanceOverlay → templateOverlay → template → policyState → blueprint`，**第一个含匹配普通规则的层单独决定**该 `(tool, matcher)` 的结果；同层 `deny>ask>allow`；无匹配下沉、最终 fail-closed；更高层可收紧也可**依法放宽**低层普通 deny；`teamHardDeny` 是 agent 不可绕的单调硬道。**不是交集、不是并集、也不是"阶梯取小"**（后者是 `04` 的误称，`10` 已考古修正）；交集只存在于 I/O 轴与外层封顶 |
| 信封 matcher（S2）/ 状态 cells（S3） | S2=**已裁**：**不加 `any`**，但进程类 matcher 从"只准 fingerprint"放开为 `exact\|subtree\|fingerprint`（原限制的唯一理由是执行效果当时无法约束，现已由 §2.14 编译的 `exec` + 逐调用闸门承担）；S3=**B** 改蓝图 `policyStates[*].cells` 闭合 |
| 预设状态的内容（S3） | **B 蓝图闭合**：`policyStates[*].cells` 写进蓝图；切换只收状态名，带格子直接拒绝；格子只能 `locked` / `{kind: deny}` |
| 两个"第几次"（S4） | **B 拆开**：`instanceGeneration` = 成员实例创建次数，overlay `generation` 只管权限变更；代价是指纹失配一次，一次性迁移 + 双读过渡 |
| 需求词汇（S13） | **A 合并**：`requirements` 只留一套 `{requirementId, type, subjects, complete}`；`{domain,name,optional}` 与 `teamRequirements` 这个名字都不存在 |
| 工具来源（S9） | `source` = **开放字符串**，只做登记说明、不参与装配；**`constraintMethod` 决定装配与限制**（`fs`/`subprocess`/`pty` 各按各的方式，`none` = 宿主原路径、放弃管制，含 `bash: none`） |
| 审批例外（S10） | `leaderExceptions[]` **退役**，改为 `members[].tools.<name>.route: self\|leader`；`route: leader` = 这个成员的这次调用**不自己执行，交给 Leader 处理**（复用"携带调用"机制，事实记 `executedBy`） |
| 信封规则主语（S11） | 槽位**保留**（它就是"这条规则针对哪个工具"，删了规则没有主语），但**字段改名 `operationClass` → `tool`**、取值 = registry 工具名、**删掉 7 值闭集常量**；`constraintMethod` 只决定合法 matcher |
| `capabilityPolicy`（S12） | **A**：5 域 + **deny only**；`allow` 一律解析期拒绝（`_CAPABILITY_POLICY_WIDENS`），未知域 `_CAPABILITY_POLICY_UNKNOWN_DOMAIN` |
| PoC S-1 停止条件（S7） | **B 按意图改写**：判据 = 每个 process 类工具绑定**各自**获得一个独立面（兄弟 isolate 各注册一个 `terminals`）；**同一条链上**出现第二个 `terminals` 才算失败。字面判据（"一个 realm 只准挂一个终端服务"）会把已通过的实测判成失败 |
| 多面并发（S8）/ 运行时放宽（S1） | S8=**已答复（`11`）**：并发编排归上游的逐工具分类，**我们不新增加锁**；多面只改权限隔离与 lane 归属、不改调度；"`bash` 与 `grep` 并发"在上游不可达，**不得作为验收条件**。S1=**B** 接通 allow/ask 合并决策面（P6） |

### 0.2 与用户草图 / 上一版的偏差

| # | 草图 / 上一版 | 本文件 | 原因 | 状态 |
| --- | --- | --- | --- | --- |
| D1/D2 | `member:`（单数）、`- read: {effect: …}`；v5 顶层 `leader` / `members`（模板列表） | `teamTemplate.{leader,members:}`（列表）+ `- name: read`；**v6 顶层 `members` 改为实例 roster（与 v5 同名不同义）** | 一个团队有 N 个模板；单键映射无法做闭集字段校验，错误也指不到 `tools[3].name`；模板与实例必须分键，否则"谁是谁"只能靠猜 | 已确认 |
| D3 | `tools: {read: {allow}}` | `tools: {bash: {authorization, io{read,write,network}}}` | 一个工具可能"读 A、写 B"；三段式 v4 已冻结，校验器现成 | 已确认 |
| D4 | `source` 闭集（4 值 → 5 值） | **`source` 改为开放字符串、不参与装配**；装配改由 `constraintMethod` 决定 | 来源集合追不上现实，且"来源"与"限制方式"是两个正交维度：同源的 `read`(fs) 与 `bash`(pty) 装配方式完全不同 | **已裁决（S9）** |
| D5 | `exec` 白名单可由作者声明 | **不由作者声明**（§2.14） | 绝对路径不可移植；`constraintMethod` 已点名程序 | 裁决（§2.14） |
| D6 | `operationClass` = 7 个权限工具名 | **字段改名 `tool`**，取值 = registry 工具名，删掉 7 值闭集常量；matcher 种类由 `constraintMethod` 决定 | 闭集里没有 `grep`/`glob`；`operationClass` 这个名字让人以为它是"分类器"，其实只是"这条规则针对哪个工具" | **已裁决（S11）** |
| D7 | `policyStates[]` 只声明 `fields` | 蓝图自带 `cells`，只允许 `locked` / `{kind: deny}` | 现状 cell 由 client 给定且不被信封检查 → 静默放宽（`07` G5） | **已裁决（S3）** |
| D8 | `capabilityPolicy` 任意域 + `allow`/`deny` | 限 5 域，**只允许 `deny`** | `capabilityValuesOf` 只映射 deny，`allow` 完全惰性 | **已裁决（S12）** |
| D9 | `leaderExceptions[]` = `[{memberTemplateId, tool}]`（全局例外表） | **退役**，改为 `members[].tools.<name>.route: leader`（每成员 × 每工具的格子内配置）；Officer 配额前移到解析期 | 路由与 `authorization`/`io` 是同一格子的三个侧面；全局表要跨两处才拼出一个格子的行为，且 `(模板, 工具)` 索引在改名后失效 | **已裁决（S10）** |
| D10 | `requirements` 两套词汇 | 只留 `{requirementId,type,subjects,complete}` | 能力域探针探的正是被 `capabilities` 拆掉的东西 | **已裁决（S13=A）** |

### 0.3 关注点 → 语法槽位 → 消费者（13 项全覆盖）

| # | 关注点 | 语法槽位 | 消费者 | 不满足 |
| --- | --- | --- | --- | --- |
| 1 | 文档身份与元数据 | `schemaVersion`/`blueprintId`/`revision`/`displayName?`/`description?`/`metadata?` | `blueprint-v6.ts`；创建期快照绑定 | `BLUEPRINT_VERSION_UNSUPPORTED`、`_FIELD_MISSING`、`_METADATA_KEY_INVALID` |
| 2 | `leader` | `teamTemplate.leader` | `compileMemberPolicy`；`admission/envelope.ts` | `BLUEPRINT_MEMBER_WITHOUT_CEILING`、`_DUPLICATE_TEMPLATE_ID` |
| 3 | 工具登记表 | `registry.tools[]`（4 字段）、`.skills[]`、`.mcps[]`；`source` 开放、`constraintMethod` 决定装配 | `product-assembly.ts`（挂载）、`compile.ts`（执行器期望）、requirement 探针 | `_UNKNOWN_EFFECT`、`_CONSTRAINT_EFFECT_MISMATCH` |
| 4 | 成员模板 | `teamTemplate.members[]`：`persona`/`modelPreference`/`contextPolicy`/`ioCeiling`/`tools`/`skills`/`mcps`/`requirements` | `domain/policy/resolve.ts`、`compile.ts`、guard pre-execute | `_LANE_EXCEEDS_CEILING`、`_MCP_SCOPE_UNSUPPORTED`、`_TOOL_LANE_NOT_APPLICABLE` |
| 5 | `members` 实例清单 | `memberId`/`templateId`/`ioCeiling?`/`tools?` | `activation/checks.ts`；创建期 roster | `_UNKNOWN_TEMPLATE_REF`、`_ROSTER_EXCEEDS_QUOTA`、`_MEMBER_INSTANCE_TOOL_NOT_IN_TEMPLATE` |
| 6 | 信封家族 | `teamEnvelope?`/`memberEnvelopes?`/`teamHardEnvelope`/`permissionMutationEnvelope` | `admission/envelope.ts`（令牌面）、`governance/permission-mutation.ts`（扩张判定） | `_ENVELOPE_DEAD_TOKEN`、`_PERMISSION_ENVELOPE_EXCEEDS_HARD` |
| 7 | `policyStates` | `id`/`description?`/`cells{locked?,value?}` | `domain/policy/resolve.ts`；`vnext/root.ts`（state id 集合） | `_POLICY_STATE_WIDENS`、`_POLICY_STATE_UNKNOWN_CELL`、`_POLICY_STATE_CELLS_FROM_RUNTIME` |
| 8 | `quotas` | `quotas.team` / `quotas.members` | `activation/checks.ts#checkQuota`（拒绝式，不截断） | `QUOTA_TEAM_MAX_INSTANCES`、`QUOTA_MEMBER_MAX_CONCURRENT` |
| 9 | `capabilityPolicy` vs 退役 `capabilities.permissions` | `capabilityPolicy`（5 域，deny only） | `vnext/root.ts#capabilityValuesOf` | `_CAPABILITY_POLICY_UNKNOWN_DOMAIN`、`_CAPABILITY_POLICY_WIDENS` |
| 10 | `requirements` / `teamRequirements` | 顶层与模板级 `requirements[]` | `domain/compatibility`（探针；**不产生策略**，Architecture §19.1） | `_REQUIREMENT_UNKNOWN_TYPE`、`_REQUIREMENT_DUPLICATE_ID` |
| 11 | `reviewRouting` | `reviewRouting`（4 字段） | Officer 路由器、approval 流 | `_REVIEW_ROUTING_QUOTA_INSUFFICIENT`、`_REVIEW_ROUTING_OFFICER_NOT_MEMBER` |
| 12 | 运行期权限变更 | `permissionMutationEnvelope`（区间）+ `members[].tools[].io`（起点） | `permission-mutation` 内核、`compileEffectiveIo`、overlay generation | `PERMISSION_ENVELOPE_EXPANSION_DENIED`、`ASK_SCOPE_NOT_ASKABLE` |
| 13 | `process.programs` / `exec` 白名单 | **v6 无作者槽位**（§2.14） | 编译器按挂载与平台生成 plan | `PLAN_UNEXPRESSIBLE`、`BLUEPRINT_UNENFORCEABLE_LANE` |

---

## 1. 缺陷的准确形状

### 1.1 现状公式与证据

```text
EffectiveIO(member, tool) = ceiling(template(member)) ∩ restriction(团队级单条 binding)
```

1. `toolBindings[]` 闭集是 `['owner','name','authorization','io','execution']`，**没有成员维度**；`owner` 是工具来源，不是成员身份（`blueprint-v4.ts`）。
2. `memberIoCeilings[]` 闭集是 `['templateId','io']`——只有**上界**，没有"这个工具在这个模板下的 lane"。
3. 装配把**同一份** `toolRestrictions` 挂给每个成员（注释原文 "carries no template association"），且即使作者写出更窄的 lane 也会**主动拒绝**（`product-assembly.ts:1322-1353`）："declares a process-class execution boundary AND an IO lane narrower than the Member ceiling … the narrower lane would be a claim no code path enforces"。

这段拒绝是**诚实**的：宁可不发布，也不发布没人执行的收窄。v6 不是删掉这句话，而是让"更窄的 lane"真的有代码路径执行它（§1.5），然后这句话才可以删。

### 1.2 根因：权限挂在工具字段下

`toolBindings[].io` 读起来像"工具本身的属性"，实际是"某个成员用这个工具时的范围"。团队设计的最小单位是**成员**，不是工具。后果：同团队两成员用 `bash` 要不同范围——无处可写；同一成员 `bash` 能碰 scratch、`grep` 只能读 src——无处可写；运行期只收窄某成员的 `bash`——只能整成员收窄。

### 1.3 为什么必须断代

`toolBindings` 与 `members[].tools` 并存 → 每个读者都要判断规则属于哪层；旧合成会继续替作者猜 lane；`capabilities.permissions` 与 `members[].tools` 并存 → 同一成员两套工具清单，谁覆盖谁只能靠约定。这正是 #855 的"看起来生效、实际无效"。所以**解析器只接受 6**。

### 1.4 上一版没盖住的两个洞

- **`policyStates` 的 cell 内容不在蓝图里，也不受检查**：蓝图只声明 `fields`，`cells` 由 client 给，`resolve.ts` 把 state 的 `value` 当候选值且明写 "not envelope-checked"——等于给"只收窄"开静默放宽口（`07` G5）。处置 S3 推荐 B（§2.8）。
- **`capabilityPolicy: allow` 被解析但完全惰性**（`capabilityValuesOf` 只映射 deny）。**已裁决（S12=A）**：删 `allow`，见 §2.10。

### 1.5 执行面的现状（按 `09` 核定修正）

"每成员一个进程面"的说法**要改准**：面**早已逐绑定存在**，缺的是第二/第三个 face 的**安装代码**。

| 事实 | 位置 | 含义 |
| --- | --- | --- |
| binding realm key = `${memberInstanceId}#${toolBindingIdentity}`，ctx 是 `root.isolate('fs', Symbol('binding:'+key))` | `install.ts:881, 904` | "每工具一个面"的**载体已存在** |
| `faces` 是**全量回答** `{fs:'confined', subprocess:null, web:null, terminals:null}` | `install.ts:924-927` | 只挂了 `fs`，其余三面是 `null` |
| `if (binding.execution?.executionBoundary === 'confined-subprocess') continue`——"A PROCESS-CLASS BINDING GETS NO IO REALM" | `mount.ts:970-993` | **真正的断点**；也是 `:1322-1353` 拒绝的技术前提 |
| 逐 `(member, tool)` 的 lane + digest 已在编译期算完；centre 侧已有 `perTool[toolName]` | `product-assembly.ts:1301-1367`；`centre-install.mjs:68-105` | lane 不是问题，**面组装层**才是 |
| `ADM-134` 钉的正是"窄 lane 必须被拒"（`REALM_DECLARATION_INVALID` + `/process-class/`） | `vnext-admission.test.mjs:7387-7433` | P2 必须**同步改写**为正向测试 |
| BL-16/BL-17 断言的是**面行为**而非面数量；带 `execution` 的夹具只有少数（`09` §2.4） | 同 | 除 ADM-134 外全绿；PA4 取决于选项 A/B |

S8 已答复（`11`）：**多面不改变调度**。上游按每个工具自己的 `isConcurrencySafe` 分类成滚动池或独占屏障，`bash` 两代都是独占，故 `bash∥grep` 在上游不可达；我们的三把锁是重复实现（其中 `terminal.ts` 已退役、产品路径零锁），不补任何缺口。**因此蓝图不承诺任何并发收益**，只承诺“每工具一个面 = 权限与终端隔离”。

---

## 2. v6 语法

### 2.1 顶层字段闭集

| 字段 | 类型 | 必填 | 默认 | 消费者 | 违反码 |
| --- | --- | --- | --- | --- | --- |
| `schemaVersion` | 整数 `6`（唯一值） | 必填 | — | 版本路由 | `BLUEPRINT_VERSION_UNSUPPORTED` |
| `blueprintId` | `^[a-z][a-z0-9._-]{0,127}$` | 必填 | — | 快照绑定、审计 | `_FIELD_TYPE_INVALID` |
| `revision` | 正整数 | 必填 | — | 作者修订身份；进 digest | `_FIELD_TYPE_INVALID` |
| `displayName` | 串 ≤ 128 | 可选 | — | UI | `_FIELD_TYPE_INVALID` |
| `description` | 串 ≤ 4096 | 可选 | — | UI/审计 | `_FIELD_TYPE_INVALID` |
| `metadata` | `Record<string,string>`，键 `^[a-zA-Z][a-zA-Z0-9._-]{0,63}$` | 可选 | `{}` | 部署侧标注（非语义、不进 digest） | `_METADATA_KEY_INVALID` |
| `registry` | 记录（§2.3） | **必填** | — | 装配挂载、lane 校验 | `_FIELD_MISSING` |
| `teamTemplate` | `leader` + `members`（§2.4/§2.5） | **必填** | — | 编译、admission、resolver | `_FIELD_MISSING` |
| `members` | 实例清单（§2.6） | 可选 | `[]` | 创建期 roster、配额预检 | `_UNKNOWN_TEMPLATE_REF` |
| `requirements` | 结构化需求（§2.11） | 可选 | `[]` | compatibility 探针 | `_REQUIREMENT_UNKNOWN_TYPE` |
| `teamEnvelope` | `{allow[],deny[]}`（§2.7.2） | 可选 | 无（= 空集，fail-closed） | `admission/envelope.ts` | `_ENVELOPE_UNKNOWN_OPERATION` |
| `teamHardEnvelope` | `{rules[]}`（§2.7.3） | **必填** | — | 变更许可的上界之一（与 L2 分别求值） | `_FIELD_MISSING` |
| `permissionMutationEnvelope` | `{rules[]}`（§2.7.4） | **必填** | — | Leader 扩张区间 | `_FIELD_MISSING` |
| `memberEnvelopes` | `[{templateId,envelope}]` | 可选 | `[]` | `admission/envelope.ts` | `_UNKNOWN_TEMPLATE_REF` |
| `policyStates` | 数组（§2.8） | 可选 | `[]`（+ 隐式 `default`） | `resolve.ts`、`root.ts` | `_POLICY_STATE_DUPLICATE_ID` |
| `quotas` | `{team?,members?}`（§2.9） | 可选 | 无（= 不限） | `activation/checks.ts` | `_QUOTA_INVALID` |
| `capabilityPolicy` | 5 域 → `deny`（§2.10） | 可选 | 无 | `capabilityValuesOf` | `_CAPABILITY_POLICY_WIDENS` |
| `reviewRouting` | 记录（§2.12） | 可选 | 无（= 路由关闭） | Officer 路由器 | `_REVIEW_ROUTING_QUOTA_INSUFFICIENT` |

两份 authority 文档在 v6 **必填**（v3 起即如此）：没有它们就没有区间。**空区间写 `rules: []`（显式声明空）**，与 `absent`（v1/v2）语义不同——`07` G4 记录了三态 `absent / declared / unavailable`，误把 `[]` 当"无硬上界"会直接扩权。

**`blueprintDigest`** = `sha256(canonicalJSON(文档 − {displayName, description, metadata}))`。`revision` 在其中，所以改蓝图必须递增 `revision`。运行期区间内的调整**不改文档**，故**不改 digest、不改 `revision`**。

### 2.2 文档身份与元数据

- `blueprintId` 是作者侧稳定身份；创建团队绑定 `(blueprintId, blueprintDigest)` 快照，不是路径或文件名。
- `revision` 是整数而非 semver：只回答"第几版"，兼容性由 `schemaVersion` 独占。
- `metadata` 是部署侧标注，**解析器不读**——刻意的单向门：任何把权限写进 `metadata` 的做法无效。

### 2.3 `registry`：可信词汇，只有"是什么"

```text
registry
├─ tools[]   {name, source, effect, constraintMethod}   ← 恰好四个字段
├─ skills[]  {name}
└─ mcps[]    {name, source, effect}
```

| 字段 | 闭集 / 类型 | 谁消费 |
| --- | --- | --- |
| `name` | `^[a-z][a-z0-9._-]{0,127}$`，本节唯一 | 解析器、guard 注册名、成员 `tools:` 的键（**必须精确匹配真实调用名**） |
| `source` | **开放字符串**（1–64 字符，建议小写 slug，如 `dsh-native`/`team`/`third-party-x`） | **只做登记说明**：审计、作者可读性、排查问题。**不参与装配、不参与校验** |
| `effect` | `read`\|`write`\|`network`\|`no-persistent-effect` | 装配期执行器期望、requirement 探针、审计 |
| `constraintMethod` | `fs`\|`subprocess`\|`pty`\|`none` | **装配与限制的唯一依据**：填什么就按哪种方式装配并加限 |

**`source` 是开放字段（S9 已裁）**：它回答"这个工具是哪来的"，是一句**说明**，不是分类器。理由有三条——

1. 来源的取值集合**永远追不上现实**：今天是"宿主自带 / 受信扩展 / 独立 runner / 远端 / 团队中枢"五种，明天就有第三种扩展形态、第二种中枢形态。每加一种就要改解析器、改错误码，而装配行为**并不依赖它**。
2. 真正决定"怎么装配、怎么限制"的是 `constraintMethod`（下表）。同一来源的两个工具可以有完全不同的限制方式（宿主自带的 `read` 是 `fs`、宿主自带的 `bash` 是 `pty`），同一种限制方式也可以来自不同来源（中枢的 `team_*` 和宿主自带的 `goal`/`task` 都是 `none`）。**用来源去决定装配，是把两个正交的维度焊死。**
3. 一旦来源是闭集，就会有大量"没有 IO 效应、也不归四类管"的工具无处安放（DSH 的 `goal`/`task` 之类）。它们只需要被**登记**，不需要被**限制**。

**`constraintMethod` 是装配契约（S9 已裁）**：

| `constraintMethod` | 装配方式 | 能不能强制 lane | 相容 `effect` | 说明 |
| --- | --- | --- | --- | --- |
| `fs` | `provider-substitute`（进程内换 `ctx.fs`） | `read`/`write`（`network` 只能整段 `deny`） | `read`/`write` | 文件类；范围即路径坐标 |
| `subprocess` | `sandbox-process`（一次性子进程，内核限制） | 三条 | `read`/`write`/`network` | `grep`/`glob` 已接到此面 |
| `pty` | `sandbox-pty`（持久终端，终端单一所有者） | 三条 | **`write`** | "只读 shell"是谎言 |
| `none` | **宿主原路径直接调用，装置不接管、不加限** | **不能**（只登记） | 任意（含 `no-persistent-effect`） | 见下方"逃生舱" |

不相容即拒绝（`_CONSTRAINT_EFFECT_MISMATCH`）：`pty` ⇒ `effect: write`；`no-persistent-effect` ⇒ 只能 `none`（反向不成立）。

**`none` 是明确的逃生舱（S9 已裁）**：作者给某工具填 `none`，意思是"**这个工具按宿主原本的方式跑，我们不接管、不加限**"。包括给 `bash` 填 `none`——那就按宿主原路径执行 `bash`，**放弃全部管制**。这条必须写进作者文档，因为它的后果是真实的：

- 该工具**不能**出现在 `io`/`ask`/信封规则里（`constraintMethod: none` 无可变更位置 → `_UNENFORCEABLE_LANE` / `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE`）；
- 它的调用**不受 lane 约束、不进沙箱、不产生 IO 事实**，事实账本只记"调用发生 + 未受管"（`governed: false`）；
- 它仍然受**能力域否决**（`capabilityPolicy`）与成员 `authorization: deny` 约束，也可以被 `route: leader`（§2.12）截走——这两条是"装配之前"的判定，与执行器无关。

"期望执行器"只用于**校验挂载与声明相容**：v6 **不用工具名映射执行器**，执行器类别来自**挂载**（P4 删除 `TOOL_AXES`/`locatorOf`）。选了但没人接 = `REALM_DECLARATION_UNCONSUMED_TOOL`，不是"换个执行器试试"。

- `skills[]` 只有 `name`：技能是提示词资源，**不产生 IO**，无范围可声明。消费者：提示词装配器。
- `mcps[]` 有 `name`/`source`/`effect`，**没有 `constraintMethod`**：我们不为 MCP 提供机制级约束，写一个只会让人以为它被约束。
- **选中 MCP = 显式信任该服务**：`io` 必须缺省，plan 记 `laneSource: 'trusted-server'`。声明 `io` 即 `_MCP_SCOPE_UNSUPPORTED`（宁可拒绝，也不假装约束）。这条必须进作者文档。

### 2.4 `teamTemplate.leader`

Leader 是**一个模板**，不是特殊物种：同样有 ceiling、工具选择与范围，同样走 `compileMemberPolicy`；差别只在信封家族（§2.7）与审批路由（§2.12）。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `templateId` | `^[a-z][a-z0-9-]{0,63}$` | 必填 | 与成员模板同一命名空间（重复 = `_DUPLICATE_TEMPLATE_ID`） |
| `displayName` | 串 ≤ 128 | 可选 | 展示名 |
| `persona` | 串 ≤ 4096 | 必填 | 角色提示词（Architecture §11.2）；空 persona 会静默产出无角色 agent |
| `modelPreference` | 串 ≤ 128，合法模型 token | 可选 | `parseModelPreferenceToken` 是唯一解析器；**参与 digest**（t2 Gate A4） |
| `contextPolicy` | 串 ≤ 64 | 可选 | **实例创建时冻结**（invariant 29），不在 policyState 可改域 |
| `ioCeiling` | `io` 记录（§2.5.2） | **必填** | Leader 成员的能力上限 |
| `tools` | `映射<registry 名, {authorization, io?}>` | **必填**（可空映射） | 完整白名单 |
| `skills` | 名字数组 | 可选 | 选定子集 |
| `mcps` | `映射<registry 名, {authorization}>` | 可选 | `io` 禁止 |
| `requirements` | 需求数组 | 可选 | 模板级探针 |

Leader 的 `tools` 含 `team_*` 时必须有对应操作令牌可用，否则是"声明了但永远授权不了"的死声明 → `_LEADER_ENVELOPE_INCONSISTENT`（消费者：`admission/envelope.ts` 的 pre-execute 双闸门）。

### 2.5 `teamTemplate.members[]`：成员模板

字段与 §2.4 同构（`templateId`/`displayName?`/`persona`/`modelPreference?`/`contextPolicy?`/`ioCeiling`/`tools`/`skills?`/`mcps?`/`requirements?`），差别只在：不承担 Leader 令牌一致性检查；可被 `members[]`/`memberEnvelopes[]`/`reviewRouting` 引用。

一条硬规则：**成员工具清单是完整白名单**，宿主默认工具集被裁到"恰好这些名字"。这条取代 `capabilities.teamTools` 与 `capabilities.builtinToolDeny`——"默认给一堆再列黑名单减"与"成员自己选子集"是相反的默认值，不能共存。关注点 4 的 "builtin-tool-deny" 在 v6 的落点是：**没有 deny 表，只有"没被选中"**；宿主内建工具集合的权威在部署侧。

#### 2.5.1 `tools` 映射与 `authorization`

```yaml
tools:
  bash:
    authorization: allow | ask | deny      # 必填
    route: self | leader                   # 可选，默认 self（§2.12）
    io:                                    # 可选：不写 = lane 等于该成员的 ceiling
      read:    { mode: …, allow: […], ask: […], deny: […] }
      write:   { … }
      network: { … }
```

| `authorization` | 语义 | 消费者 |
| --- | --- | --- |
| `allow` | 直接执行 | guard pre-execute |
| `ask` | **进程级 ask**（P-ask）：执行前 harness 拦截，人批一次执行 | guard pre-execute / approval 流 |
| `deny` | 不可调用（等价于不选，但保留在清单里以便实例收窄与审计） | guard pre-execute |

`route: leader` 是**每成员 × 每工具**的一格配置（S10 已裁）：这个成员的**这个工具**的调用不自己执行，直接交给 Leader 处理。语义与判定顺序见 §2.12。默认 `self`（省略即自己执行）。

映射键天然唯一，故"一个成员对一个工具只有一条声明"由语法保证。

#### 2.5.2 `io` 三段式（沿用 v4 冻结形状，零归一化）

按 `mode` 决定必须出现的键（多一个键就拒绝，不做默认填充）：

| lane | `mode` | 必须出现的键 |
| --- | --- | --- |
| `read`/`write` | `all` | `mode`、`deny`（可为 `[]`） |
| `read`/`write` | `restricted` | `mode`、`allow`、`ask`、`deny`（三者都写，`[]` 是显式空集） |
| `network` | `allow` | `mode` |
| `network` | `restricted` | `mode`、`allow`、`ask`、`deny`、`default ∈ {ask,deny}` |
| `network` | `deny` | `mode`、`default: deny` |

**单条 lane 内的判定次序（冻结法则，`path-rules.ts#intersectPathRuleSets` / `admission.ts#matchLocator`）**：`deny > ask > allow`。即被 deny 覆盖 → deny；否则被 ask 覆盖 → **ask**；否则被 allow 覆盖 → allow；都不覆盖 → 按 `mode`（`all`→allow；`restricted`→**deny**；`network` 按 `default`）。ask **优先于** allow：同路径两者都列时结果是 ask——这正好允许"整段 allow、其中一片要问"。

**locator 规则**（零归一化，不新造第二套语言）：文件类为具体路径（workspace 相对 / `~/` 开头 / 绝对路径），**禁止** `*`、`**`、glob、`..` 逃逸；种类推断与 `v4-authoring-map.ts#inferKind` 一致（`~/`→realm-home，`/…` 或盘符→absolute，其余→workspace）。**注意**：`08` 示例中的 `@WORKSPACE@` 令牌在当前实现不存在（`grep` 零命中），v6 用 `./` 相对路径；将来引入属 locator 扩展，需单独裁决。网络类为**精确 hostname**，不做通配子域。lane 之间不共享、不继承、不并集（Q8）。

**`io` 可选**的规则：成员选定一个工具但没写 `io`，表示**该工具的 lane 就是该成员的 ceiling**——不是"无限制"，也不是"继承团队级"，而是一个明确的、可审计的取值：编译产物记 `laneSource: 'ceiling'`。反之 `constraintMethod: none` + `no-persistent-effect` 的工具**必须不写 `io`** → `_TOOL_LANE_NOT_APPLICABLE`。

#### 2.5.3 ask 区（两类 ask 的语法位置）

| ask 类 | 语法位置 | 谁触发 | scope 从哪来 |
| --- | --- | --- | --- |
| 进程级（P-ask） | `tools.<name>.authorization: ask` | harness 自动，模型无法跳过 | 无（整次执行） |
| 权限（S-ask） | `io.<lane>.ask`（`network` 还可 `default: ask`） | **模型**经声明载体申报 | payload 的 actual scope，必须落在**生效策略的 ask 区** |

ask 区 = `askCells(E)`，按 §2.15 两段算法算出。声明 scope 落在 ask 区之外 → `ASK_SCOPE_NOT_ASKABLE`（拒绝，**不**自动降级为 deny——降级会让模型以为申报成功）。被 `C` 或同 lane deny **完全覆盖**的 ask 声明在解析期就拒绝：`BLUEPRINT_ASK_SHADOWED`（`08` §11#1）；**部分重叠合法**（ask 与 allow 重叠按上表 ask 优先）。

声明**载体已定（S5 裁决）**：产品工具 `permission_ask`，`in-process`、`constraintMethod: none`、无 io、仅在 `askCells(E) ≠ ∅` 时挂载；入参 = 权限请求 + 原因摘要 + **目标 `tool_call` 完整 payload**，批准后由 harness 用同一条 dispatch 执行内嵌调用**恰好一次**（无令牌、不可重放，见 `08` §2/§4）。**本文件不把它写进蓝图字段**：蓝图只负责表达 ask 区，载体是实现细节。

#### 2.5.4 `skills` / `mcps`

`skills` 键必须存在于 `registry.skills[]`；技能无 IO，**不允许**任何范围字段（写了 = `_UNKNOWN_FIELD`）。`mcps` 键必须存在于 `registry.mcps[]`，只允许 `{authorization}`；`io` 禁止。

### 2.6 顶层 `members`：实例清单

**创建期物化的初始 roster**，按声明顺序创建。它不是"允许出现的成员集合"——运行期 `team_create_member` 仍可在配额内新建；它是"这个蓝图一开箱就有谁"。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `memberId` | `^[a-z][a-z0-9-]{0,63}$`，清单唯一 | 必填 | 作者侧稳定 id；创建时映射到铸造的实例 id |
| `templateId` | 串 | 必填 | 必须命中 `teamTemplate.members[].templateId` |
| `displayName` | 串 ≤ 128 | 可选 | 展示名 |
| `ioCeiling` | `io` 记录 | 可选 | 实例级 ceiling 收窄（⊆ 模板 ceiling） |
| `tools` | 映射 | 可选 | 实例级收窄：键 ⊆ 模板已选；`authorization` 只能更严；`io` 只能更窄 |

静态有效值（编译期一次算清，全部用 §2.15 的取小）：

```text
C_inst  = min(template.ioCeiling, inst.ioCeiling?)              // 缺省 = 模板值
L0_inst = min(template.tools[t].io ?? C_inst, inst.tools[t].io?)
```

实例级声明只允许收窄，宽出来的部分永不生效 → 解析期拒绝（`_MEMBER_INSTANCE_AUTHORIZATION_WIDENS` / `_LANE_EXCEEDS_CEILING`），而不是留到运行期变成"声明了但不生效"。

**已知限制**：`memberEnvelopes` 是**模板级**（按 `templateId` 索引），v6 不表达实例级令牌信封。需要"同模板两实例不同令牌"时只能拆成两个模板。写进 §7，不用半成品语法掩盖。

### 2.7 信封家族

四份文档、四种语义，**运行期都不变**；变的只有权限 overlay（§2.13）。

#### 2.7.1 语义差异（谁写 / 管什么 / 怎么组合 / 谁胜出）

| 文档 | 管什么 | 谁写 | 运行期可变 | 怎么用 | 谁胜出 |
| --- | --- | --- | --- | --- | --- |
| `teamEnvelope` | 团队治理**操作令牌**上界（9 个 `team_*` 操作 + `bash`/`pwsh` 执行令牌） | 作者 | 否 | 与模板条目取交、减去 deny | 交集（缺省 = 空集） |
| `memberEnvelopes` | 按 `templateId` 收窄上述令牌 | 作者 | 否 | `team ∩ entry − deny` | 交集（只收窄） |
| `teamHardEnvelope` | **人类硬上限**：per-rule 效应上界 | 作者（代表人类/部署） | 否（只能新蓝图修订） | 与 L2 **分别求值、从不合并** | 硬上限：越界即拒 |
| `permissionMutationEnvelope` | **Leader 运行期可扩张的区间**（不是变更清单） | 作者 | 否（区间不变，区间内取值可变） | 扩张必须被完整覆盖且 `maximumEffect ≥` | 区间 |

三条边界：① **令牌信封与 IO 范围正交**——`teamEnvelope` 里的 `bash` 令牌不授予任何路径权限，只决定"Leader 的 allow-lane shell 规则能否过 pre-execute 双闸门"；真正的路径权限来自 lane。② **`teamHardEnvelope` 是人类的，`permissionMutationEnvelope` 是 Leader 的**——前者运行期任何人不可放宽（包括 Human Admin：那需要新蓝图修订 → 新团队），后者只约束**扩张**，不约束收紧。③ **两份形状相同、语义不同**：形状相同只为让内核复用同一套覆盖判定（`permission-mutation.ts`）；`07` §1 已核定二者在 v3 是**两道上界、分别求值**。

#### 2.7.2 `teamEnvelope` / `memberEnvelopes`（操作令牌面）

```yaml
teamEnvelope:
  allow: [assign-task, create-member, send-message, report-progress,
          request-control, resolve-control, archive-member, restore-member,
          dispose-member, bash]
  deny: []

memberEnvelopes:
  - templateId: worker
    envelope:
      allow: [report-progress, request-control]
      deny: [create-member, dispose-member]
```

- 令牌闭集 = 9 个治理操作 + `bash`/`pwsh`（`ALL_MUTATION_OPS` + `ENVELOPE_EXEC_OPS`）。今天它们"解析期开集、运行期才识别"；v6 收紧为解析期闭集（`_ENVELOPE_UNKNOWN_OPERATION`）。
- 缺省 `teamEnvelope` = **空集**（fail-closed），不是"全允许"（`admission/envelope.ts:194-196`）。
- 组合（每次判定重算，无缓存）：

```text
effectiveTokens(leader) = (team.allow − team.deny) ∩ (leaderEntry ? entry.allow − entry.deny : ALL)
effectiveTokens(member) = (team.allow − team.deny) ∩ (entry.allow − entry.deny)
```

- **死声明拒绝**：`memberEnvelopes[].allow` 里 `teamEnvelope.allow` 没有的令牌，交集后永不生效 → `_ENVELOPE_DEAD_TOKEN`。
- `memberEnvelopes[].templateId` 必须解析到本文档内模板（Leader 模板也可），同模板只出现一次（`_UNKNOWN_TEMPLATE_REF` / `_DUPLICATE_TEMPLATE_ID`）。

#### 2.7.3 `teamHardEnvelope`

```yaml
teamHardEnvelope:
  rules:
    - {tool: write, matcher: {kind: subtree, path: ./},                      maximumEffect: allow}
    - {tool: bash,  matcher: {kind: subtree, cmd: 'git'},                     maximumEffect: ask}
    - {tool: bash,  matcher: {kind: fingerprint, fingerprint: 'sha256:…'},    maximumEffect: allow}
```

| 字段 | 闭集 / 类型 | 说明 |
| --- | --- | --- |
| `tool` | registry 工具名（§2.7.5） | 约束哪个工具 |
| `matcher.kind` | `exact`\|`subtree`\|`fingerprint` | 由 `constraintMethod` 决定合法种类 |
| `matcher.path` | 文件 locator（`fs` 类，仅 exact/subtree） | 无通配 |
| `matcher.cmd` | 命令前缀（`subprocess`/`pty` 类，仅 exact/subtree） | 空白分词，`subtree` = **词边界前缀**（`git` 覆盖 `git …`，`git commit` 覆盖 `git commit …`），`exact` = 全串相等；首词必须在 §2.14 编译出的程序清单内，禁 shell 元字符 |
| `matcher.fingerprint` | `sha256:`+64 hex（仅 fingerprint，两类都可） | 规范化后的完整调用指纹（客户端**不能**自供，服务端规范化） |
| `maximumEffect` | `allow`\|`ask`\|`deny` | 该区间内允许上升到的最强 effect |

语义一句话：**任何效应上升（deny/ask→allow）都必须被某条 `tool` 相同、matcher 完全覆盖该坐标、且 `maximumEffect ≥` 上升后效应的规则接纳；否则拒绝。收紧不需要任何规则。**

#### 2.7.4 `permissionMutationEnvelope`（Leader 区间）

形状同 §2.7.3。**它不是变更清单**：`rules` 声明的是"Leader 运行期可以把权限改到哪个范围"，不是"这次要改哪些"。每条规则都是**授权区间**（`matcher` = 坐标范围，`maximumEffect` = 该范围内能达到的最强效应）；规则本身不描述任何一次具体变更，也不会因"没被用到"而失效。区间内的实际取值属于运行期状态，**不写回蓝图文档**（§2.13）。

两条 v6 新增的解析期不变量（**当前代码不做这两步**，运行期分别求值——`07` §1/Q5）：

- **`permissionMutationEnvelope ⊆ teamHardEnvelope`**：每条 permission 规则必须被某条 hard 规则完全覆盖，且 `maximumEffect` 不更大；否则 `_PERMISSION_ENVELOPE_EXCEEDS_HARD`。这把"内核运行期才发现越权"提前到解析期。
- **不可变更类目不得出现**：`constraintMethod: none`（`team_*`、技能）无可变更位置 → `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE`。空区间写 `rules: []`。

#### 2.7.5 `tool` 取值与 matcher 种类（D6）

闭集从 7 个权限工具名（`read`/`read_image`/`write`/`edit`/`lsp`/`bash`/`pwsh`，`PERMISSION_TOOL_NAMES`）**改为 registry 工具名**：闭集里没有 `grep`/`glob`/`web_fetch`，而它们已有逐工具 lane，运行期却不能扩权——等于把表达缺口从静态搬到动态。工具词汇应只有一个来源。

| `constraintMethod` | 合法 kind | 定位符 | 说明 |
| --- | --- | --- | --- |
| `fs` | `exact`、`subtree` | `matcher.path` | 文件 = 一个具体文件；子树 = 一个目录树 |
| `subprocess` / `pty` | `exact`、`subtree`、`fingerprint` | `matcher.cmd` / `matcher.cmd` / `matcher.fingerprint` | exact = 这条命令；subtree = 这个词边界前缀下的所有命令；fingerprint = 规范化后的整条调用 |
| `none` | **不允许** | — | 无可变更位置 |

kind 与类目不符 → `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH`；同 `(tool, matcher)` 重复 → `_PERMISSION_ENVELOPE_DUPLICATE_RULE`。

**进程类为什么以前只准 `fingerprint`，现在放开（S2 已裁）**：当年进程类被压成一个指纹，**唯一理由是"一条命令的真实效果当时无法被约束"**——既不知道它读写了什么，也不知道它调用了谁，所以只敢承认"一模一样的这条命令、已经验过的这一条"。现在这条理由不存在了：例外一条命令能做什么由 §2.14 编译出的 `exec`/程序清单确定，逐调用还有 `ask` 与 pre-execute 闸门兜底，matcher 不再独自承担全部安全重量，于是可以像 `fs` 类一样按坐标表达——**"这个成员能用 `git` 这一类命令"这件事，第一次能在信封里写出来**（此前必须改蓝图，`04` S2 §6 已列为限制）。

**`any` 仍然不存在**（S2 已裁）：`exact`/`subtree`/`fingerprint` 三者已经能表达所有可声明的坐标；`any` 的增量只是"少写一个前缀"，代价是放弃坐标本身——覆盖判定要靠"谁包含谁"，没有坐标就没有包含关系。

### 2.8 `policyStates`

PolicyState 属于 **TeamSession**（invariant 38）：整个会话一个状态，成员差异由模板/实例 overlay 表达。蓝图职责是**定义状态**；运行期只能**选择已定义的状态**（invariant 40）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `^[a-z][a-z0-9-]{0,63}$`，唯一，**不得为 `default`** | `default` 是隐式状态，作者不得重定义 |
| `description` | 串 ≤ 4096 | 人类可读 |
| `cells` | `映射<model\|tools\|permissions\|skills\|mcp, {locked?, value?}>` | 该状态对各 capability 域的约束 |

| cell 字段 | 闭集 | 说明 |
| --- | --- | --- |
| `locked` | 只允许 `true`（写 `false` 无意义） | 锁定该域：**压制（不删除）**已存的 `allow` overlay；不压制 `deny` overlay，也不压制显式人类覆盖 |
| `value` | `{kind: deny}`（**唯一合法形态**） | 把该域钉为 deny |

**为什么只允许 `deny`**（S3 已裁 B 的必然结论）：`resolve.ts` 把 state 的 `value` 当 `policyState` 层候选值，且明写**不做信封检查**。允许 `{kind: allow, items}` 等于给一条绕过 `∩` 的静默放宽通道——作者写个"研究模式"就能放大权限，任何信封都不拦。v6 在语法层关掉它：state 只能收紧或锁定；要放宽只能走人类覆盖（有审计、有作者的另一条路径）。违反 → `_POLICY_STATE_WIDENS`。

其他不变量：`cells` 出现 5 域之外的键 / `locked: false` / 多余字段 → `_POLICY_STATE_UNKNOWN_CELL`；同 `id` 重复 → `_POLICY_STATE_DUPLICATE_ID`；运行期选中未声明状态 → `POLICY_STATE_UNKNOWN`。状态切换**产生事实**（`stateId` 入事实），**不产生新 plan**（plan 因 `stateDigest` 变化而重编译）。消费者：`resolve.ts`（优先级 `blueprint < policyState < template < templateOverlay < instanceOverlay < humanOverride`）与 `root.ts`（闭合集合 `[default, ...声明的 id]`）。

### 2.9 `quotas`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `quotas.team.maxInstances` | 正整数 | 团队**总**实例上界（已提交 + 在途） |
| `quotas.team.maxConcurrent` | 正整数 ≤ `maxInstances` | 团队同时 ACTIVE 上界 |
| `quotas.members.maxInstances` | 正整数 | **每个模板**的实例上界 |
| `quotas.members.maxConcurrent` | 正整数 ≤ `maxInstances` | 每模板同时 ACTIVE 上界 |

`quotas.members` 是"每个模板各拿这一份上限"，不是团队共享（`checkQuota` 实现即此）。配额是**容量**不是权限：超限 = **拒绝创建**（`QUOTA_*`），绝不截断、绝不驱逐。新增解析期预检：roster 长度必须容得下（Leader 1 + roster + Officer 1 若启用路由），否则 `_ROSTER_EXCEEDS_QUOTA`——把"蓝图自身装不下"提前到创建前。

### 2.10 `capabilityPolicy`（5 域，deny only）

```yaml
capabilityPolicy:
  mcp: deny
```

键必须是 5 个 capability 域之一（`model`/`tools`/`permissions`/`skills`/`mcp`，`CAPABILITY_NAME_VALUES`），今天接受任意小写 slug，写错没有消费者也不报错；值只允许 `deny`——理由不是偏好而是**运行时事实**：`capabilityValuesOf` 只映射 `deny`，`allow` 通过解析、进哈希、然后完全惰性。v6 不允许语法撒谎，所以 **`allow` 在 v6 里不存在**（S12 已裁决 A：删 `allow` 而非实现它——默认即允许，`allow` 是恒等操作；若解释为"覆盖某条 deny"就是新放宽路径，须重做两层 ceiling + 审批）。违反 → `_CAPABILITY_POLICY_UNKNOWN_DOMAIN` / `_CAPABILITY_POLICY_WIDENS`。

与退役的 `capabilities.permissions` **不是一个东西**：后者是"逐工具 + 路径 lane + 兜底决策"，v6 拆成 `registry` + `members[].tools`；`capabilityPolicy` 保留为"整域否决"，消费者是 `capabilityValuesOf`（只读 deny）。

### 2.11 `requirements`（唯一一套词汇，S13 = A 已裁）

蓝图里描述"这个团队需要什么"只有**一种**写法：`requirements[] = {requirementId, type, subjects, complete}`。
顶层、`teamTemplate.leader`、`teamTemplate.members[]` 三处同名同形，消费者只有兼容性探针（建队前检查这台机器能不能满足这个团队），**不产生任何策略**。

两件事因此不存在：`{domain, name, optional}` 那种"能力域 + 名字"的写法（能力域本身已随 `capabilities` 退役）、以及 `teamRequirements` 这个第二名（同一形状不允许两个名字）。

| 字段 | 闭集 / 类型 | 说明 |
| --- | --- | --- |
| `requirementId` | 串，同层唯一 | 稳定身份（兼容引擎的绑定键）；重复 = `_REQUIREMENT_DUPLICATE_ID` |
| `type` | `tool`\|`skill`\|`mcpServer`\|`modelRoute`\|`persona`\|`teamStructure` | Architecture §27.1 封闭六集 |
| `subjects` | 非空串数组 | 探针对象；`type: persona` 只能是 `standard`，否则 `_REQUIREMENT_UNKNOWN_SUBJECT` |
| `complete` | 布尔，默认 `false` | `true` = 结构性需求，未满足即 **FATAL 不可降级**（§13.5） |

铁律（Architecture §19.1）：**需求 ≠ 策略**。需求只声明"期望某能力存在"，不声明"某角色可以用"，不产生任何权限。消费者：`domain/compatibility` 探针。

### 2.12 调用路由 `route` 与 `reviewRouting`

#### 2.12.1 `members[].tools.<name>.route`（S10 已裁：per member × per tool）

| 值 | 语义 |
| --- | --- |
| `self`（默认，可省略） | 成员在自己的执行面上执行 |
| `leader` | **这个成员的这次工具调用不自己执行，直接交给 Leader 处理** |

**判定顺序（三条互斥、先到先走）**：`authorization: deny` → 直接拒；`route: leader` → **截走**，不进成员执行器；否则走 `authorization: ask` → 计划编译 → 执行。

`route: leader` 的完整语义：

1. **拦截点在 guard pre-execute**，早于 ask、早于计划编译——因为"谁来执行"还没决定，编译谁的计划无从谈起。
2. 调用被转成一条**带完整 payload 的处理请求**送给 Leader（复用 §2.5.3 与 `08` §4 的同一套"携带调用"机制：**不是**新开一条执行路径）。
3. Leader 三选一：**代执行**（用 **Leader 自己的**有效计划执行该 payload，因为成员的执行面被刻意绕开）、**拒绝**、**挂起**。
4. 执行归属写进事实：`executedBy: leader`、`onBehalfOf: <team>/<member>#<instance>`、`payloadDigest`。审计必须能回答"这次是成员自己跑的，还是 Leader 代的"。
5. **成员的 lane 不参与**代执行（Leader 用 Leader 的）；这一点与"收窄"相反，必须在作者文档里写明——`route: leader` 是**提权式路由**，只在蓝图里声明，运行期不可改（改了就是新团队）。
6. 同一个 `(member, tool)` 只能有一种路由；`route: leader` 与 `authorization: deny` 同时出现 → `_ROUTE_CONFLICTS_DENY`（deny 优先，写了 route 也没用，但作者意图矛盾应当报错而不是猜）。

**为什么放在成员的 `tools` 里而不是一张全局例外表（S10 的理由）**：路由是"这个成员的这一格工具怎么处理"，它与 `authorization`、`io` 是同一个格子的三个侧面。放在全局例外表里，读者要跨两处才能拼出"张三的 `bash` 到底怎么跑"，而且例外表用 `(模板, 工具)` 索引——模板改名、工具改名就索引不到（`owner` 词汇随 `toolBindings` 退役已经演过一遍）。**一格里说清一件事。**

#### 2.12.2 `reviewRouting`（只处理"普通工具审批交给谁"）

| 字段 | 闭集 / 类型 | 说明 |
| --- | --- | --- |
| `enabled` | 字面量 `true` | 要关闭就整块省略（没有 `enabled: false` 形态） |
| `officerTemplateId` | 必须命中成员模板 | Officer 必须是**成员模板**（不能是 Leader），否则 `_REVIEW_ROUTING_OFFICER_NOT_MEMBER` |
| `ordinaryToolApprovals.default` | 字面量 `officer` | `leader` 默认会静默绕过专职 Officer |
| `whenOfficerUnavailable` | `hold`\|`leader` | Officer 不可用：挂起或交 Leader |

`leaderExceptions[]` **退役**（S10）：它表达的是"某些 (模板, 工具) 的审批交给 Leader"，而这件事现在由 §2.12.1 的 `route: leader` 在格子内表达，且语义更强（不只是"谁批"，而是"谁执行"）。两处并存必然出现"例外表说交 Leader、路由说 self"的冲突，而 v6 的规矩是：**同一个事实只有一个写法**。

解析期配额预检（保留）：`officerTemplateId` 模板需 `quotas.members.maxInstances ≥ 1` 且团队容量容得下 → 否则 `_REVIEW_ROUTING_QUOTA_INSUFFICIENT`。今天这是**运行期**预检（`officer-quota-team-max-instances` / `officer-quota-member-max-instances`），结果是"蓝图能存、建队才失败"；v6 前移到解析期。

### 2.13 运行期权限变更语义（区间内 / 区间外）

**① 区间内的调整 = 立即生效的运行期状态，不产生任何"新版"。** Leader 在 `permissionMutationEnvelope` 内调整某实例、某工具的生效范围时：

- **不产生新 revision**（文档一字节不变，`revision`/`blueprintDigest` 不变）；**不产生新 plan 文件**（plan 是派生物，无归档）；**不产生新 team、不产生新 session**（同一批 TeamSession 与 MemberInstance）；
- 调整**立即**写入耐久 overlay（append-only 快照，`generation+1`，`previousSnapshotId` 成链），并被后续每次决策读取；扩张还必须被区间规则完全覆盖，否则拒绝（§2.7.4）；
- **下一次调用看到它的机制**（`07` §3 步骤 11–14）：请求边界读 `overlay.latest` → 发布 `authorityRevision`/`authorityGeneration` 到受管 binding → 旧 binding/旧 grant 的消费被拒；a5sf 受管成员在下一次 **mount** 才重算 `policyRevision`（`a5sf1:<sha256:32>`），旧调用按 `STALE_POLICY_REVISION` 拒绝。

**两条通道必须分清（`07` §5#8，上一版混写了）**：

| 通道 | 身份 | 谁产生 | 何时变 |
| --- | --- | --- | --- |
| a5sf `policyRevision` | `a5sf1:<sha256:32>` 内容哈希 | 编译（mount 期） | 下一次 mount；用于 `STALE_POLICY_REVISION` |
| Alpha.3/4 权限 overlay | `generation` + `authorityRevision`(`a4:overlay-generation:<n>`) | 运行期变更 | 每次成功 change；用于 binding revise 与旧 grant 失效 |

二者**不是同一条通道**：`policyRevision` 的材料里没有 overlay 文档（`compile.ts:136-155`），而 overlay generation 今天被塞进了 `instanceGeneration`（`a5sf-governed-realm.mjs:126-146`）。

**S4 已裁 B：拆开这两个数（本轮就拆）。** 三个数各有各的含义，不许再复用：

| 数 | 含义 | 何时变 | 用途 |
| --- | --- | --- | --- |
| overlay `generation` | 权限规则被改过几次 | 每次成功变更 +1 | binding revise、旧 grant 失效 |
| `authorityRevision` | `a4:overlay-generation:<n>` | 同 overlay | 上报、审计 |
| `instanceGeneration` | **成员实例是第几次创建** | **只在成员重建时 +1** | 缓存键、事件去重、过期判定 |

代价必须写明：**拆分改变指纹材料，所有已持久化的版本号与缓存键会失效一次**（`07` G7）。处置 = 一次性迁移 + 双读过渡（新字段缺失时按旧语义解释并标记 `legacy-generation-reuse`），过渡期结束后删掉旧分支。这条替代了上一版"只登记不改"的结论。

用一行写死运行期合成（§2.15 的效应轴）：

```text
laneVal(c) = R 覆盖 c ? min(R.effect(c)) : L0(c)      // R 替换 L0，不是与 L0 取小
E(c)       = min( C(c), laneVal(c) )                  // ceiling 只做上界钳制
```

**② 区间外的调整在运行期无法完成。** 运行期**必须停下**：`PERMISSION_ENVELOPE_EXPANSION_DENIED`，`details.remedy = 'new-blueprint-new-team'`，零写入。唯一路径是**修改蓝图**（新 `revision`）→ 新 digest → **新团队**；既有实例绑定的旧快照不会就地升级。这不是"暂不支持"：区间是文档级事实，改它等于改文档；允许运行期改区间，`teamHardEnvelope` 作为人类硬上限就失效。越过 `teamHardEnvelope` / 越过成员 `ioCeiling` → `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT`（`details.dimension` 指明哪一层）；下层事实不可判 → `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE`（UNKNOWN 既不冒充 deny 也不冒充 allow）；CAS 失效 → `PERMISSION_OVERLAY_GENERATION_CONFLICT`。

**③ 蓝图里没有"当前生效权限"的副本。** 区间写在文档里，实际取值在 overlay + `stateDigest` 里。把"当前值"写回蓝图的实现会制造第二份真相，本文件禁止。

**④ 收窄不需要授权。** 任何 tighten 都无需信封规则；信封只约束**放宽**。这是 fail-closed 的对偶。

**⑤ 已生效的运行时放宽在 shipped 产品里还不成立**（`07` G1/G2）：live overlay 供给器只表达 `deny`，能表达 allow/ask 的合并决策面 `TeamPermissionPlane.decisions` 无生产消费者。S1 推荐 B，是 P6 的实现义务，不是语法问题——语法只保证"区间可声明、ask 区可表达"。

**坐标命名**：`08` §1.1 的 `RuntimePermissionRule.toolBinding = ${owner}/${toolName}` 沿用了 `owner` 词汇；v6 已退役 `owner`，坐标应为 `(memberInstanceId, registry 工具名)`。这是一处**文档间不一致**，实施时以 v6 为准。

### 2.14 `process.programs` / `exec`：**不由作者声明**

判断：**v6 不提供作者级的"允许执行哪些程序"槽位。** 这是裁决，不是遗漏。今天 `ExecutionPlan.process = {authorization, programs}`（`02` §5.2），`programs` 由编译器按平台与挂载生成，A6 是**编译器级断言**而非作者契约。绝对路径不可移植；把路径写进蓝图会让蓝图绑死一台机器；`constraintMethod` 已点名"这个工具自己的程序"（`pty` ⇒ 终端程序，`subprocess` ⇒ 子程序），再让作者列一遍是同一件事的第二个答案；read/write/network 三轴才是真正的行为差异。

**v6 的接缝（唯一合法入口）**：将来若确需作者级程序白名单，它必须是 **lane 扩展**（第四段 `exec`），需要新 `revision` 与单独裁决，**不能**靠给 `constraintMethod` 加值偷偷实现。在那之前权威在编译器，违反它的表现是 `PLAN_UNEXPRESSIBLE`，不是"作者写错了"。

### 2.15 合成与冲突（两轴两套算子）

**A. 单条 lane 内**：`deny > ask > allow`（§2.5.2）。**B. 静态层之间**（模板/实例 ceiling 与 lane）：**逐点取小**，故"比上层更宽"的声明永不生效 → 解析期拒绝（死声明），不是静默忽略。**C. 运行期**（§2.13）：`R` 对 lane 是**覆盖即替换**（否则信封内永远无法放宽），再被 `C` 用 min 钳制；`R` 只追加、撤销按 `ruleId`、同一 cell 上后写的 allow 不推翻先写的 deny（生效值取覆盖该 cell 的未撤销规则里最严的一个），`stateDigest` 是内容指纹而非 revision。**D. I/O 可见性轴**：`EffectiveIO ⊆ MemberCeiling ∩ ToolRestriction`，纯收紧；`ask` **永不进入 visibility**（`02` §2.3、`08` §11#2）——`askCells` 只用于授权判定。

死声明拒绝清单（解析期）：

| 声明 | 拒绝码 |
| --- | --- |
| 工具 lane 比成员 ceiling 宽 / 实例 lane 比模板宽 | `BLUEPRINT_LANE_EXCEEDS_CEILING` |
| 实例 `authorization` 比模板宽、选中模板未选的工具、`memberEnvelopes` 含 `teamEnvelope` 没有的令牌 | `_MEMBER_INSTANCE_AUTHORIZATION_WIDENS` / `_MEMBER_INSTANCE_TOOL_NOT_IN_TEMPLATE` / `_ENVELOPE_DEAD_TOKEN` |
| `policyStates` 试图放宽 / `capabilityPolicy` 写 `allow` | `_POLICY_STATE_WIDENS` / `_CAPABILITY_POLICY_WIDENS` |
| `permissionMutationEnvelope` 超出 `teamHardEnvelope` | `_PERMISSION_ENVELOPE_EXCEEDS_HARD` |
| ask 定位器被同 lane deny 完全覆盖 | `_ASK_SHADOWED` |
| 选了工具但装配期无人消费 | `REALM_DECLARATION_UNCONSUMED_TOOL`（编译期） |

**不引入通配**：`any`/`*`/`**`/glob 一律拒绝（`_WILDCARD_FORBIDDEN`），信封内也不加 `any` matcher（S2 已裁；进程类改用 `exact`/`subtree`/`fingerprint` 表达）。一个通配会立刻制造"哪条更具体、冲突怎么合并"的第二套语义——正是本次要消灭的东西。

---

## 3. 校验规则与错误码全集

### 3.1 五个校验阶段

| 阶段 | 时机 | 失败表现 | 典型码 |
| --- | --- | --- | --- |
| S1 形状 | 解析文档 | 一次收集全部问题后抛出 | `BLUEPRINT_*`（类型/闭集/重复） |
| S2 引用 | 同一次解析 | 同上（不短路） | `_UNKNOWN_*_REF`、`_DEAD_TOKEN` |
| S3 交叉不变量 | 同一次解析 | 同上 | `_EXCEEDS_*`、`_ROSTER_EXCEEDS_QUOTA`、`_ASK_SHADOWED` |
| S4 编译 | 团队创建 / plan 生成 | 拒绝创建（不降级） | `REALM_DECLARATION_UNCONSUMED_TOOL`、`PLAN_UNEXPRESSIBLE`、`SANDBOX_PLATFORM_UNSUPPORTED`、`SANDBOX_BACKEND_UNAVAILABLE` |
| S5 运行期 | 每次调用 | 拒绝该次调用 | `PERMISSION_ENVELOPE_EXPANSION_DENIED`、`ASK_SCOPE_NOT_ASKABLE`、`QUOTA_*` |

S1–S3 都在 `blueprint-v6.ts` 内完成，**在同一错误对象里报告全部问题**（沿用 `MALFORMED_DTO` 的 `problems[]`）：让作者一次改一处地重跑解析器是最糟的体验。下表码名省略公共前缀 `BLUEPRINT_`（写作 `_X` 处即 `BLUEPRINT_X`），"槽位"列回指 §2（冻结条件 F1），消息模板为英文系统串。

### 3.2 错误码总表

**A. 文档与版本（S1）**

| 码 | 触发 | 消息模板 | 槽位 |
| --- | --- | --- | --- |
| `_VERSION_UNSUPPORTED` | `schemaVersion !== 6` | `blueprint grammar v6 accepts only schemaVersion 6; got {v}. Rewrite in v6 — there is no migration path.` | §2.1 |
| `_UNKNOWN_FIELD` | 任意层闭集外字段 | `unknown field '{path}' in {block} (closed set: {legal})` | 全部 |
| `_FIELD_MISSING` | 必填缺失 | `required field '{path}' is missing in {block}` | §2.1 |
| `_FIELD_TYPE_INVALID` | 类型/长度/格式不符 | `field '{path}' must be {expected}, got {actual}` | 全部 |
| `_METADATA_KEY_INVALID` | metadata 键/值非法 | `metadata key '{key}' is not valid (pattern ^[a-zA-Z][a-zA-Z0-9._-]{0,63}$, max 64)` | §2.2 |
| `_WILDCARD_FORBIDDEN` | locator 含通配 | `locator '{value}' at '{path}' contains a wildcard; v6 lanes are explicit-path only` | §2.5.2 |
| `_QUOTA_INVALID` | 非正整数或 `maxConcurrent > maxInstances` | `quota '{path}' must be a positive integer ≤ maxInstances` | §2.9 |

**B. registry（S1/S2）**

| 码 | 触发 | 消息模板 | 槽位 |
| --- | --- | --- | --- |
| `_DUPLICATE_REGISTRY_NAME` | 同小节 `name` 重复 | `duplicate {section} name '{name}'` | §2.3 |
| `_UNKNOWN_EFFECT` | effect 越界 | `registry.tools[{i}].effect must be one of read\|write\|network\|no-persistent-effect; got {v}` | §2.3 |
| `_UNKNOWN_CONSTRAINT_METHOD` | constraintMethod 越界 | `registry.tools[{i}].constraintMethod must be one of fs\|subprocess\|pty\|none; got {v}` | §2.3 |
| `_CONSTRAINT_EFFECT_MISMATCH` | effect 与 constraintMethod 不相容 | `tool '{name}' declares effect '{effect}' with constraintMethod '{method}': no such pair is enforceable` | §2.3 |
| `_UNENFORCEABLE_LANE` | 声明该机制无法强制的 lane（如 `fs` + `network: allow`） | `tool '{name}' (constraintMethod={method}) declares network lane mode '{mode}'; this mechanism cannot enforce it` | §2.3 |
| `_TOOL_LANE_NOT_APPLICABLE` | `no-persistent-effect` 工具声明 io | `tool '{name}' has no persisted footprint; declaring io is a claim with no consumer` | §2.5.2 |
| `_MCP_SCOPE_UNSUPPORTED` | MCP 条目/选中项声明 io 或 constraintMethod | `mcp '{name}' declares '{field}'; MCP scope is implemented by the server and not mediated by us` | §2.3 |
| `_UNKNOWN_REGISTRY_REF` | 成员 `tools`/`skills`/`mcps` 键不在 registry | `{path} references '{name}' which is not declared in registry.{section}` | §2.5 |

**C. 模板、成员与 lane（S1–S3）**

| 码 | 触发 | 消息模板 | 槽位 |
| --- | --- | --- | --- |
| `_DUPLICATE_TEMPLATE_ID` | 模板 id 重复（含与 Leader 重复） | `duplicate templateId '{id}' in teamTemplate` | §2.4 |
| `_UNKNOWN_TEMPLATE_REF` | `members[]`/`memberEnvelopes[]`/`officerTemplateId` 解析不到 | `{path} references template '{id}' which is not declared in teamTemplate` | §2.6 |
| `_DUPLICATE_MEMBER_ID` | `members[].memberId` 重复 | `duplicate memberId '{id}' in members[]` | §2.6 |
| `_MEMBER_WITHOUT_CEILING` | 缺 `ioCeiling` | `template '{id}' must declare ioCeiling; v6 never synthesises an unbounded ceiling` | §2.5 |
| `_LANE_EXCEEDS_CEILING` | lane 比上层宽（逐点比较） | `lane '{lane}' at '{path}' is wider than its ceiling at '{locator}': the wider part can never take effect` | §2.15 |
| `_LANE_RESOURCE_ESCAPE` | locator 含 `..` 或越出 realm | `locator '{value}' at '{path}' escapes the realm` | §2.5.2 |
| `_ASK_SHADOWED` | ask 定位器被同 lane deny 完全覆盖 | `ask locator '{locator}' at '{path}' is fully shadowed by deny; the ask zone is empty there` | §2.5.3 |
| `_MEMBER_INSTANCE_TOOL_NOT_IN_TEMPLATE` / `_MEMBER_INSTANCE_AUTHORIZATION_WIDENS` | 实例选了模板未选工具 / 实例 authorization 比模板宽 | `member '{id}' selects tool '{tool}' which template '{templateId}' does not select` / `member '{id}' raises authorization for '{tool}' from '{template}' to '{instance}'` | §2.6 |
| `_ROSTER_EXCEEDS_QUOTA` | roster+Leader(+Officer) 超配额 | `members[] needs {n} instances but quotas allow {m}` | §2.9 |

**D. 信封（S1–S3）**

| 码 | 触发 | 消息模板 | 槽位 |
| --- | --- | --- | --- |
| `_ENVELOPE_UNKNOWN_OPERATION` | 令牌不在闭集 | `envelope token '{token}' at '{path}' is not in the closed operation vocabulary` | §2.7.2 |
| `_ENVELOPE_DEAD_TOKEN` | 条目 allow 含 team 没有的令牌 | `member envelope for '{templateId}' allows '{token}' which teamEnvelope does not allow: the intersection is empty` | §2.7.2 |
| `_LEADER_ENVELOPE_INCONSISTENT` | Leader 选 `team_*` 但令牌不可用 | `leader selects '{tool}' but its operation token '{token}' is not in the leader's effective envelope` | §2.4 |
| `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE` | tool 指向不可变更工具 | `permissionMutationEnvelope rule for '{tool}' is not mutable (constraintMethod=none)` | §2.7.4 |
| `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH` | kind 与 constraintMethod 不匹配 | `rule for '{tool}' uses matcher kind '{kind}'; {method} tools require {legal}` | §2.7.5 |
| `_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS` | `matcher.cmd` 首词不在该成员编译出的 `process.programs` 内 | `envelope rule for '{tool}' names program '{program}', which is not in this member's compiled process.programs` | §2.7.5 |
| `_PERMISSION_ENVELOPE_DUPLICATE_RULE` | 同 `(tool, matcher)` 重复 | `duplicate envelope rule for '{tool}' with matcher {matcher}` | §2.7.5 |
| `_PERMISSION_ENVELOPE_EXCEEDS_HARD` | permission 规则不被 hard 覆盖或 maxEffect 更大 | `permissionMutationEnvelope rule for '{tool}' exceeds teamHardEnvelope` | §2.7.4 |

**E. policyStates / capabilityPolicy（S1/S3）**

| 码 | 触发 | 消息模板 | 槽位 |
| --- | --- | --- | --- |
| `_POLICY_STATE_DUPLICATE_ID` | id 重复或为 `default` | `policy state id '{id}' is duplicated or reserved` | §2.8 |
| `_POLICY_STATE_UNKNOWN_CELL` | cell 键越界 / `locked:false` / 多余字段 | `policy state '{id}' has an invalid cell '{cell}'` | §2.8 |
| `_POLICY_STATE_WIDENS` | cell `value` 不是 `{kind: deny}` | `policy state '{id}' widens '{domain}': states may only deny or lock` | §2.8 |
| `_POLICY_STATE_CELLS_FROM_RUNTIME` | 切换请求里带了 `cells`（S3=B：格子只认蓝图） | `policy state cells are blueprint-only: set request for '{id}' must carry the state id alone` | §2.8 |
| `_CAPABILITY_POLICY_UNKNOWN_DOMAIN` | 键不在 5 域 | `capabilityPolicy domain '{domain}' is not one of model\|tools\|permissions\|skills\|mcp` | §2.10 |
| `_CAPABILITY_POLICY_WIDENS` | 值不是 `deny` | `capabilityPolicy['{domain}']='{value}' would widen; v6 capabilityPolicy is deny-only` | §2.10 |

**F. 需求与审批路由（S1–S3）**

| 码 | 触发 | 消息模板 | 槽位 |
| --- | --- | --- | --- |
| `_REQUIREMENT_UNKNOWN_TYPE` | type 越界 | `requirement '{id}' has unknown type '{type}'` | §2.11 |
| `_REQUIREMENT_DUPLICATE_ID` | 同层 requirementId 重复 | `duplicate requirementId '{id}'` | §2.11 |
| `_REQUIREMENT_UNKNOWN_SUBJECT` | persona subject 非 `standard` | `persona requirement '{id}' may only require 'standard'` | §2.11 |
| `_REVIEW_ROUTING_OFFICER_NOT_MEMBER` | officer 命中 Leader 或不存在 | `officerTemplateId '{id}' must name a member template` | §2.12 |
| `_ROUTE_CONFLICTS_DENY` | 同一格既有 `authorization: deny` 又有 `route: leader` | `tool '{name}' for member '{id}' declares both authorization=deny and route=leader` | §2.12.1 |
| `_ROUTE_UNKNOWN_VALUE` | `route` 越界 | `members[{i}].tools['{name}'].route must be self or leader; got {v}` | §2.12.1 |
| `_ROUTE_TOOL_NOT_IN_REGISTRY` | `route` 写在未登记的工具上 | `members[{i}].tools['{name}'].route names a tool that is not in registry` | §2.12.1 |
| `_REVIEW_ROUTING_QUOTA_INSUFFICIENT` | Officer 无配额/容量不够 | `reviewRouting requires one Officer instance of '{templateId}' but quotas allow none` | §2.12 |

**G. 编译期（S4）**

| 码 | 触发 | 消息模板 | 槽位 |
| --- | --- | --- | --- |
| `REALM_DECLARATION_UNCONSUMED_TOOL` | 选中工具无人挂载 | `tool '{name}' is selected by '{member}' but no mount consumes it` | §2.15 |
| `PLAN_UNEXPRESSIBLE` | 声明无法表达成 plan（含 programs 断言） | `the declared policy cannot be expressed as an execution plan: {reason}` | §2.14 |
| `SANDBOX_PLATFORM_UNSUPPORTED` | 平台非 Linux | `v6 sandboxing is Linux-only; got {platform}` | §2.3 |
| `SANDBOX_BACKEND_UNAVAILABLE` | Linux 上没有任何 backend 满足能力要求 | `no sandbox backend satisfies {requirements} on {platform}; v6 refuses to degrade` | §2.3 |

**H. 运行期（S5）**

| 码 | 触发 | 消息模板 | 槽位 |
| --- | --- | --- | --- |
| `PERMISSION_ENVELOPE_EXPANSION_DENIED` | 扩张超出区间（**唯一**的区间外拒绝） | `expansion of '{tool}' at {scope} is outside permissionMutationEnvelope; remedy: new-blueprint-new-team` | §2.13 |
| `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` | 越过 `teamHardEnvelope` 或成员 `ioCeiling` | `requested effect exceeds {dimension}; no approval can widen a ceiling` | §2.13 |
| `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` | 下层事实未注入，无法判定 | `effect context unavailable: {missing}; UNKNOWN never masquerades as deny or allow` | §2.13 |
| `PERMISSION_OVERLAY_GENERATION_CONFLICT` | CAS 失败 | `overlay generation moved during the mutation; retry against generation {g}` | §2.13 |
| `POLICY_RUNTIME_REVISION_UNTRUSTED` | 运行期规则不可信（approvalId 缺失等） | `compiled runtime state is untrusted: {reason}; refusing to compile (no fallback to L0)` | §2.13 |
| `STALE_POLICY_REVISION` | a5sf 调用代际不符 | `policyRevision {got} is stale; the managed binding expects {want}` | §2.13 |
| `POLICY_ASK_REQUIRED` | 无声明但目标预知落在 ask 区 | `target is inside the ask zone; a permission declaration is required` | §2.5.3 |
| `ASK_SCOPE_NOT_ASKABLE` | 声明 scope 越出 ask 区 | `declared scope is not askable; outside: {locators}` | §2.5.3 |
| `PERMISSION_ASK_SCOPE_MISMATCH` | 真实目标越出声明 | `actual target {target} is outside the declared scope` | §2.5.3 |
| `POLICY_STATE_UNKNOWN` | 选中未声明状态 | `policy state '{id}' is not declared by the bound blueprint` | §2.8 |
| `QUOTA_TEAM_MAX_INSTANCES` / `QUOTA_TEAM_MAX_CONCURRENT` / `QUOTA_MEMBER_MAX_INSTANCES` / `QUOTA_MEMBER_MAX_CONCURRENT` | 创建/恢复超限 | `quota {kind}={n} exhausted (current={c}, +1 requested)` | §2.9 |

### 3.3 退役码（v6 不再产生，实现里要删）

| 码 / 位置 | 为什么退役 |
| --- | --- |
| `SCHEMA_VERSION_MISMATCH` | 只在 v5 解析器内；v6 非法版本统一 `_VERSION_UNSUPPORTED` |
| `officer-quota-team-max-instances` / `officer-quota-member-max-instances`（`root.ts` 运行期） | 前移到解析期 `_REVIEW_ROUTING_QUOTA_INSUFFICIENT` |
| `capabilities.*` 系列校验 | `capabilities` 整块退役，词汇迁到 `registry` |
| `duplicate-leader-exception`（v5 本地码）与 `_REVIEW_ROUTING_DUPLICATE_EXCEPTION` 本身 | `leaderExceptions[]` 整表按 S10 退役（改为每成员每工具的 `route`），没有任何输入能再触发这条码；重复变成同一格子里的普通字段重复（`_DUPLICATE_KEY`） |
| `product-assembly.ts:1322-1353` 的进程类窄 lane 拒绝 / `:559-570` `SUBPROCESS_UNCONFINED_REALM` | P2 逐工具进程面落地后该拒绝失去理由（前置见 `09` §2.3，顺序不可颠倒）；后者仅在**选项 A**（member ceiling 授权进程执行）下保留 PA4 的拒绝 |
| `EXPANSION_OUTSIDE_ENVELOPE` | `07` §4 已核定：producer 在 A4-PR7 §7.5 删除，码留在冻结 wire 词汇里；现行由 `PERMISSION_ENVELOPE_EXPANSION_DENIED` / `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` 承载 |
| v3→v4 `toolBindings` 合成路径（`migration-report.ts`） | 无旧版解析，就没有"替作者猜 lane"的场合 |

---

## 4. 完整可运行示例

### 4.1 YAML

场景：#855 原始诉求——同一成员内 `bash` 只碰 `scratch`、`grep` 只读 `src`；外加只读评审模板、实例级收窄、两类 ask、信封、policyState、配额与审批路由。

```yaml
schemaVersion: 6
blueprintId: exec-plane-demo
revision: 3
displayName: 执行面演示
description: 成员内 bash 只碰 scratch、grep 只读 src；reviewer 只读
metadata: {owner: platform-team, lane: execution-plane}

registry:
  tools:                                     # 恰好四字段
    - {name: read,  source: dsh-native, effect: read,   constraintMethod: fs}
    - {name: write, source: dsh-native, effect: write,  constraintMethod: fs}
    - {name: edit,  source: dsh-native, effect: write,  constraintMethod: fs}
    - {name: grep,  source: dsh-native, effect: read,   constraintMethod: subprocess}
    - {name: bash,  source: dsh-native, effect: write,  constraintMethod: pty}
    - {name: team_create_member, source: team, effect: no-persistent-effect, constraintMethod: none}
    - {name: team_send_message,  source: team, effect: no-persistent-effect, constraintMethod: none}
  skills: [{name: code-review}]
  mcps:   [{name: fs-server, source: remote-provider, effect: read}]

requirements:
  - {requirementId: req-bash, type: tool, subjects: [bash], complete: true}

teamTemplate:
  leader:
    templateId: leader
    persona: 协调者：拆分任务、汇总结果、只在必要时申请扩权
    modelPreference: deepseek/deepseek-v4.1
    contextPolicy: persistent
    ioCeiling:
      read:    {mode: restricted, allow: ['.'], ask: [], deny: []}
      write:   {mode: restricted, allow: ['.'], ask: [], deny: []}
      network: {mode: deny, default: deny}
    tools:
      read:                 {authorization: allow}
      write:                {authorization: allow}
      bash:                 {authorization: ask}
      team_create_member:   {authorization: allow}
      team_send_message:    {authorization: allow}
  members:
    - templateId: worker
      persona: 实现者，只改 scratch 与 src
      contextPolicy: fresh_per_delegation
      ioCeiling: {read: {mode: restricted, allow: ['.'], ask: [], deny: []},
                  write: {mode: restricted, allow: ['.'], ask: [], deny: []},
                  network: {mode: deny, default: deny}}
      tools:
        bash:                                # P-ask：起 shell 前问人
          authorization: ask
          io:
            read:    {mode: restricted, allow: ['./src', './scratch'], ask: [], deny: []}
            write:   {mode: restricted, allow: ['./scratch'], ask: ['./src'], deny: []}   # ask 区
            network: {mode: deny, default: deny}
        grep:
          authorization: allow
          io:
            read:    {mode: restricted, allow: ['./src'], ask: [], deny: []}
            write:   {mode: restricted, allow: [], ask: [], deny: []}
            network: {mode: deny, default: deny}
        read: {authorization: allow}         # 不写 io = lane 等于 ceiling
    - templateId: reviewer
      persona: 评审者，只读代码
      contextPolicy: persistent
      ioCeiling: {read: {mode: restricted, allow: ['.'], ask: [], deny: []},
                  write: {mode: restricted, allow: [], ask: [], deny: []},
                  network: {mode: deny, default: deny}}
      tools:
        read: {authorization: allow}
        grep: {authorization: allow}

members:
  - {memberId: w1, templateId: worker, displayName: 一号实现者}
  - memberId: r1
    templateId: reviewer
    displayName: 一号评审
    tools:                                   # 实例级只允许收窄
      bash:
        route: leader                        # 这个评审员的 bash 交给 Leader 代执行（§2.12.1）
      grep:
        io:
          read:    {mode: restricted, allow: ['./src/domain'], ask: [], deny: []}
          write:   {mode: restricted, allow: [], ask: [], deny: []}
          network: {mode: deny, default: deny}

teamEnvelope:
  allow: [assign-task, create-member, send-message, report-progress, request-control,
          resolve-control, archive-member, restore-member, dispose-member, bash]
  deny: []

memberEnvelopes:
  - templateId: worker
    envelope: {allow: [report-progress, request-control], deny: [create-member]}

teamHardEnvelope:
  rules:
    - {tool: write, matcher: {kind: subtree, path: ./},      maximumEffect: allow}
    - {tool: edit,  matcher: {kind: exact,   path: ./src},   maximumEffect: ask}
    - {tool: bash,  matcher: {kind: subtree, cmd: 'git'}, maximumEffect: ask}
    - {tool: bash,  matcher: {kind: fingerprint,
                              fingerprint: 'sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'},
       maximumEffect: allow}

permissionMutationEnvelope:
  rules:
    - {tool: write, matcher: {kind: subtree, path: ./scratch}, maximumEffect: allow}

policyStates:
  - id: locked-validation
    description: 交给评审时冻结写权限与工具域变更
    cells:
      permissions: {locked: true, value: {kind: deny}}
      tools:       {locked: true}

quotas:
  team:    {maxInstances: 6, maxConcurrent: 3}
  members: {maxInstances: 3, maxConcurrent: 2}

capabilityPolicy: {mcp: deny}

reviewRouting:
  enabled: true
  officerTemplateId: reviewer
  ordinaryToolApprovals:
    default: officer
  whenOfficerUnavailable: hold
```

### 4.2 编译结果推演

```text
E(w1, bash)  : C(w1) = ('.' RW)；laneVal 来自 L0(bash)
  read  : C=allow, lane=allow  → allow（./src + ./scratch，其余 deny）
  write : C=allow, lane=allow  → allow（./scratch）; C=allow, lane=ask → ask（./src：ask 优先于 allow）
  network: C=deny             → deny
E(w1, grep)  : read ./src 允许；write ∅；network deny
E(w1, read)  : lane 缺省 = C（laneSource = 'ceiling'）→ read '.' 全开
E(r1, grep)  : min(C(reviewer)=('./', ∅), L0=C, inst=./src/domain) = read ./src/domain；write ∅
```

`bash` 与 `grep` 的可见集**互不包含**——这是"同成员内不同工具互补 I/O"的表达能力，也是今天缺的那一维。`w1` 与 `r1` 同用 `reviewer` 模板却拿到不同 `grep` 范围，是实例级收窄在起作用。令牌面：`w1` 有效令牌 = `(team − deny) ∩ worker 条目 = {report-progress, request-control}`；Leader 无条目 = 不收窄，`bash` 令牌放行 `authorization: ask` 的 shell 闸门。

信封：`permissionMutationEnvelope` 允许运行期把 `write` 扩到 `./scratch` 子树内（被 hard 的 `write` 子树 `.` 覆盖）；`edit` 的 hard 上限是 `ask`，所以**任何**把 `edit` 抬到 `allow` 的尝试都会被 `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` 拒——这是"人类硬上限"在示例里的可见作用。

ask 区：`w1.bash.io.write.ask = ['./src']`，故写 `./src` 必须先声明（`POLICY_ASK_REQUIRED`）；声明 `./scratch` 则 `ASK_SCOPE_NOT_ASKABLE`（那是 allow 区）。`capabilityPolicy.mcp = deny` 与"`registry.mcps` 声明了 `fs-server` 但没人选中"是两层独立的事：前者域级否决，后者没被选中就不挂载——正好演示"词汇 ≠ 授权"。

### 4.3 示例自检表（冻结条件 F2）

| # | 检查项 | 结果 |
| --- | --- | --- |
| 1 | 顶层 18 键都在 §2.1 闭集内，7 个必填齐全（含 `registry`/`teamTemplate`/两份 authority 文档） | ✅ |
| 2 | 每个 `effect` × `constraintMethod` 在 §2.3 相容表内 | ✅（`pty`+`write`、`fs`+`read/write`、`subprocess`+`read`、`none`+`no-persistent-effect`） |
| 3 | `team_*` 全是 `no-persistent-effect`+`none` 且无人声明 `io`；成员 `tools`/`skills`/`mcps` 键都在 registry 内 | ✅ |
| 5 | 三个模板都有 `ioCeiling`；各工具 lane 不比 ceiling 宽 | ✅（ceiling 是 `.`） |
| 6 | 每个 lane 的 `mode` 与出现键符合 §2.5.2（`restricted` 四键齐；`network.deny` 带 `default: deny`） | ✅ |
| 7 | ask 未被同 lane deny 完全覆盖（`bash.write.ask=./src`，deny 为空） | ✅ |
| 8 | 实例 `r1.tools.grep` ⊆ 模板选择，lane ⊆ 模板 lane（`./src/domain` ⊆ `./src`） | ✅ |
| 9 | `memberEnvelopes` 令牌 ⊆ `teamEnvelope.allow`；模板 id 均可解析 | ✅ |
| 10 | `permissionMutationEnvelope` 每条被 `teamHardEnvelope` 覆盖、maxEffect 不更大 | ✅（`write` 子树 `./scratch` ⊂ `.`） |
| 11 | `tool` 均为 registry 名；matcher kind 匹配（`write`/`edit`→subtree/exact + `path`；`bash`→subtree + `cmd` / fingerprint） | ✅ |
| 12 | `policyStates` 只用 `locked` 与 `{kind: deny}`、无 `default` id；`capabilityPolicy` 键在 5 域内且值为 `deny` | ✅ |
| 14 | roster(2)+Leader(1)+Officer(1)=4 ≤ `team.maxInstances`(6)；`reviewer` ≤ `members.maxInstances`(3) | ✅ |
| 15 | `officerTemplateId` 命中成员模板（非 Leader）；`default: officer`；无 `leaderExceptions`（已退役）；`route: leader` 只出现在已登记的工具格上；无通配、无 `..`、无绝对路径越界 | ✅ |

> 示例**刻意不含** `process.programs`/`exec`（§2.14）、`allow` 形态的 capabilityPolicy/policyState（§2.8/§2.10）、信封里的 `any` matcher（S2）。不是"忘了写"，而是 v6 里不存在这些位置。

---

## 5. 编译与装配接线（按块）

| 语法块 | 解析产物 | 编译期消费者 | 运行期消费者 |
| --- | --- | --- | --- |
| 文档头 | `blueprintDigest` + 冻结快照 | 团队创建（快照绑定） | 审计事实 |
| `registry.tools` | 可信工具词汇（4 字段） | `product-assembly.ts`（**`constraintMethod`→挂载与 lane 合法性**；`effect`→执行器期望；`source` **只登记、无消费者**） | guard 注册名、requirement 探针 |
| `registry.skills`/`.mcps` | 提示词词汇 / 远端词汇 | 提示词装配器；MCP 挂载 | 无（MCP 范围由服务实现） |
| `teamTemplate.leader`/`.members[]` | `TemplatePolicy` + `MemberCeiling` + 逐工具 lane | `compileMemberPolicy`、`compileEffectiveIo` | guard pre-execute（`authorization`） |
| `members[]` | 初始 roster | `checkQuota`、创建流程 | 成员生命周期（`team_*`） |
| `teamEnvelope`/`memberEnvelopes` | 令牌集合 | 解析期交叉检查 | `admission/envelope.ts#callerEnvelope` |
| `teamHardEnvelope`/`permissionMutationEnvelope` | 区间规则 | 解析期覆盖检查；内核装载 | `governance/permission-mutation.ts` |
| `policyStates` | state 定义（含 cells） | `root.ts`（闭合集合） | `resolve.ts`（policyState 层） |
| `quotas` | 容量上界 | 解析期 roster/Officer 预检 | `checkQuota` |
| `capabilityPolicy` | 域级否决 | `capabilityValuesOf` | 无（创建期一次性） |
| `requirements` | 需求列表 | compatibility 探针 | 无（不产生策略） |
| `reviewRouting` | 路由策略 | 解析期配额/引用检查 | Officer 路由器、approval 流 |

改动清单：

| 位置 | 改动 |
| --- | --- |
| `packages/domain/blueprint/src/blueprint-v6.ts`（新） | 顶层闭集、全部 S1–S3 校验、版本戳、digest |
| `packages/domain/blueprint/src/index.ts` + `migration-report.ts` | 版本路由只认 6；**删除** v3→v4 合成路径 |
| `packages/domain/blueprint/src/schema.ts` | `capabilities` 退役；`memberIoCeilings`/`toolBindings` 闭集移入历史模块 |
| `packages/runtime/member-io-policy/src/compile.ts` | 右因子按 `(templateId, instanceId?, toolName)` 取；缺省 = ceiling；未选中 = 不可用；输出 `askCells` 与 `visibility` 分列 |
| `packages/runtime/team-services/src/product-assembly.ts` | 按成员过滤挂载；未消费选中项对账；**P2 删 `:1322-1353`**（前置 `09` §2.3 a–d） |
| `packages/runtime/team-services/src/terminal-pty.ts` | 头注释 "the ceiling IS the lane" 作废；lane 来自 `members[].tools.bash` |
| `packages/runtime/src/plugin/vnext/root.ts` | 删 Officer 运行期配额预检（前移解析期）；`capabilityValuesOf` 校验域闭集 |
| `docs/trial/*.yaml`、测试夹具 | 改写成 v6；v5 文件删除，不保留双份 |

`ioCeiling` 保留的理由：它是**授权来源**（上限），`tools.<name>.io` 是**收窄阀**。合并成一张表，"上限"就消失，任何工具声明都会变成该模板的完整授权——违反"只能收窄"，也让"新增工具默认无权限"退化成"新增工具默认继承上限"。

---

## 6. 成本与阶段映射

| 代价 | 说明 |
| --- | --- |
| 所有蓝图重写 | `docs/trial/*.yaml`、测试夹具、外部试用蓝图全部按 v6 重写 |
| 既有实例不可加载 | 解析失败；处置是**重建**，不是迁移 |
| 工具清单必须写全 / 两份信封必填 | 完整白名单，忘写就是没有（fail-closed，但作者觉得啰嗦）；简单蓝图也要写 `rules: []` |
| 面数量上限 | 面数 = 该成员 process 类工具数（`bash`/`pwsh` 有界），装配期断言 |
| MCP 是信任边界 | 选中即信任其服务；只能声明不能强制，必须进作者文档 |

阶段映射（P0–P6，对齐 `03`）：**P0** §2 全部闭集 + §3 全部 S1–S3、`registry`/`teamTemplate`、影子编译、`S-1-src` 勾选；**P1** `subprocess` 类消费逐工具 lane（grep/glob）；**P2** 逐工具进程面（前置 `09` §2.3 a–d，**顺序不可颠倒**）、删 `:1322-1353`、改写 ADM-134；**P3** FS/Web 消费同一 plan、web 面按成员 lane；**P4** 删 `TOOL_AXES`/`locatorOf`，执行器完全来自挂载；**P5** 默认打开并**删除 v1–v5 解析路径与合成逻辑**（断代在此完成）；**P6** §2.13 运行期逐工具收窄 + 接通 allow/ask 合并决策面（**S1 已裁 B**：三件事缺一不可）。

断代时机：v6 解析器 P0 就位（新夹具从第一天是 v6），旧解析路径到 **P5 才删**——中间两套并存只为让实施分支跑旧测试；合入 master 的最终状态只有 v6，P5 的门必须逐条核对"兼容分支是否真删"。

影子编译：P0 验收不是"新语法能跑"，而是新旧两份编译结果对同一批意图**一致或差异可解释**：差异必须归类为（a）v6 新增表达（逐工具 lane、实例收窄）、（b）现行实现的已知洞、（c）v6 收紧（死声明拒绝）。不允许"归类不了"的差异——那就是语义漂移。

**PoC S-1 判据（按 `09` 修正）**：

- **停止条件改写**：真正的技术不可能是"**必须在同一条 ctx 链的同一个 `terminals` slot 上挂两个 provider**"（cordis `reflect.ts:238-292` 会直接抛 `service "terminals" has been registered`）。兄弟 isolate 各挂一个 `terminals` **合法且已实测**（键 = `(serviceName, isolate label)`，11/11 一致）。旧措辞"一个 realm 挂两个 `terminals`"按字面会被误判为已触发，必须废弃。
- **门拆两条**：`S-1-src`（面可按 `(member, toolBinding)` 参数化 + 兄弟 isolate 可共存）——`09` 即证据，可勾；`S-1-kernel`（窄 lane 在内核层被真实执行/拒绝的四条断言）——**pending，需 boot 链**。
- **设计选项**：A（建议）= 只有当 Member ceiling 本身授权进程执行（`availableFaces.process === true`）时 binding realm 才允许自带 process face；B（放宽）会让 PA4 失败且需重新论证越权风险。
- **测试义务**：ADM-134 必须**同步改写**为"窄 lane 被接受、路由到该绑定自己的面、越界由内核拒绝"的正向测试；其余 BL-16/BL-17 行为测试应全绿。

---

## 7. 明确不做 / 已知限制

| 不做的事 | 理由 | 后果 |
| --- | --- | --- |
| 通配 / `any` / glob（含信封 matcher） | 会引入"谁更具体、怎么合并"的第二套语义（S2 已裁） | 只能逐条列 locator 或命令前缀；"放开整个工具"靠 `subtree ./`（fs 类）或 `subtree cmd`（进程类），不靠通配 |
| v1–v5 兼容 / 迁移工具 / 双解析 | 两套语义并存 = 第二次 `声明 ≠ 生效` | 旧实例必须重建 |
| 实例级令牌信封（只到模板）/ 作者级 `process.programs` | 不引入半成品语法；路径不可移植，程序名是 `constraintMethod` 的重复 | 同模板两实例要不同令牌只能拆模板；程序白名单权威在编译器 |
| `policyState` 放宽 / `capabilityPolicy: allow` | 运行期不检查 envelope，放宽会成为静默通道 | 只能收紧；放宽走人类覆盖 |
| MCP 范围强制 | 我们不为 MCP 中介范围 | 选中即信任；必须进作者文档 |
| Windows / macOS / 逐工具 `read_image`/`lsp` 特例 | 只承诺 Linux（Q6）；用统一 `constraintMethod` 覆盖，不设工具名白名单 | 编译期 `SANDBOX_PLATFORM_UNSUPPORTED`；工具名只能是 registry 条目，不能是解析器分支 |
| 运行期修改蓝图区间 / plan 归档 | 区间是文档级事实；plan 是派生物 | 区间外变更等于新 revision + 新团队；审计只记 digest |
| 把 `ask` 编译进 `visibility` | `02` §2.3 明令禁止 | ask 只用于授权判定 |

**尚未证明的两件事**（不写进语法承诺）：`S-1-kernel`（内核层逐 face 强制）pending；"运行期放宽对下一次调用生效"依赖接通 allow/ask 合并决策面（S1 已裁 B，`07` G1/G2 的实现在 P6 开关后）。语法只保证"区间可声明、ask 区可表达、死声明解析期拒绝"，不保证运行时缺口已补。

**已拆开的一件事**（S4 = B）：`governedAuthorityReference` 今天把 overlay `generation` 填进 `instanceGeneration`（`a5sf-governed-realm.mjs:126-146`），两个"第几次"共用一个数。本轮**拆开**：`instanceGeneration` = 成员实例创建次数，overlay `generation` 只管权限变更。代价是指纹材料变化 → 已持久化的版本号与缓存键失效一次，需一次性迁移 + 双读过渡（新字段缺失按旧语义解释并标 `legacy-generation-reuse`），见 `03` P6。

---

## 8. 裁决状态

S1–S13 全部落定（2026-12-08）：

| 项 | 结论 |
| --- | --- |
| S1 | **B 接通**：P6 把"读 `decisions` 三态 + 由 `E` 编译 plan + `R` 纳入 revision 材料"一起做，放开关后 |
| S2 | **不加 `any`**；进程类 matcher 放开为 `exact`/`subtree`/`fingerprint` |
| S3 | **B 蓝图闭合**：`policyStates[*].cells` 写进蓝图，切换只收状态名，格子只准 `locked`/`{kind: deny}` |
| S4 | **B 拆开两个计数**：`instanceGeneration`（实例创建次数）与 overlay `generation`（权限变更次数） |
| S5 | **A 新形态**：`permission_ask` 携带目标调用完整 payload，批准即执行，无令牌、不可重放 |
| S6 | 合成 = **按 `(tool, matcher)` 分层取胜**（历史已定，非本轮新决策） |
| S7 | **B 按意图改写** PoC S-1 停止条件（同一链上第二个 `terminals` 才失败） |
| S8 | 并发归上游逐工具分类；**我们不新增加锁** |
| S9 | `source` = 开放登记字段；装配与限制只看 `constraintMethod`（`none` = 宿主原路径、放弃管制） |
| S10 | `leaderExceptions[]` 退役 → `members[].tools.<name>.route: self\|leader` |
| S11 | 信封规则主语槽位保留，**改名 `operationClass` → `tool`**，删 7 值闭集常量 |
| S12 | `capabilityPolicy` = 5 域 + **deny only** |
| S13 | **A 合并**：`requirements` 只留一套结构化词汇 |

F3 满足：本文件与系统整理后的中心文档集可冻结。
