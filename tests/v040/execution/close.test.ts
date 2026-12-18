/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"close","evidence":["test:pass"],"tests":[["v040-close-1","closing from final terminal output stops only that session and preserves same-name peer calls","close one resident session from its final output callback and verify active process shutdown plus an independent same-name session using identical call ids"],["v040-close-2","temporary expiry inside prepare and consume cannot launch and leaves a same-name peer session usable","expire during prepare or irreversible consume and verify cancellation, unknown result, no launch, and peer session independence"]]}]
*/
import { execFileSync } from 'node:child_process'
import { setImmediate } from 'node:timers/promises'
import { access, constants, copyFile, mkdir, open, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compilePolicy, type Capability, type Context, type PathRule, type Rules, type Snapshot, type ToolKey, type ToolPolicy } from '@dsh-agent-team/policy'
import { fixture, runtime, type Fixture } from '../linux/fixture.ts'
import { openSession, type Receipt, type RunCall, type RuntimeConfig, type Services, type Session, type TemporaryBridge } from '../../../packages/execution/src/session.ts'

type Approval = Readonly<{ data: string; grant: readonly string[] }>
type Hooks = Readonly<{ prepare?: (callId: string, deadline: number) => void; consume?: (callId: string, deadline: number) => void }>

const TTL = 60_000
const KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'bash' }
const WAIT_KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'wait' }
const SENT: Receipt = { kind: 'sent', code: null, output: '', truncated: false }
const STOPPED: Receipt = { kind: 'stopped', code: null, output: '', truncated: false }
const UNKNOWN: Receipt = { kind: 'unknown', code: null, output: '', truncated: false }
const EXIT_OK: Receipt = { kind: 'exit', code: 0, output: '', truncated: false }
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}

function contextFor(fx: Fixture, session: string, team = false): Context {
  if (team) return { subject: { product: 'team', host: 'v040-linux', session, generation: 1, teamRoot: join(fx.workspace, 'team'), role: 'member', member: 'worker' }, workspace: fx.workspace, revision: 1 }
  return { subject: { product: 'guard', host: 'v040-linux', session, generation: 1 }, workspace: fx.workspace, revision: 1 }
}

type Program = Pick<Fixture['bash'], 'program' | 'loader' | 'read'>

function compile(fx: Fixture, context: Context, temporary = false, wait: Program = fx.bash): Snapshot {
  const read: PathRule = { allow: [fx.data], deny: [], default: 'deny' }
  const write: PathRule = temporary
    ? { allow: [join(fx.out, 'allowed')], ask: [join(fx.out, 'extra')], deny: [join(fx.out, 'blocked')], default: 'deny' }
    : { allow: [fx.out], deny: [], default: 'deny' }
  const runtime = { read: fx.bash.read, write: [] }
  const capabilities: readonly Capability[] = [
    { key: KEY, service: 'pty', executor: 'terminal', effects: ['read', 'write', 'execute'], runtime },
    { key: WAIT_KEY, service: 'wait', executor: 'process', effects: ['read', 'execute'], runtime: { read: wait.read, write: [] } },
  ]
  const tools: readonly ToolPolicy[] = [
    { key: KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: { read, write, execute: 'allow' } },
    { key: WAIT_KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: { read, execute: 'allow' } },
  ]
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities, tools })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}

function runtimeConfig(fx: Fixture, output: (chunk: string) => void): RuntimeConfig {
  return { namespaceProvider: fx.namespaceProvider, helper: fx.helper, helperSha256: fx.helperSha256,
    program: fx.bash.program, cwd: fx.workspace, executables: [fx.bash.program, fx.bash.loader],
    protectedRoots: [fx.protectedRoot], maxOutputBytes: 1_048_576, output }
}

function services(fx: Fixture, wait: Program, output: (chunk: string) => void): Services {
  return { entries: [
    { key: KEY, resident: true, runtime: runtimeConfig(fx, output) },
    { key: WAIT_KEY, runtime: { ...runtimeConfig(fx, () => undefined), program: wait.program, executables: [wait.program, wait.loader] } },
  ] }
}

