# 交付物 D：本试卷逐题答案

本文件按试卷第一至第四部分的题号逐题作答，每题的「依据」都指向 `docs/design/` 的具体行；行号以 2026-12-10 本 worktree 版本为准。第五部分（一致性检查）不在本文件，见同目录 `C-conflicts.md` 与 `docs/correspondence/MATRIX.md`。

## 口径说明

- 权威设计集 = `docs/design/`（`docs/design/README.md` 入口、`CANON.md` 引用契约）；原生设计文档（2026-12-01 之前）只作依据，不作当前裁决。
- 同一主题跨文档冲突按「最晚一次决策为准」判（根 `AGENTS.md:27`）；判不了 = OPEN 并升级 owner，不替 owner 选边。
- 本条答卷只读文档、不读代码、不跑测试：判据只能来自文档正文。

## 第一部分答卷：组织与身份模型

记法：

- `Arch` = `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`（2026-08-29 历史基线；在本卷涉及的主题上未见更晚的显式废止，故仍是原文锚点）。
- 所有 `path:line` 均在本次作答时用 `sed -n 'A,Bp'` 逐条打印核对过；行号以当前工作树为准。
- 判定词：`可答` = 中心文档有唯一、可直接引用的裁决句；`弱` = 能答，但答案要靠两处以上材料合成、中心文档没有针对该问的裁决句；`缺` = 无落点；`冲突` = 两处结论不一致（须给日期并指出谁更晚）。
- 本卷遵守"设计集无裁决不得自造产品决定"：凡合成得出的结论，均在证据里写清是哪两句推出的，不冒充裁决句。

### §A 逐题答案

#### 1.1 Team 身份

##### 1.1.1 Team 是什么？它与一次 Agent 执行有什么区别？

**答案**：Team 是 DSH 之上「Team mode」这一层的耐久运行单位，由两部分构成：`TeamSession`——某个 Root DSH Session 对某一份确定 Blueprint revision 的不可变 Team runtime binding（`TeamSessionId = RootSessionId`，即它没有自己的 id）；以及 `TeamDomain`——Team 控制面的耐久 sidecar 权威。成员 `MemberInstance` 是在这个绑定之上产生的执行实体。它与「一次 Agent 执行」的区别是本体层级上的：一次 Agent 执行是 **live Agent residency**，是进程内瞬时对象，既不是身份也不耐久，可以被驱逐而不改变任何 Team 事实；Team 的身份与历史跨进程、跨重启存在，且一个 Team 可以在没有任何活 Agent 的情况下继续存在（成员 SETTLED 时不要求驻留 Agent）。因此"跑过一次 turn"不产生 Team，"一次会话里的若干 subagent"也不是 Team。

**证据**：

- 产品层正面定义与否定式：`docs/design/05-product-definition.md:13`（"产品是一层「Team mode」…持久的团队身份…而不是一次会话里的若干 subagent"）、`docs/design/05-product-definition.md:18`（单位 = `TeamSession + TeamDomain（耐久）+ MemberInstance（运行时）`，不是"一次对话里的若干 subagent；也不是一个 workflow 实例"）、`docs/design/05-product-definition.md:97`（建队得到 `TeamSession` + `TeamDomain`，"不是一次对话"）。
- 对象模型归属链：`docs/design/20-object-model.md:20`（四概念边界）、`:22`（身份压缩：蓝图冻结成哈希、TeamSession 冻结成快照引用、成员冻结成组合键）。
- 三层分离（身份 / 耐久 Session / 瞬时 Agent）：`Arch:283-291`，关键句 `:291`"这三层必须始终分开"。
- "Team 不是某次运行"：`Arch:306`"它不是某次运行，也不是某个 workspace 的 roster"；`Arch:582-593`（TeamSession 定义 + 基数 `Root Session -> 0 or 1 TeamSession`）。
- 驻留与生命周期独立：`Arch:2912`（不变量 57 "Agent residency 与 Member lifecycle 独立"）。

**判定**：可答。唯一性成立：`05:18` 的"单位"行与 `20:22` 的压缩句指向同一对象，未出现"Team = 一次运行"的相反裁决。

##### 1.1.2 Team 的身份由什么决定？

**答案**：分两层，且两层不可互换。**定义身份**（"用哪份团队定义"）是三元组 `(blueprintId, revision, contentHash)`：`(blueprintId, revision)` 是人可读寻址键，`contentHash` 是内容同一性判据，任一侧变化都必须发布新 revision。**运行时 Team 身份**是 `TeamSessionId = RootSessionId`：TeamSession 不建立第二个 UUID，Team 的运行时身份就是它所在 Root Session 的历史身份。`displayName`、文件路径、workspace 路径、当前 cwd、AgentPreset id 都不定义身份。

**证据**：

- 三元组法律：`docs/design/20-object-model.md:103`；排他面 `:105`；原文 `Arch:310-331`（概念字段 + 五项"不能定义 identity"）。
- TeamSession 身份：`docs/design/20-object-model.md:109-111`（"TeamSession 身份就是 Root Session 身份"，引 `Arch:597-601`）；`Arch:595-607`；不变量 9 `Arch:2864`、不变量 10 `Arch:2865`。
- 身份压缩句把两层并列：`docs/design/20-object-model.md:22`。

**判定**：可答。注意答题时必须写"两层"，只答 `RootSessionId` 会丢掉 Blueprint 的定义身份，只答 `blueprintId+revision` 会丢掉运行时身份——中心文档 `20:22` 已把两层压在同一句里，不属于含糊。

##### 1.1.3 Team 是否可以跨 Leader 的多个对话轮次存在？

**答案**：可以。同一个 Root Session 的所有对话轮次共用同一个 TeamSession：Team 的寿命等于 Root Session 的寿命，不等于某一次 turn 的寿命。跨轮次沿用同一个 `TeamSessionId`、同一份蓝图快照、同一组成员身份与历史。反过来，换一个 Root Session（即用户新开一个原生会话）就是新 TeamSession，不能把旧 Team 转过去；跨 root 的复用只能新建 TeamSession。

**证据**：

- 中心文档裁决句：`docs/design/20-object-model.md:113`（"同一个 Root Session 的所有对话轮次共用这一个 TeamSession——Team 的寿命是 Root Session 的寿命，不是某一次 turn 的寿命"）。
- 原文依据：`Arch:595-607`（`TeamSessionId = RootSessionId`；三条理由：不可 detach 转移、不可绑第二个 root、生命周期与 Root Session 历史身份一致）；不变量 8 `Arch:2863`、9 `Arch:2864`。
- 不可转移：`docs/design/20-object-model.md:113`（"TeamSession 不能被「转移」给另一个 root；跨 root 的复用只能新建 TeamSession"）。

**判定**：可答。`20:113` 明写该句是由 `Arch:603-607` 三条理由"派生"的结论，属已披露的推导而非伪造原文；推导本身由 id 同一性唯一决定（turn 不是身份键）。

##### 1.1.4 工作目录变化是否影响 Team 身份？

**答案**：不影响。cwd、workspace 路径、文件路径都不是身份项：改工作目录或移动蓝图文件不产生新的 TeamSession，也不产生新的成员身份；成员运行期的 `workspace` 只是创建期可变、首次 RUNNING 后冻结的一个字段，不是身份。历史团队在恢复时按其耐久快照解释，蓝图目录被改被移都不改变已有团队身份。

**证据**：

- 裁决句：`docs/design/20-object-model.md:113`（"cwd / workspace / 工作目录的变更不产生新的 TeamSession，也不产生新的成员身份"）；`:41`、`:105`。
- 原文：`Arch:321-331`（`current cwd` / `workspace path` / `filesystem path` 均"不能定义 Blueprint identity"，移动/改名不得改变 `blueprintId`）；不变量 27 `Arch:2882`（"workspace 不定义 Team identity"）。
- 恢复语义：`docs/design/05-product-definition.md:281`（"活蓝图目录被改被移都不改变已有团队身份"）。

**判定**：可答。

##### 1.1.5 Blueprint 更新是否会自动改变已经创建的 Team？

**答案**：不会。蓝图内容一变就是新 `contentHash`，必须发布新 revision；已绑定旧 revision 的 TeamSession 继续绑旧 revision 与新 revision 无关，只有新 TeamSession 才可能使用新 revision。运行中的 TeamSession 不支持 hot-upgrade 或 rebind：换蓝图绑定需要新 TeamIntent / 新 Root Session，不能原地替换。

**证据**：

- 中心文档失效矩阵：`docs/design/20-object-model.md:148-158`（"改蓝图内容 = 改 contentHash = 必须发布新 revision；已绑定该 revision 的 TeamSession 不会因此改变"；表中"发布新 revision → 仍绑旧 revision"）。
- 原文：`Arch:442-443`（`existing TeamSession T -> remains rev17` / `new TeamSession -> may use rev18`）、`:446`（"vNext 不支持运行中 TeamSession hot-upgrade 或 rebind"）、`:628-643`（不可原地替换，要换就换 TeamIntent / Root Session）；不变量 11 `Arch:2866`。
- 产品面 not-do：`docs/design/05-product-definition.md:42`（"Blueprint hot upgrade / rebind" 在不做清单内）。

**判定**：可答。

#### 1.2 Blueprint、Template 与 Instance

##### 1.2.1 Blueprint、Leader Template、Member Template、Member Instance 分别是什么？

**答案**：

- **TeamBlueprint**：完整、稳定、可复用、可版本化的团队定义（一份可保存的源文档，解析后是深冻结纯数据，绑定时变成 `{blueprintId, revision, contentHash}` 快照引用）。它回答"这支团队是谁、允许怎样产生和治理运行实例"，不回答"这次运行发生了什么"；不是某次运行，也不是某个 workspace 的 roster。
- **LeaderTemplate**：Blueprint 中对唯一 Leader 的静态定义，与 MemberTemplate 共享大部分语义字段（persona、模型偏好、工具/权限/技能/MCP 策略、审批策略、context 策略、mutation envelope 等）；其实例化结果只能是该 TeamSession 的 Root LeaderInstance。
- **MemberTemplate**：一种可以被实例化多次的团队角色/能力模板（`templateId`、role、persona、requirements、各类策略、quota 等）。它是静态定义，不是运行时角色。
- **MemberInstance**：团队中真正可长期运行、继续对话、被寻址和被治理的执行实体；结构上是「TeamDomain 里的耐久 Team 身份 + 一条耐久 child Session + 0 或 1 个当前驻留的 live Agent」，不是 DSH 的 continuable subagent activation。

**证据**：Blueprint `docs/design/20-object-model.md:26`、`:30`，原文 `Arch:298-306`；LeaderTemplate `Arch:454`、`Arch:471`，中心 `docs/design/20-object-model.md:69-71`；MemberTemplate `Arch:475`，中心 `docs/design/20-object-model.md:65-67`；MemberInstance `Arch:731-739`、`Arch:789-807`，中心 `docs/design/20-object-model.md:67`、`:73`。模板不是 runtime actor 的原文 `Arch:496-509`。

**判定**：可答。四个对象的边界在 `20-object-model.md:20` 一句内并列，不存在"Template 也是执行体"的相反裁决（该读法已被 `Arch:496-509` 与不变量 16 `Arch:2871` 否掉）。

##### 1.2.2 一个 Blueprint 对 Leader 的数量有什么要求？

**答案**：恰好一个，且必须是完整的 LeaderTemplate：不能只定义队友而没有 Leader 模板，也不能有两个（`leader` 是单值记录而非数组，"恰好一个"由形状保证）。实例化后，每个 TeamSession 恰好一个 LeaderInstance，且它就是 Root Agent/Root Session；不能另生 leader，Leader 也不能独立 archive 或 dispose。

**证据**：`docs/design/21-blueprint-language.md:76`（`leader` 行"恰好一个 Leader 模板"）、`:271-273`（"恰好一个"由形状保证，`requireField(record,'leader','$')`）；原文 `Arch:335`（"一个有效 Blueprint 必须有恰好一个完整的 LeaderTemplate"）；不变量 13 `Arch:2868`、14 `Arch:2869`、15 `Arch:2870`；中心 `docs/design/20-object-model.md:71`（每个 TeamSession 恰好一个 LeaderInstance，无 `childSessionId`，不能独立 archive/dispose）；`docs/design/05-product-definition.md:148`。

**判定**：可答。

##### 1.2.3 一个 Template 可以创建多少个 Instance？

**答案**：按模板类别分，答案不同，必须分开写：

- **MemberTemplate**：`0..N` 个持久 MemberInstance。0 合法（可以建一个只有 Leader 的团队），N 只受蓝图声明的配额上界约束。
- **LeaderTemplate**：恰好 1 个，即该 TeamSession 的 LeaderInstance；不存在"0 个 Leader"或"多个 Leader"的 TeamSession。

**证据**：MemberTemplate 的基数 `Arch:731-739`（"0..N MemberInstances"）、不变量 17 `Arch:2872`、中心 `docs/design/05-product-definition.md:155`（"一个 MemberTemplate 可以生成 0..N 个持久 MemberInstance"）；Leader 的基数 `docs/design/20-object-model.md:71`、`Arch:471`、`Arch:698`（`exactly one LeaderInstance`）。

**判定**：可答。题干只说"一个 Template"，把 LeaderTemplate 算进去会得出"0..N"的错误答案，故答题必须分两类；中心文档没有用"Template"统称两类的裁决句，这一点在 §B 不计为缺陷（`21:76` 与 `05:155` 已把两类分开写）。

##### 1.2.4 同一 Template 创建的两个 Instance 是否具有独立身份？

**答案**：具有，而且是完全独立的身份与历史。运行时身份是 `(rootSessionId, instanceId)`，`instanceId` 在一个 TeamSession 内唯一；`templateId`、`label`、`groupId` 都不是运行时身份。即使两个实例 `templateId` 相同、`label` 也相同，只要 `instanceId` 不同，它们就是两个完全不同的持久 MemberInstance，各有自己的 child Session、上下文、workspace 与运行时覆盖，历史互不相通。

**证据**：`Arch:741-767`（身份定义 + "same templateId/same label/不同 instanceId → 完全不同的 persistent MemberInstance"）；中心 `docs/design/20-object-model.md:117-121`；不变量 18 `Arch:2873`、19 `Arch:2874`；场景化原文 `Arch:2739-2745`（`same template` 与 `independent instanceId / Session / context / workspace / runtime overlay` 并列）。

**判定**：可答。

##### 1.2.5 同一 Template 的不同 Instance 是否可以同时运行？

**答案**：可以。对象模型层面，同模板 N 个实例就是 N 个不同 `instanceId`，"按模板去重"不存在；每个实例有自己的 child Session，运行互不共用会话。运行期唯一的上界是蓝图配额：`maxConcurrent` 被定义为"同时处于活动运行/占用定义范围内的实例上限"，配额缺省时不构成禁止。因此并发是默认允许的，配额只负责设上限（并可声明为 unlimited）。

**证据**：`docs/design/20-object-model.md:190`（"并发创建不是特例：0..N 个同模板实例…没有「按模板去重」的语义"）；`docs/design/26-lifecycle-and-control.md:446`（`maxConcurrent` 语义，引 `Arch:2219-2235`）；原文 `Arch:2222`（`possibly unlimited`）、`Arch:2227`（maxConcurrent 定义）；`docs/design/05-product-definition.md:253`（蓝图必须能表达三类配额，配额属团队自治边界）。

**判定**：**弱**。中心文档没有一句直接回答"同模板两个实例可以同时运行"的裁决句：能答是因为"身份独立 + 每实例一条 child Session"（`Arch:741-767`、`Arch:803`）与"`maxConcurrent` 是同时活动实例上限"（`26:446`）两句合成；而且"活动/占用"的计数窗口本身被 `26:452` 登记为【设计空白】（哪些状态算占用、在飞创建是否计入、并发创建如何预留均未规定）。结论（允许并发）不因此改变，但"能答到什么精度"受该空白限制，故判弱而非可答。

