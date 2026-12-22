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
