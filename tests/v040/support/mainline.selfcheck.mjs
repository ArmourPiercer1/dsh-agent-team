import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { verifyMerge, verifyPublication } from '../../../scripts/v040/mainline.mjs'

const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null'
const environment = { ...process.env }
for (const key of Object.keys(environment)) {
  if (/^(?:GIT_DIR|GIT_WORK_TREE|GIT_INDEX_FILE|GIT_COMMON_DIR|GIT_OBJECT_DIRECTORY|GIT_ALTERNATE_OBJECT_DIRECTORIES|GIT_NAMESPACE|GIT_REPLACE_REF_BASE|GIT_CONFIG_COUNT|GIT_CONFIG_PARAMETERS|GIT_CONFIG_KEY_\d+|GIT_CONFIG_VALUE_\d+)$/.test(key)) {
    delete environment[key]
  }
}
Object.assign(environment, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: nullDevice,
  GIT_TERMINAL_PROMPT: '0',
  GIT_PAGER: 'cat',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
})

const gitConfig = [
  '-c', 'user.name=Mainline Selfcheck',
  '-c', 'user.email=mainline@example.invalid',
  '-c', 'commit.gpgsign=false',
  '-c', 'tag.gpgSign=false',
  '-c', 'tag.forceSignAnnotated=false',
  '-c', 'core.autocrlf=false',
  '-c', 'core.hooksPath=' + nullDevice,
  '-c', 'gc.auto=0',
]

function run(cwd, args, input) {
  return execFileSync('git', ['--no-replace-objects', ...gitConfig, ...args], {
    cwd,
    env: environment,
    encoding: 'utf8',
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    maxBuffer: 16 << 20,
    windowsHide: true,
  })
}

const git = (cwd, ...args) => run(cwd, args).trim()
const gitInput = (cwd, input, ...args) => run(cwd, args, input).trim()

function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'v040-mainline-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  git(cwd, 'init', '-q')
  git(cwd, 'symbolic-ref', 'HEAD', 'refs/heads/main')
  const write = (file, body) => {
    const path = join(cwd, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, body)
  }
  const commit = message => {
    git(cwd, 'add', '--all')
    git(cwd, 'commit', '-q', '--allow-empty', '-m', message)
    return git(cwd, 'rev-parse', 'HEAD')
  }
  const object = (type, body) => gitInput(cwd, body, 'hash-object', '-t', type, '-w', '--stdin')
  return { cwd, write, commit, object }
}

test('verifyMerge binds ordered parents and the actual merge tree', t => {
  const { cwd, write, commit } = repository(t)
  write('base.txt', 'base\n')
  const base = commit('base')
  git(cwd, 'switch', '-q', '-c', 'feature')
  write('feature.txt', 'feature\n')
  const head = commit('feature')
  git(cwd, 'switch', '-q', 'main')
  git(cwd, 'merge', '--no-ff', '-q', '-m', 'actual merge', head)
  const actual = git(cwd, 'rev-parse', 'HEAD')
  const tree = git(cwd, 'rev-parse', actual + '^{tree}')

  assert.deepEqual(verifyMerge({ cwd, base, head, merge: actual }), { base, head, merge: actual, tree })

  const synthetic = git(cwd, 'commit-tree', tree, '-p', base, '-p', head, '-m', 'synthetic merge')
  assert.notEqual(synthetic, actual)
  assert.deepEqual(verifyMerge({ cwd, base, head, merge: synthetic }), { base, head, merge: synthetic, tree })

  const reversed = git(cwd, 'commit-tree', tree, '-p', head, '-p', base, '-m', 'reversed parents')
  assert.throws(() => verifyMerge({ cwd, base, head, merge: reversed }), /parents/)

  write('feature.txt', 'patched after merge\n')
  git(cwd, 'add', 'feature.txt')
  const patchedTree = git(cwd, 'write-tree')
  assert.notEqual(patchedTree, tree)
  const patched = git(cwd, 'commit-tree', patchedTree, '-p', base, '-p', head, '-m', 'patched merge')
  assert.throws(() => verifyMerge({ cwd, base, head, merge: patched }), /merge-tree/)

  const baseTree = git(cwd, 'rev-parse', base + '^{tree}')
  const blob = git(cwd, 'rev-parse', base + ':base.txt')
  assert.throws(() => verifyMerge({ cwd, base: baseTree, head, merge: actual }), /Git commit/)
  assert.throws(() => verifyMerge({ cwd, base, head: blob, merge: actual }), /Git commit/)
  assert.throws(() => verifyMerge({ cwd, base, head, merge: baseTree }), /Git commit/)

  for (const invalid of ['A'.repeat(40), base.slice(0, 12), 'main', base + '0']) {
    assert.throws(() => verifyMerge({ cwd, base: invalid, head, merge: actual }), /lowercase 40-hex Git SHA/)
  }
})

