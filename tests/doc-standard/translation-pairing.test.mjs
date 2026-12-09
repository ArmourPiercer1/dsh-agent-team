/**
 * Fixture suite for the bilingual pairing gate (`scripts/verify-translation-pairing.mjs`).
 * Every case builds a throwaway corpus under `.artifacts/doc-standard/gates-i18n/`,
 * runs the real CLI as a child process, asserts its exit code and findings,
 * and removes the fixture in `finally`.
 *
 * Run: node --test tests/doc-standard/translation-pairing.test.mjs
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const GATE = join(REPO_ROOT, 'scripts', 'verify-translation-pairing.mjs')
const SCRATCH_ROOT = join(REPO_ROOT, '.artifacts', 'doc-standard', 'gates-i18n')

const DEFAULT_MANIFEST = { include: ['docs/**'], excluded: [] }

mkdirSync(SCRATCH_ROOT, { recursive: true })

/** Write one fixture file, creating parent directories. */
function writeFixtureFile(root, relativePath, content) {
  const absolute = join(root, relativePath)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, content.endsWith('\n') ? content : `${content}\n`)
}

/** Run the gate against one fixture root. */
function runGate(root, ...args) {
  return spawnSync(process.execPath, [GATE, '--root', root, ...args], { encoding: 'utf8' })
}

/** Create a fixture corpus, run one body, and always clean up. */
function withFixture(name, manifest, body) {
  const root = mkdtempSync(join(SCRATCH_ROOT, `${name}-`))
  try {
    writeFixtureFile(root, 'scripts/translation-pairing.manifest.json', JSON.stringify(manifest))
    return body(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function guideZh(body = '这是第一段。') {
  return `# 指南

[English](guide.en.md) | 中文

${body}

## 用法

运行命令。
`
}

function guideEn(body = 'This is the first paragraph.') {
  return `# Guide

English | [中文](guide.md)

${body}

## Usage

Run the command.
`
}

function tableZh() {
  return `# 表格

[English](table.en.md) | 中文

| 名称 | 说明 |
| --- | --- |
| a | b |
`
}

function tableEn() {
  return `# Table

English | [中文](table.md)

| Name | Description |
| --- | --- |
| a | b |
`
}

/**
 * A long, structurally mixed page: H1, switcher, intro with two content links,
 * fenced code, table, ordered list, bullet list. Its layout is long enough that
 * a list node must carry correct byte offsets; otherwise the links of earlier
 * blocks are re-emitted from the list's slice with shifted line numbers.
 */
function mixedZh() {
  return `# 长文档

[English](mixed.en.md) | 中文

这份文档用于回归链接行号：先看[规格](../assets/spec.md)，再看[本指南](guide.md)。

## 1. 代码块

下面是一段代码。

\`\`\`text
第一步 -> 第二步
\`\`\`

## 2. 表格

| 名称 | 说明 |
| --- | --- |
| a | b |

## 3. 有序列表

1. 第一项。
2. 第二项。
3. 第三项。

## 4. 无序列表

- 组队参考：[规格](../assets/spec.md)。
- 指南入口：[本指南](guide.md)。

## 5. 收尾

结束。
`
}

function mixedEn() {
  return `# Long document

English | [中文](mixed.md)

This page pins link line numbers: first the [spec](../assets/spec.md), then [this guide](guide.en.md).

## 1. Code block

The snippet follows.

\`\`\`text
第一步 -> 第二步
\`\`\`

## 2. Table

| Name | Description |
| --- | --- |
| a | b |

## 3. Ordered list

1. First item.
2. Second item.
3. Third item.

## 4. Bullet list

- Team preset reference: [spec](../assets/spec.md).
- Guide entry: [this guide](guide.en.md).

## 5. Ending

Done.
`
}

/** 1-based line of the first line containing `needle`. */
function lineOf(content, needle) {
  const index = content.split('\n').findIndex(line => line.includes(needle))
  assert.notEqual(index, -1, `fixture does not contain ${JSON.stringify(needle)}`)
  return index + 1
}

function assertFinding(result, code) {
  assert.equal(result.status, 1, `expected exit 1, got ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`)
  assert.match(result.stderr, new RegExp(`\\b${code}\\b`), `expected ${code} in:\n${result.stderr}`)
  assert.match(result.stderr, /^pair: \S+ {2}\S+ {2}/m, 'expected `pair: path  CODE  detail` findings')
}

test('a complete, consistent pair passes', () => {
  withFixture('pass', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    const write = runGate(root, '--write', 'docs/guide.md')
    assert.equal(write.status, 0, write.stderr)

    const check = runGate(root)
    assert.equal(check.status, 0, check.stderr)
    assert.match(check.stdout, /1 pair\(s\) checked.*all consistent/)
  })
})

test('a missing English counterpart fails', () => {
  withFixture('missing-en', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    assert.equal(runGate(root, '--write', 'docs/guide.md').status, 0)
    rmSync(join(root, 'docs/guide.en.md'))

    assertFinding(runGate(root), 'MISSING_EN')
  })
})

test('a missing consistency record fails', () => {
  withFixture('missing-record', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())

    assertFinding(runGate(root), 'MISSING_RECORD')
  })
})

