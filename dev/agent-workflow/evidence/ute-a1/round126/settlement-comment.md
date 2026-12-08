[dated settlement, 2026-11-26T04:20:37Z]

Settlement for `8c5fcb5055bf742a9a6d7087282d96f72b12610f`.

**The version gate is green at a frozen candidate SHA — first end-to-end exercise.**

Round 125's dispatch passed the gate (62 judges) but the job died in the binding step: it parsed the verdict with `require()` on a bare relative path. Round 126 changes only that (fs.readFileSync + JSON.parse; the binding assertions unchanged).

The frozen-SHA run `45752072811` (`gh workflow run candidate-acceptance.yml -f head=23435646228553715ae51fee98357f5927f69ab1`):

```
CANDIDATE-GATE pass host=legacy judges=31 proven=30 known-refuted=1 env-limited=0 drivers=4 records=8 agreement=true
CANDIDATE-GATE pass host=next   judges=31 proven=30 known-refuted=1 env-limited=0 drivers=4 records=8 agreement=true
CANDIDATE-GATE pass hosts=legacy,next judges=62 proven=60 known-refuted=2 env-limited=0
```

Both jobs success, including `version-gate (Required at frozen candidate SHA)` — the receipt was published, bound to the SHA, and verified. Restoring the referenced verdict from the run bundle makes it locally checkable:

```
VERSION-GATE-VERIFY pass head=2343564622… hosts=legacy,next proven=60 known-refuted=2 env-limited=0   EXIT=0
```

Consequence, stated exactly: the rows the 31 judges cover (C2, C3, C5, C6, C8, C9, C12, C13 fs/subprocess base faces; C7 and C14b partially) are now **CANDIDATE-ACCEPTED at that SHA**. **No row is PRODUCT-PROVEN** — that still needs the owner's release-branch protection rule naming the `version-gate` context; no rule is applied and no release ref exists. The hosted Required set grades a PR merge commit, not the frozen SHA (round 124).

The only non-PROVEN judge remains the approved product-scope refusal `d4:ask-execute-process` (SCOPE-subprocess-ask.md).

PR #822 remains DRAFT; nothing merged, released or deployed.
