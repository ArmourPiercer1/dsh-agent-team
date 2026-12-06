// Dump the wire failure envelope for the given response JSON files, with the
// round-183 key of interest: error.details.cause.details (verbatim; null when absent).
import { readFileSync } from 'node:fs'

const files = process.argv.slice(2)
for (const f of files) {
  let j
  try { j = JSON.parse(readFileSync(f, 'utf8')) } catch { continue }
  const r = j?.result
  if (!r || r.ok !== false) continue
  const e = r.error ?? {}
  const cause = e.details?.cause
  const cd = cause !== undefined && Object.prototype.hasOwnProperty.call(cause, 'details')
    ? cause.details
    : null
  console.log(JSON.stringify({
    file: f.split('/').pop(),
    code: e.code ?? null,
    msg: e.message ?? null,
    reason: e.details?.reason ?? null,
    causeCode: cause?.code ?? null,
    causeDetails: cd,
  }))
}
