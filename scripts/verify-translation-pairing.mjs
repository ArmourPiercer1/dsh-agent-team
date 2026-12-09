#!/usr/bin/env node
/**
 * Enforce complete Chinese/English documentation pairs, matching Markdown
 * structure, locale-correct paired-document links, language switchers, and a
 * canonical section-keyed consistency record for every in-scope document.
 *
 * This repo's primary authored language is Chinese and keeps the unsuffixed
 * path `foo.md`; the English counterpart is `foo.en.md`; the record is
 * `foo.i18n.yaml`. The record keys stay `en` / `zh` so the YAML format is
 * identical to the DSH contract (docs/i18n/README.md).
 *
 * CLI:
 *   node scripts/verify-translation-pairing.mjs                  corpus check
 *   node scripts/verify-translation-pairing.mjs <pair...>       scoped check
 *   node scripts/verify-translation-pairing.mjs --list          state report
 *   node scripts/verify-translation-pairing.mjs --write <pair...>
 *   node scripts/verify-translation-pairing.mjs --write --all
 *   --root <path>                                               corpus root
 *
 * Exit codes: 0 ok, 1 violations, 2 refusal (bad flag/manifest/unknown pair).
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, posix, resolve } from 'node:path'

const DEFAULT_ROOT = resolve(import.meta.dirname, '..')
const MANIFEST_PATH = 'scripts/translation-pairing.manifest.json'
const HASH_HEX_LENGTH = 16
const HASH_ALGORITHM = 'sha256'

/** Directories never walked for discovery. */
const SKIP_DIRECTORIES = new Set([
  '.git',
  '.worktrees',
  '.artifacts',
  'node_modules',
  '.pnpm-store',
  '.cache',
  '.sessions',
  '.storages',
  'coverage',
  'dist',
  'tmp',
])

const KNOWN_FLAGS = new Set(['--list', '--write', '--all'])

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

/**
 * Normalize one CLI pair argument to the pair's unsuffixed Chinese anchor.
 * Any of the three files (`foo.md`, `foo.en.md`, `foo.i18n.yaml`) or the bare
 * `foo` stem names the same pair; platform separators are accepted.
 *
 * @param {string} argument
 * @returns {string}
 */
export function pairAnchorOfArgument(argument) {
  const normalized = argument.split('\\').join('/').replace(/^\.\//, '')
  if (normalized.endsWith('.en.md')) return `${normalized.slice(0, -'.en.md'.length)}.md`
  if (normalized.endsWith('.i18n.yaml')) return `${normalized.slice(0, -'.i18n.yaml'.length)}.md`
  if (normalized.endsWith('.md')) return normalized
  return `${normalized}.md`
}

/** The three repository-relative files that form one pair. */
function pairPaths(anchor) {
  if (!anchor.endsWith('.md') || anchor.endsWith('.en.md')) {
    throw new Error(`expected an unsuffixed Chinese Markdown anchor, received ${JSON.stringify(anchor)}`)
  }
  return {
    zh: anchor,
    en: anchor.replace(/\.md$/, '.en.md'),
    record: anchor.replace(/\.md$/, '.i18n.yaml'),
  }
}

/**
 * Parse and validate CLI arguments.
 *
 * @param {string[]} argv
 * @returns {{root: string, mode: 'check'|'list'|'write', scope: 'corpus'|'pairs', anchors: string[]}}
 */
function parseCliArguments(argv) {
  let root = DEFAULT_ROOT
  const flags = []
  const positional = []
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]
    if (argument === '--root') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--root requires a directory path')
      root = resolve(value)
      index++
      continue
    }
    if (argument.startsWith('--root=')) {
      const value = argument.slice('--root='.length)
      if (value === '') throw new Error('--root requires a directory path')
      root = resolve(value)
      continue
    }
    if (argument.startsWith('--')) {
      if (!KNOWN_FLAGS.has(argument)) throw new Error(`unknown flag(s): ${argument}`)
      flags.push(argument)
      continue
    }
    positional.push(argument)
  }

  const listMode = flags.includes('--list')
  const writeMode = flags.includes('--write')
  const allMode = flags.includes('--all')
  if (listMode && (writeMode || allMode || positional.length > 0)) {
    throw new Error('--list reports the whole corpus and takes no other flags or paths')
  }
  if (allMode && !writeMode) throw new Error('--all only applies to --write')
  const anchors = [...new Set(positional.map(pairAnchorOfArgument))].sort()
  if (writeMode) {
    if (anchors.length > 0 && allMode) throw new Error('--write takes either pair paths or --all, not both')
    if (anchors.length === 0 && !allMode) {
      throw new Error('--write requires the pair(s) you confirmed (any file of a pair), or --all to re-record every complete pair; recording pairs you did not review blesses unconfirmed content')
    }
    return { root, mode: 'write', scope: allMode ? 'corpus' : 'pairs', anchors }
  }
  if (listMode) return { root, mode: 'list', scope: 'corpus', anchors: [] }
  return { root, mode: 'check', scope: anchors.length > 0 ? 'pairs' : 'corpus', anchors }
}

// ---------------------------------------------------------------------------
// Manifest and globs
// ---------------------------------------------------------------------------

/**
 * Translate one plain repo-relative glob into an anchored RegExp.
 * Supports `**` (any characters, including `/`), `*` (one path segment) and
 * `?` (one non-separator character). No dependencies, no brace expansion.
 *
 * @param {string} glob
 * @returns {RegExp}
 */
