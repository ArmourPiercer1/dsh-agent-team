import { isUtf8 } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  fchmodSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  rmSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import type { Stats } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Location } from './location.ts'
import { initializeSchema, verifySchema } from './schema.ts'

const DOMAIN = 'dsh-team-v040'
const DATABASE = 'team.sqlite'
const MARKER = 'format.json'
const JOURNAL = 'team.sqlite-journal'
const APPLICATION_ID = 0x44534834
const SCHEMA_VERSION = 3
const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'latin1')
const JOURNAL_MAGIC = Buffer.from([0xd9, 0xd5, 0x05, 0xf9, 0x20, 0xa1, 0x63, 0xd7])
const UUID_TEXT = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
const MARKER_PATTERN = new RegExp(
  '^\\{"domain":"' + DOMAIN + '","schema":' + SCHEMA_VERSION + ',"instanceId":"(' + UUID_TEXT + ')"\\}\\n?$',
)
const OWNER = process.getuid?.()
const CHUNK = 64 * 1024
const READ_ONLY = constants.O_RDONLY | constants.O_NOFOLLOW
const CREATE_FILE = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW
const OPEN_DIRECTORY = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW

type FileStamp = Readonly<{ size: number; digest: string }>
type Recovery = Readonly<{ database: FileStamp; journal: FileStamp; restored: FileStamp }>

function optionalLstat(path: string): Stats | undefined {
  return lstatSync(path, { throwIfNoEntry: false })
}

function sameInode(left: Stats, right: Stats): boolean {
  return left.dev === right.dev && left.ino === right.ino
}

function assertPrivateFile(stats: Stats, label: string): void {
  if (!stats.isFile() || stats.uid !== OWNER || stats.nlink !== 1 || (stats.mode & 0o7777) !== 0o600) {
    throw new Error(`${label} must be a private regular file`)
  }
}

function directoryState(fd: number, path: string, expected?: Stats): Stats {
  const held = fstatSync(fd)
  const named = lstatSync(path)
  const info = expected ?? held
  if (
    !held.isDirectory() ||
    !sameInode(info, held) ||
    !sameInode(held, named) ||
    held.uid !== OWNER ||
    (held.mode & 0o7777) !== 0o700
  ) {
    throw new Error('team storage directory changed during publication')
  }
  return info
}

function readChunk(fd: number, buffer: Buffer): number {
  let total = 0
  while (total < buffer.length) {
    const count = readSync(fd, buffer, total, buffer.length - total, null)
    if (count === 0) break
    total += count
  }
  return total
}

function writeAll(fd: number, buffer: Buffer): void {
  let written = 0
  while (written < buffer.length) written += writeSync(fd, buffer, written, buffer.length - written)
}

function withPrivate<T>(path: string, flags: number, label: string, run: (fd: number, stats: Stats) => T): T {
  const fd = openSync(path, flags)
  try {
    const stats = fstatSync(fd)
    assertPrivateFile(stats, label)
    const result = run(fd, stats)
    const after = fstatSync(fd)
    const named = optionalLstat(path)
    if (
      named === undefined ||
      !sameInode(after, stats) ||
      !sameInode(named, after) ||
      after.size !== stats.size ||
      after.mode !== stats.mode ||
      after.uid !== stats.uid ||
      after.nlink !== stats.nlink ||
      after.mtimeMs !== stats.mtimeMs ||
      after.ctimeMs !== stats.ctimeMs
    ) {
      throw new Error(`${label} changed during verification`)
    }
    return result
  } finally {
    closeSync(fd)
  }
}

function scanPrivateFile(fd: number, stats: Stats): FileStamp {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(CHUNK)
  let size = 0
  for (let count = readChunk(fd, buffer); count !== 0; count = readChunk(fd, buffer)) {
    hash.update(buffer.subarray(0, count))
    size += count
  }
  if (size !== stats.size) throw new Error('team storage file changed while hashing')
  return { size, digest: hash.digest('hex') }
}

function copyPrivateFile(source: string, destination: string): FileStamp {
  assertPrivateFile(lstatSync(source), 'team storage file')
  copyFileSync(source, destination, constants.COPYFILE_EXCL)
  chmodSync(destination, 0o600)
  return withPrivate(destination, READ_ONLY, 'private storage copy', (fd, stats) =>
    scanPrivateFile(fd, stats),
  )
}

function pragma(database: DatabaseSync, name: string): unknown {
  const row = database.prepare(`PRAGMA ${name}`).get()
  return row?.[name]
}

