/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"model-selection","evidence":["test:pass"],"tests":[
  ["v040-r51-model-selection-1","a qualified preference selects only its trusted exact route","Model selection honors the qualified route and fails closed on unresolved choices"],
  ["v040-r51-model-selection-2","a bare model name inherits the default provider and never scans other providers","Model selection honors the qualified route and fails closed on unresolved choices"],
  ["v040-r51-model-selection-3","only the first slash separates provider, so later slashes stay in the model id","Model selection honors the qualified route and fails closed on unresolved choices"],
  ["v040-r51-model-selection-4","a supplied selection is pinned, and a stale selection refuses without fallback","Model selection honors the qualified route and fails closed on unresolved choices"],
  ["v040-r51-model-selection-5","missing or malformed blueprint preferences are refused conservatively","Model selection honors the qualified route and fails closed on unresolved choices"],
  ["v040-r51-model-selection-6","invalid routes, duplicates and untrusted defaults cannot become authorization","Model selection honors the qualified route and fails closed on unresolved choices"],
  ["v040-r51-model-selection-7","credentials and URLs cannot enter results or errors","Model selection honors the qualified route and fails closed on unresolved choices"],
  ["v040-r51-model-selection-8","the result is an immutable snapshot of mutable caller data","Model selection honors the qualified route and fails closed on unresolved choices"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { ModelSelectionError, selectTemplateModel } from '../../../packages/runtime/src/composition/model-selection.ts'

const route = (provider, model) => Object.freeze({ provider, model })

const refuse = (action, code) => {
  assert.throws(action, error => {
    assert.ok(error instanceof ModelSelectionError)
    assert.equal(error.code, code)
    assert.equal(error.message, code)
    return true
  })
}

const select = (overrides = {}) => selectTemplateModel({
  template: Object.freeze({ templateId: 'researcher', modelPreference: 'openai/gpt-5' }),
  trustedRoutes: Object.freeze([route('openai', 'gpt-5'), route('anthropic', 'claude')]),
  defaultRoute: route('anthropic', 'claude'),
  ...overrides,
})

test('a qualified preference selects only its trusted exact route', () => {
  const gpt = route('openai', 'gpt-5')
  const claude = route('anthropic', 'claude')
  const result = select({ trustedRoutes: [claude, gpt], defaultRoute: claude })
  assert.deepEqual(result, { available: [gpt], selected: gpt })
  assert.ok(Object.isFrozen(result))
  assert.ok(Object.isFrozen(result.available))
  assert.ok(Object.isFrozen(result.available[0]))
  assert.ok(Object.isFrozen(result.selected))
})

test('a bare model name inherits the default provider and never scans other providers', () => {
  const localBase = route('local', 'base')
  const localGpt = route('local', 'gpt-5')
  const remoteGpt = route('openai', 'gpt-5')
  const result = select({
    template: { modelPreference: 'gpt-5' },
    trustedRoutes: [remoteGpt, localBase, localGpt],
    defaultRoute: localBase,
  })
  assert.deepEqual(result.available, [localGpt])
  assert.deepEqual(result.selected, localGpt)
  refuse(() => select({
    template: { modelPreference: 'gpt-5' },
    trustedRoutes: [remoteGpt, localBase],
    defaultRoute: localBase,
  }), 'MODEL_ROUTE_UNAVAILABLE')
})

test('only the first slash separates provider, so later slashes stay in the model id', () => {
  const nested = route('openrouter', 'meta/llama-4')
  const mistakenBare = route('meta', 'llama-4')
  const fallback = route('openrouter', 'default')
  const result = select({
    template: { modelPreference: 'openrouter/meta/llama-4' },
    trustedRoutes: [mistakenBare, nested, fallback],
    defaultRoute: fallback,
  })
  assert.deepEqual(result.selected, nested)
  refuse(() => select({
    template: { modelPreference: 'meta/llama-4' },
    trustedRoutes: [nested, fallback],
    defaultRoute: fallback,
  }), 'MODEL_ROUTE_UNAVAILABLE')
})

test('a supplied selection is pinned, and a stale selection refuses without fallback', () => {
  const gpt = route('openai', 'gpt-5')
  const prior = route('openai', 'gpt-4')
  const claude = route('anthropic', 'claude')
  assert.deepEqual(select({ selectedRoute: gpt }).selected, gpt)
  refuse(() => select({ selectedRoute: prior }), 'MODEL_SELECTION_REFUSED')
  refuse(() => select({
    trustedRoutes: [gpt, claude],
    defaultRoute: claude,
    selectedRoute: prior,
  }), 'MODEL_SELECTION_REFUSED')
})

test('missing or malformed blueprint preferences are refused conservatively', () => {
  refuse(() => select({ template: {} }), 'MODEL_PREFERENCE_MISSING')
  for (const modelPreference of ['', ' openai/gpt-5', 'openai/gpt-5 ', '/gpt-5', 'openai/', 'openai\n/gpt-5', 7, null]) {
    refuse(() => select({ template: { modelPreference } }), 'MODEL_PREFERENCE_INVALID')
  }
})

test('invalid routes, duplicates and untrusted defaults cannot become authorization', () => {
  const gpt = route('openai', 'gpt-5')
  refuse(() => select({ trustedRoutes: [gpt, gpt] }), 'MODEL_ROUTE_DUPLICATE')
  refuse(() => select({ defaultRoute: route('openai', 'other') }), 'MODEL_DEFAULT_UNAVAILABLE')
  refuse(() => select({ trustedRoutes: 'openai/gpt-5' }), 'MODEL_INPUT_INVALID')
  refuse(() => select({ apiKey: 'secret-value' }), 'MODEL_INPUT_INVALID')
  refuse(() => select({ selectedRoute: null }), 'MODEL_ROUTE_INVALID')
})

test('credentials and URLs cannot enter results or errors', () => {
  const secret = 'sk-live-private-value'
  const url = 'https://user:password@example.invalid/v1'
  const poisoned = { provider: 'openai', model: 'gpt-5', apiKey: secret, baseUrl: url }
  refuse(() => select({ trustedRoutes: [poisoned, route('anthropic', 'claude')] }), 'MODEL_ROUTE_INVALID')
  refuse(() => select({ trustedRoutes: [{ provider: url, model: 'gpt-5' }] }), 'MODEL_ROUTE_INVALID')
  refuse(() => select({ template: { modelPreference: url } }), 'MODEL_PREFERENCE_INVALID')
  try {
    select({ trustedRoutes: [poisoned] })
    assert.fail('expected refusal')
  } catch (error) {
    assert.ok(error instanceof ModelSelectionError)
    assert.ok(!error.message.includes(secret))
    assert.ok(!error.message.includes(url))
  }
})

test('the result is an immutable snapshot of mutable caller data', () => {
  const mutable = { provider: 'openai', model: 'gpt-5' }
  const list = [mutable]
  const result = select({ trustedRoutes: list, defaultRoute: mutable })
  mutable.provider = 'changed'
  mutable.model = 'changed'
  list.length = 0
  assert.deepEqual(result.selected, route('openai', 'gpt-5'))
  assert.deepEqual(result.available, [route('openai', 'gpt-5')])
})
