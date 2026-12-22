import {
  coversLocator,
  intersectPathRuleSets,
  laneWithinLane,
  toPathRuleSet,
} from '@dsh-agent-team/policy'
import type { PathRuleSet } from '@dsh-agent-team/policy'
import { decode5 } from './version5.ts'
import { identifier, invalid, list, oneOf, record } from './fields.ts'
import type { Obj, Stage } from './fields.ts'
import { locatorNamespace, normalizeIoPaths } from './permissions.ts'

const SCHEMA_VERSION = 6
const SANDBOX_BACKENDS = ['landlock', 'bwrap'] as const
const AUTHORIZATIONS = ['allow', 'ask', 'deny'] as const
const IMPLEMENTATION_ORIGINS = [
  'dsh-native',
  'team-trusted-extension',
  'standalone-runner',
  'remote-provider',
] as const
const EXECUTION_BOUNDARIES = [
  'trusted-host',
  'confined-subprocess',
  'delegated-remote',
] as const
const NETWORK_MODES = ['allow', 'restricted', 'deny'] as const
const AXES = ['read', 'write'] as const
const RUNTIME_PATHS = [
  '/usr',
  '/etc',
  '/proc',
  '/bin',
  '/sbin',
  '/lib',
  '/lib64',
  '/dev',
] as const

type SandboxBackend = (typeof SANDBOX_BACKENDS)[number]
type Axis = (typeof AXES)[number]
type Authorization = (typeof AUTHORIZATIONS)[number]
type ImplementationOrigin = (typeof IMPLEMENTATION_ORIGINS)[number]
type ExecutionBoundary = (typeof EXECUTION_BOUNDARIES)[number]
type NetworkMode = (typeof NETWORK_MODES)[number]

type Binding = {
  readonly owner: string
  readonly name: string
  readonly authorization: Authorization
  readonly io: Obj
  readonly execution: {
    readonly implementationOrigin: ImplementationOrigin
    readonly executionBoundary: ExecutionBoundary
  }
}

type Member = {
  readonly templateId: string
  readonly raw: Obj
}

type ToolRestriction = {
  readonly path: string
  readonly owner: string
  readonly name: string
  readonly io: Obj
}

type MemberCeiling = {
  readonly templateId: string
  readonly io: Obj
  readonly toolRestrictions: readonly ToolRestriction[]
}

type PolicySource = {
  readonly path: string
  readonly io: Obj
}

type Paths = {
  readonly read: PathRuleSet
  readonly write: PathRuleSet
}

type ActiveLane = {
  readonly roots: readonly string[]
  readonly holes: readonly string[]
  readonly permits: (path: string) => boolean
}

type SandboxCheck =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly axis: Axis
      readonly locator: string
      readonly detail: string
    }

function assertVersion(raw: Obj): void {
  const version = raw['schemaVersion']
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    invalid(
      '$.schemaVersion',
      'the v6 grammar requires an integer schemaVersion',
      'SCHEMA_VERSION_UNSUPPORTED',
    )
  }
  if (version !== SCHEMA_VERSION) {
    invalid(
      '$.schemaVersion',
      'the v6 authoring grammar accepts only schemaVersion 6',
      'SCHEMA_VERSION_MISMATCH',
    )
  }
}

