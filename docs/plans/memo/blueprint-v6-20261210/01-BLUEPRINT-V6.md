# 01 — 蓝图 v6 语法

> **日期**：2026-12-10 ｜ **状态**：设计提案，尚未生效 ｜ **权威**：本篇是提案正文，不是当前权威。生效条件、与现行设计的逐项保留/替换清单见 [`00-INDEX.md`](./00-INDEX.md) §1–§2。

> 本篇是蓝图语法的**唯一权威**：作者写的 YAML 里每个字段是什么、哪些值合法、写错报哪个码。其它中心文档只能引用这里的字段名，不得重新定义语法。落地位置是新文件（新建）`packages/domain/blueprint/src/blueprint-v6.ts`（v6 解析器：顶层闭集、全部解析期校验、版本戳与 digest）。

## 0. 这一篇管什么 / 不管什么

- **管**：顶层键与各槽位的形状、闭集取值、槽位之间的相容与收窄关系、解析期/编译期/运行期错误码。**不管**：调用在哪个进程与沙箱执行（`02`）、权限由哪一层取胜（`03`）、人审怎么弹（`04`）、先做哪一步（`05`）。
- **语法只保证"可声明"**：通过解析与编译只说明这份蓝图合法、可编译成执行计划，不说明运行期每一条都已接通。反过来，凡本篇写明"不能声明"的东西，任何实现都不得靠约定悄悄接受。
- **两轴定律**贯穿全篇：一条调用的有效范围 ⊆ 成员上界 ∩ 该工具格子的范围，任何时刻不例外（`constraintMethod: none` 的格子没有可约束的面，不参与，见 §3）。

## 1. 版本与断代

`schemaVersion`（蓝图版本号，唯一决定用哪套语法解析的整数）只能是 `6`。

| 情形 | 解析期结果 |
| --- | --- |
| `schemaVersion: 6` | 按 v6 解析 |
| 任意其它取值（`"6"` 字符串、`1`–`5`、缺省） | `_VERSION_UNSUPPORTED`（版本号不是 6）：`blueprint grammar v6 accepts only schemaVersion 6; got {v}. Rewrite in v6 — there is no migration path.` |

断代是硬边界：**不迁移**（没有 v1–v5 → v6 转换器）；**不双解析**（同进程只有 v6 一条解析路径，不存在把旧绑定拼成新形状的合成路径——`migration-report.ts` 不参与解析）；**旧团队重建**（团队创建时绑定 `(blueprintId, blueprintDigest)` 快照，快照不是 v6 就无法加载，按 v6 重写蓝图并重建团队）。该边界的目标态是 v6 唯一解析路径；旧版解析器与合成路径的退场时点以 `05` 的阶段表为准，退场前它们存在但不是 v6 的读入路径。

`blueprintDigest`（蓝图内容指纹）= `sha256(canonicalJSON(文档 − {displayName, description, metadata}))`；`revision` 在材料里，改任何语义字段都必须递增 `revision`。运行期在信封区间内的调整不改文档，也不改 digest / `revision`（§6）。

## 2. 骨架

| 键 | 必填 | 缺省 | 消费者 | 相关错误码 |
| --- | --- | --- | --- | --- |
| `schemaVersion` | 是 | — | 版本路由 | `_VERSION_UNSUPPORTED` / `_FIELD_TYPE_INVALID` |
| `blueprintId` | 是 | — | 快照绑定、审计 | `_FIELD_TYPE_INVALID` |
| `revision` | 是 | — | 作者修订身份、进 digest | `_FIELD_TYPE_INVALID` |
| `displayName` | 否 | — | UI | `_FIELD_TYPE_INVALID` |
| `description` | 否 | — | UI、审计 | `_FIELD_TYPE_INVALID` |
| `metadata` | 否 | `{}` | 部署侧标注（非语义、不进 digest，解析器不读） | `_METADATA_KEY_INVALID` |
| `registry` | **是** | — | 装配挂载、lane 校验 | `_FIELD_MISSING` |
| `teamTemplate` | **是** | — | 编译、admission、resolver | `_FIELD_MISSING` |
| `members` | 否 | `[]` | 创建期 roster、配额预检 | `_UNKNOWN_TEMPLATE_REF` / `_ROSTER_EXCEEDS_QUOTA` |
| `requirements` | 否 | `[]` | 兼容性探针 | `_REQUIREMENT_UNKNOWN_TYPE` |
| `teamEnvelope` | 否 | 无（= 空集，fail-closed） | `admission/envelope.ts` | `_ENVELOPE_UNKNOWN_OPERATION` |
| `teamHardEnvelope` | **是** | — | 变更的硬上界 | `_FIELD_MISSING` |
| `permissionMutationEnvelope` | **是** | — | Leader 运行期可扩张区间 | `_FIELD_MISSING` |
| `memberEnvelopes` | 否 | `[]` | `admission/envelope.ts` | `_UNKNOWN_TEMPLATE_REF` / `_ENVELOPE_DEAD_TOKEN` |
| `policyStates` | 否 | `[]`（另有隐式 `default`） | `packages/domain/policy/src/resolve.ts`、`packages/runtime/src/plugin/vnext/root.ts` | `_POLICY_STATE_DUPLICATE_ID` |
| `quotas` | 否 | 无（= 不限） | 解析期预检、`activation/checks.ts#checkQuota`（建队 / 并发准入） | `_QUOTA_INVALID` / `_ROSTER_EXCEEDS_QUOTA` / `QUOTA_*` |
| `capabilityPolicy` | 否 | 无 | `capabilityValuesOf` | `_CAPABILITY_POLICY_WIDENS` |
| `reviewRouting` | 否 | 无（= 路由关闭） | Officer 路由器、审批流 | `_REVIEW_ROUTING_QUOTA_INSUFFICIENT` |

类型与长度：`blueprintId` 为 `^[a-z][a-z0-9._-]{0,127}$`；`revision` 正整数；`displayName` ≤ 128；`description` ≤ 4096；`metadata` 是 `Record<string,string>`，键 `^[a-zA-Z][a-zA-Z0-9._-]{0,63}$`、值 ≤ 256 字符。不符 → `_FIELD_TYPE_INVALID`（字段类型/长度/格式/闭集取值不符）。

**两份 authority 文档必填**：没有它们就没有区间。空区间写 `rules: []`（显式声明空）；`teamHardEnvelope` / `permissionMutationEnvelope` 整块不写 = `_FIELD_MISSING`，而可选信封整块不写 = 空集（fail-closed），不是"全允许"。最小合法蓝图（七个必填键 + 两个空区间；上界为空即什么都不能碰）：

```yaml
schemaVersion: 6
blueprintId: minimal-demo
revision: 1
registry: {tools: [], skills: [], mcps: []}
teamTemplate:
  leader:
    templateId: leader
    persona: 协调者
    ioCeiling: {read: {mode: restricted, allow: [], ask: [], deny: []}, write: {mode: restricted, allow: [], ask: [], deny: []}, network: {mode: deny, default: deny}}
    tools: {}
teamHardEnvelope: {rules: []}
permissionMutationEnvelope: {rules: []}
```

## 3. `registry`：可信词汇

`registry`（登记表）回答"本团队允许使用哪些工具、技能、MCP"，**只有词汇，没有范围**：选中某个名字是授权，登记某个名字不是。三个小节都写出来，不用某类就写 `[]`；同小节 `name` 重复 → `_DUPLICATE_REGISTRY_NAME`（同小节名字重复），条目多一个字段 → `_UNKNOWN_FIELD`（闭集外字段）。`tools[]` 每项恰好四字段，`skills[]` 每项只有 `name`，`mcps[]` 每项是 `{name, source, effect}`。`registry.tools[]` 的四个字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `name` | `^[a-z][a-z0-9._-]{0,127}$`，本节唯一 | 工具调用名。必须**精确匹配真实调用名**，同时是成员 `tools:` 的键 |
| `source` | 开放字符串 1–64 字符，建议小写 slug（`dsh-native`/`team`/`third-party-x`） | **只登记**，不参与装配、不参与校验 |
| `effect` | `read` \| `write` \| `network` \| `no-persistent-effect` | 效应类别：装配期执行器期望、需求探针、审计 |
| `constraintMethod` | `fs` \| `subprocess` \| `pty` \| `none` | 装配可行性的**校验依据**：决定允许的 matcher 种类与可强制的轴；执行器类别来自挂载描述 |

**`source` 是开放字符串**：它回答"这个工具是哪来的"，是一句说明，不是分类器——只用于审计、作者可读性与排查问题；解析器不据此选装配方式、不做闭集校验、不联动错误码。代价要接受：写错 `source` **不会报错**（没有消费者读它），也别指望它承载治理含义；空串或超长才是 `_FIELD_TYPE_INVALID`（字段格式不符）。

**`effect` 闭集**：`read`（读文件或远端数据）、`write`（写文件、执行命令，shell 类归此）、`network`（出网）、`no-persistent-effect`（不产生持久足迹：`team_*` 治理操作、技能类）。越界 → `_UNKNOWN_EFFECT`（效应取值不在四值内）：`registry.tools[{i}].effect must be one of read\|write\|network\|no-persistent-effect; got {v}`。**`constraintMethod`（约束方式）：这个工具怎么被限制。**

| 取值 | 装配方式 | 可强制的 lane 轴 | 相容 `effect` |
| --- | --- | --- | --- |
| `fs` | 进程内替换文件系统与网络提供者（换 `ctx.fs`，网络调用经中介层） | `read`/`write`；`network` 的 `deny` 与 `allow`（`allow` 时逐 host 拦） | `read`/`write`/`network` |
| `subprocess` | 一次性受限子进程，限制由内核施加 | `read`/`write`；`network` 只能整段 `deny` | `read`/`write`/`network` |
| `pty` | 持久受限终端，终端只有一个所有者 | `read`/`write`；`network` 只能整段 `deny` | **只能是 `write`**（"只读 shell"不成立） |
| `none` | **两种落点，由挂载描述决定**：`in-process`（centre 自己实现的工具，如 `team_*`、`permission_ask`）或宿主原路径直接调用（装置不接管、不加限） | **不能**（只登记） | 任意（含 `no-persistent-effect`） |

