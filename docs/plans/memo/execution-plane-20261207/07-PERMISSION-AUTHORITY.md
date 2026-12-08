# 07 — 权限层级与运行时权限变更：代码事实核定

> 性质：**代码证据核定**，不是设计提案。每条结论后附 `file:line`；凡代码中不存在的能力，
> 本文件写“未发现实现，仅文档声明”，不臆测。设计建议只出现在 §5/§6。
> 核定对象：`docs/plans/memo/execution-plane-20261207/` 的 `02-POLICY-MODEL.md`、
> `03-MIGRATION-AND-ACCEPTANCE.md`、`04-OPEN-QUESTIONS.md`、`PR-BODY.md` 中关于
> “权限层级 / leader 运行时权限变更 / 是否产生新 revision、新团队、新会话”的表述。
> 代码基线：本 worktree `design/execution-plane-20261207` 工作树。
> **字段名口径**：本文按**当前代码**的字段名书写（`operationClass`）。v6 词汇里它改名为 `tool`
> （S11 裁决：槽位保留、取值改 registry 工具名、删掉 7 值闭集常量），代码在 P5 之后才跟进，
> 故本文不改写字段名，只登记差异。

---

## 0. 结论先行

1. **`permissionMutationEnvelope` 是“允许变更的范围声明”（expansion ceiling），不是“已生效的变更清单”。**
   它是蓝图文档里的一个 per-rule 上界：`{rules:[{operationClass, matcher, maximumEffect}]}`
   （`packages/domain/blueprint/src/types.ts:303-345`，`schema.ts:212-275`）。它本身**不改变任何成员的权限**；
   它只回答“leader 最多能把某个 matcher 上的 effect 抬到哪一档”。真正生效的权限在别处（§1 L6）。

2. **leader 在信封内的持久化调整，代码事实是“耐久 overlay 追加一条新代际快照”，
   不产生新蓝图 revision、不产生新 contentHash、不产生新 TeamSession、不重绑成员。**
   写入点：`packages/tools/src/tools.ts:1584-1595` → `packages/runtime/governance/service.ts:1137-1400`
   → `permission_overlays` append（`packages/storage/repositories/permission-overlays.ts:141-186`）。
   变动的是 `metadata.generation`（`+1`）与由此派生的 **authority generation**，
   不是 `blueprint.revision`，也不是 a5sf 的 `policyRevision`（后者是内容哈希，见 §3.5）。

3. **“下一次调用看到新权限”在代码里只对“收窄”无条件成立；放宽在 live 路径上不成立。**
   live pre-execute 的 overlay 供给器只表达 `deny`（`packages/runtime/src/plugin/vnext/overlay-decision.mjs:34-41`），
   而能表达 allow/ask 的合并决策面 `TeamPermissionPlane.decisions` 在 production 无消费者
   （`packages/runtime/src/plugin/vnext/root.ts:909-912` 声明，grep 仅命中测试）。这是本轮最重要的缺口（G1/G2）。

4. 文档与代码的**实质矛盾共 9 处**（§5 逐条列出原文与建议口径），集中在：
   `04:146`（“已持久化 revision”）、`03:165-166`、`03:192`、`03:193`、
   `PR-BODY:115`（“换会话/新 revision”）、`02` §5.2（“∩” vs 分层 precedence）、
   `05` 旧稿的 `policyRevision` 通道与 overlay 通道混用（本轮 05 已改写为 §2.13 两条通道分列，见 §5#8）、
   `03:37`（`planDigest`/`laneSource` 无实现）。

---

## 1. 权限层级表（Q1 结论）

运行时实际存在**三条互不换算的轴**，以及两条“变更上界”文档。任何“合并成一份有效权限”的说法都必须先指明是哪条轴。

