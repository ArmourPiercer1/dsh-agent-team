/**
 * ISSUE #830 (round 138) — the Alpha.6 review-wake facts must not break
 * `team.getProjection` for the Team that received a routed ask.
 *
 * DEFECT (found live, round 138). The Alpha.6 review-wake delivery lane
 * appends two durable facts per routed ordinary ask
 * (`src/plugin/vnext/review-wake-delivery.mjs`):
 *
 *   * `team-review-wake-routed`    — the delivery intent (which request, which
 *                                    Officer instance/session), and
 *   * `team-review-wake-delivered` — the confirmation, written only after the
 *                                    Officer session ACCEPTED the wake.
 *
 * Neither fact type was in the host's closed `FACT_TYPE_CATEGORY` map
 * (`src/plugin/projection-source.ts`), so the projection fold threw
 * `TEAM_PROJECTION_SOURCE_LEDGER_CATEGORY_UNKNOWN` on EVERY projection read
 * once a Team had routed a single ask — and because the ledger is append-only,
 * the Team's projection stayed broken forever. Round 136's live check read the
 * projection BEFORE any ask existed, so it passed; round 138's live run read it
 * AFTER the first routed ask and got `internal-error` from the remote mount
 * (the untyped `Error` the port throws for an unmapped category).
 *
 * WHY THE EXISTING GUARD MISSED IT: `a4pr0a-fact-type-closed-set.test.ts`
 * scans tracked `.ts` production sources only; this lane's writers are `.mjs`.
 * That structural gap is disclosed in the fix's comment; THIS test is the
 * wake pair's guard (the same composition shape as
 * `a4pr0a-abandon-projection-closure.test.ts`: production writer type via a
 * raw durable append, production read port, frozen eight-category shape).
 *
 * Run from the repo root: `pnpm vitest run packages/runtime/test/r138-review-wake-projection.test.ts`.
 */

import { describe, expect, it } from 'vitest'
import { parseRootSessionId } from '../../contracts/src/index.js'
import {
  P6T4_ROOT,
  createP6T4World,
  destroyP6T1World,
  writeRawControlFact,
} from './p6t4-helpers.js'
import { createTeamDomainReadPort } from '../src/plugin/projection-source.js'

/** The two fact types the wake lane writes. Pinned as LITERALS on purpose:
 *  this test guards the composition (writer's type vs the reader's category
 *  map), so a silent rename of the `.mjs` constant is a red test rather than
 *  a vacuous guard. */
const WAKE_ROUTED = 'team-review-wake-routed'
const WAKE_DELIVERED = 'team-review-wake-delivered'

/** The same template rows production injects through `readPortDeps`
 *  (`src/plugin/root.ts`); only the deps are supplied here. */
const PORT_DEPS = {
  templates: () =>
    [
      { kind: 'leader', templateId: 'leader', displayName: 'leader', contextPolicy: 'persistent' },
      { kind: 'member', templateId: 'worker', displayName: 'Worker', contextPolicy: 'persistent' },
    ] as never,
  policyState: () => 'default' as const,
}

/** The eight frozen categories (contracts/projection/states.ts). */
const CATEGORY_KEYS = [
  'team',
  'member',
  'lifecycle',
  'message',
  'control',
  'policy',
  'compatibility',
  'progress',
] as const

function readLedger(domain: never): { totalEntries: number; byCategory: Record<string, number> } {
  const port = createTeamDomainReadPort(domain, PORT_DEPS)
  const source = port.readProjectionSource(parseRootSessionId(P6T4_ROOT))
  return source.ledger as unknown as {
    totalEntries: number
    byCategory: Record<string, number>
  }
}

const scenario = await (async () => {
  const world = await createP6T4World('r138-wake-projection', ['leader', 'worker'])
  try {
    // Realistically shaped wake rows, appended exactly as the delivery lane
    // writes them (the same root, the same payload field names).
    const routedSequence = await writeRawControlFact(world, WAKE_ROUTED, {
      action: 'review-wake',
      requestId: 'ctrl-r138-wake',
      requestToken: 'review-wake:team-root:inst-officer:1:a6wake%3Av1%3A1%3Adeadbeef',
      recipientInstanceId: 'inst-officer',
      deliveredToSessionId: 'session-team-child-r138',
      routeRole: 'officer',
    })
    const deliveredSequence = await writeRawControlFact(world, WAKE_DELIVERED, {
      action: 'review-wake',
      requestToken: 'review-wake:team-root:inst-officer:1:a6wake%3Av1%3A1%3Adeadbeef',
      recipientInstanceId: 'inst-officer',
      deliveredToInstanceId: 'inst-officer',
      deliveredToSessionId: 'session-team-child-r138',
      factSequence: routedSequence + 1,
    })
    const ledger = readLedger(world.domain as never)
    return { routedSequence, deliveredSequence, ledger }
  } finally {
    destroyP6T1World(world)
  }
})()

describe('ISSUE #830: the Alpha.6 review-wake pair is classified, not fatal to the projection', () => {
  it('the wake rows really landed on the durable ledger (the defect is executed, not inferred)', () => {
    expect(scenario.routedSequence).toBeGreaterThan(0)
    expect(scenario.deliveredSequence).toBeGreaterThan(scenario.routedSequence)
  })

  it('the production read port projects a Team that received a routed wake', () => {
    expect(scenario.ledger.totalEntries).toBeGreaterThanOrEqual(2)
    expect(Object.keys(scenario.ledger.byCategory).sort()).toEqual([...CATEGORY_KEYS].sort())
  })

  it('both wake facts are classified into the frozen `control` category', () => {
    expect(scenario.ledger.byCategory.control ?? 0).toBeGreaterThanOrEqual(2)
  })

  it('the eight-category sum invariant still holds (totalEntries == sum(byCategory))', () => {
    const sum = Object.values(scenario.ledger.byCategory).reduce((acc, value) => acc + value, 0)
    expect(sum).toBe(scenario.ledger.totalEntries)
  })
})
