import { closeSync, constants, fstatSync, fsyncSync, ftruncateSync, linkSync, lstatSync, mkdirSync, openSync, readSync, unlinkSync, writeSync, type BigIntStats as Stats } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'

const MAX_BYTES = 1024 * 1024, FAILURE = 'bound file read failed', PUBLISH_FAILURE = 'bound file publish failed'
const PUBLISH_UNCERTAIN = 'bound file publish failed; target state is uncertain'
const PUBLISH_CHANGED = 'bound file publish failed after target changed'
const WRITE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_NOCTTY
const OVERWRITE_FLAGS = constants.O_WRONLY | constants.O_NONBLOCK | constants.O_NOCTTY
const DIR_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK | constants.O_NOCTTY
const FILE_FLAGS = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOCTTY

export type PublishEffect = 'none' | 'possible' | 'applied'

export class PublishFailure extends Error {
  readonly effect: PublishEffect
  constructor(effect: PublishEffect = 'none') {
    super(effect === 'none' ? PUBLISH_FAILURE : effect === 'applied' ? PUBLISH_CHANGED : PUBLISH_UNCERTAIN)
    this.name = 'PublishFailure'
    this.effect = effect
  }
}

function fail(): never { throw new Error(FAILURE) }
function closeSafe(fd: number | undefined): void { if (fd !== undefined) try { closeSync(fd) } catch {} }
const inspectFd = (fd: number) => fstatSync(fd, { bigint: true })
const inspectPath = (path: string) => lstatSync(path, { bigint: true })
const same = (a: Stats, b: Stats): boolean => a.dev === b.dev && a.ino === b.ino && a.mode === b.mode
const sameObject = (a: Stats, b: Stats): boolean => a.dev === b.dev && a.ino === b.ino
const sameSnapshot = (a: Stats, b: Stats): boolean => same(a, b) && a.nlink === b.nlink && a.size === b.size &&
  a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs
const bounded = (stat: Stats): boolean => stat.size >= 0n && stat.size <= BigInt(MAX_BYTES)
const regular = (stat: Stats): boolean => stat.isFile() && bounded(stat)
const valid = (stat: Stats, directory: boolean): boolean => directory ? stat.isDirectory() : regular(stat) && stat.nlink === 1n
function versionOf(stat: Stats): string {
  return createHash('sha256')
    .update(`${stat.dev}\0${stat.ino}\0${stat.mode}\0${stat.nlink}\0${stat.size}\0${stat.mtimeNs}\0${stat.ctimeNs}`)
    .digest('hex')
}

function parse(path: string): readonly string[] {
  if (typeof path !== 'string' || path.length < 2 || path.length > 4096 || path[0] !== '/' || path.includes('\0') ||
    path.includes('\\') || path.includes('@WORKSPACE@') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) fail()
  const parts = path.slice(1).split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || part.trim() !== part)) fail()
  return parts
}
const at = (parent: number, name: string): string => `/proc/self/fd/${parent}/${name}`

// The Linux x64 O_PATH handle cannot perform I/O. Check its inode and
// reopen that exact handle, so a filename swap cannot open a device or FIFO.
function openRegular(path: string, expected: Stats, flags: number): number {
  if (process.platform !== 'linux' || process.arch !== 'x64') fail()
  const O_PATH = 0o10000000
  const handle = openSync(path, O_PATH | constants.O_NOFOLLOW)
  try {
    const pinned = inspectFd(handle)
    if (!valid(pinned, false) || !sameSnapshot(expected, pinned)) fail()
    return openSync(`/proc/self/fd/${handle}`, flags)
  } finally { closeSafe(handle) }
}

function checkedOpen(path: string, directory: boolean): { fd: number; stat: Stats } {
  const before = inspectPath(path)
  if (!valid(before, directory)) fail()
  const fd = directory ? openSync(path, DIR_FLAGS) : openRegular(path, before, FILE_FLAGS)
  try {
    const after = inspectFd(fd), entry = inspectPath(path)
    if (!valid(after, directory) || !valid(entry, directory) || !same(before, after) || !same(after, entry)) fail()
    return { fd, stat: after }
  } catch (error) { closeSafe(fd); throw error }
}

