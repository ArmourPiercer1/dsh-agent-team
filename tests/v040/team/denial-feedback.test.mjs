/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"denial-feedback","evidence":["test:pass"],"tests":[
  ["v040-denial-feedback","Only the assigned Officer can deliver one validated deny note to the original shell request","Only the original waiting member gets the optional guidance for an explicit denial. Invalid, unauthorized, stale, and successful approval attempts cannot attach it."],
  ["v040-r61-denial-replay-1","Denial notes reach only the original waiter and never replay to another call","Concurrent requests, stale decisions and replacement generations never deliver a denial note to an unrelated waiter"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { decodeBlueprint, writeBlueprint } from '@dsh-agent-team/domain'
import { withManagement } from '../host/management.mjs'
import { reviewBlueprint } from '../support/review-web.mjs'
import { callTool } from '../ordinary/host.mjs'

async function withOfficer(run) {
  await withManagement(async ({ ctx, workspace, rpc }) => {
    const config = structuredClone(decodeBlueprint(await reviewBlueprint(workspace)).data)
    config.reviewRouting = {
      enabled: true,
      officerTemplateId: 'researcher',
      ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
      whenOfficerUnavailable: 'hold',
    }
    config.memberEnvelopes.find(row => row.templateId === 'researcher').envelope.allow.push('resolve-control')
    config.quotas.members = { maxInstances: 4, maxConcurrent: 4 }
    const source = writeBlueprint(config)
    const { digest } = await rpc('preview', { workspace, source })
    const { team, sessionId } = await rpc('create', { name: 'Denial feedback', source, workspace, digest })
    const target = { team, workspace }
    const show = () => rpc('show', target)
    const hire = async template => {
      const { member } = await rpc('hire', { ...target, template, revision: (await show()).revision })
      const opened = await rpc('open', { ...target, member })
      return ctx.agents.get(opened.sessionId)
    }
    const leader = ctx.agents.get(sessionId)
    const worker = await hire('operator')
    const officer = await hire('researcher')
    assert.ok(ctx.tools.get('team_resolve_control', officer))
    assert.equal(ctx.tools.get('team_resolve_control', worker), undefined)
    const decode = result => {
      assert.ok(!result.isError, result.error?.message ?? 'tool failed')
      return JSON.parse(result.value)
    }
    const call = async (agent, name, args = {}) => decode(await callTool(ctx, agent, name, args))
    await run({ ctx, workspace, rpc, target, show, hire, leader, worker, officer, decode, call })
  })
}

test('Only the assigned Officer can deliver one validated deny note to the original shell request', async () => {
  await withOfficer(async ({ ctx, workspace, show, leader, worker, officer, decode, call }) => {
    const pendingIds = async () => (await show()).reviews.pending.map(row => row.id)
    const submit = async (command, write = ['review']) => {
      const waiting = call(officer, 'wait_agent', { timeout_ms: 2500 })
      const pending = callTool(ctx, worker, 'team_shell_ask', { command, write })
      const wake = await waiting
      assert.equal(wake.reason, 'message')
      assert.equal(wake.messages.length, 1)
      assert.equal(wake.messages[0].status, 'delivered')
      assert.match(wake.messages[0].body, /^Team approval request /)
      const { pending: rows } = await call(officer, 'team_list_pending_control')
      assert.equal(rows.length, 1)
      assert.equal(rows[0].command, command)
      assert.ok((await pendingIds()).includes(rows[0].id))
      return { pending, row: rows[0] }
    }
    const decision = (row, value, note) => ({
      member: row.member,
      id: row.id,
      digest: row.digest,
      revision: row.revision,
      decision: value,
      ...(note === undefined ? {} : { note }),
    })
    const expectUnsettled = async (agent, args, id) => {
      const before = await pendingIds()
      assert.ok(before.includes(id))
      const result = await callTool(ctx, agent, 'team_resolve_control', args)
      if (!result.isError) assert.equal(JSON.parse(result.value).status, 'stale')
      assert.deepEqual(await pendingIds(), before)
    }

    const forbidden = join(workspace, 'review', 'denied-feedback-forbidden')
    const first = await submit('echo forbidden > review/denied-feedback-forbidden')
    const base = decision(first.row, 'deny')
    const attempts = [
      [officer, { ...base, note: 'bad\u202econtrol' }],
      [officer, { ...base, note: 'bad\u2028line' }],
      [officer, { ...base, digest: `${first.row.digest}changed` }],
      [worker, base],
      [leader, base],
      [officer, { ...base, decision: 'reject' }],
      [officer, { ...base, note: '   ' }],
      [officer, { ...base, note: '\u3000\u2003' }],
      [officer, { ...base, note: 'bad\u0000control' }],
      [officer, { ...base, note: 'bad\u001bcontrol' }],
      [officer, { ...base, note: '😀'.repeat(301) }],
      [officer, { ...base, decision: 'approve', note: 'approval must not carry a note' }],
    ]
    for (const [agent, args] of attempts) await expectUnsettled(agent, args, first.row.id)
    await assert.rejects(readFile(forbidden), { code: 'ENOENT' })

    const prefix = '请只申请 review 目录并改用相对路径。'
    const note = prefix + '😀'.repeat(300 - [...prefix].length)
    assert.equal([...note].length, 300)
    assert.ok(note.length > 300)
    assert.deepEqual(await call(officer, 'team_resolve_control', decision(first.row, 'deny', note)), {
      id: first.row.id,
      status: 'denied',
    })
    assert.deepEqual(decode(await first.pending), { id: first.row.id, status: 'denied', note })
    assert.deepEqual(await call(officer, 'team_resolve_control', decision(first.row, 'deny', '另一个说明')), {
      id: first.row.id,
      status: 'stale',
    })
    assert.deepEqual(await call(officer, 'team_resolve_control', decision(first.row, 'approve')), {
      id: first.row.id,
      status: 'stale',
    })
    assert.deepEqual(await pendingIds(), [])
    await assert.rejects(readFile(forbidden), { code: 'ENOENT' })

    const plain = join(workspace, 'review', 'denied-feedback-plain')
    const second = await submit('echo plain > review/denied-feedback-plain')
    assert.deepEqual(await call(officer, 'team_resolve_control', decision(second.row, 'deny')), {
      id: second.row.id,
      status: 'denied',
    })
    assert.deepEqual(decode(await second.pending), { id: second.row.id, status: 'denied' })
    assert.deepEqual(await call(officer, 'team_resolve_control', decision(second.row, 'deny', 'late note')), {
      id: second.row.id,
      status: 'stale',
    })
    await assert.rejects(readFile(plain), { code: 'ENOENT' })

    const marker = join(workspace, 'review', 'denied-feedback-approved')
    const third = await submit('echo safe > review/denied-feedback-approved')
    await expectUnsettled(
      officer,
      decision(third.row, 'approve', 'must not accompany approval'),
      third.row.id,
    )
    assert.deepEqual(await call(officer, 'team_resolve_control', decision(third.row, 'approve')), {
      id: third.row.id,
      status: 'approved',
    })
    const executed = decode(await third.pending)
    assert.equal(executed.status, 'exited')
    assert.equal(executed.code, 0)
    assert.equal(Object.hasOwn(executed, 'note'), false)
    assert.equal(await readFile(marker, 'utf8'), 'safe\n')
    assert.deepEqual(await call(officer, 'team_resolve_control', decision(third.row, 'deny', 'late note')), {
      id: third.row.id,
      status: 'stale',
    })
    assert.deepEqual(await call(officer, 'team_resolve_control', decision(third.row, 'approve')), {
      id: third.row.id,
      status: 'stale',
    })
    assert.equal(await readFile(marker, 'utf8'), 'safe\n')
  })
})

test('Denial notes reach only the original waiter and never replay to another call', async () => {
  await withOfficer(async ({ ctx, rpc, target, show, hire, worker, officer, call }) => {
    const beta = await hire('operator')
    assert.notEqual(worker.session.id, beta.session.id)

    let premature
    const track = promise => {
      promise.catch(error => {
        premature = error
      })
      return promise
    }
    const ask = (agent, command) =>
      call(agent, 'team_shell_ask', {
        command,
        write: ['review'],
      })
    const waitForPending = async (count, command) => {
      const deadline = Date.now() + 8000
      while (Date.now() < deadline) {
        if (premature) throw premature
        const rows = (await show()).reviews?.pending ?? []
        if (rows.length === count) {
          const { pending } = await call(officer, 'team_list_pending_control')
          if (pending.length === count && (!command || pending.some(row => row.command === command))) {
            return pending
          }
        }
        await new Promise(resolve => setImmediate(resolve))
      }
      throw new Error('pending control request did not become observable')
    }
    const resolution = row => ({
      member: row.member,
      id: row.id,
      digest: row.digest,
      revision: row.revision,
    })

    const alphaCommand = 'printf first >> review/denial-runs'
    const betaCommand = 'printf beta >> review/denial-runs'
    const alphaAsk = track(ask(worker, alphaCommand))
    const betaAsk = track(ask(beta, betaCommand))
    const pending = await waitForPending(2)
    const alphaReq = pending.find(row => row.command === alphaCommand)
    const betaReq = pending.find(row => row.command === betaCommand)
    assert.ok(alphaReq && betaReq)
    assert.notEqual(alphaReq.member, betaReq.member)
    assert.notEqual(alphaReq.id, betaReq.id)

    const alphaNote = 'Narrow the requested path before retrying.'
    const first = await call(officer, 'team_resolve_control', {
      ...resolution(alphaReq),
      decision: 'deny',
      note: alphaNote,
    })
    assert.equal(first.status, 'denied')
    assert.deepEqual(await alphaAsk, { id: alphaReq.id, status: 'denied', note: alphaNote })
    assert.equal(JSON.stringify(await show()).includes(alphaNote), false)

    const { pending: remaining } = await call(officer, 'team_list_pending_control')
    assert.equal(remaining.length, 1)
    assert.equal(remaining[0].id, betaReq.id)
    assert.equal(JSON.stringify(remaining).includes(alphaNote), false)

    const second = await call(officer, 'team_resolve_control', {
      ...resolution(betaReq),
      decision: 'deny',
    })
    assert.equal(second.status, 'denied')
    assert.deepEqual(await betaAsk, { id: betaReq.id, status: 'denied' })

    const revision = (await show()).revision
    await rpc('member-life', {
      ...target,
      member: alphaReq.member,
      revision,
      operation: 'archive',
      requestId: 'archive-denial-first',
    })
    assert.equal(ctx.agents.get(worker.session.id), undefined)
    await rpc('member-life', {
      ...target,
      member: alphaReq.member,
      revision: (await show()).revision,
      operation: 'restore',
      requestId: 'restore-denial-first',
    })
    const reopened = await rpc('open', { ...target, member: alphaReq.member })
    const restored = ctx.agents.get(reopened.sessionId)
    assert.ok(restored)
    assert.notEqual(restored, worker)
    assert.notEqual(restored.session.id, beta.session.id)

    const restoredCommand = 'printf restored >> review/denial-runs'
    const restoredAsk = track(ask(restored, restoredCommand))
    const [restoredReq] = await waitForPending(1, restoredCommand)

    assert.equal(restoredReq.member, alphaReq.member)
    assert.notEqual(restoredReq.id, alphaReq.id)

    const lateNote = 'Late stale note must not reach another call.'
    const late = await call(officer, 'team_resolve_control', {
      ...resolution(alphaReq),
      decision: 'deny',
      note: lateNote,
    })
    assert.equal(late.status, 'stale')
    const stillPending = (await call(officer, 'team_list_pending_control')).pending
    assert.deepEqual(
      stillPending.map(row => row.id),
      [restoredReq.id],
    )
    assert.equal(JSON.stringify(stillPending).includes(lateNote), false)
    assert.equal(JSON.stringify(await show()).includes(lateNote), false)

    const restoredNote = 'Only the current waiter may receive this note.'
    const third = await call(officer, 'team_resolve_control', {
      ...resolution(restoredReq),
      decision: 'deny',
      note: restoredNote,
    })
    assert.equal(third.status, 'denied')
    assert.deepEqual(await restoredAsk, { id: restoredReq.id, status: 'denied', note: restoredNote })
  })
})
