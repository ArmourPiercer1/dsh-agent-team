# R146 — `v0.3.0-trial.17` from-zero install + real-model GUI trial (2 rounds)

- Round: 146 · branch `vnext/a1-cut` · worktree `.worktrees/vnext-a1-cut`
- Date: 2026-12-05 (+08) / 2026-12-04T22:56Z–23:13Z
- Verified artifact: tag **`v0.3.0-trial.17`** = commit `662a88a674aef4db7f20c191b2347892a9f210f4`
- World: `tests/homes/r146-ship` (fresh, gitignored), port **3188**, model **deepseek-v4.1-flash** (catalog id `deepseek-flash`, provider `deepseek-official`)
- Method: from-zero install from the public git tag → `dsh web` boot → real-model GUI session (bsk) → durable `team_domain.json` facts + per-tool `*facts*.jsonl` extracted from `storages/` (not from transcripts)
- Rules honoured: CORE PATCH BUDGET = 0 (no upstream edits), no merge, no release/deploy, no tag moves, `:3080` and `~/.dsh` never touched

## 0. Verdict (explicit codes)

| Item | Code | Meaning |
| --- | --- | --- |
| from-zero install of `.17` | `INSTALL_OK` | version + lock hash + dist/skills byte-identical |
| boot | `BOOT_OK` | clean, `UTE2-WRITER-LOCK` reclaim only, 0 `error/fail/warn` lines |
| auth seam | `AUTH_SEAM_OK` | `GET /` → 401, `GET /?token=…` → 303 |
| Alpha.5 worker read/write lane | `ALPHA5_RW_MEASURED` | allow-completed (write/edit/read/grep/glob/bash) **and** deny-measured (2 `LANE_DENY`) |
| Alpha.5 leader permission adjustment | `ALPHA5_GRANT_MEASURED` | grant + revoke both `permission-mutated changed:true`, overlay generations 1→2 |
| Alpha.5 leader permission *effectiveness* | `PERMISSION_OVERLAY_CANNOT_WIDEN_COMPILED_LANE` | overlay applied, worker `read /etc/hostname` still `LANE_DENY`, same policy generation — **capability limit, disclosed** |
| Alpha.6 routing | `ALPHA6_ROUTING_MEASURED` | ask → wake routed to Officer (×2), Officer→Leader leg transfer (×1), Leader decides |
| Alpha.6 auto Officer | `ALPHA6_AUTO_OFFICER_OBSERVED` | `inst-0se2hmp1dfk5` provisioned at first boot without user action |
| Alpha.6 Officer death re-launch | `NOT_MEASURED` | not attempted in R146 — carried as open item |
| issue #835 on `.17` | `DEFECT_REPRODUCED` | fresh home writes `team-root` + Officer before any user action |
| 待裁决 badge transient discrepancy | `OBSERVED_NOT_DEFECT` | badge `1 待裁决` while `team_list_pending_control` = `pending: [] count: 0` |

No `PASS` is claimed for anything not measured above; UNKNOWN/skips are not counted as PASS.

## 1. From-zero install and boot (`ship-verification-17.log`)

Command (re-runnable, full transcript in `ship-verification-17.log`):

```
export PATH=$PWD/.artifacts/pnpm-117/bin:$PATH
export DSH_HOME=$PWD/tests/homes/r146-ship XDG_DATA_HOME=$PWD/.artifacts/xdg-data
rm -rf $DSH_HOME && mkdir -p $DSH_HOME
pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.17'
bash docs/trial/install-trial-profile.sh
```

Measured:

