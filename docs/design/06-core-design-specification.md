# 06 核心设计规范：产品形态与功能描述的唯一权威

> 本篇承载 `04-decision-register.md` 的 3 条当前裁决：T14 #1–#3。
> 锚点基线：owner 于 2026-12-10 交付的《DSH Agent Team — Core Design Specification》原文，A–E 正文逐字落库、未改写一字；本篇因此不含代码锚点（原因见文末证据边界与 `CANON.md` §8）。
> 修订与冲突记在本篇之外：`dev/engineering/core-spec-control.md` 的 §2（每次变更的 `sha256`）与 §3（与其它文档或实现的冲突及其处置）。本篇正文不写修订史。

## 范围

- 写：产品形态与功能描述的唯一权威陈述——组织与身份（A）、工作与协作（B）、治理与权限（C）、配置与系统边界（D）、设计范围与非目标（E）；`MUST` / `MUST NOT` 与「必须 / 不得 / 应」是强制产品行为要求。
- 非范围：存储格式、并发与时序、版本迁移、API 与代码结构、测试与 CI、UI 布局与视觉（E 节把它们划给下层文档）；也不判断「当前实现是否满足」——那是 `40-implementation-status.md` / `41-audit-findings.md` 的取证结论。

## 效力

1. 本篇是**产品形态与功能描述的唯一权威**：`docs/design/` 其余各篇、`docs/plans/**`、任何实现对 A–E 覆盖的论题给出不同结论时，以本篇为准（T14 #1）。
2. 冲突必须登记，不得就地私改一方了事：位置、性质、判定、处置、状态一律进 `dev/engineering/core-spec-control.md` §3，处置要排期；未登记而按方便实现的那份办即为缺陷（T14 #2）。
3. 变更先记账后落地：§2 修订行的 `sha256` 必须等于本篇当前字节摘要，未记账的字节改动由 `scripts/verify-core-spec.mjs` 判红（T14 #3）。
4. 本篇不覆盖执行协议层（谁执行、几次、门禁、状态流转），那层按 `AGENTS.md` 文档权威序第 5 条各不相犯；本条效力只针对设计裁决层。
5. 术语对照：C2.3 的 `teamEnvelope` 读作 Human User 的权限天花板 `teamHardEnvelope`，**不是**操作令牌族 `teamEnvelope`；两族在 `23-permission-layers.md` 明文「不互读、无变换」，把操作令牌当成权限天花板会让 C2 的层级链少一层（对照与依据见 `dev/engineering/core-spec-control.md` 的 C7）。
6. 判轴范围：C3.6 的「仅控制读取、写入、网络连接」限定于读写网三条车道；进程类（`bash` / `pwsh` / `run_code`）另按执行授权判定（`25-single-call-permission.md` §2.3），不因本条被排除（对照与依据见 `dev/engineering/core-spec-control.md` 的 C8）。
7. v0.4.0 的适用对象见 T15。A–E 的组织与协作条款约束 Team。另装的普通会话插件只在新建时主动选择受限预设后应用共享的权限边界，不创建团队身份。C5 的 Web 管理仅控制各工具通断，不限制目的地或重定向。D 的运行记录在本代内保持，E 排除的跨版迁移按 T15 #7 处理。

## A. 组织与身份模型

### A1. Team 的身份与持久性

1. Team 是一个具有独立、稳定身份的持久化 Agent 组织，不是一次任务执行或一次 Agent 调用。
2. 一个 Team 由一个 Leader 和零个或多个 Member Instance 组成。
3. Team 的身份独立于工作目录、工作空间和 Agent 的临时运行状态。
4. Team 可以跨 Leader 的多个对话轮次持续存在。
5. Team 一旦绑定某个 Blueprint 版本，其定义在该 Team 的生命周期内保持不变。Blueprint 后续更新不自动修改既有 Team。

### A2. Blueprint、Template 与 Instance

