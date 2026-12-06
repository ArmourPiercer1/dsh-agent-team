#!/usr/bin/env node
// r182-w5 L3 boot-window probe: authenticate and fire team.create as early as
// possible after the launch URL was detected in the boot log; retry on the
// documented SPA 405 until /team-remote is mounted (or the 10 s window closes).
// Never prints the token. Reads START_NS (ns since epoch captured the instant
// the URL line was found), ORIGIN, TOKEN, ROOT, BLUEPRINT, WORKSPACE.
import { randomBytes } from 'node:crypto'

const ORIGIN = process.env.ORIGIN
const TOKEN = process.env.TOKEN
const START_NS = process.env.START_NS ? BigInt(process.env.START_NS) : null
if (!ORIGIN || !TOKEN) { console.error('ORIGIN/TOKEN missing'); process.exit(2) }
const nowNs = () => BigInt(Date.now()) * 1000000n
const msSince = () => (START_NS === null ? null : Number(nowNs() - START_NS) / 1e6)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const t0 = Date.now()
let cookie = ''
let authStatus = 0
try {
  const res = await fetch(`${ORIGIN}/?token=${TOKEN}`, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
  authStatus = res.status
  const sc = res.headers.get('set-cookie')
  cookie = sc === null ? '' : sc.split(';', 1)[0]
} catch (e) {
  console.error('auth failed', String(e))
}
const authMs = Date.now() - t0

const attempts = []
let final = null
const deadline = t0 + 10000
while (true) {
  const firedAtMs = Math.round(msSince() ?? 0)
  const began = Date.now()
  let status = 0
  let body = null
  let err = null
  try {
    const res = await fetch(`${ORIGIN}/team-remote/team.create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: `bw-${randomBytes(5).toString('hex')}`,
        method: 'team.create',
        payload: {
          version: 2,
          params: {
            rootSessionId: process.env.ROOT,
            blueprintId: process.env.BLUEPRINT,
            blueprintRevision: 1,
            workspace: process.env.WORKSPACE,
          },
        },
      }),
      signal: AbortSignal.timeout(20000),
    })
    status = res.status
    const text = await res.text()
    try { body = text === '' ? null : JSON.parse(text) } catch { body = { nonJsonBody: text.slice(0, 400) } }
  } catch (e) {
    err = String(e)
  }
  const wall = Date.now() - began
  attempts.push({ attempt: attempts.length + 1, url_to_post_ms: firedAtMs, http: status, wall_ms: wall, curl_error: err, body })
  final = attempts[attempts.length - 1]
  if (status === 200 && body?.result !== undefined) break
  if (Date.now() >= deadline) break
  await sleep(100)
}

const out = {
  probe: 'L3-boot-window',
  rootSessionId: process.env.ROOT,
  blueprintId: process.env.BLUEPRINT,
  auth_http: authStatus,
  auth_ms: authMs,
  attempts: attempts.length,
  first_attempt: attempts[0],
  success_attempt: final?.body?.result?.ok === true ? final : null,
  http: final?.http,
  wall_ms: final?.wall_ms,
  total_ms: Date.now() - t0,
  body: final?.body,
}
console.log(JSON.stringify(out, null, 2))
if (final?.body?.result?.ok === true) process.exit(0)
process.exit(3)
