/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"leader-ceiling","evidence":["test:pass"],"tests":[
  ["v040-r51-leader-ceiling-1","bounds file reads inside and outside declared workspace subtrees","Only representable declared role boundaries can authorize a permission change"],
  ["v040-r51-leader-ceiling-2","keeps deny subtree ceilings stricter than allow ceilings","Only representable declared role boundaries can authorize a permission change"],
  ["v040-r51-leader-ceiling-3","caps ask rules so they cannot authorize allow","Only representable declared role boundaries can authorize a permission change"],
  ["v040-r51-leader-ceiling-4","treats missing and empty envelopes as no expansion authority","Only representable declared role boundaries can authorize a permission change"],
  ["v040-r51-leader-ceiling-5","returns null for ceilings that cannot be represented exactly","Only representable declared role boundaries can authorize a permission change"],
  ["v040-r51-leader-ceiling-6","does not borrow ceilings from unrelated tools or axes","Only representable declared role boundaries can authorize a permission change"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { leaderCeiling } from '../../../packages/runtime/src/composition/leader-ceiling.ts'
import { authorizeMutation } from '../../../packages/runtime/governance/permission-mutation.ts'

const workspace = '/workspace'
const readCapability = {
  key: { source: 'dsh-native', owner: 'dsh.fs', name: 'read' },
  service: 'fs',
  executor: 'fs',
  effects: ['read'],
}
const hardCeiling = {
  read: { allow: [workspace] },
  write: { allow: [workspace] },
}

function blueprintWith(rules) {
  if (rules === undefined) return { data: {} }
  return { data: { permissionMutationEnvelope: { rules } } }
}

function ceiling(rules, capability = readCapability) {
  return leaderCeiling(blueprintWith(rules), capability, workspace)
}

function change(capability, current, target, envelope, hard = hardCeiling) {
  return authorizeMutation({ capability, actor: 'leader', current, target, hard, envelope })
}

function accepts(result) {
  assert.deepEqual(result, { ok: true })
}

function rejects(result, code = 'EXPANSION_DENIED') {
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.code, code)
  assert.ok(result.reason.trim().length > 0)
}

test('bounds file reads inside and outside declared workspace subtrees', () => {
  const envelope = ceiling([
    {
      operationClass: 'read',
      matcher: { kind: 'subtree', path: '@WORKSPACE@/src' },
      maximumEffect: 'allow',
    },
  ])
  assert.ok(envelope)
  accepts(change(readCapability, {}, { read: { allow: [`${workspace}/src/main.ts`] } }, envelope))
  rejects(change(readCapability, {}, { read: { allow: [`${workspace}/other/main.ts`] } }, envelope))
})

test('keeps deny subtree ceilings stricter than allow ceilings', () => {
  const envelope = ceiling([
    {
      operationClass: 'read',
      matcher: { kind: 'subtree', path: '@WORKSPACE@/src' },
      maximumEffect: 'allow',
    },
    {
      operationClass: 'read',
      matcher: { kind: 'subtree', path: '@WORKSPACE@/src/private' },
      maximumEffect: 'deny',
    },
  ])
  assert.ok(envelope)
  accepts(change(readCapability, {}, { read: { allow: [`${workspace}/src/public.ts`] } }, envelope))
  rejects(change(readCapability, {}, { read: { allow: [`${workspace}/src/private/key.ts`] } }, envelope))
})

test('caps ask rules so they cannot authorize allow', () => {
  const envelope = ceiling([
    {
      operationClass: 'read',
      matcher: { kind: 'subtree', path: '@WORKSPACE@/review' },
      maximumEffect: 'ask',
    },
  ])
  assert.ok(envelope)
  accepts(change(readCapability, {}, { read: { ask: [`${workspace}/review/a.ts`] } }, envelope))
  rejects(change(readCapability, {}, { read: { allow: [`${workspace}/review/a.ts`] } }, envelope))
})

test('treats missing and empty envelopes as no expansion authority', () => {
  assert.equal(ceiling(undefined), null)
  const empty = ceiling([])
  assert.deepEqual(empty, {})
  const target = { read: { allow: [`${workspace}/src/a.ts`] } }
  rejects(change(readCapability, {}, target, empty))
  rejects(change(readCapability, {}, target, ceiling(undefined)), 'CEILING_UNAVAILABLE')
})

test('returns null for ceilings that cannot be represented exactly', () => {
  const exact = ceiling([
    {
      operationClass: 'read',
      matcher: { kind: 'exact', path: '@WORKSPACE@/src/file.ts' },
      maximumEffect: 'allow',
    },
  ])
  assert.equal(exact, null)

  const bashCapability = {
    key: { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' },
    service: 'pty',
    executor: 'terminal',
    effects: ['read', 'write', 'execute'],
    runtime: { read: [], write: [] },
  }
  const fingerprint = leaderCeiling(
    blueprintWith([
      {
        operationClass: 'bash',
        matcher: { kind: 'fingerprint', fingerprint: 'bash -lc true' },
        maximumEffect: 'allow',
      },
    ]),
    bashCapability,
    workspace,
  )
  assert.equal(fingerprint, null)
})

test('does not borrow ceilings from unrelated tools or axes', () => {
  const unrelated = ceiling([
    {
      operationClass: 'write',
      matcher: { kind: 'subtree', path: '@WORKSPACE@' },
      maximumEffect: 'allow',
    },
  ])
  assert.deepEqual(unrelated, {})
  rejects(change(readCapability, {}, { read: { allow: [`${workspace}/src/a.ts`] } }, unrelated))

  const mixedCapability = {
    ...readCapability,
    key: { ...readCapability.key },
    service: 'search',
    executor: 'process',
    effects: ['read', 'execute'],
  }
  const envelope = ceiling(
    [
      {
        operationClass: 'read',
        matcher: { kind: 'subtree', path: '@WORKSPACE@/src' },
        maximumEffect: 'allow',
      },
    ],
    mixedCapability,
  )
  assert.ok(envelope)
  rejects(
    change(
      mixedCapability,
      {},
      { read: { allow: [`${workspace}/src/a.ts`] }, execute: 'allow' },
      envelope,
      { read: { allow: [workspace] }, execute: 'allow' },
    ),
  )
})
