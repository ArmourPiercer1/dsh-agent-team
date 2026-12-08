#!/usr/bin/env node
/**
 * e2e-driver.mjs — round-138 issues #830 + #825 LIVE E2E (scratch driver, NOT shipped).
 *
 * Measures, on the STOCK round-134 trial install (profile layer composed by
 * docs/trial/install-trial-profile.sh, blueprint = docs/trial/trial-team.v5.yaml,
 * `reviewRouting.enabled: true`, row `alpha6ReviewRouting: true`):
 *
 *   1. the INSTALLED row carries the Alpha.6 opt-in + an absolute wake-intent path;
 *   2. a Leader creates a real Worker instance (durable row + real child session);
 *   3. the Worker runs a REAL confined shell command (`printf` sentinel, read back)
 *      — the issue #830 authorization actually authorizes execution;
 *   4. the Worker's `approvals/` write raises a durable ask that becomes a REAL
 *      Alpha.6 approval CASE LEG (not a case-less row) and wakes the Officer;
 *   5. the Leader can SEE the pending case through `team_list_pending_control`
 *      while it is pending (the notice Alpha.6 promises; there is no push);
 *   6. the Officer's allow EXECUTES the write (file + content on disk) and its
 *      deny REFUSES the second write with the typed admission code (file absent);
 *   7. durable wake facts (`team-review-wake-routed`/`-delivered`) and case
 *      decision rows exist for BOTH asks.
 *
 * MODEL: scripted mock (`packages/tools/harness/mock-deepseek.mjs`) — labelled as
 * such in every artifact. The mock's ONLY timing influence is a bounded wait for
 * the marker the driver writes after the Leader's pending-list answer; it never
 * fabricates a decision.
 *
 * Usage: node e2e-driver.mjs <outDir>   (DSH_HOME must already be provisioned)
 */
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { startMockModel } from '../../packages/tools/harness/mock-deepseek.mjs'
import { parseBlueprintV5 } from '../../packages/runtime/dist/packages/domain/blueprint/src/blueprint-v5.js'
import { parse as parseYaml } from 'yaml'

