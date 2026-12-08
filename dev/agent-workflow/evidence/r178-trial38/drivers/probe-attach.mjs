#!/usr/bin/env node
/**
 * r176 probe — does the SHIPPED `v0.3.0-trial.36` wire support the #832
 * completion the client performs (workspace.create + session.create)?
 *
 * usage: node probe-attach.mjs --port P --home H --evid E --boot B --mode attach|conflict|regression
 *
 * Talks only to the public HTTP surface of one booted host plus the host's own
 * durable workspace store (read-only) as the membership ground truth.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const argv = process.argv.slice(2)
const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined }
const PORT = Number(arg('port'))
const HOME = arg('home')
const EVID = arg('evid')
const BOOT_LOG = arg('boot')
const MODE = arg('mode') ?? 'attach'
const BASE = `http://127.0.0.1:${PORT}`
mkdirSync(EVID, { recursive: true })

const lines = []
function log (s) {
  const line = `[${new Date().toISOString()}] ${s}`
  console.log(line); lines.push(line)
  writeFileSync(join(EVID, 'probe.log'), lines.join('\n') + '\n')
}
function scrub (s) {
  return String(s)
    .replace(/token=[A-Za-z0-9._~%+-]+/g, 'token=<redacted>')
    .replace(/lt-v1-[A-Za-z0-9._~-]+/g, 'lt-v1-<redacted>')
    .replace(/dsh-auth-[A-Za-z0-9._~%+-]+/g, 'dsh-auth-<redacted>')
}
function writeEv (name, obj) {
  writeFileSync(join(EVID, name), scrub(typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2)))
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchJson (url, init, timeoutMs = 60000) {
  const t0 = Date.now()
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
    const text = await res.text()
    let body = null
    try { body = text === '' ? null : JSON.parse(text) } catch { body = text }
    return { status: res.status, body, elapsedMs: Date.now() - t0 }
  } catch (e) {
    return { status: 0, body: null, error: String(e?.message ?? e), elapsedMs: Date.now() - t0 }
  }
}

let origin = BASE
let cookie = ''
async function waitBootUrl (timeoutMs = 240000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    let text = ''
    try { text = readFileSync(BOOT_LOG, 'utf8') } catch {}
    const m = /http:\/\/127\.0\.0\.1:(\d+)\/\?token=([A-Za-z0-9._~%+-]+)/.exec(text)
    if (m && Number(m[1]) === PORT) { origin = `http://127.0.0.1:${m[1]}`; return m[2] }
    if (Date.now() > deadline) return null
    await sleep(50)
  }
}
async function authenticate (token) {
  const res = await fetch(`${origin}/?token=${token}`, { redirect: 'manual', signal: AbortSignal.timeout(30000) })
  const setCookie = res.headers.getSetCookie?.() ?? []
  const raw = setCookie.length > 0 ? setCookie : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : [])
  cookie = raw.map((l) => l.split(';')[0]).join('; ')
  if (!cookie) throw new Error(`no cookie (HTTP ${res.status})`)
}

/** /team-remote/<method> — the team plugin's own surface. */
function remote (method, params, version = 1, timeoutMs = 90000) {
  return fetchJson(`${origin}/team-remote/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `r176-${method.replace(/\W/g, '-')}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      method, payload: { version, params },
    }),
  }, timeoutMs)
}
/** /api/<method> — the HOST's own client RPC (what the GUI itself calls). */
function hostRpc (method, args, timeoutMs = 90000) {
  return fetchJson(`${origin}/api/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `r176h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      method, payload: { args },
    }),
  }, timeoutMs)
}
const resultOf = (r) => r?.body?.result ?? null

// --- the host's durable workspace store: the membership GROUND TRUTH -----------
const STORE = join(HOME, 'storages', 'workspace.json')
function readStore () {
  try { return JSON.parse(readFileSync(STORE, 'utf8')) } catch (e) { return { error: String(e?.message ?? e) } }
}
function rowsOf (store) {
  const table = store?.tables?.workspaces ?? {}
  return Object.entries(table).map(([id, v]) => ({ workspaceId: id, path: v.path, sessionIds: v.sessionIds ?? [] }))
}
async function waitStore (predicate, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  for (;;) {
    last = rowsOf(readStore())
    if (predicate(last)) return last
    if (Date.now() > deadline) return last
    await sleep(200)
  }
}
const holdersOf = (rows, sessionId) => rows.filter((r) => r.sessionIds.includes(sessionId))

