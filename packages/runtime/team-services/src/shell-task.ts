/**
 * Per-call shell tasks — the registry half of the one-shot PTY approval lane.
 *
 * WHAT THIS IS. A framework-free registry that turns ONE approved tool payload
 * (`{ toolName: 'bash', payload, scope, reason }`) into ONE task domain on the
 * governed PTY face. It owns the task records; it owns no approval state. The
 * approval is consumed by the injected `approve` function (the already-compiled
 * lane's `ask → allow` adapter), and the approved lane — never a default — is
 * what the task domain is spawned on.
 *
 * GUARANTEES THIS MODULE IMPLEMENTS:
 *  1. ONE-SHOT: `run` calls the injected approval exactly once per task. The
 *     durable allow lives in the existing Control authority; a replay is the
 *     authority's refusal (`APPROVAL_ALREADY_CONSUMED`), never an implicit
 *     re-approval here.
 *  2. PTY ADVANCED FEATURES SURVIVE: the task is an ordinary command sent to a
 *     real PTY session (`startSend`), so background processes, `cd`, exports
 *     and the rest of the pinned terminal semantics still work.
 *  3. ISOLATION: the task gets its OWN PTY session (`spawnTaskDomain`), never
 *     the member's resident shell. A long background task therefore cannot
 *     disturb the member's later PTY calls.
 *  4. VISIBILITY/STOP: `list`, `read` and `kill` address only this registry's
 *     own task sessions.
 *
 * DEFAULT ASYNC: `run` returns as soon as the PTY accepted the command. The
 * record stays `running` until the task is killed or the PTY reports its
 * top-level process exited; `read` returns the current output snapshot.
 *
 * @module @dsh-agent-team/runtime/team-services/shell-task
 */

import { statSync } from 'node:fs'
import { dirname, isAbsolute, resolve as resolvePath } from 'node:path'
import type { ControlOperationScope } from '../../control/types.js'
import type {
  ApprovalTakeoverResult,
  AskApprovalAuthority,
} from '../../member-io-policy/src/approval-takeover.js'
import type { EffectiveIoPolicy, PathRuleSet } from '../../member-io-policy/src/types.js'
import { coversLocator } from '../../member-io-policy/src/path-rules.js'
import type { PtySandboxMode } from './terminal-pty.js'

/** Closed refusal vocabulary of the shell-task registry. */
export const SHELL_TASK_REFUSAL_CODES = [
  /** The requested tool is outside this slice's closed set (`bash` only). */
  'SHELL_TASK_TOOL_UNSUPPORTED',
  /** The payload is not exactly `{ command, run_in_background?, timeoutMs?, workdir? }`. */
  'SHELL_TASK_PAYLOAD_INVALID',
  /** The approval authority was not injected; the registry never auto-approves. */
  'SHELL_TASK_APPROVAL_UNWIRED',
  /** The injected approval adapter refused (its code is in the detail). */
  'SHELL_TASK_APPROVAL_REFUSED',
  /** The injected approval adapter threw or returned no closed result. */
  'SHELL_TASK_APPROVAL_FAILED',
  /** The lane handed to `run` was not compiled for this member. */
  'SHELL_TASK_LANE_MISMATCH',
  /** The asked locator is not an absolute path, so it names no task root. */
  'SHELL_TASK_LOCATOR_UNBOUND',
  /** The registry has no live runtime Agent to spawn the PTY as. */
  'SHELL_TASK_OWNER_UNBOUND',
  /** The governed PTY face refused the task domain spawn. */
  'SHELL_TASK_SPAWN_REFUSED',
  /** The governed PTY face refused the command send. */
  'SHELL_TASK_SEND_REFUSED',
  /** No task with this id belongs to this registry. */
  'SHELL_TASK_UNKNOWN',
  /** The registry was disposed and accepts no new tasks. */
  'SHELL_TASK_DISPOSED',
] as const

export type ShellTaskRefusalCode = (typeof SHELL_TASK_REFUSAL_CODES)[number]

/** The typed refusal every registry operation raises (never a bare `Error`). */
export class ShellTaskRefusal extends Error {
  readonly code: ShellTaskRefusalCode

  constructor(code: ShellTaskRefusalCode, detail: string) {
    super(`${code}: ${detail}`)
    this.name = 'ShellTaskRefusal'
    this.code = code
  }
}

/** One terminal send operation, structurally narrowed from the pinned PTY service. */
export interface ShellTaskSendOperation {
  readonly done: Promise<{
    readonly waitReason?: string
    readonly sessionStatus: { readonly kind: 'running' } | { readonly kind: 'exited'; readonly exitCode: number | null }
  }>
  cancel?(): boolean
}

