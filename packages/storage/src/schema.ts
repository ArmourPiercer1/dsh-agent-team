import { verifyPersisted } from './reopen.ts'
import type { DatabaseSync } from 'node:sqlite'

const DOMAIN = 'dsh-team-v040'
const SCHEMA_VERSION = 3
const APPLICATION_ID = 0x44534834
const MAX_SAFE = 9007199254740991
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const APPROVAL_STATUS_LIST = "'pending', 'approved', 'denied', 'consumed', 'expired', 'revoked'"
const INVOCATION_OUTCOME_LIST = "'pending', 'succeeded', 'failed', 'unknown'"

const UUID_CHECK =
  'length(instance_id) = 36' +
  " AND length(replace(instance_id, '-', '')) = 32" +
  " AND replace(instance_id, '-', '') NOT GLOB '*[^0-9a-f]*'" +
  " AND substr(instance_id, 9, 1) = '-'" +
  " AND substr(instance_id, 14, 1) = '-'" +
  " AND substr(instance_id, 19, 1) = '-'" +
  " AND substr(instance_id, 24, 1) = '-'" +
  " AND substr(instance_id, 15, 1) = '4'" +
  " AND substr(instance_id, 20, 1) IN ('8', '9', 'a', 'b')"

const IDENTITY_DDL = `CREATE TABLE identity (
  singleton INTEGER NOT NULL PRIMARY KEY CHECK (singleton = 1),
  domain TEXT NOT NULL CHECK (domain = '${DOMAIN}'),
  schema_version INTEGER NOT NULL CHECK (schema_version = ${SCHEMA_VERSION}),
  instance_id TEXT NOT NULL CHECK (${UUID_CHECK})
) STRICT, WITHOUT ROWID`

const SUBJECTS_DDL = `CREATE TABLE subjects (
  subject TEXT NOT NULL PRIMARY KEY CHECK (length(trim(subject)) BETWEEN 1 AND 255),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 0 AND ${MAX_SAFE}),
  value_json TEXT NOT NULL CHECK (CASE WHEN json_valid(value_json) THEN json_type(value_json) = 'object' ELSE 0 END),
  pending_intent_json TEXT CHECK (
    pending_intent_json IS NULL OR
    CASE WHEN json_valid(pending_intent_json) THEN json_type(pending_intent_json) = 'object' ELSE 0 END
  ),
  applied_revision INTEGER NOT NULL CHECK (applied_revision BETWEEN 0 AND ${MAX_SAFE}),
  CHECK ((pending_intent_json IS NULL AND revision = applied_revision) OR (pending_intent_json IS NOT NULL AND revision = applied_revision + 1))
) STRICT, WITHOUT ROWID`

const APPROVALS_DDL = `CREATE TABLE approvals (
  id TEXT NOT NULL PRIMARY KEY CHECK (length(trim(id)) BETWEEN 1 AND 255),
  subject TEXT NOT NULL REFERENCES subjects(subject) ON UPDATE RESTRICT ON DELETE RESTRICT,
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND ${MAX_SAFE}),
  intent_digest TEXT NOT NULL CHECK (length(trim(intent_digest)) BETWEEN 1 AND 256),
  status TEXT NOT NULL CHECK (status IN (${APPROVAL_STATUS_LIST})),
  payload_json TEXT NOT NULL CHECK (CASE WHEN json_valid(payload_json) THEN json_type(payload_json) = 'object' ELSE 0 END)
) STRICT, WITHOUT ROWID`

const INVOCATIONS_DDL = `CREATE TABLE invocations (
  call_id TEXT NOT NULL PRIMARY KEY CHECK (length(trim(call_id)) BETWEEN 1 AND 255),
  approval_id TEXT NOT NULL REFERENCES approvals(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  outcome TEXT NOT NULL CHECK (outcome IN (${INVOCATION_OUTCOME_LIST})),
  result_json TEXT CHECK (
    result_json IS NULL OR
    CASE WHEN json_valid(result_json) THEN json_type(result_json) = 'object' ELSE 0 END
  ),
  CHECK (
    (outcome IN ('succeeded', 'failed') AND result_json IS NOT NULL) OR
    (outcome IN ('pending', 'unknown') AND result_json IS NULL)
  )
) STRICT, WITHOUT ROWID`

