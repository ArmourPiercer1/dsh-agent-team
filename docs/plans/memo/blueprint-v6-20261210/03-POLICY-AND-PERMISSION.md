# 03 — 权限与策略：一次调用凭什么被允许

> **日期**：2026-12-10 ｜ **状态**：设计提案，尚未生效 ｜ **权威**：本篇是提案正文，不是当前权威。生效条件、与现行设计的逐项保留/替换清单见 [`00-INDEX.md`](./00-INDEX.md) §1–§2。

> 本篇回答三个问题：这次调用“允许 / 询问 / 禁止”由哪一层决定；运行时改权限到底改的是什么；两轴定律怎么落到判定顺序上。
> 蓝图字段以 [`01-BLUEPRINT-V6.md`](./01-BLUEPRINT-V6.md) 为唯一权威，执行器与计划以
> [`02-EXECUTION-PLANE.md`](./02-EXECUTION-PLANE.md) 为唯一权威。本篇只引用字段名，不重新定义它们。

## 1. 这一篇管什么 / 不管什么

**管**：效应（allow / ask / deny）的层序与层内优先级；I/O 范围轴的取小；策略范围与调用级计划的分层；
四份信封的语义与不变量；运行时权限变更的载体、生效点、审计与回退；档位、能力域否决、`route: leader`
在判定链里的位置；一条受管调用必须留下的事实字段。

**不管**：字段叫什么、闭集是什么、越界报哪个解析期码（第 1 篇）；计划怎么编译、执行器怎么选、内核怎么拒绝（第 2 篇）；
询问面板长什么样、批准后怎么执行（第 4 篇）；先做哪一步、怎么验收（第 5 篇）。

**一条贯穿全篇的约定**：本篇提到的判定只发生在三处——装配之前（能力域否决，§8）、编译期（范围取小，§2）、
`guard`（工具调用进入执行之前的拦截点，效应与路由，§4/§9）。不存在“执行中途再判断一次权限”的第四处。

## 2. 两轴定律与两级可见范围

一条受管调用的有效范围由**两道同时成立的约束**决定，不是一道更强的约束：

```text
E_io(m, t) = C(m) ∩ L(m, t)          // C = 成员上界（ioCeiling），L = 该工具格子的 io
执行       ⇔ 目标 ⊆ 调用级计划  ∧  效应 = allow
效应 = ask 时先询问，再按当前有效策略重算这两条
```

- `C(m)` = 模板 `ioCeiling` 与实例 `ioCeiling` 取小后的成员上界；`L(m, t)` = `teamTemplate.members[].tools.<name>.io`，
  不写时等于 `C(m)`（一个明确取值，不是“无限制”）。
- 两道约束的合成方式不同，必须分开实现：**成员上界与格子范围之间取小（交集）**；**格子之间不取小**（工具 A 的格子不能
  借工具 B 的格子，也不存在并集或继承）。
- **`ask` 永不进入策略范围 `E_io`**：`E_io` 只回答“范围有多大”，不回答“要不要问”。把 `ask` 当成范围的一部分，
  等于把两道轴焊死。
- **可见范围分两级**：**策略范围** = `E_io`（蓝图格子 + 运行时状态算出，永不含询问区）；**调用级计划** =
  策略范围 ∪（本次申报范围 ∩ 询问区），只对审批执行的那一次内嵌调用有效。批准不修改策略范围，也不产生第二份策略计划；
  策略计划的 `visibility` 不因批准扩大。
- `constraintMethod: none` 的格子不参与这道定律：装置不接管、没有可约束的面，它的事实只记“发生 + 未受管”（§10）。

**反例一（把范围轴当成分层取胜）**：某成员上界是 `C = [src/]`，某格声明 `io.read.allow: [docs/]`，而 `docs/` 不在 `src/` 内。
若实现认为“格子比上界更具体、所以格子取胜”，这次调用就能读到上界之外的 `docs/`。正确结果有两道：解析期
`_LANE_EXCEEDS_CEILING` 直接拒绝这条声明；即便声明合法，有效范围也只可能是 `C ∩ L`，不会因为“格子层在上面”而变大。

**反例二（把效应轴当成交集或取更严）**：模板层对某坐标写 `deny`，该成员实例的覆盖对该坐标写 `allow`。
若实现把两层“取更严”得到 `deny`，上层放宽永远不生效，功能静默失效。正确结果是：覆盖层单独决定这一坐标，返回 `allow`
（前提是这条放宽落在可变更信封内，§5）。

**反例三（把调用级计划当成策略范围）**：把本次申报 ∩ 询问区写进编译缓存或写回 `E_io`，下一次调用就会继承这次批准的范围。
正确结果是：它只在本次内嵌调用的执行期存在，不进缓存键、不进蓝图、不进策略计划。

## 3. 八层权威表

八层是**权威载体**（谁能改、改了何时生效），不是效应合成的层序；两套表不能互相套用（§4 有对照）。

