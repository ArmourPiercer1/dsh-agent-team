/**
 * shell-task — the per-call PTY approval lane, unit level.
 *
 * WHAT IS PINNED HERE. ONE team tool call carries ONE `bash` payload plus the
 * scope of ONE one-shot permission. The registry turns that into ONE task
 * domain on the governed PTY face:
 *
 *  - the injected approval adapter is the ALREADY-COMPILED lane's `ask → allow`
 *    resolver (`resolveAskClassOnCompiledLane`, pinned here too), so the
 *    registry never compiles a lane and never auto-approves;
 *  - the task spawns on its OWN PTY session, never the member's resident shell,
 *    so a long background command cannot disturb later PTY calls;
 *  - `run` is async by default: it returns once the PTY accepted the command,
 *    and the caller uses `list` / `read` / `kill` afterwards;
 *  - a replayed approval is refused by the existing authority (one-shot), not
 *    silently re-granted here;
 *  - with no approval adapter injected every run is the typed
 *    `SHELL_TASK_APPROVAL_UNWIRED`, never a fallback allow.
 *
 * The governed PTY face is a fake structural surface: this suite is in-process
 * and never boots a Host.
 *
 * @module test/shell-task
 */
import { mkdirSync, renameSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { CONTROL_GUARD_BLOCK_REASONS } from '../control/types.js'
import type { ControlGuardVerdict, ControlOperationScope } from '../control/types.js'
import { resolveAskClassOnCompiledLane } from '../member-io-policy/src/approval-takeover.js'
import type { AskApprovalAuthority, ApprovalTakeoverResult } from '../member-io-policy/src/approval-takeover.js'
import type { EffectiveIoPolicy, PathRuleSet } from '../member-io-policy/src/types.js'
import {
  createShellTaskRegistry,
  ShellTaskRefusal,
  type ShellTaskRegistry,
  type ShellTaskRunRequest,
  type ShellTaskApprove,
  type ShellTaskSendOperation,
  type ShellTaskTerminalSurface,
} from '../team-services/src/shell-task.js'

const MEMBER = 'mi-shell-task'
const OWNER = Object.freeze({ kind: 'fake-agent' })
const MEMBER_SESSION = 'resident-shell'
const REVISION = 'rev-1'

// --- fixtures ----------------------------------------------------------------

interface FakeSettled {
  readonly waitReason?: string
  readonly sessionStatus:
    | { readonly kind: 'running' }
    | { readonly kind: 'exited'; readonly exitCode: number | null }
}

interface FakeOperation extends ShellTaskSendOperation {
  settle(value: FakeSettled): void
  crash(error?: unknown): void
}

interface SpawnCall {
  readonly owner: unknown
  readonly request: { readonly type: string; readonly cwd: string; readonly name?: string }
  readonly lane: { readonly read: PathRuleSet; readonly write: PathRuleSet; readonly memberIdentity: string }
}

interface SendCall {
  readonly owner: unknown
  readonly sessionId: string
  readonly request: { readonly text: string; readonly submit: boolean }
}

interface KillCall {
  readonly owner: unknown
  readonly sessionId: string
  readonly reason: string | undefined
  readonly taskScoped: boolean
}

interface FakeSurface {
  readonly surface: ShellTaskTerminalSurface
  readonly spawns: SpawnCall[]
  readonly sends: SendCall[]
  readonly kills: KillCall[]
  readonly signals: { readonly sessionId: string; readonly signal: string }[]
  readonly reads: { readonly sessionId: string; readonly request: { readonly offset?: number; readonly count?: number } }[]
  readonly operations: FakeOperation[]
  readonly state: { readText: string }
}

function operation(): FakeOperation {
  let resolveDone: (value: FakeSettled) => void = () => undefined
  let rejectDone: (error: unknown) => void = () => undefined
  const done = new Promise<FakeSettled>((resolve, reject) => {
    resolveDone = resolve
    rejectDone = reject
  })
  return {
    done,
    cancel: () => true,
    settle(value) {
      resolveDone(value)
    },
    crash(error = new Error('fake pty send failed')) {
      rejectDone(error)
    },
  }
}

function fakeSurface(options: { readonly spawnError?: Error; readonly residentSessionId?: string; readonly writeRoot?: string | null; readonly mode?: 'read-only' | 'workspace-write' | 'danger-full-access' } = {}): FakeSurface {
  const spawns: SpawnCall[] = []
  const sends: SendCall[] = []
  const kills: KillCall[] = []
  const signals: FakeSurface['signals'] = []
  const reads: FakeSurface['reads'] = []
  const operations: FakeOperation[] = []
  /** The scrollback the fake PTY hands back; tests drive completion through it. */
  const state = { readText: 'partial output' }
  let sequence = 0
  const surface: ShellTaskTerminalSurface = {
    async spawnTaskDomain(owner, request, lane) {
      spawns.push({ owner, request, lane })
      if (options.spawnError !== undefined) throw options.spawnError
      return {
        sessionId: options.residentSessionId ?? `task-session-${++sequence}`,
        writeRoot: options.writeRoot === undefined ? request.cwd : options.writeRoot,
        mode: options.mode ?? 'workspace-write',
      }
    },
    startSend(owner, sessionId, request) {
      sends.push({ owner, sessionId, request })
      const created = operation()
      operations.push(created)
      return created
    },
    read(_owner, sessionId, request) {
      reads.push({ sessionId, request: request ?? {} })
      return { text: state.readText, truncated: false }
    },
    async kill(owner, sessionId, reason) {
      kills.push({ owner, sessionId, reason, taskScoped: false })
      return true
    },
    async killTask(owner, sessionId, reason) {
      kills.push({ owner, sessionId, reason, taskScoped: true })
      return true
    },
    async signal(_owner, sessionId, signal) {
      signals.push({ sessionId, signal })
      return { delivered: true }
    },
  }
  return { surface, spawns, sends, kills, signals, reads, operations, state }
}

function laneFor(root: string, askLocator: string): EffectiveIoPolicy {
  return {
    memberIdentity: MEMBER,
    toolBindingIdentity: 'dsh.fs/bash',
    invocationId: 'inv-shell-1',
    policyRevision: REVISION,
    read: { mode: 'restricted', allow: [root], ask: [askLocator], deny: [join(root, 'secret')] },
    write: { mode: 'restricted', allow: [root], ask: [], deny: [] },
    network: { access: 'deny' },
  }
}

function controlScope(overrides: Partial<ControlOperationScope> = {}): ControlOperationScope {
  return {
    rootSessionId: 'root-shell-task',
    targetInstanceId: MEMBER,
    actionName: 'team.action.execute',
    toolName: 'bash',
    correlation: 'corr-shell-task-1',
    ...overrides,
  }
}

/** A test double of the durable approval authority: ONE allow per correlation. */
function onceAuthority(): { readonly authority: AskApprovalAuthority; readonly calls: ControlOperationScope[] } {
  const calls: ControlOperationScope[] = []
  const consumed = new Set<string>()
  return {
    calls,
    async authority(scope): Promise<ControlGuardVerdict> {
      calls.push(scope)
      if (consumed.has(scope.correlation)) {
        return { allowed: false, reason: CONTROL_GUARD_BLOCK_REASONS.ALLOW_CONSUMED }
      }
      consumed.add(scope.correlation)
      return { allowed: true, requestId: 'req-shell-1', decisionSequence: 1 }
    },
  }
}

const tempRoots: string[] = []
const registries: ShellTaskRegistry[] = []

afterEach(async () => {
  for (const registry of registries.splice(0)) {
    try {
      await registry.disposeAll()
    } catch {
      // teardown is best-effort in this suite too
    }
  }
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function fixture(): {
  readonly root: string
  readonly askLocator: string
  readonly lane: EffectiveIoPolicy
  readonly scope: ControlOperationScope
} {
  const root = mkdtempSync(join(tmpdir(), 'dsh-shell-task-'))
  tempRoots.push(root)
  writeFileSync(join(root, 'target.txt'), '', 'utf8')
  const askLocator = join(root, 'target.txt')
  return { root, askLocator, lane: laneFor(root, askLocator), scope: controlScope() }
}

interface SetupOptions {
  readonly owner?: unknown
  /** `null` = deliberately leave the adapter unwired. */
  readonly approve?: ShellTaskApprove | null
  readonly surfaceOptions?: { readonly spawnError?: Error; readonly residentSessionId?: string; readonly writeRoot?: string | null; readonly mode?: 'read-only' | 'workspace-write' | 'danger-full-access' }
  readonly terminals?: ShellTaskTerminalSurface
  readonly revisionNow?: () => string
}

function setup(options: SetupOptions = {}): {
  readonly fixture: ReturnType<typeof fixture>
  readonly registry: ShellTaskRegistry
  readonly fake: FakeSurface
  readonly calls: ControlOperationScope[]
  readonly authority: AskApprovalAuthority
  run(overrides?: Partial<ShellTaskRunRequest>): ReturnType<ShellTaskRegistry['run']>
} {
  const base = fixture()
  const fake = fakeSurface(options.surfaceOptions)
  const { authority, calls } = onceAuthority()
  const registry = createShellTaskRegistry({
    memberIdentity: MEMBER,
    memberSessionId: MEMBER_SESSION,
    policyRevision: REVISION,
    revisionNow: options.revisionNow,
    terminals: options.terminals ?? fake.surface,
    owner: options.owner === undefined ? OWNER : options.owner,
    backendType: 'test-shell',
    approve: options.approve === null ? undefined : (options.approve ?? ((input) => resolveAskClassOnCompiledLane(input))),
  })
  registries.push(registry)
  const run = (overrides: Partial<ShellTaskRunRequest> = {}) =>
    registry.run({
      toolName: 'bash',
      payload: { command: 'echo hi' },
      scope: { locator: base.askLocator, access: 'read' },
      reason: 'test call',
      lane: base.lane,
      controlScope: base.scope,
      authority,
      ...overrides,
    })
  return { fixture: base, registry, fake, calls, authority, run }
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** Poll until `check` holds (the watcher is asynchronous and paced). */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeoutMs) throw new Error('condition did not hold in time')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** The END marker of the wrapped command a task sent. */
function endMarkerOf(text: string): string {
  return /(__DSH_TEAM_SHELL_TASK_END_[0-9a-f-]+:)/u.exec(text)?.[1] ?? ''
}

function accepted(result: Awaited<ReturnType<ShellTaskRegistry['run']>>): asserts result is Extract<Awaited<ReturnType<ShellTaskRegistry['run']>>, { ok: true }> {
  if (!result.ok) throw new Error(`expected acceptance, got ${result.code}: ${result.detail}`)
}

function refused(result: Awaited<ReturnType<ShellTaskRegistry['run']>>): asserts result is Extract<Awaited<ReturnType<ShellTaskRegistry['run']>>, { ok: false }> {
  if (result.ok) throw new Error(`expected a refusal, got task ${result.taskId}`)
}

// --- the run lane ------------------------------------------------------------

describe('shell-task · one approved payload, one dedicated task domain', () => {
  it('consults the approval once and spawns the APPROVED lane, never the pre-approval one', async () => {
    const { fixture: base, fake, calls, run } = setup()

    const result = await run()

    accepted(result)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.correlation).toBe(base.scope.correlation)
    expect(fake.spawns).toHaveLength(1)
    // The task runs on the lane the approval produced: the asked locator is now
    // allow and no longer asks.
    const spawnedLane = fake.spawns[0]?.lane
    expect(spawnedLane?.memberIdentity).toBe(MEMBER)
    expect(spawnedLane?.read.ask).toEqual([])
    expect(spawnedLane?.read.allow).toContain(base.askLocator)
    expect(fake.spawns[0]?.request.cwd).toBe(base.root)
    expect(fake.spawns[0]?.request.type).toBe('test-shell')
    expect(fake.sends).toHaveLength(1)
    // The command is wrapped so completion is the WORK, not a quiet shell: the
    // send carries ONE physical line with a start marker, the command, and an
    // END marker that prints the exit status.
    const sent = fake.sends[0]?.request
    expect(sent?.submit).toBe(true)
    expect(endMarkerOf(sent?.text ?? '')).toMatch(/^__DSH_TEAM_SHELL_TASK_END_[0-9a-f-]+:$/u)
    expect(sent?.text).toContain("eval -- $'echo hi'")
    expect(sent?.text).not.toContain('\n')
    expect(fake.sends[0]?.sessionId).toBe(result.sessionId)
    expect(result.sessionId).not.toBe(MEMBER_SESSION)
    expect(result.status).toBe('running')
    expect(result.writeRoot).toBe(base.root)
    expect(result.mode).toBe('workspace-write')
  })

  it('is async by default: run returns while the task is still running, then list shows it', async () => {
    const { registry, fake, run } = setup()
    const result = await run()
    accepted(result)

    expect(fake.operations[0]?.done).toBeDefined()
    expect(registry.list()).toHaveLength(1)
    expect(registry.list()[0]?.status).toBe('running')
    expect(registry.list()[0]?.taskId).toBe(result.taskId)
    expect(registry.taskSessions()).toEqual([result.sessionId])
  })

  it('refuses a replay of the same one-shot approval and spawns nothing new', async () => {
    const { fake, calls, run } = setup()
    accepted(await run())
    expect(fake.spawns).toHaveLength(1)

    const replay = await run()
    refused(replay)
    expect(replay.code).toBe('APPROVAL_ALREADY_CONSUMED')
    expect(fake.spawns).toHaveLength(1)
    expect(fake.sends).toHaveLength(1)
    expect(calls).toHaveLength(2)
  })

  it('keeps a long background task on its own session, leaving later calls free', async () => {
    const { registry, fake, run } = setup({ surfaceOptions: {} })

    const first = await run({ payload: { command: 'sleep 600', run_in_background: true } })
    accepted(first)
    // A second payload is a second approval + a second dedicated session.
    const second = await run({
      payload: { command: 'echo later' },
      controlScope: controlScope({ correlation: 'corr-shell-task-2' }),
    })
    accepted(second)
    expect(second.sessionId).not.toBe(first.sessionId)
    expect(second.sessionId).not.toBe(MEMBER_SESSION)

    // The background task goes idle without being declared finished.
    fake.operations[0]?.settle({ waitReason: 'inferred_idle', sessionStatus: { kind: 'running' } })
    await flush()
    expect(registry.list().find((task) => task.taskId === first.taskId)?.status).toBe('running')

    expect(await registry.kill(first.taskId, 'no longer needed')).toBe(true)
    expect(fake.kills.at(-1)).toMatchObject({ sessionId: first.sessionId, taskScoped: true })
    expect(registry.list().find((task) => task.taskId === first.taskId)?.status).toBe('killed')
    expect(registry.list().find((task) => task.taskId === second.taskId)?.status).toBe('running')
  })

  it('keeps a LONG SILENT foreground task running when the PTY only reports idle', async () => {
    // Measured live in the browser end-to-end on 2026-12-11: a foreground
    // `sleep 300; printf ... > sentinel` was recorded `completed` 3.2 s in, the
    // sentinel appeared five minutes later, and `kill` answered false against
    // the already-settled record. A quiet shell is not a finished command.
    const { registry, fake, run } = setup()
    const result = await run({ payload: { command: 'sleep 300; printf done > /tmp/x' } })
    accepted(result)
    fake.operations[0]?.settle({ waitReason: 'inferred_idle', sessionStatus: { kind: 'running' } })
    await flush()
    await flush()
    expect(registry.list()[0]?.status).toBe('running')
    expect(registry.list()[0]?.endedAt).toBeUndefined()

    // Still terminable mid-flight, and the stop is what ends it.
    expect(await registry.kill(result.taskId, 'no longer needed')).toBe(true)
    expect(registry.list()[0]?.status).toBe('killed')
  })

  it('settles ONLY on the END marker, reporting its exit status', async () => {
    const { registry, fake, run } = setup()
    const result = await run()
    accepted(result)
    const marker = endMarkerOf(fake.sends[0]?.request.text ?? '')
    expect(marker).not.toBe('')

    fake.operations[0]?.settle({ waitReason: 'inferred_idle', sessionStatus: { kind: 'running' } })
    await flush()
    expect(registry.list()[0]?.status).toBe('running')

    // The watcher asked the face to observe again instead of settling.
    await until(() => fake.operations.length >= 2)
    fake.state.readText = `dsh> printf ...\nreal output\n${marker}0\n`
    fake.operations[1]?.settle({ waitReason: 'inferred_idle', sessionStatus: { kind: 'running' } })
    await until(() => registry.list()[0]?.status === 'completed')
    expect(registry.list()[0]?.status).toBe('completed')
    expect(registry.list()[0]?.exitStatus).toBe(0)
    expect(registry.list()[0]?.endedAt).toBeTypeOf('number')

    // The caller-facing output is the command's, not the wrapper's.
    const page = registry.read(result.taskId)
    expect(page.text).not.toContain(marker)
    expect(page.text).toContain('real output')
  })

  it('keeps the command\'s own bytes when it prints no trailing newline', async () => {
    // 2026-12-11 review MUST-FIX: the END marker is appended on the SAME physical
    // line as the command's last bytes, so line-based filtering deleted exactly
    // the output a `printf hi` produced (`read` answered nothing).
    const { registry, fake, run } = setup()
    const result = await run({ payload: { command: 'printf hi' } })
    accepted(result)
    const marker = endMarkerOf(fake.sends[0]?.request.text ?? '')
    fake.operations[0]?.settle({ waitReason: 'inferred_idle', sessionStatus: { kind: 'running' } })
    await until(() => fake.operations.length >= 2)
    fake.state.readText = `dsh> printf ...\nhi${marker}0\n`
    fake.operations[1]?.settle({ waitReason: 'inferred_idle', sessionStatus: { kind: 'running' } })
    await until(() => registry.list()[0]?.status === 'completed')
    const record = registry.list()[0]
    expect(record?.status).toBe('completed')
    // The printed bytes survive, the marker and its exit digits do not.
    expect(record?.lastOutput).toContain('hi')
    expect(record?.lastOutput).not.toContain(marker)
    const page = registry.read(result.taskId)
    expect(page.text).toContain('hi')
    expect(page.text).not.toContain(marker)
    expect(page.text.trimEnd().endsWith('hi')).toBe(true)
  })

  it('labels the PTY exit caused by the caller stop as killed, never failed', async () => {
    // Measured live 2026-12-11: the stop closes the session, the PTY reports the
    // death of the process (137 / SIGKILL), and the watcher used to write
    // `failed` before `killed` — so the caller's own stop read as a crash.
    const { registry, fake, run } = setup()
    const result = await run({ payload: { command: 'sleep 120' } })
    accepted(result)

    const stopping = registry.kill(result.taskId, 'the check ends it')
    fake.operations[0]?.settle({ sessionStatus: { kind: 'exited', exitCode: 137 } })
    expect(await stopping).toBe(true)
    await flush()
    expect(registry.list()[0]?.status).toBe('killed')
    expect(registry.list()[0]?.exitStatus).toBeUndefined()
  })

  it('settles a non-zero END status as failed', async () => {
    const { registry, fake, run } = setup()
    const result = await run()
    accepted(result)
    const marker = endMarkerOf(fake.sends[0]?.request.text ?? '')
    fake.state.readText = `${marker}42\n`
    fake.operations[0]?.settle({ waitReason: 'inferred_idle', sessionStatus: { kind: 'running' } })
    await until(() => registry.list()[0]?.status === 'failed')
    expect(registry.list()[0]?.exitStatus).toBe(42)
  })

  it('records a non-zero exit as failed, with the exit status', async () => {
    const { registry, fake, run } = setup()
    accepted(await run())
    fake.operations[0]?.settle({ sessionStatus: { kind: 'exited', exitCode: 7 } })
    await flush()
    expect(registry.list()[0]?.status).toBe('failed')
    expect(registry.list()[0]?.exitStatus).toBe(7)
  })

  it('reads the live output of a running task and keeps the last snapshot', async () => {
    const { registry, fake, run } = setup()
    const result = await run()
    accepted(result)

    const page = registry.read(result.taskId)
    expect(page.text).toBe('partial output')
    expect(page.status).toBe('running')
    expect(fake.reads[0]?.sessionId).toBe(result.sessionId)
    expect(registry.list()[0]?.lastOutput).toBe('partial output')

    fake.operations[0]?.settle({ sessionStatus: { kind: 'exited', exitCode: 0 } })
    await flush()
    expect(registry.read(result.taskId).text).toBe('partial output')
    expect(() => registry.read('shell-task-unknown')).toThrowError(ShellTaskRefusal)
  })

  it('never sends a task command into the member resident shell', async () => {
    const { registry, fake, run } = setup({ surfaceOptions: { residentSessionId: MEMBER_SESSION } })
    const result = await run()
    refused(result)
    expect(result.code).toBe('SHELL_TASK_SPAWN_REFUSED')
    expect(fake.sends).toHaveLength(0)
    expect(fake.kills).toHaveLength(1)
    expect(fake.kills[0]?.sessionId).toBe(MEMBER_SESSION)
    expect(registry.list()).toHaveLength(0)
  })

  it('kills a task whose timeout elapses', async () => {
    const { registry, fake, run } = setup()
    const result = await run({ payload: { command: 'sleep 600', timeoutMs: 10 } })
    accepted(result)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(registry.list()[0]?.status).toBe('killed')
    expect(fake.kills.at(-1)?.reason).toContain('timeout')
  })

  it('interrupts the foreground command list before closing a task', async () => {
    // Closing alone is not a stop: the task shell is interactive, so it ignores
    // SIGTERM and advances to the next command of an `a; b` list. The interrupt
    // must reach the foreground group BEFORE the session is closed, or `kill`
    // runs the very command it was asked to prevent.
    const { registry, fake, run } = setup()
    const result = await run()
    accepted(result)
    expect(await registry.kill(result.taskId, 'caller terminated the task')).toBe(true)
    expect(fake.signals).toEqual([{ sessionId: result.sessionId, signal: 'SIGINT' }])
    expect(fake.kills.at(-1)?.sessionId).toBe(result.sessionId)
    expect(registry.list()[0]?.status).toBe('killed')
  })

  it('closes a task on a face without a signal seam', async () => {
    const probe = fakeSurface()
    const { signal: _omitted, ...withoutSignal } = probe.surface
    const { registry, run } = setup({ terminals: withoutSignal })
    const result = await run()
    accepted(result)
    expect(await registry.kill(result.taskId, 'no signal seam')).toBe(true)
    expect(probe.kills.at(-1)?.sessionId).toBe(result.sessionId)
    expect(registry.list()[0]?.status).toBe('killed')
  })

  it('disposes every running task and then refuses new ones', async () => {
    const { registry, fake, run } = setup()
    accepted(await run())
    await registry.disposeAll()
    expect(fake.kills.at(-1)?.sessionId).toBe(fake.sends[0]?.sessionId)
    const after = await run()
    refused(after)
    expect(after.code).toBe('SHELL_TASK_DISPOSED')
  })
})

// --- closed refusals ---------------------------------------------------------

describe('shell-task · closed refusals before any spawn', () => {
  it('refuses every run when no approval adapter is injected', async () => {
    const { registry, fake } = setup({ approve: null })
    const result = await registry.run({
      toolName: 'bash',
      payload: { command: 'echo hi' },
      scope: { locator: '/tmp/whatever.txt', access: 'read' },
      reason: 'unwired',
      lane: laneFor('/tmp', '/tmp/whatever.txt'),
      controlScope: controlScope(),
      authority: onceAuthority().authority,
    })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_APPROVAL_UNWIRED')
    expect(fake.spawns).toHaveLength(0)
  })

  it('refuses a tool outside the closed set', async () => {
    const { run } = setup()
    const result = await run({ toolName: 'write' })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_TOOL_UNSUPPORTED')
  })

  it('refuses an open or malformed payload', async () => {
    const { run } = setup()
    const unknownField = await run({ payload: { command: 'echo hi', extra: true } })
    refused(unknownField)
    expect(unknownField.code).toBe('SHELL_TASK_PAYLOAD_INVALID')

    const missingCommand = await run({ payload: { run_in_background: true } })
    refused(missingCommand)
    expect(missingCommand.code).toBe('SHELL_TASK_PAYLOAD_INVALID')
  })

  it('refuses a locator that is not absolute', async () => {
    const { run } = setup()
    const result = await run({ scope: { locator: 'relative/path.txt', access: 'read' } })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_LOCATOR_UNBOUND')
  })

  it('refuses a workdir outside the granted root, before spawning', async () => {
    const { fake, run } = setup()
    const result = await run({ payload: { command: 'pwd', workdir: '/etc' } })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_LOCATOR_UNBOUND')
    expect(fake.spawns).toHaveLength(0)
  })

  it('resolves a relative workdir inside the granted root', async () => {
    const { fixture: base, fake, run } = setup()
    const result = await run({ payload: { command: 'pwd', workdir: '.' } })
    accepted(result)
    expect(result.cwd).toBe(base.root)
    expect(fake.spawns[0]?.request.cwd).toBe(base.root)
  })

  it('refuses a lane compiled for another member', async () => {
    const { fake, run, fixture: base } = setup()
    const foreign: EffectiveIoPolicy = { ...base.lane, memberIdentity: 'mi-other' }
    const result = await run({ lane: foreign })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_LANE_MISMATCH')
    expect(fake.spawns).toHaveLength(0)
  })

  it('refuses before spawning when the live policy revision moved', async () => {
    const { fake, run } = setup({ revisionNow: () => 'rev-2' })
    const result = await run()
    refused(result)
    expect(result.code).toBe('SHELL_TASK_APPROVAL_FAILED')
    expect(fake.spawns).toHaveLength(0)
  })

  it('refuses when no live runtime Agent is bound', async () => {
    const { registry, fake } = setup({ owner: null })
    const base = fixture()
    const { authority } = onceAuthority()
    const result = await registry.run({
      toolName: 'bash',
      payload: { command: 'echo hi' },
      scope: { locator: base.askLocator, access: 'read' },
      reason: 'no owner',
      lane: base.lane,
      controlScope: base.scope,
      authority,
    })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_OWNER_UNBOUND')
    expect(fake.spawns).toHaveLength(0)
  })

  it('refuses a spawn or send the governed face rejects, with a typed code', async () => {
    const spawnRefused = setup({ surfaceOptions: { spawnError: new Error('backend unavailable') } })
    const spawned = await spawnRefused.run()
    refused(spawned)
    expect(spawned.code).toBe('SHELL_TASK_SPAWN_REFUSED')

    const sendRefused = setup()
    const terminals: ShellTaskTerminalSurface = {
      ...sendRefused.fake.surface,
      startSend() {
        throw new Error('send window closed')
      },
    }
    const registry = createShellTaskRegistry({
      memberIdentity: MEMBER,
      memberSessionId: MEMBER_SESSION,
      policyRevision: REVISION,
      terminals,
      owner: OWNER,
      backendType: 'test-shell',
      approve: (input) => resolveAskClassOnCompiledLane(input),
    })
    registries.push(registry)
    const base = fixture()
    const { authority } = onceAuthority()
    const sent = await registry.run({
      toolName: 'bash',
      payload: { command: 'echo hi' },
      scope: { locator: base.askLocator, access: 'read' },
      reason: 'send refusal',
      lane: base.lane,
      controlScope: base.scope,
      authority,
    })
    refused(sent)
    expect(sent.code).toBe('SHELL_TASK_SEND_REFUSED')
  })
})

// --- the compiled-lane approval law -----------------------------------------

describe('compiled-lane approval · exactly one ask → allow move', () => {
  function resolve(
    lane: EffectiveIoPolicy,
    locator: string,
    authority: AskApprovalAuthority,
    overrides: { readonly access?: 'read' | 'write'; readonly scope?: ControlOperationScope } = {},
  ): Promise<ApprovalTakeoverResult> {
    return resolveAskClassOnCompiledLane({
      lane,
      access: overrides.access ?? 'read',
      locator,
      scope: overrides.scope ?? controlScope(),
      authority,
    })
  }

  it('moves only the authored ask locator to allow and keeps everything else verbatim', async () => {
    const { root, askLocator, lane } = fixture()
    const { authority, calls } = onceAuthority()
    const result = await resolve(lane, askLocator, authority)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(calls).toHaveLength(1)
    expect(result.value.read.allow).toEqual([root, askLocator])
    expect(result.value.read.ask).toEqual([])
    expect(result.value.read.deny).toEqual(lane.read.deny)
    expect(result.value.write).toEqual(lane.write)
    expect(result.value.network).toEqual(lane.network)
    expect(result.value.memberIdentity).toBe(lane.memberIdentity)
    expect(result.value.toolBindingIdentity).toBe(lane.toolBindingIdentity)
    expect(result.value.invocationId).toBe(lane.invocationId)
    expect(result.value.policyRevision).toBe(lane.policyRevision)
    expect(Object.isFrozen(result.value)).toBe(true)
  })

  it('never widens a deny, and never consults the authority for it', async () => {
    const { root, lane } = fixture()
    const { authority, calls } = onceAuthority()
    const result = await resolve(lane, join(root, 'secret'), authority)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('APPROVAL_CANNOT_WIDEN')
    expect(calls).toHaveLength(0)
  })

  it('refuses a locator that is only a child of a broader ask subtree', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-shell-task-'))
    tempRoots.push(root)
    const lane: EffectiveIoPolicy = {
      ...laneFor(root, root),
      read: { mode: 'restricted', allow: [root], ask: [root], deny: [] },
    }
    const { authority } = onceAuthority()
    const result = await resolve(lane, join(root, 'nested', 'file.txt'), authority)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('APPROVAL_SCOPE_UNBOUND')
  })

  it('refuses a locator the compiled lane already allows', async () => {
    const { root, lane } = fixture()
    const { authority } = onceAuthority()
    const result = await resolve(lane, root, authority)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('APPROVAL_NOT_ASKED')
  })

  it('treats a consumed durable allow as one-shot, never as a re-approval', async () => {
    const { askLocator, lane, scope } = fixture()
    const consumed = async (): Promise<ControlGuardVerdict> => ({
      allowed: false,
      reason: CONTROL_GUARD_BLOCK_REASONS.ALLOW_CONSUMED,
    })
    const result = await resolve(lane, askLocator, consumed)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('APPROVAL_ALREADY_CONSUMED')

    const denied = async (): Promise<ControlGuardVerdict> => ({
      allowed: false,
      reason: CONTROL_GUARD_BLOCK_REASONS.DECISION_DENY,
    })
    const deniedResult = await resolve(lane, askLocator, denied, { scope })
    expect(deniedResult.ok).toBe(false)
    if (deniedResult.ok) return
    expect(deniedResult.code).toBe('APPROVAL_DENIED')
  })

  it('refuses a scope naming another member or another tool, before the authority', async () => {
    const { askLocator, lane } = fixture()
    const { authority, calls } = onceAuthority()

    const otherMember = await resolve(lane, askLocator, authority, {
      scope: controlScope({ targetInstanceId: 'mi-other' }),
    })
    expect(otherMember.ok).toBe(false)
    if (!otherMember.ok) expect(otherMember.code).toBe('APPROVAL_SCOPE_MISMATCH')

    const otherTool = await resolve(lane, askLocator, authority, {
      scope: controlScope({ toolName: 'write' }),
    })
    expect(otherTool.ok).toBe(false)
    if (!otherTool.ok) expect(otherTool.code).toBe('APPROVAL_SCOPE_MISMATCH')

    expect(calls).toHaveLength(0)
  })

  it('accepts the CONSUMING tool-layer entry as the scope\'s tool name', async () => {
    // The durable request a Member files for a shell task names the tool it
    // wants to CALL (`team_shell_ask`), while this lane is bound to `bash`.
    // `install.ts` declares the consuming entry, so the request's own name is
    // accepted — and only that one: a third name is still refused.
    const { askLocator, lane, scope } = fixture()
    const { authority, calls } = onceAuthority()
    const consumed = await resolveAskClassOnCompiledLane({
      lane,
      access: 'read',
      locator: askLocator,
      scope: { ...scope, toolName: 'team_shell_ask' },
      authority,
      consumingToolName: 'team_shell_ask',
    })
    expect(consumed.ok).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.toolName).toBe('team_shell_ask')

    const stranger = await resolveAskClassOnCompiledLane({
      lane,
      access: 'read',
      locator: askLocator,
      scope: { ...scope, toolName: 'team_archive_member' },
      authority,
      consumingToolName: 'team_shell_ask',
    })
    expect(stranger.ok).toBe(false)
    if (!stranger.ok) expect(stranger.code).toBe('APPROVAL_SCOPE_MISMATCH')
    expect(calls).toHaveLength(1)
  })

  it('refuses a scope without its stable correlation or action name', async () => {
    const { askLocator, lane } = fixture()
    const { authority } = onceAuthority()
    const result = await resolve(lane, askLocator, authority, {
      scope: controlScope({ correlation: '' }),
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('APPROVAL_SCOPE_UNBOUND')
  })
})

// --- what a WRITE grant may name (2026-12-11, found in review) ----------------
//
// A shell task's OS profile is compiled from writable ROOTS: the deepest
// declared root that CONTAINS the task cwd. A file locator therefore has two
// possible outcomes and both are wrong — with nothing allowed the shell starts
// read-only and the approved write dies `EROFS` while the run still reports
// `running`; with the parent allowed the approval for ONE file makes the WHOLE
// directory writable. A write grant must name an existing directory, and the
// compiled profile must actually cover it.

describe('shell-task · a write grant is a writable ROOT, checked before anything is spent', () => {
  it('refuses a FILE locator on the write axis before the authority is consulted', async () => {
    const { fixture: base, fake, calls, run } = setup()
    const result = await run({ scope: { locator: base.askLocator, access: 'write' } })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_LOCATOR_NOT_A_ROOT')
    // Nothing was burnt: no allow consumed, no PTY spawned.
    expect(calls).toHaveLength(0)
    expect(fake.spawns).toHaveLength(0)
  })

  it('refuses a not-yet-existing path on the write axis (a file cannot be a root)', async () => {
    const { fixture: base, calls, run } = setup()
    const result = await run({ scope: { locator: join(base.root, 'ghost', 'nope.txt'), access: 'write' } })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_LOCATOR_NOT_A_ROOT')
    expect(calls).toHaveLength(0)
  })

  it('refuses when the compiled profile cannot write the granted directory, and kills the domain', async () => {
    const { fixture: base, fake, calls, registry, run } = setup({ surfaceOptions: { writeRoot: null } })
    const writeLane = {
      ...base.lane,
      // The ask axis is the WRITE lane here: the whole point of the grant.
      write: { mode: 'restricted' as const, allow: [], ask: [base.root], deny: [] },
    }
    const result = await run({ lane: writeLane, scope: { locator: base.root, access: 'write' } })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_WRITE_ROOT_UNAVAILABLE')
    // The allow WAS consumed (the authority ran) but no command was sent and the
    // half-built domain was killed — a task nobody can write is never `running`.
    expect(calls).toHaveLength(1)
    expect(fake.sends).toHaveLength(0)
    expect(fake.kills).toHaveLength(1)
    expect(registry.list()).toHaveLength(0)
  })

  it('refuses when the deployment clamps the profile to read-only', async () => {
    const { fixture: base, run } = setup({ surfaceOptions: { mode: 'read-only' } })
    const writeLane = {
      ...base.lane,
      write: { mode: 'restricted' as const, allow: [], ask: [base.root], deny: [] },
    }
    const result = await run({ lane: writeLane, scope: { locator: base.root, access: 'write' } })
    refused(result)
    expect(result.code).toBe('SHELL_TASK_WRITE_ROOT_UNAVAILABLE')
  })

  it('accepts a directory grant whose compiled root covers it', async () => {
    const { fixture: base, fake, run } = setup()
    const writeLane = {
      ...base.lane,
      write: { mode: 'restricted' as const, allow: [], ask: [base.root], deny: [] },
    }
    const result = await run({ lane: writeLane, scope: { locator: base.root, access: 'write' } })
    accepted(result)
    expect(result.cwd).toBe(base.root)
    expect(fake.spawns).toHaveLength(1)
  })
})

// --- a caller's kill owns the final status, in EVERY watcher path -------------
//
// The first fix only covered the orderly `sessionStatus.kind === 'exited'`
// path. The watcher also writes `failed` from two CATCH paths — a `done` that
// REJECTS and a `startSend` that throws — and both can fire WHILE the stop is
// in flight, because `closeTask` awaits SIGINT + close before it writes
// `killed`. `setStatus` is first-writer-wins, so the watcher's `failed` won and
// `kill` answered `true` while `list` said `failed`.

describe('shell-task · a stop in flight wins the label in every watcher path', () => {
  /** A surface whose stop is HELD OPEN so a test can interleave a watcher failure. */
  function gatedSurface(options: { readonly throwOnSecondSend?: boolean } = {}): {
    readonly surface: ShellTaskTerminalSurface
    readonly fake: FakeSurface
    readonly calls: { value: number }
    readonly release: () => void
    readonly stopped: Promise<void>
  } {
    const fake = fakeSurface()
    let release: () => void = () => undefined
    let markStopped: () => void = () => undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    const stopped = new Promise<void>((resolve) => { markStopped = resolve })
    const calls = { value: 0 }
    const surface: ShellTaskTerminalSurface = {
      spawnTaskDomain: (owner, request, lane) => fake.surface.spawnTaskDomain(owner, request, lane),
      startSend(owner, sessionId, request) {
        calls.value += 1
        if (options.throwOnSecondSend === true && calls.value >= 2) {
          throw new Error('the task session is gone')
        }
        return fake.surface.startSend(owner, sessionId, request)
      },
      read: (owner, sessionId, request) => fake.surface.read(owner, sessionId, request),
      signal: async (owner, sessionId, signal) => {
        markStopped()
        await gate
        return fake.surface.signal!(owner, sessionId, signal)
      },
      kill: async (owner, sessionId, reason) => {
        await gate
        return fake.surface.kill(owner, sessionId, reason)
      },
      killTask: async (owner, sessionId, reason) => {
        await gate
        return fake.surface.killTask!(owner, sessionId, reason)
      },
    }
    return { surface, fake, calls, release, stopped }
  }

  it('a `done` rejection during a stop does not overwrite `killed`', async () => {
    const { surface, fake, release, stopped } = gatedSurface()
    const { registry, run } = setup({ terminals: surface })
    const result = await run()
    accepted(result)
    const killing = registry.kill(result.taskId, 'caller stop')
    await stopped
    // The session rejecting IS the stop we asked for; the watcher must not call
    // it a failed command.
    fake.operations[0]?.crash(new Error('session closed by the stop'))
    await flush()
    release()
    expect(await killing).toBe(true)
    const [record] = registry.list()
    expect(record?.status).toBe('killed')
    expect(record?.exitStatus).toBeUndefined()
  })

  it('a `startSend` throw during a stop does not overwrite `killed`', async () => {
    const { surface, release, stopped, calls, fake } = gatedSurface({ throwOnSecondSend: true })
    const { registry, run } = setup({ terminals: surface })
    const result = await run()
    accepted(result)
    // The watcher is parked on `done`; a "still running" report sends it past
    // the closing check into its 150 ms pause. The stop then begins WHILE the
    // watcher sleeps, so its next send is the one that throws.
    fake.operations[0]?.settle({ sessionStatus: { kind: 'running' } })
    await new Promise((resolve) => setTimeout(resolve, 40))
    const killing = registry.kill(result.taskId, 'caller stop')
    await stopped
    await until(() => calls.value >= 2, 2000)
    release()
    expect(await killing).toBe(true)
    const [record] = registry.list()
    expect(record?.status).toBe('killed')
    expect(record?.exitStatus).toBeUndefined()
  })
})

describe('shell-task · an exited session keeps its scrollback', () => {
  it('records lastOutput when the PTY exits before the marker is read', async () => {
    const { registry, run, fake } = setup()
    fake.state.readText = 'printed something'
    const result = await run()
    accepted(result)
    fake.operations[0]?.settle({ sessionStatus: { kind: 'exited', exitCode: 0 } })
    await until(() => registry.list()[0]?.status !== 'running', 2000)
    const [record] = registry.list()
    expect(record?.status).toBe('completed')
    expect(record?.lastOutput).toBe('printed something')
    expect(registry.read(result.taskId).text).toBe('printed something')
  })
})

it.each(['read', 'write'] as const)('refuses a file replaced by a directory during %s approval', async access => {
  const probe = fakeSurface()
  const { lane, askLocator } = fixture()
  let approved = false
  const effective = { ...lane, [access]: lane.read }
  const { run } = setup({
    terminals: { ...probe.surface, taskPolicy: () => ({ generation: 1, effective }) },
    approve: async input => {
      const decision = await resolveAskClassOnCompiledLane(input)
      approved = decision.ok
      renameSync(askLocator, askLocator + '.saved')
      mkdirSync(askLocator)
      return decision
    },
  })
  const result = await run({ scope: { locator: askLocator, access }, lane: effective })
  expect(approved).toBe(true)
  expect(result).toMatchObject({ ok: false, code: 'SHELL_TASK_SPAWN_REFUSED' })
  expect(probe.spawns).toHaveLength(0)
})

it('keeps failed task cleanup visible and retryable after a zero exit', async () => {
  const probe = fakeSurface()
  let attempts = 0
  const { run, registry } = setup({
    terminals: { ...probe.surface, async killTask() {
      if (++attempts === 1) throw new Error('stop failed')
      return true
    } },
  })
  const result = await run()
  accepted(result)
  probe.operations[0]?.settle({ sessionStatus: { kind: 'exited', exitCode: 0 } })
  await flush()
  expect(registry.list()[0]).toMatchObject({ status: 'running', cleanupError: 'terminal cleanup unconfirmed' })
  expect(await registry.kill(result.taskId)).toBe(true)
  expect(attempts).toBe(2)
})