| 层 | 权威载体 | 谁能改 | 生效机制（代码点） | 需新团队/新蓝图 |
| --- | --- | --- | --- | --- |
| **L1** 团队硬上界 `teamHardEnvelope` | 蓝图文档 `{rules:[{operationClass,matcher,maximumEffect}]}`，与 L2 共用冻结字段集 | 仅蓝图作者；运行时只读 | v3 双 ceiling 判定的一方：`permission-plane.ts:753-760`、`service.ts:1213-1337`（`createPermissionAuthorityCeilingJudge`） | **是**（运行时无写入路径） |
| **L2** leader 扩张上界 `permissionMutationEnvelope` | 蓝图文档，同形；v3 起必填 | 仅蓝图作者；运行时只读 | 扩张覆盖判定 + v3 第二 ceiling：`permission-plane.ts:728-739`、`service.ts:1170-1200` | **是** |
| **L3** 操作令牌信封 `teamEnvelope` / `memberEnvelopes` | 蓝图文档 `{allow,deny}` 开放 slug 集合 | 仅蓝图作者 | `callerEnvelope()` 交集 + `enforceEnvelope()` fail-closed（`packages/runtime/admission/envelope.ts:93-150, 240-256`）；leader 的 shell 令牌另由 `leaderExecEnvelopeOps()` 做 pre-execute 双门（同文件 `:198-222`） | **是** |
| **L4** 成员 I/O 上限 `memberIoCeilings` + `toolBindings[].io` | 蓝图 v4/v5 文档 | 仅蓝图作者 | `compileEffectiveIo()`：`EffectiveIo ⊆ MemberCeiling ∩ ToolRestriction`（`packages/runtime/member-io-policy/src/types.ts:18-140`、`compile.ts:176-206`）；`policyGeneration` 内容哈希 `a5sf1:<sha256:32>`（`compile.ts:76`） | **是** |
| **L5** 模板静态权限 `capabilities.permissions`（allow/ask/deny lane） | 蓝图模板文档 | 仅蓝图作者 | 构造成 static layer facts：`permission-plane.ts:697-719`；被 overlay 决策面与 PR4 决策面读取 | **是** |
| **L6** 成员耐久 overlay（**运行时唯一可写权限层**） | `permission_overlays` 表：`(teamSessionId, memberInstanceId)` + append-only 全量快照 | Leader（`team_grant_permission`/`team_revoke_permission`）、operator（remote `override.mutatePermission`） | 最高 generation 为准：`permission-overlays.ts:141-186`；live 只表达 deny：`overlay-decision.mjs:34-41, 104-127`；PR4 合并面未接线（G2） | **否** |
| **L7** PolicyState（团队运行时治理态） | `policy_states` transition 行；`cells` 由切换调用方给定 | 人类或授权 leader（`switchPolicyState`） | 参与 domain capability policy 解析：`packages/domain/policy/src/resolve.ts:1-45, 190-241`；优先级 `blueprint < policyState < template < templateOverlay < instanceOverlay < humanOverride` | **否**（改**状态**）；**是**（改 `policyStates` 定义） |
| **L8** 单次调用审批 / one-shot grant | approval case + grant（不落权限） | 人（reviewer） | admission 侧限制，永不扩权：编译期固定 `approvedOnce: false`（`product-assembly.ts:1306-1310`，注释见 `:29`） | **否** |

补充事实：

- **不存在“运行时改 L3/L4/L5”的代码路径。** `team_*` 十五个工具里只有两个权限工具（`tools.ts:1675-1676`），
  二者都只写 L6（`tools.ts:1584-1595` 的 `permission.mutatePermission`）。改 L3/L4/L5 只能改蓝图（§2 Q6）。
- **L1/L2 与 L3 是两族不同概念，且代码中不互相换算**：L1/L2 是 “per-rule 效应上界”，
  词汇是 `{operationClass, matcher, maximumEffect}`；L3 是 “操作令牌集合”，词汇是 `{allow, deny}` 的
  开放 slug（`types.ts:270-295` 的 `MutationEnvelope` vs `:303-345` 的
  `BlueprintPermissionMutationEnvelope`；kernel 头的两族说明 `packages/runtime/governance/permission-mutation.ts:1-120`）。
- **L7 的权限效应来自切换时传入的 `cells`，不来自蓝图的 `policyStates` 定义**：
  蓝图解析只接受 `id/description/fields`（`packages/domain/blueprint/src/validate.ts:1505-1569`），
  而 `policyState.set` 把 client 给的 `{stateId, cells}` 直接送进 `switchPolicyState`
  （`packages/runtime/src/plugin/s6-remote.ts:3820-3900`）。故“PolicyState 定义了权限”**在当前代码里**
  是声明性的（G5）；**v6 目标（S3=B 已裁）**是反过来：`cells` 写进蓝图、切换只收状态名
  （`05` §2.8），当前代码尚无该字段。
- **`route: leader` 不属于这八层**：它是“审批/路由”面的声明（`05` §2.12），不是权限层；
  **当前代码没有 `route` 字段**，本节按 v6 目标描述。它**绕过成员执行面**——被截走的调用由
  Leader 用 **Leader 自己的**有效计划代执行，成员的 lane 不参与；因此它是**提权式路由**，
  只在蓝图里声明、运行期不可改（改了就是新团队）。

---

## 2. Q1–Q8 逐条核定

### Q1 权限层级清单

见 §1 表。要补充的只有三点权威性事实：

1. **层级之间不是一张全序表，而是三条轴**：
   - 轴 A（工具调用效应）：L5 静态 lane → L6 overlay，合成规则是**分层 precedence**而非简单交集
     （`packages/runtime/effective-policy/permission-assembler.ts:1-120`：`MemberInstance overlay > Template static > Blueprint baseline`，
     “同层内 `deny > ask > allow`；**匹配到规则的层压过所有更低层**；无匹配则下沉”）。
   - 轴 B（I/O 路径上限）：L4 的成员 ceiling ∩ 工具 restriction（`compile.ts:176-206`），纯交集、只会更紧。
   - 轴 C（capability cell 策略）：L7 参与的分层解析（`resolve.ts:1-45`）。
   三条轴没有统一的“最终有效权限”对象；代码里没有任何函数同时消费三者（grep：`compileEffectiveIo` 不读 overlay，
   `assembleEffectivePermissionPolicy` 不读 `memberIoCeilings`）。
