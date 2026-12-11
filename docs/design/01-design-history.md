# 01 设计主线史

> 本篇承载 `04-decision-register.md` 的 2 条当前裁决：T7 #13（旧执行体系退役改为「退役先于开发」，写在 §5.3）、T11 #1（`packages/` 九包结构冻结，写在 §2.2）。本卷主体是 T1–T9 各主题的**时序叙述**，承担那些行「被取代的历史版本」列的叙述面（其余当前裁决在 `04` 的对应 T 段）；T10 交付归 `12-delivery-and-release.md`，T11 测试纪律归 `docs/TEST_METHODS.md`，T12 权威治理归 `00-authority-and-generations.md` 与 `04`。
本卷回答一个问题：**Team mode 的设计主线是怎么一步步长成今天这个形状的，每一步当年在回答什么问题，又是因为什么被后一步改写。**它按四个阶段展开（对象模型定型、权限面、硬治理、沙箱优先），并在末尾单独拆出三个转折点，因为那三处不是"又加了一层"，而是**同一个概念的定义被换掉了**。

本卷只写设计与理由，不写代码现状。某条设计今天是否真的在跑、跑到哪一步、还有哪些红灯，属于 `40-implementation-status.md` 与 `41-audit-findings.md` 的地盘。本卷也不打算枚举全部设计文档（那是 `02-design-inventory.md`），也不裁决被否掉的设计（那是 `03-rejected-designs.md`）。

## §0 读法

### 0.1 四问结构

每个阶段都按同一个骨架写四节，顺序固定：

1. **当时的设计问题**——那个时间点上真正卡住的东西，不是回顾时觉得应该卡住的东西。
2. **当时的答案**——当时的文档是怎么回答的，锚到原始文本，不锚到后来的转述。
3. **为什么被后段改写**——改写它的不是审美，是判定依据；每条都给出后段文档里的判定锚点。
4. **留下了什么仍然有效**——被改写的是定义，不是全部；残留的那部分今天仍然在承重。

四节之间不是"错误 → 纠正"的关系。"当时的答案"在它自己的代际里通常是成立的；被改写往往是因为**它成立的前提在下一次扩张中不再成立**，而不是因为它当时算错了。凡属"当时就算错了"的，本卷会明说，并给出当时就能看出来的证据。

### 0.2 代际标注

本卷所有权限与执行相关的断言都带代际。层名沿用 `docs/design/CANON.md` §4 的三层框架：历史语义层（20260829 基线）、阶段设计层（pre-alpha3 / alpha2 / alpha4 / alpha5 / alpha6）、形状层（`docs/BLUEPRINT-VERSIONS.md` 一族）。一句"权限是这样判的"如果不说明是哪一代哪一层，在本卷就算缺陷。

### 0.3 引用约定

引用一律写成 `相对路径:行号`，路径相对仓库根；commit 引用写 9 位短 sha。**不写悬空链接**：凡本卷点到的路径都在仓库内存在（本文已显式声明退役或不存在者除外，如 `docs/design/`、`packages/permission/**`）。长文档首次出现写全路径；同一段内的续指可写成 `:NN`，指代该段最近一次出现的完整路径。

### 0.4 与 CANON 层名的关系

`docs/design/CANON.md:121-135` 给了 L0–L4 五层骨架（租户硬界 / 蓝图声明权限 / 运行时耐久变更 / 单次调用判定 / 执行面）。本卷用这套层名做**回溯标注**，但层不是阶段：一个阶段可能同时动两层，一层也可能被两个阶段先后改过。层名是坐标系，阶段是时间轴，两者不可互换。

## §1 主线总览

一句话的主线：**这套设计一直在把"信任"从运行时挪到加载期，把"承诺"从文档挪到真实执行路径。**

四次挪动对应四个阶段：

| 阶段 | 时间锚 | 当年卡住的问题 | 答案落点 | 改写者 |
| --- | --- | --- | --- | --- |
| 对象模型定型 | 2026-08-29 冻结四份 | 成员不是一个真实 Agent | TeamBlueprint→TeamSession+TeamDomain→MemberInstance | 未被推翻，被下游继承并补洞；冻结 ≠ 现行，论题级裁决见 `04-decision-register.md` |
| 权限面 | Alpha.2 / Alpha.3 | 谁能批、批一次管多久 | 运行时耐久 grant + Leader 信封 | 硬治理（Alpha.4） |
| 硬治理 | 2026-10-07 | grant 即权限，无编译期上界 | 加载期编译 EffectiveCeiling + deny-only 覆写 | 沙箱优先（Alpha.5） |
| 沙箱优先 | 2026-11-01 起 | 能调工具 ≠ 能碰什么 | Member × Tool 两轴编译进 Service 与 OS | Alpha.6 与自身 PoC 收口 |
| 权威规则改写 | 2026-12-09 | 四份冻结文档被当作语义唯一权威 | last decision wins；`docs/design/` 成为唯一权威设计集 | owner 裁决（`AGENTS.md` §文档权威序） |

三个转折点不在表里，因为它们跨阶段：① 权限的定义从"运行时写入"换成"加载期编译 + 耐久 deny-only 覆写"；② 执行的定义从"Service 侧校验"换成"两轴上界编译进两条真实执行路径"；③ 文档权威的定义从"可变文件里的内嵌块"换成"指针 + 不可变快照"。三个转折点都在 §6 单列。

## §2 阶段一：对象模型定型（起源）

### 2.1 当时的设计问题

2026-08-29 那批文档面对的不是"权限怎么做"，而是更靠前的一件事：**legacy Team mode 里，成员不是一个能被追问的对象。**

legacy 把团队成员的生命周期摊在 Team SessionEvent 流里——成员是被事件描述出来的，不是被对象承载的。后果有两个，都是结构性的：

- "谁在跑这一轮"无法从对象模型回答，只能从事件流回放推断；
- 控制面（谁该被批准、谁该被通知、谁该被归档）与数据面（模型看到什么、能做什么）纠缠在同一条事件通道上，任何一侧的改动都会漏到另一侧。

`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:58-70` 用一张"错误读法 → 取代"的十三行表把这件事讲得很直白：十三行里有三行（`:58`–`:60`）成组地拆同一件事——legacy 把 Team 状态写在 Session log / SessionEvent 里的读法。其中 `:58` 明确 TeamDomain sidecar 才是耐久权威，`:61` 明确 `MemberInstance` 是 Team-owned Agent 加 Session 的组合体，`:66` 明确 TeamSession 与 AgentPreset 是正交的两件事。

### 2.2 当时的答案

答案可以压成三句，每句都有原文锚：

**第一句：对象链是 `TeamBlueprint → TeamSession + TeamDomain → MemberInstance`。**`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:99-103` 给出三分层：作者侧 `TeamBlueprint / LeaderTemplate / MemberTemplate`，实例侧 `TeamSession / LeaderInstance / MemberInstance`，两侧不混用。`:300` 给出 `TeamBlueprint` 的定义——「一个完整、稳定、可复用、可版本化的团队定义」。字段名从这一天起就是 `MemberInstance.id`，正名记录在 `docs/design/CANON.md:72-73`。

**第二句：耐久权威在 sidecar，不在事件流。**`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:58` 与 `:1207`（binding authority 落在 TeamDomain 的 `SessionBinding`）是同一条线的两端：Team 自己的状态由 TeamDomain 承载，宿主的事件词汇只描述宿主自己的事。

**第三句：禁止新增 Team-specific DSH SessionEvent 词汇。**`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:60` 是一句禁令，不是建议。理由在 `:1030-1044`：Team 专有事件词汇会顺链渗进 `core known-events/types`、session persistence generators、Chat/Trajectory 特殊集成与生成型文档目录，最后与 upstream 耦合，和 0-core 目标直接冲突；该节因此把分工定成「Team control plane -> TeamDomain，Agent first-person execution -> native DSH Session」。宿主的 session 事件词汇里没有 approval / intervention / escalation 的对等物（intervention 的动作集见 `packages/remote/src/contracts/params.ts:2472-2477`），硬塞就等于借宿主的词说 Team 的事，一旦宿主改词就全错。