function globToRegExp(glob) {
  let source = '^'
  for (let index = 0; index < glob.length; index++) {
    const character = glob[index]
    if (character === '*') {
      if (glob[index + 1] === '*') {
        index++
        if (glob[index + 1] === '/') {
          index++
          source += '(?:[^/]+/)*'
        } else {
          source += '.*'
        }
      } else {
        source += '[^/]*'
      }
      continue
    }
    if (character === '?') {
      source += '[^/]'
      continue
    }
    source += /[\\^$.|+()[\]{}]/.test(character) ? `\\${character}` : character
  }
  return new RegExp(`${source}$`)
}

const globCache = new Map()

/** Match one repo-relative path against one manifest glob or exact path. */
function matchesGlob(glob, path) {
  if (glob.endsWith('/')) return path.startsWith(glob)
  let regex = globCache.get(glob)
  if (regex === undefined) {
    regex = globToRegExp(glob)
    globCache.set(glob, regex)
  }
  return regex.test(path)
}

function hasWildcard(value) {
  return /[*?]/.test(value)
}

/** Walk one repository directory, collecting file paths relative to the root. */
function walkFiles(root, relativeDirectory, out) {
  const absolute = join(root, relativeDirectory)
  let entries
  try {
    entries = readdirSync(absolute, { withFileTypes: true })
  } catch {
    return
  }
  entries.sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    if (SKIP_DIRECTORIES.has(entry.name) || entry.name.startsWith('.tmp-')) continue
    const relative = relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`
    if (entry.isDirectory()) {
      walkFiles(root, relative, out)
    } else if (entry.isFile()) {
      out.push(relative)
    }
  }
}

/** Literal path prefix of a glob: an exact file, or a directory to walk. */
function literalRoot(glob) {
  const wildcard = glob.search(/[*?]/)
  if (wildcard === -1) return { kind: 'file', path: glob }
  const head = glob.slice(0, wildcard)
  const slash = head.lastIndexOf('/')
  return { kind: 'dir', path: slash === -1 ? '' : head.slice(0, slash) }
}

/**
 * Parse and validate the pairing manifest.
 *
 * @param {string} content
 * @returns {{include: string[], excluded: {path: string, reason: string}[]}}
 */
function parseManifest(content) {
  let value
  try {
    value = JSON.parse(content)
  } catch (error) {
    throw new Error(`${MANIFEST_PATH}: invalid JSON (${error instanceof Error ? error.message : String(error)})`)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${MANIFEST_PATH}: expected an object`)
  }
  const unsupported = Object.keys(value).filter(field => !['_note', 'include', 'excluded'].includes(field))
  if (unsupported.length > 0) {
    throw new Error(`${MANIFEST_PATH}: unsupported field(s): ${unsupported.join(', ')}`)
  }
  if (!Array.isArray(value.include) || value.include.length === 0) {
    throw new Error(`${MANIFEST_PATH}: include must be a non-empty array of repo-relative globs`)
  }
  if (!value.include.every(entry => typeof entry === 'string' && entry !== '')) {
    throw new Error(`${MANIFEST_PATH}: include must be a non-empty array of repo-relative globs`)
  }
  if (!Array.isArray(value.excluded)) {
    throw new Error(`${MANIFEST_PATH}: excluded must be an array of {path, reason} entries`)
  }
  const excluded = value.excluded.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`${MANIFEST_PATH}: excluded[${index}] must be an object with path and reason`)
    }
    const { path, reason } = entry
    if (typeof path !== 'string' || path === '' || typeof reason !== 'string' || reason === '') {
      throw new Error(`${MANIFEST_PATH}: excluded[${index}] must have non-empty path and reason strings`)
    }
    return { path, reason }
  })
  return { include: value.include, excluded }
}

// ---------------------------------------------------------------------------
// Markdown parsing
// ---------------------------------------------------------------------------

const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/
const LIST_ITEM = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+)(.*)$/
const THEMATIC_BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const DEFINITION_LINE = /^ {0,3}\[([^\]]+)\]:[ \t]*(\S+)(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/
const GENERATED_BEGIN = /^<!-- BEGIN GENERATED (\S+)(?: [^>]*)? -->$/
const GENERATED_END = /^<!-- END GENERATED (\S+) -->$/
const GENERATED_HINT = /^<!-- (?:BEGIN|END) GENERATED /
const HTML_BLOCK_START = /^ {0,3}<!--/
const BLOCKQUOTE_START = /^ {0,3}>/

/** Split a GFM table row into trimmed cells, honouring escaped pipes. */
function splitTableRow(line) {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1)
  return text.split(/(?<!\\)\|/).map(cell => cell.trim())
}

function isTableDelimiter(line) {
  if (!line.includes('-')) return false
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every(cell => /^:?-+:?$/.test(cell))
}

/**
 * Locate every generated region. Markers are line-delimited and must be
 * complete, matched, and non-nested; any marker-looking malformed line is an
 * error rather than silently unchecked prose.
 *
 * @param {string[]} lines
 * @returns {{slug: string, begin: number, end: number}[]}
 */
function scanGeneratedRegions(lines) {
  const regions = []
  let open = null
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const begin = GENERATED_BEGIN.exec(line)
    if (begin?.[1] !== undefined) {
      if (open !== null) throw new Error('generated region BEGIN marker nested inside an open region')
      open = { slug: begin[1], begin: index }
      continue
    }
    const end = GENERATED_END.exec(line)
    if (end?.[1] !== undefined) {
      if (open === null) throw new Error('generated region END marker without a BEGIN')
      if (end[1] !== open.slug) {
        throw new Error(`generated region END slug '${end[1]}' does not match its BEGIN slug '${open.slug}'`)
      }
      regions.push({ slug: open.slug, begin: open.begin, end: index })
      open = null
      continue
    }
    if (GENERATED_HINT.test(line)) {
      throw new Error(`malformed generated region marker line: ${JSON.stringify(line)}`)
    }
  }
  if (open !== null) throw new Error('generated region BEGIN marker without an END')
  return regions
}

