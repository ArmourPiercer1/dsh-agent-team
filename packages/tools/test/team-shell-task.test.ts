/**
 * `team_shell_ask` — the model-visible entry of the one-shot per-call PTY lane
 * (2026-12-11).
 *
 * WHAT THIS SUITE PINS (tool layer only — the registry and the governed PTY
 * face have their own suites):
 *
 *  1. UNWIRED: a host with no `shellTask` port rejects typed
 *     (`TEAM_TOOL_SHELL_TASK_UNWIRED`) with ZERO effect — it never degrades to
 *     an ordinary shell call.
 *  2. NOT A MEMBER: a human / leader caller is rejected typed
 *     (`TEAM_TOOL_SHELL_TASK_NOT_MEMBER`): the task lane is the CALLER's own
 *     governed shell, and nobody else has one.
 *  3. THE CLOSED ARGUMENT SET: `action` is one of run|list|read|kill; `tool` is
 *     the closed set ['bash']; `scope` is `{locator: absolute, access}` and a
 *     relative locator / bad axis is refused before the port is touched.
 *  4. THE REQUEST IS FORWARDED INTACT: the port receives the caller's OWN
 *     instance id, the payload UNCHANGED, the one-shot scope, the reason, the
 *     per-call TeamSession root and a correlation (the call's requestToken by
 *     default, an explicit `approvalCorrelation` when given). The caller is
 *     never asked to name another member.
 *  5. list/read/kill address the caller's own tasks and pass the arguments
 *     through (a `read` does not wait — it is the port's current snapshot).
 */
import { describe, expect, it } from 'vitest'

import { createTeamTools, shellTaskFingerprint } from '../src/index.js'
import type { TeamShellTaskPort, TeamShellTaskRecordView, TeamToolsResult } from '../src/types.js'

const ROOT = 'team-root-shell-task'
const MEMBER = 'inst-mem1'

interface Captured {
  readonly calls: { readonly op: string; readonly args: Record<string, unknown> }[]
}

function view(taskId: string): TeamShellTaskRecordView {
  return {
    taskId,
    memberIdentity: MEMBER,
    toolName: 'bash',
    sessionId: 'session-task',
    status: 'running',
    startedAt: 1,
    reason: 'why',
    scope: { locator: '/tmp/granted', access: 'write' },
  }
}

/** A port that records every call and answers closed results. */
function fakePort(captured: Captured): TeamShellTaskPort {
  return {
    async run(input) {
      captured.calls.push({ op: 'run', args: input as unknown as Record<string, unknown> })
      return {
        ok: true,
        taskId: 'shell-task-1',
        sessionId: 'session-task-1',
        status: 'running',
        cwd: input.scope.locator,
        writeRoot: input.scope.locator,
        mode: 'enforced',
      }
    },
    async list(memberInstanceId) {
      captured.calls.push({ op: 'list', args: { memberInstanceId } })
      return [view('shell-task-1')]
    },
    async read(memberInstanceId, taskId, opts) {
      captured.calls.push({ op: 'read', args: { memberInstanceId, taskId, opts } })
      return { text: 'partial output', truncated: false, status: 'running', taskId }
    },
    async kill(memberInstanceId, taskId, reason) {
      captured.calls.push({ op: 'kill', args: { memberInstanceId, taskId, reason } })
      return true
    },
  }
}

function build(
  caller: { kind: 'instance'; instanceId: string } | { kind: 'human'; humanId: string },
  shellTask: TeamShellTaskPort | undefined,
  // The default durable plane has NO row for any correlation: that is the one
  // outcome the run may answer with its synthesized defaults. A fake that
  // lacked `readControlState` altogether would now (rightly) refuse as
  // APPROVAL_SCOPE_UNREADABLE, and these cases are not about the read.
  controlService: unknown = { async readControlState() { return { requests: [] } } },
): { run(args: Record<string, unknown>): Promise<TeamToolsResult> } {
  const set = createTeamTools({
    teamRuntime: {} as never,
    controlService: controlService as never,
    messaging: {} as never,
    activity: {} as never,
    async resolveCaller() {
      return { caller, rootSessionId: ROOT }
    },
    ...(shellTask === undefined ? {} : { shellTask }),
  })
  const tool = set.tools.find((candidate) => candidate.name === 'team_shell_ask')
  if (tool === undefined) throw new Error('team_shell_ask is not registered')
  return {
    run: async (args) => await tool.execute(args, { callId: 'call-1', name: '', arguments: {}, agent: { id: 'session-x' } }),
  }
}

