# r20261207030000-bsk-trial — 真实浏览器试用报告（v0.3.0-trial.48）

独立试用会话，用户离线。目标：用真实浏览器把 `dsh-agent-team` 的 trial 用坏，把用户可见缺陷变成带证据的 issue。

## 0. 环境自证（全部为实测，不是假设）

| 项 | 实测值 |
| --- | --- |
| 仓库 | `/home/armourpiercer/projects/dsh-agent-team`（当前分支 `chore/closeout-status-20261112` @ `e4ed55dec`） |
| 实现 worktree | `.worktrees/vnext-a1-cut` @ `f8d26a214`（分支 `vnext/a1-cut`） |
| trial tag | `v0.3.0-trial.48` = `ad6059ffc`，peel `3f7fa25eb` |
| 测量宿主 A | `tests/deepseek-harness-test-use` = `0.2.0-rc.2` @ `639ed01539` |
| 测量宿主 B | `tests/deepseek-harness-next` = `0.2.2-rc.5` @ `9c2670d3bc` |
| 安装源 | `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48`（GitHub 可达，**未启用本地镜像**） |
| 安装耗时 | 24.4s / 24.1s / 28s / 30s（四个 home，pnpm v11.28.5，`+ dsh-agent-team 0.3.0-trial.48`） |
| 浏览器 | bsk `0.6.0`，一个 Chrome，`BSK_HOME=.artifacts/bsk/home`（沙箱内，未触碰 `~/.bsk`） |
| DSH_HOME | `tests/homes/r20261207030000-bsk/w{1,2,3,4}`（全部在工作区内） |
| 端口 | 3185(w1) / 3186(w2) / 3187(w3) / 3188(w4)；:3080 全程未触碰 |
| 模型 | `deepseek-official / deepseek-v4-flash`（推理 high），key 仅从仓库根 `.env` 进环境变量 |
| node | v24.21.0 |

四个 home 的 profile 预检全部 `PASS`（135 row/service pairs，`a5sf-governed-member` 选中，`ALPHA6: opted in`），
`docs/trial/install-trial-profile.sh` 输出 `TRIAL-PROFILE-WRITTEN` + `ALPHA6-OPT-IN: present`。

## 1. 一句话结论

**按文档在 `0.2.0-rc.2` 上装这个 tag，受治路径第一秒就死，而且死了以后 home 永久报废，界面还完全看不出来**（#857 / #858）；
rc.5 同 tag 正常。绕到非受治路径后，团队"能用了"，但"新建后到首条消息前"这段没有身份、刷新即不可达（#859）；
审批 allow/deny 依旧没有可走的路（#852 复核成立）。

## 2. A — 首次启动 / GUI

### A1 rc.2 + 受治 preset（w1，port 3185）

首启 `logs/host-boot.log`：

```
[dsh-agent-team] officer admission failed for root 'team-root' (template 'officer'):
  TEAM_RUNTIME_POLICY_RESOLUTION_FAILED — activation: child-session creation failed for member 'inst-0se2hmp1dfk5':
  TeamServiceInstallError: NETWORK_UNCONFINED_REALM: a5sfMemberPolicies.members[0].ceiling.network
  narrows the network axis (mode="deny"); the Member realm installs no web face, so the narrowing could not be enforced
[dsh-agent-team] bootstrap FAILED: TeamPluginError: review routing: the declared Officer 'officer' could not be admitted
  for root 'team-root' (TEAM_RUNTIME_POLICY_RESOLUTION_FAILED): ... 同上 ...
```

`--dump-config` 里 `dsh-agent-team` 的 web-transport 行：

| home / 宿主 | `a5sf-web-transport` 行数 |
| --- | --- |
| w1 rc.2 | **0** |
| w4 rc.2 | **0** |
| w3 rc.5 | **1** |

全新 home w4 独立复现同一错误（2/2，`inst-0se2hmp1dfk5` 连实例 id 都相同 —— 该 id 对同一蓝图是确定的）。

GUI 侧（同一 bricked home 第三次启动）：预览版说明弹窗 → 「继续」→ **首页空态完全正常**："探索未至之境"、`trial-workspace` / `标准模式`、输入框可用、`发送消息` [disabled]。
**没有 `region "团队"`、没有任何错误**。对照 w2 正常 home 的首页是有 `region "团队"` 的。
→ 证据：`vom/A2-rc2-bricked-gui.txt`、`screens/A2-rc2-bricked-gui.png`、`logs/host-boot3-w1-rc2.log`

### A2 rc.5 + 受治 preset（w3，port 3187）—— 同 tag 正常

