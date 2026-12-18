import assert from 'node:assert/strict'
import { mkdir, readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { spawnSandbox, type Done } from '../../../packages/execution/src/process.ts'
import { fixture, type Fixture } from './fixture.ts'

type SandboxPlan = ReturnType<Fixture['plan']>

const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`

async function runBash(plan: SandboxPlan, script: string): Promise<Done> {
  const child = spawnSandbox(plan)
  try {
    await child.ready
    child.send(script)
    return await child.completed
  } finally { await child.stop().catch(() => undefined) }
}

export async function verifyWriteOnly(): Promise<void> {
  const fx = await fixture('landlock', 'bwrap')
  const hiddenRead = join(fx.data, 'hidden-read')
  const hiddenWrite = join(fx.out, 'hidden-write')
  await mkdir(hiddenRead)
  await mkdir(hiddenWrite)
  const exclusions = { cwd: fx.workspace, read: [fx.data], write: [fx.out] }
  assert.throws(() => fx.plan('bash', [], { ...exclusions, denyRead: [hiddenRead] }), /exclusion unsupported/)
  assert.throws(() => fx.plan('bash', [], { ...exclusions, denyWrite: [hiddenWrite] }), /exclusion unsupported/)

  const plan = fx.plan('bash', [], { cwd: fx.workspace, read: [], write: [fx.out] })
  const args = plan.command.args
  const safety = [
    '--unshare-user', '--unshare-pid', '--as-pid-1', '--die-with-parent', '--unshare-net',
    '--dev', '/dev', '--dir', fx.workspace,
  ]
  assert.equal(plan.command.bin, '/usr/bin/bwrap')
  assert.deepEqual(args.slice(0, safety.length), safety)
  const out = await realpath(fx.out)
  const binds = args.flatMap((option, index) =>
    option === '--bind' || option === '--ro-bind' ? [[option, args[index + 1], args[index + 2]]] : [],
  )
  assert.equal(binds.every(parts => parts[1] !== undefined && parts[2] !== undefined), true)
  assert.equal(args.includes('/'), false)
  assert.equal(args.includes('--tmpfs') || args.includes('--remount-ro'), false)
  assert.deepEqual(binds.filter(([option]) => option === '--bind'), [['--bind', out, fx.out]])

  const target = join(fx.out, 'write-only.txt')
  const marker = 'v040-write-only-marker'
  const script = [
    `if printf '%s\\n' '${marker}' > ${quote(target)}; then printf '%s\\n' 'v040-write=ok'; else printf '%s\\n' 'v040-write=fail'; fi`,
    `if IFS= read -r line < ${quote(target)}; then printf '%s%s=%s\\n' 'v040-' 'readback' "$line"; else printf '%s\\n' 'v040-readback=blocked'; fi`,
    `printf '%s\\n' 'v040-done'`,
    'exit 0',
  ].join('\n') + '\n'
  const result = await runBash(plan, script)
  assert.equal(result.kind, 'exit')
  assert.equal(result.code, 0)
  assert.equal(result.truncated, false)
  assert.match(result.output, /^v040-write=ok$/m)
  assert.match(result.output, /^v040-readback=blocked$/m)
  assert.match(result.output, /^v040-done$/m)
  assert.equal(result.output.includes(marker), false)
  assert.equal(await readFile(target, 'utf8'), `${marker}\n`)
}
