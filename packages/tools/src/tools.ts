// Each session receives its own catalog. A tool's identity and authority
// belong to the installed closure, never to the supplied arguments.
type ShellRequest = Readonly<{ command: string; read: readonly string[]; write: readonly string[] }>
export type Operations = Readonly<{
  mayChange?: (tool: 'team_grant_permission' | 'team_revoke_permission') => boolean
  change?: ((member: string, tool: 'team_grant_permission' | 'team_revoke_permission', change: unknown) => Promise<unknown>) | undefined
  hire?: ((template: string) => Promise<unknown>) | undefined
  assign?: ((call: string, input: { member: string; prompt: string; mode: 'sync' | 'async' }, signal?: AbortSignal) => Promise<unknown>) | undefined
  result?: ((work: string) => unknown) | undefined
  send?: ((call: string, member: string, body: string, signal?: AbortSignal) => Promise<unknown>) | undefined
  report?: ((call: string, text: string) => unknown) | undefined
  inbox?: ((after: number) => unknown) | undefined
  finish?: ((call: string, work: string, result: string) => Promise<unknown>) | undefined
  status?: (() => unknown) | undefined
  wait?: ((request: { after: number; timeoutMs: number; abort?: AbortSignal }) => Promise<unknown>) | undefined
  ask?: ((input: ShellRequest, signal?: AbortSignal) => Promise<unknown>) | undefined
}>

type Operation = Readonly<{
  name: string
  description: string
  parameters: Readonly<Record<string, unknown>>
  timeoutMs?: number
  run(input: unknown, signal: AbortSignal | undefined, callId: string): Promise<unknown>
}>

export type HostDefinition = Readonly<{
  name: string
  description: string
  parameters: Operation['parameters']
  timeoutMs?: number
  output: {
    schema: { type: 'string' }
    render(input: unknown, output: string): { type: 'text'; text: string }[]
  }
  execute(input: unknown, context?: { signal?: AbortSignal; callId?: string }): Promise<string>
}>

export function teamDefinitions(
  operations: Operations, define: (definition: HostDefinition) => object, allowed: () => boolean,
): readonly object[] {
  const seen = new Set<string>()
  return catalog(operations).map(({ name, description, parameters, timeoutMs, run }) => {
    if (!/^(?:team_[a-z][a-z0-9_]*|wait_agent)$/.test(name) || seen.has(name)) {
      throw new Error('invalid Team catalog')
    }
    seen.add(name)
    return define({
      name, description, parameters, ...(timeoutMs ? { timeoutMs } : {}),
      output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
      async execute(input, context) {
        if (!allowed() || context?.signal?.aborted) throw new Error('Team tool unavailable')
        const result = await run(input, context?.signal, context?.callId ?? '')
        if (!allowed() || context?.signal?.aborted) throw new Error('Team session changed')
        return JSON.stringify(result)
      },
    })
  })
}

function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid tool arguments')
  const result: Record<string, unknown> = Object.create(null)
  for (const key of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input, key)
    if (typeof key !== 'string' || !allowed.includes(key) || !field?.enumerable || !('value' in field)) {
      throw new Error('unknown tool argument')
    }
    result[key] = field.value
  }
  return result
}

function catalog({ status }: Operations): Operation[] {
  const result: Operation[] = []
  if (status) result.push({
    name: 'team_status', description: 'List current Team members and their work states.', parameters: {},
    async run(input) { fields(input, []); return status() },
  })
  return result
}
