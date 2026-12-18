/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"temporary-prepare-boundary","evidence":["test:pass"],"tests":[["v040-temporary-prepare-sync","R2.2 prepares temporary grants synchronously and preserves bridge and prepared callback receivers","checks synchronous pure preparation, bridge and consume receiver identity, one committed grant, and real one-shot execution"]]},{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"temporary-consume-throw","evidence":["test:pass"],"tests":[["v040-temporary-consume-throws","R2.2 returns unknown and fences admission when consume throws after committing","checks a committed marker, unknown receipt, no cancellation or replay, blocked later process admission, and stopped closure"]]},{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"temporary-cancel-throw","evidence":["test:pass"],"tests":[["v040-temporary-cancel-throws","R2.2 returns unknown and fences admission when cancel throws during preparation refusal","checks preparation refusal, receiver-bound throwing cancellation, no consumption or replay, blocked later process admission, and stopped closure"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"publish-create-drift","evidence":["test:pass"],"tests":[["v040-publish-create-temp-drift","R2.2 rejects same-length temporary drift during late create validation without publishing or leaving a temporary file","checks genuine filesystem mutation at equal byte length, publish failure, absent target, and no temporary residue"]]},{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"async-preparation","evidence":["test:pass"],"tests":[["v040-async-preparation","an asynchronous preparation result cannot authorize or leave admission open","an asynchronous prepare callback never grants a launch and fences the session"]]},{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R2.2","variant":"after-link","evidence":["test:pass"],"tests":[["v040-after-link","a target changed as the link succeeds is never reported as an untouched failure","same-size content change after successful no-clobber publication is reported as applied"]]}]
*/
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { access, mkdir, readFile, rm } from 'node:fs/promises'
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
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { PublishFailure, publishBoundFile } from '../../../packages/execution/src/fs.ts'
import { fixture, runtime, type Fixture } from '../linux/fixture.ts'
import {
  openSession,
  type Receipt,
  type RunCall,
  type RuntimeConfig,
  type Services,
  type TemporaryBridge,
} from '../../../packages/execution/src/session.ts'
import { newHome } from '../support/home.mjs'

type Program = Readonly<{ program: string; loader: string; read: readonly string[] }>
type PrepareRequest = Readonly<{
  context: Context
  key: ToolKey
  service: string
  callId: string
  data: string
  deadline: number
}>

const TTL = 60_000
const BASH_KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'bash' }
const GREP_KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'grep' }
const ENV: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' }
const UNKNOWN: Receipt = { kind: 'unknown', code: null, output: '', truncated: false }
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}

function contextFor(fx: Fixture, session: string): Context {
  return {
    subject: {
      product: 'team',
      host: 'v040-linux',
      session,
      generation: 1,
      teamRoot: join(fx.workspace, 'team'),
      role: 'member',
      member: 'worker',
    },
    workspace: fx.workspace,
    revision: 1,
  }
}

function snapshotFor(fx: Fixture, context: Context, grep: Program): Snapshot {
  const read: PathRule = { allow: [fx.data], deny: [], default: 'deny' }
  const write: PathRule = {
    allow: [join(fx.out, 'allowed')],
    ask: [join(fx.out, 'extra')],
    deny: [join(fx.out, 'blocked')],
    default: 'deny',
  }
  const bash: Capability = {
    key: BASH_KEY,
    service: 'pty',
    executor: 'terminal',
    effects: ['read', 'write', 'execute'],
    runtime: { read: fx.bash.read, write: [] },
  }
  const search: Capability = {
    key: GREP_KEY,
    service: 'search',
    executor: 'process',
    effects: ['read', 'execute'],
    runtime: { read: grep.read, write: [] },
  }
  const tools: readonly ToolPolicy[] = [
    { key: BASH_KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: { read, write, execute: 'allow' } },
    { key: GREP_KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: { read, execute: 'allow' } },
  ]
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities: [bash, search], tools })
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

function servicesFor(fx: Fixture, grep: Program, temporary: TemporaryBridge): Services {
  return {
    entries: [
      { key: BASH_KEY, resident: true, runtime: runtimeConfig(fx, fx.bash, () => undefined) },
      { key: GREP_KEY, runtime: runtimeConfig(fx, grep, () => undefined) },
    ],
    temporary,
  }
}

