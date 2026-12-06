# Addendum to `WORLD-AGENT-BRIEF.md` — round 183 fleet on `v0.3.0-trial.42`

Read `WORLD-AGENT-BRIEF.md` first. It is still the brief, with **two exceptions**: the tag is
`v0.3.0-trial.42`, and the corrections below. **Where this addendum differs from the main brief, this
addendum wins** — the main brief was written before the round-183 world results and carries three
expectations that turned out wrong, plus one that was right but was not being enforced.

Why a second fleet: the round-182 fleet (six worlds on `.41`) reported 10 of 13 probes PASS 6/6 and
**F / F2 FAIL 6/6** for one reason — the right code and sentence arrived but `error.details.cause.details`
was **empty** (the plugin spells the bag `detail`, singular; both wire mappers read `details`). `.42` fixes
that in both dispatchers and adds two guards. **This fleet's job is to prove the bag now arrives on real
bytes, and that nothing else moved.**

---

## C0 — the one new hard law for every failing call

For every failing call in C, D, E, F, F2, H1, H3, I, I2: after recording code + message, **dump
`error.details.cause.details` verbatim** (or the empty/absent fact) into your evidence and into the K table.
A **missing `cause.details` bag on a plugin refusal is a FAIL**, not a footnote: that was the whole `.41`
defect. Quote the JSON object as bytes.

---

## B — member set (correction)

The main brief says "members = Leader + Worker + Officer for deny-officer". **Wrong; that is not this
product's create behaviour.** Six `.41` worlds on both hosts consistently saw **Leader + the review
Officer the blueprint declares** (Worker is admitted at delegation time, not at create), and Leader only
for `r169-legacy-plain`. Same as `.40` — not a regression, and not your concern here.
**PASS** = SUCCESS ×2, no `PREPARED`, members as *you* observe them, and your report states the set
plainly (Leader+Officer / Leader) with the templates' ids.

## C — unknown `blueprintId` via `team.create` (expectation now enforceable)

Everything in the main brief stands. With `.42`, `details.cause.details.reason === "blueprint-not-found"`
**must now be present** (on `.41` it was absent for every plugin error). Absent = FAIL, quote the empty bag.

## E — unknown revision (correction of the "absent is fine" wording)

`.42` surfaces the not-found bag, so:
- `details.cause.details.blueprintId` **must be present** (`"r169-deny-officer"`);
- `details.cause.details.revision` is **expected absent** (the bag is `{blueprintId, reason}`) — say
  "captured, expected absent"; a present `revision` is an `expectationsWrong` entry, not a FAIL.

## F — broken saved source (the `.42` core; also dump the bag)

Identical setup and calls to the main brief's F (fresh identity `r182-broken.yaml`; header lines
`schemaVersion` / `blueprintId` / `revision` intact; validator must refuse it).
**Expected on both calls**, and each missing key is now a **FAIL**:
- `code === "TEAM_BLUEPRINT_SOURCE_INVALID"`, message ends with `(source: r182-broken.yaml)`;
- `details.reason === "domain-error"`, `details.cause.code` = same code;
- `details.cause.details` **present** and carrying:
  - `domainCode === "MALFORMED_DTO"` (the original domain code, preserved)
  - `sourceName === "r182-broken.yaml"`
  - a `path` beginning `$.` (where the parser stopped)
Quote all three keys. Note which one(s) are missing if any.

## F2 — frozen registry row whose stored text does not parse (same, plus the bag)

As the main brief (last), with the same enforcement: `details.cause.details.domainCode === "MALFORMED_DTO"`
and `sourceName === "blueprint_registry:<id>@<rev>"` **must be present**. Message alone is not enough.

## H1 — unreadable bytes (one addition)

Code expectations unchanged (`TEAM_BLUEPRINT_FILE_UNREADABLE`, never `SOURCE_INVALID`). Additionally record
whether `details.cause.details.sourceFile` is present, and its value (a FILE NAME — that is the disclosed
class). With `.42` it should be present; absent is worth an `expectationsWrong` row, not a FAIL.

