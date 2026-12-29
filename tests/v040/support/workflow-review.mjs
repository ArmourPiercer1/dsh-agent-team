import { verifyMainlineReview } from './mainline-review.mjs'
// Workflow revisions require a byte-for-byte preapproval on the target.
// Product code, test inventories, runners and test sources must all be unchanged.
import assert from 'node:assert/strict'
import { requiredFile, inventory, collect, declared } from '../../../scripts/v040/identity.mjs'
import { git, source, tracked, verifyInventory } from '../../../scripts/v040/trees.mjs'
import { verifyWorkflow } from '../../../scripts/v040/targets.mjs'

const files = ['v040-check.yml', 'v040-release.yml'].map(name => '.github/workflows/' + name)
const receipt = 'dev/engineering/v040/deliveries/shared-verify-line.json'
const grant = 'dev/engineering/v040/targets/registration-handoff.json'
const blob = (ref, file) => {
  const row = git('ls-tree', ref, '--', file)
  assert.match(row, /^100644 blob [a-f0-9]{40}\t/)
  return row.split(' ')[2].split('\t')[0]
}

export function reviewedInventory(refs) {
  if (!refs.files.some(f => files.includes(f))) {
    if (!refs.initial) verifyMainlineReview(refs.base, refs.head, process.cwd(), refs.dirty)
    return verifyInventory(refs)
  }
  const { base, head, dirty } = refs
  assert.deepEqual(dirty, [], 'workflow verification requires a clean checkout')
  const delta = refs.files.toSorted()
  assert.deepEqual(delta, (delta.includes(receipt) ? [...files, receipt] : files).toSorted(),
    'workflow change must be delivered alone')
  const permit = JSON.parse(source(base, grant))
  assert.equal(permit.workflow.reviewer, 'opencode-go/deepseek-v4.1-flash')
  assert.match(permit.workflow.review, /^Verdict: APPROVE$/m)
  assert.match(permit.workflow.commit, /^[a-f0-9]{40}$/)
  assert(permit.workflow.review.includes(permit.workflow.commit))
  for (const file of files) {
    const pair = permit.workflow.files[file]
    assert.deepEqual([blob(base, file), blob(head, file)], pair, 'workflow differs from approved revision')
    verifyWorkflow(file, source(base, file))
    verifyWorkflow(file, source(head, file))
  }
  // No callback or identity movement, even an additive one, is legal here.
  for (const path of ['tests/v040', 'scripts/v040', requiredFile]) {
    assert.equal(git('ls-tree', base, '--', path), git('ls-tree', head, '--', path))
  }
  const expected = inventory(JSON.parse(source(base, requiredFile)))
  const available = tracked(base, 'tests/v040')
  const cases = declared(available, path => source(base, path))
  assert.deepEqual(cases, expected)
  const tests = available.filter(path => /\.(test|spec)\.[cm]?[tj]sx?$/.test(path))
  return collect(Object.fromEntries(tests.map(path => [path, source(base, path)])), cases)
}
