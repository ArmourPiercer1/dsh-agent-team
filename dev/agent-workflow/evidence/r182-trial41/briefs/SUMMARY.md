# 两轮真实世界舰队汇总（.41 找 bug → .42 验证修复）

- 时间：2026-12-06
- 对象：`v0.3.0-trial.41`（找问题）与 `v0.3.0-trial.42`（验证修复）
- 世界：每轮 6 个独立世界，3 个跑 rc.2 宿主、3 个跑 rc.5 宿主，各自独立 `DSH_HOME`、独立端口、独立产物目录
- 纪律：不合并、不发布、不改 upstream、不碰 `:3080` / `~/.dsh` / `~/.bsk`

---

## 一、一句话结论

**上一轮（.41）六个世界一致抓到同一个真 bug：插件拒绝请求时，机器可读的细节（`details.cause.details`）是空的。.42 把它修好了，本轮六个世界 84/84 个探针全过，而且我用自己的脚本把 6 个世界里全部 220 多个错误响应逐字节重扫了一遍——没有任何一个错误退化成 `internal-error`，也没有任何该带细节的拒绝丢细节。**

## 二、.41 抓到的问题（为什么会失败）

`TEAM_BLUEPRINT_SOURCE_INVALID` 这个错误码本身是对的（意思是：蓝图文件找到了、也读得出来，但内容不合法），错误消息里也正确写明了是哪个文件（`(source: r182-broken.yaml)`）。但线上传回来的 `details.cause.details` 是空的，所以调用方只能知道"有个蓝图坏了"，拿不到**坏在哪一行、哪个字段、原始错误码是什么**。

这直接违反了我们冻结的不变量 4a/4b：每个被拒绝的插件请求都必须带上机器可读的细节。

**根因**：插件内部把诊断包命名成单数 `detail`（`TeamPluginError.detail`），而线上协议和另外 200 多个错误类型全都用复数 `details`。两个负责"把内部错误翻译成线上错误"的映射器只读了 `details`，于是插件的诊断包被静默丢掉。修的时候还暴露了第二个映射器（生产链路 `s6-remote.ts` 里还有一份），只修第一个的话单测能过、真实世界照样是空——这也是为什么这轮必须用真实世界而不是只看单测。

对比数字：

| 轮次 | 探针/世界 | 失败探针 | 说明 |
| --- | --- | --- | --- |
| .41（r182） | 13 | 6/6 世界都是 F、F2、I 三个 | F/F2 = 真 bug（细节丢失）；I = 我们简报写错了预期，不是产品 bug |
| .42（r183） | 14 | 0 | 6/6 世界 14/14 全 PASS，共 84 个探针 |

## 三、.42 六个世界的结果

| 世界 | 宿主 | 端口 | 探针 | 结果 | 端口收尾 |
| --- | --- | --- | --- | --- | --- |
| r183-w1 | rc.5 | 13201 | 14 | 14/14 PASS | 已回到 `000` |
| r183-w2 | rc.2 | 3251 | 14 | 14/14 PASS | 已回到 `000` |
| r183-w3 | rc.5 | 13203 | 14 | 14/14 PASS | 已回到 `000` |
| r183-w4 | rc.2 | 3253 | 14 | 14/14 PASS | 已回到 `000` |
| r183-w5 | rc.5 | 13205 | 14 | 14/14 PASS | 已回到 `000` |
| r183-w6 | rc.2 | 3255 | 14 | 14/14 PASS | 已回到 `000` |

六个世界的 `unknowns` 都是空数组（即没有任何"没测成/不知道"的格子），没有跳过任何探针。

### 每个探针测的是什么（用大白话）

- **A**：装上去的确实是 .42 这个版本吗 —— 版本号、安装行、三处代码特征、`/team-remote` 挂载点、蓝图目录能列出来。
- **B**：蓝图里声明"禁止某工具"的团队，创建出来后成员表对不对、有没有半提交的残留。
- **C / D**：请求一个完全不存在的蓝图，会不会给出明确的"找不到"（而不是笼统的内部错误），并且不留下垃圾。
- **E**：目录里明明有蓝图、但目录是坏的（比如文件被删），错误该指向谁。
- **F / F2**：蓝图内容坏了（F 是保存的文件，F2 是内置的冻结蓝图被篡改），能不能说出"哪个字段、原始错误码、哪个文件"。
- **G**：蓝图列表面板在文件坏掉时，该显示"读不了"而不是崩溃或假装正常。
- **H**：把文件或目录权限改成不可读（`chmod 000`），准确报"文件读不了/目录读不了"，恢复权限后能正常回来。
- **I / I2**：蓝图声明的版本号是旧版本时，给出"需要迁移"的明确拒绝 + 完整细节（I 走保存的文件，I2 走内置冻结蓝图）。
- **J**：蓝图 ID 本身不合法（带空格、空字符串、带 `@`）时，报"ID 不合法"，不会误报成"找不到"。
- **K**：错误词汇表全线稳定：同一请求重复两次结果一致，每个拒绝都带细节，`internal-error` 计数为 0。
- **L**：预设（preset）可加载、工具排程行数正确、4 个根会话在冷启动窗口里被唤醒、重试幂等、成员投影正确。

### 每个世界都确认了的关键字节（我的独立复核）

我没有只信子代理写的结论，而是写脚本把这 6 个世界里所有 `.json` 错误响应重新解析了一遍：

