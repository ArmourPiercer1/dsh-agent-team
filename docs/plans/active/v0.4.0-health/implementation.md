# v0.4.0 分批实施计划

> 实施时使用 `superpowers:executing-plans` 或 `superpowers:subagent-driven-development`，从最早未完成的依赖开始。本文是重构线执行清单。

**目标**　让普通会话和 Team 独立安装、统一兑现权限，重建可以持续验证真实行为的工程体系。

**架构**　共享策略、受控执行与 DSH 适配。Team 独立拥有角色、治理、持久事实和协作。普通入口只处理预设、配置和会话。两个入口复用同一组执行契约。

**技术栈**　pnpm 工作区、TypeScript 严格模式、ESM、Cordis、现有 Linux 启动器、Vitest、Node 测试运行器、浏览器旅程、GitHub Actions。以 [架构契约](../../../design/31-v040-rebuild.md)、[体验契约](../../../design/32-v040-experience.md)、[执行协议](README.md)和[验收矩阵](acceptance.md)为依据。

## 全局约束

- 受控测试使用 [测试环境规则](../../../TEST_METHODS.md) 和 `tests/paths.mjs`。只读宿主、独立工作区内的 `tests/homes` 和端口租约。禁止触碰稳定实例、用户数据与真实外部服务。真实模型路由用本地接收器，浏览器只操作测试世界。
- 每小节对应一个独立可审查结果，可拆多个 PR。先写失败用例或固定对照，核实它能捕捉该错误，再实现并按同一输入复跑。纯重构保留已确认的外部结果，已知错误写反例。最后只提交本任务文件，在 PR 记录实际运行范围。没有相关旧套件通过的前置条件。
- 领取任务前对照[并行分工与接口验证](parallel.md)。下列 A–F 是高风险接线的最小实验，每项由已有任务交付。可以提前写单模块实现与反例。只有实验覆盖的操作可以扩展到其他调用方，其他范围继续独立开发。
- 以下新增文件路径是目标，不是已有入口。测试名相对 `tests/v040/`。R1.1 创建 `pnpm v040 check <组>`。R0 探针直接运行，之后每节用同名组验证。读写命令不可双发，只有纯计算可同时比较旧新结果。模块验收完成后删该模块的平行实现和过渡转发。
- 每阶段结束核对[验收矩阵](acceptance.md)中关联场景与 [#918 复核](review.md)。每个兼容例外注明来源、用户影响和复测方法。运行步骤中提到“发布”均受相应版本条件约束。

## 独立审查重点

| 特别容易漏掉的条件 | 应发生的行为 | 对应用例 |
| --- | --- | --- |
| 同预设、同名成员、同工作区、不同激活代 | 工具与凭据不串用，第三个普通会话不受影响 | R0.2、R3.2 |
| 校验后改名、替换目录或在审批中撤权 | 最后提交点阻止越权操作，不凭前一次结果放行 | R2.2、R2.3、R4.2 |
| 消费后启动前、启动后写回前断电 | 不重放，能区分未执行和不确定 | R4.3、R7.1 |
| 热重载、卸载、迟到的服务注册 | 无未受控回退、重复处理器或失踪待办 | R3.2、R5.1、R5.3 |
| 空白安装、旧数据升级、无开发依赖 | 能安装、能定位失败、可恢复原数据 | R1.2、R6.2、R7.1 |

## R0　先暴露不可行的假设

<a id="r01"></a>

### R0.1　隔离开发线与行为基线

- [ ] 核对 v0.3.6、master 和本次规划树。建立重构集成线，带入本次文档。在该线的 `AGENTS.md` 与 `docs/ROUTER_RULES.md` 顶部写明适用范围、入口、交付例外和恢复方式。用仓库现有工具核验旧指针和日志，保留旧验收基线。新计划不继承历史 PASS。照验收规范测量 v0.3.6 的性能样本。
- [ ] 将现有可用工具登记、用户工作流、旧蓝图、安装入口、故障样例转为 `tests/v040/cases/` 下可读样例。留存合成的 v0.3.6 会话、两同模板实例、待审批、已消费、历史结果和旧配置。故意删掉“已消费”样例应使迁移检查报缺。
- [ ] 核对 GitHub 目标分支、标签规则及必需检查。区分仓库工作流与远端保护。首个空功能 PR 到重构线确认不触发现有 master 专用检查。记录最终迁移旧必需检查的顺序，变更限在重构线，保留维护线保护。

### R0.2　独立预设与交互能力

- [ ] 新建 `probes/preset.mjs`。使用 rc31 真实公开预设与隔离服务。两个工作区同一预设分别仅允许读取 A、B，第三个不用该预设。另测同一工作区两会话终端独立。以未受控重复工具作为负控，验证首次调用前所有权、实际服务、恢复和停用。
- [ ] 新建 `probes/surfaces.mjs`。在纯净 Web profile 中验证新建时选择预设、取得可信工作区、阻止未就绪会话执行、显示团队卡、打开成员详情和关闭后返回。在无界面实例验证等待不依赖 Web。记录每个可用的公开导出、触发时机、受限项及替代路径。
- [ ] 运行 `node tests/v040/probes/preset.mjs --host rc31` 和 `node tests/v040/probes/surfaces.mjs --host rc31`。交付实际工具清单、文件访问结果与界面记录。隔离不成立时保留最小失败探针，不开始对外提供该预设。UI 方案遵照体验契约的能力边界。

### R0.3　权限文件与模型选择的实证

- [ ] 在 `probes/config-root.mjs` 分别构造允许子目录写入、全工作区写入且保留配置、底层能力缺失三种环境。对两个后端实测策略正文、整个父目录及替代路径。既要验证受保护对象不变，也要证明正常结果目录可写。
- [ ] 在 `probes/model-route.mjs` 部署三个本地接收器。运行 Leader、Member 默认选择、允许的覆盖、禁止的覆盖、用户切换、恢复和下一步重试。记录每个接收器请求数，禁止目标必须为零。先断言至少一条合法请求实际到达，再核对拒绝路径。只看选择对象或监听器数量不能通过。
- [ ] 两个脚本分别以 `node tests/v040/probes/<脚本名>.mjs --host rc31` 运行。先产出现有版本的结果，再把对照接到 R2 和 R5。确定 DSH 能力与操作系统能力各自造成的限制。R1 可以并行推进。
- [ ] 将 A、C、F 中涉及宿主和 OS 的初测结果放回对应探针。按身份、工具、后端记录支持和拒绝的边界，列出由哪个使用方在新接口上复验。不要把旧版本的探针通过算成接线完成。

## R1　让开发者先能验证一个模块

### R1.1　工作区、运行入口和新检查

- [ ] 在 `package.json`、`pnpm-workspace.yaml`、`scripts/v040/check.mjs`、`scripts/v040/targets.mjs` 定义统一入口。宿主从 `tests/paths.mjs` 解析，每个目标显式列产品、宿主、用例和必要资产。在 `infra/runner.test.mjs` 构造未知组、收集为空、必需宿主缺席、过期记录和环境阻断，均不能报告通过。
- [ ] 用 `node --test tests/v040/infra/runner.test.mjs` 自证，再接通 `pnpm v040 check infra`。新工作流 `.github/workflows/v040-check.yml` 只跑重构线相关新组。定义改动映射，无法归类时扩大到所有已启用组。新旧测试目录和配置分离。
- [ ] 在 `scripts/v040/boundaries.mjs` 用 TypeScript 解析实际导入、重导出、类型、可解析的动态导入和模块别名。未知生产加载目标必须有声明。用反向依赖、内部路径、别名环、无类型 JS 和故意遗漏目录作负控。对接管后的包强制单向。
- [ ] 让 `targets.mjs` 标出接口提供方、使用方、输入和对应实验。用删掉一条调用关系、重命名文件、错误跳过真实实验的反例验证选测。PR 结果列出选中原因、最早失败和下游受阻范围。记录[反馈时间基线](acceptance.md)。

### R1.2　可安装的两个构建目标

- [ ] 在 `scripts/v040/build.mjs`、`packages/session-guard/package.json` 和根产品清单声明两个产物。Team 保留根 Git 标签安装与已有公开入口，独立产品有自己的包名、预设、设置说明和安装包。共享模块随各自构建闭合，不依靠 hoist、仓库路径或另一插件。
- [ ] 用 `packaging/install.test.mjs` 破坏一个入口、一个运行依赖、一份原生启动资产，要求在原因所在处失败。复核旧清单的直接导入、动态加载和 URL，按实际含义处理。验证独立包不含 Team 运行时、存储、远端和客户端。
- [ ] 运行 `pnpm v040 check packaging`，先验证最小合法入口与依赖闭合。独立安装载体要在真实 DSH 上验证，优先用可本地安装的包，若该版本只支持插件目录则交付可校验的独立目录归档。未接通前不得以安装成功证明功能成立。
- [ ] 验证一个宿主准备产物可供两个测试同时使用，不共享可变状态。故意错配平台、锁文件或摘要，要求拒用缓存。取消一条普通增量任务不应影响另一条任务及候选验收。

## R2　通用权限与执行

### R2.1　统一策略与解释

- [ ] 在 `policy/compile.test.ts` 和 `policy/decision.test.ts` 以同主体 grep 可读、bash 禁读、另一实例相反、读写相互独立、ask 不外溢、删除恢复继承为对照。补充规则乱序、路径段相邻、增加硬限制不能扩权的生成用例。
- [ ] 从 `packages/runtime/member-io-policy/src/` 和 `packages/domain/blueprint/src/path-rules.ts` 提取 `packages/policy/src/{compile,decide,resources}.ts`。按设计 §2 实现 `compilePolicy` 和 `decide`。蓝图读取和组织身份留给 Team。用同一判定生成解释与拒绝原因。
- [ ] 运行 `pnpm v040 check policy`。在没有 DSH 与 Team 依赖的隔离环境运行。故意把不同工具的允许范围合并，确认反例失败。
- [ ] 与 R2.2 先做实验 B。将两种来源的输入交给同一判定函数，分别由文件操作和进程计划消费。若要通过读取 Team 内部对象才能表达权限差异，先调整输入，再推广到配置和蓝图。

### R2.2　会话执行、关闭和文件操作

- [ ] 在 `execution/close.test.ts` 用同步屏障把 FS、搜索、Web、已有终端与临时任务停在最终副作用前。触发关闭、换代和审批过期，再释放屏障。拒绝路径的文件变化、启动、终端发送和网络调用均为零。另一团队的同名主体继续工作。
- [ ] 在 `packages/execution/src/{session,invocation,fs,web}.ts` 实现 `openSession` 和会话运行、替换、关闭。迁入实际服务检查，替换 `team-services/src/tool-execution.ts`、`lifecycle/quiesce.ts` 各自维护的准入状态。仅允许内部清理路径收尾。
- [ ] 在 `execution/files.test.ts` 验证新建、原地写、原子替换、批量目标、父目录交换与别名。每个操作的所有目标先验，最后使用时复验实际对象。运行 `pnpm v040 check execution`，关闭失败不得返回已归档。

### R2.3　进程、终端和一次授权

- [ ] 把 `sandbox-paths.ts`、`team-sandbox/src/profile.ts` 的转换统一到 `packages/execution/src/sandbox/{plan,landlock,bwrap}.ts`。迁入 `sandbox-provider/launcher/`，显式记录原生资产与运行依赖。用 `linux/backend.test.ts` 比较静态拒绝、启动探测与真实 IO。为 C6 列出解释器和库的最小依赖，运行最小命令成功，无关系统配置、凭据和私有权限记录用受控样本验证不可读。
- [ ] 在 `packages/execution/src/{process,terminal,one-shot}.ts` 接入原生启动和终端生命周期。复用现有 `pty-launch.ts`、`terminal-pty.ts` 与 `shell-task.ts` 的有效逻辑。工作目录、范围和执行权先于授权消费。用无效目录、未获进程批准和过期授权分别验证零启动。成功、提前退出、取消和截断共用输出清理。禁止返回包装命令与内部标记。
- [ ] 在 `linux/pty.test.ts` 和 `linux/config-root.test.ts` 验证实际文件、工作目录连续、旧后代停止、一次批准未污染常驻终端，以及两个后端的目录保护。运行 `pnpm v040 check linux`。要求拒绝和正向成功成对，环境缺失不能算通过。
- [ ] 先用实验 C 跑最小搜索、常驻终端及撤权对照。与 R4.3 约定临时命令的最后校验和消费顺序。临时任务机制可先完成，真实审批接入另需 E。

## R3　普通会话单独安装

### R3.1　可信配置与权限预览

- [ ] 新建 `guard/config.test.ts`，覆盖工作区根与终端目录不同、多个根、无配置、错键、重复键、链接、配置变化、旧快照恢复、伪造用户确认。把体验文档中的位置和设计示例作为可执行样例，示例目录在测试中明确创建。
- [ ] 实现 `packages/session-guard/src/{config,trust,preview}.ts`。只读一次受信文件版本，严格解析、绑定工作区和摘要、生成工具清单。可信确认与规则数据分离。配置保护不可被授权覆盖，预览显示来源和未承诺的范围。确认操作只接受宿主认证的用户动作。
- [ ] 运行 `pnpm v040 check guard`。修改后旧任务暂停、旧批准失效、用户重载后采用新权限。无效文件不回退上次宽松配置。未选择预设的普通会话可以按原权限编辑文件。

### R3.2　绑定原生工具与安装验收

- [ ] 从 `packages/runtime/team-services/src/{manifest,install,mount}.ts` 与现有 `createAgentBindings` 分离 `packages/dsh-adapter/src/{preset,tools,services,dispose}.ts`。先用实验 A 在新适配器上仅注册一款工具，验证实际服务所有权与调用上下文，再按已验范围扩大清单。取不到唯一绑定时拒绝。按注册的逆序释放。
- [ ] 在 `packages/session-guard/src/index.ts` 装配，交付独立清单、说明与示例。在 `ordinary/preset.test.mjs` 加入未支持工具、插件共存、重复安装、晚到工具、切换预设、重载中断和恢复。先测 FS、搜索、终端，再逐个放入已验 Web 工具。
- [ ] 运行 `pnpm v040 check ordinary --host rc31`。用真实安装包重跑 R0.2 和 R0.3 的隔离与目录保护场景。只安装普通插件必须通过。Team 新版尚未打包时，先与 v0.3.6 隔离验证，R5 补新产品组合。通过 Alpha 条件后可交付独立试用。

## R4　Team 组织与持久事实

### R4.1　蓝图与领域边界

- [ ] 在 `domain/blueprint.test.ts` 对照 v3–v6 原始字节、内容哈希、已绑定旧版与 v7。构造两个模板使用同一工具但限制不同，同模板两个实例持久变更后再次分化。覆盖未知工具、重复限制、越过上界、错误拼写及沙箱能力不匹配。
- [ ] 在 `packages/domain/blueprint/src/` 将共用校验下沉，版本调度单向调用解码器。新增 `blueprint-v7.ts` 和统一输入映射，更新随包示例、版本登记和迁移报告。模板绑定独立于运行覆盖。旧哈希不得由新版序列化重算。
- [ ] 从 `action-router`、`lifecycle` 和 `control/service.ts` 移出共享错误、动作与纯迁移。用 `domain/member.test.ts` 验证唯一 Leader、独立身份、创建和委派分离、归档恢复与永久终止。运行 `pnpm v040 check domain`。

### R4.2　持久授权与实际生效

- [ ] 在 `governance/revision.test.ts` 验证 Leader 可直接调整到范围内、范围外由用户处理、超出硬限制拒绝、宽起点收窄、两位操作人并发写入、删除恢复继承与显式收权。断开权威读取后旧宽权限不可再用。
- [ ] 迁移 `governance/permission-mutation.ts`、`overlay-decision.mjs`、`team-services/src/product-assembly.ts`。实现 `packages/runtime/src/application/permissions.ts` 的唯一变更入口。通过 `packages/storage/repositories/permission-overlays.ts` 读取完整规则与修订。预验目标、条件写入、关闭旧代、重新装配、记录实际生效。
- [ ] 运行 `pnpm v040 check governance`。用最小装配完成实验 D，从真实蓝图和持久决定一直验到磁盘、旧终端和 Web，并在保存后、清理时和重新装配前模拟中断。写入失败、不确定、已保存但重建失败三种情况均验证实际可用权限。

### R4.3　审批、一次消费和结算

- [ ] 在 `control/approval.test.ts`、`control/crash.test.ts` 复现缺省工具被改写、工作目录越界、批准中撤权、重复点击、延迟裁决、等待超时和崩溃。使用真实持久存储验证一次消费，模拟调用仅用于精确停在指定时刻。
- [ ] 拆出 `packages/runtime/src/application/{approval,execution-result,queries}.ts`。复用 `packages/storage/operations/journal.ts` 和 `packages/runtime/settlement/`。保留一个持久写入口，审批事实、启动意图和回执可关联。拆开 `packages/storage/repositories/` 中记录解码和仓库工厂的反向引用。
- [ ] 运行 `pnpm v040 check control`。对消费前、已消费未启动、启动后未落盘、已结算四处注入失败。用实验 E 让临时任务和查询入口读取同一条持久结果。恢复后无重复执行，不能证明结果时保留未知。明确未启动也不把已消费记录重置。

### R4.4　工作、消息与重启

- [ ] 在 `collaboration/delivery.test.ts` 覆盖同一长回合 24 条消息、忙碌、取消、重复、离线和连续两次释放。空回执不沿用上一次非空结果。同步和异步工作最终均可查回，进度消息不自动驱动工作流。
- [ ] 从 `root.ts`、`agent-bindings.mjs` 分离 `packages/runtime/src/application/{work,messages,recovery}.ts`。保留实际身份、顺序、来源和逐条回执。待办从未决记录恢复。普通提问与治理审批各自恢复。消息内容不自动包含其他成员的历史。
- [ ] 运行 `pnpm v040 check collaboration`。覆盖收取历史结果、恢复归档不执行、重启后没有重复唤醒或永久假运行。R5 用真实等待和真实卡片复核。

## R5　接通完整产品

### R5.1　宿主、模型与就绪

- [ ] 在 `host/lifecycle.test.mjs` 复核 #916。覆盖首次启用、路由缺失、异步启动迟到、重载、配置错误、修复后再启用和无界面启动。HTTP 405 只是症状。按真实注册和释放顺序判断原因。
- [ ] 将 `packages/runtime/src/plugin/host.ts` 与 `agent-bindings.mjs` 拆为 `packages/runtime/src/composition/{config,readiness,team,agents}.ts` 和 `packages/dsh-adapter/src/models.ts`。宿主配置、注册释放、成员身份和模型选择各归所属模块。发布前核对真实模型请求，禁止无授权回退。
- [ ] 运行 `pnpm v040 check host --host rc31`，重放 R0.2、R0.3。两产品各自单装、共存、卸载其一及恢复均须通过。每个绑定只剩一个生效接入者。旧代异步回调不能覆盖新代就绪状态。

### R5.2　Team 工具、远端与原生等待

- [ ] 在 `team/ports.test.mjs` 对比 `packages/remote/src/handlers/dispatch.ts` 与 `s6-remote.ts`。对同一请求验证参数、审批者、结果、拒绝原因和实际写入次数。审查路由开关两值都测。禁止为做差分重复发送同一真实命令。
- [ ] 按团队查询、成员命令、控制干预分离处理器。`packages/tools/src/tools.ts` 与远端只转换参数并调用 R4 用例。`root.ts` 的 `createTeamProductionRoot` 只保留必要构造、注册和释放。移除重复分发、聚合导入和反向依赖。
- [ ] 运行 `pnpm v040 check team --host rc31`。从创建团队、委派到原生 `wait_agent` 等待中收到审批、批准一次、执行、取回结果、重启再查。审批进入本轮可操作路径，普通消息不逐条打断。验证 Officer、Web 两工具、既有 subagent 限制和大结果归属。

### R5.3　用户操作闭环

- [ ] 与 R5.2 先完成实验 F 的一张可操作卡，再在 `browser/team.spec.ts` 加入三段旅程。首次打开空工作区并创建、从 Leader 进入成员再返回、会话卡片与面板同时裁决。核对键盘焦点、待处理数量、可访问名称和刷新后的状态。由已安装插件在真实 Web profile 上执行。
- [ ] 修改 `packages/client/src/plugin/team-mount-core.ts` 和 `packages/client/src/ui/{TeamView,TeamInterventions}.tsx`。消费同一服务端查询结果，按请求编号关联卡片，提交时校验版本。只在用户点击后进入成员。后台不切换会话。宿主没有所需公开展示入口时按 R0 记录缺口，不靠修改宿主 DOM 实现。
- [ ] 运行 `pnpm v040 check browser --host rc31`。覆盖不具审批权者、另一个标签页已裁决、待办恢复、拒绝与重新申请、重载期间操作。当前版本中可兑现的团队核心旅程通过后可发第二轮试用，列出未完成功能。

## R6　收敛体验与开发成本

### R6.1　诊断和真实长任务

- [ ] 在 `journeys/recovery.spec.ts` 验证空环境、历史团队超过八个、按需恢复、用户中断、问答卡、模型等待、消息积压、变更来源提示、权限未生效。确保浏览列表不触发所有 Leader。无界面路径使用同一状态。
- [ ] 在 `scripts/v040/doctor.mjs` 与产品内诊断共用一组只读检查。按安装、配置、后端、存储、工具、路由和恢复报告原因与下一步。注入缺包、无后端、凭据缺失和重复处理器。诊断输出中不得出现敏感值或完整命令。
- [ ] 运行 `pnpm v040 check journeys --host rc31`，覆盖带鉴权的测试 MCP、超时、外部结果、Web 开关、进度和归属。重复打开关闭并记录内存、句柄和进程。用同一任务比较 v0.3.6。

### R6.2　构建、文档、反耦合

- [ ] 在 `scripts/v040/build.mjs` 用编译结果生成资产清单，替代 `scripts/place-dist-glue.mjs` 的手抄表。确认 Git 标签安装完整后再撤生产解析钩子、检出回退及已替换的旧产物。无开发依赖重建两次比对规范化摘要。清理无调用方的包、声明与无检查的发货 JS。
- [ ] 从干净检出按 `README.md` 进入。精简 `AGENTS.md`、`docs/ROUTER_RULES.md`、`docs/TEST_METHODS.md`。`docs/STATUS.md` 仅一个当前摘要，旧快照原样可查。已发版本、当前任务和历史证据分开。用仓库发布及切换脚本更新开发指针并演练回退，不改写历史快照。
- [ ] 统一 `docs/INSTALL.md`、`docs/architecture.md`、`docs/user/`、蓝图示例与支持清单。双语同步。用真实故障演练查到文档入口并完成纠正。跟踪新证据增长，历史移走前样本回读并校验权限与摘要，不能复原则保留原件。
- [ ] 运行 `pnpm v040 check maintainability`。按[双任务演练](parallel.md)并行接入一个同链工具和调整审批卡。记录等待、冲突、选测遗漏与返工，验证无需修改中心工厂和手抄资产。检查三组循环依赖、五个中心及新热点，确认反例能被新规则拦下。至此可发布功能完整试用。

## R7　最终交付

### R7.1　迁移与恢复

- [ ] 在 `upgrade/from-v036.test.mjs` 使用 R0 的合成旧世界副本。先只读预检、备份并验证可还原，再试升级。覆盖旧预设、蓝图版本、未决问题、已消费审批、存量终端、消息和会话恢复。中途崩溃后可重复执行迁移，不重复副作用。
- [ ] 运行 `pnpm v040 check upgrade --host rc31`。模拟升级后产生新决定再退回，已消费许可必须保持失效。不能无损降级时执行只读隔离和前向修复演练，不能恢复一份会重放授权的旧快照。对每个声明路径复跑。

### R7.2　候选与切换

- [ ] 汇总所有已承诺的场景、开放单复验结果、版本支持范围、试用反馈和迁移说明。收齐主线紧急修复，确认接口实验有真实证据且不再依赖临时适配器。在最终合并结果上执行 `pnpm v040 check candidate`。对发行差异做独立审查，确认无未披露功能缺失。
- [ ] 按[发布顺序](acceptance.md)完成合并、最终提交验收、标签与安装复核。验证日常开发回到新的主线 CI，归档重构特例，保留恢复指引。遇到失败停止提升，保留前一可用版本，修复后以新提交重新验收。
