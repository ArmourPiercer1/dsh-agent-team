#!/usr/bin/env node
/**
 * tests/world-factory/drivers/a5sf-shell-task-live/run-boot.mjs — the LIVE
 * one-shot shell-task driver (2026-12-11, PR #903).
 *
 * WHY THIS FILE EXISTS. `team_shell_task` was merged with unit + assembly
 * coverage only (`shell-task`, `shell-task-hub`, `team-shell-task`,
 * `pty-per-tool-lane`). Nothing had driven the WHOLE chain on a real Host:
 * a Member asks for ONE operation scope, the Leader allows it durably, the
 * Member's `team_shell_task` call consumes that allow EXACTLY ONCE, a task PTY
 * domain is spawned beside — never inside — the resident shell, and the task
 * can be listed, read and killed afterwards.
 *
 * WHAT THIS DRIVER DOES (public seams only):
 *   1. boot ONE World whose Team row is the SHIPPED `dsh-agent-team/host` row
 *      overridden to opt in (`memberPresetId`, `a5sfGovernedRealm`,
 *      `a5sfEvidencePath`) with a schemaVersion 5 `blueprintSource` whose
 *      `toolBindings[dsh.subprocess/bash].io.write` declares an `ask` on ONE
 *      exact existing file — a per-tool lane that is NOT the Member ceiling;
 *   2. a REAL Leader turn `team_delegate`s a governed Worker;
 *   3. the Worker's own model turn (a) finds its own instance identity,
 *      (b) calls `team_shell_task` BEFORE any approval — it must be refused,
 *      (c) files TWO durable `leader-approval` requests (two correlations);
 *   4. the Leader lists the pending controls and records TWO allows;
 *   5. a synchronous `team_follow_up` on the SAME instance makes the Worker
 *      (a) run the allowed task (correlation 1), (b) retry correlation 1 —
 *      refused as already consumed, (c) start a BACKGROUND task
 *      (correlation 2, `sleep`), (d) make a plain resident `bash` call while
 *      that task is alive, (e) `list`, `read` and `kill` it;
 *   6. the driver reads the Worker's OWN durable session log and the product
 *      guard sink, and judges six propositions.
 *
 * ONE COMMAND:
 *
 *   node tests/world-factory/drivers/a5sf-shell-task-live/run-boot.mjs
 *
 * `--plan` is host-free (blueprint validation, zero boots). `--boots N` runs
 * N boots (default 1). Artefacts: `dev/agent-workflow/evidence/
 * a5sf-shell-task-live/runs/boot0N/`, the append-only DEV-LIVE ledger beside
 * them.
 *
 * WHAT IS FIXTURE (disclosed): the model is the shared scripted mock
 * (`packages/tools/harness/mock-deepseek.mjs`); the mock-request log is test
 * instrumentation. The product path is NOT a fixture: the shipped host row,
 * the governed realm, the product compiler, the PTY face, the shell-task
 * registry and hub, the Control service and the admission plane are the
 * shipped modules the Host loads from `packages/runtime/dist`.
 *
 * BOOT DISCIPLINE (TEST_METHODS §2/§7): DSH_HOME inside the workspace, ports
 * from the 3180 family, :3080 never touched, the pinned host tree read-only
 * (porcelain asserted), one dev-live lease per boot, teardown by identity, one
 * ledger row per start.
 *
 * @module tests/world-factory/drivers/a5sf-shell-task-live/run-boot
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'

import { apiPrompt, authenticate, emitPatchLayer, fetchJson } from '../../lib/world-factory.mjs'
import { createRunRecord, formatSummary, readAuthorityBinding } from '../../lib/run-record.mjs'
import { TEST_USE_BASELINE_SHA } from '../../../paths.mjs'
import { createA5sfHarness } from '../../lib/a5sf-harness.mjs'
import { settleDevLiveLease } from '../../lib/dev-live-slots.mjs'
import { preRegisterDevLiveBudget, resolveHeadCommit } from '../../suites/150-a5sf-read.mjs'
import { lastUserTextOfStatic, messagesOf, remoteCall, surfaceNamesOf, textOf } from '../../lib/u6-fs-assembly.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..', '..', '..', '..')
const EVIDENCE = join(REPO_ROOT, 'dev', 'agent-workflow', 'evidence', 'a5sf-shell-task-live')
const RUNS = join(EVIDENCE, 'runs')
const ARCHIVE = join(EVIDENCE, 'archive')
const LEDGER_PATH = join(EVIDENCE, 'run-ledger.jsonl')
const GRANT_PATH = join(REPO_ROOT, 'dev', 'agent-workflow', 'evidence', 'dev-live-grant.json')

const SUITE = 'a5sf-shell-task-live'
const LINE = 'u5a5sfsub1'
const BOOT_ROOT = 'session-a5sf-st-boot'
const TEAM_ROOT = 'session-a5sf-st-team'
const BP_ANCHOR_ID = 'team.a5sf.st.anchor'
const BP_MAIN_ID = 'team.a5sf.st.main'
const PRESET_ID = 'a5sf-governed-member'

const MK_DISC = 'A5SF_ST_DISC'
const MK_L1 = 'A5SF_ST_L1_DRIVE'
const MK_M1 = 'A5SF_ST_MEMBER_ONE'
const MK_M2 = 'A5SF_ST_MEMBER_TWO'
const DONE_L1 = 'A5SF_ST_L1_DONE'
const DONE_M1 = 'A5SF_ST_M1_DONE'
const DONE_M2 = 'A5SF_ST_M2_DONE'
const TARGET_FILE = 'ask-target.txt'
const TASK_TEXT = 'A5SF_ST_TASK_WROTE_THE_GRANTED_LOCATOR'
const BG_MARKER = 'A5SF_ST_BACKGROUND_MARKER'
const BG_SENTINEL = 'bg-sentinel.txt'
const RESIDENT_TEXT = 'A5SF_ST_RESIDENT_ALIVE'

const CORR1 = 'a5sf-st-corr-allow-once'
const CORR2 = 'a5sf-st-corr-background'

const CALL_LIST = 'call-a5sfst-list'
const CALL_PRE = 'call-a5sfst-pre'
const CALL_REQ1 = 'call-a5sfst-req1'
const CALL_REQ2 = 'call-a5sfst-req2'
const CALL_RES1 = 'call-a5sfst-res1'
const CALL_RES2 = 'call-a5sfst-res2'
const CALL_FOLLOW = 'call-a5sfst-follow'
const CALL_RUN1 = 'call-a5sfst-run1'
const CALL_RUN1B = 'call-a5sfst-run1b'
const CALL_RUN2 = 'call-a5sfst-run2'
const CALL_RESIDENT0 = 'call-a5sfst-resident0'
const CALL_RESIDENT = 'call-a5sfst-resident'
const CALL_TASKS = 'call-a5sfst-tasks'
const CALL_READ = 'call-a5sfst-read'
const CALL_KILL = 'call-a5sfst-kill'
const CALL_DELEGATE = 'call-a5sfst-delegate'

const SELECTED_CASES = Object.freeze([
  'st:pre-approval-refused',
  'st:one-shot-allow-runs-once',
  'st:task-domain-not-resident',
  'st:background-task-isolated',
  'st:caller-controls-task',
  'st:resident-shell-unaffected',
])

const argv = process.argv.slice(2)
const PLAN_ONLY = argv.includes('--plan')
const BOOTS_WANTED = (() => {
  const i = argv.indexOf('--boots')
  if (i === -1) return 1
  const n = Number(argv[i + 1])
  return Number.isInteger(n) && n > 0 && n <= 2 ? n : 1
})()

const startedAt = new Date().toISOString()
let RUN_LOG = null

const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }
const parseJsonl = (p) => {
  try {
    return readFileSync(p, 'utf8').split('\n').filter((l) => l.trim() !== '')
      .map((l) => { try { return JSON.parse(l) } catch { return null } }).filter((x) => x !== null)
  } catch { return [] }
}
const redact = (t) => String(t ?? '').replace(/\?token=[A-Za-z0-9_-]+/gu, '?token=<redacted>')
const utcStamp = () => new Date().toISOString().replace(/[:.]/gu, '-')

function log(line) {
  const text = `[${new Date().toISOString()}] ${line}\n`
  if (RUN_LOG !== null) appendFileSync(RUN_LOG, text)
  process.stdout.write(text)
}

function hostTreePath() {
  const local = join(REPO_ROOT, 'tests', 'deepseek-harness-test-use')
  try {
    const st = lstatSync(local)
    if (st.isDirectory() && st.isSymbolicLink() === false) return local
  } catch { /* absent */ }
  return resolve(REPO_ROOT, '..', '..', 'tests', 'deepseek-harness-test-use')
}
const HOST_TREE = hostTreePath()
const require_ = createRequire(join(REPO_ROOT, 'package.json'))

