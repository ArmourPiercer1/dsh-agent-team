# r137 — issue #826: a durable non-anchor Team root is silently demoted to a plain agent after restart

Round 137, single writer, worktree `.worktrees/vnext-a1-cut`, branch `vnext/a1-cut`.
Fix HEAD before this round: `970890c73057a85ddb9ade37f9fc55d928e8d461` (= peel of `v0.3.0-trial.8`).

## 1. The defect (as established in round 136, `.artifacts/r136-826/REPORT.md`)

The profile row owns ONE anchor root (`config.rootSessionId`) and one production root per plugin row.
Every OTHER Team lives in its own durable `team-root` SessionBinding + TeamSession row. The pre-fix
boot only revived the anchor: `reviveDurableTeamRoots` did not exist, and nothing else enumerated the
durable `team-root` bindings at boot. After a restart the non-anchor root therefore had

* a durable Team identity (TeamSession + Leader MemberInstance + binding), and
* **no live agent and no typed explanation**.

Opening that session natively then mounted a plain Session Agent over the durable Team identity. The
Leader tool surface (the 15 `team_*` tools, registered only when the Team glue creates/resumes the
agent) silently disappeared — the "demotion".

## 2. What the fix does (plugin-local; `CORE PATCH BUDGET = 0`)

Source: `packages/runtime/src/plugin/vnext/root.ts` (`reviveDurableTeamRoots`, `rootColdStateOf`,
`listRoots` port), `packages/runtime/src/plugin/s6-remote.ts`
(`TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE` + `rootColdState` option + `prepareOrdinaryOpen`
cold refusal), `packages/runtime/src/team-ownership-index.ts` (additive wire fields),
`packages/remote/src/handlers/dispatch.ts` (closed backing-code list), and the client's Team roots
list (`packages/client/src/ui/TeamView.tsx` + locales). No upstream file is touched.

**The revive rule (as implemented).** After the anchor boot has succeeded, `bootOnce` awaits
`reviveDurableTeamRoots()`:

1. enumerate `repositories.sessionBindings.listByKind('team-root')`;
2. drop the anchor (`rootSid`; it just booted);
3. for each remaining root read its durable TeamSession row for `generation` + `createdAt`;
4. order candidates by `createdAt`, then by `sessionId` byte order (deterministic across restarts);
5. per candidate, in order:
   * skip a root the glue already reports live (`live.hasLive`) — never cold-classified;
   * **COLD `no-durable-team-session`** when the binding has no readable TeamSession row;
   * **COLD `stale-generation`** when the row's generation is BELOW this row's generation floor
     (`config.generation`) — a root from an older generation line (see the correction below);
   * **COLD `revive-cap-exceeded`** past `BOOT_ROOT_REVIVE_CAP` (8 attempts per boot);
   * otherwise `requireBoundBlueprintStartable('boot.revive', sid)` **and**
     `startGovernanceGate('boot.revive', sid, 'resume')` — the SAME version + governance gates
     `team.ensureRootLive` runs, same refusal mapping — then `await live.ensureLiveAgent(sid)` and
     verify `live.hasLive(sid)` afterwards;
   * any throw becomes a typed COLD record (`cause` = the error's code, `message` = its detail); the
     boot **never** fails because a single root could not be revived, and the loop never throws.
6. `coldTeamRoots` is process-local and cleared at the start of every boot attempt.

**Cap + ordering rationale.** The cap is a boot-budget guard: an unbounded loop would let a pathological
home (hundreds of stale team-root bindings) turn every boot into an unbounded resume storm, and a
half-finished run would be indistinguishable from "no more roots". 8 is deliberately larger than the
real multi-root count in this product line (≤3 live roots in every measured round) and small enough to
bound a single boot's work. Hitting the cap is a **deterministic typed outcome** (the last-ordered
roots get `revive-cap-exceeded`), never a silent skip, and a later boot attempt re-runs the same
deterministic order, so no root is permanently invisible. The ordering (`createdAt`, then session id)
exists so the same home yields the same revive sequence / the same cap victims on every restart.

**Never a silent demotion.** A cold root:

* is refused typed by `team.prepareOrdinaryOpen` **before any permit is armed** —
  `TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE`, details `{ reason: cause, teamSessionId, coldCode }`
  — so the ordinary open cannot mount a plain agent over the durable Team identity;
