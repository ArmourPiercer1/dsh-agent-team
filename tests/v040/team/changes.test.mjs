/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"changes","evidence":["test:pass"],"tests":[["v040-r52-changes","Leader permission changes are versioned, blueprint-scoped, and immediately visible to real members","Only the current Leader may change a specific member binding at a known revision through the real tool pipeline"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { withTeam, source } from '../host/team-kit.mjs'

let serial = 0

async function callTool(ctx, agent, name, args) {
  const batch = await ctx.tools.execute({
    agent,
    signal: AbortSignal.timeout(10000),
    calls: [{
      type: 'tool-call',
      id: 'permission-change-' + (++serial),
      name,
      arguments: JSON.stringify(args),
    }],
  })
  assert.ok(batch && Array.isArray(batch.results), 'tool batch results expected')
  assert.equal(batch.results.length, 1, 'one tool result expected')
  return batch.results[0].result
}

function accepted(result, label) {
  assert.ok(result && result.isError !== true, `${label}: ${String(result?.value ?? result?.error ?? '')}`)
  assert.equal(typeof result.value, 'string', `${label}: missing tool value`)
  return JSON.parse(result.value)
}

function refused(result, label, pattern) {
  let text
  if (result?.isError === true) {
    text = String(result.value ?? result.error ?? '')
  } else {
    assert.equal(typeof result?.value, 'string', `${label}: missing refusal value`)
    const payload = JSON.parse(result.value)
    assert.ok(payload && typeof payload === 'object' && Object.hasOwn(payload, 'status'))
    assert.equal(payload.status, 'refused', `${label}: ${JSON.stringify(payload)}`)
    text = JSON.stringify(payload)
  }
  if (pattern) assert.match(text, pattern, label)
}

function sameKey(tool, key) {
  return tool.name === key.name && tool.owner === key.owner && tool.source === key.source
}

test('Leader permission changes are versioned, blueprint-scoped, and immediately visible to real members', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    const config = structuredClone((await source()).data)
    const rule = { operationClass: 'read', matcher: { kind: 'subtree', path: '@WORKSPACE@/src' }, maximumEffect: 'allow' }
    config.permissionMutationEnvelope.rules = [rule]
    const blueprint = writeBlueprint(config)
    const { digest } = await space.preview(blueprint, workspace)
    const leader = await space.create({ workspace, name: 'Versioned team', source: blueprint, digest }, current)
    const member = await space.hire(leader, 'researcher', current)
    const fixture = 'canonical member permission fixture'
    await mkdir(join(workspace, 'src'), { recursive: true })
    await writeFile(join(workspace, 'src/notes.txt'), fixture)

    const memberId = member.channel.binding.member
    const leaderId = leader.channel.binding.member
    const state = leader.channel.team()
    assert.ok(state && Array.isArray(state.members))
    assert.ok(state.members.some(item => item.id === memberId), 'real hired member expected')
    assert.notEqual(memberId, leaderId)

    const read = agent => callTool(ctx, agent, 'read', { file_path: 'src/notes.txt' })

    const initialRead = await read(member.agent)
    assert.ok(!initialRead.isError, String(initialRead.value ?? initialRead.error ?? ''))
    assert.match(JSON.stringify(initialRead.value), new RegExp(fixture))

    const target = { team: leader.record.entry.team, workspace }
    const access = () => space.permissions(target, memberId, current)
    const readRule = report => report.tools.find(tool => tool.key.name === 'read').rules.find(rule => rule.action === 'read')
    await assert.rejects(space.permissions(target, memberId, () => false))
    await assert.rejects(space.permissions(target, leaderId, current))
    const initial = await access()
    assert.equal(initial.status, 'active')
    assert.equal(readRule(initial).source, 'template')
    assert.ok(readRule(initial).regions.some(region => region.root === join(workspace, 'src')))
    assert.doesNotMatch(JSON.stringify(initial), /"overrides"|"pending"|"intent"/)

    const first = accepted(
      await callTool(ctx, leader.agent, 'team_member_permissions', { member: memberId }),
      'initial member permissions',
    )
    assert.ok(Number.isSafeInteger(first.revision) && first.revision > 0, 'durable revision expected')
    assert.ok(Array.isArray(first.tools), 'permission tools must be an array')
    const readTool = first.tools.find(tool =>
      tool && tool.name === 'read' && tool.owner === 'dsh.fs')
    assert.ok(readTool, 'blueprint-bound read tool must be listed')
    assert.deepEqual(Object.keys(readTool).sort(), ['name', 'owner', 'source'])
    const key = { name: readTool.name, owner: readTool.owner, source: readTool.source }

    for (const [name, args] of [
      ['team_member_permissions', { member: memberId, actor: 'leader' }],
      ['team_grant_permission', {
        member: memberId, expectedRevision: first.revision, key,
        action: 'read', value: null, actor: 'leader',
      }],
      ['team_grant_permission', {
        member: leaderId, expectedRevision: first.revision, key,
        action: 'read', value: null, actor: 'leader',
      }],
      ['team_revoke_permission', {
        member: memberId, expectedRevision: first.revision, key,
        action: 'read', actor: 'leader',
      }],
    ]) {
      refused(await callTool(ctx, member.agent, name, args), `member ${name}`)
    }

    assert.match(
      JSON.stringify((await read(member.agent)).value),
      new RegExp(fixture),
      'denied member management must not alter permissions',
    )

    refused(
      await callTool(ctx, leader.agent, 'team_revoke_permission', {
        member: memberId, expectedRevision: first.revision, key, action: 'read', value: null,
      }),
      'revoke with a grant value',
    )

    refused(
      await callTool(ctx, leader.agent, 'team_grant_permission', {
        member: memberId, expectedRevision: first.revision,
        key: { ...key, source: key.source + '-forged' },
        action: 'read', value: null,
      }),
      'grant with a forged tool source',
    )

    refused(
      await callTool(ctx, leader.agent, 'team_grant_permission', {
        member: memberId, expectedRevision: first.revision, key,
        action: 'web', value: 'allow',
      }),
      'grant outside the member blueprint capability',
    )

    const unchanged = accepted(
      await callTool(ctx, leader.agent, 'team_member_permissions', { member: memberId }),
      'permissions after rejected changes',
    )
    assert.equal(unchanged.revision, first.revision)
    assert.ok(unchanged.tools.some(tool => sameKey(tool, key)))
    assert.match(JSON.stringify((await read(member.agent)).value), new RegExp(fixture))

    refused(
      await callTool(ctx, leader.agent, 'team_grant_permission', {
        member: memberId, expectedRevision: first.revision, key, action: 'read',
        value: { allow: ['.'], default: 'deny' },
      }),
      'expansion above the configured path boundary',
    )

    const revoked = accepted(
      await callTool(ctx, leader.agent, 'team_revoke_permission', {
        member: memberId, expectedRevision: first.revision, key, action: 'read',
      }),
      'first revoke',
    )
    assert.equal(revoked.status, 'applied', revoked.reason)

    const restricted = await access()
    assert.equal(restricted.revision, revoked.revision)
    assert.equal(readRule(restricted).source, 'instance')
    assert.deepEqual(readRule(restricted).regions, [])
    const deniedRead = await read(member.agent)
    assert.equal(deniedRead.isError, true, 'revoked read tool must fail immediately')

    const afterRevoke = accepted(
      await callTool(ctx, leader.agent, 'team_member_permissions', { member: memberId }),
      'permissions after revoke',
    )
    assert.ok(afterRevoke.revision > first.revision, 'revoke must advance the revision')
    assert.ok(afterRevoke.tools.some(tool => sameKey(tool, key)), 'a declared key remains addressable for a later grant')

    refused(
      await callTool(ctx, leader.agent, 'team_grant_permission', {
        member: memberId, expectedRevision: first.revision, key, action: 'read', value: null,
      }),
      'stale grant',
      /revision|stale|conflict|expired/i,
    )
    assert.equal((await read(member.agent)).isError, true)

    const restored = accepted(
      await callTool(ctx, leader.agent, 'team_grant_permission', {
        member: memberId, expectedRevision: afterRevoke.revision, key, action: 'read', value: null,
      }),
      'restore grant',
    )
    assert.equal(restored.status, 'applied', restored.reason)

    assert.deepEqual(readRule(await access()), readRule(initial))
    const restoredRead = await read(member.agent)
    assert.ok(!restoredRead.isError, String(restoredRead.value ?? restoredRead.error ?? ''))
    assert.match(JSON.stringify(restoredRead.value), new RegExp(fixture))

    const afterGrant = accepted(
      await callTool(ctx, leader.agent, 'team_member_permissions', { member: memberId }),
      'permissions after grant',
    )
    assert.ok(afterGrant.revision > afterRevoke.revision, 'grant must advance the revision')
    assert.ok(afterGrant.tools.some(tool => sameKey(tool, key)))

    refused(
      await callTool(ctx, leader.agent, 'team_revoke_permission', {
        member: memberId, expectedRevision: afterRevoke.revision, key, action: 'read',
      }),
      'stale revoke',
      /revision|stale|conflict|expired/i,
    )
    assert.match(JSON.stringify((await read(member.agent)).value), new RegExp(fixture))

    const finalRevoke = accepted(
      await callTool(ctx, leader.agent, 'team_revoke_permission', {
        member: memberId, expectedRevision: afterGrant.revision, key, action: 'read',
      }),
      'second revoke',
    )
    assert.equal(finalRevoke.status, 'applied', finalRevoke.reason)
    assert.equal((await read(member.agent)).isError, true)

    const finalList = accepted(
      await callTool(ctx, leader.agent, 'team_member_permissions', { member: memberId }),
      'permissions after second revoke',
    )
    assert.ok(finalList.revision > afterGrant.revision)
    assert.ok(finalList.tools.some(tool => sameKey(tool, key)), 'a declared key remains addressable for a later grant')
  })
})
