# 真实浏览器试用 · trial `v0.3.0-trial.49`（轮次 r20261207190000）

- 时间：2026-12-07 19:00–19:3x（本机 +08:00）
- 试用标签：`v0.3.0-trial.49`；安装来源 = **真实远端 `github:`**（codeload tarball，非本地镜像）
- 安装校验：`pnpm-lock.yaml` 里 `dsh-agent-team@https://codeload.github.com/…/tar.gz/bb1addc8a9dee5d22d32331d2483c59f475aa7d4`，
  40-hex = `git rev-parse v0.3.0-trial.49^{commit}` = `bb1addc8a`，父 `f54d7ad27`；`.48`（peel `3f7fa25eb`）未安装。
- 宿主：`tests/deepseek-harness-next` **0.2.2-rc.5 @ `9c2670d3`**
  （`tests/deepseek-harness-test-use` 是 rc.2，直接受 pre-flight `TRIAL-HOST-UNSUPPORTED version=0.2.0-rc.2 supported=0.2.2-rc.5`
  拒绝，与上一轮记录一致，本轮未重复踩）。
- DSH_HOME：`tests/homes/r20261207190000-bsk/w1`（全新、零状态）；端口 3188；团队 tab + 治理介入。
- 蓝图 `trial-team` rev 4，preset `a5sf-governed-member`，`reviewRouting.enabled: true`，`whenOfficerUnavailable: hold`。
- 受治层脚本用 **tag 字节**（`git show v0.3.0-trial.49:docs/trial/…`，sha256
  `d88447badb64…` / `500912846067…`），不是工作树里被别人改过的副本。

## 安装段（含环境偏差披露）

1. 第一次尝试失败：`[ERR_SQLITE_ERROR] unable to open database file` —— 沙箱把 `~/.local/share/pnpm` 置为只读，
   pnpm store 打不开；而 dsh 打印的补救提示是 allowBuilds（与真实原因无关）→ 记为 **E1**，并新开 issue **#883**。
2. 第二次尝试用 `npm_config_store_dir` 无效（pnpm 11 只认 `pnpm_` 前缀，`pnpm store path` 实测证明）；
3. 第三次用 `pnpm_config_store_dir=$HOME/.pnpm-store` → `+ dsh-agent-team 0.3.0-trial.49`，`Done in 33.1s`（`logs/install.log`）。
4. `install-trial-profile.sh`（tag 字节）→ `TRIAL-PROFILE-PREFLIGHT: PASS (135 row/service pairs, … selected: a5sf-governed-member)`、
   `ALPHA6-OPT-IN: present`、`TRIAL-WORKSPACE-REGISTRY: registered f929491f-7739-4f01-ba85-2cfaf7ba8b06`（`logs/install-profile.log`）。
- 披露：store 路径改到 home 内是**本轮环境偏差**（只读 fs），与 tag/安装来源无关；安装来源本身是真实远端。

## A — 首次启动 / GUI

- A1：首次打开有「预览版说明」对话框，按钮 `继续`（`vom/A1-first-boot.txt`，`screens/A1-first-boot.png`）。
- A2：点掉后首页正常：`探索未至之境`、composer `描述你想要构建的内容, / 调用指令, @ 文件或对话`、`打开侧边栏`、`标准模式`、
  `访问模式，当前：工作区内修改`、模型 `DeepSeek-V4.1-Flash`（`vom/A2-home.txt`）。
- 无空白、无报错。

## B — 新建团队

- 「新建团队」对话框首次点击即打开（`vom/B1-dialog-defaults.txt`）：
  - `默认工作区` combobox 已列出 `trial-workspace`（id `f929491f-…`）；
  - `运行时预设` 默认 `standard`（**#866 仍存在**：默认不是团队推荐 preset；选项里含 `a5sf-governed-member`）；
  - `初始任务（可选）` textbox 存在；**仍无团队名称字段**；
  - 未选蓝图时 `创建团队 [disabled]` + `status 兼容性 先选择一个团队蓝图：选定后会自动运行兼容性检查，创建按钮才会启用。`
- 选择 `trial-team` + `a5sf-governed-member` + 初始任务后创建成功（`vom/B3-created.txt`）：
  Leader 首答「当前团队共有 2 个成员实例：leader（我）与 Officer（inst-14vgo8x0huxc，lifecycle=CREATED）…」，
  状态行「团队已创建：当前对话就是团队根会话…」。

## C — 委派 / 审批 / 收集

- C-positive：`team_create_member(worker)` → Worker `inst-069pv7r18vlx`；`team_delegate` `pwd`（异步 `tok-delegate-pwd-1`）：
  Officer 自动 allow（`ctrl-1mvbxmh1h1mdqa1hfy4870nt` / `case-0wt5iir0t7ihyo0igu10t1rp`），
  `team_collect` succeeded，结果表：`pwd` = `…/w1/trial-workspace`，退出码 `0`（`vom/C1b-after-turn.txt`）。
- C-hold：归档 Officer 后 follow-up `ls -1ap .` → hold `ctrl-18bz9h90ctl6qy0is4gar1io`（`officer-availability-unconfirmed`），
  UI `1 项待裁决`（`vom/C3-hold-notice.txt`），通知措辞见 F2。
