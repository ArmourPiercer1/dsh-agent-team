# Architecture — 有序地图

[English](architecture.en.md) | 中文

这份文档给出本仓的组成、一次运行的生命周期、宿主 seam 与扩展点的**有序地图**；改 `packages/` 之前先读它。类型定义与语义不在本文：每个主题的参考页在 `docs/design/20–30`，逐主题裁决台账在 [04-decision-register.md](design/04-decision-register.md)，包级契约在各包 README。

## 1. 组成

仓库是 DSH Team-mode 的 authoritative repository：Team mode 以一组包的形式装配进宿主 DSH，而不是修改宿主。

| 包 | 职责 | 不负责 |
| --- | --- | --- |
| `packages/contracts` | 冻结的 DTO 与共享标识；contracts v1 的字段集 | 行为与 IO |
| `packages/domain` | 纯领域模型：blueprint、成员、生命周期、策略、权限计算、工具治理、权威信封 | 持久化、进程、宿主调用 |
| `packages/storage` | schema、仓库、绑定、provisioning 与持久化操作 | 领域判定 |
| `packages/runtime` | 装配与执行面：激活、准入、审批、控制、协调、受控 FS、动作路由、artifact 读取 | 领域规则的定义（消费 `domain`） |
| `packages/tools` | 工具侧适配：harness 工具面与工具实现接线 | 权限裁决 |
| `packages/remote` | 远端面：传输与服务端接线 | UI 呈现 |
| `packages/client` | 客户端面与 Web/UI 装配（含 composition shim） | 领域与存储 |
| `packages/legacy` | 只读的 legacy 适配：会话读取与 teammates 适配器 | 新功能 |
| `packages/testkit` | 测试基础设施：census、领域夹具、故障注入 | 产品行为 |

包之间只经 `package.json#exports` 的公开入口互相引用；跨包私有子路径是 seam 违规。

## 2. 一次运行的生命周期

```text
blueprint(YAML) → TeamSession + TeamDomain → MemberInstance
   → delegation → tool call
   → admission → approval case → consumption → provider settlement → result
   → durable fact (session/ledger) → client projection
```

blueprint 是保存的源码，创建 team 时编译为 TeamSession 与 TeamDomain；成员是 MemberInstance，委派与工具调用都在该实例的 scope 内发生。一次工具调用的治理链是四段不同的耐久事实：准入（admission）、审批（approval case）、审批消费（consumption）、提供方结算（provider settlement）；任何一段都不能当作另一段的证据，也不能当作"工具已执行"的证据。

这条链的规则、失败语义与时序在 [26-lifecycle-and-control.md](design/26-lifecycle-and-control.md)、[25-single-call-permission.md](design/25-single-call-permission.md) 与 [27-execution-plane.md](design/27-execution-plane.md)。

## 3. 宿主 seam

本仓不写宿主树，只用宿主公开面，并把 mode-B fork 整体替换且登记。三条常驻规则 R1–R3 的正文在根 [AGENTS.md](../AGENTS.md)，机器判据是 `scripts/verify-zero-core.mjs`。

| 规则 | 判定面 | 文档 |
| --- | --- | --- |
| R1 宿主树永不被写 | C1a / C1b / C2 / C3 / C5 | [30-host-seams.md](design/30-host-seams.md) |
| R2 只用公开面 | 每发货包一条 C4 断言 | [30-host-seams.md](design/30-host-seams.md) |
| R3 mode-B fork 整体替换且登记 | `dev/engineering/forked-upstream-plugins.yaml` | [10-constraints.md](design/10-constraints.md) |

`cordis.patch.yml` 是本仓发货 bundle 的补丁面；它只改本仓自己的组合，不向上游提交 patch。宿主版本的基线 pin 在 `tests/paths.mjs`，说明在 [TEST_METHODS.md](TEST_METHODS.md)。

## 4. 扩展点

- **工具**：新增工具走 `packages/tools` 的适配层，并在 permission 资源里声明其可达范围；不新增"默认允许"。
- **策略**：`packages/domain/policy` 与权限计算是纯函数，改它们等于改裁决，必须同步 `docs/design/23–25`。
- **UI**：`packages/client` 只消费投影，不反向决定领域事实；渲染契约见 [29-remote-and-ui.md](design/29-remote-and-ui.md)。
- **远端**：`packages/remote` 的传输面变更需要在同一改动里更新契约与证据。
- **preset / blueprint 语法**：用户可见的 authoring 面由 [21-blueprint-language.md](design/21-blueprint-language.md) 固定；新增字段先改设计集。

## 5. 下一步读哪里

| 你要做的事 | 先读 |
| --- | --- |
| 改 `packages/` 的领域或运行时 | [design/README.md](design/README.md) 与 [design/CANON.md](design/CANON.md) 的引用规范 |
| 判断某个产品行为是不是当前裁决 | [04-decision-register.md](design/04-decision-register.md) 的对应 T 行 |
| 知道哪些设计被否过、为什么 | [03-rejected-designs.md](design/03-rejected-designs.md) |
| 发布与交付 | [12-delivery-and-release.md](design/12-delivery-and-release.md)、[RELEASE.md](RELEASE.md) |
| 跑测试与搭环境 | [TEST_METHODS.md](TEST_METHODS.md)、[INSTALL.md](INSTALL.md) |
| 当期任务怎么落地 | `docs/plans/active/` 的当期计划 |

## 6. 状态与权威

当前阶段、基线 SHA 与发货状态不写在这里：六字段当前权威是 `dev/engineering/current-authority.json` 指针解析到的不可变快照（读入口 `scripts/current-authority.mjs`），逐轮事实在 `dev/agent-workflow/SESSION_ROUTER_LOG.md`，快照见 [STATUS.md](STATUS.md)。本文只描述结构，不描述进度。
