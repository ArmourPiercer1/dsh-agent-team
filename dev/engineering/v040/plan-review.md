# Independent review of the alpha.5 trial repair plan

OpenCode Go · deepseek-v4.1-flash · fresh ephemeral session

Reviewed 6f8591aa266a11a281eede0cc3504a685b07e309
Verdict: APPROVE

本提案只在规划与设计文档中新增 R7.4，以及对应的路径、依赖和当前裁决。我核对了完整 diff 和排程：R7.4 位于 R7.3 之后，R7.2 的前置条件中加入了 R7.4，相关节点均可达且排程无环；路径集合覆盖成员搜索工具硬链接激活、蓝图与后端配置的校验及错误定位、审批到期状态、权限族边界和随包示例这些修复范围。共享文件仍由丙先交付；`shared.json` 由目录收紧为当前四个精确文件，没有改变既有 owner，也没有改变审批内容。alpha.3/alpha.4 的标签、交付回执和既有证明均保持原样。R7.4 只新增自己的独立交付记录；验收仍要求在隔离的 rc.1 中复现、保留原始失败输入与日志、不回退旧数据或拒绝路径，并继续做宿主、两包、双装、热重载和真实 Git 安装验收。正式版 R7.2 仍须另行独立验收，不复用试用证明。设计册 T15 #13 与 31 §6 的审批到期失效语义一致，并明确未决语义不在本次修复中裁决。本次评审只核对规划与路径，不表示已验证尚未实现的修复。

后续实施约束如下：当前 `release-version.mjs` 只定义 alpha.3/alpha.4，`distribution.mjs` 的必需节点仍为 R5.4、R7.2首、R7.3，`targets.mjs` 仍以 R7.3 的修复证明作为依据；因此，R7.4 的独立判定与 alpha.5 版本识别必须先由丙在共享链上单独提交、经独立审查并登记，不能由甲在 R7.4 内修改，也不能沿用旧判定放行 alpha.5。`tests/v040/browser/team.spec.ts` 存在 callback 预批准安排；如果 R7.4 改动该测试，只能在共享链上重新独立审查并更新 `callback-handoff.json`，候选内不得改写或绕过该预批准，否则会触发 callback 校验并阻断。集成时还需用单独记录提交更新 `activation.json` 的 `planCommit`、包含本次设计册改动的 manifest 和评审摘要，同时保留既有批准链与旧标签不变。
