import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { resolve, relative } from 'node:path'
import assert from 'node:assert/strict'
import { digest, pinned } from './scope.mjs'
import { changedPaths } from './delivery.mjs'
import { inventory, collect, compare, declared, requiredFile } from './identity.mjs'
import { verifyWorkflow } from './targets.mjs'

export const git = (...args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args],
  { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 << 20 })
const split = s => s.split('\0').filter(Boolean)
const data = file => {
  assert(lstatSync(file).isFile(), 'unexpected link or directory ' + file)
  return readFileSync(file, 'utf8')
}
export const tracked = (sha, ...roots) => sha
  ? split(git('ls-tree', '-r', '-z', '--name-only', sha, '--', ...roots))
  : split(git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...roots)).filter(existsSync)
export const source = (sha, file) => sha ? git('show', sha + ':' + file) : data(file)

export function revisions({ baseline, clean, initial }) {
  assert.equal(git('rev-parse', '--show-toplevel').trim(), process.cwd(), 'run at repository root')
  const head = git('rev-parse', 'HEAD').trim()
  const changed = split(git('diff', '--name-only', '--no-renames', '-z', 'HEAD'))
  const untracked = split(git('ls-files', '--others', '--exclude-standard', '-z'))
  const dirty = [...new Set([...changed, ...untracked])]
  assert(!clean || !dirty.length, 'BLOCKED: dirty checkout for verified run')
  assert(!dirty.some(file => pinned.some(p => file === p || (p.endsWith('/') && file.startsWith(p)))), 'modified plan')
  const base = baseline ?? head
  assert(/^[a-f0-9]{40}$/.test(base), 'BLOCKED: invalid target SHA')
  const files = [...new Set([...changedPaths(base, head), ...dirty])]
  const tree = git('rev-parse', 'HEAD^{tree}').trim()
  const local = dirty.sort().map(p => [p, existsSync(p) ? digest(readFileSync(p)) : null])
  return { base, head, files, dirty, digest: digest(JSON.stringify({ tree, local })), initial }
}

// Discovery and expectation are distinct even during the first independently
// reviewed installation. Once a baseline exists it can only be extended.
export function verifyInventory(refs) {
  const read = sha => {
    const expected = inventory(JSON.parse(source(sha, requiredFile)))
    const available = tracked(sha, 'tests/v040')
    const cases = declared(available, file => source(sha, file))
    assert.deepEqual(cases, expected, 'scenario and reviewed inventory disagree')
    const paths = available.filter(f => /\.(test|spec)\.[cm]?[tj]sx?$/.test(f))
    const discovered = collect(Object.fromEntries(paths.map(file => [file, source(sha, file)])), cases)
    return { expected, discovered }
  }
  const trusted = refs.initial ? null : read(refs.base)
  const subject = read()
  if (trusted) {
    compare(trusted.expected, subject.expected)
    // File names and execution order are not part of identity. Replacing an
    // already approved callback requires an independently reviewed transition.
    const byCase = ({ file, ...identity }) => identity
    compare(trusted.discovered.map(byCase), subject.discovered.map(byCase))
  }
  const workflows = ['v040-check.yml', 'v040-release.yml']
  for (const file of workflows) {
    const path = '.github/workflows/' + file
    verifyWorkflow(path, source(null, path))
    if (!refs.initial) assert.equal(source(refs.base, path), source(null, path), 'workflow change requires independent review')
  }
  return subject.discovered
}

export function display(file) {
  return relative(process.cwd(), resolve(file))
}
