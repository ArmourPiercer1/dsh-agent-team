/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"landlock","owner":"R2.2","variant":"lifetime","evidence":["test:pass"],"tests":[["v040-lifetime-1","accessor and unsupported service configurations are rejected","refuse executable getters and invalid service bindings"],["v040-lifetime-2","unknown resident terminal death fences later process admission","deny all admissions after the PTY cannot confirm termination"],["v040-lifetime-3","closing on the first resident output suppresses queued callbacks and keeps the session fenced","close from the first output marker while the terminal is still producing and verify no callback or admission survives closure"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { compilePolicy, type Capability, type Context, type PathRule, type Rules, type Snapshot, type ToolKey, type ToolPolicy } from '@dsh-agent-team/policy'
import { fixture, runtime, type Fixture } from '../linux/fixture.ts'
import { openSession, type RunCall, type RuntimeConfig, type Session, type TemporaryBridge } from '../../../packages/execution/src/session.ts'

type Program = Readonly<{ program: string; loader: string; read: readonly string[] }>
const ENV: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' }
const CALL_TTL_MS = 60_000
const BASH_KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'bash' }
const GREP_KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'grep' }
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}

function contextFor(fx: Fixture, session: string): Context {
  return {
    subject: { product: 'guard', host: 'v040-linux', session, generation: 1 },
    workspace: fx.workspace,
    revision: 1,
  }
}

function snapshotFor(fx: Fixture, context: Context, grep: Program): Snapshot {
  const read: PathRule = { allow: [fx.data], deny: [], default: 'deny' }
  const write: PathRule = { allow: [fx.out], deny: [], default: 'deny' }
  const capabilities: readonly Capability[] = [
    { key: BASH_KEY, service: 'pty', executor: 'terminal', effects: ['read', 'write', 'execute'], runtime: { read: fx.bash.read, write: [] } },
    { key: GREP_KEY, service: 'search', executor: 'process', effects: ['read', 'execute'], runtime: { read: grep.read, write: [] } },
  ]
  const tools: readonly ToolPolicy[] = [
    { key: BASH_KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: { read, write, execute: 'allow' } },
    { key: GREP_KEY, hard: [{ source: 'deployment', rules: CEILINGS }], template: { read, execute: 'allow' } },
  ]
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities, tools })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}

function runtimeFor(fx: Fixture, program: Program, output: (chunk: string) => void, maxOutputBytes = 1_048_576): RuntimeConfig {
  return {
    namespaceProvider: fx.namespaceProvider,
    helper: fx.helper,
    helperSha256: fx.helperSha256,
    program: program.program,
    cwd: fx.workspace,
    executables: [program.program, program.loader],
    protectedRoots: [fx.protectedRoot],
    maxOutputBytes,
    output,
  }
}

function sendCall(context: Context, callId: string, data: string): RunCall {
  return { context, key: BASH_KEY, service: 'pty', callId, deadline: Date.now() + CALL_TTL_MS, kind: 'send', data }
}

function grepCall(context: Context, callId: string, source: string): RunCall {
  return { context, key: GREP_KEY, service: 'search', callId, deadline: Date.now() + CALL_TTL_MS, kind: 'process', args: ['managed-readable', source] }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => { setTimeout(resolve, milliseconds) })
}

async function bounded<T>(promise: Promise<T>, milliseconds: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => { reject(new Error(`timed out waiting for ${label}`)) }, milliseconds)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

test('accessor and unsupported service configurations are rejected', async () => {
  const fx = await fixture('landlock')
  const context = contextFor(fx, 'config-validation')
  const grep = await runtime('/usr/bin/grep', ENV)
  const snapshot = snapshotFor(fx, context, grep)
  const output = (): void => undefined
  const base = runtimeFor(fx, fx.bash, output)
  const accessorRuntime: RuntimeConfig = { ...base, get output() { return output } }
  const noPrepare: TemporaryBridge['prepare'] = () => undefined
  const accessorBridge: TemporaryBridge = { get prepare() { return noPrepare } }

  assert.throws(() => openSession(context, snapshot, {
    entries: [{ key: BASH_KEY, resident: true, runtime: accessorRuntime }],
  }), /invalid runtime configuration/)
  assert.throws(() => openSession(context, snapshot, {
    entries: [], temporary: accessorBridge,
  }), /invalid runtime configuration/)
  assert.throws(() => openSession(context, snapshot, {
    entries: [{ key: BASH_KEY, resident: true, runtime: { ...base, maxOutputBytes: -1 } }],
  }), /invalid runtime configuration/)
  assert.throws(() => openSession(context, snapshot, {
    entries: [{ key: GREP_KEY, resident: true, runtime: runtimeFor(fx, grep, output) }],
  }), /invalid runtime configuration/)
})

