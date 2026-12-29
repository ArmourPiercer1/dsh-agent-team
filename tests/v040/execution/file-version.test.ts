/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R5.4首","variant":"versioned-fs","evidence":["test:pass"],"tests":[
  ["v040-versioned-fs-1","versioned reads and publishes preserve the legacy results","The same regular-file API supports both explicit and omitted versions"],
  ["v040-versioned-fs-2","expected versions reject stale overwrites without changing content","A stale revision cannot replace a newer file or report success"],
  ["v040-versioned-fs-3","versioned reads reject snapshot changes across the verified handle","Check descriptor identity before and after reading an approved target"],
  ["v040-versioned-fs-4","versioned overwrite succeeds on write-only targets without reading content","A write-only path accepts existing content replacement without reading it back"],
  ["v040-versioned-fs-5","versioned file calls refuse malformed, denied, duplicate and oversized inputs","Denied and malformed calls, large writes and duplicate paths leave the target unchanged"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, writeFileSync } from 'node:fs'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compilePolicy } from '@dsh-agent-team/policy'
import type { Context } from '@dsh-agent-team/policy'
import { key } from '../policy/examples.ts'
import { readBoundFileVersioned } from '../../../packages/execution/src/fs.ts'
import { openSession } from '../../../packages/execution/src/session.ts'
import { newHome, requireHome } from '../support/home.mjs'

function fileCall(context: Context) {
  return { context, key: key('edit'), service: 'files', deadline: Date.now() + 86_400_000 }
}

function versionAt(path: string): string {
  const stat = lstatSync(path, { bigint: true })
  return createHash('sha256')
    .update(`${stat.dev}\0${stat.ino}\0${stat.mode}\0${stat.nlink}\0${stat.size}\0${stat.mtimeNs}\0${stat.ctimeNs}`)
    .digest('hex')
}

async function openFileSession(workspace: string) {
  const context: Context = {
    subject: { product: 'team', host: 'rc31', session: 'session-a', generation: 1, teamRoot: 'team-a', role: 'member', member: 'operator' },
    workspace, revision: 1,
  }
  const rules = { read: { allow: ['src'] }, write: { allow: ['build'] } }
  const compiled = compilePolicy({
    context, backend: 'landlock',
    capabilities: [{ key: key('edit'), service: 'files', executor: 'fs', effects: ['read', 'write'] }],
    tools: [{ key: key('edit'), template: rules, hard: [{ source: 'deployment', rules }] }],
  })
  if (!compiled.ok) assert.fail(compiled.reason)
  return { session: openSession(context, compiled.value), context }
}

test('versioned reads and publishes preserve the legacy results', async (t) => {
  const workspace = await newHome('version-basic')
  t.after(async () => { await rm(await requireHome(workspace), { recursive: true }) })
  await mkdir(join(workspace, 'src'), { recursive: true })
  await mkdir(join(workspace, 'build'), { recursive: true })
  await writeFile(join(workspace, 'src', 'existing.txt'), 'alpha\n')

  const { session, context } = await openFileSession(workspace)
  t.after(() => session.close())
  const calls = fileCall(context)

  const first = session.readVersioned({ ...calls, target: 'src/existing.txt', callId: 'version-read-1' })
  if (!first.ok) assert.fail(first.reason)
  assert.equal(first.value, 'alpha\n')
  assert.match(first.version, /^[0-9a-f]{64}$/)

  const second = session.readVersioned({ ...calls, target: 'src/existing.txt', callId: 'version-read-2' })
  assert.deepEqual(second, first)
  assert.deepEqual(session.read({ ...calls, target: 'src/existing.txt', callId: 'legacy-read' }), {
    ok: true,
    value: 'alpha\n',
  })

  const created = session.publishVersioned({
    ...calls,
    target: 'build/created.txt',
    content: 'created\n',
    mode: 'create',
    callId: 'version-create',
  })
  if (!created.ok) assert.fail(created.reason)
  assert.equal(created.value, '')
  assert.match(created.version, /^[0-9a-f]{64}$/)
  assert.deepEqual(readBoundFileVersioned(join(workspace, 'build', 'created.txt'), () => true), {
    value: 'created\n',
    version: created.version,
  })

  assert.deepEqual(session.publish({
    ...calls,
    target: 'build/legacy.txt',
    content: 'legacy\n',
    mode: 'create',
    callId: 'legacy-create',
  }), { ok: true, value: '' })
  assert.equal(await readFile(join(workspace, 'build', 'legacy.txt'), 'utf8'), 'legacy\n')
})

