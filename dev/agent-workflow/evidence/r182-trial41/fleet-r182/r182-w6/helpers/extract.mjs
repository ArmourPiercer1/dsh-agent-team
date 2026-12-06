import { readFileSync, readdirSync } from 'node:fs'
const E = process.argv[2]
const files = readdirSync(E).filter(f => f.endsWith('.json')).sort()
for (const f of files) {
  let j
  try { j = JSON.parse(readFileSync(`${E}/${f}`, 'utf8')) } catch { continue }
  const r = j?.result
  const o = { file: f, http: null, ok: r?.ok }
  if (r?.ok === false) { o.code = r.error?.code; o.msg = r.error?.message; o.details = r.error?.details }
  else if (r?.ok === true) {
    const d = r.value?.data
    if (f.includes('catalog-list') || f.includes('list.json') || f.includes('L1-presets-list') || f.includes('listRoots')) o.valueKeys = d === undefined ? Object.keys(r.value ?? {}) : (Array.isArray(d) ? 'array' : Object.keys(d))
  }
  console.log(JSON.stringify(o))
}
