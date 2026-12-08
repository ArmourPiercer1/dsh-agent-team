import { readFileSync, writeFileSync } from 'node:fs'
const E = process.argv[2]
const rd = (f) => JSON.parse(readFileSync(`${E}/${f}`, 'utf8'))
const errOf = (f) => { const r = rd(f).result; return r.ok === true ? { ok: true } : r.error }
const short = (e) => e.ok ? 'ok' : `${e.code} | ${e.message} | reason=${e.details?.reason ?? '—'} | cause=${e.details?.cause?.code ?? '—'} | causeDetails=${e.details?.cause?.details === undefined ? 'ABSENT' : JSON.stringify(e.details.cause.details)}`

// B projection summaries
for (const [f, out] of [['B-projection-deny-officer.json', 'B-projection-summary.txt'], ['L5-projection.json', 'L5-summary.txt']]) {
  const j = rd(f); const r = j.result
  let lines = []
  if (r.ok === true) {
    const p = r.value.data.projection
    lines.push(`teamSessionId=${p.teamSessionId} blueprint=${p.blueprint.blueprintId}@${p.blueprint.revision} generation=${p.generation}`)
    lines.push(`memberCount=${p.members.length}`)
    for (const m of p.members) lines.push(`member template=${m.templateId} lifecycle=${m.lifecycle} instanceId=${m.instanceId} childSession=${m.childSessionId ?? '—'}`)
  } else lines.push('ERR ' + short(r.error))
  if (f === 'B-projection-deny-officer.json') {
    // append legacy-plain too
    const j2 = rd('B-projection-legacy-plain.json'); const r2 = j2.result
    lines.push('--- legacy-plain')
    if (r2.ok === true) { const p = r2.value.data.projection; lines.push(`teamSessionId=${p.teamSessionId} blueprint=${p.blueprint.blueprintId}@${p.blueprint.revision} memberCount=${p.members.length}`); for (const m of p.members) lines.push(`member template=${m.templateId} lifecycle=${m.lifecycle}`) }
    else lines.push('ERR ' + short(r2.error))
  }
  writeFileSync(`${E}/${out}`, lines.join('\n') + '\n')
}

// L1 presets summary from the saved reads
{
  const list = rd('L1-presets-list.json').result
  const out = [`list http=200 ok=${list.ok}`]
  if (list.ok) for (const p of list.value.presets) out.push(`preset id=${p.id} order=${p.order} isDefault=${p.isDefault} broken=${p.broken === undefined ? 'field absent' : JSON.stringify(p.broken)}`)
  for (const id of ['team-standard', 'team-cordis']) {
    const r = rd(`L1-presets-read-${id}.json`).result
    if (!r.ok) { out.push(`read ${id} ERR ${r.error.code}`); continue }
    const content = r.value.content
    const lines = String(content).split('\n')
    const idx = lines.findIndex((l) => /tool-schedule/.test(l))
    const window = idx >= 0 ? lines.slice(idx, idx + 12) : []
    const guard = window.find((l) => /pluginPackages/.test(l))
    out.push(`read ${id} ok=true presetKeys=${Object.keys(r.value.agentPreset).join(',')} contentLines=${lines.length} tool-schedule-line=${idx + 1} pluginPackages-guard=${guard ? JSON.stringify(guard.trim()) : 'ABSENT'}`)
  }
  writeFileSync(`${E}/L1-summary.txt`, out.join('\n') + '\n')
}

