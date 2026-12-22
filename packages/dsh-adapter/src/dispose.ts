import { openSession } from '@dsh-agent-team/execution'
import { createSearchBridge, programEntries } from './services.ts'
import type { Agent, Binding, Installation, ProgramName, TerminalService } from './services.ts'
import type { Receipt, RunCall, Session } from '@dsh-agent-team/execution'
import type { Context, ToolKey } from '@dsh-agent-team/policy'

export type ResidentWaitReason = 'stdin_read' | 'inferred_idle' | 'timeout' | 'session_exit'
export type ResidentSessionStatus =
  | Readonly<{ kind: 'running' }>
  | Readonly<{ kind: 'exited'; exitCode: number | null; signal: NodeJS.Signals | null }>

export type ResidentSendRequest = Readonly<{
  text: string
  submit: boolean
  signal?: AbortSignal
}>

export type ResidentSendRead = Readonly<{ delta: string; truncated: boolean }>

export type ResidentSendResult = Readonly<{
  viewport: string
  waitReason: ResidentWaitReason
  sessionStatus: ResidentSessionStatus
  truncated: boolean
}>

export type ResidentSendOperation = Readonly<{
  done: Promise<ResidentSendResult>
  readOutput(): ResidentSendRead
  cancel(): boolean
}>

export type ResidentReadRequest = Readonly<{ offset?: number; count?: number }>

export type ResidentReadResult = Readonly<{
  text: string
  totalLines: number
  lineBegin: number
  lineEnd: number
  truncated: boolean
}>

export type ResidentInitialOutput = Readonly<{ text: string; truncated: boolean }>

export type ResidentBridge = Readonly<{
  output(chunk: string): void
  exited(code: number): void
  startSend(request: ResidentSendRequest): ResidentSendOperation
  read(request?: ResidentReadRequest): ResidentReadResult
  status(): ResidentSessionStatus
  close(reason: string): Promise<void>
  takeInitialOutput(): ResidentInitialOutput
}>

type TailEntry = { text: string; bytes: number }

function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, 'utf8')
}

function dropUtf8Prefix(text: string, minimumBytes: number): Readonly<{ text: string; bytes: number }> {
  let index = 0
  let bytes = 0
  while (index < text.length && bytes < minimumBytes) {
    const unit = text.charCodeAt(index)
    if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < text.length) {
      const low = text.charCodeAt(index + 1)
      if (low >= 0xdc00 && low <= 0xdfff) {
        index += 2
        bytes += 4
        continue
      }
    }
    index += 1
    bytes += unit <= 0x7f ? 1 : unit <= 0x7ff ? 2 : 3
  }
  return { text: text.slice(index), bytes }
}

class Utf8Tail {
  private entries: TailEntry[] = []
  private totalBytes = 0

  private readonly limitBytes: number
  constructor(limitBytes: number) { this.limitBytes = limitBytes }

  get size(): number {
    return this.totalBytes
  }

  append(chunk: string): boolean {
    if (chunk.length === 0) return false
    if (this.limitBytes === 0) {
      this.clear()
      return true
    }
    const index = this.entries.length - 1
    const last = index >= 0 ? this.entries[index] : undefined
    if (last !== undefined && last.text.length > 0) {
      const finalUnit = last.text.charCodeAt(last.text.length - 1)
      const initialUnit = chunk.charCodeAt(0)
      if (finalUnit >= 0xd800 && finalUnit <= 0xdbff && initialUnit >= 0xdc00 && initialUnit <= 0xdfff) {
        const combined = last.text + chunk
        const bytes = utf8Bytes(combined)
        this.totalBytes += bytes - last.bytes
        this.entries[index] = { text: combined, bytes }
        return this.trim()
      }
    }
    const bytes = utf8Bytes(chunk)
    this.entries.push({ text: chunk, bytes })
    this.totalBytes += bytes
    return this.trim()
  }

  value(): string {
    if (this.entries.length === 0) return ''
    if (this.entries.length === 1) return this.entries[0]?.text ?? ''
    return this.entries.map(entry => entry.text).join('')
  }

