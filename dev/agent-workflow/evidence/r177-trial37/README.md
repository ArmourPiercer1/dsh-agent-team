# r177 — v0.3.0-trial.37 fleet measurement

**Shipped bytes:** tag `v0.3.0-trial.37` → peel `07fda2eed506480bb520e402bcc2eecc21ca833f`
(full gate on that commit: `DSH-CI-VERDICT pass pass=10 fail=0 skip=0 legs=10 seconds=300.2`,
log `.artifacts/r176/gate-07fda2eed.log`, not committed).

**Worlds:** four fresh `DSH_HOME`s provisioned from the tag's own bytes
(`.artifacts/r169/provision-world.sh --tag v0.3.0-trial.37`):

| world | host | port | profile note |
| --- | --- | --- | --- |
| r177-w1 | 0.2.0-rc.2 (`tests/deepseek-harness-test-use`) | 3213 | `rootPresetId: team-standard` added for the presetrow run (backup kept in the world) |
| r177-w2 | 0.2.2-rc.5 (`tests/deepseek-harness-next`) | 13065 | stock trial profile |
| r177-w3 | 0.2.2-rc.5 | 13066 | `rootPresetId: team-cordis` added for the presetrow run |
| r177-w4 | 0.2.0-rc.2 | 3214 | stock trial profile |

`rootPresetId` is the documented deployment key a Team row uses to name a shipped preset.
Only the world's own profile patch was edited (gitignored test home, reversible; backups
`cordis.patch.yml.pre-presetrow.bak` next to each file). No repository source was touched
from any world.

**Lanes (coordinator: lead; four parallel subagents, one world each; `EVID_ROOT` kept the
evidence inside the round):**

| evidence | mode | host | verdict |
| --- | --- | --- | --- |
| evidence/r177-w1-coldretry | coldretry (the shipped #832 completion) | rc.2 | **PASS 9/9** |
| evidence/r177-w2-coldretry | coldretry | rc.5 | **PASS 9/9** |
| evidence/r177-w1-regression | regression (shipped behaviours) | rc.2 | **PASS 4/4** |
| evidence/r177-w3-conflict | conflict negative case | rc.5 | **PASS 6/6** |
| evidence/r177-w4-conflict | conflict negative case | rc.2 | **PASS 6/6** |
| evidence/r177-w2-preset | preset resolution + unknown-id control | rc.5 | **PASS 4/4** |
| evidence/r177-w4-preset | preset resolution + unknown-id control | rc.2 | **PASS 4/4** |
| evidence/r177-w1-presetrow | Team row `rootPresetId: team-standard` starts an officer-bearing team | rc.2 | **PASS 4/4** |
| evidence/r177-w3-presetrow | Team row `rootPresetId: team-cordis` starts an officer-bearing team | rc.5 | **PASS 4/4** |
| evidence/r177-w2-presetrow-negctl | NEGATIVE CONTROL, bogus `rootPresetId` | rc.5 | **FAIL by design** (`agent-preset/not-found`) |

`FLEET.md` is the consolidator output over every `00-RESULT.json`.

**What this does and does not prove**

- The cold-retry attach of a created team root works on **both supported hosts**, mints no
  session, and is idempotent (9/9 each; `11`/`15` session-list snapshots show `minted=[]`).
- Both shipped presets (`team-standard`, `team-cordis`) are **usable**: the host resolves
  them through its own `session/create` (`agentPreset` echo), and a Team row naming them
  starts a root with an officer-bearing blueprint without
  `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED`. The bogus-id control proves `rootPresetId` is
  really applied (the run fails `agent-preset/not-found`).
- **Not proven:** the real browser GUI was never opened in this round. These are wire-level
  measurements over the shipped HTTP surfaces plus the durable workspace store. Claims
  about the GUI's rendering/click path remain unproven.
- `evidence/r177-w3-preset` is a **probe artifact** (the first version of `preset` mode
  called `team.create` on a session `session/create` had just started, which owns an active
  write handle; the creation panel mints the root id and never pre-creates a session). Its
  `00-RESULT.json` carries a `note`; superseded by `r177-w{2,4}-preset` and the presetrow
  runs.

**Drivers** (copied verbatim from `.artifacts`): `drivers/probe-attach.mjs` (modes
`attach|conflict|coldretry|regression|preset|presetrow`), `drivers/run-world.sh`
(boot → probe → shutdown → port `000` → token self-check), `drivers/provision-37.sh`,
`drivers/rerun.sh`, `drivers/consolidate.mjs`. `provision-r177-w*.log` are the provisioning
logs of the four worlds.
