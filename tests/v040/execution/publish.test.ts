/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"write-only-publish","evidence":["test:pass"],"tests":[["v040-execution-publish-create","R2.2 publishes real bytes through a write-only key and refuses existing, escaped, and protected targets","checks write-only admission, real UTF-8 bytes, no-clobber creation, escape and alias refusal, expired calls, protected control files, and session read refusal"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"publish-alias-refusals","evidence":["test:pass"],"tests":[["v040-execution-publish-aliases","R2.2 refuses aliased replacement targets without changing linked or external bytes","checks hardlinked and symlinked replacement refusal while verifying both target bytes remain unchanged"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"write-only-overwrite","evidence":["test:pass"],"tests":[["v040-execution-publish-overwrite","R2.2 overwrites only authorized existing regular files in place and keeps missing, linked, symlinked, denied, expired, duplicate, and replacement cases unchanged","checks write-only in-place overwrite and truncation, missing, hardlink, symlink, and symlinked-parent refusals, denied control paths, call reservations, and ordinary replace refusal"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"publish-overwrite-swaps","evidence":["test:pass"],"tests":[["v040-execution-publish-overwrite-swaps","R2.2 fails closed when the target inode or its parent identity changes after validation begins","uses the internal publication callback to replace an already-open file and parent directory while verifying original and replacement bytes remain unchanged"]]}]
*/
import assert from 'node:assert/strict'
import { readdirSync, renameSync, statSync } from 'node:fs'
import { link, mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import {
  compilePolicy,
  type Capability,
  type Context,
  type Rules,
  type Snapshot,
  type ToolKey,
} from '@dsh-agent-team/policy'
import { publishBoundFile } from '../../../packages/execution/src/fs.ts'
import { openSession, type FileRead } from '../../../packages/execution/src/session.ts'
import { newHome } from '../support/home.mjs'

const PUBLISHER: ToolKey = { source: 'native', owner: 'fixture', name: 'publisher' }
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'deny',
  web: 'deny',
}

function publisherBinding(workspace: string): Readonly<{ context: Context; snapshot: Snapshot }> {
  const context: Context = {
    subject: { product: 'guard', host: 'v040-linux', session: 'publish-fixture', generation: 1 },
    workspace,
    revision: 1,
  }
  const capability: Capability = {
    key: PUBLISHER,
    service: 'files',
    executor: 'fs',
    effects: ['write'],
  }
  const compiled = compilePolicy({
    context,
    backend: 'bwrap',
    capabilities: [capability],
    tools: [{
      key: capability.key,
      hard: [{ source: 'deployment', rules: CEILINGS }],
      template: { write: { allow: ['.'], deny: ['.dsh-guard'], default: 'deny' } },
    }],
  })
  if (!compiled.ok) assert.fail(compiled.reason)
  return { context, snapshot: compiled.value }
}

function fileCall(
  context: Context,
  target: string,
  callId: string,
  deadline = Date.now() + 60_000,
): FileRead {
  return { context, key: PUBLISHER, service: 'files', target, callId, deadline }
}

function openedInProcess(path: string): boolean {
  const target = statSync(path, { bigint: true })
  for (const entry of readdirSync('/proc/self/fd')) {
    try {
      const opened = statSync('/proc/self/fd/' + entry, { bigint: true })
      if (opened.dev === target.dev && opened.ino === target.ino) return true
    } catch {}
  }
  return false
}

test('R2.2 publishes real bytes through a write-only key and refuses existing, escaped, and protected targets', async (t) => {
  const home = await newHome('execution-publish-create')
  const workspace = join(home, 'workspace')
  const out = join(workspace, 'out')
  const guard = join(workspace, '.dsh-guard')
  const outsideDir = join(home, 'outside-dir')
  const policyPath = join(guard, 'policy.yaml')
  const policyBytes = 'version: 1\ntools: {}\n'
  await mkdir(out, { recursive: true })
  await mkdir(guard)
  await mkdir(outsideDir)
  await writeFile(policyPath, policyBytes)
  await symlink(outsideDir, join(out, 'alias-dir'))

  const { context, snapshot } = publisherBinding(workspace)
  const session = openSession(context, snapshot)
  t.after(() => session.close())

  const content = 'published α\n第二行\n'
  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/new.txt', 'create-new'),
    content,
    mode: 'create',
  }), { ok: true, value: '' })
  assert.equal(await readFile(join(out, 'new.txt'), 'utf8'), content)

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/new.txt', 'create-existing'),
    content: 'must not overwrite\n',
    mode: 'create',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(join(out, 'new.txt'), 'utf8'), content)

  assert.deepEqual(session.read(fileCall(context, 'out/new.txt', 'write-only-read')), {
    ok: false,
    reason: 'unsupported tool',
  })

  const escapedPath = join(home, 'escaped.txt')
  assert.equal(session.publish({
    ...fileCall(context, '../escaped.txt', 'escape-workspace'),
    content: 'escaped\n',
    mode: 'create',
  }).ok, false)
  await assert.rejects(readFile(escapedPath))

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/alias-dir/alias.txt', 'symlink-parent'),
    content: 'through symlink\n',
    mode: 'create',
  }), { ok: false, reason: 'publish failed' })
  await assert.rejects(readFile(join(outsideDir, 'alias.txt')))

  assert.deepEqual(session.publish({
    ...fileCall(context, '.dsh-guard/policy.yaml', 'protected-policy'),
    content: 'overwritten policy\n',
    mode: 'replace',
  }), { ok: false, reason: 'publish denied' })
  assert.equal(await readFile(policyPath, 'utf8'), policyBytes)

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/late.txt', 'expired-publish', 0),
    content: 'too late\n',
    mode: 'create',
  }), { ok: false, reason: 'expired call' })
  await assert.rejects(readFile(join(out, 'late.txt')))
})