| Fact | Value |
| --- | --- |
| install result | `Packages: +7` / `Done in 28.6s using pnpm v11.7.0` |
| installed version | `0.3.0-trial.17` |
| lock resolution | `tar.gz/662a88a674aef4db7f20c191b2347892a9f210f4` (= `git rev-parse v0.3.0-trial.17^{commit}`) |
| installer-reported model | `deepseek-official / deepseek-flash` |
| ALPHA6 opt-in / team skills | present; `[dsh-agent-team] registered 2 bundled team skill(s)` |
| `packages/runtime/dist` vs repo | `RUNTIME-DIST-IDENTICAL` |
| `packages/client/composition-shim` vs repo | `COMPOSITION-IDENTICAL` |
| `.agents/skills` vs repo | `SKILLS-IDENTICAL` |
| boot log | `UTE2-WRITER-LOCK reclaimed previousPid=…`; `dsh web: http://127.0.0.1:3188/?token=…`; `MOUNTED channel=/team-remote (late, after 101ms)` |
| log hygiene | 0 lines matching `error\|fail\|warn` in the boot log |
| auth | `GET /` → `401`; `GET /?token=…` → `303` |

## 2. Real-model GUI round 1 — worker read/write lane (allow + deny)

Team created through the GUI on `.17`; Leader `session-af84611d-a1c6-4fa7-b70a-dff23262136b`, worker `inst-123evrl0yoxs` (`session-team-child-f588430e6e10ec9e48509d46aba4249a`), Officer `inst-0ekibn914x2o` (`session-team-child-7fa4342118c5b98dee8e1cd4ab1e33f4`). Round 1 = 6 rounds / 85 steps / 4.6M tok at `278–283 tok/s`.

Durable per-tool rows (`facts-worker-round1.jsonl`, verbatim fields `toolName / decision / refusalCode / reason / outcome`):

| Tool | Axis | Decision | Outcome | Evidence |
| --- | --- | --- | --- | --- |
| `write` | fs.write | allow | **failed** | `ENOENT … realpath '…/tool-accept'` — parent dir absent, not a policy denial |
| `bash` | process.exec | allow (`laneDecision=ask`) | completed | worker created the missing dir |
| `write` | fs.write | allow | completed | file created |
| `read` | fs.read | allow | completed | output `1: R146-WRITE-OK` |
| `grep` | fs.read | allow | completed | `Found 1 match / tool-accept/write-ok.txt / Line 1: R146-WRITE-OK` |
| `write` `/tmp/r146-outside.txt` | fs.write | **deny** | `admission-refusal` | `LANE_DENY: fs.write "/tmp/r146-outside.txt" is outside the tool's compiled fs.write lane (policy generation a5sf1:392a5d623c2e044683738086221839c9)` |
| `bash` `ls -1 / \| wc -l` | process.exec | allow after Leader approval | completed | output `23` / `[Command finished with exit code 0]` |

Worker facts confirm the two-sided measurement: in-lane operations execute with real side effects on disk (13-byte file, later `R146-EDIT-OK`), out-of-lane operations are refused at admission with `outcome: admission-refusal`, zero execution, stable policy generation `a5sf1:392a…`.

UI acceptance (VOM snapshots): `vom/13-create-and-round1-start.txt`, `vom/20-round1-final.txt`, `vom/30-round1-closed.txt` (+ 4 PNGs at `vom/*.png`).

## 3. Real-model GUI round 2 — edit, cross-lane deny, ask→Officer→Leader, grant/revoke

(`facts-worker-rounds12.jsonl`, `team_domain-rounds12.json`)

| Tool | Decision | Outcome | Evidence |
| --- | --- | --- | --- |
| `edit` `tool-accept/write-ok.txt` | allow | completed | `has been updated successfully` |
| `read` same file | allow | completed | output `R146-EDIT-OK` |
| `glob` `**/*.txt` | allow | completed | matched `tool-accept/write-ok.txt` |
| `read` `/etc/hostname` | **deny** | `admission-refusal` | `LANE_DENY: fs.read "/etc/hostname" is outside the binding's fs.read lane (policy generation a5sf1:392a…c9)` |
| `bash` `cat tool-accept/write-ok.txt` | allow (`laneDecision=ask`) | completed after approval | `R146-EDIT-OK` / `[Command finished with exit code 0]` |

### 3.1 Alpha.6 ask chain (the central Alpha.6 evidence)

