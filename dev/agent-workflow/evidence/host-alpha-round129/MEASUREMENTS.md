# Round 129 — measured matrices on the three pinned hosts

Every number below was produced at THIS worktree (`vnext/a1-cut`) with the guard proving the
generation that actually answered. `TEAM_TEST_HOST` selects the pin from `tests/paths.mjs`; the
vitest legs run from the worktree root (`vitest.config.ts` → `createHostVitePlugin`) so a `.ts`
suite resolves the selected host's modules (running the same suite from `packages/runtime` grades
rc.2 silently — that mistake is recorded in the red appendix).

Pins: legacy `0.2.0-rc.2 @ 639ed01539`, next `0.2.2-rc.5 @ 9c2670d3bc` (tag `dsh-v0.2.2-rc.5`),
alpha `0.2.3-alpha.3 @ 841f76d3c5` (tag `dsh-v0.2.3-alpha.3`, tree `tests/deepseek-harness-alpha`).
Provisioning and the alpha build receipt: `PROVISIONING.md` in this directory.

## 1. The 44-file host-importing population (round-121 file list, unchanged)

`dev/agent-workflow/evidence/ute-a1/round122/population-files.txt` — 18 `packages/runtime|testkit`
suites + 26 `packages/client` suites.

| population | rc.2 | rc.5 | **alpha.3** | delta vs round 121 |
| --- | --- | --- | --- | --- |
| 18 runtime+testkit suites | **18 files / 190 of 190** | **18 files / 190 of 190** | **18 files / 190 of 190** | +1 test per host (190 vs 189): the S2 host-capability probe arm |
| 26 client suites | **26 files / 346 of 346** | **26 files / 346 of 346** | **26 files / 346 of 346** | the 3 round-118 pre-existing client reds are GONE on both old hosts (346/346, not 343/346) |
| **44 total** | **44 files / 536 of 536** | **44 files / 536 of 536** | **44 files / 536 of 536** | round 121 was 42 files / 532 of 535 on both hosts |

Commands (one invocation per runner per host; logs `.artifacts/tmp/r129/pop-{legacy,next,alpha}-final.log`
and `pop-client-{legacy,next,alpha}-final.log`):

```
# runtime + testkit — root config (THE runner: the package config does not alias hosts)
TEAM_TEST_HOST=<legacy|next|alpha> [A5SF_REQUIRE_PINNED_HOST=1] \
  node node_modules/vitest/vitest.mjs run \
  $(grep -E '^packages/(runtime|testkit)' dev/agent-workflow/evidence/ute-a1/round122/population-files.txt | tr '\n' ' ')

# client — package config (jsdom)
cd packages/client && TEAM_TEST_HOST=<legacy|next|alpha> \
  node ../../node_modules/vitest/vitest.mjs run \
  $(grep '^packages/client' ../../dev/agent-workflow/evidence/ute-a1/round122/population-files.txt | sed 's|^packages/client/||' | tr '\n' ' ')
```

Every run printed `HOST-VERSION-GUARD ok host=<host> resolved=<version> pin=<version>
tree=tests/deepseek-harness-<…>` once per worker (alpha: `resolved=0.2.3-alpha.3`).

## 2. The `ute-vnext-a1` dispatch leg (8 files)

`node scripts/dispatch-tests.mjs --run --leg ute-vnext-a1` under each generation:

| host | result | token |
| --- | --- | --- |
| rc.2 | **273 pass / 0 fail / exit 0** | `DSH-TEST-DISPATCH mode=run leg=ute-vnext-a1 suites=8 files=8 exit=0 set=sha256:0b087a6a…` |
| rc.5 | **273 pass / 0 fail / exit 0** | same token, same set digest |
| **alpha.3** | **273 pass / 0 fail / exit 0** | same token, same set digest |

The set digest is identical on all three hosts because the leg is the same eight files; what the
pin changes is the modules behind them. Logs: `.artifacts/tmp/r129/leg-{legacy,next,alpha}-3.log`.

## 3. Real-host driver on alpha (d2, `--boots 2`)

```
TEAM_TEST_HOST=alpha A5SF_REQUIRE_PINNED_HOST=1 \
  node tests/world-factory/drivers/d-boot-feasibility/run-boot-d2.mjs --boots 2
```

`RESULT PASS (2/2 boots; agreeing pair=true)`, exit 0, 2026-12-03T04:04–04:08Z, booted port 13100
(alpha band), `hostSha=841f76d3c5…`, four judges agreeing on both boots
(`d2:multi-member-concurrency`, `d2:revocation`, `d2:stop`, `d2:remote-delivery`). Evidence:
`dev/agent-workflow/evidence/d-boot-feasibility/d2/` (`agreement.json`, `runs/boot01-02/`,
`driver/logs/u5u5a5sfdev1-20261203T04-04-27Z-alpha/`).

