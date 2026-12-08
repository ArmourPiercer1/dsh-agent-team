# Round 192 — #848 headless Leader entry, #855 per-(member,tool) I/O scope

- `ci-gate-red-census-t12m4.log` — the FIRST gate run on the #848 fix (commit `4ebfec4af`).
  Verdict: `DSH-CI-VERDICT fail pass=9 fail=1 … seconds=306.9`. The census leg caught a real
  regression the seam-level test missed: `t12m4-remote-mount` scenario 4 (a host with no
  `webServer` service whose `connection.rpc.handle` reports a REAL channel conflict) was
  silently downgraded to `skipped`. NEW RED, quoted verbatim in the log.
- `ci-gate-green.log` — the gate on the narrowed fix (`a0701ae74`):
  `DSH-CI-VERDICT pass pass=10 fail=0 skip=0 … legs=10 seconds=325.2`,
  `DSH-ARTIFACT-VERDICT script=check-artifacts-at-head … verdict=ok compared=1976 drift=0`
  ("HEAD carries its own build").
- `pertool-io-check.md` — read-only static recon behind issue #855 (authoring carrier, compile
  formula, process-class refusal, runtime adjustment path, invariant anchors).
- `gov-surface-check.md` — independent check of the four claims an external tester made about the
  `.48` governance surface (toolBindings scope, 7-name permission set, ask cadence, PTY vs fresh
  subprocess for `bash`).

Both recon reports are static reading only: no host was booted, no browser was driven, and
nothing in them is a PASS claim about runtime behaviour.
