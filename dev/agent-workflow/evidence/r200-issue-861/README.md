# r200 — ISSUE #861, the TERMINAL half: a notice when a HELD review is decided

Round 200 (2026-12-07). Product fix on branch `vnext/a1-cut`, commit `c10f10f68`.

## What #861 actually is (two halves)

1. **Copy half — already fixed in source, not shipped.** `292d9ecbb` rewrote the
   hold notice (`packages/runtime/alpha6/notifier.ts:126-170`): "grants and
   refuses nothing by itself" and a human `team_resolve_control` named as a legal
   terminal decision. `git grep` in tag `v0.3.0-trial.48` returns 0, so the next
   tag carries it.
2. **Terminal half — was genuinely missing.** A hold notice is a one-shot
   transcript message (`recordReviewHold`). The human decision that later settles
   the durable request wrote only its `control-decision-recorded` ledger row, so a
   Leader that had been told "ON HOLD" kept that text forever with nothing saying
   it had been decided.

## Fix (this round)

| File | Change |
| --- | --- |
| `packages/runtime/control/types.ts` | `ControlReviewEvent` gains `{kind:'decision-recorded', rootSessionId, requestId, decision}` (visibility-only projection; documented as never authority). |
| `packages/runtime/control/service.ts` | `commitDecision` — the ONE choke point every durable decision passes through — emits that event AFTER the ledger row lands, in the same `try/catch` contract as the other review events (a throwing sink cannot fail the decision). |
| `packages/runtime/alpha6/notifier.ts` | `renderLeaderReviewHoldResolvedNotice({request, decision})`: names decision value, decider (`human:<id>` / `instance:<id>`), `decisionSequence`, `decidedAt`, optional `reason` / `terminalReason` / `note`, and says it decides nothing. |
| `packages/runtime/src/plugin/vnext/root.ts` | The review-event sink handles `decision-recorded`: delivers the terminal notice ONLY when the same request has a durable `review-held` fact (no hold ⇒ nothing to close), reading the request record from the control state. Exactly once per committed decision. |

No authority change: the decision row is already durable when the event fires; the
notice adds a root-session message, nothing else. No upstream patch; no wire
field (`reviewEvents` is an in-process port).

## Evidence

- **End-to-end, real booted root** (`packages/runtime/test/a6-root-wiring.test.ts`,
  new leg): boot with one Officer + one worker; retire the Officer through the
  durable CAS (`memberInstances.commitTransition`, RUNNING → ARCHIVED) so the next
  ask routes to `hold` under `whenOfficerUnavailable: hold`; observe the hold
  notice; a HUMAN resolves the same durable request; observe EXACTLY ONE terminal
  notice carrying the decision row; assert the notice count is exactly 2.
- **RED-FIRST, measured** (not argued): with the sink branch disabled
  (`if (false && event.kind === 'decision-recorded')`) the leg fails by timing out
  at `count=1` — `notice never arrived (count=1 …)`. Restored branch → passes.
- **Service contract** (`packages/runtime/test/c1-control-notification.test.ts`,
  case 8): exactly one event per committed decision, none on request creation, and
  a THROWING `reviewEvents` sink cannot fail the decision.
- **Renderer** (`packages/runtime/test/a6-pr6-notifier.test.ts`): field-by-field,
  human vs instance decider, `terminalReason`, determinism, and no stale
  "ON HOLD" claim in the terminal text.
- **Gate** (`DSH-CI-VERDICT`, logs in `.artifacts/r200-impl/`):
  `pass=10 fail=0 skip=0 skipped=none legs=10 refused=0` `seconds=305.3`,
  `artifacts-at-head … verdict=ok compared=1976 drift=0`.
  The first gate run was RED for a tooling reason, not a code one:
  `artifacts-at-head` refused with `store-not-writable` because the new
  `--store-dir` did not exist yet (`accessSync(W_OK)` on a missing dir throws).
  Pre-created the dir and re-ran the FULL gate; that green run is the authority
  (the red log is kept as `.artifacts/r200-impl/gate.log`).

## Not claimed

- No live install/trial has run this build yet; the shipped tag `.48` still has
  the old hold copy AND no terminal notice.
- "Exactly once" holds per committed decision in-process. A decision is written
  once per request (the first decision is authoritative), so no replay exists to
  duplicate; a restart does not replay `commitDecision`.
- The notice is delivered through the ordinary root-control notification seam; if
  that seam is absent in a composition (no `deliverRootControlNotification`), the
  sink returns without delivering — and that composition also had no hold notice
  to close.
