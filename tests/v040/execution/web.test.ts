/* v040-scenarios
[{"group":"web","product":"shared","host":"rc31","backend":"none","owner":"G","variant":"web","evidence":["test:pass"],"tests":[["v040-g-web","G enforces bound native Web search and fetch","one group allows a real search and fetch per session while crossed calls make no native entry or receiver request"]]}]
*/
import { RC31_HOST, portsOfBands } from '../../paths.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { compilePolicy } from '@dsh-agent-team/policy'
import type { Capability, Context, PolicyInput, ToolKey, ToolPolicy } from '@dsh-agent-team/policy'
import { registerPreset } from '@dsh-agent-team/dsh-adapter'
import type { Agent, Binding, Host, HostScope, Registration, WebName } from '@dsh-agent-team/dsh-adapter'
import { authorizeWeb } from '../../../packages/execution/src/web.ts'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const names = ['web_search', 'web_fetch'] as const
const readOnly = Object.freeze({ read: true, readImage: false, write: false, edit: false })
const readKey: ToolKey = Object.freeze({ source: 'native', owner: 'dsh-agent-team', name: 'read' })
const webKeys: Readonly<Record<WebName, ToolKey>> = Object.freeze({
  web_search: Object.freeze({ source: 'dsh-native', owner: 'dsh.web', name: 'web_search' }),
  web_fetch: Object.freeze({ source: 'dsh-native', owner: 'dsh.web', name: 'web_fetch' }),
})

type ToolError = Readonly<{ message?: string; info?: Readonly<{ code?: string }> }>
type ToolResult = Readonly<{ isError: boolean; error?: ToolError; value?: unknown }>
type ToolCall = Readonly<{ type: 'tool-call'; id: string; name: WebName; arguments: string }>
type AgentHandle = Readonly<{ agent: Agent; dispose(): unknown }>
type WebObserver = { delegates: WebName[]; failures: string[]; searchAvailable: boolean }
type ManagedWeb = Readonly<{ search(...args: unknown[]): unknown; fetch(...args: unknown[]): unknown; searchReady(...args: unknown[]): unknown; fetchReady(...args: unknown[]): unknown }>
type WebPayload = Readonly<{ content?: unknown; body?: Readonly<{ content?: unknown }> }>
type SearchProvider = Readonly<{ id: string; available(): boolean; search(input: Readonly<{ query: string }>, signal?: AbortSignal): Promise<Readonly<{ content: string; sources: readonly unknown[]; truncated: boolean }>> }>
interface HostContext extends Host {
  baseUrl: string
  plugin(plugin: unknown, config?: unknown): Promise<unknown>
  fiber: { dispose(): unknown }
  agents: Host['agents'] & { create(options: Readonly<{ sessionId: string; agentOptions: Readonly<{ provider: 'loopback'; model: 'none' }>; meta: Readonly<{ cwd: string; agentPreset: string }>; setup(scope: HostScope, agent: Agent): Promise<void> }>): Promise<AgentHandle> }
  tools: Host['tools'] & { execute(request: Readonly<{ agent: Agent; signal?: AbortSignal; calls: readonly ToolCall[] }>): Promise<Readonly<{ results: readonly Readonly<{ result: ToolResult }>[] }>> }
}

async function listen(server: ReturnType<typeof createServer>) {
  for (const port of portsOfBands(RC31_HOST.portBands)) {
    try {
      server.listen(port, '127.0.0.1')
      await once(server, 'listening')
      return port
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    }
  }
  throw new Error('No free rc31 receiver port')
}

async function observe(observer: WebObserver, name: WebName, invoke: () => unknown): Promise<unknown> {
  observer.delegates.push(name)
  try { return await invoke() } catch (error) {
    const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
    if (typeof code === 'string') observer.failures.push(code)
    throw error
  }
}
function payload(result: ToolResult): WebPayload {
  return typeof result.value === 'object' && result.value !== null ? result.value as WebPayload : {}
}
function messageOf(error: unknown): string {
  const message = typeof error === 'object' && error !== null ? (error as { message?: unknown }).message : undefined
  return typeof message === 'string' ? message : String(error)
}
async function within<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timed out waiting for ' + label)), 3000) })
    return await Promise.race([promise, timeout])
  } finally { if (timer !== undefined) clearTimeout(timer) }
}