type Chain = Readonly<{ fd: number; identities: readonly Stats[] }>
function openChain(names: readonly string[]): Chain {
  let current = checkedOpen('/', true)
  const identities: Stats[] = [current.stat]
  try {
    for (const name of names) {
      const parent = current.fd
      current = checkedOpen(at(parent, name), true)
      closeSync(parent)
      identities.push(current.stat)
    }
    return { fd: current.fd, identities }
  } catch (error) { closeSafe(current.fd); throw error }
}

// Walk a publish parent chain, creating only manager-authorized missing
// directories. `validateParent` performs the same write-policy decision for
// each new path that the caller performs for the final file.
function openPublishParents(
  names: readonly string[],
  validate: () => boolean,
  validateParent?: (path: string) => boolean,
): Chain {
  let current = checkedOpen('/', true)
  const identities: Stats[] = [current.stat]
  let prefix = ''
  try {
    for (const name of names) {
      const parent = current.fd
      prefix += '/' + name
      let missing = false
      try {
        inspectPath(at(parent, name))
      } catch (error) {
        if (errno(error) === 'ENOENT') missing = true
        else fail()
      }
      if (missing) {
        guard(validate)
        if (validateParent?.(prefix) !== true) fail()
        try {
          mkdirSync(at(parent, name), { mode: 0o755 })
        } catch (error) {
          if (errno(error) !== 'EEXIST') fail()
        }
        guard(validate)
      }
      current = checkedOpen(at(parent, name), true)
      closeSync(parent)
      identities.push(current.stat)
    }
    return { fd: current.fd, identities }
  } catch (error) {
    closeSafe(current.fd)
    throw error
  }
}

function sameIdentities(expected: readonly Stats[], actual: readonly Stats[]): boolean {
  return expected.length === actual.length && expected.every((item, index) => {
    const other = actual[index]
    return other !== undefined && same(item, other)
  })
}

function verifyChain(names: readonly string[], expected: readonly Stats[], name: string, file: Stats): void {
  const again = openChain(names)
  try {
    if (!sameIdentities(expected, again.identities)) fail()
    const entry = inspectPath(at(again.fd, name))
    if (!valid(entry, false) || !same(entry, file)) fail()
  } finally { closeSync(again.fd) }
}

function errno(error: unknown): unknown { return error !== null && typeof error === 'object' ? (error as { code?: unknown }).code : undefined }
function guard(validate: () => boolean): void { if (validate() !== true) fail() }
function verifyParents(names: readonly string[], expected: readonly Stats[]): void {
  const again = openChain(names)
  try { if (!sameIdentities(expected, again.identities)) fail() }
  finally { closeSafe(again.fd) }
}

const entryAt = (fd: number, name: string): Stats => inspectPath(at(fd, name))
function absent(fd: number, name: string): void { try { entryAt(fd, name) } catch (error) { if (errno(error) === 'ENOENT') return } fail() }

type Temp = Readonly<{ fd: number; path: string; name: string; stat: Stats }>
function createTemp(fd: number, target: string, validate: () => boolean): Temp {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const name = `.dsh-publish-${randomBytes(16).toString('hex')}`, path = at(fd, name)
    if (name === target) continue
    guard(validate)
    let fileFd: number
    try { fileFd = openSync(path, WRITE_FLAGS, 0o600) } catch (error) { if (errno(error) === 'EEXIST') continue; fail() }
    try {
      const stat = inspectFd(fileFd), entry = entryAt(fd, name)
      if (!valid(stat, false) || stat.size !== 0n || !valid(entry, false) || !same(entry, stat)) fail()
      return { fd: fileFd, path, name, stat }
    } catch (error) {
      try { const owned = inspectFd(fileFd), entry = entryAt(fd, name); if (entry.isFile() && entry.nlink === 1n && sameObject(entry, owned)) unlinkSync(path) } catch {}
      closeSafe(fileFd); throw error
    }
  }
  return fail()
}

