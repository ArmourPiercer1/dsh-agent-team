# 04 — 待裁决问题

> 每个问题给出：背景、选项、推荐、影响。审查时只需对“推荐”逐条 同意/反对/改选。
> 未裁决前，实施停在 P0（影子编译，无行为变更）。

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

## 问题 7：旧蓝图（只有 mode + root）怎么编译？

**背景**：现有蓝图只声明 `mode` 与 `workspaceRoot`，没有读/写子树。

**选项**：

- A. 拒绝，要求作者补全。最安全；但破坏兼容。
- B. 退化映射：`read = workspaceRoot`、`write = workspaceRoot`（`read-only` 时写为空），
  标记 `legacy: true`，并在创建 team 时警告。
- C. 默认 `read = 整盘`、`write = workspaceRoot`，尽量接近旧行为。

**推荐：B。** 它保留“能跑”，但不假装比旧行为更强；`legacy: true` 让审计能区分
“作者声明过”和“系统猜的”。C 等于把旧漏洞固化，不推荐。

**影响**：`plan-compile` 的兼容分支；创建 team 的校验输出。

---

## 问题 8：允许 bash 的 lane 比其他工具更窄吗？

**背景**：bash 是通用工具，可以自己跑 `grep`/`cat`。若 bash 只能读 A、grep 能读 B，
模型可以用 grep 绕开 bash——这是蓝图作者的配置结果，不是插件缺陷。

**选项**：

- A. 允许作者自由声明；不警告。
- B. 允许，但默认 `bash` lane = ceiling；窄 lane 必须显式 opt-in，并在创建 team 时警告
  “bash 是通用工具，窄 lane 会造成工具间能力不一致”。
- C. 强制 bash lane = 该 member 所有工具 lane 的并集。

**推荐：B。** A 会让作者无意中制造矛盾；C 会悄悄扩大权限，违反“只能收窄”。
B 把选择权留给作者，同时让后果可见。

**影响**：蓝图 schema 增加 `shellLane`（可选）；校验器增加一条警告。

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
| 7 |  |  |  |
| 8 |  |  |  |