async function installHost(ctx: HostContext, home: string, origin: string, observer: WebObserver): Promise<void> {
  ctx.baseUrl = new URL('./', import.meta.url).href
  await ctx.plugin(load('@deepseek-ai/cordis-plugin-loader').default)
  const presetRequire = createRequire(load.resolve('@deepseek-ai/dsh-agent-preset'))
  const registryRequire = createRequire(presetRequire.resolve('@deepseek-ai/dsh-agent-preset-registry'))
  ctx.loader.builtins.group = registryRequire('@deepseek-ai/cordis-plugin-group').default
  ctx.loader.builtins.read = load('@deepseek-ai/dsh-tool-fs')
  await ctx.plugin(load('@deepseek-ai/dsh-session-persistence-jsonl'), { root: join(home, 'sessions') })
  const kit = load('@deepseek-ai/dsh-agent-loop-testkit')
  await kit.mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  // Resolve all three public packages from the verified host, even without a loader hook.
  const webRequire = createRequire(load.resolve('@deepseek-ai/dsh-tool-web'))
  const { WebRuntime } = webRequire('@deepseek-ai/dsh-web')
  class ObservedWeb extends WebRuntime {
    search(...args: unknown[]) { return observe(observer, 'web_search', () => super.search(...args)) }
    fetch(...args: unknown[]) { return observe(observer, 'web_fetch', () => super.fetch(...args)) }
  }
  await ctx.plugin(ObservedWeb, { searchProvider: 'local-search', fetchProvider: 'http' })
  const web = ctx.web as unknown as (NonNullable<Host['web']> & { registerSearchProvider(provider: SearchProvider): unknown }) | undefined
  if (!web) throw new Error('missing host web service')
  web.registerSearchProvider({
    id: 'local-search', available: () => observer.searchAvailable,
    async search({ query }, signal) {
      const response = await fetch(origin + '/search?q=' + encodeURIComponent(query), signal ? { signal } : {})
      return { content: await response.text(), sources: [], truncated: false }
    },
  })
  await ctx.plugin(load('@deepseek-ai/dsh-web-fetch-http'), { timeoutMs: 1500 })
  const toolWeb = load('@deepseek-ai/dsh-tool-web')
  ctx.loader.builtins.webTools = toolWeb
  await kit.mountAgentLoopTestHarness(ctx)
  await ctx.plugin(presetRequire('@deepseek-ai/dsh-agent-preset-registry').default, { default: 'standard' })
  await ctx.agentPresets.register({
    id: 'standard', plugins: [
      { id: 'native', name: 'cordis:read', config: readOnly },
      { id: 'native-web', name: 'cordis:webTools', config: {} },
    ],
  })
}

function bindingFor(agent: Agent, allowed: readonly WebName[]): Binding {
  const workspace = agent.session.header.cwd
  assert.ok(workspace)
  const context: Context = {
    subject: { host: 'rc31', session: agent.session.id, generation: 1, product: 'guard' },
    workspace, revision: 1,
  }
  const capabilities: Capability[] = [
    { key: readKey, service: 'files', executor: 'fs', effects: ['read'] },
    ...names.map((name): Capability => ({ key: webKeys[name], service: 'web', executor: 'web', effects: ['web'] })),
  ]
  const tools: ToolPolicy[] = [
    { key: readKey, hard: [{ source: 'deployment', rules: { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'allow' } }], template: { read: { allow: ['.'] } } },
    ...names.map((name): ToolPolicy => ({
      key: webKeys[name], hard: [{ source: 'deployment', rules: { web: 'allow' } }],
      template: { web: allowed.includes(name) ? 'allow' : 'deny' },
    })),
  ]
  const input: PolicyInput = { context, backend: 'landlock', capabilities, tools }
  const compiled = compilePolicy(input)
  if (!compiled.ok) assert.fail(compiled.reason)
  return { context, snapshot: compiled.value, key: readKey, service: 'files', web: webKeys }
}

function managedWeb(ctx: HostContext, agent: Agent, label: string): ManagedWeb {
  const value = ctx.agentPresets.serviceFor(agent, 'web')
  if (typeof value !== 'object' || value === null) throw new Error(label + ': missing managed web service')
  const methods = value as Partial<Record<keyof ManagedWeb, unknown>>
  for (const key of ['search', 'fetch', 'searchReady', 'fetchReady'] as const) if (typeof methods[key] !== 'function') throw new Error(label + ': missing ' + key)
  return value as ManagedWeb
}
function registerAgentTool(agent: Agent, definition: object): () => unknown {
  const scope = agent.ctx as unknown as { tools?: { register?: unknown } }
  const register = scope.tools?.register
  if (!scope.tools || typeof register !== 'function') throw new Error('agent tool registration unavailable')
  return (register as (this: object, definition: object) => () => unknown).call(scope.tools, definition)
}

