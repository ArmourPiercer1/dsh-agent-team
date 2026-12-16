# TRIAL GUIDE — DSH Team 试用与回滚

## 使用 [DSH 0.3.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1)（2026-12-16）

插件 **`v0.3.4`** 支持 DSH `0.3.0-rc.1`，保留对 `0.2.0-rc.2` 和 `0.2.2-rc.5` 的支持。
在插件仓库的 `v0.3.4` 检出目录执行下列步骤。
宿主需要 Node `^24.22.3 || >=26.13.1`。在 Linux x64 上进入 Team 仓库根目录，将
`TRIAL_PREFLIGHT_HOST_ROOT` 设为已构建的 RC 源码根目录。Team 自己的 `pnpm dsh` 仍指向旧测试代。

```bash
export TRIAL_PREFLIGHT_HOST_ROOT=/absolute/path/to/deepseek-harness
cli="$TRIAL_PREFLIGHT_HOST_ROOT/apps/cli/lib/bin.js"
node "$cli" --version  # 确认输出 0.3.0-rc.1
mkdir -p tests/homes
export DSH_HOME="$(mktemp -d "$PWD/tests/homes/rc31-trial-XXXXXX")"
node "$cli" plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.4
bash docs/trial/install-trial-profile.sh
node "$cli" --profile web --dump-config | grep dsh-agent-team/host
```

离线试用时可用本地 `dsh-agent-team-0.3.3.tgz` 的绝对路径替换 GitHub 来源。继续按 §5 配置模型和启动 Web，
将命令里的 `pnpm dsh` 换成 `node "$cli"`，保留同一个 `DSH_HOME`。试用结束后回到原来的独立实例即可。
受治成员沿用随包预设。`team-standard` 仍按宿主可用性加载 Office 工具，未自动引入新宿主的文档工具。
本版兼容 rc.1 浏览器的同步配置引用。更新后请刷新已打开的页面。
成员用 `read` 读取自己产生的大结果，路径取自工具回执。
需要脚本处理时，可在获准写入的目录另存所需内容。终端没有新增宿主临时目录权限。
进度写入回执的 `row` 仅含 `subject`、`progress`、`sequence` 和 `requestToken`，完整记录保存在台账中。

需要 Bearer 认证时，在受信的 Team 宿主行中配置服务器。蓝图的
`capabilities.mcp` 仍只选择服务器名。以下示例适用于 Linux。

```yaml
mcpServers:
  - name: uedsim-scoring
    port: 3632
    auth:
      scheme: bearer
      tokenFile: /srv/dsh-private/scoring.token
```

令牌文件只放一行令牌，由宿主运行账户持有，权限设为 0600，放在成员和工作区都无法访问的目录。
仅连接可信的本机服务，服务端也应避免把请求头写入响应和日志。
旧版单服务器字段 `mcpServer` 支持相同的 `auth`。令牌无效时该服务挂载失败。
轮换令牌后重启宿主使挂载重新加载。不要将令牌明文或任意请求头写入蓝图。

[本地验证记录](../dev/agent-workflow/evidence/dsh-030-rc1/README.md)包含测试条件和安装包摘要。下文保留 `v0.3.0-trial.50` 等旧版的试用记录。

