# 蓝图 v6 与执行面重构 —— 设计提案（2026-12-10）

> **日期**：2026-12-10 ｜ **状态**：设计提案，尚未生效 ｜ **性质**：`docs/plans/memo/` 下的阶段选型 memo，不是权威层。

## 1. 定位与生效条件

这一套回答两个问题：**下一代蓝图长什么样**，以及**它怎么被执行**。它**不**回答"今天该干什么"。

**它不是当前权威，也不取代任何当前权威。** 今天的阅读起点仍是 `docs/design/`（`README.md` 入口）；当期执行计划仍是 `docs/plans/active/alpha5-sandbox-first/`；合同六字段的唯一权威仍是 `dev/engineering/current-authority.json` 指针解析到的不可变快照。**本提案不改那个指针，也不新增权威层**——它与冻结文档冲突时，按 `AGENTS.md` 的文档权威序裁决。

**生效需要同时满足四条**，缺一条就仍是提案：

1. 六个字段进入 `current-authority.json` 的快照（否则没有任何 gate 会读它）；
2. 逐项保留/替换清单（§2）被裁决，不是默认成立；
3. §7 的阻塞项全部关闭；
4. `docs/design/` 里对应条目被**显式改写**为 v6，而不是让两套设计并存。

在此之前，任何实现按 v6 写的代码都是**未被要求的实现**。

## 2. 与现行设计的关系（逐项保留 / 替换）

v6 是**断代**：`schemaVersion` 只接受 `6`，没有 v1–v5 转换器，不双解析。断代不等于全部推翻——下表是逐项清单，未列出的条目按"保留"处理并仍以 `docs/design/` 为阅读点。

**保留（语义不变）**

| 条目 | 现状锚点 |
| --- | --- |
| 两轴定律 `EffectiveIo ⊆ MemberCeiling ∩ ToolRestriction` | `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:18/:33` |
| 三段时间结构：蓝图 → 编译 → 执行；产物不可变，带 digest 与代际 | `docs/design/27-execution-plane.md` |
| 权限效应三分 `allow`/`ask`/`deny`；`deny` 只能被新蓝图替换 | `docs/design/23`、`25` |
| 信封 = **令牌集**，不是范围上限；扩张要授权，收窄不要 | `docs/design/23` |
| 15 个 `team_*` 协调工具、Team mode 术语 | `docs/terminology.md:21` |
| 平台只承诺 Linux；后端能力不足拒绝启动，不回退 | `docs/design/10-constraints.md` |
| 上游不改一行；R1–R3 取代旧口号 `CORE PATCH BUDGET = 0` | `AGENTS.md`、`docs/design/10` §2 |
| 20260829 四份冻结文档的语义权威 | `docs/plans/finished/` |

**替换（本提案主动废止的现行条目）**

| 现行条目 | 换成什么 | 代价 / 风险 |
| --- | --- | --- |
| `schemaVersion` 3/4/5 三条解析路径 | 只有 v6；v3–v5 解析器在 P5 删除 | 旧蓝图不能加载，必须重写并重建团队 |
| `memberIoCeilings`（`{templateId, io}[]`，v4 家族） | 模板 `ioCeiling` + 实例 `ioCeiling?` 收窄；实例上界随 `members[]` 走 | 删除一个已实现且被测试的家族 |
| `members[].memberId` | `members[].id`（`MemberInstance.id`） | 与现行术语正名一致；旧名字是禁用词 |
| `toolBindings[]` 与 `execution.{implementationOrigin,executionBoundary}` | 成员格 `tools.<name>` 承载 `authorization`/`io`/`route`；执行器类别来自**挂载描述**，不写在蓝图里 | 蓝图不再能声明执行器来源；改由装配期校验 |
| `capabilities` 块（operation 级权限面的**唯一**生产者） | `capabilityPolicy`（域级、**只否决**）+ 两个区间信封 | **operation 级权限面失去生产者**，见 §7 阻塞 4 |
| `policyStates` 条目 `{id, description, fields}` | 档位 = 一组可切换的格子 + 允许的覆盖家族 | 现有 104 条权限约束的落点要重排 |
| 询问 = 执行对象携带一次性收据（工具名 + 编译边界 + shell 类 + `commandSha256`） | 询问 = 模型申报的 `permission_ask` 载体 + 内嵌调用 | **方向相反**，是本次最大争议点，见 `04` |
| 执行面两条路径（Service 侧受限 Provider / OS 侧一次性受限子进程 + 持久 PTY） | 一次编译、两种执行器（`sandbox-subprocess` / `sandbox-pty`），按会话键换代 | `pty` 的 `chmod` 与整段封网在本机不可证，见 `02` 证据边界 |