const checks = []
function check (name, pass, detail) {
  checks.push({ name, pass, detail })
  log(`CHECK ${pass ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` :: ${detail}`}`)
}

async function main () {
  const token = await waitBootUrl()
  if (token === null) throw new Error('BOOT URL TIMEOUT')
  await authenticate(token)
  log(`booted ${origin} mode=${MODE}`)

  // A boot prints its URL before the plugin's route is mounted; the host answers 405
  // with an EMPTY body in that window (measured, not a defect). Poll until the surface
  // actually answers, because a probe that reads 405 as "0 blueprints" is a green lie.
  let cat = null
  for (let i = 0; i < 240; i++) {
    cat = await remote('catalog.list', {}, 3)
    if (cat.status !== 405 && cat.status !== 0 && cat.status !== 404) break
    await sleep(250)
  }
  log(`surface mounted after poll: catalog.list status=${cat?.status}`)
  const catRows = (resultOf(cat)?.value?.data ?? resultOf(cat)?.value)?.blueprints ?? []
  log(`catalog.list status=${cat.status} rows=${catRows.length}`)
  writeEv('01-catalog.json', cat)

  const before = rowsOf(readStore())
  writeEv('02-store-before.json', before)
  log(`workspace rows before: ${before.length} (${before.map((r) => `${r.path} [${r.sessionIds.length}]`).join(', ')})`)

  // preset mode: the two SHIPPED team presets must RESOLVE in the host's own
  // registry. `session/create` takes `agentPreset` (closed request field) and
  // echoes the resolved id; an unknown id answers agent-preset/not-found — the
  // negative control below. This does NOT team.create on the created session:
  // session/create STARTS the session (it owns an active write handle), while the
  // creation panel MINTS a root id locally and never pre-creates a session
  // (TeamCreationPanel: "NO native pre-created session"). Round 177 measured that
  // collision; the preset-under-a-Team-row check is the `presetrow` mode.
  if (MODE === 'preset') {
    const trialWs = join(HOME, 'trial-workspace')
    const resolve = async (label, preset) => {
      const req = { cwd: trialWs }
      if (preset !== undefined) req.agentPreset = preset
      const created = await hostRpc('session/create', { request: req })
      const cRes = resultOf(created) ?? {}
      writeEv(`20-preset-${label}-session-create.json`, created)
      log(`session/create preset=${preset ?? '<default>'} status=${created.status} ok=${cRes.ok} code=${cRes.error?.code ?? '<none>'} echo=${cRes?.value?.agentPreset ?? '<none>'}`)
      check(`the host RESOLVES preset ${preset ?? '<default>'} (session/create ok, echoed back)`,
        cRes.ok === true && (preset === undefined || cRes?.value?.agentPreset === preset),
        `ok=${cRes.ok} code=${cRes.error?.code ?? '<none>'} echo=${cRes?.value?.agentPreset ?? '<none>'}`)
    }
    await resolve('team-standard', 'team-standard')
    await resolve('team-cordis', 'team-cordis')
    await resolve('default', undefined)
    const bogus = await hostRpc('session/create', { request: { cwd: trialWs, agentPreset: 'r177-no-such-preset' } })
    const bRes = resultOf(bogus) ?? {}
    writeEv('23-preset-nosuch-session-create.json', bogus)
    log(`session/create preset=r177-no-such-preset status=${bogus.status} ok=${bRes.ok} code=${bRes.error?.code ?? '<none>'}`)
    check('an UNKNOWN preset is refused with a typed agent-preset code (the resolution above is real)',
      bRes.ok !== true && typeof bRes.error?.code === 'string' && bRes.error.code.startsWith('agent-preset/'),
      `code=${bRes.error?.code ?? '<none>'}`)
    return
  }

  // presetrow mode: a Team row that NAMES a shipped preset (`rootPresetId`, the
  // documented deployment key) must compose and start. The GUI creation panel
  // mints the root id itself and calls team.create; this is that same wire call
  // with an officer-bearing blueprint (the #838 admission path). The world's
  // profile patch must set rootPresetId before boot (see the r177 runner).
  if (MODE === 'presetrow') {
    const trialWs = join(HOME, 'trial-workspace')
    const root = `r177-presetrow-root-${Date.now().toString(36)}`
    const team = await remote('team.create', { rootSessionId: root, blueprintId: 'r169-deny-officer', workspace: trialWs }, 2)
    const tRes = resultOf(team) ?? {}
    writeEv('30-presetrow-team-create.json', team)
    log(`team.create (row preset) status=${team.status} ok=${tRes.ok} code=${tRes.error?.code ?? '<none>'} message=${tRes.error?.message ?? '<none>'}`)
    check('a Team row naming a shipped preset STARTS a root with an officer-bearing blueprint (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)',
      tRes.ok === true && tRes.error?.code !== 'TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED',
      `ok=${tRes.ok} code=${tRes.error?.code ?? '<none>'}`)
    if (tRes.ok !== true) return
    const data = tRes?.value?.data ?? tRes?.value
    const durableRoot = data?.durable?.teamSession?.rootSessionId ?? root
    const rows = await waitStore((rr) => holdersOf(rr, durableRoot).length === 1, 8000)
    writeEv('31-presetrow-store-after.json', rows)
    check('the preset-rooted team is bound to its workspace', holdersOf(rows, durableRoot).length === 1, `holders=${holdersOf(rows, durableRoot).length}`)
    const list = await hostRpc('session/list', { _request: {} })
    writeEv('32-presetrow-session-list.json', list)
    const items = resultOf(list)?.value?.items ?? []
    check('the host lists the preset-rooted session', items.some((s) => (s.sessionId ?? s.id) === durableRoot), `root=${durableRoot} sessions=${items.length}`)
    let bootText = ''
    try { bootText = readFileSync(BOOT_LOG, 'utf8') } catch {}
    writeEv('33-presetrow-boot-signals.txt', `agent-preset/invalid: ${(bootText.match(/agent-preset\/invalid/g) ?? []).length}\nagent-preset/not-found: ${(bootText.match(/agent-preset\/not-found/g) ?? []).length}\n`)
    check('the boot log carries no agent-preset composition failure', !/agent-preset\/(invalid|not-found)/.test(bootText), 'see evidence')
    return
  }

  if (MODE === 'attach' || MODE === 'conflict') {
    const requestedRoot = `r176-${MODE}-root-${Date.now().toString(36)}`
  log(`team.create rootSessionId=${requestedRoot}`)
  const created = await remote('team.create', { rootSessionId: requestedRoot, blueprintId: 'r169-legacy-plain' }, 1)
    const res = resultOf(created) ?? {}
    writeEv('03-team-create.json', created)
    const data = res?.value?.data ?? res?.value
    const root = data?.durable?.teamSession?.rootSessionId ?? data?.bind?.identity?.rootSessionId ?? res?.value?.rootSessionId ?? res?.rootSessionId
    log(`team.create (no workspace) status=${created.status} ok=${res.ok} root=${root} defaultWorkspace=${data?.durable?.teamSession?.defaultWorkspace}`)
    check('team.create without workspace succeeds', res.ok === true && typeof root === 'string', `root=${root}`)
    if (res.ok !== true || typeof root !== 'string') return

    const list = await hostRpc('session/list', { _request: {} })
    writeEv('04-session-list.json', list)
    const listVal = resultOf(list)?.value ?? {}
    const listRows = listVal.items ?? listVal.data?.sessions ?? listVal.sessions ?? []
    const rootRow = listRows.find((s) => s.id === root || s.sessionId === root)
    const cwd = rootRow?.cwd
    log(`session/list status=${list.status} rows=${listRows.length} rootCwd=${cwd ?? '<none>'}`)
    check('the host reports the root session cwd (the client needs it when no path was chosen)', typeof cwd === 'string' && cwd.length > 0, `cwd=${cwd ?? '<none>'}`)

    const before2 = await waitStore(() => true)
    check('the new root is in NO workspace before the completion (the #832 defect shape)', holdersOf(before2, root).length === 0, `holders=${holdersOf(before2, root).length}`)

    // The client's completion, verbatim: workspace/create(path) then session/create({workspaceId, sessionId}).
    // attach: the world ALREADY has a registered workspace row (the trial profile registers
    // trial-workspace) that simply does not list this root — exactly the GUI shape. Using that
    // path also measures whether workspace/create reuses the row instead of adding a duplicate.
    const targetPath = MODE === 'conflict'
      ? join(HOME, 'conflict-dir')
      : (before[0]?.path ?? cwd ?? join(HOME, 'attach-dir'))
    if (MODE === 'conflict') mkdirSync(targetPath, { recursive: true })
    const wsCreate = await hostRpc('workspace/create', { request: { path: targetPath } })
    const wsRes = resultOf(wsCreate) ?? {}
    writeEv('05-workspace-create.json', wsCreate)
    const workspaceId = wsRes?.value?.workspace?.workspaceId ?? wsRes?.value?.workspaceId ?? wsRes?.value?.id
    log(`workspace/create path=${targetPath} status=${wsCreate.status} ok=${wsRes.ok} workspaceId=${workspaceId}`)
    check('workspace/create accepts the path', wsRes.ok === true && typeof workspaceId === 'string', `workspaceId=${workspaceId}`)
    if (wsRes.ok !== true || typeof workspaceId !== 'string') return

    const attach = await hostRpc('session/create', { request: { workspaceId, sessionId: root } })
    const atRes = resultOf(attach) ?? {}
    writeEv('06-session-create.json', attach)
    const atErr = atRes.error ?? null
    log(`session/create {workspaceId, sessionId} status=${attach.status} ok=${atRes.ok} code=${atErr?.code ?? '<none>'} message=${atErr?.message ?? '<none>'}`)

    if (MODE === 'conflict') {
      check('a workspace whose path is NOT the session cwd is REFUSED with a typed code (no silent re-root)',
        atRes.ok !== true && typeof atErr?.code === 'string', `code=${atErr?.code ?? '<none>'}`)
      const afterRows = await waitStore((rows) => true, 2000)
      writeEv('07-store-after.json', afterRows)
      check('the refused completion attached nothing', holdersOf(afterRows, root).length === 0, `holders=${holdersOf(afterRows, root).length}`)
      return
    }

    check('session/create adopts the root into the workspace', atRes.ok === true, `code=${atErr?.code ?? '<none>'}`)
    const afterRows = await waitStore((rows) => holdersOf(rows, root).length === 1)
    writeEv('07-store-after.json', afterRows)
    const holders = holdersOf(afterRows, root)
    check('the root is now in exactly ONE workspace (durable)', holders.length === 1, `holders=${holders.map((r) => r.path).join('|')}`)
    check('the row is the workspace the client created (same path)',
      holders.length === 1 && holders[0].path === targetPath, `rowPath=${holders[0]?.path} target=${targetPath}`)
    const samePath = afterRows.filter((r) => r.path === targetPath)
    check('no duplicate workspace row for the same path', samePath.length === 1, `rows=${samePath.length}`)

    // idempotency: the client may run this twice (a stale workspace snapshot).
    const again = await hostRpc('session/create', { request: { workspaceId, sessionId: root } })
    const agRes = resultOf(again) ?? {}
    writeEv('08-session-create-again.json', again)
    log(`session/create SECOND time status=${again.status} ok=${agRes.ok} code=${agRes.error?.code ?? '<none>'}`)
    const againRows = await waitStore((rows) => holdersOf(rows, root).length === 1, 3000)
    check('a second completion is idempotent (still exactly one row, still listed once)',
      holdersOf(againRows, root).length === 1, `holders=${holdersOf(againRows, root).length}`)

    let roots = await remote('team.listRoots', {}, 2)
    if (resultOf(roots)?.ok !== true) roots = await remote('team.listRoots', {}, 3)
    const rootsVal = resultOf(roots) ?? {}
    writeEv('09-team-list-roots.json', roots)
    const rootsRaw = rootsVal?.value?.data?.roots ?? rootsVal?.value?.roots ?? rootsVal?.value ?? []
    const rootIds = Array.isArray(rootsRaw) ? rootsRaw.map((r) => r?.rootSessionId ?? r?.id ?? r) : []
    log(`team.listRoots status=${roots.status} ok=${rootsVal.ok} roots=${JSON.stringify(rootIds)}`)
    check('the team is still a live root after the completion (the fix does not disturb it)',
      rootsVal.ok === true && rootIds.includes(root), `roots=${JSON.stringify(rootIds)}`)
    return
  }

  if (MODE === 'coldretry') {
    // R176-2 — the alternative completion the client will use on rc5: instead of
    // session/create {workspaceId, sessionId} (rc5 mints a NEW session and attaches
    // THAT one: a false success), re-drive the DOCUMENTED COLD RETRY of team.create
    // with `workspace` = the durable defaultWorkspace path. The v2 create's cold
    // path (durableRow !== undefined) re-runs the start + the workspace attach,
    // which is host-side `Workspace.attachSession` on BOTH host versions.
    const requestedRoot = `r176-coldretry-root-${Date.now().toString(36)}`
    const v2 = (params) => remote('team.create', params, 2)
    const first = await v2({ rootSessionId: requestedRoot, blueprintId: 'r169-legacy-plain' })
    const firstRes = resultOf(first) ?? {}
    writeEv('10-coldretry-create.json', first)
    const firstData = firstRes?.value?.data ?? firstRes?.value
    const root = firstData?.durable?.teamSession?.rootSessionId ?? requestedRoot
    const defaultWorkspace = firstData?.durable?.teamSession?.defaultWorkspace
    log(`v2 team.create (no workspace) status=${first.status} ok=${firstRes.ok} root=${root} defaultWorkspace=${defaultWorkspace}`)
    check('v2 team.create without workspace succeeds', firstRes.ok === true, `code=${firstRes.error?.code ?? '<none>'}`)
    if (firstRes.ok !== true) return
    check('the durable row carries defaultWorkspace (the client needs that path)', typeof defaultWorkspace === 'string' && defaultWorkspace.length > 0, `defaultWorkspace=${defaultWorkspace ?? '<none>'}`)
    if (typeof defaultWorkspace !== 'string') return

    const listBefore = await hostRpc('session/list', { _request: {} })
    writeEv('11-coldretry-session-list-before.json', listBefore)
    const idsOf = (r) => (resultOf(r)?.value?.items ?? []).map((s) => s.sessionId ?? s.id)
    const beforeIds = idsOf(listBefore)
    log(`session/list before: ${beforeIds.length} sessions`)

    const beforeRows = await waitStore(() => true)
    check('the root is in NO workspace before the cold retry (the #832 shape)', holdersOf(beforeRows, root).length === 0, `holders=${holdersOf(beforeRows, root).length}`)

    const wsCreate = await hostRpc('workspace/create', { request: { path: defaultWorkspace } })
    const wsRes = resultOf(wsCreate) ?? {}
    writeEv('12-coldretry-workspace-create.json', wsCreate)
    const workspaceId = wsRes?.value?.workspace?.workspaceId ?? wsRes?.value?.workspaceId
    log(`workspace/create path=${defaultWorkspace} status=${wsCreate.status} ok=${wsRes.ok} workspaceId=${workspaceId} created=${wsRes?.value?.created}`)
    check('workspace/create accepts the defaultWorkspace path', wsRes.ok === true, `code=${wsRes.error?.code ?? '<none>'}`)
    if (wsRes.ok !== true) return

    const second = await v2({ rootSessionId: root, blueprintId: 'r169-legacy-plain', workspace: defaultWorkspace })
    const secondRes = resultOf(second) ?? {}
    writeEv('13-coldretry-create-with-workspace.json', second)
    log(`v2 team.create WITH workspace (cold retry) status=${second.status} ok=${secondRes.ok} code=${secondRes.error?.code ?? '<none>'} message=${secondRes.error?.message ?? '<none>'}`)
    check('the cold retry is SERVED (no refusal) and returns ok', secondRes.ok === true, `code=${secondRes.error?.code ?? '<none>'}`)

    const afterRows = await waitStore((rows) => holdersOf(rows, root).length === 1, 8000)
    writeEv('14-coldretry-store-after.json', afterRows)
    const holders = holdersOf(afterRows, root)
    log(`holders after cold retry: ${holders.map((r) => r.path).join('|') || '<none>'}`)
    check('the cold retry ATTACHES the existing root (exactly one workspace row)', holders.length === 1, `holders=${holders.length}`)
    check('the holding row is the defaultWorkspace path', holders.length === 1 && holders[0].path === defaultWorkspace, `rowPath=${holders[0]?.path}`)

    const listAfter = await hostRpc('session/list', { _request: {} })
    writeEv('15-coldretry-session-list-after.json', listAfter)
    const afterIds = idsOf(listAfter)
    const minted = afterIds.filter((id) => !beforeIds.includes(id))
    log(`session/list after: ${afterIds.length} sessions, minted=${JSON.stringify(minted)}`)
    check('NO session was minted (the rc5 junk-session defect does not occur on this path)', minted.length === 0, `minted=${JSON.stringify(minted)}`)

    const third = await v2({ rootSessionId: root, blueprintId: 'r169-legacy-plain', workspace: defaultWorkspace })
    const thirdRes = resultOf(third) ?? {}
    writeEv('16-coldretry-create-again.json', third)
    log(`cold retry SECOND time status=${third.status} ok=${thirdRes.ok} code=${thirdRes.error?.code ?? '<none>'}`)
    const againRows = await waitStore((rows) => holdersOf(rows, root).length === 1, 4000)
    check('a repeated cold retry is idempotent (still exactly one row, no mint)', holdersOf(againRows, root).length === 1 && thirdRes.ok === true, `holders=${holdersOf(againRows, root).length}`)
    return
  }

  // regression mode: the earlier rounds' shipped behaviours, same bytes.
  const denyRoot = `r176-regression-root-${Date.now().toString(36)}`
  // the workspace field exists only in the v2 flavor (v1's closed set is
  // blueprintId / blueprintRevision / initialWork / rootSessionId)
  const deny = await remote('team.create', { rootSessionId: denyRoot, blueprintId: 'r169-deny-officer', workspace: join(HOME, 'trial-workspace') }, 2)
  const denyRes = resultOf(deny) ?? {}
  writeEv('10-deny-create.json', deny)
  log(`team.create deny-officer + explicit workspace status=${deny.status} ok=${denyRes.ok} code=${denyRes.error?.code ?? '<none>'}`)
  check('deny-officer blueprint still creates a team', denyRes.ok === true, `code=${denyRes.error?.code ?? '<none>'}`)
  const denyData = denyRes?.value?.data ?? denyRes?.value
  const explicitRoot = denyData?.durable?.teamSession?.rootSessionId ?? denyRes?.value?.rootSessionId ?? denyRes?.rootSessionId
  const rows = await waitStore((rr) => holdersOf(rr, explicitRoot).length === 1, 5000)
  writeEv('11-store-after.json', rows)
  check('an EXPLICIT workspace request still attaches without any client completion (the old path)',
    holdersOf(rows, explicitRoot).length === 1, `holders=${holdersOf(rows, explicitRoot).length}`)
  let bootText = ''
  try { bootText = readFileSync(BOOT_LOG, 'utf8') } catch {}
  const internalErrors = (bootText.match(/internal-error/g) ?? []).length
  const warn = (bootText.match(/blueprint source '.*' is NOT listed in the catalog/g) ?? []).length
  writeEv('12-boot-signals.txt', `internal-error occurrences: ${internalErrors}\nround-175 unlisted-source warnings: ${warn}\n`)
  check('no `internal-error` in the boot log', internalErrors === 0, `count=${internalErrors}`)
  check('catalog.list is still ok on these bytes', resultOf(cat)?.ok !== false, `ok=${resultOf(cat)?.ok}`)
}

main().then(() => {
  const failed = checks.filter((c) => !c.pass)
  writeEv('00-RESULT.json', { mode: MODE, port: PORT, home: HOME, checks, verdict: failed.length === 0 ? 'PASS' : 'FAIL', failed: failed.map((c) => c.name) })
  log(`VERDICT ${failed.length === 0 ? 'PASS' : 'FAIL'} (${checks.length - failed.length}/${checks.length})`)
  process.exit(failed.length === 0 ? 0 : 1)
}).catch((e) => {
  writeEv('00-RESULT.json', { mode: MODE, port: PORT, home: HOME, checks, verdict: 'ERROR', error: String(e?.stack ?? e) })
  log(`VERDICT ERROR ${String(e?.message ?? e)}`)
  process.exit(2)
})