2. **L1/L2 不是运行时作用层，而是“变更许可”层**：它们不出现在任何 per-call 决策的输入里，
   只出现在 `mutatePermission` 的判定链（`service.ts:1170-1200, 1213-1337`）。
3. **“谁可写”只有两个入口**：leader 工具（`tools.ts:1510-1520`，caller 必须是 `instance` 且
   `LEADER_INSTANCE_ID`）与 remote operator（`service.ts:610-636`，`authority.kind === 'operator'` → `human`）。
   `authority.kind === 'member'` 直接 `UNAUTHORIZED_ACTOR`（`service.ts:625-632`）。

### Q2 `permissionMutationEnvelope` 到底是什么

**代码定义（原文引用）**：`packages/domain/blueprint/src/types.ts:303-345`

```ts
/** ... where a MutationEnvelope answers which MUTATION OPERATIONS / exec tokens
 *  may flow, this answers: for one resource matcher, up to which EFFECT may a
 *  Leader EXPAND a member's overlay ... */
export interface BlueprintPermissionMutationEnvelope {
  readonly rules: readonly BlueprintPermissionMutationRule[]
}
```

- 形状：`rules[]`，每条 `{operationClass, matcher, maximumEffect}`；
  matcher 为 `{kind:'exact'|'subtree', path}` 或 `{kind:'fingerprint', fingerprint}`
  （`types.ts:303-345`；解析与类-配对校验 `validate.ts:695-760`：file-class 只许 exact/subtree，
  shell-class 只许 fingerprint，同一 `(operationClass, matcher)` 重复即拒，**空数组合法**）。
- 顶层字段冻结：`schema.ts:195-209`；`schema.ts:212-275` 的注释明确它是
  “the ONE explicit Leader permission-expansion authority carrier”“empty list = no Leader expansion authority”；
  v3 起不再可选（`schema.ts:360`、`validate.ts:1481-1497`）。
- 谁读：治理服务在序列化区内绑定该文档与其静态层（`service.ts:1170-1200`，malformed → `MALFORMED_ENVELOPE`），
  v3 双 ceiling 判定再读一次 （`service.ts:1213-1337`）；生产读取器 `permission-plane.ts:728-739`
  （空 carrier 短路成 `NO_ENVELOPE`，零授权、零 fs 调用）。
- 谁写：**只有蓝图作者**。运行时对它是纯读；`team_grant_permission` 的写入目标是 overlay，不是它。
- 结论：它是**“允许变更范围的声明”**。把它读成“已生效变更清单”会直接推出文档里那批错误表述（§5）。

### Q3 leader 运行时调整的机制

**工具与载荷**：`team_grant_permission` / `team_revoke_permission`
（`tools.ts:1478-1670`）。规则语法闭合：`operationClass ∈ {read,read_image,write,edit,lsp,bash,pwsh}`，
matcher 为 `exact|subtree`（文件路径，服务端在**目标成员有效 workspace** 规范化）或
`{kind:'exec', intent:{tool:'bash'|'pwsh', command, workdir?, run_in_background?, timeoutMs?, sandbox_permissions?}}`
（客户端**不能**自供 fingerprint，服务端规范化为精确执行指纹）（`tools.ts:1344-1400, 1493`）。

**调用载荷**（`tools.ts:1584-1595`）：

```js
const mutationArgs = {
  authority: { kind: 'leader' },
  teamSessionId: ctx.rootSessionId,
  memberInstanceId: targetInstanceId,
  kind: verb === 'grant' ? 'grant_instance' : 'revoke_permission',
  mutationId: `perm-${verb}-${requestToken}`,
  reason, rules,
}
```

**写入位置**：`permission_overlays` 耐久表，键 `(teamSessionId, memberInstanceId)`，append-only 全量快照，
`metadata.generation` 递增、`previousSnapshotId` 成链、派生 `snapshotId = <sid>#<mid>#<generation>`
（`packages/storage/schema/permission-overlay.ts:1-75`、`permission-overlays.ts:141-186, 229-270`）。
提交先于 ack（`service.ts:575-600` 注释与实现；`service.ts:1349-1380` 的 `generation+1` → `overlay.append`，
append 冲突为 `durable-append-conflict`）。

**会不会 bump revision？** 逐项核对：

| 身份 | 是否因 leader overlay 变更而变 | 证据 |
| --- | --- | --- |
| 蓝图 `revision` / `contentHash` | **不变** | 变更链路上没有任何蓝图写入；快照引用 `{blueprintId, revision, contentHash}` 只由 `snapshot.ts` 在解析/绑定时产出 |
| TeamSession 绑定 | **不变** | `rebindBlueprint` 仅 #823 启动修复、且要求同一 `blueprintId`（`packages/storage/repositories/team-sessions.ts:150-215`，唯一调用者 `packages/runtime/src/plugin/host.ts:2573`） |
| `policyRevision`（a5sf `a5sf1:<hash>`） | **不变**（内容材料里没有 overlay 文档） | `compile.ts:136-155` 的材料为 schema/team/member/template/instanceGeneration/blueprintContentHash/authorityRevision/read/write/network |
| `authorityRevision`（`a4:overlay-generation:<n>`） | **变** | `a5sf-governed-realm.mjs:126-146`；生产读取 `host.ts:2290-2323`（`permissionOverlay.latest` 的 generation） |
| 受管工具 binding 的 `authorityGeneration` | **变**（下一个请求边界） | `agent-bindings.mjs:2990-3055`（`refreshAuthorityGeneration` → `dispatcher.revise` 每个受管名，同步批量） |
| 成员 instance 生命周期 | **不变** | 同一链条无 lifecycle 写入 |

