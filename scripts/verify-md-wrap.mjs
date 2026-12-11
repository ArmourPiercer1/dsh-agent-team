#!/usr/bin/env node
// verify-md-wrap — reject Markdown prose paragraphs that span more than one
// physical line. The convention is one physical line per paragraph; editors
// soft-wrap for display, the file never stores the wrap.
//
// Ignored constructs (never grouped, never a finding): YAML frontmatter, fenced
// code blocks, table rows, list items and the indented paragraphs inside a list,
// HTML comments and standalone HTML tag lines, and ATX heading lines. A paragraph
// is a run of consecutive non-blank, non-special lines; any such run of 2 or more
// physical lines is one finding. The checker never rewrites a file.
//
// This module also owns the shared scope-manifest reader and glob expander used
// by verify-md-links.mjs and verify-doc-budgets.mjs: importing it has no side
// effects, the CLI only runs when this file is the entry point.
//
// CLI:
//   node scripts/verify-md-wrap.mjs [--root <dir>] [--json] [<file> ...]
// Default targets = the `include` globs of scripts/doc-standard.scope.json.
// Positional files override the default scope and are repo-relative paths.
//
// Exit codes: 0 pass | 1 findings | 2 REFUSED

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SCOPE_FILE = 'scripts/doc-standard.scope.json'

/** Directories that are never part of a documentation scan. */
const WALK_SKIP_DIRS = new Set(['.git', 'node_modules', '.artifacts', '.worktrees'])

/** Convert a repo-relative POSIX glob into an anchored regular expression. */
export function globToRegExp(glob) {
  let source = ''
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index]
    if (char === '*') {
      if (glob[index + 1] === '*') {
        index += 1
        if (glob[index + 1] === '/') {
          index += 1
          source += '(?:[^/]+/)*'
        } else {
          source += '.*'
        }
      } else {
        source += '[^/]*'
      }
    } else if (char === '?') {
      source += '[^/]'
    } else if ('\\^$+?.()|{}[]'.includes(char)) {
      source += `\\${char}`
    } else {
      source += char
    }
  }
  return new RegExp(`^${source}$`)
}

/** Every regular file under root as a sorted repo-relative POSIX path. */
export function walkRepoFiles(root) {
  const out = []
  const visit = (absDir, relDir) => {
    let entries
    try {
      entries = readdirSync(absDir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (WALK_SKIP_DIRS.has(entry.name)) continue
        visit(join(absDir, entry.name), rel)
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        out.push(rel)
      }
    }
  }
  visit(root, '')
  return out
}

/** Files matching any include glob and no exclude glob. */
export function expandScope(allFiles, include, exclude = []) {
  const includes = include.map(globToRegExp)
  const excludes = exclude.map(globToRegExp)
  return allFiles.filter(
    (file) => includes.some((re) => re.test(file)) && !excludes.some((re) => re.test(file)),
  )
}

/** Parse scripts/doc-standard.scope.json; null when the manifest is absent. */
export function loadScope(root) {
  const abs = join(root, SCOPE_FILE)
  if (!existsSync(abs)) return null
  const raw = JSON.parse(readFileSync(abs, 'utf8'))
  if (!Array.isArray(raw.include) || raw.include.some((p) => typeof p !== 'string')) {
    throw new Error(`${SCOPE_FILE}: "include" must be an array of strings`)
  }
  if (raw.exclude !== undefined && (!Array.isArray(raw.exclude) || raw.exclude.some((p) => typeof p !== 'string'))) {
    throw new Error(`${SCOPE_FILE}: "exclude" must be an array of strings`)
  }
  return raw
}