| 层 | 载体（谁写、存在哪） | 收紧 / 放宽 | 生效时点 | 运行期可改 |
| --- | --- | --- | --- | --- |
| **L1** 团队硬信封 `teamHardEnvelope` | 蓝图作者写在蓝图文档；存在绑定的蓝图快照里 | 只收紧（硬上限） | 每次调用先算 + 每次运行时变更先算 | 否，改它 = 新 `revision` = 新团队 |
| **L2** 可变更信封 `permissionMutationEnvelope` | 同上 | 只约束放宽；本身不产生效应 | 每次运行时变更 | 否（区间不变，区间内取值可变） |
| **L3** 操作令牌信封 `teamEnvelope` / `memberEnvelopes` | 同上 | 只收紧（交集，缺省空集） | 每次治理操作执行前 | 否 |
| **L4** 成员上界 `ioCeiling`（模板 + 实例收窄）与格子 `tools.<name>.io` | 同上 | 只收紧（取小） | 编译期算出 `E_io`，每次调用按它钳制 | 否 |
| **L5** 模板静态权限 `tools.<name>.authorization` 与 lane 的三段 allow/ask/deny | 同上 | 静态基线，可被更高层收紧或依法放宽 | 每次调用（合成层序里的“模板”层） | 否 |
| **L6** 成员实例耐久覆盖 `permission_overlays` | 每个成员实例一条追加型快照序列；每份快照带 `scope`（`template`/`instance`）与 `writtenBy`（`human`/`leader`）；模板作用域写入由应用层展开到该模板每个实例 | 既能收紧，也能在 L1/L2 内放宽 | **下一次调用**（同作用域最高代际） | **是，唯一可写的权限层** |
| **L7** 档位 `policyStates` | 作者定义状态（写在蓝图）；人类或授权 Leader 切换当前态 | 只收紧或锁定 | 每次调用（`stateDigest` 变化） | 定义否；当前态可切 |
| **L8** 单次审批 | 人在询问时给出；不落权限 | 永不放宽 | 单次调用 | 否 |

逐层说明：

- **L1 管“人类和部署的硬边界”**：`teamHardEnvelope` 的每条规则给出某个坐标上允许达到的最强效应。`maximumEffect: deny`
  的规则合称**硬禁止道**——硬禁止道 = 这些规则只能被新蓝图替换，任何运行时路径都动不了：成员、Leader、运行时权限变更、
  档位切换、单次审批都不能把它放宽，唯一出路是改蓝图（新 `revision`）→ 开新团队。`rules: []` 是**已声明的空**：合法，
  且意味着一切效应上升都不被接纳——不得读成“没有硬上限”。
- **L2 管“Leader 最多能把权限抬到哪”**：它是授权区间，不是变更清单。写入一条规则不改变任何成员的权限；只有真正发生的
  一次变更才算数。空区间 `rules: []` 合法，含义是“放弃全部运行期放宽能力”。
- **L3 管“团队治理操作与 shell 令牌”**：`teamEnvelope` 与 `memberEnvelopes` 是令牌集合的上下界，只做交集。缺省
  `teamEnvelope` = 空集（fail-closed）。`bash` / `pwsh` 令牌只回答“Leader 的 allow-lane shell 规则能否过 pre-execute
  的两道校验（令牌信封 + 路径 lane）”，**不授予任何路径权限**；路径权限只来自 lane。
- **L4 管“范围的天花板”**：它参与的是 §2 的范围轴，不参与效应层序。成员上界按成员声明，格子范围按（成员，工具）声明，
  两者取小；实例级 `ioCeiling` 与实例级 `tools` 只能更窄，宽出来的部分在解析期即被拒绝。
- **L5 管“作者写下的静态效应”**：模板 `tools.<name>.authorization` 与 lane 里的 allow/ask/deny 段共同构成静态层。
  它是合成的基线，不是最终答案：更高的覆盖层可以合法地放宽它的普通 `deny`。
- **L6 管“运行中真正变化的那部分”**：存储上只有**一条链**——每个成员实例一条追加型快照序列，每份快照带 `scope` 与
  `writtenBy`。没有第二张表：模板作用域的写入由应用层展开（广播写）到该模板的每个实例，成为各实例链上的模板作用域快照。
  判定时实例作用域优先于模板作用域；同作用域取最高代际；同一 `(工具, matcher)` 上 `human` 规则优先于 `leader` 规则。
  它只对**普通规则**生效，永远不能放宽 L1 的硬禁止道，也不能超出 L2 的区间。
- **L7 管“整个会话处于哪个治理态”**：状态的内容来自蓝图（`cells` 只能 `locked` 或 `{kind: deny}`），切换只收状态名。
  它影响能力域（尤其 `permissions` 域）的解析，且**只收紧**：锁定压制已存的 allow 覆盖（不删、不压制 deny，也不压制
  显式人类覆盖），`deny` 把该域钉死。把切换档位当成“改成员工具权限”是错的。
