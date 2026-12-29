import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { LaunchPlan } from './sandbox/plan.ts'

export type Done = Readonly<{kind:'exit'|'stopped'|'unknown';code:number|null;output:string;truncated:boolean}>
export type Child = Readonly<{ready:Promise<void>;completed:Promise<Done>;stop:()=>Promise<Done>;send:(data:string)=>void}>

const DEFAULT_MAX_BYTES = 1_048_576, MAX_PROTOCOL_TEXT = 64, TERMINATE_TIMEOUT_MS = 5_000

type ProtocolEvents = Readonly<{ready:()=>void;setupFailed:()=>void;invalid:()=>void}>

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined
  let reject: (reason: unknown) => void = () => undefined
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function parseExit(line: string): number | null {
  const digits = line.startsWith('EXIT ') ? line.slice(5) : ''
  if (!/^(0|[1-9][0-9]{0,2})$/.test(digits)) return null
  const value = Number(digits)
  return value <= 255 ? value : null
}

function createOutput(limit: number, onOutput?: (chunk: string) => void) {
  const decoder = new TextDecoder(), parts: string[] = []
  let bytes = 0, truncated = false

  function emit(text: string): void {
    if (!onOutput || text.length === 0) return
    try {
      const result: unknown = onOutput(text)
      if (result !== undefined && result !== null) void Promise.resolve(result).catch(() => undefined)
    } catch {}
  }

  function append(data: Buffer): void {
    const text = decoder.decode(data, {stream:true})
    if (text.length > 0) { parts.push(text); emit(text) }
  }

  return {
    push(chunk: Buffer): boolean {
      if (truncated) return false
      const remaining = limit - bytes
      const kept = remaining >= chunk.length ? chunk : chunk.subarray(0, remaining)
      if (kept.length > 0) { bytes += kept.length; append(kept) }
      if (chunk.length <= remaining) return false
      truncated = true
      return true
    },
    finish(): void {
      if (truncated) return
      const tail = decoder.decode()
      if (tail.length > 0) { parts.push(tail); emit(tail) }
    },
    snapshot(): Readonly<{text:string;truncated:boolean}> { return {text: parts.join(''), truncated} },
  }
}

function createProtocol(events: ProtocolEvents) {
  let pending = '', readySeen = false, exitSeen = false, invalid = false
  let exitCode: number | null = null

  function invalidate(): void {
    invalid = true
    exitCode = null
    exitSeen = false
  }

  function reject(): void {
    if (invalid) return
    invalidate()
    events.invalid()
  }

  function accept(line: string): void {
    if (invalid) return
    if (exitSeen) return reject()
    if (!readySeen) {
      if (line === 'READY') { readySeen = true; events.ready(); return }
      if (parseExit(line) === 125) { exitCode = 125; exitSeen = true; events.setupFailed(); return }
      return reject()
    }
    const code = parseExit(line)
    if (code === null) return reject()
    exitCode = code; exitSeen = true
  }

  return {
    push(chunk: Buffer): void {
      if (invalid) return
      if (pending.length + chunk.length > MAX_PROTOCOL_TEXT) return reject()
      pending += chunk.toString('latin1')
      for (let end = pending.indexOf('\n'); end >= 0 && !invalid; end = pending.indexOf('\n')) {
        const line = pending.slice(0, end)
        pending = pending.slice(end + 1)
        accept(line)
      }
    },
    eofInvalid(): boolean { return !invalid && (pending.length > 0 || !exitSeen || (!readySeen && exitCode !== 125)) },
    invalidate,
    get ready(): boolean { return readySeen },
    get exitCode(): number | null { return exitCode },
  }
}

function createTerminator(
  child: ChildProcessWithoutNullStreams,
  isFinalized: () => boolean,
  onTimeout: () => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let requested = false, inputClosed = false, forced = false

  function closeInput(): void {
    if (inputClosed) return
    inputClosed = true
    try { child.stdin.destroy() } catch {}
  }

  return {
    get requested(): boolean { return requested },
    get forceKilled(): boolean { return forced },
    closeInput,
    inputError(): void { inputClosed = true },
    cancel(): void {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
    },
    request(): void {
      requested = true; closeInput()
      if (isFinalized() || timer !== undefined) return
      timer = setTimeout(() => {
        timer = undefined
        if (isFinalized()) return
        forced = true
        try { child.kill('SIGKILL') } catch {}
        child.stdout.destroy(); child.stderr.destroy()
        onTimeout()
      }, TERMINATE_TIMEOUT_MS)
    },
  }
}

