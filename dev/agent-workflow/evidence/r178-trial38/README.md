# Round 178 — `v0.3.0-trial.38` on two fresh worlds (2026-12-06)

## What this round changed (and what these files can and cannot show)

`.38` is a **client-side** fix for issue #832's remaining half: after a GUI
create, the created root was completed into its workspace only *after* the
main view had already opened, so the first paint had no Workspace row for it
(the host composer's `inert = hero && chipTitle === undefined` → disabled
input behind 「选择一个工作区开始」). `.38` runs the completion first and, for
the path it restates to the host, prefers the host-bound canonical
`defaultWorkspace` over the picker's spelling.

These worlds are therefore **not** a demonstration of the UI fix: no probe
here can see the client's composer. What they do establish, on bytes
installed from the tag rather than from the worktree:

1. the tag installs and boots on both supported hosts (0.2.0-rc.2 and
   0.2.2-rc.5);
2. the **installed** client bundle is the `.38` one — `grep -c R178` = 2 in
   `profiles/web/node_modules/dsh-agent-team/packages/client/composition-shim/client-bundle.js`
   for both worlds (the `R178` marker exists only in this round's code);
3. the host-side seams the completion rides are unchanged and green:
   `coldretry` 9/9 on each host, `preset` 4/4 on each host;
4. every lane shut its host down (port returns `000`) and left no token in
   any log (`selfcheck-token.txt` = clean).

## Worlds

| world | host | port | worlds provisioned from |
| --- | --- | --- | --- |
| `r178-w1` | 0.2.0-rc.2 (`tests/deepseek-harness-test-use`) | 3215 | tag `v0.3.0-trial.38` |
| `r178-w2` | 0.2.2-rc.5 (`tests/deepseek-harness-next`) | 13067 | tag `v0.3.0-trial.38` |

One lane per world; within a lane the two probes run sequentially. Repository
sources were never touched from a world (only each world's own gitignored home
profile).

## Results (source of truth: each `evidence/<run>/00-RESULT.json`)

| run | mode | verdict |
| --- | --- | --- |
| `r178-w1-coldretry` | `coldretry` | **PASS 9/9** |
| `r178-w1-preset` | `preset` | **PASS 4/4** |
| `r178-w2-coldretry` | `coldretry` | **PASS 9/9** |
| `r178-w2-preset` | `preset` | **PASS 4/4** |

`coldretry` re-drives the exact seam the completion uses: v2 `team.create`
without a workspace → durable `defaultWorkspace` returned, root in **no**
workspace (`holders=0`) → `workspace/create` → the cold retry is served and
returns ok → the root lands in exactly that one workspace → session count
unchanged (no new sessions) → a second retry is idempotent → `team.listRoots`
still lists the root.

`preset` proves the host resolves both shipped presets (`team-standard`,
`team-cordis`) and refuses an unknown id with a typed `agent-preset/not-found`
(the negative control that makes the two passes meaningful).

## Reproduce

```
bash drivers/provision-38.sh          # provisions r178-w1 / r178-w2 from the tag
bash drivers/rerun.sh                 # coldretry + preset per world, in parallel
```

`drivers/run-world.sh` and `drivers/probe-attach.mjs` are the shared drivers
(unchanged from round 177); `provision-37.sh` is kept only because
`provision-38.sh` was derived from it by tag substitution.

## Boundary

Client-level (unit) proof lives in the repository, not here: `Scenario N` in
`packages/client/test/client-plugin-mount.test.ts` (975/975 in the client
package). The real browser GUI was **not** opened this round either, so
"the composer is now usable" remains a code-path inference plus unit tests,
not a screenshot.