const INVOCATIONS_APPROVAL_INDEX_DDL = 'CREATE UNIQUE INDEX invocations_by_approval ON invocations (approval_id)'

const EVENTS_DDL = `CREATE TABLE events (
  subject TEXT NOT NULL REFERENCES subjects(subject) ON UPDATE RESTRICT ON DELETE RESTRICT,
  sequence INTEGER NOT NULL CHECK (sequence BETWEEN 1 AND ${MAX_SAFE}),
  event_json TEXT NOT NULL CHECK (CASE WHEN json_valid(event_json) THEN json_type(event_json) = 'object' ELSE 0 END),
  PRIMARY KEY (subject, sequence)
) STRICT, WITHOUT ROWID`

const BINDINGS_DDL = `CREATE TABLE bindings (
  session_id TEXT NOT NULL PRIMARY KEY CHECK (length(trim(session_id)) BETWEEN 1 AND 512),
  instance_id TEXT NOT NULL CHECK (${UUID_CHECK}),
  role TEXT NOT NULL CHECK (role IN ('leader', 'member')),
  team TEXT NOT NULL CHECK (length(trim(team)) BETWEEN 1 AND 255),
  member TEXT NOT NULL CHECK (length(trim(member)) BETWEEN 1 AND 255)
) STRICT, WITHOUT ROWID`

const STATEMENTS: readonly string[] = [
  IDENTITY_DDL,
  SUBJECTS_DDL,
  APPROVALS_DDL,
  INVOCATIONS_DDL,
  EVENTS_DDL,
  BINDINGS_DDL,
  INVOCATIONS_APPROVAL_INDEX_DDL,
]

type SchemaObject = Readonly<{ type: string; name: string; table: string; sql: string }>
const EXPECTED_SCHEMA: readonly SchemaObject[] = [
  { type: 'index', name: 'invocations_by_approval', table: 'invocations', sql: INVOCATIONS_APPROVAL_INDEX_DDL },
  { type: 'table', name: 'approvals', table: 'approvals', sql: APPROVALS_DDL },
  { type: 'table', name: 'bindings', table: 'bindings', sql: BINDINGS_DDL },
  { type: 'table', name: 'events', table: 'events', sql: EVENTS_DDL },
  { type: 'table', name: 'identity', table: 'identity', sql: IDENTITY_DDL },
  { type: 'table', name: 'invocations', table: 'invocations', sql: INVOCATIONS_DDL },
  { type: 'table', name: 'subjects', table: 'subjects', sql: SUBJECTS_DDL },
]

type Row = Readonly<Record<string, unknown>>

function allRows(db: DatabaseSync, query: string): readonly Row[] {
  return db.prepare(query).all()
}

function singleRow(db: DatabaseSync, query: string): Row {
  const rows = allRows(db, query)
  if (rows.length !== 1) throw new Error('expected one row')
  const row = rows[0]
  if (row === undefined) throw new Error('expected one row')
  return row
}

function field(row: Row, name: string): unknown {
  if (!Object.hasOwn(row, name)) throw new Error('missing column')
  return row[name]
}

function text(row: Row, name: string): string {
  const value = field(row, name)
  if (typeof value !== 'string') throw new Error(`invalid ${name}`)
  return value
}

function integer(row: Row, name: string): number {
  const value = field(row, name)
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error(`invalid ${name}`)
  return value
}

function rejectRows(db: DatabaseSync, query: string, message: string): void {
  if (allRows(db, query).length !== 0) throw new Error(message)
}

function assertQuickCheck(db: DatabaseSync): void {
  if (text(singleRow(db, 'PRAGMA quick_check'), 'quick_check') !== 'ok') throw new Error('quick_check failed')
}

