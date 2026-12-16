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
 *     and the rest of the pinned terminal semantics still work. Completion is
 *     the command's own END marker (`taskMarkers`), never the PTY's idle guess,
 *     so a long silent command stays visible AND killable.
 *  3. ISOLATION: the task gets its OWN PTY session (`spawnTaskDomain`), never
 *     the member's resident shell. A long background task therefore cannot
 *     disturb the member's later PTY calls.
 *  4. VISIBILITY/STOP: `list`, `read` and `kill` address only this registry's
 *     own task sessions.
 *
 * DEFAULT ASYNC: `run` returns as soon as the PTY accepted the command. The
 * record stays `running` until the command's own END marker reports its exit
 * status, the PTY session exits, or the caller kills it; `read` returns the
 * current output snapshot. A shell that merely goes QUIET is never treated as a
 * finished command — see `taskMarkers()` for the live measurement behind it.
 *
 * @module @dsh-agent-team/runtime/team-services/shell-task
 */

import { randomUUID } from 'node:crypto'
import { platform } from 'node:os'
import { closeSync, constants, fstatSync, lstatSync, openSync, statSync } from 'node:fs'
import { dirname, isAbsolute, resolve as resolvePath } from 'node:path'
import type { ControlOperationScope } from '../../control/types.js'
import type {
  ApprovalTakeoverResult,
  AskApprovalAuthority,
} from '../../member-io-policy/src/approval-takeover.js'
import type { EffectiveIoPolicy, PathRuleSet } from '../../member-io-policy/src/types.js'
import { coversLocator } from '../../member-io-policy/src/path-rules.js'
import type { ApprovedTarget, PtySandboxMode } from './terminal-pty.js'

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
  /** Missing, unsupported or ambiguous write target. */
  'SHELL_TASK_LOCATOR_NOT_A_ROOT',
  /**
   * The approved lane's compiled profile does not actually make the granted
   * directory writable (defence in depth: the spawn answered a null/read-only
   * write root). The task domain is killed instead of reporting `running`.
   */
  'SHELL_TASK_WRITE_ROOT_UNAVAILABLE',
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
  taskPolicy?(): { readonly generation: number; readonly effective: Pick<EffectiveIoPolicy, 'read' | 'write'> }
  spawnTaskDomain(
    owner: unknown,
    request: { readonly type: string; readonly cwd: string; readonly name?: string; readonly generation?: number; readonly writeTarget?: string; readonly approvedTarget?: ApprovedTarget },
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
  isTaskSession?(id: string): boolean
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
  readonly cleanupError?: string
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

/** How often the watcher asks the PTY for another observation while silent. */
const WATCH_INTERVAL_MS = 150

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
 * The completion markers ONE task's command is wrapped with.
 *
 * WHY A MARKER AND NOT THE WAIT REASON (2026-12-11, found in the browser
 * end-to-end): the PTY face settles a send when the shell goes quiet
 * (`inferred_idle`), and a long SILENT foreground command goes quiet long
 * before it ends. Measured live: `sleep 300; printf ... > sentinel` was
 * recorded `completed` after 3.2 s, its sentinel appeared 5 minutes later, and
 * `kill` on the already-settled record returned `false` while the command ran
 * on — i.e. the caller lost both the truth and the ability to terminate. The
 * host's own persistent `bash` solves this the same way: wrap the command,
 * and treat only the END marker plus its exit status as completion.
 */
interface TaskMarkers {
  readonly start: string
  readonly end: string
}

function taskMarkers(): TaskMarkers {
  const nonce = randomUUID()
  return {
    start: `__DSH_TEAM_SHELL_TASK_START_${nonce}__`,
    end: `__DSH_TEAM_SHELL_TASK_END_${nonce}:`,
  }
}

/** Quote a command body as ONE bash ANSI-C string, so newlines never split it. */
function quoteForBash(value: string): string {
  return `$'${value
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\r', '\\r')
    .replaceAll('\n', '\\n')
    .replaceAll('\t', '\\t')
    .replaceAll('\u001b', '\\E')}'`
}

/** One physical line: start marker, the command, then END marker + exit code. */
function wrapTaskCommand(command: string, marker: TaskMarkers): string {
  return `printf '%s\\n' '${marker.start}'; eval -- ${quoteForBash(command)}; __dsh_team_shell_ask_status=$?; printf '%s%s\\n' '${marker.end}' "$__dsh_team_shell_ask_status"`
}

/**
 * The exit code the END marker reports, if the snapshot carries one. The echoed
 * wrapper text cannot fabricate completion: the marker source is followed by
 * quote characters there, never by digits.
 */
function finishedAt(text: string, marker: TaskMarkers): { readonly exitCode: number } | undefined {
  const end = text.lastIndexOf(marker.end)
  if (end < 0) return undefined
  const digits = /^(\d+)\r?\n/u.exec(text.slice(end + marker.end.length))?.[1]
  if (digits === undefined) return undefined
  return { exitCode: Number(digits) }
}

/**
 * Drop the wrapper's own text from caller-facing output WITHOUT dropping the
 * command's own bytes.
 *
 * The END marker is appended on the same physical line as the command's last
 * output when the command does not end in a newline (`printf hi` scrolls back as
 * `hi<END>:0`), so filtering whole lines would delete exactly the bytes the
 * caller asked for. The shell's ECHO of our wrapper also contains both markers;
 * that line is the only one whose markers are quoted source, and it is dropped
 * whole. Everything else is trimmed at the marker boundary, so the command's
 * last bytes survive and the status digits never do.
 */
function withoutWrapper(text: string, marker: TaskMarkers): string {
  const kept: string[] = []
  for (const line of text.split('\n')) {
    const start = line.indexOf(marker.start)
    const end = line.indexOf(marker.end)
    if (start >= 0 && end >= 0) continue // the shell's echo of the wrapper line
    if (end >= 0) {
      const prefix = line.slice(0, end)
      if (prefix !== '') kept.push(prefix)
      continue
    }
    if (start >= 0) continue // the printed START line
    kept.push(line)
  }
  return kept.join('\n')
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => { const timer = setTimeout(resolve, ms); timer.unref?.() })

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
  const markers = new Map<string, TaskMarkers>()
  /** Tasks the caller is stopping RIGHT NOW: their PTY exit report is the stop. */
  const closing = new Set<string>()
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
      cleanupError: undefined,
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
    if (status !== 'running') {
      operations.delete(taskId)
      markers.delete(taskId)
    }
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
    if (!options.terminals.taskPolicy && typeof options.terminals.signal === 'function') {
      // A session with no foreground group (already exited, or a backend
      // without job control) simply has nothing to interrupt.
      await Promise.resolve(options.terminals.signal(liveOwner, sessionId, 'SIGINT')).catch(() => undefined)
    }
    if (typeof options.terminals.killTask === 'function') {
      const stopped = await options.terminals.killTask(liveOwner, sessionId, why)
      if (!stopped && options.terminals.isTaskSession?.(sessionId) !== false) throw new Error('terminal cleanup unconfirmed')
    } else {
      await options.terminals.kill(liveOwner, sessionId, why)
    }
  }

  const cleanupFailed = (taskId: string) => {
    const record = records.get(taskId)
    if (record?.status === 'running') {
      records.set(taskId, Object.freeze({ ...record, cleanupError: 'terminal cleanup unconfirmed' }))
    }
  }

  // An exit code describes the foreground command only. Keep kill and timeout
  // live until the terminal face has confirmed disposal of the whole domain.
  const finish = async (taskId: string, sessionId: string, exitStatus?: number | null, lastOutput?: string) => {
    if (closing.has(taskId) || records.get(taskId)?.status !== 'running') return
    closing.add(taskId)
    try {
      await stopTaskSession(expectOwner(), sessionId, 'one-shot command finished')
      setStatus(taskId, exitStatus === 0 ? 'completed' : 'failed', { exitStatus, lastOutput })
    } catch {
      cleanupFailed(taskId)
    } finally {
      closing.delete(taskId)
    }
  }

  /** Close ONE running task through the face's task-scoped kill when present. */
  const closeTask = async (taskId: string, reason?: string): Promise<boolean> => {
    expectLive()
    const record = records.get(taskId)
    if (record === undefined) {
      throw new ShellTaskRefusal('SHELL_TASK_UNKNOWN', `no shell task '${taskId}' belongs to this registry`)
    }
    if (record.status !== 'running' || closing.has(taskId)) return false
    const liveOwner = expectOwner()
    const why = typeof reason === 'string' && reason.trim() !== '' ? reason : 'shell task killed'
    // The stop makes the PTY report an exit (measured live: 137 / SIGKILL). That
    // report IS the caller's stop, so the watcher must not label it `failed`:
    // the intent is recorded BEFORE the session is touched.
    closing.add(taskId)
    try {
      await stopTaskSession(liveOwner, record.sessionId, why)
    } catch (error) {
      closing.delete(taskId)
      cleanupFailed(taskId)
      throw refuseFromError('SHELL_TASK_SPAWN_REFUSED', error)
    }
    setStatus(taskId, 'killed')
    closing.delete(taskId)
    // The watcher may have settled the task DURING the stop (`setStatus` refuses
    // to overwrite a terminal status). Answer what actually landed: a `true` here
    // would claim a kill that did not happen.
    return records.get(taskId)?.status === 'killed'
  }

  /** The live scrollback of ONE task session, or `undefined` when unreadable. */
  const latestText = (sessionId: string): string | undefined => {
    try {
      return options.terminals.read(expectOwner(), sessionId, { offset: 0, count: 2000 }).text
    } catch {
      return undefined
    }
  }

  /**
   * Follow ONE command to its END marker. The record stays `running` while the
   * command is silent, however long that is; it settles only when the marker
   * reports the command's exit status, when the PTY session exits, or when the
   * caller kills it. A quiet shell is never treated as a finished command.
   */
  const watchCommand = async (
    taskId: string,
    sessionId: string,
    marker: TaskMarkers,
    first: ShellTaskSendOperation,
  ): Promise<void> => {
    let operation = first
    for (;;) {
      let settled: Awaited<ShellTaskSendOperation['done']>
      try {
        settled = await operation.done
      } catch {
        // A stop in flight owns the status (see `closeTask`): the session
        // rejecting WHILE we stop it is the stop, not a failed command. The
        // caller's `kill` writes `killed`; labelling this `failed` here would
        // win the first-writer race and report a fabricated outcome.
        if (closing.has(taskId)) return
        await finish(taskId, sessionId)
        return
      }
      // A kill, a timeout or disposal already ended this task; the watcher
      // never overrides that.
      if (records.get(taskId)?.status !== 'running') return
      // A stop in flight owns the status it will write.
      if (closing.has(taskId)) return
      if (settled.sessionStatus.kind === 'exited') {
        const exitCode = settled.sessionStatus.exitCode
        // The command may have printed through its own END marker and exited
        // before the polling tick read it. Keep the scrollback so a later
        // `read` does not answer `''` for a task that clearly printed.
        const exitedText = latestText(sessionId)
        await finish(taskId, sessionId, exitCode, exitedText || undefined)
        return
      }
      const text = latestText(sessionId)
      if (text !== undefined) {
        const finished = finishedAt(text, marker)
        if (finished !== undefined) {
          await finish(taskId, sessionId, finished.exitCode, withoutWrapper(text, marker))
          return
        }
      }
      if (disposed) return
      await pause(WATCH_INTERVAL_MS)
      if (records.get(taskId)?.status !== 'running') return
      let liveOwner: unknown
      try {
        liveOwner = expectOwner()
      } catch {
        return
      }
      try {
        // An empty, unsubmitted send is the face's own "observe again".
        operation = options.terminals.startSend(liveOwner, sessionId, { text: '', submit: false })
      } catch {
        // Same ownership rule as above: a session that dies BECAUSE the caller
        // is stopping it must not be reported as a failed command.
        if (closing.has(taskId)) return
        await finish(taskId, sessionId)
        return
      }
    }
  }

  return {
    bindOwner(next: unknown): void {
      owner = next
    },

    async run(request: ShellTaskRunRequest): Promise<ShellTaskRunResult> {
      let pinned: number | undefined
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
        const current = options.terminals.taskPolicy?.()
        const { locator, access } = request.scope
        let approvedTarget: ApprovedTarget | undefined
        if (current || access === 'write') {
          try {
            // Linux O_PATH keeps the inode alive across approval without reading
            // the file, including write-only targets. No descriptor is inherited.
            if (current && platform() === 'linux') pinned = openSync(locator, 0o10000000 | constants.O_NOFOLLOW)
            const stat = pinned === undefined ? lstatSync(locator, { bigint: true }) : fstatSync(pinned, { bigint: true })
            const kind = stat.isDirectory() ? 'directory' : stat.isFile() && stat.nlink === 1n && current ? 'file' : undefined
            if (!kind) throw new Error('unsupported target')
            if (current) approvedTarget = Object.freeze({ path: locator, kind, dev: String(stat.dev), ino: String(stat.ino), access })
          } catch {
            return {
              ok: false,
              code: 'SHELL_TASK_LOCATOR_NOT_A_ROOT',
              detail: 'a grant requires an existing directory or a supported single regular file',
            }
          }
        }
        const exactFile = approvedTarget?.kind === 'file'
        // ONE-SHOT: the injected adapter consults the existing authority exactly
        // once. A refusal happens BEFORE anything is spawned.
        let approval: ApprovalTakeoverResult
        try {
          approval = await options.approve({
            lane: current ? { ...request.lane, read: current.effective.read, write: current.effective.write } : request.lane,
            access,
            locator,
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

        if (approvedTarget) {
          const now = lstatSync(locator, { bigint: true, throwIfNoEntry: false })
          if (!now || String(now.dev) !== approvedTarget.dev || String(now.ino) !== approvedTarget.ino
            || (exactFile ? !now.isFile() || now.nlink !== 1n : !now.isDirectory())) {
            return { ok: false, code: 'SHELL_TASK_SPAWN_REFUSED', detail: 'approved target changed during approval' }
          }
        }
        const grantedRoot = approvedTarget ? (exactFile ? dirname(locator) : locator) : rootOfGrantedLocator(locator)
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
              ...(current ? { generation: current.generation, approvedTarget } : {}),
              ...(current && access === 'write' ? { writeTarget: locator } : {}),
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

        if (access === 'write') {
          // Defence in depth: the approval moved this ONE locator from `ask` to
          // `allow`, so the deepest containing root must be the granted
          // directory itself. If the compiled profile disagrees, the allow is
          // already spent — but a task that CANNOT perform the approved write
          // must never be reported as `running`.
          // Both halves are checked: the deepest containing root must be able to
          // write the granted locator AND the directory the task actually starts
          // in (a payload `workdir` may be a deeper subdirectory; the OS profile
          // has one writable root, so a profile that cannot write the cwd cannot
          // run the approved write either).
          if (
            spawned.writeRoot === null
            || spawned.mode === 'read-only'
            || !coversLocator(spawned.writeRoot, locator)
            || (!exactFile && !coversLocator(spawned.writeRoot, cwd))
          ) {
            await options.terminals.kill(liveOwner, spawned.sessionId, 'the compiled profile cannot write the granted root').catch(() => false)
            return {
              ok: false,
              code: 'SHELL_TASK_WRITE_ROOT_UNAVAILABLE',
              detail: `the compiled task profile cannot write '${locator}' (cwd '${cwd}') `
                + `(writeRoot=${spawned.writeRoot === null ? 'null' : `'${spawned.writeRoot}'`}, mode=${spawned.mode}); `
                + 'the one-shot allow was consumed and no command was sent',
            }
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
          scope: Object.freeze({ locator, access }),
        })
        records.set(taskId, record)
        const marker = taskMarkers()
        markers.set(taskId, marker)

        let operation: ShellTaskSendOperation
        try {
          operation = options.terminals.startSend(liveOwner, spawned.sessionId, {
            text: wrapTaskCommand(payload.value.command, marker),
            submit: true,
          })
        } catch (error) {
          const refusal = refuseFromError('SHELL_TASK_SEND_REFUSED', error)
          await finish(taskId, spawned.sessionId)
          return { ok: false, code: refusal.code, detail: refusal.message }
        }
        operations.set(taskId, operation)
        void watchCommand(taskId, spawned.sessionId, marker, operation)
        if (payload.value.timeoutMs !== undefined) {
          const timer = setTimeout(() => {
            void closeTask(taskId, `timeout after ${String(payload.value.timeoutMs)}ms`).catch(() => cleanupFailed(taskId))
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
      } finally {
        if (pinned !== undefined) closeSync(pinned)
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
      const marker = markers.get(taskId)
      const text = marker === undefined ? page.text : withoutWrapper(page.text, marker)
      records.set(taskId, Object.freeze({ ...record, lastOutput: text }))
      return { text, truncated: page.truncated, status: record.status, taskId }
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
      markers.clear()
      closing.clear()
      records.clear()
    },

    taskSessions(): readonly string[] {
      return Object.freeze([...records.values()].map((record) => record.sessionId))
    },
  }
}
