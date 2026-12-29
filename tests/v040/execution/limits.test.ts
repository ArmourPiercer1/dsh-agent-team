/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"limits","evidence":["test:pass"],"tests":[["v040-limits-1","subprocess argument limits count UTF-8 bytes per argument and across the invocation","accepts an 8192-byte CJK argument and a 65536-byte aggregate while rejecting 8193 and 65537 bytes as malformed at parsing"],["v040-limits-2","temporary script data limit counts UTF-8 bytes before reservation or approval","accepts an 8192-byte CJK script, rejects 8193 bytes as malformed before invoking the temporary bridge, and leaves the rejected call ID unreserved"],["v040-limits-3","MAX_CALLS exhaustion with expired deadlines cannot re-admit a previously reserved call ID","fills 65536 bounded side-effect-free reservations, verifies the live overflow refusal, expires all deadlines, triggers reclamation, and requires duplicate refusal for the first call ID"]]}]
*/
import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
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
import {
  openSession,
  type RunCall,
  type RuntimeConfig,
  type ServiceEntry,
  type Services,
  type TemporaryBridge,
} from '../../../packages/execution/src/session.ts'

const ROOT = process.cwd()
const HOST_EXECUTABLE = process.execPath
const PROCESS_KEY: ToolKey = { source: 'native', owner: 'limits', name: 'subprocess' }
const TERMINAL_KEY: ToolKey = { source: 'native', owner: 'limits', name: 'terminal' }
const CALL_TTL_MS = 60_000
const SINGLE_LIMIT_BYTES = 8_192
const AGGREGATE_LIMIT_BYTES = 65_536
const MAX_CALLS = 65_536
const BATCH_SIZE = 1_024
const CJK = '\u754c'
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}
const READ_RULE: PathRule = { allow: ['.'], deny: [], default: 'deny' }
const WRITE_RULE: PathRule = { allow: ['.'], deny: [], default: 'deny' }
const TEMPORARY_RUNTIME: RuntimeConfig = {
  helper: join(ROOT, 'v040-limits-helper'),
  helperSha256: '0'.repeat(64),
  program: HOST_EXECUTABLE,
  cwd: ROOT,
  executables: [HOST_EXECUTABLE],
  protectedRoots: [],
}

function contextFor(session: string): Context {
  return {
    subject: { product: 'guard', host: 'v040-linux', session, generation: 1 },
    workspace: ROOT,
    revision: 1,
  }
}

function snapshotFor(context: Context): Snapshot {
  const capabilities: readonly Capability[] = [
    {
      key: PROCESS_KEY,
      service: 'run',
      executor: 'process',
      effects: ['read', 'execute'],
      runtime: { read: [HOST_EXECUTABLE], write: [] },
    },
    {
      key: TERMINAL_KEY,
      service: 'pty',
      executor: 'terminal',
      effects: ['read', 'write', 'execute'],
      runtime: { read: [HOST_EXECUTABLE], write: [] },
    },
  ]
  const processTemplate: Rules = { read: READ_RULE, execute: 'allow' }
  const terminalTemplate: Rules = { read: READ_RULE, write: WRITE_RULE, execute: 'allow' }
  const tools: readonly ToolPolicy[] = [
    { key: PROCESS_KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: processTemplate },
    { key: TERMINAL_KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: terminalTemplate },
  ]
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities, tools })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}

function sizedCjk(bytes: number): string {
  const cjkCount = Math.floor(bytes / 3)
  const remainder = bytes - cjkCount * 3
  const value = `${CJK.repeat(cjkCount)}${'a'.repeat(remainder)}`
  assert.equal(Buffer.byteLength(value, 'utf8'), bytes)
  return value
}

function processCall(context: Context, callId: string, args: readonly string[], deadline: number): RunCall {
  return { context, key: PROCESS_KEY, service: 'run', callId, deadline, kind: 'process', args }
}

function temporaryCall(context: Context, callId: string, data: string, deadline: number): RunCall {
  return { context, key: TERMINAL_KEY, service: 'pty', callId, deadline, kind: 'temporary', data }
}

async function refusal(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof Error, 'rejection must be an Error')
    return error
  }
  assert.fail('operation was unexpectedly accepted')
}

