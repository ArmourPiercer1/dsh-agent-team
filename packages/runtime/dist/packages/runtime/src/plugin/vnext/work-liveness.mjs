/**
 * issue #871 — the LIVE work-unit liveness reader.
 *
 * WHAT WAS BROKEN. `team_collect` is the Leader's only read-back of an
 * asynchronous work unit, and it was a pure durable-ledger read: while a unit
 * had an admission fact and no settlement fact it reported
 * `{status:'running', resumePossible:true, admittedAt}` and nothing else. A
 * member wedged in a DEAD LLM STREAM (`pi-ai stream idle timeout after
 * 300000ms`) therefore looked exactly like a member that was working: the
 * child session's log had `step/start` with no `step/end`, the retry layer had
 * recorded the failure on ITS OWN `llm/retry` event, and neither fact was
 * reachable from the receipt. The Leader could only re-delegate (which
 * RESUMES the wedged unit) or give up.
 *
 * WHAT THIS MODULE DOES. It is a bounded, READ-ONLY PEEK at the child
 * session's own event log through the public session seam
 * (`Session.ownEvents()` — the same seam `work-turn-reader.mjs` already
 * reads), returning:
 *
 * - `lastActivityAt` / `lastActivityKind`: the newest event on the log, i.e.
 *   when the member last did ANYTHING (so `now - lastActivityAt` is the real
 *   stall duration, not `now - admittedAt`);
 * - `lastStepFailure`: the newest recorded LLM failure — a superseded retry
 *   failure (a `step/end` / `assistant/message` / completed `turn/end` came
 *   after it) is NOT reported, so a member that failed once and recovered does
 *   not look broken.
 *
 * INVARIANTS (the `work-status` read's contract):
 * - never creates, resumes, activates or delivers to an agent — a missing live
 *   handle returns `undefined` (honest unknown), and `team_collect` stays the
 *   lock-free pure read it is documented to be;
 * - never fabricates a time: every reported timestamp is an event's own
 *   `time`, converted from epoch milliseconds to ISO-8601 UTC;
 * - never throws: a double/older session face without `ownEvents` simply
 *   reports nothing.
 *
 * The durable facts remain the authority for WHAT happened (settlement,
 * member result); this reader only answers IS IT STILL MOVING.
 */

/**
 * The child-session events that SUPERSEDE an earlier LLM failure: after one of
 * these, the failure is history (a retry succeeded or the turn closed), so it
 * is no longer reported as the unit's latest fault.
 */
const SUPERSEDING_EVENT_TYPES = new Set(['step/end', 'assistant/message', 'tool/result'])

/** Convert an event's epoch-millisecond `time` to ISO-8601 UTC, or nothing. */
function isoTime(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined
}

/**
 * Read one `llm/retry` / failed-`turn/end` failure out of an event.
 * @param {{type: string, data?: unknown}} event
 * @returns {{code: string, message?: string, at?: string} | undefined}
 */
function failureOf(event) {
  if (event === null || typeof event !== 'object') return undefined
  const data = event.data
  if (data === null || typeof data !== 'object') return undefined
  /** @type {unknown} */
  let failure
  if (event.type === 'llm/retry') {
    failure = data.failure
  } else if (event.type === 'turn/end') {
    const reason = data.reason
    if (reason === null || typeof reason !== 'object' || reason.kind !== 'error') return undefined
    failure = reason.error
  } else {
    return undefined
  }
  if (failure === null || typeof failure !== 'object') return undefined
  const code = typeof failure.code === 'string' && failure.code.length > 0 ? failure.code : 'UNKNOWN'
  const result = { code }
  if (typeof failure.message === 'string' && failure.message.length > 0) result.message = failure.message
  const at = isoTime(event.time)
  if (at !== undefined) result.at = at
  return result
}

/**
 * Derive the liveness snapshot from one session's event list.
 *
 * Exported for tests: the derivation is pure, so the projection contract can
 * be pinned without a live agent.
 * @param {readonly {type?: unknown, time?: unknown, data?: unknown}[] | undefined} events
 * @returns {{lastActivityAt?: string, lastActivityKind?: string, lastStepFailure?: {code: string, message?: string, at?: string}} | undefined}
 */
export function deriveWorkLiveness(events) {
  if (!Array.isArray(events) || events.length === 0) return undefined
  const newest = events[events.length - 1]
  if (newest === null || typeof newest !== 'object') return undefined
  /** @type {{lastActivityAt?: string, lastActivityKind?: string, lastStepFailure?: {code: string, message?: string, at?: string}}} */
  const snapshot = {}
  const lastActivityAt = isoTime(newest.time)
  if (lastActivityAt !== undefined) snapshot.lastActivityAt = lastActivityAt
  if (typeof newest.type === 'string' && newest.type.length > 0) snapshot.lastActivityKind = newest.type
  // Newest-first walk: the first FAILURE before any superseding success is the
  // unit's standing fault. A success first means the earlier failure recovered.
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event === null || typeof event !== 'object') continue
    const failure = failureOf(event)
    if (failure !== undefined) {
      snapshot.lastStepFailure = failure
      break
    }
    if (typeof event.type === 'string' && SUPERSEDING_EVENT_TYPES.has(event.type)) break
    if (event.type === 'turn/end') {
      const reason = event.data !== null && typeof event.data === 'object' ? event.data.reason : undefined
      if (reason !== null && typeof reason === 'object' && (reason.kind === 'completed' || reason.kind === 'max-tokens')) break
    }
  }
  return snapshot
}

/**
 * Build the production {@link import('../../../admission/types.js').WorkLivenessPort}
 * over this row's live agent handles.
 * @param {object} deps
 * @param {Map<string, {agent?: {session?: {ownEvents?: () => readonly unknown[]}}|undefined}>} deps.liveAgents
 *   the row's live-handle map (session id -> handle); only `get` is used, so
 *   the reader can never create, resume or dispose a residency.
 */
export function createWorkLivenessReader({ liveAgents }) {
  if (liveAgents === undefined || liveAgents === null || typeof liveAgents.get !== 'function') {
    throw new TypeError('work-liveness: createWorkLivenessReader needs the live-handle map (a Map-like with get)')
  }
  return {
    /**
     * @param {{rootSessionId: string, instanceId?: string, childSessionId?: string, admittedAt?: string}} args
     */
    inspect(args) {
      const childSessionId = args === null || typeof args !== 'object' ? undefined : args.childSessionId
      if (typeof childSessionId !== 'string' || childSessionId.length === 0) return undefined
      const handle = liveAgents.get(childSessionId)
      if (handle === undefined || handle === null) return undefined
      const session = handle.agent === undefined || handle.agent === null ? undefined : handle.agent.session
      if (session === undefined || session === null || typeof session.ownEvents !== 'function') return undefined
      let events
      try {
        events = session.ownEvents()
      } catch {
        // A teardown racing the read: an unreadable log is an honest unknown.
        return undefined
      }
      return deriveWorkLiveness(events)
    },
  }
}
