# R197 — issue #864：成员 `bash` 的读车道在 PTY 路径上不存在（可执行证据）

- 轮次：197（2026-12-07 06:2x CST / 2026-12-06 22:2x UTC）
- 对象：issue #864（读车道被 PTY face 静默丢弃）
- 代码基线：worktree HEAD `5a882edfd`（本证据目录的提交为其子提交）
- 宿主基线（pinned）：`tests/deepseek-harness-test-use` @ `639ed01539` = DSH 0.2.0-rc.2 发布点
- 运行环境：node v24.21.0（直接跑 baseline 的 `.ts`，Node ≥23 的类型剥离）
- 证据性质：**EXECUTED**（两个脚本均在本机跑出日志）＋ **SOURCE**（宿主沙箱三个后端的 grant 构造器）
- 未做：没有起真实团队世界，没有真的 spawn 一个成员 `bash`。本证据证明的是**策略形状与授权面**，不是"某个真实成员读到了某个真实文件"。

## §1 方法

在本 worktree 根目录执行：

```
node dev/agent-workflow/evidence/r197-issue-864/read-lane-differential.mjs
node dev/agent-workflow/evidence/r197-issue-864/host-sandbox-grant-probe.mjs
```

输出分别在同目录 `read-lane-differential.log` / `host-sandbox-grant-probe.log`。

- 脚本 1 导入**本仓库已构建的** `packages/runtime/dist/.../terminal-pty.js::narrowSandboxPolicy` 与 `.../team-sandbox/src/profile.js::compileExecutionProfile`（即产品代码本身，不是复刻）。
- 脚本 2 导入**宿主基线源码** `packages/sandbox/sandbox-local/src/profiles.ts` 的三个纯函数，观察每个 OS 后端真正会被启动的 argv。

## §2 结果 A（`read-lane-differential.log`）：读车道进不了 PTY 策略

三条 lane 的 `write` 完全相同，只有 `read.allow` 不同（`lane-a` / `lane-b` / 空）：

```
READ_LANE_A        -> policy={"mode":"workspace-write","workspaceRoot":"/work/teams/T1/members/A"}
READ_LANE_B        -> policy={"mode":"workspace-write","workspaceRoot":"/work/teams/T1/members/A"}
READ_LANE_DENY_ALL -> policy={"mode":"workspace-write","workspaceRoot":"/work/teams/T1/members/A"}

DIFFERENTIAL: laneA==laneB ? true ; laneA==denyAll ? true
POLICY KEYS: ["mode","workspaceRoot"] ; has-read-dimension=false
```

**读授权完全不影响输出**：连"一条读权限都不给"和"给 lane-b"都编译出逐字节相同的策略，而策略里根本没有读维度。这与 #864 的代码阅读结论一致，且现在可复现。

对照同一条 lane 走 **confined subprocess** 编译器（同一份 `read`/`write`）：

```
READ_LANE_A        -> readPaths=["/work/teams/T1/members/A/lane-a"] writeOnlyPaths=["/work/teams/T1/members/A"]
READ_LANE_B        -> readPaths=["/work/teams/T1/members/A/lane-b"] writeOnlyPaths=["/work/teams/T1/members/A"]
READ_LANE_DENY_ALL -> readPaths=[]                                 writeOnlyPaths=["/work/teams/T1/members/A"]
```

同一份 ceiling，两种执行器：子进程面按 lane 精确编 Landlock 读授权，PTY 面得到的是**同一份两字段策略**。

## §3 结果 B（`host-sandbox-grant-probe.log`）：宿主沙箱没有读旋钮

`SandboxPolicy` 的形状是 `{ mode, workspaceRoot }`（无读字段）。两个受限模式在三个后端上的实参：

```
mode=read-only
  bwrap   : ["--ro-bind","/","/", ...]
  landlock: ["--ro","/","--rw","/dev/null"]
  seatbelt: ["-p","(version 1) (allow default) (deny file-write*) (allow file-write* (literal \"/dev/null\"))"]

mode=workspace-write
  bwrap   : ["--ro-bind","/","/", ..., "--bind","<workspaceRoot>","<workspaceRoot>"]
  landlock: ["--ro","/","--rw","/dev/null","--rw","/tmp","--rw","<workspaceRoot>"]
  seatbelt: ["-p","...(allow default) (deny file-write*) ... (allow file-write* (subpath \"<workspaceRoot>\") ...)"]
```

三个后端在**两种**受限模式下都把读授权给到 `/`：bwrap `--ro-bind / /`、landlock `--ro /`、seatbelt `(allow default)` + 只 deny 写。**mode 只移动写授权**。因此：

1. 成员 PTY shell 的读边界 = **宿主 OS 用户的读权限面（`/`）**，不是 `workspaceRoot`，更不是成员 ceiling 的 read 车道；
2. "把读轴编进宿主 sandbox"（#864 选项 3）在 pinned 宿主上**没有可用的策略字段**：这不是"或许可以扩展"，而是所依赖的公开 seam 本身是写形状的。若要这条路径，必须改宿主 → 按本仓库红线即 `CORE_SEAM_BLOCKER`。

（`danger-full-access` 不在此表内作结论：provider 在该模式下是否仍调用这些构造器取决于实现；本证据不对它下断言。）

## §4 对 #864 原文的两处订正

1. 原文影响段写"只要路径在宿主 sandbox 的单一可写根（workspaceRoot）之内，就能读" —— **偏窄**。真实边界是 `/`（§3）。更准确的表述：读不受 ceiling 约束，只受宿主 OS 用户权限约束；`workspaceRoot` 决定的是**能写哪里**。
2. 原文"未验证：宿主 `sandbox.confine` 的 `workspaceRoot` 之外是否还有其它读约束" —— **已验证**：没有。三个后端都是读 `/` 全量授予。

因此 #864 的选项空间收敛为三个（原选项 3 从"需评估"变为"pinned 宿主上不可行 → CORE_SEAM_BLOCKER"）：① PTY 面在 read 受限时 fail-closed；② 切回 PD-13 confined 面；④ 文档披露。仍需 owner 裁决。

## §5 observed / inferred / 未验证

- **observed（本次执行）**：§2 两条差分与对照；§3 三个后端两种模式的 argv。
- **observed（源码）**：`PtySandboxExecutionPolicy` 只有 `{mode, workspaceRoot, sessionId?}`；`narrowSandboxPolicy` 只读 `effective.write`。
- **inferred（未实测）**：产品组合实际传给 `sandbox.confine` 的 `base.mode` 值（`--permission-mode` 决定）；无论它是 `read-only` 还是 `workspace-write`，§3 的读结论都成立，但"某真实成员 shell 读到了某真实文件"仍需一次真机世界。
- **非声称**：本证据不声称"某条具体跨 lane 读发生了"，也不声称 #863 作者环境里的越界读已逐字节复核。

## §6 附带完成的文档订正（同一轮）

同一不准确表述出现在 #856 修复引入的三处随包文本里，已就地改为"写 = 成员 ceiling；读 = 宿主 OS sandbox（见 #864）"：

- `docs/trial/trial-team.v5.yaml`（`dsh.subprocess/bash` 绑定注释块）
- `docs/TRIAL-GUIDE.md` 两处（工具级执行授权表、第 7 步验收说明）

改的是声明，不改任何蓝图取值；随包 `.48` tag 上的旧文本仍是旧文本，下一次 tag 才生效。