##### 1.2.6 哪些操作必须针对具体 Instance，而不能只针对 Template？

**答案**：除"建队/绑定/配额声明"这类蓝图期动作外，**所有运行时动作都必须针对具体 Instance**：委派首批工作、续接（follow-up）、收集工作状态、归档、发送消息、上报进度、发起/裁决控制请求，全部以 `instanceId` 为对象；审批与消息也按实例寻址（Leader 用保留的 `inst-leader`）。模板只能作为创建期的定义与配额载体：它不运行、不拥有 Agent/Session/conversation/workspace/lifecycle，不接受 follow-up，不参与 message addressing。因此"对整个 Researcher Template 发 follow-up""归档模板"在运行时没有可寻址的对象。

**证据**：

- 模板不是 runtime actor 且"所有运行时行为必须指向 `MemberInstance`"：`Arch:500-509`；不变量 16 `Arch:2871`。
- 按实例寻址、不按名字：`docs/design/20-object-model.md:289`。
- 动作 × 谁有权表：`docs/design/26-lifecycle-and-control.md:365-381`（委派 / 续接 / 归档 / 控制请求 / 读状态 / 发消息 / 上报全部落在实例或具名调用者上；模板不是任何一行的主体）。
- 管理面与执行面的两级切分：`docs/design/20-object-model.md:235`（管理面 archive/grant/revoke/create-member 只对 Leader 开放；执行面工具子集按模板白名单下发成员）。

**判定**：可答。

##### 必测场景 1.2.S1：A1/A2 同时工作、各有独立 workspace 与会话历史，Leader 向 A1 发 follow-up；为什么不能实现为重建 A1 或直接操作整个 Researcher Template？

**答案**：

1. **不能重建 A1**：A1 的身份是 `(rootSessionId, inst-A)`，它绑定一条耐久 child Session；对既有实例的 follow-up 按不变量必须继续同一 child Session 与同一身份历史，禁止"悄悄换一条新 child Session 再假装历史是新的"。重建会分配新的 `instanceId`（或把旧 id 指向新 Session），两种做法都破坏持久实例不变量：新实例是另一个身份，旧实例的会话历史与工作上下文随之不可达，Leader 以为在跟进 A1、实际在跟一个新成员说话。`fresh_per_delegation` 的正确语义是"新委派建新实例"，恰好从反面说明"对现有 `instanceId` 的跟进不得重置实例"。
2. **不能直接操作模板**：Researcher Template 不是运行时角色，不拥有 conversation/workspace/lifecycle，不接受 follow-up，也不参与 message addressing；运行时没有"模板收件人"这个对象，操作模板无法定位到 A1 的 child Session。且 A1/A2 各有独立 workspace 与上下文，正是"每个实例一条 Session 一套 workspace"的直接结果——模板层面的任何操作都会同时抹掉这两个实例的区分。
3. **正确实现**：按 `toInstanceId = inst-A` 投递，经准入后进入 Session A；A1 若已 SETTLED 且无驻留 Agent，先 ensure residency 再投递，生命周期回到 RUNNING，工作结算后回 SETTLED——不会创建新 instance。

**证据**：`Arch:845`（持久实例不变量：对同一 `instanceId` 的后续 follow-up/work 必须继续同一 Session 与身份历史；禁止 silently replace child Session）；不变量 24 `Arch:2879`、25 `Arch:2880`；`Arch:2747-2765`（§41.3 完整链路：`Leader -> inst-A follow-up` → 记账 → ensure residency → 消息进 Session A → RUNNING → SETTLED，"不会创建新 instance"）；`Arch:2720-2745`（§41.2 两实例 `independent instanceId / Session / context / workspace / runtime overlay`）；`Arch:500-507`（模板不运行、不拥有 Session/conversation/workspace、不接受 follow-up）；`docs/design/05-product-definition.md:183-184`（§10.6 当前裁决与依据）；`docs/design/20-object-model.md:190`、`:289`。

**判定**：可答。

#### 1.3 Leader 与 Member

##### 1.3.1 Leader 的身份是什么？

**答案**：Leader 是 Root Agent 与其 Root Session 本身，不是 Root 之外的另一个执行体：`LeaderTemplate → LeaderInstance = Root Agent + Root Session`。运行时身份不是特例类型，而是与成员同一构造器加一个保留 id：`(rootSessionId, inst-leader)`。结构上它没有 `childSessionId`、没有独立 `lifecycle`（生命周期/驻留跟随 Root Agent/Session），每个 TeamSession 恰好一个，不能另生 leader，不能独立 archive 或 dispose。

**证据**：`Arch:684-690`（定义与 `= Root Agent + Root Session`）、`Arch:693-709`（固定约束）、`Arch:698`（`exactly one LeaderInstance`）；中心 `docs/design/20-object-model.md:69-71`、`:121`（"Leader 的身份…同一构造器加一个保留 `instanceId`：`(rootSessionId, inst-leader)`"）；不变量 14 `Arch:2869`。

**判定**：可答。

##### 1.3.2 Leader 与普通 Member 的区别是什么？

**答案**：身份构造、归属与投影语义相同（Leader 仍纳入统一成员模型，避免"外部特殊物体"的不对称），特殊之处只有三处：

1. **字段集/归属**：LeaderInstance 没有 `childSessionId`、没有独立 `lifecycle`，其 child 就是 root，生命周期与驻留跟随 Root Agent/Session；MemberInstance 绑定自己的一条 durable child Session，拥有五态生命周期。
2. **数量与可处置性**：每个 TeamSession 恰好一个 Leader，不能另生 leader，不能独立 archive/dispose；成员 0..N，可由管理动作归档（归档后仍有 restore 语义）。
3. **管理面**：创建成员、委派、续接、归档、授权/撤回的管理动作只对 Leader 开放；普通成员拿到的是执行面子集（`team_send_message`、`team_report_progress`、`team_request_control` 等，按模板 `capabilities.teamTools` 白名单决定）。

**证据**：`docs/design/20-object-model.md:229-235`（结构差别三层：记录形状 / 工具可见性 / 管理面门禁，并给出"管理面只对 Leader 开放、执行面按白名单下发"的两级结论）；`Arch:693-709`；`Arch:712-725`（Leader 仍纳入统一成员模型的理由）；`docs/design/26-lifecycle-and-control.md:364-370`（创建/委派/续接/归档 = Leader；恢复/销毁无工具入口，操作者未规定）；`docs/design/05-product-definition.md:148`。

**判定**：可答。

##### 1.3.3 Member 是否可以自动获得 Leader 的组织管理权？

**答案**：否。成员不会因为被创建、被委派或成为某个模板的实例而自动获得管理权：成员可用的团队工具是模板 `capabilities.teamTools` 的白名单结果，而管理动作（创建成员、归档、授予/撤回权限）在调用者权威上只对 Leader 开放；成员创建本身也只有 Human UI 或 Leader 两种来源。成员也不通过"继承 Leader 的 envelope"取得管理权——Leader 自己的管理动作同样不能越过 Team autonomy envelope。唯一与"成员有裁决权"相近的机制是审批路由里的 Officer：那是**按 case/leg 归属的审阅权威**，可决定某次被拦调用 allow/deny，但 Team 调度/管理/权限治理明确不在其可委托范围内，且执行者不得裁决自己的操作。

**证据**：`docs/design/20-object-model.md:235`（管理面只对 Leader 开放；执行面子集按模板白名单）；`docs/design/26-lifecycle-and-control.md:364`（创建来源唯一两种）、`:368`（归档 Leader）、`:371-373`（发起/裁决控制请求与裁决者）；`Arch:1292-1310`（§17.2 支持的调用来源只有 leader explicit create / leader delegate + implicit create / human explicit create，且"未来 producer 不获得额外 authority"）；不变量 37 `Arch:2892`（Member 不能 unrestricted self-escalate）、40 `Arch:2895`（PolicyState 只由 user/authorized leader 显式切换）；`docs/design/26-lifecycle-and-control.md:300`（管理/权限治理不在 Officer 可委托范围）。

**判定**：可答。结论是"否"，且"Officer ≠ 管理权"这一区分在 `26:300` 有明确边界句，不会把审批权误读成组织管理权。

##### 1.3.4 Member 能否向 Leader 请求管理操作？

**答案**：能"请求"，但不能因此取得管理权，也不能让请求替代执行：

- 成员可以发起控制请求（`team_request_control`）：请求行的发起者是"被拦下的那次调用"或"想申请 Team 内变更的一方"，请求身份/根会话/请求者实例/种类/目标权威/状态等耐久落库；性质上它可以请求 Leader 审批、请求用户审批、或请求在 Leader 已授权 envelope 内的变更。
- 裁决由当前 leg 的审阅权威做（Officer 或 Leader），且执行者不得裁决自己的操作；裁决是耐久、按实例寻址的，但"决定本身不等同于 tool execution"，真正执行仍要过消费点的守卫与外部硬策略。
- 管理类动作不因请求而对成员开放：创建来源仍只有 Human UI/Leader，归档仍由 Leader 执行，Team 调度/管理/权限治理不在 Officer 可委托范围。因此成员可以"提出"管理诉求（控制请求或消息），但管理动作最终仍按 `26` 的表由 Leader/Human 实施，且可以被拒绝。

**证据**：`docs/design/26-lifecycle-and-control.md:371`（"发起控制请求…发起者；执行者不得裁决自己"）、`:372-373`（allow/deny 的裁决者）、`:300`（管理不在可委托范围）、`:364`、`:368`、`:380`（消息上行可发）；`Arch:1825-1832`（§25.1：Member 可能遇到超出 autonomy boundary、但可由更高 authority 决定的操作——`request leader approval` / `request explicit user approval` / `request mutation inside leader-authorized envelope`）；`Arch:1835-1849`（ControlRequest 字段）；`Arch:1853-1861`（§25.3 决定必须 durable、instance-addressed，且"决定本身不等同于 tool execution"）；`Arch:1866`（Team 裁决不能绕过 external hard policy）。

**判定**：**弱**。中心文档没有一行直接回答"成员请求管理操作"这个组合问题：`26` 的 §8 只有"发起控制请求（发起者）"与"管理动作（Leader）"两行，二者之间"管理操作是否可以成为请求标的"没有裁决句；`Arch:25.1` 的三个例子都是审批/envelope 内变更，不是"请 Leader 去归档另一个成员"。上面的答案是由"请求机制对发起者开放 + 管理面封闭 + 决定≠执行"三句合成的，且合成后仍不能断言"管理类请求一定被受理"（请求种类是闭集，`26` 只给了闭集存在、没给逐项清单）。故判弱：**能答出边界（能请求、不能获得授权、不能代替执行），但不能答出"管理操作请求是否属于合法请求种类"**——这一点设计集无裁决。

### §B 中心文档缺陷清单

本卷只报"两侧都亲手核对过"的项；每项给验证方法。编号前缀 `P1-` 便于与其他分卷合并。

#### P1-D1 错误的行号区间（引用不覆盖结论）

- **位置**：`docs/design/20-object-model.md:158`（§2.4 失效矩阵"发布新 revision"行）。
- **现文**：`| 发布新 revision | 仍绑旧 revision（docs/plans/finished/...Architecture...:423-433） | 不受影响 | 否；新 Team 才可用新 revision |`
- **缺陷类型**：错误行号（引用的区间不含被引结论；CANON 要求 `path:line` 可回溯）。
- **具体修复**：把 `:423-433` 改为 `:442-443`（`existing TeamSession T -> remains rev17` / `new TeamSession -> may use rev18`），或写 `:423-446`。
- **原文对照**：`Arch:423` = `## 5.7 Revision 语义`，`:433` = "之后 catalog 更新："；结论句在 `:442-443`，`:446` 才是 hot-upgrade 禁令。`sed -n '423p;433p;442p;443p;446p'` 逐行确认。
- **验证方法**：先 `grep -n "发布新 revision"` 定位 `20:158`，再分别打印 `20:158` 与 `Arch:423-433`、`Arch:442-443`；引用区间末行确实是"之后 catalog 更新："，不含 `remains rev17`。同类正确引用在 `20:148-149`（该处引的 `:628-643` 准确），说明这是单点笔误而非系统性误引。

#### P1-D2 过强断言：`恰好一个 TeamDomain` 在原文与设计集中都无对应裁决

- **位置**：`docs/design/05-product-definition.md:148`（§10.1 当前裁决）。
- **现文**："…恰好一个 LeaderInstance，零到多个持久 MemberInstance，并**恰好一个 TeamDomain** 承载团队侧耐久权威。"
- **缺陷类型**：过强断言 + 依据不覆盖（同段 `05:149` 列的 `Arch:2863-2866`、`:2868-2870`、`:243-292`、`:693-710` 中没有任何一条规定 TeamDomain 的实例基数）。
- **具体修复**：改为"并有一个 `TeamDomain` 承载团队侧耐久权威"（去掉"恰好"）；若确实要保留基数，则补一条带日期的裁决与出处（例如登记进 `04-decision-register.md` 并引 TeamDomain 小节），否则按设计集自己的规则不得把未裁决的基数写成裁决。
- **原文对照**：`Arch:1020-1030`（§14.1 只说"Team plugin 自己拥有的 durable sidecar domain…不是第二套 Agent Session 数据库"，无基数）；`Arch:1018-1183`（§14 全节无 per-TeamSession 计数）；不变量 41 `Arch:2896`（"Team control-plane durable authority = TeamDomain"，是权威归属而非实例数量）；`docs/design/04-decision-register.md:243`（"是 Team control-plane 的**唯一** durable authority"——"唯一"指权威类型唯一，不是"恰好一个域实例"）；`docs/design/28-persistence-and-authority.md:32`（"一个域一条写链"是写链串行化，不是基数裁决）。
- **验证方法**：`grep -rn "恰好一个 TeamDomain\|一个 TeamDomain\|one TeamDomain" docs/design/*.md` 只命中 `05:148` 这一处；`grep -n "TeamDomain" docs/design/04-decision-register.md` 的四条登记（`:64`、`:243`、`:244` 等）均无基数句；再逐行读 `Arch:1020-1030` 与 §14.3–§14.4 确认无计数。搜索范围 = `docs/design/*.md` 全文 + Architecture §8.3/§14/§42，零命中该基数。

#### P1-D3 过强断言/漏项：把三条创建"来源"压成"两类"，抹掉 `leader delegate + implicit create`

- **位置**：`docs/design/26-lifecycle-and-control.md:21` 与 `:364`。
- **现文**：`:21`"先有激活请求（**来源只有 Human UI 或 Leader 显式两类**…）"；`:364`"创建并激活成员…**Human UI 或 Leader（唯一两种来源）**"。
- **缺陷类型**：过强断言（"只有两类/唯一两种"）+ 漏项（丢掉委派时隐式创建这条独立路由，而它是 1.2.6/场景题里"委派即建实例"的依据）。
- **具体修复**：把"来源"拆成"主体两类（Human UI / Leader）× 路由三条（Leader 显式创建、Leader 委派时隐式创建、Human/UI 显式创建）"，并保留 `Arch:1292-1310` 作为出处；`:364` 的"唯一两种来源"改为"唯一两种来源主体"。
- **原文对照**：`Arch:1292`（§17.2 标题即"vNext 的**调用来源**"）之下 `:1296-1300` 明列三行：`leader explicit create`、`leader delegate + implicit create`、`human/UI explicit create`；`:1300` 收口了代码块，`:1310` 还有"未来 producer 不获得额外 authority"。原文用"来源"指这三条路由，中心文档用"来源"指两类主体，术语同一、外延不同。
- **验证方法**：`sed -n '1292,1300p'` 打印三行清单；`grep -n "来源只有 Human UI" 26:21`、`grep -n "唯一两种来源" 26:364` 对照；`grep -n "隐式\|implicit" docs/design/22-capabilities-and-tool-io.md docs/design/26-lifecycle-and-control.md` **零命中**，说明"委派时隐式创建"这条路由在设计集里整体缺席，不是 `26` 一处笔误。