`logs/host-boot-w3-rc5.log`：无 `bootstrap FAILED`，`remote mount: MOUNTED channel=/team-remote`，注册 2 个随包 skill。
耐久层 `logs/durable-summary-w3-rc5.txt`：

```
team_sessions: 1 rows    member_instances: 2 rows (inst-leader/leader, inst-0se2hmp1dfk5/officer)
operations: 1 rows       operation op-0a90hps0sqeuf30i98vsa1nm phase=COMMITTED type=provision-member-instance
```

**同一个 operation id、同一个实例 id**，在 rc.2 上停在 `PREPARED`，在 rc.5 上是 `COMMITTED`。这把失败点钉在了"网络面未能装配"这一层，而不是蓝图/配额/身份。

→ 已归档 issue：**#857**

## 3. B — 新建团队（蓝图 + 初始工作）

w2（rc.2，`standard` 非受治 preset，因为受治 preset 在 UI 里不可用）：`新建团队` 弹窗 `vom/B1-new-team-dialog.txt`：

- 工作区警告："当前没有登记任何工作区：团队会运行在运行时默认目录，且不会归入工作区（侧边栏显示为「未分组」，刷新后可能无法恢复对话）……"（行为与文案不符，前轮 #854）；
- 运行时预设下拉：`a5sf-governed-member（不可用：tool-web (dsh-agent-tea…` —— 被截断且无原因/无修复入口（前轮 #852，本轮复核仍成立）；
- 选 `my-team-bp-1 (rev 1)` 后兼容性通过、`创建团队` 启用，创建成功，回到首页并显示
  status："团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。"

点「团队」读到的产品自述（`vom/C1-team-panel.txt`）：

> 团队页在会话标题下方的标签栏里（对话 / 轨迹 / 团队）——点「团队」即可。**新团队还没有发出第一条指令时，标题栏不显示标签**，先在下面输入框发一条消息，标签栏出现后点「团队」。这里只显示摘要。

## 4. C — Leader 任务 → team_delegate → 审批 → team_collect

发一条普通消息后标题出现（`查询团队成员及 team_ 工具调用能力`），团队 tab 出现（`vom/C4-sent-5s.txt`）。
第二条任务为"用 `team_delegate` 新建并委派一个 worker 统计工作区 `.md` 数量（只读），出现审批要说清在哪点 allow，完成后 `team_collect` 取回"（`vom/C5-delegate-25s.txt`）：

- `team_list_templates` → leader / worker；`team_delegate`（worker, label `md-counter`, `async: true`）→ 新建 `inst-07b9irv0x5tm`；
- `team_collect`（`delegate-md-count-1`）第一次 `running`，收到 `[team-work-settled]` 后第二次 `succeeded`，`memberResult` 取回 **6592** 个 `.md`（Leader 用 `find` 独立复核一致）；
- **审批 allow/deny 完全没有机会发生**：Leader 自述"整个过程中没有出现任何审批请求：worker 的只读 glob / bash 调用都在已编译的 allow 通道内通过，`team_list_pending_control` 没有待决项"。

即 C 分支的 allow/deny 子项**无法在本轮执行**——这不是本会话偷懒，而是 #852 的现场：stock 试用没有可用的审批入口（受治 preset 禁用 + 默认蓝图无 ask 车道）。同样原因，本轮也无法验证"deny 之后的可观测反馈"。

## 5. D — 刷新 / 重开 / 重启持久性

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| 创建后立刻刷新（首条消息之前） | **团队消失**：首页空态、侧边栏 `tree "会话"` 只有 `工作区` + `新会话`，无团队条目；创建成功的 status 也没了 | `vom/C0-reopen.txt`、`vom/C2-sidebar.txt` |
| 有消息之后刷新 | 正常：标题、对话、团队 tab 都在 | `vom/D1-after-reload.txt` |
| 硬刷新（`reload --observation`） | 正常，团队时间线与成员组保留 | `vom/D2-hard-reload.txt` |
| 宿主重启（同 home 再起） | 正常：`md-counter` 时间线、`leader · 1 活跃`、治理段都在；再发一条"确认 `team_list_members` 还能不能调用"→ `executed`，当前 2 个成员，`inst-07b9irv0x5tm` durable 为 `SETTLED` | `vom/D3-after-host-restart.txt`、`vom/D4-after-restart-message.txt` |

→ 前轮 #826（重启后 Leader 丢 15 个 `team_*` 工具）**本轮未复现**；本轮复现的是更靠前的一段：#859。
→ 已归档 issue：**#859**（创建后 / 首条消息前的身份缺失与刷新不可达）

## 6. E — 错误面（部分完成）

本轮实际触到并记录的用户可见错误面：

