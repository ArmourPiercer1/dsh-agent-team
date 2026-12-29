import type { Agent, Binding, Host } from '@dsh-agent-team/dsh-adapter'
import type { McpClientHost } from '@deepseek-ai/dsh-mcp-client'
import type { ExternalToolServer } from './external-tools.ts'

type Connection = ReturnType<McpClientHost['mount']>
type Status = Awaited<Connection['ready']>
type Definition = Parameters<Status['registers']>[0]
type Owner = { definition: Definition; status: Status }
type Services = {
  inject(
    keys: string[],
    apply: (scope: ConstructorParameters<typeof McpClientHost>[0]) => void,
  ): {
    dispose(): unknown
  }
}

class RegistrationError extends Error {}

function registrationFailure(detail: string): RegistrationError {
  return new RegistrationError('MCP session registration failed: ' + detail)
}

function injectable(ctx: object): ctx is Services {
  return 'inject' in ctx && typeof ctx.inject === 'function'
}

function registered(status: Status, tool: object): tool is Definition {
  // Only the public registration handle can attest to a tool definition.
  return status.registers(tool as Definition)
}

async function untilAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  const { promise: cancelled, reject } = Promise.withResolvers<never>()
  const abort = () => reject(new Error('MCP startup cancelled'))
  signal.addEventListener('abort', abort, { once: true })
  try {
    return await Promise.race([work, cancelled])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

/** Own a single agent's registrations. Disposing an obsolete lease never
 * removes another agent's client, even if the server names are identical. */
export async function mountServers(
  host: Host,
  agent: Agent,
  servers: readonly ExternalToolServer[],
  signal: AbortSignal,
): Promise<Binding['externalTools']> {
  if (!servers.length) return undefined
  const { ctx } = agent
  if (!injectable(ctx)) throw new Error('MCP client scope unavailable')
  const bridge = await import('@deepseek-ai/dsh-mcp-client').catch(() => {
    throw new Error('MCP client unavailable')
  })
  const owners = new Map<string, Owner>()
  const connections: Connection[] = []
  const listeners: Array<() => void> = []
  let fiber: ReturnType<Services['inject']> | undefined
  let current: McpClientHost | undefined
  let closing: Promise<void> | undefined
  const stop = () => {
    void release().catch(() => undefined)
  }

  async function cleanup(): Promise<void> {
    owners.clear()
    signal.removeEventListener('abort', stop)
    let failed = false
    for (const remove of listeners) {
      try {
        remove()
      } catch {
        failed = true
      }
    }
    const settled = await Promise.allSettled(connections.map(async connection => connection.dispose()))
    try {
      await fiber?.dispose()
    } catch {
      failed = true
    }
    if (failed || settled.some(item => item.status !== 'fulfilled' || item.value?.closeConfirmed !== true)) {
      throw new Error('MCP cleanup not confirmed')
    }
  }

  function release(): Promise<void> {
    closing ??= Promise.resolve().then(cleanup)
    return closing
  }

  try {
    signal.throwIfAborted()
    // A root-scoped client would register definitions for other sessions.
    fiber = ctx.inject(bridge.inject, scope => {
      // Only tools are granted. Do not register auxiliary resource tools or
      // include server-supplied instructions in this agent's system prompt.
      const isolated = scope.isolate('mcpClientHost').isolate('mcpResources').isolate('systemPrompt')
      current = new bridge.McpClientHost(isolated)
    })
    await untilAbort(Promise.resolve(fiber), signal)
    const client = current
    if (!client || typeof fiber.dispose !== 'function') throw new Error()
    for (const server of servers) {
      signal.throwIfAborted()
      if (closing) throw new Error()
      const config = client.validate(
        {
          transport: server.transport,
          url: server.url,
          headers: { ...server.headers },
          serverName: server.name,
          expandTemplates: false,
          toolLoading: 'eager',
          failOnStartupError: true,
          ...(server.toolCallTimeoutMs === undefined ? {} : { toolCallTimeoutMs: server.toolCallTimeoutMs }),
        },
        [server.name],
      )
      const connection = client.mount(config)
      connections.push(connection)
      const status = await untilAbort(connection.ready, signal)
      if (closing || status.current().state !== 'connected') throw new Error()
      listeners.push(
        status.onChange(change => {
          if (change.state !== 'connected') stop()
        }),
      )
      for (const tool of server.tools) {
        const name = 'mcp__' + server.name + '__' + tool
        const definition = host.tools.get(name, agent)
        if (owners.has(name)) throw registrationFailure(`duplicate tool ${name}`)
        if (!definition || typeof definition !== 'object') throw registrationFailure(`missing tool ${name}`)
        if (!registered(status, definition)) throw registrationFailure(`unregistered tool ${name}`)
        owners.set(name, { definition, status })
      }
    }
    const owns = (candidate: Agent, name: string, definition: object): boolean => {
      const entry = owners.get(name)
      return (
        !closing &&
        !signal.aborted &&
        candidate === agent &&
        current === client &&
        entry?.definition === definition &&
        entry.status.current().state === 'connected' &&
        entry.status.registers(entry.definition) &&
        host.tools.get(name, agent) === definition
      )
    }
    // Root/preset MCP servers belong to the host profile, not to this mount.
    // Check only the server namespaces this mount asked for; unrelated host
    // MCP tools must not make a valid Team MCP mount fail.
    const prefixes = servers.map(server => 'mcp__' + server.name + '__')
    const visible = host.tools.getAll(agent).filter(item =>
      prefixes.some(prefix => item.name.startsWith(prefix)),
    )
    const seen = new Set<string>()
    for (const item of visible) {
      if (seen.has(item.name)) throw registrationFailure(`duplicate tool ${item.name}`)
      seen.add(item.name)
      if (!owners.has(item.name) || !owns(agent, item.name, item)) {
        throw registrationFailure(`unexpected tool ${item.name}`)
      }
    }
    for (const name of owners.keys()) {
      if (!seen.has(name)) throw registrationFailure(`missing tool ${name}`)
    }
    signal.throwIfAborted()
    signal.addEventListener('abort', stop, { once: true })
    return { owns, release }
  } catch (error) {
    await release()
    if (error instanceof RegistrationError) throw error
    // Connection errors can include the private endpoint and authorization headers.
    throw new Error('MCP session registration failed')
  }
}
