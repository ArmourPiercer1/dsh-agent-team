/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"shell-request","evidence":["test:pass"],"tests":[
  ["v040-r51-shell-request-1","approves a valid shell request with canonical bytes and an opaque summary","Only the canonical command and paths matching an authorized shell operation can be approved"],
  ["v040-r51-shell-request-2","requires injected approval and rejects malformed or foreign operations","Only the canonical command and paths matching an authorized shell operation can be approved"],
  ["v040-r51-shell-request-3","limits cwd to the verified workspace and normalizes scope uniqueness","Only the canonical command and paths matching an authorized shell operation can be approved"],
  ["v040-r51-shell-request-4","binds context, action, target and every payload field into the digest","Only the canonical command and paths matching an authorized shell operation can be approved"],
  ["v040-r51-shell-request-5","parseShellPayload accepts only exact canonical shell payloads","Only the canonical command and paths matching an authorized shell operation can be approved"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { createShellPreflight, parseShellPayload } from '../../../packages/runtime/src/composition/shell-request.ts'

const WS = '/workspace'
const KEY = Object.freeze({ source: 'native', owner: 'shell', name: 'bash' })
const CALLER = Object.freeze({ id: 'member', sessionId: 'session', instanceId: '00000000-0000-4000-8000-000000000001', role: 'member', team: 'team', member: 'member' })
const DEFAULT_COMMAND = 'printf "  keep  "'
const context = (revision = 1) => Object.freeze({
  subject: Object.freeze({ host: 'host', session: 'session', generation: 1, product: 'guard' }),
  workspace: WS,
  revision,
})
function approver(calls, mode = 'allow') {
  return (caller, request) => {
    calls.push([caller, request])
    if (mode === 'throw') throw new Error('refused')
    if (mode === 'null') return null
    if (mode === 'malformed') return { action: request.action, target: request.target }
    return true
  }
}
function operation(payload = {}, overrides = {}) {
  return { action: KEY, target: WS, payload: { command: DEFAULT_COMMAND, cwd: WS, read: [WS], write: [], ...payload }, ...overrides }
}
function create(calls = [], mode = 'allow', ctx = context(), action = KEY) {
  return createShellPreflight({ context: ctx, action, preflight: approver(calls, mode) })
}

test('approves a valid shell request with canonical bytes and an opaque summary', () => {
  const calls = []
  const command = '  printf "TOKEN=top-secret --password hunter2"  \n'
  const read = [`${WS}/secrets/credential.json`]
  const input = operation({ command, read, write: ['build'] })
  const prepared = create(calls)(CALLER, input)
  assert.ok(prepared)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], CALLER)
  assert.equal(calls[0][1], input)
  assert.deepEqual(prepared.action, KEY)
  assert.equal(prepared.target, WS)
  assert.match(prepared.digest, /^[0-9a-f]{64}$/)
  const parsed = parseShellPayload(prepared.payload)
  assert.ok(parsed)
  assert.deepEqual(parsed, { command, cwd: WS, read, write: ['build'] })
  assert.ok(Object.isFrozen(prepared) && Object.isFrozen(parsed) && Object.isFrozen(parsed.read) && Object.isFrozen(parsed.write))
  assert.match(prepared.summary, /bash/)
  assert.match(prepared.summary, /risk/i)
  for (const hidden of ['TOKEN', 'top-secret', 'hunter2', 'credential', 'build', 'printf']) assert.equal(prepared.summary.includes(hidden), false)
})

