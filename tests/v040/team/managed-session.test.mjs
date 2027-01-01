/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"P5.2","variant":"managed-session","evidence":["test:pass"],"tests":[["p5-managed-consumer-catalog","The managed Guard consumer registers one fixed collaboration catalog and binds in Agent setup","A Team consumer registers exactly the fixed eight-tool collaboration set with Guard, binds the Agent with its persistent managed preset and finite TTL, and exposes only the current role permits"],["p5-managed-consumer-fail-closed","Managed session limits expose only current role permits and fail closed when Guard is unavailable or expired","Missing capabilities, missing identity, a failed update or a removed Guard service all deny tools instead of falling back; a live binding renews before its TTL"],["p5-managed-mode-persistence","Managed mode and binding generations persist monotonically","Team mode is immutable once stored, defaults to native, and managed binding generations advance durably"],["p5-managed-panel-state","Managed Team status distinguishes waiting, active, released, expired, incompatible and unavailable states","The Team dashboard can show a managed team waiting for a Guard binding, an active binding count, a released binding, an expired binding, an incompatible Guard service, and an unavailable Guard service."]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MANAGED_PRESET_ID,
  createManagedSessionHost,
} from '../../../packages/runtime/src/composition/session-guard.ts'
import {
  nextManagedGeneration,
  readTeamMode,
  writeTeamMode,
} from '../../../packages/runtime/src/composition/managed-record.ts'

const FEATURES = [
  'managed-session',
  'managed-collaboration',
  'managed-resource-separation',
  'managed-collaboration-release',
]

function view(request, state, revision) {
  return {
    bindingId: 'binding-1',
    sessionId: request.sessionId ?? 'session-1',
    setId: request.setId ?? 'set-1',
    presetId: MANAGED_PRESET_ID,
    instanceId: request.instanceId ?? 'instance-1',
    generation: request.generation ?? 1,
    teamId: request.teamId ?? 'team-1',
    memberId: request.memberId ?? 'member-1',
    role: request.role ?? 'leader',
    allowedTools: request.allowedTools ?? [],
    revision,
    state,
    ...(request.ttlMs === undefined ? {} : { ttlMs: request.ttlMs }),
  }
}

function guardService() {
  const calls = {
    register: [],
    bind: [],
    update: [],
    renew: [],
    release: [],
    releaseSet: [],
  }
  let revision = 0
  const service = {
    protocol: { name: 'dsh-session-guard', major: 1, minor: 2 },
    capabilities: () => ({ features: FEATURES }),
    async registerCollaborationSet(request) {
      calls.register.push(request)
      return { ok: true, value: { setId: 'set-1', tools: request.tools.map(tool => tool.name) } }
    },
    async bindManagedSession(request) {
      calls.bind.push(request)
      revision = 1
      return { ok: true, value: view(request, 'active', revision) }
    },
    async updateManagedSession(request) {
      calls.update.push(request)
      revision = request.expectedRevision + 1
      return {
        ok: true,
        value: {
          ...view({}, 'active', revision),
          allowedTools: [...request.allowedTools].sort(),
          revision,
        },
      }
    },
    async renewManagedSession(request) {
      calls.renew.push(request)
      return { ok: true, value: view({}, 'active', revision) }
    },
    async releaseManagedSession(request) {
      calls.release.push(request)
      return { ok: true, value: view({}, 'released', revision + 1) }
    },
    async releaseCollaborationSet(request) {
      calls.releaseSet.push(request)
      return { ok: true, value: { setId: request.setId, releasedBindings: [] } }
    },
  }
  return { service, calls }
}

function hostFor(service) {
  const listeners = []
  let current = service
  return {
    listeners,
    host: {
      get: name => (name === 'sessionGuard' ? current : undefined),
      on: (event, handler) => {
        listeners.push({ event, handler })
        return () => {}
      },
    },
    remove() { current = undefined },
  }
}

function agent(id = 'session-1') {
  return {
    id,
    ctx: {},
    session: { id, header: { cwd: '/workspace', agentPreset: MANAGED_PRESET_ID } },
  }
}

