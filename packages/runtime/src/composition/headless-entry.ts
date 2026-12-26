import type { Agent, Host } from '@dsh-agent-team/dsh-adapter'
import type { DiagnosticReport } from '@dsh-agent-team/contracts'
import { isRecord, type TeamRuntime } from './config.ts'
import type { StageRelease } from './readiness.ts'
import type { TeamSpace } from './team-space.ts'
import { teamCommandSummary, teamCommands, type TeamOwnerAction } from './team-commands.ts'

type ToolExecutor = (args: unknown, context: { signal?: AbortSignal; agent?: Agent }) => Promise<unknown>
type ToolService = { register?: (tool: object) => unknown }
type SessionView = {
  readonly readEvents?: () => Promise<readonly unknown[]>
}
type AgentView = Agent & {
  readonly whenIdle?: () => Promise<void>
  readonly followup?: (message: unknown) => void
  readonly session: Agent['session'] & SessionView
}
type ActionDocument = Readonly<{ name: string; fields: readonly string[]; optional: readonly string[] }>

const OWNER_TOOL = 'team_owner'

function service(host: Host, name: string): unknown {
  const read = Reflect.get(host, 'get')
  if (typeof read === 'function') {
    try {
      return Reflect.apply(read, host, [name])
    } catch {
      return undefined
    }
  }
  try {
    return Reflect.get(host, name)
  } catch {
    return undefined
  }
}

// The browser owner path requires a webServer (and deviceHub for presence).
// Only the shipped no-Web headless profile may grant owner-equivalent actions
// to a normal session. Web and SDK profiles never see this tool.
function isHeadlessOwnerHost(host: Host): boolean {
  const profile = service(host, 'profileContext')
  if (!isRecord(profile) || profile.name !== 'headless') return false
  return service(host, 'webServer') === undefined && service(host, 'deviceHub') === undefined
}

type WorkspaceService = { create?: (path: string) => Promise<unknown> }

async function addWorkspace(host: Host, path: string): Promise<{ path: string }> {
  const registry = service(host, 'workspaceRegistry')
  if (!isRecord(registry) || typeof (registry as WorkspaceService).create !== 'function') {
    throw new Error('Team workspace registry unavailable')
  }
  const created: unknown = await (registry as WorkspaceService).create!(path)
  const canonical = isRecord(created) && typeof created.path === 'string' ? created.path : path
  return { path: canonical }
}

function isTeamAgent(host: Host, runtime: TeamRuntime, agent: Agent): boolean {
  const id = runtime.registration.id
  try {
    if (agent.session.header.agentPreset === id) return true
  } catch {
    return true
  }
  try {
    if (host.agentPresets.presetForSession(agent.session) === id) return true
  } catch {
    // Fall back to the explicit header result already checked above.
  }
  return false
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.includes('\0')) {
    throw new Error('invalid Team ' + field)
  }
  return value
}

function fields(data: Record<string, unknown>, required: readonly string[], optional: readonly string[]): void {
  for (const key of Object.keys(data)) {
    if (!required.includes(key) && !optional.includes(key)) throw new Error('unsupported Team owner field: ' + key)
  }
  for (const key of required) {
    if (!Object.hasOwn(data, key)) throw new Error('missing Team owner field: ' + key)
  }
}

function actionDocument(action: TeamOwnerAction): ActionDocument {
  return { name: action.name, fields: action.fields, optional: action.optional }
}

function describe(actions: readonly ActionDocument[]): string {
  return actions.map(action => {
    if (action.fields.length === 0 && action.optional.length === 0) return action.name + '()'
    const required = action.fields.join(', ')
    const optional = action.optional.length === 0 ? '' : (required.length === 0 ? 'optional: ' : '; optional: ') + action.optional.join(', ')
    return action.name + '(' + required + optional + ')'
  }).join(', ')
}

