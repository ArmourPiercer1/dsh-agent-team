# World-tester brief (v0.3.0-trial.41 fleet, six worlds in parallel)

You are a **usage-side tester**, not a developer. One job: **use the product in a real world and break it**, then hand back where and how it broke, in a form someone can replay.

`.41` contains **exactly two** product changes over `.40`, both from issue **#839** and both about the same thing: a typed refusal the product already had was reaching you as the wrong code — or as no code at all.

**Change 1.** Three failure conditions on the `/team-remote` blueprint path used to arrive as the same outer code `MALFORMED_DTO`; they are now distinct.
**Change 2.** The two Blueprint **version** refusals (`BLUEPRINT_MIGRATION_REQUIRED` / `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`) were DOMAIN constants missing from the remote's closed backing vocabulary, so a retired-version blueprint answered `internal-error` with **no details at all**. They now reach you as themselves, with their machine details.

Everything else in `.40` is supposed to be unchanged.

| Condition (all on `/team-remote`) | `.40` wire code | `.41` expected wire code |
|---|---|---|
| request names a `blueprintId`/revision **not in the catalog** | `MALFORMED_DTO` (`details.reason="blueprint-not-found"`) | `TEAM_BLUEPRINT_NOT_FOUND` (same message `blueprint not found in catalog: <id>`, same `reason`) |
| a saved file under `blueprintDir` is present + readable but its YAML/schema is broken | `MALFORMED_DTO` + ` (source: <name>)` | `TEAM_BLUEPRINT_SOURCE_INVALID`, same message, and `details.cause.details` now **also** carries `domainCode: "MALFORMED_DTO"` + the parser's own keys (`path`, …) + `sourceName` |
| a frozen `blueprint_registry` row's stored text does not parse | `MALFORMED_DTO` | `TEAM_BLUEPRINT_SOURCE_INVALID` (source name `blueprint_registry:<id>@<rev>`) |
| saved file/dir that cannot be **READ** (EACCES, vanished, `.yaml` name is a directory) | `TEAM_BLUEPRINT_FILE_UNREADABLE` / `TEAM_BLUEPRINT_DIR_UNREADABLE` | **UNCHANGED — verify, do not assume** |
| well-formed doc whose `schemaVersion` is retired/never defined | `internal-error` ("internal error in remote handler"), real code **lost** | `BLUEPRINT_MIGRATION_REQUIRED` / `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` as the TOP-LEVEL `code`, with `blueprintId`/`schemaVersion`/`migrationState` under `details.cause.details`; version gate still runs **before** any parse |
| `catalog.list`'s `broken` marker on a `current` identity (R173/R168 contract) | marker present | **still present**, `migrationState` sane (the fix extended the marker's carrier check — this is the regression to catch) |

Two sentences to keep in your head: **a content code must not widen over I/O** (broken content = `SOURCE_INVALID`; unreadable bytes = `FILE_/DIR_UNREADABLE`; absent identity = `NOT_FOUND`), and **a new code must not swallow a malformed request** (bad grammar stays a grammar refusal).

Nothing below is a claim about the build: the tag `v0.3.0-trial.41` is provisioned later. Every expectation is phrased as **expected**; your evidence is the **actual bytes**.

---

## 1. Your world

Fill the placeholders from the table below; use only your own row.

| `$W` | `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/<WORLD>` |
|---|---|
| `<HOST>` | `rc2` = DSH 0.2.0-rc.2; `rc5` = DSH 0.2.2-rc.5 (the real-user host) |
| boot | `.artifacts/r169/boot-<WORLD>.sh` — **read it, never assemble your own boot command** (it selects the rc2 vs rc5 entry and the home/port/XDG for you) |
| blueprints | `$W/blueprints` (4 files: `r169-deny-officer.yaml`, `r169-deny-broad.yaml`, `r169-complex-perm.yaml`, `r169-legacy-plain.yaml`) |
| workspace | `$W/trial-workspace` (already registered; use this absolute path for `team.create`) |
| durable domain | `$W/storages/team_domain.json` (`tables.<name>.<key>` → JSON string) |
| sessions | `$W/sessions/` |
| provision logs | `.artifacts/r169/<WORLD>/` (`install.log`, `profile.log`, `blueprints.log`) + `.artifacts/r182/logs/provision-<WORLD>.log` |
| evidence | `.artifacts/r182/fleet/evidence/<WORLD>/` — **write only here** (plus `$W` and `$W/blueprints`, which are your world) |
| repo root | `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut` |