test('subprocess argument limits count UTF-8 bytes per argument and across the invocation', async () => {
  const context = contextFor('limits-process')
  const snapshot = snapshotFor(context)
  const session = openSession(context, snapshot)
  try {
    const deadline = Date.now() + CALL_TTL_MS
    const exactArgument = sizedCjk(SINGLE_LIMIT_BYTES)
    assert.ok(exactArgument.length <= SINGLE_LIMIT_BYTES)
    const exactError = await refusal(session.run(processCall(context, 'arg-exact', [exactArgument], deadline)))
    assert.equal(exactError.message, 'missing runtime configuration')

    const overArgument = sizedCjk(SINGLE_LIMIT_BYTES + 1)
    assert.ok(overArgument.length <= SINGLE_LIMIT_BYTES, 'CJK overflow must be in bytes, not UTF-16 units')
    const overError = await refusal(session.run(processCall(context, 'arg-over', [overArgument], deadline)))
    assert.equal(overError.message, 'malformed call')

    const exactAggregate = Array.from({ length: 8 }, () => exactArgument)
    assert.equal(
      exactAggregate.reduce((total, value) => total + Buffer.byteLength(value, 'utf8'), 0),
      AGGREGATE_LIMIT_BYTES,
    )
    const aggregateExactError = await refusal(
      session.run(processCall(context, 'aggregate-exact', exactAggregate, deadline)),
    )
    assert.equal(aggregateExactError.message, 'missing runtime configuration')

    const overAggregate = [...exactAggregate, 'x']
    assert.ok(overAggregate.length <= 512)
    assert.equal(
      overAggregate.reduce((total, value) => total + Buffer.byteLength(value, 'utf8'), 0),
      AGGREGATE_LIMIT_BYTES + 1,
    )
    const aggregateOverError = await refusal(
      session.run(processCall(context, 'aggregate-over', overAggregate, deadline)),
    )
    assert.equal(aggregateOverError.message, 'malformed call')
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('temporary script data limit counts UTF-8 bytes before reservation or approval', async () => {
  const context = contextFor('limits-temporary')
  const snapshot = snapshotFor(context)
  type TemporaryRequest = Parameters<TemporaryBridge['prepare']>[0]
  const prepared: string[] = []
  const entry: ServiceEntry = { key: TERMINAL_KEY, runtime: TEMPORARY_RUNTIME }
  const services: Services = {
    entries: [entry],
    temporary: {
      prepare: (request: TemporaryRequest): undefined => {
        prepared.push(request.data)
        return undefined
      },
    },
  }
  const session = openSession(context, snapshot, services)
  try {
    const deadline = Date.now() + CALL_TTL_MS
    const exact = sizedCjk(SINGLE_LIMIT_BYTES)
    const exactError = await refusal(session.run(temporaryCall(context, 'temporary-exact', exact, deadline)))
    assert.equal(exactError.message, 'temporary execution refused')
    assert.deepEqual(prepared, [exact])

    const over = sizedCjk(SINGLE_LIMIT_BYTES + 1)
    assert.ok(over.length <= SINGLE_LIMIT_BYTES)
    const overError = await refusal(session.run(temporaryCall(context, 'temporary-over', over, deadline)))
    assert.equal(overError.message, 'malformed call')
    assert.deepEqual(prepared, [exact])

    const retryError = await refusal(session.run(temporaryCall(context, 'temporary-over', 'exit 0\n', deadline)))
    assert.equal(retryError.message, 'temporary execution refused')
    assert.deepEqual(prepared, [exact, 'exit 0\n'])
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('MAX_CALLS exhaustion with expired deadlines cannot re-admit a previously reserved call ID', async () => {
  const context = contextFor('limits-reservations')
  const snapshot = snapshotFor(context)
  const session = openSession(context, snapshot)
  const realNow = Date.now
  const base = realNow()
  let now = base
  Date.now = () => now
  try {
    const liveDeadline = base + CALL_TTL_MS
    let admitted = 0
    for (let start = 0; start < MAX_CALLS; start += BATCH_SIZE) {
      const batch: Promise<void>[] = []
      const end = Math.min(start + BATCH_SIZE, MAX_CALLS)
      for (let index = start; index < end; index += 1) {
        const call = processCall(context, `fill-${index}`, [], liveDeadline)
        batch.push(session.run(call).then(
          () => { throw new Error('missing runtime must not resolve') },
          (error: unknown) => {
            assert.ok(error instanceof Error, 'rejection must be an Error')
            assert.equal(error.message, 'missing runtime configuration')
            admitted += 1
          },
        ))
      }
      await Promise.all(batch)
    }
    assert.equal(admitted, MAX_CALLS)

    const overflowLive = await refusal(session.run(processCall(context, 'overflow-live', [], liveDeadline)))
    assert.equal(overflowLive.message, 'run failed')

    now = liveDeadline + 1
    const overflowAfterExpiry = await refusal(session.run(
      processCall(context, 'overflow-expired', [], now + CALL_TTL_MS),
    ))
    assert.equal(overflowAfterExpiry.message, 'run failed')

    const firstAgain = await refusal(session.run(processCall(context, 'fill-0', [], now + CALL_TTL_MS)))
    assert.equal(firstAgain.message, 'duplicate call')
  } finally {
    Date.now = realNow
    await session.close().catch(() => undefined)
  }
})