test('unknown resident terminal death fences later process admission', async () => {
  const fx = await fixture('landlock')
  const context = contextFor(fx, 'lifetime-fence')
  const grep = await runtime('/usr/bin/grep', ENV)
  const snapshot = snapshotFor(fx, context, grep)
  let markFlooded: () => void = () => undefined
  const flooded = new Promise<void>(resolve => { markFlooded = resolve })
  let outputBytes = 0
  const output = (chunk: string): void => {
    outputBytes += chunk.length
    if (outputBytes >= 16) markFlooded()
  }
  const session = openSession(context, snapshot, {
    entries: [
      { key: BASH_KEY, resident: true, runtime: runtimeFor(fx, fx.bash, output, 16) },
      { key: GREP_KEY, runtime: runtimeFor(fx, grep, () => undefined) },
    ],
  })
  try {
    await session.start()
    const sent = await session.run(sendCall(
      context,
      'flood-terminal',
      "trap '' HUP TERM; while :; do printf 'terminal-output'; done\n",
    ))
    assert.equal(sent.kind, 'sent')
    await flooded
    await delay(5_500)
    await assert.rejects(session.run(grepCall(context, 'after-terminal-death', fx.source)))
    await assert.rejects(session.start())
  } finally {
    await session.close().catch(() => undefined)
  }
})

test('closing on the first resident output suppresses queued callbacks and keeps the session fenced', async () => {
  const fx = await fixture('landlock')
  const context = contextFor(fx, 'lifetime-close-output')
  const grep = await runtime('/usr/bin/grep', ENV)
  const snapshot = snapshotFor(fx, context, grep)
  const marker = 'READY-FIRST'
  let session: Session | undefined
  let closing: Promise<'stopped' | 'unknown'> | undefined
  let closingStarted = false
  let observed = ''
  let outputAfterClose = 0
  let markReady: () => void = () => undefined
  const ready = new Promise<void>(resolve => { markReady = resolve })
  const output = (chunk: string): void => {
    if (closingStarted) { outputAfterClose += chunk.length; return }
    observed += chunk
    if (!observed.includes(marker)) { observed = observed.slice(-marker.length); return }
    closingStarted = true
    const active = session
    if (active === undefined) return
    closing = active.close()
    markReady()
  }
  session = openSession(context, snapshot, {
    entries: [
      { key: BASH_KEY, resident: true, runtime: runtimeFor(fx, fx.bash, output, 65_536) },
      { key: GREP_KEY, runtime: runtimeFor(fx, grep, () => undefined) },
    ],
  })
  try {
    await bounded(session.start(), 10_000, 'resident startup')
    const command = "trap '' HUP TERM; printf 'READY-'; printf 'FIRST\\n'; for ((i=0; i<1750; i++)); do printf 'queued-output\\n'; done\n"
    const sent = await bounded(session.run(sendCall(context, 'close-on-first-output', command)), 10_000, 'send')
    assert.equal(sent.kind, 'sent')
    await bounded(ready, 10_000, 'first resident output')
    if (closing === undefined) throw new Error('close was not requested')
    assert.equal(await bounded(closing, 10_000, 'close confirmation'), 'stopped')
    await delay(50)
    assert.equal(outputAfterClose, 0)
    await assert.rejects(session.run(sendCall(context, 'after-close', "printf 'after-close\\n'\n")))
    await assert.rejects(session.start())
    assert.equal(await bounded(session.close(), 10_000, 'repeated close'), 'stopped')
  } finally {
    if (session !== undefined) await session.close().catch(() => undefined)
  }
})