1. Blueprint 定义一支 Team 的完整静态组织结构、角色和治理规则。
2. 一个有效 Blueprint 必须包含且仅包含一个完整的 Leader Template。
3. Member Template 描述一种可复用的成员角色，不是实际运行的 Agent。
4. Member Instance 是真正参与运行的独立 Agent 实例。
5. 一个 Member Template 可以创建零个、一个或多个 Member Instance。
6. 同一个 Template 创建的不同 Instance 必须具有独立的运行时身份、会话历史、工作空间、权限状态和生命周期。
7. 任何针对运行中成员的操作，都必须指向具体 Member Instance，不能仅凭 Template 身份确定操作对象。

### A3. Leader 与 Member 的组织关系

1. 每个 Team 恰好有一个 Leader。
2. Leader 是 Team 的根 Agent，负责组织管理、成员创建、工作委派、协调、结果收集和治理请求处理。
3. Member 是 Team 中独立执行工作的 Agent。
4. Member 不因拥有工具使用权而自动获得 Team 管理权。
5. Member 可以提出请求，但不能自行取得超出自身授权范围的组织控制权。

---

## B. 工作与协作模型

### B1. Member 创建与工作委派

1. Leader 可以根据 Member Template 创建新的 Member Instance。
2. Leader 可以向已有 Member Instance 委派后续工作。
3. Leader 可以创建多个来自同一 Template 的 Member Instance，使其并行工作。
4. 向已有 Instance 委派后续工作，应继续使用该 Instance 的原有会话历史，而不是默认创建新 Instance。
5. 需要全新上下文时，应创建新的 Member Instance，而不是重置既有 Instance。
6. 创建 Member 和向 Member 委派工作是两个不同的概念。

### B2. 同步与异步执行

1. Member 工作委派支持同步和异步两种行为。
2. 同步委派：Leader 等待执行结果，并在当前调用中获得结果。
3. 异步委派：Leader 获得工作接收回执后即可继续工作，不必等待 Member 完成。
4. 异步工作的接收回执不等于最终执行结果。
5. 异步工作完成后，Leader 必须能够获知完成情况并取得结果。
6. Leader 必须能够在后续对话轮次中查询、跟进和收取已有 Member 的工作结果。
7. Member 的工作不应被限制为 Leader 当前对话轮次内的一次性调用。

### B3. Member 生命周期

Member Instance 具有以下生命周期状态：

- CREATED：已经创建，尚未开始实际工作。
- RUNNING：正在执行工作。
- SETTLED：当前工作已经结束，可以接受后续工作。
- ARCHIVED：已经归档，不接受新的工作。
- DISPOSED：已经永久终止，不再接受后续工作。

必须遵守以下行为：

1. Member 可以从 SETTLED 状态接受新工作并重新进入 RUNNING。
2. RUNNING 状态下归档，必须先结束正在进行的活动。
3. Restore 将 ARCHIVED 恢复为 SETTLED，不自动执行工作。
4. Resume 是在收到新工作后恢复执行能力，与 Restore 不同。
5. Dispose 是终态，不能恢复。
6. Dispose 不等于删除历史记录。
7. Member 的持久身份不依赖其 Agent 是否正在内存中运行。运行时资源可以释放，后续仍应能够恢复同一个 Member Instance 及其历史上下文。

核心区别：

- Restore ≠ Resume
- Dispose ≠ Delete History
- Member Identity ≠ Live Agent Residency

### B4. Member 通信与信息隔离

1. Leader 可以向 Member 发送消息。
2. Member 可以向 Leader 汇报信息、工作进度和结果。
3. Member 之间可以通过明确的信息传递机制共享信息。
4. 默认情况下，一个 Member 不自动获得 Leader 或其他 Member 的完整对话历史。
5. 不同 Member 的执行上下文默认相互隔离。
6. 需要共享信息时，必须通过显式消息、上下文附件或其他明确的信息传递行为完成。
7. 本设计不要求实现完整的信息流安全系统，不禁止 Leader 主动将自己掌握的信息分享给不同 Member。

