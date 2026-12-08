import { readFileSync } from 'node:fs'
const j = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const r = j.result
if (r?.ok !== true) { console.log('NOT_OK', JSON.stringify(r?.error ?? r)); process.exit(0) }
const rows = r.value.data.blueprints
console.log(`rows=${rows.length}`)
for (const row of rows) {
  const states = row.revisionStates.map((s) => `rev${s.revision}:${s.migrationState}${s.schemaVersion === undefined ? '' : `:v${s.schemaVersion}`}${s.broken === undefined ? '' : `:broken=${JSON.stringify(s.broken)}`}`)
  console.log(`${row.blueprintId} revisions=${JSON.stringify(row.revisions)} ${states.join(' ')}`)
}