### §C 证据边界

**实际读过的文件（本卷判断只来自文档，不做代码级推断）**：

- `docs/review/dsh-agent-team-doc-test.md`：`:1-80`、`:400-463`。
- `docs/design/20-object-model.md`：全文（分段读，含 `:8-160`、`:165-300`、`:300-414`）。
- `docs/design/05-product-definition.md`：全文（含 `:10-24`、`:140-200`、`:250-290`、`:340-370`）。
- `docs/design/04-decision-register.md`：`:1-120`、`:228-270`、`:390-400`，并按 `grep` 命中读 `:64`、`:67`、`:243-244`、`:356`、`:392-393`。
- `docs/design/21-blueprint-language.md`：`:60-90`、`:265-285`。
- `docs/design/22-capabilities-and-tool-io.md`：`:1-60`、`:175-230`、`:260-270`。
- `docs/design/26-lifecycle-and-control.md`：`:18-70`、`:145-182`、`:290-310`、`:355-382`、`:396-460`、`:500-540`。
- `docs/design/29-remote-and-ui.md`：`:425-442`（只此一段）。
- `Arch`：`:243-345`、`:415-471`、`:473-515`、`:580-730`、`:729-830`、`:843-890`、`:1018-1050`、`:1267-1300`、`:1821-1870`、`:2100-2185`、`:2212-2236`、`:2705-2790`、`:2852-2922`。
- 未读：`docs/design/23-25`、`27`、`28`（仅 grep 命中行）、`30`、`40-41`；20260829 UI 设计全文（仅 `grep` 命中，未用于本卷结论）。因此本卷不能排除"UI 层还有关于 turn/会话新建的表述"，但对象模型层的结论不依赖 UI 文档。

**本卷为合成、无单句裁决的题**：

- 1.2.5（并发运行）：由"身份独立 + 每实例一条 child Session"与"`maxConcurrent` 是同时活动实例上限"合成；配额计数窗口是 `26:452` 已登记的【设计空白】，本卷不据此推断"绝不超额"或"必然超额"。
- 1.3.4（成员请求管理操作）：由"控制请求对发起者开放"+"管理面封闭"+"决定≠执行"合成；"管理操作是否属于合法请求种类"设计集无裁决，本卷明确写出这一无裁决点，未替产品选边。

**单一来源/口径风险**：

- P1-D2 是**否定性结论**（"设计集没有 TeamDomain 基数裁决"）：只能靠上述有限范围的 grep 与逐节阅读支撑，不排除 `docs/plans/**` 历史文档里另有表述；但即便有，`05:148` 的**依据行**仍未引用它，缺陷（依据不覆盖）成立。
- 1.3.3 的"管理面只对 Leader 开放"在 `20:235` 是**代码锚点式**表述（原文自述"在工具层是显式运行期门而不是文档约定"），其产品面权威只在 `04:393`（"Leader（建成员/委派/收集/请求控制/归档）"，日期 2026-11-03/2026-10-07，出处部分回指 `22` 设计文档）中有登记；本卷把它当作"有权重登记的设计裁决"使用，但登记链不是完全独立于设计集。若需更强证据，应回到 2026-11-03 operator 角色裁决原件。
- 1.1.3 的"跨轮次"句在原文是**推导**（`20:113` 自述"派生"），本卷按"推导可追溯且由 id 同一性唯一决定"接受，未把它当作原文逐字裁决。

**未确认项**：无"缺"级问题；1.2.5/1.3.4 的弱判定已给出合成路径与无裁决点，供复核者按同一标准重判。

## 第二部分答卷：工作与协作模型（2.1–2.5）

判据口径：只取 `docs/design/` 的裁决句及其指向的原始设计文档；`docs/design/` 与 `docs/plans/**` 冲突时以 `docs/design/` 为准（`AGENTS.md:19`、`docs/design/00-authority-and-generation.md` 所述 2026-12-09 裁决）。全部引用行号在写作前用 `sed -n 'A,Bp'` 实读核对。实现文件只作为设计卷自己给出的机制落点被转引，不用来反推产品语义（`docs/design/CANON.md:30`）。

### §A 逐题答案

#### 2.1 委派

**2.1.1 新建 Member 与向 Member 委派工作是否是同一件事？**

答案：不是。`team_create_member` 只从模板创建一个 `MemberInstance`、不附带工作，成员停在 CREATED；`team_delegate` 是准入一个工作单元，成员随之进入 RUNNING。创建身份与准入工作是两个动作、两个工具。

依据：`docs/design/22-capabilities-and-tool-io.md:207-208`（两行工具与必填参数；`team_create_member` 无 prompt，`team_delegate` 必带 prompt）；`docs/design/26-lifecycle-and-control.md:365-366`（"创建并激活成员"→CREATED；"委派首批工作"→RUNNING）；`.agents/skills/team-leader-operations/SKILL.md:41-42`（create "no work yet" / delegate "create a member and delegate, OR delegate to an existing instance"）。

判定：可答

**2.1.2 Leader 如何向新 Member 委派工作？**

答案：Leader 调 `team_delegate`，给 `label`、`prompt` 和恰好一个 `delegationTemplateId`；缺省异步，耐久准入提交后立即返回收据，成员进入 RUNNING。也可先 `team_create_member` 建出 CREATED 成员，再用 `team_delegate` 的 `delegationInstanceId` 形态委派。

依据：`docs/design/22-capabilities-and-tool-io.md:208`（必填参数与默认异步）；`docs/design/26-lifecycle-and-control.md:365`（Leader 触发、前置 CREATED/SETTLED）；`docs/design/22-capabilities-and-tool-io.md:242`（默认异步、Phase A 后返回）。

判定：可答

**2.1.3 Leader 如何向已有 Member 委派后续工作？**

答案：用 `team_follow_up`（`targetInstanceId` + `prompt`）或 `team_delegate` 的 `delegationInstanceId` 续作形态；两者默认异步，且都继续同一个耐久 child Session，不新建实例、不换会话。

依据：`docs/design/22-capabilities-and-tool-io.md:208-209`；`docs/design/26-lifecycle-and-control.md:366`（续接工作前置 CREATED/SETTLED/RUNNING，后置 RUNNING 或保持 RUNNING）；`docs/design/05-product-definition.md:183`（对同一 instanceId 的跟进继续同一 Session，禁止悄悄换会话）；`.agents/skills/team-leader-operations/SKILL.md:43`（follow-up 保留同一 bound child session）。

判定：可答

**2.1.4 如何创建一个来自相同 Template、但具有全新上下文的 Member？**

答案：用模板的 `fresh_per_delegation` 策略发起一次新的 delegation；该策略是建实例策略——每次新委派创建一个新的 `MemberInstance`，新实例获得新的 child Session 与独立上下文；对旧实例的 follow-up 仍继续旧 Session。不得把既有实例的上下文重置后当作"全新"。

依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:863-883`（`fresh_per_delegation` = 实例创建策略；`Delegation #1 -> inst-A` / `#2 -> inst-B`；对 `inst-A` 的跟进永远继续 Session A）；`docs/design/05-product-definition.md:183`（同一裁决的当前落点）；`docs/design/04-decision-register.md:70`（T3 #13：`fresh_per_delegation` 是实例创建策略）。

判定：可答

**2.1.5 如何支持同一 Template 下多个 Member 并行工作？**

答案：一个 `MemberTemplate` 可以产生 `0..N` 个 `MemberInstance`，每个实例有自己的 `(rootSessionId, instanceId)` 身份和 child Session，因此同一模板可以同时存在多个成员；同一成员还可同时承载多个重叠工作单元（工作单元身份是 `(rootSessionId, requestToken)`）。并行创建受 `quotas.maxInstances` / `maxConcurrent` 两级上限约束。但设计集明确不把"并行更多 agent"当产品卖点，且"活动/占用"的计数窗口（CREATED/SETTLED/ARCHIVED 哪些算占用、在飞创建如何预留）是【设计空白】，并发创建是否可能超额不能从设计推导。

依据：`docs/design/20-object-model.md:67`（模板产生 0..N 实例）；`docs/design/26-lifecycle-and-control.md:69`（一成员可承载多个重叠工作单元）；`docs/design/26-lifecycle-and-control.md:444`（quotas 字段面与两级校验）；`docs/design/26-lifecycle-and-control.md:452`（计数窗口设计空白）；`docs/design/05-product-definition.md:13`（竞争力不来自"并行更多 agent"）。

判定：弱（实例多重性可答，"并行调度/配额计数"无裁决，只能给出边界）

#### 2.2 同步与异步

**2.2.1 同步委派的返回值代表什么？**

答案：代表这次工作的业务终态结果：调用者等待结算，工具结果直接包含持久化的 `memberResult`（`succeeded | failed | unavailable`）；`status` 为 `executed`。同步工作不产生完成通知。

依据：`docs/design/26-lifecycle-and-control.md:112-114`（同步：结果直接包含 memberResult，等待结算后一次性拿到）；`docs/design/26-lifecycle-and-control.md:93-101`（业务终态只从持久化 memberResult 读出，诊断码不构成第三态）；`docs/design/22-capabilities-and-tool-io.md:202-218`（结果 `status` 列）。

判定：可答

**2.2.2 异步委派的初始返回值代表什么？**

答案：代表"已耐久准入"的收据，不是结果：收据至少含 `requestToken`、目标成员身份、`workStatus: 'admitted'`、`settled: false`，不含完成或结果字段；所有权在收据返回后转移给 Team runtime，调用方 turn 的 abort 不再取消后台工作。

依据：`docs/design/26-lifecycle-and-control.md:118-121`；`docs/design/22-capabilities-and-tool-io.md:242`；`docs/design/04-decision-register.md:224`（T7 #6：收据只含四类字段，不得虚构结果）。

判定：可答

**2.2.3 异步工作完成后如何通知 Leader？**

答案：只在该 work unit 达到耐久终态结算后，runtime 向 Leader 发一次 `[team-work-settled requestToken=<token>]` 唤醒；它是唤醒提示，不是结算事实、不承载结果，正文只指向 `team_collect` 与目标成员。同步工作不发该通知。

依据：`docs/design/26-lifecycle-and-control.md:79`（完成通知的定义与边界）；`docs/design/04-decision-register.md:233`（T7 #15：只有 async work unit 在 durable terminal settlement 后才产生 completion notification，runtime 自动唤醒 Leader）；`docs/design/26-lifecycle-and-control.md:114`（同步不产生完成通知）。

判定：可答

**2.2.4 Leader 如何在后续对话轮次获取结果？**

答案：用 `team_collect` 按**同一个 request token** 批量读回；它只读、不写不投递，对每个 token 报 `running` 或终态 `memberResult`，批量上限 64 个 token；耐久结果能活过重启，因此不依赖原 turn 或通知到达。

依据：`docs/design/22-capabilities-and-tool-io.md:246`（collect 的读端语义、只读、64 上限）；`docs/design/26-lifecycle-and-control.md:91-101`（两种读态与诊断码）；`docs/design/22-capabilities-and-tool-io.md:242`（同一 token、跨重启）。

判定：可答

**2.2.5 异步任务的接收回执是否等于最终执行结果？**

答案：不等于。回执只证明 Phase A 耐久准入已提交（`workStatus: 'admitted'`、`settled: false`），不含结果；最终结果只能从 `team_collect` 的持久化 `memberResult` 读出，且 `settled: true` 单独从不映射为成功。

依据：`docs/design/26-lifecycle-and-control.md:118-120`；`docs/design/26-lifecycle-and-control.md:73-75`（`settled` 从不蕴含 `succeeded`）；`docs/design/04-decision-register.md:224`。

判定：可答

**2.2 必测场景：Leader 向 A1 异步委派长研究；A1 未完成时 Leader 处理其他工作；随后 A1 完成。**

- **Leader 是否必须一直等待 A1？** 答案：不必须。异步在耐久准入后立即返回收据，工作单元在 Team runtime 分离执行，调用方信号不再取消它，调用者 turn 可结束。
  依据：`docs/design/22-capabilities-and-tool-io.md:242`；`docs/design/26-lifecycle-and-control.md:121`。判定：可答
- **Leader 如何知道 A1 已经完成？** 答案：收到 `[team-work-settled requestToken=<token>]` 唤醒；它只是提示，真相是耐久结算事实。
  依据：`docs/design/26-lifecycle-and-control.md:79`；`docs/design/04-decision-register.md:233`。判定：可答
- **Leader 如何取得 A1 的最终结果？** 答案：用同一 token 调 `team_collect`，读终态 `memberResult`（或 `running`）。
  依据：`docs/design/22-capabilities-and-tool-io.md:246`；`docs/design/26-lifecycle-and-control.md:97-101`。判定：可答
- **如果 Leader 已经进入新的对话轮次，是否还能跟进 A1？** 答案：能。token 与结果耐久、跨重启；`team_collect` 是纯读，不依赖旧 turn 在场。对照面：重启后的**复审唤醒**不会自动重投，恢复是人工重发（`docs/design/26-lifecycle-and-control.md:466-468`），但工作结果本身仍按 token 可读。
  依据：`docs/design/22-capabilities-and-tool-io.md:242`（结果活过重启）；`docs/design/26-lifecycle-and-control.md:123`（结果只通过 collect 读）；`docs/design/26-lifecycle-and-control.md:466`（重启恢复人工）。判定：可答

#### 2.3 生命周期

**完整状态与允许转换**

五态闭集：CREATED / RUNNING / SETTLED / ARCHIVED / DISPOSED。9 条合法边：CREATED→RUNNING、SETTLED→RUNNING（ADMIT_WORK）；RUNNING→SETTLED（SETTLE）；SETTLED→ARCHIVED（ARCHIVE）；ARCHIVED→SETTLED（RESTORE）；CREATED/RUNNING/SETTLED/ARCHIVED→DISPOSED（DISPOSE，四条）。RUNNING→ARCHIVED、ARCHIVED→RUNNING、DISPOSED→任何均不存在；从 DISPOSED 出发抛 `TERMINAL_STATE`，其余非法边抛 `ILLEGAL_TRANSITION`。

依据：`docs/design/26-lifecycle-and-control.md:11-13`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2026-2050`（冻结 FSM 图）。

判定：可答

**2.3.1 CREATED、RUNNING、SETTLED、ARCHIVED、DISPOSED 分别代表什么？**

答案：CREATED = 身份、绑定与创建配置已耐久提交，但尚未进入第一个有效 work turn；RUNNING = 存在活动中的已准入执行/turn（描述逻辑工作活动，不要求把每个 micro-step 变成转换）；SETTLED = 当前已准入工作结束，保留 child Session、会话、身份并允许 follow-up，live Agent 可能在也可能不在；ARCHIVED = 退出主要活跃工作集，但保留 instanceId、成员史、child Session/transcript、上下文与恢复能力，UI 可折叠不可删除；DISPOSED = 终态，不可恢复、不可接新工作、不再被当作可恢复运行时实体，但历史 Session/Trajectory 与 Team 台账仍可读。

依据：`docs/design/26-lifecycle-and-control.md:21-23`、`:29-33`、`:39`、`:47`、`:55`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2051-2097`（§29.1–§29.5 逐态原文）。

判定：可答

**2.3.2 Archive 是否意味着立即丢弃成员历史？**

答案：不。归档保留 instanceId、成员史、child Session / transcript、上下文与恢复能力；默认 UI 可折叠但不可删除。归档丢的是"能不能产生新工作"，不是历史或曾经授过的权限。

依据：`docs/design/26-lifecycle-and-control.md:47`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2073-2085`（§29.4 保留清单）。

判定：可答

**2.3.3 Restore 是否自动开始执行？**

答案：不。RESTORE 只把 ARCHIVED 恢复为 SETTLED，只恢复耐久可用性；不得调模型、发 prompt、起 turn、为恢复创建/恢复 live Agent 驻留，也不得直接回 RUNNING。

依据：`docs/design/26-lifecycle-and-control.md:49`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2132-2150`（§30.2 的禁止清单）。

