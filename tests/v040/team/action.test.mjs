/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2首","variant":"action","evidence":["test:pass"],"tests":[
  ["v040-r52first-action","Terminal review wakes a waiting Leader and binds the decision to the current request","A bound terminal request wakes wait_agent, denies without execution and runs only once after reapplication and simultaneous decisions"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { callTool } from '../ordinary/host.mjs'
import { source } from '../host/team-kit.mjs'
import { withManagement } from '../host/management.mjs'

test('Terminal review wakes a waiting Leader and binds the decision to the current request', async () => {
  await withManagement(async ({ctx, rpc, workspace}) => {
    const review = join(workspace, 'review')
    const counter = join(review, 'runs')
    await mkdir(review)
    await writeFile(join(review, 'notes.txt'), 'approved data\n')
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
    const { team, sessionId } = await rpc('create', { source: text, name: 'Actions', workspace, digest })
    const target = { team, workspace }
    const { revision } = await rpc('show', target)
    const { member: id } = await rpc('hire', { ...target, template: 'researcher', revision })
    const { sessionId: hired } = await rpc('open', { ...target, member: id })
    const leader = ctx.agents.get(sessionId), member = ctx.agents.get(hired)
    const request = {
      command: 'read -r first < review/notes.txt && echo "$first" && echo once >> review/runs',
      read: ['review'], write: ['review'],
    }
    const ask = (actor, input) => callTool(ctx, actor, 'team_shell_ask', input)
    for (const invalid of [{ ...request, actor: 'user' }, { command: request.command }, { ...request, write: ['src'] }]) {
      assert.ok((await ask(member, invalid)).isError)
    }
    assert.ok((await ask(leader, request)).isError)
    assert.equal((await rpc('show', target)).reviews.pendingCount, 0)
    async function submit() {
      const waiting = callTool(ctx, leader, 'wait_agent', { timeout_ms: 3000 })
      const pending = ask(member, request)
      const wake = JSON.parse((await waiting).value)
      assert.equal(wake.reason, 'message')
      assert.equal(wake.messages.length, 1)
      assert.equal(wake.messages[0].status, 'delivered')
      assert.match(wake.messages[0].body, /^Team approval request /)
      const { reviews } = await rpc('show', target)
      assert.equal(reviews.pendingCount, 1)
      const row = reviews.pending[0]
      const identity = { ...target, member: id, id: row.id }
      const details = await rpc('review', identity)
      assert.equal(details.command, request.command)
      assert.equal(details.cwd, workspace)
      assert.deepEqual(details.read, [review])
      assert.deepEqual(details.write, [review])
      const decide = (decision, digest = details.digest, revision = row.revision) =>
        rpc('decide', { ...identity, revision, digest, decision })
      return { row, pending, decide }
    }
    const first = await submit()
    assert.equal((await first.decide('approve', 'wrong')).status, 'stale')
    assert.equal((await first.decide('approve', undefined, first.row.revision + 1)).status, 'stale')
    await assert.rejects(readFile(counter), { code: 'ENOENT' })
    assert.equal((await rpc('show', target)).reviews.pendingCount, 1)
    assert.equal((await first.decide('deny')).status, 'denied')
    assert.deepEqual(JSON.parse((await first.pending).value), { id: first.row.id, status: 'denied' })
    assert.equal((await first.decide('approve')).status, 'stale')
    await assert.rejects(readFile(counter), { code: 'ENOENT' })

    const next = await submit()
    assert.notEqual(next.row.id, first.row.id)
    const races = await Promise.all([next.decide('approve'), next.decide('approve')])
    assert.deepEqual(races.map(row => row.status).sort(), ['approved', 'stale'])
    const result = JSON.parse((await next.pending).value)
    assert.equal(result.status, 'exited')
    assert.equal(result.code, 0)
    assert.match(result.output, /approved data/)
    assert.equal(await readFile(counter, 'utf8'), 'once\n')
    const { reviews } = await rpc('show', target)
    assert.equal(reviews.pendingCount, 0)
    assert.equal(reviews.resolved.find(item => item.id === next.row.id).execution, 'succeeded')
  })
})