1. **受治 boot 失败**：终端里是 `NETWORK_UNCONFINED_REALM` + 长栈，**界面上零信息**（见 A1 截图）；
2. **home 报废**：第二次启动 `SessionAlreadyExistsError` + `REMEDY`（"从备份恢复或换空 home"），界面上同样零信息；
3. **受治 preset 在 UI 里禁用**：下拉项文案被截断成 `a5sf-governed-member（不可用：tool-web (dsh-agent-tea…`，没有展开原因、没有修复指引；
4. **`以普通模式打开` 是空操作**：点击后 DOM 只多出一行 `StaticText "普通模式"`，没有模式切换、没有提示、没有可观察的状态变化（`vom/E3-normal-mode.txt`）。

**未做**：本轮没有构造越界写入 / 非法参数请求（E 的"out-of-bounds / bad input"子项未执行）。
原因：受治路径在 rc.2 上根本起不来，而在非受治 `standard` preset 上没有可用的 lane 语义可以"越界"；
在 rc.5 上起得来但没有走 GUI 交互。此项留作下一轮（需要 rc.5 + 受治 + GUI 全链路）。

辅助观察（不计入缺陷）：`创建成员实例` 弹窗 `vom/E1-create-member-dialog.txt` 在未填标签时 `创建` [disabled]；
填 `ui-probe-1` 后创建成功，时间线出现 `ui-probe-1`，成员组出现 `已创建 暂无动作`（`vom/E2-member-created.txt`）。

## 7. 观察 vs 推断

**观察（可直接复核）**

- rc.2 受治首启必失败（2/2），rc.5 同 tag 成功（1/1）；两者 `--dump-config` 的 web-transport 行数 0 vs 1。
- 同一 operation id / instance id：rc.2 `PREPARED`，rc.5 `COMMITTED`。
- 失败后的 home：`team_sessions 0 / member_instances 0 / session_bindings 0`，但 anchor `team-root/session.v4.jsonl.zstd` 已存在；此后每次启动 `SessionAlreadyExistsError`。
- bricked home 的 GUI 与正常 home 的唯一差别是缺 `region "团队"`。
- 创建后、首条消息前刷新 → 团队不在会话列表；产品文案自己承认"标题栏不显示标签"。
- 委派流程无任何 pending control。

**推断（未证，明确标注）**

- rc.2 的 bundle 装载器对 `a5sf-web-transport` 行（config 顶层是 `!!js` 表达式）做了**静默丢弃**，而不是报错；rc.5 保留。未去读装载器实现验证。
- "网络面未装配 → `ceiling.network: deny` 无法执行 → 准入拒绝"这条因果链来自 `product-assembly.js` 里的分支判断与错误文案一致，但没有插桩拿到栈（本轮不允许改产品源码）。
- 首条消息前团队不可见，很可能是"会话列表只列有 turn 的会话"，团队身份挂在该会话的标题/标签上；未验证 UI 数据源。

## 8. 偏差披露

1. **GitHub 可达**，安装全程直连 `github:` 规格，未使用本地 bare mirror → 无需披露镜像偏差。
2. **rc.2 受治路径不可用**，因此 B/C/D/E 的 GUI 交互全部落在 w2（rc.2 + `standard` 非受治 preset）上；受治语义在 rc.2 上只有"boot 失败"这一条可观测事实，在 rc.5 上只有"boot 成功 + durable 正确"这一条。跨宿主拼起来看是本轮的局限，已在各节标注。
3. **审批 allow/deny 未执行**（见 §4），这是 #852 的直接后果。
4. **E 的越界/非法输入子项未执行**（见 §6）。
5. **worktree 有并发写入**：`.worktrees/vnext-a1-cut` 在本轮进行中（03:10–03:27）出现**非本会话**的未提交改动（`packages/client/src/ui/*`、`packages/client/src/plugin/team-mount-core.ts`、`docs/TRIAL-GUIDE.md`、`docs/trial/trial-team.v5.yaml`、`SESSION_ROUTER_LOG.md`）。本会话未编辑任何产品源码；所有测量用的是**从 tag 安装的产物**（`profiles/web/node_modules/dsh-agent-team`），与 worktree 脏状态无关。证据提交只带本目录 pathspec。
6. **w4 首启用了 `timeout 12`**（exit 124），宿主被超时结束；bootstrap 失败文本在此之前已完整输出。
7. **B2→B3 的弹窗状态不可靠**：B2（已选 `my-team-bp-1`、兼容性 ✓ 就绪、创建可点）之后，B3 快照里蓝图退回「选择蓝图…」、兼容性回到"先选择一个团队蓝图"、创建按钮 disabled，而同一次填写的初始任务文本还在。两次快照属于不同的 bsk session（daemon 在调用之间被杀），无法区分"填初始任务导致选择被重置"与"弹窗被重开"，因此只作为可疑现象记录，未开 issue。
8. **`bsk` daemon 在每次 bash 调用结束时被杀**，所以每个浏览器动作块都必须 open→sync→act→sync 在同一调用内完成，并在每次 sync 后重新解析 `@eN`（本轮因此踩过一次 ref 漂移，点到"设置"）。