- **`internal-error` 出现次数：0**（6 个世界合计）。
- **带细节的拒绝**：`TEAM_BLUEPRINT_NOT_FOUND`、`TEAM_BLUEPRINT_SOURCE_INVALID`、`TEAM_BLUEPRINT_FILE_UNREADABLE`、`TEAM_BLUEPRINT_DIR_UNREADABLE`、`BLUEPRINT_MIGRATION_REQUIRED`、`INVALID_BLUEPRINT_ID`（`@` 那种）——全部带非空 `details.cause.details`。
- **唯一不带细节的两类**：蓝图 ID 是空字符串或带空格时的 `INVALID_BLUEPRINT_ID`。这是参数在查蓝图之前就被拒了，本来就没有"蓝图层面的细节"可带，属于设计如此，探针 J 的预期也写明了这一点。

六个世界给出来的细节内容高度一致，例如：

- F：`{path: "$.members[0].capabilities.permissions.allow[0].resource.kind", domainCode: "MALFORMED_DTO", sourceName: "r182-broken.yaml"}`
- F2：`{unknownFields: ["bogusTopLevelField"], domainCode: "MALFORMED_DTO", sourceName: "blueprint_registry:<id>@1"}`
- H1：`{name: "r182-io.yaml", reason: "file-unreadable", code: "EACCES"}`
- H3：`{dir: ".../triggers/homes/<world>/blueprints", reason: "dir-unreadable", code: "EACCES"}`
- I2：`{blueprintId, revision, schemaVersion: 2, origin: "frozen", migrationState: "migration-required", supportedVersions: [3,4,5]}`

## 四、三个"预期写错了"的地方（是文档的错，不是产品的错）

这三个必须列出来，否则下次还会有人照着旧简报去判失败：

1. **B 的成员集合**：旧简报说"禁止工具的团队应该有 Leader+Worker+Officer 三个成员"，实测只有 Leader+Officer。真实语义是：Worker 是委派时才实例化的模板，不是创建时就拉起来的。简报已更正。
2. **H1 的细节字段名**：旧简报说细节里会有 `sourceFile`，实测是 `name`。产品行为对，是简报猜错了字段名。
3. **I 里"文件写死版本 99"的分支**：旧简报期望 `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`，实测是 `TEAM_BLUEPRINT_NOT_FOUND` 且该蓝图不出现在列表里。原因见第六节（这是已知且刻意未修的设计边界），所以补了一版 I2：把内置冻结蓝图的版本改成 2，才真正能打到"需要迁移"那道门。

## 五、这轮**没有**做的事（不能说成已修）

- **真实浏览器里的图形界面从没打开过。** 所有结论都是单元级 + 宿主控制台文本 + HTTP 原始字节 + 落盘 JSON。所以"界面已修好"这种话不能说。
- **测试用的 `bsk` 命令行工具在本机不存在**，浏览器自动化跑不了。
- 建议性的东西只写进文档，产品不会自动修复别人的坏蓝图。

## 六、刻意不修的边界（继续保持公开披露）

1. 一个"从来没声明过版本号"的保存文件，在身份扫描阶段就被丢掉了，所以永远打不到版本门那道检查——它会被报成"找不到"。要打到版本门，只能走内置冻结蓝图（这就是 I2 存在的原因）。
2. 内联引导（bootstrap anchor）解析失败仍然是 `MALFORMED_DTO`，但它不会出现在线上响应里。
3. `root.ts:2463-2478` 的创建前置检查仍然是 `TEAM_RUNTIME_COMPATIBILITY_BLOCKED` / `blueprint-unresolvable`，只有竞态窗口才能看到。
4. 老模板绑定路径 `template-binding.mjs:124` 和领域静态目录仍然是 `MALFORMED_DTO`。

## 七、证据在哪

| 内容 | 路径 |
| --- | --- |
| .41 六个世界原始证据 | `dev/agent-workflow/evidence/r182-trial41/fleet-r182/` |
| .42 六个世界原始证据 | `dev/agent-workflow/evidence/r182-trial41/fleet-r183/` |
| 两份探针简报 | `dev/agent-workflow/evidence/r182-trial41/briefs/` |
| 世界创建与启动脚本 | `dev/agent-workflow/evidence/r182-trial41/scripts/` |
| CI 门禁日志 | `dev/agent-workflow/evidence/r182-trial41/gates/` |

每个世界目录里 `REPORT.md` 是人读的报告，`result.json` 是机器读的结论（含 `causeDetails` 细节映射、`unknowns`、`expectationsWrong` 三张表），其余是原始 HTTP 响应、控制台输出、落盘快照。

> 记账小瑕疵（不影响结论）：
>
> 1. w2/w4/w6 的 `result.json` 里 `causeDetails.H` 这张映射表没填（子代理忘了写），但 H 探针本身是 PASS，原始响应字节里细节完整。第三节的独立脚本重扫了全部六个世界的原始字节，补上了这个交叉验证。
> 2. w5 的探针脚本自己出过一次 bug（第二轮循环把 boot 窗口测量跳过了），测试员改成在 I2 那一轮的启动上补测，两次读数都记在报告里；这是探针的问题、不是产品的问题，按原样写进 `r183-w5/REPORT.md` 没有掩盖。
> 3. 六个世界都没跳过任何探针，`unknowns` 全空；但"全 PASS"指的是**探针口径内**全 PASS，不等于"产品没有其它问题"——第六节列的边界仍然成立，真实浏览器 GUI 仍然没验过。
