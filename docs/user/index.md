# Team mode 用户文档

[English](index.en.md) | 中文

Team mode 是 DSH 的团队工作模式：一个 Leader 智能体按保存的 blueprint 组建团队，把任务委派给成员智能体，并在每次工具调用前经过准入与审批。这一层文档面向使用它的人——安装、组队、授权、排障；不面向改代码的人（那是 [architecture.md](../architecture.md) 的读者）。

## 1. 从这里开始

1. 安装与冷启动：[INSTALL.md](../INSTALL.md)、[INSTALL-COLD-START.md](../INSTALL-COLD-START.md)。
2. 走一遍试用流程：[TRIAL-GUIDE.md](../TRIAL-GUIDE.md)。
3. 写第一个 blueprint：[blueprint-authoring.md](../blueprint-authoring.md)。

## 2. 概念

| 概念 | 一句话 | 详见 |
| --- | --- | --- |
| Team mode | 在 DSH 之上以团队为单位工作的模式 | 本文 |
| blueprint | 保存的团队源码（YAML），创建 team 时编译 | [blueprint-authoring.md](../blueprint-authoring.md) |
| Leader / Member | 组队与委派的两个角色；成员是 MemberInstance | [TEAM-PRESETS.md](../TEAM-PRESETS.md) |
| preset | 可复用的角色与工具配置模板 | [TEAM-PRESETS.md](../TEAM-PRESETS.md) |
| 权限 | 每次调用按 scope 计算，allow 只对那个 scope 生效一次 | [TRIAL-GUIDE.md](../TRIAL-GUIDE.md) |
| 审批 | 运行时治理决定，与代码评审是两件事 | [TRIAL-GUIDE.md](../TRIAL-GUIDE.md) |

## 3. 操作指南

- 组队与预置：[TEAM-PRESETS.md](../TEAM-PRESETS.md)。
- 预览与停止的语义：[PREVIEW-STOP-SEMANTICS.md](../PREVIEW-STOP-SEMANTICS.md)。
- 恢复与排障：[RECOVERY.md](../RECOVERY.md)。
- 实时运行实例的操作：[DEV-LIVE-OPERATOR-GUIDE.md](../DEV-LIVE-OPERATOR-GUIDE.md)。

## 4. 当前状态

试用版本号、当前阶段与已知阻塞不在本文维护：以 [STATUS.md](../STATUS.md) 的最新 dated 快照与 `dev/agent-workflow/SESSION_ROUTER_LOG.md` 最新条目为准。发布流程与裁决见 [RELEASE.md](../RELEASE.md)。

## 5. 这个层以后长什么样

本目录是文档分层里的「产品文档」层：只放使用者需要的内容，双语维护，按主题成篇。上面第 1–3 节现在指向根 `docs/` 的既有文件，它们是迁移来源；迁移按 [AGENTS.md](../AGENTS.md) §10 的台账逐篇进行，迁移时正文不改写，只改路径与引用。