越界 → `_UNKNOWN_CONSTRAINT_METHOD`（约束方式取值不在四值内）：`registry.tools[{i}].constraintMethod must be one of fs\|subprocess\|pty\|none; got {v}`。**`none` 是逃生舱，四条后果必须一起读**：① 落点由挂载描述决定：`in-process` 工具走 centre 自己的执行路径、没有 IO 轴；宿主原路径的直接调用不进沙箱、不产生 IO 事实，事实只记"调用发生 + 未受管"（`governed: false`）；② 不受 lane 约束，因此**不能**出现在 `io`、ask 区或信封规则里——格子写 `io` → `_UNENFORCEABLE_LANE`（该机制无法强制的 lane），信封规则指向它 → `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE`（不可变更类目）；③ 仍受三条装配前判定约束：`capabilityPolicy` 域级否决、成员 `authorization: deny`、格子 `route: leader`（§5）；④ 给 `bash` 填 `none` 等于放弃对 shell 的全部管制，语法允许、后果自负。**相容性**：`pty` ⇒ `effect` 必须是 `write`；`no-persistent-effect` ⇒ `constraintMethod` 必须是 `none`（反向不成立）；其余不相容对 → `_CONSTRAINT_EFFECT_MISMATCH`（效应与约束方式不相容）：`tool '{name}' declares effect '{effect}' with constraintMethod '{method}': no such pair is enforceable`。**网络轴按执行器写死**：`fs` 类由我们中介文件系统与网络调用，`network: deny` 与 `network: {mode: allow, hosts: [...]}` 都可强制（在 provider 中介层逐 host 拦）；`subprocess` / `pty` 类只允许 `deny`，写 `allow`（无论带不带 `hosts`）一律 `_UNENFORCEABLE_LANE`（理由：子进程自己能开 socket，我们只能整段封网）；`none` 类不参与网络轴。**`fs` + `effect: network` 是合法组合，不触发 `_CONSTRAINT_EFFECT_MISMATCH`**：提供者替换层能强制 `deny` 与 `allow + hosts` 白名单；`subprocess`/`pty` + `network` 只在 `deny` 下合法，写 `allow` 才是机制承诺之外的 `_UNENFORCEABLE_LANE`。**`skills[]`** 只有 `name`（同一命名式）。技能是提示词资源，**不产生 IO**，没有范围可声明；成员选定处写范围字段 → `_UNKNOWN_FIELD`。**`mcps[]`** 有 `name`/`source`/`effect`，**没有 `constraintMethod`**：我们不为 MCP 提供机制级约束；条目写 `constraintMethod` 或选中处写 `io` → `_MCP_SCOPE_UNSUPPORTED`（MCP 范围由服务端实现，不由我们中介）：`mcp '{name}' declares '{field}'; MCP scope is implemented by the server and not mediated by us`。**选中 MCP = 显式信任该服务**：格子只允许 `{authorization}`，`io` 必须缺省，计划记 `laneSource: 'trusted-server'`。

## 4. `teamTemplate`：模板

`teamTemplate.leader`（一个 Leader 模板）与 `teamTemplate.members[]`（N 个成员模板）字段同构；差别只在 Leader 额外承担令牌一致性检查（`_LEADER_ENVELOPE_INCONSISTENT`），成员模板可被 `members[]`、`memberEnvelopes[]`、`reviewRouting` 引用。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `templateId` | `^[a-z][a-z0-9-]{0,63}$` | 是 | 与成员模板同一命名空间；重复（含与 Leader 重复）→ `_DUPLICATE_TEMPLATE_ID` |
| `displayName` | 串 ≤ 128 | 否 | 展示名 |
| `persona` | 串 ≤ 4096 | **是** | 角色提示词；空 persona 会静默产出无角色 agent |
| `modelPreference` | 串 ≤ 128，合法模型 token | 否 | 唯一解析器 `parseModelPreferenceToken`（模型偏好串解析函数）；参与 digest |
| `contextPolicy` | 串 ≤ 64 | 否 | **实例创建时冻结**，不属于任何档位可改域 |
| `ioCeiling` | `io` 记录（§5） | **是** | 该模板成员的能力上界；缺 → `_MEMBER_WITHOUT_CEILING` |
| `tools` | 映射<registry 工具名, {authorization, route?, io?}> | **是**（可 `{}`） | 完整白名单，见 §5 |
| `skills` | 名字数组 | 否 | 选定子集，键必须在 `registry.skills[]` 内 |
| `mcps` | 映射<registry 名字, {authorization}> | 否 | `io` 禁止（§3） |
| `requirements` | 需求数组（§9） | 否 | 模板级探针 |

任何层的 `tools`/`skills`/`mcps` 键不在 registry 对应小节 → `_UNKNOWN_REGISTRY_REF`（引用了未登记的名字）：`{path} references '{name}' which is not declared in registry.{section}`。**完整白名单规则（fail-closed，最容易错的一条）**：成员工具清单就是它**恰好**能用的工具集合，宿主默认工具集被裁到"恰好这些名字"。**没写某个工具 = 该工具对这个成员不可用**——不是继承默认，也不是"团队里别人有我就有"。没有 deny 黑名单表：想禁用就是不选，代价是作者必须写全。运行期 `team_create_member` 新建实例的工具集也只能是所属模板清单的子集。

**`ioCeiling` 与格子 `io` 是两种东西**：前者是**授权来源**（上限），后者是**收窄阀**；合并成一张表上界就消失，任何工具声明都会变成该模板的完整授权。上界不可省略、不由编译器补"无上限"：缺 = `_MEMBER_WITHOUT_CEILING`（模板没有上界）。**`members[]`（实例清单）** 是创建期物化的初始 roster（开箱就有谁），不是"允许出现的成员集合"，按声明顺序创建；运行期仍可在配额内新建实例。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | `^[a-z][a-z0-9-]{0,63}$`，清单内唯一 | 是 | 作者侧稳定 id（即 `MemberInstance.id`）；重复 → `_DUPLICATE_MEMBER_ID` |
| `templateId` | 串 | 是 | 必须命中 `teamTemplate.members[].templateId`，否则 `_UNKNOWN_TEMPLATE_REF` |
| `displayName` | 串 ≤ 128 | 否 | 展示名 |
| `ioCeiling` | `io` 记录 | 否 | 实例级上界收窄，必须 ⊆ 模板 `ioCeiling` |
| `tools` | 映射 | 否 | 键 ⊆ 模板已选；`authorization` 只能更严；`io` 只能更窄；可声明 `route` |

实例级只允许**收窄**，宽出来的部分永不生效、解析期直接拒绝：`_MEMBER_INSTANCE_TOOL_NOT_IN_TEMPLATE`（实例选了模板未选的工具）、`_MEMBER_INSTANCE_AUTHORIZATION_WIDENS`（实例放宽 authorization）、`_LANE_EXCEEDS_CEILING`（lane 比上界宽）、`_LANE_RESOURCE_ESCAPE`（locator 越出 realm）。静态有效值编译期一次算清：`C_inst = min(template.ioCeiling, inst.ioCeiling?)`，`L0_inst = min(template.tools[t].io ?? C_inst, inst.tools[t].io?)`。**已知限制**：`memberEnvelopes` 按 `templateId` 索引，语法不表达实例级令牌信封；同模板两实例要不同令牌只能拆成两个模板。

## 5. 工具格子

工具格子 = `teamTemplate.{leader,members[]}.tools.<name>` 或实例级 `members[].tools.<name>` 的一格；三件事：`authorization`（允许/询问/禁止）、`io`（读写范围）、`route`（谁来执行）。

**`authorization` 闭集三值**：`allow`（直接执行）、`ask`（**进程级 ask**：执行前 harness 拦截，人批一次、执行一次）、`deny`（不可调用；等价于不选，但保留在清单里以便实例收窄与审计）。判定点都在 guard pre-execute（调用进入执行前的拦截点）。必填；越界 → `_FIELD_TYPE_INVALID`（闭集取值不符，消息列出合法集合）。**未选中的工具一律拒绝**：成员调用一个不在其 `tools` 键里的工具 → `TOOL_NOT_SELECTED`（工具未选中，fail-closed），在任何执行器之前就拒绝，不进计划编译。映射键天然唯一，"一个成员对一个工具只有一条声明"由语法保证。**`io` 三段式**：每条 lane 由 `mode` 决定**必须出现哪些键**；多一个键就拒绝（`_UNKNOWN_FIELD`），不做默认填充。

| lane | `mode` | 必须出现的键 |
| --- | --- | --- |
| `read`/`write` | `all` | `mode`、`deny`（可为 `[]`） |
| `read`/`write` | `restricted` | `mode`、`allow`、`ask`、`deny`（三者都写，`[]` 是显式空集） |
| `network` | `allow` | `mode` |
| `network` | `restricted` | `mode`、`allow`、`ask`、`deny`、`default ∈ {ask, deny}` |
| `network` | `deny` | `mode`、`default: deny` |