export function spawnSandbox(
  plan: LaunchPlan, onOutput?: (chunk: string) => void, maxBytes?: number,
  overflow: 'stop' | 'truncate' = 'stop',
): Child {
  const limit = maxBytes === undefined ? DEFAULT_MAX_BYTES : maxBytes
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('invalid output limit')
  plan.claim?.()
  plan.verify()
  const child: ChildProcessWithoutNullStreams = spawn(plan.command.bin, [...plan.command.args], {
    stdio: ['pipe', 'pipe', 'pipe'], env: {}, shell: false, cwd: '/',
  })
  const ready = deferred<void>(), completed = deferred<Done>()
  void ready.promise.catch(() => undefined)
  const output = createOutput(limit, onOutput)
  let protocolError = false, spawnFailed = false, stopRequested = false, readySettled = false, finalized = false
  const terminator = createTerminator(child, () => finalized, () => finalize(null))
  const protocol = createProtocol({
    ready: () => { readySettled = true; ready.resolve() },
    setupFailed: () => failReady('sandbox setup failed'), invalid: () => protocolFailure(),
  })

  function failReady(message: string): void {
    if (readySettled) return
    readySettled = true; ready.reject(new Error(message))
  }

  function protocolFailure(): void {
    if (protocolError || finalized) return
    protocolError = true; protocol.invalidate()
    failReady('invalid sandbox protocol')
    terminator.request()
  }

  function finalize(status: number | null): void {
    if (finalized) return
    finalized = true
    terminator.cancel(); terminator.closeInput()
    output.finish()
    if (!protocol.ready) failReady('sandbox did not become ready')
    let kind: Done['kind'] = 'unknown', code: number | null = null
    const exitCode = protocol.exitCode
    const clean = !protocolError && !spawnFailed && !terminator.forceKilled &&
      status !== null && exitCode !== null && status === exitCode
    if (clean && protocol.ready) {
      kind = stopRequested && exitCode === 130 ? 'stopped' : 'exit'; code = exitCode
    } else if (clean && !protocol.ready && exitCode === 125) code = 125
    const snapshot = output.snapshot()
    completed.resolve({kind, code, output: snapshot.text, truncated: snapshot.truncated})
  }

  child.stdout.on('data', (chunk: Buffer) => {
    if (!finalized && output.push(chunk) && overflow !== 'truncate') {
      stopRequested = true
      terminator.request()
    }
  })
  child.stderr.on('data', (chunk: Buffer) => {
    if (!finalized && !protocolError) protocol.push(chunk)
  })
  child.stderr.on('end', () => {
    if (!finalized && !protocolError && protocol.eofInvalid()) protocolFailure()
  })
  child.stdout.on('error', protocolFailure); child.stderr.on('error', protocolFailure)
  child.stdin.on('error', () => { terminator.inputError() })
  child.on('error', () => {
    spawnFailed = true; failReady('sandbox launch failed')
    if (child.pid === undefined) finalize(null)
    else terminator.request()
  })
  child.on('close', (code: number | null) => finalize(code))

  function stop(): Promise<Done> {
    if (!finalized) { stopRequested = true; terminator.request() }
    return completed.promise
  }

  function send(data: string): void {
    if (plan.mode !== 'pty') throw new Error('terminal input is unavailable')
    if (!protocol.ready || terminator.requested || child.exitCode !== null || child.signalCode !== null) throw new Error('terminal is not active')
    if (data.length > 0) child.stdin.write(data, 'utf8')
  }

  return {ready: ready.promise, completed: completed.promise, stop, send}
}

export async function runProcess(plan: LaunchPlan, signal?: AbortSignal, maxBytes?: number): Promise<Done> {
  if (plan.mode !== 'run') throw new Error('runProcess requires a run plan')
  if (signal?.aborted) {
    plan.claim?.()
    return { kind: 'stopped', code: null, output: '', truncated: false }
  }
  const child = spawnSandbox(plan, undefined, maxBytes)
  let aborting = false
  const abort = (): void => { if (aborting) return; aborting = true; void child.stop() }
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  try {
    return await child.completed
  } finally {
    signal?.removeEventListener('abort', abort)
  }
}
