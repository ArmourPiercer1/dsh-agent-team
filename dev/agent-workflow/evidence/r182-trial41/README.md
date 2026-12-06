# r182-trial41 —— 两轮六世界舰队（`.41` 找缺陷 → `.42` 验证修复）

2026-12-06。本目录只存证据，不改产品。

## 目录

| 路径 | 内容 |
| --- | --- |
| `briefs/SUMMARY.md` | **先看这个。** 两轮对比、六世界结果、独立复核、预期写错的三处、仍不修的边界 |
| `briefs/WORLD-AGENT-BRIEF.md` | round 182 的 13 项探针简报（历史输入，保留原样） |
| `briefs/BRIEF-183-ADDENDUM.md` | round 183 的增补，与旧简报冲突处以此为准（C0 细节必须到、B 成员集合更正、F/F2 细节键、I 拆成 I-a/I2、14 项探针） |
| `fleet-r182/` | `.41` 六世界原始证据（探针 13 项，F/F2 全红 = 本轮找到的真缺陷） |
| `fleet-r183/` | `.42` 六世界原始证据（探针 14 项，84/84 PASS） |
| `scripts/` | 世界创建脚本（`provision-6.sh` = `.41`，`provision-183.sh` = `.42`）与每个世界的 `boot-*.sh` |
| `logs/` | 各世界的 provision 日志与状态文件 |
| `gates/` | 本轮五次 `--full` 门禁日志（含一次红的，见下） |

每世界目录里：`REPORT.md`（人读）、`result.json`（机读：`probes` / `causeDetails` / `unknowns` / `expectationsWrong` / `portAfter`）、其余为原始 HTTP 响应、console 文本、落盘 JSON。

## 门禁日志对照

| 文件 | HEAD | 结果 |
| --- | --- | --- |
| `gate-de5304d06.log` | `de5304d06`（`.41` release） | pass=10 fail=0（299.6 s） |
| `gate-2a53b6329.log` | `2a53b6329` | 红（census / 旧 D5 断言仍写死降级） |
| `gate-f32d42c52.log` | `f32d42c52` | 红（typecheck + census 连带） |
| `gate-1b74a8bb9.log` | `1b74a8bb9` | pass=10 fail=0（297 s） |
| `gate-42-final.log` | `cebe0e546`（`.42` release） | pass=10 fail=0（305.5 s） |

两次红都是本轮自己写错的测试/类型，修完在同一个 HEAD 上重跑转绿；红日志保留，不当"通过"，也不当"产品有问题"。

## 这些证据不能证明什么

- 全部是单元级 + 宿主 console 文本 + HTTP 原始字节 + 落盘 JSON。
- **真实浏览器 GUI 从未打开过**（本机没有 `bsk` 命令行工具），所以"界面已修好"不是已证事实。
- 补救话是提示文本，产品不会自动修改用户的坏蓝图。

## 一处记账小瑕疵（已在 `briefs/SUMMARY.md` 披露）

`fleet-r183/r183-w2`、`r183-w4`、`r183-w6` 的 `result.json` 里 `causeDetails.H` 映射表没填（子代理漏写）。H 探针本身 PASS，原始响应字节里细节完整；我用独立脚本重扫了全部六世界的原始 JSON 补齐交叉验证（结果见 SUMMARY 第三节）。