`mode` 或 `default` 越界 → `_FIELD_TYPE_INVALID`。**单条 lane 判定次序（冻结法则）**：`deny > ask > allow`——被 deny 覆盖 → deny；否则被 ask 覆盖 → **ask**；否则被 allow 覆盖 → allow；都不覆盖 → 按 `mode`（`all`→allow，`restricted`→deny，`network` 按 `default`）。ask **优先于** allow，所以"整段 allow、其中一片要问"写得出来。**locator 规则（零归一化，不另造语言）**：文件类为具体路径——workspace 相对（`./src`）、`~/` 开头（家目录）或绝对路径；种类推断与 `packages/domain/vnext-field-mapping/src/v4-authoring-map.ts#inferKind`（路径种类推断函数）一致：`~/`→realm-home，`/…`→absolute，其余→workspace。网络类为**精确 hostname**。禁止 `*`/`**`/glob（`_WILDCARD_FORBIDDEN`），禁止 `..` 逃逸或越出 realm（`_LANE_RESOURCE_ESCAPE`）。lane 之间不共享、不继承、不并集。**不写 `io` 的格子**：lane 等于该成员的 `ioCeiling`（即 `C_inst`）——不是"无限制"，也不是"继承团队级"；编译产物记 `laneSource: 'ceiling'`。**ask 区**：`io.<lane>.ask`（`network` 还可 `default: ask`）声明的是**权限 ask**——模型经声明载体申报 scope，scope 必须落在生效策略的 ask 区（`askCells(E)`，编译期算出的"哪些坐标必须先问"集合）。越出 → `ASK_SCOPE_NOT_ASKABLE`（申报范围不可问）；目标本就在 ask 区却没申报 → `POLICY_ASK_REQUIRED`（ask 区要求申报）；实际目标越出已申报 scope → `PERMISSION_ASK_SCOPE_MISMATCH`（实际目标越界）。被同一 lane 的 deny **完全覆盖**的 ask 条目解析期即拒绝 → `_ASK_SHADOWED`（ask 被 deny 完全遮蔽）：`ask locator '{locator}' at '{path}' is fully shadowed by deny; the ask zone is empty there`；部分重叠合法。**已获批准的提问范围只并入当次内嵌调用的调用级计划**：不落库、不进编译缓存、不进 `stateDigest`、不改 `planDigest`，调用结束随事实一起归档。

**坐标种类 `kind`**（只出现在信封规则的 `matcher` 里；`io` lane 的路径/hostname 条目不带 `kind`）：

| `kind` | 定位字段 | 语义 |
| --- | --- | --- |
| `exact` | `path` 或 `cmd` | 文件类 = 一个具体文件；进程类 = 全串相等的那条命令 |
| `subtree` | `path` 或 `cmd` | 文件类 = 一个目录树；进程类 = **词边界前缀**下的所有命令 |
| `fingerprint` | `fingerprint` | 规范化后的整条调用，形如 `sha256:` + 64 位十六进制 |

**进程类 `cmd` 的 argv 边界匹配**：按空白分词成词序列；`subtree` 匹配"argv 前 k 个词与 `cmd` 的 k 个词逐词相等"（`git` 覆盖 `git …`，`git commit` 覆盖 `git commit …`，但**不**覆盖 `gitk`）；`exact` 要求整串相等。首词必须在该成员编译出的程序清单里（§11），或 `cmd` 含 shell 元字符（`;`、`|`、`&`、`$(`、反引号、重定向符）→ `_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS`（命令首词不在编译出的程序清单内）。`fingerprint` 由服务端对调用规范化后计算，**客户端不得自供**。`kind` 与该工具 `constraintMethod` 不匹配 → `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH`（matcher 种类与工具类目不符）：`rule for '{tool}' uses matcher kind '{kind}'; {method} tools require {legal}`。合法组合：`fs` → `exact`/`subtree`（用 `path`）；`subprocess`/`pty` → 三 kind（用 `cmd`/`cmd`/`fingerprint`）；`none` → 不允许任何 kind。**`route` 闭集两值**：`self`（缺省，可省略）= 成员在自己的执行面上执行；`leader` = **这个成员的这次工具调用不自己执行，直接交给 Leader 处理**（提权式路由）。越界 → `_ROUTE_UNKNOWN_VALUE`（route 取值不在两值内）；写在未登记工具上 → `_ROUTE_TOOL_NOT_IN_REGISTRY`（route 指向未登记工具）；同格既 `authorization: deny` 又 `route: leader` → `_ROUTE_CONFLICTS_DENY`（与 deny 冲突）：`tool '{name}' for member '{id}' declares both authorization=deny and route=leader`。`route` 可写模板格子（对该模板所有实例生效）或实例格子（只覆盖该实例这一格）。

**判定顺序（先到先走）**：`authorization: deny` → 直接拒；`route: leader` → **截走**，不进成员执行器；否则 `authorization: ask` → 计划编译 → 执行。**`route: leader` 的同步转交规范**：① 拦截点在 guard pre-execute，早于 ask、早于计划编译（"谁来执行"没定，编译谁的计划无从谈起）；② 被截走的调用**转给 Leader 在同一轮内同步执行**——用 Leader 自己的有效计划编译、走同一条派发路径，结果逐字回给发起成员；**不新建工具、不新建队列、不落盘待领**；③ Leader 侧判定同样走 `deny → route（Leader 自己的格子）→ ask → 编译 → 执行`，成员的 payload 只作为这次调用的参数，成员的 lane 不参与；④ 事实必须记 `executedBy: leader`、`onBehalfOf: <team>/<member>#<instance>`、`payloadDigest`；⑤ Leader 拒绝或计划不可表达时，成员侧收到与本地被拒相同的错误形状；路由只能写在蓝图里、运行期不可改。

**`ioCeiling` 与格子 `io`：只能更小**。逐点比较（路径坐标与 hostname 逐个比），宽出来的部分永不生效，解析期拒绝 → `_LANE_EXCEEDS_CEILING`（lane 比上界宽）：`lane '{lane}' at '{path}' is wider than its ceiling at '{locator}': the wider part can never take effect`。实例 `ioCeiling` ⊆ 模板 `ioCeiling` 同一码。`constraintMethod: none` 的格子不参与——写 `io` 报 `_UNENFORCEABLE_LANE`；`no-persistent-effect` 工具即便机制允许也不能写 `io`，否则 `_TOOL_LANE_NOT_APPLICABLE`（该工具没有持久足迹，声明 io 没有消费者）：`tool '{name}' has no persisted footprint; declaring io is a claim with no consumer`。运行期 provider 看到的真实目标越出计划 `visibility` → `PROVIDER_TARGET_DENIED`（零执行，不隐式放宽到格子）。

## 6. 信封四件套

四份文档、四种语义，**运行期都不变**；运行期变的只有权限 overlay（生效策略里叠加的运行期规则层）。这里的"信封"专指**范围上限**：变更只在范围内成立，超出即拒。

| 文档 | 管什么 | 运行期可变 | 怎么用 | 谁胜出 |
| --- | --- | --- | --- | --- |
| `teamEnvelope` | 治理**操作令牌**上界（9 个 `team_*` 操作 + `bash`/`pwsh`） | 否 | 与模板条目取交、减 deny | 交集（缺省 = 空集） |
| `memberEnvelopes` | 按 `templateId` 收窄上述令牌 | 否 | `team ∩ entry − deny` | 交集（只收窄） |
| `teamHardEnvelope` | **人类硬上限**：逐规则效应上界 | 否（只能新蓝图修订） | 与 Leader 区间分别求值、从不合并 | 硬上限：越界即拒 |
| `permissionMutationEnvelope` | **Leader 运行期可扩张区间**（不是变更清单） | 区间不变、区间内取值可变 | 扩张必须被完整覆盖且 `maximumEffect ≥` | 区间 |

三条边界：① 令牌信封与 IO 范围**正交**——`teamEnvelope` 里的 `bash` 令牌不授予任何路径权限，只决定"Leader 的 allow-lane shell 规则能否过 pre-execute 双闸门（令牌信封 + 路径 lane 两道校验）"；路径权限来自 lane。② 硬信封是人类的、变更信封是 Leader 的：前者运行期任何人不可放宽（包括 Human Admin——那需要新蓝图修订 → 新团队），后者只约束扩张、不约束收紧。③ 两份规则信封形状相同、语义不同，相同只为让内核复用同一套覆盖判定。**令牌面**（`teamEnvelope` / `memberEnvelopes`）：令牌闭集 = 9 个治理操作（`assign-task`、`create-member`、`send-message`、`report-progress`、`request-control`、`resolve-control`、`archive-member`、`restore-member`、`dispose-member`，定义在 `packages/runtime/admission/envelope.ts:150-160` 的 `ALL_MUTATION_OPS`）+ `bash`/`pwsh`（同文件 `:182` 的 `ENVELOPE_EXEC_OPS`），共 11 个。越界 → `_ENVELOPE_UNKNOWN_OPERATION`（令牌不在闭集）：`envelope token '{token}' at '{path}' is not in the closed operation vocabulary`。

- 缺省 `teamEnvelope` = **空集**（fail-closed），不是"全允许"；组合每次判定重算、无缓存：`effectiveTokens(leader) = (team.allow − team.deny) ∩ (leaderEntry ? entry.allow − entry.deny : ALL)`，成员一律 `(team.allow − team.deny) ∩ (entry.allow − entry.deny)`。**死声明拒绝**：`memberEnvelopes[].allow` 含 `teamEnvelope.allow` 没有的令牌，交集后永不生效 → `_ENVELOPE_DEAD_TOKEN`（死令牌）：`member envelope for '{templateId}' allows '{token}' which teamEnvelope does not allow: the intersection is empty`。`memberEnvelopes[].templateId` 必须解析到本文档内模板（Leader 模板也可），否则 `_UNKNOWN_TEMPLATE_REF`；同模板只出现一次，否则 `_DUPLICATE_TEMPLATE_ID`。Leader 的 `tools` 含 `team_*` 时对应令牌必须在其有效信封里，否则是"声明了但永远授权不了"的死声明 → `_LEADER_ENVELOPE_INCONSISTENT`（Leader 令牌不一致）：`leader selects '{tool}' but its operation token '{token}' is not in the leader's effective envelope`。运行期调用所需令牌不在有效集合 → `ENVELOPE_OUT_OF_BOUNDS`（零执行）；改权限的 actor 只能是 Leader 或人类操作者，成员 actor 尝试改权限 → `UNAUTHORIZED_ACTOR`（零写入）。

**规则形状**（`teamHardEnvelope` / `permissionMutationEnvelope`）：

