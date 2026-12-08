# Round 190 舰队汇总 — `v0.3.0-trial.46` 的两世界复测

一句话：**上一轮 6/6 红的那个错误码，这一轮在两个世界里过干净了；没有回归。**

## 1. 为什么只开两个世界

round 190 的产品改动只有**一个错误码的映射**（外加它必须跟着重建的客户端 bundle）。
上一轮（`.45`）已经用六个世界把 A–H 全部探针跑过一遍，所以这一轮不需要重跑全舰队——
需要的是**在真实装出来的字节上**确认那个码变了、别的东西没变。两个世界一 rc.5 一 rc.2，因为
这两个宿主的 host 代码本来就不同（孤儿会话那条缺陷就只在 rc.5 出现），错误码的映射在两边必须一致。

| 世界 | 宿主 | 端口 | 安装来源 | 结果 |
| --- | --- | --- | --- | --- |
| `r190-w1` | rc.5（`tests/deepseek-harness-next`，`9c2670d3`） | 13511 | tag 字节，本地 git 镜像 | **8/8 PASS** |
| `r190-w2` | rc.2（`tests/deepseek-harness-test-use`，`639ed01539`） | 3301 | tag 字节，本地 git 镜像 | **9/9 PASS** |

两世界都是**独立测试员**（互不通气、只看简报），各自把证据落盘到自己的目下（`evidence/r190-w1/`、`evidence/r190-w2/`）。

## 2. 本轮重点验收项（C4）在两世界上都成立

同 token 重放一个**已终结 FAILED** 的激活操作：

- 外层码 = `TEAM_RUNTIME_OPERATION_FAILED`（w1、w2 一致）；
- **不是** `TEAM_RUNTIME_DURABLE_WRITE_FAILED`（`.45` 的错误叙事）；
- **不是** `internal-error`（说明新码确实进了 wire 白名单，也说明客户端 bundle 真的重建了）；
- `details.cause.details.providerCode = ACTIVATION_OPERATION_FAILED`、`operationId` 与账本行一致、
  `failureDiagnostic` 与 C3 落盘的诊断**逐字节相同**；
- **零新增 operation 行**（账本行数不变），证明"零次耐久写"这句话是真的。

稳定性：w1 打了多次（含冷重启后再打），w2 打了 5 次（重启前 3 次 + 重启后 2 次），每次形状相同。

原始拒绝（w2 第 1 次，redact 后）：

```json
{"result":{"ok":false,"error":{"code":"TEAM_RUNTIME_OPERATION_FAILED",
 "message":"activation: the durable operation 'op-…' for this logical activation is terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row); start a new logical operation with a new requestToken",
 "details":{"method":"member.create","reason":"domain-error",
  "cause":{"code":"TEAM_RUNTIME_OPERATION_FAILED","details":{
   "source":"activation-provider","providerCode":"ACTIVATION_OPERATION_FAILED",
   "operationId":"op-…","failureDiagnostic":"activation: step 13 (child-session creation) was permanently refused … 'MEMBER_ASK_UNENFORCEABLE' …"}}}}}}
```

## 3. 逐项结果

| 探针 | 内容（人话） | w1 | w2 |
| --- | --- | --- | --- |
| C0 | 装进去的字节里真有这个码（三处）+ 版本 `0.3.0-trial.46` | PASS | PASS |
| C1 | 拒绝的身份没变（策略拒绝 + `causeCode`），不是存储码 | PASS | PASS |
| C2 | 零副作用（无成员、无 report 文件、无 pending 审批） | PASS | PASS |
| C3 | 账本里那行是终结 `FAILED` + 诊断 | PASS | PASS |
| **C4** | **同 token 重放 → `OPERATION_FAILED`（见 §2）** | **PASS** | **PASS** |
| C5 | 换新 token → 新逻辑操作、新 FAILED 行（不是"旧的那行复活"） | PASS | PASS |
| C6 | 配额没被吃掉（FAILED 不占 in-flight 槽） | PASS | PASS |
| C7 | 正常蓝图照旧能建 Worker，且不留 `PREPARED` | PASS | PASS |
| C8 | 冷重启后账本行数不变、诊断逐字节相同、重放仍是 `OPERATION_FAILED` | PASS | PASS |

（计数口径说明，如实记：w1 的 `SUMMARY.txt` 结尾写 `8/8`，但上面逐条列了 C0–C8 **九**条、全 PASS——它自己把 C0 算成了"前置证明"不计入；w2 写 `9/9` 是含 C0 的九条。所以两世界的逐项结论完全一致，只是分母写法不同。这一处差异照原样保留，不改测试员的文件。）

## 4. 测试员自己披露的问题（照抄，不改写）

1. **两个世界都撞上同一个环境现象**：宿主进程在它们各自的 shell 调用结束时被整组回收。w1 开局时端口其实是
   `000`（我启动的宿主已被回收），它按简报允许的路径用 boot 脚本起回来；w2 的 C8 冷重启是在端口 `000` 状态下做的。
   两世界都在报告里写明了这一点，所以"冷重启"这件事是**真的重启**，不是假装。
2. **`TeamServiceInstallError` 在宿主日志里恒 0 次**（两个世界，重启前后都是 0）。所以"没有第二次安装错误"
   这类断言只能靠**账本/绑定计数不变**来证，不能靠日志——两位测试员都把它标成 `UNKNOWN`/空真，没有当成 PASS。
   这是产品的一个**可观测性缺口**（安装期拒绝不留日志），已记进下一轮的债。
3. w1 有一项 `UNKNOWN`：`PREPARED → FAILED` 的中间跃迁没被现场抓到（只有终态证据）。
4. w2 自曝脚本笔误（`jget 'length'` 打成了 ERR），用第二个脚本重算并保留原始日志未改。

## 5. 边界

- 证据只到：**单元级 + 宿主 console 文本 + HTTP 响应字节 + 耐久域 JSON + 纯客户端源码阅读**。
- **真实浏览器 GUI 从未打开**（本机无 `bsk`）。本轮没有任何"GUI 已修好"的结论，也没有渲染结论。
- **从 GitHub 远端安装未验证**（出网不通），见 `../DEVIATION.md`。
- 两个世界端口最终 `000`、`ss=EMPTY`（协调者收尾实测）。

## 6. 目录

```
fleet/
  SUMMARY.md                 ← 本文件
  evidence/r190-w1/          ← 世界 1：REPORT.md / SUMMARY.txt / result.json / 原始捕获
  evidence/r190-w2/          ← 世界 2：同上
```
