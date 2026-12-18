import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, statSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { newHome } from './home.mjs'
import { ensureHost, verifyHostInputs, withBuildTmp } from './prepare-host.mjs'

test('the host verifier uses only the pinned provisioner, its public inputs and asset manifest', async () => {
  const tree = await newHome('ci-verify-host')
  const files = [
    'scripts/provision-next-host.mjs', 'tests/paths.mjs', 'tests/next-host/host-next-lib.mjs',
    'tests/world-factory/lib/host-sandbox-assets.mjs', 'tests/world-factory/lib/host-sandbox-assets-manifest.json',
  ]
  const expected = process.cwd()
  assert.throws(() => ensureHost('unknown'), /UNKNOWN_HOST/)
  assert.throws(() => verifyHostInputs(expected, tree), /INVALID_INPUT/)
  for (const file of files) {
    mkdirSync(dirname(join(tree, file)), { recursive: true })
    copyFileSync(file, join(tree, file))
  }
  assert.doesNotThrow(() => verifyHostInputs(expected, tree))
  for (const file of files) {
    writeFileSync(join(tree, file), 'tampered')
    assert.throws(() => verifyHostInputs(expected, tree), /CHANGED_INPUT/)
    copyFileSync(file, join(tree, file))
  }

  const symlink = await newHome('ci-verify-symlink')
  symlinkSync(join(tree, 'scripts'), join(symlink, 'scripts'), 'dir')
  symlinkSync(join(tree, 'tests'), join(symlink, 'tests'), 'dir')
  assert.throws(() => verifyHostInputs(expected, symlink), /INVALID_INPUT/)
})

test('a child can bind a tsx-shaped Unix socket under private TMPDIR and clean up after failure', () => {
  let root
  assert.throws(() => withBuildTmp(dir => {
    root = dir
    assert.equal(statSync(dir).mode & 0o777, 0o700)
    const path = join(dir, 'tsx-4294967294', '4194304.pipe')
    assert.ok(Buffer.byteLength(path) <= 107)
    mkdirSync(dirname(path))
    const proc = spawnSync(process.execPath, [
      '-e', "const s = require('node:net').createServer(); s.listen(require('node:path').join(require('node:os').tmpdir(), 'tsx-4294967294', '4194304.pipe'), () => s.close())",
    ], { env: { TMPDIR: dir }, timeout: 5000, encoding: 'utf8' })
    assert.equal(proc.status, 0, proc.stderr)
    throw new Error('materialize failed')
  }), /materialize failed/)
  assert.equal(existsSync(root), false)
})
