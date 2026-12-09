# tests/doc-consistency — ownership and controls (EB1)

**Owner: Engineering Baseline line (E0–E1).** Created 2026-10-23, isolated branch
`task/eb-e0-e1-doc-baseline-20261029`, base `929fc4af2`. Nothing here is collected
by `vitest.config.ts` or by `scripts/run-tests.mjs`, so the nine-root Census and
the Alpha.5 red sets are untouched by this directory.

## What runs this code

| target | command | what it proves |
| --- | --- | --- |
| positive + negative controls | `pnpm docs:controls` | every rule below can FAIL for the right reason, and the clean baseline PASSES |
| fast probe | `pnpm docs:probe -- --base <verified-ref>` | changed-document consistency (T0) |
| complete check | `pnpm docs:sync -- --check` | whole current-document set, including derived-view freshness |

Controls are run by a plain-Node runner (`scripts/doc-consistency-controls.mjs`),
not by the suites, because this worktree has no `node_modules` by design (capacity
rule for this line). They are also read-only against the repository: each scenario
gets its own throwaway fixture Git repository under the gitignored
`.worktrees/eb1-controls-scratch/` path of this worktree. Nothing is written into
`docs/`, `.agents/` or `dev/` by a control.

### docs:probe explicit authority candidate (T0, controlled migration preparation)

`node scripts/docs-probe.mjs --root <dir> --worktree-only [--json]
--authority-candidate <snapshot.json> --authority-expected-digest sha256:<64hex>`
builds the derived view from the named versioned snapshot instead of the legacy graph
block. Both flags are required together and are the only source selection there is:
there is no live pointer and no "latest snapshot" scan, and a missing, empty, corrupt,
wrong-digest or half-given candidate is refused with named `CANDIDATE_*` /
`DUAL_READ_*` blocking findings — the probe never falls back to the legacy reader in
that mode. The successful view records a structured `authority_source_binding` (path,
`snapshot_version`, `content_digest`) and the same `scripts/authority-dual-read.mjs`
comparison runs over the six `current_contract` fields; divergences are blocking
(`DUAL_READ_SNAPSHOT_VS_LEGACY_VALUE`) and are only reported, never auto-resolved.
Without both flags the probe behaves exactly as before (legacy reader, unchanged
output, byte-checked against the fixed parent). The derived mirror `current-state.json`
is never consulted as an authority source, and the candidate view is T0 diagnostic
output only: it proves nothing about product acceptance and switches nothing.

### Capacity bound and unreadable-diff refusal (round 127, 2026-11-27)

`docs:probe` reads its change scope from `git diff --name-only` (and
`git ls-files --others`). On the A1 cut that diff is **1,225,506 bytes / 11,284
changed files**, above Node's 1 MiB `execFileSync` default, so the read failed
with `spawnSync git ENOBUFS`. The helper caught that failure and returned `null`,
which `changeScope` folded into an **empty** scope — the mandatory `ci-fast` probe
graded nothing while printing a pass. The buffer is now explicitly 64 MiB (a
capacity bound, not a selection rule: the whole path set is read), and a
resolvable merge-base whose committed diff cannot be read now returns
`REFUSED DIFF_UNREADABLE:<base>` instead of an empty change set. Regression
control: `scripts/eb3-ci-negative-controls.mjs` C20 builds a synthetic diff larger
than the old default and asserts the measured path count, so a reintroduced
default buffer fails by count rather than by luck.

## Rule × scenario matrix

