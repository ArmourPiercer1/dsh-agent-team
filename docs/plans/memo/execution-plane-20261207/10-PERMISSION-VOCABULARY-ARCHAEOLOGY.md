# 10 · 权限词汇考古：S6「有效权限合成算法」与 S11「operationClass 是否还有必要」

- **性质**：考古备忘录（architecture archaeology memo），非执行计划、非需求来源。
- **目的**：回答两个被反复重开的已决问题，并给出原文与代码的双重证据：
  - **S6**：有效权限的合成算法到底是什么？「运行时权限变更覆盖蓝图」这句话最早在哪、覆盖到什么粒度、朝哪个方向？
  - **S11**：`operationClass` 从哪来、今天是什么闭集、谁在消费它、在 v6 的 `(member, tool)` 表达下还剩什么不可替代的用途？
- **方法**：只读。`git log -S` 定首次出现；文档按 `AGENTS.md` 权威序引用；代码引用当前 HEAD 的行号。凡无证据处写「未找到」，不推测。
- **基准**：worktree HEAD = `25f46f91f`（2026-12-08），`docs/plans/memo/execution-plane-20261207/` 当期提案集。
- **文档日期约定**：冻结文档以其自身 `日期` 字段为准（Architecture = 2026-08-29），不以 `git log` 的归档搬运提交为准（三份历史文档在同一 commit `b5c8d1dab` 2026-10-07 被移入 `finished/`/`paused/`，那是搬家不是写作）。

---

## 0 结论

### 0.1 S6（≤5 行）

1. **正确语义不是交集、不是并集，是「按具体操作坐标（工具 + 资源 matcher）分层取胜」**：自高层向低层检索，**第一个含有匹配普通规则的层决定该操作的结果**；同层内 `deny > ask > allow`；无匹配则下沉。
2. 覆盖粒度是**单个具体操作点**，不是整条规则集、也不是整个 cell——ADR-001 §2.8 明写 *"do not use whole-cell winner-takes-all resolution"*，且明写 *"There is no 'most-specific matcher wins' rule"*。
3. 方向对普通规则是**双向**的：更高层既可收紧，也可**依法放宽**更低层的普通 `deny`（invariant 34；`docs/contracts/g3-report.md:110-112` 有 15×5 矩阵证明）。
4. 交集只存在于**另外两条轴**：stage-2 的 `P_externalHard ∩ P_capabilityExists`，以及 L4 的 `EffectiveIo ⊆ MemberCeiling ∩ ToolRestriction`；二者都是外层封顶，不参与效应轴的层级裁决。
5. 最早出处 = **`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md` §19.6（文档日期 2026-08-29，`:1493-1513`）**：给出六层 `Resolve(...)` 顺序并明令禁止把各层 materialize 成不可逆单调限制；**最早把「分层取胜 + 可放宽」写成可执行断言的**是次日 `docs/contracts/g3-report.md:102-125`（2026-08-30，contracts v1 冻结记录）。

### 0.2 S11（≤5 行）

1. **引入**：`d68f9a103`（2026-10-01，Alpha.3 PR3）首次引入，作为 §6 变更信封 `{operationClass, matcher, maximumEffect}` 的**主语坐标**；一周后 `b3c6e8492`（2026-10-07，Alpha.4 PR1）把它以 **alias** 方式带进蓝图 v3 的 `teamHardEnvelope`（"one grammar, two documents"），**没有第二次设计决策**。
2. **今天的闭集不是一个，是四套词汇表**：权威文档 7 个工具名（`authority-envelope.ts:90-98` ← `schema.ts:437-445`）；mutation kernel 的 `'fs'|'exec'` 分类（`permission-mutation.ts:284,296-299`）；approval/Control 行的开放 operation-kind（`'tool-invoke'`/`'domain-ref'`，`approval-case.ts:81-84`）；v4 scope 语法增量 3 个未接受的 token（`authority-envelope.ts:148-154`）。
3. **消费者**：`packages/` 非测试生产代码 **24 个文件 / 221 处引用**（`grep -rn operationClass packages --include=*.ts | grep -v /test/ | grep -v dist/`），覆盖语法校验、变更覆盖判定、approval/ceiling、lifecycle overlay、remote wire、leader 工具描述六个面。
4. **v6 关系**：`registry.tools[].name` 与它是**同一维度**，v6 的 D6 已裁决把取值源换成 registry 名（`05-BLUEPRINT-V6.md:56,354,373-381`）；`constraintMethod` 不替代它，只决定合法 matcher 种类；`io` 是被限制的值（lane），不是规则主语。三者是三个不同的槽。
5. **处置**：**删字段 = 错；删「7 值闭集常量」= 对**。正确动作是"保留字段 + 换取值源 + 分层词表"（详见 §3.2）。

---

## 1 S6 考古：有效权限如何合成

### 1.1 时间线（按文档自身日期）