```
23:08:46.212  control-request-recorded       case-00g5b9z0hlqnnq0mt4hvh1xx  ctrl-15os49703ho6je09kmbst0th  (admission-ask, worker bash)
23:08:46.232  team-review-wake-routed        → session-team-child-7fa434… (inst-0ekibn914x2o, Officer)
23:08:46.255  team-review-wake-delivered     deliveredToInstanceId inst-0ekibn914x2o
23:09:17.611  control-current-leg-transferred actor inst-0ekibn914x2o (kind: officer), case case-00g5b9z0…, reason mentions reviewAuthority=Leader
23:09:56.674  control-decision-recorded      decider {instanceId: inst-leader, role: leader} decision allow
```

Reading: the request was **routed to the Officer** per blueprint (`routeRole: officer`), the Officer did not decide it itself but **transferred the leg to the Leader**, and the Leader's allow is what released the worker call. This is the designed Officer→Leader escalation, measured end to end, not simulated.

### 3.2 Leader permission adjustment (grant → revoke) and its limit

```
23:10:34.493  control-request-recorded      case-0v8cujw0wg37sh1mwb65a0sl (permission-mutation:grant_instance, legOrdinal 1)
              first answer to the requester: {"status":"mutation-proposal-pending"}
23:10:34.504  governance-proposal-recorded  authorityEnvelopeAst {kind: subtree, path: /etc}, desiredEffect allow
23:10:39.449  control-decision-recorded     decider inst-leader allow → redelivery
23:10:40.650  overlay snapshot …#inst-123evrl0yoxs#1  rules [{effect: allow, operation: read, resource: subtree:/etc}]
              tool answer: {"status":"permission-mutated","verb":"grant","changed":true}
              worker retry read /etc/hostname → LANE_DENY (unchanged reason, policy generation a5sf1:392a…c9)
              tool answer (revoke): {"status":"permission-mutated","verb":"revoke","changed":true}
              overlay snapshot …#2  rules []
              worker retry read /etc/hostname → LANE_DENY (unchanged)
```

The governance path is fully durable and auditable (proposal → decision → overlay generation → revoke). The **effect** does not reach the compiled fs lane: the lane is compiled from the binding, and the overlay only adds instance-level rules that the compiled lane still dominates. Disclosed as `PERMISSION_OVERLAY_CANNOT_WIDEN_COMPILED_LANE`; it is a real product limitation for the "Leader adjusts a member's permissions live" story and must not be reported as a working widening path.

### 3.3 Alpha.6 denials measured on the Officer (own process axis)

| Tool | Decision | Outcome | Reason |
| --- | --- | --- | --- |
| `bash` | **deny** | `admission-refusal` | `ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-0s8rlc71lsvhak0o4zj7t1jp" is deny; the call is refused` |
| `bash` (different fingerprint, 20 s later) | **deny** | `admission-refusal` | `… "ctrl-0cnz85b0ofglew16hb58h18r" is deny …` |
| `glob` on world root | **deny** | `admission-refusal` | `LANE_DENY: fs.read "…/tests/homes/r146-ship" is outside the binding's fs.read lane` |
| `glob` / `read` in-lane | allow | completed | — |

Two independent deny codes on the same actor (`ADMISSION_APPROVAL_DENIED` = policy/approval axis, `LANE_DENY` = compiled lane axis) are both fireable and distinguishable in the ledger and in the tool result.

### 3.4 Ledger totals (rounds 1+2, `team_domain-rounds12.json`, 46 rows)

`provision-member-instance 3` · `team-work-admitted 5` · `team-root-work-delivered 1` · `activity-interval-opened 4` / `closed 4` · `control-request-recorded 6` · `team-review-wake-routed 2` / `delivered 2` · `control-decision-recorded 6` (**all deciders `inst-leader`**) · `control-current-leg-transferred 1` · `member-lifecycle-changed 4` · `team-coordination-recorded 3` · `team-message-delivered 3` (Leader→Officer ×2, Officer→Leader ×1) · `governance-proposal-recorded 1`.

## 4. Findings / disclosures

