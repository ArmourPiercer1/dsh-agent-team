/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"mailbox-restart","evidence":["test:pass"],"tests":[
  ["v040-mailbox-restart-1","mailbox restart recovery is explicit, generation-safe and retryable","Retirement and claim recovery roll back together, queued messages remain in order, and a retired recipient cannot confirm an old receipt."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { createChannels } from '../../../packages/runtime/src/composition/channels.ts'
import { mount, source } from '../host/team-kit.mjs'
import { newHome, requireHome } from '../support/home.mjs'

test('mailbox restart recovery is explicit, generation-safe and retryable', async () => {
  const home = await newHome('team-mailbox-restart')
  const workspace = await newHome('team-mailbox-restart-project')
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]))
  Object.assign(process.env, env)
  let host
  try {
    const openHost = async () => {
      const mounted = await mount(home, workspace)
      let alive = true
      return {
        ...mounted,
        isAlive: () => alive,
        async stop() {
          alive = false
          await mounted.stop()
        },
      }
    }

    host = await openHost()
    const blueprint = await source()
    const preview = await host.space.preview(blueprint.source, workspace)
    const leader = await host.space.create(
      {
        workspace,
        name: 'Mailbox restart team',
        source: blueprint.source,
        digest: preview.digest,
      },
      host.isAlive,
    )
    const member = await host.space.hire(leader, 'researcher', host.isAlive)
    const entry = leader.record.entry
    const memberLink = member.channel.binding
    const claimedId = 'message-claimed-before-crash'
    const queuedId = 'message-still-queued'

    leader.channel.messages.submit({
      id: claimedId,
      recipient: memberLink.member,
      body: 'deliver at most once',
    })
    leader.channel.messages.submit({ id: queuedId, recipient: memberLink.member, body: 'must remain queued' })

    const first = member.channel.messages.claim({ claimId: 'send', limit: 1 })
    assert.deepEqual(
      first.messages.map((item) => item.id),
      [claimedId],
    )
    const late = [{ id: claimedId, status: 'delivered', claimId: first.claimId, fence: first.fence }]
    await host.stop()
    host = await openHost()
    const { signals } = await host.space.read(entry, host.isAlive)
    const repository = {
      transaction(run) {
        return signals.repository.transaction((tx) =>
          run({
            ...tx,
            change(row, value, intent) {
              const result = tx.change(row, value, intent)
              if (row.subject.startsWith('dsh.messages.v1:owner:')) throw new Error('interrupted activation')
              return result
            },
          }),
        )
      },
    }
    const snapshot = () =>
      signals.repository.transaction((tx) => tx.get('dsh.messages.v1:state:' + entry.team))
    const before = snapshot()
    assert.throws(
      () =>
        createChannels({
          binding: memberLink,
          repository,
          current: host.isAlive,
          changes: signals,
          clock: signals.clock,
        }),
      /interrupted activation/,
    )
    assert.deepEqual(snapshot(), before)
    assert.ok(!host.ctx.agents.get(memberLink.sessionId))
    // Exercise the durable mailbox without opening an active Team agent;
    // opening an idle agent would legitimately inject its queued message.
    const recipient = createChannels({
      binding: memberLink,
      repository: signals.repository,
      current: host.isAlive,
      changes: signals,
      clock: signals.clock,
    })
    try {
      const mailbox = recipient.messages
      assert.deepEqual(
        recipient.inbox().messages.map((item) => [item.id, item.status]),
        [
          [claimedId, 'unknown'],
          [queuedId, 'queued'],
        ],
      )
      assert.throws(() => member.channel.messages.recordOutcomes(late))
      assert.throws(() => mailbox.recordOutcomes(late))
      const second = mailbox.claim({ claimId: 'send', limit: 1 })
      assert.deepEqual(
        second.messages.map((item) => item.id),
        [queuedId],
      )
      assert.ok(second.fence > first.fence)
      mailbox.recordOutcomes([
        { id: queuedId, status: 'delivered', claimId: second.claimId, fence: second.fence },
      ])
    } finally {
      recipient.dispose()
    }
    await host.stop()
    host = await openHost()
    const again = await host.space.open(entry, host.isAlive, memberLink.member)
    assert.deepEqual(
      again.channel.inbox().messages.map((item) => item.status),
      ['unknown', 'delivered'],
    )
    assert.deepEqual(again.channel.messages.claim({ claimId: 'next' }).messages, [])
  } finally {
    try {
      await host?.stop()
    } finally {
      for (const [key, value] of Object.entries(saved))
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
})
