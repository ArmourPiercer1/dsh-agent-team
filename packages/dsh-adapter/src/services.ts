import type { Capability, Snapshot, Context, ToolKey } from '@dsh-agent-team/policy'
import type { ServiceEntry, Session, Services, TemporaryBridge } from '@dsh-agent-team/execution'

export type Product = 'guard'|'team'
export type WebName = 'web_search'|'web_fetch'
export type WebPolicy = (binding:Binding, name:WebName)=>boolean
export type HostScope = {
  effect: (start: () => () => void) => unknown
  on(event:string, callback:(...args:unknown[])=>unknown):unknown
  plugin?: (module: unknown, config?: unknown) => unknown
}
export type AgentInputMessage = Readonly<{
  id: string
  content: readonly unknown[]
  source?: Readonly<{ kind?: string }>
}>

export type AgentInbox = Readonly<{
  readonly nextTurn: readonly AgentInputMessage[]
  readonly nextStep: readonly AgentInputMessage[]
  remove(id: string): boolean
}>

export type Agent = Readonly<{
  id:string; ctx:HostScope
  session:{id:string; header:{cwd?:string; agentPreset?:string}}
  /** Host lifecycle state when exposed by the mounted DSH agent. */
  status?: 'idle' | 'running'
  /** Resolve when the mounted DSH agent next reaches quiescence. */
  whenIdle?(): Promise<void>
  /** Durable host/user steering inbox, when exposed by the mounted DSH agent. */
  inbox?: AgentInbox
}>
export type Execution = Readonly<{agent:Agent; name:string; host?:unknown; definition?:unknown; signal?:AbortSignal}>
export type WorkspaceRoot = Readonly<{ path:string; sessionIds:readonly string[] }>
export type WorkspaceRegistry = Readonly<{ list():readonly WorkspaceRoot[] }>
export type Host = {
  loader: {
    builtins: Record<string,unknown>
    import?: (name: string, getOuterStack?: (...args: unknown[]) => unknown) => Promise<unknown>
  }
  agentPresets: {
    register(definition:unknown):Promise<()=>void|Promise<void>>
    acquireScope(id:string):Promise<{key:object;[Symbol.asyncDispose]():Promise<void>}>
    mount(scope:HostScope,id:string):Promise<unknown>
    serviceFor(agent:Agent,key:string):unknown
    composedPreset(scope:HostScope):unknown
    presetForSession(session:Agent['session']):unknown
  }
  agents:{get(id:string):Agent|undefined}
  workspaceRegistry?: WorkspaceRegistry
  readonly questionsReady?: boolean
  fs:{
    resolve(path:string, options:{cwd:string;signal?:AbortSignal}):Promise<unknown>
    processPath(target:unknown):string
    stat(target:unknown, signal?:AbortSignal):Promise<unknown>
  }
  web?: {
    search(...args: unknown[]): unknown
    fetch(...args: unknown[]): unknown
    searchReady(...args: unknown[]): Promise<boolean>
    fetchReady(...args: unknown[]): Promise<boolean>
  }
  tools:{
    get(name:string, owner?:object):unknown
    getAll(owner?:object):readonly {name:string}[]
    guard(check:(exec:Execution)=>string|undefined):()=>void
  }
  on(event:'tools/execute', handler:(exec:Execution,next:()=>Promise<unknown>)=>Promise<unknown>):()=>void
  on(event:'agent-preset/selected',handler:(id:string)=>void):()=>void
  on(event:'dispose', handler:()=>void|Promise<void>):()=>void
}
// An externally supplied definition is admissible only for the agent and
// generation whose owner can still prove its registration.
export type ExternalTools = Readonly<{
  owns(agent: Agent, name: string, definition: object): boolean
  release(): Promise<void>
}>

// A blueprint-declared external tool. The key/service identify the policy
// capability for tools that use Team-managed fs or web services; none tools
// only participate in call admission and visibility.
export type DeclaredTool = Readonly<{
  name: string
  method: 'fs' | 'web' | 'none'
  effect: 'read' | 'write' | 'network' | 'no-persistent-effect'
  key?: ToolKey
  service?: string
}>

export type Binding = Readonly<{
  context:Context; snapshot:Snapshot; key:ToolKey; service:string
  declaredTools?: readonly DeclaredTool[]
  teamTools?: readonly object[]
  externalTools?: ExternalTools
  allowQuestions?: boolean
  skill?: boolean
  web?: Readonly<Partial<Record<WebName,ToolKey>>>
  current?: ()=>boolean
  // A policy can be prepared while the durable activation is still closed.
  admit?: () => boolean
}>
export type Registration = Readonly<{
  id:string
  setup(scope:HostScope,agent:Agent,resolve:(agent:Agent)=>Binding):Promise<void>
  attach(agent:Agent,resolve:(agent:Agent)=>Binding):void
  revoke(agent:Agent):void
  retire(agent:Agent):Promise<void>
  ready?(agent:Agent):Promise<void>
  owns(agent:Agent):boolean
  dispose():Promise<void>
}>

