// A baseline observation, never a product acceptance test. No model, HTTP or PTY starts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setTimeout as pause } from 'node:timers/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const base = '6280d6762b8ba4d96e1cb57d7e0bc3cf73e0589f'
const dist = 'packages/runtime/dist/packages/runtime'
execFileSync('git', ['diff', '--exit-code', '--quiet', base, '--', 'packages', 'package.json', 'pnpm-lock.yaml'])
const root = resolve(dist)
const load = file => import(pathToFileURL(resolve(root, file)).href)
const { markMemberAdmissionClosed, clearMemberAdmissionClosed } = await load('lifecycle/admission-state.js')
const { createMemberFsGuard } = await load('team-services/src/fs.js')
const { createMemberSubprocessGuard } = await load('team-services/src/subprocess.js')
const { createWebNetworkGuard, WEB_FETCH_GUARD_METHOD } = await load('team-services/src/web.js')
const { createShellTaskHub } = await load('team-services/src/shell-task-hub.js')
const { resolveAskClassOnCompiledLane } = await load('member-io-policy/src/approval-takeover.js')
const { createShellTaskRegistry } = await load('team-services/src/shell-task.js')
const rules = { mode: 'restricted', allow: [root], deny: [], ask: [] }
const policy = {
  memberIdentity: 'm', templateId: 'worker', revision: 'r', instanceGeneration: 1,
  read: rules, write: rules, network: { access: 'allow' },
}
const checks = [
  [createMemberFsGuard(policy), 'readText', root],
  [createMemberSubprocessGuard(policy), 'spawn', root],
  [createWebNetworkGuard(policy, {}), WEB_FETCH_GUARD_METHOD, 'https://example.org/'],
]
for (const step of ['open', 'closed', 'reopened']) {
  if (step === 'closed') markMemberAdmissionClosed({ childSessionId: 's', rootSessionId: 'r', instanceId: 'm' })
  if (step === 'reopened') clearMemberAdmissionClosed('s')
  const observed = []
  for (const [guard, op, resource] of checks) {
    try { await guard(op, resource); observed.push('allowed') }
    catch (error) { observed.push(error.code ?? error.name) }
  }
  console.log(step, ...observed)
  assert.deepEqual(observed, [step === 'closed' ? 'LIFECYCLE_ADMISSION_CLOSED' : 'allowed', 'allowed', 'allowed'])
}
const hub = createShellTaskHub()
hub.attach({ memberIdentity: 'm', lane: policy, authority: {}, registry: { run: async x => x.controlScope } })
for (const toolName of [undefined, 'bash', 'team_shell_ask']) {
  const result = await hub.run({
    rootSessionId: 'r', memberInstanceId: 'm', correlation: 'req', toolName: 'bash',
    approvalScope: { actionName: 'execute', operationFingerprint: 'fp', ...(toolName ? { toolName } : {}) },
  })
  console.log('approval', toolName ?? 'absent', result.toolName)
  assert.equal(result.toolName, toolName ?? 'bash')
}
const lane = {
  memberIdentity: 'm', toolBindingIdentity: 'dsh.fs/bash', invocationId: 'i', policyRevision: 'r',
  read: { ...rules, allow: [], ask: [root] }, write: { ...rules, allow: [] }, network: { access: 'deny' },
}
for (const which of ['unconfirmedExit', 'earlyExit', 'badWorkdir', 'processAskPrecheck']) {
  let grants = 0, spawns = 0, echo = ''
  const registry = createShellTaskRegistry({
    memberIdentity: 'm', memberSessionId: 's', policyRevision: 'r', owner: {}, backendType: 'test-shell',
    terminals: {
      ...(which === 'processAskPrecheck' ? { taskPolicy() {
        throw Object.assign(new Error('no process receipt'), { code: 'PTY_PROCESS_RECEIPT_REFUSED' })
      } } : {}),
      async spawnTaskDomain(owner, req) {
        spawns++
        return { sessionId: 'test', mode: 'workspace-write', writeRoot: req.cwd }
      },
      startSend(owner, id, req) {
        echo = req.text
        return { done: Promise.resolve({ sessionStatus: { kind: 'exited', exitCode: 1 } }), cancel() {} }
      },
      read() { return { text: echo + '\nhello user\n', truncated: false } },
      async killTask() { return which === 'earlyExit' ? true : undefined }, async kill() {}, async signal() { return { delivered: true } }, list() { return [] },
    },
    approve: async input => resolveAskClassOnCompiledLane({ ...input, consumingToolName: 'team_shell_ask' }),
  })
  try {
    const result = await registry.run({
      toolName: 'bash', payload: { command: 'exit 1', ...(which === 'badWorkdir' ? { workdir: '/other' } : {}) },
      scope: { access: 'read', locator: root }, reason: 'mock', lane,
      authority: async () => { grants++; return { allowed: true, requestId: 'req', decisionSequence: 1 } },
      controlScope: { rootSessionId: 'r', targetInstanceId: 'm', correlation: 'c', actionName: 'execute', toolName: 'team_shell_ask' },
    })
    if (which === 'earlyExit' || which === 'unconfirmedExit') {
      assert.equal(result.ok, true)
      let view
      for (let attempt = 0; attempt < 100; attempt++) {
        view = registry.read(result.taskId)
        if (view.status === 'failed' || registry.list()[0]?.cleanupError) break
        await pause(10)
      }
      if (which === 'unconfirmedExit') {
        assert.equal(view.status, 'running')
        assert.equal(registry.list()[0]?.cleanupError, 'terminal cleanup unconfirmed')
        console.log(which, 'cleanup unconfirmed')
      } else {
        assert.equal(view.status, 'failed')
        assert.match(view.text, /__DSH_TEAM_SHELL_TASK/)
        console.log(which, 'wrapper visible')
      }
    } else {
      assert.equal(result.ok, false)
      assert.equal(spawns, 0)
      assert.equal(grants, which === 'badWorkdir' ? 1 : 0)
      if (which === 'badWorkdir') assert.equal(result.code, 'SHELL_TASK_LOCATOR_UNBOUND')
      console.log(which, grants, spawns, result.code)
    }
  } finally { await registry.disposeAll() }
}
