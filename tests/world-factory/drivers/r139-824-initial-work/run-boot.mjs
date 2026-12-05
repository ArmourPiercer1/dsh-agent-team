#!/usr/bin/env node
/**
 * tests/world-factory/drivers/r139-824-initial-work/run-boot.mjs — ROUND 139 /
 * ISSUE #824, the LIVE proof: on a governed (centre-configured) row a Team's
 * initial work is DELIVERED to the root's own inbox instead of being refused as
 * agent execution.
 *
 * WHY THIS DRIVER EXISTS. Issue #824: "creating a Team with an initial task is
 * unusable on a governed row". The S6 command plane classifies every command by
 * its actual effect; `team.admitInitialWork` used to sit on the
 * `agent-execution` side of that table, so a row that configured the admission
 * centre refused it with `ADMISSION_REMOTE_UNAVAILABLE` — before params, before
 * the root, before any work. The round-83 delivery law says a SERVED work
 * command returns at INBOX ACCEPTANCE (it never awaits the target's turn), and
 * the acceptance-boundary handover (R139) is what makes the initial task a
 * delivery rather than an execution. The unit acceptance suite proves the seam;
 * this driver proves it on a REAL host, over the REAL wire, in an ISOLATED home.
 *
 * WHAT IS MEASURED (all over `POST /team-remote/<method>`, never in-process):
 *   1. `team.create` v2 mints the Team on a row with `centreStatePath` set (the
 *      governed row: the S6 plane builds its host-surface refusal point);
 *   2. `team.admitInitialWork` v2 is SERVED — it returns a typed result with
 *      `delivery: 'accepted'` and the code is NOT `ADMISSION_REMOTE_UNAVAILABLE`,
 *      and the root's OWN model request carries the initial task as its user
 *      message (the work reached the root's inbox, nothing executed on the
 *      plane: the turn is the root's own);
 *   3. a durable `team-work-admitted` and a durable `team-root-work-delivered`
 *      fact exist in the TeamDomain ledger, and NO
 *      `team-root-work-delivery-fault` fact exists (the detached tail settled);
 *   4. the SAME call replayed with the SAME request token delivers NO second
 *      turn (idempotent replay, still `accepted`);
 *   5. `team.ensureRootLive` — the ONE root command that stays `agent-execution`
 *      — is still refused with `ADMISSION_REMOTE_UNAVAILABLE` on this row, with
 *      zero provider requests added by the refusal.
 *
 * WHAT IS FIXTURE (disclosed): the model is the shared scripted mock
 * (`packages/tools/harness/mock-deepseek.mjs`); the blueprint is a minimal
 * valid v3 document written for this boot. The host, the plugin's dist, the S6
 * plane, the classification table, the delivery seam and the durable ledger are
 * the product.
 *
 * BOOT DISCIPLINE: DSH_HOME = `tests/homes/r139initial-<stamp>` (inside the
 * workspace, deleted by teardown); port from the 3180 family via a WorldFactory
 * lease (:3080 never touched); the pinned host tree is read-only (porcelain
 * asserted by the factory); teardown is by identity through the World.
 *
 * USAGE
 *   node tests/world-factory/drivers/r139-824-initial-work/run-boot.mjs
 *   node tests/world-factory/drivers/r139-824-initial-work/run-boot.mjs --plan   # host-free
 *
 * ARTEFACTS: dev/agent-workflow/evidence/r139-issue824/live/ (one boot JSON +
 * the raw host log under `<evidence>/raw/`).
 *
 * CORE PATCH BUDGET = 0 (nothing here writes the host tree).
 *
 * @module tests/world-factory/drivers/r139-824-initial-work/run-boot
 */
import { createRequire } from 'node:module'
import { lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { TestWorldFactory, authenticate, apiSessionCreate, fetchJson } from '../../lib/world-factory.mjs'
import { messagesOf, remoteCall, textOf } from '../../lib/u6-fs-assembly.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..', '..', '..', '..')
const EVIDENCE = join(REPO_ROOT, 'dev', 'agent-workflow', 'evidence', 'r139-issue824', 'live')
const RAW = join(EVIDENCE, 'raw')
const require_ = createRequire(join(REPO_ROOT, 'package.json'))

const LINE = 'r139initial'
const BOOT_ROOT = 'session-r139-initial-boot'
const TEAM_ROOT = 'session-r139-initial-team'
const BLUEPRINT_ID = 'team.r139.initial'
const PROMPT = 'R139_INITIAL_WORK: read the README and report one line'
const DONE_ROOT = 'R139_INITIAL_WORK_DONE'
const REQUEST_TOKEN = 'tok-r139-824-live'
const V2 = 2

