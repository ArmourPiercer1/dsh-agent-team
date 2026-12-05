# Blueprint document versions — the ONE current answer

**Status:** living reference, single source of truth for "which `schemaVersion` does a
blueprint document use?". Round 131, 2026-12-03. Every other document links here
instead of restating a version table; if you find a second table somewhere, it is a
defect — fix it by pointing at this file.

## The one answer

**Recommended version for new documents: `5`.** Accepted legacy versions are `3` and
`4`; `1` and `2` are defined but retired.

| question | answer |
| --- | --- |
| **Recommended `schemaVersion` for a NEW document** | **`5`** |
| Accepted **legacy** documents | **`3`** and **`4`** — still parsed and run, no longer recommended for new work |
| Defined but **retired** | `1`, `2` — discoverable by identity, refused as `BLUEPRINT_MIGRATION_REQUIRED` (the operator owns the migration) |
| May a document be "v4 and v5"? | **No.** One document declares exactly one `schemaVersion`. There is no coexistence and no in-place upgrade: author a **new revision** instead. |

`5` is recommended for two independent reasons, both measured: it is the **superset
grammar** (everything a v3 or v4 document can say, a v5 document can also say), and it
is the **only** document version that can carry an authored Alpha.6 `reviewRouting`
policy, which the runtime gate requires before review routing can be enabled
(`packages/runtime/src/plugin/vnext/centre-config.ts:68`,
`…:91-105`). A v5 document that omits the optional family is still a valid v5
document — it just keeps Alpha.6 review routing off, exactly like v4.

**The version law, one sentence:** *one document declares exactly one `schemaVersion`;
the grammars are nested supersets — v5 ⊃ v4 ⊃ v3 — not parallel dialects, so a version
is never "coexisting" with another and a document is never upgraded in place: a new
`revision` is authored instead.*

## The table

