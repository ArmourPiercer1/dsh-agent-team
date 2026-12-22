import { DatabaseSync as DbDatabase } from 'node:sqlite'
import { openSync, closeSync, constants, lstatSync as dbLstatSync, mkdirSync as dbMkdirSync, realpathSync as dbRealpathSync } from 'node:fs'
import type { BigIntStats as DbBigIntStats } from 'node:fs'
import { isAbsolute as dbIsAbsolute, join as dbJoin, resolve as dbResolve } from 'node:path'
import { randomBytes } from "node:crypto"
import type { GuardConfig } from "./config.ts"
import { previewConfig, type SandboxAvailability } from "./preview.ts"

export type Challenge = Readonly<{
  token: string
  preview: string
  digest: string
  expires: number
}>

export function createGuardTrust(home: string, read: () => GuardConfig, stop: () => void, userId: string, sandbox?: () => SandboxAvailability): Readonly<{
  begin(): Challenge | undefined
  confirm(challenge: Challenge): void
  cancel(): void
  current(): GuardConfig
  bind<Args extends unknown[], Result>(call: (...args: Args) => Result): (...args: Args) => Result
  close(): void
}> {
  type Binding = Readonly<{ user: string; workspace: string; rootId: string; sourceId: string; source: string; host: string; session: string; generation: number; revision: number; configDigest: string; previewDigest: string }>
  type Pending = Readonly<{ challenge: Challenge; binding: Binding; revision: number }>
  type Active = Readonly<{ config: GuardConfig; binding: Binding; revision: number }>
  type Fresh = Readonly<{ config: GuardConfig; preview: Readonly<{ text: string; digest: string }>; binding: Binding }>
  type Inspected = Readonly<{ revision: number; trusted: boolean }>
  const store = createTrustStore(home, userId)
  const maxAgeMs = 300_000
  let active: Active | undefined
  let pending: Pending | undefined
  let closed = false
  let busy = false
  let failure: Readonly<{ error: unknown }> | undefined
  const poison = (error: unknown): never => { failure = Object.freeze({ error }); throw error }
  const stopActive = (): void => {
    const running = active
    active = undefined; pending = undefined
    if (running !== undefined) { try { stop() } catch (error) { poison(error) } }
  }
  const suspend = (error: unknown): never => { stopActive(); throw error }
  const same = (left: Binding, right: Binding): boolean => (Object.keys(left) as Array<keyof Binding>).every(key => left[key] === right[key])
  const fresh = (): Fresh => {
    const config: GuardConfig | undefined = read()
    if (!config?.context?.subject || config.context.subject.product !== "guard") throw new Error("guard trust requires a guard session")
    const { context } = config, subject = context.subject
    const preview = previewConfig(config, sandbox?.())
    const binding: Binding = Object.freeze({
      user: userId, workspace: context.workspace, rootId: config.rootId, sourceId: config.sourceId, source: config.source,
      host: subject.host, session: subject.session, generation: subject.generation, revision: context.revision,
      configDigest: config.digest, previewDigest: preview.digest,
    })
    return Object.freeze({ config, preview, binding })
  }
  const beginNow = (): Challenge | undefined => {
    pending = undefined
    let next: Fresh
    try { next = fresh() } catch (error) { if (active !== undefined) return suspend(error); throw error }
    let state: Inspected
    try { state = store.inspect(next.config, next.binding.previewDigest) } catch (error) { if (active !== undefined) return suspend(error); throw error }
    if (state.trusted) {
      if (active !== undefined && same(active.binding, next.binding) && active.revision === state.revision) return undefined
      stopActive()
      active = Object.freeze({ config: next.config, binding: next.binding, revision: state.revision })
      return undefined
    }
    if (active !== undefined) stopActive()
    const challenge: Challenge = Object.freeze({
      token: randomBytes(32).toString("hex"), preview: next.preview.text, digest: next.preview.digest,
      expires: Date.now() + maxAgeMs,
    })
    pending = Object.freeze({ challenge, binding: next.binding, revision: state.revision })
    return challenge
  }
  const confirmNow = (challenge: Challenge): void => {
    const entry = pending
    if (entry === undefined || entry.challenge !== challenge) throw new Error("guard confirmation challenge is invalid or already used")
    pending = undefined
    if (Date.now() >= challenge.expires) throw new Error("guard confirmation challenge has expired")
    const next = fresh()
    if (!same(entry.binding, next.binding)) throw new Error("guard configuration or effective preview changed; begin a new confirmation")
    const revision = store.approve(next.config, next.binding.previewDigest, entry.revision)
    if (!Number.isSafeInteger(revision) || revision !== entry.revision + 1) throw new Error("trust store did not apply the expected revision")
    active = Object.freeze({ config: next.config, binding: next.binding, revision })
  }
  const cancelNow = (): void => { stopActive() }
  const currentNow = (): GuardConfig => {
    const running = active
    if (running === undefined) throw new Error("guard session is not active; begin an explicit reload")
    let next: Fresh
    try { next = fresh() } catch (error) { return suspend(error) }
    if (!same(running.binding, next.binding)) return suspend(new Error("guard session identity or configuration changed; reload required"))
    let state: Inspected
    try { state = store.inspect(next.config, next.binding.previewDigest) } catch (error) { return suspend(error) }
    if (!state.trusted) return suspend(new Error("guard configuration is no longer trusted; reload required"))
    if (state.revision !== running.revision) return suspend(new Error("guard trust revision changed; reload required"))
    return running.config
  }
  const closeNow = (): void => {
    if (closed) return
    const running = active
    active = undefined; pending = undefined
    closed = true
    try { if (running !== undefined) stop() } catch (error) { poison(error) } finally { store.close() }
  }
  const run = <T>(action: () => T, closing = false): T => {
    if (failure !== undefined) throw failure.error
    if (busy) throw new Error("guard trust operation is in progress")
    if (closed && !closing) throw new Error("guard trust session is closed")
    busy = true
    try { return action() } finally { busy = false }
  }
  return Object.freeze({
    begin: () => run(beginNow),
    confirm: (challenge: Challenge) => run(() => confirmNow(challenge)),
    cancel: () => run(cancelNow),
    current: () => run(currentNow),
    // Capture one activation. A stale callback must not stop or borrow a later session.
    bind<Args extends unknown[], Result>(call: (...args: Args) => Result) {
      const lease = run(() => { currentNow(); return active })
      return (...args: Args): Result => {
        if (!lease || active !== lease) throw new Error('guard activation has expired')
        run(currentNow)
        return call(...args)
      }
    },
    close: () => run(closeNow, true),
  })
}