const log = (line) => console.log(`[r139-initial] ${line}`)

function shippedLayer() {
  const YAML = require_('yaml')
  const raw = readFileSync(join(REPO_ROOT, 'cordis.patch.yml'), 'utf8')
  const evaluated = raw.replace(/!!js[ \t]+([^\n]+)/gu, (_match, expr) => {
    const source = expr.trim()
    const bundlePkg = join(REPO_ROOT, 'tests', 'deepseek-harness-next', 'packages', 'bundle', 'web-app', 'package.json')
    const baseUrl = pathToFileURL(readFileSyncSafe(bundlePkg) === null ? join(REPO_ROOT, 'package.json') : bundlePkg).href
    const ctx = { get: () => undefined }
    return JSON.stringify(new Function('baseUrl', 'ctx', `"use strict";return (${source})`)(baseUrl, ctx))
  })
  const rows = []
  const visit = (list) => {
    for (const row of list ?? []) {
      if (Array.isArray(row?.insert)) { visit(row.insert); continue }
      rows.push(row)
    }
  }
  visit(YAML.parse(evaluated))
  return { rows }
}

function readFileSyncSafe(path) {
  try { return readFileSync(path, 'utf8') } catch { return null }
}

export function blueprintYaml() {
  const doc = {
    schemaVersion: 3,
    blueprintId: BLUEPRINT_ID,
    revision: '1',
    leader: { templateId: 'leader', persona: 'You lead the R139 initial-work team.' },
    members: [{ templateId: 'worker', persona: 'You are the R139 worker.' }],
    requirements: [],
    teamEnvelope: { allow: ['create-member', 'assign-task', 'send-message', 'report-progress', 'archive-member'], deny: [] },
    memberEnvelopes: [{ templateId: 'worker', envelope: { allow: ['send-message', 'report-progress'], deny: [] } }],
    policyStates: [{ id: 'default', description: 'Default state.' }],
    permissionMutationEnvelope: { rules: [] },
    teamHardEnvelope: { rules: [] },
    metadata: {},
  }
  return `---\n${JSON.stringify(doc, null, 2)}\n---\n`
}

/** The scripted model: the root's turn after delivery, and title generation. */
function makeDecide() {
  return function decide({ req }) {
    const allText = messagesOf(req).map(textOf).join('\n')
    if (allText.includes('Generate the session title')) return { kind: 'text', content: 'r139 initial work' }
    if (allText.includes(PROMPT)) return { kind: 'text', content: DONE_ROOT }
    return { kind: 'text', content: 'R139_INITIAL_WORK_NOOP' }
  }
}

/**
 * Every regular file under a directory (evidence walk only). `node_modules` and
 * SYMLINKS are skipped: a world home may carry a linked dependency tree, and a
 * stat-following walk would recurse through it forever (measured: a real home
 * has such a link). Depth is bounded as a second guard.
 */
function walkFiles(dir, depth = 0, out = []) {
  if (depth > 8) return out
  let entries = []
  try { entries = readdirSync(dir) } catch { return out }
  for (const name of entries) {
    if (name === 'node_modules' || name === '.git') continue
    const path = join(dir, name)
    let stat = null
    try { stat = lstatSync(path) } catch { continue }
    if (stat.isSymbolicLink()) continue
    if (stat.isDirectory()) walkFiles(path, depth + 1, out)
    else if (stat.isFile()) out.push({ name, path, bytes: stat.size })
  }
  return out
}

/** Read the durable TeamDomain rows and count fact types by scanning the home. */
function factScan(home) {
  const hits = { 'team-work-admitted': 0, 'team-root-work-delivered': 0, 'team-root-work-delivery-fault': 0 }
  const files = walkFiles(home)
  const carriers = []
  for (const file of files) {
    let text = ''
    try { text = readFileSync(file.path, 'utf8') } catch { continue }
    let matched = false
    for (const type of Object.keys(hits)) {
      const count = text.split(type).length - 1
      if (count > 0) { hits[type] += count; matched = true }
    }
    if (matched) carriers.push({ file: file.path.slice(home.length + 1), bytes: file.bytes })
  }
  return { hits, carriers }
}

