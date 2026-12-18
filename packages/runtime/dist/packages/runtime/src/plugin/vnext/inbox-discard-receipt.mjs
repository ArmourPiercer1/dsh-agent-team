/**
 * issue #871 (facet 3) — the DISCARD RECEIPT for relay input queued behind a
 * turn that never ends.
 *
 * WHAT WAS BROKEN. `team_send_message` answers `delivered` at inbox
 * ACCEPTANCE. An input accepted while the recipient's turn is open joins the
 * recipient's `next-turn` queue (the landing says so — `queuedBehindOpenTurn`).
 * When the member is then disposed/archived, upstream cancels the queued
 * entries and durably logs `agent/inbox/spliced` with
 * `{start, removedCount, inserted: [], outcome: 'canceled'}` — and the SENDER
 * heard NOTHING. The issue's exact shape: three dropped entries, zero
 * receipts.
 *
 * WHAT THIS MODULE DOES. It keeps the minimal per-input correlation the
 * production glue already has at acceptance — the upstream message identity
 * (`MessageId` of the very `UserMessage` it spliced) plus the durable identity
 * of the send (requestToken / sender ref / recipient / deliveryMode) — and,
 * at residency teardown, turns every STILL-PENDING such input into a
 * structured receipt:
 *
 *     {requestToken, recipientInstanceId, deliveryMode, inboxTarget,
 *      start, removedCount, outcome: 'canceled', queuedAt}
 *
 * and renders it as ONE model-visible notice for the sender
 * ({@link formatInboxDiscardedNotice}), leading with the stable envelope
 * `[team-message-discarded recipient=... removedCount=... outcome=canceled]`
 * (the same provenance-envelope style as `[team-work-settled requestToken=...]`
 * and `[team-control requestId=...]`).
 *
 * WHY IN-PROCESS CORRELATION IS SUFFICIENT HERE (the "memory-only sender
 * identity" concern from the round-217 note). The discarded entries are by
 * definition the entries in a LIVE resident agent's inbox: a residency drop
 * only ever runs against a live handle in THIS process. After a restart the
 * inbox is reconstructed from the durable log and such entries are claimable
 * by the next turn, not dropped by a disposal. So the correlation table is a
 * liveness artifact of the live handle, exactly like the handle itself — no
 * durable fact is invented and no sender identity is guessed later.
 *
 * The sender identity and the requestToken are NOT from memory alone: the
 * coordinator's durable confirmation fact (`team-message-delivered`) carries
 * both, and the glue records the pair at acceptance. The table is bounded and
 * entries are forgotten as soon as a claim takes them out of the queue
 * ({@link createRelayInputRegistry.retain}) or a drop reports them.
 */

/** The stable receipt code / envelope name (the notice's leading token). */
export const DISCARDED_MESSAGE_OUTCOME = 'canceled'

/** The model-visible notice's leading envelope name. */
export const MESSAGE_DISCARDED_ENVELOPE = 'team-message-discarded'

/**
 * Bounded acceptance-time correlation table:
 * `sessionId -> messageId -> record`.
 *
 * `note` is called once per accepted relay input (the message it just
 * spliced); `retain` prunes entries the queue no longer holds (a claimed
 * input is no longer discardable); `collectDropped` consumes the entries that
 * are still pending when the residency is torn down.
 * @param {number} [limit] - the global bounded size (oldest evicted first).
 */
