/* v040-scenarios
[
  {"group":"maintainability","product":"shared","host":"none","backend":"none","owner":"R6.2",
   "variant":"checkout","evidence":["test:pass"],"tests":[["maintainability/shared/none/none/R6.2",
   "local checkout reports real changes and enforces clean trees","local revisions and tracked reflect actual working-tree state",
   "clean accepts pristine and ignored-only checkouts","clean rejects untracked, staged, deleted, and renamed changes",
   "clean after commit reads the committed tree"]]}
]
*/
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { newHome, requireHome } from '../support/home.mjs'

const trees = new URL('../../../scripts/v040/trees.mjs', import.meta.url).href
const git = (home, ...args) =>
  execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd: home,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
const sorted = paths => [...paths].sort()
const sees = (sample, expected) => assert.deepEqual(sorted(sample.visible), sorted(expected))

const probe = (home, baseline) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
  const { revisions, tracked } = await import(${JSON.stringify(trees)})
  const read = clean => {
    try { return { value: revisions({ baseline: ${JSON.stringify(baseline)}, clean, initial: false }) } }
    catch (error) { return { error: error.message } }
  }
  process.stdout.write(JSON.stringify({ local: read(false), clean: read(true), visible: tracked(null) }))
`,
      ],
      { cwd: home, encoding: 'utf8' },
    ),
  )

function assertDirty(sample, expected) {
  assert.equal(sample.local.error, undefined)
  assert.deepEqual(sorted(sample.local.value.dirty), sorted(expected))
  assert.deepEqual(sorted(sample.local.value.files), sorted(expected))
  assert.equal(sample.clean.error, 'BLOCKED: dirty checkout for verified run')
}

test('local checkout reports real changes and enforces clean trees', async () => {
  const home = await newHome('checkout')
  try {
    git(home, 'init', '--quiet', '--object-format=sha1')
    assert.equal(git(home, 'rev-parse', '--show-toplevel'), home)
    const info = join(home, '.git', 'info').replaceAll('\\', '/')
    await Promise.all([
      writeFile(join(home, '.git', 'info', 'exclude'), ''),
      writeFile(join(home, '.git', 'info', 'attributes'), ''),
    ])
    const settings = {
      'user.name': 'Checkout Test',
      'user.email': 'checkout@example.invalid',
      'commit.gpgSign': 'false',
      'core.autocrlf': 'false',
      'core.fileMode': 'false',
      'core.fsmonitor': 'false',
      'core.excludesFile': info + '/exclude',
      'core.attributesFile': info + '/attributes',
      'core.hooksPath': info,
      'color.ui': 'false',
      'color.diff': 'false',
    }
    for (const [key, value] of Object.entries(settings)) git(home, 'config', '--local', key, value)

    for (const [file, contents] of [
      ['.gitignore', 'ignored.log\n'],
      ['keep.txt', 'keep\n'],
      ['remove.txt', 'remove\n'],
      ['rename-me.txt', 'rename\n'],
    ])
      await writeFile(join(home, file), contents)
    git(home, 'add', '.')
    git(home, 'commit', '--quiet', '-m', 'initial tree')
    const initial = git(home, 'rev-parse', 'HEAD')
    const baseFiles = ['.gitignore', 'keep.txt', 'remove.txt', 'rename-me.txt']
    const pristine = probe(home, initial)
    assert.equal(pristine.clean.error, undefined)
    assert.deepEqual([pristine.clean.value.files, pristine.clean.value.dirty], [[], []])
    assert.deepEqual([pristine.clean.value.base, pristine.clean.value.head], [initial, initial])
    sees(pristine, baseFiles)

    await writeFile(join(home, 'ignored.log'), 'ignored\n')
    const ignored = probe(home, initial)
    assert.equal(ignored.clean.error, undefined)
    assert.deepEqual([ignored.clean.value.files, ignored.clean.value.dirty], [[], []])
    sees(ignored, baseFiles)

    await writeFile(join(home, 'new.txt'), 'new\n')
    const untracked = probe(home, initial)
    assertDirty(untracked, ['new.txt'])
    sees(untracked, [...baseFiles, 'new.txt'])
    await rm(join(home, 'new.txt'))

    await writeFile(join(home, 'staged.txt'), 'staged\n')
    git(home, 'add', '--', 'staged.txt')
    const staged = probe(home, initial)
    assertDirty(staged, ['staged.txt'])
    assert.equal(staged.local.value.head, initial)
    sees(staged, [...baseFiles, 'staged.txt'])
    git(home, 'rm', '--cached', '--quiet', '--', 'staged.txt')
    await rm(join(home, 'staged.txt'))

    await rm(join(home, 'remove.txt'))
    const deleted = probe(home, initial)
    assertDirty(deleted, ['remove.txt'])
    sees(
      deleted,
      baseFiles.filter(file => file !== 'remove.txt'),
    )
    await writeFile(join(home, 'remove.txt'), 'remove\n')

    git(home, 'mv', 'rename-me.txt', 'renamed.txt')
    const movedFiles = baseFiles.map(file => (file === 'rename-me.txt' ? 'renamed.txt' : file))
    const renamed = probe(home, initial)
    assertDirty(renamed, ['rename-me.txt', 'renamed.txt'])
    sees(renamed, movedFiles)

    git(home, 'commit', '--quiet', '-m', 'rename fixture')
    const committed = probe(home, initial)
    assert.equal(committed.clean.error, undefined)
    const actual = committed.clean.value
    assert.equal(actual.base, initial)
    assert.equal(actual.head, git(home, 'rev-parse', 'HEAD'))
    assert.deepEqual(actual.dirty, [])
    assert.deepEqual(sorted(actual.files), sorted(['rename-me.txt', 'renamed.txt']))
    sees(committed, movedFiles)
  } finally {
    await rm(await requireHome(home), { recursive: true })
  }
})