  take(): string {
    const value = this.value()
    this.clear()
    return value
  }

  clear(): void {
    this.entries = []
    this.totalBytes = 0
  }

  private trim(): boolean {
    let dropped = false
    while (this.totalBytes > this.limitBytes) {
      const first = this.entries[0]
      if (first === undefined) {
        this.totalBytes = 0
        break
      }
      const excess = this.totalBytes - this.limitBytes
      if (first.bytes <= excess) {
        this.entries.shift()
        this.totalBytes -= first.bytes
      } else {
        const cut = dropUtf8Prefix(first.text, excess)
        if (cut.text.length === 0) this.entries.shift()
        else this.entries[0] = { text: cut.text, bytes: first.bytes - cut.bytes }
        this.totalBytes -= cut.bytes
      }
      dropped = true
    }
    return dropped
  }
}

interface ActiveOperation extends ResidentSendOperation {
  settled: boolean
  truncated: boolean
  cancelRequested: boolean
  timer: ReturnType<typeof setTimeout> | undefined
  detachAbort: (() => void) | undefined
  resolve: (result: ResidentSendResult) => void
  reject: (error: Error) => void
}

const SERVICE = 'pty'
const CALL_TTL_MS = 60_000
const OUTPUT_BYTE_LIMIT = 1_048_576
const SCROLLBACK_LINE_LIMIT = 2048
const INITIAL_IDLE_MS = 250
const IDLE_MS = 150
const EMPTY_SEND_READ: ResidentSendRead = Object.freeze({ delta: '', truncated: false })
const EXITED_STATUS: ResidentSessionStatus = Object.freeze({ kind: 'exited', exitCode: null, signal: null })

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function createResidentBridge(
  session: Session,
  context: Context,
  key: ToolKey,
  current: () => boolean,
): ResidentBridge {
  let closing = false
  let closed = false
  let closePromise: Promise<void> | undefined
  let currentStatus: ResidentSessionStatus = { kind: 'running' }
  let active: ActiveOperation | undefined
  let sequence = 0

  const scrollback: string[] = []
  let scrollbackBytes = 0
  let scrollbackDropped = false
  let skipLineFeed = false
  const partial = new Utf8Tail(OUTPUT_BYTE_LIMIT)
  const unread = new Utf8Tail(OUTPUT_BYTE_LIMIT)
  let unreadTruncated = false

  function snapshotStatus(): ResidentSessionStatus {
    return currentStatus.kind === 'running'
      ? { kind: 'running' }
      : { kind: 'exited', exitCode: currentStatus.exitCode, signal: currentStatus.signal }
  }

  function evictOldestLine(): void {
    const removed = scrollback.shift()
    if (removed === undefined) return
    scrollbackBytes -= utf8Bytes(removed) + 1
    scrollbackDropped = true
  }

  function fitHistory(): void {
    while (scrollback.length > 0 && scrollbackBytes + partial.size > OUTPUT_BYTE_LIMIT) {
      evictOldestLine()
    }
  }

  function pushLine(line: string): void {
    scrollback.push(line)
    scrollbackBytes += utf8Bytes(line) + 1
    while (scrollback.length > SCROLLBACK_LINE_LIMIT || scrollbackBytes + partial.size > OUTPUT_BYTE_LIMIT) {
      evictOldestLine()
    }
  }

  function appendPartial(text: string): void {
    if (text.length === 0) return
    if (partial.append(text)) scrollbackDropped = true
    fitHistory()
  }

  function appendScrollback(chunk: string): void {
    let start = 0
    if (skipLineFeed) {
      skipLineFeed = false
      if (chunk.charCodeAt(0) === 0x0a) start = 1
    }
    let segmentStart = start
    for (let index = start; index < chunk.length; index += 1) {
      const code = chunk.charCodeAt(index)
      if (code !== 0x0a && code !== 0x0d) continue
      if (index > segmentStart) appendPartial(chunk.slice(segmentStart, index))
      pushLine(partial.take())
      if (code === 0x0d) {
        if (index + 1 < chunk.length) {
          if (chunk.charCodeAt(index + 1) === 0x0a) index += 1
        } else {
          skipLineFeed = true
        }
      }
      segmentStart = index + 1
    }
    if (segmentStart < chunk.length) appendPartial(chunk.slice(segmentStart))
  }

  function settle(operation: ActiveOperation, waitReason: ResidentWaitReason): void {
    if (operation.settled) return
    operation.settled = true
    if (operation.timer !== undefined) {
      clearTimeout(operation.timer)
      operation.timer = undefined
    }
    if (operation.detachAbort !== undefined) {
      operation.detachAbort()
      operation.detachAbort = undefined
    }
    if (active === operation) active = undefined
    const viewport = unread.take()
    const truncated = operation.truncated || unreadTruncated
    unreadTruncated = false
    operation.resolve(Object.freeze({
      viewport,
      waitReason,
      sessionStatus: snapshotStatus(),
      truncated,
    }))
  }

  function arm(operation: ActiveOperation, delay: number): void {
    if (operation.settled) return
    if (operation.timer !== undefined) clearTimeout(operation.timer)
    operation.timer = setTimeout(() => {
      operation.timer = undefined
      settle(operation, 'inferred_idle')
    }, delay)
  }

  function touch(operation: ActiveOperation): void {
    if (operation.settled || closing) return
    arm(operation, IDLE_MS)
  }

  function collect(chunk: string): void {
    if (closed || typeof chunk !== 'string' || chunk.length === 0) return
    if (unread.append(chunk)) unreadTruncated = true
    appendScrollback(chunk)
    if (!closing && active !== undefined) touch(active)
  }

  function unavailable(): void {
    if (currentStatus.kind === 'running') currentStatus = EXITED_STATUS
    if (active !== undefined) settle(active, 'session_exit')
  }

  function nextCallId(): string {
    sequence += 1
    return `resident-pty-${Date.now().toString(36)}-${sequence.toString(36)}`
  }

  function dispatch(data: string): void {
    if (closed || closing || currentStatus.kind !== 'running') {
      unavailable()
      return
    }
    const call: RunCall = Object.freeze({
      context,
      key,
      service: SERVICE,
      callId: nextCallId(),
      deadline: Date.now() + CALL_TTL_MS,
      kind: 'send',
      data,
    })
    let allowed = false
    try {
      allowed = current()
    } catch {
      allowed = false
    }
    if (!allowed) {
      unavailable()
      return
    }
    let pendingReceipt: Promise<Receipt>
    try {
      pendingReceipt = session.run(call)
    } catch {
      unavailable()
      return
    }
    void pendingReceipt.then(receipt => {
      if (!closing && receipt.kind !== 'sent') unavailable()
    }, () => {
      if (!closing) unavailable()
    })
  }

  function startSend(request: ResidentSendRequest): ResidentSendOperation {
    if (closed || closing || currentStatus.kind !== 'running') {
      throw new Error('resident terminal session is closed')
    }
    if (active !== undefined) throw new Error('resident terminal send is already active')
    if (!request || typeof request !== 'object' || typeof request.text !== 'string' || typeof request.submit !== 'boolean') {
      throw new TypeError('invalid terminal send request')
    }
    const signal = request.signal
    if (signal !== undefined) {
      let valid = false
      try {
        valid = signal instanceof AbortSignal
      } catch {
        valid = false
      }
      if (!valid) throw new TypeError('invalid terminal send signal')
    }

    const { promise: done, resolve, reject } = Promise.withResolvers<ResidentSendResult>()
    const operation: ActiveOperation = {
      done,
      resolve, reject,
      settled: false,
      truncated: false,
      cancelRequested: false,
      timer: undefined,
      detachAbort: undefined,
      readOutput(): ResidentSendRead {
        if (operation.settled) return EMPTY_SEND_READ
        const delta = unread.take()
        const truncated = unreadTruncated
        unreadTruncated = false
        if (truncated) operation.truncated = true
        return Object.freeze({ delta, truncated })
      },
      cancel(): boolean {
        if (operation.settled) return false
        if (!operation.cancelRequested) {
          operation.cancelRequested = true
          if (!closed && !closing) dispatch('\u0003')
        }
        return true
      },
    }

    active = operation
    arm(operation, INITIAL_IDLE_MS)
    if (signal !== undefined) {
      if (signal.aborted) {
        settle(operation, 'timeout')
        return operation
      }
      const onAbort = (): void => {
        if (operation.settled || closing) return
        operation.cancel()
        settle(operation, 'timeout')
      }
      signal.addEventListener('abort', onAbort, { once: true })
      operation.detachAbort = () => signal.removeEventListener('abort', onAbort)
    }

    const data = request.text + (request.submit ? '\n' : '')
    if (!signal?.aborted && data.length > 0) dispatch(data)
    return operation
  }

  function read(request?: ResidentReadRequest): ResidentReadResult {
    const options = request !== null && typeof request === 'object' ? request : undefined
    const requestedOffset = options !== undefined && nonNegativeInteger(options.offset) ? options.offset : 0
    const requestedCount = options !== undefined && nonNegativeInteger(options.count)
      ? options.count
      : SCROLLBACK_LINE_LIMIT
    const lines = [...scrollback, partial.value()]
    const totalLines = lines.length
    const offset = Math.min(requestedOffset, totalLines)
    const count = Math.min(requestedCount, SCROLLBACK_LINE_LIMIT)
    const end = Math.max(0, totalLines - offset)
    const begin = Math.max(0, end - count)
    const page = lines.slice(begin, end)
    return {
      text: page.join('\n'),
      totalLines,
      lineBegin: totalLines - end,
      lineEnd: totalLines - begin,
      truncated: scrollbackDropped || begin > 0 || (requestedCount > count && page.length === count),
    }
  }

  function close(reason: string): Promise<void> {
    if (closePromise !== undefined) return closePromise
    closing = true
    if (active !== undefined) {
      if (active.timer !== undefined) {
        clearTimeout(active.timer)
        active.timer = undefined
      }
      if (active.detachAbort !== undefined) {
        active.detachAbort()
        active.detachAbort = undefined
      }
    }
    const attempt = (async (): Promise<void> => {
      let result: 'stopped' | 'unknown' = 'unknown'
      try {
        result = await session.close()
      } catch {
        result = 'unknown'
      }
      if (result !== 'stopped') {
        const error = new Error('resident terminal cleanup was not confirmed: ' + reason)
        if (active) { active.settled = true; active.reject(error); active = undefined }
        throw error
      }
      if (currentStatus.kind === 'running') currentStatus = EXITED_STATUS
      closed = true
      if (active !== undefined) settle(active, 'session_exit')
    })()
    closePromise = attempt
    void attempt.then(undefined, () => {
      if (closePromise === attempt) closePromise = undefined
    })
    return attempt
  }

  function takeInitialOutput(): ResidentInitialOutput {
    const text = unread.take()
    const truncated = unreadTruncated
    unreadTruncated = false
    return Object.freeze({ text, truncated })
  }

  return Object.freeze({
    output: collect,
    exited(code: number) {
      if (closing || closed || currentStatus.kind !== 'running') return
      currentStatus = { kind: 'exited', exitCode: code, signal: null }
      if (active) settle(active, 'session_exit')
    },
    startSend,
    read,
    status: snapshotStatus,
    close,
    takeInitialOutput,
  })
}