判定：可答

**2.3.4 Restore 和 Resume 有什么区别？**

答案：Restore 是 Team 自己的生命周期边 `ARCHIVED→SETTLED`，只恢复耐久可用性、不执行；Resume 不是生命周期操作，而是"有新 work 被准入"时的执行路径：`SETTLED` 先确保 child Agent residency（冷则 resume），再交付/准入工作并进入 `RUNNING`。冻结设计原文写死"因此 Restore 与 Resume 是两个不同动作"，且 Restore 绝不复用宿主 `agents.resume`。

依据：`docs/design/26-lifecycle-and-control.md:49`（Restore 不得复用 `agents.resume`）；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2152-2166`（§30.3 Resume / new work 的步骤与"两个不同动作"裁决句）；`docs/design/26-lifecycle-and-control.md:39`（驻留被回收后下一次工作走冷恢复再准入）。

判定：弱（原始冻结文档有裁决，但中心文档 26 未承载 §30.3，只承载了 Restore 禁 `agents.resume` 一句；见缺陷 D1）

**2.3.5 Dispose 是否允许恢复？**

答案：不允许。DISPOSED 是终态，任何从 DISPOSED 出发的转换在规则层被拒（`TERMINAL_STATE`），不可恢复、不可接新工作；历史仍可读属于同一动作的另一半，不是恢复通道。

依据：`docs/design/26-lifecycle-and-control.md:55`、`:13`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2087-2097`（§29.5 终态清单）。

判定：可答

**2.3.6 Agent 运行时资源被释放后，Member 是否仍然存在？**

答案：存在。生命周期与驻留是两个独立维度：SETTLED 的耐久实例可以失去 live Agent 驻留而不改变 lifecycle；下一次工作走冷恢复再准入，这条路径不产生额外生命周期状态。DISPOSED 释放运行时实体后，`MemberInstance` 的耐久记录与历史仍在（不可恢复、不再接工作）。

依据：`docs/design/26-lifecycle-and-control.md:15`、`:39`、`:55`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2184-2208`（§31：lifecycle != residency）。

判定：可答

**2.3.7 已有 Member 如何恢复原有会话上下文？**

答案：靠耐久 child Session：同一 `instanceId` 的 `childSessionId` 首次绑定后永不改指；驻留被回收后，下一次准入先 cold resume Agent、rehydrate Team 运行时，再 admit work，继续原 child Session 与身份，而不是新建实例或替换会话。

依据：`docs/design/26-lifecycle-and-control.md:39`；`docs/design/20-object-model.md:125`（child Session 永不改指）；`docs/design/05-product-definition.md:183`（持久实例不变量）；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2184-2208`。

判定：可答

**2.3 必测场景：A1 已 SETTLED，系统释放其运行时 Agent，Leader 再次向 A1 委派工作。**

- **A1 是否仍然是原来的 Member？** 答案：是。身份是 `(rootSessionId, instanceId)`，`childSessionId` 不改指，驻留变化不改生命周期状态。
  依据：`docs/design/20-object-model.md:113`、`:125`；`docs/design/26-lifecycle-and-control.md:15`。判定：可答
- **是否需要新建 Member Instance？** 答案：不需要。对已有 `instanceId` 的委派走 SETTLED→RUNNING 的 ADMIT_WORK；新建实例只发生在 `fresh_per_delegation` 等建实例策略下。
  依据：`docs/design/26-lifecycle-and-control.md:13`、`:366`；`docs/design/05-product-definition.md:183`。判定：可答
- **是否应当恢复原有会话上下文？** 答案：应当。冷恢复重新建立 Agent 驻留后继续原 child Session，读回原会话与身份历史；这是默认持久语义，禁止换成新会话。
  依据：`docs/design/26-lifecycle-and-control.md:39`；`docs/design/05-product-definition.md:183`；`docs/design/20-object-model.md:125`。判定：可答

#### 2.4 通信与信息隔离

**2.4.1 Leader 能否向 Member 发送消息？**

答案：能。`team_send_message` 以 `recipientInstanceId` + `body` 投递，Leader 调用走 direct 路径；发送不授予以来源会话的 live 读取权。

依据：`docs/design/22-capabilities-and-tool-io.md:211`；`docs/design/20-object-model.md:292`（Leader → 直投）；`docs/design/26-lifecycle-and-control.md:380`（发送消息：Leader 或成员，生命周期不变）。

判定：可答

**2.4.2 Member 能否向 Leader 汇报？**

答案：能。成员→Leader 的上行协调从不中介，走直投；另有 `team_report_progress` 作为进度上报（只作遥测，不是工作流权威）。

依据：`docs/design/20-object-model.md:292`（"成员 → Leader → 直投（上行协调从不中介）"）；`docs/design/22-capabilities-and-tool-io.md:211-212`；`docs/design/26-lifecycle-and-control.md:381`（进度属于活动面、不推进生命周期）。

判定：可答

**2.4.3 Member 之间能否显式传递信息？**

答案：能，但默认经 Leader 中介。成员→另一成员只有在**发送者本人**最高 generation 的实例级 autonomy overlay **严格**携带 `values.messagingPeerDirect === true` 时才直投；否则走 Leader（`deliveredToInstanceId = LEADER_INSTANCE_ID`，原因码 `member-to-member-default-mediation`）。授予按发送者算、只认最高代；缺失或畸形 fail closed；信封 / 配额 / 权限拒绝在投递计划之前发生，权威压过中介。中介只改路径，不改意图收件人。

依据：`docs/design/20-object-model.md:292-294`；`dev/agent-workflow/evidence/P6-T3/findings.md:52-77`（四类路径判定逐条原文）、`:64-77`（按发送者最高代、低代不算、更高代无键即撤销）、`:78-83`（Authority ALWAYS beats mediation）；`dev/agent-workflow/SESSION_ROUTER_LOG.md:610-612`（R41/P6-T3 轮落定）。

判定：可答（20 §3.7.1 与 findings 三句均实读命中：默认中介、授予按发送者最高代、权威压过中介；无行号偏差）

**2.4.4 Member 是否默认继承 Leader 的完整历史？**

答案：不。成员初始 model-facing context 只来自模板 persona、本次激活提示、显式附上的上下文与必要的结构性团队身份；默认不继承 Leader 的完整 transcript。

依据：`docs/design/20-object-model.md:281`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1676-1697`（§22.1 默认来源与四项不自动继承，不变量 #58）；`docs/design/05-product-definition.md:176`。

判定：可答

**2.4.5 Member 是否默认继承其他 Member 的完整历史？**

答案：不。默认不继承 sibling transcript、其他 group transcript、其他 `MemberInstance` 的上下文；不存在"读一下隔壁日志"的隐式通道。

依据：`docs/design/20-object-model.md:281-282`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1676-1697`（不变量 #58/#59）。

判定：可答

**2.4.6 如何实现显式信息共享？**

答案：只经显式 relay / context attachment / message：Leader 或成员可用消息把必要信息作为普通输入投递给目标；`Start Team from Here` 是一次性冻结 handoff，只给新 Team 起点快照、不授予对来源会话的 live retrieval。显式共享是一条显式通道，不是持久的历史访问权。

依据：`docs/design/20-object-model.md:282-283`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1699-1708`（default isolate / explicitly share when needed）、`:1815-1817`（收到 relay 不授予共享历史权限）；`docs/design/22-capabilities-and-tool-io.md:211`。

判定：可答

**2.4.7 是否要求完整的信息流安全？**

答案：不要求。产品的隔离目标是文件系统/工作区、工具/权限、默认上下文，不是完整信息流安全系统；Team plugin 不分析自然语言是否"泄露 sibling 信息"，也不承诺强制 noninterference。

依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1710-1722`（§22.3：三项隔离目标 + 不是完整信息流安全系统 + Leader 可主动转告）；`docs/design/05-product-definition.md:176`（产品不承诺强制信息不干扰）。

判定：可答

**2.4 必测场景：A1、B1 各研究一个方向；Leader 已知 A1 结果，决定发给 B1。**

- **B1 是否能自动读取 A1 的完整历史？** 答案：不能。默认 context 隔离，且收到一条 relay 不授予对来源会话的 live 读/搜能力。
  依据：`docs/design/20-object-model.md:281-282`、`:294`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1815-1817`。判定：可答
- **Leader 能否主动向 B1 分享 A1 的研究结论？** 答案：能。Leader 可用 `team_send_message` 把结论作为显式 message 投递给 B1；冻结原文明确允许"Leader 已经知道多个路线时，可以主动把 B 的结果告诉 A"。
  依据：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1722`；`docs/design/20-object-model.md:282`；`docs/design/22-capabilities-and-tool-io.md:211`。判定：可答
- **显式分享和默认继承历史有什么区别？** 答案：显式分享是把一段材料作为普通输入投递，只影响被投递的这次上下文，不产生持续读取权、不改身份、不复制 A1 的整个会话；默认继承则是成员启动时自动获得他人 transcript，设计明确禁止。两者一个是显式、一次性、按内容的通道，一个是默认、整体、持续的上下文来源。
  依据：`docs/design/20-object-model.md:281-283`、`:294`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1699-1708`、`:1815-1817`。判定：可答

#### 2.5 工作空间

**2.5.1 Member 是否具有独立工作环境？**

答案：有逐成员的 `workspace` 创建期配置与逐成员的受治文件/工具面，但不是"默认自动分配独立目录"：`workspace` 在创建期可变、首次进入 RUNNING 后冻结；未声明时继承 `TeamSession.defaultWorkspace`。工作区不是团队身份的一部分。

依据：`docs/design/20-object-model.md:142`（`workspace` = creation-mutable、首次 RUNNING 后冻结）；`docs/design/20-object-model.md:133`（未声明按 inherit 取 `TeamSession.defaultWorkspace`）；`docs/design/05-product-definition.md:175-176`（工作区不是团队身份；隔离目标是文件系统/工具/默认上下文）；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1603-1614`（§21.2 默认与继承规则）。

判定：可答

**2.5.2 同一 Template 创建的不同 Instance 是否可以使用不同工作空间？**

答案：可以。`workspace` 是逐实例的创建期配置（不是模板身份、不是团队身份），不同 `MemberInstance` 可在创建时给不同工作区；身份只由 `(rootSessionId, instanceId)` 决定，工作区变更（RUNNING 前）不产生新身份。

依据：`docs/design/20-object-model.md:142`；`docs/design/20-object-model.md:113`（cwd/workspace 变更不产生新 TeamSession、不产生新成员身份）；`docs/design/04-decision-register.md:97`（T1 #10：workspace 不是身份）；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1603-1614`。

判定：可答

**2.5.3 工作空间是否决定 Team 身份？**

答案：不决定。Team 身份锚在 `TeamSessionId = RootSessionId`，成员身份锚在 `(rootSessionId, instanceId)`；文件路径、workspace、cwd、displayName 都不是蓝图或团队身份。

依据：`docs/design/20-object-model.md:111`、`:113`、`:105`；`docs/design/04-decision-register.md:97`；`docs/design/05-product-definition.md:175`。

判定：可答

**2.5.4 不同 Member 的工作空间是否默认共享？**

答案：设计里没有"共享工作空间"这个对象，也没有为每个成员自动生成独立根目录的裁决。唯一的工作区规则是逐成员创建期配置、未声明时继承 `TeamSession.defaultWorkspace`；因此未声明 workspace 的多个成员会落在同一个默认目录（默认同路径），要隔离必须显式给不同 workspace。中心文档 `05` 的"默认隔离"总括句与这条继承规则并读会得到相反直觉，需按"隔离=上下文/受治工具面，工作区路径默认为团队默认"读。

依据：`docs/design/20-object-model.md:133`（inherit `TeamSession.defaultWorkspace`）；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1603-1614`（默认 creation-mutable / 未指定继承）；`docs/design/05-product-definition.md:175-176`（"默认隔离"与"隔离目标是文件系统"）；`docs/design/27-execution-plane.md:167`（workspace/scratch 不按 Team 作用域隔离，`NOT_WIRED`，为实现面披露）。

判定：弱（继承规则可答；"默认共享/默认隔离"两处表述未统一，见缺陷 D6）

### §B 中心文档缺陷清单

只列两侧实读核对过的条目；每条给出当前文本、缺陷类型、一句话修法、对应原始文档行号，以及本节实际执行的核对方式。

**D1 `docs/design/26-lifecycle-and-control.md:49`（§1.4 退出条件）**

- 当前文本："退出条件：RESTORE 只恢复耐久可用性，回到 SETTLED，绝不直接回 RUNNING，也不调用模型、不发 prompt、不起 turn（Architecture §30.2 `:2132-2150`；`operations.ts:96`）。"
- 缺陷类型：遗漏。
- 说明：冻结 Architecture 的 §30 标题就是"Archive、Restore、Resume、Dispose"，§30.3 专门给出 Resume / new work 的四步并写死"因此 Restore 与 Resume 是两个不同动作"；`26` 只承载 Restore（引 §30.2）与 Dispose，全卷没有 §30.3 的落点，2.3.4 只能靠读者自行拼合。按验收一票否决项"Restore、Resume、Dispose 的语义混淆"，这是中心文档侧最硬的一处缺口。
- 修法：在 `26` §1 增"1.6 Resume / new work"一段，逐字承载"SETTLED → ensure child Agent residency (resume if cold) → deliver/admit work → RUNNING；Restore 与 Resume 是两个不同动作"，并在 §8 表"续接工作"行注明 Resume 不是生命周期操作。
- 对应原始文档：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2101`（§30 标题含 Resume）、`:2152-2166`（§30.3 全文）、`:68`（旧语义对照行：`ARCHIVED -> Restore -> SETTLED`；新 work 才 Resume/activate -> RUNNING）。
- 核对方式：`sed -n '2152,2166p'` 实读原文；`grep -n "Resume" docs/design/26-lifecycle-and-control.md` 只命中 `:49` 的 `agents.resume` 与 `:459` 的 `crash-resume`，无 §30.3 内容。

**D2 `docs/design/26-lifecycle-and-control.md:11`（§1 首段）**

