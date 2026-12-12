import { fileURLToPath, URL } from 'node:url'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createScope } from '@deepseek-ai/dsh-scope'
import { ToolRuntime, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { hostSystemPromptPlugin } from '../../../tests/world-factory/lib/a5sf-fs-contract-world.mjs'
import { dispatchGovernedToolCall, mountHostToolExecutor } from '../src/plugin/vnext/tool-executor-mount.mjs'
import { currentToolName, currentToolPolicy } from '../team-services/src/tool-execution.js'
import { installAdmissionPoint } from '../src/plugin/vnext/admission-port.mjs'
import { bindingFromCompiledMember } from '../src/plugin/vnext/centre-install.mjs'
import { createInvocationBinder } from '../member-io-policy/src/invocation.js'
import type { EffectiveIoPolicy, MemberPolicy, PathRuleSet } from '../member-io-policy/src/types.js'
import { createMemberFsGuard } from '../team-services/src/fs.js'
import { createConfinedSubprocessClass } from '../team-services/src/subprocess.js'
import type { SpawnRequest } from '../sandbox-provider/provider.js'

const workspace = resolve(fileURLToPath(new URL('..', import.meta.url)))
const docs = resolve(workspace, 'src')
const common = resolve(workspace, 'test')
const read = (...allow: string[]): PathRuleSet => ({ mode: 'restricted', allow, ask: [], deny: [] })
const identity = { teamId: 'team', memberInstanceId: 'worker', templateId: 'role', instanceGeneration: 1 }
const ceiling: MemberPolicy = {
  memberIdentity: identity.memberInstanceId, templateId: identity.templateId, instanceGeneration: 1,
  revision: 'rev1', read: read(workspace), write: read(workspace), network: { access: 'allow' },
}
const tool = (name: string, root: string): EffectiveIoPolicy => ({
  memberIdentity: ceiling.memberIdentity, toolBindingIdentity: 'native/' + name,
  policyRevision: ceiling.revision, invocationId: 'static', read: read(root), write: read(), network: ceiling.network,
})
const perTool = {
  grep: tool('grep', workspace), glob: tool('glob', common), bash: tool('bash', common),
  write: { ...tool('write', workspace), write: { ...read(common), ask: [docs] } },
}
const policies = { instanceGeneration: 1, ceiling, perTool }
type Dispatch = { callId: string; name: string; arguments: Record<string, string> }
type Listener = (exec: Dispatch, next: () => Promise<unknown>) => Promise<unknown>

function fixture() {
  const binder = createInvocationBinder()
  const binding = bindingFromCompiledMember({
    agentId: 'worker', sessionId: 'session', owner: 'team', instanceId: 'worker', member: { identity, policy: ceiling },
    bindings: Object.entries(perTool).map(([toolName, effective]) => ({
      toolName, effective, toolBindingIdentity: effective.toolBindingIdentity, authorization: 'allow',
      execution: { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' },
    })),
    executors: { 'confined-subprocess': 'ready' },
  })
  const state = { binding }
  let guard!: (exec: unknown) => unknown
  const hooks = new Map<string, Listener>()
  const dispose = installAdmissionPoint({
    ctx: {
      get() { return { guard(fn: typeof guard) { guard = fn; return () => {} } } },
      on(event, fn) { hooks.set(event, fn as Listener); return () => hooks.delete(event) },
    },
    approvals: { async request() { return { ok: true, approval: { approvalId: 'one-shot' } } } },
    resolveBinding: () => state.binding, record() {}, grants: { binder, memberOf: () => identity },
  })
  async function admit(exec: Dispatch) {
    expect(await hooks.get('tools/pre-execute')!(exec, async () => ({ kind: 'allow' }))).toEqual({ kind: 'allow' })
    expect(guard(exec)).toBeUndefined()
    expect(guard(exec)).toBeUndefined()
  }
  const execute = hooks.get('tools/execute')!
  let sequence = 0
  async function run(name: string, next: () => Promise<unknown>) {
    const exec = { callId: 'call-' + ++sequence, name, arguments: { path: common } }
    await admit(exec)
    return execute(exec, next)
  }
  const fs = createMemberFsGuard(ceiling, undefined, { binder }, policies)
  return { run, execute, admit, fs, binder, dispose, state }
}

it('checks indirect FS reads on the admitted tool and restores the outer scope after nested and concurrent calls', async () => {
  const { run, fs } = fixture()
  const denied = async () => {
    await expect(fs('readText', docs)).rejects.toMatchObject({ code: 'IO_READ_DENIED' })
    await fs('readText', common)
  }
  await Promise.all([
    run('grep', async () => {
      await fs('readText', docs)
      await run('glob', denied)
      await fs('readText', docs)
    }),
    run('glob', denied),
    run('bash', denied),
    run('read', () => fs('readText', docs)),
  ])
})

it('refuses missing, substituted, replayed, detached and expired executions', async () => {
  const { fs, admit, execute } = fixture()
  const readDocs = () => fs('readText', docs)
  const invalid = { code: 'IO_POLICY_UNSUPPORTED' }
  await expect(readDocs()).rejects.toMatchObject(invalid)
  const exec = { callId: 'real', name: 'grep', arguments: { path: docs } }
  await admit(exec)
  await expect(execute({ ...exec }, readDocs)).rejects.toMatchObject(invalid)
  let later!: Promise<void>
  await execute(exec, async () => {
    await readDocs()
    later = new Promise<void>(resolve => setTimeout(resolve, 0)).then(readDocs)
  })
  await expect(later).rejects.toMatchObject(invalid)
  await expect(execute(exec, readDocs)).rejects.toMatchObject(invalid)
})

it.each(['member', 'policy', 'generation', 'revoke', 'dispose'])('rechecks %s before the next operation', async change => {
  const { fs, run, state, binder, dispose } = fixture()
  await run('grep', async () => {
    await fs('readText', docs)
    if (change === 'member') state.binding = { ...state.binding, instanceId: 'other' }
    if (change === 'policy') state.binding = { ...state.binding, policyGeneration: 'rev2' }
    if (change === 'generation') state.binding = { ...state.binding, instanceGeneration: 2 }
    if (change === 'revoke') binder.revoke('worker')
    if (change === 'dispose') dispose()
    await expect(fs('readText', docs)).rejects.toMatchObject({ code: 'IO_POLICY_UNSUPPORTED' })
  })
})

it('applies the caller’s OS profile to the same rg argv and refuses glob before any provider call', async () => {
  const { run } = fixture()
  const requests: SpawnRequest[] = []
  const Service = createConfinedSubprocessClass(class {}, {
    effective: perTool.bash, toolPolicies: policies, bindingId: 'native/bash', sandboxBackend: 'bwrap',
    provider: { async spawnStreaming(request) { requests.push(request); throw new Error('provider boundary') } },
  })
  const child = new Service({}) as { spawn(spec: unknown): { done: Promise<unknown> } }
  const search = () => child.spawn({
    argv: [resolve(workspace, '..', 'rg'), '--no-config', '--json', '--regexp=marker', '--', docs],
    cwd: workspace, stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' }, graceMs: 50,
  }).done
  await run('glob', () => expect(search()).rejects.toMatchObject({ code: 'IO_READ_DENIED' }))
  expect(requests).toHaveLength(0)
  await run('grep', () => expect(search()).rejects.toThrow('provider boundary'))
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ bindingId: 'native/grep', sandboxBackend: 'bwrap' })
  expect(requests[0]?.allowPaths?.map(item => item.path)).toContain(workspace)
})

