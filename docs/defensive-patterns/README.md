# 防御模式（defensive-patterns）

> 收口：**评审中必须执行的规则**。一条规则要在一次代码评审里能被判红或判绿，否则它只是感想，不属于本层。

> 类型：reference。不是设计裁决（→ `docs/design/`）、不是事故故事（→ `docs/postmortem/`）、不是机制说明（→ 包 README 与 `docs/design/20–30`）。

## 规则页的固定结构

每页按"一域一页"组织，页内每条规则五段，缺一段就不算写完：**规则**（一句陈述句，含它管的对象）→ **判据**（评审时看哪几行、看什么关系）→ **反例**（真实发生过或能在本仓构造的失败形态）→ **机器面**（守着它的测试或门禁；没有就明写「靠评审」，不许含糊）→ **证据**（`path:line`，或指向事故页／计划）。

通用缺陷类跨域复现，单独一页，域页只写该域的具体判据并链接回通用页 —— 同一句规则不在两处出现。

## 一个缺陷类，两次事故

本仓的读路径缺陷有一个反复出现的形状：**一条合法写入，因为登记点漏了一项，让整条读取面 fail-closed 死掉**。2026-09-27 的 `artifact-read-granted` 与 2026-10-07 的 `control-request-abandoned` 是同一个类，两次都让 `team.getProjection` 对受影响的团队永久抛错。见 [closed-sets-and-guards.md](closed-sets-and-guards.md)。

## 索引

| 页 | 域 | 规则数 | 最近一次触发的事故 |
| --- | --- | --- | --- |
| [closed-sets-and-guards.md](closed-sets-and-guards.md) | 通用缺陷类：关闭集、登记点、守卫自证 | 5 | [2026-09-27 投影读取侧](../postmortem/2026-09-27-team-projection-recovery.md) |
| [ledger-and-projection.md](ledger-and-projection.md) | 账本与投影：事实类别、读取裁决、陈旧判定 | 7 | 同上 + A4-PR0a 缺陷 |
| [docs-and-gates.md](docs-and-gates.md) | 文档与门禁：锚点、只追加、预算、标记基线 | 5 | 无（门禁自身触发） |

## 证据边界

本层只写"评审必须执行的规则"，不重述它背后的设计理由：理由归 `docs/design/`，事故因果归 `docs/postmortem/`。规则与机器面冲突时以机器面为准并回来改规则 —— 一条与实际门禁不符的规则是负资产，比没有规则更坏。本层没有预算条目，篇幅由评审把关。
