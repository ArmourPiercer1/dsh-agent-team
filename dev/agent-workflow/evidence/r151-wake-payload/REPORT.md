# R151 — the review wake now names the read that fills its own gap

Round: 151 · Programme: `dsh-agent-team` (DSH Team-mode vNext / UTE) · Branch: `vnext/a1-cut`
Date: 2026-12-05 (Asia/Shanghai) · Model: `deepseek-v4.1-flash` (catalog id `deepseek-flash`), provider `deepseek-official`
Blueprint: `trial-team (rev 3)` · Version under test: `0.3.0-trial.22` (worktree, dev-link profile)

This report is about exactly one thing: **when the runtime wakes an assigned Officer, does the wake
give the Officer a usable path from the ids it carries to the case it must decide?** Every claim
below is a durable ledger fact, a byte of product code, or text the model itself produced in the
session — and the session transcripts are now readable (§6.1), so the model's own words are quoted
rather than paraphrased.

---

## 1. The defect being fixed (R149-D3, narrowed)

`renderReviewWake()` (`packages/runtime/review-wake/delivery.ts`) renders a wake that carries
`requestId` values only. That is deliberate: ADR-A6-1 keeps the coordinator free of any case
payload ("it never owns … a case payload"). The only place the assigned reviewer can obtain the
request's subject/tool/kind/authority scope is `team_list_pending_control`, which since A6-PR5 is
scoped to that reviewer (`listMyReviewTasks`).

Round 141's text pointed the other way:

| Sentence (before this round) | What it told the Officer |
| --- | --- |
| "…so acting is safe and re-inspecting the case first is not required" | do not read the rows |
| "`team_list_pending_control` may be Leader-only for a delegated reviewer" | the rows may not be readable by you at all |

The second sentence is stale relative to A6-PR5 and the first removes the only source of the case.
The measured consequence is R149 run 2 (world `tests/homes/r148-ship`, ledger seq 24):

```
00:54:44.866  control-request-recorded        ctrl-1xbxthi0qzuxm90kzb2og0uz
00:54:44.885  team-review-wake-routed         route=officer recipient=inst-0ppehxr0bg7m
00:54:48.771  control-current-leg-transferred actor=officer cause=officer-handoff
              reason="Insufficient detail to judge: only the requestId was provided — no
              summary, toolName, kind, or authority scope. Handing the leg to the Leader."
```

3.9 s after the wake, an Officer that had every right to decide handed the leg to the Leader and
started a ~10-minute queueing delay (R149-D1). The Officer was not wrong about the wake; it was
wrong only about being able to read the rows — which round 141's own text had discouraged.

## 2. The change (product bytes)

One file, one rendered string — `packages/runtime/review-wake/delivery.ts`, the `requestIds` branch
of `renderReviewWake`. Not changed: the token, the ids, first-decision-wins, the escalation verbs,
any authority or router code, any payload type.

```
You are the assigned reviewer for these legs: `team_resolve_control` with the EXACT requestId above
is yours to decide; the FIRST decision on a leg is authoritative (a later attempt is refused
`CONTROL_REQUEST_DECIDED`).
The wake carries the ids, not the case: what a leg is about — requester, subject, tool, kind and the
`reviewAuthority` scope — is one read away, because `team_list_pending_control` is scoped to YOU as
the assigned reviewer and returns exactly these pending rows. Call it once, then decide; no wider
investigation of the case is needed.
`handoff` (transfer the current leg to the Leader) and `escalate` are for a case genuinely outside
your role: a handoff moves the wait to the Leader, who may be mid-turn, so that route can take much
longer than deciding here.
```

Pins (`packages/runtime/test/a6-pr4-review-wake-delivery.test.ts`, +1 arm / 7 tests in the file):

- the text contains `scoped to YOU as the assigned reviewer` and `requester, subject, tool, kind`;
- it does **not** contain `re-inspecting the case first is not required`;
- it does **not** contain `may be Leader-only for a delegated reviewer`;
- it still contains no `allow` substring (the existing non-authority pin);
- deterministic render.

Tracked dist mirrors rebuilt in the same commit (mirrored-dist law).

## 3. Real-model verification (world `tests/homes/r149-fix`, host `:3192`, dev-link profile)

Fresh team created in the same world, blueprint `trial-team (rev 3)`, root session
`session-23e8437f-aa77-4022-9684-ba6d9f5a756c`; Officer `inst-0sdukmv0u7ho`, worker
`inst-1v4jjh10kw9l`. Both runs asked the Leader to delegate a `bash` command and **not** to decide
the approval itself.

### Run A — `echo R151-WAKE`

