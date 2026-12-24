/* v040-scenarios
[
  {
    "group": "maintainability",
    "product": "shared",
    "host": "none",
    "backend": "none",
    "owner": "R6.2",
    "variant": "citations",
    "evidence": ["test:pass"],
    "tests": [
      [
        "maint-citations-history",
        "historical design citations are verified only in the archived commit",
        "the archived tree has 27 design files with 7942 citations and zero anchor errors",
        "the archived tree has no broken markdown links"
      ],
      [
        "maint-citations-current",
        "current design citations are verified only in the current tree",
        "new or edited links and citations must resolve against the current checkout",
        "the current tracked export has no broken source documentation references",
        "only original lines and the exact three archived document blobs can retain historical citations"
      ],
      [
        "maint-citations-controls",
        "new citations and changed files cannot inherit historical validation",
        "new text, moved documents and edits fail when their links or line numbers are invalid"
      ]
    ]
  }
]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newHome, requireHome } from '../support/home.mjs'

const REPO = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const ARCHIVED_COMMIT = '727e0e601966b6943a05464b642f339c8a17b450'
const CURRENT_ROOTS = ['docs', 'scripts', 'packages', 'tests', '.agents']
const LEGACY_UNCHANGED = [
  'docs/plans/active/v0.4.0-health/review.md',
  'docs/plans/memo/alpha6-review-separation/alpha6-blueprint-router-wake-rebase-20261103.md',
  'docs/plans/memo/unified-baseline-alpha5-20261025/gates/RULING-B-G4R-4.md',
]

function runJson(home, script, args) {
  // The legacy CLIs call process.exit immediately after printing. A pipe
  // can lose the tail of a large JSON report. Use a private regular file.
  const path = join(home, script + '.json')
  const out = openSync(path, 'wx', 0o600)
  let status, stderr
  try {
    const run = spawnSync(process.execPath, [join(REPO, 'scripts', script), ...args], {
      cwd: REPO,
      encoding: 'utf8',
      stdio: ['ignore', out, 'pipe'],
    })
    status = run.status
    stderr = run.stderr
  } finally {
    closeSync(out)
  }
  assert(status === 0 || status === 1, script + ': ' + stderr.slice(-500))
  const result = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(status, (result.errors ?? result.findings).length ? 1 : 0)
  return result
}

function git(...args) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd: REPO,
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  }).trim()
}

function extract(command, ...args) {
  execFileSync('bash', ['-euo', 'pipefail', '-c', command, '--', ...args], {
    cwd: REPO,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

test('historical design citations are verified only in the archived commit', async () => {
  const home = await newHome('docs')
  try {
    git('merge-base', '--is-ancestor', ARCHIVED_COMMIT, 'HEAD')
    const archive = join(home, 'history')
    await mkdir(archive)
    extract('git archive "$1" | tar -x -C "$2"', ARCHIVED_COMMIT, archive)

    const anchors = runJson(home, 'verify-design-anchors.mjs', ['--root', archive, '--json'])
    assert.equal(anchors.files, 27)
    assert.equal(anchors.totals.citations, 7942)
    assert.equal(anchors.totals.unresolved, 0)
    assert.deepEqual(anchors.errors, [])

    const links = runJson(home, 'verify-md-links.mjs', ['--root', archive, '--json'])
    assert.ok(links.checked > 0)
    assert.deepEqual(links.findings, [])
  } finally {
    await rm(await requireHome(home), { recursive: true })
  }
})

test('current design citations are verified only in the current tree', async () => {
  const home = await newHome('docs')
  try {
    const exported = join(home, 'current')
    await mkdir(exported)
    extract('git ls-files -z -- docs scripts packages tests .agents | xargs -0 git checkout-index --prefix="$1/" --', exported)

    for (const root of CURRENT_ROOTS) {
      assert.ok((await stat(join(exported, root))).isDirectory(), `tracked export lacks ${root}`)
    }

    const original = new Set(
      git('ls-tree', '-r', '--name-only', ARCHIVED_COMMIT, '--', 'docs/design').split('\n'),
    )
    const edited = new Map()
    const anchors = runJson(home, 'verify-design-anchors.mjs', ['--root', REPO, '--json'])
    assert.ok(anchors.files >= 27)
    const invalid = [
      ...anchors.errors,
      ...anchors.warns.filter(row => row.code === 'ANCHOR_ABRIDGED_UNRESOLVED'),
    ]
    const current = invalid.filter(({ file, line }) => {
      if (!original.has(file)) return true
      if (!edited.has(file)) {
        const diff = git('diff', '--no-ext-diff', '--no-renames', '--unified=0', ARCHIVED_COMMIT, '--', file)
        edited.set(file, ranges(diff))
      }
      return !line || edited.get(file).some(([start, end]) => line >= start && line < end)
    })
    assert.deepEqual(current.slice(0, 5), [])

    const links = runJson(home, 'verify-md-links.mjs', ['--root', REPO, '--json'])
    assert.ok(links.checked > 0)
    const live = links.findings.filter(
      item =>
        !archivedLink(
          item,
          file =>
            git('rev-parse', ARCHIVED_COMMIT + ':' + file) === git('hash-object', '--path=' + file, file),
        ),
    )
    assert.deepEqual(live, [])
    execFileSync(process.execPath, ['scripts/verify-translation-pairing.mjs'], { cwd: REPO })
    execFileSync(process.execPath, ['scripts/verify-doc-budgets.mjs'], { cwd: REPO })

    const refs = runJson(home, 'verify-doc-refs.mjs', ['--root', exported, '--json'])
    assert.ok(refs.checked > 0)
    assert.deepEqual(refs.findings, [])
  } finally {
    await rm(await requireHome(home), { recursive: true })
  }
})

function archivedLink(item, sameBlob) {
  const file = item.detail.split(': ')[0]
  return item.code === 'LINK_DANGLING' && LEGACY_UNCHANGED.includes(file) && sameBlob(file)
}

// With zero context each hunk identifies precisely the inserted or replaced
// lines in the current document. Pure deletions introduce no citations.
function ranges(diff) {
  return [...diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)].map(([, start, count]) => [
    Number(start),
    Number(start) + Number(count ?? 1),
  ])
}

test('new citations and changed files cannot inherit historical validation', () => {
  const example = { code: 'LINK_DANGLING', detail: LEGACY_UNCHANGED[0] + ': [old](retired.ts)' }
  assert(archivedLink(example, () => true))
  assert(!archivedLink(example, () => false))
  assert(!archivedLink({ ...example, detail: 'docs/new.md: [old](retired.ts)' }, () => true))
  assert.deepEqual(ranges('@@ -2,0 +3 @@\n@@ -5 +6,2 @@ changed\n@@ -9,3 +11,0 @@'), [
    [3, 4],
    [6, 8],
    [11, 11],
  ])
})
