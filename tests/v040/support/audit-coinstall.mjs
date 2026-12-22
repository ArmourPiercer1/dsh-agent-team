import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyReleaseTree } from '../../../scripts/v040/release-content.mjs'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { RELEASE_JUDGMENT_SCHEMA, verifyReleaseJudgment } from '../../../scripts/v040/release-judgment.mjs'
const sha = value => createHash('sha256').update(value).digest('hex')
const HEX = /^[a-f0-9]{64}$/
const FILE = 'tests/v040/packaging/coinstall.test.mjs'
const COMMAND = 'node --test --test-timeout=150000 --test-reporter=tap ' + FILE
const MANIFESTS = { team: 'package.json', guard: 'packages/session-guard/package.json' }
const git = (...args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], { encoding: 'utf8', maxBuffer: 16 << 20 }).trim()
const byPath = (left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0
export const evidenceDigest = files => sha(JSON.stringify([...files].sort(byPath).map(({ path, digest }) => [path, digest])))
export function parseTap(output) {
  assert.equal(typeof output, 'string', 'TAP output must be text')
  const counts = new Map(), hashes = new Map()
  let plan, top = 0, passed = 0, yaml = null
  for (const line of output.replaceAll('\r\n', '\n').split('\n')) {
    const indent = line.length - line.trimStart().length, text = line.trimStart()
    if (yaml !== null) {
      if (indent === yaml && (text === '...' || text === '---')) yaml = null
      continue
    }
    if (indent > 0 && text === '---') { yaml = indent; continue }
    const result = /^(not )?ok(?:\s|$)/.exec(text)
    if (result) {
      if (result[1] || /#\s*(?:skip|todo)\b/i.test(text)) throw Error('TAP test was not a plain pass')
      if (indent === 0 && (++top !== 1 || !/^ok 1(?:\s|$)/.test(text))) throw Error('invalid top-level TAP result')
      passed++
      continue
    }
    if (indent > 0) continue
    if (text.startsWith('Bail out!')) throw Error('TAP bail out')
    const planned = /^1\.\.(\d+)$/.exec(text)
    if (planned) {
      if (plan !== undefined) throw Error('duplicate TAP plan')
      plan = Number(planned[1]); continue
    }
    const count = /^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$/.exec(text)
    if (count) {
      if (counts.has(count[1])) throw Error('duplicate TAP summary')
      counts.set(count[1], Number(count[2])); continue
    }
    if (/sha-256/i.test(text)) {
      const digest = /^# (guard|team) SHA-256 ([a-f0-9]{64})$/.exec(text)
      if (!digest || hashes.has(digest[1])) throw Error('invalid or duplicate package digest')
      hashes.set(digest[1], digest[2])
    }
  }
  const keys = ['tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo']
  if (keys.some(key => !counts.has(key))) throw Error('missing TAP summary')
  if (['fail', 'cancelled', 'skipped', 'todo'].some(key => counts.get(key))) throw Error('TAP reports a non-passing result')
  if (yaml !== null || counts.get('tests') !== 1 || counts.get('suites') !== 0 || plan !== 1 || top !== 1 || passed !== counts.get('tests') + counts.get('suites') || counts.get('tests') < 1 ||
      counts.get('pass') !== counts.get('tests') || hashes.size !== 2) throw Error('incomplete TAP evidence')
  return { guard: hashes.get('guard'), team: hashes.get('team') }
}
export function verifyTap(output, digests) {
  assert.match(digests?.guard ?? '', HEX, 'invalid guard digest')
  assert.match(digests?.team ?? '', HEX, 'invalid team digest')
  const found = parseTap(output)
  assert.deepEqual(found, { guard: digests.guard, team: digests.team }, 'package digest mismatch')
  return found
}
const installation = ['tests/v040/packaging/install-rc31.mjs', '--host', 'rc31', '--verify-git']
export function verifyInstall(output, commit, digests, release) {
  const result = JSON.parse(output.trim().split('\n').at(-1))
  assert.deepEqual(result, { installs: 6, profiles: 4, ...digests, git: commit, content: release },
    'CLI installation belongs to a different commit or distribution')
}

function runProbe(cwd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    const stdout = [], stderr = []
    child.stdout.on('data', chunk => stdout.push(chunk))
    child.stderr.on('data', chunk => stderr.push(chunk))
    child.once('error', reject)
    child.once('close', (code, signal) => resolve({ code, signal, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr) }))
  })
}
async function put(out, path, data) {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(data)
  await writeFile(join(out, path), body, { flag: 'wx', mode: 0o600 })
  return { path, digest: sha(body) }
}
export async function auditCoInstall(input, trustedIdentity) {
  const { commit, attempt, authors } = input
  const verifier = trustedIdentity
  assert.match(commit ?? '', /^[a-f0-9]{40}$/, 'full candidate commit required')
  assert.match(attempt ?? '', /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/, 'invalid attempt id')
  assert(Array.isArray(authors) && authors.length && authors.every(author => typeof author === 'string' && author.trim()), 'authors required')
  assert(typeof verifier === 'string' && verifier.trim() && !authors.includes(verifier), 'trusted verifier identity required')
  const root = await realpath(process.cwd())
  assert.equal(await realpath(git('rev-parse', '--show-toplevel')), root, 'run from candidate root')
  assert.equal(git('rev-parse', 'HEAD'), commit, 'candidate commit mismatch')
  const status = ['status', '--porcelain=v1', '--untracked-files=all']
  assert.equal(git(...status), '', 'candidate checkout is not clean')
  const tracked = new Set(git('ls-tree', '-r', '--name-only', '-z', commit).split('\0').filter(Boolean))
  const results = join(root, '.artifacts', 'v040', 'results')
  await mkdir(results, { recursive: true, mode: 0o700 })
  assert.equal(await realpath(results), results, 'result directory redirects')
  const out = join(results, attempt + '-coinstall')
  await mkdir(out, { mode: 0o700 })
  const buildsDir = join(out, 'builds')
  await mkdir(buildsDir, { mode: 0o700 })
  const challenge = randomBytes(32).toString('hex'), builds = {}
  for (const product of ['team', 'guard']) {
    const built = await buildProduct(product, buildsDir)
    assert.equal(built.environment.commit, commit, 'build context commit mismatch')
    for (const path of [...built.inputs, ...built.nativeInputs, MANIFESTS[product]]) {
      if (!path.startsWith('node_modules/')) assert(tracked.has(path), 'uncommitted build input ' + path)
    }
    assert.match(built.hash, HEX, 'invalid build digest')
    builds[product] = built
  }
  const digests = { team: builds.team.hash, guard: builds.guard.hash }
  assert.notEqual(digests.team, digests.guard, 'package digests must differ')
  const release = await verifyReleaseTree(root, commit, { team: builds.team.root, guard: builds.guard.root })
  const buildRecord = await put(out, 'builds.json', JSON.stringify({ challenge, commit, digests, release: release.digest }, null, 2) + '\n')
  // Both host probes own their own home under the subject. Compare their
  // results to the independent build from the trusted checkout.
  const cli = await runProbe(root, installation)
  const cliRecord = await put(out, 'install.log', cli.stdout)
  assert.equal(cli.signal, null, 'installation terminated by signal')
  assert.equal(cli.code, 0, 'Git installation failed with ' + cli.code)
  verifyInstall(cli.stdout.toString('utf8'), commit, digests, release.digest)
  const child = await runProbe(root, ['--test', '--test-timeout=150000', '--test-reporter=tap', FILE])
  const raw = await put(out, 'coinstall.tap', child.stdout)
  const files = [buildRecord, cliRecord, raw]
  if (child.stderr.length) files.push(await put(out, 'coinstall.stderr', child.stderr))
  assert.equal(child.signal, null, 'coinstall test terminated by signal')
  assert.equal(child.code, 0, 'coinstall test exited with ' + child.code)
  verifyTap(child.stdout.toString('utf8'), digests)
  // Reinstall in an already-running rc.1 Web host, then boot the same profile again.
  const reload = 'tests/v040/release/reload.mjs'
  const web = await runProbe(root, [reload])
  files.push(await put(out, 'reload.log', web.stdout))
  assert.equal(web.signal, null, 'reload terminated by signal')
  assert.equal(web.code, 0, 'reload failed. Reproduce with node ' + reload)
  assert.equal(web.stdout.toString('utf8').trim().split('\n').at(-1),
    'rc31 hot reload and cold restart passed for ' + digests.team, 'reload tested a different package')
  assert.equal(git(...status), '', 'candidate checkout changed during audit')
  assert.equal(git('rev-parse', 'HEAD'), commit, 'HEAD changed during audit')
  const statement = {
    schema: RELEASE_JUDGMENT_SCHEMA, challenge, commit, digests, authors: [...authors], verifier,
    commands: ['node ' + installation.join(' '), COMMAND, 'node ' + reload], evidence: { digest: evidenceDigest(files), files }, verdict: 'pass',
  }
  verifyReleaseJudgment(statement, { challenge, commit, digests }, out)
  await put(out, 'judgment.json', JSON.stringify(statement, null, 2) + '\n')
  return statement
}