| rule (code) | positive case | negative case (must fail) |
| --- | --- | --- |
| note status == directory (`NOTE_note-status-dir-mismatch`) | clean fixture | note in `implemented/` declaring `status: proposed` |
| note id uniqueness (`NOTE_note-id-duplicate`) | clean fixture | second note reusing `EB-ADR-0001` |
| implemented needs existing evidence (`NOTE_note-verified-by-missing`) | note citing an existing artifact | same note with the artifact deleted — proves liveness, not caching |
| proposal carries no delivery claim (`NOTE_note-false-delivery-claim`) | proposed note describing future behaviour, no evidence | proposed note carrying `verified_by:` |
| stable-id uniqueness (`ID_DUPLICATE`) | clean fixture | repeated `INV-EB-0001` in `ids.yaml` |
| contract anchor exists (`CONTRACT_ANCHOR_MISSING`) | clean fixture | `source_anchor` pointing at a removed file |
| no verification without artifact (`FAKE_VERIFICATION`) | all entries `not_verified` | entry flipped to `verified_local` with empty `verification_artifacts` |
| named artifact must exist (`ARTIFACT_MISSING`) | — | entry citing a path that is not in the tree |
| derived view freshness (`STALE_GENERATED_VIEW`) | `--write` then `--check` | registry changed, view not regenerated |
| write authority | `--write` regenerates only the view | `--write` leaves normative files byte-identical; `isWriteAllowed()` refuses contract paths |
| terminology (`TERMINOLOGY_DEPRECATED`) | clean fixture | deprecated token in a current-state doc |
| links (`LINK_DANGLING`) | clean fixture | relative link to a missing file |
| cited design/evidence paths (`CITED_PATH_MISSING`) | source under a scanned root citing a `docs/**.md` that exists (`POS-16`) | source under a scanned root citing a design document that is not in the tree — blocking on BOTH `docs:sync --check` and `docs:probe` (`NEG-80`) |
| design-set banner vs register (`BANNER_*`) | every chapter's banner names the `T<n> #<m>` rows it carries, the declared `的 N 条当前裁决` equals the id count, and `不承载` carries a reason (`POS-17`) | `BANNER_MISSING` (no line matches either allowed form), `BANNER_FORM` (a second `> 本篇…` carrier line, so two declarations compete and one of them is stale), `BANNER_COUNT_MISMATCH` (declared count disagrees with the ids on the line), `BANNER_UNKNOWN_ROW` (a `T<n> #<m>` the register does not define), `BANNER_REASON_MISSING` (`不承载` without a parenthesised reason), `BANNER_SELF_CARRIER` (`04`, the register itself, claiming to carry its own rows); a register row no chapter claims is advisory `BANNER_UNCOVERED`, never blocking (`NEG-81`) |
| claims need evidence (`CLAIM_WITHOUT_EVIDENCE`) | claim citing an existing artifact | same claim with the citation removed |
| proposal exemption (AC-EB-0001 positive) | Idea + Proposed describing future behaviour → no findings | — |
| base resolution | `--base <sha>` sees committed, staged and untracked changes | unresolvable `--base` → `REFUSED`, exit 2 (never "no changes") |
| CLI discipline | `--check` | `--base` missing → `REFUSED`; `docs:sync` with neither `--check` nor `--write` → `REFUSED` |
| plan citation exists (EB1-D) | a plan block citing real paths | `PLAN_CITATION_MISSING` when a cited path is absent |
| plan phase identity (EB1-D) | block matches the `current_contract` mirror | `PLAN_CITATION_CONFLICT` when `phase_id` disagrees |
| plan without a block (EB1-D positive) | prose-only plan → `plans=1(0 declaring) findings=0` | absence is never a finding: plans belong to the phase owner |
| write boundary (P1) | each generated file is inside a named area **and** named by full path | `SYMLINK_TARGET` / `SYMLINK_ANCESTOR`: a planted link never redirects generated bytes elsewhere, and the refused run leaves nothing behind (NEG-57, NEG-58) |
| one inode, two names | a target with `nlink != 1` is refused | `HARDLINK_TARGET` (NEG-60): passing every path check is not the same as writing where you meant |
| area is not authority | a normative file inside a named area | `NOT_GENERATED_FILE` (NEG-59): `ids.yaml` and `README.md` sit in the catalog area and are not writable |
| create, then no-op | `--write` on an absent derivative, then again | bytes equal the renderer exactly, and the second run says so instead of rewriting (POS-14) |
| runner ownership (P1) | one `mkdtemp` root per invocation, deleted only if this process created it | no fixed shared scratch root, so a parallel or `--keep` run cannot be swept away |
| probe honesty (P2) | registry + derived view present | `STATE_BRIDGE_UNAVAILABLE` / `STALE_GENERATED_VIEW`: missing inputs are never reported as green |
| registry grammar (P2) | list-shaped `refs`/`owners`/artifacts, unique keys, closed field set | `registry-duplicate-key` (repeated key in a mapping, repeated top-level scalar, or a second `entries:`), `REGISTRY_REF_SCALAR`, `REGISTRY_OWNER_TYPE`, `REGISTRY_REF_UNRESOLVED`, `REGISTRY_UNKNOWN_FIELD` |
| evidence location (P2) | `.log`/`.txt`/`.md` under `dev/agent-workflow/evidence/` | `ARTIFACT_LOCATION_UNCONTROLLED`, `ARTIFACT_TYPE_UNSUPPORTED` |
| self-imposed doc freshness (EB1-E) | a rule in `dev/engineering/doc-ownership.yaml` marked `enforce: true` is satisfied because the owner document changed in the same branch | `DOC_OWNER_UPDATE_MISSING` (blocking, but only for the rules this line marks enforce), `DOC_OWNER_NO_DOCS`; every other rule stays advisory |
| schema/validator agreement (EB1-C) | `registry.schema.json` matches the enforced field set, enums, patterns, `type`, `minItems` and `additionalProperties:false` -- for each keyword only where a rule actually refuses | `SCHEMA_MISSING`, `SCHEMA_REQUIRED_MISMATCH`, `SCHEMA_FIELD_MISSING`/`_EXTRA`, `SCHEMA_ENUM_MISMATCH`, `SCHEMA_PATTERN_MISMATCH`, `SCHEMA_KEYWORD_MISSING` (a dropped `enum`/`pattern`/element type is not agreement), `SCHEMA_TYPE_MISSING`/`_MISMATCH`, `SCHEMA_MINITEMS_MISSING`/`_MISMATCH`, `SCHEMA_CONSTRAINT_MISMATCH` |
| all entry points agree | one input, four commands | a stale derivative is `FAIL`+exit 1 in `docs:sync --check`, `gen-current-state --check` and `docs:probe`, and only `docs:sync --write` is allowed to repair it (NEG-68); an ungenerated one is `WARN`+exit 0 in all of them (NEG-56) |
| a flag is honoured | `--root` on every entry point | the generator used to accept `--root` and ignore it, checking whichever tree the script lived in (NEG-68 could only find this once it passed one) |
| nested object inside a compared shape | the reader claims a subset; mining a nested object for members invents fields, and a `}` that ends the body early deletes the fields after it — which then agrees with a runtime array missing the same names | refusal at the property, both layouts, surrounding fields preserved, no comparison claimed for a refused shape (NEG-71) |
| an unenforced `minItems: 0` | refusing a keyword that states what the validator already allows manufactures a violation and trains people to ignore the gate | `refs: {minItems: 0}` clean, `refs: {minItems: 1}` refused as `SCHEMA_MINITEMS_UNEXPECTED` (NEG-72) |
| coverage accounting | an array that took part as a v1 subset must not also be listed unpaired, and a run that compared nothing must not print zero findings as success | `subset_checks=1` with that array absent from `unpaired`; POS-15 pins `pairs_compared=1` and empty `not_checked` (NEG-73) |
| who enforces the shape check | a script nobody runs has stopped being a rule; a gate over a tree without the package must say so instead of staying quiet | planted drift blocks `docs:sync --check` **and** `docs:probe`; a root without `packages/` prints `contracts=not applicable` (NEG-74, NEG-75) |
| contracts shape vs runtime field set | the TS `interface` and the hand-maintained `X_FIELDS` array are the two authoritative copies of one frozen shape; nothing in the repo compared them to each other | `CONTRACT_FIELD_NOT_IN_RUNTIME`, `CONTRACT_FIELD_NOT_IN_TYPE`, `CONTRACT_V1_FIELD_NOT_DECLARED` (additive v1 set must stay a subset), `CONTRACT_OPTIONAL_MISPLACED`; a construct outside the parsed subset is `NOT_CHECKED`, never a silent pass (POS-15, NEG-69, NEG-70) |
| schema drift in the strict direction | `entry.refs` given `minItems: 1` | `SCHEMA_MINITEMS_UNEXPECTED`: the required-field rule names `refs` as the one list allowed to be empty, so a tighter document is still a wrong document |
| delivery-claim binding (EB1-C) | local work stays `verified_local` | `CLAIM_UNBOUND` (no/wrong commit), `CLAIM_TIER_MISMATCH` (C1 asserted as host), `MERGED_CLAIM_UNCORROBORATED`, `RELEASE_CLAIM_UNCORROBORATED` |
| ratification needs a decision (EB1-D) | `proposed-not-ratified` ids | `ID_RATIFIED_WITHOUT_DECISION`; `ID_RATIFIED_BY_UNKNOWN_NOTE` |

