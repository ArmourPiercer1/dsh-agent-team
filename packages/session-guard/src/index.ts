import { resolve } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { lstatSync, realpathSync, writeFileSync, readFileSync } from 'node:fs'
import { installedPrograms, registerPreset, type Installation, type Agent, type Binding, type Host, type Registration } from '@dsh-agent-team/dsh-adapter'
import { authorizeWeb } from '@dsh-agent-team/execution'
import type { Capability, Context, ToolKey } from '@dsh-agent-team/policy'
import { readConfig, type GuardConfig } from './config.ts'
import { createGuardTrust, type Challenge } from './trust.ts'

export type TrustedWorkspace = Readonly<{ path: string; sessionIds: readonly string[] }>
export type GuardActivationDeps = Readonly<{
  home: string; user: string; hostId: string
  programs?: Installation
  workspaces(): readonly TrustedWorkspace[]
}>
export type GuardBinding = Binding & Readonly<{ current?: () => boolean }>
export type ManagedRegistration = Registration & Readonly<{
  attach(agent: Agent, resolve: (agent: Agent) => GuardBinding): void
  revoke(agent: Agent): void
}>
export type GuardActivation = Readonly<{
  begin(): Challenge | undefined
  accept(challenge: Challenge): void
  cancel(): void
  reload(): Challenge | undefined
  close(): void
  current(): boolean
  ready(): Promise<void>
}>
export type GuardHostActivation = ManagedRegistration & Readonly<{
  begin(sessionId: string): Challenge | undefined
  accept(sessionId: string, challenge: Challenge): void
  cancel(sessionId: string): void
  reload(sessionId: string): Challenge | undefined
  close(): Promise<void>
}>

type WebName = 'web_search' | 'web_fetch'
type Release = () => unknown
type Entry = Readonly<{ agent: Agent; activation: GuardActivation }>
type Observed = Readonly<{ identity: string; generation: number; revision: number }>