**失效点（invalidation）**：generation 前推后，旧 binding / 旧 one-shot grant 的 tuple 与 standing 不一致，
其消费被拒（`agent-bindings.mjs:3000-3010` 注释：“a call holding an older binding/grant does not continue
under the new identity … refuses (GRANT_STALE / consumption refused)”）。注意：该注释里的 `GRANT_STALE`
**不是**本 worktree 中的实现符号（全仓 grep 仅命中这条注释），实现落地的是消费侧 tuple 比对，
引用时不要把它当错误码。

**下一次调用怎么看到**：
1. 请求边界：`prepareAgentForRequest` → `refreshAuthorityGeneration`（`agent-bindings.mjs:3057-3078`）
   读一次 `overlay.latest` 并发布；
2. 每次 pre-execute：`overlayDecision.prepare` 每调用重读 `overlay.latest`（按 generation 缓存），
   只产出 `deny | no-opinion | undefined`（`overlay-decision.mjs:151-291`）；
3. admission 侧只在 `admission.kind === 'allow'` 时咨询该供给器（`packages/runtime/src/plugin/vnext/admission-port.mjs:696-720`）。

**结论**：代码事实与用户在 `02:263-268` / `04:166` 的裁定一致——leader 在信封内的持久化调整
**不产生新 revision / 新 plan 文件 / 新团队 / 新会话**，它就是“已生效的 leader 运行时权限变更”。
`03:154-155/169/170` 与 `PR-BODY:115` 的相反表述属于**文档遗留**（§5 3–6 条）。

### Q4 `policyStates` 与权限的关系

- **定义**：TeamSession 级运行时治理态；蓝图只声明 `id/description/fields`（`validate.ts:1505-1569`），
  根会话把它并进闭合集合 `['default', ...bound.policyStates.map(s => s.id)]`（`root.ts:4645-4647`；remote 同形 `s6-remote.ts:3820-3900`）。
- **切换**：`switchPolicyState` 拒绝成员 actor 与成员作用域迁移（`UNAUTHORIZED_TRANSITION`）、
  闭合集合校验、对已提交态 no-change、`entryId` 确定性 `ps-<state>-<n>`、commit-before-ack
  （`packages/runtime/governance/service.ts:490-570`）。
- **是否改变权限**：**会，但只在 capability cell 轴**。`P_TeamResolved = Resolve(Blueprint, MemberTemplate, PolicyState, TemplateAutonomyOverlay, InstanceAutonomyOverlay, ExplicitHumanOverride)`，
  PolicyState 层可锁定/抑制 autonomy overlay（“stored but suppressed”，永不 deny、永不超过 human override）
  （`packages/domain/policy/src/resolve.ts:1-45, 117-127, 190-241`：`reason: 'policyStateLocked'`）。
- **优先级**：`blueprint < policyState < template < templateOverlay < instanceOverlay < humanOverride`
  （同文件头部冻结说明；`effective-config-view.ts:500-560` 显示 autonomy lane 被 PolicyState 抑制、
  human override 为 `pending_next_boundary`）。
- **与 L6 overlay 的关系**：`policyStates` **不参与** Alpha.3 逐调用权限决策，也**不影响** a5sf 编译 lane
  （`switchPolicyState` 不 bump `permission_overlays.generation`；`compile.ts` 不读 policyStates）。
  因此把“切换 PolicyState”当成“改成员工具权限”是错的，反之亦然。

### Q5 `teamHardEnvelope` / `teamEnvelope` / `memberEnvelopes` / 模板 lane 的合并顺序与冲突胜者

- **`teamHardEnvelope` 不在运行时合并序列里。** 它在 v3 是“变更许可”的第二个上界，
  与 leader 自己的 carrier **分别求值、从不合并**：`tools.ts:1493` 原文
  “BOTH authority ceilings — the Team's teamHardEnvelope and the Leader's own carrier,
  evaluated separately and never merged”；实现 `service.ts:1213-1337`。
- **`teamEnvelope` ∩ `memberEnvelopes`**：`callerEnvelope()` 用团队 allow 起步，去掉 team deny /
  template deny，member 还需在 template allow 内（leader 仅在该模板有条目时同样收窄）
  （`admission/envelope.ts:93-150`）；越界 → `ENVELOPE_OUT_OF_BOUNDS`（同文件 `:240-256`）。
  **fail closed：缺 `teamEnvelope` = 空集**（`:194-196` 注释 + 实现）。
  leader 的 shell 双门另取 `leaderExecEnvelopeOps()`，只认 `bash`/`pwsh` 两令牌，且**不**受 instance overlay 影响
  （`:198-222`）。
