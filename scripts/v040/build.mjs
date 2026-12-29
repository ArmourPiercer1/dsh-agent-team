import { forwarder, reloadEntry, verifyReleaseTree } from './release-content.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { createRequire, isBuiltin } from 'node:module'
import { dirname, join, posix, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { rolldown, VERSION } from 'rolldown'
import ts from 'typescript'
import { parse as parseYaml } from 'yaml'

const targets = {
  team: { name: 'dsh-agent-team', manifest: 'package.json', entry: 'packages/runtime/src/composition/team.ts' },
  guard: { name: 'dsh-session-guard', manifest: 'packages/session-guard/package.json', entry: 'packages/session-guard/src/index.ts' },
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const digest = file => sha(readFileSync(file))
const json = data => JSON.stringify(data, null, 2) + '\n'
// The headless profile composes no workspace registry, while every Team
// operation requires one. Add only the missing host service, and only where
// the host profile has none; the expression is evaluated by the Loader.
const headlessWorkspaceId = 'dsh-agent-team-headless-workspace'
const headlessWorkspace = "ctx.get('profileContext')?.name !== 'headless'"
const jsTag = { tag: 'tag:yaml.org,2002:js', resolve: source => ({ __jsExpr: source }) }
function teamPatch(name) {
  return `- insert:\n    - id: ${name}\n      name: ${name}\n    - id: ${headlessWorkspaceId}\n      name: '@deepseek-ai/dsh-workspace'\n      disabled: !!js ${JSON.stringify(headlessWorkspace)}\n`
}
function expectedPatch(product, name) {
  if (product === 'guard') return [{ insert: [{ id: name, name }] }]
  assert.equal(product, 'team', 'unknown product')
  return [{ insert: [
    { id: name, name },
    { id: headlessWorkspaceId, name: '@deepseek-ai/dsh-workspace', disabled: { __jsExpr: headlessWorkspace } },
  ] }]
}

function target(product) {
  assert(Object.hasOwn(targets, product), 'unknown product')
  return targets[product]
}

// Select yaml's public ESM export. The Node condition uses CommonJS and
// generates a createRequire shim, which a standalone plugin cannot ship.
// A trusted runner can live in a sibling checkout. Only the subject supplies
// bundled sources. The compiler and verifier stay in the trusted checkout.
const subject = createRequire(resolve('package.json'))
const yamlManifest = realpathSync(subject.resolve('yaml/package.json'))
const yaml = JSON.parse(readFileSync(yamlManifest, 'utf8'))
const yamlEntry = realpathSync(resolve(dirname(yamlManifest), yaml.exports['.'].default))
const yamlRoot = relative('.', dirname(yamlEntry)) + '/'
const homePeer = '@deepseek-ai/dsh-home-paths'
const searchPeer = '@deepseek-ai/dsh-tool-fs-search'
const teamPeers = ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-mcp-client']
const hostPeerVersion = '0.3.0-rc.1'
const linuxBundleSymbol = '__DSH_LINUX_BUNDLE__'
const nativeAsset = 'dist/dsh-tool-guard'
const nativeSources = Object.freeze([
  'packages/runtime/sandbox-provider/launcher/guard.c',
  'packages/runtime/sandbox-provider/launcher/supervisor.c',
])
const nativeCompiler = '/usr/bin/gcc'
assert.equal(yaml.name, 'yaml')
assert.equal(yaml.version, '2.9.0')
assert.equal(yamlEntry, join(dirname(yamlManifest), 'browser/index.js'))
assert(yamlRoot.startsWith('node_modules/') && yamlRoot.endsWith('/yaml/browser/'), 'indirect yaml entry')

const serviceInput = 'packages/dsh-adapter/src/services.ts'
export function verifyInputs(product, inputs) {
  const { entry } = target(product)
  for (const id of inputs) {
    if (id.startsWith(yamlRoot)) {
      assert(posix.normalize(id) === id && !id.includes('\\') && !id.includes('/node_modules/', yamlRoot.length) &&
        id.endsWith('.js') && realpathSync(id) === resolve(id), 'foreign yaml source ' + id)
      continue
    }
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
        const mode = info.mode & 0o777
        if (name === nativeAsset) assert([0o500, 0o755].includes(mode), 'invalid native asset mode ' + name)
        result.set(name, Object.freeze({
          hash: digest(file),
          mode,
          executable: (mode & 0o111) !== 0,
        }))
      }
    }
  }
  assert.equal(await realpath(root), resolve(root), 'indirect package root')
  await walk('')
  return result
}