| 日期 | 载体 | 该处说了什么 | 行号 |
| --- | --- | --- | --- |
| **2026-08-29** | Architecture（冻结四份之一）§19.6 | 六层 `Resolve(...)`；随后 `P_effective = P_externalHard ∩ P_capabilityExists ∩ P_TeamResolved`；禁止把 Blueprint deny / PolicyState deny / User allow materialize 成多个不可逆单调限制 | `:1493-1513` |
| 2026-08-29 | Architecture §19.5 | human override `may override Team autonomy restrictions` / `cannot override External Hard Policy` | `:1479-1486` |
| **2026-08-30** | `docs/contracts/g3-report.md` G3-4 | 冻结六阶段升序候选链 × 5 capability 的穷举测试：「更高 allow **lawfully relaxes** 更低 deny（invariant 34）」；external stage 不可绕过；fail-closed | `:102-125` |
| 2026-09（alpha.1 设计期） | `docs/plans/paused/permission-system-design-0.1.1-alpha.1.md` §8.3/§8.4/§9 | 同样的六层高阶→低阶次序；*"The first layer with a matching ordinary rule determines the ordinary outcome."*；同层 `deny > ask > allow`；想放宽低层普通 deny 必须主动写一条合法的高层变更 | `:339-356`、`:402`、`:835` |
| **2026-09-09** | `docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md` §2.8 | 最完整的一次成文：不用 whole-cell winner-takes-all；无 "most-specific matcher wins"；`teamHardDeny` 是独立硬道，不被更具体的普通规则绕过 | `:227-252` |
| 实现期 | `packages/runtime/effective-policy/permission-assembler.ts` | 头部注释把「分层匹配取胜」写成 FROZEN，并点名两种错误读法（按字段覆写、全局 deny 优先） | `:19-40` |
| 实现期 | `packages/domain/policy/src/resolve.ts` | stage 1 = 按 `TEAM_LAYER_ORDER` 的 PRECEDENCE；stage 2 = external ∩ | `:1-40`、`:105-160`(types) |
| 2026-12-07/08 | 当期提案 `07-PERMISSION-AUTHORITY.md` §Q1 | 自己给出了正确表述：「层级之间不是一张全序表，而是三条轴」，轴 A = 分层 precedence，轴 B = 纯交集 | `:75-82` |
| 2026-12-08 | 当期提案 `04-OPEN-QUESTIONS.md` S6 | 把上述已裁定的语义**重新列为未决项**，并称 `02 §5` 与 `07 §5#7` 写「∩」与实现矛盾 | `:346`、`:557-575` |

### 1.2 逐字原文（9 条，按时间）

**（1）Architecture §19.6，`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1493-1513`**

```text
P_TeamResolved = Resolve(
    Blueprint,
    MemberTemplate,
    PolicyState,
    TemplateAutonomyOverlay,
    InstanceAutonomyOverlay,
    ExplicitHumanOverride
)
```

```text
P_effective
=
P_externalHard
∩ P_capabilityExists
∩ P_TeamResolved
```

> 禁止将 Blueprint deny、PolicyState deny、User allow 等分别 materialize 成多个不可逆 monotonic restriction，否则 human override 将无法按设计放宽 Team 自己的限制。

读法：`Resolve(...)` 是**有序参数表**（后续层在后、权威更高），最后一句是**设计意图的明证**——如果语义是「逐层取交集」，那 human override 天然可以放宽（交集只会更紧，反而不会被卡住）；正是因为普通层之间是**覆盖**关系，才需要专门禁止把每层都写成不可逆的单调限制。这句话只有用「覆盖」读才自洽。

**（2）Architecture §19.5，同文件 `:1479-1486`**

```text
may override Team autonomy restrictions
must remain durable and auditable
cannot create unavailable capability
cannot override External Hard Policy
```

> PolicyState 变化不得自动压制明确的 human override。

**（3）`docs/contracts/g3-report.md:102-112`（2026-08-30，contracts v1 冻结）**

```text
Exhaustive over the frozen six-stage ascending candidate chain
`[blueprint, policyState, template, templateOverlay, instanceOverlay,
humanOverride]` × 5 capabilities:

- solo winner per layer (6 layers × 5 caps); origin/scope variants;
- pairwise: higher allow beats lower allow, lower recorded with provenance
  (15 pairs × 5 caps); deny above: higher deny beats lower allow
  (15 × 5); relaxation: a higher allow lawfully relaxes a lower deny
  (15 × 5, invariant 34);
```

这是**最早的可执行化记载**：语义不是"写进设计文档待解释"，而是被 975 个断言组合钉住的合同条款。

**（4）ADR-001 §2.8，`docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md:227-252`（2026-09-09，Status: Accepted for `0.1.1-alpha.1`）**

> Parameter-aware permissions do not use whole-cell winner-takes-all resolution.
>
> For a concrete operation, ordinary Team policy layers are examined from high to low:
>
> ```text
> HumanOverride
> InstanceOverlay
> TemplateOverlay
> Template
> PolicyState
> Blueprint
> ```
>
> The first layer containing an ordinary rule that matches the concrete operation determines the ordinary outcome.
>
> Within the **same layer**, if multiple ordinary rules match:
>
> ```text
> deny > ask > allow
> ```
>
> There is no "most-specific matcher wins" rule in `0.1.1-alpha.1`.
>
> `teamHardDeny` is evaluated as a separate hard lane and is not bypassed by a more specific ordinary Team rule.

这四句话各自杀掉一个错误候选：`whole-cell winner-takes-all`（按 cell 整块取胜）、`逐字段/逐规则覆写`、`更具体者胜`、`全局 deny 优先`。

**（5）`permission-system-design-0.1.1-alpha.1.md` §8.3，`:339-356`**

> For the concrete operation: `HumanOverride / InstanceOverlay / TemplateOverlay / Template / PolicyState / Blueprint` — Search from high to low. The first layer with a matching ordinary rule determines the ordinary outcome.

同文件 §9（`:402`）补上方向：

> 高权威若要覆盖低层的普通 deny，必须**主动写一条合法的高层策略变更**，而不是依赖任何"自动取严"逻辑。

同文件 `:835` 把这条登记为 invariant：higher ordinary layer may override lower ordinary deny。

**（6）生产装配器，`packages/runtime/effective-policy/permission-assembler.ts:19-40`**

```text
  MemberInstance overlay  >  Template static permission  >  Blueprint baseline
  within one layer:  deny > ask > allow
  "Do not implement global deny precedence."
```