## Six things this harness has already caught in its own tooling
1. **A patch that hit two identical anchors.** Wiring `checkRatification` into
   `docs-sync.mjs` by string replacement matched both `const built = buildStateView(root)`
   sites — inside `check()` and inside the `--write` CLI branch — so `--write` threw
   `ReferenceError: findings is not defined`. 26 controls reported FAIL, not PASS, because
   a crashing scenario is a failed control. Fixed by removing the stray line.
2. **A green that was really a crash.** Earlier, on 2026-10-23, a helper deleted by
   dead-code cleanup made a control exit 1 for the wrong reason; it nearly got logged as a
   passing negative control. `expectRun` therefore rejects any output containing crash text
   even when the exit code matches.
3. **A safety check that ran after the early exit.** `docs:sync --write` compared the
   rendered view with the file on disk *before* validating the location, so a target
   replaced by a symlink answered "already fresh" and exited 0 with the boundary never
   consulted. NEG-27 caught it; `checkGeneratedTarget()` now runs first, and the
   nothing-to-do case prints an explicit no-op instead of wording that implied a verified
   write.
4. **A wildcard rule that matched nothing.** The glob translator escaped dots *after*
   expanding `**` into `.*`, producing `\.*` — no path matched, so every wildcard owner rule
   was dead while the exact-path control kept passing. POS-9 / NEG-40 test matching across
   directories and the refusal to cross a separator.
