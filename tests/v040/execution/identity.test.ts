/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"files-read-last-check","evidence":["test:pass"],"tests":[["v040-execution-files-read-swap","R2.2 refuses a read whose target changes before the final identity check","swaps the target inode during final validation and verifies both original and replacement bytes remain unchanged"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"files-create-parent-last-check","evidence":["test:pass"],"tests":[["v040-execution-files-create-parent","R2.2 refuses create when its parent identity changes before publication","swaps the pinned parent during final validation and verifies the staged directory stays intact and no temporary entry survives"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"files-create-callback-target","evidence":["test:pass"],"tests":[["v040-execution-files-create-callback","R2.2 create never overwrites a target appearing during final validation","creates the destination from the final validation callback and verifies its bytes remain with no temporary entry left behind"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"files-read-alias-refusal","evidence":["test:pass"],"tests":[["v040-execution-files-read-aliases","R2.2 refuses hard-linked and symbolic read aliases without changing bytes","reads through a hard link and a symlink and verifies both refuse while every original entry remains unchanged"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"files-replace-unsupported","evidence":["test:pass"],"tests":[["v040-execution-files-replace-unsupported","R2.2 rejects unsupported atomic replace before validation or side effects","invokes the real publisher with the unsupported replace mode and verifies no validation, write, or temporary entry occurs"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"files-multi-target-preflight","evidence":["test:pass"],"tests":[["v040-execution-files-multi-target","R2.2 rejects an ambiguous multi-target path before validating or touching either target","passes a NUL-joined two-target string to read and create and verifies no callbacks, writes, or temporary entries occur"]]}]
*/
import assert from 'node:assert/strict'
import { renameSync, writeFileSync } from 'node:fs'
import { link, mkdir, readFile, readdir, readlink, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { PublishFailure, publishBoundFile, readBoundFile } from '../../../packages/execution/src/fs.ts'
import { newHome } from '../support/home.mjs'

test('R2.2 refuses a read whose target changes before the final identity check', async () => {
  const home = await newHome('execution-files-read-swap')
  const dir = join(home, 'workspace')
  const target = join(dir, 'target.txt')
  const moved = join(dir, 'moved.txt')
  const fresh = join(dir, 'fresh.txt')
  const original = 'original bytes\n'
  const replacement = 'replacement bytes\n'
  await mkdir(dir)
  await writeFile(target, original)
  await writeFile(fresh, replacement)
  let checks = 0
  assert.throws(() => readBoundFile(target, () => {
    checks += 1
    if (checks === 3) {
      renameSync(target, moved)
      renameSync(fresh, target)
    }
    return true
  }), /bound file read failed/)
  assert.equal(checks, 3)
  assert.equal(await readFile(moved, 'utf8'), original)
  assert.equal(await readFile(target, 'utf8'), replacement)
  assert.deepEqual((await readdir(dir)).sort(), ['moved.txt', 'target.txt'])
})

test('R2.2 refuses create when its parent identity changes before publication', async () => {
  const home = await newHome('execution-files-create-parent')
  const root = join(home, 'root')
  const active = join(root, 'active')
  const displaced = join(root, 'displaced')
  const staged = join(root, 'staged')
  const target = join(active, 'new.txt')
  const kept = 'staged bytes unchanged\n'
  await mkdir(active, { recursive: true })
  await mkdir(staged)
  await writeFile(join(staged, 'keep.txt'), kept)
  let checks = 0
  let swapped = false
  const validate = (): boolean => {
    checks += 1
    if (checks === 5) {
      renameSync(active, displaced)
      renameSync(staged, active)
      swapped = true
    }
    return true
  }
  assert.throws(
    () => publishBoundFile(target, 'created bytes\n', 'create', validate),
    (error: unknown) => error instanceof PublishFailure && error.effect === 'none',
  )
  assert.equal(swapped, true)
  assert.equal(checks, 5)
  assert.deepEqual((await readdir(active)).sort(), ['keep.txt'])
  assert.equal(await readFile(join(active, 'keep.txt'), 'utf8'), kept)
  assert.deepEqual(await readdir(displaced), [])
})

test('R2.2 create never overwrites a target appearing during final validation', async () => {
  const home = await newHome('execution-files-create-callback')
  const dir = join(home, 'workspace')
  const target = join(dir, 'target.txt')
  const during = 'created during validation\n'
  const attempted = 'must not replace it\n'
  await mkdir(dir)
  let checks = 0
  let created = false
  assert.throws(
    () => publishBoundFile(target, attempted, 'create', () => {
      checks += 1
      if (checks === 5) {
        writeFileSync(target, during)
        created = true
      }
      return true
    }),
    (error: unknown) => error instanceof PublishFailure && error.effect === 'none',
  )
  assert.equal(created, true)
  assert.equal(checks, 5)
  assert.equal(await readFile(target, 'utf8'), during)
  assert.deepEqual(await readdir(dir), ['target.txt'])
})

test('R2.2 refuses hard-linked and symbolic read aliases without changing bytes', async () => {
  const home = await newHome('execution-files-read-aliases')
  const dir = join(home, 'workspace')
  const original = join(dir, 'original.txt')
  const peer = join(dir, 'peer.txt')
  const alias = join(dir, 'alias.txt')
  const bytes = 'linked original bytes\n'
  await mkdir(dir)
  await writeFile(original, bytes)
  await link(original, peer)
  await symlink(original, alias)
  assert.throws(() => readBoundFile(peer, () => true), /bound file read failed/)
  assert.throws(() => readBoundFile(alias, () => true), /bound file read failed/)
  assert.equal(await readFile(original, 'utf8'), bytes)
  assert.equal(await readFile(peer, 'utf8'), bytes)
  assert.equal(await readlink(alias), original)
  assert.deepEqual((await readdir(dir)).sort(), ['alias.txt', 'original.txt', 'peer.txt'])
})

test('R2.2 rejects unsupported atomic replace before validation or side effects', async () => {
  const home = await newHome('execution-files-replace')
  const dir = join(home, 'workspace')
  const target = join(dir, 'target.txt')
  const original = 'original bytes\n'
  await mkdir(dir)
  await writeFile(target, original)
  const publish = publishBoundFile as unknown as (path: string, content: string, mode: string, validate: () => boolean) => void
  let checks = 0
  assert.throws(
    () => publish(target, 'replacement bytes\n', 'replace', () => {
      checks += 1
      return true
    }),
    (error: unknown) => error instanceof PublishFailure && error.effect === 'none',
  )
  assert.equal(checks, 0)
  assert.equal(await readFile(target, 'utf8'), original)
  assert.deepEqual(await readdir(dir), ['target.txt'])
})

test('R2.2 rejects an ambiguous multi-target path before validating or touching either target', async () => {
  const home = await newHome('execution-files-multi-target')
  const dir = join(home, 'workspace')
  const first = join(dir, 'first.txt')
  const second = join(dir, 'second.txt')
  const original = 'first original bytes\n'
  await mkdir(dir)
  await writeFile(first, original)
  const ambiguous = `${first}\0${second}`
  let checks = 0
  const validate = (): boolean => {
    checks += 1
    return true
  }
  assert.throws(() => readBoundFile(ambiguous, validate), /bound file read failed/)
  assert.throws(
    () => publishBoundFile(ambiguous, 'two targets\n', 'create', validate),
    (error: unknown) => error instanceof PublishFailure && error.effect === 'none',
  )
  assert.equal(checks, 0)
  assert.equal(await readFile(first, 'utf8'), original)
  await assert.rejects(readFile(second))
  assert.deepEqual(await readdir(dir), ['first.txt'])
})
