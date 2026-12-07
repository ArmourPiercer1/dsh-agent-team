# 04 — 待裁决问题

> 每个问题给出：背景、选项、推荐、影响。审查时只需对“推荐”逐条 同意/反对/改选。
> 已裁决项保留原文，结论写入文末裁决表；未裁决前，实施停在 P0（影子编译，无行为变更）。

---

## 问题 1：confiner 用哪个后端？

**背景**：需要表达“读 A、写 B 和 C、执行允许的程序、禁网”。
Landlock 能表达读写/执行白名单，但**不能在允许的父目录里隐藏子目录**，也不能禁网；
mount namespace（bwrap）能隐藏、能 netns，但依赖 bwrap 存在。

**选项**：

- A. 只用 Landlock。简单、无额外依赖；但“A 里藏 B”表达不了，网络拒绝也做不了。
- B. 只用 bwrap。表达力最全；但部署必须装 bwrap，且和宿主沙箱可能重复。
- C. 组合：plan 声明所需能力；`landlock` 为默认后端，`mount` 在需要隐藏/netns 时启用；
  后端不具备所需能力 → **编译期拒绝**，不降级。

**推荐：C。** 与现有 `team-sandbox`（Landlock）和宿主（bwrap）都能对上，
且“不具备能力就拒绝”符合既有 fail-closed 风格。

**影响**：P2 需要两个后端的探测与选择；测试矩阵翻倍。

---

## 问题 2：PTY 换会话在哪一层触发？

**背景**：代际变化后旧会话必须失效。可以在 PTY face 内部 kill+respawn，
也可以在 `member-execution` 层统一 dispose 整个 realm 再 remount。

**选项**：

- A. face 内换：快，只影响 PTY；但与 FS/subprocess 的换法不一致，且容易漏掉别的 face。
- B. realm 级统一换：所有执行器在同一时刻换，语义一致；但代价是整间“房间”重建，
  正在跑的其他调用也要等。
- C. B 为主，A 作为“同一 realm 内快速路径”（仅当只有 PTY 的 plan 变了）。

**推荐：C。** 默认走 realm 级（一致、可审计），face 内换作为后续优化，不在 v1 承诺。

**影响**：P2 需要 `member-execution` 提供“按代际 remount”的入口与 drain 语义。

---

## 问题 3：换会话时回放什么状态？

**背景**：新终端是全新进程，`cd` / `export` / 历史都没了。

**选项**：

- A. 全丢，只给模型一条可见提示。
- B. 只回放 `cwd`（若在新 plan 的读/写范围内）。
- C. 回放 `cwd` + 环境变量白名单（只回放显式允许的键）。

**推荐：B，C 作为可选。** `cwd` 可验证（是否在 plan 范围内）；环境变量可能含密钥或
指向旧路径，回放等于绕过新 plan 的一部分，默认不做。回放与否都要在结果里告诉模型。

**影响**：`pty-session.ts` 的 snapshot 结构；蓝图可增加“允许回放的 env 键”字段（后续）。

---

## 问题 4：PTY 路径上的宿主双层沙箱怎么处理？

**背景**：`terminal-bash` 后端自己会 `ctx.sandboxPolicy.resolve` + `ctx.sandbox.confine`；
如果我们在 argv 前面再加 Team 启动器，就会变成“外层 bwrap + 内层 Landlock”两层。

**选项**：

- A. 保留双层。外层兜底，内层精确；但两层语义叠加，诊断困难，且外层会把整盘挂成只读。
- B. realm 内提供直通 `sandbox` face：`confine(argv)` 原样返回，让内层启动器成为唯一沙箱。
- C. 关掉宿主的 confine（改配置），只留内层。

**推荐：B。** 它在公开 seam 内（提供 service），不依赖宿主配置，且“谁能改 argv”只有一处。
C 依赖后端配置，脆弱；A 会让“读不到”到底是谁拒绝的变得不可回答。

**影响**：`terminal-pty.ts` 的 backendCtx `get('sandbox')` 改为返回直通 provider；
需要一条测试证明外层没有再加 bwrap。

---

## 问题 5：`ask` 应该在哪一层判定？

