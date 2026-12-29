// All checks use git objects. The review commit is separate from the implementation.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { posix } from 'node:path'
import { planDir } from './scope.mjs'
import { requiredFile } from './identity.mjs'
import { checkAssignments, checkIndependentVerdict, overlaps, schedule } from './schedule.mjs'

const ledger = 'dev/engineering/v040/integration/'
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const git = (...args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 << 20 })
const sha = value => assert(/^[a-f0-9]{40}$/.test(value), 'full commit required')
const ancestor = (older, newer) => {
  sha(older)
  sha(newer)
  git('merge-base', '--is-ancestor', older, newer)
}

export function changedPaths(from, to) {
  sha(from)
  sha(to)
  return git('diff', '--no-renames', '--name-only', '-z', from, to).split('\0').filter(Boolean)
}

function verifyUpstream(node, claim, receipts) {
  assert.deepEqual(Object.keys(claim.upstream).sort(), [...node.needs].sort(), 'missing predecessor of ' + node.node)
  for (const dependency of node.needs) {
    const parent = receipts[dependency]
    assert(parent?.evidence?.verdict === 'pass' && parent.operations?.length, 'unverified ' + dependency)
    assert.equal(claim.upstream[dependency], parent.commit, 'stale handoff ' + dependency)
    ancestor(parent.commit, claim.base)
  }
}

export function checkDispatch(nodes, active, incoming, receipts) {
  checkAssignments(nodes, [...active, ...incoming])
  const assigned = []
  for (const claim of [...active, ...incoming]) {
    const node = nodes.get(claim.node)
    assert(!receipts[claim.node], 'already delivered ' + claim.node)
    assert.deepEqual(claim.paths, node.paths, 'invalid path assignment ' + claim.node)
    verifyUpstream(node, claim, receipts)
    for (const p of claim.paths) {
      const earlier = assigned.find(([path, id]) => claim.node !== id && overlaps(p, path))
      assert(!earlier, 'path in use ' + p)
      assigned.push([p, claim.node])
    }
  }
}

export function verifyReceipt(nodes, receipt, receipts) {
  const node = nodes.get(receipt.node)
  assert(node && receipt.verifier?.trim() && receipt.verifier !== receipt.actor, 'missing independent verifier')
  assert(receipt.operations?.length && receipt.operations.every(s => typeof s === 'string' && s.trim()), 'no verified operations')
  assert(receipt.evidence?.verdict === 'pass' && receipt.evidence.commands?.length &&
    receipt.evidence.observed && receipt.evidence.environment, 'no passing evidence')
  verifyUpstream(node, receipt, receipts)
  ancestor(receipt.base, receipt.commit)
  // The dispatch decision records the commit *before* registration. It may
  // introduce several disjoint lanes but may not introduce product files.
  const start = receipt.start ?? receipt.base
  if (start !== receipt.base) {
    ancestor(receipt.base, start)
    ancestor(start, receipt.commit)
    const assignment = ledger + receipt.node + '.json'
    const delta = changedPaths(receipt.base, start)
    assert(delta.includes(assignment) && delta.every(p => p.startsWith(ledger)), 'unreviewed gap')
    assert.equal(git('show', start + ':' + assignment), readFileSync(assignment, 'utf8'), 'changed assignment')
  }
  const paths = changedPaths(start, receipt.commit)
  assert(paths.length, 'empty delivery')
  assert.deepEqual(receipt.paths, paths, 'path list does not match the implementation')
  for (const path of paths) {
    assert(node.paths.some(p => overlaps(p, path)), 'unowned ' + path + ' on ' + receipt.node)
  }
  if (node.judge === 'independent') checkIndependentVerdict(receipt.judgment, receipt.authors)
}

export function checkShared(permitted, paths) {
  assert(Array.isArray(paths) && paths.length && paths.every(path =>
    typeof path === 'string' && !path.includes('\\') && !path.split('/').includes('..') &&
    !path.startsWith('/') && posix.normalize(path) === path &&
    permitted.some(root => path === root || (root.endsWith('/') && path.startsWith(root)))),
  'unknown shared input')
  assert.equal(new Set(paths).size, paths.length, 'duplicate shared input')
}

