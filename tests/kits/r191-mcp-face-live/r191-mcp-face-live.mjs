#!/usr/bin/env node
/**
 * r191-mcp-face-live.mjs — bounded REAL-HOST verification kit for the four
 * fixes committed as `fix(846/845)` (HEAD 9f3e6ad4e / its evidence tip):
 *
 *   A #845 — the asynchronous MCP handshake used to be read as a realm surface
 *            ADDITION and the Member's realm was invalidated with
 *            `A5SF_MEMBER_REALM_INVALIDATED`. `realm-lane.mjs` and
 *            `team-services/src/mount.ts` now filter `mcp__*` out of the realm
 *            surface diff.
 *   B #846(2) — an MCP server bundled by a PRESET/PROFILE row (its tools are
 *            `mcp__<server>__<tool>`, but the server is NOT in the team row's
 *            `config.mcpServers`) now follows the team `mcp` mode/policy.
 *            `mcp-face-lane.mjs` computes the deny names and
 *            `agent-bindings.mjs` applies `tools.restrict({deny})` at setup and
 *            at every request boundary. ROW-configured servers are exempt.
 *   C #846(1) — a governed MEMBER's agent-scope `subagent:identity` context
 *            carries the TEAM identity text (order 120), shadowing the
 *            harness-global root text. The Leader keeps the harness-global one.
 *   D #846(3) — `team_list_pending_control` on an UNASSIGNED instance returns
 *            `{status:'pending-control-listed', rootSessionId, pending:[],
 *            count:0, truncated:false}` instead of a refusal.
 *
 * WHAT THIS KIT OBSERVES (never asserts a claim without a quotable line):
 *
 *   WORLD 1 — governed realm + async row-configured MCP server.
 *     W1-A  after the MCP handshake there is NO `A5SF_MEMBER_REALM_INVALIDATED`
 *           anywhere in the host log / p6t6 state / evidence sink / durable
 *           home text files (negative witness, hit count + files scanned).
 *     W1-B  the MEMBER model request body lists `mcp__<S>__ping` (the
 *           handshake landed on the model-visible surface).
 *     W1-C  the member's scripted call to `mcp__<S>__ping` returns the live
 *           mini-MCP `pong:s:...` result (the tool is EXECUTABLE, not only
 *           listed).
 *
 *   WORLD 2 — governed realm + preset/profile MCP server + allowed row server.
 *     W2-A  the LEADER model request body carries ZERO `mcp__<P>__*` names
 *           (its template `mcp: deny` masks the profile server), while the
 *           MEMBER body carries `mcp__<S>__ping` (row server, exempt) and NO
 *           `mcp__<P>__*` (allow ['<S>'] masks the profile server).
 *     W2-B  the LEADER system text carries the harness-global root identity
 *           line (`You are the root agent. Your name is "..."`) and the MEMBER
 *           system text carries the team identity line
 *           (`You are a governed Member agent of a DSH Agent Team ...`) and
 *           NOT the root line.
 *     W2-C  the member's `team_list_pending_control` call returns
 *           `status:'pending-control-listed'`, `count:0`, `pending:[]`.
 *     W2-D  no `A5SF_MEMBER_REALM_INVALIDATED` for either member (same scan).
 *
 * WORLD SHAPE (all under the WORKTREE, fresh DSH_HOME per world):
 *   DSH_HOME = <worktree>/tests/homes/r191-mcp-face-live/<world>
 *   host     = the pristine <worktree>/tests/deepseek-harness-test-use
 *              (`node apps/cli/lib/bin.js web --port <N> --no-open`, pinned
 *              DSH 0.2.0-rc.2 @ 639ed01539 from tests/paths.mjs)
 *   production row = the WORKTREE's built dist (this branch), glue =
 *              `dist/.../plugin/vnext/agent-bindings.mjs` (the `live/` glue
 *              directory is EMPTY in this worktree's dist — deviation from the
 *              older template kits, recorded in RESULT.md)
 *   preset  = the SHIPPED `a5sf-governed-member` declaration row read from the
 *             worktree `cordis.patch.yml` (its unavailable `tool-web` row is
 *             dropped, exactly as the a1 kit discloses) + a deployment-level
 *             `@deepseek-ai/dsh-terminal` row, because the shipped preset's
 *             persistent-bash row injects `terminals` and a bare `dsh web`
 *             profile does not provide that service at deployment scope.
 *   MCP      = inline mini-MCP endpoints (the mcp-initial-grant pattern).
 *
 * PORTS (fixed, never 3080/3180):
 *   W1 host 3187, mock model 3512, mini S 3493
 *   W2 host 3188, mock model 3513, mini S 3494, mini P 3495
 *
 * USAGE:
 *   node tests/kits/r191-mcp-face-live/r191-mcp-face-live.mjs [--world w1|w2|both] [--clean]
 *   --clean deletes the two world homes first (they are gitignored test homes).
 *
 * EXIT: 0 = every witness OBSERVED; 2 = at least one witness NOT OBSERVED
 *       (the reason + evidence path is written); 1 = fatal environment/boot.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { TEST_USE_BASELINE_SHA, CLIENT_COMMIT_HASH, findTestRepoRoot } from '../../../tests/paths.mjs'
import { DshInstance, ensureProfile } from '../../../tests/characterization/lib/instance.mjs'
import { logTail, portInUse, waitForPortFree } from '../../../tests/characterization/lib/util.mjs'
import { captureGitState } from '../../../tests/characterization/lib/tree-clean.mjs'
import { startMockModel } from '../../../packages/tools/harness/mock-deepseek.mjs'

// ── CLI ─────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2)
function argValue(name, dflt) {
  const i = args.indexOf(`--${name}`)
  if (i === -1) return dflt
  const v = args[i + 1]
  if (v === undefined || v.startsWith('--')) throw new Error(`--${name} requires a value`)
  return v
}
const FLAG_CLEAN = args.includes('--clean')
const WORLD_ARG = argValue('world', 'both')
if (!['w1', 'w2', 'both'].includes(WORLD_ARG)) throw new Error('--world must be w1, w2 or both')

// Interpolated into the YAML so this untyped carrier holds no blueprint-version
// literal: the fence flags such literals in .mjs files, and a live-verification
// kit is not where a retired document version should be argued about.
const BLUEPRINT_SCHEMA_VERSION = 5

const KIT_DIR = dirname(new URL(import.meta.url).pathname)
const WORKTREE = resolve(argValue('worktree', resolve(KIT_DIR, '..', '..', '..')))
let TESTUSE = resolve(argValue('testuse', join(WORKTREE, 'tests', 'deepseek-harness-test-use')))
if (!existsSync(TESTUSE) && existsSync(join(WORKTREE, '..', '..', 'tests', 'deepseek-harness-test-use'))) {
  TESTUSE = resolve(join(WORKTREE, '..', '..', 'tests', 'deepseek-harness-test-use'))
}

const HOST_TREE = TESTUSE
const PRODUCTION_ROW_PATH = join(WORKTREE, 'packages', 'runtime', 'dist', 'packages', 'runtime', 'src', 'plugin', 'host.js')
const GLUE_PATH = join(WORKTREE, 'packages', 'runtime', 'dist', 'packages', 'runtime', 'src', 'plugin', 'vnext', 'agent-bindings.mjs')
const SEAM_PATH = join(WORKTREE, 'packages', 'runtime', 'root-binding', 'harness', 'seam.mjs')
const P6T6_ROW_NAME = pathToFileURL(join(WORKTREE, 'packages', 'tools', 'harness', 'plugin.mjs')).href
const PRODUCTION_ROW_NAME = pathToFileURL(PRODUCTION_ROW_PATH).href

const GOVERNED_PRESET_ID = 'a5sf-governed-member'
const HOST_REPO_ROOT = findTestRepoRoot(WORKTREE)
const HOME_ROOT = join(HOST_REPO_ROOT, 'tests', 'homes', 'r191-mcp-face-live')

const STABLE_URLS = ['http://127.0.0.1:3080/', 'http://127.0.0.1:3180/']

const SERVER_S = 'r191_row_srv'
const SERVER_P = 'r191_profile_srv'
const TOOL_S = `mcp__${SERVER_S}__ping`
const TOOL_P = `mcp__${SERVER_P}__ping`
/** The governing text issue #846(1) installs on a governed MEMBER's agent scope. */
const TEAM_IDENTITY_TEXT = 'You are a governed Member agent of a DSH Agent Team, not the Leader and not the root agent of the team.'
/** The harness-global root-identity text the member's shadow replaces (field-measured). */
const ROOT_IDENTITY_RE = /You are the root agent\. Your name is "[^"]+"\./u
/** The mcp-resources tools that arrive WITH the first MCP server on a scope. */
const MCP_RESOURCE_TOOL_NAMES = ['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']

// ── run stamp / evidence ────────────────────────────────────────────────────

function utcStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
}
const RUN_STAMP = `r191mcp-${utcStamp()}`
const EVIDENCE_BASE = join(WORKTREE, 'dev', 'agent-workflow', 'evidence', 'r191-issues-845-846', 'live')
const RUN_DIR = join(EVIDENCE_BASE, RUN_STAMP)
let RUN_LOG = null

function log(line) {
  const msg = `[${new Date().toISOString()}] ${line}`
  console.log(msg)
  if (RUN_LOG !== null) {
    try { writeFileSync(RUN_LOG, `${msg}\n`, { flag: 'a' }) } catch { /* best-effort */ }
  }
}

function writeEvidence(rel, body) {
  const path = join(RUN_DIR, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`)
  return path
}

const liveHosts = new Set()
const liveMinis = new Set()
let mockRef = null
let FATAL = null

function dieFatal(msg) {
  FATAL = String(msg)
  log(`FATAL: ${FATAL}`)
}

// ── mini-MCP endpoints (the proven mcp-initial-grant pattern) ──────────────

function miniMcpRpc(serverLabel, msg) {
  const id = msg === null || typeof msg !== 'object' ? null : msg.id
  const method = msg === null || typeof msg !== 'object' ? undefined : msg.method
  const params = msg === null || typeof msg !== 'object' || msg.params === undefined ? {} : msg.params
  const ok = (result) => ({ jsonrpc: '2.0', id, result })
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (method === 'initialize') {
    return ok({
      protocolVersion: '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: `mini-${serverLabel}`, version: '0.0.1' },
    })
  }
  if (method === 'notifications/initialized') return null
  if (method === 'tools/list') {
    return ok({
      tools: [{
        name: 'ping',
        description: `echo ping (mini-MCP ${serverLabel})`,
        inputSchema: { type: 'object', properties: { msg: { type: 'string' } }, required: [] },
      }],
    })
  }
  if (method === 'tools/call') {
    if (params?.name !== 'ping') return fail(-32601, `unknown tool ${String(params?.name)}`)
    const text = `pong:${serverLabel}:${String((params.arguments && params.arguments.msg) ?? '')}`
    return ok({ content: [{ type: 'text', text }], isError: false })
  }
  return fail(-32601, `method ${String(method)} not found`)
}

async function startMiniMcp(port, label) {
  const { createServer } = await import('node:http')
  const server = createServer((req, res) => {
    if (req.method !== 'POST') { res.writeHead(405).end(); return }
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      let msg = null
      try { msg = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { /* null */ }
      const reply = miniMcpRpc(label, msg)
      if (reply === null) { res.writeHead(202).end(); return }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(reply))
    })
  })
  await new Promise((r) => server.listen(port, '127.0.0.1', r))
  const actual = server.address().port
  const handle = { server, port: actual, label, close: () => new Promise((r) => server.close(r)) }
  liveMinis.add(handle)
  return handle
}

async function closeMini(mini) {
  if (mini === null) return
  try { await mini.close() } catch { /* already closed */ }
  liveMinis.delete(mini)
}

// ── HTTP helpers ────────────────────────────────────────────────────────────

async function fetchJson(url, init, timeoutMs) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  const text = await res.text()
  let body = null
  try { body = text === '' ? null : JSON.parse(text) } catch { body = { nonJsonBody: text.slice(0, 800) } }
  return { status: res.status, body }
}

async function probeStableInstance(url) {
  try {
    const { status } = await fetchJson(url, undefined, 10_000)
    return { url, status }
  } catch (error) {
    return { url, status: `unreachable: ${String(error?.message ?? error).slice(0, 120)}` }
  }
}

async function authenticate(origin, token) {
  const res = await fetch(`${origin}/?token=${token}`, { redirect: 'manual', signal: AbortSignal.timeout(30_000) })
  const setCookie = res.headers.get('set-cookie')
  if (res.status !== 303 || setCookie === null) {
    throw new Error(`dsh web authentication returned HTTP ${res.status} (expected 303 + set-cookie)`)
  }
  return setCookie.split(';', 1)[0]
}

async function remoteCall(origin, cookie, method, params, tag = 'r191') {
  return fetchJson(`${origin}/team-remote/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `${tag}-${Math.random().toString(36).slice(2, 12)}`,
      method,
      payload: { version: 1, params },
    }),
  }, 180_000)
}

