# 02 — 策略模型与表达能力

> 本文定义 `ExecutionPlan` 是什么、从哪来、能被哪些内核机制表达、以及哪些事**明确做不到**。
> 所有“现状”结论都指向 a1-cut 的具体文件；所有“目标”都是提案。

---

## 1. 从“模式 + 一个根”升级为“可见性计划”

### 1.1 现状：策略词汇太窄

宿主沙箱的策略类型（`packages/sandbox/sandbox/src/index.ts`）只有：

```ts
interface SandboxExecutionPolicy {
  mode: 'read-only' | 'workspace-write' | 'danger-full-access'
  workspaceRoot: string
  additionalWritableRoots?: readonly string[]
}
```

注意三件事：

1. **没有“读”这一维。** 源码注释写明：“`read-only` permits only required sinks such as
   `/dev/null`; `workspace-write` also permits the workspace…”。也就是说
   `read-only` 限制的是**写**，读仍然到处可读。
2. **实现印证了这一点。** `packages/sandbox/sandbox-local/src/profiles.ts:17` 的 bwrap
   参数是 `--ro-bind / /`：**整盘挂载、全部可读**，只把写收窄。
3. **写也只能到“一个根 + 额外根”。** PTY 侧更窄：`terminal-pty.ts#narrowSandboxPolicy`
   只挑“包含当前目录的最深写目录”作为唯一可写根；多写根直接表达不出来。

所以“bash 只能读 A、写 B 和 C”在今天的策略层**没有字段可写**。这不是被拒绝，是模型缺失。

### 1.2 目标：`ExecutionPlan`

```ts
interface ExecutionPlan {
  readonly schema: 'execution-plan/1'
  readonly identity: {
    memberInstanceId: string
    instanceGeneration: number
    sessionId: string
    toolBindingIdentity: string
    policyRevision: string
  }
  readonly executor:
    | 'sandbox-process'
    | 'sandbox-pty'
    | 'provider-substitute'
    | 'in-process'
    | 'mcp-gateway'
  readonly visibility: {
    readonly read: PathRuleSet      // 允许读的子树（默认拒绝）
    readonly write: PathRuleSet     // 允许写的子树（可写不可读也能表达）
    readonly exec: PathRuleSet      // 允许执行的程序（默认拒绝）
    readonly runtime: RuntimeAllowance  // 运行必需、显式、封闭、可审计
  }
  readonly network: {
    readonly mode: 'deny' | 'allow'
    readonly hosts?: readonly string[]
  }
  readonly process: {
    readonly authorization: 'allow' | 'ask' | 'deny'
    readonly programs: readonly string[]
  }
  readonly budget: {
    readonly timeoutMs?: number
    readonly maxOutputBytes?: number
    readonly maxProcesses?: number
  }
  readonly digest: string          // 内容指纹，进事实、进会话键
}
```

`RuntimeAllowance` 不是“其他”，而是一个**命名的、封闭的清单**：

```ts
interface RuntimeAllowance {
  readonly paths: readonly {
    readonly path: string
    readonly rights: ('read' | 'write' | 'exec')[]
    readonly reason: string        // 为什么必须开放；禁止空字符串
  }[]
}
```

规则：**只允许编译器添加运行时白名单，运行期任何代码都不能追加。**
这样“沙箱为了能跑而放宽了一点”永远是一份可审查的清单，而不是散落的特判。

---

## 2. 编译规则

```text
输入：MemberPolicy（ceiling(template)） + ToolBinding（lane(template, tool)） + Deployment（模式、平台）
输出：ExecutionPlan 或 一个 typed refusal
```

1. **两轴不变**：`plan.visibility ⊆ ceiling(template) ∩ lane(template, tool)`。lane 只能收窄。
   右因子的成员维度由蓝图 v6 的 `toolBindings[].memberTemplateId` 提供（见 05）；
   v6 之前它不存在，这一维是本次断代的根因。
2. **执行器来自挂载描述**，不由编译器猜。编译器只校验“这个描述与该工具注入的 face 一致”。
3. **不可表达就拒绝**，绝不近似。至少包括：
   - `mode: all`（没有白名单就无法转成默认拒绝）；
   - 一个 `deny` 严格嵌套在一个 `allow` 之内（白名单式内核没有负规则）；
   - `ask` 被当作 `allow` 编译；
   - 网络 `deny` 但后端探测报告不强制。
