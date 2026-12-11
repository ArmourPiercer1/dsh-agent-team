/**
 * The shell-task HUB — the per-member address book (2026-12-11).
 *
 * WHY IT IS TESTED SEPARATELY. The hub is the ONLY thing that joins the
 * model-visible team tool (created once on the root) to a Member's governed
 * shell (created per agent scope). Its law is small and absolute:
 *
 *  1. a Member with no attached entry is refused typed — the hub NEVER borrows
 *     another Member's lane and never defaults;
 *  2. the lane handed to the registry is the ATTACHED compiled lane, and the
 *     approval scope names the SAME Member (never the caller's neighbour);
 *  3. no attached authority ⇒ `SHELL_TASK_APPROVAL_UNWIRED`; the hub approves
 *     nothing itself;
 *  4. every registry refusal travels as a closed result, not an exception;
 *  5. a resume re-attach REPLACES the entry for that instance, and the stale
 *     detach does not remove the new one;
 *  6. the live runtime Agent is bound per Member through the hub (the registry
 *     is created at install time, the Agent only exists afterwards), and an
 *     unbound Member or a missing Agent is a typed refusal, not a silent no-op.
 */
import { describe, expect, it } from 'vitest'

import { createShellTaskHub } from '../team-services/src/shell-task-hub.js'
import type { ShellTaskRegistry, ShellTaskRunRequest, ShellTaskRunResult } from '../team-services/src/shell-task.js'
import type { EffectiveIoPolicy } from '../member-io-policy/src/types.js'
import type { AskApprovalAuthority } from '../member-io-policy/src/approval-takeover.js'

const MEMBER = 'inst-mem1'
const OTHER = 'inst-mem2'
const ROOT = 'team-root'

function lane(memberIdentity: string): EffectiveIoPolicy {
  return {
    memberIdentity,
    toolBindingIdentity: `${memberIdentity}.dsh.subprocess/bash`,
    invocationId: 'inv-1',
    policyRevision: 'rev-1',
    read: { mode: 'all', allow: [], ask: [], deny: [] },
    write: { mode: 'all', allow: [], ask: [], deny: [] },
    network: { access: 'allow' },
  }
}

interface FakeRegistry extends ShellTaskRegistry {
  readonly seen: ShellTaskRunRequest[]
  readonly ops: string[]
  readonly bound: unknown[]
}

function fakeRegistry(): FakeRegistry {
  const seen: ShellTaskRunRequest[] = []
  const ops: string[] = []
  const bound: unknown[] = []
  return {
    seen,
    ops,
    bound,
    async run(request): Promise<ShellTaskRunResult> {
      seen.push(request)
      ops.push('run')
      return {
        ok: true,
        taskId: 'shell-task-1',
        sessionId: 'session-task-1',
        status: 'running',
        cwd: request.scope.locator,
        writeRoot: request.scope.locator,
        mode: 'workspace-write',
      }
    },
    list() {
      ops.push('list')
      return []
    },
    read(taskId) {
      ops.push('read')
      return { text: '', truncated: false, status: 'running', taskId }
    },
    async kill() {
      ops.push('kill')
      return true
    },
    async disposeAll() {},
    bindOwner(owner) {
      bound.push(owner)
    },
    taskSessions() {
      return []
    },
  }
}

const authority: AskApprovalAuthority = async () => ({ allowed: true, requestId: 'req-1', decisionSequence: 1 })

const runInput = {
  memberInstanceId: MEMBER,
  toolName: 'bash',
  payload: { command: 'printf hi' },
  scope: { locator: '/tmp/granted', access: 'write' as const },
  reason: 'why',
  rootSessionId: ROOT,
  correlation: 'ask-1',
}