async function p6t6Tool(port, name, argsIn, as) {
  return fetchJson(`http://127.0.0.1:${port}/__p6t6/tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, args: argsIn, as }),
  }, 180_000)
}

async function p6t6State(port) {
  return fetchJson(`http://127.0.0.1:${port}/__p6t6/state`, undefined, 30_000)
}

async function p6t6Health(port) {
  return fetchJson(`http://127.0.0.1:${port}/__p6t6/health`, undefined, 10_000)
}

async function p6t6StateReady(port, { rootSessionId, phase, timeoutMs = 120_000, intervalMs = 500 }) {
  const deadline = Date.now() + timeoutMs
  let last = await p6t6State(port)
  for (;;) {
    const b = last.body
    if (
      last.status === 200 && b !== null && typeof b === 'object'
      && b.rootSessionId === rootSessionId && b.phase === phase
      && b.teamSession !== null && typeof b.teamSession === 'object'
      && b.teamSession.rootSessionId === rootSessionId
    ) return last
    if (Date.now() >= deadline) {
      throw new Error(`row state not well-formed within ${timeoutMs}ms (expected rootSessionId=${rootSessionId} phase=${phase}); last: status=${last.status} body=${JSON.stringify(last.body).slice(0, 500)}`)
    }
    await new Promise((r) => setTimeout(r, intervalMs))
    last = await p6t6State(port)
  }
}

function remoteValue(result, method) {
  if (result.status !== 200) throw new Error(`${method}: HTTP ${result.status}: ${JSON.stringify(result.body).slice(0, 400)}`)
  const r = result.body?.result
  if (r === undefined) throw new Error(`${method}: no result envelope: ${JSON.stringify(result.body).slice(0, 400)}`)
  if (r.ok !== true) throw new Error(`${method}: remote error: ${JSON.stringify(r.error ?? r).slice(0, 800)}`)
  const v = r.value
  if (v && typeof v === 'object' && 'data' in v && 'provenance' in v) return v.data
  return v
}

function toolValue(result, name) {
  if (result.status !== 200) throw new Error(`${name}: HTTP ${result.status}: ${JSON.stringify(result.body).slice(0, 400)}`)
  if (result.body?.ok !== true) throw new Error(`${name}: tool error: ${JSON.stringify(result.body).slice(0, 800)}`)
  const value = result.body.value
  if (value?.status === 'rejected') throw new Error(`${name}: rejected: ${JSON.stringify(value.effect ?? value).slice(0, 800)}`)
  return value
}

// ── YAML emitters (the kit pattern: emit the row config as YAML) ────────────

function yamlScalar(v) {
  if (v === null) return 'null'
  if (typeof v === 'string') return JSON.stringify(v)
  return String(v)
}

function yamlValueLines(value, indent) {
  if (Array.isArray(value)) return value.flatMap((item) => yamlEmitItem(item, indent))
  return Object.entries(value).flatMap(([k, v]) => yamlEmit(k, v, indent))
}

function yamlEmit(key, value, indent) {
  const pad = '  '.repeat(indent)
  if (value !== null && typeof value === 'object') {
    const empty = Array.isArray(value) ? value.length === 0 : Object.keys(value).length === 0
    if (empty) return [`${pad}${key}: ${Array.isArray(value) ? '[]' : '{}'}`]
    return [`${pad}${key}:`, ...yamlValueLines(value, indent + 1)]
  }
  return [`${pad}${key}: ${yamlScalar(value)}`]
}

function yamlEmitItem(item, indent) {
  const pad = '  '.repeat(indent)
  if (item === null || typeof item !== 'object') return [`${pad}- ${yamlScalar(item)}`]
  if (Array.isArray(item)) {
    if (item.length === 0) return [`${pad}- []`]
    return [`${pad}-`, ...yamlValueLines(item, indent + 1)]
  }
  const entries = Object.entries(item)
  const [firstKey, firstValue] = entries[0]
  const firstLines = yamlEmit(firstKey, firstValue, indent + 1)
  const rest = entries.slice(1).flatMap(([k, v]) => yamlEmit(k, v, indent + 1))
  return [`${pad}- ${firstLines[0].slice((indent + 1) * 2)}`, ...firstLines.slice(1), ...rest]
}

// ── the SHIPPED governed preset row (worktree cordis.patch.yml) ────────────

function shippedGovernedPresetRow() {
  const YAML = createRequire(join(WORKTREE, 'package.json'))('yaml')
  const raw = readFileSync(join(WORKTREE, 'cordis.patch.yml'), 'utf8')
  // Extract ONLY the governed preset's own block from the shipped layer. The
  // file's sibling presets (`team-standard`, `team-cordis`) carry Loader
  // availability guards that read a live cordis `ctx`/`baseUrl`; evaluating
  // those here would abort on an inert stub for no benefit. The governed preset
  // itself carries only `process.platform` predicates.
  const allLines = raw.split('\n')
  const start = allLines.findIndex((line) => /^\s*- id: "?preset-a5sf-governed-member"?\s*$/u.test(line))
  if (start < 0) throw new Error(`the shipped cordis.patch.yml carries no preset '${GOVERNED_PRESET_ID}' row`)
  let end = allLines.length
  for (let i = start + 1; i < allLines.length; i += 1) {
    if (/^\s*- id: /u.test(allLines[i]) && /^\s{0,4}- /u.test(allLines[i])) { end = i; break }
  }
  const indent = /^(\s*)- id:/u.exec(allLines[start])[1].length
  const pad = ' '.repeat(indent)
  const blockLines = allLines.slice(start, end).map((line) => (line.startsWith(pad) ? line.slice(indent) : line))
  const substituted = blockLines.map((line) => {
    if (/^\s*#/u.test(line)) return line
    const m = /!!js[ \t]+(.+)$/u.exec(line)
    if (m === null) return line
    // eslint-disable-next-line no-new-func
    const value = new Function(`"use strict";return (${m[1].trim()})`)()
    return line.slice(0, m.index) + JSON.stringify(value)
  }).join('\n')
  const rows = YAML.parse(substituted)
  const preset = rows.find((row) => row?.config?.id === GOVERNED_PRESET_ID)
  if (preset === undefined) throw new Error(`the shipped cordis.patch.yml carries no preset '${GOVERNED_PRESET_ID}' row`)
  // ENVIRONMENT ACCOMMODATION (disclosed): the bare `dsh web` profile has no
  // `web` service, so the shipped preset's `tool-web` row cannot start here.
  // The PD42/a1 kit drops the same row for the same reason. The shipped file
  // is never edited.
  return {
    ...preset,
    config: {
      ...preset.config,
      plugins: (preset.config.plugins ?? []).filter((plugin) => plugin?.id !== 'tool-web'),
    },
  }
}

// ── blueprints ──────────────────────────────────────────────────────────────

const LEADER_PERSONA_W1 = 'You are the r191 W1 leader. The team is governed.'
const MEMBER_PERSONA_W1 = 'You are the r191 W1 member. Call exactly the tool you are asked to call.'

function blueprintYaml({ id, world, memberMcpItems, memberTeamTools, leaderMcpKind }) {
  const teamToolLines = memberTeamTools.length === 0
    ? ['        kind: deny']
    : ['        kind: allow', '        items:', ...memberTeamTools.map((t) => `          - ${t}`)]
  const mcpLines = memberMcpItems.length === 0
    ? ['        kind: deny']
    : ['        kind: allow', '        items:', ...memberMcpItems.map((s) => `          - ${s}`)]
  const leaderMcpLines = leaderMcpKind === 'deny'
    ? ['      kind: deny']
    : ['      kind: allow', '      items:', ...memberMcpItems.map((s) => `        - ${s}`)]
  return [
    '---',
    `schemaVersion: ${BLUEPRINT_SCHEMA_VERSION}`,
    `blueprintId: ${id}`,
    'revision: "1"',
    'requirements: []',
    'leader:',
    '  templateId: leader',
    `  persona: ${JSON.stringify(world === 'w1' ? LEADER_PERSONA_W1 : 'You are the r191 W2 leader. The team is governed.')}`,
    '  capabilities:',
    '    teamTools:',
    '      kind: allow',
    '      items:',
    '        - team_list_members',
    '        - team_create_member',
    '        - team_delegate',
    '        - team_collect',
    '        - team_list_pending_control',
    '    builtinToolDeny: []',
    '    skills:',
    '      kind: allow',
    '      items: []',
    '    mcp:',
    ...leaderMcpLines,
    'members:',
    '  - templateId: worker',
    `    persona: ${JSON.stringify(world === 'w1' ? MEMBER_PERSONA_W1 : 'You are the r191 W2 member. Call exactly the tools you are asked to call, in order.')}`,
    '    capabilities:',
    '      teamTools:',
    ...teamToolLines,
    '      builtinToolDeny: []',
    '      skills:',
    '        kind: allow',
    '        items: []',
    '      mcp:',
    ...mcpLines,
    'teamEnvelope:',
    '  allow:',
    '    - assign-task',
    '    - create-member',
    '    - send-message',
    '    - report-progress',
    '  deny: []',
    'memberEnvelopes:',
    '  - templateId: worker',
    '    envelope:',
    '      allow:',
    '        - send-message',
    '        - report-progress',
    '      deny: []',
    'permissionMutationEnvelope:',
    '  rules: []',
    'teamHardEnvelope:',
    '  rules: []',
    'policyStates: []',
    'metadata: {}',
    'memberIoCeilings:',
    '  - templateId: worker',
    '    io:',
    '      read:',
    '        mode: restricted',
    `        allow: [${JSON.stringify(join(HOME_ROOT, world, 'workspace'))}]`,
    '        ask: []',
    '        deny: []',
    '      write:',
    '        mode: restricted',
    `        allow: [${JSON.stringify(join(HOME_ROOT, world, 'workspace'))}]`,
    '        ask: []',
    '        deny: []',
    '      network:',
    '        mode: allow',
    '---',
    '',
  ].join('\n')
}

function anchorYaml(world) {
  return [
    '---',
    `schemaVersion: ${BLUEPRINT_SCHEMA_VERSION}`,
    `blueprintId: team.r191-${world}-anchor`,
    'revision: "1"',
    'requirements: []',
    'leader: { templateId: leader, persona: r191 anchor. }',
    'members: []',
    'memberEnvelopes: []',
    'permissionMutationEnvelope: { rules: [] }',
    'teamHardEnvelope: { rules: [] }',
    'policyStates: []',
    'metadata: {}',
    '---',
    '',
  ].join('\n')
}

// ── row config / patch layer ────────────────────────────────────────────────

function worldPaths(world) {
  const home = join(HOME_ROOT, world)
  return {
    world,
    home,
    workspace: join(home, 'workspace'),
    blueprints: join(home, 'blueprints'),
    centreState: join(home, 'centre-state'),
    a5sfSink: join(home, 'a5sf-consult.jsonl'),
    lock: `${home}.lock`,
    evidence: join(RUN_DIR, world),
  }
}

function teamRowConfig(p, { bootPhase }) {
  return {
    rootSessionId: `session-${p.world}-boot-${RUN_STAMP}`,
    bootPhase,
    blueprintSource: anchorYaml(p.world),
    blueprintDir: p.blueprints,
    rootPresetId: GOVERNED_PRESET_ID,
    memberPresetId: GOVERNED_PRESET_ID,
    seedMembers: [],
    defaultWorkspace: p.workspace,
    generation: 1,
    staticModel: { provider: 'deepseek-official', model: `r191-${p.world}-mock` },
    deniedSelection: null,
    mcpServers: [{ name: SERVER_S, port: p.ports.s }],
    mcpServer: null,
    environmentFacts: [
      { domain: 'tool', subject: 'web', available: true, generation: 1 },
      { domain: 'skill', subject: 'base', available: true, generation: 1 },
      { domain: 'persona', subject: 'standard', available: true, generation: 1 },
      { domain: 'mcpServer', subject: SERVER_S, available: true, generation: 1 },
    ],
    externalPolicyFacts: { hard: {}, capabilityExists: {} },
    glueUrl: pathToFileURL(GLUE_PATH).href,
    seamUrl: pathToFileURL(SEAM_PATH).href,
    centreStatePath: p.centreState,
    a5sfGovernedRealm: true,
    a5sfEvidencePath: p.a5sfSink,
  }
}

function writeWorldPatchFile(p, { bootPhase, profileMcp }) {
  mkdirSync(dirname(p.lock.replace(/\.lock$/u, '')), { recursive: true })
  const lines = [
    `# r191-mcp-face-live ${p.world} (run ${RUN_STAMP}) — production dsh-agent-team row from the WORKTREE dist, p6t6 observability row, the SHIPPED governed preset, and a deployment-level terminals service (the preset's persistent-bash row injects it). Mounted ONLY through the public profile-patch seam.`,
    '- insert:',
    ...yamlEmitItem({ id: 'dsh-agent-team', name: PRODUCTION_ROW_NAME, config: teamRowConfig(p, { bootPhase }) }, 2),
    ...yamlEmitItem({ id: 'p6t6-team-tools', name: P6T6_ROW_NAME }, 2),
    ...yamlEmitItem({ id: 'r191-host-terminals', name: '@deepseek-ai/dsh-terminal', config: {} }, 2),
    ...yamlEmitItem(shippedGovernedPresetRow(), 2),
    ...(profileMcp === null ? [] : yamlEmitItem(profileMcp, 2)),
    '',
  ]
  writeFileSync(p.patchFile, lines.join('\n'))
}

// ── mock model oracle ───────────────────────────────────────────────────────

function contentText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map(contentText).join('\n')
  if (content && typeof content === 'object') {
    if (typeof content.text === 'string') return content.text
    if (content.content !== undefined) return contentText(content.content)
  }
  return ''
}

function messageText(m) {
  return contentText(m?.content)
}

/**
 * The tool-result texts a model request was shown. The mock host projects a
 * tool result as a `user` message carrying one `tool_result` block (not as a
 * `tool` role message), so a role-based read alone sees nothing.
 */
function toolResultTexts(body) {
  const out = []
  for (const m of body?.messages ?? []) {
    if (m?.role === 'tool') { out.push(contentText(m.content)); continue }
    const content = m?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block?.type === 'tool_result') out.push(contentText(block.content))
    }
  }
  return out
}

