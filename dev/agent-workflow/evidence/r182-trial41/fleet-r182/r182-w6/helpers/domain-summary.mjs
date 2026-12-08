import { readFileSync } from 'node:fs'
const path = process.argv[2]
const d = JSON.parse(readFileSync(path, 'utf8'))
const t = d.tables ?? {}
console.log(`tables=${Object.keys(t).join(',')}`)
for (const name of Object.keys(t).sort()) {
  const tab = t[name]
  console.log(`${name}: ${Object.keys(tab).length} keys`)
}
const parse = (v) => { if (typeof v === 'string') { try { return JSON.parse(v) } catch { return v } } return v }
const ops = t.operations ?? {}
const phases = {}
const prepared = []
for (const [k, raw] of Object.entries(ops)) {
  const row = parse(raw); const ph = row?.phase ?? '<none>'
  phases[ph] = (phases[ph] ?? 0) + 1
  if (ph === 'PREPARED') prepared.push(k)
}
console.log(`operations_phases=${JSON.stringify(phases)} prepared=${prepared.length} prepared_keys=${JSON.stringify(prepared)}`)
const ts = t.team_sessions ?? {}
console.log('--- team_sessions')
for (const [k, raw] of Object.entries(ts)) {
  const row = parse(raw)
  console.log(`${k} blueprint=${row?.blueprint?.blueprintId ?? '<none>'}@${row?.blueprint?.revision ?? '?'} generation=${row?.generation} workspace=${row?.defaultWorkspace}`)
}
const mi = t.member_instances ?? {}
const byRoot = {}
for (const [k, raw] of Object.entries(mi)) {
  const row = parse(raw)
  const r = row?.rootSessionId ?? '<none>'
  ;(byRoot[r] ??= []).push(row?.templateId ?? '?')
}
console.log('--- member_instances_by_root')
for (const [r, arr] of Object.entries(byRoot)) console.log(`${r} members=${arr.length} templates=${JSON.stringify(arr)}`)
const reg = t.blueprint_registry ?? {}
console.log(`--- blueprint_registry ${Object.keys(reg).length} keys: ${JSON.stringify(Object.keys(reg))}`)
const failedFile = process.argv[3]
if (failedFile) {
  const roots = readFileSync(failedFile, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean)
  console.log('--- failed_root_residue_check')
  for (const r of roots) {
    const inSessions = Object.prototype.hasOwnProperty.call(ts, r)
    const memberRows = Object.entries(mi).filter(([k, raw]) => JSON.stringify(parse(raw)).includes(r)).length
    const opRows = Object.entries(ops).filter(([k, raw]) => JSON.stringify(parse(raw)).includes(r)).length
    console.log(`${r} team_sessions=${inSessions} member_rows=${memberRows} operation_rows=${opRows}`)
  }
}
