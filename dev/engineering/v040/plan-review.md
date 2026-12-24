# Plan review — governed skill libraries and member mounts

Reviewed: 7c70e79adb0566dcc94d9a58d04b929d589249f4
Reviewer: opencode-go/deepseek-v4.1-flash
Integrator: codex
Date: 2026-12-24

Verdict: APPROVE

The six-file proposal was reviewed against the confirmed product semantics and the v0.4.0 rebuild constraints. The parent is 6b0b2ddba; the submission changes only 04-decision-register.md, 32-v040-experience.md, implementation.md, ownership.json, parallel.md, and shared.json. Design 31 and the working expansion document are not changed or relied upon.

Verified: T15 #16 and design 32 carry the v8 library/template policy, runtime-adjustable default, per-entry revision staleness, explicit update mount, remove-in-use refusal, duplicate-name rule, v3–v7 parse/hash-only behavior, leader/owner authorization without permissionMutationEnvelope, no tool permission grant, no skill bodies persisted, and public host isolation/refusal behavior. The implementation plan defines v8 closed fields and hashes, path and SKILL.md safety, fixed error codes, single aggregate revision and audit events, transaction-external hash checks, lifecycle and initial-mount failure semantics, fixed leader tools and manage-skills action, owner UI, host peer/externalization requirements, live/cold human catalog checks, and alpha.9 independent acceptance. Schedule structure validation passes with R7.8 included.

Resolved during review: plan-transition file-set mismatch, stale-by-hash-only behavior, v8 version gate and empty legacy state, exact v8 schema/hash/path contract, authorization matrix and UI entry, host profile isolation checks, aggregate revision and audit atomicity, design landing (32 instead of 31), and no author-supplied library hash field.

Remaining scope: S0 live/cold `skills/list`, installed-package scope identity, global profile negative controls, and real host integration are implementation prerequisites and must be verified in the implementation branch; they are not claimed as complete by this plan review.
