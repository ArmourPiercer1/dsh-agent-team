import type { Obj } from './fields.ts';
import type {
  AllowDenyData,
  AuthorityEnvelopeData,
  AuthorityMatcherData,
  CapabilitiesData,
  CapabilityRequirementData,
  EnvelopeData,
  MemberEnvelopeData,
  PermissionPolicyData,
  PermissionRuleData,
  PolicyStateData,
  QuotaData,
  QuotaSpecData,
  RequirementData,
  TemplateData,
  V3CoreData,
} from './v3-fields.ts';

function hashV1Requirement(requirement: CapabilityRequirementData): Obj {
  return { domain: requirement.domain, name: requirement.name, optional: requirement.optional };
}

function hashV2Requirement(requirement: RequirementData): Obj {
  return {
    requirementId: requirement.requirementId,
    type: requirement.type,
    subjects: [...requirement.subjects],
    complete: requirement.complete,
  };
}

function hashAllowDeny(entry: AllowDenyData): Obj {
  if (entry.kind === 'deny') return { kind: 'deny' };
  return { kind: 'allow', items: [...entry.items] };
}

function hashPermissionRule(rule: PermissionRuleData): Obj {
  const resource = rule.resource.kind === 'any'
    ? { kind: 'any' }
    : { kind: rule.resource.kind, path: rule.resource.path };
  return { tool: rule.tool, resource };
}

function hashPermissionPolicy(policy: PermissionPolicyData): Obj {
  return {
    default: policy.default,
    allow: policy.allow.map(hashPermissionRule),
    ask: policy.ask.map(hashPermissionRule),
    deny: policy.deny.map(hashPermissionRule),
  };
}

function hashCapabilities(capabilities: CapabilitiesData): Obj {
  const projection: Obj = {
    teamTools: hashAllowDeny(capabilities.teamTools),
    builtinToolDeny: [...capabilities.builtinToolDeny],
    skills: hashAllowDeny(capabilities.skills),
    mcp: hashAllowDeny(capabilities.mcp),
  };
  if (capabilities.permissions !== undefined) {
    projection['permissions'] = hashPermissionPolicy(capabilities.permissions);
  }
  return projection;
}

function hashTemplate(template: TemplateData): Obj {
  const projection: Obj = {
    templateId: template.templateId,
    displayName: template.displayName ?? null,
    description: template.description ?? null,
    persona: template.persona,
    modelPreference: template.modelPreference ?? null,
    contextPolicy: template.contextPolicy ?? null,
    capabilities: template.capabilities === undefined ? null : hashCapabilities(template.capabilities),
  };
  if (template.requirements !== undefined) {
    projection['requirements'] = template.requirements.map(hashV2Requirement);
  }
  return projection;
}

function hashEnvelope(envelope: EnvelopeData): Obj {
  return { allow: [...envelope.allow], deny: [...envelope.deny] };
}

function hashMemberEnvelope(entry: MemberEnvelopeData): Obj {
  return { templateId: entry.templateId, envelope: hashEnvelope(entry.envelope) };
}

function hashAuthorityMatcher(matcher: AuthorityMatcherData): Obj {
  if (matcher.kind === 'fingerprint') {
    return { kind: matcher.kind, fingerprint: matcher.fingerprint };
  }
  return { kind: matcher.kind, path: matcher.path };
}

function hashAuthority(envelope: AuthorityEnvelopeData): Obj {
  return {
    rules: envelope.rules.map((rule) => ({
      operationClass: rule.operationClass,
      matcher: hashAuthorityMatcher(rule.matcher),
      maximumEffect: rule.maximumEffect,
    })),
  };
}

function hashPolicyState(state: PolicyStateData): Obj {
  return {
    id: state.id,
    description: state.description ?? null,
    fields: [...state.fields],
  };
}

function hashQuota(quota: QuotaData): Obj {
  return {
    maxInstances: quota.maxInstances ?? null,
    maxConcurrent: quota.maxConcurrent ?? null,
  };
}

function hashQuotas(quotas: QuotaSpecData): Obj {
  return {
    team: quotas.team === undefined ? null : hashQuota(quotas.team),
    members: quotas.members === undefined ? null : hashQuota(quotas.members),
  };
}

export function toHashable3(core: V3CoreData): Obj {
  return {
    schemaVersion: core.schemaVersion,
    blueprintId: core.blueprintId,
    revision: core.revision,
    displayName: core.displayName ?? null,
    description: core.description ?? null,
    leader: hashTemplate(core.leader),
    members: core.members.map(hashTemplate),
    requirements: core.requirements.map(hashV1Requirement),
    ...(core.teamRequirements !== undefined
      ? { teamRequirements: core.teamRequirements.map(hashV2Requirement) }
      : {}),
    teamEnvelope: core.teamEnvelope === undefined ? null : hashEnvelope(core.teamEnvelope),
    memberEnvelopes: core.memberEnvelopes.map(hashMemberEnvelope),
    ...(core.permissionMutationEnvelope !== undefined
      ? { permissionMutationEnvelope: hashAuthority(core.permissionMutationEnvelope) }
      : {}),
    ...(core.teamHardEnvelope !== undefined
      ? { teamHardEnvelope: hashAuthority(core.teamHardEnvelope) }
      : {}),
    policyStates: core.policyStates.map(hashPolicyState),
    quotas: core.quotas === undefined ? null : hashQuotas(core.quotas),
    capabilityPolicy: core.capabilityPolicy === undefined ? null : { ...core.capabilityPolicy },
    metadata: { ...core.metadata },
  };
}