还有一条元规则，它后来成了整个仓库的宪法级约束：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:86`——「不得先打临时 core patch 再『以后清理』」。这句话此后的形态是一组规则：2026-12-09 之前写作口号「`CORE PATCH BUDGET = 0`」加 `CORE_SEAM_BLOCKER`，之后写作 R1–R3 加 `CORE_SEAM_BLOCKER`（退役理由见 `10-constraints.md` §2.1）；两种写法下，任何需要改 upstream 源码才能落地的路径都是**阻塞**，不是待办。

包结构也是这一天冻的。`docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:741` 把 9 个包（`contracts / domain / storage / runtime / tools / remote / client / legacy / testkit`）与它们的归属一次钉死：policy / compatibility / Blueprint 归 `packages/domain/**`，TeamDomain 归 `packages/storage/**`，Binder / Activation / Projection 归 `packages/runtime/**`。这条规则的价值不在于"分了 9 个包"，而在于**它规定了什么东西该出现在哪个包里**，从而让后面每个阶段都能问一句"这个新概念归谁"。**当前裁决**：包边界不止"归谁"，还包括每个包**不许装什么**——`packages/contracts` 只放跨 host/client/package 的稳定 serializable contracts（IDs / DTOs / remote request-response / error codes / schema version constants / projection DTO / compatibility DTO），并显式禁止 business state mutation、Cordis service implementation、storage implementation 与 React（开发计划:1356-1374）；`packages/tools` 只调用 Runtime public façade，禁止直写 TeamDomain 表、直接创建 Agent、窥探 DSH 私有状态（开发计划:1460-1468）；`packages/legacy` 只做识别与导入（`.dsh/teammates` → `LegacyWorkspaceTeamBlueprint`、公开数据允许范围内的只读元数据、旧配置导入助手），**不承载 live runtime**（开发计划:1522-1530）。这三条在 2026-12-09 的权威序改写中未被任何更晚决策显式废止，因此仍然 binding；被取代的是「包边界只用来回答归属」这一早期读法，不是这三条本身。

### 2.3 为什么被后段改写

严格说，**对象模型本身没有被改写**。四份 20260829 文档是历史基线（`docs/design/CANON.md` §4 把这一层定义为历史语义层）：在它们覆盖的论题上，晚出现的决策已取代它们，当前裁决以 `docs/design/04-decision-register.md` 为准；三分层与 sidecar 权威在每一代都被继承。

被改写的是这个模型的**覆盖范围**。阶段一回答的是"团队由什么构成"，它没有回答"构成之后的两个面怎么治理"：

- **权限面没有编译步骤。**对象模型里成员带权限，但权限从"作者写下的一段声明"到"某次调用被允许"之间是一条直线，中间没有编译期与运行期的分层。这个洞在 Alpha.3 之后被点名：`docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:17` 用一句话把整条主线的问题重述了一遍——「同一个概念存在多个局部正确、全局却不一致的事实源和执行路径」。这句诊断的尖锐之处在于，它说的不是某个字段写错了，而是**模型允许同一种事实以多种形态存在**。
- **执行面完全缺席。**阶段一的模型里，"成员能调这个工具"与"这个工具被调起来之后能碰什么"是同一句话。这个缺口要到 2026-11-01 的沙箱优先 memo 才被正面命名（见 §5）。

所以阶段一的"被改写"是**边界外扩**，不是定义替换。这也解释了为什么后来的文档在讲权限时仍然先复述一遍对象链——它没有作废，只是不够用了。

### 2.4 留下了什么仍然有效

四条今天仍然承重：

1. **sidecar 耐久权威。**每一次权限治理的写入都落在 TeamDomain 里（Alpha.4 之后具体是 ledger 加 overlay），没有一次退回事件流。
2. **两平面分离。**控制面独立于 DSH SessionEvent，这条在 Alpha.6 的 ReviewCapability 里被再次当作前提使用（`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:98` 那个 `ReviewCapability` 接口，仍然只认 Case/leg，不认 session 事件）。
3. **宿主 seam 的零改写。**它从一句元规则变成了机器核验项（`docs/alpha2-capability-completion-code-review.md:203` 点名 `scripts/verify-zero-core.mjs`）。这条约束的原名是「`CORE PATCH BUDGET = 0`」，于 2026-12-09 退役为 R1–R3（退役理由见 `10-constraints.md` §2.1；旧名在历史基线与本段按原样保留）。沙箱优先阶段要 fork 执行基础设施插件时，这条约束没有被取消，而是被重新划线：模型可见的 `ToolDefinition` 一律不许 fork，基础设施插件在具名缺口下允许有限 fork（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:85`），且这类 fork 自 Retire 日起必须整体替换并登记（`dev/engineering/forked-upstream-plugins.yaml`）。
4. **9 包归属规则。**Alpha.4 让 `AuthorityEnvelope`、matcher AST、effective-ceiling 格都进 `packages/domain`，runtime 只做 adapter（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1090`）——这正是对 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:741` 的一次具体执行，不是新规则。

### 2.5 补记：一个容易被漏掉的决定——冻结发生在 mint 时

阶段一还做了一件当时看起来只是"绑定"的事，但它的后果一直延伸到阶段四，所以单独补记。

`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:300` 把 `TeamBlueprint` 定义成一个完整、稳定、可复用、可版本化的团队定义；落到运行时它是一份被保存的源文档（`docs/blueprint-authoring.md:58-60` 记着 mint 时那一行存的是源文本加摘要）。既然是源文档，就有"文件被改了怎么办"的问题。阶段一给的答案不是"禁止改文件"，而是一个更强的构造：**TeamSession 铸造时，蓝图被冻结进运行时的 Blueprint registry，registry 那一行存的是源文本加 `contentHash`，被绑定的 Team 解析的是那一行，永远不是磁盘上的文件。**

这段定义的完整表述在形状层 `docs/blueprint-authoring.md:53-71`，而且它开头就先打消了一个非常自然的误读：

> 「**Frozen means the runtime AUTHORITY no longer changes — it is NOT an OS file read-only bit that guarantees the user cannot edit the file.**」

紧接着三条后果（`docs/blueprint-authoring.md:58-71`）：外部编辑一个已冻结的文件**不改变任何 Team 或运行时权威**，registry 的冻结副本继续服务所有已绑定 Team；同一 revision 的重复保存**永远不能改变**已绑定 Team 的快照，因为 `(blueprintId, revision)` 这个身份的那一行已经存在且是权威；要改一个活着的 Team 的蓝图，只能写一个**新 revision**（新身份）并绑到新的 TeamSession，老 Team 保留它自己的冻结快照。

这条设计在阶段一的语境里只是"把绑定做实"，但它在后面三个阶段的每一次改写中都充当了地基：阶段三讨论"哪一版文档的语义适用"时，前提是"绑定的那一行不会变"（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1080` 里"冷恢复解析绑定的 Blueprint"就是这个 registry 行）；阶段四讨论"`memberIoCeilings` 什么时候生效"时，前提同样如此（`docs/BLUEPRINT-VERSIONS.md:38` 说受治理的 realm 从 `memberIoCeilings` 编译每个 Member 的 ceiling）。**如果冻结是"文件只读位"，那么每一次外部编辑都会静默改写一个正在运行的团队的上界；把冻结做成身份，才让后面所有"编译期"的说法有意义。**

### 2.6 四份各自覆盖的论题，及各自被谁取代

四份文档常被当作一份文档的四个部分，实际上它们的分工有重叠也有缝隙。以下只记各自覆盖的论题与历史作用；这些论题上的当前裁决逐条登记在 `docs/design/04-decision-register.md`，本文不复述，也不推断未标明的替代映射。

- **Architecture**（`DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`）覆盖**对象与语义**：谁是谁、什么状态归谁、哪些词不许用。它的十三行"错误读法 → 取代"表（`:58-70`）是四份文档里唯一一处专门列举"读者会怎么读错"的地方。
- **Task Decomposition**（`DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`）覆盖**边界与执行方法**：包归属（`:741`）与审查方法。它开头就写了一句自我限定——它在正式拆包前对第三份文档做了面向 Agent 执行的专项审查，并发现"package-level parallelism 不足以保证安全"，因为多个任务即使修改不同 package 也可能共同依赖同一 contract（`:20-28`）。这条发现是后续所有"文件所有权"纪律的源头。
- **Development Plan**（`DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md`）覆盖**落地顺序**。它把对象链写成了一个可执行序列：`MemberTemplate → ActivationProvider → MemberInstance(instanceId) → ctx.agents.create()/resume() → TeamDomain binding → TeamDomain aggregate projection`（`:219-224`），并明说「这不是"小版本重构"」。
- **UI Design**（`DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md`）覆盖**交互面**，与前三份的重叠最少。

有意思的是这个分工留下的缝隙：**四份都没有覆盖"字段形状与执行语义的对应"**。Architecture 讲语义但不列字段，Development Plan 讲顺序但不讲形状，UI 讲交互不讲执行。§5.5 会看到，这个缝隙在阶段四以"形状层"的形式被补上，但补的是"哪个版本有哪个字段"，不是"这个字段在执行时意味着什么"。

## §3 阶段二：权限面（Alpha.2 / Alpha.3）

### 3.1 当时的设计问题

阶段一之后，团队能跑起来了，紧接着的问题是：**一次工具调用，谁有权批准，批准一次能管多久。**

这个问题在当时被拆成三个更小的：

- 判定发生在哪——调用前还是调用中；
- 一次批准的作用域是什么——一个操作指纹、一棵子树、还是这个工具的全部调用；
- 批准的状态存在哪——内存、进程内的表、还是耐久存储。

前两个是语义问题，第三个是权威问题。事后看，Alpha.2 把前两个答得很扎实，第三个答得"故意留白"，而留白正是下一阶段被改写的地方。

### 3.2 当时的答案

**Alpha.2 的答案：只做调用前判定，明确不做 durable grant。**`docs/plans/finished/dsh-agent-team-alpha2-permission-boundary-hardening.md:11` 是文件头的一句边界声明——「不实现 alpha.3 的动态 `grant_instance` / durable grant」；`:824` 把 durable grant 显式留给 alpha.3；`:1758-1759` 在收尾清单里两项都写 NO（dynamic grants introduced: NO / durable grants introduced: NO）。这不是没做完，是**当时判定"先把 pre-execute 判定链做对，再谈持久化"**。

同一条判定链的产物是今天仍然在用的三件套：`operationFingerprint`（一次调用被压成一个可比较的身份）、guard（执行前的最后一道闸）、`allow-consumed`（一次批准被消费恰好一次）。`docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:387` 把这一套称作 deferred guarded approval 并明确"保留"，说明它在 alpha.3 的重构里被继承而不是重写。

**Alpha.3 的答案：把批准变成耐久状态，把 Leader 的操作范围变成一个信封。**Alpha.4 的 ADR 在回顾段里写得最准，直接引：

> `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:50`——「Alpha.2 introduced canonical operation permission resolution and synchronous exact-operation approval. Alpha.3 introduced durable `PermissionOverlaySnapshot` state, runtime permission mutation, and the Leader `permissionMutationEnvelope`」。

同一份 ADR 的 `:52-61` 列出了 Alpha.3 交出的八件原语：canonical identities（操作身份的规范化）、exact / subtree / fingerprint 三种作用域语法、`deny < ask < allow` 的阶梯、effective before/after 比较、区域划分与 fail-closed 封闭、append-only 快照加 generation/CAS、durable ControlRequest / ControlDecision 基础设施。

八件原语里，只有前两件是"能力"，其余六件是"约束与基础设施"。这个配比是阶段二最关键的设计事实：**Alpha.3 在给自己上枷锁的同时，也把"权限可以运行时写"这件事变成了正统。**

### 3.3 为什么被后段改写

改写的判定依据不在 Alpha.4 的正文，而在它给自己写的审查记录里。`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:3` 记着这个 ADR 过了三轮审查，第三轮对 ceiling 模型直接 BLOCK——也就是说，**改写是被审查逼出来的，不是作者事后反省**。

具体的改写有两条，性质完全不同：

**第一条：把"运行时 grant"降级为"在编译期内的一次性授权"。**Alpha.3 的 `PermissionOverlaySnapshot` 原本是权限的**来源**；Alpha.4 之后它只能是权限的**覆写**，而且只允许往紧的方向覆写。今天的机器表达在 `docs/design/CANON.md:128-129`：L2 层的 `permission_overlays` 在语义上承载 deny-only 覆盖（存储列的词汇仍是三值），能表达 allow / ask 的只有 L1 的编译结果，「这是设计选择不是缺陷」。同一份 CANON 的权限分层骨架（`docs/design/CANON.md:121-135`）把这一段写成跨文档共用的层；主题级出处见 `docs/design/04-decision-register.md` 的 T3。

**第二条：把 envelope 从"授权来源"改成"限制"。**Alpha.3 的 `permissionMutationEnvelope` 读起来像"Leader 被授予了什么"；Alpha.4 之后它在操作平面上只是限制。原文见 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1070`：合法性是 `mayReview(reviewer, case) AND desiredEffect <= grantCeiling(reviewer, scope)`，而且「two functions, never one `min()`, because ladder position and ceiling reach are different types」。同一句还规定 `bindingDocs` 是**位置性**的：Leader 受两份文档约束，Human User 只受硬上界，Human Admin 不受约束，无匹配规则不贡献任何收窄。

这两条改写的代价是可见的：Alpha.4 必须同时维持两套代数到切换点。`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:823`（A2-4）写得很清楚：v1/v2 绑定的 Team 在 PR7 之前保持 existential coverage 语义，v3 用 effective-ceiling 语义，两套必须在同一个 commit 上各自有测试，「The swap is behaviour-visible on live blueprints and is currently untested」。一份设计要并行养两套语义，通常说明它正在换心脏。

### 3.4 留下了什么仍然有效

阶段二留下的东西比它被改写的部分多：

1. **`deny < ask < allow` 的阶梯。**这条从 Alpha.3 起没变过，Alpha.4 只是把它放进格里（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:196` 那一步求值）。
2. **三种作用域语法（exact / subtree / fingerprint）。**它是 Alpha.6 还要复用的东西：`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:150` 规定 Officer 的升级「必须使用当前 leg 的可信委托资格且仅能沿现有封闭阶梯前往 Human successor」——用的还是这套阶梯与作用域。
3. **单向收紧 + append-only + CAS。**Alpha.4 的复用条款直接点名继承：`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:327` 的标题就是「Reuse Alpha.3 rise classification」，继承项包括 latest-vs-planned 完整比较、静态下层上下文、封闭区域划分、revoke/reveal 分类、未知上下文 fail-closed。改写的是"谁能写"，不是"怎么写"。
4. **一次批准消费恰好一次。**这条从 `docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:387` 一路活到今天，在沙箱优先阶段被再次当作前提：`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:38` 说「批准一次工具调用不等于扩张 Member/Tool I/O 硬上界」，`:115` 把这件事写进类型（`approvedWithinCeiling: unknown; // existing Alpha.4 call-scoped grant, never a ceiling override`）。

## §4 阶段三：硬治理（Alpha.4，2026-10-07）

### 4.1 当时的设计问题

阶段二结束后，权限能被耐久地改了。新问题随之而来，而且比阶段二的问题尖锐得多：

**如果"批准"就是"写进 overlay"，那么批准本身就等于权限。**任何一个能写 overlay 的主体，只要它有写权限，就能给自己发权限；治理退化成"谁手握写入口谁说了算"。

这不是实现 bug，是模型的层级缺失：阶段二只有"判定"和"存储"，没有"上界"。一次批准的作用域（exact / subtree / fingerprint）描述的是**这一次**，而"这个主体最多能被批准到什么程度"这个更上一层的量，没有人算。

同时还有两个附带问题，在 Alpha.4 的计划期被一并处理：

- v1/v2/v3 三代文档的权限代数不一样，同一个 envelope 在三代里可能给出不同判定；
- 权限代码没有单一归属（`docs/design/CANON.md:65` 记着 `packages/permission/**` 不存在、必须 SPLIT 而不是一块现成底座），这意味着"上界"这个概念一旦引入，落点必须先想清楚。

### 4.2 当时的答案

答案是一整套，可以拆成八件，每件都有原文：

**第一件：版本窗口一次收紧到 v3 一档。**`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:58` 就一行：`SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3]`。同节的 `:61-70` 立刻补上三态语义，防止读者把"不支持"读成"拒绝一切"：不支持但身份可解析 = `migration-required`，完全解析不了 = `rejected`。

同节还把三个平面并列钉死，并给了一句判据：「**Three planes, and they never merge into one sentence.** Any wording that lets a reader re-merge them is a defect in this document, not an ambiguity to resolve」——宿主/插件启动（降级启动）、某个 Team 的启动或冷恢复（零 agent 创建地拒绝）、catalog 与迁移面（仍然列出）。三个平面的分离不是措辞洁癖，是因为合并之后会出现"因为宿主能启，所以老 Team 也能启"这种把两种后果搅成一团的推理。

**第二件：上界是算出来的，不是存下来的。**`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:309` 给公式：

```text
grantCeiling(reviewer, scope) = meet over { narrowing(d, scope) | d in bindingDocs(reviewer) }
```

`:313` 补三条限定：`grantCeiling` 是 restriction-only（缺规则不产生收窄）；哪几份文档绑定**只由评审者的阶梯位置决定**，从不取决于受益人、载体或请求种类；两份文档**永远都被求值**，只是绑定是位置性的。

**第三件：单调收紧是可测的性质，不是口号。**`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:205` 一行：

```text
adding a matching rule cannot increase the effective ceiling
```

紧接着一句「Test this property directly」。ADR 侧给出的是同一条性质的推导版：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:226-260` 标题就是「Overlapping rules monotonically tighten」，`:260` 收在「Adding a matching envelope rule is therefore monotonic with respect to authority: it can never increase effective authority」。

**第四件：格是显式的，`undetermined` 是吸收元。**`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1060-1068` 给了一张 5×5 的 meet 表，行列表头都是 `decided(deny) / decided(ask) / decided(allow) / no-authority / undetermined`。表下的 `:1068` 是三句关键裁决：`undetermined` 吸收（任何一格与它 meet 都得 `undetermined`）；求值器从不返回 resolver 的可用性；任何同类规则的可判定性缺失都会把整个作用域变成 `undetermined`。同一行还给出终态集合（mutation 六种、operation 六种），并规定 `authority-undetermined` 永不携带 `requiredAuthority`。

这张表的形状值得单独说一句：**`no-authority` 与 `undetermined` 是两件事，前者是"没有授权"，后者是"算不出来"。**把它们合并成"拒绝"会让审计失去分辨能力——你无法区分"这个操作本来就不许"和"我们的求值器没能力回答"。

**第五件：单写者与归属。**`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1090`（§25.3）把 `AuthorityEnvelope`、matcher AST、effective-ceiling 格全部放到 `packages/domain`，runtime 只经 adapter 注入规范化与包含判定，且「No filesystem access, and no canonical key manufacture, in `domain`」。租户硬界这一层（L0）由 `teamHardEnvelope` 在 runtime 侧承载，authoring 侧的 `BlueprintAuthorityEnvelope` 做加载期校验，两者同一套语法（`docs/design/CANON.md:123-124`）。

**第六件：兼容性不是一个问题，是三个问题。**`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:882` 起是 §20「Migration behavior」，它把迁移拆成恰好三节：Blueprint 加载（`:884`）、冷恢复（`:888`）、存储 schema（`:899`）。这个拆分不是排版，是三种不同后果的分工：**解析一份旧文档失败**、**恢复一个绑定旧文档的 Team 失败**、**读出旧行失败**，是三件需要在不同位置处理的事。把它拆开之后，那条"三个平面永不合并成一句"的纪律才有落点——否则一句"v1/v2 不再支持"会同时断言三件事，而它们各自的正确处置并不相同。

**第七件：谁在说话，由服务端决定。**`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:774`（A1-1）把一条当时还没被写下来的漏洞补成规则：每一个进入求值器或任何治理决策写入的**权威承载值**——发起者权威、**受益人权威**、**operationClass**、评审者 principal——都由宿主已认证会话在服务端派生，「They are never accepted as caller data」；端口用一个服务端铸造的 principal token 取代 `authority` 字面量，任何仍然接收权威承载数据的调用点必须断言 `derived === supplied`，不匹配即 fail closed。这一条被登记为新的安全不变式 #16。

它的重要性在于它处理的不是"某个值算错了"，而是"值是从哪来的"。一个治理系统的权威性最终取决于**谁有权声称自己是谁**；只要有一个入口允许调用者自带权威，上游所有精密的格与单调性都会在那个入口被绕过。阶段三因此把"派生"变成了硬性结构要求，而不是每个端口的自觉。

**第八件：词表被收敛了一次。**`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:40` 定义了 `ApprovalCase`——「logical approval flow across one or more immutable ControlRequest review legs」，也就是把"一次批准"从一个请求抬升为一个可以有多条评审腿的逻辑流；同处还定义了 `InterventionItem`（跨 approval/warning/error 来源的统一观察与交互投影）。`:47` 记着历史词 `teamHardDeny` 在此退役，紧接其后说明历史请求 kind `leader-approval` 与 `user-approval` 为兼容暂留。

这次收敛与 §2.3 引用的那句诊断（`docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:17`，"同一个概念存在多个局部正确、全局却不一致的事实源和执行路径"）是同一个病灶的第三次治疗：先修事实源（阶段二），再修层级（阶段三的上界），最后修词（阶段三的 `ApprovalCase`）。三次治疗的顺序也说明了优先级——**先让同一个词只有一个事实源，再让这个词有层级，最后才让这个词有定义。**

### 4.3 为什么被后段改写

阶段三最值得写进设计史的地方，是**它改写了自己**。

`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:865`（A3-4）当时裁决：exec 双闸在 v3 里保留为"效果平面的限制"，并写下「when an envelope contains **no** shell-class rule at all, it imposes no narrowing」，还把这个残余风险明确"接受"了。到 `:913`（A5-4）被整段撤回，原文用了很重的话：

> 「**refuted-then-corrected** … A3-4's narrowing-by-absence and its accepted residual are WITHDRAWN.」

撤回依据不是争论，是重新对被治理的真实身份做了一遍推导（本段引到的函数名与键名是**当时的代码事实**，只作判定依据，不构成本卷对今日实现的陈述）：闸的键是**工具名 token**（`execEnvelopeOps.includes(name)`），而权限信封的 shell 规则携带的是**指纹**，工具名永不可能等于指纹——A3-4 描述的那个"匹配"在类型上根本写不出来；更严重的是"无 shell 规则即不收窄"这一支会**反转生产行为**，因为 `{ rules: [] }`（文档自己定义的最严 Leader 设置）恰恰不含 shell 规则，按 A3-4 这一支，一个 Leader 的 `bash` 规则就能零耐久批准地执行，而今天的实现是 fail-closed。原文的自述是：「That was a real regression I nearly legislated, and the disclosed "residual" was the exploit itself.」

这段历史给设计史留下一条方法论，比它救回来的那条规则更重要：**判定依据必须是真实身份与真实调用点，而不是文档内部自洽的推理。**A3-4 在文档里是完全自洽的——它只是和代码里那个键对不上。同一份 ADR 的 `:881`（A3-17）是同类但方向相反的处置：A1-9 的抑制可被一次自我收紧绕过，作者判定它「creates friction, never authority」，于是**记录而不关闭**。两相对照可以看出这个阶段的处置标准：**能被利用成权限的立刻改；只制造摩擦的记录在案。**

阶段三的第二处自我改写是版本窗口。`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1094`（§25.7）在 A2 修正案里把窗口写回 `[1, 2, 3]`，并要求 v1/v2 投影做字节同一性 pin；同一份 spec 的 `:1080`（§24.8）又规定切换点必须是 `[3]` 一档，并且**验证器收窄还不够，`TeamBlueprint.schemaVersion` 的类型也要从 `1 | 2 | 3` 收到 `3`**——原文的理由是「a validator narrowed without the type leaves every typed v1/v2 fixture asserting a contract the product no longer honours」。这条"收窄必须同时发生在值与类型上"的判据，后来在沙箱优先阶段被反向使用时依然成立：`packages/domain/blueprint/src/schema.ts:95` 今天是 `[3, 4, 5]`，值放宽了，退役集是由 `DEFINED − SUPPORTED` 推出来的（`docs/BLUEPRINT-VERSIONS.md:40`），而不是靠删分支。

### 4.4 留下了什么仍然有效

1. **EffectiveCeiling 与 5×5 meet 格。**它没有被动过，只是被搬进了 `packages/domain`。
2. **`undetermined` 吸收 + 两种"不行"的区分。**Alpha.6 仍然按这套终态写（`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:141` 明确"实际 allow 仍须通过 PA effect/ceiling/grant/guard，实际 deny 仍写既有终态语义"）。
3. **deny-only 覆写。**这条是阶段三最硬的一块，`docs/design/CANON.md:128-129` 把它写成跨文档共用骨架的一层。
4. **位置性绑定（positional binding）。**Leader 受两份、Human User 受一份、Admin 不受、Member 不能评审——这条在 Alpha.6 里变成 ReviewCapability 的输入之一，没有被推翻。
5. **不合并三个平面。**"宿主能启动 / 这个 Team 能启动 / 这个文档还能被看见"三件事至今分开陈述，`docs/BLUEPRINT-VERSIONS.md:40` 那一行 `RETIRED` 的推导（定义集减支持集）仍然是这套分离的产物。

### 4.5 阶段三记下的三次撤回，以及撤回的写法

阶段三是整套文档里"自我撤回"最密集的地方。把它单独抽出来，是因为撤回的**写法**比撤回的内容更有借鉴价值：每一次撤回都保留了被撤回的原文，并写明撤回依据。

**撤回一：`minimumAuthority` 这个词被划掉。**`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:780`（A1-4）早期版本里，"无匹配规则 = 不收窄"的论证引用了一个叫 `minimumAuthority` 的量；到 `:862-863`（A3-2）被明确处理：「**The dangling term "minimumAuthority" of the matched permission rule in A1-4 is struck**：it names no field in any schema and has zero code references; no such field may be introduced」。理由不是它算错了，是**它指向的东西不存在**——一个在所有 schema 里都没有对应字段、代码里零引用的概念，在文档里承担了推导职责。这条撤回的标准很高：不是"我们改主意了"，是"这个词没有指称"。

**撤回二：A2-6 的"载体选择文档"被作废。**`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:825` 的标题就写着「A2-6 Whose basis (**RETIRED as to document selection** — see A3-1)」，正文只留规范化部分（用受益成员的 workspace basis，不用发起者的），把"受益人的载体决定哪份上界文档适用"这一条撤回。撤回依据在 `:859`（A3-1）：如果照字面实现，当一个 Human User 批准一个 member 的 ask 时，Alpha.3 的载体就是目标 basis 上求值的 mutation envelope，于是**硬上界在恰恰需要它的那类批准里从未被查询过**——「voiding the hard ceiling for exactly the approvals A1-4 preserved it for」。这句是整份 ADR 最锋利的一句：一个看起来只是"选择依据"的条款，实际效果是让一条保护在它最重要的场景里静默失效。

**撤回三：A3-4 的 exec 双闸处置（见 §4.3）。**同样是"照字面实现会反转生产行为"，同样保留了原文与撤回理由。

三次撤回有一个共同结构，值得当成模板记下来：**(a) 指出被撤回条款的字面后果；(b) 指出它在真实调用点上的对应物不存在或对不上；(c) 声明优先级关系（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:846` 的 Global Precedence：A5 > A4 > A3 > A2 > A1 > 正文）；(d) 保留原文。**第 (d) 步是这套体系与"重写文档"最不一样的地方：读者能看见一条规则被撤回的痕迹，因此也能判断自己手上的旧引用属于哪一代。

### 4.6 两个平面在这一阶段被正式分开

前面几次提到"两个平面"，它的正式出处是阶段三。`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:73` 一句话：「Alpha.4 formally separates two planes.」具体内容在 `:780`（A1-4），而且这份文本自己把一个**被拒绝的替代方案**写在了里面：

- **审批平面（concrete-operation approval）**：两份信封文档是 restriction-only，一个匹配的信封规则只能**降低**某个评审者能批准的东西，永不能提高；**无匹配规则不施加任何收窄**。
- **扩张平面（durable-mutation / expansion）**：严格读法成立——无匹配规则 = 无扩张授权，`rules: []` 意味着 Leader 什么都不能扩张。
- **被明确拒绝的替代**：把"扩张平面无匹配"过度解释成"每一个 `ask` 都需要 Human Admin"。拒绝理由是它会在文档自己给出的 `teamHardEnvelope: { rules: [] }` 这个最严设置下**死锁每一次批准**。

这段是本卷认为最值得原样保留的设计文本之一，因为它用一个具体输入（`{ rules: [] }`）证明了两个平面不能合并：同一个输入在两张平面上同时给出"零扩张"和"零收窄"，两句都必须留，删掉任何一句都会让某一边的语义塌掉。`docs/design/CANON.md:84-88` 今天把它写成了跨文档共用的表述纪律：「**两个平面必须并列写，永不合并**」。

同一句"两个平面"在阶段四被**复用到另一组东西上**：调用准入与 I/O 上界也自称"两个平面"（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:91`、`:38`），区别在于"批准一次调用"能不能改变上界——不能。两组都要求永不合并，但分开的不是同一件事：阶段三分的是"规则的缺失意味着什么"（审批平面零收窄 / 扩张平面零授权），阶段四分的是"批准的作用范围"（一次调用 / 硬上界）。同一份 memo 之所以要把 `MemberPolicy`、`ToolIoRestriction`、`InvocationAuthority` 三者显式并列（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:61`），正是为了避免在这两组之间借名。**看到"两个平面"先问一句它分的是哪一组**——这个是本卷给出的判别法，也是这一节与 §8 不重复展开同一件事的原因。

配套的一条细则也在这一阶段定死：shell 类上界只允许指纹精确匹配，`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:807`（A1-22）——「**no broad shell allow/deny exists**」，要引入宽 shell 上界必须新开 ADR，不许在 Alpha.4 内部放松匹配器。这条限制的存在，正是 §4.3 里 A5-4 能推翻 A3-4 的前提：指纹和工具名不是同一种东西，所以"shell 规则匹配到 exec"这件事在类型上写不出来。

## §5 阶段四：沙箱优先（Alpha.5 + Alpha.6）

### 5.1 当时的设计问题

阶段三把"能不能调用这个工具"治理到相当细的程度。它没有回答：**工具被调起来之后，能碰什么。**

这个问题有一个特殊的困难：文档里其实已经有答案的影子。Blueprint v4 从 PR #324 起就带 `toolBindings[].io.read/write/network` 这一族字段（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:15`），也就是说作者早就能写下逐工具的读写网络约束。问题在于这一族字段当时**只是被解析、冻结、哈希绑定，效果没有在生产执行层生效**——`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:121` 的原话是「该字段族当前**仅 parse/freeze/hash，并未在生产执行层生效**；不能仅因能书写 v4 就声称执行上界已实施」。

这里的设计史教训是形状层的：**文档词汇先行、执行落后，会产生一种最难查的错觉——语法合法让读者以为语义已经成立。**`docs/BLUEPRINT-VERSIONS.md:38` 今天在 v4 那一行把这件事写得很直接：`toolBindings` 不是"纯文档面"，一条记录的 `authorization` 加 `execution.executionBoundary` 会被编译进工具级执行授权，缺席则进程类调用被 `ADMISSION_EXECUTION_UNAUTHORIZED` 拒绝。形状文档被迫承担了"解释语法与语义落差"的职责，这是阶段四才出现的文档形态。

第二个困难是规模：工具不是一类，是很多类。`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:5` 给整张表定了一条前提——每条实际受限调用都遵守 `EffectiveIo(member,tool,call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member,tool)`，并补一句「工具调用审批仅决定是否/如何执行，并不默默改写硬上界」。

### 5.2 当时的答案

**第一件：两个坐标同时成立，不是二选一。**`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:22`：「Member 与 Tool 是**同时成立的两个坐标**，不是产品功能的二选一。」`:27-28` 给出产品关系式：

```text
BaseCeiling(member, tool) = MemberCeiling(member) ∩ ToolRestriction(member, tool)
EffectiveIO(member, tool, call) ⊆ BaseCeiling(member, tool)
```

**第二件：两种执行机制，永不合并成一句。**`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:57-58` 定义 `service-mediated`（在受信 Host/Member Service Scope 里跑原生 `ToolDefinition`，注入受控的 `fs/web/subprocess` provider）与 `os-confined`（在 Linux OS 受限的真实子进程里执行 I/O，按需在独立进程加载完整工具运行时）。`:59` 明确两者可组合：原生 `grep` 的 JS 参数与结果在可信 realm，它 spawn 的 `rg` 子进程走 OS 限制。

`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:49`（A5-BOUNDARY-01）是把两种机制的**信任边界**说清楚的那一句，也是这一阶段最容易被读漏的一句：`service-mediated` 本质上是**部署者信任工具代码**，它不隔离同进程直接 `node:fs` / `node:net` 的恶意调用；`os-confined` 只约束真正进入受限进程及其后代的效果。「不能把这种部署信任冒称为恶意代码安全防护」——这句是自我设限，不是免责声明。

架构侧的同一条并列写在 `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:5-7`：最小产品边界是 `Blueprint(MemberCeiling, existing ToolBindings) → Member × Tool` 硬 I/O 上界，两种机制分别是 service-mediated 与 os-confined，并附一条交付上限：`whole-tool` 只是 OS 模式的候选内部实现，**不在 Alpha.5 交付中承诺完整 DSH 插件迁移能力**（`:9`）。`:11-37` 的数据流把编译链完整画出：Policy Compiler → `MemberCeiling(member) ∩ ToolRestriction(member,tool)` → `InvocationAuthority {member,tool,call,policyRevision,lease,withinCeiling}` → Execution Binder。`:33` 与 `:34` 两句限定值得单抄：「InvocationAuthority 从现有一次性审批借用，不建立第二个 GrantStore」与「每次权限检查 ≠ 每次启动沙箱」——后一句还给出机制差别：OS Runner 在 spawn 前编译不可突破的权限上界，持久进程重用同一上界。

**第三件：一次批准不扩张上界，这条上升为类型约束。**`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:38` 是产品句，`:115` 是它的类型化：

```ts
approvedWithinCeiling: unknown; // existing Alpha.4 call-scoped grant, never a ceiling override
```

`:61`（A5-GENERIC-02）把三样东西统一到 `MemberPolicy` / `ToolIoRestriction` / `InvocationAuthority` 三个概念上，并规定 read / write / network 每轴独立求交、所有 FS/Web/Subprocess/PTY/OS runner 遵守同一硬上界，以及持久进程的一条：OS 上界在进程生命周期内固定，加权限要新域，收紧要排空。

**第四件：Assurance 词汇，而不是"安全"形容词。**`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:65`（A5-GENERIC-04）规定最强保证的表述上限——「在注明 Host SHA、操作系统/后端、工具来源、成员策略、正反测试的实验范围内，未观察到越界案例」——并给四个标签：`TESTED_NO_BYPASS_OBSERVED` / `TRUSTED_ONLY` / `NOT_TESTED` / `UNSUPPORTED`，外加一句「ENV_BLOCK 不是 PASS」。这条规定是这一阶段对文档体系最大的贡献：它把"我们测过"与"我们证明过"分成了两件不同的事。

除了这四件，这一阶段还写下了两条边界声明；它们不是功能，而是主动缩小承诺的地方。

**第五件：受信工具登记。**（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:67-71`，D4）：Team 启动前由部署者登记允许使用 `service-mediated` 的工具/插件，至少含来源包与版本、源代码摘要或可复查发布摘要、所选工具名、预期 Scope/Definition 绑定、依赖锁摘要与允许的 Provider 范围；装载时校验实际来源，每次调用核对当前 binding identity 加 generation。紧跟其后的一句限定了它的性质：「该登记只是部署者信任决策与漂移检查，**不是工具代码不含恶意的数学证明**」，已登记工具若直接绕过 provider 访问宿主系统 API，`service-mediated` 不保证阻断。

**第六件：硬链接语义。**（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:73-79`，D5）：文件读写权限定义在**执行时所使用的授权路径/命名空间**上，而不是 inode 在整个宿主的唯一归属。所以 `/allowed/link` 与 `/denied/secret` 若是同一 inode，通过前者读写在路径授权模型下可能属于允许效果，而这个效果可能被其他名字观察到。这条决定附带一条测试纪律：必须保留、记录并披露所有跨路径硬链接别名的实际影响，**不能据此自动判红，也绝不能因此删掉泄露证据**；同时另行验证未授权路径不能被直接打开。

这两条之所以值得写进设计史，是因为它们示范了一种很稀有的姿态：**在能说"我们防住了"的地方，选择说"我们防住的是这个，不是那个"。**硬链接那条尤其极端——它承认了一个真实的可观察后果，然后规定"要披露，不要删证据"。这类决定不会让任何验收数字变好看，但它们决定了这套系统的安全声明能不能被信任。

### 5.3 为什么被后段改写

阶段四的改写有两个来源，一个来自外部审查（Alpha.6），一个来自它自己的 PoC。

**来源一：它自己的 PoC 收口。**2026-11-03 的 D7A（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:129-143`）把架构可行性 PoC 收口，并立刻给自己三条限制。`:137` 说 bwrap 的 `--ro-bind / /` 加显式掩码是 deny-by-mask，不是默认拒绝的任意 read allowlist；`:138` 说 VFS owner 位只在测试时的文件元数据与权限状态下拒读，执行者若是文件所有者可以 `chmod` 重新放开，因此**不是**任意 Bash/CLI 的持久"只写不读硬上界"证明，不可作为通用生产回退；`:139` 说严格独立读写的 Linux 首选是 Landlock 文件系统规则，而本次 WSL2 环境里 `landlock_add_rule` 返回 EBADF，标 `ENV_BLOCK`，**不是可用性 PASS**。

同一件事在 `docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:18` 被记成一张"旧体系 / 新裁决 / 迁移方式"表的最后一行：旧的"三层 Full I/O 可证"的安全措辞，新裁决是"仅在已测条件下未观察到越界；受信 JS 不抗恶意旁路"。**设计没有变，对设计的表述被降级了。**这类改写在设计史里比换模型更常见，也更容易被漏记。

**来源二：Alpha.6 的假设被证伪。**`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:12` 的标题就叫「背景：被证伪的假设」。原文把被证伪的东西写得很具体：首轮 P-AUTH 只验证了 Control 角色闭集接缝，于是以为"一个 case-scoped 谓词即可走完同一账本与 guard"；2026-11-02 的完整 PA 链实验推翻了这个想法。`:45` 给根因下判断：「根因不是"少一个 if"，而是模型把"Principal 的真实身份"与"该 Principal 在当前作用域内的有效能力"混为一谈。」

于是答案改成两个概念分离：**Principal** 是真实调用者（Officer 在一切 durable decision、事件与日志里仍是 `{kind:'instance', instanceId, role:'member'}`，不许伪造 Leader 身份），**ReviewCapability** 是在当前 Case/leg/准确操作作用域内真实 Principal 可行使的有效审批能力，可以源于原生身份，也可以源于冻结 Blueprint 的静态委托（`:53-55`）。`:59-61` 要求判定收敛为唯一静态策略来源——绑定的 Blueprint 的 `reviewRouting`，并禁止 RoutingStrategy 与 Evaluator 各写一份匹配逻辑：「RoutingStrategy 只选择接收者，Evaluator 负责授权，两者可以共用判定但不得互相冒充权威」。

**第三处改写更值得记：改写的改写。**`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:34` 有一条 2026-11-13 的后继注记（issue #756），标题自称「只退役表述、不改机制」。它退掉的是 Alpha.6 落地前那张源码事实表里的一句绝对化表述——"Member 永远不是 resolver"。退役的理由不是它当时写错了，而是它是**实现简写**，不是冻结语义的原文：`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:36-38` 给出后继规则——裁决权威按 scope 归属，被禁止的是执行者裁决自己的操作，leg 转交 Leader 后原 Officer 不再可裁决。

这条注记给整卷一个提醒：**被改写的常常不是机制，而是对机制的措辞。**三处改写里有两处（PoC 收口的表述降级、#756 的绝对化退役）动的是措辞，只有 Alpha.6 的 ReviewCapability 动了模型。区分这两类改动，是读设计史时最省力的判别法：如果改完之后所有真实调用点的行为不变，那改的是表述。

Alpha.6 的新模型里有一处区分值得单独抄下来，因为它是这套体系里"四个东西不能混成一个"写得最干净的一次：**Principal 是真实调用者**（不得伪造 Leader 身份）；**ReviewRoutingDecision 只给出当前 Case/leg 的应通知处理者，不是授权**——Leader 对普通 Case 的主动介入是"显式监督性介入"，按 native 权限记录，不视为 Handoff（`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:54`）；**ReviewCapability 是能力**（可源于原生身份或冻结 Blueprint 的静态委托）；**DecisionCapabilityEvidence 是成功决议时原子记录的授权依据，不是可脱离 Case 使用的 bearer token，也不是新的权限台阶**（`:56`）。

这四条之所以必须分开，是同一个老问题的回声：一旦"谁该被通知"被读成"谁有权决定"，或者"谁做了决定"被读成"谁有权限做决定"，治理就退化成标签。`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:141` 又把边界补了回来：这里的"允许"只表示入口资格，实际 allow 仍须通过 PA effect / ceiling / grant / guard，实际 deny 仍写既有终态语义——**入口资格不是执行授权，这条从阶段三起就没有松动过。**

旧执行体系的退役判据也被改写：不再证明逐族等价，改为「退役先于开发」「以中心系统能力验收」「中心绿后并行绑定各工具族」。
旧模块整体保留或整体删除，不修补旧资产；原「逐族等价才退役」被显式判为过于保守。
（`dev/agent-workflow/SESSION_ROUTER_LOG.md:9712`、`:9739`）

### 5.4 留下了什么仍然有效

1. **两轴公式本身。**`EffectiveIo(member,tool,call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member,tool)` 出现在三个不同层级的文档里（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:27-28`、`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:11-37`、`docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md:5`），这本身是它稳定下来的证据。
2. **两平面并列。**Service 与 OS 两条路径永不合并成一句，这条比任何单条规则都长寿。
3. **fail-closed 与 ENV_BLOCK≠PASS。**`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:51`（A5-FALLBACK-01）规定 Member、调用、策略代际、Trusted Binding 或所需 provider 不可验证、OS 后端不可用或单次扩权无法隔离时，对**声称受限**的路径 fail closed；不得改用未受限上游 provider、不得先执行后拒绝、不得把一次性权限留给下一次调用、不得自动重放可能已产生副作用的操作。
4. **五阶段实施骨架。**`docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md:1` 是"五阶段可执行开发计划"，P1 基础体系与可装配后端（`:56`）、P2 每路径代表工具（`:180`）、P3 原生工具逐项接入（`:204`）……`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:147` 的收口语句把它定死：「架构 PoC 到此结束；未覆盖项直接归入实施 Gate，除非发现足以推翻通用执行接缝的新事实，否则不得另立广域 PoC。」
5. **不新建第二套治理。**`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:33` 的"不建立第二个 GrantStore"与 `docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:98` 的禁令是同一件事的两个方向：为复用旧资产而重新引入 `EffectSet`、`FamilyAssembly` 默认接入、第二策略编译器或第二权威指针，「一律禁止——那正是"为了复用旧资产而破坏新架构"的第二次失败」。

### 5.5 形状层为什么在这一阶段才出现

前三阶段的设计文档都是"论点式"的：讲问题、讲裁决、讲理由。阶段四第一次需要另一种文档——它不讲为什么，它讲**现在到底是哪个版本、哪个字段、哪条路径**。原因是 §5.1 那个落差：当语法比语义跑得快，读者最需要的不是论证，而是"你手上这份文档属于哪一代"。

代表是 `docs/BLUEPRINT-VERSIONS.md`。它开头给了一句"版本法"（`docs/BLUEPRINT-VERSIONS.md:28-31`）：一份文档只声明一个 `schemaVersion`；三代语法是嵌套超集 v5 ⊃ v4 ⊃ v3，不是并行方言，所以一个版本**从不与另一个"共存"**，文档**从不就地升级**——要改就写一个新 revision。然后 `:35-39` 是一张表（表头 `:35`、分隔 `:36`、数据行 `:37`–`:39`），每行回答四件事：这一版比上一版多了什么、谁接受它、运行时后果是什么、示例文件是哪个。

`docs/BLUEPRINT-VERSIONS.md:37`（v5 行）与 `:38`（v4 行）的写法特别能说明形状层的职责：它们不复述设计理由，只写后果，比如"受治理的 realm 从 `memberIoCeilings` 编译每个 Member 的 ceiling；受治理行里的 v3 文档被拒绝为 `REALM_DECLARATION_INVALID`"、"v5 解析器是唯一被 `alpha6RoutingAuthored` 查询的解析器，因此 v4 文档即使 opt-in 也会被拒为 `ADMISSION_ALPHA6_ROUTING_REQUIRED`"。`:40` 给退役集一个推导式而不是一张名单：`RETIRED = DEFINED − SUPPORTED`（`packages/domain/blueprint/src/schema.ts:121,148-150` → `[1, 2]`），拒绝码分两种——`BLUEPRINT_MIGRATION_REQUIRED`（定义过但已退役）与 `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`（从未定义）。

同一层的第二份文档是 `docs/blueprint-authoring.md:53-71`（冻结定义，见 §2.5），第三份是随仓库发布的示例 `docs/trial/trial-team.v5.yaml`。那份示例本身是这条主线的活标本：`docs/trial/trial-team.v5.yaml:110` 的 `schemaVersion: 5`，`:302-308` 的 `reviewRouting` 块，以及文件头的 `revision: "4"`——版本 5、第 4 个 revision、同一个 `blueprintId`，正好演示了"改就写新 revision"这条法。

形状层的代价是可读性：`docs/TRIAL-GUIDE.md:906-947` 不得不用一段专门解释"`memberIoCeilings` 是 I/O 上界不是执行授权"、以及"`toolBindings[]` 是 Team 级的，所以一条 bash 的 `ask` 会对每个 Member 生效"这类语义——这些语义在设计文档里是论证的结果，在形状层必须被复述成使用须知。这是阶段四独有的文档形态，前三阶段不需要它。

还有一条形状层的规律，在 v5 上体现得最清楚：**新能力要新版本，而不是给旧版本加字段。**`docs/BLUEPRINT-VERSIONS.md:58` 与 `:38` 说明 `reviewRouting` 是 v5 的唯一载体——`alpha6RoutingAuthored` 要求 `schemaVersion === 5`，v4 文档即使 opt-in 也会被拒为 `ADMISSION_ALPHA6_ROUTING_REQUIRED`，因为"the v5 parser is the only one `alpha6RoutingAuthored` consults"。Alpha.6 的新能力因此不能"顺便"放进 v4，它必须等一个新版本。这条规则的代价是版本越来越多（三代并存），收益是每一代文档的语义都是封闭且可判断的——`:28-31` 那句"一份文档只声明一个 `schemaVersion`"正是这个收益的表述。

同一条规律也解释了为什么形状层必须写"使用须知"。`docs/TRIAL-GUIDE.md:906-947` 里那段语义说明的核心是两句：`memberIoCeilings` 是 I/O 上界而不是执行授权；`toolBindings[]` 是 **Team 级**的，所以一条 bash 的 `ask` 会对**每一个** Member 生效。第二句是纯形状后果——字段位置决定了作用域，而作用域决定了谁能被这条规则影响。同一个字段如果被误解成"每个成员各有一条"，读者会以为自己在收窄一个成员，实际收窄了全队。形状层存在的理由，就是这类"位置即语义"的事实无法从字段名读出来。

### 5.6 验收词汇的演化，以及它抓到的两类错误

阶段四还生出了一样前三阶段没有的东西：**一套用来描述"这一条到底验到什么程度"的词汇。**它值得单列，因为这套词汇抓到的两类错误，正好是整条主线的两种典型失败。

前提句先被写死：`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:15-16` 说每次受限调用必须满足 `EffectiveIo(member,tool,call) ⊆ MemberCeiling(member) ∩ ToolRestriction(member,tool)`，三轴 = read / write / network，并且本轮 `network=restricted` 为 **UNSUPPORTED**，理由是没有目的地粒度。这条"定义了但明确不交付"的处置，与设计正本里那句"不得把 `restricted` 悄悄投影为布尔 `allow` 或 `deny`"（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:125`）是同一件事的两个说法：**一个方向可以被定义而不被交付，但必须被显式标注。**

**第一类错误：投影毁掉交集。**（本段与下一段引到的函数名、测试文件名是**当时的代码事实**，只作判定依据，今日实现状态归 `40` / `41`。）`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:17-24` 记着一次 2026-11-05 的机制级修复：`projectToolIoRestriction` 把合法的 v4 `{mode:'all', deny:[…]}` 整条塌缩成 `'no-additional-narrowing'`——**丢掉了 deny**——于是 realm 服务了本该被拒绝的路径，实测 `readText(secret)` 成功、`providerReads = 1`。修复后的判据是一句话：**只有 `deny` 为空的 all lane 才是交集的恒等元**，否则必须保留 `mode:'all'` 加 deny 的 `PathRuleSet`。

这件事在设计史上的分量超过它作为一次 bug 的分量：`EffectiveIo ⊆ MemberCeiling ∩ ToolRestriction` 这个公式是对的，Member 侧上界也是对的，**唯一错的是一个投影函数**。也就是说，两轴模型允许一种失败——每一层都算对了，但在层与层之间的那一次投影里把约束丢了，最终效果等于从来没有收窄过。修复时锁了两级回归臂——投影层的 `a5sf-member-policy.test.ts`（read 与 write 两轴）与 realm 层 `tests/world-factory/a5sf-product-assembly.test.mjs` 的 PA8（`IO_READ_DENIED`、`providerReads = 0`、被拒文件仍存在），同一处还要求带 RED 记录。这解释了为什么这一阶段的所有验收都要"给出可解释的同源决策链"（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:149`）：只对了结论不算过，得能说清这条结论从哪个上界经哪次投影来到哪次调用。

**第二类错误：标签在、机制不在。**`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:624-632` 的 2026-11-13 注记把这一类命名为 **label-without-mechanism**，并给了一个非常干净的例子：一行可以**合法地**写着 `a5sfGovernedRealm: true`，却让 Member 跑 preset 继承的、不受限的 `bash`。为什么"合法"？因为 `schemaVersion: 4` 的蓝图允许声明一个**没有 `memberIoCeilings` 条目**的 Member 模板——解析器只要求每条 ceiling 的 `templateId` 能被解析，**不要求每个模板都有 ceiling**。

这是存在量词与全称量词的差别，落到设计史上就是：前三个阶段的所有落差都是"文档写了、实现没做"；这一阶段的落差多了一种——**文档合法地没写，而某个标签声称有治理**。前者是执行债，后者是表达债。表达债更危险，因为它在每一层都通过了检查：parser 通过、schema 通过、门禁通过，只有真实的那次 `bash` 不通过。

**词汇落地的形式。**验收矩阵把所有工具分成了几类并逐类写明授权平面：`GOVERNED`（有 confined face 且有 fact）、`SESSION-LOCAL`（只写自己 session）、`OTHER-AUTHZ`、`FAIL-CLOSED`（typed `unknown tool`、零执行）、`UNMEASURED`（`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:826-830`）。其中 `team_*` 那 15 个工具被明确归到 `OTHER-AUTHZ`：它们走 Team 自己的 request-token / envelope 授权，不产 a5sf fact（`:739`）。

这个分类是设计史的界碑：**一条主线走到它的边界时，验收表必须承认还有另一个平面。**I/O 上界管不到"这个调用该不该被批准"，调用授权也管不到"这个调用能碰什么"，两张表在验收层面同样不能合并——这与 §4.6 的两平面纪律是同一个结构，只是这次是在测试文档里被重新发现了一遍。

### 5.7 这一阶段给出的模块骨架与门禁骨架

阶段四的另一项交付是把"要建什么"落成一张可点名的模块表。`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:38`（§3）列了五个公共模块：Policy Compiler、Invocation Binder、Trusted Tool Registry、Service-Mediated、OS-Confined，并各自给出候选落点（`packages/runtime/member-io-policy/`、`packages/runtime/team-services/`、`packages/runtime/team-sandbox/`）。`:50`（§4）另给一张 DSH 接缝表，`:64`（§4A）单列持久 Bash 的零复制公开接缝，`:72`（§4B）单列 Linux FS 强制后端的已知能力与实现门禁。

这张表的设计价值在于它把"两种机制"从口号变成了五个有归属的模块，并且每个模块都能对回包归属规则：编译与绑定归 runtime，身份登记归工具侧，两条执行路径各有一个模块——这与 `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md:741` 冻结的归属规则同构。

门禁侧也同样成形。`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:84`（§5）是 fork 的维护契约，`:106`（§7）是验收与测试层级，`:116`（§8）是严格上线范围。收口边界写在 `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:147`：架构 PoC 到此结束，未覆盖项直接归入实施 Gate，除非出现足以推翻通用执行接缝的新事实，否则不得另立广域 PoC。

## §6 三个转折点

前面四节按阶段切。这一节按**概念的定义被换掉**切，因为有三个地方，答案的**类型**变了而不仅是内容变了。每个转折点都给改前与改后的原文，并给判定依据。

### 6.1 转折点①：权限从"运行时 grant 即权限"到"加载期编译 + 耐久 deny-only 覆写"

**改前。**Alpha.3 的模型里，一份耐久快照加上运行时变更就是权限的正体。`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:50` 的回顾句把它列成"introduced durable `PermissionOverlaySnapshot` state, runtime permission mutation"——注意这两个词是并列的成果，不是"存储"与"写入"的分工描述。同一份 ADR 的 `:52-61` 把 Alpha.3 的八件原语列齐，其中前两件（canonical identities、三种作用域语法）是能力，其余六件（阶梯、前后比较、区域划分、fail-closed、append-only + CAS、ControlRequest 基础设施）是约束与基础设施。

**改后。**权限的正体变成 L1 的**编译结果**，L2 只能往紧的方向覆写。`docs/design/CANON.md:128-129` 是这条的当前表述：L2 的 `permission_overlays` 在语义上承载 deny-only 覆盖（存储列的词汇仍是三值），`team_grant_permission` / `team_revoke_permission` 是唯一写入口，能表达 allow / ask 的只有 L1 的编译结果，「这是设计选择不是缺陷」。上界的算法在 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:309`（meet over bindingDocs），位置性绑定在 `:313`，单调性在 `:205` 与 `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:260`。

**判定依据。**三条，都是可复核的：

1. **层级缺失的论证**：如果批准就是写 overlay，那"最多能被批准到什么程度"这个量没人算——这一条由 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1060-1068` 的格来回答（有上界才有格）。
2. **审查记录**：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:3` 记着第三轮对 ceiling 模型 BLOCK 并要求补完，说明这次换定义是被审出来的。
3. **行为可见性**：`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:823`（A2-4）承认两套代数必须在同一 commit 上并存并有测试，说明换定义会产生可观测差异，不是纯重构。

**为什么这是"定义替换"而不是"加一层"。**因为改后模型里，"运行时写入"不再能**产生**权限，只能**削减**权限。方向反了。

### 6.2 转折点②：执行从"Service 侧校验"到"Member × Tool 两轴上界编译进 Service 与 OS 两条真实执行路径"

**改前。**阶段一到阶段三的执行观可以概括成"在可信进程里，调用前校验一次"。Alpha.3 的 pre-execute 判定链（`docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md:387` 记录的 `operationFingerprint` / guard / allow-consumed）就是这个形状：一个决定，一个闸，都在 Service 侧。

这个形状在它自己的问题域里是正确的——工具调用的准入就是一次判定。它回答不了的是 I/O：一旦工具真的被调起来，它用 `ctx.fs` 读一个路径，这个路径该不该被允许，不在"这次调用合不合法"的射程里。

**改后。**执行变成两条真实路径，两条都必须被同一条编译链喂：`service-mediated`（注入受控 provider，`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:57`）与 `os-confined`（受限子进程，`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:58`），编译链是 `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:11-37` 那条 Policy Compiler → `InvocationAuthority` → Execution Binder。`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:61` 要求 read / write / network 每轴独立求交，所有 FS/Web/Subprocess/PTY/OS runner 遵守同一硬上界。

**判定依据。**四条：

1. **文档承诺与执行的落差被实测确认**：v4 的 `toolBindings[].io` 自 PR #324 起可解析可冻结可哈希，但效果不执行（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:15`、`:121`）。落差存在这件事本身就是判定依据：只靠 Service 侧校验，语法永远可以比语义跑得快。
2. **同进程不构成边界**：`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:49` 明确 `service-mediated` 不隔离同进程直接 `node:fs` / `node:net` 的恶意调用——所以"两条路径"不是冗余，是仅有 Service 一条时无法覆盖的情形。
3. **OS 侧的边界必须被实测才能声称**：`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:137-139` 三条限制（bwrap 是 deny-by-mask、VFS owner 位可被 `chmod` 绕过、Landlock 在本次环境 ENV_BLOCK）。也就是说，第二条路径的合法性不是设计出来的，是被测出来的。
4. **存在公开接缝**：`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:134` 记录 `sandboxPolicy.resolve → ctx.get("sandbox").confine` 这条公开接缝可以在不改 `ToolDefinition` 与 Core 的前提下传递加性 `io` 并生成受限 argv。没有这条，第二条路径就得靠 fork 工具，与 `CORE PATCH BUDGET = 0` 直接冲突——所以"能不能做到"本身是判定的一部分。

**为什么这是"定义替换"。**因为改后模型里，"校验"不再是执行的充分条件：一个调用即使通过了全部 Service 侧判定，仍然要在受限进程里被真实地挡一次。`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:34` 那句「每次权限检查 ≠ 每次启动沙箱」正是在说这两件事不能互相代替。

### 6.3 转折点③：文档权威从 `graph.yaml` 内嵌 `current_contract` 到指针 + 不可变快照（2026-10-25 G2 switchover）

**改前。**"当前合同"的六字段（`phase_id` / `active_plan` / `backlog` / `matrix` / `baseline` / `baseline_collected`）以数据块的形式内嵌在编排状态文件 `dev/agent-workflow/graph.yaml` 的 `current_contract` 键下。这个形状的问题是结构性的：**一个可变的、承载多种职责的文件里的一个块，无法拥有自己的身份。**

内嵌块没有版本号，没有内容摘要，因此：

- 无法判断"我看到的是不是别人正在改的那一版"；
- 无法原子替换（改块就是改文件）；
- 无法单独回滚（回滚文件会连带回滚编排状态）；
- 无法让读取变成一次可失败的校验（读一个块永远会成功）。

**改后。**权威是指针加不可变快照，三个单一入口。原文见 `dev/engineering/README.md:33-45`：

- 指针 `dev/engineering/current-authority.json`，**恰好两个键** `{snapshot_version, content_digest}`，解析到 `dev/engineering/authority-snapshots/` 下的不可变快照；
- 指针**只**由 `scripts/switch-authority.mjs` 移动（旧指针的字节前置条件或"原本不存在"、temp+fsync+rename 的原子写、全量 loader 复核、任何失败都精确恢复原字节或原缺失状态）；
- 快照**只**由 `scripts/publish-authority.mjs` 写入；
- 每个消费方**只**经 `scripts/current-authority.mjs` 读取（冻结 schema + F0 规范摘要；fail closed——指针存在但非法是一个点名 RED，绝不回退到 `graph.yaml` 或任何派生视图）。

切换本身有记录：旧块在切换时被移除（commit `f44ca07dd`，首个快照 `as20261025r1`），指针与块并存的状态被命名为 `TWO_CURRENT_AUTHORITY`，各处 gate 点名红；回滚方式是 `git revert` 那组切换 commit，而不是手工改文件（`dev/engineering/README.md:42-44`）。

**这次切换最讲究的一处，是它把"两种写操作"分给了两个脚本，并且互相禁止。**`scripts/publish-authority.mjs:10-14` 的注释把这条裁决写在最前面：本脚本"永不经由活指针读—决策—写"，指针文件"不在这里实现"，理由是根裁决——**发布不切换，切换不发布**；它也不写任何 registry，不碰 `docs:sync` 的白名单。反过来，`scripts/switch-authority.mjs:8` 的注释写"本脚本永不写快照、registry 或派生视图"。两个脚本各自只做一半，任何一半都不能单独制造一个新的"当前权威"。这是"单一权威"原则在工具层的第二层应用：不仅是"只有一个权威"，还是"制造权威需要两个不同的、彼此不越界的动作"。

切换脚本本身是一个五步事务，见 `scripts/switch-authority.mjs:10-24`：(1) 前置条件——当前指针的精确字节摘要必须等于 `--expect-pointer-digest`，或 `--expect-pointer-absent` 与现实相符，前置条件不满足时**零字节被触碰**；(2) 在任何写入**之前**解析并校验目标快照（schema、规范摘要、指针声明的摘要一致性，全部经 `scripts/current-authority.mjs` 的机制）；(3) 原子且抗符号链接地写（同目录临时文件、`O_EXCL|O_NOFOLLOW`、fsync 文件、rename、fsync 目录；若目标已存在则必须是 `nlink == 1` 的普通文件）；(4) 重读并校验（字节必须哈希成新指针，loader 必须能解析出指针 → 快照 → 六字段且摘要符合预期）；(5) 任何在第 3 步或之后的失败都要恢复——精确的旧字节（原子重写并按摘要校验）或恢复为"原本不存在"，并且"失败的恢复是这个工具最响的失败"。

写入侧的防线在 `scripts/publish-authority.mjs:108-113`：目标必须"不存在"（`mustBeAbsent`），用 `O_EXCL|O_NOFOLLOW` 独占创建，拒绝覆盖已存在的版本、拒绝符号链接与硬链接目标。也就是说**快照的不可变性是由创建方式保证的，不是由事后检查保证的**。

指针的形状本身也是被钉死的：`scripts/current-authority.mjs:32-34` 定义 `POINTER_REL`、`POINTER_KEYS = ['content_digest', 'snapshot_version']`（注释写明"exactly these two, sorted"）、`SNAPSHOTS_REL`；`:36` 定义 `EXPECTED_BASELINE_REF`，其注释说明切换后各 Q6 载体都指向这个值。多一个键就是非法，少一个键也是非法——"恰好两个"这种约束只有在这种形状下才写得出来。

**判定依据。**这份文件的形状给出了三条：

1. **身份可验证**：版本串有正则（`scripts/current-authority.mjs:38` 的 `VERSION_RE = /^as[0-9]{8}r[0-9]{1,3}$/`），摘要也有正则（`:39`），两者才能构成"这一次"的身份。内嵌块没有任何一处可加这种约束。
2. **双权威必须点名**：`scripts/current-authority.mjs:54` 的 `graphBlockPresent` 与 `:60` 的 `twoCurrentFindings` 是专门用来发现"指针与旧块并存"的代码。设计上"不允许两种读法共存"被实现了，不是被声明了。
3. **迁移是单向的**：快照里记着它是从哪来的——`dev/engineering/authority-snapshots/as20261025r1.json:1` 的 `authored_from` 就是 `dev/agent-workflow/graph.yaml#current_contract@56b62dfbe`（原值 40 位，按 §0.3 截 9 位）。也就是说旧块没有被"废弃"，它被**冻结成一个可核对的内容摘要**留在了新体系里。这是这次切换最讲究的一处：它没有假装历史不存在。

**为什么这是"定义替换"。**因为改后模型里，"当前权威"不再是一个文件里的一个位置，而是一个可失败解析的两步引用。`dev/engineering/README.md:40` 那句"present-but-invalid pointer is a named RED, never a reason to fall back"是判据本身：**一个读不到就回退的设计，和一个读不到就报错的设计，是两种权威观。**

**它后来确实被反复使用。**指针体系不是一次性的救火装置：`docs/design/CANON.md:67` 记着快照已累积多份，当前指向哪一份以 `dev/engineering/current-authority.json` 的解析结果为准（本文不复述版本号）。自 2026-10-25 首次切换以来，同一套"写快照 → 移指针 → 读 loader"的动作被重复使用，每一次都留下一个不可变的历史点。这是判断一个机制是"补救"还是"制度"的最好办法：**看它被用过几次，以及每次用的时候有没有例外。**

**这条原则在别处被复用。**沙箱优先阶段面对 PR #364 的现行机器合同时，写的是同一句话的另一种说法：旧合同与新设计目标冲突，「须由独立 Authority Migration PR 有序替换，不形成双权威」（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:153`）；回收旧资产时则明令禁止引入"第二权威指针"（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:98`）。同一个团队在两个完全不相干的领域里用同一句话约束自己，说明这是条被验证过的原则，不是一次性的补救。

## §7 横切四阶段的不变量

有四条东西不属于任何单一阶段，它们贯穿全部四段，并且在每次改写之后都被重新确认。它们的价值在于**它们是判据，不是结论**。

**7.1 加载期优于运行期。**四个阶段各有一处体现：阶段一让 sidecar 承载耐久状态而不是事件流；阶段二把判定提到 pre-execute；阶段三把上界变成编译产物（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:309`）；阶段四把 I/O 上界编译进 `InvocationAuthority`（`docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md:11-37`）。方向始终是同一个：**能提前算的不要留到现场算。**

**7.2 fail-closed 与"两种不行"。**阶段二给 fail-closed 封闭（`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:52-60` 里的一项），阶段三把它结构化（`undetermined` 吸收，`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1068`），阶段四把它写到执行边界上（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:51`）。附带的辨析始终保留：`no-authority` 与 `undetermined` 不可合并，`ENV_BLOCK` 不等于 PASS（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:65`）。

**7.3 批准不扩张上界。**这条在阶段二还不成句（当时批准就是权限），在阶段三变成层级结论，在阶段四变成类型（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:115` 的 `approvedWithinCeiling`）。它是"权限"与"执行"两个平面的分界线：允许一次调用是 L3 的事，上界是 L0/L1 的事，L4 的合法性表与 L3 是两张不同的表（`docs/design/CANON.md:134-135`）。

**7.4 单一权威，永不并存。**阶段一的 sidecar 是这条的第一次表达，转折点③是它的制度化，沙箱优先阶段的"不形成双权威"是它的第三次应用。这一条之所以列在最后，是因为它最容易被当成流程洁癖——它不是。`TWO_CURRENT_AUTHORITY` 之所以必须点名红，是因为两份权威的可观测后果不是"多读一点"，而是**两个读者对同一件事得到不同答案而都能自称正确**。

**7.5 派生视图只能抄，不能解析。**这是 7.4 的一个推论，但值得单列，因为它极易被违反。生成视图 `dev/engineering/current-state.json` 会把六字段镜像到 `legacy_authority` 下，而 `dev/engineering/README.md:49-50` 规定了镜像的性质：「The mirror **copies, it does not resolve**」——`baseline` 保持冻结时记录的那个 SHA，不变成活的 HEAD；`matrix` 保持一个路径，不变成一张工具表。违反这条的后果不是"视图稍微不准"，而是视图悄悄变成了第二个解析器，于是两处可能给出不同答案而都能自称从权威派生。同一条纪律在 `:51-52` 由 `checkLegacyMirror()` 的 `LEGACY_MIRROR_VALUE` 在每次 `docs:sync --check` 上强制执行——**一条设计原则只有被做成检查项才算落地。**

**7.6 判据必须是可复核的测试，不是可自洽的论证。**这条是从 §4.3 那次自我撤回里提炼出来的，但它贯穿四阶段：阶段三要求"直接测这条性质"（`docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:205` 紧接的 "Test this property directly"），并为上界可达性单开一节 `:317`（§7.4.1，所有权归 PR2 的 `a4p2-ceiling-reachability.test.ts`）；阶段四要求 P2/P3 就必须有最小真实拒绝测试，不许把安全负控全部留到最后一阶段（`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:147`）；Alpha.6 那条 ADR 的整个 §1 就是"我们原先以为的一句话说清楚就够，实测证明不够"的证据链（`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:12-33`）。

四阶段里每一次重大改写，触发点都是"一条在文档里自洽的推理，在真实调用点或真实实验上不成立"。**这套设计的主线因此不是论点史，而是判据史。**

## §8 三处「正文并存、结论已定」的判断

这三处都是前一代与后一代的说法同时留在正文里，读的人容易按"哪份方便"挑一份。结论都能由更晚的条款唯一推出，因此它们是**已结案**，不是并列待裁；下面逐处给出当期裁决、依据，以及它取代了哪句话。被取代的句子继续留在原文件里——这套文档靠 amend 与 Global Precedence 撤回，不靠删除，所以"文件里还有旧话"不等于"旧话还有效"。

**第一处：v1/v2 兼容窗口的宽度。当期裁决 = 支持集只有 3/4/5，v1/v2 不再被接受。** 依据是代码常量 `packages/domain/blueprint/src/schema.ts:95`（`SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3, 4, 5]`）与设计集 `21-blueprint-language.md`（解析 5 → 4 → 3 → v1/v2/v3 字段表，v1/v2 只作为**历史文档的解析分支**存在）。被取代的是 `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md:1094`（§25.7，A2 修正案）的 `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [1, 2, 3]` 与它要求对 v1/v2 投影做字节同一性 pin——那是 A2 时点的写死值，此后切点先收到 `[3]`（同文件 `:1080`，§24.8），再扩到 3/4/5。`21` 保留的"v1/v2 文档哈希逐字节不变"是**旧文档的可解析性**要求，不是"v1/v2 仍在支持集里"。

**第二处：exec 双闸的处置。当期裁决 = 双闸按今天的行为原样保留，不做"按缺失收窄"。** `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:913`（A5-4）明确撤回 A3-4 的 narrowing-by-absence 及其已接受残余，理由是这样会反转生产行为；按该 ADR 自己声明的优先级（同文件 `:846` 的 Global Precedence，A5 > A4 > A3 > A2 > A1 > 正文），A5-4 有效。被取代的是 `:865`（A3-4）的"信封无 shell 规则即不收窄"。**前者仍留在文件里、没有被删除**——这是这套文档体系的一个特征：撤回靠优先级声明与 amend，不靠抹掉；读的人必须知道自己在读哪一层。

**第三处：Alpha.6 里"Member 能不能裁决"。当期裁决 = 按 scope 归属，不按"Member 这个身份"一刀切。** `docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:34-43`（2026-11-13，issue #756）把"Member 永远不是 resolver"判为落地前的实现简写、不是冻结原文，后继规则改成按 scope 归属、禁止执行者裁决自己的操作；登记见 `04-decision-register.md:131`。被取代的正是那句绝对化表述；§1 那张表保留为落地前源码事实快照。凡引用「Member 不能裁决」，都必须回落到**reviewer ≠ reviewed、leg 转移后原 Officer 失去权威**这条按 scope 的裁决，不得再把绝对化表述当冻结原文。

## §9 本卷点名的空白

只点名，不裁决，不排期；裁定与全表归 `40` / `41`。标记含义按 `docs/design/CANON.md:27-29`：`【设计空白】` 是设计文档没有规定（不是缺陷），`【实现空白】` 是设计有而代码没有（是缺陷）。

- `【设计空白】` **字段形状与执行语义没有同一份载体。**`docs/design/CANON.md:115-116` 直说：alpha.4 spec 写于支持集为 `[3]` 时，今天支持 3/4/5，「因此不存在任何一份文档同时覆盖"字段"与"语义"——这正是 `docs/design/` 要补的东西」。本卷的四个阶段正好解释了它是怎么攒出来的：形状每次都比语义跑得快一点，而快的部分没人回收。
- `【实现空白】` **两套代数的行为差异面未被测试。**`docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md:823`（A2-4）承认 v1/v2 的 existential 语义与 v3 的 effective-ceiling 语义在 PR7 之前必须并存，而且"The swap is behaviour-visible on live blueprints and is currently untested"。设计已经写清两条代数各自的含义，缺的是"同一个 commit 上两套都对"的证明。
- `【实现空白】` **OS 侧的一条硬上界在当前环境无法兑现。**`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:139` 记录 Landlock 在本次 WSL2 环境里 `landlock_add_rule` 返回 EBADF，标 `ENV_BLOCK`；`:140` 规定凡策略要求的硬上界不能兑现即 `UNSUPPORTED` / fail closed，可明确支持的 bwrap 子集可以单独认证，但「不可将其宣称为完整 allowlist」。按 `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:65` 的词汇，"没测到"、"测了没过"、"证明不会"是三件事，这一项属于第一件，不是第二件。
- `【实现空白】` **登记的视图尚未实现。**`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:41` 明确：#756 之后**已登记、未实现**的只是"单一角色化 + resolver kind/identity"的全量视图；机制本身已改（裁决权威按 scope 归属），落地入口未变。
- `【实现空白】`（限 2026-11-01 的语境）**v4 的 I/O 字段曾长期只解析不执行。**`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:15` 与 `:121` 都写明 `toolBindings[].io` 可解析、可冻结、可哈希绑定，但"效果未在生产执行层生效"。本卷只把它当作阶段四的**起点事实**引用；它在今天是否已经接线，属于 `40` 的范围，本卷不据以作任何断言。
- 不作为空白、只作并列状态记录的一条：`docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md:3` 记着沙箱优先的设计正本在合并时仍是「DRAFT DESIGN，未成为运行时权威」，而它承载的是用户已裁决的产品原则。**产品已裁 / 设计未权威 / 实施另需授权**三个状态并存，本卷照录，不合并。

## 证据边界

**读过的原文（全部在本仓库内，逐行核对）**：四份 20260829 冻结文档中的 `DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`、`DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md`、`DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md`；`docs/plans/finished/` 下 `dsh-agent-team-alpha2-permission-boundary-hardening.md`、`dsh-agent-team-pre-alpha3-grilling-ADR.md`；`docs/plans/active/alpha4-permission-governance/` 的 `ADR-alpha4-hard-governance.md` 与 `alpha4-permission-governance-spec.md`；`docs/plans/memo/alpha5-tool-io-governance/` 的 `ADR-alpha5-tool-io-governance.md`、`ADR-vnext-blueprint-schema-v4.md`；`docs/plans/memo/alpha5-sandbox-first-20261101/` 的 `ADR.md`、`ARCHITECTURE.md`、`IMPLEMENTATION-PLAN.md`、`TOOL-ADOPTION-MATRIX.md`、`TRANSITION-PLAN.md`；`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md`；形状层 `docs/BLUEPRINT-VERSIONS.md`、`docs/blueprint-authoring.md`、`docs/trial/trial-team.v5.yaml`、`docs/TRIAL-GUIDE.md`；权威机制 `dev/engineering/README.md`、`scripts/current-authority.mjs`、`scripts/switch-authority.mjs`、`scripts/publish-authority.mjs`、`dev/engineering/authority-snapshots/as20261025r1.json`；代码锚 `packages/domain/blueprint/src/schema.ts`；以及 `CANON.md` 全文。

**未读、因而未断言的内容**：`docs/plans/active/alpha5-sandbox-first/` 的 18 份执行文件只按需点了 `TOOL-ACCEPTANCE-MATRIX.md` 的结论行，未逐份通读，故本卷不对逐工具验收状态作任何陈述；`docs/plans/memo/alpha5-sandbox-first-20261101/` 的 `POC-PLAN.md`、`DELTA-POC-AFTER-B2R.md`、`FORK-POC-RESOLUTION-PROPOSAL.md` 三份未纳入主线叙述；`docs/migration/` 下的 legacy 清单、`dev/agent-workflow/SESSION_ROUTER_LOG.md` 的逐轮条目、以及全部 evidence 目录内的结果文件未作为断言来源（仅 `ADR.md` 与 `TRANSITION-PLAN.md` 内引用它们时作为二手陈述转述，并已标明是被引文档的说法）。

**数字来源**：本卷出现的所有计数（`packages/permission/**` 不存在、蓝图支持 3/4/5 退役 1/2、权限约束 104 条、合并门 12 腿、Team 工具 15 个）一律取自 `docs/design/CANON.md:53-67` 的已核实基线，不取自任何历史报告的原始数字；授权快照的份数与当前指针不在本卷复述，以 `dev/engineering/current-authority.json` 的解析结果为准。

**时间口径**：本卷所有日期为文档自身的 dated banner 或原文日期，未做换算；`docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md:3` 的 "2026-11-03 真实 UTC" 与 `:34` 的 2026-11-13 后继注记按原文照录。

**证据等级**：本卷是**设计意图史**，不是行为史。凡"当时的答案"一节，证据是文档原文；凡"为什么被改写"一节，证据是后段文档自己写下的判定依据。**本卷不主张任何一条设计在生产环境中按文档所写执行**——那需要实现证据，属于 `40` / `41` 的范围。