4. **代际与摘要**：`digest = hash(canonical(plan 去掉 digest 字段))`。
   会话键、事实、guard 都用 digest，不用“时间戳”或“看起来一样”。
5. **缓存粒度**：`(binding, toolBinding, generation)`。一次编译，多次调用复用；
   代际变化即失效。**不做每调用编译。**
6. **无 binding 即未绑定**：v6 里某个模板没有为某个工具声明 binding，表示该工具
   **对该模板不可用**（准入给 `TOOL_NOT_BOUND`），而不是“继承团队级 lane”。
   不存在隐式的团队级 lane，也不存在“缺省继承上界”。

### 2.1 ceiling 与 lane 的关系（复述，避免误读）

- ceiling **按模板**声明（`memberIoCeilings[].templateId`），回答“这个模板的成员最多能做什么”。
- lane **按（模板，工具）**声明（`toolBindings[].memberTemplateId` + `owner` + `name`），
  回答“这个工具在这个模板里还要再小多少”。
- 因此 lane 不能给工具加权限；但**不同工具可以有互不包含的 lane**：
  `bash → A`、`grep → B` 是合法且本次要支持的目标（#855 的核心诉求）。
  两个工具之间没有“并集”或“继承”关系——谁也不能借另一个工具的 lane 读到东西。
- 需要“互不相关的独立**成员**”时仍然用两个成员；v6 解决的是**同一成员内**的逐工具差异。

---

## 3. 表达能力矩阵

| 能力 | Landlock（白名单） | mount namespace / bwrap（精确挂载） | 宿主沙箱现状 |
| --- | --- | --- | --- |
| 读白名单（默认拒绝） | ✅ 支持（READ_FILE / READ_DIR） | ✅ 支持（只 ro-bind 选中的路径） | ❌ 无此维度 |
| 写白名单 | ✅ 支持 | ✅ 支持 | ⚠️ 只有模式 + 根 |
| 可写但不可读 | ✅ 支持（只给写权限位，不给读位） | ✅ 支持 | ❌ |
| 多个写根 | ✅ 支持 | ✅ 支持 | ⚠️ `additionalWritableRoots`，PTY 未用 |
| 在允许的父目录里隐藏子目录 | ❌ **做不到**（无负规则） | ✅ 支持（干脆不挂载） | ❌ |
| 可执行白名单 | ✅ 支持（EXECUTE） | ✅ 支持（只挂载允许的程序） | ❌ |
| 网络拒绝 | ❌ 不支持 | ✅ 支持（`--unshare-net`） | ⚠️ 取决于后端 |
| `chmod` 限制 | ❌ 同 uid 属主不中介 | ❌ 同样不中介 | ❌ |
| 硬链接内容隔离 | ❌ inode 在允许路径下即可读 | ❌ 同一文件系统内同样可读 | ❌ |

结论：

- **纯 Landlock 能表达“A、B、C 是兄弟目录”的场景**，也就是本提案最常见的场景。
- **如果 B 在 A 里面**，Landlock 无法“允许 A、隐藏 A/B”；必须用 mount namespace，
  或者把允许集合拆成 `A` 的兄弟目录。这是编译期必须**显式拒绝**的形状，
  不能静默放宽成“允许 A”。
- 因此 confiner 需要**两种后端**：`landlock`（默认、无特权）与 `mount`（需要 bwrap，
  能隐藏、能 netns）。plan 声明自己需要哪种能力；后端不满足就拒绝。

### 3.1 参考实现路径

Team 已经有两块现成积木：

1. **策略 → 内核规则**：`packages/runtime/team-sandbox/src/profile.ts#compileExecutionProfile`
   已经能生成读白名单、写根、写不可读、并拒绝不可表达的形状。
2. **自锁启动器**：`packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py`
   的 `--confined-exec-stream` 会先 `PR_SET_NO_NEW_PRIVS` + `landlock_restrict_self`，
   再 `execve` 目标程序；0/1/2 保持继承，握手走 fd 3；还带 netns 能力腿。

把这两块接到 PTY 上，需要一个**不 fork** 的启动臂（提案名 `--pty-exec`）：
自锁、握手、原地 `execve`，让 shell 直接成为 pty 的会话首进程（理由与实测见 01 §3.2、
[`poc/RESULTS.md`](./poc/RESULTS.md)）。一次性子进程继续用现有的 fork 流式臂——
它需要 `exit.json` 与退出码透传，PTY 不需要。
**不需要改宿主源码**：`spawnTerminal({ argv })` 接受任意 argv，启动器就是 argv[0]。