- **L8 管“这一次要不要问人”**：审批结果只是一次“可以继续”，不带权限内容，不能延后兑换、不能重放。它不修改任何层。

**覆盖家族由两个维度表达，不是三张表**：作用域（`template` / `instance`）× 写入者（`human` / `leader`）。
判定档位名仍沿用“人类覆盖 / 实例覆盖 / 模板覆盖”，它们由这唯一一条链的两个维度合成：
人类覆盖 = `instance` 作用域 + `human` 写入；实例覆盖 = `instance` 作用域 + `leader` 写入；模板覆盖 = `template` 作用域
（写入者按快照的 `writtenBy`）。同一成员实例的三种档位共享同一条追加型快照序列，不另建表。

## 4. 有效性判定算法

判定分三段落，顺序固定，**不能合并成一次运算**。

### 4.1 合成语义（规范）

对每一个 `(工具, matcher)` 组合，按判定档位从高到低查找：**人类覆盖 → 实例覆盖 → 模板覆盖 → 模板 → 档位 → 蓝图**；
**第一个含有匹配普通规则的档位单独决定**该组合的结果；同一档位内 `deny > ask > allow`；
同一 `(工具, matcher)` 上 `human` 规则优先于 `leader` 规则；任何档位都没有匹配规则 → 视为禁止（fail-closed）。
更高的档位既可以收紧、也可以**依法放宽**更低档位的普通禁止。硬禁止道是另一条单向道，agent 永远绕不过，
也不能借任何一档把它放宽。**I/O 范围轴上不是“分层取胜”而是取小**：有效范围 ⊆ 成员上界 ∩ 格子范围。
不要把这两件事混成一句“取小”或“交集”。

**档位与存储的对应**：人类覆盖、实例覆盖、模板覆盖三个判定档位都由 §3 的同一族快照实现——先按作用域取
（`instance` 优先于 `template`），同作用域取最高代际，再看同一 `(工具, matcher)` 的写入者优先级。
模板作用域的快照已由应用层展开到每个成员实例，因此读取时不需要 join 第二张表。

### 4.2 编号流程

```text
judge(call) -> allow | ask | deny | 调用级计划

1  硬禁止道：若 call 的坐标命中 teamHardEnvelope 中 maximumEffect: deny 的规则 → deny（终局，不进入 2）
2  普通规则层序（高 → 低）：人类覆盖、实例覆盖、模板覆盖、模板、档位、蓝图
2a   取当前档位里覆盖 call 坐标的普通规则集合 M
2b   M 为空 → 下沉到下一档位（本档“没有意见”，不是“允许”）
2c   M 非空 → 结果 = M 中最强的效应（deny > ask > allow；同坐标 human 优先于 leader），返回，不再看更低档位
2d   六档都下沉完 → deny（fail-closed）
3  I/O 轴：策略范围 E_io = C(member) ∩ L(member, tool)；目标不在 E_io 内 → 进入 4
4  仅当 2 的结果是 ask 且目标落在询问区 → 允许本次申报构建调用级计划；否则 deny
5  仅当 1/2 的结果是 allow 且 3 通过 → 执行；结果是 ask 且 3 通过 → 进入询问（第 4 篇）
```

- **坐标先规范化再比较**：文件坐标按目标成员的有效 workspace 解析成规范键，执行类坐标用服务端规范化的调用指纹；
  绝不用字面串比较。同一个规则因为 `cwd` 变化换一个 key，覆盖判定就会漂移。
- **“蓝图”档不是隐式的团队级 lane**：它指该格子自身的兜底声明。`mode: all` 的 lane 等价于在本档带一条覆盖全空间的
  allow 规则（因此“无匹配”不会出现在这种形状里）；`restricted` 不带兜底规则；`network` 按 `default` 给出兜底，
  缺兜底即无规则。
- **询问不改写层序**：`ask` 只暂停执行，不产生“临时 allow”。批准之后按**当前**有效策略重新走一遍 1–3，等待期间策略变了
  就跑变后的那一份。询问本身不带任何权限内容；批准只可能把本次目标纳入调用级计划，不会写回策略范围。
- **两套表不要混**：§3 的 L1–L8 回答“谁能改、何时生效”；4.1 的六档回答“这一坐标归谁说话”。L1 只在第 1 步出现，
  L2/L3 不参与逐调用效应判定，L4 只在第 3 步出现，L8 只在 `ask` 分支出现。
- **`askCells(E)`** 就是走完 1–2 后效应为 `ask` 的坐标集合（`E` 指有效策略）。它只有两个用途：判定“这次调用要不要问”、
  校验申报范围是否落在区内；它**永不进入策略范围 `E_io`**，也永不作为策略计划的可见范围。调用级计划只取
  “本次申报 ∩ 询问区”，且只对那一次内嵌调用有效。

### 4.3 三种边界情况

