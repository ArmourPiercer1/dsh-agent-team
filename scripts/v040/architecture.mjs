import assert from 'node:assert/strict'
import ts from 'typescript'
import { existsSync } from 'node:fs'
import { checkBoundaries } from './boundaries.mjs'
import { source, git } from './trees.mjs'

import { reloadEntry } from './release-content.mjs'
import { units } from './targets.mjs'

// The bundles and exact rc.1 reload forwarder are independently reproduced from source.
// No other JS in the package (including a neighbour in dist/) is exempt.
export const isProductSource = file => file.startsWith('packages/') && /\.[cm]?[jt]sx?$/.test(file) &&
  file !== reloadEntry && file !== 'packages/session-guard/dist/client.js' && file !== 'packages/session-guard/dist/index.mjs'

export function inspect(sha, dirty = []) {
  const added = git('diff', '--no-renames', '--name-only', '-z', '--diff-filter=ACMRT', 'v0.3.6', sha ?? 'HEAD', '--', 'packages')
  const names = [...new Set([...added.split('\0'), ...dirty])].filter(file =>
    (sha || existsSync(file)) && isProductSource(file))
  const files = Object.fromEntries(names.map(file => [file, source(sha, file)]))
  const graph = checkBoundaries({ files, units })
  if (!sha && names.length) typecheck(names)
  return graph
}

function typecheck(rootNames) {
  const options = {
    strict: true, jsx: ts.JsxEmit.React, noEmit: true, allowImportingTsExtensions: true, target: ts.ScriptTarget.ES2024,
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
