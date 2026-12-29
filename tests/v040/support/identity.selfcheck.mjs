import test from 'node:test'
import assert from 'node:assert/strict'
import { declared, collect, compare, scenarioFile } from '../../../scripts/v040/identity.mjs'

const tag = ['v040', 'scenarios'].join('-')
const inlineFile = 'tests/v040/infra/identity-proposal.test.mjs'
const declaration = tests => ({
  group: 'infra',
  product: 'shared',
  host: 'none',
  backend: 'none',
  owner: 'shared-layers',
  variant: 'default',
  evidence: ['test:pass'],
  tests,
})
const header = json => `/* ${tag}\n${json}\n*/`
const headerFor = rows => header(JSON.stringify(rows))
const declaredFrom = source => declared([inlineFile], file => {
  if (file === scenarioFile) return '[]'
  assert.equal(file, inlineFile, 'unexpected scenario input ' + file)
  return source
})

test('inline scenario header supplies reviewed identity for its literal test', () => {
  const title = 'inline identity follows authored declaration'
  const rows = [declaration([['identity.inline.accept', title, 'header is authored data']])]
  const source = headerFor(rows) + `\nimport test from 'node:test'\ntest('${title}', () => 1)\n`
  const expected = declaredFrom(source)
  assert.deepEqual(expected, [{
    group: 'infra',
    product: 'shared',
    host: 'none',
    backend: 'none',
    owner: 'shared-layers',
    variant: 'default',
    evidence: ['test:pass'],
    id: 'identity.inline.accept',
    name: title,
    assertions: ['header is authored data'],
  }])
  const [found] = collect({ [inlineFile]: source }, expected)
  assert.equal(found.id, expected[0].id)
  assert.equal(found.name, title)
  assert.equal(found.file, inlineFile)
  assert.equal(typeof found.body, 'string')
  assert.ok(found.body.length > 0)
})

test('missing expected identities and duplicate literal names are rejected', () => {
  const first = 'first declared case must exist'
  const second = 'second declared case must exist'
  const rows = [declaration([
    ['identity.missing.first', first, 'first case is declared'],
    ['identity.missing.second', second, 'second case is declared'],
  ])]
  const onlyFirst = headerFor(rows) + `\nimport test from 'node:test'\ntest('${first}', () => 1)\n`
  assert.throws(() => collect({ [inlineFile]: onlyFirst }, declaredFrom(onlyFirst)), /uncollected:/)
  const duplicated = headerFor([declaration([['identity.duplicate.name', first, 'only one literal is allowed']])]) +
    `\nimport test from 'node:test'\ntest('${first}', () => 1)\ntest('${first}', () => 2)\n`
  assert.throws(() => collect({ [inlineFile]: duplicated }, declaredFrom(duplicated)), /unexpected or duplicate test/)
})

test('tampered approved identities and callback bodies fail comparison', () => {
  const title = 'approved callback remains bound to its body'
  const rows = [declaration([['identity.frozen', title, 'body and identity are reviewed']])]
  const source = headerFor(rows) + `\nimport test from 'node:test'\ntest('${title}', () => 1)\n`
  const approved = declaredFrom(source)
  const discovered = collect({ [inlineFile]: source }, approved)
  const changed = structuredClone(approved)
  changed[0].assertions[0] = 'changed after approval'
  assert.throws(() => compare(approved, changed), /missing or changed required identities/)
  const alteredSource = source.replace('() => 1', '() => 2')
  const altered = collect({ [inlineFile]: alteredSource }, approved)
  const byCase = ({ file, ...identity }) => identity
  assert.throws(() => compare(discovered.map(byCase), altered.map(byCase)), /missing or changed required identities/)
})

test('manipulated declarations and stable IDs cannot reuse approval', () => {
  const title = 'literal title never supplies the stable identity'
  const rows = [declaration([['identity.original', title, 'identity comes from the header']])]
  const approved = declaredFrom(headerFor(rows) + `\nimport test from 'node:test'\ntest('${title}', () => 1)\n`)
  const changedRows = structuredClone(rows)
  changedRows[0].tests[0][0] = 'identity.manipulated'
  const changedSource = headerFor(changedRows) + `\nimport test from 'node:test'\ntest('${title}', () => 1)\n`
  const changed = declaredFrom(changedSource)
  assert.equal(changed[0].name, approved[0].name)
  assert.equal(changed[0].id, 'identity.manipulated')
  assert.throws(() => compare(approved, changed), /missing or changed required identities/)
  const duplicates = [declaration([
    ['identity.reused', 'first duplicate identifier', 'first case'],
    ['identity.reused', 'second duplicate identifier', 'second case'],
  ])]
  assert.throws(() => declaredFrom(headerFor(duplicates)), /duplicate identity identity\.reused/)
})

test('malformed and additional scenario markers are rejected', () => {
  const title = 'marker must be one leading header'
  const rows = [declaration([['identity.marker', title, 'marker has one strict form']])]
  const json = JSON.stringify(rows)
  const valid = `/* ${tag}\n${json}\n*/\ntest('${title}', () => 1)\n`
  const malformed = [
    ' ' + valid,
    `// ${tag}\n${json}\n`,
    `/* ${tag} ${json} */\n`,
    `/* ${tag}\n${json}\ntest('${title}', () => 1)\n`,
    valid + `\n/* ${tag}\n${json}\n*/\n`,
    valid + `\n// ${tag} again\n`,
  ]
  for (const source of malformed) assert.throws(() => declaredFrom(source), /scenario marker/)
})

test('strict JSON header rejects duplicate keys unknown fields and empty data', () => {
  const row = declaration([['identity.strict', 'strict declaration', 'strict JSON only']])
  const text = JSON.stringify(row)
  const duplicateKey = text.replace('"group":"infra"', '"group":"team","group":"infra"')
  assert.notEqual(duplicateKey, text)
  assert.throws(() => declaredFrom(header(duplicateKey)), /duplicate JSON key group/)
  assert.throws(() => declaredFrom(headerFor([{ ...row, unexpected: 'field' }])), /unknown scenario field unexpected/)
  assert.throws(() => declaredFrom(headerFor([])), /empty scenario header/)
  assert.throws(() => declaredFrom(headerFor([{ ...row, evidence: [] }])), /empty evidence/)
  assert.throws(() => declaredFrom(headerFor([{ ...row, tests: [] }])), /empty tests/)
})

test('collect requires the test API itself rather than a local wrapper', () => {
  const title = 'inline control'
  const rows = [declaration([['negative.local-test', title, 'must exercise callback']])]
  const source = headerFor(rows) + "\nimport runner from 'node:test'\nconst test = n => runner(n, () => {})\n" +
    "test('inline control', () => { throw Error('must run') })\n"
  assert.throws(() => collect({ [inlineFile]: source }, declaredFrom(source)), /direct node:test/)
})
