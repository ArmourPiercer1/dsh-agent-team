/** Team UI locale dictionaries. */

export type TeamKey =
  | 'nav'
  | 'title'
  | 'empty.title'
  | 'empty.description'
  | 'empty.step1'
  | 'empty.step2'
  | 'empty.step3'
  | 'member.leader'
  | 'member.teammate'
  | 'field.model'
  | 'field.tools'
  | 'field.mcp'
  | 'field.context'
  | 'view.team'
  // repair 20260927 (S1-C1): the projection-store-driven view states —
  // the zero state no longer asserts a definitive "no team" (the old
  // `view.zero` key was removed: only the phase-2 authoritative
  // resolver may say "no association"; phase 1 keeps the creation
  // entry with neutral wording).
  | 'view.projection.loading'
  | 'view.projection.notLoaded'
  | 'view.projection.foreign'
  | 'view.projection.failed'
  // PR #35 second follow-up (P1-A): the AUTHORITATIVE ownership read-state
  // lines — the read-state outcome (not the projection store) decides the
  // zero-state conclusion: a settled `ok/none` is DEFINITIVE (it wins over
  // any stale mirror frame); a failed probe (remote-error / malformed /
  // transport-loss) renders its own line (never a permanent loading); the
  // no-probe-yet case says the ownership read is in flight; a failed probe
  // over a LAST GOOD frame renders the stale banner on the team face.
  | 'view.ownership.loading'
  | 'view.ownership.none'
  | 'view.ownership.teamLoading'
  | 'view.ownership.error'
  | 'view.ownership.malformed'
  | 'view.ownership.transport'
  | 'view.ownership.stale'
  // A4-PR7 W1 — the corrupt-record warning bar (Team-level wording only;
  // RULING 5-B: visibility, never an action label).
  | 'view.corruption.summary'
  | 'view.corruption.leg'
  | 'view.corruption.attributed'
  | 'view.corruption.unattributed'
  | 'view.corruption.truncated'
  // A4-PR7 W4 (finding F1) — the NEUTRAL notice shown when the corrupt-record
  // READ ITSELF failed. Wording law: it states only the availability of the
  // check, so "no corrupt records" and "the check never succeeded" stay
  // distinguishable; it claims no blocked or altered action (RULING 5-B
  // stays warning-first).
  | 'view.corruption.checkUnavailable'
  // A4-PR7 W6 — the marker on the LEDGER ENTRY the corrupt-leg read names by
  // sequence: the strict reader refused the row, so it is not governable and
  // no human can adjudicate it. Owner-ruled copy (2026-10-09); deliberately
  // NOT "失效" — abandonment and stale-denial are different terminal facts.
  | 'view.corruption.entryCorrupt'
  | 'view.refresh'
  | 'view.refreshing'
  | 'view.refresh.failed'
  | 'view.roots.title'
  | 'view.roots.note'
  | 'view.roots.members'
  | 'view.roots.noWorkspace'
  | 'view.roots.cold'
  | 'view.roots.notLive'
  | 'view.timeline.title'
  | 'view.timeline.empty'
  | 'view.timeline.aria'
  | 'view.timeline.running'
  | 'view.members.title'
  | 'view.members.active'
  | 'view.members.created'
  | 'view.members.running'
  | 'view.members.settled'
  | 'view.members.archived'
  | 'view.members.disposed'
  | 'view.members.noInstances'
  | 'view.members.action.empty'
  | 'view.members.waiting'
  | 'view.members.openTeamMode'
  | 'view.members.openOrdinaryMode'
  | 'view.members.openOrdinaryMode.hint'
  | 'view.members.openOrdinaryMode.error'
  | 'view.members.openMode.team'
  | 'view.members.openMode.ordinary'
  | 'view.members.openMode.error'
  | 'view.activity.title'
  | 'view.activity.empty'
  | 'view.activity.member'
  | 'view.activity.in_progress'
  | 'view.activity.completed'
  | 'view.activity.blocked'
  | 'view.ledger.title'
  | 'view.ledger.empty'
  | 'view.ledger.loading'
  | 'view.ledger.remaining'
  | 'view.ledger.retry'
  | 'view.ledger.loadEarlier'
  | 'view.ledger.loadFailed'
  | 'view.ledger.pending'
  | 'view.ledger.resolve.allow'
  | 'view.ledger.resolve.deny'
  | 'view.ledger.resolve.busy'
  | 'view.ledger.resolve.error'
  | 'view.ledger.filter.all'
  | 'view.ledger.filter.team'
  | 'view.ledger.filter.members'
  | 'view.ledger.filter.lifecycle'
  | 'view.ledger.filter.messages'
  | 'view.ledger.filter.controls'
  | 'view.ledger.filter.policy'
  | 'view.ledger.filter.compatibility'
  | 'view.ledger.filter.progress'
  | 'view.ledger.fact.work_admitted'
  | 'view.ledger.fact.member_created'
  | 'view.ledger.fact.lifecycle'
  | 'view.ledger.fact.message'
  | 'view.ledger.fact.control_request'
  | 'view.ledger.fact.control_decision'
  | 'view.ledger.fact.control_consumed'
  | 'view.ledger.fact.progress'
  | 'view.ledger.fact.interval_opened'
  | 'view.ledger.fact.interval_closed'
  | 'view.ledger.fact.policy'
  | 'view.ledger.fact.governance_proposal'
  | 'view.ledger.fact.control_escalation'
  | 'interventions.title'
  | 'interventions.empty'
  | 'interventions.error'
  | 'interventions.terminal'
  | 'interventions.intent'
  | 'interventions.action.allow'
  | 'interventions.action.deny'
  | 'interventions.action.escalate'
  | 'interventions.action.acknowledge'
  | 'interventions.administration'
  | 'interventions.blueprintDefault'
  | 'interventions.noRules'
  // #873 — display-only labels for the raw machine values the intervention
  // panel used to render verbatim (kind/status/responseBehavior, authority
  // rungs, block-scope identity field names). Raw values stay reachable via
  // `title`; unknown/future values still fall open to the raw wire string.
  | 'interventions.kind.approval'
  | 'interventions.kind.warning'
  | 'interventions.kind.error'
  | 'interventions.status.open'
  | 'interventions.status.acknowledged'
  | 'interventions.status.resolved'
  | 'interventions.status.authorityUnavailable'
  | 'interventions.status.stale'
  | 'interventions.response.informational'
  | 'interventions.response.waitForResponse'
  | 'interventions.authority.member'
  | 'interventions.authority.leader'
  | 'interventions.authority.humanUser'
  | 'interventions.authority.humanAdmin'
  | 'interventions.scope.kind'
  | 'interventions.scope.operationFingerprint'
  | 'view.ledger.decision.allow'
  | 'view.ledger.decision.deny'
  | 'view.ledger.decision.stale_denied'
  // F9U (gate-review supplements) — the UI §26.2 control-request detail
  // field labels, the §26.4 external hard policy two-line display, and
  // the served-version-gated read-only note.
  | 'view.ledger.control.requester'
  | 'view.ledger.control.kind'
  | 'view.ledger.control.action'
  | 'view.ledger.control.tool'
  | 'view.ledger.control.reason'
  | 'view.ledger.control.time'
  | 'view.ledger.control.status'
  | 'view.ledger.control.status.pending'
  | 'view.ledger.control.authority'
  | 'view.ledger.control.human'
  | 'view.ledger.control.readOnly'
  // PR #56 — the durable subject / VISIBLE requestId / explicit
  // rendering-mode / wire-sourced digest / lossless payload labels and
  // the recovery-integrity banner.
  | 'view.ledger.control.subject'
  | 'view.ledger.control.requestId'
  | 'view.ledger.control.renderMode'
  | 'view.ledger.control.digest'
  | 'view.ledger.control.payload'
  | 'view.ledger.control.scopeNotes'
  | 'view.ledger.control.cannotReview'
  | 'view.ledger.externalPolicy.teamDecision'
  | 'view.ledger.externalPolicy.execution'
  | 'intent.startHere'
  | 'intent.title'
  | 'intent.blueprint'
  | 'intent.blueprint.placeholder'
  | 'intent.blueprint.loading'
  | 'intent.blueprint.error'
  | 'intent.blueprint.refresh'
  | 'intent.blueprint.empty'
  | 'intent.revision'
  | 'intent.workspace'
  | 'intent.workspace.placeholder'
  | 'intent.workspace.unsetHint'
  | 'intent.workspace.emptyHint'
  | 'intent.preset'
  | 'intent.preset.placeholder'
  | 'intent.preset.hint'
  | 'intent.preset.brokenOption'
  | 'intent.preset.broken'
  | 'intent.initialWork'
  | 'intent.initialWork.placeholder'
  | 'intent.compatibility'
  | 'intent.compatibility.checking'
  | 'intent.compatibility.needBlueprint'
  | 'intent.createdNotice'
  | 'intent.compatibility.ready'
  | 'intent.compatibility.degraded'
  | 'intent.compatibility.fatal'
  | 'intent.compatibility.unknown'
  | 'intent.compatibility.owner'
  | 'intent.compatibility.subjects'
  | 'intent.ack'
  | 'intent.create'
  | 'intent.createAndSend'
  | 'intent.acknowledge'
  | 'intent.creating'
  | 'intent.error'
  | 'intent.retry'
  | 'intent.cancel'
  | 'intent.rootKept'
  | 'intent.workError'
  | 'intent.workKept'
  | 'intent.fatal.preset'
  | 'intent.fatal.presetIncompatible'
  | 'member.action.sendWork'
  | 'member.action.followup'
  | 'member.action.resume'
  | 'member.action.message'
  | 'member.action.archive'
  | 'member.action.restore'
  | 'member.action.dispose'
  | 'member.action.create'
  | 'member.command.pending'
  | 'member.command.error'
  // PD-34 (MEMBER-STOP): the per-Member stop copy. The label/hint state the
  // scope explicitly; the Leader keys are a DIFFERENT action with different
  // copy (turn-only, no propagation to delegated Members).
  | 'member.stop.label'
  | 'member.stop.hint'
  | 'member.stop.stopped'
  | 'member.stop.contradicted'
  | 'member.stop.unverified'
  | 'member.stop.noGoal'
  | 'member.stop.already'
  | 'member.stop.error'
  | 'member.stop.unavailable'
  | 'member.stop.leader.label'
  | 'member.stop.leader.hint'
  | 'member.stop.leader.note'
  | 'member.stop.leader.error'
  | 'member.dialog.close'
  | 'member.create.title'
  | 'member.create.template'
  | 'member.create.label'
  | 'member.create.label.placeholder'
  | 'member.create.group'
  | 'member.create.workspace'
  | 'member.create.fresh'
  | 'member.create.submit'
  | 'member.create.cancel'
  | 'member.send.title'
  | 'member.send.prompt'
  | 'member.send.prompt.placeholder'
  | 'member.send.submit'
  | 'member.send.cancel'
  | 'member.message.title'
  | 'member.message.subject'
  | 'member.message.body'
  | 'member.message.body.placeholder'
  | 'member.message.submit'
  | 'member.message.cancel'
  | 'member.archive.title'
  | 'member.archive.running'
  | 'member.archive.plain'
  | 'member.archive.confirm'
  | 'member.archive.cancel'
  | 'member.dispose.title'
  | 'member.dispose.body'
  | 'member.dispose.confirm'
  | 'member.dispose.cancel'
  | 'dock.title'
  | 'dock.running'
  | 'dock.pending'
  | 'dock.jump'
  | 'dock.jumpHint'
  | 'dock.expand'
  | 'dock.collapse'
  | 'dock.members.empty'
  | 'dock.activities.empty'
  | 'marker.progress'
  | 'marker.decision'
  // P9-T8 (S5-C/S5-D): governance surfaces + handoff + legacy zero-state.
  | 'governance.compatibility'
  | 'governance.title'
  | 'governance.compatibility.badge.pass'
  | 'governance.compatibility.badge.degraded'
  | 'governance.compatibility.badge.actionRequired'
  | 'governance.compatibility.badge.fatal'
  | 'governance.compatibility.counts'
  | 'governance.compatibility.generation'
  | 'governance.compatibility.probed'
  | 'governance.compatibility.freshRead'
  | 'governance.compatibility.readCounts'
  | 'governance.compatibility.review'
  | 'governance.compatibility.recheck'
  | 'governance.compatibility.recheckHelp'
  | 'governance.compatibility.ack'
  | 'governance.compatibility.ackDisabled'
  | 'governance.policy.header'
  | 'governance.policy.help'
  | 'governance.policy.review'
  | 'governance.policy.commit'
  | 'governance.policy.preview'
  | 'governance.policy.cell.locked'
  | 'governance.policy.entry.none'
  | 'governance.policy.entry.allow'
  | 'governance.policy.entry.deny'
  | 'governance.policy.items'
  | 'governance.effectiveConfig'
  | 'governance.effectiveConfig.empty'
  | 'governance.lane.suppressed'
  | 'governance.lane.unavailable'
  | 'governance.lane.effectiveFrom'
  | 'governance.hardPolicy'
  | 'governance.override.show'
  | 'governance.override.set'
  | 'governance.override.reset'
  | 'governance.override.none'
  | 'governance.override.reading'
  | 'governance.reading'
  | 'governance.pending'
  | 'governance.error'
  // repair 20260927 (S1-C2): the split result of a SUCCESSFUL command
  // whose post-command pull round trip failed — expressed SEPARATELY
  // from the command result (never re-fired on a failed read).
  | 'governance.pullError'
  | 'handoff.title'
  | 'handoff.source'
  | 'handoff.generate'
  | 'handoff.preparing'
  | 'handoff.ready'
  | 'handoff.preview'
  | 'handoff.failed'
  | 'handoff.retry'
  | 'handoff.continue'
  | 'handoff.cancel'
  | 'handoff.canceled'
  | 'handoff.provenance'
  | 'legacy.banner.line1'
  | 'legacy.banner.line2'
  | 'legacy.banner.line3'
  | 'legacy.summary'
  | 'legacy.counts'
  | 'legacy.inspectError'
  | 'entry.label'