- C-allow：19:14:46 人工「允许」→ 19:14:48 `活动结束`，`tok-followup-ls-1` 退出码 0、输出 `./ ../`
  （`vom/C5-after-allow.txt`、`vom/C6b-chat-result.txt`）。**不重启的 allow 路径正常**。
- 本轮未记录 deny 用例（上一轮 15:00 已有原文）。

## D — 刷新 / 重启

- 刷新（`reload`）：状态完整保留（长度 9999，`活动结束`=2，`控制裁决`=2）。
- 宿主重启（19:20:35，`UTE2-WRITER-LOCK reclaimed previousPid=2`）：pending `ctrl-1rzsvgy0fnpgpj03lofx00oi` 存活（PASS）。
- 重启后 19:22:03 人工 allow → `19:22:03 控制裁决 Worker allow 允许`，`项待裁决` 归 0，但 **`活动结束` 不增加**，
  Worker 仍 `已激活`，无提示；Worker transcript 停在 seq 52 `tool/call bash {"command":"pwd"}`（11:19:39Z 后无 `tool/result`），
  Leader `team_collect` 在 11:22:05Z / 11:23:08Z 仍 `status: running, admittedSequence: 22` → **#876 第三次复现**（FAIL）。
- 详见 `logs/D-persistence.txt`。

## E — 错误面

- E1 安装失败：真实原因 sqlite，提示却是 allowBuilds（新 issue **#883**）。
- E2 `@/../../etc/passwd` 越界引用：未观察到任何提示（`vom/E2-oob-input.txt`）。
- E3 未选蓝图创建：按钮禁用 + 原因说明（PASS）。
- E4 重启后 allow：完全静默（归 #876）。
- 详见 `logs/E-error-surface.txt`。

## F — 四个强制检查项

| 项 | 判定 | 依据（observed 原文） |
| --- | --- | --- |
| F1 #862(B) 徽章只出现「已激活」/「{n} 已激活」 | PASS | `Worker · 1 已激活`、`Officer · 0 已激活`、`已激活 暂无动作`、dock `团队 1 已激活`；`运行中`=0、`活跃`=0、`"Active"`=0（C3/C4/D5） |
| F2 #861(a) hold 通知措辞 | PASS | `ON HOLD — this is a NOTICE, not an approval request.` + `grants and refuses nothing by itself` + `hold:`/`reason:` + human `team_resolve_control` 合法终态 |
| F3 #861(b) 每次 hold 人工裁决后恰好一条终态通知 | PASS | 2 次 hold ↔ 2 条 `team-review-hold-resolved`（各含 decision/decider/sequence/time） |
| F4 #860 MCP 超时 | 未观察到 | 本轮无 MCP server/无 MCP 调用；未推断 .48/.49 默认行为 |

## 本轮最影响体验的三件事

1. **重启后允许遗留待裁决，成员变僵尸**（#876 第三次复现）：决策写 allow、pending 消失、界面仍 `已激活`，
   而挂起的 `bash pwd` 永不恢复；同一轮里"不重启 allow"2 秒内就 `活动结束`，对照极其鲜明。
   用户离开一小时回来点「允许」，看到的是"成功"和一个永远不干活的成员。
2. **安装失败给出错误的补救指引**（#883）：真实是 pnpm store 不可写，dsh 却让用户去改 allowBuilds；
   试用者按提示改永远不会成功，等于"装不上还不知道为什么"。
3. **过期的 hold 通知**（#882）：人类已 allow、命令已跑完 8 秒后，`ON HOLD` 通知才送到 Leader，
   Leader 花一整轮解释"无需任何操作"；时间线上留一条与现状矛盾的 ON HOLD。

## 缺陷与 issue 动作

| 动作 | 编号 | 链接 | 说明 |
| --- | --- | --- | --- |
| 评论（第三次复现） | #876 | https://github.com/ArmourPiercer1/dsh-agent-team/issues/876#issuecomment-7480512836 | 重启后 allow 不恢复；本轮补了"不重启 allow 正常"对照组 |
| 新建 | #882 | https://github.com/ArmourPiercer1/dsh-agent-team/issues/882 | hold 通知在人工裁决之后才送达，Leader 把已放行的 hold 当待处理事件 |
| 新建 | #883 | https://github.com/ArmourPiercer1/dsh-agent-team/issues/883 | 安装失败真实原因是 pnpm store SQLite 不可写，dsh 无条件提示改 allowBuilds（错误指引） |

F1/F2/F3 PASS、F4 未观察到 → 未对 #860/#861/#862 追加评论。

## 证据清单

- `logs/install.log`、`logs/install-attempt1-sqlite.log`、`logs/install-profile.log`
- `logs/host-boot.log`、`logs/host-restart.log`、`logs/D-persistence.txt`、`logs/E-error-surface.txt`、
  `logs/F-verdicts.txt`、`logs/F-notices.txt`
- `vom/`：A1、A2、B1、B3、C1、C1b、C3、C4、C5、C6、C6b、C7、D1、D2、D3、D4、D5、E2
- `screens/`：同名 PNG
- `issues/issue-actions.md`
- `teardown.json`
