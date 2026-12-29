/* v040-scenarios
[{"group":"storage","product":"team","host":"none","backend":"none","owner":"R4.0首","variant":"private-identity","evidence":["test:pass"],"tests":[["V040-STORAGE-IDENTITY-01","v040 opens a private Team database with stable identity","Initializes an absent Team domain, checks canonical marker, independent SQLite header, private permissions, held-lock duplicate refusal, expected-ID resume, initialize refusal, and byte-preserving rejection of a mutated marker identity."]]}]
*/
import assert from 'node:assert/strict'
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { startStorage } from '../../../packages/runtime/src/composition/start-storage.ts'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createDomainCase, treeDigest } from '../fixtures/domains.mjs'
import { newHome } from '../support/home.mjs'

test('v040 opens a private Team database with stable identity', async () => {
  const home = await newHome('storage-identity')
  await createDomainCase(home, 'absent')
  const workspace = await newHome('workspace')
  const services = (dir: string) => ({
    resolveDshHome: () => dir, configuredHome: dir, workspace,
    hostSession: (id: string) => id === 'new-leader' ? { id } : undefined,
  })
  const request = { mode: 'resume', instanceId: '00000000-0000-4000-8000-000000000000', sessionId: 'new-leader' } as const
  for (const kind of [
    'legacy-directory', 'legacy-file', 'legacy-state', 'mixed', 'unknown', 'partial-marker',
    'partial-db', 'symlink', 'interrupted',
  ]) {
    const prior = await newHome('storage-' + kind)
    await createDomainCase(prior, kind)
    const before = await treeDigest(prior)
    for (const call of [request, { mode: 'initialize' }, { mode: 'new-team' }] as const) {
      assert.throws(() => startStorage(services(prior), call), kind)
      assert.equal(await treeDigest(prior), before, kind)
    }
  }
  const vacant = await treeDigest(home)
  assert.throws(() => startStorage(services(home), request))
  assert.throws(() => startStorage({ ...services(home), configuredHome: workspace }, { mode: 'initialize' }))
  assert.throws(() => startStorage({ ...services(home), workspace: home }, { mode: 'initialize' }))
  assert.equal(await treeDigest(home), vacant)

  const domain = join(home, 'dsh-team-v040')
  const markerPath = join(domain, 'format.json')
  const databasePath = join(domain, 'team.sqlite')
  const homeInfo = await lstat(home)
  assert.equal(homeInfo.isDirectory(), true)
  assert.equal(homeInfo.mode & 0o777, 0o700)
  assert.equal(homeInfo.uid, process.getuid?.())

  const opened = openStore({ home, workspace, mode: 'initialize' })
  const instanceId = opened.instanceId
  try {
    assert.equal(typeof instanceId, 'string')
    assert.match(
      instanceId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    const markerText = await readFile(markerPath, 'utf8')
    const marker = JSON.parse(markerText)
    assert.ok(marker !== null && typeof marker === 'object' && !Array.isArray(marker))
    assert.deepEqual(Object.keys(marker), ['domain', 'schema', 'instanceId'])
    assert.equal(marker.domain, 'dsh-team-v040')
    assert.equal(marker.schema, 3)
    assert.equal(marker.instanceId, instanceId)
    const canonical = JSON.stringify({ domain: 'dsh-team-v040', schema: 3, instanceId })
    assert.ok(markerText === canonical || markerText === `${canonical}\n`)
    await assert.rejects(async () => {
      openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })
    })
  } finally {
    opened.close()
  }

  assert.deepEqual((await readdir(domain)).sort(), ['format.json', 'team.sqlite'])
  const domainInfo = await lstat(domain)
  assert.equal(domainInfo.isDirectory(), true)
  assert.equal(domainInfo.isSymbolicLink(), false)
  assert.equal(domainInfo.mode & 0o777, 0o700)
  assert.equal(domainInfo.uid, process.getuid?.())
  for (const filePath of [markerPath, databasePath]) {
    const fileInfo = await lstat(filePath)
    assert.equal(fileInfo.isFile(), true)
    assert.equal(fileInfo.isSymbolicLink(), false)
    assert.equal(fileInfo.nlink, 1)
    assert.equal(fileInfo.mode & 0o777, 0o600)
    assert.equal(fileInfo.uid, process.getuid?.())
  }

  const databaseBytes = await readFile(databasePath)
  assert.ok(databaseBytes.length >= 100)
  assert.equal(databaseBytes.subarray(0, 16).toString('latin1'), 'SQLite format 3\u0000')
  const encodedPageSize = databaseBytes.readUInt16BE(16)
  const pageSize = encodedPageSize === 1 ? 65536 : encodedPageSize
  assert.ok(pageSize >= 512 && (pageSize & (pageSize - 1)) === 0)
  assert.equal(databaseBytes[18], 1)
  assert.equal(databaseBytes[19], 1)
  assert.equal(databaseBytes[20], 0)
  assert.deepEqual([...databaseBytes.subarray(21, 24)], [64, 32, 32])
  assert.ok(databaseBytes.readUInt32BE(24) > 0)
  assert.equal(databaseBytes.readUInt32BE(44), 4)
  assert.equal(databaseBytes.readUInt32BE(56), 1)
  assert.equal(databaseBytes.readUInt32BE(60), 3)
  assert.equal(databaseBytes.readUInt32BE(68), 0x44534834)
  const pageCount = databaseBytes.readUInt32BE(28)
  assert.ok(pageCount > 0)
  assert.equal(databaseBytes.length, pageCount * pageSize)

  const readDomainState = async (directory: string) => {
    const directoryInfo = await lstat(directory, { bigint: true })
    const entries = (await readdir(directory)).sort()
    const files = await Promise.all(
      entries.map(async entry => {
        const filePath = join(directory, entry)
        const fileInfo = await lstat(filePath, { bigint: true })
        return {
          entry,
          bytes: await readFile(filePath),
          ino: fileInfo.ino,
          mode: fileInfo.mode,
          uid: fileInfo.uid,
          nlink: fileInfo.nlink,
          size: fileInfo.size,
          mtimeNs: fileInfo.mtimeNs,
          ctimeNs: fileInfo.ctimeNs,
        }
      }),
    )
    return {
      directory: {
        ino: directoryInfo.ino,
        mode: directoryInfo.mode,
        uid: directoryInfo.uid,
        size: directoryInfo.size,
        mtimeNs: directoryInfo.mtimeNs,
        ctimeNs: directoryInfo.ctimeNs,
      },
      files,
    }
  }

  const completedState = await readDomainState(domain)
  await assert.rejects(async () => {
    openStore({ home, workspace, mode: 'initialize' })
  })
  assert.deepEqual(await readDomainState(domain), completedState)

  const resumed = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })
  try {
    assert.equal(resumed.instanceId, instanceId)
  } finally {
    resumed.close()
  }

  const snapshot = await readDomainState(domain)
  assert.throws(() => openStore({
    home, workspace, mode: 'resume', expectedInstanceId: instanceId, sessionId: 'unbound-session',
  }), /session binding/)
  assert.deepEqual(await readDomainState(domain), snapshot)
  const damaged = Buffer.from(databaseBytes)
  damaged[21] = 0
  await writeFile(databasePath, damaged)
  const corrupt = await readDomainState(domain)
  assert.throws(() => openStore({ home, workspace, mode: 'resume' }), /unsupported team database format/)
  assert.deepEqual(await readDomainState(domain), corrupt)
  await writeFile(databasePath, databaseBytes)

  const setup = startStorage(services(home), { mode: 'new-team' })
  try {
    setup.store.db.prepare('INSERT INTO bindings (session_id, instance_id, role, team, member) VALUES (?, ?, ?, ?, ?)')
      .run('new-leader', instanceId, 'leader', 'team', 'lead')
  } finally { setup.store.close() }
  const withBinding = await readDomainState(domain)
  assert.throws(() => startStorage(services(home), { ...request, sessionId: 'obsolete', instanceId }), /host session/)
  assert.throws(() => startStorage(services(home), request), /identity/)
  assert.deepEqual(await readDomainState(domain), withBinding)
  const active = startStorage(services(home), { ...request, instanceId })
  try {
    assert.deepEqual(active.binding, { sessionId: 'new-leader', instanceId, role: 'leader', team: 'team', member: 'lead' })
    assert.equal(active.store.db.prepare('PRAGMA foreign_keys').get()?.foreign_keys, 1)
    assert.equal(active.store.db.prepare('PRAGMA trusted_schema').get()?.trusted_schema, 0)
    assert.equal(active.store.db.prepare('PRAGMA synchronous').get()?.synchronous, 2)
  } finally { active.store.close() }

  const originalMarker = await readFile(markerPath, 'utf8')
  assert.ok(originalMarker.includes(instanceId))
  const alteredInstanceId = (instanceId.charAt(0) === '0' ? '1' : '0') + instanceId.slice(1)
  assert.notEqual(alteredInstanceId, instanceId)
  const alteredMarker = originalMarker.replace(instanceId, alteredInstanceId)
  assert.notEqual(alteredMarker, originalMarker)
  await writeFile(markerPath, alteredMarker, 'utf8')

  const alteredState = await readDomainState(domain)
  await assert.rejects(async () => {
    openStore({ home, workspace, mode: 'resume', expectedInstanceId: alteredInstanceId })
  })
  assert.deepEqual(await readDomainState(domain), alteredState)
})