5. **A schema describing rules nobody enforced.** `registry.schema.json` claimed
   `additionalProperties: false` while the validator accepted any field, listed `refs` as
   required when it never checks it, and had no entry for the claim fields the validator
   reads. A second top-level `entries:` also restarted the list silently, because that key's
   branch continued before the duplicate check could see it. The field set is now closed
   (`REGISTRY_UNKNOWN_FIELD`), a duplicate names the exact key, and `checkSchemaAgreement()`
   now compares the two on every run — the keywords the schema uses (required, enum,
   pattern, additionalProperties) are read straight from the validator's own constants, so
   drift is a finding (`SCHEMA_ENUM_MISMATCH` and siblings) rather than a review catch.
   The commit-field rule is one constant, not two: `COMMIT_REX` is what the claim checks
   execute (40 hex, because the value has to name a commit object — an abbreviated hex
   cannot) and `COMMIT_RE` is that same rule read as a source string for the comparison, so
   the documented pattern cannot quietly be looser than the enforced one. The first thing
   the comparison caught was in the alignment commit itself: the documented
   `verified_tier` values were the `verification_status` vocabulary, while the validator
   accepts `C1|C2|C3`.
6. **An assertion weak enough to survive a WARN.** `rc == 1` plus "output contains
   CLAIM_UNBOUND" is satisfied when that code appears only as a non-blocking WARN and the
   exit code came from something else. `expectBlocking` reads the printed classification
   instead and reports the whole blocking set in the reason line.


A scenario passes only when the expected finding code **and** the expected exit
code are both observed; an unexpected crash is reported as a FAILED control, never
as a pass (learned the hard way on 2026-10-23, when a `ReferenceError` exit 1 was
almost logged as a successful negative control).

## Which refusals this line imposes on itself

`dev/engineering/doc-ownership.yaml` may mark a rule `enforce: true`. For those rules
only, changing the source without changing its declared owner document is a blocking
`DOC_OWNER_UPDATE_MISSING`. Five rules carry the flag, and every one of them names a
document this line owns (`tests/doc-consistency/README.md`, `dev/engineering/README.md`,
`.agents/notes/README.md`, `docs/terminology.md`) — including `scripts/generated-write.mjs`,
which previously fell through to the catch-all `scripts/**` rule whose owner is
`docs/STATUS.md`, a document this line is not allowed to edit. A rule pointing at a file
you may not touch is not an owner; that gap was visible only once the flag existed.

The flag is deliberately absent from `packages/**` and the catch-all rule. Making other
people's changes carry this line's documentation preference would be a gate on them, and
this branch has no authority to place one. `docs:probe` reports the rest as
`DOC_IMPACT_OWNED` / `DOC_IMPACT_UNOWNED` coverage, unchanged.

## Deliberately NOT covered here (declared, not hidden)

- No C1/C2/C3 and no runtime behaviour: these are static document checks.
- Claims inside Markdown table cells are not scanned (policy tables produce false
  positives); a table containing a delivery claim is missed.
- Historical text (round log, `evidence/**`, finished plans, frozen contract
  records) is preserved and never retro-flagged.
- Semantic equivalence of prose stays with the Contract Owner.
