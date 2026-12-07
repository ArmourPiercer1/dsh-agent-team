# PoC — PTY 会话归属：launcher 该不该 fork？

> 对应审查阻塞项 **B2**（PTY 的作业控制语义未定义）与 04 问题 10。
> 结论：**选“不 fork”**——launcher 自锁后原地 `execve`，payload 就是 pty 的子进程
> （也就是 node-pty 已经设好的 session leader）。本文记录支撑该选择的实测与原样输出。

- 日期：2026-12-08
- 环境：Linux，Python 3，`/bin/bash`；脚本 [`pty-session-probe.py`](./pty-session-probe.py)
- 性质：**微 PoC**，不是产品代码，不证明 landlock 启动器端到端可用；只回答“谁拥有终端”这一件事。

---

## 1. 两种形状

```text
A. nofork（选定）
   node-pty ──fork+setsid+TIOCSCTTY──▶ launcher ──execve（原地）──▶ bash
   终端只有一个所有者：bash。session leader = bash。

B. fork（现状 `--confined-exec-stream` 的形状）
   node-pty ──fork+setsid+TIOCSCTTY──▶ launcher ──fork──▶ bash
   session leader = launcher（监督者），bash 是它的子进程、另一个进程组。
```

## 2. 实测（原样摘录）

```text
A. nofork
  IDS 7 7 6 7          # pid=7 pgrp=7 sid=6 tpgid=7   ← 命令自己就是前台进程组
  session_survived_ctrl_c: true
  winch2_delivered: true
  jobs_has_running: true
  reaped_after_exit: true

B. fork
  IDS 15 15 13 15      # pid=15 pgrp=15 sid=13 tpgid=15  ← sid=13 是 launcher
  session_survived_ctrl_c: true
  winch2_delivered: true
  jobs_has_running: true
  reaped_after_exit: true
```

（两个形状都跑了两轮；首轮第一次 resize 的 `WINCH` 探针在两边都漏了一次，
原因是 resize 与“提示符尚未就绪”竞态，第二轮在提示符稳定后重发即通过。
这个漏报本身不是结论，如实保留。）

## 3. 怎么读这组数

**B 形状对 bash 是能工作的**，但原因值得警惕：bash 启动时会自己
`setpgid(0, 0)` + `tcsetpgrp(0, getpid())`，从非 leader 的监督者手里**抢走**前台进程组
（所以 `sid=13` 仍是 launcher，`tpgid=15` 已经是 bash）。也就是说：

- 正确性依赖 **payload 自己会做作业控制接管**；
- 而设计里 `sandbox-pty` 的第二类 payload 是 **pwsh**，还有未来的 shell——
  没有任何证据表明它们做同样的接管；
- 若 payload 不接管，前台进程组留在 launcher 上：Ctrl-C 打给监督者，
  监督者死掉而 payload 可能继续活着（幽灵会话），`tcgetpgrp` 也不再回答“谁在前台”。

A 形状不需要任何接管：`setsid`/`TIOCSCTTY` 由 node-pty 在 launcher 身上做一次，
launcher 原地 exec，会话所有者从始至终是同一个进程。**没有可被 payload 行为破坏的前提。**

## 4. 选择与代价

选择 **A（不 fork）**，理由按权重：

1. **单一所有者**：不依赖 payload 的作业控制实现；pwsh 与未来 shell 不需要各自“证明会接管”。
2. **身份正确**：宿主看到的 pty 子进程 pid 就是 shell 的 pid（信号、dispose、`/proc` 审计都指向真身）。
3. **更少活动件**：少一次 fork、少一个 `waitpid` 监督者、少一套 exit 映射。
4. `execve` 后 Landlock 域继续生效（内核语义），自锁与 exec 可以同进程完成——
   这正是现状 `--confined-exec-stream` 子进程分支已经在做的事，只是少了 fork。

代价：

- 新的启动臂 `--pty-exec` **不提供** `exit.json` / `--exit-passthrough`：
  PTY 的完成态由终端协议（提示符标记/退出）观测，不消费进程退出码。
- launcher 无法在 payload 之后继续存活去“观察/收尸”；PTY 不需要，
  一次性子进程（grep/glob）仍走 fork 的流式臂。
- 启动失败只能在 `execve` 之前通过 fd 3 握手报告一次；之后进程就是 shell 本身。

## 5. 本 PoC 没有回答的（留给 P2 验收）

- pwsh 作为 payload 的行为（本机无 pwsh，未测）。
- 真实 `--pty-exec` 臂 + Landlock + netns 的端到端（实现阶段）。
- 宿主 `spawnTerminal` 对“子进程即 shell”的 pid/退出语义假设（读代码倾向成立，需实测）。

因此 B2 的关闭条件是 03 的 **A11**（Ctrl-C 中断当前命令而 shell 存活、SIGWINCH 生效、
`tcgetpgrp` 指向 shell 的前台作业、后台 `jobs` 可见、`exit` 后会话回收），
不是本文件。
