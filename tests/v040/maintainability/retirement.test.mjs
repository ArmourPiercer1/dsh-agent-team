/* v040-scenarios
[{"group":"maintainability","product":"shared","host":"none","backend":"none","owner":"R6.2","variant":"retirement","evidence":["test:pass"],"tests":[
  ["v040-retirement-1","Retirement reports both live and dangling legacy imports","A referenced implementation stays protected even after a mistaken removal."],
  ["v040-retirement-2","Retirement follows transitive exports and ignores historical tests and comments","Live reexports are traced and archived test files remain out of the active graph."],
  ["v040-retirement-3","Retirement checks manifests, scripts and current test helpers","Deleted package names and entries, manifest exports, maintenance commands and browser tests retain their dependencies."],
  ["v040-retirement-4","Retirement withholds eligibility when resolution fails","Computed calls and missing live imports withhold retirement approval."],
  ["v040-retirement-5","Retirement resolves JSX and only accepts reviewed external test loads","Directory metadata is not an index import. A JSX import or changed external fixture remains blocked."]
]}]
*/
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { auditRetirement } from '../../../scripts/v040/retirement.mjs'

const entry = 'packages/app/src/team.ts'
const units = [{ root: 'packages/app/src/', name: '@fixture/app', entry }]
const retired = 'packages/old/'
const testGraph = (files, targets = [retired]) =>
  auditRetirement({ targets, files: new Map(Object.entries(files)), units })

test('Retirement reports both live and dangling legacy imports', () => {
  const src = { [entry]: "import '../../old/file.js'" }
  for (const graph of [src, { ...src, 'packages/old/file.ts': 'export const answer = 1' }]) {
    const result = testGraph(graph)
    assert.equal(result.eligible.length, 0)
    assert.equal(result.references.length, 1)
    assert.equal(result.references[0].source, entry)
    assert.match(result.references[0].target, /old\/file\.[jt]s$/)
  }
})

test('Retirement follows transitive exports and ignores historical tests and comments', () => {
  const history = {
    [entry]: "// import '../../old/file.ts'\nexport * from '../../bridge/next.mjs'",
    'packages/bridge/next.mjs': "export * from '../old/static.mjs'",
    'tests/archived.spec.ts': "import '../packages/old/file.ts'",
  }
  const result = testGraph(history)
  assert.deepEqual(result.references.map(item => item.source), ['packages/bridge/next.mjs'])
  assert.deepEqual(testGraph({ ...history, 'packages/bridge/next.mjs': 'export {}' }).eligible, [retired])
})

test('Retirement checks manifests, scripts and current test helpers', () => {
  const result = testGraph({
    'package.json': JSON.stringify({ scripts: { current: 'node scripts/build.mjs' } }),
    'packages/app/package.json': JSON.stringify({ exports: { './alternate': './dist/main.js' } }),
    'scripts/build.mjs': "const source = 'packages/old/feature.ts'",
    'tests/v040/browser/journey.spec.ts': "import '../../../packages/old/file.js'",
  }, [retired, 'packages/app/dist/'])
  assert.deepEqual(result.references.map(item => item.source), [
    'packages/app/package.json', 'scripts/build.mjs', 'tests/v040/browser/journey.spec.ts',
  ])
  assert.deepEqual(result.eligible, [])

  const manifest = retired + 'package.json'
  const main = retired + 'src/index.ts'
  const feature = retired + 'src/feature.ts'
  const oldPackage = '@fixture/retired'
  const packageJson = JSON.stringify({
    name: oldPackage,
    main: './src/index.ts',
    exports: { './feature': './src/feature.ts' },
  })

  const referenced = testGraph({
    [entry]: `import '${oldPackage}'\nimport '${oldPackage}/feature'`,
    [manifest]: packageJson,
    [main]: 'export const main = 1',
    [feature]: 'export const feature = 1',
  })
  assert.deepEqual(referenced.references.map(item => [item.source, item.target]), [
    [entry, main], [entry, feature],
  ])
  assert.deepEqual(referenced.eligible, [])

  for (const path of ['packages/legacy/', 'packages/old/shim/']) {
    const result = testGraph({
      [entry]: `import '${oldPackage}/feature'`,
      [path + 'package.json']: packageJson,
      [path + 'src/feature.ts']: 'export const feature = 1',
    }, [path])
    assert.deepEqual(result.references.map(item => item.target), [path + 'src/feature.ts'])
    assert.deepEqual(result.eligible, [])
  }
  const noEntry = '@fixture/retired-empty'
  const unresolved = testGraph({
    [entry]: `import '${noEntry}'`,
    [manifest]: JSON.stringify({ name: noEntry }),
  })
  assert.deepEqual(unresolved.references, [])
  assert.deepEqual(unresolved.unresolved, [
    { source: entry, line: 1, kind: 'package', specifier: noEntry },
  ])
  assert.deepEqual(unresolved.eligible, [])

  const idle = testGraph({
    [entry]: 'export const current = 1',
    [manifest]: packageJson,
    [main]: `import '${oldPackage}/feature'\nexport const main = 1`,
    [feature]: `import '${oldPackage}'\nexport const feature = 1`,
  })
  assert.deepEqual(idle.references, [])
  assert.deepEqual(idle.unresolved, [])
  assert.deepEqual(idle.eligible, [retired])
})

test('Retirement withholds eligibility when resolution fails', () => {
  for (const [source, kind] of [["import(getPath())", 'import'], ["import './missing.ts'", 'missing']]) {
    const result = testGraph({ [entry]: source })
    assert.equal(result.unresolved[0].kind, kind)
    assert.deepEqual(result.eligible, [])
  }
})

test('Retirement resolves JSX and only accepts reviewed external test loads', () => {
  const missing = 'packages/old/Board.tsx'
  assert.equal(testGraph({ [entry]: "import '../../old/Board.js'" }, [missing]).references[0].target, missing)
  const source = 'tests/v040/packaging/fixture.mjs'
  const expression = 'import(url)'
  const text = "const url = fixture(); " + expression
  const digest = createHash('sha256').update(text).digest('hex')
  const external = [{ source, digest, expression, kind: 'import', reason: 'temporary install' }]
  const check = value => auditRetirement({ units, targets: [retired], files: new Map([[source, value]]), external })
  assert.deepEqual(check(text).eligible, [retired])
  assert.deepEqual(check(text + ' + sideEffect()').eligible, [])
  assert.deepEqual(check(text + '; ' + expression).eligible, [])
  const index = 'packages/old/index.ts'
  assert.deepEqual(testGraph({ [entry]: "const root = 'packages/old/'" }, [index]).eligible, [index])
  assert.deepEqual(testGraph({ [entry]: "import '../../old/'" }, [index]).eligible, [])
})