/** Normalize heading text for a section key: lowercase ASCII slug. */
function headingSlug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'
}

/** External or absolute Markdown URLs are never locale siblings. */
function isExternalOrAbsoluteUrl(url) {
  return /^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/\/|\/)/.test(url)
}

/** Split a Markdown destination into its path and query/fragment suffix. */
function splitUrlTarget(url) {
  const fragment = url.indexOf('#')
  const query = url.indexOf('?')
  const cut = [fragment, query].filter(index => index >= 0).sort((left, right) => left - right)[0]
  return cut === undefined ? { path: url, suffix: '' } : { path: url.slice(0, cut), suffix: url.slice(cut) }
}

/** Resolve one relative link to a normalized repository-relative path. */
function resolveRelativePath(sourcePath, rawPath) {
  let decoded = rawPath
  try {
    decoded = decodeURIComponent(rawPath)
  } catch {
    decoded = rawPath
  }
  const joined = posix.normalize(posix.join(posix.dirname(sourcePath), decoded))
  if (joined === '' || joined === '.' || joined === '..' || joined.startsWith('../') || posix.isAbsolute(joined)) {
    return undefined
  }
  return joined
}

/**
 * Parse a document into top-level blocks, headings, links, definitions and
 * generated-region flags. The parser is deliberately line-based and
 * dependency-free; it covers the GFM constructs the pairing signature needs.
 *
 * @param {string} text - LF-normalized Markdown.
 * @returns {{text: string, lines: string[], nodes: object[], definitions: Map<string, string>, regions: object[]}}
 */
function parseMarkdown(text) {
  const lines = text.split('\n')
  const lineStarts = []
  let offset = 0
  for (const line of lines) {
    lineStarts.push(offset)
    offset += line.length + 1
  }
  const regions = scanGeneratedRegions(lines)
  const inRegion = new Array(lines.length).fill(false)
  for (const region of regions) {
    for (let index = region.begin; index <= region.end; index++) inRegion[index] = true
  }

  const nodes = []
  const definitions = new Map()
  // Structural fields are derived from the line range and must win over
  // `extra`: a caller-provided key such as a list's start number must never
  // shadow the byte offsets, or link line numbers are computed against the
  // wrong slice.
  const makeNode = (type, startLine, endLine, extra = {}) => ({
    ...extra,
    type,
    start: lineStarts[startLine],
    end: lineStarts[endLine] + lines[endLine].length,
    line: startLine + 1,
    endLine,
    generated: inRegion[startLine] === true,
    links: [],
  })

  let index = 0
  if (lines[0] === '---') {
    let close = -1
    for (let probe = 1; probe < lines.length; probe++) {
      if (lines[probe] === '---' || lines[probe] === '...') {
        close = probe
        break
      }
    }
    if (close > 0) {
      nodes.push(makeNode('frontmatter', 0, close))
      index = close + 1
    }
  }

  while (index < lines.length) {
    const line = lines[index]
    if (line.trim() === '') {
      index++
      continue
    }

    const fence = FENCE_OPEN.exec(line)
    if (fence) {
      const marker = fence[2]
      const closePattern = new RegExp(`^ {0,3}${marker[0] === '`' ? '`' : '~'}{${marker.length},}[ \\t]*$`)
      let close = index + 1
      while (close < lines.length && !closePattern.test(lines[close])) close++
      const contentEnd = close < lines.length ? close - 1 : lines.length - 1
      const info = fence[3].trim()
      const space = info.search(/[ \t]/)
      const lang = space === -1 ? info : info.slice(0, space)
      const meta = space === -1 ? '' : info.slice(space + 1).trim()
      const value = lines.slice(index + 1, contentEnd + 1).join('\n')
      nodes.push(makeNode('code', index, contentEnd < index ? index : contentEnd, {
        lang,
        meta,
        value,
        signature: `\`\`\`${lang}${meta === '' ? '' : ` ${meta}`}\n${value}`,
      }))
      index = close < lines.length ? close + 1 : lines.length
      continue
    }

    const heading = ATX_HEADING.exec(line)
    if (heading) {
      const headingText = (heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim()
      nodes.push(makeNode('heading', index, index, { depth: heading[1].length, text: headingText }))
      index++
      continue
    }

    if (HTML_BLOCK_START.test(line)) {
      let close = index
      while (close < lines.length && !lines[close].includes('-->')) close++
      const endLine = close < lines.length ? close : lines.length - 1
      nodes.push(makeNode('html', index, endLine))
      index = endLine + 1
      continue
    }

    if (THEMATIC_BREAK.test(line)) {
      nodes.push(makeNode('thematic', index, index))
      index++
      continue
    }

    const definition = DEFINITION_LINE.exec(line)
    if (definition?.[1] !== undefined && definition[2] !== undefined) {
      const identifier = definition[1].trim().toLowerCase().replace(/\s+/g, ' ')
      const url = definition[2].replace(/^<|>$/g, '')
      if (!definitions.has(identifier)) definitions.set(identifier, url)
      nodes.push(makeNode('definition', index, index, { identifier }))
      index++
      continue
    }

    if (line.includes('|') && index + 1 < lines.length && isTableDelimiter(lines[index + 1])) {
      const header = splitTableRow(line)
      let endLine = index + 1
      let rows = 1
      for (let probe = index + 2; probe < lines.length; probe++) {
        const row = lines[probe]
        if (row.trim() === '' || !row.includes('|')) break
        if (ATX_HEADING.test(row) || FENCE_OPEN.test(row)) break
        rows++
        endLine = probe
      }
      nodes.push(makeNode('table', index, endLine, { rows, columns: header.length }))
      index = endLine + 1
      continue
    }

    const listItem = LIST_ITEM.exec(line)
    if (listItem) {
      const baseIndent = listItem[1].length
      const ordered = /^\d/.test(listItem[2])
      const startNumber = ordered ? Number.parseInt(listItem[2], 10) : 1
      let endLine = index
      let items = 0
      let probe = index
      while (probe < lines.length) {
        const current = lines[probe]
        if (current.trim() === '') {
          let next = probe + 1
          while (next < lines.length && lines[next].trim() === '') next++
          const resumed = next < lines.length && (
            (LIST_ITEM.exec(lines[next])?.[1].length ?? -1) === baseIndent
            || /^ {2,}\S/.test(lines[next])
          )
          if (!resumed) break
          probe = next
          continue
        }
        const item = LIST_ITEM.exec(current)
        if (item) {
          const itemOrdered = /^\d/.test(item[2])
          if (item[1].length === baseIndent) {
            if (itemOrdered !== ordered) break
            items++
            endLine = probe
            probe++
            continue
          }
          if (item[1].length > baseIndent) {
            endLine = probe
            probe++
            continue
          }
          break
        }
        if (/^ {2,}\S/.test(current)) {
          endLine = probe
          probe++
          continue
        }
        break
      }
      nodes.push(makeNode('list', index, endLine, { ordered, orderedStart: startNumber, items }))
      index = endLine + 1
      continue
    }

    if (BLOCKQUOTE_START.test(line)) {
      let endLine = index
      let probe = index + 1
      while (probe < lines.length && (BLOCKQUOTE_START.test(lines[probe]) || lines[probe].trim() === '')) {
        if (lines[probe].trim() !== '') endLine = probe
        probe++
      }
      nodes.push(makeNode('blockquote', index, endLine))
      index = endLine + 1
      continue
    }

    let endLine = index
    while (endLine + 1 < lines.length) {
      const next = lines[endLine + 1]
      if (next.trim() === '') break
      if (ATX_HEADING.test(next) || FENCE_OPEN.test(next) || THEMATIC_BREAK.test(next)
        || HTML_BLOCK_START.test(next) || BLOCKQUOTE_START.test(next) || LIST_ITEM.test(next)
        || DEFINITION_LINE.test(next)) break
      endLine++
    }
    nodes.push(makeNode('paragraph', index, endLine))
    index = endLine + 1
  }

  return { text, lines, nodes, definitions, regions }
}

// ---------------------------------------------------------------------------
// Links, switchers, structure
// ---------------------------------------------------------------------------

const INLINE_LINK = /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g
const AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^<>\s]*)>/g
const REFERENCE_LINK = /(?<!!)\[([^\]\n]+)\]\[([^\]\n]*)\]/g

