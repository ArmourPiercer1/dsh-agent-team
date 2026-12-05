# R150 — `v0.3.0-trial.21` from zero: install, boot, first-boot durable, and the installed renderer

- Round: 150 (follow-up to round 149) · branch `vnext/a1-cut` · worktree `.worktrees/vnext-a1-cut`
- Date: 2026-12-05 (+08) · world `tests/homes/r150-ship` (directory absent at start) · port **3191**
- Tag under test: **`v0.3.0-trial.21`** (annotated object `601aea640a0f…`, peel `e2a2bcb3cd89…`)
- Host: the repository's pinned pristine runtime, `pnpm dsh` (pnpm 11.7.0)
- Key: **not used in this round** — the install/boot probe is keyless; no real-model turn is claimed here

## 0. Verdict codes

| Arm | Code | Meaning |
| --- | --- | --- |
| install `.21` from the tag | `INSTALL-IDENTICAL` | installed version + lock tarball = the tag peel; `runtime/dist`, client composition shim and skills byte-identical to the worktree |
| profile install | `TRIAL-PROFILE-WRITTEN` | `install-trial-profile.sh` preflight PASS (41 row/service pairs), Alpha.6 opt-in written |
| boot | `BOOT-CLEAN` | `remote mount: MOUNTED`; `GET /` 401, `GET /?token=` 303; zero `error|fail` matches in the boot log |
| first boot on a never-used home | `FIRST-BOOT-TEAM-ROOT` | `team-root` + Leader + Officer rows exist before any user act, on blueprint **revision 3** (this is #835's design, re-measured, not fixed) |
| the new notice, from the **installed** bytes | `INSTALLED-RENDERER-OK` | importing the installed `leader-transfer-notification.js` and rendering a handoff yields the distinct token and the hand-off fields |

## 1. Install (exact commands)

```bash
export PATH=$PWD/.artifacts/pnpm-117/bin:$PATH DSH_HOME=$PWD/tests/homes/r150-ship XDG_DATA_HOME=$PWD/.artifacts/xdg-data
rm -rf $DSH_HOME && mkdir -p $DSH_HOME
pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.21'
bash docs/trial/install-trial-profile.sh
```

Measured (`ship-verification-21.log`):

```
Done in 28.1s using pnpm v11.7.0
+ dsh-agent-team github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.21

installed version                        0.3.0-trial.21
lock tarball                             tar.gz/e2a2bcb3cd891a5d8a13a8329b6fa79c02c3e37f
git rev-parse v0.3.0-trial.21^{commit}   e2a2bcb3cd891a5d8a13a8329b6fa79c02c3e37f   # equal
runtime/dist vs worktree                 RUNTIME-DIST-IDENTICAL
client composition shim                  COMPOSITION-IDENTICAL
.agents/skills                           SKILLS-IDENTICAL
bundles                                  ["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app","dsh-agent-team"]
```

`install-trial-profile.sh`: `TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs, presets: a5sf-governed-member)`,
`ALPHA6-OPT-IN: present — Officer review routing is ENABLED`, wake-intent dir under `centre/wake-intents`.

## 2. Boot (keyless, port 3191)

```
[dsh-agent-team] registered 2 bundled team skill(s) from …/profiles/web/node_modules/dsh-agent-team/.agents/skills
dsh web: http://127.0.0.1:3191/?token=…
[dsh-agent-team] remote mount: MOUNTED channel=/team-remote

GET /        -> 401
GET /?token  -> 303
error|fail matches: 0
```

Shutdown: the managed host job was cancelled; `curl http://127.0.0.1:3191/` afterwards returns no HTTP
code (`code=000`, connection refused), i.e. the port was released.

## 3. First boot on a never-used home — #835, re-measured at `.21`

Read from the durable store written by that boot, **before any user action**:

```
tables.team_sessions keys: team-root
team_session team-root
  blueprint  {blueprintId: "trial-team", contentHash: "sha256:eb619c49…", revision: "3"}
  createdAt  2026-12-05T01:32:12.062Z
  defaultWorkspace …/tests/homes/r150-ship/trial-workspace
member_instance inst-leader          templateId leader
member_instance inst-0se2hmp1dfk5   templateId officer, lifecycle CREATED,
                                     childSessionId session-team-child-e899c4025fb8a19be3ff6cfbb626cc76
```

So the preprovisioned team is the trial profile's own `bootPhase: create-or-open` + `rootSessionId:
team-root`, now carrying **blueprint revision 3**; #835 stays OPEN for the missing provenance label.
Note the `defaultWorkspace` here *is* the world's `trial-workspace` (unlike the round-149 dev-link
runs, where the GUI picker fell back to the repo checkout) — this install's profile layer sets it.

## 4. The installed renderer, exercised from the installed bytes

`node --input-type=module` importing
`…/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages/runtime/control/leader-transfer-notification.js`
and calling `renderLeaderTransferNotification(request, transfer)` with a synthetic handoff produced:

```
[team-control-transferred requestId=ctrl-demo000000000000000000]
The review of this Team member operation was handed back to you. It is now YOURS to decide.
…
handedOffBy: officer inst-officer
cause: officer-handoff
reason: Insufficient detail to judge
transferredAt: 2026-12-05T01:00:00.000Z
…
Decide with `team_resolve_control` using this EXACT requestId and a `decision` of `allow` or `deny`.

TOKEN-OK true     HANDED-OFF-BY-OK true     YOURS-OK true
```

Disclosure: the first attempt at this check passed the wrong payload shape (flat `requestId` instead of
`transfer.currentLegRequestId`, missing `approvalCaseId`/`legOrdinal`) and printed `undefined` fields —
it is left in the transcript next to the corrected run so the mistake is visible; the renderer was not
changed, only the arguments were.

## 5. Boundaries

- Keyless: no model turn, no team operation, no control request was made in this world. The round-149
  real-model runs (dev-link profile) remain the only real-model evidence for `.21`.
- Byte identity is compared against **this worktree** (which is the tagged tree); `diff -r` equality is
  the claim, not a rebuild reproducibility claim.
- The 401/303 probe is a boot smoke, not an authenticated UI walk; no browser was driven this round.
- No merge, no release, no deploy, no `PRODUCT-PROVEN`; `release BLOCKED`; `:3080` / `~/.dsh` untouched;
  the world, store, port and token are all workspace-local.

## 6. Files

| Path | What |
| --- | --- |
| `dev/agent-workflow/evidence/r150-ship/ship-verification-21.log` | every command and raw output of §1–§4 (including the two disclosed retries) |
| `dev/agent-workflow/evidence/r150-ship/server-boot-3191.log` | the boot log of the installed `.21` (skills registration, URL, `/team-remote` mount) |
| `dev/agent-workflow/evidence/r150-ship/REPORT.md` | this file |
