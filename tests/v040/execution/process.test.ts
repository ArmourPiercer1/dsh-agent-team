/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"process","evidence":["test:pass"],"tests":[["v040-process-1","resident session start preserves one real PTY and replaces only with a newer generation","keep a resident shell and rotate state only after revision change"],["v040-process-2","process calls are isolated per call and reject invalid ids and unknown invocations","isolate separate subprocess capabilities and reject invalid invocation identities"],["v040-process-3","deadline timeout, cancellation, and close wait for confirmed shutdown of real children","verify timeout, abort and close finish only after child shutdown"],["v040-process-4","close during startup never reports an unverified stop as completed","distinguish a verified interruption from loss of launch acknowledgement; reject new work immediately"]]}]
*/
import { copyFile, constants } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compilePolicy,
  type Capability,
  type Context,
  type PathRule,
  type Rules,
  type Snapshot,
  type ToolKey,
  type ToolPolicy,
} from '@dsh-agent-team/policy'
import { fixture, runtime, type Fixture } from '../linux/fixture.ts'
import {
  openSession,
  type Receipt,
  type RunCall,
  type RuntimeConfig,
  type ServiceEntry,
  type Services,
  type Session,
} from '../../../packages/execution/src/session.ts'

const CALL_TTL_MS = 60_000
const SAFE_ENV: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' }
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}
const SENT: Receipt = { kind: 'sent', code: null, output: '', truncated: false }
const STOPPED: Receipt = { kind: 'stopped', code: null, output: '', truncated: false }
const INTERRUPTED: Receipt = { kind: 'stopped', code: 130, output: '', truncated: false }

type ToolName = 'bash' | 'grep' | 'sleep'
type Program = Readonly<{ program: string; loader: string; read: readonly string[] }>
type Programs = Readonly<Record<ToolName, Program>>
type BufferedOutput = Readonly<{
  append: (chunk: string) => void
  value: (name: string) => Promise<string>
  read: () => string
}>

function toolKey(name: ToolName): ToolKey {
  return { source: 'native', owner: 'fixture', name }
}

function contextFor(fx: Fixture, generation: number, revision: number, session = 'process-fixture'): Context {
  return {
    subject: { product: 'guard', host: 'v040-linux', session, generation },
    workspace: fx.workspace,
    revision,
  }
}

async function loadPrograms(fx: Fixture): Promise<Programs> {
  // Some distributions hardlink the coreutils applets. Keep the production
  // refusal and stage this executable under the test's own private root.
  const delayProgram = join(dirname(fx.workspace), 'sleep')
  await copyFile('/usr/bin/sleep', delayProgram, constants.COPYFILE_EXCL)
  const [grep, sleep] = await Promise.all([
    runtime('/usr/bin/grep', SAFE_ENV),
    runtime(delayProgram, SAFE_ENV),
  ])
  return {
    bash: { program: fx.bash.program, loader: fx.bash.loader, read: fx.bash.read },
    grep,
    sleep,
  }
}

function compileSnapshot(fx: Fixture, context: Context, programs: Programs): Snapshot {
  const read: PathRule = { allow: [fx.data], deny: [], default: 'deny' }
  const write: PathRule = { allow: [fx.out], deny: [], default: 'deny' }
  const capabilities: readonly Capability[] = [
    {
      key: toolKey('bash'),
      service: 'pty',
      executor: 'terminal',
      effects: ['read', 'write', 'execute'],
      runtime: { read: programs.bash.read, write: [] },
    },
    {
      key: toolKey('grep'),
      service: 'search',
      executor: 'process',
      effects: ['read', 'execute'],
      runtime: { read: programs.grep.read, write: [] },
    },
    {
      key: toolKey('sleep'),
      service: 'wait',
      executor: 'process',
      effects: ['read', 'execute'],
      runtime: { read: programs.sleep.read, write: [] },
    },
  ]
  const tools: readonly ToolPolicy[] = capabilities.map((capability): ToolPolicy => {
    const template: Rules = capability.executor === 'terminal'
      ? { read, write, execute: 'allow' }
      : { read, execute: 'allow' }
    return { key: capability.key, hard: [{ source: 'deployment', rules: CEILINGS }], template }
  })
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities, tools })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}

function runtimeConfig(fx: Fixture, program: Program, output: (chunk: string) => void): RuntimeConfig {
  return {
    namespaceProvider: fx.namespaceProvider,
    helper: fx.helper,
    helperSha256: fx.helperSha256,
    program: program.program,
    cwd: fx.workspace,
    executables: [program.program, program.loader],
    protectedRoots: [fx.protectedRoot],
    maxOutputBytes: 1_048_576,
    output,
  }
}

