/**
 * P6-T1 S-recovery — the cross-system crash window (Architecture §18,
 * DevPlan §17.3; invariant 46): PREPARED → idempotent effects → ledger fact
 * → COMMITTED, roll-forward never rollback, stable operation identity
 * prevents double-create. The testkit `FileStorageSeam` crash arms (the
 * durable write N+1 throws `CrashFault`, tmp left behind, target untouched)
 * are the fault channel; `restartP6T1World` is the process-restart model
 * (fresh ephemeral ports, same durable medium).
 *
 *  - R1 crash at the CHILD_SESSION_CREATED durable marker (the PREPARED row
 *    is durable, the child effect ran, the child id is NOT yet recorded):
 *    recovery re-drives, the (fresh) factory is called again and idempotency
 *    returns the SAME child, exactly one ledger fact, COMMITTED;
 *  - R2 crash after the child id is recorded: recovery does NOT call the
 *    factory again (the recorded child is authoritative), same child;
 *  - R3 crash after the member record: recovery completes (no factory call);
 *  - R4 crash inside the terminal drive (before any ledger write): recovery
 *    completes (no factory call);
 *  - R5 a COMMITTED operation after a restart replays with replayed:true and
 *    ZERO durable writes;
 *  - R6 a FAILED row (abandoned journal operation) fails LOUDLY
 *    (OPERATION_FAILED with the stored diagnostic) and never roll-forwards;
 *    a new logical operation (new token) creates fine;
 *  - R7 a barrier fault (BARRIER_REJECTED) leaves a PREPARED row with no
 *    child; recovery completes;
 *  - R8 a factory fault (CHILD_SESSION_CREATION_FAILED) leaves a PREPARED
 *    row with no child; recovery completes.
 *
 * Mock-first (ruling R28); top-level-await snapshot pattern.
 *
 * @module @dsh-agent-team/runtime/test/p6t1-recovery
 */

import { describe, expect, it } from 'vitest'
import {
  ACTIVATION_ERROR_CODES,
  activationOperationIdentity,
  countTeamQuota,
  createActivationChildAdapter,
  isActivationError,
} from '../activation/index.js'
import { TEAM_RUNTIME_ERROR_CODES, mapActivationError } from '../admission/index.js'
import { REMOTE_BACKING_ERROR_CODE_SET } from '../../remote/src/handlers/dispatch.js'
import type { ActivationResult, MemberActivationRequest } from '../activation/index.js'
import { createOperationJournal } from '../../storage/operations/index.js'
import { PROVISION_INTENT_TYPE } from '../../storage/provisioning/index.js'
import { OPERATION_PHASES } from '../../storage/schema/index.js'
import {
  P6T1_FIXTURE,
  assertActivationCode,
  createP6T1World,
  destroyP6T1World,
  makeRequest,
  restartP6T1World,
} from './p6t1-helpers.js'
import type { P6T1World } from './p6t1-helpers.js'

const ROOT = String(P6T1_FIXTURE.rootSessionId)

async function runActivate(
  world: P6T1World,
  request: MemberActivationRequest,
): Promise<{ result: ActivationResult | undefined; error: unknown }> {
  try {
    return { result: await world.provider.activate(request), error: undefined }
  } catch (error) {
    return { result: undefined, error }
  }
}

// ---------------------------------------------------------------------------
// R1 — crash at the CHILD_SESSION_CREATED marker (write #4 after seed;
// P8-S4A: the single compatibility authority's inline re-probe writes the
// compatibility row + the team-session generation stamp BEFORE the first
// activation write, so every crash arm below shifts +2 to keep the SAME
// logical crash point — the probe writes are deterministic and idempotent)
// ---------------------------------------------------------------------------
let r1: {
  readonly crashName: string | undefined
  readonly crashCode: string | undefined
  readonly opPhaseAtCrash: string | undefined
  readonly childRecordedAtCrash: string | undefined
  readonly membersAtCrash: number
  readonly oldFactoryCalls: number
  readonly preCrashWrites: number
  readonly recovered: ActivationResult | undefined
  readonly recoverError: unknown
  readonly newFactoryCalls: number
  readonly recoveredPhase: string | undefined
  readonly recoveryTables: string[]
  readonly recoveryLedgerEntries: number
  readonly recoveryTotalWrites: number
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r1')
  const world = await createP6T1World('p6t1x-r1')
  try {
    const request = makeRequest({ requestToken: 'tok-p6t1-r1' })
    // +3 (was +1 pre-P8-S4A): crash on the child-marker write, unchanged
    // logical point after the probe's 2 compatibility writes.
    world.seam.armCrashAfterWrites(world.seedWriteCount + 3)
    const crashed = await runActivate(world, request)
    const opRow = world.domain.repositories.operations.get(identity.operationId)
    const crashSnapshot = {
      crashName: crashed.error instanceof Error ? crashed.error.name : String(crashed.error),
      crashCode:
        crashed.error instanceof Error
          ? ((crashed.error as { code?: unknown }).code as string | undefined)
          : undefined,
      opPhaseAtCrash: opRow?.phase,
      childRecordedAtCrash: opRow?.childSessionId === undefined ? undefined : String(opRow.childSessionId),
      membersAtCrash: world.domain.repositories.memberInstances.list(ROOT).length,
      oldFactoryCalls: world.childFactory.calls.length,
      preCrashWrites: world.seam.writeCount - world.seedWriteCount,
    }
    // Process restart: fresh ephemeral ports, same durable medium.
    const restarted = await restartP6T1World(world)
    try {
      const recoveredRun = await runActivate(restarted, request)
      const recoveredRow = restarted.domain.repositories.operations.get(identity.operationId)
      const writes = restarted.writesSinceSeed()
      r1 = {
        ...crashSnapshot,
        recovered: recoveredRun.result,
        recoverError: recoveredRun.error,
        newFactoryCalls: restarted.childFactory.calls.length,
        recoveredPhase: recoveredRow?.phase,
        recoveryTables: writes.map((w) => w.table),
        recoveryLedgerEntries: writes.filter(
          (w) => w.table === 'ledger' && /^\d+$/.test(w.key),
        ).length,
        recoveryTotalWrites: writes.length,
      }
    } finally {
      await destroyP6T1World(restarted)
    }
  } finally {
    await destroyP6T1World(world).catch(() => undefined)
  }
}