async function boot({ factory, layer }) {
  mkdirSync(RAW, { recursive: true })
  mkdirSync(EVIDENCE, { recursive: true })
  const bootStarted = Date.now()
  const world = await factory.createWorld({ line: LINE, u6Fs: { rows: [] } })
  const workspaceDir = join(world.home, 'workspace')
  mkdirSync(join(workspaceDir, 'blueprints'), { recursive: true })
  const blueprint = blueprintYaml()
  writeFileSync(join(workspaceDir, 'blueprints', 'main.yaml'), blueprint)
  const hostRow = layer.rows.find((row) => row?.name === 'dsh-agent-team/host')
  if (hostRow === undefined) throw new Error('shipped layer carries no dsh-agent-team/host row')
  const config = {
    ...hostRow.config,
    rootSessionId: BOOT_ROOT,
    bootPhase: 'create',
    blueprintSource: blueprint,
    blueprintDir: join(workspaceDir, 'blueprints'),
    defaultWorkspace: workspaceDir,
    seedMembers: [],
    // THE GOVERNED ROW: configuring the admission centre makes the S6 plane
    // build its host-surface refusal point (root.ts#hostSurfaceRefusalPoint).
    centreStatePath: join(world.home, 'centre'),
  }
  const rows = [{
    id: 'dsh-agent-team',
    name: pathToFileURL(join(REPO_ROOT, 'packages', 'runtime', 'dist', 'packages', 'runtime', 'src', 'plugin', 'host.js')).href,
    config,
  }]
  world.u6Fs.rows.push(...rows)
  await world.startMock({ decide: makeDecide() })
  const booted = await world.startHost({ bootTimeoutMs: 240_000 })
  log(`host up on :${String(booted.port)} after ${String(Math.round((Date.now() - bootStarted) / 1000))}s`)
  const origin = `http://127.0.0.1:${booted.port}`
  const cookie = await authenticate(origin, world.token)
  await apiSessionCreate(origin, cookie, workspaceDir)

  // (1) CREATE on the governed row — served (management, round 74), retried
  // only while the plugin's own typed readiness gate answers `runtime-not-ready`.
  let created = null
  const readyDeadline = Date.now() + 240_000
  for (;;) {
    created = await remoteCall(fetchJson, origin, cookie, 'team.create', {
      rootSessionId: TEAM_ROOT, blueprintId: BLUEPRINT_ID,
    }, LINE, V2)
    const reason = created.body?.result?.error?.details?.reason
    if (created.body?.result?.ok === true) break
    if (reason !== 'runtime-not-ready' || Date.now() > readyDeadline) break
    await new Promise((done) => setTimeout(done, 3_000))
  }
  const createdOk = created.body?.result?.ok === true
  if (!createdOk) throw new Error(`team.create failed: ${JSON.stringify(created.body ?? null).slice(0, 800)}`)
  log(`team.create ok (status=${String(created.status)}) after ${String(Math.round((Date.now() - bootStarted) / 1000))}s`)

  // (2) THE INITIAL TASK — the command issue #824 reported as unusable.
  const requestsBefore = (world.mock?.requests ?? []).length
  const admitted = await remoteCall(fetchJson, origin, cookie, 'team.admitInitialWork', {
    rootSessionId: TEAM_ROOT, requestToken: REQUEST_TOKEN, prompt: PROMPT,
  }, LINE, V2)
  const admittedOk = admitted.body?.result?.ok === true
  const admittedData = admitted.body?.result?.value?.data ?? null
  const admittedCode = admitted.body?.result?.error?.code ?? null
  log(`team.admitInitialWork ok=${String(admittedOk)} code=${String(admittedCode)} data=${JSON.stringify(admittedData).slice(0, 300)}`)
  if (!admittedOk) throw new Error(`team.admitInitialWork was refused/failed: code=${String(admittedCode)} body=${JSON.stringify(admitted.body ?? null).slice(0, 800)}`)
  if (admittedCode === 'ADMISSION_REMOTE_UNAVAILABLE') throw new Error('the governed row still refuses team.admitInitialWork as agent execution')
  if (admittedData?.delivery !== 'accepted') throw new Error(`the acceptance boundary is not on the wire: data=${JSON.stringify(admittedData)}`)

  // The root's OWN request carries the task: the delivery reached the inbox.
  const rootTurn = (() => {
    const start = Date.now()
    return (async () => {
      for (;;) {
        const reqs = world.mock?.requests ?? []
        const hit = reqs.filter((r) => JSON.stringify(messagesOf(r)).includes(PROMPT)).at(-1)
        // A request that CARRIES the task is the delivery reaching the root's
        // own loop; its reply is recorded separately so a slow settle is visible
        // rather than miscounted as "never received".
        if (hit !== undefined && hit.reply !== null && hit.reply !== undefined) return hit
        if (Date.now() - start > 120_000) return null
        await new Promise((done) => setTimeout(done, 250))
      }
    })()
  })()
  const rootRequest = await rootTurn
  const requestDiagnostics = (world.mock?.requests ?? []).map((r, index) => ({
    index,
    reply: String(r.reply?.content ?? '').slice(0, 120),
    lastUser: messagesOf(r).filter((m) => m?.role === 'user').map(textOf).at(-1)?.slice(0, 200) ?? null,
    carriesPrompt: JSON.stringify(messagesOf(r)).includes(PROMPT),
  }))
  // (3) THE DURABLE RECORD — both delivery facts, no fault fact.
  let facts = { hits: {}, carriers: [] }
  try {
    facts = factScan(world.home)
  } catch (error) {
    facts = { hits: {}, carriers: [], error: String(error?.message ?? error) }
  }
  writeFileSync(join(RAW, 'diagnostics.json'), `${JSON.stringify({ requests: requestDiagnostics, facts, home: world.home }, null, 2)}\n`)
  if (rootRequest === null) {
    throw new Error(`the root never received the initial task as a model request; requests=${JSON.stringify(requestDiagnostics).slice(0, 1500)} facts=${JSON.stringify(facts.hits)}`)
  }
  log(`root turn received the initial task and settled (reply=${String(String(rootRequest.reply?.content ?? '').slice(0, 40))})`)

  // (4) REPLAY with the SAME token: accepted, no second turn.
  const requestsBeforeReplay = (world.mock?.requests ?? []).length
  const replay = await remoteCall(fetchJson, origin, cookie, 'team.admitInitialWork', {
    rootSessionId: TEAM_ROOT, requestToken: REQUEST_TOKEN, prompt: PROMPT,
  }, LINE, V2)
  const replayOk = replay.body?.result?.ok === true
  const replayData = replay.body?.result?.value?.data ?? null
  const replayAdded = (world.mock?.requests ?? []).length - requestsBeforeReplay
  log(`replay ok=${String(replayOk)} data=${JSON.stringify(replayData).slice(0, 200)} requestsAdded=${String(replayAdded)}`)

  // (5) THE ONE REFUSAL THAT STAYS — `team.ensureRootLive` is still
  // agent-execution on this governed row, and the refusal executes nothing.
  const requestsBeforeRefusal = (world.mock?.requests ?? []).length
  const refusedLive = await remoteCall(fetchJson, origin, cookie, 'team.ensureRootLive', {
    rootSessionId: TEAM_ROOT, requestToken: 'tok-r139-824-live-open',
  }, LINE, V2)
  const refusedLiveCode = refusedLive.body?.result?.error?.code ?? null
  const refusedLiveAdded = (world.mock?.requests ?? []).length - requestsBeforeRefusal
  log(`team.ensureRootLive code=${String(refusedLiveCode)} requestsAdded=${String(refusedLiveAdded)}`)

  const record = {
    at: new Date().toISOString(),
    host: { pin: factory.hostPin, tree: factory.hostPin.tree, port: booted.port },
    home: world.home,
    governedRow: { centreStatePath: config.centreStatePath },
    create: { status: created.status, ok: createdOk },
    admitInitialWork: { status: admitted.status, ok: admittedOk, code: admittedCode, delivery: admittedData?.delivery ?? null, data: admittedData },
    rootTurn: {
      received: rootRequest !== null,
      providerRequestsAdded: (world.mock?.requests ?? []).length - requestsBefore,
      lastUser: messagesOf(rootRequest).filter((m) => m?.role === 'user').map(textOf).at(-1)?.slice(0, 600) ?? null,
      reply: String(rootRequest.reply?.content ?? '').slice(0, 200),
    },
    durableFacts: facts,
    replay: { ok: replayOk, delivery: replayData?.delivery ?? null, mode: replayData?.mode ?? null, providerRequestsAdded: replayAdded },
    refusedRootLive: { status: refusedLive.status, code: refusedLiveCode, providerRequestsAdded: refusedLiveAdded },
    elapsedMs: Date.now() - bootStarted,
  }
  try {
    const hostLog = readFileSync(booted.logPath, 'utf8')
    writeFileSync(join(RAW, 'host.log'), hostLog)
  } catch { /* the launcher may keep the log elsewhere; the record names the port */ }
  const outPath = join(EVIDENCE, 'boot-1.json')
  writeFileSync(outPath, `${JSON.stringify({ ...record, hostHome: undefined }, null, 2)}\n`)
  log(`artefact -> ${outPath}`)
  return { world, record }
}

