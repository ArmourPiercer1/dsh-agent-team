## Root cause (measured, round 132)

The v5 trial blueprint `trial-team@1` carried

```yaml
builtinToolDeny: [subagent, subagent_fork, interrupt_agent, list_agents, send_message, lsp, pwsh]
```

On the rc.5 tool runtime `tools.restrict({ deny })` accepts only `globals ∪ the agent's inherited
(preset) scope`. `interrupt_agent`, `lsp` and `pwsh` are not loaded in this profile, so the call
threw:

```
bootstrap FAILED: Error: tools.restrict() names unknown global tools "interrupt_agent", "lsp", "pwsh"
```

The throw happened inside the leader's setup, after the durable create had already minted
`TeamSession + team-root binding + Leader`, so readiness stayed `failed` for the process lifetime.
Nothing recorded WHY on the durable row, and both boot caches (`root.boot`, agent-bindings
`bootPromise`) were sticky, so a retry was impossible without a new `rootSessionId`. That is the
reported "hard failure, unrecoverable, no self-healing" state.

## What changed

1. **Authoring-time refusal (typed, before boot).** `intent.probe` now assesses every
   `capabilities.builtinToolDeny` name against the REAL observed surface
   (`globals ∪ scopeParentOf(agent)`), using the public `toolSurfaceNames` reader (no hardcoded
   allowlist, no version table). An un-denyable name becomes a `complete: true` **FATAL**
   `builtinToolDeny:<templateId>:<name>` row carrying `TOOL_DENY_UNKNOWN_NAME` and the reason
   (`preset/agent-scope tool: not denyable here` vs `not loaded in this profile`). No surface is
   never a pass: it is `TOOL_DENY_SURFACE_UNAVAILABLE`, also FATAL. `validate-save` applies the
   same rule (`--tool-surface`, or `toolSurface`), so the blueprint-authoring skill's claim is now
   literally true.
2. **Degrade, do not kill.** The boot glue partitions the list; a not-denyable name is dropped,
   the rest is applied, and the drop is recorded as `outcomes.bootWarnings` (name, reason, bound
   revision) on the durable compatibility row — visible, not silent, and NOT `BLOCKED_WARNING`
   (a degraded deny must not block new work). The pre-existing bad row therefore boots with the
   SAME `rootSessionId`; no data migration.
3. **Truthful, self-healing readiness.** A LIVE boot failure is recorded as a durable
   `boot-runtime` FATAL marker. Every refused remote method now answers
   `boot failed: <code> <detail>` (frozen `internal-error` envelope, `reason: runtime-not-ready`),
   and the next non-catalog call gets ONE bounded re-boot. The call is served only after readiness
   truly reaches `ready` — BP-G is not weakened. An existing Team is never silently replaced.
4. **No dirty durable writes on a failed FIRST boot.** A live-boot failure in the create phase
   deletes only the rows that attempt minted, so the next open resolves to `create` again. A
   pre-live governance/admission refusal is NOT a runtime boot failure: the existing laws (minted
   row NOT-LIVE; refused resume writes nothing) are preserved.
5. **Open path transaction.** A resume re-binds the durable snapshot to a CHANGED anchor only when
   the bound revision is known-bad (durable boot-failure marker, OR a deny warning pinned to that
   bound revision, OR static deny inadmissibility under a complete surface), the anchor is
   `runnable` with the SAME blueprintId, and the document really changed. It never re-binds an
   unchanged document and never binds a revision whose boot failed while the document stayed the
   same. The new anchor is frozen first, then one conditioned durable `rebindBlueprint` write.

## Exact recovery path for a row already stuck at the reported state

Install the fixed build, keep the SAME `rootSessionId` and the SAME persisted bad row, and start
the host once: the boot degrades the three unloaded names (warning on the row), readiness is
`ready`, and `/team-remote` serves. If the author then repairs the anchor to a new revision, the
next open re-binds the same Team to the frozen repaired revision (measured: `trial-team@1` →
`trial-team@2`). Repairing the source only (no new revision) also boots: the bad revision is
degraded, not replayed as a hard failure.

## Evidence (isolated `DSH_HOME`, port 3187; no `~/.dsh`, no `:3080`)

`dev/agent-workflow/evidence/r132-issue823/` — README plus:
`01-prefix-boot-failure.log` (published `v0.3.0-trial.4` reproduces the exact throw),
`02-prefix-remote-failure.log` (pre-fix generic not-ready answer),
`04-fixed-boot-degraded.log` + `05-fixed-remote-probe.log` (same bad row boots; probe FATAL,
row `OPEN` with `bootWarnings`), `06-fixed-boot-repaired.log` + `07-recovered-remote.log`
(same root re-bound to `trial-team@2`), `09-authoring-and-invalid-controls.log`,
`10-denyable-control-b.log`, `11-boot-failed-and-retry.log`, `12-durable-after-recovery.json`.

New collected lanes: `issue823-tool-deny.test.ts` (6), `issue823-boot-recovery.test.ts` (5),
`tool-deny-admission.test.mjs` (5). Gates: see `13-gates.txt` and the settlement comment on the
HEAD commit. PR #822 stays DRAFT; no PRODUCT-PROVEN claim; #823 is not closed by this comment.
