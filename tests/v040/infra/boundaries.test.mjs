import assert from 'node:assert/strict'
import test from 'node:test'
import { checkBoundaries } from '../../../scripts/v040/boundaries.mjs'

const policy = 'packages/policy/src/index.ts'
const application = 'packages/application/src/index.ts'
const internal = 'packages/policy/src/private.ts'
const files = {
  [application]: "import type {Type} from '@team/policy'\nexport {value} from '@team/policy'",
  [policy]: "export * from './private.ts'",
  [internal]: 'export const value = 1\nexport type Type = number',
}
const units = ['policy', 'application'].map((id, index) => ({
  id, root: 'packages/' + id + '/src/', entry: index ? application : policy,
  name: '@team/' + id, allow: index ? ['policy'] : [],
}))

test('dependency scan resolves type imports, re-exports, aliases and constant dynamic loads', () => {
  const graph = checkBoundaries({ files, units })
  assert.deepEqual(graph.edges[policy], [internal])
  assert.deepEqual(graph.edges[application], [policy])
  for (const source of [
    "type T = import('@team/policy').Type", "export * from '@internal'", "const p = import('@team/' + 'policy')",
    "import alias = require('@team/policy')", "const p = require('@team/policy')",
  ]) {
    const value = checkBoundaries({ files: { ...files, [application]: source }, units, aliases: { '@internal': '@team/policy' } })
    assert.deepEqual(value.edges[application], [policy])
  }
})

test('dependency scan rejects reverse edges, cycles, private paths, unknown dynamic loads and unowned files', () => {
  for (const [path, source] of [
    [internal, "import '@team/application'"], [internal, "import './index.ts'"],
    [policy, "import 'node:fs'"], [policy, "import '@deepseek-ai/dsh-agent'"],
    [application, "import '@team/policy/src/private'"], [application, "import '../../policy/src/index.ts'"],
    [application, "import(foo)"], [application, "import '@a'"], [application, "import '@hidden'"],
    [application, "import './missing.ts'"], [internal, '// @ts-nocheck\nexport const x = 0'],
    ['packages/unknown/src/index.ts', 'export {}'], ['packages/application/src/foo.js', 'export const x = 1'],
  ]) {
    assert.throws(() => checkBoundaries({ files: { ...files, [path]: source }, units,
      aliases: { '@a': '@b', '@b': '@a', '@hidden': internal } }), undefined, source)
  }
})
