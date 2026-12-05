// Round 130 — the compatibility truth table, measured on the REAL evaluators of
// the three provisioned host trees. Each host tree's own app-boot build decides:
// rc.2 reads peerDependencies, rc.5/alpha read engines (the same requirement
// string, so the answer must agree). No re-implementation and no grep.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const hosts = [
  ['rc.2 (legacy, build/test pin)', 'tests/deepseek-harness-test-use'],
  ['rc.5 (next, owner trial target)', 'tests/deepseek-harness-next'],
  ['alpha.3 (MEASURED ONLY since round 130)', 'tests/deepseek-harness-alpha'],
]
const versions = ['0.2.0-rc.2', '0.2.1', '0.2.2-rc.5', '0.2.2', '0.2.3-alpha.3', '0.2.3-alpha.4']

console.log(`manifest: version=${manifest.version}`)
console.log(`declared: engines.dsh=${JSON.stringify(manifest.engines.dsh)}`)
console.log(`declared: peers=${JSON.stringify(manifest.peerDependencies['@deepseek-ai/dsh'])}`)
console.log(`surface equality (engines.dsh === @deepseek-ai/dsh peer): ${manifest.engines.dsh === manifest.peerDependencies['@deepseek-ai/dsh']}`)
console.log('')
const rows = []
for (const [label, tree] of hosts) {
  const mod = await import(pathToFileURL(`${tree}/packages/boot/app-boot/lib/index.js`).href)
  const self = mod.getDshRuntimeVersion()
  const selfVerdict = mod.evaluatePluginCompatibility(manifest) === undefined ? 'ADMITTED' : 'REFUSED'
  const cells = {}
  for (const v of versions) {
    const issue = mod.evaluatePluginCompatibility(manifest, {}, v)
    cells[v] = issue === undefined ? 'ADMITTED' : `REFUSED${issue.exempted ? '(exempted)' : ''}`
  }
  rows.push({ label, self, selfVerdict, cells })
}
writeFileSync(
  'dev/agent-workflow/evidence/r130-trial/truth-table.json',
  `${JSON.stringify({ manifestVersion: manifest.version, declared: manifest.engines.dsh, surfaceEquality: manifest.engines.dsh === manifest.peerDependencies['@deepseek-ai/dsh'], versions, rows }, null, 2)}\n`,
)
for (const row of rows) {
  console.log(`${row.label}`)
  console.log(`  self-reported runtime: ${row.self} -> ${row.selfVerdict}`)
  for (const v of versions) console.log(`    ${v.padEnd(14)} ${row.cells[v]}`)
}