const base = { rootSessionId: ROOT, requestToken: 'token-1', action: 'run' } as const

/**
 * The canonical fingerprint of `echo x` on `/tmp/granted` (write axis) with no
 * workdir / background flag / timeout — the exact tuple the tests below declare.
 * Computed by the SAME exported helper the tool uses, so a change to the
 * fingerprint's constitution updates its fixtures instead of silently drifting.
 */
const FINGERPRINT_OF_ECHO_X = shellTaskFingerprint({
  tool: 'bash',
  command: 'echo x',
  locator: '/tmp/granted',
  access: 'write',
  workdir: null,
  runInBackground: null,
  timeoutMs: null,
})

describe('team_shell_ask — the one-shot per-call shell task entry', () => {
  it('registers exactly ONCE in the closed team tool set', () => {
    const set = createTeamTools({} as never)
    expect(set.tools.filter((tool) => tool.name === 'team_shell_ask')).toHaveLength(1)
    expect(set.tools.map(tool => tool.name)).not.toContain('team_shell_task')
  })

  it('rejects typed when the host has no shell-task hub (zero effect)', async () => {
    const world = build({ kind: 'instance', instanceId: MEMBER }, undefined)
    const result = await world.run({ ...base, tool: 'bash', payload: { command: 'echo hi' }, scope: { locator: '/tmp/x', access: 'write' }, reason: 'why' })
    expect(result.status).toBe('rejected')
    expect((result as { code?: string }).code).toBe('TEAM_TOOL_SHELL_TASK_UNWIRED')
  })

  it('rejects a non-member caller (the task lane is the caller\'s own shell)', async () => {
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'human', humanId: 'human-1' }, fakePort(captured))
    const result = await world.run({ ...base, action: 'list' })
    expect(result.status).toBe('rejected')
    expect((result as { code?: string }).code).toBe('TEAM_TOOL_SHELL_TASK_NOT_MEMBER')
    expect(captured.calls).toHaveLength(0)
  })

  it('refuses a tool outside the closed set, a relative locator and a bad axis before any port call', async () => {
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured))
    const pwsh = await world.run({ ...base, tool: 'pwsh', payload: { command: 'x' }, scope: { locator: '/tmp/a', access: 'write' }, reason: 'why' })
    expect(pwsh.status).toBe('rejected')
    expect((pwsh as { code?: string }).code).toBe('SHELL_TASK_TOOL_UNSUPPORTED')
    const relative = await world.run({ ...base, tool: 'bash', payload: { command: 'x' }, scope: { locator: 'tmp/a', access: 'write' }, reason: 'why' })
    expect(relative.status).toBe('rejected')
    expect((relative as { code?: string }).code).toBe('SHELL_TASK_LOCATOR_UNBOUND')
    const axis = await world.run({ ...base, tool: 'bash', payload: { command: 'x' }, scope: { locator: '/tmp/a', access: 'exec' }, reason: 'why' })
    expect(axis.status).toBe('rejected')
    expect((axis as { code?: string }).code).toBe('SHELL_TASK_LOCATOR_UNBOUND')
    const action = await world.run({ rootSessionId: ROOT, requestToken: 'token-1', action: 'explode' })
    expect(action.status).toBe('rejected')
    expect(captured.calls).toHaveLength(0)
  })

  it('forwards the caller\'s own instance, the payload, the scope, the reason and the correlation', async () => {
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured))
    const result = await world.run({
      ...base,
      tool: 'bash',
      payload: { command: 'printf hi', run_in_background: true },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'need one write outside the lane',
    })
    expect(result.status).toBe('shell-task')
    const forwarded = captured.calls[0]
    expect(forwarded?.op).toBe('run')
    expect(forwarded?.args).toMatchObject({
      memberInstanceId: MEMBER,
      toolName: 'bash',
      payload: { command: 'printf hi', run_in_background: true },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'need one write outside the lane',
      rootSessionId: ROOT,
      correlation: 'token-1',
    })
    // The accepted task shapes the answer (default async: running, with the id).
    expect(result).toMatchObject({ status: 'shell-task', action: 'run', memberInstanceId: MEMBER })
    expect((result as { task?: { taskId?: string } }).task?.taskId).toBe('shell-task-1')
  })

  it('resolves the DURABLE request identity from the correlation (the row IS the scope)', async () => {
    // Live failure (2026-12-11): the guard matches the full scope identity, so the
    // hub's default `shell-task` / `bash` never named the row the Leader allowed.
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured), {
      async readControlState(rootSessionId: string) {
        return {
          requests: [
            {
              requestId: 'ctrl-1',
              rootSessionId,
              kind: 'leader-approval',
              subject: { kind: 'instance', instanceId: MEMBER },
              targetInstanceId: MEMBER,
              actionName: 'write-once-browser-target',
              toolName: 'team_shell_ask',
              correlation: 'ask-42',
              operationFingerprint: FINGERPRINT_OF_ECHO_X,
            },
            // A different Member's row with the same correlation must never bind.
            {
              requestId: 'ctrl-2',
              rootSessionId,
              kind: 'leader-approval',
              subject: { kind: 'instance', instanceId: 'inst-other' },
              targetInstanceId: 'inst-other',
              actionName: 'someone-else',
              toolName: 'bash',
              correlation: 'ask-97',
            },
          ],
        }
      },
    })
    await world.run({
      ...base,
      tool: 'bash',
      payload: { command: 'echo x' },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'why',
      approvalCorrelation: 'ask-42',
    })
    expect(captured.calls[0]?.args['approvalScope']).toEqual({
      actionName: 'write-once-browser-target',
      toolName: 'team_shell_ask',
      operationFingerprint: FINGERPRINT_OF_ECHO_X,
    })
  })

  it('REFUSES two durable rows that share one correlation (ambiguous, never a default scope)', async () => {
    // 2026-12-11 review MUST-FIX: two rows used to answer `undefined`, which
    // handed the run the hub's synthesized scope with NO fingerprint — and the
    // guard treats two absent fingerprints as a MATCH, so one allowed row could
    // be spent on any command or locator.
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured), {
      async readControlState() {
        return {
          requests: [
            { requestId: 'a', rootSessionId: ROOT, subject: { kind: 'instance', instanceId: MEMBER }, actionName: 'dupe', correlation: 'ask-42' },
            { requestId: 'b', rootSessionId: ROOT, subject: { kind: 'instance', instanceId: MEMBER }, actionName: 'dupe', correlation: 'ask-42' },
          ],
        }
      },
    })
    const result = await world.run({
      ...base,
      tool: 'bash',
      payload: { command: 'echo x' },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'why',
      approvalCorrelation: 'ask-42',
    })
    expect(result.status).toBe('rejected')
    expect((result as { code?: string }).code).toBe('APPROVAL_SCOPE_AMBIGUOUS')
    expect(captured.calls).toHaveLength(0)
  })

  it('REFUSES when the durable read faults (unreadable, never a default scope)', async () => {
    // The same bypass one layer down: a read that threw used to answer "no row".
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured), {
      async readControlState() {
        throw new Error('storage unavailable')
      },
    })
    const result = await world.run({
      ...base,
      tool: 'bash',
      payload: { command: 'echo x' },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'why',
      approvalCorrelation: 'ask-42',
    })
    expect(result.status).toBe('rejected')
    expect((result as { code?: string }).code).toBe('APPROVAL_SCOPE_UNREADABLE')
    expect(captured.calls).toHaveLength(0)
  })

  it('sends NO approval scope when the correlation has no row at all', async () => {
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured), {
      async readControlState() {
        return { requests: [] }
      },
    })
    await world.run({
      ...base,
      tool: 'bash',
      payload: { command: 'echo x' },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'why',
      approvalCorrelation: 'ask-42',
    })
    // Zero rows is the ONE outcome that falls through: an `allow` locator needs
    // no grant, and on an `ask` locator the authority's own `no-request` verdict
    // is still fail-closed.
    expect(captured.calls[0]?.args).not.toHaveProperty('approvalScope')
  })

  it('lets the caller name the correlation of the durable allow it consumes', async () => {
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured))
    await world.run({
      ...base,
      tool: 'bash',
      payload: { command: 'echo x' },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'why',
      approvalCorrelation: 'ask-42',
    })
    expect(captured.calls[0]?.args['correlation']).toBe('ask-42')
  })

  it('lists, reads and kills the caller\'s own tasks only', async () => {
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured))
    const listed = await world.run({ ...base, action: 'list' })
    expect(listed).toMatchObject({ status: 'shell-task', action: 'list', memberInstanceId: MEMBER })
    expect((listed as { tasks?: unknown[] }).tasks).toHaveLength(1)
    const read = await world.run({ ...base, action: 'read', taskId: 'shell-task-1', offset: 3, count: 10 })
    expect(read).toMatchObject({ status: 'shell-task', action: 'read' })
    expect((read as { output?: { text?: string } }).output?.text).toBe('partial output')
    expect(captured.calls[1]).toMatchObject({ op: 'read', args: { memberInstanceId: MEMBER, taskId: 'shell-task-1', opts: { offset: 3, count: 10 } } })
    const killed = await world.run({ ...base, action: 'kill', taskId: 'shell-task-1', reason: 'stuck' })
    expect((killed as { killed?: boolean }).killed).toBe(true)
    expect(captured.calls[2]).toMatchObject({ op: 'kill', args: { memberInstanceId: MEMBER, taskId: 'shell-task-1', reason: 'stuck' } })
  })
})