test('R2.2 refuses aliased replacement targets without changing linked or external bytes', async (t) => {
  const home = await newHome('execution-publish-alias')
  const workspace = join(home, 'workspace')
  const out = join(workspace, 'out')
  const original = 'hardlinked original\n'
  const external = 'external original\n'
  await mkdir(out, { recursive: true })
  await writeFile(join(out, 'hard.txt'), original)
  await link(join(out, 'hard.txt'), join(home, 'peer.txt'))
  await writeFile(join(home, 'external.txt'), external)
  await symlink(join(home, 'external.txt'), join(out, 'external-link.txt'))

  const { context, snapshot } = publisherBinding(workspace)
  const session = openSession(context, snapshot)
  t.after(() => session.close())

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/hard.txt', 'replace-hardlink'),
    content: 'replaced hardlink\n',
    mode: 'replace',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(join(out, 'hard.txt'), 'utf8'), original)
  assert.equal(await readFile(join(home, 'peer.txt'), 'utf8'), original)

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/external-link.txt', 'replace-symlink'),
    content: 'replaced symlink target\n',
    mode: 'replace',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(join(home, 'external.txt'), 'utf8'), external)
})

test('R2.2 overwrites only authorized existing regular files in place and keeps missing, linked, symlinked, denied, expired, duplicate, and replacement cases unchanged', async (t) => {
  const home = await newHome('execution-publish-overwrite')
  const workspace = join(home, 'workspace')
  const out = join(workspace, 'out')
  const guard = join(workspace, '.dsh-guard')
  const outsideDir = join(home, 'outside-dir')
  const policyPath = join(guard, 'policy.yaml')
  const policyBytes = 'version: 1\ntools: {}\n'
  await mkdir(out, { recursive: true })
  await mkdir(guard)
  await mkdir(outsideDir)
  await writeFile(policyPath, policyBytes)
  await symlink(outsideDir, join(out, 'alias-dir'))

  const { context, snapshot } = publisherBinding(workspace)
  const session = openSession(context, snapshot)
  t.after(() => session.close())

  const targetPath = join(out, 'overwrite.txt')
  const original = 'old bytes that must be fully truncated before replacement\n'
  const content = 'overwritten α\nsecond line\n'
  await writeFile(targetPath, original)

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/overwrite.txt', 'overwrite-existing'),
    content,
    mode: 'overwrite',
  }), { ok: true, value: '' })
  assert.equal(await readFile(targetPath, 'utf8'), content)

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/overwrite.txt', 'overwrite-existing'),
    content: 'duplicate must not write\n',
    mode: 'overwrite',
  }), { ok: false, reason: 'duplicate call' })
  assert.equal(await readFile(targetPath, 'utf8'), content)

  assert.deepEqual(session.read(fileCall(context, 'out/overwrite.txt', 'overwrite-read')), {
    ok: false,
    reason: 'unsupported tool',
  })

  const missingPath = join(out, 'missing-overwrite.txt')
  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/missing-overwrite.txt', 'overwrite-missing'),
    content: 'must not create\n',
    mode: 'overwrite',
  }), { ok: false, reason: 'publish failed' })
  await assert.rejects(readFile(missingPath))

  const hardPath = join(out, 'hard-overwrite.txt')
  const hardPeer = join(home, 'hard-overwrite-peer.txt')
  const hardBytes = 'hardlinked bytes\n'
  await writeFile(hardPath, hardBytes)
  await link(hardPath, hardPeer)
  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/hard-overwrite.txt', 'overwrite-hardlink'),
    content: 'must not replace hardlink\n',
    mode: 'overwrite',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(hardPath, 'utf8'), hardBytes)
  assert.equal(await readFile(hardPeer, 'utf8'), hardBytes)

  const externalPath = join(home, 'external-overwrite.txt')
  const externalBytes = 'external bytes\n'
  const symlinkPath = join(out, 'symlink-overwrite.txt')
  await writeFile(externalPath, externalBytes)
  await symlink(externalPath, symlinkPath)
  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/symlink-overwrite.txt', 'overwrite-symlink'),
    content: 'must not follow symlink\n',
    mode: 'overwrite',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(externalPath, 'utf8'), externalBytes)

  const outsideFile = join(outsideDir, 'existing.txt')
  const outsideBytes = 'outside directory bytes\n'
  await writeFile(outsideFile, outsideBytes)
  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/alias-dir/existing.txt', 'overwrite-symlink-parent'),
    content: 'must not traverse symlink parent\n',
    mode: 'overwrite',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(outsideFile, 'utf8'), outsideBytes)

  assert.deepEqual(session.publish({
    ...fileCall(context, '.dsh-guard/policy.yaml', 'overwrite-protected-policy'),
    content: 'overwritten policy\n',
    mode: 'overwrite',
  }), { ok: false, reason: 'publish denied' })
  assert.equal(await readFile(policyPath, 'utf8'), policyBytes)

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/overwrite.txt', 'overwrite-protected-policy'),
    content: 'reused denied reservation\n',
    mode: 'overwrite',
  }), { ok: false, reason: 'duplicate call' })
  assert.equal(await readFile(targetPath, 'utf8'), content)

  const latePath = join(out, 'late-overwrite.txt')
  const lateBytes = 'late original bytes\n'
  await writeFile(latePath, lateBytes)
  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/late-overwrite.txt', 'expired-overwrite', 0),
    content: 'too late\n',
    mode: 'overwrite',
  }), { ok: false, reason: 'expired call' })
  assert.equal(await readFile(latePath, 'utf8'), lateBytes)

  assert.deepEqual(session.publish({
    ...fileCall(context, 'out/overwrite.txt', 'replace-existing-regular'),
    content: 'replacement by rename must fail\n',
    mode: 'replace',
  }), { ok: false, reason: 'publish failed' })
  assert.equal(await readFile(targetPath, 'utf8'), content)
})