const SERVICE = 'files'
const READ_KEY: ToolKey = Object.freeze({ source: 'native', owner: 'dsh-agent-team', name: 'read' })
const WEB_SEARCH_KEY: ToolKey = Object.freeze({ source: 'dsh-native', owner: 'dsh.web', name: 'web_search' })
const WEB_FETCH_KEY: ToolKey = Object.freeze({ source: 'dsh-native', owner: 'dsh.web', name: 'web_fetch' })
const WEB_KEYS: Readonly<Record<WebName, ToolKey>> = Object.freeze({
  web_search: WEB_SEARCH_KEY,
  web_fetch: WEB_FETCH_KEY,
})
const READ_CAPABILITY: Capability = Object.freeze({
  key: READ_KEY, service: SERVICE, executor: 'fs', effects: Object.freeze(['read'] as const),
})
const WEB_SEARCH_CAPABILITY: Capability = Object.freeze({
  key: WEB_SEARCH_KEY, service: 'web', executor: 'web', effects: Object.freeze(['web'] as const),
})
const WEB_FETCH_CAPABILITY: Capability = Object.freeze({
  key: WEB_FETCH_KEY, service: 'web', executor: 'web', effects: Object.freeze(['web'] as const),
})
const CAPABILITIES: readonly Capability[] = Object.freeze([
  READ_CAPABILITY, WEB_SEARCH_CAPABILITY, WEB_FETCH_CAPABILITY,
])

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function supportedCapability(name: string, programs?: Installation): Capability | undefined {
  if (name === 'bash' || name === 'grep') return programs?.[name]?.capability
  if (name === 'read') return READ_CAPABILITY
  if (name === 'web_search') return WEB_SEARCH_CAPABILITY
  if (name === 'web_fetch') return WEB_FETCH_CAPABILITY
  return undefined
}
function incrementCounter(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER) throw new Error(`${label} is exhausted`)
  return value + 1
}
function createGenerationAllocator(): () => number {
  let sequence = 0
  return () => {
    sequence = incrementCounter(sequence, 'guard activation generation')
    return sequence
  }
}
function presetMatches(host: Host, agent: Agent, id: string): boolean {
  return host.agentPresets.presetForSession(agent.session) === id &&
    host.agentPresets.composedPreset(agent.ctx) === id
}
function workspacePath(host: Host, agent: Agent, deps: GuardActivationDeps): string {
  if (typeof deps.home !== 'string' || !deps.home || typeof deps.user !== 'string' || !deps.user ||
      typeof deps.hostId !== 'string' || !deps.hostId || typeof deps.workspaces !== 'function') {
    throw new Error('guard activation identity is invalid')
  }
  const session = agent.session
  if (typeof session.id !== 'string' || !session.id || host.agents.get(session.id) !== agent ||
      typeof session.header.cwd !== 'string' || !session.header.cwd) {
    throw new Error('guard session is not registered by the host')
  }
  const roots: unknown = deps.workspaces()
  if (!Array.isArray(roots)) throw new Error('authoritative workspaces are unavailable')
  let found: string | undefined
  for (const root of roots as readonly unknown[]) {
    if (!record(root)) throw new Error('authoritative workspace registry is invalid')
    const path = root.path, ids = root.sessionIds
    if (typeof path !== 'string' || !path || !Array.isArray(ids) ||
        !ids.every((value: unknown) => typeof value === 'string' && value.length > 0)) {
      throw new Error('authoritative workspace registry is invalid')
    }
    if (!ids.includes(session.id)) continue
    if (found !== undefined) throw new Error('guard session belongs to more than one workspace')
    found = path
  }
  if (found === undefined || session.header.cwd !== found) throw new Error('guard session does not match its authoritative workspace')
  return found
}
function assertSafeWorkspaceHome(workspace: string, home: string): void {
  const current = resolve(workspace), store = resolve(home)
  if (current === '/' || store === '/' || current === store ||
      current.startsWith(store + '/') || store.startsWith(current + '/')) {
    throw new Error('trust store overlaps workspace')
  }
}
function sameCapability(actual: Capability, expected: Capability): boolean {
  return actual.key.source === expected.key.source && actual.key.owner === expected.key.owner &&
    actual.key.name === expected.key.name && actual.service === expected.service &&
    actual.executor === expected.executor && actual.effects.length === expected.effects.length &&
    actual.effects.every(effect => expected.effects.includes(effect))
}
function assertSupported(config: GuardConfig, programs?: Installation): void {
  if (!Array.isArray(config.tools) || config.tools.length !== config.snapshot.tools.length) {
    throw new Error('registered tools do not match the policy')
  }
  const names = new Set<string>()
  // The compiler sorts by the complete key, while the preview sorts by name.
  for (const name of config.tools) {
    if (typeof name !== 'string' || names.has(name)) throw new Error('registered tools do not match the policy')
    names.add(name)
    const expected = supportedCapability(name, programs)
    const tool = config.snapshot.tools.find(entry => entry.capability.key.name === name)
    if (!expected || !tool || !sameCapability(tool.capability, expected)) {
      throw new Error('registered tools do not match the policy')
    }
  }
}
function configIdentity(config: GuardConfig): string {
  const subject = config.context.subject
  const identity = JSON.stringify([
    subject.host, subject.session, subject.product, config.context.workspace,
    config.rootId, config.sourceId, config.digest, config.tools,
  ])
  if (identity === undefined) throw new Error('guard configuration identity is invalid')
  return identity
}
function readAuthoritative(
  host: Host, agent: Agent, id: string, deps: GuardActivationDeps, generation: number, revision: number,
): GuardConfig {
  const workspace = workspacePath(host, agent, deps)
  assertSafeWorkspaceHome(workspace, deps.home)
  if (!presetMatches(host, agent, id)) throw new Error('guard preset is not composed for this session')
  const subject = Object.freeze({ host: deps.hostId, session: agent.session.id, generation, product: 'guard' as const })
  const context: Context = Object.freeze({ workspace, revision, subject })
  const configured = [...CAPABILITIES]
  if (deps.programs?.grep) configured.push(deps.programs.grep.capability)
  if (deps.programs?.bash) configured.push(deps.programs.bash.capability)
  const config = readConfig(context, configured)
  assertSupported(config, deps.programs)
  // The old lease can still mask tools. The new lease verifies live definitions after detach.
  return config
}

