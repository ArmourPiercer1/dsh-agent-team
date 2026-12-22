import type { Host } from '@dsh-agent-team/dsh-adapter'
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

async function parse(req: Request): Promise<unknown> {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = '', size = 0
  for await (const part of req) {
    const bytes = typeof part === 'string' ? new TextEncoder().encode(part) : part
    size += bytes.byteLength
    if (size > limit) throw new Error('request too large')
    text += decoder.decode(bytes, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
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
        const code = error instanceof Error ? error.message : ''
        const known = /^(?:TEAM_MODEL|MODEL_)[A-Z_]+$/.test(code) ||
          ['TEAM_LEGACY_HOME', 'TEAM_MEMBERS_CHANGED', 'TEAM_POLICY_UNAVAILABLE', 'TEAM_WORKSPACE_UNAVAILABLE'].includes(code)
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
