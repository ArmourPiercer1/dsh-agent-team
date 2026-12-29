import { types } from 'node:util'
import { launchRequirements, type Context, type Snapshot, type ToolKey } from '@dsh-agent-team/policy'
import { prepareOneShot, type Grant } from './one-shot.ts'
import { planLaunch, type LaunchPlan, type LaunchSpec } from './sandbox/plan.ts'
import { spawnSandbox, type Child, type Done } from './process.ts'

export type RuntimeConfig = Readonly<{ namespaceProvider?: 'bwrap' | 'unshare'; programLink?: true; helper: string; helperSha256: string; program: string; cwd: string
  executables: readonly string[]; protectedRoots: readonly string[]; maxOutputBytes?: number; output?: (chunk: string) => void
  onExit?: (code: number) => void }>
export type ServiceEntry = Readonly<{ key: ToolKey; runtime: RuntimeConfig; resident?: boolean }>
export type TemporaryBridge = Readonly<{ prepare: (request: Readonly<{
  context: Context; key: ToolKey; service: string; callId: string; data: string; deadline: number
}>) => Readonly<{ grant: Grant; consume: () => boolean }> | undefined }>
export type Services = Readonly<{ entries: readonly ServiceEntry[]; temporary?: TemporaryBridge }>
export type RunCall = Readonly<{ context: Context; key: ToolKey; service: string; callId: string; deadline: number
  kind: 'process' | 'send' | 'temporary'; args?: readonly string[]; data?: string; signal?: AbortSignal }>
export type Receipt = Readonly<{ kind: Done['kind'] | 'sent'; code: number | null; output: string; truncated: boolean }>

type Fields = Readonly<Record<string, unknown>>
type Service = Readonly<{ id: string; key: ToolKey; runtime: RuntimeConfig; resident: boolean }>
type Normalized = Readonly<{ entries: ReadonlyMap<string, Service>; temporary: TemporaryBridge | undefined }>
type Active = Readonly<{ controller: AbortController; settled: Promise<void> }>
type Control = Readonly<{ controller: AbortController; dispose: () => void }>
type Terminal = { readonly id: string; readonly child: Child; readonly completion: Promise<Done>; readonly gate: { open: boolean }
  ready: boolean; done: Done | undefined; stopping: boolean; stop: Promise<Done> | undefined }
type Pending = { readonly child: Child; readonly completion: Promise<Done>; stopping: boolean; stop: Promise<Done> | undefined }
type Call = Readonly<{ kind: RunCall['kind']; service: string; callId: string; deadline: number; args: readonly string[]
  data: string | undefined; signal: AbortSignal | undefined }>
type Prepared = Readonly<{ grant: Grant; consume: () => boolean; cancel: (() => void) | undefined }>
type Captured = Readonly<{ key: ToolKey; call: Call }>
type Invocations = Readonly<{ start(): Promise<void>; run(call: RunCall): Promise<Receipt>; close(): Promise<'stopped' | 'unknown'> }>
type TemporaryRequest = Parameters<TemporaryBridge['prepare']>[0]
type RawPrepared = ReturnType<TemporaryBridge['prepare']>
type StopRecord = { child: Child; stop: Promise<Done> | undefined }
type ConsumeOutcome = 'committed' | 'refused' | 'unknown'
const EMPTY_SERVICES: Services = Object.freeze({ entries: Object.freeze([]) })
const EMPTY: readonly string[] = Object.freeze([])
const STOPPED_DONE: Done = Object.freeze({ kind: 'stopped', code: null, output: '', truncated: false })
const UNKNOWN_DONE: Done = Object.freeze({ kind: 'unknown', code: null, output: '', truncated: false })
const STOPPED: Receipt = STOPPED_DONE
const UNKNOWN: Receipt = UNKNOWN_DONE
const SENT: Receipt = Object.freeze({ kind: 'sent', code: null, output: '', truncated: false })

