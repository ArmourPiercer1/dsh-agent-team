# 真实浏览器试用 · trial `v0.3.0-trial.49`（轮次 r20261207210000）

- 时间：2026-12-07 21:00–21:2x（本机 +08:00 = UTC 13:00–13:2x）
- 试用标签：`v0.3.0-trial.49`；安装来源 = **真实远端 `github:`**
  （`plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.49'`，codeload tarball，非本地镜像）
- 安装校验：锁定 `…/tar.gz/bb1addc8a9dee5d22d32331d2483c59f475aa7d4`，
  40-hex = `git rev-parse v0.3.0-trial.49^{commit}` = `bb1addc8a`，父 `f54d7ad27`；`.48`（peel `3f7fa25eb`）未安装。
- 宿主：`tests/deepseek-harness-next` **0.2.2-rc.5 @ `9c2670d3`**（`tests/deepseek-harness-test-use` 为 rc.2，
  受 pre-flight `TRIAL-HOST-UNSUPPORTED version=0.2.0-rc.2 supported=0.2.2-rc.5` 拒绝，本轮直接选 rc.5）。
- DSH_HOME：`tests/homes/r20261207210000-bsk/w1`（全新、零状态）；端口 **3189**；团队 tab + 治理介入。
- 蓝图 `trial-team` rev 4，preset `a5sf-governed-member`，`reviewRouting.enabled: true`，`whenOfficerUnavailable: hold`。
- 受治层脚本用 **tag 字节**（`git show v0.3.0-trial.49:docs/trial/…`，sha256 `d88447ba…` / `500912846067…`），
  tagsrc 物化在仓库内 `.artifacts/r20261207210000/tagsrc/`（否则 `yaml` 解析不到、preflight 判缺失）。

## 安装段（含环境偏差披露）

- `pnpm_config_store_dir=$HOME/.pnpm-store`（沙箱把 `~/.local/share/pnpm` 置为只读；`npm_config_store_dir` 在 pnpm 11 无效）→
  `+ dsh-agent-team 0.3.0-trial.49`，`Done in 28.3s using pnpm v11.28.5`（`logs/install.log`）。
- `install-trial-profile.sh`（tag 字节）→ `TRIAL-PROFILE-PREFLIGHT: {"verdict":"PASS",…,"checkedRows":135,"missing":[],"warnings":[]}`、
  `selectedPresets:["a5sf-governed-member"]`、`ALPHA6: opted in`、
  `TRIAL-WORKSPACE-REGISTRY: registered 23f02ac1-2331-4a07-a205-47bd9a836b39`（`logs/install-profile.log`）。
- 偏差披露：store 路径落到 home 内属于**沙箱只读环境**偏差，与 tag/安装来源无关；安装来源仍是真实远端。
- 首启：`dsh web: http://127.0.0.1:3189/?token=…`、`MOUNTED channel=/team-remote`（`logs/host-boot.log`）。

## A — 首次启动 / GUI

- A1：首次打开有「预览版说明」对话框，按钮 `继续`（`vom/A1-first-boot.txt`，`screens/A1-first-boot.png`）。
- A2：点掉后首页正常：`探索未至之境`、composer `描述你想要构建的内容, / 调用指令, @ 文件或对话`、`打开侧边栏`、`标准模式`、
  `访问模式，当前：工作区内修改`、模型 `DeepSeek-V4.1-Flash`（`vom/A2-home.txt`）。
- 无空白、无报错。

## B — 新建团队

- 「新建团队」首次点击即打开（`vom/B1-dialog-defaults.txt`）：
  - `@e25 combobox "团队蓝图" [options: ""="选择蓝图…"* | trial-team="trial-team (rev 4)"]`
  - `@e27 combobox "默认工作区" ="23f02ac1-…" [options: … "trial-workspace"*]`（自动选中，好）
  - `@e28 combobox "运行时预设" ="standard"`（**#866 仍在**：默认不是团队推荐 preset；选项中含 `a5sf-governed-member`）
  - `@e29 textbox "初始任务（可选）"`；**仍无团队名称字段**
  - 未选蓝图时 `@e30 button "创建团队" [disabled]` + `status 兼容性 先选择一个团队蓝图：选定后会自动运行兼容性检查，创建按钮才会启用。`
- 选 `trial-team` + `a5sf-governed-member` + 初始任务（`先用一句话报告当前团队成员数，然后等我下一步指令。`）→ 创建成功（`vom/B3-created.txt`）。
  Leader 首答：`当前团队共 2 名成员：leader（我）与 Officer（模板 officer ，状态 CREATED，尚未派活）。`
- 创建后无卡顿、无 4xx 提示。

## C — Leader → team_delegate → 审批 → 收集

1. Leader 按初始任务建 Worker：`inst-0693ahr1vos7`（模板 `worker`，childSession `session-team-child-a81e507ad01f2f5ad7f2683ebd75f11f`）。
2. `team_delegate` 派 `pwd`：Worker 回报绝对路径 `…/w1/trial-workspace`、`退出码 0`；Leader 复述该 shell 调用经控制面审查
   `control id ctrl-0a5181g0i7nvud0lstzei1gq`，由 **Officer** 以 allow 裁决（人未介入）（`vom/C1b-after-turn.txt`）。
