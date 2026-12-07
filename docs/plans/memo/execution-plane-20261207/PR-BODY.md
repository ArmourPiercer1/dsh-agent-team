# 设计提案：执行面重构 —— 一次编译，两种执行器

> 本 PR **只新增设计文档**，不改任何产品代码、不改权威指针、不删模块。
> 目的是把“下一版工具调用控制架构”讲清楚，供审查与迭代；裁决后按文档里的 P0–P5 分阶段实施。

- 设计基线：`origin/vnext/a1-cut` @ `6bd11edb9`（R158）
- 文档入口：[`docs/plans/memo/execution-plane-20261207/README.md`](./docs/plans/memo/execution-plane-20261207/README.md)

---

## 1. 为什么要改

当前架构（a1-cut）已经比旧路线收敛很多：删掉了 per-family body 与影子工具，
改为挂载未修改的宿主模块，并有一个统一的准入点（`tools/pre-execute` + `tools.guard`）。
但它在“控制从哪里来”这件事上仍然是**按工具名枚举**：

- `admission.ts` 里有一张 `TOOL_AXES` 表，把 13 个工具名映射到 4 条轴；
- `locatorOf` 按工具名猜参数键（`path` / `pattern` / `cwd`），猜不到就用 `workspaceRoot` 兜底；
- 表里没有的工具名一律拒绝，新增工具必须改准入代码。

这带来三个具体问题：

1. **用预测代替强制。** 对 `grep`/`bash` 这类会拉起进程的工具，执行前猜“它会读哪些路径”
   并不可靠（`$(...)`、变量、编译好的二进制都能绕过）。可靠的做法是让进程**看不见**。
2. **PTY 没有读轴。** 现在 bash 用的是宿主沙箱（`--ro-bind / /`，整盘可读、只限制写），
   策略模型也只有“一个模式 + 一个可写根”，所以“读 A、写 B 和 C”在策略层就没有字段。
3. **两层评估器可能不一致。** 准入按 per-tool lane 判，provider 按 effective policy 判；
   没有不变量保证两者读的是同一个对象。

---

## 2. 提案

**把问题从“这次带这些参数的调用允不允许执行”，改成“这次执行的环境应该长什么样”。**

1. **一个编译器**：`ceiling ∩ toolLane → ExecutionPlan`
   （可见性：读/写/可执行/运行时白名单；网络；进程；预算；身份；代际；digest）。
2. **两种执行器**：
   - 有进程的（`sandbox-process` / `sandbox-pty`）：plan 决定**造什么沙箱**；
   - 没进程的（`provider-substitute`）：plan 决定**换哪个 provider 实现**；
   - centre 自己的工具走 `in-process`，MCP 走 `mcp-gateway`。
3. **准入层降级**：`tools/pre-execute` 只做身份、代际、进程轴、ask 交互与记账；
   **不再承担“预测读集合”的安全职责**。边界永远在沙箱或 provider。
4. **执行器类别来自挂载，不来自查表**：工具挂进哪个 realm、注入了哪些 face，
   就决定了它的类别。`TOOL_AXES` 与 `locatorOf` 删除。

### 目标调用链

```text
调用 → 绑定（身份/代际） → 取 plan（按代际缓存）
     → 准入（授权/记账/ask，不预测路径）
     → 执行器（来自挂载描述）
         ├─ sandbox-process：按 plan 造沙箱 → spawn(argv) → 结算
         ├─ sandbox-pty：按 plan 造沙箱 → 复用/换会话 → 发送命令 → 结算
         ├─ provider-substitute：realm 内换 fs/web → guard 按真实目标判定
         ├─ in-process：centre 自身权限
         └─ mcp-gateway：server 授权 + 网络轴
     → receipt/批准证据 → 结算（RUNNING → UNKNOWN，绝不重放）
```

### PTY 的关键设计

- 会话键 = `(member, toolBinding, planDigest)`；同 digest 复用，不同则换。
- 换会话流程：`drain（等在途命令）→ snapshot（cwd）→ terminate → spawn(new plan) → replay → send`。
- 换的原因是内核语义：沙箱在 `exec` 时套上，之后只能收紧不能放宽，换权限必须换进程。
- 代价明确：`cd` / `export` / 历史在换会话时丢失；只在权限变化时支付。

---

## 3. 改哪些文件

**新增**：`execution-plan.ts`、`plan-compile.ts`、`plan-rules.ts`、`pty-session.ts`、`pty-launcher.ts`。

