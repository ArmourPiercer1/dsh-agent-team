import { spawnSync } from 'node:child_process'
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  realpathSync,
} from 'node:fs'
import type { BigIntStats } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export type Location = Readonly<{
  directory: string
  entries: readonly string[]
  check: () => void
  close: () => void
}>

const domainName = 'dsh-team-v040'
const manifestName = 'format.json'
const databaseName = 'team.sqlite'
const journalName = 'team.sqlite-journal'
const legacyPaths: readonly string[] = ['storages/team_domain', 'storages/team_domain.json', 'team-state']
const allowedEntries = new Set<string>([manifestName, databaseName, journalName])
const openFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
const owner = BigInt(process.getuid?.() ?? -1)

type Held = Readonly<{ fd: number; info: BigIntStats }>

function stop(message: string): never {
  throw new Error(message)
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}

function identity(info: BigIntStats): string {
  return `${info.dev}:${info.ino}`
}

function release(fd: number | undefined): void {
  if (fd === undefined) return
  try {
    closeSync(fd)
  } catch {
    return
  }
}

function assertPrivate(info: BigIntStats, label: string): void {
  if (info.uid !== owner || (info.mode & 0o7777n) !== 0o700n) {
    stop(`${label} must be owned by this user with mode 0700`)
  }
}

function assertPrivateFile(info: BigIntStats, name: string): void {
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.nlink !== 1n ||
    info.uid !== owner ||
    (info.mode & 0o7777n) !== 0o600n
  ) {
    stop(`invalid storage entry: ${name}`)
  }
}

function lstatExisting(value: string, label: string): BigIntStats {
  try {
    return lstatSync(value, { bigint: true })
  } catch (error) {
    if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) stop(`${label} does not exist`)
    throw error
  }
}

function optionalLstat(value: string): BigIntStats | undefined {
  try {
    return lstatSync(value, { bigint: true })
  } catch (error) {
    if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) return undefined
    throw error
  }
}

function inspectDirectory(value: string): BigIntStats {
  const info = lstatSync(value, { bigint: true })
  if (!info.isDirectory() || info.isSymbolicLink()) stop(`path component is not a real directory: ${value}`)
  return info
}

function readChain(value: string): readonly string[] {
  const chain: string[] = []
  let current = value
  for (;;) {
    chain.push(identity(inspectDirectory(current)))
    const parent = dirname(current)
    if (parent === current) return chain
    current = parent
  }
}

function sameChain(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((entry, index) => entry === right[index])
}

function canonicalDirectory(value: string, label: string): BigIntStats {
  if (!isAbsolute(value) || resolve(value) !== value || dirname(value) === value) {
    stop(`${label} must be a non-root canonical absolute path`)
  }
  const info = lstatExisting(value, label)
  if (!info.isDirectory() || info.isSymbolicLink()) stop(`${label} must be a real directory`)
  if (realpathSync(value) !== value) stop(`${label} path must be canonical`)
  return info
}

function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

// Distinguish an old installation from an unreadable or corrupt current store.
// No legacy record is opened, even to identify its version.
export class LegacyTeamDataError extends Error {}

function assertNoLegacy(home: string, allowLegacy: boolean): void {
  if (allowLegacy) return
  const storage = optionalLstat(join(home, 'storages'))
  if (storage?.isSymbolicLink()) stop('legacy storage parent is a symlink')
  for (const item of legacyPaths) {
    const legacy = optionalLstat(join(home, item))
    if (legacy !== undefined) {
      const message = `legacy Team data is present: ${item}`
      if (legacy.isSymbolicLink() || optionalLstat(join(home, domainName)) !== undefined) stop(message)
      throw new LegacyTeamDataError(message)
    }
  }
}

function readEntries(directory: string, complete: boolean): readonly string[] {
  const names = readdirSync(directory).sort()
  for (const name of names) {
    if (!allowedEntries.has(name)) stop(`unexpected storage entry: ${name}`)
    assertPrivateFile(lstatExisting(join(directory, name), name), name)
  }
  if (complete && (!names.includes(manifestName) || !names.includes(databaseName))) {
    stop('resume requires format.json and team.sqlite')
  }
  return names
}

function holdDirectory(value: string, label: string): Held {
  let fd: number | undefined
  try {
    fd = openSync(value, openFlags)
    const info = fstatSync(fd, { bigint: true })
    const named = lstatSync(value, { bigint: true })
    if (!info.isDirectory() || identity(info) !== identity(named)) stop(`${label} identity changed`)
    return { fd, info }
  } catch (error) {
    release(fd)
    throw error
  }
}

function lockHome(fd: number): void {
  const child = spawnSync('/usr/bin/flock', ['--nonblock', '3'], { stdio: ['ignore', 'ignore', 'pipe', fd] })
  if (child.error) stop(`cannot lock home: ${child.error.message}`)
  if (child.status !== 0) stop('home is already locked')
}

function domainPosition(home: string, allowLegacy: boolean) {
  assertNoLegacy(home, allowLegacy)
  const directory = join(home, domainName)
  const existing = optionalLstat(directory)
  if (existing !== undefined) {
    if (!existing.isDirectory() || existing.isSymbolicLink()) stop('storage must be a real directory')
    if (realpathSync(directory) !== directory) stop('storage path must be canonical')
    assertPrivate(existing, 'storage')
  }
  return { directory, existing }
}

