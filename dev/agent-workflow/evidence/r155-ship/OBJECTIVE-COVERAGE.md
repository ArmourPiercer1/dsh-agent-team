# 15 小时目标 → 证据对照（2026-12-05，round 155 收口）

目标原文（owner，2026-12-05T01:34+08 起 15 h）：**交付 dsh-agent-team 功能完整可用的候选版本与真机测试报告**：
真实模型 `deepseek-v4.1-flash`（key 取自仓库根 `.env`）跑完 Alpha.5 全流程与 Alpha.6 全流程；修复过程中发现的产品问题；
更新 README、skills 与 presets；全程不 merge、不 release、不触碰 `:3080` 与 `~/.dsh`；每一步留可复核证据。

本文件只做一件事：把目标逐句映射到**已经落库的原始证据**，并点明仍未达成的部分（不修饰）。

## A. 候选版本与测试报告

| 目标句 | 达成情况 | 证据 |
| --- | --- | --- |
| 可安装的候选版本 | `v0.3.0-trial.25`（annotated，peel `f71b36bac`），从零装 `Done in 27s`，锁 tarball = tag peel，`0.3.0-trial.25` | `r155-ship/REPORT.md` §1、`ship-verification.log` |
| 真机（真实模型）测试报告 | `docs/trial/TRIAL-REPORT.md` 47 行主张 + 各轮 evidence 目录；本轮新增第 45–47 行 | `docs/trial/TRIAL-REPORT.md` §0、§8 |
| 试用说明（怎么装/怎么回滚） | `docs/TRIAL-GUIDE.md`（`.25`：安装、preflight、启动、回滚、边界） | 同左 §1–§12 |
| release 门不动 | 无 `PRODUCT-PROVEN`、`release BLOCKED`、PR #822 仍 DRAFT | PR #822 状态、settlement 注释 |

## B. Alpha.5 全流程（member/leader 读写范围、拉起、member 创建、六工具两面、Leader 改权限）

| 目标句 | 达成情况 | 证据 |
| --- | --- | --- |
| 蓝图 member/leader 读写范围 | rev 4 蓝图（`trial-team.v5.yaml`，`schemaVersion 5`）；编译后的 lane 在 `LANE_DENY` 原文里点名 | `r146-ship/REPORT.md` §3.6 两张 deny 行；本仓 `trial-team.v5.yaml` |
| 团队拉起 | 多轮 GUI 建队（`.17`/`.23`/`.24`/`.25`），最近一次 `已完成，用时 50秒` | `r155-ship/gui/06-after-create.txt`、`07-after-round.txt` |
| member 创建 | Leader 用 `team_delegate` + `delegationTemplateId: "worker"` 现建 `inst-0l7rmxx1xb6i`（round 155）；R148 另量到 live 时建第二个 Officer 被 `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE` 拒 | `r155-ship/ledger-round.jsonl` seq 5；`r148-ship/REPORT.md` §5 |
| `read` / `write` / `edit` / `grep` / `glob` / `bash` 的成功面 | 六者 `decision: allow`、`outcome: completed`（`write` 先 ENOENT 后成功）；round 155 的 `bash` 经审批后执行成功（`R155-SHIP`、exit 0） | `r146-ship/facts-worker-rounds12.jsonl`；`r155-ship/transcripts/session-team-child-282cb512….jsonl` |
| 同六工具的拒绝面 | `LANE_DENY`（编译车道轴）两条 + `ADMISSION_APPROVAL_DENIED`（审批轴）两条；两种拒绝码可分别取证 | `r146-ship/REPORT.md` §3.6 表与末段 |
| Leader 调整权限后实测 | A1–A5：grant→deny 生效（`ADMISSION_OVERLAY_DENY`）→revoke→恢复；扩大范围需审批，审批只改 overlay、抬不动编译期上界（`LANE_DENY` 同 policy generation） | `TRIAL-REPORT.md` §3 表 A0–A5、§3.6 末段 |

## C. Alpha.6 全流程（Officer 自动/Leader 创建、死亡→重新拉起、按蓝图路由、Officer→Leader 转发并裁决）

| 目标句 | 达成情况 | 证据 |
| --- | --- | --- |
| Officer 自动创建 vs Leader 手工创建 | 两条臂由真实模型 Leader 自己执行（`TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE` → 归档 → 新建替换） | `r148-ship/REPORT.md` §5、`ledger-round2.jsonl` seq 27–38 |
| Officer 死亡后重新拉起 | 归档 `SETTLED→ARCHIVED` 六步 → 新 `inst-0j8nhg507zoa` → 下一次 Worker ask 的 wake 指向新 instance 并执行 | 同上 |
| 审批按蓝图路由到 Officer | round 155：`ctrl-115cnge0…` 04:28:35.401 `team-review-wake-routed`，`deliveredToInstanceId = inst-028tayl1gp79`；Officer 自主 `allow` | `r155-ship/ledger-round.jsonl` seq 9–11、`model-facts.jsonl` |
| 审批路由到 Leader（交接之后） | §3.6 时间序：`control-current-leg-transferred`（actor officer）→ `control-decision-recorded` `decider {instanceId: inst-leader, role: leader}` → worker 执行 | `TRIAL-REPORT.md` §3.6 |
| Officer→Leader 转发并由 Leader 裁决 | 同上 + §4 C 组（`legOrdinal 1, cause officer-handoff` → allow `decisionSequence 89` → `bash` 真执行）；`.21` 起交接有独立通知（时效缺陷 R149-D1 如实登记） | `TRIAL-REPORT.md` §4、§6 的 R149-D1 行、`r149-fix-run2/` |
| 签字权归属的修正 | R148 的"Officer 无权"结论**已撤回**（`reviewAuthority` 是下限；`team_resolve_control` 转发 `assignedOfficer: true`） | `r149-transfer-notice/REPORT.md` §1 |

