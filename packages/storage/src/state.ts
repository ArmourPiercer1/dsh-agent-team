import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import type { Data, EventRow, Link, StateOperations, SubjectRow } from './records.ts'
import { cell, exact, decode, demand, encode, integer, same, text } from './values.ts'

type Row = Readonly<Record<string, SQLOutputValue>>
type Param = string | number | null
type Role = 'leader' | 'member'
const MAX = Number.MAX_SAFE_INTEGER
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const SUBJECT_KEYS: readonly string[] = ['subject', 'revision', 'appliedRevision', 'value', 'pending']
const LINK_KEYS: readonly string[] = ['sessionId', 'instanceId', 'role', 'team', 'member']
const EVENT_KEYS: readonly string[] = ['body', 'id', 'type']

function safe(value: unknown, min = 0): number {
  const result = integer(value, min)
  demand(result <= MAX, 'invalid integer')
  return result
}

function data(value: unknown): Data {
  return decode(encode(value))
}

// Name the record whose size limit was exceeded. The subject is an internal
// identifier, not record content, so it is safe to include in the error.
function encodeRecord(subject: string, value: unknown): string {
  try {
    return encode(value)
  } catch (error) {
    if (error instanceof Error && error.message === 'Data too large')
      throw new Error('Data too large for record ' + subject)
    throw error
  }
}

function decodeRecord(subject: string, value: unknown): Data {
  try {
    return decode(value)
  } catch (error) {
    if (error instanceof Error && error.message === 'Data too large')
      throw new Error('Data too large for record ' + subject)
    throw error
  }
}

function instance(value: unknown): string {
  const result = text(value, 36)
  demand(UUID.test(result), 'invalid instance')
  return result
}

function role(value: unknown): Role {
  const result = text(value)
  demand(result === 'leader' || result === 'member', 'invalid binding role')
  return result === 'leader' ? 'leader' : 'member'
}

function subjectExpected(value: SubjectRow): SubjectRow {
  const fields = exact(value, SUBJECT_KEYS, 'invalid subject record')
  const rawPending = fields.pending
  return Object.freeze({
    subject: text(fields.subject),
    revision: safe(fields.revision),
    appliedRevision: safe(fields.appliedRevision),
    value: data(fields.value),
    pending: rawPending === null ? null : data(rawPending),
  })
}

function subjectFrom(row: Row): SubjectRow {
  const subject = text(cell(row, 'subject'))
  const pending = cell(row, 'pending_intent_json')
  return Object.freeze({
    subject,
    revision: safe(cell(row, 'revision')),
    appliedRevision: safe(cell(row, 'applied_revision')),
    value: decodeRecord(subject, cell(row, 'value_json')),
    pending: pending === null ? null : decodeRecord(subject, pending),
  })
}

function matches(actual: SubjectRow, expected: SubjectRow): boolean {
  const samePending = actual.pending === null ? expected.pending === null : expected.pending !== null && same(actual.pending, expected.pending)
  return actual.subject === expected.subject && actual.revision === expected.revision && actual.appliedRevision === expected.appliedRevision && same(actual.value, expected.value) && samePending
}

function makeLink(sessionId: unknown, instanceId: unknown, roleValue: unknown, team: unknown, member: unknown): Link {
  return Object.freeze({ sessionId: text(sessionId, 512), instanceId: instance(instanceId), role: role(roleValue), team: text(team), member: text(member) })
}

function linkValue(value: Link): Link {
  const fields = exact(value, LINK_KEYS, 'invalid binding')
  return makeLink(fields.sessionId, fields.instanceId, fields.role, fields.team, fields.member)
}

function bindingFrom(row: Row): Link {
  return makeLink(cell(row, 'session_id'), cell(row, 'instance_id'), cell(row, 'role'), cell(row, 'team'), cell(row, 'member'))
}

function eventFrom(row: Row): EventRow {
  const wrapper = decode(cell(row, 'event_json'))
  const fields = exact(wrapper, EVENT_KEYS, 'invalid stored event')
  return Object.freeze({
    subject: text(cell(row, 'subject')),
    sequence: safe(cell(row, 'sequence'), 1),
    id: text(fields.id),
    type: text(fields.type),
    body: data(fields.body),
  })
}

