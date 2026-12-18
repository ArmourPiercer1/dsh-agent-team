/* v040-scenarios
[{"group":"collaboration","product":"team","host":"none","backend":"none","owner":"R4.4","variant":"recovery","evidence":["test:pass"],"tests":[["R4.4-recovery","R4.4 work recovery preserves pending work and recovers only proven claims","Validates real work and mailbox services across an interrupted activation, keeping active work pending and recovering only the previous owner's claimed message as unknown without relaunch."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { openStore } from '@dsh-agent-team/storage'
import { createMessages } from '../../../packages/runtime/src/application/messages.ts'
import { createWorkService } from '../../../packages/runtime/src/application/work.ts'
import type { WorkBinding } from '../../../packages/runtime/src/application/work.ts'
import { recoverWork, RecoveryError } from '../../../packages/runtime/src/application/work-recovery.ts'
import { newHome } from '../support/home.mjs'

test('R4.4 work recovery preserves pending work and recovers only proven claims', async () => {
  const home = await newHome('collab-recovery-home')
  const workspace = await newHome('collab-recovery-space')
  let opened: ReturnType<typeof openStore> | undefined
  try {
    const team = 'team-recovery'
    const leader = 'leader-recovery'
    const member = 'member-recovery'
    const workSubject = 'work:team-recovery'
    const mailboxSubject = 'mailbox:team-recovery'
    const previousOwner = 'activation-before-restart'
    const nextOwner = 'activation-after-restart'
    const first = openStore({ home, workspace, mode: 'initialize' })
    opened = first
    const instanceId = first.instanceId
    const leaderBinding: WorkBinding = {
      sessionId: 'session-recovery-leader', instanceId, role: 'leader', team, member: leader,
    }
    const memberBinding: WorkBinding = {
      sessionId: 'session-recovery-member', instanceId, role: 'member', team, member,
    }
    first.repository.transaction((tx) => {
      tx.bind(leaderBinding)
      tx.bind(memberBinding)
    })
    const interrupted = new AbortController()
    const previousRunning = (): boolean => !interrupted.signal.aborted
    const leaderMailbox = createMessages(first.repository, {
      subject: mailboxSubject, binding: leaderBinding, owner: previousOwner, current: previousRunning,
    })
    const memberMailbox = createMessages(first.repository, {
      subject: mailboxSubject, binding: memberBinding, generation: 1, owner: previousOwner, current: previousRunning,
    })
    const work = createWorkService(first.repository, leaderBinding, { current: previousRunning })
    work.create({ commandId: 'recovery-create', templates: ['worker'], limit: 2 })
    work.evolve({ kind: 'create', id: member, template: 'worker', commandId: 'recovery-member', expectedRevision: 0 })
    work.evolve({
      kind: 'assign', id: member, work: 'pending-work', mode: 'async',
      commandId: 'recovery-assign', expectedRevision: 1,
    })
    const active = work.get()
    assert.ok(active)
    assert.equal(active.revision, 2)
    leaderMailbox.submit({ id: 'message-claimed', recipient: member, body: 'must not replay' })
    leaderMailbox.submit({ id: 'message-queued', recipient: member, body: 'remains queued' })
    assert.deepEqual(memberMailbox.claim({ claimId: 'claim-before-restart', limit: 1 }), {
      claimId: 'claim-before-restart',
      fence: 1,
      messages: [{
        id: 'message-claimed', sequence: 1, sender: leader, recipient: member,
        body: 'must not replay', status: 'claimed', detail: null,
      }],
    })
    leaderMailbox.submit({ id: 'leader-message-claimed', recipient: leader, body: 'leader must not replay' })
    assert.deepEqual(leaderMailbox.claim({ claimId: 'claim-leader-before-restart', limit: 1 }), {
      claimId: 'claim-leader-before-restart',
      fence: 2,
      messages: [{
        id: 'leader-message-claimed', sequence: 3, sender: leader, recipient: leader,
        body: 'leader must not replay', status: 'claimed', detail: null,
      }],
    })
    interrupted.abort()
    first.close()

    const resumed = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId, sessionId: memberBinding.sessionId })
    opened = resumed
    assert.equal(resumed.instanceId, instanceId)
    assert.deepEqual(resumed.binding, memberBinding)
    const currentActivation = new AbortController()
    const currentRunning = (): boolean => !currentActivation.signal.aborted
    const resumedWork = createWorkService(resumed.repository, leaderBinding, { current: currentRunning })
    const expectedPending = [{ member, work: 'pending-work', mode: 'async' }]

    const unproven = createMessages(resumed.repository, {
      subject: mailboxSubject, binding: memberBinding, generation: 1, owner: nextOwner, current: currentRunning,
    })
    assert.deepEqual(recoverWork({ work: resumedWork, mailboxes: [unproven] }), {
      team: active, pending: expectedPending, recovered: [],
    })
    assert.deepEqual(unproven.query().messages.map(({ id, status }) => [id, status]), [
      ['message-claimed', 'claimed'],
      ['message-queued', 'queued'],
    ])

    const proven = createMessages(resumed.repository, {
      subject: mailboxSubject, binding: memberBinding, generation: 1, owner: nextOwner,
      current: currentRunning, interruptedOwner: previousOwner,
    })
    const expectedRecovered = {
      id: 'message-claimed', sequence: 1, sender: leader, recipient: member,
      body: 'must not replay', status: 'unknown', detail: 'interrupted',
    }
    assert.deepEqual(recoverWork({ work: resumedWork, mailboxes: [proven] }), {
      team: active, pending: expectedPending, recovered: [expectedRecovered],
    })
    assert.deepEqual(proven.query().messages.map(({ id, status, detail }) => [id, status, detail]), [
      ['message-claimed', 'unknown', 'interrupted'],
      ['message-queued', 'queued', null],
    ])
    assert.deepEqual(recoverWork({ work: resumedWork, mailboxes: [proven] }), {
      team: active, pending: expectedPending, recovered: [],
    })

    const provenLeader = createMessages(resumed.repository, {
      subject: mailboxSubject, binding: leaderBinding, owner: nextOwner,
      current: currentRunning, interruptedOwner: previousOwner,
    })
    const expectedLeaderRecovered = {
      id: 'leader-message-claimed', sequence: 3, sender: leader, recipient: leader,
      body: 'leader must not replay', status: 'unknown', detail: 'interrupted',
    }
    const failure = new Error('second mailbox failed')
    let failureCalls = 0
    const failingMailbox = {
      recoverUnknown: (): never => {
        failureCalls += 1
        throw failure
      },
    }
    assert.throws(
      () => recoverWork({ work: resumedWork, mailboxes: [provenLeader, failingMailbox] }),
      (error: unknown) => {
        assert.ok(error instanceof RecoveryError)
        assert.equal(error.cause, failure)
        assert.deepEqual(error.partial, {
          team: active, pending: expectedPending, recovered: [expectedLeaderRecovered],
        })
        return true
      },
    )
    assert.equal(failureCalls, 1)
    const committed = provenLeader.query()
    assert.deepEqual(committed.messages.map(({ id, status, detail }) => [id, status, detail]), [
      ['leader-message-claimed', 'unknown', 'interrupted'],
    ])
    const committedEvents = provenLeader.events(0, 1000)
    assert.equal(committedEvents.filter(({ type, body }) => type === 'message.outcome' && body.id === 'leader-message-claimed').length, 1)
    assert.deepEqual(recoverWork({ work: resumedWork, mailboxes: [provenLeader] }), {
      team: active, pending: expectedPending, recovered: [],
    })
    assert.deepEqual(provenLeader.query(), committed)
    assert.deepEqual(provenLeader.events(0, 1000), committedEvents)

    assert.deepEqual(resumedWork.get(), active)
    assert.equal(resumedWork.result('pending-work'), null)
  } finally {
    try {
      opened?.close()
    } finally {
      await Promise.all([
        rm(home, { recursive: true, force: true }),
        rm(workspace, { recursive: true, force: true }),
      ])
    }
  }
})
