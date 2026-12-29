import { mailDirectory } from './work.ts'
import { RECORD_MAX_BYTES } from '@dsh-agent-team/storage'

export type MessageStatus = 'queued' | 'claimed' | 'delivered' | 'failed' | 'unknown'
export type MessageOutcomeStatus = 'delivered' | 'failed' | 'unknown'
export type Message = Readonly<{ id: string, sequence: number, sender: string, recipient: string, body: string, status: MessageStatus, detail: string | null }>
export type SubmitMessage = Readonly<{ id: string, recipient: string, body: string }>
export type MessageOutcome = Readonly<{ id: string, status: MessageOutcomeStatus, detail?: string, claimId: string, fence: number }>
export type MailboxProjection = Readonly<{ messages: readonly Message[], counts: Readonly<Record<MessageStatus, number>> }>
export type MessageEventRow = Readonly<{ subject: string, sequence: number, id: string, type: string, body: Readonly<Record<string, unknown>> }>
export type ClaimRequest = Readonly<{ claimId: string, limit?: number }>
export type ClaimReceipt = Readonly<{ claimId: string, fence: number, messages: readonly Message[] }>
export type ClaimRelease = Readonly<{ claimId: string, fence: number }>
export type MessageBinding = Readonly<{ sessionId: string, instanceId: string, role: 'leader' | 'member', team: string, member: string }>
export type MessageData = Readonly<Record<string, unknown>>
export type MessageRow = Readonly<{ subject: string, revision: number, appliedRevision: number, value: MessageData, pending: MessageData | null }>
export type MessageTransaction = Readonly<{
  get(subject: string): MessageRow | null
  create(subject: string, value: MessageData): MessageRow
  change(expected: MessageRow, value: MessageData, intent: MessageData | null): MessageRow
  binding(sessionId: string): MessageBinding | null
  append(subject: string, id: string, type: string, body: MessageData): MessageEventRow
  events(subject: string, after?: number, limit?: number): readonly MessageEventRow[]
}>
export type MessageRepository = Readonly<{ transaction<T>(operation: (tx: MessageTransaction) => T): T }>
export const MESSAGE_ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'INVALID_INPUT', INVALID_STATE: 'INVALID_STATE', BINDING_MISMATCH: 'BINDING_MISMATCH', TEAM_MISMATCH: 'TEAM_MISMATCH',
  FORBIDDEN: 'FORBIDDEN', MESSAGE_ID_CONFLICT: 'MESSAGE_ID_CONFLICT', MESSAGE_NOT_FOUND: 'MESSAGE_NOT_FOUND', NOT_CLAIMED: 'NOT_CLAIMED',
  OUTCOME_CONFLICT: 'OUTCOME_CONFLICT', OUTSTANDING_OUTCOMES: 'OUTSTANDING_OUTCOMES', LIMIT_REACHED: 'LIMIT_REACHED',
} as const)
export type MessageErrorCode = (typeof MESSAGE_ERROR_CODES)[keyof typeof MESSAGE_ERROR_CODES]
export class MessageError extends Error {
  readonly code: MessageErrorCode
  constructor(code: MessageErrorCode, message: string = code) {
    super(message)
    this.name = 'MessageError'
    this.code = code
  }
}
type Plain = Record<string, unknown>
type StoredMessage = Message & Readonly<{ claim: ClaimMeta | null }>
type ClaimMeta = Readonly<{ id: string, owner: string, fence: number }>
type ClaimRecord = Readonly<{ id: string, owner: string, actor: MessageBinding, fence: number, limit: number, ids: readonly string[] }>
type QueueState = Readonly<{ recipient: string, head: number, messages: readonly StoredMessage[] }>
type MailboxState = Readonly<{ version: 2, team: string, nextSequence: number, nextFence: number, queues: readonly QueueState[], claims: Readonly<Record<string, ClaimRecord>> }>
type ParsedOutcome = Readonly<{ id: string, status: MessageOutcomeStatus, detail: string | null, claimId: string, fence: number }>
const { INVALID_INPUT, INVALID_STATE, BINDING_MISMATCH, TEAM_MISMATCH, FORBIDDEN, MESSAGE_ID_CONFLICT, MESSAGE_NOT_FOUND, NOT_CLAIMED, OUTCOME_CONFLICT, OUTSTANDING_OUTCOMES, LIMIT_REACHED } = MESSAGE_ERROR_CODES
const MAX_SAFE = Number.MAX_SAFE_INTEGER
const MAX_SEQUENCE = MAX_SAFE - 1
const MAX_ID = 512
const MAX_OWNER = 512
const MAX_BODY = 65536
const MAX_DETAIL = 2048
const MAX_BATCH = 100
const MAX_QUERY = 1000
const MAX_EVENTS = 1000
// The mailbox is one storage record. Keep a settled tail for recent history and
// compact below this budget, leaving headroom under the record size limit.
const RECORD_BUDGET = 6 * 1024 * 1024
const RECORD_MARGIN = 4096
const TERMINAL_HISTORY_BYTES = 1024 * 1024
const MESSAGE_KEYS: readonly string[] = ['id', 'sequence', 'sender', 'recipient', 'body', 'status', 'detail']
const STORED_KEYS: readonly string[] = [...MESSAGE_KEYS, 'claim']
const STATE_KEYS: readonly string[] = ['version', 'team', 'nextSequence', 'nextFence', 'queues', 'claims']
const hasOwn = (value: Plain, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key)
function isPlain(value: unknown): value is Plain {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
function exact(value: Plain, required: readonly string[], optional: readonly string[] = []): boolean {
  return required.every((key) => hasOwn(value, key)) && Object.keys(value).every((key) => required.includes(key) || optional.includes(key))
}
function fail(code: MessageErrorCode, message: string): never { throw new MessageError(code, message) }
function str(value: unknown, code: MessageErrorCode, max: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && value.trim().length === 0)) fail(code, 'invalid text')
  return value
}
function int(value: unknown, code: MessageErrorCode, min: number, max = MAX_SAFE): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) fail(code, 'invalid integer')
  return value
}
function check(condition: unknown, message: string): asserts condition { if (!condition) fail(INVALID_STATE, message) }
const isMessageStatus = (value: unknown): value is MessageStatus => value === 'queued' || value === 'claimed' || value === 'delivered' || value === 'failed' || value === 'unknown'
const isTerminal = (status: MessageStatus): boolean => status === 'delivered' || status === 'failed' || status === 'unknown'
function bindingOf(raw: unknown, code: MessageErrorCode): MessageBinding {
  if (!isPlain(raw) || !exact(raw, ['sessionId', 'instanceId', 'role', 'team', 'member'])) fail(code, 'invalid binding')
  const role = raw.role
  if (role !== 'leader' && role !== 'member') fail(code, 'invalid binding role')
  return Object.freeze({ sessionId: str(raw.sessionId, code, MAX_ID), instanceId: str(raw.instanceId, code, MAX_ID), role, team: str(raw.team, code, MAX_ID), member: str(raw.member, code, MAX_ID) })
}
const sameBinding = (left: MessageBinding, right: MessageBinding): boolean => left.sessionId === right.sessionId && left.instanceId === right.instanceId && left.role === right.role && left.team === right.team && left.member === right.member
const claimKey = (binding: MessageBinding, owner: string, id: string): string => JSON.stringify(['claim', binding.instanceId, binding.sessionId, binding.role, binding.team, binding.member, owner, id])
function makeMessage(id: string, sequence: number, sender: string, recipient: string, body: string, status: MessageStatus, detail: string | null): Message {
  return Object.freeze({ id, sequence, sender, recipient, body, status, detail })
}
function messageOf(raw: unknown, code: MessageErrorCode, stored = false): Message {
  if (!isPlain(raw) || !exact(raw, stored ? STORED_KEYS : MESSAGE_KEYS)) fail(code, 'invalid message')
  const { id, sequence, sender, recipient, body, status, detail } = raw
  if (!isMessageStatus(status)) fail(code, 'invalid message status')
  return makeMessage(str(id, code, MAX_ID), int(sequence, code, 1, MAX_SEQUENCE), str(sender, code, MAX_ID), str(recipient, code, MAX_ID), str(body, code, MAX_BODY), status, detail === null ? null : str(detail, code, MAX_DETAIL, true))
}
function claimOf(raw: unknown): ClaimMeta {
  if (!isPlain(raw) || !exact(raw, ['id', 'owner', 'fence'])) fail(INVALID_STATE, 'invalid claim fence')
  return Object.freeze({ id: str(raw.id, INVALID_STATE, MAX_ID), owner: str(raw.owner, INVALID_STATE, MAX_OWNER), fence: int(raw.fence, INVALID_STATE, 1, MAX_SAFE - 1) })
}
function storedOf(raw: unknown): StoredMessage {
  if (!isPlain(raw)) fail(INVALID_STATE, 'invalid stored message')
  const message = messageOf(raw, INVALID_STATE, true)
  const claim = raw.claim === null ? null : claimOf(raw.claim)
  check((message.status === 'queued') === (claim === null), 'invalid message claim status')
  return Object.freeze({ ...message, claim })
}
function outcomeOf(raw: unknown): ParsedOutcome {
  if (!isPlain(raw) || !exact(raw, ['id', 'claimId', 'fence', 'status'], ['detail'])) fail(INVALID_INPUT, 'invalid outcome')
  const status = raw.status
  if (status !== 'delivered' && status !== 'failed' && status !== 'unknown') fail(INVALID_INPUT, 'invalid outcome status')
  const detail = raw.detail === undefined ? null : str(raw.detail, INVALID_INPUT, MAX_DETAIL, true)
  return Object.freeze({ id: str(raw.id, INVALID_INPUT, MAX_ID), claimId: str(raw.claimId, INVALID_INPUT, MAX_ID), fence: int(raw.fence, INVALID_INPUT, 1, MAX_SAFE - 1), status, detail })
}
const publicOf = (message: StoredMessage): Message => makeMessage(message.id, message.sequence, message.sender, message.recipient, message.body, message.status, message.detail)
const emptyState = (team: string): MailboxState => Object.freeze({ version: 2, team, nextSequence: 1, nextFence: 1, queues: Object.freeze([]), claims: Object.freeze({}) })
function locate(queues: readonly QueueState[], id: string): Readonly<{ qi: number, mi: number, message: StoredMessage }> | null {
  for (const [qi, queue] of queues.entries()) {
    const mi = queue.messages.findIndex((message) => message.id === id)
    const message = queue.messages[mi]
    if (message !== undefined) return { qi, mi, message }
  }
  return null
}
function memberQueue(state: MailboxState, member: string): Readonly<{ index: number, queue: QueueState }> | null {
  const index = state.queues.findIndex((queue) => queue.recipient === member)
  const queue = state.queues[index]
  return queue === undefined ? null : { index, queue }
}
function readState(raw: unknown): MailboxState {
  if (!isPlain(raw) || !exact(raw, STATE_KEYS) || raw.version !== 2) fail(INVALID_STATE, 'invalid mailbox state')
  const team = str(raw.team, INVALID_STATE, MAX_ID)
  if (!Array.isArray(raw.queues) || !isPlain(raw.claims)) fail(INVALID_STATE, 'invalid mailbox collections')
  const queues: QueueState[] = []
  const ids = new Set<string>()
  const sequences = new Set<number>()
  const recipients = new Set<string>()
  let maxSequence = 0, maxFence = 0
  for (const rawQueue of raw.queues as readonly unknown[]) {
    if (!isPlain(rawQueue) || !exact(rawQueue, ['recipient', 'head', 'messages']) || !Array.isArray(rawQueue.messages)) fail(INVALID_STATE, 'invalid queue')
    const recipient = str(rawQueue.recipient, INVALID_STATE, MAX_ID)
    check(!recipients.has(recipient), 'duplicate queue recipient')
    recipients.add(recipient)
    const rawMessages = rawQueue.messages as readonly unknown[]
    const head = int(rawQueue.head, INVALID_STATE, 0, rawMessages.length)
    const messages: StoredMessage[] = []
    let previous = 0, tailQueued = false
    for (const [index, item] of rawMessages.entries()) {
      const message = storedOf(item)
      check(message.recipient === recipient && !ids.has(message.id) && !sequences.has(message.sequence) && message.sequence > previous, 'invalid queue order')
      ids.add(message.id)
      sequences.add(message.sequence)
      previous = message.sequence
      maxSequence = Math.max(maxSequence, message.sequence)
      if (message.claim !== null) maxFence = Math.max(maxFence, message.claim.fence)
      if (index < head) check(isTerminal(message.status), 'unsettled message before head')
      else if (message.status === 'queued') tailQueued = true
      else check(!tailQueued, 'non-queued message after queued tail')
      messages.push(message)
    }
    const first = messages[head]
    if (first !== undefined) check(!isTerminal(first.status), 'terminal message at queue head')
    queues.push(Object.freeze({ recipient, head, messages: Object.freeze(messages) }))
  }
  const covered = new Set<string>()
  const claims: Record<string, ClaimRecord> = {}
  for (const key of Object.keys(raw.claims)) {
    const item = raw.claims[key]
    if (!isPlain(item) || !exact(item, ['id', 'owner', 'actor', 'fence', 'limit', 'ids']) || !Array.isArray(item.ids)) fail(INVALID_STATE, 'invalid claim receipt')
    const id = str(item.id, INVALID_STATE, MAX_ID), owner = str(item.owner, INVALID_STATE, MAX_OWNER)
    const actor = bindingOf(item.actor, INVALID_STATE)
    const fence = int(item.fence, INVALID_STATE, 1, MAX_SAFE - 1), limit = int(item.limit, INVALID_STATE, 1, MAX_BATCH)
    check(actor.team === team && key === claimKey(actor, owner, id), 'invalid claim receipt key')
    check(item.ids.length <= limit, 'invalid claim receipt size')
    const claimIds: string[] = [], seen = new Set<string>()
    for (const rawId of item.ids as readonly unknown[]) {
      const messageId = str(rawId, INVALID_STATE, MAX_ID)
      check(!seen.has(messageId), 'duplicate claim message')
      seen.add(messageId)
      const found = locate(queues, messageId)
      check(found !== null && found.message.claim !== null && found.message.claim.id === id && found.message.claim.owner === owner && found.message.claim.fence === fence, 'claim receipt mismatch')
      check(found.message.recipient === actor.member && !covered.has(messageId), 'invalid claim recipient')
      covered.add(messageId)
      claimIds.push(messageId)
    }
    claims[key] = Object.freeze({ id, owner, actor, fence, limit, ids: Object.freeze(claimIds) })
    maxFence = Math.max(maxFence, fence)
  }
  for (const queue of queues) for (const message of queue.messages) {
    if (message.claim !== null) check(covered.has(message.id), 'missing claim receipt')
  }
  const nextSequence = int(raw.nextSequence, INVALID_STATE, 1, MAX_SAFE), nextFence = int(raw.nextFence, INVALID_STATE, 1, MAX_SAFE)
  check(nextSequence === maxSequence + 1, 'invalid next sequence')
  check(nextFence === maxFence + 1, 'invalid next fence')
  return Object.freeze({ version: 2, team, nextSequence, nextFence, queues: Object.freeze(queues), claims: Object.freeze(claims) })
}
function stateWith(state: MailboxState, queues = state.queues, claims = state.claims, nextSequence = state.nextSequence, nextFence = state.nextFence): MailboxState {
  return Object.freeze({ version: 2, team: state.team, nextSequence, nextFence, queues, claims })
}
function changeQueue(state: MailboxState, qi: number, queue: QueueState, claims = state.claims, nextSequence = state.nextSequence, nextFence = state.nextFence): MailboxState {
  const queues = state.queues.slice()
  queues[qi] = queue
  return stateWith(state, Object.freeze(queues), claims, nextSequence, nextFence)
}
const withQueue = (queue: QueueState, messages: readonly StoredMessage[], head: number): QueueState => Object.freeze({ recipient: queue.recipient, head, messages: Object.freeze(messages) })
function advanceHead(queue: QueueState, messages: readonly StoredMessage[]): number {
  let head = queue.head
  while (head < messages.length && isTerminal(messages[head]?.status ?? 'queued')) head += 1
  return head
}
function load(tx: MessageTransaction, subject: string, team: string): { row: MessageRow | null, state: MailboxState | null } {
  const row = tx.get(subject)
  if (row === null) return { row: null, state: null }
  if (row.subject !== subject || row.pending !== null || row.appliedRevision !== row.revision || !Number.isSafeInteger(row.revision) || row.revision < 1 || !isPlain(row.value)) fail(INVALID_STATE, 'invalid mailbox row')
  const state = readState(row.value)
  if (state.team !== team) fail(TEAM_MISMATCH, 'mailbox belongs to another team')
  return { row, state }
}
const encodedBytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), 'utf8')
// Compaction keeps every queued/claimed message and a bounded tail of settled
// history. Claim receipts stay as they are: their ids shrink to the retained
// messages and an emptied receipt keeps the fence high-water mark intact.
function compactState(state: MailboxState): MailboxState {
  let changed = false
  const queues = state.queues.map((queue) => {
    const terminal = queue.head
    if (terminal === 0) return queue
    // Keep the newest settled messages up to a bounded history budget, always
    // at least one so the mailbox sequence high-water mark survives.
    let keep = 0, bytes = 0
    for (let index = terminal - 1; index >= 0; index -= 1) {
      const message = queue.messages[index]
      if (message === undefined) break
      const size = encodedBytes(message)
      if (keep > 0 && bytes + size > TERMINAL_HISTORY_BYTES) break
      bytes += size
      keep += 1
    }
    if (keep === terminal) return queue
    changed = true
    const retained = queue.messages.slice(terminal - keep, terminal)
    const tail = queue.messages.slice(terminal)
    return Object.freeze({ recipient: queue.recipient, head: keep, messages: Object.freeze(retained.concat(tail)) })
  })
  const ids = new Set<string>()
  for (const queue of queues) for (const message of queue.messages) ids.add(message.id)
  const claims: Record<string, ClaimRecord> = {}
  for (const [key, record] of Object.entries(state.claims)) {
    if (record.ids.every((id) => ids.has(id))) { claims[key] = record; continue }
    changed = true
    claims[key] = Object.freeze({ ...record, ids: Object.freeze(record.ids.filter((id) => ids.has(id))) })
  }
  if (!changed) return state
  return Object.freeze({
    version: 2, team: state.team, nextSequence: state.nextSequence, nextFence: state.nextFence,
    queues: Object.freeze(queues), claims: Object.freeze(claims),
  })
}
function fit(subject: string, state: MailboxState): MailboxState {
  const size = encodedBytes(state)
  if (size <= RECORD_BUDGET) return state
  const compacted = compactState(state)
  if (compacted === state) {
    if (size > RECORD_MAX_BYTES - RECORD_MARGIN)
      fail(LIMIT_REACHED, 'mailbox record size limit reached: ' + subject)
    return state
  }
  readState(compacted)
  if (encodedBytes(compacted) > RECORD_MAX_BYTES - RECORD_MARGIN)
    fail(LIMIT_REACHED, 'mailbox record size limit reached: ' + subject)
  return compacted
}
function save(tx: MessageTransaction, subject: string, row: MessageRow | null, state: MailboxState): void {
  const next = fit(subject, state)
  if (row === null) tx.create(subject, next)
  else tx.change(row, next, null)
}
function messagesByIds(state: MailboxState, ids: readonly string[]): readonly Message[] {
  return Object.freeze(ids.map((id) => {
    const found = locate(state.queues, id)
    if (found === null) fail(INVALID_STATE, 'claim receipt message missing')
    return publicOf(found.message)
  }))
}
const receiptOf = (record: ClaimRecord, state: MailboxState): ClaimReceipt => Object.freeze({ claimId: record.id, fence: record.fence, messages: messagesByIds(state, record.ids) })
function claimBatch(queue: QueueState, claimId: string, owner: string, fence: number, limit: number): Readonly<{ queue: QueueState, claimed: readonly StoredMessage[] }> | null {
  const first = queue.messages[queue.head]
  if (first === undefined) return null
  if (first.status === 'claimed') fail(OUTSTANDING_OUTCOMES, 'outcomes required before next batch')
  if (first.status !== 'queued') fail(INVALID_STATE, 'invalid queue head')
  const messages = queue.messages.slice()
  const claimed: StoredMessage[] = []
  let position = queue.head
  while (position < messages.length && claimed.length < limit) {
    const current = messages[position]
    if (current === undefined || current.status !== 'queued') fail(INVALID_STATE, 'invalid queue order')
    const updated: StoredMessage = Object.freeze({ ...current, status: 'claimed', detail: null, claim: Object.freeze({ id: claimId, owner, fence }) })
    messages[position] = updated
    claimed.push(updated)
    position += 1
  }
  return { queue: withQueue(queue, messages, queue.head), claimed: Object.freeze(claimed) }
}
function finishOutcome(current: StoredMessage | undefined, outcome: ParsedOutcome, owner: string): Readonly<{ message: StoredMessage, changed: boolean }> {
  if (current === undefined) fail(INVALID_STATE, 'message not found')
  if (current.status === 'queued') fail(NOT_CLAIMED, 'message is not claimed')
  const meta = current.claim
  if (meta === null) fail(INVALID_STATE, 'missing claim fence')
  if (meta.owner !== owner) fail(NOT_CLAIMED, 'claim is not owned by this session generation')
  if (meta.id !== outcome.claimId || meta.fence !== outcome.fence) fail(OUTCOME_CONFLICT, 'claim fence mismatch')
  if (current.status === 'claimed') return { message: Object.freeze({ ...current, status: outcome.status, detail: outcome.detail }), changed: true }
  if (current.status !== outcome.status || current.detail !== outcome.detail) fail(OUTCOME_CONFLICT, 'outcome conflict')
  return { message: current, changed: false }
}
function appendOutcomeEvents(tx: MessageTransaction, subject: string, messages: readonly StoredMessage[]): void {
  for (const message of messages) {
    const meta = message.claim
    if (meta === null) fail(INVALID_STATE, 'missing claim fence')
    tx.append(subject, `message:${message.id}:outcome`, 'message.outcome', Object.freeze({ id: message.id, sequence: message.sequence, status: message.status, detail: message.detail, claimId: meta.id, fence: meta.fence }))
  }
}
function recoverQueue(queue: QueueState, claims: Readonly<Record<string, ClaimRecord>>, binding: MessageBinding, evidence: string): Readonly<{ queue: QueueState, changed: readonly StoredMessage[] }> {
  const messages = queue.messages.slice()
  const changed: StoredMessage[] = []
  let position = queue.head
  while (position < messages.length) {
    const current = messages[position]
    if (current === undefined) fail(INVALID_STATE, 'missing queued message')
    const meta = current.claim
    if (current.status === 'queued') break
    if (current.status === 'claimed' && meta !== null && meta.owner === evidence) {
      const record = claims[claimKey(binding, evidence, meta.id)]
      if (record === undefined || record.id !== meta.id || record.fence !== meta.fence || !record.ids.includes(current.id)) fail(INVALID_STATE, 'claim receipt missing')
      const updated: StoredMessage = Object.freeze({ ...current, status: 'unknown', detail: 'interrupted' })
      messages[position] = updated
      changed.push(updated)
    }
    position += 1
  }
  if (changed.length === 0) return { queue, changed: Object.freeze([]) }
  return { queue: withQueue(queue, messages, advanceHead(queue, messages)), changed: Object.freeze(changed) }
}
function submitMessage(tx: MessageTransaction, subject: string, binding: MessageBinding, input: SubmitMessage, directory: ReadonlySet<string>): Message {
  if (!isPlain(input) || !exact(input, ['id', 'recipient', 'body'])) fail(INVALID_INPUT, 'invalid message')
  const id = str(input.id, INVALID_INPUT, MAX_ID)
  const recipient = str(input.recipient, INVALID_INPUT, MAX_ID)
  const body = str(input.body, INVALID_INPUT, MAX_BODY)
  const loaded = load(tx, subject, binding.team), state = loaded.state ?? emptyState(binding.team)
  const prior = locate(state.queues, id)
  if (prior !== null) {
    const existing = publicOf(prior.message)
    if (existing.sender !== binding.member || existing.recipient !== recipient || existing.body !== body) fail(MESSAGE_ID_CONFLICT, 'message id conflict')
    return existing
  }
  if (!directory.has(recipient)) fail(FORBIDDEN, 'recipient is not a team member')
  if (state.nextSequence > MAX_SEQUENCE) fail(LIMIT_REACHED, 'message sequence exhausted')
  const sequence = state.nextSequence
  const message: StoredMessage = Object.freeze({ id, sequence, sender: binding.member, recipient, body, status: 'queued', detail: null, claim: null })
  let index = state.queues.findIndex((queue) => queue.recipient === recipient)
  let queue = state.queues[index]
  if (queue === undefined) {
    index = state.queues.length
    queue = Object.freeze({ recipient, head: 0, messages: Object.freeze([message]) })
  } else {
    queue = withQueue(queue, queue.messages.concat(message), queue.head)
  }
  const next = changeQueue(state, index, queue, state.claims, sequence + 1, state.nextFence)
  save(tx, subject, loaded.row, next)
  tx.append(subject, `message:${id}:submitted`, 'message.submitted', Object.freeze({ id, sequence, sender: binding.member, recipient }))
  return publicOf(message)
}
function claimMessages(tx: MessageTransaction, subject: string, binding: MessageBinding, owner: string, input: ClaimRequest): ClaimReceipt {
  if (!isPlain(input) || !exact(input, ['claimId'], ['limit'])) fail(INVALID_INPUT, 'invalid claim')
  const claimId = str(input.claimId, INVALID_INPUT, MAX_ID)
  const limit = input.limit === undefined ? 1 : int(input.limit, INVALID_INPUT, 1, MAX_BATCH)
  const loaded = load(tx, subject, binding.team), state = loaded.state ?? emptyState(binding.team)
  const key = claimKey(binding, owner, claimId)
  if (hasOwn(state.claims, key)) {
    const existing = state.claims[key]
    if (existing === undefined) fail(INVALID_STATE, 'claim receipt missing')
    if (existing.limit !== limit) fail(MESSAGE_ID_CONFLICT, 'claim id conflict')
    return receiptOf(existing, state)
  }
  if (state.nextFence >= MAX_SAFE) fail(LIMIT_REACHED, 'claim fence exhausted')
  const fence = state.nextFence
  const target = memberQueue(state, binding.member)
  const batch = target === null ? null : claimBatch(target.queue, claimId, owner, fence, limit)
  const ids = batch === null ? [] : batch.claimed.map((message) => message.id)
  const record: ClaimRecord = Object.freeze({ id: claimId, owner, actor: binding, fence, limit, ids: Object.freeze(ids) })
  const claims = Object.freeze({ ...state.claims, [key]: record })
  const next = batch !== null && target !== null
    ? changeQueue(state, target.index, batch.queue, claims, state.nextSequence, fence + 1)
    : stateWith(state, state.queues, claims, state.nextSequence, fence + 1)
  save(tx, subject, loaded.row, next)
  if (batch !== null) for (const message of batch.claimed) tx.append(subject, `message:${message.id}:claimed:${fence}`, 'message.claimed', Object.freeze({ id: message.id, sequence: message.sequence, recipient: message.recipient, claimId, fence }))
  return receiptOf(record, next)
}
// A delivery that was never handed to the host may return its claimed batch to
// the queue. The claim record stays as an empty tombstone: its fence is a
// one-way high-water mark, so a delayed outcome can never confirm a later
// claim that reused the same fence. Already submitted messages are never here.
function releaseMessages(tx: MessageTransaction, subject: string, binding: MessageBinding, owner: string, input: ClaimRelease): readonly Message[] {
  if (!isPlain(input) || !exact(input, ['claimId', 'fence'])) fail(INVALID_INPUT, 'invalid claim release')
  const claimId = str(input.claimId, INVALID_INPUT, MAX_ID)
  const fence = int(input.fence, INVALID_INPUT, 1, MAX_SAFE - 1)
  const loaded = load(tx, subject, binding.team)
  if (loaded.state === null) return Object.freeze([])
  const state = loaded.state
  const key = claimKey(binding, owner, claimId)
  const record = state.claims[key]
  if (record === undefined) return Object.freeze([])
  if (record.fence !== fence) fail(OUTCOME_CONFLICT, 'claim fence mismatch')
  if (record.ids.length === 0) return Object.freeze([])
  const target = memberQueue(state, binding.member)
  if (target === null) fail(MESSAGE_NOT_FOUND, 'message not found')
  const messages = target.queue.messages.slice()
  const released: StoredMessage[] = []
  for (const messageId of record.ids) {
    const found = locate(state.queues, messageId)
    if (found === null || found.qi !== target.index) fail(INVALID_STATE, 'claim receipt message missing')
    const current = messages[found.mi]
    if (current === undefined) fail(INVALID_STATE, 'claim receipt message missing')
    const meta = current.claim
    if (
      current.status !== 'claimed' || meta === null || meta.id !== claimId ||
      meta.owner !== owner || meta.fence !== fence
    ) fail(OUTCOME_CONFLICT, 'claim cannot be released')
    const updated: StoredMessage = Object.freeze({ ...current, status: 'queued', detail: null, claim: null })
    messages[found.mi] = updated
    released.push(updated)
  }
  const claims = Object.freeze({
    ...state.claims,
    [key]: Object.freeze({ ...record, ids: Object.freeze([]) }),
  })
  const next = changeQueue(
    state,
    target.index,
    withQueue(target.queue, messages, target.queue.head),
    claims,
  )
  save(tx, subject, loaded.row, next)
  for (const message of released) {
    tx.append(subject, `message:${message.id}:released:${fence}`, 'message.released', Object.freeze({
      id: message.id, sequence: message.sequence, recipient: message.recipient, claimId, fence,
    }))
  }
  return Object.freeze(released.map(publicOf))
}
function applyOutcomes(tx: MessageTransaction, subject: string, binding: MessageBinding, owner: string, input: readonly MessageOutcome[]): readonly Message[] {
  if (!Array.isArray(input) || input.length > MAX_BATCH) fail(INVALID_INPUT, 'invalid outcomes')
  const outcomes = input.map(outcomeOf)
  if (outcomes.length === 0) return Object.freeze([])
  const loaded = load(tx, subject, binding.team)
  if (loaded.state === null) fail(MESSAGE_NOT_FOUND, 'message not found')
  const state = loaded.state
  const target = memberQueue(state, binding.member)
  if (target === null) fail(MESSAGE_NOT_FOUND, 'message not found')
  const messages = target.queue.messages.slice()
  const changed: StoredMessage[] = [], receipts: Message[] = []
  for (const outcome of outcomes) {
    const found = locate(state.queues, outcome.id)
    if (found === null || found.qi !== target.index) fail(MESSAGE_NOT_FOUND, 'message not found')
    const applied = finishOutcome(messages[found.mi], outcome, owner)
    messages[found.mi] = applied.message
    receipts.push(publicOf(applied.message))
    if (applied.changed) changed.push(applied.message)
  }
  if (changed.length > 0) {
    const next = changeQueue(state, target.index, withQueue(target.queue, messages, advanceHead(target.queue, messages)))
    save(tx, subject, loaded.row, next)
    appendOutcomeEvents(tx, subject, changed)
  }
  return Object.freeze(receipts)
}
function recoverMessages(tx: MessageTransaction, subject: string, binding: MessageBinding, previous: string | undefined): readonly Message[] {
  if (previous === undefined) return Object.freeze([])
  const loaded = load(tx, subject, binding.team)
  if (loaded.state === null) return Object.freeze([])
  const state = loaded.state
  const target = memberQueue(state, binding.member)
  if (target === null) return Object.freeze([])
  const recovered = recoverQueue(target.queue, state.claims, binding, previous)
  if (recovered.changed.length === 0) return Object.freeze([])
  const next = changeQueue(state, target.index, recovered.queue)
  save(tx, subject, loaded.row, next)
  appendOutcomeEvents(tx, subject, recovered.changed)
  return Object.freeze(recovered.changed.map(publicOf))
}
function queryMessages(tx: MessageTransaction, subject: string, binding: MessageBinding, input: Readonly<{ recipient?: string, afterSequence?: number, limit?: number }> | undefined): MailboxProjection {
  let recipient = binding.member, after = 0, limit = 200
  if (input !== undefined) {
    if (!isPlain(input) || !exact(input, [], ['recipient', 'afterSequence', 'limit'])) fail(INVALID_INPUT, 'invalid query')
    if (input.recipient !== undefined) recipient = str(input.recipient, INVALID_INPUT, MAX_ID)
    if (input.afterSequence !== undefined) after = int(input.afterSequence, INVALID_INPUT, 0, MAX_SAFE)
    if (input.limit !== undefined) limit = int(input.limit, INVALID_INPUT, 1, MAX_QUERY)
  }
  if (recipient !== binding.member && binding.role !== 'leader') fail(FORBIDDEN, 'cannot read another recipient')
  const loaded = load(tx, subject, binding.team)
  if (loaded.state === null) return projectMessages([], after, limit)
  const queue = loaded.state.queues.find((item) => item.recipient === recipient)
  return queue === undefined ? projectMessages([], after, limit) : projectMessages(queue.messages.map(publicOf), after, limit)
}
function readEvents(tx: MessageTransaction, subject: string, binding: MessageBinding, after: number | undefined, limit: number | undefined): readonly MessageEventRow[] {
  if (binding.role !== 'leader') fail(FORBIDDEN, 'event access requires team leader')
  const cursor = after === undefined ? 0 : int(after, INVALID_INPUT, 0, MAX_SAFE)
  const size = limit === undefined ? 100 : int(limit, INVALID_INPUT, 1, MAX_EVENTS)
  const loaded = load(tx, subject, binding.team)
  if (loaded.state === null) return Object.freeze([])
  return Object.freeze(tx.events(subject, cursor, size).map((event) => Object.freeze({ subject: event.subject, sequence: event.sequence, id: event.id, type: event.type, body: Object.freeze({ ...event.body }) })))
}
export function projectMessages(messages: readonly Message[], afterSequence = 0, limit?: number): MailboxProjection {
  if (!Array.isArray(messages)) fail(INVALID_INPUT, 'invalid messages')
  const after = int(afterSequence, INVALID_INPUT, 0, MAX_SAFE)
  const max = limit === undefined ? messages.length : int(limit, INVALID_INPUT, 0, MAX_SAFE)
  const counts: Record<MessageStatus, number> = { queued: 0, claimed: 0, delivered: 0, failed: 0, unknown: 0 }
  const selected: Message[] = []
  for (const raw of messages) {
    const message = messageOf(raw, INVALID_INPUT)
    counts[message.status] += 1
    if (message.sequence > after && selected.length < max) selected.push(message)
  }
  return Object.freeze({ messages: Object.freeze(selected), counts: Object.freeze(counts) })
}
export function createMessages(repository: MessageRepository, options: Readonly<{ subject: string, binding: MessageBinding, owner: string, current: () => boolean, generation?: number, interruptedOwner?: string }>) {
  if (repository === null || (typeof repository !== 'object' && typeof repository !== 'function') || typeof repository.transaction !== 'function') fail(INVALID_INPUT, 'invalid repository')
  if (!isPlain(options) || !exact(options, ['subject', 'binding', 'owner', 'current'], ['interruptedOwner', 'generation'])) fail(INVALID_INPUT, 'invalid message options')
  const subject = str(options.subject, INVALID_INPUT, MAX_ID)
  const injected = bindingOf(options.binding, INVALID_INPUT)
  const owner = str(options.owner, INVALID_INPUT, MAX_OWNER)
  const active = options.current
  const generation = options.generation
  if (typeof active !== 'function') fail(INVALID_INPUT, 'missing activation')
  const previous = options.interruptedOwner === undefined ? undefined : str(options.interruptedOwner, INVALID_INPUT, MAX_OWNER)
  if (previous === owner) fail(INVALID_INPUT, 'cannot interrupt this activation')
  if (subject === injected.sessionId) fail(INVALID_INPUT, 'subject must not be a session id')
  const verify = (tx: MessageTransaction): ReadonlySet<string> => {
    if (active() !== true) fail(BINDING_MISMATCH, 'activation ended')
    const actual = tx.binding(injected.sessionId)
    if (actual === null) fail(BINDING_MISMATCH, 'session binding is not active')
    const checked = bindingOf(actual, INVALID_STATE)
    if (!sameBinding(checked, injected)) fail(BINDING_MISMATCH, 'session binding changed')
    try { return mailDirectory(tx, checked, generation) } catch { return fail(BINDING_MISMATCH, 'stale message authority') }
  }
  const run = <T>(action: (tx: MessageTransaction, binding: MessageBinding, directory: ReadonlySet<string>) => T): T => repository.transaction((tx) => action(tx, injected, verify(tx)))
  const submit = (input: SubmitMessage): Message => run((tx, binding, directory) => submitMessage(tx, subject, binding, input, directory))
  const claim = (input: ClaimRequest): ClaimReceipt => run((tx, binding) => claimMessages(tx, subject, binding, owner, input))
  const release = (input: ClaimRelease): readonly Message[] => run((tx, binding) => releaseMessages(tx, subject, binding, owner, input))
  const recordOutcomes = (input: readonly MessageOutcome[]): readonly Message[] => run((tx, binding) => applyOutcomes(tx, subject, binding, owner, input))
  const recoverUnknown = (...args: readonly never[]): readonly Message[] => repository.transaction((tx) => {
    if (args.length) fail(INVALID_INPUT, 'recovery accepts no user input')
    verify(tx)
    return recoverMessages(tx, subject, injected, previous)
  })
  const query = (input?: Readonly<{ recipient?: string, afterSequence?: number, limit?: number }>): MailboxProjection => run((tx, binding) => queryMessages(tx, subject, binding, input))
  const events = (after?: number, limit?: number): readonly MessageEventRow[] => run((tx, binding) => readEvents(tx, subject, binding, after, limit))
  return Object.freeze({ submit, claim, release, recordOutcomes, recoverUnknown, query, events })
}
export type MessageService = ReturnType<typeof createMessages>
