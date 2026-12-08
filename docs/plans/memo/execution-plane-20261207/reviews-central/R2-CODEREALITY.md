# R2 代码现实审查

- 审查对象：`central/00-INDEX.md`、`01-BLUEPRINT-V6.md`、`02-EXECUTION-PLANE.md`、`03-POLICY-AND-PERMISSION.md`、`04-ASK-AND-APPROVAL.md`、`05-DELIVERY-AND-ACCEPTANCE.md`（开发依据六件套）
- 审查轴：仅"代码现实"——路径是否存在、符号是否存在、现状/目标是否混淆、P0–P6 是否可执行、上游红线、测试基础设施约定
- 审查方式：只读。全部结论附命令与输出摘录；**未修改任何被审文档，未改代码，未提交**
- worktree：`.worktrees/ute-a1-cut-analysis`，分支 `design/execution-plane-20261207`

## 结论

1. **不能按现文开工。** 共 **2 个 Blocker、11 个 Major、9 个 Minor**：两处阶段门按字面执行**不可能通过**（P0 夹具三向矛盾、P4 删 `TOOL_AXES` 但仍有活消费者），必须先改文档。
2. **上游红线未破**：六份文档中没有"patch upstream / 用内部 API / 私有 seam"的措辞；`CORE PATCH BUDGET = 0` 在 `00-INDEX.md` 的"与 #855 / 上游的关系"一节（审查时行号 `:65`）明确写出，未发现 `CORE_SEAM_BLOCKER`。
3. 最严重三条：**B1** P0 要求"全部夹具改写为 v6"同时要求既有 v3 套件全绿，且停条件禁止改断言；**B2** P4 删除 `TOOL_AXES` 导出后 `realm-lane.mjs:501` 会 `Object.keys(undefined)` 直接崩；**M4** `EXEC_PLAN` 开关族全仓零实现、无任何阶段行引入其读取方，却是 P1–P5 的门与回退依据。
4. 六件套的整体质量是"设计清楚、落地坐标粗"：设计法则（两轴、8 层权威、ask 分列）与代码事实高度吻合，问题集中在**文件表与门断言**一层（错包名 2 处、错落点 1 处、假绿断言 2 处、已完成任务重复登记 2 处）。
5. 建议处置顺序：先修 B1/B2（改文档，约 3 行），再修 M1–M3（路径类，5 分钟），再补 M4 的开关引入行；其余 Major/Minor 可与开工并行修。

## Blocker

### B1 — P0 的"夹具全部改写为 v6"与 P0 自己的门互相否证（阶段门恒不通过）

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:54`（文件行）、`:45`（同表 index.ts 行）、`:68-69`（门）、`:346`（停条件 #4）；关联 `:224`（P5 门）

**原文**

- 05:54 `| packages/domain/blueprint/testdata/fixtures.ts | 全部夹具改写为 v6 | 断代后没有双份夹具 |`
- 05:45 `| packages/domain/blueprint/src/index.ts | 版本路由优先识别 6；v3/v4/v5 解析器保留到 P5 | 让新夹具从第一天是 v6，又不提前断代 |`
- 05:68-69 `既有套件全绿：packages/domain/test/t2-blueprint-*.test.ts、…`
- 05:346 停条件 4 `为过门而 skip、删除或改写既有测试的断言。停，恢复测试，按门未过处理；审查记录里点名。`

**代码事实**

```
$ grep -c "schemaVersion: 3" packages/domain/blueprint/testdata/fixtures.ts
32
$ grep -n "schemaVersion: 4\|schemaVersion: 5" packages/domain/blueprint/testdata/fixtures.ts
（无输出）
$ sed -n '29,37p' packages/domain/test/t2-blueprint-parse.test.ts
 * only together with fixtures.ts, never to make the version scan pass — a
 * mirror that is edited to silence a tool stops being a mirror.
 */
const MINIMAL_FACTORY_DECLARED_VERSION = 3