function makeEntry(
  host: Host, agent: Agent, registration: ManagedRegistration, deps: GuardActivationDeps, nextGeneration: () => number,
): GuardActivation {
  let closed = false, epoch = 0, acquired = false
  let confirmed: GuardConfig | undefined
  let observed: Observed | undefined
  const initialWorkspace = workspacePath(host, agent, deps)
  assertSafeWorkspaceHome(initialWorkspace, deps.home)
  const generation = nextGeneration()

  const authoritative = (): GuardConfig => {
    const base = observed
    const probe = readAuthoritative(
      host, agent, registration.id, deps, base?.generation ?? generation, base?.revision ?? 1,
    )
    const identity = configIdentity(probe)
    if (base === undefined) {
      observed = Object.freeze({ identity, generation, revision: 1 })
      return probe
    }
    if (base.identity === identity) return probe
    const revision = incrementCounter(base.revision, 'guard policy revision')
    const fresh = readAuthoritative(host, agent, registration.id, deps, base.generation, revision)
    observed = Object.freeze({ identity: configIdentity(fresh), generation: base.generation, revision })
    return fresh
  }

  const detach = (): void => {
    epoch += 1
    confirmed = undefined
    if (!acquired) return
    acquired = false
    registration.revoke(agent)
  }

  const trust = createGuardTrust(deps.home, authoritative, detach, deps.user)
  const current = (requireOwnership = true): boolean => {
    if (closed) return false
    try {
      const config = trust.current()
      if (config !== confirmed) return false
      return acquired && (!requireOwnership || registration.owns(agent))
    } catch { return false }
  }
  const acquire = (config: GuardConfig): void => {
    detach()
    const token = ++epoch
    confirmed = config
    const binding: GuardBinding = Object.freeze({
      context: config.context, snapshot: config.snapshot, key: READ_KEY, service: SERVICE, web: WEB_KEYS,
      current: () => token === epoch && acquired && current(false),
    })
    let resolved = false
    acquired = true
    try {
      registration.attach(agent, requested => {
        if (requested !== agent || token !== epoch || confirmed !== config) throw new Error('guard binding request is stale')
        resolved = true
        return binding
      })
      if (!resolved || token !== epoch || !acquired || confirmed !== config) {
        throw new Error('guard registration did not bind the composed scope')
      }
    } catch (error) {
      if (epoch === token) {
        epoch += 1
        acquired = false
        confirmed = undefined
        try { registration.revoke(agent) } catch {}
      }
      throw error
    }
  }
  const settle = (): void => {
    const config = trust.current()
    if (confirmed !== config || !acquired || !registration.owns(agent)) acquire(config)
  }
  const abort = (): void => {
    try { trust.cancel() } catch {}
    try { detach() } catch {}
  }
  const begin = (): Challenge | undefined => {
    if (closed) throw new Error('guard activation is closed')
    try {
      const challenge = trust.begin()
      if (challenge !== undefined) {
        detach()
        return challenge
      }
      settle()
      return undefined
    } catch (error) { abort(); throw error }
  }
  const accept = (challenge: Challenge): void => {
    if (closed) throw new Error('guard activation is closed')
    try { trust.confirm(challenge); settle() } catch (error) { abort(); throw error }
  }
  const cancel = (): void => {
    if (closed) return
    try { trust.cancel() } finally { detach() }
  }
  const close = (): void => {
    if (closed) return
    closed = true
    try { trust.close() } finally { detach() }
  }
  const ready = async () => {
    const token = epoch
    try {
      await registration.ready?.(agent)
      if (epoch !== token || !current()) throw new Error('guard binding unavailable')
    } catch (error) {
      if (token === epoch) detach()
      throw error
    }
  }
  return Object.freeze({ begin, accept, cancel, close, reload: begin, ready, current: () => current(true) })
}

export function createGuardActivation(
  host: Host, agent: Agent, registration: ManagedRegistration, deps: GuardActivationDeps,
): GuardActivation {
  return makeEntry(host, agent, registration, deps, createGenerationAllocator())
}
function managedRegistration(value: Registration): ManagedRegistration {
  const candidate: unknown = value
  if (!record(candidate) || typeof candidate.id !== 'string' || !candidate.id ||
      ['setup', 'attach', 'revoke', 'owns', 'dispose'].some(key => typeof candidate[key] !== 'function')) {
    throw new Error('registration does not implement the managed guard interface')
  }
  return candidate as unknown as ManagedRegistration
}

export async function activateGuard(host: Host, deps: GuardActivationDeps, existing?: Registration): Promise<GuardHostActivation> {
  const raw = existing ?? await registerPreset(host, 'guard', authorizeWeb, deps.programs)
  let registration: ManagedRegistration
  try { registration = managedRegistration(raw) } catch (error) { try { await raw.dispose() } catch {}; throw error }
  const entries = new Map<string, Entry>(), releases: Release[] = []
  const nextGeneration = createGenerationAllocator()
  let open = true, closing: Promise<void> | undefined
  const retire = (sessionId: string): void => {
    const entry = entries.get(sessionId)
    if (!entry) return
    entries.delete(sessionId)
    entry.activation.close()
  }
  const ensure = (sessionId: string): GuardActivation => {
    if (typeof sessionId !== 'string' || !sessionId) throw new Error('guard session id is invalid')
    const agent = host.agents.get(sessionId)
    if (!agent || agent.session.id !== sessionId) throw new Error('guard session is not registered by the host')
    const existingEntry = entries.get(sessionId)
    let matches = false
    try { matches = presetMatches(host, agent, registration.id) } catch { matches = false }
    if (existingEntry?.agent === agent && matches) return existingEntry.activation
    if (existingEntry) retire(sessionId)
    if (!matches) throw new Error('guard preset is not composed for this session')
    const activation = makeEntry(host, agent, registration, deps, nextGeneration)
    entries.set(sessionId, Object.freeze({ agent, activation }))
    return activation
  }
  function checkWorkspace(id: string) {
    const selected = ensure(id)
    const root = entries.get(id)?.agent.session.header.cwd
    for (const { activation, agent } of entries.values()) {
      if (activation !== selected && agent.session.header.cwd === root) activation.current()
    }
    return selected
  }
  const node = (sessionId: string): Entry => {
    if (typeof sessionId !== 'string' || !sessionId) throw new Error('guard session id is invalid')
    const agent = host.agents.get(sessionId), entry = entries.get(sessionId)
    if (!agent || !entry || entry.agent !== agent) throw new Error('guard session is not an active selection')
    return entry
  }
  const requireOpen = (): void => { if (!open) throw new Error('guard activation is closed') }
  const close = (): Promise<void> => {
    if (closing) return closing
    open = false
    closing = (async () => {
      const errors: unknown[] = []
      for (const sessionId of [...entries.keys()]) { try { retire(sessionId) } catch (error) { errors.push(error) } }
      for (const release of releases.splice(0).reverse()) { try { await release() } catch (error) { errors.push(error) } }
      try { await registration.dispose() } catch (error) { errors.push(error) }
      if (errors.length > 0) throw errors[0]
    })()
    return closing
  }
  try {
    releases.push(host.on('agent-preset/selected', (sessionId: string, selection?: unknown) => {
      if (!open || typeof sessionId !== 'string' || !sessionId) return
      if (selection !== registration.id) { retire(sessionId); return }
      const entry = entries.get(sessionId), agent = host.agents.get(sessionId)
      if (entry && (!agent || entry.agent !== agent)) retire(sessionId)
    }))
    releases.push(host.on('dispose', () => close()))
  } catch (error) {
    await close().catch(() => undefined)
    throw error
  }
  return Object.freeze({
    id: registration.id, setup: registration.setup, attach: registration.attach, revoke: registration.revoke,
    dispose: close,
    async ready(agent: Agent) {
      requireOpen()
      const entry = entries.get(agent.session.id)
      if (!entry) return registration.ready?.(agent)
      if (entry.agent !== agent) throw new Error('guard agent changed')
      return entry.activation.ready()
    },
    owns(agent: Agent): boolean {
      if (!open) return false
      try {
        const entry = entries.get(agent.session.id)
        return entry?.agent === agent ? entry.activation.current() : registration.owns(agent)
      } catch { return false }
    },
    begin(sessionId: string) { requireOpen(); return checkWorkspace(sessionId).begin() },
    accept(sessionId: string, challenge: Challenge) { requireOpen(); node(sessionId).activation.accept(challenge) },
    cancel(sessionId: string) { requireOpen(); node(sessionId).activation.cancel() },
    reload(sessionId: string) { requireOpen(); return checkWorkspace(sessionId).reload() },
    close,
  })
}