**背景**：`ask` 目前既用于“允许起进程”，也用于“允许写某个路径”。前者是进程级，
后者是路径级。路径级 ask 需要知道目标，而 PTY 的目标在执行前不可知。

**选项**：

- A. 全部放在准入层。实现简单；但 PTY 的路径级 ask 只能靠声明，不准确。
- B. 进程级 ask 在准入，路径级 ask 交给 provider/沙箱的“拒绝后升级”流程。
- C. 取消路径级 ask，只保留 deny/allow。

**推荐：B。** 与“准入不预测、边界在执行器”一致。v1 可以只实现“拒绝后由模型/用户
重新申请权限”，不实现运行中的动态升级（那需要暂停进程，复杂度高）。

**影响**：蓝图中的 `ask` 语义需要文档化：对 process 类，`ask` 是“起进程前问”；
对 fs 类，`ask` 是“这次访问前问”。二者不再是同一个东西。

---

## 问题 6：Windows / macOS 怎么办？

**背景**：Landlock 是 Linux；bwrap 是 Linux。Windows 有 ACL 沙箱，macOS 有 seatbelt。

**选项**：

- A. v1 只承诺 Linux；其他平台 governed PTY 直接拒绝，文档明示。
- B. v1 用现有 `sandbox-windows-acl` 做退化实现（只有写限制，无读轴）。
- C. 暂不决定，等 Linux 路径稳定。

**推荐：A。** 与其给一个“看起来受控、实际没有读轴”的实现，不如明确拒绝。
这与现有 fail-closed 风格一致，也避免“同一蓝图在两个平台权限不同”的隐性差异。

**影响**：`plan-compile` 需要平台能力表；文档需要平台支持矩阵。

---

## 问题 7：旧蓝图（v3/v4/v5）怎么处理？——**已裁决**

**背景**：现有蓝图只声明 `mode` 与 `workspaceRoot`，且 `toolBindings` 没有成员维度。

**选项**：

- A. 拒绝，要求作者按 v6 重写。破坏兼容，但语义唯一。
- B. 退化映射：`read = workspaceRoot`、`write = workspaceRoot`，标记 `legacy: true` 并警告。
- C. 默认 `read = 整盘`、`write = workspaceRoot`，尽量接近旧行为。

**裁决（2026-12-08，用户）**：**A。明确不再支持旧版蓝图**；升到 v6，旧版本解析期拒绝，
无迁移工具、无退化映射、无 `legacy: true`。v3→v4 的 `toolBindings` 合成路径一并删除。

**理由**：可选字段会让“团队级”与“模板级”两种语义并存，读者必须每次判断用的是哪一种；
合成路径会让旧蓝图静默获得团队级 lane，正是 #855 记录的“声明 ≠ 生效”的根因。
断代让每一份蓝图都必须被人工重看一遍，代价明确、可审计。

**影响**：既有 Team 实例需重建；仓库内 trial 蓝图与夹具全部改写（见 05 §6）。

---

## 问题 8：允许 bash 的 lane 比其他工具更窄吗？——**已随 v6 解决**

**背景**：bash 是通用工具，可以自己跑 `grep`/`cat`。若 bash 只能读 A、grep 能读 B，
模型可以用 grep 绕开 bash——这是蓝图作者的配置结果，不是插件缺陷。

**选项**：

- A. 允许作者自由声明；不警告。
- B. 允许，但默认 `bash` lane = ceiling；窄 lane 必须显式 opt-in，并在创建 team 时警告
  “bash 是通用工具，窄 lane 会造成工具间能力不一致”。
- C. 强制 bash lane = 该 member 所有工具 lane 的并集。

**结论（随 v6 生效）：A，但必须文档化一条规则**——每个工具的 lane 只约束它自己，
**不存在跨工具继承或并集**；bash 读不到 grep 的 B，grep 也读不到 bash 的 A。
这不是“不一致”，正是逐工具上界的定义。B 的警告会把目标本身说成异常；C 会悄悄扩大权限。

**影响**：蓝图作者文档需要一段“逐工具 lane 不是分层授权”的说明；校验器不额外警告。

---

## 问题 9：逐绑定的进程面能否落地？（PoC S-1 门）