> Implemented as: **a layer whose rules MATCH the operation wins over every
> lower layer; only within one layer does `deny > ask > allow` apply; the
> ABSENCE of a match falls through.** That is why this module never flattens
> the layers into one rule set: a merged flat set plus the Alpha.2 priority
> produces exactly the two readings design §3.1 names as incorrect —
>
> - field-level overwrite (last writer wins per (tool, resource) pair), which
>   loses the fact that a higher-layer rule NOT addressing this operation must
>   not shadow a lower-layer rule that does;
> - "all denies globally override all allows", which answers `deny` where the
>   frozen rule answers the higher layer's `allow`.

这段注释的价值在于它**把两个被误传的候选直接点名否掉**：按 `(tool, resource)` 逐字段覆写 = 错；全局 deny 优先 = 错。

**（7）纯解析器，`packages/domain/policy/src/resolve.ts:16-24`**

```text
 * - Each capability cell resolves by PRECEDENCE over the Team-owned value
 *   layers ({@link TEAM_LAYER_ORDER}: blueprint < policyState < template <
 *   templateOverlay < instanceOverlay < humanOverride). A cell no Team
 *   layer granted fails closed: deny (the explicit human override is the
 *   only layer that may grant such a cell, invariant 34).
```

同文件 `:40-45`（stage 2）：external intersection, un-bypassable。`packages/domain/policy/src/types.ts:105-160` 把 `TEAM_LAYER_ORDER` 定为**升序**常量，注释写明 "narrower scope and more explicit authority = higher layer"。

**（8）当期提案的正确答案，`07-PERMISSION-AUTHORITY.md:75-82`**

> 1. **层级之间不是一张全序表，而是三条轴**：
>    - 轴 A（工具调用效应）：L5 静态 lane → L6 overlay，合成规则是**分层 precedence**而非简单交集
>      （`permission-assembler.ts:1-120`：`MemberInstance overlay > Template static > Blueprint baseline`，
>      "同层内 `deny > ask > allow`；**匹配到规则的层压过所有更低层**；无匹配则下沉"）。
>    - 轴 B（I/O 路径上限）：L4 的成员 ceiling ∩ 工具 restriction（`compile.ts:176-206`），纯交集、只会更紧。
>    - 轴 C（capability cell 策略）：L7 参与的分层解析（`resolve.ts:1-45`）。

这是**当期提案自己已经写对的地方**——S6 的"矛盾"断言在同一份提案集里已被反驳。

**（9）措辞残渣，`02-POLICY-MODEL.md:265-268`**

> - **有效策略**：需要两套运算，不能笼统说成"交集"（07 §5#7）。
>   - **权限效应轴**（allow / ask / deny）：**分层 precedence** —— 成员运行时 overlay >
>     模板静态 lane > 蓝图基线；同一层 `deny > ask > allow`；**更具体层的规则压过上层**。

前三句正确，最后半句**自相矛盾**：分层 precedence 的判据是"层高"，不是"更具体"；ADR-001 §2.8 明写 *"There is no 'most-specific matcher wins' rule"*。这是全文唯一一处真正的语义残留错误。

### 1.3 被覆盖的到底是什么（三档粒度逐一排除）

| 候选粒度 | 判定 | 证据 |
| --- | --- | --- |
| 整条规则集（高层规则集整体替换低层） | ❌ | 装配器按操作查询、逐层回退（`permission-assembler.ts:48-63`）；Architecture §19.6 允许层内并存候选并记录 provenance（`g3-report.md:106-108`「lower recorded with provenance」「`overriddenLower` = all earlier candidates」） |
| 整个 cell（volume×capability 整块取胜） | ❌ | ADR-001 §2.8 首句直接排除 *whole-cell winner-takes-all* |
| **单个具体操作点 `(tool, resource matcher)`** | ✅ | ADR §2.8 *"that matches the concrete operation"*；`resolve.ts` 注释 *"Each capability cell resolves by PRECEDENCE"*；`decision-lane.ts:1-75` overlay 逐决策携带 `subtree` 包含判定 |

补充：被覆盖的低层规则**不消失**，进入 provenance（`g3-report.md:106-108`）；`PolicyState` 锁定 cell 内的 in-envelope allow overlay 是 "stored but suppressed"（`resolve.ts:29-34`、Architecture §19.4），可逆、非破坏。

### 1.4 方向：能不能放宽

| 方向 | 普通规则（L1–L3、L5–L8 之上的普通层） | 硬道 |
| --- | --- | --- |
| 收紧（allow→ask/deny） | ✅ 任何更高层都可 | ✅ |
| **放宽（deny→ask/allow）** | ✅ **更高层可依法放宽**（invariant 34）；`g3-report.md:110-112` 15×5 矩阵；`permission-system-design:835` invariant | — |
| 越过 `teamHardDeny` | ❌ agent 不可；monotonic lane（ADR §2.8 末句、`:129-130`） | 仅 explicit human override 的明示路径可绕（design §8.2） |
| 越过 external hard / capability 不存在 | ❌ **任何 Team actor 都不能**（Architecture `:1441`、§19.5 `:1483`、`g3-report.md:113-114`） | 不可绕过 |

所以"运行时权限变更覆盖蓝图"这句用户引述是**准确**的，但需要补两个限定词：覆盖的是**普通规则**、覆盖的粒度是**单个操作点**；`teamHardDeny` 与 external hard 不在"可覆盖"范围内。

### 1.5 「override」与「交集」是否构成矛盾记载，谁权威

**不是同一对象的矛盾，而是三条轴被混读。** 全部出现"∩/交集"的位置只有三类，且都合法：