function isObjectRecord(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

function readBinding(raw: unknown, path: string): Binding {
  const entry = record(raw, path)
  const execution = record(entry['execution'], `${path}.execution`)
  return {
    owner: identifier(entry['owner'], `${path}.owner`),
    name: identifier(entry['name'], `${path}.name`),
    authorization: oneOf(
      entry['authorization'],
      `${path}.authorization`,
      AUTHORIZATIONS,
    ),
    io: record(entry['io'], `${path}.io`),
    execution: {
      implementationOrigin: oneOf(
        execution['implementationOrigin'],
        `${path}.execution.implementationOrigin`,
        IMPLEMENTATION_ORIGINS,
      ),
      executionBoundary: oneOf(
        execution['executionBoundary'],
        `${path}.execution.executionBoundary`,
        EXECUTION_BOUNDARIES,
      ),
    },
  }
}

function readBindings(core: Obj): readonly Binding[] {
  const rawBindings = core['toolBindings']
  if (rawBindings === undefined) return []
  const bindings = list(rawBindings, '$.toolBindings')
  return bindings.map((raw, index) =>
    readBinding(raw, `$.toolBindings[${String(index)}]`),
  )
}

function readMembers(core: Obj): readonly Member[] {
  const rawMembers = list(core['members'], '$.members')
  return [core['leader'], ...rawMembers].map((raw, index): Member => {
    const path = index === 0 ? '$.leader' : `$.members[${String(index - 1)}]`
    const member = record(raw, path)
    return {
      templateId: identifier(member['templateId'], `${path}.templateId`),
      raw: member,
    }
  })
}

function readRestrictions(raw: unknown, path: string): readonly ToolRestriction[] {
  const items = list(raw, path)
  return items.map((item, index): ToolRestriction => {
    const itemPath = `${path}[${String(index)}]`
    const entry = record(item, itemPath)
    return {
      path: itemPath,
      owner: identifier(entry['owner'], `${itemPath}.owner`),
      name: identifier(entry['name'], `${itemPath}.name`),
      io: record(entry['io'], `${itemPath}.io`),
    }
  })
}

function readCeilings(core: Obj): readonly MemberCeiling[] {
  const rawCeilings = core['memberIoCeilings']
  if (rawCeilings === undefined) return []
  const ceilings = list(rawCeilings, '$.memberIoCeilings')
  return ceilings.map((raw, index): MemberCeiling => {
    const path = `$.memberIoCeilings[${String(index)}]`
    const entry = record(raw, path)
    const rawRestrictions = entry['toolRestrictions']
    return {
      templateId: identifier(entry['templateId'], `${path}.templateId`),
      io: record(entry['io'], `${path}.io`),
      toolRestrictions:
        rawRestrictions === undefined
          ? []
          : readRestrictions(rawRestrictions, `${path}.toolRestrictions`),
    }
  })
}

function memberDeniesBinding(member: Obj, binding: Binding): boolean {
  const capabilitiesRaw = member['capabilities']
  if (!isObjectRecord(capabilitiesRaw)) return false

  if (binding.execution.implementationOrigin === 'dsh-native') {
    const builtinToolDeny = capabilitiesRaw['builtinToolDeny']
    if (
      isUnknownArray(builtinToolDeny) &&
      builtinToolDeny.some((tool: unknown) => tool === binding.name)
    ) {
      return true
    }
  }

  const permissionsRaw = capabilitiesRaw['permissions']
  if (!isObjectRecord(permissionsRaw)) return false
  const denyRaw = permissionsRaw['deny']
  if (!isUnknownArray(denyRaw)) return false

  return denyRaw.some((rule: unknown): boolean => {
    if (!isObjectRecord(rule) || rule['tool'] !== binding.name) return false
    const resource = rule['resource']
    return isObjectRecord(resource) && resource['kind'] === 'any'
  })
}

function activeLane(lane: PathRuleSet): ActiveLane {
  const excluded = [...lane.deny, ...lane.ask]
  const roots = lane.allow.filter(
    (root) => !excluded.some((path) => coversLocator(path, root)),
  )
  const grants = (path: string): boolean =>
    lane.mode === 'all' || roots.some((root) => coversLocator(root, path))
  const permits = (path: string): boolean =>
    grants(path) && !excluded.some((rule) => coversLocator(rule, path))
  return {
    roots,
    holes: excluded.filter((path) => grants(path)),
    permits,
  }
}

function overlapsRuntime(path: string): boolean {
  return RUNTIME_PATHS.some(
    (base) => coversLocator(base, path) || coversLocator(path, base),
  )
}

function checkLandlock(read: ActiveLane, write: ActiveLane): SandboxCheck {
  for (const [axis, lane] of [
    ['read', read],
    ['write', write],
  ] as const) {
    const locator = lane.holes[0]
    if (locator !== undefined) {
      return {
        ok: false,
        axis,
        locator,
        detail: `cannot exclude a path from a recursive ${axis} grant. Narrow the parent grant or use bwrap for an isolated subtree.`,
      }
    }
  }
  return { ok: true }
}

function checkBwrap(read: ActiveLane, write: ActiveLane): SandboxCheck {
  // A directory mask hides its descendants. A read grant to an ancestor
  // remains valid, and a read-only mount can narrow writes independently.
  for (const locator of read.holes) {
    if (write.permits(locator) || write.roots.some(root => coversLocator(locator, root))) {
      return {
        ok: false,
        axis: 'read',
        locator,
        detail: 'a hidden subtree cannot contain a writable grant. Move the drop directory outside the masked subtree.',
      }
    }
  }
  return { ok: true }
}

function checkSandboxPaths(lanes: Paths, backend: SandboxBackend): SandboxCheck {
  const read = toPathRuleSet(lanes.read)
  const write = toPathRuleSet(lanes.write)

  for (const locator of [...read.deny, ...read.ask]) {
    if (overlapsRuntime(locator)) {
      return {
        ok: false,
        axis: 'read',
        locator,
        detail: 'read exclusion conflicts with the trusted runtime',
      }
    }
  }

  const activeWrite = activeLane(write)
  for (const locator of activeWrite.roots) {
    if (overlapsRuntime(locator)) {
      return {
        ok: false,
        axis: 'write',
        locator,
        detail: 'cannot grant writes to the trusted runtime',
      }
    }
  }

  const activeRead = activeLane(read)
  return backend === 'landlock'
    ? checkLandlock(activeRead, activeWrite)
    : checkBwrap(activeRead, activeWrite)
}

const LOCATOR_RULES = ['allow', 'ask', 'deny'] as const

function sourceLaneNamespace(
  io: Obj,
  path: string,
  axis: Axis,
  workspace?: string,
): ReturnType<typeof locatorNamespace> | undefined {
  if (workspace !== undefined) return undefined
  let expected: ReturnType<typeof locatorNamespace> | undefined
  const lane = io[axis]
  if (!isObjectRecord(lane)) return undefined
  for (const rule of LOCATOR_RULES) {
    const values = lane[rule]
    if (!isUnknownArray(values)) continue
    for (const [index, value] of values.entries()) {
      if (typeof value !== 'string') continue
      const namespace = locatorNamespace(value)
      if (expected === undefined) expected = namespace
      else if (namespace !== expected) {
        invalid(
          `${path}.${axis}.${rule}[${String(index)}]`,
          'cannot mix absolute and workspace-relative (@WORKSPACE@ or relative) locators in one lane; use one locator namespace so coverage can be compared',
          'MALFORMED_DTO',
        )
      }
    }
  }
  return expected
}

function assertLaneWithin(
  innerIo: Obj,
  outerIo: Obj,
  innerIoPath: string,
  outerIoPath: string,
  limitLabel: string,
  violationCode: string,
  workspace?: string,
): void {
  const inner = normalizeIoPaths(innerIo, innerIoPath, workspace)
  const outer = normalizeIoPaths(outerIo, outerIoPath, workspace)
  for (const axis of AXES) {
    const innerNamespace = sourceLaneNamespace(innerIo, innerIoPath, axis, workspace)
    const outerNamespace = sourceLaneNamespace(outerIo, outerIoPath, axis, workspace)
    const innerLane = inner[axis]
    const outerLane = outer[axis]
    if (!isObjectRecord(innerLane)) {
      invalid(
        `${innerIoPath}.${axis}`,
        'tool restriction io must declare its read and write lanes',
        'INVALID_IO_BLOCK',
      )
    }
    if (!isObjectRecord(outerLane)) {
      invalid(
        `${outerIoPath}.${axis}`,
        'the limiting io declaration is missing a read or write lane',
        'INVALID_IO_BLOCK',
      )
    }
    if (
      workspace === undefined &&
      innerNamespace !== undefined &&
      outerNamespace !== undefined &&
      innerNamespace !== outerNamespace
    ) {
      continue
    }
    if (!laneWithinLane(toPathRuleSet(innerLane), toPathRuleSet(outerLane))) {
      invalid(
        `${innerIoPath}.${axis}`,
        `tool restriction ${axis} lane exceeds the ${limitLabel}; restrictions may only narrow it, including deny exceptions and ask/allow precedence`,
        violationCode,
      )
    }
  }
  const innerNetwork = networkLevel(innerIo, innerIoPath)
  const outerNetwork = networkLevel(outerIo, outerIoPath)
  if (innerNetwork > outerNetwork) {
    invalid(
      `${innerIoPath}.network`,
      `tool restriction network lane exceeds the ${limitLabel}; restrictions may only narrow network access`,
      violationCode,
    )
  }
}

function networkLevel(io: Obj, ioPath: string): number {
  const network = record(io['network'], `${ioPath}.network`)
  const mode = oneOf(network['mode'], `${ioPath}.network.mode`, NETWORK_MODES)
  if (mode === 'restricted') {
    invalid(
      `${ioPath}.network.mode`,
      'Network destination filtering is unsupported in v7 tool restrictions',
      'UNSUPPORTED_NETWORK_FILTERING',
    )
  }
  if (mode === 'allow') return 2
  return oneOf(network['default'], `${ioPath}.network.default`, ['deny', 'ask'] as const) === 'deny'
    ? 0
    : 1
}

function validateRestrictionBounds(
  ceilings: readonly MemberCeiling[],
  bindings: readonly Binding[],
  workspace?: string,
): void {
  for (const [ceilingIndex, ceiling] of ceilings.entries()) {
    const ceilingIoPath = `$.memberIoCeilings[${String(ceilingIndex)}].io`
    for (const restriction of ceiling.toolRestrictions) {
      const innerIoPath = `${restriction.path}.io`
      assertLaneWithin(
        restriction.io,
        ceiling.io,
        innerIoPath,
        ceilingIoPath,
        'memberIoCeilings limit',
        'RESTRICTION_EXCEEDS_MEMBER_CEILING',
        workspace,
      )
      const bindingIndex = bindings.findIndex(
        (binding) =>
          binding.owner === restriction.owner && binding.name === restriction.name,
      )
      const binding = bindingIndex < 0 ? undefined : bindings[bindingIndex]
      if (binding !== undefined) {
        assertLaneWithin(
          restriction.io,
          binding.io,
          innerIoPath,
          `$.toolBindings[${String(bindingIndex)}].io`,
          'declared tool binding',
          'RESTRICTION_EXCEEDS_TOOL_BINDING',
          workspace,
        )
      }
    }
  }
}

function intersectEffective(
  sources: readonly PolicySource[],
  axis: Axis,
): PathRuleSet {
  const first = sources[0]
  if (first === undefined) return { mode: 'all', allow: [], ask: [], deny: [] }
  let lane = toPathRuleSet(first.io[axis])
  for (const source of sources.slice(1)) {
    lane = intersectPathRuleSets(lane, toPathRuleSet(source.io[axis]))
  }
  return lane
}

function* possibleGrants(paths: Paths): Generator<Paths, void, unknown> {
  yield paths
  for (const axis of AXES) {
    const lane = paths[axis]
    for (const locator of lane.ask) {
      const granted: PathRuleSet = {
        ...lane,
        allow: [...lane.allow, locator],
        ask: lane.ask.filter((path) => path !== locator),
      }
      yield axis === 'read'
        ? { read: granted, write: paths.write }
        : { read: paths.read, write: granted }
    }
  }
}

export function validateProcessPolicies(core: Obj, workspace?: string): void {
  const input = record(core, '$')
  const rawBackend = input['sandboxBackend']
  const backend: SandboxBackend =
    rawBackend === undefined
      ? 'landlock'
      : oneOf(rawBackend, '$.sandboxBackend', SANDBOX_BACKENDS)

  const ceilings = readCeilings(input)
  if (ceilings.length === 0) return
  const bindings = readBindings(input)
  validateRestrictionBounds(ceilings, bindings, workspace)
  if (bindings.length === 0) return
  const members = readMembers(input)

  for (const [ceilingIndex, ceiling] of ceilings.entries()) {
    const member = members.find(
      (candidate) => candidate.templateId === ceiling.templateId,
    )
    if (member === undefined) invalid(`$.memberIoCeilings[${ceilingIndex}].templateId`, 'unknown ceiling target')

    for (const [bindingIndex, binding] of bindings.entries()) {
      if (
        binding.execution.executionBoundary !== 'confined-subprocess' ||
        binding.authorization === 'deny'
      ) {
        continue
      }
      if (memberDeniesBinding(member.raw, binding)) continue

      const restrictions = ceiling.toolRestrictions.filter(
        (restriction) =>
          restriction.owner === binding.owner &&
          restriction.name === binding.name,
      )
      const rawSources: PolicySource[] = [
        {
          path: `$.memberIoCeilings[${String(ceilingIndex)}].io`,
          io: ceiling.io,
        },
        {
          path: `$.toolBindings[${String(bindingIndex)}].io`,
          io: binding.io,
        },
        ...restrictions.map((restriction) => ({
          path: `${restriction.path}.io`,
          io: restriction.io,
        })),
      ]
      let pairMixed = false
      if (workspace === undefined) {
        for (const axis of AXES) {
          const namespaces = new Set<ReturnType<typeof locatorNamespace>>()
          for (const source of rawSources) {
            const namespace = sourceLaneNamespace(source.io, source.path, axis, workspace)
            if (namespace !== undefined) namespaces.add(namespace)
          }
          if (namespaces.size > 1) pairMixed = true
        }
      }
      const sources: PolicySource[] = rawSources.map((source) => ({
        path: source.path,
        io: normalizeIoPaths(source.io, source.path, workspace),
      }))

      const refuse = (path: string, reason: string): never => {
        const detail = `${backend} ${reason} (${path})`
        invalid(path, detail, 'MALFORMED_DTO')
      }

      for (const source of sources) {
        const network = record(source.io['network'], `${source.path}.network`)
        const mode: NetworkMode = oneOf(
          network['mode'],
          `${source.path}.network.mode`,
          NETWORK_MODES,
        )
        if (mode === 'restricted') {
          refuse(
            `${source.path}.network`,
            'cannot enforce destination filters. Use a supported network mode.',
          )
        }
      }

      const effective: Paths = {
        read: intersectEffective(sources, 'read'),
        write: intersectEffective(sources, 'write'),
      }

      for (const axis of AXES) {
        if (effective[axis].mode === 'all') {
          refuse(
            `$.toolBindings[${String(bindingIndex)}].io.${axis}.mode`,
            'requires a bounded path list on the member or the binding.',
          )
        }
      }

      // Cross-namespace pairings cannot be compared without the workspace;
      // memberPolicy validates the resolved mapping before preview or creation.
      if (!pairMixed) {
        for (const paths of possibleGrants(effective)) {
          const result = checkSandboxPaths(paths, backend)
          if (result.ok) continue

          for (const source of sources) {
            const lane = toPathRuleSet(source.io[result.axis])
            for (const rule of ['deny', 'ask'] as const) {
              const index = lane[rule].indexOf(result.locator)
              if (index >= 0) {
                refuse(
                  `${source.path}.${result.axis}.${rule}[${String(index)}]`,
                  result.detail,
                )
              }
            }
          }
          refuse('$.sandboxBackend', result.detail)
        }
      }
    }
  }
}

export function decode6Fields(raw: Obj): Stage {
  const input = record(raw, '$')
  assertVersion(input)

  const sandboxBackendRaw = Object.hasOwn(input, 'sandboxBackend')
    ? input['sandboxBackend']
    : undefined
  const coreInput: Obj = { ...input, schemaVersion: 5 }
  delete coreInput['sandboxBackend']
  const base = decode5(coreInput)

  const sandboxBackend =
    sandboxBackendRaw === undefined
      ? undefined
      : oneOf(sandboxBackendRaw, '$.sandboxBackend', SANDBOX_BACKENDS)

  const data: Obj = { ...base.data, schemaVersion: SCHEMA_VERSION }
  const hashable: Obj = { ...base.hashable, schemaVersion: SCHEMA_VERSION }
  if (sandboxBackend !== undefined) {
    data['sandboxBackend'] = sandboxBackend
    hashable['sandboxBackend'] = sandboxBackend
  }

  return { data, hashable }
}

export function decode6(raw: Obj): Stage {
  const stage = decode6Fields(raw)
  validateProcessPolicies(stage.data)
  return stage
}
