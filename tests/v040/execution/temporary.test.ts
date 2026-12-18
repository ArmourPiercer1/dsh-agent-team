/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"temporary","evidence":["test:pass"],"tests":[["v040-temporary-1","temporary execution grants one kernel-confined effect without changing the resident PTY","ensure a one-task grant takes effect in its own shell and expires without widening resident permissions"],["v040-temporary-2","aborting inside temporary consume returns unknown without launching or replaying","abort inside consume after irreversible claim and assert unknown, no side effect, one consume, no cancel, and no retry"],["v040-temporary-3","closing inside temporary consume returns unknown without launching or replaying","close inside consume after irreversible claim and assert unknown, no side effect, one consume, no cancel, and no retry"]]}]
*/
import { createHash } from 'node:crypto'
import { access, mkdir, readFile } from 'node:fs/promises'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
import { fixture, type Fixture } from '../linux/fixture.ts'
import {
  openSession,
  type Receipt,
  type RunCall,
  type RuntimeConfig,
  type Services,
  type Session,
  type TemporaryBridge,
} from '../../../packages/execution/src/session.ts'
import { newHome } from '../support/home.mjs'

const TTL = 60_000
const KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'bash' }
const SENT: Receipt = { kind: 'sent', code: null, output: '', truncated: false }
const UNKNOWN: Receipt = { kind: 'unknown', code: null, output: '', truncated: false }
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}

type Approval = Readonly<{ data: string; grant: readonly string[] }>
type BridgeHooks = Readonly<{ afterConsume?: (callId: string) => void }>

function contextFor(fx: Fixture): Context {
  return {
    subject: {
      product: 'team', host: 'v040-linux', session: 'temporary', generation: 1,
      teamRoot: join(fx.workspace, 'team'), role: 'member', member: 'worker',
    },
    workspace: fx.workspace,
    revision: 1,
  }
}

function compile(fx: Fixture, context: Context): Snapshot {
  const read: PathRule = { allow: [fx.data], deny: [], default: 'deny' }
  const write: PathRule = {
    allow: [join(fx.out, 'allowed')],
    ask: [join(fx.out, 'extra')],
    deny: [join(fx.out, 'blocked')],
    default: 'deny',
  }
  const capability: Capability = {
    key: KEY,
    service: 'pty',
    executor: 'terminal',
    effects: ['read', 'write', 'execute'],
    runtime: { read: fx.bash.read, write: [] },
  }
  const tool: ToolPolicy = {
    key: KEY,
    hard: [{ source: 'deployment', rules: CEILINGS }],
    template: { read, write, execute: 'allow' },
  }
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities: [capability], tools: [tool] })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}

function contextId(context: Context): string {
  const subject = context.subject
  return JSON.stringify([
    context.workspace, context.revision, subject.product, subject.host, subject.session, subject.generation,
    subject.product === 'guard' ? '' : subject.teamRoot,
    subject.product === 'guard' ? '' : subject.role,
    subject.product === 'team' && subject.role === 'member' ? subject.member : '',
  ])
}

function bridge(
  ledger: string,
  snapshot: Snapshot,
  approvals: ReadonlyMap<string, Approval>,
  hooks: BridgeHooks = {},
) {
  const prepares = new Map<string, number>()
  const consumes = new Map<string, number>()
  const cancels = new Map<string, number>()
  const marker = (callId: string) => join(ledger, createHash('sha256').update(callId).digest('hex'))
  const service: TemporaryBridge = {
    prepare: (request) => {
      prepares.set(request.callId, (prepares.get(request.callId) ?? 0) + 1)
      const approval = approvals.get(request.callId)
      if (approval === undefined || approval.data !== request.data || request.service !== 'pty' ||
        contextId(request.context) !== contextId(snapshot.context) ||
        request.key.source !== KEY.source || request.key.owner !== KEY.owner || request.key.name !== KEY.name) {
        return undefined
      }
      const cancel = (): void => {
        cancels.set(request.callId, (cancels.get(request.callId) ?? 0) + 1)
      }
      const prepared = {
        grant: { read: [] as readonly string[], write: approval.grant },
        consume: () => {
          consumes.set(request.callId, (consumes.get(request.callId) ?? 0) + 1)
          try {
            writeFileSync(marker(request.callId), JSON.stringify([request.callId, request.data]), { flag: 'wx', mode: 0o600 })
          } catch {
            return false
          }
          hooks.afterConsume?.(request.callId)
          return true
        },
        cancel,
      }
      return prepared
    },
  }
  return { service, marker, prepares, consumes, cancels }
}

function sink() {
  let text = ''
  return {
    append: (chunk: string) => { text += chunk },
    async wait(marker: string): Promise<void> {
      const limit = Date.now() + 10_000
      while (!text.includes(marker)) {
        if (Date.now() > limit) throw new Error(`timed out waiting for ${marker}`)
        await new Promise<void>(resolve => { setTimeout(() => resolve(), 10) })
      }
    },
  }
}

