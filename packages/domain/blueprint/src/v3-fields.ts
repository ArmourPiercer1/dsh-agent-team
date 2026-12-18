import type { Obj } from './fields.ts';
import { invalid, list, oneOf, record, unique } from './fields.ts';

const CONTROL = /[\u0000-\u001f\u007f]/;
const PROSE_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const WHITESPACE = /\s/;
const TOOL_INVISIBLE = /[\u0080-\u009f\u00ad\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/;
const DOMAIN_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const REQUIREMENT_NAME_PATTERN = /^[a-z][a-z0-9._-]{0,127}$/;
const ENVELOPE_OPERATION_PATTERN = /^[a-z][a-z0-9._-]{0,127}$/;
const TEMPLATE_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;

const PERMISSION_TOOLS = ['read', 'read_image', 'write', 'edit', 'lsp', 'bash', 'pwsh'] as const;
const REQUIREMENT_TYPES = ['persona', 'model', 'tool', 'skill', 'mcpServer', 'contextPolicy'] as const;
const PERMISSION_DEFAULTS = ['ask', 'deny'] as const;
const PERMISSION_RESOURCE_KINDS = ['exact', 'subtree', 'any'] as const;
const AUTHORITY_MATCHER_KINDS = ['exact', 'subtree', 'fingerprint'] as const;
const AUTHORITY_EFFECTS = ['allow', 'ask', 'deny'] as const;

const TEMPLATE_FIELDS: readonly string[] = [
  'templateId', 'displayName', 'description', 'persona', 'modelPreference',
  'contextPolicy', 'capabilities', 'requirements',
];
const CAPABILITY_FIELDS: readonly string[] = [
  'teamTools', 'builtinToolDeny', 'skills', 'mcp', 'permissions',
];
const PERMISSION_POLICY_FIELDS: readonly string[] = ['default', 'allow', 'ask', 'deny'];
const PERMISSION_RULE_FIELDS: readonly string[] = ['tool', 'resource'];
const CAPABILITY_REQUIREMENT_FIELDS: readonly string[] = ['domain', 'name', 'optional'];
const V2_REQUIREMENT_FIELDS: readonly string[] = ['requirementId', 'type', 'subjects', 'complete'];
const ENVELOPE_FIELDS: readonly string[] = ['allow', 'deny'];
const AUTHORITY_ENVELOPE_FIELDS: readonly string[] = ['rules'];
const AUTHORITY_RULE_FIELDS: readonly string[] = ['operationClass', 'matcher', 'maximumEffect'];

type PermissionTool = (typeof PERMISSION_TOOLS)[number];
export type RequirementType = (typeof REQUIREMENT_TYPES)[number];

export type AllowDenyData =
  | (Obj & { kind: 'allow'; items: string[] })
  | (Obj & { kind: 'deny' });
export type PermissionResourceData =
  | (Obj & { kind: 'any' })
  | (Obj & { kind: 'exact'; path: string })
  | (Obj & { kind: 'subtree'; path: string });
export type PermissionRuleData = Obj & {
  tool: PermissionTool;
  resource: PermissionResourceData;
};
export type PermissionPolicyData = Obj & {
  default: 'ask' | 'deny';
  allow: PermissionRuleData[];
  ask: PermissionRuleData[];
  deny: PermissionRuleData[];
};
export type CapabilitiesData = Obj & {
  teamTools: AllowDenyData;
  builtinToolDeny: string[];
  skills: AllowDenyData;
  mcp: AllowDenyData;
  permissions?: PermissionPolicyData;
};
export type CapabilityRequirementData = Obj & {
  domain: string;
  name: string;
  optional: boolean;
};
export type RequirementData = Obj & {
  requirementId: string;
  type: RequirementType;
  subjects: string[];
  complete: boolean;
};
export type TemplateData = Obj & {
  templateId: string;
  displayName?: string;
  description?: string;
  persona: string;
  modelPreference?: string;
  contextPolicy?: string;
  capabilities?: CapabilitiesData;
  requirements?: RequirementData[];
};
export type EnvelopeData = Obj & { allow: string[]; deny: string[] };
export type MemberEnvelopeData = Obj & { templateId: string; envelope: EnvelopeData };
export type AuthorityMatcherData =
  | (Obj & { kind: 'exact'; path: string })
  | (Obj & { kind: 'subtree'; path: string })
  | (Obj & { kind: 'fingerprint'; fingerprint: string });
export type AuthorityRuleData = Obj & {
  operationClass: PermissionTool;
  matcher: AuthorityMatcherData;
  maximumEffect: 'allow' | 'ask' | 'deny';
};
export type AuthorityEnvelopeData = Obj & { rules: AuthorityRuleData[] };
export type PolicyStateData = Obj & {
  id: string;
  description?: string;
  fields: string[];
};
export type QuotaData = Obj & { maxInstances?: number; maxConcurrent?: number };
export type QuotaSpecData = Obj & { team?: QuotaData; members?: QuotaData };
export type CapabilityPolicyData = Record<string, 'allow' | 'deny'>;
export type MetadataData = Record<string, string>;
export type V3CoreData = Obj & {
  schemaVersion: 3;
  blueprintId: string;
  revision: string;
  displayName?: string;
  description?: string;
  leader: TemplateData;
  members: TemplateData[];
  requirements: CapabilityRequirementData[];
  teamRequirements?: RequirementData[];
  teamEnvelope?: EnvelopeData;
  memberEnvelopes: MemberEnvelopeData[];
  permissionMutationEnvelope: AuthorityEnvelopeData;
  teamHardEnvelope: AuthorityEnvelopeData;
  policyStates: PolicyStateData[];
  quotas?: QuotaSpecData;
  capabilityPolicy?: CapabilityPolicyData;
  metadata: MetadataData;
};

export function requiredField(source: Obj, key: string, path: string): unknown {
  if (!Object.hasOwn(source, key) || source[key] === undefined) {
    invalid(`${path}.${key}`, `missing required field '${key}'`);
  }
  return source[key];
}

export function optionalField(source: Obj, key: string): unknown {
  if (!Object.hasOwn(source, key) || source[key] === undefined) return undefined;
  return source[key];
}

export function cleanString(value: unknown, path: string, maxLength: number, multiline = false): string {
  if (typeof value !== 'string') invalid(path, 'must be a string');
  if (value.length > maxLength) invalid(path, `exceeds maximum length ${maxLength}`);
  if ((multiline ? PROSE_CONTROL : CONTROL).test(value)) invalid(path, 'contains control characters');
  const trimmed = value.trim();
  if (trimmed.length === 0) invalid(path, 'must not be empty');
  return trimmed;
}

export function parseTemplateIdValue(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length > 64 || !TEMPLATE_ID_PATTERN.test(value)) {
    invalid(path, 'must be a lowercase template slug of at most 64 characters', 'INVALID_TEMPLATE_ID');
  }
  return value;
}