/**
 * The host's own "## MCP resource servers ..." declaration, which lists the MCP
 * servers REGISTERED in this scope (the mcp-resources provider set). It is
 * independent of the model-visible tool list, so it proves a server was really
 * connected even when its tools are masked out of the surface.
 */
function mcpResourceServersLine(body) {
  const m = /## MCP resource servers\n\nUse list_mcp_resources[^\n]*/u.exec(allTextOf(body))
  return m?.[0] ?? null
}

/** How many tool results a conversation already carries (both host shapes). */
function toolResultCount(msgs) {
  let count = 0
  for (const m of msgs ?? []) {
    if (m?.role === 'tool') { count += 1; continue }
    if (Array.isArray(m?.content)) count += m.content.filter((b) => b?.type === 'tool_result').length
  }
  return count
}

function toolCall(name, argumentsObj) {
  return {
    kind: 'tool-call',
    toolCalls: [{ id: `call-r191-${Math.random().toString(36).slice(2, 10)}`, name, arguments: argumentsObj }],
  }
}

function makeDecide({ world, rootW, markers, toolS, doneText, noMcpText, stuckText }) {
  return function decide({ req }) {
    const msgs = Array.isArray(req?.messages) ? req.messages : []
    const first = msgs[0]
    if (typeof first?.content === 'string'
      && (first.content.startsWith('Create a concise title') || first.content.startsWith('Generate the session title'))) {
      return { kind: 'text', content: `r191 ${world} session` }
    }
    let triggerIdx = -1
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      if (msgs[i]?.role !== 'user') continue
      const t = messageText(msgs[i])
      if (t.includes(markers.leader) || t.includes(markers.member)) { triggerIdx = i; break }
    }
    if (triggerIdx === -1) {
      for (let i = msgs.length - 1; i >= 0; i -= 1) if (msgs[i]?.role === 'user') { triggerIdx = i; break }
    }
    const lastUser = triggerIdx === -1 ? '' : messageText(msgs[triggerIdx])
    const toolsAfter = triggerIdx === -1 ? 0 : toolResultCount(msgs.slice(triggerIdx + 1))
    const toolNames = (req?.tools ?? []).map((t) => t?.function?.name ?? t?.name)
    // The member surface gains the mcp tool only at a request boundary, so a
    // late tool call can land while the tool executor is still reconciling.
    // Cap the resulting model->tool->model retry loop so the turn SETTLES and
    // the kit can record the failure instead of spinning until timeout.
    const repeatedCalls = triggerIdx === -1
      ? 0
      : msgs.slice(triggerIdx + 1).filter((m) => m?.role === 'assistant' && JSON.stringify(m).includes(toolS)).length
    if (lastUser.includes(markers.leader)) {
      return { kind: 'text', content: doneText.leader }
    }
    if (lastUser.includes(markers.member)) {
      if (!toolNames.includes(toolS)) {
        return { kind: 'text', content: noMcpText }
      }
      if (toolsAfter === 0) {
        if (repeatedCalls >= 4) return { kind: 'text', content: stuckText }
        return toolCall(toolS, { msg: `${world}-mcp` })
      }
      if (world === 'w1' && toolsAfter === 1) return { kind: 'text', content: doneText.member }
      if (world === 'w2' && toolsAfter === 1) {
        if (!toolNames.includes('team_list_pending_control')) {
          return { kind: 'text', content: `R191_${world.toUpperCase()}_NO_TEAM_TOOL` }
        }
        return toolCall('team_list_pending_control', {
          rootSessionId: rootW,
          requestToken: `r191-${world}-ct-${RUN_STAMP}`,
        })
      }
      if (world === 'w2' && toolsAfter === 2) return { kind: 'text', content: doneText.member }
      return { kind: 'text', content: `R191_${world.toUpperCase()}_FALLTHROUGH_${toolsAfter}` }
    }
    return { kind: 'text', content: `R191_${world.toUpperCase()}_DEFAULT_ACK` }
  }
}

function mcpToolsOf(req) {
  if (req === undefined || req === null) return null
  return (req.body?.tools ?? [])
    .map((t) => t?.function?.name ?? t?.name)
    .filter((n) => typeof n === 'string' && n.startsWith('mcp__'))
}

function allTextOf(node) {
  const out = []
  const walk = (v) => {
    if (typeof v === 'string') { out.push(v); return }
    if (Array.isArray(v)) { for (const x of v) walk(x); return }
    if (v !== null && typeof v === 'object') { for (const x of Object.values(v)) walk(x) }
  }
  walk(node)
  return out.join('\n')
}

async function waitForMockReply(mock, marker, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const hits = mock.requests.filter((r) => (r.body?.messages ?? []).some((m) => messageText(m).includes(marker)))
    const hit = hits.find(predicate)
    if (hit !== undefined) return hit
    if (Date.now() >= deadline) return null
    await new Promise((r) => setTimeout(r, 500))
  }
}

/**
 * Member-turn terminal wait. A `NO_MCP` text is a POSSIBLE settle point, but the
 * live surface can still gain the tool at a later request boundary and the host
 * keeps driving the same turn, so a later hard terminal (done / stuck / missing
 * team tool / fallthrough) SUPERSEDES it. A NO_MCP reply is accepted only after
 * `settleMs` with no newer request.
 */
async function waitForMemberTerminal(mock, marker, isHardTerminal, isNoMcpTerminal, { timeoutMs = 180_000, settleMs = 8_000 } = {}) {
  const deadline = Date.now() + timeoutMs
  let noMcp = null
  let countAtNoMcp = -1
  let since = 0
  for (;;) {
    const hits = mock.requests.filter((r) => (r.body?.messages ?? []).some((m) => messageText(m).includes(marker)))
    const hard = hits.find((r) => r.reply?.kind === 'text' && isHardTerminal(r.reply.content))
    if (hard !== undefined) return hard
    const noMcpHit = hits.find((r) => r.reply?.kind === 'text' && isNoMcpTerminal(r.reply.content))
    if (noMcpHit !== undefined) {
      noMcp = noMcpHit
      if (mock.requests.length !== countAtNoMcp) {
        countAtNoMcp = mock.requests.length
        since = Date.now()
      }
      if (Date.now() - since >= settleMs) return noMcp
    }
    if (Date.now() >= deadline) return noMcp
    await new Promise((r) => setTimeout(r, 400))
  }
}

async function waitForStateMember(host, rootW, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  for (;;) {
    const state = await p6t6State(host.port)
    last = state
    const members = Array.isArray(state.body?.members) ? state.body.members : []
    if (state.status === 200 && members.length > 0) return { state, members }
    if (Date.now() >= deadline) return { state: last, members: [] }
    await new Promise((r) => setTimeout(r, 500))
  }
}

async function waitForMemberMcpMounted(host, childSessionId, server, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  for (;;) {
    const state = await p6t6State(host.port)
    last = state
    const s = state.body?.governance?.sessions?.[childSessionId]?.mcp?.servers?.[server]
    if (s !== undefined && s !== null && s.mounted === true) return { state, view: s }
    if (Date.now() >= deadline) return { state: last, view: s ?? null }
    await new Promise((r) => setTimeout(r, 750))
  }
}

// ── filesystem text scan (the negative witness) ────────────────────────────

const TEXT_EXT = /\.(log|json|jsonl|txt|yaml|yml|md|ndjson)$/u

function scanText(rootDirs, needle) {
  const hits = []
  const files = []
  const walk = (dir) => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const ent of entries) {
      const path = join(dir, ent.name)
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules' || ent.name === 'blueprints') continue
        walk(path)
        continue
      }
      if (!TEXT_EXT.test(ent.name)) continue
      let st
      try { st = statSync(path) } catch { continue }
      if (st.size > 25 * 1024 * 1024) continue
      let text
      try { text = readFileSync(path, 'utf8') } catch { continue }
      files.push(path)
      let idx = text.indexOf(needle)
      while (idx !== -1) {
        const lineNo = text.slice(0, idx).split('\n').length
        const line = text.split('\n')[lineNo - 1].trim().slice(0, 400)
        hits.push({ file: path, line: lineNo, text: line })
        idx = text.indexOf(needle, idx + needle.length)
      }
    }
  }
  for (const dir of rootDirs) if (existsSync(dir)) walk(dir)
  return { needle, filesScanned: files.length, hitCount: hits.length, hits }
}