/** Simplified Chinese UI strings for every {@link TeamKey}. */
export const zh: Record<TeamKey, string> = {
  'nav': '团队',
  'title': '团队成员配置',
  'empty.title': '未配置团队成员',
  'empty.description': '在以下目录创建 Markdown 定义文件以配置团队成员：',
  'empty.step1': '全局：$DSH_HOME/teammates/*.md',
  'empty.step2': '项目级：.dsh/teammates/*.md',
  'empty.step3': '需要恰好一个 role: leader 的定义',
  'member.leader': '领导者',
  'member.teammate': '队员',
  'field.model': '模型',
  'field.tools': '工具',
  'field.mcp': 'MCP 服务器',
  'field.context': '上下文策略',
  'view.team': '团队',
  'view.projection.loading': '正在加载团队信息…',
  'view.projection.notLoaded': '团队信息尚未成功加载，正在重试',
  'view.projection.foreign': '当前会话未能关联到团队（可能是普通会话）',
  'view.projection.failed': '团队信息加载失败',
  // PR #35 second follow-up (P1-A): the authoritative ownership read-state
  // lines (see the key list above).
  'view.ownership.loading': '正在读取团队归属…',
  'view.ownership.none': '已确认当前会话未加入团队',
  'view.ownership.teamLoading': '正在加载团队状态…',
  'view.ownership.error': '团队归属读取失败 — {code}: {message}',
  'view.ownership.malformed': '团队归属响应异常 — {reason}',
  'view.ownership.transport': '无法读取团队归属，等待连接恢复',
  'view.ownership.stale': '团队归属刷新失败，当前显示上次成功的数据',
  'view.corruption.summary': '控制账本存在无法解析的损坏记录（仅提示，不改变执行语义）',
  'view.corruption.leg': '记录',
  'view.corruption.attributed': '该记录自带归属线索（行内披露，未必指明是哪个成员）',
  'view.corruption.unattributed': '无法归属到具体成员（团队级提示）',
  'view.corruption.truncated': '其余损坏记录未在此列出',
  'view.corruption.checkUnavailable': '审批记录完整性检查暂不可用，无法确认是否存在损坏记录（仅提示，不改变执行语义）— 请刷新重试',
  'view.corruption.entryCorrupt': '损坏 · 不可裁决',
  'view.refresh': '刷新团队视图',
  'view.refreshing': '正在更新…',
  'view.refresh.failed': '更新失败，当前显示上次成功的数据',
  'view.roots.title': '已持久化的团队',
  'view.roots.note': '读取持久化团队失败：{message}',
  'view.roots.members': '{count} 名成员',
  'view.roots.noWorkspace': '（无默认工作区）',
  'view.roots.cold': '该 Team 根未能复活（COLD）：{code}（{cause}）— {message}；不会被静默降级为普通 Agent，Leader 工具面不会挂载',
  'view.roots.notLive': '未激活（当前无活的 Leader Agent）',
  'view.timeline.title': '时间线',
  'view.timeline.empty': '暂无委派记录',
  'view.timeline.aria': '团队委派时间线：滚轮缩放，拖拽平移，方向键平移，按 0 复位',
  'view.timeline.running': '进行中',
  'view.members.title': '成员组',
  'view.members.active': '{count} 已激活',
  'view.members.created': '已创建',
  'view.members.running': '已激活',
  'view.members.settled': '已结算',
  'view.members.archived': '已归档',
  'view.members.disposed': '已处置',
  'view.members.noInstances': '尚无实例',
  'view.members.action.empty': '暂无动作',
  'view.members.waiting': '{count} 项待裁决',
  'view.members.openTeamMode': '以 Team 模式打开 / 回到 Leader',
  'view.members.openOrdinaryMode': '以普通模式打开',
  'view.members.openOrdinaryMode.hint': '不执行 Team ensure；以普通 Session Agent 激活',
  'view.members.openOrdinaryMode.error': '以普通模式打开失败：{code}: {message}',
  'view.members.openMode.team': 'Team 模式',
  'view.members.openMode.ordinary': '普通模式',
  'view.members.openMode.error': '以 Team 模式打开失败：{code}: {message}',
  'view.activity.title': '活动与进度',
  'view.activity.empty': '暂无活动进度',
  'view.activity.member': '负责人 {member}',
  'view.activity.in_progress': '进行中',
  'view.activity.completed': '已完成',
  'view.activity.blocked': '受阻',
  'view.ledger.title': '团队事件',
  'view.ledger.empty': '暂无团队事件',
  'view.ledger.loading': '正在加载团队事件…',
  'view.ledger.remaining': '还有 {count} 条事件未加载',
  'view.ledger.retry': '重试',
  'view.ledger.loadEarlier': '加载更早',
  'view.ledger.loadFailed': '事件加载失败：{message}',
  'view.ledger.pending': '等待裁决',
  'view.ledger.resolve.allow': '允许',
  'view.ledger.resolve.deny': '拒绝',
  'view.ledger.resolve.busy': '裁决中…',
  'view.ledger.resolve.error': '裁决失败（{code}）：{message}',
  'view.ledger.filter.all': '全部',
  'view.ledger.filter.team': '团队',
  'view.ledger.filter.members': '成员',
  'view.ledger.filter.lifecycle': '生命周期',
  'view.ledger.filter.messages': '消息',
  'view.ledger.filter.controls': '控制',
  'view.ledger.filter.policy': '策略',
  'view.ledger.filter.compatibility': '兼容',
  'view.ledger.filter.progress': '进度',
  'view.ledger.fact.work_admitted': '工作准入',
  'view.ledger.fact.member_created': '成员创建',
  'view.ledger.fact.lifecycle': '生命周期',
  'view.ledger.fact.message': '消息',
  'view.ledger.fact.control_request': '控制请求',
  'view.ledger.fact.control_decision': '控制裁决',
  'view.ledger.fact.control_consumed': '裁决消费',
  'view.ledger.fact.progress': '进度',
  'view.ledger.fact.interval_opened': '活动开始',
  'view.ledger.fact.interval_closed': '活动结束',
  'view.ledger.fact.policy': '策略变更',
  'view.ledger.fact.governance_proposal': '治理提案',
  'view.ledger.fact.control_escalation': '控制升级',
  'interventions.title': '治理介入',
  'interventions.empty': '当前没有介入项。',
  'interventions.error': '错误：{message}',
  'interventions.terminal': '终态：{evidence}',
  'interventions.intent': '意图（非权威展示，身份以指纹为准）',
  'interventions.action.allow': '允许',
  'interventions.action.deny': '拒绝',
  'interventions.action.escalate': '升级',
  'interventions.action.acknowledge': '确认',
  'interventions.administration': '权限管理',
  'interventions.blueprintDefault': '蓝图默认',
  'interventions.noRules': '无生效规则。',
  // #873: display-only labels (raw wire values remain in `title`).
  'interventions.kind.approval': '审批',
  'interventions.kind.warning': '告警',
  'interventions.kind.error': '错误',
  'interventions.status.open': '待处理',
  'interventions.status.acknowledged': '已确认',
  'interventions.status.resolved': '已解决',
  'interventions.status.authorityUnavailable': '无可用审批人',
  'interventions.status.stale': '已过期',
  'interventions.response.informational': '仅供参考',
  'interventions.response.waitForResponse': '等待回应',
  'interventions.authority.member': '成员',
  'interventions.authority.leader': 'Leader',
  'interventions.authority.humanUser': '人类用户',
  'interventions.authority.humanAdmin': '人类管理员',
  'interventions.scope.kind': '类型',
  'interventions.scope.operationFingerprint': '操作指纹',
  'view.ledger.decision.allow': '允许',
  'view.ledger.decision.deny': '拒绝',
  'view.ledger.decision.stale_denied': '过期拒绝',
  'view.ledger.control.requester': '请求方',
  'view.ledger.control.kind': '请求类型',
  'view.ledger.control.action': '请求操作',
  'view.ledger.control.tool': '工具',
  'view.ledger.control.reason': '原因',
  'view.ledger.control.time': '创建时间',
  'view.ledger.control.status': '当前状态',
  'view.ledger.control.status.pending': '等待裁决',
  'view.ledger.control.authority': '请求权限',
  'view.ledger.control.human': '人工',
  'view.ledger.control.readOnly': '当前宿主未提供 v4 人工控制裁决，此面板为只读。',
  'view.ledger.control.subject': '控制对象',
  'view.ledger.control.requestId': '请求编号',
  'view.ledger.control.renderMode': '渲染模式',
  'view.ledger.control.digest': 'ledger wire: reviewPayloadDigest（账本线值）',
  'view.ledger.control.payload': '审阅载荷 reviewPayload（线载 JSON 全文）',
  'view.ledger.control.scopeNotes': '授权范围 consent scope',
  'view.ledger.control.cannotReview': '无法完整审阅：审阅载荷或其摘要缺失/损坏——已禁用“允许”（“拒绝”仍可用）。',
  'view.ledger.externalPolicy.teamDecision': '团队裁决：已允许',
  'view.ledger.externalPolicy.execution': '执行：被托管策略阻止',
  'intent.startHere': '从此处开始团队',
  'intent.title': '新建团队',
  'intent.blueprint': '团队蓝图',
  'intent.blueprint.placeholder': '选择蓝图…',
  'intent.blueprint.loading': '正在加载蓝图目录…',
  'intent.blueprint.error': '蓝图目录加载失败：{message}',
  'intent.blueprint.refresh': '刷新蓝图目录',
  'intent.blueprint.empty': '没有可用蓝图',
  'intent.revision': '修订',
  'intent.workspace': '默认工作区',
  'intent.workspace.placeholder': '(未选择)',
  // Issue #854: the create path registers the runtime default directory as a
  // Workspace and attaches the root to it (team-mount-core's
  // attachCreatedRootToWorkspace), so these hints must NOT claim the team is
  // ungrouped or unrecoverable — that contradicted the live behavior.
  'intent.workspace.unsetHint': '未选择工作区：创建时会自动登记运行时默认目录为工作区，团队归入该工作区（侧边栏可分组，刷新/重启后仍可恢复）。想放进指定目录，请在上方选择。',
  'intent.workspace.emptyHint': '当前没有登记任何工作区：创建时会自动登记运行时默认目录为工作区，团队归入该工作区（刷新/重启后仍可恢复）。也可以先关闭本窗口，在侧边栏「添加工作区」登记别的目录后再创建。',
  'intent.preset': '运行时预设',
  'intent.preset.placeholder': '选择运行时预设…',
  'intent.preset.hint': '选择团队运行的 Agent 预设；切换会重新运行兼容性检查。',
  'intent.preset.brokenOption': '{preset}（不可用：{reason}）',
  'intent.preset.broken': '运行时预设 {preset} 无法在当前宿主挂载：{reason}。请选择其他运行时预设后再创建团队。',
  'intent.initialWork': '初始任务（可选）',
  'intent.initialWork.placeholder': '交给 Leader 的初始任务…',
  'intent.compatibility': '兼容性',
  'intent.compatibility.checking': '正在检查兼容性…',
  'intent.compatibility.needBlueprint': '先选择一个团队蓝图：选定后会自动运行兼容性检查，创建按钮才会启用。',
  'intent.createdNotice': '团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。',
  'intent.compatibility.ready': '✓ 就绪',
  'intent.compatibility.degraded': '已按确认降级运行',
  'intent.compatibility.fatal': '✕ 团队无法创建',
  'intent.compatibility.unknown': '兼容性结果无法识别：{message}',
  'intent.compatibility.owner': '需求',
  'intent.compatibility.subjects': '不可用',
  'intent.ack': '我已了解上述降级，继续创建',
  'intent.create': '创建团队',
  'intent.createAndSend': '创建并发送',
  'intent.acknowledge': '确认警告并创建',
  'intent.creating': '正在创建…',
  'intent.error': '创建失败：{message}',
  'intent.retry': '重试',
  'intent.cancel': '取消',
  'intent.rootKept': 'Root 会话 ID 已保留；团队创建失败，可重试（本面板内重试复用同一 ID；关闭面板后重试会新铸 ID）。',
  'intent.workError': '初始任务发送失败：{message}',
  'intent.workKept': '团队已创建且 Root 已打开；初始任务未投递，可重试（重试复用同一任务令牌，Root 保持打开）。',
  'intent.fatal.preset': '该运行时预设拥有完整的系统人格，无法承载此团队蓝图的 Leader/Member 身份（不改变 DSH 核心语义）。',
  'intent.fatal.presetIncompatible': '该运行时预设未提供团队所需的可组合标准人格 — 请选择具备标准人格（或不附加人格）的运行时预设以继续。',
  'member.action.sendWork': '发送任务…',
  'member.action.followup': '发送跟进',
  'member.action.resume': '恢复…',
  'member.action.message': '发送消息…',
  'member.action.archive': '归档',
  'member.action.restore': '恢复',
  'member.action.dispose': '处置',
  'member.action.create': '创建成员实例',
  'member.command.pending': '处理中…',
  'member.command.error': '命令失败：{code}: {message}',
  // PD-34: per-Member stop. The hint is the semantic contract: this stops
  // THIS Member's goal + current turn, not the team, and not by archive.
  'member.stop.label': '停止此成员',
  'member.stop.hint': '暂停该成员的目标并中止其当前回合（可稍后 resume）；pause 确认后不再有新的续轮，确认前已开始的调用可能仍会完成。不影响其他成员，也不等同于归档。',
  'member.stop.stopped': '已停止：目标 phase={phase}（rev {revision}），回合中止={cancel}',
  'member.stop.contradicted': '暂停已写入（rev {revision}），但最新读取仍是 {phase}：未确认停止，请重试或核对；回合中止={cancel}',
  'member.stop.unverified': '暂停已写入（rev {revision}），但未能确认最终状态（重读失败）；请重试或核对；回合中止={cancel}',
  'member.stop.noGoal': '该成员当前没有目标；回合中止={cancel}',
  'member.stop.already': '该成员的目标已是 {phase}，无需再暂停；回合中止={cancel}',
  'member.stop.error': '停止失败：{code}: {message}',
  'member.stop.unavailable': '当前 Host 未提供 goals/session 命名空间，无法停止该成员（未做本地模拟）',
  'member.stop.leader.label': '停止 Leader 当前回合',
  'member.stop.leader.hint': '只停止 Leader 这一回合；已委派的成员不会被停止（Preview 的 Stop 语义是按成员的）。',
  'member.stop.leader.note': '已请求停止 Leader 当前回合（cancel={cancel}）；已委派的成员继续运行。',
  'member.stop.leader.error': '停止 Leader 当前回合失败：{code}: {message}',
  'member.dialog.close': '关闭',
  'member.create.title': '创建成员实例',
  'member.create.template': '模板',
  'member.create.label': '标签',
  'member.create.label.placeholder': '例如：研究员-1',
  'member.create.group': '分组（可选）',
  'member.create.workspace': '工作区（可选）',
  'member.create.fresh': '新的委派会创建新实例。',
  'member.create.submit': '创建',
  'member.create.cancel': '取消',
  'member.send.title': '向 {member} 发送任务',
  'member.send.prompt': '任务内容',
  'member.send.prompt.placeholder': '描述要交给该成员的工作…',
  'member.send.submit': '发送',
  'member.send.cancel': '取消',
  'member.message.title': '给 {member} 发消息',
  'member.message.subject': '主题（可选）',
  'member.message.body': '消息内容',
  'member.message.body.placeholder': '消息正文…',
  'member.message.submit': '发送消息',
  'member.message.cancel': '取消',
  'member.archive.title': '归档该成员？',
  'member.archive.running': '该成员正在运行。归档将停止当前工作，并在归档前排空其驻留子成员。',
  'member.archive.plain': '归档后，该成员将不再接收新的团队任务，直到恢复。',
  'member.archive.confirm': '归档',
  'member.archive.cancel': '取消',
  'member.dispose.title': '处置该成员？',
  'member.dispose.body': '该成员无法再恢复或接收新的团队任务。其会话历史、Chat、Trajectory 与团队审计历史将保留。',
  'member.dispose.confirm': '处置',
  'member.dispose.cancel': '取消',
  'dock.title': '团队',
  'dock.running': '{count} 已激活',
  'dock.pending': '{count} 待裁决',
  'dock.jump': '打开团队标签页',
  'dock.jumpHint': '团队页在会话标题下方的标签栏里（对话 / 轨迹 / 团队）——点「团队」即可。新团队还没有发出第一条指令时，标题栏不显示标签，先在下面输入框发一条消息，标签栏出现后点「团队」。这里只显示摘要。',
  'dock.expand': '展开团队概览',
  'dock.collapse': '收起团队概览',
  'dock.members.empty': '暂无成员状态',
  'dock.activities.empty': '暂无活动进度',
  'marker.progress': '进度',
  'marker.decision': '裁决',
  'governance.compatibility': '兼容性',
  'governance.title': '治理',
  'governance.compatibility.badge.pass': '✓ 兼容',
  'governance.compatibility.badge.degraded': '⚠ 降级',
  'governance.compatibility.badge.actionRequired': '⚠ 需要处理',
  'governance.compatibility.badge.fatal': '✕ 结构性错误',
  'governance.compatibility.counts': '{warning} 项警告 · {fatal} 项致命 · {acknowledged} 项已确认',
  'governance.compatibility.generation': '代数 {generation}',
  'governance.compatibility.probed': '最后探测于 {at}',
  'governance.compatibility.freshRead': '最新兼容性读取',
  'governance.compatibility.readCounts': '{pass} 项通过 · {warning} 项警告 · {fatal} 项致命 · {unacked} 项未确认警告 · {stale} 项过期确认',
  'governance.compatibility.review': '审查',
  'governance.compatibility.recheck': '重新检查',
  'governance.compatibility.recheckHelp': '重新检查会生成新的兼容性代数；旧的确认不会自动覆盖新代数。',
  'governance.compatibility.ack': '确认警告',
  'governance.compatibility.ackDisabled': '兼容汇总只暴露聚合计数，未暴露逐项确认标识；无法逐项确认。',
  'governance.policy.header': '策略 [ {state} ]',
  'governance.policy.help': '策略控制团队当前的运行时治理范围，不代表任务进度。',
  'governance.policy.review': '审查',
  'governance.policy.commit': '提交',
  'governance.policy.preview': '将提交：{capabilities}',
  'governance.policy.cell.locked': '已锁定',
  'governance.policy.entry.none': '未设置',
  'governance.policy.entry.allow': '允许',
  'governance.policy.entry.deny': '拒绝',
  'governance.policy.items': '条目',
  'governance.effectiveConfig': '生效配置',
  'governance.effectiveConfig.empty': '该成员暂无生效配置数据',
  'governance.lane.suppressed': '已抑制',
  'governance.lane.unavailable': '不可用',
  'governance.lane.effectiveFrom': '自 {step} 生效',
  'governance.hardPolicy': '请求：{requested} / 生效：{effective} / 原因：{reason}',
  'governance.override.show': '查看覆盖',
  'governance.override.set': '设置覆盖',
  'governance.override.reset': '重置覆盖',
  'governance.override.none': '无显式人工覆盖',
  'governance.override.reading': '正在读取覆盖…',
  'governance.reading': '正在读取…',
  'governance.pending': '处理中…',
  'governance.error': '错误：{message}',
  'governance.pullError': '命令已完成，但团队视图更新失败：{code}：{message}',
  'handoff.title': '上下文交接',
  'handoff.source': '源会话："{id}"',
  'handoff.generate': '生成一次性摘要',
  'handoff.preparing': '正在生成摘要…',
  'handoff.ready': '摘要已就绪',
  'handoff.preview': '预览',
  'handoff.failed': '上下文交接失败：{message}',
  'handoff.retry': '重试',
  'handoff.continue': '不带交接继续',
  'handoff.cancel': '取消',
  'handoff.canceled': '交接已取消',
  'handoff.provenance': '源自会话：{id}',
  'legacy.banner.line1': '本会话由旧版 Team 实现创建。',
  'legacy.banner.line2': 'Team vNext 不会将其作为 vNext 团队恢复或变更。',
  'legacy.banner.line3': '历史 Chat 与 Trajectory 仍可访问。',
  'legacy.summary': '已解码的旧版团队摘要（只读）',
  'legacy.counts': '{roster} 名花名册成员 · {sessions} 个扫描会话',
  'legacy.inspectError': '旧版团队检查失败：{message}',
  'entry.label': '新建团队',
}