function servicesFor(
  fx: Fixture,
  programs: Programs,
  output: (chunk: string) => void,
  resident: boolean,
): Services {
  const entries: readonly ServiceEntry[] = [
    { key: toolKey('bash'), resident, runtime: runtimeConfig(fx, programs.bash, output) },
    { key: toolKey('grep'), runtime: runtimeConfig(fx, programs.grep, output) },
    { key: toolKey('sleep'), runtime: runtimeConfig(fx, programs.sleep, output) },
  ]
  return { entries }
}

function sendCall(context: Context, callId: string, data: string): RunCall {
  return {
    context,
    key: toolKey('bash'),
    service: 'pty',
    callId,
    deadline: Date.now() + CALL_TTL_MS,
    kind: 'send',
    data,
  }
}

function processCall(
  context: Context,
  name: 'grep' | 'sleep',
  callId: string,
  args: readonly string[],
  options: Readonly<{ deadline?: number; signal?: AbortSignal }> = {},
): RunCall {
  const base = {
    context,
    key: toolKey(name),
    service: name === 'grep' ? 'search' : 'wait',
    callId,
    deadline: options.deadline ?? Date.now() + CALL_TTL_MS,
    kind: 'process' as const,
    args,
  }
  const signal = options.signal
  return signal === undefined ? base : { ...base, signal }
}

