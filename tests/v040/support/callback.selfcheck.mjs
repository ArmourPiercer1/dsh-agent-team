import test from 'node:test'
import assert from 'node:assert/strict'
import { digest } from '../../../scripts/v040/scope.mjs'
import { compareCallbacks } from '../../../scripts/v040/trees.mjs'
import { collect, declared } from '../../../scripts/v040/identity.mjs'

const file = 'tests/v040/browser/example.spec.ts'
const original = '/* v040-scenarios\n' + JSON.stringify([{
  group: 'browser', variant: 'example', owner: 'R5.3', product: 'team',
  host: 'rc31', backend: 'none', evidence: ['test:pass'], tests: [['example', 'example', 'the page is restored']],
}]) + '\n*/\n' + "import test from 'node:test'\ntest('example', async () => { await visit() })\n"
const replacement = original.replace('await visit()', 'await visit(); await restored()')
const readCase = text => collect({ [file]: text }, declared([file], path => path === file ? text : '[]'))[0]
const old = readCase(original)
const update = readCase(replacement)
const proposal = '7'.repeat(40)
const permit = {
  proposal, reviewer: 'opencode-go/deepseek-v4.1-flash', review: 'Reviewed ' + proposal + '\nVerdict: APPROVE',
  id: old.id, file, before: [digest(original), old.body], after: [digest(replacement), update.body],
}
function check({ before = [old], after = [update], base = permit, candidate = base, from = original, to = replacement } = {}) {
  compareCallbacks(before, after, (side, path) => {
    if (path === file || path === 'moved.ts') return side === 'base' ? from : to
    assert.equal(path, 'dev/engineering/v040/targets/callback-handoff.json')
    return JSON.stringify(side === 'base' ? base : candidate)
  })
}

test('only the exact independently reviewed callback and source pair may change', () => {
  check()
  check({ after: [{ ...old, file: 'moved.ts' }], to: original, base: null })
  assert.throws(() => check({ from: original + '\n' }), /source test/)
  assert.throws(() => check({ to: replacement + '\n' }), /proposed test/)
  assert.throws(() => check({ after: [{ ...update, body: 'third' }] }), /proposed test/)
  assert.throws(() => check({ base: null, candidate: permit }), /candidate changed/)
  assert.throws(() => check({ base: { ...permit, proposal: '6'.repeat(40) } }))
  assert.throws(() => check({ base: { ...permit, review: permit.review.replace('APPROVE', 'REVISE') } }))
})

test('approval cannot cover a second callback, change scope or drop any assertion', () => {
  for (const change of [{ group: 'ordinary' }, { assertions: ['unrelated'] }, { evidence: ['other'] }]) {
    assert.throws(() => check({ after: [{ ...update, ...change }] }), /required identities/)
  }
  const second = { ...old, id: 'second', name: 'another test' }
  assert.throws(() => check({ before: [old, second], after: [update] }), /required identities/)
  assert.throws(() => check({
    before: [old, second], after: [update, { ...second, body: 'another body' }],
  }), /different callback/)
})

test('changing timeout or helpers cannot bypass review with an unchanged callback', () => {
  for (const to of [
    original.replace('async ()', '{ timeout: 999999 }, async ()'),
    original + 'async function visit() {}\n',
    original.replace("import test", "import assert from 'node:assert/strict'\nimport test"),
  ]) {
    const next = readCase(to)
    assert.equal(old.body, next.body)
    assert.throws(() => check({ after: [next], to }), /unreviewed test source/)
    assert.throws(() => check({ after: [{ ...next, file: 'moved.ts' }], to }), /unreviewed test source/)
    assert.throws(() => check({ before: [update], after: [update], from: replacement,
      to: replacement + 'async function visit() {}\n' }), /unreviewed test source/)
  }
})
