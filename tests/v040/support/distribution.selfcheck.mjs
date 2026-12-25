import test from 'node:test'
import assert from 'node:assert/strict'
import { checkMaintenance } from '../../../scripts/v040/maintenance.mjs'
import { isProductSource } from '../../../scripts/v040/architecture.mjs'
import { deliveryForRelease, checkReleaseResult, changedDistribution } from '../../../scripts/v040/distribution.mjs'

function fixture() {
  const receipt = (id, mark) => ({
    node: id, commit: mark.repeat(40), authors: ['session-author'],
    judgment: {
      role: 'independent', reviewer: 'separate-judge', verdict: 'pass', commit: mark.repeat(40),
      digests: { guard: '3'.repeat(64), team: '4'.repeat(64) }, evidence: 'run-id', rerun: 'rerun command',
    },
  })
  const receipts = {
    'R5.4': receipt('R5.4', '1'),
    'R7.2首': { ...receipt('R7.2首', 'a'), version: '0.4.0-alpha.3' },
    'R7.3': { ...receipt('R7.3', 'b'), version: '0.4.0-alpha.4' },
    'R7.4': { ...receipt('R7.4', 'c'), version: '0.4.0-alpha.5' },
    'R7.5': { ...receipt('R7.5', 'd'), version: '0.4.0-alpha.6' },
    'R7.6': { ...receipt('R7.6', 'e'), version: '0.4.0-alpha.7' },
    'R7.7': { ...receipt('R7.7', 'f'), version: '0.4.0-alpha.8' },
    'R7.8': { ...receipt('R7.8', '7'), version: '0.4.0-alpha.9' },
    'R7.9': { ...receipt('R7.9', '8'), version: '0.4.0-alpha.10' },
    'R7.10': { ...receipt('R7.10', '9'), version: '0.4.0-alpha.11' },
    'R7.11': { ...receipt('R7.11', '0'), version: '0.4.0-alpha.12' },
    'R7.2': { ...receipt('R7.2', '2'), version: '0.4.0' },
  }
  return { active: [], receipts, nodes: new Map(Object.keys(receipts).map(id => [id, {}])) }
}