function member(permitted) {
  return {
    operations: {},
    allowed: () => true,
    permits: name => permitted.includes(name),
  }
}

test('The managed Guard consumer registers one fixed collaboration catalog and binds in Agent setup', async () => {
  const { service, calls } = guardService()
  const { host } = hostFor(service)
  const managed = createManagedSessionHost(host, definition => ({ ...definition }), {
    enabled: true,
    ttlMs: 1_000,
    renewMs: 50,
  })
  await managed.ready()
  assert.equal(calls.register.length, 1)
  const registered = calls.register[0]
  assert.equal(registered.version, 1)
  assert.equal(registered.protocol, 'dsh-agent-team/guard-collaboration')
  assert.deepEqual(registered.tools.map(tool => tool.name).sort(), [
    'team_collect',
    'team_delegate',
    'team_finish',
    'team_inbox',
    'team_read_result',
    'team_report_progress',
    'team_send_message',
    'team_status',
  ])
  assert.ok(registered.tools.every(tool => tool.effect === 'collaboration'))

  await managed.ready()
  assert.equal(calls.register.length, 1, 'repeated readiness must not re-register the fixed set')

  const session = agent()
  managed.prepare({
    sessionId: session.session.id,
    instanceId: 'instance-1',
    team: 'team-1',
    member: 'member-1',
    role: 'leader',
    generation: 3,
  })
  await managed.registration.setup({}, session, () => ({}))
  assert.equal(calls.bind.length, 1)
  const bind = calls.bind[0]
  assert.equal(bind.presetId, MANAGED_PRESET_ID)
  assert.equal(bind.sessionId, session.session.id)
  assert.equal(bind.generation, 3)
  assert.equal(bind.allowedTools.length, 0, 'a new binding starts closed')
  assert.equal(bind.ttlMs, 1_000)

  managed.attach(session, member(['team_status', 'team_inbox']))
  await managed.refresh(session, true)
  assert.equal(calls.update.length, 1)
  assert.deepEqual(calls.update[0].allowedTools, ['team_inbox', 'team_status'])
  await managed.refresh(session, false)
  assert.deepEqual(calls.update[1].allowedTools, [])
  assert.equal(managed.owns(session), true)

  await managed.release(session)
  assert.equal(calls.release.length, 1)
  assert.equal(managed.owns(session), false)
  await managed.dispose()
  assert.equal(calls.releaseSet.length, 1)
})

test('Managed session limits expose only current role permits and fail closed when Guard is unavailable or expired', async () => {
  const wrong = guardService()
  wrong.service.capabilities = () => ({ features: ['managed-session'] })
  const wrongHost = hostFor(wrong.service)
  const unsupported = createManagedSessionHost(wrongHost.host, definition => ({ ...definition }))
  await assert.rejects(() => unsupported.ready(), /managed Guard is unavailable/)
  assert.equal(unsupported.teamStatus('team-1').state, 'incompatible')

  const { service, calls } = guardService()
  let current = service
  const { host, remove } = hostFor(service)
  const managed = createManagedSessionHost(host, definition => ({ ...definition }), {
    enabled: true,
    ttlMs: 1_000,
    renewMs: 10,
  })
  const identity = {
    sessionId: 'session-1',
    instanceId: 'instance-1',
    team: 'team-1',
    member: 'member-1',
    role: 'leader',
    generation: 1,
  }
  const session = agent()
  assert.throws(() => managed.prepare(identity), /collaboration set/)
  await managed.ready()
  await assert.rejects(() => managed.registration.setup({}, session, () => ({})), /identity was not prepared/)

  managed.prepare(identity)
  await managed.registration.setup({}, session, () => ({}))
  managed.attach(session, member(['team_status']))
  await managed.refresh(session, true)
  assert.deepEqual(calls.update[0].allowedTools, ['team_status'])

  const renewed = new Promise(resolve => {
    const timer = setInterval(() => {
      if (calls.renew.length > 0) {
        clearInterval(timer)
        resolve()
      }
    }, 5)
  })
  await renewed
  assert.equal(calls.renew.length, 1)

  service.updateManagedSession = async request => {
    calls.update.push(request)
    return { ok: false, error: { code: 'EXPIRED', message: 'managed binding expired' } }
  }
  await assert.rejects(() => managed.refresh(session, true), /managed binding expired/)
  assert.equal(managed.owns(session), false, 'a failed update closes the managed surface')
  remove()
  assert.equal(managed.owns(session), false, 'a removed Guard service closes the managed surface')

  const restored = guardService()
  const restoredHost = hostFor(restored.service)
  const second = createManagedSessionHost(restoredHost.host, definition => ({ ...definition }))
  await second.ready()
  second.prepare({ ...identity, sessionId: 'session-2' })
  const other = agent('session-2')
  await second.registration.setup({}, other, () => ({}))
  assert.equal(restored.calls.bind.length, 1)
  await second.release(other)
  await second.dispose()
})

