/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"leader-ceiling-exact","evidence":["test:pass"],"tests":[
  ["v040-issue1004-leader-ceiling-exact","exact rules narrow ceilings without disabling or widening the mutation envelope","Exact deny and ask rules tighten covered paths while sibling paths remain grantable and exact allow never widens authority"]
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
const hardCeiling = { read: { allow: [workspace] } }

function blueprintWith(rules) {
  return { data: { permissionMutationEnvelope: { rules } } }
}

function ceiling(rules) {
  return leaderCeiling(blueprintWith(rules), readCapability, workspace)
}

function change(current, target, envelope) {
  return authorizeMutation({ capability: readCapability, actor: 'leader', current, target, hard: hardCeiling, envelope })
}

function accepts(result) {
  assert.deepEqual(result, { ok: true })
}

function rejects(result) {
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.code, 'EXPANSION_DENIED')
  assert.ok(result.reason.trim().length > 0)
}

test('exact rules narrow ceilings without disabling or widening the mutation envelope', () => {
  const exactDeny = ceiling([
    { operationClass: 'read', matcher: { kind: 'subtree', path: '@WORKSPACE@' }, maximumEffect: 'allow' },
    { operationClass: 'read', matcher: { kind: 'exact', path: '@WORKSPACE@/secret' }, maximumEffect: 'deny' },
  ])
  assert.ok(exactDeny, 'subtree allow plus exact deny must keep a usable ceiling')
  accepts(change({}, { read: { allow: [`${workspace}/src/main.ts`] } }, exactDeny))
  rejects(change({}, { read: { allow: [`${workspace}/secret`] } }, exactDeny))
  rejects(change({}, { read: { allow: [`${workspace}/secret/key.txt`] } }, exactDeny))

  const exactAsk = ceiling([
    { operationClass: 'read', matcher: { kind: 'subtree', path: '@WORKSPACE@' }, maximumEffect: 'allow' },
    { operationClass: 'read', matcher: { kind: 'exact', path: '@WORKSPACE@/review' }, maximumEffect: 'ask' },
  ])
  assert.ok(exactAsk, 'subtree allow plus exact ask must keep a usable ceiling')
  accepts(change({}, { read: { ask: [`${workspace}/review/a.ts`] } }, exactAsk))
  rejects(change({}, { read: { allow: [`${workspace}/review/a.ts`] } }, exactAsk))
  accepts(change({}, { read: { allow: [`${workspace}/src/a.ts`] } }, exactAsk))

  const exactAllowCovered = ceiling([
    { operationClass: 'read', matcher: { kind: 'subtree', path: '@WORKSPACE@/src' }, maximumEffect: 'ask' },
    { operationClass: 'read', matcher: { kind: 'exact', path: '@WORKSPACE@/src/key.ts' }, maximumEffect: 'allow' },
  ])
  assert.ok(exactAllowCovered)
  rejects(change({}, { read: { allow: [`${workspace}/src/key.ts`] } }, exactAllowCovered))
  accepts(change({}, { read: { ask: [`${workspace}/src/key.ts`] } }, exactAllowCovered))

  const exactAllowUncovered = ceiling([
    { operationClass: 'read', matcher: { kind: 'subtree', path: '@WORKSPACE@/src' }, maximumEffect: 'allow' },
    { operationClass: 'read', matcher: { kind: 'exact', path: '@WORKSPACE@/contracts/terms.md' }, maximumEffect: 'allow' },
  ])
  assert.ok(exactAllowUncovered, 'an uncovered exact allow must not disable unrelated subtree authority')
  accepts(change({}, { read: { allow: [`${workspace}/src/main.ts`] } }, exactAllowUncovered))
  rejects(change({}, { read: { allow: [`${workspace}/contracts/terms.md`] } }, exactAllowUncovered))

  assert.equal(
    ceiling([
      { operationClass: 'read', matcher: { kind: 'exact', path: '@WORKSPACE@/src/file.ts' }, maximumEffect: 'allow' },
    ]),
    null,
  )
})
