/* v040-scenarios
[{"group":"storage","product":"team","host":"none","backend":"none","owner":"R4.0","variant":"transactions","evidence":["test:pass"],"tests":[["R4.0-transactions","R4.0 transactions enforce durable CAS and atomic rollback","Persists revisions and intents, deduplicates events, rejects stale or invalid writes, and limits approvals to one atomic invocation."],["R4.0-hot-journal","R4.0 hot journal restores committed state after a real process crash","A real child abort leaves uncommitted pages spilled to the database and a hot rollback journal; resume recovers the exact committed state and retires the journal."],["R4.0-damaged-journal","R4.0 truncated or damaged hot journal is rejected without changing originals","A truncated journal and a checksum-damaged journal both fail resume while the database, journal, and marker remain byte-for-byte unchanged."],["R4.0-persisted-shapes","R4.0 resume enforces committed row invariants before returning a repository","Refuses invalid revisions, repeated seats and event IDs, impossible approvals and forms the writers would never persist, preserving the original database."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore, type Link, type ApprovalRow, type Repository, type Transaction } from '@dsh-agent-team/storage'
import { newHome } from '../support/home.mjs'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

function throws(repository: Repository, operation: (tx: Transaction) => unknown): void {
  assert.throws(() => repository.transaction(operation))
}

function frozen(value: unknown): void {
  assert.ok(Object.isFrozen(value))
  if (typeof value === 'object' && value !== null) {
    for (const key of Object.keys(value)) {
      frozen((value as Record<string, unknown>)[key])
    }
  }
}

function readSubject(repository: Repository, subject: string) {
  return repository.transaction((tx) => tx.get(subject))
}

function readApproval(repository: Repository, id: string) {
  return repository.transaction((tx) => tx.approval(id))
}

function readInvocation(repository: Repository, callId: string) {
  return repository.transaction((tx) => tx.invocation(callId))
}

function approval(
  id: string,
  subject: string,
  revision: number,
  status: ApprovalRow['status'] = 'pending',
): ApprovalRow {
  return {
    id: id,
    subject: subject,
    revision: revision,
    intentDigest: `digest-${id}`,
    status: status,
    payload: { tool: 'revoke', subject: subject },
  }
}

test('R4.0 transactions enforce durable CAS and atomic rollback', async (t) => {
  const home = await newHome('v040-transactions-store')
  const workspace = await newHome('v040-transactions-workspace')
  let store = openStore({ home: home, workspace: workspace, mode: 'initialize' })
  t.after(() => store.close())
  const subject = 'team/alpha'
  const seed = { name: 'Alpha', nested: { seats: 1 } }
  const original = store.repository.transaction((tx) => tx.create(subject, seed))
  Reflect.set(seed.nested, 'seats', 99)
  assert.deepEqual(original, {
    subject: subject,
    revision: 1,
    appliedRevision: 1,
    value: { name: 'Alpha', nested: { seats: 1 } },
    pending: null,
  })
  frozen(original)

  throws(store.repository, (tx) => {
    tx.create('team/rolled-back', { name: 'Temporary' })
    try { tx.create(subject, { name: 'Conflict' }) } catch {}
  })
  assert.equal(readSubject(store.repository, 'team/rolled-back'), null)
  throws(store.repository, (tx) => {
    tx.create('team/reentrant', { name: 'Outer' })
    try {
      store.repository.transaction((inner) => inner.create('team/inner', { name: 'Inner' }))
    } catch {}
  })
  assert.equal(readSubject(store.repository, 'team/reentrant'), null)
  assert.equal(readSubject(store.repository, 'team/inner'), null)

  const changed = store.repository.transaction((tx) =>
    tx.change(original, { name: 'Alpha', nested: { seats: 2 } }, null),
  )
  assert.deepEqual(changed, {
    subject: subject,
    revision: 2,
    appliedRevision: 2,
    value: { name: 'Alpha', nested: { seats: 2 } },
    pending: null,
  })
  throws(store.repository, (tx) => tx.change(original, { name: 'Stale' }, null))
  throws(store.repository, (tx) => tx.applied(original))
  assert.deepEqual(readSubject(store.repository, subject), changed)

  const eventOne = store.repository.transaction((tx) =>
    tx.append(subject, 'event-1', 'changed', { revision: 2 }),
  )
  const eventAgain = store.repository.transaction((tx) =>
    tx.append(subject, 'event-1', 'changed', { revision: 2 }),
  )
  assert.deepEqual(eventOne, { subject: subject, sequence: 1, id: 'event-1', type: 'changed', body: { revision: 2 } })
  assert.deepEqual(eventAgain, eventOne)
  throws(store.repository, (tx) => tx.append(subject, 'event-1', 'changed', { revision: 3 }))
  throws(store.repository, (tx) => tx.append(subject, 'event-1', 'other', { revision: 2 }))
  const eventTwo = store.repository.transaction((tx) =>
    tx.append(subject, 'event-2', 'closed', { revision: 2 }),
  )
  const eventList = store.repository.transaction((tx) => tx.events(subject))
  assert.deepEqual(eventList, [eventOne, eventTwo])
  frozen(eventList)
  assert.deepEqual(store.repository.transaction((tx) => tx.events(subject, 1, 1)), [eventTwo])
  throws(store.repository, (tx) => tx.events(subject, -1))
  throws(store.repository, (tx) => tx.events(subject, 0, 0))
  throws(store.repository, (tx) => tx.events(subject, 0.5))

  const pending = store.repository.transaction((tx) =>
    tx.change(changed, { name: 'Alpha', nested: { seats: 3 } }, { reason: 'revoke', generation: 2 }),
  )
  assert.deepEqual(pending, {
    subject: subject,
    revision: 3,
    appliedRevision: 2,
    value: { name: 'Alpha', nested: { seats: 3 } },
    pending: { reason: 'revoke', generation: 2 },
  })
  frozen(pending)
  const instanceId = store.instanceId
  verifyRecords(store)
  store = openStore({ home: home, workspace: workspace, mode: 'resume', expectedInstanceId: instanceId })
  verifyReopened(store)
  assert.equal(store.instanceId, instanceId)
  assert.deepEqual(readSubject(store.repository, subject), pending)
  throws(store.repository, (tx) => tx.change(pending, { name: 'WhilePending' }, null))
  const settled = store.repository.transaction((tx) => tx.applied(pending))
  assert.deepEqual(settled, { ...pending, appliedRevision: 3, pending: null })
  throws(store.repository, (tx) => tx.applied(pending))

  const pendingRequest = approval('approval/pending', subject, 3)
  const storedPending = store.repository.transaction((tx) => tx.request(pendingRequest))
  assert.deepEqual(storedPending, pendingRequest)
  const pendingRevoked = store.repository.transaction((tx) => tx.decide(storedPending, 'revoked'))
  assert.equal(pendingRevoked.status, 'revoked')
  throws(store.repository, (tx) => tx.decide(storedPending, 'denied'))
  throws(store.repository, (tx) => tx.decide(pendingRevoked, 'approved'))

  const staleApproved = store.repository.transaction((tx) =>
    tx.decide(tx.request(approval('approval/stale', subject, 3)), 'approved'),
  )
  assert.equal(staleApproved.status, 'approved')
  const pendingAgain = store.repository.transaction((tx) =>
    tx.change(settled, { name: 'Alpha', nested: { seats: 4 } }, { reason: 'deferred' }),
  )
  throws(store.repository, (tx) => tx.consume(staleApproved, 'call/too-early'))
  const stillApproved = readApproval(store.repository, 'approval/stale')
  assert.ok(stillApproved)
  assert.equal(stillApproved.status, 'approved')
  assert.equal(readInvocation(store.repository, 'call/too-early'), null)
  const staleRevoked = store.repository.transaction((tx) => tx.decide(stillApproved, 'revoked'))
  assert.equal(staleRevoked.status, 'revoked')
  const settledFour = store.repository.transaction((tx) => tx.applied(pendingAgain))
  assert.equal(settledFour.appliedRevision, 4)

  store.repository.transaction((tx) => tx.create('team/beta', { name: 'Beta' }))
  const approvedB = store.repository.transaction((tx) =>
    tx.decide(tx.request(approval('approval/alpha', subject, 4)), 'approved'),
  )
  const approvedC = store.repository.transaction((tx) =>
    tx.decide(tx.request(approval('approval/beta', 'team/beta', 1)), 'approved'),
  )
  const firstInvocation = store.repository.transaction((tx) => tx.consume(approvedB, 'call/primary'))
  assert.deepEqual(firstInvocation, {
    callId: 'call/primary',
    approvalId: 'approval/alpha',
    outcome: 'pending',
    result: null,
  })
  frozen(firstInvocation)
  assert.equal(readApproval(store.repository, 'approval/alpha')?.status, 'consumed')
  throws(store.repository, (tx) => tx.consume(approvedB, 'call/primary'))
  throws(store.repository, (tx) => tx.consume(approvedC, 'call/primary'))
  assert.equal(readApproval(store.repository, 'approval/beta')?.status, 'approved')
  assert.equal(readInvocation(store.repository, 'call/primary')?.approvalId, 'approval/alpha')
  const secondInvocation = store.repository.transaction((tx) => tx.consume(approvedC, 'call/secondary'))
  assert.equal(secondInvocation.approvalId, 'approval/beta')

  const unknown = store.repository.transaction((tx) => tx.settle(firstInvocation, 'unknown', null))
  assert.deepEqual(unknown, { ...firstInvocation, outcome: 'unknown', result: null })
  throws(store.repository, (tx) => tx.settle(firstInvocation, 'failed', { code: 'late' }))
  assert.deepEqual(readInvocation(store.repository, 'call/primary'), unknown)
  store.close()
  store = openStore({ home: home, workspace: workspace, mode: 'resume', expectedInstanceId: instanceId })
  const recovered = readInvocation(store.repository, 'call/primary')
  assert.deepEqual(recovered, unknown)
  assert.ok(recovered)
  const finished = store.repository.transaction((tx) =>
    tx.settle(recovered, 'succeeded', { summary: 'done' }),
  )
  assert.deepEqual(finished, { ...unknown, outcome: 'succeeded', result: { summary: 'done' } })
  frozen(finished)
  throws(store.repository, (tx) => tx.settle(finished, 'failed', { summary: 'twice' }))
  assert.deepEqual(readInvocation(store.repository, 'call/primary'), finished)

  const cycle: Record<string, unknown> = {}
  cycle.self = cycle
  const badPayloads: unknown[] = [
    undefined,
    null,
    [],
    new Date(0),
    { value: Number.NaN },
    { value: Number.POSITIVE_INFINITY },
    { value: 1n },
    { value: undefined },
    { fn: () => 1 },
    cycle,
  ]
  for (const bad of badPayloads) {
    throws(store.repository, (tx) => tx.create('team/invalid', bad as never))
  }
  assert.equal(readSubject(store.repository, 'team/invalid'), null)
  throws(store.repository, (tx) => tx.change(settledFour, { bad: Number.POSITIVE_INFINITY }, null))
  throws(store.repository, (tx) => tx.append(subject, 'event-bad', 'changed', [] as never))
  throws(store.repository, (tx) => tx.create('   ', {}))
  throws(store.repository, (tx) => tx.create('x'.repeat(256), {}))
  throws(store.repository, (tx) => tx.request(approval('approval/wrong', subject, 3)))
  throws(store.repository, (tx) => tx.request(approval('approval/not-pending', subject, 4, 'approved')))
  throws(store.repository, (tx) => tx.request(approval('approval/stale', subject, 4)))
  throws(store.repository, (tx) =>
    tx.request({ ...approval('approval/bad-payload', subject, 4), payload: [] as never }),
  )
  throws(store.repository, (tx) => tx.settle(secondInvocation, 'unknown', { invalid: true }))
  throws(store.repository, (tx) => tx.settle(secondInvocation, 'succeeded', null))
  assert.equal(readInvocation(store.repository, 'call/secondary')?.outcome, 'pending')
  assert.equal(readApproval(store.repository, 'approval/wrong'), null)
  assert.equal(readApproval(store.repository, 'approval/not-pending'), null)
  assert.equal(readApproval(store.repository, 'approval/bad-payload'), null)
  assert.throws(
    () => store.repository.transaction((tx) => tx.create('team/private', { fn: () => 'v040-private-value' })),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      assert.equal(message.includes('v040-private-value'), false)
      return true
    },
  )
})

const V040_SUBJECT = 'team/hot-journal'
const V040_VALUE = { state: 'original', count: 1 }
const V040_JOURNAL_MAGIC = Buffer.from([0xd9, 0xd5, 0x05, 0xf9, 0x20, 0xa1, 0x63, 0xd7])
type HotWorld = Readonly<{
  home: string
  workspace: string
  instanceId: string
  databasePath: string
  journalPath: string
  expected: ReturnType<typeof inspect>
}>

function inspect(db: DatabaseSync) {
  const tables = ['approvals', 'bindings', 'events', 'identity', 'invocations', 'subjects'] as const
  const counts = Object.fromEntries(tables.map((name) => [name, Number(db.prepare(`SELECT count(*) AS n FROM ${name}`).get()?.n)]))
  const rows = (sql: string) => db.prepare(sql).all().map((row) => ({ ...row }))
  return {
    counts,
    subjects: rows('SELECT subject, revision, applied_revision, value_json, pending_intent_json FROM subjects ORDER BY subject'),
    events: rows('SELECT subject, sequence, event_json FROM events ORDER BY subject, sequence'),
  }
}

async function hotWorld(label: string): Promise<HotWorld> {
  const home = await newHome(`v040-${label}-home`)
  const workspace = await newHome(`v040-${label}-workspace`)
  const directory = join(home, 'dsh-team-v040')
  const databasePath = join(directory, 'team.sqlite')
  const journalPath = join(directory, 'team.sqlite-journal')
  const initial = openStore({ home, workspace, mode: 'initialize' })
  const instanceId = initial.instanceId
  const expected = (() => {
    try {
      assert.equal(Number(initial.db.prepare('PRAGMA application_id').get()?.application_id), 0x44534834)
      assert.equal(Number(initial.db.prepare('PRAGMA user_version').get()?.user_version), 3)
      assert.equal(String(initial.db.prepare('PRAGMA journal_mode').get()?.journal_mode), 'delete')
      initial.repository.transaction((tx) => {
        tx.create(V040_SUBJECT, V040_VALUE)
        tx.append(V040_SUBJECT, 'event-1', 'baseline', V040_VALUE)
      })
      return inspect(initial.db)
    } finally { initial.close() }
  })()
  const control = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })
  try {
    assert.deepEqual(inspect(control.db), expected)
    assert.equal(existsSync(journalPath), false, 'control reopen must be clean')
  } finally { control.close() }
  const before = readFileSync(databasePath)
  const storageUrl = import.meta.resolve('@dsh-agent-team/storage')
  const childSource = `
import { existsSync } from 'node:fs'
import { openStore } from ${JSON.stringify(storageUrl)}
const store = openStore(${JSON.stringify({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })})
store.db.exec('PRAGMA cache_size = 4; PRAGMA cache_spill = ON; BEGIN IMMEDIATE')
store.db.prepare('UPDATE subjects SET revision = 2, applied_revision = 2, value_json = ? WHERE subject = ?').run(${JSON.stringify(JSON.stringify({ state: 'uncommitted' }))}, ${JSON.stringify(V040_SUBJECT)})
const add = store.db.prepare('INSERT INTO subjects (subject, revision, value_json, pending_intent_json, applied_revision) VALUES (?, 1, ?, NULL, 1)')
const filler = 'x'.repeat(6144)
for (let index = 0; index < 600; index += 1) add.run('crash:' + String(index).padStart(4, '0'), JSON.stringify({ index, filler }))
if (!existsSync(${JSON.stringify(journalPath)})) process.exit(2)
process.exit(0)
`
  const crash = spawnSync(process.execPath, ['--input-type=module', '-e', childSource], { cwd: home, encoding: 'utf8', timeout: 30_000 })
  assert.equal(crash.status, 0, `aborting child failed: ${String(crash.error ?? crash.stderr)}`)
  assert.equal(crash.signal, null)
  assert.equal(existsSync(journalPath), true, 'abort must leave a hot rollback journal')
  const journal = readFileSync(journalPath)
  assert.ok(journal.length >= 512 && journal.subarray(0, 8).equals(V040_JOURNAL_MAGIC), 'journal must contain spilled pages')
  const sectorSize = journal.readUInt32BE(20)
  const pageSize = journal.readUInt32BE(24)
  assert.ok(journal.length >= sectorSize + pageSize + 4, 'journal must contain a spilled page record')
  assert.ok(!readFileSync(databasePath).equals(before), 'uncommitted pages must have reached the database file')
  return { home, workspace, instanceId, databasePath, journalPath, expected }
}

function bytes(world: HotWorld) {
  return {
    database: readFileSync(world.databasePath),
    journal: readFileSync(world.journalPath),
    marker: readFileSync(join(world.home, 'dsh-team-v040', 'format.json')),
  }
}
function rejected(world: HotWorld, expected?: RegExp): void {
  const before = bytes(world)
  const resume = () => openStore({ home: world.home, workspace: world.workspace, mode: 'resume', expectedInstanceId: world.instanceId })
  if (expected === undefined) assert.throws(resume)
  else assert.throws(resume, expected)
  const after = bytes(world)
  assert.ok(after.database.equals(before.database), 'rejected recovery modified the database')
  assert.ok(after.journal.equals(before.journal), 'rejected recovery modified the journal')
  assert.ok(after.marker.equals(before.marker), 'rejected recovery modified the marker')
}
test('R4.0 hot journal restores committed state after a real process crash', async () => {
  const world = await hotWorld('recovery')
  const recovered = openStore({ home: world.home, workspace: world.workspace, mode: 'resume', expectedInstanceId: world.instanceId })
  try {
    assert.equal(existsSync(world.journalPath), false, 'recovery must retire the hot journal')
    assert.deepEqual(inspect(recovered.db), world.expected)
    assert.equal(String(recovered.db.prepare('PRAGMA quick_check').get()?.quick_check), 'ok')
    assert.deepEqual(readSubject(recovered.repository, V040_SUBJECT)?.value, V040_VALUE)
  } finally { recovered.close() }
  const reopened = openStore({ home: world.home, workspace: world.workspace, mode: 'resume', expectedInstanceId: world.instanceId })
  try {
    assert.deepEqual(inspect(reopened.db), world.expected)
    assert.equal(existsSync(world.journalPath), false)
  } finally { reopened.close() }
})
test('R4.0 truncated or damaged hot journal is rejected without changing originals', async () => {
  const truncatedWorld = await hotWorld('truncated')
  const journal = readFileSync(truncatedWorld.journalPath)
  const sectorSize = journal.readUInt32BE(20)
  const pageSize = journal.readUInt32BE(24)
  const truncated = Buffer.from(journal.subarray(0, sectorSize + pageSize))
  truncated.writeUInt32BE(1, 8)
  writeFileSync(truncatedWorld.journalPath, truncated)
  rejected(truncatedWorld, /truncated team journal/)
  const damagedWorld = await hotWorld('damaged')
  const damaged = Buffer.from(readFileSync(damagedWorld.journalPath))
  const sector = damaged.readUInt32BE(20)
  const page = damaged.readUInt32BE(24)
  const offset = sector + 4 + page - 1
  damaged.writeUInt8(damaged.readUInt8(offset) ^ 0xff, offset)
  writeFileSync(damagedWorld.journalPath, damaged)
  rejected(damagedWorld)
})

const SESSION = 'checks/session/\u{1F600}'
const SUBJECT = 'checks/subject/\u{1F600}'
const linkFor = (store: Store, sessionId = SESSION, team = 'checks/team', member = 'checks/member', instanceId = store.instanceId): Link => ({ sessionId, instanceId, role: 'leader', team, member })
function clean(run: () => unknown, secret: string): void {
  assert.throws(run, (error: unknown) => error instanceof Error && !error.message.includes(secret))
}

function verifyRecords(store: ReturnType<typeof openStore>): void {
  const repo = store.repository
  const link = linkFor(store)
  repo.transaction((tx) => tx.bind(link))
  const loaded = repo.transaction((tx) => tx.binding(SESSION))
  assert.deepEqual(loaded, link); assert.ok(loaded !== null && Object.isFrozen(loaded))
  assert.throws(() => repo.transaction((tx) => tx.bind(link)))
  assert.throws(() => repo.transaction((tx) => tx.bind(linkFor(store, 'checks/other'))))
  assert.throws(() => repo.transaction((tx) => tx.bind(linkFor(store, 'checks/instance', 'checks/foreign-team', 'checks/foreign-member', '00000000-0000-4000-8000-000000000000'))))
  const record = repo.transaction((tx) => tx.create(SUBJECT, { label: 'café 😀' }))
  assert.deepEqual(repo.transaction((tx) => tx.get(SUBJECT)), record)
  assert.throws(() => repo.transaction((tx) => tx.create('checks/bad/\uD800', {})))
  assert.equal(repo.transaction((tx) => tx.get('checks/bad/\uFFFD')), null)
  assert.throws(() => repo.transaction((tx) => tx.bind(linkFor(store, 'checks/bad/\uD800', 'checks/bad-team', 'checks/bad-member'))))
  let escaped: Transaction | undefined
  repo.transaction((tx) => { escaped = tx })
  assert.ok(escaped !== undefined)
  const stale = escaped
  assert.throws(() => stale.create('checks/escaped', {}))
  assert.equal(repo.transaction((tx) => tx.get('checks/escaped')), null)
  assert.throws(() => repo.transaction((tx) => {
    tx.create('checks/async', { value: 1 })
    return Promise.resolve('later')
  }))
  assert.equal(repo.transaction((tx) => tx.get('checks/async')), null)
  const secret = 'proxy-private-detail'
  const handlers: readonly ProxyHandler<Record<string, unknown>>[] = [
    { getPrototypeOf: () => { throw new Error(secret) } },
    { ownKeys: () => { throw new Error(secret) } },
    { ownKeys: () => ['field'], getOwnPropertyDescriptor: () => { throw new Error(secret) } },
  ]
  for (const handler of handlers) {
    const value = new Proxy<Record<string, unknown>>({}, handler)
    clean(() => repo.transaction((tx) => tx.create('checks/proxy', value)), secret)
  }
  assert.equal(repo.transaction((tx) => tx.get('checks/proxy')), null)
  const rollback = linkFor(store, 'checks/rollback', 'checks/rollback-team', 'checks/rollback-member')
  assert.throws(() => repo.transaction((tx) => {
    tx.bind(rollback)
    try { tx.bind(rollback) } catch {}
  }))
  assert.equal(repo.transaction((tx) => tx.binding('checks/rollback')), null)
  assert.doesNotThrow(() => { store.close(); store.close() })
  assert.throws(() => repo.transaction((tx) => tx.get(SUBJECT)))
}

function verifyReopened(store: ReturnType<typeof openStore>): void {
  const repo = store.repository
  const loaded = repo.transaction((tx) => tx.binding(SESSION))
  assert.deepEqual(loaded, linkFor(store)); assert.ok(loaded !== null && Object.isFrozen(loaded))
  const record = repo.transaction((tx) => tx.get(SUBJECT))
  assert.deepEqual(record, { subject: SUBJECT, revision: 1, appliedRevision: 1, value: { label: 'café 😀' }, pending: null })
  assert.equal(repo.transaction((tx) => tx.get('checks/async')), null)
}

type Store = ReturnType<typeof openStore>
type Corruption = (db: Store['db'], store: Store) => void

function invalidSeed(store: Store): void {
  store.repository.transaction((tx) => {
    const subject = tx.create('invalid/subject', { ok: true })
    const approval = tx.decide(tx.request({
      id: 'invalid/approval', subject: 'invalid/subject', revision: 1,
      intentDigest: 'invalid-digest', status: 'pending', payload: { ok: true },
    }), 'approved')
    const invocation = tx.consume(approval, 'invalid/call')
    tx.settle(invocation, 'succeeded', { ok: true })
    tx.change(subject, { ok: false }, { reason: 'pending' })
    tx.append('invalid/subject', 'invalid/event', 'changed', { ok: false })
    tx.bind({
      sessionId: 'invalid/session', instanceId: store.instanceId,
      role: 'leader', team: 'invalid/team', member: 'invalid/member',
    })
  })
}

async function invalidCase(name: string, corrupt?: Corruption): Promise<void> {
  const home = await newHome('invalid-row-home')
  const workspace = await newHome('invalid-row-workspace')
  const initial = openStore({ home, workspace, mode: 'initialize' })
  const instanceId = initial.instanceId
  try {
    invalidSeed(initial)
    corrupt?.(initial.db, initial)
  } finally { initial.close() }
  const database = join(home, 'dsh-team-v040', 'team.sqlite')
  const before = readFileSync(database)
  const resume = () => openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })
  if (corrupt === undefined) {
    const reopened = resume()
    try {
      const read = reopened.repository.transaction((tx) => ({
        subject: tx.get('invalid/subject'), events: tx.events('invalid/subject'),
        approval: tx.approval('invalid/approval'), invocation: tx.invocation('invalid/call'),
        binding: tx.binding('invalid/session'),
      }))
      assert.deepEqual([
        read.subject?.revision, read.subject?.appliedRevision, read.events[0]?.id,
        read.approval?.revision, read.approval?.status, read.invocation?.outcome,
        read.invocation?.result, read.binding?.member,
      ], [2, 1, 'invalid/event', 1, 'consumed', 'succeeded', { ok: true }, 'invalid/member'])
      assert.deepEqual(read.subject?.pending, { reason: 'pending' })
    } finally { reopened.close() }
    return
  }
  assert.throws(resume, Error, name)
  assert.ok(readFileSync(database).equals(before), `resume mutated database: ${name}`)
}

test('R4.0 resume enforces committed row invariants before returning a repository', async () => {
  const cases: readonly (readonly [string, Corruption?])[] = [
    ['valid', undefined],
    ['revision-zero', (db) => {
      db.exec(`DELETE FROM invocations; DELETE FROM approvals; UPDATE subjects SET revision = 0, applied_revision = 0, pending_intent_json = NULL WHERE subject = 'invalid/subject'`)
    }],
    ['pending-applied-zero', (db) => {
      db.exec(`DELETE FROM invocations; DELETE FROM approvals; UPDATE subjects SET revision = 1, applied_revision = 0 WHERE subject = 'invalid/subject'`)
    }],
    ['duplicate-event-id', (db) => {
      db.prepare(`INSERT INTO events (subject, sequence, event_json) VALUES ('invalid/subject', 2, ?)`).run('{"body":{},"id":"invalid/event","type":"changed"}')
    }],
    ['subject-payload', (db) => {
      db.prepare(`UPDATE subjects SET value_json = ? WHERE subject = 'invalid/subject'`).run('{ "ok": false }')
    }],
    ['event-payload', (db) => {
      db.prepare(`UPDATE events SET event_json = ? WHERE subject = 'invalid/subject' AND sequence = 1`).run('{"body":{"ok":false},"extra":true,"id":"invalid/event","type":"changed"}')
    }],
    ['approval-payload', (db) => {
      db.prepare(`UPDATE approvals SET payload_json = ? WHERE id = 'invalid/approval'`).run('{ "ok": true }')
    }],
    ['invocation-payload', (db) => {
      db.prepare(`UPDATE invocations SET result_json = ? WHERE call_id = 'invalid/call'`).run('{ "ok": true }')
    }],
    ['binding-duplicate-seat', (db, store) => {
      db.prepare(`INSERT INTO bindings (session_id, instance_id, role, team, member) VALUES (?, ?, 'leader', ?, ?)`)
        .run('invalid/session-2', store.instanceId, 'invalid/team', 'invalid/member')
    }],
    ['approval-pending-revision', (db) => {
      db.prepare(`UPDATE approvals SET revision = 2 WHERE id = 'invalid/approval'`).run()
    }],
    ['approval-future-revision', (db) => {
      db.prepare(`UPDATE approvals SET revision = 3 WHERE id = 'invalid/approval'`).run()
    }],
  ]
  for (const [name, corrupt] of cases) await invalidCase(name, corrupt)
})
