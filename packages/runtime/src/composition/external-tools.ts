import type { Blueprint } from '@dsh-agent-team/domain'
import { failTeam, isRecord } from './config.ts'
import { roleInfo } from './team-roles.ts'

export type ExternalToolServer = Readonly<{
  name: string
  transport: 'streamable-http'
  url: string
  headers?: Readonly<Record<string, string>>
  tools: readonly string[]
  toolCallTimeoutMs?: number
}>

type Entry = readonly [string, unknown]

const MAX_SERVERS = 64,
  MAX_TOOLS = 1024,
  MAX_HEADERS = 64
const MAX_HEADER_VALUE = 8192,
  MAX_TIMEOUT_MS = 2_147_483_647
const CONTROL = /[\u0000-\u001f\u007f]/
const WHITESPACE = /\s/
const SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

function invalid(): never {
  return failTeam('TEAM_CONFIG_INVALID', 'config', 'invalid external tool server configuration')
}

function dataEntries(value: unknown): readonly Entry[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid()
  try {
    const prototype: unknown = Reflect.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) invalid()
    return Object.freeze(
      Reflect.ownKeys(value).map((key): Entry => {
        if (typeof key !== 'string') invalid()
        const descriptor = Object.getOwnPropertyDescriptor(value, key)
        if (!descriptor || !('value' in descriptor)) invalid()
        return Object.freeze([key, descriptor.value] as const)
      }),
    )
  } catch {
    return invalid()
  }
}

function arrayItems(value: unknown, max: number): readonly unknown[] {
  if (!Array.isArray(value)) invalid()
  try {
    const length = Object.getOwnPropertyDescriptor(value, 'length')
    if (
      Reflect.getPrototypeOf(value) !== Array.prototype ||
      !length ||
      !('value' in length) ||
      !Number.isSafeInteger(length.value) ||
      length.value < 0 ||
      length.value > max ||
      Reflect.ownKeys(value).length !== length.value + 1
    )
      invalid()
    return Object.freeze(
      Array.from({ length: length.value as number }, (_, index) => {
        const entry = Object.getOwnPropertyDescriptor(value, String(index))
        if (!entry || !('value' in entry)) invalid()
        return entry.value
      }),
    )
  } catch {
    return invalid()
  }
}

function parseName(value: unknown): string {
  if (typeof value !== 'string' || !NAME.test(value) || value.includes('__')) invalid()
  return value
}

function parseUrl(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 4096 ||
    value.trim() !== value ||
    WHITESPACE.test(value) ||
    CONTROL.test(value) ||
    value.includes('\\')
  )
    invalid()
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return invalid()
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.hostname.length === 0 ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.hash !== ''
  )
    invalid()
  return value
}

function parseHeaders(value: unknown): Readonly<Record<string, string>> {
  const raw = dataEntries(value)
  if (raw.length > MAX_HEADERS) invalid()
  const headers: Record<string, string> = {}
  const seen = new Set<string>()
  for (const [key, item] of raw) {
    if (
      key.length === 0 ||
      key.length > 128 ||
      !HEADER_NAME.test(key) ||
      typeof item !== 'string' ||
      item.length > MAX_HEADER_VALUE ||
      CONTROL.test(item)
    )
      invalid()
    const normalized = key.toLowerCase()
    if (normalized === '__proto__' || seen.has(normalized)) invalid()
    seen.add(normalized)
    Object.defineProperty(headers, key, { value: item, enumerable: true })
  }
  return Object.freeze(headers)
}

function parseTools(value: unknown): readonly string[] {
  const raw = arrayItems(value, MAX_TOOLS)
  if (raw.length === 0) invalid()
  const seen = new Set<string>()
  return Object.freeze(
    raw.map(item => {
      const name = parseName(item)
      if (seen.has(name)) invalid()
      seen.add(name)
      return name
    }),
  )
}

function parseServer(value: unknown): ExternalToolServer {
  const fields: Record<string, unknown> = Object.create(null)
  for (const [key, item] of dataEntries(value)) {
    if (
      key !== 'name' &&
      key !== 'transport' &&
      key !== 'url' &&
      key !== 'tools' &&
      key !== 'headers' &&
      key !== 'toolCallTimeoutMs'
    )
      invalid()
    fields[key] = item
  }
  for (const key of ['name', 'transport', 'url', 'tools']) {
    if (!Object.hasOwn(fields, key) || fields[key] === undefined) invalid()
  }
  const name = parseName(fields.name)
  if (!SERVER_NAME.test(name) || fields.transport !== 'streamable-http') invalid()
  const url = parseUrl(fields.url)
  const tools = parseTools(fields.tools)
  const headers = fields.headers === undefined ? undefined : parseHeaders(fields.headers)
  const toolCallTimeoutMs = fields.toolCallTimeoutMs
  if (
    toolCallTimeoutMs !== undefined &&
    (typeof toolCallTimeoutMs !== 'number' ||
      !Number.isSafeInteger(toolCallTimeoutMs) ||
      toolCallTimeoutMs < 1 ||
      toolCallTimeoutMs > MAX_TIMEOUT_MS)
  )
    invalid()
  return Object.freeze({
    name,
    transport: 'streamable-http' as const,
    url,
    tools,
    ...(headers === undefined ? {} : { headers }),
    ...(toolCallTimeoutMs === undefined ? {} : { toolCallTimeoutMs }),
  })
}

export function parseServers(value: unknown): readonly ExternalToolServer[] {
  if (value === undefined) return Object.freeze([])
  const seen = new Set<string>()
  const servers = arrayItems(value, MAX_SERVERS).map(item => {
    const server = parseServer(item)
    if (seen.has(server.name)) invalid()
    seen.add(server.name)
    return server
  })
  return Object.freeze(servers)
}

// These names come from the validated template. Only an exact match may
// reach the mounting boundary. The connection settings stay inside this plugin.
export function allowedServers(
  servers: readonly ExternalToolServer[],
  blueprint: Blueprint,
  template: string,
): readonly ExternalToolServer[] {
  const capabilities = roleInfo(blueprint, template)?.capabilities
  const mcp = isRecord(capabilities) ? capabilities.mcp : undefined
  if (!isRecord(mcp) || mcp.kind !== 'allow' || !Array.isArray(mcp.items)) return []
  const names = new Set(mcp.items)
  return servers.filter(server => names.has(server.name))
}
