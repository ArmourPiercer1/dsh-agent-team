/**
 * The NON-AUTHORITATIVE human-intent DISPLAY copy of a durable control row
 * (issue #847 option A; issue #870 lifts the same copy onto the GUI plane).
 *
 * #847 ruled that a reviewer must be able to read WHAT is being asked
 * without being able to derive authority from it, so the admission side
 * writes `reviewPayload.intent` next to the authoritative
 * `operationFingerprint` / `authorityScope`. The intent is a display copy in
 * the strictest sense: matching, consumption and every decision read the
 * fingerprint only, and deleting the intent changes no outcome.
 *
 * This module is the ONE place that knows the intent's shape, because two
 * display planes need the same bytes (the model-visible Leader notification
 * line and the GUI intervention card). Two interpretations of the same
 * record would drift; one function cannot.
 *
 * Totality: every entry point returns `undefined` instead of throwing. A
 * display copy that can fail an approval read would be worse than no copy at
 * all, so unexpected shapes are simply not displayed.
 *
 * @module @dsh-agent-team/runtime/control
 */

/** Per-string bound of one displayed intent leaf (the durable `intent`
 *  itself is already bounded by `buildHumanIntent`; this is defence in
 *  depth for rows written by older versions). */
const INTENT_STRING_MAX = 2048

/** The rendered model-visible intent line stays far below the model-input
 *  hygiene bound (the durable `summary` bound is 512). */
const INTENT_TEXT_MAX = 256

/** Canonical display order of the intent keys. The order is fixed (not
 *  `Object.keys`) so two renders of the same row are byte-identical; unknown
 *  FUTURE keys follow, sorted, and are never dropped silently. */
const INTENT_KEY_ORDER: readonly string[] = [
  'operationClass',
  'command',
  'resourceKey',
  'workdir',
  'runInBackground',
  'timeoutMs',
  'contentHash',
  'byteLength',
  'oldStringHash',
  'newStringHash',
  'truncated',
]

/** One displayed intent leaf: a scalar the renderer can print directly. */
export type HumanIntentLeaf = string | number | boolean

/** Collapse whitespace and truncate one display string. */
function displayString(value: string, max = INTENT_STRING_MAX): string | undefined {
  const text = value.length > 0 ? value.replace(/\s+/g, ' ').trim() : ''
  if (text.length === 0) return undefined
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** The `intent` record inside a review payload, or `undefined`. */
function intentRecordOf(reviewPayload: unknown): Readonly<Record<string, unknown>> | undefined {
  if (reviewPayload === null || typeof reviewPayload !== 'object' || Array.isArray(reviewPayload)) {
    return undefined
  }
  const value = (reviewPayload as Readonly<Record<string, unknown>>)['intent']
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Readonly<Record<string, unknown>>
}

/** The scalar leaves of one intent record, in canonical order. */
function leavesOf(intent: Readonly<Record<string, unknown>>): Record<string, HumanIntentLeaf> {
  const leaves: Record<string, HumanIntentLeaf> = {}
  const known = new Set(INTENT_KEY_ORDER)
  const extra = Object.keys(intent).filter((key) => !known.has(key)).sort()
  for (const key of [...INTENT_KEY_ORDER, ...extra]) {
    const value = intent[key]
    if (key === 'truncated') {
      // only the affirmative mark is displayable: `false` is noise.
      if (value === true) leaves[key] = true
      continue
    }
    if (typeof value === 'boolean') {
      // only the two known flags are booleans; an unknown boolean is still
      // a scalar and safe to display.
      leaves[key] = value
      continue
    }
    if (typeof value === 'number') {
      if (Number.isFinite(value)) leaves[key] = value
      continue
    }
    if (typeof value === 'string') {
      const text = displayString(value)
      if (text !== undefined) leaves[key] = text
    }
    // objects/arrays/null are NOT flattened: the GUI joins scalars only, and
    // an intent that nests would need its own renderer, not a guess.
  }
  return leaves
}

/**
 * The structured, non-authoritative display copy of a review payload's
 * `intent` — scalar leaves only, canonical order, bounded strings.
 *
 * @param reviewPayload - the durable row's `reviewPayload` (any shape).
 * @returns the leaves, or `undefined` when the row carries no usable intent
 *   (legacy rows, team-tool rows without a payload, malformed shapes).
 */
export function humanIntentLeaves(
  reviewPayload: unknown,
): Readonly<Record<string, HumanIntentLeaf>> | undefined {
  const intent = intentRecordOf(reviewPayload)
  if (intent === undefined) return undefined
  const leaves = leavesOf(intent)
  return Object.keys(leaves).length === 0 ? undefined : leaves
}

/**
 * The model-visible one-line form of the intent copy (`bash printf …`),
 * used by the Leader control notification. Byte-stable per record.
 *
 * @param reviewPayload - the durable row's `reviewPayload`.
 * @param max - the display bound of the whole line body.
 * @returns the line body, or `undefined` when there is no intent.
 */
export function humanIntentText(reviewPayload: unknown, max = INTENT_TEXT_MAX): string | undefined {
  const intent = intentRecordOf(reviewPayload)
  if (intent === undefined) return undefined
  const operationClass = typeof intent['operationClass'] === 'string' && intent['operationClass'] !== ''
    ? intent['operationClass']
    : 'operation'
  const parts: string[] = [operationClass]
  const command = intent['command']
  if (typeof command === 'string' && command !== '') parts.push(command)
  const resourceKey = intent['resourceKey']
  if (typeof resourceKey === 'string' && resourceKey !== '') parts.push(resourceKey)
  const workdir = intent['workdir']
  if (typeof workdir === 'string' && workdir !== '') parts.push(`(workdir ${workdir})`)
  const contentHash = intent['contentHash']
  if (typeof contentHash === 'string' && contentHash !== '') parts.push(`contentHash=${contentHash}`)
  const byteLength = intent['byteLength']
  if (typeof byteLength === 'number' && Number.isFinite(byteLength)) {
    parts.push(`bytes=${String(byteLength)}`)
  }
  const oldStringHash = intent['oldStringHash']
  if (typeof oldStringHash === 'string' && oldStringHash !== '') {
    parts.push(`oldStringHash=${oldStringHash}`)
  }
  const newStringHash = intent['newStringHash']
  if (typeof newStringHash === 'string' && newStringHash !== '') {
    parts.push(`newStringHash=${newStringHash}`)
  }
  if (intent['truncated'] === true) parts.push('[truncated]')
  return displayString(parts.join(' '), max)
}