| 情况 | 处理 | 不得这样做 |
| --- | --- | --- |
| **档位内冲突**（同档多规则覆盖同一坐标） | 按 `deny > ask > allow` 取最强；同一 `(工具, matcher)` 上 `human` 规则优先于 `leader` 规则；`ask` 与 `allow` 同时覆盖 → `ask`（允许“整段 allow、其中一片要问”） | 按写入顺序取最后一条；按“更具体者胜”另造一套优先级；让后写的 leader 规则顶掉同坐标的 human 规则 |
| **无匹配** | 下沉；六档都没有 → `deny`。不得把“没有规则”读成“默认允许” | 用上层某个默认值冒充本档规则；缺规则时回退到更宽的一档 |
| **非法 matcher** | 解析期按 §5 的码拒绝；运行期读到无法解码的既有规则 → **整次拒绝**（`POLICY_RUNTIME_REVISION_UNTRUSTED`），零执行 | 丢弃这条规则继续跑（丢掉一条 `deny` 就是静默放宽）；把它当作不匹配 |

## 5. 信封

四份信封的共同点：**运行期都不变**；变的只有 L6。它们都只能收窄调用方可做的事，不能授予任何路径权限。

### 5.1 团队硬信封 `teamHardEnvelope`

- 语义：per-rule 效应上界。任何“效应上升”（`deny`/`ask` → `ask`/`allow`）都必须被某条 `tool` 相同、matcher 完全覆盖
  该坐标、且 `maximumEffect ≥` 上升后效应的规则接纳；否则拒绝。收紧不需要任何规则。
- 不变量：v6 必填，不写 = `_FIELD_MISSING`；`rules: []` 合法，表示“已声明空”（零放宽授权），与“不写”不是一回事。
  读取侧必须区分“已声明空 / 未声明 / 读取失败”三态：**读取失败一律按不通过处理**，未知永不冒充允许。
- 它与 L2 是**两道上界、分别求值、从不合并**：任意一道不许，变更就被拒。

### 5.2 可变更信封 `permissionMutationEnvelope`

- 语义：运行期放宽的授权区间。它只约束放宽，不约束收紧；一条规则不被用到也不会失效。
- 不变量：`permissionMutationEnvelope ⊆ teamHardEnvelope`（每条 permission 规则被某条 hard 规则完全覆盖且
  `maximumEffect` 不更大），违反 → `_PERMISSION_ENVELOPE_EXCEEDS_HARD`；`constraintMethod: none` 的工具**不得出现**
  （无可变更位置）→ `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE`；matcher 的 `kind` 必须与该工具的 `constraintMethod`
  相符 → `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH`；`matcher.cmd` 首词必须在该成员编译出的程序清单内 →
  `_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS`；同 `(tool, matcher)` 重复 → `_PERMISSION_ENVELOPE_DUPLICATE_RULE`。
- 空区间写 `rules: []`，与“不写”不同。

### 5.3 团队信封 `teamEnvelope` 与成员信封 `memberEnvelopes`

- 语义：治理操作令牌与 shell 令牌的上下界。组合是交集：

```text
有效令牌(leader) = (team.allow − team.deny) ∩ (条目存在 ? 条目.allow − 条目.deny : 全集)
有效令牌(member) = (team.allow − team.deny) ∩ (条目.allow − 条目.deny)
```

- 不变量：缺省 `teamEnvelope` = 空集（fail-closed）；`memberEnvelopes[].allow` 里 `teamEnvelope.allow` 没有的令牌是
  死声明 → `_ENVELOPE_DEAD_TOKEN`；令牌不在闭集 → `_ENVELOPE_UNKNOWN_OPERATION`；越界调用 → `ENVELOPE_OUT_OF_BOUNDS`。
  `memberEnvelopes` 按 `templateId` 索引，是模板级；同模板两实例要不同令牌时只能拆成两个模板。
- 它与 IO 范围**正交**：令牌只决定“这次治理操作 / shell 规则能不能过闸门”，不决定能碰哪些路径。

### 5.4 信封违反与本文运行期码

消息模板与 `01 §12` 逐字一致；`01` 未收录的运行期码也必须按本表模板，并同步进 `01 §12.3`。

