// Linux integration. Run next to a built runtime's dist/packages tree with
// the pinned, public DSH packages installed (including dsh-subprocess-local).
import process from 'node:process'
import console from 'node:console'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SandboxPolicyService from '@deepseek-ai/dsh-sandbox-policy'
import { Context } from '@deepseek-ai/cordis'
import LocalSandboxProvider from '@deepseek-ai/dsh-sandbox-local'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import { apply } from '@deepseek-ai/dsh-tool-bash-persistent'
import { createShellTaskRegistry } from './packages/runtime/team-services/src/shell-task.js'
import { createInvocationBinder } from './packages/runtime/member-io-policy/src/invocation.js'
import { resolveAskClassOnCompiledLane } from './packages/runtime/member-io-policy/src/approval-takeover.js'
import { bindToolExecution, runWithToolExecution } from './packages/runtime/team-services/src/tool-execution.js'
import { observeTerminalPermissions, rotateMemberTerminals } from './packages/runtime/team-services/src/pty-lifecycle.js'
import { createGovernedPtyTerminalFace } from './packages/runtime/team-services/src/terminal-pty.js'

const lane = (...allow) => ({ mode: 'restricted', allow, deny: [], ask: [] })
for (const sandboxBackend of ['landlock', 'bwrap']) {
  const tmp = mkdtempSync('/tmp/dsh-pty-')
  const ws = tmp + '/work'
  mkdirSync(ws)
  writeFileSync(ws + '/public', 'READ_MARK\n')
  writeFileSync(tmp + '/secret', 'FORBIDDEN_MARK\n')
  const root = new Context()
  await root.plugin(LocalSubprocessRuntime)
  await root.plugin(LocalSandboxProvider, { runnerCommand: [], runnerFailureSignatures: [], probeTimeoutMs: 5000 })
  const noop = () => () => {}
  const session = { id: 's', header: { cwd: ws }, seq: 0, inheritedEventCount: 0, snapshotEvents: () => [] }
  const agent = { id: 's', session, ctx: { effect: noop, on: noop } }
  root.provide('agents', { get: id => id === agent.id ? agent : undefined })
  const scope = root.isolate('terminals', Symbol('linux-test'))
  const backendType = 'governed-shell-test'
  const effective = { memberIdentity: 'm', read: lane(ws), write: lane(ws), network: { access: 'deny' } }
  effective.read.ask = [tmp + '/secret']
  effective.write.ask = [tmp + '/output']
  writeFileSync(tmp + '/output', '')
  const ceiling = { ...effective, templateId: 'role', instanceGeneration: 1, revision: 'r' }
  const bashLane = { ...effective, toolBindingIdentity: 'native/bash', invocationId: 'startup', policyRevision: 'r' }
  const toolPolicies = { ceiling, instanceGeneration: 1, perTool: { bash: bashLane } }
  const binding = {
    ...ceiling, owner: 'team', agentId: 'm', instanceId: 'm', sessionId: 's', policyGeneration: 'r',
    network: 'deny', perTool: { bash: { ...bashLane, network: 'deny' } },
  }
  const binder = createInvocationBinder()
  let sequence = 0
  const invoke = (name, body) => runWithToolExecution(
    bindToolExecution(binder, binding, name, 'call-' + ++sequence, name === 'bash', () => binding), body)
  const base = { mode: process.argv.includes('--host-fence') ? 'workspace-write' : 'danger-full-access', workspaceRoot: tmp }
  const sessionPolicy = process.argv.includes('--session-policy')
  await root.plugin(SessionProjection)
  await root.plugin(SandboxPolicyService, sessionPolicy ? { ...base, mode: 'workspace-write' } : base)
  const face = createGovernedPtyTerminalFace({
    memberIdentity: 'm', memberSessionId: 's', policyRevision: 'r',
    processAuthority: { authorization: 'allow', executionBoundary: 'confined-subprocess' },
    program: '/bin/bash', backendType, sandboxBackend, effective, toolPolicies,
    sandboxPolicy: sessionPolicy ? root.get('sandboxPolicy') : { defaultMode: base.mode, workspaceRoot: ws, resolve: () => base },
    baseSubprocess: root.get('subprocess'), sandboxProvider: () => root.get('sandbox'),
  })
  const fiber = await scope.plugin(face, {})
  const terminals = scope.get('terminals')
  let bash
  apply({ terminals, tools: { register(def) { bash = def } }, effect: noop }, { backendType, timeoutMs: 6000 })
  const run = command => invoke('bash', () => bash.execute({ command }, { agent, signal: new globalThis.AbortController().signal }))
  const registry = createShellTaskRegistry({
    memberIdentity: 'm', memberSessionId: 's', policyRevision: 'r', backendType, terminals, owner: agent,
    approve: ask => resolveAskClassOnCompiledLane({ ...ask, consumingToolName: 'team_shell_ask' }),
  })
  const used = new Set()
  const ask = async (command, locator, access) => {
    const start = () => invoke('team_shell_ask', () => registry.run({
      toolName: 'bash', payload: { command }, scope: { access, locator }, reason: 'test', lane: bashLane,
      controlScope: { rootSessionId: 'root', targetInstanceId: 'm', actionName: 'team.action.execute',
        toolName: 'team_shell_ask', correlation: access },
      authority: async ({ correlation }) => {
        if (used.has(correlation)) return { allowed: false, reason: 'allow-consumed' }
        used.add(correlation)
        return { allowed: true, requestId: correlation, decisionSequence: 1 }
      },
    }))
    const task = await start()
    assert.ok(task.ok, JSON.stringify(task))
    assert.equal((await start()).ok, false)
    for (let i = 0; i < 400 && registry.list().find(row => row.taskId === task.taskId).status === 'running'; i++) {
      await pause(50)
    }
    const result = registry.read(task.taskId)
    assert.equal(result.status, 'completed', JSON.stringify(result))
    assert.equal(terminals.listTaskSessions().length, 0)
    return result.text
  }
  try {
    const stranger = { ...agent }
    await assert.rejects(invoke('bash', () => terminals.spawn(stranger, { type: 'shell' })), /PTY_BACKEND_UNAVAILABLE/)
    await assert.rejects(invoke('bash', () => bash.execute({ command: 'echo SHOULD-NOT-RUN' }, {
      agent: stranger, signal: new globalThis.AbortController().signal,
    })), /OWNER_NOT_LIVE|not the registered PTY owner/)
    assert.equal(terminals.list(agent).length, 0)
    await terminals.startResident(agent)
    const first = terminals.list(agent)[0].sessionId
    const out = await run('export STATE=retained; cat public; cat ../secret; echo ok > result')
    assert.match(out, /READ_MARK/)
    assert.doesNotMatch(out, /FORBIDDEN_MARK/)
    assert.ok(existsSync(ws + '/result'))
    assert.match(await run('echo "$STATE"'), /retained/)
    assert.equal(terminals.list(agent)[0].sessionId, first)
    // A session's host workspace excludes both sibling grants. The wider fixture tests approved access.
    if (!sessionPolicy) {
      assert.match(await ask('cat secret', tmp + '/secret', 'read'), /FORBIDDEN_MARK/)
      await ask('echo scoped > output; echo denied > sibling || true', tmp + '/output', 'write')
      assert.equal(existsSync(tmp + '/sibling'), false)
      assert.equal(readFileSync(tmp + '/output', 'utf8').trim(), 'scoped')
    }
    assert.doesNotMatch(await run('cat ../secret'), /FORBIDDEN_MARK/)
    await run("setsid /bin/sh -c 'echo started > active; while [ ! -e trigger ]; do sleep 0.05; done; sleep 1; echo stale > detached' &")
    for (let i = 0; i < 40 && !existsSync(ws + '/active'); i++) await pause(50)
    assert.ok(existsSync(ws + '/active'))
    const store = {}
    const identity = { teamSessionId: 'root', memberInstanceId: 'm' }
    const detach = observeTerminalPermissions(store, identity,
      () => terminals.rotate(agent, async () => ({ ...effective, write: lane() })))
    // Start the clock only after Bash returned and the detached job is live.
    writeFileSync(ws + '/trigger', '')
    await rotateMemberTerminals(store, identity)
    detach()
    await assert.rejects(invoke('bash', async () => terminals.startSend(agent, first, { text: 'true', submit: true })), /retired/)
    await assert.rejects(run('true'), /retired/) // native cache discards the retired id on first use
    assert.doesNotMatch(await run('echo "$STATE"; echo bad > stale'), /retained/)
    assert.ok(!existsSync(ws + '/stale'))
    await pause(1300)
    assert.ok(!existsSync(ws + '/detached'), 'a detached command survived revocation')
    console.log(sandboxBackend, sessionPolicy ? 'host workspace mount and rotation passed' : 'native persistent Bash, task isolation and rotation passed')
  } finally {
    await registry.disposeAll()
    await terminals.disposeAll()
    await fiber.dispose()
    rmSync(tmp, { recursive: true, force: true })
  }
}