**术语口径**：设计正文一律用 `MemberInstance.id`。引用**今天的代码符号**时逐字保留（例如 `spec.identity.memberInstanceId`），那是实现拼写，不是设计术语；不要把代码拼写当成新术语引入正文。

## 3. 七节结构（本套怎么读）

| 节 | 文档 | 读完能回答 |
| --- | --- | --- |
| 一（定位与生效） | 本篇 §1–§2、§7 | 这份东西算不算数、换掉了什么、还差什么 |
| 二（蓝图语言） | [`01-BLUEPRINT-V6.md`](./01-BLUEPRINT-V6.md) | 作者写的 YAML 里每个字段是什么、哪些值合法、写错报哪个码 |
| 三（执行面） | [`02-EXECUTION-PLANE.md`](./02-EXECUTION-PLANE.md) | 一条调用最终在哪个进程、哪个沙箱、用哪种机制执行 |
| 四（策略与权限） | [`03-POLICY-AND-PERMISSION.md`](./03-POLICY-AND-PERMISSION.md) | 允许/询问/禁止由哪一层决定；运行时改权限改的是什么 |
| 五（询问与审批） | [`04-ASK-AND-APPROVAL.md`](./04-ASK-AND-APPROVAL.md) | 什么时候弹人审、带什么、批准后谁执行、执行几次 |
| 六（交付与验收） | [`05-DELIVERY-AND-ACCEPTANCE.md`](./05-DELIVERY-AND-ACCEPTANCE.md) | 先做哪步、每步改哪些文件、验收用例是什么 |
| 七（未决与阻塞） | 本篇 §7 | 哪些事没定，定了才能开工 |
| 交叉复核（2026-12-12） | [`06-RECONCILIATION-20261212.md`](./06-RECONCILIATION-20261212.md) | 本套写完之后 master 上变了什么、哪几处事实已过期、§7 五个阻塞现在各差什么、以及新增的阻塞 6 |

`01 → 02 → 03` 是依赖顺序：语法定义坐标，执行面消费坐标，权限在坐标上判定。

## 4. 全篇共同约定

1. **一个概念一个词汇**，不造同义词；禁用词见 `docs/terminology.md`。
2. **闭集写全**：凡"只能取这几个值"的字段，列全取值并给出越界错误码。
3. **不写"建议/可选方案"**：确有实现自由度时写"必须满足的约束"，不写菜单。
4. **不写设计史**：只陈述结论与约束。本提案与现行的差异集中在 §2 一张表里，不散落在各篇。
5. **错误码**蓝图校验形如 `_UPPER_SNAKE`，运行期形如 `UPPER_SNAKE`，每个码在同篇给出触发条件。
6. **引用代码位置**用 `path/to/file.ts:行号`；行号是定位线索，不是契约。
7. **每篇结尾有 `## 证据边界`**，写清"哪些是现状、哪些是目标、哪些没验过"。

## 5. 与另外两件事的边界

- **PTY 控制链的最小修复**是**另一个 PR**，走 `docs/plans/issue-fix/`。它修的是"模型的 `bash` 没走到成员自己的受限终端"这一条断链，不改语法、不改蓝图版本、不改权限模型。**不要把它和本提案混在一个 PR 里**：混在一起会让一个可以立即验证的修复被一个尚未裁决的断代拖住。
- **`docs/design/` 的现状审计**（`40-implementation-status.md` 的 IS-01…IS-62）仍以 `docs/design/` 为准。本提案里的"未设计"条目与该审计的 8 条 `未设计` 行有重叠（`capabilityPolicy`、`policyStates` 形状、`requirements`、`memberIoCeilings` 等），重叠部分以审计的行为事实为基础，但结论属于提案，不写回审计。