// A service call must end before its registration can be released.
// Each registration owns just the work it passed to the native provider.
export function webLifetime() {
  const active = new Map<AbortController, { owner: object; done: Promise<void> }>()
  let suspended = false

  function revoke(owner?: object): Promise<void> {
    const calls = [...active].filter(([, v]) => owner === undefined || owner === v.owner)
    for (const [abort] of calls) abort.abort()
    return Promise.all(calls.map(([, v]) => v.done)).then(() => undefined)
  }

  async function run(owner: object, caller: unknown, invoke: (signal: AbortSignal) => unknown): Promise<unknown> {
    if (suspended || (caller !== undefined && !(caller instanceof AbortSignal))) {
      throw new Error('managed web refused')
    }
    const control = new AbortController()
    const signal = caller === undefined ? control.signal : AbortSignal.any([control.signal, caller])
    signal.throwIfAborted()
    let resolve!: () => void
    const promise = new Promise<void>(finish => { resolve = finish })
    active.set(control, { owner, done: promise })
    try {
      const result = await invoke(signal)
      signal.throwIfAborted()
      return result
    } finally {
      active.delete(control)
      resolve()
    }
  }

  return {
    run,
    revoke: (owner: object) => revoke(owner),
    suspend() {
      suspended = true
      return revoke()
    },
  }
}