test('expected versions reject stale overwrites without changing content', async (t) => {
  const workspace = await newHome('version-overwrite')
  t.after(async () => { await rm(await requireHome(workspace), { recursive: true }) })
  await mkdir(join(workspace, 'build'), { recursive: true })
  const { session, context } = await openFileSession(workspace)
  t.after(() => session.close())
  const calls = fileCall(context)
  const path = join(workspace, 'build', 'versioned.txt')

  const created = session.publishVersioned({
    ...calls,
    target: 'build/versioned.txt',
    content: 'first',
    mode: 'create',
    callId: 'overwrite-create',
  })
  if (!created.ok) assert.fail(created.reason)

  const updated = session.publishVersioned({
    ...calls,
    target: 'build/versioned.txt',
    content: 'second',
    mode: 'overwrite',
    expectedVersion: created.version,
    callId: 'overwrite-current',
  })
  if (!updated.ok) assert.fail(updated.reason)
  assert.notEqual(updated.version, created.version)
  assert.deepEqual(readBoundFileVersioned(path, () => true), { value: 'second', version: updated.version })

  const stale = session.publishVersioned({
    ...calls,
    target: 'build/versioned.txt',
    content: 'stale',
    mode: 'overwrite',
    expectedVersion: created.version,
    callId: 'overwrite-stale',
  })
  assert.deepEqual(stale, { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(path, 'utf8'), 'second')
  assert.deepEqual(readBoundFileVersioned(path, () => true), { value: 'second', version: updated.version })

  const bare = session.publishVersioned({
    ...calls,
    target: 'build/versioned.txt',
    content: 'third',
    mode: 'overwrite',
    callId: 'overwrite-bare',
  })
  if (!bare.ok) assert.fail(bare.reason)
  assert.equal(await readFile(path, 'utf8'), 'third')

  assert.deepEqual(session.publish({
    ...calls,
    target: 'build/versioned.txt',
    content: 'fourth',
    mode: 'overwrite',
    callId: 'legacy-overwrite',
  }), { ok: true, value: '' })
  assert.equal(await readFile(path, 'utf8'), 'fourth')

  assert.deepEqual(session.publish({
    ...calls,
    target: 'build/versioned.txt',
    content: 'replacement',
    mode: 'replace',
    callId: 'legacy-replace',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(path, 'utf8'), 'fourth')
})

test('versioned reads reject snapshot changes across the verified handle', async (t) => {
  const workspace = await newHome('version-consistency')
  t.after(async () => { await rm(await requireHome(workspace), { recursive: true }) })
  await mkdir(join(workspace, 'src'), { recursive: true })
  const path = join(workspace, 'src', 'changing.txt')
  await writeFile(path, 'stable\n')

  const stable = readBoundFileVersioned(path, () => true)
  assert.deepEqual(readBoundFileVersioned(path, () => true), stable)

  let calls = 0
  assert.throws(() => readBoundFileVersioned(path, () => {
    calls += 1
    if (calls === 2) writeFileSync(path, 'changed before read\n')
    return true
  }), /bound file read failed/)

  await writeFile(path, 'stable-again\n')
  calls = 0
  assert.throws(() => readBoundFileVersioned(path, () => {
    calls += 1
    if (calls === 3) writeFileSync(path, 'changed after read\n')
    return true
  }), /bound file read failed/)
})

test('versioned overwrite succeeds on write-only targets without reading content', async (t) => {
  const workspace = await newHome('version-write-only')
  t.after(async () => { await rm(await requireHome(workspace), { recursive: true }) })
  await mkdir(join(workspace, 'build'), { recursive: true })
  const { session, context } = await openFileSession(workspace)
  t.after(() => session.close())
  const calls = fileCall(context)

  const barePath = join(workspace, 'build', 'write-only-bare.txt')
  await writeFile(barePath, 'before\n')
  await chmod(barePath, 0o200)
  const bare = session.publishVersioned({
    ...calls,
    target: 'build/write-only-bare.txt',
    content: 'after\n',
    mode: 'overwrite',
    callId: 'write-only-bare',
  })
  if (!bare.ok) assert.fail(bare.reason)
  await chmod(barePath, 0o600)
  assert.equal(await readFile(barePath, 'utf8'), 'after\n')

  const checkedPath = join(workspace, 'build', 'write-only-checked.txt')
  await writeFile(checkedPath, 'initial\n')
  await chmod(checkedPath, 0o200)
  const expected = versionAt(checkedPath)
  const checked = session.publishVersioned({
    ...calls,
    target: 'build/write-only-checked.txt',
    content: 'checked\n',
    mode: 'overwrite',
    expectedVersion: expected,
    callId: 'write-only-checked',
  })
  if (!checked.ok) assert.fail(checked.reason)
  assert.equal(versionAt(checkedPath), checked.version)
  await chmod(checkedPath, 0o600)
  assert.equal(await readFile(checkedPath, 'utf8'), 'checked\n')
})

test('versioned file calls refuse malformed, denied, duplicate and oversized inputs', async (t) => {
  const workspace = await newHome('version-errors')
  t.after(async () => { await rm(await requireHome(workspace), { recursive: true }) })
  await mkdir(join(workspace, 'src'), { recursive: true })
  await mkdir(join(workspace, 'build'), { recursive: true })
  await writeFile(join(workspace, 'src', 'existing.txt'), 'stable\n')
  const { session, context } = await openFileSession(workspace)
  t.after(() => session.close())
  const calls = fileCall(context)

  assert.deepEqual(session.readVersioned({
    ...calls,
    target: 'build/blocked.txt',
    callId: 'denied-version-read',
  }), { ok: false, reason: 'read denied' })

  assert.deepEqual(session.readVersioned({
    ...calls,
    target: 'src/existing.txt',
    callId: 'malformed-tool-read',
    key: { source: 'native', owner: 'fixture', name: '' },
  }), { ok: false, reason: 'malformed tool' })

  const shared = session.readVersioned({
    ...calls,
    target: 'src/existing.txt',
    callId: 'shared-version-read',
  })
  if (!shared.ok) assert.fail(shared.reason)
  assert.deepEqual(session.read({
    ...calls,
    target: 'src/existing.txt',
    callId: 'shared-version-read',
  }), { ok: false, reason: 'duplicate call' })

  assert.deepEqual(session.publishVersioned({
    ...calls,
    target: 'build/invalid-create.txt',
    content: 'invalid',
    mode: 'create',
    expectedVersion: shared.version,
    callId: 'invalid-create-expected',
  }), { ok: false, reason: 'malformed call' })
  assert.equal(existsSync(join(workspace, 'build', 'invalid-create.txt')), false)

  assert.deepEqual(session.publishVersioned({
    ...calls,
    target: 'build/oversized.txt',
    content: 'x'.repeat(1_048_577),
    mode: 'create',
    callId: 'oversized-publish',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(existsSync(join(workspace, 'build', 'oversized.txt')), false)
})