async function prepareDirectories(fx: Fixture, ledgerHome: string): Promise<string> {
  const ledger = join(ledgerHome, 'ledger')
  await mkdir(join(fx.workspace, 'team'), { recursive: true, mode: 0o700 })
  await mkdir(join(fx.out, 'allowed'), { recursive: true, mode: 0o700 })
  await mkdir(join(fx.out, 'extra'), { recursive: true, mode: 0o700 })
  await mkdir(join(fx.out, 'blocked'), { recursive: true, mode: 0o700 })
  await mkdir(ledger, { recursive: true, mode: 0o700 })
  return ledger
}

function temporaryCall(context: Context, callId: string, data: string): RunCall {
  return {
    context,
    key: BASH_KEY,
    service: 'pty',
    callId,
    deadline: Date.now() + TTL,
    kind: 'temporary',
    data,
  }
}

function grepCall(context: Context, callId: string, source: string): RunCall {
  return {
    context,
    key: GREP_KEY,
    service: 'search',
    callId,
    deadline: Date.now() + TTL,
    kind: 'process',
    args: ['managed-readable', source],
  }
}

test('R2.2 prepares temporary grants synchronously and preserves bridge and prepared callback receivers', async (t) => {
  const fx = await fixture('landlock')
  const ledgerHome = await newHome('execution-boundary-prepare')
  t.after(() => rm(ledgerHome, { recursive: true, force: true }))
  const ledger = await prepareDirectories(fx, ledgerHome)
  const context = contextFor(fx, 'boundary-prepare')
  const grep = await runtime('/usr/bin/grep', ENV)
  const snapshot = snapshotFor(fx, context, grep)

  const callId = 'prepare-sync-success'
  const script = "printf 'receiver-bound\\n' > out/extra/receiver.txt"
  const marker = join(ledger, 'receiver-consume.marker')
  const grant = {
    read: [] as readonly string[],
    write: [join(fx.out, 'extra')] as readonly string[],
  }
  let prepareCalls = 0
  let prepareContractOk = true
  let consumeCalls = 0
  let consumeReceiverOk = true
  let cancelCalls = 0
  let serviceRef: object | undefined
  let preparedRef: object | undefined

  const prepared = {
    grant,
    consume(): boolean {
      consumeCalls += 1
      const receiver: unknown = this
      if (receiver !== preparedRef) {
        consumeReceiverOk = false
        return false
      }
      writeFileSync(marker, JSON.stringify([callId, script]))
      return true
    },
    cancel(): void {
      cancelCalls += 1
    },
  }
  preparedRef = prepared

  const service = {
    prepare(request: PrepareRequest): ReturnType<TemporaryBridge['prepare']> {
      prepareCalls += 1
      const receiver: unknown = this
      if (receiver !== serviceRef || !Object.isFrozen(request)) prepareContractOk = false
      if (
        request.callId !== callId ||
        request.service !== 'pty' ||
        request.data !== script ||
        request.key.source !== BASH_KEY.source ||
        request.key.owner !== BASH_KEY.owner ||
        request.key.name !== BASH_KEY.name
      ) {
        return undefined
      }
      return prepared
    },
  }
  serviceRef = service

  const session = openSession(context, snapshot, servicesFor(fx, grep, service))
  try {
    await session.start()
    const pending = session.run(temporaryCall(context, callId, script))
    const callsBeforeAwait = prepareCalls
    const receipt = await pending
    assert.equal(callsBeforeAwait, 1)
    assert.equal(receipt.kind, 'exit')
    assert.equal(receipt.code, 0)
    assert.equal(receipt.truncated, false)
    assert.equal(prepareCalls, 1)
    assert.equal(prepareContractOk, true)
    assert.equal(consumeCalls, 1)
    assert.equal(consumeReceiverOk, true)
    assert.equal(cancelCalls, 0)
    assert.equal(await readFile(marker, 'utf8'), JSON.stringify([callId, script]))
    assert.equal(await readFile(join(fx.out, 'extra', 'receiver.txt'), 'utf8'), 'receiver-bound\n')
    assert.equal(await session.close(), 'stopped')
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('R2.2 returns unknown and fences admission when consume throws after committing', async (t) => {
  const fx = await fixture('landlock')
  const ledgerHome = await newHome('execution-boundary-consume')
  t.after(() => rm(ledgerHome, { recursive: true, force: true }))
  const ledger = await prepareDirectories(fx, ledgerHome)
  const context = contextFor(fx, 'boundary-consume')
  const grep = await runtime('/usr/bin/grep', ENV)
  const snapshot = snapshotFor(fx, context, grep)

  const callId = 'consume-throw'
  const retryId = 'consume-throw-retry'
  const marker = join(ledger, 'consume-throw.marker')
  const sideEffect = join(fx.out, 'extra', 'consume-throw.txt')
  const script = "printf 'must-not-run\\n' > out/extra/consume-throw.txt"
  const grant = {
    read: [] as readonly string[],
    write: [join(fx.out, 'extra')] as readonly string[],
  }
  let prepareCalls = 0
  let consumeCalls = 0
  let cancelCalls = 0
  let consumeReceiverOk = true
  let preparedRef: object | undefined

  const prepared = {
    grant,
    consume(): boolean {
      consumeCalls += 1
      const receiver: unknown = this
      if (receiver !== preparedRef) consumeReceiverOk = false
      writeFileSync(marker, JSON.stringify([callId, script]))
      throw new Error('consume failed after commit')
    },
    cancel(): void {
      cancelCalls += 1
    },
  }
  preparedRef = prepared

  const service = {
    prepare(request: PrepareRequest): ReturnType<TemporaryBridge['prepare']> {
      prepareCalls += 1
      if ((request.callId !== callId && request.callId !== retryId) || request.data !== script) return undefined
      return prepared
    },
  }

  const session = openSession(context, snapshot, servicesFor(fx, grep, service))
  try {
    await session.start()
    const probe = await session.run(grepCall(context, 'consume-throw-probe', fx.source))
    assert.equal(probe.kind, 'exit')
    assert.equal(probe.code, 0)

    const receipt = await session.run(temporaryCall(context, callId, script))
    assert.deepEqual(receipt, UNKNOWN)
    assert.equal(consumeReceiverOk, true)
    assert.equal(prepareCalls, 1)
    assert.equal(consumeCalls, 1)
    assert.equal(cancelCalls, 0)
    assert.equal(await readFile(marker, 'utf8'), JSON.stringify([callId, script]))
    await assert.rejects(access(sideEffect))

    await assert.rejects(session.run(grepCall(context, 'consume-throw-after', fx.source)))
    await assert.rejects(session.run(temporaryCall(context, retryId, script)))
    assert.equal(prepareCalls, 1)
    assert.equal(consumeCalls, 1)
    assert.equal(cancelCalls, 0)
    assert.equal(await session.close(), 'stopped')
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('R2.2 returns unknown and fences admission when cancel throws during preparation refusal', async (t) => {
  const fx = await fixture('landlock')
  const ledgerHome = await newHome('execution-boundary-cancel')
  t.after(() => rm(ledgerHome, { recursive: true, force: true }))
  await prepareDirectories(fx, ledgerHome)
  const context = contextFor(fx, 'boundary-cancel')
  const grep = await runtime('/usr/bin/grep', ENV)
  const snapshot = snapshotFor(fx, context, grep)

  const callId = 'cancel-throw'
  const retryId = 'cancel-throw-retry'
  const blockedTarget = join(fx.out, 'blocked', 'cancel-throw.txt')
  const script = "printf 'must-not-run\\n' > out/blocked/cancel-throw.txt"
  const grant = {
    read: [] as readonly string[],
    write: [join(fx.out, 'blocked')] as readonly string[],
  }
  let prepareCalls = 0
  let consumeCalls = 0
  let cancelCalls = 0
  let cancelReceiverOk = true
  let preparedRef: object | undefined

  const prepared = {
    grant,
    consume(): boolean {
      consumeCalls += 1
      return true
    },
    cancel(): void {
      cancelCalls += 1
      const receiver: unknown = this
      if (receiver !== preparedRef) cancelReceiverOk = false
      throw new Error('cancel failed')
    },
  }
  preparedRef = prepared

  const service = {
    prepare(request: PrepareRequest): ReturnType<TemporaryBridge['prepare']> {
      prepareCalls += 1
      if ((request.callId !== callId && request.callId !== retryId) || request.data !== script) return undefined
      return prepared
    },
  }

  const session = openSession(context, snapshot, servicesFor(fx, grep, service))
  try {
    await session.start()
    const probe = await session.run(grepCall(context, 'cancel-throw-probe', fx.source))
    assert.equal(probe.kind, 'exit')
    assert.equal(probe.code, 0)

    const receipt = await session.run(temporaryCall(context, callId, script))
    assert.deepEqual(receipt, UNKNOWN)
    assert.equal(cancelReceiverOk, true)
    assert.equal(prepareCalls, 1)
    assert.equal(consumeCalls, 0)
    assert.equal(cancelCalls, 1)
    await assert.rejects(access(blockedTarget))

    await assert.rejects(session.run(grepCall(context, 'cancel-throw-after', fx.source)))
    await assert.rejects(session.run(temporaryCall(context, retryId, script)))
    assert.equal(prepareCalls, 1)
    assert.equal(consumeCalls, 0)
    assert.equal(cancelCalls, 1)
    assert.equal(await session.close(), 'stopped')
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('R2.2 rejects same-length temporary drift during late create validation without publishing or leaving a temporary file', async (t) => {
  const home = await newHome('execution-boundary-publish')
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, 'workspace')
  const target = join(root, 'target.txt')
  const original = 'original bytes\n'
  const tampered = 'tampered bytes\n'
  await mkdir(root, { recursive: true, mode: 0o700 })
  assert.equal(Buffer.byteLength(tampered, 'utf8'), Buffer.byteLength(original, 'utf8'))

  let tamperedOnce = false
  const validate = (): boolean => {
    for (const name of readdirSync(root)) {
      const entry = join(root, name)
      let text: string
      try {
        text = readFileSync(entry, 'utf8')
      } catch {
        continue
      }
      if (text !== original) continue
      writeFileSync(entry, tampered)
      tamperedOnce = true
    }
    return true
  }

  assert.throws(
    () => publishBoundFile(target, original, 'create', validate),
    /bound file publish failed/,
  )
  assert.equal(tamperedOnce, true)
  await assert.rejects(access(target))
  assert.deepEqual(readdirSync(root), [])
})

test('an asynchronous preparation result cannot authorize or leave admission open', async (t) => {
  const fx = await fixture('landlock')
  const home = await newHome('execution-async-preparation')
  t.after(() => rm(home, { recursive: true, force: true }))
  await prepareDirectories(fx, home)
  const context = contextFor(fx, 'async-prepare')
  const grep = await runtime('/usr/bin/grep', ENV)
  const invalid = { prepare: async () => { throw new Error('approval lookup became asynchronous') } }
  const session = openSession(context, snapshotFor(fx, context, grep),
    servicesFor(fx, grep, invalid as unknown as TemporaryBridge))
  try {
    await session.start()
    const receipt = await session.run(temporaryCall(context, 'async-prepare', 'exit 0'))
    assert.equal(receipt.kind, 'unknown')
    await assert.rejects(session.run(grepCall(context, 'after-async-prepare', fx.source)))
  } finally {
    await session.close()
  }
})

test('a target changed as the link succeeds is never reported as an untouched failure', async (t) => {
  const home = await newHome('execution-after-link')
  t.after(() => rm(home, { recursive: true, force: true }))
  const target = join(home, 'state')
  const link = fs.linkSync
  const spy = t.mock.method(fs, 'linkSync', (source: string, destination: string) => {
    link(source, destination)
    writeFileSync(target, 'after!')
  })
  syncBuiltinESMExports()
  try {
    assert.throws(() => publishBoundFile(target, 'before', 'create', () => true),
      (error: unknown) => error instanceof PublishFailure && error.effect === 'applied')
    assert.equal(spy.mock.callCount(), 1)
    assert.equal(await readFile(target, 'utf8'), 'after!')
    assert.deepEqual(readdirSync(home), ['state'])
  } finally {
    spy.mock.restore()
    syncBuiltinESMExports()
  }
})
