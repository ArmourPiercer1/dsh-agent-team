import { createHash } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, readlink, realpath, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { requireHome } from '../support/home.mjs'

const newDir = 'dsh-team-v040', markerPath = 'format.json', dbPath = 'team.sqlite'
const marker = { domain: newDir, schema: 3, instanceId: '00000000-0000-4000-8000-000000000040' }
const legacyDir = path.join('storages', 'team_domain'), legacyFile = path.join('storages', 'team_domain.json'), legacyState = 'team-state'
const partialDb = Buffer.from('SQLite format 3\0dsh-team-v040 incomplete fixture\n'), inertDb = Buffer.from('inert fixture bytes - not a sqlite database\n')
const partialMarker = '{"domain":"dsh-team-v040","schema":3'
const realDirectory = async home => {
  const root = path.resolve(home), info = await lstat(root)
  if (!info.isDirectory() || await realpath(root) !== root) throw new Error('home must be a real directory')
  return root
}
const emptyHome = async home => {
  const root = await requireHome(home)
  if ((await readdir(root)).length !== 0) throw new Error('home must be empty')
  return root
}
const writeText = (file, text) => writeFile(file, text, { encoding: 'utf8', flag: 'wx' })
const writeJson = (file, value) => writeText(file, `${JSON.stringify(value)}\n`)
const writeBytes = (file, bytes) => writeFile(file, bytes, { flag: 'wx' })
const newDomain = async root => {
  const directory = path.join(root, newDir)
  await mkdir(directory)
  return directory
}
const addMarker = (directory, value = marker) => writeJson(path.join(directory, markerPath), value)
const legacyFolder = async root => {
  const directory = path.join(root, legacyDir)
  await mkdir(directory, { recursive: true })
  await writeJson(path.join(directory, 'schema_meta.json'), {
    schema_meta: { schemaVersion: 2, store: 'schema_meta', version: 2, stampedAt: '2026-01-01T00:00:00.000Z' },
  })
}
const legacyJson = async (root, file, id) => {
  if (file === legacyFile) await mkdir(path.join(root, 'storages'), { recursive: true })
  await writeJson(path.join(root, file), { rows: [{ id, data: 'inert' }] })
}

export async function createDomainCase(home, kind) {
  const root = await emptyHome(home)
  if (kind === 'absent') return
  if (kind === 'empty') {
    await newDomain(root)
    return
  }
  if (kind === 'legacy-directory') return legacyFolder(root)
  if (kind === 'legacy-file') return legacyJson(root, legacyFile, 'legacy-file-row')
  if (kind === 'legacy-state') return legacyJson(root, legacyState, 'legacy-state-row')
  if (kind === 'unknown') {
    const directory = await newDomain(root)
    await addMarker(directory, { ...marker, schema: 999, instanceId: '00000000-0000-4000-8000-000000000999' })
    await writeBytes(path.join(directory, dbPath), inertDb)
    return
  }
  if (kind === 'mixed') {
    await legacyFolder(root)
    await legacyJson(root, legacyFile, 'legacy-file-row')
    await legacyJson(root, legacyState, 'legacy-state-row')
    await addMarker(await newDomain(root))
    return
  }
  if (kind === 'partial-marker') return addMarker(await newDomain(root))
  if (kind === 'partial-db') {
    const directory = await newDomain(root)
    await writeBytes(path.join(directory, dbPath), partialDb)
    return
  }
  if (kind === 'symlink') {
    await legacyFolder(root)
    await symlink(legacyDir, path.join(root, newDir), 'dir')
    return
  }
  if (kind === 'interrupted') {
    const directory = await newDomain(root)
    await writeText(path.join(directory, '.initializing'), 'dsh-team-v040 initialization\n')
    await writeBytes(path.join(directory, dbPath), partialDb)
    await writeText(path.join(directory, `${markerPath}.tmp`), partialMarker)
    return
  }
  throw new Error(`unsupported domain case: ${kind}`)
}
async function collect(dir, prefix, records) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) records.push({ name, type: 'l', data: Buffer.from(await readlink(full)) })
    else if (entry.isDirectory()) {
      records.push({ name, type: 'd', data: Buffer.alloc(0) })
      await collect(full, name, records)
    } else if (entry.isFile()) records.push({ name, type: 'f', data: await readFile(full) })
    else throw new Error(`unsupported entry type: ${name}`)
  }
}

async function sortedRecords(home) {
  const root = await realDirectory(home)
  const records = []
  await collect(root, '', records)
  records.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
  return records
}

export async function treeInventory(home) {
  return (await sortedRecords(home)).map(({ name, type }) => type + ' ' + name)
}

export async function treeDigest(home) {
  const records = await sortedRecords(home)
  const hash = createHash('sha256')
  for (const { name, type, data } of records) {
    hash.update(`${type}\0${name}\0${data.length}\0`)
    hash.update(data)
  }
  return hash.digest('hex')
}