function invalid(): never { throw new Error('invalid runtime configuration') }
function nonempty(value: unknown): value is string { return typeof value === 'string' && value.length > 0 }
function own(value: unknown): Fields | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || types.isProxy(value)) return undefined
  try {
    const out: Record<string, unknown> = Object.create(null)
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') return undefined
      const desc = Object.getOwnPropertyDescriptor(value, key)
      if (!desc || !('value' in desc)) return undefined
      Object.defineProperty(out, key, { value: desc.value, enumerable: true, configurable: true, writable: true })
    }
    return out
  } catch { return undefined }
}
function list(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || types.isProxy(value)) return undefined
  try {
    const size = Object.getOwnPropertyDescriptor(value, 'length')?.value
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return undefined
    const out: unknown[] = []
    for (let index = 0; index < size; index += 1) {
      const desc = Object.getOwnPropertyDescriptor(value, String(index))
      if (!desc || !('value' in desc)) return undefined
      out.push(desc.value)
    }
    return out
  } catch { return undefined }
}
function exact(value: unknown, required: readonly string[], optional: readonly string[] = []): Fields | undefined {
  const fields = own(value)
  if (!fields) return undefined
  const keys = Object.keys(fields)
  const valid = required.every(key => Object.hasOwn(fields, key)) && keys.every(key => required.includes(key) || optional.includes(key))
  return valid ? fields : undefined
}
function texts(value: unknown, strict: boolean): readonly string[] | undefined {
  const items = list(value)
  if (!items) return undefined
  const out: string[] = []
  for (const item of items) {
    if (typeof item !== 'string' || (strict && item.length === 0)) return undefined
    out.push(item)
  }
  return Object.freeze(out)
}
function checkedList(value: unknown): readonly string[] {
  const items = texts(value, true)
  if (!items) invalid()
  return items
}
function checkedKey(value: unknown): ToolKey {
  const fields = exact(value, ['source', 'owner', 'name'])
  if (!fields) invalid()
  const { source, owner, name } = fields
  if (!nonempty(source) || !nonempty(owner) || !nonempty(name)) invalid()
  return Object.freeze({ source, owner, name })
}
function keyId(key: ToolKey): string { return JSON.stringify([key.source, key.owner, key.name]) }
function sameKey(left: ToolKey, right: ToolKey): boolean {
  return left.source === right.source && left.owner === right.owner && left.name === right.name
}
function checkedRuntime(value: unknown): RuntimeConfig {
  const fields = exact(value, ['helper', 'helperSha256', 'program', 'cwd', 'executables', 'protectedRoots'],
    ['namespaceProvider', 'programLink', 'maxOutputBytes', 'output', 'onExit'])
  if (!fields) invalid()
  const { helper, helperSha256, program, cwd, executables, protectedRoots, namespaceProvider, maxOutputBytes, output, onExit } = fields
  if (!nonempty(helper) || !nonempty(helperSha256) || !/^[0-9a-f]{64}$/i.test(helperSha256)) invalid()
  if (!nonempty(program) || !nonempty(cwd)) invalid()
  if (fields.programLink !== undefined && (fields.programLink !== true || namespaceProvider !== 'bwrap')) invalid()
  if (namespaceProvider !== undefined && namespaceProvider !== 'bwrap' && namespaceProvider !== 'unshare') invalid()
  if (maxOutputBytes !== undefined && (typeof maxOutputBytes !== 'number' || !Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 0)) invalid()
  if (onExit !== undefined && typeof onExit !== 'function') invalid()
  if (output !== undefined && typeof output !== 'function') invalid()
  return Object.freeze({ helper, helperSha256, program, cwd, executables: checkedList(executables), protectedRoots: checkedList(protectedRoots),
    ...(fields.programLink === true ? { programLink: true as const } : {}),
    ...(namespaceProvider === undefined ? {} : { namespaceProvider: namespaceProvider as 'bwrap' | 'unshare' }),
    ...(maxOutputBytes === undefined ? {} : { maxOutputBytes: maxOutputBytes as number }),
    ...(onExit === undefined ? {} : { onExit: onExit as (code: number) => void }),
    ...(output === undefined ? {} : { output: output as (chunk: string) => void }) })
}
function checkedTemporary(value: unknown): TemporaryBridge {
  const fields = exact(value, ['prepare'])
  const prepare = fields?.prepare
  if (typeof prepare !== 'function' || types.isProxy(prepare)) invalid()
  return Object.freeze({
    prepare: (request: TemporaryRequest): RawPrepared => Reflect.apply(prepare, value, [request]) as RawPrepared,
  })
}
function checkedServices(value: unknown, snapshot: Snapshot): Normalized {
  const fields = exact(value, ['entries'], ['temporary'])
  const rawEntries = fields ? list(fields.entries) : undefined
  if (!fields || !rawEntries) invalid()
  const entries = new Map<string, Service>()
  for (const raw of rawEntries) {
    const item = exact(raw, ['key', 'runtime'], ['resident'])
    if (!item) invalid()
    const resident = item.resident
    if (resident !== undefined && typeof resident !== 'boolean') invalid()
    const key = checkedKey(item.key)
    const runtime = checkedRuntime(item.runtime)
    const id = keyId(key)
    const executor = snapshot.tools.find(candidate => sameKey(candidate.capability.key, key))?.capability.executor
    if (entries.has(id) || (executor !== 'process' && executor !== 'terminal')) invalid()
    if (resident === true && executor !== 'terminal') invalid()
    if (runtime.onExit && !resident) invalid()
    entries.set(id, Object.freeze({ id, key, runtime, resident: resident === true }))
  }
  return { entries, temporary: fields.temporary === undefined ? undefined : checkedTemporary(fields.temporary) }
}
function runtimeFields(runtime: RuntimeConfig): Omit<LaunchSpec, 'requirements' | 'args'> {
  const { namespaceProvider, helper, helperSha256, program, cwd, executables, protectedRoots } = runtime
  return { helper, helperSha256, program, cwd, executables, protectedRoots,
    ...(runtime.programLink === true ? { programLink: true } : {}), ...(namespaceProvider === undefined ? {} : { namespaceProvider }) }
}
function deferred(): Readonly<{ promise: Promise<void>; resolve: () => void }> {
  let resolve: () => void = () => undefined
  const promise = new Promise<void>(done => { resolve = () => { done() } })
  return { promise, resolve }
}
function receiptOf(done: Done): Receipt { return { kind: done.kind, code: done.code, output: done.output, truncated: done.truncated } }
function isThenable(value: unknown): boolean {
  if (value === null) return false
  if (typeof value !== 'object' && typeof value !== 'function') return false
  if (types.isPromise(value) || types.isProxy(value)) return true
  let current: object | null = value as object
  try {
    while (current !== null) {
      const descriptor = Object.getOwnPropertyDescriptor(current, 'then')
      if (descriptor !== undefined) return !('value' in descriptor) || typeof descriptor.value === 'function'
      current = Object.getPrototypeOf(current) as object | null
    }
    return false
  } catch { return true }
}
function suppressRejection(value: unknown): void {
  if (!types.isPromise(value)) return
  try { void Reflect.apply(Promise.prototype.then, value, [undefined, () => undefined]) } catch {}
}
function parsePrepared(value: unknown): Prepared | undefined {
  const fields = exact(value, ['grant', 'consume'], ['cancel'])
  if (!fields) return undefined
  const consume = fields.consume
  const cancel = fields.cancel
  if (typeof consume !== 'function' || types.isProxy(consume)) return undefined
  if (cancel !== undefined && (typeof cancel !== 'function' || types.isProxy(cancel))) return undefined
  const grantFields = exact(fields.grant, ['read', 'write'])
  if (!grantFields) return undefined
  const read = texts(grantFields.read, false)
  const write = texts(grantFields.write, false)
  if (!read || !write) return undefined
  const original = value
  const grant: Grant = Object.freeze({ read, write })
  const boundConsume = (): boolean => Reflect.apply(consume as () => boolean, original, []) as boolean
  const boundCancel = cancel === undefined ? undefined : (): void => { Reflect.apply(cancel as () => void, original, []) }
  return Object.freeze({ grant, consume: boundConsume, cancel: boundCancel })
}
function cancelPrepared(prepared: Prepared): boolean {
  const cancel = prepared.cancel
  if (cancel === undefined) return true
  try {
    const result: unknown = cancel()
    if (!isThenable(result)) return true
    suppressRejection(result)
    return false
  } catch { return false }
}
function consumePrepared(prepared: Prepared): ConsumeOutcome {
  let result: unknown
  try {
    result = prepared.consume()
  } catch { return 'unknown' }
  if (result === true) return 'committed'
  if (result === false) return 'refused'
  if (isThenable(result)) suppressRejection(result)
  return 'unknown'
}
function watch(signal: AbortSignal | undefined, expiresAt: number): Control {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  const abort = (): void => {
    controller.abort()
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const schedule = (): void => {
    const remaining = expiresAt - performance.now()
    if (remaining <= 0) {
      abort()
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      if (!disposed) schedule()
    }, Math.min(remaining, 2_147_483_647))
    timer.unref()
  }
  if (signal?.aborted) abort()
  else signal?.addEventListener('abort', abort, { once: true })
  if (!controller.signal.aborted) schedule()
  const dispose = (): void => {
    disposed = true
    if (timer !== undefined) clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
  return { controller, dispose }
}
function capture(raw: unknown): Captured | undefined {
  const fields = own(raw)
  if (!fields) return undefined
  let key: ToolKey
  try {
    key = checkedKey(fields.key)
  } catch { return undefined }
  const { kind, service, callId, deadline, args, data, signal } = fields
  if ((kind !== 'process' && kind !== 'send' && kind !== 'temporary') || !nonempty(service) || !nonempty(callId)) return undefined
  if (typeof deadline !== 'number' || !Number.isSafeInteger(deadline)) return undefined
  if (signal !== undefined) {
    try {
      if (types.isProxy(signal) || !(signal instanceof AbortSignal)) return undefined
    } catch { return undefined }
  }
  const checkedSignal = signal as AbortSignal | undefined
  if (kind === 'process') {
    if (data !== undefined) return undefined
    const values = args === undefined ? EMPTY : texts(args, false)
    if (!values) return undefined
    return { key, call: Object.freeze({ kind, service, callId, deadline, args: values, data: undefined, signal: checkedSignal }) }
  }
  if (args !== undefined || typeof data !== 'string') return undefined
  return { key, call: Object.freeze({ kind, service, callId, deadline, args: EMPTY, data, signal: checkedSignal }) }
}

export function createInvocations(binding: Context, snapshot: Snapshot, services: Services = EMPTY_SERVICES, stopAdmission?: () => void): Invocations {
  const { entries, temporary } = checkedServices(services, snapshot)
  const terminals = new Map<string, Terminal>()
  const pending = new Set<Pending>()
  const active = new Set<Active>()
  let closed = false
  let halted = false
  let starting: Promise<void> | undefined
  let closing: Promise<'stopped' | 'unknown'> | undefined
  let activation: 'idle' | 'starting' | 'ready' | 'failed' = 'idle'
  function requirementsFor(key: ToolKey) {
    const launched = launchRequirements(snapshot, { context: binding, key })
    if (!launched.ok) throw new Error(launched.reason)
    return launched.value
  }
  type Requirements = ReturnType<typeof requirementsFor>
  function failure(message: string): Promise<never> { return Promise.reject(new Error(message)) }
  function stoppedOf(record: StopRecord): Promise<Done> {
    if (record.stop !== undefined) return record.stop
    let pendingStop: Promise<Done>
    try {
      pendingStop = record.child.stop()
    } catch {
      pendingStop = Promise.reject(new Error('stop failed'))
    }
    record.stop = pendingStop
    return pendingStop
  }
  function requestStop(record: Terminal | Pending, clean: () => void): void {
    if (record.stopping) return
    record.stopping = true
    void stoppedOf(record).then(done => {
      if (done.kind === 'unknown') {
        fence()
        return
      }
      clean()
    }, fence)
  }
  function stopAll(): void {
    for (const state of terminals.values()) requestStop(state, () => undefined)
    for (const record of pending) requestStop(record, () => pending.delete(record))
  }
  function fence(): void {
    if (halted) return
    halted = true
    try { stopAdmission?.() } catch {}
    for (const state of terminals.values()) state.gate.open = false
    for (const item of [...active]) {
      try { item.controller.abort() } catch {}
    }
    stopAll()
  }
  function unknown(): Receipt {
    fence()
    return UNKNOWN
  }
  function observePending(record: Pending): void {
    void record.completion.then(done => {
      if (done.kind === 'unknown') fence()
      else pending.delete(record)
    }, fence)
  }
  function observeTerminal(state: Terminal, entry: Service): void {
    void state.completion.then(done => {
      const natural = state.gate.open && !closed && !halted && !state.stopping && state.ready
      state.gate.open = false
      state.done = done
      if (done.kind === 'unknown' || !closed) fence()
      // Notify only a real exit. A revoked or unconfirmed process must never
      // manufacture a completion or reactivate a closed generation.
      if (natural && done.kind === 'exit' && done.code !== null && entry.runtime.onExit) {
        try {
          const result: unknown = entry.runtime.onExit(done.code)
          if (isThenable(result)) suppressRejection(result)
        } catch { /* admission is already closed */ }
      }
    }, () => {
      state.gate.open = false
      state.done = UNKNOWN_DONE
      fence()
    })
  }
  function launchChild(plan: LaunchPlan, signal: AbortSignal, maxBytes: number | undefined, kind: 'process' | 'temporary'): Promise<Done> {
    if (signal.aborted) {
      if (kind === 'temporary') return Promise.resolve(UNKNOWN_DONE)
      plan.claim?.()
      return Promise.resolve(STOPPED_DONE)
    }
    let child: Child
    try {
      // A single approved command has a deadline. Clip its returned text
      // without cancelling it, so settlement gets the command's actual exit.
      child = spawnSandbox(plan, undefined, maxBytes, kind === 'temporary' ? 'truncate' : 'stop')
    } catch (error) {
      if (kind === 'temporary') return Promise.resolve(UNKNOWN_DONE)
      throw error
    }
    const record: Pending = { child, completion: child.completed, stopping: false, stop: undefined }
    pending.add(record)
    observePending(record)
    const abort = (): void => requestStop(record, () => pending.delete(record))
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    return child.completed.finally(() => signal.removeEventListener('abort', abort))
  }
  // Terminal observers are synchronous; a throw or thenable fences the session.
  function terminalObserver(entry: Service, gate: { open: boolean }): ((chunk: string) => void) | undefined {
    const output = entry.runtime.output
    if (output === undefined) return undefined
    return (chunk: string): void => {
      if (!gate.open || closed || halted) return
      let result: unknown
      try {
        result = output(chunk)
      } catch {
        gate.open = false
        fence()
        return
      }
      if (isThenable(result)) {
        gate.open = false
        suppressRejection(result)
        fence()
      }
    }
  }
  async function launchResidents(): Promise<void> {
    let planned: { entry: Service; plan: LaunchPlan }[]
    try {
      planned = [...entries.values()].filter(entry => entry.resident).map(entry => {
        const requirements = requirementsFor(entry.key)
        if (requirements.executor !== 'terminal' || !sameKey(requirements.key, entry.key)) throw new Error('runtime configuration mismatch')
        return { entry, plan: planLaunch({ ...runtimeFields(entry.runtime), requirements, args: [] }) }
      })
    } catch (error) {
      fence()
      throw error
    }
    const started: Terminal[] = []
    try {
      for (const { entry, plan } of planned) {
        if (closed || halted) throw new Error('session closed')
        const gate = { open: true }
        const child = spawnSandbox(plan, terminalObserver(entry, gate), entry.runtime.maxOutputBytes)
        const state: Terminal = { id: entry.id, child, completion: child.completed, gate, ready: false, done: undefined, stopping: false, stop: undefined }
        terminals.set(entry.id, state)
        started.push(state)
        observeTerminal(state, entry)
        if (closed || halted) throw new Error('session closed')
      }
      await Promise.all(started.map(async state => {
        await state.child.ready
        if (closed || halted || state.done !== undefined) throw new Error('terminal is not active')
        state.ready = true
      }))
      if (closed || halted) throw new Error('session closed')
    } catch (error) {
      fence()
      await Promise.all(started.map(state => state.completion.then(() => undefined, () => undefined)))
      throw error
    }
  }
  async function executeProcess(call: Call, entry: Service, signal: AbortSignal, requirements: Requirements, live: () => boolean): Promise<Receipt> {
    if (requirements.executor !== 'process') throw new Error('unsupported executor')
    const plan = planLaunch({ ...runtimeFields(entry.runtime), requirements, args: call.args })
    if (!live()) return STOPPED
    return receiptOf(await launchChild(plan, signal, entry.runtime.maxOutputBytes, 'process'))
  }
  function executeSend(call: Call, entry: Service, requirements: Requirements, live: () => boolean): Receipt {
    if (requirements.executor !== 'terminal' || !entry.resident || call.data === undefined) throw new Error('unsupported executor')
    const terminal = terminals.get(entry.id)
    if (!terminal || !terminal.ready || terminal.done !== undefined || terminal.stopping) throw new Error('terminal is not active')
    if (!live()) return STOPPED
    terminal.child.send(call.data)
    return SENT
  }
  async function executeTemporary(call: Call, entry: Service, signal: AbortSignal, requirements: Requirements, live: () => boolean): Promise<Receipt> {
    const data = call.data
    if (requirements.executor !== 'terminal' || requirements.service !== 'pty' || temporary === undefined || data === undefined) {
      throw new Error('temporary execution refused')
    }
    const request = Object.freeze({ context: requirements.context, key: requirements.key, service: requirements.service,
      callId: call.callId, data, deadline: call.deadline })
    if (!live()) return STOPPED
    // prepare is a synchronous, side-effect-free approval lookup; no reservation or native start precedes consume.
    const raw: unknown = temporary.prepare(request)
    if (raw === undefined) throw new Error('temporary execution refused')
    if (isThenable(raw)) {
      suppressRejection(raw)
      return unknown()
    }
    const prepared = parsePrepared(raw)
    if (!prepared) throw new Error('temporary execution refused')
    const cancelResult = (): Receipt | undefined => cancelPrepared(prepared) ? undefined : unknown()
    if (!live()) return cancelResult() ?? STOPPED
    let plan: LaunchPlan
    try {
      plan = prepareOneShot(snapshot, { context: requirements.context, key: requirements.key }, prepared.grant, runtimeFields(entry.runtime), data)
      plan.verify()
    } catch (error) {
      if (cancelPrepared(prepared)) throw error
      return unknown()
    }
    if (!live()) return cancelResult() ?? STOPPED
    // Only an exact false means no commit; throws, thenables, and other values are uncertain.
    const outcome = consumePrepared(prepared)
    if (outcome === 'refused') {
      if (cancelPrepared(prepared)) throw new Error('temporary execution refused')
      return unknown()
    }
    if (outcome !== 'committed') return unknown()
    if (!live()) return unknown()
    try {
      plan.verify()
    } catch {
      return unknown()
    }
    if (!live()) return unknown()
    try {
      const done = await launchChild(plan, signal, entry.runtime.maxOutputBytes, 'temporary')
      return done.kind === 'unknown' ? unknown() : receiptOf(done)
    } catch {
      return unknown()
    }
  }
  async function execute(call: Call, entry: Service, signal: AbortSignal, deadlineNow: number): Promise<Receipt> {
    if (closed || halted || signal.aborted) return STOPPED
    const requirements = requirementsFor(entry.key)
    if (!sameKey(requirements.key, entry.key) || requirements.service !== call.service) throw new Error('runtime configuration mismatch')
    const live = (): boolean => !closed && !halted && !signal.aborted && Date.now() < call.deadline &&
      performance.now() < deadlineNow && requirements.context === snapshot.context &&
      sameKey(requirements.key, entry.key) && requirements.service === call.service
    if (!live()) return STOPPED
    if (call.kind === 'process') return executeProcess(call, entry, signal, requirements, live)
    if (call.kind === 'send') return executeSend(call, entry, requirements, live)
    return executeTemporary(call, entry, signal, requirements, live)
  }
  function launch(call: Call, entry: Service): Promise<Receipt> {
    const deadlineNow = performance.now() + Math.max(0, call.deadline - Date.now())
    const control = watch(call.signal, deadlineNow)
    const settled = deferred()
    const record: Active = { controller: control.controller, settled: settled.promise }
    active.add(record)
    const operation = execute(call, entry, control.controller.signal, deadlineNow)
    const finish = (): void => {
      try { control.dispose() } catch {}
      active.delete(record)
      settled.resolve()
    }
    void operation.then(result => {
      try {
        if (result.kind === 'unknown') fence()
      } finally {
        finish()
      }
    }, finish).catch(() => undefined)
    return operation
  }
  function start(): Promise<void> {
    if (closed) return failure('session closed')
    if (halted) return failure('session halted')
    if (starting) return starting
    activation = 'starting'
    const task = launchResidents().then(() => {
      if (closed || halted) throw new Error('session closed')
      activation = 'ready'
    }).catch(error => {
      activation = 'failed'
      fence()
      throw error
    })
    starting = task
    return task
  }
  function run(raw: RunCall): Promise<Receipt> {
    if (closed) return failure('session closed')
    if (halted) return failure('session halted')
    if (activation === 'starting') return failure('session is starting')
    if (activation === 'failed') return failure('activation failed')
    const captured = capture(raw)
    if (!captured) return failure('malformed call')
    const entry = entries.get(keyId(captured.key))
    if (!entry || !sameKey(entry.key, captured.key)) return failure('missing runtime configuration')
    try {
      return launch(captured.call, entry)
    } catch {
      return failure('invalid call')
    }
  }
  async function finishClose(prior: Promise<void> | undefined, runs: readonly Promise<void>[]): Promise<'stopped' | 'unknown'> {
    if (prior !== undefined) await prior.then(() => undefined, () => undefined)
    await Promise.all(runs.map(promise => promise.then(() => undefined, () => undefined)))
    stopAll()
    let failed = false
    const records: (Terminal | Pending)[] = [...terminals.values(), ...pending]
    await Promise.all(records.map(async record => {
      try {
        const done = await stoppedOf(record)
        if (done.kind === 'unknown') {
          failed = true
          record.stop = undefined
        }
      } catch {
        failed = true
        record.stop = undefined
      }
    }))
    if (failed) return 'unknown'
    terminals.clear()
    pending.clear()
    return 'stopped'
  }
  function close(): Promise<'stopped' | 'unknown'> {
    if (closing) return closing
    closed = true
    for (const state of terminals.values()) state.gate.open = false
    for (const item of [...active]) {
      try { item.controller.abort() } catch {}
    }
    stopAll()
    const prior = starting
    const runs = [...active].map(item => item.settled)
    const task = finishClose(prior, runs)
    const guarded = task.then(status => {
      if (status === 'unknown') closing = undefined
      return status
    }, (): 'unknown' => {
      closing = undefined
      return 'unknown'
    })
    closing = guarded
    return guarded
  }
  return Object.freeze({ start, run, close })
}
