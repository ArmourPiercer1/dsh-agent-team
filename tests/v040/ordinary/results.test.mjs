/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R5.4首","variant":"result-lease","evidence":["test:pass"],"tests":[
  ["v040-result-lease-1","copies and freezes identity, pages complete UTF-8 code points, and isolates instances","Compare separate leases and the exact owner, data and UTF-8 pages"],
  ["v040-result-lease-2","revalidates ownership on every read and permanently retires rejected handles","Discard handles on lost authorization or callback failure"],
  ["v040-result-lease-3","enforces handle versions, five minute expiry, and an irrevocable repeated-close lease","Reject unknown versions, expired and closed results"],
  ["v040-result-lease-4","enforces item and total byte limits without evicting live receipts","Check per-result and session-wide byte limits and live receipt retention"],
  ["v040-result-lease-5","caps receipts at sixteen and rejects malformed Unicode and invalid offsets","Reject extra entries, malformed Unicode and split code points"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionResults } from '@dsh-agent-team/dsh-adapter'

const definition = { name: 'read' }
const origin = Object.freeze({ callId: 'call-1', name: 'read', definition })
function rejects(action, code) {
  assert.throws(action, error => error instanceof Error && error.code === code)
}

test('copies and freezes identity, pages complete UTF-8 code points, and isolates instances', () => {
  const calls = []
  const first = sessionResults(candidate => { calls.push(candidate); return true }, () => 1000)
  const second = sessionResults(() => true, () => 1000)
  const text = 'a'.repeat(4095) + 'é😀z'
  const handle = first.save(origin, text)
  assert.match(handle, /^v1\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  const saved = calls[0]
  assert.equal(Object.isFrozen(saved), true)
  assert.equal(saved.callId, 'call-1')
  assert.equal(saved.name, 'read')
  assert.equal(saved.definition, definition)
  assert.equal(Object.isFrozen(definition), false)
  const changing = { callId: 'call-2', name: 'read', definition }
  first.save(changing, 'other')
  changing.callId = 'changed'
  changing.name = 'changed'
  changing.definition = {}
  assert.equal(calls.at(-1).callId, 'call-2')
  assert.equal(calls.at(-1).definition, definition)
  const firstPage = first.read(handle)
  assert.deepEqual(firstPage, { text: 'a'.repeat(4095), nextOffset: 4095, done: false })
  assert.equal(Buffer.byteLength(firstPage.text), 4095)
  const secondPage = first.read(handle, firstPage.nextOffset)
  assert.deepEqual(secondPage, { text: 'é😀z', nextOffset: 4102, done: true })
  assert.deepEqual(first.read(handle, secondPage.nextOffset), { text: '', nextOffset: 4102, done: true })
  rejects(() => first.read(handle, 4096), 'RESULTS_INVALID_OFFSET')
  rejects(() => second.read(handle), 'RESULTS_UNKNOWN_HANDLE')
})

test('revalidates ownership on every read and permanently retires rejected handles', () => {
  let mode = 'allow'
  let active = definition
  const seen = []
  const store = sessionResults(candidate => {
    seen.push(candidate)
    if (mode === 'throw') throw new Error('authorization failed')
    if (mode === 'replace') return candidate.definition === active
    return mode === 'allow'
  }, () => 1000)
  const alpha = store.save(origin, 'alpha')
  const before = seen.length
  assert.equal(store.read(alpha).text, 'alpha')
  assert.equal(seen.length, before + 1)
  assert.equal(seen.every(candidate => Object.isFrozen(candidate)), true)
  const replaced = store.save(origin, 'bravo')
  mode = 'replace'
  active = { name: 'replacement' }
  rejects(() => store.read(replaced), 'RESULTS_DENIED')
  mode = 'allow'
  active = definition
  rejects(() => store.read(replaced), 'RESULTS_UNKNOWN_HANDLE')
  const broken = store.save(origin, 'charlie')
  mode = 'throw'
  rejects(() => store.read(broken), 'RESULTS_DENIED')
  rejects(() => store.save(origin, 'nope'), 'RESULTS_DENIED')
  mode = 'allow'
  rejects(() => store.read(broken), 'RESULTS_UNKNOWN_HANDLE')
  const revoked = store.save(origin, 'delta')
  mode = 'deny'
  rejects(() => store.read(revoked), 'RESULTS_DENIED')
  mode = 'allow'
  rejects(() => store.read(revoked), 'RESULTS_UNKNOWN_HANDLE')
})

test('enforces handle versions, five minute expiry, and an irrevocable repeated-close lease', () => {
  let clock = 10_000
  let checks = 0
  const store = sessionResults(() => { checks += 1; return true }, () => clock)
  rejects(() => store.read('v0.00000000-0000-4000-8000-000000000000'), 'RESULTS_INVALID_HANDLE')
  rejects(() => store.read('v1.00000000-0000-4000-8000-000000000000'), 'RESULTS_UNKNOWN_HANDLE')
  rejects(() => store.read('v1.not-a-uuid'), 'RESULTS_INVALID_HANDLE')
  const expiring = store.save(origin, 'receipt')
  clock += 299_999
  assert.equal(store.read(expiring).text, 'receipt')
  clock += 1
  rejects(() => store.read(expiring), 'RESULTS_EXPIRED')
  clock -= 1
  rejects(() => store.read(expiring), 'RESULTS_UNKNOWN_HANDLE')
  const live = store.save(origin, 'still here')
  store.close()
  store.close()
  const beforeCloseReads = checks
  rejects(() => store.read(live), 'RESULTS_CLOSED')
  rejects(() => store.save(origin, 'after close'), 'RESULTS_CLOSED')
  assert.equal(checks, beforeCloseReads)
})

test('enforces item and total byte limits without evicting live receipts', () => {
  let clock = 0
  const fourMiB = 'a'.repeat(4 * 1024 * 1024)
  const store = sessionResults(() => true, () => clock)
  rejects(() => store.save(origin, fourMiB + 'x'), 'RESULTS_TOO_LARGE')
  const first = store.save(origin, fourMiB)
  const second = store.save(origin, fourMiB)
  rejects(() => store.save(origin, 'x'), 'RESULTS_CAPACITY')
  assert.equal(store.read(first).nextOffset, 4096)
  assert.deepEqual(store.read(second, fourMiB.length), { text: '', nextOffset: fourMiB.length, done: true })
  clock += 300_000
  const fresh = store.save(origin, 'fresh')
  assert.equal(store.read(fresh).text, 'fresh')
  rejects(() => store.read(first), 'RESULTS_UNKNOWN_HANDLE')
})

test('caps receipts at sixteen and rejects malformed Unicode and invalid offsets', () => {
  const store = sessionResults(() => true, () => 0)
  for (const malformed of ['\ud800', '\udc00', '\ud800x', '\udc00\ud800']) {
    rejects(() => store.save(origin, malformed), 'RESULTS_INVALID_TEXT')
  }
  const emoji = '😀'.repeat(2000)
  const paged = store.save(origin, emoji)
  const firstPage = store.read(paged)
  assert.deepEqual(firstPage, { text: '😀'.repeat(1024), nextOffset: 4096, done: false })
  assert.equal(Buffer.byteLength(firstPage.text), 4096)
  assert.deepEqual(store.read(paged, firstPage.nextOffset), {
    text: '😀'.repeat(976), nextOffset: 8000, done: true,
  })
  for (const offset of [-1, 1, 1.5, Number.NaN, 8001]) {
    rejects(() => store.read(paged, offset), 'RESULTS_INVALID_OFFSET')
  }
  assert.deepEqual(store.read(paged, 8000), { text: '', nextOffset: 8000, done: true })
  const handles = Array.from({ length: 15 }, () => store.save(origin, 'x'))
  rejects(() => store.save(origin, 'overflow'), 'RESULTS_CAPACITY')
  assert.equal(store.read(handles[0]).text, 'x')
})