function parseModelPreference(value: unknown, path: string): string {
  const token = cleanString(value, path, 128, false);
  const separator = token.indexOf('/');
  if (WHITESPACE.test(token) || separator === 0 || separator === token.length - 1) {
    invalid(path, 'is not a legal model preference token');
  }
  return token;
}

function parsePermissionPath(value: unknown, path: string): string {
  if (typeof value !== 'string') invalid(path, 'must be a non-empty string');
  if (CONTROL.test(value)) invalid(path, 'contains control characters');
  if (value.trim() !== value) invalid(path, 'path must not contain leading or trailing whitespace');
  const normalized = value;
  if (normalized.length === 0) invalid(path, 'must not be empty');
  if (normalized.length > 1024) invalid(path, 'exceeds maximum length 1024');
  return normalized;
}

function parseAllowDeny(value: unknown, path: string): AllowDenyData {
  const source = record(value, path);
  const kind = source['kind'];
  if (kind !== 'allow' && kind !== 'deny') invalid(`${path}.kind`, "must be 'allow' or 'deny'");
  if (kind === 'deny') {
    for (const key of Object.keys(source)) {
      if (key !== 'kind') invalid(`${path}.${key}`, 'deny entries must not have extra fields');
    }
    return { kind: 'deny' };
  }
  const items = list(requiredField(source, 'items', path), `${path}.items`).map((item, index) => {
    if (typeof item !== 'string' || item.length === 0 || item.length > 128) {
      invalid(`${path}.items[${index}]`, 'must be a non-empty string of at most 128 characters');
    }
    return item;
  });
  for (const key of Object.keys(source)) {
    if (key !== 'kind' && key !== 'items') {
      invalid(`${path}.${key}`, 'allow entries must not have extra fields');
    }
  }
  return { kind: 'allow', items };
}