export function initializeSchema(db: DatabaseSync, instanceId: string): void {
  if (!UUID_PATTERN.test(instanceId)) throw new Error('invalid instance')
  if (integer(singleRow(db, 'PRAGMA user_version'), 'user_version') !== 0) throw new Error('database is not empty')
  if (integer(singleRow(db, 'PRAGMA application_id'), 'application_id') !== 0) throw new Error('database is not empty')
  if (integer(singleRow(db, 'SELECT count(*) AS count FROM sqlite_schema'), 'count') !== 0) throw new Error('database is not empty')
  assertQuickCheck(db)
  db.exec('PRAGMA journal_mode = DELETE')
  db.exec('PRAGMA synchronous = FULL')
  db.exec('PRAGMA trusted_schema = OFF')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`PRAGMA application_id = ${APPLICATION_ID}`)
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
    for (const statement of STATEMENTS) db.exec(statement)
    db.prepare('INSERT INTO identity (singleton, domain, schema_version, instance_id) VALUES (1, ?, ?, ?)').run(DOMAIN, SCHEMA_VERSION, instanceId)
    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'schema initialization failed')
    }
    throw error
  }
  verifySchema(db, instanceId)
}

export function verifySchema(db: DatabaseSync, expectedInstanceId: string): void {
  if (!UUID_PATTERN.test(expectedInstanceId)) throw new Error('invalid expected instance')
  assertQuickCheck(db)
  if (integer(singleRow(db, 'PRAGMA application_id'), 'application_id') !== APPLICATION_ID) throw new Error('invalid application_id')
  if (integer(singleRow(db, 'PRAGMA user_version'), 'user_version') !== SCHEMA_VERSION) throw new Error('invalid user_version')
  if (text(singleRow(db, 'PRAGMA journal_mode'), 'journal_mode') !== 'delete') throw new Error('invalid journal_mode')
  const actual = allRows(db, 'SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name')
  if (actual.length !== EXPECTED_SCHEMA.length) throw new Error('unexpected schema')
  for (let index = 0; index < actual.length; index += 1) {
    const row = actual[index]
    const expected = EXPECTED_SCHEMA[index]
    if (row === undefined || expected === undefined) throw new Error('unexpected schema')
    if (text(row, 'type') !== expected.type || text(row, 'name') !== expected.name || text(row, 'tbl_name') !== expected.table || field(row, 'sql') !== expected.sql) {
      throw new Error('unexpected schema')
    }
  }
  const identities = allRows(db, 'SELECT singleton, domain, schema_version, instance_id FROM identity')
  if (identities.length !== 1) throw new Error('invalid identity')
  const identity = identities[0]
  if (identity === undefined) throw new Error('invalid identity')
  if (integer(identity, 'singleton') !== 1 || text(identity, 'domain') !== DOMAIN || integer(identity, 'schema_version') !== SCHEMA_VERSION) throw new Error('invalid identity')
  const instanceId = text(identity, 'instance_id')
  if (!UUID_PATTERN.test(instanceId) || instanceId !== expectedInstanceId) throw new Error('invalid identity')
  if (allRows(db, 'PRAGMA foreign_key_check').length !== 0) throw new Error('foreign key violation')
  verifyRows(db, instanceId)
  verifyPersisted(db, instanceId)
}