## 9. 本轮最影响体验的三件事

1. **rc.2 上按文档装完，受治试用从 boot 就不可用**，而文档/`engines.dsh` 说 rc.2 受支持；GUI 还一切正常，用户不知道该怀疑什么。（#857）
2. **一次失败 = 一个报废的 home**：重启只会得到 `SessionAlreadyExistsError`，唯一出路是丢掉整个 `DSH_HOME`；`REMEDY` 建议的"从备份恢复"对首次启动的用户不存在。（#858）
3. **新建团队后到首条消息之前，团队在界面上没有身份**，刷新即不可达，只剩一个空首页和侧边栏的 `新会话`。（#859）

（第 4 名：`以普通模式打开` 点击后只是多出一行静态文字 `普通模式`，看起来像坏了。）

## 10. 本轮产出的 issue

| issue | 标题 | 状态 |
| --- | --- | --- |
| [#857](https://github.com/ArmourPiercer1/dsh-agent-team/issues/857) | 0.2.0-rc.2 上按 TRIAL-GUIDE §4 装 v0.3.0-trial.48：受治 boot 的 Officer 准入必失败 `NETWORK_UNCONFINED_REALM`（`--dump-config` 里 `a5sf-web-transport` 行整行缺失），rc.5 同 tag 正常 | 新建 |
| [#858](https://github.com/ArmourPiercer1/dsh-agent-team/issues/858) | 受治 boot 失败后同一 `DSH_HOME` 永久不可再用：`team_domain` 里没有任何 team_session/member，但 anchor 会话 `team-root` 已落盘 → 之后每次启动 `SessionAlreadyExistsError`（只能丢弃整个 home） | 新建 |
| [#859](https://github.com/ArmourPiercer1/dsh-agent-team/issues/859) | 新建团队后、首条消息之前，团队在界面上没有身份：刷新后只剩空首页「探索未至之境」，侧边栏显示「新会话」，团队会话不在列表里 | 新建 |

去重核对：开着的 #838（rc.5 + trial.25 的 `internal error`）、#827（缺 `terminals`）、#844（PREPARED 残迹）、#831（anchor 缺失）、#834（创建过程反馈）、#832（死胡同）、#854（工作区警告）均已在 issue 正文里逐条写明差异，未重复开单。
已有 issue 复核（未新开，已在该 issue 下留 comment）：**#852** 受治 preset 在 UI 里禁用、审批路径缺失（本轮委派全程无 pending control）；**#854** 「无工作区」警告与实际自动归入不符。
**#851 本轮未复测**：初始任务字段确实填了文本（`vom/B3-filled.txt`），但同一快照里蓝图选择回落到空、创建按钮回到 disabled，且最终对话里没有出现初始任务消息——无法确认创建请求是否携带了 initial work，故不下结论（见 §8 偏差 8）。

## 11. 铁律核对

- 未修改任何产品源码（`packages/`、`apps/` 零改动；worktree 里的脏文件来自并发写入者，已在 §8.5 披露并排除在提交外）。
- PR #822 保持 DRAFT，未触碰；未 merge / release / deploy。
- `CORE PATCH BUDGET = 0`：未 patch upstream，未向 `tests/deepseek-harness-*` 写任何文件。
- `:3080` 与 `~/.dsh`、`~/.bsk` 全程未触碰；所有 home / BSK_HOME 都在仓库工作区内。
- API key 只经环境变量传递，未出现在 argv、未落盘到证据；日志里的 `token=` 已统一脱敏为 `token=<redacted>`（复核：证据目录 `grep -rE 'token=[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9]{10,}'` 无命中）。
- 未 push；证据只提交到 `vnext/a1-cut`。

## 12. Teardown

见 `teardown.json`。摘要：

- 四个宿主（3185/3186/3187/3188）全部 kill，`ss -ltn` 复核 **3185–3188 全部 0 监听**；`:3080` 前后都在监听，未触碰。
- `bsk close` 执行完毕（`[closed session=none]`，close 时 session 列表已空）；复核 **无 chromium 进程残留、无 bsk daemon 残留**。
- 证据目录：`REPORT.md`、`teardown.json`、`vom/`(22)、`screens/`(11)、`logs/`(17)、`issues/`(3)。