function assertRecord(record) {
  const failures = []
  const expect = (id, ok, detail) => { if (!ok) failures.push({ id, detail }) }
  const replyText = String(record.rootTurn?.reply ?? '')
  const admit = record.admitInitialWork ?? {}
  const facts = record.durableFacts?.hits ?? {}
  expect('admit-served-not-refused', admit.ok === true && admit.code !== 'ADMISSION_REMOTE_UNAVAILABLE', `ok=${String(admit.ok)} code=${String(admit.code)}`)
  expect('acceptance-on-the-wire', admit.delivery === 'accepted', `delivery=${String(admit.delivery)}`)
  expect('root-received-the-task', record.rootTurn?.received === true && String(record.rootTurn?.lastUser ?? '').includes(PROMPT), `received=${String(record.rootTurn?.received)} lastUser=${String(record.rootTurn?.lastUser ?? '').slice(0, 160)}`)
  expect('root-turn-completed', replyText.length > 0, `reply=${replyText.slice(0, 120)}`)
  expect('admitted-fact', facts['team-work-admitted'] >= 1, `count=${String(facts['team-work-admitted'])}`)
  expect('delivered-fact', facts['team-root-work-delivered'] >= 1, `count=${String(facts['team-root-work-delivered'])}`)
  expect('no-fault-fact', facts['team-root-work-delivery-fault'] === 0, `count=${String(facts['team-root-work-delivery-fault'])}`)
  expect('replay-no-second-turn', record.replay?.ok === true && record.replay?.providerRequestsAdded === 0, `ok=${String(record.replay?.ok)} added=${String(record.replay?.providerRequestsAdded)}`)
  expect('root-live-still-refused', record.refusedRootLive?.code === 'ADMISSION_REMOTE_UNAVAILABLE' && record.refusedRootLive?.providerRequestsAdded === 0, `code=${String(record.refusedRootLive?.code)} added=${String(record.refusedRootLive?.providerRequestsAdded)}`)
  return failures
}