### B5. 工作空间与执行环境

1. 每个 Member Instance 具有自己的工作环境。
2. 不同 Instance 可以使用不同的工作空间，即使它们来自同一个 Template。
3. Member 的工作空间和 Team 身份相互独立。
4. 更换工作目录不意味着更换 Team 或 Member 身份。
5. 不同 Member 的工作空间默认不自动共享。
6. 工作空间访问权限必须与 Member 的具体工具调用权限共同确定。

---

## C. 治理与权限模型

### C1. 组织治理权与审批

1. Team 内部的管理权具有明确的层级关系。
2. Leader 可以在其授权范围内管理 Member。
3. Member 可以向 Leader 请求批准、权限调整或其他超出自身自治范围的操作。
4. Leader 无权批准超出自身治理范围的请求。
5. Leader 不得自行批准需要更高层级授权的操作。
6. Human 是 Team 插件内部的最高治理 authority。
7. Human 可以管理 Leader 的治理边界，并处理需要 Human 授权的请求。
8. Team 内部的批准不能绕过宿主环境的外部硬性安全限制。
9. 审批决定和实际操作执行是两个不同的行为，批准不意味着操作已经成功执行。

### C2. Member 运行时持久化权限变更

权限层级：

**Admin → teamHardEnvelope → User → permissionMutationEnvelope → Leader → Member**

权限变更必须按照变更完成后的目标权限判断，而不是仅根据变更前的权限判断。

具体规则：

1. Leader 可以在 permissionMutationEnvelope 内任意改变 Member 的持久权限，包括放宽和收窄。
2. 如果 Leader 希望使某项权限在变更后超过 permissionMutationEnvelope，则必须向 User 请求授权。
3. User 可以在 teamEnvelope 范围内任意改变 Member 的持久权限。
4. 如果 User 希望使某项权限在变更后超过 teamHardEnvelope，则必须向 Admin 请求授权。
5. 当前尚未实现 Admin 鉴权时，teamHardEnvelope 实际构成 Team 运行时的有效上限。
6. 上述约束仅判断某次持久权限变更完成后的结果，不要求变更前的权限也位于相同范围内。
7. 如果 Member 的初始权限高于 permissionMutationEnvelope，Leader 可以将其收窄至该范围内，但不能将其扩大，也不能将其收窄到仍高于该范围的位置。

### C3. Member Instance × Tool 细粒度权限

1. 所有权限控制必须落实到确定的 Member Instance 对确定工具的具体调用。
2. 不能仅根据 Member Template 或工具名称决定所有实例的最终资源访问权限。
3. 同一 Template 创建的不同 Instance，可以具有不同的工具权限。
4. 同一个 Instance 使用不同工具，也可以具有不同的资源访问权限。
5. 权限规则必须支持读取、写入等不同作用的独立控制。
6. 权限管理控制且仅控制工具的读取、写入、网络连接功能，三者独立组合
7. 在允许的范围内，读取路径、写入路径、网络连接能力配置和默认拒绝/询问行为可以独立组合。
8. 未明确授权的资源访问必须按照配置的默认行为处理，不得默认放行。

### C4. 工具登记与权限控制属性

Blueprint Registry 中登记的工具必须具有以下属性：

1. **调用名：** 工具实际使用的调用名称，例如 read、write、edit、bash。
2. **来源：** 工具来源标记，例如 dsh-native、self-developed。
3. **作用效果：** 描述工具可能产生的持久化作用，取值为 `{read, write, web, none}` 的子集。
4. **管理模式：** 描述工具通过哪一种控制链接受资源访问管理，从 `fs / subprocess / pty / web / none` 中选择。

工具作用效果与管理模式是不同的属性，不得混为一谈。

### C5. 网络与资源访问