export const inject = ['loader', 'fs', 'agentPresets', 'agents', 'tools', 'workspaceRegistry', 'webServer', 'deviceHub', 'web']
type Lifecycle = { on(event: 'dispose', release: () => unknown): unknown }
const active = new WeakMap<Lifecycle, symbol>()

export function registerManaged(ctx: Host) {
  return registerPreset(ctx, 'guard')
}

// DSH can install tar entries as hard links. Use a content-addressed,
// single-link copy inside the same private home that holds guard trust.
// Neither an existing public cache nor an overwrite can supply the launcher.
export function preparePrograms(home: string, bundle?: Parameters<typeof installedPrograms>[1]) {
  function prepare(source: URL, sha256: string): string {
    const dir = lstatSync(home)
    const uid = process.geteuid?.()
    if (uid === undefined || !dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o077) ||
        realpathSync(home) !== home) throw new Error('private DSH home required')
    const asset = lstatSync(source)
    if (!asset.isFile() || asset.size > 16 * 1024 * 1024 || !/^[0-9a-f]{64}$/.test(sha256)) {
      throw new Error('invalid sandbox launcher asset')
    }
    const bytes = readFileSync(source)
    const matches = (data: Buffer) => createHash('sha256').update(data).digest('hex') === sha256
    if (!matches(bytes)) throw new Error('sandbox launcher asset mismatch')
    const target = resolve(home, '.dsh-guard-launcher-' + sha256)
    try { writeFileSync(target, bytes, { flag: 'wx', mode: 0o500 }) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const file = lstatSync(target)
    if (!file.isFile() || file.uid !== uid || file.nlink !== 1 || (file.mode & 0o7777) !== 0o500 ||
        file.size !== bytes.length || !matches(readFileSync(target))) throw new Error('private launcher unavailable')
    return target
  }
  return installedPrograms({ canonical: path => realpathSync(path), prepare }, bundle)
}

export function apply(ctx: Lifecycle) {
  if (active.has(ctx)) throw new Error('plugin already active on this context')
  const incarnation = Symbol()
  active.set(ctx, incarnation)
  let activation: GuardHostActivation | undefined
  const release = () => {
    if (active.get(ctx) === incarnation) active.delete(ctx)
    return activation?.close()
  }
  try {
    if (!('effect' in ctx)) { ctx.on('dispose', release); return }
    if (typeof ctx.effect !== 'function') throw new Error('lifecycle effect unavailable')
    ctx.effect(() => release)
  } catch (error) { release(); throw error }
  return start(ctx as unknown as Host).catch(async error => {
    await release()
    throw error
  })
  async function start(host: Host) {
    const { resolveDshHome } = await import('@deepseek-ai/dsh-home-paths')
    if (active.get(ctx) !== incarnation) return
    const home = resolveDshHome()
    const uid = process.geteuid?.()
    if (typeof home !== 'string' || !home || uid === undefined || !host.workspaceRegistry) {
      throw new Error('DSH Home, user or workspace registry unavailable')
    }
    const registry = host.workspaceRegistry
    const programs = await preparePrograms(home)
    if (active.get(ctx) !== incarnation) return
    activation = await activateGuard(host, { ...(programs ? { programs } : {}), home, user: String(uid), hostId: randomUUID(), workspaces: () => registry.list() })
    if (active.get(ctx) !== incarnation) { await activation.close(); return }
    registerGuardRoutes(host as unknown as GuardWebHost, activation)
  }
}