| version | what it adds over the previous one | who accepts it | runtime consequences | example file |
| --- | --- | --- | --- | --- |
| **5** *(recommended)* | The **v4 face** (`toolBindings`, `memberIoCeilings` — inherited, still optional) **plus** the optional `reviewRouting` family (Alpha.6). Closed fields: `enabled` (literal `true`), `officerTemplateId` (must name a MemberTemplate, never the Leader), `ordinaryToolApprovals {default: officer, leaderExceptions[]}`, `whenOfficerUnavailable: hold\|leader`. Defined by `BLUEPRINT_V5_SCHEMA_VERSION` / `BLUEPRINT_V5_REVIEW_ROUTING_FIELDS` in `packages/domain/blueprint/src/blueprint-v5.ts:41,53`. | The production entry `parseBlueprint()` (`packages/domain/blueprint/src/validate.ts:1691`; v5 dispatch at `:1356`), i.e. the parser behind `scripts/blueprint-validate.mjs` and the host's blueprint authority. Run set `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3, 4, 5]` (`packages/domain/blueprint/src/schema.ts:95`). | Everything v4 does (governed realms compile `memberIoCeilings`; each `toolBindings[]` entry's `authorization` + `execution.executionBoundary` is what makes the tool-level execution authorization exist at all — absent, a process-class call is refused `ADMISSION_EXECUTION_UNAUTHORIZED`, issue #830) **plus**: with a row that opts in via `alpha6ReviewRouting: true` **and** a durable centre (`centreStatePath`) **and** an absolute `alpha6WakeIntentPath` **and** an enabled authored `reviewRouting`, the coherence rule returns "enabled" (`alpha6EnablementRefusal` → `undefined`). Without the family the row is refused `ADMISSION_ALPHA6_ROUTING_REQUIRED`. | `docs/trial/trial-team.v5.yaml` (shipped trial, `reviewRouting` enabled, Officer = `officer`); the authoring skill's embedded example. |
| **4** *(legacy)* | The frozen v3 face **plus** the two optional v4 families: `toolBindings` (per-tool authority + execution facts) and `memberIoCeilings` (per-Member read/write/network ceiling, closed `templateId` reference). Constants at `packages/domain/blueprint/src/blueprint-v4.ts:60,87`; dispatch at `validate.ts:1344`. | Same production entry / run set. | A governed realm compiles each Member's ceiling from `memberIoCeilings`; a v3 document in a governed row is refused `REALM_DECLARATION_INVALID`. **Alpha.6 review routing cannot be enabled**: the v5 parser is the only one `alpha6RoutingAuthored` consults, so an opted-in row is refused `ADMISSION_ALPHA6_ROUTING_REQUIRED` ("needs a v5 Blueprint whose authored `reviewRouting` block is enabled"). `toolBindings` is NOT a mere document face: an entry's `authorization` + `execution.executionBoundary` are compiled into the tool-level execution authorization an admission needs (issue #830), so a v4 document can authorize process execution too — it just cannot carry `reviewRouting`. | **None shipped** after round 131 (the trial blueprint was migrated to v5). To author one, start from the v5 example, delete the `reviewRouting` block and stamp `schemaVersion: 4`. |
| **3** *(legacy)* | The Alpha.4 authority form: the base face **requires** `permissionMutationEnvelope` **and** `teamHardEnvelope` (`packages/domain/blueprint/src/validate.ts:1481-1491`). No v4/v5 families. | Same production entry / run set. | It parses, freezes, hashes and runs. It **cannot** declare a `memberIoCeilings` ceiling (governed rows refuse it typed) and **cannot** carry `reviewRouting` (Alpha.6 refuses). The shipped bootstrap anchor `my-team-bp-1` (`cordis.patch.yml:106`) is a v3 document on purpose and remains accepted. | Inline `blueprintSource` anchor in `cordis.patch.yml:106` (`my-team-bp-1`). |
| `1`, `2` *(retired)* | Historic Alpha.1/2 and Alpha.3 requirement forms. | **Nobody** — `RETIRED` is derived as `DEFINED − SUPPORTED` (`schema.ts:121,148-150` → `[1, 2]`). | Refused `BLUEPRINT_MIGRATION_REQUIRED` (defined but retired) vs `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` (never defined). Author a new revision as v5. | — |

## Why v4's families are not "the v4 lanes"

`toolBindings` and `memberIoCeilings` were **introduced** at v4 and are **inherited by
v5**: a v5 document carries the identical closed family grammars (the v5 parser
delegates its core to the frozen v4 bridge with `reviewRouting` stripped and the
version restamped, `blueprint-v5.ts:278-300`). Reading them as "v4-only" is the same
coexistence defect in a different sentence. Say "the v4-introduced I/O families,
inherited by v5".

## Measured provenance (what this document rests on)

- parse acceptance per document: `packages/domain/blueprint/src/schema.ts:95`;
  `packages/domain/blueprint/src/validate.ts:1316-1357`.
- v4 families: `packages/domain/blueprint/src/blueprint-v4.ts:60,87,93-97`.
- v5 family + closed fields: `packages/domain/blueprint/src/blueprint-v5.ts:41,47,53`.
- Alpha.6 consumption: `packages/runtime/src/plugin/vnext/centre-config.ts:64-70`
  (`alpha6RoutingAuthored` requires `schemaVersion === 5` **and**
  `reviewRouting.enabled === true`) and `:91-118` (`alpha6EnablementRefusal`, including
  the `ADMISSION_ALPHA6_ROUTING_REQUIRED` refusal); the boot call site is
  `packages/runtime/src/plugin/vnext/root.ts:2508-2522`.
- The regression control that keeps the shipped trial blueprint on the recommended
  version with enabled routing:
  `packages/testkit/test/round130-skill-contract.test.ts` ("the shipped trial blueprint
  is on the recommended version and exercises Alpha.6 routing").

## Authoring a legacy document (deltas only)

Only do this when a consumer still pins an old version. Start from the v5 example and:

- **v4:** stamp `schemaVersion: 4`; delete the `reviewRouting` block. Everything else
  (including `memberIoCeilings`, `toolBindings`, both authority envelopes) is unchanged.
- **v3:** stamp `schemaVersion: 3`; delete `reviewRouting`, `toolBindings` and
  `memberIoCeilings`; keep `permissionMutationEnvelope: {rules: []}` and
  `teamHardEnvelope: {rules: []}` — both are **required** at v3.

A legacy document is a **new revision** of the blueprint, never an edit to a bound one:
the bound snapshot keeps serving. See
[`blueprint-authoring.md`](blueprint-authoring.md) for the full authoring surface and
[`TRIAL-GUIDE.md`](TRIAL-GUIDE.md) for the shipped trial.
