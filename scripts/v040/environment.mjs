import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { release } from 'node:os'
import { join } from 'node:path'
import { PINNED_HOSTS } from '../../tests/paths.mjs'
import { digest } from './scope.mjs'

function probe(binary, args) {
  const out = spawnSync(binary, args, {
    encoding: 'utf8', timeout: 10_000, env: { PATH: process.env.PATH, LC_ALL: 'C' },
  })
  return out.status === 0 ? out.stdout.trim() : undefined
}

export function checkEnvironment(target, facts) {
  assert(facts.linux, 'BLOCKED: needs Linux x64')
  if (target.host !== 'none') {
    assert(target.host === facts.host && facts.hostVerified, 'BLOCKED: required host ' + target.host)
  }
  if (target.backend !== 'none') {
    assert(facts.backends.includes(target.backend), 'BLOCKED: missing backend ' + target.backend)
  }
  for (const asset of target.assets) assert(facts.assets.includes(asset), 'BLOCKED: missing ' + asset)
}

export function environment(host = 'none') {
  const linux = process.platform === 'linux' && process.arch === 'x64'
  const libc = process.report.getReport().header.glibcVersionRuntime
  const bwrap = probe('bwrap', ['--version'])
  const isolated = bwrap && probe('bwrap', [
    '--unshare-pid', '--unshare-net', '--die-with-parent', '--ro-bind', '/', '/', '--', '/bin/true',
  ]) !== undefined
  const abi = linux ? Number(probe('python3', ['-I', '-c',
    'import ctypes; print(ctypes.CDLL(None).syscall(444, None, 0, 1))'])) : 0
  const backends = []
  if (isolated) backends.push('bwrap')
  if (abi > 0) backends.push('landlock')
  const assets = []
  let fingerprint
  if (host !== 'none') {
    assert(Object.hasOwn(PINNED_HOSTS, host), 'BLOCKED: unexpected host')
    const source = PINNED_HOSTS[host]
    if (existsSync(join(source.treeRel, 'apps/cli/lib/bin.js'))) assets.push('cli')
    const out = probe(process.execPath, ['scripts/provision-next-host.mjs', '--host', host, '--verify'])
    if (out?.includes('head=' + source.sha) && out.includes('NEXT-HOST-VERIFIED')) fingerprint = digest(out)
  }
  return {
    node: process.version, arch: process.arch, linux, kernel: release(), libc, host,
    abi: abi > 0 ? abi : null, bwrap: bwrap || null, backends, assets, hostVerified: Boolean(fingerprint), fingerprint,
  }
}
