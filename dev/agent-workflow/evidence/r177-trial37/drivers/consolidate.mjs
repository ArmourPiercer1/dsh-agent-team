// Consolidate the r177 fleet: read every evidence dir's 00-RESULT.json and print a table.
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
const ROOT = join(process.cwd(), '.artifacts/r177/evidence')
const rows = []
for (const d of readdirSync(ROOT).sort()) {
  if (!statSync(join(ROOT, d)).isDirectory()) continue
  const f = join(ROOT, d, '00-RESULT.json')
  if (!existsSync(f)) { rows.push({ dir: d, verdict: 'NO-RESULT' }); continue }
  const r = JSON.parse(readFileSync(f, 'utf8'))
  const checks = r.checks ?? []
  rows.push({
    dir: d, mode: r.mode, port: r.port, home: r.home,
    verdict: r.verdict, pass: checks.filter((c) => c.pass).length, total: checks.length,
    failed: (r.failed ?? []), error: r.error ?? null, file: f,
  })
}
const lines = ['# r177 fleet consolidation (v0.3.0-trial.37 = 07fda2eed)', '']
lines.push('| evidence dir | mode | verdict | checks | failed |')
lines.push('| --- | --- | --- | --- | --- |')
for (const r of rows) {
  const c = r.total === undefined ? '-' : `${r.pass}/${r.total}`
  const failed = r.verdict === 'PASS' ? '' : (r.error ? String(r.error).split('\n')[0] : (r.failed ?? []).join('; '))
  lines.push(`| ${r.dir} | ${r.mode ?? '-'} | ${r.verdict} | ${c} | ${failed} |`)
}
const bad = rows.filter((r) => r.verdict !== 'PASS' && !/negctl/.test(r.dir))
lines.push('', bad.length === 0 ? 'ALL LANES PASS' : `NON-PASS LANES: ${bad.map((b) => b.dir).join(', ')}`)
const out = join(process.cwd(), '.artifacts/r177/FLEET.md')
writeFileSync(out, lines.join('\n') + '\n')
console.log(lines.join('\n'))