it('allows the approved write once and never lends the receipt to a nested ordinary write', async () => {
  const { fs, run, admit, execute } = fixture()
  const file = resolve(docs, 'approved.txt')
  const exec = { callId: 'approved', name: 'write', arguments: { file_path: file, content: 'one' } }
  const write = () => fs('writeText', file, undefined, { content: 'one' })
  await admit(exec)
  await execute(exec, async () => {
    await run('write', () => expect(write()).rejects.toMatchObject({ code: 'IO_ASK_RECEIPT_REFUSED' }))
    await write()
    await expect(write()).rejects.toMatchObject({ code: 'IO_ASK_RECEIPT_REFUSED' })
  })
})

it('carries independent tool bindings through the public host execution waterfall', async () => {
  const root = new Context()
  const prompt = await hostSystemPromptPlugin(resolve(workspace, '../..'))
  await root.plugin(prompt as Parameters<typeof root.plugin>[0], {})
  await root.plugin(ToolRuntime)
  const tools = root.get('tools') as object
  const executor = await mountHostToolExecutor({ scope: root, tools })
  const agent = { session: { header: {} } }
  const { ctx } = createScope(root, agent)
  const { state, fs } = fixture()
  const dispose = installAdmissionPoint({
    ctx: ctx as never, resolveBinding: () => state.binding, record() {},
  })
  try {
    const results = new Map<string, string>()
    const scoped = ctx.get('tools') as { register(definition: ToolDefinition): void }
    for (const name of ['grep', 'glob']) {
      scoped.register({
        name, description: 'Probe the provider within the host dispatch',
        parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
        output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value as string }] },
        async execute() {
          await fs('readText', common)
          const selected = currentToolPolicy(policies)
          results.set(selected.invocationId, selected.toolBindingIdentity)
          await fs('readText', docs)
          return 'ok'
        },
      })
    }
    const [allowed, refused] = await Promise.all(['grep', 'glob'].map(name => dispatchGovernedToolCall(tools, {
      callId: 'host-' + name, name, arguments: { path: common }, agent, signal: new AbortController().signal,
    })))
    expect(results).toEqual(new Map([['host-grep', 'native/grep'], ['host-glob', 'native/glob']]))
    expect(allowed?.isError).toBe(false)
    expect(refused?.isError).toBe(true)
  } finally {
    dispose()
    await executor.dispose?.()
  }
})