describe('shell-task hub — the per-member address book', () => {
  it('refuses an unattached Member typed (never borrows a lane)', async () => {
    const hub = createShellTaskHub()
    const result = await hub.run({ ...runInput, memberInstanceId: OTHER })
    expect(result).toMatchObject({ ok: false, code: 'SHELL_TASK_HUB_UNBOUND' })
    await expect(hub.list(OTHER)).rejects.toThrow(/SHELL_TASK_HUB_UNBOUND/u)
    expect(hub.members()).toEqual([])
  })

  it('refuses a run when no approval authority is attached', async () => {
    const hub = createShellTaskHub()
    const registry = fakeRegistry()
    hub.attach({ memberIdentity: MEMBER, lane: lane(MEMBER), registry })
    const result = await hub.run(runInput)
    expect(result).toMatchObject({ ok: false, code: 'SHELL_TASK_APPROVAL_UNWIRED' })
    expect(registry.seen).toHaveLength(0)
  })

  it('refuses a run without a correlation or a root (no anonymous allow)', async () => {
    const hub = createShellTaskHub()
    hub.attach({ memberIdentity: MEMBER, lane: lane(MEMBER), registry: fakeRegistry(), authority })
    expect(await hub.run({ ...runInput, correlation: ' ' })).toMatchObject({ ok: false, code: 'SHELL_TASK_APPROVAL_UNWIRED' })
    expect(await hub.run({ ...runInput, rootSessionId: '' })).toMatchObject({ ok: false, code: 'SHELL_TASK_APPROVAL_UNWIRED' })
  })

  it('forwards the ATTACHED lane, the Member-scoped Control scope and the authority', async () => {
    const hub = createShellTaskHub()
    const registry = fakeRegistry()
    const attached = lane(MEMBER)
    hub.attach({ memberIdentity: MEMBER, lane: attached, registry, authority })
    const result = await hub.run(runInput)
    expect(result).toMatchObject({ ok: true, taskId: 'shell-task-1' })
    const request = registry.seen[0]
    expect(request?.lane).toBe(attached)
    expect(request?.authority).toBe(authority)
    expect(request?.controlScope).toMatchObject({
      rootSessionId: ROOT,
      targetInstanceId: MEMBER,
      actionName: 'shell-task',
      correlation: 'ask-1',
    })
    // The scope names the CLOSED shell-class tool; the compiled lane owns the binding.
    expect(request?.controlScope.toolName).toBe('bash')
    expect(request?.payload).toEqual({ command: 'printf hi' })
  })

  it('copies the DURABLE request identity verbatim when the caller resolved it', async () => {
    // The live failure this pins (2026-12-11): the guard matches a request by
    // root + subject + actionName + toolName + correlation, so the scope the hub
    // synthesizes from defaults could never name the row the Leader allowed.
    const hub = createShellTaskHub()
    const registry = fakeRegistry()
    hub.attach({ memberIdentity: MEMBER, lane: lane(MEMBER), registry, authority })
    const result = await hub.run({
      ...runInput,
      approvalScope: {
        actionName: 'write-once-browser-target',
        toolName: 'team_shell_task',
        operationFingerprint: 'sha256:feed',
      },
    })
    expect(result).toMatchObject({ ok: true, taskId: 'shell-task-1' })
    expect(registry.seen[0]?.controlScope).toEqual({
      rootSessionId: ROOT,
      targetInstanceId: MEMBER,
      actionName: 'write-once-browser-target',
      toolName: 'team_shell_task',
      correlation: 'ask-1',
      operationFingerprint: 'sha256:feed',
    })
  })

  it('returns registry refusals as closed results, not exceptions', async () => {
    const hub = createShellTaskHub()
    const registry: ShellTaskRegistry = {
      ...fakeRegistry(),
      async run() {
        throw Object.assign(new Error('nope'), { code: 'SHELL_TASK_SPAWN_REFUSED' })
      },
    }
    hub.attach({ memberIdentity: MEMBER, lane: lane(MEMBER), registry, authority })
    expect(await hub.run(runInput)).toMatchObject({ ok: false, code: 'SHELL_TASK_SPAWN_REFUSED' })
    const bare = createShellTaskHub()
    bare.attach({
      memberIdentity: MEMBER,
      lane: lane(MEMBER),
      registry: { ...fakeRegistry(), async run() { throw new Error('plain') } } as ShellTaskRegistry,
      authority,
    })
    expect(await bare.run(runInput)).toMatchObject({ ok: false, code: 'SHELL_TASK_UNKNOWN' })
  })

  it('routes list/read/kill to the addressed Member only', async () => {
    const hub = createShellTaskHub()
    const registry = fakeRegistry()
    hub.attach({ memberIdentity: MEMBER, lane: lane(MEMBER), registry, authority })
    expect(await hub.list(MEMBER)).toEqual([])
    expect(await hub.read(MEMBER, 'shell-task-1')).toMatchObject({ taskId: 'shell-task-1' })
    expect(await hub.kill(MEMBER, 'shell-task-1', 'stuck')).toBe(true)
    expect(registry.ops).toEqual(['list', 'read', 'kill'])
  })

  it('binds the live runtime Agent per Member, and refuses an unbound Member typed', () => {
    const hub = createShellTaskHub()
    const registry = fakeRegistry()
    hub.attach({ memberIdentity: MEMBER, lane: lane(MEMBER), registry, authority })
    const agent = { id: 'runtime-agent' }
    hub.bindOwner(MEMBER, agent)
    expect(registry.bound).toEqual([agent])
    // A neighbour is never bound, and a missing Agent is never "bound to undefined".
    expect(() => hub.bindOwner(OTHER, agent)).toThrow(/SHELL_TASK_HUB_UNBOUND/u)
    expect(() => hub.bindOwner(MEMBER, undefined)).toThrow(/runtime Agent/u)
    expect(registry.bound).toEqual([agent])
  })

  it('refuses an attach whose lane belongs to another Member', () => {
    const hub = createShellTaskHub()
    expect(() => hub.attach({ memberIdentity: MEMBER, lane: lane(OTHER), registry: fakeRegistry() })).toThrow(/not 'inst-mem1'/u)
  })

  it('replaces the entry on a resume re-attach, and the stale detach keeps the new one', async () => {
    const hub = createShellTaskHub()
    const first = fakeRegistry()
    const second = fakeRegistry()
    const detachFirst = hub.attach({ memberIdentity: MEMBER, lane: lane(MEMBER), registry: first, authority })
    const detachSecond = hub.attach({ memberIdentity: MEMBER, lane: lane(MEMBER), registry: second, authority })
    expect(hub.members()).toEqual([MEMBER])
    detachFirst()
    expect(hub.members()).toEqual([MEMBER])
    await hub.run(runInput)
    expect(first.seen).toHaveLength(0)
    expect(second.seen).toHaveLength(1)
    detachSecond()
    expect(hub.members()).toEqual([])
  })
})