/** The governed-PTY subset this registry drives (the face's own surface). */
export interface ShellTaskTerminalSurface {
  spawnTaskDomain(
    owner: unknown,
    request: { readonly type: string; readonly cwd: string; readonly name?: string },
    lane: { readonly read: PathRuleSet; readonly write: PathRuleSet; readonly memberIdentity: string },
  ): Promise<{ readonly sessionId: string; readonly writeRoot: string | null; readonly mode: PtySandboxMode }>
  startSend(
    owner: unknown,
    sessionId: string,
    request: { readonly text: string; readonly submit: boolean },
  ): ShellTaskSendOperation
  read(
    owner: unknown,
    sessionId: string,
    request?: { readonly offset?: number; readonly count?: number },
  ): { readonly text: string; readonly truncated: boolean }
  kill(owner: unknown, sessionId: string, reason?: string): Promise<boolean>
  /** Optional: the face prefers its task-scoped close when it has one. */
  killTask?(owner: unknown, sessionId: string, reason?: string): Promise<boolean>
  /** Optional: deliver a POSIX signal to the session's foreground process group. */
  signal?(owner: unknown, sessionId: string, signal: string): Promise<{ readonly delivered: boolean }>
}

export interface ShellTaskScope {
  readonly locator: string
  readonly access: 'read' | 'write'
}

export interface ShellTaskRecord {
  readonly taskId: string
  readonly memberIdentity: string
  readonly toolName: 'bash'
  readonly sessionId: string
  readonly status: 'running' | 'completed' | 'failed' | 'killed'
  readonly startedAt: number
  readonly endedAt?: number
  readonly exitStatus?: number | null
  readonly reason: string
  readonly scope: ShellTaskScope
  readonly lastOutput?: string
}

export interface ShellTaskRunRequest {
  readonly toolName: string
  readonly payload: unknown
  readonly scope: ShellTaskScope
  readonly reason: string
  /**
   * The ALREADY-COMPILED lane this call starts from (`approvedOnce: false`).
   * The approved lane always comes back from `approve`; this value is only the
   * pre-approval input.
   */
  readonly lane: EffectiveIoPolicy
  readonly controlScope: ControlOperationScope
  readonly authority: AskApprovalAuthority
  /** Accepted for symmetry with the tool payload; completion is always async. */
  readonly async?: boolean
}

/** Accepted: the PTY accepted the command; the task is still running. */
export interface ShellTaskRunAccepted {
  readonly ok: true
  readonly taskId: string
  readonly sessionId: string
  readonly status: 'running'
  readonly cwd: string
  readonly writeRoot: string | null
  readonly mode: PtySandboxMode
}

/** Refused: nothing was spawned; `code` is the closed refusal token. */
export interface ShellTaskRunRefused {
  readonly ok: false
  readonly code: string
  readonly detail: string
}

export type ShellTaskRunResult = ShellTaskRunAccepted | ShellTaskRunRefused

/** The closed payload shape this slice runs. */
export interface ShellTaskPayload {
  readonly command: string
  readonly run_in_background?: boolean
  readonly timeoutMs?: number
  readonly workdir?: string
}

/** Injected approval adapter: piece 1's compiled-lane `ask → allow` resolver. */
export type ShellTaskApprove = (input: {
  readonly lane: EffectiveIoPolicy
  readonly access: 'read' | 'write'
  readonly locator: string
  readonly scope: ControlOperationScope
  readonly authority: AskApprovalAuthority
}) => Promise<ApprovalTakeoverResult>

export interface ShellTaskRegistryOptions {
  readonly memberIdentity: string
  readonly memberSessionId: string
  readonly policyRevision: string
  readonly revisionNow?: () => string
  readonly terminals: ShellTaskTerminalSurface
  /**
   * The runtime Agent the task PTYs are spawned as. May be absent at
   * construction time (the realm is installed before an Agent exists); call
   * {@link ShellTaskRegistry.bindOwner} with the live Agent before `run`.
   */
  readonly owner?: unknown
  /**
   * The already-compiled-lane approval adapter. Omitted = every `run` is
   * refused `SHELL_TASK_APPROVAL_UNWIRED`; the registry NEVER auto-approves.
   */
  readonly approve?: ShellTaskApprove
  /** Backend type the governed PTY face registered (default: the face's own). */
  readonly backendType?: string
}

