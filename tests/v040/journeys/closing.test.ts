/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"closing","evidence":["test:pass"],"tests":[["v040-closing","Closing a team session rejects new writes, starts and sends while retiring a live process","A real FIFO holds a child while close starts. No write, terminal, command or temporary authorization is admitted. Existing work stops."]]}]
*/
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants } from 'node:fs'
import { access, copyFile, mkdir, open, readFile, rm } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import {
  compilePolicy,
  type Capability,
  type Context,
  type Rules,
  type Snapshot,
  type ToolKey,
  type ToolPolicy,
} from '@dsh-agent-team/policy'
import {
  openSession,
  type RunCall,
  type RuntimeConfig,
  type Session,
  type TemporaryBridge,
} from '../../../packages/execution/src/session.ts'
import { fixture, runtime, type Fixture } from '../linux/fixture.ts'
import { requireHome } from '../support/home.mjs'
const SAFE_ENV: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' }
const TTL = 60_000
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}
const FILE_KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'write' }
const BASH_KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'bash' }
const WAIT_KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'wait' }
type Program = Pick<Fixture['bash'], 'program' | 'loader' | 'read'>
function compile(fx: Fixture, context: Context, cat: Program): Snapshot {
  const read = { allow: [fx.data], deny: [], default: 'deny' as const }
  const write = { allow: [fx.out], deny: [], default: 'deny' as const }
  const runtime = { read: fx.bash.read, write: [] }
  const capabilities: readonly Capability[] = [
    { key: FILE_KEY, service: 'files', executor: 'fs', effects: ['read', 'write'] },
    { key: BASH_KEY, service: 'pty', executor: 'terminal', effects: ['read', 'write', 'execute'], runtime },
    {
      key: WAIT_KEY,
      service: 'wait',
      executor: 'process',
      effects: ['read', 'execute'],
      runtime: { read: cat.read, write: [] },
    },
  ]
  const tools: readonly ToolPolicy[] = [
    { key: FILE_KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: { read, write } },
    {
      key: BASH_KEY,
      hard: [{ source: 'deployment', rules: CEILINGS }],
      template: { read, write, execute: 'allow' },
    },
    {
      key: WAIT_KEY,
      hard: [{ source: 'deployment', rules: CEILINGS }],
      template: { read, execute: 'allow' },
    },
  ]
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities, tools })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}
function runtimeConfig(fx: Fixture, program: Program): RuntimeConfig {
  return {
    namespaceProvider: fx.namespaceProvider,
    helper: fx.helper,
    helperSha256: fx.helperSha256,
    program: program.program,
    cwd: fx.workspace,
    executables: [program.program, program.loader],
    protectedRoots: [fx.protectedRoot],
    maxOutputBytes: 1_048_576,
  }
}
const sendCall = (context: Context, callId: string, data: string): RunCall => ({
  context,
  key: BASH_KEY,
  service: 'pty',
  callId,
  deadline: Date.now() + TTL,
  kind: 'send',
  data,
})
const waitCall = (context: Context, callId: string, file: string): RunCall => ({
  context,
  key: WAIT_KEY,
  service: 'wait',
  callId,
  deadline: Date.now() + TTL,
  kind: 'process',
  args: [file],
})
const temporaryCall = (context: Context, callId: string, data: string): RunCall => ({
  context,
  key: BASH_KEY,
  service: 'pty',
  callId,
  deadline: Date.now() + TTL,
  kind: 'temporary',
  data,
})
test(
  'Closing a team session rejects new writes, starts and sends while retiring a live process',
  { timeout: 20_000 },
  async t => {
    const fx = await fixture('landlock')
    let writer: Awaited<ReturnType<typeof open>> | undefined
    let session: Session | undefined
    t.after(async () => {
      try {
        await Promise.all([writer?.close(), session?.close()])
      } finally {
        await rm(await requireHome(dirname(fx.workspace)), { recursive: true, force: true })
      }
    })
    const channel = join(fx.data, 'ready.fifo')
    execFileSync('/usr/bin/mkfifo', ['--', channel])
    const binary = join(dirname(fx.workspace), 'cat')
    await copyFile('/usr/bin/cat', binary, constants.COPYFILE_EXCL)
    const cat = await runtime(binary, SAFE_ENV)
    const context: Context = {
      subject: {
        product: 'team',
        host: 'rc31',
        session: 'closing-exec',
        generation: 1,
        teamRoot: join(fx.workspace, 'team'),
        role: 'member',
        member: 'worker',
      },
      workspace: fx.workspace,
      revision: 1,
    }
    await mkdir(join(fx.workspace, 'team'), { mode: 0o700 })
    let prepares = 0
    let consumes = 0
    const temporary: TemporaryBridge = {
      prepare() {
        prepares += 1
        return {
          grant: { read: [], write: [fx.out] },
          consume() {
            consumes += 1
            return true
          },
        }
      },
    }
    const s = openSession(context, compile(fx, context, cat), {
      entries: [
        { key: BASH_KEY, resident: true, runtime: runtimeConfig(fx, fx.bash) },
        { key: WAIT_KEY, runtime: runtimeConfig(fx, cat) },
      ],
      temporary,
    })
    session = s
    await s.start()
    const existing = join(fx.out, 'existing.txt')
    assert.deepEqual(
      s.publish({
        context,
        key: FILE_KEY,
        service: 'files',
        callId: 'seed',
        target: existing,
        deadline: Date.now() + TTL,
        content: 'before\n',
        mode: 'create',
      }),
      { ok: true, value: '' },
    )
    const held = s.run(waitCall(context, 'held-process', channel))
    // A non-blocking writer can only connect once the actual child has opened
    // its FIFO. Keep the writer open without sending data until teardown.
    const deadline = performance.now() + 5_000
    while (writer === undefined) {
      try {
        writer = await open(channel, constants.O_WRONLY | constants.O_NONBLOCK)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENXIO' || performance.now() > deadline) throw error
        await setImmediate()
      }
    }
    const closing = s.close()
    assert.deepEqual(
      s.publish({
        context,
        key: FILE_KEY,
        service: 'files',
        callId: 'overwrite',
        target: existing,
        deadline: Date.now() + TTL,
        content: 'changed\n',
        mode: 'overwrite',
      }),
      { ok: false, reason: 'session closed' },
    )
    const created = join(fx.out, 'after-close.txt')
    assert.deepEqual(
      s.publish({
        context,
        key: FILE_KEY,
        service: 'files',
        callId: 'create',
        target: created,
        deadline: Date.now() + TTL,
        content: 'late\n',
        mode: 'create',
      }),
      { ok: false, reason: 'session closed' },
    )
    const command = s.run(waitCall(context, 'late-command', channel))
    const terminal = s.run(sendCall(context, 'late-terminal', "printf 'late\\n' > out/late-terminal.txt\n"))
    const task = s.run(temporaryCall(context, 'late-temporary', "printf 'late\\n' > out/late-temporary.txt"))
    await Promise.all([command, terminal, task].map(result => assert.rejects(result, /session closed/)))
    assert.deepEqual([prepares, consumes], [0, 0])
    assert.equal(await closing, 'stopped')
    assert.equal(await readFile(existing, 'utf8'), 'before\n')
    for (const path of [created, join(fx.out, 'late-terminal.txt'), join(fx.out, 'late-temporary.txt')])
      await assert.rejects(access(path), { code: 'ENOENT' })
    assert.deepEqual(await held, { kind: 'stopped', code: 130, output: '', truncated: false })
  },
)
