import type { Agent, Binding, Host, Origin } from '@dsh-agent-team/dsh-adapter'
import { sessionResults } from '@dsh-agent-team/dsh-adapter'
import { isRecord } from './config.ts'

const inlineLimit = 8192
const capacity = 4 * 1024 * 1024

function failure(code: string) {
  const message = code + ' The call may have completed. Check its status before retrying.'
  return {
    isError: true,
    error: { message, info: { name: 'ExternalToolResult', code } },
    content: [{ type: 'text', text: message }],
  }
}

// Inspect each block before joining. No serialization of the whole response
// and no dependence on a temporary file or a path supplied by the server.
function summarize(name: string, value: unknown, save?: (text: string) => string, managed = false): unknown {
  if (!isRecord(value)) return value
  if (
    name.startsWith('mcp__') &&
    value.isError === true &&
    isRecord(value.error) &&
    isRecord(value.error.info) &&
    value.error.info.code === 'MCP_TIMEOUT'
  )
    return failure('MCP_TIMEOUT')
  if (value.isError !== false || !Array.isArray(value.content)) return value
  if (managed && name === 'read') {
    const meta = isRecord(value.value) ? value.value : undefined
    if (
      meta === undefined ||
      typeof meta.path !== 'string' ||
      typeof meta.offset !== 'number' ||
      !Array.isArray(meta.lines) ||
      typeof meta.totalLines !== 'number'
    ) return failure('TEAM_RESULT_UNAVAILABLE')
    let bytes = 0
    const text: string[] = []
    for (const block of value.content) {
      if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') return value
      bytes += Buffer.byteLength(block.text)
      if (bytes > capacity) return failure('TEAM_RESULT_TOO_LARGE')
      if (block.text) text.push(block.text)
    }
    if (bytes <= inlineLimit) return value
    if (save === undefined) return failure('TEAM_RESULT_READER_DISABLED')
    let handle: string
    try { handle = save(text.join('')) } catch { return failure('TEAM_RESULT_UNAVAILABLE') }
    const hint = JSON.stringify({ handle, bytes, tool: 'team_read_result', offset: 0 })
    return {
      isError: false,
      value: { path: meta.path, offset: meta.offset, lines: [{ number: meta.offset, text: hint }], totalLines: meta.totalLines },
      content: [{ type: 'text', text: hint }],
    }
  }
  let bytes = 0
  const text: string[] = []
  for (const block of value.content) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') return value
    bytes += Buffer.byteLength(block.text)
    if (bytes > capacity) return failure('TEAM_RESULT_TOO_LARGE')
    if (block.text) text.push(block.text)
  }
  if (bytes <= inlineLimit) return value
  if (!save) return failure('TEAM_RESULT_READER_DISABLED')
  let handle: string
  try {
    handle = save(text.join(''))
  } catch {
    return failure('TEAM_RESULT_UNAVAILABLE')
  }
  // rc31 validates the typed value separately from the model-facing text.
  const hint = JSON.stringify({ handle, bytes, tool: 'team_read_result', offset: 0 })
  const content = [{ type: 'text', text: hint }]
  if (name === 'web_search') {
    return { isError: false, value: { content: hint, sources: [], truncated: true }, content }
  }
  if (name === 'web_fetch') {
    const page = value.value
    if (!isRecord(page) || !isRecord(page.body)) return failure('TEAM_RESULT_UNAVAILABLE')
    const body = { kind: page.body.kind, content: hint }
    return {
      isError: false,
      value: { url: page.url, statusCode: page.statusCode, body, truncated: true },
      content,
    }
  }
  return { isError: false, value: { content }, content }
}

export function watchResults(
  host: Host,
  agent: Agent,
  binding: Binding,
  active: () => boolean,
  signal: AbortSignal,
  external: Binding['externalTools'],
  readable: boolean,
  managed = false,
) {
  const web = binding.web
  if (!managed && !external && !web?.web_search && !web?.web_fetch) return
  const current = ({ name, definition }: Origin): boolean => {
    if (signal.aborted || !active() || host.tools.get(name, agent) !== definition) return false
    if (managed) return name === 'read' || name === 'web_search' || name === 'web_fetch' || name.startsWith('mcp__')
    if (name === 'web_search' || name === 'web_fetch') return !!web?.[name]
    return external?.owns(agent, name, definition) === true
  }
  const records = sessionResults(current)
  const remove = agent.ctx.on('tools/execute', async (exec, next) => {
    if (typeof next !== 'function') throw new Error('expected tool continuation')
    if (
      !isRecord(exec) ||
      exec.agent !== agent ||
      exec.host ||
      typeof exec.name !== 'string' ||
      typeof exec.callId !== 'string' ||
      !isRecord(exec.definition)
    )
      return next()
    const origin = { name: exec.name, callId: exec.callId, definition: exec.definition }
    if (!current(origin)) return next()
    const result: unknown = await next()
    if (!current(origin)) return failure('TEAM_RESULT_REVOKED')
    return summarize(origin.name, result, readable ? text => records.save(origin, text) : undefined, managed)
  })
  if (typeof remove !== 'function') throw new Error('unconfirmed result observer')
  return {
    read: readable ? records.read : undefined,
    async close() {
      records.close()
      await remove()
    },
  }
}
