export type ModelRoute = Readonly<{ provider: string; model: string }>
export type ModelSelection = Readonly<{ available: readonly ModelRoute[]; selected: ModelRoute }>
export type ModelSelectionInput = Readonly<{
  template: Readonly<Record<string, unknown>>
  trustedRoutes: readonly ModelRoute[]
  defaultRoute: ModelRoute
  selectedRoute?: ModelRoute
}>
export type ModelSelectionErrorCode =
  | 'MODEL_INPUT_INVALID'
  | 'MODEL_PREFERENCE_MISSING'
  | 'MODEL_PREFERENCE_INVALID'
  | 'MODEL_ROUTE_INVALID'
  | 'MODEL_ROUTE_DUPLICATE'
  | 'MODEL_ROUTE_UNAVAILABLE'
  | 'MODEL_DEFAULT_UNAVAILABLE'
  | 'MODEL_SELECTION_REFUSED'

export class ModelSelectionError extends Error {
  readonly code: ModelSelectionErrorCode
  constructor(code: ModelSelectionErrorCode) {
    super(code)
    this.name = 'ModelSelectionError'
    this.code = code
  }
}

const WHITESPACE = /\s/
const CONTROL = /[\u0000-\u001f\u007f]/
const UNSAFE = /:\/\/|[@\\]/
const INPUT_KEYS = ['template', 'trustedRoutes', 'defaultRoute', 'selectedRoute'] as const

function fail(code: ModelSelectionErrorCode): never {
  throw new ModelSelectionError(code)
}

function plain(value: unknown, code: ModelSelectionErrorCode): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(code)
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) fail(code)
  return value as Record<string, unknown>
}

function own(value: Record<string, unknown>, key: string, code: ModelSelectionErrorCode): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) fail(code)
  return descriptor.value as unknown
}

function only(value: Record<string, unknown>, allowed: readonly string[], code: ModelSelectionErrorCode): void {
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !allowed.includes(key)) fail(code)
  }
}

function part(value: unknown, allowSlash: boolean): value is string {
  return typeof value === 'string' && value.length > 0 &&
    !WHITESPACE.test(value) && !CONTROL.test(value) && !UNSAFE.test(value) &&
    (allowSlash || !value.includes('/'))
}

function makeRoute(provider: unknown, model: unknown, code: ModelSelectionErrorCode): ModelRoute {
  if (!part(provider, false) || !part(model, true)) fail(code)
  return Object.freeze({ provider, model })
}

function modelRoute(value: unknown, code: ModelSelectionErrorCode): ModelRoute {
  const entry = plain(value, code)
  only(entry, ['provider', 'model'], code)
  return makeRoute(own(entry, 'provider', code), own(entry, 'model', code), code)
}

function routeList(value: unknown): readonly ModelRoute[] {
  if (!Array.isArray(value)) fail('MODEL_INPUT_INVALID')
  const items: readonly unknown[] = value as readonly unknown[]
  for (const key of Reflect.ownKeys(items)) {
    if (key === 'length') continue
    if (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= items.length) {
      fail('MODEL_INPUT_INVALID')
    }
  }
  const routes: ModelRoute[] = []
  const seen = new Set<string>()
  for (let index = 0; index < items.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(items, String(index))
    if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) {
      fail('MODEL_INPUT_INVALID')
    }
    const route = modelRoute(descriptor.value as unknown, 'MODEL_ROUTE_INVALID')
    const key = `${route.provider}\0${route.model}`
    if (seen.has(key)) fail('MODEL_ROUTE_DUPLICATE')
    seen.add(key)
    routes.push(route)
  }
  return routes
}

function same(left: ModelRoute, right: ModelRoute): boolean {
  return left.provider === right.provider && left.model === right.model
}

function preference(token: unknown, defaultProvider: string): ModelRoute {
  if (typeof token !== 'string' || token.length === 0 || WHITESPACE.test(token) || CONTROL.test(token)) {
    fail('MODEL_PREFERENCE_INVALID')
  }
  const slash = token.indexOf('/')
  if (slash === -1) return makeRoute(defaultProvider, token, 'MODEL_PREFERENCE_INVALID')
  if (slash === 0 || slash === token.length - 1) fail('MODEL_PREFERENCE_INVALID')
  return makeRoute(token.slice(0, slash), token.slice(slash + 1), 'MODEL_PREFERENCE_INVALID')
}

export function selectTemplateModel(input: ModelSelectionInput): ModelSelection {
  const source = plain(input, 'MODEL_INPUT_INVALID')
  only(source, INPUT_KEYS, 'MODEL_INPUT_INVALID')
  const template = plain(own(source, 'template', 'MODEL_INPUT_INVALID'), 'MODEL_INPUT_INVALID')
  const trusted = routeList(own(source, 'trustedRoutes', 'MODEL_INPUT_INVALID'))
  const defaultRoute = modelRoute(own(source, 'defaultRoute', 'MODEL_INPUT_INVALID'), 'MODEL_ROUTE_INVALID')
  let selectedRoute: ModelRoute | undefined
  if (Object.hasOwn(source, 'selectedRoute')) {
    const raw = own(source, 'selectedRoute', 'MODEL_INPUT_INVALID')
    if (raw !== undefined) selectedRoute = modelRoute(raw, 'MODEL_ROUTE_INVALID')
  }
  if (!trusted.some(route => same(route, defaultRoute))) fail('MODEL_DEFAULT_UNAVAILABLE')
  const token = own(template, 'modelPreference', 'MODEL_PREFERENCE_MISSING')
  const wanted = preference(token, defaultRoute.provider)
  const matched = trusted.find(route => same(route, wanted))
  if (matched === undefined) fail('MODEL_ROUTE_UNAVAILABLE')
  if (selectedRoute !== undefined && !same(selectedRoute, matched)) fail('MODEL_SELECTION_REFUSED')
  return Object.freeze({ available: Object.freeze([matched]), selected: matched })
}
