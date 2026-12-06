#!/usr/bin/env node
// r182-w2 durable-domain scanner. Usage: node domain-scan.mjs <team_domain.json> [rootSessionId]
import fs from 'node:fs'

const p = process.argv[2]
const rawRoot = process.argv[3]
const root = rawRoot === undefined || rawRoot === '' ? null : rawRoot
let d
try { d = JSON.parse(fs.readFileSync(p, 'utf8')) } catch (e) { console.log(JSON.stringify({ error: e.message })); process.exit(0) }
const t = d.tables ?? {}
const parse = (v) => typeof v === 'string' ? (() => { try { return JSON.parse(v) } catch { return { unparseable: v.slice(0, 200) } } })() : v
const ops = Object.entries(t.operations ?? {}).map(([k, v]) => { v = parse(v); return { key: k, phase: v.phase ?? null, rootSessionId: v.rootSessionId ?? null, type: v.type ?? null } })
const sessions = Object.entries(t.team_sessions ?? {}).map(([k, v]) => { v = parse(v); return { key: k, rootSessionId: v.rootSessionId ?? null, blueprintId: v.blueprintId ?? null } })
const members = Object.entries(t.member_instances ?? {}).map(([k, v]) => { v = parse(v); return { key: k, templateId: v.templateId ?? null, role: v.role ?? null, state: v.state ?? null, teamSessionId: v.teamSessionId ?? v.rootSessionId ?? null } })
const registry = Object.keys(t.blueprint_registry ?? {})
const phaseCounts = ops.reduce((a, o) => { a[o.phase] = (a[o.phase] ?? 0) + 1; return a }, {})
const out = {
  tables: Object.keys(t),
  phaseCounts,
  preparedOps: ops.filter(o => o.phase === 'PREPARED').length,
  operations: ops,
  sessions,
  members,
  registry,
}
if (root !== null) {
  out.root = root
  out.rootPresent = {
    inSessions: sessions.some(s => s.rootSessionId === root || s.key === root),
    inMembers: members.some(m => m.teamSessionId === root),
    inOps: ops.some(o => o.rootSessionId === root),
  }
}
console.log(JSON.stringify(out, null, 2))