test('Managed mode and binding generations persist monotonically', () => {
  const rows = new Map()
  const transaction = {
    get: key => rows.get(key) ?? null,
    create: (key, value) => {
      const row = { subject: key, revision: 1, appliedRevision: 1, pending: null, value }
      rows.set(key, row)
      return row
    },
    change: (expected, value, intent) => {
      const current = rows.get(expected.subject)
      assert.equal(current?.revision, expected.revision)
      const row = {
        subject: expected.subject,
        revision: expected.revision + 1,
        appliedRevision: intent === null ? expected.revision + 1 : expected.appliedRevision,
        pending: intent,
        value,
      }
      rows.set(expected.subject, row)
      return row
    },
  }
  const repository = { transaction: operation => operation(transaction) }
  assert.equal(readTeamMode(repository, 'team-1'), 'native')
  writeTeamMode(transaction, 'team-1', 'managed')
  assert.equal(readTeamMode(repository, 'team-1'), 'managed')
  assert.throws(() => writeTeamMode(transaction, 'team-1', 'native'), /immutable/)

  assert.equal(nextManagedGeneration(repository, 'session-1'), 1)
  assert.equal(nextManagedGeneration(repository, 'session-1'), 2)
  assert.equal(nextManagedGeneration(repository, 'session-1'), 3)
  assert.equal(nextManagedGeneration(repository, 'session-2'), 1)
})

test('Managed Team status distinguishes waiting, active, released, expired, incompatible and unavailable states', async () => {
  const { service } = guardService()
  const { host, remove } = hostFor(service)
  const managed = createManagedSessionHost(host, definition => ({ ...definition }), {
    enabled: true,
    ttlMs: 1_000,
    renewMs: 500,
  })
  await managed.ready()
  assert.deepEqual(managed.teamStatus('team-1'), {
    enabled: true,
    available: true,
    state: 'waiting',
    activeBindings: 0,
  })
  const identity = {
    sessionId: 'session-1',
    instanceId: 'instance-1',
    team: 'team-1',
    member: 'member-1',
    role: 'leader',
    generation: 1,
  }
  const session = agent()
  managed.prepare(identity)
  await managed.registration.setup({}, session, () => ({}))
  managed.attach(session, member(['team_status']))
  await managed.refresh(session, true)
  assert.equal(managed.teamStatus('team-1').state, 'active')
  assert.equal(managed.teamStatus('team-1').activeBindings, 1)
  await managed.release(session)
  assert.equal(managed.teamStatus('team-1').state, 'released')
  assert.equal(managed.teamStatus('team-1').activeBindings, 0)

  managed.prepare(identity)
  await managed.registration.setup({}, session, () => ({}))
  managed.attach(session, member(['team_status']))
  service.updateManagedSession = async request => {
    assert.equal(request.bindingId, 'binding-1')
    return { ok: false, error: { code: 'EXPIRED', message: 'managed binding expired' } }
  }
  await assert.rejects(() => managed.refresh(session, true), /managed binding expired/)
  assert.equal(managed.teamStatus('team-1').state, 'expired')
  remove()
  assert.equal(managed.teamStatus('team-1').state, 'unavailable')
  await managed.dispose()
})
