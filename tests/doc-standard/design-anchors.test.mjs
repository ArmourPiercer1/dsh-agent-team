/**
 * design-anchors.test.mjs — positive and negative controls for
 * `scripts/verify-design-anchors.mjs`, the gate that opens every `path:line`
 * citation in `docs/design/` and refuses one whose file is missing, whose line is
 * past the end, or whose range is inverted.
 *
 * Every case is a throwaway fixture tree under
 * `.artifacts/doc-standard/gates-anchors/` (inside the workspace sandbox) driven
 * through the real CLI with `--root`, so the gate's resolution order is exercised
 * end to end: repo root, then `docs/design/`, then a unique path suffix, then the
 * gitignored-carrier and abridged-path verdicts.
 *
 * Run: node --test tests/doc-standard/design-anchors.test.mjs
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
const ARTIFACT_ROOT = join(REPO_ROOT, '.artifacts', 'doc-standard', 'gates-anchors')
const GATE = 'verify-design-anchors.mjs'

/** Build a repo-relative path from segments, so this file never carries a
 *  literal documentation citation token of its own. */
const rel = (...segments) => segments.join('/')

mkdirSync(ARTIFACT_ROOT, { recursive: true })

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

/** Four numbered physical lines, so `:1`–`:4` are valid and `:5` is not. */
const FOUR_LINES = ['alpha', 'beta', 'gamma', 'delta', ''].join('\n')

/** The design chapter under test: a fixture that cites whatever the case needs. */
function chapter(root, body) {
  write(root, rel('docs', 'design', 'ch.md'), ['# Chapter', '', body, ''].join('\n'))
}

function run(args) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, GATE), ...args], { encoding: 'utf8' })
  const stdout = result.stdout ?? ''
  return {
    status: result.status,
    stdout,
    stderr: result.stderr ?? '',
    json: stdout.trimStart().startsWith('{') ? JSON.parse(stdout) : null,
  }
}

const codes = (findings) => findings.map((entry) => entry.code)
const TOTALS = ['citations', 'full', 'continuation', 'shorthand', 'suffixResolved', 'carrier', 'ambiguous', 'unresolved', 'orphan', 'blankStart', 'headingOnly']

test('verify-design-anchors: a citation that lands on a real line passes', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    chapter(root, 'The rule lives at `src/a.ts:2`.')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.files, 1)
    assert.equal(result.json.totals.citations, 1)
    assert.equal(result.json.totals.full, 1)
    assert.deepEqual(result.json.errors, [])
    assert.deepEqual(result.json.warns, [])
    for (const key of TOTALS) assert.equal(typeof result.json.totals[key], 'number', key)
  })
})

test('verify-design-anchors: a line past the end of the cited file fails', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    chapter(root, 'The rule lives at `src/a.ts:99`.')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 1, result.stderr)
    assert.deepEqual(codes(result.json.errors), ['ANCHOR_LINE_BEYOND_EOF'])
    assert.equal(result.json.errors[0].line, 3)
  })
})

test('verify-design-anchors: a root-relative path that names nothing fails', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    chapter(root, 'See `packages/ghost/x.ts:1` for the mechanism.')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 1, result.stderr)
    assert.deepEqual(codes(result.json.errors), ['ANCHOR_FILE_MISSING'])
  })
})

test('verify-design-anchors: an inverted range fails', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    chapter(root, 'See `src/a.ts:4-2` for the mechanism.')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 1, result.stderr)
    assert.deepEqual(codes(result.json.errors), ['ANCHOR_RANGE_INVERTED'])
  })
})

test('verify-design-anchors: a continuation anchor is checked against the path its paragraph named', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    chapter(root, '守则见 `src/a.ts` 的 `:2`，另一条在 `:99`。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.json.totals.citations, 2)
    assert.equal(result.json.totals.continuation, 2)
    assert.equal(result.status, 1, result.stderr)
    assert.deepEqual(codes(result.json.errors), ['ANCHOR_LINE_BEYOND_EOF'])
  })
})

test('verify-design-anchors: a continuation with no path in its paragraph is counted, never guessed', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    chapter(root, '孤立的 `:2` 没有可继承的文件。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.totals.orphan, 1)
    assert.deepEqual(result.json.errors, [])
  })
})

test('verify-design-anchors: a unique path suffix resolves, an ambiguous one only warns', () => {
  withFixture((root) => {
    write(root, rel('packages', 'one', 'src', 'a.ts'), FOUR_LINES)
    chapter(root, '唯一后缀可解：`src/a.ts:2`。')
    let result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.totals.suffixResolved, 1)
    assert.deepEqual(result.json.warns, [])

    write(root, rel('packages', 'two', 'src', 'a.ts'), FOUR_LINES)
    result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(codes(result.json.warns), ['ANCHOR_AMBIGUOUS_SUFFIX'])
    assert.equal(result.json.totals.ambiguous, 1)
  })
})

