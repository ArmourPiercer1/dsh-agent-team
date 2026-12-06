# r198 — issue #860: the member MCP tool-call timeout had no passthrough

Round 198 (2026-12-07). Product fix, `head` = `6526d4e1f` on `vnext/a1-cut`.

## The defect (observed, before the fix)

- `packages/runtime/src/plugin/vnext/agent-bindings.mjs:1546` mounted EVERY
  configured server with a hardcoded `toolCallTimeoutMs: 15_000`; the same
  literal is present in tag `v0.3.0-trial.48` and in the committed dist mirror
  (`packages/runtime/dist/.../agent-bindings.mjs:1546`).
- The row-config `mcpServers[]` entry shape was `{ name, port }` only
  (`packages/runtime/src/plugin/types.ts:167` `TeamPluginMcpServer`,
  `packages/runtime/src/plugin/mcp-supply.ts:24` `RawMcpEntry`). The validator
  never rejected unknown keys, so a hand-written `toolCallTimeoutMs` was
  **accepted and silently ignored** — the worst failure shape (the user
  believes the knob worked).
- Flow verified before touching anything: `configuredMcpServers` returns the raw
  row-config objects (a defensive copy of the ARRAY only); the only other call
  site (`host.ts:3306`) maps `.name` for observability. No normalisation step
  strips an extra key between the row JSON and the mount.
- The shipped value is 15 s, i.e. STRICTER than the reporter's 60 s reading;
  both readings agree on the real defect ("hardcoded, no passthrough"). The
  60 s number is the upstream `mcp-client` default, not ours.

## The fix (additive; default byte-identical)

| file | change |
| --- | --- |
| `packages/runtime/src/plugin/types.ts` | `TeamPluginMcpServer.toolCallTimeoutMs?` (documented as "absent = 15_000 shipped, not upstream's 60_000") |
| `packages/runtime/src/plugin/mcp-supply.ts` | `RawMcpEntry.toolCallTimeoutMs?` + `mcpToolCallTimeoutIssue()` (integer `1..2_147_483_647`); its OWN detail strings for both the `mcpServers` entry and the legacy `mcpServer`; every pre-#860 detail string is unchanged byte-for-byte, and the timeout check runs AFTER the name/port shape check so the old check order and old details still win |
| `packages/runtime/src/plugin/vnext/agent-bindings.mjs` | `toolCallTimeoutMs: server.toolCallTimeoutMs ?? 15_000` |
| `docs/TRIAL-GUIDE.md` | row 10 now states the shipped 15 s default and the per-server knob (`.48` ships without it) |
| tests (extended, no new file) | +10 validator cases in `mcp-supply-config.test.ts`; +2 end-to-end passthrough cases in `multi-mcp-wiring.test.ts` |

Why "end-to-end": the multi-MCP world-1 config now gives server A
`toolCallTimeoutMs: 45_000` while B/C omit it, and the assertion reads the
**recorded mcpClient mount options** through the live bridge double:
A ⇒ 45_000, B ⇒ 15_000. That asserts the mount, not just the validator.

## Gate (this is the only PASS evidence)

`env -u HTTP_PROXY … node scripts/ci-pr-gate.mjs --full --census-captures 2 --store-dir .artifacts/r136-impl/pnpm-store`

```
DSH-CI-VERDICT pass pass=10 fail=0 skip=0 skipped=none legs=10 refused=0 seconds=302.3
head=6526d4e1f   artifacts-at-head compared=1976 drift=0
```
(`.artifacts/r198/gate2.log` — gitignored share; the verdict line is quoted here.)

The FIRST gate run on the same change was RED, and the red was real and
informative: `leg=census` reported `NEW RED(S) 1:
f15-mcp-live-loss.test.ts::§9.2 — the static call-site witness`. That witness
slices a **700-character window** from
`state.mcpMountCtx.plugin(mcpClient,` and requires
`reconnect: MCP_UPSTREAM_RECONNECT_POLICY,` inside it; my 4-line inline comment
pushed that line to offset 808. Fixed by moving the explanatory comment ABOVE
the call site (offset 581, slack 119) instead of touching the witness — the
witness keeps its strength, and its own comment now records why the #860 note
must stay outside the call. (`.artifacts/r198/gate.log` = the red run.)

## Not claimed

- No live world was booted and no real >15 s MCP call was executed. The fix is
  proven at the mount-options boundary, not by a timed-out live call. A timed
  public call is the follow-up proof, not this evidence.
- The DEFAULT stays 15 s. Whether it should be raised is a product ruling and
  is deliberately NOT bundled into this additive change.