---

## 4. 运行时白名单：必须显式、封闭、可审计

一个进程要能跑，至少需要读 `ld.so`、`libc`、`/proc/self/…`、`/dev/null`、`/dev/urandom`，
以及它自己的可执行文件。这些不开放，沙箱连启动都做不到。

规则：

1. 白名单由**编译器**根据平台生成，不来自配置文件，也不来自运行期探测。
2. 每一条都带 `reason`，且只能是枚举中的值（如 `loader`、`libc`、`proc-self`、
   `device-null`、`program-dir`）。
3. 白名单**进 plan、进 digest、进事实**。审计时能回答“这次执行到底多看见了什么”。
4. 白名单不得包含用户数据目录。若某个部署必须开放（例如 glibc 在某些发行版的位置），
   它以一个**显式的部署级条目**出现，并在启动时打印一次。

> 这是对现状的改进：现在这些“为了让程序跑起来”的放宽分散在注释和代码里
> （见 `subprocess.ts` 关于 `/bin`、`/usr`、`/lib`、`/etc`、`/proc` 的披露），
> 没有一个统一的、可审计的清单。

---

## 5. 网络轴与进程轴

### 5.1 网络

- `network: deny` 必须由**内核**强制（netns），不能靠“不调用网络函数”。
- 后端探测报告不支持时，**拒绝执行**，而不是“假装拒绝”。
- `network: allow` 的 `hosts` 是**声明**，不是内核保证；v1 只承诺 `deny` 的强制性，
  `allow` 的细粒度（域名/端口）需要代理层，列为后续工作。

### 5.2 进程

- `process.authorization` 三态沿用现状（allow / ask / deny）。
- `process.programs` 是**可执行白名单**：shell 只能执行这些程序。
  这直接回答“脚本能不能调用某个工具”的问题，且由内核（Landlock EXECUTE）强制。
- `ask` 只决定“要不要让人点一下”，不改变沙箱；批准不会放宽 `programs`。

---

## 6. 已知漏洞（必须写进文档，不能声称已解决）

| 漏洞 | 说明 | 本提案的处理 |
| --- | --- | --- |
| 硬链接走私 | A 里的一个硬链接指向 B 的 inode；按路径检查认为在 A 内 | 披露；需要 inode 级策略或 `fs.protected_hardlinks` 之外的机制，v1 不承诺 |
| `/proc/<pid>/fd` | 通过另一个进程的 fd 读其已打开文件 | netns/pidns + 只允许读自己的 `/proc/self`；跨进程读取需同 uid + ptrace 权限，部署应关闭 |
| `chmod` | 同 uid 属主可改权限位，Landlock 不中介 | 披露；`chmod` 只作为声明项审计，不作为强制项 |
| 系统目录 | `/bin`、`/usr`、`/lib`、`/etc`、`/proc`、`/dev` 必须可见 | 进运行时白名单；B 若在其中则无法隔离，编译期给出警告 |
| 继承的 fd | 启动器可能把不该给的 fd 传下去 | 启动器关闭除 0/1/2/3 外的所有 fd（现有 `--fd-close` 腿） |
| Unix socket / DBus | 同机 IPC 可绕过文件可见性 | 运行时不挂载相关 socket；披露 |
| 动态链接器注入 | `LD_PRELOAD` 等环境变量 | 启动器清空危险环境变量；plan 的环境白名单只允许显式键 |

---

## 7. 为什么 FS / Web 必须走 provider

一句话：**沙箱只能约束进程，不能约束函数调用。**

- `read` / `write` / `edit` 是宿主进程内的库调用，不开子进程；
  它们最终调用 `ctx.fs` 的方法。控制点只能是“换掉这个 `ctx.fs`”。
- `web_fetch` 同理，最终调用 `ctx.web`。
- 这两类的“提前拒绝”是可行的（目标路径/URL 是显式参数），所以准入层的路径检查
  在这里**保留**，但以 provider 的真实目标为准（符号链接解析后的真实路径）。

因此“通用控制”不是“一个沙箱管所有”，而是：

> **一套策略编译 → 两种执行器落地。**
> 有进程的用沙箱；没进程的用 provider 替换。两者消费**同一个 `ExecutionPlan`**，
> 这样“权限计算结果”只有一个来源，不会出现两个评估器各说各话。
