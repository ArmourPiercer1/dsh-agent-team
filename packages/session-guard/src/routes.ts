import type { Registration } from '@dsh-agent-team/dsh-adapter'
import type { Challenge } from './trust.ts'

export type ReviewPort = Pick<Registration, 'id' | 'owns' | 'ready'> & Readonly<{
  begin(sessionId: string): Challenge | undefined
  accept(sessionId: string, challenge: Challenge): void
  cancel(sessionId: string): void
  reload(sessionId: string): Challenge | undefined
}>

type GuardRoutePeer = { principal?: { kind?: string }; interactions?: string; signal?: { aborted?: boolean } }
type GuardRouteRequest = { method?: string; headers: Readonly<Record<string, string | string[] | undefined>>; [Symbol.asyncIterator](): AsyncIterator<string | Uint8Array> }
type GuardRouteResponse = { readonly destroyed?: boolean; writeHead(status: number, headers: Record<string, string>): unknown; end(body?: string): unknown }
type GuardRouteAgent = Parameters<ReviewPort['owns']>[0]
type GuardRouteWorkspace = Readonly<{ path?: string; sessionIds?: readonly unknown[] }>
export type GuardWebHost = {
  effect(start: () => () => void): unknown
  on(event: 'webserver/index-inject', callback: (rows: unknown, peer: unknown) => void): unknown
  deviceHub?: { lookup(peer: GuardRoutePeer): unknown; hasPresence(peer: GuardRoutePeer): boolean }
  webServer: { getOrigin(): string; register(route: {
    kind: 'exact'; path: string; auth: 'required'
    handler(req: GuardRouteRequest, res: GuardRouteResponse, peer: GuardRoutePeer): unknown
  }): unknown }
  agents: { get(id: string): GuardRouteAgent | undefined }
  agentPresets: { presetForSession(session: GuardRouteAgent['session']): unknown; composedPreset(ctx: object): unknown }
  workspaceRegistry?: { list(): readonly GuardRouteWorkspace[] }
}
type GuardRouteChallenge = Readonly<{ token: string; preview: string; digest: string; expires: number }>
type GuardRouteAction = 'enable' | 'reload'
type GuardRouteObservation = 'paused' | 'needs-review' | 'changed'
type GuardRouteState = 'hidden' | 'trusted' | GuardRouteObservation
type GuardRouteStatus = Readonly<{ state: GuardRouteState; reason?: string }>
type GuardRouteKind = 'status' | 'preview' | 'commit'
type GuardRouteBinding = Readonly<{ agent: GuardRouteAgent; root: string }>
type GuardRoutePending = Readonly<{ peer: GuardRoutePeer; page: symbol; agent: GuardRouteAgent; root: string; challenge: GuardRouteChallenge; action: GuardRouteAction }>
type GuardRouteRecord = { agent: GuardRouteAgent; root: string; everTrusted: boolean; digest: string | undefined; observation: GuardRouteObservation | undefined }
type GuardRoutePatch = { everTrusted?: boolean; digest?: string | undefined; observation?: GuardRouteObservation | undefined }
type GuardRouteHandler = (form: URLSearchParams, id: string, peer: GuardRoutePeer, res: GuardRouteResponse) => void