function discardTemp(temp: Temp): void {
  try { const entry = inspectPath(temp.path); if (entry.isFile() && entry.nlink === 1n && sameObject(entry, temp.stat)) unlinkSync(temp.path) } catch {}
}
function retireTemp(temp: Temp): void {
  const entry = inspectPath(temp.path)
  if (!entry.isFile() || entry.nlink !== 2n || !sameObject(entry, temp.stat)) fail()
  unlinkSync(temp.path)
}

function readExact(fd: number, output: Buffer): void {
  let offset = 0
  while (offset < output.length) {
    const remaining = output.length - offset
    const count = readSync(fd, output, offset, remaining, offset)
    if (!Number.isSafeInteger(count) || count <= 0 || count > remaining) fail()
    offset += count
  }
}

function verifyStaged(fd: number, path: string, identity: Stats, data: Buffer, observed: Buffer): Stats {
  const file = inspectFd(fd), entry = inspectPath(path)
  if (!valid(file, false) || !valid(entry, false) || !same(file, identity) || !same(entry, identity)) fail()
  if (!sameSnapshot(file, entry) || file.size !== BigInt(data.length)) fail()
  const reader = openRegular(path, file, FILE_FLAGS)
  try {
    const opened = inspectFd(reader)
    if (!valid(opened, false) || !sameSnapshot(file, opened)) fail()
    readExact(reader, observed)
    const after = inspectFd(fd), current = inspectPath(path)
    if (!observed.equals(data)) fail()
    if (!valid(after, false) || !valid(current, false) || !sameSnapshot(file, after) ||
      !sameSnapshot(file, current)) fail()
    return after
  } finally {
    closeSync(reader)
  }
}

function publishNewFile(
  path: string,
  data: Buffer,
  validate: () => boolean,
  validateParent?: (path: string) => boolean,
): string {
  let parentFd: number | undefined, tempFd: number | undefined, temp: Temp | undefined, published = false, confirmed = false
  let finalVersion: string | undefined
  try {
    const parts = parse(path), name = parts[parts.length - 1]
    if (!name) fail()
    const parents = parts.slice(0, -1), chain = openPublishParents(parents, validate, validateParent), parent = chain.fd
    parentFd = parent
    guard(validate)
    absent(parent, name)
    verifyParents(parents, chain.identities)
    const active = createTemp(parent, name, () => {
      guard(validate)
      verifyParents(parents, chain.identities)
      return true
    })
    temp = active
    tempFd = active.fd
    let offset = 0
    while (offset < data.length) {
      guard(validate)
      verifyChain(parents, chain.identities, active.name, active.stat)
      const count = writeSync(active.fd, data, offset, data.length - offset, null)
      if (!Number.isSafeInteger(count) || count <= 0) fail()
      offset += count
    }
    guard(validate)
    const observed = Buffer.allocUnsafe(data.length)
    const staged = (): void => { verifyStaged(active.fd, active.path, active.stat, data, observed) }
    staged()
    fsyncSync(active.fd)
    guard(validate)
    verifyParents(parents, chain.identities)
    staged()
    absent(parent, name)
    linkSync(active.path, at(parent, name))
    published = true
    retireTemp(active)
    temp = undefined
    fsyncSync(parent)
    verifyParents(parents, chain.identities)
    finalVersion = versionOf(verifyStaged(active.fd, at(parent, name), active.stat, data, observed))
    confirmed = true
  } catch {} finally {
    if (temp !== undefined && parentFd !== undefined) {
      if (published) { try { retireTemp(temp) } catch {} }
      else discardTemp(temp)
    }
    if (tempFd !== undefined) closeSafe(tempFd)
    if (parentFd !== undefined) closeSafe(parentFd)
  }
  if (!confirmed || finalVersion === undefined) throw new PublishFailure(published ? 'applied' : 'none')
  return finalVersion
}