async function createManaged(ctx: HostContext, registration: Registration, cwd: string, allowed: readonly WebName[]): Promise<AgentHandle> {
  return ctx.agents.create({
    sessionId: randomUUID(), agentOptions: { provider: 'loopback', model: 'none' }, meta: { cwd, agentPreset: registration.id },
    async setup(scope, agent) { await registration.setup(scope, agent, current => bindingFor(current, allowed)) },
  })
}
async function createOrdinary(ctx: HostContext, cwd: string): Promise<AgentHandle> {
  return ctx.agents.create({
    sessionId: randomUUID(), agentOptions: { provider: 'loopback', model: 'none' }, meta: { cwd, agentPreset: 'standard' },
    async setup(scope) { await ctx.agentPresets.mount(scope, 'standard') },
  })
}

let serial = 0
async function callTool(ctx: HostContext, agent: Agent, name: WebName, args: Record<string, unknown>, signal = AbortSignal.timeout(5000)): Promise<ToolResult> {
  const batch = await ctx.tools.execute({ agent, signal, calls: [{ type: 'tool-call', id: 'call-' + ++serial, name, arguments: JSON.stringify(args) }] })
  assert.equal(batch.results.length, 1, 'one tool result expected')
  const item = batch.results[0]
  assert.ok(item)
  return item.result
}
async function reached(ctx: HostContext, agent: Agent, name: WebName, args: Record<string, unknown>, observer: WebObserver, requests: string[], path: string, label: string): Promise<ToolResult> {
  const delegates = observer.delegates.length, received = requests.length
  const result = await callTool(ctx, agent, name, args)
  assert.equal(result.isError, false, label + ': ' + (result.error?.message ?? 'failed'))
  assert.equal(observer.delegates.length, delegates + 1, label + ': native delegate count')
  assert.equal(observer.delegates[delegates], name, label + ': native method')
  assert.equal(requests.length, received + 1, label + ': receiver count')
  assert.equal(requests[received], path, label + ': receiver path')
  return result
}
async function refused(ctx: HostContext, agent: Agent, name: WebName, args: Record<string, unknown>, observer: WebObserver, requests: string[], label: string): Promise<void> {
  const delegates = observer.delegates.length, received = requests.length
  const result = await callTool(ctx, agent, name, args)
  assert.equal(result.isError, true, label + ': ' + name + ' must fail')
  assert.equal(observer.delegates.length, delegates, label + ': native service entered')
  assert.equal(requests.length, received, label + ': receiver reached')
}
async function hostFailure(ctx: HostContext, agent: Agent, name: WebName, args: Record<string, unknown>, code: string, observer: WebObserver, requests: string[], label: string): Promise<void> {
  const delegates = observer.delegates.length, received = requests.length, failures = observer.failures.length
  const result = await callTool(ctx, agent, name, args)
  assert.equal(result.isError, true, label + ': ' + (result.error?.message ?? code))
  assert.equal(result.error?.info?.code, code, label + ': host error code')
  assert.equal(observer.delegates.length, delegates + 1, label + ': one native delegate')
  assert.equal(observer.delegates[delegates], name, label + ': native method')
  assert.equal(requests.length, received, label + ': receiver untouched')
  assert.equal(observer.failures.length, failures + 1, label + ': one host failure')
  assert.equal(observer.failures[failures], code, label + ': host failure code')
}
async function assertAborted(pending: Promise<ToolResult>, label: string): Promise<void> {
  let result: ToolResult | undefined, thrown: unknown
  try { result = await pending } catch (error) { thrown = error }
  if (result) {
    assert.equal(result.isError, true, label + ': aborted call must fail')
    assert.match(result.error?.message ?? '', /abort|cancel/i, label + ': error')
    return
  }
  assert.match(messageOf(thrown), /abort|cancel/i, label)
}

