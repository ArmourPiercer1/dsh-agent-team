# 原始设计文档 → 中心设计文档 段落级对应性台账

本文件由 `tools/aggregate.py` 从逐组核查结果汇总生成（生成器随仓保存；其逐组中间输入是一次性工作副本，未随仓保存；`data/*.tsv` 是发布的判定结果），逐段明细见 `data/correspondence-p.tsv`（被设计集引用的原始件）与 `data/correspondence-s.tsv`（未被引用的原始件）。判定契约见 `README.md`；本文件只给覆盖与统计，不重复判据。

## 1 状态口径

| 状态 | 含义 |
| --- | --- |
| `A` | 中心文档有落点且含义一致 |
| `B` | 有落点、含义不一致，且该原始段落已被更晚的文档取代（明细列携带完整取代链） |
| `MISSING` | 中心文档集没有任何段落承载该语义 |
| `DEFECT` | 有落点但含义写错（相反／过强／过弱／张冠李戴） |
| `N-A-PROCESS` | 非产品断言（标题、元数据、目录、状态、测试走查、实现内部细节） |
| `存疑` | 落点存在但语义是否一致无法判定，留待第二轮复核（不得读作一致） |
| `G` | 中心集原本无落点，本轮已补入该篇「附录 G 对应性补充」并给了裁决、出处与被取代记录 |
| `OPEN` | 中心集以【设计空白】／OPEN 显式登记了该主题，尚待 owner 裁决（不得读作一致） |
| `OUT-OF-SCOPE` | 该原始段落属于未来版本规划或已放弃方向，不在当前设计集承载范围内 |
| `RETRACTED` | 该行主张经复核为机读摘要臆造，原文不含此语义，已撤回且不计入分母 |
| `未核` | 尚未完成核查的单元（本轮未覆盖，不得读作"一致"） |

## 2 总量

| 家族 | 单元 | A | B | G | MISSING | DEFECT | 存疑 | OPEN | OUT-OF-SCOPE | RETRACTED | N-A-PROCESS | 未核 | 已核覆盖率 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| tier P（设计集引用过） | 17127 | 4408 | 283 | 327 | 0 | 0 | 0 | 31 | 95 | 0 | 11983 | 0 | 100.0% |
| tier S（设计集未引用） | 13017 | 1944 | 280 | 217 | 0 | 0 | 0 | 25 | 59 | 4 | 10488 | 0 | 100.0% |
| **合计** | 30144 | 6352 | 563 | 544 | 0 | 0 | 0 | 56 | 154 | 4 | 22471 | 0 | 100.0% |

## 3 逐文件覆盖