export type TerminalService = Readonly<{
  registerBackend(backend: { type: string; spawn(spec: unknown): Promise<unknown> }): () => void
  kill(owner: Agent, sessionId: string, reason: string): Promise<boolean>
}>
export type ProgramName = 'grep' | 'glob' | 'bash'
export type Program = Readonly<{
  capability: Capability
  path: string
  loader: string
  // The host names the packaged executable when it requests a search process.
  // That name may differ from the verified private path we execute.
  invokedAs?: string
}>
export type Installation = Readonly<{
  helper: string
  helperSha256: string
  grep?: Program
  glob?: Program
  bash?: Program
}>
// The build supplies this value only with the matching native launcher.
// Unbundled or unsupported hosts do not advertise these capabilities.
type Bundle = Readonly<{ helper: URL; sha256: string; resolveRg(): Promise<string> }>
declare const __DSH_LINUX_BUNDLE__: Bundle | undefined

type ProgramFiles = Readonly<{
  canonical(path: string): string
  prepare(source: URL, sha256: string): string
  prepareSearch(source: string): string
}>

// A narrow Linux x64 runtime profile. Only grant the named loader and libraries,
// including both the system alias and its canonical target. Never run a probe
// command during plugin activation or grant an entire system directory.
function runtimeFiles(files: ProgramFiles) {
  const bash = files.canonical('/usr/bin/bash')
  const loader = '/lib64/ld-linux-x86-64.so.2', target = files.canonical(loader)
  const loaderNames = [...new Set([loader, target])]
  const read = new Set([bash, ...loaderNames])
  for (const library of ['libc.so.6', 'libtinfo.so.6']) {
    const path = '/usr/lib/x86_64-linux-gnu/' + library
    read.add(path)
    read.add(files.canonical(path))
  }
  return { loader: target, loaderNames, bash, read: [...read].sort() }
}

function searchProgram(
  path: string,
  loader: string,
  loaderNames: readonly string[],
  name: 'grep' | 'glob',
  invokedAs?: string,
): Program {
  return {
    path, loader,
    ...(invokedAs !== undefined && invokedAs !== path ? { invokedAs } : {}),
    capability: {
      key: { source: 'native', owner: 'dsh.fs-search', name },
      service: 'search', executor: 'process', effects: ['read', 'execute'],
      runtime: { read: [path, ...loaderNames], write: [] },
    },
  }
}

export async function installedPrograms(
  assets: ProgramFiles,
  bundle = typeof __DSH_LINUX_BUNDLE__ === 'undefined' ? undefined : __DSH_LINUX_BUNDLE__,
): Promise<Installation | undefined> {
  if (!bundle || process.platform !== 'linux' || process.arch !== 'x64') return undefined
  const helper = assets.prepare(bundle.helper, bundle.sha256)
  const files = runtimeFiles(assets)
  const bash: Program = {
    path: files.bash, loader: files.loader,
    capability: {
      key: { source: 'native', owner: 'dsh.bash-persistent', name: 'bash' },
      service: 'pty', executor: 'terminal', effects: ['read', 'write', 'execute'],
      runtime: { read: files.read, write: [] },
    },
  }
  let grep: Program | undefined
  let glob: Program | undefined
  let rg: { canonical: string; invokedAs: string } | undefined
  try {
    const invokedAs = await bundle.resolveRg()
    const canonical = assets.canonical(invokedAs)
    if (canonical.endsWith('/@vscode/ripgrep-linux-x64/bin/rg')) rg = { canonical, invokedAs }
  } catch {
    // The host may omit fs-search. A configuration naming grep or glob then fails.
  }
  if (rg !== undefined) {
    // A package-managed ripgrep may be a hard link. The sandbox requires a
    // private single-link executable, so publish one inside DSH_HOME and use
    // its verified path for both search tools. Integrity failures must not be
    // confused with an absent search package.
    const search = assets.prepareSearch(rg.canonical)
    grep = searchProgram(search, files.loader, files.loaderNames, 'grep', rg.invokedAs)
    glob = searchProgram(search, files.loader, files.loaderNames, 'glob', rg.invokedAs)
  }
  return Object.freeze({
    helper, helperSha256: bundle.sha256, bash,
    ...(grep ? { grep } : {}), ...(glob ? { glob } : {}),
  })
}