/**
 * Extract inline links, autolinks, and referenced definitions from one block,
 * in source order. Images are not signature links.
 *
 * @param {string} slice
 * @param {number} blockLine - 1-based line of the slice's first character.
 * @param {Map<string, string>} definitions
 * @returns {{url: string, line: number}[]}
 */
function extractLinks(slice, blockLine, definitions) {
  const links = []
  const consumed = []
  for (const match of slice.matchAll(INLINE_LINK)) {
    if (match[1] === '!') continue
    const raw = match[3]
    if (raw === undefined) continue
    const url = raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw
    if (url === '') continue
    links.push({ url, line: blockLine + (slice.slice(0, match.index ?? 0).match(/\n/g)?.length ?? 0) })
    consumed.push([match.index ?? 0, (match.index ?? 0) + match[0].length])
  }
  for (const match of slice.matchAll(REFERENCE_LINK)) {
    const start = match.index ?? 0
    if (consumed.some(([begin, end]) => start >= begin && start < end)) continue
    const identifier = (match[2] === '' ? match[1] : match[2]).trim().toLowerCase().replace(/\s+/g, ' ')
    const url = definitions.get(identifier)
    if (url === undefined) continue
    links.push({ url, line: blockLine + (slice.slice(0, start).match(/\n/g)?.length ?? 0) })
  }
  for (const match of slice.matchAll(AUTOLINK)) {
    const url = match[1]
    if (url === undefined) continue
    links.push({ url, line: blockLine + (slice.slice(0, match.index ?? 0).match(/\n/g)?.length ?? 0) })
  }
  links.sort((left, right) => left.line - right.line)
  return links
}

/** Attach links to every block that can carry them. */
function attachLinks(tree) {
  for (const node of tree.nodes) {
    if (node.type === 'code' || node.type === 'definition') continue
    const slice = tree.text.slice(node.start, node.end)
    node.links = extractLinks(slice, node.line, tree.definitions)
  }
}

/**
 * Find the first paragraph after the H1. Returns its text and line so the
 * canonical switcher can be validated and its link excluded from the
 * structural signature.
 */
function findSwitcherCandidate(tree) {
  const h1 = tree.nodes.find(node => node.type === 'heading' && node.depth === 1)
  if (h1 === undefined) return undefined
  for (const node of tree.nodes) {
    if (node.line <= h1.line) continue
    if (node.type === 'heading') return { heading: false }
    if (node.type === 'paragraph') {
      return { heading: true, line: node.line, text: tree.text.slice(node.start, node.end) }
    }
  }
  return undefined
}

/** Whether a paragraph is shaped like a language switcher. */
function looksLikeSwitcher(text) {
  return /\[English\]|\[中文\]|^English\s*\|/.test(text)
}