## 6. 最容易犯的严重错误

**错误**：把本套当成"已生效的设计"，照它改代码或改 `docs/design/`。

**后果**：两个权威同时存在，机器可判定的面（`current-authority.json`、gate）看不到第二个，实现与审计长期对不上。

**提前发现的办法**：动手前先读 §1 的四条生效条件；任一不满足就停下，把改动留在提案里。

**错误**：只读 `01` 就当理解了 v6，忽略 §2 的替换表。

**后果**：按新语法写了蓝图，却仍按旧的 `capabilities` / `toolBindings` 心智模型解释权限，operation 级权限面静默消失。

**提前发现的办法**：§2 替换表的每一行都要能指出"新位置在哪、旧位置谁来顶"；指不出就是设计缺口，记进 §7。

**错误**：把"未实现"当成"可以晚点再说"，于是新语法先落地、被删掉的机制没有替代者。

**后果**：`capabilityPolicy` 只否决不授权，`capabilities` 一删就没有任何东西产出 operation 级权限面——门恒绿，权限面实际空缺。

**提前发现的办法**：任何"删除"条目必须同时给出**新生产者**或**明确的收窄声明**；只写删除不写替代的条目，一律按阻塞处理。

## 7. 未决与阻塞（未关闭前不得开工）

1. **身份裁决**：`members[].id` 是 `MemberInstance.id` 本身，还是仅创建期 roster 槽位？两种答案决定运行期 `team_create_member` 的命名空间。
2. **指针**：v6 是否进入 `current-authority.json` 六字段。不进入 = 永远是提案。
3. **静默失配位点**：`packages/domain/blueprint/src/validate.ts:1789-1800`（按 contentHash 分发）、`packages/runtime/team-services/src/product-assembly.ts:731`（`[4,5]` 版本集合）、`centre-config.ts:68`（`=== 5`）。三处都按版本号分支，v6 落地时它们不报错，只是走不到。
4. **operation 级权限面的新生产者**：`capabilities` 删除后由谁产出。`capabilityPolicy` 是 deny-only，不能顶替。
5. **两轴的时间差**：编译期冻结（`compile.ts:87/:176/:237` → `product-assembly.ts:1399` → `Binding.perTool`）与运行期逐调用（`overlay-decision.mjs:153`、`:244-260`）如何对齐；不对齐则"运行期改权限"只在档位粒度成立。

## 8 复核（2026-12-12，只追加）

- **工具数已过期**：§2 保留行的「15 个 `team_*`」现为十六（`docs/design/05-product-definition.md:117`、`docs/design/22-capabilities-and-tool-io.md:181-223`）。第十六项 `team_shell_task` 是「operation 级、逐次、可审批」面的第二个真实消费方，直接加重 §7 阻塞 4。
- **§7 阻塞 3 与 5 可自行关闭**：三处静默失配锚点原样成立、属实现问题；「两轴对齐」已有发货答案（编译一次 + 逐调用在旁边咨询），问句应改成「v6 是否承认这个分工」。
- **新增阻塞 6**：`docs/design/04-decision-register.md:151` 的 T4 #5 仍在册（保留三信封族、不引入第三 envelope），与 §2 删除 `capabilities` 直接冲突，需要一条带日期的取代记录。
- **生效条件 4 有了机器面**：T14 之后与 `docs/design/06-core-design-specification.md` 冲突的条目必须进 `dev/engineering/core-spec-control.md` §3 台账，改 `06` 字节要走 §2 的 `R<n>`；「进 `current-authority.json` 指针」退为收口顺序的最后一步。
- 逐条证据与建议顺序见 [`06-RECONCILIATION-20261212.md`](./06-RECONCILIATION-20261212.md)。本卷不因此改变提案效力：上述事项仍待裁决。

## 证据边界

本篇的**现状锚点**（`docs/design/`、`ARCHITECTURE.md`、`validate.ts` 等）是读代码与读文档得到的定位，只证明"今天是这个样子"。§2 的替换表、§3 的七节结构、§7 的阻塞项都是**提案判断**，没有经过任何裁决或验收。本提案没有被任何 gate 读取，也不产生任何测试结果；`05` 里的 A1–A48 一条都没执行过。
