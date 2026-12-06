# Round 190 / `v0.3.0-trial.46` — 一个"已经死掉的操作"不再被报成"存储坏了"

本轮只改**一个错误码的映射**，外加一次客户端 bundle 重建。产品行为别的什么都没动。

## 1. 上一轮测出来的缺陷（round 189，六个世界 6/6 复现）

蓝本 `r186.ask.unenforceable` 在 `member.create` 时被**永久拒绝**（`MEMBER_ASK_UNENFORCEABLE`）。
拒绝之后，这个激活操作在日志里已经是终结态 `FAILED`，并且带一条 `failureDiagnostic`。
此时**用同一个 `requestToken` 再打一次**，调用方拿到的错误码是：

```
TEAM_RUNTIME_DURABLE_WRITE_FAILED
```

message 和细节里却写着 `ACTIVATION_OPERATION_FAILED`、`operationId`、`failureDiagnostic`——
**自相矛盾的两种叙事**：码说"存储写坏了"，可实际上这一次重放**一次写都没发生**（`PREPARED=0`，
无新落盘），真实身份是"这个逻辑操作已终结，请换新 token 重开一个"。

为什么危险：调用方（以及 GUI 的报错渲染）会根据码去决定"重试还是报警"。
`DURABLE_WRITE_FAILED` 暗示存储受损 → 用户/上层会去重试或者怀疑数据，而正确动作是换 token。

## 2. 根因（一行）

`packages/runtime/admission/gate.ts` 的 `mapActivationError` 里**没有** `ACTIVATION_ERROR_CODES.OPERATION_FAILED`
这个 case，于是落进了 `default:` 分支，而 `default:` 的历史语义是 `DURABLE_WRITE_FAILED`（存储故障兜底）。
提供方（`packages/runtime/activation/provider.ts`）抛的是对的码，映射层把它翻译错了。

## 3. 修法（三处 + 一次重建）

| 文件 | 改动 |
| --- | --- |
| `packages/runtime/admission/errors.ts` | 新增封闭成员 `OPERATION_FAILED: 'TEAM_RUNTIME_OPERATION_FAILED'`，紧随 `DURABLE_WRITE_FAILED`，doc 写清：同 token 重放一个已终结 `FAILED` 的日志操作；**零次耐久写**；调用方应开**新**逻辑操作（新 `requestToken`）；`details` 带 `providerCode: 'ACTIVATION_OPERATION_FAILED'` + `operationId` + 已存的 `failureDiagnostic`；并显式与 `DURABLE_WRITE_FAILED` 对照 |
| `packages/runtime/admission/gate.ts` | `mapActivationError` 增加 `case ACTIVATION_ERROR_CODES.OPERATION_FAILED:` → 1:1 映射到 `TEAM_RUNTIME_OPERATION_FAILED`，`{ ...base, ...error.details }`。注释记两个产出点（终结重放；`coordinator.recover()` 未收敛后的恢复）；`default:` 仍留 `DURABLE_WRITE_FAILED`，round 187 的 `CHILD_SESSION_CREATION_FAILED` 拆分不动 |
| `packages/remote/src/handlers/dispatch.ts` | 把新码加进封闭白名单 `REMOTE_BACKING_ERROR_CODES`（不进这个集合，线上会被**降级**成 `internal-error`） |
| `packages/client/composition-shim/client-bundle.js` | **重建**。远端错误码白名单是被整份内联进客户端 composition bundle 的；只改 `dispatch.ts` 不重建 bundle，装出来的字节仍然是旧词汇表 |

`packages/runtime/dist/...` 12 个镜像文件（`remote/src/handlers/dispatch`、`runtime/admission/errors`、
`runtime/admission/gate` 的 js/d.ts/js.map/d.ts.map）随之重建并提交。

## 4. 测试

`packages/runtime/test/p6t1-recovery.test.ts` 新增 `P6-T1 R190-C1: a terminal journal replay is not a storage fault`，四条：

- **C1a** 终结重放映射出的码 = `OPERATION_FAILED`，**不是** `DURABLE_WRITE_FAILED`；
- **C1b** details 链路（`providerCode` / `operationId` / `failureDiagnostic`）都在，并在 `mapActivationError` 之后**当场钉住**码值
  （第一版这里只断言了 details，分支盲——把 `gate.ts` 的 case 删掉它仍然绿，被复查抓住后补的钉）；
- **C1c** 新码在 `REMOTE_BACKING_ERROR_CODE_SET` 里；
- **C1d** 未类型化的 step-13 故障**仍然**是 `DURABLE_WRITE_FAILED`（兜底没被误伤）。

文件内测试数 29 → 33。

## 5. 门与发布

- 修复提交 `42a8f8d56`：`fix: a terminal journal replay no longer blames storage (round 190)`
  → gate `pass=10 fail=0 skip=0 refused=0 seconds=310.8`（`gates/gate-42a8f8d.log`）。
- 发布提交 `86bda6711`：`release: v0.3.0-trial.46 — a terminal replay names itself`（`package.json` → `0.3.0-trial.46` + README trial 行）
  → gate `pass=10 fail=0 skip=0 refused=0 seconds=309.1`（`gates/gate-86bda67.log`）。
- 附注 tag `v0.3.0-trial.46` → `86bda6711e966dfbf0110b168a926f4ec4e76c37`。
- **推送仍然阻塞**：本机出网到 GitHub 不通（`curl https://github.com` 直连超时、代理 7897 已死），
  `origin/vnext/a1-cut` 仍停在 `8dd2901ca`。tag 与提交都在本地，网络恢复后一次性推。

## 6. 本轮世界的安装偏差（必须留着）

两个测试世界（`r190-w1` rc.5 / `r190-w2` rc.2）**不是**从 `github:` 装的——出网不通。改为：

```
git clone --bare --no-local . .artifacts/r190/mirror.git        # 本地裸镜像，含 tag v0.3.0-trial.46 (peel 86bda6711)
SPEC_SPEC="git+file://$PWD/.artifacts/r190/mirror.git#v0.3.0-trial.46" .artifacts/r169/provision-world.sh ...
```

装出来的字节 = **tag 自己的字节**（同一个 commit 的 git 树），只是传输路径是本地 git。
每个世界的 `profiles/web/package.json` 依赖会显示 `git+file://...` 而不是 `github:...`——这是**偏差**，已在
`DEVIATION.md` 里记账。世界内 `package.json` 版本 `0.3.0-trial.46`，三处关键字节（`errors.js` / `dispatch.js` /
`client-bundle.js`）都含 `TEAM_RUNTIME_OPERATION_FAILED`，`gate.js` 含 `case ACTIVATION_ERROR_CODES.OPERATION_FAILED`。

## 7. 漏掉这个缺陷的机制原因（下一轮的债）

仓库里**没有**任何测试枚举"`TEAM_RUNTIME_ERROR_CODES` 全集 vs `REMOTE_BACKING_ERROR_CODE_SET`"。
所以"新增一个码但忘了加进 wire 白名单"在编译期、单测、以及既有 gate 里全绿——只有真实世界线才会降级成
`internal-error`。本轮补这道漂移测试（见 `drift-test/IMPL.md`）。