- **模板 lane vs overlay**：分层 precedence，见 Q1 轴 A 的引用。**冲突胜者是“匹配到规则的更高层”，
  同层内 `deny > ask > allow`，无规则则下沉**；不是“取更紧者”。后果：按 assembler 的规则，
  overlay 的 `allow` 理论上能压过模板的 `deny`——**这条在 live 路径上不可达**，因为 live 只表达 deny（G1）。
- **与 L4 的交集**：`EffectiveIo ⊆ MemberCeiling(member) ∩ ToolRestriction(member, tool)`，
  这里才是“只会更紧、取交集”的语义（`compile.ts:176-206`）。

### Q6 什么必须“停下、改蓝图、开新团队”——可判定判据

以下判据全部有实现落点；未命中的权限调整不需要停下。

| 判据 | 判定点 | 拒绝点 / 错误码 | 语义 |
| --- | --- | --- | --- |
| 想超出 L2 扩张上界 | `classifyPermissionRise` + ceiling judge | `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT`（`permission-mutation.ts:166-215`；`service.ts:1213-1337`） | 终止拒绝，零写入；“需要更高授权”是拒绝，不是 pending |
| 想超出 L1 团队硬上界 | 同上，独立求值 | 同上 | 同上 |
| 生效前后依赖未注入的低层事实 | ceiling judge 的 effect context | `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` | 未知永不冒充 deny |
| 想改 L3 操作令牌信封 | — | **无实现**（无工具写、无 remote handler 写） | 只能改蓝图 |
| 想改 L4 `memberIoCeilings` / `toolBindings[].io` | — | **无实现** | 只能改蓝图；且 a5sf 在**下一次 mount** 才编译出新 `policyGeneration` |
| 想改 L5 模板静态 lane | — | **无实现** | 只能改蓝图 |
| 想改 `policyStates` **定义**（id/fields） | 根闭合集合来自 bound blueprint（`root.ts:4645-4647`） | **无实现** | 只能改蓝图（改“当前态”则不需要，见 L7） |
| 想改 `quotas` / `capabilityPolicy` | — | **无实现**（配额只在创建前校验：`activation/checks.ts:482`、`root.ts:1371-1392`） | 只能改蓝图 + 新团队 |
| 想换 `blueprintId` 或换内容（contentHash） | 绑定快照不可变；`rebindBlueprint` 只在 #823 启动修复、且须同一 id（`team-sessions.ts:150-215`） | — | **必须开新团队** |
| 目标成员无耐久行 / 已 DISPOSED | `tools.ts:1493` 描述 + 目标校验 | typed refusal（零写入） | 不是“改蓝图”问题，是目标非法 |
| actor 不是 leader/operator | `service.ts:610-636` | `UNAUTHORIZED_ACTOR` / 工具侧 `TEAM_TOOL_PERMISSION_NOT_LEADER`（`tools.ts:1510-1520`） | — |
| lane 未接线 | `service.ts:600-612` | `NOT_CONFIGURED`（`permission-lane-absent`） | — |
| 自己不可自授但部署可裁决的抬升 | A4-PR5 提案机 | `changed:false, reason:'mutation-proposal-pending'`（零写入，须复核后重投同一 mutation，`tools.ts:1493`） | 注意：**提案也永不越过 ceiling**（“no approval case can widen a ceiling”） |

一句话判据：**只要目标调整能表达成“对某成员 overlay 的某 (operationClass, matcher) 的 effect 变更，
且新 effect ≤ L2（v3 还要 ≤ L1），并且不涉及任何 L3/L4/L5/L7 定义或配额，就属于运行时变更；
其余一律停下改蓝图；改的是 `blueprintId`/内容哈希则必须开新团队。**
另外，L2 的 matcher 只支持 file-class `exact|subtree` 与 shell-class `fingerprint`
（`validate.ts:695-760`），**没有 tool-level `any` matcher**——所以“给某成员放开整个 `write` 工具”
无法在运行时完成（G3）。

### Q7 缺口清单

详见 §4。核心三条：live 只表达 deny（G1）、PR4 合并决策面无生产消费者（G2）、
L2 carrier 无法表达 tool-level 授权（G3）。

### Q8 设计与代码的矛盾

详见 §5，共 9 条，含原文行号与代码事实。

---

## 3. 运行时变更的完整序列（leader 工具调用 → 成员下一次看到）

以 `team_grant_permission`（收窄，或信封内放宽）为例：