## D. 修复过程中发现的产品问题

| 问题 | 状态 | 证据 |
| --- | --- | --- |
| R149-D2（工具面无法表达 leg 持有者/签字人） | **已修**（`.24` 工具面 + `.25` 发货技能对齐） | `r154-ship/`、`r155-ship/`、第 43/45/46 行 |
| R152-A（"以 Team 模式打开"被 `ADMISSION_REMOTE_UNAVAILABLE` 拒） | **已修**（`.23`），错误半边在 `.23` 上复核 | `r152-blueprint/`、`r153-ship/` §3 |
| R141 的 wake 劝阻文本（导致 Officer 只带 id 就 handoff） | **已修**（`.22` 文本），两次实测 ask→裁决 3.56 s / 1.99 s | `r151-wake-payload/` |
| 交接通知缺失（Officer→Leader 看不到） | **已修**（`.21`），内容 PASS / 时效 FAIL 如实登记 | `r149-transfer-notice/`、`r149-fix-run2/` |
| R152-B（GUI 建团不落 `workspaceId`） | **未修**——修法要么改 D2 纪律、要么动 upstream `workspaceRegistry`，需 owner 裁决 | `TRIAL-REPORT.md` §6 的 R152-B 行、勘误块 |
| R149-D1（通知穿不透忙碌 Leader）、R149-D3 载荷半边、#837 创建期通知 | **未修/仍开**（会话投递语义/ADR 边界） | `TRIAL-REPORT.md` §6 |
| 文档缺陷：pnpm store 变通写法无效、"tag 指向包含本文档的提交"对 `.24`/`.25` 不成立 | **已修**（GUIDE 相应段落 + 勘误） | `TRIAL-GUIDE.md` 勘误段、`r142-stock-install/pnpm-store-path.txt` |

## E. 交付物更新

| 项 | 状态 | 证据 |
| --- | --- | --- |
| README | 已更新（install 行 = round 155 / `#v0.3.0-trial.25`） | `README.md` §Quickstart |
| skills | 已更新并**随包发货**（`recentDecisions` 指向 + `CORRECTION (R149-D2)`；`.25` 起安装即可见） | `.agents/skills/team-leader-operations/SKILL.md`、`r155-ship/REPORT.md` §1.1 |
| presets | 在本程序内已交付并文档化：`team-standard` / `team-cordis`（round 133 起随 `cordis.patch.yml` 发货）、`a5sf-governed-member`（治理预设）；trial 用 `a5sf-governed-member`，preflight 逐轮点名 | `cordis.patch.yml`、`docs/TEAM-PRESETS.md`、各轮 preflight `presets:` 字段 |
| 文档快照 | `docs/STATUS.md`、`SESSION_ROUTER_LOG.md`（只追加）随轮更新 | 同左 |

## F. 全程约束（可复核）

| 约束 | 状态 | 怎么核 |
| --- | --- | --- |
| 不 merge | PR #822 仍 DRAFT，未合并 | `gh pr view 822 --json isDraft,state` |
| 不 release / 不 deploy | 无 `PRODUCT-PROVEN`、`release BLOCKED` | `TRIAL-REPORT.md` §6；PR 状态 |
| 不触碰 `:3080` | 该端口监听者始终是 owner 的开发实例；所有实测实例跑在 `3180` 族的隔离 home | `ss -ltn`；各轮 `DSH_HOME=tests/homes/*` |
| 不触碰 `~/.dsh` | 所有 trial 世界都在 `tests/homes/<world>`；`~/.dsh` 当日写入来自 owner 自己的 `:3080` 会话（本 agent 的运行宿主），不是试跑实例 | 安装 transcript 的 `DSH_HOME` 行；`ship-verification.log` |
| `CORE PATCH BUDGET = 0` | 改动只在本仓 `packages/**`（源码 + tracked `dist`）、测试、技能、文档、trial profile；upstream 干净 | 各轮 `git show --stat`；`artifacts-at-head` |
| key 不进 argv/仓库 | 只由启动 shell 从仓库根 `.env` 读入；证据里 token/密钥已脱敏 | `ship-verification.log` 的脱敏段 |
| 每一步有证据 | 每轮 `dev/agent-workflow/evidence/<round>-ship/` + 两次门禁原文 + settlement/tag-record 注释 | PR #822 注释串 | |

## G. 仍未达成的部分（不修饰）

1. **N 不足以做统计**：关键回合多为 N=1（1 模型 / 1 队 / 1 轮）；本文不把单轮结果写成"稳定可用"。
2. **R152-B 是 GUI 主路径缺陷且未修**：GUI 建的团队没有 `workspaceId` 登记；修法需 owner 裁决（改纪律或动 upstream）。
3. **R149-D1 / D3 载荷半边 / #837 创建期通知**：需要会话投递语义或 ADR 层面的裁决，本轮及前几轮均未动。
4. **`.25` 的产品字节与 `.24` 相同**：它解决的是"发货内容"缺陷（技能），不是新能力；本 head 只跑快腿 9/10，全量十腿读数是同一棵树的 `4d13b93f3`。
5. **未解释项**：round 155 里技能 base directory 打印为 checkout 路径；一个 4 行空子会话来源未识别（`r155-ship/REPORT.md` §4）。