function sendCall(context: Context, callId: string, data: string): RunCall {
  return { context, key: KEY, service: 'pty', callId, deadline: Date.now() + TTL, kind: 'send', data }
}

function waitCall(context: Context, callId: string, file: string): RunCall {
  return { context, key: WAIT_KEY, service: 'wait', callId, deadline: Date.now() + TTL, kind: 'process', args: [file] }
}

function temporaryCall(context: Context, callId: string, data: string, deadline = Date.now() + TTL): RunCall {
  return { context, key: KEY, service: 'pty', callId, deadline, kind: 'temporary', data }
}

function temporaryBridge(context: Context, approvals: ReadonlyMap<string, Approval>, hooks: Hooks = {}) {
  const counts = { prepares: 0, consumes: 0, cancels: 0 }
  const service: TemporaryBridge = {
    prepare(request) {
      counts.prepares += 1
      const approval = approvals.get(request.callId)
      if (approval === undefined || approval.data !== request.data || request.service !== 'pty' ||
        request.key.source !== KEY.source || request.key.owner !== KEY.owner || request.key.name !== KEY.name ||
        request.context.workspace !== context.workspace || request.context.revision !== context.revision ||
        request.context.subject.session !== context.subject.session) return undefined
      hooks.prepare?.(request.callId, request.deadline)
      const prepared = {
        grant: { read: [] as readonly string[], write: approval.grant },
        consume: (): boolean => { counts.consumes += 1; hooks.consume?.(request.callId, request.deadline); return true },
        cancel: (): void => { counts.cancels += 1 },
      }
      return prepared
    },
  }
  return { service, counts }
}