| 码 | 触发 | 产生时机 | 消息模板 |
| --- | --- | --- | --- |
| `_PERMISSION_ENVELOPE_EXCEEDS_HARD` | L2 规则超出 L1 | 解析期 | `permissionMutationEnvelope rule for '{tool}' exceeds teamHardEnvelope` |
| `_PERMISSION_ENVELOPE_CLASS_NOT_MUTABLE` | L2 规则指向 `constraintMethod: none` 的工具 | 解析期 | `permissionMutationEnvelope rule for '{tool}' is not mutable (constraintMethod=none)` |
| `_PERMISSION_ENVELOPE_MATCHER_KIND_MISMATCH` | matcher 与 `constraintMethod` 不符 | 解析期 | `rule for '{tool}' uses matcher kind '{kind}'; {method} tools require {legal}` |
| `_PERMISSION_ENVELOPE_CMD_OUTSIDE_PROGRAMS` | `matcher.cmd` 首词不在程序清单 | 解析期 | `envelope rule for '{tool}' names program '{program}', which is not in this member's compiled process.programs` |
| `_PERMISSION_ENVELOPE_DUPLICATE_RULE` | 同 `(tool, matcher)` 重复 | 解析期 | `duplicate envelope rule for '{tool}' with matcher {matcher}` |
| `_ENVELOPE_UNKNOWN_OPERATION` / `_ENVELOPE_DEAD_TOKEN` | 令牌越界 / 交集后永不生效 | 解析期 | `envelope token '{token}' at '{path}' is not in the closed operation vocabulary`；`member envelope for '{templateId}' allows '{token}' which teamEnvelope does not allow: the intersection is empty` |
| `ENVELOPE_OUT_OF_BOUNDS` | 调用所需令牌不在有效集合 | 运行期，零执行 | `token '{token}' is outside the effective envelope for this call` |
| `PERMISSION_ENVELOPE_EXPANSION_DENIED` | 放宽超出 L2 | 运行期，零写入 | `expansion of '{tool}' at {scope} is outside permissionMutationEnvelope; remedy: new-blueprint-new-team` |
| `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT` | 越过 L1 或成员 `ioCeiling` | 运行期，零写入 | `requested effect exceeds {dimension}; no approval can widen a ceiling` |
| `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE` | 判定所需的下层事实没有注入 | 运行期，零写入 | `effect context unavailable: {missing}; UNKNOWN never masquerades as deny or allow` |
| `UNAUTHORIZED_ACTOR` | 非 Leader、非人类操作者尝试改权限 | 运行期，零写入 | `actor '{actor}' may not mutate permissions; only the leader or a human operator may` |
| `UNAUTHORIZED_TRANSITION` | 成员 actor 或成员作用域发起档位切换 | 运行期，零变更 | `actor '{actor}' may not perform transition '{transition}'` |

## 6. 运行时权限变更

### 6.1 变更是什么

一次变更 = 在 `permission_overlays` 里为**某个成员实例**的链追加一份**全量快照**：`generation` 前进一格，
`previousSnapshotId` 成链，`snapshotId` 由身份与代际确定性导出，并带 `scope`（`template` / `instance`）与
`writtenBy`（`human` / `leader`）。当前权威 = 该作用域上**最高代际**的那一份；读取是直接取这一行，不回放、
不折叠、不合并旧代际。高代际快照**整体替换**该作用域的低代际内容：只存在于旧快照里的规则不再适用。

**模板作用域是广播写，不是第二张表**：写一份 `scope: template` 的快照时，应用层把它展开到该模板的每个成员实例，
在各自链上追加一份模板作用域快照。读取端只面对“每实例一条链”，不存在模板表与实例表的合并。

撤销不是写反向规则，也不是删行：追加一份不再包含那条规则的新快照；旧行永久保留，作为审计历史。

### 6.2 谁能改

| 入口 | actor | 可写作用域 |
| --- | --- | --- |
| `team_grant_permission` / `team_revoke_permission` | Leader 实例（caller 必须是 Leader 的 `LEADER_INSTANCE_ID`），`writtenBy: leader` | 该团队内任一成员实例，`scope: instance` |
| 远端权限变更入口 | 操作者（human），`writtenBy: human` | 该团队内任一成员实例，`scope: instance` 或 `scope: template`（展开到该模板全部实例） |

成员自己不能改任何权限（`UNAUTHORIZED_ACTOR`）；不存在“给自己授权”的路径。收窄不需要任何授权；放宽必须被 L2 完全覆盖
（§5.2），否则 `PERMISSION_ENVELOPE_EXPANSION_DENIED`，`details.remedy = 'new-blueprint-new-team'`，零写入。

### 6.3 改了以后什么时候生效

**下一次调用立即生效**，机制是四步，缺一不可：

1. 请求边界：读该实例各作用域快照的代际，发布为 `authorityRevision`（`a4:overlay-generation:<n>`），
   并让该成员全部受管绑定的 `authorityGeneration` 前推；
2. 每次 pre-execute：按代际缓存、每调用重读各作用域的 `latest`，把最新快照作为“限制”叠加到判定上；
3. 代际前推后，持有旧绑定 / 旧一次性授权的调用不能继续沿用旧身份，消费被拒；
4. 受管成员在下一次挂载时重算 `policyRevision`；旧代际的调用按 `STALE_POLICY_REVISION` 拒绝。

变更**不产生**：新 `revision`、新 `blueprintDigest`、新计划文件（计划是派生物，不归档）、新团队、新会话、新成员实例。
它只是“已生效的运行时权限变更”，直接参与下一次有效策略的合成。写入用代际比较做并发保护，冲突 →
`PERMISSION_OVERLAY_GENERATION_CONFLICT`，调用方按新代际重投同一次变更。

### 6.4 审计要记什么