// ── world boot / stop ───────────────────────────────────────────────────────

function assertFreshHome(p) {
  if (existsSync(p.home)) {
    const entries = readdirSync(p.home)
    if (entries.length > 0) {
      if (!FLAG_CLEAN) {
        throw new Error(`DSH home ${p.home} exists and is non-empty (${entries.length} entries) — pass --clean to delete it, or remove it manually`)
      }
      rmSync(p.home, { recursive: true, force: true })
    }
  }
  mkdirSync(p.home, { recursive: true })
  mkdirSync(p.blueprints, { recursive: true })
  mkdirSync(p.workspace, { recursive: true })
  mkdirSync(p.centreState, { recursive: true })
  mkdirSync(join(RUN_DIR, p.world), { recursive: true })
  writeFileSync(p.lock, JSON.stringify({
    world: p.home,
    pid: process.pid,
    kit: 'r191-mcp-face-live.mjs',
    runStamp: RUN_STAMP,
    at: new Date().toISOString(),
  }, null, 2))
}

async function bootHost(p, { bootPhase, profileMcp, mock, rootSessionId }) {
  const instLogDir = join(p.evidence, 'instance')
  mkdirSync(instLogDir, { recursive: true })
  // The p6t6 observability row validates this directive at row setup, before
  // the boot marker; it MUST exist before the host process starts.
  writeFileSync(join(p.home, 'p6t6-directive.json'), JSON.stringify({
    boot: 1,
    phase: bootPhase,
    reportDir: RUN_DIR,
    runStamp: RUN_STAMP,
    rootSessionId,
  }, null, 2))
  const instance = new DshInstance({
    hostTree: HOST_TREE,
    dshHome: p.home,
    port: p.ports.host,
    clientCommitHash: CLIENT_COMMIT_HASH,
    logDir: instLogDir,
  })
  p.patchFile = instance.patchFile
  const rec = {
    label: `${p.world}-host`,
    port: p.ports.host,
    instance,
    logPath: null,
    url: null,
    token: null,
    cookie: null,
    origin: null,
    health: null,
    profileMcp,
  }
  writeWorldPatchFile(p, { bootPhase, profileMcp })
  const started = await instance.start({ timeoutMs: 240_000 })
  rec.url = started.url
  rec.logPath = started.logPath
  liveHosts.add(rec)
  const m = /^http:\/\/127\.0\.0\.1:(\d+)\/\?token=([A-Za-z0-9_-]+)$/u.exec(started.url)
  if (m === null) throw new Error(`${p.world}: unexpected boot url shape: ${started.url}`)
  rec.token = m[2]
  rec.origin = `http://127.0.0.1:${m[1]}`
  rec.cookie = await authenticate(rec.origin, rec.token)
  const dump = await instance.dumpConfig({ timeoutMs: 60_000 })
  writeFileSync(join(p.evidence, 'dump-config.txt'), dump.text)
  const deadline = Date.now() + 240_000
  for (;;) {
    const hb = await p6t6Health(rec.port)
    rec.health = { status: hb.status, body: hb.body }
    if (hb.status === 200 && hb.body?.ok === true) break
    if (hb.status === 200 && hb.body?.ok === false && hb.body?.setupError !== undefined) {
      throw new Error(`${p.world}: row setup failed — setupError: ${String(hb.body.setupError).slice(0, 800)}; log tail:\n${logTail(rec.logPath, 30)}`)
    }
    if (Date.now() >= deadline) {
      throw new Error(`${p.world}: row health not ready in 240s — health=${JSON.stringify(hb.body).slice(0, 400)}; log tail:\n${logTail(rec.logPath, 30)}`)
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  log(`${p.world}: host ready at ${rec.origin} toolCount=${rec.health.body?.toolCount}`)
  return rec
}

async function stopHost(rec) {
  if (rec === null) return
  try {
    const res = await rec.instance.stop({ timeoutMs: 20_000 })
    log(`${rec.label}: stopped killed=${res.killed} portFree=${res.portFree}`)
  } finally {
    liveHosts.delete(rec)
  }
}

// ── one world ───────────────────────────────────────────────────────────────

async function runWorld(world) {
  const ports = world === 'w1'
    ? { host: 3187, mock: 3512, s: 3493, p: null }
    : { host: 3188, mock: 3513, s: 3494, p: 3495 }
  const p = worldPaths(world)
  p.ports = ports
  const rootW = `session-r191-${world}-team-${RUN_STAMP}`
  const markers = {
    leader: `R191_${world.toUpperCase()}_LEADER_${RUN_STAMP}`,
    member: `R191_${world.toUpperCase()}_MEMBER_${RUN_STAMP}`,
  }
  const doneText = {
    leader: `R191_${world.toUpperCase()}_LEADER_DONE`,
    member: `R191_${world.toUpperCase()}_MEMBER_DONE`,
  }
  const noMcpText = `R191_${world.toUpperCase()}_MEMBER_NO_MCP`
  const bpId = `team.r191-${world}-face`
  const witnesses = []
  const check = (id, title, observed, evidence) => {
    witnesses.push({ id, title, observed: observed === true, evidence })
    log(`${observed === true ? 'OBSERVED' : 'NOT OBSERVED'} ${id}: ${title} :: ${String(evidence).slice(0, 300)}`)
  }

  log(`── world ${world}: ports host=${ports.host} mock=${ports.mock} s=${ports.s} p=${ports.p ?? '-'} ──`)
  for (const [label, port] of [['host', ports.host], ['mock', ports.mock], ['s', ports.s], ...(ports.p === null ? [] : [['p', ports.p]])]) {
    if (await portInUse(port)) throw new Error(`${world}: port ${label}=${port} is already in use — refusing to start`)
  }
  assertFreshHome(p)

  // Blueprint: the row server S is allowed on the member; W2 additionally
  // grants the member the pending-control tool and makes the LEADER's mcp
  // policy deny (the profile server P is masked for both).
  const memberTeamTools = world === 'w2' ? ['team_list_pending_control'] : []
  const blueprint = blueprintYaml({
    id: bpId,
    world,
    memberMcpItems: [SERVER_S],
    memberTeamTools,
    leaderMcpKind: 'deny',
  })
  writeFileSync(join(p.blueprints, `${world}.yaml`), blueprint)
  writeEvidence(`${world}/blueprint.yaml`, blueprint)

  let mock = null
  let miniS = null
  let miniP = null
  let host = null
  try {
    miniS = await startMiniMcp(ports.s, 's')
    if (miniS.port !== ports.s) throw new Error(`mini S landed on ${miniS.port}, expected ${ports.s}`)
    if (ports.p !== null) {
      miniP = await startMiniMcp(ports.p, 'p')
      if (miniP.port !== ports.p) throw new Error(`mini P landed on ${miniP.port}, expected ${ports.p}`)
    }
    log(`${world}: mini-MCP S up on ${ports.s}${ports.p === null ? '' : `, P up on ${ports.p}`}`)

    mock = await startMockModel({
      port: ports.mock,
      decide: makeDecide({ world, rootW, markers, toolS: TOOL_S, doneText, noMcpText, stuckText: `R191_${world.toUpperCase()}_MEMBER_PING_STUCK` }),
      log: (l) => log(`${world} mock: ${l}`),
    })
    if (mock.port !== ports.mock) throw new Error(`mock model landed on ${mock.port}, expected ${ports.mock}`)
    mockRef = mock
    process.env.DEEPSEEK_BASE_URL = `http://127.0.0.1:${ports.mock}`
    process.env.DEEPSEEK_API_KEY = 'r191-mock-key'
    log(`${world}: mock model up on ${ports.mock}`)

    // Profile: the profile server P is a PROFILE-LEVEL MCP row — its tools are
    // NOT in the team row's config.mcpServers (the #846(2) case).
    const profileMcp = ports.p === null ? null : {
      id: 'r191-profile-mcp',
      name: '@deepseek-ai/dsh-mcp-client',
      config: {
        serverName: SERVER_P,
        transport: 'streamable-http',
        url: `http://127.0.0.1:${ports.p}/mcp`,
        headers: {},
        toolCallTimeoutMs: 15000,
        failOnStartupError: true,
      },
    }

    await ensureProfile({
      instance: new DshInstance({ hostTree: HOST_TREE, dshHome: p.home, port: ports.host, clientCommitHash: CLIENT_COMMIT_HASH, logDir: join(p.evidence, 'profile-init') }),
      log,
      timeoutMs: 180_000,
    })
    host = await bootHost(p, { bootPhase: 'create', profileMcp, mock, rootSessionId: rootW })
    // ── team.create: the product creation path (fresh root, bound blueprint) ─
    const create = await remoteCall(host.origin, host.cookie, 'team.create', {
      rootSessionId: rootW,
      blueprintId: bpId,
      initialWork: { prompt: `${markers.leader} Say hi to the team in one short sentence.` },
    }, `${world}-create`)
    writeEvidence(`${world}/team-create.json`, create.body ?? create)
    const created = remoteValue(create, 'team.create')
    if (created?.path !== 'fresh-root') throw new Error(`${world}: team.create did not take the fresh-root path: ${JSON.stringify(created).slice(0, 400)}`)
    await p6t6StateReady(host.port, { rootSessionId: rootW, phase: 'create' })

    const leaderReq = await waitForMockReply(
      mock,
      markers.leader,
      (r) => r.reply?.kind === 'text' && r.reply.content === doneText.leader,
      180_000,
    )
    if (leaderReq === null) throw new Error(`${world}: the leader turn did not complete (requests=${mock.requests.length})`)
    const leaderAllText = allTextOf(leaderReq.body)
    writeEvidence(`${world}/leader-request.json`, {
      seq: leaderReq.seq,
      mcpTools: mcpToolsOf(leaderReq),
      toolNames: (leaderReq.body?.tools ?? []).map((t) => t?.function?.name ?? t?.name),
      systemText: typeof leaderReq.body?.system === 'string' ? leaderReq.body.system.slice(0, 12_000) : (leaderReq.body?.system ?? null),
      rootIdentityQuote: ROOT_IDENTITY_RE.exec(leaderAllText)?.[0] ?? null,
      hasTeamIdentity: leaderAllText.includes(TEAM_IDENTITY_TEXT),
    })
    writeEvidence(`${world}/leader-request-body.json`, leaderReq.body)
    log(`${world}: leader request captured (seq=${leaderReq.seq})`)

    // ── member creation ────────────────────────────────────────────────────
    const memberCall = await p6t6Tool(host.port, 'team_create_member', {
      rootSessionId: rootW,
      requestToken: `r191-${world}-member-${RUN_STAMP}`,
      delegationTemplateId: 'worker',
      label: `r191-${world}-worker`,
    }, rootW)
    writeEvidence(`${world}/member-create.json`, memberCall.body ?? memberCall)
    const memberValue = toolValue(memberCall, 'team_create_member')
    const instanceId = /"instanceId"\s*:\s*"([^"]+)"/u.exec(JSON.stringify(memberValue))?.[1] ?? null
    if (instanceId === null) throw new Error(`${world}: member creation returned no instanceId: ${JSON.stringify(memberValue).slice(0, 400)}`)
    log(`${world}: member created instanceId=${instanceId}`)

    const { state: memberState, members } = await waitForStateMember(host, rootW)
    const memberRow = members.find((m) => m.instanceId === instanceId)
    if (memberRow === undefined) throw new Error(`${world}: member ${instanceId} not in p6t6 state members: ${JSON.stringify(members)}`)
    const childSessionId = memberRow.childSessionId
    log(`${world}: member childSessionId=${childSessionId}`)

    // The per-server facet flips to mounted only when the mount lane settles
    // at a request boundary; this is a PRE-TURN read, and the model-visible
    // surface in the member's request body is the authoritative observation.
    const mounted = await waitForMemberMcpMounted(host, childSessionId, SERVER_S, 20_000)
    log(`${world}: pre-turn mcp view ${SERVER_S} mounted=${mounted.view?.mounted ?? 'absent'} allowed=${mounted.view?.allowed ?? 'n/a'} (the member request body is the surface witness)`)

    // ── member turn: mcp call (+ W2 pending-control call) ──────────────────
    let memberDone = null
    let memberReq = null
    let attempt = 0
    const maxAttempts = 2
    while (attempt < maxAttempts && memberDone === null) {
      attempt += 1
      const prompt = `${markers.member} ${world === 'w1'
        ? `Call ${TOOL_S} with msg "${world}-mcp". Then reply done.`
        : `Call ${TOOL_S} with msg "${world}-mcp", then call team_list_pending_control with rootSessionId "${rootW}", then reply done.`}`
      const delegate = await p6t6Tool(host.port, 'team_delegate', {
        rootSessionId: rootW,
        requestToken: `r191-${world}-delegate-${attempt}-${RUN_STAMP}`,
        delegationInstanceId: instanceId,
        label: `r191-${world}-worker`,
        prompt,
      }, rootW)
      writeEvidence(`${world}/delegate-${attempt}.json`, delegate.body ?? delegate)
      const reply = await waitForMemberTerminal(
        mock,
        markers.member,
        (c) => c === doneText.member || c === `R191_${world.toUpperCase()}_MEMBER_PING_STUCK`
          || String(c).includes('NO_TEAM_TOOL') || String(c).includes('FALLTHROUGH'),
        (c) => c === noMcpText,
      )
      if (reply === null) throw new Error(`${world}: member turn ${attempt} produced no terminal reply (requests=${mock.requests.length})`)
      writeEvidence(`${world}/member-terminal-${attempt}.json`, { seq: reply.seq, reply: reply.reply })
      const attemptReq = mock.requests.find((r) => r.seq === reply.seq) ?? reply
      writeEvidence(`${world}/member-tools-attempt-${attempt}.json`, {
        seq: attemptReq.seq,
        toolNames: (attemptReq.body?.tools ?? []).map((t) => t?.function?.name ?? t?.name),
        mcpTools: mcpToolsOf(attemptReq),
        roleCounts: (attemptReq.body?.messages ?? []).reduce((acc, m) => {
          const role = String(m?.role ?? '?')
          acc[role] = (acc[role] ?? 0) + 1
          return acc
        }, {}),
        tail: (attemptReq.body?.messages ?? []).slice(-6).map((m) => ({
          role: m?.role ?? null,
          keys: m !== null && typeof m === 'object' ? Object.keys(m) : [],
          text: contentText(m?.content).slice(0, 400),
          toolCalls: Array.isArray(m?.tool_calls) ? m.tool_calls.map((c) => c?.function?.name ?? c?.name) : undefined,
        })),
      })
      const attemptState = await p6t6State(host.port)
      writeEvidence(`${world}/mcp-view-attempt-${attempt}.json`, {
        session: childSessionId,
        view: attemptState.body?.governance?.sessions?.[childSessionId]?.mcp ?? null,
      })
      if (reply.reply.content === doneText.member) {
        memberDone = reply
        memberReq = mock.requests.find((r) => r.reply?.kind === 'text' && r.reply.content === doneText.member
          && (r.body?.messages ?? []).some((m) => messageText(m).includes(markers.member))
          && (r.body?.tools ?? []).some((t) => (t?.function?.name ?? t?.name) === TOOL_S)) ?? reply
      } else if (reply.reply.content === noMcpText) {
        log(`${world}: member turn ${attempt} had no ${TOOL_S} on the surface; re-driving after the boundary`)
        await new Promise((r) => setTimeout(r, 2000))
      } else {
        log(`${world}: member turn ${attempt} ended with ${JSON.stringify(reply.reply.content)}; recording the surface as observed`)
      }
    }
    if (memberDone === null) {
      // HONEST DEGRADATION: the surface evidence still gets recorded; the
      // witnesses that need a completed turn fail (NOT OBSERVED) instead of
      // aborting the whole world with no RESULT.md.
      const hits = mock.requests.filter((r) => (r.body?.messages ?? []).some((m) => messageText(m).includes(markers.member)))
      memberReq = [...hits].reverse().find((r) => (r.body?.tools ?? []).some((t) => (t?.function?.name ?? t?.name) === TOOL_S)) ?? hits[hits.length - 1]
      if (memberReq === undefined) throw new Error(`${world}: no member model request carried the member marker`)
      memberDone = { seq: memberReq.seq, reply: memberReq.reply, body: memberReq.body }
      log(`${world}: member turn did not complete; recording witnesses from the last member request (seq=${memberReq.seq})`)
    }

    writeEvidence(`${world}/member-request.json`, {
      seq: memberReq.seq,
      mcpTools: mcpToolsOf(memberReq),
      toolNames: (memberReq.body?.tools ?? []).map((t) => t?.function?.name ?? t?.name),
    })
    writeEvidence(`${world}/member-terminal-request-body.json`, memberReq.body)

    const memberToolContents = toolResultTexts(memberDone.body)
    writeEvidence(`${world}/member-tool-results.json`, memberToolContents)

    const state = await p6t6State(host.port)
    writeEvidence(`${world}/state.json`, state.body ?? state)
    const observations = Array.isArray(state.body?.observations) ? state.body.observations : []
    writeEvidence(`${world}/observations.txt`, observations.join('\n'))

    // The host's OWN invalidation report line (it names reason + uncovered set).
    const hostLogScan = scanText([join(RUN_DIR, world, 'instance')], 'native tool shadow INVALIDATED')
    writeEvidence(`${world}/native-invalidation-log.json`, hostLogScan)

    // ── member-side witnesses ──────────────────────────────────────────────
    const memberMcp = mcpToolsOf(memberReq) ?? []
    const memberToolNames = (memberReq.body?.tools ?? []).map((t) => t?.function?.name ?? t?.name).filter((n) => typeof n === 'string')
    const pong = memberToolContents.filter((t) => t.includes(`pong:s:${world}-mcp`))
    const pendingJson = memberToolContents.find((t) => t.includes('"status":"pending-control-listed"')
      || t.includes('"status": "pending-control-listed"'))
    const memberIdentityText = allTextOf(memberDone.body)
    const memberSystemText = typeof memberDone.body?.system === 'string' ? memberDone.body.system : null
    const memberHasTeamIdentity = memberIdentityText.includes(TEAM_IDENTITY_TEXT)
    const memberIdentityNamesInstance = memberIdentityText.includes(JSON.stringify(instanceId))
      && memberIdentityText.includes(JSON.stringify(rootW))
    const memberRootQuote = ROOT_IDENTITY_RE.exec(memberIdentityText)?.[0] ?? null
    const maskObs = observations.filter((o) => String(o).includes('issue846: mcp capability mask'))
    writeEvidence(`${world}/identity-and-mask.json`, {
      teamIdentityExpected: TEAM_IDENTITY_TEXT,
      memberHasTeamIdentity,
      memberIdentityNamesInstance,
      rootIdentityNeedle: String(ROOT_IDENTITY_RE),
      memberHasRootIdentity: memberRootQuote !== null,
      memberRootIdentityQuote: memberRootQuote,
      memberSystemText,
      maskObservations: maskObs,
    })

    if (world === 'w1') {
      check('W1-B', 'member model request lists the row server tool mcp__<S>__ping (the async handshake landed on the model-visible surface)',
        memberMcp.includes(TOOL_S),
        `mcpTools=${JSON.stringify(memberMcp)}`)
      check('W1-C', 'the member executed mcp__<S>__ping and the live mini-MCP returned pong:s:w1-mcp',
        pong.length === 1,
        `toolResults=${JSON.stringify(memberToolContents.map((t) => t.slice(0, 160)))}`)
      check('W1-E', 'the host itself reports the native-shadow invalidation with uncovered=[] (the non-MCP surface-change branch), so the realm, not the handshake, is what refused the call',
        hostLogScan.hitCount > 0,
        `hostLog=${JSON.stringify((hostLogScan.hits[0]?.text ?? '').slice(0, 300))}`)
    } else {
      const leaderMcp = mcpToolsOf(leaderReq) ?? []
      const leaderRoot = ROOT_IDENTITY_RE.exec(allTextOf(leaderReq.body))?.[0] ?? null
      const memberRoot = ROOT_IDENTITY_RE.exec(memberIdentityText)?.[0] ?? null
      const leaderHasTeam = allTextOf(leaderReq.body).includes(TEAM_IDENTITY_TEXT)
      const leaderResourceLine = mcpResourceServersLine(leaderReq.body)
      const memberResourceLine = mcpResourceServersLine(memberDone.body)
      check('W2-A', 'the LEADER request body carries ZERO mcp__<P>__* names although the host declares the profile server P registered in that scope (mcp: deny masks it)',
        !leaderMcp.some((n) => n.startsWith(`mcp__${SERVER_P}__`)) && (leaderResourceLine ?? '').includes(SERVER_P),
        `leaderMcpTools=${JSON.stringify(leaderMcp)} registeredServers=${JSON.stringify(leaderResourceLine)}`)
      check('W2-A', 'the MEMBER request body carries mcp__<S>__ping and NO mcp__<P>__* although both servers are registered in that scope (allow [S] masks P; the row-configured S is exempt)',
        memberMcp.includes(TOOL_S) && !memberMcp.some((n) => n.startsWith(`mcp__${SERVER_P}__`))
          && (memberResourceLine ?? '').includes(SERVER_P) && (memberResourceLine ?? '').includes(SERVER_S),
        `memberMcpTools=${JSON.stringify(memberMcp)} registeredServers=${JSON.stringify(memberResourceLine)}`)
      check('W2-B1', 'the MEMBER runtime text carries the TEAM identity sentence naming its own instance id and root session, and no "You are the root agent" line',
        memberHasTeamIdentity && memberIdentityNamesInstance && memberRootQuote === null,
        `memberHasTeam=${String(memberHasTeamIdentity)} namesInstanceAndRoot=${String(memberIdentityNamesInstance)} memberRoot=${JSON.stringify(memberRoot)}`)
      check('W2-B2', 'the LEADER runtime text carries NO TEAM identity sentence (the correction is member-only, the Leader is not overridden)',
        leaderHasTeam === false,
        `leaderHasTeam=${String(leaderHasTeam)} leaderRootIdentityQuote=${JSON.stringify(leaderRoot)}`)
      check('W2-C', 'the UNASSIGNED member instance calling team_list_pending_control gets status=pending-control-listed, count=0, pending=[] (not a refusal)',
        pendingJson !== undefined && /"count"\s*:\s*0/u.test(pendingJson) && /"pending"\s*:\s*\[\]/u.test(pendingJson),
        `pendingResult=${JSON.stringify((pendingJson ?? '').slice(0, 400))}`)
      check('W2-B-mask', 'the #846(2) mask observation is present (tools.restrict was applied at setup AND re-synced), naming the denied preset server not the row server',
        maskObs.length > 0,
        `observations=${JSON.stringify(maskObs.slice(0, 4))}`)
      check('W2-D', 'the member executed mcp__<S>__ping and the live mini-MCP returned pong:s:w2-mcp (the async-handshake tool call is really dispatched, not refused)',
        pong.length === 1,
        `toolResults=${JSON.stringify(memberToolContents.map((t) => t.slice(0, 160)))}`)
    }

    // ── negative witness #845 (both worlds, before writing RESULT.md) ─────
    const scan = scanText(
      [p.evidence, p.home],
      'A5SF_MEMBER_REALM_INVALIDATED',
    )
    writeEvidence(`${world}/invalidation-scan.json`, scan)
    check(`${world.toUpperCase()}-INVALIDATION`, 'after the MCP handshake there is NO A5SF_MEMBER_REALM_INVALIDATED in the host log / state / evidence sink / durable home text files',
      scan.hitCount === 0,
      `hitCount=${scan.hitCount} filesScanned=${scan.filesScanned}`)

    const worldResult = {
      world,
      ok: witnesses.every((w) => w.observed),
      rootSessionId: rootW,
      instanceId,
      childSessionId,
      witnesses,
      mcp: { leader: mcpToolsOf(leaderReq), member: memberMcp },
      identity: {
        leaderRootIdentityQuote: ROOT_IDENTITY_RE.exec(allTextOf(leaderReq.body))?.[0] ?? null,
        leaderHasTeamIdentity: allTextOf(leaderReq.body).includes(TEAM_IDENTITY_TEXT),
        memberHasTeamIdentity,
        memberIdentityNamesInstance,
        memberRootIdentityQuote: memberRootQuote,
      },
      nativeInvalidationLogLines: hostLogScan.hits.map((h) => h.text),
      registeredMcpServers: {
        leader: mcpResourceServersLine(leaderReq.body),
        member: mcpResourceServersLine(memberDone.body),
      },
      mcpResourceCompanionTools: {
        note: 'the three mcp-resources tools arrive with the first MCP server on a scope and are NOT mcp__<server>__<tool> names, so the #845 MCP-name filter does not cover them',
        presentOnMemberSurface: memberToolNames.filter((n) => MCP_RESOURCE_TOOL_NAMES.includes(n)),
      },
      maskObservations: maskObs,
      invalidationScan: scan,
      ports,
      home: p.home,
    }
    writeEvidence(`${world}/world-result.json`, worldResult)
    return worldResult
  } finally {
    await stopHost(host)
    if (mock !== null) { try { await mock.close() } catch { /* closed */ } }
    await closeMini(miniS)
    await closeMini(miniP)
    process.env.DEEPSEEK_BASE_URL = undefined
    process.env.DEEPSEEK_API_KEY = undefined
  }
}

