import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdir, readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { join } from 'node:path'
import { newHome } from '../support/home.mjs'
import { RC31_HOST } from '../../paths.mjs'

const files = ['scripts/v040/ports.mjs', 'tests/v040/infra/lease-peer.mjs', 'tests/v040/support/home.mjs', 'tests/paths.mjs']

async function independent(root, name) {
  const dir = join(root, name)
  execFileSync('git', ['clone', '--quiet', '--local', '--no-checkout', '--shared', '.', dir])
  for (const file of files) {
    await mkdir(join(dir, file, '..'), { recursive: true })
    await cp(file, join(dir, file))
  }
  return dir
}

async function start(t, dir, port = 0) {
  const id = randomUUID()
  const child = fork('tests/v040/infra/lease-peer.mjs', [id, String(port)], {
    cwd: dir, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], execArgv: [],
  })
  t.after(() => { if (child.connected) child.send('close') })
  let reason = ''
  child.stderr.on('data', part => { reason += part })
  const exit = once(child, 'exit')
  const message = await Promise.race([
    once(child, 'message').then(([value]) => value),
    exit.then(() => { throw Error('lease peer failed before report ' + reason) }),
  ])
  assert.equal(message.id, id)
  return { ...message, child, exit }
}

async function stop(owner) {
  const report = once(owner.child, 'message')
  owner.child.send('close')
  const [result] = await report
  assert.equal((await owner.exit)[0], 0)
  assert.equal(result.released, true)
  assert.equal(result.id, owner.id)
  assert.equal((JSON.parse(await readFile(join(owner.home, 'lease.json'), 'utf8'))).id, owner.id)
}

test('independent clones cannot share a fixed port or reuse another test home', { timeout: 20000 }, async t => {
  const [a, b] = await Promise.all(['a', 'b'].map(async name => independent(await newHome('port'), name)))
  const owner = await start(t, a)
  assert(RC31_HOST.portBands.some(([lo, hi]) => owner.port >= lo && owner.port <= hi))
  const conflict = await start(t, b, owner.port)
  assert.equal(conflict.blocked, true)
  assert.equal((await conflict.exit)[0], 0)
  const neighbor = await start(t, b)
  assert.notEqual(owner.port, neighbor.port)
  assert.notEqual(owner.home, neighbor.home)
  const get = async item => (await fetch('http://127.0.0.1:' + item.port)).text()
  assert.equal(await get(owner), owner.id)
  assert.equal(await get(neighbor), neighbor.id)
  await stop(owner)
  assert.equal(await get(neighbor), neighbor.id)
  const successor = await start(t, b, owner.port)
  assert.equal(await get(successor), successor.id)
  await stop(successor)
  await stop(neighbor)
})