| 位置 | 交集作用于 | 合法性 |
| --- | --- | --- |
| Architecture §19.6 `:1506-1511`、`resolve.ts:40-45` | stage-2 external hard × capability | ✅ 外层封顶，设计如此 |
| `02-POLICY-MODEL.md:101`、`07:81`、`compile.ts:176-206` | L4 I/O 轴（路径/网络范围） | ✅ 纯交集、只会更紧 |
| `08-ASK-MODEL.md:19`（`E = ceiling(member) ∩ applyLive(lane, R)`） | **ceiling 对最终 laneVal 的封顶** | ✅ 见 `08:106` 真值表与 `:109-111`（"`R` 与 `L0` 之间的关系**不是**这个表：`R` 是'覆盖即替换'"） |

**真正的矛盾只有 2 处**，且都在当期提案内、都与同一份历史文档冲突：

1. `02-POLICY-MODEL.md:268`「更具体层的规则压过上层」— 与 ADR-001 §2.8 *"There is no 'most-specific matcher wins' rule"* 直接冲突。
2. `04-OPEN-QUESTIONS.md:563`「`02` §5 与 `07` §5#7 有一处措辞写"∩"…这是文档矛盾」— **误指**：`07-PERMISSION-AUTHORITY.md:199-206` 写的正是「**冲突胜者是"匹配到规则的更高层"**，同层内 `deny > ask > allow`，无规则则下沉；不是"取更紧者"」，并把交集严格限定在 L4。`02:101` 的 ∩ 也确实只在 I/O 轴。S6 的"矛盾"前提因此有 2/3 是误读。

**权威判定**（按 `AGENTS.md` 文档权威序）：Architecture（finished 冻结） > `docs/contracts/g3-report.md`（contracts v1 冻结） > ADR-001 / permission-system-design（`paused`，但被冻结文档与 Alpha.5 验证报告引用） > 当期 `memo/execution-plane-20261207/`。当期提案的 `02/04/08` 若与前者冲突，**当期提案作废，不是历史作废**。

### 1.6 S6 一段话结论

有效权限既不是交集也不是并集，而是**按具体操作坐标分层取胜**：对某个 `(tool, resource matcher)`，自 `humanOverride → instanceOverlay → templateOverlay → template → policyState → blueprint` 检索，**第一个含有匹配普通规则的层单独决定该操作的结果**，同层内 `deny > ask > allow`，无匹配则继续下沉、最终 fail-closed；更高层可以收紧也可以**依法放宽**低层的普通 `deny`，被压层不消失、进 provenance；`teamHardDeny` 是 agent 不可绕过的独立单调硬道，`external hard ∩ capability` 是不可被任何 Team actor（含 human override）越过的第二阶交集；"交集"一词只属于 I/O 轴与这两处外层封顶，从不属于效应轴。**该语义自 2026-08-29 冻结架构起未变，代码（`permission-assembler.ts`、`resolve.ts`）一直按此实现，"交集派"从未在代码中存在过。**

---

## 2 S11 考古：`operationClass`

### 2.1 引入史（两次落盘、一次设计）

| 时点 | commit | 做了什么 | 原文 |
| --- | --- | --- | --- |
| **2026-10-01** | `d68f9a103` | **首次引入**。Alpha.3 PR3 的 `GovernanceMutationService` 权限变更路径 | 见下 |
| 2026-10-07 | `b3c6e8492` | Alpha.4 PR1。蓝图 v3 的 `teamHardEnvelope` 以 **alias** 复用同一数组常量 | 见下 |
| 2026-10（Alpha.4 计划期） | — | `authorityScope: {operationClass, matcher}` 被要求**持久化进 Control 行**（审批消费点复核） | 见下 |

**`d68f9a103`（2026-10-01）提交正文：**

```text
feat(alpha3-pr3): GovernanceMutationService permission-mutation path — unified PermissionMutation + §6 envelope over the PR1 port
...
-> §6 MutationEnvelope {operationClass, matcher,
maximumEffect} (design §4; the ONE Alpha.3 permission-change envelope —
the legacy blueprint MutationEnvelope op-token CAPABILITY concept is a
different, untouched concept, zero transformations between them) ->
```

三个事实：① 它是**为变更信封而设计**的，不是为蓝图权限 lane 设计的；② 它当时**明确与蓝图里的旧 `MutationEnvelope`（op-token = capability）划清界限**，"zero transformations between them"；③ 引用的 `design §4` 是 Alpha.3 设计文档 —— 该文档**当前仓库中未找到**（`docs/plans/active/alpha3*`、`docs/plans/memo/alpha3*` 均无；这是本文唯一确认的"真·文档缺失"，见 §4）。

**为什么要这个 token**（代码自述，`packages/runtime/governance/permission-mutation.ts:89-97`）：

```text
 * - coverage of a rise: an envelope rule must name an EQUAL operationClass
 *   token (no wildcards), FULLY cover the mutation matcher (width-conservative
 *   — a narrower-than-rises envelope refuses, pinned), and carry
 *   `maximumEffect` at least the RISEN effective effect; ALL-OR-NOTHING over
 *   the batch.
```

即：**要做"这次变更是否超出授权上界"的判定，必须能判"信封规则与变更作用于同一个操作种类"**。没有这个等式键，覆盖判定无从谈起。同时它承担第二个职责：**决定 matcher 语法族**（fs 类 `exact|subtree` vs shell 类 `fingerprint` only，`permission-mutation.ts:341-400`），因为 shell 坐标是执行指纹、fs 坐标是路径，同一份 matcher 语法无法两用。

**`b3c6e8492`（2026-10-07）提交正文：**