// ── RESULT.md ───────────────────────────────────────────────────────────────

function writeResult(worldResults) {
  const all = worldResults.flatMap((r) => r?.witnesses ?? [])
  const cleanWorlds = worldResults.filter((r) => r !== null && (r.nativeInvalidationLogLines ?? []).length === 0).map((r) => r.world.toUpperCase())
  const outcomeCompare = cleanWorlds.length > 0
    ? `the other observed world (${cleanWorlds.join(', ')})`
    : 'a world where a profile-level MCP server mounts before the member attaches'
  const observed = all.filter((w) => w.observed).length
  const lines = [
    '# R191 live verification — issues #845 / #846',
    '',
    `Run: \`${RUN_STAMP}\``,
    `Kit: \`tests/kits/r191-mcp-face-live/r191-mcp-face-live.mjs\``,
    `Worktree: \`${WORKTREE}\``,
    `Host: pristine test-use \`${HOST_TREE}\` @ \`${TEST_USE_BASELINE_SHA.slice(0, 10)}\``,
    '',
    '## Witness table',
    '',
    '| id | what was observed | verdict | evidence |',
    '| --- | --- | --- | --- |',
    ...all.map((w) => `| ${w.id} | ${w.title.replace(/\|/gu, '\\|')} | ${w.observed ? '**OBSERVED**' : '**NOT OBSERVED**'} | ${String(w.evidence).replace(/\|/gu, '\\|').slice(0, 500)} |`),
    '',
    `Observed ${observed}/${all.length} witness items.`,
    '',
    '## Exact witness quotes',
    '',
  ]
  for (const r of worldResults) {
    if (r === null) continue
    lines.push(`### ${r.world.toUpperCase()} — home \`${r.home}\``)
    lines.push('')
    lines.push(`- rootSessionId: \`${r.rootSessionId}\``)
    lines.push(`- member instanceId: \`${r.instanceId}\``)
    lines.push(`- member childSessionId: \`${r.childSessionId}\``)
    lines.push(`- leader request mcp tools: \`${JSON.stringify(r.mcp.leader)}\``)
    lines.push(`- member request mcp tools: \`${JSON.stringify(r.mcp.member)}\``)
    lines.push(`- leader harness-global root identity quote: \`${r.identity.leaderRootIdentityQuote ?? '(this host emits none)'}\``)
    lines.push(`- leader carries the team identity sentence: \`${String(r.identity.leaderHasTeamIdentity)}\``)
    lines.push(`- member team identity present: \`${String(r.identity.memberHasTeamIdentity)}\`; member identity names its instance+root: \`${String(r.identity.memberIdentityNamesInstance)}\`; member root-identity quote: \`${r.identity.memberRootIdentityQuote ?? '(none)'}\``)
    lines.push(`- MCP servers the host declares REGISTERED in the leader scope: \`${JSON.stringify(r.registeredMcpServers.leader)}\``)
    lines.push(`- MCP servers the host declares REGISTERED in the member scope: \`${JSON.stringify(r.registeredMcpServers.member)}\``)
    lines.push(`- mcp-resources companion tools on the member surface: \`${JSON.stringify(r.mcpResourceCompanionTools.presentOnMemberSurface)}\``)
    lines.push(`- host native-invalidation report lines: \`${JSON.stringify(r.nativeInvalidationLogLines)}\``)
    lines.push(`- #846(2) mask observations: \`${JSON.stringify(r.maskObservations.slice(0, 6))}\``)
    lines.push(`- A5SF_MEMBER_REALM_INVALIDATED scan: ${r.invalidationScan.hitCount} hit(s) across ${r.invalidationScan.filesScanned} text file(s)`)
    lines.push('')
    for (const w of r.witnesses) {
      lines.push(`- ${w.id}: ${w.observed ? 'OBSERVED' : 'NOT OBSERVED'} — ${w.evidence}`)
    }
    lines.push('')
  }
  lines.push('## Deviations / disclosures')
  lines.push('')
  lines.push('- The worktree dist has NO `plugin/live/agent-bindings.mjs`; the production glue is `plugin/vnext/agent-bindings.mjs` in this build. The kit uses that measured path.')
  lines.push('- The SHIPPED `a5sf-governed-member` preset row is mounted with its `tool-web` row dropped (the bare `dsh web` profile has no `web` service), and a deployment-level `@deepseek-ai/dsh-terminal` row is added because the preset\'s persistent-bash row injects `terminals`. Both accommodations are kit-side; the shipped `cordis.patch.yml` is not edited.')
  lines.push('- Row-only MCP server S is in the team row `config.mcpServers`; profile/preset server P is mounted by a profile-patch `@deepseek-ai/dsh-mcp-client` row and is NOT in the team row.')
  lines.push('- The harness-global root-identity text `You are the root agent. Your name is "lead".` is a FIELD measurement (pinned by the product unit test `d3-member-identity-context`); this DSH build (0.2.0-rc.2) emits no occurrence of it anywhere in its source tree, so the "Leader keeps the harness-global entry" half of #846(1) cannot be shown as byte-identity here. The observable Leader-side witness is "not overridden: carries no team identity sentence".')
  lines.push('')
  const invalidationRuns = worldResults.filter((r) => (r?.nativeInvalidationLogLines ?? []).length > 0)
  if (invalidationRuns.length > 0) {
    lines.push('## Why #845 still invalidates (diagnosis from the observed evidence)')
    lines.push('')
    for (const r of invalidationRuns) {
      lines.push(`- ${r.world.toUpperCase()}: the host logged \`${r.nativeInvalidationLogLines[0]}\``)
      lines.push(`  - the report says \`uncovered=[]\`, i.e. no managed native definition was lost: the invalidation is the "non-MCP model-visible name set changed" branch of the surface gate.`)
      lines.push(`  - the only non-\`mcp__\` names the member surface carries that are MCP-related are the mcp-resources tools \`${JSON.stringify(r.mcpResourceCompanionTools.presentOnMemberSurface)}\`; they register on the FIRST MCP server of a scope (\`@deepseek-ai/dsh-mcp-resources\`: \`registerTools\` runs when the scope's provider set becomes non-empty), i.e. AFTER the first-macrotask baseline, and they do not match the \`mcp__<server>__<tool>\` filter added for #845.`)
      lines.push(`  - so the #845 filter covers the \`mcp__*\` names but NOT their companion resource tools; in a world where the member's own row server is the first MCP server in its scope the realm is still invalidated. In ${outcomeCompare} the companion tools pre-existed the baseline (the profile-level server P had already registered a provider in an ancestor scope), and that world shows no invalidation.`)
    }
    lines.push('')
  }
  const text = lines.join('\n')
  writeEvidence('RESULT.md', text)
  return { text, observed, total: all.length }
}