> **历史记录 · v0.3.2 试用更新** · 修复 [#907](https://github.com/ArmourPiercer1/dsh-agent-team/issues/907) 报告的常驻 Officer 与后续成员共用终端任务服务的问题。沿用下文隔离安装步骤时，插件来源改用 `github:ArmourPiercer1/dsh-agent-team#v0.3.2`。默认模板仍是 v5。试用后端选择请用 [v6 示例](trial/trial-team.v6.yaml)，将 `@WORKSPACE@` 替换为实际工作区绝对路径。Linux 宿主须支持用户、PID 和挂载命名空间。详见[验证范围](../dev/agent-workflow/evidence/pty-sandbox-20261213/README.md)。下文保留旧版试用记录。

**这份文档是给 owner 的一份可执行试用说明，不是发布说明。** 它只描述本 trial tag 上**实测过**的事实；
每条命令都在隔离 `DSH_HOME` 里跑过：round 128 的 `v0.3.0-trial.1`、round 129 的 `v0.3.0-trial.2`、
round 130 的 `v0.3.0-trial.3`、round 131（2026-12-03）的 `v0.3.0-trial.4`、round 133（2026-12-04）的
`v0.3.0-trial.5`，round 134（2026-12-04）的 `v0.3.0-trial.6`（修复 issue #827：stock 安装现在
**组合祖先作用域的 `@deepseek-ai/dsh-terminal`**，并在写 profile 层之前跑安装期不变式），以及
round 135（2026-12-04）的 `v0.3.0-trial.7`（修复 issue #828：受治 Member 的**相对** fs 定位符
`LANE_DENY` 已修——相对路径按 Member workspace 根解析后再判 lane，`..` 逃逸仍拒绝、绝对路径行为不变；
本 tag 上 `grep {"path":"."}` 与相对 `read` 实测出真实结果），以及 round 136（2026-12-04）的
`v0.3.0-trial.8`（修复 issue #825：v5 蓝图声明 `reviewRouting.enabled: true` 时，Officer 在**创建期**
就被真实 admit，不再等到第一个普通 ask 才懒加载；运行时若无法 admit Officer，创建**大声失败**并给出
typed code，绝不留下一个会静默丢掉第一个 ask 的 Team；hold 一律是 NOTICE 且有耐久事实），以及
round 137（2026-12-04）的 `v0.3.0-trial.9`（修复 issue #826：**同一 `DSH_HOME` 重启后，非 anchor 的
耐久 Team 根不再被静默降级成普通 Agent**——boot 会在 anchor 之后按确定顺序把它们在进程内复活；复活不了
的根以 typed COLD 出现在 `team.listRoots` 与 Team 根列表里，并且"普通模式打开"被拒绝；重启语义见 §5.2），
以及 round 138（2026-12-04）的 `v0.3.0-trial.10`（修复 issue #830：trial 蓝图现在 author 了**最小、
真实的 `toolBindings[]`**——受治 Worker 的 `bash` 拿到 `confined-subprocess` 执行边界**类别**后能真的跑一条受治理
shell 命令（issue #856：`.48` 上该面是持久受治理 PTY，不是每命令 fresh 子进程）；同时给 `dsh.fs/write` author 了一条**真实 ask lane**（`@WORKSPACE@/approvals`），让一次受治
写入产生真实 Alpha.6 case leg、路由 `[team-review-wake]` 到 Officer，并由 Officer 的真实决议决定
allow/deny。§8 第 5/7 条与 §11 的实测清单已按本轮 live run 重写）。
以及 round 141（2026-12-05）的 `v0.3.0-trial.13`（**trial 蓝图 revision 2**：唯一的审批 lane 从
`write.ask`（OS profile 编译器合法拒绝的形态）搬到 **`dsh.subprocess/bash` 的 `authorization: ask`**；
shell 调用被**扣住**等 Officer 决议，文件写入不再要审批；同时修掉"第二个 Officer 永久毒化审批路由"的
死锁——`team_create_member` 现在在**任何激活之前**以 typed `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE`
拒绝第二次创建 Officer；review-only Officer 的 lifecycle 现在真的会走到 `SETTLED`/`ARCHIVED`，所以
"Officer 死亡 → 归档 → 重建"是可执行的两步流程。本轮还用**真实 DeepSeek 模型**（`deepseek-flash`）
跑了完整 Leader/Worker/Officer 回合，§8 与 §11 的实测清单按本轮 live run 重写）。
证据目录见 §12。凡本文没有实测的，都会写明"未测"，不借用相邻证据。
round 188–190（2026-12-06）的最新三轮见本文「round 188–190（2026-12-06）累计到 `v0.3.0-trial.46`」一节：
**一个被永久拒绝的成员激活现在会收尾**（耐久操作行收成终态 `FAILED`、不再永久占配额），且**同 token 重放这条终结记录时报自己的名字**
（`TEAM_RUNTIME_OPERATION_FAILED`），不再替存储背锅。round 185–187 一节保留为历史，内容仍成立。
round 185–187（2026-12-06）的两轮见本文「round 185–187 … 累计到 `v0.3.0-trial.44`」一节：
**声明了审批却兑现不了的车道在装的那一步被拒**，且**被拒的安装现在报出自己的身份**
（`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + `details.cause.details.causeCode`），不再替存储背锅。

round 191 把主人真用 `.46` 时撞到的缺陷发成 `v0.3.0-trial.47`（#845 的 MCP 迟到握手不再被判定成"成员扩权"、#846 的 preset MCP 面遮蔽 + 成员身份上下文 + 空 pending 列表），
`v0.3.0-trial.48` 补上 #845 的另一半——`mcp-resources` 三件套（`list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource`）在四个竞态点同样按异步 MCP 面处理，**`.47` 在这一面上是坏的**——以及 #847 Option A（`reviewPayload` 携带一份**非权威**的人类意图显示副本：shell 命令 / 文件哈希 + 字节数，4 KiB/16 KiB 上限；`team_list_pending_control` 把它摊平给 Leader）和 #846 的收尾。
`.48` 的门禁 verdict 就在 tag 注记里：`DSH-CI-VERDICT pass pass=10 fail=0 … seconds=320.9`、artifacts `drift=0`；装路径在真机上按 GitHub 远端装过，见 `dev/agent-workflow/evidence/r191-issues-845-846/` 与 `dev/agent-workflow/evidence/r20261207020200-bsk-trial/`。
`v0.3.0-trial.49`（round 204）把上一条里那些"落地了却没进任何 tag"的修复真正发了出去：#853（惰性 `teamEnvelope.deny` 条目移除 + 信封封闭性 pin）、#861 两半（hold 通知不再自称"不可允许/不可拒绝"；被扣住的请求一旦有 durable 决议，追加一条终态通知）、#860（每个 `mcpServers[]` 条目可带 `toolCallTimeoutMs`；不配则与 `.48` 完全一致）、#862(B)（成员徽标把**耐久生命周期**写成"运行中"，会被读成"此刻有回合在跑"——改为 `已激活` / `Activated`）。`.49` 的门禁 verdict 同样在 tag 注记里：`DSH-CI-VERDICT pass pass=10 fail=0 … seconds=296.9`、artifacts `compared=1976 drift=0`（日志 `.artifacts/r202-copy/gate49c.log`）。
**披露**：`.49` 这四条**都没有**在真实浏览器里被看到过——它们是"门禁与单测过、UI 没人看过"。`.48` 那轮的实测清单不能移用；下一轮 trial 的第一件事就是逐条看它们。

`v0.3.0-trial.50`（round 219）发的是**"看不见"这一类**：#871 三块——`team_collect` 对 RUNNING 单元报 `lastActivityAt` / `lastActivityKind` / `lastStepFailure.code` / `stalledForMs`（只读会话事件，缺失不补 `now()`）、`team_send_message` 回执照说落点（`queuedBehindOpenTurn` / `queuedAtIndex` / `visibleAfterTurnEnd`）、residency 掉落时**被丢弃的队列输入**会给发送方一张本地化回执（本进程内有界注册表：重启后没有回执，也不会发一张 `0`）；以及 #875——治理介入面板的机器行 `aria-label` 与可见文本同源构造。`.50` 的门禁 verdict 见 tag 注记：`DSH-CI-VERDICT pass pass=10 fail=0 … seconds=332.9`、artifacts `compared=1982 drift=0`。**披露**：这两条同样**没有**真机浏览器观察；`.50` 与 `.49` 之间安装路径/依赖形状零变化，本轮也没有重跑真机远端安装。**未声称**：#878（长 turn 下 `next-turn` 一次只 claim 1 条）**没有**修。

round 160–170（2026-12-06）累计到 `v0.3.0-trial.33`：这一段修的都是**试用时真正撞到的使用缺陷**，不是文档轮。
（1）round 160/161：Team 摘要与 dock 徽标不再指向屏幕上不存在的 tab 条，摘要本身成为"回到这个团队"的入口（issue #832 两半）。
（2）R166（`.31`/`.32`）：受治 Member 的能力面只 deny 掉一部分 fs 工具时，预置模块**只挂载被允许的那部分**（carried 子集），
不再因为整套工具里有被拒的名字就拒绝整个 Member——这是 #838 第一层。
（3）R167（`.33`）：两套随包 preset 在**两个受支持宿主代**上都可用。此前它们按 0.2.2-rc.5 的行生成，
在 0.2.0-rc.2 上因缺 `@deepseek-ai/dsh-tool-schedule` / `dsh-tool-office` 被标 `broken`，旧客户端还会把这种 preset 整个隐藏。
现在的做法是给"宿主可能没有"的行加 Loader 级可用性守卫（`disabled: !!js ctx.get('pluginPackages')?.packageOf(...) === undefined`）：
宿主有包就照常启用，没有就**显式关掉这一行**而不是把整条 preset 标坏。两个宿主上各实测过挂载结果。
（4）R168：客户端不再丢弃 `broken` 的 preset，而是**可见、禁用、并显示原因**。
（5）R169：蓝图的能力面从"预设的常驻作用域"就能观测到，不再要求先有 agent 绑定才能判 deny（消除鸡生蛋的 `TOOL_DENY_SURFACE_UNAVAILABLE`）。

round 171–173（2026-12-06）累计到 `v0.3.0-trial.34`：这一段来自 **8 个 tag 世界的实测**（`v0.3.0-trial.33` 装出的 8 个全新世界，
rc.2 三个 / rc.2.2-rc.5 五个），修的是世界实测点出来、用户能直接撞到的四条：
（1）R171：安装脚本的自检不再"自己拒自己"——宿主独有行的守卫改为**按被验证的那个宿主**求值，`userQuestions` 记为 base 服务；
否则 `.33` 初版在 rc.2/rc.5 上都会在 boot 之前 `TRIAL-PROFILE-PREFLIGHT: FAIL`。
（2）R173-a：boot 还在 `starting` 时到达的 `team.create` 不再直接"创建失败"——只在 `starting` 时做**有界等待**（10 s 上限，boot 结算即醒），
超时仍返回逐字节相同的旧信封（不新增 wire code、不 bump 协议）。
（3）R173-b：解析不了的蓝图不再在 `catalog.list` 里冒充 `migrationState: current`——降级为既有枚举 `unreadable` + 可选只读 `broken`（带文件名的一行原因），健康条目逐字节不变。
（4）R173-c：anchor 根的会话文件缺失不再让整个 host 起不来（issue #831）——记 COLD 状态、boot 继续、readiness 回 `ready`；
其它 boot 错误与 create-boot 的同一错误仍然致命。
（5）R173-d：#839 的一部分——7 个"键带前缀、值不带前缀"的 plugin 码逐个进入 remote 封闭错误词表，并加源码常量漂移机检。
（6）R170：**deny 优先**——当蓝图的 `toolBindings[]` 绑定了一个已被能力面拒绝的工具时，丢弃该绑定并记下结构化原因，
Member 照常接纳，而不是整台 Member 拒绝挂载（这是 #838 的最后一段：`.32` 上 `deny write` + 绑定 `dsh.fs/write` 会以
`TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED ← BINDING_OWNER_UNRESOLVED` 失败）。
本轮 `.33` 之前在 rc.2 与 rc.5 两个宿主上各自从零装出、用同一批对抗蓝图（deny-officer / deny-broad / complex-perm / legacy-plain）
经公开 HTTP 接口建队：四条全部 `ADMISSION_OPEN`、Officer `CREATED`、耐久 operation 全 `COMMITTED`；rc.2 上两套 preset 不再 `broken`。
细节与原始读数见 `docs/STATUS.md` 的 round 170 段与 `.artifacts/r170/evidence/SUMMARY.md`。

round 174–175（2026-12-06）累计到 `v0.3.0-trial.35`：

（1）R174 不是修复轮，是**验证轮**：`v0.3.0-trial.34` 的 tag 装出 6 个全新世界（rc.2 三个、rc.5 三个），
把上一轮四条修复逐条放到**发货字节**上跑——boot 窗口内建队 6/6 成功（0.7–1.6 s）、坏蓝图 6/6 得到
`migrationState: "unreadable"` + `broken`、anchor 根会话文件缺失 6/6 时 boot 存活且能建队、错误词表零 `internal-error`。
证据见 `docs/STATUS.md` 的 round 175 段。

（2）R175 修 #841 的残留：**身份读不出来的蓝图文件不再静默消失**。`catalog.list` 仍然是身份级的
（计划 §7.4：没有 identity 就没有可列的行），所以这类文件**依旧不会**成为列表行——这条边界没有改。
改的是"消失得毫无痕迹"：现在宿主日志会打一行，写明**哪个文件**、**检查器给出的封闭原因**（如
`frontmatter-missing` / `yaml-invalid` / `blueprintId-invalid`）和**该怎么办**（修好或删掉），
并且每个「文件, 原因」组合只打一次，反复扫描不会刷屏。
如果你要的是**在 GUI 列表页上**看见坏文件，那需要给 `catalog.list` 加一个附加字段
（`rejected: [{sourceName, reason, message}]`）——这会改 wire 契约形状，等你裁决，尚未做。

round 182（2026-12-06）累计到 `v0.3.0-trial.41`：

（1）这个 tag **只修一件事**：出错时给你看的那个 `code`，不再把三种完全不同的毛病压成同一个名字。
背景：插件通过 `/team-remote` 报错时会带一个 `code` 字段，客户端（和看日志的你）本来靠它分支。之前这三种情况
报的都是同一个 `MALFORMED_DTO`：
- 你的**请求本身**写错了；
- 你点名的**蓝图不存在**（`blueprintId` 拼错、或那个蓝图已经不在了）；
- 蓝图**文件在磁盘上确实存在、也读得出来**，只是里面的 YAML / 字段有错。

第一种和第三种要你做完全相反的事（改请求 vs 改文件），第二种介于两者之间（换一个蓝图）。共用一个码，
除了读英文消息没有别的办法区分，这就是 round 181 六个世界同时撞到的那条缺陷。

（2）`.41` 的改法：只加**两个具名码**，一个旧码都没有改语义。
- 点名不存在的蓝图 → `TEAM_BLUEPRINT_NOT_FOUND`。消息文字照旧（仍是 `blueprint not found in catalog: <id>`），
  `details.reason` 仍是 `blueprint-not-found`，所以只匹配文字的老代码不会突然失灵。
- 文件读得出来但内容坏了（保存的源文件、以及冻结在注册表里的那一行文本）→ `TEAM_BLUEPRINT_SOURCE_INVALID`。
  消息后面仍带 `(source: <文件名>)`，并且 `details.cause.details` 里**同时保留**原来的 `domainCode: "MALFORMED_DTO"`
  和解析器给出的具体位置（如 `path`）——诊断信息一点没丢，只是不再冒充"你的请求错了"（这条细节当时在
  `.41` 上其实是空的，根因与修法见下面 round 183）。
- 文件**读不出来**（文件消失 / 权限不够 / 一个目录顶着 `.yaml` 的名字）仍是 `TEAM_BLUEPRINT_FILE_UNREADABLE`；
  目录扫不动仍是 `TEAM_BLUEPRINT_DIR_UNREADABLE`。这条线本轮**特意没有放宽**：内容坏 ≠ 读不出来。
- 文档版本太旧/太新仍是原来的版本拒绝码（`BLUEPRINT_VERSION_*`），而且版本判定仍然发生在**读文件、解析内容之前**。

（3）只写名字是不够的：`.41` 同时把这两个码加进 remote 的**封闭错误词表**（`REMOTE_BACKING_ERROR_CODES`），
并加了源码常量漂移机检。这一步不做的话，新码在 wire 上会**退化成 `internal-error`**——`.34` 就是踩了这个坑才补的词表。
换句话说：报错码不是字符串，是一份要登记的表。

（3b）同一个坑本轮还挖出**第三个词表**，一并修了：蓝图"版本不对"的两种拒绝
（`BLUEPRINT_MIGRATION_REQUIRED` = 这个版本我们定义过、现在不跑了，你去迁移；
`BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` = 这个版本我们从来没定义过）是**域层**常量，不属于插件码表，
所以前两轮按插件码表做的漂移机检**在结构上不可能看见它们**。后果比 #839 更差：在 `.40` 上对一份"已退役版本"的蓝图调
`catalog.get` / 用它建队，返回的是 `internal-error` + "internal error in remote handler"，**一个字的诊断都没有**。
`.41` 把这两个值也登记进词表，并把漂移机检扩到**枚举域层那份常量**——这样第三个词表下次也藏不住。

（4）列表侧的连带改动：`catalog.list` 里那个 `broken` 标记（身份标成 `current`、但文档其实解析不了）原来靠
"这个异常是不是契约错误"来判断；改码之后必须同时认这个新码，否则坏蓝图会重新在列表里**冒充健康**。
这一条有专门的回归测试盯着。

（5）**没改的边界**（写在这里，免得当成已修）：
- boot 时插件配置里的内联 anchor 蓝图（`blueprintSource`）解析失败，仍然是 `MALFORMED_DTO`。那条路径不出现在
  wire 上（host 根本起不来，你看到的是控制台文字），本轮按"不扩大改动面"放过。
- `team.create` 的创建前预检在 TOCTOU 竞态下，仍会把"蓝图解析不出来"重包成
  `TEAM_RUNTIME_COMPATIBILITY_BLOCKED` / `blueprint-unresolvable`（请求路径通常更早解析，只有竞态才走到这里）。
- 真实浏览器 GUI 本轮仍然**没有打开过**。

（6）怎么自己看这条修复：照 §3 装好、§5 启动，然后用一个**不存在的** `blueprintId` 建队——现在返回的 `code`
应该是 `TEAM_BLUEPRINT_NOT_FOUND`；再把 `$DSH_HOME/blueprints/` 里某个文件改坏（让 YAML 语法错），去取那条蓝图——
应该拿到 `TEAM_BLUEPRINT_SOURCE_INVALID`，`details.cause.details.sourceName` 就是那个文件名，`details.cause.details.domainCode` 是 `MALFORMED_DTO`。
把同一个文件 `chmod 000`（**不要删**）再取，应当拿到 `TEAM_BLUEPRINT_FILE_UNREADABLE`，细节是 `{name, reason:"file-unreadable", code:"EACCES"}`
——这就是"内容坏"和"读不出来"的分界。**注意**：直接把文件**删掉**得到的是 `TEAM_BLUEPRINT_NOT_FOUND`，不是 `FILE_UNREADABLE`——
扫描器只收真实存在的文件，文件消失等于身份消失（round 182/183 六个世界实测确认，早期文档在这一点上写错过）。
`chmod 000` 之后记得 `chmod 644` 还原。

（7）本轮后的世界实测已跑完：6 个全新世界（rc.5 ×3：13101/13103/13105，rc.2 ×3：3241/3243/3245），
每个世界一名互不通气的测试员，13 项探针。结果 **10 项 6/6 通过**，**F（保存源内容坏）与 F2（冻结行内容坏）6/6 失败**——
码和消息都对，但 `details.cause.details` 是空的（这就是 round 183 修的那条）；I 的 v99 一半 6/6 失败是**简报期望写错**，
不是产品回归（保存文件写未定义版本号会得到 `NOT_FOUND`，见上面的边界）。逐世界报告与两轮汇总：
`dev/agent-workflow/evidence/r182-trial41/`（先看 `briefs/SUMMARY.md`）。

round 183（2026-12-06）累计到 `v0.3.0-trial.42`：

（1）这一轮是**世界实测逼出来的修复，不是计划里的下一项**。`.41` 打完 tag 之后装了 6 个全新世界
（rc.2 与 rc.5 各 3 个，每个世界一名互不通气的测试员），让它们照简报把产品用坏一遍。结果：13 项探针里
10 项 6/6 通过，但有一处**六个世界同时踩中**的缺陷。

（2）缺陷长什么样：`.41` 新加的码**都到了**，可码旁边的**机器可读细节全丢了**。具体说，
"某个蓝图文件内容坏了"这条，六个世界都拿到正确的 `TEAM_BLUEPRINT_SOURCE_INVALID` 和写清文件名的那句话，
但 `error.details.cause.details` 是**空的**——本该在里面的 `domainCode`（原域层码）、`sourceName`（哪个文件）、
`path`（YAML 里哪一段）一个都没有。想看结构化字段去分支的客户端，等于只拿到一句英文话。
冻结在注册表里的坏行（探针 F2）一样：码和话对，细节空。

（3）根因是两个拼写没对上，一行之差：插件自己的错误对象把这个袋子叫 `detail`（单数，
`TeamPluginError.detail`），而 remote 的两个 dispatcher（纯 remote 层一个、生产 S6 层一个）都只读 `details`（复数）。
所以**所有**插件域错误——不止本轮新加的两个码——在 wire 上都丢了这半边证据。这不是 `.41` 引入的，
是长期存在、本轮第一次被真实世界看见：单元测试里喂的是手写的复数写法，所以一直是绿的。

（4）`.42` 的改法：两个 dispatcher 都改成"先读 `details`，没有再读 `detail`"，wire 字段名**不变**，
仍是 `error.details.cause.details`。同时补了两条守卫：一条在 remote 层喂**单数写法**的插件错误（用真实的
`TeamPluginError` 形状），一条在 runtime 层走**真插件 + 真 dispatcher**的端到端断言（`r173-catalog-invalid`），
把"码对、细节空"这个形状钉死在测试里。另有一条旧断言原本**明确写着**"单数袋子不会被 wire 送出"
（`policy-state-bound-blueprint-production-wiring`），本轮把它改成断言细节**必须**到——它记录的是缺陷，不是契约。

（5）**仍然没修、也不是本轮该修的边界**（写清楚，免得当成已修）：
- **保存的蓝图文件里写了一个从没定义过的 `schemaVersion`（比如 99）**，六个世界都拿到
  `TEAM_BLUEPRINT_NOT_FOUND`，而不是 `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`。原因是身份扫描阶段就把这类文件
  判为"身份不可读"、不列进目录（计划 §7.4 的既有行为），于是"版本太新"这条拒绝在**文件**这条入口上根本走不到。
  版本拒绝目前只有**冻结在注册表里的行**能触发（实测该路径是通的）。要不要给文件入口单开一条诊断，属需要裁决的加法。
- boot 时内联 anchor 蓝图解析失败仍是 `MALFORMED_DTO`（不上 wire）；`team.create` 创建前预检的 TOCTOU 分支仍是
  `TEAM_RUNTIME_COMPATIBILITY_BLOCKED`；真实浏览器 GUI 仍然**没有打开过**。

（6）怎么自己确认这条修复：照 §3 装好、§5 启动，把一个蓝图文件改坏（例如把某个 `resource.kind` 写成别的值），
用它的 `blueprintId` 调 `catalog.get`——现在 `code` 是 `TEAM_BLUEPRINT_SOURCE_INVALID`，并且
`details.cause.details` 里应当同时看到 `domainCode: "MALFORMED_DTO"`、`sourceName: "<你的文件名>"`、
以及解析器给的 `path`。

（7）本轮世界实测已跑完：6 个全新世界（rc.5 ×3：13201/13203/13205，rc.2 ×3：3251/3253/3255），14 项探针
（原 13 项 + F/F2 追加"细节必须到"的硬断言 + 把 I 拆成 I-a 与 I2）。结果 **84/84 全 PASS**，`unknowns` 全空，
六个端口全部回到 `000`。另做了一次**独立复核**（不靠测试员的结论）：用脚本把六世界里全部错误响应逐字节重扫——
`internal-error` 出现 0 次；每个插件拒绝都带非空 `details.cause.details`；唯一不带细节的是空字符串与带空格的
`INVALID_BLUEPRINT_ID`（参数在查蓝图前就被拒，本来没有蓝图层细节）。三处**简报期望写错**（是文档错不是产品错）：
建队后成员是 Leader+Officer（Worker 是委派时实例化）、H1 细节键是 `name` 不是 `sourceFile`、保存文件写版本 99 给 `NOT_FOUND`。
逐世界报告与两轮对照：`dev/agent-workflow/evidence/r182-trial41/`。

round 185–187（2026-12-06）累计到 `v0.3.0-trial.44`，两轮只修一件事的**两个面**：一条"声明了审批却永远兑现不了"的车道。

（1）round 185/186（`.43`）：**ask 车道装不上时，拒绝必须发生在装的那一步，而不是等工具被调用时才炸。**
两种坏蓝图都被拿掉了：
- **有 ask 车道、但上界把它允许了**（同一操作既 `ask` 又 `allow`）：现在在**成员装配期**就以可读的类型化错误拒绝，
  `MEMBER_ASK_UNENFORCEABLE`，消息点名**哪个模板、哪个工具、哪个定位符、和怎么改**（放开上界或删掉 ask）；
- **有 ask 车道、但 envelope 没有 `request-control`**（审批请求根本发不出去）：现在在**蓝图加载期**就被拒，
  外层 `TEAM_BLUEPRINT_SOURCE_INVALID`，`details.cause.details.code = MEMBER_ASK_WITHOUT_CONTROL`，
  消息直接说"给这个模板的 envelope 加 `request-control`"。
六个世界实测（`.43`）：归属、权限变更通知、envelope 缺口、真实委派链全部 6/6 通过；上面第一类缺陷的**报错是对的**，
但外层的**码**还是错的——被拒的装配被报成"耐久写入失败"（见下一条）。

（2）round 187（`.44`）：**一个被拒的安装要报出自己的身份，不能替存储背锅。**
上一轮六个世界看到的是：消息明明是 `TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: …`（治理拒绝），
外层码却是 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`——按这个名字，用户会去查磁盘、查权限、重启宿主，而真正要做的是改蓝图。
根因是映射表里没有"子会话创建被策略拒绝"这一分支，于是落进默认的存储故障。`.44` 的改法：
- 适配器把工厂错误的 `name` 与 `code` 一起带进 activation 错误（`causeName` / `causeCode`，只带非空字符串码）；
- 映射时：**带类型化治理码**的失败 → `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`（这个码本来就在远程封闭词表里，
  没有扩词表），原始安装码原样留在 `details`；**没有类型化码的失败**（超时、崩溃等未分类故障）→ 仍是
  `TEAM_RUNTIME_DURABLE_WRITE_FAILED`，语义一个没动。
四个世界实测（`.44`，rc.5 ×2 / rc.2 ×2）：`member.create` 的拒绝形状逐字段一致，**没有一次** `DURABLE_WRITE_FAILED`、
**没有一次** `internal-error`；归属、权限变更通知、envelope 缺口、真实委派链、两套 preset 全部通过。
旁证：另写脚本重扫四个世界的全部 wire 信封（`internal-error` 0 次；6 个 ask 拒绝 6/6 带
`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + `causeCode`；8 个蓝图源拒绝 8/8 带非空细节）。

（3）**怎么自己确认（两步）**：
1. 把下面这份蓝图存进 `$DSH_HOME/blueprints/`（worker 要求写 `/work/report.md` 前问人，同时上界把 `/work` 允许成 `write: allow`），
   `catalog.get` 应当**成功**（加载没问题），然后建队、再建一个 `worker`：
   `member.create` 应当返回 `code: "TEAM_RUNTIME_POLICY_RESOLUTION_FAILED"`，
   `details.cause.details.causeCode: "MEMBER_ASK_UNENFORCEABLE"`、`causeName: "TeamServiceInstallError"`，
   消息里点名模板/工具/路径与修法；**成员不会被建出来**，`/work/report.md` 不存在，也没有 pending 审批。
2. 另一份蓝图（worker 有 ask 车道、但 envelope 只有 `send-message`/`report-progress`）：
   `catalog.get` 就应当被拒，外层 `TEAM_BLUEPRINT_SOURCE_INVALID`、`details.cause.details.code: "MEMBER_ASK_WITHOUT_CONTROL"`。
   两份夹具在 `dev/agent-workflow/evidence/r188-trial44/fixtures/`（`C-ask-unenforceable.yaml` / `D-ask-without-control.yaml`）。

（4）**四条必须知道的边界**（本轮实测到的，别当成已修）：
- **拒绝发生在"加人"，不是"建队"。** 受治 realm 是在成员创建/首次挂载时编译的，所以这类坏蓝图**团队本身会被成功建出来**
  （只有 root + Leader），要到 `member.create` 那一刻才被拒。要不要在建队时就预检成员模板，是 UX 裁决，本轮没做。
- **被拒之后耐久层不干净**：四个世界 4/4 留下一条永远收不尾的 `PREPARED` operation，两个世界（各 1–2 条）还留下
  **空的孤儿子会话记录**（`seq` 全 `-1`、无事件、账本不引用）。已建 #844。这是"拒绝报得对"之外的另一件事。
- **`details.causeCode` 这个路径不存在**：remote 层统一把插件域细节嵌在 `details.cause.details` 下，
  真实路径是 `details.cause.details.causeCode`（与蓝图错误的 `details.cause.details.code` 同一约定）。
- **真实浏览器 GUI 仍然没有打开过**（本机没有 `bsk`）。徽标「N 运行中」本轮只测到**数据源**：
  计数函数 `deriveTeamDockCounts`（`packages/client/src/model/team-dock-model.ts:110`）只数**非 Leader** 的 `RUNNING` 行，
  四个世界在活干完之后这个数是 0；恒为 `RUNNING` 的只有 Leader 的耐久根行（按上述函数不进计数）。
  但 `liveActivity.lastActivityAt` 对 resident 行是**读的时刻**盖章（`s6-live-overlay.ts:124`），
  任何直接读该字段的界面都会永远显示"刚刚活跃"——这是构造性的味道，尚未证明影响界面，也没修。

round 188–190（2026-12-06）累计到 `v0.3.0-trial.46`，三轮都在修**同一件事的收尾**：一个被治理拒绝的成员激活，
拒绝之后账本里留下什么、下次再碰它时报什么。

（1）round 188（`.44`）：**被拒的安装要报自己的身份**，这条已在上一节写过——修复成立（`member.create` 上外层
`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + `details.cause.details.causeCode`），但四个世界同时点出**拒绝之后耐久层不干净**：
4/4 世界留一条永远收不尾的 `PREPARED` operation（同一操作 id 每次重驱都重试），2/4 世界还留空的孤儿子会话记录。已建 #844。

（2）round 189（`.45`，`092473eef`）：**被永久拒绝的激活要把操作收尾，而不是永远挂在 `PREPARED`。**
这不只是"日志难看"：激活的第 7 步把 `PREPARED` 当**在飞的配额预留**（`packages/runtime/activation/checks.ts:400-406`），
所以一次重试也修不好的拒绝会**永久吃掉团队的一个实例槽位**。改法是窄口结算，不是"失败就改状态"：
- 新增一个封闭的**加成**集合 `PERMANENT_ACTIVATION_CAUSE_CODES`，今天只有 `MEMBER_ASK_UNENFORCEABLE` 一个成员。
  它读的东西（ask 声明与撞上的上界）全部来自**已绑定的蓝图文本**，会话里的任何变更都不可能让它变成可成功，
  所以"同 token 再试一次"不是同一条逻辑操作——诊断会告诉人去开一个**新** token。
- 提供方在**两条**会碰到 step 13 拒绝的路径上都结算：全新激活的 step 13，以及 `coordinator.recover()` 对历史
  `PREPARED` 行的重驱动。收成终态 `FAILED` + 一条 `failureDiagnostic`（点名 step 13、说明成员从未被创建）。
- **其余每一个 step-13 故障照旧 roll-forward**：行留 `PREPARED`，同 token 继续重驱（`p6t1` R7/R8 的契约没动）。
  被拒的调用方拿到的错误**一个字节都没变**（round 187 的 wire 身份原样），拒绝永远不会被结算动作盖掉；
  结算写自己失败时，`details` 追加 `settlementWriteFailed: true`，拒绝仍然优先。
- 六个世界（rc.5 ×3：`13505`/`13507`/`13509`；rc.2 ×3：`3295`/`3297`/`3299`）：拒绝身份、零副作用、**收尾**全部通过，
  6/6 `PREPARED=none`，端口全部回 `000`。**唯一 FAIL 是同一个 token 重放**（6/6）：外层码 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`
  （"存储坏了"），message 和 details 却写着 `providerCode: ACTIVATION_OPERATION_FAILED`——而那条路径**一次写都没有发生**。
  这是下一轮要修的东西。

（3）round 190（`.46`，修复 `42a8f8d56`，发版 `86bda6711`）：**终结的操作被同 token 重放时，报自己的名字。**
根因只有一行：`packages/runtime/admission/gate.ts` 的映射函数没有"操作已终结"这个分支，于是落进历史上代表
"存储故障"的默认分支。改法三处 + 一次必须的重建：
- 错误码表新增封闭成员 `TEAM_RUNTIME_OPERATION_FAILED`；映射函数加 **1:1** 分支（不再经过默认分支），默认分支仍是
  `DURABLE_WRITE_FAILED`，round 187 的"策略拒绝"分支不动。
- 新码加进远端**封闭白名单** `REMOTE_BACKING_ERROR_CODES`。**不做这一步，线上会被降级成 `internal-error`**——这是以前踩过的坑。
- **必须重建客户端 composition bundle**：远端错误码白名单被整份内联进 `client-bundle.js`，只改服务端不重建，装出来的字节还是旧词汇表。
- 两个世界复测（rc.5 `13511` **8/8**、rc.2 `3301` **9/9**）：同 token 重放现在拿到 `TEAM_RUNTIME_OPERATION_FAILED`
  + `providerCode: ACTIVATION_OPERATION_FAILED`，诊断逐字节相同、**不多写一行**（行数 2→2，w2 连打 5 次稳定），
  冷重启后账本仍是 6 行、重放仍报同一个码；正常建队/加人/新 token 重开都不受影响；收尾 `PREPARED=none`。
- 另外补了一道**漂移测试**（`aee7aa127`）：断言整个封闭运行时词表要么在白名单里、要么在显式豁免表里。
  以前"加了码忘了进白名单"在编译、单测、门禁里全绿，只有真实世界才会看见 `internal-error`；豁免表今天只有一项
  （`ROOT_WORK_PAYLOAD_MISMATCH`，它在到达 dispatcher 之前就被改写成另一个已在白名单内的码，原始码从不上线）。
- 门禁：`092473eef`（305.7 s）、`8dd2901ca`（306.7 s）、`42a8f8d56`（310.8 s）、`86bda6711`（309.1 s），
  四次都是 `pass=10 fail=0 skip=0 refused=0`，各自单独跑、不与构建/世界重叠。

（4）**怎么自己确认（`.46`，最短路径）**：
1. 装上 `.46`，`grep -c TEAM_RUNTIME_OPERATION_FAILED` 应当在这三处各命中 1 次：
   `packages/runtime/dist/packages/runtime/admission/errors.js`、`.../remote/src/handlers/dispatch.js`、
   `packages/client/composition-shim/client-bundle.js`；`.../runtime/admission/gate.js` 里应能看到操作已终结的映射分支。
2. 用上一节那份 `C-ask-unenforceable.yaml`（`dev/agent-workflow/evidence/r188-trial44/fixtures/`）建队、再建 `worker`：
   第一次应拿到 `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + `causeCode: MEMBER_ASK_UNENFORCEABLE`；
   **同一个 `requestToken` 再打一次**，应拿到 `TEAM_RUNTIME_OPERATION_FAILED`（不再是 `DURABLE_WRITE_FAILED`），
   `details.providerCode: ACTIVATION_OPERATION_FAILED`，且账本**不会多出**一行；换一个新 token 重开则回到策略拒绝 + 一条新 `FAILED` 行。

（5）**三条必须知道的边界（本轮实测到的，别当成已修）**：
- **`.45` 的收尾只覆盖"重试也不会变"的那一个码**（`MEMBER_ASK_UNENFORCEABLE`）。其余拒绝为什么留在 `PREPARED` 是刻意的
  roll-forward 契约（崩溃窗口靠同 token 重驱收敛），不要把它读成漏修。
- **#844 后半没修**：rc.5 上被拒的激活仍会在盘上留下**空的孤儿子会话记录**（rc.2 世界 0 条）。原因是宿主先宣布会话、
  再装配，且不暴露删除缝——在 R1–R3 下本轮动不了（需要改宿主源码 = `CORE_SEAM_BLOCKER`），等宿主侧缝或另行裁决。另外世界里的宿主 console
  对这种拒绝**零日志**，所以"控制台能看到原因"这一项是空检查，不算验过。
- **本轮的安装不是从 GitHub 装的**：这台机器出网到 GitHub 不通（代理也死了），两个世界是从**本地裸镜像的同一个 tag**
  装出来的（`git+file://…`），字节与 tag 的 git 树一致，但 `github:` 远端安装路径、codeload 打包、远端 tag 可见性
  **本轮都没有验证**。（推送那半已经补上：写这一节时出网确实不通，但当晚网络恢复后已用 SSH 传输把
  `vnext/a1-cut` 推到 `d1e730e07`、把 `v0.3.0-trial.46` 推到 origin，`ls-remote` 复核 peel = `86bda6711`；
  https 传输对 git 仍是坏的，见 `SESSION_ROUTER_LOG.md` 的 Round 190 收尾条目。）
- **真实浏览器 GUI 从未打开过**（本机没有 `bsk`）：徽标"0 运行中"与错误码在界面上的呈现都没有像素级证据；
  "GUI 已修"不是已证事实。

（6）**回滚**：要退回旧行为，`.44`（peel `74726e368`）与 `.45`（peel `8dd2901ca`）两个 trial tag 都仍可安装；
`.46` 也是 **trial 不是 release**（PR #822 仍 DRAFT，无 merge / 无 release）。三个 tag 都只改安装位，
`:3080` / `~/.dsh` / `~/.bsk` 零触碰。

round 180（2026-12-06）累计到 `v0.3.0-trial.40`：

（1）这个 tag 修的是 `.39` 那条**补救话本身**，因为它在实测里是错的、也是不完整的。用 `.39` 自己的字节装世界、
按它的话操作，暴露两个问题：

- **它替用户猜了「里面没有数据」**。存储层只在 additive 表（`permission_overlays`）缺 stamp 时才报告行数；
  对 baseline 表缺 stamp 只报「缺 stamp」。而一个**曾经跑过团队**的 home 完全可能在缺一个 stamp 的同时仍然
  持有真实行（实测那个 unit 有 2 个 team session、3 个 member、2 条 ledger）。按 `.39` 的话删掉 = 删真数据。
- **按它的话删完，这个 home 会永久起不来，而且没有提示**。删掉 unit 之后，home 的 session 存储里还留着
  团队 anchor 会话 `team-root`；下一次启动会死在 `SessionAlreadyExistsError: session "team-root" already exists`，
  再启动多少次都一样（`.39` 世界里连试 4 次 boot，全部同一条错误）。

（2）`.40` 把补救话改成**不猜**：

- **partial create（缺 baseline stamp）**：现在同时给出两种现场——「这个 home 从没跑过团队（典型原因：首次
  启动被打断）→ 删掉 unit 是安全的」和「这个 home 以前跑过团队 → unit 里可能有真实行，**不要删**：挪到一边、
  留一份副本，有备份就恢复」。判据不在报错里，所以不替你做决定。
- **content without a stamp（表里有行、但没有该表 stamp）**：维持「**不要删**」，并补上「删了会怎样」：丢掉行，
  而且 anchor session 还在，下一次启动同样失败。
- **新增 anchor 冲突的补救话**：如果启动死在 `session "team-root" already exists`，现在会点名被占用的 anchor、
  它的 `sessions` 根、以及两条出路——**从副本/备份恢复 Team unit**，或者**换一个空的 `DSH_HOME` 重新开始**；
  并明确写「不要用删 session 存储来绕」，那里是这个 home 的全部会话。

（3）它仍然只是**提示**，不是自动修复：插件不删、不挪、不替你重试。真实浏览器 GUI 仍然没有打开过，
不能把这条当成「GUI 已修」。

（4）**怎么自己复现**（隔离 home，别拿 `:3080` 的 home 试）：照 §3 装好、§5 启动一次让 home 建起来、再停掉，
然后把 `$DSH_HOME/storages/team_domain.json` 的 `tables.schema_meta` 里删掉一个 baseline 键（例如
`member_instances`），再启动——你会看到 `bootstrap FAILED:` 加一行 `REMEDY:`，且这行现在会**同时**提到两种
现场。想复现 anchor 冲突，就把整个 `team_domain` unit 删掉再启动，此时 `REMEDY:` 会点名 `team-root`。

（5）世界实测与证据目录见 `dev/agent-workflow/evidence/r180-trial40/`。

round 179（2026-12-06）累计到 `v0.3.0-trial.39`：

（0）**注意：本节第 (2) 条那句「删掉是安全的」已被 `.40` 修正**——缺 baseline stamp 时 unit 里仍可能有真实行，而且删掉后会留下 anchor 会话冲突；请以上一节（round 180）为准。
（1）这个 tag 补的是**启动失败时的补救话**，不是新功能。前几轮记录过一条会把人卡死的现场：插件 boot 在写
`team_domain` 的 schema stamp（一个"这个 home 的存储已经建好了"的标记）中途被打断——最常见的原因是端口
冲突后强杀、或上一次启动被直接掐掉——这个 `DSH_HOME` 此后**每次**启动都会失败，报的是
`schema_meta stamp for store '<store>' is missing (partial create or corruption)`。这是有意的
fail-closed（宁可起不来，也不在半坏的存储上跑团队），但报错里**没有一句告诉用户该删什么**。

（2）现在失败时，boot 日志在原来那行 `[dsh-agent-team] bootstrap FAILED: …` 后面会多一行
`[dsh-agent-team] REMEDY: …`，把**具体路径**和**该做什么**写出来。原来那行逐字节不变（你原来的
grep / 脚本不受影响）。补救话按两种现场给，别照错的那条做：

- **partial create**（stamp 缺、里面没有真实行）：这条 home 的团队存储没建完，删掉是安全的。它点名的
  路径就是你该删的那些，两种布局都会列出来——目录形态 `$DSH_HOME/storages/team_domain/` 和 legacy
  整单元文件 `$DSH_HOME/storages/team_domain.json`（真实世界用哪一种取决于它当初怎么建的，两条都会
  被点名；不存在的那条删了也无害）。删完再启动一次即可，插件会重新建全套 stamp。
- **rows-without-stamp**（stamp 缺、但里面有真实行，报错里带 `problem: rows-without-stamp`）：**不要删**
  ——那里面有你的团队记录。这条给的是"把文件挪到一边 / 从备份恢复"的指示，删了就真没了。

（3）它是**提示**，不是自动修复：插件不会替你删或挪任何数据，也不会自己重试。这是刻意的——自动替你
猜一个动作，最容易把好数据一起清掉。

（4）**怎么复现这条提示**（在隔离 home 里，别拿 `:3080` 的 home 试）：照 §3 装好、§5 启动一次让 home
建起来、再停掉，然后把这个 home 弄成"半写"形态再启动（确定性复现，不必真去强杀）：

- **partial create**：编辑 `$DSH_HOME/storages/team_domain.json`，把 `tables.schema_meta` 里除前两个
  之外的所有键删掉（`schema_meta` 自己保留），其余不动。
- **rows-without-stamp**：保留全部 stamp，只删掉 `permission_overlays` 那一个键，并往
  `tables.permission_overlays` 里塞一行（任意 `"k": "v"`）。

再启动一次，输出里应当**同时**出现 `bootstrap FAILED:` 与 `REMEDY:` 两行，且 `REMEDY:` 点名的路径在
这个 home 里**真实存在**；`REMEDY:` 里绝不应当出现 `storages/ledger` 这类由逻辑表名拼出来的路径。

（5）边界与测试：单元级 9 例（`packages/runtime/test/boot-remedy.test.ts`），判定只看错误的结构化词汇
（`code` / `details` / `cause` 链），**不看 message 文本**——文本会漂移。本轮同样**没有**在真实浏览器里
点过任何东西；这条证据是宿主 console 文本级别的，不能当作"GUI 已修"。证据目录见
`dev/agent-workflow/evidence/r179-trial39/`。

round 178（2026-12-06）累计到 `v0.3.0-trial.38`：

（1）这个 tag 修的是 `.37` 没修完的另一半：**补归属补得太晚**。宿主的输入框禁用条件里有一条
`hero && chipTitle === undefined`——`chipTitle` 是"这个会话属于哪个工作区"的标题，取自**客户端**的
工作区列表。刚建出来的根会话是空白会话，处在 hero 姿态；`.37` 是先把会话打开、之后再补归属，所以
第一帧里工作区列表还没有这个会话 → 标题取不到 → 输入框禁用（页面上显示「选择一个工作区开始」）。
用户看到的就是"团队建好了，但对话区是死的"。补归属写成功之后也可能一直不刷新，因为客户端的
工作区镜像只靠宿主的增量帧更新。

（2）修法（仍然不碰宿主、不发新命令）：把顺序倒过来——**先补归属、再打开会话**。补归属本身会等到
客户端的工作区列表真的列出这个根（最多等 1 秒），所以打开时第一帧就已经有工作区行，输入框当场可用。

（3）顺手修了一个会静默失败的路径取值：补归属要"重述"一个目录给宿主，宿主按规范化后的路径比对。
以前优先用你在选择器里写的路径（可能带尾斜杠、符号链接、相对写法），一不一致就被宿主拒
（`TEAM_CREATE_WORKSPACE_MISMATCH`）而客户端只记一条没人看的结果——等于静默失败。现在优先用
**宿主自己绑定的那个规范化路径**，其次才用选择器里的写法，最后才用会话 `cwd`。

（4）测试：新增两条回归（"打开的第一帧工作区列表里必须已经有这个根"、"选择器写法与宿主规范化路径
不一致时只许用后者"）。`packages/client` 全包 975/975 通过、`typecheck` 干净、`client-bundle.js`
与源码同一次提交重建。

（5）边界照旧说清：这一轮是**客户端（单元）级**证据，真实浏览器里没有点过。也就是说"输入框现在可用"
是代码路径上的推论 + 单测，不是页面截图。真实 GUI 复验仍然只能靠你在 `.38` 上点一次。

round 177（2026-12-06）累计到 `v0.3.0-trial.37`：

（1）这个 tag 修的是 `.36` 的**假成功**，不是新功能。`.36` 给 GUI 建出来的团队根会话补工作区归属时，
用的是宿主的 `session/create`（把一个已存在的会话挂到某工作区）。在 0.2.2-rc.5 上这条命令的语义变了：
只有会话**已经是**那个工作区的成员时它才复用；对一个还没归属的根会话，它会**新建一个不同的会话**
挂进去，然后返回"成功"。所以 `.36` 在 rc5 上看起来成了、实际上根会话仍在「未分组」，而且每点一次
多出一个空会话。这条是在真世界里测出来的（`r176-w2`：根会话 0 个工作区、每次调用多 1 个空会话）。

（2）修法：改用 `team.create` 的**冷重试**——对一个已经绑定过的根会话再发一次带 `workspace` 的建队
请求，宿主会重跑它自己的挂载逻辑，把**同一个**根会话挂到那个工作区。这条路径 rc.2 和 rc.5 都支持，
不需要改宿主、不需要发新命令。要挂到哪个目录按这个顺序取：你创建时选的工作区路径 → 宿主在建队响应里
绑定的默认工作区（`defaultWorkspace`）→ 根会话自己的 `cwd`。

（3）真话护栏：现在只有**工作区列表里真的出现这条归属**才记为"已归属"；宿主说成功但列表里没有，
记为 `attach-unconfirmed`——明确不是成功。测试里还加了一条 tripwire：这条补归属路径永远不许再调
`session/create`，一调就红。

（4）实测：`r176-w1`（rc.2）与 `r176-w2`（rc.5）各 9/9 通过——根会话进了那个工作区、**没有新建会话**、
第二次调用幂等、`team.listRoots` 不受影响。这里仍然是**wire 级**实测：真实浏览器里打开页面还没有验，
这一点在 `docs/STATUS.md` 里写明，不当成"已修"。

round 176（2026-12-06）累计到 `v0.3.0-trial.36`：

（1）本 tag 修的是 **GUI 建队后会话区是死的**（issue #832）。症状：在「新建团队」里不选工作区直接创建，
团队建得出来、Leader 也在跑，但对话区停在一张空白 hero 上、输入框禁用；刷新页面后这个会话落到
「未分组」，只能从侧边栏点回来。原因在 wire 上很具体：`team.create` 只有在请求**带了** `workspaceId`
时才把根会话挂到工作区；不带时根会话的 `cwd` 不属于任何工作区行，宿主于是按"没有工作区的会话"渲染。

（2）修法**不碰宿主、不发新命令**：建队成功后，插件就地给这个刚建出来的根会话补一次归属——
先读一次工作区列表，已经在任何工作区里就什么都不做；否则用你选的路径（没选就用宿主上报的 `cwd`）
建行或复用行，再让宿主用它们自己的 `session.create({workspaceId, sessionId})` 收养这个会话。
整个过程幂等、失败只记录成一条结果而不让建队失败；**handoff 产生的根刻意不处理**。
工作区路径与会话 `cwd` 不一致时宿主会以 `session/conflict` 拒绝，这种情况被如实记录，不会假装成功。

（3）证据边界必须说清：这条 UI 修复本轮只到**挂载/单元层**（client 套件 63 用例 + 全 client 包
948/951，3 个失败在干净 master 上同样复现、与本改动无关），**真实 GUI 端到端本轮没有验**。
真正"打开页面看到输入框可用、刷新后会话在工作区里"的证明要靠本 tag 装出的世界去跑，属于下一件事。

（4）同批还钉死了一句会漂移的拒绝说明：`ADMISSION_REMOTE_UNAVAILABLE` 的正文长期把
`team.admitInitialWork` 说成"被拒绝"，而它早就改成走**投递**了。现在正文里用反引号点名的命令
必须与机器分类表里的"拒绝集"逐项相等，多一个、少一个都红。

round 142（2026-12-05）另加 `v0.3.0-trial.14`：与 `.13` 相比**只多了本文档的更正、本轮证据和版本号**，
产品字节未改。它存在的理由是一条文档缺陷——本指南原先给的 pnpm store 变通写法在 pnpm 11.x 上**无效**，
而这条恰好是沙箱用户装不上的第一道坎；§3.1 已按实测更正，§3.5 记录"全新 home 按文档从零装"的实测结果
（`issue #831` 未复现、`issue #835` 仍成立且属 stock 默认行为）。

round 143（2026-12-05）另加 `v0.3.0-trial.15`：同样**只动文档、证据和版本号，产品字节未改**。它补的是"凭什么相信这些结论"这一层——新增 [`docs/trial/TRIAL-REPORT.md`](trial/TRIAL-REPORT.md)，把本 trial 线每条主张对应的判定、证据文件和复跑命令列成一张表（含**未通过**的 UI 项 #832/#833/#834 与仍待裁决的进程 `ask` 问题）；同时把 `v0.3.0-trial.14` 的独立安装复测落成 tracked 证据（`dev/agent-workflow/evidence/r142-stock-install/ship-verification.txt`），并给安装面 dist 核对补上**可复跑的确切命令**（此前只有数字）。

round 144（2026-12-05）另加 `v0.3.0-trial.16`：**产品字节有改动**（本轮不是文档轮）。修的是 issue #836——
写者锁把 `pid` 号当身份，`.15` 的世界被强杀之后再启动会永久 `SETTLEMENT_WRITER_CONFLICT`（真实取证：
同一世界连续两次启动失败，锁里写的是命名空间里的 `pid 20`，宿主上根本没有这个进程）。判据改成"THE WRITER
是否还活着"（start ticks；旧格式锁用出生时间证明），旧锁也能自愈；`docs/plans/memo/ute2-settlement-20261120/`
已同步语义。证据 = `dev/agent-workflow/evidence/r144-lock/`（三用例复现脚本 + 真实失败现场），
正负控 = `packages/runtime/test/vnext-admission.test.mjs` ADM-184/185。另把 `v0.3.0-trial.15` 的独立安装复测
落成 tracked 证据（`dev/agent-workflow/evidence/r143-stock-install/ship-verification.txt`）。

round 145（2026-12-05）另加 `v0.3.0-trial.17`：**产品字节有改动**（客户端两处 + 一处只改注释）。两件事：
(1) 用 `.16` 的从零安装世界 + **真实模型**把 GUI 主路径整条跑通了一次（建团队 → 初始任务 → Leader
`team_delegate` 真产 Worker → Worker 的 bash 逐条 `ask` → Leader `team_resolve_control allow` →
`team_collect` 拿回 settlement → Leader 最后用 `ask` 把无关审批交回人类），判定见
[`TRIAL-REPORT`](trial/TRIAL-REPORT.md) §0 第 17 行，原始 VOM/截图/启动日志在
`dev/agent-workflow/evidence/r145-real-trial/`；(2) 修 #833（未选蓝图时"兼容性"空、创建按钮禁用无原因——
现在空态有一行说明，禁用按钮带同一条 `title`）并把 dock 那个**没有公开 seam 可实现的**跳转按钮从"无声
no-op"改成"有解释的 no-op"（点击经宿主公开通知 seam 说一句"团队页在顶部标签栏"；seam 缺失的逐行核对
写在 `TRIAL-REPORT` §6 与 issue #832 的评论里）。#834 与 #835 本轮**未改**，仍在 §6 列明。

round 146（2026-12-05）另加 `v0.3.0-trial.18`：**只动文档、证据和版本号，产品字节未改**。这一轮做的是
"上一版能不能交到别人手上"的验收：从零安装 `v0.3.0-trial.17`（install 28.6s、lock tarball = `662a88a67…`
= tag peel、`runtime/dist`/`client` composition shim/`.agents/skills` 与仓库逐字节相同、boot 干净、401→303），
然后在**全新** home（`tests/homes/r146-ship`、端口 `3188`）用真实 `deepseek-flash` 在 GUI 里跑两回合
（6 轮/85 步/4.6M tok）：worker 六种工具 allow-completed 与两条 `LANE_DENY` 两面都量到；Alpha.6 完整一条链
（ask → wake 路由 Officer → `control-current-leg-transferred` → Leader allow → 真实执行）；`team_grant_permission`/
`revoke` 仍只改 overlay、不抬高编译期车道；#835 在 `.17` 的全新 home 上按要求复现（首启即写 `team-root` + Officer）。
证据 = `dev/agent-workflow/evidence/r146-ship/`（REPORT + 6 帧 VOM + 逐工具 facts + 耐久域 + 安装/启动日志）。
未测与限制都写在 `TRIAL-REPORT.md` §6（含 Alpha.6「Officer 死亡重启」「手工建 Officer」两臂**未测**、`bash` 的
`ask` 请求不带可见命令、`write` 不自动建父目录）。

round 147（2026-12-05）另加 `v0.3.0-trial.19`：这是本轮唯一一个**动产品字节**的提交，改的是 issue #834 的一半——
创建成功的反馈原先只活在创建面板里，面板一关就没有任何"团队建好了"的痕迹（只剩 dock 徽标）。现在创建路径把
宿主公开的通知 seam（`conversation.input.for(actx).notify`）接上：overlay 关闭、根会话打开之后，在**新根会话**里说
一句"团队已创建：当前对话就是团队根会话…"，并带一次性 `sessions.refresh()` 兜底（新根可能还没进客户端列表）；
失败分支**不发**通知（有负向测试）。逐层落点 = `TeamCreationPanel` → `TeamView`/`NewTeamEntry` 注入面 →
`team-mount-core.announceCreatedTeam`，新增 locale key `intent.createdNotice`。实测：client typecheck 干净、
`team-creation-panel.client.spec.tsx` + `client-plugin-mount.test.ts` 74/74 通过；把重build 的
`client-bundle.js` **热拷**进已安装的 `.17` 世界（3188）后驱动真实 UI，overlay 关闭 8 秒后 VOM 里出现该 status，
真实建出 `session-2f8e057b-…` + Officer `inst-0dct0lf1554z`。**限制**：该通知是 transient（刷新页面即消失）、
只覆盖"创建完成后"而不覆盖"创建中"的阶段反馈，**#834 仍 OPEN**；热拷是 scratch 手法，从零安装 `.19` 的复测归下一轮。
证据 = `dev/agent-workflow/evidence/r147-issue834/`（REPORT + 3 帧 VOM + 截图 + 耐久域摘录）。

round 148（2026-12-05）另加 `v0.3.0-trial.20`：**产品字节 = `.19`，只追加文档与证据**。这一轮把上一轮挂着的两件事一起做完：
(1) 从零安装 `.19`（新 home `tests/homes/r148-ship`、端口 3189；install 29.3s、lock tarball = `30fa47c86…` = tag peel、
`runtime/dist`/composition shim/技能逐字节相同、boot 干净、401→303），并在**装出来的** `.19` 上确认 #834 的创建通知
（创建一个团队，新根会话出现"团队已创建…"；整页刷新后消失——transient，如实记录）；(2) 真实 `deepseek-flash` 把
Alpha.6 剩下的两条臂跑完：真实模型 Leader 在 live 时先试建第二个 Officer → 拿到 `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE`
的原文拒绝；再 `team_archive_member` 归档（`SETTLED→ARCHIVED`，六步）→ `team_create_member` 建替换 Officer
`inst-0j8nhg507zoa` → 下一次 worker `bash` ask 的 wake 正确指向**新** instance 并真实执行 `echo R148-ARM-B`（exit 0）。
**代价**：量到一条新的权威性缺口（issue **#837**）——wake 只给 Officer 注意力、不给签字权，两轮 8 条终态决定全部由
leader 作出；被唤醒的 Officer 无法裁决，转而自己跑 `bash` 并连抛 4 个 ask，最后 Leader 问人类、操作者答 `deny` 才止住。
调试还量到同一 `[team-root-work requestToken=…]` 被重投 5 次、每次起一个完整回合（at-least-once 没有会话层去重）。
证据 = `dev/agent-workflow/evidence/r148-ship/`（REPORT + 安装日志 + 两份 ledger + 逐成员 facts + 10 帧 VOM/截图）。

round 149（2026-12-05）另加 `v0.3.0-trial.21`：**产品字节相对 `.20` 多一条 Leader 侧交接通知**，并修正了上一轮的一个结论。
(1) **撤回 R148 的 #837 读数**：ask 行的 `reviewAuthority: "leader"` 是权限**下限**（`alpha6-ask-case.mjs` 硬编码），
wake 文本写着 "yours to decide"，`team_resolve_control` 接受非 Leader 调用者（转发 `assignedOfficer: true`）——
权限可委派，Officer 能签；R148 的 8-of-8 只是"Leader 先到"。(2) **真正修掉的缺陷**：Officer 把 leg 交回 Leader 时，
Leader 收到的通知此前与"创建期通知"字节相同；新增 `renderLeaderTransferNotification()` 后，Leader 会话里出现
`[team-control-transferred requestId=…] … handedOffBy / cause / reason / transferredAt … It is now YOURS to decide`。
(3) **两次真实模型回合**：run1 里 Officer 5.9 秒自主 `allow`（Leader 零次 `team_resolve_control`）；run2 里 Officer
真实 `handoff`、Leader 会话收到新通知、随后依 Officer 的直接消息裁决 allow、worker exit 0。**但通知晚到约 10 分钟、
落在裁决之后**——控制通知走 await-idle 队列，穿不透忙碌的 Leader 回合（R149-D1，未修）；`team_list_pending_control`
仍不能表达 leg 持有者（R149-D2）；Officer 的 wake 载荷可以只有 `requestId`（R149-D3）。
(4) 本轮的两次真实回合用 **dev-link** 安装（`link:` + `dsh.profile.bundles`），**不是**从 tag 零安装——
tag 打完后的补测见下一条。
(5) **全量十腿门禁在本轮 head `89882d9bb` 上 PASS**：`DSH-CI-VERDICT pass pass=10 fail=0 skip=0
skipped=none legs=10 refused=0 refusedlegs=none seconds=337.8`；census 两次捕获 `611f/7527l`、身份集合与
已发布基线相同（计数移动、集合未动）。**同一棵树上的第一次 `--full` 是 RED**：唯一失败腿 census，5 条新红
全在本轮两个未入账的 scannable 文件上（`scanner counts 1349, ledger derives 0 + 1347`）——按 p4t6 法补 lane
`round149handoffnotice.json`（1347 → 1349）后重跑即绿。原文 = `evidence/r149-transfer-notice/gates/01-ci-pr-gate-full.log`。
(6) **`.21` 的零安装补测（round 150）**：全新 `tests/homes/r150-ship` → `pnpm dsh plugin --profile web add
'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.21'` → `install-trial-profile.sh`（preflight PASS，Alpha.6 opt-in
已写）→ 无 key 启动 3191：`GET /` 401、`/?token` 303、`/team-remote` MOUNTED、0 error/fail。锁 tarball
`e2a2bcb3cd89…` = tag peel；`runtime/dist` / composition / skills 与仓库逐字节相同；首启耐久是 `team-root` +
Leader + Officer，蓝图 **rev 3**；并且直接从装出来的 `dist` import `renderLeaderTransferNotification` 渲染成功
（token / `handedOffBy` / "YOURS to decide"）。**该轮无 key、无真实模型回合**，不声称。
证据 = `dev/agent-workflow/evidence/r149-transfer-notice/`（REPORT + 两个 run 的 ledger/facts/VOM + 预修对照世界）
与 `dev/agent-workflow/evidence/r150-ship/`（零安装 transcript）。

round 151（2026-12-05）另加 `v0.3.0-trial.22`：**产品字节只改了 review wake 的文本**（一个文件、三句话），
针对的正是 `.21` 那轮暴露的 R149-D3。上一轮的真实回合里，被指派的 Officer 收到的 wake 只有 `requestId`
（载荷里没有 summary / tool / kind / authority scope），它的判断是 "Insufficient detail to judge: only the
requestId was provided — no summary, toolName, kind, or authority scope"，于是把 leg `handoff` 给 Leader；
而 handoff 会让等待排到**正忙的** Leader 回合之后（那次晚到约 10 分钟）。
本轮**没有动载荷**（ADR-A6-1 仍要求 wake 只带 id），只把"缺口用哪一次读就能补上"写进文本：
`team_list_pending_control` 是以**被指派 reviewer 身份**作用域的，返回的就是这几行
（requester / subject / tool / kind / `reviewAuthority`）；同时点明 `handoff` 把等待移到 Leader、可能慢得多。
**实测**（dev-link 世界 `tests/homes/r149-fix`、宿主 `:3192`、模型 `deepseek-v4.1-flash`（catalog id
`deepseek-flash`）、新建蓝图 rev 3 的全新 `team-root` 会话）：2/2 次 ask 都由**被指派的 Officer 本人**裁决，
决策耗时 **3.56 s / 1.99 s**，零 handoff、Leader 侧零 `[team-control-transferred` 通知。
两段 wake 文本逐字节存档（`wake-texts.txt`），Officer 的 transcript 显示第一步读文本就是
"I'll read the pending control case assigned to me, then decide." 并调用 `team_list_pending_control`，
第二步依据 summary/tool/kind/指纹裁决。**不声称因果**：N=2、单模型、单队、同一会话上下文，
且本轮用 dev-link 安装而非从 tag 零安装；R149-D1（控制通知穿不透忙碌回合）与 R149-D2
（Leader 侧看不到裁决者身份）当时**未修**——D2 已在 `.24` 修掉（见 round 154 段），D3 只是收窄。
证据 = `dev/agent-workflow/evidence/r151-wake-payload/`（REPORT + 两次 run 的 ledger + 双方完整 transcript）。

round 152（2026-12-05）另加 `v0.3.0-trial.23`：修掉一条**会让人用不下去的客户端缺陷**（R152-A），并推蓝图到 **rev 4**。
(1) **缺陷**：在 `.21`/`.22` 上用 GUI 建的团队（受管行），刷新页面后回团队的入口只剩「以 Team 模式打开」，
而它在 `.22` 上**每次**都返回 `ADMISSION_REMOTE_UNAVAILABLE: … (team.ensureRootLive is agent-execution not
work-delivery)`——即使团队明明还活着。根因在客户端：入口不看宿主已经算好的存活读数，无条件先发
`team.ensureRootLive`，而这条命令在中心配置世界里被分类为 `agent-execution`（A1 cut 一律拒绝投递）。
(2) **修法**（只动本仓 `packages/client`）：face 多收 `liveness?: {live}`，`row.live === true` 时跳过 ensure、
直接 `ctx.uiWorkspace.openSession`；未知/已死时**原序列一字不改**。新增 3 个模块级用例 + 2 个组件用例。
(3) **修完的真实回合**（dev-link 世界 `tests/homes/r152-ship`、宿主 `:3193`、`deepseek-flash`、rev 4）：
GUI 点开 rev 4 的「回到 Leader」→ 在 Leader 会话里发一条任务 → Leader `team_delegate`（11.789 s）→
worker `bash echo R152-REV4`（8.490 s，exit 0，中途被审批闸拦下）→ `team-review-wake-routed` 指向 Officer
→ Officer **先** `team_list_pending_control` **再** `team_resolve_control`（allow，ask→裁决 **6.278 s**）→
`team_collect` 拿到 `succeeded`。Leader 零次 `team_resolve_control`、零 `team-control-transferred`。
(4) **rev 4 蓝图**（`docs/trial/trial-team.v5.yaml`，`contentHash=sha256:231bd218…`）：Leader 段落点名
"ask 交 Officer、Leader 不代裁"，Officer persona 重写为"`team_list_pending_control` 就是你自己的读取口"。
(5) **仍未修（R152-B）**：根会话**不在任何工作区登记里**时，「回到 Leader」会打开成功却落回空态
（`dsh.sessions.current` 已是该 root，主视图是 hero、composer 灰）。本轮用公开 RPC
（`session/create {workspaceId, sessionId}`）收养 root 后 GUI 才坐进会话。**原稿在此写的"产品路径（GUI 新建团队）本身带
`workspaceId`"已被 round 153/154 证伪**：两个经 GUI 建团的世界的 `workspace.json` 里 `workspaceIds` 仍是 `[]`，
所以创建路径也没落 `workspaceId`；"打开时顺手收养"撞 D2 冻结纪律，故登记待办而不在打开侧改。
(6) **`.22` 的零安装补测**：全新 `tests/homes/r152-ship` → 装 `.22`（`Done in 34.5s using pnpm v11.7.0`，
锁 tarball `9ceeb50f…` = tag peel）→ preflight `PASS (41 row/service pairs)` → 无 key 启动 `GET /` 401、
`/?token` 303、`/team-remote` MOUNTED、`error/fail` 匹配 0；首启耐久 = `team-root` + rev 3 + Officer。
**该安装没有跑真实回合**（真实回合跑的是 worktree 的 dev-link profile，见 §12 披露）。
证据 = `dev/agent-workflow/evidence/r152-blueprint/`（REPORT + 安装 transcript + 三分 transcript + ledger + VOM/截图）。

round 153（2026-12-05）**不再改产品字节**，只补做一件 round 152 欠着的事：把 `v0.3.0-trial.23` 真正**从 tag 装出来**、
在**装出来的字节**上跑一轮真实模型，并复核 R152-A。
(1) **零安装**：全新 `tests/homes/r153-ship`（目录不存在起步）→ `pnpm dsh plugin --profile web add 'github:…/dsh-agent-team#v0.3.0-trial.23'`
→ `Done in 1m 4.2s using pnpm v11.7.0`，锁 tarball `ec26fec8e293…` = `git rev-parse v0.3.0-trial.23^{commit}`；
受治层用 **tag worktree 的脚本字节**跑 → `TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs)`、`ALPHA6-OPT-IN: present`；
`RUNTIME-DIST-IDENTICAL` / `COMPOSITION-IDENTICAL` / `SKILLS-IDENTICAL`；`GET /` 401、`/?token=x` 401、
`POST /team-remote` 401、`/?token=<right>` 303；boot 里 `error/fail/warn` 匹配 **0**。
首启耐久 = `team-root`（**`revision: "4"`**，`contentHash sha256:8f50e39b…`）+ Leader + Officer——**`.23` 是第一个装上 rev 4 的 tag**
（`.22` 装的是 rev 3）。
(2) **装出字节上的真实一轮**（宿主 `:3194`、`deepseek-flash`、rev 4）：GUI 建团队（面板 `trial-team (rev 4)`、修订 `4`、
`兼容性 ✓ 就绪`、按钮 `创建并发送`）→ Leader `team_list_members`→`team_list_templates`→`team_delegate`→`team_collect`→
`team_list_pending_control` → Worker `bash` 被审批闸拦下（03:19:29.503）→ wake 路由给 Officer → **Officer 自主 `allow`**
（03:19:33.796，**ask→裁决 4.293 s**）→ 成员 `succeeded`，`bash` 输出逐字 `R153-SHIP`（exit 0），`requestToken r153-ship-bash-echo-1`。
(3) **R152-A 拆半**：装出来的 `.23` 上点同一入口 → `clicked:true`、`errors: []`、`[role=alert]` 0、页面文本不含
`ADMISSION`/`ensureRootLive`、console 只有扩展噪声 ⇒ **不再有 typed 报错**（`.22` 上是每次必拒）；但落点是
`trial-workspace` 的**工作区级**页面而不是根会话 ⇒ **"点开就坐进 Leader 会话"仍未达成**，原因就是 R152-B 那条工作区登记缺口
（该世界 `workspace.json` 的 `workspaceIds` 仍是空）。所以本指南**不写** R152-A 已闭。
(4) **顺带一个新的模型侧读数**：那一轮的 Leader 自己写明 `team_list_pending_control` 不投影签名者，无法从工具输出断言
裁决者是 Officer 本人 ⇒ R149-D2 是**模型可见**的缺口。
证据 = `dev/agent-workflow/evidence/r153-ship/`（REPORT + 安装 transcript + 13 行 ledger + 两份 transcript/facts + VOM/截图 + 快腿日志）。

round 159（2026-12-06）产出 `v0.3.0-trial.28`：**团队/审批的报错不再被吞成 "internal error"**（#839），并给 #838 留下可读的诊断。
(1) **根因不在团队逻辑，在远端错误的出口白名单**：`packages/remote/src/handlers/dispatch.ts` 的 `REMOTE_BACKING_ERROR_CODES` 是**精确码**列表，少了 `ACTIVATION_*`（29）、`GOVERNED_*`（8）、`TEAM_PLUGIN_*`（15）三族共 52 个码；不在列表里的错误按 invariant 5 改写成 `internal-error`，code / message / details 全部丢弃。于是「Officer 没被接纳」到 GUI 只剩一句内部错误。
(2) **改动**：补齐 52 个码（三层 details 原样过网）；`ensureReviewOfficer` 的 catch 先无条件打一行 stderr（`[dsh-agent-team] officer admission failed for root '<root>' (template '<officer>'): <code> — <detail>`）再抛；"保留 root ID；可重试"的提示改为限定说法（面板内重试复用同一 ID；关掉面板再试会新铸一个，reporter 连点三次得到三个 root）。
(3) **零安装**：全新世界 `tests/homes/r159-ship`（目录不存在起步）→ 装 `.28` → `Done in 32.8s`；锁 tarball = `git rev-parse v0.3.0-trial.28^{commit}`（`d09d96cba`）；装出 `0.3.0-trial.28`；`ALPHA6-OPT-IN: present`；`GET /` 401、`/?token=<right>` 303、`/team-remote` MOUNTED、boot 里 `error/fail` 匹配 0；`workspace.json` 一行 `trial-workspace`。
(4) **GUI 实测（本机 rc.2 代）**：面板「默认工作区」= `trial-workspace`、蓝图 `trial-team` 显示「兼容性 ✓ 就绪」→ 创建团队 → 耐久域 `team_sessions 2` / `members 4`（Officer `CREATED`）/ 两条 operation 都 `COMMITTED` 且带子会话 id ⇒ **这一版在本机把团队建成了、Officer 被接纳**；刷新后 hero 读「团队」而**没有**「N 运行中」，展开 roster 是「Officer 已创建」+「leader 运行中」（`.27` 的 dock 修复）。
(5) **不声称 / 未修**：reporter 那台 `0.2.2-rc.5` 世界里的真实拒绝原因**本轮没有复现**，`.28` 交出去的是**可见性**（那行 stderr + 透传的 code）而不是根因；#838 另两条（回收 PREPARED op 行与孤儿子会话、写耐久前先探部署能力）未做；#832 仍开。

round 158（2026-12-06）产出 `v0.3.0-trial.27`：dock 徽标不再给 Leader 记账（R158-D1），Worker 能看见自己那次调用是被批准才跑的（R158-D2）。
(1) **徽标**：`deriveTeamDockCounts()` 先认出 Leader 行（`childSessionId === null` 或 leader 模板 id）并跳过——Leader 的 `RUNNING` 是每帧推导值、没有存储状态，以前会把空闲团队永久计成「1 运行中」。
(2) **审批可见**：`admission-port.mjs` 把 durable 裁决事实随执行结果带出，`tools/execute` 瀑布在 body **之后**追加一段 `[team-approval] … allowed by <decider> … ONE-SHOT …`；不经审批的 lane 结果逐字节不变；body 失败时自带的错误保留。
(3) **零安装 + GUI 实测**见 REPORT §0 第 51–52 行；`v0.3.0-trial.27` peel `6bd11edb9`。

round 157（2026-12-05/06）改的是客户端与安装脚本，产出 `v0.3.0-trial.26`：**GUI 建出来的团队不再"不属于任何工作区"**。
(1) **缺陷**（round 156 在 `.25` 上实测）：trial home 起步时 `storages/workspace.json` 不存在，于是 新建团队 里"决定团队落在哪"的
工作区字段被 UI §8 的零行规则整块藏起来——用户在最需要它的世界里看不到它；团队按 profile 的 `defaultWorkspace` 建、**没有登记行**，
刷新页面时客户端无法恢复该会话（工作区未知）→ 空白 hero + 未分组，只有从侧边栏点一下才能回来。
(2) **改动**（三处）：`install-trial-profile.sh` **幂等**登记 trial workspace（realpath 去重 + `randomUUID`、把 id 前置到
`global.workspaceIds`、`initialized: true`，v2 域格式原样保留，并打印 `TRIAL-WORKSPACE-REGISTRY: registered|present <id> <path>`）；
`TeamCreationPanel` 在零工作区时**说明**这个风险（`intent.workspace.emptyHint`）、在未选工作区时显示提示行
（`data-intent-workspace-unset`），而**不**去违反"零行不显示 picker"的 UI 规则；只有一个工作区且没有选中会话时，
新建团队入口与 Team 页的"从这里开始"**预选**它。`client-bundle.js` 在同一次构建里重建（`compared=1971 drift=0`）。
(3) **零安装**：全新 `tests/homes/r157-ship`（目录不存在起步）→ 装 `.26` → `Done in 58.2s using pnpm v11.7.0`；
锁 tarball `5f2bd2e09e791052cfb3ec8a3148d6066696c385` = `git rev-parse v0.3.0-trial.26^{commit}`；装出 `0.3.0-trial.26`；
受治层取自 tag worktree `.artifacts/r157/tag26` 的脚本字节（sha256 与仓库文件相同）；`TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs)`、
`ALPHA6-OPT-IN: present`；`RUNTIME-DIST-IDENTICAL`/`COMPOSITION-IDENTICAL`/`SKILLS-IDENTICAL`；
`GET /` 401、`/?token=x` 401、`GET /team-remote` 401、`POST /team-remote` 401、`/?token=<right>` 303。
(4) **本轮的关键读数**：安装**前** `storages/workspace.json` **不存在**，安装**后**它有一行
`2c339b49-477e-4afe-babb-bf3ef1d3a712 → …/trial-workspace`；面板里「默认工作区」可见且已预选 `trial-workspace`
（选项里同时保留 `(未选择)`）；GUI 建队后该工作区下挂着 root 与子会话**两个** id；**普通刷新**与**重启宿主后再刷新**
都直接回到团队会话与完整转录，侧边栏按 `工作区 → trial-workspace → 会话` 分组（不再是未分组）。
(5) **不声称 / 未修**：N=1 世界、1 个模型、一轮短任务；本修复**之前**建出来的 root 仍没有登记行（后续给显式
「登记该目录为工作区」入口，不做隐式收养）；dock 徽标的「团队 N 运行中」仍把 Leader 的耐久 root 计入（D23 语义，需要显示语义裁决）；
Worker 仍看不见自己那次调用被批准了；R149-D1 未动。

round 155（2026-12-05）不改产品字节，只把 round 154 的一条**发货内容**缺陷补上：`.24` 的 tarball 里 `team-leader-operations` 仍写着"工具面不投影 decider"，而同一版的工具已经在投影——更正提交落在 tag 之后，`.agents/skills` 又确实随包发货，所以那是操作者会照着做的错话，不只是文档滞后。`v0.3.0-trial.25` = `.24` 的字节 + 那份更正文本。
(1) **零安装**：全新 `tests/homes/r155-ship`（目录不存在起步）→ 装 `v0.3.0-trial.25` → `Done in 27s using pnpm v11.7.0`，锁 tarball `f71b36bac…` = `git rev-parse v0.3.0-trial.25^{commit}`；preflight `PASS (41 row/service pairs)`、`ALPHA6-OPT-IN: present`；boot `error|fail|warn` 匹配 **0**。
(2) **发货字节检查**：装出来的 `.agents/skills/team-leader-operations/SKILL.md` 与仓库同文件 `diff -q` 相同（SAME）；启动日志`registered 2 bundled team skill(s) from …/node_modules/dsh-agent-team/.agents/skills`。
(3) **装出字节上的真实一轮**（`:3196`、`deepseek-flash`、rev 4、GUI 建团队，`已完成，用时 50秒`）：Worker 的 `bash`（`echo R155-SHIP`）被审批闸拦下（04:28:35.381）→ wake 路由给 Officer → Officer 自主 `allow`（04:28:38.255，**ask→裁决 2.874 s**）→ 执行完成（04:28:39.817）。Leader 第一次读 pending 得 `recentDecisions: []`，第二次得那条裁决（`decider = inst-028tayl1gp79` / role `member`、`decidedAt`、`decisionSequence: 11`），并在最终回答里逐字引用、还主动核对技能文档"一致——但仅与**更正后**的说法一致"。
(4) **一条勘误**：本指南旧版说"tag 指向的 commit 就是包含本文档的那个提交"——自 round 154 起就不成立（`.24` 与 `.25` 的 tag 都打在版本提交上，文档/证据提交随后落地）。不影响安装与字节同一性（`docs/**` 不随包发货），但那一行确实说错了，已改。
(5) **不声称**：N=1 回合、1 个模型、1 个团队；`packages/**` 与 `.24` 逐字节相同，本 head 只跑快腿 9/10（`census` 具名 skip），全量十腿读数来自同一棵树的 `4d13b93f3`。R152-B / R149-D1 / D3 载荷半边仍开。

round 154（2026-12-05）只动一个工具面缺口，产出 `v0.3.0-trial.24`：把 round 153 里那个 Leader 自己指出来的
R149-D2 补上。
(1) **改动**（只动本仓 `packages/tools`）：Leader 侧 `team_list_pending_control` 的返回多一段 `recentDecisions`——
最近 10 条已裁决记录（`requestId` / `approvalCaseId` / `legOrdinal` / `decision` / `decider`（`kind` / `instanceId` / `role`）/
`decidedAt` / `decisionSequence` / `note`），并显式带 `decisionHistoryLimit: 10` 与 `decisionHistoryTruncated`；
**只给 Leader**，assigned Officer 的返回键一个没加（A6-PR5 的边界原样保留）。
(2) **零安装**：全新 `tests/homes/r154-ship`（目录不存在起步）→ 装 `v0.3.0-trial.24` → `Done in 27.8s using pnpm v11.7.0`，
锁 tarball `665b5053a7dd…` = `git rev-parse v0.3.0-trial.24^{commit}`（两次相同）；preflight `PASS (41 row/service pairs)`、
`ALPHA6-OPT-IN: present`；`RUNTIME-DIST-IDENTICAL`/`COMPOSITION-IDENTICAL`/`SKILLS-IDENTICAL`；`GET /` 401、`/?token=x` 401、
`GET /team-remote` 401、`POST /team-remote` 401、`/?token=<right>` 303；boot 里 `error/fail/warn` 匹配 **0**；
首启耐久 = `team-root`（`revision: "4"`，`sha256 7af1a8d6…`）+ Leader + Officer。
(3) **装出字节上的真实一轮**（宿主 `:3195`、`deepseek-flash`、rev 4、GUI 建团队）：Leader 的**第一次**
`team_list_pending_control` 给 `recentDecisions: []`；Worker 的 `bash`（`echo R154-SHIP`）被审批闸拦下
（04:03:41.355）→ wake 路由给 Officer → Officer 自主 `allow`（04:03:44.808，**ask→裁决 3.453 s**，decider =
`inst-1hetmz91qmu7` / role `member`）→ 区间关闭（04:03:46.740）→ Leader 的**第二次**读取给出那条裁决：
`decider` / `decidedAt` / `legOrdinal` / `approvalCaseId` / `decisionSequence: 11`。Leader 在最终回答里逐字引用这些字段，
并主动指出"技能说工具不投影签名者——但这一版投影了"（**同轮发现技能文本滞后，已在本 tag 之前修正**）。
(4) **负向面**：Officer 自己那次读取的键集合是 `["count","pending","rootSessionId","status","truncated"]`，没有历史字段。
(5) **不声称**：N=1 回合、1 个模型、1 个团队；历史窗口固定 10 条，超出只置 `decisionHistoryTruncated` 不翻页；
裁决行只在**已裁决**之后出现。R152-B 在同一轮再次被量到（GUI 建的团队 `workspaceIds` 仍为空），仍**未修**。
证据 = `dev/agent-workflow/evidence/r154-ship/`（REPORT + 安装 transcript + 13 行 ledger + 三份 transcript/facts + VOM/截图 + 全量/快腿日志）。

> **蓝图版本的一句话答案：新文档写 `schemaVersion: 5`；v3/v4 是仍被接受的 legacy。**
> 唯一权威 = [`docs/BLUEPRINT-VERSIONS.md`](BLUEPRINT-VERSIONS.md)（版本表、运行时后果、示例文件）。
> 本 trial 的受治蓝图因此是 v5，并带**已启用**的 `reviewRouting`（Alpha.6 审批链交给 Officer）。

> **历史范围（新 RC 见页首）。2026-11-29 owner 裁决："最新" = 只算 RC 线。** 受支持的 trial 目标是 `0.2.2-rc.5`（当前
> `latest` dist-tag）加 `0.2.0-rc.2`（本仓构建/测试代）。`0.2.3-alpha.3` 仍然被**测量**（pin、
> provisioning、三宿主矩阵与证据全部保留），但它**不在**声明支持面内：真实 evaluator 现在按声明
> 拒绝它。拒绝是诚实的——产品在 alpha.3 上可能仍能跑，但本仓不再这样声明。

> 语言：正文中文；**命令与路径逐字节精确**。`$` 行是命令，缩进块是预期输出片段。

---

## 1. Trial 身份，以及它与 release 的区别

| 项 | 值 | 如何自查 |
| --- | --- | --- |
| trial tag（当前） | `v0.3.0-trial.50`（annotated，round 219，tag 对象 `4b313cb34`，peel `a262adee0`；**相对 `.49` = #871 三块（RUNNING 单元的活动证据 `lastActivityAt`/`lastActivityKind`/`lastStepFailure`/`stalledForMs` + `team_send_message` 落点回执 + 丢弃队列输入的本地化回执）+ #875（介入面板机器行的可访问名）**；门禁 verdict 见 tag 注记 `pass=10 fail=0 seconds=332.9`、artifacts `compared=1982 drift=0`；**这两条都没有真机浏览器观察过**） | `git rev-parse v0.3.0-trial.50^{commit}` |
| 前一个 trial tag | `v0.3.0-trial.49`（annotated，round 204，tag 对象 `250f0e513`，peel `bb1addc8a`；#853 + #861 两半 + #860 + #862(B)；门禁 `seconds=296.9`、artifacts `compared=1976 drift=0`）；更早的历史标签：`.48`（annotated，round 191，peel `3f7fa25eb`；#845 两半含 `mcp-resources` 三件套 + #846 + #847 Option A；真机 GitHub 远端安装见 `dev/agent-workflow/evidence/r20261207020200-bsk-trial/`）、`.47`（round 191，peel `3cd5473dd`；`.48` 的注记明写它在 #845 的 `mcp-resources` 面上是坏的，只作历史）、`.46`（round 190，peel `86bda6711`）、`.45`（round 189，peel `8dd2901ca`）、`.44`（round 188，peel `74726e368`）、`.28`（round 159，peel `d09d96cba`；#839 的 52 个激活/团队错误码过网 + #838 诊断半边）、`.27`（round 158，peel `6bd11edb9`）、`.26`（round 157，peel `5f2bd2e09`） | `git rev-parse v0.3.0-trial.49^{commit}` |
| tag 指向的 commit | `a262adee0`（`.50` 的版本提交；`git rev-parse v0.3.0-trial.50^{commit}` 给的就是它；它的父提交是 `3e9028afb`，即 census 台账的记账提交）。**它不是包含本文档的最新提交**——报告/指南/证据的提交落在 tag 之后（`docs/**` 不在 `package.json#files` 里，不随包发货；tag 只需要版本行与要发货的 `.agents/skills`）。旧版的这一行曾写"就是包含本文档的那个提交"，对 `.24` 及更早的 tag 已经不成立，见下方勘误 | `git rev-parse v0.3.0-trial.49^{commit}` |
| 包版本 | root `package.json` `version` = `0.3.0-trial.50` | `node -p "require('./package.json').version"` |
| **当时受支持的 DSH 宿主** | **0.2.2-rc.5**（owner 目标宿主 / 本指南的安装 CLI）、**0.2.0-rc.2**（本仓构建/测试代） | §3 的安装检查；`pnpm dsh --version`；真值表见 `dev/agent-workflow/evidence/r130-trial/truth-table.txt` |
| 测量但不支持 | `0.2.3-alpha.3`（round 129 的第三个 pinned 代，`tests/deepseek-harness-alpha`）：pin / provisioning / 三宿主矩阵保留为**测量用基础设施**，真实 evaluator **按声明拒绝**（`REFUSED`，无 exemption） | `dev/agent-workflow/evidence/host-alpha-round129/`；`dev/agent-workflow/evidence/r130-trial/truth-table.txt` |
| 当时的兼容声明 | `engines.dsh` = `0.2.0-rc.2 \|\| 0.2.2-rc.5`，18 个 `@deepseek-ai/dsh*` peer 逐字节同一串 | `node -p "JSON.stringify(require('./package.json').engines)"` |
| 分支 | **`master`（2026-12-08 由 `vnext/a1-cut` 快进提升：即 `.50` 的全部提交 + 其后的文档/门禁轮，产品字节与 `.50` 相同）**；集成分支仍是 `vnext/a1-cut` 接收已门禁工作；PR #822 **仍是 DRAFT** | `git rev-list --left-right --count origin/master...origin/vnext/a1-cut`；`gh pr view 822 --json isDraft,state` |
| 安装方式 | 从 tag 装（git 依赖，无构建期脚本） | §3 |

**trial ≠ release。** 本 tag 是"可以装、可以起、可以回滚"的试用候选：

- 它可以被安装、被试用、被回滚；它**不是** `PRODUCT-PROVEN`，**不是** release candidate，**不**携带任何
  等级 / `V@B` / 发布结论；
- `PRODUCT-PROVEN` 仍由**发布保护规则**决定（冻结的 candidate SHA + version gate 在该 SHA 上
  **Required 且 green** + 可验证的 `version-gate-receipt.json`，定义见
  `dev/agent-workflow/evidence/ute-a1/CANDIDATE-REPORT.md` §1.1 与同目录 `VERSION-GATE.md`）。
  **装了这个 tag、跑通了本指南，不产生任何 `PRODUCT-PROVEN` 结论**；
- 本 trial 的安装 path 已实测（§3），但**没有**重做 candidate / release 的验收电池。不要把本指南的执行结果
  引用成 release 证据。
- 声明面之外**没有**隐藏的"还能跑"的含义：alpha.3 被测量不等于被支持（见 §1 的 2026-11-29 裁决行）。

---

## 2. 前提

| 项 | 要求 | 说明 |
| --- | --- | --- |
| Node | `^22.19.0 \|\| >=24.0.0` | root `engines.node`；本轮实测 `v24.21.0` |
| pnpm | `11.x`（本仓 pin `11.7.0`） | `pnpm --version` |
| OS | **Linux x64** 为本 trial 的已验证目标 | 见下方"沙箱能力" |
| 沙箱能力 | 宿主需要可用的 OS 沙箱后端（本机 = Landlock 启动器 `landlock-run`；无特权 user namespace 下 `bwrap` 不可用） | 缺后端时宿主 **fail closed**，不是你配错 |
| git | 任意近期版本（从 `github:` 安装需要） | `git --version` |
| 浏览器 | 用来打开带 token 的 Web UI | 无头机可只用 curl（§5.3） |
| 端口 | 本指南统一用 **3180**（本仓测试口段 3180–3199），**永不用 3080** | 见 §8 安全声明 |

**沙箱能力不足时会发生什么（明确拒绝，不是静默降级）：**

- 宿主在请求 `workspace-write` 却没有任何可用沙箱后端时报
  `sandbox mode "workspace-write" is requested but no sandbox backend is usable on this host`，进程退出；
- **受治 Member realm**（本 trial 的 §4）依赖受限子进程面；该面不可用时，受治行不会"退化成不受限运行"：
  Member 在挂载结果上被 `MEMBER_CENTRE_UNWIRED` / `REALM_DECLARATION_INVALID` 类拒绝，
  拒绝发生在任何工具执行之前；
- 因此：**macOS / Windows 上本指南的受治 tier 未验证**（安装与 ungoverned 启动未在本轮对照测量）。
  如果宿主报上面的 `no sandbox backend`，停止，不要用"放宽配置"绕过。

**不要在宿主机上改这几样东西：** `~/.dsh`（稳定实例的 home）、端口 `:3080`、已发布的 tag。
本指南所有写入都在你自己的 trial `DSH_HOME` 里。

---

## 3. 安装（一次命令，从 tag 装）

### 3.1 选一个隔离 home，并先确认它真的被用上

```bash
export DSH_HOME="$PWD/.dsh-trial-031"        # 任意你自己的目录，绝不能是 ~/.dsh
mkdir -p "$DSH_HOME"
echo "DSH_HOME=$DSH_HOME"                     # 每次开新 shell 都要重新 export 并回显
```

> **为什么会有人踩坑**：某些工具环境会**预先导出** `DSH_HOME=$HOME/.dsh`。如果它被继承，
> 你下一条 `dsh plugin add` 就会装进稳定实例的 home。**每次**操作前 `echo "$DSH_HOME"` 自检，
> 并确认结果不是 `/home/<you>/.dsh`。

如果你的环境把默认 pnpm store 放在只读文件系统上（沙箱里常见），把 pnpm 的**默认 store 根**
挪到可写位置。**round 142 实测更正**：pnpm 11.7.0 不读 `npm_config_store_dir`（设了它也仍然解析到
`~/.local/share/pnpm/store/v11`），因此下面这条 `pnpm_config_store_dir` 的旧建议在 11.x 上**无效**，
症状是 `[ERR_SQLITE_ERROR] unable to open database file` 紧跟着 `pnpm: unable to open database file`：

```bash
# 有效的写法：改 XDG_DATA_HOME（pnpm 的默认 store = $XDG_DATA_HOME/pnpm/store）
export XDG_DATA_HOME="$PWD/.xdg-trial"
pnpm store path        # 必须回显 $PWD/.xdg-trial/pnpm/store/v11，否则先别装
```

（旧写法保留在这里仅作对照，请勿再照抄：`export pnpm_config_store_dir=…` / `pnpm_config_cache_dir=…`。
若你的 pnpm 版本确实认 `--store-dir`，在 `pnpm dsh plugin add` 之前用 `pnpm config set store-dir <abs>`
写进 profile 的 `pnpm-workspace.yaml` 同样可行，但本 trial 未实测该写法。）

### 3.2 安装

```bash
pnpm dsh plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.50
```

> **披露（`.49` / `.50`）**：这两版与各自的上一版之间没有任何安装路径/依赖形状的改变（改的是运行期行为与文案），但**两轮都没有重跑真机远端安装**——上一次按 GitHub 远端从零装的是 `.48`。把 `.50` 装进一个全新 home 时，请在 §3.3 的三条核对里确认 `pnpm-lock.yaml` 记录的 40-hex commit 等于 `git rev-parse v0.3.0-trial.50^{commit}`。
>
> **披露**：`.48` 的**全新零状态 GitHub 远端安装**已在真机 trial 里跑过（`github:…#v0.3.0-trial.48`，`corepack pnpm@11.7.0`，未用本地镜像，见 `dev/agent-workflow/evidence/r20261207020200-bsk-trial/REPORT.md` 的安装段与 `logs/`）；早先 `.46` 那轮的同类披露（本地裸镜像安装，见本文 round 188–190 一节）是那一轮的事实，既不适用于 `.48`，也不适用于 `.49`。

- **ref 分隔符是 `#`**：`github:user/repo@vX` 在 pnpm 里不成立；
- 这条命令把 tag 的 commit 作为 git 依赖装进 `$DSH_HOME/profiles/web`，**安装期不跑任何构建脚本**
  （本包没有生命周期脚本，也不需要 `allowBuilds` 白名单）；
- 安装成功后 CLI 自动把 `dsh-agent-team` 写进 profile 的 `dsh.profile.bundles`（唯一需要重启 profile 的一步）。

### 3.3 三条核对（缺一不可）

```bash
# 1) profile 依赖 + bundle 登记
node -p "JSON.stringify(require('$DSH_HOME/profiles/web/package.json'),null,2)"

# 2) 组合树里出现 bundle 行（不需要模型、不启动服务）
pnpm dsh --profile web --dump-config | grep -nE "dsh-agent-team/(host|web-transport)|# == dsh-agent-team"

# 3) 兼容检查没有拒绝：安装输出里没有 "is incompatible with dsh" / 没有回滚提示
```

预期（`github:` 安装的形状；`.48` 的 GitHub 远端安装已在真机跑过，`.49`/`.50` 的安装命令与依赖形状与它逐字相同，但**这两轮都没有重跑真机安装**——见 §3.2 披露）：

- `dependencies` 出现 `"dsh-agent-team": "github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.50"`；
- `dsh.profile.bundles` 出现 `"dsh-agent-team"`，排在 `@deepseek-ai/dsh-base` / `@deepseek-ai/dsh-web-app` 之后；
- `--dump-config` 输出里出现 `# == dsh-agent-team`，以及 `name: dsh-agent-team/host` 和
  `name: dsh-agent-team/web-transport` 两行；
- profile 的 `node_modules/@deepseek-ai/` 下**只有** `dsh-web-search-exa`（+ 其传输依赖），
  **没有** `dsh-tools`——`dsh-tools` 一旦进了 profile，所有工具调用都会以
  `Cannot read properties of undefined (reading 'prepare')` 失败（PD-37）。

### 3.4 记录你装到的到底是哪个 commit

```bash
jq -r '.importers["."].dependencies["dsh-agent-team"].version' "$DSH_HOME/profiles/web/pnpm-lock.yaml" 2>/dev/null \
  || grep -A3 'dsh-agent-team' "$DSH_HOME/profiles/web/pnpm-lock.yaml" | head
git rev-parse v0.3.0-trial.50^{commit}
```

git 依赖在 `pnpm-lock.yaml` 里记录为 `github.com/ArmourPiercer1/dsh-agent-team/<40-hex-commit>`；
两者必须是同一个 commit。历史轮次实测的解析值见 §12 的证据文件。

### 3.5 全新 home 的 stock 路径实测（round 142，2026-12-05）

这一节回答"**按文档从零装一遍，到底能不能起来**"，因为它曾经不能（issue #831）。

在 `v0.3.0-trial.13` 上，用**全新** `DSH_HOME`（`tests/homes/r142-fresh`，此前不存在）按 §3.1→§3.2→§4.1
的顺序执行，结果是：

- `pnpm dsh plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.13`
  → `Done in 28.2s`，`+ dsh-agent-team github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.13`；
- `pnpm-lock.yaml` 解析到 `…/tar.gz/85e8939036c8b9cc284e233c4d3980e5cb985c09`（= tag peel，与
  `git rev-parse v0.3.0-trial.13^{commit}` 一致）；
- `install-trial-profile.sh` → `TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs)` +
  `ALPHA6: opted in`；
- `pnpm dsh web --port 3183` → **启动成功**，`/team-remote` MOUNTED，`dsh web: http://127.0.0.1:3183/?token=…`。

**issue #831 未复现**：profile 行是 `bootPhase: create-or-open`，全新 home 上它解析为 `create` 并正常
写出 `team-root`（`storages/team_domain.json` 的 `tables.team_sessions["team-root"]` 为
`{"blueprint":{"blueprintId":"trial-team","revision":"2",…},"rootSessionId":"team-root",…}`），
没有 `SessionPersistenceNotFoundError`。**issue #835 仍然成立且是同一机制**：这行默认会在**用户还没建
团队之前**就写出一条 `team-root` 队伍，所以 UI 一打开就显示"团队 1 运行中"——这不是损坏，而是 stock
安装的默认行为。**本轮没有测**"能否让 stock 安装完全不自动建队"（例如改 `bootPhase` 或 profile 组合），
所以不声称存在或不存这样的开关；该体验缺陷按 #835 单独跟踪，不在本 trial 的修复范围内。

证据 = `dev/agent-workflow/evidence/r142-stock-install/`（install / boot 日志 + durable 摘录 + 安装面
dist 核对），本轮判定只覆盖"**装得上、起得来、装到的字节就是 tag 的字节**"，不覆盖 UI 体验。`v0.3.0-trial.14` 与 `.13` 只差本文档、本轮证据和版本号，产品字节未改，所以本节的结论对 `.14` 同样成立；`v0.3.0-trial.14` 这一版的独立复测（lock 里的 tarball = `ad75e7fae…`、boot 干净、安装后的 dist/蓝图/技能与仓库 tracked 字节相同）落在 `dev/agent-workflow/evidence/r142-stock-install/ship-verification.txt`，原始注释见 PR #822 的 round-142 验证评论；`.15` 与 `.14` 同样只差文档/证据/版本号，故本节结论对 `.15` 成立；`.15` 的独立复测（`tests/homes/r143-ship`，`Done in 25.7s`、lock tarball = `c5a72800c1e8…`、boot 3 行 0 error/warn、安装后 dist/蓝图/技能与仓库 tracked 字节相同）落在 `dev/agent-workflow/evidence/r143-stock-install/ship-verification.txt`。`.16` 是本轮唯一**改了产品字节**的 tag（issue #836 的写者锁判据），安装路径不变，安装后的产品行为以 `docs/trial/TRIAL-REPORT.md` 与 `dev/agent-workflow/evidence/r144-lock/` 为准。

---

## 4. 受治试用配置（Leader + Worker + Officer）

**默认状态（不做本节）**：bundle 行是 **ungoverned** —— 没有 `centreStatePath`，Member 跑宿主的权限模型，
`uteProtected=false`，不产生 UTE admission fact / settlement。安装和启动都正常，但这不是本 trial
想让你试的治理面。

**受治状态（本节）**：一行 profile 覆盖 + 一份 **v5** blueprint，把 Worker/Officer 关进一个 workspace 的
I/O 上限里，并让审批链默认交给 Officer。两个文件都在本仓库里，脚本会把它们放进你的 trial home。

### 4.1 生成受治 profile 层与 blueprint

```bash
# 在你的 checkout 里执行（仓库路径以你 clone 的位置为准）
export DSH_HOME="$PWD/.dsh-trial-031"          # 与 §3 同一个 home
bash docs/trial/install-trial-profile.sh
```

脚本做的事（都可复查，不改仓库、不改已安装的 bundle 副本）：

1. `mkdir -p "$DSH_HOME"/{trial-workspace,blueprints,centre,a5sf-evidence}`；
2. 把 `docs/trial/trial-team.v5.yaml` 里的 `@WORKSPACE@` 换成 **`$DSH_HOME/trial-workspace` 的绝对路径**，
   写成 `$DSH_HOME/blueprints/trial-team.yaml`（= 目录型蓝图源，`blueprintDir` 会扫它）；
3. 写 `$DSH_HOME/profiles/web/cordis.patch.yml`：**整段替换** bundle 的 `dsh-agent-team` 行 config
   （profile 层在 bundle 层之上，last-write-wins，没有字段级 merge），并在该层**最前面**插入一条
   **根作用域** 的 `@deepseek-ai/dsh-terminal` 行：

   ```yaml
   - insert:
       - id: terminal
         name: '@deepseek-ai/dsh-terminal'
   - id: dsh-agent-team
     config: { ... }
   ```

   这条 terminal 行是 **issue #827 的修复本体**（部署要求，不是可选项）：`a5sf-governed-member`
   preset 带着一条 `tool-bash-persistent` 模块，其 `inject` 是 `["tools","terminals"]`；stock base
   只在 `minimal`/`standard` preset 组**内部**（`isolate.terminals`）组合 `terminals`，而 preset 注册表
   要求**祖先作用域**提供该服务才肯绑定。缺这条行时，任何 `team_delegate` 都在 Member 诞生之前死在
   `ACTIVATION_CHILD_SESSION_CREATION_FAILED … tool-bash-persistent: waiting for terminals`。

   然后加上受治键：

   | 键 | 值 | 作用 |
   | --- | --- | --- |
   | `blueprintDir` | `$DSH_HOME/blueprints` | 保存型蓝图目录（`*.yaml` 立即被下一次 catalog 查询看到） |
   | `memberPresetId` | `a5sf-governed-member` | bundle 里已 ship 的受治 Member preset（受限 shell/fs/web 面） |
   | 其他可选 preset | `team-standard` / `team-cordis` | bundle 另 ship 的两个 Team preset：宿主 `standard`/`cordis` 的删减版（删掉 delegation/workflow/plugin-manager/host-inspection 旁路），见 [`TEAM-PRESETS.md`](TEAM-PRESETS.md)。本脚本默认仍选 `a5sf-governed-member` |
   | `a5sfGovernedRealm` | `true` | 中性启用键：行必须显式写它才编译 realm |
   | `centreStatePath` | `$DSH_HOME/centre` | 中心（centre）的耐久事实与 settlement 目录 |
   | `a5sfEvidencePath` | `$DSH_HOME/a5sf-evidence/consult.jsonl` | guard 咨询事实 |
   | `defaultWorkspace` | `$DSH_HOME/trial-workspace` | Team 的默认工作区 |

4. 在把临时层 `mv` 成正式 `cordis.patch.yml` **之前**，跑安装期不变式
   `node scripts/trial-profile-preflight.mjs --profile <tmp-layer> --bundle <installed-bundle> --host-root <checkout>`：
   它从**已安装 bundle 的 preset row 的 `.inject`** 与 `cordis.patch.yml` 的 `insert`/row 里算出"选定
   preset 需要的每个服务"，并要求每个非 base 服务都有**祖先作用域** provider；缺失即
   `exit 1`，报错点名缺的服务与建议插入片段（例：`MISSING_ANCESTOR_PROVIDER service 'terminals' …`）。
   这一层是**安装时**的响亮失败，不把组合错误留到宿主运行期。
5. 打印所有落地路径；**本轮的 stock 安装脚本会写出 Alpha.6 opt-in**，因此紧接着的一行是
   `ALPHA6-OPT-IN: present — Officer review routing is ENABLED in this generated layer.`（含
   `alpha6ReviewRouting = true` 与绝对 `alpha6WakeIntentPath`）。preflight 的人类可读输出是
   `ALPHA6: opted in — wake-intent directory …`，机器行 `DSH-TRIAL-PREFLIGHT {...}` 的
   `alpha6.optedIn` 为 `true`；如果这一行是 `NOT opted in`，说明该层没有 review plane，普通 ask 只会走
   非路由的 `leader-approval`（见 §4.2）。
   模型默认 `deepseek-official / deepseek-flash`（= **DeepSeek-V4.1-Flash** 在官方 provider
   里的 API id；UI 显示的是 display name，直接传 `deepseek-v4.1-flash` 会被 API 拒绝为
   `INVALID_REQUEST: supported API model names are deepseek-flash, deepseek-v4-pro`），可用
   `TRIAL_PROVIDER=... TRIAL_MODEL=... bash docs/trial/install-trial-profile.sh` 覆盖。

### 4.2 blueprint 的内容与文件路径

| 项 | 值 |
| --- | --- |
| 仓库模板 | `docs/trial/trial-team.v5.yaml`（**schemaVersion 5**，推荐版本） |
| 载入后的路径 | `$DSH_HOME/blueprints/trial-team.yaml` |
| 身份 | `blueprintId: trial-team`，`revision: "4"`（**rev 4 = 再改 persona 文本**：Leader 段点名"ask 交 Officer、Leader 不代裁"，Officer 段改成"`team_list_pending_control` 就是你自己的读取口"；schema、lanes、`toolBindings[]`、`reviewRouting` 与 rev 3/rev 2 完全相同） |
| 模板 | `leader` / `worker` / `officer`（Leader + Worker + Officer） |
| 受治上限 | `memberIoCeilings`：`worker` 与 `officer` 各一条，`read`/`write` = `restricted` 到 `@WORKSPACE@`，`network` = `deny`；**IO 家族里没有 ask lane**（revision 2 起；见下"审批 lane 在哪") |
| **工具级执行授权（issue #830 起；revision 2 起 bash 为 ask）** | `toolBindings[]`：① `dsh.subprocess/bash`，**`authorization: ask`**，`execution.implementationOrigin: dsh-native`，**`executionBoundary: confined-subprocess`**（issue #856：这是执行边界**类别**，不是"每条命令一个 fresh 子进程"——`.48` 发货路径上受治 `bash` 是**持久受治理 PTY**，cwd/env/后台状态跨调用保留，**写**上界 = 成员 ceiling；**读**上界 = 宿主 OS sandbox（受限模式下对 `/` 全量授予读、只限制写，见 issue #864）；逐绑定收窄会被 `REALM_DECLARATION_INVALID` 拒绝）——**唯一的审批 lane**；② `dsh.fs/write`，`authorization: allow`，`executionBoundary: trusted-host`，`read`/`write` = `restricted` 到 `@WORKSPACE@`，`network` = `deny`（文件写入**不需要**审批）。这两条是**授权原件**：没有 `toolBindings[]` 的受治蓝图，进程类调用一律 `ADMISSION_EXECUTION_UNAUTHORIZED` |
| Alpha.6 审批链 | `reviewRouting`：`enabled: true`，`officerTemplateId: officer`，`ordinaryToolApprovals.default: officer`，`whenOfficerUnavailable: hold` |

