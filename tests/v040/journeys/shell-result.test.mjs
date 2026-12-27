/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"shell-result","evidence":["test:pass"],"tests":[
  ["v040-r61-shell-result","Shell results preserve exact user output, exit codes and truncation for each approval","Normal, nonzero early-exit and oversized printf commands each require one approval and settle its execution once"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { callTool } from '../ordinary/host.mjs'
import { source } from '../host/team-kit.mjs'
import { withManagement } from '../host/management.mjs'

const maxOutputBytes = 1_048_576
const fill = '0123456789abcdef'.repeat(64)
const fillRounds = Math.floor(maxOutputBytes / fill.length) + 1
const producedBytes = fill.length * fillRounds
const retainedOutput = fill.repeat(fillRounds).slice(0, maxOutputBytes)

test('Shell results preserve exact user output, exit codes and truncation for each approval', async () => {
  await withManagement(async ({ ctx, rpc, workspace }) => {
    const review = join(workspace, 'review')
    await mkdir(review)
    const blueprint = parse((await source()).source.split('---')[1])
    for (const ceiling of blueprint.memberIoCeilings) {
      ceiling.io.read.allow = ['@WORKSPACE@']
      ceiling.io.write.allow = ['@WORKSPACE@/review']
    }
    const terminal = structuredClone(blueprint.toolBindings[0])
    terminal.name = 'bash'
    terminal.owner = 'dsh.subprocess'
    terminal.io.read = { mode: 'restricted', allow: [], ask: ['@WORKSPACE@/review'], deny: [] }
    terminal.io.write = structuredClone(terminal.io.read)
    terminal.execution.executionBoundary = 'confined-subprocess'
    blueprint.toolBindings.push(terminal)
    const text = writeBlueprint(blueprint)

    const { digest } = await rpc('preview', { source: text, workspace })
    const { team, sessionId } = await rpc('create', {
      source: text,
      name: 'Shell results',
      workspace,
      digest,
    })
    const target = { team, workspace }
    const { revision } = await rpc('show', target)
    const { member: id } = await rpc('hire', { ...target, template: 'researcher', revision })
    const { sessionId: hired } = await rpc('open', { ...target, member: id })
    const leader = ctx.agents.get(sessionId)
    const member = ctx.agents.get(hired)

    async function runApproved(command, expected) {
      const before = await rpc('show', target)
      assert.equal(before.reviews.pendingCount, 0)
      assert.deepEqual(before.reviews.pending, [])
      const resolvedBefore = new Set(before.reviews.resolved.map(item => item.id))

      const waiting = callTool(ctx, leader, 'wait_agent', { timeout_ms: 3000 })
      const pending = callTool(ctx, member, 'team_shell_ask', {
        command,
        read: ['review'],
        write: ['review'],
      })
      const wake = JSON.parse((await waiting).value)
      assert.equal(wake.reason, 'message')
      assert.equal(wake.messages.length, 1)
      assert.equal(wake.messages[0].status, 'delivered')
      assert.match(wake.messages[0].body, /^Team approval request /)

      const requested = await rpc('show', target)
      assert.equal(requested.reviews.pendingCount, 1)
      assert.equal(requested.reviews.pending.length, 1)
      const row = requested.reviews.pending[0]
      assert.ok(!resolvedBefore.has(row.id))

      const identity = { ...target, member: id, id: row.id }
      const details = await rpc('review', identity)
      assert.equal(details.command, command)
      assert.equal(details.cwd, workspace)
      assert.deepEqual(details.read, [review])
      assert.deepEqual(details.write, [review])

      const decision = await rpc('decide', {
        ...identity,
        revision: row.revision,
        digest: details.digest,
        decision: 'approve',
      })
      assert.equal(decision.status, 'approved')

      const raw = await pending
      const result = JSON.parse(raw.value)
      assert.equal(result.id, row.id)
      assert.equal(result.status, 'exited')
      assert.equal(result.code, expected.code)
      assert.equal(result.truncated, expected.truncated)
      assert.equal(result.output.length, expected.output.length)
      assert.ok(result.output === expected.output, 'only the approved command output is returned')

      const after = await rpc('show', target)
      assert.equal(after.reviews.pendingCount, 0)
      assert.deepEqual(after.reviews.pending, [])
      const added = after.reviews.resolved.filter(item => !resolvedBefore.has(item.id))
      assert.equal(added.length, 1)
      assert.equal(added[0].id, row.id)
      assert.equal(added[0].execution, expected.execution)
      assert.equal(
        after.reviews.resolved.filter(item => resolvedBefore.has(item.id)).length,
        resolvedBefore.size,
      )

      const replay = await rpc('decide', {
        ...identity,
        revision: row.revision,
        digest: details.digest,
        decision: 'approve',
      })
      assert.equal(replay.status, 'stale')
      const settled = await rpc('show', target)
      assert.equal(settled.reviews.pendingCount, 0)
      assert.equal(settled.reviews.resolved.length, resolvedBefore.size + 1)
      return result
    }

    await runApproved("printf 'shell-result:normal'; exit 0", {
      output: 'shell-result:normal',
      code: 0,
      truncated: false,
      execution: 'succeeded',
    })
    await runApproved("printf 'shell-result:early'; exit 23", {
      output: 'shell-result:early',
      code: 23,
      truncated: false,
      execution: 'failed',
    })

    const oversized = `chunk='${fill}'; count=0; while [ "$count" -lt ${fillRounds} ]; do printf '%s' "$chunk"; count=$((count + 1)); done; exit 37`
    const result = await runApproved(oversized, {
      output: retainedOutput,
      code: 37,
      truncated: true,
      execution: 'failed',
    })
    assert.ok(producedBytes > maxOutputBytes)
    assert.equal(Buffer.byteLength(result.output, 'utf8'), maxOutputBytes)
  })
})
