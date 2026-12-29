// Compatibility for already decoded v3–v6 locators. Preserve authored strings
// (including relative vs absolute roots) until the consumer maps a workspace.
import { data, fields, freeze, requireValue, text } from './data.ts'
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

function parseLocator(locator: unknown): LocatorKey {
  text(locator, 'locator')
  const absolute = /^(?:[A-Za-z]:)?[\\/]/.test(locator)
  const segments: string[] = []
  for (const part of locator.split(/[\\/]+/)) {
    if (part === '' || part === '.') continue
    requireValue(
      part !== '..' && !/^[A-Za-z]:\.\.$/.test(part),
      'invalid parent locator segment',
    )
    requireValue(part.trim() === part, 'invalid locator segment')
    segments.push(part)
  }
  return freeze({ absolute, segments })
}

function readKey(value: unknown): LocatorKey {
  const key = data(value) as Record<string, unknown>
  fields(key, ['absolute', 'segments'], 'locator key')
  const absolute = key.absolute
  const segments = key.segments
  requireValue(typeof absolute === 'boolean', 'invalid locator key')
  requireValue(Array.isArray(segments), 'invalid locator key')
  return freeze({
    absolute,
    segments: segments.map((segment: unknown) => {
      text(segment, 'locator segment')
      requireValue(
        segment !== '.' && segment !== '..' && !/[\\/]/.test(segment),
        'invalid locator segment',
      )
      return segment
    }),
  })
}

function coversKeys(parent: LocatorKey, child: LocatorKey) {
  return parent.absolute === child.absolute && parent.segments.every((s, i) => child.segments[i] === s)
}

function matchesKey(root: string, target: LocatorKey) {
  return coversKeys(parseLocator(root), target)
}

function validateLocatorList(value: unknown, name: string): readonly string[] {
  requireValue(Array.isArray(value), 'invalid ' + name + ' list')
  return freeze(value.map((item: unknown) => {
    requireValue(typeof item === 'string', 'invalid locator in ' + name)
    parseLocator(item)
    return item
  }))
}

function readMode(value: unknown): 'all' | 'restricted' {
  requireValue(value === 'all' || value === 'restricted', 'invalid path rule mode')
  return value === 'all' ? 'all' : 'restricted'
}

function readRuleSet(value: unknown): PathRuleSet {
  const source = data(value) as Record<string, unknown>
  fields(source, ['mode', 'allow', 'ask', 'deny'], 'path rule set')
  return freeze({
    mode: readMode(source.mode),
    allow: validateLocatorList(source.allow, 'allow'),
    ask: validateLocatorList(source.ask, 'ask'),
    deny: validateLocatorList(source.deny, 'deny'),
  })
}

export function toLocatorKey(locator: string): LocatorKey {
  return parseLocator(locator)
}

export function keyCovers(parent: LocatorKey, child: LocatorKey) {
  return coversKeys(readKey(parent), readKey(child))
}

export function coversLocator(parent: string, child: string) {
  return coversKeys(parseLocator(parent), parseLocator(child))
}

export function locatorsEquivalent(a: string, b: string) {
  return coversLocator(a, b) && coversLocator(b, a)
}

export function laneCoversDeny(rule: PathRuleSet, target: string) {
  const checked = readRuleSet(rule)
  const key = parseLocator(target)
  return checked.deny.some(root => matchesKey(root, key))
}

export function laneCoversAsk(rule: PathRuleSet, target: string) {
  const checked = readRuleSet(rule)
  const key = parseLocator(target)
  return checked.ask.some(root => matchesKey(root, key))
}

export function laneCoversAllow(rule: PathRuleSet, target: string) {
  const checked = readRuleSet(rule)
  const key = parseLocator(target)
  return checked.mode === 'all'
    ? !checked.deny.some(root => matchesKey(root, key))
    : checked.allow.some(root => matchesKey(root, key))
}

export function matchLocator(rule: PathRuleSet, target: string): Verdict {
  const checked = readRuleSet(rule)
  parseLocator(target)
  return tracePath(
    { ...checked, default: checked.mode === 'all' ? 'allow' : 'deny' },
    target,
    coversLocator,
  ).verdict
}

export function locatorWithinRuleSet(rule: PathRuleSet, target: string) {
  return matchLocator(rule, target) === 'allow'
}

export function laneWithinLane(inner: PathRuleSet, outer: PathRuleSet) {
  const inside = readRuleSet(inner)
  const outside = readRuleSet(outer)
  const roots = (lane: PathRuleSet) => [...lane.allow, ...lane.ask, ...lane.deny]
  const rank = { deny: 0, ask: 1, allow: 2 }
  return ['/', '.', ...roots(inside), ...roots(outside)].every(path =>
    rank[matchLocator(inside, path)] <= rank[matchLocator(outside, path)])
}

export function intersectAllowLocators(a: readonly string[], b: readonly string[]): readonly string[] {
  const left = validateLocatorList(data(a), 'allow')
  const right = validateLocatorList(data(b), 'allow')
  const result = new Set<string>()
  for (const one of left) for (const other of right) {
    if (coversLocator(one, other)) result.add(other)
    else if (coversLocator(other, one)) result.add(one)
  }
  return freeze([...result])
}

export function intersectPathRuleSets(a: PathRuleSet, b: PathRuleSet): PathRuleSet {
  const left = readRuleSet(a)
  const right = readRuleSet(b)
  const all = left.mode === 'all' && right.mode === 'all'
  const allow = all ? [] : left.mode === 'all' ? [...right.allow] : right.mode === 'all' ? [...left.allow]
    : intersectAllowLocators(left.allow, right.allow)
  const deny = [...new Set([...left.deny, ...right.deny])]
  function pending(source: PathRuleSet, limit: PathRuleSet) {
    return limit.mode === 'all' ? source.ask : intersectAllowLocators(source.ask, [...limit.allow, ...limit.ask])
  }
  const ask = [...new Set([...pending(left, right), ...pending(right, left)])]
    .filter(path => !deny.some(root => coversLocator(root, path)))
  return freeze({ mode: all ? 'all' : 'restricted', allow, ask, deny })
}

export function toPathRuleSet(value: unknown): PathRuleSet {
  const source = data(value === undefined ? {} : value) as Record<string, unknown>
  fields(source, ['mode', 'allow', 'ask', 'deny'], 'path rule set')
  const list = (name: string): readonly string[] =>
    Object.hasOwn(source, name) ? validateLocatorList(source[name], name) : freeze([])
  return freeze({
    mode: Object.hasOwn(source, 'mode') ? readMode(source.mode) : 'restricted',
    allow: list('allow'),
    ask: list('ask'),
    deny: list('deny'),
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
  const writable = locatorWithinRuleSet(write, locator)
  const readable = locatorWithinRuleSet(read, locator)
  if (!writable) {
    return Object.freeze({ ok: false, code: 'WRITE_TARGET_NOT_WRITABLE', detail: 'write target is not authorized' })
  }
  if (!readable) {
    return Object.freeze({ ok: false, code: 'WRITE_REQUIRES_READ', detail: 'native edit also requires read permission' })
  }
  return Object.freeze({ ok: true, value: Object.freeze({ locator, read, write }) })
}