function outputBuffer(): BufferedOutput {
  let text = ''
  async function value(name: string): Promise<string> {
    const pattern = new RegExp(`(?:^|[\\r\\n])${name}=([^\\r\\n]+)\\r?\\n`)
    const limit = Date.now() + 10_000
    for (;;) {
      const match = pattern.exec(text)
      if (match !== null && match[1] !== undefined) return match[1]
      if (Date.now() > limit) throw new Error(`timed out waiting for ${name}`)
      await new Promise<void>(resolve => { setTimeout(() => resolve(), 20) })
    }
  }
  return {
    append(chunk: string): void { text += chunk },
    value,
    read: (): string => text,
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise<void>(resolve => { setTimeout(() => resolve(), milliseconds) })
}

async function expectRejected(operation: () => unknown): Promise<void> {
  await assert.rejects(async () => operation())
}

test('resident session start preserves one real PTY and replaces only with a newer generation', async () => {
  const fx = await fixture('landlock')
  const programs = await loadPrograms(fx)
  const firstContext = contextFor(fx, 1, 1)
  const firstOutput = outputBuffer()
  const firstSnapshot = compileSnapshot(fx, firstContext, programs)
  const firstServices = servicesFor(fx, programs, firstOutput.append, true)
  const firstSession = openSession(firstContext, firstSnapshot, firstServices)
  let replacement: Session | undefined
  try {
    await firstSession.start()

    assert.deepEqual(
      await firstSession.run(sendCall(firstContext, 'start-pid', "printf 'start-pid=%s\\n' \"$$\"\n")),
      SENT,
    )
    const initialPid = await firstOutput.value('start-pid')

    await firstSession.run(sendCall(
      firstContext,
      'keep-state',
      "kept='same-shell'\nprintf 'kept=%s\\n' \"$kept\"\n",
    ))
    assert.equal(await firstOutput.value('kept'), 'same-shell')

    await firstSession.run(sendCall(firstContext, 'same-pid', "printf 'same-pid=%s\\n' \"$$\"\n"))
    assert.equal(await firstOutput.value('same-pid'), initialPid)

    await expectRejected(() => firstSession.replace(firstContext, firstSnapshot, firstServices))
    const foreignContext = contextFor(fx, 2, 2, 'foreign-session')
    const foreignSnapshot = compileSnapshot(fx, foreignContext, programs)
    await expectRejected(() => firstSession.replace(foreignContext, foreignSnapshot, firstServices))

    await firstSession.run(sendCall(firstContext, 'still-open', "printf 'still-open=yes\\n'\n"))
    assert.equal(await firstOutput.value('still-open'), 'yes')

    const nextContext = contextFor(fx, 2, 2)
    const nextOutput = outputBuffer()
    const nextSnapshot = compileSnapshot(fx, nextContext, programs)
    const nextServices = servicesFor(fx, programs, nextOutput.append, true)
    const replaced = await firstSession.replace(nextContext, nextSnapshot, nextServices)
    replacement = replaced

    await expectRejected(() => firstSession.run(
      sendCall(firstContext, 'old-fenced', "printf 'old-fenced=no\\n'\n"),
    ))
    assert.deepEqual(
      await replaced.run(sendCall(nextContext, 'fresh-state', "printf 'fresh-state=%s\\n' \"${kept-unset}\"\n")),
      SENT,
    )
    // PID values repeat across private namespaces. Shell state must not.
    assert.equal(await nextOutput.value('fresh-state'), 'unset')
    assert.equal(firstOutput.read().includes('fresh-state='), false)

    const closing = replaced.close()
    const fenced = replaced.run(sendCall(nextContext, 'after-close', "printf 'after-close=no\\n'\n"))
    await expectRejected(() => fenced)
    assert.equal(await closing, 'stopped')
    assert.equal(nextOutput.read().includes('after-close='), false)
  } finally {
    if (replacement !== undefined) await replacement.close().catch(() => undefined)
    await firstSession.close().catch(() => undefined)
  }
})

test('process calls are isolated per call and reject invalid ids and unknown invocations', async () => {
  const fx = await fixture('landlock')
  const programs = await loadPrograms(fx)
  const context = contextFor(fx, 1, 1, 'process-calls')
  const output = outputBuffer()
  const snapshot = compileSnapshot(fx, context, programs)
  const session = openSession(context, snapshot, servicesFor(fx, programs, output.append, false))
  try {
    await session.start()

    const first = await session.run(processCall(context, 'grep', 'grep-first', ['managed-readable', fx.source]))
    assert.equal(first.kind, 'exit')
    assert.equal(first.code, 0)
    assert.equal(first.truncated, false)
    assert.match(first.output, /^managed-readable$/m)

    const second = await session.run(processCall(context, 'grep', 'grep-second', ['absent-marker', fx.source]))
    assert.deepEqual(second, { kind: 'exit', code: 1, output: '', truncated: false })

    await expectRejected(() => session.run(
      processCall(context, 'grep', '', ['managed-readable', fx.source]),
    ))
    await expectRejected(() => session.run(
      processCall(context, 'grep', 'grep-first', ['managed-readable', fx.source]),
    ))
    await expectRejected(() => session.run(
      processCall(context, 'grep', 'expired', ['managed-readable', fx.source], { deadline: 0 }),
    ))

    await expectRejected(() => session.run({
      context,
      key: toolKey('grep'),
      service: 'pty',
      callId: 'unknown-service',
      deadline: Date.now() + CALL_TTL_MS,
      kind: 'process',
      args: ['managed-readable', fx.source],
    }))
    await expectRejected(() => session.run({
      context,
      key: toolKey('grep'),
      service: 'search',
      callId: 'send-to-process-tool',
      deadline: Date.now() + CALL_TTL_MS,
      kind: 'send',
      data: 'managed-readable\n',
    }))
    await expectRejected(() => session.run({
      context,
      key: toolKey('bash'),
      service: 'pty',
      callId: 'temporary-without-bridge',
      deadline: Date.now() + CALL_TTL_MS,
      kind: 'temporary',
      data: 'exit 0\n',
    }))
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('deadline timeout, cancellation, and close wait for confirmed shutdown of real children', async () => {
  const fx = await fixture('landlock')
  const programs = await loadPrograms(fx)
  const context = contextFor(fx, 1, 1, 'children')
  const output = outputBuffer()
  const snapshot = compileSnapshot(fx, context, programs)
  const session = openSession(context, snapshot, servicesFor(fx, programs, output.append, false))
  try {
    await session.start()

    const preAborted = await session.run(
      processCall(context, 'sleep', 'pre-aborted', ['30'], { signal: AbortSignal.abort() }),
    )
    assert.deepEqual(preAborted, STOPPED)

    const controller = new AbortController()
    const cancellation = session.run(
      processCall(context, 'sleep', 'cancel-child', ['30'], { signal: controller.signal }),
    )
    const startedAt = Date.now()
    const timeout = session.run(
      processCall(context, 'sleep', 'timeout-child', ['30'], { deadline: startedAt + 810 }),
    )

    const timedOut = await timeout
    controller.abort()
    assert.deepEqual(timedOut, INTERRUPTED)
    assert.ok(Date.now() - startedAt >= 810, 'deadline must not fire early')

    const closing = session.close()
    const [cancelled, closed] = await Promise.all([cancellation, closing])
    assert.deepEqual(cancelled, INTERRUPTED)
    assert.equal(closed, 'stopped')
    await expectRejected(() => session.run(
      processCall(context, 'sleep', 'after-close', ['30']),
    ))
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('close during startup never reports an unverified stop as completed', { timeout: 20_000 }, async () => {
  const fx = await fixture('landlock')
  const programs = await loadPrograms(fx)
  const context = contextFor(fx, 1, 1, 'startup-close')
  const session = openSession(context, compileSnapshot(fx, context, programs),
    servicesFor(fx, programs, outputBuffer().append, false))
  try {
    await session.start()
    const job = session.run(processCall(context, 'sleep', 'race', ['30']))
    const closing = session.close()
    await assert.rejects(session.run(processCall(context, 'sleep', 'late', ['1'])), /session closed/)
    const [result, status] = await Promise.all([job, closing])
    if (result.kind === 'unknown') {
      assert.equal(status, 'unknown')
      assert.ok(result.code === null || result.code === 125)
    } else {
      assert.deepEqual(result, INTERRUPTED)
      assert.equal(status, 'stopped')
    }
  } finally {
    await session.close()
  }
})