function configure(database: DatabaseSync, writable: boolean): void {
  database.exec(
    'PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF' + (writable ? '; PRAGMA synchronous = FULL' : ''),
  )
  if (
    pragma(database, 'foreign_keys') !== 1 ||
    pragma(database, 'trusted_schema') !== 0 ||
    (writable && pragma(database, 'synchronous') !== 2)
  ) {
    throw new Error('cannot configure SQLite safety pragmas')
  }
}

function assertResumeEntries(loc: Location): boolean {
  const expected = [...loc.entries].sort()
  const actual = readdirSync(loc.directory, { encoding: 'utf8' }).sort()
  if (actual.some(name => name !== MARKER && name !== DATABASE && name !== JOURNAL))
    throw new Error('unrecognized team domain entry')
  if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index]))
    throw new Error('team domain changed during inspection')
  if (!actual.includes(MARKER) || !actual.includes(DATABASE)) throw new Error('incomplete team domain')
  return actual.includes(JOURNAL)
}

function readMarker(loc: Location): string {
  loc.check()
  return readMarkerFile(loc.directory)
}

function readMarkerFile(directory: string): string {
  return withPrivate(join(directory, MARKER), READ_ONLY, 'team marker', (fd, stats) => {
    if (stats.size < 1 || stats.size > 256) throw new Error('invalid team marker size')
    const buffer = Buffer.alloc(257)
    const total = readChunk(fd, buffer)
    if (total !== stats.size) throw new Error('invalid team marker size')
    const bytes = buffer.subarray(0, total)
    const instanceId = isUtf8(bytes) ? MARKER_PATTERN.exec(bytes.toString('utf8'))?.[1] : undefined
    if (instanceId === undefined) throw new Error('invalid team marker')
    return instanceId
  })
}

function verifyDatabaseHeader(path: string): number {
  return withPrivate(path, READ_ONLY, 'team database', (fd, stats) => {
    if (stats.size < 100) throw new Error('invalid team database header')
    const header = Buffer.alloc(100)
    if (
      readChunk(fd, header) !== 100 ||
      !header.subarray(0, 16).equals(SQLITE_MAGIC) ||
      header.readUInt8(18) !== 1 ||
      header.readUInt8(19) !== 1 ||
      header.readUInt8(20) !== 0 ||
      header[21] !== 64 ||
      header[22] !== 32 ||
      header[23] !== 32
    ) {
      throw new Error('unsupported team database format')
    }
    const rawPageSize = header.readUInt16BE(16)
    const pageSize = rawPageSize === 1 ? 65536 : rawPageSize
    if (
      pageSize < 512 ||
      pageSize > 65536 ||
      (pageSize & (pageSize - 1)) !== 0 ||
      stats.size % pageSize !== 0
    ) {
      throw new Error('invalid team database page layout')
    }
    if (header.readUInt32BE(60) !== SCHEMA_VERSION || header.readUInt32BE(68) !== APPLICATION_ID)
      throw new Error('dsh-team-v040 database header mismatch')
    return pageSize
  })
}

function verifyJournal(path: string, pageSize: number): void {
  withPrivate(path, READ_ONLY, 'team journal', (fd, stats) => {
    if (stats.size < 512) throw new Error('invalid team journal')
    const header = Buffer.alloc(28)
    if (readChunk(fd, header) !== 28 || !header.subarray(0, 8).equals(JOURNAL_MAGIC))
      throw new Error('invalid team journal')
    const records = header.readUInt32BE(8)
    const sectorSize = header.readUInt32BE(20)
    if (
      header.readUInt32BE(24) !== pageSize ||
      stats.size < sectorSize ||
      sectorSize < 512 ||
      sectorSize > 65536 ||
      (sectorSize & (sectorSize - 1)) !== 0
    )
      throw new Error('invalid team journal')
    if (records !== 0xffffffff) {
      const required = sectorSize + records * (pageSize + 4)
      if (!Number.isSafeInteger(required) || required > stats.size) throw new Error('truncated team journal')
    }
  })
}

type VerifyBinding = (db: DatabaseSync, instanceId: string) => void

// Read-only recognition before loading any tools. Full structural verification
// and journal recovery stay in the workspace-bound open path.
export function checkStoredFormat(directory: string): void {
  readMarkerFile(directory)
  const pageSize = verifyDatabaseHeader(join(directory, DATABASE))
  const journal = join(directory, JOURNAL)
  if (optionalLstat(journal)) verifyJournal(journal, pageSize)
}

