# 真实浏览器试用报告 · r20261207230000

- 轮次：2026-12-07 23:00 (+08:00) 定时试用
- 试用对象：`dsh-agent-team` tag **`v0.3.0-trial.49`**（peel `bb1addc8a9dee5d22d32331d2483c59f475aa7d4`，parent `f54d7ad27`）
- 宿主：`tests/deepseek-harness-next` = DSH **0.2.2-rc.5** @ `9c2670d3`，端口 **3190**，全新 `DSH_HOME=tests/homes/r20261207230000-bsk/w1`
- 安装来源：**真实远端 tarball**（codeload），非本地工作树
- 证据：本目录 `vom/`（可访问性 VOM 文本）、`screens/`（PNG）、`logs/`（安装/宿主/通知/错误面原文）

## 环境与安装（先于 A 段）

| 项 | 实测值 |
|---|---|
| 安装命令 | `bash .artifacts/r20261207230000/tagsrc/docs/trial/install-trial-profile.sh`（`TRIAL_PREFLIGHT_HOST_ROOT=<rc.5 tree>`） |
| 安装结果 | `+ dsh-agent-team 0.3.0-trial.49`，`Done in 2m 5.7s using pnpm v11.28.5`，锁 `codeload.github.com/ArmourPiercer1/dsh-agent-team/tar.gz/bb1addc8a9dee5…` |
| 前置门 | `TRIAL-PROFILE-PREFLIGHT: PASS (135 row/service pairs … selected: a5sf-governed-member)`；`ALPHA6: opted in` |
| tag 字节一致性 | `d88447badb64…`（install-trial-profile.sh）、`500912846067…`（trial-profile-preflight.mjs），见 `logs/tag-bytes.txt` |

**环境注记 1（不是产品缺陷）**：`tests/deepseek-harness-test-use` 仍是 rc.2（`639ed01539`），被 pre-flight 直接拒绝
`TRIAL-HOST-UNSUPPORTED version=0.2.0-rc.2 supported=0.2.2-rc.5`，故本轮一律用 `tests/deepseek-harness-next`（rc.5）。

**环境注记 2（不是产品缺陷）**：`tests/deepseek-harness-next` 下 pnpm 11 需 `pnpm_config_store_dir=$H/.pnpm-store`
（`npm_config_store_dir` 被忽略 → `[ERR_SQLITE_ERROR] unable to open database file`）。该误导性 allowBuilds 提示已另单 **#883**。

## A 首次启动 / GUI

- A1 首次 boot：`@view 538x390`，模态 `dialog "预览版说明"`，`@e1 button "继续"`；背景 `L2 page … occluded by L1`。点击继续后进入主界面。
- A2 主界面（`538x340`）实际可读文案：
  - `RootWebArea "DSH 本地构建"`、`StaticText "探索未至之境"`、`StaticText "预览版"`
  - `@e3 button "选择工作区"`、`@e4 button "标准模式"`、`@e8 button "选择模型，当前 DeepSeek-V4.1-Flash，推理等级 High"`
  - `@e5 textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话" [empty]`、`@e9 button "发送消息" [disabled]`
- 结论：首次启动可用，无阻塞；预览版说明是一等公民模态，不是错误。

## B 创建团队（蓝图 + 初始任务）

- B0 侧边栏：`dialog "导航"` → `navigation "全局面板"` → `StaticText "工作区"` / `@e10 button "打开侧边栏"`（新 boot 后需先 resync 才能取到 ref，属测试脚手架，不记）。
- B1 新建团队对话框默认值：
  - `@e25 combobox "团队蓝图" [options: ""="选择蓝图…"* | trial-team="trial-team (rev 4)"]` —— 默认**未选**
  - `@e28 combobox "运行时预设" ="standard" [options: "standard"* | … | "a5sf-governed-member" | "team-standard" | "team-cordis"]` —— 默认 `standard`，**没有**按团队预选 `team-standard`
  - `status "兼容性 先选择一个团队蓝图：选定后会自动运行兼容性检查，创建按钮才会启用。"`、`@e30 button "创建团队" [disabled]`
  - 对话框**没有**团队名字段（标题取自蓝图/会话）
