[dated settlement, 2026-12-03T05:10:00Z]

Settlement for the branch HEAD at posting time (round 129 — **adapt the plugin to the latest DSH**). Branch `vnext/a1-cut`, PR #822 **stays DRAFT** — no merge, no ready flip, no force-push, no non-topic push, no upstream source patched (**CORE PATCH BUDGET = 0**). Port `:3080` and its DSH_HOME were never touched. `v0.3.0-trial.1` was not moved.

## 1. What the owner asked, and what exists now

The registry says `latest`/`next` = `0.2.2-rc.5` and `alpha` = **`0.2.3-alpha.3`** (the newest). This round adds alpha.3 as a **THIRD pinned generation** while both older pins keep working: `0.2.0-rc.2` @ `639ed01539`, `0.2.2-rc.5` @ `9c2670d3bc`, `0.2.3-alpha.3` @ `841f76d3c5` (`dsh-v0.2.3-alpha.3`). The pin lives in exactly one place (`tests/paths.mjs#ALPHA_HOST`); the ONE selector (`tests/next-host/host-select.mjs`) gained `TEAM_TEST_HOST=alpha`, and Node and Vite share `createHostResolver`. Port band 13100–13149; home suffix `-alpha`; the version guard proves `0.2.3-alpha.3` on both the Node and the Vite path.

The tree is cloned pristine and gitignored (`tests/deepseek-harness-alpha`, detached at the tag, built), never edited; recipe + ten provisioning checks: `dev/agent-workflow/evidence/host-alpha-round129/PROVISIONING.md`.

## 2. Drift — 21 measured rows, 8 product changes, zero by version sniffing

Every row was read from the alpha tree, then adapted by **public capability detection only** (no `package.json`/semver reads, no removed-API emulation, no `try { alpha } catch { rc }` fallback). `dev/agent-workflow/evidence/host-alpha-round129/DRIFT-TABLE.md` has the full table and file:line evidence; the product changes:

1. **tools dispatch**: `setExecutor`/`selectExecutor` and `packages/core/tool-executor-native` are gone → `tools.setRoot(registry)`, `tools.getAll(scope)`, `ToolRegistryUnavailableError` (`TOOL_REGISTRY_UNAVAILABLE`), registry package `@deepseek-ai/dsh-tool-registry-native`. Capability probe lives in `tool-executor-mount.mjs`; no-dispatch still refuses typed.
2. **tool-name projection**: `tools.schemas(scope)` gone → `toolSurfaceNames()` reads `getAll(scope)` and refuses typed when neither surface exists (`tool-surface.mjs`).
3. **root context**: plain `ctx.root` gone → `Symbol.for('cordis.root')` (`context-root.mjs`), used for per-root registries and receivers.
4. **service receiver**: the `tools` object is now reached via `ctx.get('tools')` and must be a real receiver (`this.read` is used internally) — the router forwards on the owning service instead of a Proxy.
5. **composition patcher**: `applyEntryPatches` now answers `{ data, index }`, not `EntryOptions[]` — `manifest.ts` accepts both shapes and refuses anything else with a typed `TypeError`.
6. **fs provider**: adds `writeBytes(...)`; admitted through the SAME confinement as `writeText` (`fs.ts`, base64 evidence, `WRITE_METHODS`).
7. **web routes**: named routes default to `auth: 'required'`; the seven `/__p6t6/*` harness routes now declare `auth: 'anonymous'` (this was the cause of the d2 401, not a product regression).
8. **test worlds/host prompt**: `SystemPrompt` and `sandboxPolicy` declare `static inject = ['sessionProjections']`; a world that mounts either must provide the projection service first or the whole `tools` surface silently disappears. `hostSystemPromptPlugin()` composes it once per root; duplicate provides throw.

**Reported, not emulated — one host absence**: alpha `tools.restrict` validates only `allow` names; `deny` accepts any name by contract. The Team adapter's fail-closed arm therefore measures the host capability (`s2HostValidatesDeny`) and on alpha proves the unknown name masks nothing instead of asserting a rejection the host does not perform (`issue2-real-preset-restriction.test.ts`, S2).

## 3. Measured matrices — all three hosts

| population | rc.2 | rc.5 | alpha.3 |
| --- | --- | --- | --- |
| runtime + testkit (18 files) | **18 / 190 pass** | **18 / 190 pass** | **18 / 190 pass** |
| client (26 files) | **26 / 346 pass** | **26 / 346 pass** | **26 / 346 pass** |
| `ute-vnext-a1` dispatch leg (8 files, `TEAM_TEST_HOST=alpha` for the alpha run) | **273 pass / 0 fail / exit 0** | **273 pass / 0 fail / exit 0** | **273 pass / 0 fail / exit 0** |
| real-host driver | d2 on rc.5 (previous rounds) | d2 on rc.5 | **d2 `--boots 2` → PASS 2/2, agreeing pair=true, exit 0** |