```yaml
teamHardEnvelope:
  rules:
    - {tool: write, matcher: {kind: subtree, path: ./},   maximumEffect: allow}
    - {tool: bash,  matcher: {kind: subtree, cmd: 'git'}, maximumEffect: ask}
```

| 字段 | 闭集 / 类型 | 说明 |
| --- | --- | --- |
| `tool` | registry 工具名 | 约束哪个工具；未登记 → `_UNKNOWN_REGISTRY_REF` |
| `matcher.kind` | `exact` \| `subtree` \| `fingerprint` | 由该工具 `constraintMethod` 决定合法种类（§5） |
| `matcher.path` | 文件 locator（`fs` 类，仅 `exact`/`subtree`） | 禁通配（`_WILDCARD_FORBIDDEN`）、禁越界（`_LANE_RESOURCE_ESCAPE`） |
| `matcher.cmd` | 命令词序列（进程类，仅 `exact`/`subtree`） | 词边界前缀（§5）；首词须在程序清单内，否则 `_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS` |
| `matcher.fingerprint` | `sha256:`+64 hex（仅 `fingerprint`） | 服务端规范化后的完整调用指纹 |
| `maximumEffect` | `allow` \| `ask` \| `deny` | 区间内允许上升到的最强效应；越界 → `_FIELD_TYPE_INVALID` |

语义一句话：**任何效应上升（deny/ask→allow）都必须被某条 `tool` 相同、matcher 完全覆盖该坐标、且 `maximumEffect ≥` 上升后效应的规则接纳；否则拒绝。收紧不需要任何规则。**`permissionMutationEnvelope` 形状相同，但**不是变更清单**：`rules` 声明"运行期可以把权限改到哪个范围"，不描述任何具体变更，也不会因"没被用到"而失效；区间内实际取值属于运行期状态，**不写回蓝图**。两条不变量：**`permissionMutationEnvelope ⊆ teamHardEnvelope`**——每条 permission 规则须被某条 hard 规则完全覆盖且 `maximumEffect` 不更大，否则 `_PERMISSION_ENVELOPE_EXCEEDS_HARD`（变更区间超出硬上界）：`permissionMutationEnvelope rule for '{tool}' exceeds teamHardEnvelope`；**不可变更工具不得出现**——`constraintMethod: none` 的工具没有可变更位置 → `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE`（不可变更类目）：`permissionMutationEnvelope rule for '{tool}' is not mutable (constraintMethod=none)`。同 `(tool, matcher)` 重复 → `_PERMISSION_ENVELOPE_DUPLICATE_RULE`（信封规则重复）。**`rules: []` 与整块不写不同**：`[]` 是显式声明"区间为空"（任何放宽都不被接纳，任何收紧都合法）；整块不写 = `_FIELD_MISSING`；可选信封整块不写 = 空集（fail-closed）。把 `[]` 误读成"没有硬上界"就会直接扩权。两份 authority 文档在运行期**分别求值、从不合并**。信封里不出现的两样东西：**通配**（`any`/`*`/`**`/glob 一律 `_WILDCARD_FORBIDDEN`；一个通配会立刻制造"哪条更具体、冲突怎么合并"的第二套语义；要放开整个工具，文件类写 `subtree ./`、进程类写短命令前缀）与 **`constraintMethod: none` 的工具**。**区间内与区间外**：区间内的调整立即生效、不产生新 `revision`、不产生新计划文件、不产生新团队或新会话，写入耐久 overlay（只追加的权限变更快照，`generation+1`）；区间外的扩张必须停下并报 `PERMISSION_ENVELOPE_EXPANSION_DENIED`（扩张超出变更区间），`details.remedy = 'new-blueprint-new-team'`、零写入，唯一路径是改蓝图（新 `revision`）→ 新 digest → 新团队。越过硬信封或成员 `ioCeiling` → `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT`（请求效应越过某层上界，`details.dimension` 指明哪层）；下层事实不可判 → `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE`（效应上下文缺失；UNKNOWN 不冒充 deny 也不冒充 allow）；并发写冲突 → `PERMISSION_OVERLAY_GENERATION_CONFLICT`（overlay 代际 CAS 失败）；运行期规则不可信（审批凭据缺失等）→ `POLICY_RUNTIME_REVISION_UNTRUSTED`（运行期状态不可信，拒绝编译、不回退静态值）；受管绑定代际不符 → `STALE_POLICY_REVISION`（调用持有的策略版本已过期）。

## 7. `policyStates`（档位）

档位属于 TeamSession（一个会话一个状态）；蓝图只**定义**档位，运行期只能**选择已定义的档位**。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `^[a-z][a-z0-9-]{0,63}$`，唯一，**不得为 `default`** | `default` 是隐式档位，作者不得重定义；重复或占用 → `_POLICY_STATE_DUPLICATE_ID` |
| `description` | 串 ≤ 4096 | 人类可读 |
| `cells` | 映射<`model`\|`tools`\|`permissions`\|`skills`\|`mcp`, cell> | 该档位对各能力域的约束 |

cell 只有两种合法形态，多字段或键越界 → `_POLICY_STATE_UNKNOWN_CELL`（档位的 cell 非法）：`policy state '{id}' has an invalid cell '{cell}'`。

| cell 写法 | 闭集 | 语义 |
| --- | --- | --- |
| `locked: true` | 只允许 `true`（`false` 无意义） | 锁定该域：**压制（不删除）**已存 allow overlay；不压制 deny overlay，也不压制显式人类覆盖 |
| `value: {kind: deny}` | 唯一合法形态 | 把该域钉为 deny |

**只允许 `deny`**：档位只能收紧或锁定，不能放宽——允许 `{kind: allow, items}` 等于开一条绕过收窄的静默放宽通道（作者写个"研究模式"就能放大权限，任何信封都不拦）。违反 → `_POLICY_STATE_WIDENS`（档位试图放宽）：`policy state '{id}' widens '{domain}': states may only deny or lock`。**切换接口只收档位名**：切换请求带 `cells` → `_POLICY_STATE_CELLS_FROM_RUNTIME`（档位格子只认蓝图）：`policy state cells are blueprint-only: set request for '{id}' must carry the state id alone`。运行期选中未声明档位 → `POLICY_STATE_UNKNOWN`（档位未在绑定的蓝图里声明）；成员 actor 或成员作用域的迁移 → `UNAUTHORIZED_TRANSITION`（零写入）。切换产生事实（记 `stateId`），不产生新计划；是否重编译由下一段的 `stateDigest` 决定。

**`stateDigest`（唯一权威定义）**：`stateDigest` = 生效策略的内容指纹。输入 = 档位内容（`cells`）+ 运行时覆盖的最高代际编号 + 硬信封 + 能力策略；不含成员实例代际（那是缓存键的另一个字段 `instanceGeneration`）。
缓存键 = `(memberInstanceId, toolBindingIdentity, instanceGeneration, stateDigest)`；同一 profile 反复切回同一档位，摘要不变、不重编译；只有 `cells`、运行时覆盖的最高代际、硬信封、能力策略任一项变化才换摘要。

## 8. `capabilityPolicy`

```yaml
capabilityPolicy: {mcp: deny}
```

键必须是 5 个能力域之一：`model`、`tools`、`permissions`、`skills`、`mcp`（闭集常量 `CAPABILITY_NAME_VALUES`，`packages/domain/policy/src/types.ts:65-83`）。越界 → `_CAPABILITY_POLICY_UNKNOWN_DOMAIN`（未知能力域）：`capabilityPolicy domain '{domain}' is not one of model\|tools\|permissions\|skills\|mcp`。值**只允许 `deny`**；其它取值 → `_CAPABILITY_POLICY_WIDENS`（该取值会放宽）：`capabilityPolicy['{domain}']='{value}' would widen; v6 capabilityPolicy is deny-only`。 `allow` 在 v6 里不存在：默认即允许，`allow` 是恒等操作；若解释为"覆盖某条 deny"，就是一条新的放宽通道（须重做两层上界与审批），所以语法层直接关掉。 它是"整域否决"，消费者是 `capabilityValuesOf`（把能力域策略映射成运行期否决的函数，只读 deny），与逐工具 lane 不是一回事——逐工具的清单与范围在 `registry` + `members[].tools`。

## 9. `requirements`

"这个团队需要什么"只有一种写法：`{requirementId, type, subjects, complete}`；顶层、`teamTemplate.leader`、`teamTemplate.members[]` 三处同名同形。

| 字段 | 闭集 / 类型 | 说明 |
| --- | --- | --- |
| `requirementId` | 串，同层唯一 | 稳定身份（兼容引擎的绑定键）；重复 → `_REQUIREMENT_DUPLICATE_ID` |
| `type` | `tool`\|`skill`\|`mcpServer`\|`modelRoute`\|`persona`\|`teamStructure` | 六类封闭；越界 → `_REQUIREMENT_UNKNOWN_TYPE` |
| `subjects` | 非空串数组 | 探针对象；`type: persona` 只能是 `standard`，否则 `_REQUIREMENT_UNKNOWN_SUBJECT` |
| `complete` | 布尔，默认 `false` | `true` = 结构性需求，未满足即 **FATAL 不可降级** |

铁律：**需求 ≠ 策略**。需求只声明"期望某能力存在"，不声明"某角色可以用"，不产生任何权限；消费者只有兼容性探针（建队前检查这台机器能否满足这个团队）。另外两种写法不存在：`{domain, name, optional}` 这种"能力域 + 名字"形态，以及 `teamRequirements` 这个第二名。

## 10. 审批路由与配额

### 10.1 `reviewRouting`

只处理"普通工具的审批交给谁"。

| 字段 | 闭集 / 类型 | 说明 |
| --- | --- | --- |
| `enabled` | 字面量 `true` | 要关闭就整块省略（没有 `enabled: false` 形态） |
| `officerTemplateId` | 必须命中**成员模板** | Officer 不能是 Leader，否则 `_REVIEW_ROUTING_OFFICER_NOT_MEMBER`（审批官必须是成员模板）：`officerTemplateId '{id}' must name a member template` |
| `ordinaryToolApprovals.default` | 字面量 `officer` | 写 `leader` 会静默绕过专职 Officer，不接受 |
| `whenOfficerUnavailable` | `hold` \| `leader` | Officer 不可用：挂起，或交 Leader |