// Overwrite changes only the pinned inode, without promising rename or rollback.
// Concurrent external aliases and partial writes cannot be undone.
function publishExistingFile(path: string, data: Buffer, validate: () => boolean, expectedVersion?: string): string {
  let parentFd: number | undefined, fileFd: number | undefined
  let attempted = false, changed = false, failed = false
  let finalVersion: string | undefined
  try {
    const parts = parse(path), name = parts[parts.length - 1]
    if (!name) fail()
    const parents = parts.slice(0, -1), chain = openChain(parents), parent = chain.fd
    parentFd = parent
    const before = entryAt(parent, name)
    if (!valid(before, false)) fail()
    verifyParents(parents, chain.identities)
    const checked = entryAt(parent, name)
    if (!valid(checked, false) || !sameSnapshot(before, checked)) fail()
    guard(validate)
    const immediate = entryAt(parent, name)
    if (!valid(immediate, false) || !sameSnapshot(checked, immediate)) fail()
    const openedFd = openRegular(at(parent, name), immediate, OVERWRITE_FLAGS)
    fileFd = openedFd
    const opened = inspectFd(openedFd), entry = entryAt(parent, name)
    if (!valid(opened, false) || !valid(entry, false) || !sameSnapshot(before, opened) ||
      !sameSnapshot(before, entry) || !sameSnapshot(opened, entry)) fail()
    let targetSize = opened.size
    let snapshot = opened
    const observe = (): Stats => {
      const file = inspectFd(openedFd), current = entryAt(parent, name)
      if (!valid(file, false) || !valid(current, false) || !sameObject(file, opened) || !sameObject(current, opened) ||
        !sameObject(file, current) || file.size !== targetSize || current.size !== targetSize) fail()
      if (!sameSnapshot(file, current)) fail()
      return file
    }
    if (expectedVersion !== undefined && versionOf(observe()) !== expectedVersion) fail()
    const checkpoint = (): Stats => {
      guard(validate)
      verifyParents(parents, chain.identities)
      const current = observe()
      if (!sameSnapshot(current, snapshot)) fail()
      return current
    }
    let offset = 0
    while (offset < data.length) {
      checkpoint()
      const remaining = data.length - offset
      attempted = true
      const count = writeSync(openedFd, data, offset, remaining, offset)
      if (count > 0) changed = true
      if (!Number.isSafeInteger(count) || count <= 0 || count > remaining) fail()
      offset += count
      targetSize = BigInt(Math.max(Number(opened.size), offset))
      snapshot = observe()
    }
    if (targetSize !== BigInt(data.length)) {
      checkpoint()
      attempted = true
      ftruncateSync(openedFd, data.length)
      changed = true
      targetSize = BigInt(data.length)
      snapshot = observe()
    }
    // The original file can be write-only. Never reopen its contents for verification.
    // Check the snapshot after the durability barrier, including the final name and parent chain.
    fsyncSync(openedFd)
    finalVersion = versionOf(checkpoint())
  } catch { failed = true }
  const effect: PublishEffect = changed ? 'applied' : attempted ? 'possible' : 'none'
  let closeFailed = false
  if (fileFd !== undefined) try { closeSync(fileFd) } catch { closeFailed = true }
  if (parentFd !== undefined) try { closeSync(parentFd) } catch {}
  if (failed || closeFailed || finalVersion === undefined) throw new PublishFailure(effect)
  return finalVersion
}

function publishBound(
  path: string,
  content: string,
  mode: 'create' | 'replace' | 'overwrite',
  validate: () => boolean,
  expectedVersion?: string,
  validateParent?: (path: string) => boolean,
): string {
  if (typeof path !== 'string' || typeof content !== 'string' || typeof validate !== 'function' || content.length > MAX_BYTES) {
    throw new PublishFailure()
  }
  if (expectedVersion !== undefined && (typeof expectedVersion !== 'string' || mode !== 'overwrite')) throw new PublishFailure()
  const data = Buffer.from(content, 'utf8')
  if (data.length > MAX_BYTES) throw new PublishFailure()
  if (mode === 'overwrite') return publishExistingFile(path, data, validate, expectedVersion)
  if (mode !== 'create') throw new PublishFailure()
  return publishNewFile(path, data, validate, validateParent)
}