| # | 步骤 | 代码点 | 持久化点 | 失效点 |
| --- | --- | --- | --- | --- |
| 1 | 工具入口：caller 必须 `instance` 且 `LEADER_INSTANCE_ID` | `tools.ts:1510-1520` | — | 失败即 `TEAM_TOOL_PERMISSION_NOT_LEADER` |
| 2 | lane 未接线则零写入退出 | `tools.ts:1520-1530` | — | `TEAM_TOOL_PERMISSION_UNWIRED` |
| 3 | 构造 `mutationArgs`（`authority:{kind:'leader'}`、`kind`、`mutationId`、`rules`） | `tools.ts:1584-1595` | — | — |
| 4 | 治理服务：lane 配置 → actor 闭包 → `parsePermissionMutation` 结构校验 | `service.ts:600-660` | — | `NOT_CONFIGURED` / `UNAUTHORIZED_ACTOR` / `MALFORMED_MUTATION` |
| 5 | 序列化区内读 overlay 头（`latest`）、`expectedGeneration` CAS | `service.ts:1137-1160` | — | `GENERATION_CONFLICT` |
| 6 | 读绑定蓝图的 L2 carrier + 静态层事实（fresh，无缓存） | `service.ts:1170-1200`；`permission-plane.ts:380-470` | — | `MALFORMED_ENVELOPE` |
| 7 | `planPermissionMutation` 分类 rise（扩张/收紧/无变化） | `permission-mutation.ts:1432-1610` | — | `EFFECT_CONTEXT_UNAVAILABLE`；`changed:false, reason:'no-change'` |
| 8 | v3：L1 与 L2 分别求值的 ceiling judge | `service.ts:1213-1337` | — | `AUTHORITY_CEILING_INSUFFICIENT` |
| 9 | 生成完整快照（`generation+1`、`previousSnapshotId`、provenance actor/mutationId/clock/reason）并 append | `service.ts:1349-1380`；`permission-overlays.ts:141-186, 229-270` | **是**：`permission_overlays` 新行 | append 冲突 → `durable-append-conflict` |
| 10 | 返回 `{changed, snapshot}`（commit-before-ack） | `service.ts:600-604` | — | — |
| 11 | 下一请求边界读 generation 并发布到受管 binding | `agent-bindings.mjs:2990-3078` | 内存 binding 状态（`revision+1`） | 未变则零动作；旧 binding/grant 的消费被拒 |
| 12 | 每次 pre-execute 重读 `overlay.latest` | `overlay-decision.mjs:151-291` | 仅按 generation 的内存缓存 | 不可解码的 carrier 抛错（`viewOf`） |
| 13 | admission allow 时应用 deny 限制 | `admission-port.mjs:696-720` | — | 供给器返回 `deny` 即拒 |
| 14 | （a5sf 受管行）下一次 mount 读 generation → `a4:overlay-generation:<n>` → 新 `a5sf1:<hash>` | `host.ts:2290-2323`；`compile.ts:136-155` | 编译产物（mount 期） | 旧调用 `policyRevision` 不匹配 → `STALE_POLICY_REVISION`（`compile.ts:184-206`） |

要点：
- **步骤 11 是“下一次调用看到”的真实机制**：generation 前推 → binding 全部 revise。
  这意味着任何 overlay 变更（哪怕只是放宽一条没人用的规则）都会让旧 grant 失效并要求重新准入——
  这是“不会悄悄沿用旧授权”的证据，也是“放宽不生效”的代价来源。
- **没有第 15 步“重建 TeamSession / 重编译蓝图”**。代码里不存在该路径（Q3 表）。
- **没有任何“换 PTY 会话”的步骤**：`planDigest` 在 runtime 全仓无命中（grep），
  `03:36-38/169/170` 描述的 plan 代际换会话属于未实现设计，不是当前事实。

---

## 4. 缺口表

| # | 缺口 | 证据 | 风险 | 本轮必修 |
| --- | --- | --- | --- | --- |
| G1 | live overlay 只表达 `deny`；耐久 `allow`/`ask` 不扩权 | `overlay-decision.mjs:34-41`（“A durable ALLOW can never widen the compiled lane, and a durable ASK is not turned into a deny”） | 文档承诺的“leader 运行时放宽下一次生效”在 shipped 产品里**不成立**；只有收窄成立 | **是**（至少改口径） |
| G2 | PR4 合并决策面 `TeamPermissionPlane.decisions` 无生产消费者 | `root.ts:909-912` 声明；grep `permissionPlaneRef.current.decisions` 仅命中 3 个测试文件（`a3p4-pr4-production-entry-regression.test.ts`、`a3p4-permission-lifecycle-e2e.test.ts`、`a4p7-live-descendant-authority.test.ts`） | 完整 allow/ask/deny 合成只在测试世界成立 | **是** |
| G3 | L2 carrier 无 tool-level（`any`）matcher，只能精确 path / exec fingerprint；当前代码按 file-class / shell-class 分（**v6 目标**改由 `constraintMethod` 决定合法 matcher 种类，`05` §2.7.5） | `validate.ts:695-760`；`types.ts:303-345` | “放开某成员整类工具”无法运行时完成，必须改蓝图，但文档未点明 | **已裁（S2）**：`any` 仍不加（它是通配，等于放弃坐标）；但“进程类只准 `fingerprint`”这条**单独的限制**已放开为 `exact`/`subtree`/`fingerprint`——它的唯一理由是执行效果当时无法约束，现由 `05` §2.14 编译的 `exec` + 逐调用闸门承担。v6 里“这个成员能用 `git` 这一类命令”第一次能在信封里写出来 |
| G4 | `teamHardEnvelope` 的 `rules: []` 是合法“已声明空”，与 absent（v1/v2）语义不同 | `permission-plane.ts:741-760`（三态 `absent/declared/unavailable`） | 误把 `[]` 当“无硬上界”会直接扩权 | 否（代码已 fail-closed，文档需注明） |
| G5 | PolicyState 的 `cells` 由切换调用方给定，蓝图只声明 id/description/fields（当前代码） | `validate.ts:1505-1569`；`s6-remote.ts:3820-3900` | “PolicyState 定义权限”在蓝图层面不可审计（值来自 client） | **已裁（S3=B）**：`policyStates[*].cells` 写进蓝图，只准 `locked` / `{kind: deny}`；切换接口只收状态名，带 `cells` 的请求拒绝（`05` §2.8）。**代码尚无该字段**，属 P0 实现义务 |
| G6 | overlay 变更的审计载体只有快照 `metadata`（actor/mutationId/timestamp/reason），无第二套 audit/event 汇聚点 | `permission-overlay.ts:1-75`；`service.ts:575-600` | 有 provenance、无独立审计流；跨成员变更无汇总视图 | 否（可后续） |
| G7 | **当前代码**：`governedAuthorityReference` 把 **overlay generation** 填进 `instanceGeneration`（`instanceGeneration: generation`） | `a5sf-governed-realm.mjs:126-146`；消费方当作成员实例代际（`compile.ts:110-116` 的 `MEMBER_GENERATION_STALE`） | 两个“代际”语义混用，未来引入真正 instance generation 时会撞车 | **本轮拆（S4=B，已裁）**：`instanceGeneration` = 成员实例创建次数，overlay `generation` = 权限变更次数。迁移与双读过渡（`legacy-generation-reuse`）见 `03` P6；代价是指纹材料变化 → 已持久化版本号/缓存键失效一次 |
| G8 | L2 覆盖率判定的 matcher 空间与 L6 规则空间必须同基；file 类要求服务端在**目标成员 workspace** 规范化 | `permission-plane.ts:721-739` 注释；`tools.ts:1493` | cwd 变化导致同一规则换 key，覆盖判定漂移 | 否（已有处理，需测试） |

