import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse } from 'yaml'

/** Resolve optional plugins and preset assets from the same CLI as the boot. */
export function readCandidateLayer(repoRoot, hostTree) {
  const anchor = join(hostTree, 'apps', 'cli', 'lib', 'bin.js')
  const hostRequire = createRequire(anchor)
  const packages = {
    packageOf(name) {
      try {
        hostRequire.resolve(name)
        return name
      } catch {
        return undefined
      }
    },
  }
  const ctx = { get: key => key === 'pluginPackages' ? packages : undefined }
  const baseUrl = pathToFileURL(anchor).href
  const jsSubstitutions = []
  const raw = readFileSync(join(repoRoot, 'cordis.patch.yml'), 'utf8')
  // Let YAML identify the loader tags. Prose and quoted examples are never evaluated.
  const doc = parse(raw, {
    customTags: [{
      tag: 'tag:yaml.org,2002:js',
      resolve(source) {
        const evaluate = new Function('process', 'ctx', 'baseUrl', `"use strict";return (${source})`)
        const value = evaluate(process, ctx, baseUrl)
        jsSubstitutions.push({ expression: source, value: source.includes('API_KEY') ? '[redacted]' : value })
        return value
      },
    }],
  })
  const rows = []
  const visit = list => {
    for (const row of list ?? []) {
      if (Array.isArray(row?.insert)) visit(row.insert)
      else rows.push(row)
    }
  }
  visit(doc)
  return { rows, jsSubstitutions }
}