- 当前文本："冻结状态图只承认 9 条有向边（`packages/domain/lifecycle/src/operations.ts:8-13`），操作词汇为 ADMIT_WORK / SETTLE / ARCHIVE / RESTORE / DISPOSE（`operations.ts:45-56`），状态值闭集与逐态注释在 `packages/contracts/src/dto/member-instance-record.ts:69-99`。"
- 缺陷类型：载体错位／把实现细节当产品裁决。
- 说明：句子的主语是"冻结状态图"，但全部依据都是实现文件；`docs/design/CANON.md:30` 明文写"代码这样做，所以设计如此"是禁止推理、代码只是证据。冻结 FSM 本身在 Architecture §29 有原文图与逐态定义，中心卷却把它锚在 `operations.ts` / DTO 上，正好落进验收通过条件 8"不存在用技术实现描述代替产品行为定义"。
- 修法：状态闭集与 9 条边改引 `Architecture:2026-2097`（§29 图与 §29.1–§29.5）；`operations.ts` / DTO 只保留为"实现落点"，并标明"实现与冻结图一致"是核对结论、不是裁决来源。
- 对应原始文档：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2026-2097`（§29 完整 FSM 图与逐态定义）。
- 核对方式：`sed -n '2026,2050p'` 与 `:2051-2097` 实读 FSM 图与五态；`sed -n '30p' docs/design/CANON.md` 实读禁止推理条款。

**D3 `docs/design/04-decision-register.md:491`（§6 覆盖缺口表第 3 行）**

- 当前文本："`wait_agent` 卸载与重启后 pending 卡重建已在 `docs/design/26-lifecycle-and-control.md:464-470`（§10.2、§10.3）登记为缺口本身，裁决仍等 owner（§3 第 19、20 项）。"
- 缺陷类型：行号引错。
- 说明：`26:464` 是 §10.1"重启之后：人工重发"的标题，`464-468` 讲的是复审唤醒不重投；§10.2"重启后 pending 问题卡重建"在 `470-472`，§10.3"`wait_agent` 在工具面变化时被卸载"在 `474-476`。所引 `464-470` 只覆盖到 §10.2 标题，恰好漏掉两条缺口的正文。
- 修法：把引号改为 `docs/design/26-lifecycle-and-control.md:470-476`。
- 对应原始文档：`docs/design/26-lifecycle-and-control.md:470-476`（两条缺口各自的正文）。
- 核对方式：`grep -n "" docs/design/26-lifecycle-and-control.md | sed -n '455,485p'` 逐行编号实读，确认 470/474 两个标题与 472/476 两段正文。

**D4 `docs/design/04-decision-register.md:222`（T7 #4）与 `docs/design/26-lifecycle-and-control.md:107`**

- 当前文本：`04:222` 把"模型面委派缺省为异步"的出处写成 "`packages/tools/src/tools.ts:714`、`:781`（逐字「2026-09-27 user ruling (supersedes CCR-1 on the model surface)」）；`docs/design/26-lifecycle-and-control.md:107`"；`26:107` 同样以 "`packages/tools/src/tools.ts:714-717`，紧邻注释写明…" 作为裁决证据。
- 缺陷类型：载体错位（把代码注释当 owner 裁决的唯一出处）。
- 说明：该裁决的真实记录在只追加执行日志里，逐字含日期、裁决内容、取代对象与授权范围；登记卷却把代码注释当主证，把执行日志漏掉。结果是一条 owner 裁决在中心文档集里无法回溯到决策记录，只能回溯到实现。这不是"代码能不能作旁证"的问题，而是"裁决的时间与文本应由谁承载"。
- 修法：两处出处补 `dev/agent-workflow/SESSION_ROUTER_LOG.md:4053-4056`（`:4056` 为裁决正文），`tools.ts` 降为机制落点。
- 对应原始文档：`dev/agent-workflow/SESSION_ROUTER_LOG.md:4053`（条目"2026-09-27 — async-default 工具契约轮"）、`:4056`（"裁决记录（2026-09-27 用户裁决）"逐字含 MODEL-FACING 面默认异步、`async:false` 才同步、取代 CCR-1 模型面默认）。
- 核对方式：`grep -n "2026-09-27" dev/agent-workflow/SESSION_ROUTER_LOG.md` 定位条目，再读 `:4053-4057`；`grep -n "模型面委派缺省为异步\|异步收据只含" docs/design/04-decision-register.md` 定位 T7 #4/#6。

**D5 `docs/design/26-lifecycle-and-control.md:365`（§8 总表"委派首批工作"行）**

- 当前文本："| 委派首批工作 | CREATED / SETTLED | RUNNING | Leader（`team_delegate`） |"
- 缺陷类型：遗漏。
- 说明：`team_delegate` 的必填形态允许 `delegationTemplateId`（没有既有实例），操作手册也写它可 "create a member and delegate"；但 §8 这张自称"动作 × 前置状态 × 后置状态 × 谁有权"的总表没有"创建并委派"这一行，"委派首批工作"的前置状态只列 CREATED/SETTLED，读者会得出"必须先有实例才能 delegate"的相反结论。表本身声明是总表，缺行即语义缺口。
- 修法：在 §8 增一行"创建并委派（`delegationTemplateId` 形态）｜无实例｜CREATED→RUNNING｜Leader（`team_delegate`）"，或在该行前置状态补"无实例（模板形态先建后委派）"。
- 对应原始文档：`docs/design/22-capabilities-and-tool-io.md:208`（`team_delegate` 允许恰好一个 `delegationTemplateId` / `delegationInstanceId`）；`.agents/skills/team-leader-operations/SKILL.md:42`（"create a member and delegate, OR delegate to an existing instance"）；`docs/design/26-lifecycle-and-control.md:363`（"创建并激活成员｜无实例｜CREATED"）。
- 核对方式：`sed -n '208p' docs/design/22-capabilities-and-tool-io.md`、`:42p` 操作手册、`:362-367p` §8 表头与六行逐行比对。

**D6 `docs/design/05-product-definition.md:175-176`（§10.5）**

- 当前文本：标题"**10.5 工作区与上下文：默认隔离，共享必须显式。**"；正文"隔离的目标是文件系统、工具/权限与默认上下文，不是信息流安全系统。"
- 缺陷类型：过强肯定／自相矛盾（与同集的工作区继承规则并读会得出相反答案）。
- 说明：`20:133` 明确"`workspace` 未声明时按 `inherit` 取 `TeamSession.defaultWorkspace`"，Architecture §21.2 同文；因此未声明工作区的多个成员默认落同一目录，并不存在"默认隔离的文件系统根"。`05` 的"默认隔离"总括句没有把工作区路径排除在外，读者按 2.5.4 会得出"默认共享"或"默认隔离"两种相反结论。这不是措辞小节：工作空间是否默认共享正是本卷 2.5 的问题。
- 修法：把该句改为"默认隔离指默认上下文与受治工具/权限面；`workspace` 是逐成员创建期配置，未声明时继承 `TeamSession.defaultWorkspace`，不自动生成独立根目录"。
- 对应原始文档：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1603-1614`（§21.2：creation-mutable / immutable after first RUNNING / 未指定继承 `TeamSession.defaultWorkspace`）、`:1715`（隔离目标含 filesystem/workspace isolation 的原则句）。
- 核对方式：`sed -n '1603,1614p'` 与 `:1715p` 实读；`sed -n '175,176p' docs/design/05-product-definition.md` 与 `grep -n "" docs/design/20-object-model.md | sed -n '133p'` 两侧对照。

**D7 `docs/design/05-product-definition.md:100`（§6 旅程第 5 步）**

- 当前文本："`team_delegate` / `team_follow_up` 默认**异步**，返回 `admitted` 而非结果；…"
- 缺陷类型：过强肯定／字段混淆。
- 说明：`22` 的工具表把结果 `status` 统一列为 `executed`，`admitted` 是 effect 里的 `workStatus`（`22:242`："effect 携带 `workStatus: 'admitted'`、`settled: false`、没有结果"）。`05` 把"返回 `admitted`"写成返回值本身，读者会以为工具 `status` 是 `admitted`；2.2.2 要的正是"初始返回值代表什么"，这处简写会把收据的字段层级读错。
- 修法：改为"返回 `status: 'executed'` 的收据，effect 内 `workStatus: 'admitted'`、`settled: false`、无结果字段"。
- 对应原始文档：`docs/design/22-capabilities-and-tool-io.md:202-208`（结果 `status` 列）、`:242`（effect 的 workStatus）；`docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md:204-235`（CCR-2 收据内容，`26:118` 转引）。
- 核对方式：`sed -n '100p' docs/design/05-product-definition.md`；`sed -n '202,210p'` 与 `:242p` `docs/design/22-capabilities-and-tool-io.md` 三处并读。

缺陷条数：7。最严重三条：D1（Restore/Resume 裁决缺失，直接命中一票否决项）、D2（用实现文件定义"冻结状态图"，违反通过条件 8 与 CANON §0.5）、D4（owner 裁决的唯一出处被写成代码注释，2.2 的默认异步语义无法回溯到决策记录）。

### §C 证据边界

1. 实读范围：`docs/review/dsh-agent-team-doc-test.md`（总要求 `:1-22`、第二部分 `:72-165`、验收 `:426-464`）；`docs/design/26-lifecycle-and-control.md` 全文 592 行；`docs/design/20-object-model.md` 全文 414 行；`docs/design/04-decision-register.md` 的 T1 #10、T3 #13、T7 #1/#4/#6/#15、§5、§6（中段 T2/T4/T5 等未逐行通读）；`docs/design/22-capabilities-and-tool-io.md` §6.2–§6.5（`:200-246`）；`docs/design/05-product-definition.md` §6–§10.6（`:80-200`）；`docs/design/27-execution-plane.md` 的 §3.3 与 workspace 两行（`:155-172`）；`docs/design/CANON.md:30`；`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md` 的 §11.2–§11.3、§21.2、§22.1–§22.3、§24.1–§24.3、§29–§31（`:855-885`、`:1603-1614`、`:1676-1722`、`:1788-1817`、`:2026-2208`）；`dev/agent-workflow/evidence/P6-T3/findings.md:41-100`；`dev/agent-workflow/SESSION_ROUTER_LOG.md:3945-4090`（仅定位 2026-09-27 条目与 `:4053-4056` 裁决）；`.agents/skills/team-leader-operations/SKILL.md:40-43`。

2. 未读或不作证据：`docs/design/28-persistence-and-authority.md`、`21-blueprint-language.md`、`23-permission-layers.md`、`24-blueprint-permission-computation.md`、`25-single-call-permission.md`、`29-remote-and-ui.md`、`30-host-seams.md`、`40`/`41` 未通读；`docs/design/10`–`12`、`00`–`03` 未逐行读。凡本卷引用它们之外的机制，均由 `20`/`22`/`26` 的转引句支撑，不自行补读代码。

3. 不做的事：未运行测试、未做 git 操作、未修改 `docs/**`、未读实现源码来反推语义；`operations.ts`、`tools.ts`、`notification.ts` 等只出现在被引用文本的原样转引中，正文判断不依赖其内容。`27:167` 的 `NOT_WIRED` 只作为"实现面披露"引用，不用于回答设计语义。

4. 引用纪律：本卷所有 `path:line` 均在写入前用 `sed -n 'A,Bp'` 或 `grep -n ""` 实读确认；`20` §3.7.1 对 `findings.md:52-77` 的引用已逐行核对（`:52` 节标题、`:58-77` 四条判定、`:64-77` 授予与中介、`:78-83` 权威压过中介），三句关键语义均有对应原文，未见行号偏差。

5. 判定口径：`可答` = 中心文档有唯一、直接可引的裁决句；`弱` = 原始冻结文档有裁决但中心文档只承载一半/需多处拼合，或两处中心表述并读有歧义；`缺` = 中心文档与原始文档均无裁决（本卷 0 条）；`冲突` = 两处裁决对同一问题给出相反结论且无法按"最晚者胜"消解（本卷 0 条；D6 属表述歧义，未升格为冲突）。

## 第四部分 配置与系统边界（15 分）——答题卷

范围：`docs/review/dsh-agent-team-doc-test.md:275-309`（4.1 五问、4.2 两份清单 + 一问答、4.3 五问，共 13 个可判定项）。
判据来源：只读 `docs/**` 文本，不读实现、不跑测试。每条行号在写入前用 `sed -n 'A,Bp'` 逐行复核；`docs/design/` 为唯一权威设计集，逐主题日期台账 = `docs/design/04-decision-register.md`，同题按「最晚决策为准」。
本卷中的「当前裁决」一律指该台账与本设计集当下的陈述，不指代码在跑什么。

### §A 逐题答案

#### 4.1 Blueprint 与运行时配置

##### 4.1.1 Blueprint 在什么时候确定？

**答案**：蓝图在创建团队时一次确定——源文档先经「解析 → 规范化 → 算内容哈希 → 存不可变快照」流水线，TeamSession 只绑定 `{blueprintId, revision, contentHash}` 三元组，创建前的 preflight 在任何耐久写之前完成，绑定之后蓝图内容不再进入该团队。

**依据**：
- `docs/design/20-object-model.md:32`：落点是「文档文本 → 解析 → 规范化 → hash → 快照 ref」。
- `docs/design/20-object-model.md:137-138`：解析后的 `TeamBlueprint` 整棵对象深冻结、快照引用为三元组，两者模式均为 `immutable`。
- `docs/design/20-object-model.md:139`：`TeamSession.blueprint` 是 `tighten-only`，「只允许同一 `blueprintId` 的 revision 修复，不可换蓝图」。
- `docs/design/20-object-model.md:215`：创建前先过 `enforceCreationPreflight`，失败时「no TeamSession record, no binding row, no leader mint, no fact row」。
- `docs/design/05-product-definition.md:148`：「恰好绑定一份不可变蓝图快照」。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:298-306`（TeamBlueprint「不是某次运行」）、`:582-593`（TeamSession 绑定单一 revision）。

**判定**：可答

##### 4.1.2 既有 Team 是否自动继承新版 Blueprint？

**答案**：不自动继承——发布新 revision 只让「新 Team」可用新 revision，既有 TeamSession 仍绑旧 revision；唯一例外是同一 `blueprintId` 的 revision 修复通道，它显式、窄，且不是自动传播。

**依据**：
- `docs/design/20-object-model.md:148`：「已绑定该 revision 的 TeamSession 不会因此改变」。
- `docs/design/20-object-model.md:158`：矩阵行「发布新 revision → 仍绑旧 revision / 不受影响 / 否；新 Team 才可用新 revision」。
- `docs/design/20-object-model.md:149`：原地换蓝图被禁止，代码只留「同 `blueprintId` 修复」的窄路，且该文本自称「是修复通道，不是 rebind 语义」。
- `docs/design/05-product-definition.md:42`：蓝图热升级 / rebind 在拒绝清单里。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:423-433`（既有 Team 保留旧 rev）、`:628-643`（不得原地替换）。

**判定**：可答

##### 4.1.3 哪些配置可以在运行时发生变化？

**答案**：运行期可变面被拆成互不越界的几类——`model`（仅在安全 request/step 边界）、tools / permissions / skills / MCP（只影响未来操作）、`lifecycle`（按合法边迁移）、`activityVersion`（CAS 版本号）、PolicyState 与蓝图之外的派生记录；蓝图内容、快照三元组、成员身份、`childSessionId`、以及到达冻结时点后的创建期配置（`workspace` 首次 RUNNING 后、`contextPolicy` 创建后、`label`/`groupId` 提交后）不可变。

**依据**：
- `docs/design/20-object-model.md:144`：`model` 属 `turn/step-mutable`，边界生效且 in-flight request 不变；tools / permissions / skills / MCP 属 `runtime-mutable-for-future-operations`，且「不得事后把已执行的 tool call 判成未授权」。
- `docs/design/20-object-model.md:139-142`：绑定 `tighten-only`、身份与 `childSessionId` 不可变、`workspace` 首次 RUNNING 后冻结、`contextPolicy` 创建后即冻结。
- `docs/design/05-product-definition.md:204`：策略状态「只治理运行时变更，不表示工作进度」。
- `docs/design/05-product-definition.md:259`：模型切换发生在安全请求 / 步骤边界，「团队不建立第二套模型调度器」。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1585-1600`（八种 mutation modes）、`:1607-1608`（workspace 两段）、`:1621-1626`（model）、`:1641-1665`（tools / permissions）。

**判定**：可答

##### 4.1.4 谁可以改变这些配置？

**答案**：按对象分层——生命周期只由 lifecycle authority 的 CAS 迁移；PolicyState 只由 user 或被授权的 leader 显式切换；治理覆盖只能经 7 个治理写方法的闭集（成员创建另有人类与 Leader 两类发起主体）；创建期配置在冻结时点后没有任何运行期写者。

**依据**：
- `docs/design/20-object-model.md:339-360`：对象 × 持有者 × 谁能改的三列为「无人（创建时冻结）」「lifecycle authority（CAS）」「治理写路径」等，并说明「谁能改=无人」指对象模型层无变更语义。
- `docs/design/20-object-model.md:223`：成员创建「在对象模型上只由两类主体发起：人类（`human-ui`）或 Leader」。
- `docs/design/05-product-definition.md:204`：PolicyState 只由用户或被授权的 Leader 显式切换。
- `docs/design/29-remote-and-ui.md:141`：治理写入面是显式闭集，共 7 个方法（`override.set` / `override.reset` / `policyState.set` / `override.mutatePermission` / `intervention.act` / `team.resolveControl` / `compatibility.ack`）。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2895`（不变量 40）、`:1498-1516`（有效策略公式与人覆盖约束）。

