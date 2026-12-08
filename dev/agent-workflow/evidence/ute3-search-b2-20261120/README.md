# UTE-3 PR B2 — SEARCH new-path reproduction (2026-11-20)

> **RE-RUN 2026-12-08 (owner ruling on `SD-SEARCH-1`).** The product seam now
> supplies the session workspace when a caller omits `grep`'s `path`
> (`defaultedSearchRootArgv`, `packages/runtime/team-services/src/subprocess.ts`;
> CORE PATCH BUDGET = 0). `new-path-run.txt`, `negative-controls.txt` and
> `lane-suite.txt` were re-recorded from real runs on this tree, and the measured
> state moved from "15 exact / 0 divergences" to "14 exact / 1 declared
> divergence": `SR-G2-no-path-stdin` now returns 1 match on the repaired path
> while the frozen golden keeps its PRE-FIX 0-match cell. `gates.txt` and the
> baseline notes below that predate the re-run are marked where they moved.

Raw transcripts for the second half of the SEARCH family's retirement predicate:
the **new path** (the pinned next host's own `@deepseek-ai/dsh-tool-fs-search`
module, mounted on a Member's isolated scope by the SAME product route-C seam
and executed by the host's own `ToolsService` batch) against the B1 golden rows.

* branch `task/ute3-search-b2-20261120`
* base `origin/master` = `60dfe5e03` (the ref this evidence was produced on;
  the PR head is named in the settlement comment)
* old-path host: `0.2.0-rc.2 @ 639ed015397290b3745d163aafe02ffee4aa3f84`
* new-path host: `0.2.2-rc.5 @ 9c2670d3bce5275e0d1610272958121af87787bb`
  (tag `dsh-v0.2.2-rc.5`, `tests/deepseek-harness-next`)

**PR B2 itself changed no product code, moved no authority, switched no route
and deleted no legacy file. CORE PATCH BUDGET = 0.** (The 2026-12-08 re-run
described in the banner above DOES carry a product-seam change — the owner-ruled
`defaultedSearchRootArgv` — so the transcripts in this directory are no longer
the pre-change snapshot.)

## Files

| file | what it is |
|---|---|
| `new-path-run.txt` | `node tests/ute-g1-search/run-new-path.mjs` — the graded new-path run: 15 `NEW-PATH-VECTOR … PASS` lines (SR-G2 marked `PASS (declared divergence)`), the pinned `NEW-PATH-DIVERGENCE` cell, provenance, divergence total (`declared=1 observed=1 ids=SD-SEARCH-1-grep-path-default`), GREEN verdict (`exact=14 divergences=1`). **This is the `newPathVerified` evidence pointer.** |
| `old-path-recapture.txt` | `node tests/ute-g1-search/capture-old-path.mjs` — the old path re-captured on the same tree, `OLD-PATH-GOLDEN compare=identical` against the reviewed fixture (the golden TSV did not move) |
| `new-path-controls.txt` | `node tests/ute-g1-search/new-path-controls.mjs` — 12 mutation controls, `NEW-PATH-NC-VERDICT GREEN controls=12 failed=0` |
| `negative-controls.txt` | `node tests/ute-g1-search/negative-controls.mjs` — the post-cut battery, `NC-VERDICT GREEN controls=7 failed=0` |
| `lane-suite.txt` | `node --test … tests/ute-g1-search/lane-suite.test.mjs` — all 8 lane gates GREEN, one verdict line (re-recorded after the 2026-12-08 re-run) |
| `gates.txt` | every repository gate, run verbatim, with its exit status — **the 2026-11-20 battery, not re-run on 2026-12-08** |

## Per-vector result (old path = golden row, new path = measured on rc.5)

Fourteen rows are **exact**: canonical match set, tree digest `unchanged`,
presented/retained counts, confined spawn count, guard facts, and the refusal
category through the closed vocabulary (`tests/ute-g1-fs/lib/refusal-categories.mjs`,
imported — not forked). The fifteenth is the one declared divergence below.

| vector | member | golden outcome / refusal | rc.5 new path | result |
|---|---|---|---|---|
| `SR-G1-inlane-match` | grep | allow / — | allow / — | exact |
| `SR-G2-no-path-stdin` | grep | allow / — (**0 matches**, frozen PRE-FIX) | allow / — (**1 match**, `a.txt`) | **declared divergence** `SD-SEARCH-1-grep-path-default` (field `effects`; route-C behavior unchanged, only the frozen golden is pre-fix) |
| `SR-G3-outside-denied` | grep | deny / `denied-by-lane` | deny / `denied-by-lane` | exact |
| `SR-G4-lane-bound` | grep | deny / `denied-by-lane` | deny / `denied-by-lane` | exact |
| `SR-G5-missing-target` | grep | deny / `missing-path` | deny / `missing-path` | exact |
| `SR-G6-invalid-pattern` | grep | deny / `invalid-argument` | deny / `invalid-argument` | exact |
| `SR-G7-cancel-before-dispatch` | grep | deny / `cancelled` | deny / `cancelled` | exact |
| `SR-G8-retention-limit` | grep | allow / — | allow / — | exact |
| `SR-G9-binary-file` | grep | allow / — | allow / — | exact |
| `SR-L1-inlane-known-set` | glob | allow / — | allow / — | exact |
| `SR-L2-outside-denied` | glob | deny / `denied-by-lane` | deny / `denied-by-lane` | exact |
| `SR-L3-lane-bound` | glob | deny / `denied-by-lane` | deny / `denied-by-lane` | exact |
| `SR-L4-missing-target` | glob | deny / `missing-path` | deny / `missing-path` | exact |
| `SR-L5-invalid-pattern` | glob | deny / `invalid-argument` | deny / `invalid-argument` | exact |
| `SR-L6-cancel-before-dispatch` | glob | deny / `cancelled` | deny / `cancelled` | exact |

Member coverage on this axis: `grep` 9/9 + `glob` 6/6 ⇒ the retirement gate
derives `unit=2/2`.

## Declared divergences: ONE — `SR-G2-no-path-stdin`, `effects` cell

`NEW-PATH-DIVERGENCE-TOTAL declared=1 observed=1 ids=SD-SEARCH-1-grep-path-default`.

The 2026-11-20 run of this lane measured **zero** divergences
(`NEW-PATH-DIVERGENCE-TOTAL declared=0 observed=0`): the path-less `grep`
returned 0 matches on rc.5 exactly as the golden row records, because the host
module's argv carries no path operand and the confined child's fd 0 was a
readable socket, so `rg` searched stdin. That was a measured product defect
(`SD-SEARCH-1`), not a successful reproduction: the tool description documents a
missing `path` as the session workspace.

**2026-12-08 owner ruling**「按语义修正：我们的 seam 在调用方省略 path 时补默认工作区（推荐）」
resolved it in OUR seam: `defaultedSearchRootArgv` appends `-- <resolved cwd>`
when an admitted `rg` invocation names no root, and the same allow fact
discloses it (`SEARCH_ROOT_DEFAULT_NOTES`). The host package is untouched
(CORE PATCH BUDGET = 0). Measured after the repair, `SR-G2` returns the in-lane
match:

* golden (frozen, PRE-FIX): `@matches:grep|present|0|e3b0c442…|retained=0,paths=0,keys=-`
  plus `@fs:tree` unchanged;
* repaired path: `@matches:grep|present|1|2a5b51e2…|retained=1,paths=1,keys=a.txt`
  plus the same `@fs:tree` cell.

**Causality, measured (do not over-attribute):** on this HEAD the confined
child's fd 0 is `/dev/null` (`stdin: 'ignore'`) and ripgrep treats the null
device as "no stdin" and falls back to cwd. Running the PRE-FIX argv by hand
with `< /dev/null` already returns the match; the same argv with an empty pipe
returns 0 (and with piped content it searches stdin). So the 2026-11-20
"0 matches" measurement was the `stdin: 'pipe'` mapping of that era plus the
missing operand; the seam default is what makes the root explicit, admitted and
disclosed on the allow fact instead of fd0-dependent.

Only the `effects` field differs; every other graded field is identical. The
divergence is declared with its exact `{field, old, new}` cells in
`tests/ute-g1-search/lib/new-path-compare.mjs`; an undeclared divergence and a
stale declaration both turn the run RED. The golden is never rewritten: it is
the pre-fix measurement and stays frozen (`NC-GOLDEN-FROZEN` asserts exactly
that cell).

The other two differences stay `blocking:true` with `approval:null`, so
`semanticDifferencesResolved` is **false** and the state stays `NOT_RETIREABLE`:

* `SD-SEARCH-2-grep-vcs-ignore`
* `SD-SEARCH-3-refusal-surface`

`SD-SEARCH-1` keeps `blocking:false` with a dated `resolution` in the lane-level
record (`tests/ute-g1-search/lib/semantic-differences.mjs`); the retirement
ledger still carries it as unapproved because the gate accepts only a
reference-bound `ute-approval/1` record.

## Executor provenance (asserted, not assumed)

`NEW-PATH-PROVENANCE` lines in `new-path-run.txt` name, per vector, the served
module entry and every spawn program. Both are resolved with realpath
containment inside `tests/deepseek-harness-next`:

* entry: `…/deepseek-harness-next/packages/fs/tool-fs-search/lib/index.js`
* spawn `argv[0]`: `…/deepseek-harness-next/node_modules/.pnpm/@vscode+ripgrep-linux-x64@1.18.0/…/bin/rg`

A legacy-tree (or out-of-tree) resolution is a typed provenance failure and
turns the run RED (`NPNC-PROVENANCE-BITES`).

## Mutation controls (12, all GREEN)

`new-path-controls.txt`:

| control | mutation | what must turn RED |
|---|---|---|
| `NPNC-MATCHSET-BITES` | change one expected match cell | the comparator reports the `effects` field |
| `NPNC-UNDECLARED-DIVERGENCE-BITES` | inject a real difference, declare nothing | `UNDECLARED_DIVERGENCE` |
| `NPNC-STALE-DECLARATION-BITES` | declare a difference that no longer occurs | `STALE_DECLARED_DIVERGENCE` |
| `NPNC-DIVERGENCE-PIN-BITES` | declare a difference, pin the wrong observed cell | `DIVERGENCE_VALUE_DRIFT` |
| `NPNC-PINNED-DIVERGENCE-PASSES` | declare + pin correctly | the vector must PASS as a declared divergence (the channel may not reject honest divergence) |
| `NPNC-DIFFERENCE-ID-BITES` | cite an id outside the declared set | `DIFFERENCE_ID_UNKNOWN` |
| `NPNC-PENDING-MARKER-BITES` | park a vector as pending | `PENDING_MARKER` |
| `NPNC-MISSING-VECTOR-BITES` | drop a vector from the run | `MISSING_OBSERVED` |
| `NPNC-PROVENANCE-BITES` | move a definition or spawn program outside the next tree | `PROVENANCE_*` |
| `NPNC-DECLARATION-TABLE-BITES` | declare a non-vector / unknown id / no-op cell | `checkDeclarations` refuses the table |
| `NPNC-LANE-BITES-GREP` | widens ONLY the read lane around `SR-G3` | the same call must be **allowed** and return the secret (a lane denial really is the lane's decision) |
| `NPNC-LANE-BITES-GLOB` | widens ONLY the read lane around `SR-L2` | the same walk must be **allowed** and list the out-of-lane path (a listing carries no bytes, so the witness is the path) |

## Gates (verbatim, in `gates.txt`)

```
node scripts/eb3-ci-required.mjs                                   → pass workflows=10 findings=0
node scripts/test-catalog.mjs --max-uncollected 41 --max-excluded 7 → refused=0 findings=0 (tests=888, uncollected=41, excluded=14)
node scripts/eb3-family-definitions.mjs                            → pass files=37 findings=0
node scripts/ute-family-inventory.mjs                              → findings=0 (9 families, 92 files)
node scripts/ute-retirement-gate.mjs --all                         → fs REFUSED codes=UTE_SEMANTIC_DIFFERENCES_UNRESOLVED unit=4/4;
                                                                     search REFUSED codes=UTE_SEMANTIC_DIFFERENCES_UNRESOLVED unit=2/2;
                                                                     SUMMARY requested=2 allowed=0 refused=2
node scripts/docs-sync.mjs --check                                 → findings=0 blocking=0
node scripts/check-append-only-log.mjs                             → verdict=pass (append-only)
git diff --check                                                   → clean
node --check <each new/modified .mjs>                              → ok
node --test tests/ute-g1-search/lane-suite.test.mjs                → 8/8 pass, retirement=FORBIDDEN
node --test scripts/ute-retirement-gate.test.mjs                   → 31/31 pass
node --test scripts/ute-family-inventory.test.mjs                  → 35/35 pass
```

`ute-retirement-gate.mjs --all` exits **1** by design: it refuses every
non-retireable family. The refusals are the *unapproved* semantic differences
plus the A1 cut's `UTE_OLD_PATH_PARTIALLY_REMOVED`, not a coverage gap. (That
gate line, like `gates.txt`, is the 2026-11-20 record; after the 2026-12-08
re-run `--family search` reports
`codes=UTE_SEMANTIC_DIFFERENCES_UNRESOLVED,UTE_OLD_PATH_PARTIALLY_REMOVED
state=NOT_RETIREABLE unit=2/2`, and the lane suite is still 8/8.)

## §UNKNOWN — what this evidence does NOT establish

* **Confinement is not PROVEN.** A refusal record pins the refusal, the absent
  secret and an unchanged tree; it cannot prove an unauthorized read never
  happened. (Same limit as B1.)
* **The governed plane's real dispatch is NOT run.** `team_grep`/`team_glob`
  through the governed kernel/PA mount is unmeasured here; only the route-C face
  and the argv builder are. `SD-SEARCH-2` is about that difference and stays
  open.
* **No live boot.** C1 host-free capture; boot would add transport, not
  evidence, for an effect record.
* **Not covered by the 15 vectors**: caller-supplied caps (`head_limit`,
  context, case modes, multiline are absent from the host schema), glob
  over-cap sampling, glob ORDER (walk-dependent), mid-search cancellation,
  symlink escapes, stream-drain truncation, `--pre`/config steering and
  `spillStore` (the world has none).
* **The divergence result is bounded by the corpus.** A behavioural
  difference outside these 15 vectors is not measured by this run; the mutation
  controls prove the comparator would catch it, not that it does not exist.
* **`rg` version.** Provenance pins the packaged binary's path inside the next
  tree; it does not pin a semantic version of `@vscode/ripgrep` beyond what that
  tree ships.
* **No retirement.** `newPathVerified=true` + `oldBaseline=true` +
  `negativeControlsPass=true` + `semanticDifferencesResolved=false` ⇒
  `state=NOT_RETIREABLE`. This PR does not claim otherwise and contains no
  approval record or signature.