export function publishBoundFile(
  path: string,
  content: string,
  mode: 'create' | 'replace' | 'overwrite',
  validate: () => boolean,
  validateParent?: (path: string) => boolean,
): void {
  publishBound(path, content, mode, validate, undefined, validateParent)
}

export function publishBoundFileVersioned(
  path: string,
  content: string,
  mode: 'create' | 'overwrite',
  validate: () => boolean,
  expectedVersion?: string,
  validateParent?: (path: string) => boolean,
): string {
  if (mode !== 'create' && mode !== 'overwrite') throw new PublishFailure()
  return publishBound(path, content, mode, validate, expectedVersion, validateParent)
}

/** Ensure an authorized directory root and its missing parents exist as real directories. */
export function ensureDirectory(
  path: string,
  validate: () => boolean,
  validateParent: (path: string) => boolean,
): void {
  const chain = openPublishParents(parse(path), validate, validateParent)
  closeSafe(chain.fd)
}

type TextRead = Readonly<{ value: string; stat: Stats }>
function readText(fd: number): TextRead {
  const before = inspectFd(fd)
  if (!valid(before, false)) fail()
  const buffer = Buffer.allocUnsafe(Number(before.size) + 1)
  let total = 0
  while (total < buffer.length) {
    const count = readSync(fd, buffer, total, buffer.length - total, total)
    if (count === 0) break
    if (!Number.isSafeInteger(count) || count < 0) fail()
    total += count
  }
  const after = inspectFd(fd)
  if (total !== Number(before.size) || !valid(after, false) || before.size !== after.size ||
    before.ctimeNs !== after.ctimeNs || !same(before, after)) fail()
  const value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, total))
  return { value, stat: after }
}

function readBound(path: string, validate: () => boolean, versioned: boolean): Readonly<{ value: string; version: string | undefined }> {
  let parentFd: number | undefined, fileFd: number | undefined, output: TextRead | undefined, version: string | undefined, failed = false
  try {
    if (typeof validate !== 'function') fail()
    const parts = parse(path), name = parts[parts.length - 1]
    if (!name) fail()
    const parents = parts.slice(0, -1)
    if (validate() !== true) fail()
    const chain = openChain(parents)
    parentFd = chain.fd
    fileFd = checkedOpen(at(parentFd, name), false).fd
    const stat = inspectFd(fileFd)
    if (!valid(stat, false)) fail()
    const initialVersion = versioned ? versionOf(stat) : undefined
    if (validate() !== true) fail()
    verifyChain(parents, chain.identities, name, stat)
    const text = readText(fileFd)
    if (initialVersion !== undefined && versionOf(text.stat) !== initialVersion) fail()
    output = text
    guard(validate)
    verifyChain(parents, chain.identities, name, stat)
    if (versioned) {
      const final = inspectFd(fileFd)
      if (!valid(final, false) || initialVersion === undefined) fail()
      const finalVersion = versionOf(final)
      if (finalVersion !== initialVersion) fail()
      version = finalVersion
    }
  } catch { failed = true }
  let closeFailed = false
  for (const fd of [fileFd, parentFd]) {
    if (fd !== undefined) try { closeSync(fd) } catch { closeFailed = true }
  }
  if (failed || closeFailed || output === undefined || (versioned && version === undefined)) throw new Error(FAILURE)
  return { value: output.value, version }
}

export function readBoundFile(path: string, validate: () => boolean): string {
  return readBound(path, validate, false).value
}

export function readBoundFileVersioned(path: string, validate: () => boolean): Readonly<{ value: string; version: string }> {
  const result = readBound(path, validate, true)
  if (result.version === undefined) throw new Error(FAILURE)
  return { value: result.value, version: result.version }
}