test('cutover requires all independent deliveries, tied to their actual implementations', () => {
  const ledger = fixture()
  assert.equal(deliveryForRelease(ledger, '0.4.0'), ledger.receipts['R7.2'])
  for (const damage of [
    x => x.active.push('busy'),
    x => x.nodes.set('undelivered', {}),
    x => delete x.receipts['R7.2'],
    x => delete x.receipts['R7.3'],
    x => delete x.receipts['R7.4'],
    x => delete x.receipts['R7.5'],
    x => delete x.receipts['R7.6'],
    x => delete x.receipts['R7.7'],
    x => delete x.receipts['R7.8'],
    x => delete x.receipts['R7.9'],
    x => delete x.receipts['R7.10'],
    x => delete x.receipts['R7.11'],
    x => delete x.receipts['R7.11'],
    x => delete x.receipts['R7.2首'],
    x => { x.receipts['R7.2'].version = '0.4.0-alpha.3' },
    x => { x.receipts['R7.2'].judgment = x.receipts['R7.2首'].judgment },
    x => { x.receipts['R7.2'].judgment = x.receipts['R7.5'].judgment },
    x => { x.receipts['R7.2'].judgment = x.receipts['R7.6'].judgment },
    x => { x.receipts['R7.2'].judgment = x.receipts['R7.7'].judgment },
    x => { x.receipts['R7.2'].judgment = x.receipts['R7.8'].judgment },
    x => { x.receipts['R7.2'].judgment = x.receipts['R7.9'].judgment },
    x => { x.receipts['R7.2'].judgment = x.receipts['R7.10'].judgment },
    x => { x.receipts['R7.2'].judgment = x.receipts['R7.11'].judgment },
    x => { x.receipts['R7.2'].judgment = x.receipts['R5.4'].judgment },
    x => { x.receipts['R5.4'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.2'].judgment.rerun = ' ' },
    x => { x.receipts['R7.2'] = x.receipts['R5.4'] },
  ]) {
    const copy = fixture()
    damage(copy)
    assert.throws(() => deliveryForRelease(copy, '0.4.0'))
  }
})

test('the current commit needs fresh evidence for exactly the two approved packages', () => {
  const receipt = deliveryForRelease(fixture(), '0.4.0')
  const commit = 'f'.repeat(40)
  const proof = { commit, digests: receipt.judgment.digests, authors: receipt.authors, verdict: 'pass' }
  checkReleaseResult(receipt, commit, proof)
  for (const change of [
    { commit: receipt.commit }, { verdict: 'fail' }, { authors: ['other'] }, { digests: {} },
    { digests: { guard: proof.digests.team, team: proof.digests.guard } },
  ]) assert.throws(() => checkReleaseResult(receipt, commit, { ...proof, ...change }))
})

test('normal work on master leaves completed assignments closed and immutable', () => {
  checkMaintenance({ files: ['packages/client/src/ui/Board.tsx', 'tests/v040/browser/new.spec.ts'] })
  for (const path of ['deliveries/R7.2.json', 'integration/R6.2.json', 'targets/mainline-review.json',
    'plan-review.md', 'activation.json']) {
    assert.throws(() => checkMaintenance({ files: ['dev/engineering/v040/' + path] }), /immutable/)
  }
})

test('only the exact Guard release bundles are outside the source graph', () => {
  for (const name of ['client.js', 'index.mjs']) assert.equal(isProductSource('packages/session-guard/dist/' + name), false)
  for (const name of ['dist/extra.js', 'src/index.mjs', 'dist/client.ts', 'dist/sub/client.js', 'dist/index.cjs']) {
    assert.equal(isProductSource('packages/session-guard/' + name), true)
  }
  assert.equal(isProductSource('packages/client/dist/client.js'), true)
  assert.equal(isProductSource('packages/client/composition-shim/index.js'), false)
  assert.equal(isProductSource('packages/client/composition-shim/extra.js'), true)
})

test('Git runtime changes require a clean reproducible release independently of the receipt', () => {
  const check = (file, dirty = [], version = '0.4.0') => changedDistribution({ files: [file], dirty }, version)
  for (const file of ['packages/client/composition-shim/index.js', 'dist', 'dist/index.mjs', 'packages/session-guard/dist/client.js', 'dist/unexpected',
    'packages/session-guard/dist/index.mjs', 'packages/session-guard/package.json', 'package.json']) {
    assert.equal(check(file), true)
    assert.throws(() => check(file, [file]), /commit release/)
  }
  assert.equal(check('packages/client/src/other.ts'), false)
  assert.equal(check('package.json', [], '0.4.0-alpha.0'), false)
  assert.throws(() => check('dist/client.js', [], '0.4.0-alpha.0'), /development checkout/)
})

test('trial is bound to its own judgment and the current and preceding trials are publishable', () => {
  const version = '0.4.0-alpha.12'
  const ledger = fixture()
  assert.throws(() => deliveryForRelease(ledger, version))
  delete ledger.receipts['R7.2']
  const prior = fixture()
  delete prior.receipts['R7.2']
  delete prior.receipts['R7.11']
  assert.equal(deliveryForRelease(prior, '0.4.0-alpha.11'), prior.receipts['R7.10'])
  assert.throws(() => deliveryForRelease(prior, '0.4.0-alpha.12'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.3'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.4'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.5'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.6'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.7'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.8'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.9'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.10'))
  assert.equal(deliveryForRelease(ledger, version), ledger.receipts['R7.11'])
  assert.throws(() => deliveryForRelease(ledger, '0.4.0'))
  assert.throws(() => deliveryForRelease(ledger, '0.4.0-alpha.0'))
  for (const damage of [
    x => x.active.push('busy'),
    x => x.nodes.set('not-yet-done', {}),
    x => delete x.receipts['R5.4'],
    x => delete x.receipts['R7.2首'],
    x => delete x.receipts['R7.3'],
    x => delete x.receipts['R7.4'],
    x => delete x.receipts['R7.5'],
    x => delete x.receipts['R7.6'],
    x => delete x.receipts['R7.7'],
    x => delete x.receipts['R7.8'],
    x => delete x.receipts['R7.9'],
    x => delete x.receipts['R7.10'],
    x => delete x.receipts['R7.11'],
    x => delete x.receipts['R7.11'],
    x => { x.receipts['R7.8'].version = '0.4.0-alpha.8' },
    x => { x.receipts['R7.8'].judgment = x.receipts['R7.7'].judgment },
    x => { x.receipts['R7.8'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.8'].judgment.rerun = ' ' },
    x => { x.receipts['R7.9'].version = '0.4.0-alpha.9' },
    x => { x.receipts['R7.9'].judgment = x.receipts['R7.8'].judgment },
    x => { x.receipts['R7.9'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.9'].judgment.rerun = ' ' },
    x => { x.receipts['R7.10'].version = '0.4.0-alpha.10' },
    x => { x.receipts['R7.10'].judgment = x.receipts['R7.9'].judgment },
    x => { x.receipts['R7.10'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.10'].judgment.rerun = ' ' },
    x => { x.receipts['R7.11'].version = '0.4.0-alpha.11' },
    x => { x.receipts['R7.11'].judgment = x.receipts['R7.10'].judgment },
    x => { x.receipts['R7.11'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.11'].judgment.rerun = ' ' },
    x => { x.receipts['R7.5'].version = '0.4.0-alpha.5' },
    x => { x.receipts['R7.5'].judgment = x.receipts['R7.4'].judgment },
    x => { x.receipts['R7.5'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.5'].judgment.rerun = ' ' },
    x => { x.receipts['R7.6'].version = '0.4.0-alpha.6' },
    x => { x.receipts['R7.6'].judgment = x.receipts['R7.5'].judgment },
    x => { x.receipts['R7.6'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.6'].judgment.rerun = ' ' },
    x => { x.receipts['R7.7'].version = '0.4.0-alpha.7' },
    x => { x.receipts['R7.7'].judgment = x.receipts['R7.6'].judgment },
    x => { x.receipts['R7.7'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.7'].judgment.rerun = ' ' },
    x => { x.receipts['R7.4'].version = '0.4.0-alpha.4' },
    x => { x.receipts['R7.4'].judgment = x.receipts['R7.3'].judgment },
    x => { x.receipts['R7.4'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.4'].judgment.rerun = ' ' },
    x => { x.receipts['R7.3'].version = '0.4.0-alpha.3' },
    x => { x.receipts['R7.3'].judgment = x.receipts['R7.2首'].judgment },
    x => { x.receipts['R7.3'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.2首'].version = '0.4.0' },
    x => { x.receipts['R7.2首'].judgment = x.receipts['R5.4'].judgment },
    x => { x.receipts['R7.2首'].judgment.reviewer = 'session-author' },
    x => { x.receipts['R7.2首'].judgment.rerun = ' ' },
  ]) {
    const copy = fixture()
    delete copy.receipts['R7.2']
    damage(copy)
    assert.throws(() => deliveryForRelease(copy, version))
  }
})