* shows up in `team.listRoots` with additive `live: false` + `cold: { code, cause, message }`, and in
  the client Team roots list (`data-team-root-cold` note, localized `view.roots.cold`);
* is logged (`[dsh-agent-team] ISSUE #826: durable Team root '…' is COLD (…)`), and a revived root is
  logged as revived.

**Enumeration failure is fail-closed.** If `listByKind` itself throws, `coldEnumerationFailure` is
recorded and `rootColdStateOf` answers COLD for every durable non-live team-root, so the ordinary-open
permit stays refused until a later boot re-reads the registry — never an optimistic "not cold because
we could not read".

**Generation rule — corrected by the live leg (round-137, IMPORTANT).** `config.generation` is this
row's generation **FLOOR**, not an equality pin. The first implementation compared for equality; the
live leg then measured the stock trial install and produced exactly the #826 symptom in a new costume:
the healthy handoff root sits at durable generation **3** under a generation-1 row (its anchor does
too), so an equality check recorded it COLD (`generation-mismatch`) and refused its open even though
nothing was wrong — see `RED-baseline-equality-generation-rule.log` (the 2 failing arms) and
`live/boot2-roots.json` (both roots at generation 3, both live under the corrected rule).

The durable generation ADVANCES with every fact append; the resumed anchor itself lives far above the
row's generation and is never refused, so equality cannot be the law. The fail-closed direction is the
stale line: a durable root **below** the row floor comes from an older generation line than this host
row, and reviving it would stamp bookkeeping the row's line cannot account for → COLD
`stale-generation`, typed and visible, glue never called. Host-free arms: `C2` (below floor → cold) and
`C2b` (above floor → revived).

**Zero durable writes.** The healthy revive path writes nothing: no TeamSession / team-root binding
byte changes (asserted). The only possible durable write in the loop is the **pre-existing** governance
gate law (`startGovernanceGate` mints a durable observation when a governance port is present and the
row is not consistent); that is the same gate `team.ensureRootLive` already runs and is not a revive
write. In the host-free arms no governance port is assembled, so the measured durable identity is
byte-identical before/after boot.

**Remote `team.ensureRootLive` is unchanged** (round-83 law: it stays the explicit, gated wire
entrance). The boot revive is plugin-local and in-process.

## 3. Verification

### 3.1 Host-free regression (production root + stub glue, real repositories + real S6 dispatcher)

`packages/runtime/test/issue826-restart-root-revive.test.ts` — 10 tests:

* `H1` every non-anchor durable root is ensured live, deterministic `createdAt` order (`b` then `a`
  although `a` sorts first lexically), `team.listRoots` reports `live: true`, no `cold`;
* `H1b` the revive drives the glue's `ensureLiveAgent` directly (no second path);
* `H2` zero durable writes: the non-anchor TeamSession rows + team-root bindings are byte-identical
  before/after boot;
* `C1` a revive rejection is typed COLD for that root only, the boot still resolves, the other root is
  revived; the cold record carries code `TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE`, cause
  `TEAM_TEST_REVIVE_DENIED`;