export function programEntries(
  programs: Installation, names: readonly ProgramName[], binding: Binding,
  callbacks?: { output(data: string): void; onExit(code: number): void },
): ServiceEntry[] {
  const cwd = binding.context.workspace
  return names.map(name => {
    const program = programs[name]
    if (!program) throw new Error('managed program not installed')
    return {
      key: program.capability.key, resident: name === 'bash' && !!callbacks,
      runtime: {
        namespaceProvider: 'bwrap', helper: programs.helper, helperSha256: programs.helperSha256,
        cwd, program: program.path, executables: [program.path, program.loader],
        protectedRoots: binding.context.subject.product === 'guard' ? [cwd.replace(/\/$/, '') + '/.dsh-guard'] : [],
        maxOutputBytes: 1_048_576,
        ...(name === 'glob' ? { programLink: true as const } : {}),
        ...(name === 'bash' && callbacks ? { output: callbacks.output, onExit: callbacks.onExit } : {}),
      },
    }
  })
}

// A granted one-shot owns no resident process or terminal output channel.
export function temporaryShell(programs: Installation, binding: Binding, temporary: TemporaryBridge): Services {
  if (binding.context.subject.product !== 'team') throw new Error('Team approval required')
  const entry = programEntries(programs, ['bash'], binding)[0]
  if (!entry) throw new Error('terminal not installed')
  return { entries: [entry], temporary }
}

type OutputRead = Readonly<{ text: string; nextOffset: number; lossy: boolean; spillPath?: string }>
type OutputReader = Readonly<{ readFrom(fromByte: number): OutputRead }>
type Outcome = Readonly<{ exitCode: number | null; signal: NodeJS.Signals | null }>
type Handle = Readonly<{
  stdin: undefined
  stdout: undefined
  stderr: undefined
  control: undefined
  collected: Readonly<{ stdout: OutputReader; stderr: OutputReader }>
  done: Promise<Outcome>
  terminate(): void
  waitForExit(signal?: AbortSignal): Promise<boolean>
}>
type Parsed = Readonly<{ args: readonly string[]; signal: AbortSignal | undefined; stdoutMax: number }>
type Fields = Readonly<Record<string, unknown>>

const CALL_TTL_MS = 15_000
const MAX_TIMER_DELAY_MS = 2_147_483_647
const MAX_ARGS = 512
const MAX_ARG_BYTES = 8_192
const MAX_ARGS_BYTES = 65_536
const REGEXP_PREFIX = '--regexp='
const GLOB_PREFIX = '--glob='
const REFUSED = 'guarded native grep refused process execution outside its boundary'
const INVALID = 'guarded native grep received an unsupported subprocess request'
const UNCONFIRMED = 'guarded packaged ripgrep execution was not confirmed'
const FAILED = 'guarded packaged ripgrep did not complete cleanly'

function own(value: unknown): Fields | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  try {
    const out: Record<string, unknown> = Object.create(null)
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') return undefined
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !('value' in descriptor)) return undefined
      out[key] = descriptor.value
    }
    return out
  } catch {
    return undefined
  }
}

function exact(value: unknown, required: readonly string[], optional: readonly string[] = []): Fields | undefined {
  const fields = own(value)
  if (!fields) return undefined
  const keys = Object.keys(fields)
  return required.every(key => Object.hasOwn(fields, key)) &&
    keys.every(key => required.includes(key) || optional.includes(key)) ? fields : undefined
}

function list(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value)) return undefined
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, 'length')
    if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'number' ||
        !Number.isSafeInteger(descriptor.value) || descriptor.value < 0 || descriptor.value > MAX_ARGS + 1) return undefined
    const size = descriptor.value
    const out: unknown[] = []
    for (let index = 0; index < size; index += 1) {
      const entry = Object.getOwnPropertyDescriptor(value, String(index))
      if (!entry || !('value' in entry)) return undefined
      out.push(entry.value)
    }
    return Object.freeze(out)
  } catch {
    return undefined
  }
}

function invalid(): never {
  throw new Error(INVALID)
}

function boundedArg(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !value.includes('\0') &&
    Buffer.byteLength(value, 'utf8') <= MAX_ARG_BYTES
}

function signalOf(value: unknown): AbortSignal | undefined {
  try {
    if (!(value instanceof AbortSignal)) return undefined
    // Check the native brand without throwing the cancellation reason.
    Reflect.get(AbortSignal.prototype, 'aborted', value)
    return value
  } catch {
    return undefined
  }
}