```text
LANE A - Blueprint v3 carrier (packages/domain/blueprint)
  SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS [1,2] -> [1,2,3] (A2-11 temporary
  bridge; PR7 narrows to [3]), BLUEPRINT_TOP_LEVEL_FIELDS_V3 = V2 +
  teamHardEnvelope, and the six BLUEPRINT_AUTHORITY_ENVELOPE_* constants as
  ALIASES of the frozen BLUEPRINT_PERMISSION_MUTATION_ENVELOPE_* arrays - one
  grammar, two documents (A3-9/A2-17).
```

关键：进入蓝图是 **alias（同一 grammar、两份文档）**，不是新的词表决策。**"蓝图里为什么会有 `operationClass`" 的答案是：因为它抄的是变更信封的 grammar，而那个 grammar 是 Alpha.3 为"效应上升覆盖判定"设计的。**

**持久化落点（Alpha.4 计划，`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1076`）：**

> a v3 operation case persists `authorityScope: { operationClass, matcher: { kind: 'exact' | 'fingerprint', resource } }` — the concrete operation point, **never a subtree matcher**, which would silently widen a single-shot capability into a standing ceiling — folded into the approval-case identity, the request leg, and the decision scope.

这一步把 token 从"运行时判定的中间量"升级为**耐久审计坐标**——也是后文"不能直接删字段"的根因。

### 2.2 今天的取值集合（不是一个闭集，是四套词表）

| # | 词表 | 取值 | 定义点 | 性质 |
| --- | --- | --- | --- | --- |
| V1 | 权威文档 `operationClass` | `read` `read_image` `write` `edit` `lsp` `bash` `pwsh`（7） | `packages/domain/authority-envelope/src/authority-envelope.ts:90-98`（镜像自 `packages/domain/blueprint/src/schema.ts:437-445` 的 `PERMISSION_TOOL_NAMES`，测试 `a4p1-authority-envelope.test.ts` 钉住漂移） | **闭集**，写入时强校验；未知 token 直接拒 |
| V2 | 变更 kernel 的分类 | `'fs' \| 'exec'`（外加内部 `'unknown'`） | `permission-mutation.ts:283-299`（`classifyPermissionOperationClass`） | **不是取值域**，是 V1 到 matcher 语法族的映射；`unknown` 在校验器里被拒（`:542-565`） |
| V3 | approval / Control 行的 operation-kind | 开放字符串，实际出现 `'tool-invoke'` `'domain-ref'`、`effect.kind`、以及 `actionName` | `packages/runtime/tool-admission/approval-case.ts:81-84`（`effectApprovalScope`）、`packages/runtime/src/plugin/vnext/root.ts:5602`、`packages/domain/tool-governance/src/planes.ts:139,176`（`effectKind → operationClass`） | **开放词汇**，服务于"非工具操作"（工具调用本身、Domain 引用、tool-policy 的 effectKind） |
| V4 | v4 scope 语法增量 | `fs-metadata` `network-destination` `domain-reference`（3） | `authority-envelope.ts:148-154`，matcher 律 `:165-180` | **仅语法、未接受**：注释 `:157-166` 明写冻结 v3 校验器仍拒这些 token，运行时写入分类器仍答 `unknown` |

结论：**"`operationClass` 是 7 个权限工具名"这句话只对 V1 成立**，且是四套里的最小一套。任何"删掉它"或"换成 registry 名"的判断，必须先说清针对哪一套——这是 S11 讨论一直含混的根源。

### 2.3 每个值的语义（V1 全量）

| token | 类 | 合法 matcher | 语义 | 证据 |
| --- | --- | --- | --- | --- |
| `read` | fs | `exact` \| `subtree` | 读取某路径/某子树 | `schema.ts:437-445`；`authority-envelope.ts:192-196`；`permission-mutation.ts:341-400` |
| `read_image` | fs | 同上 | 读图（独立工具、独立坐标） | 同上 |
| `write` | fs | 同上 | 新建/覆盖写 | 同上 |
| `edit` | fs | 同上 | 原地编辑 | 同上 |
| `lsp` | fs | 同上 | 语言服务访问（按路径约束） | 同上 |
| `bash` | shell | `fingerprint` **only** | 一次 shell 执行，坐标是**规范执行指纹** | `authority-envelope.ts:107-112`；`permission-mutation.ts:58-77` |
| `pwsh` | shell | `fingerprint` **only** | 同上，**与 `bash` 是两个 token** | `schema.ts:426-441` 注释："bash authority != pwsh authority: … the envelope gates them with separate tokens" |

无 `any` matcher（`authority-envelope.ts:77-78`：`AUTHORITY_MATCHER_KINDS = ['exact','subtree','fingerprint']`，注释 "no `any` in this grammar, ever"）；shell 类只接受**完全相同**的指纹，exact 只覆盖完全相同的资源（`permission-mutation.ts:99-101`）。

### 2.4 消费者清单（24 文件 / 221 处，按面分组）

计数命令：`grep -rn "operationClass" packages --include=*.ts | grep -v "/test/" | grep -v "dist/" | wc -l` → **221**；`-l` → **24**。测试代码另有 **59 个文件**引用（不在下表）。

