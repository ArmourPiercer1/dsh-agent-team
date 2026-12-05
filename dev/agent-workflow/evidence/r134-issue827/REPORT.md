# Round 134 — issue #827: the stock trial install cannot create any Member

dated: 2026-12-04
worktree: `.worktrees/vnext-a1-cut` (branch `vnext/a1-cut`; the only writer in this round)
product head (tagged): `90ccc5e2f710017353c4fedfa4600505a08baad8` — `v0.3.0-trial.6`
evidence head (this commit set): `428cbe626` + this report

## 1. Symptom and root cause

A stock trial install (`docs/TRIAL-GUIDE.md` §4 flow, `v0.3.0-trial.5`) could create **no Member at
all**. `team_delegate` failed with `TEAM_RUNTIME_DURABLE_WRITE_FAILED` wrapping
`ACTIVATION_CHILD_SESSION_CREATION_FAILED`, whose cause was a `RemoteError` from
`tool-bash-persistent`: the tool was waiting for `terminals` that no ancestor scope provided.

Causal chain (all measured, see §4):

1. The shipped `a5sf-governed-member` preset contains the row `tool-bash-persistent`
   (`@deepseek-ai/dsh-tool-bash-persistent`), and that plugin declares `inject = ["tools",
   "terminals"]`.
2. `terminals` is a **deployment** service. Only `@deepseek-ai/dsh-terminal` provides it.
3. The stock base composes `@deepseek-ai/dsh-terminal` only *inside* the `minimal` / `standard`
   preset groups (`isolate: {terminals: true}`). A group `isolate` is not ancestor scope for a row
   of a **different** preset group — so the governed Member preset saw no provider.
4. The installer wrote a profile layer containing only the team row, so the composed config had no
   root-scope terminal row. In the stock `--dump-config` the only `@deepseek-ai/dsh-terminal` line
   sits at 1013 *inside* `preset-minimal`; the fixed config has the root row at 1933.
5. Result: Member activation failed at the terminal injection, and every `team_delegate` surfaced it
   as a durable-write failure.

## 2. Fix (CORE PATCH BUDGET = 0 — no upstream file was touched)