| 原始件 | 单元 | A | B | G | MISSING | DEFECT | 存疑 | OPEN | OUT | RETR | N-A-PROCESS | 未核 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `docs/plans/finished/dsh-agent-team-pre-alpha3-target-system-design.md` | 201 | 40 | 5 | 51 | 0 | 0 | 0 | 0 | 5 | 0 | 100 | 0 |
| `docs/plans/finished/dsh-agent-team-pre-alpha3-grilling-ADR.md` | 189 | 25 | 2 | 41 | 0 | 0 | 0 | 0 | 4 | 0 | 117 | 0 |
| `docs/plans/finished/dsh-agent-team-model-preference-routing-fix-guide.md` | 715 | 86 | 3 | 37 | 0 | 0 | 0 | 0 | 0 | 0 | 589 | 0 |
| `docs/plans/finished/pre-alpha3-F15-MCP-live-loss-zero-core-upgrade-plan.md` | 374 | 13 | 0 | 33 | 0 | 0 | 0 | 0 | 3 | 0 | 325 | 0 |
| `docs/plans/finished/dsh-agent-team-pre-alpha3-refactor-plan.md` | 324 | 29 | 0 | 28 | 0 | 0 | 0 | 0 | 0 | 0 | 267 | 0 |
| `docs/plans/finished/PR29-review-supplement-fix-guide.md` | 299 | 18 | 3 | 24 | 0 | 0 | 0 | 0 | 0 | 0 | 254 | 0 |
| `docs/plans/finished/dsh-agent-team-pr37-42-review-fix-guide.md` | 363 | 34 | 0 | 23 | 0 | 0 | 0 | 0 | 0 | 0 | 306 | 0 |
| `docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md` | 290 | 13 | 2 | 22 | 0 | 0 | 0 | 0 | 0 | 0 | 253 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_T12_Production_Vertical_Closure_Plan_V2_OLD_DSH_PINNED.md` | 729 | 185 | 39 | 21 | 0 | 0 | 0 | 0 | 3 | 1 | 480 | 0 |
| `docs/plans/finished/dsh-agent-team-work-completion-wakeup-architecture.md` | 274 | 127 | 6 | 21 | 0 | 0 | 0 | 1 | 6 | 0 | 113 | 0 |
| `docs/plans/finished/multi-mcp-quick-fix-plan.md` | 420 | 33 | 1 | 20 | 0 | 0 | 0 | 0 | 0 | 0 | 366 | 0 |
| `docs/plans/finished/PR26-supplemental-fix-guide.md` | 161 | 14 | 1 | 13 | 0 | 0 | 0 | 6 | 7 | 0 | 120 | 0 |
| `docs/plans/finished/PR35_phase2_followup_fix_guide.md` | 314 | 79 | 0 | 12 | 0 | 0 | 0 | 2 | 0 | 0 | 221 | 0 |
| `docs/plans/finished/architecture-strict-read-core-spill.md` | 126 | 47 | 0 | 12 | 0 | 0 | 0 | 0 | 3 | 0 | 64 | 0 |
| `docs/plans/finished/dsh-agent-team-restart-recovery-0.1.7-rc.1-guide.md` | 602 | 83 | 0 | 11 | 0 | 0 | 0 | 0 | 10 | 0 | 498 | 0 |
| `docs/plans/finished/PR35_second_followup_fix_guide.md` | 344 | 76 | 2 | 9 | 0 | 0 | 0 | 0 | 0 | 0 | 257 | 0 |
| `docs/plans/active/alpha4-permission-governance/ADR-alpha4-hard-governance.md` | 300 | 191 | 7 | 8 | 0 | 0 | 0 | 2 | 6 | 0 | 86 | 0 |
| `docs/plans/active/alpha4-permission-governance/alpha4-permission-governance-spec.md` | 324 | 146 | 2 | 7 | 0 | 0 | 0 | 9 | 0 | 0 | 160 | 0 |
| `docs/plans/finished/0.1.1-alpha.1-minimal-capability-wiring-plan.md` | 419 | 124 | 5 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 283 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_Team_Create_Minimal_Fix_Plan_20260905.md` | 356 | 85 | 31 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 233 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/ADR-CANDIDATE-blueprint-schema-vnext.md` | 44 | 14 | 1 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 22 | 0 |
| `docs/plans/finished/dsh-agent-team-alpha2-capability-completion-plan.md` | 544 | 145 | 8 | 6 | 0 | 0 | 0 | 1 | 3 | 0 | 381 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_P9_UI_T12_T24_Legacy_Reuse_Implementation_Test_Plan.md` | 611 | 127 | 1 | 5 | 0 | 0 | 0 | 2 | 0 | 0 | 476 | 0 |
| `docs/plans/finished/PR30-model-preference-review-supplement-fix-guide.md` | 369 | 16 | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 348 | 0 |
| `docs/plans/finished/PR34_phase1_followup_fix_guide.md` | 195 | 36 | 4 | 5 | 0 | 0 | 0 | 1 | 0 | 0 | 149 | 0 |
| `docs/plans/memo/alpha6-review-separation/ADR-alpha6-review-capability-20261103.md` | 63 | 14 | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 44 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md` | 62 | 18 | 5 | 5 | 0 | 0 | 0 | 0 | 2 | 0 | 32 | 0 |
| `docs/plans/finished/0.1.1-alpha.1-hardening-fix-and-test-plan.md` | 168 | 61 | 1 | 4 | 0 | 0 | 0 | 2 | 0 | 0 | 100 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md` | 824 | 156 | 16 | 4 | 0 | 0 | 0 | 0 | 3 | 0 | 645 | 0 |
| `docs/plans/finished/dsh-agent-team-c1-leader-approval-repair-plan.md` | 343 | 77 | 17 | 4 | 0 | 0 | 0 | 3 | 1 | 0 | 241 | 0 |
| `docs/plans/finished/dsh-agent-team-work-completion-wakeup-implementation-plan.md` | 383 | 48 | 1 | 4 | 0 | 0 | 0 | 0 | 2 | 0 | 328 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/post-poc-technical-design.md` | 79 | 25 | 11 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 39 | 0 |
| `docs/plans/memo/ute-p0-20261121/05-IMPLEMENTATION-PLAN.md` | 51 | 13 | 0 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 34 | 0 |
| `docs/plans/memo/ute-p0-20261121/06-CAPABILITY-CONTRACT.md` | 23 | 4 | 0 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |
| `docs/plans/third-party/dsh-agent-team_F3_F11_F9_T1.4_repair_recommendation.md` | 499 | 104 | 28 | 4 | 0 | 0 | 0 | 0 | 15 | 0 | 348 | 0 |
| `docs/plans/active/alpha5-sandbox-first/PREVIEW-CONTRACT-2026-11-16.md` | 73 | 16 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 54 | 0 |
| `docs/plans/active/alpha5-sandbox-first/RELEASE-NOTES-0.1.6.md` | 168 | 75 | 2 | 3 | 0 | 0 | 0 | 0 | 2 | 0 | 86 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md` | 895 | 502 | 2 | 3 | 0 | 0 | 0 | 2 | 0 | 0 | 386 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md` | 722 | 407 | 3 | 3 | 0 | 0 | 0 | 0 | 3 | 0 | 306 | 0 |
| `docs/plans/finished/PR23_MCP_INITIAL_GRANT_REVIEW_FIX_GUIDE.md` | 306 | 33 | 1 | 3 | 0 | 0 | 0 | 0 | 1 | 0 | 268 | 0 |
| `docs/plans/finished/dsh-agent-team-repair-guide-20260927.md` | 178 | 45 | 2 | 3 | 0 | 0 | 0 | 4 | 0 | 0 | 124 | 0 |
| `docs/plans/finished/implementation-guide-strict-read-core-spill.md` | 206 | 36 | 1 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 166 | 0 |
| `docs/plans/finished/pr16-multi-mcp-bounded-followup.md` | 217 | 4 | 1 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 209 | 0 |
| `docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md` | 70 | 14 | 1 | 3 | 0 | 0 | 0 | 0 | 3 | 0 | 49 | 0 |
| `docs/plans/memo/ute-g1-20261120/CONTRACT.md` | 52 | 11 | 1 | 3 | 0 | 0 | 0 | 0 | 1 | 0 | 36 | 0 |
| `docs/plans/paused/permission-system-design-0.1.1-alpha.1.md` | 269 | 147 | 7 | 3 | 0 | 0 | 0 | 1 | 3 | 0 | 108 | 0 |
| `docs/repairs/team-projection-recovery-20260927.md` | 40 | 6 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 28 | 0 |
| `docs/plans/active/alpha5-sandbox-first/NATIVE-SOURCE-INVENTORY.md` | 48 | 12 | 1 | 2 | 0 | 0 | 0 | 0 | 0 | 1 | 32 | 0 |
| `docs/plans/active/alpha5-sandbox-first/V016-RC1-GO-NO-GO.md` | 44 | 1 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 41 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_Team_Create_Root_Work_Workspace_Fix_Plan_20260905.md` | 502 | 35 | 6 | 2 | 0 | 0 | 0 | 0 | 1 | 0 | 458 | 0 |
| `docs/plans/finished/PR21_work_completion_wakeup_final_fix_guide.md` | 220 | 25 | 0 | 2 | 0 | 0 | 0 | 0 | 2 | 0 | 191 | 0 |
| `docs/plans/finished/pr20-c1-final-closure-task.md` | 228 | 42 | 0 | 2 | 0 | 0 | 0 | 2 | 0 | 0 | 182 | 0 |
| `docs/plans/memo/alpha5-sandbox-first-20261101/IMPLEMENTATION-PLAN.md` | 108 | 34 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 72 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/tool-fork-debt.md` | 19 | 10 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 0 |
| `docs/plans/memo/post-alpha4-debt-register.md` | 113 | 18 | 1 | 2 | 0 | 0 | 0 | 3 | 0 | 0 | 89 | 0 |
| `docs/plans/active/alpha5-sandbox-first/PRODUCT-DEBT-REGISTER.md` | 138 | 37 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 100 | 0 |
| `docs/plans/active/alpha5-sandbox-first/V016-PREVIEW-CLOSEOUT-STATUS.md` | 31 | 4 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 26 | 0 |
| `docs/plans/active/alpha5-tool-io-governance/ALPHA5-EFFECTIVE-BACKLOG.md` | 12 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 11 | 0 |
| `docs/plans/finished/0.1.1-alpha-roadmap-memo.md` | 205 | 70 | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 131 | 0 |
| `docs/plans/finished/ADR-strict-read-core-spill-plugin-layer.md` | 82 | 36 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 44 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md` | 1131 | 396 | 13 | 1 | 0 | 0 | 0 | 0 | 2 | 0 | 719 | 0 |
| `docs/plans/finished/MCP_BLUEPRINT_INITIAL_GRANT_FIX_PLAN.md` | 257 | 53 | 0 | 1 | 0 | 0 | 0 | 0 | 1 | 0 | 202 | 0 |
| `docs/plans/finished/PR35_final_closeout_fix_guide.md` | 145 | 52 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 92 | 0 |
| `docs/plans/finished/dsh-agent-team-0.1.7-rc.1-upgrade-plan.md` | 447 | 47 | 19 | 1 | 0 | 0 | 0 | 2 | 3 | 0 | 375 | 0 |
| `docs/plans/finished/dsh-agent-team-rc2-repair-plan.md` | 511 | 64 | 4 | 1 | 0 | 0 | 0 | 0 | 1 | 0 | 441 | 0 |
| `docs/plans/finished/fix-agentsetup-explicit-agent-compat-prompt.md` | 245 | 8 | 3 | 1 | 0 | 0 | 0 | 0 | 4 | 0 | 229 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/P0-independent-adapter-poc-implementation-guide.md` | 81 | 12 | 7 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 61 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/architecture.md` | 63 | 16 | 8 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 38 | 0 |
| `docs/plans/memo/alpha6-review-separation/alpha6-execution-plan-20261102.md` | 60 | 15 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 0 | 42 | 0 |
| `docs/plans/memo/ute-p0-20261121/04-SEAMS.md` | 20 | 4 | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 13 | 0 |
| `.agents/notes/archived/README.md` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| `.agents/notes/implemented/EB-ADR-0003-document-consistency-gates-implemented.md` | 8 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 0 |
| `.agents/notes/proposed/EB-ADR-0001-document-consistency-gates.md` | 9 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 9 | 0 |
| `.agents/notes/proposed/EB-ADR-0004-plugin-manager-install-action-boundary.md` | 12 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 0 |
| `.agents/notes/rejected/EB-ADR-0002-no-frozen-tool-whitelist.md` | 9 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |
| `docs/BRANCHING.md` | 9 | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 5 | 0 |
| `docs/DEV-LIVE-OPERATOR-GUIDE.md` | 24 | 16 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 8 | 0 |
| `docs/DIAGNOSIS-CALL-CHAIN.md` | 27 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| `docs/PARALLEL-INTEGRATION.md` | 59 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 54 | 0 |
| `docs/alpha2-capability-completion-code-review.md` | 74 | 5 | 6 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 62 | 0 |
| `docs/contracts/engineering-baseline/promotion-rules.md` | 11 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 0 |
| `docs/contracts/g3-report.md` | 43 | 12 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 30 | 0 |
| `docs/ideas/IDEA-EB-0001-change-impact-graph.md` | 11 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 10 | 0 |
| `docs/ideas/IDEA-EB-0002-install-internal-io-governance-review.md` | 11 | 4 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 6 | 0 |
| `docs/ideas/README.md` | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 0 |
| `docs/issues/team-persona-requirement-preset-id-bug-report.md` | 44 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 41 | 0 |
| `docs/migration/legacy-behavior-inventory.md` | 76 | 29 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 41 | 0 |
| `docs/migration/reuse-map.md` | 27 | 10 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 16 | 0 |
| `docs/plans/active/alpha4-permission-governance/alpha4-implementation-plan.md` | 255 | 25 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 228 | 0 |
| `docs/plans/active/alpha5-sandbox-first/ALPHA5-END-STATE.md` | 52 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 50 | 0 |
| `docs/plans/active/alpha5-sandbox-first/ALPHA5-SANDBOX-BACKLOG.md` | 108 | 19 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 89 | 0 |
| `docs/plans/active/alpha5-sandbox-first/LIVE-EVIDENCE-LEDGER.md` | 51 | 6 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 44 | 0 |
| `docs/plans/active/alpha5-sandbox-first/OWNER-DECISIONS-2026-11-09.md` | 66 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 58 | 0 |
| `docs/plans/active/alpha5-sandbox-first/PHASE-REPORT-2026-11-10.md` | 104 | 19 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 82 | 0 |
| `docs/plans/active/alpha5-sandbox-first/PREVIEW-READINESS-2026-11-15.md` | 104 | 19 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 85 | 0 |
| `docs/plans/active/alpha5-sandbox-first/RUNBOOK-CONTROL-ABANDONED.md` | 51 | 29 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 22 | 0 |
| `docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md` | 193 | 29 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 164 | 0 |
| `docs/plans/active/alpha5-sandbox-first/V016-PREVIEW-CLOSEOUT-PLAN.md` | 44 | 11 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 33 | 0 |
| `docs/plans/active/alpha5-sandbox-first/WP-AGENT-EXECUTION-REALM.md` | 20 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 0 | 12 | 0 |
| `docs/plans/active/alpha5-sandbox-first/WP-F2-GOAL-DOMAIN-AUTHORITY.md` | 16 | 5 | 1 | 0 | 0 | 0 | 0 | 0 | 4 | 0 | 6 | 0 |
| `docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md` | 56 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 54 | 0 |
| `docs/plans/active/alpha5-tool-io-governance/TOOL-CAPABILITY-MATRIX-9b2.md` | 32 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 32 | 0 |
| `docs/plans/active/alpha5-tool-io-governance/current-execution-plan.md` | 15 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 13 | 0 |
| `docs/plans/active/alpha5-tool-io-governance/m0-closure-v3/M0-A-LIFECYCLE-CONTRACT-v1.1.md` | 22 | 6 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 8 | 0 |
| `docs/plans/active/alpha5-tool-io-governance/m0-closure-v3/M0-B-FAMILY-TARGET-CONTRACTS.md` | 105 | 23 | 9 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 73 | 0 |
| `docs/plans/active/alpha5-tool-io-governance/m0-closure-v3/M0-PLANB-ASSEMBLY.md` | 32 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 28 | 0 |
| `docs/plans/active/alpha5-tool-io-governance/m0-closure-v3/machine-v3/README.md` | 16 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 16 | 0 |
| `docs/plans/active/unified-baseline-alpha5/current-implementation-plan.md` | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |
| `docs/plans/finished/0.1.1-alpha.2-detailed-development-plan.md` | 329 | 83 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 241 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_P8-S_Backend_Closure_Plan_20260831.md` | 770 | 129 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 638 | 0 |
| `docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md` | 560 | 84 | 24 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 452 | 0 |
| `docs/plans/finished/PR21_work_completion_wakeup_fix_guide.md` | 290 | 35 | 8 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 246 | 0 |
| `docs/plans/finished/PR26-final-supplemental-fix-guide.md` | 124 | 20 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 104 | 0 |
| `docs/plans/finished/PR35_third_followup_fix_guide.md` | 213 | 53 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 160 | 0 |
| `docs/plans/finished/TEAM_D1-D6_REPAIR_PLAN.md` | 266 | 31 | 9 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 224 | 0 |
| `docs/plans/finished/TEAM_D1-D6_REPAIR_PLAN_V2.md` | 138 | 28 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 109 | 0 |
| `docs/plans/finished/TEAM_DTEST_WORKSPACE_PLAN.md` | 43 | 4 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 37 | 0 |
| `docs/plans/finished/TEAM_DTEST_WORKSPACE_PLAN_V2.md` | 57 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 51 | 0 |
| `docs/plans/finished/dsh-agent-team-alpha2-hardening-followup-repair-plan.md` | 236 | 33 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 202 | 0 |
| `docs/plans/finished/dsh-agent-team-alpha2-permission-boundary-hardening.md` | 537 | 105 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 422 | 0 |
| `docs/plans/finished/dsh-agent-team-exec-autonomy-contract-plan.md` | 28 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 23 | 0 |
| `docs/plans/finished/pr31_supplemental_fix_guide.md` | 441 | 10 | 3 | 0 | 0 | 0 | 0 | 5 | 1 | 0 | 422 | 0 |
| `docs/plans/finished/team_send_message_liveness_fix_guide.md` | 250 | 41 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 202 | 0 |
| `docs/plans/issue-fix/a4-pre0-ledger-category-closure.md` | 22 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 16 | 0 |
| `docs/plans/issue-fix/issue#1/dsh-agent-team-issue-1-async-delegation-repair-plan.md` | 447 | 103 | 10 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 332 | 0 |
| `docs/plans/issue-fix/issue#2/dsh-agent-team-alpha2-blueprint-loading-parallel-repair-plan.md` | 430 | 101 | 9 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 319 | 0 |
| `docs/plans/issue-fix/issue#2/dsh-agent-team-alpha2-issue2-permission-repair-plan.md` | 3 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/01-DECISIONS-AND-SCOPE.md` | 13 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/02-ARCHITECTURE-AND-AUTHORITY.md` | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 14 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/03-TEST-CATALOG-AND-CONTRACTS.md` | 19 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 18 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/04-IMPACT-PLANNER-AND-TIERS.md` | 21 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 18 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/05-SCRIPTED-MODEL-AND-ORACLE.md` | 26 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 24 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/06-WORLD-FACTORY-AND-FAULTS.md` | 20 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 16 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/07-CENSUS-SHARDING-AND-AGGREGATOR.md` | 21 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 17 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/08-BUILD-CACHE-AND-PROVENANCE.md` | 22 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 21 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/09-RESULTS-EVIDENCE-AND-RELEASE.md` | 21 | 4 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 16 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/10-GITHUB-ACTIONS-INTEGRATION.md` | 23 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 21 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/11-MIGRATION-AND-ACCEPTANCE.md` | 37 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 37 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/12-INVARIANTS-AND-NEGATIVE-CONTROLS.md` | 13 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 11 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/13-REFERENCES-AND-RECONCILIATION.md` | 22 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 21 | 0 |
| `docs/plans/memo/agent-testing-infrastructure-20261114/README.md` | 11 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 10 | 0 |
| `docs/plans/memo/alpha5-reset-20261025/center-assembly-architecture.md` | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |
| `docs/plans/memo/alpha5-sandbox-first-20261101/ADR.md` | 52 | 36 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 14 | 0 |
| `docs/plans/memo/alpha5-sandbox-first-20261101/ARCHITECTURE.md` | 35 | 19 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 15 | 0 |
| `docs/plans/memo/alpha5-sandbox-first-20261101/DELTA-POC-AFTER-B2R.md` | 15 | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 11 | 0 |
| `docs/plans/memo/alpha5-sandbox-first-20261101/FORK-POC-RESOLUTION-PROPOSAL.md` | 30 | 15 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |
| `docs/plans/memo/alpha5-sandbox-first-20261101/POC-PLAN.md` | 15 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 11 | 0 |
| `docs/plans/memo/alpha5-sandbox-first-20261101/TOOL-ADOPTION-MATRIX.md` | 18 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 13 | 0 |
| `docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md` | 32 | 10 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 21 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/ADR-alpha5-tool-io-governance.md` | 21 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 11 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/ADR-vnext-blueprint-schema-v4.md` | 28 | 7 | 3 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 15 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/S0-SELECTION-MATRIX.md` | 36 | 6 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 29 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/alpha5-s0-pr0-pr8-implementation-plan.md` | 82 | 20 | 12 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 50 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/README.md` | 7 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 6 | 0 |
| `docs/plans/memo/alpha5-tool-io-governance/pr8-accept/e2e-skeleton/README.md` | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 8 | 0 |
| `docs/plans/memo/alpha6-review-separation/implementation-status-20261104.md` | 34 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 29 | 0 |
| `docs/plans/memo/alpha6-review-separation/root-wiring-and-v5-activation-plan-20261104.md` | 13 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 8 | 0 |
| `docs/plans/memo/b1-collect-20261116/README.md` | 42 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 41 | 0 |
| `docs/plans/memo/b2-collect-20261116/README.md` | 110 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 110 | 0 |
| `docs/plans/memo/b3-collect-20261116/README.md` | 79 | 5 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 72 | 0 |
| `docs/plans/memo/ci-cost-reduction-20261102/PLAN.md` | 123 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 111 | 0 |
| `docs/plans/memo/f10-contract-identity-20261120/README.md` | 34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 34 | 0 |
| `docs/plans/memo/host-assets-20261116/README.md` | 48 | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 34 | 0 |
| `docs/plans/memo/m7a-real-host-20261115/README.md` | 134 | 9 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 123 | 0 |
| `docs/plans/memo/m7b1-b4-20261116/README.md` | 41 | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 38 | 0 |
| `docs/plans/memo/perf-diag-20261115/README.md` | 75 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 74 | 0 |
| `docs/plans/memo/perf-rank1-20261116/README.md` | 34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 34 | 0 |
| `docs/plans/memo/perf-rank3a-20261116/README.md` | 71 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 68 | 0 |
| `docs/plans/memo/residual-fixes-20261116/README.md` | 28 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 28 | 0 |
| `docs/plans/memo/tinf-m0-baseline-20261114/README.md` | 38 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 38 | 0 |
| `docs/plans/memo/tinf-m1-catalog-20261114/README.md` | 29 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 29 | 0 |
| `docs/plans/memo/tinf-m2-oracle-20261114/README.md` | 29 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 28 | 0 |
| `docs/plans/memo/tinf-m3-timing-hostcache-20261114/README.md` | 57 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 56 | 0 |
| `docs/plans/memo/tinf-m4-census-plan-20261114/README.md` | 37 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 36 | 0 |
| `docs/plans/memo/tinf-m5-census-cutover-20261114/README.md` | 56 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 55 | 0 |
| `docs/plans/memo/tinf-m6-retire-handlists-20261115/METRICS.md` | 33 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 33 | 0 |
| `docs/plans/memo/tinf-m6-retire-handlists-20261115/README.md` | 40 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 40 | 0 |
| `docs/plans/memo/tinf-observer-20261119/README.md` | 36 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 36 | 0 |
| `docs/plans/memo/tinf-p1-verification-semantics-20261115/README.md` | 41 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 41 | 0 |
| `docs/plans/memo/tinf-trust-closeout-20261115/README.md` | 33 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 33 | 0 |
| `docs/plans/memo/uncollected-audit-20261115/README.md` | 49 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 49 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/REVIEW-MODEL-ROUTING.md` | 17 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/execution-plan.md` | 45 | 7 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 37 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/G1-F-G3-REVIEW-R2.md` | 23 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 23 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/G1-F-REVIEW-R1.md` | 21 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 19 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/G2-REVIEW-R1.md` | 13 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/G2-REVIEW-R2.md` | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/G4-PROMOTION-REVIEW-R1.md` | 17 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 17 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/G4-PROMOTION-REVIEW-R2-A-glm.md` | 51 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 46 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/G4-PROMOTION-REVIEW-R2-B-v4pro.md` | 38 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 34 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/G4-PROMOTION-REVIEW-R2.md` | 19 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 18 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/GATE-LEDGER.md` | 13 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/GATE-VERDICTS.md` | 9 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 9 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/HANDOFF-U6-20261026.md` | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 9 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/REMEDIATION-REVIEW-R1.md` | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 10 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/RULING-B-G4R-3.md` | 22 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 22 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/RULING-B-G4R-4.md` | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 10 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/RULING-B-G4R-5.md` | 9 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 8 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/RULING-B-G4R-6.md` | 13 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 13 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/U6-PR2-REVIEW-R1.md` | 14 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 13 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/U6-PR2-REVIEW-R2.md` | 12 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/U6-PR3-REVIEW-R1.md` | 15 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/U6-PR4-REVIEW-R1.md` | 17 | 1 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 14 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/U6-PR4-REVIEW-R2.md` | 10 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 9 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/U6-PR5-REVIEW-R1.md` | 23 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 22 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/U6-PR6-REVIEW-R1.md` | 22 | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 19 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/USER-RULING-20261029.md` | 10 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 9 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/gates/USER-RULING-20261029B.md` | 4 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/state-home/PRODUCTION-HOME-DESIGN.md` | 28 | 12 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 16 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/state-home/R-STATE-HOME-1-POC-20261030.md` | 29 | 6 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 19 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u6/G4-CORE-EVIDENCE.md` | 20 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 19 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u6/README.md` | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 8 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u6/U6-SLICE-PLAN.md` | 28 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 26 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u6/conditions.md` | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u6/five-stage-implementation-plan.md` | 3 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u6/phase-1-freeze-inventory-feasibility.md` | 3 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u7/DOMAIN-EXCLUSION.md` | 25 | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 10 | 0 |
| `docs/plans/memo/unified-baseline-alpha5-20261025/u7/EXTERNAL-TOOL-CONTROL-DESIGN.md` | 26 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 0 | 14 | 0 |
| `docs/plans/memo/ute-g1-20261120/APPROVAL-REQUEST-2026-11-20.md` | 26 | 3 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 19 | 0 |
| `docs/plans/memo/ute-g1-20261120/FS-ERROR-PROTOCOL.md` | 89 | 4 | 0 | 0 | 0 | 0 | 0 | 5 | 3 | 0 | 77 | 0 |
| `docs/plans/memo/ute-g1-20261120/INVENTORY.md` | 42 | 4 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 36 | 0 |
| `docs/plans/memo/ute-g1-20261120/PROGRESS-2026-11-20.md` | 15 | 1 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 11 | 0 |
| `docs/plans/memo/ute-g1-20261120/PROGRESS-2026-11-21.md` | 17 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |
| `docs/plans/memo/ute-g1-20261120/README.md` | 41 | 4 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 35 | 0 |
| `docs/plans/memo/ute-g1-20261120/RELEASE-REQUEST-2026-11-21.md` | 71 | 0 | 11 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 60 | 0 |
| `docs/plans/memo/ute-g1-20261120/RETIREMENT.md` | 73 | 6 | 37 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 30 | 0 |
| `docs/plans/memo/ute-g1-fs-20261119/README.md` | 25 | 5 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 18 | 0 |
| `docs/plans/memo/ute-p0-20261121/01-ASSET-INVENTORY.md` | 80 | 13 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 67 | 0 |
| `docs/plans/memo/ute-p0-20261121/02-SERVING-CENSUS.md` | 24 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 18 | 0 |
| `docs/plans/memo/ute-p0-20261121/03-RETIRE-KEEP.md` | 36 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 34 | 0 |
| `docs/plans/memo/ute-p0-20261121/07-A1-SEAM-DECISION.md` | 20 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |
| `docs/plans/memo/ute-p0-20261121/08-CENTRE-COMPOSITION.md` | 12 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 9 | 0 |
| `docs/plans/memo/ute-p0-20261121/README.md` | 20 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 14 | 0 |
| `docs/plans/memo/ute1-fs-binding-20261120/README.md` | 79 | 10 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 68 | 0 |
| `docs/plans/paused/0.1.1-alpha.1-execution-plan-24h.md` | 80 | 14 | 9 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 56 | 0 |
| `docs/plans/paused/0.1.1-alpha.1-implementation-scope-and-plan.md` | 196 | 77 | 3 | 0 | 0 | 0 | 0 | 0 | 5 | 0 | 111 | 0 |
| `docs/plans/paused/ADR-001-hierarchical-self-frozen-permission-governance.md` | 193 | 90 | 24 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 77 | 0 |
| `docs/runbooks/PR-DRAFT-FIRST.md` | 21 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 21 | 0 |
| `docs/runbooks/REVIEW-WAKE-ACCEPTED-NOT-CLAIMED.md` | 51 | 19 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 32 | 0 |

## 证据边界

- 单元切分来自 `extract_units.py`：标题、段落、列表项各成单元；表格整表算一个单元。切分口径决定单元数，不改变判据。
- `未核` 是未完成项，不是"一致"；覆盖率为 100% 前，本台账不能当作完整证明。
- 本台账只记录对应关系与证据，不构成新的设计裁决；任何裁决冲突按 `docs/design/00-authority-and-generations.md` 的单一时间规则处理。
