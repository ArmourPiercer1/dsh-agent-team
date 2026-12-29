import { data, fields, freeze, requireValue, text } from './data.ts'

export type Verdict = 'deny' | 'ask' | 'allow'
export type PathRule = Readonly<{
  allow?: readonly string[]
  ask?: readonly string[]
  deny?: readonly string[]
  default?: 'ask' | 'deny'
}>
export type CompiledPathRule = Required<PathRule>

function validate(path: string) {
  text(path, 'path')
  if (path === '/') return
  requireValue(!path.includes('\\') && !path.includes('@WORKSPACE@') &&
    !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path), 'expected a POSIX path')
  for (const segment of (path.startsWith('/') ? path.slice(1) : path).split('/')) {
    requireValue(segment && segment !== '.' && segment !== '..' && segment.trim() === segment,
      'ambiguous path segment')
  }
}

// No normalization through ".." or alias resolution here. The execution layer
// must still verify the live object and parent at the point of use.
export function canonicalPath(input: string, workspace: string): string {
  validate(workspace)
  requireValue(workspace.startsWith('/'), 'workspace must be absolute')
  if (input === '.') return workspace
  validate(input)
  return input.startsWith('/') ? input : (workspace === '/' ? '' : workspace) + '/' + input
}

function containsCanonical(parent: string, path: string): boolean {
  return parent === path || path.startsWith(parent === '/' ? '/' : parent + '/')
}

export function coversPath(parent: string, path: string): boolean {
  validate(parent)
  validate(path)
  requireValue(parent.startsWith('/') && path.startsWith('/'), 'expected canonical absolute paths')
  return containsCanonical(parent, path)
}

export function compilePaths(rule: PathRule, workspace: string): CompiledPathRule {
  canonicalPath('.', workspace)
  const record = data(rule)
  fields(record, ['deny', 'ask', 'allow', 'default'], 'path rule')
  const fallback = record.default === undefined ? 'deny' : record.default
  requireValue(fallback === 'deny' || fallback === 'ask', 'invalid default verdict')
  const list = (values: readonly string[] = []) => {
    requireValue(Array.isArray(values), 'expected path list')
    const paths = values.map(path => canonicalPath(path, workspace))
    requireValue(new Set(paths).size === paths.length, 'duplicate path')
    return paths.sort()
  }
  return freeze({ allow: list(record.allow), ask: list(record.ask), deny: list(record.deny), default: fallback })
}

export function tracePath(
  rule: Omit<CompiledPathRule, 'default'> & { default: Verdict }, resource: string, contains = containsCanonical,
) {
  for (const verdict of ['deny', 'ask', 'allow'] as const) {
    const root = rule[verdict].findLast(path => contains(path, resource))
    if (root) return { verdict, root }
  }
  return { verdict: rule.default, root: 'default' }
}

export function matchPath(rule: CompiledPathRule, resource: string): Verdict {
  validate(resource)
  requireValue(resource.startsWith('/'), 'resource must be canonical')
  return tracePath(rule, resource).verdict
}
