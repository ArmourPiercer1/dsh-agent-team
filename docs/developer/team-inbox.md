# Team 入站消息与状态投递

Team 把发给某个 Leader 或成员的事件先写入该接收者的持久邮箱，再由该接收者会话的状态决定何时交付。事件来源包括 `team_send_message`、`team_report_progress`、`team_finish` 的完成通知，以及待处理审批请求生成的审批通知；审批通知由 `watchRequests` 在观察到待处理审批时写入，使用确定性消息 id，重复唤醒不会重复入队。团队 UI 状态、发给其他成员的邮件和未指定接收者的内部变化不进入这个邮箱。

投递规则：

- 接收者正在 `wait_agent` 等待：本次等待立即结束，按到达顺序领取当时待投递队列，并把领取到的消息作为 `wait_agent` 结果返回。结果形如 `{ reason: 'message', messages: [...], pending: { host, team } }`。Team 消息项的 `status` 为 `delivered`；已经交付的项不会再次被等待返回。
- 宿主原生 inbox 中发给该接收者的用户/子代理 steering 消息也会立即结束正在进行的 `wait_agent`：`InboxDelivery` 通过宿主公开的 inbox 读写接口移除该消息，并作为 `origin: 'host'` 项放进本次等待结果。这样宿主指令不会在等待期间静默滞留；同时待处理时先返回宿主 steering 项，再返回 Team 批次。移除后宿主不会在后续轮次再次交付它。
- 接收者处于 idle：若宿主 inbox 仍有原生待处理输入，先让宿主自身的下一轮处理，不抢先注入 Team 批次；否则把当时待投递的 Team 队列作为一条宿主用户消息注入，内容是按到达顺序排列的消息 JSON 数组；注入被宿主接受后消息标记为 `delivered`。
- 接收者正在模型轮次或工具调用中且未调用 `wait_agent`：不注入，Team 消息留在待投递队列；等接收者进入 `wait_agent` 或重新变为 idle 时再按同一规则交付。宿主原生 steering 消息此时留在宿主 inbox，由宿主在边界自行交付。
- 一次等待/注入最多领取一个消息服务 claim 批次（100 项）；超过部分保持原始顺序，在下一次可用点继续交付。`pending` 是本次结果之后仍在等待的数量，供 Leader 看到剩余积压。
- 交付后用 `delivered` 状态移出待投递范围；`team_inbox` 按游标返回的持久记录仍包含 `delivered` 历史，供接收者查询，不需要二次注入。
- 审批通知在领取时按审批记录复核：审批已不再 pending 或 revision 不一致时标记为 `failed`（detail 为 `stale-approval`）并留在历史中，不注入接收者。这样裁决完成的旧审批不会在新一轮里再次打扰 Leader/成员。

实现归属：

- `InboxDelivery` 拥有每个活动会话的订阅、等待者、状态检查和宿主注入；它订阅 Team signals、宿主 `agent/status` 与 `agent/inbox/inserted`，并在 `wait_agent` 进入时立即尝试领取。
- `MessageService` 仍是耐久消息记录和 claim/outcome 来源；`InboxDelivery` 只把处于 `queued` 的消息交付一次，不删除历史记录。`team_status` 的 `pendingInbox` 与等待结果的 `pending` 使用同一份计数。
- 等待结束后若进程在宿主接受与 outcome 持久化之间被强制终止，消息恢复为 `unknown` 而不是重新排队；Team 不自动重放它，以免二次注入。要消除这段窗口，需要宿主提供幂等注入接口。

`team_inbox` 的 `after` 是历史查询游标，不是等待游标；`wait_agent` 只接受 `timeout_ms`，不再使用 `after`。
