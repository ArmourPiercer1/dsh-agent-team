import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { basename, dirname } from 'node:path'
import { homeDir, homeRoot, PINNED_HOSTS } from '../../paths.mjs'

// A plausible directory name is not proof that this process owns the fixture.
const issued = new Map()
const repository = fileURLToPath(new URL('../../../', import.meta.url))

async function checkedRoot() {
  const root = homeRoot(repository)
  assert.equal(process.cwd(), await realpath(repository), 'run from the test repository root')
  assert.equal(await realpath(dirname(root)), dirname(root), 'test directory must not redirect')
  await mkdir(root, { recursive: true, mode: 0o700 })
  assert.equal(await realpath(root), root, 'test home root must not redirect')
  return root
}

export async function requireHome(home, host = 'rc31') {
  assert(Object.hasOwn(PINNED_HOSTS, host), 'unknown test host')
  assert(home && dirname(home) === await checkedRoot(), 'expected direct child of tests/homes')
  const suffix = PINNED_HOSTS[host].homeSuffix
  assert(basename(home).endsWith(suffix))
  assert(/^\.dsh-test-v040-[a-z0-9-]+-[a-f0-9]{32}$/.test(basename(home).slice(0, -suffix.length)))
  const dir = await lstat(home)
  const stamp = issued.get(home)
  assert(stamp && stamp.ino === dir.ino && stamp.dev === dir.dev, 'unissued or replaced home')
  assert(dir.isDirectory() && await realpath(home) === home)
  assert(dir.uid === process.getuid() && (dir.mode & 0o077) === 0, 'expected a private test directory')
  return home
}

export async function newHome(purpose, host = 'rc31') {
  assert(/^[a-z][a-z0-9-]{0,39}$/.test(purpose), 'bad test purpose')
  assert(Object.hasOwn(PINNED_HOSTS, host), 'unknown host')
  await checkedRoot()
  const name = '.dsh-test-v040-' + purpose + '-' + randomUUID().replaceAll('-', '') + PINNED_HOSTS[host].homeSuffix
  const home = homeDir(repository, name)
  await mkdir(home, { mode: 0o700 })
  issued.set(home, await lstat(home))
  return requireHome(home, host)
}