// Inspect the staged graph independently of the bundler's input list.
// The DSH browser loader takes a self-contained client factory. Compile that
// declaration separately: never load the Node plugin or its storage into the page.
const clientOptions = { platform: 'web', immediately: true, inject: ['@deepseek-ai/dsh-client-ui-conversation'] }
// Type-check just this function against the standard browser libraries.
// Importing or closing over a helper in the server module would otherwise
// pass transpilation and then fail inside DSH's client loader.
function verifyClientScope(code) {
  const file = resolve('guard-client.ts')
  const options = {
    target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: [], skipLibCheck: true, noEmit: true,
  }
  const host = ts.createCompilerHost(options)
  const read = host.readFile
  host.readFile = path => path === file ? code : read(path)
  const program = ts.createProgram([file], options, host)
  const errors = ts.getPreEmitDiagnostics(program)
  if (errors.length) throw Error('standalone client: ' + ts.flattenDiagnosticMessageText(errors[0].messageText, ' '))
}
export function guardClientAsset(text) {
  const source = ts.createSourceFile('index.ts', text, ts.ScriptTarget.Latest, true)
  assert(!source.parseDiagnostics.length, 'invalid guard entry')
  const factories = source.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === 'guardClient')
  if (!factories.length) return null
  const [factory] = factories
  assert(factories.length === 1 && factory.body && factory.parameters.length === 1, 'invalid guard client')
  const code = factory.getText(source).replace(/^export\s+/, '')
  verifyClientScope(code)
  const boot = 'window.__ModuleLoader__.load({id:"dsh-session-guard",factory:' + code + '})'
  const browser = ts.transpileModule(boot, {
    compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
  }).outputText
  assert.deepEqual(dependencies('dist/client.js', browser), [], 'client must be standalone')
  return browser
}
async function compileTeamClient(entry) {
  const bundle = await rolldown({
    input: entry,
    platform: 'browser',
    external: ['react'],
    transform: { jsx: 'react' },
    onLog(level, message, log) {
      if (level === 'warn') throw Error(message.message)
      log(level, message)
    },
  })
  try {
    const { output } = await bundle.generate({ format: 'iife', name: 'teamUi', globals: { react: 'React' } })
    assert.equal(output.length, 1, 'unexpected Team browser chunk')
    const [chunk] = output
    assert.equal(chunk.type, 'chunk')
    assert(chunk.exports.includes('teamClient'), 'Team UI lacks a client entry')
    const inputs = chunk.moduleIds.filter(id => id !== '\0rolldown/runtime.js').map(path => relative('.', path)).sort()
    for (const id of inputs) {
      assert(/^packages\/client\/src\/(?:ui|plugin)\/[a-zA-Z0-9_./-]+\.tsx?$/.test(id) &&
        posix.normalize(id) === id && realpathSync(id) === resolve(id), 'foreign client input ' + id)
    }
    assert(inputs.includes(entry), 'missing Team client source')
    const boot = 'window.__ModuleLoader__.load({id:"dsh-agent-team",factory(load){\n' +
      'const React = load("react")\n' + chunk.code + '\nreturn teamUi.teamClient(load)\n}})\n'
    assert.deepEqual(dependencies('dist/client.js', boot), [], 'Team client must be standalone')
    return { code: boot, inputs }
  } finally {
    await bundle.close()
  }
}
async function clientFor(product) {
  if (product === 'team') return compileTeamClient('packages/client/src/plugin/team-mount-core.ts')
  if (product !== 'guard') throw new Error('unknown product')
  const code = guardClientAsset(readFileSync(targets.guard.entry, 'utf8'))
  return code === null ? null : { code, inputs: [] }
}

