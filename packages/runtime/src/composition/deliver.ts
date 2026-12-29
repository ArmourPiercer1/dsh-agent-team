import { randomUUID } from 'node:crypto'
import { MessageError } from '@dsh-agent-team/runtime/application/messages'
import type { ClaimReceipt, Message, MessageOutcome, MessageService } from '@dsh-agent-team/runtime/application/messages'

export type HostRefusalCode = 'busy' | 'offline' | 'canceled'
export type HostReceiptStatus = HostRefusalCode | 'delivered' | 'failed' | 'unknown'
export type HostReceipt = Readonly<{ id: string; status: HostReceiptStatus; detail?: string }>
export type HostRefusal = Readonly<{ refused: HostRefusalCode; detail?: string }>
export type HostSendResult = readonly HostReceipt[] | HostRefusal | null | undefined
export type HostSend = (batch: readonly Message[], signal: AbortSignal) => HostSendResult | Promise<HostSendResult>
export type DeliveryHost = HostSend | Readonly<{ send: HostSend }>
export type DeliveryOptions = Readonly<{
  claimId?: string; limit?: number; signal?: AbortSignal
  // A host refusal proves the batch was never submitted. The caller may
  // return it to the queue for a later delivery instead of failing it.
  releaseUncommitted?: boolean
}>
export type DeliveryStatus = 'recorded' | 'empty' | 'busy' | 'canceled' | 'released' | 'requeued' | 'stale'
export type DeliveryReport = Readonly<{ status: DeliveryStatus; claimId: string | null; outcomes: readonly MessageOutcome[] }>
export interface MessageDelivery {
  deliver(options?: DeliveryOptions): Promise<DeliveryReport>
  release(): void
}

type ParsedRefusal = Readonly<{ code: HostRefusalCode; detail: string }>
type ParsedReceipt = Readonly<{ id: string; status: HostReceiptStatus; detail: string | undefined }>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function isRefusal(value: unknown): value is HostRefusalCode {
  return value === 'busy' || value === 'offline' || value === 'canceled'
}
function isReceiptStatus(value: unknown): value is HostReceiptStatus {
  return value === 'delivered' || value === 'failed' || value === 'unknown' || isRefusal(value)
}
function clipped(value: string): string {
  return value.length <= 2048 ? value : value.slice(0, 2048)
}
function textOf(value: unknown, fallback: string): string {
  return typeof value === 'string' ? clipped(value) : fallback
}
function parseRefusal(raw: Record<string, unknown>): ParsedRefusal | null {
  if (!Object.hasOwn(raw, 'refused')) return null
  const refused = raw.refused
  const detail = raw.detail
  if (!isRefusal(refused) || (detail !== undefined && typeof detail !== 'string')) return null
  if (!Object.keys(raw).every((key) => key === 'refused' || key === 'detail')) return null
  return { code: refused, detail: textOf(detail, refused) }
}
function parseReceipt(raw: unknown): ParsedReceipt | null {
  if (!isRecord(raw) || !Object.hasOwn(raw, 'id') || !Object.hasOwn(raw, 'status')) return null
  const { id, status, detail } = raw
  if (typeof id !== 'string' || id.length === 0 || !isReceiptStatus(status)) return null
  if (detail !== undefined && typeof detail !== 'string') return null
  if (!Object.keys(raw).every((key) => key === 'id' || key === 'status' || key === 'detail')) return null
  return { id, status, detail: detail === undefined ? undefined : clipped(detail) }
}
function makeOutcome(id: string, status: MessageOutcome['status'], detail: string | undefined, claim: ClaimReceipt): MessageOutcome {
  if (detail === undefined) return Object.freeze({ id, status, claimId: claim.claimId, fence: claim.fence })
  return Object.freeze({ id, status, detail, claimId: claim.claimId, fence: claim.fence })
}
function unknownAll(messages: readonly Message[], detail: string, claim: ClaimReceipt): readonly MessageOutcome[] {
  return Object.freeze(messages.map((message) => makeOutcome(message.id, 'unknown', detail, claim)))
}
function receiptOutcome(id: string, receipt: ParsedReceipt, claim: ClaimReceipt): MessageOutcome {
  if (receipt.status === 'delivered') return makeOutcome(id, 'delivered', receipt.detail, claim)
  if (receipt.status === 'unknown') return makeOutcome(id, 'unknown', receipt.detail, claim)
  const detail = receipt.detail ?? (receipt.status === 'failed' ? 'failed' : receipt.status)
  return makeOutcome(id, 'failed', detail, claim)
}
function normalize(reply: HostSendResult, claim: ClaimReceipt): readonly MessageOutcome[] {
  const messages = claim.messages
  if (Array.isArray(reply)) {
    const expected = new Set(messages.map((message) => message.id))
    const seen = new Map<string, ParsedReceipt>()
    const items: readonly unknown[] = reply
    for (const raw of items) {
      const parsed = parseReceipt(raw)
      if (parsed === null || !expected.has(parsed.id) || seen.has(parsed.id)) return unknownAll(messages, 'invalid-receipt', claim)
      seen.set(parsed.id, parsed)
    }
    return Object.freeze(messages.map((message) => {
      const receipt = seen.get(message.id)
      return receipt === undefined
        ? makeOutcome(message.id, 'unknown', 'missing-receipt', claim)
        : receiptOutcome(message.id, receipt, claim)
    }))
  }
  if (reply === null || reply === undefined) return unknownAll(messages, 'missing-receipt', claim)
  if (!isRecord(reply)) return unknownAll(messages, 'invalid-receipt', claim)
  const refusal = parseRefusal(reply)
  if (refusal === null) return unknownAll(messages, 'invalid-receipt', claim)
  return Object.freeze(messages.map((message) => makeOutcome(message.id, 'failed', refusal.detail, claim)))
}
function thrownOutcomes(error: unknown, signal: AbortSignal, claim: ClaimReceipt): readonly MessageOutcome[] {
  if (signal.aborted) return unknownAll(claim.messages, 'canceled', claim)
  if (isRecord(error)) {
    let code: unknown
    let detail: unknown
    try {
      code = error.code ?? error.status
      detail = error.detail
    } catch {
      code = undefined
    }
    if (isRefusal(code)) {
      const text = textOf(detail, code)
      return Object.freeze(claim.messages.map((message) => makeOutcome(message.id, 'failed', text, claim)))
    }
  }
  return unknownAll(claim.messages, 'send-error', claim)
}
function thrownRefusal(error: unknown, signal: AbortSignal): HostRefusalCode | null {
  if (signal.aborted || !isRecord(error)) return null
  try {
    const code = error.code ?? error.status
    return isRefusal(code) ? code : null
  } catch {
    return null
  }
}
function report(status: DeliveryStatus, claimId: string | null, outcomes: readonly MessageOutcome[] = []): DeliveryReport {
  return Object.freeze({ status, claimId, outcomes: Object.freeze(outcomes.slice()) })
}

