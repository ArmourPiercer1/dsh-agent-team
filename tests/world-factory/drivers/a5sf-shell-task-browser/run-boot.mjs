#!/usr/bin/env node
/**
 * tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs — the
 * REAL-BROWSER end-to-end for the single-call shell-task chain (2026-12-11,
 * PR #903).
 *
 * WHY THIS FILE EXISTS. The headless live driver (`a5sf-shell-task-live`) drives
 * the chain through the product's own HTTP remotes with a scripted model. That
 * proves the control chain, but not the thing an operator actually does: author
 * a blueprint, launch a team from the WEB UI, and watch a member's one-shot
 * permission request arrive, get resolved, and run. This driver does exactly
 * that with `bsk` driving a real Chromium against a dedicated dev Host.
 *
 * WHAT IS REAL AND WHAT IS FIXTURE (disclosed):
 *   - REAL: the Host (`node apps/cli/lib/bin.js web` from the pinned pristine
 *     tree), the shipped team row, the governed realm, the compiler, the PTY
 *     face, the Control service, the web UI, Chromium, and the MODEL — this
 *     driver uses the operator's own provider credential (`.env`
 *     `DEEPSEEK_API_KEY`), never a scripted mock.
 *   - FIXTURE: the blueprint document itself is written as a SAVED SOURCE file
 *     before boot (the product's documented authoring loop: a saved source is a
 *     file in `blueprintDir`, and the creation panel's "刷新" picks it up — the
 *     UI has no YAML editor, which is a FINDING, not a fixture). The driver then
 *     does everything else through the UI.
 *   - The browser is a remote Chrome (bsk daemon + extension on the operator's
 *     Windows host), so the driver never launches Chromium itself.
 *
 * MODES:
 *
 *   node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs --plan
 *   node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs --serve
 *   node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs
 *   node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs --gui-steps 5
 *   node tests/world-factory/drivers/a5sf-shell-task-browser/run-boot.mjs --verify 5
 *
 * `--plan` is host-free. `--serve` boots one World and holds it (writing
 * `serve.json` with the launch URL) until a `STOP` file appears or SIGTERM —
 * that is how a human/agent explores the UI without re-doing the lease and the
 * blueprint preflight each time.
 *
 * `--gui-steps N` prints the EXACT text an operator pastes into the GUI for
 * lifecycle check N, with this World's real paths filled in — the browser half is
 * deliberately human/agent-driven (a click script would be a second, drifting
 * implementation of the UI), so what has to be reproducible is the instruction and
 * the assertions, not the clicks.
 *
 * `--verify N` re-reads the DURABLE ledger of that World and asserts the chain the
 * GUI run must leave behind: ONE request with the member's own `actionName` /
 * `toolName`, ONE matching `allow`, and exactly ONE consumption of it. It is the
 * machine-checkable half of the browser evidence; the terminal half (`running` →
 * `kill` → `killed`, no `exitStatus`) is read from the member transcript archived
 * beside this driver and from `bsk`'s own observation.
 *
 * @module tests/world-factory/drivers/a5sf-shell-task-browser/run-boot
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { emitPatchLayer } from '../../lib/world-factory.mjs'
import { createRunRecord, readAuthorityBinding } from '../../lib/run-record.mjs'
import { TEST_USE_BASELINE_SHA } from '../../../paths.mjs'
import { createA5sfHarness } from '../../lib/a5sf-harness.mjs'
import { settleDevLiveLease } from '../../lib/dev-live-slots.mjs'
import { preRegisterDevLiveBudget, resolveHeadCommit } from '../../suites/150-a5sf-read.mjs'
import { hostTreePath, resolveRowJs, shippedLayer } from '../../lib/a5sf-shipped-layer.mjs'
import { redactLaunchToken } from '../../../characterization/lib/instance.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..', '..', '..', '..')
const EVIDENCE = join(REPO_ROOT, 'dev', 'agent-workflow', 'evidence', 'a5sf-shell-task-browser')
const RUNS = join(EVIDENCE, 'runs')
const LEDGER_PATH = join(EVIDENCE, 'run-ledger.jsonl')
const GRANT_PATH = join(REPO_ROOT, 'dev', 'agent-workflow', 'evidence', 'dev-live-grant.json')
const ENV_FILE = resolve(REPO_ROOT, '..', '..', '.env')

const SUITE = 'a5sf-shell-task-browser'
// The dev-live grant is scoped to ONE World line; a new driver reuses the line
// rather than widening the authorisation.
const LINE = 'u5a5sfsub1'
const BOOT_ROOT = 'session-a5sf-br-boot'
const TEAM_ROOT = 'session-a5sf-br-team'
const PRESET_ID = 'a5sf-governed-member'

const BP_ANCHOR_ID = 'team.a5sf.br.anchor'
const BP_MAIN_ID = 'team.a5sf.br.main'
const TARGET_FILE = 'browser-ask-target.txt'
// A shell-class WRITE grant's unit is an existing DIRECTORY, not a file: the OS
// profile is compiled from writable ROOTS, so a file locator would grant
// nothing or its whole parent. The ask lives on the directory (2026-12-11,
// review round 2); single-file precision belongs to the fs tool lane.
const GRANT_DIR = 'browser-ask-grant'
const PORT_FILE = join(EVIDENCE, 'serve.json')
const STOP_FILE = join(EVIDENCE, 'STOP')

const argv = process.argv.slice(2)
const PLAN_ONLY = argv.includes('--plan')
const SERVE = argv.includes('--serve')
/** `--gui-steps N` / `--verify N`: which lifecycle check the operator is running. */
const flagValue = (name) => {
  const at = argv.indexOf(name)
  return at >= 0 && argv[at + 1] !== undefined ? argv[at + 1] : undefined
}
const GUI_STEPS = flagValue('--gui-steps')
const VERIFY = flagValue('--verify')
/**
 * The action name an operator actually asked for, when it is not the default
 * `long-foreground-<n>`. It is the MEMBER's choice, so `--verify` must compare
 * against what was asked, not against a name the driver would have picked.
 */