/** 1-based start line and physical-line count of every hard-wrapped paragraph. */
export function findWrappedParagraphs(source) {
  const lines = source.split(/\r?\n/)
  const findings = []
  let paragraph = null
  let inFence = null
  let inComment = false
  let inList = false

  const flush = () => {
    if (paragraph && paragraph.count >= 2) {
      findings.push({ line: paragraph.start, lines: paragraph.count })
    }
    paragraph = null
  }

  let index = 0
  if (lines[0] === '---') {
    index = 1
    while (index < lines.length && lines[index] !== '---') index += 1
    if (index < lines.length) index += 1
  }

  for (; index < lines.length; index += 1) {
    const raw = lines[index]
    const line = raw.trim()

    if (inFence) {
      const close = raw.match(/^\s*(`{3,}|~{3,})/)
      if (close && close[1][0] === inFence[0] && close[1].length >= inFence.length) inFence = null
      continue
    }
    const fence = raw.match(/^\s*(`{3,}|~{3,})/)
    if (fence) {
      flush()
      inFence = fence[1]
      continue
    }

    if (inComment) {
      if (line.includes('-->')) inComment = false
      continue
    }
    if (line.startsWith('<!--')) {
      flush()
      if (!line.includes('-->')) inComment = true
      continue
    }

    if (line === '') {
      flush()
      continue
    }

    if (/^#{1,6}(\s|$)/.test(line)) {
      flush()
      continue
    }

    // A setext underline turns the preceding line into a heading, not a paragraph.
    if (/^ {0,3}(?:=+|-+)\s*$/.test(raw) && paragraph && paragraph.count === 1) {
      paragraph = null
      continue
    }

    if (/^\s*\|/.test(raw)) {
      flush()
      continue
    }

    if (/^\s*(?:[-*+]|\d{1,9}[.)])\s+/.test(raw)) {
      flush()
      inList = true
      continue
    }

    if (inList) {
      // Indented continuation lines stay inside the list and are exempt.
      if (/^\s+/.test(raw)) continue
      inList = false
    }

    // Standalone HTML (for example an explicit <a id="..."> anchor) is structural.
    if (/^<\/?[A-Za-z][^>]*>\s*$/.test(line)) {
      flush()
      continue
    }

    const text = raw.replace(/^\s*(?:>\s?)+/, '').trim()
    if (text === '') {
      flush()
      continue
    }
    if (paragraph) paragraph.count += 1
    else paragraph = { start: index + 1, count: 1 }
  }
  flush()
  return findings
}

function parseArgs(argv) {
  const opts = { root: REPO_ROOT, json: false, files: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) return { refused: 'ROOT_VALUE_MISSING: --root needs a directory' }
      opts.root = resolve(value)
      index += 1
    } else if (arg === '--json') {
      opts.json = true
    } else if (arg.startsWith('-')) {
      return { refused: `UNKNOWN_FLAG: ${arg} is not a flag of verify-md-wrap (known: --root, --json)` }
    } else {
      opts.files.push(arg)
    }
  }
  return opts
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.refused) {
    console.error(`verify-md-wrap: REFUSED ${opts.refused}`)
    process.exit(2)
  }
  const { root, json } = opts

  let targets
  if (opts.files.length > 0) {
    targets = []
    for (const file of opts.files) {
      const abs = resolve(root, file)
      const rel = relative(root, abs).split(sep).join('/')
      if (rel.startsWith('../') || !existsSync(abs) || !statSync(abs).isFile()) {
        console.error(`verify-md-wrap: REFUSED FILE_NOT_FOUND: ${file} is not a file under ${root}`)
        process.exit(2)
      }
      targets.push(rel)
    }
  } else {
    let scope
    try {
      scope = loadScope(root)
    } catch (error) {
      console.error(`verify-md-wrap: REFUSED SCOPE_INVALID: ${error.message}`)
      process.exit(2)
    }
    if (!scope) {
      console.error(`verify-md-wrap: REFUSED SCOPE_MISSING: ${SCOPE_FILE} not found under ${root}`)
      process.exit(2)
    }
    targets = expandScope(walkRepoFiles(root), scope.include, scope.exclude)
      .filter((file) => file.endsWith('.md'))
      .sort()
  }
  targets = [...new Set(targets)]

  if (targets.length === 0) {
    if (json) {
      console.log(JSON.stringify({ tool: 'verify-md-wrap', checked: 0, findings: [] }, null, 2))
    } else {
      console.log('verify-md-wrap: 0 files in scope (no file matched the include patterns); nothing to check.')
    }
    process.exit(0)
  }

  const findings = []
  for (const file of targets) {
    let source
    try {
      source = readFileSync(join(root, file), 'utf8')
    } catch (error) {
      console.error(`verify-md-wrap: REFUSED FILE_UNREADABLE: ${file}: ${error.message}`)
      process.exit(2)
    }
    for (const finding of findWrappedParagraphs(source)) {
      findings.push({ file, line: finding.line, lines: finding.lines })
    }
  }

  if (json) {
    console.log(JSON.stringify({ tool: 'verify-md-wrap', checked: targets.length, findings }, null, 2))
  } else {
    if (findings.length > 0) {
      console.error('verify-md-wrap: hard-wrapped prose paragraphs found (write one physical line per paragraph):')
      for (const finding of findings) {
        console.error(`  ${finding.file}:${finding.line}  joined paragraph of ${finding.lines} lines`)
      }
    }
    console.log(
      `verify-md-wrap: ${targets.length} file(s) checked, ` +
        (findings.length > 0 ? `${findings.length} hard-wrapped paragraph(s).` : 'no hard-wrapped paragraphs.'),
    )
  }
  process.exit(findings.length > 0 ? 1 : 0)
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) main()