// --- the allow is bound to what was approved (2026-12-11, found in review) ----
//
// The last-mile guard matches a durable request by its full scope identity and
// TREATS "both fingerprints absent" AS A MATCH. A row with no fingerprint is
// therefore an allow for ANY resource, and a row with another execution's
// fingerprint was never checked at all — a Member could file one request, have
// it allowed, and spend it on a different locator / command / timeout. The tool
// closes both halves itself, before the port is touched.

describe('team_shell_ask · the one-shot allow is fingerprint-bound', () => {
  it('refuses a durable allow that carries no fingerprint (unbound)', async () => {
    const captured: Captured = { calls: [] }
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured), {
      async readControlState() {
        return {
          requests: [{
            requestId: 'ctrl-unbound',
            rootSessionId: ROOT,
            kind: 'leader-approval',
            subject: { kind: 'instance', instanceId: MEMBER },
            targetInstanceId: MEMBER,
            actionName: 'needs-anything',
            toolName: 'bash',
            correlation: 'ask-unbound',
          }],
        }
      },
    })
    const result = await world.run({
      ...base,
      tool: 'bash',
      payload: { command: 'echo x' },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'why',
      approvalCorrelation: 'ask-unbound',
    })
    expect(result.status).toBe('rejected')
    expect((result as { code?: string }).code).toBe('APPROVAL_SCOPE_UNBOUND')
    expect(captured.calls).toHaveLength(0)
  })

  it('refuses an allow granted for a DIFFERENT execution effect (mismatch)', async () => {
    const captured: Captured = { calls: [] }
    const otherEffect = shellTaskFingerprint({
      tool: 'bash',
      command: 'echo x',
      locator: '/tmp/other-dir',
      access: 'write',
      workdir: null,
      runInBackground: null,
      timeoutMs: null,
    })
    const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured), {
      async readControlState() {
        return {
          requests: [{
            requestId: 'ctrl-other',
            rootSessionId: ROOT,
            kind: 'leader-approval',
            subject: { kind: 'instance', instanceId: MEMBER },
            targetInstanceId: MEMBER,
            actionName: 'approved-elsewhere',
            toolName: 'bash',
            correlation: 'ask-other',
            operationFingerprint: otherEffect,
          }],
        }
      },
    })
    const result = await world.run({
      ...base,
      tool: 'bash',
      payload: { command: 'echo x' },
      scope: { locator: '/tmp/granted', access: 'write' },
      reason: 'why',
      approvalCorrelation: 'ask-other',
    })
    expect(result.status).toBe('rejected')
    expect((result as { code?: string }).code).toBe('APPROVAL_SCOPE_MISMATCH')
    expect(captured.calls).toHaveLength(0)
  })

  it('a different command, workdir, background flag or timeout is a different approval', async () => {
    const captured: Captured = { calls: [] }
    const approved = shellTaskFingerprint({
      tool: 'bash',
      command: 'echo x',
      locator: '/tmp/granted',
      access: 'write',
      workdir: null,
      runInBackground: null,
      timeoutMs: null,
    })
    const variants = [
      { command: 'echo y', run_in_background: undefined, timeoutMs: undefined, workdir: undefined },
      { command: 'echo x', run_in_background: true, timeoutMs: undefined, workdir: undefined },
      { command: 'echo x', run_in_background: undefined, timeoutMs: 5000, workdir: undefined },
      { command: 'echo x', run_in_background: undefined, timeoutMs: undefined, workdir: '.' },
    ]
    for (const variant of variants) {
      const world = build({ kind: 'instance', instanceId: MEMBER }, fakePort(captured), {
        async readControlState() {
          return {
            requests: [{
              requestId: 'ctrl-a',
              rootSessionId: ROOT,
              kind: 'leader-approval',
              subject: { kind: 'instance', instanceId: MEMBER },
              targetInstanceId: MEMBER,
              actionName: 'approved-once',
              toolName: 'bash',
              correlation: 'ask-a',
              operationFingerprint: approved,
            }],
          }
        },
      })
      const payload: Record<string, unknown> = { command: variant.command }
      if (variant.run_in_background !== undefined) payload['run_in_background'] = variant.run_in_background
      if (variant.timeoutMs !== undefined) payload['timeoutMs'] = variant.timeoutMs
      if (variant.workdir !== undefined) payload['workdir'] = variant.workdir
      const result = await world.run({
        ...base,
        tool: 'bash',
        payload,
        scope: { locator: '/tmp/granted', access: 'write' },
        reason: 'why',
        approvalCorrelation: 'ask-a',
      })
      expect((result as { code?: string }).code).toBe('APPROVAL_SCOPE_MISMATCH')
    }
    expect(captured.calls).toHaveLength(0)
  })
})