function assistantText(events: readonly unknown[]): string {
  let reply = ''
  for (const event of events) {
    if (!isRecord(event) || event.type !== 'assistant/message') continue
    const data = event.data
    const message = isRecord(data) && isRecord(data.message) ? data.message : undefined
    const content = message && Array.isArray(message.content) ? message.content : []
    const parts = content.flatMap(block => isRecord(block) && block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])
    if (parts.length > 0) reply = parts.join('')
  }
  return reply
}

async function withAbort<T>(task: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return task
  if (signal.aborted) throw new Error('Team operation cancelled')
  let onAbort: (() => void) | undefined
  const stopped = new Promise<never>((_, reject) => {
    onAbort = () => { reject(new Error('Team operation cancelled')) }
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([task, stopped])
  } finally {
    if (onAbort !== undefined) signal.removeEventListener('abort', onAbort)
  }
}

async function postUser(agent: AgentView, prompt: string, current: () => boolean): Promise<void> {
  const llm: unknown = await import('@deepseek-ai/dsh-llm')
  if (!isRecord(llm) || typeof llm.createUserMessage !== 'function') throw new Error('Team session unavailable')
  const followup = agent.followup
  if (typeof followup !== 'function') throw new Error('Team session unavailable')
  if (!current()) throw new Error('Team operation cancelled')
  const message = Reflect.apply(llm.createUserMessage, llm, [{
    content: [{ type: 'text', text: prompt }],
    source: { kind: 'user' },
  }])
  if (!current()) throw new Error('Team operation cancelled')
  try {
    Reflect.apply(followup, agent, [message])
  } catch {
    throw new Error('Team session unavailable')
  }
}

async function idle(agent: AgentView, current: () => boolean, signal: AbortSignal | undefined): Promise<void> {
  if (typeof agent.whenIdle !== 'function') throw new Error('Team session cannot be awaited')
  try {
    await withAbort(Promise.resolve(Reflect.apply(agent.whenIdle, agent, [])), signal)
  } catch (error) {
    if (!current()) throw new Error('Team operation cancelled')
    throw error
  }
  if (!current()) throw new Error('Team operation cancelled')
}

async function readReply(agent: AgentView, current: () => boolean): Promise<string> {
  const read = agent.session.readEvents
  if (typeof read !== 'function') throw new Error('Team session unavailable')
  const events = await Reflect.apply(read, agent.session, [])
  if (!current()) throw new Error('Team operation cancelled')
  if (!Array.isArray(events)) throw new Error('Team session unavailable')
  return assistantText(events)
}

async function runDelivery(
  space: TeamSpace,
  action: 'deliver' | 'await',
  data: Record<string, unknown>,
  exec: { signal?: AbortSignal; agent?: Agent },
  runtime: TeamRuntime,
  host: Host,
  ready: () => boolean,
): Promise<unknown> {
  const workspace = text(data.workspace, 'workspace')
  const team = text(data.team, 'team')
  const member = data.member === undefined ? undefined : text(data.member, 'member')
  const wait = action === 'await' || data.wait === undefined ? true : data.wait
  if (typeof wait !== 'boolean') throw new Error('invalid Team wait flag')
  const prompt = action === 'deliver' ? text(data.prompt, 'prompt') : undefined
  const current = () => ready() && (exec.signal?.aborted !== true) &&
    exec.agent !== undefined && !isTeamAgent(host, runtime, exec.agent)
  if (!current()) throw new Error('Team owner unavailable for this session')
  const active = await space.open({ workspace, team }, current, member)
  const binding = active.channel.binding
  const target = { workspace, team, sessionId: binding.sessionId, role: binding.role, member: binding.member }
  if (!current()) throw new Error('Team operation cancelled')
  if (action === 'deliver' && prompt !== undefined) {
    await postUser(active.agent as AgentView, prompt, current)
    if (!wait) return { ...target, status: 'submitted' }
  }
  await idle(active.agent as AgentView, current, exec.signal)
  const reply = await readReply(active.agent as AgentView, current)
  return { ...target, status: 'idle', reply }
}

export async function registerHeadlessOwner(
  ctx: Host,
  host: Host,
  runtime: TeamRuntime,
  space: TeamSpace,
  inspect: (() => Promise<DiagnosticReport>) | undefined,
  ready: () => boolean,
  stage: StageRelease,
): Promise<void> {
  if (!isHeadlessOwnerHost(ctx)) return
  const toolsModule: unknown = await import('@deepseek-ai/dsh-tools')
  if (!isRecord(toolsModule) || typeof toolsModule.defineTool !== 'function') {
    throw new Error('Team owner tool unavailable')
  }
  const dispatch = teamCommands(space, inspect)
  const actions = teamCommandSummary(space, inspect).map(actionDocument)
  const ownerNames = new Set(actions.map(action => action.name))
  const extra: readonly ActionDocument[] = [
    { name: 'workspace-add', fields: ['path'], optional: [] },
    { name: 'deliver', fields: ['workspace', 'team', 'prompt'], optional: ['member', 'wait'] },
    { name: 'await', fields: ['workspace', 'team'], optional: ['member'] },
  ]
  const all = [...actions, ...extra]
  const description = [
    'Operate DSH Agent Team as its owner from a normal DSH session in the headless profile.',
    'This is the no-Web owner-equivalent entry: it has the same owner operations as the browser Team API and is installed only when there is no Web owner surface.',
    'Pass action plus a JSON object in data. Actions: ' + describe(all) + '.',
    'Use workspace-add(path) when the target directory is not yet listed by workspaces().',
    'Use deliver to send a user prompt to a Team Leader (or a named member); it waits for the target session to become idle and returns its latest assistant reply by default. Set wait=false to submit only, then call await when the result is needed.',
    'Existing owner actions include workspace/team reads, preview/create, member lifecycle, permission review/decisions and skill-library management. This tool is not available to Team members or in Web/SDK profiles.'
  ].join(' ')
  const execute: ToolExecutor = async (input, exec) => {
    if (!isRecord(input) || typeof input.action !== 'string' || !isRecord(input.data ?? {})) {
      throw new Error('invalid Team owner request')
    }
    const action = input.action
    const data = (input.data ?? {}) as Record<string, unknown>
    const current = () => ready() && (exec.signal?.aborted !== true) &&
      exec.agent !== undefined && !isTeamAgent(ctx, runtime, exec.agent)
    if (!current()) throw new Error('Team owner unavailable for this session')
    let result: unknown
    if (action === 'workspace-add') {
      fields(data, ['path'], [])
      result = await addWorkspace(ctx, text(data.path, 'path'))
    } else if (action === 'deliver' || action === 'await') {
      fields(data, extra.find(item => item.name === action)?.fields ?? [], extra.find(item => item.name === action)?.optional ?? [])
      result = await runDelivery(space, action, data, exec, runtime, ctx, ready)
    } else {
      if (!ownerNames.has(action)) throw new Error('unsupported Team owner action')
      result = await dispatch({ action, data }, current)
    }
    if (!current()) throw new Error('Team operation cancelled')
    return JSON.stringify(result ?? null)
  }
  const tool = Reflect.apply(toolsModule.defineTool, toolsModule, [{
    name: OWNER_TOOL,
    description,
    parameters: {
      action: { type: 'string', required: true, enum: all.map(item => item.name), description: 'Owner operation to perform.' },
      data: { type: 'json', description: 'JSON object with the fields required by the selected action; omit for actions with no fields.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: string) => [{ type: 'text', text: value }],
    },
    execute,
  }])
  const toolsService = ctx.tools as unknown as ToolService
  if (typeof toolsService.register !== 'function') throw new Error('Team owner tool unavailable')
  let release: unknown
  try {
    release = Reflect.apply(toolsService.register, toolsService, [tool])
  } catch {
    throw new Error('Team owner tool unavailable')
  }
  if (typeof release !== 'function') throw new Error('Team owner tool cannot be released')
  // The staged release is owned by the Team readiness controller, so a failed
  // start or a stopped Team never leaves an owner tool registered.
  stage(() => { Reflect.apply(release, undefined, []) })
}

export { isHeadlessOwnerHost }