it('tracks team_shell_ask only as the caller of the isolated task and never as an I/O grant', async () => {
  const { run, fs } = fixture()
  await run('team_shell_ask', async () => {
    expect(currentToolName(policies)).toBe('team_shell_ask')
    expect(currentToolName({ ...policies, instanceGeneration: 2 })).toBeUndefined()
    await expect(fs('readText', common)).rejects.toMatchObject({ code: 'IO_POLICY_UNSUPPORTED' })
    expect(() => currentToolPolicy(policies)).toThrowError(expect.objectContaining({ code: 'IO_POLICY_UNSUPPORTED' }))
  })
  expect(currentToolName()).toBeUndefined()
})

it('never mounts one member’s tool map as the authority for another member’s services', async () => {
  const { run } = fixture()
  const other = { ...ceiling, memberIdentity: 'other' }
  const fs = createMemberFsGuard(other, undefined, undefined, policies)
  const Service = createConfinedSubprocessClass(class {}, {
    effective: { ...perTool.bash, memberIdentity: 'other' }, toolPolicies: policies,
    provider: { async spawnStreaming() { throw new Error('wrong member reached the provider') } },
  })
  const child = new Service({}) as { spawn(spec: unknown): { done: Promise<unknown> } }
  await run('grep', async () => {
    await expect(fs('readText', common)).rejects.toMatchObject({ code: 'IO_POLICY_UNSUPPORTED' })
    await expect((async () => child.spawn({
      argv: [resolve(workspace, '..', 'rg'), '--no-config', '--json', '--regexp=marker', '--', common],
      cwd: workspace, stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' }, graceMs: 50,
    }).done)()).rejects.toMatchObject({ code: 'IO_POLICY_UNSUPPORTED' })
  })
})
