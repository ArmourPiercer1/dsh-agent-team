# 0.2.3-alpha.3 host provisioning (round 129)

> **STATUS since round 130 (owner ruling 2026-11-29): MEASUREMENT-ONLY.** This provisioning is
> kept and reproducible, but `0.2.3-alpha.3` is **not** in the declared compatibility surface
> (`package.json`: `0.2.0-rc.2 || 0.2.2-rc.5`). The real evaluators now refuse it by declaration
> (see `dev/agent-workflow/evidence/r130-trial/truth-table.txt`). Nothing in this directory is
> retracted; nothing here is a support claim.

Pinned generation: `0.2.3-alpha.3` @ `841f76d3c51966375ebed9b25512ebce4ac02079`
(tag `dsh-v0.2.3-alpha.3`, upstream `https://github.com/deepseek-ai/deepseek-harness.git`).
The pin is recorded ONCE in `tests/paths.mjs` (`ALPHA_HOST`); the tree is gitignored and
never edited. `next` (0.2.2-rc.5) and the rc.2 baseline are untouched.

## Reproducible recipe

```bash
# 1. pristine tree at the tag (gitignored; no local commits, no upstream patch)
git clone --branch dsh-v0.2.3-alpha.3 --depth 1 \
  https://github.com/deepseek-ai/deepseek-harness.git tests/deepseek-harness-alpha

# 2. materialize the host's own build inputs + native assets into the tree
node scripts/provision-next-host.mjs --host alpha --materialize
node scripts/provision-next-host.mjs --host alpha --assets

# 3. verify HEAD, version, and the native asset digests (fail-closed)
node scripts/provision-next-host.mjs --host alpha --verify
```

Observed verify line (round 129):

```
NEXT-HOST-VERIFIED host=alpha head=841f76d3c51966375ebed9b25512ebce4ac02079 version=0.2.3-alpha.3 assets=bin/glibc/system.node:54a9c25c…:17360:0o755|bin/landlock-run:a752bc72…:38552:0o755
```

Build of the host tree itself (its own pnpm, its own lockfile, `--frozen-lockfile`,
`DSH_CLIENT_COMMIT_HASH=841f76d3c5`): `ALPHA-BUILD-OK`; the host's own `run-gates`
suite reported `10 passed`.

## Tree / port / home partition

| generation | tree | port band | `DSH_HOME` suffix |
| --- | --- | --- | --- |
| legacy 0.2.0-rc.2 | repo `node_modules` + `tests/deepseek-harness-test-use` | 3181–3199 (shared 3180–3199) | none |
| next 0.2.2-rc.5 | `tests/deepseek-harness-next` | 13000–13049 | `-next` |
| alpha 0.2.3-alpha.3 | `tests/deepseek-harness-alpha` | 13100–13149 | `-alpha` |

`TEST_PORT_RANGES` = `[3180,3199] [3491,3500] [13000,13099] [13100,13199]`; the bands are
asserted disjoint by `tests/next-host/host-next-lib.mjs#assertGenerationBandsDisjoint`.
