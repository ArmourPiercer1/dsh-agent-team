#!/usr/bin/env node
// @ts-check
/**
 * blueprint-validate.mjs — the STATIC pre-flight that runs the REAL strong parser.
 *
 * WHY THIS EXISTS. `scripts/blueprint-authoring.mjs validate-save` deliberately runs
 * only the identity-level inspector (docs/blueprint-authoring.md: "no strong semantic
 * validation"). A document the inspector accepts but the strong parser rejects is
 * written anyway and fails later, at RESOLUTION time. The live pre-flight for that is
 * `catalog.get` over `/team-remote`, which needs a booted host. This CLI is the
 * missing static half: it calls the production entry `parseBlueprint()` of
 * `packages/domain/blueprint/src` — the SAME function the host's Blueprint authority
 * uses — so a local file can be accepted or refused before a team is created and
 * without a host.
 *
 * It is a THIN wrapper. No grammar, no re-implementation, no relaxed mode: whatever
 * the product parser accepts is ACCEPTED here, and its refusal code/message is what
 * you get on failure. Because it loads TypeScript sources through the repo's own
 * plain-node resolution hook (`scripts/run-tests-hooks.mjs`), it needs no build step
 * and no dist artifact.
 *
 * Usage:
 *   node scripts/blueprint-validate.mjs <file.yaml>
 *   node scripts/blueprint-validate.mjs <file.yaml> --json
 *
 * Output (one machine line on stdout):
 *   BLUEPRINT-VALIDATE ACCEPTED blueprintId=<id> revision=<rev> schemaVersion=<n> contentHash=<hash> file=<path>
 *   BLUEPRINT-VALIDATE REFUSED code=<CODE> file=<path> message=<parser message>
 *
 * Exit codes: 0 = the strong parser accepted it; 1 = it refused it; 2 = usage/IO error.
 */
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

register('./run-tests-hooks.mjs', import.meta.url)
const { parseBlueprint } = await import('../packages/domain/blueprint/src/index.js')

const argv = process.argv.slice(2)
const json = argv.includes('--json')
const positional = argv.filter((arg) => arg !== '--json')
if (positional.length !== 1) {
  console.error('usage: node scripts/blueprint-validate.mjs <file.yaml> [--json]')
  process.exit(2)
}
const file = resolve(process.cwd(), positional[0])
let source
try {
  source = readFileSync(file, 'utf8')
} catch (error) {
  console.error(`BLUEPRINT-VALIDATE ERROR could not read ${file}: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}

try {
  const blueprint = parseBlueprint(source)
  if (json) {
    console.log(JSON.stringify({
      verdict: 'ACCEPTED',
      file,
      blueprintId: blueprint.blueprintId,
      revision: blueprint.revision,
      schemaVersion: blueprint.schemaVersion,
      contentHash: blueprint.contentHash,
    }))
  } else {
    console.log(
      `BLUEPRINT-VALIDATE ACCEPTED blueprintId=${blueprint.blueprintId} revision=${blueprint.revision} `
      + `schemaVersion=${blueprint.schemaVersion} contentHash=${blueprint.contentHash} file=${file}`,
    )
  }
  process.exit(0)
} catch (error) {
  const code = typeof error === 'object' && error !== null && typeof error.code === 'string' ? error.code : 'UNKNOWN'
  const message = error instanceof Error ? error.message : String(error)
  if (json) {
    console.log(JSON.stringify({ verdict: 'REFUSED', file, code, message }))
  } else {
    console.log(`BLUEPRINT-VALIDATE REFUSED code=${code} file=${file} message=${message}`)
  }
  process.exit(1)
}
