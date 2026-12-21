/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"officer","evidence":["test:pass"],"tests":[
  ["v040-r52-officer-template","officerTemplate reads enabled v7 review routing","Only an enabled normalized reviewRouting block selects an officer template"],
  ["v040-r52-officer-default","reviewDestination keeps Leader notification without routing configuration","An absent reviewRouting block routes ordinary requests to Leader regardless of availability"],
  ["v040-r52-officer-exceptions","leaderExceptions match the exact member template and tool coordinate","An exception routes to Leader before Officer availability is considered"],
  ["v040-r52-officer-availability","reviewDestination selects only one online active Officer","Offline, failing probes and ambiguous active rows hold without Leader takeover"],
  ["v040-r52-officer-unavailable","terminal Officer history uses whenOfficerUnavailable but never-hired does not","Archived and disposed rows follow policy while absent rows always hold"],
  ["v040-r52-officer-self","reviewDestination prevents an Officer from approving itself","Default routing holds self requests while an explicit Leader exception still routes to Leader"],
  ["v040-r52-officer-vacancy","assertVacancy enforces one active Officer before hire or restore","Inactive rows do not occupy the seat and non-officer templates are unaffected"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeBlueprint, writeBlueprint } from '@dsh-agent-team/domain'
import { source } from '../host/team-kit.mjs'
import {
  assertVacancy,
  officerTemplate,
  reviewDestination,
} from '../../../packages/runtime/src/composition/officer.ts'

const base = (await source(2)).data

function configured(overrides = {}) {
  return {
    enabled: true,
    officerTemplateId: 'researcher',
    ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
    whenOfficerUnavailable: 'leader',
    ...overrides,
  }
}

function blueprint(route) {
  const document = structuredClone(base)
  if (route !== undefined) document.reviewRouting = route
  return decodeBlueprint(writeBlueprint(document))
}

function member(id, template, status = 'SETTLED') {
  return { id, template, status, generation: 1, history: [] }
}

function team(members, overrides = {}) {
  return {
    id: 'team-officer',
    leader: 'leader-1',
    templates: ['researcher', 'operator'],
    limit: 4,
    revision: 0,
    members,
    ...overrides,
  }
}

const bash = { owner: 'dsh.subprocess', name: 'bash' }
const grep = { owner: 'dsh.search', name: 'grep' }

test('officerTemplate reads enabled v7 review routing', () => {
  assert.equal(officerTemplate(blueprint()), undefined)
  assert.equal(officerTemplate(blueprint(configured())), 'researcher')
})

test('reviewDestination keeps Leader notification without routing configuration', () => {
  const plain = blueprint()
  const members = team([member('operator-1', 'operator')])
  assert.deepEqual(reviewDestination(plain, members, 'operator-1', grep, () => false), { kind: 'leader' })
  assert.deepEqual(reviewDestination(plain, members, 'leader-1', grep, () => false), { kind: 'leader' })
})

test('leaderExceptions match the exact member template and tool coordinate', () => {
  const routed = blueprint(configured({
    ordinaryToolApprovals: {
      default: 'officer',
      leaderExceptions: [{ memberTemplateId: 'operator', tool: bash }],
    },
  }))
  const operatorOnly = team([member('operator-1', 'operator')])
  assert.deepEqual(
    reviewDestination(routed, operatorOnly, 'operator-1', bash, () => { throw new Error('unexpected probe') }),
    { kind: 'leader' },
  )

  const active = team([member('officer-1', 'researcher'), member('operator-1', 'operator')])
  const online = id => id === 'officer-1'
  assert.deepEqual(
    reviewDestination(routed, active, 'operator-1', bash, online),
    { kind: 'leader' },
  )
  assert.deepEqual(
    reviewDestination(routed, active, 'operator-1', grep, online),
    { kind: 'officer', member: 'officer-1' },
  )
  assert.deepEqual(
    reviewDestination(routed, active, 'operator-1', { owner: 'dsh.subprocess', name: 'grep' }, online),
    { kind: 'officer', member: 'officer-1' },
  )
  assert.deepEqual(
    reviewDestination(routed, active, 'operator-1', { owner: 'dsh.search', name: 'bash' }, online),
    { kind: 'officer', member: 'officer-1' },
  )
})

test('reviewDestination selects only one online active Officer', () => {
  const routed = blueprint(configured({ whenOfficerUnavailable: 'leader' }))
  const active = team([member('officer-1', 'researcher')])
  assert.deepEqual(
    reviewDestination(routed, active, 'operator-1', grep, id => id === 'officer-1'),
    { kind: 'officer', member: 'officer-1' },
  )
  assert.deepEqual(
    reviewDestination(routed, active, 'operator-1', grep, () => false),
    { kind: 'hold', reason: 'officer-availability-unconfirmed' },
  )
  assert.deepEqual(
    reviewDestination(routed, active, 'operator-1', grep, () => { throw new Error('probe failed') }),
    { kind: 'hold', reason: 'officer-availability-unconfirmed' },
  )

  const historical = team([
    member('officer-1', 'researcher'),
    member('officer-old', 'researcher', 'ARCHIVED'),
  ])
  assert.deepEqual(
    reviewDestination(routed, historical, 'operator-1', grep, id => id === 'officer-1'),
    { kind: 'officer', member: 'officer-1' },
  )

  const doubled = team([
    member('officer-1', 'researcher'),
    member('officer-2', 'researcher'),
  ])
  let probes = 0
  assert.deepEqual(
    reviewDestination(routed, doubled, 'operator-1', grep, () => { probes += 1; return true }),
    { kind: 'hold', reason: 'multiple-active-officers' },
  )
  assert.equal(probes, 0)
})

test('terminal Officer history uses whenOfficerUnavailable but never-hired does not', () => {
  const toLeader = blueprint(configured({ whenOfficerUnavailable: 'leader' }))
  const toHold = blueprint(configured({ whenOfficerUnavailable: 'hold' }))
  const unavailableProbe = () => { throw new Error('unexpected probe') }

  for (const status of ['ARCHIVED', 'DISPOSED']) {
    const unavailable = team([member('officer-1', 'researcher', status)])
    assert.deepEqual(
      reviewDestination(toLeader, unavailable, 'operator-1', grep, unavailableProbe),
      { kind: 'leader' },
    )
    assert.deepEqual(
      reviewDestination(toHold, unavailable, 'operator-1', grep, unavailableProbe),
      { kind: 'hold', reason: 'officer-unavailable' },
    )
  }

  const neverHired = team([member('operator-1', 'operator')])
  assert.deepEqual(
    reviewDestination(toLeader, neverHired, 'operator-1', grep, () => true),
    { kind: 'hold', reason: 'officer-never-hired' },
  )
  assert.deepEqual(
    reviewDestination(toHold, neverHired, 'operator-1', grep, () => true),
    { kind: 'hold', reason: 'officer-never-hired' },
  )
})

test('reviewDestination prevents an Officer from approving itself', () => {
  const active = team([member('officer-1', 'researcher')])
  assert.deepEqual(
    reviewDestination(blueprint(configured()), active, 'officer-1', bash, () => true),
    { kind: 'hold', reason: 'self-review' },
  )

  const routed = blueprint(configured({
    ordinaryToolApprovals: {
      default: 'officer',
      leaderExceptions: [{ memberTemplateId: 'researcher', tool: bash }],
    },
  }))
  assert.deepEqual(
    reviewDestination(routed, active, 'officer-1', bash, () => { throw new Error('unexpected probe') }),
    { kind: 'leader' },
  )
})

test('assertVacancy enforces one active Officer before hire or restore', () => {
  const plain = blueprint()
  const routed = blueprint(configured())
  const active = team([member('officer-1', 'researcher')])

  assert.doesNotThrow(() => assertVacancy(plain, active, 'researcher'))
  assert.doesNotThrow(() => assertVacancy(routed, team([]), 'researcher'))
  assert.doesNotThrow(() => assertVacancy(routed, active, 'operator'))
  assert.throws(() => assertVacancy(routed, active, 'researcher'), { message: 'OFFICER_ALREADY_ACTIVE' })

  const activeAndArchived = team([
    member('officer-1', 'researcher'),
    member('officer-old', 'researcher', 'ARCHIVED'),
  ])
  assert.throws(
    () => assertVacancy(routed, activeAndArchived, 'researcher'),
    { message: 'OFFICER_ALREADY_ACTIVE' },
  )

  for (const status of ['ARCHIVED', 'DISPOSED']) {
    const inactive = team([member('officer-1', 'researcher', status)])
    assert.doesNotThrow(() => assertVacancy(routed, inactive, 'researcher'))
  }
  const inactiveHistory = team([
    member('officer-1', 'researcher', 'ARCHIVED'),
    member('officer-2', 'researcher', 'DISPOSED'),
  ])
  assert.doesNotThrow(() => assertVacancy(routed, inactiveHistory, 'researcher'))
})
