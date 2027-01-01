import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { trialVersion } from './release-version.mjs'

// A long-lived rc.1 Web process may still resolve the old root export.
export const reloadEntry = 'packages/client/composition-shim/index.js'
export const forwarder = "export * from '../../../dist/index.mjs'\n"

const PRODUCTS = Object.freeze({
  team: { name: 'dsh-agent-team', prefix: '' },
  guard: { name: 'dsh-session-guard', prefix: 'packages/session-guard/' },
})
const RUNTIME_FIELDS = Object.freeze([
  'name', 'version', 'files', 'type', 'main', 'module', 'browser', 'exports', 'imports', 'bin', 'dependencies',
  'peerDependencies', 'peerDependenciesMeta', 'optionalDependencies', 'bundledDependencies',
  'bundleDependencies', 'engines', 'os', 'cpu', 'libc', 'dsh',
])
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const SCHEMA = 'dsh-release-tree/v1'
const GIT_ENV = Object.freeze({
  PATH: process.env.PATH ?? '', ...(process.env.HOME && { HOME: process.env.HOME }),
  ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
  LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1',
})

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (isObject(value)) return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
  return JSON.stringify(value)
}

function runGit(args, bytes = false) {
  try {
    const output = execFileSync('git', args, { env: GIT_ENV, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    return bytes ? output : output.toString('utf8')
  } catch (error) {
    throw Error('git failed: ' + (error.stderr?.toString('utf8').trim() || error.message))
  }
}
const gitText = args => runGit(args).trim()
const gitBytes = args => runGit(args, true)

async function repoInfo(root) {
  assert(typeof root === 'string' && root.length > 0, 'checkout root is required')
  const actual = await realpath(resolve(root))
  assert((await lstat(actual)).isDirectory(), 'checkout root must be a directory')
  assert.equal(await realpath(gitText(['-C', actual, 'rev-parse', '--show-toplevel'])), actual, 'checkout root must be repository root')
  return gitText(['-C', actual, 'rev-parse', '--absolute-git-dir'])
}

function resolveCommit(gitDir, commit) {
  assert(typeof commit === 'string' && /^[0-9a-f]{7,64}$/i.test(commit), 'commit must be an explicit hexadecimal object id')
  const oid = gitText(['--git-dir=' + gitDir, 'rev-parse', '--verify', '--end-of-options', commit.toLowerCase() + '^{commit}'])
  assert.match(oid, /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/, 'commit did not resolve to an exact object id')
  assert.equal(gitText(['--git-dir=' + gitDir, 'cat-file', '-t', oid]), 'commit', 'object is not a commit')
  return oid
}

function decodeUtf8(bytes, label) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { throw Error(label + ' is not UTF-8') }
}

function treeEntries(gitDir, commit, paths, recursive = false) {
  const args = ['--git-dir=' + gitDir, 'ls-tree', '-z', '--full-tree', ...(recursive ? ['-r'] : []), commit, '--', ...paths]
  const text = decodeUtf8(gitBytes(args), 'Git tree')
  return text.split('\0').filter(Boolean).map(record => {
    const tab = record.indexOf('\t')
    const fields = tab > 0 ? record.slice(0, tab).split(' ') : []
    assert.equal(fields.length, 3, 'invalid git ls-tree record')
    return { mode: fields[0], type: fields[1], oid: fields[2], path: record.slice(tab + 1) }
  })
}

function exactEntry(gitDir, commit, path) {
  const rows = treeEntries(gitDir, commit, [path])
  assert.equal(rows.length, 1, 'missing Git entry ' + path)
  assert.equal(rows[0].path, path, 'unexpected Git path ' + rows[0].path)
  return rows[0]
}
function expectTree(gitDir, commit, path) {
  const entry = exactEntry(gitDir, commit, path)
  assert(entry.mode === '040000' && entry.type === 'tree', 'non-tree Git path ' + path)
}
function expectBlob(gitDir, commit, path) {
  const entry = exactEntry(gitDir, commit, path)
  assert(['100644', '100755'].includes(entry.mode) && entry.type === 'blob', 'non-regular Git entry ' + path)
  return entry
}

function verifyChains(gitDir, commit, prefix) {
  if (prefix) { expectTree(gitDir, commit, 'packages'); expectTree(gitDir, commit, prefix.slice(0, -1)) }
  expectTree(gitDir, commit, prefix + 'dist')
  expectBlob(gitDir, commit, prefix + 'package.json')
}

function readRelease(gitDir, commit, product) {
  const { prefix } = PRODUCTS[product]
  verifyChains(gitDir, commit, prefix)
  const files = new Map()
  const paths = [prefix + 'package.json', prefix + 'dist']
  if (product === 'team') paths.push(reloadEntry)
  for (const entry of treeEntries(gitDir, commit, paths, true)) {
    const name = entry.path === prefix + 'package.json' ? 'package.json'
      : entry.path === reloadEntry ? reloadEntry
      : entry.path.startsWith(prefix + 'dist/') ? entry.path.slice(prefix.length) : null
    assert(name !== null, 'unexpected release path ' + entry.path)
    assert(['100644', '100755'].includes(entry.mode) && entry.type === 'blob', 'non-regular Git entry ' + entry.path)
    assert(name === 'package.json' || name.startsWith('dist/') || name === reloadEntry, 'invalid release path ' + name)
    assert(!name.includes('\\') && name.split('/').every(segment => segment && segment !== '.' && segment !== '..'), 'invalid release path ' + name)
    assert(!files.has(name), 'duplicate Git entry ' + name)
    const bytes = gitBytes(['--git-dir=' + gitDir, 'cat-file', 'blob', entry.oid])
    files.set(name, { bytes, sha256: sha(bytes), executable: entry.mode === '100755' })
  }
  return files
}

async function readBuild(root, label) {
  assert(typeof root === 'string' && root.length > 0, label + ' build output path is required')
  const base = resolve(root)
  assert((await lstat(base)).isDirectory(), label + ' build output must be a directory')
  const files = new Map()
  async function walk(directory, relative = '') {
    for (const name of (await readdir(directory)).sort()) {
      assert(name && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\\'), 'invalid build entry ' + name)
      const relativeName = relative ? relative + '/' + name : name
      const full = join(directory, name)
      const info = await lstat(full)
      assert(!info.isSymbolicLink(), 'build output contains a link ' + relativeName)
      if (info.isDirectory()) {
        const compatibility = label === 'team' && reloadEntry.startsWith(relativeName + '/')
        assert(relativeName === 'dist' || relativeName.startsWith('dist/') || compatibility, 'unexpected build entry ' + relativeName)
        await walk(full, relativeName)
      } else {
        assert(info.isFile() && info.nlink === 1, 'build output has non-regular file ' + relativeName)
        const allowed = relativeName === 'package.json' || relativeName.startsWith('dist/') ||
          (label === 'team' && relativeName === reloadEntry)
        assert(allowed, 'unexpected build entry ' + relativeName)
        const bytes = await readFile(full)
        files.set(relativeName, { bytes, sha256: sha(bytes), executable: (info.mode & 0o111) !== 0 })
      }
    }
  }
  await walk(base)
  return files
}

function parseManifest(bytes, label) {
  let value
  try { value = JSON.parse(decodeUtf8(bytes, label)) } catch { throw Error(label + ' is not valid JSON') }
  assert(isObject(value), label + ' must be a JSON object')
  return value
}

function validateManifest(product, manifest, files, label) {
  assert.equal(manifest.name, PRODUCTS[product].name, label + ' has wrong package identity')
  assert.equal(typeof manifest.version, 'string', label + ' lacks version')
  assert.match(manifest.version, SEMVER, label + ' has invalid version')
  if (product === 'team' && manifest.version === trialVersion) {
    assert(files.has(reloadEntry), 'missing rc.1 reload entry')
  }
  if (files.has(reloadEntry)) {
    assert.equal(product, 'team')
    assert.deepEqual(manifest.files, ['dist', reloadEntry], 'missing rc.1 reload entry in package files')
    assert(files.get(reloadEntry).bytes.equals(Buffer.from(forwarder)), 'invalid rc.1 reload entry')
  }
  assert(isObject(manifest.exports), label + ' lacks exports')
  const keys = ['.', './package.json']
  if (Object.hasOwn(manifest.exports, './client')) keys.push('./client')
  assert.deepEqual(Object.keys(manifest.exports).sort(), keys.sort(), label + ' has unexpected exports')
  assert.equal(manifest.exports['.'], './dist/index.mjs', label + ' has invalid entry')
  assert.equal(manifest.exports['./package.json'], './package.json', label + ' has invalid manifest export')
  assert(files.has('dist/index.mjs'), label + ' lacks dist/index.mjs')
  assert(isObject(manifest.dsh), label + ' lacks dsh metadata')
  assert.deepEqual(manifest.dsh.bundle, { patch: './dist/cordis.patch.yml' }, label + ' has invalid dsh.bundle')
  assert(files.has('dist/cordis.patch.yml'), label + ' lacks dist/cordis.patch.yml')
  const hasClient = Object.hasOwn(manifest.exports, './client')
  assert.equal(hasClient, Object.hasOwn(manifest.dsh, 'client'), label + ' has mismatched client fields')
  assert(hasClient, label + ' lacks the registered Web client')
  assert.equal(manifest.exports['./client'], './dist/client.js', label + ' has invalid client export')
  assert(files.has('dist/client.js'), label + ' lacks dist/client.js')
  const options = manifest.dsh.client
  assert(isObject(options) && options.platform === 'web' && options.immediately === true, label + ' has invalid dsh.client')
  assert(Array.isArray(options.inject) && options.inject.every(item => typeof item === 'string'), label + ' has invalid client inject')
}

function runtimeFields(manifest) {
  const fields = {}
  for (const field of RUNTIME_FIELDS) if (Object.hasOwn(manifest, field)) fields[field] = manifest[field]
  return fields
}

async function verifyProduct(gitDir, commit, product, buildRoot) {
  const candidate = readRelease(gitDir, commit, product)
  const build = await readBuild(buildRoot, product)
  const candidateNames = [...candidate.keys()].sort()
  const buildNames = [...build.keys()].sort()
  assert.deepEqual(candidateNames, buildNames, product + ': release file set differs from build output')
  const candidateManifest = parseManifest(candidate.get('package.json').bytes, product + ' Git manifest')
  const buildManifest = parseManifest(build.get('package.json').bytes, product + ' build manifest')
  validateManifest(product, candidateManifest, candidate, product + ' Git manifest')
  validateManifest(product, buildManifest, build, product + ' build manifest')
  const candidateRuntime = runtimeFields(candidateManifest)
  const buildRuntime = runtimeFields(buildManifest)
  assert.deepEqual(candidateRuntime, buildRuntime, product + ': runtime manifest differs from build output')
  const manifestDigest = sha(canonical(candidateRuntime))
  const reportFiles = {}
  for (const name of candidateNames) {
    const actual = candidate.get(name)
    const expected = build.get(name)
    assert.equal(actual.executable, expected.executable, product + ': executable bit differs at ' + name)
    if (name !== 'package.json') assert.equal(actual.sha256, expected.sha256, product + ': content differs at ' + name)
    reportFiles[name] = { sha256: name === 'package.json' ? manifestDigest : actual.sha256, executable: actual.executable }
  }
  const payload = { name: candidateManifest.name, version: candidateManifest.version, entry: candidateManifest.exports['.'], files: reportFiles }
  return { ...payload, digest: sha(canonical(payload)) }
}

export async function verifyReleaseTree(root, commit, builds) {
  assert(isObject(builds), 'build output paths are required')
  const gitDir = await repoInfo(root)
  const oid = resolveCommit(gitDir, commit)
  const products = {}
  for (const product of Object.keys(builds)) {
    assert(Object.hasOwn(PRODUCTS, product), 'unknown release product ' + product)
    products[product] = await verifyProduct(gitDir, oid, product, builds[product])
  }
  if (products.team && products.guard) assert.equal(products.team.version, products.guard.version, 'release versions differ')
  const content = { schema: SCHEMA, products }
  return { schema: SCHEMA, commit: oid, products, digest: sha(canonical(content)) }
}

function runCli(argv) {
  const allowed = new Set(['--root', '--commit', '--team-build', '--guard-build'])
  const options = {}
  const usage = 'usage: release-content.mjs --root <checkout> --commit <oid> --team-build <dir> --guard-build <dir>'
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index]
    const value = argv[index + 1]
    assert(allowed.has(flag) && value !== undefined && !Object.hasOwn(options, flag), usage)
    options[flag] = value
  }
  assert.deepEqual(Object.keys(options).sort(), [...allowed].sort(), usage)
  return verifyReleaseTree(options['--root'], options['--commit'], {
    team: options['--team-build'], guard: options['--guard-build'],
  })
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.stdout.write(JSON.stringify(await runCli(process.argv.slice(2)), null, 2) + '\n')
  } catch (error) {
    process.stderr.write('release-tree: ' + error.message + '\n')
    process.exitCode = 1
  }
}
