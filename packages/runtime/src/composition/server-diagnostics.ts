import { readFile } from 'node:fs/promises'
import type { ManagedHost } from './agents.ts'
import { isRecord, type TeamRuntime } from './config.ts'
import { diagnose } from './diagnostics.ts'

const ready = { state: 'ready' } as const
function unavailable(reason: string) { return { state: 'unavailable', reason } as const }

async function packageInfo() {
  try {
    const file = new URL('../package.json', import.meta.url)
    const data: unknown = JSON.parse(await readFile(file, 'utf8'))
    return isRecord(data) && data.name === 'dsh-agent-team' ? data : undefined
  } catch { return undefined }
}

function modelRoute(host: ManagedHost) {
  // Only inspect the selected route and the local provider inventory. Never
  // list models, query credentials or spend tokens on a diagnostic turn.
  try {
    const defaults: unknown = Reflect.get(host, 'agentDefaultModel')
    const llm: unknown = Reflect.get(host, 'llm')
    if (isRecord(defaults) && typeof defaults.currentSelection === 'function' &&
        isRecord(llm) && typeof llm.listProviders === 'function') {
      const chosen: unknown = defaults.currentSelection()
      const providers: unknown = llm.listProviders()
      if (isRecord(chosen) && typeof chosen.model === 'string' && chosen.model &&
          typeof chosen.provider === 'string' && chosen.provider && Array.isArray(providers) &&
          providers.some(row => isRecord(row) && row.id === chosen.provider)) return ready
    }
  } catch { /* Only the stable public reason may leave the host. */ }
  return unavailable('route-unavailable')
}

export async function inspectTeam(host: ManagedHost, runtime: TeamRuntime) {
  const manifest = await packageInfo()
  const status = runtime.diagnostics()
  const installed = runtime.installation
  // Opening this view must never create a store, resume a session or launch
  // a command. A launcher alone cannot prove the selected policy will run.
  return diagnose(manifest, {
    installation: manifest ? ready : unavailable('package-missing'),
    configuration: status.home === 'verified' ? ready : unavailable('config-invalid'),
    backend: installed?.bash ? { state: 'unknown' } : unavailable('no-backend'),
    storage: status.storesOpened > 0 ? ready : undefined,
    tools: status.state === 'ready' && runtime.registration.id ? ready : unavailable('tool-missing'),
    routing: modelRoute(host),
    recovery: status.cleanup === 'failed' ? unavailable('recovery-failed')
      : status.cleanup === 'pending' ? unavailable('recovery-pending')
      : status.storesOpened > 0 && status.state === 'ready' ? ready : undefined,
  })
}