The first two alpha attempts are kept as the diagnosis: the host booted (six healthy boots) but the
driver's cookie-less `/__p6t6/health` probe got 401 because alpha.3 gave named routes a
default-required authentication rule; the route now declares `auth: 'anonymous'` (drift row 18).
Archive: `d2/archive/2026-12-03T03-51-55-361Z` (pre-fix) vs `…04-04-27-691Z` (passing run).

## 4. Bound vitest leg and the static gates (at this tree)

| gate | result |
| --- | --- |
| `eb3-security-run --layer ci-integration --list-file tests/checks/eb3-ute-migrated-suites.txt --timeout 30000` | `EB3-LAYER layer=ci-integration verdict=PASS suites=15 files=15 describes=76 passed=238 failed=0 clock_ms=30000` |
| `test-catalog --max-uncollected 41 --max-excluded 7` | `tests=790 … uncollected=38 by runner: node=149 none=7 vitest=634` digest `sha256:a6721541…` refused=0 findings=0 (inside the caps) |
| `ute-cut-closure --check` | `pass deleted=148 references=3 prodRefs=0 distResiduals=0 cut=cut(0/148) dupNames=0 retiredSurfaces=12 placements=self findings=0` |
| `ute-p0-assets --check` | `pass modules=37 files=180 lines=69512 delete=146 replace=2 keep=32 wave1=146 wave2=0 cut=cut(148/148) findings=0` |
| `docs-sync --check` | `docs=194 notes=4 plans=152(0 declaring) findings=0 blocking=0 contracts=20 pairs compared`; authority pointer `as20261109r1` verified |
| `place-dist-glue` | `done (38 placement(s))` byte-identical (two new modules: `context-root.mjs`, `tool-surface.mjs`) |
| `eb3-ci-required` | `pass workflows=11 findings=0` |
| `eb3-run-manifest` | `pass records=765 strict=0 incomplete=11 findings=0` |
| UTE G1 argv (the census 9-file argv) | see §5 |
| `ci-pr-gate --full --census-captures 2` | see the settlement comment |
| `check-install-manifest` | **11 pre-existing audit issues** at this tree, byte-identical to the HEAD baseline (the `new URL()`/computed-`import()` sites in `a5sf-web-transport`, `a5sf-realm-row`, `tool-executor-mount`, `member-execution`, `realm-lane`, `web.js`); NOT a round-129 regression |

## 5. UTE G1 argv

The census argv (9 files, `census-runtime.yml`) must run under the **legacy** default: under
`TEAM_TEST_HOST=next` it is 82/89 with the 7 retired-shadow controls red — a recorded, expected red
that this gate's own README calls out; it is not used as the gate. Under the gate's arm:

- `node --test --test-force-exit --test-timeout=480000 --test-reporter=spec <9 files>` → **89/89
  pass**, exit 0 (log `.artifacts/tmp/r129/g1-argv-legacy.log`).

## 6. Red classification appendix (every red measured this round)

