/**
 * inbox-discard-receipt.d.mts — the tsc type surface of
 * `inbox-discard-receipt.mjs` (the issue #871 facet-3 discard receipt).
 *
 * @module inbox-discard-receipt
 */

/** The stable receipt outcome (upstream's canceled-inbox-splice vocabulary). */
export declare const DISCARDED_MESSAGE_OUTCOME: 'canceled'

/** The model-visible notice's leading envelope name. */
export declare const MESSAGE_DISCARDED_ENVELOPE: 'team-message-discarded'

/** One accepted relay input's durable send identity, keyed by message id. */
export interface RelayInputRecord {
  readonly sessionId: string
  readonly messageId: string
  readonly requestToken: string
  readonly recipientInstanceId: string
  readonly deliveryMode: string
  readonly inboxTarget?: 'next-turn' | 'next-step'
  readonly reviewWake?: boolean
  readonly senderRef?: string
  readonly senderSessionId?: string
  readonly queuedAt?: string
}

/** One discarded inbox entry's sender-visible receipt. */
export interface InboxDiscardReceipt {
  readonly requestToken: string
  readonly recipientInstanceId: string
  readonly deliveryMode: string
  readonly senderRef?: string
  readonly senderSessionId?: string
  readonly inboxTarget: 'next-turn' | 'next-step'
  readonly start: number
  readonly removedCount: number
  readonly outcome: 'canceled'
  readonly queuedAt?: string
}

/** The bounded acceptance-time correlation table. */
export declare function createRelayInputRegistry(limit?: number): {
  note(record: RelayInputRecord): void
  forget(sessionId: string, messageId: string): boolean
  retain(sessionId: string, pendingMessageIds: readonly string[]): number
  records(sessionId: string): readonly RelayInputRecord[]
  pendingMessageIds(sessionId: string): readonly string[]
  collectDropped(
    sessionId: string,
    pendingMessages: readonly { readonly id?: string }[],
  ): InboxDiscardReceipt[]
  readonly size: number
}

/** Render the one model-visible discard notice for the sender. */
export declare function formatInboxDiscardedNotice(
  receipts: readonly InboxDiscardReceipt[],
  context?: { readonly recipientInstanceId?: string; readonly recipientSessionId?: string; readonly at?: string },
): string | undefined