async function inspectClosure(root, product, assets = []) {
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
  if (product === 'team' && manifest.files?.includes(reloadEntry)) {
    assert.deepEqual(manifest.files, ['dist', reloadEntry])
    assert.equal(source(reloadEntry), forwarder, 'unexpected rc.1 reload entry')
  }
  const client = await clientFor(product)
  const exports = { '.': './dist/index.mjs', './package.json': './package.json' }
  if (client !== null) {
    exports['./client'] = './dist/client.js'
    assert.equal(source('dist/client.js'), client.code, 'unexpected client artifact')
    assert.deepEqual(manifest.dsh.client, clientOptions)
  } else assert(!manifest.dsh.client, 'unverified client entry')
  assert.deepEqual(manifest.exports, exports)
  assert.deepEqual(manifest.dsh.bundle, { patch: './dist/cordis.patch.yml' })
  const rows = parseYaml(source('dist/cordis.patch.yml'), { customTags: [jsTag] })
  assert.deepEqual(rows, expectedPatch(product, name))
  for (const file of assets) {
    if (file === nativeAsset) continue
    assert(files.has(file), 'missing ' + file)
    expected.add(file)
  }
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
      // The Team doctor reads the version of this very package. The exact
      // manifest and its public export have already been checked above.
      if (asset && product === 'team' && file === 'dist/index.mjs' && id === '../package.json') continue
      if (asset && file === 'dist/index.mjs' && child === nativeAsset) {
        assert(files.has(child), 'missing ' + child)
        const expectedHeader = linuxBundleBinding(files.get(child).hash)
        assert(source(file).startsWith(expectedHeader), 'Linux bundle digest or resolver mismatch')
        expected.add(child)
      } else if (asset) assert(assets.includes(child), 'undeclared asset ' + child)
      else visit(child)
    }
  }
  visit('dist/index.mjs')
  if (product === 'guard' || assets.includes(nativeAsset)) assert(expected.has(nativeAsset), 'missing Linux bundle reference')
  assert(!peers.size, 'unused host peers ' + [...peers])
  for (const name of files.keys()) assert(expected.has(name), 'unexpected package file ' + name)
  return files
}

export async function verifyClosure(root, product, assets = []) {
  const files = await inspectClosure(root, product, assets)
  return new Map([...files].map(([name, info]) => [name, info.hash]))
}

// Only material created by this invocation is reusable. A manifest or digest
// from somebody else's workspace is never a ticket to populate our cache.
const issued = new WeakMap()
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
let pnpmVersion
function fingerprint(product, inputs, nativeInputs) {
  const { manifest } = target(product)
  const header = process.report.getReport().header
  return Object.freeze({
    launcher: nativeInputs.length ? {
      source: sha(json(nativeInputs.map(path => [path, digest(path)]))),
      linkDigest, compiler: digest(nativeCompiler), version: run(nativeCompiler, ['-dumpfullversion']),
    } : null,
    product, source: sha(json([...inputs, manifest].map(path => [path, digest(path)]))),
    commit: run('git', ['rev-parse', 'HEAD']),
    yaml: digest(yamlManifest), lock: digest('pnpm-lock.yaml'), workspace: digest('pnpm-workspace.yaml'),
    script: digest(new URL(import.meta.url)), platform: process.platform, arch: process.arch,
    libc: header.glibcVersionRuntime ?? 'unavailable', kernel: header.osRelease,
    node: process.versions.node, abi: process.versions.modules, rolldown: VERSION,
    pnpm: pnpmVersion ??= run('pnpm', ['-v']),
    tar: run('tar', ['--version']).split('\n')[0],
    flags: 'node/esm/single-entry', toolchain: sha(json(['CC', 'CXX', 'CFLAGS', 'LDFLAGS'].map(k => process.env[k]))),
  })
}