export function registerGuardRoutes(host: GuardWebHost, activation: ReviewPort): void {
  const limit = 256
  const pending = new Map<string, GuardRoutePending>()
  const records = new Map<string, GuardRouteRecord>()
  let pages = new WeakMap<GuardRoutePeer, symbol>()
  const attempt = <T>(action: () => T, fallback: T): T => { try { return action() } catch { return fallback } }
  const message = (error: unknown): string => error instanceof Error ? error.message : String(error)
  const send = (res: GuardRouteResponse, status: number, value: unknown): void => {
    try { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' }); res.end(JSON.stringify(value)) } catch {}
  }
  const human = (peer: unknown): peer is GuardRoutePeer => {
    if (typeof peer !== 'object' || peer === null) return false
    const value = peer as GuardRoutePeer, hub = host.deviceHub
    return value.principal?.kind === 'owner' && value.interactions === 'answer' && !!value.signal && value.signal.aborted === false &&
      !!hub && attempt(() => !!hub.lookup(value) && hub.hasPresence(value), false)
  }
  const pageFor = (peer: GuardRoutePeer): symbol => {
    let page = pages.get(peer)
    if (page === undefined) { page = Symbol(); pages.set(peer, page) }
    return page
  }
  const binding = (id: string): GuardRouteBinding | undefined => {
    if (!id) return undefined
    const agent = attempt(() => host.agents.get(id), undefined)
    if (!agent || agent.session.id !== id) return undefined
    const cwd = agent.session.header?.cwd
    if (typeof cwd !== 'string' || !cwd) return undefined
    const roots = attempt<unknown>(() => host.workspaceRegistry?.list(), undefined)
    if (!Array.isArray(roots)) return undefined
    let root: string | undefined
    for (const raw of roots as readonly unknown[]) {
      if (typeof raw !== 'object' || raw === null) return undefined
      const entry = raw as GuardRouteWorkspace, ids = entry.sessionIds, path = entry.path
      if (!Array.isArray(ids) || !ids.every(value => typeof value === 'string' && value.length > 0)) return undefined
      if (!ids.includes(id)) continue
      if (root !== undefined || typeof path !== 'string' || !path) return undefined
      root = path
    }
    if (root === undefined || root !== cwd) return undefined
    if (attempt(() => host.agentPresets.presetForSession(agent.session), undefined) !== activation.id) return undefined
    if (attempt(() => host.agentPresets.composedPreset(agent.ctx), undefined) !== activation.id) return undefined
    return { agent, root }
  }
  const put = <T>(map: Map<string, T>, id: string, value: T): void => {
    map.delete(id); map.set(id, value)
    while (map.size > limit) { const oldest = map.keys().next().value; if (oldest === undefined) break; map.delete(oldest) }
  }
  const forget = (id: string): void => { if (id) { pending.delete(id); records.delete(id) } }
  const cancel = (id: string): void => { try { activation.cancel(id) } catch {} }
  const sync = (id: string, live: GuardRouteBinding): void => {
    const record = records.get(id), ticket = pending.get(id)
    if (record && (record.agent !== live.agent || record.root !== live.root)) records.delete(id)
    if (ticket && (ticket.agent !== live.agent || ticket.root !== live.root)) pending.delete(id)
  }
  const remember = (id: string, live: GuardRouteBinding, patch: GuardRoutePatch): GuardRouteRecord => {
    const prior = records.get(id)
    const record: GuardRouteRecord = {
      agent: live.agent, root: live.root, everTrusted: patch.everTrusted ?? prior?.everTrusted ?? false,
      digest: 'digest' in patch ? patch.digest : prior?.digest, observation: 'observation' in patch ? patch.observation : prior?.observation,
    }
    put(records, id, record)
    return record
  }
  const statusFor = async (id: string, live: GuardRouteBinding): Promise<GuardRouteStatus> => {
    sync(id, live)
    const prior = records.get(id)
    if (attempt(() => activation.owns(live.agent), false)) {
      try { await activation.ready?.(live.agent) } catch (error) { return { state: 'paused', reason: message(error) } }
      pending.delete(id); remember(id, live, { everTrusted: true, observation: undefined }); return { state: 'trusted' }
    }
    if (prior?.observation === 'needs-review' || prior?.observation === 'changed') return { state: prior.observation }
    const ticket = pending.get(id)
    if (ticket) {
      const state = ticket.action === 'reload' ? 'changed' : 'needs-review'
      remember(id, live, { everTrusted: ticket.action === 'reload' ? true : prior?.everTrusted ?? false, observation: state })
      return { state }
    }
    let challenge: GuardRouteChallenge | undefined
    try { challenge = activation.begin(id) } catch (error) {
      pending.delete(id); remember(id, live, { observation: 'paused' }); return { state: 'paused', reason: message(error) }
    }
    if (challenge === undefined) {
      try { await activation.ready?.(live.agent) } catch (error) { return { state: 'paused', reason: message(error) } }
      remember(id, live, { everTrusted: true, observation: undefined })
      return { state: 'trusted' }
    }
    const state: GuardRouteObservation = prior?.everTrusted === true ? 'changed' : 'needs-review'
    remember(id, live, { observation: state }); return { state }
  }
  const previewFor = async (id: string, live: GuardRouteBinding, peer: GuardRoutePeer, res: GuardRouteResponse): Promise<void> => {
    sync(id, live)
    const prior = records.get(id)
    const active = prior?.everTrusted === true && attempt(() => activation.owns(live.agent), false)
    let challenge: GuardRouteChallenge | undefined
    try { challenge = prior?.everTrusted === true ? activation.reload(id) : activation.begin(id) } catch (error) {
      pending.delete(id); remember(id, live, { observation: 'paused' }); return send(res, 200, { id, outcome: 'unavailable', reason: message(error) })
    }
    if (challenge === undefined) {
      try { await activation.ready?.(live.agent) } catch (error) { return send(res, 200, { id, outcome: 'unavailable', reason: message(error) }) }
      pending.delete(id)
      remember(id, live, { everTrusted: true, observation: undefined, ...(active ? {} : { digest: undefined }) })
      return send(res, 200, { id, outcome: 'trusted' })
    }
    const action: GuardRouteAction = prior?.everTrusted === true ? 'reload' : 'enable', previous = action === 'reload' ? prior?.digest : undefined
    put(pending, id, { peer, page: pageFor(peer), agent: live.agent, root: live.root, challenge, action })
    remember(id, live, { observation: action === 'reload' ? 'changed' : 'needs-review' })
    return send(res, 200, { id, outcome: 'preview', challenge: challenge.token, digest: challenge.digest, preview: challenge.preview,
      expires: challenge.expires, action, ...(previous === undefined ? {} : { previous }) })
  }
  const commitFor = async (form: URLSearchParams, id: string, live: GuardRouteBinding, peer: GuardRoutePeer, res: GuardRouteResponse): Promise<void> => {
    sync(id, live)
    const token = form.get('challenge'), action = form.get('action'), ticket = pending.get(id)
    if (!ticket || ticket.peer !== peer || ticket.page !== pageFor(peer) || ticket.agent !== live.agent || ticket.root !== live.root ||
        ticket.challenge.token !== token) return send(res, 200, { outcome: 'invalid' })
    pending.delete(id)
    const observation = ticket.action === 'reload' ? 'changed' : 'needs-review'
    if (action === 'cancel') { cancel(id); remember(id, live, { observation }); return send(res, 200, { outcome: 'cancelled' }) }
    if (action !== ticket.action) { cancel(id); remember(id, live, { observation }); return send(res, 200, { outcome: 'invalid' }) }
    if (Date.now() >= ticket.challenge.expires) { cancel(id); remember(id, live, { observation }); return send(res, 200, { outcome: 'expired' }) }
    try {
      activation.accept(id, ticket.challenge)
      await activation.ready?.(live.agent)
    } catch (error) {
      const reason = message(error)
      const outcome = /changed/.test(reason) ? 'changed' : /expired/.test(reason) ? 'expired' : 'invalid'
      remember(id, live, { observation }); return send(res, 200, { outcome, reason })
    }
    const digest = ticket.challenge.digest
    remember(id, live, { everTrusted: true, digest, observation: undefined })
    return send(res, 200, { outcome: ticket.action === 'reload' ? 'reloaded' : 'enabled', digest })
  }
  host.effect(() => {
    const releases: Array<() => void> = []
    const track = (value: unknown): void => { if (typeof value === 'function') releases.push(value as () => void) }
    const cleanup = (): void => {
      for (const release of releases.splice(0).reverse()) { try { release() } catch {} }
      pending.clear(); records.clear(); pages = new WeakMap<GuardRoutePeer, symbol>()
    }
    try {
      track(host.on('webserver/index-inject', (_rows, peer) => {
        if (typeof peer !== 'object' || peer === null) return
        const key = peer as GuardRoutePeer; pages.set(key, Symbol())
        for (const [id, ticket] of pending) if (ticket.peer === key) pending.delete(id)
      }))
      const route = (path: string, kind: GuardRouteKind, navigation: boolean, handle: GuardRouteHandler): void => {
        const keys = kind === 'commit' ? 'id,challenge,action' : 'id'
        const reject = (res: GuardRouteResponse, status: number, id = ''): void => {
          const value = kind === 'status' ? { state: status >= 500 ? 'paused' : 'hidden', id }
            : kind === 'preview' ? { id, outcome: 'unavailable' } : { outcome: 'invalid' }
          send(res, status, value)
        }
        track(host.webServer.register({
          kind: 'exact', path, auth: 'required',
          async handler(req, res, peer) {
            let id = ''
            try {
              if (!human(peer) || req.method !== 'POST') return reject(res, 403)
              const origin = attempt(() => host.webServer.getOrigin(), undefined)
              if (!origin || req.headers.origin !== origin || req.headers['sec-fetch-site'] !== 'same-origin' ||
                  (navigation && (req.headers['sec-fetch-user'] !== '?1' || req.headers['sec-fetch-dest'] !== 'iframe' ||
                    req.headers['sec-fetch-mode'] !== 'navigate' || req.headers['content-type'] !== 'application/x-www-form-urlencoded'))) {
                return reject(res, 403)
              }
              let body = ''
              for await (const chunk of req) {
                body += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk)
                if (body.length > 1024) return reject(res, 400)
              }
              const form = new URLSearchParams(body)
              if ([...form.keys()].join(',') !== keys) return reject(res, 400)
              id = form.get('id') ?? ''
              if (!human(peer) || res.destroyed === true) return reject(res, 403, id)
              await handle(form, id, peer, res)
            } catch { reject(res, 500, id) }
          },
        }))
      }
      route('/dsh-session-guard/status', 'status', false, async (_form, id, _peer, res) => {
        const live = binding(id)
        if (!live) { forget(id); return send(res, 200, { state: 'hidden', id }) }
        return send(res, 200, { ...(await statusFor(id, live)), id })
      })
      route('/dsh-session-guard/preview', 'preview', false, (_form, id, peer, res) => {
        const live = binding(id)
        if (!live) { forget(id); return send(res, 403, { id, outcome: 'unavailable' }) }
        return previewFor(id, live, peer, res)
      })
      route('/dsh-session-guard/commit', 'commit', true, (form, id, peer, res) => {
        const live = binding(id)
        if (!live) { forget(id); return send(res, 403, { outcome: 'invalid' }) }
        return commitFor(form, id, live, peer, res)
      })
    } catch (error) { cleanup(); throw error }
    return cleanup
  })
}