export function createRelayInputRegistry(limit = 1024) {
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new TypeError(`inbox-discard-receipt: limit must be a positive integer (got ${String(limit)})`)
  }
  /** @type {Map<string, Map<string, object>>} */
  const bySession = new Map()
  /** @type {string[]} insertion-ordered keys `${sessionId}\0${messageId}` */
  const order = []

  function keyOf(sessionId, messageId) {
    return `${sessionId}\0${messageId}`
  }

  function evictOverflow() {
    while (order.length > limit) {
      const oldest = order.shift()
      if (oldest === undefined) return
      const sep = oldest.indexOf('\0')
      const sessionId = oldest.slice(0, sep)
      const messageId = oldest.slice(sep + 1)
      bySession.get(sessionId)?.delete(messageId)
    }
  }

  function forget(sessionId, messageId) {
    const messages = bySession.get(sessionId)
    if (messages === undefined) return false
    const removed = messages.delete(String(messageId))
    if (removed) {
      const index = order.indexOf(keyOf(sessionId, String(messageId)))
      if (index >= 0) order.splice(index, 1)
    }
    if (messages.size === 0) bySession.delete(String(sessionId))
    return removed
  }

  return {
    /** Record one accepted relay input (the message id it was spliced as). */
    note(record) {
      const { sessionId, messageId } = record
      if (typeof sessionId !== 'string' || sessionId.length === 0) {
        throw new TypeError('inbox-discard-receipt: note() needs a non-empty sessionId')
      }
      if (typeof messageId !== 'string' || messageId.length === 0) {
        throw new TypeError('inbox-discard-receipt: note() needs a non-empty messageId')
      }
      forget(sessionId, messageId)
      let messages = bySession.get(sessionId)
      if (messages === undefined) {
        messages = new Map()
        bySession.set(sessionId, messages)
      }
      messages.set(messageId, { ...record })
      order.push(keyOf(sessionId, messageId))
      evictOverflow()
    },
    forget,
    /**
     * Keep only the given still-pending message ids for one session: every
     * other recorded input has left the queue (claimed by a turn) and is no
     * longer discardable. Returns the number of records forgotten.
     */
    retain(sessionId, pendingMessageIds) {
      const messages = bySession.get(sessionId)
      if (messages === undefined) return 0
      const keep = new Set((pendingMessageIds ?? []).map((id) => String(id)))
      let forgotten = 0
      for (const messageId of [...messages.keys()]) {
        if (keep.has(messageId)) continue
        if (forget(sessionId, messageId)) forgotten += 1
      }
      return forgotten
    },
    /** The raw records still tracked for one session (diagnostics/tests). */
    records(sessionId) {
      return [...(bySession.get(sessionId)?.values() ?? [])]
    },
    /** The pending message ids still tracked for one session. */
    pendingMessageIds(sessionId) {
      return [...(bySession.get(sessionId)?.keys() ?? [])]
    },
    /**
     * Turn the still-pending tracked inputs of one session into discard
     * receipts, consuming them.
     * @param {string} sessionId
     * @param {readonly {id?: string}[]} pendingMessages - the inbox entries
     *   about to be dropped, in queue order (index = `start`).
     * @returns {{requestToken: string, recipientInstanceId: string, deliveryMode: string, senderRef: string | undefined, senderSessionId: string | undefined, inboxTarget: string, start: number, removedCount: number, outcome: 'canceled', queuedAt: string | undefined}[]}
     */
    collectDropped(sessionId, pendingMessages) {
      const messages = bySession.get(sessionId)
      if (messages === undefined || !Array.isArray(pendingMessages)) return []
      const removedCount = pendingMessages.length
      /** @type {object[]} */
      const receipts = []
      pendingMessages.forEach((message, index) => {
        const messageId = message === null || typeof message !== 'object' ? undefined : message.id
        if (typeof messageId !== 'string') return
        const record = messages.get(messageId)
        if (record === undefined) return
        receipts.push({
          requestToken: String(record.requestToken),
          recipientInstanceId: String(record.recipientInstanceId),
          deliveryMode: String(record.deliveryMode),
          ...(record.senderRef !== undefined ? { senderRef: String(record.senderRef) } : {}),
          ...(record.senderSessionId !== undefined ? { senderSessionId: String(record.senderSessionId) } : {}),
          inboxTarget: record.inboxTarget === 'next-step' ? 'next-step' : 'next-turn',
          start: index,
          removedCount,
          outcome: DISCARDED_MESSAGE_OUTCOME,
          ...(record.queuedAt !== undefined ? { queuedAt: String(record.queuedAt) } : {}),
        })
        forget(sessionId, messageId)
      })
      return receipts
    },
    get size() {
      return order.length
    },
  }
}

/**
 * Render the ONE model-visible discard notice for a sender.
 *
 * The leading envelope is machine-readable; the body explains what the
 * receipt means (the earlier `delivered` was acceptance, not reading).
 * @param {readonly object[]} receipts - {@link createRelayInputRegistry.collectDropped} output.
 * @param {{recipientInstanceId?: string, recipientSessionId?: string, at?: string}} [context]
 * @returns {string | undefined} the notice text, or undefined when there is
 *   nothing to report (never an empty notice).
 */
export function formatInboxDiscardedNotice(receipts, context = {}) {
  if (!Array.isArray(receipts) || receipts.length === 0) return undefined
  const recipient = context.recipientInstanceId ?? receipts[0].recipientInstanceId ?? 'unknown'
  // Each receipt repeats the count of its own queue's removal.
  const counts = new Map(receipts.map((receipt) => [receipt.inboxTarget, receipt.removedCount]))
  const removedCount = [...counts.values()].reduce((sum, count) => sum + count, 0) || receipts.length
  const header = `[${MESSAGE_DISCARDED_ENVELOPE} recipient=${recipient} removedCount=${removedCount} outcome=${DISCARDED_MESSAGE_OUTCOME}]`
  const lines = receipts.map((receipt) => {
    const parts = [
      `requestToken=${receipt.requestToken}`,
      `deliveryMode=${receipt.deliveryMode}`,
      `queuedAtIndex=${receipt.start}`,
    ]
    if (receipt.senderRef !== undefined) parts.push(`sender=${receipt.senderRef}`)
    if (receipt.queuedAt !== undefined) parts.push(`queuedAt=${receipt.queuedAt}`)
    return parts.join(' ')
  })
  const body = [
    'The recipient\'s pending inbox was DISCARDED (the member was disposed/archived while this input was queued behind an open turn).',
    'Your earlier `delivered` receipt meant the input was ACCEPTED into that inbox — it was never shown to the recipient\'s model.',
    'Re-send after the member is restored if the content still matters; the requestTokens above are the correlation identity.',
  ]
  return [
    header,
    ...lines,
    '',
    ...body,
    `at=${context.at ?? receipts[0].queuedAt ?? 'unknown'}${context.recipientSessionId !== undefined ? ` recipientSessionId=${context.recipientSessionId}` : ''}`,
  ].join('\n')
}
