/**
 * PoC S-1 probe #2 — two independent `terminals` DOMAINS in ONE root Context tree.
 *
 * This is the shape a per-(member, tool) process face needs: one vendor
 * `TerminalSessionService` per face, each on its own isolate chain, the pair living under
 * ONE root. The backend is a LABELLED double (no PTY, no kernel) — this probe measures the
 * SERVICE/domain layer only, not confinement.
 *
 * Run:
 *   node docs/plans/memo/execution-plane-20261207/poc/s1/probe-two-pty-domains.mjs
 */
import { Context } from '/home/armourpiercer/projects/dsh-agent-team-lane-2/node_modules/.pnpm/@deepseek-ai+cordis@4.0.4_@deepseek-ai+cordis-plugin-include@1.0.9_@deepseek-ai+cordis-plugin-loader@1.0.5/node_modules/@deepseek-ai/cordis/lib/index.js'
import { TerminalSessionService } from '/home/armourpiercer/projects/dsh-agent-team-lane-2/node_modules/.pnpm/@deepseek-ai+dsh-terminal@0.2.0-rc.2_@deepseek-ai+cordis@4.0.4_@deepseek-ai+dsh-agent@0_627b5971d1473ad78965a000a5c03c2b/node_modules/@deepseek-ai/dsh-terminal/lib/index.js'

const out = []
const rec = (k, v) => out.push({ k, v })

/** A labelled double backend: same `type` on both faces, different tag per face. */
const fakeBackend = (tag) => ({
  type: 'a5sf-governed-shell',
  async spawn(req) {
    return {
      motd: `${tag}:${req.sessionId}`,
      pid: req.sessionId,
      status: () => ({ kind: 'running' }),
      async close() {},
      write() {},
      async read() { return { delta: '', done: true } },
      async kill() {},
      startSend() { return { write() {}, async close() {} } },
    }
  },
})

const root = new Context()
// The vendor service admits only an owner the `agents` service recognises, and it reads the
// owner's own fiber effect (dsh-terminal/lib/index.js:229-241). Both are DOUBLES here: this probe
// measures service/domain multiplicity, not agent liveness.
const disposers = []
const owner = {
  id: 'member-session-1',
  ctx: {
    effect(fn) { disposers.push(fn); return () => {} },
  },
}
root.provide('agents', { get: (id) => (id === owner.id ? owner : undefined) })

// Two face chains, exactly the nesting `installMemberIoProviders` already performs for one
// Member (install.ts:499-519) and what a per-binding realm would need (install.ts:904).
const chainA = root.isolate('fs', Symbol('binding:bash')).isolate('terminals', Symbol('face:bash'))
const chainB = root.isolate('fs', Symbol('binding:pwsh')).isolate('terminals', Symbol('face:pwsh'))

const svcA = new TerminalSessionService(chainA)
const svcB = new TerminalSessionService(chainB)
svcA.registerBackend(fakeBackend('A'))
svcB.registerBackend(fakeBackend('B'))

rec('A backends', svcA.listBackends())
rec('B backends', svcB.listBackends())

const a1 = await svcA.spawn(owner, { type: 'a5sf-governed-shell' })
const b1 = await svcB.spawn(owner, { type: 'a5sf-governed-shell' })
rec('A session id', a1.sessionId)
rec('B session id', b1.sessionId)
rec('A motd', a1.motd)
rec('B motd', b1.motd)
rec('A list length', svcA.list(owner).length)
rec('B list length', svcB.list(owner).length)
// Both registries number their own sessions from 1, so the ids COLLIDE by design: the id is only
// unique per service instance, never per type. What must not leak is the session OBJECT/its face.

// `startSend` is deliberately NOT driven here: the vendor contract needs a real operation
// handle, and the "one send at a time" law this PoC depends on lives in the TEAM face, per
// SESSION (packages/runtime/team-services/src/terminal.ts:91 and :521) — it is evidenced by
// source, not by this double. What is measured here is only the DOMAIN multiplicity.

// Cross-instance isolation: A must refuse an id it never published, and each registry must hold
// exactly ONE session even though both were spawned for the SAME owner.
let crossErr = null
try { svcA.startSend(owner, 'pty-99', { text: 'x' }) } catch (e) { crossErr = e.code ?? e.message }
rec('A refuses an unpublished id', crossErr ?? 'accepted (NOT EXPECTED)')
rec('A list length (same owner as B)', svcA.list(owner).length)
rec('B list length (same owner as A)', svcB.list(owner).length)

// Same chain, second instance = the ONLY real collision (double provide on one chain).
let sameChainErr = null
try {
  const svcC = new TerminalSessionService(chainA)
  svcC.registerBackend(fakeBackend('C'))
} catch (e) { sameChainErr = e.message }
rec('second terminals instance on chainA', sameChainErr ?? 'accepted (NOT EXPECTED)')

// Negative control: ids are per-INSTANCE counters, not a global sequence.
rec('A ids', svcA.list(owner).map((s) => s.sessionId))
rec('B ids', svcB.list(owner).map((s) => s.sessionId))

console.log(JSON.stringify(out, null, 2))