test('cutover requires the head to contain the base and keep its tree', t => {
  const { cwd, write, commit } = repository(t)
  write('shared.txt', 'shared\n')
  commit('initial')
  git(cwd, 'switch', '-q', '-c', 'topic')
  write('topic.txt', 'topic\n')
  const head = commit('topic')
  git(cwd, 'switch', '-q', 'main')
  write('main.txt', 'mainline fix\n')
  const base = commit('mainline fix')

  git(cwd, 'merge', '--no-ff', '-q', '-m', 'integrate topic', head)
  const merged = git(cwd, 'rev-parse', 'HEAD')
  const mergedTree = git(cwd, 'rev-parse', merged + '^{tree}')
  assert.deepEqual(verifyMerge({ cwd, base, head, merge: merged }), { base, head, merge: merged, tree: mergedTree })
  assert.throws(() => verifyMerge({ cwd, base, head, merge: merged, cutover: true }), /ancestor/)

  const updated = git(cwd, 'commit-tree', mergedTree, '-p', base, '-m', 'updated head')
  const cutover = git(cwd, 'commit-tree', mergedTree, '-p', base, '-p', updated, '-m', 'cutover')
  assert.notEqual(cutover, merged)
  assert.deepEqual(verifyMerge({ cwd, base, head: updated, merge: cutover, cutover: true }),
    { base, head: updated, merge: cutover, tree: mergedTree })
})

test('publication requires the exact tip and one direct annotated v0.4.0 tag', t => {
  const { cwd, write, commit, object } = repository(t)
  write('one.txt', 'one\n')
  const first = commit('first')
  write('two.txt', 'two\n')
  const tip = commit('second')
  git(cwd, 'tag', '-a', '-m', 'release', 'v0.4.0', tip)

  verifyPublication({ cwd, commit: tip, tip, tag: 'v0.4.0' })
  verifyPublication({ cwd, commit: tip, tip })
  assert.throws(() => verifyPublication({ cwd, commit: first, tip, tag: 'v0.4.0' }), /mainline tip/)
  assert.throws(() => verifyPublication({ cwd, commit: tip, tip: first }), /mainline tip/)
  assert.throws(() => verifyPublication({ cwd, commit: tip, tip, tag: 'v0.4.1' }), /v0\.4\.0/)
  assert.throws(() => verifyPublication({ cwd, commit: tip, tip, tag: '' }), /v0\.4\.0/)

  const tree = git(cwd, 'rev-parse', tip + '^{tree}')
  assert.throws(() => verifyPublication({ cwd, commit: tree, tip: tree }), /Git commit/)

  const tagObject = ({ target, name = 'v0.4.0', type = 'commit' }) => object('tag',
    `object ${target}\ntype ${type}\ntag ${name}\n` +
    'tagger Mainline Selfcheck <mainline@example.invalid> 1700000000 +0000\n\nrelease\n')
  const setTag = oid => git(cwd, 'update-ref', 'refs/tags/v0.4.0', oid)

  setTag(tagObject({ target: tip, name: 'v0.4.0-other' }))
  assert.throws(() => verifyPublication({ cwd, commit: tip, tip, tag: 'v0.4.0' }), /tag name v0\.4\.0/)

  git(cwd, 'tag', '-a', '-m', 'inner', 'nested-target', tip)
  const inner = git(cwd, 'rev-parse', 'refs/tags/nested-target')
  setTag(tagObject({ target: inner, type: 'tag' }))
  assert.throws(() => verifyPublication({ cwd, commit: tip, tip, tag: 'v0.4.0' }), /target a commit directly/)

  setTag(tagObject({ target: first }))
  assert.throws(() => verifyPublication({ cwd, commit: tip, tip, tag: 'v0.4.0' }), /published commit/)

  git(cwd, 'update-ref', 'refs/tags/v0.4.0', tip)
  assert.throws(() => verifyPublication({ cwd, commit: tip, tip, tag: 'v0.4.0' }), /annotated tag/)

  git(cwd, 'update-ref', '-d', 'refs/tags/v0.4.0')
  git(cwd, 'branch', 'v0.4.0', tip)
  assert.throws(() => verifyPublication({ cwd, commit: tip, tip, tag: 'v0.4.0' }), /annotated tag/)
})

test('trial needs a direct annotated tag at the verified integration tip', t => {
  const { cwd, write, commit } = repository(t)
  write('one.txt', 'one\n')
  const first = commit('first')
  write('two.txt', 'two\n')
  const tip = commit('second')
  const tag = 'v0.4.0-alpha.12'
  git(cwd, 'tag', '-a', '-m', 'trial', tag, tip)
  const trial = { cwd, commit: tip, tip, tag, trial: true }
  verifyPublication(trial)
  const prior = 'v0.4.0-alpha.11'
  git(cwd, 'tag', '-a', '-m', 'prior trial', prior, tip)
  verifyPublication({ ...trial, tag: prior })
  assert.throws(() => verifyPublication({ ...trial, tip: first }), /tip/)
  assert.throws(() => verifyPublication({ ...trial, commit: first, tip: first }), /published commit/)
  assert.throws(() => verifyPublication({ ...trial, trial: false }), /v0\.4\.0/)
  assert.throws(() => verifyPublication({ ...trial, tag: 'v0.4.0' }), /alpha\.12/)
  git(cwd, 'update-ref', 'refs/tags/' + tag, tip)
  assert.throws(() => verifyPublication(trial), /annotated tag/)
})
