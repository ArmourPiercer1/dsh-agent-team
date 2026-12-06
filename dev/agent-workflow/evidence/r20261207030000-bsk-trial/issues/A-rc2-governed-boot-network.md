## 现象（真实 boot，非推断）

在**受支持的** `0.2.0-rc.2` 宿主上，按 `docs/TRIAL-GUIDE.md` §3 + §4 用 `v0.3.0-trial.48`（tag peel `3f7fa25ebf412e73937476a80fc9f70b8ce55b28`）装出一个**全新**受治 home，第一次启动 `dsh web` 时 Officer 准入必然失败，团队起不来：

```
[dsh-agent-team] officer admission failed for root 'team-root' (template 'officer'):
  TEAM_RUNTIME_POLICY_RESOLUTION_FAILED — activation: child-session creation failed for
  member 'inst-0se2hmp1dfk5': TeamServiceInstallError: NETWORK_UNCONFINED_REALM:
  a5sfMemberPolicies.members[0].ceiling.network narrows the network axis (mode="deny");
  the Member realm installs no web face, so the narrowing could not be enforced
[dsh-agent-team] bootstrap FAILED: TeamPluginError: review routing: the declared Officer
  'officer' could not be admitted for root 'team-root' (TEAM_RUNTIME_POLICY_RESOLUTION_FAILED)
  ... at ensureReviewOfficer (.../vnext/root.js:823:33)
```

每次重启都会重演（`team_sessions` 始终为空），本轮在 w1、w4 **两个全新 home 上 2/2 复现**。

## 复现步骤

1. 宿主：`tests/deepseek-harness-test-use`（pristine `0.2.0-rc.2 @ 639ed01539`）。
2. `DSH_HOME=<工作区内全新目录>`，`node --import tsx/esm apps/cli/src/bin.ts plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48'`（GitHub 可达，非镜像；`Done in 24.4s`）。
3. `bash docs/trial/install-trial-profile.sh`（`TRIAL-PREFLIGHT: PASS (135 row/service pairs)`，`ALPHA6: opted in`）。
4. `node apps/cli/lib/bin.js web --port 3185 --host 127.0.0.1 --no-open`。

## 期望 vs 实际

- 期望（TRIAL-GUIDE §4 / §11 的既有承诺）：boot 后 `team-root` 有 Leader + Officer；受治试用可继续走 `member.create` / 审批链。
- 实际：Officer 准入失败、`bootstrap FAILED`；`team_domain.json` 的 `team_sessions` / `member_instances` 均为 **0 行**，只留下一条 `PREPARED` 的 `provision-member-instance` operation。宿主端口仍然监听，但团队面处于"建了一半"的状态；下一次启动还会撞上另一个错误（见关联 issue）。

## 定位线索（观察）

同一 tag 在 `0.2.2-rc.5` 宿主上、同样步骤**启动正常**（`team-root` 有 Leader + Officer，`team_sessions` / `member_instances` 都有行），所以这不是"蓝图写错"或"key 缺失"，而是 **rc.2 代差异**。

逐字对比两代宿主的组合配置（`--profile web --dump-config`）：

| 宿主 | `grep -c a5sf-web-transport` |
| --- | --- |
| rc.2（w1 / w4） | **0** |
| rc.5（w3） | **1** |

`docs/TRIAL-GUIDE.md` §3.3 明确期望 `--dump-config` 里出现 `dsh-agent-team/web-transport` 行。rc.2 上这一行**整行消失**，于是 `availableFaces.web !== true`，而随包蓝图 rev 4 的 worker/officer 都写了 `ceiling.network: deny`，`product-assembly` 就在准入时以 `NETWORK_UNCONFINED_REALM` 拒绝（`.../team-services/src/product-assembly.js` 的 network 分支：`context.availableFaces?.web !== true`）。

**推断（未证）**：rc.2 的 bundle 装载器对 `a5sf-web-transport` 行（其 `config` 顶层是 `!!js` 表达式）做了静默丢弃，而不是报错；rc.5 正常保留。无论原因，用户看到的是"文档说支持 rc.2，照做却起不来"。

## 影响

- `0.2.0-rc.2` 是仓库自己的构建/测试代（`engines.dsh` 两个受支持代之一，TRIAL-GUIDE §11 / §3.3 都把它列为受支持），受治试用在这代宿主上**从 boot 就不可用**。
- 直接后果是受治路径的 A–E 全部走不通；且失败会留下污染 home（见关联 issue）。
- 与已开 #852 不同：#852 是"preset 在 UI 里禁用"，这里是"按文档装完后宿主自己起不来"，发生在任何 UI 交互之前。

## 证据

- `dev/agent-workflow/evidence/r20261207030000-bsk-trial/logs/host-boot.log`（w1，首启原始输出，token 已脱敏）
- `.../logs/host-boot-w4-rc2.log`（w4，第二个全新 home 复现）
- `.../logs/dump-config-w1.txt`、`.../logs/dump-config-w4-rc2.txt`（web-transport 行 0 条）
- `.../logs/dump-config-w3-rc5.txt`（rc.5 对照，1 条）与 `.../logs/install-profile-w3-rc5.log`
- `.../logs/install.log`、`.../logs/install-w2.log`、`.../logs/install-profile.log`

## 与已开 issue 的区分

- #838（rc.5 + trial.25）：Officer 准入失败被 remote 不变量 5 吞成 `internal error in remote handler`，根因未定；本轮 rc.5 + trial.48（w3）**能正常 boot 出 Leader + Officer**，所以本 issue 不是 #838 的复现，而是一个版本组合差异：**同一 tag 在 rc.2 上必坏、rc.5 上正常**，且原因已被 `dump-config` 指到具体缺失行。
- #827：stock 安装缺 `@deepseek-ai/dsh-terminal` 导致建不出 Member；本轮 preflight PASS 135 对、`terminals` 已组合，失败点在网络面而非终端面。
- #852：受治 preset 在 UI 里禁用；本 issue 发生在 UI 之前（boot 阶段），二者可叠加。