const OUT = resolve(process.argv[2] ?? '.artifacts/r138-live/e2e')
mkdirSync(OUT, { recursive: true })
const WORKTREE = process.cwd()
const DSH_HOME = resolve(process.env.DSH_HOME ?? join(WORKTREE, '.artifacts/r138-live/home'))
if (!DSH_HOME.startsWith(join(WORKTREE, '.artifacts'))) {
  throw new Error(`refusing to run against DSH_HOME outside the worktree scratch area: ${DSH_HOME}`)
}
const PORT = 3187
const ORIGIN = `http://127.0.0.1:${PORT}`
const WORKSPACE = join(DSH_HOME, 'trial-workspace')
const APPROVALS = join(WORKSPACE, 'approvals')
const NONCE = `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
const SENTINEL = `R138-BASH-${NONCE}`
const ACK_TEXT = `R138-ACK-${NONCE}`
const DENY_TEXT = `R138-DENIED-${NONCE}`
const M_DELEGATE = `R138-DELEGATE-${NONCE}`
const M_PENDING = `R138-PENDING-${NONCE}`
const WORKER_DONE = `R138-WORKER-DONE-${NONCE}`
const MARKER = join(OUT, 'leader-pending-listed')

const CALL_DELEGATE = `r138-delegate-${NONCE}`
const CALL_PENDING = `r138-pending-${NONCE}`
const CALL_BASH = `r138-bash-${NONCE}`
const CALL_WRITE_ACK = `r138-write-ack-${NONCE}`
const CALL_WRITE_DENY = `r138-write-deny-${NONCE}`

const lines = []
const log = (line) => {
  const rendered = `${new Date().toISOString()} ${line}`
  lines.push(rendered)
  console.log(rendered)
}
const writeJson = (name, value) =>
  writeFileSync(join(OUT, name), `${JSON.stringify(value, null, 2)}\n`)

let ROOT = null
let OFFICER_INSTANCE = null
let WORKS = 0

function wireText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text ?? part?.content ?? ''))
      .join('\n')
  }
  if (content && typeof content === 'object') return content.text ?? JSON.stringify(content)
  return ''
}

/** Bounded wait for the driver's marker file (the ONLY timing influence). */
async function waitForMarker(timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(MARKER)) return true
    await new Promise((r) => setTimeout(r, 250))
  }
  return false
}

function makeDecide() {
  return async (ctx) => {
    const body = ctx?.req ?? ctx
    const msgs = Array.isArray(body?.messages) ? body.messages : []
    const systemText = wireText(body?.system) || wireText(msgs.find((m) => m?.role === 'system')?.content)
    const isRoot = systemText.includes('[team-root-context')
    const isWorker = systemText.includes('You are the Worker')
    const isOfficer = systemText.includes('You are the Officer')
    const userMsgs = msgs.filter((m) => m && m.role === 'user')
    const lastUserText = wireText(userMsgs.at(-1)?.content)
    if (lastUserText.startsWith('Generate the session title')) {
      return { kind: 'text', content: `R138 title ${NONCE}` }
    }
    const issued = (callId) => JSON.stringify(msgs).includes(callId)
    // The DeepSeek Messages wire shape: a tool result is a `user` message carrying
    // `tool_result` content blocks (`tool_use_id`), not an OpenAI `tool` message.
    const resultIds = new Set()
    for (const message of msgs) {
      if (!Array.isArray(message?.content)) continue
      for (const block of message.content) {
        if (block?.type === 'tool_result' && typeof block.tool_use_id === 'string') resultIds.add(block.tool_use_id)
      }
    }

    // ── Officer ──────────────────────────────────────────────────────────────
    if (isOfficer) {
      // Only the LAST user turn's tool results describe where this turn stands. Scanning the whole
      // history made a SECOND wake look "already resolved" by the first turn's tool result, so the
      // deny arm never got a decision (measured round 138, second live run).
      const lastUserBlocks = Array.isArray(userMsgs.at(-1)?.content) ? userMsgs.at(-1).content : []
      const thisTurnResolved = lastUserBlocks.some((block) => block?.type === 'tool_result'
        && typeof block.tool_use_id === 'string' && block.tool_use_id.startsWith('r138-resolve-'))
      if (thisTurnResolved) {
        return { kind: 'text', content: `R138-OFFICER-RESOLVED-${NONCE}` }
      }
      const wakeText = [...userMsgs].reverse().map((m) => wireText(m.content))
        .find((text) => text.includes('[team-review-wake')) ?? ''
      if (wakeText !== '') {
        const requestId = (wakeText.match(/^- (\S+)$/mu) ?? [])[1]
          ?? (wakeText.match(/requestId: (\S+)/u) ?? [])[1]
        if (requestId === undefined) {
          return { kind: 'text', content: `R138-OFFICER-NO-REQUESTID-${NONCE}` }
        }
        WORKS += 1
        const ordinal = WORKS
        const decideAs = ordinal === 1 ? 'allow' : 'deny'
        if (ordinal === 1) {
          // The driver writes the marker after the Leader's pending-list answer is
          // observed; a bounded wait keeps the pending case visible long enough to
          // be seen. It never changes the decision.
          const seen = await waitForMarker(60_000)
          log(`officer wake #${ordinal} for ${requestId}: leader-pending marker ${seen ? 'observed' : 'TIMED OUT'}`)
        }
        return {
          kind: 'tool-call',
          toolCalls: [{
            id: `r138-resolve-${ordinal}-${NONCE}`,
            name: 'team_resolve_control',
            arguments: JSON.stringify({
              rootSessionId: ROOT,
              requestToken: `r138-resolve-req-${ordinal}-${NONCE}`,
              requestId,
              decision: decideAs,
              note: decideAs === 'allow'
                ? 'round-138 live check: the workspace approval write is in lane'
                : 'round-138 live check: the second write is refused for the deny arm',
            }),
          }],
        }
      }
      return { kind: 'text', content: `R138-OFFICER-IDLE-${NONCE}` }
    }

    // ── Worker ───────────────────────────────────────────────────────────────
    if (isWorker) {
      if (resultIds.has(CALL_WRITE_DENY)) {
        return { kind: 'text', content: `${WORKER_DONE} worker finished the delegated task` }
      }
      if (resultIds.has(CALL_WRITE_ACK)) {
        return {
          kind: 'tool-call',
          toolCalls: [{
            id: CALL_WRITE_DENY,
            name: 'write',
            arguments: JSON.stringify({
              file_path: join(APPROVALS, 'denied.txt'),
              content: `${DENY_TEXT}\n`,
            }),
          }],
        }
      }
      if (resultIds.has(CALL_BASH)) {
        return {
          kind: 'tool-call',
          toolCalls: [{
            id: CALL_WRITE_ACK,
            name: 'write',
            arguments: JSON.stringify({
              file_path: join(APPROVALS, 'ack.txt'),
              content: `${ACK_TEXT}\n`,
            }),
          }],
        }
      }
      if (!issued(CALL_BASH)) {
        return {
          kind: 'tool-call',
          toolCalls: [{
            id: CALL_BASH,
            name: 'bash',
            arguments: JSON.stringify({
              command: `cd ${JSON.stringify(WORKSPACE)} && mkdir -p approvals && printf '${SENTINEL}\\n' > r138-sentinel.txt && cat r138-sentinel.txt`,
            }),
          }],
        }
      }
      return { kind: 'text', content: `${WORKER_DONE} worker echo` }
    }

    // ── Leader (root) ────────────────────────────────────────────────────────
    if (isRoot) {
      if (resultIds.has(CALL_DELEGATE) && !resultIds.has(CALL_PENDING)) {
        const text = [...userMsgs].reverse().map((m) => wireText(m.content))
          .find((t) => t.includes(M_PENDING)) ?? ''
        if (text !== '' && !issued(CALL_PENDING)) {
          return {
            kind: 'tool-call',
            toolCalls: [{
              id: CALL_PENDING,
              name: 'team_list_pending_control',
              arguments: JSON.stringify({
                rootSessionId: ROOT,
                requestToken: `r138-pending-req-${NONCE}`,
              }),
            }],
          }
        }
        return { kind: 'text', content: `${M_DELEGATE}_LEAD_ACK` }
      }
      if (resultIds.has(CALL_PENDING)) return { kind: 'text', content: `${M_PENDING}_LEAD_ACK` }
      if (resultIds.size > 0) return { kind: 'text', content: `${NONCE}_LEAD_ACK` }
      const text = [...userMsgs].reverse().map((m) => wireText(m.content))
        .find((t) => t.includes(M_DELEGATE) || t.includes(M_PENDING)) ?? ''
      if (text.includes(M_DELEGATE) && !issued(CALL_DELEGATE)) {
        return {
          kind: 'tool-call',
          toolCalls: [{
            id: CALL_DELEGATE,
            name: 'team_delegate',
            arguments: JSON.stringify({
              rootSessionId: ROOT,
              requestToken: `r138-delegate-req-${NONCE}`,
              delegationTemplateId: 'worker',
              label: `r138-worker-${NONCE}`,
              taskSummary: 'prove confined execution + the approvals ask lane',
              prompt: [
                `R138 worker task ${NONCE}.`,
                `1. Run one shell command that writes the sentinel ${SENTINEL} to r138-sentinel.txt in your workspace and reads it back.`,
                `2. Write approvals/ack.txt with the content ${ACK_TEXT}.`,
                `3. Write approvals/denied.txt with the content ${DENY_TEXT}.`,
                'Report exactly what the runtime did with each call.',
              ].join('\n'),
            }),
          }],
        }
      }
      if (text.includes(M_PENDING) && !issued(CALL_PENDING)) {
        return {
          kind: 'tool-call',
          toolCalls: [{
            id: CALL_PENDING,
            name: 'team_list_pending_control',
            arguments: JSON.stringify({
              rootSessionId: ROOT,
              requestToken: `r138-pending-req-${NONCE}`,
            }),
          }],
        }
      }
      return { kind: 'text', content: `${NONCE}_LEAD_DEFAULT` }
    }
    return { kind: 'text', content: `${NONCE}_DEFAULT` }
  }
}

