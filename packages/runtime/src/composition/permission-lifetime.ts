import type { BoundaryResult, BoundaryTarget, CloseTarget, PermissionRuntime, PrepareInput } from '@dsh-agent-team/runtime/application/permissions'

export type PreparedPermission = Readonly<{ stop(): Promise<void>; valid(): boolean }>
export type PermissionPrepare = (input: PrepareInput, current: () => boolean) => Promise<PreparedPermission>
export type PermissionLifetime = PermissionRuntime & Readonly<{ dispose(): Promise<BoundaryResult> }>

type Outcome = Readonly<{ status: 'ok'; handle: PreparedPermission }> | Readonly<{ status: 'failed' | 'unknown'; reason: string }>
type Attempt = {
  readonly input: PrepareInput; readonly token: object; readonly prepared: Promise<Outcome>
  phase: 'preparing' | 'ready' | 'active' | 'retiring'; exposed: boolean; handle: PreparedPermission | null; stop: Promise<BoundaryResult> | null
}
type Consumed = Readonly<{ revision: number; generation: number }>
type Fields = Readonly<{ subject?: unknown; revision?: unknown; generation?: unknown; stop?: unknown; valid?: unknown }>
const OK: BoundaryResult = Object.freeze({ status: 'ok' })
const fail = (reason: string): BoundaryResult => ({ status: 'failed', reason })
const unsure = (reason: string): BoundaryResult => ({ status: 'unknown', reason })
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const detail = (error: unknown, fallback: string): string => error instanceof Error && error.message.trim() ? error.message : fallback
const fields = (value: unknown): Fields | null => typeof value === 'object' && value !== null ? value as Fields : null
function validTarget(value: unknown, allowNull: boolean): boolean {
  const input = fields(value)
  return input !== null && typeof input.subject === 'string' && input.subject.length > 0 && positive(input.revision)
    && (positive(input.generation) || (allowNull && input.generation === null))
}
function preparedHandle(value: unknown): PreparedPermission | null {
  const handle = fields(value)
  return handle !== null && typeof handle.stop === 'function' && typeof handle.valid === 'function' ? value as PreparedPermission : null
}
export function createPermissionLifetime(injected: PermissionPrepare): PermissionLifetime {
  const factory = injected
  if (typeof factory !== 'function') throw new TypeError('invalid permission prepare factory')
  const attempts = new Set<Attempt>()
  const consumed = new Map<string, Consumed>()
  let current: Attempt | null = null
  let disposed = false
  const drop = (attempt: Attempt): void => { attempts.delete(attempt); if (current === attempt) current = null }
  const retire = (attempt: Attempt): void => { attempt.phase = 'retiring'; if (current === attempt) current = null }
  const isCurrent = (token: object): boolean => !disposed && current !== null && current.token === token && current.phase !== 'retiring'
  const begin = (input: PrepareInput): Attempt => {
    const token: object = {}
    let settle!: (outcome: Outcome) => void
    const prepared = new Promise<Outcome>((resolve) => { settle = resolve })
    const attempt: Attempt = { input, token, prepared, phase: 'preparing', exposed: false, handle: null, stop: null }
    attempts.add(attempt)
    current = attempt
    const reject = (error: unknown): void => settle({ status: 'failed', reason: detail(error, 'activation preparation failed') })
    try {
      const pending: Promise<unknown> = factory(input, () => isCurrent(token))
      void pending.then((value) => {
        const handle = preparedHandle(value)
        settle(handle === null ? { status: 'unknown', reason: 'prepare returned an invalid activation' } : { status: 'ok', handle })
      }, reject)
    } catch (error) { reject(error) }
    return attempt
  }
  const cleanup = (attempt: Attempt): Promise<BoundaryResult> => {
    if (attempt.stop) return attempt.stop
    // Publish one promise before either the preparation or stop can complete.
    attempt.stop = attempt.prepared.then(async (outcome): Promise<BoundaryResult> => {
      if (outcome.status === 'ok') {
        attempt.handle = outcome.handle
        try {
          await outcome.handle.stop()
        } catch (error) {
          attempt.stop = null
          return unsure(detail(error, 'activation stop failed'))
        }
      }
      drop(attempt)
      return OK
    })
    return attempt.stop
  }
  const settleAll = async (list: readonly Attempt[]): Promise<BoundaryResult> => {
    let result: BoundaryResult = OK
    for (const attempt of list) {
      retire(attempt)
      const stopped = await cleanup(attempt)
      if (result.status === 'ok' && stopped.status !== 'ok') result = stopped
    }
    return result
  }

  async function prepare(raw: PrepareInput): Promise<BoundaryResult> {
    if (disposed) return fail('permission runtime is disposed')
    if (!validTarget(raw, false) || typeof raw.value !== 'object' || raw.value === null) return fail('invalid permission preparation')
    for (const attempt of attempts) {
      if (attempt.exposed) return fail('an activation is still open')
      if (attempt.phase === 'retiring' && attempt.handle !== null) return fail('a previous activation is still stopping')
    }
    if (current !== null && current.input.subject === raw.subject) {
      const prior = current.input
      const newer = raw.revision >= prior.revision && raw.generation >= prior.generation
        && (raw.revision > prior.revision || raw.generation > prior.generation)
      if (!newer) return fail('preparation revision or generation is stale or reused')
    }
    const used = consumed.get(raw.subject)
    if (used !== undefined && (raw.revision < used.revision || raw.generation <= used.generation)) {
      return fail('preparation revision or generation is expired')
    }
    if (current !== null) {
      const prior = current
      retire(prior)
      void cleanup(prior)
    }
    const attempt = begin(raw)
    const outcome = await attempt.prepared
    if (outcome.status !== 'ok') {
      drop(attempt)
      return outcome.status === 'failed' ? fail(outcome.reason) : unsure(outcome.reason)
    }
    if (disposed || current !== attempt || attempt.phase !== 'preparing') {
      const stopped = await cleanup(attempt)
      return stopped.status === 'ok' ? fail('preparation was closed or superseded') : unsure(`preparation was closed; ${stopped.reason}`)
    }
    attempt.handle = outcome.handle
    attempt.phase = 'ready'
    return OK
  }

  function activate(raw: BoundaryTarget): BoundaryResult {
    if (disposed) return fail('permission runtime is disposed')
    if (!validTarget(raw, false)) return fail('invalid activation target')
    const attempt = current
    if (attempt === null || attempt.phase !== 'ready' || attempt.handle === null) return fail('no prepared activation matches the target')
    if (attempt.input.subject !== raw.subject || attempt.input.revision !== raw.revision || attempt.input.generation !== raw.generation) {
      return fail('activation target does not match the prepared activation')
    }
    if (attempts.size !== 1) return fail('another preparation or stop is still pending')
    const used = consumed.get(raw.subject)
    if (used !== undefined && (raw.revision < used.revision || raw.generation <= used.generation)) {
      retire(attempt); void cleanup(attempt); return fail('activation target is expired')
    }
    let usable = false
    try { usable = attempt.handle.valid() === true } catch { usable = false }
    if (!usable) { retire(attempt); void cleanup(attempt); return fail('prepared activation is not valid') }
    attempt.phase = 'active'
    attempt.exposed = true
    consumed.set(raw.subject, { revision: Math.max(used?.revision ?? raw.revision, raw.revision), generation: Math.max(used?.generation ?? raw.generation, raw.generation) })
    return OK
  }

  function active(): number | null {
    for (const attempt of attempts) if (attempt.exposed) return attempt.input.generation
    return null
  }

  async function close(raw: CloseTarget): Promise<BoundaryResult> {
    if (!validTarget(raw, true)) return fail('invalid permission close')
    if (raw.generation === null) {
      if (attempts.size === 0) return OK
      const pending = [...attempts]
      if (pending.some((attempt) => attempt.input.subject !== raw.subject || attempt.input.revision > raw.revision)) {
        return fail('close target is stale for a pending or active activation')
      }
      return await settleAll(pending)
    }
    const matches = [...attempts].filter((attempt) =>
      attempt.input.subject === raw.subject && attempt.input.revision === raw.revision && attempt.input.generation === raw.generation)
    if (matches.length === 0) return attempts.size === 0 ? OK : fail('close target does not match a pending or active activation')
    return await settleAll(matches)
  }

  async function dispose(): Promise<BoundaryResult> {
    disposed = true
    return await settleAll([...attempts])
  }

  const runtime: PermissionLifetime = { active, close, prepare, activate, dispose }
  return Object.freeze(runtime)
}
