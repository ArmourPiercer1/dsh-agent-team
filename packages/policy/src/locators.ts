// Compatibility for already decoded v3–v6 locators. Preserve authored strings
// (including relative vs absolute roots) until the consumer maps a workspace.
import { freeze } from './data.ts'
import { tracePath } from './resources.ts'
import type { Verdict } from './resources.ts'

export type PathRuleSet = Readonly<{
  mode: 'all' | 'restricted'
  allow: readonly string[]
  ask: readonly string[]
  deny: readonly string[]
}>
export type LocatorKey = Readonly<{ absolute: boolean, segments: readonly string[] }>
export type LaneLocatorDisposition = Verdict

export function toLocatorKey(locator: string): LocatorKey {
  const absolute = /^(?:[A-Za-z]:)?[\\/]/.test(locator)
  const segments = locator.split(/[\\/]+/).filter(part => part !== '' && part !== '.')
  return freeze({ absolute, segments })
}

export function keyCovers(parent: LocatorKey, child: LocatorKey) {
  return parent.absolute === child.absolute && parent.segments.every((s, i) => child.segments[i] === s)
}

export function coversLocator(parent: string, child: string) {
  return keyCovers(toLocatorKey(parent), toLocatorKey(child))
}

export function locatorsEquivalent(a: string, b: string) {
  return coversLocator(a, b) && coversLocator(b, a)
}

export function laneCoversDeny(rule: PathRuleSet, target: string) {
  return rule.deny.some(root => coversLocator(root, target))
}

export function laneCoversAsk(rule: PathRuleSet, target: string) {
  return rule.ask.some(root => coversLocator(root, target))
}

export function laneCoversAllow(rule: PathRuleSet, target: string) {
  return rule.mode === 'all' ? !laneCoversDeny(rule, target) : rule.allow.some(root => coversLocator(root, target))
}

export function matchLocator(rule: PathRuleSet, target: string): Verdict {
  return tracePath({ ...rule, default: rule.mode === 'all' ? 'allow' : 'deny' }, target, coversLocator).verdict
}

export function locatorWithinRuleSet(rule: PathRuleSet, target: string) {
  return matchLocator(rule, target) === 'allow'
}

export function laneWithinLane(inner: PathRuleSet, outer: PathRuleSet) {
  const roots = (lane: PathRuleSet) => [...lane.allow, ...lane.ask, ...lane.deny]
  const rank = { deny: 0, ask: 1, allow: 2 }
  return ['/', '.', ...roots(inner), ...roots(outer)].every(path =>
    rank[matchLocator(inner, path)] <= rank[matchLocator(outer, path)])
}

export function intersectAllowLocators(a: readonly string[], b: readonly string[]): readonly string[] {
  const result = new Set<string>()
  for (const left of a) for (const right of b) {
    if (coversLocator(left, right)) result.add(right)
    else if (coversLocator(right, left)) result.add(left)
  }
  return Object.freeze([...result])
}

export function intersectPathRuleSets(a: PathRuleSet, b: PathRuleSet): PathRuleSet {
  const all = a.mode === 'all' && b.mode === 'all'
  const allow = all ? [] : a.mode === 'all' ? [...b.allow] : b.mode === 'all' ? [...a.allow]
    : intersectAllowLocators(a.allow, b.allow)
  const deny = [...new Set([...a.deny, ...b.deny])]
  function pending(source: PathRuleSet, limit: PathRuleSet) {
    return limit.mode === 'all' ? source.ask : intersectAllowLocators(source.ask, [...limit.allow, ...limit.ask])
  }
  const ask = [...new Set([...pending(a, b), ...pending(b, a)])]
    .filter(path => !deny.some(root => coversLocator(root, path)))
  return freeze({ mode: all ? 'all' : 'restricted', allow, ask, deny })
}

export function toPathRuleSet(value: unknown): PathRuleSet {
  const rule = (value !== null && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const list = (v: unknown) => Array.isArray(v) ? v.filter((item): item is string => typeof item === 'string') : []
  return freeze({
    mode: rule.mode === 'all' ? 'all' : 'restricted',
    allow: list(rule.allow), ask: list(rule.ask), deny: list(rule.deny),
  })
}

export const WRITE_REQUIRES_READ_REFUSAL_CODES = ['WRITE_TARGET_NOT_WRITABLE', 'WRITE_REQUIRES_READ'] as const
export type WriteRequiresReadRefusalCode = typeof WRITE_REQUIRES_READ_REFUSAL_CODES[number]
export type WriteRequiresReadAccepted = Readonly<{
  ok: true, value: Readonly<{ locator: string, read: PathRuleSet, write: PathRuleSet }>
}>
export type WriteRequiresReadRefused = Readonly<{ ok: false, code: WriteRequiresReadRefusalCode, detail: string }>
export type WriteRequiresReadResult = WriteRequiresReadAccepted | WriteRequiresReadRefused

// Only for existing native edits whose executor must read the prior contents.
export function checkWriteRequiresRead(read: PathRuleSet, write: PathRuleSet, locator: string): WriteRequiresReadResult {
  if (!locatorWithinRuleSet(write, locator)) {
    return Object.freeze({ ok: false, code: 'WRITE_TARGET_NOT_WRITABLE', detail: 'write target is not authorized' })
  }
  if (!locatorWithinRuleSet(read, locator)) {
    return Object.freeze({ ok: false, code: 'WRITE_REQUIRES_READ', detail: 'native edit also requires read permission' })
  }
  return Object.freeze({ ok: true, value: Object.freeze({ locator, read, write }) })
}