> **Alpha.6 审批链在本 tag 的 stock 安装里是开启的（issue #830 / #825 起；revision 2 起审批 lane = bash）**：
> `install-trial-profile.sh` 会在 profile 层写出 `alpha6ReviewRouting: true` 与**绝对**
> `alpha6WakeIntentPath`，并打印
> `ALPHA6-OPT-IN: present — Officer review routing is ENABLED in this generated layer.`；preflight 的
> `alpha6.optedIn` 为 `true`。**一个 opt-in 行 + 一条真实 ask lane**才是审批链的两个条件：revision 2
> 的 ask lane 是 `dsh.subprocess/bash` 的 **`authorization: ask`**（工具级授权，不是 `io.ask` lane）。
> 在这两个条件都成立时，一次受治 shell 调用会：产生真实 Alpha.6 case leg（`tables.ledger` 的
> `control-request-recorded`，带 `approvalCaseId`）→ 写 durable `team-review-wake-routed` /
> `team-review-wake-delivered` 并投递 `[team-review-wake wakeId=…]` 到 Officer 的真实子会话 →
> Officer 用 `team_resolve_control` 决议 → **allow** 时该命令执行一次（受限子进程，输出回到 Member），
> **deny** 时以 typed 拒绝、零执行。
>
> **为什么 ask 从 `write.ask` 搬到了 bash（revision 2 的唯一语义变更）**：revision 1 把 ask 放在
> Worker 的 `write.ask` 定位符里，而 OS profile 编译器**合法地**拒绝这种形态
> （`SUBPROCESS_PROFILE_REFUSED` / `PATH_LANE_UNSUPPORTED`：ask 是**决定**，不是 OS 授权，编译出的
> profile 永不把 ask 升格成 allow）。拒绝本身是对的，但它的作用域是该 Member 的**每一次受限 spawn**，
> 于是同一个 Member 的 `grep`/`glob`/构建全部死在一句被掩盖的 "ripgrep launch failed" 上，而它的文件
> 写入却仍然可用——一个自相矛盾的半可用状态。revision 2 保留**同一条审批要求**，把它放到 admission
> 层真正读取的位置（进程绑定的 `authorization`）：现在每条 shell 调用都是真 case、文件 lane 没有 ask、
> 受限 profile 也能编译（实测见 `dev/agent-workflow/evidence/r141-trial-stdin-default-path/`）。
>
> **这个形状的一个直接后果**：`toolBindings[]` 在 v4/v5 语法里是 **Team 级**（没有 per-template 关联），
> 所以 bash 的 ask 对**每个** Member 都成立。revision 2 把"Officer 不调用 shell"当成**约定**写在 persona
> 里，但运行时并不强制：实测过 Officer 自己 `bash` → 生成一**条新的** Leader leg ask → 它被自己等的那类
> 审批反锁（round 148：连抛 4 个 ask；round 149 的对照世界：先 `team_list_pending_control`、再 `bash`、
> 被拒后再 `bash`，而它要裁决的那条 leg 始终 `pending`）。**revision 3 因此把这件事写死在两个 persona 里**：
> Officer 明说"No shell / no file tools，判不了就 handoff"；Leader 明说"普通 ask 归 Officer，看到
> `reviewAuthority: "leader"` 不要抢"。这仍然只是文本约束（运行时不拦 Officer 的 shell），但它是这个
> 形状下唯一不需要改 core 的表达方式。`memberIoCeilings` 同理是 Member 的 I/O 上界，**不是**执行授权：
> 进程类调用只有在 `toolBindings[]` 同时声明 authorization 与 executionBoundary 时才被 admit
> （缺失 = 不是许可，`ADMISSION_EXECUTION_UNAUTHORIZED`）。
>
> **扩容（grant/revoke）走的是提案 + 重投递，不是"待审批就被拒"**：本蓝图
> `permissionMutationEnvelope.rules: []`，因此**收紧立即生效**、**扩容永不自动生效**。Leader 的
> `team_grant_permission` 若超出自己权威，会返回
> `{"status":"permission-mutated","changed":false,"reason":"mutation-proposal-pending"}`（附
> `approvalCaseId`；**什么都没写**）；等该 case 的 assigned reviewer 记下 `allow` 之后，
> **用同一个 request token 重投递同一 mutation** 才会真正提交。即便 allow 了，扩容也**不能**把 lane
> 的天花板撑大——它只能让"自授不被允许、但被 reviewer 批准"的那部分规则生效；真正越界的读仍由编译
> 出的 lane 拒绝（`LANE_DENY … outside the binding's fs.read lane`）。
>
> **stock 安装对 Officer 的确切保证（issue #825 起）**：用本 trial 蓝图创建 Team 时，蓝图声明的
> `officer` 模板会在**创建时**被真正实例化——`tables.member_instances` 多一条 non-leader、
> `officer` 模板的行，带真实 `session-team-child-*` 子会话；团队视图 / `team.getProjection` 里
> 能看到这个**真实 instance id**（不是合成 id）。它不再需要 Leader 先手动 `team_create_member`。
> 若你**没有**写 opt-in 行（例如手工拼层、或把 `alpha6ReviewRouting` 去掉），实例仍在，但没有
> review plane：普通 ask 不产生 Alpha.6 case，走可见、可决议的 `leader-approval`，boot 会在 durable
> compatibility `outcomes.bootWarnings` 里写一条 `REVIEW_ROUTING_INACTIVE`
> （`reason: host-opt-in-absent`），把"这里没有 review plane"与"Officer 拒绝了"区分开。
>
> **创建时无法安置 Officer = 创建失败，而不是悄悄少一个审批者**：如果运行期无法 admit 蓝图声明的
> Officer（配额放不下、admission 失败等），创建会以 typed code **响亮失败**：
> `TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE`（durable 写入之前的结构性拒绝，带
> `reason: officer-quota-*` / `officer-template-*`）或
> `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED`（admission 期失败，fresh create 回滚，不留 orphan
> 行）。绝不会出现一个"行上启用、实际没有审批者"的 Team。
>
> **hold 永远是 NOTICE**：一旦发生路由 hold（officer 未 admitted、ambiguous、可用性未确认、
> 配置无效、Leader 不可用），运行时会写一条 durable `review-held` 事实（`tables.ledger`，含
> typed hold code + contributed case id/leg）、给 Leader 一条 `[team-review-hold …]` 通知，**不会**
> 自动同意 / 拒绝 / 发放授权。`whenOfficerUnavailable` 只对"存在但暂时不可用"的 Officer 生效；
> 对"从未 admitted"的 Officer，hold 是**无条件**的（见 `team-leader-operations` skill §6）。
>
> **一个 Team 只允许一个活着的 Officer，第二次创建在激活前就被拒绝（round 141 修复）**：路由法则要求
> **恰好一个** live Officer（`CREATED | RUNNING | SETTLED`；零个或多个都是拒绝，holdCode
> `officer-ambiguous`）——这是对的，靠"哪一行排在前"挑审批者等于伪造权威。但只有这条拒绝时，一个被
> 显式 `team_create_member` 造出来的**第二个** Officer 会把 Team 永久毒化：它出生是 `CREATED`，而冻结的
> §29 状态机**没有** `CREATED -> ARCHIVED` 边，于是这个重复行既无法归档、又让所有审批路由永远 hold。
> 现在的行为：`team_create_member` 在**任何激活之前**以 typed
> `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE` 拒绝（零耐久写入，details 带 incumbent instance id 与
> liveCount），并明确告诉你正确流程是**先归档现任 Officer、再创建接任者**。
>
> **换 Officer 的两步流程（实测）**：`team_archive_member`（现任 Officer 此时应是 `SETTLED`；若是
> `RUNNING` 会先 quiesce→SETTLE）→ `team_create_member`（officer 模板）。新 Officer 会被立刻 admit，
> 后续 case 的 wake intent 里 `reviewerInstanceId` 就是新的 instance id。
> **注意**：纯 review 的 Officer 过去永远停在 `CREATED`（没有工作链提交），导致"归档 → 重建"在第一步
> 就 `LIFECYCLE_ILLEGAL_STATE`；round 141 修了 review-wake 回合的 reviewer-activity 提交
> （每轮 `ADMIT_WORK` / `SETTLE`），现在它会正常走到 `SETTLED`/`ARCHIVED`。
>
> **Alpha.6 没有 Leader push**：case 存在与决议结果靠 Leader 自己 `team_list_pending_control` 看
> （pending 时能看到 `requestId`），以及 `tables.ledger` 的 case/decision 行；不要等一条推送。
> **本 tag 仍不宣称的东西**：#829（`builtinToolDeny` 的鸡生蛋问题）与 #831/#824 仍未修；本节只宣称
> "本 trial 的 write ask lane + 本 trial 蓝图的 `toolBindings[]` 上，Alpha.6 的 allow 与 deny 两条臂
> 都被 live 实测过"（§11）。