**背景**：现有实现有一条刻意写下的前提——每成员一个 process face（BL-16/BL-17）。
v6 要求每个 process 类 binding 一个面，且各自执行自己的 lane。

**选项**：

- A. 每 binding 一个面（一个 realm 挂该 binding 专属的 `terminals`/`subprocess`）。
- B. 保持一个面，面内再按工具分流（需要面内多策略共存，等于把沙箱变成多租户）。
- C. 放弃进程类逐工具 lane，只对 FS/Web 生效。

**推荐：A**，但**以 PoC S-1 的结论为准**（05 §4.3）：同一成员、`bash→scratch`、`grep→src`，
四条读写断言 + 一条反向对照。失败则回到 B/C 并重写 05 §4。

**影响**：P2 的可行性、BL-16/BL-17 测试改写、面数量上限。

---

## 问题 10：PTY 的终端归谁？——**已裁决**

**背景**：流式启动臂 `--confined-exec-stream` 会 fork 一个子进程再 exec；
PTY 若复用它，payload 就不是 pty 的会话首进程，作业控制取决于 payload 会不会
`setpgid` + `tcsetpgrp` 抢回前台。

**裁决（2026-12-08，本提案自定 + 微 PoC）**：**不 fork**。新增 `--pty-exec`：
自锁、写一次 fd 3 握手、原地 `execve`；shell 就是 pty 的子进程与会话首进程。

**依据**：实测 bash 在 fork 形状下会自己抢回前台（`sid=launcher`、`tpgid=bash`），
所以 bash 能用；但正确性依赖 payload 的作业控制实现，pwsh 与未来 shell 无证据。
不 fork 消除这个依赖，并让宿主看到的 pid 就是 shell 的 pid。
代价是 PTY 不再有 `exit.json`（PTY 本来也不消费退出码）。
完整实测与原样输出见 [`poc/RESULTS.md`](./poc/RESULTS.md)。

**影响**：P2 新增启动臂；A11 是关闭条件（Ctrl-C、SIGWINCH、`tcgetpgrp`、`jobs`、`exit`）。

---

## 问题 11：`grep`/`glob` 能被 binding 点名吗？

**背景**：`capabilities.permissions` 的闭集只有 7 个名字
（`read`/`read_image`/`write`/`edit`/`lsp`/`bash`/`pwsh`），`grep`/`glob` 不在其中；
它们目前只在平面层按 `fs.read` 类规则受裁。v6 的 `toolBindings` 可以写 `owner: dsh.search`，
但“写得出来”不等于“装配时会挂载并消费”。

**选项**：

- A. 不扩 `capabilities.permissions`；以 binding 是否被挂载消费为准（未消费即
  `REALM_DECLARATION_UNCONSUMED_BINDING`）。
- B. 扩闭集，加入 `grep`/`glob`（以及未来工具），让能力层与 binding 层对齐。
- C. 允许 binding 指向任意 `owner/name`，不做挂载对账。

**推荐：A，PoC S-1 第 4 步顺带验证**；若发现 grep 的 binding 在发货装配里不可消费，
再升级为 B（扩闭集本身是另一处封闭枚举，需单独裁决）。C 会制造“声明但无人执行”，排除。

**影响**：P1 的门；可能触发 `capabilities.permissions` 的闭集扩展。

---

## 裁决记录（审查时填写）

| # | 结论 | 裁决人 | 日期 |
| --- | --- | --- | --- |
| 1 |  |  |  |
| 2 |  |  |  |
| 3 |  |  |  |
| 4 |  |  |  |
| 5 |  |  |  |
| 6 |  |  |  |
| 7 | **A：升 v6，旧版蓝图不再支持，无迁移** | 用户 | 2026-12-08 |
| 8 | **A（随 v6）：逐工具 lane 各自独立，无继承/并集；文档说明** | 用户（范围裁决） | 2026-12-08 |
| 9 | 待 PoC S-1；推荐 A（每 binding 一面） |  |  |
| 10 | **不 fork：新增 `--pty-exec`，shell 即会话首进程** | 本提案（用户授权自定） | 2026-12-08 |
| 11 | 待 PoC S-1 第 4 步；推荐 A |  |  |