| 面 | 文件:行 | 用它做什么 |
| --- | --- | --- |
| **语法/校验** | `domain/blueprint/src/schema.ts:437-445`；`types.ts:304-329`；`validate.ts:708-869`（信封校验，`:749-760` token 属于闭集，`:1159-1162` 权限规则工具属于闭集） | 定义形态、拒绝未知 token、拒绝重复 `(operationClass, matcher)`、按类校 matcher |
| **共享语法叶子** | `domain/authority-envelope/src/authority-envelope.ts`（24 处）：`:90-98` 闭集、`:107-112` shell 类、`:148-154` v4 类、`:216-247,431-500` 求值、`:610-642` 校验 | 作为 domain leaf 提供 `matcherCovers / effectiveAuthorityCeiling / narrowingForApproval`，`:444` 注释 "evaluate EVERY rule of the same `operationClass` — never filter by a …" |
| **变更覆盖判定** | `runtime/governance/permission-mutation.ts`（**76 处**）：`:89-97` 覆盖等式键、`:221-237` 文档、`:283-299` 分类、`:341-400` matcher 类配对、`:445-446` 变更规则字段、`:522-591` 变更校验、`:654-673` 信封规则校验 | 判定效应上升是否被信封接纳；决定合法 matcher 族 |
| **蓝图/静态事实** | `runtime/src/plugin/permission-plane.ts`（7 处）：`:697-719`（`rule.tool` → `operationClass`）、`:728-739`、`:1184` | 把静态权限 lane 与信封转成同一坐标 |
| **ceiling / 复核** | `runtime/governance/authority-ceiling.ts:420-423,528`；`runtime/governance/runtime-authority.ts:139,207-230`；`runtime/governance/service.ts:746,760,1409,1446`；`runtime/governance/permission-approval.ts:135-266` | 双层 ceiling 求值与审批面的 narrowing |
| **审批/Control 行** | `runtime/control/service.ts:436,1038,1799,2608,4110`；`runtime/control/types.ts`；`runtime/operation-permission/approval-routing.ts:111,311-431`；`runtime/tool-admission/approval-case.ts:81-89,290` | `authorityScope` 持久化、消费点复核、region 拼接 |
| **lifecycle / overlay** | `runtime/permission-lifecycle/decision-lane.ts:143,174-184,242-243`；`types.ts` | overlay 规则按类寻址；`operationClassOf(tool)` 三值分类 |
| **告警** | `runtime/governance-warning/service.ts:138-193`；`types.ts` | 按 `operationClass` 分组归因 |
| **remote wire** | `remote/src/contracts/params.ts:1470,1503,1533,1665-1708` | `team_grant_permission` 的 rules 线格式（跨进程契约） |
| **leader 工具面** | `tools/src/tools.ts`（12 处）：`:1483-1486`、`:1502`、`:1510-1520` | 描述里写死 7 值；`:1482-1486` 注释自陈"把集合写在这里只花一行，省掉整类重试" |
| **v6 工具策略** | `domain/tool-governance/src/planes.ts:139,176` | `effectKind → operationClass`，即**v6 的 tool-policy 文档已经在用"工具身份"充当这个坐标** |
| **vNext 装配** | `runtime/src/plugin/host.ts:1054,1151`；`runtime/src/plugin/vnext/root.ts:5602`；`runtime/src/plugin/s6-remote.ts:556,3642,3671` | 装配与远程投影 |
| **存储** | `storage/repositories/permission-overlays.ts`（经 `PermissionOverlaySnapshot` 间接承载） | overlay 全量快照行内含规则（`permission-mutation.ts:445-446`） |

### 2.5 与 v6 三个坐标的关系判定

| v6 坐标 | 出处 | 与 `operationClass` 的关系 | 结论 |
| --- | --- | --- | --- |
| `registry.tools[].name` | `05-BLUEPRINT-V6.md:165,175,354`；D6 `:56`；§2.7.5 `:371-381` | **同一维度**：都回答"这条规则约束哪个工具"。v6 已裁决把取值源从 7 名换成 registry 名，理由是闭集里没有 `grep`/`glob`/`web_fetch`，"运行期无法对它们扩权" | **替换取值源，不替换字段** |
| `constraintMethod` | `05:175-196,375-380`（`fs`/`subprocess`/`pty`/`none`） | **不替代**：它决定"哪种 matcher 合法"与"执行器期望"，是**类**不是**身份**。今天的 `bash`/`pwsh`→shell 类映射就是它的雏形 | 可作为 V2 分类的实现来源（`isShellOperationClass` → `constraintMethod ∈ {subprocess,pty}`） |
| `io`（per member per tool） | `05:260`（不写 `io` ⇒ lane = ceiling） | **不替代**：`io` 是**被限制的值**（lane），`operationClass` 是**规则主语**。一个是名词一个是被约束的量 | 无关维度，不构成删除理由 |
| `teamTemplate.members[].tools` 的逐工具 scope | `05` §2 | 提供 `(member, tool)` 的第二维；`operationClass` 提供规则主语，两者叠加才构成完整坐标 | 互补 |

D6 原文（`05:56`）：

> | D6 | `operationClass` = 7 个权限工具名 | 改用 **registry 工具名**（matcher 种类由 `constraintMethod` 决定，不加 `any`） | 闭集里没有 `grep`/`glob`，运行期无法对它们扩权 | 请裁决 §8-3 |

以及 `05:354-360`：

> | `operationClass` | registry 工具名（§2.7.5） | 约束哪个工具 |
> …
> 语义一句话：**任何效应上升（deny/ask→allow）都必须被某条 `operationClass` 相同、matcher 完全覆盖该坐标、且 `maximumEffect ≥` 上升后效应的规则接纳；否则拒绝。收紧不需要任何规则。**

**所以"v6 蓝图为什么还会有 `operationClass`"的答案是：v6 没有保留它的旧值，而是保留了它的位置。** 位置之所以必须存在，是因为 `maximumEffect` 信封需要一个"规则主语 + 坐标 + 上界"三元组；去掉主语，信封就退化成一张与工具无关的路径表，`read` 的规则会为 `write` 的上升背书。

### 2.6 删除的后果（逐载体）