为什么是 **v5**：v5 ⊃ v4 ⊃ v3（超集语法，一份文档只声明一个版本，唯一权威 =
[`docs/BLUEPRINT-VERSIONS.md`](BLUEPRINT-VERSIONS.md)）。受治 realm 从**绑定蓝图**的
`memberIoCeilings` 编译每个 Member 的上限（v5 继承该 v4 字段族）；v3 文档在受治行里被
**typed 拒绝**（`REALM_DECLARATION_INVALID`），绝不会被赠予一个默认上限。而 **Alpha.6 审批链只在
v5 + 已启用 `reviewRouting` 上成立**：v4 文档无法表达该字段，运行时对 opt-in 行报
`ADMISSION_ALPHA6_ROUTING_REQUIRED`——这正是 round 131 把 trial 蓝图从 v4 迁到 v5 的原因。
为什么 `requirements: []`：本 trial 的 Member preset id 是 `a5sf-governed-member`，客户端静态 roster
不保证把它映射成 `standard` 人格类；空需求列表 = 不主张人格类，避免一个与本 trial 无关的
`PERSONA_INCOMPATIBLE` 把创建流程卡死。

> **issue #827 已在本 tag 修复（安装组合，不是 Member 语义）**：`install-trial-profile.sh` 现在把
> `@deepseek-ai/dsh-terminal` 组合到**根作用域**，所以 `a5sf-governed-member` 的
> `tool-bash-persistent`（`inject: ["tools","terminals"]`）在 preset 绑定时拿得到祖先 `terminals`；
> 安装期 preflight 会先验证这条不变式，缺服务时**安装即失败并点名服务**，不再等到运行期以
> `ACTIVATION_CHILD_SESSION_CREATION_FAILED … waiting for terminals` 出现。
>
> **"创建出一个 Member"在本 tag 上的确切含义（round 134 实测，22/22 检查）**：一个普通会话 →
> `handoff.prepare` / `handoff.create`（绑定本 trial 蓝图并起真 Leader）→ 真 Leader 回合里的
> `team_create_member`（worker 模板）→ `tables.member_instances` 出现一条非 leader 行、
> 子会话 `session-team-child-*` 真的落盘、`team_delegate`（sync）能派活。**同一次实测里**，被派的
> Worker 在自己的 workspace 里执行了一次真实 **fs `write`**（工具结果非错误，文件落盘内容 = sentinel）。
> 这条主路径是 GUI "从此处开始团队" 的同一条路径。
>
> **issue #830 已在本 tag 修复（授权原件，不是 lane 放宽）**：trial 蓝图现在 author 了两条
> `toolBindings[]`（见 §4.2 表）：`dsh.subprocess/bash`（`confined-subprocess`）与
> `dsh.fs/write`（`trusted-host`，write ask 到 `@WORKSPACE@/approvals`）。受治 Member 的进程类调用
> 因此**不再**先被 `ADMISSION_EXECUTION_UNAUTHORIZED` 拒掉：round 138 的 live run 里，被派 Worker 在
> `$DSH_HOME/trial-workspace` 里跑了一条真实 confined shell 命令（`mkdir -p approvals && printf … >
> r138-sentinel.txt && cat r138-sentinel.txt`），工具结果非错误、输出带回 sentinel、文件在磁盘上被读回。
> 越界命令仍按 lane 拒绝、零进程。见 §8 第 5/7 条与 §11。
>
> **Officer 在创建时自动出现（issue #825 已修）**：governed create 现在会创建 `inst-leader` **以及**
> 蓝图声明的 `officer` 实例（真实子会话 + projection 可见的真实 instance id）。**本 tag 的 stock 安装
> 同时开启了 review plane**（§4.2），因此 Officer 的审批职责在"本 trial 蓝图 + 本安装层"上是可用的：
> round 138 的 live run 产生了真实 case leg、真实 `[team-review-wake]`、以及 Officer 的真实 allow 与
> deny 决议。仍不宣称：#829 的 `builtinToolDeny` 面未修，且不要把这套结论搬到别的蓝图/别的安装层上。