**修改**：`admission.ts`（删表）、`admission-port.mjs`（digest/代际）、`centre-install.mjs`
（挂载描述加 executor）、`member-execution.mjs`（代际统一 remount）、`terminal-pty.ts`
（plan + 启动器）、`subprocess.ts`（归因降级为提示）、`install.ts`、`landlock-prelauncher.py`
（新增 `--confined-exec-tty`）、`team-sandbox/profile.ts`（exec 白名单、多写根）。

**删除（P4 后）**：`TOOL_AXES`、`locatorOf` 的参数键表、PTY 路径上的宿主双层沙箱。

**不删**：ask/grant/receipt、realm、耐久事实、结算、崩溃恢复语义。

---

## 4. 分阶段（每阶段可独立合并/回退）

| 阶段 | 内容 | 门 |
| --- | --- | --- |
| P0 | 计划工件 + 影子编译，无行为变更 | 全部蓝图 plan 投影与现有一致 |
| P1 | subprocess 类切 plan | A1/A2/A6/A7 |
| P2 | PTY 类切 plan + 启动器 tty 模式 | A3/A4/A5 |
| P3 | FS/Web provider 消费同一 plan | 等价性测试 |
| P4 | 删表、执行器来自挂载、去双层沙箱 | A5/A8 |
| P5 | 默认打开、删除旧分支 | 全量套件 |

验收用例（含反向对照）见
[`03-MIGRATION-AND-ACCEPTANCE.md`](./docs/plans/memo/execution-plane-20261207/03-MIGRATION-AND-ACCEPTANCE.md) §3。

---

## 5. 明确不做

- 不做调用级读意图预判（`$(...)`、变量、二进制：执行前不可知）。
- 不做“批准即扩权”（批准只解除暂停，不改变 plan）。
- 不做 Windows/macOS 对等实现（v1 只承诺 Linux，见问题 6）。
- 不改宿主源码、不 import 私有 API、不使用 patch-package（`CORE PATCH BUDGET = 0`）。

---

## 6. 需要裁决的 8 个问题

见 [`04-OPEN-QUESTIONS.md`](./docs/plans/memo/execution-plane-20261207/04-OPEN-QUESTIONS.md)，摘要：

1. confiner 后端：推荐 Landlock 默认 + mount 按需，能力不足则拒绝。
2. PTY 换会话触发点：推荐 realm 级统一，face 内换作为优化。
3. 换会话回放：推荐只回放 `cwd` + 模型可见提示。
4. 宿主双层沙箱：推荐 realm 内直通 `sandbox` face，只留内层。
5. `ask` 位置：推荐进程级在准入、路径级在 provider。
6. 平台：推荐 v1 仅 Linux，其他平台拒绝 governed PTY。
7. 旧蓝图：推荐 `read/write = workspaceRoot` 的退化映射 + `legacy: true`。
8. bash 窄 lane：推荐允许但需显式 opt-in + 创建 team 时警告。

---

## 7. 测试计划

- **E1–E3**：等价性（plan vs EffectiveIo、provider 判定序列、开关关闭时字节级不变）。
- **A1–A8**：见 03 §3，每条附“旧实现应当失败”的反向对照。
- **静态断言**：`admission` 模块内不存在按工具名的路径/轴表（A5）。
- **证据**：`dev/agent-workflow/evidence/execution-plane-20261207/`（实施阶段创建）。

---

## 8. 风险

| 风险 | 缓解 |
| --- | --- |
| 启动器握手污染 tty | 握手走 fd 3/文件，不走 stdout |
| 双层沙箱诊断困难 | 问题 4 的直通方案 |
| bwrap/Landlock 缺失 | 探测后拒绝，不降级 |
| 换会话丢状态 | 只回放 cwd；模型可见提示 |
| plan 编译开销 | 按代际缓存，P0 测预算 |
| 旧蓝图不兼容 | 退化映射 + 警告 |

---

## 9. 审查清单

- [ ] 是否同意“准入不预测、边界在执行器”这一职责划分？
- [ ] 是否同意“执行器类别来自挂载描述，而不是工具名表”？
- [ ] 是否同意 PTY 用“会话级沙箱 + 代际换会话”，而不是“每调用换沙箱”？
- [ ] 8 个待裁决问题是否逐条给出结论？
- [ ] P0–P5 的粒度是否适合逐段合并与回退？
- [ ] 是否有遗漏的资产（事实、结算、ask/receipt、realm）需要在设计中保留？
