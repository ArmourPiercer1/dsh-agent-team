/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R5.4首","variant":"guard-revoke","evidence":["test:pass"],"tests":[["v040-r54-guard-revoke","public guard revocation invalidates a retained binding and cannot reuse a confirmation","Revocation closes a pending challenge or attached binding. Trusted unchanged policy may create a new binding, without reviving an old one."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { activateGuard } from '../../../packages/session-guard/src/index.ts'
import { newHome, requireHome } from '../support/home.mjs'

const PRESET = 'dsh-guard-v040'

test('public guard revocation invalidates a retained binding and cannot reuse a confirmation', async () => {
  const home = await newHome('ordinary-guard-revoke')
  const workspace = await newHome('ordinary-guard-revoke-workspace')
  let guard
  try {
    await mkdir(join(workspace, '.dsh-guard'), { recursive: true })
    await writeFile(join(workspace, '.dsh-guard', 'policy.yaml'), 'version: 1\ntools: {}\n')
    const sessionId = 'managed-session'
    const agent = {
      session: { id: sessionId, header: { cwd: workspace, agentPreset: PRESET } },
      ctx: {},
    }
    let owned = false
    let binding
    const hooks = new Map()
    const host = {
      agents: { get: id => id === sessionId ? agent : undefined },
      agentPresets: {
        presetForSession: session => session === agent.session ? PRESET : undefined,
        composedPreset: ctx => ctx === agent.ctx ? PRESET : undefined,
      },
      on(event, callback) {
        hooks.set(event, callback)
        return () => hooks.delete(event)
      },
    }
    const registration = {
      id: PRESET,
      async setup() {},
      attach(requested, resolve) {
        assert.equal(requested, agent)
        binding = resolve(requested)
        owned = true
      },
      revoke(requested) {
        if (requested === agent) owned = false
      },
      owns(requested) {
        return requested === agent && owned
      },
      async dispose() {
        owned = false
      },
    }
    guard = await activateGuard(host, {
      home,
      user: '1000',
      hostId: 'guard-revoke-host',
      workspaces: () => [{ path: workspace, sessionIds: [sessionId] }],
    }, registration)
    const pending = guard.begin(sessionId)
    assert.ok(pending)
    guard.revoke(agent)
    assert.throws(() => guard.accept(sessionId, pending))
    const challenge = guard.begin(sessionId)
    assert.ok(challenge, 'untrusted policy must issue a confirmation challenge')
    guard.accept(sessionId, challenge)
    const retained = binding
    assert.ok(retained, 'accepting the challenge must attach the managed binding')
    assert.equal(retained.current(), true, 'accepted binding must start current')
    guard.revoke(agent)
    assert.equal(owned, false, 'revoke must reach the registration')
    assert.equal(retained.current(), false, 'revoke must invalidate the retained binding')
    assert.equal(guard.begin(sessionId), undefined, 'unchanged trusted policy may be reused')
    assert.ok(binding && binding !== retained, 'a new activation must attach a fresh binding')
    assert.equal(binding.current(), true, 'fresh binding must be current')
    assert.equal(retained.current(), false, 'superseded binding must stay invalid')
  } finally {
    try {
      await guard?.close()
    } finally {
      await Promise.all([
        rm(await requireHome(home), { recursive: true }),
        rm(await requireHome(workspace), { recursive: true }),
      ])
    }
  }
})
