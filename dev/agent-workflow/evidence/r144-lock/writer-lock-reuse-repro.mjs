#!/usr/bin/env node
/**
 * R144 / issue #836 — the settlement writer lock must ask "is THE WRITER still
 * running?", not "does this pid number exist?".
 *
 * The lock outlives the process that wrote it (it is reclaimed, never unlinked).
 * Its pid is therefore only a number: the OS recycles pids, and inside a PID
 * namespace the same number names a different process in every lifetime. The
 * pre-fix heuristic (same boot + `kill(pid, 0)` succeeds) answers YES in both
 * cases, so the world then refuses to boot with `SETTLEMENT_WRITER_CONFLICT` and
 * keeps refusing until someone deletes the lock by hand.
 *
 * Three planted locks, each answering the question differently. Nothing crashes,
 * nothing sleeps, nothing is retried:
 *
 *   A  LEGACY lock (the shipped `.15` format: no start ticks) naming a live pid
 *      that was born AFTER the lock was written. A process cannot write a lock
 *      before it exists, so it is not the owner → reclaim.
 *   B  A lock WITH start ticks naming a live pid whose ticks are not the recorded
 *      ones — the pid number was recycled (or belongs to another PID namespace)
 *      → reclaim.
 *   C  POSITIVE CONTROL: a lock naming a live pid with its REAL ticks and an
 *      acquiredAt at "now" — this is a live writer → refuse, and the lock is left
 *      untouched.
 *
 *   node writer-lock-reuse-repro.mjs <path/to/execution-settlement.js>
 *
 * Pre-fix build (v0.3.0-trial.15): A, B and C all REFUSED.
 * Fixed build:                     A and B reclaimed; C refused.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const modulePath = process.argv[2]
if (!modulePath) {
  console.error('usage: node writer-lock-reuse-repro.mjs <path/to/execution-settlement.js>')
  process.exit(2)
}

const { createExecutionSettlementStore } = await import(pathToFileURL(modulePath).href)

const bootId = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
const startTicks = (pid) => {
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
  return stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/)[19]
}

const foreignPid = process.ppid // alive for this whole run, and never the writer
const foreignStart = startTicks(foreignPid)
const selfStart = startTicks(process.pid)
const otherStart = foreignStart === selfStart ? String(Number(selfStart) - 1) : selfStart

const cases = [
  {
    name: 'A-legacy-no-ticks-born-after',
    why: 'the shipped .15 lock format: live pid number, written 10 min before that pid existed',
    lock: {
      pid: foreignPid,
      bootId,
      host: 'local',
      acquiredAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    },
    expect: 'reclaimed',
  },
  {
    name: 'B-recycled-pid-with-ticks',
    why: 'recorded start ticks belong to someone else, so the pid number now names another process',
    lock: {
      pid: foreignPid,
      bootId,
      host: 'local',
      acquiredAt: new Date().toISOString(),
      processStart: otherStart,
    },
    expect: 'reclaimed',
  },
  {
    name: 'C-live-writer-positive-control',
    why: 'a live pid with its REAL ticks and an acquiredAt at now is the owner',
    lock: {
      pid: foreignPid,
      bootId,
      host: 'local',
      acquiredAt: new Date().toISOString(),
      processStart: foreignStart,
    },
    expect: 'refused',
  },
]

const root = mkdtempSync(join(tmpdir(), 'writer-lock-reuse-'))
let failures = 0
console.log(`REPRO module=${modulePath}`)
console.log(`REPRO bootId=${bootId} self-pid=${process.pid} foreign-pid=${foreignPid} foreign-start=${foreignStart}`)

for (const probe of cases) {
  const settlementDir = join(root, probe.name)
  mkdirSync(settlementDir, { recursive: true })
  const lockPath = join(settlementDir, '.settlement-writer.lock')
  writeFileSync(lockPath, `${JSON.stringify(probe.lock)}\n`, { mode: 0o600 })

  let refused = false
  let code
  try {
    createExecutionSettlementStore({ dir: settlementDir })
  } catch (error) {
    refused = true
    code = error?.code
  }
  const after = JSON.parse(readFileSync(lockPath, 'utf8'))
  const observed = refused ? 'refused' : 'reclaimed'
  if (observed !== probe.expect) failures += 1
  console.log(`CASE ${probe.name} expect=${probe.expect} observed=${observed}${code ? ` code=${code}` : ''}`)
  console.log(`CASE ${probe.name} why=${probe.why}`)
  console.log(`CASE ${probe.name} lock-before=${JSON.stringify(probe.lock)}`)
  console.log(`CASE ${probe.name} lock-after-pid=${after.pid} lock-after-processStart=${after.processStart ?? '(absent)'}`)
}

rmSync(root, { recursive: true, force: true })
console.log(`REPRO-VERDICT ${failures === 0 ? 'ALL-CASES-AS-EXPECTED' : `${failures}-CASE(S)-UNEXPECTED`}`)
process.exit(failures === 0 ? 0 : 1)