async function main(argv) {
  const factory = new TestWorldFactory({
    repoRoot: REPO_ROOT,
    evidenceRoot: RAW,
    leaseRoot: join(REPO_ROOT, '..', '..', '.artifacts', 'tmp', 'port-leases'),
  })
  const layer = shippedLayer()
  const hostRow = layer.rows.find((row) => row?.name === 'dsh-agent-team/host')
  if (hostRow === undefined) throw new Error('shipped layer carries no dsh-agent-team/host row')
  if (argv.includes('--plan')) {
    log(`PLAN repo=${REPO_ROOT} host=${JSON.stringify(factory.hostPin)}`)
    log(`row=dsh-agent-team config.centreStatePath=set blueprint=${BLUEPRINT_ID}`)
    log(`blueprint bytes=${String(blueprintYaml().length)}`)
    log('PLAN OK (zero boots)')
    return 0
  }
  factory.assertHostBase('r139-824-initial-work')
  let booted = null
  try {
    booted = await boot({ factory, layer })
    const failures = assertRecord(booted.record)
    if (failures.length > 0) {
      writeFileSync(join(EVIDENCE, 'boot-1.failures.json'), `${JSON.stringify(failures, null, 2)}\n`)
      throw new Error(`live acceptance failed: ${JSON.stringify(failures)}`)
    }
    log('LIVE ACCEPTANCE OK — served, accepted, delivered to the root inbox, durable, replay-safe, one refusal intact')
    return 0
  } finally {
    if (booted?.world !== undefined) {
      // Bounded: a failed acceptance can leave the host mid-turn; the World's
      // own teardown is still the only kill path, but a hung stop must not
      // turn a red verdict into a driver timeout.
      const torn = await Promise.race([
        booted.world.teardown({ keepHome: false }),
        new Promise((done) => setTimeout(() => done({ portFree: null, homeDeleted: null, timedOut: true }), 120_000)),
      ])
      log(`teardown portFree=${String(torn.portFree)} homeDeleted=${String(torn.homeDeleted !== null)} timedOut=${String(torn.timedOut === true)}`)
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code }).catch((error) => {
    console.error(`[r139-initial] FAILED: ${String(error?.stack ?? error)}`)
    process.exitCode = 1
  })
}