test('verify-design-anchors: a bare basename inherits the file its paragraph just named', () => {
  withFixture((root) => {
    write(root, rel('packages', 'one', 'src', 'schema.ts'), FOUR_LINES)
    write(root, rel('packages', 'two', 'src', 'schema.ts'), FOUR_LINES)
    chapter(root, '关闭式字段集见 `packages/one/src/schema.ts` 的 `schema.ts:3`。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.totals.ambiguous, 0)
    assert.deepEqual(result.json.errors, [])
  })
})

test('verify-design-anchors: `#` is part of a repo path, not a fragment', () => {
  withFixture((root) => {
    write(root, rel('docs', 'plans', 'issue-fix', 'issue#2', 'plan.md'), FOUR_LINES)
    chapter(root, '修复计划见 `docs/plans/issue-fix/issue#2/plan.md:2`。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.json.errors, [])
  })
})

test('verify-design-anchors: a gitignored carrier is unverifiable, not broken', () => {
  withFixture((root) => {
    chapter(root, '宿主实现见 `tests/deepseek-harness-test-use/packages/x/src/index.ts:1`。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(codes(result.json.warns), ['ANCHOR_CARRIER_UNVERIFIABLE'])
    assert.equal(result.json.totals.carrier, 1)
    assert.deepEqual(result.json.errors, [])
  })
})

test('verify-design-anchors: a port literal is not a line number', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    chapter(root, '严禁影响稳定实例 :3080 及其 DSH_HOME，也别碰 :3180。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.totals.citations, 0)
    assert.deepEqual(result.json.warns, [])
  })
})

test('verify-design-anchors: a blank first line warns without failing, unless --strict-warn', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), ['', 'beta', ''].join('\n'))
    chapter(root, '条文在 `src/a.ts:1`。')
    let result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(codes(result.json.warns), ['ANCHOR_BLANK_START'])
    assert.equal(result.json.totals.blankStart, 1)

    result = run(['--root', root, '--json', '--strict-warn'])
    assert.equal(result.status, 1)
    result = run(['--root', root])
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /1 warning\(s\)/)
  })
})

test('verify-design-anchors: a heading-only span warns', () => {
  withFixture((root) => {
    write(root, rel('src', 'doc.md'), ['# Title', '', 'Body.', ''].join('\n'))
    chapter(root, '依据见 `src/doc.md:1`。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(codes(result.json.warns), ['ANCHOR_HEADING_ONLY'])
  })
})

test('verify-design-anchors: a `#` comment in a non-Markdown carrier is not a heading', () => {
  withFixture((root) => {
    write(root, rel('conf', 'patch.yml'), ['# assembled by the host', 'plugins: []', ''].join('\n'))
    chapter(root, '装配注释见 `conf/patch.yml:1`。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(codes(result.json.warns), [])
  })
})

test('verify-design-anchors: an abridged path that pins to nothing only warns', () => {
  withFixture((root) => {
    chapter(root, '缩写在 `ghost/dir/thing.ts:4` 里。')
    const result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(codes(result.json.warns), ['ANCHOR_ABRIDGED_UNRESOLVED'])
    assert.equal(result.json.totals.unresolved, 1)
  })
})

test('verify-design-anchors: an unknown flag and an empty corpus are refused', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    chapter(root, '条文在 `src/a.ts:2`。')
    const refused = run(['--root', root, '--nope'])
    assert.equal(refused.status, 2)
    assert.match(refused.stderr, /REFUSED UNKNOWN_FLAG/)
  })
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    const refused = run(['--root', root])
    assert.equal(refused.status, 2)
    assert.match(refused.stderr, /REFUSED EMPTY_CORPUS/)
  })
})

test('verify-design-anchors: positional files override the default corpus', () => {
  withFixture((root) => {
    write(root, rel('src', 'a.ts'), FOUR_LINES)
    write(root, rel('docs', 'design', 'good.md'), 'x `src/a.ts:2`\n')
    write(root, rel('docs', 'elsewhere', 'odd.md'), 'y `src/a.ts:77`\n')
    let result = run(['--root', root, '--json'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.files, 1)

    result = run(['--root', root, '--json', rel('docs', 'elsewhere', 'odd.md')])
    assert.equal(result.status, 1)
    assert.equal(result.json.files, 1)
    assert.deepEqual(codes(result.json.errors), ['ANCHOR_LINE_BEYOND_EOF'])
  })
})