test('G enforces bound native Web search and fetch', { timeout: 20_000 }, async () => {
  const verify = () => assert.match(execFileSync(process.execPath, ['scripts/provision-next-host.mjs', '--host', 'rc31', '--verify'], { encoding: 'utf8' }), /NEXT-HOST-VERIFIED/)
  verify()
  const envKeys = ['HOME', 'TMPDIR', 'DSH_HOME', 'DSH_AGENTS_HOME'] as const
  const previous = envKeys.map(key => [key, process.env[key]] as const)
  const home = await newHome('web-policy')
  const alpha = join(home, 'alpha'), beta = join(home, 'beta'), plain = join(home, 'plain')
  Object.assign(process.env, { HOME: home, TMPDIR: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents') })
  const observer: WebObserver = { delegates: [], failures: [], searchAvailable: true }
  const requests: string[] = []
  let slowArrived: (() => void) | undefined, slowClosed: (() => void) | undefined
  const sawSlow = new Promise<void>(resolve => { slowArrived = resolve })
  const closedSlow = new Promise<void>(resolve => { slowClosed = resolve })
  const receiver = createServer((req, res) => {
    const path = req.url ?? ''; requests.push(path)
    if (path === '/slow') { res.on('close', () => slowClosed?.()); slowArrived?.(); return }
    res.setHeader('content-type', 'text/plain')
    res.end('received ' + path)
  })
  const ctx = new (load('@deepseek-ai/cordis').Context)() as unknown as HostContext
  const agents: AgentHandle[] = []
  let registration: Registration | undefined
  try {
    await Promise.all([mkdir(alpha), mkdir(beta), mkdir(plain)])
    await listen(receiver)
    const address = receiver.address()
    assert.ok(address && typeof address === 'object')
    const origin = 'http://127.0.0.1:' + address.port
    await installHost(ctx, home, origin, observer)
    const reg = await registerPreset(ctx, 'guard', authorizeWeb)
    registration = reg
    const a = await createManaged(ctx, reg, alpha, ['web_search'])
    const b = await createManaged(ctx, reg, beta, ['web_fetch'])
    const ordinary = await createOrdinary(ctx, plain)
    agents.push(a, b, ordinary)
    assert.deepEqual([reg.owns(a.agent), reg.owns(b.agent), reg.owns(ordinary.agent)], [true, true, false])
    const captured = managedWeb(ctx, a.agent, 'captured managed web')
    const search = await reached(ctx, a.agent, 'web_search', { queries: ['alpha'] }, observer, requests, '/search?q=alpha', 'alpha search')
    assert.equal(payload(search).content, 'received /search?q=alpha')
    const fetched = await reached(ctx, b.agent, 'web_fetch', { url: origin + '/page' }, observer, requests, '/page', 'beta fetch')
    assert.equal(payload(fetched).body?.content, 'received /page')
    await refused(ctx, b.agent, 'web_search', { queries: ['beta'] }, observer, requests, 'beta disabled search')
    await refused(ctx, a.agent, 'web_fetch', { url: origin + '/forbidden' }, observer, requests, 'alpha disabled fetch')
    const plainSearch = await reached(ctx, ordinary.agent, 'web_search', { queries: ['plain'] }, observer, requests, '/search?q=plain', 'ordinary search')
    assert.equal(payload(plainSearch).content, 'received /search?q=plain')
    const plainFetch = await reached(ctx, ordinary.agent, 'web_fetch', { url: origin + '/plain' }, observer, requests, '/plain', 'ordinary fetch')
    assert.equal(payload(plainFetch).body?.content, 'received /plain')
    const nativeSearch = ctx.tools.get('web_search', a.agent)
    assert.ok(nativeSearch && typeof nativeSearch === 'object', 'native web_search definition unavailable')
    let shadowCalls = 0
    const removeShadow = registerAgentTool(a.agent, { ...(nativeSearch as Record<string, unknown>), execute() { shadowCalls += 1; throw new Error('shadow executed') } })
    try {
      await refused(ctx, a.agent, 'web_search', { queries: ['shadow'] }, observer, requests, 'late-bound same-name replacement')
    } finally { await removeShadow() }
    assert.equal(shadowCalls, 0, 'late-bound replacement must not execute')
    observer.searchAvailable = false
    await hostFailure(ctx, a.agent, 'web_search', { queries: ['unavailable'] }, 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE', observer, requests, 'provider unavailable')
    await hostFailure(ctx, b.agent, 'web_fetch', { url: origin.replace('://', '://fixture@') + '/blocked' }, 'WEB_BLOCKED_URL', observer, requests, 'host destination refusal')
    const abort = new AbortController()
    const pending = callTool(ctx, b.agent, 'web_fetch', { url: origin + '/slow' }, abort.signal)
    try {
      await within(sawSlow, 'slow request')
      assert.equal(observer.delegates[observer.delegates.length - 1], 'web_fetch')
      assert.equal(requests[requests.length - 1], '/slow')
      const delegateCount = observer.delegates.length, requestCount = requests.length
      abort.abort()
      await assertAborted(pending, 'aborted fetch')
      await within(closedSlow, 'aborted socket')
      assert.equal(observer.delegates.length, delegateCount, 'abort must not retry native web')
      assert.equal(requests.length, requestCount, 'abort must not retry request')
    } finally {
      if (!abort.signal.aborted) abort.abort()
      await pending.catch(() => undefined)
    }
    const afterAbort = await reached(ctx, b.agent, 'web_fetch', { url: origin + '/after-abort' }, observer, requests, '/after-abort', 'fetch after abort')
    assert.equal(payload(afterAbort).body?.content, 'received /after-abort')
    {
      // Register before dispatch; the real '/slow' receiver holds the response open until cancellation.
      let disposalArrived: (() => void) | undefined
      let disposalClosed: (() => void) | undefined
      const disposalSawRequest = new Promise<void>(resolve => { disposalArrived = resolve })
      const disposalSawClose = new Promise<void>(resolve => { disposalClosed = resolve })
      receiver.once('request', (_request, response) => {
        disposalArrived?.()
        response.once('close', () => disposalClosed?.())
      })
      const delegateCount = observer.delegates.length
      const requestCount = requests.length
      // This signal has no timeout, so the caller cannot abort the fetch; only disposal can invalidate it.
      const inFlightAbort = new AbortController()
      const inFlight = callTool(ctx, b.agent, 'web_fetch', { url: origin + '/slow' }, inFlightAbort.signal).then(
        result => ({ result }),
        (error: unknown) => ({ error }),
      )
      try {
        await within(disposalSawRequest, 'request before disposal')
        assert.equal(observer.delegates[observer.delegates.length - 1], 'web_fetch')
        assert.equal(requests[requests.length - 1], '/slow')
        assert.equal(inFlightAbort.signal.aborted, false, 'caller abort must not explain invalidation')
        await reg.dispose()
        assert.equal(inFlightAbort.signal.aborted, false, 'disposal must not rely on caller abort')
        const outcome = await within(inFlight, 'disposed in-flight rejection')
        if ('result' in outcome) assert.equal(outcome.result.isError, true, 'disposed in-flight fetch must fail')
        const failure = 'result' in outcome ? outcome.result.error : outcome.error
        assert.match(messageOf(failure), /managed web refused|abort|cancel/i, 'disposed in-flight fetch error')
        await within(disposalSawClose, 'disposed in-flight socket')
        assert.equal(observer.delegates.length, delegateCount + 1, 'dispose must not retry native web')
        assert.equal(requests.length, requestCount + 1, 'dispose must not retry receiver request')
      } finally {
        if (!inFlightAbort.signal.aborted) inFlightAbort.abort()
        await inFlight
      }
    }
    assert.deepEqual([reg.owns(a.agent), reg.owns(b.agent)], [false, false])
    assert.deepEqual([await Promise.resolve(captured.searchReady()), await Promise.resolve(captured.fetchReady())], [false, false])
    const delegateCountAfter = observer.delegates.length, requestCountAfter = requests.length
    await assert.rejects(async () => { captured.search({ queries: ['stale'] }) }, /managed web refused/)
    await assert.rejects(async () => { captured.fetch({ url: origin + '/stale' }) }, /managed web refused/)
    assert.deepEqual([observer.delegates.length, requests.length], [delegateCountAfter, requestCountAfter])
    await refused(ctx, a.agent, 'web_search', { queries: ['revoked'] }, observer, requests, 'revoked agent search')
    await refused(ctx, b.agent, 'web_fetch', { url: origin + '/revoked' }, observer, requests, 'revoked agent fetch')
    const plainAgain = await reached(ctx, ordinary.agent, 'web_fetch', { url: origin + '/plain-again' }, observer, requests, '/plain-again', 'ordinary after revoke')
    assert.equal(payload(plainAgain).body?.content, 'received /plain-again')
  } finally {
    await Promise.allSettled(agents.map(agent => agent.dispose()))
    receiver.closeAllConnections()
    try { await registration?.dispose() } finally {
      try { await ctx.fiber.dispose() } finally {
        try {
          if (receiver.listening) await receiver[Symbol.asyncDispose]()
        } finally {
          for (const [key, value] of previous) {
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
          }
          try { verify() } finally { await rm(await requireHome(home), { recursive: true }) }
        }
      }
    }
  }
})