export interface ShellTaskRegistry {
  run(request: ShellTaskRunRequest): Promise<ShellTaskRunResult>
  list(): readonly ShellTaskRecord[]
  read(taskId: string, opts?: { readonly offset?: number; readonly count?: number }): {
    readonly text: string
    readonly truncated: boolean
    readonly status: ShellTaskRecord['status']
    readonly taskId: string
  }
  kill(taskId: string, reason?: string): Promise<boolean>
  disposeAll(): Promise<void>
  /** Bind the live runtime Agent after the realm (and registry) exists. */
  bindOwner(owner: unknown): void
  /** The task sessions this registry opened, in spawn order. */
  taskSessions(): readonly string[]
}

/**
 * Fallback PTY backend type when the installation does not inject the one it
 * registered. The real face always receives its own value through
 * {@link ShellTaskRegistryOptions.backendType}; this only keeps a bare registry
 * (unit tests, standalone embedding) spawnable.
 */
const FALLBACK_BACKEND_TYPE = 'governed-pty-shell'

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function closedPayload(payload: unknown): { readonly ok: true; readonly value: ShellTaskPayload } | { readonly ok: false; readonly detail: string } {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, detail: 'the payload must be a closed object' }
  }
  const record = payload as Readonly<Record<string, unknown>>
  const allowed = new Set(['command', 'run_in_background', 'timeoutMs', 'workdir'])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) return { ok: false, detail: `unknown payload field '${key}'` }
  }
  if (!isNonBlank(record['command'])) return { ok: false, detail: "the payload needs a non-blank 'command'" }
  if (record['run_in_background'] !== undefined && typeof record['run_in_background'] !== 'boolean') {
    return { ok: false, detail: "'run_in_background' must be a boolean when present" }
  }
  if (record['timeoutMs'] !== undefined && (typeof record['timeoutMs'] !== 'number' || !Number.isFinite(record['timeoutMs']) || record['timeoutMs'] <= 0)) {
    return { ok: false, detail: "'timeoutMs' must be a positive finite number when present" }
  }
  if (record['workdir'] !== undefined && !isNonBlank(record['workdir'])) {
    return { ok: false, detail: "'workdir' must be a non-blank path when present" }
  }
  return {
    ok: true,
    value: {
      command: record['command'],
      ...(record['run_in_background'] === undefined ? {} : { run_in_background: record['run_in_background'] as boolean }),
      ...(record['timeoutMs'] === undefined ? {} : { timeoutMs: record['timeoutMs'] as number }),
      ...(record['workdir'] === undefined ? {} : { workdir: record['workdir'] as string }),
    },
  }
}

/**
 * The task cwd for the granted locator. A locator that names a file grants its
 * PARENT as the working directory; a directory locator is itself the root. When
 * the path does not exist yet there is nothing to inspect, so the locator is
 * used as the declared root (the lane's own subtree semantics still apply).
 */
function rootOfGrantedLocator(locator: string): string {
  try {
    return statSync(locator).isDirectory() ? locator : dirname(locator)
  } catch {
    return locator
  }
}

function underlyingCodeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code
  return typeof code === 'string' ? code : error instanceof Error ? error.name : 'UNKNOWN'
}

/**
 * Create the per-member shell-task registry. Framework-free: the governed PTY
 * face is injected as a structural subset, so a unit test needs no live host.
 */