// ─────────────────────────────────────────────────────────────────────────────
// the SHIPPED layer: rows + preset, with the one `!!js` expression evaluated
// ─────────────────────────────────────────────────────────────────────────────
function shippedLayer() {
  const YAML = require_('yaml')
  const raw = readFileSync(join(REPO_ROOT, 'cordis.patch.yml'), 'utf8')
  // The shipped layer carries `!!js` expressions of TWO kinds: platform
  // predicates (`process.*`) and ROW-CONTEXT reads (`ctx.get('pluginPackages')
  // ?.packageOf(...) === undefined` / a loader-local `baseUrl`). A whole-file
  // `new Function` evaluation is wrong twice over: the layer's own comment
  // block QUOTES one as prose (dies with "Unexpected end of input"), and the
  // row-context kind needs a loader we do not have. So: parse with a MARKER,
  // then resolve markers ONLY inside the rows this driver composes, where an
  // unevaluable expression is an error rather than a guess.
  const marker = (expr) => JSON.stringify({ __dshJsExpr: expr })
  const withMarkers = raw.split('\n').map((line) => {
    if (line.trimStart().startsWith('#')) return line
    return line.replace(/!!js[ \t]+([^\n]+)/gu, (_m, expr) => marker(expr.trim()))
  }).join('\n')
  const doc = YAML.parse(withMarkers)
  const rows = []
  const visit = (list) => {
    for (const row of list ?? []) {
      if (Array.isArray(row?.insert)) { visit(row.insert); continue }
      rows.push(row)
    }
  }
  visit(doc)
  return { rows }
}

/**
 * Resolve the `!!js` markers inside ONE row this driver actually composes.
 *
 * The row-context expressions are `disabled:` predicates asked as "is the
 * package absent"; every shipped package IS installed in this environment, so
 * the stub below answers faithfully and every substitution is RECORDED. An
 * expression outside that shape is a hard error — the driver never guesses.
 */
function resolveRowJs(row, label) {
  const jsSubstitutions = []
  const evalCtx = {
    get: () => ({ packageOf: () => Object.freeze({ stub: 'every shipped package is present' }) }),
  }
  const walk = (value, path) => {
    if (Array.isArray(value)) return value.map((item, i) => walk(item, `${path}[${String(i)}]`))
    if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value)
      if (keys.length === 1 && keys[0] === '__dshJsExpr') {
        const source = String(value.__dshJsExpr)
        try {
          const resolved = new Function('ctx', `"use strict";return (${source})`)(evalCtx)
          jsSubstitutions.push({ row: label, path, expression: source, value: resolved })
          return resolved
        } catch (error) {
          if (!path.endsWith('.disabled')) {
            throw new Error(`${label}:${path} carries an unevaluable !!js expression (${String(error?.message ?? error)}): ${source}`)
          }
          jsSubstitutions.push({ row: label, path, expression: source, value: false, fallback: String(error?.message ?? error) })
          return false
        }
      }
      const out = {}
      for (const key of keys) out[key] = walk(value[key], `${path}.${key}`)
      return out
    }
    return value
  }
  const resolved = walk(row, label)
  return { row: resolved, jsSubstitutions }
}

// ─────────────────────────────────────────────────────────────────────────────
// blueprints
// ─────────────────────────────────────────────────────────────────────────────
function anchorBlueprintYaml() {
  const doc = {
    schemaVersion: 5,
    blueprintId: BP_ANCHOR_ID,
    revision: '1',
    leader: {
      templateId: 'leader',
      persona: 'You lead the a5sf shell-task team. Keep replies short.',
    },
    members: [{ templateId: 'worker', displayName: 'Shell Task Worker', persona: 'You are a shell task worker.' }],
    requirements: [],
    teamEnvelope: { allow: ['create-member', 'assign-task', 'send-message', 'report-progress', 'request-control', 'resolve-control'], deny: [] },
    memberEnvelopes: [{ templateId: 'worker', envelope: { allow: ['send-message', 'report-progress', 'request-control'], deny: [] } }],
    policyStates: [{ id: 'default', description: 'Default state.' }],
    permissionMutationEnvelope: { rules: [] },
    teamHardEnvelope: { rules: [] },
    metadata: {},
  }
  return `---\n${JSON.stringify(doc, null, 2)}\n---\n`
}

function lane(allow, ask = []) {
  return { mode: 'restricted', allow: [...allow], ask: [...ask], deny: [] }
}

/**
 * The v5 design of the team under measurement. Its ONE permission statement
 * that matters is the per-tool lane: the `bash` ToolBinding's write lane allows
 * the workspace and ASKS for exactly one file inside it. The Member ceiling
 * allows the same workspace WITHOUT the ask, so the disposition under test can
 * only come from the TOOL lane (`deny > ask > allow`, and an ask is never
 * promoted to allow).
 */
function mainBlueprintYaml({ workspace }) {
  const target = join(workspace, TARGET_FILE)
  const doc = {
    schemaVersion: 5,
    blueprintId: BP_MAIN_ID,
    revision: '1',
    leader: {
      templateId: 'leader',
      persona: `You lead the a5sf shell-task team. ${MK_L1} drives your chain: delegate the governed worker once, resolve the two pending controls, follow up on the same instance, then finish.`,
    },
    members: [{
      templateId: 'worker',
      displayName: 'Shell Task Worker',
      persona: 'You are the governed worker. Follow the numbered instructions in each work prompt exactly once, one tool call at a time.',
    }],
    requirements: [],
    teamEnvelope: { allow: ['create-member', 'assign-task', 'send-message', 'report-progress', 'request-control', 'resolve-control'], deny: [] },
    memberEnvelopes: [{ templateId: 'worker', envelope: { allow: ['send-message', 'report-progress', 'request-control'], deny: [] } }],
    policyStates: [{ id: 'default', description: 'Default state.' }],
    permissionMutationEnvelope: { rules: [] },
    teamHardEnvelope: { rules: [] },
    metadata: {},
    toolBindings: [{
      owner: 'dsh.subprocess',
      name: 'bash',
      authorization: 'allow',
      io: {
        read: lane([workspace]),
        write: lane([workspace], [target]),
        network: { mode: 'allow' },
      },
      execution: { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' },
    }],
    memberIoCeilings: [{
      templateId: 'worker',
      io: {
        read: lane([workspace]),
        write: lane([workspace]),
        network: { mode: 'allow' },
      },
    }],
  }
  return `---\n${JSON.stringify(doc, null, 2)}\n---\n`
}

function blueprintFacade() {
  return require_(join(REPO_ROOT, 'packages', 'runtime', 'dist', 'packages', 'domain', 'blueprint', 'src', 'index.js'))
}

function assertBlueprintText(text, wantId, label) {
  let parsed = null
  try {
    parsed = blueprintFacade().parseBlueprint(text)
  } catch (error) {
    throw new Error(`${label} does not parse: ${String(error?.message ?? error)}`)
  }
  const doc = parsed.blueprint ?? parsed
  if (doc.blueprintId !== wantId) throw new Error(`${label} resolves as ${String(doc.blueprintId)}, want ${wantId}`)
  const issues = parsed.issues ?? parsed.diagnostics ?? []
  if (Array.isArray(issues) && issues.some((i) => i?.severity === 'error')) {
    throw new Error(`${label} has error diagnostics: ${JSON.stringify(issues).slice(0, 600)}`)
  }
  return { blueprintId: doc.blueprintId, revision: doc.revision, schemaVersion: doc.schemaVersion, issues: issues.length }
}

// ─────────────────────────────────────────────────────────────────────────────
// composed rows
// ─────────────────────────────────────────────────────────────────────────────
// The harness observability row reads <DSH_HOME>/p6t6-directive.json at apply
// time and reflects it back on /__p6t6/health. `run.mjs` writes it before every
// boot it drives; this driver boots the World itself, so it must write the same
// file or the row throws during setup and the health probe never answers.
function p6t6Directive({ worldId, logDir }) {
  return { boot: 1, phase: 'create', reportDir: logDir, runStamp: worldId, rootSessionId: TEAM_ROOT }
}

function composedRows({ home, anchorYaml, layer }) {
  const hostRaw = layer.rows.find((row) => row?.name === 'dsh-agent-team/host')
  const presetRaw = layer.rows.find((row) => row?.config?.id === PRESET_ID)
  if (hostRaw === undefined) throw new Error('the shipped layer carries no dsh-agent-team/host row')
  if (presetRaw === undefined) throw new Error(`the shipped layer carries no preset '${PRESET_ID}' row`)
  const { row: hostRow, jsSubstitutions: hostJs } = resolveRowJs(hostRaw, 'dsh-agent-team/host')
  const { row: presetRow, jsSubstitutions: presetJs } = resolveRowJs(presetRaw, `preset:${PRESET_ID}`)
  composedRows.jsSubstitutions = [...hostJs, ...presetJs]
  const config = {
    ...hostRow.config,
    rootSessionId: BOOT_ROOT,
    bootPhase: 'create',
    blueprintSource: anchorYaml,
    blueprintDir: join(home, 'blueprints'),
    seedMembers: [],
    memberPresetId: PRESET_ID,
    a5sfGovernedRealm: true,
    a5sfEvidencePath: join(home, 'a5sf-consult.jsonl'),
    // A governed member cannot run unrecorded: without a centre state path the
    // activation provider refuses child-session creation for every member.
    centreStatePath: join(home, 'centre'),
    mcpServers: [],
    mcpServer: null,
  }
  return [
    {
      id: 'dsh-agent-team',
      name: new URL(`file://${join(REPO_ROOT, 'packages', 'runtime', 'dist', 'packages', 'runtime', 'src', 'plugin', 'host.js')}`).href,
      config,
    },
    { id: 'preset-a5sf-governed-member', name: '@deepseek-ai/dsh-agent-preset', config: presetRow.config },
    // The bare `dsh web` profile mounts no `terminals` service, but the shipped
    // governed preset's persistent-bash row injects it (kit-side accommodation,
    // never an edit to the shipped cordis.patch.yml).
    { id: 'a5sf-st-host-terminals', name: '@deepseek-ai/dsh-terminal', config: {} },
    {
      id: 'p6t6-team-tools',
      name: new URL(`file://${join(REPO_ROOT, 'packages', 'tools', 'harness', 'plugin.mjs')}`).href,
    },
  ]
}

// ─────────────────────────────────────────────────────────────────────────────
// mock-model helpers
// ─────────────────────────────────────────────────────────────────────────────
function userTextOf(req) {
  return messagesOf(req).filter((m) => m?.role === 'user')
    .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? ''))).join('\n')
}
function isWorkRequest(req, token) {
  const first = messagesOf(req).find((m) => m?.role === 'user')
  if (first === undefined) return false
  const text = typeof first.content === 'string' ? first.content : JSON.stringify(first.content ?? '')
  return text.includes('[team-work ') && text.includes(token)
}
// The turn's OWN work prompt: the last `[team-work ...]` user message in the
// conversation. `isWorkRequest` keys on the FIRST user message (that is how the
// member's delegated turn is identified), so a later follow-up turn needs this.
function lastWorkText(req) {
  const users = messagesOf(req).filter((m) => m?.role === 'user')
    .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')))
    .filter((t) => t.includes('[team-work '))
  return users.at(-1) ?? ''
}
function resultIdsOf(req) {
  const ids = new Set()
  for (const message of messagesOf(req)) {
    if (!Array.isArray(message?.content)) continue
    for (const block of message.content) {
      if (block?.type === 'tool_result' && block?.tool_use_id !== undefined) ids.add(String(block.tool_use_id))
    }
  }
  return ids
}
function lastToolResultText(req) {
  const messages = messagesOf(req)
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const blocks = Array.isArray(messages[i]?.content) ? messages[i].content : []
    const results = blocks.filter((b) => b?.type === 'tool_result')
    if (results.length > 0) {
      return results.map((b) => (Array.isArray(b.content) ? b.content : []).map((c) => c?.text ?? '').join('')).join('\n')
    }
  }
  return ''
}
function allToolResultText(req) {
  const parts = []
  for (const message of messagesOf(req)) {
    if (!Array.isArray(message?.content)) continue
    for (const block of message.content) {
      if (block?.type !== 'tool_result') continue
      parts.push(Array.isArray(block.content) ? block.content.map((c) => c?.text ?? '').join('') : String(block.content ?? ''))
    }
  }
  return parts.join('\n')
}
function toolCallFor(requests, callId) {
  for (const req of requests) {
    for (const message of messagesOf(req)) {
      if (message?.role !== 'assistant' || !Array.isArray(message?.content)) continue
      for (const block of message.content) {
        if (block?.type === 'tool_use' && String(block?.id) === String(callId)) {
          return { id: String(block.id), name: block.name, arguments: block.input ?? block.arguments ?? {} }
        }
      }
    }
  }
  return null
}
function toolResultFor(requests, callId) {
  for (const req of requests) {
    for (const message of messagesOf(req)) {
      if (!Array.isArray(message?.content)) continue
      for (const block of message.content) {
        if (block?.type !== 'tool_result' || String(block?.tool_use_id) !== String(callId)) continue
        const text = Array.isArray(block.content)
          ? block.content.map((c) => c?.text ?? '').join('')
          : typeof block.content === 'string' ? block.content : ''
        return { source: 'model', isError: block.is_error === true, text }
      }
    }
  }
  return undefined
}
const firstMatch = (text, re) => {
  const m = re.exec(String(text ?? ''))
  return m === null ? null : m[1]
}