describe('P6-T1 R1: crash at the child-session durable marker — recovery roll-forwards', () => {
  it('the crash leaves exactly the PREPARED row (no child recorded, no member, one factory call)', () => {
    expect(r1.crashName).toBe('TeamDomainError')
    expect(r1.crashCode).toBe('SEAM_FAILURE')
    expect(r1.opPhaseAtCrash).toBe(OPERATION_PHASES.PREPARED)
    expect(r1.childRecordedAtCrash).toBe(undefined)
    expect(r1.membersAtCrash).toBe(0)
    expect(r1.oldFactoryCalls).toBe(1)
    // P8-S4A: 3 writes precede the crash point now (compatibility row +
    // generation stamp + the PREPARED row); the crash point itself is
    // unchanged (the child-marker write).
    expect(r1.preCrashWrites).toBe(3)
  })

  it('recovery re-drives to COMMITTED: the fresh factory is called once and returns the SAME child', () => {
    expect(r1.recoverError).toBe(undefined)
    const result = r1.recovered
    if (result?.kind !== 'activated') {
      throw new Error(`R1: expected activated after recovery, got ${String(result)}`)
    }
    const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r1')
    expect(result.instanceId).toBe(identity.instanceId)
    expect(result.operationId).toBe(identity.operationId)
    expect(result.replayed).toBe(false)
    expect(result.ledgerSequence).toBeGreaterThan(0)
    expect(r1.newFactoryCalls).toBe(1)
    expect(r1.recoveredPhase).toBe(OPERATION_PHASES.COMMITTED)
  })

  it('recovery performs exactly the remaining durable writes (child marker, member, binding, 3 ledger, G8-S1 stamp, commit) and ONE ledger fact', () => {
    const tables = r1.recoveryTables.filter((t) => t !== 'ledger')
    expect(tables).toEqual([
      'operations',
      'member_instances',
      'session_bindings',
      'team_sessions',
      'operations',
    ])
    expect(r1.recoveryLedgerEntries).toBe(1)
    expect(r1.recoveryTotalWrites).toBe(8)
  })
})

// ---------------------------------------------------------------------------
// R2 — crash after the child id is recorded (write #5 throws; +2 shift:
// the P8-S4A compatibility probe writes precede every activation write)
// ---------------------------------------------------------------------------
let r2: {
  readonly crashName: string | undefined
  readonly crashCode: string | undefined
  readonly opPhaseAtCrash: string | undefined
  readonly childRecordedAtCrash: string | undefined
  readonly membersAtCrash: number
  readonly newFactoryCalls: number
  readonly recoveredChild: string | undefined
  readonly recoverError: unknown
  readonly recoveredPhase: string | undefined
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r2')
  const world = await createP6T1World('p6t1x-r2')
  try {
    const request = makeRequest({ requestToken: 'tok-p6t1-r2' })
    // +4 (was +2 pre-P8-S4A): same logical point (member-record write).
    world.seam.armCrashAfterWrites(world.seedWriteCount + 4)
    const crashed = await runActivate(world, request)
    const opRow = world.domain.repositories.operations.get(identity.operationId)
    const crashSnapshot = {
      crashName: crashed.error instanceof Error ? crashed.error.name : String(crashed.error),
      crashCode:
        crashed.error instanceof Error
          ? ((crashed.error as { code?: unknown }).code as string | undefined)
          : undefined,
      opPhaseAtCrash: opRow?.phase,
      childRecordedAtCrash: opRow?.childSessionId === undefined ? undefined : String(opRow.childSessionId),
      membersAtCrash: world.domain.repositories.memberInstances.list(ROOT).length,
    }
    const restarted = await restartP6T1World(world)
    try {
      const recoveredRun = await runActivate(restarted, request)
      const recoveredRow = restarted.domain.repositories.operations.get(identity.operationId)
      r2 = {
        ...crashSnapshot,
        newFactoryCalls: restarted.childFactory.calls.length,
        recoveredChild:
          recoveredRun.result?.kind === 'activated' ? recoveredRun.result.childSessionId : undefined,
        recoverError: recoveredRun.error,
        recoveredPhase: recoveredRow?.phase,
      }
    } finally {
      await destroyP6T1World(restarted)
    }
  } finally {
    await destroyP6T1World(world).catch(() => undefined)
  }
}

describe('P6-T1 R2: crash after the child id is recorded — recovery never re-runs the external effect', () => {
  it('the crash leaves the PREPARED row with the child recorded (no member yet)', () => {
    expect(r2.crashName).toBe('TeamDomainError')
    expect(r2.crashCode).toBe('SEAM_FAILURE')
    expect(r2.opPhaseAtCrash).toBe(OPERATION_PHASES.PREPARED)
    expect(r2.childRecordedAtCrash).toBe(`session-child-p6t1-${activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r2').instanceId.slice(5)}`)
    expect(r2.membersAtCrash).toBe(0)
  })

  it('recovery uses the recorded child (ZERO factory calls) and commits the same child', () => {
    expect(r2.recoverError).toBe(undefined)
    expect(r2.newFactoryCalls).toBe(0)
    const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r2')
    expect(r2.recoveredChild).toBe(`session-child-p6t1-${identity.instanceId.slice(5)}`)
    expect(r2.recoveredPhase).toBe(OPERATION_PHASES.COMMITTED)
  })
})

// ---------------------------------------------------------------------------
// R3 — crash after the member record (write #6 throws; +2 shift: the
// P8-S4A compatibility probe writes precede every activation write)
// ---------------------------------------------------------------------------
let r3: {
  readonly crashName: string | undefined
  readonly crashCode: string | undefined
  readonly membersAtCrash: number
  readonly newFactoryCalls: number
  readonly recovered: ActivationResult | undefined
  readonly recoverError: unknown
  readonly recoveredPhase: string | undefined
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r3')
  const world = await createP6T1World('p6t1x-r3')
  try {
    const request = makeRequest({ requestToken: 'tok-p6t1-r3' })
    // +5 (was +3 pre-P8-S4A): same logical point (session-binding write).
    world.seam.armCrashAfterWrites(world.seedWriteCount + 5)
    const crashed = await runActivate(world, request)
    const membersAtCrash = world.domain.repositories.memberInstances.list(ROOT).length
    const restarted = await restartP6T1World(world)
    try {
      const recoveredRun = await runActivate(restarted, request)
      const recoveredRow = restarted.domain.repositories.operations.get(identity.operationId)
      r3 = {
        crashName: crashed.error instanceof Error ? crashed.error.name : String(crashed.error),
        crashCode:
          crashed.error instanceof Error
            ? ((crashed.error as { code?: unknown }).code as string | undefined)
            : undefined,
        membersAtCrash,
        newFactoryCalls: restarted.childFactory.calls.length,
        recovered: recoveredRun.result,
        recoverError: recoveredRun.error,
        recoveredPhase: recoveredRow?.phase,
      }
    } finally {
      await destroyP6T1World(restarted)
    }
  } finally {
    await destroyP6T1World(world).catch(() => undefined)
  }
}

