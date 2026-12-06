# Round 180 fleet — what ran, where, in which order

Two worlds, one lane each, provisioned from `v0.3.0-trial.40` (peel
`588399643`) after that commit passed the full 10-leg gate. Within a lane the
three probes run sequentially; the two lanes run concurrently.

| lane | world | host | port | probes (in order) |
| --- | --- | --- | --- | --- |
| 1 | `r180-a` | 0.2.0-rc.2 | 3223 | `coldretry` → `preset` → `check-remedy-180.sh A` |
| 2 | `r180-b` | 0.2.2-rc.5 | 13073 | `coldretry` → `preset` → `check-remedy-180.sh B` |

`fleet-status.txt` and `provision-status.txt` are the drivers' own exit-code
ledgers; every line is `rc=0`.

## Variant A — a home whose first start was interrupted

1. boot 1 on the unchanged world → a real, fully stamped unit exists
   (`boot1-stamps.txt`).
2. the driver drops `sessions/` and keeps only the first two stamps, so the
   home really looks like one that never finished its first start.
3. boot 2 must print `bootstrap FAILED` **and** a `REMEDY:` that names both
   cases, names the physical unit paths in both layouts, never builds a path
   from a logical table name (`ledger`, …), and never claims the unit is
   data-free.
4. boot 3 follows the delete advice by hand → the host answers HTTP, the unit
   comes back with its full stamp set, `0` bootstrap failures.

## Variant B — a home that had a working Team and lost one baseline stamp

1. boot 1 → real unit with real rows.
2. the driver deletes the `member_instances` stamp and keeps the rows.
3. boot 2 must fail and the remedy must **forbid** deleting a unit that can
   hold rows (`damaged_home_remedy_forbids_deleting_rows`).
4. boot 3 restores the kept copy → clean boot, rows still `2,3,2`.
5. boot 4 deletes the unit anyway (what `.39`'s advice led to) → the next boot
   must hit the anchor conflict **and** print the anchor remedy naming
   `team-root`, the `sessions/` directory, the way out, and the warning not to
   delete the session store.

## Why variant B took two runs

See `../README.md` §「The first fleet run failed, and it was the driver」and
`../superseded-run1/`. The first version of the driver used 「the unit file
already has 10 stamps」as its recovery signal, which is true *before* the host
starts when the unit is restored from a copy; it therefore killed a healthy
host 2 s in and scored the teardown as a `TeamDomain is closed` failure.
`drivers/check-remedy-180.sh` now waits for HTTP readiness and a 5 s settle
before counting bootstrap failures.

## Shutdown and hygiene

Each lane stops its own host (`kill -TERM` on the process group, then a probe
until the port answers `000`) and kills it hard only if the probe does not
clear. Every log is written inside the world's own `.artifacts/r169/<world>/`
or the evidence root, never in repository sources; `TOKEN SELF-CHECK: clean`
in both remedy runs means no `token=` / `lt-v1-` / `dsh-auth-` value survived
into the evidence.