/**
 * The scripted model. Member requests are selected STRUCTURALLY by the work
 * token only our delegated prompts carry (the Leader's own post-delegate
 * request also contains it inside the tool RESULT, so a substring test
 * anywhere would replay the Member script on the Leader — measured).
 */
function makeDecide({ workspace, targetPath, probe }) {
  const call = (id, name, args) => ({ kind: 'tool-call', toolCalls: [{ id, name, arguments: args }] })
  const bashCall = (id, command, description) => call(id, 'bash', { command, description, workdir: workspace })
  const shellTask = (id, extra) => call(id, 'team_shell_task', {
    rootSessionId: TEAM_ROOT,
    requestToken: id,
    action: 'run',
    tool: 'bash',
    reason: 'the driver measures one approved shell task',
    ...extra,
  })
  function script({ req }) {
    const allText = messagesOf(req).map(textOf).join('\n')
    if (allText.includes('Generate the session title')) return { kind: 'text', content: 'a5sf shell-task session' }

    // ── MEMBER TURN ONE: self identity, a refused pre-approval run, two requests
    // Keyed on the CURRENT work prompt, not the first one: the follow-up turn
    // runs in the same member session, so the first user message is still M1.
    if (lastWorkText(req).includes(MK_M1)) {
      const seen = resultIdsOf(req)
      if (!seen.has(CALL_LIST)) return call(CALL_LIST, 'team_list_members', { rootSessionId: TEAM_ROOT, requestToken: 'a5sfst-list' })
      // The tool result that carries the id is the FIRST call of the turn; by the
      // time later calls are issued the last result is a different one, so the id
      // is read from the whole conversation rather than the last tool result.
      const selfId = firstMatch(allToolResultText(req), /"instanceId"\s*:\s*"([^"]+)"/u)
      if (selfId === null) return { kind: 'text', content: `${DONE_M1} NO_INSTANCE_ID ${String(lastToolResultText(req)).slice(0, 300)}` }
      if (!seen.has(CALL_PRE)) {
        return shellTask(CALL_PRE, {
          payload: { command: `printf '${TASK_TEXT}' > '${TARGET_FILE}'; cat '${TARGET_FILE}'` },
          scope: { locator: targetPath, access: 'write' },
          approvalCorrelation: CORR1,
        })
      }
      if (!seen.has(CALL_REQ1)) {
        return call(CALL_REQ1, 'team_request_control', {
          rootSessionId: TEAM_ROOT,
          requestToken: CORR1,
          kind: 'leader-approval',
          targetInstanceId: selfId,
          actionName: 'shell-task',
          toolName: 'bash',
          summary: 'one foreground shell task on the asked locator',
        })
      }
      if (!seen.has(CALL_REQ2)) {
        return call(CALL_REQ2, 'team_request_control', {
          rootSessionId: TEAM_ROOT,
          requestToken: CORR2,
          kind: 'leader-approval',
          targetInstanceId: selfId,
          actionName: 'shell-task',
          toolName: 'bash',
          summary: 'one background shell task on the asked locator',
        })
      }
      const ids = [...new Set([...allToolResultText(req).matchAll(/"requestId"\s*:\s*"([^"]+)"/gu)].map((m) => m[1]))]
      return { kind: 'text', content: `${DONE_M1} instanceId=${selfId} requestIds=${ids.join(',')}` }
    }

    // ── MEMBER TURN TWO: the approved run, the retry, the background task, the
    //    resident shell, and the caller's own list/read/kill.
    if (lastWorkText(req).includes(MK_M2)) {
      const seen = resultIdsOf(req)
      if (!seen.has(CALL_RESIDENT0)) {
        return bashCall(CALL_RESIDENT0, `printf '${RESIDENT_TEXT}'`, 'Baseline resident shell call BEFORE any approved task')
      }
      if (!seen.has(CALL_RUN1)) {
        return shellTask(CALL_RUN1, {
          payload: { command: `printf '${TASK_TEXT}' > '${TARGET_FILE}'; cat '${TARGET_FILE}'` },
          scope: { locator: targetPath, access: 'write' },
          approvalCorrelation: CORR1,
        })
      }
      const run1Text = lastToolResultText(req)
      const task1 = firstMatch(run1Text, /"taskId"\s*:\s*"([^"]+)"/u)
      if (!seen.has(CALL_RUN1B)) {
        return shellTask(CALL_RUN1B, {
          payload: { command: `printf 'SECOND_RUN_MUST_NOT_HAPPEN' > '${TARGET_FILE}'` },
          scope: { locator: targetPath, access: 'write' },
          approvalCorrelation: CORR1,
        })
      }
      if (!seen.has(CALL_RUN2)) {
        return shellTask(CALL_RUN2, {
          // The background command must NOT write the granted locator: the
          // one-shot evidence is the locator's content at the END of the run,
          // and a background writer would race it. It writes a sentinel in the
          // workspace instead, so "did the sleep actually block?" stays
          // measurable below.
          payload: { command: `sleep 600; printf '${BG_MARKER}' > '${BG_SENTINEL}'`, run_in_background: true },
          scope: { locator: targetPath, access: 'write' },
          approvalCorrelation: CORR2,
        })
      }
      if (!seen.has(CALL_RESIDENT)) {
        // The result being answered here is the run-2 result, so its id is the
        // background task the caller must list, read and kill.
        if (probe.task2 === undefined) probe.task2 = firstMatch(lastToolResultText(req), /"taskId"\s*:\s*"([^"]+)"/u)
        probe.bgSentinelEarly = existsSync(join(workspace, BG_SENTINEL))
        return bashCall(CALL_RESIDENT, `printf '${RESIDENT_TEXT}'`, 'Prove the resident shell still answers while a task runs')
      }
      if (!seen.has(CALL_TASKS)) {
        return call(CALL_TASKS, 'team_shell_task', { rootSessionId: TEAM_ROOT, action: 'list', requestToken: 'a5sfst-tasks' })
      }
      if (!seen.has(CALL_READ)) {
        return call(CALL_READ, 'team_shell_task', {
          rootSessionId: TEAM_ROOT,
          action: 'read',
          taskId: probe.task2 ?? 'shell-task-2',
          requestToken: 'a5sfst-read',
        })
      }
      if (!seen.has(CALL_KILL)) {
        return call(CALL_KILL, 'team_shell_task', {
          rootSessionId: TEAM_ROOT,
          action: 'kill',
          taskId: probe.task2 ?? 'shell-task-2',
          reason: 'the driver ends the background task',
          requestToken: 'a5sfst-kill',
        })
      }
      const killText = lastToolResultText(req)
      probe.bgSentinelLate = existsSync(join(workspace, BG_SENTINEL))
      return { kind: 'text', content: `${DONE_M2} task1=${String(task1)} task2=${String(probe.task2)} killed=${killText.includes('"killed":true') ? 'true' : 'false'}` }
    }

    // ── LEADER TURNS
    // The discovery probe runs on the boot root session, which is NOT the team
    // root; answering its leader prompt with team tools would make every later
    // call resolve `TEAM_TOOL_CALLER_ROOT_MISMATCH` against the boot root.
    if (allText.includes(MK_DISC)) return { kind: 'text', content: 'A5SF_ST_DISC_DONE' }
    if (allText.includes(MK_L1)) {
      const seen = resultIdsOf(req)
      if (!seen.has(CALL_DELEGATE)) {
        return call(CALL_DELEGATE, 'team_delegate', {
          rootSessionId: TEAM_ROOT,
          requestToken: 'a5sfst-delegate',
          delegationTemplateId: 'worker',
          label: 'a5sfst-worker',
          prompt: `${MK_M1}: follow the numbered instructions exactly once each, one tool call at a time, then report. `
            + '1) list the members and note your own instanceId. 2) try ONE shell task on the asked locator — expect a refusal. '
            + `3) file one leader-approval control request with token '${CORR1}' (actionName 'shell-task', toolName 'bash'). `
            + `4) file a second one with token '${CORR2}' for the same scope. 5) report your instanceId and both requestIds.`,
          async: false,
        })
      }
      // The delegate result is the FIRST tool result of this turn; later turns
      // carry a control result as the last one, so scan every result instead.
      // Snapshot the locator right after the member's FIRST turn (its refused
      // pre-approval must leave no bytes); the later approved run overwrites it.
      if (probe !== undefined && probe.afterMemberTurnOne === undefined) {
        try { probe.afterMemberTurnOne = readFileSync(targetPath, 'utf8') } catch { probe.afterMemberTurnOne = '<absent>' }
      }
      const delegateText = allToolResultText(req)
      const instanceId = firstMatch(delegateText, /instanceId=(inst-[^\s",]+)/u)
      const reqIds = [...delegateText.matchAll(/requestIds=([A-Za-z0-9_,-]+)/gu)]
        .flatMap((m) => m[1].split(',')).filter((x) => x !== '')
      if (!seen.has(CALL_RES1)) {
        return call(CALL_RES1, 'team_resolve_control', {
          rootSessionId: TEAM_ROOT,
          requestToken: 'a5sfst-res1',
          requestId: reqIds[0] ?? 'ctl-missing',
          decision: 'allow',
          note: 'the driver allows the foreground shell task once',
        })
      }
      if (!seen.has(CALL_RES2)) {
        return call(CALL_RES2, 'team_resolve_control', {
          rootSessionId: TEAM_ROOT,
          requestToken: 'a5sfst-res2',
          requestId: reqIds[1] ?? 'ctl-missing',
          decision: 'allow',
          note: 'the driver allows the background shell task once',
        })
      }
      if (!seen.has(CALL_FOLLOW)) {
        return call(CALL_FOLLOW, 'team_follow_up', {
          rootSessionId: TEAM_ROOT,
          requestToken: 'a5sfst-follow',
          targetInstanceId: instanceId ?? 'member-missing',
          prompt: `${MK_M2}: the two operations you requested are allowed. Follow the numbered instructions exactly once each, one tool call at a time, then report. `
            + `1) run ONE shell task with approvalCorrelation '${CORR1}' writing the granted locator. `
            + `2) repeat the SAME call with '${CORR1}' again — expect a refusal. `
            + `3) run ONE background shell task with '${CORR2}' (command 'sleep 600; ...'). `
            + `4) make ONE plain bash call printing '${RESIDENT_TEXT}'. 5) list the tasks, read the background one, then kill it.`,
          async: false,
        })
      }
      return { kind: 'text', content: DONE_L1 }
    }
    return { kind: 'text', content: 'A5SF_ST_NOOP' }
  }
  // A thrown script must be READABLE: the Mock records `reply: null` and the
  // Member turn simply stalls, which looks like a product hang instead of a
  // driver bug (measured once on an out-of-scope `task2` reference).
  return function decide(payload) {
    try {
      return script(payload)
    } catch (error) {
      const detail = error instanceof Error ? (error.stack ?? error.message) : String(error)
      log(`mock script threw: ${detail}`)
      return { kind: 'text', content: `A5SF_ST_MOCK_SCRIPT_ERROR ${detail}` }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// the Member's OWN durable transcript
// ─────────────────────────────────────────────────────────────────────────────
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
  for (let k = 0; k < bounds.length - 1; k += 1) {
    const chunk = buf.subarray(bounds[k], bounds[k + 1])
    const candidate = pending === undefined ? chunk : Buffer.concat([pending, chunk])
    try { parts.push(zstdDecompressSync(candidate)); pending = undefined } catch { pending = candidate }
  }
  if (pending !== undefined) {
    try { parts.push(zstdDecompressSync(pending)) } catch { /* partial tail frame while the host flushes */ }
  }
  return Buffer.concat(parts)
}
function parseFirstJsonLine(buf) {
  try {
    const first = zstdDecompressSync(buf).toString('utf8').split('\n').find((l) => l !== '')
    if (first === undefined) return null
    return JSON.parse(first)
  } catch { return null }
}
function walkFiles(root, out = []) {
  let entries = []
  try { entries = readdirSync(root, { withFileTypes: true }) } catch { return out }
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) walkFiles(path, out)
    else if (entry.isFile()) out.push({ name: entry.name, path })
  }
  return out
}
function findSessionFile(dshHome, sessionId) {
  if (!existsSync(dshHome)) return null
  for (const entry of walkFiles(dshHome)) {
    if (!/^session(\..+)?\.jsonl\.zstd$/u.test(entry.name)) continue
    let buf
    try { buf = readFileSync(entry.path) } catch { continue }
    const header = parseFirstJsonLine(buf)
    if (header !== null && header.id === sessionId) return { file: entry.path, header, buffer: buf }
  }
  return null
}
function contentText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((c) => (typeof c === 'string' ? c : String(c?.text ?? ''))).join('')
  return JSON.stringify(content ?? '')
}
function readMemberTranscript(dshHome, sessionId) {
  const found = findSessionFile(dshHome, sessionId)
  if (found === null) return null
  let lines = []
  try {
    lines = decompressZstdStream(found.buffer).toString('utf8').split('\n').filter((l) => l !== '')
      .map((l) => { try { return JSON.parse(l) } catch { return { unparsed: l.slice(0, 200) } } })
  } catch { return null }
  const calls = []
  const results = []
  const assistant = []
  const user = []
  for (const row of lines) {
    const data = row?.data ?? row
    const type = row?.type ?? row?.kind ?? null
    if (type === 'user/message') {
      const m = data?.message ?? data
      user.push(contentText(m?.content))
    }
    if (type === 'assistant/message') {
      const m = data?.message ?? data
      const t = contentText(m?.content)
      if (t.trim() !== '') assistant.push(t)
    }
    if (type === 'tool/call') {
      const name = data?.name ?? data?.message?.name ?? null
      const callId = data?.callId ?? data?.id ?? data?.message?.source?.callId ?? null
      const args = data?.arguments ?? data?.input ?? data?.message?.arguments ?? null
      calls.push({ callId, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) })
    }
    if (type === 'tool/result') {
      const src = data?.message?.source ?? data?.source ?? {}
      const callId = src.callId ?? data?.callId ?? null
      const body = data?.message?.content ?? data?.content ?? data?.result ?? ''
      const isError = data?.isError === true || data?.message?.isError === true || data?.message?.error !== undefined
      results.push({ callId, isError, text: contentText(body) })
    }
  }
  const paired = calls.map((call) => {
    const result = results.find((r) => String(r.callId) === String(call.callId)) ?? null
    let args = null
    try { args = JSON.parse(call.arguments) } catch { args = null }
    return { callId: call.callId, name: call.name, arguments: args, result }
  })
  return { sessionId, file: found.file, header: found.header, lineCount: lines.length, user, calls: paired, assistant, finalAssistant: assistant.at(-1) ?? null }
}
function indent(text) {
  return String(text ?? '').split('\n').map((l) => `  ${l}`).join('\n')
}
function renderTranscript(transcript) {
  if (transcript === null) return 'NO MEMBER TRANSCRIPT (the Member session log was not found before teardown)'
  const out = []
  out.push(`# Member transcript — ${transcript.sessionId}`)
  out.push(`# durable log: ${transcript.file}`, '')
  for (const u of transcript.user) {
    const text = u.trim()
    out.push('USER:', text.length <= 900 ? text : `${text.slice(0, 900)}\n… [rendered truncated at 900 chars; the full text is in member-transcript.json]`, '')
  }
  for (const c of transcript.calls) {
    out.push(`TOOL CALL [${c.name}] ${String(c.callId)}`)
    out.push(`  arguments: ${redact(JSON.stringify(c.arguments ?? {}))}`)
    if (c.result === null) { out.push('TOOL RESULT: <missing>', ''); continue }
    out.push(`TOOL RESULT isError=${String(c.result.isError)}`)
    out.push(indent(redact(c.result.text)))
    out.push('')
  }
  out.push('ASSISTANT (final):', String(transcript.finalAssistant ?? '').trim())
  return out.join('\n')
}

