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

`identity.instanceGeneration` 是**成员实例第几次创建**；自本轮（S4=B）起它**不再**复用
overlay 的 `generation`（权限被改过几次）。两个数拆开后 `policyRevision` 的指纹材料随之变化，
已持久化版本号与缓存键会失效一次，一次性迁移与双读过渡见 `03` P6（`legacy-generation-reuse`）。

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
输入：MemberCeiling（teamTemplate.members[].ioCeiling）
    + Lane（同成员 tools.<name>.io，缺省 = ceiling）
    + Route（同成员 tools.<name>.route，缺省 self；决定“谁来执行”，见 05 §2.12）
    + Deployment（模式、平台、后端能力）
输出：ExecutionPlan 或 一个 typed refusal
      （`constraintMethod: none` 的工具不产生执行计划条目，见第 4 条）
```

1. **两轴不变**：`plan.visibility ⊆ ceiling(member) ∩ lane(member, tool)`。lane 只能收窄。
   右因子的成员维度由蓝图 v6 的 `teamTemplate.members[].tools` 提供（见 05 §2）；
   v6 之前它不存在（`toolBindings` 没有成员维度），这一维是本次断代的根因。
2. **执行器由 `constraintMethod` 决定**，不看 `source`、也不由编译器猜：`registry.tools[].constraintMethod`
   （`fs`/`subprocess`/`pty`/`none`）选定 01 §2 五种执行器之一，编译器只校验
   “声明的 lane 与该执行器能强制的 lane 相容”（05 §2.3 的表）。`source` 只做登记说明，
   **不参与装配、不参与校验**。
3. **“谁来执行”先于“怎么执行”**：`route` 的判定顺序是 `authorization: deny` → `route: leader`
   → `authorization: ask` → 编译 → 执行（05 §2.12）。`route: leader` 的调用在 guard pre-execute
   就被截走，**不产生成员执行计划**——它由 Leader 用 **Leader 自己的**有效计划代执行；
   因此本编译器只为 `route: self` 的格子产出 plan。
4. **`constraintMethod: none` 不产生执行计划条目**：装置不接管、不加限，按宿主原路径直接调用。
   编译结果对这些工具记 `governed: false`；事实账本只记“调用发生 + 未受管”。
   它们仍受 `capabilityPolicy`、成员 `authorization: deny` 与 `route: leader` 约束——
   这三项都在装配之前判定（05 §2.3）。
5. **不可表达就拒绝**，绝不近似。至少包括：
   - `mode: all`（没有白名单就无法转成默认拒绝）；
   - 一个 `deny` 严格嵌套在一个 `allow` 之内，且当前后端没有 `hideSubtree` 能力；
   - `ask` 被当作 `allow` 编译；
   - 网络 `deny` 但后端探测报告不强制；
   - 平台非 Linux（04 问题 6）。
6. **代际与摘要**：`digest = hash(canonical(plan 去掉 digest 字段))`。
   会话键、事实、guard 都用 digest，不用“时间戳”或“看起来一样”。
7. **缓存粒度**：`(member, tool, generation, stateDigest)`。这里的 `generation` 是**成员实例代际**
   （`instanceGeneration`，不再是 overlay 代际），`stateDigest` 是有效策略（含运行时 overlay
   的最高快照代际）的摘要。**两个都要**：只带 `generation` 无法承载“运行中 overlay 变了
   但成员代际没变”的情况（08 §10 C6）。一次编译，多次调用复用；任一因子变化即失效。
   **不做每调用编译。** 带声明的调用不参与缓存复用：调用级 plan 由 `策略 plan + 声明` 现场合成。
8. **未选中即不可用**：v6 里某个成员没有在 `tools:` 里写某个工具，表示该工具
   **对该成员不可用**（准入给 `TOOL_NOT_SELECTED`），而不是“继承团队级 lane”。
   不存在隐式的团队级 lane，也不存在“缺省继承上界”。

### 2.1 ceiling 与 lane 的关系（复述，避免误读）

- ceiling **按成员**声明（`ioCeiling`，必填），回答“这个成员最多能做什么”。
- lane **按（成员，工具）**声明（`tools.<name>.io`），回答“这个工具在这个成员里还要再小多少”；
  **不写 `io` = lane 就是 ceiling**（一个明确的取值，不是“无限制”，plan 里记 `laneSource: 'ceiling'`）。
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

- **纯 Landlock 能表达“A、B、C 是兄弟目录”的场景**，也就是本提案最常见的场景；
  它还能自己 `unshare(CLONE_NEWUSER|CLONE_NEWNET)` 禁网（不依赖 bwrap，见 §3.2）。
- **如果 B 在 A 里面**，Landlock 无法“允许 A、隐藏 A/B”；mount namespace 可以
  （实测 `--tmpfs` / `--bind /dev/null` 两种隐藏方式都成立，见
  [`poc/RESULTS-SANDBOX.md`](./poc/RESULTS-SANDBOX.md)），但 bwrap 必然多 fork 一层，
  **不能用于 PTY**。这是编译期必须**显式拒绝**的形状，不能静默放宽成“允许 A”。
- 所以 confiner 不是一个后端，而是**一个适配器 + 若干可选后端**（§3.2）：
  plan 声明自己需要哪些能力；后端不满足就拒绝，不降级。

### 3.2 沙箱适配器（04 问题 1 的裁决落地）

```ts
interface SandboxBackend {
  readonly id: 'landlock' | 'mount'
  readonly capabilities: {
    readAllowList: boolean
    writeAllowList: boolean
    execAllowList: boolean
    hideSubtree: boolean      // 在允许的父目录里藏掉已知子路径
    networkDeny: boolean
    ptySafe: boolean          // 能否不 fork 就成为终端所有者
  }
  probe(): { ok: true } | { ok: false; reason: string }
  build(plan: ExecutionPlan): LaunchSpec | Refusal
}
```

| 后端 | 依赖 | 能力 | `ptySafe` | 何时被选中 |
| --- | --- | --- | --- | --- |
| `landlock` | 无（内核 ≥ 5.13；`unshare` 走 ctypes） | 读/写/执行白名单、禁网、`hideSubtree: false` | ✅ | **默认**；plan 不需要 `hideSubtree` 时 |
| `mount`（bwrap） | 部署需装 bwrap 且允许 userns | 精确挂载、`hideSubtree: true`、禁网 | ❌（实测多 fork 一层，payload 不是会话首进程） | 仅当 plan 需要 `hideSubtree` 且执行器不是 `sandbox-pty` |

选择发生在**编译期**：`requiredCapabilities(plan)` → 第一个 `probe().ok` 且覆盖所需能力
且 `(executor !== 'sandbox-pty' || ptySafe)` 的后端；一个都没有 → `SANDBOX_BACKEND_UNAVAILABLE`。
运行期没有“试试看不行再换一个”。

两个后端产出**同一个 `LaunchSpec`**（argv + 策略文件 + fd 3 握手），
`terminal-pty` 与 `subprocess` 只知道 `LaunchSpec`，不知道后面是哪个后端；
将来加 macOS seatbelt 只是新增一个实现，编译规则不动。

### 3.3 参考实现路径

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

### 5.1.1 权限层级的代码事实

权限不是“一张表”，而是**八层、三条轴**（L1 `teamHardEnvelope`、L2 `permissionMutationEnvelope`、
L3 `teamEnvelope`/`memberEnvelopes`、L4 成员 I/O 上限、L5 模板静态权限、L6 运行时可写 overlay、
L7 PolicyState、L8 单次审批）。逐层权威载体、谁能改、生效点、是否需开新团队，
唯一权威 = [`07-PERMISSION-AUTHORITY.md`](./07-PERMISSION-AUTHORITY.md) §1。
本文只用它的两个结论：**运行时唯一可写的是 L6（overlay 代际）**；
**L3/L4/L5 与 `policyStates` 定义在运行时没有任何写入路径**。

### 5.2 进程

- `process.authorization` 三态沿用现状（allow / ask / deny），来自成员 `tools.<name>.authorization`。
- `constraintMethod: none` 的进程类工具（含作者给 `bash` 填 `none`）**不产生 plan、不进沙箱、
  不产生 IO 事实**，按宿主原路径直接调用；事实只记 `governed: false`（05 §2.3 的“逃生舱”）。
  这是作者明确放弃管制，必须写进作者文档。
- `route: leader` 的格子不在本执行器面内执行：调用被转成携带完整 payload 的处理请求交给 Leader，
  由 Leader 用**自己的**有效计划代执行（05 §2.12.1），事实记 `executedBy: leader`。
- `process.programs` 是**可执行白名单**：shell 只能执行这些程序。
  这直接回答“脚本能不能调用某个工具”的问题，且由内核（Landlock EXECUTE）强制。
**两类 `ask` 必须分开命名**（04 问题 5）。混用是过去所有歧义的来源：

| 类别 | 回答什么 | 触发者 | 生效点 |
| --- | --- | --- | --- |
| 进程级 ask | 这次工具调用**能不能执行** | harness（`tools.<name>.authorization: ask`） | 准入层，模型无法跳过 |
| 权限 ask | 这次调用**能触碰哪些路径/范围** | **模型用 `permission_ask` 包裹目标调用**（权限请求 + 原因摘要 + `tool_call` payload） | 编译前，作为 plan 的输入之一 |

- **进程级 ask**：判定 → 若 `ask` 则等待 → 拿到结果后按当前有效策略编译 → 执行。
  顺序固定，**没有令牌**：批准只是“可以继续”，不携带任何权限内容，
  不能延后兑换，不能重放；等待期间策略变了，跑的就是变后的那一份 plan。
- **权限 ask**：模型若认为本次调用会触碰**有效策略**中标记为 ask 的区域，
  必须在**同一次工具调用**里用 `permission_ask` 包裹目标调用：申报读/写/web 范围 + 原因摘要 +
  要真正执行的 `tool_call` payload；缺一即 `PERMISSION_ASK_MALFORMED`。
  - **有效策略**：需要两套运算，不能笼统说成“交集”（07 §5#7）。
    - **权限效应轴**（allow / ask / deny）：**分层 precedence** —— 成员运行时 overlay >
      模板静态 lane > 蓝图基线；同一层 `deny > ask > allow`；更具体层的规则压过上层。
    - **I/O 轴**（路径与网络的具体范围）：**交集** —— `EffectiveIO ⊆ member ceiling ∩ tool restriction`。
    - **“已生效的运行时变更”** = `permission_overlays` 里该成员实例的最高 `generation` 快照。
      **没有 revision 概念**，也**不**产生新蓝图 / 新团队 / 新会话（07 §0）。
    - 现状缺口（07 G1/G2）：live 路径目前只让 **收窄** 真正生效，耐久 `allow` 不能加宽编译结果。
      是否本轮接通合并决策面，见 04 补充裁决项。
  - 没有用 `permission_ask` 包裹 → 按有效策略编译并执行；撞上 ask 区域就是 `POLICY_ASK_REQUIRED`，**不自动转审批**。
  - 用 `permission_ask` 包裹 → 一次交互 → 批准后由 harness **直接执行内嵌的 `tool_call` payload**：
    一次 `permission_ask` 调用 = 一次交互 + 一次执行，模型不需要再发一次调用。
  - 申报范围必须落在 ask 区域内，否则 `ASK_SCOPE_NOT_ASKABLE`：
    allow 区不需要问，deny 区永不可问，越界一律拒绝。
  - 两类 ask 同时命中时**合并为一次交互**（一个面板、一次批准、一条审计）：
    被包裹的目标工具若 `authorization: ask`，两层 ask 进同一次批准。
- **禁止的只有“调用内的自动回退与提权”**：进程被内核拒绝后不得自动放宽/重试/提权，
  返回带路径与规则的 `PLAN_DENIED_AT_KERNEL`。**agent 运行中提权是允许的**，但必须是
  一次新的、显式的、被记录的动作：带 ask 的重新调用，或给 leader 发信请求调整权限
  （须落在 `permissionMutationEnvelope` 内）。
  这类调整**不是**蓝图修订，**不产生**新 revision / 新 plan 文件 / 新团队或新会话：
  它就是“已生效的 leader 运行时权限变更”，直接参与下一次有效策略的合成。
  不可行的只是“同一次调用里偷偷扩大自己的范围”。
  超出 `permissionMutationEnvelope` 的调整**不能**在团队运行中完成，必须停下、改蓝图、
  开新团队——边界由 07 逐条核对代码后给出。
- **PTY 的边界**：进程级 ask 可用；权限 ask 只能声明“可能触碰的范围”，不能承诺精确。
  声明范围是**上界**，内核仍按实际路径放行/拒绝——不精确就报 `PLAN_DENIED_AT_KERNEL`，
  不因此退回“先跑再看”的模式。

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

---

## 8. 拒绝码的权威分布（不要各写一套）

代码是**分散在四张表**里的，每张表只有一个负责人；新增码前先查这里，避免同义码：

| 表 | 归属 | 覆盖 |
| --- | --- | --- |
| [`05-BLUEPRINT-V6.md`](./05-BLUEPRINT-V6.md) §3.2 | 蓝图解析与编译期（S1–S4） | `BLUEPRINT_*`、`REALM_DECLARATION_*`、`PLAN_UNEXPRESSIBLE`、`SANDBOX_PLATFORM_UNSUPPORTED`、`SANDBOX_BACKEND_UNAVAILABLE` |
| [`08-ASK-MODEL.md`](./08-ASK-MODEL.md) §12 | 审批与运行期授权 | `POLICY_ASK_REQUIRED`、`PERMISSION_ASK_*`、`ASK_SCOPE_NOT_ASKABLE`、`POLICY_REAUTHORIZATION_REQUIRED` 等 |
| [`07-PERMISSION-AUTHORITY.md`](./07-PERMISSION-AUTHORITY.md) §4 | 现状缺口与既有码 | `PERMISSION_AUTHORITY_CEILING_INSUFFICIENT`、`PERMISSION_EFFECT_CONTEXT_UNAVAILABLE`、`EXPOSURE_*`（历史码，无生产者） |
| 本文 §5.2 与 [`01`](./01-EXECUTION-ARCHITECTURE.md) §6.2 | 执行器与准入 | `PLAN_MISSING`、`PLAN_STALE`、`PLAN_DENIED_AT_KERNEL`、`TOOL_NOT_SELECTED`、`PTY_*`、`PROVIDER_TARGET_DENIED` |

规则：

1. **同义码禁止并存**：平台不支持与后端不可用是两个原因，两个码（`SANDBOX_PLATFORM_UNSUPPORTED`
   vs `SANDBOX_BACKEND_UNAVAILABLE`）；反之一个原因不允许两个码。
2. 任何码第一次出现时必须在对应表里有：触发条件、英文消息模板、槽位。
3. `ASK_SCOPE_NOT_ASKABLE` 由 08 定义，05 只引用，不重定义。

