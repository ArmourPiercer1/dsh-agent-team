# Conventions — temporary markers and durable vocabulary

Status: living doctrine. Derives from [terminology.md](terminology.md) (machine-read
prohibition column), [ROUTER_RULES.md](ROUTER_RULES.md) §0 (current plan wins, git and
blocker discipline) and [AGENTS.md](../AGENTS.md) (document authority order, red lines).
The measured census behind it is `.artifacts/cleanup/inventory-raw.md` (gitignored audit,
not a committed authority).

## 1. The rule

**Temporary markers are allowed in dated comments and frozen evidence. They are never
allowed in identifiers, paths, test names, user-visible strings, or durable ids.**

- Allowed: `2026-12-08: PD-30 closed by #871` in a comment; a `>`-quoted snapshot; a
  file under `dev/agent-workflow/evidence/` or `docs/plans/finished/`.
- Not allowed: `a5sfRealmProvider`, `packages/runtime/src/plugin/vnext/`, `ute-g1-fs`,
  `p4t6-bookings`, `"round": 191`, `v0.3.0-trial.N` in a branch or preset id.
- A dated comment records *why* a shape is odd. Deleting it destroys the only record;
  normalise its wording, never its fact.

Enforcement is a committed census, not a tolerance: `scripts/check-temporary-markers.mjs`
compares the observed `(marker, file, kind)` counts to
`dev/engineering/vocabulary-baseline.json`. Growth is `MARKER_NEW`; a vanished occurrence
is `MARKER_STALE_BASELINE` (shrink by editing the baseline in the same commit). There is
no percentage threshold. `--write-baseline` refuses to grow: admitting a new count needs
`--allow-growth="<reason>"`, which writes the reason and an ISO date into the baseline's
`growth_waivers` and prints both in the verdict. Controls: `pnpm check:markers:controls`.

## 2. What each family meant, and whether it is dead

| Marker family | What it was | State |
| --- | --- | --- |
| `vNext` / `vnext` | pre-release label for what shipped as **Team mode**; also the `plugin/vnext/` source dir | **dead** as a product name; directory/export rename is a pending owner ruling |
| `a5sf` / `A5SF` | "Alpha.5 sandbox-first": world/profile names, preset ids, `A5SF_*` constants | **dead** as a phase label; existing world names are frozen evidence, product ids are pending owner ruling |
| `p4t6` / `P4-T6` | Alpha.4 task id; the `p4t6-bookings/` census ledger | **dead** as a label; the ledger path is load-bearing and pending owner ruling |
| `ute` / `UTE` | retired "unit-test exemption" programme; `UTE_*` refusal codes, `uteProtected` field | **dead** as a programme; shipped codes are stable ids (do not rename) |
| `PD-NN` / `pdNN` | Product-Debt register id | **live id**, not a temporary marker: fine in a dated comment or register, never in a path, key or symbol |
| `RNNN` / `rNNN` | session round number | **historical**: dated notes only |
| `round nnn` | long-form round number; also ordinary English ("round 1 of review") | **historical**: identifiers such as `round72relive` are residue |
| `trial.n` | `v0.3.0-trial.N` release tag | **historical**: tags, changelog and `package.json` `version` only |

## 3. Canonical vocabulary

`status` is one of `canonical` (write this), `historical` (read-only record; never new
usage) or `pending-owner-ruling` (do not rename in a cleanup batch).

| Concept / term | Meaning | status |
| --- | --- | --- |
| Team mode / Team-mode | the shipped product; drop `vNext` | canonical |
| TeamBlueprint → TeamSession + TeamDomain → MemberInstance | the object model ([glossary.md](glossary.md); current ruling = the object-model chapters of `docs/design/`, historical baseline = the 20260829 Architecture doc, which is no longer the semantic authority since 2026-12-09) | canonical |
| blueprint, preset, member template | authoring surface; new preset ids use `team-*` | canonical |
| `TEAM_*` | new constants and env keys | canonical |
| `PD-NN` | debt-register citation id (comments/register only) | canonical |
| `vNext` prose, `a5sf` phase prose, `p4t6`/`P4-T6` task prose | dated archaeology only | historical |
| `UTE_*`, `ALPHA2_*`, `uteProtected` | shipped refusal codes / contract field | historical (stable id — do not rename) |
| `round nnn`, `RNNN`, `trial.n`, `rc.N` | round/version archaeology; `rc.N` is also the upstream host version | historical |
| `vnext/` source dir, `vnext-field-mapping/`, `vnext-admission.test.mjs` | path/identifier debt blocked on a dist rebuild | pending-owner-ruling |
| `a5sf-governed-member`, `a5sfGovernedRealm`, `A5SF_*` | preset id and keys written into user blueprints | pending-owner-ruling |
| `p4t6-bookings/`, `tests/world-factory/a5sf-*`, `tests/homes/<world>` | census-booked paths / world ids cited by evidence | pending-owner-ruling |
| `vnext/a1-cut`, `a5sf-*` worktree names, `legacy-agent-team-pre-vnext` | branch, worktree and published-tag names | pending-owner-ruling |

`MemberInstance.id` is the field name; `memberId` is a rejected legacy word enforced by
[terminology.md](terminology.md) — that table is machine-read, so edit it and
`loadDeprecatedTerms()` together.

## 4. Escalation: irreversible renames are owner decisions

A cleanup batch does **not** perform any of the following, even when every occurrence is
known. Open a ruling and record it; until then the name is frozen:

- branch names, worktree paths, PR bases, or anything that requires delete+recreate;
- preset ids and blueprint field keys (`a5sf-governed-member`, `a5sfGovernedRealm`) —
  `contentHash` and durable `{blueprintId, revision, contentHash}` refs bind to them;
- published tags (`v0.3.0-trial.N`, `legacy-agent-team-pre-vnext`) and package `exports`;
- `packages/**/dist/**` (generated: rebuild, never hand-edit), `tests/homes/<world>`
  ids cited by evidence, and `phase-identity` / `phase-baseline-ref` values (only
  `scripts/switch-authority.mjs` writes those).

If a needed change falls outside these deliverables, **stop and report**; do not widen the
batch. R1–R3 and the [AGENTS.md](../AGENTS.md) red lines are unchanged.

## 5. Review checklist for a future change

1. Does the diff add a marker to a path, symbol, JSON key, test name, package field,
   preset id or user-visible string? If yes, reject and re-name without a marker.
2. Is a marker needed in prose? Put an ISO date on the line instead of an undated label.
3. Is the file frozen evidence (`isHistorical`, `docs/plans/finished|memo` filenames,
   `packages/**/dist/**`)? Leave it byte-identical.
4. Did the change remove occurrences? Regenerate the baseline with
   `node scripts/check-temporary-markers.mjs --write-baseline` in the **same commit** and
   review the shrink. That command **refuses** any increase (`BASELINE_GROWTH`); a new
   occurrence is a design defect, so a genuine exception must say why out loud with
   `--allow-growth="<reason>"` and lands in the baseline's `growth_waivers`.
5. Is the edit an irreversible rename from §4? Stop; escalate to the owner.
6. Run `pnpm check:markers` (expects `verdict=pass`), `pnpm check:markers:controls`
   (expects `failed=0`), and the docs loop `pnpm docs:probe`.