function collectCap(value: unknown): number | undefined {
  const fields = exact(value, ['maxBytes'], ['spill'])
  const maxBytes = fields?.maxBytes
  if (!fields || fields.spill !== undefined || typeof maxBytes !== 'number' ||
      !Number.isSafeInteger(maxBytes) || maxBytes <= 0) return undefined
  return maxBytes
}

function globArguments(args: string[]): readonly string[] {
  // rc31 may add two directory pruning globs before the pattern and negated
  // VCS globs after it. Only a single search root can follow the separator.
  const controls = [...args]
  const first = controls.indexOf('--no-config')
  if (first >= 0 && (controls.indexOf('--') < 0 || first < controls.indexOf('--'))) controls.splice(first, 1)
  if (controls.shift() !== '--files') invalid()
  let filters = 0
  while (controls[0]?.startsWith(GLOB_PREFIX)) {
    if (!controls.shift()?.slice(GLOB_PREFIX.length).trim() || ++filters > 3) invalid()
  }
  if (!filters || controls.shift() !== '--sort=modified' || controls.shift() !== '--no-ignore' ||
      controls.shift() !== '--hidden') invalid()
  while (controls[0]?.startsWith('--glob=!')) controls.shift()
  if (controls.length && (controls.length !== 2 || controls[0] !== '--' || !controls[1]?.trim())) invalid()
  return Object.freeze(first < 0 || (args.indexOf('--') >= 0 && first > args.indexOf('--')) ? ['--no-config', ...args] : args)
}