function parseBuiltinToolDeny(items: unknown[], path: string): string[] {
  return items.map((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (typeof item !== 'string' || item.length === 0 || item.length > 128) {
      invalid(itemPath, 'must be a non-empty string of at most 128 characters');
    }
    if (CONTROL.test(item)) invalid(itemPath, 'must not contain control characters');
    if (WHITESPACE.test(item)) invalid(itemPath, 'must not contain whitespace');
    if (TOOL_INVISIBLE.test(item)) invalid(itemPath, 'must not contain invisible or format characters');
    return item;
  });
}

function parsePermissionResource(value: unknown, path: string): PermissionResourceData {
  const source = record(value, path);
  const kind = oneOf(requiredField(source, 'kind', path), `${path}.kind`, PERMISSION_RESOURCE_KINDS);
  if (kind === 'any') {
    for (const key of Object.keys(source)) {
      if (key !== 'kind') invalid(`${path}.${key}`, "resource kind 'any' must not carry extra fields");
    }
    return { kind: 'any' };
  }
  record(value, path, ['kind', 'path']);
  const normalized = parsePermissionPath(requiredField(source, 'path', path), `${path}.path`);
  return kind === 'subtree' ? { kind: 'subtree', path: normalized } : { kind: 'exact', path: normalized };
}

function parsePermissionRule(
  value: unknown,
  path: string,
  lane: 'allow' | 'ask' | 'deny',
  role: 'leader' | 'member',
): PermissionRuleData {
  const source = record(value, path, PERMISSION_RULE_FIELDS);
  const tool = oneOf(requiredField(source, 'tool', path), `${path}.tool`, PERMISSION_TOOLS);
  const resource = parsePermissionResource(requiredField(source, 'resource', path), `${path}.resource`);
  const shell = tool === 'bash' || tool === 'pwsh';
  if (shell && resource.kind === 'exact') {
    invalid(`${path}.resource.kind`, `${tool} does not accept an exact resource`);
  }
  if (shell && resource.kind === 'subtree') {
    invalid(`${path}.resource.kind`, `${tool} does not accept a subtree resource`);
  }
  if (shell && resource.kind === 'any' && lane === 'allow' && role !== 'leader') {
    invalid(`${path}.resource.kind`, `member templates do not accept a positive whole-tool ${tool} allow rule`);
  }
  return { tool, resource };
}

function parsePermissionPolicy(
  value: unknown,
  path: string,
  role: 'leader' | 'member',
): PermissionPolicyData {
  const source = record(value, path, PERMISSION_POLICY_FIELDS);
  const fallback = oneOf(requiredField(source, 'default', path), `${path}.default`, PERMISSION_DEFAULTS);
  const parseLane = (name: 'allow' | 'ask' | 'deny'): PermissionRuleData[] => {
    const items = list(requiredField(source, name, path), `${path}.${name}`);
    return items.map((item, index) =>
      parsePermissionRule(item, `${path}.${name}[${index}]`, name, role),
    );
  };
  return { default: fallback, allow: parseLane('allow'), ask: parseLane('ask'), deny: parseLane('deny') };
}

function parseCapabilities(value: unknown, path: string, role: 'leader' | 'member'): CapabilitiesData {
  const source = record(value, path, CAPABILITY_FIELDS);
  const teamTools = parseAllowDeny(requiredField(source, 'teamTools', path), `${path}.teamTools`);
  const skills = parseAllowDeny(requiredField(source, 'skills', path), `${path}.skills`);
  const mcp = parseAllowDeny(requiredField(source, 'mcp', path), `${path}.mcp`);
  const builtinToolDeny = parseBuiltinToolDeny(
    list(requiredField(source, 'builtinToolDeny', path), `${path}.builtinToolDeny`),
    `${path}.builtinToolDeny`,
  );
  const permissionsRaw = optionalField(source, 'permissions');
  const permissions = permissionsRaw === undefined
    ? undefined
    : parsePermissionPolicy(permissionsRaw, `${path}.permissions`, role);
  return {
    teamTools,
    builtinToolDeny,
    skills,
    mcp,
    ...(permissions !== undefined ? { permissions } : {}),
  };
}