const fetchJson = async (url, init, timeoutMs) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  const text = await res.text()
  let body = null
  try {
    body = text === '' ? null : JSON.parse(text)
  } catch {
    body = { nonJsonBody: text.slice(0, 800) }
  }
  return { status: res.status, body }
}

async function authenticate(origin, token) {
  const res = await fetch(`${origin}/?token=${token}`, { redirect: 'manual', signal: AbortSignal.timeout(30_000) })
  const setCookie = res.headers.get('set-cookie')
  if (res.status !== 303 || setCookie === null) {
    throw new Error(`auth returned HTTP ${res.status} (expected 303 + set-cookie)`)
  }
  return setCookie.split(';', 1)[0]
}

const CALLS = []
let cookie = ''
async function remoteCall(method, params, version) {
  const entry = { at: new Date().toISOString(), method, version, status: null, body: null }
  CALLS.push(entry)
  const { status, body } = await fetchJson(`${ORIGIN}/team-remote/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `r138-${randomBytes(6).toString('hex')}`,
      method,
      payload: { version, params },
    }),
  }, 90_000)
  entry.status = status
  entry.body = body
  return { status, body }
}

async function apiPrompt(sessionId, text) {
  const { status, body } = await fetchJson(`${ORIGIN}/api/session/prompt`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `r138-${randomBytes(6).toString('hex')}`,
      method: 'session/prompt',
      payload: {
        args: {
          request: {
            requestId: `r138-${randomBytes(6).toString('hex')}`,
            sessionId,
            mode: 'queue',
            content: [{ type: 'text', text }],
          },
        },
      },
    }),
  }, 240_000)
  return { status, body }
}

async function apiCreate(sessionId, cwd) {
  const { status, body } = await fetchJson(`${ORIGIN}/api/session/create`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `r138-${randomBytes(6).toString('hex')}`,
      method: 'session/create',
      payload: { args: { request: { sessionId, cwd } } },
    }),
  }, 60_000)
  return { status, body }
}

function decompressZstdStream(buf) {
  const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
  const starts = []
  let off = 0
  for (;;) {
    const i = buf.indexOf(MAGIC, off)
    if (i === -1) break
    starts.push(i)
    off = i + 4
  }
  if (starts.length === 0) throw new Error('no zstd frame in stream')
  const bounds = [...starts, buf.length]
  const parts = []
  let pending
  for (let k = 0; k < bounds.length - 1; k++) {
    const chunk = buf.subarray(bounds[k], bounds[k + 1])
    const candidate = pending === undefined ? chunk : Buffer.concat([pending, chunk])
    try {
      parts.push(zstdDecompressSync(candidate))
      pending = undefined
    } catch {
      pending = candidate
    }
  }
  if (pending !== undefined) parts.push(zstdDecompressSync(pending))
  return Buffer.concat(parts)
}

function walk(dir, acc) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path, acc)
    else acc.push({ name: entry.name, path })
  }
  return acc
}

function findSessionFile(sessionId) {
  const root = join(DSH_HOME, 'sessions')
  if (!existsSync(root)) return null
  for (const entry of walk(root, [])) {
    if (!entry.name.endsWith('.jsonl.zstd')) continue
    try {
      const buf = readFileSync(entry.path)
      const first = zstdDecompressSync(buf).toString('utf8').split('\n').find((l) => l !== '')
      const header = first === undefined ? null : JSON.parse(first)
      if (header && header.id === sessionId) return { file: entry.path, header, buffer: buf }
    } catch {
      // not a session log
    }
  }
  return null
}

function readSessionLog(sessionId) {
  const found = findSessionFile(sessionId)
  if (found === null) return null
  const text = decompressZstdStream(found.buffer).toString('utf8')
  const parsed = []
  for (const line of text.split('\n')) {
    if (line === '') continue
    try {
      parsed.push(JSON.parse(line))
    } catch {
      parsed.push({ unparsed: line.slice(0, 200) })
    }
  }
  return { lines: parsed, file: found.file, header: found.header }
}

async function waitForLogLine(sessionId, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const rec = readSessionLog(sessionId)
    if (rec !== null) {
      for (const line of rec.lines) if (predicate(line)) return line
    }
    if (Date.now() >= deadline) return null
    await new Promise((r) => setTimeout(r, 1000))
  }
}

async function waitForValue(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = fn()
    if (value !== null && value !== undefined) return value
    if (Date.now() >= deadline) {
      log(`TIMEOUT waiting for ${label}`)
      return null
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
}

function toolResultIsError(line) {
  return line?.data?.isError === true || line?.data?.message?.isError === true
}
function resultCallId(line) {
  const data = line?.data
  return data?.callId ?? data?.toolCallId ?? data?.message?.toolCallId ?? null
}

function readTeamDomain() {
  const file = join(DSH_HOME, 'storages', 'team_domain.json')
  if (!existsSync(file)) return null
  const doc = JSON.parse(readFileSync(file, 'utf8'))
  const tables = doc?.tables ?? {}
  const parse = (v) => {
    try {
      return typeof v === 'string' ? JSON.parse(v) : v
    } catch {
      return null
    }
  }
  const table = (name) => Object.fromEntries(
    Object.entries(tables[name] ?? {}).map(([k, v]) => [k, parse(v)]),
  )
  const ledger = table('ledger')
  return {
    file,
    tables: Object.keys(tables),
    teamSessions: table('team_sessions'),
    memberInstances: table('member_instances'),
    ledger,
    ledgerRows: Object.entries(ledger).map(([k, v]) => ({ key: k, row: v })),
  }
}

/** All durable control rows (requests/decisions/consumption) for one root. */
function controlRowsOf(domain, root) {
  return (domain?.ledgerRows ?? [])
    .map(({ row }) => row)
    .filter((row) => row !== null && typeof row === 'object' && row.rootSessionId === root
      && typeof row.factType === 'string' && row.factType.startsWith('control-'))
}

function caseLegsOf(domain, root) {
  return controlRowsOf(domain, root)
    .filter((row) => row.factType === 'control-request-recorded'
      && typeof row.payload?.approvalCaseId === 'string')
}

function decisionRowsFor(domain, root, requestId) {
  return controlRowsOf(domain, root)
    .filter((row) => row.factType === 'control-decision-recorded' && row.payload?.requestId === requestId)
}

function ledgersOf(domain, root, factType) {
  return (domain?.ledgerRows ?? [])
    .map(({ row }) => row)
    .filter((row) => row?.rootSessionId === root && row?.factType === factType)
}

function childSessionIdFor(rootSessionId, instanceId) {
  return `session-team-child-${createHash('sha256')
    .update(`${rootSessionId}\u0000${instanceId}`)
    .digest('hex')
    .slice(0, 32)}`
}

function remoteValue(res) {
  const body = res.body
  if (body === null) return null
  if (body?.error !== undefined) return null
  return body?.payload?.result?.value?.data ?? body?.result?.value?.data
    ?? body?.payload?.result?.value ?? body?.result?.value ?? body?.value ?? body
}

function textOfToolResult(line) {
  const content = line?.data?.message?.content ?? line?.data?.content
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n')
  }
  if (typeof content === 'string') return content
  return JSON.stringify(line?.data ?? null)
}

// ── main ────────────────────────────────────────────────────────────────────
const hostLog = join(OUT, 'host.log')
let host
let mock
const results = {}
const checks = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: Boolean(ok), detail })
  log(`CHECK ${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail ?? ''}`)
  if (!ok) results.failed = true
}

try {
  if (!existsSync(join(DSH_HOME, 'profiles/web/cordis.patch.yml'))) {
    throw new Error(`no provisioned trial profile at ${DSH_HOME}`)
  }

  // 0. the STOCK install's own opt-in, read before boot
  const layerText = readFileSync(join(DSH_HOME, 'profiles/web/cordis.patch.yml'), 'utf8')
  const layer = parseYaml(layerText)
  const teamRow = Array.isArray(layer) ? layer.find((e) => e?.id === 'dsh-agent-team') : undefined
  const rowConfig = teamRow?.config ?? {}
  check('the installed profile row opts into Alpha.6 review routing',
    rowConfig.alpha6ReviewRouting === true,
    `alpha6ReviewRouting=${JSON.stringify(rowConfig.alpha6ReviewRouting)}`)
  check('the installed row carries an ABSOLUTE wake-intent path',
    typeof rowConfig.alpha6WakeIntentPath === 'string' && rowConfig.alpha6WakeIntentPath.startsWith('/'),
    `alpha6WakeIntentPath=${JSON.stringify(rowConfig.alpha6WakeIntentPath)}`)
  const authored = parseBlueprintV5(String(rowConfig.blueprintSource ?? ''))
  const bindings = Array.isArray(authored?.toolBindings) ? authored.toolBindings : []
  const bashBinding = bindings.find((b) => b?.owner === 'dsh.subprocess' && b?.name === 'bash')
  const writeBinding = bindings.find((b) => b?.owner === 'dsh.fs' && b?.name === 'write')
  check('the INSTALLED blueprint carries the #830 execution authorization (bash, confined-subprocess)',
    bashBinding?.authorization === 'allow'
      && bashBinding?.execution?.executionBoundary === 'confined-subprocess',
    JSON.stringify(bashBinding ?? null))
  check('the INSTALLED blueprint carries the #825 reviewable write binding',
    writeBinding?.authorization === 'allow'
      && Array.isArray(writeBinding?.io?.write?.ask)
      && writeBinding.io.write.ask.length === 1,
    JSON.stringify(writeBinding ?? null))
  results.installedLayer = {
    alpha6ReviewRouting: rowConfig.alpha6ReviewRouting,
    alpha6WakeIntentPath: rowConfig.alpha6WakeIntentPath,
    toolBindings: bindings,
  }
  writeJson('installed-layer.json', results.installedLayer)

  mock = await startMockModel({ port: 0, decide: makeDecide(), log: (l) => log(`mock: ${l}`) })
  log(`SCRIPTED MOCK model on 127.0.0.1:${mock.port} (not a real model)`)

  host = spawn(join(WORKTREE, 'node_modules/.bin/dsh'), [
    'web', '--port', String(PORT), '--host', '127.0.0.1', '--no-open',
  ], {
    cwd: WORKTREE,
    env: {
      ...process.env,
      DSH_HOME,
      DEEPSEEK_BASE_URL: `http://127.0.0.1:${mock.port}`,
      DEEPSEEK_API_KEY: 'r138-mock-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let hostStdout = ''
  host.stdout.on('data', (b) => { hostStdout += b.toString() })
  host.stderr.on('data', (b) => { hostStdout += b.toString() })

  const deadline = Date.now() + 180_000
  let token = null
  while (Date.now() < deadline && token === null) {
    const m = hostStdout.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+)/)
    if (m) token = m[1].slice(m[1].indexOf('token=') + 6)
    else await new Promise((r) => setTimeout(r, 500))
  }
  if (token === null) throw new Error(`host did not print a URL — log:\n${hostStdout.slice(-2000)}`)
  const mountDeadline = Date.now() + 120_000
  while (Date.now() < mountDeadline) {
    if (hostStdout.includes('remote mount: MOUNTED')) break
    if (hostStdout.includes('bootstrap FAILED')) {
      writeFileSync(hostLog, hostStdout)
      throw new Error(`team row bootstrap FAILED — log:\n${hostStdout.slice(-3000)}`)
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  if (!hostStdout.includes('remote mount: MOUNTED')) {
    writeFileSync(hostLog, hostStdout)
    throw new Error('the /team-remote channel never mounted (no MOUNTED line within 120s)')
  }
  writeFileSync(hostLog, hostStdout)
  log(`host booted on ${ORIGIN} (token redacted in evidence); /team-remote MOUNTED`)
  cookie = await authenticate(ORIGIN, token)
  log('auth cookie exchanged')
  results.boot = {
    origin: ORIGIN,
    dshHome: DSH_HOME,
    mockPort: mock.port,
    model: 'scripted mock (mock-deepseek.mjs) — NOT a real model',
  }

  // 1. ordinary source session → handoff.create materializes the trial team
  const SRC = `session-r138-src-${NONCE}`
  const srcCreate = await apiCreate(SRC, WORKSPACE)
  check('ordinary source session created on the public chat path',
    srcCreate.status === 200 && srcCreate.body?.result?.ok === true,
    `status=${srcCreate.status}`)
  const srcPrompt = await apiPrompt(SRC, `R138 source turn ${NONCE}: briefly note the workspace.`)
  check('ordinary source session accepted its first turn',
    srcPrompt.status === 200 && srcPrompt.body?.result?.ok === true,
    `status=${srcPrompt.status}`)

  const handoffToken = `r138-handoff-${NONCE}`
  let handoffRes = await remoteCall('handoff.create', { sourceSessionId: SRC, requestToken: handoffToken }, 1)
  for (let attempt = 0; attempt < 60; attempt++) {
    const bodyText = JSON.stringify(handoffRes.body ?? {})
    if (!bodyText.includes('runtime-not-ready')) break
    await new Promise((r) => setTimeout(r, 1000))
    handoffRes = await remoteCall('handoff.create', { sourceSessionId: SRC, requestToken: handoffToken }, 1)
  }
  const handoffState = remoteValue(handoffRes)?.state
  ROOT = handoffState?.team?.rootSessionId
  check('handoff.create materialized the trial team (source → live Leader root)',
    handoffRes.status === 200
      && (handoffState?.kind === 'completed' || handoffState?.kind === 'completed-without-handoff')
      && typeof ROOT === 'string',
    `status=${handoffRes.status} ${JSON.stringify(handoffState ?? handoffRes.body).slice(0, 700)}`)
  if (typeof ROOT !== 'string') throw new Error('handoff.create did not produce a team root')
  results.handoff = { sourceSessionId: SRC, state: handoffState, rootSessionId: ROOT }
  writeJson('handoff.json', results.handoff)

  const officerRow = await waitForValue(() => {
    const domain = readTeamDomain()
    if (domain === null) return null
    return Object.entries(domain.memberInstances)
      .filter(([, row]) => row !== null && row.rootSessionId === ROOT && row.templateId === 'officer')
      .map(([key, row]) => ({ key, row }))[0] ?? null
  }, 120_000, 'the Officer MemberInstance row')
  check('the Officer is provisioned at create (durable row + real child session)',
    officerRow !== null && typeof officerRow.row.instanceId === 'string'
      && /^inst-/u.test(officerRow.row.instanceId)
      && typeof officerRow.row.childSessionId === 'string',
    JSON.stringify(officerRow ?? null))
  if (officerRow === null) throw new Error('no Officer row after handoff')
  OFFICER_INSTANCE = officerRow.row.instanceId
  const officerSessionId = officerRow.row.childSessionId ?? childSessionIdFor(ROOT, OFFICER_INSTANCE)
  results.officer = { instanceId: OFFICER_INSTANCE, sessionId: officerSessionId }

  // 2. the Leader delegates the real task (async: the call returns on admission)
  const delegPrompt = await apiPrompt(ROOT, `R138 ${M_DELEGATE}: delegate the worker task now.`)
  check('the Leader accepted the delegation turn',
    delegPrompt.status === 200 && delegPrompt.body?.result?.ok === true,
    `status=${delegPrompt.status}`)
  const delegateRes = await waitForLogLine(ROOT,
    (l) => l?.type === 'tool/result' && resultCallId(l) === CALL_DELEGATE, 180_000)
  check('team_delegate admitted the work to a real Worker instance',
    delegateRes !== null && !toolResultIsError(delegateRes),
    `${textOfToolResult(delegateRes).slice(0, 900)}`)
  results.delegate = { result: delegateRes?.data ?? null }

  const workerRow = await waitForValue(() => {
    const domain = readTeamDomain()
    if (domain === null) return null
    return Object.entries(domain.memberInstances)
      .filter(([, row]) => row !== null && row.rootSessionId === ROOT
        && row.templateId === 'worker'
        && typeof row.childSessionId === 'string'
        && row.childSessionId !== '')
      .map(([key, row]) => ({ key, row }))[0] ?? null
  }, 180_000, 'the Worker MemberInstance row')
  check('the Worker exists as a durable MemberInstance with a real child session',
    workerRow !== null && typeof workerRow.row.instanceId === 'string',
    JSON.stringify(workerRow ?? null))
  if (workerRow === null) throw new Error('no Worker row after delegation')
  const workerInstanceId = workerRow.row.instanceId
  const workerSessionId = workerRow.row.childSessionId
  const workerLog = readSessionLog(workerSessionId)
  check('the Worker child session is a REAL DSH session artifact',
    workerLog !== null && workerLog.header?.id === workerSessionId,
    JSON.stringify(workerLog === null ? null : { id: workerLog.header?.id, cwd: workerLog.header?.cwd }))
  results.worker = { instanceId: workerInstanceId, sessionId: workerSessionId }

  // 3. the Worker's confined shell command — the #830 execution proof
  const bashRes = await waitForLogLine(workerSessionId,
    (l) => l?.type === 'tool/result' && resultCallId(l) === CALL_BASH, 240_000)
  const bashText = textOfToolResult(bashRes)
  check('the Worker RAN a confined shell command (tool result is not a refusal)',
    bashRes !== null && !toolResultIsError(bashRes),
    `${bashText.slice(0, 900)}`)
  check('the shell output carries the printf sentinel',
    bashText.includes(SENTINEL), `sentinel=${SENTINEL} output=${bashText.slice(0, 500)}`)
  const sentinelFile = join(WORKSPACE, 'r138-sentinel.txt')
  const sentinelOnDisk = existsSync(sentinelFile) ? readFileSync(sentinelFile, 'utf8').trim() : null
  check('the shell side effect is REAL on disk (sentinel read back from the workspace)',
    sentinelOnDisk === SENTINEL, `file=${sentinelFile} content=${JSON.stringify(sentinelOnDisk)}`)
  results.bash = {
    command: JSON.parse(bashRes?.data?.message?.toolCall?.arguments ?? '{}')?.command ?? null,
    toolResult: bashRes?.data ?? null,
    sentinelOnDisk,
  }
  writeJson('worker-bash.json', results.bash)

  // 4. the first ask: a REAL Alpha.6 case leg + the Officer wake
  const firstLeg = await waitForValue(() => {
    const domain = readTeamDomain()
    if (domain === null) return null
    const legs = caseLegsOf(domain, ROOT)
    return legs[0] ?? null
  }, 240_000, 'the Alpha.6 approval case leg')
  check('the Worker write ask opened a REAL Alpha.6 approval case leg (approvalCaseId present)',
    firstLeg !== null && firstLeg.payload?.toolName === 'write',
    JSON.stringify(firstLeg?.payload ?? null).slice(0, 1200))
  if (firstLeg === null) throw new Error('no approval case leg was produced for the first ask')
  const firstRequestId = firstLeg.payload?.requestId
  results.firstCase = { requestId: firstRequestId, row: firstLeg }

  const firstRouted = await waitForValue(() => {
    const domain = readTeamDomain()
    if (domain === null) return null
    return ledgersOf(domain, ROOT, 'team-review-wake-routed')
      .find((row) => row?.payload?.requestId === firstRequestId) ?? null
  }, 120_000, 'the routed wake fact for the first case')
  check('the case leg was ROUTED to the Officer (durable team-review-wake-routed fact)',
    firstRouted !== null && firstRouted.payload?.recipientInstanceId === OFFICER_INSTANCE,
    JSON.stringify(firstRouted?.payload ?? null).slice(0, 900))

  const officerWakeLine = await waitForLogLine(officerSessionId,
    (l) => {
      const text = JSON.stringify(l?.data ?? l)
      return text.includes('[team-review-wake') && text.includes(firstRequestId)
    },
    180_000)
  check('the Officer session RECEIVED the review wake (durable session input)',
    officerWakeLine !== null, officerWakeLine === null ? 'no wake line' : 'wake input present')

  // The DELIVERED fact carries no `requestId` by design: its identity is the
  // delivery token (`requestToken`, the `review-wake:<root>:<inst>:<n>:…`
  // handle the wake carries). Match the routed fact's token — the same wake's
  // two durable facts are joined by that token, never by the control request id.
  const firstWakeToken = firstRouted?.payload?.requestToken ?? null
  const firstDelivered = await waitForValue(() => {
    const domain = readTeamDomain()
    if (domain === null) return null
    return ledgersOf(domain, ROOT, 'team-review-wake-delivered')
      .find((row) => firstWakeToken !== null && row?.payload?.requestToken === firstWakeToken) ?? null
  }, 120_000, 'the delivered wake fact for the first case')
  check('the wake delivery was CONFIRMED durably (team-review-wake-delivered)',
    firstDelivered !== null, JSON.stringify(firstDelivered?.payload ?? null).slice(0, 600))

  // 5. the Leader-visible notice: list pending control WHILE the case is pending
  let leaderSawPending = false
  let pendingPayload = null
  for (let attempt = 0; attempt < 6 && !leaderSawPending; attempt++) {
    const prompt = await apiPrompt(ROOT,
      `R138 ${M_PENDING}: list the team's pending control requests. (attempt ${attempt + 1})`)
    if (!(prompt.status === 200 && prompt.body?.result?.ok === true)) {
      log(`leader pending prompt refused: status=${prompt.status}`)
      continue
    }
    const pendingRes = await waitForLogLine(ROOT,
      (l) => l?.type === 'tool/result' && resultCallId(l) === CALL_PENDING, 120_000)
    pendingPayload = (() => {
      const text = textOfToolResult(pendingRes)
      try {
        const direct = JSON.parse(text)
        if (direct !== null && typeof direct === 'object') return direct
      } catch {
        // fall through to the text-part shape
      }
      const content = pendingRes?.data?.message?.content ?? pendingRes?.data?.content
      const part = Array.isArray(content) ? content.find((c) => typeof c?.text === 'string')?.text : undefined
      try { return part === undefined ? null : JSON.parse(part) } catch { return null }
    })()
    leaderSawPending = pendingPayload !== null && JSON.stringify(pendingPayload).includes(firstRequestId ?? '\u0000')
    results.leaderPending = { attempt, payload: pendingPayload }
    if (!leaderSawPending) {
      log(`the Leader pending list did not carry ${firstRequestId} yet (attempt ${attempt + 1}); retrying`)
      await new Promise((r) => setTimeout(r, 3000))
    }
  }
  check('the Leader can SEE the pending case through team_list_pending_control (Alpha.6 has no push)',
    leaderSawPending, JSON.stringify(pendingPayload ?? null).slice(0, 1200))
  writeFileSync(MARKER, `${new Date().toISOString()} leader pending list observed requestId=${firstRequestId}\n`)

  // 6. the Officer's ALLOW: durable decision + the granted write really executes
  const firstDecision = await waitForValue(() => {
    const domain = readTeamDomain()
    if (domain === null) return null
    return decisionRowsFor(domain, ROOT, firstRequestId)[0] ?? null
  }, 180_000, 'the Officer allow decision row')
  check('the Officer recorded a real ALLOW decision on the case leg',
    firstDecision !== null && firstDecision.payload?.decision === 'allow',
    JSON.stringify(firstDecision?.payload ?? null).slice(0, 900))

  const writeAckRes = await waitForLogLine(workerSessionId,
    (l) => l?.type === 'tool/result' && resultCallId(l) === CALL_WRITE_ACK, 240_000)
  check('the GRANTED write executed (tool result is not a refusal)',
    writeAckRes !== null && !toolResultIsError(writeAckRes),
    `${textOfToolResult(writeAckRes).slice(0, 900)}`)
  const ackFile = join(APPROVALS, 'ack.txt')
  const ackOnDisk = existsSync(ackFile) ? readFileSync(ackFile, 'utf8').trim() : null
  check('the approved write is REAL on disk (approvals/ack.txt carries the content)',
    ackOnDisk === ACK_TEXT, `file=${ackFile} content=${JSON.stringify(ackOnDisk)}`)
  results.allowArm = {
    requestId: firstRequestId,
    decision: firstDecision?.payload ?? null,
    toolResult: writeAckRes?.data ?? null,
    ackOnDisk,
  }
  writeJson('allow-arm.json', results.allowArm)

  // 7. the second ask → DENY arm: refusal is typed, the file is ABSENT
  const secondLeg = await waitForValue(() => {
    const domain = readTeamDomain()
    if (domain === null) return null
    const legs = caseLegsOf(domain, ROOT).filter((row) => row.payload?.requestId !== firstRequestId)
    return legs[0] ?? null
  }, 240_000, 'the second approval case leg')
  check('the second write ask opened its OWN case leg (a case per ask, not a reused identity)',
    secondLeg !== null && secondLeg.payload?.toolName === 'write',
    JSON.stringify(secondLeg?.payload ?? null).slice(0, 900))
  const secondRequestId = secondLeg?.payload?.requestId
  const secondDecision = await waitForValue(() => {
    const domain = readTeamDomain()
    if (domain === null || secondRequestId === undefined) return null
    return decisionRowsFor(domain, ROOT, secondRequestId)[0] ?? null
  }, 180_000, 'the Officer deny decision row')
  check('the Officer recorded a real DENY decision on the second case leg',
    secondDecision !== null && secondDecision.payload?.decision === 'deny',
    JSON.stringify(secondDecision?.payload ?? null).slice(0, 900))

  const writeDenyRes = await waitForLogLine(workerSessionId,
    (l) => l?.type === 'tool/result' && resultCallId(l) === CALL_WRITE_DENY, 240_000)
  const denyText = textOfToolResult(writeDenyRes)
  check('the DENIED write was REFUSED (tool result is an error)',
    writeDenyRes !== null && toolResultIsError(writeDenyRes), denyText.slice(0, 900))
  check('the refusal names the durable decision (ADMISSION_APPROVAL_DENIED) — a deny is distinguishable from a fault',
    denyText.includes('ADMISSION_APPROVAL_DENIED'), denyText.slice(0, 900))
  const deniedFile = join(APPROVALS, 'denied.txt')
  check('the denied write left NO file on disk',
    !existsSync(deniedFile), `absent=${!existsSync(deniedFile)} path=${deniedFile}`)
  results.denyArm = {
    requestId: secondRequestId,
    decision: secondDecision?.payload ?? null,
    toolResult: writeDenyRes?.data ?? null,
    fileAbsent: !existsSync(deniedFile),
  }
  writeJson('deny-arm.json', results.denyArm)

  // 8. the Worker finishes its turn and reports; the durable domain is archived
  const workerFinal = await waitForLogLine(workerSessionId,
    (l) => l?.type === 'assistant/message' && JSON.stringify(l?.data?.message?.content ?? '').includes(WORKER_DONE),
    180_000)
  check('the Worker turn completed with a durable assistant report',
    workerFinal !== null, workerFinal === null ? 'no final assistant message' : 'final message present')

  const domain = readTeamDomain()
  const facts = (n) => (domain?.ledgerRows ?? [])
    .map(({ row }) => row)
    .filter((row) => row?.rootSessionId === ROOT && row?.factType === n)
  const factSummary = Object.fromEntries([...new Set(
    (domain?.ledgerRows ?? []).map(({ row }) => row?.factType).filter(Boolean),
  )].map((n) => [n, facts(n).length]))
  check('the durable wake family is complete for the first case (routed + delivered)',
    importantFactsPresent(factSummary, ['team-review-wake-routed', 'team-review-wake-delivered']),
    JSON.stringify(factSummary))
  results.facts = {
    summary: factSummary,
    caseLegs: caseLegsOf(domain, ROOT).map((row) => row.payload),
    decisions: controlRowsOf(domain, ROOT)
      .filter((row) => row.factType === 'control-decision-recorded')
      .map((row) => row.payload),
    wakeRouted: facts('team-review-wake-routed').map((row) => row.payload),
    wakeDelivered: facts('team-review-wake-delivered').map((row) => row.payload),
  }
  writeJson('durable-facts.json', results.facts)
  writeJson('team-domain.json', domain)

  // 9. the remote projection names both real members
  const proj = await remoteCall('team.getProjection', { teamSessionId: ROOT }, 6)
  const projValue = remoteValue(proj)
  const projection = projValue?.projection ?? projValue
  const projMembers = Array.isArray(projection?.members) ? projection.members : []
  check('team.getProjection reports the Worker and the Officer by their REAL instance ids',
    projMembers.some((m) => (m?.instanceId ?? m?.id) === workerInstanceId)
      && projMembers.some((m) => (m?.instanceId ?? m?.id) === OFFICER_INSTANCE),
    JSON.stringify(projMembers.map((m) => m?.instanceId ?? m?.id)))
  results.projection = { status: proj.status, members: projMembers }
  writeJson('projection.json', results.projection)

  results.mockRequestCount = mock.requests.length
  results.officerTurns = WORKS
  writeJson('transcript.json', { results, checks, calls: CALLS, runLog: lines })
  writeFileSync(join(OUT, 'run.log'), `${lines.join('\n')}\n`)
  log(`E2E ${results.failed ? 'FAILED' : 'PASSED'}: ${checks.filter((c) => c.ok).length}/${checks.length} checks`)
} catch (error) {
  results.error = error instanceof Error ? `${error.message}\n${error.stack}` : String(error)
  log(`ERROR ${results.error}`)
  writeJson('transcript.json', { results, checks, calls: CALLS, runLog: lines })
  writeFileSync(join(OUT, 'run.log'), `${lines.join('\n')}\n`)
  process.exitCode = 1
} finally {
  if (host !== undefined) {
    host.kill('SIGTERM')
    await Promise.race([
      new Promise((r) => host.once('exit', r)),
      new Promise((r) => setTimeout(r, 20_000)),
    ])
    log('host exit observed; listener check follows outside this script')
  }
  if (mock !== undefined && typeof mock.close === 'function') await mock.close()
}

function importantFactsPresent(summary, names) {
  return names.every((name) => (summary[name] ?? 0) > 0)
}