**判定**：可答

##### 4.1.5 Template 默认值与 Instance 覆盖有什么区别？

**答案**：Template 默认值是该模板未来创建实例的初始配置来源，Instance 覆盖是该实例在求值后有效策略上的一次显式叠加；两者都是同一个有效策略公式的输入（不是「两层阶梯」），覆盖不能创造不存在的 capability、不能越过外部硬策略，且只影响该实例的未来操作。

**依据**：
- `docs/design/29-remote-and-ui.md:438`：「本 TeamSession 中从该 MemberTemplate 未来创建的新实例默认使用的 session-local override」，且必须显示 `Applies to future instances only.` / `Existing instances are not changed.`。
- `docs/design/22-capabilities-and-tool-io.md:143-147`：`deny` 是优先级序列里的普通值，不是单调收窄，更高层可合法放宽（含一次显式人类 override）。
- `docs/design/22-capabilities-and-tool-io.md:165-167`：外部硬事实在第二阶段求交，「任何 actor 都不能绕过」。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1498-1516`：`P_effective = P_externalHard ∩ P_capabilityExists ∩ P_TeamResolved`，六项输入同层求值。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1159-1181`（§20 Template Session Defaults）。
- 载体缺口：`docs/design/28-persistence-and-authority.md:138-143` 的 `overrides` 只有 {autonomy-overlay, human-override} × {team, instance} 四种状态，无 template 维度（见 §B 第 2 条）。

**判定**：弱（语义有裁决，但「只作用于未来创建实例」的耐久载体在设计集里没有定义；不能把 UI 一层的要求读成已落地的配置通道）

#### 4.2 Team 协调事实与 Agent 执行历史

##### 4.2.1 至少五种 Team 协调事实

**答案**：协调事实进 TeamDomain / TeamLedger，冻结清单给的是九类：Leader 把工作交给某实例、某实例向 Leader 报告结果、控制请求开启、控制裁决落定、成员生命周期变更、PolicyState 变更、警告确认、模型覆盖请求、进度 / 活动更新。

**依据**：
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1737-1751`（§23.1 九类逐条列举）。
- `docs/design/05-product-definition.md:302`：同九类的中文陈述，并要求它们进团队域与团队账本。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2896`（不变量 41：控制面耐久权威 = TeamDomain）。

**判定**：可答

##### 4.2.2 至少五种 Agent 第一人称执行事实

**答案**：第一人称事实进对应 Agent 的 DSH Session，冻结清单给的是五类：Agent 收到 relay 文本、Agent / 模型读到被注入的上下文、Agent 给出回答、Agent 调用工具、工具返回结果。

**依据**：
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1753-1763`（§23.2 五类逐条列举）。
- `docs/design/05-product-definition.md:302`：同一分法的中文陈述。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:2898`（不变量 43：Session 只承担第一人称耐久执行史）。

**判定**：可答

##### 4.2.3 为什么两者需要关联，但不能相互冒充

**答案**：两侧必须靠同一个 correlation 值（如 `messageId=M`）对上，因为团队域说明「协调上发生了什么」、成员会话说明「该 Agent 实际看到了什么」，这是两个不同问题的两个权威；不能互相冒充，是因为让会话事件充当团队时间序会伪造总序（不变量 44），让团队账本替 Agent 补写第一人称史会凭空造出「模型读过」的记录（不变量 42/43），故设计集禁止把两者合成一个 storage authority，也禁止新增团队专有的宿主会话事件词汇表。

**依据**：
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1726-1735`：「二者必须关联，但不能混成一个 storage authority」。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1765-1783`（§23.3）：TeamDomain 记 `TeamMessage messageId=M`，Member Session 记携带 `correlation=M` 的投递，并解释「这不是重复 authority」。
- `docs/design/05-product-definition.md:287-288`：禁止把多个 child 日志按时间戳合并伪造总序。
- `docs/design/05-product-definition.md:302`：同一裁决的中文陈述；`:303` 给出不变量 43、44 的锚点。
- `docs/design/03-rejected-designs.md:40-56`：被否决的 legacy「Team-specific DSH SessionEvent」设计及其否决理由（不变量 42）。

**判定**：可答

#### 4.3 Team 与 Workflow 的边界

##### 4.3.1 Team 是否是 DAG 工作流引擎？

**答案**：不是——产品自我定位是「Team mode」而非 workflow engine，拒绝清单明确排除 `WorkstreamInstance` / `WorkflowState`、DAG scheduler、自动工作流迁移与 router 驱动的自动激活。

**依据**：
- `docs/design/05-product-definition.md:13`：「不是一个 workflow engine」。
- `docs/design/05-product-definition.md:37-39`：拒绝项含 `formal WorkstreamInstance`/`WorkflowState`、`automatic workflow transition`、`DAG scheduler`、`router-driven automatic activation`。
- `docs/design/05-product-definition.md:18`：对照列写「一次对话里的若干 subagent；也不是一个 workflow 实例」。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:137-163`（避免膨胀成 workflow engine 的十六项拒绝清单）。

**判定**：可答

##### 4.3.2 Member Progress 是否自动构成 WorkflowState？

**答案**：不构成——Progress 是成员主动报告的结构化协调事实，不是权威工作流状态，冻结裁决逐条禁止它自动切换 PolicyState、自动激活审查者、自动归档成员、自动标记工作完成或推进 DAG。

**依据**：
- `docs/design/05-product-definition.md:218`：Progress「不是权威工作流状态」＋五个「不得自动」。
- `docs/design/26-lifecycle-and-control.md:545`：T7 #3 裁决，Activity 是遥测、Progress 是协调事实，「两者都不是 authoritative WorkflowState」。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1870-1905`（§26 五个「不得自动」的原句）。

**判定**：可答

##### 4.3.3 Member 报告完成是否自动触发其他 Member？

**答案**：不自动触发——报告完成只产生一次「尽力唤醒」的完成通知 `[team-work-settled requestToken=…]`，它不写状态、不留台账、不承载结果，目标联合当前只有 Leader 一项，且没有重投 / 确认 / 重试；不存在由完成事件驱动的成员激活链。

**依据**：
- `docs/design/26-lifecycle-and-control.md:79`：完成通知「是唤醒提示，不是结算事实、不是账本、不承载结果」。
- `docs/design/26-lifecycle-and-control.md:255`：投递端口「没有重投、没有确认、没有重试」「目标联合当前只有 Leader 一项」。
- `docs/design/26-lifecycle-and-control.md:592`：Team 触发的再激活只有三类引导信封，配套义务是「不得为此新增通用通知总线」。
- `docs/design/05-product-definition.md:218`：Progress 不得自动激活审查者 / 自动标记完成。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:1870-1905`。

**判定**：可答

##### 4.3.4 是否自动推断整个 Team 的任务完成状态？

**答案**：不推断——拒绝清单排除 `automatic task-completion inference`；TeamSession 没有 Member 式生命周期，它的「状态」是 admission state 而不是 FSM 完成态，「整个 Team 已完成」既无对象也无推断路径。

**依据**：
- `docs/design/05-product-definition.md:38`：拒绝项含 `automatic task-completion inference`。
- `docs/design/20-object-model.md:217`：`TeamSession`「没有 Member 式生命周期，所以它的『状态』不是 FSM 状态而是 admission state」。
- `docs/design/26-lifecycle-and-control.md:545`：不得「宣告 workstream 完成」。
- 原始出处：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:672-676`（admission state）、`:1870-1905`（§26）。

**判定**：可答

##### 4.3.5 一等公民 Task / WorkItem 是否已经被确定为当前版本的必需能力？

**答案**：设计集无裁决——没有任何一卷把一等公民 `Task` / `WorkItem` 写成当前版本的必需能力，也没有把它写进拒绝清单；能确定的只是它今天不是对象模型的一部分：工作单元没有自己的 durable 实体，也不是第五个核心对象，其身份是一次调用方给的 `requestToken`。

**依据**：
- 检索范围：`docs/design/*.md`（22 篇 + `README.md` + `CANON.md`）全文，检索词 `WorkItem`、`工作项`——**零命中**。
- `docs/design/20-object-model.md:241`：「对象模型里没有 `WorkUnit` 这个 durable 实体，也没有第五个核心对象」。
- `docs/design/05-product-definition.md:37`：拒绝清单排除的是 `formal WorkstreamInstance` 与 `WorkflowState`，未提 `Task` / `WorkItem`。
- 旁证（不构成裁决）：`docs/design/23-permission-layers.md:189` 的「一等公民」只用于权限层「判不了」的语义，与 Task 对象无关。

**判定**：缺（题面问「是否已被确定为必需能力」，设计集对此无裁决；只能报零命中，不得替 owner 补一条结论。「工作单元无 durable 对象」是另一条已裁事实，不等于否决未来的 Task 对象）

### §B 中心文档缺陷清单

只列两侧都核过的条目；宁可少列，不列假阳性。每条的行号都按写作时的文件内容复核。

#### B-1 `docs/design/05-product-definition.md:18` —— 单位表把 `MemberInstance` 标成「运行时」，与同篇「持久 MemberInstance」互斥

