# round 178 fleet — `v0.3.0-trial.38`

installed from tag `v0.3.0-trial.38` (peel `8aa9ece10`), gate on that commit:
`DSH-CI-VERDICT pass pass=10 fail=0 skip=0 legs=10 seconds=299.1`

| run | host | mode | verdict | notes |
| --- | --- | --- | --- | --- |
| r178-w1-coldretry | rc.2 | coldretry | PASS 9/9 | port 3215 → `000` |
| r178-w1-preset | rc.2 | preset | PASS 4/4 | negative control `agent-preset/not-found` |
| r178-w2-coldretry | rc.5 | coldretry | PASS 9/9 | port 13067 → `000` |
| r178-w2-preset | rc.5 | preset | PASS 4/4 | negative control `agent-preset/not-found` |

install-surface check (per world, on the installed bundle):
`profiles/web/node_modules/dsh-agent-team/packages/client/composition-shim/client-bundle.js`
contains the round-178 marker twice (`grep -c R178` = 2).

token self-check: clean in all four runs.
