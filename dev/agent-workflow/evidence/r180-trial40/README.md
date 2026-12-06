# Round 180 — `v0.3.0-trial.40` on two fresh worlds (2026-12-06)

## What this round changed (and what these files can and cannot show)

`.39` added the boot `REMEDY:` line, but its text for a unit whose
**baseline** schema stamp is missing said the unit 「holds no Team data yet」
and told the operator to delete it. That inference was wrong: a baseline
stamp error carries **no row count** (`verifyStamps` reports
`problem: 'rows-without-stamp', rows` only for *additive* stores such as
`permission_overlays`), so a home that had a working Team keeps real rows
(`team_sessions` 2, `member_instances` 3, `ledger` 2 in this round's worlds)
and following the advice destroys them.

`.40` (commit `57b2a569b`, released as `588399643`) changes only the advice:

1. the partial-create remedy now names **both** cases — a home that never ran
   a Team (delete the physical unit, both layouts) and a home that *did*
   (do not delete; the unit can hold rows);
2. a unit deleted after following the old advice leaves the durable anchor
   session `team-root` behind and every later boot dies with a bare
   `SessionAlreadyExistsError` — that is now its own diagnosis
   (`anchor-conflict`) naming the anchor, its `sessions/` directory, the way
   out (restore the unit, or a fresh `DSH_HOME`) and an explicit 「do not
   delete the session store」.

**These files cannot show a GUI fix.** No probe here opens a browser: what is
proven is host-console text and host-side seams on bytes installed from the
tag. The remedy is **advice, not auto-repair** — the plugin never deletes or
moves user data, so the recovery only proves that *following the advice* by
hand in the right case leaves the home consistent.

## Worlds

| world | host | port | provisioned from |
| --- | --- | --- | --- |
| `r180-a` | 0.2.0-rc.2 (`tests/deepseek-harness-test-use`) | 3223 | tag `v0.3.0-trial.40` (peel `588399643`) |
| `r180-b` | 0.2.2-rc.5 (`tests/deepseek-harness-next`) | 13073 | tag `v0.3.0-trial.40` (peel `588399643`) |

Both profiles declare the real install spec
`github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.40`. github.com:443 was
unreachable for part of this round, so resolution ran through a local bare
mirror of the same tag (`git` `insteadOf` rewrite, mirror commit
`58839964385fc11ae8fc9014d369218d0eaa100a` = the tag peel); the installed
bytes are checked by the marker `Do NOT delete it` in the installed
`boot-remedy.js`, which exists only in `.40`.

## Results (source: `results/*.json`, produced by the drivers in `drivers/`)

| run | host | verdict |
| --- | --- | --- |
| `r180-a-coldretry` | rc.2 | **PASS 9/9** |
| `r180-a-preset` | rc.2 | **PASS 4/4** |
| `r180-a-remedy-A` | rc.2 | **PASS 12/12** |
| `r180-b-coldretry` | rc.5 | **PASS 9/9** |
| `r180-b-preset` | rc.5 | **PASS 4/4** |
| `r180-b-remedy-B` | rc.5 | **PASS 15/15** |

`coldretry` re-drives the attach seam (#832 shape: root in no workspace → cold
retry attaches it, no session minted, idempotent). `preset` proves the host
resolves `team-standard`, `team-cordis` and `<default>`, with an unknown id
refused by a typed `agent-preset/not-found` as the negative control.

`remedy-A` models an interrupted **first** start (session store dropped, only
two stamps kept): boot 2 must fail with the stamp diagnosis and a remedy that
names both cases and no deleted-data claim; boot 3 follows the delete advice
and the host comes up clean with a full stamp set.

`remedy-B` models a home that **had** a Team and lost the `member_instances`
stamp while keeping its rows: boot 2's remedy must forbid deleting rows; boot 3
restores the kept unit and must boot clean with rows `2,3,2`; boot 4 deletes
the unit anyway and must hit the anchor conflict **with** the anchor remedy.

## The first fleet run failed, and it was the driver

`superseded-run1/` keeps the two `00-RESULT.json` files from the first run.
Variant A was 12/12; variant B was 14/15, failing
`boot3_has_no_bootstrap_failure` with
`TeamDomainError: … the TeamDomain is closed`.

That was **the driver, not the plugin**: variant B restores a unit that already
carries its 10 stamps, so the old recovery loop ("the file has 10 stamps")
broke on its first iteration and the driver killed a healthy host 2 s after
start — the in-flight bootstrap then reported the teardown as a closed domain.
`race-check-host3.log` is the same world and the same restored unit booted with
the corrected criterion: HTTP `401` after 2 s, `0` bootstrap failures, remote
mounted, durable root revived. The driver now waits for the host to answer
HTTP (`wait_http`), settles 5 s, and only then counts failures; `remedy-A`'s
`recovery` uses the same signal. Both worlds were re-provisioned from the tag
before the re-run.

## Reproduce

```
# tag world + profile (needs github.com, or the mirror rewrite above)
bash drivers/provision-40.sh
# coldretry → preset → remedy (A on rc.2, B on rc.5), one lane per world
bash drivers/run-fleet-40.sh
```

`drivers/gate-588399643.log` is the full 10-leg CI gate on the release commit
(`DSH-CI-VERDICT pass pass=10 fail=0 skip=0 seconds=301.5`).

## Boundary

- Console text and host seams only; no browser was opened, so nothing here
  says the GUI is fixed.
- The remedy is text. Nothing was auto-deleted or auto-moved; the recovery
  steps in variants A/B were performed by the driver, standing in for the
  operator.
- `.39` stays immutable and its advice stays wrong; the TRIAL-GUIDE round-179
  section carries a dated banner pointing at this round instead of being
  rewritten.