export function stateOperations(db: DatabaseSync, instanceId: string): StateOperations {
  const trusted = instance(instanceId)
  const all = (query: string, ...params: Param[]): readonly Row[] => db.prepare(query).all(...params)
  const run = (query: string, ...params: Param[]): number => Number(db.prepare(query).run(...params).changes)

  const identity = (): void => {
    const rows = all('SELECT instance_id FROM identity')
    const row = rows[0]
    demand(rows.length === 1 && row !== undefined && instance(cell(row, 'instance_id')) === trusted, 'invalid storage identity')
  }

  const readSubject = (key: string): SubjectRow | null => {
    const rows = all('SELECT subject, revision, value_json, applied_revision, pending_intent_json FROM subjects WHERE subject = ?', key)
    const row = rows[0]
    demand(rows.length <= 1, 'invalid stored subject')
    if (row === undefined) return null
    const result = subjectFrom(row)
    demand(result.subject === key, 'invalid stored subject')
    return result
  }

  return {
    get: (subject) => readSubject(text(subject)),
    create: (subject, value) => {
      const key = text(subject)
      const stored = data(value)
      identity()
      demand(readSubject(key) === null, 'subject already exists')
      demand(run('INSERT INTO subjects (subject, revision, value_json, pending_intent_json, applied_revision) VALUES (?, 1, ?, NULL, 1)', key, encodeRecord(key, stored)) === 1, 'subject create conflict')
      return Object.freeze({ subject: key, revision: 1, appliedRevision: 1, value: stored, pending: null })
    },

    change: (expected, value, intent) => {
      const wanted = subjectExpected(expected)
      const target = data(value)
      const pendingValue = intent === null ? null : data(intent)
      const pendingJson = pendingValue === null ? null : encodeRecord(wanted.subject, pendingValue)
      identity()
      const current = readSubject(wanted.subject)
      demand(current !== null && matches(current, wanted) && current.pending === null, 'subject revision conflict')
      demand(current.revision < MAX, 'subject revision limit')
      const revision = current.revision + 1
      const appliedRevision = pendingValue === null ? revision : current.appliedRevision
      demand(run('UPDATE subjects SET revision = ?, value_json = ?, pending_intent_json = ?, applied_revision = ? WHERE subject = ? AND revision = ? AND applied_revision = ? AND value_json = ? AND pending_intent_json IS NULL', revision, encodeRecord(current.subject, target), pendingJson, appliedRevision, current.subject, current.revision, current.appliedRevision, encodeRecord(current.subject, current.value)) === 1, 'subject revision conflict')
      return Object.freeze({ subject: current.subject, revision, appliedRevision, value: target, pending: pendingValue })
    },

    applied: (expected) => {
      const wanted = subjectExpected(expected)
      identity()
      const current = readSubject(wanted.subject)
      demand(current !== null && matches(current, wanted) && current.pending !== null, 'subject pending conflict')
      demand(run('UPDATE subjects SET pending_intent_json = NULL, applied_revision = ? WHERE subject = ? AND revision = ? AND applied_revision = ? AND value_json = ? AND pending_intent_json = ?', current.revision, current.subject, current.revision, current.appliedRevision, encodeRecord(current.subject, current.value), encodeRecord(current.subject, current.pending)) === 1, 'subject pending conflict')
      return Object.freeze({ subject: current.subject, revision: current.revision, appliedRevision: current.revision, value: current.value, pending: null })
    },

    bind: (link) => {
      const next = linkValue(link)
      demand(next.instanceId === trusted, 'binding instance mismatch')
      identity()
      demand(all('SELECT session_id FROM bindings WHERE session_id = ?', next.sessionId).length === 0, 'session already bound')
      demand(all('SELECT session_id FROM bindings WHERE team = ? AND member = ?', next.team, next.member).length === 0, 'team member already bound')
      demand(run('INSERT INTO bindings (session_id, instance_id, role, team, member) VALUES (?, ?, ?, ?, ?)', next.sessionId, trusted, next.role, next.team, next.member) === 1, 'binding conflict')
    },

    binding: (sessionId) => {
      const key = text(sessionId, 512)
      const rows = all('SELECT session_id, instance_id, role, team, member FROM bindings WHERE session_id = ? AND instance_id = ?', key, trusted)
      const row = rows[0]
      demand(rows.length <= 1, 'invalid stored binding')
      if (row === undefined) return null
      const result = bindingFrom(row)
      demand(result.sessionId === key && result.instanceId === trusted, 'invalid stored binding')
      return result
    },

    append: (subject, id, type, body) => {
      const key = text(subject)
      const eventId = text(id)
      const eventType = text(type)
      const target = data(body)
      const encoded = encodeRecord(key, { id: eventId, type: eventType, body: target })
      identity()
      demand(readSubject(key) !== null, 'subject not found')
      const stored = all('SELECT subject, sequence, event_json FROM events WHERE subject = ? ORDER BY sequence', key)
      let existing: EventRow | undefined
      for (const row of stored) {
        const original = eventFrom(row)
        demand(original.subject === key, 'invalid stored event')
        if (original.id !== eventId) continue
        demand(existing === undefined, 'invalid stored event')
        existing = original
      }
      if (existing !== undefined) {
        demand(existing.type === eventType && same(existing.body, target), 'event id conflict')
        return existing
      }
      const rows = all('SELECT COALESCE(MAX(sequence), 0) AS sequence FROM events WHERE subject = ?', key)
      const row = rows[0]
      demand(rows.length === 1 && row !== undefined, 'event sequence unavailable')
      const last = safe(cell(row, 'sequence'))
      demand(last < MAX, 'event sequence limit')
      const sequence = last + 1
      demand(run('INSERT INTO events (subject, sequence, event_json) VALUES (?, ?, ?)', key, sequence, encoded) === 1, 'event append conflict')
      return Object.freeze({ subject: key, sequence, id: eventId, type: eventType, body: target })
    },
    events: (subject, after, limit) => {
      const key = text(subject)
      const cursor = after === undefined ? 0 : safe(after)
      const size = limit === undefined ? 100 : Math.min(safe(limit, 1), 1000)
      const rows = all('SELECT subject, sequence, event_json FROM events WHERE subject = ? AND sequence > ? ORDER BY sequence ASC LIMIT ?', key, cursor, size)
      const result = rows.map((row) => eventFrom(row))
      return Object.freeze(result)
    },
  }
}
