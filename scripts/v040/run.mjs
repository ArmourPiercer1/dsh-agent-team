import { run } from 'node:test'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { dirname } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { auditResults } from './identity.mjs'
import { display } from './trees.mjs'

const asRecord = (facts, item, status, details = {}) => ({ ...item, ...facts, status, ...details })

function fromEvent(event, expected, binding) {
  const { data } = event
  const item = expected.find(item => item.name === data.name && item.file === display(data.file))
  const status = data.skip || data.todo ? 'SKIP'
    : event.type === 'test:pass' ? 'PASS' : data.details?.error?.failureType === 'testTimeoutFailure' ? 'TIMEOUT' : 'FAIL'
  const note = data.skip || data.todo
  const reason = String(data.details?.error?.message ?? (typeof note === 'string' ? note : '')).slice(0, 600)
  return asRecord(binding, item ?? { id: 'unregistered:' + data.name }, status, {
    reason, durationMs: data.details?.duration_ms ?? null,
  })
}

export async function execute(expected, binding, log, milliseconds = 60000) {
  const files = [...new Set(expected.map(row => row.file))]
  assert(files.length, 'empty selection')
  const stream = run({ files, concurrency: 2, timeout: milliseconds, isolation: 'process' })
  const receipts = []
  const start = performance.now()
  let firstFailure
  let successful = false
  for await (const event of stream) {
    if (event.type === 'test:summary' && !event.data.file) successful = event.data.success
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue
    const result = fromEvent(event, expected, binding)
    receipts.push(result)
    if (result.status === 'PASS' || firstFailure) continue
    firstFailure = { id: result.id, elapsedMs: Math.round(performance.now() - start) }
    log(result.id, result.reason || result.status)
  }
  const review = auditResults(expected, receipts, binding)
  if (review.verdict === 'PASS' && !successful) {
    review.verdict = 'FAIL'
    review.failed.push({ reason: 'node:test did not complete successfully' })
  }
  return { ...review, receipts, firstFailure, elapsedMs: Math.round(performance.now() - start) }
}

export function persist(path, result) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  // Attempts never share a filename. Do not overwrite the first failure.
  writeFileSync(path, JSON.stringify(result, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
}
