/**
 * md-gates.test.mjs — negative and positive controls for the four documentation
 * gates. Each gate is exercised through its real CLI: a fixture tree is built
 * under .artifacts/doc-standard/gates-md/ (inside the workspace sandbox), the gate is
 * spawned against it, and both directions are asserted:
 *
 *   verify-md-wrap.mjs      joined paragraph fails; single-line, list, table and
 *                           fenced-code inputs pass
 *   verify-md-links.mjs     dangling relative target fails; existing target passes
 *   verify-doc-refs.mjs     missing cited documentation path fails; existing passes
 *   verify-doc-budgets.mjs  over-ceiling fails; missing budgeted file fails;
 *                           under-ceiling passes; CJK+Latin counting is exact
 *
 * Run: node --test tests/doc-standard/md-gates.test.mjs
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..', '..')
const SCRIPTS = join(REPO_ROOT, 'scripts')
const ARTIFACT_ROOT = join(REPO_ROOT, '.artifacts', 'doc-standard', 'gates-md')

/** Build a repo-relative path from segments, so this test file itself never
 *  contains a literal documentation citation token. */
const rel = (...segments) => segments.join('/')

mkdirSync(ARTIFACT_ROOT, { recursive: true })

/** One fixture tree, removed even when an assertion throws. */
function withFixture(body) {
  const root = mkdtempSync(join(ARTIFACT_ROOT, 'case-'))
  try {
    body(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function write(root, path, content) {
  const abs = join(root, path)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content)
}

function writeScope(root, include) {
  write(root, rel('scripts', 'doc-standard.scope.json'), JSON.stringify({ include, exclude: [] }, null, 2))
}

function run(script, args) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], { encoding: 'utf8' })
  const stdout = result.stdout ?? ''
  return {
    status: result.status,
    stdout,
    stderr: result.stderr ?? '',
    json: stdout.trimStart().startsWith('{') ? JSON.parse(stdout) : null,
  }
}

