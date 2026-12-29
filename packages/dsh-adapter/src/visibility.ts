import type { Agent, Host, WebName } from './services.ts'
import type { TeamToolSet } from './team-tools.ts'
import { present } from './identity.ts'

const READ = 'read'
type WebRoot = NonNullable<Host['web']>
export function hostWebOf(ctx: Host): WebRoot | undefined {
  try {
    const value: unknown = ctx.web
    if (!present(value)) return undefined
    const methods = value as Partial<WebRoot>
    if (typeof methods.search !== 'function' || typeof methods.fetch !== 'function' ||
      typeof methods.searchReady !== 'function' || typeof methods.fetchReady !== 'function') return undefined
    return value as unknown as WebRoot
  } catch { return undefined }
}

export function visibleMatches(
  ctx: Host, installed: ReadonlyMap<string, object>, native: { value: unknown } | undefined,
  agent: Agent, readVisible: boolean, webNames: readonly WebName[], commands: readonly string[],
  team: TeamToolSet, declared: ReadonlyMap<string, object>, creating = false,
): boolean {
  if (native === undefined) return false
  const visible = ctx.tools.getAll(agent)
  const actual = visible.map(tool => tool.name)
  const expected = new Set<string>([...webNames, ...commands])
  for (const name of commands) {
    if (!installed.has(name) || ctx.tools.get(name, agent) !== installed.get(name)) return false
  }
  for (const [name, definition] of team.definitions) {
    if (ctx.tools.get(name, agent) !== definition) return false
    expected.add(name)
  }
  for (const item of visible) if (team.accepts(item.name, item)) expected.add(item.name)
  for (const [name, definition] of declared) {
    if (ctx.tools.get(name, agent) !== definition) return false
    expected.add(name)
  }
  if (readVisible) expected.add(READ)
  if (!creating && actual.length !== expected.size) return false
  if (new Set(actual).size !== actual.length || actual.includes(READ) !== readVisible) return false
  if (!actual.every(name => expected.has(name))) return false
  if (readVisible) return ctx.tools.get(READ, agent) === native.value
  return ctx.tools.get(READ, agent) !== native.value
}
