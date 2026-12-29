import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { mkdir, readFile, readdir, rename, symlink, writeFile } from 'node:fs/promises'
import { join, dirname, basename } from 'node:path'
import { parse } from 'yaml'
import { resolveScope, repository, branch, trustedBase } from '../../../scripts/v040/scope.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { domainCases, policyCases, legacyPaths } from '../cases/policy.mjs'
import { createDomainCase, treeDigest, treeInventory } from '../fixtures/domains.mjs'

test('scope follows the actual PR target and pre-push ref, never a head label', () => {
  const repo = { full_name: repository }
  const event = (ref, head = branch) => ({
    repository: repo, pull_request: { base: { ref, repo, sha: 'trusted' }, head: { ref: head, sha: 'forged' } },
  })
  for (const ref of ['master', 'stable', 'unknown', 'other/' + branch]) {
    assert.equal(resolveScope('.', 'pull_request', event(ref)).line, 'maintenance')
  }
  assert.equal(trustedBase('pull_request', event(branch, 'external')), 'trusted')
  assert.equal(trustedBase('pull_request', { ...event(branch), repository: { full_name: 'other/tree' } }), undefined)
  const push = { repository: repo, ref: 'refs/heads/' + branch, before: 'target', after: 'untrusted' }
  assert.equal(trustedBase('push', push), 'target')
  for (const flag of ['created', 'deleted', 'forced']) assert.equal(trustedBase('push', { ...push, [flag]: true }), undefined)
})

test('home isolation rejects any preexisting foreign directory, symlinks and descendant paths', async () => {
  const a = await newHome('test')
  const b = await newHome('test')
  assert.notEqual(a, b)
  assert.equal(await requireHome(a), a)
  const sub = join(a, '.dsh-test-v040-test-aaaaaaaa-rc31')
  await mkdir(sub)
  const alias = join(dirname(a), a.split('/').at(-1).replace('-test-v040-', '-test-v040-alias-'))
  await symlink(b, alias)
  for (const value of [undefined, '', dirname(a), process.cwd(), sub, alias]) {
    await assert.rejects(requireHome(value))
  }
  await assert.rejects(newHome('../..'))
  const foreign = join(dirname(a), '.dsh-test-v040-foreign-' + basename(a).split('-').at(-2) + '-rc31')
  await mkdir(foreign, { mode: 0o700 })
  await assert.rejects(requireHome(foreign))
  await assert.rejects(createDomainCase(foreign, 'empty'))
  assert.deepEqual(await readdir(foreign), [])
  const old = a + '.previous'
  await rename(a, old)
  await mkdir(a, { mode: 0o700 })
  await assert.rejects(requireHome(a))
})

