# 在 dsh-agent-team 工作

## 开始与恢复

1. 先读[执行协议](docs/ROUTER_RULES.md)和[测试方法](docs/TEST_METHODS.md)，核对目标分支及[选线条件](docs/plans/active/v0.4.0-health/scope.json)。只有已批准的重构目标及以它为目标的 PR 使用[重构计划](docs/plans/active/v0.4.0-health/README.md)。未知目标和维护线按该目标上的 `scripts/current-authority.mjs` 定位阶段。
2. 再读[设计入口](docs/design/README.md)、[引用约定](docs/design/CANON.md)和对应主题。以适用范围内最新明确裁决为准，优先核对 T15、[架构与权限](docs/design/31-v040-rebuild.md)和[用户体验](docs/design/32-v040-experience.md)。旧记录保留出处，未决冲突升级给用户。
3. 从[状态](docs/STATUS.md)进入。重构任务核对`dev/engineering/v040/integration/` 的任务、`dev/engineering/v040/deliveries/` 的回执与[执行日志](dev/agent-workflow/SESSION_ROUTER_LOG.md)末尾。每项任务独立分支、工作树和写者。共享文件串行交接，既有回执不可覆盖，日志只追加。
4. 更新文档前读[文档规范](docs/AGENTS.md)，修改产品前读[架构导读](docs/architecture.md)。

## 不得越过的边界

- 宿主树只读。只能通过公开导出使用 DSH。禁止改写上游、导入私有实现、修改依赖安装过程或捆入修改的宿主副本。确需宿主补丁时记录 `CORE_SEAM_BLOCKER`。每款产品须独立检查公开依赖，整包替换须事前登记和明确退出条件。
- 所有实验使用仓库内隔离目录和测试端口。禁止使用日常 DSH_HOME、3080 端口和真实凭据。不要移动冻结分支、历史标签或用户工作。
- 不得自行减少测试、降低支持要求、跳过分支保护或将未验证的范围写成通过。证据须对应实际提交和构建物。

## 每轮的默认交付

除非用户另有要求，推送独立分支、创建 PR、运行并跟进 CI。通过必需检查和发布验收后合并、上线、创建新注释标签，复核标签指向并跟进标签 CI。报告 PR、检查、发布结果和提交。禁止强推和移动旧标签。

本轮按用户指定的 v0.4.0 独立重构计划交付。中间 PR 集成至重构分支，整轮验收通过后再发布。维护线按已批准的补丁序列递增版本。只有经过 RC 发布裁决才能更新 stable。
