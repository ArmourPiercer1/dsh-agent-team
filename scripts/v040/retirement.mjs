import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { units as defaultUnits } from './targets.mjs'
import { git } from './trees.mjs'

const sourcePath = file => /\.[cm]?[jt]sx?$/.test(file)
const currentTest = file => file.startsWith('tests/v040/')
const archived = file => /(?:^|\/)[._-]*archive(?:d|s)?[._-]*(?:\/|$)/i.test(file) ||
  /^packages\/legacy\//i.test(file) || /\.(?:old|legacy|bak)\./i.test(file)
const oldTest = file => !file.startsWith('tests/v040/') &&
  (/(?:^|\/)(?:tests?|__tests__)\//i.test(file) || /\.(?:test|spec)\.[^/]+$/i.test(file))
const live = file => !archived(file) && !oldTest(file)
const lineAt = (file, at) => file.getLineAndCharacterOfPosition(at).line + 1
const packageName = spec => spec.startsWith('@')
  ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]

function constant(node) {
  if (!node) return undefined
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node)) return constant(node.expression)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = constant(node.left)
    const right = constant(node.right)
    if (left !== undefined && right !== undefined) return left + right
  }
}

const extensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
function candidatePaths(raw) {
  const path = raw.replace(/\/+$/, '')
  if (!path) return []
  const found = [path, path.replace(/\.([cm]?)js(x?)$/, '.$1ts$2')]
  if (path.endsWith('.js')) found.push(path.slice(0, -3) + '.tsx')
  if (!posix.extname(path)) {
    found.push(...extensions.map(ext => path + ext))
    found.push(...extensions.map(ext => path + '/index' + ext))
  }
  return [...new Set(found)]
}

const normalized = (file, label = 'path') => {
  assert(typeof file === 'string' && file && !/[\\\0]/.test(file), 'invalid ' + label + ': ' + file)
  const path = posix.normalize(file).replace(/\/+$/, '')
  assert(path && path !== '.' && path !== '..' && !path.startsWith('../') &&
    !path.startsWith('/') && !/^[a-z]:/i.test(path), 'invalid ' + label + ': ' + file)
  return path
}

function prepareTargets(targets, files) {
  assert(Array.isArray(targets), 'targets must be an array')
  const names = [...files.keys()]
  return targets.map(name => {
    const path = normalized(name, 'target')
    const directory = name.endsWith('/') || (!files.has(path) &&
      (names.some(file => file.startsWith(path + '/')) || !posix.extname(path)))
    return { name, path, dir: directory }
  })
}

function exportPairs(exports) {
  const found = []
  function walk(key, value) {
    if (typeof value === 'string') found.push([key, value])
    else if (Array.isArray(value)) for (const item of value) walk(key, item)
    else if (value && typeof value === 'object') {
      for (const [name, item] of Object.entries(value)) walk(name.startsWith('.') ? name : key, item)
    }
  }
  if (exports !== undefined) walk('.', exports)
  return found
}

function manifestRows(text) {
  const file = ts.parseJsonText('package.json', text)
  const rows = []
  const visit = (node, section) => {
    if (ts.isStringLiteral(node) && section) {
      rows.push({ section, value: node.text, line: lineAt(file, node.getStart(file)) })
      return
    }
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop)) continue
        const name = ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name) ? prop.name.text : ''
        if (section) visit(prop.initializer, section)
        else if (['main', 'exports', 'bin', 'scripts'].includes(name)) visit(prop.initializer, name)
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const item of node.elements) visit(item, section)
    }
  }
  for (const statement of file.statements) {
    visit(ts.isExpressionStatement(statement) ? statement.expression : statement, '')
  }
  return rows
}