All three dispatch runs produced the same set digest; the 20-row red appendix (each red classified product-incompatibility / rc.5-shaped test / host absence / environment) is in `MEASUREMENTS.md`. No assertion was weakened, no test skipped, no timeout widened to get here. The three pre-existing client reds of round 118 are gone on the old hosts too.

## 4. Compatibility declaration + truth table

Root `package.json` version **`0.3.0-trial.2`**; `engines.dsh` and all 18 `@deepseek-ai/dsh*` peer entries are byte-identical:

```
0.2.0-rc.2 || 0.2.2-rc.5 || 0.2.3-alpha.3
```

The truth table was computed with the **real evaluators of all three pinned hosts** (`r129-trial/08-truth-table.json`): the shipped declaration admits exactly the three pinned versions and rejects `0.2.1`, `0.2.2`, `0.2.3-alpha.4` on every evaluator. Round 128's requirement that the enumeration stay byte-identical across `engines` and every peer is enforced by the existing checker and still green.

## 5. Trial tag and install, through the rc.5 CLI, in isolation

- Annotated tag **`v0.3.0-trial.2`** on `173cce43dc576a8f53213785f906f8adfb66b0cf` (tag object `cbf9022543…`, remote peel agrees); `v0.3.0-trial.1` untouched at `c11ac09a3c…`.
- Owner command through the **rc.5 CLI**, fresh `DSH_HOME` inside the workspace (`.artifacts/trial129-home`):
  `node tests/deepseek-harness-next/apps/cli/lib/bin.js plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.2` → **exit 0** (27.8 s), no compatibility refusal; the lock resolves to `codeload…/tar.gz/173cce43dc…` = **tag peel**.
- `--dump-config`: both Team bundle rows composed (`dsh-agent-team/host`, `dsh-agent-team/web-transport`), stderr empty.
- Boot smoke on **3185**: `/` 401, 2 bundled team skills registered, `/team-remote` MOUNTED, SIGTERM → exit 0, process gone.
- `plugin remove dsh-agent-team` → dependency gone, bundles back to `["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app"]`, 0 Team rows in `--dump-config`, and the host still boots.

Evidence: `dev/agent-workflow/evidence/r129-trial/` (`00`–`08`, including the gate log and the truth table).

## 6. Gates (this tree, this HEAD)

`ci-pr-gate --full --census-captures 2` → **`DSH-CI-VERDICT pass pass=10 fail=0 skip=0 legs=10 refused=0`** (census captured twice, identical identity sets; the census count line still prints the historical `626/7936` baseline vs `601/7447` captured — counts are context, the identity set is the verdict, and it matches). Plus: `test-catalog --max-uncollected 41 --max-excluded 7` findings=0 (790 tests, 38 uncollected, 14 excluded); `ute-cut-closure --check` pass; `ute-p0-assets --check` pass; `docs-sync --check` 194 docs findings=0; `place-dist-glue` 38 byte-identical placements; `eb3-ci-required` pass workflows=11; bound vitest `ci-integration` PASS 15 files / 238 tests; UTE G1 argv 89/89; `eb3-run-manifest` pass records=765 findings=0; `pnpm build` exit 0; `pnpm typecheck` clean.

`check-install-manifest` stays at its **11 pre-existing, base-equal audit issues** (computed-specifier rejections in committed dist; lock leg PASS) — reported, not claimed green.

Two environment repairs made during the gate runs, disclosed because they changed the tree, not the product: a crashed earlier `a4p7` leg had left `packages/client/dist` held aside (so the client build appeared to emit nothing) — restored and rebuilt; and the p4t6 scanned-file ledger needed one booking for the four new capability modules (`round129alpha3capability.json`, measured 1325 → 1329 before booking). A stale untracked `dist.held-by-7-6-gate` caused six lint identities on the first run; removed.

## 7. Deliberately not adapted (stated, not hidden)

- `scripts/candidate-acceptance-gate.mjs` still enumerates `HOSTS = ['legacy','next']`; the version-gate receipts remain two-generation. Extending them to alpha.3 is a release-gate decision, not a host-compat one.
- `check-install-manifest`'s 11 baseline findings are untouched.
- Alpha's `deny`-name validation is a host absence (above), not emulated.
- B-ladder's one declared non-run per host stays declared.
- Not measured: a full Member turn with a real model credential on alpha, MCP/subagent end-to-end on alpha, macOS/Windows governed tier.

PR #822 remains DRAFT; nothing merged, released or deployed; no existing tag moved.