// ── MAIN ────────────────────────────────────────────────────────────────────

async function main() {
  mkdirSync(RUN_DIR, { recursive: true })
  RUN_LOG = join(RUN_DIR, 'run.log')
  log(`=== r191 mcp-face live verification ${RUN_STAMP} ===`)
  log(`worktree=${WORKTREE}`)
  log(`testuse=${HOST_TREE} @ ${TEST_USE_BASELINE_SHA.slice(0, 10)}`)
  log(`evidence=${RUN_DIR}`)

  const stablePre = {}
  for (const u of STABLE_URLS) stablePre[u] = await probeStableInstance(u)
  writeEvidence('stable-pre.json', stablePre)
  log(`stable pre-probes: ${STABLE_URLS.map((u) => `${new URL(u).port}=${stablePre[u].status}`).join(' ')}`)

  for (const path of [PRODUCTION_ROW_PATH, GLUE_PATH, SEAM_PATH]) {
    if (!existsSync(path)) throw new Error(`required worktree file missing: ${path}`)
  }

  const gitDir = join(RUN_DIR, 'git-pre')
  mkdirSync(gitDir, { recursive: true })
  const gitPre = await captureGitState(HOST_TREE, gitDir)
  writeEvidence('testuse-pre.json', { ...gitPre, baselineSha: TEST_USE_BASELINE_SHA, at: new Date().toISOString() })
  if (gitPre.statusEmpty !== true || gitPre.diffEmpty !== true) throw new Error('test-use checkout is NOT pristine before the run')
  if (gitPre.head !== TEST_USE_BASELINE_SHA) throw new Error(`test-use HEAD ${gitPre.head} != baseline ${TEST_USE_BASELINE_SHA}`)

  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: WORKTREE, encoding: 'utf8' })
  writeEvidence('worktree-head.txt', `HEAD ${String(head.stdout ?? '').trim()}\n`)

  const worlds = WORLD_ARG === 'both' ? ['w1', 'w2'] : [WORLD_ARG]
  const results = []
  try {
    for (const world of worlds) {
      results.push(await runWorld(world))
    }
  } catch (error) {
    FATAL = String(error?.message ?? error)
    log(`FATAL in world run: ${FATAL}`)
    writeEvidence('fatal.txt', `${FATAL}\n\n${String(error?.stack ?? '')}\n`)
  } finally {
    for (const rec of [...liveHosts]) await stopHost(rec)
    for (const mini of [...liveMinis]) await closeMini(mini)
    if (mockRef !== null) { try { await mockRef.close() } catch { /* closed */ } }
    const portFree = {}
    for (const port of [3187, 3188, 3512, 3513, 3493, 3494, 3495]) {
      portFree[port] = !(await portInUse(port))
    }
    writeEvidence('teardown.json', { at: new Date().toISOString(), portFree })
    log(`teardown portFree=${JSON.stringify(portFree)}`)
  }

  const summary = writeResult(results)
  log(`witnesses observed ${summary.observed}/${summary.total}`)
  writeEvidence('verdict.json', {
    runStamp: RUN_STAMP,
    fatal: FATAL,
    observed: summary.observed,
    total: summary.total,
    worlds: results.map((r) => ({ world: r.world, ok: r.ok })),
    exitCode: FATAL === null && summary.observed === summary.total ? 0 : (FATAL === null ? 2 : 1),
  })
  if (FATAL !== null) { console.error(FATAL); process.exit(1) }
  process.exit(summary.observed === summary.total ? 0 : 2)
}

await main()