function assertLinuxBundlePlatform() {
  assert(process.platform === 'linux' && process.arch === 'x64',
    'unsupported Linux bundle platform: expected linux x64, got ' + process.platform + '/' + process.arch)
}

// Ubuntu builds some amd64 packages twice under the same version. Even
// -march=x86-64 cannot undo the CPU requirements of an amd64v3 libc.a.
// Use only the reviewed baseline objects, regardless of the runner variant.
const linkInputs = JSON.parse(readFileSync(new URL('../../dev/engineering/v040/targets/native.json', import.meta.url)))
const linkDigest = sha(json(linkInputs))

function readOptional(path) {
  try { return readFileSync(path) } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

function verifiedDeb({ url, sha256 }, scratch) {
  const cache = resolve('.artifacts/v040/native', sha256 + '.deb')
  const found = readOptional(cache)
  const bytes = found ?? execFileSync('/usr/bin/curl', [
    '--disable', '-fsSL', '--proto', '=https', '--max-filesize', '4194304',
    '--retry', '2', '--max-time', '60', url,
  ], { maxBuffer: 4 << 20, timeout: 130000 })
  assert.equal(sha(bytes), sha256, 'native package digest mismatch: ' + url)
  const staged = join(scratch, sha256 + '.deb')
  writeFileSync(staged, bytes, { flag: 'wx' })
  if (!found) {
    mkdirSync(dirname(cache), { recursive: true })
    try { linkSync(staged, cache) } catch (error) {
      // A competing build may have won the race. A different filesystem
      // simply cannot share the cache. Neither case changes our input.
      if (!['EEXIST', 'EXDEV'].includes(error.code)) throw error
    }
  }
  return staged
}

function prepareLinkInputs(scratch) {
  const libs = join(scratch, 'lib')
  mkdirSync(libs)
  for (const pkg of linkInputs) {
    const paths = Object.entries(pkg.files)
    const unpacked = join(scratch, pkg.sha256)
    const local = paths.every(([name, hash]) => {
      const bytes = readOptional('/' + name)
      return bytes && sha(bytes) === hash
    })
    if (!local) {
      const deb = verifiedDeb(pkg, scratch)
      execFileSync('/usr/bin/dpkg-deb', ['--extract', deb, unpacked], { timeout: 30000 })
    }
    for (const [name, hash] of paths) {
      const bytes = readFileSync(join(local ? '/' : unpacked, name))
      assert.equal(sha(bytes), hash, 'native object digest mismatch: ' + name)
      writeFileSync(join(libs, posix.basename(name)), bytes, { flag: 'wx' })
    }
  }
  return libs
}

function compileLinuxBundle(output, scratch) {
  assertLinuxBundlePlatform()
  const sources = nativeSources.map(source => resolve(source))
  for (const source of sources) {
    assert.equal(realpathSync(source), source, 'indirect native source ' + relative('.', source))
  }
  const temp = mkdtempSync(join(scratch, 'link-'))
  try {
    const libs = prepareLinkInputs(temp)
    execFileSync(nativeCompiler, [
      '-march=x86-64', '-mtune=generic', '-B' + libs + '/', '-L' + libs,
      '-static', '-std=gnu11', '-Os', '-Wall', '-Wextra', '-Werror',
      '-Wl,--build-id=none', '-s', ...sources, '-o', output, '-lutil',
    ], {
      cwd: resolve('.'),
      env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', HOME: scratch, TMPDIR: scratch },
      encoding: 'utf8',
    })
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

function linuxBundleBinding(nativeDigest) {
  assert.match(nativeDigest, /^[0-9a-f]{64}$/)
  return `const ${linuxBundleSymbol} = Object.freeze({ helper: new URL('./dsh-tool-guard', import.meta.url), ` +
    `sha256: ${JSON.stringify(nativeDigest)}, resolveRg: async () => ` +
    `(await import('${searchPeer}')).resolveRgPath() })\n`
}

function addOptionalHostPeer(manifest, id) {
  manifest.peerDependencies = { ...manifest.peerDependencies, [id]: hostPeerVersion }
  manifest.peerDependenciesMeta = { ...manifest.peerDependenciesMeta, [id]: { optional: true } }
}

async function compile(product, root) {
  const { entry, manifest: path } = target(product)
  const { scripts, packageManager, devDependencies, ...manifest } = JSON.parse(await readFile(path, 'utf8'))
  assert(!manifest.dependencies && !manifest.optionalDependencies, 'bundle runtime dependencies explicitly')
  const bundle = await rolldown({
    input: entry, platform: 'node',
    resolve: { alias: { yaml: yamlEntry } },
    external: [homePeer, searchPeer, ...(product === 'team' ? teamPeers : []), ...Object.keys(manifest.peerDependencies ?? {})],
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
    // Rolldown synthesizes a namespace helper for the Team YAML decoder.
    // Only source files enter the content fingerprint. Never resolve a virtual
    // id as a file or exempt other virtual modules from input validation.
    const helper = '\0rolldown/runtime.js'
    const inputs = chunk.moduleIds.flatMap(file => {
      if (product !== 'team' || file !== helper) return [relative('.', file)]
      assert.deepEqual([...chunk.modules[file].renderedExports].sort(), ['__defProp', '__exportAll'])
      return []
    })
    const native = chunk.code.includes(linuxBundleSymbol)
    if (native) assert(inputs.includes(serviceInput), 'unknown native consumer')
    inputs.sort()
    if (inputs.some(file => file.startsWith(yamlRoot))) {
      assert.equal(devDependencies?.yaml, yaml.version, 'undeclared yaml version')
    }
    verifyInputs(product, inputs)
    const client = await clientFor(product)
    await mkdir(join(root, 'dist'), { recursive: true })
    let nativeDigest
    if (native) {
      const helper = join(root, nativeAsset)
      compileLinuxBundle(helper, dirname(root))
      await chmod(helper, 0o500)
      nativeDigest = digest(helper)
    }
    const code = native ? linuxBundleBinding(nativeDigest) + chunk.code : chunk.code
    const refs = dependencies('dist/index.mjs', code)
    if (refs.some(({ id }) => id === homePeer)) addOptionalHostPeer(manifest, homePeer)
    if (refs.some(({ id }) => id === searchPeer)) addOptionalHostPeer(manifest, searchPeer)
    if (product === 'team') {
      for (const peer of teamPeers) if (refs.some(({ id }) => id === peer)) addOptionalHostPeer(manifest, peer)
    }
    if (client !== null) {
      manifest.dsh.client = clientOptions
      manifest.exports['./client'] = './dist/client.js'
      await writeFile(join(root, 'dist/client.js'), client.code)
      inputs.push(...client.inputs)
      inputs.sort()
    }
    if (product === 'team' && manifest.files?.includes(reloadEntry)) {
      await mkdir(join(root, dirname(reloadEntry)), { recursive: true })
      await writeFile(join(root, reloadEntry), forwarder)
    }
    const rows = [{ insert: [{ id: manifest.name, name: manifest.name }] }]
    await writeFile(join(root, 'package.json'), json(manifest))
    await writeFile(join(root, 'dist/index.mjs'), code)
    await writeFile(join(root, 'dist/cordis.patch.yml'),
      product === 'team' ? teamPatch(manifest.name) : json(rows))
    return Object.freeze({
      inputs: Object.freeze(inputs),
      assets: Object.freeze(native ? [nativeAsset] : []),
    })
  } finally {
    await bundle.close()
  }
}

export async function buildProduct(product, parent, { signal } = {}) {
  signal?.throwIfAborted()
  const { name } = target(product)
  const dir = await mkdtemp(join(resolve(parent), product + '-'))
  const root = join(dir, 'package')
  const { inputs, assets } = await compile(product, root)
  const verified = await inspectClosure(root, product, assets)
  // Keep the shared C launcher separate from the product JS module graph.
  const nativeInputs = assets.includes(nativeAsset) ? nativeSources : Object.freeze([])
  const environment = fingerprint(product, inputs, nativeInputs)
  const archive = join(dir, name + '.tgz')
  signal?.throwIfAborted()
  execFileSync('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner',
    '--mode=u+rwX,go+rX,go-w', '-czf', archive, '-C', dir, 'package'], { env: { PATH: process.env.PATH, LC_ALL: 'C' } })
  await chmod(archive, 0o400)
  for (const file of verified.keys()) await chmod(join(root, file), file === nativeAsset ? 0o500 : 0o400)
  for (const folder of [join(root, 'dist'), root, dir]) await chmod(folder, 0o500)
  signal?.throwIfAborted()
  const hashes = await tree(root)
  assert.equal(hashes.size, verified.size, 'sealed build file count changed')
  for (const [file, info] of verified) {
    const sealed = hashes.get(file)
    assert(sealed && sealed.hash === info.hash && sealed.executable === info.executable, 'sealed build changed ' + file)
  }
  const result = Object.freeze({ root, archive, inputs, nativeInputs, environment, product, hash: digest(archive) })
  issued.set(result, hashes)
  return result
}

export async function copyBuild(build, parent, { signal, product = build.product, environment } = {}) {
  signal?.throwIfAborted()
  const original = issued.get(build)
  assert(original, 'unknown build source')
  assert.equal(product, build.product, 'wrong product')
  const current = fingerprint(product, build.inputs, build.nativeInputs)
  assert.deepEqual(build.environment, current, 'changed build environment')
  if (environment) assert.deepEqual(environment, current, 'different requested environment')
  assert.equal(digest(build.archive), build.hash, 'archive digest mismatch')
  assert.deepEqual(await tree(build.root), original, 'build digest mismatch')
  const dir = await mkdtemp(join(resolve(parent), 'copy-'))
  for (const [file, info] of original) {
    signal?.throwIfAborted()
    const bytes = await readFile(join(build.root, file), { signal })
    assert.equal(sha(bytes), info.hash, 'copy digest mismatch ' + file)
    const name = join(dir, file)
    await mkdir(dirname(name), { recursive: true })
    await writeFile(name, bytes, {
      flag: 'wx', signal, ...(info.executable ? { mode: 0o500 } : {}),
    })
    if (info.executable) await chmod(name, 0o500)
  }
  const assets = original.has(nativeAsset) ? [nativeAsset] : []
  signal?.throwIfAborted()
  const copied = await inspectClosure(dir, product, assets)
  assert.equal(copied.size, original.size, 'private copy digest mismatch')
  for (const [file, info] of original) {
    const actual = copied.get(file)
    assert(actual && actual.hash === info.hash && actual.executable === info.executable,
      'private copy digest mismatch ' + file)
  }
  return dir
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const release = process.argv[2] === '--verify-git'
  assert.equal(process.argv.length, release ? 3 : 2, 'usage: pnpm build [--verify-git]')
  const parent = resolve('.artifacts/v040/packages')
  await mkdir(parent, { recursive: true })
  const builds = {}
  for (const product of Object.keys(targets)) {
    const built = await buildProduct(product, parent)
    builds[product] = built.root
    const { archive, hash, inputs, nativeInputs } = built
    console.log(JSON.stringify({ product, archive: relative('.', archive), hash, inputs, nativeInputs }))
  }
  if (release) {
    const commit = run('git', ['rev-parse', '--verify', 'HEAD'])
    const releaseTree = await verifyReleaseTree('.', commit, builds)
    console.log(JSON.stringify({ commit, digest: releaseTree.digest }))
  }
}