3. 接着派 `ls -1ap .` 触发 Officer 不可用 → hold：`ctrl-15jm94y0y1k85v09impvw15t`，
   通知正文 `A Team review is ON HOLD — this is a NOTICE, not an approval request.`（`vom/C3-hold-notice.txt`）。
4. 治理介入面板出现待裁决卡（`vom/C4-governance-before.txt`），人工点「允许」→ 13:08:07 落账，
   Worker 21:08:09 回「活动结束」，通知 `[team-work-settled requestToken=followup-ls-872c78b9-1]` 13:08:29 到达（`vom/C5-*`、`vom/C6-*`）。
- 判定：委派 → hold → 人工 allow → 收集，**不重启路径** 完整可用（本轮的主要对照基线）。

## D — 刷新 / 重启

详见 `logs/D-persistence.txt`：
- 刷新后待裁决项保留（D1）；重启前 hold `ctrl-0v424xv1p2dz1m1cifi4510x`（D2）；
- 宿主重启 `UTE2-WRITER-LOCK reclaimed previousPid=2 … at=2026-12-07T13:10:32.632Z`（`logs/host-restart.log`）后，
  同一 requestId 的待裁决仍在、可点（D3）；
- 人工 allow 于 **13:11:51** 落账（`decisionSequence 26`），待裁决归 0（D4）——
  但 **`活动结束` 不再出现**，Worker 徽章仍 `已激活`（D5，13:13–13:16 连续观察）。

## E — 错误面

详见 `logs/E-error-surface.txt`：
- 越界 `@` 引用 `@/../../etc/passwd` 被 composer 静默接受并渲染成 chip（`@e197/@e198 button "@/../../etc/passwd"`），
  无红字、无解释、无阻断；切 tab 后仍原样保留 —— 用户读到的错误信息 = **零**。
- 对照：未选蓝图时按钮禁用且写明原因，说明产品并非没有「说明原因」的能力，只是越界输入路径没接上。

## F — 四个强制检查项

| 项 | 裁决 | 关键观察 |
|---|---|---|
| F1 #862(B) 成员徽章只用 `已激活`/`{n} 已激活` | **PASS** | `团队 1 已激活`、`已激活 暂无动作 [ctx: Worker · 1 已激活]`；`活跃`/`Active`/`in progress` 0 处；`运行中` 仅出现在会话内命令卡（`button "运行中 运行命令 …"`），非成员状态面 |
| F2 #861(a) hold 通知措辞 | **PASS** | `A Team review is ON HOLD — this is a NOTICE, not an approval request.` + `No reviewer was chosen (no Officer wake, no Leader fallback)` |
| F3 #861(b) 每次 hold 恰一条终态通知 | **PASS** | hold 2 条 / hold-resolved 2 条（1:1）：13:07:33→13:08:07、13:09:52→13:11:51；无重复 |
| F4 #860 MCP 超时 | **未观察到** | 本轮未接 MCP server、无 MCP 工具调用，界面上没有任何超时文案；不臆造 15s |

（完整原文见 `logs/F-verdicts.txt`，通知时间序见 `logs/F-notices.txt`。）

## 本轮最影响体验的三件事

1. **重启后人工放行，团队永久停在 `已激活`（#876，第 4 次复现）**：13:11:51 allow 落账、待裁决归 0，
   但 4 分半后 `followup-pwd-872c78b9-2` 仍 `status:"running"`，Worker 子会话尾部是 `tool/call bash pwd` 且**没有结果行**，
   没有 `活动结束`、没有 `[team-work-settled]`。用户侧表现就是「我批准了，但什么都没发生」，且没有任何可点的恢复入口。
   本轮新增对照：**同一团队不重启时** allow 后 22s 就 settled —— 说明缺陷绑定在「重启 + 恢复」这条路径上，不是通用的审批后卡死。
2. **越界 `@` 引用零反馈**：`@/../../etc/passwd` 被当成合法 chip 收下，用户得不到「不可用/超出工作区」的任何字。
   对比未选蓝图的明确禁用文案，错误面一致性很差。
3. **新建团队默认 preset 仍是 `standard`（#866）**：团队蓝图 `trial-team` 明确要求 `a5sf-governed-member`，
   默认值却把用户放到一个未受治理的 preset 上；用户必须自己知道要改，否则「治理试用」从创建那一刻就名不副实。

## 缺陷与 issue 动作

见 `issues/issue-actions.md`：
- **#876**：追加第 4 次复现评论（含不重启对照组 + Worker 冻结 seq 51 证据）。
- **#866**：复现但不重复开单。
- **#882**：本轮**未复现**（hold 通知均早于决策，13:11:51 allow 后无过期 hold 通知），不评论。
- 未新开 issue（无新增用户可见 + 可归因缺陷）。

## 证据清单

- `vom/`：A1、A2、B1、B2、B3、C1、C1b、C3、C4、C5、C6、D1、D2、D3、D4、D5、E2、E3、E4、E5（20 份）
- `screens/`：与 VOM 同名的 20 张截图
- `logs/`：`install.log`、`install-profile.log`、`host-boot.log`、`host-restart.log`、
  `D-persistence.txt`、`E-error-surface.txt`、`F-verdicts.txt`、`F-notices.txt`
- `issues/issue-actions.md`、`teardown.json`