const dbDirName = 'dsh-session-guard'
const dbFileName = 'trust.sqlite'
const dbPreset = 'dsh-session-guard'
const dbSchemaVersion = 1
const dbApplicationId = 0x44534831
const dbMaxText = 4096
const dbSchemaSql = `CREATE TABLE db_guard_trust (user_id TEXT NOT NULL CHECK(length(user_id) > 0), root_id TEXT NOT NULL CHECK(length(root_id) > 0), preset TEXT NOT NULL CHECK(preset = 'dsh-session-guard'), revision INTEGER NOT NULL CHECK(revision > 0), source_id TEXT NOT NULL CHECK(length(source_id) > 0), content_digest TEXT NOT NULL CHECK(length(content_digest) > 0), effective_digest TEXT NOT NULL CHECK(length(effective_digest) > 0), confirmed_at INTEGER NOT NULL CHECK(confirmed_at >= 0), PRIMARY KEY(user_id, root_id, preset)) STRICT, WITHOUT ROWID`

type DbKey = Readonly<{ userId: string; rootId: string; sourceId: string; contentDigest: string; effectiveDigest: string }>
type DbRecord = Readonly<{ revision: number; sourceId: string; contentDigest: string; effectiveDigest: string }>
type DbState = Readonly<{ exists: boolean; revision: number; trusted: boolean }>

