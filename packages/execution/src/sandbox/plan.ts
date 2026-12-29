import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import type { BigIntStats } from 'node:fs'
import { basename } from 'node:path'
import type { LaunchRequirements, Region } from '@dsh-agent-team/policy'
import { bwrap } from './bwrap.ts'
import { landlock } from './landlock.ts'
import type { FileRef, LaunchPlan, LaunchSpec, SandboxInput, Command } from './command.ts'

export type { LaunchPlan, LaunchSpec } from './command.ts'

const MAX_RULES = 128, MAX_PATH = 4095, MAX_FILES = 128, MAX_REGIONS = 64, MAX_EXCEPTIONS = 64
const MAX_ARGS = 512, MAX_ARG = 8192, MAX_ARG_BYTES = 65536, MAX_COMMAND_ARGS = 4096
const MAX_HELPER_BYTES = 16 * 1024 * 1024
const SYSTEM_ROOTS = ['/etc', '/usr', '/bin', '/sbin', '/lib', '/lib64', '/boot', '/proc', '/sys', '/dev', '/run', '/var'] as const
const BROAD_ROOTS = new Set(['/home', '/root', '/tmp', '/opt', '/srv', '/mnt', '/media'])
const RUNTIME_ROOTS = ['/usr/lib', '/usr/lib64', '/lib', '/lib64'] as const
const MODULE_NAME = /^(?:lib[^/]*\.so(?:\.[0-9]+)*|ld-[^/]*\.so\.[0-9]+)$/
const LOADER_NAME = /^ld-[^/]*\.so\.[0-9]+$/
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh', 'ksh', 'csh', 'tcsh', 'fish'])
type FileMode = 'any' | 'dir' | 'exec' | 'runtime'
type Backend = LaunchRequirements['backend']
type Tracked = Readonly<{ ref: FileRef; executable: boolean }>
type RegionRef = Readonly<{ root: FileRef; excepts: readonly FileRef[] }>
type PlanState = { readonly tracked: Tracked[]; exceptions: number }
function fail(reason: string): never { throw new Error('launch refused: ' + reason) }
function list<T>(value: readonly T[]): readonly T[] { return Array.isArray(value) ? value : fail('invalid list') }
function text(value: string, limit: number, reason: string): string { return typeof value === 'string' && value.length <= limit && !value.includes('\0') ? value : fail(reason) }
function within(parent: string, child: string): boolean { return child === parent || child.startsWith(parent + '/') }
function strictlyWithin(parent: string, child: string): boolean { return child !== parent && within(parent, child) }
function statOf(path: string): BigIntStats { try { return lstatSync(path, { bigint: true }) } catch { return fail('missing target') } }
function canonical(path: string): string { try { return realpathSync(path) } catch { return fail('missing target') } }
function byPath(left: FileRef, right: FileRef): number { return left.path < right.path ? -1 : left.path > right.path ? 1 : 0 }
function modulePath(path: string): boolean { return RUNTIME_ROOTS.some(root => within(root, path)) && MODULE_NAME.test(basename(path)) }
function freezeCopy<T>(value: T): T {
  const copy = structuredClone(value)
  const visit = (item: unknown): void => {
    if (typeof item !== 'object' || item === null) return
    for (const key of Object.keys(item)) visit((item as Readonly<Record<string, unknown>>)[key])
    Object.freeze(item)
  }
  visit(copy); return copy
}
function literal(path: string): string {
  text(path, MAX_PATH, 'invalid path'); if (path.length < 2 || path[0] !== '/' || path.endsWith('/') || path.includes('\\')) fail('invalid path')
  for (const segment of path.slice(1).split('/')) if (!segment || segment === '.' || segment === '..') fail('invalid path')
  return path
}
function validatedArgs(values: readonly string[]): readonly string[] {
  const items = list(values)
  if (items.length > MAX_ARGS) fail('too many arguments')
  let bytes = 0
  for (const value of items) {
    bytes += Buffer.byteLength(text(value, MAX_ARG, 'invalid argument'), 'utf8')
    if (bytes > MAX_ARG_BYTES) fail('arguments too large')
  }
  return items
}
function refFor(state: PlanState, path: string, mode: FileMode): FileRef {
  literal(path)
  const real = canonical(path), info = statOf(real)
  if (path !== real && (mode !== 'runtime' || !modulePath(path) || !modulePath(real))) fail('path alias')
  if (info.isDirectory()) {
    if (mode === 'exec' || mode === 'runtime') fail('directory is not a runtime file')
  } else if (!info.isFile()) fail('unsupported target')
  else {
    if (mode === 'dir') fail('directory required')
    if (info.nlink !== 1n) fail('hardlinked target')
    if (mode === 'exec' && (info.mode & 0o111n) === 0n) fail('target is not executable')
  }
  const ref: FileRef = Object.freeze({ path, real, directory: info.isDirectory(), dev: info.dev, ino: info.ino })
  state.tracked.push(Object.freeze({ ref, executable: mode === 'exec' }))
  return ref
}
function digestOf(path: string): string {
  const info = statOf(path)
  if (!info.isFile() || info.size > MAX_HELPER_BYTES) fail('invalid helper')
  try { return createHash('sha256').update(readFileSync(path)).digest('hex') } catch { return fail('unreadable helper') }
}
function safeData(path: string): void { if (SYSTEM_ROOTS.some(root => within(root, path)) || BROAD_ROOTS.has(path) || /^\/home\/[^/]+$/.test(path) || within('/root', path)) fail('unsafe location') }
function denyProtected(secrets: readonly string[], path: string, real = path): void { if (secrets.some(secret => within(secret, path) || within(secret, real))) fail('protected location') }
function protectRegions(region: RegionRef, secrets: readonly string[]): void {
  for (const secret of secrets) {
    if (within(secret, region.root.path)) fail('protected location')
    if (within(region.root.path, secret) && !region.excepts.some(excluded => within(excluded.path, secret))) fail('unprotected secret')
  }
}
function regionRef(state: PlanState, raw: Region, effect: 'read' | 'write', backend: Backend): RegionRef {
  if (typeof raw !== 'object' || raw === null) fail('invalid region')
  const root = refFor(state, literal(raw.root), 'any'), except = list(raw.except)
  if (except.length > MAX_EXCEPTIONS || (backend === 'landlock' && except.length > 0)) fail('exclusion unsupported')
  if (!root.directory && except.length > 0) fail('file exclusions unsupported')
  const refs: FileRef[] = []
  for (const value of except) {
    const ref = refFor(state, literal(value), 'any')
    if (ref.path === root.path || !within(root.path, ref.path)) fail('exclusion outside root')
    if (effect === 'read' && !ref.directory) fail('secret mask must be a directory')
    if (refs.some(prior => within(prior.path, ref.path) || within(ref.path, prior.path))) fail('overlapping exclusion')
    if (++state.exceptions > MAX_EXCEPTIONS) fail('too many exclusions')
    refs.push(ref)
  }
  refs.sort(byPath)
  return Object.freeze({ root, excepts: Object.freeze(refs) })
}
function regionsFor(state: PlanState, raw: readonly Region[], effect: 'read' | 'write', backend: Backend, secrets: readonly string[]): readonly RegionRef[] {
  const values = list(raw)
  if (values.length > MAX_REGIONS) fail('too many regions')
  const output: RegionRef[] = [], seen = new Map<string, string>()
  for (const value of values) {
    const region = regionRef(state, value, effect, backend)
    safeData(region.root.path); protectRegions(region, secrets)
    const signature = region.excepts.map(ref => ref.path).join('\0'), previous = seen.get(region.root.path)
    if (previous !== undefined) { if (previous !== signature) fail('overlapping exclusions'); continue }
    seen.set(region.root.path, signature); output.push(region)
  }
  return output
}
// Descendant rebinds are checked separately. No other root may expose the mask itself.
function exposesMask(region: RegionRef, target: string): boolean {
  return within(region.root.path, target) && !region.excepts.some(excluded => within(excluded.path, target))
}
function verifyTracked(entry: Tracked): void {
  const { ref } = entry, info = statOf(ref.real)
  if (canonical(ref.path) !== ref.real || canonical(ref.real) !== ref.real || info.dev !== ref.dev || info.ino !== ref.ino || info.isDirectory() !== ref.directory) fail('changed target')
  if (!ref.directory && (!info.isFile() || info.nlink !== 1n || (entry.executable && (info.mode & 0o111n) === 0n))) fail('changed target')
}
function overlapCheck(left: readonly FileRef[], right: readonly FileRef[], self = false): void {
  for (const a of left) for (const b of right) {
    if ((!self || a !== b) && (within(a.path, b.path) || within(b.path, a.path))) fail('overlapping masks')
  }
}
// Keep filesystem representability tied to the selected policy backend. The
// PID/network provider may add confinement, never remove policy restrictions.
function adapt(input: SandboxInput): Command {
  try { return input.namespaceProvider === 'unshare' ? landlock(input) : bwrap(input) }
  catch { return fail('backend refused plan') }
}
function buildPlan(rawSpec: LaunchSpec, temporaryScript?: string): LaunchPlan {
  const temporary = temporaryScript !== undefined
  const spec = freezeCopy(rawSpec), requirements = spec.requirements, backend = requirements.backend
  if (backend !== 'landlock' && backend !== 'bwrap') fail('unsupported backend'); if (requirements.executor !== 'process' && requirements.executor !== 'terminal') fail('unsupported executor')
  if (temporary) {
    if (requirements.executor !== 'terminal') fail('temporary execution requires terminal')
    const subject = requirements.context?.subject
    if (!subject || subject.product !== 'team' || subject.role !== 'member') fail('temporary execution requires team member')
  }
  const mode: 'run' | 'pty' = temporary ? 'run' : requirements.executor === 'terminal' ? 'pty' : 'run'
  const namespaceProvider = spec.namespaceProvider === undefined
    ? backend === 'landlock' ? 'unshare' : 'bwrap'
    : spec.namespaceProvider
  if (namespaceProvider !== 'bwrap' && !(namespaceProvider === 'unshare' && backend === 'landlock')) {
    fail('unsupported namespace provider')
  }
  const state: PlanState = { tracked: [], exceptions: 0 }
  if (spec.programLink !== undefined && (spec.programLink !== true || namespaceProvider !== 'bwrap' ||
      requirements.executor !== 'process')) fail('invalid program link request')
  const secrets = list(spec.protectedRoots).map(path => refFor(state, literal(path), 'dir').path)
  if (typeof spec.helperSha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(spec.helperSha256)) fail('invalid helper digest')
  const expectedDigest = spec.helperSha256.toLowerCase(), helper = refFor(state, spec.helper, 'exec')
  denyProtected(secrets, helper.path, helper.real)
  if (digestOf(helper.path) !== expectedDigest) fail('helper digest mismatch')
  const workspace = refFor(state, requirements.context.workspace, 'dir'), cwd = refFor(state, spec.cwd, 'dir')
  safeData(workspace.path)
  if (!within(workspace.path, cwd.path)) fail('cwd outside workspace')
  denyProtected(secrets, workspace.path, workspace.real); denyProtected(secrets, cwd.path, cwd.real)
  const executableValues = list(spec.executables), executables = new Map<string, FileRef>()
  if (executableValues.length > MAX_FILES) fail('too many executables')
  for (const value of executableValues) {
    const path = literal(value)
    if (executables.has(path)) continue
    const ref = refFor(state, path, 'exec')
    denyProtected(secrets, ref.path, ref.real)
    if (ref.real === helper.real) fail('helper cannot be executable')
    executables.set(path, ref)
  }
  const program = executables.get(literal(spec.program))
  if (!program) fail('program is not approved')
  const argValues = validatedArgs(spec.args)
  if (temporary && argValues.length !== 0) fail('temporary execution requires no arguments')
  if (mode === 'pty') { if (basename(program.path) !== 'bash' || argValues.length !== 0) fail('pty requires bash without arguments') }
  else if (temporary) { if (basename(program.path) !== 'bash') fail('temporary execution requires bash') }
  else if (SHELLS.has(basename(program.path))) fail('run cannot launch a shell')
  let effectiveArgs: readonly string[] = argValues
  if (temporaryScript !== undefined) {
    const script = text(temporaryScript, MAX_ARG, 'invalid script')
    effectiveArgs = Object.freeze(['--noprofile', '--norc', '-c', script])
    validatedArgs(effectiveArgs)
  }
  const executionSpec: LaunchSpec = temporary ? Object.freeze({ ...spec, args: effectiveArgs }) : spec
  const runtime = requirements.runtime, runtimeRead = list(runtime.read)
  if (list(runtime.write).length !== 0 || runtimeRead.length > MAX_FILES) fail('unsupported runtime')
  const runtimeByPath = new Map<string, FileRef>(), runtimeEntries: FileRef[] = []
  for (const value of runtimeRead) {
    const path = literal(value)
    if (runtimeByPath.has(path)) continue
    const ref = refFor(state, path, 'runtime')
    if (!executables.has(path) && !(modulePath(ref.path) && modulePath(ref.real))) fail('untrusted runtime file')
    if (ref.real === helper.real) fail('helper in runtime')
    denyProtected(secrets, ref.path, ref.real)
    runtimeByPath.set(path, ref); runtimeEntries.push(ref)
  }
  for (const path of executables.keys()) if (!runtimeByPath.has(path)) fail('executable missing from runtime')
  const loaders = runtimeEntries.filter(ref => LOADER_NAME.test(basename(ref.real)))
  if (loaders.length === 0) fail('missing ELF loader')
  for (const loader of loaders) {
    if (!runtimeByPath.has('/lib64/' + basename(loader.real))) fail('missing explicit interpreter path')
  }
  const readRegions = regionsFor(state, requirements.read, 'read', backend, secrets)
  const writeRegions = regionsFor(state, requirements.write, 'write', backend, secrets)
  const hiddenMap = new Map<string, FileRef>(), readonlyMap = new Map<string, FileRef>()
  for (const region of readRegions) for (const excluded of region.excepts) hiddenMap.set(excluded.path, excluded)
  for (const region of writeRegions) for (const excluded of region.excepts) if (!hiddenMap.has(excluded.path)) readonlyMap.set(excluded.path, excluded)
  const hidden = [...hiddenMap.values()].sort(byPath), readonlyMasks = [...readonlyMap.values()].sort(byPath)
  overlapCheck(hidden, hidden, true); overlapCheck(readonlyMasks, readonlyMasks, true); overlapCheck(hidden, readonlyMasks)
  const hiddenMaskFor = (ref: FileRef): FileRef | undefined =>
    hidden.find(mask => strictlyWithin(mask.path, ref.path))
  const readonlyMaskFor = (ref: FileRef): FileRef | undefined =>
    readonlyMasks.find(mask => strictlyWithin(mask.path, ref.path))
  if (!temporary) {
    if (readRegions.some(region => hiddenMaskFor(region.root) !== undefined)
      || writeRegions.some(region => hiddenMaskFor(region.root) !== undefined || readonlyMaskFor(region.root) !== undefined)) {
      fail('nested grant requires temporary execution')
    }
  } else {
    for (const region of readRegions) {
      if (hiddenMaskFor(region.root) !== undefined && region.excepts.length !== 0) fail('narrow grant has exclusions')
    }
    for (const region of writeRegions) {
      const hiddenMask = hiddenMaskFor(region.root), readonlyMask = readonlyMaskFor(region.root)
      if ((hiddenMask !== undefined || readonlyMask !== undefined) && region.excepts.length !== 0) fail('narrow grant has exclusions')
      if (hiddenMask !== undefined) {
        const readApproved = readRegions.some(read =>
          read.excepts.length === 0
          && strictlyWithin(hiddenMask.path, read.root.path)
          && within(read.root.path, region.root.path))
        if (!readApproved) fail('write grant lacks approved read scope')
      }
    }
  }
  for (const mask of hidden) {
    for (const region of readRegions) if (exposesMask(region, mask.path)) fail('read exclusion leaves grants')
    for (const region of writeRegions) if (exposesMask(region, mask.path)) fail('read exclusion crosses write grant')
    for (const ref of runtimeEntries) if (within(mask.path, ref.path) || within(mask.path, ref.real)) fail('mask hides runtime')
    for (const ref of executables.values()) if (within(mask.path, ref.path) || within(mask.path, ref.real)) fail('mask hides executable')
    if (within(mask.path, cwd.path) || within(mask.path, helper.path) || within(mask.path, helper.real)) fail('mask hides working path')
  }
  for (const mask of readonlyMasks) for (const region of writeRegions) if (exposesMask(region, mask.path)) fail('write exclusion conflicts')
  const read = readRegions.map(region => region.root), write = writeRegions.map(region => region.root), execute = [...executables.values()]
  if (read.length + write.length + runtimeEntries.length + execute.length > MAX_RULES) fail('too many confinement rules')
  const input: SandboxInput = Object.freeze({
    namespaceProvider,
    spec: executionSpec, cwd, read: Object.freeze(read), write: Object.freeze(write), runtime: Object.freeze([...runtimeEntries]),
    execute: Object.freeze(execute), hidden: Object.freeze([...hidden]), readonlyMasks: Object.freeze([...readonlyMasks]),
    mode,
  })
  const expectedBin = namespaceProvider === 'unshare' ? '/usr/bin/unshare' : '/usr/bin/bwrap'
  const rawCommand = adapt(input)
  if (typeof rawCommand !== 'object' || rawCommand === null || rawCommand.bin !== expectedBin) fail('invalid backend command')
  const commandArgs = list(rawCommand.args)
  if (commandArgs.length > MAX_COMMAND_ARGS) fail('command too long')
  for (const arg of commandArgs) text(arg, MAX_ARG, 'invalid command argument')
  const command: Command = Object.freeze({ bin: rawCommand.bin, args: Object.freeze([...commandArgs]) })
  refFor(state, expectedBin, 'exec')
  const checks = Object.freeze([...state.tracked])
  const verify = (): void => {
    for (const entry of checks) verifyTracked(entry)
    if (digestOf(helper.path) !== expectedDigest) fail('helper changed')
  }
  if (!temporary) return Object.freeze({ command, mode, verify })
  let consumed = false
  const claim = () => {
    if (consumed) fail('temporary plan already used')
    consumed = true
  }
  return Object.freeze({ command, mode, verify, claim })
}
export function planLaunch(rawSpec: LaunchSpec): LaunchPlan {
  return buildPlan(rawSpec)
}
export function planTemporary(rawSpec: LaunchSpec, script: string): LaunchPlan {
  return buildPlan(rawSpec, text(script, MAX_ARG, 'invalid script'))
}

export type SandboxAvailability = Readonly<{ bwrap: boolean; unshare: boolean }>
const PROVIDER_BINS = { bwrap: '/usr/bin/bwrap', unshare: '/usr/bin/unshare' } as const

/**
 * Report whether each namespace provider executable used by plans is present
 * as a trusted executable. This reuses the same reference validation that
 * buildPlan applies to every launch, so configuration can fail before a trust
 * record is written instead of failing when the first process starts.
 */
export function sandboxAvailability(): SandboxAvailability {
  const available = (provider: keyof typeof PROVIDER_BINS): boolean => {
    try {
      refFor({ tracked: [], exceptions: 0 }, PROVIDER_BINS[provider], 'exec')
      return true
    } catch { return false }
  }
  return Object.freeze({ bwrap: available('bwrap'), unshare: available('unshare') })
}