// Startup has no selected workspace yet. Never open SQLite, create the
// directory or claim any session here. An actual open must claim it again.
export function inspectLocation(home: string, allowLegacy = false): string | undefined {
  const info = canonicalDirectory(home, 'home')
  assertPrivate(info, 'home')
  const { directory, existing } = domainPosition(home, allowLegacy)
  if (!existing || !readEntries(directory, false).length) return undefined
  return directory
}

export function claimLocation(
  home: string,
  workspace: string,
  mode: 'initialize' | 'resume',
  allowLegacy = false,
): Location {
  if (mode !== 'initialize' && mode !== 'resume') stop('invalid storage mode')
  const homeInfo = canonicalDirectory(home, 'home')
  assertPrivate(homeInfo, 'home')
  const workspaceInfo = canonicalDirectory(workspace, 'workspace')
  const homeChain = readChain(home)
  const workspaceChain = readChain(workspace)
  const homeId = identity(homeInfo)
  const workspaceId = identity(workspaceInfo)
  if (
    inside(home, workspace) ||
    inside(workspace, home) ||
    workspaceChain.includes(homeId) ||
    homeChain.includes(workspaceId)
  ) {
    stop('workspace overlaps home')
  }
  const { directory, existing } = domainPosition(home, allowLegacy)
  if (mode === 'resume' && !existing) stop('cannot resume missing storage')
  const homeHeld = holdDirectory(home, 'home')
  let domainHeld: Held | undefined
  try {
    if (identity(homeHeld.info) !== homeId) stop('home identity changed')
    assertPrivate(homeHeld.info, 'home')
    lockHome(homeHeld.fd)
    if (!sameChain(readChain(home), homeChain)) stop('home path ancestors changed')
    if (!sameChain(readChain(workspace), workspaceChain)) stop('workspace path ancestors changed')
    assertNoLegacy(home, allowLegacy)
    const current = optionalLstat(directory)
    if (existing === undefined) {
      if (current !== undefined) stop('storage appeared concurrently')
    } else if (current === undefined || identity(current) !== identity(existing)) {
      stop('storage changed during validation')
    }
    let entries: readonly string[]
    if (existing === undefined) {
      try {
        mkdirSync(directory, { mode: 0o700 })
      } catch (error) {
        if (hasCode(error, 'EEXIST')) stop('storage appeared concurrently')
        throw error
      }
      domainHeld = holdDirectory(directory, 'storage')
      fchmodSync(domainHeld.fd, 0o700)
      const info = fstatSync(domainHeld.fd, { bigint: true })
      assertPrivate(info, 'storage')
      fsyncSync(domainHeld.fd)
      fsyncSync(homeHeld.fd)
      domainHeld = { fd: domainHeld.fd, info }
      entries = []
    } else {
      domainHeld = holdDirectory(directory, 'storage')
      if (identity(domainHeld.info) !== identity(existing)) stop('storage identity changed')
      assertPrivate(domainHeld.info, 'storage')
      if (realpathSync(directory) !== directory) stop('storage path must be canonical')
      entries = readEntries(directory, mode === 'resume')
      if (mode === 'initialize' && entries.length !== 0)
        stop('initialize requires an empty storage directory')
      if (identity(lstatSync(directory, { bigint: true })) !== identity(domainHeld.info))
        stop('storage identity changed')
    }
    const domain = domainHeld
    const domainId = identity(domain.info)
    let closed = false
    const check = (): void => {
      if (closed) stop('location is closed')
      const namedHome = lstatSync(home, { bigint: true })
      const heldHome = fstatSync(homeHeld.fd, { bigint: true })
      if (identity(namedHome) !== homeId || identity(heldHome) !== homeId) stop('home identity changed')
      if (!namedHome.isDirectory() || namedHome.isSymbolicLink()) stop('home must be a real directory')
      assertPrivate(heldHome, 'home')
      if (realpathSync(home) !== home) stop('home path is no longer canonical')
      if (!sameChain(readChain(home), homeChain)) stop('home path ancestors changed')
      if (!sameChain(readChain(workspace), workspaceChain)) stop('workspace path ancestors changed')
      assertNoLegacy(home, allowLegacy)
      const namedDomain = lstatSync(directory, { bigint: true })
      const heldDomain = fstatSync(domain.fd, { bigint: true })
      if (identity(namedDomain) !== domainId || identity(heldDomain) !== domainId)
        stop('storage identity changed')
      if (!namedDomain.isDirectory() || namedDomain.isSymbolicLink() || !heldDomain.isDirectory()) {
        stop('storage must be a real directory')
      }
      assertPrivate(heldDomain, 'storage')
      if (realpathSync(directory) !== directory) stop('storage path is no longer canonical')
      readEntries(directory, mode === 'resume')
      if (identity(fstatSync(domain.fd, { bigint: true })) !== domainId) stop('storage identity changed')
    }
    const close = (): void => {
      if (closed) return
      closed = true
      let failure: unknown
      try {
        closeSync(domain.fd)
      } catch (error) {
        failure = error
      }
      try {
        closeSync(homeHeld.fd)
      } catch (error) {
        if (failure === undefined) failure = error
      }
      if (failure !== undefined) throw failure
    }
    return { directory, entries, check, close }
  } catch (error) {
    release(domainHeld?.fd)
    release(homeHeld.fd)
    throw error
  }
}