每条快照必须带：`generation`、`previousSnapshotId`、`snapshotId`、`scope`、`writtenBy`、actor 身份与 kind
（leader / human）、`mutationId`、`reason`（非空）、时钟、变更前后的规则差异（`(tool, matcher, effect)` 维度）、
以及判定这轮变更时两道上界的结论（哪一道、哪个 `dimension`、通过还是拒绝）。被拒的变更也必须留一条“拒绝”事实
（原因码 + 零写入），否则“谁试过放宽、被谁挡住”无法回答。

判定侧的事实也要记：这次调用落在哪个判定档位（层标签）、用的是哪份快照（`snapshotId` / `generation` / `scope`），
以便事后按快照回放同一条决策。

### 6.5 回退

回退 = 追加一份内容等同旧代际的新快照，`generation` **继续前进**。不得回退代际，不得删行，不得改历史快照。
回退本身是一次变更：仍须落在 L2 区间内、仍须留审计、仍对下一次调用立即生效。需要恢复的若是 L1/L2/L3/L4/L5 或
`policyStates` 的定义，则运行期做不到——那要改蓝图、开新团队。

### 6.6 两个计数器

| 计数 | 回答什么问题 | 何时 +1 | 谁消费 |
| --- | --- | --- | --- |
| **权限变更代际**（overlay `generation`） | 这个成员的权限规则被改过几次 | 每次成功变更（含回退） | 绑定替换、旧授权失效、审计与上报（`authorityRevision`） |
| **成员实例代际**（`instanceGeneration`） | 这个成员实例是第几次创建 | 只在成员实例重建时 | 计划缓存键、事件去重、过期判定 |

两者正交：权限变更只前推前者，绝不改动后者；重建成员只前推后者，绝不动前者。计划缓存键必须同时带
`(memberInstanceId, toolBindingIdentity, instanceGeneration, stateDigest)`——只带实例代际承载不了
“运行中权限变了但成员没重建”。

### 6.7 `stateDigest`

`stateDigest` 的唯一定义见 `01 §7`：**生效策略内容指纹**，输入 = 档位内容 + 覆盖最高代际 + 硬信封 + 能力策略；
**不含成员实例代际**。它回答“这次判定用的策略内容有没有变”，`instanceGeneration` 回答“成员实例有没有重建”；
两者分别进缓存键，不得互相代替。

## 7. 档位（`policyStates`）

- **内容来自蓝图**：每个状态定义在 `policyStates[]` 里，`cells` 覆盖 `model` / `tools` / `permissions` / `skills` / `mcp`
  五个能力域，每格只允许两种形态：`locked: true`（锁定该域，压制已存的 allow 覆盖，不压制 deny，也不压制显式人类覆盖）
  或 `value: {kind: deny}`（把该域钉为 deny）。写 `{kind: allow}` → `_POLICY_STATE_WIDENS`；`locked: false`、越界域、
  多余字段 → `_POLICY_STATE_UNKNOWN_CELL`；`id` 重复或占用 `default` → `_POLICY_STATE_DUPLICATE_ID`。
- **切换只收状态名**：请求里带 `cells` 一律拒绝（`_POLICY_STATE_CELLS_FROM_RUNTIME`），零写入、零生效；
  状态名不在蓝图声明的闭合集合（隐式 `default` + 声明的 id）里 → `POLICY_STATE_UNKNOWN`。
- **谁能切**：人类或授权 Leader。成员 actor、成员作用域的迁移一律 `UNAUTHORIZED_TRANSITION`。
- **切换产生事实，不产生新计划**：事实里记 `stateId`、切换前后的状态、actor、时钟。计划不因“切了档位”而归档或改写；
  它因**状态摘要变化**而重编译——同一个 `stateDigest` 重复切换不触发重编译（对已提交态是 no-change）。
- **它只收紧，不能放宽**：这是它与 L6 的根本差别。要放宽只能走 L6（有区间约束）或人类覆盖（有审计），不能靠加一个“研究模式”。

## 8. 能力策略 `capabilityPolicy`

- 语义：整域否决。键必须是五个能力域之一，值只能是 `deny`；`allow` 在 v6 里不存在（默认即允许，写 `allow` 是恒等操作；
  若解释为“覆盖某条 deny”就是一条无信封的放宽通道）。违反 → `_CAPABILITY_POLICY_UNKNOWN_DOMAIN` / `_CAPABILITY_POLICY_WIDENS`。
- **判定在装配之前**：某域被否决时，该域的工具根本不会挂载给这个成员，因此也谈不上“先装配再被权限层拒绝”。
  由此得到一条硬结论：任何权限层、任何覆盖、任何审批都不能把被否决的域加回来。
- 它**不参与** §4 的效应层序，也不参与范围轴。它与 `permissions` 域的档位是两件事：档位是运行期治理态，
  `capabilityPolicy` 是蓝图级的整域否决。
- 运行期不可改：改它等于改蓝图。已装配的成员在下一次装配前仍按旧结论运行，不出现“半域生效”。

