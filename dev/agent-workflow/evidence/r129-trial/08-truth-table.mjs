import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const hosts = [
  ['legacy', 'tests/deepseek-harness-test-use'],
  ['next', 'tests/deepseek-harness-next'],
  ['alpha', 'tests/deepseek-harness-alpha'],
]
const versions = ['0.2.0-rc.2', '0.2.2-rc.5', '0.2.3-alpha.3', '0.2.1', '0.2.2', '0.2.3-alpha.4']
const rows = []
for (const [id, tree] of hosts) {
  const mod = await import(pathToFileURL(`${tree}/packages/boot/app-boot/lib/index.js`).href)
  const self = mod.getDshRuntimeVersion()
  const cells = {}
  for (const v of versions) {
    const issue = mod.evaluatePluginCompatibility(manifest, {}, v)
    cells[v] = issue === undefined ? 'ADMITTED' : `REJECTED(${Object.keys(issue.requirements ?? issue.peers ?? {}).join(',')})`
  }
  rows.push({ id, self, selfVerdict: mod.evaluatePluginCompatibility(manifest) === undefined ? 'ADMITTED' : 'REJECTED', cells })
}
console.log(JSON.stringify(rows, null, 1))