> **issue #828 已在本 tag 修复（admission 坐标空间，不是 lane 放宽）**：受治 Member 的**相对** fs 定位符
> 过去一律 `LANE_DENY`（`grep {"pattern":"X","path":"."}` 报 `fs.read "." is outside the binding's
> fs.read lane`），原因是 admission 拿**相对字符串**去比 **绝对** lane 规则，而工具本体是按 Member
> workspace 根解析的——判定与执行在两个坐标空间。现在相对定位符先按 `binding.workspaceRoot` 用
> `path.resolve` 解析再判 lane（`..` 逃逸仍落在 lane 外、仍是 `LANE_DENY`；绝对路径行为逐字节不变；
> 没有 `workspaceRoot` 的相对调用仍按原样拒绝，**没有** `process.cwd()` 回退）。同一个解析值既用于判定
> 也用于记录，二者按构造一致。provider 守卫面同样接受该 base，不再依赖宿主 cwd。
>
> **round 135 实测（30/30 检查，隔离 home + 3185 端口）**：受治 Worker 的 `grep {"path":"."}` 返回真实
> 匹配（`Found 1 match … ./probe/r135-needle-*.txt`），相对 `read` 返回文件内容；`../../outside` 与
> lane 外绝对路径**都**仍报同族 `LANE_DENY`。证据 `dev/agent-workflow/evidence/r135-issue828/`。
> **未测**：符号链接形式的 workspace 根（本修复是词法解析；symlink 臂未在 live 宿主上测量）。