describe('P6-T1 R3: crash after the member record — recovery completes', () => {
  it('leaves the member record (no binding) and recovers without any factory call', () => {
    expect(r3.crashName).toBe('TeamDomainError')
    expect(r3.crashCode).toBe('SEAM_FAILURE')
    expect(r3.membersAtCrash).toBe(1)
    expect(r3.newFactoryCalls).toBe(0)
    expect(r3.recoverError).toBe(undefined)
    expect(r3.recovered?.kind).toBe('activated')
    expect(r3.recoveredPhase).toBe(OPERATION_PHASES.COMMITTED)
  })
})

// ---------------------------------------------------------------------------
// R4 — crash inside the terminal drive (write #7 throws, before any ledger
// write; +2 shift: the P8-S4A compatibility probe writes precede every
// activation write)
// ---------------------------------------------------------------------------
let r4: {
  readonly crashName: string | undefined
  readonly crashCode: string | undefined
  readonly ledgerEntriesAtCrash: number
  readonly newFactoryCalls: number
  readonly recovered: ActivationResult | undefined
  readonly recoverError: unknown
  readonly recoveredPhase: string | undefined
  readonly recoveryTotalWrites: number
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r4')
  const world = await createP6T1World('p6t1x-r4')
  try {
    const request = makeRequest({ requestToken: 'tok-p6t1-r4' })
    // +6 (was +4 pre-P8-S4A): same logical point (the generation-stamp write).
    world.seam.armCrashAfterWrites(world.seedWriteCount + 6)
    const crashed = await runActivate(world, request)
    const writesAtCrash = world.writesSinceSeed()
    const ledgerEntriesAtCrash = writesAtCrash.filter(
      (w) => w.table === 'ledger' && /^\d+$/.test(w.key),
    ).length
    const restarted = await restartP6T1World(world)
    try {
      const recoveredRun = await runActivate(restarted, request)
      const recoveredRow = restarted.domain.repositories.operations.get(identity.operationId)
      r4 = {
        crashName: crashed.error instanceof Error ? crashed.error.name : String(crashed.error),
        crashCode:
          crashed.error instanceof Error
            ? ((crashed.error as { code?: unknown }).code as string | undefined)
            : undefined,
        ledgerEntriesAtCrash,
        newFactoryCalls: restarted.childFactory.calls.length,
        recovered: recoveredRun.result,
        recoverError: recoveredRun.error,
        recoveredPhase: recoveredRow?.phase,
        recoveryTotalWrites: restarted.seam.writeCount - restarted.seedWriteCount,
      }
    } finally {
      await destroyP6T1World(restarted)
    }
  } finally {
    await destroyP6T1World(world).catch(() => undefined)
  }
}

describe('P6-T1 R4: crash inside the terminal drive — the ledger fact lands exactly once', () => {
  it('leaves all pre-drive state (child, member, binding) and NO ledger entry', () => {
    expect(r4.crashName).toBe('TeamDomainError')
    expect(r4.crashCode).toBe('SEAM_FAILURE')
    expect(r4.ledgerEntriesAtCrash).toBe(0)
  })

  it('recovery drives the terminal without any factory call (the commit drive: 3 ledger + G8-S1 stamp + 1 commit)', () => {
    expect(r4.newFactoryCalls).toBe(0)
    expect(r4.recoverError).toBe(undefined)
    expect(r4.recovered?.kind).toBe('activated')
    expect(r4.recoveredPhase).toBe(OPERATION_PHASES.COMMITTED)
    expect(r4.recoveryTotalWrites).toBe(5)
  })
})

// ---------------------------------------------------------------------------
// R5 — committed + restart + same token → replayed, ZERO durable writes
// ---------------------------------------------------------------------------
let r5: {
  readonly first: ActivationResult | undefined
  readonly second: ActivationResult | undefined
  readonly error: unknown
  readonly replayWrites: number
  readonly replayProjections: number
}
{
  const world = await createP6T1World('p6t1x-r5')
  try {
    const request = makeRequest({ requestToken: 'tok-p6t1-r5' })
    const firstRun = await runActivate(world, request)
    const restarted = await restartP6T1World(world)
    try {
      const secondRun = await runActivate(restarted, request)
      r5 = {
        first: firstRun.result,
        second: secondRun.result,
        error: firstRun.error ?? secondRun.error,
        replayWrites: restarted.seam.writeCount - restarted.seedWriteCount,
        replayProjections: restarted.projections.length,
      }
    } finally {
      await destroyP6T1World(restarted)
    }
  } finally {
    await destroyP6T1World(world).catch(() => undefined)
  }
}