// Only the owning session can publish its terminal through the host. A
// retired generation holds the next start until the OS confirms cleanup.
export type NativeSession = Readonly<{
  session: Session
  programs: readonly ProgramName[]
  search?: ReturnType<typeof createSearchBridge>
  glob?: ReturnType<typeof createSearchBridge>
  terminal?: ResidentBridge
  ready(): Promise<void>
  running(): boolean
  close(): Promise<void>
}>

export function nativeLifetime(programs: Installation | undefined) {
  // A replacement may not overtake any retiring process in its trust domain.
  const stopping = new Map<string, Promise<void>>()
  const checks = new Set<() => void>()
  let timer: ReturnType<typeof setInterval> | undefined
  function monitor(check: () => void): void {
    checks.add(check)
    timer ??= setInterval(() => { for (const run of checks) run() }, 1000).unref()
  }
  function forget(check: () => void): void {
    checks.delete(check)
    if (!checks.size) { clearInterval(timer); timer = undefined }
  }

  function open(binding: Binding, current: () => boolean): NativeSession {
    const selected: ProgramName[] = []
    for (const { capability } of binding.snapshot.tools) {
      if (capability.executor !== 'process' && capability.executor !== 'terminal') continue
      const { name, owner, source } = capability.key
      if (name !== 'grep' && name !== 'glob' && name !== 'bash') throw new Error('unsupported program')
      const expected = programs?.[name]?.capability
      if (!expected || expected.key.owner !== owner || expected.key.source !== source ||
          expected.key.name !== name || expected.service !== capability.service || expected.executor !== capability.executor) {
        throw new Error('unregistered program')
      }
      selected.push(name)
    }

    let resident: ResidentBridge | undefined
    const context = binding.context
    const id = context.subject.product === 'guard' ? context.workspace : context.subject.session
    const entries = selected.length && programs
      ? programEntries(programs, selected, binding, {
          output: data => resident?.output(data),
          onExit: code => resident?.exited(code),
        })
      : undefined
    const session = openSession(context, binding.snapshot, entries ? { entries } : undefined)
    const previous = stopping.get(id)
    let running = !entries && !previous, closed = false
    let end: Promise<void> | undefined
    const active = () => !closed && running && current()
    const bridgeFor = (name: 'grep' | 'glob') => {
      if (!selected.includes(name)) return undefined
      const program = programs?.[name]
      return program === undefined
        ? undefined
        : createSearchBridge(session, context, program.capability.key, active, program.path,
            context.workspace, program.invokedAs)
    }
    const search = bridgeFor('grep')
    const glob = bridgeFor('glob')
    if (selected.includes('bash') && programs?.bash) {
      resident = createResidentBridge(session, context, programs.bash.capability.key, active)
    }

    async function preflight(): Promise<void> {
      for (const [name, program] of [['grep', programs?.grep], ['glob', programs?.glob]] as const) {
        if (!program || !selected.includes(name)) continue
        // Verify the real selected sandbox and runtime before advertising the tool.
        // No user argument, work file or model request participates in this probe.
        const result = await session.run({
          context, key: program.capability.key, service: 'search',
          kind: 'process', args: ['--version'], callId: name + '-preflight', deadline: Date.now() + 10000,
        })
        if (result.kind !== 'exit' || result.code !== 0 || !/^ripgrep\s/.test(result.output)) {
          throw new Error('search runtime unavailable')
        }
      }
    }

    const close = (): Promise<void> => {
      if (end) return end
      closed = true
      forget(watch)
      // Stop accepting input synchronously. Wait for actual process cleanup,
      // including the prior generation if cancellation races a restart.
      const stop = resident ? resident.close('managed session retired') : session.close().then(status => {
        if (status !== 'stopped') throw new Error('managed cleanup could not be verified')
      })
      end = Promise.all([stopping.get(id), stop]).then(() => undefined)
      if (entries || previous) {
        stopping.set(id, end)
        void end.then(() => { if (stopping.get(id) === end) stopping.delete(id) }, () => undefined)
      }
      return end
    }

    const started = running ? Promise.resolve() : Promise.resolve(previous).then(async () => {
      if (closed || !current()) throw new Error('managed launch cancelled')
      await session.start()
      await preflight()
      if (closed || !current()) throw new Error('managed session changed during launch')
      running = true
      if (resident) monitor(watch)
    })
    void started.catch(() => close()).catch(() => undefined)
    const live = () => running && !closed && (!resident || resident.status().kind === 'running')
    async function ready(): Promise<void> {
      try {
        await started
        // start() is idempotent and rejects after the resident process exits.
        if (resident) await session.start()
        if (!live() || !current()) throw new Error('managed session unavailable')
      } catch (error) {
        await close()
        throw error
      }
    }
    function watch() { void ready().catch(() => undefined) }

    return Object.freeze({
      session, programs: selected, ready, close, running: live,
      ...(search ? { search } : {}), ...(glob ? { glob } : {}), ...(resident ? { terminal: resident } : {}),
    })
  }

  // rc31's persistent bash caches a host terminal ID for the life of the
  // agent. This identity routes calls only. Each generation owns its own
  // process, buffers and command operations, which never cross a handoff.
  type Publication = { id: string; session?: NativeSession }
  const published = new Map<Agent, Publication>()
  // rc31 caches its public terminal ID. Change the backing generation only
  // at the start of an admitted bash call, never from an old handle's methods.
  function select(agent: Agent, session: NativeSession) {
    const publication = published.get(agent)
    if (publication) publication.session = session
  }
  function detach(agent: Agent, session: NativeSession) {
    const publication = published.get(agent)
    if (publication?.session === session) delete publication.session
  }
  function publish(agent: Agent, id: string, dispatch: (finalRead: boolean) => NativeSession, current: () => NativeSession | undefined) {
    if (!id || published.has(agent)) throw new Error('duplicate managed terminal')
    const session = dispatch(false)
    if (session !== current() || !session.terminal) throw new Error('managed terminal unavailable')
    const publication: Publication = { id, session }
    const selected = () =>
      published.get(agent) === publication && current() === publication.session ? publication.session : undefined
    const terminal = (finalRead = false) => {
      const active = selected()
      if (!active?.terminal || dispatch(finalRead) !== active) throw new Error('managed terminal retired')
      return active.terminal
    }
    const initial = session.terminal.takeInitialOutput()
    published.set(agent, publication)
    return Object.freeze({
      motd: initial.text,
      startSend: (request: ResidentSendRequest) => terminal().startSend(request),
      read: (request: ResidentReadRequest) => terminal(true).read(request),
      status() {
        const active = selected()
        // An idle send may be followed by a real exit before rc31 polls again.
        const status = active?.terminal?.status()
        return status && (status.kind === 'exited' || active?.running()) ? status : EXITED_STATUS
      },
      async signal() { throw new Error('managed terminal signal unsupported') },
      async close() {
        if (published.get(agent) !== publication) return
        const target = publication.session
        await selected()?.close()
        if (published.get(agent) === publication && publication.session === target) published.delete(agent)
      },
    })
  }
  async function drain(terminals?: TerminalService) {
    const closing = [...stopping.values()]
    if (terminals) {
      for (const [owner, { id }] of published) {
        closing.push(terminals.kill(owner, id, 'managed preset disposed').then(() => undefined))
      }
    }
    const results = await Promise.allSettled(closing)
    if (results.some(item => item.status === 'rejected')) throw new Error('managed cleanup failed')
  }
  return { open, publish, select, detach, drain }
}