> 改工作区：直接改 `$DSH_HOME/blueprints/trial-team.yaml` 里的两条绝对路径，然后重启宿主
> （目录索引是每次查询重扫的，但**已创建**的 Team 绑定的是创建时冻结的那一版，改文件不会改已有 Team）。
> 改完请重新跑一次 §4.1 的第 3 步之前先确认 `sed` 用的是新路径，或直接 `sed -i` 改文件。

### 4.3 怎么"载入"这份 blueprint

两种等价方式，都在**重启宿主之后**：

1. **Web UI**：New Team 面板 → 蓝图列表里应有 `trial-team`（v5）→ 选中 → 创建。
   列表为空时点"刷新蓝图目录"（目录索引无 watcher）。
2. **RPC 自查**（无头机/脚本，本轮实测）：

```bash
TOKEN=$(pnpm dsh web --port 3180 --host 127.0.0.1 --no-open >/tmp/trial-web.log 2>&1 & echo $!)  # 见 §5，实际用 §5.1
# 拿到带 token 的 URL 后，先换 cookie，再查目录：
curl -s -c /tmp/trial-jar -o /dev/null "http://127.0.0.1:3180/?token=$TOKEN"
curl -s -b /tmp/trial-jar -X POST http://127.0.0.1:3180/team-remote/catalog.list \
  -H 'content-type: application/json' \
  -d '{"type":"client-request","rpcId":"1","method":"catalog.list","payload":{"version":4,"params":{}}}'
```

预期 `blueprints` 里同时有 `my-team-bp-1`（bundle 的 v3 内联锚点）和 `trial-team`
（`schemaVersion: 5`、`migrationState: "current"`）。

### 4.4 怎么确认一个 Member 是 `uteProtected=true`

`uteProtected` 的判定在代码里是**两件事同时成立**：行的 `centreStatePath` 已配置（`governed`），
**且**该 Member 的受限 realm 真的挂载成功（`member.mountedRealm`）——见
`packages/runtime/src/plugin/vnext/centre-config.ts` 的 `memberAdmissionGate`。
它的**唯一权威值**是进程内的 `admissionModeOf(sessionId)`（未暴露到 Web UI / RPC），所以 owner 侧用
下面三条**可观察**证据交叉确认：

```bash
# 1) 受治键在位（profile 层）
grep -nE "centreStatePath|a5sfGovernedRealm|memberPresetId" "$DSH_HOME/profiles/web/cordis.patch.yml"

# 2) 该 Member 没有被打上 "ungoverned" 标签（这行只会在 uteProtected=false 时打印）
grep -n 'UTE-GOVERNANCE ungoverned: member' /tmp/trial-web.log   # 期望：无输出

# 3) 该 Member 真的产生了中心事实/结算（ungoverned Member 一条都不产生）
ls -l "$DSH_HOME"/centre/**/*.facts.jsonl 2>/dev/null
ls -l "$DSH_HOME"/centre/settlement/host-surface/*/*.settlement.json 2>/dev/null
```

判定：**1 成立 + 2 无输出 + 3 至少有一条属于该 Member 的事实或 settlement** = 该 Member 走在受治路径上
（`uteProtected=true`）。反过来，只要日志里出现
`UTE-GOVERNANCE ungoverned: member "<instanceId>" ... uteProtected=false`，该 Member 就是**不受治**，
无论行上写了什么——这就 "受治标签在、机制不在" 的观测面，不要用标签代替第 3 条。
（`admissionModeOf` 的直接调用需要宿主内进程；本 trial 不提供把它暴露到 UI 的 Remote。）

---

## 5. 启动 / 停止（隔离 home、非 3080 端口）

### 5.1 启动

```bash
export DSH_HOME="$PWD/.dsh-trial-031"             # 每次都确认
pnpm dsh web --port 3180 --host 127.0.0.1 --no-open 2>&1 | tee /tmp/trial-web.log
```

起来后会打印一行（token 就是你的浏览器凭证）：

```
dsh web: http://127.0.0.1:3180/?token=<token>
```

同时应看到本 bundle 自己的两行（本轮实测）：

```
[dsh-agent-team] registered 2 bundled team skill(s) from .../node_modules/dsh-agent-team/.agents/skills (...)
[dsh-agent-team] remote mount: MOUNTED channel=/team-remote (...)
```

无 token 的裸 `GET /` 返回 **401** 是**预期行为**，不是启动失败。

### 5.2 停止

在同一个终端 `Ctrl-C`，或对进程发 `SIGTERM`：

```bash
kill -TERM <pid>       # 本轮实测：进程退出码 0，进程消失，无残留子进程树
```

**重启语义**：同一 `DSH_HOME` 重启 = `bootPhase: create-or-open`，adopt 已有的 `team_domain`，
**不重放**已完成的回合（重启后不会重复投递既有的 Control 决议或 settlement；重复写同一 settlement 是
`DUPLICATE_SETTLEMENT` no-op，不是第二条事实）。

**多 Team 根的重启语义（issue #826 起）**：profile 行只有一个 anchor root，其余每个 Team 都有自己的
耐久 `team-root` binding + TeamSession 行。重启时 anchor 先起，随后 boot **逐个**（按 TeamSession
`createdAt`、再按 session id 的确定顺序，最多 8 个）把其余耐久 Team 根**在进程内**复活
（`ensureLiveAgent` —— 与"在 Team 模式打开"同一条端口），因此它们重启后仍带着 Leader 工具面。
**复活不了**（glue 拒绝 / 版本或治理门拒绝 / 无 TeamSession 行 / generation 不一致 / 超过 cap）的根
**不会被静默降级成普通 Agent**：它以 typed **COLD**（`TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE`
+ 具体原因）出现在 `team.listRoots` 与 Team 面板里，并且"在普通模式打开"会被**拒绝**（不会静默把
Leader 工具面摘掉）。复活的顺序与 cap 是刻意的：单次 boot 不因某个根坏掉而失败，其余根照常可用。

### 5.3 无头机的最小确认

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3180/     # 401 = 门在
```

---

## 6. 真实模型凭据：放哪里、怎么换

**不要**把 key 写进仓库（`.gitignore` 已忽略 `.env` / `.env.*`；trial 期间也不要新增任何被跟踪的凭据文件）。

```bash
# 在仓库根下建一个被 git 忽略的 .env（权限收紧）
umask 077
cat > .env <<'ENV'
DEEPSEEK_API_KEY=<your-real-key>
EXA_API_KEY=<optional-web-search-key>
ENV

