import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Backend } from '@dsh-agent-team/policy'
import { type NamespaceProvider, fixture } from './fixture.ts'

export async function verifyIdentity(backend: Backend, provider: NamespaceProvider = 'bwrap'): Promise<void> {
  const fx = await fixture(backend, provider)
  const marker = 'v040-replacement-marker'
  const plan = fx.plan('grep', ['-E', `managed-readable|${marker}`, fx.source], { read: [fx.data] })
  assert.equal(plan.mode, 'run')

  const exact = async (command: Readonly<{ bin: string; args: readonly string[] }>) => {
    const expectedBin = provider === 'unshare' ? '/usr/bin/unshare' : '/usr/bin/bwrap'
    assert.equal(command.bin, expectedBin)
    const args = [...command.args]
    const namespace = provider === 'unshare'
      ? ['--user', '--map-current-user', '--pid', '--net', '--fork', '--kill-child=KILL']
      : ['--unshare-user', '--unshare-pid', '--as-pid-1', '--die-with-parent', '--unshare-net']
    assert.deepEqual(args.slice(0, namespace.length), namespace)
    const child = spawn(command.bin, args, {
      cwd: '/', env: {}, shell: false, stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 8_000, killSignal: 'SIGKILL',
    })
    let stdout = '', stderr = ''
    child.stdout.on('data', data => { stdout += String(data) })
    child.stderr.on('data', data => { stderr += String(data) })
    const status = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => {
        if (signal) reject(new Error('supervisor stopped unexpectedly'))
        else resolve(code)
      })
    })
    return { status, stdout, stderr }
  }

  const positive = await exact(plan.command)
  assert.equal(positive.status, 0)
  assert.match(positive.stderr, /^READY$/m)
  assert.match(positive.stdout, /^managed-readable$/m)
  assert.equal(positive.stdout.includes(marker), false)

  // Keep the allowed root stable and replace only the working directory.
  const nested = join(fx.data, 'current')
  await mkdir(nested, { mode: 0o700 })
  const nestedPlan = fx.plan('grep', ['managed-readable', fx.source], { read: [fx.data], cwd: nested })
  assert.equal((await exact(nestedPlan.command)).status, 0)
  await rename(nested, join(fx.data, 'previous'))
  await mkdir(nested, { mode: 0o700 })
  assert.throws(() => nestedPlan.verify(), /changed target/)
  const replaced = await exact(nestedPlan.command)
  assert.match(replaced.stderr, /^EXIT 125$/m, 'replaced cwd must fail at startup')
  assert.doesNotMatch(replaced.stderr, /^READY$/m)
  assert.equal(replaced.stdout, '')

  const before = lstatSync(fx.data, { bigint: true })
  await rename(fx.data, join(fx.workspace, 'retired-data'))
  await mkdir(fx.data, { mode: 0o700 })
  await writeFile(fx.source, `${marker}\n`, { mode: 0o600 })
  const after = lstatSync(fx.data, { bigint: true })
  assert.equal(after.isDirectory(), true)
  assert.equal(after.isSymbolicLink(), false)
  assert.notEqual(after.ino, before.ino)
  assert.throws(() => plan.verify(), /changed target/)

  const stale = await exact(plan.command)
  assert.ok(stale.status !== null && stale.status !== 0, 'stale plan must exit nonzero')
  const seen = `${stale.stdout}${stale.stderr}`
  assert.equal(seen.includes(marker), false)
  assert.equal(seen.includes('managed-readable'), false)
  assert.equal(seen.includes('READY'), false)
  assert.match(stale.stderr, /^EXIT 125$/m)
}
