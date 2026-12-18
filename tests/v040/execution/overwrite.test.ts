/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"overwrite-final-tamper","evidence":["test:pass"],"tests":[["v040-overwrite-final-tamper","R2.2 detects same-length overwrite tampering during final validation and reports applied","checks equal-length on-disk tampering during the final overwrite validation, PublishFailure.effect=applied, and surviving actual bytes"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"create-directory-fsync","evidence":["test:pass"],"tests":[["v040-create-directory-fsync","R2.2 reports applied when directory fsync fails after create link and keeps the published file","checks mocked EIO from directory fsync after link, applied failure effect, persisted content, and no temporary entry"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"overwrite-write-only-mode","evidence":["test:pass"],"tests":[["v040-overwrite-write-only-mode","R2.2 overwrites a mode 0200 file without reopening it for reading","checks mode 0200 read refusal, successful write-only overwrite and truncation, and final bytes after restoring read access; skips root"]]}]
*/
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import fs from 'node:fs'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { PublishFailure, publishBoundFile } from '../../../packages/execution/src/fs.ts'
import { newHome } from '../support/home.mjs'

test('R2.2 detects same-length overwrite tampering during final validation and reports applied', async () => {
  const home = await newHome('execution-overwrite-tamper')
  const target = join(home, 'target.txt')
  const original = 'original bytes\n'
  const replacement = 'written-bytes!\n'
  const tampered = 'TAMPERED-SAME!\n'
  assert.equal(Buffer.byteLength(tampered, 'utf8'), Buffer.byteLength(replacement, 'utf8'))
  await writeFile(target, original)

  let tamperCount = 0
  const validate = (): boolean => {
    if (readFileSync(target, 'utf8') !== replacement) return true
    writeFileSync(target, tampered)
    // Make the timestamp change observable even on a coarse clock.
    fs.utimesSync(target, 1, 1)
    tamperCount += 1
    return true
  }

  assert.throws(
    () => publishBoundFile(target, replacement, 'overwrite', validate),
    (error: unknown) => error instanceof PublishFailure && error.effect === 'applied',
  )
  assert.equal(tamperCount, 1)
  assert.equal(await readFile(target, 'utf8'), tampered)
})

test('R2.2 reports applied when directory fsync fails after create link and keeps the published file', async (t) => {
  const home = await newHome('execution-create-directory-fsync')
  const target = join(home, 'state')
  const content = 'created bytes visible despite fsync failure\n'

  const fsyncSync = fs.fsyncSync
  let directoryFsyncs = 0
  const spy = t.mock.method(fs, 'fsyncSync', (fd: number) => {
    if (fs.fstatSync(fd).isDirectory()) {
      directoryFsyncs += 1
      throw Object.assign(new Error('simulated directory fsync failure'), { code: 'EIO' })
    }
    fsyncSync(fd)
  })
  syncBuiltinESMExports()
  try {
    assert.throws(
      () => publishBoundFile(target, content, 'create', () => true),
      (error: unknown) => error instanceof PublishFailure && error.effect === 'applied',
    )
  } finally {
    spy.mock.restore()
    syncBuiltinESMExports()
  }
  assert.ok(directoryFsyncs > 0)
  assert.equal(await readFile(target, 'utf8'), content)
  assert.deepEqual(readdirSync(home), ['state'])
})

test('R2.2 overwrites a mode 0200 file without reopening it for reading', async () => {
  const home = await newHome('execution-overwrite-write-only')
  const target = join(home, 'write-only.txt')
  const original = 'write-only original bytes\n'
  const replacement = 'short replacement\n'
  await writeFile(target, original, { mode: 0o200 })
  await chmod(target, 0o200)

  try {
    if (process.getuid?.() !== 0) assert.throws(
      () => readFileSync(target, 'utf8'),
      (error: unknown) => error instanceof Error && (error as NodeJS.ErrnoException).code === 'EACCES',
    )
    publishBoundFile(target, replacement, 'overwrite', () => true)
  } finally {
    await chmod(target, 0o600)
  }
  assert.equal(await readFile(target, 'utf8'), replacement)
})