## 9. `route: leader`

`route` 是**路由**，不是权限层。它回答“这次调用由谁执行”，不回答“允许不允许”，也不在 §3 的八层里占位、
不在 §4 的六档里出现。

- **判定顺序**（互斥，先到先走）：`authorization: deny` → 直接拒；`route: leader` → 在 guard pre-execute 截走，
  不进成员执行器；否则 `authorization: ask` → 询问 → 计划编译 → 执行。路由必须早于询问与编译，因为“谁来执行”
  还没决定时，编译谁的计划无从谈起。
- **截走之后是同步转交**：被截走的调用在同一轮内交给 Leader，由 Leader 用自己的有效计划、走同一条派发路径执行；
  结果逐字回给成员。不新建工具、队列或“落盘待领”的记录，不存在“先挂起、下一轮再取”的中间态。
- **Leader 侧走同一条判定链**：`deny` → `route` → `ask` → 编译 → 执行。Leader 的计划来自 Leader 自己的成员上界与
  工具格子；成员的 lane 不参与（成员的执行面被刻意绕开）。这一点与“只会收窄”相反，必须在作者文档里写明：
  `route: leader` 是一条**提权式路由**，它让被路由的调用落在 Leader 的范围内，而不是成员的范围内。
- **事实必须能区分谁执行的**：`executedBy: leader`、`onBehalfOf: <team>/<member>#<instance>`、`payloadDigest`。
  审计要能回答“这次是成员自己跑的，还是 Leader 代的”。
- **运行期不可改**：路由写在格子里，改它等于改蓝图、开新团队。同一格同时写 `authorization: deny` 与 `route: leader`
  是作者意图矛盾 → `_ROUTE_CONFLICTS_DENY`（解析期拒绝，不按“deny 优先”静默吞掉 route）。
- 被路由的调用**仍然**先过 §4 第 1 步的硬禁止道与 §8 的能力域否决；这两条与执行器、与路由都无关。

## 10. 事实账本

字段名与事实分类以第 2 篇的事实表为准，本篇只规定**必须能回答的问题**，不新增裸字段。

一条**受管**调用（`constraintMethod` 非 `none`）必须能回答下列每一项，缺一即视为审计不完整：

| 字段 / 问题 | 回答什么 |
| --- | --- |
| `callId` | 这是哪一次调用（跨事实关联的唯一键） |
| `agent` / 会话身份 | 谁发起的（哪个 agent、哪个 turn/step） |
| `memberInstanceId` + `toolBinding` | 哪个成员实例、哪一格（坐标内容 = 成员实例 id + registry 工具名，不用模板名或 `owner` 词汇） |
| `laneSource` | 范围从哪来（`ceiling` 表示格子没写 io） |
| `planDigest` | 按哪份计划执行的（内容指纹，不用时间戳代替） |
| `policyRevision` + `instanceGeneration` + `stateId` | 判定时用的是哪一版有效策略、第几次创建的成员实例、哪个治理态 |
| `decision` + `reason` | 判成什么、为什么；**档位标签与快照标识写进 `reason`**（可解析的档位名 + `snapshotId`/`generation`/`scope`），不另造字段 |
| `executedBy`（+ `onBehalfOf`、`payloadDigest`） | 谁真正执行的 |
| `startedAt` / `endedAt` / `exit` / `settlement` / `governed` | 结果（未知也是结果：崩溃或 kill 后记 `UNKNOWN`，绝不重放） |

`constraintMethod: none` 的调用只记两件事：**发生**（`callId`、工具名、成员实例、发起者、时钟）与**未受管**
（`governed: false`）。它没有计划摘要、没有 lane 事实、没有范围事实——不要为了“字段整齐”给它编一份不存在的判定。

`ask` 相关的字段（申报范围、批准人、`requestDigest`、内嵌 payload 的执行次数）由第 4 篇定义，本篇只要求它们能被
`callId` 关联到同一条调用链上。

## 11. 要实现的东西清单