describe('team_request_control · the request records the execution tuple', () => {
  function buildRequest(captured: { args?: Record<string, unknown> }) {
    const set = createTeamTools({
      teamRuntime: {} as never,
      controlService: {
        async requestControl(args: Record<string, unknown>) {
          captured.args = args
          return { requestId: 'ctrl-1', ...args }
        },
      } as never,
      messaging: {} as never,
      activity: {} as never,
      async resolveCaller() {
        return { caller: { kind: 'instance', instanceId: MEMBER }, rootSessionId: ROOT }
      },
    })
    const tool = set.tools.find((candidate) => candidate.name === 'team_request_control')
    if (tool === undefined) throw new Error('team_request_control is not registered')
    return async (args: Record<string, unknown>) =>
      await tool.execute(args, { callId: 'call-1', name: '', arguments: {}, agent: { id: 'session-x' } })
  }

  const requestBase = {
    rootSessionId: ROOT,
    requestToken: 'token-req-1',
    kind: 'leader-approval',
    targetInstanceId: MEMBER,
    actionName: 'write-one-target',
    summary: 'please allow one write',
  } as const

  it('computes the fingerprint from tool + payload + scope and records it', async () => {
    const captured: { args?: Record<string, unknown> } = {}
    const execute = buildRequest(captured)
    const result = await execute({
      ...requestBase,
      tool: 'bash',
      payload: { command: 'printf hi', run_in_background: true },
      scope: { locator: '/tmp/granted', access: 'write' },
    })
    const expected = shellTaskFingerprint({
      tool: 'bash',
      command: 'printf hi',
      locator: '/tmp/granted',
      access: 'write',
      workdir: null,
      runInBackground: true,
      timeoutMs: null,
    })
    expect(captured.args?.['operationFingerprint']).toBe(expected)
    expect(captured.args?.['correlation']).toBe('token-req-1')
    if (result.status !== 'control-requested') {
      throw new Error(`expected control-requested, got ${result.status}`)
    }
    expect(result.binding).toBe('scope-bound')
    expect(result.operationFingerprint).toBe(expected)
  })

  it('a request without the execution tuple is explicitly UNBOUND, not a wildcard', async () => {
    const captured: { args?: Record<string, unknown> } = {}
    const execute = buildRequest(captured)
    const result = await execute(requestBase)
    expect(captured.args).not.toHaveProperty('operationFingerprint')
    if (result.status !== 'control-requested') {
      throw new Error(`expected control-requested, got ${result.status}`)
    }
    expect(String(result.binding)).toContain('unbound')
  })

  it('refuses a PARTIAL execution tuple before the control plane is called', async () => {
    const captured: { args?: Record<string, unknown> } = {}
    const execute = buildRequest(captured)
    const partial = await execute({ ...requestBase, tool: 'bash' })
    expect(partial.status).toBe('rejected')
    expect(String((partial as { message?: string }).message)).toContain('all-or-none')

    const relative = await execute({
      ...requestBase,
      tool: 'bash',
      payload: { command: 'echo x' },
      scope: { locator: 'relative/path', access: 'write' },
    })
    expect(relative.status).toBe('rejected')
    // A relative locator is an argument fault; the message names the field.
    expect((relative as { code?: string }).code).toBe('TEAM_TOOL_BAD_ARGUMENTS')
    expect(String((relative as { message?: string }).message)).toContain('absolute')
    expect(captured.args).toBeUndefined()
  })
})