function verifyRecovery(loc: Location, instanceId: string, verify?: VerifyBinding): Recovery {
  const databasePath = join(loc.directory, DATABASE)
  const journalPath = join(loc.directory, JOURNAL)
  const temp = mkdtempSync(join(dirname(loc.directory), '.dsh-team-recovery-'))
  const recoveryDatabase = join(temp, DATABASE)
  const recoveryJournal = join(temp, JOURNAL)
  try {
    chmodSync(temp, 0o700)
    const databaseStamp = copyPrivateFile(databasePath, recoveryDatabase)
    const journalStamp = copyPrivateFile(journalPath, recoveryJournal)
    verifyJournal(recoveryJournal, verifyDatabaseHeader(recoveryDatabase))
    openVerified(recoveryDatabase, false, instanceId, verify).close()
    if (optionalLstat(recoveryJournal) !== undefined)
      throw new Error('team journal was not recovered in isolation')
    const restored = withPrivate(recoveryDatabase, READ_ONLY, 'recovered team database', (fd, stats) =>
      scanPrivateFile(fd, stats),
    )
    if (readMarker(loc) !== instanceId) throw new Error('team marker changed before recovery')
    withPrivate(databasePath, READ_ONLY, 'team database', (dbFd, dbInfo) => {
      withPrivate(journalPath, READ_ONLY, 'team journal', (journalFd, journalInfo) => {
        const currentDatabase = scanPrivateFile(dbFd, dbInfo)
        const currentJournal = scanPrivateFile(journalFd, journalInfo)
        if (currentDatabase.size !== databaseStamp.size || currentDatabase.digest !== databaseStamp.digest)
          throw new Error('team database changed before recovery')
        if (currentJournal.size !== journalStamp.size || currentJournal.digest !== journalStamp.digest)
          throw new Error('team journal changed before recovery')
      })
    })
    return { database: databaseStamp, journal: journalStamp, restored }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

function recoverInPlace(
  databasePath: string,
  journalPath: string,
  recovery: Recovery,
  open: () => DatabaseSync,
): DatabaseSync {
  const databaseFd = openSync(databasePath, READ_ONLY)
  let journalFd: number | undefined
  try {
    journalFd = openSync(journalPath, READ_ONLY)
    const databaseStats = fstatSync(databaseFd),
      journalStats = fstatSync(journalFd)
    assertPrivateFile(databaseStats, 'team database')
    assertPrivateFile(journalStats, 'team journal')
    const databaseNow = scanPrivateFile(databaseFd, databaseStats),
      journalNow = scanPrivateFile(journalFd, journalStats)
    if (
      !sameInode(databaseStats, lstatSync(databasePath)) ||
      !sameInode(journalStats, lstatSync(journalPath)) ||
      databaseNow.size !== recovery.database.size ||
      databaseNow.digest !== recovery.database.digest ||
      journalNow.size !== recovery.journal.size ||
      journalNow.digest !== recovery.journal.digest
    ) {
      throw new Error('team storage changed before recovery')
    }
    const db = open()
    try {
      const restored = withPrivate(databasePath, READ_ONLY, 'recovered team database', (fd, stats) => {
        if (!sameInode(stats, databaseStats)) throw new Error('team database changed during recovery')
        return scanPrivateFile(fd, stats)
      })
      if (restored.size !== recovery.restored.size || restored.digest !== recovery.restored.digest)
        throw new Error('team database recovery mismatch')
      if (fstatSync(journalFd).nlink !== 0 || optionalLstat(journalPath) !== undefined)
        throw new Error('team journal was not recovered')
      return db
    } catch (error) {
      db.close()
      throw error
    }
  } finally {
    if (journalFd !== undefined) closeSync(journalFd)
    closeSync(databaseFd)
  }
}

function publishMarker(loc: Location, instanceId: string): void {
  const markerPath = join(loc.directory, MARKER)
  const temporaryPath = join(loc.directory, '.format-' + randomUUID().replaceAll('-', '') + '.tmp')
  const directory = openSync(loc.directory, OPEN_DIRECTORY)
  let directoryInfo: Stats | undefined
  let fd: number | undefined
  let pinned: Stats | undefined
  const fixed = (): void => {
    directoryInfo = directoryState(directory, loc.directory, directoryInfo)
  }
  try {
    loc.check()
    fixed()
    fd = openSync(temporaryPath, CREATE_FILE, 0o600)
    pinned = fstatSync(fd)
    fchmodSync(fd, 0o600)
    const bytes = Buffer.from(
      '{"domain":"' + DOMAIN + '","schema":' + SCHEMA_VERSION + ',"instanceId":"' + instanceId + '"}\n',
      'utf8',
    )
    writeAll(fd, bytes)
    fsyncSync(fd)
    pinned = fstatSync(fd)
    assertPrivateFile(pinned, 'temporary team marker')
    if (pinned.size !== bytes.length || !sameInode(pinned, lstatSync(temporaryPath)))
      throw new Error('temporary team marker changed before publication')
    if (optionalLstat(markerPath) !== undefined) throw new Error('team marker already exists')
    fixed()
    linkSync(temporaryPath, markerPath)
    fixed()
    if (!sameInode(lstatSync(temporaryPath), pinned))
      throw new Error('temporary team marker changed before removal')
    unlinkSync(temporaryPath)
    fsyncSync(directory)
    closeSync(fd)
    fd = undefined
    loc.check()
  } catch (error) {
    const cleanup: unknown[] = []
    const attempt = (action: () => void): void => {
      try {
        action()
      } catch (caught) {
        cleanup.push(caught)
      }
    }
    const handle = fd
    if (handle !== undefined) attempt(() => closeSync(handle))
    const original = pinned
    if (original !== undefined)
      attempt(() => {
        const temporary = optionalLstat(temporaryPath)
        if (temporary === undefined) return
        fixed()
        if (!sameInode(temporary, original))
          throw new Error('refusing to remove an unrecognized temporary team marker')
        unlinkSync(temporaryPath)
        fsyncSync(directory)
      })
    attempt(() => closeSync(directory))
    throw cleanup.length === 0
      ? error
      : new AggregateError([error, ...cleanup], 'team marker publication failed')
  }
  closeSync(directory)
}

function openVerified(
  path: string,
  readOnly: boolean,
  instanceId: string,
  verify?: VerifyBinding,
): DatabaseSync {
  const database = new DatabaseSync(path, { readOnly })
  try {
    configure(database, !readOnly)
    verifySchema(database, instanceId)
    verify?.(database, instanceId)
    return database
  } catch (error) {
    database.close()
    throw error
  }
}

function initialize(loc: Location): { db: DatabaseSync; instanceId: string } {
  const instanceId = randomUUID()
  const databasePath = join(loc.directory, DATABASE)
  const journalPath = join(loc.directory, JOURNAL)
  loc.check()
  const fd = openSync(databasePath, CREATE_FILE, 0o600)
  try {
    fchmodSync(fd, 0o600)
    assertPrivateFile(fstatSync(fd), 'new team database')
  } finally {
    closeSync(fd)
  }
  const initial = new DatabaseSync(databasePath)
  try {
    configure(initial, true)
    initializeSchema(initial, instanceId)
  } finally {
    initial.close()
  }
  verifyDatabaseHeader(databasePath)
  publishMarker(loc, instanceId)
  if (readMarker(loc) !== instanceId) throw new Error('team marker verification failed')
  const db = openVerified(databasePath, false, instanceId)
  try {
    if (optionalLstat(journalPath) !== undefined) throw new Error('unfinished initialization journal')
    loc.check()
    return { db, instanceId }
  } catch (error) {
    db.close()
    throw error
  }
}

function resume(
  loc: Location,
  expectedInstanceId: string | undefined,
  verify?: VerifyBinding,
): { db: DatabaseSync; instanceId: string } {
  const hasJournal = assertResumeEntries(loc)
  const databasePath = join(loc.directory, DATABASE)
  const journalPath = join(loc.directory, JOURNAL)
  const instanceId = readMarker(loc)
  if (expectedInstanceId !== undefined && expectedInstanceId !== instanceId)
    throw new Error('team instance identity mismatch')
  let recovery: Recovery | undefined
  if (hasJournal) {
    recovery = verifyRecovery(loc, instanceId, verify)
  } else {
    verifyDatabaseHeader(databasePath)
    openVerified(databasePath, true, instanceId, verify).close()
    if (readMarker(loc) !== instanceId) throw new Error('team marker changed during open')
    if (optionalLstat(journalPath) !== undefined) throw new Error('team journal appeared during verification')
  }
  loc.check()
  const db =
    recovery === undefined
      ? openVerified(databasePath, false, instanceId, verify)
      : recoverInPlace(databasePath, journalPath, recovery, () =>
          openVerified(databasePath, false, instanceId, verify),
        )
  try {
    if (recovery !== undefined && readMarker(loc) !== instanceId)
      throw new Error('team marker changed during recovery')
    if (optionalLstat(journalPath) !== undefined)
      throw new Error(hasJournal ? 'team journal was not recovered' : 'unexpected team journal after open')
    loc.check()
    return { db, instanceId }
  } catch (error) {
    db.close()
    throw error
  }
}

export function openDatabase(
  loc: Location,
  mode: 'initialize' | 'resume',
  expectedInstanceId?: string,
  verify?: VerifyBinding,
): { db: DatabaseSync; instanceId: string } {
  return mode === 'initialize' ? initialize(loc) : resume(loc, expectedInstanceId, verify)
}