test('new inputs include two independent subject and tool decisions on the very same path', async () => {
  const raw = await readFile(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
  assert.match(raw, /^---\n[\s\S]+\n---\n$/)
  const blueprint = parse(raw.slice(4, -4))
  assert.equal(blueprint.schemaVersion, 7)
  assert.deepEqual(blueprint.members.map(x => x.templateId), ['researcher', 'operator'])
  assert.deepEqual(blueprint.memberIoCeilings.map(x => x.toolRestrictions[0].name), ['bash', 'grep'])
  assert.deepEqual(policyCases.map(x => x.subject), ['researcher', 'operator'])
  for (const [i, group] of policyCases.entries()) {
    const { tools, expected } = group
    const [search, fetch] = i === 0 ? ['allow', 'deny'] : ['deny', 'allow']
    assert.deepEqual(tools.grep.read, i === 0 ? { allow: ['src'], deny: ['src/.secret'] } : { deny: ['src'] })
    assert.deepEqual(tools.bash.read, i === 0 ? { deny: ['src'] } : { allow: ['src'] })
    assert.deepEqual(tools.bash.write, { allow: ['build'] })
    assert.deepEqual(tools.read.read, { allow: ['src', 'docs'], deny: ['src/.secret'], ask: ['docs/review'] })
    assert.equal(tools.web_search.web, search)
    assert.equal(tools.web_fetch.web, fetch)
    assert.deepEqual(expected.filter(row => !['grep', 'bash'].includes(row.tool) || row.target !== 'src/file.txt'), [
      { tool: 'read', effect: 'read', target: 'src/file.txt', want: 'allow' },
      { tool: 'read', effect: 'read', target: 'src/.secret', want: 'deny' },
      { tool: 'read', effect: 'read', target: 'docs/review/notes.txt', want: 'ask' },
      { tool: 'bash', effect: 'write', target: 'build/result.txt', want: 'allow' },
      { tool: 'bash', effect: 'read', target: 'build/result.txt', want: 'deny' },
      { tool: 'web_search', effect: 'web', want: search },
      { tool: 'web_fetch', effect: 'web', want: fetch },
    ])
    for (const tool of ['grep', 'bash']) {
      const rows = group.expected.filter(row => row.tool === tool && row.effect === 'read' && row.target === 'src/file.txt')
      assert.equal(rows.length, 1)
      assert.equal(rows[0].want, (tool === 'grep') === (i === 0) ? 'allow' : 'deny')
    }
  }
})

test('domain fixtures are reproducible, include old data without a stamp, and preserve existing content', async () => {
  const expected = ['absent', 'empty', 'legacy-directory', 'legacy-file', 'legacy-state', 'unknown',
    'mixed', 'partial-marker', 'partial-db', 'interrupted', 'symlink']
  assert.deepEqual([...domainCases].sort(), expected.sort())
  assert.deepEqual([...legacyPaths].sort(), ['storages/team_domain', 'storages/team_domain.json', 'team-state'])
  const inventory = JSON.parse(await readFile(new URL('./domain-snapshots.json', import.meta.url), 'utf8'))
  const digests = new Set()
  for (const kind of domainCases) {
    const home = await newHome('domain')
    await createDomainCase(home, kind)
    const before = await treeDigest(home)
    assert.deepEqual(inventory[kind], { entries: await treeInventory(home), sha256: before }, kind)
    digests.add(before)
    if (kind === 'absent') assert.deepEqual(await readdir(home), [])
    else await assert.rejects(createDomainCase(home, 'empty'))
    assert.equal(await treeDigest(home), before)
  }
  assert.equal(digests.size, expected.length)
})

test('digest binds bytes and names but never reads through a link', async () => {
  const home = await newHome('digest')
  const other = await newHome('other')
  const file = join(other, 'outside')
  const link = join(home, 'alias')
  await symlink(other, link)
  await assert.rejects(createDomainCase(link, 'empty'))
  const before = await treeDigest(home)
  await writeFile(file, 'value')
  assert.equal(await treeDigest(home), before)
  await writeFile(join(home, 'inside'), 'value')
  const changed = await treeDigest(home)
  assert.notEqual(before, changed)
  await writeFile(join(home, 'inside'), 'other')
  assert.notEqual(changed, await treeDigest(home))
})

test('a counterfeit distribution with a matching package version cannot produce a baseline', async () => {
  const root = await newHome('counterfeit')
  const target = join(root, 'packages/runtime/dist/packages/runtime/team-services/src')
  await mkdir(target, { recursive: true })
  await writeFile(join(root, 'package.json'), JSON.stringify({ version: '0.3.6', type: 'module' }))
  await writeFile(join(target, 'fs.js'), 'export const createMemberFsGuard = () => async () => {}')
  const result = spawnSync(process.execPath, ['tests/v040/baseline/measure.mjs', '--baseline-root', root],
    { encoding: 'utf8', env: { ...process.env, DSH_HOME: root } })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /expected a clean, dedicated checkout/)
  assert.equal(result.stdout, '')
  assert.deepEqual((await readdir(root)).sort(), ['package.json', 'packages'])
})

test('invocation outside the test checkout cannot create homes there', async () => {
  const other = await newHome('other')
  const tests = join(other, 'tests')
  await mkdir(tests)
  const result = spawnSync(process.execPath, [
    '--input-type=module', '-e',
    'import {newHome} from ' + JSON.stringify(new URL('../support/home.mjs', import.meta.url).href) + '; await newHome("outside")',
  ], { cwd: other, encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /run from the test repository root/)
  assert.deepEqual(await readdir(tests), [])
})
