import { AsyncLocalStorage } from 'node:async_hooks'
import { toInvocationAuthority } from '../../member-io-policy/src/invocation.js'
import type {
  EffectiveIoPolicy, InvocationBinder, MemberPolicy, PathRuleSet,
} from '../../member-io-policy/src/types.js'
import { TeamIoDenial } from './types.js'

/** Immutable compiler output mounted on one Member's shared providers. */
export interface ToolPolicies {
  readonly instanceGeneration: number
  readonly ceiling: MemberPolicy
  readonly perTool: Readonly<Record<string, EffectiveIoPolicy>>
}

interface Lanes {
  readonly read: PathRuleSet
  readonly write: PathRuleSet
  readonly network: string
}

interface Binding extends Lanes {
  readonly artifactReader?: { verify(locator: string): Promise<boolean> }
  readonly owner: string
  readonly instanceId?: string
  readonly agentId: string
  readonly sessionId: string
  readonly templateId: string
  readonly instanceGeneration: number
  readonly policyGeneration: string
  readonly perTool?: Readonly<Record<string, Lanes & { readonly toolBindingIdentity: string }>>
}

interface Execution {
  readonly artifactLocator?: string
  readonly name: string
  readonly binding: Binding
  readonly lanes: Lanes
  readonly toolBindingIdentity: string
  readonly callId: string
  readonly canUseIo: boolean
  readonly declared: boolean
  readonly live: () => boolean
}

const executions = new AsyncLocalStorage<Execution | undefined>()

/**
 * Mint a non-approving invocation at admission. The grant/receipt for an ask
 * has its own single-use lifecycle. It is never cached in the tool policy.
 */
export function bindToolExecution(
  binder: InvocationBinder, binding: Binding, name: string, callId: string,
  canUseIo: boolean, resolve: () => Binding | undefined, artifactLocator?: string,
): Execution | undefined {
  const declared = binding.perTool?.[name]
  const lanes = declared ?? binding
  const toolBindingIdentity = declared === undefined ? binding.owner + '/' + name : declared.toolBindingIdentity
  const member = {
    teamId: binding.owner,
    memberInstanceId: binding.instanceId ?? binding.agentId,
    templateId: binding.templateId,
    instanceGeneration: binding.instanceGeneration,
  }
  const minted = binder.bind({
    member, callId, policyRevision: binding.policyGeneration, toolBindingIdentity, approvedOnce: false, lease: null,
  })
  if (!minted.ok) return undefined
  return {
    ...(artifactLocator === undefined ? {} : { artifactLocator }),
    name, binding, lanes, toolBindingIdentity, callId, canUseIo, declared: declared !== undefined,
    live() {
      if (!toInvocationAuthority(minted.value, binder).ok) return false
      const now = resolve()
      if (!now || now.owner !== member.teamId || now.sessionId !== binding.sessionId ||
          now.agentId !== binding.agentId || (now.instanceId ?? now.agentId) !== member.memberInstanceId ||
          now.templateId !== member.templateId || now.instanceGeneration !== member.instanceGeneration ||
          now.policyGeneration !== minted.value.policyRevision) return false
      // The centre rebuilds its wrapper for each recheck but passes the
      // immutable compiled lanes by reference. A remount invalidates this call.
      const current = now.perTool?.[name]
      const selected = current ?? now
      return (current === undefined) === (declared === undefined) &&
        current?.toolBindingIdentity === declared?.toolBindingIdentity &&
        selected.read === lanes.read && selected.write === lanes.write && selected.network === lanes.network
    },
  }
}

/** Even an unbound nested dispatch must shadow an outer invocation. */
export async function runWithToolExecution<T>(execution: Execution | undefined, body: () => Promise<T>): Promise<T> {
  if (!execution) return executions.run(undefined, body)
  let active = true
  try {
    return await executions.run({ ...execution, live: () => active && execution.live() }, body)
  } finally {
    // ALS propagates to detached callbacks. Invalidate their copy too.
    active = false
  }
}

/** The exact path and the read invocation are inseparable. No subprocess inherits a grant. */
export async function verifyArtifactRead(method: string, path: string): Promise<boolean> {
  const call = executions.getStore()
  if (call?.name !== 'read' || call.artifactLocator !== path || !call.canUseIo || !call.live() ||
      !['readText', 'streamText', 'readBytes', 'readByteRange', 'stat'].includes(method)) return false
  return await call.binding.artifactReader?.verify(path) === true && call.live()
}

function matchesMember(binding: Binding, ceiling: MemberPolicy, instanceGeneration: number): boolean {
  return (binding.instanceId ?? binding.agentId) === ceiling.memberIdentity &&
    binding.templateId === ceiling.templateId && binding.instanceGeneration === instanceGeneration &&
    instanceGeneration === ceiling.instanceGeneration && binding.policyGeneration === ceiling.revision &&
    binding.read === ceiling.read && binding.write === ceiling.write
}

export function currentToolName(policies?: ToolPolicies): string | undefined {
  const execution = executions.getStore()
  if (!execution?.live()) return undefined
  if (policies && !matchesMember(execution.binding, policies.ceiling, policies.instanceGeneration)) return undefined
  return execution.name
}

export function currentToolPolicy(
  { ceiling, instanceGeneration, perTool }: ToolPolicies,
  mounted?: {
    readonly memberIdentity: string
    readonly instanceGeneration?: number
    readonly revision?: string
    readonly policyRevision?: string
  },
): EffectiveIoPolicy {
  const execution = executions.getStore()
  const refuse = (): never => {
    throw new TeamIoDenial('IO_POLICY_UNSUPPORTED', 'no live admitted tool binding for this Member and policy revision', {
      memberIdentity: ceiling.memberIdentity, method: 'tools/execute', target: execution?.name ?? '',
    })
  }
  if (!execution?.canUseIo || !execution.live()) return refuse()
  if (mounted && (mounted.memberIdentity !== ceiling.memberIdentity ||
      (mounted.policyRevision ?? mounted.revision) !== ceiling.revision ||
      (mounted.instanceGeneration !== undefined && mounted.instanceGeneration !== instanceGeneration))) return refuse()
  const { binding, lanes, name, declared, toolBindingIdentity, callId } = execution
  if (!matchesMember(binding, ceiling, instanceGeneration)) return refuse()
  const tool = perTool[name]
  if (declared !== (tool !== undefined) || (tool && (tool.memberIdentity !== ceiling.memberIdentity ||
      tool.policyRevision !== ceiling.revision || tool.toolBindingIdentity !== toolBindingIdentity))) return refuse()
  const policy = tool ?? ceiling
  if (policy.read !== lanes.read || policy.write !== lanes.write || policy.network.access !== lanes.network) return refuse()
  return Object.freeze({
    memberIdentity: ceiling.memberIdentity, policyRevision: ceiling.revision, toolBindingIdentity,
    invocationId: callId, read: policy.read, write: policy.write, network: policy.network,
  })
}
