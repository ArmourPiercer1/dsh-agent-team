# Issue #849 — 运行时权限扩张的「可执行性」门：复核、归因更正与修复方案

- **状态**：方案（PLAN ONLY）。**本文件对应的代码尚未实现**，`packages/**` 未因 #849 改动一行。
- **来源**：owner 2026-12-07 离线前的批量核查指令（"对任意 member 的任意工具做 I/O 管制"），以及本轮对授权面与 IO 面的交叉核对。
- **关联**：issue #849（本方案的缺陷本体）、#855（`ToolRestriction(member, tool)` 无 authoring carrier，是同一族缺陷的**作者面**）、`PER-TOOL-IO-SCOPE-PLAN.md`（#855 的修复计划）、round-185 Fix A（同一族缺陷的**蓝图编译期**先例，`MEMBER_ASK_UNENFORCEABLE`）。
- **与 owner 指令的关系**：owner 要求"影响较大的问题先制订方案"。本条需要新增一条运行时端口并改变一条用户可见结果（提案待审 → 立即拒绝），属于该口径，因此**先出方案、不动代码**。

---

## 1. 现象（observed）

Leader 通过 `team_grant_permission` 给某成员扩一条 `allow` 规则：

1. 该扩张在 `permissionMutationEnvelope` / `teamHardEnvelope` 上无覆盖 → 被判 `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT`；
2. A4-PR5 起，这个拒绝**不再抛出**，而是被转换成一条耐久审批提案（`service.ts:1305-1326` 的 catch → `runApprovalAsk`），Leader 拿到的结果是 `changed:false` + `reason:"mutation-proposal-pending"`；
3. 提案的指派审批者（`reviewRouting`/`reviewAuthority`）在成员目标上就是 Leader 自己（spec §9.2/§9.3，**按设计**）；
4. 审批通过后规则**真的写进**该成员的耐久 overlay；
5. 之后该成员调用该工具，`admission.ts:560-585` 的 lane 判定先返回 `deny`（`LANE_DENY`），**overlay 根本没被咨询**（`invocationFactsOf` 的注释原文：`absent when the lane refused first`）→ 调用被拒。

净效果：**一次合法的、走完整审批流程的授权，最终对这个成员的这次调用完全没有作用**，而且从第 2 步的返回值看不出这一点。

## 2. 归因更正（这一条很重要，避免修错地方）

本轮最初把根因写成"`authorityEnvelopeAst` 没有参与计价"。**这个归因是错的**：`authorityEnvelopeAst` 只用于审计（`proposal-store.ts:167-186`），不参与任何裁决。

真正的机制是**两个互不相交的平面**：

| 平面 | 由什么编译 | 在哪裁决 | 谁能改 |
| --- | --- | --- | --- |
| **权限 overlay 平面** | 成员的模板 `capabilities.permissions.{allow,ask,deny}` + 耐久 overlay 规则（`permission-plane.ts:697-717` 的 `buildStaticFacts`） | `permission-plane.ts` 的 mutation/ask 路径 | Leader（`team_grant_permission`），走治理 mutation + 审批 |
| **IO/admission 平面** | `memberIoCeilings[]`（每 template）+ `toolBindings[]`（Team 级单条）（`product-assembly.ts`） | `admission.ts` 的 `judgeBindingLane`（`LANE_DENY`） | **谁都改不了**：运行时只有 allow/ask/deny overlay（`tools.ts`），没有 lane 写面 |

`grant_instance` 计价时读的两份文档是 `{teamHardEnvelope, permissionMutationEnvelope}`（`permission-plane.ts:1046-1082`），**`memberIoCeilings` 在整个 `packages/runtime/governance` 里出现 0 次**。而发货的 `docs/trial/trial-team.v5.yaml` 里这两个 envelope 都是 `{rules: []}`、`memberIoCeilings` 是真实有内容的（`:208-215`）—— 于是：

> **只要不显式写 envelope，每一次 overlay 扩张都是"Leader 可提案、自己可批、必commit、必不可执行"。**

这不是"少了一道校验"，而是**审批仪式在为一个不可能生效的写入背书**。

## 3. 与 #855 的关系（不同面，别合并修）

- **#855** = 作者面缺 carrier：想在蓝图中给"某 member 的某工具"指定 IO 范围，没有字段可写。
- **#849** = 运行时面缺一致性：overlay 的 allow 与 IO 的 lane 分属两个平面，扩张时不校验交集，导致"授权成功但永不生效"。

只修 #855 不会修好 #849（overlay 仍可写进任何 lane 之外）；只修 #849 也不会给出 per-tool 的 IO 作者面。两者修好之后，才谈得上 owner 要的"任意 member、任意工具、任意 I/O 范围"。

## 4. 需要 owner 裁决的三点（本方案的 GO/NO-GO）

**D1（语义，必须裁决）**：一个不可执行的扩张，应该——
- **(A) 提案期直接拒绝**：在 `service.ts` 把 insufficient 转成提案**之前**先算"可执行性"，不可执行就原样抛 `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT`，理由改写为"该规则落在目标成员的 IO 车道之外，任何审批都不会让它生效"。优点：零耐久垃圾、零误导；缺点：如果 owner 认为"先记录、以后换蓝图再生效"是合法用法，这就堵掉了一条路（但 overlay 绑的是 member instance + 已绑蓝图内容哈希，换蓝图会重建成员，所以这条路本来不存在）。
- **(B) 照旧提交，但在结果与 pending 行上加 `enforceable: 'no' | 'yes' | 'unknown'`**：纯增量信息，不改任何裁决。优点：零行为变更、可立刻落地；缺点：耐久里继续堆积永远不会生效的规则，operator 仍然要读到这个字段才知道。
- **(C) 自动收窄到 lane 的交集**：把扩张裁成车道允许的部分再提交。**本方案不推荐**：它让"授权"变成一个静默改写请求内容的动作，违背"授权即授权、拒绝即拒绝"的既有姿态。

