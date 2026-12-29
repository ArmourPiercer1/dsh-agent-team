import assert from 'node:assert/strict'
import { posix } from 'node:path'
import ts from 'typescript'

const sourcePath = file => file && !/^(?:\/|[a-z]:)|[\\:\0]/i.test(file) && !file.split('/').includes('..') &&
  posix.normalize(file) === file && !file.startsWith('./')
const isTest = file => /(?:^|\/)(?:__tests__|tests?|testkit|fixtures|__mocks__)(?:\/|$)|\.(?:test|spec)\./.test(file)
const line = (source, at) => source.getLineAndCharacterOfPosition(at).line + 1

function literal(node) {
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isParenthesizedExpression(node)) return literal(node.expression)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = literal(node.left)
    const b = literal(node.right)
    if (a !== undefined && b !== undefined) return a + b
  }
}

function dependencies(file, text, declared, warnings) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  assert(!source.parseDiagnostics.length, file + ': invalid syntax')
  assert(!/@ts-nocheck\b/.test(text), file + ': disabled type checking')
  assert(!source.hasNoDefaultLib && !source.libReferenceDirectives.length, file + ': unexpected library directive')
  const names = new Set()
  const count = source.getLineStarts().length - Number(text.endsWith('\n'))
  if (count > 800) warnings.push(file + ': review ' + count + ' lines')
  for (const ref of source.referencedFiles) names.add('./' + ref.fileName)
  for (const ref of source.typeReferenceDirectives) names.add(ref.fileName)

  function visit(node) {
    if (ts.isFunctionLike(node) && node.body) {
      const start = line(source, node.getStart())
      if (line(source, node.end) - start >= 150) warnings.push(file + ':' + start + ' review function length')
    }
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) names.add(node.moduleSpecifier.text)
    } else if (ts.isExternalModuleReference(node)) names.add(node.expression.text)
    else if (ts.isImportTypeNode(node)) names.add(node.argument.literal?.text)
    else if (ts.isCallExpression(node)) {
      const callee = node.expression
      if (callee.kind === ts.SyntaxKind.ImportKeyword || callee.getText() === 'require') {
        const name = node.arguments.length && literal(node.arguments[0])
        if (name) names.add(name)
        else {
          assert(declared?.length, file + ': undeclared dynamic load at ' + line(source, node.getStart()))
          for (const item of declared) names.add(item)
        }
      }
      assert(!['eval', 'module.require', 'require.resolve', 'process.getBuiltinModule'].includes(callee.getText()),
        file + ': indirect load ' + callee.getText())
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return names
}

function resolveFile(files, file, path) {
  const candidates = [path, path.replace(/\.([cm]?)js(x?)$/, '.$1ts$2')]
  const match = candidates.find(name => Object.hasOwn(files, name))
  assert(match, file + ': unresolved local source ' + path)
  return match
}

function checkCycles(edges) {
  const done = new Set()
  const stack = new Set()
  function walk(from) {
    if (done.has(from)) return
    assert(!stack.has(from), 'cyclic import ' + [...stack, from].join(' -> '))
    stack.add(from)
    for (const to of edges[from]) walk(to)
    stack.delete(from)
    done.add(from)
  }
  for (const from of Object.keys(edges)) walk(from)
}

export function checkBoundaries({ files, units, aliases = {}, dynamic = {}, publicHost = [] }) {
  const roots = units.toSorted((a, b) => b.root.length - a.root.length)
  for (const key of ['name', 'id', 'root']) assert.equal(new Set(units.map(u => u[key])).size, units.length, 'duplicate ' + key)
  const owner = file => {
    const found = roots.find(unit => unit.single ? file === unit.entry : file.startsWith(unit.root)) ??
      roots.find(unit => unit.additionalFiles?.includes(file))
    assert(found && sourcePath(file) && !isTest(file), 'unowned or test source ' + file)
    return found
  }
  for (const unit of units) {
    assert(sourcePath(unit.root) && unit.root.endsWith('/') && owner(unit.entry) === unit, 'bad root ' + unit.root)
    assert(unit.allow.every(name => units.some(u => u.id === name)), 'unknown dependency ' + unit.id)
  }
  const publicFiles = new Map()
  for (const unit of units) {
    if (unit.rootExport !== false) {
      assert(!publicFiles.has(unit.name), 'duplicate public entry ' + unit.name)
      publicFiles.set(unit.name, unit.entry)
    }
    for (const [name, file] of Object.entries(unit.subpaths ?? {})) {
      assert(sourcePath(file) && owner(file) === unit && name.startsWith(unit.name + '/') &&
        sourcePath(name) && !/[*?]/.test(name), 'bad public subpath ' + name)
      assert(!publicFiles.has(name), 'duplicate public entry ' + name)
      publicFiles.set(name, file)
    }
  }
  function follow(name) {
    const seen = new Set()
    while (Object.hasOwn(aliases, name)) {
      assert(!seen.has(name), 'alias cycle ' + name)
      seen.add(name)
      name = aliases[name]
    }
    return name
  }
  for (const alias of Object.keys(aliases)) follow(alias)

  function resolve(file, dep) {
    const here = owner(file)
    const spec = follow(dep)
    const problem = file + ': disallowed dependency ' + dep
    assert(typeof spec === 'string' && spec && !spec.includes('\\') && !isTest(spec), problem)
    if (/^\.\.?\//.test(spec)) {
      const path = resolveFile(files, file, posix.join(posix.dirname(file), spec))
      assert(owner(path) === here, problem)
      return path
    }
    const exported = publicFiles.get(spec)
    if (exported !== undefined) {
      const target = owner(exported)
      assert(Object.hasOwn(files, exported) &&
        (target === here || here.allow.includes(target.id)), problem)
      return exported
    }
    if (Object.hasOwn(files, spec)) {
      const target = owner(spec)
      assert(target === here || (target.rootExport !== false && spec === target.entry &&
        here.allow.includes(target.id) && spec !== dep), problem)
      return spec
    }
    assert(!units.some(u => spec.startsWith(u.name + '/')), problem)
    if (spec.startsWith('@deepseek-ai/')) {
      assert(here.host && (here.publicHost ?? publicHost).includes(spec) && !spec.includes('/src/'), problem)
    } else if (spec.startsWith('node:')) assert(here.builtin?.includes(spec), problem)
    else assert(here.external?.includes(spec), problem)
  }

  const edges = {}
  const warnings = []
  for (const [file, text] of Object.entries(files)) {
    owner(file)
    assert(/\.[cm]?tsx?$/.test(file), 'untyped source ' + file)
    const targets = [...dependencies(file, text, dynamic[file], warnings)].map(name => resolve(file, name))
    edges[file] = [...new Set(targets.filter(Boolean))].sort()
  }
  checkCycles(edges)
  return { edges, warnings }
}