# 启动宿主前载入（同一个 shell 会话）
set -a; . ./.env; set +a
```

- 模型：`staticModel.provider/model` 由 §4.1 的脚本写进 profile 层（默认
  `deepseek-official / deepseek-v4-flash`）；宿主按 provider 的 **credential-ref** 解析 key，
  默认环境名就是 `DEEPSEEK_API_KEY`（`packages/llm/llm-deepseek-api-key` 的 `apiKeyEnv` 默认值）。
- Web 搜索（可选）：bundle 的 `a5sf-web-transport` 行从 `A5SF_WEB_SEARCH_API_KEY` 或 `EXA_API_KEY` 读 key
  （`A5SF_WEB_SEARCH_BASE_URL` 可指向内网网关）。
- **轮换 / 删除**：改 `.env` → 重启宿主（key 是按请求解析的，但已在内存的旧值不会自己变）；
  删凭据 = 覆盖/删除 `.env` 后重启，并确认 `git status --porcelain` 里没有 `.env`。
- 宿主自己的凭据文件是 `$DSH_HOME/.credentials.yaml`（browser-session 等）；它也是 trial 本地文件，
  不要提交、不要拷进 stable home。
- 检查没有泄漏：`git status --porcelain | grep -i env` 应为空；`git check-ignore -v .env` 应命中。

---

## 7. 耐久产物在哪、怎么看

所有路径都在**本次 trial 的 `$DSH_HOME` 下**（下面的 `/trial/...` 指你的 home）。

| 你想看什么 | 路径 | 读取方式 |
| --- | --- | --- |
| Team/Member 耐久行（TeamSession、MemberInstance、lifecycle、ledger、blueprint registry、permission overlays） | `$DSH_HOME/storages/team_domain.json` | `jq '.tables \| keys'`；`jq '.tables.member_instances'` |
| Leader 会话 transcript | `$DSH_HOME/sessions/*/team-root/session.v4.jsonl.zstd` | zstd 压缩的 JSONL：`node -e "process.stdout.write(require('node:zlib').zstdDecompressSync(require('node:fs').readFileSync(process.argv[1])))" <file> \| jq -c .` |
| 成员 transcript | `$DSH_HOME/sessions/*/<member-session-id>/session.v4.jsonl.zstd` | 同上 |
| **Control 请求 / 决议 / 执行事实** | `$DSH_HOME/storages/team_domain.json` 的 `tables.ledger`（`control-request-recorded` / `control-decision` / `invocation-authority` / 执行事实） | `jq '.tables.ledger'`；单行 JSON 值可用 `jq -r '...\|fromjson'` 展开 |
| **admission 事实 / execution 事实**（受治 Member） | `$DSH_HOME/centre/<capability>.host-surface.facts.jsonl` | `jq -c . <file> \| tail` |
| **settlements** | `$DSH_HOME/centre/settlement/host-surface/<capability>/<executionId>.settlement.json` | `jq '{outcome,dispatch,stops}' <file>` |
| guard 咨询（受治面） | `$DSH_HOME/a5sf-evidence/consult.jsonl` | `jq -c . <file> \| tail` |
| 宿主 stdout（含 `UTE-GOVERNANCE` 观测、挂载行） | 你自己 `tee` 的文件（本指南 = `/tmp/trial-web.log`） | `grep -n "dsh-agent-team\|UTE-GOVERNANCE" /tmp/trial-web.log` |
| 安装期 pnpm 日志 | `$DSH_HOME/profiles/web/.plugin-manager/logs/operation-*/pnpm.log` | `ls -lt` + `tail` |
| 组合后的 profile 树（不必启动） | `pnpm dsh --profile web --dump-config` 的输出 | `grep -n "dsh-agent-team" -A30` |

**注意"有没有"本身就是结论**：一个 `ungoverned` Member **不会**产生 `centre/**` 下的任何事实或
settlement。所以"§7 的 centre 目录为空"与"§4.4 第 2 条无输出"合起来不能证明受治；必须看到第 3 条的事实。

### 7.1 「本轮改动」卡片怎么读 —— issue #865（宿主行为，不是本插件的行为）

会话头上那张「本轮改动」卡是**宿主** `packages/deliverables/workspace-changes` 出的，它的语义是
**"这一回合的时间窗口内，整棵 git 工作树的差异"**，不是"这个回合里的成员改了什么"。observed：

- 工作树根 = `git rev-parse --show-toplevel`（宿主源 `…/deliverables/workspace-changes/src/git.ts:130`）；
- 快照 = `git add --all` 整棵树（**包含未跟踪、排除 ignored**）后 `write-tree`（同文件 `:154-168`）；
- 每个顶层回合在开始时记一份 baseline（`recorder.ts:139-140`），回合结束时再快照一次并 `diffTrees`（`recorder.ts:310-313`）；
- 宿主**没有**给这张卡的 scope / 关闭开关，归因也只会做加法 ⇒ 任何在窗口内写进该仓库的非 ignored 文件
  （另一个进程写的证据、截图、VOM dump、日志）都会出现在卡里。

**所以**：不要把卡里的行读成"某个成员改了它"。mitigation（照做即可避开误读）：
① 让会话 workspace 落在**不在 git 仓库里**的目录（或一个专门给本 trial 的干净仓库）；
② 一个回合在飞的时候，不要往那个仓库写非 ignored 文件（我们的 evidence 采集就会触发这张卡）；
③ 真要归因时，看 Member transcript 里的工具调用与 `centre/**` 的 execution 事实，而不是这张卡。

宿主侧要真正修（每回合只报该回合成因 / 可配 scope）是上游补丁 ⇒ `CORE_SEAM_BLOCKER`，已作为 issue #865 记录；
本 trial 只做这条披露。

---

## 8. Owner 手动清单（每项都写清"看哪里才能确认"）

前置：§3 装好、§4 生成受治层、§5 起在 3180、浏览器打开带 token 的 URL。

| # | 操作 | 在哪里确认 |
| --- | --- | --- |
| 1 | **UI 团队创建 / 蓝图 / persona** | New Team 面板列出 `trial-team`（v5）；创建后 `catalog.get` / 团队视图显示绑定 revision；`team_domain.json` 的 `tables.team_sessions` 出现一条 `boundBlueprint` |
| 2 | **Worker + Officer 模板** | 团队视图 members 区段**只有已实例化的成员**。issue #825 起，用本 trial 蓝图创建 Team 会**自动**实例化蓝图声明的 `officer`：`tables.member_instances` 在创建后即含 `inst-leader` + 一条 `officer` 模板的 non-leader 行（真实 `session-team-child-*` 子会话），`team.getProjection` 里能看到该**真实 instance id**。再 `team_create_member`（worker 模板）→ 多一条 worker 行（创建 Worker 的通路 round 134 已实测通过：真 Leader 回合 + worker 模板 → 非 leader 行 + 子会话落盘）；`tables.member_instances` 的行数 = 实际创建的实例数（不是模板数）。Officer 行存在**不**等于 Officer 审批可用（§4.2） |
| 3 | **委派 / 消息 / 收集** | Leader transcript 里 `team_delegate` 的 admission receipt（`workStatus:"admitted"`）→ 之后 `team_collect` 拿到终态；`tables.ledger` 有对应的 admission/execution 事实；成员 transcript 有该轮 |
| 4 | **FS allow / deny** | 让 Worker 在 `$DSH_HOME/trial-workspace` 内写/读文件 = 成功（round 141 实测：Worker 的 `write` 结果非错误、文件落盘）；读 `$DSH_HOME` 外（如 `/etc/hostname`）= 成员 transcript 里 typed `LANE_DENY`（`fs.read "/etc/hostname" is outside the binding's fs.read lane (policy generation …)`）或 `ADMISSION_OVERLAY_DENY`，零执行。**revision 2 起文件写入不需要审批**（IO 家族 ask 为空）；审批只在 bash（第 5 条）。注意宿主 fs 工具自身的 `FS_NOT_OBSERVED` 规则：覆盖一个**已存在**的文件要先 `read`，否则 `write` 会被拒（与 Team 治理无关） |
| 5 | **Ask → Officer → Grant/Deny → execute（revision 2 起 ask lane = bash；round 141 实测）** | 本 trial 的 ask lane 是 **bash 的工具级授权**：`dsh.subprocess/bash` 的 `authorization: ask`。让 Leader 派给 Worker 一条 shell 命令（例如 `echo alpha6-lifecycle-a`），然后看：① `tables.ledger` 出现 `control-request-recorded`，带真实 `approvalCaseId` + `requestId`（一条 leg）；② 同一 request 有 `team-review-wake-routed` + `team-review-wake-delivered`，wake intent 文件 `centre/wake-intents/wake-*.json` 里 `reviewerInstanceId` = 当前 Officer 的真实 instance id；③ Officer 子会话 transcript 里有 `[team-review-wake wakeId=…]` 输入；④ Leader 在 pending 期间 `team_list_pending_control` 能看到该 `requestId`（Alpha.6 **没有**推送）；⑤ Officer `team_resolve_control` 后 `tables.ledger` 有 `control-decision-recorded` 决议行：allow ⇒ 命令在受限子进程里执行一次、输出回到 Member；deny ⇒ typed 拒绝、零执行。**第一个决定是权威的**：同一 leg 再试一次得到 `CONTROL_REQUEST_DECIDED`；case 超出 Officer 的角色时用 `handoff`/`escalate` 交给 Leader（handoff 是**原地转移**：同一个 `requestId`、同一个 `legOrdinal`）。**注意**：Worker 被 inline 阻塞时看不到自己在等审批（它只是还没返回），这是 inline coupling 的固有形态；**不要**把路由 hold 的 `review-held` + `[team-review-hold …]` 读成一次决议 |
| 6 | **deny + Stop** | 拒绝的请求：settlement `REFUSED` + `dispatch:"not-started"`（零执行）；Stop：`stops[]` 有 `pre-dispatch`/`in-flight` 且终态 `CANCELLED`，**不是** `COMPLETED` |
| 7 | **persistent bash + out-of-lane 拒绝** | 默认（ungoverned）preset 的 `bash` 是宿主持久 shell（cwd/env 跨调用保留）；**受治 preset 的 `bash` 在 `.48` 发货路径上同样是持久受治理 PTY（cwd/env/后台状态跨调用保留），其**写**上界 = 成员 ceiling、**读**上界 = 宿主 OS sandbox（对 `/` 全量授予读，见 issue #864）**——`confined-subprocess` 描述的是执行边界类别，**不**保证每命令 fresh 子进程（issue #856；此前本文写成"每条命令一个 fresh confined child"是错的）。**issue #830 起，本 trial 蓝图 author 了 `dsh.subprocess/bash` 的 `toolBindings[]`（`executionBoundary: confined-subprocess`）；revision 2 起它的 `authorization` 是 `ask`**，所以受治 Member 的 `bash` 在**一次 allow 之后**真的能跑一条受限命令：round 141 live run 里 Worker 的 `echo alpha6-lifecycle-a` / `echo alpha6-revive` 都返回了真实输出与 `exit code 0`（`[Command finished with exit code 0]`）。越界命令/越界路径仍 = typed 拒绝、零进程（`centre/**` 里该 call 无 execution 事实）。同一条 `toolBindings[]` 也是 `ADMISSION_EXECUTION_UNAUTHORIZED` 消失的唯一原因（没有 authorization + executionBoundary 就仍然会被拒） |
| 8 | **archive / restore** | `team_archive_member` 后 `tables.member_instances` 该行 `ARCHIVED`；对它的下一次调用 = `ADMISSION_MEMBER_CLOSED` + `REFUSED`/`not-started` settlement；`team_restore_member`（如蓝图/工具面允许）后可再委派 |
| 9 | **重启不重放** | 停（§5.2）再起（§5.1）：`tables.ledger` 行数不增（同一 settlement 再写是 `DUPLICATE_SETTLEMENT` no-op），transcript 不重复回合，TeamSession 仍是同一 `teamSessionId` |
| 10 | **MCP / skill / subagent** | 启动日志有 `registered 2 bundled team skill(s)`（`team-blueprint-authoring`、`team-leader-operations`）；MCP：profile 行 `mcpServers: []` 默认空，配一个真实 server 后 `/mcp` 工具出现在 Leader 工具面；MCP 每次工具调用的超时是**发货默认 15 s**（不是上游 mcp-client 的 60 s），一次调用超过它即失败——要在长跑面上放宽，就在该 `mcpServers[]` 条目上加 `toolCallTimeoutMs`（正整数毫秒，上限 2147483647；issue #860；**`.49` 起这个口存在**，`.48` 及更早没有它；不配则行为与 `.48` 完全一致）；subagent：宿主自带 `subagent` 工具在 Leader 回合可用（本 trial 未逐个复测 MCP/subagent，见 §11 的"未测"清单） |

**§8 已知形态（在 `.49` 上就是会这样，别当成新缺陷）**：

| 你会看到 | 为什么 | 变成"可用"的最小动作 | 跟踪 |
| --- | --- | --- | --- |
| 建团后**首条消息之前**，团队根不在侧栏，团队视图/tab 条也看不到，页面只剩空首页 | 空白会话（零回合）被宿主侧栏过滤（`blank && id !== current`），且 `hideChrome = blank` 压掉整条 tab 条；团队面板挂在 `conversation.view` 上，只能从那条 tab 条进入。插件侧 `openTeamTab` 对**非当前**会话会直接 native open，但对"你已在这个空白根上"只能给提示 | **建团时就在 initial work 里给一句话**（根立刻不再是 blank），或在那个空白会话里直接发一条消息；之后再刷新侧栏就有它 | issue #859（方案已提，等 owner 两项裁决） |
| 成员徽标写「运行中」/`Running`，但对话里说「任务已停止」 | 徽标读的是 `view.members.running`——**耐久生命周期**（实例已激活且未结算），不是"此刻有回合在跑"；客户端没有回合活性字段可读 | 看对话里的回合状态，不要读徽标。**`.49` 起措辞已改成 `已激活`/`Activated`**，`.48` 及更早仍是旧措辞 | issue #862(B)（`.49` 已发货） |
| 全新 home **什么都没做**，首屏就有「团队 1 运行中」/「展开团队概览」 | 发货的宿主行是 `bootPhase: create-or-open` + `rootSessionId: team-root`（`cordis.patch.yml:94-95`）：全新 medium 上 `create-or-open` 解析成 `create`（`host.ts:2091`），于是 boot 就铸出 team-root 的 TeamSession，并按 #825 在 create 期 admit 蓝图声明的 Officer（`root.ts:6096-6114`、`:6274`）。**这是系统 anchor 团队，不是你建的** | 把它当成"团队模式的锚点"而不是你的团队：要自己的团队就照 §4 建一个。**别用"团队数量"判断有没有建过**——比较 `team_sessions` 行数必须用 pre/post 差量，总数恒多 1（counting trap） | issue #835（方案已提，等 owner 两项裁决） |
| 有张待回答的问题卡（`ask_user_question`）时**重启宿主**，卡片和问题一起消失，对话只留「任务已停止」 | 宿主的"等人回答"是**进程内**交互状态；重启会中止那个回合，而这类提问（preset 装的是 `legacy` 形态）在宿主的项目里**不折叠成耐久行**，所以没有可恢复的行。团队、成员、耐久 ledger 全部不受影响，丢的只是这一个提问 | 提问待答时**不要重启宿主**；真的丢了就在同一 Leader 会话里重问一次（Lane 状态没变，答案路径一样）。别去 archive/重建成员——那解决不了也不必要 | issue #862(A)（宿主 `CORE_SEAM_BLOCKER`，插件无恢复入口） |
| Leader 回复下面的「本轮改动」列出团队根本没碰过的文件 | 宿主 `workspace-changes` 报的是**整棵 git 工作树的时间窗差异**（含未跟踪、排 ignored），不是成员的工具调用归因 | 见 §7.1 的三条规避 | issue #865（宿主 `CORE_SEAM_BLOCKER`，已披露） |

---

## 8.5 两个 bundled skills（给 Leader 与 Member 会话用）

本 bundle 随包装载两个技能（启动日志会打印 `registered 2 bundled team skill(s)`），源文件在
`.agents/skills/`，安装后在宿主 skill 根里按名字可见：

| 技能 | 用途 | 何时用 |
| --- | --- | --- |
| `team-blueprint-authoring` | 蓝图文档的字段全集、capabilities/lanes 语义、v4 引入且 v5 继承的 `memberIoCeilings`/`toolBindings`、v5 `reviewRouting`、v3/v4 legacy 文档的增量写法、推荐版本唯一权威（`docs/BLUEPRINT-VERSIONS.md`）、draft 约定与 pre-flight（`scripts/blueprint-validate.mjs` 的强解析命令 + `catalog.list`/`catalog.get`），并带一份**真实 parser 接受过**的 v5 Leader+Worker+Officer 完整示例 | 要写、改、审蓝图，或蓝图被拒需要精确规则时 |
| `team-leader-operations` | 今天真正注册的十六个协调工具（每个的必需参数与返回/拒绝形状）、requestToken 纪律、sync/async、guard-blocked、instance 寻址、ask → Officer 复核 → Grant → 一次性执行的审批链、`team_shell_ask` 的一次允许只跑一次任务终端、deny/escalate/handoff/Stop、耐久事实与 settlement 位置，以及 Leader **不得**承诺什么 | 你是这个 team 的 Leader，要建成员/派活/收结果/处理审批时 |

**怎么调用**：

- 宿主原生 `skill` 工具按名字加载（它属于 06 契约里保留的 host capability，受治 Member 也可用）：
  Leader 会话里 `skill` → `team-leader-operations`；任何要动蓝图的会话里 `skill` →
  `team-blueprint-authoring`。
- 这些技能是**描述**，不是权限：加载 `team-leader-operations` 不会给你 `team_*` 工具，也不会让
  `run_code`/process-ask 变成可用（见该技能最后一节的"不得承诺"清单）。
- 技能内容跟着 bundle 走；装 `v0.3.0-trial.25` 得到的就是这个 tag 上的版本（含 `CONTROL_REQUEST_DECIDED` 段落里把 `recentDecisions` 指为**读签名者**的那条，以及"工具不投影 decider"的旧说法已标为 CORRECTION）。**`.24` 装出来的是旧说法**——那一版的工具已投影、随包技能还说没有；`.25` 才把两者对齐（REPORT 第 45/46 行）。技能里的每条命令都在
  仓库树里存在，`packages/testkit/test/round130-skill-contract.test.ts` 会检查 frontmatter、
  quoted `team_*` 名字、示例蓝图可解析，以及**推荐版本唯一 + v5 trial 蓝图开启 reviewRouting**。

---

## 9. 回滚 / 卸载 / 清理

### 9.1 回滚这次安装（profile 层，不是 git 回滚）

```bash
export DSH_HOME="$PWD/.dsh-trial-031"
# 方式 A：用 CLI 摘掉 bundle（推荐；会自动从 dsh.profile.bundles 移除）
pnpm dsh plugin --profile web remove dsh-agent-team

# 方式 B：如果 A 不可用，手工把 profile 恢复到安装前
#   - 从 package.json 的 dependencies 删掉 dsh-agent-team
#   - 从 dsh.profile.bundles 删掉 "dsh-agent-team"
#   - 删掉你加的 cordis.patch.yml 覆盖层（§4.1 生成的）
#   - pnpm install --frozen-lockfile（在 profile 目录里）
```

回滚成功的判据（本轮实测）：`package.json` 的 `dependencies` 为空、`dsh.profile.bundles` 回到
`["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app"]`、`node_modules/dsh-agent-team` 消失、
`--dump-config` 里不再有 `# == dsh-agent-team` 段，且宿主仍能正常启动（ungoverned、无 Team UI 行）。

### 9.2 清理整个 trial

```bash
# 先停宿主（§5.2）
rm -rf "$DSH_HOME"            # 只删你自己的 trial home
# 如果你为本 trial 建了 pnpm store/cache，也一并删：
rm -rf "$PWD/.pnpm-store-trial" "$PWD/.pnpm-cache-trial"
```

### 9.3 git 侧不产生任何东西

trial 的安装、启动、回滚都不改你的 checkout（`git status --porcelain` 应保持干净）。
唯一会出现在 checkout 里的东西是你自己建的 `.env` 与 trial home 目录——两者都在 `.gitignore` 里
（`.env*`、本指南建议的 `.dsh-trial-*` 请自行确认未被跟踪）。

### 9.4 启动被 `SETTLEMENT_WRITER_CONFLICT` 挡住怎么办

症状：宿主起不来，日志里只有一行（外加栈），进程随后退出：

```
[dsh-agent-team] bootstrap FAILED: ExecutionSettlementRefusal: execution-settlement:
  SETTLEMENT_WRITER_CONFLICT — the settlement root <home>/centre/settlement/host-surface/remote
  already has a live writer (pid N); one process per root is the premise of the monotonic log
```

它的意思是：该结算根上"已经有一个写者"。写者锁（`<home>/centre/settlement/**/.settlement-writer.lock`）
**只回收、不删除**，所以它比写者活得久，锁里的 `pid` 只是一个数字。

- **`v0.3.0-trial.16` 及以后**：判据是"写者本人是否还活着"。锁记录了写者的 start ticks
  （`/proc/<pid>/stat` 第 22 字段）；号被复用（或跨 PID namespace 撞号）就不算活跃写者，启动会自动回收并打印
  `UTE2-WRITER-LOCK reclaimed previousPid=… [previousStart=…] at=…`。**旧格式锁**（`.15` 及更早写的）也无须
  手工处理：若该 pid 的出生时间晚于锁的写入时间，它不可能是写者，同样会被回收。
- **仍被拒绝**时，通常是真的另有写者：先查清再动手，不要在看不清的时候删锁。
  ```bash
  # 1) 锁里写的是谁、什么时候写的
  for f in "$DSH_HOME"/centre/settlement/*/.settlement-writer.lock "$DSH_HOME"/centre/settlement/*/*/.settlement-writer.lock; do
    [ -f "$f" ] && { echo "== $f"; cat "$f"; echo; }
  done
  # 2) 那个 pid 是什么进程（同机、同命名空间下才有意义）
  ps -o pid,ppid,etime,cmd -p <锁里的 pid>
  ```
  如果它确实是另一个还在运行的 dsh 实例，请停掉那个实例，或给本次启动换一个 `DSH_HOME` / 端口——
  **不要**在对方还活着时删锁。
- **确认写者已不存在、且你的版本早于 `v0.3.0-trial.16`**（例如从 `.15` 的世界强杀后起不来）时，唯一恢复路径是
  删锁再启动；删锁不动任何结算记录，记录本身是 `<ExecutionId>.settlement.json`：
  ```bash
  find "$DSH_HOME/centre/settlement" -name .settlement-writer.lock -print -delete
  ```
  这是 issue #836 的现场（真实世界连续两次启动失败）。修好后的行为是**不用删锁**：把那个世界原地装回
  `.16` 再启动，它自己回收（`reclaimed previousPid=20 …`，两次启动的原始日志在
  `dev/agent-workflow/evidence/r144-lock/end-to-end-boot.txt`）。

---

## 10. 安全声明（`:3080` 与 `~/.dsh`）

- **本 trial 从不需要、也不允许触碰 `:3080` 或 `~/.dsh`。** 安装只写你 `export` 的那个 `DSH_HOME` 的
  `profiles/web`；启动只绑你指定的端口。
- 每次操作前 `echo "$DSH_HOME"`，并确认不是 `$HOME/.dsh`；不要 `unset DSH_HOME` 后就跑 `dsh`。
- 端口固定用 **3180**（或 3181–3199 / 3491–3500 / 13000–13099 段）。动手前后各跑一次：
  ```bash
  ss -ltnp | grep -E ':(3080|3180)\b' || true
  ```
  看到 3080 的监听进程时，**不要 kill、不要 `pnpm dsh` 到那个 home**——它是稳定开发实例。
- 回滚/清理只删你自己的 trial home 与 tag 的安装；**不要删任何已发布 tag**，不要 force-push。

---

## 11. 本轮实测范围（诚实边界）

**实测**（隔离 `DSH_HOME`，rc.5 CLI；round 130 在 `v0.3.0-trial.3`、round 131 / 2026-12-03 在 `v0.3.0-trial.4`、round 133 / 2026-12-04 在 `v0.3.0-trial.5` 上重跑）：

- 从 tag 安装（git 依赖）成功、lock 解析到 tag peel、profile 依赖 + bundles 登记、
  `--dump-config` 出现两行 bundle 行；
- 宿主在 **非 3080** 端口启动、skill 注册、`/team-remote` 挂载、SIGTERM 退出码 0、进程消失；
- 受治 profile 层 + **v5** blueprint 启动无错误，`catalog.list` 返回 `trial-team`（`schemaVersion: 5`）；
- **Alpha.6 审批链的运行时后果**：`alpha6RoutingAuthored(v5 文档) === true`，且
  `alpha6EnablementRefusal(...) === undefined`（= 该函数判定行 coherent / routing enabled）；
  同一函数对 v4 文档（去掉 `reviewRouting`）返回 `ADMISSION_ALPHA6_ROUTING_REQUIRED`；
- **Alpha.6 opt-in boot 本身**：同一隔离 home 的 profile 层加 `alpha6ReviewRouting: true` 与绝对
  `alpha6WakeIntentPath` 后，宿主正常启动并服务 `/team-remote`（若策略缺失/关闭会在 boot 抛
  `TEAM_PLUGIN_CONFIG_INVALID`），catalog 仍返回 v5，SIGTERM 退出码 0（`05-alpha6-enabled-boot.log`）；
- `plugin remove` 回滚后 profile 回到安装前的 bundle 集，宿主仍能启动；
- 兼容声明对**真实 evaluator** 测过：rc.2 与 rc.5 自报 `ADMITTED`；alpha.3 自报 `REFUSED`
  （声明外，不是回归）；
- **两个 Team preset 的 live Member 目录**（round 133）：`team-standard` / `team-cordis` 各起一个
  rc.5 宿主，Member 目录 41 个工具、被删名字 `[]`、`subagent` 返回 typed `unknown tool`；负控（宿主原生
  `standard`）目录 49 个工具且 `subagent`/`subagent_fork`/`workflow` **在**目录里。证据
  `dev/agent-workflow/evidence/r133-presets/`，规则表见 [`TEAM-PRESETS.md`](TEAM-PRESETS.md)。
- **issue #827 的修复与"真的创建出一个 Member"**（round 134，`v0.3.0-trial.6`）：从 worktree 安装
  bundle → 跑修好的 `install-trial-profile.sh`（写出根作用域 `@deepseek-ai/dsh-terminal` + 通过
  preflight）→ 隔离 `DSH_HOME` 起宿主（3182，非 3080）→ `catalog.list`/`catalog.get`（v5）→
  `handoff.create` 起真 Leader → 真 Leader 回合 `team_create_member` → `tables.member_instances`
  出现非 leader 行 + `session-team-child-*` 子会话落盘 → `team_delegate`（sync）→ 被派 Worker 执行
  **真实 `write` 工具调用**（结果非错误，文件落盘 sentinel）→ SIGTERM 退出。共 **22/22** 检查，
  transcript 与 mock 模型 wire 记录见 `dev/agent-workflow/evidence/r134-issue827/`。
- **安装期负控**（round 134）：同一 preflight 对"没有祖先 terminal 行的 stock 形状 profile"**失败并点名
  `terminals` / `@deepseek-ai/dsh-terminal` / `@deepseek-ai/dsh-tool-bash-persistent`**（`exit 1`），
  证明这条不变式不是事后注释；日志在同一证据目录。
- **受治 Member 的进程类调用仍被拒绝**（round 134，测量而非修复）：同一次 live run 里，被派 Worker 的
  `bash` 调用返回 `ADMISSION_EXECUTION_UNAUTHORIZED`（蓝图未 author `toolBindings[]`）。本 tag 的
  "Member 能干活" = **fs 面**，不是 shell 面。
- **issue #828 的修复与相对 fs 定位符**（round 135，`v0.3.0-trial.7`）：同一隔离 home 的 live run
  （3185，非 3080）里，受治 Worker 依次执行 ① `grep {"pattern":"…","path":"."}` → **真实匹配**、
  ② 相对 `read {"file_path":"probe/…"}` → **返回文件内容**、③ 相对逃逸 `read {"file_path":"../../…"}`
  → 仍 `LANE_DENY`（解析后路径落在 lane 外）、④ lane 外**绝对**路径 → 同样的 `LANE_DENY`（不变的控制）。
  共 **30/30** 检查，transcript / mock wire / 宿主日志见 `dev/agent-workflow/evidence/r135-issue828/`。
  单元面 `ADM-180/181/182` 覆盖 `binding` 与 `perTool` 两条守卫分支 × `fs.read`/`fs.write`，并断言记录值
  `=== path.resolve(workspaceRoot, arg)`；admission 全suite 170/170。
- **issue #826 的修复：重启不再静默降级非 anchor 的 Team 根**（round 137，`v0.3.0-trial.9`）：pre-fix
  HEAD 上新回归测试 8/9 红（重启后非 anchor 根的 `ensureLiveAgent` 调用数为 0，根保持 COLD 且没有任何
  typed 记录）；post-fix 9/9 绿，且真实 glue 世界上同一端口给非 anchor 耐久根重新挂上全部 15 个
  `team_*` 工具。复活不写耐久 Team 身份（TeamSession / team-root binding 字节不变），cap = 8，
  失败一律 typed COLD 可见。证据见 `dev/agent-workflow/evidence/r137-issue826/`。
- **issue #825 的修复与"创建期就有 Officer"**（round 136，`v0.3.0-trial.8`）：同一隔离 home + 非 3080
  端口（3186）的 live run 里，`reviewRouting.enabled: true` 的 v5 蓝图在**两个创建入口**（`bootPhase`
  解析为 `create` 的 cold boot、以及 `handoff.create` 起根 Team）都在创建完成时就留下一个**真实**
  非 leader `member_instances` 行（真实 `inst-*` id + 真实 `session-team-child-*` 子会话落盘），投影里的
  officer 实例就是这个真实实例（不是合成 id），`decideAlpha6Composition` 对观测到的
  `['leader','officer']` 返回 `{mode:'alpha6', officerInstanceCount:1}`，耐久 ledger 里 `review-held`
  为 0，`team_list_members` 能看到该 officer；首个普通 ask 仍被接受并 settle。共 **22/22** 检查，
  transcript / mock wire / 宿主日志 / 投影快照见 `dev/agent-workflow/evidence/r136-issue825/`。
- **"无法 admit Officer 就大声失败"负控**（round 136）：把安装层蓝图的 team 配额改到连 Officer 都放不下
  （`team.maxInstances: 1`）后启动同一安装形状，宿主 `bootstrap` **失败**并点名
  `TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE`（reason `officer-quota-team-max-instances`）与
  "refusing to create a Team that would silently drop its first ordinary ask"，且耐久表全为空
  （`team_sessions` / `member_instances` / `compatibility` / `ledger` 都是 0 行）——没有留下孤儿 Team。
- **"hold 是 NOTICE，不是决定"**（round 136，host-free）：路由器的 not-admitted 分支无条件 hold
  （蓝图写 `whenOfficerUnavailable: leader` 也一样），hold 分支先写耐久 `review-held` 事实并给 Leader
  发通知，再抛 typed 拒绝；任何 hold 路径都不产生 approve/deny/grant。本轮没有可到达的 Alpha.6 case
  通路（stock trial 蓝图的 ask lane 为空 → `LANE_DENY`），因此**真实 case leg 的端到端 hold 未测**，
  见下。
- **issue #830 的修复与一次真实的 Alpha.6 case leg**（round 138，`v0.3.0-trial.10`，隔离 home +
  非 3080 端口 3187）：`docs/trial/trial-team.v5.yaml` author 了最小 `toolBindings[]`
  （`dsh.subprocess/bash` → `confined-subprocess`；`dsh.fs/write` → `trusted-host`，write ask 到
  `@WORKSPACE@/approvals`），`install-trial-profile.sh` 写出 Alpha.6 opt-in。一次 live run 里：
  `handoff.create` 起真 Leader + 创建期 Officer → `team_delegate` 派给真 Worker → Worker 的 `bash`
  **真实执行**（`mkdir -p approvals && printf … > r138-sentinel.txt && cat r138-sentinel.txt`，输出 =
  sentinel，文件在 `$DSH_HOME/trial-workspace/r138-sentinel.txt` 被读回）→ Worker 的 `write` 到
  `approvals/ack.txt` 产生**真实 case leg**（`approvalCaseId` + `requestId`）→ durable
  `team-review-wake-routed` + `team-review-wake-delivered` → Officer 子会话收到 `[team-review-wake …]`
  → Leader 在 pending 期间 `team_list_pending_control` **看到**该 request → Officer 真实 **allow**：
  写入执行、`ack.txt` 内容 = sentinel；第二个 ask → 第二个 case leg → Officer 真实 **deny**：工具结果
  `ADMISSION_APPROVAL_DENIED`、`denied.txt` **不存在**。共 **31/31** 检查，transcript / mock wire /
  宿主日志 / 耐久 case+wake+decision 事实 / 监听器证明见
  `dev/agent-workflow/evidence/r138-issue830/`。
- **round 141（2026-12-05，`v0.3.0-trial.13`）：真实 DeepSeek 模型回合上的 Alpha.5 权限面 + Alpha.6 审批链**（隔离 home `tests/homes/r141-team2`，端口 **3182**，模型 `deepseek-flash`，API key 只从仓库根 `.env` 读入、从不回显）。trial 蓝图 revision 2：Leader/Worker/Officer 各一个真实实例，Worker 的每一次 `bash` 都走真实 case。
  - **Alpha.5（成员 × 工具）**：Worker 的 `read`/`grep`/`glob` 在 workspace 内**允许**、`write`/`edit` 在 workspace 内**允许**，读 `/etc/hostname` 被 **`LANE_DENY`** 拒（零执行）；Leader 用 `team_grant_permission`（`operationClass: read`，路径 `/etc/hostname`）先给出
    `{"status":"permission-mutated","verb":"grant","changed":true}`（收紧/自授范围内的规则**立即**生效），随后 Worker 的同一读被 **`ADMISSION_OVERLAY_DENY`** 拒——“a durable permission-plane restriction denies this call; the compiled binding allowed it, so the overlay wins (it can remove authority, never grant it)”；`team_revoke_permission` 后同一次读**恢复允许**。overlay 代际从 `…inst-0lseca31v7i8#1`（gen 1，带 deny 规则）到 `#2`（gen 2，`rules: []`）。
  - **Alpha.5b（扩容不是自授）**：`team_grant_permission` 试图把 `/etc/hostname` 加进**读 allow** 时返回 `{"status":"permission-mutated","changed":false,"reason":"mutation-proposal-pending"}`（开了耐久提案、**零写入**，无 gen3）；Leader 在 case 上记 `allow` 后仍然**没有** gen3，Worker 的读仍被 `LANE_DENY` 拒——一次审批**永远不能**把 lane 天花板撑大。工具结果的 `hint` 现在明确写着“用同一个 request token 重投递”才会提交。
  - **Alpha.6（Officer 生命周期 + 审批路由）**：Officer 在创建期自动出现（`inst-1pjrsz90tou5`，`lifecycle: CREATED`）；它裁决完自己的 leg 后进入 **`SETTLED`**；`team_archive_member` 使其到 **`ARCHIVED`**（`from: SETTLED, to: ARCHIVED`，`activityVersion` 4），随后 `team_create_member`（officer）创建 `inst-1ym72hp15tv3`（`admissionCode: ADMISSION_OPEN`，新子会话 `session-team-child-d9b2acdf258a25cfb27c7eb9f164f66d`），它的新 wake intent 的 `reviewerInstanceId` 就是新 instance —— **Officer 死亡 → 归档 → 重建 → 审批继续路由**这条链在真实模型回合上跑通。
  - **审批路由的逐条事实**（verbatim）：`control-current-leg-transferred`（`cause: "officer-handoff"`，`legOrdinal: 1`，`target: "leader"`）证明 case 可以被 Officer **原地转交**给 Leader（同一 `requestId`）；Leader 的 `control-decision-recorded` 在 `decisionSequence 89`；迟到重复通知（message id `25f243f8-…` 在 seq 195 与 390 各出现一次）是 at-least-once 契约，Leader **只核对、不重复裁决**。
  - **成员可见/不可见边界**：Worker 在 inline 阻塞期间**看不到**自己的 case（它只是尚未返回），审批可见性在 Officer/Leader 侧（`team_list_pending_control` + `[team-review-wake]`）；pending 列表最终为空（`{"status":"pending-control-listed","pending":[],"count":0}`）。共 **C1–C6 六组** verbatim JSON 见 `dev/agent-workflow/evidence/r141-real-model-trial/REPORT.md`。
  - **D 组（同一轮暴露并修掉的三个缺陷，均 live 复测）**：① 第二次创建 Officer 现在在激活前就被 typed 拒绝
    `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE`（“this Team already has a live Officer 'inst-…' (lifecycle SETTLED);
    α6 requires EXACTLY ONE live Officer…”），零耐久写入——此前它会造出一条 `CREATED` 行，让所有 case 静默
    `review-held` / `officer-ambiguous` 且永远无法归档；② review-only Officer 不再卡 `CREATED`（review-wake 回合自己
    提交 `RUNNING`/`SETTLED`）；③ **宿主重启后**归档一个无驻留 agent 的成员不再失败，`team_archive_member` 返回
    `from SETTLED to ARCHIVED sequence 108`，随后重建 Officer（`inst-1pq9x6h0z6kj`、`ADMISSION_OPEN`、`ledgerSequence 109`）
    成功；修复前该步逐字失败是 `TEAM_RUNTIME_LIFECYCLE_LIVE_EFFECT_FAILED` / `step: "drain-descendants"` /
    `recursive-drain-unavailable`。D 组 verbatim 见同目录 `d-group.txt`。
- **同轮发现的投影缺陷（已在同一轮修掉）**：Alpha.6 的 wake 事实对（`team-review-wake-routed` /
  `team-review-wake-delivered`）原先不在 `projection-source` 的封闭 fact→category 表里，因此**第一条**
  被路由的 ask 之后 `team.getProjection` 对那个 Team 永久抛
  `TEAM_PROJECTION_SOURCE_LEDGER_CATEGORY_UNKNOWN`（ledger 只追加，修不了历史上的行）。round 136 的
  live 检查在**没有任何 ask** 时读投影，所以没暴露；round 138 在 ask 之后读就拿到了 `internal-error`。
  修复 = 把这两个事实归入既有 `control` 类别（无第九类别）+ 组合回归测试
  `packages/runtime/test/r138-review-wake-projection.test.ts`（无修复时红，报上面那个 code）。