| world | host | port | | world | host | port |
|---|---|---|---|---|---|---|
| r182-w1 | rc5 | 13101 | | r182-w4 | rc2 | 3243 |
| r182-w2 | rc2 | 3241 | | r182-w5 | rc5 | 13105 |
| r182-w3 | rc5 | 13103 | | r182-w6 | rc2 | 3245 |

Worlds are independent; the brief is the same for all six. **Never touch another world's home, port or evidence dir.**

## 2. Iron laws (violating one voids your round)

1. **No repo source edits** (`packages/**`, `scripts/**`, `docs/**`, `.agents/**` read-only). No `git add/commit/push/tag/merge/checkout/stash`. You write: your `$W`, `$W/blueprints`, your evidence dir.
2. **Do not touch** `:3080`, `~/.dsh`, `~/.bsk`, other worlds, other ports. Do not install/upgrade/swap the DSH host.
3. **Redact**: `?token=`, `lt-v1-…`, API keys → `token=<redacted>`. Load secrets only via `set -a; . /home/armourpiercer/projects/dsh-agent-team/.env; set +a` (the boot script already does). **Never echo a token.**
4. **UNKNOWN / ENV_BLOCK / skipped never counts as PASS.** If you did not run it, write "not run, because X".
5. **Stop your host before you finish** — port back to `000` (`curl` 000 **and** `ss -ltnp | grep :<PORT>` empty).
6. **One bash call = one full boot → probe → shutdown.** Do not leave a host alive between two calls. Put the long flow in `$E/run-<n>.sh` and call it once.
7. **Proxy-unset law.** This machine carries a dead local proxy. Every shell that boots, curls or hits the network starts with:
   `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY`
   Otherwise a failure reads like a plugin bug and is not one.
8. After writing evidence: `grep -rE 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$E"` must return nothing except `token=<redacted>`.

## 3. Mechanics (copy-paste; change only `$WORLD`/`$PORT`)

### 3.1 Shell prelude

```bash
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r182-w1; HOST=rc5; PORT=13101
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"
```

### 3.2 Boot, token, login, ready

```bash
setsid bash "$BOOT" > "$E/host-raw.log" 2>&1 & PGID=$!
for i in $(seq 1 3000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host-raw.log" | head -1)
  [ -n "$URL" ] && break; sleep 0.02
done
TOKEN="${URL#*token=}"                       # never echo this
curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN"   # expect 200/303
# ready = /api/agentPresets/list answers 200 with the cookie (Bearer is 401 on rc2)
curl -s -b "$E/jar.txt" -o /dev/null -w 'ready=%{http_code}\n' -X POST "$BASE/api/agentPresets/list" \
  -H 'content-type: application/json' \
  -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}'
```

Do **not** assert readiness by grepping for `MOUNTED`; cookie+200 is the readiness fact. `/team-remote` can answer `405` in the first few hundred ms of boot (r181 saw it once) — SPA fallback, not Team. Wait, retry, record it.

### 3.3 The one remote-call helper

```bash
tm() { # $1 method  $2 params-json  $3 contract version  $4 outfile
  curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r182-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":${3:-1},\"params\":${2:-{\}}}}" \
    -o "$4" -w '%{http_code}'
}
```

Response body: `{"type":"server-response","rpcId":"…","result":{"ok":true,"value":{"data":…}}}` or `…,"result":{"ok":false,"error":{"code":"…","message":"…","details":{…}}}}`. Extraction (jq is present): `jq -c '{code:.result.error.code,msg:.result.error.message,details:.result.error.details}' "$E/x.json"`

Contract versions observed working in r181: `catalog.list`/`catalog.get` = 1, `team.create` = 2, `team.listRoots` = 4 (rc2) / 3 (rc5), `team.getProjection` = 6. If a version is rejected, try the neighbour and record which worked. An optional tested node driver sits at `.artifacts/r181/fleet/evidence/r181-w1/probe.mjs` (env `ORIGIN`+`TOKEN`, self-login, modes `list|read|create|get|call`); copy it into `$E` if you prefer it to curl.

