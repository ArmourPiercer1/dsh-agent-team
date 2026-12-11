# 风格样例

本页给出产品域核心词的中英「不良 → 良好」样例，用来校准 [translation-rules.md](translation-rules.md) 的语气与术语。样例是人工确认的黄金对照：对应文件必须向最接近的目标语言样例靠拢；样例与散文规则冲突时以样例为准。代码标识、类型名与配置键保持英文原样。

## Team（团队）

- 不良（中文）：这个 team 的 team 太大了，很多 team 都在一起工作。
- 良好（中文）：这个团队规模过大，多个团队挤在同一工作区里。
- 良好（English）：This team is too large; several teams share one workspace.
- 不良（中文）：创建一个新的 Team 并且把成员拉进来。
- 良好（中文）：创建一个团队并加入成员。
- 良好（English）：Create a team and add members.

## Leader（Leader）

- 不良（中文）：领导智能体负责领导这个领导团队。
- 良好（中文）：Leader 智能体负责指挥整个团队。
- 良好（English）：The Leader agent directs the team.
- 不良（中文）：这个 leader 会 leader 所有成员。
- 良好（中文）：Leader 向所有成员分派任务。
- 良好（English）：The Leader delegates tasks to every Member.

## Member（成员）

- 不良（中文）：成员实例（MemberInstance）是一个成员的实例。
- 良好（中文）：MemberInstance 是成员在运行期的一个实例。
- 良好（English）：A MemberInstance is one runtime instance of a Member.
- 不良（中文）：成员智能体会被成员智能体管理。
- 良好（中文）：Leader 管理成员智能体。
- 良好（English）：The Leader manages Member agents.

## blueprint（blueprint）

- 不良（中文）：蓝图定义了蓝图里的成员蓝图。
- 良好（中文）：blueprint 定义了团队由哪些成员模板组成。
- 良好（English）：A blueprint defines which member templates make up a team.
- 不良（中文）：把蓝图保存成 YAML 蓝图。
- 良好（中文）：把 blueprint 保存为 YAML 文档。
- 良好（English）：Save the blueprint as a YAML document.

## permission（权限）

- 不良（中文）：这个许可允许许可他使用工具许可。
- 良好（中文）：这条权限规则允许他使用该工具。
- 良好（English）：This permission rule allows them to use the tool.
- 不良（中文）：申请权限许可需要审批许可。
- 良好（中文）：权限申请需要经过审批。
- 良好（English）：A permission request goes through approval.

## approval（审批）

- 不良（中文）：审批人审批了这次审批，审批通过。
- 良好（中文）：审批人批准了这次请求。
- 良好（English）：The approver approved the request.
- 不良（中文）：被审批的动作会等待审批结果再审批。
- 良好（中文）：待审批的动作会等待审批结果后再执行。
- 良好（English）：The pending action waits for the approval decision before it runs.

## delegation（委派）

- 不良（中文）：Leader 委托代理把代理任务代理给成员代理。
- 良好（中文）：Leader 把任务委派给成员。
- 良好（English）：The Leader delegates the task to a Member.
- 不良（中文）：这次 delegation 的 delegation 是异步 delegation。
- 良好（中文）：这次委派是异步委派。
- 良好（English）：This delegation is asynchronous.
- 不良（中文）：委派出去的任务要收集结果并汇报进度。
- 良好（中文）：委派之后要收集结果并汇报进度。
- 良好（English）：After delegating, collect the results and report progress.
