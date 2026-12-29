/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"approval-expiry","evidence":["test:pass"],"tests":[
  ["v040-r51-approval-expiry","Shell approval timeout commits expiry and preserves settled decisions","A due shell request becomes expired and queryable; later approve, deny, withdraw and expire leaves terminal rows unchanged"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { decodeBlueprint, writeBlueprint } from '@dsh-agent-team/domain'
import { compilePolicy } from '@dsh-agent-team/policy'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createApprovalQueries } from '../../../packages/runtime/src/application/approval-queries.ts'
import { createPermissions } from '../../../packages/runtime/src/application/permissions.ts'
import { createSignals } from '../../../packages/runtime/src/composition/signals.ts'
import { askShell } from '../../../packages/runtime/src/composition/ask-shell.ts'
import { permissionSubject } from '../../../packages/runtime/src/composition/membership.ts'
import { shellAccess } from '../../../packages/runtime/src/composition/shell-approval.ts'
import { newHome, requireHome } from '../support/home.mjs'

const TEAM = 'approval-expiry-team'
const MEMBER_ID = 'worker'
const LEADER_ID = 'leader'
const TOOL = Object.freeze({ source: 'native', owner: 'dsh.subprocess', name: 'bash' })

function createManualTimer() {
  let serial = 0
  const timers = new Map()
  return {
    after(_milliseconds, run) {
      const id = ++serial
      timers.set(id, run)
      return () => {
        timers.delete(id)
      }
    },
    fire() {
      const entry = timers.entries().next().value
      assert.ok(entry, 'expected a pending wait timer')
      const [id, run] = entry
      timers.delete(id)
      run()
    },
    get size() {
      return timers.size
    },
  }
}

test('Shell approval timeout commits expiry and preserves settled decisions', async () => {
  const home = await newHome('approval-expiry-home')
  const workspace = await newHome('approval-expiry-work')
  let store
  let shellSignals
  try {
    store = openStore({ home, workspace, mode: 'initialize' })
    const member = Object.freeze({
      sessionId: 'approval-expiry-member',
      instanceId: store.instanceId,
      role: 'member',
      team: TEAM,
      member: MEMBER_ID,
    })
    const leader = Object.freeze({
      sessionId: 'approval-expiry-leader',
      instanceId: store.instanceId,
      role: 'leader',
      team: TEAM,
      member: LEADER_ID,
    })
    const subject = permissionSubject(TEAM, MEMBER_ID)
    store.repository.transaction(tx => {
      tx.bind(member)
      tx.bind(leader)
      tx.create(subject, { open: true })
    })

    const now = { value: 1000 }
    const timer = createManualTimer()
    shellSignals = {
      ...createSignals(store.repository, () => now.value),
      timer,
    }
    let runtimeGeneration = null
    const runtime = Object.freeze({
      active: () => runtimeGeneration,
      async close() {
        runtimeGeneration = null
        return Object.freeze({ status: 'ok' })
      },
      async prepare() {
        return Object.freeze({ status: 'ok' })
      },
      activate(target) {
        runtimeGeneration = target.generation
        return Object.freeze({ status: 'ok' })
      },
    })
    const permissions = createPermissions({
      repository: shellSignals.repository,
      runtime,
      subject,
      team: TEAM,
      actor: member,
    })
    const opened = await permissions.recover()
    assert.equal(opened.status, 'applied')

    const context = {
      subject: {
        host: 'fixture',
        session: member.sessionId,
        generation: opened.generation,
        product: 'team',
        teamRoot: TEAM,
        role: 'member',
        member: MEMBER_ID,
      },
      workspace,
      revision: 1,
    }
    const compiled = compilePolicy({
      context,
      backend: 'landlock',
      capabilities: [
        {
          key: TOOL,
          service: 'pty',
          executor: 'terminal',
          effects: ['read', 'write', 'execute'],
          runtime: { read: [], write: [] },
        },
      ],
      tools: [
        {
          key: TOOL,
          hard: [
            {
              source: 'deployment',
              rules: {
                read: { allow: ['.'], deny: [], default: 'deny' },
                write: { allow: ['.'], deny: [], default: 'deny' },
                execute: 'allow',
                web: 'deny',
              },
            },
          ],
          template: {
            read: { allow: [], ask: [join(workspace, 'review')], deny: [], default: 'deny' },
            write: { allow: [], ask: [join(workspace, 'review')], deny: [], default: 'deny' },
            execute: 'allow',
          },
        },
      ],
    })
    assert.equal(compiled.ok, true)
    const document = parse(
      readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8').split('---')[1],
    )
    const blueprint = decodeBlueprint(writeBlueprint(document))
    const state = {
      id: TEAM,
      leader: LEADER_ID,
      templates: ['researcher', 'operator'],
      limit: 4,
      revision: 1,
      members: [
        { id: MEMBER_ID, template: 'researcher', status: 'RUNNING', generation: 1, history: [] },
      ],
    }
    const record = {
      entry: { workspace, team: TEAM, instanceId: store.instanceId },
      blueprint,
      leader,
      state,
    }
    const generation = {
      binding: { context, snapshot: compiled.value, key: TOOL, service: 'pty' },
      signal: new AbortController().signal,
      allowed: () => true,
      denialNotes: new Map(),
    }
    const active = {
      record,
      channel: { binding: member },
      access: { generation: () => generation, permissions },
      signals: shellSignals,
    }
    const installation = { bash: { capability: { key: TOOL } } }
    const shell = shellAccess(active, generation, installation)
    assert.ok(shell)
    const payload = command => ({
      command,
      cwd: workspace,
      read: [],
      write: [join(workspace, 'review')],
    })
    const approvedRow = shell.request(payload('echo approved'))
    assert.ok(approvedRow)
    assert.equal(shell.decide(approvedRow.id, 1, 'approve')?.status, 'approved')
    const deniedRow = shell.request(payload('echo denied'))
    assert.ok(deniedRow)
    assert.equal(shell.decide(deniedRow.id, 1, 'deny')?.status, 'denied')

    const asking = askShell(active, installation, {
      command: 'echo timeout',
      read: [],
      write: ['review'],
    })
    const waitForTimer = async () => {
      const limit = Date.now() + 2000
      while (timer.size === 0 && Date.now() < limit) await new Promise(resolve => setImmediate(resolve))
      assert.equal(timer.size, 1)
    }
    await waitForTimer()
    const pendingRow = store.repository.transaction(tx =>
      tx.approvals(subject).find(row => row.status === 'pending'),
    )
    assert.ok(pendingRow)
    now.value = pendingRow.payload.deadline
    timer.fire()
    const timedOut = await asking
    assert.deepEqual(timedOut, { id: pendingRow.id, status: 'expired' })
    const expiredSnapshot = store.repository.transaction(tx => tx.approval(pendingRow.id))
    assert.equal(expiredSnapshot?.status, 'expired')

    // At the deadline the approved and denied requests are already due, but
    // the shell path must not overwrite them. The expired request is terminal.
    const approvedSnapshot = store.repository.transaction(tx => tx.approval(approvedRow.id))
    const deniedSnapshot = store.repository.transaction(tx => tx.approval(deniedRow.id))
    assert.equal(shell.expire(approvedRow.id), null)
    assert.equal(shell.expire(deniedRow.id), null)
    assert.equal(shell.decide(pendingRow.id, 1, 'approve'), null)
    assert.equal(shell.decide(pendingRow.id, 1, 'deny'), null)
    assert.equal(shell.withdraw(pendingRow.id), null)
    assert.equal(shell.expire(pendingRow.id), null)
    assert.deepEqual(store.repository.transaction(tx => tx.approval(approvedRow.id)), approvedSnapshot)
    assert.deepEqual(store.repository.transaction(tx => tx.approval(deniedRow.id)), deniedSnapshot)
    assert.deepEqual(store.repository.transaction(tx => tx.approval(pendingRow.id)), expiredSnapshot)

    const queries = createApprovalQueries({
      repository: shellSignals.repository,
      team: TEAM,
      subject,
      actor: leader,
      admission: permissions,
      current: () => true,
      authorize: (viewer, requester) =>
        viewer.role === 'leader' &&
        viewer.member === LEADER_ID &&
        viewer.team === TEAM &&
        requester === MEMBER_ID,
      clock: { now: () => now.value },
      changes: shellSignals,
    })
    assert.equal(queries.pending(), false)
    assert.deepEqual(queries.list(), [])
    const decisions = queries.decisions()
    assert.deepEqual(decisions.pending, [])
    assert.deepEqual(
      decisions.resolved.map(row => [row.id, row.status]).sort(),
      [
        [approvedRow.id, 'approved'],
        [deniedRow.id, 'denied'],
        [pendingRow.id, 'expired'],
      ].sort(),
    )
    assert.equal(queries.detail(pendingRow.id)?.status, 'expired')
    assert.equal(queries.detail(pendingRow.id)?.execution, 'unconsumed')
  } finally {
    try {
      shellSignals?.dispose()
      store?.close()
    } finally {
      for (const directory of [workspace, home]) await rm(await requireHome(directory), { recursive: true })
    }
  }
})