describe('P6-T1 R5: a committed activation survives a restart as an idempotent replay', () => {
  it('replays activated+replayed with the same instance/child/operation and ZERO durable writes', () => {
    expect(r5.error).toBe(undefined)
    const first = r5.first
    const second = r5.second
    if (first?.kind !== 'activated' || second?.kind !== 'activated') {
      throw new Error(`R5: expected two activated: ${String(first)} / ${String(second)}`)
    }
    expect(first.replayed).toBe(false)
    expect(second.replayed).toBe(true)
    expect(second.instanceId).toBe(first.instanceId)
    expect(second.childSessionId).toBe(first.childSessionId)
    expect(second.operationId).toBe(first.operationId)
    expect(r5.replayWrites).toBe(0)
    expect(r5.replayProjections).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// R6 — a FAILED row fails loudly (no roll-forward of an abandoned operation)
// ---------------------------------------------------------------------------
let r6: {
  readonly failedActivate: unknown
  readonly writesOnFailedActivate: number
  readonly retry: { result: ActivationResult | undefined; error: unknown }
}
{
  const world = await createP6T1World('p6t1x-r6')
  try {
    const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-failed')
    // Abandon the logical operation through the REAL journal protocol.
    const journal = createOperationJournal(world.domain, ROOT)
    await journal.prepare({
      operationId: identity.operationId,
      idempotencyKey: identity.idempotencyKey,
      intent: {
        type: PROVISION_INTENT_TYPE,
        payload: {
          label: 'abandoned-member',
          instanceId: identity.instanceId,
          rootSessionId: ROOT,
          templateId: 'worker',
        },
      },
    })
    await journal.fail(identity.operationId, 'simulated abandon')

    const before = world.seam.writeCount
    const failedRun = await runActivate(world, makeRequest({ requestToken: 'tok-p6t1-failed' }))
    const afterFailed = world.seam.writeCount
    const retry = await runActivate(
      world,
      makeRequest({ requestToken: 'tok-p6t1-failed-retry' }),
    )
    r6 = {
      failedActivate: failedRun.error,
      writesOnFailedActivate: afterFailed - before,
      retry,
    }
  } finally {
    await destroyP6T1World(world)
  }
}

describe('P6-T1 R6: a FAILED durable operation never roll-forwards', () => {
  it('the same token fails loudly with OPERATION_FAILED + the stored diagnostic (zero writes)', () => {
    const code = assertActivationCode(r6.failedActivate, ACTIVATION_ERROR_CODES.OPERATION_FAILED)
    const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-failed')
    expect(code.details?.['operationId']).toBe(identity.operationId)
    expect(code.details?.['failureDiagnostic']).toBe('simulated abandon')
    expect(r6.writesOnFailedActivate).toBe(0)
  })

  it('a new logical operation (new token) creates fine', () => {
    expect(r6.retry.error).toBe(undefined)
    expect(r6.retry.result?.kind).toBe('activated')
    if (r6.retry.result?.kind === 'activated') {
      expect(r6.retry.result.replayed).toBe(false)
      expect(r6.retry.result.instanceId).not.toBe(
        activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-failed').instanceId,
      )
    }
  })
})

// ---------------------------------------------------------------------------
// R7 — barrier fault: BARRIER_REJECTED, PREPARED row, no child; recovery completes
// ---------------------------------------------------------------------------
let r7: {
  readonly barrierError: unknown
  readonly opPhaseAfterFault: string | undefined
  readonly childRecordedAfterFault: boolean
  readonly membersAfterFault: number
  readonly factoryCallsAfterFault: number
  readonly recovery: { result: ActivationResult | undefined; error: unknown }
  readonly factoryCallsAfterRecovery: number
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r7')
  const world = await createP6T1World('p6t1x-r7')
  try {
    const request = makeRequest({ requestToken: 'tok-p6t1-r7' })
    world.durability.failNextEnsureDurable(new Error('simulated barrier fault'))
    const first = await runActivate(world, request)
    const opRow = world.domain.repositories.operations.get(identity.operationId)
    const snapshot = {
      barrierError: first.error,
      opPhaseAfterFault: opRow?.phase,
      childRecordedAfterFault: opRow?.childSessionId !== undefined,
      membersAfterFault: world.domain.repositories.memberInstances.list(ROOT).length,
      factoryCallsAfterFault: world.childFactory.calls.length,
    }
    const recovery = await runActivate(world, request)
    r7 = {
      ...snapshot,
      recovery,
      factoryCallsAfterRecovery: world.childFactory.calls.length,
    }
  } finally {
    await destroyP6T1World(world)
  }
}

describe('P6-T1 R7: a durability-barrier fault leaves a recoverable PREPARED row', () => {
  it('the first attempt fails BARRIER_REJECTED with no child recorded and no member', () => {
    assertActivationCode(r7.barrierError, ACTIVATION_ERROR_CODES.BARRIER_REJECTED)
    expect(r7.opPhaseAfterFault).toBe(OPERATION_PHASES.PREPARED)
    expect(r7.childRecordedAfterFault).toBe(false)
    expect(r7.membersAfterFault).toBe(0)
    expect(r7.factoryCallsAfterFault).toBe(1)
  })

  it('the same-token re-drive completes (the factory is idempotent: second call, same child)', () => {
    expect(r7.recovery.error).toBe(undefined)
    const result = r7.recovery.result
    if (result?.kind !== 'activated') {
      throw new Error(`R7: expected activated recovery, got ${String(result)}`)
    }
    expect(result.replayed).toBe(false)
    expect(r7.factoryCallsAfterRecovery).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// R8 — factory fault: CHILD_SESSION_CREATION_FAILED, PREPARED row; recovery completes
// ---------------------------------------------------------------------------
let r8: {
  readonly factoryError: unknown
  readonly opPhaseAfterFault: string | undefined
  readonly membersAfterFault: number
  readonly factoryCallsAfterFault: number
  readonly recovery: { result: ActivationResult | undefined; error: unknown }
  readonly factoryCallsAfterRecovery: number
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', 'tok-p6t1-r8')
  const world = await createP6T1World('p6t1x-r8')
  try {
    const request = makeRequest({ requestToken: 'tok-p6t1-r8' })
    world.childFactory.failNext(new Error('simulated factory fault'))
    const first = await runActivate(world, request)
    const opRow = world.domain.repositories.operations.get(identity.operationId)
    const snapshot = {
      factoryError: first.error,
      opPhaseAfterFault: opRow?.phase,
      membersAfterFault: world.domain.repositories.memberInstances.list(ROOT).length,
      factoryCallsAfterFault: world.childFactory.calls.length,
    }
    const recovery = await runActivate(world, request)
    r8 = {
      ...snapshot,
      recovery,
      factoryCallsAfterRecovery: world.childFactory.calls.length,
    }
  } finally {
    await destroyP6T1World(world)
  }
}

describe('P6-T1 R8: a child-session factory fault leaves a recoverable PREPARED row', () => {
  it('the first attempt fails CHILD_SESSION_CREATION_FAILED with no member', () => {
    assertActivationCode(r8.factoryError, ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
    expect(r8.opPhaseAfterFault).toBe(OPERATION_PHASES.PREPARED)
    expect(r8.membersAfterFault).toBe(0)
    expect(r8.factoryCallsAfterFault).toBe(1)
  })

  it('the same-token re-drive completes', () => {
    expect(r8.recovery.error).toBe(undefined)
    expect(r8.recovery.result?.kind).toBe('activated')
    expect(r8.factoryCallsAfterRecovery).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// R844 (first half) — a PERMANENT step-13 refusal must become a terminal
// FAILED operation row, not a PREPARED row that can never converge. The
// refusal is a property of the requested authority (the governed realm
// cannot enforce the template's ask), so no retry of the same logical
// operation can succeed; the step-7 quota must stop counting it in-flight.
// The settlement is deliberately NARROW: only a typed
// CHILD_SESSION_CREATION_FAILED cause in PERMANENT_ACTIVATION_CAUSE_CODES.
// An untyped fault keeps the R7/R8 roll-forward contract (N2).
// ---------------------------------------------------------------------------
const R844_PERMANENT_TOKEN = 'tok-p6t1-r844-permanent'
const R844_UNTYPED_TOKEN = 'tok-p6t1-r844-untyped'
const R844_FOREIGN_CAUSE_TOKEN = 'tok-p6t1-r844-foreign-cause'

/** The step-7 view of the R844 world (the quota-release evidence). */
function r844Quota(world: P6T1World): ReturnType<typeof countTeamQuota> {
  return countTeamQuota(
    {
      members: world.domain.repositories.memberInstances.list(ROOT),
      operations: world.domain.repositories.operations.list(),
    },
    ROOT,
    String(P6T1_FIXTURE.workerTemplateId),
  )
}

let r844Permanent: {
  readonly refusalError: unknown
  readonly phaseAfterRefusal: string | undefined
  readonly failureDiagnostic: string | undefined
  readonly childRecorded: boolean
  readonly membersAfterRefusal: number
  readonly quotaAfterRefusal: ReturnType<typeof countTeamQuota>
  readonly factoryCallsAfterRefusal: number
  readonly replayError: unknown
  readonly replayPhase: string | undefined
  readonly factoryCallsAfterReplay: number
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', R844_PERMANENT_TOKEN)
  const world = await createP6T1World('p6t1x-r844-permanent')
  try {
    const request = makeRequest({ requestToken: R844_PERMANENT_TOKEN })
    // The SAME install refusal shape R187-C1 pins on the wire.
    world.childFactory.failNext(installRefusal())
    const first = await runActivate(world, request)
    const opRow = world.domain.repositories.operations.get(identity.operationId)
    const membersAfterRefusal = world.domain.repositories.memberInstances.list(ROOT).length
    const quotaAfterRefusal = r844Quota(world)
    const factoryCallsAfterRefusal = world.childFactory.calls.length
    // The terminal state must NOT be silently re-driven under the same token.
    const replay = await runActivate(world, request)
    const replayRow = world.domain.repositories.operations.get(identity.operationId)
    r844Permanent = {
      refusalError: first.error,
      phaseAfterRefusal: opRow?.phase,
      failureDiagnostic: opRow?.failureDiagnostic,
      childRecorded: opRow?.childSessionId !== undefined,
      membersAfterRefusal,
      quotaAfterRefusal,
      factoryCallsAfterRefusal,
      replayError: replay.error,
      replayPhase: replayRow?.phase,
      factoryCallsAfterReplay: world.childFactory.calls.length,
    }
  } finally {
    await destroyP6T1World(world)
  }
}

let r844Untyped: {
  readonly faultError: unknown
  readonly phaseAfterFault: string | undefined
  readonly failureDiagnostic: string | undefined
  readonly membersAfterFault: number
  readonly quotaAfterFault: ReturnType<typeof countTeamQuota>
  readonly factoryCallsAfterFault: number
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', R844_UNTYPED_TOKEN)
  const world = await createP6T1World('p6t1x-r844-untyped')
  try {
    const request = makeRequest({ requestToken: R844_UNTYPED_TOKEN })
    world.childFactory.failNext(new Error('simulated untyped factory fault'))
    const first = await runActivate(world, request)
    const opRow = world.domain.repositories.operations.get(identity.operationId)
    r844Untyped = {
      faultError: first.error,
      phaseAfterFault: opRow?.phase,
      failureDiagnostic: opRow?.failureDiagnostic,
      membersAfterFault: world.domain.repositories.memberInstances.list(ROOT).length,
      quotaAfterFault: r844Quota(world),
      factoryCallsAfterFault: world.childFactory.calls.length,
    }
  } finally {
    await destroyP6T1World(world)
  }
}

describe('P6-T1 R844-N1: a PERMANENT step-13 refusal settles to FAILED without masking itself', () => {
  it('the caller still sees the step-13 refusal with its policy cause', () => {
    assertActivationCode(r844Permanent.refusalError, ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
    if (!isActivationError(r844Permanent.refusalError)) {
      throw new Error('R844-N1: expected an ActivationError')
    }
    expect(r844Permanent.refusalError.details?.causeCode).toBe('MEMBER_ASK_UNENFORCEABLE')
    // The wire identity of round 187 is unchanged: this is a policy refusal,
    // never a durable-write failure.
    expect(mapActivationError(r844Permanent.refusalError).code).toBe(
      TEAM_RUNTIME_ERROR_CODES.POLICY_RESOLUTION_FAILED,
    )
  })

  it('the durable operation is terminally FAILED with a readable diagnostic', () => {
    expect(r844Permanent.phaseAfterRefusal).toBe(OPERATION_PHASES.FAILED)
    expect(r844Permanent.failureDiagnostic).toContain('MEMBER_ASK_UNENFORCEABLE')
    expect(r844Permanent.failureDiagnostic).toContain('step 13')
    // The fixed phrase the diagnostic uses to state the member never existed.
    expect(r844Permanent.failureDiagnostic).toContain('never created')
    expect(r844Permanent.childRecorded).toBe(false)
    expect(r844Permanent.membersAfterRefusal).toBe(0)
    expect(r844Permanent.factoryCallsAfterRefusal).toBe(1)
  })

  it('the permanently refused reservation no longer counts as in-flight quota', () => {
    expect(r844Permanent.quotaAfterRefusal.teamTotal).toBe(0)
    expect(r844Permanent.quotaAfterRefusal.teamActive).toBe(0)
    expect(r844Permanent.quotaAfterRefusal.templateTotal).toBe(0)
  })

  it('R844-N-B: the same-token replay is refused as OPERATION_FAILED (terminal, not retried)', () => {
    assertActivationCode(r844Permanent.replayError, ACTIVATION_ERROR_CODES.OPERATION_FAILED)
    if (!isActivationError(r844Permanent.replayError)) {
      throw new Error('R844-N1: expected an ActivationError on replay')
    }
    const diagnostic = r844Permanent.replayError.details?.failureDiagnostic
    expect(typeof diagnostic).toBe('string')
    expect(String(diagnostic)).toContain('MEMBER_ASK_UNENFORCEABLE')
    expect(r844Permanent.replayPhase).toBe(OPERATION_PHASES.FAILED)
    // The terminal row is never re-driven: the factory is not called again.
    expect(r844Permanent.factoryCallsAfterReplay).toBe(1)
  })
})

describe('P6-T1 R844-N2: an UNTYPED step-13 fault keeps the PREPARED roll-forward contract', () => {
  it('the row stays PREPARED with no diagnostic and still counts as in-flight', () => {
    assertActivationCode(r844Untyped.faultError, ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
    if (!isActivationError(r844Untyped.faultError)) {
      throw new Error('R844-N2: expected an ActivationError')
    }
    expect(r844Untyped.faultError.details?.causeCode).toBe(undefined)
    expect(r844Untyped.phaseAfterFault).toBe(OPERATION_PHASES.PREPARED)
    expect(r844Untyped.failureDiagnostic).toBe(undefined)
    expect(r844Untyped.membersAfterFault).toBe(0)
    expect(r844Untyped.factoryCallsAfterFault).toBe(1)
    // R7/R8's contract: a retryable fault must stay an in-flight reservation
    // for the same-token roll-forward.
    expect(r844Untyped.quotaAfterFault.teamTotal).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// R844-N-A — the whitelist is CLOSED. A typed cause code that is merely a
// non-empty string must NOT be settled: only membership in
// PERMANENT_ACTIVATION_CAUSE_CODES earns the terminal row. This is the guard
// against an implementation that settles on "any typed refusal".
// ---------------------------------------------------------------------------
let r844ForeignCause: {
  readonly faultError: unknown
  readonly phaseAfterFault: string | undefined
  readonly failureDiagnostic: string | undefined
  readonly membersAfterFault: number
  readonly factoryCallsAfterFault: number
}
{
  const identity = activationOperationIdentity(ROOT, 'leader-explicit', R844_FOREIGN_CAUSE_TOKEN)
  const world = await createP6T1World('p6t1x-r844-foreign-cause')
  try {
    const request = makeRequest({ requestToken: R844_FOREIGN_CAUSE_TOKEN })
    world.childFactory.failNext(
      Object.assign(new Error('simulated foreign typed refusal'), {
        name: 'TeamServiceInstallError',
        code: 'SOME_OTHER_REFUSAL',
      }),
    )
    const first = await runActivate(world, request)
    const opRow = world.domain.repositories.operations.get(identity.operationId)
    r844ForeignCause = {
      faultError: first.error,
      phaseAfterFault: opRow?.phase,
      failureDiagnostic: opRow?.failureDiagnostic,
      membersAfterFault: world.domain.repositories.memberInstances.list(ROOT).length,
      factoryCallsAfterFault: world.childFactory.calls.length,
    }
  } finally {
    await destroyP6T1World(world)
  }
}

describe('P6-T1 R844-N-A: only whitelisted permanent causes are settled', () => {
  it('a typed cause OUTSIDE the whitelist keeps the row PREPARED', () => {
    assertActivationCode(r844ForeignCause.faultError, ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
    if (!isActivationError(r844ForeignCause.faultError)) {
      throw new Error('R844-N-A: expected an ActivationError')
    }
    expect(r844ForeignCause.faultError.details?.causeCode).toBe('SOME_OTHER_REFUSAL')
    expect(r844ForeignCause.phaseAfterFault).toBe(OPERATION_PHASES.PREPARED)
    expect(r844ForeignCause.failureDiagnostic).toBe(undefined)
    expect(r844ForeignCause.membersAfterFault).toBe(0)
    expect(r844ForeignCause.factoryCallsAfterFault).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// R187 — the step-13 refusal TAXONOMY (round 187, Fix C; measured on
// v0.3.0-trial.43 in six independent worlds). Step 13 is also where the
// governed realm is compiled and the member's service product installed, so
// a governance REFUSAL (`TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE`)
// reaches the adapter's catch — but it was reported on the wire as
// `TEAM_RUNTIME_DURABLE_WRITE_FAILED`, blaming storage for a governance
// decision and hiding the closed install code inside the message text.
//
// The fix is a mapping, not a new vocabulary: the adapter preserves the
// cause's identity (`details.causeCode` / `causeName`) and the ONE wire
// mapping splits CHILD_SESSION_CREATION_FAILED by cause:
//   - TYPED cause -> TEAM_RUNTIME_POLICY_RESOLUTION_FAILED (already a member
//     of the closed remote backing set: no wire-contract widening);
//   - UNTYPED fault -> TEAM_RUNTIME_DURABLE_WRITE_FAILED (R8 above intact).
// The exact install code deliberately stays OUT of the wire vocabulary and
// rides `details.causeCode` (the P7-T3 `details.lifecycleCode` layering).
// ---------------------------------------------------------------------------
const TAXONOMY_REQUEST = {
  rootSessionId: 'session-00000000-0000-4000-8000-000000000001',
  instanceId: 'inst-round187',
  templateId: 'worker',
  label: 'round187-worker',
} as Parameters<ReturnType<typeof createActivationChildAdapter>['createChildSession']>[0]

/** The install refusal `team-services` throws for an unenforceable ask. */
function installRefusal(): Error {
  const error = new Error(
    "MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' asks for `write` outside what the governed realm can enforce (locator '/work/report.md'); the ask would fail open. Add `request-control` to the template envelope allow-list, or drop the ask.",
  )
  error.name = 'TeamServiceInstallError'
  return Object.assign(error, { code: 'MEMBER_ASK_UNENFORCEABLE' })
}

/** An adapter whose factory throws `thrown` (the no-op barrier is never reached). */
function adapterThrowing(thrown: unknown): ReturnType<typeof createActivationChildAdapter> {
  return createActivationChildAdapter(
    {
      async createChildSession(): Promise<never> {
        throw thrown
      },
    },
    {
      async ensureDurable(): Promise<void> {},
    },
  )
}

/** Run the real adapter, then the real wire mapping over the same error. */
async function classify(thrown: unknown): Promise<{
  readonly activationCode: string
  readonly details: Record<string, unknown> | undefined
  readonly wireCode: string
  readonly wireDetails: Record<string, unknown> | undefined
  readonly message: string
}> {
  let caught: unknown
  try {
    await adapterThrowing(thrown).createChildSession(TAXONOMY_REQUEST)
  } catch (error) {
    caught = error
  }
  if (!isActivationError(caught)) throw new Error(`expected an ActivationError, got ${String(caught)}`)
  const wire = mapActivationError(caught)
  return {
    activationCode: caught.code,
    details: caught.details,
    wireCode: wire.code,
    wireDetails: wire.details,
    message: wire.message,
  }
}

describe('P6-T1 R187-C1: a TYPED step-13 refusal is a POLICY refusal, not a storage fault', () => {
  it('keeps the step identity at the activation layer and carries the cause', async () => {
    const seen = await classify(installRefusal())
    // The failure really did happen at step 13: that identity is not rewritten.
    expect(seen.activationCode).toBe(ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
    expect(seen.details?.causeCode).toBe('MEMBER_ASK_UNENFORCEABLE')
    expect(seen.details?.causeName).toBe('TeamServiceInstallError')
    expect(seen.details?.instanceId).toBe('inst-round187')
  })

  it('reaches the caller as POLICY_RESOLUTION_FAILED (never DURABLE_WRITE_FAILED)', async () => {
    const seen = await classify(installRefusal())
    expect(seen.wireCode).toBe(TEAM_RUNTIME_ERROR_CODES.POLICY_RESOLUTION_FAILED)
    expect(seen.wireCode).not.toBe(TEAM_RUNTIME_ERROR_CODES.DURABLE_WRITE_FAILED)
    // The underlying install code and the refused step both survive.
    expect(seen.wireDetails?.causeCode).toBe('MEMBER_ASK_UNENFORCEABLE')
    expect(seen.wireDetails?.providerCode).toBe(ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
    // The readable, actionable text is unchanged (no truncation, no rewrite).
    expect(seen.message).toContain('MEMBER_ASK_UNENFORCEABLE')
    expect(seen.message).toContain("locator '/work/report.md'")
    expect(seen.message).toContain('request-control')
  })

  it('the outer code is already on the closed remote wire vocabulary (no widening)', () => {
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_RUNTIME_ERROR_CODES.POLICY_RESOLUTION_FAILED)).toBe(
      true,
    )
    // …while the exact install code deliberately stays OUT of it: the family
    // code is the wire answer, the exact code rides `details.causeCode`.
    expect(REMOTE_BACKING_ERROR_CODE_SET.has('MEMBER_ASK_UNENFORCEABLE')).toBe(false)
  })
})

describe('P6-T1 R187-C2: an UNTYPED step-13 fault keeps the durable-write identity (R8 intact)', () => {
  it('a plain Error is a factory fault with no cause code', async () => {
    const seen = await classify(new Error('simulated factory fault'))
    expect(seen.activationCode).toBe(ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
    expect(seen.details?.causeCode).toBe(undefined)
    expect(seen.details?.causeName).toBe('Error')
    expect(seen.wireCode).toBe(TEAM_RUNTIME_ERROR_CODES.DURABLE_WRITE_FAILED)
    expect(seen.wireDetails?.providerCode).toBe(ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
  })

  it('an empty or non-string `code` is NOT a typed refusal', async () => {
    const empty = Object.assign(new Error('empty code'), { code: '' })
    const numeric = Object.assign(new Error('numeric code'), { code: 42 })
    expect((await classify(empty)).wireCode).toBe(TEAM_RUNTIME_ERROR_CODES.DURABLE_WRITE_FAILED)
    expect((await classify(numeric)).wireCode).toBe(TEAM_RUNTIME_ERROR_CODES.DURABLE_WRITE_FAILED)
  })

  it('a non-object rejection (a thrown string) is untyped, never a crash', async () => {
    const seen = await classify('boom')
    expect(seen.activationCode).toBe(ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED)
    expect(seen.details?.causeCode).toBe(undefined)
    expect(seen.details?.causeName).toBe('string')
    expect(seen.wireCode).toBe(TEAM_RUNTIME_ERROR_CODES.DURABLE_WRITE_FAILED)
  })
})

describe('P6-T1 R187-C3: the success and barrier paths are untouched', () => {
  it('a healthy factory result passes through the unconditional barrier', async () => {
    const durable: string[] = []
    const adapter = createActivationChildAdapter(
      {
        async createChildSession(): Promise<{ childSessionId: string }> {
          return { childSessionId: 'session-00000000-0000-4000-8000-0000000000aa' }
        },
      },
      {
        async ensureDurable(childSessionId: string): Promise<void> {
          durable.push(childSessionId)
        },
      },
    )
    const result = await adapter.createChildSession(TAXONOMY_REQUEST)
    expect(result.childSessionId).toBe('session-00000000-0000-4000-8000-0000000000aa')
    expect(durable).toEqual(['session-00000000-0000-4000-8000-0000000000aa'])
  })

  it('a barrier rejection stays BARRIER_REJECTED -> DURABLE_WRITE_FAILED', async () => {
    const adapter = createActivationChildAdapter(
      {
        async createChildSession(): Promise<{ childSessionId: string }> {
          return { childSessionId: 'session-00000000-0000-4000-8000-0000000000bb' }
        },
      },
      {
        async ensureDurable(): Promise<void> {
          throw new Error('barrier fault')
        },
      },
    )
    let caught: unknown
    try {
      await adapter.createChildSession(TAXONOMY_REQUEST)
    } catch (error) {
      caught = error
    }
    if (!isActivationError(caught)) throw new Error('expected an ActivationError')
    expect(caught.code).toBe(ACTIVATION_ERROR_CODES.BARRIER_REJECTED)
    expect(mapActivationError(caught).code).toBe(TEAM_RUNTIME_ERROR_CODES.DURABLE_WRITE_FAILED)
  })
})

// ---------------------------------------------------------------------------
// R190 — the terminal journal replay is NOT a storage fault. The replay of a
// same-`requestToken` operation whose row is terminally FAILED reaches the
// activation layer as OPERATION_FAILED (zero durable writes attempted), but
// `mapActivationError` had no case for it and fell through to the default
// DURABLE_WRITE_FAILED — measured on v0.3.0-trial.45 over real HTTP. The wire
// must name the terminal replay AND keep the lossless detail chain
// (`providerCode` / `operationId` / `failureDiagnostic`) so the operator
// learns that a NEW requestToken is required. The genuine untyped factory
// fault (R844-N2 / R187-C2) keeps the durable-write identity untouched.
// ---------------------------------------------------------------------------
describe('P6-T1 R190-C1: a terminal journal replay is not a storage fault', () => {
  it('C1a: maps the replay to OPERATION_FAILED, never DURABLE_WRITE_FAILED', () => {
    if (!isActivationError(r844Permanent.replayError)) {
      throw new Error('R190-C1a: expected an ActivationError on replay')
    }
    const mapped = mapActivationError(r844Permanent.replayError)
    expect(mapped.code).toBe(TEAM_RUNTIME_ERROR_CODES.OPERATION_FAILED)
    expect(mapped.code).not.toBe(TEAM_RUNTIME_ERROR_CODES.DURABLE_WRITE_FAILED)
  })

  it('C1b: keeps the lossless detail chain and the actionable diagnostic', () => {
    if (!isActivationError(r844Permanent.replayError)) {
      throw new Error('R190-C1b: expected an ActivationError on replay')
    }
    const original = r844Permanent.replayError
    const mapped = mapActivationError(original)
    // Pinned so the assertion cannot pass through the `default:` branch:
    // `default:` also spreads `{...base, ...error.details}`, so without this
    // line deleting the new `OPERATION_FAILED` case would leave C1b green.
    expect(mapped.code).toBe(TEAM_RUNTIME_ERROR_CODES.OPERATION_FAILED)
    expect(mapped.details?.providerCode).toBe(ACTIVATION_ERROR_CODES.OPERATION_FAILED)
    expect(mapped.details?.operationId).toBe(original.details?.operationId)
    expect(mapped.details?.failureDiagnostic).toBe(original.details?.failureDiagnostic)
    // The stored step-13 diagnostic must survive verbatim and stay actionable.
    const diagnostic = String(mapped.details?.failureDiagnostic)
    expect(diagnostic).toContain('MEMBER_ASK_UNENFORCEABLE')
    expect(diagnostic).toContain('never created')
  })

  it('C1c: the new runtime code is on the closed remote wire vocabulary', () => {
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_RUNTIME_ERROR_CODES.OPERATION_FAILED)).toBe(true)
  })

  it('C1d: a genuine untyped step-13 fault still maps to DURABLE_WRITE_FAILED', () => {
    if (!isActivationError(r844Untyped.faultError)) {
      throw new Error('R190-C1d: expected an ActivationError for the untyped fault')
    }
    const mapped = mapActivationError(r844Untyped.faultError)
    expect(mapped.code).toBe(TEAM_RUNTIME_ERROR_CODES.DURABLE_WRITE_FAILED)
    expect(mapped.code).not.toBe(TEAM_RUNTIME_ERROR_CODES.OPERATION_FAILED)
  })
})

// ---------------------------------------------------------------------------
// R190-C2 — the closed-parity guard: EVERY closed `TEAM_RUNTIME_*` code that
// `admission/errors.ts` can raise must either be on the closed remote backing
// vocabulary (`handlers/dispatch.ts`) or be on the explicit, commented
// pre-mapped exemption list below. C1c pinned ONE code; this is the full
// population. Round 190 measured the drift class first-hand: adding
// TEAM_RUNTIME_OPERATION_FAILED to the runtime enum left typecheck and every
// existing test green while a real wire reply silently degraded to
// `internal-error` — it was caught by a human re-reading the diff, which is
// exactly what this test replaces.
// ---------------------------------------------------------------------------

/**
 * The closed-parity EXEMPTIONS: runtime codes deliberately NOT on the remote
 * backing vocabulary because the remote surface pre-maps them to a different
 * wire code BEFORE the dispatcher's invariant-4b pass-through runs (so the raw
 * runtime code can never reach the backing-set membership check).
 *
 * - ROOT_WORK_PAYLOAD_MISMATCH: `runtime/src/plugin/s6-remote.ts`'s
 *   `mapRootWorkError()` rewrites it to the TCM-M1 wire code
 *   `TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH` (case at
 *   `packages/runtime/src/plugin/s6-remote.ts:2594-2596`, a code that IS on
 *   the backing set) before the error leaves the team-create v2 surface.
 *   Keeping the raw code OUT is deliberate: `mapRootWorkError` is the only
 *   mapper and the dispatcher must never see it.
 *
 * ADDING A CODE HERE IS A SEMANTICS DECISION, not a fixup: either the code
 * belongs on `REMOTE_BACKING_ERROR_CODES`, or it has a pre-map site whose
 * exact `file:line` is cited above.
 */
const PRE_MAPPED_RUNTIME_CODES: ReadonlySet<string> = new Set<string>([
  TEAM_RUNTIME_ERROR_CODES.ROOT_WORK_PAYLOAD_MISMATCH,
])

describe('P6-T1 R190-C2: the remote backing vocabulary covers every closed runtime code', () => {
  it('C2a: every closed runtime code is on the wire vocabulary or pre-mapped', () => {
    const runtimeCodes = Object.values(TEAM_RUNTIME_ERROR_CODES)
    // Guard against a vacuous pass (wrong import / emptied enum): the closed
    // vocabulary is never empty and never repeats a value.
    expect(runtimeCodes.length).toBeGreaterThan(0)
    expect(new Set(runtimeCodes).size).toBe(runtimeCodes.length)
    const uncovered = runtimeCodes.filter(
      (code) => !REMOTE_BACKING_ERROR_CODE_SET.has(code) && !PRE_MAPPED_RUNTIME_CODES.has(code),
    )
    // The failure is listed by value so a drifted code is named, not counted.
    expect(uncovered).toEqual([])
  })

  it('C2b: the covered + exempt partition adds up to the whole closed vocabulary', () => {
    const runtimeCodes = Object.values(TEAM_RUNTIME_ERROR_CODES)
    const covered = runtimeCodes.filter((code) => REMOTE_BACKING_ERROR_CODE_SET.has(code))
    const exempt = runtimeCodes.filter((code) => PRE_MAPPED_RUNTIME_CODES.has(code))
    expect(covered.length).toBeGreaterThan(0)
    // Nothing may be both covered and exempt: an exemption for a code that is
    // already on the wire is a lie that will hide a future removal.
    expect(exempt.length).toBe(PRE_MAPPED_RUNTIME_CODES.size)
    expect(covered.length + exempt.length).toBe(runtimeCodes.length)
  })

  it('C2c: every exemption names a code that still exists in the closed enum', () => {
    const runtimeCodes: ReadonlySet<string> = new Set(Object.values(TEAM_RUNTIME_ERROR_CODES))
    const rotten = [...PRE_MAPPED_RUNTIME_CODES].filter((code) => !runtimeCodes.has(code))
    // A rename in errors.ts without a matching exemption-list edit must fail
    // here, otherwise the exemption silently stops exempting anything.
    expect(rotten).toEqual([])
  })

  it('C2d: ROOT_WORK_PAYLOAD_MISMATCH is pre-mapped, not on the backing set', () => {
    // It IS on the wire only as TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH. If the
    // raw code ever joins the backing set, the pre-map lost its reason and
    // someone must re-adjudicate this exemption (fail loudly instead).
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_RUNTIME_ERROR_CODES.ROOT_WORK_PAYLOAD_MISMATCH)).toBe(false)
    expect(PRE_MAPPED_RUNTIME_CODES.has(TEAM_RUNTIME_ERROR_CODES.ROOT_WORK_PAYLOAD_MISMATCH)).toBe(true)
  })

  it('C2e: the round-190 code is on the backing set', () => {
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_RUNTIME_ERROR_CODES.OPERATION_FAILED)).toBe(true)
  })
})

