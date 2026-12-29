import test from 'node:test'
import assert from 'node:assert/strict'
import { coversPath, decide, launchRequirements } from '@dsh-agent-team/policy'
import type { Operation, Rules } from '@dsh-agent-team/policy'
import { binding, check, compiled, context, input, read, wide, write } from './fixture.ts'
import { examples, key } from './examples.ts'
import * as blueprint from '../../../packages/domain/blueprint/src/path-rules.ts'
import * as member from '../../../packages/runtime/member-io-policy/src/path-rules.ts'

test('two members retain all independent file, shell and Web decisions', () => {
  const cases = examples('/workspace')
  assert.equal(cases.length, 2)
  for (const { input, operations } of cases) {
    const snapshot = compiled(input)
    assert.equal(operations.length, 9)
    for (const { operation, want } of operations) {
      const result = decide(snapshot, operation)
      assert.equal(result.verdict, want, JSON.stringify({ operation, result }))
      assert(result.reason && result.matches.length)
    }
  }
})

test('launch requirements keep search, terminal and runtime scopes separate', () => {
  for (const { input, launch } of examples('/workspace')) {
    const snapshot = compiled(input)
    for (const [name, expected] of Object.entries(launch)) {
      const result = launchRequirements(snapshot, { context: input.context, key: key(name) })
      assert(result.ok)
      assert.deepEqual(result.value.read, expected.read)
      assert.deepEqual(result.value.write, expected.write)
      assert.deepEqual(result.value.runtime, { read: ['/runtime/bin/helper'], write: [] })
      assert.equal(result.value.digest, snapshot.digest)
      assert.equal(result.value.backend, 'landlock')
      assert.deepEqual(result.value.key, key(name))
      const runtime = decide(snapshot, { context: input.context, key: key(name), effects: [read('/runtime/bin/helper')] })
      assert.equal(runtime.verdict, 'deny')
    }
    assert.equal(launchRequirements(snapshot, { context: input.context, key: key('read') }).ok, false)
  }
})

test('foreign subjects, revisions, tools and unrecognized operations cannot borrow a decision', () => {
  const snapshot = compiled(input())
  const op = { ...binding, effects: [read('src')] }
  assert.equal(decide(snapshot, op).verdict, 'allow')
  const { subject } = context
  for (const change of [
    ...['host', 'session', 'product', 'teamRoot', 'role', 'member', 'generation'].map(field => ({
      context: { ...context, subject: { ...subject, [field]: field === 'generation' ? 3 : 'other' } },
    })),
    ...['source', 'owner', 'name'].map(field => ({ key: { ...op.key, [field]: 'other' } })),
    { context: { ...context, workspace: '/ws2' } }, { context: { ...context, revision: 5 } },
  ]) {
    assert.equal(decide(snapshot, { ...op, ...change } as Operation).verdict, 'deny')
    assert.equal(launchRequirements(snapshot, { ...binding, ...change }).ok, false)
  }
  for (const effects of [[], [read('a/../b')], [{ effect: 'read' }], [{ effect: 'execute', target: 'src' }],
    [{ effect: 'unknown' }], [{ effect: 'web' }], [read('src'), read('src')]]) {
    assert.equal(decide(snapshot, { ...op, effects } as Operation).verdict, 'deny')
  }
  assert.equal(decide(structuredClone(snapshot), op).verdict, 'deny')
})

test('every effect must pass and the strictest applicable rule wins', () => {
  const template: Rules = {
    read: { allow: ['src'], ask: ['src/review'], deny: ['src/review/secret'], default: 'ask' },
    write: { allow: ['dest'] }, execute: 'allow',
  }
  const snapshot = compiled(input(template, { hard: [
    { source: 'deployment', rules: wide },
    { source: 'member', rules: { ...wide, read: { allow: ['.'], deny: ['src/private'], ask: ['src/other'] } } },
  ] }))
  assert.equal(check(snapshot, read('src/ok'), write('dest')).verdict, 'allow')
  assert.equal(check(snapshot, read('src/review/x'), write('dest')).verdict, 'ask')
  assert.equal(check(snapshot, read('src/review/secret')).verdict, 'deny')
  assert.equal(check(snapshot, read('src/other')).verdict, 'ask')
  assert.equal(check(snapshot, read('src2')).verdict, 'ask')
  assert.equal(check(snapshot, read('src2'), write('src')).verdict, 'deny')
  const blocked = check(snapshot, read('src/private'))
  assert.equal(blocked.verdict, 'deny')
  assert(blocked.matches.some(hit => hit.source === 'member' && hit.verdict === 'deny'))
  assert.match(blocked.reason, /member/)
  assert.equal(check(snapshot, read('/outside')).verdict, 'deny')
})

