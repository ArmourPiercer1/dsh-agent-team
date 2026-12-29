import { decide, type Context, type Snapshot, type ToolKey } from '@dsh-agent-team/policy'

const native = Object.freeze({
  source: 'dsh-native',
  owner: 'dsh.web',
  service: 'web',
  executor: 'web',
})

function isRecord(value: unknown): value is Record<PropertyKey, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function authorizeWeb(
  binding: Readonly<{
    context: Context
    snapshot: Snapshot
    web?: Readonly<Partial<Record<'web_search' | 'web_fetch', ToolKey>>>
  }>,
  name: 'web_search' | 'web_fetch',
): boolean {
  try {
    if (!isRecord(binding) || (name !== 'web_search' && name !== 'web_fetch')) return false
    if (!isRecord(binding.web) || !Object.hasOwn(binding.web, name)) return false
    const key = binding.web[name]
    if (!isRecord(key)
      || key.source !== native.source
      || key.owner !== native.owner
      || key.name !== name) return false
    const snapshot = binding.snapshot
    if (!isRecord(snapshot)) return false
    const tool = snapshot.tools.find(candidate => {
      if (!isRecord(candidate) || !isRecord(candidate.capability)) return false
      const capabilityKey = candidate.capability.key
      return isRecord(capabilityKey)
        && capabilityKey.source === native.source
        && capabilityKey.owner === native.owner
        && capabilityKey.name === name
    })
    const capability = tool?.capability
    if (!isRecord(capability)
      || capability.service !== native.service
      || capability.executor !== native.executor) return false
    return decide(binding.snapshot, {
      context: binding.context,
      key,
      effects: [{ effect: 'web' }],
    }).verdict === 'allow'
  } catch {
    return false
  }
}