**建议 = (A) + (B) 的组合**：默认 (A)；`enforceable` 字段作为 (A) 的返回值补充（拒绝时 `no`，可执行时 `yes`，读不到 lane 时 `unknown` 且**不**拒绝，只标注）。这正是 round-185 Fix A 的姿态（不可执行的 ask 在编译期就拒），只是换到了运行时。

**D2（权限归属）**：可执行性判定的输入是"目标成员的已编译 IO 车道"。它由 `product-assembly` 在装配时算出，**目前没有运行时读口**。要新增一条**可选端口**（暂名 `kernelCeiling`），签名与现有 `staticLayers`/`permissionEnvelope` 同形：`(teamSessionId, memberInstanceId) => Promise<CompiledLane | undefined>`，`undefined` = 读不到（此时**不得**充当拒绝理由，按 (B) 记 `unknown`）。端口缺省（未接线）时必须保持今天的字节行为 —— 这一条与 A4-PR7 §7.5「unwired lane 不得静默放行」不冲突，因为这里缺的不是"上界"，而是"额外的可执行性事实"。

**D3（审批路由）**：成员目标的扩张，审批人 = Leader 自己（spec §9.2/§9.3 的既定设计）。若采纳 (A)，自审提案在成员目标上基本消失（不可执行的当场拒绝、可执行的直接 commit 无需提案？——**注意**：可执行的扩张仍需提案，因为它仍在 envelope 之外）。请 owner 确认：成员目标的扩张**是否允许 Leader 自审通过**。今天的行为是"允许，且这是唯一路径"，并且 `reviewRouting` 可以让它路由给别人——但发货蓝图没有配 `reviewRouting`，所以实践中就是自审。

## 5. 实施步骤（D1=(A)+(B) 的前提下）

**P0（探测，GO/NO-GO，不改代码）**
- 在一个 `packages/runtime/test` 世界（`a4p7-ceiling-world-helpers.ts` 已有装配器）里构造：v5 蓝图、`memberIoCeilings` 只 allow `/work/**`、envelope 空、Leader 对同成员 grant `allow write /etc/passwd`。断言今天的行为 = `mutation-proposal-pending` → 审批 → commit（复现 #849）。
- 探测"车道读口"是否已有可用实现：`product-assembly` 的编译产物在一次装配后是否以任何**公开**形式可读（若需要新增导出，记录它属于 plugin 自有包，不触上游）。
- **产出**：能复现的 RED 测试 + 一句结论"能否在不新增导出的前提下拿到 lane"。

**P1（端口 + 判定内核，纯函数）**
- 新内核函数 `assessGrantEnforceability(risingRegions, compiledLane)`：对每条 `rising` 且 `risenEffect === 'allow'` 的区域，判断它是否**至少有一个点**落在 lane 的 allow 内。
  - 完全落在 allow 之外 → `unenforceable`
  - 部分重叠 → `partially-enforceable`（按 D1，**不拒绝**，只标注；拒绝部分重叠会破坏正常用法）
  - `ask`/`deny` 的 rise 是**收窄**，恒 `enforceable`（不需要判定）
  - 区域与车道语法不可比（例如 exec fingerprint vs 路径）→ `unknown`
- 单测覆盖 4 种判定 + "unwired 端口时恒 `unknown` 且不拒绝"。

**P2（接线 + 转换点）**
- `packages/runtime/governance/service.ts:1305-1326` 的 catch：在 `runApprovalAsk` 之前插入判定；`unenforceable` → 原样抛 insufficient（新 `problem: 'grant-unenforceable'` + `detail` 点名 lane 来源与作者修法）。
- `packages/runtime/src/plugin/permission-plane.ts` 新增 `kernelCeiling` 读取器（复用 `readFresh` 的 drift-validate 语义）。
- 结果带上 `enforceable`（`src/plugin` 的返回值类型 + `packages/tools` 的 `team_grant_permission` 结果透传）。
- **不迁移账本**：`mutation-proposal-pending` 的历史行保持可读。

**P3（文档/披露）**
- `docs/plans/active/alpha5-sandbox-first/` 与 `docs/trial/TRIAL-REPORT.md` §0.5 各一行，说明"grant 不等于生效"的边界今天是否已经关闭。

## 6. 明确不修（避免冒充）

- `memberIoCeilings` 仍然**只能按 template**（#855），本轮方案不动作者面。
- 已经提交进耐久 overlay 的规则**不会被清理**（若采纳 (A)，只是不再新增）。
- `team_request_control` 与文件写 intent 的既知缺口（round-191 §(9)）不动。
- 任何需要改上游以取得 lane 面的路径 = `CORE_SEAM_BLOCKER`，本方案假定不需要（P0 负责证伪这一点）。

## 7. 成本与风险

- 触点：`packages/runtime/governance/service.ts`（转换点）、`packages/runtime/src/plugin/permission-plane.ts`（读口）、`packages/runtime/src/plugin/host.ts`（接线）、`packages/tools`（结果透传）+ 1 个新内核文件 + 测试。全部 plugin 自有，`CORE PATCH BUDGET = 0` 不受影响。
- 用户可见行为变更：**有**（(A) 会把"提案待审"变成"立即拒绝"）——这正是需要 owner 裁决的原因。
- 回归风险最高处：`a4p5-permission-mutation-proposal.test.ts` / `a4p7-ceiling-*` 系列，它们钉的正是 catch 分支的形状；P2 必须先跑这三组再用全量门禁。
