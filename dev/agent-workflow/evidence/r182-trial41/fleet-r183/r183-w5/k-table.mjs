#!/usr/bin/env node
// Round-183 K-table / causeDetails dumper. Usage:
//   node k-table.mjs <E> table
// Prints the K vocabulary table plus a verbatim `details.cause.details` bag for
// every failing call (C0 law) to stdout.
import fs from 'node:fs'
import path from 'node:path'

const E = process.argv[2]
const mode = process.argv[3] ?? 'table'

const calls = [
  ['C', 'team.create does-not-exist-xxx', 'C-create-missing.json'],
  ['C', 'team.create does-not-exist-xxx rep2', 'C-create-missing-rep2.json'],
  ['D', 'catalog.get does-not-exist-xxx', 'D-get-missing.json'],
  ['D', 'catalog.get does-not-exist-xxx rep2', 'D-get-missing-rep2.json'],
  ['E', 'catalog.get r169-deny-officer rev99', 'E-get-rev99.json'],
  ['E', 'catalog.get r169-deny-officer rev99 rep2', 'E-get-rev99-rep2.json'],
  ['E', 'team.create r169-deny-officer rev99', 'E-create-rev99.json'],
  ['E', 'team.create r169-deny-officer rev99 rep2', 'E-create-rev99-rep2.json'],
  ['F', 'catalog.get r182-broken', 'F-get-broken.json'],
  ['F', 'catalog.get r182-broken rep2', 'F-get-broken-rep2.json'],
  ['F', 'team.create r182-broken', 'F-create-broken.json'],
  ['F', 'team.create r182-broken rep2', 'F-create-broken-rep2.json'],
  ['H', 'catalog.get r182-io EACCES', 'H1-get-eacces.json'],
  ['H', 'catalog.get r182-io EACCES rep2', 'H1-get-eacces-rep2.json'],
  ['H', 'catalog.list EACCES file', 'H1-list-eacces.json'],
  ['H', 'catalog.get r182-io dir-name', 'H2-get-dirname.json'],
  ['H', 'catalog.list EACCES dir', 'H3-list-dir.json'],
  ['H', 'catalog.list EACCES dir rep2', 'H3-list-dir-rep2.json'],
  ['I', 'catalog.get r182-v99', 'I-get-v99.json'],
  ['I', 'catalog.get r182-v99 rep2', 'I-get-v99-rep2.json'],
  ['I', 'catalog.get r182-v2', 'I-get-v2.json'],
  ['I', 'catalog.get r182-v2 rep2', 'I-get-v2-rep2.json'],
  ['J', 'catalog.get "has space"', 'J-get-space.json'],
  ['J', 'catalog.get "has space" rep2', 'J-get-space-rep2.json'],
  ['J', 'catalog.get ""', 'J-get-empty.json'],
  ['J', 'catalog.get "" rep2', 'J-get-empty-rep2.json'],
  ['J', 'catalog.get boss@1', 'J-get-at.json'],
  ['J', 'catalog.get boss@1 rep2', 'J-get-at-rep2.json'],
  ['J', 'team.create boss@1', 'J-create-at.json'],
  ['J', 'team.create boss@1 rep2', 'J-create-at-rep2.json'],
]

const read = (f) => {
  try { return JSON.parse(fs.readFileSync(path.join(E, f), 'utf8')) } catch { return null }
}

const rows = []
for (const [probe, call, file] of calls) {
  const j = read(file)
  if (j === null) { rows.push({ probe, call, file, missing: true }); continue }
  const e = j?.result?.error
  const details = e?.details
  const bag = details?.cause?.details
  rows.push({
    probe, call, file,
    http: (() => { try { return fs.readFileSync(path.join(E, file + '.http'), 'utf8').trim() } catch { return '?' } })(),
    ok: j?.result?.ok,
    code: e?.code ?? null,
    message: e?.message ?? null,
    reason: details?.reason ?? null,
    causeCode: details?.cause?.code ?? null,
    internal: e?.code === 'internal-error',
    bagPresent: bag !== undefined,
    bag: bag === undefined ? null : bag,
  })
}

if (mode === 'details') {
  for (const r of rows) {
    if (r.missing) { console.log(`${r.file}\t<MISSING FILE>`); continue }
    if (r.ok === true) { console.log(`${r.file}\t<ok:true, no error bag>`); continue }
    console.log(`${r.file}\t${r.bagPresent ? JSON.stringify(r.bag) : 'ABSENT'}`)
  }
} else if (mode === 'json') {
  console.log(JSON.stringify(rows, null, 2))
} else {
  console.log('probe|call|http|top-level code|details.reason|details.cause.code|internal-error?|cause.details present?')
  for (const r of rows) {
    if (r.missing) { console.log(`${r.probe}|${r.call}|?|<missing ${r.file}>|—|—|?|?`); continue }
    console.log(`${r.probe}|${r.call}|${r.http}|${r.code ?? '(ok)'}|${r.reason ?? '—'}|${r.causeCode ?? '—'}|${r.internal ? 'YES' : 'no'}|${r.bagPresent ? 'yes' : 'ABSENT'}`)
  }
  console.log('')
  console.log('== cause.details verbatim ==')
  for (const r of rows) {
    if (r.missing || r.ok === true) continue
    console.log(`${r.file}: ${r.bagPresent ? JSON.stringify(r.bag) : 'ABSENT'}`)
  }
  console.log('')
  console.log('== stability (rep1 vs rep2) ==')
  const pairs = [
    ['C', 'C-create-missing.json', 'C-create-missing-rep2.json'],
    ['D', 'D-get-missing.json', 'D-get-missing-rep2.json'],
    ['E-get', 'E-get-rev99.json', 'E-get-rev99-rep2.json'],
    ['E-create', 'E-create-rev99.json', 'E-create-rev99-rep2.json'],
    ['F-get', 'F-get-broken.json', 'F-get-broken-rep2.json'],
    ['F-create', 'F-create-broken.json', 'F-create-broken-rep2.json'],
    ['H1-get', 'H1-get-eacces.json', 'H1-get-eacces-rep2.json'],
    ['H3-list', 'H3-list-dir.json', 'H3-list-dir-rep2.json'],
    ['I-v99', 'I-get-v99.json', 'I-get-v99-rep2.json'],
    ['I-v2', 'I-get-v2.json', 'I-get-v2-rep2.json'],
    ['J-space', 'J-get-space.json', 'J-get-space-rep2.json'],
    ['J-empty', 'J-get-empty.json', 'J-get-empty-rep2.json'],
    ['J-at', 'J-get-at.json', 'J-get-at-rep2.json'],
    ['J-create-at', 'J-create-at.json', 'J-create-at-rep2.json'],
  ]
  for (const [name, a, b] of pairs) {
    const A = read(a), B = read(b)
    const sig = (j) => JSON.stringify([j?.result?.error?.code ?? null, j?.result?.error?.details?.cause?.code ?? null, j?.result?.error?.details?.cause?.details ?? null])
    console.log(`${name} ${sig(A) === sig(B) ? 'STABLE' : 'UNSTABLE'} ${sig(A)}`)
  }
}