| File | Change |
| --- | --- |
| `docs/trial/install-trial-profile.sh` | Resolves `ROOT`/`PREFLIGHT`/`BUNDLE`; writes the temp layer with a **root-scope `insert:`** of `@deepseek-ai/dsh-terminal` before the team row; runs `scripts/trial-profile-preflight.mjs` on the temp layer **before** `mv`; prints the ancestor-scope line and the Alpha.6 opt-in absence warning. |
| `scripts/trial-profile-preflight.mjs` (new) | Host-free install-time invariant. Exports `SCHEMA='trial-profile-preflight/1'`, `BASE_SERVICES`, `DEPLOYMENT_PROVIDERS` (`terminals` → `@deepseek-ai/dsh-terminal`), `runPreflight`, `describe`, `hostRequire`, `moduleInject`, `presetRows`. Exit **0** PASS, **1** FAIL, **2** ERROR; prints one machine-readable `DSH-TRIAL-PREFLIGHT` JSON line. |
| `scripts/trial-profile-preflight.test.mjs` (new) | 4 `node:test` cases: PASS shape; **negative control** on the stock shape (FAIL, names the service and provider); no-selected-preset FAIL; closed-table drift check against this repo's root `cordis.patch.yml`. |
| `docs/TRIAL-GUIDE.md` | Truth pass: trial.6 identity, install refs, §4.1 5-step install, #827 marked FIXED + what "member created" now means, Alpha.6 absence blockquote, §8 rows, §11 measured bullets, §12 evidence rows. |
| `docs/TEAM-PRESETS.md` | §1.2 rewritten: `team-standard`/`team-cordis` still do not use persistent bash; `a5sf-governed-member` does and therefore needs ancestor `terminals`; the defect was in the installer, not in the preset rows (rows unchanged, presets not regenerated). |
| `docs/STATUS.md` | Trial identity line → `v0.3.0-trial.6` (round 134, fixes issue #827). Earlier `.1`–`.5` entries unmoved. |
| `package.json` | `version` → `0.3.0-trial.6`. |

`docs/BLUEPRINT-VERSIONS.md` was read and left unchanged: it makes no statement about #827 that
became false.

Two further tracked files make the new suite **collected** (the catalog gate refuses an uncollected
new suite) without amnesty: `dev/ci/eb3-ci-manifest.json` (the suite joins the host-free
`tinf-instruments` leg, 51 → 52, with the M6 parity reason recorded in the leg's `why`) and the
pinned parity evidence + its pin in `scripts/test-catalog.test.mjs` (union 80 → 83: the two
#823/#822 drift files that had never been re-recorded, plus this suite; nothing removed,
`missing=none`, `problems=0`).

## 3. Alpha.6 opt-in gap — decision

**Decision: option (b), recorded absence.** The installer writes **neither** `alpha6ReviewRouting`
nor `alpha6WakeIntentPath`. The blueprint's `reviewRouting` block is a declaration only. The
installer, the preflight (warning `ALPHA6_OPT_IN_ABSENT`) and `docs/TRIAL-GUIDE.md` all state loudly
that **Officer approvals are NOT available in this trial** (#825 Officer provisioning, #829 deny
surface). We did **not** claim the approval path works; nothing in this round exercised it.

Justification: enabling a half-provisioned review path would turn a visible "not available" into a
silent no-op, and #825/#829 are still open. A declared absence is testable (the preflight asserts the
warning) and cannot be mistaken for a working feature.

## 4. Evidence — the negative control (the point of the fix)

Reproduce (stock shape = the generated layer minus exactly the `insert:` block):

```
node scripts/trial-profile-preflight.mjs \
  --profile .artifacts/r134-impl/stock-shape.cordis.patch.yml \
  --bundle  .artifacts/r134-impl/home/profiles/web/node_modules/dsh-agent-team \
  --host-root .
```

`04-negative-control-preflight.log` — **exit 1**:

```
TRIAL-PROFILE-PREFLIGHT: FAIL (1 missing ancestor provider(s))
  - MISSING_ANCESTOR_PROVIDER service 'terminals' required by preset 'a5sf-governed-member' row 'tool-bash-persistent' (@deepseek-ai/dsh-tool-bash-persistent) has NO ancestor-scope provider; provider '@deepseek-ai/dsh-terminal'.
    add to the profile layer (root scope, before the team row):
      - insert:
          - id: terminal
            name: '@deepseek-ai/dsh-terminal'
WARNING ALPHA6_OPT_IN_ABSENT: Alpha.6 review routing is DISABLED (...)
```

The fixed layer is `05-preflight-positive.log` — **exit 0**, `PASS (41 row/service pairs)`.

`03-preflight-unit-tests.log` — 4/4 pass. The negative-control case is the one that would have
caught the shipped `.5` defect at install time instead of at Member activation.

## 5. Live end-to-end proof (real host, isolated DSH_HOME, port 3182)

Driver: `.artifacts/r134-impl/e2e-driver.mjs` (untracked scratch); transcript
`e2e/transcript.json`; host log `e2e/host.log` (token redacted); mock model requests
`e2e/mock-requests.json`; full log `e2e/run.log`.

- host booted on `http://127.0.0.1:3182`, `/team-remote` **MOUNTED**;
- `catalog.list` → `trial-team`; `catalog.get(trial-team)` parses at **schemaVersion 5**;
- ordinary source session → `handoff.prepare` → `handoff.create` materialized the live Leader root
  (`session-handoff-27661e4cfa89c36905e7cd04a3a983ac86703c95`);
- `team_create_member` → tool/result with **no `ACTIVATION_*` failure** and a real child session
  artifact `session-team-child-29c33f74ac2af6361b1b416321a4b234`; `team.getProjection` reports
  **memberCount 2** (`inst-0hf420z0f0kd`, template `worker`);
- the Member's **real `write` call succeeded** and landed the sentinel file on disk inside the
  Member workspace (`.../trial-workspaces/<...>/r134-sentinel-*.txt`);
- a second delegation asked the Member to run `bash`; that call was **refused by declaration**
  (`ADMISSION_EXECUTION_UNAUTHORIZED`) — measured, not a pass, see §8;
- 22/22 `CHECK PASS`, `E2E PASSED`; host stopped; listeners proven gone (§7).

Excerpt (`e2e/run.log`):

```
CHECK PASS team_create_member produced a tool/result (no ACTIVATION_* failure)
CHECK PASS member child session artifact exists (a real DSH session) :: session-team-child-29c33f74ac2af6361b1b416321a4b234
CHECK PASS the real write tool call succeeded (no terminal / activation error)
CHECK PASS the write landed on disk inside the Member workspace with the sentinel
CHECK PASS the Member bash call is refused by declaration (ADMISSION_EXECUTION_UNAUTHORIZED, measured)
CHECK PASS team.getProjection reports at least one Member :: {"status":200,"memberCount":2}
```

## 6. UI HTTP evidence (browser screenshot BLOCKED — see §9)

Isolated instance on port 3186, `06-ui-http-evidence.log`:

```
GET /?token=<redacted> -> 303 (redirect: ./)
cookie exchanged: dsh-auth-…=<redacted>
GET / -> 200 content-type=text/html; charset=utf-8  html bytes=35018; has __DSH_BOOT__=true
POST /team-remote/catalog.list -> 200 trial-team, schemaVersion 5, migrationState current
POST /team-remote/team.listRoots (contract v3) -> 200 live handoff roots
POST /team-remote/team.getProjection (contract v2) -> 200 members=2 [inst-0hf420z0f0kd worker]
```

## 7. Listener discipline

Every host was stopped before the next step. Final proof `09-listeners-final.log`: **no** listener
in the `318x` band or `13000–13049`; the pre-existing stable dev instance on `:3080` is untouched.
All `DSH_HOME` values live inside the worktree (`.artifacts/r134-impl/home`, `.dsh-trial-*`); the
real `~/.dsh` was never written.

## 8. Gates (all run at the final evidence head unless noted)

| Gate | Command | Result |
| --- | --- | --- |
| cut-closure | `node scripts/ute-cut-closure.mjs --check` | **pass** `deleted=148 references=3 prodRefs=0 cut=cut(0/148) findings=0`, exit 0 |
| P0 assets | `node scripts/ute-p0-assets.mjs --check` | **pass** `modules=37 files=180 lines=69512 cut=cut(148/148) findings=0`, exit 0 |
| test catalog | `node scripts/test-catalog.mjs --max-uncollected 41 --max-excluded 7` | **pass** `tests=796 digest=sha256:f32ea3f1… refused=0 findings=0`, exit 0 (uncollected 38, excluded 14 — unchanged population) |
| catalog parity unit | `node --test scripts/test-catalog.test.mjs` | **pass** 28/28, exit 0 (union digest re-recorded deliberately) |
| gen Team presets | `node scripts/gen-team-presets.mjs --check` | **ok**, exit 0 (presets not regenerated) |
| ute-vnext-a1 leg | `node scripts/dispatch-tests.mjs --run --leg ute-vnext-a1` | **pass** 289 tests, 288 pass, 0 fail, 1 source-declared skip, exit 0 |
| docs-sync | `node scripts/docs-sync.mjs --check` | **pass** `docs=196 notes=4 plans=152 findings=0 blocking=0 contracts=20`, exit 0 |
| ci-pr-gate (full) | `PATH=<pinned-pnpm shim> node scripts/ci-pr-gate.mjs --full --census-captures 2` | **pass** `pass=10 fail=0 refused=0 legs=10 seconds=385.6`, exit 0 |
| pr-settlement-gate | `GH_TOKEN=$(gh auth token) node scripts/pr-settlement-gate.mjs --pr 822 --repo ArmourPiercer1/dsh-agent-team --expected-head <head>` | see the dated settlement comment on PR #822 |

### 8.1 Environment shim used by the full gate (not a product change)

`ci-pr-gate --full` invokes bare `pnpm` in child processes. This session's `pnpm` is 11.28.5 under
corepack while `package.json` pins `packageManager: pnpm@11.7.0`, and the default store/cache under
`$HOME` are not writable inside this workspace-write sandbox. The full run therefore used an
untracked shim (`.artifacts/r134-impl/bin/pnpm`) that execs `corepack pnpm@11.7.0` with
`pnpm_config_store_dir`/`pnpm_config_cache_dir` inside the worktree and `CI=true`. The first two
attempts failed only on that environment (corepack version refusal, then
`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`); the recorded run is the third and is green. No
repository file, lockfile, or CI configuration was changed for this.

## 9. UNVERIFIED / BLOCKED (stated as such)

- **Browser screenshot: NOT CAPTURED.** The environment has no usable browser runtime:
  `browser_session start` → `bsk CLI ("bsk") was not found`; no system Chrome/Chromium/Firefox;
  a locally installed Playwright Chromium 131 `headless_shell` launches but `newPage()` fails
  (`Target page, context or browser has been closed`) and `--dump-dom`/`--screenshot` hang even with
  `--no-sandbox --single-process --no-zygote`. Evidence: `07-browser-screenshot-blocked.txt`.
  The GUI was therefore verified **over HTTP** (§6), not visually.
- Officer review routing / approvals: **UNVERIFIED and unavailable by decision** (§3).
- Member **bash execution**: measured **refused** (`ADMISSION_EXECUTION_UNAUTHORIZED`) because
  `docs/trial/trial-team.v5.yaml` declares no `toolBindings[]`. Deliberately out of #827 scope;
  remedy: declare `dsh.subprocess/bash` allow + `confined-subprocess`. "Member can do work" is
  proven by the real `write` call, not by bash.

## 10. UNFIXED (explicitly out of scope, left open)

- **#825** Officer provisioning — Officer approvals still unavailable.
- **#826** restart degradation of the trial Host.
- **#828** relative-locator `LANE_DENY` (deny lane cannot match a relative locator).
- **#829** deny-surface chicken-and-egg.
- **#824** initial GUI work.
- Member bash execution refused (see §9) — a blueprint `toolBindings[]` decision, not #827.

## 11. Reproduce from scratch

```
# 1. install the plugin from this worktree into an isolated DSH_HOME, then the fixed installer
DSH_HOME=$PWD/.artifacts/r134-impl/home docs/trial/install-trial-profile.sh

# 2. install-time invariant (must PASS; the stock shape must FAIL, exit 1)
node scripts/trial-profile-preflight.mjs --profile <layer> --bundle <bundle-dir> --host-root .

# 3. unit + catalog gates
node --test scripts/trial-profile-preflight.test.mjs
node scripts/test-catalog.mjs --max-uncollected 41 --max-excluded 7

# 4. live E2E (mock model, own port; writes go to .artifacts only)
node .artifacts/r134-impl/e2e-driver.mjs
```