/**
 * Validate the language switcher of one side.
 *
 * @param {object} tree
 * @param {string} side - 'zh' for the unsuffixed file, 'en' for the counterpart.
 * @param {{zh: string, en: string}} paths
 * @returns {{state: 'ok'|'missing'|'format', detail: string, line?: number}}
 */
function checkSwitcher(tree, side, paths) {
  const candidate = findSwitcherCandidate(tree)
  if (candidate === undefined) return { state: 'missing', detail: 'no H1 heading to anchor the language switcher' }
  if (candidate.heading === false) return { state: 'missing', detail: 'no paragraph immediately after the H1 heading' }
  const raw = candidate.text.trim()
  const expected = side === 'zh'
    ? `[English](${basename(paths.en)}) | 中文`
    : `English | [中文](${basename(paths.zh)})`
  if (raw === expected) return { state: 'ok', detail: expected, line: candidate.line }
  if (looksLikeSwitcher(raw)) {
    return { state: 'format', detail: `expected ${JSON.stringify(expected)}, found ${JSON.stringify(raw)}`, line: candidate.line }
  }
  return { state: 'missing', detail: `expected ${JSON.stringify(expected)} immediately after the H1` }
}

/**
 * Semantic signature target of one link: paired-document locale paths are
 * normalized to the unsuffixed Chinese anchor plus the exact suffix, so both
 * sides of a pair compare equal.
 */
function semanticLinkTarget(url, sourcePath, isInScopeSource, exists) {
  if (isExternalOrAbsoluteUrl(url)) return url
  const { path, suffix } = splitUrlTarget(url)
  if (path === '') return url
  const target = resolveRelativePath(sourcePath, path)
  if (target === undefined || !exists(target)) return url
  const pairSource = target.endsWith('.en.md')
    ? target.replace(/\.en\.md$/, '.md')
    : target.endsWith('.md') ? target : undefined
  if (pairSource === undefined || !isInScopeSource(pairSource)) return url
  return `dsh-translation-target:${pairSource}${suffix}`
}

/** Ordered structural signature compared between the two sides of a pair. */
function structureSignature(tree, sourcePath, switcherLine, isInScopeSource, exists) {
  const signature = { headings: [], code: [], tables: [], lists: [], links: [] }
  const switcherIndex = switcherLine === undefined ? -1 : switcherLine - 1
  for (const node of tree.nodes) {
    if (node.type === 'heading') signature.headings.push(node.depth)
    else if (node.type === 'code') signature.code.push(node.signature)
    else if (node.type === 'table') signature.tables.push(`${node.rows}x${node.columns}`)
    else if (node.type === 'list') {
      signature.lists.push(node.ordered
        ? `ordered:start=${node.orderedStart}:items=${node.items}`
        : `bullet:items=${node.items}`)
    }
    for (const link of node.links) {
      if (link.line - 1 === switcherIndex) continue
      signature.links.push(semanticLinkTarget(link.url, sourcePath, isInScopeSource, exists))
    }
  }
  return signature
}

function showSignatureValue(value) {
  if (value === undefined) return 'nothing'
  const rendered = JSON.stringify(value)
  return rendered.length > 72 ? `${rendered.slice(0, 72)}…` : rendered
}

/** Return the first divergence per signature field. */
function structureDiff(left, right) {
  const fields = [
    ['heading (depth)', left.headings, right.headings],
    ['code block', left.code, right.code],
    ['table (row x column count)', left.tables, right.tables],
    ['list (kind, start, item count)', left.lists, right.lists],
    ['link target', left.links, right.links],
  ]
  const findings = []
  for (const [field, leftValues, rightValues] of fields) {
    const length = Math.max(leftValues.length, rightValues.length)
    for (let index = 0; index < length; index++) {
      if (leftValues[index] !== rightValues[index]) {
        findings.push(`${field} #${index + 1} diverges between the pair: ${showSignatureValue(leftValues[index])} vs ${showSignatureValue(rightValues[index])}`)
        break
      }
    }
  }
  return findings
}

// ---------------------------------------------------------------------------
// Consistency record
// ---------------------------------------------------------------------------