/** English UI strings for every {@link TeamKey}. */
export const en: Record<TeamKey, string> = {
  'nav': 'Team',
  'title': 'Team Member Configuration',
  'empty.title': 'No Team Members Configured',
  'empty.description': 'Create Markdown definition files in one of these directories:',
  'empty.step1': 'Global: $DSH_HOME/teammates/*.md',
  'empty.step2': 'Project: .dsh/teammates/*.md',
  'empty.step3': 'Exactly one definition must have role: leader',
  'member.leader': 'Leader',
  'member.teammate': 'Teammate',
  'field.model': 'Model',
  'field.tools': 'Tools',
  'field.mcp': 'MCP Servers',
  'field.context': 'Context Policy',
  'view.team': 'Team',
  'view.projection.loading': 'Loading team info…',
  'view.projection.notLoaded': 'Team info has not loaded yet — retrying',
  'view.projection.foreign': 'This session could not be linked to a team (it may be an ordinary session)',
  'view.projection.failed': 'Failed to load team info',
  // PR #35 second follow-up (P1-A): the authoritative ownership read-state
  // lines (English).
  'view.ownership.loading': 'Reading team ownership…',
  'view.ownership.none': 'Confirmed: this session is not part of a team',
  'view.ownership.teamLoading': 'Loading team state…',
  'view.ownership.error': 'Team ownership read failed — {code}: {message}',
  'view.ownership.malformed': 'Malformed team ownership response — {reason}',
  'view.ownership.transport': 'Cannot read team ownership; waiting for the connection to restore',
  'view.ownership.stale': 'Team ownership refresh failed; showing the last successfully loaded data',
  'view.corruption.summary': 'The control ledger carries corrupt records that cannot be parsed (visibility notice only — execution semantics are unchanged)',
  'view.corruption.leg': 'record',
  'view.corruption.attributed': 'the record carries its own attribution clue (disclosed in-row; it may not name which member)',
  'view.corruption.unattributed': 'not attributable to a specific member (team-level notice)',
  'view.corruption.truncated': 'further corrupt records are not listed here',
  'view.corruption.checkUnavailable': 'The approval-record integrity check is unavailable: corrupt records can be neither confirmed nor ruled out (notice only — execution semantics are unchanged) — refresh to retry',
  'view.corruption.entryCorrupt': 'corrupt record — cannot be adjudicated',
  'view.refresh': 'Refresh team view',
  'view.refreshing': 'Refreshing…',
  'view.refresh.failed': 'Update failed — showing the last successfully loaded data',
  'view.roots.title': 'Persisted teams',
  'view.roots.note': 'Failed to read the persisted teams: {message}',
  'view.roots.members': '{count} member(s)',
  'view.roots.noWorkspace': '(no default workspace)',
  'view.roots.cold': 'This Team root could not be revived (COLD): {code} ({cause}) — {message}; it is never silently demoted to a plain Agent, so the Leader tool surface stays unmounted',
  'view.roots.notLive': 'Not live (no live Leader agent)',
  'view.timeline.title': 'Timeline',
  'view.timeline.empty': 'No delegations yet',
  'view.timeline.aria': 'Team delegation timeline: wheel to zoom, drag to pan, arrow keys to pan, press 0 to reset',
  'view.timeline.running': 'In progress',
  'view.members.title': 'Members',
  'view.members.active': '{count} activated',
  'view.members.created': 'Created',
  'view.members.running': 'Activated',
  'view.members.settled': 'Settled',
  'view.members.archived': 'Archived',
  'view.members.disposed': 'Disposed',
  'view.members.noInstances': 'No instances yet',
  'view.members.action.empty': 'No action yet',
  'view.members.waiting': '{count} pending',
  'view.members.openTeamMode': 'Open in Team mode / back to Leader',
  'view.members.openOrdinaryMode': 'Open in ordinary mode',
  'view.members.openOrdinaryMode.hint': 'No Team ensure is performed; activated as an ordinary Session Agent',
  'view.members.openOrdinaryMode.error': 'Failed to open in ordinary mode: {code}: {message}',
  'view.members.openMode.team': 'Team mode',
  'view.members.openMode.ordinary': 'Ordinary mode',
  'view.members.openMode.error': 'Failed to open in Team mode: {code}: {message}',
  'view.activity.title': 'Activity & Progress',
  'view.activity.empty': 'No activity progress yet',
  'view.activity.member': 'Assignee {member}',
  'view.activity.in_progress': 'In progress',
  'view.activity.completed': 'Completed',
  'view.activity.blocked': 'Blocked',
  'view.ledger.title': 'Team events',
  'view.ledger.empty': 'No team events yet',
  'view.ledger.loading': 'Loading team events…',
  'view.ledger.remaining': '{count} event(s) not loaded yet',
  'view.ledger.retry': 'Retry',
  'view.ledger.loadEarlier': 'Load earlier',
  'view.ledger.loadFailed': 'Loading events failed: {message}',
  'view.ledger.pending': 'Pending decision',
  'view.ledger.resolve.allow': 'Allow',
  'view.ledger.resolve.deny': 'Deny',
  'view.ledger.resolve.busy': 'Resolving…',
  'view.ledger.resolve.error': 'Resolve failed ({code}): {message}',
  'view.ledger.filter.all': 'All',
  'view.ledger.filter.team': 'Team',
  'view.ledger.filter.members': 'Members',
  'view.ledger.filter.lifecycle': 'Lifecycle',
  'view.ledger.filter.messages': 'Messages',
  'view.ledger.filter.controls': 'Controls',
  'view.ledger.filter.policy': 'Policy',
  'view.ledger.filter.compatibility': 'Compatibility',
  'view.ledger.filter.progress': 'Progress',
  'view.ledger.fact.work_admitted': 'Work admitted',
  'view.ledger.fact.member_created': 'Member created',
  'view.ledger.fact.lifecycle': 'Lifecycle',
  'view.ledger.fact.message': 'Message',
  'view.ledger.fact.control_request': 'Control request',
  'view.ledger.fact.control_decision': 'Control decision',
  'view.ledger.fact.control_consumed': 'Decision consumed',
  'view.ledger.fact.progress': 'Progress',
  'view.ledger.fact.interval_opened': 'Interval opened',
  'view.ledger.fact.interval_closed': 'Interval closed',
  'view.ledger.fact.policy': 'Policy change',
  'view.ledger.fact.governance_proposal': 'Governance proposal',
  'view.ledger.fact.control_escalation': 'Control escalation',
  'interventions.title': 'Governance interventions',
  'interventions.empty': 'No interventions are currently projected.',
  'interventions.error': 'Error: {message}',
  'interventions.terminal': 'Terminal: {evidence}',
  'interventions.intent': 'intent (non-authoritative display; the fingerprint is the identity)',
  'interventions.action.allow': 'Allow',
  'interventions.action.deny': 'Deny',
  'interventions.action.escalate': 'Escalate',
  'interventions.action.acknowledge': 'Acknowledge',
  'interventions.administration': 'Permission administration',
  'interventions.blueprintDefault': 'blueprint default',
  'interventions.noRules': 'No effective rules.',
  // #873: byte-identical to the raw wire values, so the English UI renders
  // exactly as before while zh gains translations.
  'interventions.kind.approval': 'approval',
  'interventions.kind.warning': 'warning',
  'interventions.kind.error': 'error',
  'interventions.status.open': 'open',
  'interventions.status.acknowledged': 'acknowledged',
  'interventions.status.resolved': 'resolved',
  'interventions.status.authorityUnavailable': 'authority-unavailable',
  'interventions.status.stale': 'stale',
  'interventions.response.informational': 'informational',
  'interventions.response.waitForResponse': 'wait-for-response',
  'interventions.authority.member': 'member',
  'interventions.authority.leader': 'leader',
  'interventions.authority.humanUser': 'human-user',
  'interventions.authority.humanAdmin': 'human-admin',
  'interventions.scope.kind': 'kind',
  'interventions.scope.operationFingerprint': 'operationFingerprint',
  'view.ledger.decision.allow': 'Allowed',
  'view.ledger.decision.deny': 'Denied',
  'view.ledger.decision.stale_denied': 'Stale denied',
  'view.ledger.control.requester': 'Requester',
  'view.ledger.control.kind': 'Request kind',
  'view.ledger.control.action': 'Requested operation',
  'view.ledger.control.tool': 'Tool',
  'view.ledger.control.reason': 'Reason',
  'view.ledger.control.time': 'Creation time',
  'view.ledger.control.status': 'Current status',
  'view.ledger.control.status.pending': 'Pending decision',
  'view.ledger.control.authority': 'Requested authority',
  'view.ledger.control.human': 'Human',
  'view.ledger.control.readOnly': 'The served host does not serve the v4 human control resolution; this panel is read-only.',
  'view.ledger.control.subject': 'Control subject',
  'view.ledger.control.requestId': 'Request ID',
  'view.ledger.control.renderMode': 'Rendering mode',
  'view.ledger.control.digest': 'ledger wire: reviewPayloadDigest',
  'view.ledger.control.payload': 'reviewPayload (wire JSON, full text)',
  'view.ledger.control.scopeNotes': 'consent scope',
  'view.ledger.control.cannotReview': 'Cannot fully review: the reviewed payload or its digest is missing or corrupted — Allow is disabled (Deny stays available).',
  'view.ledger.externalPolicy.teamDecision': 'Team decision: Allowed',
  'view.ledger.externalPolicy.execution': 'Execution: Blocked by managed policy',
  'intent.startHere': 'Start Team from Here',
  'intent.title': 'New Team',
  'intent.blueprint': 'Team blueprint',
  'intent.blueprint.placeholder': 'Select a blueprint…',
  'intent.blueprint.loading': 'Loading the blueprint catalog…',
  'intent.blueprint.error': 'Failed to load the blueprint catalog: {message}',
  'intent.blueprint.refresh': 'Refresh blueprints',
  'intent.blueprint.empty': 'No blueprints available',
  'intent.revision': 'Revision',
  'intent.workspace': 'Default workspace',
  'intent.workspace.placeholder': '(none)',
  'intent.workspace.unsetHint': 'No workspace selected: on create the runtime default directory is registered as a workspace automatically and the team belongs to it (grouped in the sidebar; it still restores after a reload or restart). Pick one above to use a different directory.',
  'intent.workspace.emptyHint': 'No workspace is registered yet: on create the runtime default directory is registered as a workspace automatically and the team belongs to it (it still restores after a reload or restart). You can also close this panel, register a different directory from the sidebar (Add workspace), then create.',
  'intent.preset': 'Runtime preset',
  'intent.preset.placeholder': 'Select a runtime preset…',
  'intent.preset.hint': 'Choose the AgentPreset the team runs with; switching re-runs compatibility.',
  'intent.preset.brokenOption': '{preset} (unavailable: {reason})',
  'intent.preset.broken': 'Runtime preset {preset} cannot mount in this host: {reason}. Choose another runtime preset before creating the team.',
  'intent.initialWork': 'Initial work (optional)',
  'intent.initialWork.placeholder': 'The initial work for the leader…',
  'intent.compatibility': 'Compatibility',
  'intent.compatibility.checking': 'Checking compatibility…',
  'intent.compatibility.needBlueprint': 'Choose a team blueprint first: the compatibility check runs as soon as one is selected, and only then the create button enables.',
  'intent.createdNotice': 'Team created: this conversation is the team root session, so you can direct it right here; members, approvals and governance live in the Team tab in the header.',
  'intent.compatibility.ready': '✓ Ready',
  'intent.compatibility.degraded': 'Running degraded per acknowledgements',
  'intent.compatibility.fatal': '✕ Team cannot be created',
  'intent.compatibility.unknown': 'Unrecognized compatibility result: {message}',
  'intent.compatibility.owner': 'Requirement',
  'intent.compatibility.subjects': 'Unavailable',
  'intent.ack': 'I understand the degradations above and want to continue',
  'intent.create': 'Create Team',
  'intent.createAndSend': 'Create & Send',
  'intent.acknowledge': 'Acknowledge warnings and create',
  'intent.creating': 'Creating…',
  'intent.error': 'Creation failed: {message}',
  'intent.retry': 'Retry',
  'intent.cancel': 'Cancel',
  'intent.rootKept': 'The Root session id is retained; team creation failed — retry it (a retry in this panel reuses the same id; reopening the panel mints a new one).',
  'intent.workError': 'Initial work failed: {message}',
  'intent.workKept': 'The team is created and the Root is open; the initial work was not delivered — retry it (the retry reuses the same work token and the Root stays open).',
  'intent.fatal.preset': "This runtime preset owns a complete system persona and cannot host this Team Blueprint's Leader/Member identity without changing DSH core semantics.",
  'intent.fatal.presetIncompatible': 'This runtime preset does not provide the composable standard persona the team requires — select a runtime preset with the standard persona (or none) to proceed.',
  'member.action.sendWork': 'Send work…',
  'member.action.followup': 'Send follow-up',
  'member.action.resume': 'Resume…',
  'member.action.message': 'Message…',
  'member.action.archive': 'Archive',
  'member.action.restore': 'Restore',
  'member.action.dispose': 'Dispose',
  'member.action.create': 'Create a MemberInstance',
  'member.command.pending': 'Pending…',
  'member.command.error': 'Command failed: {code}: {message}',
  // PD-34: per-Member stop — scope is THIS Member; the Leader entry is a
  // different action (turn-only) and says so.
  'member.stop.label': 'Stop this Member',
  'member.stop.hint': 'Pauses THIS Member’s goal and aborts its current turn (resumable later). Once the pause is acknowledged no new round starts; a call admitted before that may still complete. It does not stop other Members and is not the same as archiving.',
  'member.stop.stopped': 'Stopped: goal phase={phase} (rev {revision}), turn abort={cancel}',
  'member.stop.contradicted': 'Pause was written (rev {revision}) but the latest read is still {phase}: the stop is NOT confirmed — retry or check; turn abort={cancel}',
  'member.stop.unverified': 'Pause was written (rev {revision}) but the final state could not be confirmed (the re-read failed); retry or check; turn abort={cancel}',
  'member.stop.noGoal': 'This Member has no current goal; turn abort={cancel}',
  'member.stop.already': 'This Member’s goal is already {phase}; nothing to pause. Turn abort={cancel}',
  'member.stop.error': 'Stop failed: {code}: {message}',
  'member.stop.unavailable': 'This Host serves no goals/session namespace, so the Member cannot be stopped (nothing was simulated locally)',
  'member.stop.leader.label': "Stop the Leader's current turn",
  'member.stop.leader.hint': 'Stops only the Leader’s current turn; Members it already delegated to keep running (Preview’s Stop is per-Member).',
  'member.stop.leader.note': 'Asked the Leader’s current turn to stop (cancel={cancel}); delegated Members keep running.',
  'member.stop.leader.error': 'Stopping the Leader’s turn failed: {code}: {message}',
  'member.dialog.close': 'Close',
  'member.create.title': 'Create MemberInstance',
  'member.create.template': 'Template',
  'member.create.label': 'Label',
  'member.create.label.placeholder': 'e.g. researcher-1',
  'member.create.group': 'Group (optional)',
  'member.create.workspace': 'Workspace (optional)',
  'member.create.fresh': 'New delegation creates a new instance.',
  'member.create.submit': 'Create',
  'member.create.cancel': 'Cancel',
  'member.send.title': 'Send work to {member}',
  'member.send.prompt': 'Work / prompt',
  'member.send.prompt.placeholder': 'Describe the work for this member…',
  'member.send.submit': 'Send',
  'member.send.cancel': 'Cancel',
  'member.message.title': 'Message {member}',
  'member.message.subject': 'Subject (optional)',
  'member.message.body': 'Message',
  'member.message.body.placeholder': 'Message body…',
  'member.message.submit': 'Send message',
  'member.message.cancel': 'Cancel',
  'member.archive.title': 'Archive this member?',
  'member.archive.running': 'This member is currently running. Archiving will stop current work and drain resident descendants before the member is archived.',
  'member.archive.plain': 'The member will not receive new Team work until restored.',
  'member.archive.confirm': 'Archive',
  'member.archive.cancel': 'Cancel',
  'member.dispose.title': 'Dispose this member?',
  'member.dispose.body': 'This member cannot be restored or receive new Team work. Its Session history, Chat, Trajectory, and Team audit history will be retained.',
  'member.dispose.confirm': 'Dispose',
  'member.dispose.cancel': 'Cancel',
  'dock.title': 'Team',
  'dock.running': '{count} activated',
  'dock.pending': '{count} pending',
  'dock.jump': 'Open the Team tab',
  'dock.jumpHint': 'The Team page lives in the tab strip under the session title (Chat / Trajectory / Team) — pick “Team” there. Until the team has its first message that strip is hidden: send one from the composer below and the tabs appear. This strip is a summary only.',
  'dock.expand': 'Expand the team overview',
  'dock.collapse': 'Collapse the team overview',
  'dock.members.empty': 'No member status yet',
  'dock.activities.empty': 'No activity progress yet',
  'marker.progress': 'Progress',
  'marker.decision': 'Decision',
  'governance.compatibility': 'Compatibility',
  'governance.title': 'Governance',
  'governance.compatibility.badge.pass': '✓ Compatible',
  'governance.compatibility.badge.degraded': '⚠ Degraded',
  'governance.compatibility.badge.actionRequired': '⚠ Action required',
  'governance.compatibility.badge.fatal': '✕ Structural error',
  'governance.compatibility.counts': '{warning} warning(s) · {fatal} fatal · {acknowledged} acknowledged',
  'governance.compatibility.generation': 'Generation {generation}',
  'governance.compatibility.probed': 'Last probed at {at}',
  'governance.compatibility.freshRead': 'Latest compatibility read',
  'governance.compatibility.readCounts': '{pass} pass · {warning} warning · {fatal} fatal · {unacked} unacknowledged · {stale} stale acknowledgements',
  'governance.compatibility.review': 'Review',
  'governance.compatibility.recheck': 'Recheck',
  'governance.compatibility.recheckHelp': 'Rechecking starts a new compatibility generation; old acknowledgements never cover it.',
  'governance.compatibility.ack': 'Acknowledge warning',
  'governance.compatibility.ackDisabled': 'The compatibility summary exposes aggregate counts only; per-requirement acknowledgement is not exposed on the wire.',
  'governance.policy.header': 'Policy [ {state} ]',
  'governance.policy.help': 'Policy controls the Team\'s current runtime governance envelope. It does not represent task progress.',
  'governance.policy.review': 'Review',
  'governance.policy.commit': 'Commit',
  'governance.policy.preview': 'Will commit: {capabilities}',
  'governance.policy.cell.locked': 'locked',
  'governance.policy.entry.none': 'not set',
  'governance.policy.entry.allow': 'Allow',
  'governance.policy.entry.deny': 'Deny',
  'governance.policy.items': 'items',
  'governance.effectiveConfig': 'Effective config',
  'governance.effectiveConfig.empty': 'No effective config data for this member yet',
  'governance.lane.suppressed': 'Suppressed',
  'governance.lane.unavailable': 'Unavailable',
  'governance.lane.effectiveFrom': 'effective from {step}',
  'governance.hardPolicy': 'Requested: {requested} / Effective: {effective} / Reason: {reason}',
  'governance.override.show': 'Show override',
  'governance.override.set': 'Set override',
  'governance.override.reset': 'Reset override',
  'governance.override.none': 'No explicit human override',
  'governance.override.reading': 'Reading override…',
  'governance.reading': 'Reading…',
  'governance.pending': 'Pending…',
  'governance.error': 'Error: {message}',
  'governance.pullError': 'The command completed, but the team view update failed: {code}: {message}',
  'handoff.title': 'Context handoff',
  'handoff.source': 'Source: "{id}"',
  'handoff.generate': 'Generate a one-shot summary',
  'handoff.preparing': 'Generating summary…',
  'handoff.ready': 'Summary ready',
  'handoff.preview': 'Preview',
  'handoff.failed': 'Context handoff failed: {message}',
  'handoff.retry': 'Retry',
  'handoff.continue': 'Continue without handoff',
  'handoff.cancel': 'Cancel',
  'handoff.canceled': 'Handoff canceled',
  'handoff.provenance': 'Started from Session: {id}',
  'legacy.banner.line1': 'This Session was created by the previous Team implementation.',
  'legacy.banner.line2': 'Team vNext will not resume or mutate it as a vNext Team.',
  'legacy.banner.line3': 'Historical Chat and Trajectory remain available.',
  'legacy.summary': 'Decoded legacy team summary (read-only)',
  'legacy.counts': '{roster} roster members · {sessions} scanned sessions',
  'legacy.inspectError': 'Legacy inspection failed: {message}',
  'entry.label': 'New Team',
}