test('closing from final terminal output stops only that session and preserves same-name peer calls', { timeout: 20_000 }, async () => {
  const fx = await fixture('landlock')
  const channel = join(fx.data, 'ready.fifo')
  const empty = join(fx.data, 'empty')
  await writeFile(empty, '', { flag: 'wx' })
  execFileSync('/usr/bin/mkfifo', ['--', channel])
  const binary = join(dirname(fx.workspace), 'cat')
  await copyFile('/usr/bin/cat', binary, constants.COPYFILE_EXCL)
  const wait = await runtime(binary, { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' })
  const aContext = contextFor(fx, 'close-a')
  const bContext = contextFor(fx, 'close-b')
  let closing: Promise<'stopped' | 'unknown'> | undefined
  let seen = ''
  let lateOutput = 0
  let markClosed: () => void = () => undefined
  const closeRequested = new Promise<void>(done => { markClosed = () => { done() } })
  let a: Session | undefined
  const outputA = (chunk: string): void => {
    if (closing !== undefined) { lateOutput += chunk.length; return }
    seen += chunk
    if (!seen.includes('FINAL') || a === undefined) return
    closing = a.close()
    markClosed()
  }
  a = openSession(aContext, compile(fx, aContext, false, wait), services(fx, wait, outputA))
  let bOutput = ''
  let markPeer: () => void = () => undefined
  const peerOutput = new Promise<void>(done => { markPeer = () => { done() } })
  const outputB = (chunk: string): void => {
    bOutput += chunk
    if (bOutput.includes('peer=ok')) markPeer()
  }
  const b = openSession(bContext, compile(fx, bContext, false, wait), services(fx, wait, outputB))
  let writer: Awaited<ReturnType<typeof open>> | undefined
  try {
    await a.start()
    await b.start()
    const active = a.run(waitCall(aContext, 'same-process', channel))
    // A nonblocking writer opens only once the sandboxed process is reading.
    // Hold the writer open so the reader cannot complete before shutdown.
    const deadline = performance.now() + 5000
    while (!writer) {
      try {
        writer = await open(channel, constants.O_WRONLY | constants.O_NONBLOCK)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENXIO' || performance.now() > deadline) throw error
        await setImmediate()
      }
    }
    const sent = await a.run(sendCall(aContext, 'same-terminal', "printf 'FIN%s\\n' AL; i=0; while [ $i -lt 400 ]; do printf 'late\\n'; i=$((i+1)); done\n"))
    assert.deepEqual(sent, SENT)
    await closeRequested
    assert.ok(closing !== undefined)
    assert.equal(await closing, 'stopped')
    assert.deepEqual(await active, { kind: 'stopped', code: 130, output: '', truncated: false })
    assert.equal(lateOutput, 0)
    await assert.rejects(a.run(waitCall(aContext, 'after-close', empty)))
    assert.deepEqual(await b.run(waitCall(bContext, 'same-process', empty)), EXIT_OK)
    assert.deepEqual(await b.run(sendCall(bContext, 'same-terminal', "printf 'peer=%s\\n' ok\n")), SENT)
    await peerOutput
    assert.match(bOutput, /peer=ok/)
  } finally {
    await writer?.close()
    await b.close().catch(() => undefined)
    await a.close().catch(() => undefined)
  }
})

test('temporary expiry inside prepare and consume cannot launch and leaves a same-name peer session usable', { timeout: 20_000 }, async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const expire = (deadline: number) => t.mock.timers.setTime(deadline)
  const fx = await fixture('landlock')
  await Promise.all([join(fx.workspace, 'team'), join(fx.out, 'allowed'), join(fx.out, 'extra'), join(fx.out, 'blocked')].map(path => mkdir(path, { mode: 0o700 })))
  const aContext = contextFor(fx, 'temp-a', true)
  const bContext = contextFor(fx, 'temp-b', true)
  const script = "printf 'applied\\n' > out/extra/result.txt"
  const approvals = new Map<string, Approval>([
    ['prepare-expiry', { data: script, grant: [join(fx.out, 'extra')] }],
    ['consume-expiry', { data: script, grant: [join(fx.out, 'extra')] }],
  ])
  const hooks: Hooks = {
    prepare: (callId, deadline) => { if (callId === 'prepare-expiry') expire(deadline) },
    consume: (callId, deadline) => { if (callId === 'consume-expiry') expire(deadline) },
  }
  const aBridge = temporaryBridge(aContext, approvals, hooks)
  const bBridge = temporaryBridge(bContext, approvals)
  const a = openSession(aContext, compile(fx, aContext, true), { entries: [{ key: KEY, runtime: runtimeConfig(fx, () => undefined) }], temporary: aBridge.service })
  const b = openSession(bContext, compile(fx, bContext, true), { entries: [{ key: KEY, runtime: runtimeConfig(fx, () => undefined) }], temporary: bBridge.service })
  const result = join(fx.out, 'extra', 'result.txt')
  try {
    await a.start()
    await b.start()
    assert.deepEqual(await a.run(temporaryCall(aContext, 'prepare-expiry', script, Date.now() + 250)), STOPPED)
    assert.deepEqual(aBridge.counts, { prepares: 1, consumes: 0, cancels: 1 })
    await assert.rejects(access(result))
    assert.deepEqual(await a.run(temporaryCall(aContext, 'consume-expiry', script, Date.now() + 250)), UNKNOWN)
    assert.deepEqual(aBridge.counts, { prepares: 2, consumes: 1, cancels: 1 })
    await assert.rejects(access(result))
    await assert.rejects(a.run(temporaryCall(aContext, 'after-expiry', script)))
    assert.deepEqual(await b.run(temporaryCall(bContext, 'consume-expiry', script)), EXIT_OK)
    assert.deepEqual(bBridge.counts, { prepares: 1, consumes: 1, cancels: 0 })
    assert.equal(await readFile(result, 'utf8'), 'applied\n')
  } finally {
    await b.close().catch(() => undefined)
    await a.close().catch(() => undefined)
  }
})
