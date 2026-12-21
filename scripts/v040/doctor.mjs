import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { diagnose } from '../../packages/runtime/src/composition/diagnostics.ts'
export { diagnose, CHECK_IDS } from '../../packages/runtime/src/composition/diagnostics.ts'

export function readManifest() {
  return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
}

export function doctor(product) {
  let manifest = null
  try { manifest = readManifest() } catch {}
  return diagnose(manifest, product)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const report = doctor({ installation: { state: 'ready' } })
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  process.exitCode = report.status === 'ready' ? 0 : report.status === 'unavailable' ? 1 : 2
}