export function guardClient(load: (id: string) => unknown): {
  inject: ['slots']; apply: (ctx: { slots: { inject: (name: string, register: () => unknown) => void; register: (
    options: { name: string; id: string; order: number }, component: (props: { sessionId?: string }) => unknown,
  ) => unknown } }) => void
} {
  type StatusState = 'hidden' | 'paused' | 'trusted' | 'needs-review' | 'changed'
  type StatusReply = { state: StatusState; id: string }
  type ActivePreview = { id: string; outcome: 'preview'; challenge: string; digest?: string | undefined; previous?: string | undefined; preview?: string | undefined; expires?: number | undefined; action: 'enable' | 'reload' }
  type PreviewReply = ActivePreview | { id: string; outcome: 'trusted' | 'unavailable' }
  type CommitOutcome = 'enabled' | 'reloaded' | 'cancelled' | 'changed' | 'expired' | 'invalid'
  type ReactApi = { createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) => unknown; useEffect: (effect: () => void | (() => void), deps: readonly unknown[]) => void; useState: <T>(initial: T | (() => T)) => [T, (next: T | ((prev: T) => T)) => void]; useRef: <T>(initial: T) => { current: T } }
  const { createElement: h, useEffect, useRef, useState } = load('react') as ReactApi
  const POLICY_PATH = '.dsh-guard/policy.yaml'
  const POLICY_TEMPLATE = [
    'version: 1',
    'tools:',
    '  read:',
    '    read:',
    '      allow: [src]',
    '      default: deny',
  ].join('\n')
  let sequence = 0
  function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
  function parseStatus(value: unknown, id: string): StatusReply | null {
    if (!isRecord(value) || value.id !== id) return null
    const state = value.state
    return state === 'hidden' || state === 'paused' || state === 'trusted' || state === 'needs-review' || state === 'changed' ? { state, id } : null
  }
  function parsePreview(value: unknown, id: string): PreviewReply | null {
    if (!isRecord(value) || value.id !== id) return null
    const outcome = value.outcome
    if (outcome === 'trusted' || outcome === 'unavailable') return { id, outcome }
    if (outcome !== 'preview') return null
    const challenge = value.challenge
    if (typeof challenge !== 'string' || !challenge) return null
    const rawAction = value.action
    if (rawAction !== undefined && rawAction !== 'enable' && rawAction !== 'reload') return null
    const previous = typeof value.previous === 'string' && value.previous ? value.previous : undefined
    const action: 'enable' | 'reload' = rawAction === 'enable' || rawAction === 'reload' ? rawAction : previous ? 'reload' : 'enable'
    return { id, outcome, challenge, previous, action, digest: typeof value.digest === 'string' && value.digest ? value.digest : undefined,
      preview: typeof value.preview === 'string' ? value.preview : undefined, expires: typeof value.expires === 'number' && Number.isFinite(value.expires) ? value.expires : undefined }
  }
  function parseCommit(value: unknown): CommitOutcome | null {
    const outcome = isRecord(value) ? value.outcome : undefined
    return outcome === 'enabled' || outcome === 'reloaded' || outcome === 'cancelled' || outcome === 'changed' || outcome === 'expired' || outcome === 'invalid' ? outcome : null
  }
  async function request(path: string, fields: [string, string][], signal: AbortSignal): Promise<unknown> {
    const body = new URLSearchParams(); for (const [name, value] of fields) body.append(name, value)
    const response = await fetch(path, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal })
    if (!response.ok) throw new Error('request failed'); return response.json()
  }
  const border = '1px solid rgba(127,127,127,.28)', mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
  const box = { font: 'inherit', fontSize: '12px', lineHeight: 1.45, color: 'inherit', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box' }
  const css = {
    section: { ...box, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 8px', padding: '6px 8px', border, borderRadius: '6px', background: 'transparent' },
    title: { fontWeight: 500, minWidth: 0 }, muted: { opacity: 0.68, minWidth: 0, overflowWrap: 'anywhere' },
    button: { ...box, minHeight: '26px', padding: '3px 8px', color: 'inherit', background: 'transparent', border, borderRadius: '5px', cursor: 'pointer', outlineOffset: '2px' },
    notice: { ...box, flex: '1 0 100%', opacity: 0.8, overflowWrap: 'anywhere' },
    panel: { ...box, flex: '1 0 100%', display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 },
    pre: { ...box, margin: 0, padding: '8px', maxHeight: 'min(42vh, 20rem)', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', fontFamily: mono, fontSize: '11.5px', lineHeight: 1.5, border, borderRadius: '5px', background: 'transparent' },
    mono: { ...box, fontFamily: mono, fontSize: '11px', opacity: 0.68, overflowWrap: 'anywhere' },
    guide: { ...box, flex: '1 0 100%', display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, padding: '8px', border, borderRadius: '5px', overflowWrap: 'anywhere' },
    guideTitle: { ...box, fontWeight: 500, minWidth: 0 },
    guideText: { ...box, margin: 0, opacity: 0.82, lineHeight: 1.5, overflowWrap: 'anywhere' },
    guidePath: { ...box, fontFamily: mono, fontSize: '11.5px', padding: '0 3px', border, borderRadius: '3px' },
    templateNote: { ...box, opacity: 0.68, overflowWrap: 'anywhere' },
    actions: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }, hidden: { display: 'none' },
  }
  function Panel({ sessionId }: { sessionId?: string }): unknown {
    const id = typeof sessionId === 'string' ? sessionId : ''
    const zh = String(document.documentElement.lang || navigator.language || '').trim().toLowerCase().startsWith('zh')
    const t = zh ? {
      title: '会话权限', review: '查看权限', change: '更改权限', reviewing: '正在查看…', confirming: '正在确认…', confirm: '确认启用', reload: '重新加载更改', cancel: '取消',
      frame: '权限确认结果', preview: '权限更改预览', paused: '已暂停', trusted: '已信任', needs: '待确认', changed: '已更改', digest: 'SHA-256 ', previous: '此前 SHA-256 ',
      trustedNote: '当前权限已受信任。', unavailable: '权限暂不可用。请检查 .dsh-guard/policy.yaml 后重试。', loadError: '无法加载权限。请检查 .dsh-guard/policy.yaml 后重新查看。', commitError: '无法确认，请重新查看。',
      enabled: '已启用', reloaded: '已重新加载', cancelled: '已取消', cChanged: '已更改', expired: '已过期', invalid: '已失效',
      setupTitle: '检查会话权限配置', setupIntro: '请检查工作区中的权限文件 ', setupIntroAfter: '。再次确认权限前，会话保持暂停。',
      setupHow: '请在受限会话之外手动创建或修正该文件，例如使用外部编辑器、终端，或让不受限的会话协助准备。本页会自动刷新。',
      templateNote: '下例仅允许读取 src 目录。', templateLabel: '最小权限模板',
    } : {
      title: 'Session permissions', review: 'Review permissions', change: 'Change permissions', reviewing: 'Reviewing…', confirming: 'Confirming…', confirm: 'Confirm enable', reload: 'Reload changes', cancel: 'Cancel',
      frame: 'Permission confirmation result', preview: 'Permission change preview', paused: 'Paused', trusted: 'Trusted', needs: 'Needs review', changed: 'Changed', digest: 'SHA-256 ', previous: 'Previous SHA-256 ',
      trustedNote: 'The current permissions are trusted.', unavailable: 'Permissions are unavailable. Check .dsh-guard/policy.yaml and try again.', loadError: 'Could not load permissions. Check .dsh-guard/policy.yaml and review again.', commitError: 'Could not confirm. Review again.',
      enabled: 'enabled', reloaded: 'reloaded', cancelled: 'cancelled', cChanged: 'changed', expired: 'expired', invalid: 'invalid',
      setupTitle: 'Check session permissions', setupIntro: 'Check the workspace policy at ', setupIntroAfter: '. The session stays paused until permissions can be verified.',
      setupHow: 'Edit the file outside this session. Use a text editor or an unrestricted session. This page checks for changes automatically.',
      templateNote: 'This example allows reads under src only.', templateLabel: 'Minimal policy template',
    }
    const [status, setStatus] = useState<StatusReply | null>(null), [preview, setPreview] = useState<ActivePreview | null>(null)
    const [notice, setNotice] = useState<string | null>(null), [reviewing, setReviewing] = useState(false), [submitting, setSubmitting] = useState(false)
    const [frameName] = useState<string>(() => 'dsh-guard-result-' + (++sequence))
    const frameRef = useRef<HTMLIFrameElement | null>(null), pending = useRef<{ id: string; frame: HTMLIFrameElement } | null>(null)
    const previewAbort = useRef<AbortController | null>(null), lastState = useRef<StatusState | null>(null)
    const clearPreview = (): void => { previewAbort.current?.abort(); previewAbort.current = null; setPreview(null); setReviewing(false) }
    const stateText: Record<StatusState, string> = { hidden: '', paused: t.paused, trusted: t.trusted, 'needs-review': t.needs, changed: t.changed }
    const commitText: Record<CommitOutcome, string> = { enabled: t.enabled, reloaded: t.reloaded, cancelled: t.cancelled, changed: t.cChanged, expired: t.expired, invalid: t.invalid }
    useEffect(() => {
      clearPreview(); pending.current = null; lastState.current = null; setStatus(null); setNotice(null); setSubmitting(false)
      if (!id) return
      let alive = true, timer: ReturnType<typeof setTimeout> | undefined; const controller = new AbortController()
      async function poll(): Promise<void> {
        let verified = false
        try {
          const value = await request('/dsh-session-guard/status', [['id', id]], controller.signal)
          const next = alive ? parseStatus(value, id) : null
          if (next) { verified = true; if (lastState.current !== null && lastState.current !== next.state) clearPreview(); lastState.current = next.state; setStatus(next) }
        } catch {}
        if (!alive) return
        if (!verified) { lastState.current = null; clearPreview(); setStatus(null) }
        timer = setTimeout(poll, 1500)
      }
      void poll()
      return () => { alive = false; controller.abort(); if (timer !== undefined) clearTimeout(timer); previewAbort.current?.abort(); previewAbort.current = null; pending.current = null }
    }, [id])
    async function review(): Promise<void> {
      if (!id || !status || status.id !== id || reviewing || submitting) return
      previewAbort.current?.abort(); const controller = new AbortController(); previewAbort.current = controller; setReviewing(true); setNotice(null); setPreview(null)
      try {
        const next = parsePreview(await request('/dsh-session-guard/preview', [['id', id]], controller.signal), id)
        if (previewAbort.current !== controller || controller.signal.aborted) return
        if (!next) throw new Error('invalid')
        if (next.outcome === 'preview') setPreview(next); else setNotice(next.outcome === 'trusted' ? t.trustedNote : t.unavailable)
      } catch { if (previewAbort.current === controller && !controller.signal.aborted) { setPreview(null); setNotice(t.loadError) } }
      finally { if (previewAbort.current === controller) { previewAbort.current = null; setReviewing(false) } }
    }
    function submit(event: unknown, action: 'enable' | 'reload' | 'cancel'): void {
      const native = isRecord(event) && isRecord(event.nativeEvent) ? event.nativeEvent : undefined
      const userActivation = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation
      if (!isRecord(event) || (event.isTrusted !== true && native?.isTrusted !== true) || window.top !== window || userActivation?.isActive !== true) return
      if (!preview || preview.id !== id || submitting || (action !== 'cancel' && action !== preview.action)) return
      const frame = frameRef.current; if (!frame || !document.body) return
      pending.current = { id, frame }; setSubmitting(true); setNotice(null); setPreview(null)
      const form = document.createElement('form'); form.method = 'POST'; form.target = frameName; form.action = '/dsh-session-guard/commit'
      const fields: [string, string][] = [['id', id], ['challenge', preview.challenge], ['action', action]]
      for (const [name, value] of fields) { const input = document.createElement('input'); input.type = 'hidden'; input.name = name; input.value = value; form.append(input) }
      try { document.body.append(form); form.submit() } catch { pending.current = null; setSubmitting(false); setNotice(t.commitError) } finally { form.remove() }
    }
    function onFrameLoad(): void {
      const ticket = pending.current; if (!ticket || ticket.id !== id) return
      pending.current = null
      let outcome: CommitOutcome | null = null
      try { const text = (ticket.frame.contentDocument?.body?.textContent ?? '').trim(); if (text) outcome = parseCommit(JSON.parse(text)) } catch {}
      setSubmitting(false); setNotice(outcome ? commitText[outcome] : t.commitError)
    }
    if (!id) return null
    const shownStatus = status && status.id === id ? status : null
    const visible = shownStatus !== null && shownStatus.state !== 'hidden'
    const activePreview = preview && preview.id === id ? preview : null
    const showSetup = visible && shownStatus?.state === 'paused'
    const isReload = activePreview?.action === 'reload', message = submitting ? t.confirming : notice
    const button = (label: string, onClick: (event: unknown) => void, disabled = false): unknown =>
      h('button', { type: 'button', disabled, onClick, style: disabled ? { ...css.button, opacity: 0.55, cursor: 'default' } : css.button }, label)
    return h('section', { hidden: !visible, 'aria-label': t.title, 'aria-busy': reviewing || submitting, style: visible ? css.section : css.hidden },
      h('iframe', { ref: (node: HTMLIFrameElement | null) => { frameRef.current = node }, name: frameName, title: t.frame, hidden: true, tabIndex: -1, style: css.hidden, onLoad: onFrameLoad }),
      visible ? h('span', { style: css.title }, t.title) : null,
      visible && shownStatus ? h('span', { style: css.muted }, stateText[shownStatus.state]) : null,
      visible ? button(reviewing ? t.reviewing : shownStatus?.state === 'trusted' ? t.change : t.review, () => { void review() }, reviewing || submitting) : null,
      visible && message ? h('div', { role: 'status', 'aria-live': 'polite', style: css.notice }, message) : null,
      showSetup ? h('div', { role: 'note', 'aria-label': t.setupTitle, style: css.guide },
        h('div', { style: css.guideTitle }, t.setupTitle),
        h('div', { style: css.guideText }, t.setupIntro, h('code', { style: css.guidePath }, POLICY_PATH), t.setupIntroAfter),
        h('div', { style: css.guideText }, t.setupHow),
        h('div', { style: css.templateNote }, t.templateNote),
        h('pre', { style: css.pre, tabIndex: 0, 'aria-label': t.templateLabel }, h('code', null, POLICY_TEMPLATE)),
      ) : null,
      visible && activePreview ? h('div', { style: css.panel },
        activePreview.preview ? h('pre', { style: css.pre, tabIndex: 0, 'aria-label': t.preview }, activePreview.preview) : null,
        activePreview.digest ? h('div', { style: css.mono }, t.digest + activePreview.digest) : null,
        isReload && activePreview.previous ? h('div', { style: css.mono }, t.previous + activePreview.previous) : null,
        h('div', { style: css.actions }, button(isReload ? t.reload : t.confirm, event => submit(event, isReload ? 'reload' : 'enable'), submitting), button(t.cancel, event => submit(event, 'cancel'), submitting)),
      ) : null,
    )
  }
  return { inject: ['slots'], apply(ctx) {
    const name = 'conversation.input.dock'
    ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'session-guard', order: 10 }, ({ sessionId }) => h(Panel, { sessionId, key: sessionId ?? '' })))
  } }
}

