# round 188 舰队汇总 — `v0.3.0-trial.44` 四世界复测

**一句话**：本轮修复的东西在发货字节上**成立**——四个世界、两个宿主代，step-13 治理拒绝全部以
`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` 的身份到达线上，真正的安装期错误码
`MEMBER_ASK_UNENFORCEABLE` 一字不差地留在 `details.cause.details.causeCode` 里，不再是"存储故障"。
A/B/D/E 四条回归没人被弄坏。但舰队同时**证伪了两处写在简报里的期望**，并点出三个应当记账的边界。

## 1. 世界与判定

| 世界 | 宿主 | 端口 | A 归属 | B 权限变更通知 | C 拒绝身份（本轮修复） | D envelope 缺口 | E 真实流程+preset | G 徽标数据源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r188-w1 | rc.5 | 13501 | PASS | PASS | **PASS**（外层码对+细节对） | PASS | PASS | UNKNOWN† |
| r188-w2 | rc.2 | 3291 | PASS | PASS | **PASS** | PASS | PASS | 简报字面 FAIL‡ |
| r188-w3 | rc.5 | 13503 | PASS | PASS | **PASS**（`team.create` 侧见 §3-caveat 2） | PASS | PASS | PASS（引 R158-D1 源码） |
| r188-w4 | rc.2 | 3293 | PASS | PASS | **PASS**（3 条 caveat，见 §3） | PASS | PASS | 简报字面 FAIL‡ |

四个世界收工后端口全部回到 `000`，`ss` 为空，宿主进程组已 kill；证据无原始 token / API key。

## 2. C 项的原始字节（本轮唯一的产品差异）

四个世界里，`member.create` v9 上命中的拒绝形状**逐字段一致**（w4 的原文）：

```
code      = TEAM_RUNTIME_POLICY_RESOLUTION_FAILED
message   = activation: child-session creation failed for member 'inst-…':
            TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker'
            declares capabilities.permissions.ask for tool 'write' on exact locator
            '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write …
details.cause.details = {
  source: "activation",
  providerCode: "ACTIVATION_CHILD_SESSION_CREATION_FAILED",
  rootSessionId: "…", instanceId: "inst-…",
  causeName: "TeamServiceInstallError",
  causeCode: "MEMBER_ASK_UNENFORCEABLE"
}
```