test('a stale record fails after editing one side', () => {
  withFixture('stale', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    assert.equal(runGate(root, '--write', 'docs/guide.md').status, 0)

    writeFixtureFile(root, 'docs/guide.md', guideZh('这是被改过的第一段。'))
    assertFinding(runGate(root), 'RECORD_STALE')
  })
})

test('a missing language switcher fails', () => {
  withFixture('switcher-missing', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    assert.equal(runGate(root, '--write', 'docs/guide.md').status, 0)

    writeFixtureFile(root, 'docs/guide.en.md', guideEn().replace('English | [中文](guide.md)\n\n', ''))
    assertFinding(runGate(root), 'SWITCHER_MISSING')
  })
})

test('a malformed language switcher fails', () => {
  withFixture('switcher-format', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    assert.equal(runGate(root, '--write', 'docs/guide.md').status, 0)

    writeFixtureFile(root, 'docs/guide.en.md', guideEn().replace('[中文](guide.md)', '[中文](wrong.md)'))
    assertFinding(runGate(root), 'SWITCHER_FORMAT')
  })
})

test('a heading-depth mismatch fails', () => {
  withFixture('heading-depth', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    assert.equal(runGate(root, '--write', 'docs/guide.md').status, 0)

    writeFixtureFile(root, 'docs/guide.en.md', guideEn().replace('## Usage', '### Usage'))
    const result = runGate(root)
    assertFinding(result, 'STRUCTURE')
    assert.match(result.stderr, /heading \(depth\)/)
  })
})

test('a table-column mismatch fails', () => {
  withFixture('table-columns', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/table.md', tableZh())
    writeFixtureFile(root, 'docs/table.en.md', tableEn())
    assert.equal(runGate(root, '--write', 'docs/table.md').status, 0)

    writeFixtureFile(root, 'docs/table.en.md', tableEn()
      .replace('| Name | Description |', '| Name | Description | Extra |')
      .replace('| --- | --- |', '| --- | --- | --- |'))
    const result = runGate(root)
    assertFinding(result, 'STRUCTURE')
    assert.match(result.stderr, /table \(row x column count\)/)
  })
})

test('an excluded file with a stray English counterpart fails', () => {
  withFixture('excluded', {
    include: ['docs/**'],
    excluded: [{ path: 'docs/design/**', reason: 'internal product-design authority, Chinese-first' }],
  }, root => {
    writeFixtureFile(root, 'docs/design/note.md', '# 内部\n\n中文内容。\n')
    writeFixtureFile(root, 'docs/design/note.en.md', '# Internal\n\nEnglish content.\n')

    const result = runGate(root)
    assertFinding(result, 'EXCLUDED_ARTIFACT')
    assert.doesNotMatch(result.stderr, /MISSING_RECORD/)
  })
})

test('--write re-records the pair and the check then passes', () => {
  withFixture('rewrite', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    assertFinding(runGate(root), 'MISSING_RECORD')

    const write = runGate(root, '--write', 'docs/guide.md')
    assert.equal(write.status, 0, write.stderr)
    assert.match(write.stdout, /recorded docs\/guide\.i18n\.yaml/)
    const record = readFileSync(join(root, 'docs/guide.i18n.yaml'), 'utf8')
    assert.match(record, /^\/guide:/m)
    assert.match(record, /^ {2}en: [0-9a-f]{16}$/m)
    assert.match(record, /^ {2}zh: [0-9a-f]{16}$/m)

    const check = runGate(root)
    assert.equal(check.status, 0, check.stderr)
  })
})

