# 真实浏览器试用 · trial `v0.3.0-trial.49`（轮次 r20261207170000）

- 时间：2026-12-07 17:00–17:4x（本机 +08:00）
- 试用标签：`v0.3.0-trial.49`；安装来源 = 真实远端 `github:`（见 `logs/install.log`）
- 安装校验：lockfile 40-hex `bb1addc8a9dee5d22d32331d2483c59f475aa7d4` = `git rev-parse v0.3.0-trial.49^{commit}`
  = 标签 peel `bb1addc8a`；parent `f54d7ad27`。`.48`（peel `3f7fa25eb`）本轮**未**安装。
- 宿主：`tests/deepseek-harness-next`（0.2.2-rc.5 @ `9c2670d3`）；试过 `tests/deepseek-harness-test-use`（rc.2）：
  能 boot（`dsh web: http://127.0.0.1:3187/?token=<redacted>`，GET / = 401），但试用 profile 预检直接拒绝：
  `TRIAL-PROFILE-PREFLIGHT: FAIL — unsupported trial host` / `TRIAL-HOST-UNSUPPORTED version=0.2.0-rc.2 supported=0.2.2-rc.5`
  （原文见 `logs/install-rc2-refused.log`、`logs/install-rc2-plugin.log`）。
- DSH_HOME：`tests/homes/r20261207170000-bsk/w2`；端口 3187；模式 团队对话 → 团队 tab 治理介入。
- 蓝图 `trial-team` rev 4，preset `a5sf-governed-member`，`reviewRouting.enabled: true`，`whenOfficerUnavailable: hold`。

## A — 首次启动 / GUI

- A1 首次启动有「预览版说明」对话框，唯一按钮 `继续`；点掉后进入首页（`探索未至之境`，composer
  `描述你想要构建的内容`，`打开侧边栏`）。
- A2 首页正常，无空白、无卡死。

## B — 创建团队（蓝图 + 初始工作）

- 打开「新建团队」一次成功（本轮未复现上轮的首点 flake）。
- 对话框默认值：蓝图下拉 `""="选择蓝图…"* | trial-team="trial-team (rev 4)"`；preset 默认仍是 `standard`
  （#866 仍存在：默认 preset 不是 `a5sf-governed-member`）；**本轮 `.49` 对话框仍没有团队名称输入框**。
- 未选蓝图时：`创建团队 [disabled]` + 说明「先选择一个团队蓝图：选定后会自动运行兼容性检查，创建按钮才会启用。」（E3 PASS）
- 选择 `trial-team` 后创建成功，Leader 自述：
  「当前团队成员共 2 个：Leader（inst-leader，即我本人）与 Officer（inst-18azgw51u3tq，模板 officer，生命周期 CREATED）」，
  状态行「团队已创建：当前对话就是团队根会话…」。

## C — Leader → `team_delegate` → 审批 allow/deny → 收集

- C-positive：委派 Worker `inst-1blqfft0v041` 执行 `pwd`，`requestToken=lead-delegate-pwd-t4`（异步），
  Worker 实际返回
  `/home/armourpiercer/projects/dsh-agent-team/tests/homes/r20261207170000-bsk/w2/trial-workspace`，`[exit code: 0]`；
  Officer 自动放行（`ctrl-1abx9460zcrp970nrpzh01ih` / `case-0l8wsc50kudxys0yox6df1tt`，已完成 25 秒）。
- C-hold：Officer 归档后（SETTLED → ARCHIVED seq 14），下一次 follow-up（`ls -1ap .`）产生 hold
  `ctrl-1i11r7s0mcoarh1hlvfyy1yx` / `case-08k7kh20kwpq0r0p0kkjs0xh`，`reviewAuthority: "leader"`，计数 1；
  通知原文见 `logs/F-notices.txt`（F2 PASS）。
- C-allow：17:21:12 allow → 17:21:15 `活动结束`；Worker 报告 `ls -1ap .` 退出码 0，stdout 仅 `./` `../`。
- C-deny：17:25:27 deny → 17:25:30 `活动结束`；Worker 读到
  `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-1u1icyq0i9oo4v0rcvhss0ch" is deny; the call is refused`（E1 PASS）。

## D — 刷新 / 重开 / 宿主重启