| 载体 | 是否承载 `operationClass` | 删字段的后果 |
| --- | --- | --- |
| `teamEnvelope` / `memberEnvelopes`（L3，操作令牌集） | **否**（`{allow, deny}` 开放 slug，`07:53-58`） | 无影响 |
| `teamHardEnvelope`（L1） | **是**（`{operationClass, matcher, maximumEffect}`，`07:44`） | 信封只剩 matcher ⇒ 无法区分工具 ⇒ 覆盖判定失效，跨工具扩权；v3–v5 蓝图语法整体作废 |
| `permissionMutationEnvelope`（L2） | **是**（同上） | 同上；且 `PERMISSION_ENVELOPE_EXPANSION_DENIED` 整条拒码失去判据 |
| `leaderExceptions`（v5 审批路由） | **否**（是 `{owner, name}` 二元组，`04:723`；匹配 `runtime/review-router/policy.ts:46-58`） | **零影响**（它的问题在 S10，不在 S11） |
| `policyStates`（L7） | **否**（只收 `fields`，`validate.ts:1505-1569`） | 零影响 |
| `permission_overlays` 耐久快照 | **是**（每行规则含该字段，`permission-mutation.ts:445-446`；`storage/repositories/permission-overlays.ts`） | **历史快照不可解码**、`latest()` 失败 ⇒ 需要数据迁移 + 版本化 reader，否则现有团队全部 fail-closed |
| Control 行 `authorityScope` | **是**（`control/service.ts:1038,1799,2608,4110`） | A1-14 的消费点复核对 v3 case **不可能**执行；旧行被判 corrupt（spec `:1076` 原文如此要求） |
| remote wire（`RemotePermissionRule`） | **是**（`remote/contracts/params.ts:1503,1708`） | 跨进程契约破坏；operator 侧 `override.mutatePermission` 静默失效或需并行版本 |
| 审计可读性 | **是**（事实/警告按它归因，`governance-warning/service.ts:138-193`） | 审计记录从"哪个工具、什么类"退化为"某个路径"；`team_grant_permission` 无法向人解释授了什么 |

### 2.7 今天是否还有不可替代的用途

分三层回答，不要合并：

1. **作为"字段/坐标"**：**不可替代**——`maximumEffect` 信封的语义定义就是"同 `operationClass` + matcher 完全覆盖 + 上界 ≥"（`permission-mutation.ts:89-97`、`05:360`）。删掉它，覆盖判定失去主语。
2. **作为"7 值闭集"**：**可替代、且应当淘汰**——取值源换成 registry 工具名（D6），matcher 类改由 `constraintMethod` 派生，`classifyPermissionOperationClass` 从"查两张硬编码数组"变成"查绑定的 registry"。
3. **作为 V3 那套开放 operation-kind**：**不可替代且不可合并**——`'tool-invoke'`、`'domain-ref'`、`effectKind` 表示的工具调用/Domain 引用不在 registry 工具集合内（tool-policy 文档的 `effectKind` 与 registry 名是两个概念域）。若强行统一成"只能是 registry 名"，approval/Control 行就无法表达这两类操作。

**一句话**：`operationClass` 的**名字**该退役（v6 里它叫 tool 名），它的**位置**必须留下，它的**四套词表**必须显式分层——而不是继续假装只有一个 7 值闭集。

### 2.8 S11 一段话结论

`operationClass` 是 Alpha.3（`d68f9a103`，2026-10-01）为"运行时权限变更的效应上升覆盖判定"设计的**规则主语坐标**，一周后随 `b3c6e8492` 以 alias 进入蓝图 v3 信封，再被 Alpha.4 的 A1-14 持久化进 Control 行，于是同时承担四个职责：信封覆盖的等式键、matcher 语法族的分类器、overlay/审批的寻址键、审计的可读标签。它的**取值**（7 个权限工具名）在 v6 下确实过时——registry 里已有 `grep`/`glob`/`web_fetch` 等无法被运行期扩权的工具——但它的**字段**不是历史包袱：v6 的 `permissionMutationEnvelope` 仍然需要"约束哪个工具"这一槽，D6 的裁决就是把这个槽的取值源换成 registry 名。因此正确的处置不是"删掉它"，而是"**保留槽位、换取值源、把四套词表分层写清**"。

---

## 3 两条可采纳的结论

### 3.1 S6 可直接抄进设计文档的一句话

> **有效权限不是对规则集取交集或并集，而是按具体操作坐标分层取胜**：对每个 `(tool, resource matcher)`，自 `humanOverride → instanceOverlay → templateOverlay → template → policyState → blueprint` 检索，**第一个含有匹配普通规则的层单独决定该操作的结果**；同一层内 `deny > ask > allow`；无匹配则下沉，最终 fail-closed。更高层可以收紧，也可以**依法放宽**更低层的普通 `deny`（invariant 34），被压层进入 provenance 而不消失；`teamHardDeny` 是 agent 不可绕过的独立单调硬道，`P_externalHard ∩ P_capabilityExists` 是任何 Team actor（含 human override）都不能越过的第二阶封顶。**"交集"只用于 I/O 轴（`EffectiveIo ⊆ MemberCeiling ∩ ToolRestriction`）与外层封顶，从不用于效应轴；不存在"更具体者胜"，也不存在"全局 deny 优先"。**

配套应同时删除/修正的三处措辞：
- `02-POLICY-MODEL.md:268` 的「更具体层的规则压过上层」→「**更高层**的规则压过所有更低层」；
- `04-OPEN-QUESTIONS.md:563` 对 `07 §5#7` 的误指（`07` 已写对，只有 `02:101` 的 ∩ 在 I/O 轴上）；
- `04-OPEN-QUESTIONS.md:346` 的选项名「B 阶梯取小」→「B 分层 precedence + ceiling meet」（"取小"只是同层冲突与外层封顶的算子，不是层级合成算子）。

### 3.2 S11 处置建议：**降级（downgrade），不是删除**