- B2 填好后：蓝图 `trial-team (rev 4)`、预设切到 `a5sf-governed-member`、初始任务 = `先用一句话报告当前团队成员数，然后等我下一步指令。`
- B3 创建中 / B4 已创建：标题 `团队人数一句话报告 — DSH 本地构建`，`status "已完成"`、`@e40 button "已完成，用时 3秒"`，
  Leader 首答原文：`当前团队共有 2 个成员实例：leader（我本人， inst-leader ）和 1 个 Officer 成员（ inst-1q7y34l0cxbf ，生命周期 CREATED）。`
  底部 `status "团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。"`
- 复现（**不再开单**）：默认 preset 仍是 `standard` → 已有 **#866**。

## C Leader → team_delegate → 审批 allow/deny → collect

- C1 委派：Leader 收指令「新建一名 Worker（team_create_member，模板 worker），再用 team_delegate 让它在自己工作目录执行 `pwd`…」→
  `status "已完成"`、`@e30 button "已完成，用时 35秒"`、`paragraph "已完成，Worker 返回了结果，且当前无待裁决请求。"` + `执行链条`。
- 控制面共 4 条，全部按预期落账（`logs/F-notices.txt`）：
  1. `ctrl-07gl78g082yp9n1f6qugq08g`（`pwd`，Officer 模板 auto-allow）→ settled `lead-delegate-pwd-1` 15:08:44.449Z
  2. `ctrl-0w81nt90uo7cms1ki179v1ge`（`ls`，Officer allow）→ settled `lead-followup-ls-1` 15:09:42.473Z
  3. `ctrl-0egru8h1croxv40lnfw7z1ls`（hold，`officer-availability-unconfirmed`，Officer 已归档）→ 人类 **允许** 15:19:52.258Z → settled `lead-followup-pwd2-1` 15:20:07.265Z
  4. `ctrl-11uhdrq0pbji571lptxek10l`（hold，重启后裁决）→ 见 D 段
- C4/C5 治理介入面板（`团队` tab）：`定义 "等待裁决"`、`@e140 button "允许"`、`@e141 button "拒绝"`、`request ctrl-0egru… · leg 1`；
  点击允许后 badge 由 `1 待裁决` → 归零，随后 `活动结束` 事件出现。
- **观察（未开单）**：`治理介入` 面板曾在 badge 仍显示 `1 项待裁决` 的同一瞬间渲染 `当前没有介入项。`（vom/C4-governance-before.txt 初帧），
  下一帧即恢复。属瞬时渲染竞态，本轮无法稳定复现到「用户被困」程度，记为观察不立 issue。
- 小结论：C 段主链路（delegate → 审批 → collect → settled）在不重启情况下 PASS。

## D 刷新 / 重开 / 宿主重启（持久化）

详见 `logs/D-persistence.txt`。要点：

| 场景 | 结果 |
|---|---|
| D1 页面 reload（宿主未重启，待裁决在） | PASS —— `团队 1 已激活 · 1 待裁决`、`request ctrl-0egru… · leg 1` 仍在，`允许/拒绝` 仍可点 |
| D2 重启前新 hold | `ctrl-11uhdrq0pbji571lptxek10l`（15:24:51.267Z 通知） |
| D3 宿主重启（同 HOME / 同端口 3190） | PASS —— `UTE2-WRITER-LOCK reclaimed previousPid=2 previousBootId=213cb31f-…`、`ISSUE #826: revived durable Team root 'session-0a81e85c-…' in-process`，同一 requestId 的待裁决**存活** |
| D4 重启后人类 allow（23:33:33，15:33:33.625Z hold-resolved） | 决策落账 PASS |
| D5 allow 之后工作流恢复 | **FAIL —— #876 第 5 次复现** |

D5 FAIL 的实测事实（vom/D4-*、D5-*；logs/F-notices.txt）：
- 团队事件里没有新的 `活动结束`（最后一条仍是 23:19:53 的 `lead-followup-pwd2-1`）；
- Worker 仍 `已激活`（`已激活 暂无动作 [ctx: Worker · 1 已激活]`）；
- Leader request-token `lead-followup-pwd3-1` 在 15:34:22 / 15:34:55 / 15:35:48 三次采样均 `status:"running"`；
- Worker 子会话 `session-team-child-f888321de647600dbb705bb77f6a6b0b` 停在 seq **78** `tool/call bash {"command":"pwd"}`（15:24:34），**无** `tool/result`；
- 通知账无 `[team-work-settled requestToken=lead-followup-pwd3-1]`。

