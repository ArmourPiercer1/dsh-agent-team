import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs'
import type { BigIntStats as Stats } from 'node:fs'

const MAX_BYTES = 1024 * 1024
const FAILURE = 'bound file read failed'
const DIR_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW |
  constants.O_NONBLOCK | constants.O_NOCTTY
const FILE_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW |
  constants.O_NONBLOCK | constants.O_NOCTTY

function fail(): never { throw new Error(FAILURE) }
function closeSafe(fd: number | undefined): void {
  if (fd === undefined) return
  try { closeSync(fd) } catch {}
}
const inspectFd = (fd: number) => fstatSync(fd, { bigint: true })
const inspectPath = (path: string) => lstatSync(path, { bigint: true })

function same(a: Stats, b: Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.mode === b.mode
}
function bounded(stat: Stats): boolean {
  return stat.size >= 0n && stat.size <= BigInt(MAX_BYTES)
}
function valid(stat: Stats, directory: boolean): boolean {
  return directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n && bounded(stat)
}
function parse(path: string): readonly string[] {
  if (typeof path !== 'string' || path.length < 2 || path.length > 4096 || path[0] !== '/' ||
    path.includes('\0') || path.includes('\\') || path.includes('@WORKSPACE@') ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) fail()
  const parts = path.slice(1).split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || part.trim() !== part)) fail()
  return parts
}
function at(parent: number, name: string): string {
  return `/proc/self/fd/${parent}/${name}`
}
function checkedOpen(path: string, directory: boolean): number {
  const before = inspectPath(path)
  if (!valid(before, directory)) fail()
  const fd = openSync(path, directory ? DIR_FLAGS : FILE_FLAGS)
  try {
    const after = inspectFd(fd)
    const entry = inspectPath(path)
    if (!valid(after, directory) || !valid(entry, directory) ||
      !same(before, after) || !same(after, entry)) fail()
    return fd
  } catch (error) {
    closeSafe(fd)
    throw error
  }
}
type Chain = Readonly<{ fd: number; identities: readonly Stats[] }>
function openChain(names: readonly string[]): Chain {
  let current = checkedOpen('/', true)
  const identities: Stats[] = []
  try {
    identities.push(inspectFd(current))
    for (const name of names) {
      const next = checkedOpen(at(current, name), true)
      const previous = current
      current = next
      closeSync(previous)
      identities.push(inspectFd(current))
    }
    return { fd: current, identities }
  } catch (error) {
    closeSafe(current)
    throw error
  }
}
function verifyChain(names: readonly string[], expected: readonly Stats[], name: string, file: Stats): void {
  const again = openChain(names)
  try {
    if (again.identities.length !== expected.length) fail()
    for (let index = 0; index < expected.length; index += 1) {
      const first = again.identities[index]
      const second = expected[index]
      if (!first || !second || !same(first, second)) fail()
    }
    const entry = inspectPath(at(again.fd, name))
    if (!valid(entry, false) || !same(entry, file)) fail()
  } finally {
    closeSync(again.fd)
  }
}
function readText(fd: number): string {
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
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, total))
}
export function readBoundFile(path: string, validate: () => boolean): string {
  let parentFd: number | undefined
  let fileFd: number | undefined
  let output: string | undefined
  let failed = false
  try {
    if (typeof validate !== 'function') fail()
    const parts = parse(path)
    const name = parts[parts.length - 1]
    if (!name) fail()
    const parents = parts.slice(0, -1)
    if (validate() !== true) fail()
    const chain = openChain(parents)
    parentFd = chain.fd
    fileFd = checkedOpen(at(parentFd, name), false)
    const stat = inspectFd(fileFd)
    if (!valid(stat, false)) fail()
    if (validate() !== true) fail()
    verifyChain(parents, chain.identities, name, stat)
    if (!validate()) fail()
    output = readText(fileFd)
    if (!validate()) fail()
  } catch {
    failed = true
  }
  let closeFailed = false
  for (const fd of [fileFd, parentFd]) {
    if (fd !== undefined) {
      try { closeSync(fd) } catch { closeFailed = true }
    }
  }
  if (failed || closeFailed || output === undefined) throw new Error(FAILURE)
  return output
}
