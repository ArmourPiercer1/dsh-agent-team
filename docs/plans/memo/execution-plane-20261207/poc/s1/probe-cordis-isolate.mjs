/**
 * PoC S-1 probe #1 — is a Cordis service a per-TYPE singleton, or a per-(name, isolation-label) slot?
 *
 * Reads the host's vendor Cordis (DSH 0.2.0-rc.2 → @deepseek-ai/cordis@4.0.4) READ-ONLY from the
 * shared install's node_modules. No DSH boot, no DSH_HOME, no writes outside this directory.
 *
 * Run:
 *   node docs/plans/memo/execution-plane-20261207/poc/s1/probe-cordis-isolate.mjs
 */
import { Context } from '/home/armourpiercer/projects/dsh-agent-team-lane-2/node_modules/.pnpm/@deepseek-ai+cordis@4.0.4_@deepseek-ai+cordis-plugin-include@1.0.9_@deepseek-ai+cordis-plugin-loader@1.0.5/node_modules/@deepseek-ai/cordis/lib/index.js'

const out = []
const record = (k, v) => out.push({ k, v })

const root = new Context()

// (1) Two SIBLING isolates of the same service name, each providing its own implementation.
const a = root.isolate('terminals', Symbol('face:bash'))
const b = root.isolate('terminals', Symbol('face:pwsh'))
try {
  await a.plugin({ name: 'face-a', apply(ctx) { ctx.provide('terminals', { tag: 'A' }) } })
  record('sibling-a-provide', 'ok')
} catch (e) { record('sibling-a-provide', `threw: ${e.message}`) }
try {
  await b.plugin({ name: 'face-b', apply(ctx) { ctx.provide('terminals', { tag: 'B' }) } })
  record('sibling-b-provide', 'ok')
} catch (e) { record('sibling-b-provide', `threw: ${e.message}`) }

record('a sees', a.get('terminals')?.tag ?? null)
record('b sees', b.get('terminals')?.tag ?? null)
record('root sees', root.get('terminals')?.tag ?? null)
record('a label === b label', a[Context.isolate].terminals === b[Context.isolate].terminals)
record('a label === root label', a[Context.isolate].terminals === root[Context.isolate].terminals)

// (2) Two provides of the SAME name on the SAME ctx chain — the "one realm, two faces on one chain" shape.
try {
  await root.plugin({ name: 'd1', apply(ctx) { ctx.provide('terminals', { tag: 'D1' }) } })
  await root.plugin({ name: 'd2', apply(ctx) { ctx.provide('terminals', { tag: 'D2' }) } })
  record('same-chain double provide', 'ok (NOT EXPECTED)')
} catch (e) { record('same-chain double provide', `threw: ${e.message}`) }

// (3) Nested isolate: the child inherits the parent's label until it shadows that one name.
const outer = root.isolate('terminals', Symbol('member-terminals'))
const inner = outer.isolate('terminals', Symbol('a5sf-pty-raw'))
record('nested: inner shadows outer terminals label', inner[Context.isolate].terminals !== outer[Context.isolate].terminals)
record('nested: inner keeps the outer fs label', inner[Context.isolate].fs === outer[Context.isolate].fs)

// (4) The same label twice JOINS the two scopes (so re-attaching the SAME face is not a new slot).
const shared = Symbol('shared')
const j1 = root.isolate('terminals', shared)
const j2 = root.isolate('terminals', shared)
record('same label joins scopes', j1[Context.isolate].terminals === j2[Context.isolate].terminals)

console.log(JSON.stringify(out, null, 2))