export function checkLedger(head) {
  const { nodes } = schedule()
  const shared = read(planDir + 'shared.json')
  const successors = new Set()
  for (const file of readdirSync(ledger)) {
    if (!/^shared-[a-z0-9-]+\.json$/.test(file)) continue
    const { node, previous, paths } = read(ledger + file)
    assert.equal(file, node + '.json')
    checkShared(shared.paths, paths)
    assert(!successors.has(previous), 'reused shared handoff ' + previous)
    successors.add(previous)
    assert(previous === shared.start || /^shared-[a-z0-9-]+$/.test(previous))
    nodes.set(node, { node, needs: [previous], paths, writer: shared.writer,
      receipt: 'dev/engineering/v040/deliveries/' + file })
  }
  const receipts = {}
  for (const [id, item] of nodes) {
    if (!existsSync(item.receipt)) continue
    receipts[id] = read(item.receipt)
    assert.equal(receipts[id].node, id, 'wrong receipt file')
  }
  const active = []
  const done = new Set()
  for (const file of readdirSync(ledger)) {
    const assignment = read(ledger + file)
    const item = nodes.get(assignment.node)
    assert(item && assignment.node + '.json' === file, 'unknown assignment ' + file)
    assert.deepEqual(assignment.paths, item.paths, 'unapproved transfer')
    const receipt = receipts[assignment.node]
    if (!receipt) { active.push(assignment); continue }
    assert.equal(receipt.actor, assignment.actor)
    assert.equal(receipt.base, assignment.base)
    assert.deepEqual(receipt.upstream, assignment.upstream)
    done.add(assignment.node)
  }
  for (const receipt of Object.values(receipts)) {
    assert(done.has(receipt.node) || receipt.node === 'R0.1', 'missing assignment')
    verifyReceipt(nodes, receipt, receipts)
    ancestor(receipt.commit, head)
  }
  checkDispatch(nodes, [], active, receipts)
  for (const claim of active) ancestor(claim.base, head)
  return { active, receipts, nodes }
}

export function checkOwnership(refs, { nodes, active, receipts }, settle = false) {
  const { base, head, dirty, files } = refs
  const existsAtBase = path => git('ls-tree', '--name-only', base, '--', path).trim() !== ''
  const settled = Object.values(receipts).filter(r => !existsAtBase(nodes.get(r.node).receipt))
  const claimed = new Map()
  for (const r of settled) {
    const diff = new Set(changedPaths(r.commit, head))
    for (const file of r.paths) {
      assert(!diff.has(file) && !dirty.includes(file), 'modified after verification ' + file)
      assert(!claimed.has(file), 'multiple deliveries for ' + file)
      claimed.set(file, r.node)
    }
  }
  for (const file of files) {
    if (file === 'dev/agent-workflow/SESSION_ROUTER_LOG.md') {
      assert(readFileSync(file, 'utf8').startsWith(git('show', base + ':' + file)), 'log must be append-only')
      continue
    }
    if (file.startsWith(ledger) || file.startsWith('dev/engineering/v040/deliveries/')) {
      assert(!existsAtBase(file), 'immutable ledger ' + file)
      const id = file.split('/').at(-1).replace(/\.json$/, '')
      const expected = file.startsWith(ledger) ? ledger + id + '.json' : nodes.get(id)?.receipt
      assert(file === expected && nodes.has(id) && existsSync(file), 'unregistered ' + file)
      continue
    }
    // The aggregate is mechanical. verifyInventory also checks the original
    // declarations, test bodies and that the trusted subset has not shrunk.
    if (file === requiredFile || claimed.has(file)) continue
    const owners = active.filter(record => record.paths.some(path => overlaps(path, file)))
    assert(owners.length === 1, 'unowned or overlapping path ' + file)
    assert(!settle, 'missing delivery for ' + file)
  }
}