export function parseTemplate(value: unknown, path: string, role: 'leader' | 'member'): TemplateData {
  const source = record(value, path, TEMPLATE_FIELDS);
  const templateId = parseTemplateIdValue(requiredField(source, 'templateId', path), `${path}.templateId`);
  const displayNameRaw = optionalField(source, 'displayName');
  const displayName = displayNameRaw === undefined
    ? undefined
    : cleanString(displayNameRaw, `${path}.displayName`, 128, false);
  const descriptionRaw = optionalField(source, 'description');
  const description = descriptionRaw === undefined
    ? undefined
    : cleanString(descriptionRaw, `${path}.description`, 4096, true);
  const persona = cleanString(requiredField(source, 'persona', path), `${path}.persona`, 32768, true);
  const modelPreferenceRaw = optionalField(source, 'modelPreference');
  const modelPreference = modelPreferenceRaw === undefined
    ? undefined
    : parseModelPreference(modelPreferenceRaw, `${path}.modelPreference`);
  const contextPolicyRaw = optionalField(source, 'contextPolicy');
  const contextPolicy = contextPolicyRaw === undefined
    ? undefined
    : cleanString(contextPolicyRaw, `${path}.contextPolicy`, 64, false);
  const capabilitiesRaw = optionalField(source, 'capabilities');
  const capabilities = capabilitiesRaw === undefined
    ? undefined
    : parseCapabilities(capabilitiesRaw, `${path}.capabilities`, role);
  const requirementsRaw = optionalField(source, 'requirements');
  const requirements = requirementsRaw === undefined
    ? undefined
    : parseV2Requirements(requirementsRaw, `${path}.requirements`);
  return {
    templateId,
    ...(displayName !== undefined ? { displayName } : {}),
    ...(description !== undefined ? { description } : {}),
    persona,
    ...(modelPreference !== undefined ? { modelPreference } : {}),
    ...(contextPolicy !== undefined ? { contextPolicy } : {}),
    ...(capabilities !== undefined ? { capabilities } : {}),
    ...(requirements !== undefined ? { requirements } : {}),
  };
}

export function parseCapabilityRequirement(value: unknown, path: string): CapabilityRequirementData {
  const source = record(value, path, CAPABILITY_REQUIREMENT_FIELDS);
  const domain = requiredField(source, 'domain', path);
  if (typeof domain !== 'string' || domain.length > 64 || !DOMAIN_PATTERN.test(domain)) {
    invalid(`${path}.domain`, 'must be a lowercase slug of at most 64 characters');
  }
  const name = requiredField(source, 'name', path);
  if (typeof name !== 'string' || name.length > 128 || !REQUIREMENT_NAME_PATTERN.test(name)) {
    invalid(`${path}.name`, 'must be a lowercase slug of at most 128 characters');
  }
  const optionalRaw = optionalField(source, 'optional');
  let optional = false;
  if (optionalRaw !== undefined) {
    if (typeof optionalRaw !== 'boolean') invalid(`${path}.optional`, 'must be a boolean');
    optional = optionalRaw;
  }
  return { domain, name, optional };
}

function parseV2Requirement(value: unknown, path: string): RequirementData {
  const source = record(value, path, V2_REQUIREMENT_FIELDS);
  const requirementId = requiredField(source, 'requirementId', path);
  if (
    typeof requirementId !== 'string'
    || requirementId.length === 0
    || requirementId.length > 128
    || !REQUIREMENT_NAME_PATTERN.test(requirementId)
  ) {
    invalid(`${path}.requirementId`, 'must be a lowercase slug of at most 128 characters');
  }
  const type = oneOf(requiredField(source, 'type', path), `${path}.type`, REQUIREMENT_TYPES);
  const subjectItems = list(requiredField(source, 'subjects', path), `${path}.subjects`);
  if (subjectItems.length === 0) invalid(`${path}.subjects`, 'must be a non-empty array');
  const subjects = subjectItems.map((item, index) => {
    if (
      typeof item !== 'string'
      || item.length === 0
      || item.length > 128
      || !REQUIREMENT_NAME_PATTERN.test(item)
    ) {
      invalid(`${path}.subjects[${index}]`, 'must be a lowercase slug of at most 128 characters');
    }
    return item;
  });
  unique(subjects, `${path}.subjects`);
  if (type === 'persona') {
    for (const subject of subjects) {
      if (subject !== 'standard') invalid(`${path}.subjects`, 'persona subjects must be required persona kinds');
    }
  }
  const completeRaw = optionalField(source, 'complete');
  let complete = false;
  if (completeRaw !== undefined) {
    if (typeof completeRaw !== 'boolean') invalid(`${path}.complete`, 'must be a boolean');
    complete = completeRaw;
  }
  return { requirementId, type, subjects, complete };
}

