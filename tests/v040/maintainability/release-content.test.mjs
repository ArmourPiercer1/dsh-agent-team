/* v040-scenarios
[{"group":"maintainability","product":"shared","host":"none","backend":"none","owner":"R6.2","variant":"release-content","evidence":["test:pass"],"tests":[
  ["v040-release-content-1","R6.2 verifies an explicit Git commit without reading the working tree","Verifies the selected commit while the checkout changes without disclosing absolute paths."],
  ["v040-release-content-2","R6.2 rejects extra, missing, swapped and manifest-drifted release content","Each file and runtime field is bound to the intended product. Omitted UI entrypoints and swapped bytes fail verification."],
  ["v040-release-content-3","R6.2 rejects a committed symlink blob at a release entry","A tracked link cannot substitute for a regular release entry."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { newHome } from '../support/home.mjs'
import { verifyReleaseTree } from '../../../scripts/v040/release-content.mjs'

const encode = value => JSON.stringify(value, null, 2) + '\n'

async function put(root, files) {
  for (const [name, data] of Object.entries(files)) {
    const file = join(root, ...name.split('/'))
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, data)
  }
}

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function commit(repo, message) {
  git(repo, 'add', '-A')
  git(repo, 'commit', '-qm', message)
  return git(repo, 'rev-parse', 'HEAD').trim()
}

async function fixture() {
  const home = await newHome('release-content')
  const repo = join(home, 'repo')
  const builds = join(home, 'build')
  await mkdir(repo, { recursive: true })
  const teamManifest = {
    name: 'dsh-agent-team',
    version: '0.4.0',
    type: 'module',
    exports: { '.': './dist/index.mjs', './package.json': './package.json', './client': './dist/client.js' },
    dsh: {
      bundle: { patch: './dist/cordis.patch.yml' },
      client: { platform: 'web', immediately: true, inject: ['@deepseek-ai/dsh-client-ui-conversation'] },
    },
    peerDependencies: { react: '^19.0.0' },
  }
  const guardManifest = {
    name: 'dsh-session-guard',
    version: '0.4.0',
    type: 'module',
    exports: { ...teamManifest.exports },
    dsh: structuredClone(teamManifest.dsh),
  }
  const teamDist = {
    'dist/index.mjs': 'export const apply = () => {}\n',
    'dist/client.js': 'window.__teamFixture = true\n',
    'dist/cordis.patch.yml': '[{"insert":[{"id":"dsh-agent-team","name":"dsh-agent-team"}]}]\n',
  }
  const guardDist = {
    'dist/client.js': 'window.__guardFixture = true\n',
    'dist/index.mjs': 'export const apply = () => {}\n',
    'dist/cordis.patch.yml': '[{"insert":[{"id":"dsh-session-guard","name":"dsh-session-guard"}]}]\n',
  }
  const teamBuild = join(builds, 'team')
  const guardBuild = join(builds, 'guard')
  await put(teamBuild, { 'package.json': encode(teamManifest), ...teamDist })
  await put(guardBuild, { 'package.json': encode(guardManifest), ...guardDist })
  const source = manifest => encode({ ...manifest, scripts: { test: 'fixture' }, devDependencies: { fixture: '1.0.0' } })
  const guardSource = Object.fromEntries(Object.entries(guardDist).map(([name, data]) => ['packages/session-guard/' + name, data]))
  await put(repo, {
    'package.json': source(teamManifest), ...teamDist,
    'packages/session-guard/package.json': source(guardManifest), ...guardSource,
  })
  git(repo, 'init', '-q')
  git(repo, 'config', 'user.name', 'Fixture')
  git(repo, 'config', 'user.email', 'test@example.invalid')
  git(repo, 'config', 'commit.gpgsign', 'false')
  const oid = commit(repo, 'release fixture')
  return { repo, oid, teamBuild, guardBuild }
}

test('R6.2 verifies an explicit Git commit without reading the working tree', async () => {
  const built = await fixture()
  const builds = { team: built.teamBuild, guard: built.guardBuild }
  const first = await verifyReleaseTree(built.repo, built.oid, builds)
  assert.equal(first.schema, 'dsh-release-tree/v1')
  assert.equal(first.commit, built.oid)
  assert.equal(first.products.team.name, 'dsh-agent-team')
  assert.equal(first.products.guard.name, 'dsh-session-guard')
  assert.match(first.digest, /^[0-9a-f]{64}$/)
  assert(!JSON.stringify(first).includes(built.repo))
  assert.deepEqual(await verifyReleaseTree(built.repo, built.oid, builds), first)
  await writeFile(join(built.repo, 'dist/index.mjs'), '// mutable worktree\n')
  assert.deepEqual(await verifyReleaseTree(built.repo, built.oid, builds), first)
  const newer = await commit(built.repo, 'newer commit')
  assert.notEqual(newer, built.oid)
  assert.deepEqual(await verifyReleaseTree(built.repo, built.oid, builds), first)
  await assert.rejects(verifyReleaseTree(built.repo, newer, builds), /content differs at dist\/index\.mjs/)
})

test('R6.2 rejects extra, missing, swapped and manifest-drifted release content', async () => {
  let built
  const editManifest = async change => {
    const manifestPath = join(built.repo, 'package.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    change(manifest)
    await writeFile(manifestPath, encode(manifest))
  }
  const cases = [
    ['extra', async () => writeFile(join(built.repo, 'packages/session-guard/dist/extra.mjs'), 'extra\n'), /file set differs/],
    ['missing', async () => rm(join(built.repo, 'dist/client.js')), /file set differs/],
    ['disabled UI', () => editManifest(manifest => { delete manifest.exports['./client']; delete manifest.dsh.client }), /client/],
    ['swap', async () => {
      const entryPath = join(built.repo, 'dist/index.mjs')
      const clientPath = join(built.repo, 'dist/client.js')
      const entry = await readFile(entryPath)
      const client = await readFile(clientPath)
      await writeFile(entryPath, client)
      await writeFile(clientPath, entry)
    }, /content differs/],
    ['identity', async () => editManifest(manifest => { manifest.name = 'other-team' }), /wrong package identity/],
    ['version', async () => editManifest(manifest => { manifest.version = '0.4.1' }), /runtime manifest differs/],
    ['dsh', async () => editManifest(manifest => { manifest.dsh.bundle.patch = './dist/other.yml' }), /invalid dsh\.bundle/],
  ]
  for (const [label, mutate, pattern] of cases) {
    built = await fixture()
    const builds = { team: built.teamBuild, guard: built.guardBuild }
    await mutate()
    const oid = await commit(built.repo, label)
    await assert.rejects(verifyReleaseTree(built.repo, oid, builds), pattern, label)
  }
})

test('R6.2 rejects a committed symlink blob at a release entry', async () => {
  const built = await fixture()
  const target = '../packages/session-guard/dist/index.mjs'
  const blob = execFileSync('git', ['-C', built.repo, 'hash-object', '-w', '--stdin'], {
    input: target, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  }).trim()
  git(built.repo, 'update-index', '--add', '--cacheinfo', `120000,${blob},dist/index.mjs`)
  git(built.repo, 'commit', '-qm', 'symlink entry')
  const oid = git(built.repo, 'rev-parse', 'HEAD').trim()
  await assert.rejects(
    verifyReleaseTree(built.repo, oid, { team: built.teamBuild, guard: built.guardBuild }),
    /non-regular Git entry dist\/index\.mjs/,
  )
})
