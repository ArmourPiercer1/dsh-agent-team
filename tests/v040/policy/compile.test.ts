import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalPath, compilePaths, compilePolicy, coversPath, decide } from '@dsh-agent-team/policy'
import type { PathRule, PolicyInput } from '@dsh-agent-team/policy'
import { check, compiled, context, input, read, wide, write } from './fixture.ts'
import { key } from './examples.ts'

function refused(value: unknown, reason?: RegExp) {
  const result = compilePolicy(value as PolicyInput)
  assert.equal(result.ok, false)
  assert(result.reason)
  if (reason) assert.match(result.reason, reason)
}

test('compilation binds a detached immutable snapshot to its context and execution inputs', () => {
  const root = ['src', 'other']
  const draft = input({ read: { allow: root } })
  const snap = compiled(draft)
  const frozen = (obj: unknown) => {
    if (!obj || typeof obj !== 'object') return
    assert(Object.isFrozen(obj))
    for (const value of Object.values(obj)) frozen(value)
  }
  frozen(snap)
  root.reverse()
  assert.equal(compiled(draft).digest, snap.digest)
  root.push('forbidden')
  assert.equal(check(snap, read('forbidden')).verdict, 'deny')
  assert.notEqual(compiled(draft).digest, snap.digest)
  const base = compiled(input())
  const capability = input().capabilities[0]!
  for (const changed of [
    { backend: 'bwrap' as const },
    { context: { ...context, workspace: '/other' } },
    { context: { ...context, revision: 5 } },
    { context: { ...context, subject: { ...context.subject, generation: 3 } } },
    { capabilities: [{ ...capability, service: 'new-service' }] },
    { capabilities: [{ ...capability, runtime: { read: ['/bin/program'], write: [] } }] },
  ]) assert.notEqual(compiled({ ...input(), ...changed }).digest, base.digest)
})

test('unregistered executors, duplicate bindings and incomplete identity fail closed', () => {
  const base = input()
  const cap = base.capabilities[0]!
  const tool = base.tools[0]!
  for (const change of [
    { capabilities: [] }, { capabilities: [cap, cap] }, { tools: [tool, tool] },
    { tools: [{ ...tool, hard: [] }] }, { tools: [{ ...tool, hard: [...tool.hard, ...tool.hard] }] },
    { capabilities: [{ ...cap, executor: 'unknown' }] }, { capabilities: [{ ...cap, service: '' }] },
    { capabilities: [{ ...cap, effects: ['read', 'read'] }] },
    { capabilities: [{ ...cap, key: { ...cap.key, source: 'untrusted' } }] },
    { capabilities: [{ ...cap, effects: ['execute', 'web'] }] },
    { backend: 'auto' }, { context: { ...context, revision: 1.5 } }, { context: { ...context, workspace: 'relative' } },
    { tools: [{ ...tool, template: { raed: { allow: ['.'] } } }] },
    { tools: [{ ...tool, template: { read: { default: 'allow' } } }] },
  ]) refused({ ...base, ...change })
  for (const field of ['host', 'session', 'generation', 'product', 'teamRoot', 'member', 'role']) {
    const subject = { ...context.subject } as Record<string, unknown>
    delete subject[field]
    refused({ ...base, context: { ...context, subject } })
  }
})