describe('t2 parse: minimal blueprint', () => {
  it('parses the minimal closed document at the version this build declares', () => {
    const bp = parseBlueprint(MINIMAL_BLUEPRINT_SOURCE)
    expect(bp.schemaVersion).toBe(MINIMAL_FACTORY_DECLARED_VERSION)
```

`fixtures.ts` 现存 32 处 `schemaVersion: 3`、**没有** 4/5；`t2-blueprint-parse.test.ts:32-37` 断言 `parseBlueprint(MINIMAL_BLUEPRINT_SOURCE)` 在 **v3** 上解析成功，且文件头注释明确禁止"为了让版本扫描通过而改断言/改夹具"。因此 P0 同时要求：

- (a) 夹具全部改 v6（05:54）→ 32 处 v3 有效夹具被重写；
- (b) v3/v4/v5 解析器保留到 P5（05:45）→ v3 解析路径仍在；
- (c) `t2-blueprint-*.test.ts` 全绿（05:68）→ 需要 v3 有效夹具；
- (d) 不许改断言蒙过门（05:346）。

(a)(c)(d) 三向互斥，P0 门按字面**不可能关闭**。同一问题在 P5 反向重现：`05:224` 的静态断言只查 `schemaVersion: 4|5`，**不查 3**，而 P5 表格（05:215-222）没有 `fixtures.ts` 行——v3 夹具到 P5 变成"没有归属的必删项"，P5 的"全量套件绿"同样过不去。

**建议改法**

1. 05:54 改为：`| testdata/fixtures.ts | 新增 v6 夹具集（新文件 fixtures-v6.ts），v3 夹具原地保留 | 断代前两代夹具并存，删除在 P5 |`；
2. 05:64 静态断言由 `schemaVersion: 4|5` 改为 `4|5`（P0）+ 显式写出"v3 允许，P5 后禁止"，并在 P5 单独加 `3|4|5` 断言；
3. P5 文件表补一行 `packages/domain/blueprint/testdata/fixtures.ts | 删除 v3 夹具，pinned 常量随删 | 唯一语法 |`；
4. 把"断代后没有双份夹具"这句理由从 05:54 移到 P5 段落，避免 P0 被理解为"现在就要断代"。

### B2 — P4 删除 `TOOL_AXES` 导出，但 `realm-lane.mjs` 仍在消费，按表执行即运行时崩溃且门恒不通过

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:192`（删除行）、`:195`（realm-lane 行）、`:198`（门）；被破坏方 `packages/runtime/src/plugin/vnext/realm-lane.mjs`

**原文**

- 05:192 `| packages/runtime/src/plugin/vnext/admission.ts | 删除 TOOL_AXES 与 locatorOf | 准入不再有工具名分支 |`
- 05:195 `| packages/runtime/src/plugin/vnext/realm-lane.mjs | 删除只为双层包裹服务的分支 | 纯删除 |`
- 05:198 `静态断言全仓不再有 TOOL_AXES/locatorOf 的生产消费者；全量套件绿。`

**代码事实**

```
$ grep -n "TOOL_AXES" packages/runtime/src/plugin/vnext/realm-lane.mjs
445: *      an axis (`TOOL_AXES`) — no second module list and no second tool list exist here;
496:  const [{ TOOL_AXES }, { NATIVE_REGISTRATION_ROUTING }, { toolSurfaceNames }] = await Promise.all([
501:  const controlledToolNames = new Set(Object.keys(TOOL_AXES))
509:  if (![...surface].some((name) => controlledToolNames.has(name))) return undefined
555:    const controlledNames = observed.filter((name) => controlledToolNames.has(name))
$ sed -n '495,497p' packages/runtime/src/plugin/vnext/realm-lane.mjs
  const [{ TOOL_AXES }, { NATIVE_REGISTRATION_ROUTING }, { toolSurfaceNames }] = await Promise.all([
    import('./admission.js'),
$ grep -n "TOOL_AXES\[" packages/runtime/src/plugin/vnext/admission.ts
423:  if (TOOL_AXES[toolName as keyof typeof TOOL_AXES] === 'process.exec') return locatorOf(toolName, args) ?? binding?.workspaceRoot
427:  const axis = TOOL_AXES[toolName as keyof typeof TOOL_AXES]
468:  const axis = TOOL_AXES[toolName as keyof typeof TOOL_AXES]
604:        : (TOOL_AXES[toolName as keyof typeof TOOL_AXES] ?? 'fs.read')) as ToolAxis | ...
```

`realm-lane.mjs` 在**运行期**动态 `import('./admission.js')` 并 `Object.keys(TOOL_AXES)`：导出被删后此处是 `Object.keys(undefined)` → `TypeError`，`realm-lane` 的挂载判定整条路失效（不是单测问题，是每个受治成员的生产路径）。同时 `admission.ts` 内部 423/427/468/604 四处用 `TOOL_AXES` 做轴判定，P4 只写"删除"，**没有一行分配这四处判定的替代来源**（centre-install 行只说"执行器类别只从挂载描述读取"，轴判定 ≠ 执行器类别）。05:198 的"全仓无生产消费者"断言因此恒假。

**建议改法**

1. 05:195 改为：`| realm-lane.mjs | controlledToolNames 改从挂载描述（mount spec 的 toolBindingIdentity/lane）取；删除对 admission.TOOL_AXES 的动态 import | TOOL_AXES 的最后一个消费者 |`；
2. P4 表格补一行 `admission.ts | 423/427/468/604 的轴判定改读挂载描述；locatorOf 删除后 process.exec 的 locator 从 plan 的 target 取`；
3. 05:198 断言拆成两条：`git grep -n "export const TOOL_AXES" packages/` 为空；`git grep -n "TOOL_AXES\|locatorOf" packages/runtime/src/plugin` 只剩注释。

## Major

### M1 — `packages/runtime/member-lifecycle` 不存在（错包路径）

**位置**：`03-POLICY-AND-PERMISSION.md:317`
**原文**：`| 两个计数器拆开、缓存键同时带两个数 | packages/runtime/src/plugin/live + packages/runtime/member-lifecycle | A26（两个数正交） |`
**代码事实**

```
$ ls -d packages/runtime/member-lifecycle
ls: cannot access 'packages/runtime/member-lifecycle': No such file or directory
$ ls packages/runtime | grep -i "life\|resid"
lifecycle
member-residency
permission-lifecycle
```

**建议改法**：改为 `packages/runtime/permission-lifecycle`（`switchPolicyState` 与 policy state 视图在此包）或 `packages/runtime/lifecycle`，删除不存在的包名。

### M2 — `tests/fixtures/` 不存在，静态断言指向空路径（门恒真 = 假绿）

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:64`
**原文**：`静态断言：docs/trial/、packages/**/testdata/、tests/fixtures/ 内不存在 schemaVersion: 4|5`
**代码事实**

```
$ ls -d tests/fixtures
ls: cannot access 'tests/fixtures': No such file or directory
$ ls tests
README.md  characterization  deepseek-harness-test-use  homes  kits  mock  paths.mjs  world-factory
$ grep -rn "schemaVersion: 4\|schemaVersion: 5" docs/trial/ packages/*/*/testdata/
docs/trial/trial-team.v5.yaml:100:schemaVersion: 5
```

断言的一半（`docs/trial/`）当时就能抓到 `trial-team.v5.yaml:100`，另一半指向不存在目录，未来若有人把 v5 夹具放进 `tests/` 任何位置都不受检。**建议改法**：改为 `tests/**`（排除 `deepseek-harness-test-use/`），或直接删掉该路径、只留 `docs/trial/` + `packages/**/testdata/`。

### M3 — 停条件要求写回到不存在的文件名，且写回目标不在交付集内

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:350`
**原文**：`…把失败形态与运行命令写回 09 的 PoC 可行性文档与 05-BLUEPRINT-V6.md，重开设计，不以源码证据替代内核面。`
**代码事实**

```
$ ls docs/plans/memo/execution-plane-20261207/central/
00-INDEX.md  01-BLUEPRINT-V6.md  02-EXECUTION-PLANE.md  03-POLICY-AND-PERMISSION.md  04-ASK-AND-APPROVAL.md  05-DELIVERY-AND-ACCEPTANCE.md
$ ls docs/plans/memo/execution-plane-20261207/ | head
09-POC-S1-FEASIBILITY.md  poc  central  ...
```

`central/` 里没有 `05-BLUEPRINT-V6.md`（05 是交付顺序文档，蓝图是 `01`）；`09-POC-S1-FEASIBILITY.md` 在交付六件套之外，写回它等于让执行者改交付集外文件——与"六件套是开发依据"的前提冲突。**建议改法**：`写回 01-BLUEPRINT-V6.md（语法/边界变更）与 05 的 S-1 通过条件段落；PoC 原始日志留在 poc/s1/`。

### M4 — `EXEC_PLAN` 开关族零代码存在，且没有任何阶段行引入它的读取方

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:91`、`:97`、`:156`、`:175`、`:179`、`:220`、`:265`、`:344`、`:359`、`:449`
**原文**：05:91 `A1、A2、A6、A7、A10（子进程部分）在 EXEC_PLAN=subprocess 打开时全绿`；05:220 `| subprocess.ts | 删除 EXEC_PLAN 开关分支 | 新路径是唯一路径 |`；05:449 `P5 之前所有 EXEC_PLAN 开关默认 off，CI 断言默认值`
**代码事实**

```
$ grep -rn "EXEC_PLAN" packages/ --include=*.ts --include=*.mjs
（无输出）
$ grep -rn "PERMISSION_EXEC_OVERLAY_PLANE_UNAVAILABLE" packages/runtime/permission-lifecycle/types.ts
116:  PERMISSION_EXEC_OVERLAY_PLANE_UNAVAILABLE
```

全仓零实现。更关键的是 P1–P6 的**六张文件表里没有任何一行**写着"引入 `EXEC_PLAN` 读取方/默认值"，但每个阶段的门与回退都以"开关打开/关闭"为判据；P5 还要"删除开关分支"，删除对象从未被创建。执行者的两种自然反应都有害：真去实现一个纯为过门的开关（增加死代码），或跳过门（阶段门失去意义）。**建议改法**：在 P1 文件表加一行 `team-services/src/subprocess.ts（或新增 exec-plan-switch.ts） | 引入 EXEC_PLAN 读取点（默认 off）+ 默认值 CI 断言 | 后续所有阶段门与回退以它为判据 |`，并在 05:449 之前明确"开关由 P1 引入、P5 删除"。

### M5 — `.decisions` 结构断言"生产命中只有一处"在现状下即为假，门不可能通过

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:257`
**原文**：`结构断言：grep -rn "\.decisions" packages/runtime/src/plugin 的生产命中只有一处，且就是新入口。`
**代码事实**

```
$ grep -rn "\.decisions" packages/runtime/src/plugin --include=*.ts --include=*.mjs
packages/runtime/src/plugin/vnext/root.ts:3611:  const decision = [...state.decisions].reverse()...
packages/runtime/src/plugin/permission-plane.ts:157:  readonly decisions: PermissionDecisionLane
$ sed -n '3608,3612p' packages/runtime/src/plugin/vnext/root.ts
```

`root.ts:3611` 是 `state.decisions`（vnext state 的决策队列），与 P6 要引入的 `TeamPermissionPlane.decisions` 同名不同源，断言的"只有一处"从第一天就不成立。**建议改法**：把断言收紧到类型名——`grep -rn "permissionPlane.*\.decisions" packages/runtime/src/plugin` 生产命中只有新入口一处；或改为"除 root.ts:3611 的 state.decisions 外无其它命中"，显式写出已知豁免并给行号。

### M6 — "把 `TeamPermissionPlane.decisions` 的引用填进生产路径"已完成，真实缺口在别处（任务错位）

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:244`；相邻 `:242`
**原文**：05:244 `| packages/runtime/src/plugin/vnext/root.ts | 把 TeamPermissionPlane.decisions 的引用填进生产路径 | 合并决策面必须有消费者 |`
**代码事实**

```
$ sed -n '4797,4801p' packages/runtime/src/plugin/vnext/root.ts
        permissionPlaneRef.current = { ... }
$ sed -n '145,158p' packages/runtime/src/plugin/permission-plane.ts
147:interface TeamPermissionPlane
157:  readonly decisions: PermissionDecisionLane
$ grep -n "permissionPlane" packages/runtime/src/plugin/vnext/admission-port.mjs
（无输出）
```

`root.ts` 已经在生产路径上填好 `permissionPlaneRef.current`（含 `decisions`）；`admission-port.mjs` 里**还没有任何** `permissionPlane` 消费。也就是 05:242（admission-port 读三态）与 05:244 描述的是同一件事，而 05:244 写的落点（root.ts）已是现状。执行者会去 root.ts 找活干、找不到，然后**漏掉**真正要改的 `admission-port.mjs` 里的接线。**建议改法**：05:244 改为 `| root.ts | 无需改动（permissionPlaneRef 已填充，见 :4797）；确认 admission-port 拿到的是同一引用 | 合并决策面必须有消费者 |`，把工作量明确压在 `:242`。

### M7 — `mount.ts` 行已成立：`toolBindingIdentity` 与 lane 已经传进面（重复劳动）

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:88`
**原文**：`| packages/runtime/team-services/src/mount.ts | 挂载时把 toolBindingIdentity 与该工具的 lane 传进面 | 面需要知道自己服务的是哪一格 |`
**代码事实**

```
$ sed -n '83,84p' packages/runtime/team-services/src/mount.ts
  readonly execution?: { implementationOrigin: ...; executionBoundary: 'trusted-host' | 'confined-subprocess' | 'delegated-remote' }
$ sed -n '988,993p' packages/runtime/team-services/src/mount.ts
        identity: ..., toolBindingIdentity: ..., effective: ...
```

现状已把 `identity` / `toolBindingIdentity` / `effective` 组成 `ToolBindingRealmSpec` 交给面。P1 真正缺的是"**每个**工具一面"（面数），不是"把字段传进面"。**建议改法**：改为 `| mount.ts | 面键从 binding 粒度下沉到 (memberInstance, toolBindingIdentity) 粒度，并把 lane 随 spec 下发 | 面数 = 该成员 process 类工具数 |`。

### M8 — 02 §5 把 `binding-subprocess:` / `binding-terminals:` 当作既有机制（现状读成目标）

**位置**：`02-EXECUTION-PLANE.md` §5；`05-DELIVERY-AND-ACCEPTANCE.md:110`
**原文**：02 §5 面键写作 `binding:<memberInstanceId>#<toolBindingIdentity>` 及其 `binding-subprocess:` / `binding-terminals:` 变体；05:110 `| install.ts | 每个 process 类工具安装一个受限面，面键带工具身份 | 面数 = 该成员 process 类工具数 |`
**代码事实**

```
$ grep -n "binding:\|binding-subprocess\|binding-terminals\|member-subprocess\|member-terminals" packages/runtime/team-services/src/install.ts
507:  ... 'member-subprocess:'
513:  ... 'member-web:'
519:  ... 'member-terminals:'
881:  key = `${memberInstanceId}#${toolBindingIdentity}`
904:  root.isolate('fs', Symbol('binding:' + key))
$ grep -rn "binding-subprocess\|binding-terminals" packages/
（无输出）
```

今天只有 **fs** 轴是"每 binding 一面"（`binding:<key>`），subprocess/web/terminals 全是**成员级**（`member-*:`），`binding-subprocess:` / `binding-terminals:` 这两个标签在代码里根本不存在。02 §5 用它们当说明性现状，会把"每个 process 工具一面"这个 P2 的核心工作量读成"已有、只是改名"——最可能的结果是漏做 per-binding 进程面。**建议改法**：02 §5 明确写"当前仅 `binding:<key>`（fs）为每 binding 一面；`member-subprocess:` / `member-terminals:` 为成员级，P2 新增 `binding-subprocess:` / `binding-terminals:`"，并在 05:110 的行里写出这三个旧标签名。

### M9 — 01 §1 的"不双解析/删合成路径"与 05 P0 的"v3/v4/v5 保留到 P5"冲突（权威序 01 > 05）

**位置**：`01-BLUEPRINT-V6.md:21`；`05-DELIVERY-AND-ACCEPTANCE.md:45`、`:220`（P5 删 `blueprint-v4.ts`/`blueprint-v5.ts`/`migration-report.ts` 合成）
**原文**：01:21 `断代是硬边界：不迁移…；不双解析（同进程只有 v6 一条解析路径，migration-report.ts 里把旧绑定拼成新形状的合成路径删除）；旧团队重建`
**代码事实**

```
$ grep -n "migration-report" packages/domain/blueprint/src/*.ts
packages/domain/blueprint/src/migration-report.ts
$ grep -n "BLUEPRINT_V4_MEMBER_CEILING_FAMILY\|blueprint-v5" packages/domain/blueprint/src/*.ts | head -3
packages/domain/blueprint/src/blueprint-v4.ts:87: BLUEPRINT_V4_MEMBER_CEILING_FAMILY
packages/domain/blueprint/src/blueprint-v5.ts
$ sed -n '19,21p' docs/plans/memo/execution-plane-20261207/central/00-INDEX.md
（文档权威序 01 > 02 > …）
```

01 把"单解析路径 + 删合成"写成 v6 的**硬边界**（无阶段前缀），05:45 却明确"v3/v4/v5 解析器保留到 P5"。遵守 00-INDEX 的权威序（01 优先）在 P0 就断代，P0 的"既有套件全绿"（含 8 个 `t2-blueprint-*` 与 `a4p1-blueprint-v3-governance`）立刻全红；遵守 05 又违反 01 的"硬边界"。**建议改法**：01:21 加一句时点约束——`（本边界在 P5 关闭；P0–P4 期间 v3/v4/v5 解析器与合成路径按 05 的排期保留，见 05 P5）`，把"目标"与"当前阶段允许"分层写清。

### M10 — 测试运行方式零提及，与仓库测试基础设施约定脱节，而 P2 的内核面门需要实测环境

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:129-133`（P2 门）、`:135-155`（S-1 条件）、`:69-70`（既有套件）
**原文**：05:129 `S-1 清单全部勾上（见下），且证据链接进 P2 第一个提交。`；05:69-70 `既有套件全绿：packages/domain/test/t2-blueprint-*.test.ts、…`
**代码事实**

```
$ grep -n "deepseek-harness-test-use\|DSH_HOME\|homes/\|318[0-9]\|paths.mjs\|vitest\|pnpm test" docs/plans/memo/execution-plane-20261207/central/*.md
（无输出）
```

六个文件里没有任何一处说明测试怎么跑、用哪个宿主基线、DSH_HOME 放哪、端口用哪一族——全部为 0 命中。而 P2 的门是"内核面断言"（Landlock / PTY 真机行为）、S-1 是 PoC，必须有可复现的测试运行时；`docs/TEST_METHODS.md` 的约定是"测试 DSH 源码 = `tests/deepseek-harness-test-use`（0.2.0-rc.2 @ `639ed01539`）、`DSH_HOME = tests/homes/<world>`（必须工作区内）、端口 `3180` 族、路径/版本唯一来源 `tests/paths.mjs`、严禁影响 :3080 稳定实例"。缺这一段，执行者极可能拿 :3080 或 `/tmp` 里的 home 去验内核面。**建议改法**：05 开头加一小节"运行环境"，逐条引用 TEST_METHODS 的四条硬约束，并写明"整套验收不触碰 :3080"。

### M11 — P4 的 `host.ts` 落点里没有 `sandbox.confine`（落点错）

**位置**：`05-DELIVERY-AND-ACCEPTANCE.md:194`
**原文**：`| packages/runtime/src/plugin/host.ts | 移除 PTY 路径上的宿主 sandbox.confine 外层包裹 | 启动器单层，诊断不叠加 |`
**代码事实**

```
$ grep -n "confine" packages/runtime/src/plugin/host.ts
2347:          // confined terminal face is retired from this path; a deployment
$ grep -rn "sandbox\.confine" packages/ --include=*.ts --include=*.mjs
packages/runtime/team-services/src/terminal-pty.ts:18 / :260 / :426   （均为注释）
packages/runtime/team-services/src/install.ts:408                     （注释）
$ ls -d packages/runtime/dist/.../terminal-pty.d.ts
（dist 内同款注释）
```

`host.ts` 里没有任何 `sandbox.confine` 调用，只有一行注释提到 "confined terminal face"。真正的双层包裹叙述在 `terminal-pty.ts:426`（"`sandbox.confine` uses the deployment provider, exactly as shipped"）与上游 pinned 终端后端。执行者打开 `host.ts` 会找不到可删之物，然后要么空手关掉这一行、要么去删无关分支。**建议改法**：落点改为 `packages/runtime/team-services/src/terminal-pty.ts:420-430（去掉对 pinned backend 的 sandbox.confine 委派，改由 launcher 单层）`，并注明"`host.ts` 无需改动"。

## Minor

- **N1 S-1 清单被登记成两个门且证据目录已有文件**：`05:67`（`S-1 清单全勾（清单在 P2 一节，P0 关闭前必须全部勾上）`）与 `05:129`（`S-1 清单全部勾上…证据链接进 P2 第一个提交`）同一份清单要求勾两次、证据交两次。核实：`ls docs/plans/memo/execution-plane-20261207/poc/s1/` → `log-probe-cordis-isolate.txt`、`log-probe-two-pty-domains.txt`、`probe-cordis-isolate.mjs`、`probe-two-pty-domains.mjs`（已有）。建议：P0 只留"清单文件落盘"，勾选唯一归属 P2。
- **N2 `compilePlan` 签名三处不一致**：`05:50` `compilePlan(ceiling, lane, deployment)`；`02:28` `compile(成员上界 ∩ 工具格子 lane, 部署能力, 运行时状态)`；`05:245` "由 `E` 编译 plan（`R` 覆盖 lane、`C` 钳制）"。核实：`ls packages/runtime/member-io-policy/src/` 无 `plan-compile.ts`（新建，无既有签名可锚）。建议统一为 `compilePlan(E, deployment, runtimeState)` 并写清 `E = C ∩ L`。
- **N3 `memberIoCeilings` 的归属包写错**：`05:46` 写"`schema.ts` … `memberIoCeilings` 并入成员 `ioCeiling`"，但该家族在 `blueprint-v4.ts`。核实：`grep -n "BLUEPRINT_V4_MEMBER_CEILING_FAMILY" packages/domain/blueprint/src/*.ts` → `blueprint-v4.ts:87`、`:206`；`schema.ts`/`validate.ts` 无此符号。另：01 §9 要求删 `teamRequirements`，05 的六张文件表无对应行（漏登记）。
- **N4 `centre.resolveBinding` 不是真实符号**：`02:25` 写"`centre.resolveBinding`（vNext 插件里的绑定解析器）"。核实：`grep -rn "resolveBinding" packages/runtime/src/plugin/vnext/*.mjs` → 只有 `admission-port.mjs:405/436/442/520`，是 `installAdmissionPoint({… resolveBinding …})` 的**注入选项**，不是 `centre` 的方法。建议写"admission-port 注入的 `resolveBinding` 回调"。
- **N5 `SandboxBackend` / `LaunchSpec` 未标新建**：`02:178-180` 以定义式语气给出 `SandboxBackend`（`ptySafe`/`probe()`/`build(plan) → LaunchSpec | Refusal`）与 `LaunchSpec`。核实：`grep -rn "SandboxBackend\|LaunchSpec" packages/runtime/sandbox-provider/` → 无输出（`backend.ts` 也不存在，05:113 已标新建，但类型名本身未标）。建议在 02:178 加"（新建，见 05 P2 的 `backend.ts`）"。
- **N6 02 §12 / 04 §9 的错误码几乎全为新增但未标注**：逐码 `grep -rn "<CODE>" packages/` 结果：`PTY_POLICY_STALE` 有 3 处命中（存在）；`TOOL_NOT_SELECTED`、`PLAN_MISSING`、`PLAN_STALE`、`PLAN_DENIED_AT_KERNEL`、`PROVIDER_TARGET_DENIED`、`PTY_SESSION_DRAINING`、`PTY_PLAN_STALE`、`REALM_DECLARATION_UNCONSUMED_TOOL`、`PLAN_UNEXPRESSIBLE`、`SANDBOX_PLATFORM_UNSUPPORTED`、`SANDBOX_BACKEND_UNAVAILABLE`、`POLICY_ASK_REQUIRED`、`ASK_SCOPE_NOT_ASKABLE`、`POLICY_ASK_WITHDRAWN` 全部 0 命中。建议在这些码表上加一列"新建/既有"，避免执行者以为已有实现可对齐。
- **N7 01 的两处引用不可定位**：`01:42` 的消费者写作 `resolve.ts`，全仓有 `admission/resolve.ts`、`lifecycle/resolve.ts`、`agent-setup/capability/resolve.ts` 三个同名文件；`01:135` 的 `v4-authoring-map.ts#inferKind` 未给包名（实际 `packages/domain/vnext-field-mapping/src/v4-authoring-map.ts:120`）。建议都写全路径。
- **N8 §7 交付顺序内部三处不一致**：`05:364` 串行链 `P0 → P1 → P2 → P3 → P4 → P5` **没有 P6**，而 `05:370` 说"P5 必须等 P4 与 P6 都合并后再做"；`05:367` 说"P3 与 P2 文件集不重叠，可由两个 owner 同时做"，`05:368` 又说"P3 的合并必须晚于 P2"（并行开发+强制串行合并，需写明是 rebase 还是冻结）；`05:369` 把 `plan-compile.ts` 只归 P6，但 `05:172`（P3）也改同一文件。建议串行链写成 `P0 → P1 → P2 → {P3, P6} → P4 → P5`，并注明 `plan-compile.ts` 的 P3/P6 段不重叠。
- **N9 `poc/s1/` 行读起来像待办**：`05:56` `| …/poc/s1/ | 记录 S-1 的通过/失败证据与运行命令 |`，但目录里已有 4 个文件（含两份 log）。建议改为"补齐/核对证据与运行命令，已有 `probe-*.mjs` 与对应 log"。

## 核实清单

| 断言 | 核实命令 | 结果 |
| --- | --- | --- |
| `blueprint-v6.ts` 尚未存在（05:44 标新建） | `ls packages/domain/blueprint/src/` | ✅ 不存在；已有 v4/v5/catalog/hash/index/inspect/migration-report/model-preference/parse/schema/snapshot/types/validate |
| `execution-plan.ts`、`plan-compile.ts` 尚未存在（05:48/50 标新建） | `ls packages/runtime/member-io-policy/src/` | ✅ 均不存在；`compile.ts` 导出 `compileMemberPolicy:87`、`compileEffectiveIo:176`、`projectToolIoRestriction:237` |
| `pty-session.ts`、`pty-launcher.ts` 尚未存在（05:111/112 标新建） | `ls packages/runtime/team-services/src/` | ✅ 均不存在 |
| `sandbox-provider/backend.ts` 尚未存在（05:113 标新建） | `ls packages/runtime/sandbox-provider/` | ✅ 不存在；有 `launcher/landlock-prelauncher.py`、`probe-abi.ts`、`phases.ts` 等 |
| `packages/tools/src/permission-ask.ts` 尚未存在（05:123 标新建） | `ls packages/tools/src/` + `grep -rn "permission_ask" packages/` | ✅ 文件不存在；`permission_ask` 全仓 0 命中 |
| `packages/runtime/member-lifecycle` 存在（03:317） | `ls -d packages/runtime/member-lifecycle` | ❌ 不存在（见 M1） |
| `tests/fixtures/` 存在（05:64） | `ls -d tests/fixtures` | ❌ 不存在（见 M2） |
| `docs/plans/.../poc/s1/` 已存在（05:56） | `ls -la docs/plans/memo/execution-plane-20261207/poc/s1/` | ✅ 已存在 4 个文件（两份 probe + 两份 log） |
| `09-POC-S1-FEASIBILITY.md` 存在，`05-BLUEPRINT-V6.md` 不存在（05:350） | `ls docs/plans/memo/execution-plane-20261207/`、`ls central/` | ✅ 09 存在；`05-BLUEPRINT-V6.md` ❌ 不存在（见 M3） |
| 符号 `teamHardEnvelope` | `grep -rn "teamHardEnvelope" packages/domain/blueprint/src/` | ✅ `schema.ts:367`、`validate.ts:1491` |
| 符号 `permissionMutationEnvelope` | 同上 | ✅ `schema.ts:206`、`validate.ts:1490` |
| 符号 `policyStates` | `grep -rn "policyStates" packages/domain/blueprint/src/ packages/runtime/src/plugin/vnext/root.ts` | ✅ `schema.ts:207/405`、`validate.ts:1505`、`root.ts:4645`；当前语法为 `fields: string[]`（v6 `cells` 为目标态） |
| 符号 `capabilities` / `capabilityValuesOf` | `grep -rn "BLUEPRINT_CAPABILITIES_FIELDS\|capabilityValuesOf" packages/` | ✅ `schema.ts:311`、`root.ts:544` |
| 符号 `dispatchGovernedToolCall` | `grep -rn "dispatchGovernedToolCall" packages/runtime/src/plugin/` | ✅ 定义于 `tool-executor-mount.mjs`，`agent-bindings.mjs:393` 导入使用 |
| 符号 `switchPolicyState` | `grep -rn "switchPolicyState" packages/runtime/` | ✅ `governance/service.ts:497`；调用点 `s6-remote.ts:3883` |
| 符号 `instanceGeneration` | `grep -rn "instanceGeneration" packages/runtime/src/ | wc -l` | ✅ 163 处；生产源 `admission.ts:235/334`、`centre-install.mjs:61/111`、`a5sf-governed-realm.mjs` |
| 符号 `governedAuthorityReference` 及 A26 反向对照 | `sed -n '126,150p' packages/runtime/src/plugin/live/a5sf-governed-realm.mjs` | ✅ `:126` 定义，`:146` 返回 `instanceGeneration: generation`（今天是 overlay generation 直接充当实例代际，A26 反向对照成立） |
| `mount.ts` 的 `executionBoundary` | `grep -n "executionBoundary" packages/runtime/team-services/src/mount.ts` | ✅ `:83` 声明、`:986` 使用 `'confined-subprocess'`；`mount.ts:988-993` 已下发 `toolBindingIdentity`（见 M7） |
| `landlock-prelauncher.py` 的 `--pty-exec` | `grep -n "pty-exec\|pty_exec" packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py` | ✅ 0 命中，确为新增（05:114 已标"新增"，02 §6 为设计） |
| 05 门点名的既有测试文件存在 | `ls packages/domain/test/t2-blueprint-*.test.ts`、`ls packages/runtime/test/{a5p2-admission-kernel,a5sf-confined-subprocess,a5p4-lane-hygiene,a3p3-permission-mutation-authority,a3p4-permission-lifecycle-e2e,a5sf-pd20-admission-close}.test.ts`、`ls packages/runtime/test/{vnext-admission,tool-deny-admission}.test.mjs`、`ls packages/runtime/test/a5sf-bl16-grep-realm.test.ts` | ✅ 全部存在（t2-blueprint-* 共 8 个）；`ADM-134` 在 `vnext-admission.test.mjs:7387` |
| `mutation/service.ts` 今天接受 client 的 `cells`（05:53 与 A27 反向对照） | `sed -n '187,259p' packages/runtime/mutation/service.ts` | ✅ `normalizeStateView` 读 `record['cells']`、按 `CAPABILITY_NAME_VALUES` 校验、写回 `state.cells`；所以"只收状态名、携带 cells 即拒"是真实变更 |
| `admission/envelope.ts` 的 `ALL_MUTATION_OPS` / `ENVELOPE_EXEC_OPS`（01 引用） | `grep -n "ALL_MUTATION_OPS\|ENVELOPE_EXEC_OPS" packages/runtime/admission/envelope.ts` | ✅ `:150`（9 个 token）、`:182`，01 的行号引用准确 |
| `CAPABILITY_NAME_VALUES` 位置（01 引用 `:65-83`） | `grep -n "CAPABILITY_NAME_VALUES" packages/domain/policy/src/types.ts` | ✅ `:77`，引用的行段准确 |
| `checkQuota`（01:54 引用 activation） | `grep -n "export function checkQuota" packages/runtime/activation/checks.ts` | ✅ `:482` |
| `EXEC_PLAN` 开关族是否有实现 | `grep -rn "EXEC_PLAN" packages/` | ❌ 0 命中（见 M4） |
| `tests/fixtures` 之外是否还有 v4/v5 蓝图 | `grep -rn "schemaVersion: [45]" docs/trial/ packages/*/*/testdata/` | `docs/trial/trial-team.v5.yaml:100`（1 处）；`testdata` 下只有 32 处 v3（见 B1） |
| 上游红线：书中有无 patch upstream / 内部 API 措辞 | `grep -n "upstream\|上游\|patch\|内部 API\|私有" central/*.md` | ✅ 无违规措辞；`00-INDEX.md` 的"与 #855 / 上游的关系"节（审查时 `:65`）明确 `CORE PATCH BUDGET = 0`，`02:16/252` 明确"调度归上游、本设计不加锁"。**未发现 `CORE_SEAM_BLOCKER`** |
| 测试运行环境（宿主/DSH_HOME/端口）是否写明 | `grep -n "deepseek-harness-test-use\|DSH_HOME\|homes/\|318[0-9]\|paths.mjs" central/*.md` | ❌ 0 命中（见 M10） |
| `TOOL_AXES` / `locatorOf` 的生产消费者 | `grep -rn "TOOL_AXES\|locatorOf" packages/runtime/src/` | `admission.ts:77/93/423/427/468/604`、`realm-lane.mjs:496/501/509/555`（见 B2） |
| `host.ts` 是否有 `sandbox.confine` | `grep -rn "sandbox\.confine" packages/` | 仅 `terminal-pty.ts:18/260/426`、`install.ts:408` 的注释（见 M11） |
| `binding-subprocess:` / `binding-terminals:` 是否存在 | `grep -rn "binding-subprocess\|binding-terminals" packages/` | ❌ 0 命中；现有 `install.ts:507` `member-subprocess:`、`:513` `member-web:`、`:519` `member-terminals:`、`:904` `binding:`（见 M8） |
| `binding:<memberInstanceId>#<toolBindingIdentity>` 是否存在 | `sed -n '881p;904p' packages/runtime/team-services/src/install.ts` | ✅ 存在（fs 轴） |
| `centre.resolveBinding` 符号 | `grep -rn "resolveBinding" packages/runtime/src/plugin/vnext/*.mjs` | 只有 `admission-port.mjs:405/436/442/520`，是注入选项（见 N4） |
| `SandboxBackend` / `LaunchSpec` 符号 | `grep -rn "SandboxBackend\|LaunchSpec" packages/runtime/sandbox-provider/` | ❌ 0 命中（见 N5） |
| `ExecutionProfile` 现有字段（05:115 "增加 exec 白名单与多写根输出"） | `sed -n '54,68p' packages/runtime/team-sandbox/src/profile.ts` | ✅ 现有 `allowPaths`/`networkProfile`/`readPaths`/`writeOnlyPaths`/`readWritePaths`，无 exec 白名单、无多写根输出 → 确为缺口 |
| `admission.ts` 的 `TOOL_AXES:77`、`locatorOf:367`（P4 删除目标） | `grep -n "export const TOOL_AXES\|function locatorOf" packages/runtime/src/plugin/vnext/admission.ts` | ✅ `:77`、`:367` |
| `TeamPermissionPlane` 与 `decisions` 是否已接进生产路径 | `grep -n "permissionPlane" packages/runtime/src/plugin/vnext/root.ts packages/runtime/src/plugin/vnext/admission-port.mjs` | root.ts 有填充（`:4797-4808`）、admission-port 0 命中（见 M6） |
| `.decisions` 生产命中数（05:257 断言） | `grep -rn "\.decisions" packages/runtime/src/plugin` | 2 处：`root.ts:3611`、`permission-plane.ts:157`（见 M5） |
| `memberIoCeilings` 家族所在文件（05:46） | `grep -n "BLUEPRINT_V4_MEMBER_CEILING_FAMILY\|memberIoCeilings" packages/domain/blueprint/src/*.ts` | 在 `blueprint-v4.ts:87/206`，`schema.ts`/`validate.ts` 无（见 N3） |
| `minimal fixture` 版本（P0 夹具门的关键前提） | `sed -n '29,37p' packages/domain/test/t2-blueprint-parse.test.ts` + `grep -c "schemaVersion: 3" packages/domain/blueprint/testdata/fixtures.ts` | 常量 `= 3`、断言 v3 解析成功、32 处 v3 夹具（见 B1） |
| `fixtures.ts` 的导入方（改夹具的爆炸半径） | `grep -rln "testdata/fixtures" packages/` | 20 个文件（含 testkit t6-*、a4p1/a5sr5、t2-* 全系）→ P0 改夹具的影响面远超 05 列出的三家 |
| `docs/trial/trial-team.v5.yaml` 存在且为 v5 | `sed -n '100p' docs/trial/trial-team.v5.yaml` | ✅ `schemaVersion: 5` |
| `poc/s1` 之外的 PoC 证据目录 | `ls docs/plans/memo/execution-plane-20261207/poc/` | 仅 `s1/` |

## 附注（审查边界与过程事实）

1. **只读审查**：本报告未修改任何被审文档、未改代码、未提交。唯一新增文件 = 本文件。
2. **并发编辑**：审查期间 `00-INDEX.md` 被其他写者改动（`git diff --stat docs/.../central/00-INDEX.md` → `1 file changed, 8 insertions(+), 3 deletions(-)`，为术语表补行），因此该文件行号在本报告落笔后偏移 5 行左右；本报告对该文件的引用改用**节名**，其余五份文档（`01`–`05`）审查期间未变化，行号可直接使用。
3. **未覆盖项**：本审查只做"代码现实"，不判断设计法则本身是否自洽（两轴定律、8 层权威表、ask 分列的语义正确性归设计与语义审查）；`04-ASK-AND-APPROVAL.md` 中 `permission_ask` 的协议细节未逐字段与宿主工具契约比对（`packages/tools/src/permission-ask.ts` 为新建，无既有契约可锚）。
4. **口径**：全文"代码事实"均为本 worktree 当前 HEAD 上的只读命令输出；"建议改法"是文档改法，不是实现方案。
