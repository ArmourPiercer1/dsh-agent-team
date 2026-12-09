#!/usr/bin/env node
// verify-doc-refs — every root-relative documentation path cited in source
// comments must name a file that exists in this repository.
//
// Scan patterns: packages/**/*.ts, packages/**/*.mjs, tests/**/*.mjs and
// scripts/**/*.mjs. Built declarations, generated lib/ output, node_modules and
// vendor trees are excluded. A citation token is a root-relative documentation
// path ending in .md; the file it names is resolved from the repository root.
// The checker never rewrites source and never judges prose.
//
// CLI:
//   node scripts/verify-doc-refs.mjs [--root <dir>] [--json]
//
// Exit codes: 0 pass | 1 findings | 2 REFUSED

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPO_ROOT, globToRegExp, walkRepoFiles } from './verify-md-wrap.mjs'

const SCAN_GLOBS = ['packages/**/*.ts', 'packages/**/*.mjs', 'tests/**/*.mjs', 'scripts/**/*.mjs']

/** A root-relative documentation path token, extension included. */
const DOC_REF = /(?:\bdocs|\.agents\/notes)\/[A-Za-z0-9._/#-]+\.md/g

/**
 * Blank every code and string/comment-delimiter region, keeping line breaks and
 * the text inside `//` and block comments. The rule is about paths cited in
 * source comments; a path inside a string literal is fixture data (negative
 * controls deliberately name missing files), not a citation. This is a small
 * scanner, not a parser: backtick template literals are treated as strings, and
 * the only delimiters recognized in code are `//`, block comments and quotes.
 */
function commentsOnly(source) {
  const mask = source.split('').map((char) => (char === '\n' ? '\n' : ' '))
  let state = 'code'
  let quote = null
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    const next = source[index + 1]
    if (state === 'code') {
      if (char === '/' && next === '/') {
        state = 'line'
        mask[index] = ' '
        mask[index + 1] = ' '
        index += 1
      } else if (char === '/' && next === '*') {
        state = 'block'
        mask[index] = ' '
        mask[index + 1] = ' '
        index += 1
      } else if (char === '"' || char === "'" || char === '`') {
        state = 'string'
        quote = char
      }
    } else if (state === 'line') {
      if (char === '\n') {
        state = 'code'
        mask[index] = '\n'
      } else {
        mask[index] = char
      }
    } else if (state === 'block') {
      if (char === '*' && next === '/') {
        mask[index] = ' '
        mask[index + 1] = ' '
        index += 1
        state = 'code'
      } else {
        mask[index] = char
      }
    } else if (state === 'string') {
      if (char === '\\') index += 1
      else if (char === quote) state = 'code'
    }
  }
  return mask.join('')
}

/** Built output, declarations, dependency trees and vendored source are not repo-authored. */
function isExcluded(rel) {
  if (rel.endsWith('.d.ts')) return true
  const segments = rel.split('/')
  return segments.includes('node_modules') || segments.includes('lib') || segments.includes('vendor')
}

function findRefs(root, rel, source) {
  const findings = []
  const lines = commentsOnly(source).split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    for (const match of lines[index].matchAll(DOC_REF)) {
      const ref = match[0]
      if (!existsSync(resolve(root, ref))) {
        findings.push({ file: rel, line: index + 1, ref })
      }
    }
  }
  return findings
}

function parseArgs(argv) {
  const opts = { root: REPO_ROOT, json: false }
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
      return { refused: `UNKNOWN_FLAG: ${arg} is not a flag of verify-doc-refs (known: --root, --json)` }
    } else {
      return { refused: `UNEXPECTED_ARGUMENT: ${arg} is not positional input of verify-doc-refs` }
    }
  }
  return opts
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.refused) {
    console.error(`verify-doc-refs: REFUSED ${opts.refused}`)
    process.exit(2)
  }
  const { root, json } = opts

  const patterns = SCAN_GLOBS.map(globToRegExp)
  const files = walkRepoFiles(root)
    .filter((rel) => patterns.some((re) => re.test(rel)) && !isExcluded(rel))
    .sort()

  if (files.length === 0) {
    if (json) {
      console.log(JSON.stringify({ tool: 'verify-doc-refs', checked: 0, findings: [] }, null, 2))
    } else {
      console.log('verify-doc-refs: 0 files in scope (no source files under packages/, tests/, scripts/); nothing to check.')
    }
    process.exit(0)
  }

  const findings = []
  for (const rel of files) {
    let source
    try {
      source = readFileSync(resolve(root, rel), 'utf8')
    } catch (error) {
      console.error(`verify-doc-refs: REFUSED FILE_UNREADABLE: ${rel}: ${error.message}`)
      process.exit(2)
    }
    findings.push(...findRefs(root, rel, source))
  }

  if (json) {
    console.log(JSON.stringify({ tool: 'verify-doc-refs', checked: files.length, findings }, null, 2))
  } else {
    if (findings.length > 0) {
      console.error('verify-doc-refs: broken documentation references found in source comments (target does not exist):')
      for (const finding of findings) console.error(`  ${finding.file}:${finding.line}  ${finding.ref}`)
    }
    console.log(
      `verify-doc-refs: ${files.length} file(s) checked, ` +
        (findings.length > 0 ? `${findings.length} broken reference(s).` : 'all documentation references resolve.'),
    )
  }
  process.exit(findings.length > 0 ? 1 : 0)
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) main()