test('verify-md-wrap: a joined paragraph fails', () => {
  withFixture((root) => {
    writeScope(root, [rel('docs', 'user', '**')])
    write(root, rel('docs', 'user', 'index.md'), ['# Title', '', 'first physical line', 'second physical line', ''].join('\n'))
    const result = run('verify-md-wrap.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.json.checked, 1)
    assert.deepEqual(result.json.findings, [{ file: rel('docs', 'user', 'index.md'), line: 3, lines: 2 }])
  })
})

test('verify-md-wrap: single-line paragraphs pass', () => {
  withFixture((root) => {
    writeScope(root, [rel('docs', 'user', '**')])
    write(root, rel('docs', 'user', 'index.md'), ['# Title', '', 'One line.', '', 'Another line.', ''].join('\n'))
    const result = run('verify-md-wrap.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.checked, 1)
    assert.deepEqual(result.json.findings, [])
  })
})

test('verify-md-wrap: list, table and fenced code blocks are ignored', () => {
  withFixture((root) => {
    writeScope(root, [rel('docs', 'user', '**')])
    write(
      root,
      rel('docs', 'user', 'index.md'),
      [
        '# Title',
        '',
        '- first item',
        '  wrapped continuation inside the list',
        '- second item',
        '',
        '| a | b |',
        '| --- | --- |',
        '| one | two |',
        '',
        '```js',
        'const wrapped = 1',
        'const code = 2',
        '```',
        '',
        'Closing paragraph on one physical line.',
        '',
      ].join('\n'),
    )
    const result = run('verify-md-wrap.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.json.findings, [])
  })
})

test('verify-md-links: a dangling relative target fails', () => {
  withFixture((root) => {
    writeScope(root, [rel('docs', 'user', '**')])
    write(root, rel('docs', 'user', 'index.md'), '[target](./missing.md)\n')
    const result = run('verify-md-links.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.json.checked, 1)
    assert.equal(result.json.findings.length, 1)
    assert.equal(result.json.findings[0].code, 'LINK_DANGLING')
  })
})

test('verify-md-links: an existing relative target passes', () => {
  withFixture((root) => {
    writeScope(root, [rel('docs', 'user', '**')])
    write(root, rel('docs', 'user', 'index.md'), '[target](./target.md)\n')
    write(root, rel('docs', 'user', 'target.md'), '# Target\n')
    const result = run('verify-md-links.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.checked, 2)
    assert.deepEqual(result.json.findings, [])
  })
})

test('verify-doc-refs: a missing cited target fails', () => {
  withFixture((root) => {
    write(root, rel('packages', 'sample.ts'), `// see ${rel('docs', 'missing.md')} for details\n`)
    const result = run('verify-doc-refs.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 1, result.stderr)
    assert.deepEqual(result.json.findings, [
      { file: rel('packages', 'sample.ts'), line: 1, ref: rel('docs', 'missing.md') },
    ])
  })
})

test('verify-doc-refs: an existing cited target passes', () => {
  withFixture((root) => {
    write(root, rel('docs', 'present.md'), '# Present\n')
    write(root, rel('packages', 'sample.ts'), `// see ${rel('docs', 'present.md')} for details\n`)
    const result = run('verify-doc-refs.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.checked, 1)
    assert.deepEqual(result.json.findings, [])
  })
})

test('verify-doc-budgets: a file above its ceiling fails', () => {
  withFixture((root) => {
    const doc = rel('docs', 'user', 'index.md')
    write(root, rel('scripts', 'doc-budgets.manifest.json'), JSON.stringify({ budgets: { [doc]: 2 }, frozen: {} }, null, 2))
    write(root, doc, 'one two three\n')
    const result = run('verify-doc-budgets.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.json.rows[0].words, 3)
    assert.equal(result.json.findings[0].code, 'BUDGET_EXCEEDED')
  })
})

test('verify-doc-budgets: a missing budgeted file fails', () => {
  withFixture((root) => {
    const doc = rel('docs', 'user', 'missing.md')
    write(root, rel('scripts', 'doc-budgets.manifest.json'), JSON.stringify({ budgets: { [doc]: 10 }, frozen: {} }, null, 2))
    const result = run('verify-doc-budgets.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.json.findings[0].code, 'BUDGET_FILE_MISSING')
  })
})

test('verify-doc-budgets: under-ceiling files pass and unbudgeted scope is advisory', () => {
  withFixture((root) => {
    const doc = rel('docs', 'user', 'index.md')
    writeScope(root, [rel('docs', 'user', '**')])
    write(root, rel('scripts', 'doc-budgets.manifest.json'), JSON.stringify({ budgets: { [doc]: 10 }, frozen: {} }, null, 2))
    write(root, doc, 'one two\n')
    write(root, rel('docs', 'user', 'extra.md'), 'unbudgeted\n')
    const result = run('verify-doc-budgets.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.rows[0].words, 2)
    assert.equal(result.json.advisory.unbudgeted, 1)
    assert.deepEqual(result.json.findings, [])
  })
})

test('verify-doc-budgets: CJK ideographs and Latin word runs count exactly once each', () => {
  withFixture((root) => {
    const doc = rel('docs', 'user', 'index.md')
    // Han: 标题(2) + 混合中文(4) + 与(1) + 结束(2) = 9; Latin runs: abc + def = 2.
    // Inline code and the fenced block contribute nothing. Total = 11.
    write(
      root,
      doc,
      [
        '# 标题',
        '',
        '混合中文 abc def 与 `ignore these` 结束',
        '',
        '```text',
        'fenced words here',
        '```',
        '',
      ].join('\n'),
    )
    write(root, rel('scripts', 'doc-budgets.manifest.json'), JSON.stringify({ budgets: { [doc]: 11 }, frozen: {} }, null, 2))
    const result = run('verify-doc-budgets.mjs', ['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.rows[0].words, 11)
  })
})
