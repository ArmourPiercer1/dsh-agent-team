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
  const denied = /disallowed dependency/
  for (const [path, source, reason] of [
    [internal, "import '@team/application'", denied],
    [internal, "import './index.ts'", /cyclic import/],
    [policy, "import 'node:fs'", denied],
    [policy, "import '@deepseek-ai/dsh-agent'", denied],
    [application, "import '@team/policy/src/private'", denied],
    [application, "import '../../policy/src/index.ts'", denied],
    [application, "import(foo)", /undeclared dynamic load/],
    [application, "import '@hidden'", denied],
    [application, "import './missing.ts'", /unresolved local/],
    [internal, '// @ts-nocheck\nexport const x = 0', /disabled type checking/],
    ['packages/unknown/src/index.ts', 'export {}', /unowned/],
    ['packages/application/src/foo.js', 'export const x = 1', /untyped source/],
  ]) {
    assert.throws(() => checkBoundaries({ files: { ...files, [path]: source }, units,
      aliases: { '@hidden': internal } }), reason, source)
  }
  assert.throws(() => checkBoundaries({ files, units, aliases: { '@a': '@b', '@b': '@a' } }), /alias cycle/)
})