### 3.4 Sessions: mint + attach

No separate "login" for a team: mint a **fresh** `rootSessionId` per call, `team.create` v2 attaches it to the registered workspace.

```bash
ROOT=$(node -p 'require("node:crypto").randomUUID()')
tm team.create "{\"rootSessionId\":\"$ROOT\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create.json"
```

- `workspace` must be the **absolute** `$W/trial-workspace` (it is in the world's workspace registry). Angle brackets or relative paths will fail for a reason that is not the probe's.
- **Never reuse a `rootSessionId`** across probes. A successful create **binds** it durably and a replay becomes a different test.
- Read the member set back with `team.getProjection` (`{"teamSessionId":"<root>"}`, v6) and the roots with `team.listRoots` (`{}`, v4/3).

### 3.5 Shutdown + port proof

```bash
kill -TERM -"$PGID" 2>/dev/null; for i in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done; kill -KILL -"$PGID" 2>/dev/null
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/"); [ "$c" = 000 ] && break; sleep 0.5; done
echo "port_after=$c"; ss -ltnp | grep ":$PORT " || echo 'ss clean'
```

Then `sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host-raw.log" > "$E/host.log"` and delete `host-raw.log`, `jar.txt`.

## 4. World-state hygiene (this round's probes mutate `blueprintDir`)

1. **The registry shadows the disk.** Once a `(blueprintId, revision)` is frozen by a successful `team.create`, the durable `blueprint_registry` row wins forever: breaking or deleting that file will **not** be observable through resolve. Therefore every disk-damage probe (F, G, H, I) uses **its own newly added file with a new `blueprintId`** — never one you created a team from.
2. Concretely: `r182-broken.yaml` (broken body), `r182-io.yaml` (good body), `r182-v99.yaml`, `r182-v2.yaml`. Copy a good blueprint and change **both** the `blueprintId:` line and the body — keeping a `r169-*` id trips `TEAM_BLUEPRINT_REVISION_DUPLICATE` and takes the whole listing down.
3. The catalog rescans the directory per request (no restart needed). If you see no change after adding/removing a file, restart and record that you had to.
4. `chmod` changes are **restored immediately** after the probe; leave `$W/blueprints` at `755` files / `755` dir.
5. A failing `team.create` must leave **no residue**: no `team_sessions` row for that root, no `member_instances`, no `operations` row with `phase: PREPARED`. Check it after every failing create.
6. Do the frozen-row probe (**F2**) **last**: it corrupts a real registry row and needs two extra boots.

## 5. Probes — A … L

Each probe: run it, then **paste the actual bytes**. "PASS" is a verdict about bytes you quote, never about intent.

### A — identity / boot
```bash
node -p "require('$W/profiles/web/node_modules/dsh-agent-team/package.json').version"   # expect 0.3.0-trial.41
grep -n 'github:ArmourPiercer1/dsh-agent-team#' "$WT/.artifacts/r169/$WORLD/install.log" | head -2    # expect #v0.3.0-trial.41
# "the installed bytes really are .41": these three greps are 0 on .40 and must be >=1 here
P="$W/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages"
grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/runtime/src/plugin/blueprint-authority.js"
grep -c 'TEAM_BLUEPRINT_NOT_FOUND'      "$P/runtime/src/plugin/blueprint-authority.js"
grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/remote/src/handlers/dispatch.js"
```
Also record `grep -nE 'registered .* bundled team skill|remote mount:' "$E/host.log"` and that the skill path resolves inside `$W/profiles/web/node_modules/dsh-agent-team` (**not** a repo symlink: `readlink -f`).
**PASS** = all of: version string, ≥1/≥1/≥1 greps, no `BOOT_FAILED`/`bootstrap FAILED` in the boot log, `catalog.list` 200.

### B — baseline create still works
1. `catalog.list` (v1): expect the four `r169-*` identities (plus any anchor identity the world registers — list every id you actually see) each `migrationState: "current"` with **no** `broken` field.
2. Create once from `r169-deny-officer` and once from `r169-legacy-plain` (Leader-only), each with a fresh root, via the §3.4 `tm team.create` shape.
3. After each: `team.getProjection` v6 → members; `team.listRoots` v4/3 → root present, `live:true`.
4. Durable: `$W/storages/team_domain.json` → `tables.operations` — every row's `phase` is `COMMITTED`, **zero** `PREPARED`; `team_sessions` gained exactly one row per create; members = Leader + Worker + Officer for deny-officer, Leader only for legacy-plain.
**PASS** = SUCCESS ×2, no `PREPARED`, member sets as stated. Any failure: copy the full error chain (outer code + `details.cause` chain).

### C — unknown `blueprintId` via `team.create`
```bash
ROOT=$(node -p 'require("node:crypto").randomUUID()')
tm team.create '{"rootSessionId":"'$ROOT'","blueprintId":"does-not-exist-xxx","blueprintRevision":1,"workspace":"'$W'/trial-workspace"}' 2 "$E/C-create-missing.json"
```
**Expected**: `result.error.code === "TEAM_BLUEPRINT_NOT_FOUND"` (**not** `MALFORMED_DTO`), `message` contains `blueprint not found in catalog: does-not-exist-xxx`, `details.reason === "domain-error"`, `details.cause.code === "TEAM_BLUEPRINT_NOT_FOUND"`, `details.cause.details.reason === "blueprint-not-found"`.
Also record: did the failed create leave a session/row/`PREPARED`? (expected: no.)
**PASS** = the code **and** the message, quoted. Still `MALFORMED_DTO` = FAIL — quote it, do not explain it away.

### D — unknown `blueprintId` via `catalog.get`
```bash
tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing.json"
tm catalog.list '{}' 1 "$E/D-list.json"
```
**Expected**: same `TEAM_BLUEPRINT_NOT_FOUND`; `catalog.list` 200 with no row for the bogus id (it takes no id argument — it is here only to prove discovery did not degrade).
**PASS** = `catalog.get` code is NOT_FOUND, `result.ok` is `false` (not a 500, not `internal-error`, no `nonJsonBody`).

### E — unknown revision vs unknown id
```bash
tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99.json"
ROOT=$(node -p 'require("node:crypto").randomUUID()')
tm team.create '{"rootSessionId":"'$ROOT'","blueprintId":"r169-deny-officer","blueprintRevision":99,"workspace":"'$W'/trial-workspace"}' 2 "$E/E-create-rev99.json"
```
**Expected** on both: `TEAM_BLUEPRINT_NOT_FOUND`, message `blueprint not found in catalog: r169-deny-officer`.
**Record explicitly** whether `details.cause.details.revision` is present. Source-level expectation: **absent** (the not-found bag is `{blueprintId, reason}`), `blueprintId` present — so absence is **not** a failure; say "captured, expected absent". A `revision` key that does appear gets captured and flagged `expectation wrong (ours)`.

### F — broken saved source (the `.41` core)
Setup (this is a **new** identity, so nothing shadows it):
```bash
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-broken.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-broken/' "$W/blueprints/r182-broken.yaml"
sed -i 's/kind: subtree, path: /kind: value, path: /; s/{kind: subtree/{kind: value/' "$W/blueprints/r182-broken.yaml"
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" | tail -1   # expect a refusal (proves the file is broken)
grep -n 'resource.kind\|blueprintId:' "$W/blueprints/r182-broken.yaml" | head -5
```
If the `sed` did not break anything (validator still ACCEPTED), break a `permissions.allow[]` entry by hand and record the exact edit. Keep the header lines (`schemaVersion`, `blueprintId`, `revision`) intact — the identity read must still work or the file leaves the listing. Then:
```bash
tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken.json"
ROOT=$(node -p 'require("node:crypto").randomUUID()')
tm team.create '{"rootSessionId":"'$ROOT'","blueprintId":"r182-broken","blueprintRevision":1,"workspace":"'$W'/trial-workspace"}' 2 "$E/F-create-broken.json"
```
**Expected** on both: `result.error.code === "TEAM_BLUEPRINT_SOURCE_INVALID"`; message ends with `(source: r182-broken.yaml)`; and **`details.cause.details`** carries `domainCode: "MALFORMED_DTO"`, `sourceName: "r182-broken.yaml"`, and a `path` starting `$.` (the wire nests the plugin's `detail` bag under `details.cause.details` — record all three keys, and record if any is missing).
Also record: no residue from the failed create.
**PASS** = SOURCE_INVALID on both, the three cause-details keys, message carries the source name, and no `internal-error` anywhere.

### G — the listing survives the broken file
With `r182-broken.yaml` in place (from F, same or new boot):
```bash
tm catalog.list '{}' 1 "$E/G-list.json"
```
**Expected**: 200 / `ok:true`; the `r182-broken` entry has `revisionStates[0].migrationState === "unreadable"` and a non-empty `broken` string — expected to be the **same sentence as F's message** (it includes `(source: r182-broken.yaml)` and the field path). The four `r169-*` identities stay `current`.
**Record** the exact `broken` text and every row's `migrationState`. `.40` produced the same marker text (carried by a `MALFORMED_DTO` contract error), so the listing bytes could look identical: this probe catches the regression where the marker **disappears** (carrier check not extended) or the identity is advertised `current` while unresolvable.
**PASS** = 200 + marker present + good identities `current`. `broken` absent on `r182-broken`, or `migrationState:"current"` on it, = FAIL.

### H — the I/O bright line (content code must not widen)
Setup a good, never-frozen identity:
```bash
cp "$W/blueprints/r169-legacy-plain.yaml" "$W/blueprints/r182-io.yaml"
sed -i 's/^blueprintId: r169-legacy-plain$/blueprintId: r182-io/' "$W/blueprints/r182-io.yaml"
tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H0-get-ok.json"     # expect 200/ok:true — prove it resolves BEFORE damage
```
**H1 — unreadable bytes (the pass-bearing check):**
```bash
chmod 000 "$W/blueprints/r182-io.yaml"
tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces.json"
tm catalog.list '{}' 1 "$E/H1-list-eacces.json"
chmod 644 "$W/blueprints/r182-io.yaml"
tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored.json"   # expect 200 again
```
**Expected**: `TEAM_BLUEPRINT_FILE_UNREADABLE` on the get — **not** `TEAM_BLUEPRINT_SOURCE_INVALID`. Also record what `catalog.list` does (source expectation: the identity scan reads the file, so the listing fails with the same `FILE_UNREADABLE` instead of showing a broken row — an observation, not this round's change).
**H2 — vanished / `.yaml` name is a directory (record-only):**
```bash
mv "$W/blueprints/r182-io.yaml" "$W/blueprints/r182-io.yaml.bak"
mkdir "$W/blueprints/r182-io.yaml" && touch "$W/blueprints/r182-io.yaml/keep"
tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H2-get-dirname.json"
tm catalog.list '{}' 1 "$E/H2-list.json"
rm -rf "$W/blueprints/r182-io.yaml"; mv "$W/blueprints/r182-io.yaml.bak" "$W/blueprints/r182-io.yaml"
```
Expected-from-source: the name no longer passes the candidate filter, so the identity **vanishes** and the answer is `TEAM_BLUEPRINT_NOT_FOUND`. That is the scan's semantics, **not** a widened content code and **not** a FAIL — mark it `expectation refined` in the report with the bytes. If you get `FILE_UNREADABLE` instead, say so (also fine).
**H3 — unreadable directory:**
```bash
chmod 000 "$W/blueprints"
tm catalog.list '{}' 1 "$E/H3-list-dir.json"
chmod 755 "$W/blueprints"
tm catalog.list '{}' 1 "$E/H3-list-restored.json"
```
**Expected**: `TEAM_BLUEPRINT_DIR_UNREADABLE` (not `SOURCE_INVALID`, not `internal-error`); after restore, 200 again.
**PASS (H)** = H1 gives `FILE_UNREADABLE` and H3 gives `DIR_UNREADABLE`; H2 recorded honestly.

### I — version gate ordering
Two extra files whose **body also has an illegal field**, to prove the gate runs before the parse:
```bash
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v99.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v99/; s/^schemaVersion: 5$/schemaVersion: 99/' "$W/blueprints/r182-v99.yaml"
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v2.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v2/; s/^schemaVersion: 5$/schemaVersion: 2/' "$W/blueprints/r182-v2.yaml"
tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99.json"
tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2.json"
tm catalog.list '{}' 1 "$E/I-list.json"
```
**Expected**: neither answer is `TEAM_BLUEPRINT_SOURCE_INVALID`, and neither message is a field/parse error.
- `r182-v99` (never defined) → `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` as the **top-level `code`** (this is change 2: on `.40` it was `internal-error` with nothing else). `details.cause.code` = same, `details.cause.details.blueprintId`/`schemaVersion` present.
- `r182-v2` (defined, retired) → `BLUEPRINT_MIGRATION_REQUIRED` as the top-level `code`, `details.cause.details.migrationState === "migration-required"`. In `catalog.list` it should show `migrationState:"migration-required"` and **no** `broken` marker.
- **Any `internal-error` here is a FAIL for this round** (it was the pre-change behaviour this tag exists to fix). Quote the bytes.
**PASS** = the version code is the outer `code` on both, the parse path never ran, and the listing state is the version state — not `SOURCE_INVALID`, not `current`.

### J — malformed request is still malformed
The real grammar (`packages/contracts/src/ids/blueprint-id.ts`): a non-empty string, ≤128 chars, **no control characters, no whitespace, no `@`**. **There is no charset rule — uppercase is legal.** Do **not** use uppercase as your invalid case; it is a valid id and would answer NOT_FOUND (a false alarm).
```bash
tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space.json"
tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty.json"
tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at.json"
tm team.create '{"rootSessionId":"'$(node -p 'require("node:crypto").randomUUID()')'","blueprintId":"boss@1","blueprintRevision":1,"workspace":"'$W'/trial-workspace"}' 2 "$E/J-create-at.json"
```
**Expected**: a grammar refusal — `INVALID_BLUEPRINT_ID` (the wire parser and the contracts parser both raise that code; it is admitted by the dispatcher). A `MALFORMED_DTO` whose `details.field` names `blueprintId` is also acceptable. **Unacceptable** (FAIL): `TEAM_BLUEPRINT_NOT_FOUND` or `TEAM_BLUEPRINT_SOURCE_INVALID` — that would mean the new codes swallowed genuine request errors.
**Record** the exact code per input — the wire-level and domain-level parsers may differ, and that difference is worth reporting.

### K — error-vocabulary integrity
For **every** failing call in C, D, E, F, H1, H3 (and J), fill this table from the JSON you saved — no prose:

| probe | call | top-level `code` | `details.reason` | `details.cause.code` | `internal-error`? |
|---|---|---|---|---|---|

Rules: (a) the pair (top-level, cause) must be **stable** — repeat each failing call twice; (b) `internal-error` is a FAIL for C/D/E/F/H; (c) for **I**, an `internal-error` outer envelope is a FAIL of change 2, not a known gap — put it in K like any other; (d) an absent `cause` is written `—`, not "same".

### L — regression bundle (`.40` must still be `.40`)
1. **Presets**: `/api/agentPresets/list` → `team-standard` and `team-cordis` are not `broken` (on rc2 the field may be absent entirely — write "field absent", never `broken:null`); `/api/agentPresets/read` for each → 200, `tool-schedule` line carries its `pluginPackages` guard.
2. **Restart → revive**: stop, boot again, `grep -n 'ISSUE #826: revived durable Team root' "$E/host.log"` for each root you created; `team.listRoots` shows them `live:true`.
3. **Boot-window create** (unchanged `.34` fix): in the *same* shell, immediately after the token appears (do not wait for ready), fire `team.create` with `curl -m 20` and a fresh root. **Expected**: 200 / `ok:true` within ~10 s, no `internal-error`, no `details.reason=runtime-not-ready`. Repeat twice with different roots; record seconds.
4. **Retry idempotence**: re-send the exact `team.create` payload of a **successful** create from B (same root, same blueprint). **Expected**: same success (no duplicate `team_sessions` row, no duplicate member rows, no new `PREPARED`).
5. **Delegate-free member smoke**: `team.getProjection` on one created root → Leader + Worker (+ Officer where the blueprint declares one), states readable.
**PASS** = all five, each with quoted bytes/rows.

### F2 — frozen `blueprint_registry` row whose stored text does not parse (**do this last**)
Only after L, in its own boot cycle:
```bash
# 1) stop the host (3.5). 2) corrupt ONE frozen row's stored source, header kept intact:
node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
row.source = row.source.replace("metadata: {}", "metadata: {}\nbogusTopLevelField: 1");
d.tables.blueprint_registry[key]=JSON.stringify(row); fs.writeFileSync(p, JSON.stringify(d));
console.log("TAMPERED", key, /bogusTopLevelField/.test(row.source));' "$W/storages/team_domain.json" '<id>@<rev>'
# 3) boot again, then:
tm catalog.get '{"blueprintId":"<id>","blueprintRevision":<rev>}' 1 "$E/F2-get-frozen.json"
```
Pick a row **you created** in this round (B/L) so the damage is attributable. **Expected**: `TEAM_BLUEPRINT_SOURCE_INVALID` with `sourceName` = `blueprint_registry:<id>@<rev>` and `domainCode: "MALFORMED_DTO"` — **not** `internal-error`, **not** `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH`, and **not** the version-refusal codes (if you get a version refusal, the header edit was wrong — the declared `schemaVersion` must stay readable).
If the `metadata: {}` replacement found nothing, use another unknown-field edit and record it. Leave the world broken after this; just stop the host.

## 6. Deliverables

### 6.1 `$E/REPORT.md` — fixed shape, English, ≤45 lines
```
World <WORLD> (<HOST>, port <PORT>), tag v0.3.0-trial.41
A identity: PASS/FAIL + version string + the three grep counts + mount line
B baseline create: PASS/FAIL + per blueprint "SUCCESS(members N, operations all COMMITTED)" / "FAIL(<outer> <- <inner>)"
C unknown id via team.create: PASS/FAIL + code + message (quoted) + residue yes/no
D unknown id via catalog.get: PASS/FAIL + code + catalog.list http
E unknown revision: PASS/FAIL + code(s) + revision key present/absent in details.cause.details
F broken saved source: PASS/FAIL + code(s) + domainCode/sourceName/path (present/absent, values)
F2 frozen row: PASS/FAIL/not-run + sourceName + code
G listing: PASS/FAIL + r182-broken migrationState + the exact broken text + the other identities' states
H I/O bright line: H1 <code> / H2 <code> / H3 <code> + restored-to-200 yes/no
I version gate: PASS/FAIL + v99 code (outer/cause) + v2 code + listing states
J grammar: PASS/FAIL + per-input code ("has space" / "" / "boss@1")
K vocabulary: PASS/FAIL + one line per probe (top-level <- cause), stability checked yes/no
L regression: presets <state>; revive <n> roots live; boot-window <http>/<ms> x2; retry idempotent yes/no; members <set>
Host stopped: port <PORT> -> <000/other> (curl + ss)
UNKNOWN: <one per line, or "none">
Evidence: <absolute paths of every file you wrote>
```

### 6.2 `$E/result.json` — machine-readable twin (no prose)
```jsonc
{
  "world": "r182-w1", "host": "rc5", "port": 13101, "tag": "v0.3.0-trial.41",
  "startedAt": "<ISO>", "finishedAt": "<ISO>",
  // one entry per probe letter, all 13 present, verdict in PASS|FAIL|UNKNOWN|ENV_BLOCK:
  "probes": { "A": {"verdict": "PASS", "code": null, "causeCode": null, "evidence": ["A-identity.txt"], "note": ""}, "B": {…}, "C": {…}, "D": {…}, "E": {…}, "F": {…}, "F2": {…}, "G": {…}, "H": {…}, "I": {…}, "J": {…}, "K": {…}, "L": {…} },
  "portAfter": "000",
  "unknowns": ["..."],
  "expectationsWrong": [{"probe": "H2", "expected": "FILE_UNREADABLE", "actual": "NOT_FOUND", "reasoning": "..."}]
}
```

## 7. Honesty rules

- **A PASS must quote the actual JSON bytes** (the `code` line at minimum). "It worked" is not evidence.
- **A wrong expectation is reported, not hidden.** If the product is right and this brief is wrong, put it under `expectationsWrong` with the bytes and the reasoning (source-level facts you checked), and keep the probe's verdict at whatever the bytes support. Never edit an expectation after seeing the result and call it a pass.
- **UNKNOWN is a legitimate result**, and so is `ENV_BLOCK` (port held, world missing, tag absent, install broken). Neither is a PASS. If a probe's mechanism is unavailable (e.g. the host never mounts `/team-remote`), record `ENV_BLOCK` + the boot log tail and carry on with the remaining probes instead of stopping the round.
- Do not generalize: six worlds, one report each. Cross-world comparison is the consolidator's job, not yours.
