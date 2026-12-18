import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFile, chmod, copyFile, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { newHome } from '../support/home.mjs'
import {
  buildProduct, copyBuild, verifyClosure, verifyInputs,
} from '../../../scripts/v040/build.mjs'

async function build(product) {
  return buildProduct(product, await newHome('pack'))
}

async function unpack(item) {
  const dir = await newHome('unpack')
  execFileSync('tar', ['-xzf', item.archive, '--no-same-owner', '-C', dir])
  return join(dir, 'package')
}

async function checkLifecycle(root, manifest) {
  const plugin = await import(pathToFileURL(join(root, manifest.exports['.'])))
  const calls = []
  const ctx = { on(event, fn) { calls.push({ event, fn }) } }
  plugin.apply(ctx)
  assert.deepEqual(calls.map(row => row.event), ['dispose'])
  assert.throws(() => plugin.apply(ctx), /already active/)
  calls[0].fn()
  plugin.apply(ctx)
  assert.equal(calls.length, 2)
  calls[0].fn()
  assert.throws(() => plugin.apply(ctx), /already active/)
  calls[1].fn()
  const interrupted = { on: () => { throw new Error('interrupted') } }
  assert.throws(() => plugin.apply(interrupted), /interrupted/)
  interrupted.on = ctx.on
  plugin.apply(interrupted)
  calls[2].fn()
}

test('both package archives have self-contained lifecycle entries', async () => {
  const team = await build('team')
  const guard = await build('guard')
  assert.notEqual(team.hash, guard.hash)
  assert(guard.inputs.includes('packages/session-guard/src/index.ts'))
  assert(!guard.inputs.some(file => /packages\/(?:runtime|domain|tools|remote|client|storage)\//.test(file)))
  for (const [product, built, name] of [['team', team, 'dsh-agent-team'], ['guard', guard, 'dsh-session-guard']]) {
    const root = await unpack(built)
    await verifyClosure(root, product)
    const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
    assert.equal(manifest.name, name)
    assert(!manifest.devDependencies && !manifest.scripts)
    await checkLifecycle(root, manifest)
  }
})

test('missing entries, runtime dependencies and native assets fail at the right component', async () => {
  const built = await build('team')
  const root = await unpack(built)
  const entry = join(root, 'dist/index.mjs')
  await rename(entry, entry + '.saved')
  await assert.rejects(verifyClosure(root, 'team'), /index\.mjs/)
  await rename(entry + '.saved', entry)
  await appendFile(entry, "\nimport './runtime.mjs'\n")
  await assert.rejects(verifyClosure(root, 'team'), /runtime\.mjs/)
  await writeFile(join(root, 'dist/runtime.mjs'), 'export const ready = true\n')
  await verifyClosure(root, 'team')
  const native = 'dist/landlock-prelauncher.py'
  await assert.rejects(verifyClosure(root, 'team', [native]), /landlock-prelauncher/)
  await copyFile('packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py', join(root, native))
  await verifyClosure(root, 'team', [native])
  await assert.rejects(verifyClosure(root, 'team'), /unexpected.*landlock-prelauncher/)
})

test('a hidden dependency, undeclared URL or Team input cannot enter Guard', async () => {
  const root = await unpack(await build('guard'))
  const entry = join(root, 'dist/index.mjs')
  for (const [change, reason] of [
    ["import('@missing/extra')", /@missing\/extra/],
    ["import(args[0])", /computed/],
    ["require('./bad.node')", /require/],
    ["new URL('./asset.bin', import.meta.url)", /asset\.bin/],
    ["new URL(path, import.meta.url)", /computed/],
    ["import '../other.mjs'", /other\.mjs/],
    ["import 'node:nonexistent'", /node:nonexistent/],
  ]) {
    await writeFile(entry, change)
    await assert.rejects(verifyClosure(root, 'guard'), reason)
  }
  assert.throws(() => verifyInputs('guard', ['packages/runtime/src/composition/team.ts']), /runtime/)
  assert.throws(() => verifyInputs('guard', ['packages/storage/src/index.ts']), /storage/)
})

test('product builds are reproducible and reverified before each private copy', async () => {
  const first = await build('guard')
  const retry = await build('guard')
  assert.equal(first.hash, retry.hash)
  assert.equal((await stat(first.archive)).mode & 0o222, 0)
  const home = await newHome('consume')
  await assert.rejects(copyBuild({ ...first }, home), /source/)
  await assert.rejects(copyBuild(first, home, { product: 'team' }), /product/)
  for (const key of ['arch', 'platform', 'node', 'libc', 'source', 'lock', 'script']) {
    await assert.rejects(copyBuild(first, home, { environment: { ...first.environment, [key]: 'bad' } }), /environment/)
  }
  const cancelled = AbortSignal.abort()
  await assert.rejects(copyBuild(first, home, { signal: cancelled }), { name: 'AbortError' })
  await assert.rejects(buildProduct('guard', home, { signal: cancelled }), { name: 'AbortError' })
  const [a, b] = await Promise.all([copyBuild(first, home), copyBuild(first, await newHome('second'))])
  const original = await readFile(join(b, 'dist/index.mjs'), 'utf8')
  await appendFile(join(a, 'dist/index.mjs'), '\n// private copy')
  assert.equal(await readFile(join(b, 'dist/index.mjs'), 'utf8'), original)
  await chmod(first.archive, 0o600)
  await appendFile(first.archive, 'damage')
  await chmod(first.archive, 0o400)
  await assert.rejects(copyBuild(first, home), /digest/)
  await chmod(join(retry.root, 'dist/index.mjs'), 0o600)
  await writeFile(join(retry.root, 'dist/index.mjs'), 'tampered')
  await assert.rejects(copyBuild(retry, home), /digest/)
  const clean = await build('guard')
  assert.equal(clean.hash, first.hash)
  await verifyClosure(await copyBuild(clean, home), 'guard')
})
