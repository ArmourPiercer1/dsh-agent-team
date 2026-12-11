#!/usr/bin/env node
/**
 * browser-e2e/driver/boot-world.mjs — the launcher that produced THIS evidence
 * directory's World (preserved here, not under `tests/world-factory/drivers/`,
 * because EVERY identifier it must name is frozen: the DEV-LIVE world line and
 * grant path, the `a5sf-*` preset/config keys written into user blueprints, and
 * the `a5sf-*` harness/suite module paths — CONVENTIONS §3/§4 keep those
 * pending-owner-ruling, so a gated source path must not re-spell them).
 *
 * It boots ONE governed Team World with the SHIPPED product row and keeps it
 * alive for a REAL-BROWSER (bsk/Chromium) end-to-end pass over the DSH Web GUI.
 *
 * WHAT THIS IS. A long-lived launcher, not a judge: it creates a World, mounts
 * the shipped composition rows (host + member preset + the client row the Web
 * GUI loads), binds a REAL model route from `DEEPSEEK_API_KEY`, starts the
 * Host, prints the token-carrying URL / port / log path, and waits for
 * SIGTERM/SIGINT. On the signal it tears the Host down and KEEPS the home as
 * evidence. The browser work happens in a separate shell through `bsk`.
 *
 * DISCIPLINE (TEST_METHODS §2/§5/§7): DSH_HOME under `tests/homes/`, port from
 * the selected host's band through WorldFactory leases (never :3080), the
 * pristine host tree read-only, <= 2 concurrent dev Hosts through
 * `preRegisterDevLiveBudget` + `lib/dev-live-slots.mjs`, DEV-LIVE record class.
 *
 * EVIDENCE: `dev/agent-workflow/evidence/pty-percall-20261211/browser-e2e/`.
 *
 * @module dev/agent-workflow/evidence/pty-percall-20261211/browser-e2e/driver/boot-world
 */
import { createRequire } from 'node:module'
import {
  existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { createRunRecord, readAuthorityBinding } from '../../../../../tests/world-factory/lib/run-record.mjs'
import { selectedHostPin, selectedHostTree } from '../../../../../tests/next-host/host-select.mjs'
import { createA5sfHarness } from '../../../../../tests/world-factory/lib/a5sf-harness.mjs'
import { settleDevLiveLease } from '../../../../../tests/world-factory/lib/dev-live-slots.mjs'
import { preRegisterDevLiveBudget, resolveHeadCommit } from '../../../../../tests/world-factory/suites/150-a5sf-read.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..', '..', '..', '..', '..', '..')
const EVIDENCE = join(REPO_ROOT, 'dev', 'agent-workflow', 'evidence', 'pty-percall-20261211', 'browser-e2e')
const RUNS = join(EVIDENCE, 'world')
const LEDGER_PATH = join(EVIDENCE, 'run-ledger.jsonl')
const GRANT_PATH = join(REPO_ROOT, 'dev', 'agent-workflow', 'evidence', 'a5sf-fs-devlive', 'dev-live-grant.json')
/** The existing DEV-LIVE grant is scoped to this world line; reuse it, never mint one. */
const LINE = 'u5a5sfdev1'
const BP_ID = 'gui-e2e-team'
const PRESET_ID = 'a5sf-governed-member'
const require_ = createRequire(import.meta.url)

const HOST_PIN = selectedHostPin(REPO_ROOT)
const HOST_TREE = realpathSync(selectedHostTree(REPO_ROOT))
if (realpathSync(HOST_PIN.tree) !== HOST_TREE) {
  throw new Error(`host selector disagreement: tree ${HOST_TREE} != pin tree ${HOST_PIN.tree}`)
}
const HOST_TOOL_FS = join(HOST_TREE, 'packages', 'fs', 'tool-fs', 'lib', 'index.js')
const HOST_TOOL_BASH_PERSISTENT = join(HOST_TREE, 'packages', 'shell', 'tool-bash-persistent', 'lib', 'index.js')
for (const [label, p] of [['tool-fs', HOST_TOOL_FS], ['tool-bash-persistent', HOST_TOOL_BASH_PERSISTENT]]) {
  if (!existsSync(p)) throw new Error(`the pinned host ${label} module must exist (${p})`)
}

const log = (line) => process.stdout.write(`[e-browser-gui] ${line}\n`)
const utcStamp = () => new Date().toISOString().replace(/[:.]/gu, '-')