function runtimeConfig(fx: Fixture, output: (chunk: string) => void): RuntimeConfig {
  return {
    namespaceProvider: fx.namespaceProvider,
    helper: fx.helper,
    helperSha256: fx.helperSha256,
    program: fx.bash.program,
    cwd: fx.workspace,
    executables: [fx.bash.program, fx.bash.loader],
    protectedRoots: [fx.protectedRoot],
    maxOutputBytes: 1_048_576,
    output,
  }
}

function sendCall(context: Context, callId: string, data: string): RunCall {
  return { context, key: KEY, service: 'pty', callId, deadline: Date.now() + TTL, kind: 'send', data }
}

function temporaryCall(context: Context, callId: string, data: string): RunCall {
  return { context, key: KEY, service: 'pty', callId, deadline: Date.now() + TTL, kind: 'temporary', data }
}

test('temporary execution grants one kernel-confined effect without changing the resident PTY', async () => {
  const fx = await fixture('landlock')
  const ledgerHome = await newHome('temporary-approval')
  const ledger = join(ledgerHome, 'consumed')
  await mkdir(join(fx.workspace, 'team'), { mode: 0o700 })
  await mkdir(join(fx.out, 'allowed'), { mode: 0o700 })
  await mkdir(join(fx.out, 'extra'), { mode: 0o700 })
  await mkdir(join(fx.out, 'blocked'), { mode: 0o700 })
  await mkdir(ledger, { mode: 0o700 })

  const context = contextFor(fx)
  const snapshot = compile(fx, context)
  const script = "printf 'once\\n' >> out/extra/once.txt; if printf 'escape\\n' > out/blocked/escape.txt; then exit 9; fi; exit 0"
  const badScript = "printf 'bad\\n' >> out/blocked/bad.txt"
  const approvals = new Map<string, Approval>([
    ['run-once', { data: script, grant: [join(fx.out, 'extra')] }],
    ['bad-path', { data: badScript, grant: [join(fx.out, 'blocked')] }],
  ])
  const trusted = bridge(ledger, snapshot, approvals)
  const output = sink()
  const services: Services = {
    entries: [{ key: KEY, runtime: runtimeConfig(fx, output.append), resident: true }],
    temporary: trusted.service,
  }

  const first = openSession(context, snapshot, services)
  let second: Session | undefined
  try {
    await first.start()
    assert.deepEqual(
      await first.run(sendCall(context, 'pty-state', "kept='unchanged'\nprintf 'state-set=yes\\n'\n")),
      SENT,
    )
    await output.wait('state-set=yes')

    assert.deepEqual(
      await first.run(sendCall(context, 'pty-before',
        "if printf 'pty\\n' > out/extra/pty-before.txt; then printf 'before=granted\\n'; else printf 'before=denied\\n'; fi\n")),
      SENT,
    )
    await output.wait('before=denied')
    await assert.rejects(access(join(fx.out, 'extra', 'pty-before.txt')))

    const receipt = await first.run(temporaryCall(context, 'run-once', script))
    assert.equal(receipt.kind, 'exit')
    assert.equal(receipt.code, 0)
    assert.equal(receipt.truncated, false)
    assert.equal(await readFile(join(fx.out, 'extra', 'once.txt'), 'utf8'), 'once\n')
    await assert.rejects(access(join(fx.out, 'blocked', 'escape.txt')))
    assert.equal(
      await readFile(trusted.marker('run-once'), 'utf8'),
      JSON.stringify(['run-once', script]),
    )

    assert.deepEqual(
      await first.run(sendCall(context, 'pty-after',
        "if printf 'pty\\n' > out/extra/pty-after.txt; then printf 'after=granted\\n'; else printf 'after=denied\\n'; fi\nprintf 'kept=%s\\n' \"$kept\"\n")),
      SENT,
    )
    await output.wait('after=denied')
    await output.wait('kept=unchanged')
    await assert.rejects(access(join(fx.out, 'extra', 'pty-after.txt')))

    await assert.rejects(first.run(temporaryCall(context, 'bad-path', badScript)))
    assert.equal(trusted.prepares.get('bad-path'), 1)
    assert.equal(trusted.consumes.get('bad-path') ?? 0, 0)
    await assert.rejects(access(join(fx.out, 'blocked', 'bad.txt')))

    assert.equal(await first.close(), 'stopped')
    const replay = openSession(context, snapshot, services)
    second = replay
    await assert.rejects(replay.run(temporaryCall(context, 'run-once', script)))
    assert.equal(await readFile(join(fx.out, 'extra', 'once.txt'), 'utf8'), 'once\n')
    assert.equal(trusted.consumes.get('run-once'), 2)
  } finally {
    if (second !== undefined) await second.close().catch(() => undefined)
    await first.close().catch(() => undefined)
  }
})