- 页面刷新：对话、时间线、挂起待裁决卡片全部保留（PASS）。
- 宿主重启（17:29:16）：待裁决 `ctrl-03q4fsl1wmvaxi1oev8s31i9` 存活（PASS，`D3-after-restart`）。
- 重启后 allow（17:30:01）：决策落库、待裁决归 0，但**被挂起的 bash 调用永不恢复**，
  Worker 冻结在 seq 69 `tool/call bash ls -1ap .`（09:26:18Z 后无 `tool/result`），
  Leader `team_collect` 恒 `status=running, admittedSequence=29`，界面仍 `Worker · 1 已激活`、无 `活动结束`、无任何提示（FAIL → #876）。
- 详见 `logs/D-persistence.txt`。

## E — 错误面

- deny：结构化错误 + control id，可读性好（PASS）。
- 重启后 allow：完全静默（FAIL，归 #876）。
- 未选蓝图就点创建：按钮禁用 + 原因说明（PASS）。
- `@/../../etc/passwd` 越界引用：未观察到任何提示（`fill` 可能未触发按键级 @ 交互），只记「未观察到」（`logs/E-error-surface.txt`）。

## F — 四个强制检查项

| 项 | 判定 | 依据 |
| --- | --- | --- |
| F1 #862(B) 徽章只出现「已激活」/「{n} 已激活」 | PASS | 本轮 VOM 中 `运行中`=0、`活跃`=0、`"Active"`=0；团队面板 `leader · 1 已激活` / `Officer · 0 已激活` / `Worker · 1 已激活`，dock `团队 1 已激活 · 1 待裁决` |
| F2 #861(a) hold 通知措辞 | PASS | `A Team review is ON HOLD — this is a NOTICE, not an approval request.` + `grants and refuses nothing by itself` + `hold:`/`reason:`/`tool:` |
| F3 #861(b) 每次 hold 人工裁决后恰好一条终态通知 | PASS | 3 次 hold ↔ 3 条 `team-review-hold-resolved`，一一对应无重复 |
| F4 #860 MCP 超时 | 未观察到 | 本轮成员未配置 MCP server，无 MCP 调用；未对 .48/.49 默认行为做推断 |

## 本轮最影响体验的三件事

1. **重启后允许遗留待裁决 = 成员变僵尸**（#876 第二次复现）：决策写着 allow、待裁决消失、界面一切正常
   （`Worker · 1 已激活`），但 bash 调用永不恢复、工作单元恒 running、没有 `活动结束`、没有任何错误提示。
   用户唯一能感知的线索是 Leader 自己在对话里刷 `still RUNNING`。这是本轮唯一 FAIL，也是 reopen 后最容易踩的路径。
2. **静默**：同一类"决策已生效"的路径，deny 会给出可读错误，allow 恢复失败却连一行提示都没有 —— 用户无从判断
   "它到底是还在跑，还是已经死了"。
3. **创建团队对话框仍是 `standard` 默认 preset 且没有团队名输入**（#866 复发）：选蓝图前创建按钮禁用是对的，
   但默认 preset 与试用推荐的 `a5sf-governed-member` 不一致，用户必须手动改，否则建出非治理成员。

## 缺陷与 issue 动作

| 动作 | 编号 | 说明 |
| --- | --- | --- |
| 评论（第二次复现） | **#876** | https://github.com/ArmourPiercer1/dsh-agent-team/issues/876#issuecomment-7477930958 |
| 未新开 | — | 本轮无新的独立用户可见缺陷；#866 复发病例已在既有 issue 覆盖，未重复开 |

F1–F4 无新增失败项，故未对 #860/#861/#862 追加评论（本轮三项 PASS、F4 未观察到）。

## 证据清单

- `logs/install-rc2-plugin.log`、`logs/install-rc2-refused.log`、`logs/install.log`、`logs/install-profile.log`
- `logs/host-boot.log`、`logs/host-restart.log`、`logs/D-persistence.txt`、`logs/E-error-surface.txt`、`logs/F-verdicts.txt`、`logs/F-notices.txt`
- `vom/`：A1、A2、B1–B3、C1、C3–C6、D0–D5、E1、E2
- `screens/`：同名 PNG
- `issues/`：本轮 issue 动作摘要