test('resources reject ambiguous paths, inherited rules and invalid text', () => {
  assert.equal(canonicalPath('.', '/ws'), '/ws')
  assert.equal(canonicalPath('src/你好', '/'), '/src/你好')
  assert.equal(canonicalPath('/external', '/ws'), '/external')
  assert(coversPath('/ws/src', '/ws/src/readme'))
  assert(!coversPath('/ws/src', '/ws/src2/readme'))
  assert.throws(() => coversPath('/ws/src', '/ws/src/../private'))
  assert.equal(canonicalPath('my data/result', '/ws'), '/ws/my data/result')
  for (const path of ['', '..', '../', '../x', 'a/../x', '/a/..', 'a/', '/a/', 'x/./y', 'x//y',
    'x\\y', 'file:///x', 'a\u0000b', 'a\ud800b', 'a\udcffb', 'x\n', '@WORKSPACE@/x']) {
    assert.throws(() => canonicalPath(path, '/ws'))
    refused(input({ read: { allow: [path] } }))
  }
  let accesses = 0
  for (const malformed of [
    Object.create({ allow: ['.'] }), { get allow() { accesses++; return ['.'] } },
    { allow: ['src', '/ws/src'] }, { deny: new Array(1) }, { extra: true }, new Date(0),
  ]) {
    assert.throws(() => compilePaths(malformed as PathRule, '/ws'))
    refused(input({ read: malformed as PathRule }))
  }
  assert.equal(accesses, 0)
})

test('ordinary sessions accept static rules only and isolate their tools', () => {
  const guard = {
    ...context, subject: { product: 'guard', session: 's', generation: 1, host: 'h' },
  } as const
  const compile = (template: PolicyInput['tools'][number]['template']) => ({ ...input(template), context: guard })
  const tool = compiled(compile({ read: { allow: ['src'] } }))
  const inspect = (name: string, effect: ReturnType<typeof read | typeof write>) =>
    decide(tool, { key: key(name), context: guard, effects: [effect] }).verdict
  assert.equal(inspect('bash', read('src/file')), 'allow')
  assert.equal(inspect('bash', write('src/file')), 'deny')
  assert.equal(inspect('grep', read('src/file')), 'deny')
  for (const rule of [{ read: { default: 'ask' } }, { read: { ask: ['.'] } }, { execute: 'ask' }] as const) {
    refused(compile(rule), /ask/)
  }
  for (const web of ['off', { allow: ['example.invalid'] }, { hosts: ['*'] }]) {
    refused({ ...input(), tools: [{ ...input().tools[0], template: { web } }] })
  }
})

test('overrides cannot exceed any hard boundary even below an allowed ancestor', () => {
  const hard = [{ source: 'member', rules: {
    read: { allow: ['src'], deny: ['src/a/b/private'], ask: ['src/approve'] },
    execute: 'ask' as const,
  } }]
  for (const [instance, reason] of [
    [{ read: { allow: ['src'], deny: ['src/approve'] } }, /private/],
    [{ read: { allow: ['src'], deny: ['src/a'] } }, /approve/],
    [{ read: { ask: ['src/a'] } }, /private/],
    [{ read: { default: 'ask' } }, /member/],
    [{ write: { allow: ['src'] } }, /write/],
    [{ execute: 'allow' }, /execute/],
  ] as const) refused(input(wide, { hard, instance }), reason)
  const snap = compiled(input(wide, { hard, instance: { read: { allow: ['src/public'] } } }))
  assert.equal(check(snap, read('src/public/x')).verdict, 'allow')
  assert.equal(check(snap, read('src/a/b/private')).verdict, 'deny')
})

test('persistent replacement affects one action and deletion restores the template', () => {
  const template = { read: { allow: ['original'] }, write: { allow: ['build'] } }
  const replace = compiled(input(template, { instance: { read: { allow: ['new'] } } }))
  assert.equal(check(replace, read('original')).verdict, 'deny')
  assert.equal(check(replace, read('new')).verdict, 'allow')
  assert.equal(check(replace, write('build')).verdict, 'allow')
  const remove = compiled(input(template, { instance: { read: null } }))
  const retained = check(remove, read('original'))
  assert.equal(retained.verdict, 'allow')
  assert(retained.matches.some(item => item.source === 'template'))
  assert.equal(check(remove, read('new')).verdict, 'deny')
  const forbid = compiled(input(template, { instance: { read: { deny: ['original'] } } }))
  const denial = check(forbid, read('original'))
  assert.equal(denial.verdict, 'deny')
  assert(denial.matches.some(item => item.source === 'instance' && item.verdict === 'deny'))
})