test('--list reports missing, out-of-sync, and ok per document without failing', () => {
  withFixture('list', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/ok.md', guideZh().replace('guide.en.md', 'ok.en.md'))
    writeFixtureFile(root, 'docs/ok.en.md', guideEn().replace('guide.md', 'ok.md'))
    assert.equal(runGate(root, '--write', 'docs/ok.md').status, 0)

    writeFixtureFile(root, 'docs/stale.md', guideZh().replace('guide.en.md', 'stale.en.md'))
    writeFixtureFile(root, 'docs/stale.en.md', guideEn().replace('guide.md', 'stale.md'))
    assert.equal(runGate(root, '--write', 'docs/stale.md').status, 0)
    writeFixtureFile(root, 'docs/stale.md', guideZh('这是被改过的第一段。').replace('guide.en.md', 'stale.en.md'))

    writeFixtureFile(root, 'docs/missing.md', guideZh().replace('guide.en.md', 'missing.en.md'))

    const list = runGate(root, '--list')
    assert.equal(list.status, 0, list.stderr)
    assert.match(list.stdout, /^out-of-sync\s+docs\/stale\.md$/m)
    assert.match(list.stdout, /^missing\s+docs\/missing\.md/m)
    assert.match(list.stdout, /^ok\s+docs\/ok\.md$/m)
    assert.match(list.stdout, /1 ok, 1 out-of-sync, 1 missing/)
  })
})

test('line-ending normalization keeps the recorded hashes stable', () => {
  withFixture('crlf', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    assert.equal(runGate(root, '--write', 'docs/guide.md').status, 0)

    for (const file of ['docs/guide.md', 'docs/guide.en.md', 'docs/guide.i18n.yaml']) {
      const absolute = join(root, file)
      writeFileSync(absolute, readFileSync(absolute, 'utf8').replace(/\n/g, '\r\n'))
    }
    const check = runGate(root)
    assert.equal(check.status, 0, check.stderr)
  })
})

test('an absent include root is an empty corpus, not a failure', () => {
  withFixture('empty', DEFAULT_MANIFEST, root => {
    const check = runGate(root)
    assert.equal(check.status, 0, check.stderr)
    assert.match(check.stdout, /0 documents in scope/)

    const list = runGate(root, '--list')
    assert.equal(list.status, 0, list.stderr)
    assert.match(list.stdout, /0 ok, 0 out-of-sync, 0 missing \(of 0 in scope\)/)
  })
})

test('a long mixed page exempts its switcher and reports no findings', () => {
  withFixture('mixed-pass', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    writeFixtureFile(root, 'docs/mixed.md', mixedZh())
    writeFixtureFile(root, 'docs/mixed.en.md', mixedEn())
    writeFixtureFile(root, 'assets/spec.md', '# 规格\n\n不计入配对范围。\n')

    const write = runGate(root, '--write', '--all')
    assert.equal(write.status, 0, write.stderr)

    const check = runGate(root)
    assert.equal(check.status, 0, `expected no findings, got:\n${check.stderr}`)
    assert.doesNotMatch(check.stderr, /LINK_LOCALE/)
    assert.match(check.stdout, /2 pair\(s\) checked.*all consistent/)
  })
})

test('a wrong-locale content link is reported at its true line, not the switcher', () => {
  withFixture('mixed-link-line', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())
    writeFixtureFile(root, 'docs/mixed.md', mixedZh())
    writeFixtureFile(root, 'docs/mixed.en.md', mixedEn())
    writeFixtureFile(root, 'assets/spec.md', '# 规格\n\n不计入配对范围。\n')
    assert.equal(runGate(root, '--write', '--all').status, 0)

    // Break only the bullet-list content link; the switcher keeps pointing at
    // `mixed.md`, so any finding at line 3 means the exemption regressed.
    const broken = mixedEn().replace('- Guide entry: [this guide](guide.en.md).', '- Guide entry: [this guide](guide.md).')
    writeFixtureFile(root, 'docs/mixed.en.md', broken)

    const result = runGate(root)
    assertFinding(result, 'LINK_LOCALE')
    const expected = lineOf(broken, 'Guide entry: [this guide](guide.md)')
    assert.match(result.stderr, new RegExp(`pair: docs/mixed\\.en\\.md  LINK_LOCALE  line ${expected}: target "guide\\.md"`))
    assert.equal((result.stderr.match(/LINK_LOCALE/g) ?? []).length, 1, `exactly one LINK_LOCALE expected:\n${result.stderr}`)
    assert.doesNotMatch(result.stderr, /line 3:/)
  })
})

test('unknown flags and unknown pairs are refused with exit 2', () => {
  withFixture('refusal', DEFAULT_MANIFEST, root => {
    writeFixtureFile(root, 'docs/guide.md', guideZh())
    writeFixtureFile(root, 'docs/guide.en.md', guideEn())

    const unknownFlag = runGate(root, '--bogus')
    assert.equal(unknownFlag.status, 2, unknownFlag.stderr)
    assert.match(unknownFlag.stderr, /unknown flag/)

    const unknownPair = runGate(root, '--write', 'docs/nope.md')
    assert.equal(unknownPair.status, 2, unknownPair.stderr)
    assert.match(unknownPair.stderr, /names no pair on disk/)
  })
})
