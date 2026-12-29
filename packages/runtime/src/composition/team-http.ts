import type { Host } from '@dsh-agent-team/dsh-adapter'
import { SkillContentError } from '@dsh-agent-team/runtime/application/skills'
import { isRecord } from './config.ts'

type Peer = Readonly<{ principal?: { kind: string }; interactions?: string; signal?: AbortSignal }>
type Request = AsyncIterable<string | Uint8Array> & {
  method?: string
  headers: Readonly<Record<string, string | string[] | undefined>>
}
type Response = {
  readonly destroyed?: boolean
  writeHead(status: number, headers: Record<string, string>): unknown
  end(body?: string): unknown
}
type Web = {
  getOrigin(): string
  register(route: {
    kind: 'exact'; path: string; auth: 'required'
    handler(req: Request, res: Response, peer: Peer): Promise<void>
  }): unknown
}
type Hub = { lookup(peer: Peer): unknown; hasPresence(peer: Peer): boolean }
type Dispatch = (request: unknown, current: () => boolean) => Promise<unknown>
const limit = 1024 * 1024
const BLUEPRINT_CODE = /^[A-Z][A-Z0-9_]{0,63}$/
const BLUEPRINT_PATH_LIMIT = 200
const BLUEPRINT_MESSAGE_LIMIT = 400
const SKILL_KINDS = new Set(['missing_file', 'hash_mismatch', 'frontmatter_invalid'])
const SKILL_FAILURE_LIMIT = 256
const SKILL_LIBRARY_LIMIT = 128
const SKILL_REASON_LIMIT = 600

function boundedText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  if (!clean) return undefined
  if (clean.length <= max) return clean
  let end = max - 1
  const last = clean.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end -= 1
  return clean.slice(0, end) + '…'
}

// Blueprint refusals are actionable author errors. Carry only their stable
// code, bounded path and bounded message; any other failure stays generic.
function blueprintFailure(error: unknown): Readonly<{ code: string; path: string; message: string }> | undefined {
  try {
    if (!isRecord(error) || error.name !== 'BlueprintError') return undefined
    const code = typeof error.code === 'string' && BLUEPRINT_CODE.test(error.code) ? error.code : undefined
    const path = boundedText(error.path, BLUEPRINT_PATH_LIMIT)
    const message = boundedText(error.message, BLUEPRINT_MESSAGE_LIMIT)
    if (code === undefined || path === undefined || message === undefined) return undefined
    return { code, path, message }
  } catch {
    return undefined
  }
}

// Skill verification failures are structured and bounded before they leave
// the runtime. Only the explicit SkillContentError carries these fields;
// arbitrary SkillError details and stacks stay out of the HTTP response.
function skillFailure(error: unknown): readonly Readonly<{ library: string; skill: string; kind: string; reason: string }>[] | undefined {
  try {
    if (!(error instanceof SkillContentError) || !Array.isArray(error.failures) || error.failures.length === 0) return undefined
    const failures: Readonly<{ library: string; skill: string; kind: string; reason: string }>[] = []
    for (const item of error.failures.slice(0, SKILL_FAILURE_LIMIT)) {
      const library = boundedText(item.library, SKILL_LIBRARY_LIMIT)
      const skill = boundedText(item.skill, SKILL_LIBRARY_LIMIT)
      const kind = item.kind
      const reason = boundedText(item.reason, SKILL_REASON_LIMIT)
      if (library === undefined || skill === undefined || reason === undefined || !SKILL_KINDS.has(kind)) return undefined
      failures.push({ library, skill, kind, reason })
    }
    return failures.length === 0 ? undefined : failures
  } catch {
    return undefined
  }
}

async function parse(req: Request): Promise<unknown> {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const encoder = new TextEncoder()
  const parts: string[] = []
  let size = 0
  for await (const part of req) {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    size += bytes.byteLength
    if (size > limit) throw new Error('request too large')
    parts.push(decoder.decode(bytes, { stream: true }))
  }
  parts.push(decoder.decode())
  // One join after bounded collection avoids quadratic string growth when a
  // client sends many tiny chunks. The streaming decoder still preserves
  // multi-byte sequences split across chunk boundaries.
  return JSON.parse(parts.join(''))
}

function human(hub: Hub, peer: Peer): boolean {
  try {
    return peer?.principal?.kind === 'owner' && peer.interactions === 'answer' && peer.signal?.aborted === false &&
      !!hub.lookup(peer) && hub.hasPresence(peer) === true
  } catch { return false }
}

function available(web: unknown): web is Web {
  return isRecord(web) && typeof web.register === 'function' && typeof web.getOrigin === 'function'
}

function present(hub: unknown): hub is Hub {
  return isRecord(hub) && typeof hub.lookup === 'function' && typeof hub.hasPresence === 'function'
}

export function registerTeamHttp(host: Host, dispatch: Dispatch, ready: () => boolean): (() => Promise<void>) | undefined {
  const server: unknown = Reflect.get(host, 'webServer')
  if (server == null) return
  if (!available(server)) throw new Error('invalid Team web service')
  let closed = false
  const release: unknown = server.register({
    kind: 'exact', path: '/dsh-agent-team/v040', auth: 'required',
    async handler(req, res, peer) {
      const send = (status: number, content: unknown) => {
        if (res.destroyed) return
        const body = JSON.stringify(content)
        res.writeHead(status, {
          'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
          'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
        })
        res.end(body)
      }
      const current = () => {
        try {
          if (closed || res.destroyed || !ready()) return false
          // The child scope owns the route. Cordis can return a fresh
          // service wrapper on each lookup.
          const hub: unknown = Reflect.get(host, 'deviceHub')
          return present(hub) && human(hub, peer)
        } catch { return false }
      }
      const deny = () => send(403, { error: 'TEAM_OWNER_REQUIRED' })
      try {
        if (!current() || req.method !== 'POST' || req.headers['sec-fetch-site'] !== 'same-origin' ||
            !req.headers.origin || req.headers.origin !== server.getOrigin() ||
            req.headers['content-type'] !== 'application/json') return deny()
        let request: unknown
        try { request = await parse(req) }
        catch { return current() ? send(400, { error: 'TEAM_REQUEST_INVALID' }) : deny() }
        if (!current()) return deny()
        const value = await dispatch(request, current)
        if (!current()) return deny()
        send(200, { value })
      } catch (error) {
        if (!current()) return deny()
        const skill = skillFailure(error)
        if (skill) return send(409, { error: 'SKILL_CONTENT_INVALID', ...skill[0], failures: skill })
        const blueprint = blueprintFailure(error)
        if (blueprint) return send(409, { error: 'TEAM_BLUEPRINT_INVALID', ...blueprint })
        const code = error instanceof Error && typeof (error as unknown as { code?: unknown }).code === 'string'
          ? (error as unknown as { code: string }).code
          : (error instanceof Error ? error.message : '')
        const known = /^(?:TEAM_MODEL|MODEL_)[A-Z_]+$/.test(code) ||
          /^SKILL_[A-Z_]+$/.test(code) ||
          ['TEAM_LEGACY_HOME', 'TEAM_LEGACY_CONFLICT', 'TEAM_MEMBERS_CHANGED', 'TEAM_POLICY_UNAVAILABLE', 'TEAM_WORKSPACE_UNAVAILABLE'].includes(code)
        send(409, { error: known ? code : 'TEAM_ACTION_UNAVAILABLE' })
      }
    },
  })
  if (typeof release !== 'function') {
    closed = true
    throw new Error('Team web route cannot be released')
  }
  return async () => { closed = true; await release() }
}