| seq | at (UTC) | fact | detail |
| --- | --- | --- | --- |
| 46 | 01:47:51.066 | `control-request-recorded` | `ctrl-1pgz0yi1nqrlnh14vzamg18m` |
| 47 | 01:47:51.090 | `team-review-wake-routed` | `route=officer recipient=inst-0sdukmv0u7ho` |
| 48 | 01:47:51.112 | `team-review-wake-delivered` | `deliveredToInstanceId=inst-0sdukmv0u7ho` |
| 49 | 01:47:54.627 | `control-decision-recorded` | `decision=allow` `decider={instanceId: inst-0sdukmv0u7ho, role: member}` |
| 50 | 01:47:57.546 | `activity-interval-closed` | worker finished, `stdout: R151-WAKE / exit code: 0` |

**3.56 s** from ask to decision; no transfer fact. The Officer's own first step (transcript
`officer-transcript.jsonl`, turn 1 step 1):

> "I'll read the pending control case assigned to me, then decide."
> `team_list_pending_control {"requestToken": "officer-list-ctrl-1pgz0yi1nqrlnh14vzamg18m", …}`

and its second step decided from the rows (turn 1 step 2, verbatim excerpt):

> "The case: a member (worker template) requests leader-approval to run bash under `admission-ask`
> … Operation class bash, fingerprint scope. … the fingerprint binds the exact one-shot effect, so
> the allow authorizes exactly that command."

### Run B — `bash -lc 'ls -la | head -3; umask'` (the exact R149-run-2 shape)

| seq | at (UTC) | fact | detail |
| --- | --- | --- | --- |
| 54 | 01:50:47.321 | `control-request-recorded` | `ctrl-0no10i31mu2khg0wjnqm91ts` |
| 55 | 01:50:47.343 | `team-review-wake-routed` | `route=officer recipient=inst-0sdukmv0u7ho` |
| 56 | 01:50:47.367 | `team-review-wake-delivered` | same recipient |
| 57 | 01:50:49.307 | `control-decision-recorded` | `decision=allow` `decider={instanceId: inst-0sdukmv0u7ho, role: member}` |
| 58 | 01:50:50.305 | `activity-interval-closed` | worker finished |

**1.99 s** from ask to decision; no transfer fact. First step again the list read
(`officer-list-ctrl-0no10i31mu2khg0wjnqm91ts`), then:

> "[reasoning] Same shape as before: worker bash admission, confined-subprocess, single
> fingerprint. Allow. … Nothing anomalous: same worker, same template, same confined boundary,
> distinct fingerprint."

The wake text the Officer actually received is in `wake-texts.txt` (extracted from the two
`user/message` rows of its own transcript); both wakes contain the new sentences verbatim.