1. 网络管理通过 web 管理模块实施。
2. 不经过 web 管理模块的工具，默认可以自行访问网络；不能假设其网络访问已经受到 web 模块控制。
3. 文件读取和写入权限必须按照具体 Member Instance 与具体 Tool 分别判断。
4. 未允许的路径访问按照 ask 或 deny 处理。
5. 不得因为某个 Member 获准使用某项工具，就推导出该 Member 对所有路径或网络资源均有访问权。

---

## D. 配置与系统边界

### D1. Blueprint 与运行时配置

1. Blueprint 定义 Team 的初始角色、策略和治理边界。
2. Team 创建时绑定确定版本的 Blueprint。
3. 既有 Team 不自动继承 Blueprint 后续修改。
4. 运行时配置变更必须有明确的授权来源。
5. Template 默认值与 Instance 级别的运行时覆盖必须区分。
6. 不同配置类别应分别定义修改权限和生效范围，不能笼统地采用统一的可变性规则。

### D2. Team 协调事实与 Agent 执行历史

必须区分：

- Team 协调事实：谁创建了成员、谁委派了工作、谁发送了消息、谁提出或批准了请求、成员生命周期发生了什么变化。
- Agent 执行事实：Agent 实际收到什么信息、调用了什么工具、产生了什么结果。

两类事实必须能够相互关联，但不得相互冒充。

### D3. Team 与 Workflow / Task Engine 的边界

1. Team 的核心职责是组织成员、委派工作、协调通信和实施治理。
2. Member 可以主动报告进度。
3. Leader 可以根据工作结果自主决定下一步工作。
4. Team 不自动推断工作流状态。
5. Team 不自动根据 Member 的进度报告触发其他成员。
6. Team 不以 DAG 调度、自动任务状态迁移或自动完成判定作为核心产品能力。
7. 是否需要独立的 Task / WorkItem 一等公民对象，属于待单独裁决的问题，不能擅自视为已冻结需求。

---

## E. 设计范围与非目标

本文只定义产品行为、角色关系、权限边界和用户可观察的语义。

以下内容不属于本文件的设计核心：

- 数据库表结构和存储格式；
- 并发控制、时序冲突预防；
- 版本兼容性与迁移；
- API、类、函数和工具的具体实现；
- 代码模块划分；
- 测试框架、CI 和版本发布流程；
- 具体 UI 布局与视觉设计。

这些内容应由下层架构、开发和测试文档分别规定，且不得改变本文定义的产品行为。

**最终原则：所有下层设计和实现必须忠实表达上述产品语义，不得以实现便利为理由改变、削弱或省略任何强制行为。**
## 证据边界

- 本篇是 owner 规范性文本，不是审计：A–E 里没有一条 `path:line` 闭合到代码，因此「实现是否符合本篇」在本篇内**不可判定**，只在 `40-implementation-status.md` / `41-audit-findings.md` 的取证结论里可查。按 `CANON.md` §8 的形态条款，本篇因此不适用 §7 第 6 项的行数与锚点密度判据——那项是给取证型正文定的，给规范文本硬配锚点会把「谁说的」与「代码现在怎样」混成一句。
- 篇首承载清单（T14 #1–#3）由 `node scripts/docs-probe.mjs --worktree-only` 的 `design-banners` 规则核；字节摘要与台账一致性由 `node scripts/verify-core-spec.mjs` 核。两者都只证明「登记与记账一致」，不证明冲突已被全部发现：§3 的完整度等于扫描覆盖面，其方法写在该表各行的「对方位置」与「判定」里。
- 未能核实：A–E 是 owner 原文逐字落库，不是本仓术语正名后的写法（`CANON.md` §3 的 `memberId`、三个信封族等以 §3 为读法，原文不改——改写措辞会让「被取代」的比对失去唯一参照）。E 节把 UI 布局、存储、并发排除在本篇之外，本篇对这些议题的现状不作任何断言；要那些结论去读 `27-execution-plane.md`、`28-persistence-and-authority.md`、`29-remote-and-ui.md`。
