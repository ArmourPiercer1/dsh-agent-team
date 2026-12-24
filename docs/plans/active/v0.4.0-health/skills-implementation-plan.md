# 技能库与成员技能实施计划

2026-12-24 · 本计划依据 [设计 31 第 8 节](../../../design/31-v040-rebuild.md) 与 [T15 #16](../../../design/04-decision-register.md) 的执行拆分，目标线为 `codex/v0.4.0-rebuild`，起点提交 `7386b3bdb`。本计划只列实现步骤、文件面与验收条件，不替代 R0–R7 的既有验收，也不改变设计正文。

## 目标与范围

实现蓝图 v8 的技能库声明、模板技能策略、团队运行时技能库、成员实例挂载状态，以及 leader 与 owner/人类的治理入口。团队运行时只持久化库位置、清单、哈希与治理修订元数据，不保存技能正文；v3–v7 蓝图只保留解析和哈希，不产生运行时挂载。

不实现技能市场、技能正文编辑、远程技能包分发或把技能挂载并入工具 `read`/`write`/`execute`/`web` 权限轴。成员挂载 skill 不授予任何工具权限。

## 约束

- 宿主树只读，只经 `@deepseek-ai/dsh-skill`、`@deepseek-ai/dsh-tool-skill` 等公开导出接入；禁止宿主补丁、私有子路径和修改后的宿主副本。
- 不使用 `permissionMutationEnvelope` 表达技能授权；成员上界由模板 `availability` 与 `default` 决定。
- 运行时绑定、会话身份、修订号、事务和审计沿用现有流；操作者必须来自可信会话绑定或已核实的 owner/人类路径，不能由模型参数自报。
- 每个任务独立分支、独立工作树和单一写入者；共享文件按 [ownership.json](ownership.json) 和 [parallel.md](parallel.md) 串行交接，既有交付回执不覆盖。
- 测试只用隔离工作区、独立 `DSH_HOME` 和端口租约；保留既有测试与拒绝断言，新增场景按 [TEST_METHODS](../../../TEST_METHODS.md) 登记。

## S0　公开宿主技能 seam 探针

- [ ] 在真实 DSH 0.3.0-rc.1 隔离宿主上验证 `skills` 服务按 preset/成员作用域隔离能否阻止 `dsh-base` 的全局 `skill-filesystem`、`upstream-skills` 等提供者向 Team member 泄漏。
- [ ] 验证公开 `@deepseek-ai/dsh-tool-skill` 的目录注入、`skill` 工具加载、`skills/change` 失效和 `agent/pre-step` 更新在 Team preset 与成员作用域下可用；同时验证 `skill` 工具只在允许的可见工具集合内出现。
- [ ] 记录公开导出、实际作用域、失败反例和不可保证的组合；公开 seam 不能保证成员隔离时提交 `CORE_SEAM_BLOCKER`，不得改用宿主 hook、私有导入或目录过滤工具替代。探针先于 S4 生产接线，必要时只继续 S1–S3 的宿主无关部分。

## S1　蓝图 v8 与领域校验

- [ ] 在 `packages/domain/blueprint/src/` 增加 v8 解码分支并保持 v3–v7 的封闭语法、字段集合与内容哈希逐字节不变；新文档默认 v8，运行集扩展为 v3–v8，v1/v2 仍退役。
- [ ] 在 v8 顶层加入 `skillLibraries`：库 `id` 唯一，`path` 只收绝对路径或 `~/` 开头路径，`skills` 清单逐项含技能名与内容哈希；库位置与清单参与 v8 内容哈希。
- [ ] 在 v8 模板 `capabilities.skills` 加入闭合结构：`default` 为 `disabled` 或 `runtime-adjustable`，`entries[]` 逐项含 `library`、`name`、`availability`（`available` 或 `disabled`）与 `mountOnStart`。拒绝未知字段、重复键、重复 `(library, name)`、引用蓝图库中不存在的条目、`disabled` 加 `mountOnStart: true` 以及闭集外取值。
- [ ] 增加 v8 蓝图样例与负例：多库、绝对路径与 `~/` 路径、默认策略、每种可用性与初始挂载组合、同名条目、旧版本文件哈希不变。相关测试放在 `tests/v040/domain/`，并更新 `tests/v040/domain/blueprints/` 的必要夹具。
- [ ] 更新 `docs/BLUEPRINT-VERSIONS.md` 与作者文档时只声明 v8 的以上字段；不改写 v3–v7 的历史语义。实现完成前文档不声称运行时已支持 v8。

## S2　运行时技能库与成员挂载

- [ ] 在 `packages/runtime/src/application/` 增加技能库与成员挂载用例，并定义供 `packages/storage` 实现的窄接口；团队创建时把蓝图声明的库登记为初始运行时库，只保存位置、清单、哈希与修订元数据。
- [ ] 成员实例挂载状态按 member instance 持久化，记录绑定条目的位置、技能名与登记哈希；创建 member instance 时依据模板 `available` 与 `mountOnStart` 在首个模型步骤前材料化初始挂载，后续恢复保留最后一次运行时状态。
- [ ] 实现有效挂载计算：条目须存在运行时库且挂载记录哈希与当前条目哈希相同；显式 `disabled` 与 `default: disabled` 下的未登记条目不能挂载；`default: runtime-adjustable` 的未登记条目初始不可见，登记进运行时库后才可由治理操作挂载；成员不能同时挂载两个同名条目。
- [ ] 实现运行时库更新语义：更新只使团队条目生效，不自动切换已挂载记录；旧挂载变成 stale，不再出现在目录且 `skill` 加载被拒绝，直到显式再次更新挂载并绑定新哈希。仍被挂载的条目移除必须拒绝并要求先卸载；移除后重新添加不恢复旧挂载。
- [ ] 所有写入走同一事务边界并使用 `expectedRevision`：运行时库新增、更新、移除和成员挂载、更新挂载、卸载都记录修订；并发冲突返回可稳定的拒绝，未提交状态不进入有效视图。
- [ ] 增加运行时用例测试，覆盖初始挂载、未登记默认两种策略、显式禁用、stale 挂载、再次更新挂载、在挂载中移除被拒、卸载后移除、重新添加不复活、同名冲突、重启与同代恢复。

## S3　Leader 与 owner/人类治理入口

- [ ] 在蓝图 v8 的团队治理字段中增加 leader 技能管理工具与治理动作的授予；更新 `capabilities.teamTools`、`teamActions` 与权限判定路径，使 v8 蓝图可以显式授予或拒绝，默认不授予。
- [ ] 在 `packages/tools/src/` 增加技能查询与变更团队工具：查询团队运行时库与成员挂载；新增/更新/移除运行时库条目；挂载、更新挂载与卸载成员技能。工具只转换输入并调用 S2 用例，不自行判定身份或写存储。
- [ ] 在 `packages/contracts/src/`、`packages/runtime/src/composition/team-http.ts`、`packages/runtime/src/composition/team-commands.ts` 与客户端操作路径提供同一批 owner/人类操作；owner 必须经过现有可信 owner/人类请求校验，不能复用模型工具参数作为身份。
- [ ] 负向测试：member 调用任何技能管理工具被拒；leader 缺少 v8 工具或治理动作时被拒；owner/人类仍受模板 `disabled` 与默认策略上界约束；过时修订号拒绝；成员不能修改自己的挂载。
- [ ] 保留 `permissionMutationEnvelope` 只用于工具权限变更；不将技能操作映射为 `permissionMutationEnvelope` 规则。

## S4　宿主技能挂载与可见性

- [ ] 在 `packages/dsh-adapter/src/` 与 `packages/runtime/src/composition/` 把 Team preset 的 `skills` 服务置于成员/预设隔离作用域，并在该作用域注册只返回当前有效挂载条目的公开技能提供者；全局 `skill-filesystem`、`upstream-skills` 等不得向 Team member 暴露条目。
- [ ] 通过公开 `@deepseek-ai/dsh-tool-skill` 接通 `skill` 工具与目录注入；把 `skill` 纳入 dsh-adapter 的可见工具、归属和释放校验。只有当前有效挂载条目进入目录与加载；未挂载、stale、禁用和未登记条目在 `skill` 工具直接调用时返回类型化不可用或不存在。
- [ ] 技能正文只从登记位置按 `SKILL.md` 读取并校验哈希；读取使用同一次读取的受限字节，解析失败、文件缺失或哈希漂移 fail-closed，不回退旧正文或全局同名技能。绝不把正文写入团队库或放在未挂载成员的目录中。
- [ ] 成员挂载、更新挂载、卸载与库条目更新后使受影响成员的技能视图失效，在下一个模型步骤前刷新已发布目录；直接加载在调用时重新核对当前有效挂载。
- [ ] 在真实 DSH 隔离宿主和 `tests/v040/host/` 增加正负控：已挂载可见可加载、未挂载不可见且直调被拒、全局技能不泄漏、哈希漂移拒绝、库更新后旧挂载 stale 且再次更新挂载恢复、同名冲突拒绝。

## S5　验收与交付

- [ ] 运行 `pnpm v040 check domain`、`pnpm v040 check governance`、`pnpm v040 check team --host rc31`、`pnpm v040 check host --host rc31`；受影响的旧断言保持原样，新增场景按目标登记身份。
- [ ] 交付证据绑定实际提交、产物摘要、宿主版本、命令和首次失败；未验证的组合明确列为缺口，不用替身、类型检查或旧版结果代替真实宿主路径。
- [ ] 重建两份发布包并核对校验和；在独立验收前不发布标签，不改变 alpha.3–alpha.7 既有回执、标签和 stable。
- [ ] 设计文档、蓝图作者文档、`docs/BLUEPRINT-VERSIONS.md`、用户说明与版本记录在同一次实现交付内同步；未实现的能力不得写成已支持。

## 执行状态

本文件当前只完成设计裁决和计划登记，尚未实现产品代码。S0 探针是 S4 的前置；S1–S3 可在不依赖宿主技能接线的情况下先行开发与测试。
