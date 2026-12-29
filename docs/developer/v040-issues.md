# v0.4.0 工单复核范围

重构起点有 69 个开放条目。[系统审查 #918](v040-918.md) 逐项核对，余下 68 项列在这里。编号链接原单，场景标识可在[验收清单](../../dev/engineering/v040/required-identity.json)查询。以对应提交的 CI 报告确认结果。

每行只说明新版验证了哪些行为。涉及旧版专用机制时，列出新入口或仍需宿主、项目维护者处理的部分。未逐项复现全部旧环境，工单是否关闭请看 GitHub。

## 会话、权限和工具

| 工单 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| [#916](https://github.com/ArmourPiercer1/dsh-agent-team/issues/916) | `v040-r51-lifecycle-2`、`v040-r54-coinstall` | 用共装的真实包停用和重启，旧路由失效，新路由可重开原成员。旧入口的 405 不能诊断新服务，须核查当前就绪状态。 |
| [#914](https://github.com/ArmourPiercer1/dsh-agent-team/issues/914) | `v040-team-web-1`、`v040-agent-owned-tools` | 各会话分别绑定网页工具。禁用时不请求服务，原生子代理仍不向成员开放。 |
| [#911](https://github.com/ArmourPiercer1/dsh-agent-team/issues/911) | `v040-progress-1` | 用成员实际汇报核对工具输出和 Leader 收到的内容。 |
| [#910](https://github.com/ArmourPiercer1/dsh-agent-team/issues/910) | `v040-team-web-1`、`v040-result-lease-2` | 大结果通过有归属的读取句柄取回。换人或失去资格后不能继续读取。 |
| [#909](https://github.com/ArmourPiercer1/dsh-agent-team/issues/909) | `v040-agent-mcp-1`、`v040-installed-remote-1` | 从宿主配置向已选服务发送鉴权请求。未配置的实例不借用其他会话的服务。 |
| [#907](https://github.com/ArmourPiercer1/dsh-agent-team/issues/907) | `v040-r52-native-files`、`v040-reopen-1` | 在 DSH 0.3.0-rc.1 实际启动成员和工具。重新打开成员只启动目标会话。 |
| [#885](https://github.com/ArmourPiercer1/dsh-agent-team/issues/885) | `policy.envelope`、`v040-denial-feedback` | 校验越界和一次审批的返回。旧宿主通用文件报错的建议文案由宿主负责，普通文件拒绝不会自动申请扩权。 |
| [#884](https://github.com/ArmourPiercer1/dsh-agent-team/issues/884) | `v040-revoke-1`、`v040-member-life-1`、`v040-permission-paused-1` | 收回权限后旧终端退出，可核对成员实际范围。已保存但未生效时提示暂停。界面暂停响应由测试注入，后端故障另验。 |
| [#880](https://github.com/ArmourPiercer1/dsh-agent-team/issues/880) | `v040-external-sessions-3`、`v040-installed-remote-1` | 外部大结果分页，原工具只调用一次。无需放开其他成员的结果目录。 |
| [#879](https://github.com/ArmourPiercer1/dsh-agent-team/issues/879) | `v040-server-timeouts-1` | 以实际接收次数核对两端的超时选择。超时无法证明外部服务未执行。 |
| [#872](https://github.com/ArmourPiercer1/dsh-agent-team/issues/872) | `v040-r51-lifecycle-5`、`v040-closing` | 检查释放资源和拒绝迟到调用，不以旧版日志条数判定清理完成。 |
| [#869](https://github.com/ArmourPiercer1/dsh-agent-team/issues/869) | `v040-result-lease-1`、`v040-external-sessions-3` | 可分段读回已交给插件的结果。宿主或 V8 在回调前无法接收的数据由上游处理，大响应应由服务端分页。 |
| [#864](https://github.com/ArmourPiercer1/dsh-agent-team/issues/864) | `V040-LINUX-PTY-LANDLOCK`、`V040-LINUX-PTY-BWRAP`、`R023-LINUX-ONE-SHOT-LANDLOCK`、`R023-LINUX-ONE-SHOT-BWRAP` | 两个后端均用真实终端核对读边界和独立临时授权。 |
| [#863](https://github.com/ArmourPiercer1/dsh-agent-team/issues/863) | `v040-r51-shell-request-1`、`policy.envelope` | 按工单更正验证命令和范围。业务脚本及其导入内容由项目维护，批准命令不承诺校验 Python 导入图。 |
| [#860](https://github.com/ArmourPiercer1/dsh-agent-team/issues/860) | `v040-server-timeouts-1`、`v040-installed-remote-1` | 分别验证成员和 Leader 的外部服务超时及安装后的可用性。连接失败不会自动重发任务。 |
| [#856](https://github.com/ArmourPiercer1/dsh-agent-team/issues/856) | `V040-LINUX-PTY-LANDLOCK`、`V040-LINUX-STOP-BWRAP` | 实测终端保留状态和撤权后的关停。一次申请的命令独立运行。 |
| [#855](https://github.com/ArmourPiercer1/dsh-agent-team/issues/855) | `v040-mapping-real-team`、`v040-guard-glob-1`、`v040-r52-native-files` | 核对同模板不同主体、不同工具及读写操作的独立绑定。 |
| [#853](https://github.com/ArmourPiercer1/dsh-agent-team/issues/853) | `v040-independent-blueprint-grammar`、`policy.crossing` | 校验声明和未知操作的拒绝路径。旧团队信封不导入。 |
| [#850](https://github.com/ArmourPiercer1/dsh-agent-team/issues/850) | `v040-agent-owned-tools`、`v040-r51-approval-wake` | 检查工具归属、释放和等待唤醒。旧工具替换逻辑不再作为运行前提。 |
| [#849](https://github.com/ArmourPiercer1/dsh-agent-team/issues/849) | `v040-commands-envelope`、`v040-commands-hard` | 提交时分别核对 Leader 与用户可变更的范围，超过硬上限时不写入。 |
| [#845](https://github.com/ArmourPiercer1/dsh-agent-team/issues/845) | `v040-external-sessions-1`、`v040-external-sessions-2` | 外部工具按会话发现和退役，同名服务独立。 |
| [#830](https://github.com/ArmourPiercer1/dsh-agent-team/issues/830) | `v040-mapping-real-team`、`v040-r52-native-files` | 由实际工具声明生成策略，创建的成员可按已声明范围使用文件工具。 |
| [#829](https://github.com/ArmourPiercer1/dsh-agent-team/issues/829) | `v040-agent-owned-tools`、`v040-team-web-1` | 在支持的会话入口核对允许和禁用的工具，不解析旧预设的禁用列表。 |
| [#828](https://github.com/ArmourPiercer1/dsh-agent-team/issues/828) | `v040-r52-native-files`、`v040-guard-glob-1` | 在成员绑定的工作区验证相对路径读取和写入。搜索工具另测隔离，不据此声称覆盖每种旧定位符。 |
| [#827](https://github.com/ArmourPiercer1/dsh-agent-team/issues/827) | `v040-member-life-1`、`v040-r51-session-access` | 从创建到打开实际成员并核对工具归属。 |
| [#826](https://github.com/ArmourPiercer1/dsh-agent-team/issues/826) | `v040-team-resume-1`、`v040-r61-history` | 同代重开 Leader 后能查询已完成任务。未打开的团队保持休眠。 |
| [#823](https://github.com/ArmourPiercer1/dsh-agent-team/issues/823) | `v040-independent-blueprint-grammar`、`v040-r51-startup-rollback-1` | 校验无效声明与启动回滚。没有兼容旧工具名的转换层。 |
| [#756](https://github.com/ArmourPiercer1/dsh-agent-team/issues/756) | `policy.identity`、`v040-revoke-2`、`v040-permission-paused-1` | 区分记录与生效代次。重建失败暂停，不能据保存成功宣称已经生效。 |

## 审批和协作

| 工单 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| [#882](https://github.com/ArmourPiercer1/dsh-agent-team/issues/882) | `v040-f-linked`、`v040-monitor-1` | 以实时待办数和重复裁决结果核对提示，已完成的请求不能重复执行。 |
| [#881](https://github.com/ArmourPiercer1/dsh-agent-team/issues/881) | `v040-denial-feedback` | 拒绝建议只随原请求返回给等待者。未附建议仍可拒绝，重复或越权裁决不重发。 |
| [#878](https://github.com/ArmourPiercer1/dsh-agent-team/issues/878) | `v040-h-wait`、`v040-r61-inbox` | 用 24 条消息核对排序和逐项领取，普通报告不按审批方式抢占等待。 |
| [#876](https://github.com/ArmourPiercer1/dsh-agent-team/issues/876) | `v040-installed-world-1`、`v040-turn-stop-1` | 区分重启后的历史决定、未决记录和正常停机撤回的等待。已消费任务不重放。 |
| [#874](https://github.com/ArmourPiercer1/dsh-agent-team/issues/874) | `v040-team-resume-1`、`v040-f-linked` | 审批之后核对实际写入和结果，只执行一次。 |
| [#871](https://github.com/ArmourPiercer1/dsh-agent-team/issues/871) | `v040-member-activity-1`、`v040-member-activity-2` | 在成员详情查看等待模型和上次更新时间，可进入会话检查。插件不凭静默时间宣告失败或自动重试。 |
| [#868](https://github.com/ArmourPiercer1/dsh-agent-team/issues/868) | `v040-team-resume-1`、`v040-fresh-request-1` | 区分已裁决与执行结果。拒绝后重新申请产生新记录。 |
| [#862](https://github.com/ArmourPiercer1/dsh-agent-team/issues/862) | `v040-question-1`、`v040-question-2` | 普通提问和审批各自处理。重启后回答可恢复的问题，不重放先前决定。 |
| [#861](https://github.com/ArmourPiercer1/dsh-agent-team/issues/861) | `v040-crash-6`、`v040-approval-1` | 过期决定不能消费。是否可审批取决于真实有效期和调用身份。 |
| [#852](https://github.com/ArmourPiercer1/dsh-agent-team/issues/852) | `v040-f-linked`、`v040-officer-route-1` | 会话卡和面板处理同一请求。指定 Officer 只能处理获分派的事项。 |
| [#846](https://github.com/ArmourPiercer1/dsh-agent-team/issues/846) | `v040-officer-route-1`、`v040-r52-officer-template` | 区分普通成员和指定审批角色，按当前身份授予工具。 |
| [#844](https://github.com/ArmourPiercer1/dsh-agent-team/issues/844) | `v040-r51-membership-3`、`v040-r51-membership-6` | 失败时核对绑定、权限、工作状态及本次创建的会话清理。 |
| [#838](https://github.com/ArmourPiercer1/dsh-agent-team/issues/838) | `v040-r52-officer-default`、`v040-r52-officer-vacancy` | 默认交给 Leader。显式审批角色空缺按配置处理。 |
| [#837](https://github.com/ArmourPiercer1/dsh-agent-team/issues/837) | `v040-officer-route-1`、`v040-r52-officer-self` | 能被唤醒不代表能裁决。核对审批人和自我申请的限制。 |

## 页面和初次体验

| 工单 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| [#875](https://github.com/ArmourPiercer1/dsh-agent-team/issues/875) | `v040-monitor-1`、`v040-f-linked` | 核对无障碍树和实际按钮操作。未对每种读屏软件单独测试。 |
| [#873](https://github.com/ArmourPiercer1/dsh-agent-team/issues/873) | `v040-monitor-1` | 可见文字和无障碍名称不暴露待审批对象内部状态码。 |
| [#870](https://github.com/ArmourPiercer1/dsh-agent-team/issues/870) | `v040-monitor-1` | 真实请求显示命令、路径和额外范围，裁决者能看到具体内容。 |
| [#867](https://github.com/ArmourPiercer1/dsh-agent-team/issues/867) | `v040-r61-history` | 超过八个团队按需恢复。列表查询不启动全部 Leader。 |
| [#866](https://github.com/ArmourPiercer1/dsh-agent-team/issues/866) | `v040-first-view-1` | 新建入口可选择随包示例，展示模板、角色和建团目标。 |
| [#865](https://github.com/ArmourPiercer1/dsh-agent-team/issues/865) | `v040-member-activity-1` | 详情提示其他进程也可能写入工作区。宿主改动卡无法证明每个文件的来源，须对照工具记录。 |
| [#859](https://github.com/ArmourPiercer1/dsh-agent-team/issues/859) | `v040-first-view-1`、`v040-view-isolation-1` | 首轮前已能从历史团队找回原 Leader。宿主侧栏可能仍显示新会话，发送首条消息后再按标题列出。 |
| [#854](https://github.com/ArmourPiercer1/dsh-agent-team/issues/854) | `v040-r51-agents`、`v040-r51-catalog` | 按实际工作区绑定会话，蓝图和工作区变化后重新校验。 |
| [#851](https://github.com/ArmourPiercer1/dsh-agent-team/issues/851) | `v040-first-view-1` | 首次输入是团队目标，直接展示。另行发出首条消息才开始模型工作。 |
| [#841](https://github.com/ArmourPiercer1/dsh-agent-team/issues/841) | `v040-independent-blueprint-grammar`、`v040-r51-catalog` | 不可解析的独立蓝图拒绝新建。新版没有旧蓝图迁移入口。 |
| [#840](https://github.com/ArmourPiercer1/dsh-agent-team/issues/840) | `v040-r51-model-selection-5`、`v040-r51-models-5` | 模型未解析时不发起未授权调用。第三方预设提示词的插值错误归预设维护者排查。 |
| [#839](https://github.com/ArmourPiercer1/dsh-agent-team/issues/839) | `v040-r51-team-http-7`、`v040-doctor-2` | 远端失败返回有界错误，安装和就绪问题由诊断细分。未逐一复用旧版错误名。 |
| [#835](https://github.com/ArmourPiercer1/dsh-agent-team/issues/835) | `V040-BOOTSTRAP-01`、`v040-installed-world-1` | 新环境初始化与真正建团分开。不会接管旧 Leader。 |
| [#834](https://github.com/ArmourPiercer1/dsh-agent-team/issues/834) | `v040-creation-restore-1` | 创建结果尚未到达页面时，历史入口仍能找回同一团队和会话。 |
| [#833](https://github.com/ArmourPiercer1/dsh-agent-team/issues/833) | `v040-first-view-1` | 未选择模板时提示下一步条件。额外的按钮说明用浏览器检查。 |
| [#832](https://github.com/ArmourPiercer1/dsh-agent-team/issues/832) | `v040-member-life-1` | 面板支持查看详情、进入成员、回到 Leader、归档及恢复。 |
| [#824](https://github.com/ArmourPiercer1/dsh-agent-team/issues/824) | `v040-first-view-1`、`v040-r51-delegate` | 建团时记录目标，用户另行下达任务。委派只在提交成功后启动。 |

## 安装、恢复和工程

| 工单 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| [#887](https://github.com/ArmourPiercer1/dsh-agent-team/issues/887) | `maintainability.evidence.history`、`maintainability.evidence.controls` | 核对历史原件、可读性和新增规模。旧检查结果不替代候选验收。 |
| [#886](https://github.com/ArmourPiercer1/dsh-agent-team/issues/886) | `v040-external-catalog-2`、`v040-server-timeouts-1` | 用服务端收到的尝试次数、失败和清理结果判定。旧测试的偶发性没有单独重现。 |
| [#883](https://github.com/ArmourPiercer1/dsh-agent-team/issues/883) | `guides-install`、`v040-doctor-2` | 安装前的包管理器错误仍由 DSH 和 pnpm 报告。先核对版本、目录和写入条件，插件不能改写安装器提示。 |
| [#858](https://github.com/ArmourPiercer1/dsh-agent-team/issues/858) | `v040-r51-lifecycle-2`、`v040-r51-startup-rollback-1` | 启动失败可释放和重试。清理未确认时保留失败状态。 |
| [#857](https://github.com/ArmourPiercer1/dsh-agent-team/issues/857) | `guides-install`、`v040-independent-blueprint-grammar` | 本次验证 DSH 0.3.0-rc.1。未承诺旧 0.2 系列主机和旧蓝图兼容。 |
| [#848](https://github.com/ArmourPiercer1/dsh-agent-team/issues/848) | `v040-r51-lifecycle-3`、`v040-team-ports` | 无界面能启用并走相同的命令。真实浏览器另验焦点和卡片交互。 |
| [#836](https://github.com/ArmourPiercer1/dsh-agent-team/issues/836) | `V040-STORAGE-IDENTITY-01`、`R4.0-hot-journal` | 验证独占、异常退出后的日志与恢复。旧锁文件不迁移，不修改旧世界遗留锁。 |
| [#831](https://github.com/ArmourPiercer1/dsh-agent-team/issues/831) | `V040-BOOTSTRAP-01`、`v040-r51-lifecycle-3` | 空环境独立启用，不以旧锚点会话为前置条件。 |
| [#502](https://github.com/ArmourPiercer1/dsh-agent-team/issues/502) | `schedule.dispatch`、`selector.callers`、`v040-tool-extension-1` | 验证并行路径、受影响测试和工具扩展。重构分派规则留作历史记录，不继续用于主线日常开发。 |

## alpha.5 后审计与并发修复（alpha.6）

| 工单 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| [#998](https://github.com/ArmourPiercer1/dsh-agent-team/issues/998) | `v040-a6-stale-approval`、`v040-a6-stale-approval-absent` | 重开/重启使成员权限 generation 改变时，旧 pending shell 审批持久转为 revoked；dashboard 可恢复 complete，已消费和已决定事实不改写。 |
| [#1002](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1002) | `v040-a6-unsupported-nonshell-ask`、`v040-a6-unsupported-network-ask`、`v040-a6-shell-ask-valid` | 非 shell 工具绑定 ask 与网络 default ask 在 decode/mapping 阶段带字段拒绝；shell bash ask 仍合法。 |
| [#1003](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1003) | `v040-a6-mutation-envelope-shell-rejected`、`v040-a6-mutation-envelope-file-retained` | shell/fingerprint 权限变更规则在蓝图解析前拒绝；既有 file 权限变更边界保留。 |
| [#1005](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1005) | `v040-a6-archive-permissions` | 归档与 work 状态在同一事务写入权限 open:false，恢复写回 open:true，不唤醒已归档成员。 |
| [#1006](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1006) | `v040-a6-1006-offline`、`v040-a6-1006-owner` | 只读权限查询与拒绝的离线 grant/revoke 不创建 host agent、不推进 generation；显式 open 才恢复。 |
| [#1007](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1007) | `v040-a6-member-permissions-initial`、`v040-a6-member-permissions-hard-limits`、`v040-a6-member-permissions-action-scope` | 模板 capabilities.permissions 作为初始规则，实例 override 可在真实 ceiling 与信封内替换；越界与未授权动作仍拒绝。 |
| [#1008](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1008) | `v040-a6-1008-window`、`v040-a6-1008-offline-send` | 权限替换中的活动会话被等待而非 retire；send 不触发目标重建，离线目标持久入队。 |
| [#1009](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1009) | `v040-a6-permission-archive-race` | 归档与 replace 并发时，归档拒绝/作废在途 pending 修订；恢复后旧 pending 不生效。 |
| [#1010](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1010) | `v040-a6-1010-release`、`v040-a6-1010-senders` | 未实际提交的 claim 安全释放回队列并保留 fence；取消或阻塞的发送者不连带其他发送者消息失败。 |
| [#1011](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1011) | `v040-a6-approval-active-cap`、`v040-a6-approval-record-cleanup` | 活动审批上限 16，subject/团队记录上限 256/1024；仅清理无 invocation 的 expired/revoked，已消费事实保留。 |
| [#1012](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1012) | `v040-a6-1012-chunks`、`v040-a6-1012-invalid` | team-http 分片收集后一次 join，保留 1 MiB 上限、UTF-8 与 JSON 错误语义。 |

## 同 Home 升级兼容与旧会话归档（alpha.7）

| 来源 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| 用户 2026-12-23 升级要求 | `v040-a7-legacy-upgrade`、`v040-storage-legacy-reader-1` | 同一 `DSH_HOME` 中已知合法 v0.3.6 单文件或逐记录旧 Team 数据只读保留，新域独立创建；旧会话历史可读但 follow-up 不触发模型调用、可见工具为空、工具守卫拒绝执行；普通会话和新团队正常；旧文件 bytes/mode/uid/ino/size/mtime 与无新文件校验不变。 |
| 旧会话归档说明 | `v040-a7-legacy-upgrade`、`v040-r76-archive-ui` | 真实宿主 RPC 返回 ordinary/legacy(Leader+Member)/new/conflict；Team 标签显示“此团队由旧版 Team 创建”和“新建团队”，冲突显示诊断；历史团队按新版/旧版已归档分组，归档条目直接打开宿主会话而不调用 Team open。浏览器用例的 compatibility/archived 响应由测试拦截提供，端到端真实宿主数据由前述主机用例覆盖。 |
| 未知/损坏旧数据与冲突 | `v040-a7-legacy-malformed`、`v040-storage-legacy-reader-2` | 畸形、不完整、版本不符、身份冲突、符号链接、`team-state` 与未知旧形态抛出 `LegacyTeamDataError`，不安装 Team runtime 且字节不变；冲突绑定拒绝接管并保持归档保护。 |
| 独立蓝图兼容 | `v040-a7-legacy-blueprint`、`v040-independent-blueprint-grammar` | 独立 v3–v7 蓝图仍可新建团队；v1/v2 保持 `SCHEMA_VERSION_MISMATCH` 与字段拒绝；旧 Team 保存的快照、权限与审批永不接续。 |
| 验证边界 | `v040-a7-legacy-upgrade` | 归档保证只针对可识别合法 v0.3.6 数据；未知/损坏旧数据不宣称归档并提示恢复或改用独立空位置；旧版与新版不得同时运行是操作前置，新版不探测旧进程也不锁/写旧库。 |

## GitHub 安装归档（alpha.8）

| 来源 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| 用户 2026-12-24 快速安装要求 | Alpha.8 发布复核 | 根 `.gitattributes` 的 `export-ignore` 排除 `dev/`、`tests/`、`docs/`、`scripts/`、`.github/`、`.agents/`、`opshome/`、census 残留与根临时文件；GitHub 源码归档与 `github:` 安装只含运行时和包源文件。完整仓库、evidence、CI 与文档链接保持；`tests/v040/maintainability/sources.test.mjs` 经独立回调预批准改用不应用归档过滤的导出。旧标签只保留 `v0.3.6` 与 `v0.4.0-alpha.8`。 |

## 技能库与成员挂载（alpha.9 / R7.8）

| 来源 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| 用户 2026-12-24 技能库设计确认 | `v040-skill-library-grammar`、`v040-skills-initial`、`v040-skills-governance`、`v040-skills-policy` | 蓝图 v8 登记多个技能库（位置、清单与 `SKILL.md` 字节哈希）；模板 `capabilities.skills` 为闭合的 `default`/`entries`（`availability`、`mountOnStart`）。禁用条目永不可挂载；未登记条目按默认策略；条目更新推进条目修订并使旧挂载过期，须显式更新；内容回退或只改路径不自动恢复；仍被挂载（含过期、归档成员）的条目或库移除被拒绝；同成员同名挂载冲突；v3–v7 不产生运行时挂载。 |
| 授权与隔离 | `v040-skills-governance`、`v040-skills-policy` | Leader 需要 v8 的技能管理工具与 `manage-skills` 团队/成员动作；owner/人类使用可信控制面；成员不能管理挂载。挂载不授予工具权限、不落库正文；技能经 Team preset 隔离作用域加载，成员只见当前有效挂载。全局 `tool-skill` 或无法使用公开宿主技能包时在注册前拒绝并记录诊断（`CORE_SEAM_BLOCKER`）；R7.10 起仅当预设作用域无法遮蔽全局定义或仍可能泄漏全局条目时拒绝，见下。 |
| 试用边界 | Alpha.9 发布复核 | 已有 `v0.3.6`、`v0.4.0-alpha.8` 标签及其回执保留，不移动或删除；正式版与主线切换另行验收。 |

## 旧版大单文件只读兼容（alpha.10 / R7.9）

| 工单 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| [#1055](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1055) | `v040-r79-legacy-large`、`v040-r79-legacy-large-host` | 结构合法且大于 4 MiB、不超过 64 MiB 的 v0.3.6 单文件 `storages/team_domain.json` 可只读共存；真实宿主列出归档旧团队，并在独立 `dsh-team-v040` 数据域创建新团队；旧文件字节、模式和 mtime 不变，旧数据不加锁、不写入。 |
| [#1055](https://github.com/ArmourPiercer1/dsh-agent-team/issues/1055) | `v040-r79-legacy-over-limit` | 超过 64 MiB 的单文件仍以 `LegacyTeamDataError` 拒绝，诊断包含实际大小、上限和恢复/独立空环境建议；逐记录与单个记录文件仍保留 4 MiB 上限，未知、损坏、链接、不完整和混合旧数据继续 fail-closed。 |

## 无界面 profile 支持（alpha.11 / R7.10）

| 来源 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| 用户要求无界面模式支持 | `v040-headless-profile` | 从构建物安装到真实 rc31 `--profile headless` 后，Team 插件随 profile 启动并登记 `dsh-team-v040` 预设，补充的工作区服务仅在 headless profile 激活，Web/SDK 保持该补充行禁用且只有一个活跃工作区提供者；没有 `webServer`/`deviceHub` 时启动不等待 HTTP，普通无界面任务可以运行。一次性 `dsh headless` 运行器仍不能接管已记录团队预设的会话，本版不提供无界面建团入口。 |
| 全局技能共存与隔离 | `v040-global-skill-isolated` | 宿主已有全局 `skill` 工具时，Team 预设作用域必须拥有自己的 `skill` 定义并确实遮蔽全局定义；成员只能调用预设作用域工具、不能读取全局技能条目，普通会话继续拥有宿主全局技能工具。仍解析到宿主全局定义时按 `SKILL_HOST_UNSUPPORTED` 拒绝。 |

## 外部插件工具登记（alpha.12 / R7.11）

| 来源 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| 用户外部插件工具设计确认 | `v040-external-tools-grammar`、`v040-external-tools-invalid` | 蓝图 v9 顶层 `externalTools` 只接受闭合字段；`effect` 与 `constraintMethod` 独立，`none` 不表示无 I/O 效果且不得声明 `io`，`deny` 可省 `io`；重复名、未知字段、非法组合与 v8 及更早版本继续拒绝。 |
| 团队可用工具与生命周期 | `v040-external-tools-fs`、`v040-external-tools-subset`、`v040-external-tools-none`、`v040-external-tools-install` | 团队只暴露蓝图登记且当前可用的工具；受控 `fs` 工具的 `source` 模块在成员作用域加载且只暴露登记工具名，`none` 工具按宿主原路径；创建后安装的新工具不自动暴露，卸载后团队继续运行但隐藏工具，定义变化以 `EXTERNAL_TOOL_CHANGED` 拒绝并要求新蓝图与新团队。 |
| 权限与错误定位 | `v040-external-tools-deny`、`v040-external-tools-refusal`、`v040-external-tools-source`、`v040-external-tools-nobindings` | `deny` 不进入 I/O 范围计算且不要求 `io`；保留名、当前不支持的 `subprocess`/`pty` 与无审批消费者的 `ask` 在预览/建团前带定位字段拒绝；不可加载的受控 `source` 报告声明路径；受控外部工具不依赖原生 `toolBindings` 行。 |
| 受控文件与 Web 范围 | `v040-external-tools-fs`、`v040-external-tools-write`、`v040-external-tools-network` | 外部读、写与 Web 工具按成员现有文件/Web 范围放行或拒绝；网络不允许时外部 Web 工具不暴露。当前外部工具提供 `allow`/`deny`；`ask`、`subprocess`、`pty` 以定位错误拒绝，尚不支持受管进程/终端，不能把这些拒绝当作已支持。 |
| 验证边界 | 上述 R7.11 宿主与领域场景 | Team 不校验外部工具实现，也不保证声明链外的效果；受控 `fs` 工具需已安装且注册登记工具的插件模块。试用复核覆盖安装后的工具定义身份、卸载、升级变化、受控读写/Web 与 `none` 透传；多插件同名冲突和 `ask` 的审批消费者不在本版范围。既有 v3–v8 蓝图、技能库与成员 I/O 回归保持原断言。 |

## 成员模型上下文耗尽与 Team 结算（#1075）

| 来源 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| 长任务成员 provider 上下文超限 | `v040-r1075-context-error` | 真实 Team 成员模型以 provider 上下文超限错误结束时，Team 把 RUNNING 工作结算为包含 `failed: true`、`code: CONTEXT_WINDOW_EXCEEDED` 的结果，把成员置为 SETTLED，并向 Leader 邮箱发送含 work ID 的停止通知；`team_collect` 能取回该失败结果。 |
| 上下文错误识别 | `v040-r1075-context-classifier` | 例如 `400: This model's maximum context length is ...` 的原始 provider 文本及结构化上下文错误会被识别；普通网络错误不触发工作结算。Team 不改写宿主模型容量或 compaction；Leader 自身错误和自动替代成员不在本次结算范围内。 |

## 技能库校验错误定位（#1076）

| 来源 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| 78 个技能中 20 个坏技能时创建只返回 `SKILL_CONTENT_INVALID` | `v040-r1076-skill-diagnostics` | 创建 v8 团队时收集所有技能库的坏条目；HTTP 409 返回 `SKILL_CONTENT_INVALID`、首个条目的顶层 `library`/`skill`/`kind`/`reason`，以及完整 `failures` 列表；`kind` 为 `missing_file`、`hash_mismatch` 或 `frontmatter_invalid`。客户端显示条数、library/技能名、kind 与原因，且不含宿主路径或栈。 |
| 安全边界 | `v040-r1076-skill-diagnostics-safe` | 仅显式 `SkillContentError` 的明细会进入 HTTP；每个字段与列表长度受限，伪造的错误只保留通用错误码。错误文案说明 frontmatter 约束（`name` 等于目录名，`description` 非空字符串，含冒号的 YAML 值需加引号）。仍不提供创建前的技能预览校验；技能库路径/宿主栈不返回。 |

## 邮箱记录体积与压缩（#1081）

| 来源 | 验收场景 | 已核对的范围与限制 |
| --- | --- | --- |
| 消息状态记录接近 8 MiB 后 `team_send_message` 永久失败 | `v040-r1081-mailbox-compaction` | 真实存储邮箱累积的已送达历史超过记录上限时，写入前压缩：保留所有 queued/claimed 消息、最近约 1 MiB 的已结算消息及其领取回执；`nextSequence`/`nextFence` 与队列 head 继续有效，压缩后仍可继续发送、领取和投递。 |
| 超限时给出可诊断的错误 | `v040-r1081-mailbox-overflow` | 若只剩不可压缩的 queued 消息且已达到 8 MiB 记录上限，发送以 `LIMIT_REACHED` 拒绝并指出记录主题，而不是 `Invalid record data`；被拒绝的发送不写入消息。存储层不再把 `Data too large` 折叠成 `Invalid record data`，并带出超限记录的主题。 |
| 边界 | 上述场景 | 只压缩已结算历史；不压缩 queued/claimed 消息、事件表，也不消除每次写入重编码整份邮箱的 O(历史) 开销。压缩阈值为 6 MiB，保留窗口约 1 MiB；仍不提供发送前容量告警或管理员修复工具。 |
