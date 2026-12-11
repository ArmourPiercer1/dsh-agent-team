#!/usr/bin/env node
/**
 * scripts/pty-percall-persistent.mjs — requirement-4 evidence: "with no permission change between
 * two PTY calls of the same Member instance, terminal behaviour must match calling directly in the
 * host" (owner brief 2026-12-11).
 *
 * ONE governed-PTY world, ONE Member, ONE approved lane, NO permission mutation anywhere in the
 * world. Five `bash` calls follow the process arm's call on the SAME terminal face:
 *
 *   world C  — STATE ACROSS TWO CALLS (terminal-pty.ts `startSend`: a domain whose revision is still
 *              current is reused; only a change kills it and throws PTY_POLICY_STALE)
 *     call 1 `mkdir -p <lane>/kept && cd <lane>/kept && echo DBOOT_SHELL_PID=$$ && export DBOOT_MARK=<nonce>`
 *     call 2 `pwd; echo "$DBOOT_MARK"; echo DBOOT_SHELL_PID2=$$`
 *     expected: call 2 prints the kept dir and the nonce, and the SAME shell pid as call 1.
 *     `$$` is the witness for "same PTY": the raw terminal `sessionId` is not surfaced in the model
 *     transcript or in any durable file (the governed face keeps it in an in-memory `domains` map),
 *     so the shell's own pid is the identity that CAN be captured from the transcript.
 *
 *   world C2 — BACKGROUND JOB ACROSS CALLS
 *     call 3 `sleep 300 > /dev/null 2>&1 & echo DBOOT_BG_STARTED`
 *     call 4 `jobs -p | wc -l; ps -o pid=,args= -p $(jobs -p | head -1) | head -1`
 *     call 5 `kill $(jobs -p); sleep 0.3; jobs -p | wc -l`
 *     expected: call 4 still lists exactly one job whose `ps` row is the `sleep 300`; call 5, after
 *     the kill, lists none.
 *
 * Honest reporting: different shell pids in calls 1 and 2 are recorded as `ok:false` with the
 * observed ids rather than reinterpreted.
 *
 * Usage: node scripts/pty-percall-persistent.mjs
 * Evidence: dev/agent-workflow/evidence/pty-percall-20261211/per-tool-lane/
 *   verdict-persistent.json, world-C.json, world-C2.json, world-C-persistent.log, world-C-raw.json
 * Isolation: identical to the D4 driver (tests/homes/<world>, 3181-3199 lease, pinned host tree
 * read-only, :3080 untouched). DEV-LIVE; not candidate evidence.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const DRIVER = join(ROOT, 'tests', 'world-factory', 'drivers', 'd-boot-feasibility', 'probe-d4-routed-wake.mjs')
const EVIDENCE = join(ROOT, 'dev', 'agent-workflow', 'evidence', 'pty-percall-20261211', 'per-tool-lane')
const BOOT_DIR = join(ROOT, 'dev', 'agent-workflow', 'evidence', 'd-boot-feasibility', 'd4', 'runs', 'boot01')
const CALLS = {
  cd: 'call-d4-worker-persist-cd',
  probe: 'call-d4-worker-persist-probe',
  bg: 'call-d4-worker-persist-bg',
  jobs: 'call-d4-worker-persist-jobs',
  kill: 'call-d4-worker-persist-kill',
}

mkdirSync(EVIDENCE, { recursive: true })
const logPath = join(EVIDENCE, 'world-C-persistent.log')
const started = Date.now()
const result = spawnSync(process.execPath, [DRIVER, '--boots', '1'], {
  cwd: ROOT,
  env: { ...process.env, D4_PROCESS_LANE: 'per-tool', D4_PERSIST: '1' },
  encoding: 'utf8',
  timeout: 900_000,
})
const log = `${result.stdout ?? ''}${result.stderr ?? ''}`
writeFileSync(logPath, log)
let raw = null
if (existsSync(join(BOOT_DIR, 'persistent-lane.json'))) {
  copyFileSync(join(BOOT_DIR, 'persistent-lane.json'), join(EVIDENCE, 'world-C-raw.json'))
  raw = JSON.parse(readFileSync(join(EVIDENCE, 'world-C-raw.json'), 'utf8'))
}

const calls = raw?.calls ?? {}
const callText = (id) => String(calls[id]?.text ?? '')
const shellPid = (text, key) => {
  const m = new RegExp(`${key}=(\\d+)`, 'u').exec(text)
  return m === null ? null : m[1]
}

// ── world C: two calls, one shell ──
const cdText = callText(CALLS.cd)
const probeText = callText(CALLS.probe)
const probeLines = probeText.split('\n').map((line) => line.trim()).filter((line) => line !== '')
const pwdLine = probeLines[0] ?? ''
const markLine = probeLines.find((line) => line.startsWith('DBOOT_MARK_')) ?? ''
const pidFirst = shellPid(cdText, 'DBOOT_SHELL_PID')
const pidSecond = shellPid(probeText, 'DBOOT_SHELL_PID2')
const shellStart = (text, key) => {
  const m = new RegExp(`${key}=(.*)$`, 'mu').exec(text)
  return m === null ? null : m[1].trim()
}
const startFirst = shellStart(cdText, 'DBOOT_SHELL_START')
const startSecond = shellStart(probeText, 'DBOOT_SHELL_START2')
const worldC = {
  world: 'C',
  purpose: 'same-shell state across two consecutive calls under one permission revision',
  driverExit: result.status,
  worldId: raw?.worldId ?? null,
  mode: raw?.mode ?? null,
  workspaceCwd: raw?.workspaceCwd ?? null,
  persistDir: raw?.persistDir ?? null,
  expectedNonce: raw?.nonce ?? null,
  sessionIdCaptured: false,
  sessionIdNote: 'the governed PTY face keys its in-memory `domains` map by the raw backend `sessionId` (terminal-pty.ts spawn) and never surfaces it in the model transcript or a durable file, so it cannot be captured from evidence; the persistent shell pid (`$$`) is the captured identity witness instead',
  shellPidFirst: pidFirst,
  shellPidSecond: pidSecond,
  shellPidEqual: pidFirst !== null && pidFirst === pidSecond,
  shellStartFirst: startFirst,
  shellStartSecond: startSecond,
  sameShellProcess: pidFirst !== null && pidFirst === pidSecond
    && startFirst !== null && startFirst !== '' && startFirst === startSecond,
  shellPidNote: 'the sandbox namespace gives the shell pid 2, so pid equality alone is not identity; the process START TIME (`ps -o lstart=`) is the discriminator - a re-spawned shell has a different start time',
  pwdLine,
  markLine,
  permissionRevisionChanged: raw?.permissionRevisionChanged ?? null,
  permissionRevisionMentions: raw?.permissionRevisionMentions ?? null,
  policyStaleMentions: (log.match(/PTY_POLICY_STALE/gu) ?? []).length,
  calls: Object.fromEntries([CALLS.cd, CALLS.probe].map((id) => [id, calls[id] ?? null])),
  log: logPath,
}
writeFileSync(join(EVIDENCE, 'world-C.json'), `${JSON.stringify(worldC, null, 2)}\n`)

// ── world C2: background job across calls ──
const jobsText = callText(CALLS.jobs)
const killText = callText(CALLS.kill)
const firstCount = /^(\d+)$/mu.exec(jobsText.trim())?.[1] ?? null
const psLine = jobsText.split('\n').map((line) => line.trim()).find((line) => /^\d+\s/.test(line) && line.includes('sleep')) ?? null
const afterKillCount = /^(\d+)$/mu.exec(killText.trim())?.[1] ?? null
const worldC2 = {
  world: 'C2',
  purpose: 'a background job started in one call is still alive in the next call and can be killed',
  driverExit: result.status,
  worldId: raw?.worldId ?? null,
  bgText: callText(CALLS.bg),
  jobsText,
  killText,
  jobsListedCount: firstCount === null ? null : Number(firstCount),
  psRow: psLine,
  jobIsSleep300: psLine === null ? false : /sleep\s+300/u.test(psLine),
  afterKillCount: afterKillCount === null ? null : Number(afterKillCount),
  calls: Object.fromEntries([CALLS.bg, CALLS.jobs, CALLS.kill].map((id) => [id, calls[id] ?? null])),
  log: logPath,
}
writeFileSync(join(EVIDENCE, 'world-C2.json'), `${JSON.stringify(worldC2, null, 2)}\n`)

const clause = (id, ok, detail, extra = {}) => ({ id, ok, detail, ...extra })
const clauses = [
  clause(
    'world-c-boots-with-shell-lane-completed',
    result.status === 0 && raw?.enabled === true && raw?.settlementOfShellLane === 'COMPLETED',
    `exit=${String(result.status)} enabled=${String(raw?.enabled)} world=${String(raw?.worldId)} shellSettlement=${String(raw?.settlementOfShellLane)}`,
  ),
  clause(
    'world-c-two-calls-share-one-shell',
    worldC.sameShellProcess === true,
    `shellPidFirst=${String(pidFirst)} shellPidSecond=${String(pidSecond)} pidEqual=${String(worldC.shellPidEqual)} startFirst=${JSON.stringify(startFirst)} startSecond=${JSON.stringify(startSecond)} sameProcess=${String(worldC.sameShellProcess)} (the raw PTY sessionId is not surfaced in any durable file - see sessionIdNote)`,
    { sessionIdCaptured: false },
  ),
  clause(
    'world-c-state-persists-across-the-calls',
    pwdLine !== '' && pwdLine === String(raw?.persistDir) && markLine === String(raw?.nonce)
      && calls[CALLS.cd]?.isError === false && calls[CALLS.probe]?.isError === false,
    `pwd=${JSON.stringify(pwdLine)} expectedPwd=${String(raw?.persistDir)} mark=${JSON.stringify(markLine)} expectedNonce=${String(raw?.nonce)}`,
  ),
  clause(
    'world-c-no-permission-revision-change',
    raw?.permissionRevisionChanged === false && worldC.policyStaleMentions === 0,
    `permissionRevisionChanged=${String(raw?.permissionRevisionChanged)} mentions=${String(raw?.permissionRevisionMentions)} ptyPolicyStaleMentions=${String(worldC.policyStaleMentions)}`,
  ),
  clause(
    'world-c2-background-job-still-alive-in-the-next-call',
    worldC2.jobsListedCount === 1 && worldC2.jobIsSleep300 === true,
    `jobsCount=${String(worldC2.jobsListedCount)} psRow=${JSON.stringify(psLine)}`,
  ),
  clause(
    'world-c2-background-job-killed',
    worldC2.afterKillCount === 0 && calls[CALLS.kill]?.isError === false,
    `afterKillCount=${String(worldC2.afterKillCount)} killText=${JSON.stringify(killText.slice(0, 300))}`,
  ),
  clause(
    'all-five-calls-settled-under-the-same-revision',
    Object.values(CALLS).every((id) => calls[id]?.settlementPresent === true),
    `settled=${JSON.stringify(Object.fromEntries(Object.entries(CALLS).map(([k, id]) => [k, calls[id]?.settlement ?? null])))}`,
  ),
]

const failing = clauses.filter((c) => !c.ok).map((c) => c.id)
const verdict = failing.length === 0 ? 'PROVEN' : 'REFUTED'
const report = {
  proposition: 'with no permission change between two calls of the same Member instance, the governed PTY behaves like a direct host shell: the second call sees the first call\'s cd and export and is served by the same shell process, a background job started in one call is still listed by the next, and it can be killed',
  verdict,
  failing,
  clauses,
  worlds: { C: worldC, C2: worldC2 },
  command: 'D4_PROCESS_LANE=per-tool D4_PERSIST=1 node tests/world-factory/drivers/d-boot-feasibility/probe-d4-routed-wake.mjs --boots 1',
  mechanism: 'packages/runtime/team-services/src/terminal-pty.ts — the per-Member PTY is retained while its policy revision is current; only a revision change deletes the domain, kills it and throws PTY_POLICY_STALE',
  sessionIdCaptured: false,
  note: 'DEV-LIVE probe (scripted mock model; shipped dist product path). Never V@B=yes, never candidate evidence.',
  createdAt: new Date().toISOString(),
}
writeFileSync(join(EVIDENCE, 'verdict-persistent.json'), `${JSON.stringify(report, null, 2)}\n`)

console.log(`[persistent] driver exit=${String(result.status)} elapsedMs=${String(Date.now() - started)} log=${logPath}`)
for (const c of clauses) console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.id}${c.ok ? '' : ` — ${c.detail}`}`)
console.log(`[persistent] verdict=${verdict} failing=${JSON.stringify(failing)}`)
process.exit(verdict === 'PROVEN' ? 0 : 1)
