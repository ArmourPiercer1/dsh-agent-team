export type Operation = Readonly<{
  name: string
  description: string
  parameters: Readonly<Record<string, unknown>>
  timeoutMs?: number
  run(input: unknown, signal: AbortSignal | undefined, callId: string): Promise<unknown>
}>

export function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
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
