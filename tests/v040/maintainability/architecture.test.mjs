/* v040-scenarios
[{"group":"maintainability","product":"shared","host":"none","backend":"none","owner":"R6.2","variant":"architecture","evidence":["test:pass"],"tests":[
  ["v040-architecture-1","actual product graph satisfies role boundaries","Inspect all changed product sources including new files and validate their typed dependency edges."],
  ["v040-architecture-2","new function and file size hotspots produce boundary warnings","Large files and long functions surface as review warnings."],
  ["v040-architecture-3","reverse role imports, same-unit cycles and composition imports are rejected","Reverse role imports, same-unit two-module cycles and composition imports all produce rejection diagnostics."],
  ["v040-architecture-4","missing imported product files fail boundary resolution","Graph resolution fails with a traceable importer if a production target is missing."]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { inspect } from '../../../scripts/v040/architecture.mjs'
import { checkBoundaries } from '../../../scripts/v040/boundaries.mjs'
import { units } from '../../../scripts/v040/targets.mjs'
import { source, git } from '../../../scripts/v040/trees.mjs'

const pending = [
  git('diff', '--name-only', '--no-renames', '-z', 'HEAD', '--', 'packages'),
  git('ls-files', '--others', '--exclude-standard', '-z', '--', 'packages'),
].flatMap(output => output.split('\0').filter(Boolean))
const graph = inspect(null, pending)
const files = Object.fromEntries(Object.keys(graph.edges).map(file => [file, source(null, file)]))
const roots = units.toSorted((left, right) => right.root.length - left.root.length)

function unitOf(file) {
  return roots.find(unit => unit.single ? file === unit.entry : file.startsWith(unit.root)) ??
    roots.find(unit => unit.additionalFiles?.includes(file))
}

const lineCount = text => text.split('\n').length - Number(text.endsWith('\n'))

test('actual product graph satisfies role boundaries', () => {
  assert(Object.keys(files).length, 'actual product graph is empty')
  const validated = checkBoundaries({ files, units })
  assert.deepEqual(validated.edges, graph.edges)
  assert.deepEqual(validated.warnings, graph.warnings)
})

test('new function and file size hotspots produce boundary warnings', () => {
  const candidate = Object.keys(files).find(file =>
    lineCount(files[file]) < 620 &&
    !graph.warnings.some(warning => warning.startsWith(file + ':')))
  assert(candidate, 'expected an actual product file below review thresholds')

  const statements = Array.from({ length: 155 }, (ignored, index) => `  void ${index}`).join('\n')
  const expanded = `${files[candidate]}\nfunction reviewHotspot() {\n${statements}\n}\n`
  const functions = checkBoundaries({ files: { ...files, [candidate]: expanded }, units })
  assert(functions.warnings.some(warning =>
    warning.startsWith(candidate + ':') && warning.endsWith(' review function length')))

  const padded = files[candidate] + '\n'.repeat(802)
  const oversized = checkBoundaries({ files: { ...files, [candidate]: padded }, units })
  assert(oversized.warnings.some(warning =>
    warning.startsWith(candidate + ': review ') && warning.endsWith(' lines')))
})

test('reverse role imports, same-unit cycles and composition imports are rejected', () => {
  const edge = Object.entries(graph.edges).flatMap(([from, targets]) =>
    targets.map(to => ({ from, to }))).find(({ from, to }) => {
    const sourceUnit = unitOf(from)
    const targetUnit = unitOf(to)
    return sourceUnit && targetUnit && sourceUnit.id !== targetUnit.id &&
      sourceUnit.rootExport !== false && Object.hasOwn(files, sourceUnit.entry) &&
      !targetUnit.allow.includes(sourceUnit.id)
  })
  assert(edge, 'expected an actual one-way role dependency')

  const sourceUnit = unitOf(edge.from)
  const reverseImport = `\nimport '${sourceUnit.name}'\n`
  const reverseError = `${edge.to}: disallowed dependency ${sourceUnit.name}`
  assert.throws(
    () => checkBoundaries({ files: { ...files, [edge.to]: files[edge.to] + reverseImport }, units }),
    error => error.message === reverseError,
  )

  const composition = units.find(unit => unit.id === 'composition')
  assert(composition && Object.hasOwn(files, composition.entry), 'actual composition entry is missing')
  const victim = Object.keys(files).find(file => unitOf(file) !== composition)
  assert(victim, 'expected a non-composition product file')

  const compositionImport = `\nimport '${composition.name}'\n`
  const compositionError = `${victim}: disallowed dependency ${composition.name}`
  assert.throws(
    () => checkBoundaries({ files: { ...files, [victim]: files[victim] + compositionImport }, units }),
    error => error.message === compositionError,
  )

  const cyclicUnit = units.find(unit => unit.id === 'policy')
  assert(cyclicUnit, 'expected an actual product unit for cycle diagnosis')
  const left = cyclicUnit.root + 'cycle-a.ts'
  const right = cyclicUnit.root + 'cycle-b.ts'
  assert.throws(
    () => checkBoundaries({
      files: {
        [left]: "import './cycle-b.ts'",
        [right]: "import './cycle-a.ts'",
      },
      units,
    }),
    error => error.message === `cyclic import ${left} -> ${right} -> ${left}`,
  )
})

test('missing imported product files fail boundary resolution', () => {
  const missing = [...new Set(Object.values(graph.edges).flat())].find(file =>
    Object.keys(graph.edges).some(from => from !== file && graph.edges[from].includes(file)))
  assert(missing, 'expected an imported actual product file')

  const importers = Object.keys(graph.edges).filter(from => graph.edges[from].includes(missing))
  const incomplete = { ...files }
  delete incomplete[missing]
  assert.throws(() => checkBoundaries({ files: incomplete, units }), error => {
    const attributed = importers.some(from => error.message.startsWith(from + ': '))
    return attributed && (
      error.message.includes('unresolved local source') ||
      error.message.includes('disallowed dependency')
    )
  })
})