export function createSearchBridge(
  session: Session,
  context: Context,
  key: ToolKey,
  current: () => boolean,
  program: string,
  workspace: string,
  invokedAs = program,
): Readonly<{ spawn(spec: unknown): Handle }> {
  if (typeof current !== 'function' ||
      typeof program !== 'string' || program.length === 0 || program.includes('\0') ||
      typeof invokedAs !== 'string' || invokedAs.length === 0 || invokedAs.includes('\0') ||
      typeof workspace !== 'string' || workspace.length === 0 || workspace.includes('\0')) {
    throw new Error('invalid guarded native grep configuration')
  }

  function parseArgs(value: unknown): readonly string[] {
    const raw = list(value)
    if (!raw || raw.length < 2 || (raw[0] !== program && raw[0] !== invokedAs)) invalid()
    const args: string[] = []
    let bytes = 0
    for (const item of raw.slice(1)) {
      if (!boundedArg(item)) invalid()
      bytes += Buffer.byteLength(item, 'utf8')
      if (bytes > MAX_ARGS_BYTES) invalid()
      args.push(item)
    }
    if (args.length > MAX_ARGS) invalid()
    if (key.name === 'glob') return globArguments(args)
    let noConfig = false
    let json = false
    let regexp = false
    let glob = false
    let separator = false
    let target = false
    for (const arg of args) {
      if (separator) {
        if (target || arg.trim().length === 0) invalid()
        target = true
        continue
      }
      if (arg === '--') {
        separator = true
      } else if (arg === '--no-config') {
        if (noConfig) invalid()
        noConfig = true
      } else if (arg === '--json') {
        if (json) invalid()
        json = true
      } else if (arg.startsWith(REGEXP_PREFIX)) {
        if (regexp || arg.length === REGEXP_PREFIX.length) invalid()
        regexp = true
      } else if (arg.startsWith(GLOB_PREFIX)) {
        const include = arg.slice(GLOB_PREFIX.length)
        if (glob || include.trim().length === 0 || include.startsWith('!')) invalid()
        glob = true
      } else {
        invalid()
      }
    }
    if (!noConfig || !json || !regexp || !separator || !target) invalid()
    return Object.freeze(args)
  }

  function parseSpec(value: unknown): Parsed {
    const fields = exact(value, ['argv', 'cwd', 'stdio', 'graceMs'], ['signal', 'env'])
    if (!fields || fields.cwd !== workspace || fields.env !== undefined) invalid()
    const graceMs = fields.graceMs
    if (typeof graceMs !== 'number' || !Number.isFinite(graceMs) || graceMs <= 0 || graceMs > MAX_TIMER_DELAY_MS) invalid()
    let signal: AbortSignal | undefined
    if (fields.signal !== undefined) {
      signal = signalOf(fields.signal)
      if (signal === undefined) invalid()
    }
    const stdio = exact(fields.stdio, ['stdin', 'stdout', 'stderr'], ['control'])
    if (!stdio || stdio.stdin !== 'ignore' || stdio.control !== undefined) invalid()
    const stdoutMax = collectCap(stdio.stdout)
    const stderrMax = collectCap(stdio.stderr)
    if (stdoutMax === undefined || stderrMax === undefined) invalid()
    return { args: parseArgs(fields.argv), signal, stdoutMax }
  }

  function start(parsed: Parsed): Handle {
    const controller = new AbortController()
    let state: 'pending' | 'ok' | 'failed' = 'pending'
    let failure: Error | undefined
    let stdoutBytes: Buffer | undefined
    let stderrBytes: Buffer | undefined
    let observed = false
    let detach: (() => void) | undefined

    const external = parsed.signal
    if (external !== undefined) {
      const abort = (): void => { controller.abort() }
      external.addEventListener('abort', abort, { once: true })
      detach = (): void => { external.removeEventListener('abort', abort) }
      if (external.aborted) controller.abort()
    }

    const fail = (message: string, cause?: unknown): never => {
      const error = cause === undefined ? new Error(message) : new Error(message, { cause })
      failure = error
      state = 'failed'
      throw error
    }

    const done: Promise<Outcome> = (async (): Promise<Outcome> => {
      let receipt: unknown
      try {
        receipt = await session.run({
          context,
          key,
          service: 'search',
          callId: `${key.name}-bridge-${globalThis.crypto.randomUUID()}`,
          deadline: Date.now() + CALL_TTL_MS,
          kind: 'process',
          args: parsed.args,
          signal: controller.signal,
        })
      } catch (cause) {
        return fail(UNCONFIRMED, cause)
      } finally {
        detach?.()
        detach = undefined
      }
      const fields = own(receipt)
      const kind = fields?.kind
      if (fields !== undefined && kind !== 'unknown') observed = true
      const output = fields?.output
      if (!fields || kind !== 'exit' || (fields.code !== 0 && fields.code !== 1) || fields.truncated !== false || typeof output !== 'string') {
        return fail(FAILED)
      }
      const bytes = Buffer.from(output, 'utf8')
      if (bytes.length > parsed.stdoutMax) return fail(FAILED)
      stdoutBytes = bytes
      stderrBytes = Buffer.alloc(0)
      state = 'ok'
      return Object.freeze({ exitCode: fields.code, signal: null })
    })()
    void done.catch(() => undefined)

    const reader = (name: 'stdout' | 'stderr'): OutputReader => Object.freeze({
      readFrom(fromByte: number): OutputRead {
        if (failure !== undefined) throw failure
        const bytes = state === 'ok' ? (name === 'stdout' ? stdoutBytes : stderrBytes) : undefined
        if (bytes === undefined) throw new Error(`collected ${name} is unavailable before the guarded process completes`)
        if (!Number.isSafeInteger(fromByte) || fromByte < 0 || fromByte > bytes.length) {
          throw new RangeError('invalid collected-output offset')
        }
        return Object.freeze({ text: bytes.subarray(fromByte).toString('utf8'), nextOffset: bytes.length, lossy: false })
      },
    })

    async function waitForExit(bound?: AbortSignal): Promise<boolean> {
      const boundSignal = bound === undefined ? undefined : signalOf(bound)
      if (bound !== undefined && boundSignal === undefined) throw new TypeError('invalid subprocess wait signal')
      if (boundSignal?.aborted === true) return false
      let release: (() => void) | undefined
      let stopped: Promise<false> | undefined
      if (boundSignal !== undefined) {
        const signal = boundSignal
        stopped = new Promise<false>(resolve => {
          const onAbort = (): void => { resolve(false) }
          signal.addEventListener('abort', onAbort, { once: true })
          release = (): void => { signal.removeEventListener('abort', onAbort) }
        })
      }
      try {
        const drained = done.then(() => observed, () => observed)
        return stopped === undefined ? await drained : await Promise.race([drained, stopped])
      } finally {
        release?.()
      }
    }

    return Object.freeze({
      stdin: undefined,
      stdout: undefined,
      stderr: undefined,
      control: undefined,
      collected: Object.freeze({ stdout: reader('stdout'), stderr: reader('stderr') }),
      done,
      terminate: (): void => { controller.abort() },
      waitForExit,
    })
  }

  return Object.freeze({
    spawn(spec: unknown): Handle {
      let allowed = false
      try {
        allowed = current() === true
      } catch {
        allowed = false
      }
      if (!allowed) throw new Error(REFUSED)
      const parsed = parseSpec(spec)
      if (parsed.signal?.aborted === true) {
        const error = new Error('guarded native grep aborted before process creation')
        error.name = 'AbortError'
        throw error
      }
      return start(parsed)
    },
  })
}