// L2 revive from host-restart.log
{
  const log = readFileSync(`${E}/host-restart.log`, 'utf8').split('\n')
  const hits = log.map((l, i) => [i + 1, l]).filter(([, l]) => l.includes('ISSUE #826: revived durable Team root'))
  const roots = hits.map(([, l]) => (l.match(/root '([^']+)'/) ?? [])[1])
  const created = ['6381de38-06ea-47c4-a659-9e59c0cc5536', '61518e90-f721-4bf4-a939-14eada6e1212', 'f282f97c-741b-4ec2-8d14-f110d6f077ba', '922b4abe-8ec1-463d-9c59-52d71babcf13']
  const lr = rd('L2-listRoots.json').result
  const live = new Map((lr.ok ? lr.value.data.roots : []).map((r) => [r.rootSessionId ?? r.teamSessionId, r]))
  const out = ['== host-restart.log ISSUE #826 revive lines ==']
  for (const [n, l] of hits) out.push(`line ${n}: ${l.trim()}`)
  out.push(`revived_lines=${hits.length}`)
  out.push('== created roots: revive line count / listRoots live ==')
  for (const r of created) out.push(`${r} revive_lines=${roots.filter((x) => x === r).length} listRoots_live=${live.get(r)?.live === true}`)
  writeFileSync(`${E}/L2-revive.txt`, out.join('\n') + '\n')
}

// K vocabulary table
{
  const rows = [
    ['C', 'team.create', 'C-create-missing.json', 'C-create-missing-2.json'],
    ['D', 'catalog.get', 'D-get-missing.json', 'D-get-missing-2.json'],
    ['E', 'catalog.get rev99', 'E-get-rev99.json', 'E-get-rev99-2.json'],
    ['E', 'team.create rev99', 'E-create-rev99.json', 'E-create-rev99-2.json'],
    ['F', 'catalog.get', 'F-get-broken.json', 'F-get-broken-2.json'],
    ['F', 'team.create', 'F-create-broken.json', 'F-create-broken-2.json'],
    ['F2', 'catalog.get frozen', 'F2-get-frozen.json', 'F2-get-frozen-2.json'],
    ['H1', 'catalog.get EACCES', 'H1-get-eacces.json', 'H1-get-eacces-2.json'],
    ['H1', 'catalog.list EACCES', 'H1-list-eacces.json', null],
    ['H3', 'catalog.list dir 000', 'H3-list-dir.json', 'H3-list-dir-2.json'],
    ['J', 'catalog.get "has space"', 'J-get-space.json', null],
    ['J', 'catalog.get ""', 'J-get-empty.json', null],
    ['J', 'catalog.get "boss@1"', 'J-get-at.json', 'J-get-at-2.json'],
    ['J', 'team.create "boss@1"', 'J-create-at.json', 'J-create-at-2.json'],
    ['I', 'catalog.get v2', 'I-get-v2.json', 'I-get-v2-2.json'],
    ['I', 'catalog.get v99', 'I-get-v99.json', 'I-get-v99-2.json'],
    ['H2', 'catalog.get dirname', 'H2-get-dirname.json', null],
  ]
  const out = ['| probe | call | top-level code | details.reason | details.cause.code | internal-error? | stability |', '|---|---|---|---|---|---|---|']
  for (const [p, call, a, b] of rows) {
    const ea = errOf(a); const eb = b ? errOf(b) : null
    const code = ea.ok ? 'ok' : ea.code
    const reason = ea.ok ? '—' : (ea.details?.reason ?? '—')
    const cause = ea.ok ? '—' : (ea.details?.cause?.code ?? '—')
    const internal = ea.ok ? 'n/a' : (ea.code === 'internal-error' ? 'YES' : 'no')
    let stab = 'single'
    if (eb) stab = JSON.stringify([ea.ok, ea.code, ea.message, ea.details?.reason ?? null, ea.details?.cause?.code ?? null]) === JSON.stringify([eb.ok, eb.code, eb.message, eb.details?.reason ?? null, eb.details?.cause?.code ?? null]) ? '2/2 identical' : 'MISMATCH'
    out.push(`| ${p} | ${call} | ${code} | ${reason} | ${cause} | ${internal} | ${stab} |`)
  }
  writeFileSync(`${E}/K-vocabulary.txt`, out.join('\n') + '\n')
}
console.log('regen done')