越界取值 → `_FIELD_TYPE_INVALID`。配额在**解析期**预检（配额语义见 §10.2）：`officerTemplateId` 模板需 `quotas.members.maxInstances ≥ 1`，且团队容量容得下 Officer 一台（roster + Leader + Officer），否则 `_REVIEW_ROUTING_QUOTA_INSUFFICIENT`（审批官没有配额）：`reviewRouting requires one Officer instance of '{templateId}' but quotas allow none`；roster 本身装不下是 `_ROSTER_EXCEEDS_QUOTA`（roster 超出配额）：`members[] needs {n} instances but quotas allow {m}`。

### 10.2 `quotas`（配额）

| 键路径 | 必填 | 缺省 | 类型与上下界 | 消费者 | 错误码 |
| --- | --- | --- | --- | --- | --- |
| `quotas` | 否 | 整块省略 = 不限 | 映射，只允许 `team` / `members` 两个键 | 解析期预检、建队、准入 | `_QUOTA_INVALID` |
| `quotas.team.maxInstances` | 否 | 不写 `team` = 不限 | 正整数 | 建队与新建实例时计全团队实例数 | `QUOTA_TEAM_MAX_INSTANCES` |
| `quotas.team.maxConcurrent` | 否 | 同上 | 正整数，≤ `team.maxInstances` | 并发准入 | `QUOTA_TEAM_MAX_CONCURRENT` |
| `quotas.members.maxInstances` | 否 | 不写 `members` = 不限 | 正整数，**每个成员模板各自的上限** | 建队预检、新建实例 | `QUOTA_MEMBER_MAX_INSTANCES` |
| `quotas.members.maxConcurrent` | 否 | 同上 | 正整数，≤ `members.maxInstances` | 并发准入（每模板各自计数） | `QUOTA_MEMBER_MAX_CONCURRENT` |

语义：整块省略 = 不限；只写 `team` 或只写 `members` 时另一侧 = 不限；子块内省略 `maxConcurrent` = 该侧并发不限。`maxConcurrent ≤ maxInstances`（同侧），越界 → `_QUOTA_INVALID`（配额非法）：`quota '{path}' must be a positive integer ≤ maxInstances`。`members` 是**每个成员模板各自的上限**，不是全团队合计；全团队合计只看 `team.*`。**`maxConcurrent` 的计数窗口 = 同一时刻进行中的成员实例数（不含已归档）**。四条运行期码的触发点：`QUOTA_TEAM_MAX_INSTANCES` / `QUOTA_MEMBER_MAX_INSTANCES` 在**建队**（解析期预检 roster 之后）与**新建实例**时判定；`QUOTA_TEAM_MAX_CONCURRENT` / `QUOTA_MEMBER_MAX_CONCURRENT` 在**并发准入**（派发前）判定。解析期只做形状与容量预检：`members[]` 的 roster + Leader（+Officer）超限 → `_ROSTER_EXCEEDS_QUOTA`，形状错误 → `_QUOTA_INVALID`。

## 11. `process.programs` / `exec`：作者不写

作者级"允许执行哪些程序"的槽位在 v6 **不存在**，这是语法规则而非遗漏：绝对路径不可移植（写进蓝图等于绑死一台机器），程序名又是 `constraintMethod` 的重复（`pty` ⇒ 终端程序、`subprocess` ⇒ 子程序）。`process.programs`（执行计划里的程序清单）与 `exec` 白名单由编译器按平台与挂载生成，是**编译器级断言**。 蓝图里写这两个键 → `_UNKNOWN_FIELD`（闭集外字段）。声明无法表达成计划（含程序清单断言失败）→ `PLAN_UNEXPRESSIBLE`（声明无法表达成执行计划）：`the declared policy cannot be expressed as an execution plan: {reason}`——这是编译器在报"做不到"，不是作者写错了字段。选了工具但装配期无人挂载 → `REALM_DECLARATION_UNCONSUMED_TOOL`（选中的工具没有挂载消费它）：`tool '{name}' is selected by '{member}' but no mount consumes it`；执行器类别来自**挂载**，不用工具名映射执行器。计划与装配的运行期码（机制见 `02` §8）：没有计划就想执行 → `PLAN_MISSING`；装配失败 → `SERVICE_MOUNT_FAILED`；装配后无面覆盖 → `UNCOVERED`。PTY 会话：换沙箱排空 → `PTY_SESSION_DRAINING`；会话 plan 过期 → `PTY_PLAN_STALE`；会话键无会话 → `NO_SESSION`。内核级拒绝：沙箱内越出已批准上界的访问 → `PLAN_DENIED_AT_KERNEL`（零执行，不隐式放宽上界）。装配失败、无面覆盖、无会话这三个码**只进内部日志**，不进对外错误面。将来若要作者级程序白名单，必须是 lane 的第四段扩展，配新 `revision` 与单独规则，不能靠给 `constraintMethod` 加取值偷偷实现。

## 12. 错误码总表

解析期码是下划线开头的大写蛇形名，全名 = `BLUEPRINT_` + 短名（表内省略公共前缀）；编译期与运行期码是纯大写蛇形名，无前缀。所有解析期问题在**同一错误对象里一次报全**（`problems[]`），不短路。除 `STALE_POLICY_REVISION` 已有实现外，本篇表内其余码均为新建（本设计首次定义），落地时按表新增；全仓**对外**运行期码的唯一索引见 §12.3 末尾的「运行期总码表」；编译期码见 §12.2。

### 12.1 解析期（下划线 + 大写蛇形）

