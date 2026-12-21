import { randomUUID } from 'node:crypto'

export type Origin = Readonly<{ callId: string; name: string; definition: object }>

export type ResultErrorCode =
  | 'RESULTS_CLOSED'
  | 'RESULTS_CONFIG'
  | 'RESULTS_INVALID_ORIGIN'
  | 'RESULTS_INVALID_TEXT'
  | 'RESULTS_TOO_LARGE'
  | 'RESULTS_DENIED'
  | 'RESULTS_CAPACITY'
  | 'RESULTS_INVALID_HANDLE'
  | 'RESULTS_UNKNOWN_HANDLE'
  | 'RESULTS_INVALID_OFFSET'
  | 'RESULTS_EXPIRED'
  | 'RESULTS_CLOCK'

export class ResultError extends Error {
  readonly code: ResultErrorCode
  constructor(code: ResultErrorCode, message: string) {
    super(message)
    this.name = 'ResultError'
    this.code = code
  }
}

type Page = { text: string; nextOffset: number; done: boolean }
type Receipt = Readonly<{ origin: Origin; bytes: Buffer; expiresAt: number }>

const TTL_MS = 5 * 60_000
const PAGE_BYTES = 4096
const MAX_ENTRY_BYTES = 4 * 1024 * 1024
const MAX_TOTAL_BYTES = 8 * 1024 * 1024
const MAX_ITEMS = 16
const HANDLE_PATTERN = /^v1\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function fail(code: ResultErrorCode, message: string): never {
  throw new ResultError(code, message)
}
function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}
function captureOrigin(origin: Origin): Origin {
  if (!isObject(origin)) fail('RESULTS_INVALID_ORIGIN', 'result origin must be an object')
  let callId: unknown
  let name: unknown
  let definition: unknown
  try {
    callId = origin.callId
    name = origin.name
    definition = origin.definition
  } catch {
    fail('RESULTS_INVALID_ORIGIN', 'result origin could not be read')
  }
  if (typeof callId !== 'string' || callId.length === 0 ||
      typeof name !== 'string' || name.length === 0 || !isObject(definition)) {
    fail('RESULTS_INVALID_ORIGIN', 'result origin has invalid identity or definition')
  }
  return Object.freeze({ callId, name, definition })
}
function encodeText(value: string): Buffer {
  if (typeof value !== 'string') fail('RESULTS_INVALID_TEXT', 'result text must be a string')
  if (value.length > MAX_ENTRY_BYTES || Buffer.byteLength(value) > MAX_ENTRY_BYTES) {
    fail('RESULTS_TOO_LARGE', 'result exceeds the 4 MiB item limit')
  }
  if (!value.isWellFormed()) fail('RESULTS_INVALID_TEXT', 'text contains an unpaired surrogate')
  return Buffer.from(value, 'utf8')
}
function readClock(now: () => number): number {
  let value: unknown
  try {
    value = now()
  } catch {
    fail('RESULTS_CLOCK', 'result clock unavailable')
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) fail('RESULTS_CLOCK', 'result clock returned an invalid time')
  return value
}
function page(bytes: Buffer, offset: number | undefined): Page {
  const start = offset === undefined ? 0 : offset
  if (!Number.isSafeInteger(start) || start < 0 || start > bytes.length) {
    fail('RESULTS_INVALID_OFFSET', 'result offset is outside the receipt')
  }
  if (start > 0 && start < bytes.length) {
    const lead = bytes[start]
    if (lead === undefined || (lead & 0xc0) === 0x80) {
      fail('RESULTS_INVALID_OFFSET', 'result offset splits a UTF-8 code point')
    }
  }
  let end = Math.min(start + PAGE_BYTES, bytes.length)
  if (end < bytes.length) {
    while (end > start) {
      const next = bytes[end]
      if (next === undefined || (next & 0xc0) !== 0x80) break
      end -= 1
    }
  }
  return Object.freeze({ text: bytes.toString('utf8', start, end), nextOffset: end, done: end === bytes.length })
}

export function sessionResults(
  current: (origin: Origin) => boolean,
  now: () => number = Date.now,
): {
  save(origin: Origin, text: string): string
  read(handle: string, offset?: number): { text: string; nextOffset: number; done: boolean }
  close(): void
} {
  if (typeof current !== 'function' || typeof now !== 'function') {
    fail('RESULTS_CONFIG', 'result authorization and clock must be functions')
  }
  const receipts = new Map<string, Receipt>()
  let bytesUsed = 0
  let closed = false
  const ensureOpen = (): void => { if (closed) fail('RESULTS_CLOSED', 'result session lease is closed') }
  const discard = (handle: string): void => {
    const receipt = receipts.get(handle)
    if (receipt === undefined) return
    receipts.delete(handle)
    bytesUsed -= receipt.bytes.length
  }
  const authorized = (origin: Origin): boolean => {
    try {
      return current(origin) === true
    } catch {
      return false
    }
  }
  const prune = (at: number): void => {
    for (const [handle, receipt] of receipts) {
      if (at >= receipt.expiresAt) discard(handle)
    }
  }

  return Object.freeze({
    save(origin: Origin, text: string): string {
      ensureOpen()
      const identity = captureOrigin(origin)
      const bytes = encodeText(text)
      const allowed = authorized(identity)
      ensureOpen()
      if (!allowed) fail('RESULTS_DENIED', 'result origin is not authorized')
      const at = readClock(now)
      ensureOpen()
      prune(at)
      if (receipts.size >= MAX_ITEMS) fail('RESULTS_CAPACITY', 'result session item limit reached')
      if (bytesUsed + bytes.length > MAX_TOTAL_BYTES) fail('RESULTS_CAPACITY', 'result session byte limit reached')
      let handle: string
      do {
        handle = 'v1.' + randomUUID()
      } while (receipts.has(handle))
      receipts.set(handle, Object.freeze({ origin: identity, bytes, expiresAt: at + TTL_MS }))
      bytesUsed += bytes.length
      return handle
    },
    read(handle: string, offset?: number): Page {
      ensureOpen()
      if (typeof handle !== 'string' || !HANDLE_PATTERN.test(handle)) {
        fail('RESULTS_INVALID_HANDLE', 'result handle is invalid or unsupported')
      }
      const receipt = receipts.get(handle)
      if (receipt === undefined) fail('RESULTS_UNKNOWN_HANDLE', 'result handle is unknown to this session')
      const allowed = authorized(receipt.origin)
      ensureOpen()
      if (!allowed || receipts.get(handle) !== receipt) {
        discard(handle)
        fail('RESULTS_DENIED', 'result origin is no longer authorized')
      }
      const at = readClock(now)
      ensureOpen()
      if (receipts.get(handle) !== receipt) fail('RESULTS_UNKNOWN_HANDLE', 'result handle is no longer active')
      if (at >= receipt.expiresAt) {
        discard(handle)
        fail('RESULTS_EXPIRED', 'result receipt has expired')
      }
      return page(receipt.bytes, offset)
    },
    close(): void {
      if (closed) return
      closed = true
      receipts.clear()
      bytesUsed = 0
    },
  })
}