const RECORD_KEY_LINE = /^(\/[^\s:#]*):$/
const RECORD_HASH_LINE = /^ {2}(en|zh): ([0-9a-f]{16})$/

function hashSection(blocks) {
  return createHash(HASH_ALGORITHM).update(blocks.join('\n'), 'utf8').digest('hex').slice(0, HASH_HEX_LENGTH)
}

/** Split one side into preamble plus one section per heading. */
function documentSections(tree) {
  const sections = [{ heading: undefined, blocks: [] }]
  for (const node of tree.nodes) {
    if (node.type === 'heading') sections.push({ heading: node, blocks: [] })
    if (node.type === 'code' || node.generated) continue
    sections.at(-1).blocks.push(tree.text.slice(node.start, node.end))
  }
  return sections
}

/**
 * Compute the section-keyed record for one pair's current contents.
 * Section `i` of one side corresponds to section `i` of the other; keys are
 * the English heading-slug paths, repeated paths get `~2`, `~3`, ….
 *
 * @returns {Map<string, {en: string, zh: string}>}
 */
function computeRecord(paths, enTree, zhTree) {
  const enSections = documentSections(enTree)
  const zhSections = documentSections(zhTree)
  if (enSections.length !== zhSections.length) {
    throw new Error(`${paths.en} has ${enSections.length - 1} heading section(s) but ${paths.zh} has ${zhSections.length - 1}; the pair must mirror headings`)
  }
  const record = new Map()
  const ancestors = []
  const seen = new Set()
  for (const [index, enSection] of enSections.entries()) {
    const zhSection = zhSections[index]
    if (zhSection === undefined) throw new Error('section alignment lost its counterpart')
    let path = '/'
    if (enSection.heading !== undefined) {
      const depth = enSection.heading.depth
      while ((ancestors.at(-1)?.depth ?? 0) >= depth) ancestors.pop()
      ancestors.push({ depth, slug: headingSlug(enSection.heading.text) })
      path = `/${ancestors.map(ancestor => ancestor.slug).join('/')}`
    }
    let key = path
    for (let repeat = 2; seen.has(key); repeat++) key = `${path}~${repeat}`
    seen.add(key)
    if (enSection.blocks.length === 0 && zhSection.blocks.length === 0) continue
    record.set(key, { en: hashSection(enSection.blocks), zh: hashSection(zhSection.blocks) })
  }
  return record
}

/** Render the canonical record: deterministic header plus `en`/`zh` entries. */
function renderRecord(paths, record) {
  return [
    `# Bilingual-pair consistency record for ${basename(paths.zh)} (docs/i18n/README.md): per heading`,
    '# section, a hash of its Chinese and English blocks outside code blocks and generated regions.',
    '# After editing either side, bring the other along and re-record with:',
    `#   node scripts/verify-translation-pairing.mjs --write ${paths.zh}`,
    ...[...record].flatMap(([key, hashes]) => [`${key}:`, `  en: ${hashes.en}`, `  zh: ${hashes.zh}`]),
    '',
  ].join('\n')
}

/** Parse a record; `undefined` means malformed or a duplicate key. */
function parseRecord(content) {
  const lines = content.split('\n').filter(line => line !== '' && !line.startsWith('#'))
  if (lines.length % 3 !== 0) return undefined
  const record = new Map()
  for (let index = 0; index < lines.length; index += 3) {
    const key = RECORD_KEY_LINE.exec(lines[index] ?? '')?.[1]
    const en = RECORD_HASH_LINE.exec(lines[index + 1] ?? '')
    const zh = RECORD_HASH_LINE.exec(lines[index + 2] ?? '')
    if (key === undefined || record.has(key) || en?.[1] !== 'en' || zh?.[1] !== 'zh') return undefined
    record.set(key, { en: en[2], zh: zh[2] })
  }
  return record
}

/** Describe how a confirmed record differs from the computed one. */
function recordDiff(recorded, current) {
  const differences = []
  for (const [key, hashes] of current) {
    const confirmed = recorded.get(key)
    if (confirmed === undefined) {
      differences.push(`section ${key} has unconfirmed translated content`)
      continue
    }
    const sides = ['en', 'zh'].filter(side => confirmed[side] !== hashes[side])
    if (sides.length > 0) differences.push(`section ${key} changed since confirmation (${sides.join(', ')})`)
  }
  for (const key of recorded.keys()) {
    if (!current.has(key)) differences.push(`section ${key} is recorded but no longer has translated content`)
  }
  return differences
}

// ---------------------------------------------------------------------------
// Corpus discovery and pair evaluation
// ---------------------------------------------------------------------------

function readText(root, repositoryPath) {
  return readFileSync(join(root, repositoryPath), 'utf8').replace(/\r\n?/g, '\n')
}

function fileExists(root, repositoryPath) {
  try {
    return statSync(join(root, repositoryPath)).isFile()
  } catch {
    return false
  }
}

function directoryExists(root, repositoryPath) {
  try {
    return statSync(join(root, repositoryPath)).isDirectory()
  } catch {
    return false
  }
}

/** Build the discovery/link predicate set from the manifest. */
function createScope(manifest) {
  const isIncluded = path => manifest.include.some(glob => matchesGlob(glob, path))
  const isExcluded = path => manifest.excluded.some(entry => matchesGlob(entry.path, path))
  const isInScopeSource = path => path.endsWith('.md') && !path.endsWith('.en.md')
    && isIncluded(path) && !isExcluded(path)
  return { isIncluded, isExcluded, isInScopeSource }
}

/** Derive the pair anchor from one artifact path; undefined when not an artifact. */
function artifactAnchor(path) {
  if (path.endsWith('.en.md')) return path.replace(/\.en\.md$/, '.md')
  if (path.endsWith('.i18n.yaml')) return path.replace(/\.i18n\.yaml$/, '.md')
  return undefined
}

/**
 * Enumerate in-scope documents and pairing artifacts. Missing include roots
 * contribute zero documents instead of failing discovery.
 */
function discover(root, manifest, scope) {
  const files = new Set()
  for (const glob of manifest.include) {
    const literal = literalRoot(glob)
    if (literal.kind === 'file') {
      if (fileExists(root, literal.path)) files.add(literal.path)
      continue
    }
    const found = []
    walkFiles(root, literal.path, found)
    for (const path of found) files.add(path)
  }

  const sources = new Set()
  const anchors = new Set()
  for (const path of files) {
    if (scope.isInScopeSource(path)) sources.add(path)
    const anchor = artifactAnchor(path)
    if (anchor !== undefined && scope.isInScopeSource(anchor)) anchors.add(anchor)
  }
  for (const source of sources) anchors.add(source)

  // Excluded paths must carry no `.en.md` and no `.i18n.yaml` at all.
  const excludedArtifacts = []
  const recordExcludedArtifact = (path, entry) => {
    excludedArtifacts.push({
      path,
      code: 'EXCLUDED_ARTIFACT',
      detail: `${entry.path} is excluded from pairing (${entry.reason}); remove ${path}`,
    })
  }
  for (const entry of manifest.excluded) {
    if (hasWildcard(entry.path)) {
      const literal = literalRoot(entry.path)
      if (literal.kind !== 'dir') continue
      const found = []
      walkFiles(root, literal.path, found)
      for (const path of found) {
        const anchor = artifactAnchor(path)
        if (anchor !== undefined && scope.isExcluded(anchor)) recordExcludedArtifact(path, entry)
      }
      continue
    }
    if (directoryExists(root, entry.path)) {
      const found = []
      walkFiles(root, entry.path, found)
      for (const path of found) {
        const anchor = artifactAnchor(path)
        if (anchor !== undefined && scope.isExcluded(anchor)) recordExcludedArtifact(path, entry)
      }
      continue
    }
    if (!entry.path.endsWith('.md')) continue
    const stem = entry.path.endsWith('.en.md')
      ? entry.path.slice(0, -'.en.md'.length)
      : entry.path.slice(0, -'.md'.length)
    for (const artifact of [`${stem}.en.md`, `${stem}.i18n.yaml`]) {
      if (fileExists(root, artifact)) recordExcludedArtifact(artifact, entry)
    }
  }

  return { sources: [...sources].sort(), anchors: [...anchors].sort(), excludedArtifacts }
}

/**
 * Evaluate one pair.
 *
 * @returns {{status: 'ok'|'missing'|'out-of-sync', findings: {path: string, code: string, detail: string}[]}}
 */
function evaluatePair(root, manifest, scope, anchor) {
  const paths = pairPaths(anchor)
  const findings = []
  const have = {
    zh: fileExists(root, paths.zh),
    en: fileExists(root, paths.en),
    record: fileExists(root, paths.record),
  }
  if (!have.zh) {
    findings.push({
      path: paths.zh,
      code: 'MISSING_SOURCE',
      detail: 'in-scope pair is missing its Chinese source; pairs merge whole (source + .en.md + .i18n.yaml)',
    })
  }
  if (!have.en) {
    findings.push({
      path: paths.zh,
      code: 'MISSING_EN',
      detail: `missing counterpart ${paths.en}; pairs merge whole (source + .en.md + .i18n.yaml)`,
    })
  }
  if (!have.record) {
    findings.push({
      path: paths.zh,
      code: 'MISSING_RECORD',
      detail: `missing consistency record ${paths.record}; confirm the pair and run --write ${paths.zh}`,
    })
  }
  if (findings.length > 0) return { status: 'missing', findings }

  let enTree
  let zhTree
  try {
    enTree = parseMarkdown(readText(root, paths.en))
    zhTree = parseMarkdown(readText(root, paths.zh))
  } catch (error) {
    return {
      status: 'out-of-sync',
      findings: [{ path: paths.zh, code: 'PARSE', detail: error instanceof Error ? error.message : String(error) }],
    }
  }
  attachLinks(enTree)
  attachLinks(zhTree)

  const enSwitcher = checkSwitcher(enTree, 'en', paths)
  const zhSwitcher = checkSwitcher(zhTree, 'zh', paths)
  for (const [side, switcher, path] of [['English', enSwitcher, paths.en], ['Chinese', zhSwitcher, paths.zh]]) {
    if (switcher.state === 'ok') continue
    findings.push({
      path,
      code: switcher.state === 'format' ? 'SWITCHER_FORMAT' : 'SWITCHER_MISSING',
      detail: `${side} language switcher ${switcher.state === 'format' ? 'is malformed' : 'is missing'}: ${switcher.detail}`,
    })
  }

  let record
  try {
    record = parseRecord(readText(root, paths.record))
  } catch {
    record = undefined
  }
  if (record === undefined) {
    findings.push({
      path: paths.record,
      code: 'RECORD_MALFORMED',
      detail: 'expected `/<section path>:` blocks, each followed by `  en: <16-hex>` and `  zh: <16-hex>`',
    })
  } else {
    let current
    try {
      current = computeRecord(paths, enTree, zhTree)
    } catch (error) {
      findings.push({
        path: paths.zh,
        code: 'STRUCTURE',
        detail: error instanceof Error ? error.message : String(error),
      })
      current = undefined
    }
    if (current !== undefined) {
      const differences = recordDiff(record, current)
      if (differences.length > 0) {
        findings.push({
          path: paths.record,
          code: 'RECORD_STALE',
          detail: `${differences.join('; ')} (bring the other side along, then re-record with --write ${paths.zh})`,
        })
      } else if (renderRecord(paths, current) !== readText(root, paths.record)) {
        findings.push({
          path: paths.record,
          code: 'RECORD_NOT_CANONICAL',
          detail: `re-record with --write ${paths.zh}`,
        })
      }
    }
  }

  for (const [tree, path, side] of [[enTree, paths.en, 'en'], [zhTree, paths.zh, 'zh']]) {
    const switcherLine = side === 'en' ? enSwitcher.line : zhSwitcher.line
    for (const node of tree.nodes) {
      for (const link of node.links) {
        if (switcherLine !== undefined && link.line === switcherLine) continue
        if (isExternalOrAbsoluteUrl(link.url)) continue
        const { path: rawPath, suffix } = splitUrlTarget(link.url)
        if (rawPath === '') continue
        const target = resolveRelativePath(path, rawPath)
        if (target === undefined || !fileExists(root, target)) continue
        const pairSource = target.endsWith('.en.md')
          ? target.replace(/\.en\.md$/, '.md')
          : target.endsWith('.md') ? target : undefined
        if (pairSource === undefined || !scope.isInScopeSource(pairSource)) continue
        const expectedPath = side === 'en'
          ? (rawPath.endsWith('.en.md') ? rawPath : rawPath.replace(/\.md$/, '.en.md'))
          : (rawPath.endsWith('.en.md') ? rawPath.replace(/\.en\.md$/, '.md') : rawPath)
        if (rawPath !== expectedPath) {
          findings.push({
            path,
            code: 'LINK_LOCALE',
            detail: `line ${link.line}: target ${JSON.stringify(link.url)} uses the wrong locale; expected ${JSON.stringify(expectedPath + suffix)}`,
          })
        }
      }
    }
  }

  const enSignature = structureSignature(enTree, paths.en, enSwitcher.line, scope.isInScopeSource, target => fileExists(root, target))
  const zhSignature = structureSignature(zhTree, paths.zh, zhSwitcher.line, scope.isInScopeSource, target => fileExists(root, target))
  for (const difference of structureDiff(enSignature, zhSignature)) {
    findings.push({ path: paths.zh, code: 'STRUCTURE', detail: difference })
  }

  return { status: findings.length === 0 ? 'ok' : 'out-of-sync', findings }
}

/** Boil a pair down to its `--list` state. */
function listState(result) {
  if (result.status === 'missing') return 'missing'
  return result.status === 'ok' ? 'ok' : 'out-of-sync'
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  let request
  let manifest
  let scope
  try {
    request = parseCliArguments(process.argv.slice(2))
    const manifestPath = join(request.root, MANIFEST_PATH)
    if (!existsSync(manifestPath)) {
      throw new Error(`${MANIFEST_PATH} is missing under ${request.root}`)
    }
    manifest = parseManifest(readFileSync(manifestPath, 'utf8'))
    scope = createScope(manifest)
  } catch (error) {
    console.error(`verify-translation-pairing: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(2)
  }

  const discovered = discover(request.root, manifest, scope)

  if (request.mode === 'write') {
    const anchors = request.scope === 'pairs' ? request.anchors : discovered.anchors
    if (request.scope === 'pairs') {
      const refused = []
      for (const anchor of anchors) {
        if (!scope.isInScopeSource(anchor)) {
          refused.push(`${anchor} is not an in-scope pair (excluded or outside the documentation corpus; see docs/i18n/README.md)`)
          continue
        }
        const paths = pairPaths(anchor)
        if (![paths.zh, paths.en, paths.record].some(path => fileExists(request.root, path))) {
          refused.push(`${anchor} names no pair on disk (none of its three files exist)`)
        }
      }
      if (refused.length > 0) {
        for (const message of refused) console.error(`verify-translation-pairing: ${message}`)
        process.exit(2)
      }
    }
    let written = 0
    for (const anchor of anchors) {
      if (!scope.isInScopeSource(anchor)) continue
      const paths = pairPaths(anchor)
      const missing = [paths.zh, paths.en].filter(path => !fileExists(request.root, path))
      if (missing.length > 0) {
        if (request.scope === 'pairs') {
          console.error(`verify-translation-pairing: cannot record ${paths.zh}: missing ${missing.join(', ')}`)
          process.exit(2)
        }
        continue
      }
      let record
      try {
        const enTree = parseMarkdown(readText(request.root, paths.en))
        const zhTree = parseMarkdown(readText(request.root, paths.zh))
        record = renderRecord(paths, computeRecord(paths, enTree, zhTree))
      } catch (error) {
        console.error(`verify-translation-pairing: cannot record ${paths.zh}: ${error instanceof Error ? error.message : String(error)}`)
        process.exit(2)
      }
      let previous
      try {
        previous = readText(request.root, paths.record)
      } catch {
        previous = undefined
      }
      if (previous === record) continue
      mkdirSync(dirname(join(request.root, paths.record)), { recursive: true })
      writeFileSync(join(request.root, paths.record), record)
      console.log(`verify-translation-pairing: recorded ${paths.record}`)
      written++
    }
    console.log(`verify-translation-pairing: ${written} record(s) written; run the check to validate the pairs.`)
    process.exit(0)
  }

  const rows = new Map()
  const findings = []
  for (const anchor of discovered.anchors) {
    const result = evaluatePair(request.root, manifest, scope, anchor)
    rows.set(anchor, listState(result))
    findings.push(...result.findings)
  }
  findings.push(...discovered.excludedArtifacts)

  if (request.mode === 'list') {
    const order = { 'out-of-sync': 0, missing: 1, ok: 2 }
    const entries = [...rows.entries()].sort((left, right) => (
      order[left[1]] - order[right[1]] || left[0].localeCompare(right[0])
    ))
    for (const [path, status] of entries) {
      console.log(`${status.padEnd(11)} ${path}${status === 'missing' ? '  (required)' : ''}`)
    }
    for (const finding of findings.filter(item => item.code === 'EXCLUDED_ARTIFACT')) {
      console.log(`${'out-of-sync'.padEnd(11)} ${finding.path}`)
    }
    const counts = { ok: 0, 'out-of-sync': 0, missing: 0 }
    for (const status of rows.values()) counts[status]++
    console.log(`verify-translation-pairing: ${counts.ok} ok, ${counts['out-of-sync']} out-of-sync, ${counts.missing} missing (of ${rows.size} in scope)`)
    process.exit(0)
  }

  if (rows.size === 0 && findings.length === 0) {
    console.log('verify-translation-pairing: 0 documents in scope (no include roots present); nothing to check.')
    process.exit(0)
  }

  if (findings.length === 0) {
    console.log(`verify-translation-pairing: ${rows.size} pair(s) checked across all in-scope documentation, all consistent.`)
    process.exit(0)
  }

  console.error('verify-translation-pairing: bilingual pairing rules violated (see docs/i18n/README.md):')
  for (const finding of findings) {
    console.error(`pair: ${finding.path}  ${finding.code}  ${finding.detail}`)
  }
  console.error(`verify-translation-pairing: ${rows.size} pair(s) checked, ${findings.length} violation(s).`)
  process.exit(1)
}

main()
