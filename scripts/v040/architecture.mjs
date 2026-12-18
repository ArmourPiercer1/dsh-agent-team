import assert from 'node:assert/strict'
import ts from 'typescript'
import { existsSync } from 'node:fs'
import { checkBoundaries } from './boundaries.mjs'
import { source, git } from './trees.mjs'

const layer = (id, allow, extras = {}) => ({
  id, root: 'packages/' + id + '/src/', allow, entry: 'packages/' + id + '/src/index.ts',
  name: '@dsh-agent-team/' + id, ...extras,
})
const units = [
  layer('policy', []),
  layer('execution', ['policy'], { builtin: [
    'node:crypto', 'node:fs', 'node:fs/promises', 'node:os', 'node:child_process',
    'node:path', 'node:util', 'node:url', 'node:stream', 'node:events', 'node:timers/promises',
  ] }),
  layer('dsh-adapter', ['policy', 'execution'], { host: true }),
  layer('session-guard', ['policy', 'execution', 'dsh-adapter'], { host: true, external: ['yaml'] }),
  layer('composition', ['policy', 'execution', 'dsh-adapter'], {
    root: 'packages/runtime/src/composition/', entry: 'packages/runtime/src/composition/team.ts', host: true,
  }),
]

export function inspect(sha, dirty = []) {
  const added = git('diff', '--no-renames', '--name-only', '-z', '--diff-filter=ACMRT', 'v0.3.6', sha ?? 'HEAD', '--', 'packages')
  const names = [...new Set([...added.split('\0'), ...dirty])].filter(file =>
    (sha || existsSync(file)) && file.startsWith('packages/') && /\.[cm]?[jt]sx?$/.test(file))
  const files = Object.fromEntries(names.map(file => [file, source(sha, file)]))
  const graph = checkBoundaries({ files, units })
  if (!sha && names.length) typecheck(names)
  return graph
}

function typecheck(rootNames) {
  const options = {
    strict: true, noEmit: true, allowImportingTsExtensions: true, target: ts.ScriptTarget.ES2024,
    module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    verbatimModuleSyntax: true, types: ['node'], noUncheckedIndexedAccess: true, skipLibCheck: true,
    forceConsistentCasingInFileNames: true, checkJs: true, allowJs: true, noImplicitOverride: true,
  }
  const program = ts.createProgram({ rootNames, options })
  const problems = ts.getPreEmitDiagnostics(program)
  assert(!problems.length, ts.formatDiagnostics(problems.slice(0, 15), {
    getCanonicalFileName: name => name, getCurrentDirectory: process.cwd, getNewLine: () => '\n',
  }))
}
