import test from 'node:test'
import assert from 'node:assert/strict'
import { realpathSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { guardClientAsset, verifyInputs } from '../../../scripts/v040/build.mjs'

test('Guard accepts the pinned YAML ESM sources and rejects neighbouring packages and traversal', () => {
  const entry = 'packages/session-guard/src/index.ts'
  const dir = dirname(realpathSync(fileURLToPath(import.meta.resolve('yaml/package.json'))))
  const root = relative('.', join(dir, 'browser'))
  verifyInputs('guard', [entry, root + '/index.js'])
  for (const bad of [
    root + '/../dist/index.js', root + '/node_modules/other/index.js',
    root + '/other/../index.js', relative('.', join(dir, 'dist/index.js')),
    root + '/index.d.ts', 'node_modules/not-yaml/index.js', '\0rolldown/runtime.js',
  ]) assert.throws(() => verifyInputs('guard', [entry, bad]))
})

test('Guard client factory is packaged independently of the Node entry', () => {
  assert.equal(guardClientAsset('export function apply() {}'), null)
  const output = guardClientAsset(`
    import { DatabaseSync } from 'node:sqlite'
    export function apply() { throw Error("server code") }
    export function guardClient(load: (id: string) => object) { return load('react') }
  `)
  assert.doesNotMatch(output, /sqlite|DatabaseSync|server code/)
  const result = runInNewContext(output, { window: { __ModuleLoader__: { load: value => value } } }, { timeout: 1000 })
  assert.equal(result.id, 'dsh-session-guard')
  assert.equal(result.factory(name => name), 'react')
  for (const bad of ['import("node:fs")', 'import(load)', 'require("local")', 'new URL("./logo", import.meta.url)']) {
    assert.throws(() => guardClientAsset('function guardClient(load) { return ' + bad + ' }'))
  }
  assert.throws(() => guardClientAsset('function guardClient() {}'))
  assert.throws(() => guardClientAsset('function guardClient(a) {} function guardClient(b) {}'))
})

test('isolated browser client cannot capture Node helpers, globals, or erased type-only names', () => {
  for (const declaration of [
    'function serverOnly() { return 1 } function guardClient(load) { return () => serverOnly() }',
    'function guardClient(load) { return () => process.env.DSH_HOME }',
    'interface Loader { load(): void } function guardClient(load: Loader) { return load }',
  ]) assert.throws(() => guardClientAsset(declaration), /standalone client/)
})