## I — the version gate, corrected and split in two

The main brief's I asked one probe to prove two different things and got one of them wrong. Split it.

### I-a — `blueprintDir` file with a never-defined `schemaVersion` (record-only; the main brief was wrong)

Same setup as the main brief (`r182-v99.yaml`, `schemaVersion: 99`).
**Actual, source-supported behaviour** (six `.41` worlds, both hosts): `catalog.get` answers
**`TEAM_BLUEPRINT_NOT_FOUND`**, and the file is **absent from `catalog.list`**, because the identity scan
rejects a file whose declared version this build does not define — it never becomes an identity (plan §7.4).
So the version refusal is **unreachable through a saved file**. **This is not a FAIL** against `.42`: record
the bytes, mark it `expectation refined`, and write one sentence saying the file entry point cannot express
"version unknown". `internal-error` here **would** be a FAIL.

### I-b — the arm that DOES reach the version gate: a **frozen registry row**

Do this after L (it needs a team you created) and **before** F2, in its own boot cycle.

```bash
# 1) stop the host. 2) flip ONE frozen row's declared version to a RETIRED one (2), header otherwise intact:
node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source; row.source = row.source.replace(/^schemaVersion:\s*\d+$/m, "schemaVersion: 2");
d.tables.blueprint_registry[key]=JSON.stringify(row); fs.writeFileSync(p, JSON.stringify(d));
console.log("VERSION-FLIPPED", key, before!==row.source);' "$W/storages/team_domain.json" '<id>@<rev>'
# 3) boot again, then:
tm catalog.get '{"blueprintId":"<id>","blueprintRevision":<rev>}' 1 "$E/I2-get-frozen-v2.json"
tm catalog.list '{}' 1 "$E/I2-list.json"
```
Use a row **you** created in this round (from B or L) so the damage is attributable and the header stays
readable. **Expected**: top-level `code === "BLUEPRINT_MIGRATION_REQUIRED"`, `details.reason === "domain-error"`,
`details.cause.details` carrying `blueprintId`, `schemaVersion: 2`, `migrationState: "migration-required"`;
`catalog.list` shows that identity `migrationState: "migration-required"` with **no** `broken` marker.
**FAIL** if: `internal-error` (the pre-`.41` behaviour), `SOURCE_INVALID`, or an empty `cause.details`.

Also keep the main brief's `r182-v2.yaml` (a **defined-but-retired** version in a saved file): on `.41` it
answered `BLUEPRINT_MIGRATION_REQUIRED` and listed as `migration-required` — that arm is expected to keep
working. If a saved v2 file answers `NOT_FOUND` in your world, record it and reconcile with I-a's reason
(the identity scan may reject retired versions too on some builds) — say what you saw.

## §6 deliverables (shape changes)

`REPORT.md`: one line per probe **A, B, C, D, E, F, F2, G, H, I, I-b (label it `I2`), J, K, L** — 14 lines.
Line `I` covers I-a; add `I2` for I-b. Same fixed shape otherwise.

`result.json`: `probes` has **14** entries (add `I2`); keep `world`, `host`, `port`, `tag`,
`startedAt`, `finishedAt`, `portAfter`, `unknowns`, `expectationsWrong`. Add one extra top-level key:
`"causeDetails"` mapping each failing-call probe letter to the exact `details.cause.details` value you saw
(`null` if absent) — e.g. `{"C": {"reason":"blueprint-not-found"}, "F": {"domainCode":"MALFORMED_DTO",
"sourceName":"r182-broken.yaml","path":"$.members[0]…"}, "F2": null}`. This key is the round-183 verdict.

## §7 honesty rules (unchanged, restated because they matter here)

Actual bytes only. UNKNOWN / ENV_BLOCK / skip never counts as PASS. If an expectation in either document is
wrong, say so in `expectationsWrong` with the reasoning — do not bend the bytes to the document. Do not
"fix" the product, the repo, or another world. Stop the host and prove the port is `000`.