对照：同一轮不重启路径的 allow 都在 ~15–22s 内 settled（15:08:44、15:09:42、15:20:07），因此缺陷**特异地**出现在「重启 + 恢复 pending → 人类 allow」这条路上。

## E 错误面（用户实际读到什么）

详见 `logs/E-error-surface.txt`。

- **E1 越界 `@` 引用静默接受**：composer 填 `@/../../etc/passwd` → `[filled] ="@/../../etc/passwd"`，正文出现 chip
  `@e182/@e183 button "@/../../etc/passwd"`，**零提示**（`越界/不支持/无法/无效/不允许/outside` 全轮命中 0）。
  用户完全不知道这个引用不可用。**本轮不开单**：这是 composer 通用输入面，trial 插件没有可归因位置，且已有同族 issue 覆盖（见 `issues/issue-actions.md`）。
- **E2 对照（做得对）**：未选蓝图时 `@e30 button "创建团队" [disabled]` 且 `status` 明确写出原因与前置步骤 —— 错误面该有的样子。
- **环境注记（不记产品缺陷）**：bsk 默认 538×340 视口下，`团队` tab 的浮动概览卡遮挡 `允许/拒绝`，点击返回
  `permission_denied / target_covered`；滚动后返回 `virtual_row_recycled`（`logs/E-click-allow-raw.json`）。
  改用 `bsk open --width 1280 --height 900`（实测 `@view 1100x736`）后同一点击 `ok: true` → 判定为测试窗口尺寸导致的命中失败，非产品缺陷。

## F1–F4 裁决（原文见 `logs/F-verdicts.txt`）

| 项 | 裁决 | 依据（用户可见原文） |
|---|---|---|
| F1 #862(B) 徽章词汇 | **PASS** | `团队 1 已激活 · 1 待裁决`、`Worker · 1 已激活`、`Officer · 0 已激活`、`已激活 暂无动作`、`已归档 暂无动作`；全轮 VOM 中 `活跃/Activated/activated/运行中/Active` 均 0 命中 |
| F2 #861(a) hold 文案 | **PASS** | transcript 原文 `A Team review is ON HOLD — this is a NOTICE, not an approval request.` / `No reviewer was chosen (no Officer wake, no Leader fallback); this notice grants and refuses nothing by itself.`；UI 截图未落在该通知上，故标注「见 transcript，未见 UI 截图」 |
| F3 #861(b) 每次 hold 恰一条终态 | **PASS** | 两对均 1:1：15:11:07.371→15:19:52.258、15:24:51.267→15:33:33.625，无重复/无第三条 |
| F4 #860 MCP 超时 | **未观察到** | 本轮未配置 MCP server、无 MCP 调用；不臆造 15s |

F1–F4 本轮**无破项**，故未在 #860/#861/#862 追加评论（仅在 #876 追加复现）。

## 本轮最影响体验的三件事

1. **重启后人类已批准，工作流却永久停住（#876，第 5 次）**：`allow` 落账、badge 归零、Worker 显示 `已激活`，但 Worker 子会话卡在 seq 78 的 `bash pwd` 无 result，Leader token 一直 `running`，用户无路可走也无解释。这是唯一真正「卡死」的问题，且跨 5 轮 5 次全中。
2. **越界 `@` 引用零反馈**：`@/../../etc/passwd` 被当成正常引用变成 chip，发出去之前用户得不到任何「这个路径不在可引用范围」的提示；对照创建团队按钮的 disabled+原因说明，同一产品里错误面质量不一致。
3. **新建团队对话框默认值不合团队场景**：预设仍是 `standard`（要手动切 `a5sf-governed-member`/`team-standard`），蓝图默认未选，也没有团队名字段——每次建团队都要手工改一遍同样的三处（#866 已登记）。

## 交付判定

- A/B/C/D1–D4/E 主链路：可用；D5 破。
- 新增 issue：**0**（无新的「用户可见 + 可归因」缺陷）。
- 复现评论：#876（第 5 次）。
- 未触碰：`:3080`、`~/.dsh`、`~/.bsk`；未改产品源码；PR #822 保持 DRAFT；未 push。
