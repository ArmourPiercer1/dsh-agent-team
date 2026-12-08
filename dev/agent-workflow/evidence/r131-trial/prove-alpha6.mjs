#!/usr/bin/env node
// @ts-check
/**
 * r131 proof — the runtime consequence of the shipped trial blueprint's version.
 *
 * This does NOT boot a host. It calls the SAME production functions the governed
 * row calls at boot:
 *   - `parseBlueprint` is reached through `alpha6RoutingAuthored`, which is the
 *     ONE v5 parser call in the alpha.6 gate;
 *   - `alpha6EnablementRefusal` is the coherence rule `root.ts` invokes for an
 *     opted-in row (`packages/runtime/src/plugin/vnext/root.ts:2508-2522`).
 *
 * `undefined` from `alpha6EnablementRefusal` means COHERENT = routing enabled;
 * a typed piece means the row is refused by name. The negative control is the
 * exact v4 shape the same document had before round 131: same governed realm,
 * same Member ceilings, no `reviewRouting` family.
 */
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

register(new URL('../../../../scripts/run-tests-hooks.mjs', import.meta.url).href, import.meta.url)

const { alpha6RoutingAuthored, alpha6EnablementRefusal } = await import(
  '../../../../packages/runtime/src/plugin/vnext/centre-config.js'
)
const { SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS } = await import(
  '../../../../packages/domain/blueprint/src/schema.js'
)

const trial = readFileSync(resolve('docs/trial/trial-team.v5.yaml'), 'utf8')
const v4Control = trial
  .replace('schemaVersion: 5', 'schemaVersion: 4')
  .replace(/reviewRouting:\n(?: {2}.*\n)+/, '')

const coherentRow = {
  alpha6ReviewRouting: true,
  centreStatePath: '/tmp/r131-centre',
  alpha6WakeIntentPath: '/tmp/r131-wake-intents',
}

console.log(`SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [${SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS.join(', ')}]`)
console.log(`recommended (max of run set) = ${String(Math.max(...SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS))}`)
console.log('')
console.log(`shipped trial file           = docs/trial/trial-team.v5.yaml`)
console.log(`alpha6RoutingAuthored(v5)    = ${String(alpha6RoutingAuthored(trial))}`)
console.log(`alpha6EnablementRefusal(v5)  = ${JSON.stringify(alpha6EnablementRefusal({ ...coherentRow, blueprintSource: trial }))}`)
console.log('')
console.log('negative control (the same document stamped v4, reviewRouting removed):')
console.log(`alpha6RoutingAuthored(v4)    = ${String(alpha6RoutingAuthored(v4Control))}`)
console.log(`alpha6EnablementRefusal(v4)  = ${JSON.stringify(alpha6EnablementRefusal({ ...coherentRow, blueprintSource: v4Control }))}`)