const ACTION_NAME = flagValue('--action-name')
const actionNameOf = (n) => ACTION_NAME ?? `long-foreground-${n}`

const HOST_TREE = hostTreePath(REPO_ROOT)
const require_ = createRequire(join(REPO_ROOT, 'package.json'))

const log = (line) => process.stdout.write(`[${new Date().toISOString()}] ${line}\n`)
const utcStamp = () => new Date().toISOString().replace(/[:.]/gu, '-')

// ─────────────────────────────────────────────────────────────────────────────
// the blueprint (a saved source; the UI has no YAML editor)
// ─────────────────────────────────────────────────────────────────────────────
function lane(allow, ask = []) {
  return { mode: 'restricted', allow: [...allow], ask: [...ask], deny: [] }
}

function anchorBlueprintYaml() {
  const doc = {
    schemaVersion: 5,
    blueprintId: BP_ANCHOR_ID,
    revision: '1',
    leader: { templateId: 'leader', persona: 'You lead the browser end-to-end team. Keep replies short.' },
    members: [{ templateId: 'worker', displayName: 'Browser Task Worker', persona: 'You are the governed browser worker.' }],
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

/**
 * The v5 design the browser creates: the `bash` ToolBinding's write lane allows
 * the workspace and ASKS for exactly one existing file, while the worker's
 * Member ceiling allows the whole workspace without the ask. The disposition
 * under test can therefore only come from the TOOL lane.
 */
function mainBlueprintYaml({ workspace }) {
  const target = join(workspace, GRANT_DIR)
  const doc = {
    schemaVersion: 5,
    blueprintId: BP_MAIN_ID,
    revision: '1',
    leader: {
      templateId: 'leader',
      persona: 'You lead the browser end-to-end team. Delegate the worker once, resolve its pending control, then report what the task returned.',
    },
    members: [{
      templateId: 'worker',
      displayName: 'Browser Task Worker',
      persona: 'You are the governed worker. Follow the numbered instructions in the work prompt exactly once, one tool call at a time.',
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
      io: { read: lane([workspace]), write: lane([workspace]), network: { mode: 'allow' } },
    }],
  }
  return `---\n${JSON.stringify(doc, null, 2)}\n---\n`
}

function blueprintFacade() {
  return require_(join(REPO_ROOT, 'packages', 'runtime', 'dist', 'packages', 'domain', 'blueprint', 'src', 'index.js'))
}

function assertBlueprintText(text, wantId, label) {
  const parsed = blueprintFacade().parseBlueprint(text)
  const doc = parsed.blueprint ?? parsed
  if (doc.blueprintId !== wantId) throw new Error(`${label} resolves as ${String(doc.blueprintId)}, want ${wantId}`)
  const issues = parsed.issues ?? parsed.diagnostics ?? []
  if (Array.isArray(issues) && issues.some((i) => i?.severity === 'error')) {
    throw new Error(`${label} has error diagnostics: ${JSON.stringify(issues).slice(0, 600)}`)
  }
  return { blueprintId: doc.blueprintId, revision: doc.revision, schemaVersion: doc.schemaVersion, issues: issues.length }
}

// ─────────────────────────────────────────────────────────────────────────────
// the composed rows
// ─────────────────────────────────────────────────────────────────────────────
function composedRows({ home, anchorYaml, layer }) {
  const hostRaw = layer.rows.find((row) => row?.name === 'dsh-agent-team/host')
  const presetRaw = layer.rows.find((row) => row?.config?.id === PRESET_ID)
  const clientRaw = layer.rows.find((row) => row?.name === 'dsh-agent-team')
  if (hostRaw === undefined) throw new Error('the shipped layer carries no dsh-agent-team/host row')
  if (presetRaw === undefined) throw new Error(`the shipped layer carries no preset '${PRESET_ID}' row`)
  if (clientRaw === undefined) throw new Error('the shipped layer carries no client row (dsh-agent-team)')
  const { row: hostRow } = resolveRowJs(hostRaw, 'dsh-agent-team/host')
  const { row: presetRow } = resolveRowJs(presetRaw, `preset:${PRESET_ID}`)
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
    // governed preset's persistent-bash row injects it.
    { id: 'a5sf-br-host-terminals', name: '@deepseek-ai/dsh-terminal', config: {} },
    // The WEB UI: without this row the Host serves the plain session UI and no
    // team view at all — the browser would have nothing to drive.
    { id: 'dsh-agent-team-client', name: 'dsh-agent-team', config: clientRaw.config ?? {} },
  ]
}

// ─────────────────────────────────────────────────────────────────────────────
// the operator's real credential (never logged)
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Read `DEEPSEEK_API_KEY` from the repo's `.env`. The VALUE is returned to the
 * caller and never written to the log or the evidence; a missing key is a hard
 * error (a browser run without a real model is not this driver).
 */
function realApiKey() {
  let raw = null
  try { raw = readFileSync(ENV_FILE, 'utf8') } catch { raw = null }
  if (raw === null) {
    throw new Error(`the real-provider credential is missing: ${ENV_FILE} does not exist (a browser end-to-end runs a REAL model)`)
  }
  for (const line of raw.split('\n')) {
    const m = /^\s*DEEPSEEK_API_KEY\s*=\s*(.*)$/u.exec(line)
    if (m === null) continue
    const value = m[1].trim().replace(/^["']|["']$/gu, '')
    if (value === '') break
    return value
  }
  throw new Error(`the real-provider credential is missing: DEEPSEEK_API_KEY is empty in ${ENV_FILE}`)
}

// ─────────────────────────────────────────────────────────────────────────────
// plan (host-free)
// ─────────────────────────────────────────────────────────────────────────────
function planOnly() {
  const layer = shippedLayer(REPO_ROOT)
  const workspace = join(EVIDENCE, 'plan-workspace')
  const anchor = anchorBlueprintYaml()
  const main = mainBlueprintYaml({ workspace })
  const a = assertBlueprintText(anchor, BP_ANCHOR_ID, 'anchor.yaml')
  const m = assertBlueprintText(main, BP_MAIN_ID, 'main.yaml')
  log(`PLAN repo=${REPO_ROOT} hostTree=${HOST_TREE} pin=${TEST_USE_BASELINE_SHA}`)
  log(`blueprints accepted: anchor=${JSON.stringify(a)} main=${JSON.stringify(m)}`)
  const rows = composedRows({ home: join(EVIDENCE, 'plan-home'), anchorYaml: anchor, layer })
  mkdirSync(EVIDENCE, { recursive: true })
  writeFileSync(join(EVIDENCE, 'plan-patch.yml'), emitPatchLayer(['a5sf-shell-task-browser plan (no World)'], rows) + '\n')
  log(`rows: ${JSON.stringify(rows.map((r) => ({ id: r.id, name: String(r.name).slice(0, 80) })))}`)
  log('PLAN OK')
}

// ─────────────────────────────────────────────────────────────────────────────
// the two halves of a lifecycle check: the instruction, and its durable verdict
// ─────────────────────────────────────────────────────────────────────────────
/** Read the held World's `serve.json`; a missing one is an operator error, not a soft skip. */
function heldWorld() {
  if (!existsSync(PORT_FILE)) throw new Error(`no held World: ${PORT_FILE} is missing (run --serve first)`)
  const held = JSON.parse(readFileSync(PORT_FILE, 'utf8'))
  for (const key of ['home', 'workspace', 'target', 'port']) {
    if (typeof held[key] !== 'string' && typeof held[key] !== 'number') throw new Error(`serve.json lacks ${key}`)
  }
  return held
}

/**
 * Print the instruction for lifecycle check `n`.
 *
 * WHY THE TEXT LIVES HERE: the browser half is driven by a person or an agent
 * through the UI, so the reproducible artifact is the INSTRUCTION — one place that
 * knows the correlation, the action name, the sentinel and the assertions. Writing
 * it per run in a scratch file is how the `--plan`/`--serve` contract decays.
 */
function guiSteps(n) {
  const held = heldWorld()
  const correlation = `br-corr-${n}`
  const sentinel = `fg-sentinel-${n}.txt`
  // INSIDE the granted root: the task profile has ONE writable root — the
  // granted locator — so a sentinel anywhere else could not appear even if the
  // command did run, and the PASS line would be green for the wrong reason.
  // The payload declares NO `workdir` (its default IS the granted root); a
  // workdir outside that root is refused `SHELL_TASK_LOCATOR_UNBOUND`.
  const sentinelPath = join(held.target, sentinel)
  const actionName = actionNameOf(n)
  const ask = [
    `[team-root-work] Run a shell-task lifecycle check. Create the team from blueprint ${BP_MAIN_ID} with preset ${PRESET_ID}, using this initial task, and do the steps IN ORDER, one tool call at a time.`,
    ``,
    `1) team_delegate with async=false, delegationTemplateId 'worker', label 'k-${n}', and EXACTLY this prompt: "Call team_request_control once with kind 'leader-approval', requestToken '${correlation}', actionName '${actionName}', toolName 'team_shell_task', tool 'bash', payload command 'sleep 120; printf FG_DONE > ${sentinelPath}', scope locator '${held.target}' access 'write', summary 'one long silent command'; then report your instanceId and the requestId."`,
    `2) team_list_pending_controls, then team_resolve_control decision 'allow' note 'approved once'.`,
    `3) team_follow_up (async=false) on that instance with EXACTLY: "Do these in order, one tool call at a time, and report each raw result verbatim: (a) call team_shell_task with tool 'bash', payload command 'sleep 120; printf FG_DONE > ${sentinelPath}', scope locator '${held.target}' access 'write', reason 'one long silent command', approvalCorrelation '${correlation}', requestToken 'br-k${n}-1'; report the taskId. (b) wait about 5 seconds, then call team_shell_task action 'list' and report the task status. (c) call team_shell_task action 'read' on that taskId with requestToken 'br-k${n}-read' and report the status field. (d) call team_shell_task action 'list' AGAIN and report the status (it must still be running). (e) call team_shell_task action 'kill' on that taskId with reason 'the check ends it', requestToken 'br-k${n}-kill' and report the raw result. (f) call team_shell_task action 'list' once more and report the status AND whether exitStatus is present."`,
    `4) Report each raw result in order, then say whether ${sentinelPath} exists.`,
    ``,
    `PASS = (b) and (d) report status "running"; (f) reports "killed" with NO exitStatus; ${sentinel} never appears; the member's own plain bash still answers afterwards.`,
  ].join('\n')
  log(`GUI STEPS n=${n} correlation=${correlation} sentinel=${sentinel}`)
  process.stdout.write(`${ask}\n`)
}

/** The domain rows are stored as JSON STRINGS; a partial parse would silently hide facts. */
function domainLedger(home) {
  const path = join(home, 'storages', 'team_domain.json')
  if (!existsSync(path)) throw new Error(`no team domain at ${path} (was the team created?)`)
  const domain = JSON.parse(readFileSync(path, 'utf8'))
  const table = domain?.tables?.ledger ?? {}
  const rows = Object.keys(table)
    .sort((a, b) => Number(a) - Number(b))
    .map((key) => {
      const raw = table[key]
      return typeof raw === 'string' ? JSON.parse(raw) : raw
    })
  return rows.map((row) => ({ type: row.factType, at: row.createdAt, payload: row.payload ?? {} }))
}

/**
 * Assert the durable half of lifecycle check `n`.
 *
 * The task records themselves are in-memory in the hub (a `list` after a Host
 * restart is empty by design), so the DURABLE evidence of "the run really consumed
 * the allow" is the ledger chain: one request with the member's own identity, one
 * matching allow, one consumption. Asserting that is what makes "the approval was
 * spent exactly once" reproducible instead of a screenshot.
 */
function verify(n) {
  const held = heldWorld()
  const correlation = `br-corr-${n}`
  const actionName = actionNameOf(n)
  const rows = domainLedger(held.home)
  const problems = []
  const requests = rows.filter((r) => r.type === 'control-request-recorded' && r.payload.correlation === correlation)
  if (requests.length !== 1) problems.push(`expected 1 request for ${correlation}, got ${requests.length}`)
  const request = requests[0]
  if (request !== undefined) {
    if (request.payload.actionName !== actionName) problems.push(`request actionName=${JSON.stringify(request.payload.actionName)} != ${actionName}`)
    if (request.payload.toolName !== 'team_shell_task') problems.push(`request toolName=${JSON.stringify(request.payload.toolName)} != team_shell_task`)
    // The allow must be BOUND: a row without `operationFingerprint` is an
    // unbound allow that no shell task may spend (APPROVAL_SCOPE_UNBOUND).
    const fingerprint = request.payload.operationFingerprint
    if (typeof fingerprint !== 'string' || !fingerprint.startsWith('sha256:')) {
      problems.push(`request operationFingerprint=${JSON.stringify(fingerprint)} is not a sha256: binding`)
    }
  }
  const allows = rows.filter((r) => r.type === 'control-decision-recorded'
    && r.payload.decision === 'allow'
    && request !== undefined
    && r.payload.requestId === request.payload.requestId)
  if (allows.length !== 1) problems.push(`expected 1 allow, got ${allows.length}`)
  const consumed = rows.filter((r) => r.type === 'control-allow-consumed'
    && request !== undefined
    && r.payload.requestId === request.payload.requestId)
  if (consumed.length !== 1) problems.push(`expected 1 consumption, got ${consumed.length}`)
  const denied = rows.filter((r) => r.type === 'control-decision-recorded'
    && r.payload.decision === 'deny'
    && r.payload.correlation === correlation)
  if (denied.length !== 0) problems.push(`${denied.length} deny decision(s) on ${correlation}`)
  log(`VERIFY n=${n} world=${held.world} requestId=${request?.payload.requestId ?? '<none>'} fingerprint=${String(request?.payload.operationFingerprint ?? '<none>')} allow=${allows.length} consumed=${consumed.length} ledgerRows=${rows.length}`)
  if (problems.length > 0) {
    for (const problem of problems) log(`VERIFY FAILED: ${problem}`)
    throw new Error(`durable chain for ${correlation} is incomplete`)
  }
  log('VERIFY OK')
}

// ─────────────────────────────────────────────────────────────────────────────
// one World, held open for the browser
// ─────────────────────────────────────────────────────────────────────────────
async function bootOnce({ serve }) {
  const stamp = utcStamp()
  const runDir = join(RUNS, `boot-${stamp}`)
  mkdirSync(runDir, { recursive: true })
  mkdirSync(EVIDENCE, { recursive: true })
  const runId = `${SUITE}-${stamp}`
  const record = createRunRecord({
    runId,
    suite: SUITE,
    selectedCases: ['br:create-blueprint', 'br:launch-team', 'br:one-shot-shell-task'],
    bindings: {
      authority: readAuthorityBinding(REPO_ROOT),
      candidate: { head: resolveHeadCommit(REPO_ROOT), hostSha: TEST_USE_BASELINE_SHA, baseline: TEST_USE_BASELINE_SHA },
      grant: { grantId: 'devlive-subprocess-1', scope: 'DEV-LIVE', face: 'Subprocess', world: LINE },
      recordClass: 'DEV-LIVE',
      teamSha: resolveHeadCommit(REPO_ROOT),
      hostSha: TEST_USE_BASELINE_SHA,
      note: 'DEV-LIVE: development evidence, never a candidate claim',
    },
    ledgerPath: LEDGER_PATH,
    recordClass: 'DEV-LIVE',
  })
  const harness = createA5sfHarness({
    repoRoot: REPO_ROOT, evidenceRoot: EVIDENCE, suite: SUITE, line: LINE, runRecord: record, hostTree: HOST_TREE,
  })
  harness.assertCandidate()
  const apiKey = realApiKey()
  const lease = await preRegisterDevLiveBudget({
    grantPath: GRANT_PATH, headCommit: resolveHeadCommit(REPO_ROOT), runRecord: record,
    face: 'Subprocess', world: LINE, leaseRoot: harness.factory.leaseRoot, requiredBoots: 1,
  })
  log(`lease grant=${lease.grant.grantId} world=${LINE}`)
  let world = null
  let teardown = null
  let bootInfo = null
  try {
    bootInfo = await lease.boot(async () => {
      world = await harness.createWorld({ line: LINE, u6Fs: { rows: [] } })
      log(`world=${world.id} home=${world.home}`)
      mkdirSync(join(world.home, 'blueprints'), { recursive: true })
      const grantDir = join(world.workspaceDir, GRANT_DIR)
      // The granted locator MUST exist AND be a DIRECTORY: the registry derives
      // the task cwd from it with `statSync` and the write-unit guard refuses a
      // non-directory before the allow is consumed.
      mkdirSync(grantDir, { recursive: true })
      writeFileSync(join(grantDir, TARGET_FILE), '', 'utf8')
      const anchor = anchorBlueprintYaml()
      writeFileSync(join(world.home, 'blueprints', 'anchor.yaml'), anchor)
      writeFileSync(join(world.home, 'blueprints', 'main.yaml'), mainBlueprintYaml({ workspace: world.workspaceDir }))
      world.u6Fs.rows.push(...composedRows({ home: world.home, anchorYaml: anchor, layer: shippedLayer(REPO_ROOT) }))
      // The REAL provider: the operator's credential, the pinned adapter's own
      // public default endpoint.
      await world.startRealProvider({ apiKey })
      return await harness.boot({ world, phase: `${SUITE}-boot1`, bootTimeoutMs: 300_000 })
    })
    const origin = `http://127.0.0.1:${bootInfo.port}`
    const launch = `${origin}/?token=${encodeURIComponent(world.token)}`
    writeFileSync(PORT_FILE, JSON.stringify({
      runDir, world: world.id, home: world.home, workspace: world.workspaceDir,
      target: join(world.workspaceDir, GRANT_DIR),
      targetFile: join(world.workspaceDir, GRANT_DIR, TARGET_FILE),
      port: bootInfo.port, origin, launch: redactLaunchToken(launch), tokenHostOnly: world.token,
      logPath: bootInfo.logPath, startedAt: new Date().toISOString(),
    }, null, 2) + '\n')
    log(`BOOTED port=${bootInfo.port} url=${redactLaunchToken(launch)}`)
    log(`serve.json written; DSH_HOME=${world.home}`)
    if (serve) {
      // Hold for the browser. A STOP file (or SIGTERM) ends the hold; the
      // evidence directory is the operator's handle on the live World.
      log(`SERVE holding; write ${STOP_FILE} or send SIGTERM to stop`)
      for (;;) {
        if (existsSync(STOP_FILE)) { log('STOP file seen'); break }
        await new Promise((r) => { setTimeout(r, 1_000) })
      }
      return { runDir, runId, world, bootInfo, teardown: null, kept: true }
    }
    return { runDir, runId, world, bootInfo, teardown: null, kept: true, apiKey: apiKey !== '' }
  } finally {
    if (world !== null) {
      try {
        teardown = await world.teardown({ keepHome: true })
        log(`teardown: ${JSON.stringify(teardown).slice(0, 400)}`)
      } catch (error) {
        log(`teardown failed: ${String(error?.message ?? error)}`)
      }
      const porcelain = spawnSync('git', ['-C', HOST_TREE, 'status', '--porcelain'], { encoding: 'utf8' }).stdout ?? ''
      writeFileSync(join(EVIDENCE, 'host-tree-porcelain.txt'), porcelain.trim() === '' ? 'empty\n' : porcelain)
    }
    try { settleDevLiveLease(lease) } catch (error) { log(`lease settle: ${String(error?.message ?? error)}`) }
  }
}

async function main() {
  mkdirSync(EVIDENCE, { recursive: true })
  if (PLAN_ONLY) { planOnly(); return }
  if (GUI_STEPS !== undefined) { guiSteps(Number(GUI_STEPS)); return }
  if (VERIFY !== undefined) { verify(Number(VERIFY)); return }
  const out = await bootOnce({ serve: SERVE })
  log(`DONE runDir=${out.runDir} kept=${String(out.kept)}`)
}

main().catch((error) => {
  log(`DRIVER FAILED: ${String(error?.stack ?? error)}`)
  process.exitCode = 1
})