test('R2.2 fails closed when the target inode or its parent identity changes after validation begins', async () => {
  const home = await newHome('execution-publish-overwrite-swaps')

  const fileRoot = join(home, 'file-swap')
  const directFile = join(fileRoot, 'target.txt')
  const movedFile = join(fileRoot, 'moved.txt')
  const freshFile = join(fileRoot, 'fresh.txt')
  const directOriginal = 'direct original bytes\n'
  const directReplacement = 'direct replacement bytes\n'
  await mkdir(fileRoot)
  await writeFile(directFile, directOriginal)
  await writeFile(freshFile, directReplacement)

  let fileSwapped = false
  const swapFile = (): boolean => {
    if (!fileSwapped && openedInProcess(directFile)) {
      fileSwapped = true
      renameSync(directFile, movedFile)
      renameSync(freshFile, directFile)
    }
    return true
  }
  assert.throws(
    () => publishBoundFile(directFile, 'must not be published\n', 'overwrite', swapFile),
    /bound file publish failed/,
  )
  assert.equal(fileSwapped, true)
  assert.equal(await readFile(movedFile, 'utf8'), directOriginal)
  assert.equal(await readFile(directFile, 'utf8'), directReplacement)

  const parentRoot = join(home, 'parent-swap')
  const activeParent = join(parentRoot, 'active')
  const displacedParent = join(parentRoot, 'displaced')
  const stagedParent = join(parentRoot, 'staged')
  const parentTarget = join(activeParent, 'target.txt')
  const parentReplacementTarget = join(stagedParent, 'target.txt')
  const parentOriginal = 'parent original bytes\n'
  const parentReplacement = 'parent replacement bytes\n'
  await mkdir(activeParent, { recursive: true })
  await mkdir(stagedParent)
  await writeFile(parentTarget, parentOriginal)
  await writeFile(parentReplacementTarget, parentReplacement)

  let parentSwapped = false
  const swapParent = (): boolean => {
    if (!parentSwapped && openedInProcess(activeParent)) {
      parentSwapped = true
      renameSync(activeParent, displacedParent)
      renameSync(stagedParent, activeParent)
    }
    return true
  }
  assert.throws(
    () => publishBoundFile(parentTarget, 'must not be published\n', 'overwrite', swapParent),
    /bound file publish failed/,
  )
  assert.equal(parentSwapped, true)
  assert.equal(await readFile(join(displacedParent, 'target.txt'), 'utf8'), parentOriginal)
  assert.equal(await readFile(parentTarget, 'utf8'), parentReplacement)
})
