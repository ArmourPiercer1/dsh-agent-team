import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { dirname, join, posix, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { rolldown, VERSION } from 'rolldown'
import ts from 'typescript'

const targets = {
  team: { name: 'dsh-agent-team', manifest: 'package.json', entry: 'packages/runtime/src/composition/team.ts' },
  guard: { name: 'dsh-session-guard', manifest: 'packages/session-guard/package.json', entry: 'packages/session-guard/src/index.ts' },
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const digest = file => sha(readFileSync(file))
const json = data => JSON.stringify(data, null, 2) + '\n'

function target(product) {
  assert(Object.hasOwn(targets, product), 'unknown product')
  return targets[product]
}

export function verifyInputs(product, inputs) {
  const { entry } = target(product)
  for (const id of inputs) {
    assert(id.startsWith('packages/') && posix.normalize(id) === id &&
      !id.includes('/dist/') && !id.includes('/test/'), 'unexpected input ' + id)
    if (product === 'guard') {
      assert(/^packages\/(session-guard|dsh-adapter|execution|policy)\/src\//.test(id), 'foreign input ' + id)
    }
  }
  assert(inputs.includes(entry), 'missing product entry ' + entry)
}

function dependencies(name, code) {
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  assert(!file.parseDiagnostics.length, 'invalid JavaScript ' + name)
  const found = []
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) found.push({ id: node.moduleSpecifier.text })
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        assert(node.arguments.length && ts.isStringLiteral(node.arguments[0]), 'computed import in ' + name)
        found.push({ id: node.arguments[0].text })
      }
    } else if (ts.isIdentifier(node) && ['require', 'createRequire'].includes(node.text)) {
      throw Error('unexpected require in ' + name)
    } else if (ts.isNewExpression(node) && node.expression.getText(file) === 'URL' &&
        node.arguments?.[1]?.getText(file) === 'import.meta.url') {
      assert(ts.isStringLiteral(node.arguments[0]), 'computed URL in ' + name)
      found.push({ id: node.arguments[0].text, asset: true })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

async function tree(root) {
  const result = new Map()
  async function walk(dir) {
    for (const item of (await readdir(join(root, dir))).sort()) {
      const name = posix.join(dir, item)
      const file = join(root, name)
      const info = await lstat(file)
      if (info.isDirectory()) await walk(name)
      else {
        assert(info.isFile() && info.nlink === 1, 'unexpected link or device ' + name)
        result.set(name, digest(file))
      }
    }
  }
  assert.equal(await realpath(root), resolve(root), 'indirect package root')
  await walk('')
  return result
}

// Inspect the staged graph independently of the bundler's input list.
export async function verifyClosure(root, product, assets = []) {
  const files = await tree(root)
  const expected = new Set()
  function source(name) {
    assert(files.has(name), 'missing ' + name)
    expected.add(name)
    return readFileSync(join(root, name), 'utf8')
  }
  const manifest = JSON.parse(source('package.json'))
  const { name } = target(product)
  assert.equal(manifest.name, name)
  assert.deepEqual(manifest.exports, { '.': './dist/index.mjs', './package.json': './package.json' })
  assert.deepEqual(manifest.dsh.bundle, { patch: './dist/cordis.patch.yml' })
  const rows = JSON.parse(source('dist/cordis.patch.yml'))
  assert.deepEqual(rows, [{ insert: [{ id: name, name }] }])
  for (const file of assets) source(file)
  const seen = new Set()
  const peers = new Set(Object.keys(manifest.peerDependencies ?? {}))
  function visit(file) {
    if (seen.has(file)) return
    seen.add(file)
    assert(file.startsWith('dist/') && file.endsWith('.mjs'), 'invalid dependency ' + file)
    for (const { id, asset } of dependencies(file, source(file))) {
      if (!asset && id.startsWith('node:') && isBuiltin(id)) continue
      if (!asset && Object.hasOwn(manifest.peerDependencies ?? {}, id) && id.startsWith('@deepseek-ai/')) {
        peers.delete(id)
        continue
      }
      assert(/^\.\.?\//.test(id) && !/[\\%?#]/.test(id), 'undeclared dependency ' + id)
      const child = posix.join(dirname(file), id)
      if (asset) assert(assets.includes(child), 'undeclared asset ' + child)
      else visit(child)
    }
  }
  visit('dist/index.mjs')
  assert(!peers.size, 'unused host peers ' + [...peers])
  for (const name of files.keys()) assert(expected.has(name), 'unexpected package file ' + name)
  return files
}

// Only material created by this invocation is reusable. A manifest or digest
// from somebody else's workspace is never a ticket to populate our cache.
const issued = new WeakMap()
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
let pnpmVersion
function fingerprint(product, inputs) {
  const { manifest } = target(product)
  const header = process.report.getReport().header
  return Object.freeze({
    product, source: sha(json([...inputs, manifest].map(path => [path, digest(path)]))),
    commit: run('git', ['rev-parse', 'HEAD']),
    lock: digest('pnpm-lock.yaml'), workspace: digest('pnpm-workspace.yaml'),
    script: digest(new URL(import.meta.url)), platform: process.platform, arch: process.arch,
    libc: header.glibcVersionRuntime ?? 'unavailable', kernel: header.osRelease,
    node: process.versions.node, abi: process.versions.modules, rolldown: VERSION,
    pnpm: pnpmVersion ??= run('pnpm', ['-v']),
    tar: run('tar', ['--version']).split('\n')[0],
    flags: 'node/esm/single-entry', toolchain: sha(json(['CC', 'CXX', 'CFLAGS', 'LDFLAGS'].map(k => process.env[k]))),
  })
}

async function compile(product, root) {
  const { entry, manifest: path } = target(product)
  const { scripts, packageManager, devDependencies, ...manifest } = JSON.parse(await readFile(path, 'utf8'))
  assert(!manifest.dependencies && !manifest.optionalDependencies, 'bundle runtime dependencies explicitly')
  const bundle = await rolldown({
    input: entry, platform: 'node',
    external: Object.keys(manifest.peerDependencies ?? {}),
    onLog(level, message, log) {
      if (level === 'warn') throw Error(message.message)
      log(level, message)
    },
  })
  try {
    const { output } = await bundle.generate({ format: 'esm', entryFileNames: 'index.mjs' })
    assert.equal(output.length, 1, 'unexpected split entry or asset')
    const chunk = output[0]
    assert.equal(chunk.type, 'chunk')
    const inputs = chunk.moduleIds.map(file => relative('.', file)).sort()
    verifyInputs(product, inputs)
    await mkdir(join(root, 'dist'), { recursive: true })
    const rows = [{ insert: [{ id: manifest.name, name: manifest.name }] }]
    await writeFile(join(root, 'package.json'), json(manifest))
    await writeFile(join(root, 'dist/index.mjs'), chunk.code)
    await writeFile(join(root, 'dist/cordis.patch.yml'), json(rows))
    return Object.freeze(inputs)
  } finally {
    await bundle.close()
  }
}

export async function buildProduct(product, parent, { signal } = {}) {
  signal?.throwIfAborted()
  const { name } = target(product)
  const dir = await mkdtemp(join(resolve(parent), product + '-'))
  const root = join(dir, 'package')
  const inputs = await compile(product, root)
  const hashes = await verifyClosure(root, product)
  const environment = fingerprint(product, inputs)
  const archive = join(dir, name + '.tgz')
  signal?.throwIfAborted()
  execFileSync('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner',
    '--mode=u+rwX,go+rX,go-w', '-czf', archive, '-C', dir, 'package'], { env: { PATH: process.env.PATH, LC_ALL: 'C' } })
  for (const file of [archive, ...[...hashes.keys()].map(file => join(root, file))]) await chmod(file, 0o400)
  for (const folder of [join(root, 'dist'), root, dir]) await chmod(folder, 0o500)
  signal?.throwIfAborted()
  const result = Object.freeze({ root, archive, inputs, environment, product, hash: digest(archive) })
  issued.set(result, hashes)
  return result
}

export async function copyBuild(build, parent, { signal, product = build.product, environment } = {}) {
  signal?.throwIfAborted()
  const original = issued.get(build)
  assert(original, 'unknown build source')
  assert.equal(product, build.product, 'wrong product')
  const current = fingerprint(product, build.inputs)
  assert.deepEqual(build.environment, current, 'changed build environment')
  if (environment) assert.deepEqual(environment, current, 'different requested environment')
  assert.equal(digest(build.archive), build.hash, 'archive digest mismatch')
  assert.deepEqual(await tree(build.root), original, 'build digest mismatch')
  const dir = await mkdtemp(join(resolve(parent), 'copy-'))
  for (const [file, hash] of original) {
    signal?.throwIfAborted()
    const bytes = await readFile(join(build.root, file), { signal })
    assert.equal(sha(bytes), hash, 'copy digest mismatch ' + file)
    const name = join(dir, file)
    await mkdir(dirname(name), { recursive: true })
    await writeFile(name, bytes, { flag: 'wx', signal })
  }
  assert.deepEqual(await verifyClosure(dir, product), original, 'private copy digest mismatch')
  signal?.throwIfAborted()
  return dir
}

// A local test archive does not prove that a tagged checkout can be installed.
// Compare the Git objects themselves to a clean build before shipping Team.
export async function verifyGitPackage(build) {
  assert(issued.has(build) && build.product === 'team', 'expected local Team build')
  const approved = issued.get(build)
  const names = run('git', ['ls-tree', '-r', '--name-only', 'HEAD', '--', 'dist/']).split('\n').filter(Boolean)
  assert.deepEqual(names.sort(), [...approved.keys()].filter(k => k.startsWith('dist/')).sort(),
    'unpublished or extra root dist files')
  for (const file of names) {
    assert.match(run('git', ['ls-tree', 'HEAD', '--', file]), /^100644 blob /)
    assert.equal(sha(execFileSync('git', ['show', 'HEAD:' + file], { maxBuffer: 32 << 20 })), approved.get(file),
      'unpublished change in ' + file)
  }
  assert.equal(run('git', ['show', 'HEAD:package.json']), readFileSync('package.json', 'utf8').trim())
  return build.hash
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const release = process.argv[2] === '--verify-git'
  assert.equal(process.argv.length, release ? 3 : 2, 'usage: pnpm build [--verify-git]')
  const parent = resolve('.artifacts/v040/packages')
  await mkdir(parent, { recursive: true })
  for (const product of Object.keys(targets)) {
    const built = await buildProduct(product, parent)
    if (release && product === 'team') await verifyGitPackage(built)
    const { archive, hash, inputs } = built
    console.log(JSON.stringify({ product, archive: relative('.', archive), hash, inputs }))
  }
}