function repoRelative(root, value) {
  if (typeof value !== 'string' || !value || /[\\\0]/.test(value) ||
      value.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return null
  const path = posix.normalize(root ? posix.join(root, value) : value).replace(/\/+$/, '')
  return path && path !== '.' && path !== '..' && !path.startsWith('../') ? path : null
}

const commandPaths = command => [...command.matchAll(
  /(?:^|[\s"'=;&|])((?:\.\/)?[A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@-]+)*\.(?:[cm]?[jt]sx?|json))(?=$|[\s"';&|])/g,
)].map(match => match[1])

export function auditRetirement({ targets, files, units = defaultUnits, external = [] } = {}) {
  assert(files instanceof Map, 'files must be a Map')
  assert(Array.isArray(units), 'units must be an array')
  const rules = prepareTargets(targets, files)
  // The pinned previous release and isolated package installs are separate
  // trees. An external load is reviewed as a whole test file, never by glob.
  const used = new Set()
  function outside(source, node, kind) {
    if (!currentTest(source)) return false
    const expression = node.getText()
    const entry = external.find(x => x.source === source && x.kind === kind && x.expression === expression)
    if (!entry || !entry.reason?.trim() || used.has(entry)) return false
    const digest = createHash('sha256').update(files.get(source).replaceAll('\r\n', '\n')).digest('hex')
    if (entry.digest !== digest) return false
    used.add(entry)
    return true
  }
  const hit = new Set()
  const references = new Map()
  const unresolved = []
  const queue = []
  const seen = new Set()
  const covered = (rule, path) => rule.dir
    ? path === rule.path || path.startsWith(rule.path + '/') : path === rule.path
  const direct = new Map(rules.filter(rule => !rule.dir).map(rule => [rule.path, rule]))
  const directories = rules.filter(rule => rule.dir)
  const retired = path => direct.has(path) || directories.some(rule => covered(rule, path))

  const note = (source, line, paths) => {
    let matched = false
    for (const rule of new Set([...directories, ...paths.map(path => direct.get(path)).filter(Boolean)])) {
      const matches = paths.filter(path => covered(rule, path))
      if (!matches.length) continue
      matched = true
      hit.add(rule)
      const target = matches.find(path => files.has(path)) ?? matches[0]
      references.set(source + '\0' + line + '\0' + target, { source, target, line })
    }
    return matched
  }

  const add = path => {
    if (!path || !sourcePath(path) || !files.has(path) || !live(path) || retired(path) || seen.has(path)) return
    seen.add(path)
    queue.push(path)
  }

  const manifests = new Set([...files.keys()].filter(p =>
    /^(?:packages\/[^/]+\/)?package\.json$/.test(p) ||
    (retired(p) && p.endsWith('/package.json'))))
  for (const unit of units) {
    const seeds = [unit.entry, unit.root ? unit.root + 'index' : null,
      ...(unit.additionalFiles ?? []), ...Object.values(unit.subpaths ?? {})].filter(Boolean)
    for (const seed of seeds) {
      let dir = posix.dirname(seed)
      while (dir && dir !== '.') {
        const file = posix.join(dir, 'package.json')
        if (files.has(file)) { manifests.add(file); break }
        dir = posix.dirname(dir)
      }
    }
  }

  const packages = new Map()
  const known = new Set()
  const addPackage = (spec, path) => {
    if (!packages.has(spec)) packages.set(spec, new Set())
    packages.get(spec).add(path)
  }
  const indexManifest = (root, json) => {
    if (typeof json.name !== 'string' || !json.name) return
    known.add(json.name)
    if (typeof json.main === 'string') {
      const path = repoRelative(root, json.main)
      if (path) addPackage(json.name, path)
    }
    for (const [key, target] of exportPairs(json.exports)) {
      const path = repoRelative(root, target)
      if (path) addPackage(key === '.' ? json.name : json.name + '/' + key.replace(/^\.\//, ''), path)
    }
  }

  for (const file of manifests) {
    if (!live(file) && !retired(file)) continue
    const root = posix.dirname(file) === '.' ? '' : posix.dirname(file)
    const text = files.get(file) ?? ''
    let json
    try { json = JSON.parse(text) } catch {
      unresolved.push({ source: file, line: 1, kind: 'manifest' })
      continue
    }
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      unresolved.push({ source: file, line: 1, kind: 'manifest' })
      continue
    }
    indexManifest(root, json)
    if (retired(file)) continue
    for (const row of manifestRows(text)) {
      if (row.section === 'main' || row.section === 'exports' || row.section === 'bin') {
        const path = repoRelative(root, row.value)
        if (!path) continue
        const paths = candidatePaths(path)
        note(file, row.line, paths)
        paths.forEach(add)
      } else if (file === 'package.json' && row.section === 'scripts') {
        for (const token of commandPaths(row.value)) {
          const path = repoRelative(root, token)
          if (!path || archived(path) || oldTest(path)) continue
          const paths = candidatePaths(path)
          note(file, row.line, paths)
          paths.forEach(add)
        }
      }
    }
  }

  for (const unit of units) {
    if (unit.name && unit.entry && unit.rootExport !== false) addPackage(unit.name, normalized(unit.entry))
    for (const [spec, path] of Object.entries(unit.subpaths ?? {})) addPackage(spec, normalized(path))
  }
  for (const spec of packages.keys()) known.add(packageName(spec))

  const owns = (file, unit) => file === unit.entry || unit.additionalFiles?.includes(file) ||
    Object.values(unit.subpaths ?? {}).includes(file) || (!unit.single && unit.root && file.startsWith(unit.root))
  for (const file of files.keys()) {
    if (!sourcePath(file) || !live(file) || retired(file)) continue
    if (file.startsWith('scripts/v040/') || currentTest(file) || units.some(unit => owns(file, unit))) add(file)
  }

  const reference = (source, line, spec) => {
    let paths = []
    if (spec === '.' || spec === '..' || /^\.\.?\//.test(spec)) {
      const path = posix.normalize(posix.join(posix.dirname(source), spec)).replace(/\/+$/, '')
      if (!path || path === '.' || path === '..' || path.startsWith('../') || path.startsWith('/')) return
      paths = candidatePaths(path)
    } else {
      for (const mapped of packages.get(spec) ?? []) paths.push(...candidatePaths(mapped))
      if (!paths.length && known.has(packageName(spec))) {
        unresolved.push({ source, line, kind: 'package', specifier: spec })
      }
    }
    if (!paths.length) return
    paths = [...new Set(paths)]
    const found = note(source, line, paths)
    if (!found && spec.startsWith('.') && !paths.some(path => files.has(path))) {
      unresolved.push({ source, line, kind: 'missing', specifier: spec })
    }
    paths.forEach(add)
  }

  const dotted = node => ts.isIdentifier(node) ? node.text
    : ts.isPropertyAccessExpression(node) ? dotted(node.expression) + '.' + node.name.text : ''
  const forbidden = name => name === 'eval' || name === 'require.resolve' ||
    name === 'module.require' || name === 'process.getBuiltinModule' ||
    name.endsWith('.require') || name.endsWith('.eval')

  const scan = (source, file) => {
    const reject = (node, kind) => unresolved.push({ source, line: lineAt(file, node.getStart(file)), kind })
    const load = (node, spec) => reference(source, lineAt(file, node.getStart(file)), spec)
    const visit = node => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) load(node, node.moduleSpecifier.text)
      } else if (ts.isExternalModuleReference(node)) {
        if (node.expression && ts.isStringLiteralLike(node.expression)) load(node, node.expression.text)
        else reject(node, 'import-equals')
      } else if (ts.isImportTypeNode(node)) {
        if (ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
          load(node, node.argument.literal.text)
        } else reject(node, 'import-type')
      } else if (ts.isCallExpression(node)) {
        const first = node.arguments[0]
        const callee = node.expression
        const kind = callee.kind === ts.SyntaxKind.ImportKeyword ? 'import'
          : ts.isIdentifier(callee) && callee.text === 'require' ? 'require' : null
        if (kind) {
          const spec = first ? constant(first) : undefined
          if (spec !== undefined) load(node, spec)
          else if (kind !== 'import' || !outside(source, node, kind)) reject(node, kind)
        } else {
          const name = dotted(callee)
          if (forbidden(name)) reject(node, name)
        }
      }
      if (ts.isStringLiteralLike(node) && /^(?:\.\/)?(?:packages|scripts)\//.test(node.text)) {
        const path = repoRelative('', node.text)
        // A path used as data (e.g. a package root in the graph) does not
        // implicitly import an index. Actual module loads use candidatePaths.
        if (path && !outside(source, node, 'asset')) note(source, lineAt(file, node.getStart(file)), [path])
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }

  for (let index = 0; index < queue.length; index += 1) {
    const source = queue[index]
    const file = ts.createSourceFile(source, files.get(source) ?? '', ts.ScriptTarget.Latest, true)
    if (file.parseDiagnostics.length) {
      unresolved.push({ source, line: lineAt(file, file.parseDiagnostics[0].start ?? 0), kind: 'syntax' })
      continue
    }
    scan(source, file)
  }

  const byPosition = (a, b) => a.source.localeCompare(b.source) || a.line - b.line
  const refs = [...references.values()].sort((a, b) => byPosition(a, b) || a.target.localeCompare(b.target))
  const pending = unresolved.sort((a, b) => byPosition(a, b) ||
    a.kind.localeCompare(b.kind) || (a.specifier ?? '').localeCompare(b.specifier ?? ''))
  for (const item of external) if (!used.has(item)) pending.push({ source: item.source, kind: 'unverified external' })
  const eligible = pending.length ? [] : rules.filter(rule => !hit.has(rule)).map(rule => rule.name)
  return { eligible, references: refs, unresolved: pending, external: [...used] }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2)
  const { targets, external } = args[0] === '--inventory' ? JSON.parse(readFileSync(args[1], 'utf8')) : { targets: args }
  if (!targets.length) throw Error('usage: node scripts/v040/retirement.mjs <repo-path>...')
  const files = new Map()
  const tracked = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean)
  for (const file of tracked) {
    if (!existsSync(file) || !lstatSync(file).isFile()) continue
    // Even an archived package can still be imported by its public name.
    const inspectable = file === 'package.json' || file.endsWith('/package.json') ||
      (live(file) && sourcePath(file))
    files.set(file, inspectable ? readFileSync(file, 'utf8') : '')
  }
  const result = auditRetirement({ targets, files, external })
  console.log(JSON.stringify(result, null, 2))
  if (result.eligible.length !== targets.length) process.exitCode = 1
}