| 码 | 触发条件 | 消息模板 | 所属节 |
| --- | --- | --- | --- |
| `_VERSION_UNSUPPORTED` | `schemaVersion` 不等于 6 | `blueprint grammar v6 accepts only schemaVersion 6; got {v}. Rewrite in v6 — there is no migration path.` | §1 |
| `_UNKNOWN_FIELD` | 任意层出现闭集外字段 | `unknown field '{path}' in {block} (closed set: {legal})` | 全部 |
| `_FIELD_MISSING` | 必填字段缺失 | `required field '{path}' is missing in {block}` | §2/§6 |
| `_FIELD_TYPE_INVALID` | 类型/长度/格式/闭集取值不符 | `field '{path}' must be {expected}, got {actual}` | 全部 |
| `_METADATA_KEY_INVALID` | `metadata` 键或值非法 | `metadata key '{key}' is not valid (pattern ^[a-zA-Z][a-zA-Z0-9._-]{0,63}$, max 64)` | §2 |
| `_QUOTA_INVALID` | 配额非正整数或 `maxConcurrent > maxInstances` | `quota '{path}' must be a positive integer ≤ maxInstances` | §10.2 |
| `_DUPLICATE_REGISTRY_NAME` | 同一小节 `name` 重复 | `duplicate {section} name '{name}'` | §3 |
| `_UNKNOWN_EFFECT` | `effect` 越界 | `registry.tools[{i}].effect must be one of read\|write\|network\|no-persistent-effect; got {v}` | §3 |
| `_UNKNOWN_CONSTRAINT_METHOD` | `constraintMethod` 越界 | `registry.tools[{i}].constraintMethod must be one of fs\|subprocess\|pty\|none; got {v}` | §3 |
| `_CONSTRAINT_EFFECT_MISMATCH` | `effect` 与 `constraintMethod` 不相容 | `tool '{name}' declares effect '{effect}' with constraintMethod '{method}': no such pair is enforceable` | §3 |
| `_UNENFORCEABLE_LANE` | 该机制无法强制的 lane（`subprocess`/`pty` 的 `network` 非 `deny`，或 `none` 工具写 `io`） | `tool '{name}' (constraintMethod={method}) declares a lane this mechanism cannot enforce: {lane}` | §3/§5 |
| `_TOOL_LANE_NOT_APPLICABLE` | `no-persistent-effect` 工具声明 `io` | `tool '{name}' has no persisted footprint; declaring io is a claim with no consumer` | §5 |
| `_MCP_SCOPE_UNSUPPORTED` | MCP 条目或选中项声明 `io`/`constraintMethod` | `mcp '{name}' declares '{field}'; MCP scope is implemented by the server and not mediated by us` | §3 |
| `_UNKNOWN_REGISTRY_REF` | 成员 `tools`/`skills`/`mcps` 键或信封 `tool` 不在 registry | `{path} references '{name}' which is not declared in registry.{section}` | §3/§4 |
| `_DUPLICATE_TEMPLATE_ID` | `templateId` 重复（含与 Leader 重复、`memberEnvelopes` 同模板两条） | `duplicate templateId '{id}' in teamTemplate` | §4 |
| `_UNKNOWN_TEMPLATE_REF` | `members[]`/`memberEnvelopes[]`/`officerTemplateId` 解析不到 | `{path} references template '{id}' which is not declared in teamTemplate` | §4/§6/§10 |
| `_DUPLICATE_MEMBER_ID` | `members[].id` 重复 | `duplicate id '{id}' in members[]` | §4 |
| `_MEMBER_WITHOUT_CEILING` | 模板缺 `ioCeiling` | `template '{id}' must declare ioCeiling; v6 never synthesises an unbounded ceiling` | §4 |
| `_LANE_EXCEEDS_CEILING` | lane 比上界宽（逐点比较），或实例上界宽于模板上界 | `lane '{lane}' at '{path}' is wider than its ceiling at '{locator}': the wider part can never take effect` | §5 |
| `_LANE_RESOURCE_ESCAPE` | locator 含 `..` 或越出 realm | `locator '{value}' at '{path}' escapes the realm` | §5 |
| `_WILDCARD_FORBIDDEN` | locator 或 matcher 含通配 | `locator '{value}' at '{path}' contains a wildcard; v6 lanes are explicit-path only` | §5/§6 |
| `_ASK_SHADOWED` | ask 条目被同 lane 的 deny 完全覆盖 | `ask locator '{locator}' at '{path}' is fully shadowed by deny; the ask zone is empty there` | §5 |
| `_MEMBER_INSTANCE_TOOL_NOT_IN_TEMPLATE` | 实例选了模板未选的工具 | `member '{id}' selects tool '{tool}' which template '{templateId}' does not select` | §4 |
| `_MEMBER_INSTANCE_AUTHORIZATION_WIDENS` | 实例 `authorization` 比模板宽 | `member '{id}' raises authorization for '{tool}' from '{template}' to '{instance}'` | §4 |
| `_ROSTER_EXCEEDS_QUOTA` | roster + Leader（+Officer）超配额 | `members[] needs {n} instances but quotas allow {m}` | §4/§10.1 |
| `_ENVELOPE_UNKNOWN_OPERATION` | 令牌不在 11 值闭集 | `envelope token '{token}' at '{path}' is not in the closed operation vocabulary` | §6 |
| `_ENVELOPE_DEAD_TOKEN` | `memberEnvelopes[].allow` 含 `teamEnvelope.allow` 没有的令牌 | `member envelope for '{templateId}' allows '{token}' which teamEnvelope does not allow: the intersection is empty` | §6 |
| `_LEADER_ENVELOPE_INCONSISTENT` | Leader 选 `team_*` 但令牌不可用 | `leader selects '{tool}' but its operation token '{token}' is not in the leader's effective envelope` | §6 |
| `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE` | 规则 `tool` 指向 `constraintMethod: none` 的工具 | `permissionMutationEnvelope rule for '{tool}' is not mutable (constraintMethod=none)` | §6 |
| `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH` | `kind` 与该工具 `constraintMethod` 不匹配 | `rule for '{tool}' uses matcher kind '{kind}'; {method} tools require {legal}` | §5/§6 |
| `_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS` | `matcher.cmd` 首词不在程序清单内，或含 shell 元字符 | `envelope rule for '{tool}' names program '{program}', which is not in this member's compiled process.programs` | §5/§6 |
| `_PERMISSION_ENVELOPE_DUPLICATE_RULE` | 同 `(tool, matcher)` 重复 | `duplicate envelope rule for '{tool}' with matcher {matcher}` | §6 |
| `_PERMISSION_ENVELOPE_EXCEEDS_HARD` | permission 规则不被 hard 覆盖，或 `maximumEffect` 更大 | `permissionMutationEnvelope rule for '{tool}' exceeds teamHardEnvelope` | §6 |
| `_POLICY_STATE_DUPLICATE_ID` | 档位 `id` 重复或为 `default` | `policy state id '{id}' is duplicated or reserved` | §7 |
| `_POLICY_STATE_UNKNOWN_CELL` | cell 键越界 / `locked: false` / 多余字段 | `policy state '{id}' has an invalid cell '{cell}'` | §7 |
| `_POLICY_STATE_WIDENS` | cell 的 `value` 不是 `{kind: deny}` | `policy state '{id}' widens '{domain}': states may only deny or lock` | §7 |
| `_POLICY_STATE_CELLS_FROM_RUNTIME` | 切换请求里带了 `cells` | `policy state cells are blueprint-only: set request for '{id}' must carry the state id alone` | §7 |
| `_CAPABILITY_POLICY_UNKNOWN_DOMAIN` | 键不在 5 域 | `capabilityPolicy domain '{domain}' is not one of model\|tools\|permissions\|skills\|mcp` | §8 |
| `_CAPABILITY_POLICY_WIDENS` | 值不是 `deny` | `capabilityPolicy['{domain}']='{value}' would widen; v6 capabilityPolicy is deny-only` | §8 |
| `_REQUIREMENT_UNKNOWN_TYPE` | `type` 越界 | `requirement '{id}' has unknown type '{type}'` | §9 |
| `_REQUIREMENT_DUPLICATE_ID` | 同层 `requirementId` 重复 | `duplicate requirementId '{id}'` | §9 |
| `_REQUIREMENT_UNKNOWN_SUBJECT` | `type: persona` 的 subject 不是 `standard` | `persona requirement '{id}' may only require 'standard'` | §9 |
| `_REVIEW_ROUTING_OFFICER_NOT_MEMBER` | `officerTemplateId` 命中 Leader 或不存在 | `officerTemplateId '{id}' must name a member template` | §10.1 |
| `_ROUTE_CONFLICTS_DENY` | 同格既 `authorization: deny` 又 `route: leader` | `tool '{name}' for member '{id}' declares both authorization=deny and route=leader` | §5 |
| `_ROUTE_UNKNOWN_VALUE` | `route` 越界 | `members[{i}].tools['{name}'].route must be self or leader; got {v}` | §5 |
| `_ROUTE_TOOL_NOT_IN_REGISTRY` | `route` 写在未登记工具上 | `members[{i}].tools['{name}'].route names a tool that is not in registry` | §5 |
| `_REVIEW_ROUTING_QUOTA_INSUFFICIENT` | Officer 无配额或团队容量不够 | `reviewRouting requires one Officer instance of '{templateId}' but quotas allow none` | §10.1 |

### 12.2 编译期（纯大写蛇形）

| 码 | 触发条件 | 消息模板 | 所属节 |
| --- | --- | --- | --- |
| `REALM_DECLARATION_UNCONSUMED_TOOL` | 选中工具无人挂载消费 | `tool '{name}' is selected by '{member}' but no mount consumes it` | §11 |
| `PLAN_UNEXPRESSIBLE` | 声明无法表达成执行计划（含程序清单断言） | `the declared policy cannot be expressed as an execution plan: {reason}` | §11 |
| `SANDBOX_PLATFORM_UNSUPPORTED` | 平台不是 Linux | `v6 sandboxing is Linux-only; got {platform}` | §14 |
| `SANDBOX_BACKEND_UNAVAILABLE` | Linux 上没有 backend 满足能力要求 | `no sandbox backend satisfies {requirements} on {platform}; v6 refuses to degrade` | §14 |

### 12.3 运行期（纯大写蛇形）

| 码 | 触发条件 | 消息模板 | 所属节 |
| --- | --- | --- | --- |
| `PERMISSION_ENVELOPE_EXPANSION_DENIED` | 扩张超出 `permissionMutationEnvelope`（唯一的区间外拒绝） | `expansion of '{tool}' at {scope} is outside permissionMutationEnvelope; remedy: new-blueprint-new-team` | §6 |
| `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` | 越过 `teamHardEnvelope` 或成员 `ioCeiling` | `requested effect exceeds {dimension}; no approval can widen a ceiling` | §6 |
| `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` | 下层事实未注入，无法判定 | `effect context unavailable: {missing}; UNKNOWN never masquerades as deny or allow` | §6 |
| `PERMISSION_OVERLAY_GENERATION_CONFLICT` | overlay 代际 CAS 失败 | `overlay generation moved during the mutation; retry against generation {g}` | §6 |
| `POLICY_RUNTIME_REVISION_UNTRUSTED` | 运行期规则不可信（审批凭据缺失等） | `compiled runtime state is untrusted: {reason}; refusing to compile (no fallback to L0)` | §6 |
| `STALE_POLICY_REVISION` | 受管绑定的调用代际不符，或缓存 plan 与当前代际 / `stateDigest` 不符 | `policyRevision {got} is stale; the managed binding expects {want}` | §6/§11 |
| `POLICY_ASK_REQUIRED` | 无申报但目标预知落在 ask 区 | `target is inside the ask zone; a permission declaration is required` | §5 |
| `ASK_SCOPE_NOT_ASKABLE` | 申报 scope 越出 ask 区 | `declared scope is not askable; outside: {locators}` | §5 |
| `PERMISSION_ASK_SCOPE_MISMATCH` | 真实目标越出已申报 scope | `actual target {target} is outside the declared scope` | §5 |
| `POLICY_STATE_UNKNOWN` | 选中未声明的档位 | `policy state '{id}' is not declared by the bound blueprint` | §7 |
| `TOOL_NOT_SELECTED` | 成员调用了未在其 `tools` 键里选中的工具（fail-closed） | `tool '{tool}' is not selected for member '{member}'` | §5 |
| `PLAN_MISSING` | 没有可用执行计划就想执行 | `no execution plan exists for this call; refusing to execute` | §11 |
| `PTY_SESSION_DRAINING` | PTY 会话正在换沙箱（旧会话排空）时又有调用到达 | `pty session is draining for a policy change; retry when the new session is ready` | §11 |
| `PTY_PLAN_STALE` | 持久终端持有的 plan 与当前代际不符 | `the pty session is bound to a stale plan; a new session is required` | §11 |
| `PLAN_DENIED_AT_KERNEL` | 沙箱内访问越出已批准的执行计划上界 | `the kernel denied {operation} on {path}; it is outside the approved upper bound` | §11 |
| `PROVIDER_TARGET_DENIED` | provider 看到的真实目标越出计划 `visibility` | `provider target '{target}' is outside the compiled plan visibility` | §5 |
| `SERVICE_MOUNT_FAILED` | 装配期工具的服务挂载失败（**仅内部日志**，不进对外错误面） | `service mount failed for '{tool}': {reason}; refusing to run ungoverned` | §11 |
| `UNCOVERED` | 装配后没有挂载面覆盖该调用（**仅内部日志**，不进对外错误面） | `no mount covers '{tool}' for this member; refusing to execute` | §11 |
| `NO_SESSION` | 终端会话键没有对应会话（**仅内部日志**，不进对外错误面） | `no pty session exists for '{sessionKey}'` | §11 |
| `ADMISSION_TOOL_UNBOUND` | 工具没有可用的挂载描述（缺 `executor`），无法确定执行器 | `tool '{tool}' is bound to no executor: its mount descriptor is missing or lacks executor` | §11 |
| `ENVELOPE_OUT_OF_BOUNDS` | 调用所需令牌不在有效令牌集合 | `token '{token}' is outside the effective envelope for this call` | §6 |
| `UNAUTHORIZED_ACTOR` | 成员 actor 尝试改权限 | `actor '{actor}' may not mutate permissions; only the leader or a human operator may` | §6 |
| `UNAUTHORIZED_TRANSITION` | 成员 actor 或成员作用域发起档位 / 控制迁移 | `actor '{actor}' may not perform transition '{transition}'` | §7 |
| `QUOTA_TEAM_MAX_INSTANCES` | 建队或新建实例时团队实例数将超过 `team.maxInstances` | `team instance quota exhausted: maxInstances={n}, current={c}, +1 requested` | §10.2 |
| `QUOTA_TEAM_MAX_CONCURRENT` | 并发准入时进行中的实例数已达 `team.maxConcurrent` | `team concurrency quota exhausted: maxConcurrent={n}, current={c}` | §10.2 |
| `QUOTA_MEMBER_MAX_INSTANCES` | 某模板实例数将超过 `members.maxInstances` | `template '{templateId}' instance quota exhausted: maxInstances={n}, current={c}, +1 requested` | §10.2 |
| `QUOTA_MEMBER_MAX_CONCURRENT` | 某模板进行中的实例数已达 `members.maxConcurrent` | `template '{templateId}' concurrency quota exhausted: maxConcurrent={n}, current={c}` | §10.2 |

