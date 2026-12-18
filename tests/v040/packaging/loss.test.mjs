import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { constants } from 'node:fs'
import { copyFile, mkdir, open, readFile, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newHome } from '../support/home.mjs'
import { homeRoot, RC31_HOST } from '../../paths.mjs'

const peer = String.raw`
import { appendFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { serve } from './scripts/v040/ports.mjs'
import { newHome } from './tests/v040/support/home.mjs'
const [id, requested] = process.argv.slice(1)
const home = await newHome('loss')
const log = join(home, 'log')
const send = payload => new Promise((resolve, reject) => process.send(payload, error => error ? reject(error) : resolve()))
await writeFile(log, id + '\n', { flag: 'wx' })
let service
try { service = await serve({ host: 'rc31', id, fixed: Number(requested) }, (req, res) => res.end(id)) } catch (error) {
  if (error.code !== 'NO_PORT') throw error
  await appendFile(log, 'blocked:NO_PORT\n')
  await send({ id, home, log, blocked: error.code })
  process.disconnect()
}
if (service) {
  await appendFile(log, 'ready:' + service.port + '\n')
  const stopping = new Promise(resolve => {
    process.once('message', resolve)
    process.once('disconnect', resolve)
  })
  await send({ id, home, log, port: service.port, pid: process.pid })
  await stopping
  const receipt = await service.close()
  await appendFile(log, JSON.stringify(receipt) + '\n')
  if (process.connected) { await send(receipt); process.disconnect() }
}
`

async function seedClones(work) {
  const seed = join(work, 'seed')
  const inputs = [
    ['scripts/v040/ports.mjs', new URL('../../../scripts/v040/ports.mjs', import.meta.url)],
    ['tests/paths.mjs', new URL('../../paths.mjs', import.meta.url)],
    ['tests/v040/support/home.mjs', new URL('../support/home.mjs', import.meta.url)],
  ]
  for (const [path, url] of inputs) {
    await mkdir(join(seed, dirname(path)), { recursive: true, mode: 0o700 })
    await copyFile(fileURLToPath(url), join(seed, path))
  }
  execFileSync('git', ['init', '--quiet', seed])
  execFileSync('git', ['-C', seed, 'add', '--', ...inputs.map(([path]) => path)])
  execFileSync('git', ['-C', seed, '-c', 'user.name=Lease Test', '-c', 'user.email=lease@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'lease seed'])
  return ['a', 'b'].map(name => {
    const clone = join(work, 'clone-' + name)
    execFileSync('git', ['clone', '--quiet', '--local', '--no-hardlinks', seed, clone])
    return clone
  })
}

async function launch(clone, fixed, children, leases) {
  const id = randomUUID()
  const child = spawn(process.execPath, ['--input-type=module', '-e', peer, id, String(fixed)], { cwd: clone, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
  assert.ok(Number.isInteger(child.pid), 'child must have a pid')
  children.add(child)
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
  const exited = once(child, 'exit')
  const [message] = await Promise.race([once(child, 'message'), exited.then(() => { throw Error('lease child exited before ready: ' + stderr) })])
  assert.equal(message.id, id)
  const owner = { ...message, id, pid: child.pid, clone, child, exited, settled: false }
  if (!message.blocked) leases.push(owner)
  assert.equal(dirname(message.home), homeRoot(clone))
  assert.match(basename(message.home), /^\.dsh-test-v040-loss-[a-f0-9]{32}/)
  assert.equal(message.log, join(message.home, 'log'))
  const lines = (await readFile(message.log, 'utf8')).trimEnd().split('\n')
  if (message.blocked) {
    assert.equal(message.blocked, 'NO_PORT')
    assert.deepEqual(lines, [id, 'blocked:NO_PORT'])
  } else {
    assert.equal(message.pid, child.pid)
    assert.notEqual(message.port, 3080)
    assert.ok(RC31_HOST.portBands.some(([low, high]) => low <= message.port && message.port <= high))
    assert.deepEqual(lines, [id, 'ready:' + message.port])
  }
  return owner
}

async function closeOwner(owner) {
  const report = once(owner.child, 'message')
  assert.equal(owner.child.connected, true)
  owner.child.send('close')
  const [receipt] = await report
  assert.deepEqual(await owner.exited, [0, null])
  assert.deepEqual(receipt, { id: owner.id, port: owner.port, released: true })
  const lines = (await readFile(owner.log, 'utf8')).trimEnd().split('\n')
  assert.equal(lines.length, 3)
  assert.deepEqual(JSON.parse(lines[2]), receipt)
  owner.settled = true
}

async function recover(owner, dir) {
  assert.ok(owner.child.exitCode !== null || owner.child.signalCode !== null, 'lease owner must be stopped')
  const fd = await open(join(dir, String(owner.port)), constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await fd.stat()
    assert(info.isFile() && info.uid === process.getuid() && info.nlink === 1)
    const lock = spawnSync('flock', ['--nonblock', '--conflict-exit-code', '75', '3'], { stdio: ['ignore', 'ignore', 'pipe', fd.fd] })
    assert.equal(lock.status, 0, 'dead lease is still locked')
    assert.deepEqual(JSON.parse(await fd.readFile({ encoding: 'utf8' })), { id: owner.id, pid: owner.pid, port: owner.port })
    await fd.truncate(0)
    await fd.sync()
  } finally { await fd.close() }
}

async function identity(owner) {
  const response = await fetch('http://127.0.0.1:' + owner.port + '/')
  assert.equal(response.status, 200)
  return response.text()
}

test('cooperative stop releases a port while a killed lease stays quarantined until verified cleanup', { timeout: 30000 }, async t => {
  const work = await newHome('loss')
  const children = new Set()
  const leases = []
  const lockDir = join('/tmp', 'dsh-v040-ports-' + (await stat('/proc/self/ns/net', { bigint: true })).ino)
  t.after(async () => {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGKILL')
      await exited.catch(() => {})
    }
    for (const lease of leases) if (!lease.settled) await recover(lease, lockDir)
  })
  const [cloneA, cloneB] = await seedClones(work)
  const owner = await launch(cloneA, 0, children, leases)
  const neighbor = await launch(cloneB, 0, children, leases)
  assert.notEqual(owner.port, neighbor.port)
  assert.notEqual(owner.home, neighbor.home)
  assert.equal(await identity(owner), owner.id)
  assert.equal(await identity(neighbor), neighbor.id)

  await closeOwner(owner)
  const successor = await launch(cloneB, owner.port, children, leases)
  assert.equal(successor.port, owner.port)
  assert.equal(await identity(successor), successor.id)
  assert.equal(await identity(neighbor), neighbor.id)

  const record = join(lockDir, String(successor.port))
  const killed = successor.exited
  assert.equal(successor.child.kill('SIGKILL'), true)
  assert.deepEqual(await killed, [null, 'SIGKILL'])
  assert.ok((await readFile(record, 'utf8')).length > 0, 'killed owner must leave its lease record')

  const refused = await launch(cloneA, successor.port, children, leases)
  assert.equal(refused.blocked, 'NO_PORT')
  assert.deepEqual(await refused.exited, [0, null])
  assert.ok((await readFile(record, 'utf8')).length > 0, 'dead lease cannot be reused before cleanup')
  await recover(successor, lockDir)
  successor.settled = true

  const retry = await launch(cloneA, successor.port, children, leases)
  assert.equal(retry.port, successor.port)
  assert.equal(await identity(retry), retry.id)
  assert.equal(await identity(neighbor), neighbor.id)
  await closeOwner(retry)
  await closeOwner(neighbor)
})
