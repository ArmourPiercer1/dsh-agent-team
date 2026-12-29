/* v040-scenarios
[{"group":"packaging","product":"shared","host":"none","backend":"none","owner":"R7.3","variant":"legacy-reload","evidence":["test:pass"],"tests":[
  ["v040-reload-legacy","The cached rc31 Team export forwards to the current entry","The archive contains the exact reload entry and rejects extra code even when both exports still match."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { newHome } from '../support/home.mjs'
import { buildProduct, verifyClosure } from '../../../scripts/v040/build.mjs'

test('The cached rc31 Team export forwards to the current entry', async () => {
  const built = await buildProduct('team', await newHome('reload-pack'))
  const dir = await newHome('reload-unpack')
  execFileSync('tar', ['-xzf', built.archive, '--no-same-owner', '-C', dir])
  const root = join(dir, 'package')
  await verifyClosure(root, 'team')
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const reload = 'packages/client/composition-shim/index.js'
  assert.ok(manifest.files.includes(reload))
  const current = await import(pathToFileURL(join(root, manifest.exports['.'])))
  const cached = await import(pathToFileURL(join(root, reload)))
  assert.equal(cached.apply, current.apply)
  assert.equal(cached.inject, current.inject)
  await appendFile(join(root, reload), '\nexport const stale = true\n')
  await assert.rejects(verifyClosure(root, 'team'), /unexpected rc.1 reload entry/)
})
