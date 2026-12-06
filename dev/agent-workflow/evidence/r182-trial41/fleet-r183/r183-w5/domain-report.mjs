#!/usr/bin/env node
// r182-w5 durable-domain reporter. Usage: node domain-report.mjs <team_domain.json> [rootId ...]
import fs from 'node:fs'

const [p, ...roots] = process.argv.slice(2)
const d = JSON.parse(fs.readFileSync(p, 'utf8'))
const t = d.tables ?? {}
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v)
const ops = Object.values(t.operations ?? {}).map(parse)
const phases = {}
for (const o of ops) phases[o.phase] = (phases[o.phase] ?? 0) + 1
const sessions = Object.keys(t.team_sessions ?? {})
const members = Object.values(t.member_instances ?? {}).map(parse)
console.log('tables=' + Object.keys(t).join(','))
console.log('team_sessions=' + sessions.length + ' keys=' + sessions.join(','))
console.log('member_instances=' + members.length)
console.log('operations=' + ops.length + ' phases=' + JSON.stringify(phases) + ' PREPARED=' + (phases.PREPARED ?? 0))
for (const r of roots) {
  const m = members.filter((x) => x.rootSessionId === r)
  const o = ops.filter((x) => x.intent?.payload?.rootSessionId === r || x.rootSessionId === r)
  console.log(`root ${r}: session_row=${sessions.includes(r)} member_rows=${m.length} [${m.map((x) => x.templateId).join(',')}] ops=${o.length} [${o.map((x) => x.phase).join(',')}]`)
}
