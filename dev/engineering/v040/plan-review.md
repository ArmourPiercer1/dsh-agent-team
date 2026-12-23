Reviewed 045f713f16d9dd463f3121ec2fbb61305f969e6c
Verdict: APPROVE

alpha.7 / R7.6 同 Home 升级兼容计划独立审查

审查提交：`045f713f16d9dd463f3121ec2fbb61305f969e6c`
父提交：`eaf13ef6898ab067a0743b6fc9fc967e34aa1255`
审查范围：计划提案全量差异 `eaf13ef6898ab067a0743b6fc9fc967e34aa1255..045f713f16d9dd463f3121ec2fbb61305f969e6c`，恰好修改 `docs/design/04-decision-register.md`、`docs/design/32-v040-experience.md`、`docs/plans/active/v0.4.0-health/{implementation.md,ownership.json,parallel.md,shared.json}` 6 个允许文件；`31-v040-rebuild.md` 与 `acceptance.md` 保持受审基线未改。审查为只读，未修改被审文件或受信树。

结论：通过。提案中 04 的 T15 #15 与 32 的“从旧版开始使用新版”共同给出当前裁决，并明示取代验收 S15、设计 31 §6 及 R7.1/实验 I 中“已识别 v0.3.6 旧 Team 数据一律拒绝同 Home 启动、旧会话无任何只读归档说明”的旧限制；以本条与 32 的当前体验为准，受审基线正文保留作历史依据。由此保留了同 Home 升级路径，也保留未知/损坏旧数据的拒绝边界：

- 仅可识别、合法的 v0.3.6 v2 旧 Team 数据（`storages/team_domain` 逐记录目录或 `storages/team_domain.json` 单文件）可在原 Home 只读保留并与独立数据域 `dsh-team-v040` 共存；旧数据不迁移、不加锁、不写入、字节不变，只提供归档识别与展示身份，永不作为新版身份、绑定、准入、权限、审批或恢复依据。未知、损坏、链接、不完整、`team-state`、混合、路径重叠及新版自身故障仍拒绝并保留原数据；损坏旧数据不宣称归档，要求恢复数据或改用独立空环境，不猜测旧会话也不以全量拦截普通会话代替识别。
- 已知旧 Team 会话归档后宿主历史可查看，但禁止新模型步骤、Team/原生工具执行、后台恢复和旧授权延续；Team 标签显示版本不兼容说明和新建团队入口，历史团队新旧分组、旧团队标记已归档。独立 v3–v7 蓝图可新建团队；v1/v2、缺必要声明及旧 Team 保存的蓝图/权限/审批引用明确拒绝，旧快照与权限永不接续。
- 旧版与新版不能同时运行明确为安装/操作前置条件：新版不探测旧进程、不锁/写旧库，验收覆盖停止旧版后启用新版及停新版后切回旧版。

R7.6 实现与测试路径沿用审查通过的方案：存储入口默认继续拒绝旧标记，既有 `storage/identity`、`storage/bootstrap`、`isolation/versions`、`isolation/installed-world` 拒绝断言不变；仅 Team runtime 完成只读合法识别（或无旧标记）后显式放行新版数据域。新增独立测试文件覆盖已知旧域只读共存/归档、v1/未知/损坏/符号链接/空/不完整/`team-state`/混合与旧字节不变，按常规登记新增场景身份，不批量预批准既有回调（确需改一份既有测试时按现行单回调机制独立预批准）。排程新增 R7.6，`R7.6 ← R7.5`、`R7.2 ← R7.1,R7.2首,R7.3,R7.4,R7.5,R7.6`；R7.1/R7.3 的既有拒绝验收与 R7.6 共存验收分工一致。共享清单移除的两个蓝图实现文件经检查无历史共享回执引用，归属仍由 R7.6 覆盖。

alpha.7 发布顺序为丁先独立复核两包、双装、Git 安装及旧标签保持；通过后由甲按发布顺序创建并推送注释标签 `v0.4.0-alpha.7` 至已完整复核的最新重构线提交并跟进标签 CI；随后由丁独立复核远端标签指向、标签 CI 结果与实际安装。alpha.3–alpha.6 回执与标签保持不变，R7.2 须纳入 R7.6 并另行验收。

结构与验证：提案提交父提交为 `eaf13ef6898ab067a0743b6fc9fc967e34aa1255`，差异文件数与名称符合上述固定 6 文件；`implementation.md`、`ownership.json`、`parallel.md`、`shared.json` 与上一审查提交 `f2ba6e4052f3668049949e87371a654d8fe60b63` 树对象一致；`31`、`acceptance` 与基线一致；`node --input-type=module -e "import {schedule} from './scripts/v040/schedule.mjs'; schedule()"` 通过（44 节点，无环/不可达/写权重叠）。受审基线 31 §6、S15 及验收中与同 Home 升级冲突的旧试用/切换措辞，按 T15 #15 与 32 的明示当前裁决优先声明处理；基线历史正文保留不构成未决冲突。

最终结论：APPROVE。审查提交 `045f713f16d9dd463f3121ec2fbb61305f969e6c`。
