/**
 * r193-boot-orphan-adopt.test.ts — issue #858: a failed governed first boot must
 * not brick the DSH_HOME.
 *
 * THE BRICK. The Team rows are minted before the live layer boots
 * (`root.ts` createAndStartTeam), then `boot()`'s CREATE branch calls
 * `agents.create(rootSid)` and IMMEDIATELY `ensureMaterialized(...)` — that
 * second step persists the ROOT SESSION LOG. If boot fails AFTER it (the
 * governed Officer strict admission is the reported case), the rollback deletes
 * the Team rows ONLY, so the next open still resolves to `create` while the
 * session log survives → every later `agents.create` throws upstream
 * `SessionAlreadyExistsError` → the home is unusable forever.
 *
 * THE LAW PINNED HERE. The create branch is `create-OR-ADOPT`, exactly like
 * `createRootAgent` (the B6 retry primitive, agent-bindings.mjs): when the
 * public durability seam says the session already exists, the boot RESUMES it
 * (`cold-root` / `cold-member`) instead of creating it again; when it does not,
 * the create path is byte-identical to before. The seed loop gets the same rule
 * for the same reason (a failure between seeding member A and member A+1 leaves
 * A's log durable).
 *
 * Worlds are built at module load (the plain-node vitest shim forbids async
 * `it()` bodies); `agents.create` is steered to throw the upstream error the way
 * the real factory does for an existing session.
 */
import { describe, expect, it } from 'vitest'
import { createLiveWorld } from './t12a-live-bridge.mjs'

/** The upstream failure a create on an existing session raises. */
function sessionAlreadyExists(sessionId: string): Error {
  const error = new Error(`SessionAlreadyExistsError: session '${sessionId}' already exists`)
  ;(error as Error & { code?: string }).code = 'SESSION_ALREADY_EXISTS'
  return error
}

/** Steer the agents double's create to throw for the bricked ids. */
function brickCreates(
  world: Awaited<ReturnType<typeof createLiveWorld>>,
  bricked: readonly string[],
): { readonly attempted: string[] } {
  const attempted: string[] = []
  const original = world.agents.create.bind(world.agents)
  world.agents.create = async (req: { sessionId: string }) => {
    const sid = String(req.sessionId)
    attempted.push(sid)
    if (bricked.includes(sid)) throw sessionAlreadyExists(sid)
    return await original(req)
  }
  return { attempted }
}

// ── world A: the reported brick — the ROOT session is already durable ───────
const ROOT_A = 'session-r193-orphan-root'
const worldA = await createLiveWorld({
  rootSessionId: ROOT_A,
  persistence: { exists: (sid: string) => sid === ROOT_A },
  configOverrides: { bootPhase: 'create', seedMembers: [] },
})
brickCreates(worldA, [ROOT_A])
let bootAError: unknown = null
await worldA.binding.boot().catch((error: unknown) => {
  bootAError = error
})

// ── world B: the control — nothing is durable, the create path is unchanged ─
const ROOT_B = 'session-r193-fresh-root'
const worldB = await createLiveWorld({
  rootSessionId: ROOT_B,
  persistence: { exists: () => false },
  configOverrides: { bootPhase: 'create', seedMembers: [] },
})
await worldB.binding.boot()

// ── world C: the SEED is durable — the boot died between seeding members ────
const ROOT_C = 'session-r193-orphan-seed-root'
const CHILD_C = 'session-r193-orphan-seed-child'
const worldC = await createLiveWorld({
  rootSessionId: ROOT_C,
  members: [{ instanceId: 'inst-r193seed', childSessionId: CHILD_C, templateId: 'tpl-t12a' }],
  persistence: { exists: (sid: string) => sid === CHILD_C },
  configOverrides: {
    bootPhase: 'create',
    seedMembers: [
      { instanceId: 'inst-r193seed', templateId: 'tpl-t12a', childSessionId: CHILD_C },
    ],
  },
})
brickCreates(worldC, [CHILD_C])
let bootCError: unknown = null
await worldC.binding.boot().catch((error: unknown) => {
  bootCError = error
})

describe('#858 boot create-or-adopt', () => {
  it('A: a durable ROOT session is ADOPTED, the boot does not throw', () => {
    expect(bootAError).toBeNull()
    expect(worldA.records.resumes.map((call) => call.sessionId)).toEqual([ROOT_A])
    expect(worldA.records.creates).toEqual([])
    expect(worldA.records.materialized).toContain(ROOT_A)
    expect(worldA.binding.hasLive(ROOT_A)).toBe(true)
  })

  it('B: a fresh world still takes the CREATE path (no behaviour change)', () => {
    expect(worldB.records.creates.map((call) => call.sessionId)).toEqual([ROOT_B])
    expect(worldB.records.resumes).toEqual([])
  })

  it('C: a durable SEED member session is adopted too, the root still creates', () => {
    expect(bootCError).toBeNull()
    expect(worldC.records.creates.map((call) => call.sessionId)).toEqual([ROOT_C])
    expect(worldC.records.resumes.map((call) => call.sessionId)).toEqual([CHILD_C])
    expect(worldC.binding.hasLive(ROOT_C)).toBe(true)
    expect(worldC.binding.hasLive(CHILD_C)).toBe(true)
  })
})