**同一条件只有一个码，plan 过期统一用 `STALE_POLICY_REVISION`。**

**运行期总码表（全仓唯一索引）**

本表是运行期对外码的**唯一总表**：一行一码，只记码名、一句话含义与细节所在节，不重复触发条件与消息模板。分节里的表是**细节正本**（触发条件、消息模板、产生时机）；两者冲突时码名与归属以本表为准。**分节新增码须同步登记本表。** 解析期码（`_UPPER_SNAKE`）的唯一正本是 §12.1，编译期码的唯一正本是 §12.2，本表不重复登记这两类。

| 码 | 一句话含义 | 细节所在节 |
| --- | --- | --- |
| `PERMISSION_ENVELOPE_EXPANSION_DENIED` | 权限增量超出可变信封 | §6 |
| `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` | 请求越过硬上界或成员上界 | §6 |
| `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` | 判定所需下层事实缺失 | §6 |
| `PERMISSION_OVERLAY_GENERATION_CONFLICT` | overlay 代际 CAS 失败 | §6 |
| `POLICY_RUNTIME_REVISION_UNTRUSTED` | 运行期规则不可信 | §6 |
| `STALE_POLICY_REVISION` | plan / 受管绑定代际过期 | §6 / §11 |
| `POLICY_ASK_REQUIRED` | 目标在 ask 区但未申报 | §5 |
| `ASK_SCOPE_NOT_ASKABLE` | 申报范围越出 ask 区 | §5 |
| `PERMISSION_ASK_SCOPE_MISMATCH` | 真实目标越出申报范围 | §5 |
| `POLICY_STATE_UNKNOWN` | 选中未声明的档位 | §7 |
| `PLAN_MISSING` | 没有可用执行计划 | §11 |
| `PTY_SESSION_DRAINING` | PTY 会话正在换沙箱排空 | §11 |
| `PTY_PLAN_STALE` | PTY 会话持有的 plan 过期 | §11 |
| `PROVIDER_TARGET_DENIED` | provider 目标越出计划可见集 | §5 |
| `ENVELOPE_OUT_OF_BOUNDS` | 调用所需令牌越出有效信封 | §6 |
| `UNAUTHORIZED_ACTOR` | 非授权主体尝试改权限 | §6 |
| `UNAUTHORIZED_TRANSITION` | 非授权主体发起档位切换 | §7 |
| `QUOTA_TEAM_MAX_INSTANCES` | 团队实例数将超上限 | §10.2 |
| `QUOTA_TEAM_MAX_CONCURRENT` | 团队进行中实例数达上限 | §10.2 |
| `QUOTA_MEMBER_MAX_INSTANCES` | 单模板实例数将超上限 | §10.2 |
| `QUOTA_MEMBER_MAX_CONCURRENT` | 单模板进行中实例数达上限 | §10.2 |
| `TOOL_NOT_SELECTED` | 目标工具不在成员工具面 | §5 |
| `LANE_DENY` | 目标 `authorization: deny` | `04 §9` |
| `PERMISSION_ASK_MALFORMED` | ask 请求结构非法 | `04 §9` |
| `PERMISSION_ASK_EMPTY_SCOPE` | ask 未声明任何范围 | `04 §9` |
| `PERMISSION_ASK_UNBOUND` | 目标工具没有 IO 轴 | `04 §9` |
| `PERMISSION_ASK_TARGET_FORBIDDEN` | 该工具不可经 ask 执行 | `04 §9` |
| `PERMISSION_ASK_RECURSIVE` | ask 嵌套 ask | `04 §9` |
| `PERMISSION_ASK_PAYLOAD_INVALID` | payload 不合法 | `04 §9` |
| `PERMISSION_ASK_PAYLOAD_TOO_LARGE` | 请求或 payload 超大 | `04 §9` |
| `PERMISSION_ASK_PAYLOAD_SENSITIVE` | payload 含凭据形状键 | `04 §9` |
| `PERMISSION_ASK_ALREADY_PENDING` | 同成员已有在途审批 | `04 §9` |
| `PERMISSION_ASK_DENIED` | 审批被拒 | `04 §9` |
| `PERMISSION_ASK_TIMEOUT` | 审批到点超时 | `04 §9` |
| `PERMISSION_ASK_PAYLOAD_TAMPERED` | 批准后 payload 摘要变更 | `04 §9` |
| `PERMISSION_ASK_CARRIER_SCOPE_UNBOUND` | 载体作用域不可用 | `04 §9` |
| `PERMISSION_ASK_DISPATCH_UNAVAILABLE` | 无派发契约或执行器 | `04 §9` |
| `POLICY_ASK_WITHDRAWN` | 策略变更后批准作废 | `04 §9` |
| `POLICY_REAUTHORIZATION_REQUIRED` | 出现批准集之外的 gate | `04 §9` |
| `PLAN_DENIED_AT_KERNEL` | 内核拒绝越界访问 | §11 |
| `ADMISSION_APPROVAL_ABANDONED` | 审批耐久放弃 | `04 §9` |
| `ADMISSION_APPROVAL_WAIT_ABORTED` | 审批等待被中止 | `04 §9` |
| `ADMISSION_REPLAY` | 同一 `callId` 重复准入 | `04 §9` |
| `ADMISSION_MEMBER_CLOSED` | 请求所属成员已关闭 | `04 §9` |
| `CONTROL_REQUEST_ABANDONED` | 迟到决定落到已放弃请求 | `04 §9` |
| `ADMISSION_TOOL_UNBOUND` | 工具缺可用的挂载描述 | §11 |

`SERVICE_MOUNT_FAILED`、`UNCOVERED`、`NO_SESSION` 是**装配期内部日志**码，不进对外错误面，故不入本表（§12.3 表内已标注）。

表中 `LANE_DENY`、`ADMISSION_APPROVAL_ABANDONED`、`ADMISSION_APPROVAL_WAIT_ABORTED`、`ADMISSION_REPLAY`、`ADMISSION_MEMBER_CLOSED`、`CONTROL_REQUEST_ABANDONED` 是**既有实现**的码（文案沿用现状，细节见 `04 §9` 出处列）；其余运行期码为本设计新建。


## 13. 完整可运行示例

场景：同一成员内 `bash` 只碰 `scratch`、`grep` 只读 `src`；外加只读评审模板、实例级收窄、两类 ask、信封、档位、配额与审批路由。示例只用本文定义的字面量，可被解析器直接接受。

```yaml
schemaVersion: 6
blueprintId: exec-plane-demo
revision: 3
registry:
  tools:                                     # 恰好四字段
    - {name: read,  source: dsh-native, effect: read,  constraintMethod: fs}
    - {name: write, source: dsh-native, effect: write, constraintMethod: fs}
    - {name: grep,  source: dsh-native, effect: read,  constraintMethod: subprocess}
    - {name: bash,  source: dsh-native, effect: write, constraintMethod: pty}
    - {name: goal,  source: dsh-native, effect: no-persistent-effect, constraintMethod: none}
    - {name: team_create_member, source: team, effect: no-persistent-effect, constraintMethod: none}
  skills: [{name: code-review}]
  mcps:   [{name: fs-server, source: remote-provider, effect: read}]
teamTemplate:
  leader:
    templateId: leader
    persona: 协调者：拆分任务、汇总结果
    ioCeiling: {read: {mode: restricted, allow: ['.'], ask: [], deny: []}, write: {mode: restricted, allow: ['.'], ask: [], deny: []}, network: {mode: deny, default: deny}}
    tools: {read: {authorization: allow}, write: {authorization: allow}, bash: {authorization: ask}, team_create_member: {authorization: allow}}
  members:
    - templateId: worker
      persona: 实现者，只改 scratch 与 src
      ioCeiling: {read: {mode: restricted, allow: ['.'], ask: [], deny: []}, write: {mode: restricted, allow: ['.'], ask: [], deny: []}, network: {mode: deny, default: deny}}
      tools:
        bash:                              # 进程级 ask：起 shell 前问人
          authorization: ask
          io: {read: {mode: restricted, allow: ['./src', './scratch'], ask: [], deny: []}, write: {mode: restricted, allow: ['./scratch'], ask: ['./src'], deny: []}, network: {mode: deny, default: deny}}
        grep:
          authorization: allow
          io: {read: {mode: restricted, allow: ['./src'], ask: [], deny: []}, write: {mode: restricted, allow: [], ask: [], deny: []}, network: {mode: deny, default: deny}}
        goal: {authorization: allow}       # 逃生舱：none，不接管、不加限、不能写 io
        read: {authorization: allow}       # 不写 io = lane 等于上界
    - templateId: reviewer
      persona: 评审者，只读代码
      ioCeiling: {read: {mode: restricted, allow: ['.'], ask: [], deny: []}, write: {mode: restricted, allow: [], ask: [], deny: []}, network: {mode: deny, default: deny}}
      tools: {read: {authorization: allow}, grep: {authorization: allow}, bash: {authorization: allow}}
members:
  - {id: w1, templateId: worker, displayName: 一号实现者}
  - id: r1
    templateId: reviewer
    displayName: 一号评审
    ioCeiling: {read: {mode: restricted, allow: ['./src'], ask: [], deny: []}, write: {mode: restricted, allow: [], ask: [], deny: []}, network: {mode: deny, default: deny}}   # 实例级上界：只能更小
    tools: {bash: {route: leader},        # 这次调用交给 Leader 执行
            grep: {io: {read: {mode: restricted, allow: ['./src/domain'], ask: [], deny: []}}}}
teamEnvelope: {allow: [create-member, send-message, report-progress, request-control, bash], deny: []}
memberEnvelopes:
  - {templateId: worker, envelope: {allow: [report-progress, request-control], deny: [create-member]}}
teamHardEnvelope:
  rules:
    - {tool: write, matcher: {kind: subtree, path: ./},   maximumEffect: allow}
    - {tool: bash,  matcher: {kind: subtree, cmd: 'git'}, maximumEffect: ask}
permissionMutationEnvelope:
  rules:
    - {tool: write, matcher: {kind: subtree, path: ./scratch}, maximumEffect: allow}
policyStates:
  - {id: locked-validation, description: 交给评审时冻结写权限与工具域, cells: {permissions: {value: {kind: deny}}, tools: {locked: true}}}
quotas: {team: {maxInstances: 6, maxConcurrent: 3}, members: {maxInstances: 3, maxConcurrent: 2}}
capabilityPolicy: {mcp: deny}
reviewRouting: {enabled: true, officerTemplateId: reviewer, ordinaryToolApprovals: {default: officer}, whenOfficerUnavailable: hold}
```