- **当前文本**：`| 单位 | TeamSession + TeamDomain（耐久）+ MemberInstance（运行时） |`（表格第三列是「不是」，所以这一格是产品自我定义）。
- **缺陷类型**：自相矛盾（同一篇内两个相反标签）。
- **一句话修复**：改成 `MemberInstance（耐久身份 + 运行时 Agent）`，把「耐久」与「运行时」并列而不是让它们互斥。
- **支持的原文档**：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md:767`「二者仍是完全不同的 persistent MemberInstance」；同篇 `:741-767` 的实例身份与持久化；`docs/design/05-product-definition.md:148`「零到多个持久 MemberInstance」；`docs/design/05-product-definition.md:182`「持久实例不变量」；`docs/design/20-object-model.md:69` `MemberInstanceRecordDto` 为耐久行。
- **如何核对过**：`sed -n '16,20p' docs/design/05-product-definition.md` 读表格本行；`sed -n '146,151p'` 与 `'180,184p'` 同篇读「持久 MemberInstance」；`sed -n '741,767p'` 读 Architecture 身份段；`grep -rn "MemberInstance（运行时）" docs/design/` 只命中 `:18`，确认不是别处的约定写法。

#### B-2 `docs/design/29-remote-and-ui.md:438` —— Template 的 Session defaults 说成「未来实例的 session-local override」，但设计集里没有承载它的覆盖作用域

- **当前文本**：`` `Session defaults` 的语义是「本 TeamSession 中从该 MemberTemplate **未来创建**的新实例默认使用的 session-local override」``。
- **缺陷类型**：载体错位 + 遗漏（把一条 UI 要求写成已存在配置通道的语义，未给作用域键，也未说明它与既有 team 作用域覆盖的行为差别）。
- **一句话修复**：在 `docs/design/28-persistence-and-authority.md` §2.5 增补 template-scoped 覆盖键（或把该句改写为「team 作用域的覆盖 + 仅对新建实例生效」，并显式说明既有实例的解析输入不变）。
- **支持的原文档**：`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md:1159-1181`（只给 UI 语义与两行必显文案）；`docs/design/28-persistence-and-authority.md:138-143`（`overrides` 刻意只有四种状态：{autonomy-overlay, human-override} × {team, instance}，键为 `governanceOverrideKey({kind, recordId, scope, rootSessionId, instanceId?})`）；`docs/design/29-remote-and-ui.md:106-112`（`override.get` 参数 `{teamSessionId, capability, scope?, targetInstanceId?}`，`override.set` 额外带 `value` 与 `actor`，全族无 `templateId`）；`docs/design/20-object-model.md:144`（这些覆盖的生效面是「既有成员的未来操作」）。
- **如何核对过**：`sed -n '436,440p' docs/design/29-remote-and-ui.md` 读整行（含状态列「证据不足」）；`sed -n '100,120p'` 与 `'139,143p'` 读 override 端点与 7 方法闭集；`sed -n '136,149p' docs/design/28-persistence-and-authority.md` 读 §2.5 全文（2.6 起于 :150）；`grep -c "template\|Template" docs/design/28-persistence-and-authority.md` = **0**，确认 28 里根本没有 template 维度的作用域；`grep -rn "session-local override" docs/design/` 只命中 `29:438`。

### §C 证据边界

- **只读边界**：本轮只读 `docs/**` 文本，未读实现、未跑测试、未做 git 操作、未改 `docs/**`；所有 `packages/**` 与 `dev/**` 行号仅作为文档原文的引用出现，未独立核实其代码语义。证据面因此是「文档对文档」的一致性判断，不是实现验证。
- **权威规则**：同题以最晚决策为准；`docs/design/`（22 篇）为唯一权威设计集，逐主题日期台账 = `docs/design/04-decision-register.md`；20260829 四份 `plans/finished` 只作原始出处与历史基线引用，凡设计集已重述处均并列引用，不单独立论。
- **零命中事实**（用于 4.3.5 与 B-2，均已实际执行）：`WorkItem` / `工作项` 在 `docs/design/*.md` 零命中；`template` / `Template` 在 `docs/design/28-persistence-and-authority.md` 零命中；`async` 在 20260829 Architecture 零命中（据此才可承认 `26-lifecycle-and-control.md:105`「§23–§31 无同步 / 异步委派语义」的断言）。
- **未激活状态的处理**：`docs/design/04-decision-register.md:93` 记 v5「仅形状；激活未发生」，`reviewRouting` 仍 DORMANT（PR #584 未合并）。§A 凡涉及 v5 评审官入口 / reviewRouting 的表述均按「启用时成立」处理，不写成已发货能力；本卷不据此判任何题「冲突」。
- **计数**：13 题 = 11 可答 + 1 弱（4.1.5）+ 1 缺（4.3.5）+ 0 冲突；§B 2 条（B-1 自相矛盾、B-2 载体错位 + 遗漏）。未列入 §B 的候选（如 `26-lifecycle-and-control.md:364`「Human UI 或 Leader（唯一两种来源）」与 `20-object-model.md:221` 的 v5 评审官入口）经核对不成立：后者是入口不同、发起主体仍为 human / Leader，故不作为缺陷上报。

## 第三部分（治理与权限模型）

## 第三部分（治理与权限模型）独立答卷

范围：`docs/review/dsh-agent-team-doc-test.md:166-271` 的 §3.1–§3.5，共 30 个问题项（§3.1 七问、§3.2 六问 + 三场景、§3.3 六问 + 一场景、§3.4 三问、§3.5 四问）。

依据约定：所有 `依据` 只取 `docs/design/` 内的中心集（入口 `docs/design/README.md`，引用格式 `docs/design/CANON.md` §1），行号逐条回读确认；不使用 `src/`、`packages/` 等实现文件作为依据。中心集没有的判词不补造：凡题干预设的分类在中心集不存在，答案直接写"中心集没有该分类"并给出最近的登记落点。

---

### 3.1 治理关系

**问**：3.1-1 Leader 可以管理哪些事项？
**答**：Leader 管理一个 Team 的执行面与耐久权限面：与 Human UI 并列为成员的创建并激活入口，委派首批工作、续接工作、归档成员、读工作状态、发消息、发起控制请求、列出被指派范围内的待决，以及在 `permissionMutationEnvelope` 覆盖范围内对受治成员做耐久权限授予与撤回；恢复与销毁成员没有工具入口，操作者在冻结设计里未规定，Leader 不在其列。
**依据**：`docs/design/26-lifecycle-and-control.md:364-381`、`docs/design/26-lifecycle-and-control.md:369-370`、`docs/design/05-product-definition.md:66-68`、`docs/design/23-permission-layers.md:323`、`docs/design/22-capabilities-and-tool-io.md:266`
**判定**：可答

**问**：3.1-2 Member 可以请求哪些事项？
**答**：Member 只在一次操作超出自身自治边界、且该变更可由更高权威决定时开出控制请求，落成一行 pending 请求，并可上报进度、发消息；请求令牌本身不携带身份或权限，请求不是授权、也不产生授权，Member 不是用户角色而是被治理的执行体。
**依据**：`docs/design/05-product-definition.md:211-212`、`docs/design/26-lifecycle-and-control.md:162-166`、`docs/design/26-lifecycle-and-control.md:138-150`、`docs/design/05-product-definition.md:66-68`
**判定**：可答

**问**：3.1-3 Leader 能否批准超出自身授权范围的请求？
**答**：不能。可决性按位置判定：`reviewAuthority` 只是权限地板而非决定，实际签署要求签署位置的上界覆盖变更结果所需的权威；`requiredAuthority` 从受变更方的下一档起算，Leader 同时被 `teamHardEnvelope` 与 `permissionMutationEnvelope` 绑住，因此超出两者交集的部分必须上移（escalate 关闭本 leg 并开后继 leg，或落到 human 档位），Leader 无权在自己的上界之外签 allow。
**依据**：`docs/design/26-lifecycle-and-control.md:172-176`、`docs/design/23-permission-layers.md:428`、`docs/design/23-permission-layers.md:444-451`、`docs/design/23-permission-layers.md:291`
**判定**：可答

**问**：3.1-4 Leader 能否批准自己的请求？
**答**：不能。发起控制请求与裁决控制请求是两个动作，"执行者不得裁决自己的操作"是可决角色闭集的组成部分；裁决者是当前 leg 的审阅权威（Officer 或 Leader），但不得是被拦调用的执行者。唯一的相邻例外是 Leader 对成员目标扩张的自审（T3 #4），那裁决的是成员的扩张案，不是 Leader 自己的请求，Member 也不因此获得裁决权。
**依据**：`docs/design/26-lifecycle-and-control.md:162-166`、`docs/design/26-lifecycle-and-control.md:371-375`、`docs/design/04-decision-register.md:393`
**判定**：可答

**问**：3.1-5 Human 在 Team 内部治理体系中处于什么位置？
**答**：Human（Human Admin 或 reviewer）位于 Leader 之上的审批面：它裁决 Leader 上移的越界请求，可做显式人工覆盖——在团队自治边界之外生效，但不越过外部硬策略、也不能创造不存在的 capability；`human-override` 不被 PolicyState 抑制。`human-admin` 档位当前没有生产解析者，受信 human/operator 访问一律归一化为 `human-user`，所以该档位只作终局接住位，需要它时结局是 authority-unavailable。
**依据**：`docs/design/05-product-definition.md:66-68`、`docs/design/05-product-definition.md:204`、`docs/design/23-permission-layers.md:15`、`docs/design/23-permission-layers.md:519-522`、`docs/design/23-permission-layers.md:150`
**判定**：可答

**问**：3.1-6 Team 内部批准能否绕过宿主的 External Hard Policy？
**答**：不能。外部硬策略位于 L0–L4 之外，是宿主侧的最终天花板，任何 Team 行为者（含 human override）都不能越过；Team 侧裁决只改变 Team 自有的准入与自治（L1/L2/L3），不改变租户硬界，并且在三处被重检：Team 侧准入变更、裁决批准、最终工具派发。已给出的拒绝也不能被外来同意反转。
**依据**：`docs/design/23-permission-layers.md:460`、`docs/design/26-lifecycle-and-control.md:178`、`docs/design/26-lifecycle-and-control.md:283`、`docs/design/25-single-call-permission.md:440`、`docs/design/25-single-call-permission.md:526-529`
**判定**：可答

**问**：3.1-7 审批决定与实际操作执行有什么区别？
**答**：两者是两层不同的权威，不是一个步骤的两半：裁决权威回答"这条 leg 由谁签"（被唤醒的 Officer 或其上的 Leader，先到者赢），执行权威回答"这次操作能不能真的发生"，永远在宿主外部硬守卫手里。Team 内批了不等于能执行，宿主放行也不等于 Team 已批准，两者都成立才发生效果；且 allow 只对这一精确作用域授权恰好一次、由最后一公里守卫消费，不是长期授予。
**依据**：`docs/design/26-lifecycle-and-control.md:178`、`docs/design/26-lifecycle-and-control.md:172-176`、`docs/design/22-capabilities-and-tool-io.md:304-306`、`docs/design/25-single-call-permission.md:455-457`
**判定**：可答

---

### 3.2 持久化权限变更层级

**问**：3.2 题干把层级写成 `Admin → teamHardEnvelope → User → permissionMutationEnvelope → Leader → Member`；该链能否作为中心集的一个登记层级读？
**答**：不能按这个形状读。中心集登记的是"层是载体、不是阶段"的上界链（L0–L4），并另有一张闭合表 `BOUND_AUTHORITY_DOCUMENTS` 规定"哪个 authority 位置被哪份文档绑住"：Leader 同时被 `teamHardEnvelope` 与 `permissionMutationEnvelope` 绑住，Human User 只被 `teamHardEnvelope` 绑住，Human Admin 不被任何文档绑住，`member` 不是被绑的档位。题干把"载体"与"位置"交错排成一条链，且 `Member` 不在被绑档位里，因此该链不是中心集的层级。
**依据**：`docs/design/23-permission-layers.md:9`、`docs/design/23-permission-layers.md:15`、`docs/design/23-permission-layers.md:444-451`、`docs/design/23-permission-layers.md:459-462`
**判定**：可答

**问**：3.2-1 Leader 在 `permissionMutationEnvelope` 内可以进行哪些权限变更？
**答**：可以对受治成员做耐久规则的授予与撤回：写入形是 `{operation, resource, effect}` 且 effect 闭合为 allow/ask/deny，matcher 为 `exact` / `subtree` / `exec`，`operationClass` 取七个工具名而不是 lane 拼写，单次最多 32 条；每次扩张都必须在写入路径上通过信封覆盖检查（`judgeCeilingPoint`），收紧不需要覆盖；变更落地为一份新的全量快照（新 generation），不是增量；Leader 不能改 L0/L1 本身，也不能借撤回绕开"更宽的剩余规则生效时按扩张处理"。
**依据**：`docs/design/23-permission-layers.md:323`、`docs/design/23-permission-layers.md:125`、`docs/design/23-permission-layers.md:139-143`、`docs/design/23-permission-layers.md:154-158`、`docs/design/22-capabilities-and-tool-io.md:268`
**判定**：可答

**问**：3.2-2 Leader 希望变更后的权限高于 `permissionMutationEnvelope` 时，需要谁批准？
**答**：需要覆盖该结果的更高档位签署：`requiredAuthority` 从受变更方的下一档起算，Leader 的上界是两份信封的交集，所以扩张超出交集时必须上移——跑到 `human-user`（只被 `teamHardEnvelope` 绑）或再往上；签署方式是一次 durability 提案，审查者记 allow 之后同一变更必须重投才会提交，pending 本身永远不是授予；若所需权威落到 `human-admin`，当前结局是 authority-unavailable，不得降级到更低档位批准，也不得因无人可签而放行。
**依据**：`docs/design/23-permission-layers.md:428`、`docs/design/23-permission-layers.md:444-451`、`docs/design/22-capabilities-and-tool-io.md:262`、`docs/design/23-permission-layers.md:519-522`
**判定**：可答

**问**：3.2-3 User 在 `teamEnvelope` 内拥有什么权限？
**答**：题干用错了名字。`teamEnvelope` 在中心集是**操作令牌族**的团队侧载体（`{allow, deny}` 两个字符串数组，约束一次委派/请求携带的操作范围），它不是权限天花板，也不绑定 Human User；Human User 被绑的是 `teamHardEnvelope`。按中心集重述：Human User 在 `teamHardEnvelope` 内可做显式人工覆盖（覆盖不被 PolicyState 抑制）、可批准 Leader 上移的扩张、可切换 PolicyState，但不越过 `teamHardEnvelope`、不越过外部硬策略、不创造不存在的 capability。`teamEnvelope` 与 `teamHardEnvelope` 显式登记为"形近而语义不相干、不是改名关系"。
**依据**：`docs/design/03-rejected-designs.md:538-544`、`docs/design/23-permission-layers.md:301`、`docs/design/23-permission-layers.md:313-317`、`docs/design/23-permission-layers.md:15`、`docs/design/05-product-definition.md:204`
**判定**：弱
缺陷：题干把 `teamEnvelope` 当天花板用，说明"三个信封族各管一面、名近义不相干"这条判据只落在 `03-rejected-designs.md` §5.2 的否决记录里，没有进正面的层模型正文；应补到 `23-permission-layers.md` §6 开头一句 + `CANON.md` §3 术语表一条。

**问**：3.2-4 User 希望变更后的权限高于 `teamEnvelope` 时，需要谁批准？
**答**：按中心集，Human User 的上界是 `teamHardEnvelope`，超出它的变更只能落到 `human-admin` 档位；而该档位当前没有生产解析者，因此答案是 authority-unavailable——不得降级为更低档位的批准，也不得读成"无上界所以自动通过"。跨出团队硬界的显式突破必须携带独立 provenance（bypass 类型），且外部硬策略对任何 Team 行为者仍是最终天花板，硬突破不能越过它。
**依据**：`docs/design/23-permission-layers.md:15`、`docs/design/23-permission-layers.md:519-522`、`docs/design/23-permission-layers.md:528-529`、`docs/design/23-permission-layers.md:451`
**判定**：弱
缺陷：同一处术语错配；且"human-admin 不可达 ⇒ authority-unavailable"只写在 `23` 的附录 G.2，产品行为篇没有对应句子；应把该判据提到 `05-product-definition.md` §10.9 与 `23` §2 正文。

**问**：3.2-5 Admin 鉴权尚未实现时，实际生效的权限上限是什么？
**答**：实际生效的上限是 `teamHardEnvelope`（Human User 被绑的那份），其外只有不归任何 Team 层的外部硬策略；`human-admin` 因无生产解析者而不可达，凡需要它的变更一律 authority-unavailable，不会退化成"由 Leader 或 human-user 代签"。同时 `teamHardEnvelope` 越紧会同时压低 Leader 与 Human User 的审批上界并把 `requiredAuthority` 推高，Human Admin 不被绑只因它是终局接住位，不代表该档位可用。
**依据**：`docs/design/23-permission-layers.md:519-522`、`docs/design/23-permission-layers.md:15`、`docs/design/23-permission-layers.md:451`、`docs/design/23-permission-layers.md:460`、`docs/design/05-product-definition.md:204`
**判定**：可答

**问**：3.2-6 为什么判断权限变更是否合法时，必须检查变更后的结果，而不能只检查变更前的状态？
**答**：因为合法性判据作用在**变更后的全量快照**上，不是作用在动作方向上：L2 每次写入存一份完整规则集（新 generation），写入路径上的信封覆盖检查针对的是"这次落地后仍存在哪些超界规则"，所以"这次是收窄"不能替结果作合法性证明。同样的道理使"收窄动作免覆盖"不等于"收窄结果必然合规"：若新快照里仍有超出上界的规则，那份扩张从未被任何信封覆盖，直接写表就会绕过覆盖检查且存储层不拦，拒绝必须发生在治理权威层。
**依据**：`docs/design/23-permission-layers.md:125`、`docs/design/23-permission-layers.md:157`、`docs/design/23-permission-layers.md:170`、`docs/design/23-permission-layers.md:172`、`docs/design/24-blueprint-permission-computation.md:268`
**判定**：可答

**问**：3.2-必测场景 A（初始高于信封，收窄后结果仍高于信封）
**答**：不合法。收窄动作本身不需要信封覆盖，但落地后的全量快照仍含超出 `permissionMutationEnvelope` 的规则，等于一次没有覆盖的扩张被写进耐久状态；正确处理是拒绝（deny），或把这次结果所需权威上移给能覆盖它的档位后重投，不能以"方向是收紧"为由绕过覆盖判据。
**依据**：`docs/design/23-permission-layers.md:141`、`docs/design/23-permission-layers.md:125`、`docs/design/23-permission-layers.md:157`、`docs/design/23-permission-layers.md:172`、`docs/design/24-blueprint-permission-computation.md:268`
**判定**：可答

**问**：3.2-必测场景 B（初始高于信封，收窄至信封内）
**答**：合法。收紧不需要信封覆盖，且结果集完全落在 `permissionMutationEnvelope` 内，写入路径可以提交一份新全量快照；这次变更的 `changed` 为真，落地的是新 generation，历史行仅作审计。
**依据**：`docs/design/23-permission-layers.md:141`、`docs/design/23-permission-layers.md:157`、`docs/design/23-permission-layers.md:125`
**判定**：可答

**问**：3.2-必测场景 C（信封内扩大至信封外）
**答**：需要更高档位的授权，不是 Leader 单方可为：先按 `requiredAuthority` 上移到能覆盖结果的档位（`human-user`，再往上落到 `human-admin`），由该档位签 allow 后把同一变更重投才提交；两侧边界同时成立——上级同意不能越过外部硬策略，Team 侧已给出的拒绝也不能被外来同意反转；若所需档位不可达，结局是 authority-unavailable 而非静默放行。
**依据**：`docs/design/23-permission-layers.md:428`、`docs/design/23-permission-layers.md:519-522`、`docs/design/22-capabilities-and-tool-io.md:262`、`docs/design/23-permission-layers.md:460`、`docs/design/26-lifecycle-and-control.md:178`
**判定**：可答

---

### 3.3 Instance × Tool 细粒度权限

**问**：3.3-1 为什么权限不能只绑定 Template？
**答**：因为模板只承载**上界与默认值的声明**，不是有效权限的唯一来源：同一模板可派生多个实例，而判定还叠加逐实例寻址的耐久覆写（`permission_overlays` 行按 `(teamSessionId, memberInstanceId)` 定址，语义上只往紧的方向覆写）、实例级一次性 grant（绑 `MemberInstance` 身份，存档—恢复仍是同一个 grant，销毁才失效）以及该次调用的 locator。但这条理由有明确上界：`default` 与车道规则仍属模板声明，`memberIoCeilings` 条目的闭合键是 `templateId` + `io`，所以"只绑模板"缺的是实例面的收窄与一次性授权，不是一套可以逐实例改默认值的作者表。
**依据**：`docs/design/22-capabilities-and-tool-io.md:34`、`docs/design/23-permission-layers.md:143`、`docs/design/23-permission-layers.md:147`、`docs/design/23-permission-layers.md:500`、`docs/design/22-capabilities-and-tool-io.md:282`、`docs/design/25-single-call-permission.md:17`
**判定**：可答

**问**：3.3-2 为什么权限不能只绑定工具名称？
**答**：因为判词的对象是"这次调用的操作 × 资源"，不是名字：规则形是 `{operation, resource, effect}`，工具名只提供 `operationClass`，真正的允许与否由该实例绑定车道与该次调用抽出的 locator 落在哪条规则决定；逐工具条目存在但该轴没有编译值时是 `ADMISSION_AXIS_UNSUPPORTED`，不允许用天花板填空。同一工具名在不同实例、不同参数上结论不同，且同名工具可能由不同执行边界提供（`executors`、`authorization` 逐工具），按名字判定无法区分。
**依据**：`docs/design/25-single-call-permission.md:93-99`、`docs/design/25-single-call-permission.md:17`、`docs/design/25-single-call-permission.md:96-97`、`docs/design/22-capabilities-and-tool-io.md:268`
**判定**：可答

**问**：3.3-3 如何区分不同 Member Instance 使用同一工具的权限？
**答**：靠实例寻址的耐久覆写与一次性 grant，而不是工具名；但必须同时说清上限——中心集显式裁决**不存在"逐成员 × 逐工具"的作者格**：`toolBindings[]` 不携带模板关联、是 Team 级工具限制，推导时原样挂到每个派生成员，因此 `ToolRestriction(member,tool)` 对同一工具在每个成员上取同一个值，逐调用差异只来自左乘数与这次调用本身；左乘数 `memberIoCeilings` 的条目键是 `templateId`，同一模板的实例共享同一个成员天花板。所以同一模板的两个实例对同一工具无法靠作者声明给出不同上限，逐实例差异只能来自按 `(teamSessionId, memberInstanceId)` 定址的 L2 覆写（只往紧的方向）与一次性 grant；要给出不同的 allow 目录或不同的 `default`，必须换模板。
**依据**：`docs/design/22-capabilities-and-tool-io.md:278`、`docs/design/04-decision-register.md:184`、`docs/design/22-capabilities-and-tool-io.md:282`、`docs/design/23-permission-layers.md:143`、`docs/design/23-permission-layers.md:147`、`docs/design/25-single-call-permission.md:17`
**判定**：可答

**问**：3.3-4 如何区分同一 Member Instance 使用不同工具的权限？
**答**：工具名进入 `operationClass`，而策略规则的 `tool` 是闭合七值 `read read_image write edit lsp bash pwsh`，规则按（工具, 资源）声明、资源种类闭合为 exact / subtree / any，因此同一实例的不同工具落在不同规则与不同车道上；编译后的 binding 另有逐工具条目 `perTool[tool].read` / `.write` / `.network` / `.authorization` / `.execution`，逐工具条目存在即优先于成员级车道，存在但该轴没有编译值则拒绝 `ADMISSION_AXIS_UNSUPPORTED`。注意 grep / glob 不在策略的 `tool` 闭集里：它们走 `fs.read` 车道、由抽出的 locator 判定（省略路径时默认成员 workspace root），不是一条逐工具规则。
**依据**：`docs/design/24-blueprint-permission-computation.md:24-47`、`docs/design/25-single-call-permission.md:41-49`、`docs/design/25-single-call-permission.md:96-97`、`docs/design/25-single-call-permission.md:94`
**判定**：可答

**问**：3.3-5 如何分别控制读取和写入路径？
**答**：读与写是两条独立轴，各有自己的上界与求值：上界侧三条 lane 是 `read` / `write` / `network`，读写只有 `all` 与 `restricted` 两种模式，`restricted` 必须显式给出 allow / ask / deny 三个列表（无默认值），所以一条轴的放宽不会顺带放宽另一条轴；判定侧规则 matcher 有 `exact` 与 `subtree` 两种形态，求值顺序固定为"显式子树的 deny 先赢 → ask（永不提升为 allow）→ `mode === 'all'` → 覆盖该 locator 的 allow"，没有 allow 覆盖就是 deny；`default` 只能是 ask 或 deny。
**依据**：`docs/design/22-capabilities-and-tool-io.md:282`、`docs/design/22-capabilities-and-tool-io.md:284`、`docs/design/25-single-call-permission.md:99`、`docs/design/25-single-call-permission.md:35-49`、`docs/design/24-blueprint-permission-computation.md:24-47`、`docs/design/24-blueprint-permission-computation.md:29`
**判定**：可答

**问**：3.3-6 如何定义未授权资源的默认行为？
**答**：由策略声明的 `default` 定义，其闭合值只有 ask 与 deny（allow 不能当默认）：无匹配规则时兜底取最低声明层的 `default`，一层都没声明则故障关闭为 deny；车道级另有"没有 allow 覆盖 = deny"这条硬规则，两条一起保证未授权资源不会因缺规则而放行。
**依据**：`docs/design/24-blueprint-permission-computation.md:29`、`docs/design/24-blueprint-permission-computation.md:493`、`docs/design/25-single-call-permission.md:99`
**判定**：可答

**问**：3.3-必测场景（A1+bash、A2+bash、A1+grep 三份配置必须同时成立）
**答**：题面要求的三份配置**不能按题面同时成立**，只能按中心集改组。(a) A1+bash 与 A2+bash 若同属一份模板，则 `default`（策略级）、成员天花板（`memberIoCeilings` 条目按 `templateId` 定址）与工具限制（`toolBindings[]` 是 Team 级、逐成员复制同一个值）三者对两者完全相同，所以"其他资源默认 deny"与"其他资源默认 ask"无法并存；要并存必须让 A1、A2 绑定不同模板，或对其中一个写 L2 覆写做收紧——但覆写是规则集、改不了 `default`，放宽还要过扩张平面。(b) A1+grep 的"写入权限按其独立配置确定"在中心集上没有对应物：grep / glob 不在策略 `tool` 闭集（七值不含二者），它只在 `fs.read` 车道上按 locator 判定，写轴对它不成立。(c) "三者不能被合并成同一份配置"这一点成立：合并会同时丢掉"不同 `default`"与"不同成员天花板"两处差异，也会把读、写两条轴各自的上界压成一份。
**依据**：`docs/design/22-capabilities-and-tool-io.md:278`、`docs/design/22-capabilities-and-tool-io.md:282`、`docs/design/04-decision-register.md:184`、`docs/design/25-single-call-permission.md:94`、`docs/design/24-blueprint-permission-computation.md:29`、`docs/design/23-permission-layers.md:147`
**判定**：缺
缺陷：题面预设的"逐实例 × 逐工具配置面"被中心集显式裁决为不存在（`04:184`，而"要不要加该语法"在 `04:437` 仍是待 owner 裁的开放项），中心集也没有一处把 grep / glob 的轴归属写成读者可查的判据；应在 `22` §7.1 末补"逐实例差异只能经模板选择与 L2 覆写表达"，并在 `25` §2.4 或 `24` §2 补 grep / glob 属于 `fs.read` 车道一句。

---

### 3.4 工具登记属性

**问**：3.4-1 列出每个工具必须具备的四个属性（调用名、来源、作用效果、管理模式）
**答**：中心集没有该分类。中心集没有"工具四属性登记面"这样一份逐工具属性表，也不存在"作用效果 `read/write/web/none` 的子集"与"管理模式 `fs/subprocess/pty/web/none` 五选一"这两个闭合值集。最接近的登记有三处，且字段集与题干不同构：一是工具面的十五个工具 spec 表（名字、必填参数、是否有守卫、同步性、接线状态）；二是部署者的受信工具登记（来源包与版本、源代码或可复查发布摘要、所选工具名、预期 Scope/Definition 绑定、依赖锁摘要、允许的 Provider 范围）；三是执行边界的作者字段 `implementationOrigin` / `executionBoundary`。中心集对应的另一组轴是读/写/网络三条 lane、受控服务面闭集 `['fs','subprocess','web','terminals']`、以及两种执行机制 service-mediated / os-confined。
**依据**：`docs/design/22-capabilities-and-tool-io.md:202-218`、`docs/design/01-design-history.md:312`、`docs/design/04-decision-register.md:183`、`docs/design/27-execution-plane.md:80`、`docs/design/25-single-call-permission.md:238`、`docs/design/01-design-history.md:294`
**判定**：缺
缺陷：中心集没有"逐工具属性"这一登记面，题干的四个属性没有任何一篇承接；若产品确需该面，应补到 `22-capabilities-and-tool-io.md` §6 工具表处（增列或增节），并把两个值集与既有的三轴、受控面闭集对齐或显式废弃。

**问**：3.4-2 作用效果与管理模式为什么不同？
**答**：中心集没有这两个属性，因此给不出"它们为什么不同"的判词；而且题干两个集合本身不成立：它们把 `web` 同时放进"作用效果"与"管理模式"，同名不同义，无法从字面区分。中心集能区分的是一对真正正交的事实：**轴**（这次调用触碰 read / write / network 哪条 lane）与**执行面/机制**（谁实施约束——受控服务面 `fs` / `subprocess` / `web` / `terminals`、OS 沙箱 os-confined、或 service-mediated）。二者不互为替代：一条 write 轴可以落在 service-mediated 上，也可以落在 os-confined 上，两种机制还可组合使用。
**依据**：`docs/design/25-single-call-permission.md:238`、`docs/design/27-execution-plane.md:31`、`docs/design/27-execution-plane.md:80`、`docs/design/01-design-history.md:294`
**判定**：缺
缺陷：缺"轴 × 执行面为何不是同一分类"的正面陈述；应在 `27-execution-plane.md` §3 或 `22` §6 写一段正交性说明，并解决 `web` 一词的双重占用。

**问**：3.4-3 用 bash、write、grep、goal 说明作用效果
**答**：中心集没有逐工具"作用效果集合"，因此不能把这四个工具填进 `read/write/web/none`；中心集给的是按真实效果分类的判据：bash 以工具名 `bash` 为 `operationClass`、以 exec matcher 描述执行意图，其效果落在受控子进程/PTY 面上，按实际执行内容而非工具名归类；write 走 `fs.write` 写轴，工具名是闭合七值之一；grep 是读轴，省略路径时默认取成员 workspace root（"无 locator"不等于"不可判定"）；`goal` 在中心集不是一个工具名而是 `create_goal` / `update_goal`，属"Schema 中没有文件或网络参数"的一类，必须给出实际 tool/service 轨迹分类，缺分类按 UNKNOWN 不放行。
**依据**：`docs/design/25-single-call-permission.md:96-97`、`docs/design/25-single-call-permission.md:94`、`docs/design/24-blueprint-permission-computation.md:24-47`、`docs/design/22-capabilities-and-tool-io.md:1064`、`docs/design/22-capabilities-and-tool-io.md:389`
**判定**：缺
缺陷：同上，缺逐工具效果声明；且"无 I/O 声明 ⇒ 必须给轨迹分类否则 UNKNOWN 不放行"只写在 `22` 的附录 G.71，正文工具表没有这一列，读者无法从 §6 得到该判据。

---

### 3.5 网络和资源访问

**问**：3.5-1 网络管理通过什么模块实施？
**答**：由 `web` 面实施：受控服务面按 fs → subprocess → web → terminals 逐面 isolate 装配，`web` 面持有 egress 绑定（受管 realm 的绑定名 `dsh.web/egress`），它只能拒绝"这个目的地/这个请求形状不允许"，不对远端实际行为负责；远端 HTTP / MCP 只由真正的 Provider 治理，Service 侧只保留 `WEB_DESTINATION_FORBIDDEN`、`WEB_REQUEST_MALFORMED`、`WEB_PROVIDER_UNAVAILABLE` 等拒绝码。判定侧对应逐工具的 `network` 轴与绑定级 `network` 轴，`net.fetch` 取 `perTool.network ?? binding.network`，不是 `allow` 就是 `NETWORK_DENY`，未设轴不等于允许。
**依据**：`docs/design/27-execution-plane.md:43`、`docs/design/27-execution-plane.md:222`、`docs/design/27-execution-plane.md:159`、`docs/design/25-single-call-permission.md:43-44`、`docs/design/25-single-call-permission.md:78`
**判定**：可答

**问**：3.5-2 不经过 web 模块的工具是否默认受到 web 模块控制？
**答**：不是。治理按这次调用的真实效果与它所在的执行面归类，不按工具名或"是否经过某个模块"推断：每个可分发工具都必须在可信绑定或被显式 deny 覆盖之下（`T_dispatchable ⊆ T_governed`），没有 I/O 声明的工具必须给出实际轨迹分类、缺分类按 UNKNOWN 不放行；因此不经过 `web` 面的出网不是"默认被 web 管"，而是必须被归到某个受控面，归不进去就不放行。
**依据**：`docs/design/22-capabilities-and-tool-io.md:1064`、`docs/design/22-capabilities-and-tool-io.md:398`、`docs/design/25-single-call-permission.md:499-506`、`docs/design/27-execution-plane.md:80`、`docs/design/27-execution-plane.md:222`
**判定**：可答

**问**：3.5-3 未授权路径访问如何处理？
**答**：按车道求值结果处理，而不是靠事后检查：显式子树的 deny 先赢，其次 ask（永不提升为 allow），再次 `mode === 'all'`，再次覆盖该 locator 的 allow，没有 allow 覆盖即 deny（"absence of an allow is never permission"）；locator 缺席是 `ADMISSION_NO_LOCATOR`，逐工具条目存在但该轴无编译值是 `ADMISSION_AXIS_UNSUPPORTED`（不允许用天花板填编译器的洞）；策略兜底 `default` 只能是 ask 或 deny，一层声明都没有则故障关闭为 deny。文件权限还定义在执行时使用的授权路径/命名空间上，同一 inode 经不同路径名可能得到不同判定。
**依据**：`docs/design/25-single-call-permission.md:99`、`docs/design/25-single-call-permission.md:94-96`、`docs/design/24-blueprint-permission-computation.md:29`、`docs/design/24-blueprint-permission-computation.md:493`、`docs/design/01-design-history.md:314`
**判定**：可答

**问**：3.5-4 工具可用性是否意味着所有参数和资源访问都获准？
**答**：不是。工具可用只说明它在模型可见面上存在或通过了准入，不授予任何参数或资源：上限回答"能碰什么"，审批回答"这一次能不能执行"，两者不是同一件事；Schema 中没有文件或网络参数也不等于没有 I/O，仍须给出轨迹分类；`read` 省略参数与显式写出参数是不同的授权身份，路径字段还要经校验与 trim，包含性只能由 provider 的 contains 判据证明。
**依据**：`docs/design/22-capabilities-and-tool-io.md:304-306`、`docs/design/22-capabilities-and-tool-io.md:1064`、`docs/design/24-blueprint-permission-computation.md:519-523`、`docs/design/24-blueprint-permission-computation.md:509-513`
**判定**：可答

---

### 缺陷汇总

| id | 涉及题号 | 中心集落点 | 缺陷类型 | 修订建议（一句） |
| --- | --- | --- | --- | --- |
| P3-D1 | 3.1-1、3.1-2、3.1-3、3.1-4 | `26-lifecycle-and-control.md` §8 | 缺落点 | 在 §8 动作表后补一段"治理关系"唯一陈述：谁对谁做什么、谁裁决谁，免得读者跨 05/23/26 三篇拼。 |
| P3-D2 | 3.2-3、3.2-4 | `03-rejected-designs.md` §5.2；`CANON.md` §3 | 只给术语没给行为 | 把"三个信封族不互读、`teamEnvelope` ≠ `teamHardEnvelope`"从否决记录提到 `23` §6 首句与 CANON 术语表。 |
| P3-D3 | 3.2-5 | `23-permission-layers.md` 附录 G.2 | 缺落点 | "human-admin 无生产解析者 ⇒ 有效上限 = `teamHardEnvelope`"应进 `05` §10.9 与 `23` §2 正文。 |
| P3-D4 | 3.2-6、3.2-场景A | `23` §4.3/§4.6；`24` §3.4 | 表述过弱 | 明确写"覆盖判据作用于变更后的全量快照；收窄动作免覆盖不等于收窄结果免覆盖"。 |
| P3-D5 | 3.3-场景 | `22` §7.1；`25` §2.4 | 缺落点 | 题面预设的逐实例×逐工具配置面不存在（`04:184`）；应补"逐实例差异只能经模板选择与 L2 覆写表达"及 grep/glob 的读轴归属各一句。 |
| P3-D6 | 3.4-1、3.4-2、3.4-3 | `22-capabilities-and-tool-io.md` §6 | 缺落点 | 中心集没有"逐工具属性"登记面；若产品需要，应在 §6 工具表增列并给出闭合值集。 |
| P3-D7 | 3.4-2 | `22` §6；`27-execution-plane.md` §3 | 自相矛盾 | `web` 同时占用"作用效果"与"管理模式"两个位置，须改名或显式声明二者不是并列分类。 |
| P3-D8 | 3.5-1 | `25` §2.2；`27` §3 | 缺落点 | 网络实施模块的唯一当前裁决散在两篇，应在 `25` §2.2 首句写成一句可回溯的陈述。 |
| P3-D9 | 3.5-2 | `22` 附录 G.71；`22` 附录 G.6 | 表述过弱 | 只写了"无 I/O 声明按 UNKNOWN 不放行"，没写"不经 `web` 面的出网归谁"；应补覆盖门口径。 |