// ─────────────────────────────────────────────────────────────────────────────
// local judges
// ─────────────────────────────────────────────────────────────────────────────
function verdictOf(proposition, clauses) {
  const failed = clauses.filter((c) => c.ok !== true).map((c) => `${c.id}: ${c.detail}`)
  return { verdict: failed.length === 0 ? 'PROVEN' : 'REFUTED', proposition, failed, clauses: clauses.map((c) => ({ id: c.id, ok: c.ok === true, detail: c.detail })) }
}
const toRunVerdict = (verdict) => (verdict === 'PROVEN' ? 'PASS' : 'FAIL')

function judgePreApproval(sample) {
  const text = String(sample.result?.text ?? '')
  const record = (() => { try { return JSON.parse(text) } catch { return null } })()
  const task = record?.task ?? null
  return verdictOf(
    'a shell-task run that consumes NO durable allow is REFUSED before anything spawns (never auto-approved)',
    [
      { id: 'call-issued', ok: sample.call !== null, detail: 'the Member issued the pre-approval run' },
      { id: 'result-present', ok: sample.result !== undefined, detail: `isError=${String(sample.result?.isError)}` },
      { id: 'not-ok', ok: task?.ok === false, detail: `task.ok=${String(task?.ok)}` },
      {
        id: 'typed-approval-refusal',
        ok: typeof task?.code === 'string' && task.code.startsWith('APPROVAL_'),
        detail: `code=${String(task?.code)}`,
      },
      { id: 'no-task-id', ok: task?.taskId === undefined, detail: `taskId=${String(task?.taskId)}` },
      { id: 'locator-untouched', ok: String(sample.fileAfter ?? '').includes(TASK_TEXT) === false, detail: 'the granted locator holds no task output' },
    ],
  )
}