function dbFail(message: string): never { throw new Error(message) }
function dbSanitize(error: unknown): never {
  if (error instanceof Error && error.message.startsWith('trust store ')) throw error
  return dbFail('trust store operation failed')
}
function dbErrno(error: unknown): string | undefined {
  if (error === null || typeof error !== 'object' || !('code' in error)) return undefined
  return typeof error.code === 'string' ? error.code : undefined
}
function dbText(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > dbMaxText || /[\u0000-\u001f\u007f]/.test(value)) {
    return dbFail('trust store contains invalid data')
  }
  return value
}
function dbEuid(): number { if (!process.geteuid) dbFail('trust store requires POSIX ownership'); return process.geteuid() }
function dbIsPrivate(info: DbBigIntStats): boolean { return Number(info.uid) === dbEuid() && (info.mode & 0o077n) === 0n }

function dbHome(home: string): void {
  let info: DbBigIntStats
  try { info = dbLstatSync(home, { bigint: true }) } catch { return dbFail('trust store home is unavailable') }
  let real: string
  try { real = dbRealpathSync(home) } catch { return dbFail('trust store home is unavailable') }
  if (!info.isDirectory() || info.isSymbolicLink() || !dbIsPrivate(info) || real !== home) dbFail('trust store home is not private')
}
function dbGuardDirectory(home: string): string | undefined {
  const guardDir = dbJoin(home, dbDirName)
  let info: DbBigIntStats
  try { info = dbLstatSync(guardDir, { bigint: true }) } catch (error) {
    if (dbErrno(error) === 'ENOENT') return undefined
    return dbFail('trust store directory is unavailable')
  }
  let real: string
  try { real = dbRealpathSync(guardDir) } catch { return dbFail('trust store directory is unavailable') }
  if (!info.isDirectory() || info.isSymbolicLink() || !dbIsPrivate(info) || (info.mode & 0o7777n) !== 0o700n || real !== guardDir) {
    dbFail('trust store directory is not private')
  }
  return guardDir
}
function dbEnsureDirectory(home: string): string {
  const existing = dbGuardDirectory(home)
  if (existing !== undefined) return existing
  const guardDir = dbJoin(home, dbDirName)
  try { dbMkdirSync(guardDir, { mode: 0o700 }) } catch (error) {
    if (dbErrno(error) !== 'EEXIST') dbFail('trust store directory cannot be created')
  }
  if (dbGuardDirectory(home) === undefined) dbFail('trust store directory is unavailable')
  return guardDir
}
function dbRejectSidecars(path: string): void {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    try { dbLstatSync(path + suffix); dbFail('trust store uses unsupported sidecar storage') } catch (error) {
      if (dbErrno(error) !== 'ENOENT') dbSanitize(error)
    }
  }
}
function dbDatabaseStamp(path: string): string | undefined {
  let info: DbBigIntStats
  try { info = dbLstatSync(path, { bigint: true }) } catch (error) {
    if (dbErrno(error) === 'ENOENT') return undefined
    return dbFail('trust store file is unavailable')
  }
  let real: string
  try { real = dbRealpathSync(path) } catch { return dbFail('trust store file is unavailable') }
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1n || !dbIsPrivate(info) || (info.mode & 0o7777n) !== 0o600n || real !== path) {
    dbFail('trust store file is not private')
  }
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
}
function dbJournalMode(database: DbDatabase): void {
  const row = database.prepare('PRAGMA journal_mode').get() as Record<string, unknown> | undefined
  if (typeof row?.journal_mode !== 'string' || row.journal_mode.toLowerCase() !== 'delete') dbFail('trust store journal mode is unsupported')
}
function dbValidateDatabase(database: DbDatabase): void {
  const integrity = database.prepare('PRAGMA integrity_check').all() as ReadonlyArray<Record<string, unknown>>
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') dbFail('trust store is damaged')
  dbJournalMode(database)
  const version = database.prepare('PRAGMA user_version').get() as Record<string, unknown> | undefined
  const application = database.prepare('PRAGMA application_id').get() as Record<string, unknown> | undefined
  if (version?.user_version !== dbSchemaVersion || application?.application_id !== dbApplicationId) dbFail('trust store schema version is unsupported')
  const schema = database.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all() as ReadonlyArray<Record<string, unknown>>
  const entry = schema[0]
  if (schema.length !== 1 || entry === undefined || entry.type !== 'table' || entry.name !== 'db_guard_trust' || entry.tbl_name !== 'db_guard_trust' || entry.sql !== dbSchemaSql) {
    dbFail('trust store schema is invalid')
  }
}
function dbIsBlank(database: DbDatabase): boolean {
  const count = database.prepare("SELECT count(*) AS count FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").get() as Record<string, unknown> | undefined
  const version = database.prepare('PRAGMA user_version').get() as Record<string, unknown> | undefined
  const application = database.prepare('PRAGMA application_id').get() as Record<string, unknown> | undefined
  return count?.count === 0 && version?.user_version === 0 && application?.application_id === 0
}
function dbInitializeDatabase(database: DbDatabase): void {
  database.exec(dbSchemaSql)
  database.exec(`PRAGMA application_id = ${dbApplicationId}`)
  database.exec(`PRAGMA user_version = ${dbSchemaVersion}`)
}
function dbReadRecord(database: DbDatabase, key: DbKey): DbRecord | undefined {
  const row = database.prepare('SELECT user_id, root_id, preset, revision, source_id, content_digest, effective_digest, confirmed_at FROM db_guard_trust WHERE user_id = ? AND root_id = ? AND preset = ?')
    .get(key.userId, key.rootId, dbPreset) as Record<string, unknown> | undefined
  if (row === undefined) return undefined
  if (row.user_id !== key.userId || row.root_id !== key.rootId || row.preset !== dbPreset || typeof row.revision !== 'number' ||
    !Number.isSafeInteger(row.revision) || row.revision < 1 || typeof row.confirmed_at !== 'number' || !Number.isSafeInteger(row.confirmed_at) || row.confirmed_at < 0) {
    dbFail('trust store record is invalid')
  }
  return Object.freeze({ revision: row.revision, sourceId: dbText(row.source_id), contentDigest: dbText(row.content_digest), effectiveDigest: dbText(row.effective_digest) })
}
function dbInspectState(home: string, key: DbKey): DbState {
  dbHome(home)
  const guardDir = dbGuardDirectory(home)
  if (guardDir === undefined) return Object.freeze({ exists: false, revision: 0, trusted: false })
  const path = dbJoin(guardDir, dbFileName)
  dbRejectSidecars(path)
  const before = dbDatabaseStamp(path)
  if (before === undefined) return Object.freeze({ exists: false, revision: 0, trusted: false })
  let database: DbDatabase | undefined
  try {
    database = new DbDatabase(path, { readOnly: true })
    database.exec('PRAGMA busy_timeout = 5000')
    dbValidateDatabase(database)
    const record = dbReadRecord(database, key)
    const revision = record?.revision ?? 0
    const trusted = record !== undefined && record.sourceId === key.sourceId && record.contentDigest === key.contentDigest && record.effectiveDigest === key.effectiveDigest
    return Object.freeze({ exists: true, revision, trusted })
  } finally {
    if (database !== undefined) database.close()
    if (dbDatabaseStamp(path) !== before) dbFail('trust store changed while inspected')
  }
}
function dbApproveState(home: string, key: DbKey, expected: number): number {
  const preview = dbInspectState(home, key)
  if (preview.revision !== expected) dbFail('trust store revision is stale')
  const path = dbJoin(dbEnsureDirectory(home), dbFileName)
  dbRejectSidecars(path)
  let database: DbDatabase | undefined
  try {
    if (!preview.exists) {
      const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
      closeSync(fd)
    }
    dbDatabaseStamp(path)
    database = new DbDatabase(path)
    database.exec('PRAGMA busy_timeout = 5000')
    database.exec('PRAGMA trusted_schema = OFF')
    dbDatabaseStamp(path)
    database.exec('BEGIN IMMEDIATE')
    let committed = false
    try {
      dbJournalMode(database)
      if (!preview.exists && dbIsBlank(database)) dbInitializeDatabase(database)
      dbValidateDatabase(database)
      const record = dbReadRecord(database, key)
      const current = record?.revision ?? 0
      if (current !== expected) dbFail('trust store revision is stale')
      const next = current + 1
      if (!Number.isSafeInteger(next)) dbFail('trust store revision is exhausted')
      const now = Date.now()
      if (record === undefined) {
        const result = database.prepare('INSERT INTO db_guard_trust (user_id, root_id, preset, revision, source_id, content_digest, effective_digest, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(key.userId, key.rootId, dbPreset, next, key.sourceId, key.contentDigest, key.effectiveDigest, now)
        if (Number(result.changes) !== 1) dbFail('trust store revision is stale')
      } else {
        const result = database.prepare('UPDATE db_guard_trust SET revision = ?, source_id = ?, content_digest = ?, effective_digest = ?, confirmed_at = ? WHERE user_id = ? AND root_id = ? AND preset = ? AND revision = ?')
          .run(next, key.sourceId, key.contentDigest, key.effectiveDigest, now, key.userId, key.rootId, dbPreset, expected)
        if (Number(result.changes) !== 1) dbFail('trust store revision is stale')
      }
      database.exec('COMMIT')
      committed = true
      return next
    } finally {
      if (!committed) try { database.exec('ROLLBACK') } catch {}
    }
  } finally {
    if (database !== undefined) database.close()
  }
}

function createTrustStore(homeInput: string, userId: string): Readonly<{
  inspect(config: GuardConfig, digest: string): Readonly<{ revision: number; trusted: boolean }>
  approve(config: GuardConfig, digest: string, expected: number): number
  close(): void
}> {
  if (typeof homeInput !== 'string' || !dbIsAbsolute(homeInput) || homeInput.includes('\0') || homeInput.length > 8192) dbFail('trust store home is invalid')
  const home = dbResolve(homeInput)
  const ownerId = dbText(userId)
  dbHome(home)
  let closed = false
  const assertOpen = (): void => { if (closed) dbFail('trust store is closed') }
  const makeKey = (config: GuardConfig, digest: string): DbKey => {
    if (config === null || typeof config !== 'object') dbFail('trust store configuration is invalid')
    const workspace = config.context.workspace
    if (workspace === home || workspace.startsWith(home + '/') || home.startsWith(workspace + '/')) dbFail('trust store overlaps workspace')
    return Object.freeze({ userId: ownerId, rootId: dbText(config.rootId), sourceId: dbText(config.sourceId), contentDigest: dbText(config.digest), effectiveDigest: dbText(digest) })
  }
  return Object.freeze({
    inspect(config: GuardConfig, digest: string): Readonly<{ revision: number; trusted: boolean }> {
      try {
        assertOpen()
        const state = dbInspectState(home, makeKey(config, digest))
        return Object.freeze({ revision: state.revision, trusted: state.trusted })
      } catch (error) { return dbSanitize(error) }
    },
    approve(config: GuardConfig, digest: string, expected: number): number {
      try {
        assertOpen()
        if (!Number.isSafeInteger(expected) || expected < 0) dbFail('trust store revision is invalid')
        return dbApproveState(home, makeKey(config, digest), expected)
      } catch (error) { return dbSanitize(error) }
    },
    close(): void { closed = true },
  })
}