对照 round 186（`.43`）同一夹具：外层是 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`（把治理拒绝说成存储故障），
`providerCode` 只在 w2/w3 的 `details.cause.details` 里偶然可见。本轮四个世界**没有一次**
`DURABLE_WRITE_FAILED`，也**没有一次** `internal-error`。

**独立复核**（不依赖四个子代理的结论）：`dev/agent-workflow/evidence/r188-trial44/scan-evidence.mjs` 把四个世界的全部
wire 信封重新解析了一遍——`internal-error` **0 次**；带 `MEMBER_ASK_UNENFORCEABLE` 的 6 个信封
**6/6** 同时带 `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` 与 `causeCode`；带
`TEAM_BLUEPRINT_SOURCE_INVALID` 的 8 个信封 **8/8** 带非空 `details.cause.details.code`。
读数：`r188-scan: clean`。

## 3. 三点必须记账的东西（都是"简报写错"，不是产品坏了）

1. **拒绝发生在 `member.create`，不是 `team.create`。** 简报按 r186 的说法要求"`team.create` 在创建/装配阶段被拒"，
   四个世界实测：`team.create` 返回 `ok:true`（只建出 root + Leader，`ADMISSION_OPEN`），治理拒绝发生在
   **为该蓝图实例化 worker 的那一刻**（`member.create` v9）。这与实现相符——受治 realm 在成员创建/首次挂载时编译
   （`packages/runtime/src/plugin/host.ts` 的 governedRealmProvider），不是在 `team.create` 里。
   w3 因此按简报字面判了 FAIL（"静默成功 = FAIL"）；**这一条是简报口径错**，不是产品回归。但它带出一个真实问题：
   一个工人模板永远装不上的蓝图，**团队本身会被成功创建出来**，用户要到"加人"那一步才知道——这是 UX 设计问题，见 §5。
2. **`details.causeCode` 这个路径不存在。** remote 层把所有插件域错误的细节统一嵌进 `details.cause.details`，
   所以真实路径是 `details.cause.details.causeCode`（与蓝图错误的 `details.cause.details.code` 同一约定）。
   w4 明确记了这个偏差；w1/w2 的报告里也按实际路径抄的字节。简报写的是简写，**产品侧是对的**。
3. **G 的判定标准写得太字面。** 简报说"任何成员/子会话/operation 仍显示运行中 = FAIL"。四个世界的共同事实是：
   任务完成后 worker/Officer 全部 `SETTLED`、`session/list` 的 running 为空、operation 全 `COMMITTED`，
   **只有 Leader 那一行恒为 `lifecycle: RUNNING`**（它是团队的耐久根，没有"活 turn"也会在）。
   而徽标的计数函数 `deriveTeamDockCounts`（`packages/client/src/model/team-dock-model.ts:110`，R158-D1）
   **显式跳过 Leader 行**、只数非 Leader 的 `RUNNING`。所以按真正的徽标口径，四个世界都是"不陈旧"；
   w2/w4 的 FAIL 是按简报字面判的。本轮记录为：**数据源不陈旧（源码+读数双证），但 GUI 像素从未验证**。

## 4. 舰队新点出来的两个耐久层问题（未修，已建/补 issue）

1. **被拒的 `member.create` 会留下 `PREPARED` operation（4/4 世界）。**
   `op-0w1a3i50rk2pw80hce25j0pt`（w1）、`op-1k35hrs0ajondd0bxy0oe0cy`（w2）、
   `op-0x9v77b10nq4na13cm5ct0de` + `op-0xobybm036ymlf1h84fi8163`（w3，两次创建各一条）、
   `op-0otme220g5shsv1ywdusc06k`（w4）。全部 `phase: PREPARED`、没有 `childSessionId`、
   之后没有任何东西推动它。这与 #838 描述的症状同源，但**触发条件更宽**（不是 auto-Officer 专属）。
2. **被拒的 `member.create` 偶尔留下一个空的孤儿子会话记录（w1 1 条、w3 2 条；w2/w4 为 0）。**
   直接读耐久目录发现：`tests/homes/r188-w1/storages/session_projcache/sessions/session-team-child-a20ccf….json`
   存在（`rows.*.seq` 全为 `-1`、`lastTurn: 0`、无事件），而**没有任何 operation 行引用它**
   （PREPARED 行的 `childSessionId` 是 `none`）。也就是说：子会话已经被种下、随后 realm 安装失败，
   账本没来得及记账、也没有回收这个会话。**它不是"看不见的垃圾"**——它确实在耐久层。
   重启后它会不会变成幽灵会话，本轮**没测到**：我自己的复核探针第一次撞上双 boot 的 writer-lock 竞争
   （`UTE2-WRITER-LOCK reclaimed` 两条，boot 以 `owner disposed during setup` 失败），第二次 boot 起来了但
   探针的 RPC 没落盘。记为 UNKNOWN，不写成"已确认/已排除"。

## 5. 另一条设计层面的观察（不是本轮修复范围）

- **Leader 行永远 `RUNNING`，且 `liveActivity.lastActivityAt` 是"读的时刻"。**
  `packages/runtime/src/plugin/s6-live-overlay.ts:124` 对每个 **resident** 行在每次投影读时 `lastActivityAt: now()`。
  Leader 在宿主活着期间恒 resident，于是它的"最后活动时间"永远是刚刚。任何直接显示这个字段的界面
  （或直接数 `lifecycle === RUNNING` 而不走 `deriveTeamDockCounts` 的消费者）都会永远显示"运行中/刚刚活跃"。
  叠上 #835 里"全新 home 首次启动即显示 团队 1 运行中"（那是 anchor Officer，非 Leader），
  这就是"用户看到 1 运行中"的两条可能来源。**本轮只测数据源，没有打开浏览器**；本机没有 `bsk`。

## 6. 边界（不能从本轮证据里说出来的话）

- 真实浏览器 GUI **没有打开过**：所有 GUI 相关结论都只到"投影数据 + 纯函数 `deriveTeamDockCounts` 源码"。
- rc.2 宿主没有 `session/events|state|wait`（404），B/E 的会话记录用 `session/page` 读；这是宿主代差，不是产品缺陷。
- `details.causeCode` 的消费者：本轮无法证明有没有客户端按字面路径匹配过（无浏览器），记为 UNKNOWN。
- 空孤儿子会话在重启后是否可见：UNKNOWN（见 §4.2）。
- 本轮的四个世界都复用了世界内已有的 `team-root` anchor 团队（boot 预置），未删除，也未计入 A 的判定。

## 7. 本轮简报里的两处笔误（已修正到下一份简报）

- 夹具路径写成 `本地工作区 .artifacts/r186/fixtures/*.yaml`——该目录在 r186 收尾时已不存在；四个世界改从
  `tests/homes/r186-w*/blueprints/` 原样复制（四个世界的 sha256 一致，未改动）。本轮已把两份夹具重新落回
  `dev/agent-workflow/evidence/r188-trial44/fixtures/`。
- w1 的 boot 脚本里 `.env` 用的是**仓库根** `.env`（正确），但子代理按"世界目录"理解过；w1 复制了一份只改该
  路径的 `boot-r188-w1-fixed.sh` 才起来。下一份简报会写明 `.env` 在仓库根，且不放进世界目录。

## 8. 证据位置

- 逐世界：`dev/agent-workflow/evidence/r188-trial44/fleet/evidence/r188-w{1,2,3,4}/`（`REPORT.md` + `result.json` + 全部原始 JSON + 脚本 + `port-after.txt`）
- 独立重扫：`dev/agent-workflow/evidence/r188-trial44/scan-evidence.mjs`（输出见本文件 §2）
- 夹具（重落）：`dev/agent-workflow/evidence/r188-trial44/fixtures/C-ask-unenforceable.yaml`、`D-ask-without-control.yaml`
- 环境事实：`r188-w1` 的孤儿会话目录证据见本文件 §4.2；`tests/homes/r188-w1/storages/` 为原始来源