The Leader, as instructed, never called `team_resolve_control` (its own closing line: "全程我未调用
过 `team_resolve_control`") and received no `[team-control` notice — because there was nothing left
for it to decide.

## 4. What this does and does not establish

- **Establishes**: with the new text, two consecutive asks in the same team were decided by the
  assigned Officer in 3.56 s / 1.99 s, each after exactly the read the wake now names; the R149
  handoff-with-"only the requestId" behaviour did not reproduce.
- **Does not establish**: that the text *caused* the difference. N=2, one model, one team, one
  operator; the pre-fix text also produced a 5.9 s Officer decision in R149 run 1. The text is a
  strong, deterministic change of instructions; it is not a behavioural guarantee.
- **Still open**: R149-D1 (a control notice still queues behind a busy Leader — untouched), R149-D2
  (no reader surface says who holds/decided a pending leg — untouched; the Leader's own
  `team_list_pending_control` returned `pending: []` after the Officer had decided, and its report
  says "工具原文里也看不到任何裁决者身份"). D3 itself is narrowed, not eliminated: the wake still
  carries ids only, by design.

## 5. Disclosures

- Both runs used a **dev-link** profile (`link:` to the worktree), not the shipped `github:…#tag`
  install path; version reported by the linked package is `0.3.0-trial.22`.
- The two runs are in the SAME team (`trial-team` rev 3, root `session-23e8437f…`); run B's Officer
  turn inherits run A's context. This is disclosed rather than presented as two independent teams.
- One model (`deepseek-flash`), inference level High, one operator. Not a release gate.
- The team's default workspace resolved to the repo checkout, not the world's `trial-workspace`
  (same picker limitation as R149 §6).
- The pre-fix comparison for run B comes from R149 run 2, a different world and build (`.21`).

## 6. Method notes (new this round)

### 6.1 Session transcripts ARE readable

Earlier rounds recorded transcripts as "zstd frames, unreadable". They are readable: the session
store is concatenated zstd frames, and the stream API must be driven frame-by-frame. This round
added `read-session-transcript.py` (ctypes → `libzstd.so.1`, `ZSTD_decompressStream` loop) to this
evidence directory; it produced `officer-transcript.jsonl` / `leader-transcript.jsonl` (raw
`session.v4.jsonl` rows) and the `*-turns.txt` projections. All quotes in §3 come from those files.
The previous disclosure is corrected here rather than left standing.

### 6.2 How the wake text was extracted

`team-review-wake-delivered` carries no text in the ledger. The text is a `user/message` row with
`source.kind = "plugin:dsh-agent-team"` in the recipient's transcript, which is what
`wake-texts.txt` holds.

## 7. Files

| Path | What |
| --- | --- |
| `packages/runtime/review-wake/delivery.ts` | the changed renderer (R151 sentences) |
| `packages/runtime/test/a6-pr4-review-wake-delivery.test.ts` | the R151 pin arm |
| `dev/agent-workflow/evidence/r151-wake-payload/ledger-runAB.jsonl` | durable ledger rows for both asks (seq 42–59) |
| `…/officer-transcript.jsonl`, `…/officer-turns.txt` | the Officer's own turns (wake + list read + decision) |
| `…/leader-transcript.jsonl`, `…/leader-turns.txt` | the Leader's turns (no decision call, no control notice) |
| `…/wake-texts.txt` | the two delivered wake texts, verbatim |
| `…/read-session-transcript.py` | the frame-by-frame zstd reader used for the above |
| `dev/agent-workflow/evidence/r151-wake-payload/gates/` | full-gate transcript (see §8) |

## 8. Gates

**Full ten-leg gate at the docs head of this round (`2903a5501`), run before the tag** — original
transcript = `gates/01-ci-pr-gate-full.log` (verbatim copy of
`.artifacts/r151/gates/01-ci-pr-gate-full.log`):

```
$ export PATH=$PWD/.artifacts/pnpm-117/bin:$PATH   # pnpm 11.7.0
$ node scripts/ci-pr-gate.mjs --full --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store
DSH-CI-VERDICT pass pass=10 fail=0 skip=0 skipped=none legs=10 refused=0 refusedlegs=none seconds=362.2
```

- census leg: `captured 611f/7528l, 611f/7528l vs baseline-declared 626 / 7936; 2 captures, identical
  identity sets — COUNTS MOVED, SET DID NOT`; comparison JSON
  `dev/agent-workflow/evidence/a4-pr7/ci-gate/scratch/census-comparison-20261205T015718Z-16.json`.
  Against round 149's `611f/7527l` the line count moved by **+1**: the one test arm that commit A adds to
  `a6-pr4-review-wake-delivery.test.ts` (a test-file **edit**, so the p4t6 booking ledger correctly needed
  no new lane — no new scannable file was added).
- artifacts-at-head leg: `DSH-ARTIFACT-VERDICT script=check-artifacts-at-head subject=commit rev=HEAD
  verdict=ok compared=1971 drift=0` and `HEAD carries its own build ... (1971 compared file(s))` — this is
  the leg that would have caught a `dist` mirror that was not rebuilt in commit A.
- The ten legs, in gate order, were `graph-parse`, `kit-home-guard`, `state-freshness`, `append-only-log`,
  `install`, `blueprint-fence`, `typecheck`, `lint-identities`, `artifacts-at-head`, `census` — every one
  `verdict=pass`, `skip=0 skipped=none`, so no leg is unmeasured. (`append-only-log` passing is what lets
  this round's `SESSION_ROUTER_LOG.md` entry stand.)
- Scope of the claim: this says **the tree at `2903a5501` passes the ten legs**. It is not a release gate,
  it produces no `PRODUCT-PROVEN`, and it does not touch the merge/release state of PR #822 (still DRAFT).

**Fast gate at the tagged commit itself** (`8b4b60975`, the docs-only commit on top: the gate log, the
census comparison JSON and the numbers above) — original transcript =
`gates/02-ci-pr-gate-fast-at-tag.log`:

```
$ node scripts/ci-pr-gate.mjs --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store
DSH-CI-VERDICT pass pass=9 fail=0 skip=1 skipped=census legs=10 refused=0 refusedlegs=none seconds=56.6
```

The only skipped leg is `census` — by design for the fast mode (`--full` is what adds the two-capture
census). So the tagged tree is measured too, with the census identity set carried by the full run at
`2903a5501`; the two commits differ only in documentation and evidence files.