type GuardRoutePeer = { principal?: { kind?: string }; interactions?: string; signal?: { aborted?: boolean } }
type GuardRouteRequest = { method?: string; headers: Readonly<Record<string, string | string[] | undefined>>; [Symbol.asyncIterator](): AsyncIterator<string | Uint8Array> }
type GuardRouteResponse = { readonly destroyed?: boolean; writeHead(status: number, headers: Record<string, string>): unknown; end(body?: string): unknown }
type GuardRouteAgent = Parameters<GuardHostActivation['owns']>[0]
type GuardRouteWorkspace = Readonly<{ path?: string; sessionIds?: readonly unknown[] }>
type GuardWebHost = {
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
type GuardRouteKind = 'status' | 'preview' | 'commit'
type GuardRouteBinding = Readonly<{ agent: GuardRouteAgent; root: string }>
type GuardRoutePending = Readonly<{ peer: GuardRoutePeer; page: symbol; agent: GuardRouteAgent; root: string; challenge: GuardRouteChallenge; action: GuardRouteAction }>
type GuardRouteRecord = { agent: GuardRouteAgent; root: string; everTrusted: boolean; digest: string | undefined; observation: GuardRouteObservation | undefined }
type GuardRoutePatch = { everTrusted?: boolean; digest?: string | undefined; observation?: GuardRouteObservation | undefined }
type GuardRouteHandler = (form: URLSearchParams, id: string, peer: GuardRoutePeer, res: GuardRouteResponse) => void

export function registerGuardRoutes(host: GuardWebHost, activation: GuardHostActivation): void {
  const limit = 256
  const pending = new Map<string, GuardRoutePending>()
  const records = new Map<string, GuardRouteRecord>()
  let pages = new WeakMap<GuardRoutePeer, symbol>()
  const attempt = <T>(action: () => T, fallback: T): T => { try { return action() } catch { return fallback } }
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
  const statusFor = async (id: string, live: GuardRouteBinding): Promise<GuardRouteState> => {
    sync(id, live)
    const prior = records.get(id)
    if (attempt(() => activation.owns(live.agent), false)) {
      try { await activation.ready?.(live.agent) } catch { return 'paused' }
      pending.delete(id); remember(id, live, { everTrusted: true, observation: undefined }); return 'trusted'
    }
    if (prior?.observation === 'needs-review' || prior?.observation === 'changed') return prior.observation
    const ticket = pending.get(id)
    if (ticket) {
      const state = ticket.action === 'reload' ? 'changed' : 'needs-review'
      remember(id, live, { everTrusted: ticket.action === 'reload' ? true : prior?.everTrusted ?? false, observation: state })
      return state
    }
    let challenge: GuardRouteChallenge | undefined
    try { challenge = activation.begin(id) } catch { pending.delete(id); remember(id, live, { observation: 'paused' }); return 'paused' }
    if (challenge === undefined) {
      try { await activation.ready?.(live.agent) } catch { return 'paused' }
      remember(id, live, { everTrusted: true, observation: undefined })
      return 'trusted'
    }
    const state: GuardRouteObservation = prior?.everTrusted === true ? 'changed' : 'needs-review'
    remember(id, live, { observation: state }); return state
  }
  const previewFor = async (id: string, live: GuardRouteBinding, peer: GuardRoutePeer, res: GuardRouteResponse): Promise<void> => {
    sync(id, live)
    const prior = records.get(id)
    const active = prior?.everTrusted === true && attempt(() => activation.owns(live.agent), false)
    let challenge: GuardRouteChallenge | undefined
    try { challenge = prior?.everTrusted === true ? activation.reload(id) : activation.begin(id) } catch {
      pending.delete(id); remember(id, live, { observation: 'paused' }); return send(res, 200, { id, outcome: 'unavailable' })
    }
    if (challenge === undefined) {
      try { await activation.ready?.(live.agent) } catch { return send(res, 200, { id, outcome: 'unavailable' }) }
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
      const message = error instanceof Error ? error.message : String(error)
      const outcome = /changed/.test(message) ? 'changed' : /expired/.test(message) ? 'expired' : 'invalid'
      remember(id, live, { observation }); return send(res, 200, { outcome })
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
        return send(res, 200, { state: await statusFor(id, live), id })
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