- **round 149（2026-12-05，`v0.3.0-trial.21`）：真实模型（`deepseek-flash`）上的"权限可委派"与"交接有独立通知"**
  （隔离 home `tests/homes/r149-fix`、端口 **3190**、dev-link 安装，两次真实回合）。①**权限可委派**
  这一侧被实测推翻旧读数：ask → wake `route=officer` → **Officer 自己 `allow`**（5.9 秒，decider =
  Officer instance，Leader 一次也没调用 `team_resolve_control`），worker 的 `echo` 真实执行并 settle。
  ②同一 build 的第二次回合营里，Officer 因 wake 只带 `requestId` 而 `officer-handoff` 把 leg 交回
  Leader；Leader 会话收到**新的** `[team-control-transferred requestId=…]` 通知（含 `handedOffBy` /
  `cause` / `reason` / `transferredAt`），修复前该文本与创建期通知字节相同。③但该通知**晚到约 10 分钟**、
  落在 Leader 已凭 Officer 直接消息裁决之后 —— 即通知内容修好了、时效没修好（REPORT §6 的 R149-D1）；
  `team_list_pending_control` 仍不能表达 leg 持有者（R149-D2），Officer wake 载荷可以几乎没有内容
  （R149-D3）。逐条时间序与原文见 `dev/agent-workflow/evidence/r149-transfer-notice/REPORT.md` 与
  `evidence/r149-fix-run{1,2}/`。④**门禁**：十腿 `--full` 在本轮 head 上 10/10 PASS（`pass=10 fail=0
  skip=0 refused=0`，337.8 s；census 计数移动、身份集合同一）；第一次同树 `--full` 因本轮两个新 scannable
  文件未入账而 census RED，按 p4t6 法补 `round149handoffnotice.json`（1347 → 1349）后转绿。
- **round 151（2026-12-05，`v0.3.0-trial.22`）：wake 文本点名"哪一次读就补上缺口"，2/2 次由被指派者自己裁决**
  （隔离 home 仍为 `tests/homes/r149-fix`、端口 **3192**、dev-link 安装、真实 `deepseek-flash`，新建蓝图
  rev 3 的全新 `team-root`）。①上一轮的 D3 有了逐字对照：wake 只带 `requestId` 时，Officer 的原话是
  "Insufficient detail to judge: only the requestId was provided — no summary, toolName, kind, or authority
  scope"，随后 `officer-handoff`。②本轮**不碰载荷**（ADR-A6-1 仍要求 wake 只带 id），只在 requestIds
  分支加三句话：`team_list_pending_control` 是**以被指派 reviewer 身份**作用域的、返回的就是这几行
  （requester / subject / tool / kind / `reviewAuthority`），以及 `handoff` 把等待移到可能正忙的 Leader、
  可能慢得多。③两次真实 ask 分别 **3.56 s / 1.99 s** 由被指派的 Officer 裁决（decider =
  `inst-0sdukmv0u7ho`、role `member`），零 handoff、Leader 侧零 `[team-control-transferred` 通知；
  Officer transcript 第一步读文本就是 "I'll read the pending control case assigned to me, then decide."
  加 `team_list_pending_control`，第二步依据 summary/tool/kind/指纹裁决。④**不声称因果**：N=2、单模型、
  单队、同一会话上下文，且本轮是 dev-link 而非从 tag 零安装；R149-D1 / R149-D2 未修，D3 只是收窄
  （载荷仍然是 id-only）。⑤同一轮把"事后能不能读会话 transcript"测清了：session store 是**多帧拼接的
  zstd**，`node:zlib` 的 `zstdDecompressSync` 只吐第一帧（205 字节），全量读要用
  `ZSTD_decompressStream` 循环；脚本与两端完整 transcript 都在证据目录里。

- **round 152（2026-12-05，`v0.3.0-trial.23`）：受管行「回到 Leader」被永久拒绝（R152-A）的复现 + 修复 + 真实回合验证**
  （隔离 home `tests/homes/r152-ship`、端口 **3193**、`deepseek-flash`、蓝图 **rev 4**）。①**复现**：在 `.22` 上点
  「以 Team 模式打开」，GUI 弹出 `ADMISSION_REMOTE_UNAVAILABLE: S6 remote command is explicitly unavailable in
  the A1 cut: … (team.ensureRootLive is agent-execution not work-delivery)`——每点一次都拒（原文存档
  `evidence/r152-blueprint/gui/defect-32-admission-refused.txt`）。②**根因**：`openTeamMode` 无条件先发
  `team.ensureRootLive`，不看宿主已算出的 `row.live`；该命令在 `s6-command-classification.ts` 里属
  `agent-execution`，中心配置世界一律拒绝投递。③**修法**：face 收 `liveness`，`live === true` 跳过 ensure、
  直接原生 `openSession`；未知/已死保持原序列。修完 GUI 上不再有 typed error、root 打开
  （`gui/49-filled2.txt` / `50-sent.txt`）。④**真实一轮**：rev 4 团队里 Leader `team_delegate`（11.789 s）→
  worker `bash echo R152-REV4`（8.490 s，exit 0，**中途被审批闸拦下**）→ wake 路由到 Officer →
  Officer 先 `team_list_pending_control`、再 `team_resolve_control` allow（ask→裁决 **6.278 s**，decider =
  `inst-16rel051ng3n` / role `member`）→ `team_collect` `succeeded`、`settledSequence 11`；Leader 零次
  `team_resolve_control`、零 `team-control-transferred`。⑤**仍未修（R152-B）**：根会话不在任何工作区登记里时，
  打开会「成功但落回空态」（hero + composer 灰）——本轮用公开 `session/create {workspaceId, sessionId}`
  收养 root 才坐进会话；**"产品路径本身带 `workspaceId`"这句已被 round 153/154 证伪**（GUI 建团的世界 `workspaceIds` 仍为 `[]`），真正该修的是创建路径；打开路径不得做隐式收养（D2），故登记待办。
  ⑥**`.22` 零安装补测**：`Done in 34.5s`、锁 tarball `9ceeb50f…` = tag peel、preflight `PASS (41 row/service
  pairs)`、无 key 启动 401/303 + `/team-remote` MOUNTED + `error/fail` 0、首启耐久 rev 3 + Leader + Officer；
  **这次安装没跑真实回合**（真实回合跑 worktree 的 dev-link profile，§12 有披露）。
**未测（不要读成已验证）**：

- ~~一次完整的、带真实模型 key 的 Member 回合~~——**round 141 已经做到**：真实 `deepseek-flash`
  模型驱动 Leader/Worker/Officer 的完整回合（真实 SSE/agent loop/session log），Worker 在受治 lane 里
  真的读写文件、享受/被拒 bash，Officer 真的裁决 case。剩下的未测项在下面重列；
- 受治 Member 的 **pwsh**（Windows 面）执行：本轮只实测了 `bash`（`confined-subprocess`）；
- **真实 provider 回合下的 deny 臂与 Hold 端到端**：round 141 的真实模型 run 覆盖了 **allow** 决议、
  Officer handoff、Officer 归档/重建；`ADMISSION_APPROVAL_DENIED` 的 deny 臂与"Officer 不可用 → hold"
  的端到端路径仍只有确定性 mock / host-free 证据（round 138 的 deny 臂是 mock 模型驱动）。
  **round 141 期间还测到一次 `officer-ambiguous` hold（见 §4.2 的新法则），那是已修的缺陷，不是设计臂**；
- **一次真实 case 的 escalate（升到 Leader 后由 Leader 决定）**：round 141 观测到的是 Officer 主动
  **handoff**（原地转移）与 Leader 自己 leg 上的裁决；`escalate` 的独立 live 路径未单独测量；
- **`whenOfficerUnavailable: hold` 与 `leaderExceptions` 的非空配置**：本 trial 蓝图两者分别是
  `hold` 与 `[]`，其他组合只在 host-free 测试里量过；
- **#829 / #831 / #824 仍未修**：#829（`builtinToolDeny` 的鸡生蛋问题；本蓝图不含
  `builtinToolDeny` 行）、#831、#824 保持 open，本文不宣称它们；
- MCP server 与 subagent 的逐个复测；
- alpha.3 上的安装 / 启动（**不在**支持面内，本轮只测真值表的拒绝）；
- macOS / Windows 上的受治 tier；
- **`.26` 新增边界**：dock 徽标的「团队 N 运行中」仍把 Leader 的耐久 root 计入（D23 语义，需要一次显示语义裁决，
  不是计数 bug 的随手改）；**本轮之前**建出来的团队根仍没有工作区登记行（后续给显式「登记该目录为工作区」入口，
  不做隐式收养）；Worker 仍看不见自己那次调用被批准了；R149-D1（控制通知穿不透忙碌 Leader 回合）未动；
  本轮是 N=1 世界、1 个模型、一轮短任务，只支撑"工作区绑定与刷新/重启恢复"这一条，不支撑吞吐或稳定性结论。
- `PRODUCT-PROVEN` 的任何等级 / 发布结论。

| 目录 | 内容 |
| --- | --- |
| `dev/agent-workflow/evidence/r151-wake-payload/` | round 151（`.22`）：`REPORT.md`（§1 修前对照、§2 只改三句文本、§3 两次真实 run 的时间序表、§4 声称/不声称、§5 披露、§6 方法——含多帧 zstd 读法）、`ledger-runA.jsonl` / `ledger-runAB.jsonl`（ask → routed → delivered → allow 的原始事实）、`officer-transcript.jsonl` + `officer-turns.txt`（被指派者逐步原文）、`leader-transcript.jsonl` + `leader-turns.txt`（Leader 侧零裁决、`pending: []`）、`wake-texts.txt`（两段 wake 逐字节）、`read-session-transcript.py`（全量解帧脚本） |
| `dev/agent-workflow/evidence/r154-ship/` | round 154（**`.24` 装出来之后**）：`REPORT.md`（§1 零安装/字节同一性、§2 装出字节上的真实一轮 + `recentDecisions` 前后两次调用的逐字 JSON + 模型原文、§3 门禁、§4 文件表、§5 披露）、`ship-verification.log`（token 已脱敏）、`ledger-round.jsonl`（13 行耐久事实）、`model-facts.jsonl`、`transcripts/{leader-root-session,worker-child-session,officer-child-session}.jsonl`、`gui/`（建团队面板 + 回合完成）、`gates/`（全量十腿 + 快腿） |
| `dev/agent-workflow/evidence/r157-ship/` | round 157（**`.26` 装出来之后**）：`REPORT.md`（§1 缺陷、§2 零安装 + 安装前后的 `workspace.json` 对比、§3 GUI 预选与建队、§4 刷新/重启恢复两臂、§5 普通会话不再被挡、§6 未修清单）、`ship-verification.log`、`boot-3197-run1.log` / `boot-3197-run2.log`（token 已脱敏，含 HTTP 探测与 `revived durable Team root` 行）、`gui/`（面板预选、建队完成、刷新后、重启后、侧边栏分组、普通新建会话）、`ledger-round.jsonl`、`team-sessions.json`、`workspace-before-after.json`、`ship-verify.sh` / `boot.sh` / `gui.sh` |
| `dev/agent-workflow/evidence/r155-ship/` | round 155（**`.25` 装出来之后**）：`REPORT.md`（§1 零安装 + **发货技能字节同一性**、§1.1 注入的技能正文里的 CORRECTION 原文、§2 装出字节上的真实一轮与两次 `team_list_pending_control` 的逐字 JSON、§3 ask 对 Worker 透明的观测、§4 七条披露）、`ship-verification.log`、`ledger-round.jsonl`、`model-facts.jsonl`、`transcripts/`、`gui/`、`gates/01-ci-pr-gate-fast-f71b36bac.log` |
| `dev/agent-workflow/evidence/r153-ship/` | round 153（**`.23` 装出来之后**的复核）：`REPORT.md`（§1 零安装/字节同一性、§2 装出字节上的真实一轮与模型原文、§3 R152-A 拆半结论、§4 文件表、§5 披露）、`ship-verification.log`（token 已脱敏）、`ledger-round.jsonl`（13 行耐久事实）、`model-facts.jsonl`（逐条 assistant/tool 事实 + 模型 id + 用量）、`transcripts/{leader-root-session,worker-child-session}.jsonl`、`gui/`（回合现场、入口按钮、点击后落点、console）、`gates/01-ci-pr-gate-fast.log` |
| `dev/agent-workflow/evidence/r152-blueprint/` | round 152（`.23`）：`REPORT.md`（§1 `.22` 零安装、§2 rev 4 蓝图、§3 真实一轮的三方时间线、§4 R152-A/4.2 R152-B、§5 文件、§6 不声称）、`ship-verification.log`（token 已脱敏）、`ledger-rev4.jsonl`、`transcripts/{leader,worker,officer}-transcript.jsonl`、`gui/`（缺陷现场 + 修复后 VOM/截图 + 启动日志） |
| `dev/agent-workflow/evidence/r149-transfer-notice/` | round 149（`.21`）：#837 旧读数的撤回依据（代码路径逐条）、交接通知的修复、两次真实模型回合的完整时间序（run1 Officer 自主 allow / run2 交接 + 新通知 + 晚到 10 分钟）、R149-D1/D2/D3 三条残缺陷、诚实披露与文件表 |
| `dev/agent-workflow/evidence/r150-ship/` | round 150（`.21` 零安装补测）：`ship-verification-21.log`（安装/字节同一性/首启耐久/装出来的 dist 渲染 + 两次自查重试）、`server-boot-3191.log`、`REPORT.md` |
| `dev/agent-workflow/evidence/r149-transfer-notice/gates/01-ci-pr-gate-full.log` | round 149 head 的十腿门禁原文（`pass=10 fail=0`；census `611f/7527l` 两次、身份集合同一）+ 首次 RED（census，两个未入账文件）的复述与对比 JSON 路径 |
| `docs/trial/TRIAL-REPORT.md` | **测试报告本体**：每条主张 → 判定 → 证据文件 → 复跑命令的一张表，含明确列出的未通过项（#832 残留 dock 跳转 / #834）、复现项（#835）与未测项（Alpha.6 两条臂等） |
| `dev/agent-workflow/evidence/r148-ship/` | round 148（`.19` 从零安装 + 真实模型 Alpha.6 两条臂）：`REPORT.md`（§0 verdict codes、§1 安装、§2 #834 在装出来的 `.19` 上、§3 #835、§4 自动 Officer 臂逐条 ledger、§5 替换臂与双 Officer 拦截原文、§6 发现 #837/重投/工作区继承、§7 本轮自身的诚实披露、§8 文件表）、`ship-verification.log`、`ledger-round1.jsonl`/`ledger-round2.jsonl`、`facts-inst-*.jsonl`、`team_domain-*.json`、`vom/02`…`vom/42`（首启、#833 提示、就绪、创建通知、通知消失、人类 ask、重投、替换臂终态 + 截图）、`first-boot-domain.txt` |
| `dev/agent-workflow/evidence/r147-issue834/` | round 147（`.19`，#834 部分缓解）：`REPORT.md`（§0 缺口与落点表、§1 单测/构建、§2 热拷 bundle 后的真实 UI 实测、§3 诚实边界——transient / 只覆盖完成后 / #834 仍 OPEN）、`vom/10-dialog-ready.txt`、`vom/20-after-create.txt`（通知原文 + `团队 1 运行中`）、`vom/30-reload-notice.txt`（刷新后消失）、`vom/30-after-create.png`、`durable-after-create.txt`（新 team session + Officer + 账本尾） |
| `dev/agent-workflow/evidence/r146-ship/` | round 146（`.17` 从零安装 + 真实模型 GUI 两回合）证据（隔离 home `tests/homes/r146-ship` + 3188 端口）：`REPORT.md`（§1 安装/启动/字节同一性、§2 第一回合逐工具 allow/deny 表、§3 第二回合 + Alpha.6 完整链 + grant/revoke 边界、§4 发现与披露、§5 诚实缺口、§6 复现入口）、`ship-verification-17.log`（可复跑命令与原始输出）、`facts-{worker,officer}-{round1,rounds12,final}.jsonl`（逐工具 `decision`/`refusalCode`/`outcome` 原文）、`team_domain-{round1,rounds12,final}.json`（46 行耐久账本 + overlay gen 1/2）、`vom/02-first-boot-state.txt`（#835 现场）与 `13`/`20`/`30`/`50`/`60` 的 VOM+截图。**注意**：该轮世界仍可重放，勿把 UI 徽标当作裁决真值 |
| `dev/agent-workflow/evidence/r145-real-trial/` | round 145（`.17`）的真实 `deepseek-flash` **GUI 全流程回合**证据（隔离 home `tests/homes/r144-ship` + 3187 端口，`.16` 安装的实例）：`REPORT.md`（§1 建队/进团队页、§2 真实模型回合、§3 `team_*` 工具逐条 verbatim、§4 issue #832/#833/#834/#835 判定表、§5 dock 跳转的 `CORE_SEAM_BLOCKER` 证明）、`vom/10-open.txt`…`13-real-final.txt` 逐步原始 transcript、`05-after-create.png`/`07-team-tab.png`/`11-real-round.png`/`13-real-final.png` 截图、`server-boot-3187.log`、`ship-verification-16.log`。**注意**：该轮世界仍在运行且带一条待人工处理的 `ask`，按证据保留、勿静默应答 |
| `dev/agent-workflow/evidence/r143-stock-install/ship-verification.txt` | round 143（`.15`）从零安装 + 启动的独立复测，含**可复跑命令**（安装 transcript 标注 install-time，磁盘事实当场重测）与本轮唯一失败：该世界强杀后 `.15` 再也起不来（→ issue #836） |
| `dev/agent-workflow/evidence/r144-lock/` | round 144（`.16`）issue #836 的证据：`writer-lock-reuse-repro.mjs` 三用例复现脚本（旧格式撞号、pid 复用、活跃写者正控）、`repro.txt`（`.15` 字节 vs 修复后字节的对照输出）、`world-lock-state.txt`（真实失败现场：锁内容、连续两次启动失败、宿主上没有该 pid）、`end-to-end-boot.txt`（端到端：该世界**原地**装回 `.16` 后两次自愈启动的原始日志） |
| `dev/agent-workflow/evidence/r142-stock-install/REPORT.md` | round 142（`.13`/`.14`）从零安装实测：`issue #831` 未复现、`issue #835` 仍成立（stock 默认）、pnpm store 两臂；`ship-verification.txt` 是 `.14` 的独立复测，`installed-dist-check.txt` 带可复跑命令 |
| `dev/agent-workflow/evidence/r141-real-model-trial/` | **本 tag** 的 round 141 证据：真实 `deepseek-flash` 模型回合（隔离 home + 3182 端口）上的 Alpha.5 权限面（grant/revoke 的立即生效与 `ADMISSION_OVERLAY_DENY`、扩容提案 `mutation-proposal-pending` 与"重投递才提交"）、Alpha.6 审批链（自动 Officer、Officer 裁决、handoff、Officer `SETTLED→ARCHIVED` 与重建后路由继续、at-least-once 迟到通知）、以及本轮修掉的两个缺陷（review-only Officer 卡在 `CREATED`；第二个 Officer 的 `officer-ambiguous` 死锁）。含 C1–C6 verbatim JSON、Leader transcript、wake intent、ledger 摘录与单元/回归日志，`REPORT.md` 逐条标注 observed/inferred |
| `dev/agent-workflow/evidence/r141-trial-stdin-default-path/` | round 141 的 `grep` 默认路径修复证据（`stdin: 'ignore'` → `/dev/null`，commit `c5a13a079`）与本轮 blueprint revision 2 的 profile 编译实验 |
| `dev/agent-workflow/evidence/r138-issue830/` | round 138（`v0.3.0-trial.10`）的 issue #830 修复证据：最小 `toolBindings[]` + 真实 write ask lane 的 live E2E（31/31 检查：Worker confined `bash` 真实执行 + 磁盘 sentinel 读回、真实 Alpha.6 case leg、`team-review-wake` 路由/投递、pending 可见、Officer 真实 allow 与 deny 两臂）、同轮发现并修复的 wake-事实投影缺陷（组合测试红/绿）、安装期 preflight（含 Alpha.6 opt-in 与 `alpha6` 字段）、监听器证明、门禁输出，`REPORT.md` 逐条标注 observed/inferred |
| `dev/agent-workflow/evidence/r136-issue825/` | **本 tag** 的 issue #825 修复证据：创建期 Officer provisioning 的 live E2E（正控 22/22：boot-create 与 `handoff.create` 两个入口各自的真实 `inst-*` + 真实子会话 + 投影真实实例 + composition `alpha6`）、负控（配额使 Officer 无法 admit → `TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE` + 零耐久行）、host-free 单元/回归日志、监听器证明、门禁输出，`REPORT.md` 逐条标注 observed/inferred |
| `dev/agent-workflow/evidence/r135-issue828/` | round 135（`v0.3.0-trial.7`） 的 issue #828 修复证据：单元红/绿日志、admission 全 suite（170/170）、a5sf vitest（47/47）、安装 preflight、live E2E（30/30 检查）transcript 与 mock wire 记录、监听器证明、门禁输出，`REPORT.md` 逐条标注 observed/inferred |
| `dev/agent-workflow/evidence/r134-issue827/` | round 134（`v0.3.0-trial.6`）的 issue #827 修复证据：安装日志、生成的 profile 层与 diff、preflight 正控/负控输出、live E2E（22/22 检查）transcript 与 mock wire 记录、浏览器截图、门禁输出 |
| `dev/agent-workflow/evidence/r133-trial/` | round 133（`v0.3.0-trial.5`）的安装/`--dump-config`（两个 Team preset row 已注册）/非 3080 端口启动/SIGTERM/回滚逐条日志与门禁输出 |
| `dev/agent-workflow/evidence/r133-presets/` | 两个 Team preset 的规则/派生/漂移/正控/负控/typed-refusal 测试，三次 live boot 的 Member 目录与拒绝事实，`REPORT.md` |
| `dev/agent-workflow/evidence/r131-trial/` | round 131（`v0.3.0-trial.4`）的安装/启动/回滚日志、v5 蓝图的真实 parser 接受行、`centre-config.ts` 的 Alpha.6 运行时后果证明（v5 enabled / v4 refused）、门禁输出；保留为历史 |
| `dev/agent-workflow/evidence/r130-trial/` | round 130（`v0.3.0-trial.3`）的安装/`--dump-config`/非 3080 端口启动/SIGTERM/回滚逐条日志，`ci-pr-gate --full --census-captures 2` 的 PASS，以及**三个真实 evaluator** 对 RC-only 声明做的真值表（rc.2/rc.5 两个 evaluator 自报 `ADMITTED`；alpha.3 的 evaluator 对自身版本 `REFUSED`，无 exemption） |
| `dev/agent-workflow/evidence/r129-trial/` | round 129（`v0.3.0-trial.2`）的历史安装/启动/回滚日志与当时的三代真值表；保留为历史，不追改 |
| `dev/agent-workflow/evidence/host-alpha-round129/` | 第三个 pinned 宿主的 provisioning 配方与十个校验门（`PROVISIONING.md`）、21 行 drift 表（`DRIFT-TABLE.md`）、三宿主实测矩阵 + 每条红的分类（`MEASUREMENTS.md`） |
| `dev/agent-workflow/evidence/ute-a1/RC5-TEST-MATRIX.md` | rc.2 / rc.5 历史矩阵原文保留，round-129 横幅指向 alpha.3 的三代对比；没有被追改 |
| `dev/agent-workflow/evidence/ute-a1/CANDIDATE-REPORT.md` | trial ≠ release 的状态面：`0.3.0-trial.4` 的声明、安装命令、RC-line 兼容声明 |

tag 本身打在包含全部产品/测试/文档/证据改动的提交上：`git rev-parse v0.3.0-trial.25^{commit}` 给出确切
SHA（本文件与 `r136-issue825/` / `r138-issue830/` 都在 tag 提交内，因此不在正文里复写 SHA）；该 tag 之后只允许追加 settlement
注释与只追加日志，产品树不再变化。