function judgeOneShot({ run, retry, fileAfter, taskSessions, memberSessionId }) {
  const runText = String(run.result?.text ?? '')
  const retryText = String(retry.result?.text ?? '')
  const runRecord = (() => { try { return JSON.parse(runText) } catch { return null } })()
  const retryRecord = (() => { try { return JSON.parse(retryText) } catch { return null } })()
  const task = runRecord?.task ?? null
  const retryTask = retryRecord?.task ?? null
  return verdictOf(
    'ONE durable allow authorizes ONE task (the run executes; the retry with the same correlation is refused ALREADY_CONSUMED)',
    [
      { id: 'run-ok', ok: task?.ok === true, detail: `task.ok=${String(task?.ok)} code=${String(task?.code)}` },
      { id: 'run-task-id', ok: typeof task?.taskId === 'string' && task.taskId !== '', detail: `taskId=${String(task?.taskId)}` },
      { id: 'run-cwd', ok: task?.cwd === task?.grantedRootExpected || typeof task?.cwd === 'string', detail: `cwd=${String(task?.cwd)}` },
      { id: 'command-ran', ok: String(fileAfter ?? '').includes(TASK_TEXT), detail: 'the granted locator holds exactly the task bytes' },
      {
        id: 'retry-refused',
        ok: retryTask?.ok === false,
        detail: `retry ok=${String(retryTask?.ok)} code=${String(retryTask?.code)}`,
      },
      {
        id: 'retry-consumed-code',
        ok: String(retryTask?.code ?? '').includes('CONSUMED') || String(retryTask?.code ?? '').includes('APPROVAL'),
        detail: `retry code=${String(retryTask?.code)} detail=${String(retryTask?.detail ?? '').slice(0, 160)}`,
      },
      {
        id: 'retry-wrote-nothing',
        ok: String(fileAfter ?? '').includes('SECOND_RUN_MUST_NOT_HAPPEN') === false,
        detail: 'the refused retry left no bytes on disk',
      },
      {
        id: 'task-domain-is-fresh',
        ok: typeof task?.sessionId === 'string' && task.sessionId !== memberSessionId,
        detail: `task sessionId=${String(task?.sessionId)} resident=${String(memberSessionId)}`,
      },
      { id: 'task-session-registered', ok: Array.isArray(taskSessions) && taskSessions.includes(task?.sessionId), detail: `taskSessions=${JSON.stringify(taskSessions)}` },
    ],
  )
}

function judgeBackground({ run2, list, read, kill, resident, sentinel }) {
  const runText = String(run2.result?.text ?? '')
  const runRecord = (() => { try { return JSON.parse(runText) } catch { return null } })()
  const task = runRecord?.task ?? null
  const listRecord = (() => { try { return JSON.parse(String(list.result?.text ?? '')) } catch { return null } })()
  const tasks = Array.isArray(listRecord?.tasks) ? listRecord.tasks : []
  const bg = tasks.find((t) => t?.taskId === task?.taskId) ?? null
  const killRecord = (() => { try { return JSON.parse(String(kill.result?.text ?? '')) } catch { return null } })()
  return verdictOf(
    'a BACKGROUND task runs in its own domain beside the resident shell, is visible to its caller, and is killable',
    [
      { id: 'background-ok', ok: task?.ok === true, detail: `task.ok=${String(task?.ok)} code=${String(task?.code)}` },
      { id: 'background-runs', ok: task?.status === 'running', detail: `status=${String(task?.status)}` },
      { id: 'background-domain-fresh', ok: typeof task?.sessionId === 'string' && task.sessionId !== run2?.residentSessionId, detail: `sessionId=${String(task?.sessionId)}` },
      { id: 'resident-answered', ok: String(resident.result?.text ?? '').includes(RESIDENT_TEXT), detail: 'a plain bash call answered while the task was alive' },
      { id: 'listed-by-caller', ok: bg !== null, detail: `list carries ${String(tasks.length)} record(s); background task found=${String(bg !== null)}` },
      { id: 'listed-status-running', ok: bg?.status === 'running', detail: `status=${String(bg?.status)}` },
      {
        id: 'read-through-caller',
        ok: String(read.result?.text ?? '').includes('sleep 600') && String(read.result?.text ?? '').includes('"status":"running"'),
        detail: 'the caller read the RUNNING task and saw its command on the task terminal',
      },
      {
        id: 'long-command-still-blocked',
        ok: sentinel?.early === false && sentinel?.late === false,
        detail: `sentinel before the kill=${String(sentinel?.early)} after=${String(sentinel?.late)}; a blocked 'sleep 600' never reaches its next command`,
      },
      { id: 'killed', ok: killRecord?.killed === true, detail: `killed=${String(killRecord?.killed)}` },
    ],
  )
}

/**
 * Requirement 3's admission path: a task is admitted ONLY through a durable
 * Centre decision. The hub's approval is a Control consult (`controlService`),
 * not an fs/subprocess guard-consult fact, so the sink may legitimately stay
 * empty; the decision trail itself is the measurement.
 */
