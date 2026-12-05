/**
 * prove-boot-failed.mjs — issue #823 LAYER 3 on the BUILT production modules.
 *
 * Mounts the real `createS6RemoteRegistration` over the real remote ports with
 * a readiness state that reports a typed failed boot. Prints the exact wire
 * answer for a refused method, then mounts again with a retry that really
 * reaches `ready` and shows the call is served (the bounded self-heal).
 */
import { createS6RemotePorts, createS6RemoteRegistration } from '../../../../packages/runtime/dist/packages/runtime/src/plugin/s6-remote.js'
import { createBlueprintCatalog } from '../../../../packages/runtime/dist/packages/domain/blueprint/src/index.js'

const ROOT = 'session-issue823-proof'
const blueprint = {
  schemaVersion: 5,
  blueprintId: 'issue823-proof',
  revision: '1',
  contentHash: `sha256:${'0'.repeat(64)}`,
  leader: { templateId: 'leader', persona: 'You lead.' },
  members: [],
  requirements: [],
}
const ports = createS6RemotePorts({
  rootSessionId: ROOT,
  catalog: createBlueprintCatalog([blueprint]),
  blueprint,
  environmentFacts: () => [],
})

const FAILURE = { code: 'TEAM_PLUGIN_CREATE_FAILED', detail: 'the live boot failed (proof)' }

function mount(options) {
  const registration = createS6RemoteRegistration(
    ports,
    { kind: 'human', fromHumanId: 'operator' },
    undefined,
    options.readiness,
    undefined,
    options.failure,
    options.retry,
  )
  let handler
  registration({ rpc: { handle: (_channel, next) => { handler = next; return () => {} } } })
  if (handler === undefined) throw new Error('no handler mounted')
  return handler
}

let retries = 0
const failed = mount({
  readiness: () => 'failed',
  failure: () => FAILURE,
  retry: async () => { retries += 1 },
})
console.log('== failed boot, compatibility.get')
console.log(JSON.stringify(await failed('compatibility.get', { version: 1, params: { teamSessionId: ROOT } }), null, 2))
console.log(`retry calls after the first refused call: ${retries}`)

let ready = false
const recovering = mount({
  readiness: () => (ready ? 'ready' : 'failed'),
  failure: () => FAILURE,
  retry: async () => { ready = true },
})
console.log('\n== retry that reaches ready, compatibility.get')
console.log(JSON.stringify(await recovering('compatibility.get', { version: 1, params: { teamSessionId: ROOT } }), null, 2))
