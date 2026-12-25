import { verifyActivation, checkCandidate } from './scope.mjs'
import { headlessTrial, trialVersion, formalVersion } from './release-version.mjs'
import { spawnSync } from 'node:child_process'

export const priorMaster = '6280d6762b8ba4d96e1cb57d7e0bc3cf73e0589f'
const SHA = /^[0-9a-f]{40}$/
const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null'
const CONTEXT = /^(?:GIT_DIR|GIT_WORK_TREE|GIT_INDEX_FILE|GIT_COMMON_DIR|GIT_OBJECT_DIRECTORY|GIT_ALTERNATE_OBJECT_DIRECTORIES|GIT_NAMESPACE|GIT_REPLACE_REF_BASE|GIT_CONFIG_COUNT|GIT_CONFIG_PARAMETERS|GIT_CONFIG_KEY_\d+|GIT_CONFIG_VALUE_\d+)$/

const environment = { ...process.env }
for (const key of Object.keys(environment)) {
  if (CONTEXT.test(key)) delete environment[key]
}
Object.assign(environment, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: nullDevice,
  GIT_TERMINAL_PROMPT: '0',
  GIT_PAGER: 'cat',
  GIT_OPTIONAL_LOCKS: '0',
})

function invoke(cwd, args) {
  const result = spawnSync('git', ['--no-replace-objects', '-c', 'gc.auto=0', ...args], {
    cwd,
    env: environment,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 << 20,
    windowsHide: true,
  })
  if (result.error) throw new Error(`git ${args[0]} could not run: ${result.error.message}`)
  return result
}

function failure(args, result) {
  const detail = [result.stderr, result.stdout].filter(Boolean).join('\n').trim().slice(0, 1000)
  const reason = result.signal ? `signal ${result.signal}` : `exit ${result.status}`
  return `git ${args[0]} failed (${reason})${detail ? `: ${detail}` : ''}`
}

function gitText(cwd, args) {
  const result = invoke(cwd, args)
  if (result.status !== 0) throw new Error(failure(args, result))
  return result.stdout
}

function checkedCwd(cwd) {
  if (typeof cwd !== 'string' || !cwd) throw new Error('cwd must be a repository path')
}

function checkedSha(name, value) {
  if (typeof value !== 'string' || !SHA.test(value)) {
    throw new Error(`${name} must be a lowercase 40-hex Git SHA`)
  }
  return value
}

function objectType(cwd, object) {
  const result = invoke(cwd, ['cat-file', '-t', object])
  return result.status === 0 ? result.stdout.trim() : null
}

function requireCommit(cwd, name, sha) {
  if (objectType(cwd, sha) !== 'commit') throw new Error(`${name} must be a Git commit SHA`)
}

function headerValues(object, name) {
  const end = object.indexOf('\n\n')
  const lines = (end < 0 ? object : object.slice(0, end)).split('\n')
  const values = []
  for (const line of lines) {
    if (!line.startsWith(' ') && line.startsWith(name + ' ')) {
      values.push(line.slice(name.length + 1))
    }
  }
  return values
}

function oneHeader(object, name) {
  const values = headerValues(object, name)
  return values.length === 1 ? values[0] : null
}

function treeOf(cwd, commit) {
  const tree = gitText(cwd, ['rev-parse', '--verify', `${commit}^{tree}`]).trim()
  return checkedSha('tree', tree)
}

function mergedTree(cwd, base, head) {
  const args = ['merge-tree', '--write-tree', base, head]
  const result = invoke(cwd, args)
  if (result.status === 1) throw new Error('git merge-tree could not merge base and head cleanly')
  if (result.status !== 0) throw new Error(failure(args, result))
  const tree = result.stdout.split('\n', 1)[0].replace(/\r$/, '')
  return checkedSha('git merge-tree tree', tree)
}

export function verifyMerge({ cwd, base, head, merge, cutover = false }) {
  checkedCwd(cwd)
  checkedSha('base', base)
  checkedSha('head', head)
  checkedSha('merge', merge)
  if (typeof cutover !== 'boolean') throw new Error('cutover must be a boolean')

  requireCommit(cwd, 'base', base)
  requireCommit(cwd, 'head', head)
  requireCommit(cwd, 'merge', merge)

  const parents = headerValues(gitText(cwd, ['cat-file', 'commit', merge]), 'parent')
  if (parents.length !== 2 || parents[0] !== base || parents[1] !== head) {
    throw new Error(`merge commit parents must be exactly ${base}, ${head}`)
  }

  const tree = treeOf(cwd, merge)
  const expected = mergedTree(cwd, base, head)
  if (tree !== expected) {
    throw new Error(`merge tree ${tree} does not match git merge-tree result ${expected}`)
  }

  if (cutover) {
    const ancestry = invoke(cwd, ['merge-base', '--is-ancestor', base, head])
    if (ancestry.status === 1) throw new Error('cutover requires base to be an ancestor of head')
    if (ancestry.status !== 0) throw new Error(failure(['merge-base', '--is-ancestor', base, head], ancestry))
    if (tree !== treeOf(cwd, head)) throw new Error('cutover merge tree must equal head tree')
  }

  return { base, head, merge, tree }
}

export function verifyPublication({ cwd, commit, tip, tag, trial = false }) {
  checkedCwd(cwd)
  checkedSha('commit', commit)
  checkedSha('tip', tip)
  requireCommit(cwd, 'commit', commit)
  requireCommit(cwd, 'tip', tip)
  if (commit !== tip) throw new Error('publication commit must equal the mainline tip')

  if (tag === undefined || tag === null) return
  const allowed = trial ? ['v' + headlessTrial, 'v' + trialVersion] : ['v' + formalVersion]
  if (!allowed.includes(tag)) throw new Error(`publication tag must be ${allowed.join(' or ')}`)

  const ref = `refs/tags/${tag}`
  if (objectType(cwd, ref) !== 'tag') throw new Error(`${ref} must point to an annotated tag`)

  const raw = gitText(cwd, ['cat-file', 'tag', ref])
  if (oneHeader(raw, 'type') !== 'commit') {
    throw new Error('annotated tag object must target a commit directly')
  }
  if (oneHeader(raw, 'object') !== commit) {
    throw new Error('annotated tag object must refer to the published commit')
  }
  if (oneHeader(raw, 'tag') !== tag) {
    throw new Error(`annotated tag object must carry tag name ${tag}`)
  }
  const tagger = oneHeader(raw, 'tagger')
  if (tagger === null || !tagger.trim()) {
    throw new Error('annotated tag object must have one tagger header')
  }
}

// The approved activation is on the first-parent history of the rebuild.
// A published master has it on the second parent of exactly one cutover merge.
export function findAuthority(cwd, base) {
  checkedSha('base', base)
  requireCommit(cwd, 'base', base)
  const cut = gitText(cwd, ['rev-list', '--first-parent', '--reverse', priorMaster + '..' + base]).split('\n')[0]
  if (!SHA.test(cut)) throw new Error('missing release merge')
  const head = gitText(cwd, ['rev-parse', cut + '^2']).trim()
  verifyMerge({ cwd, base: priorMaster, head, merge: cut, cutover: true })
  verifyActivation(cwd, head)
  checkCandidate(cwd, head, cut)
  return head
}