// ── the shipped composition (repo cordis.patch.yml, !!js evaluated) ──────────
function yamlCommentStart(line) {
  let quote = null
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote !== null) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === '#' && (i === 0 || /\s/u.test(line[i - 1]))) return i
  }
  return -1
}
function hostJsEnvironment() {
  const anchor = join(HOST_TREE, 'apps', 'cli', 'lib', 'bin.js')
  const hostReq = createRequire(anchor)
  const availability = new Map()
  const provides = (name) => {
    if (availability.has(name)) return availability.get(name)
    let ok = false
    try { hostReq.resolve(name); ok = true } catch { ok = false }
    availability.set(name, ok)
    return ok
  }
  const ctx = {
    get: (key) => (key === 'pluginPackages'
      ? { packageOf: (name) => (typeof name === 'string' && provides(name) ? name : undefined) }
      : undefined),
  }
  return { process, ctx, baseUrl: pathToFileURL(anchor).href }
}
function shippedLayer() {
  const YAML = require_('yaml')
  const raw = readFileSync(join(REPO_ROOT, 'cordis.patch.yml'), 'utf8')
  const env = hostJsEnvironment()
  const evaluated = raw.split('\n').map((line) => {
    const cut = yamlCommentStart(line)
    const code = cut === -1 ? line : line.slice(0, cut)
    const comment = cut === -1 ? '' : line.slice(cut)
    const substituted = code.replace(/!!js[ \t]+([^\n]+)/gu, (_m, expr) => {
      const value = new Function('process', 'ctx', 'baseUrl', `"use strict";return (${expr.trim()})`)(env.process, env.ctx, env.baseUrl)
      return JSON.stringify(value)
    })
    return substituted + comment
  }).join('\n')
  const doc = YAML.parse(evaluated)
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
const layer = shippedLayer()

// ── the small v5 blueprint the GUI will create the team from ──────────────────
function blueprintYaml() {
  const doc = {
    schemaVersion: 5,
    blueprintId: BP_ID,
    revision: '1',
    leader: {
      templateId: 'leader',
      persona: 'You lead the gui-e2e team. Keep replies short. Use team_create_member to create the worker, then team_delegate to ask it to run a bash command, then team_collect to read the result.',
    },
    members: [
      { templateId: 'worker', displayName: 'Worker', persona: 'You are a worker. When asked, run exactly the bash command you are given and report its output verbatim.' },
    ],
    requirements: [],
    teamEnvelope: { allow: ['create-member', 'assign-task', 'send-message', 'report-progress', 'request-control'], deny: [] },
    memberEnvelopes: [{ templateId: 'worker', envelope: { allow: ['send-message', 'report-progress', 'request-control'], deny: [] } }],
    policyStates: [{ id: 'default', description: 'Default state.' }],
    permissionMutationEnvelope: { rules: [] },
    teamHardEnvelope: { rules: [] },
    metadata: {},
    toolBindings: [
      {
        owner: 'dsh.subprocess',
        name: 'bash',
        authorization: 'allow',
        io: { read: { mode: 'all', deny: [] }, write: { mode: 'all', deny: [] }, network: { mode: 'allow' } },
        execution: { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' },
      },
    ],
    memberIoCeilings: [
      {
        templateId: 'worker',
        io: { read: { mode: 'all', deny: [] }, write: { mode: 'all', deny: [] }, network: { mode: 'allow' } },
      },
    ],
  }
  return `---\n${JSON.stringify(doc, null, 2)}\n---\n`
}

function parseBlueprintText(text) {
  const facade = require_(join(REPO_ROOT, 'packages', 'runtime', 'dist', 'packages', 'domain', 'blueprint', 'src', 'index.js'))
  const parsed = facade.parseBlueprint(text)
  return parsed?.blueprint ?? parsed
}

function composedRows({ home, mainYaml }) {
  const hostRow = layer.rows.find((r) => r?.id === 'dsh-agent-team')
  if (hostRow === undefined) throw new Error('the shipped layer carries no dsh-agent-team/host row')
  const presetRow = layer.rows.find((r) => r?.config?.id === PRESET_ID)
  if (presetRow === undefined) throw new Error(`the shipped composition lost the '${PRESET_ID}' preset row`)
  const clientRow = layer.rows.find((r) => r?.id === 'dsh-agent-team-client')
  if (clientRow === undefined) throw new Error('the shipped layer carries no dsh-agent-team-client row (the Web GUI would have no Team UI)')
  const presetConfig = JSON.parse(JSON.stringify(presetRow.config))
  const config = {
    ...hostRow.config,
    bootPhase: 'create-or-open',
    rootSessionId: 'team-root',
    blueprintSource: mainYaml,
    blueprintDir: join(home, 'blueprints'),
    generation: 1,
    seedMembers: [],
    memberPresetId: PRESET_ID,
    a5sfGovernedRealm: true,
    centreStatePath: join(home, 'centre'),
    a5sfEvidencePath: join(home, 'a5sf-consult.jsonl'),
    mcpServers: [],
    mcpServer: null,
    a5sfNativeToolModules: [
      HOST_TOOL_FS,
      { url: HOST_TOOL_BASH_PERSISTENT, config: { backendType: 'a5sf-governed-shell' }, expectedTools: ['bash'] },
    ],
  }
  return [
    { id: 'dsh-agent-team', name: 'dsh-agent-team/host', config },
    { id: 'dsh-agent-team-client', name: 'dsh-agent-team' },
    { id: 'preset-a5sf-governed-member', name: '@deepseek-ai/dsh-agent-preset', config: presetConfig },
    { id: 'persistent-shell-terminals', name: '@deepseek-ai/dsh-terminal' },
  ]
}

let world = null
let lease = null
let stopped = false

async function main() {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (typeof apiKey !== 'string' || apiKey.trim() === '') {
    throw new Error('DEEPSEEK_API_KEY is absent: source the repo .env before running this driver')
  }
  if (apiKey.trim().length !== 35) log(`WARN DEEPSEEK_API_KEY length is ${apiKey.trim().length}, expected 35`)
  const head = resolveHeadCommit(REPO_ROOT)
  if (head === null) throw new Error('git rev-parse HEAD failed in the worktree')
  const authority = readAuthorityBinding(REPO_ROOT)
  mkdirSync(RUNS, { recursive: true })
  const runId = `e-browser-gui-${utcStamp()}`
  const record = createRunRecord({
    runId,
    suite: 'e-browser-gui',
    selectedCases: ['bg:gui-boot'],
    allCases: ['bg:gui-boot'],
    bindings: { head, authority, host: HOST_PIN.host, hostPin: HOST_PIN.sha },
    ledgerPath: LEDGER_PATH,
    recordClass: 'DEV-LIVE',
  })
  const harness = createA5sfHarness({
    repoRoot: REPO_ROOT, evidenceRoot: join(EVIDENCE, 'driver'), suite: 'e-browser-gui', line: LINE,
    runRecord: record, hostTree: HOST_TREE,
  })
  const factory = harness.factory
  log(`candidate: ${JSON.stringify(harness.assertCandidate())}`)
  lease = await preRegisterDevLiveBudget({
    grantPath: GRANT_PATH, headCommit: head, runRecord: record,
    face: 'FS Provider', world: LINE, leaseRoot: factory.leaseRoot,
    requiredBoots: 1,
  })
  log(`dev-live lease grant=${lease.grant.grantId} world=${LINE} head=${head}`)

  world = await harness.createWorld({ line: LINE, u6Fs: { rows: [] } })
  mkdirSync(world.workspaceDir, { recursive: true })
  const main = blueprintYaml()
  const parsed = parseBlueprintText(main)
  if (parsed?.blueprintId !== BP_ID || parsed?.schemaVersion !== 5) {
    throw new Error(`blueprint did not parse as expected: id=${String(parsed?.blueprintId)} v=${String(parsed?.schemaVersion)}`)
  }
  mkdirSync(join(world.home, 'blueprints'), { recursive: true })
  writeFileSync(join(world.home, 'blueprints', `${BP_ID}.yaml`), main)
  world.u6Fs.rows.push(...composedRows({ home: world.home, mainYaml: main }))
  await world.startRealProvider({ apiKey })
  const boot = await lease.boot(async () => harness.boot({ world, phase: 'e-browser-gui-boot', bootTimeoutMs: 300_000 }))

  const info = {
    worldId: world.id,
    dshHome: world.home,
    workspace: world.workspaceDir,
    blueprintDir: join(world.home, 'blueprints'),
    url: boot.url,
    port: boot.port,
    logPath: boot.logPath,
    host: HOST_PIN,
    runId,
  }
  writeFileSync(join(RUNS, 'server-info.json'), `${JSON.stringify(info, null, 2)}\n`)
  log(`WORLD_ID=${world.id}`)
  log(`DSH_HOME=${world.home}`)
  log(`URL=${boot.url}`)
  log(`PORT=${boot.port}`)
  log(`LOG_PATH=${boot.logPath}`)
  log('ready — waiting for SIGTERM/SIGINT')

  await new Promise((resolveStop) => {
    const stop = () => resolveStop('signal')
    process.once('SIGTERM', stop)
    process.once('SIGINT', stop)
  })
}

async function shutdown(signal) {
  if (stopped) return
  stopped = true
  log(`shutdown (${String(signal)})`)
  try {
    if (world !== null) {
      const torn = await world.teardown({ keepHome: true })
      writeFileSync(join(RUNS, 'teardown.json'), `${JSON.stringify(torn, null, 2)}\n`)
      log(`teardown: ${JSON.stringify(torn)}`)
    }
  } finally {
    if (lease !== null) {
      try { log(`dev-live lease settled: ${JSON.stringify(settleDevLiveLease(lease))}`) } catch (error) {
        log(`dev-live lease settle note: ${String(error?.message ?? error)}`)
      }
    }
  }
}

main().then(
  async () => { await shutdown('finished'); process.exit(0) },
  async (error) => {
    log(`FAILED: ${String(error?.stack ?? error)}`)
    try { writeFileSync(join(RUNS, 'boot-failure.txt'), `${String(error?.stack ?? error)}\n`) } catch { /* diagnostic */ }
    await shutdown('error')
    process.exit(1)
  },
)
