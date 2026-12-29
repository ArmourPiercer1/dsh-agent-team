import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, mkdir, open, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { PINNED_HOSTS } from '../../tests/paths.mjs'

async function leaseDirectory() {
  assert.equal(process.platform, 'linux', 'BLOCKED: Linux required for port leases')
  const net = await stat('/proc/self/ns/net', { bigint: true })
  const path = '/tmp/dsh-v040-ports-' + net.ino
  await mkdir(path, { recursive: true, mode: 0o700 })
  const info = await lstat(path)
  assert(info.isDirectory() && info.uid === process.getuid() && (info.mode & 0o077) === 0,
    'BLOCKED: cannot share a private system lease directory')
  return path
}

// flock locks the open file description inherited on fd 3. The parent holds it
// for the server lifetime. Never unlink a lock file, even after a normal exit.
async function acquire(directory, port, id) {
  const fd = await open(join(directory, String(port)),
    constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600)
  try {
    const info = await fd.stat()
    assert(info.isFile() && info.uid === process.getuid() && info.nlink === 1)
    const lock = spawnSync('flock', ['--nonblock', '--conflict-exit-code', '75', '3'],
      { stdio: ['ignore', 'ignore', 'pipe', fd.fd] })
    if (lock.status === 75) { await fd.close(); return }
    assert.equal(lock.status, 0, 'BLOCKED: kernel flock unavailable')
    // A dead holder leaves a nonempty record. Quarantine this port until an
    // independent cleanup can verify the associated process has really exited.
    if ((await fd.stat()).size) { await fd.close(); return }
    await fd.writeFile(JSON.stringify({ id, pid: process.pid, port }))
    await fd.sync()
    return fd
  } catch (error) {
    await fd.close()
    throw error
  }
}

async function release(fd) {
  try { await fd.truncate(0); await fd.sync() } finally { await fd.close() }
}

export async function serve({ id, host, fixed = 0 }, handle) {
  assert(Object.hasOwn(PINNED_HOSTS, host) && typeof id === 'string' && id)
  const directory = await leaseDirectory()
  for (const [first, last] of PINNED_HOSTS[host].portBands) {
    for (let port = first; port <= last; port++) {
      if (fixed && port !== fixed) continue
      const fd = await acquire(directory, port, id)
      if (!fd) continue
      const server = createServer(handle)
      try {
        await new Promise((resolve, reject) => {
          server.once('error', reject)
          server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve() })
        })
      } catch (error) {
        await release(fd)
        if (error.code === 'EADDRINUSE') continue
        throw error
      }
      let closing
      const stop = async () => {
        try {
          await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve())
            server.closeAllConnections()
          })
        } catch (error) { await fd.close(); throw error }
        await release(fd)
        return { id, port, released: true }
      }
      return { port, close: () => closing ??= stop() }
    }
  }
  throw Object.assign(Error('BLOCKED: no exclusive test port'), { code: 'NO_PORT' })
}