| 动作 | 具体 | 理由 |
| --- | --- | --- |
| ① 保留字段 | `{operationClass, matcher, maximumEffect}` 三元组不变 | 覆盖判定必须有主语（§2.7-1） |
| ② 换取值源 | v6 里取值 = `registry.tools[].name`；删除 `PERMISSION_TOOL_NAMES` 作为信封闭集的角色 | D6 已裁决（`05:56,371-381`） |
| ③ 分类改派生 | `classifyPermissionOperationClass` 从两张硬编码数组改为查绑定 registry 的 `constraintMethod`（`fs`→`exact|subtree`；`subprocess|pty`→`fingerprint`；`none`→不允许信封规则） | 消灭第二处词汇副本（`authority-envelope.ts:90-98` 的镜像注释自陈"mirrored … pinned so a drift is red"——靠测试钉住正是重复的代价） |
| ④ 词表分层显式化 | 权威文档词表（registry 名） / approval-Control 的 operation-kind 词表（含 `tool-invoke`、`domain-ref`）分开定义、分开校验 | V3 不能被 registry 名吞掉（§2.7-3） |
| ⑤ 不动的部分 | `teamEnvelope`（无此字段）、`leaderExceptions`、`policyStates` | 三者本就不承载（§2.6） |
| ⑥ 迁移顺序 | 先加宽 reader（同时接受 7 名与 registry 名）→ 写侧切 registry 名 → 一次性重写 `permission_overlays` 历史行的 token → 最后收窄 reader | overlay 是 append-only 全量快照，删字段必须先搬数据，否则现有团队 fail-closed |

**不建议的两个极端**：保留 7 值（`grep`/`glob` 在 v6 的 lane 里有名字却无法被运行期扩权，`04:790-792` 已列为缺口 G3）；或直接删字段（§2.6 的六类载体全部破）。

---

## 4 文档系统失真诊断（≤10 行）

1. **不是"没记载"**：分层取胜语义在 **≥9 处**独立成文——Architecture §19.6 `:1493-1513`、`g3-report.md:102-125`、ADR-001 §2.8 `:227-252`、permission-system-design §8.3/§9 `:339-356,402,835`、`permission-assembler.ts:19-40`、`resolve.ts:16-24`、本期 `07:75-82`、`08:106-113`、`05:360`。
2. **也不是"记载互相矛盾"**：真正冲突只有 **2 处措辞**（`02:268` 的"更具体层"、`04:563` 对 `07` 的误指），且都在当期提案内。
3. **失真机制是"当期提案重开已决项 + 用新名字包装旧语义"**：`04:S6` 把 precedence 改称"阶梯取小"并列为未决 A/B；`04:S11` 把 D6 已裁决的"换 registry 名"重新问成"还有必要吗"。
4. **唯一的真缺口是 Alpha.3 `design §4` 未入库**（`d68f9a103` 正文引用，仓库中未找到）——`operationClass` 的**原始设计理由**因此只能从 commit 正文与 `permission-mutation.ts` 头注释反推，这正是"S11 说不清为什么存在"的根因。
5. **判定**：**记录完备 + 当期提案未读历史 + 2 处措辞残渣 + 1 份 Alpha.3 设计文档缺档**。修复动作是"删掉 S6/S11 这两个伪问题、修 2 处措辞、补 1 份缺档摘要"，不是"重写权限模型"。

---

## 附录 A 证据索引（可直接复核）

```bash
# S6
sed -n '1488,1516p' docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md
sed -n '98,130p'  docs/contracts/g3-report.md
sed -n '227,253p' docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md
sed -n '339,356p' docs/plans/paused/permission-system-design-0.1.1-alpha.1.md
sed -n '19,40p'   packages/runtime/effective-policy/permission-assembler.ts
sed -n '1,45p'    packages/domain/policy/src/resolve.ts
sed -n '75,82p'   docs/plans/memo/execution-plane-20261207/07-PERMISSION-AUTHORITY.md
sed -n '196,206p' docs/plans/memo/execution-plane-20261207/07-PERMISSION-AUTHORITY.md
sed -n '265,269p' docs/plans/memo/execution-plane-20261207/02-POLICY-MODEL.md
sed -n '96,115p'  docs/plans/memo/execution-plane-20261207/08-ASK-MODEL.md

# S11
git show -s --format=%B d68f9a103
git show -s --format=%B b3c6e8492
sed -n '88,100p'   packages/runtime/governance/permission-mutation.ts
sed -n '283,300p'  packages/runtime/governance/permission-mutation.ts
sed -n '341,400p'  packages/runtime/governance/permission-mutation.ts
sed -n '86,112p;148,200p' packages/domain/authority-envelope/src/authority-envelope.ts
sed -n '437,445p'  packages/domain/blueprint/src/schema.ts
sed -n '1478,1505p' packages/tools/src/tools.ts
sed -n '75,90p'    packages/runtime/tool-admission/approval-case.ts
sed -n '52,58p'    docs/plans/memo/execution-plane-20261207/05-BLUEPRINT-V6.md
sed -n '345,382p'  docs/plans/memo/execution-plane-20261207/05-BLUEPRINT-V6.md
grep -rn operationClass packages --include=*.ts | grep -v /test/ | grep -v dist/ | wc -l   # 221
grep -rln operationClass packages --include=*.ts | grep -v /test/ | grep -v dist/ | wc -l  # 24
```

**未找到（如实登记）**：
- Alpha.3 设计文档正文（`design §4`/§5/§6，被 `d68f9a103` 反复引用）在当前树中未找到——`docs/plans/active/`、`docs/plans/memo/`、`docs/plans/finished/`、`docs/plans/paused/` 均无 alpha3 设计文档。
- `docs/plans/memo/execution-plane-20261207/06-*.md` 不存在（编号从 05 跳到 07）；本文件按任务要求编号 10。