test('approval regions and one-shot inputs never enter a normal launch', () => {
  const rules = {
    read: { allow: ['src'], ask: ['src/review'], deny: ['src/review/secret'] },
    write: { ask: ['dest'] }, execute: 'allow',
  } as const
  const snapshot = compiled(input(rules))
  const plan = launchRequirements(snapshot, binding)
  assert(plan.ok)
  assert.deepEqual(plan.value.read, [{ root: '/ws/src', except: ['/ws/src/review'] }])
  assert.deepEqual(plan.value.write, [])
  assert.equal(check(snapshot, read('src/review')).verdict, 'ask')
  assert.equal(check(snapshot, write('dest')).verdict, 'ask')
  const extra = { ...binding, approval: { id: 'one-shot', read: ['src/review'] } }
  assert.equal(launchRequirements(snapshot, extra).ok, false)
  for (const execute of ['deny', 'ask'] as const) {
    const held = compiled(input({ ...rules, execute }))
    assert.equal(check(held, { effect: 'execute' }).verdict, execute)
    assert(!launchRequirements(held, binding).ok)
  }
})

test('rule order and adding hard limits cannot widen access', () => {
  const template = { read: { allow: ['logs', 'src'], ask: ['src/log'] }, execute: 'allow' } as const
  const normal = compiled(input(template))
  for (let i = 0; i < 32; i++) {
    const name = 'src/s' + i
    const hard = [
      { source: 'member', rules: { ...wide, read: { allow: ['src'], deny: [name] } } },
      { source: 'deployment', rules: wide },
    ]
    const narrowed = compiled(input(template, { hard }))
    assert.equal(compiled(input(template, { hard: hard.toReversed() })).digest, narrowed.digest)
    const plan = launchRequirements(narrowed, binding)
    assert(plan.ok)
    for (const target of [name, name + '/child', name + '0', name + '-sibling', 'logs', 'src/log', 'src2', 'src']) {
      const verdict = check(narrowed, read(target)).verdict
      const allowed = [name + '0', name + '-sibling', 'src'].includes(target)
      assert.equal(verdict, allowed ? 'allow' : target === 'src/log' ? 'ask' : 'deny', target)
      if (allowed) assert.equal(check(normal, read(target)).verdict, 'allow')
      const absolute = context.workspace + '/' + target
      const granted = plan.value.read.some(region =>
        coversPath(region.root, absolute) && !region.except.some(path => coversPath(path, absolute)))
      assert.equal(granted, allowed)
    }
  }
})

test('legacy path entry points forward to shared segment rules', () => {
  assert.equal(member.matchLocator, blueprint.matchLocator)
  assert(!blueprint.coversLocator('/work/src', '/work/src2'))
  const outer = blueprint.toPathRuleSet({ allow: ['src'], deny: ['src/private'], ask: ['src/review'] })
  const inner = blueprint.toPathRuleSet({ allow: ['src'] })
  assert(!member.laneWithinLane(inner, outer))
  assert.equal(member.matchLocator(outer, 'src/review/x'), 'ask')
  assert(!member.checkWriteRequiresRead(outer, inner, 'src/review/x').ok)
  const pending = blueprint.intersectPathRuleSets(outer, blueprint.toPathRuleSet({ allow: ['src/review/x'] }))
  assert.equal(blueprint.matchLocator(pending, 'src/review/x'), 'ask')

  assert.throws(() => blueprint.toLocatorKey('src/../secret'), TypeError)
  assert.throws(() => blueprint.toLocatorKey('src\\..\\secret'), TypeError)
  assert.throws(() => blueprint.toLocatorKey('C:..\\secret'), TypeError)
  assert.throws(() => blueprint.toLocatorKey('src/\u0000secret'), TypeError)
  assert.throws(() => blueprint.toLocatorKey(''), TypeError)
  assert.throws(() => blueprint.toLocatorKey('   '), TypeError)
  assert.throws(() => blueprint.toLocatorKey('src/ secret'), TypeError)
  assert.throws(() => blueprint.coversLocator('src', 'src/../secret'), TypeError)
  assert.throws(() => blueprint.coversLocator('src', 'src\\..\\secret'), TypeError)
  assert.throws(() => member.coversLocator('src/..', 'secret'), TypeError)
  const everywhere = blueprint.toPathRuleSet({ mode: 'all' })
  assert.equal(blueprint.matchLocator(everywhere, 'src/a'), 'allow')
  assert.equal(blueprint.matchLocator(blueprint.toPathRuleSet(undefined), 'src'), 'deny')
  assert.throws(() => member.matchLocator(everywhere, 'src/../out'), TypeError)
  assert.throws(() => member.laneCoversAllow(everywhere, '..'), TypeError)
  assert.throws(() => member.checkWriteRequiresRead(everywhere, everywhere, '../out'), TypeError)
  assert.throws(() => blueprint.intersectAllowLocators([], ['src/../out']), TypeError)
  assert.throws(() => blueprint.keyCovers({ absolute: false, segments: ['src'] },
    { absolute: false, segments: ['src', '..', 'out'] }), TypeError)
  for (const field of ['allow', 'deny', 'ask']) {
    for (const malformed of ['src', null, ['..'], [0], ['']]) {
      assert.throws(() => blueprint.toPathRuleSet({ mode: 'all', [field]: malformed }), TypeError)
    }
  }
})
