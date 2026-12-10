# 第三部分（治理与权限模型）独立答卷

范围：`docs/review/dsh-agent-team-doc-test.md:166-271` 的 §3.1–§3.5，共 30 个编号问题项（§3.1 七问、§3.2 六问 + 三场景、§3.3 六问 + 一场景、§3.4 三问、§3.5 四问），另加 §3.2 层级链题干的前置判定一条，合计 31 条四行答题。

依据约定：所有 `依据` 只取 `docs/design/` 内的中心集（入口 `docs/design/README.md`，引用格式 `docs/design/CANON.md` §1），行号逐条回读确认；不使用 `src/`、`packages/` 等实现文件作为依据。中心集没有的判词不补造：凡题干预设的分类在中心集不存在，答案直接写"中心集没有该分类"并给出最近的登记落点。

---

## 3.1 治理关系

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

## 3.2 持久化权限变更层级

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

## 3.3 Instance × Tool 细粒度权限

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

## 3.4 工具登记属性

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

## 3.5 网络和资源访问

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

## 缺陷汇总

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