export function createShellTaskRegistry(options: ShellTaskRegistryOptions): ShellTaskRegistry {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('createShellTaskRegistry needs its options')
  }
  if (!isNonBlank(options.memberIdentity)) {
    throw new TypeError('createShellTaskRegistry needs a non-blank member identity')
  }
  if (!isNonBlank(options.memberSessionId)) {
    throw new TypeError('createShellTaskRegistry needs the bound member session id')
  }
  if (!isNonBlank(options.policyRevision)) {
    throw new TypeError('createShellTaskRegistry needs a non-blank policy revision')
  }
  if (options.terminals === null || typeof options.terminals !== 'object' || typeof options.terminals.spawnTaskDomain !== 'function') {
    throw new TypeError('createShellTaskRegistry needs the governed PTY surface')
  }

  const revisionNow = typeof options.revisionNow === 'function' ? options.revisionNow : () => options.policyRevision
  const records = new Map<string, ShellTaskRecord>()
  const background = new Map<string, boolean>()
  const operations = new Map<string, ShellTaskSendOperation>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  let owner = options.owner
  let disposed = false
  let sequence = 0

  const expectLive = (): void => {
    if (disposed) throw new ShellTaskRefusal('SHELL_TASK_DISPOSED', 'the shell-task registry was disposed')
  }

  const expectOwner = (): unknown => {
    if (owner === undefined || owner === null) {
      throw new ShellTaskRefusal(
        'SHELL_TASK_OWNER_UNBOUND',
        'no live runtime Agent is bound to this registry; bindOwner(agent) is required before a task can spawn',
      )
    }
    return owner
  }

  const expectRevision = (): void => {
    const now = revisionNow()
    if (now !== options.policyRevision) {
      throw new ShellTaskRefusal(
        'SHELL_TASK_APPROVAL_FAILED',
        `this registry serves policy revision ${JSON.stringify(options.policyRevision)}, but the live revision is ${JSON.stringify(now)}`,
      )
    }
  }

  const snapshot = (record: ShellTaskRecord): ShellTaskRecord => Object.freeze({ ...record, scope: Object.freeze({ ...record.scope }) })

  const setStatus = (
    taskId: string,
    status: ShellTaskRecord['status'],
    extra?: { readonly exitStatus?: number | null; readonly lastOutput?: string },
  ): void => {
    const record = records.get(taskId)
    if (record === undefined || record.status !== 'running') return
    const updated: ShellTaskRecord = {
      ...record,
      status,
      ...(status === 'running' ? {} : { endedAt: Date.now() }),
      ...(extra?.exitStatus === undefined ? {} : { exitStatus: extra.exitStatus }),
      ...(extra?.lastOutput === undefined ? {} : { lastOutput: extra.lastOutput }),
    }
    records.set(taskId, Object.freeze(updated))
    const timer = timers.get(taskId)
    if (timer !== undefined) {
      clearTimeout(timer)
      timers.delete(taskId)
    }
    if (status !== 'running') operations.delete(taskId)
  }

  const refuseFromError = (code: ShellTaskRefusalCode, error: unknown): ShellTaskRefusal => {
    const underlying = underlyingCodeOf(error)
    const detail = error instanceof Error ? error.message : String(error)
    return new ShellTaskRefusal(code, `${underlying}: ${detail}`)
  }

  /**
   * Stop ONE task domain: INTERRUPT the foreground command list first, then
   * close the session.
   *
   * Closing alone is not a stop. The task shell is interactive, and an
   * interactive shell ignores `SIGTERM`, so a close that terminates only the
   * foreground process lets the shell carry on with the rest of an `a; b` list
   * — measured live: `sleep 600; printf ... > sentinel` wrote its sentinel the
   * moment the task was killed, i.e. the caller's "terminate" ran the very
   * command it was supposed to prevent. `SIGINT` is the job-control interrupt:
   * the shell abandons the list instead of advancing to the next command.
   */
  const stopTaskSession = async (liveOwner: unknown, sessionId: string, why: string): Promise<void> => {
    if (typeof options.terminals.signal === 'function') {
      // A session with no foreground group (already exited, or a backend
      // without job control) simply has nothing to interrupt.
      await Promise.resolve(options.terminals.signal(liveOwner, sessionId, 'SIGINT')).catch(() => undefined)
    }
    if (typeof options.terminals.killTask === 'function') {
      await options.terminals.killTask(liveOwner, sessionId, why)
    } else {
      await options.terminals.kill(liveOwner, sessionId, why)
    }
  }

  /** Close ONE running task through the face's task-scoped kill when present. */
  const closeTask = async (taskId: string, reason?: string): Promise<boolean> => {
    expectLive()
    const record = records.get(taskId)
    if (record === undefined) {
      throw new ShellTaskRefusal('SHELL_TASK_UNKNOWN', `no shell task '${taskId}' belongs to this registry`)
    }
    if (record.status !== 'running') return false
    const liveOwner = expectOwner()
    const why = typeof reason === 'string' && reason.trim() !== '' ? reason : 'shell task killed'
    try {
      await stopTaskSession(liveOwner, record.sessionId, why)
    } catch (error) {
      throw refuseFromError('SHELL_TASK_SPAWN_REFUSED', error)
    }
    background.delete(taskId)
    setStatus(taskId, 'killed')
    return true
  }

  return {
    bindOwner(next: unknown): void {
      owner = next
    },

    async run(request: ShellTaskRunRequest): Promise<ShellTaskRunResult> {
      try {
        expectLive()
        if (request === null || typeof request !== 'object') {
          return { ok: false, code: 'SHELL_TASK_PAYLOAD_INVALID', detail: 'the run request must be an object' }
        }
        if (request.toolName !== 'bash') {
          return {
            ok: false,
            code: 'SHELL_TASK_TOOL_UNSUPPORTED',
            detail: `tool '${String(request.toolName)}' is outside this lane's closed set; only 'bash' runs here`,
          }
        }
        const payload = closedPayload(request.payload)
        if (!payload.ok) return { ok: false, code: 'SHELL_TASK_PAYLOAD_INVALID', detail: payload.detail }
        if (request.scope === null || typeof request.scope !== 'object') {
          return { ok: false, code: 'SHELL_TASK_LOCATOR_UNBOUND', detail: 'the request must carry the granted scope' }
        }
        if (request.scope.access !== 'read' && request.scope.access !== 'write') {
          return { ok: false, code: 'SHELL_TASK_LOCATOR_UNBOUND', detail: "the scope axis must be 'read' or 'write'" }
        }
        if (!isNonBlank(request.scope.locator) || !isAbsolute(request.scope.locator)) {
          return {
            ok: false,
            code: 'SHELL_TASK_LOCATOR_UNBOUND',
            detail: 'the granted locator must be an absolute authored locator; a relative one names no task root',
          }
        }
        if (request.lane === null || typeof request.lane !== 'object' || request.lane.memberIdentity !== options.memberIdentity) {
          return {
            ok: false,
            code: 'SHELL_TASK_LANE_MISMATCH',
            detail: `the compiled lane belongs to '${String(request.lane?.memberIdentity)}', not '${options.memberIdentity}'`,
          }
        }
        if (typeof options.approve !== 'function') {
          return {
            ok: false,
            code: 'SHELL_TASK_APPROVAL_UNWIRED',
            detail: 'no compiled-lane approval adapter is injected; a shell task is never auto-approved',
          }
        }
        expectRevision()
        // ONE-SHOT: the injected adapter consults the existing authority exactly
        // once. A refusal happens BEFORE anything is spawned.
        let approval: ApprovalTakeoverResult
        try {
          approval = await options.approve({
            lane: request.lane,
            access: request.scope.access,
            locator: request.scope.locator,
            scope: request.controlScope,
            authority: request.authority,
          })
        } catch (error) {
          const refusal = refuseFromError('SHELL_TASK_APPROVAL_FAILED', error)
          return { ok: false, code: refusal.code, detail: refusal.message }
        }
        if (approval === null || typeof approval !== 'object' || approval.ok !== true) {
          const code = (approval as { code?: unknown } | null)?.code
          const detail = (approval as { detail?: unknown } | null)?.detail
          return {
            ok: false,
            code: typeof code === 'string' ? code : 'SHELL_TASK_APPROVAL_REFUSED',
            detail: typeof detail === 'string' ? detail : 'the compiled-lane approval refused without a detail',
          }
        }
        const approvedLane = approval.value
        if (approvedLane.memberIdentity !== options.memberIdentity) {
          return {
            ok: false,
            code: 'SHELL_TASK_LANE_MISMATCH',
            detail: `the approved lane belongs to '${approvedLane.memberIdentity}', not '${options.memberIdentity}'`,
          }
        }

        const grantedRoot = rootOfGrantedLocator(request.scope.locator)
        let cwd = grantedRoot
        if (payload.value.workdir !== undefined) {
          cwd = isAbsolute(payload.value.workdir) ? resolvePath(payload.value.workdir) : resolvePath(grantedRoot, payload.value.workdir)
          if (!coversLocator(grantedRoot, cwd)) {
            return {
              ok: false,
              code: 'SHELL_TASK_LOCATOR_UNBOUND',
              detail: `workdir '${cwd}' is outside the granted root '${grantedRoot}'`,
            }
          }
        }
        const liveOwner = expectOwner()
        const taskId = `shell-task-${++sequence}`
        const startedAt = Date.now()
        let spawned: Awaited<ReturnType<ShellTaskTerminalSurface['spawnTaskDomain']>>
        try {
          spawned = await options.terminals.spawnTaskDomain(
            liveOwner,
            {
              type: options.backendType ?? FALLBACK_BACKEND_TYPE,
              cwd,
              name: taskId,
            },
            { read: approvedLane.read, write: approvedLane.write, memberIdentity: approvedLane.memberIdentity },
          )
        } catch (error) {
          const refusal = refuseFromError('SHELL_TASK_SPAWN_REFUSED', error)
          return { ok: false, code: refusal.code, detail: refusal.message }
        }
        if (spawned.sessionId === options.memberSessionId) {
          // GUARANTEE 3: a task never lands in the resident shell.
          await options.terminals.kill(liveOwner, spawned.sessionId, 'task domain resolved to the resident session').catch(() => false)
          return {
            ok: false,
            code: 'SHELL_TASK_SPAWN_REFUSED',
            detail: 'the governed PTY face returned the resident session id for a task domain; refusing to send the command there',
          }
        }

        const record: ShellTaskRecord = Object.freeze({
          taskId,
          memberIdentity: options.memberIdentity,
          toolName: 'bash' as const,
          sessionId: spawned.sessionId,
          status: 'running' as const,
          startedAt,
          reason: typeof request.reason === 'string' ? request.reason : '',
          scope: Object.freeze({ locator: request.scope.locator, access: request.scope.access }),
        })
        records.set(taskId, record)
        background.set(taskId, payload.value.run_in_background === true)

        let operation: ShellTaskSendOperation
        try {
          operation = options.terminals.startSend(liveOwner, spawned.sessionId, {
            text: payload.value.command,
            submit: true,
          })
        } catch (error) {
          const refusal = refuseFromError('SHELL_TASK_SEND_REFUSED', error)
          setStatus(taskId, 'failed')
          await options.terminals.kill(liveOwner, spawned.sessionId, 'task command could not be sent').catch(() => false)
          return { ok: false, code: refusal.code, detail: refusal.message }
        }
        operations.set(taskId, operation)
        void operation.done.then(
          (settled) => {
            const status = settled.sessionStatus
            if (status.kind === 'exited') {
              setStatus(taskId, status.exitCode === 0 ? 'completed' : 'failed', { exitStatus: status.exitCode })
              return
            }
            // A persistent shell stays alive after a foreground command; an
            // idle wait means the command returned to the prompt. A background
            // task deliberately keeps `running` until it is killed or exits.
            if (background.get(taskId) !== true && (settled.waitReason === 'inferred_idle' || settled.waitReason === 'stdin_read')) {
              setStatus(taskId, 'completed')
            }
          },
          () => {
            setStatus(taskId, 'failed')
          },
        )
        if (payload.value.timeoutMs !== undefined) {
          const timer = setTimeout(() => {
            void closeTask(taskId, `timeout after ${String(payload.value.timeoutMs)}ms`)
          }, payload.value.timeoutMs)
          timer.unref?.()
          timers.set(taskId, timer)
        }
        return { ok: true, taskId, sessionId: spawned.sessionId, status: 'running', cwd, writeRoot: spawned.writeRoot, mode: spawned.mode }
      } catch (error) {
        if (error instanceof ShellTaskRefusal) return { ok: false, code: error.code, detail: error.message }
        return {
          ok: false,
          code: 'SHELL_TASK_APPROVAL_FAILED',
          detail: error instanceof Error ? error.message : String(error),
        }
      }
    },

    list(): readonly ShellTaskRecord[] {
      return Object.freeze([...records.values()].map(snapshot))
    },

    read(taskId, opts) {
      const record = records.get(taskId)
      if (record === undefined) {
        throw new ShellTaskRefusal('SHELL_TASK_UNKNOWN', `no shell task '${taskId}' belongs to this registry`)
      }
      if (record.status !== 'running') {
        return {
          text: record.lastOutput ?? '',
          truncated: false,
          status: record.status,
          taskId,
        }
      }
      let page: { readonly text: string; readonly truncated: boolean }
      try {
        page = options.terminals.read(expectOwner(), record.sessionId, opts ?? {})
      } catch (error) {
        throw refuseFromError('SHELL_TASK_UNKNOWN', error)
      }
      records.set(taskId, Object.freeze({ ...record, lastOutput: page.text }))
      return { text: page.text, truncated: page.truncated, status: record.status, taskId }
    },

    kill: closeTask,

    async disposeAll(): Promise<void> {
      if (disposed) return
      disposed = true
      for (const [taskId, record] of records) {
        if (record.status !== 'running') continue
        try {
          const liveOwner = owner
          if (liveOwner === undefined || liveOwner === null) continue
          await stopTaskSession(liveOwner, record.sessionId, 'shell-task registry disposed')
        } catch {
          // Best-effort teardown: the realm's own disposal also closes sessions.
        }
        setStatus(taskId, 'killed')
      }
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      operations.clear()
      background.clear()
      records.clear()
    },

    taskSessions(): readonly string[] {
      return Object.freeze([...records.values()].map((record) => record.sessionId))
    },
  }
}