编译结果要点：`w1` 的 `bash` 读 `./src`+`./scratch`、写 `./scratch`、写 `./src` 需 ask；`w1` 的 `grep` 只读 `./src`、写空、出网 deny；`w1` 的 `read` 不写 `io` 故 lane = 上界（`laneSource: 'ceiling'`）；`r1` 的 `grep` = 实例上界 `./src` 与实例 lane `./src/domain` 取小。`bash` 与 `grep` 的可见集互不包含，正是"同成员内不同工具互补 IO"的表达能力。`edit` 类工具若在 hard 信封里封顶 `ask`，任何抬到 `allow` 的尝试都由 `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` 拒。

### 示例逐节自检表

| 示例里的写法 | 对应规则 |
| --- | --- |
| 顶层只有上表 18 键，七个必填齐全 | §2；缺 `registry`/`teamTemplate`/两份 authority 为 `_FIELD_MISSING` |
| `bash`=`pty`+`write`、`grep`=`subprocess`+`read`、`goal`/`team_*`=`none`+`no-persistent-effect` | §3 相容性 |
| `goal` 格子只有 `authorization`，无 `io` | §3；写了即 `_UNENFORCEABLE_LANE` |
| `worker.tools.bash.io.write` 的 `allow: ['./scratch']`、`ask: ['./src']` | §5 ask 区：写 `./src` 必须先申报 |
| `r1.ioCeiling.read: ['./src']` ⊆ 模板 `'.'` | §4 实例上界只能收窄 |
| `r1.tools.grep.io.read: ['./src/domain']` ⊆ `./src` | §4 实例 lane 只能更窄 |
| `r1.tools.bash: {route: leader}`，模板选了 `bash` 且无 `deny` | §5 路由格；否则 `_ROUTE_TOOL_NOT_IN_REGISTRY` 或 `_ROUTE_CONFLICTS_DENY` |
| `memberEnvelopes.worker.allow ⊆ teamEnvelope.allow` | §6；否则 `_ENVELOPE_DEAD_TOKEN` |
| Leader 选 `team_create_member`，`create-member` 在 `teamEnvelope.allow` 内 | §6 `_LEADER_ENVELOPE_INCONSISTENT` 的正面 |
| `permissionMutationEnvelope` 的 `./scratch` 被 hard 的 `./` 覆盖、`maximumEffect` 相同 | §6 `_PERMISSION_ENVELOPE_EXCEEDS_HARD` 的正面 |
| `policyStates` 只用 `locked: true` 与 `{kind: deny}`，id 不是 `default` | §7；否则 `_POLICY_STATE_WIDENS` / `_POLICY_STATE_UNKNOWN_CELL` |
| roster(2)+Leader(1)+Officer(1)=4 ≤ `team.maxInstances`(6)，`reviewer` ≤ `members.maxInstances`(3) | §10.2 配额预检 |
| 全篇无通配、无 `..`、无绝对路径越界、无作者级 `process.programs` | §5/§6/§11 |

## 14. 明确不做

| 不做的事 | 后果 |
| --- | --- |
| 通配、`any`、glob（含信封 matcher） | 只能逐条列 locator 或命令前缀；放开整个工具靠 `subtree ./`（文件类）或短命令前缀（进程类） |
| v1–v5 兼容、迁移工具、双解析 | 旧团队必须重建；旧文档解析期即 `_VERSION_UNSUPPORTED` |
| 作者级 `process.programs` / `exec` | 程序白名单权威在编译器；写进蓝图即 `_UNKNOWN_FIELD`，不可表达则 `PLAN_UNEXPRESSIBLE` |
| MCP 范围强制 | 选中即信任该服务，只能声明不能强制；写 `io`/`constraintMethod` 即 `_MCP_SCOPE_UNSUPPORTED` |
| `subprocess`/`pty` 上的网络放行 | 进程自己能开 socket，令牌层封不住整段网；解析期 `_UNENFORCEABLE_LANE`，只有 `fs` 类（含 Web 替换提供者）能强制 `deny` 与 `allow + hosts` 白名单 |
| 非 Linux 平台 | 编译期 `SANDBOX_PLATFORM_UNSUPPORTED`，不降级；无 backend 时 `SANDBOX_BACKEND_UNAVAILABLE` |
| 实例级令牌信封 | 同模板两实例要不同令牌只能拆成两个模板 |
| 把 `ask` 编译进**策略计划**的可见范围（`E_io`） | ask 只用于授权判定，不进策略计划的可见范围（`E_io`）；否则"看得见"与"能批准"混成一件事。已批准的提问范围只并入当次内嵌调用的调用级计划，不落库、不进缓存、不进 `stateDigest`、不改 `planDigest` |

## 最容易犯的严重错误

**错误**：把成员的工具格子写成继承语义——没写的工具当作"继承模板/团队默认"，或把格子 `io` 当作"在团队范围上追加"（并集）。

**后果**：成员悄悄获得作者从未授权的工具与路径；`laneSource: 'ceiling'` 看起来正常，但实际生效集合比蓝图大一圈，整份蓝图的授权语义失效。

**提前发现的办法**：逐成员核对"工具清单恰好等于它可用的工具名集合"，且每条 lane 与上界做逐点包含检查；出现任何"没写却能用"的工具即继承语义混入。

**错误**：把 `constraintMethod: none` 的格子当可约束——给它写 `io`、写 ask、写信封规则，或指望它产生 IO 事实。

**后果**：装置根本不接管这条调用，写下的范围没有任何执行路径；作者与审计以为被限制，实际按宿主原路径全权执行，事实只记 `governed: false`。

**提前发现的办法**：看到 `constraintMethod: none` 就检查该工具在所有模板、实例与两份规则信封里都**没有** `io`/ask/规则；有即必须报 `_UNENFORCEABLE_LANE` 或 `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE`，不能放行。

**错误**：把 `authorization: ask` 编译进可见范围（visibility），即让"要问"变成"看不见"，或反过来把 ask 当 deny 处理。

**后果**：两轴被混成一条；成员要么在需要申报时看不到目标（永远无法发起合法调用），要么 ask 被静默降级为 deny，有效策略与实际可执行集合不再一致。

**提前发现的办法**：检查编译产物 `visibility` 里只出现 allow/deny 坐标，`askCells(E)` 单独成列；任一 ask 坐标出现在 visibility 即为错误。

**错误**：在信封里写出通配（`any`/`*`/`**`/glob），或用极短 `subtree` 前缀冒充"放开整个工具"。

**后果**：信封从"逐坐标上界"退化为"整工具放行"；覆盖判定失去坐标包含关系，任何一条宽规则都能自动接纳后续所有扩张，硬上限名存实亡。

**提前发现的办法**：解析期对每条 matcher 做通配与 `..` 扫描（`_WILDCARD_FORBIDDEN`/`_LANE_RESOURCE_ESCAPE`），并逐条验证 permission 规则确被 hard 规则以"同坐标、同或更严 `maximumEffect`"覆盖；`subtree` 前缀至少落到一个具体目录或一个具体命令词。

**错误**：给 `subprocess` / `pty` 类工具写 `network: {mode: allow, hosts: [...]}`，以为逐 host 放行对所有执行器都成立。

**后果**：子进程自己就能开 socket，令牌层的 host 白名单封不住它；蓝图承诺"只连这三个域名"，实际整段网络可达，网络轴变成一句声明。

**提前发现的办法**：解析期按 `constraintMethod` 校验网络轴：`subprocess`/`pty` 只接受 `network: deny`，出现任何 `allow`（带不带 `hosts`）即 `_UNENFORCEABLE_LANE`；逐 host 放行只允许出现在 `fs` 类替换路径上。

## 证据边界

本篇定义的是**提案语法**：闭集取值与错误码是 v6 的目标定义，仓库里今天不存在 `blueprint-v6.ts`，v6 也不是任何一条解析路径。所引 `schemaVersion` 行为与错误码名字只证明提案内部自洽，不证明宿主或本仓已接受它们。行号一律是定位线索，不是契约。