function verifyRows(db: DatabaseSync, instanceId: string): void {
  rejectRows(db, `SELECT subject FROM subjects WHERE
    typeof(subject) IS NOT 'text' OR length(trim(subject)) NOT BETWEEN 1 AND 255 OR
    typeof(revision) IS NOT 'integer' OR revision NOT BETWEEN 0 AND ${MAX_SAFE} OR
    typeof(value_json) IS NOT 'text' OR typeof(applied_revision) IS NOT 'integer' OR
    applied_revision NOT BETWEEN 0 AND ${MAX_SAFE} OR
    CASE WHEN json_valid(value_json) THEN json_type(value_json) <> 'object' ELSE 1 END OR
    (pending_intent_json IS NULL AND revision <> applied_revision) OR
    (pending_intent_json IS NOT NULL AND (
      typeof(pending_intent_json) IS NOT 'text' OR
      revision <> applied_revision + 1 OR
      CASE WHEN json_valid(pending_intent_json) THEN json_type(pending_intent_json) <> 'object' ELSE 1 END
    ))`, 'invalid subject')

  rejectRows(db, `SELECT id FROM approvals WHERE
    typeof(id) IS NOT 'text' OR length(trim(id)) NOT BETWEEN 1 AND 255 OR
    typeof(subject) IS NOT 'text' OR length(trim(subject)) NOT BETWEEN 1 AND 255 OR
    typeof(revision) IS NOT 'integer' OR revision NOT BETWEEN 1 AND ${MAX_SAFE} OR
    typeof(intent_digest) IS NOT 'text' OR length(trim(intent_digest)) NOT BETWEEN 1 AND 256 OR
    typeof(status) IS NOT 'text' OR status NOT IN (${APPROVAL_STATUS_LIST}) OR
    typeof(payload_json) IS NOT 'text' OR
    CASE WHEN json_valid(payload_json) THEN json_type(payload_json) <> 'object' ELSE 1 END`, 'invalid approval')

  rejectRows(db, `SELECT call_id FROM invocations WHERE
    typeof(call_id) IS NOT 'text' OR length(trim(call_id)) NOT BETWEEN 1 AND 255 OR
    typeof(approval_id) IS NOT 'text' OR length(trim(approval_id)) NOT BETWEEN 1 AND 255 OR
    typeof(outcome) IS NOT 'text' OR outcome NOT IN (${INVOCATION_OUTCOME_LIST}) OR
    (result_json IS NOT NULL AND (
      typeof(result_json) IS NOT 'text' OR
      CASE WHEN json_valid(result_json) THEN json_type(result_json) <> 'object' ELSE 1 END
    )) OR
    (outcome IN ('succeeded', 'failed') AND result_json IS NULL) OR
    (outcome IN ('pending', 'unknown') AND result_json IS NOT NULL)`, 'invalid invocation')

  rejectRows(db, `SELECT subject FROM events WHERE
    typeof(subject) IS NOT 'text' OR length(trim(subject)) NOT BETWEEN 1 AND 255 OR
    typeof(sequence) IS NOT 'integer' OR sequence NOT BETWEEN 1 AND ${MAX_SAFE} OR
    typeof(event_json) IS NOT 'text' OR
    CASE WHEN json_valid(event_json) THEN json_type(event_json) <> 'object' ELSE 1 END`, 'invalid event')
  rejectRows(db, 'SELECT subject FROM events GROUP BY subject HAVING MIN(sequence) <> 1 OR MAX(sequence) <> COUNT(*) OR COUNT(*) <> COUNT(DISTINCT sequence)', 'invalid event order')

  rejectRows(db, `SELECT session_id FROM bindings WHERE
    typeof(session_id) IS NOT 'text' OR length(trim(session_id)) NOT BETWEEN 1 AND 512 OR
    typeof(instance_id) IS NOT 'text' OR NOT (${UUID_CHECK}) OR instance_id IS NOT '${instanceId}' OR
    typeof(role) IS NOT 'text' OR role NOT IN ('leader', 'member') OR
    typeof(team) IS NOT 'text' OR length(trim(team)) NOT BETWEEN 1 AND 255 OR
    typeof(member) IS NOT 'text' OR length(trim(member)) NOT BETWEEN 1 AND 255`, 'invalid binding')

  rejectRows(db, `SELECT i.call_id FROM invocations AS i
    JOIN approvals AS a ON a.id = i.approval_id
    WHERE a.status <> 'consumed'`, 'invocation approval is not consumed')
  rejectRows(db, `SELECT a.id FROM approvals AS a
    WHERE a.status = 'consumed'
      AND (SELECT count(*) FROM invocations AS i WHERE i.approval_id = a.id) <> 1`, 'consumed approval must have one invocation')
}
