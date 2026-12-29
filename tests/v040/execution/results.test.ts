/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"results","evidence":["test:pass"],"tests":[
["v040-output-exit","approved output clipping preserves character boundaries and the real exit code","Retain the complete UTF-8 prefix, drain the rest and distinguish a natural exit even for status 130"],
["v040-output-cancel","a clipped temporary command can still be cancelled","Confirm the command ran past the byte limit, cancel its blocked shell and verify confirmed termination without completing the command"],
["v040-output-deadline","the deadline still stops a clipped temporary command","Wait for the shell to pass the retained output limit, check the deadline and the verified stopped receipt"]
]}]
*/
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, access } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compilePolicy, type Context, type ToolKey } from '@dsh-agent-team/policy'
import { fixture } from '../linux/fixture.ts'
import { openSession } from '../../../packages/execution/src/session.ts'

const key: ToolKey = { source: 'native', owner: 'fixture', name: 'bash' }

async function launch() {
  const fx = await fixture('landlock')
  const teamRoot = join(fx.workspace, 'team'),
    extra = join(fx.out, 'extra')
  await mkdir(teamRoot, { mode: 0o700 })
  await mkdir(extra, { mode: 0o700 })
  const context: Context = {
    subject: {
      product: 'team',
      host: 'v040-linux',
      session: 'output',
      generation: 1,
      teamRoot,
      role: 'member',
      member: 'worker',
    },
    workspace: fx.workspace,
    revision: 1,
  }
  const compiled = compilePolicy({
    context,
    backend: 'landlock',
    capabilities: [
      {
        key,
        service: 'pty',
        executor: 'terminal',
        effects: ['read', 'write', 'execute'],
        runtime: { read: fx.bash.read, write: [] },
      },
    ],
    tools: [
      {
        key,
        hard: [
          {
            source: 'deployment',
            rules: {
              read: { allow: ['.'], deny: [], default: 'deny' },
              write: { allow: ['.'], deny: [], default: 'deny' },
              execute: 'allow',
              web: 'deny',
            },
          },
        ],
        template: {
          read: { allow: [fx.data], deny: [], default: 'deny' },
          write: { allow: [], ask: [extra], deny: [], default: 'deny' },
          execute: 'allow',
        },
      },
    ],
  })
  if (!compiled.ok) throw new Error(compiled.reason)
  let consumed = 0
  const session = openSession(context, compiled.value, {
    entries: [
      {
        key,
        runtime: {
          namespaceProvider: fx.namespaceProvider,
          helper: fx.helper,
          helperSha256: fx.helperSha256,
          program: fx.bash.program,
          cwd: fx.workspace,
          executables: [fx.bash.program, fx.bash.loader],
          protectedRoots: [fx.protectedRoot],
          maxOutputBytes: 4,
        },
      },
    ],
    temporary: { prepare: () => ({ grant: { read: [], write: [extra] }, consume: () => ++consumed === 1 }) },
  })
  await session.start()
  return {
    extra,
    src: fx.data,
    run(data: string, deadline: number, signal: AbortSignal) {
      return session.run({
        key,
        kind: 'temporary',
        context,
        callId: 'one',
        service: 'pty',
        data,
        deadline,
        signal,
      })
    },
    async close() {
      assert.equal(await session.close(), 'stopped')
      assert.equal(consumed, 1)
    },
  }
}

// Four bytes cut the second UTF-8 character. Force multiple pipe reads.
const dump = "printf '界限'; printf '%262144s' x"
test('approved output clipping preserves character boundaries and the real exit code', async () => {
  const task = await launch()
  try {
    const receipt = await task.run(dump + '; exit 130', Date.now() + 15_000, new AbortController().signal)
    assert.deepEqual(receipt, { kind: 'exit', code: 130, output: '界', truncated: true })
  } finally {
    await task.close()
  }
})

async function blocked(stop: 'cancel' | 'deadline') {
  const task = await launch()
  const controller = new AbortController()
  try {
    execFileSync('mkfifo', [join(task.src, 'hold')])
    const start = Date.now(),
      deadline = start + (stop === 'cancel' ? 20_000 : 3000)
    const result = task.run(
      dump + '; printf ready > out/extra/marker; read -r line < src/hold; printf late > out/extra/after',
      deadline,
      controller.signal,
    )
    const marker = join(task.extra, 'marker')
    while ((await readFile(marker, 'utf8').catch(() => '')) !== 'ready') {
      assert.ok(Date.now() < Math.min(start + 8000, deadline), 'shell did not pass the output limit')
      await delay(10)
    }
    if (stop === 'cancel') controller.abort()
    assert.deepEqual(await result, { kind: 'stopped', code: 130, output: '界', truncated: true })
    if (stop === 'deadline') assert.ok(Date.now() >= deadline - 5, 'stopped before deadline')
    else assert.ok(Date.now() < deadline, 'cancel waited for deadline')
    await assert.rejects(access(join(task.extra, 'after')), { code: 'ENOENT' })
  } finally {
    await task.close()
  }
}
test('a clipped temporary command can still be cancelled', () => blocked('cancel'))
test('the deadline still stops a clipped temporary command', () => blocked('deadline'))
