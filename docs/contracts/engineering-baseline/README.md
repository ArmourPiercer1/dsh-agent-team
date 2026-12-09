# Engineering Baseline semantic contract index (EB1-B, v0)

Purpose: one place holding the **stable ids** (`REQ-*`, `INV-*`, `AC-*`) that
plans, notes, tests and CI may cite, so that a plan can *reference* a contract
instead of copying it.

## What this directory is not

* It is **not** ratified law. Every entry in `ids.yaml` carries
  `normative_status: proposed-not-ratified`. Text inside the repository does not
  promote itself; ratification is a recorded approval in
  `dev/engineering/registry.yaml` plus Contract Owner review.
* It is **not** the Alpha.5 permission contract. The Alpha.5 M0 contracts
  (`docs/plans/active/alpha5-tool-io-governance/m0-closure-v3/`) remain the
  authoritative source for tool-IO governance; the invariants here are an index
  and a citation surface pointing at them, not a re-drafting.
* It is **not** the frozen contracts record. `docs/contracts/freeze-confirmation.md`
  and `docs/contracts/g3-report.md` keep their own status untouched.

## Relations

```
docs/glossary.md            concept meaning (one concept, one id)
docs/terminology.md         zh/en writing form + deprecated synonyms
docs/contracts/engineering-baseline/ids.yaml   stable REQ / INV / AC ids
.agents/notes/              why a decision was made (proposed/implemented/rejected/archived)
dev/engineering/registry.yaml  the four status axes, hand-maintained decisions
docs/plans/active/          current tasks, owners, exit gates (unchanged authority)
```

Lifecycle: `Idea (docs/ideas) -> Decision (.agents/notes + registry approval) ->
REQ/INV here -> AC -> owning TEST/PROFILE -> real RUN -> gate decision`.
A plan may be archived; a still-valid REQ/INV and its tests do not retire with it.

## Rules

1. One id, one statement. Renaming a statement requires a new id or an explicit
   supersession note; ids are never recycled.
2. `source_anchor` must be a path that exists in this repository. Where the
   authoritative source lives outside the tree (for example the pinned DSH Host
   revision), the anchor points at the in-repo file that carries the pin.
3. Promotion of an entry to a ratified status is a registry change, and the
   probe/sync checks treat it as such.

## Change-scope reads are capacity-bounded and fail closed (round 127, 2026-11-27)

`scripts/docs-probe.mjs` (this directory's `scripts/docs-*.mjs` owner rule) reads
the change scope with `git diff --name-only`. On the A1 cut that output is
1,225,506 bytes / 11,284 files — above Node's 1 MiB default — so the read failed
with `ENOBUFS` and was folded into an empty scope, i.e. a green probe over
nothing. The read now uses an explicit 64 MiB bound (whole path set, never a
truncated one), and a resolvable merge-base whose diff cannot be read is refused
as `DIFF_UNREADABLE` rather than read as "no changes". The rule's meaning is
unchanged: only a fully read change scope can be graded.

## The design set's own banners are graded, not eyeballed (round 231, 2026-12-09)

`scripts/docs-probe.mjs` now runs a `design-banners` rule unconditionally (same reasoning as
`contracts-shape` and `cited-paths`: `docs/design/` sits outside every changed-document
bucket, so a scope filter would skip the rule precisely when a chapter is added, split or
renumbered). It reads the `T<n> #<m>` rows of `docs/design/04-decision-register.md` and checks
each chapter's banner line against them — the rule text itself is
`docs/design/CANON.md` §7 item 9, the implementation is `checkDesignBanners()` in
`scripts/doc-checks.mjs`, and the positive/negative cases are `POS-17` / `NEG-81` in
`tests/doc-consistency/README.md`. A register row no chapter claims is reported as an
advisory (`BANNER_UNCOVERED`), not a defect: an unclaimed row is an editorial gap for the
design-set owner, while a banner that names the wrong rows is a false statement about
authority, and only the second one may block a merge.
