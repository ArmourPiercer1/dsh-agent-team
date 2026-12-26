import { isContextWindowExceededError } from '@deepseek-ai/dsh-llm'

export type ContextWindowFailure = Readonly<{
  code: 'CONTEXT_WINDOW_EXCEEDED'
  message: string
}>

const MAX_DETAIL = 32_000
const MAX_MESSAGE = 600
const MAX_DEPTH = 6

function detail(value: unknown, parts: string[], seen: Set<object>, depth: number, remaining: { length: number }): void {
  if (remaining.length <= 0 || depth > MAX_DEPTH) return
  if (typeof value === 'string') {
    const text = value.slice(0, remaining.length)
    parts.push(text)
    remaining.length -= text.length
    return
  }
  if (typeof value !== 'object' || value === null || seen.has(value)) return
  seen.add(value)
  if (value instanceof Error) {
    detail(value.message, parts, seen, depth + 1, remaining)
    detail(Reflect.get(value, 'code'), parts, seen, depth + 1, remaining)
    detail(Reflect.get(value, 'failure'), parts, seen, depth + 1, remaining)
    if (value.cause !== undefined) detail(value.cause, parts, seen, depth + 1, remaining)
    if (value instanceof AggregateError) {
      for (const inner of value.errors) detail(inner, parts, seen, depth + 1, remaining)
    }
    return
  }
  for (const key of ['code', 'message', 'detail', 'failure', 'cause', 'error', 'errors'] as const) {
    let child: unknown
    try { child = Reflect.get(value, key) } catch { continue }
    if (child !== undefined) detail(child, parts, seen, depth + 1, remaining)
  }
}

function compact(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim()
}

// A final member error may come from the host's normalized LLM error or from
// a provider adapter that only preserved its HTTP body. Recognize both, but
// keep the durable/native message bounded before exposing it to the Leader.
export function contextWindowFailure(error: unknown): ContextWindowFailure | undefined {
  const parts: string[] = []
  detail(error, parts, new Set(), 0, { length: MAX_DETAIL })
  const combined = compact(parts.join(' '))
  if (combined.length === 0) return undefined
  const codeText = compact(parts.slice(0, 4).join(' '))
  if (!/(?:^|\s)CONTEXT_WINDOW_EXCEEDED(?:\s|$)/.test(parts.join(' ')) &&
      !/\bcontext[\s_-]*(?:length|window)[\s_-]*(?:exceeded?|overflow)/i.test(codeText) &&
      !isContextWindowExceededError(combined)) return undefined
  return Object.freeze({
    code: 'CONTEXT_WINDOW_EXCEEDED',
    message: combined.slice(0, MAX_MESSAGE),
  })
}