| 能力 | 落点包 | 验收指向（第 5 篇） |
| --- | --- | --- |
| 六层效应合成（档位序 + 档内 `deny > ask > allow` + fail-closed） | `packages/runtime/effective-policy` | A45（层序、档内优先级、无匹配即拒） |
| 覆盖家族两维度（作用域 × 写入者）的读取、模板广播展开与最高代际选择 | `packages/runtime/permission-governance` + `packages/storage/repositories` | A3、A26（代际选择） |
| 硬禁止道先算，且不可被任何层放宽 | `packages/runtime/effective-policy` + `packages/runtime/governance` | A46（四条运行时路径都不得放宽） |
| 范围轴 `E_io = C ∩ L`，成员上界与格子取小 | `packages/runtime/member-io-policy` | A47（逐点取小、lane 互不借用） |
| 四份信封的解析期不变量与运行期越界拒绝 | `packages/domain/blueprint` + `packages/runtime/admission` | A23（路由与 deny 冲突）、A25（不可变更工具出现在信封里） |
| 耐久 overlay 追加（代际 CAS、成链、最高代际读取、模板广播写） | `packages/storage/repositories` + `packages/runtime/governance` | A3、A26 |
| 运行期放宽必须被 L2 完全覆盖；拒绝即零写入 | `packages/runtime/governance`（`permission-mutation.ts`） | A3（区间外扩张拒绝、零写入） |
| 下一次调用生效：代际发布 + 每调用重读 + 旧授权失效 | `packages/runtime/src/plugin/vnext` | A3（下一次调用看到新代际） |
| 两个计数器拆开、缓存键同时带两个数 | `packages/runtime/src/plugin/live` + `packages/runtime/permission-lifecycle` | A26（两个数正交） |
| 档位只收状态名、cells 只认蓝图、切换产生事实 | `packages/domain/policy` + `packages/runtime/governance` | A27（切换请求带 cells 即拒） |
| 能力域否决在装配之前生效 | `packages/domain/policy` + `packages/tools` | A48（装配前即不可用，`none` 工具同样受约束） |
| `route: leader` 在 pre-execute 截走、同一轮同步转交、由 Leader 自己的计划代执行、事实区分执行者 | `packages/runtime/src/plugin/vnext` + `packages/tools` | A22（截走与代执行归属） |
| 事实字段清单落地（含 `governed: false` 形态） | `packages/runtime/admission` + `packages/runtime/settlement` | A24（未受管）、A22（代执行） |

## 最容易犯的严重错误

**错误**：把范围轴的“取小”和效应轴的“分层取胜”混成一句“取更严 / 取交集”，用一个函数算完两道轴。

**后果**：要么上层放宽永远不生效（静默收紧，功能失效），要么格子范围被当成可以覆盖成员上界（静默放宽，越权读到上界之外）。

**提前发现的办法**：拿反例二（模板 `deny` + 实例覆盖 `allow`，期望 `allow`）与反例一（格子范围宽于上界，期望解析期即拒）
各写一条用例；两条都过才说明两套算子没有混在一起。

**错误**：把“没有任何层匹配到规则”当成允许，或用上层某个默认值冒充“本档没有意见”。

**后果**：`restricted` 形状里一条规则都没匹配的坐标会被执行，权限从“默认拒绝”退化成“默认允许”；而且只在冷门路径上出现，
常规用例发现不了。

**提前发现的办法**：构造一个“只在 `deny` 段写了一条无关路径”的 lane，对另一条路径发起调用，期望 `deny` 且事实里档位标签为空；
再断言实现里不存在“无匹配 → allow”的分支。

**错误**：让档位（`policyStates`）携带可放宽的格子，或接受切换请求里带 `cells`。

**后果**：等于在信封之外开了一条静默放宽通道——作者写一个“研究模式”就能放大权限，任何硬信封都拦不住；运行期调用方还能
直接写入任意格子，蓝图变成不可审计的第二真相。

**提前发现的办法**：解析期用例断言 `{kind: allow}` 必报 `_POLICY_STATE_WIDENS`；运行期用例断言带 `cells` 的切换请求
被拒（`_POLICY_STATE_CELLS_FROM_RUNTIME`）且零写入。

**错误**：运行时权限变更复用了成员实例代际（或反过来），两个“第几次”共用一个数；或把调用级计划写进 `E_io`/缓存。

**后果**：改一次权限就让计划缓存与事件去重按“成员重建了”处理，重建成员又会莫名其妙地让权限判定以为换了代际；
缓存键失效范围失控。把本次批准并进策略范围则让下一次调用继承这次授权，等于批准可以扩权。

**提前发现的办法**：一条用例做两步——先改权限再断言 `generation` 前推而 `instanceGeneration` 不变；再重建成员断言
`instanceGeneration` 前推而 `generation` 不变。另一条用例断言批准后的缓存键与下一次调用的 `E_io` 都不含申报范围。

**错误**：把 `route: leader` 当成一个权限层（写进层序、或指望它“顺带授予”权限），或把它实现成异步挂起/第二派发路径。

**后果**：要么成员自己的 lane 被错误地套到代执行上（Leader 被成员的范围反向收窄，功能失效），要么以为路由等于授权、
漏掉“代执行用的是 Leader 自己的有效计划”这一事实；异步化还会让结果脱离同轮上下文，审计分不清是谁执行的。

**提前发现的办法**：用例断言被路由调用在 pre-execute 即被截走、成员执行面零调用、同一轮内由 Leader 走同一条派发路径执行、
结果逐字回给成员，且事实同时含 `executedBy`、`onBehalfOf`、`payloadDigest`；再断言层序实现里没有 `route` 这个标签。

## 证据边界

本篇对现状编译/解析代码的引用只作定位；v6 的 `capabilityPolicy` 闭集、`ioCeiling` 收窄与档位形状尚未实现，本篇描述的是目标语义。两轴定律的来源是冻结的 `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md`，不是本篇。