另记两条**非缺口但易误读**的事实：
- `permissionMutationEnvelope` 的对偶 `EXPANSION_OUTSIDE_ENVELOPE` 已成为“无生产者”的历史码
  （`permission-mutation.ts:166-215` 注释：producer 在 A4-PR7 §7.5 被删除，码保留在冻结 wire 词汇里）。
  读代码时不要以为还有一条独立的“信封外扩张”拒绝路径——现在由 `AUTHORITY_CEILING_INSUFFICIENT` /
  `EFFECT_CONTEXT_UNAVAILABLE` 承载。
- 冻结 Architecture（`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1448-1450`）
  的层级词汇是 “Blueprint envelope / MemberTemplate envelope / PolicyState envelope”，
  **全文没有** `permissionMutationEnvelope` / `teamHardEnvelope`。这两个概念是 Alpha.3/4 的新增，
  代码有、冻结文档无——属于文档权威序里的正常演进，但引用时不能说“Architecture 已定义”。

---

## 5. 对 02 / 03 / 04 / PR-BODY 的建议修正（不修改文件）

| # | 原文位置 | 原文（摘） | 建议口径 | 代码事实 |
| --- | --- | --- | --- | --- |
| 1 | `02-POLICY-MODEL.md` §5.2（旧引 `:254`；已按建议修正） | “∩ 已生效的 leader 运行时变更（`permissionMutationEnvelope` 内、**已持久化 revision**）” | 已落地：现文写“最高 `generation` 快照、**没有 revision 概念**”（`02` §5.2） | overlay 无 `revision` 字段，只有 generation：`permission-overlay.ts:1-75` |
| 2 | `04-OPEN-QUESTIONS.md:146` | 同上一句 | 同上 | 同上 |
| 3 | `03-MIGRATION-AND-ACCEPTANCE.md:165-166`（已按建议改写） | “复用既有 **policy revision 通道**…收窄后**同一会话不被复用**（代际变化）、事实里能看到 binding 身份与**新 revision**” | 已落地：overlay 变更走**耐久 overlay generation** 通道（不是 a5sf 的 `policyRevision`）；代际前推后受管 binding 被 revise、旧 grant 消费被拒；a5sf 的 `policyRevision` 只在下一次 mount 才重算；**不允许**声称换会话 | `agent-bindings.mjs:2990-3055`；`compile.ts:136-155`；无会话替换实现 |
| 4 | `03:192`（A3 行，已按建议改写） | “下一次调用使用**新 plan**；旧会话不再接收命令；事实里 **digest 变化**” | 已落地：下一次调用 overlay deny 生效、受管 binding 换 `authorityGeneration`；**无 plan/digest 概念**（`planDigest` 全仓未实现） | grep `planDigest`/`laneSource` 在 `packages/runtime` 零命中 |
| 5 | `03:193`（A4 行，已按建议改写） | “下一次调用**新会话**” | 已落地：权限变更路径不存在“新会话”；若指 PTY 换会话，属未实现设计 | 同 #3 |
| 6 | `PR-BODY.md` §4 P6 行（旧引 `:115`；已按建议改写） | “收窄后**换会话**、事实含工具身份与**新 revision**” | 已落地：现文写“overlay `generation` 前推、受管 binding `revise`；**不换会话**、无新 revision” | 同 #3 |
| 7 | `02` §5.2（旧引 `02:244-266`；已按建议修正） | “**有效策略 = static ∩ runtime overlay**” | 已落地：有效策略由**分层 precedence** 合成（overlay > template static > blueprint baseline；同层 deny>ask>allow；匹配层压过低层），I/O 轴上才是交集（⊆ member ceiling ∩ tool restriction） | `permission-assembler.ts:1-120`；`compile.ts:176-206` |
| 8 | `05` §2.13（旧稿 `05:383-388`；本轮 05 已改写） | “仓库**已有 policy revision 通道**（`policyRevision`、`assertRevisionCurrent`…）” | **已在 05 本轮改写中消除**：现 §2.13 把 a5sf `policyRevision`（`a5sf1:<hash>`、`STALE_POLICY_REVISION`）与 Alpha.3/4 overlay `generation` 列为**两条通道**，明确“不是同一条通道”（`05` §2.13 表） | `compile.ts:76, 184-206`；overlay 无同名概念 |
| 9 | `03:37` 表格 | 事实里加 `planDigest` 与 `laneSource`；plan 缓存按代际 | 标为“未实现设计”，当前 facts 只有 `policyRevision`/`policyGeneration` | `admission-port.mjs:373,703,755,865,936,987,1033,1051`；`centre-install.mjs:134` |