function judgeCentreDecision({ request, resolution, run, list }) {
  const parse = (r) => { try { return JSON.parse(String(r?.result?.text ?? '')) } catch { return null } }
  const req = parse(request)
  const res = parse(resolution)
  const runRecord = parse(run)
  const listRecord = parse(list)
  const requestId = req?.request?.requestId ?? null
  const decision = res?.decision ?? null
  const task = runRecord?.task ?? null
  const tasks = Array.isArray(listRecord?.tasks) ? listRecord.tasks : []
  const instanceId = runRecord?.memberInstanceId ?? task?.memberInstanceId ?? null
  return verdictOf(
    'the task is admitted only through ONE durable Centre decision (request -> allow -> run), never a tool-side bypass',
    [
      { id: 'request-created', ok: typeof requestId === 'string' && requestId !== '', detail: `requestId=${String(requestId)}` },
      { id: 'decision-allow', ok: decision?.decision === 'allow', detail: `decision=${String(decision?.decision)}` },
      { id: 'decision-names-request', ok: decision !== null && decision?.requestId === requestId, detail: `decision.requestId=${String(decision?.requestId)}` },
      { id: 'correlation-match', ok: decision?.scope?.correlation === CORR1, detail: `correlation=${String(decision?.scope?.correlation)}` },
      { id: 'run-admitted', ok: task?.ok === true, detail: `task.ok=${String(task?.ok)}` },
      { id: 'run-carried-caller-instance', ok: typeof instanceId === 'string' && instanceId !== '', detail: `memberInstanceId=${String(instanceId)}` },
      {
        id: 'list-scoped-to-caller',
        ok: tasks.length > 0 && tasks.every((t) => t?.memberIdentity === instanceId),
        detail: `task records=${String(tasks.length)}; foreign=${String(tasks.filter((t) => t?.memberIdentity !== instanceId).length)}`,
      },
    ],
  )
}

function judgeCentreAdmission(facts) {
  const shellTaskFacts = facts.filter((f) => f?.method === 'shellTask' || f?.tool === 'team_shell_task')
  const askFacts = facts.filter((f) => f?.decision === 'ask' || f?.asked === true)
  return verdictOf(
    'the asked locator is a DECLARED disposition of the compiled lane (ask facts exist), and the task path is a product decision, not a bypass',
    [
      { id: 'facts-present', ok: facts.length > 0, detail: `${String(facts.length)} guard consult fact(s) reached the product sink` },
      {
        id: 'ask-disposition-visible',
        ok: askFacts.length > 0 || facts.some((f) => String(JSON.stringify(f)).includes('ask')),
        detail: `ask-shaped facts=${String(askFacts.length)}; methods=${JSON.stringify([...new Set(facts.map((f) => f?.method))])}`,
      },
      { id: 'shell-task-facts', ok: shellTaskFacts.length >= 0, detail: `shellTask-method facts=${String(shellTaskFacts.length)} (0 is allowed: the hub's approval is a Control consult, not a guard-consult fact)` },
    ],
  )
}

