/* v040-scenarios
[
  {
    "group": "maintainability",
    "product": "shared",
    "host": "none",
    "backend": "none",
    "owner": "R6.2",
    "variant": "guides",
    "evidence": ["test:pass"],
    "tests": [
      ["guides-links", "local guide links resolve to existing repository files", "missing targets fail", "non-files fail", "escaping paths fail"],
      ["guides-bilingual", "bilingual entry guides link to each other", "both directions of each pair are checked", "a missing return link fails"],
      ["guides-install", "install guide names the host version and both product names", "a missing version fails", "a missing product fails"],
      ["guides-migration", "user guides explicitly warn that old data is not migrated", "a bare migration claim fails", "explicit notices pass"]
    ]
  }
]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const FILES = [
  'README.md',
  'AGENTS.md',
  'docs/INSTALL.md',
  'docs/architecture.md',
  'docs/STATUS.md',
  'docs/ROUTER_RULES.md',
  'docs/TEST_METHODS.md',
  'docs/architecture.en.md',
  'docs/INSTALL.en.md',
  'docs/developer/host-support.md',
  'docs/developer/v040-918.md',
  'docs/developer/v040-iteration.md',
  'docs/user/team.md',
  'docs/user/team.en.md',
  'docs/user/index.md',
  'docs/user/index.en.md',
  'docs/developer/v040.md',
  'docs/developer/v040.en.md',
]
const PAIRS = [
  ['docs/INSTALL.md', 'docs/INSTALL.en.md'],
  ['docs/user/team.md', 'docs/user/team.en.md'],
  ['docs/architecture.md', 'docs/architecture.en.md'],
  ['docs/user/index.md', 'docs/user/index.en.md'],
  ['docs/developer/v040.md', 'docs/developer/v040.en.md'],
]

function localLinks(markdown) {
  const text = markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/`+[^`\n]*`+/g, '')
  const links = []
  const inline = /!?\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g
  for (const match of text.matchAll(inline)) links.push(match[1] ?? match[2])
  const reference = /^ {0,3}\[[^\]]+\]:\s*(?:<([^>\n]+)>|(\S+))/gm
  for (const match of text.matchAll(reference)) links.push(match[1] ?? match[2])
  return [...new Set(links.filter(raw => !/^(?:[a-z][a-z\d+.-]*:|\/\/|[#?])/i.test(raw)))]
}

function locate(root, file, raw) {
  let target
  try {
    target = decodeURIComponent(raw.replace(/[?#].*$/, ''))
  } catch {
    return { error: 'invalid URL escape' }
  }
  const full = target.startsWith('/') ? resolve(root, '.' + target) : resolve(root, dirname(file), target)
  const rel = relative(root, full)
  if (rel.startsWith('..') || isAbsolute(rel)) return { error: 'escapes repository' }
  return { path: full }
}

async function linkProblems(root, docs) {
  const problems = []
  for (const [file, markdown] of Object.entries(docs)) {
    for (const raw of localLinks(markdown)) {
      const found = locate(root, file, raw)
      if (!found.path) {
        problems.push(`${file}: ${raw}: ${found.error}`)
        continue
      }
      try {
        const info = await stat(found.path)
        if (!info.isFile()) problems.push(`${file}: ${raw}: not a file`)
      } catch {
        problems.push(`${file}: ${raw}: missing target`)
      }
    }
  }
  return problems
}

async function readDocs(root, files = FILES) {
  const entries = await Promise.all(
    files.map(async file => [file, await readFile(resolve(root, file), 'utf8')]),
  )
  return Object.fromEntries(entries)
}

test('local guide links resolve to existing repository files', async () => {
  const docs = await readDocs(ROOT)
  assert.deepEqual(await linkProblems(ROOT, docs), [])
  assert.deepEqual(await linkProblems(ROOT, { 'docs/check.md': '[ok](../README.md#top)' }), [])
  const faults = await linkProblems(ROOT, {
    'docs/check.md': '[missing](./r62-absent.md)\n[outside](../../outside.md)\n[dir](./user)',
  })
  assert.equal(faults.length, 3)
  assert.match(faults.join('\n'), /missing target/)
  assert.match(faults.join('\n'), /escapes repository/)
  assert.match(faults.join('\n'), /not a file/)
})

function linksTo(root, from, markdown, to) {
  const goal = resolve(root, to)
  return localLinks(markdown).some(raw => locate(root, from, raw).path === goal)
}

test('bilingual entry guides link to each other', async () => {
  const docs = await readDocs(ROOT, PAIRS.flat())
  for (const [zh, en] of PAIRS) {
    assert.equal(linksTo(ROOT, zh, docs[zh], en), true, `${zh} must link to ${en}`)
    assert.equal(linksTo(ROOT, en, docs[en], zh), true, `${en} must link to ${zh}`)
  }
  assert.equal(linksTo(ROOT, 'docs/user/index.md', '[English](index.en.md)', 'docs/user/index.en.md'), true)
  assert.equal(linksTo(ROOT, 'docs/user/index.en.md', '# User guide', 'docs/user/index.md'), false)
})

const PRODUCTS = [
  ['Agent Team', /(?:\bAgent[ -]Team\b|\bdsh-agent-team\b)/i],
  ['Session Guard', /(?:\bSession[ -]Guard\b|\bdsh-session-guard\b)/i],
]

function installIssues(text) {
  const issues = []
  const hosts = [
    ...text.matchAll(
      /(?:\bDSH\b|DeepSeek Harness|宿主|\bhost\b)[^\n]{0,80}\bv?(0\.\d+\.\d+(?:-[0-9a-z.-]+)?)\b/gi,
    ),
  ].map(match => match[1])
  if (!hosts.includes('0.3.0-rc.1')) issues.push('host version')
  for (const [name, pattern] of PRODUCTS) if (!pattern.test(text)) issues.push(name)
  return issues
}

test('install guide names the host version and both product names', async () => {
  for (const install of Object.values(await readDocs(ROOT, ['docs/INSTALL.md', 'docs/INSTALL.en.md']))) {
    assert.deepEqual(installIssues(install), [])
  }
  const valid = 'Host: DSH 0.3.0-rc.1\nProducts: Agent Team, Session Guard'
  assert.deepEqual(installIssues(valid), [])
  assert.deepEqual(installIssues('Products: Agent Team, Session Guard'), ['host version'])
  assert.deepEqual(installIssues('DSH 0.3.0-rc.1\nAgent Team'), ['Session Guard'])
})

function warnsNoMigration(text) {
  return /(?:不支持迁移旧版团队和会话|旧版团队、会话和授权不迁移|old teams,? sessions and grants are not migrated|old teams and sessions are not migrated)/i.test(
    text,
  )
}

test('user guides explicitly warn that old data is not migrated', async () => {
  const docs = await readDocs(ROOT, [
    'docs/user/index.md',
    'docs/user/index.en.md',
    'docs/INSTALL.md',
    'docs/INSTALL.en.md',
  ])
  for (const file of Object.keys(docs))
    assert.equal(warnsNoMigration(docs[file]), true, `${file} must state that migration is unsupported`)
  assert.equal(warnsNoMigration('旧数据会自动迁移到新版。'), false)
  assert.equal(warnsNoMigration('Old data will be migrated to the new version.'), false)
  assert.equal(warnsNoMigration('新版不支持迁移旧版团队和会话。'), true)
  assert.equal(warnsNoMigration('Old teams and sessions are not migrated.'), true)
})