test('requires injected approval and rejects malformed or foreign operations', () => {
  for (const mode of ['null', 'throw', 'malformed']) {
    const calls = []
    assert.equal(create(calls, mode)(CALLER, operation()), null)
    assert.equal(calls.length, 1)
  }
  const calls = []
  const run = create(calls)
  const invalid = [
    operation({}, { action: { ...KEY, name: 'sh' } }),
    operation({}, { action: { ...KEY, extra: true } }),
    operation({ extra: true }),
    operation({ command: '   ' }),
    operation({ command: 'echo\0bad' }),
    operation({ command: 7 }),
    operation({ cwd: 7 }),
    operation({ read: `${WS}/src` }),
    operation({ read: [7] }),
    operation({ write: [''] }),
    operation({ read: undefined }),
    operation({}, { extra: true }),
  ]
  for (const request of invalid) assert.equal(run(CALLER, request), null)
  assert.equal(calls.length, 0)
})

test('limits cwd to the verified workspace and normalizes scope uniqueness', () => {
  const calls = []
  const run = create(calls)
  const accepted = run(CALLER, operation({ cwd: '.', read: ['src'], write: ['build'] }))
  assert.ok(accepted)
  assert.deepEqual(parseShellPayload(accepted.payload), { command: DEFAULT_COMMAND, cwd: '.', read: ['src'], write: ['build'] })
  for (const cwd of [`${WS}/sub`, '/elsewhere', '../other']) assert.equal(run(CALLER, operation({ cwd })), null)
  for (const payload of [{ read: ['src', './src'] }, { write: ['build', './build'] }, { read: ['src', 'src'] }]) {
    assert.equal(run(CALLER, operation(payload)), null)
  }
  assert.equal(calls.length, 1)
})

test('binds context, action, target and every payload field into the digest', () => {
  const measure = (payload = {}, overrides = {}, ctx = context()) => {
    const prepared = create([], 'allow', ctx)(CALLER, operation(payload, overrides))
    assert.ok(prepared)
    return prepared
  }
  const baseline = measure()
  const variants = [
    measure({ command: `${DEFAULT_COMMAND} ` }),
    measure({ cwd: '.' }),
    measure({ read: [`${WS}/other`] }),
    measure({ read: [`${WS}/a`, `${WS}/b`] }),
    measure({ write: ['out'] }),
    measure({}, { target: `${WS}/target` }),
    measure({}, {}, context(2)),
  ]
  for (const variant of variants) assert.notEqual(variant.digest, baseline.digest)
  assert.equal(measure().digest, baseline.digest)
  const calls = []
  assert.equal(create(calls)(CALLER, operation({}, { action: { ...KEY, source: 'other' } })), null)
  assert.equal(calls.length, 0)
  const input = operation()
  const captured = create()(CALLER, input)
  assert.ok(captured)
  input.payload.read.push('/later')
  assert.deepEqual(parseShellPayload(captured.payload).read, [WS])
})

test('parseShellPayload accepts only exact canonical shell payloads', () => {
  const payload = { command: 'printf "a b" ', cwd: '.', read: ['src'], write: [] }
  const text = JSON.stringify(payload)
  assert.deepEqual(parseShellPayload(text), payload)
  assert.notStrictEqual(parseShellPayload(text), parseShellPayload(text))
  const reordered = `{"cwd":${JSON.stringify(payload.cwd)},"command":${JSON.stringify(payload.command)},"read":["src"],"write":[]}`
  const invalid = [
    JSON.stringify(payload, null, 2),
    reordered,
    JSON.stringify({ ...payload, extra: true }),
    JSON.stringify({ command: payload.command, cwd: payload.cwd, read: payload.read }),
    text.replace('printf', '\\u0070rintf'),
    '{"command":"ok","command":"changed","cwd":".","read":[],"write":[]}',
    JSON.stringify({ ...payload, command: '   ' }),
    JSON.stringify({ ...payload, command: 'bad\0' }),
    JSON.stringify({ ...payload, command: 'bad\uD800' }),
    JSON.stringify({ ...payload, cwd: '' }),
    JSON.stringify({ ...payload, read: ['src', 'src'] }),
    JSON.stringify({ ...payload, write: [1] }),
    null,
    7,
    '',
    'not json',
    '[]',
  ]
  for (const value of invalid) assert.equal(parseShellPayload(value), null)
})
