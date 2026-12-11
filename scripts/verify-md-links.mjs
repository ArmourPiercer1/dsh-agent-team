#!/usr/bin/env node
// verify-md-links — thin CLI over the shared link checker in scripts/doc-checks.mjs.
// Link parsing and resolution live in checkLinks(root, relFiles); this file only
// selects the corpus, reports findings, and owns the exit code. No link grammar is
// duplicated here.
//
// Default corpus = the standard's `include` globs plus every docs/**/*.md and
// .agents/notes/**/*.md source. The extra corpus-wide union mirrors the upstream
// gate: a link from any authored document into a local target is checked even
// when the source itself is legacy, while checkLinks keeps its own historical
// exemptions. Findings carry code LINK_DANGLING.
//
// CLI:
//   node scripts/verify-md-links.mjs [--root <dir>] [--json] [<file> ...]
// Positional files override the default corpus and are repo-relative paths.
//
// Exit codes: 0 pass | 1 findings | 2 REFUSED

import { existsSync, statSync } from 'node:fs'
import { resolve, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkLinks } from './doc-checks.mjs'
import {
  REPO_ROOT,
  SCOPE_FILE,
  expandScope,
  loadScope,
  walkRepoFiles,
} from './verify-md-wrap.mjs'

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
      return { refused: `UNKNOWN_FLAG: ${arg} is not a flag of verify-md-links (known: --root, --json)` }
    } else {
      opts.files.push(arg)
    }
  }
  return opts
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.refused) {
    console.error(`verify-md-links: REFUSED ${opts.refused}`)
    process.exit(2)
  }
  const { root, json } = opts

  let files
  if (opts.files.length > 0) {
    files = []
    for (const file of opts.files) {
      const abs = resolve(root, file)
      const rel = relative(root, abs).split(sep).join('/')
      if (rel.startsWith('../') || !existsSync(abs) || !statSync(abs).isFile()) {
        console.error(`verify-md-links: REFUSED FILE_NOT_FOUND: ${file} is not a file under ${root}`)
        process.exit(2)
      }
      files.push(rel)
    }
  } else {
    let scope
    try {
      scope = loadScope(root)
    } catch (error) {
      console.error(`verify-md-links: REFUSED SCOPE_INVALID: ${error.message}`)
      process.exit(2)
    }
    if (!scope) {
      console.error(`verify-md-links: REFUSED SCOPE_MISSING: ${SCOPE_FILE} not found under ${root}`)
      process.exit(2)
    }
    const all = walkRepoFiles(root)
    const included = expandScope(all, scope.include, scope.exclude).filter((file) => file.endsWith('.md'))
    const docs = all.filter((file) => file.startsWith('docs/') && file.endsWith('.md'))
    const notes = all.filter((file) => file.startsWith('.agents/notes/') && file.endsWith('.md'))
    files = [...new Set([...included, ...docs, ...notes])].sort()
  }
  files = [...new Set(files)]

  if (files.length === 0) {
    if (json) {
      console.log(JSON.stringify({ tool: 'verify-md-links', checked: 0, findings: [] }, null, 2))
    } else {
      console.log('verify-md-links: 0 files in scope (no authored Markdown found); nothing to check.')
    }
    process.exit(0)
  }

  const findings = checkLinks(root, files)

  if (json) {
    console.log(JSON.stringify({ tool: 'verify-md-links', checked: files.length, findings }, null, 2))
  } else {
    if (findings.length > 0) {
      console.error('verify-md-links: broken relative cross-links found:')
      for (const finding of findings) console.error(`  ${finding.detail}`)
    }
    console.log(
      `verify-md-links: ${files.length} file(s) checked, ` +
        (findings.length > 0 ? `${findings.length} broken relative link(s).` : 'all relative cross-links resolve.'),
    )
  }
  process.exit(findings.length > 0 ? 1 : 0)
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) main()