**已被用户裁定、且与代码一致、无需改动的文本**（供引用，避免二次返工）：
`02` §5.2（旧引 `02:263-268`；现文为“不是蓝图修订、不产生新 revision/新 plan 文件/新团队或新会话”）、
`04:166`（同一裁定）。这两处是**正确表述**，`03`/`PR-BODY` 遗留的相反措辞应以它们为准。

---

## 6. 需要测试或用户裁决的 5 项

1. **G1/G2 的产品口径**：shipped 产品里 leader 运行时只能“收窄、不能放宽”。
   是接受“运行时放宽仅在下一次 mount 生效（a5sf 通道）+ 需要接线 PR4 决策面”，
   还是接受“运行时放宽本轮只做到 deny 面、放宽一律改蓝图”？——影响 `02` §5.2 的表述边界。
2. **G3（已裁）**：`any` 不加；进程类 matcher 放开为 `exact`/`subtree`/`fingerprint`，使“放开某成员某类命令”可在运行时完成（`05` §2.7.5）。
   现状必须改蓝图，文档需明写。
3. **G5（已裁 S3=B）**：`policyStates[*].cells` 改为来自蓝图（闭合、可审计），切换只收状态名；
   当前代码是 client 每次给定 `cells`，故这是 v6 的 P0 实现义务，不是现状描述。
4. **G7（已裁 S4=B，本轮拆分）**：把 `instanceGeneration`（成员实例创建次数）与 overlay `generation`
   （权限变更次数）拆开，**不是**登记为已知复用。迁移与双读过渡见 `03` P6（`legacy-generation-reuse`）；
   仍需一次实机测试证明：leader grant 后 overlay generation 前推但 `instanceGeneration` 不变，
   且旧调用按 `STALE_POLICY_REVISION` 拒绝。
5. **步骤 11 的代价**：任意 overlay 变更都会 revise 全部受管 binding 并让旧 grant 失效。
   需要一次测试确认：一个“规则集相同”的重放（`changed:false, reason:'no-change'`）
   **不会**前推 generation、**不会**触发 revise（否则每次重投都会打断进行中的调用）。

---

## 附：本文件用到的关键实现点索引

- 蓝图字段与类型：`packages/domain/blueprint/src/schema.ts:195-209, 212-275`；
  `types.ts:270-295, 303-345`；校验 `validate.ts:655-760, 1481-1497, 1505-1569`。
- 权限变更内核：`packages/runtime/governance/permission-mutation.ts:1-120, 166-215, 438-468, 625-695, 1257-1431, 1432-1610`。
- 治理服务：`packages/runtime/governance/service.ts:490-570, 575-660, 1137-1400, 1213-1337, 1349-1380`。
- 生产读取器：`packages/runtime/src/plugin/permission-plane.ts:199-236, 380-470, 697-760, 800-899`。
- 执行面：`packages/runtime/admission/envelope.ts:93-150, 198-256`；
  `packages/runtime/src/plugin/vnext/overlay-decision.mjs:34-41, 104-127, 151-291`；
  `admission-port.mjs:679-720`。
- 代际发布：`packages/runtime/src/plugin/vnext/agent-bindings.mjs:687-700, 2990-3078`；
  `packages/runtime/src/plugin/live/a5sf-governed-realm.mjs:126-146`；`host.ts:2290-2323`。
- 存储：`packages/storage/schema/permission-overlay.ts:1-75`；
  `packages/storage/repositories/permission-overlays.ts:141-186, 229-270`。
- 策略解析：`packages/domain/policy/src/resolve.ts:1-45, 117-127, 190-241`。
- 工具面：`packages/tools/src/tools.ts:1344-1400, 1478-1520, 1584-1595, 1675-1676`。
