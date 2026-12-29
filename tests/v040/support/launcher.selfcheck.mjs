import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, appendFile, chmod, lstat, rm, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { buildProduct, copyBuild, verifyClosure } from '../../../scripts/v040/build.mjs'
import { newHome, requireHome } from './home.mjs'

test('a Guard archive binds the native launcher separately from its JS inputs', async t => {
  const parent = await newHome('launcher-closure')
  let build
  t.after(async () => {
    await requireHome(parent)
    if (build) {
      for (const dir of [dirname(build.root), build.root, join(build.root, 'dist')]) await chmod(dir, 0o700)
    }
    await rm(parent, { recursive: true })
  })
  build = await buildProduct('guard', parent)
  const lock = await readFile(new URL('../../../dev/engineering/v040/targets/native.json', import.meta.url))
  assert.equal(build.environment.launcher.linkDigest, createHash('sha256').update(lock).digest('hex'))
  const helper = join(build.root, 'dist/dsh-tool-guard')
  const readelf = option => execFileSync('/usr/bin/readelf', [option, helper], {
    env: { LC_ALL: 'C' }, encoding: 'utf8',
  })
  assert.match(readelf('--notes'), /x86 ISA needed: x86-64-baseline$/m)
  assert.doesNotMatch(readelf('--program-headers'), /INTERP|Requesting program interpreter/)
  assert(Object.isFrozen(build.nativeInputs))
  assert.deepEqual(build.nativeInputs, [
    'packages/runtime/sandbox-provider/launcher/guard.c',
    'packages/runtime/sandbox-provider/launcher/supervisor.c',
  ])
  assert(build.inputs.every(path => !path.endsWith('.c')))
  const name = 'dist/dsh-tool-guard'
  const copy = await copyBuild(build, parent)
  const file = join(copy, name)
  assert.equal((await lstat(file)).mode & 0o777, 0o500)
  const original = await verifyClosure(build.root, 'guard')
  assert.match(original.get(name), /^[a-f0-9]{64}$/)
  assert.deepEqual(await verifyClosure(copy, 'guard'), original)

  // Only the disposable copy is modified. The issued build stays sealed.
  await chmod(file, 0o600)
  await assert.rejects(verifyClosure(copy, 'guard'), /invalid native asset mode/)
  await appendFile(file, 'changed')
  await chmod(file, 0o500)
  await assert.rejects(verifyClosure(copy, 'guard'), /Linux bundle digest/)
  await unlink(file)
  await assert.rejects(verifyClosure(copy, 'guard'), /missing dist\/dsh-tool-guard/)
  assert.deepEqual(await verifyClosure(await copyBuild(build, parent), 'guard'), original)
})