* `C1b` the COLD root's `team.prepareOrdinaryOpen` is refused with that typed code and **nothing is
  armed**; `C1c` a live revived root still arms exactly once (the pre-#826 contract is unchanged);
* `C2` a durable generation BELOW the row floor is COLD and the glue is never called for it;
* `C2b` a durable generation ABOVE the row floor is the normal ADVANCED line (the resumed anchor's own
  shape, and the stock trial install's measured shape) — it is revived, not cold;
* `C3` past the cap the 9th root (latest `createdAt`) is COLD `revive-cap-exceeded` after exactly 8
  attempts;
* `E1` a failed durable enumeration makes every non-live durable root refuse its ordinary permit
  (fail-closed, `cause` = the enumeration failure code), boot still resolves.

### 3.2 RED baseline (measured, quoted)

Captured at the pre-fix source (`git checkout 970890c73057 -- packages/*/src`; the new test kept), log:
`RED-baseline-issue826-test.log`:

```
 Test Files  1 failed (1)
      Tests  9 failed | 1 passed (10)
```

The only pre-fix pass is the anchor row-existence arm; every revive/COLD/refusal arm is RED. A second
baseline (`RED-baseline-equality-generation-rule.log`, `Tests 2 failed | 8 passed (10)`) is the
intermediate equality-generation implementation: it revives the normal roots but demotes the advanced-
generation root — the exact defect the live leg caught.

Literal failure body (the #826 mechanism, not an import error):

```
 FAIL  test/issue826-restart-root-revive.test.ts > … > H2 / C1 / C2 / C3 / E1 …
AssertionError: expected [] to deeply equal [ 'session-r137-cap-1', …(7) ]
- Expected
+ Received
- [ 'session-r137-cap-1', …, 'session-r137-cap-8' ]
+ []
```

i.e. pre-fix the boot drives `ensureLiveAgent` **zero** times for non-anchor durable roots (no revive),
`team.listRoots` carries no `live`/`cold` accounting, and `team.prepareOrdinaryOpen` **permit-arms** the
cold root (`E1.open.ok === true`) — the exact demotion path. Post-fix: `10 passed (10)`.

### 3.3 Real-glue Leader-surface proof (host-free, real glue)

`packages/runtime/test/t12a-team-tools-registration.test.ts` — new `D2-4`: a world with TWO durable
Team roots (`session-r137-anchor-c` + `session-r137-second-root`, both in the domain), the real 15-tool
stack in `teamToolsRef`, durable fixtures for both sessions; after the anchor boot the test calls
`binding.ensureLiveAgent(SECOND_ROOT)` — the exact port the boot revive drives — and asserts:

* exactly 1 create (the anchor) and 1 resume (the second root, `setupProvided: true`),
* the second root's agent ctx carries the full frozen 15-tool `team_*` list,
* the registered defs are the **same objects** the real factory emitted.

This is the property the fix exists for: the revive port hands a non-anchor durable root the Leader
tool surface, which is what a plain-agent mount silently drops.

### 3.4 Live real host (restart, isolated home) — **PASS, 28/28**

Full transcript and environment table: `live/LIVE-RUN.md`. Summary of what was actually run:

* stock round-134 trial installer into an isolated `DSH_HOME` (`.artifacts/r137-live/home`), plugin
  installed with `dsh plugin add file:$PWD`, host on **port 3189** (`:3080` / `~/.dsh` untouched),
  deterministic mock model on 127.0.0.1:45273.
* boot 1 → anchor `team-root` live; a plain session ran a turn; `handoff.create` minted the non-anchor
  durable root `session-handoff-c6d2421954b6a57696d35930d3a4e316f0d66faf` (durable `TeamSession` row
  + `team-root` binding present); that root ran a Leader turn with a REAL `team_list_members` call and
  exactly the 15 `team_*` tools out of 41.
* SIGTERM, `ss` proves the port is free, durable log `lastSeq=33`.
* boot 2 (same home, same port): host log —
  `[dsh-agent-team] ISSUE #826: revived durable Team root 'session-handoff-c6d2421954b6a57696d35930d3a4e316f0d66faf' in-process (live Leader + team tool surface)`;
  `team.listRoots` v3 returns BOTH roots `live: true`, `generation: 3`, no `cold`; durable
  TeamSession/binding bytes identical before vs after (428B → 428B, **no durable write**); native
  `session/page` open returns the pre-restart history; post-restart Leader turn settles; tool table
  again 41 with the identical 15 `team_*` names; a real `team_list_members` executes; shutdown leaves
  no listener (`final-listeners.log` empty).

This leg is what corrected the generation rule (see §2): the equality check demoted this healthy
stock root on boot 2 — a measured false positive, kept as `RED-baseline-equality-generation-rule.log`.

Not measured by this leg: the browser-visible COLD badge (client render path is pinned at unit level
by the parser/render change + locale keys, not by a browser walk-through).

## 4. Files changed

| file | change |
| --- | --- |
| `packages/runtime/src/plugin/vnext/root.ts` | `BOOT_ROOT_REVIVE_CAP` + `coldTeamRoots` + `coldEnumerationFailure` + `rootColdStateOf` + `reviveDurableTeamRoots`, called from `bootOnce` after `clearBootFailure`; `rootColdState` wired into the S6 surfaces; `listRoots` rows carry additive `live` + `cold` |
| `packages/runtime/src/plugin/s6-remote.ts` | `TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE` code, `S6ColdRootState`, `rootColdState` option, cold refusal in `prepareOrdinaryOpen` (arming-port check first, then cold, then arm) |
| `packages/runtime/src/team-ownership-index.ts` | additive optional `live` / `cold` on the wire row type |
| `packages/remote/src/handlers/dispatch.ts` | the new code added to the closed backing-code list |
| `packages/client/src/ui/TeamView.tsx` | parse + render `live` / `cold` on Team root rows (cold note, not-live note) |
| `packages/client/src/ui/locales.ts` | `view.roots.cold`, `view.roots.notLive` (zh + en) |
| `packages/client/composition-shim/client-bundle.js` (+ shim) | rebuilt composition artifact, committed in the same commit as the client source |
| `packages/runtime/test/issue826-restart-root-revive.test.ts` | new host-free regression (10 tests) |
| `packages/testkit/test/p4t6-bookings/round137issue826.json` | p4t6 ledger booking for the new test file (delta 1340 → 1341) |
| `packages/runtime/test/t12a-team-tools-registration.test.ts` | new `D2-4` real-glue non-anchor revive Leader-surface proof |
| `docs/TRIAL-GUIDE.md` | trial identity → `v0.3.0-trial.9`, §5.2 multi-root restart semantics, §12 #826 entry |
| `docs/STATUS.md` | new dated CURRENT snapshot (round 137) |
| `package.json` | `version` = `0.3.0-trial.9` |
| `dev/agent-workflow/evidence/r137-issue826/REPORT.md`, `RED-baseline-issue826-test.log`, `RED-baseline-equality-generation-rule.log`, `gates/`, `live/` | this report, both RED baselines, gate logs, and the 28/28 live transcript |

## 5. OBSERVED vs INFERRED

**OBSERVED (this round, measured):**

* pre-fix RED: 9/10 of the new regression fail (`Tests 9 failed | 1 passed (10)`); the boot's
  non-anchor `ensureLiveAgent` call count is 0; the pre-fix `team.prepareOrdinaryOpen` arms the permit
  for the cold root (`E1.open.ok === true`).
* post-fix GREEN: 10/10 host-free arms; revive order, cap-8 victims, below-floor cold, above-floor
  revive, throw arm, enumeration-failure arm, zero durable writes on the healthy path.
* live real host, 28/28 checks: non-anchor durable root LIVE after restart with the exact 15-tool
  Leader surface, durable identity byte-identical, no listener left behind (`live/LIVE-RUN.md`).
* real glue: `ensureLiveAgent` on a second durable root re-registers exactly the 15 `team_*` tools with
  the same def objects (`D2-4`).
* typecheck: `packages/{runtime,remote,client}` `tsc --noEmit` clean.
* client composition rebuild: 97 modules / 12 css, committed with the source (that is what
  `check-artifacts-committed` demands and it then reports no drift for this file).

**INFERRED / NOT MEASURED THIS ROUND (stated, not claimed):**

* the literal end-to-end field numbers of the ORIGINAL pre-fix defect on a real host (the
  `26 tools / 0 team_*` field report). The live leg was run only against the fixed build; the pre-fix
  behaviour is established by the host-free RED baseline (§3.2) and by #826's own field report.
* the browser-visible COLD badge / refusal dialog on a real host — the client path is pinned by the
  parser/render change + locale keys only; no browser walk-through was run this round.
* real-model Alpha.6 case-leg hold (#829/#830/#831/#824 remain open) — untouched and unverified.

### 5.1 Live-host leg status

`LIVE-HOST: RUN — PASS (28/28 checks)`. Stock install, isolated home, port 3189, two boots on the same
durable home with a real non-anchor handoff root; see §3.4 and `live/LIVE-RUN.md`. The leg also
invalidated the first generation rule (equality → floor), which is recorded as a measured RED rather
than a silent fix.

Remaining UNVERIFIED: browser-visible COLD badge on a real host; the real-model Alpha.6 case-leg hold
(#829 / #830 / #831 / #824 stay open and were not touched this round).