test('aborting inside temporary consume returns unknown without launching or replaying', async () => {
  const fx = await fixture('landlock')
  const ledgerHome = await newHome('temporary-abort-consume')
  const ledger = join(ledgerHome, 'consumed')
  await mkdir(join(fx.workspace, 'team'), { mode: 0o700 })
  await mkdir(join(fx.out, 'allowed'), { mode: 0o700 })
  await mkdir(join(fx.out, 'extra'), { mode: 0o700 })
  await mkdir(join(fx.out, 'blocked'), { mode: 0o700 })
  await mkdir(ledger, { mode: 0o700 })

  const context = contextFor(fx)
  const snapshot = compile(fx, context)
  const callId = 'abort-after-consume'
  const retryId = 'retry-after-abort'
  const sideEffect = join(fx.out, 'extra', 'aborted.txt')
  const script = "printf 'aborted\\n' > out/extra/aborted.txt"
  const approval: Approval = { data: script, grant: [join(fx.out, 'extra')] }
  const approvals = new Map<string, Approval>([
    [callId, approval],
    [retryId, approval],
  ])
  const controller = new AbortController()
  const trusted = bridge(ledger, snapshot, approvals, {
    afterConsume: (id) => { if (id === callId) controller.abort() },
  })
  const output = sink()
  const session = openSession(context, snapshot, {
    entries: [{ key: KEY, runtime: runtimeConfig(fx, output.append), resident: true }],
    temporary: trusted.service,
  })

  try {
    await session.start()
    const receipt = await session.run({
      ...temporaryCall(context, callId, script),
      signal: controller.signal,
    })
    assert.deepEqual(receipt, UNKNOWN)
    assert.equal(trusted.prepares.get(callId), 1)
    assert.equal(trusted.consumes.get(callId), 1)
    assert.equal(trusted.consumes.size, 1)
    assert.equal(trusted.cancels.get(callId) ?? 0, 0)
    assert.equal(
      await readFile(trusted.marker(callId), 'utf8'),
      JSON.stringify([callId, script]),
    )
    await assert.rejects(access(sideEffect))

    await assert.rejects(session.run(temporaryCall(context, callId, script)))
    await assert.rejects(session.run(temporaryCall(context, retryId, script)))
    assert.equal(trusted.prepares.get(retryId) ?? 0, 0)
    assert.equal(trusted.consumes.size, 1)
    assert.equal(trusted.cancels.size, 0)
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('closing inside temporary consume returns unknown without launching or replaying', async () => {
  const fx = await fixture('landlock')
  const ledgerHome = await newHome('temporary-close-consume')
  const ledger = join(ledgerHome, 'consumed')
  await mkdir(join(fx.workspace, 'team'), { mode: 0o700 })
  await mkdir(join(fx.out, 'allowed'), { mode: 0o700 })
  await mkdir(join(fx.out, 'extra'), { mode: 0o700 })
  await mkdir(join(fx.out, 'blocked'), { mode: 0o700 })
  await mkdir(ledger, { mode: 0o700 })

  const context = contextFor(fx)
  const snapshot = compile(fx, context)
  const callId = 'close-after-consume'
  const retryId = 'retry-after-close'
  const sideEffect = join(fx.out, 'extra', 'closed.txt')
  const script = "printf 'closed\\n' > out/extra/closed.txt"
  const approval: Approval = { data: script, grant: [join(fx.out, 'extra')] }
  const approvals = new Map<string, Approval>([
    [callId, approval],
    [retryId, approval],
  ])
  const state: { session?: Session; closing?: Promise<'stopped' | 'unknown'> } = {}
  const trusted = bridge(ledger, snapshot, approvals, {
    afterConsume: (id) => {
      if (id !== callId || state.session === undefined || state.closing !== undefined) return
      state.closing = state.session.close()
    },
  })
  const output = sink()
  const session = openSession(context, snapshot, {
    entries: [{ key: KEY, runtime: runtimeConfig(fx, output.append), resident: true }],
    temporary: trusted.service,
  })
  state.session = session

  try {
    await session.start()
    const receipt = await session.run(temporaryCall(context, callId, script))
    const closing = state.closing
    assert.deepEqual(receipt, UNKNOWN)
    assert.ok(closing !== undefined)
    assert.equal(trusted.prepares.get(callId), 1)
    assert.equal(trusted.consumes.get(callId), 1)
    assert.equal(trusted.consumes.size, 1)
    assert.equal(trusted.cancels.get(callId) ?? 0, 0)
    assert.equal(
      await readFile(trusted.marker(callId), 'utf8'),
      JSON.stringify([callId, script]),
    )
    await assert.rejects(access(sideEffect))

    await assert.rejects(session.run(temporaryCall(context, callId, script)))
    await assert.rejects(session.run(temporaryCall(context, retryId, script)))
    assert.equal(trusted.prepares.get(retryId) ?? 0, 0)
    assert.equal(trusted.consumes.size, 1)
    assert.equal(trusted.cancels.size, 0)
    assert.equal(await closing, 'stopped')
  } finally {
    await session.close().catch(() => undefined)
  }
})