export function parseV2Requirements(value: unknown, path: string): RequirementData[] {
  const requirements = list(value, path).map((item, index) =>
    parseV2Requirement(item, `${path}[${index}]`),
  );
  unique(requirements.map((requirement) => requirement.requirementId), path);
  return requirements;
}

export function parseEnvelope(value: unknown, path: string): EnvelopeData {
  const source = record(value, path, ENVELOPE_FIELDS);
  const parseList = (field: 'allow' | 'deny'): string[] => {
    const raw = optionalField(source, field);
    if (raw === undefined) return [];
    return list(raw, `${path}.${field}`).map((item, index) => {
      if (
        typeof item !== 'string'
        || item.length > 128
        || !ENVELOPE_OPERATION_PATTERN.test(item)
      ) {
        invalid(`${path}.${field}[${index}]`, 'must be a lowercase operation token of at most 128 characters');
      }
      return item;
    });
  };
  const allow = parseList('allow');
  const deny = parseList('deny');
  const denied = new Set(deny);
  for (const operation of allow) {
    if (denied.has(operation)) {
      invalid(`${path}.allow`, `operation '${operation}' appears in both allow and deny`);
    }
  }
  return { allow, deny };
}

export function parseAuthorityEnvelope(
  value: unknown,
  path: string,
  carrier: string,
): AuthorityEnvelopeData {
  const source = record(value, path, AUTHORITY_ENVELOPE_FIELDS);
  const ruleItems = list(requiredField(source, 'rules', path), `${path}.rules`);
  const rules: AuthorityRuleData[] = [];
  const pairKeys: string[] = [];
  ruleItems.forEach((item, index) => {
    const rulePath = `${path}.rules[${index}]`;
    const rule = record(item, rulePath, AUTHORITY_RULE_FIELDS);
    const operationClass = oneOf(
      requiredField(rule, 'operationClass', rulePath),
      `${rulePath}.operationClass`,
      PERMISSION_TOOLS,
    );
    const maximumEffect = oneOf(
      requiredField(rule, 'maximumEffect', rulePath),
      `${rulePath}.maximumEffect`,
      AUTHORITY_EFFECTS,
    );
    const matcherPath = `${rulePath}.matcher`;
    const matcherSource = record(requiredField(rule, 'matcher', rulePath), matcherPath);
    const kind = oneOf(requiredField(matcherSource, 'kind', matcherPath), `${matcherPath}.kind`, AUTHORITY_MATCHER_KINDS);
    const shell = operationClass === 'bash' || operationClass === 'pwsh';
    let matcher: AuthorityMatcherData;
    if (shell) {
      record(matcherSource, matcherPath, ['kind', 'fingerprint']);
      if (kind !== 'fingerprint') {
        invalid(`${matcherPath}.kind`, `${operationClass} requires a fingerprint matcher`);
      }
      const fingerprint = requiredField(matcherSource, 'fingerprint', matcherPath);
      if (typeof fingerprint !== 'string' || fingerprint.trim().length === 0) {
        invalid(`${matcherPath}.fingerprint`, 'must be a non-empty string');
      }
      if (CONTROL.test(fingerprint)) invalid(`${matcherPath}.fingerprint`, 'contains control characters');
      if (fingerprint.length > 256) invalid(`${matcherPath}.fingerprint`, 'exceeds maximum length 256');
      matcher = { kind: 'fingerprint', fingerprint };
    } else {
      record(matcherSource, matcherPath, ['kind', 'path']);
      if (kind === 'fingerprint') {
        invalid(`${matcherPath}.kind`, `${operationClass} requires an exact or subtree path matcher`);
      }
      const normalized = parsePermissionPath(
        requiredField(matcherSource, 'path', matcherPath), `${matcherPath}.path`,
      );
      matcher = kind === 'subtree'
        ? { kind: 'subtree', path: normalized }
        : { kind: 'exact', path: normalized };
    }
    const identity = matcher.kind === 'fingerprint' ? matcher.fingerprint : matcher.path;
    pairKeys.push(`${operationClass}\u0000${kind}\u0000${identity}`);
    rules.push({ operationClass, matcher, maximumEffect });
  });
  unique(pairKeys, path);
  return { rules };
}
