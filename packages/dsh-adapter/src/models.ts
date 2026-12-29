export type ModelRoute = Readonly<{ provider: string; model: string }>

export interface ModelRouteScope {
  on(event: string, listener: (...args: unknown[]) => unknown): unknown
}

export type ModelRouteGrant = Readonly<{
  agent: object
  revision: number
  routes: readonly ModelRoute[]
}>

export type ModelRouteGuard = Readonly<{
  allows(agent: object, selection: unknown): boolean
  replace(grant: ModelRouteGrant): boolean
  stop(): Promise<void>
  readonly stopped: boolean
}>

type CompiledRoutes = Map<string, Set<string>>
type VerifiedGrant = Readonly<{
  agent: object
  revision: number
  compiled: CompiledRoutes
}>
type ReadResult =
  | Readonly<{ ok: true; value: unknown }>
  | Readonly<{ ok: false }>

const REJECT = Object.freeze({ kind: 'reject' as const })
const verifiedGrants = new WeakMap<object, VerifiedGrant>()

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readField(value: unknown, key: string): ReadResult {
  if (!isObject(value)) return { ok: false }
  try {
    return { ok: true, value: value[key] }
  } catch {
    return { ok: false }
  }
}

function routeName(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function readRoute(value: unknown): ModelRoute | undefined {
  const provider = readField(value, 'provider')
  if (!provider.ok || !routeName(provider.value)) return undefined
  const model = readField(value, 'model')
  if (!model.ok || !routeName(model.value)) return undefined
  return Object.freeze({ provider: provider.value, model: model.value })
}

function snapshotRoutes(routes: unknown): readonly ModelRoute[] {
  if (!Array.isArray(routes)) throw new TypeError('model routes must be an array')
  const snapshot: ModelRoute[] = []
  for (const value of routes) {
    const route = readRoute(value)
    if (route === undefined) {
      throw new TypeError('model route must have a concrete provider and model')
    }
    snapshot.push(route)
  }
  return Object.freeze(snapshot)
}

function compileRoutes(routes: readonly ModelRoute[]): CompiledRoutes {
  const compiled = new Map<string, Set<string>>()
  for (const route of routes) {
    const models = compiled.get(route.provider)
    if (models === undefined) compiled.set(route.provider, new Set([route.model]))
    else models.add(route.model)
  }
  return compiled
}

function assertRevision(revision: number): void {
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new TypeError('model route grant revision must be a non-negative integer')
  }
}

export function createModelRouteGrant(
  agent: object,
  revision: number,
  routes: readonly ModelRoute[],
): ModelRouteGrant {
  if (!isObject(agent)) throw new TypeError('invalid model route grant agent')
  assertRevision(revision)
  const snapshot = snapshotRoutes(routes)
  const grant: ModelRouteGrant = Object.freeze({ agent, revision, routes: snapshot })
  verifiedGrants.set(grant, Object.freeze({
    agent,
    revision,
    compiled: compileRoutes(snapshot),
  }))
  return grant
}

export function createModelGuard(
  scope: ModelRouteScope,
  agent: object,
  routes: readonly ModelRoute[] | ModelRouteGrant,
): ModelRouteGuard {
  if (!isObject(scope)) throw new TypeError('invalid model route scope')
  const on = readField(scope, 'on')
  if (!on.ok) throw new TypeError('invalid model route scope')
  const register = on.value
  if (typeof register !== 'function') throw new TypeError('invalid model route scope')
  if (!isObject(agent)) throw new TypeError('invalid model route agent')

  let revision: number
  let approved: CompiledRoutes
  const suppliedGrant = isObject(routes) && !Array.isArray(routes)
    ? verifiedGrants.get(routes)
    : undefined
  if (suppliedGrant !== undefined) {
    if (suppliedGrant.agent !== agent) {
      throw new TypeError('model route grant belongs to another agent')
    }
    approved = suppliedGrant.compiled
    revision = suppliedGrant.revision
  } else {
    approved = compileRoutes(snapshotRoutes(routes))
    revision = 0
  }

  let open = false
  let release: (() => unknown) | undefined
  let disposal: Promise<void> | undefined

  function deactivate(): void {
    open = false
    approved = new Map<string, Set<string>>()
  }

  function allows(target: object, selection: unknown): boolean {
    if (!open || target !== agent) return false
    const route = readRoute(selection)
    if (route === undefined) return false
    return approved.get(route.provider)?.has(route.model) === true
  }

  function replace(grant: ModelRouteGrant): boolean {
    if (!open || !isObject(grant)) return false
    const verified = verifiedGrants.get(grant)
    if (verified === undefined || verified.agent !== agent || verified.revision <= revision) {
      return false
    }
    approved = verified.compiled
    revision = verified.revision
    return true
  }

  function stop(): Promise<void> {
    deactivate()
    if (disposal !== undefined) return disposal
    const hook = release
    if (hook === undefined) return Promise.resolve()

    let resolveAttempt: () => void = () => undefined
    let rejectAttempt: (reason?: unknown) => void = () => undefined
    const attempt = new Promise<void>((resolve, reject) => {
      resolveAttempt = resolve
      rejectAttempt = reject
    })
    disposal = attempt

    const complete = () => {
      release = undefined
      if (disposal === attempt) disposal = undefined
      resolveAttempt()
    }

    let result: unknown
    try {
      result = Reflect.apply(hook, undefined, [])
    } catch (error) {
      if (disposal === attempt) disposal = undefined
      rejectAttempt(error)
      return attempt
    }

    if (result === attempt) {
      complete()
      return attempt
    }

    Promise.resolve(result).then(
      complete,
      error => {
        if (disposal === attempt) disposal = undefined
        rejectAttempt(error)
      },
    )
    return attempt
  }

  function handler(...args: unknown[]): unknown {
    if (!open) return REJECT
    const event = args[0]
    const target = readField(event, 'agent')
    if (!target.ok || target.value !== agent) return REJECT
    const selection = readField(event, 'modelSelection')
    if (!selection.ok || !allows(agent, selection.value)) return REJECT
    const next = args[1]
    if (typeof next !== 'function') return REJECT
    return Reflect.apply(next, undefined, [])
  }

  let registered: unknown
  try {
    registered = Reflect.apply(register, scope, ['agent/pre-step', handler])
  } catch (error) {
    deactivate()
    throw error
  }
  if (typeof registered !== 'function') {
    deactivate()
    throw new TypeError('model route hook did not return a disposer')
  }
  release = registered as () => unknown
  open = true

  return Object.freeze({
    allows,
    replace,
    stop,
    get stopped(): boolean {
      return !open
    },
  })
}