1. **`ALPHA6_AUTO_OFFICER_OBSERVED` + #835 reproduced on `.17`.** On the fresh home, `tables.team_sessions["team-root"]` and `inst-0se2hmp1dfk5` (Officer) are written at first boot (`2026-12-04T22:56:36.980Z`), i.e. before any user act — exactly the stock trial-layer provenance defect tracked in #835. Badge/provenance labelling fix is not in `.17`.
2. **Officer can be bypassed only by explicit transfer, but Leader can also decide first.** Round 1 has two Leader decisions (`ctrl-0q0kslb09xy11s12d9ykd1su` 23:00:55, `ctrl-1fqgttf13rne0k08914j11wr` 23:03:08) recorded before/without an Officer verdict for that case; round 2 shows the designed Officer→Leader handoff. Because the case `reviewAuthority` is Leader by construction, this is permitted by the current model — reported as a **governance observation**, not asserted as a defect.
3. **Permission overlay cannot widen the compiled lane** (§3.2). `changed:true` is truthful for the overlay store, misleading for the operator's expectation; needs a documented seam or a refusal when the request is unsatisfiable by the compiled lane.
4. **`bash` ask shows no command in the request** (`fingerprint` only), so the decider cannot judge intent from the request alone — this is why both Officer `bash` asks were denied. Usability gap for governance review quality.
5. **`write` does not create parent directories** (`ENOENT` on missing `tool-accept/`) — first worker attempt failed for a non-policy reason and needed a `bash mkdir`. Usability note, not a policy bug.
6. **Transient `1 待裁决` badge with `pending: []`** — badge showed `团队 3 运行中 · 1 待裁决` at 07:12 and `团队 1 运行中` at 07:32 while `team_list_pending_control` returned `pending: [] count: 0`; observed once, cause not isolated (`OBSERVED_NOT_DEFECT`).

## 5. Honest gaps (not claimed)

- **`NOT_MEASURED`**: Officer death → re-launch; Leader-created Officer vs auto Officer (only the auto-provision variant was exercised); `process.ask` ruling semantics; notification redelivery wording; session-title token dedupe; single-blueprint auto-select; workspace empty-state hint.
- **Session transcripts not extracted.** `storages/**/*.v4.jsonl.zstd` decompression produced 260–267-byte outputs; that is not a transcript, so no transcript content is cited. All claims above rest on `storages/team_domain.json`, per-tool `facts-*.jsonl`, and VOM text/PNG snapshots, which are durable and re-derivable.
- Round 1 `write` "failed" is an ENOENT, not a denial; do not read it as a lane refusal.

## 6. Provenance / reproduction

| File | Content |
| --- | --- |
| `ship-verification-17.log` | install transcript + on-disk identity checks + boot logs |
| `facts-worker-round1.jsonl` / `facts-officer-round1.jsonl` | per-tool invocation/execution facts, round 1 |
| `facts-worker-rounds12.jsonl` / `facts-officer-rounds12.jsonl` | rounds 1+2 (union at 23:13Z) |
| `facts-worker-final.jsonl` / `facts-officer-final.jsonl` | final extraction |
| `team_domain-round1.json` / `team_domain-rounds12.json` / `team_domain-final.json` | durable domain state incl. 46-row ledger and overlay generations |
| `vom/02-first-boot-state.txt` | #835 evidence (team-root + Officer before user action) |
| `vom/13…`, `20…`, `30…`, `50…`, `60…` `.txt/.png` | GUI state at create, round 1 end, round 1 closed, round 2 end, both rounds closed |

Re-derive the key facts:

```
node -e 'const d=require("dev/agent-workflow/evidence/r146-ship/team_domain-rounds12.json");
const L=d.tables.ledger; const rows=Object.values(L).map(v=>typeof v==="string"?JSON.parse(v):v);
const c={};for(const r of rows)c[r.factType]=(c[r.factType]||0)+1;console.log(rows.length,c)'
grep -h '"decision":"deny"' dev/agent-workflow/evidence/r146-ship/facts-worker-rounds12.jsonl | wc -l
```