| # | red (file:line / token) | class | resolution |
| ---: | --- | --- | --- |
| 1 | `vnext-b-probe-ladder` ADM-63… `createGovernedPtyTerminalFace needs the deployment sandbox policy service` (`terminal-pty.ts:346` via `install.ts:609`) on **legacy and next** | **rc.5-shaped test** (the suite assumed the host sandbox policy mounts without its declared `sessionProjections` inject) | capability-gated composition: mount `@deepseek-ai/dsh-session-projection` when `SandboxPolicyService.inject` declares it and nothing provided it (`vnext-b-probe-ladder.test.mjs`). 17/17 on all three hosts. |
| 2 | same refusal in `vnext-fs-slice` SLICE-33 on legacy/next | rc.5-shaped test | same gate before `SandboxPolicyService` in `vnext-fs-slice.test.mjs`. |
| 3 | `vnext-fs-slice` alpha `DEFINITION_MISSING — read/write/edit did not resolve after the mount` | **product incompatibility** (`provideWorkingDirectoryDouble` gated `HOST_MODE === 'next'`, so alpha `tool-fs` deferred) | predicate `!== 'legacy'` in the test double; no product change. |
| 4 | `vnext-fs-slice` alpha `root.get('tools').schemas is not a function` | product incompatibility (host removed `schemas`) | test helper uses `toolSurfaceNames`; product already adapted (drift row 4). |
| 5 | `vnext-fs-slice` SLICE-31/32 alpha `web_fetch did not resolve after the mount` | product incompatibility (alpha `tool-web` requires `agents`) | test world provides the `agents` double + `model.current()`. |
| 6 | `vnext-fs-slice` SLICE-35 alpha: `writeBytes — on a newer host those calls reach the real backend` | **REAL product incompatibility** (`packages/runtime/team-services/src/fs.ts` had no `writeBytes` admission) | product fix: confined `writeBytes` with the same evidence/confinement, `WRITE_METHODS` updated (drift row 20). 42/42 on all hosts. |
| 7 | `vnext-admission` ADM-96/97 `Invalid value used as weak map key` at alpha `mcp-client/lib/index.js:2860` | product incompatibility in the TEST double (alpha keys by `ctx[Symbol.for('cordis.root')]`) | fake ctx supplies the public root symbol; no product change. |
| 8 | `vnext-admission` ADM-96/97 then empty MCP surface | product incompatibility in the TEST double (alpha registers through `ctx.effect(function* …)`) | double runs sync generators and keeps yielded disposers. |
| 9 | `vnext-admission` ADM-100/101/102 `ToolRegistryUnavailableError` | product incompatibility in the WORLD wiring (executor mount gated to rc.5) | gates `!== 'legacy'`; ADM-140 asserts `testHostMode() !== 'legacy'`. 167/167 all hosts. |
| 10 | `a5sf-bl16-grep-realm` reds from `packages/runtime` config | **environment/wrong runner** (package config does not alias hosts → the suite graded rc.2 while claiming alpha) | run from the worktree root; recorded, not counted. |
| 11 | `a5sf-bl16` + `a5sf-subprocess-unconfined-realm` + `a5sf-service-install` + `issue2` alpha: `the agent context has no tools service` / deferred prompt | rc.5-shaped test (host `SystemPrompt` declares `sessionProjections` on alpha; a bare mount DEFERS, taking `tools` with it) | new `hostSystemPromptPlugin()` in `tests/world-factory/lib/a5sf-fs-contract-world.mjs`, mounted by the four suites; duplicate projection mounts removed. |
| 12 | `a5sf-service-install` `Cannot read properties of undefined (reading 'register')` | rc.5-shaped test (`ctx.tools` access vs `ctx.get('tools')`) | public accessor; no product change. |
| 13 | `issue2-real-preset-restriction` `ctx.tools.schemas is not a function` (`:148`) | product incompatibility (removed surface) | `toolSurfaceNames`; product already adapted. |
| 14 | `issue2` S2 alpha: no rejection for `no-such-tool` | **HOST ABSENCE** (alpha `tools.restrict` documents `deny` as accepting any name; only `allow` is validated — `packages/core/tools/src/index.ts:270-295`) | no public validator exists, so the Team adapter cannot restore the refusal without emulation. The S2 arm now asserts the MEASURED host capability: refusal + rollback where the host validates, documented harmless no-op otherwise, plus the unknown name masks NOTHING (surface equals the unrestricted sibling's). Reported, not hidden. |
| 15 | `a5sf-provider-composition` `rows is not iterable`, `team-spill-local-composition` `list is not iterable` at alpha `vendor/include/lib/index.js:252` | **REAL product incompatibility** (alpha `applyEntryPatches` returns `{data,index}`, not `EntryOptions[]`) | product `patchedTree()` in `manifest.ts` accepts both public shapes by value and throws typed otherwise; the spill test composes through the same adapter (drift row 17). |
| 16 | `u6-mcp-017-regression` 3 × `Invalid value used as weak map key` | product incompatibility in the TEST double | root symbol + generator `effect` in its own fake ctx. |
| 17 | d2 alpha `the World host never became healthy` (6 healthy boots) | **REAL product incompatibility** (alpha named routes default to auth `required`; the route declared nothing) | `auth: 'anonymous'` on the `/__p6t6/*` routes (drift row 18). Driver now PASS 2/2 agreeing. |
| 18 | d2 alpha pre-boot `world name must match <u5<line>-<UTC>>` | environment/test-infra (the world-name grammar only knew `-next`) | `HOME_RE` accepts the pinned `-alpha` suffix (`tests/world-factory/lib/world-factory.mjs`). |
| 19 | `legacy`/`next` dispatch runs producing a 0-byte log and no child for ~2 min | **environment** (transient shell/job artefact in this session; the identical command later ran in 31 s) | re-ran; green. No code change. |
| 20 | `check-install-manifest` 11 issues | pre-existing baseline | reported as baseline, not fixed (CORE PATCH BUDGET = 0 / out of scope). |

No assertion was weakened, no skip added, no timeout widened, no test retried to green. The one
conditional arm (row 14) branches on a MEASURED host capability and strengthens the alpha side with a
surface equality the old arm never asserted.

## 7. What remains unadapted (deliberate)

- `scripts/candidate-acceptance-gate.mjs` — `HOSTS = ['legacy','next']`. Its four drivers include
  d2, which this round proved on alpha; the gate's own host enumeration and `driverCommand` shape
  are receipt machinery for the candidate claim, out of this round's scope (CORE PATCH BUDGET = 0).
- `scripts/version-gate-verify.test.mjs` — two-generation receipt verification; it asserts the
  round-128 receipt surface, not host compatibility. Unchanged.
- `check-install-manifest`'s 11 audit findings — pre-existing at HEAD (the same list was produced
  from a stash probe of unmodified HEAD).
- Alpha `tools.restrict` deny validation (row 14) — host absence, no public seam.
- The B-ladder's one declared non-run rung is the same on all three hosts (17 pass + 1 declared).