export function createMessageDelivery(service: MessageService, target: DeliveryHost): MessageDelivery {
  if (typeof target !== 'function' && (!isRecord(target) || typeof target.send !== 'function')) throw new TypeError('invalid delivery host')
  const send: HostSend = typeof target === 'function' ? target : (batch, signal) => target.send(batch, signal)
  let active: AbortController | null = null
  let released = false
  const release = (): void => {
    if (released) return
    released = true
    active?.abort()
  }
  const commit = (claim: ClaimReceipt, outcomes: readonly MessageOutcome[]): DeliveryReport => {
    if (released) return report('released', claim.claimId)
    try {
      service.recordOutcomes(outcomes)
    } catch (error) {
      if (error instanceof MessageError && error.code === 'BINDING_MISMATCH') return report('stale', claim.claimId)
      throw error
    }
    return report('recorded', claim.claimId, outcomes)
  }
  const requeue = (claim: ClaimReceipt): DeliveryReport => {
    if (released) return report('released', claim.claimId)
    try {
      service.release({ claimId: claim.claimId, fence: claim.fence })
    } catch (error) {
      if (error instanceof MessageError && error.code === 'BINDING_MISMATCH') return report('stale', claim.claimId)
      throw error
    }
    return report('requeued', claim.claimId)
  }
  const deliver = async (options: DeliveryOptions = {}): Promise<DeliveryReport> => {
    if (released) return report('released', null)
    if (active !== null) return report('busy', null)
    const caller = options.signal
    if (caller?.aborted) return report('canceled', null)
    const flight = new AbortController()
    active = flight
    const signal = caller === undefined ? flight.signal : AbortSignal.any([flight.signal, caller])
    try {
      const claimId = options.claimId ?? `delivery-${randomUUID()}`
      const claim = service.claim({ claimId, limit: options.limit ?? 100 })
      if (claim.messages.length === 0) return report('empty', claim.claimId)
      let reply: HostSendResult
      try {
        reply = await send(claim.messages, signal)
      } catch (error) {
        if (released) return report('released', claim.claimId)
        if (options.releaseUncommitted === true && thrownRefusal(error, signal) !== null) return requeue(claim)
        return commit(claim, thrownOutcomes(error, signal, claim))
      }
      if (released) return report('released', claim.claimId)
      if (caller?.aborted) return commit(claim, unknownAll(claim.messages, 'canceled', claim))
      if (options.releaseUncommitted === true) {
        const refusal = isRecord(reply) ? parseRefusal(reply) : null
        if (refusal !== null) return requeue(claim)
      }
      let outcomes: readonly MessageOutcome[]
      try {
        outcomes = normalize(reply, claim)
      } catch {
        outcomes = unknownAll(claim.messages, 'invalid-receipt', claim)
      }
      return commit(claim, outcomes)
    } finally {
      active = null
    }
  }
  return Object.freeze({ deliver, release })
}

export async function deliverMessages(
  service: MessageService,
  host: DeliveryHost,
  options: DeliveryOptions = {},
): Promise<DeliveryReport> {
  const delivery = createMessageDelivery(service, host)
  try {
    return await delivery.deliver(options)
  } finally {
    delivery.release()
  }
}

export { deliverMessages as deliver }
