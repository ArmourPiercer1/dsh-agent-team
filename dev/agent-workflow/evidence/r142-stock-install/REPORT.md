# R142 — does the DOCUMENTED stock install work from zero, on the published cut?

**Date**: 2026-12-05 (local +08)
**Branch**: `vnext/a1-cut`
**Cut under test**: `v0.3.0-trial.13` (peels to `85e8939036c8b9cc284e233c4d3980e5cb985c09`)
**World**: `tests/homes/r142-fresh` — **did not exist before this round** (no prior boot, no prior profile)
**Host**: `0.2.0-rc.2` @ `639ed01539`
**Verdict**: the stock path **works end to end** (install → installer → boot) and the installed bytes are the
tag's bytes. `issue #831` did **not** reproduce. `issue #835` **did** — and is the stock default, not a break.
One **documentation defect** was found and corrected (the pnpm-store workaround in the guide did not work on
pnpm 11.x).

## 1. Why this round exists

Round 141 answered "does the product work when a real model drives it?" — but it did so on a world that had
already been installed and patched (`rsync` of rebuilt `dist`, disclosed in that report). That leaves the
question a first-time user actually asks: **if I follow the guide from zero, does it install and start?**
Issue #831 says it once did not (`SessionPersistenceNotFoundError: session "team-root" not found` on a fresh
home), so this is a claim that has to be re-measured on the cut the README points at, not assumed fixed.

## 2. Method (exactly the guide's order, no shortcuts)

1. `export DSH_HOME=<repo>/tests/homes/r142-fresh` (new empty dir), `echo "$DSH_HOME"` verified **not** `~/.dsh`;
2. `pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.13'`;
3. `bash docs/trial/install-trial-profile.sh` (governed profile layer + blueprint + Alpha.6 opt-in);
4. `pnpm dsh web --port 3183 --host 127.0.0.1 --no-open`;
5. read back `storages/team_domain.json`, the profile lockfile, and the **installed bundle's own `dist`**.

No source checkout is on the host path; no `rsync`, no repo build, no patch — what ran is what pnpm downloaded
from the tag.

## 3. Results, verbatim

### 3.1 install

```
Progress: resolved 7, reused 6, downloaded 1, added 7, done
Done in 28.2s using pnpm v11.7.0
+ dsh-agent-team github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.13
```

* `profiles/web/package.json` → `"dsh-agent-team": "github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.13"`,
  `dsh.profile.bundles = ["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app","dsh-agent-team"]`;
* `pnpm-lock.yaml` → `…/tar.gz/85e8939036c8b9cc284e233c4d3980e5cb985c09`
  (`pnpm-lock-excerpt.txt`), i.e. the tag's commit, matching `git rev-parse v0.3.0-trial.13^{commit}`;
* `profiles/web/node_modules/@deepseek-ai/` holds only `cosmokit`, `dsh-web-search-exa`, `schemastery` and
  **no `dsh-tools`** (the PD-37 failure mode stays absent).

### 3.2 installer

```
TRIAL-PROFILE-PREFLIGHT: PASS (41 row/service pairs, presets: a5sf-governed-member)
ALPHA6: opted in — wake-intent directory …/tests/homes/r142-fresh/centre/wake-intents
DSH-TRIAL-PREFLIGHT {"schema":"trial-profile-preflight/1","verdict":"PASS",…,"checkedRows":41,"missing":[],"warnings":[]}
TRIAL-PROFILE-WRITTEN
```

### 3.3 boot (fresh home)

```
dsh web: http://127.0.0.1:3183/?token=…
[dsh-agent-team] remote mount: MOUNTED channel=/team-remote
```

Listening on 3183; no `bootstrap FAILED`, no `SessionPersistenceNotFoundError` (`boot-3183.log`).

### 3.4 what the fresh boot wrote (issue #835)

`storages/team_domain.json` after that first boot, `tables.team_sessions` has exactly one row keyed
`team-root` (`durable-team-root.json`):

```json
{"blueprint":{"blueprintId":"trial-team","contentHash":"sha256:cd086d79…","revision":"2"},
 "createdAt":"2026-12-04T21:00:50.952Z",
 "defaultWorkspace":"…/tests/homes/r142-fresh/trial-workspace",
 "generation":3,"rootSessionId":"team-root","schemaVersion":1}
```

So the stock trial profile (`bootPhase: create-or-open`) creates the Trial Team **before the user asks for
one** — which is what issue #835 reports as "首次启动即自带一个用户没建过的团队". It is the documented
default (`create-or-open` resolving to `create` when no row exists), not corruption, and this round did not
test whether a stock install can be configured to create no boot team at all — so no claim either way.

### 3.5 the installed bundle carries round 141's fixes

`installed-dist-check.txt` — read from the **downloaded tarball's** `packages/runtime/dist`, not from the repo:

```
bundle_version=0.3.0-trial.13
guard_module=present
guard_reason_hits=1            # 'review-officer-already-live'
reviewer_activity_module=present
cold_drain_quiescent_hits=9
```

## 4. The documentation defect this round found (and fixed)

The guide told sandboxed users to point pnpm at a writable store with:

```bash
export pnpm_config_store_dir="$PWD/.pnpm-store-trial"
export pnpm_config_cache_dir="$PWD/.pnpm-cache-trial"
```

On pnpm **11.7.0** that does nothing: `pnpm store path` still resolves to
`~/.local/share/pnpm/store/v11`, and when that path is unwritable the install dies with

```
[ERR_SQLITE_ERROR] unable to open database file
pnpm: unable to open database file
```

Measured both arms (`pnpm-store-path.txt`):

| env | `pnpm store path` |
| --- | --- |
| `npm_config_store_dir=<repo>/.artifacts/r136-impl/pnpm-store`, `XDG_DATA_HOME` unset | `/home/armourpiercer/.local/share/pnpm/store/v11` |
| `XDG_DATA_HOME=<repo>/.artifacts/xdg-data` | `<repo>/.artifacts/xdg-data/pnpm/store/v11` |

The working form (used for the successful install above) is `XDG_DATA_HOME`; the guide's §3.1 now states the
correction, says the old lines are kept for contrast only, and marks the `store-dir` config alternative as
**not measured**.

## 5. What this round does NOT claim

* no UI claim: #832/#833/#834/#835 are experience defects and this round only measured boot state;
* no claim that `bootPhase: create` (or any other setting) suppresses the boot team — not tested;
* no `PRODUCT-PROVEN`, no release-gate movement; `release BLOCKED` unchanged;
* the trial world `tests/homes/r142-fresh` is a scratch home (gitignored), stopped after the measurement;
* `:3080` / `~/.dsh` untouched; the API key was not needed by any step here and was not put on argv.
