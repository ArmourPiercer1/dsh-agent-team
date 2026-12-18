/* v040-scenarios
[{"group":"collaboration","product":"team","host":"none","backend":"none","owner":"R4.4","variant":"wait","evidence":["test:pass"],"tests":[["R4.4-wait","R4.4 wait delivers messages and approval interrupts without consuming","Exercises real durable messages and approval state for preexisting delivery, live wake, cancellation, timeout, interruption, and cleanup."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { rm } from 'node:fs/promises'
import { openStore } from '@dsh-agent-team/storage'
import { createMessages } from '../../../packages/runtime/src/application/messages.ts'
import { createWorkQueries } from '../../../packages/runtime/src/application/work-queries.ts'
import type { ApprovalInterrupt, WaitTimer, WakeSource } from '../../../packages/runtime/src/application/work-queries.ts'
import { createWorkService } from '../../../packages/runtime/src/application/work.ts'
import type { WorkBinding } from '../../../packages/runtime/src/application/work.ts'
import { newHome } from '../support/home.mjs'

test('R4.4 wait delivers messages and approval interrupts without consuming', async () => {
  const home = await newHome('collab-wait-home')
  const workspace = await newHome('collab-wait-space')
  let opened: ReturnType<typeof openStore> | undefined
  try {
    const store = openStore({ home, workspace, mode: 'initialize' })
    opened = store
    const repository = store.repository
    const team = 'team-wait'
    const leader = 'leader-wait'
    const member = 'member-wait'
    const leaderSession = 'session-wait-leader'
    const memberSession = 'session-wait-member'
    const mailbox = 'mailbox:team-wait'
    const approvalSubject = 'approval:team-wait'
    const leaderBinding: WorkBinding = { sessionId: leaderSession, instanceId: store.instanceId, role: 'leader', team, member: leader }
    const memberBinding: WorkBinding = { sessionId: memberSession, instanceId: store.instanceId, role: 'member', team, member }
    repository.transaction((tx) => {
      tx.bind({ ...leaderBinding })
      tx.bind({ ...memberBinding })
    })
    const cycle = new AbortController()
    const work = createWorkService(repository, leaderBinding, { current: () => !cycle.signal.aborted })
    work.create({ commandId: 'wait-create', templates: ['worker'], limit: 2 })
    work.evolve({ kind: 'create', id: member, template: 'worker', commandId: 'wait-member', expectedRevision: 0 })
    const leaderBox = createMessages(repository, { subject: mailbox, binding: leaderBinding, owner: 'wait-owner', current: () => !cycle.signal.aborted })
    const memberBox = createMessages(repository, { subject: mailbox, binding: memberBinding, generation: 1, owner: 'wait-owner', current: () => !cycle.signal.aborted })
    const wakeEvents = new EventEmitter()
    const approvalEvents = new EventEmitter()
    let wakeListeners = 0
    let approvalListeners = 0
    let wakeNotified = 0
    let approvalNotified = 0
    let timersStarted = 0
    let timersStopped = 0
    const wakes: WakeSource = {
      subscribe: (wake) => {
        wakeListeners += 1
        const listener = (): void => {
          wakeNotified += 1
          wake()
        }
        wakeEvents.on('wake', listener)
        return () => {
          wakeListeners -= 1
          wakeEvents.off('wake', listener)
        }
      },
    }
    const approvals: ApprovalInterrupt = {
      pending: () => repository.transaction((tx) => tx.approvals(approvalSubject).some((row) => row.status === 'pending')),
      subscribe: (wake) => {
        approvalListeners += 1
        const listener = (): void => {
          approvalNotified += 1
          wake()
        }
        approvalEvents.on('approval', listener)
        return () => {
          approvalListeners -= 1
          approvalEvents.off('approval', listener)
        }
      },
    }
    const timer: WaitTimer = {
      after: (milliseconds, run) => {
        timersStarted += 1
        const handle = setTimeout(run, milliseconds)
        return () => {
          timersStopped += 1
          clearTimeout(handle)
        }
      },
    }
    const queries = createWorkQueries({ work, messages: leaderBox, approvals, wakes, timer })
    const clean = (): void => {
      assert.equal(wakeListeners, 0)
      assert.equal(approvalListeners, 0)
      assert.equal(timersStarted, timersStopped)
    }
    memberBox.submit({ id: 'wait-pre', recipient: leader, body: 'already queued' })
    const pre = await queries.wait({ after: 0, timeoutMs: 1000 })
    assert.equal(pre.reason, 'message')
    assert.ok(pre.message)
    assert.equal(pre.message.id, 'wait-pre')
    assert.equal(pre.message.status, 'queued')
    assert.equal(pre.cursor, pre.message.sequence)
    assert.equal(timersStarted, 0)
    clean()
    const pending = queries.wait({ after: pre.cursor, timeoutMs: 1000 })
    assert.equal(wakeListeners, 1)
    assert.equal(approvalListeners, 1)
    memberBox.submit({ id: 'wait-live', recipient: leader, body: 'after subscribe' })
    wakeEvents.emit('wake')
    wakeEvents.emit('wake')
    const live = await pending
    assert.equal(live.reason, 'message')
    assert.ok(live.message)
    assert.equal(live.message.id, 'wait-live')
    assert.equal(live.message.status, 'queued')
    assert.equal(live.cursor, live.message.sequence)
    assert.equal(wakeNotified, 1)
    clean()
    const controller = new AbortController()
    const canceled = queries.wait({ after: live.cursor, timeoutMs: 1000, abort: controller.signal })
    assert.equal(wakeListeners, 1)
    controller.abort()
    const aborted = await canceled
    assert.equal(aborted.reason, 'aborted')
    assert.equal(aborted.message, null)
    assert.equal(aborted.cursor, live.cursor)
    clean()
    const timed = await queries.wait({ after: live.cursor, timeoutMs: 25 })
    assert.equal(timed.reason, 'timeout')
    assert.equal(timed.message, null)
    assert.equal(timed.cursor, live.cursor)
    clean()
    const waiting = queries.wait({ after: live.cursor, timeoutMs: 1000 })
    assert.equal(wakeListeners, 1)
    assert.equal(approvalListeners, 1)
    const intentDigest = createHash('sha256').update('wait-work').digest('hex')
    repository.transaction((tx) => {
      tx.create(approvalSubject, { kind: 'wait-approval' })
      tx.request({
        id: 'wait-approval', subject: approvalSubject, revision: 1, intentDigest, status: 'pending', payload: { work: 'wait-work' },
      })
    })
    approvalEvents.emit('approval')
    const interrupted = await waiting
    assert.equal(interrupted.reason, 'approval')
    assert.equal(interrupted.message, null)
    assert.equal(interrupted.cursor, live.cursor)
    assert.equal(approvalNotified, 1)
    clean()
    const rows = repository.transaction((tx) => tx.approvals(approvalSubject))
    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.status, 'pending')
    const inbox = leaderBox.query()
    assert.equal(inbox.counts.queued, 2)
    assert.equal(inbox.counts.claimed, 0)
    const finalWake = wakeNotified
    const finalApproval = approvalNotified
    wakeEvents.emit('wake')
    wakeEvents.emit('wake')
    approvalEvents.emit('approval')
    assert.equal(wakeNotified, finalWake)
    assert.equal(approvalNotified, finalApproval)
    assert.equal(wakeListeners, 0)
    assert.equal(approvalListeners, 0)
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