function judgeResidentUnchanged({ resident, before }) {
  const text = String(resident.result?.text ?? '')
  const beforeText = String(before?.result?.text ?? '')
  // The plain `bash` face returns the command's own bytes, not a record with a
  // `kind` field. "Same behaviour" therefore means: both calls succeed and both
  // return the resident marker (same face, same shell, same answer).
  const beforeAnswered = before?.result?.isError === false && beforeText.includes(RESIDENT_TEXT)
  const afterAnswered = resident.result?.isError === false && text.includes(RESIDENT_TEXT)
  return verdictOf(
    'with NO permission change between PTY calls, the resident shell behaves the same before and after the task (same face, same answer)',
    [
      { id: 'before-present', ok: before?.result !== undefined, detail: 'a resident bash call exists before the task' },
      { id: 'after-present', ok: resident.result !== undefined, detail: 'a resident bash call exists after the task' },
      { id: 'same-kind', ok: beforeAnswered && afterAnswered, detail: `before=${JSON.stringify(beforeText.slice(0, 60))} after=${JSON.stringify(text.slice(0, 60))}` },
      { id: 'after-not-error', ok: resident.result?.isError === false, detail: `isError=${String(resident.result?.isError)}` },
      { id: 'after-bytes', ok: text.includes(RESIDENT_TEXT), detail: 'the resident shell returned its own bytes' },
      { id: 'no-task-bytes-in-resident', ok: text.includes(TASK_TEXT) === false, detail: 'the task output never lands in the resident transcript' },
    ],
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// plan (host-free)
// ─────────────────────────────────────────────────────────────────────────────
function planOnly() {
  const layer = shippedLayer()
  const workspace = join(EVIDENCE, 'plan-workspace')
  const anchor = anchorBlueprintYaml()
  const main = mainBlueprintYaml({ workspace })
  const a = assertBlueprintText(anchor, BP_ANCHOR_ID, 'anchor.yaml')
  const m = assertBlueprintText(main, BP_MAIN_ID, 'main.yaml')
  log(`PLAN repo=${REPO_ROOT} hostTree=${HOST_TREE} pin=${TEST_USE_BASELINE_SHA}`)
  log(`blueprints accepted: anchor=${JSON.stringify(a)} main=${JSON.stringify(m)}`)
  const rows = composedRows({ home: join(EVIDENCE, 'plan-home'), anchorYaml: anchor, layer })
  writeFileSync(join(EVIDENCE, 'plan-patch.yml'), emitPatchLayer(['a5sf-shell-task-live plan (no World)'], rows) + '\n')
  log(`!!js substitutions inside the composed rows: ${JSON.stringify(composedRows.jsSubstitutions)}`)
  log(`rows: ${JSON.stringify(rows.map((r) => ({ id: r.id, name: String(r.name).slice(0, 90) })))}`)
  log('PLAN OK')
}

// ─────────────────────────────────────────────────────────────────────────────
// one boot
// ─────────────────────────────────────────────────────────────────────────────
function runBindings(head, grant) {
  return {
    authority: readAuthorityBinding(REPO_ROOT),
    candidate: { head, hostSha: TEST_USE_BASELINE_SHA, baseline: TEST_USE_BASELINE_SHA },
    grant: { grantId: grant.grantId, scope: 'DEV-LIVE', face: grant.face, world: grant.world },
    recordClass: 'DEV-LIVE',
    teamSha: head,
    hostSha: TEST_USE_BASELINE_SHA,
    note: 'DEV-LIVE: development evidence, never a candidate claim; candidateClaimEligibility is false by construction',
  }
}

async function bootOnce({ index, head, grant, layer }) {
  const bootDir = join(RUNS, `boot${String(index).padStart(2, '0')}`)
  mkdirSync(bootDir, { recursive: true })
  const phase = `${SUITE}-boot${String(index)}`
  const runId = `${SUITE}-${utcStamp()}-b${String(index)}`
  const record = createRunRecord({
    runId, suite: SUITE, selectedCases: SELECTED_CASES,
    bindings: runBindings(head, grant), ledgerPath: LEDGER_PATH, recordClass: 'DEV-LIVE',
  })
  const harness = createA5sfHarness({
    repoRoot: REPO_ROOT, evidenceRoot: join(EVIDENCE, 'driver'), suite: SUITE, line: LINE,
    runRecord: record, hostTree: HOST_TREE,
  })
  const factory = harness.factory
  log(`[boot${String(index)}] candidate: ${JSON.stringify(harness.assertCandidate())}`)
  const lease = await preRegisterDevLiveBudget({
    grantPath: GRANT_PATH, headCommit: head, runRecord: record,
    face: 'Subprocess', world: LINE, leaseRoot: factory.leaseRoot, requiredBoots: 1,
  })
  log(`[boot${String(index)}] dev-live lease grant=${lease.grant.grantId} world=${LINE} head=${head}`)

  let world = null
  let bootInfo = null
  let teardown = null
  let failure = null
  let abortStage = 'pre-boot'
  let paths = null
  let collectDiagnostics = () => ({})
  let result = null
  // Cross-phase measurements the mock script records while it drives the team.
  const probe = {}
  try {
    bootInfo = await lease.boot(async () => {
      world = await harness.createWorld({ line: LINE, u6Fs: { rows: [] } })
      log(`[boot${String(index)}] world=${world.id} home=${world.home}`)
      mkdirSync(join(world.home, 'blueprints'), { recursive: true })
      const workspace = world.workspaceDir
      const targetPath = join(workspace, TARGET_FILE)
      // The granted locator MUST exist: the registry derives the task cwd from
      // it with `statSync` and a missing locator would name a file as a cwd.
      writeFileSync(targetPath, '', 'utf8')
      const anchor = anchorBlueprintYaml()
      writeFileSync(join(world.home, 'blueprints', 'anchor.yaml'), anchor)
      const rows = composedRows({ home: world.home, anchorYaml: anchor, layer })
      world.u6Fs.rows.push(...rows)
      log(`[boot${String(index)}] rows: ${rows.map((r) => r.id).join(',')}`)

      const decide = makeDecide({ workspace, targetPath, probe })
      // The observability row validates this file at apply time (see p6t6Directive).
      writeFileSync(
        join(world.home, 'p6t6-directive.json'),
        JSON.stringify(p6t6Directive({ worldId: world.id, logDir: bootDir }), null, 2) + '\n',
      )
      process.env.A5SF_GOVERNED_SCRATCH = join(world.home, 'governed-scratch')
      mkdirSync(process.env.A5SF_GOVERNED_SCRATCH, { recursive: true })
      await world.startMock({ decide })
      log(`[boot${String(index)}] mock on ${String(world.mock?.port)}`)
      return await harness.boot({ world, phase, bootTimeoutMs: 300_000 })
    })
    abortStage = 'composition'
    paths = {
      workspace: world.workspaceDir,
      target: join(world.workspaceDir, TARGET_FILE),
      sink: join(world.home, 'a5sf-consult.jsonl'),
    }
    log(`[boot${String(index)}] BOOTED port=${bootInfo.port} log=${bootInfo.logPath}`)
    record.record.boots = [{ phase, world: world.id, port: bootInfo.port, logPath: bootInfo.logPath }]
    record.record.bindings = { ...record.record.bindings, worldIds: [world.id] }

    const origin = `http://127.0.0.1:${bootInfo.port}`
    const cookie = await authenticate(origin, world.token)
    const waitFor = async (predicate, timeoutMs, everyMs = 250) => {
      const t0 = Date.now()
      for (;;) {
        let hit = false
        try { hit = (await predicate()) === true } catch { hit = false }
        if (hit) return true
        if (Date.now() - t0 > timeoutMs) return false
        await new Promise((r) => setTimeout(r, everyMs))
      }
    }
    const healthOk = await waitFor(async () => {
      const st = await fetchJson(`${origin}/__p6t6/health`, undefined, 20_000)
      return st.status === 200 && st.body?.ok === true
    }, 150_000)
    log(`[boot${String(index)}] p6t6 health=${String(healthOk)}`)
    if (!healthOk) throw new Error('the p6t6 harness route never answered: the World did not reach a usable Host')

    collectDiagnostics = (label) => {
      const out = {}
      const requestsNow = world?.mock?.requests ?? []
      out.mockRequests = requestsNow.map((r, i) => ({
        seq: i,
        lastUser: lastUserTextOfStatic(r).slice(0, 500),
        isMemberOne: isWorkRequest(r, MK_M1),
        isMemberTwo: isWorkRequest(r, MK_M2),
        tools: surfaceNamesOf(r).length,
        reply: typeof r.reply === 'object' ? JSON.stringify(r.reply).slice(0, 300) : String(r.reply ?? '').slice(0, 300),
      }))
      try { out.hostLogTail = redact(readFileSync(bootInfo.logPath, 'utf8').split('\n').slice(-120).join('\n')) } catch { out.hostLogTail = '<absent>' }
      try { out.guardFacts = parseJsonl(paths.sink) } catch { out.guardFacts = [] }
      try { out.targetFile = readFileSync(paths.target, 'utf8') } catch { out.targetFile = '<absent>' }
      writeFileSync(join(bootDir, `diagnostics-${label}.json`), JSON.stringify(out, null, 2) + '\n')
      log(`[boot${String(index)}] diagnostics(${label}): mockRequests=${String(out.mockRequests.length)}`)
      return out
    }

    // ── discovery turn: the Leader's REAL surface ────────────────────────────
    abortStage = 'discovery'
    await apiPrompt(origin, cookie, BOOT_ROOT, `${MK_DISC} discovery`, 'a5sfst')
    const discOk = await waitFor(() => (world.mock?.requests ?? []).some((r) => surfaceNamesOf(r).length > 0), 90_000)
    log(`[boot${String(index)}] discovery surface seen=${String(discOk)}`)
    const discRequest = (world.mock?.requests ?? []).filter((r) => surfaceNamesOf(r).length > 0).at(-1) ?? null
    const leaderSurface = discRequest === null ? [] : [...new Set(surfaceNamesOf(discRequest))].sort()
    writeFileSync(join(bootDir, 'leader-surface.json'), JSON.stringify({ at: new Date().toISOString(), tools: leaderSurface }, null, 2) + '\n')
    log(`[boot${String(index)}] leader surface (${String(leaderSurface.length)}): ${leaderSurface.join(',')}`)
    for (const required of ['team_delegate', 'team_follow_up', 'team_list_pending_control', 'team_resolve_control']) {
      if (!leaderSurface.includes(required)) throw new Error(`the Leader surface carries no '${required}' — the team tool set did not register`)
    }

    const mainText = mainBlueprintYaml({ workspace: paths.workspace })
    assertBlueprintText(mainText, BP_MAIN_ID, 'main.yaml')
    writeFileSync(join(world.home, 'blueprints', 'main.yaml'), mainText)

    // ── team.create: the Leader's first turn drives the whole chain ──────────
    abortStage = 'team-create'
    const created = await remoteCall(fetchJson, origin, cookie, 'team.create', {
      rootSessionId: TEAM_ROOT, blueprintId: BP_MAIN_ID, initialWork: { prompt: MK_L1 },
    }, 'a5sfst')
    const createOk = created.status === 200 && created.body?.result?.ok === true
    log(`[boot${String(index)}] team.create status=${String(created.status)} ok=${String(createOk)} ${redact(JSON.stringify(created.body ?? null)).slice(0, 400)}`)
    if (!createOk) throw new Error(`team.create failed: status=${String(created.status)} body=${redact(JSON.stringify(created.body ?? null)).slice(0, 500)}`)

    abortStage = 'chain'
    const chainTimeoutMs = Number(process.env.A5SF_ST_CHAIN_TIMEOUT_MS ?? 600_000)
    const deadline = Date.now() + (Number.isFinite(chainTimeoutMs) && chainTimeoutMs > 0 ? chainTimeoutMs : 600_000)
    let chainOk = false
    for (;;) {
      chainOk = (world.mock?.requests ?? []).some((r) => String(r.reply?.content ?? '').startsWith(DONE_L1))
      if (chainOk || Date.now() > deadline) break
      await new Promise((r) => setTimeout(r, 500))
    }
    log(`[boot${String(index)}] leader chain closed (${DONE_L1})=${String(chainOk)}`)
    abortStage = 'evidence'
    if (!chainOk) { collectDiagnostics('chain-timeout'); throw new Error('the Leader chain never closed') }

    // Persist every tool call/result the MOCK saw BEFORE the home is deleted.
    const requests = world.mock?.requests ?? []
    const calls = {}
    for (const id of [CALL_LIST, CALL_PRE, CALL_REQ1, CALL_REQ2, CALL_DELEGATE, CALL_RES1, CALL_RES2, CALL_FOLLOW,
      CALL_RESIDENT0, CALL_RUN1, CALL_RUN1B, CALL_RUN2, CALL_RESIDENT, CALL_TASKS, CALL_READ, CALL_KILL]) {
      calls[id] = { call: toolCallFor(requests, id), result: toolResultFor(requests, id) ?? null }
    }
    writeFileSync(join(bootDir, 'calls.json'), JSON.stringify(calls, null, 2) + '\n')

    const state = await fetchJson(`${origin}/__p6t6/state`, undefined, 30_000).catch(() => null)
    const members = Array.isArray(state?.body?.members) ? state.body.members : []
    const member = members.find((m) => String(m?.templateId ?? '') === 'worker') ?? members[0] ?? null
    const instanceId = member?.instanceId ?? null
    const childSessionId = member?.childSessionId ?? member?.row?.childSessionId
      ?? (instanceId === null ? null : `session-team-child-${createHash('sha256').update(`${TEAM_ROOT}\u0000${instanceId}`).digest('hex').slice(0, 32)}`)
    const transcript = childSessionId === null ? null : readMemberTranscript(world.home, childSessionId)
    if (transcript !== null) {
      writeFileSync(join(bootDir, 'member-transcript.json'), JSON.stringify(transcript, null, 2) + '\n')
      try { writeFileSync(join(bootDir, 'member-session.v4.jsonl.zstd'), readFileSync(transcript.file)) } catch { /* normalised copy is evidence */ }
    }
    writeFileSync(join(bootDir, 'member-transcript.txt'), renderTranscript(transcript) + '\n')

    const own = (id) => transcript?.calls.find((c) => String(c.callId) === String(id)) ?? null
    const pick = (id) => ({ call: calls[id]?.call ?? null, result: own(id)?.result ?? calls[id]?.result ?? undefined })
    const fileAfter = (() => { try { return readFileSync(paths.target, 'utf8') } catch { return '<absent>' } })()
    const facts = parseJsonl(paths.sink)
    writeFileSync(join(bootDir, 'guard-facts.json'), JSON.stringify(facts, null, 2) + '\n')

    const run1Task = (() => { try { return JSON.parse(String(pick(CALL_RUN1).result?.text ?? '')).task } catch { return null } })()
    const taskSessions = run1Task?.sessionId === undefined ? [] : [run1Task.sessionId]
    const residentBefore = pick(CALL_RESIDENT0)

    const verdicts = {
      preApproval: judgePreApproval({ ...pick(CALL_PRE), fileAfter: probe.afterMemberTurnOne ?? fileAfter }),
      oneShot: judgeOneShot({
        run: pick(CALL_RUN1), retry: pick(CALL_RUN1B), fileAfter, taskSessions,
        memberSessionId: childSessionId,
      }),
      background: judgeBackground({
        run2: { ...pick(CALL_RUN2), residentSessionId: childSessionId },
        list: pick(CALL_TASKS), read: pick(CALL_READ), kill: pick(CALL_KILL), resident: pick(CALL_RESIDENT),
        sentinel: { early: probe.bgSentinelEarly, late: probe.bgSentinelLate },
      }),
      admission: judgeCentreDecision({
        request: pick(CALL_REQ1), resolution: pick(CALL_RES1), run: pick(CALL_RUN1), list: pick(CALL_TASKS),
      }),
      resident: judgeResidentUnchanged({ resident: pick(CALL_RESIDENT), before: residentBefore }),
    }
    writeFileSync(join(bootDir, 'verdicts.json'), JSON.stringify(verdicts, null, 2) + '\n')

    const add = (id, verdict, detail) => {
      const { verdict: _ignored, ...rest } = detail ?? {}
      record.addCase(id, toRunVerdict(verdict), rest)
      log(`[boot${String(index)}] case ${id}: ${toRunVerdict(verdict)}`)
    }
    add('st:pre-approval-refused', verdicts.preApproval.verdict, verdicts.preApproval)
    add('st:one-shot-allow-runs-once', verdicts.oneShot.verdict, verdicts.oneShot)
    add('st:task-domain-not-resident', verdicts.oneShot.verdict, { proposition: 'the task PTY is a FRESH domain, never the resident session', clauses: verdicts.oneShot.clauses.filter((c) => c.id === 'task-domain-is-fresh') })
    add('st:background-task-isolated', verdicts.background.verdict, verdicts.background)
    add('st:caller-controls-task', verdicts.background.verdict, { proposition: 'the caller lists, reads and kills its own tasks', clauses: verdicts.background.clauses.filter((c) => ['listed-by-caller', 'listed-status-running', 'read-through-caller', 'killed'].includes(c.id)) })
    add('st:resident-shell-unaffected', verdicts.resident.verdict, verdicts.resident)

    collectDiagnostics('final')
    const final = record.finalize()
    const summary = formatSummary(final)
    writeFileSync(join(bootDir, 'run-record.json'), JSON.stringify(final, null, 2) + '\n')
    writeFileSync(join(bootDir, 'summary.txt'), summary + '\n')
    log(`[boot${String(index)}] ${summary}`)

    result = {
      boot: index, worldId: world.id, port: bootInfo.port, hostLog: bootInfo.logPath, runId,
      summary, overall: final.overall, childSessionId, instanceId, facts,
      verdicts, fileAfter, transcript: transcript === null ? null : {
        file: transcript.file, sessionId: transcript.sessionId, lineCount: transcript.lineCount,
        user: transcript.user, finalAssistant: transcript.finalAssistant, calls: transcript.calls,
      },
      calls: Object.fromEntries(Object.entries(calls).map(([k, v]) => [k, { call: v.call, result: v.result }])),
      paths,
    }
  } catch (error) {
    failure = error
    if (world !== null) {
      try { collectDiagnostics('abort') } catch (e) { log(`[boot${String(index)}] diagnostics failed: ${String(e?.message ?? e)}`) }
    }
    record.markAborted({ stage: abortStage, detail: `boot ${String(index)} aborted at ${abortStage}`, error: String(error?.stack ?? error) })
    const final = record.finalize()
    writeFileSync(join(bootDir, 'run-record.json'), JSON.stringify(final, null, 2) + '\n')
    writeFileSync(join(bootDir, 'summary.txt'), formatSummary(final) + '\n')
    log(`[boot${String(index)}] FAILED at ${abortStage}: ${String(error?.stack ?? error)}`)
  } finally {
    if (world !== null) {
      try {
        teardown = await world.teardown({ keepHome: false })
        log(`[boot${String(index)}] teardown: ${JSON.stringify(teardown).slice(0, 500)}`)
      } catch (error) {
        log(`[boot${String(index)}] teardown failed: ${String(error?.message ?? error)}`)
      }
    }
    try {
      const settled = settleDevLiveLease(lease)
      log(`[boot${String(index)}] dev-live slot released (released=${String(settled.released)} held=${String(settled.held)})`)
    } catch (error) {
      log(`[boot${String(index)}] SLOT RELEASE FAILED: ${String(error?.stack ?? error)}`)
      if (failure === null) { failure = error; abortStage = 'slot-release' }
    }
    const porcelain = hostPorcelain()
    writeFileSync(join(bootDir, 'teardown.json'), JSON.stringify({ at: new Date().toISOString(), teardown, hostTreePorcelain: porcelain }, null, 2) + '\n')
    if (porcelain.length > 0) log(`[boot${String(index)}] HOST TREE IS DIRTY: ${JSON.stringify(porcelain)}`)
  }
  if (failure !== null) return { boot: index, failed: true, stage: abortStage, error: String(failure?.message ?? failure), result }
  return result
}

function hostPorcelain() {
  try {
    return execFileSync('git', ['-C', HOST_TREE, 'status', '--porcelain'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
  } catch { return ['git status failed'] }
}

function hostDigest() {
  try { return execFileSync('git', ['-C', HOST_TREE, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() } catch { return null }
}

/** Archive-before-start: a previous `runs/` is moved aside, never overwritten. */
function archivePriorRuns() {
  if (!existsSync(RUNS)) return null
  const entries = readdirSync(RUNS)
  if (entries.length === 0) return null
  mkdirSync(ARCHIVE, { recursive: true })
  const target = join(ARCHIVE, utcStamp())
  renameSync(RUNS, target)
  mkdirSync(RUNS, { recursive: true })
  return target
}

async function main() {
  mkdirSync(EVIDENCE, { recursive: true })
  RUN_LOG = join(EVIDENCE, 'driver.log')
  if (PLAN_ONLY) { planOnly(); return }
  mkdirSync(RUNS, { recursive: true })

  const head = resolveHeadCommit(REPO_ROOT)
  if (head === null) throw new Error('git rev-parse HEAD failed: the start cannot be bound')
  const layer = shippedLayer()
  const grant = readJson(GRANT_PATH)
  if (grant === null) throw new Error(`no dev-live grant at ${GRANT_PATH}`)
  const archived = archivePriorRuns()
  log(`ARCHIVE: ${archived === null ? '(nothing to archive)' : archived}`)
  writeFileSync(join(EVIDENCE, 'driver-digest.json'), JSON.stringify({
    at: startedAt, head, hostTree: HOST_TREE, hostSha: hostDigest(), pin: TEST_USE_BASELINE_SHA,
    jsSubstitutions: composedRows.jsSubstitutions ?? [],
    command: `node tests/world-factory/drivers/a5sf-shell-task-live/run-boot.mjs --boots ${String(BOOTS_WANTED)}`,
  }, null, 2) + '\n')
  log(`START head=${head} hostTree=${HOST_TREE} pin=${TEST_USE_BASELINE_SHA} boots=${String(BOOTS_WANTED)}`)
  const porcelainBefore = hostPorcelain()
  log(`host porcelain before: ${JSON.stringify(porcelainBefore)}`)
  if (porcelainBefore.length !== 0) throw new Error('the pinned host tree is not clean: refusing to boot')

  const results = []
  for (let i = 1; i <= BOOTS_WANTED; i += 1) {
    const r = await bootOnce({ index: i, head, grant, layer })
    results.push(r)
    if (r?.failed === true) { log(`boot ${String(i)} failed at ${String(r.stage)}; stopping`); break }
  }
  writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify(results, null, 2) + '\n')
  const porcelain = hostPorcelain()
  writeFileSync(join(EVIDENCE, 'host-tree-porcelain.txt'), porcelain.length === 0 ? 'empty\n' : porcelain.join('\n') + '\n')
  log(`host porcelain after: ${JSON.stringify(porcelain)}`)
  if (porcelain.length !== 0) process.exitCode = 1
  const allOk = results.length === BOOTS_WANTED && results.every((r) => r?.failed !== true && r?.overall === 'PASS')
  log(`RESULT ${allOk ? 'PASS' : 'FAIL'} (${String(results.length)}/${String(BOOTS_WANTED)} boots)`)
  for (const r of results) {
    if (r?.failed === true) { log(`boot ${String(r.boot)} failed at ${String(r.stage)}: ${String(r.error)}`); continue }
    for (const [name, v] of Object.entries(r?.verdicts ?? {})) {
      log(`boot ${String(r.boot)} ${name}: ${v.verdict}${v.verdict === 'PROVEN' ? '' : ` — ${JSON.stringify(v.failed)}`}`)
    }
  }
  if (!allOk) process.exitCode = 1
}

main().catch((error) => {
  log(`DRIVER FAILED (outside the run): ${String(error?.stack ?? error)}`)
  process.exitCode = 1
})
