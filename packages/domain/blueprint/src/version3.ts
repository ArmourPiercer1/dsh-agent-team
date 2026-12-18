import type { Obj, Stage } from './fields.ts';
import { invalid, list, oneOf, record, unique } from './fields.ts';
import {
  cleanString,
  optionalField,
  parseAuthorityEnvelope,
  parseCapabilityRequirement,
  parseEnvelope,
  parseTemplate,
  parseTemplateIdValue,
  parseV2Requirements,
  requiredField,
  type CapabilityPolicyData,
  type MemberEnvelopeData,
  type MetadataData,
  type PolicyStateData,
  type QuotaData,
  type QuotaSpecData,
  type TemplateData,
  type V3CoreData,
} from './v3-fields.ts';
import { toHashable3 } from './v3-hash.ts';

const CONTROL = /[\u0000-\u001f\u007f]/;
const SPACE = /\s/;
const DOMAIN_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const POLICY_STATE_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const METADATA_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/;

const V3_TOP_LEVEL_FIELDS: readonly string[] = [
  'schemaVersion', 'blueprintId', 'revision', 'displayName', 'description',
  'leader', 'members', 'requirements', 'teamEnvelope', 'memberEnvelopes',
  'permissionMutationEnvelope', 'policyStates', 'quotas', 'capabilityPolicy',
  'metadata', 'teamRequirements', 'teamHardEnvelope',
];
const MEMBER_ENVELOPE_FIELDS: readonly string[] = ['templateId', 'envelope'];
const POLICY_STATE_FIELDS: readonly string[] = ['id', 'description', 'fields'];
const QUOTA_SPEC_FIELDS: readonly string[] = ['team', 'members'];
const QUOTA_FIELDS: readonly string[] = ['maxInstances', 'maxConcurrent'];
const POLICY_REFERENCEABLE_FIELDS: readonly string[] = [
  'leader', 'members', 'requirements', 'teamEnvelope', 'memberEnvelopes',
  'policyStates', 'quotas', 'capabilityPolicy', 'metadata', 'displayName', 'description',
];
const CAPABILITY_DECISIONS = ['allow', 'deny'] as const;

function rejectLegacy(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => rejectLegacy(item, `${path}[${index}]`));
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const source = value as Obj;
  for (const key of Object.keys(source)) {
    if (key === 'memberId') {
      invalid(`${path}.${key}`, 'legacy memberId is not accepted', 'LEGACY_MEMBER_ID_REJECTED');
    }
    rejectLegacy(source[key], `${path}.${key}`);
  }
}

function strictIdentifier(value: unknown, path: string, maxLength: number, code: string): string {
  if (typeof value !== 'string') invalid(path, 'must be a string', code);
  if (value.length === 0 || value.length > maxLength) {
    invalid(path, `must contain between 1 and ${maxLength} characters`, code);
  }
  if (CONTROL.test(value) || SPACE.test(value) || value.includes('@')) {
    invalid(path, "must not contain whitespace, control characters or '@'", code);
  }
  return value;
}

function optionalPositiveInteger(source: Obj, key: string, path: string): number | undefined {
  const raw = optionalField(source, key);
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || !Number.isSafeInteger(raw)) {
    invalid(`${path}.${key}`, 'must be a positive safe integer');
  }
  return raw;
}

function parseQuota(value: unknown, path: string): QuotaData {
  const source = record(value, path, QUOTA_FIELDS);
  const maxInstances = optionalPositiveInteger(source, 'maxInstances', path);
  const maxConcurrent = optionalPositiveInteger(source, 'maxConcurrent', path);
  if (maxInstances !== undefined && maxConcurrent !== undefined && maxConcurrent > maxInstances) {
    invalid(path, 'maxConcurrent must not exceed maxInstances');
  }
  return {
    ...(maxInstances !== undefined ? { maxInstances } : {}),
    ...(maxConcurrent !== undefined ? { maxConcurrent } : {}),
  };
}

function requireVersion3(raw: Obj): void {
  const version = requiredField(raw, 'schemaVersion', '$');
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    invalid('$.schemaVersion', 'schemaVersion must be a positive integer', 'SCHEMA_VERSION_UNSUPPORTED');
  }
  if (version !== 3) {
    invalid('$.schemaVersion', `unsupported blueprint schema version ${version}`, 'SCHEMA_VERSION_MISMATCH');
  }
}

function parsePeople(doc: Obj): { leader: TemplateData; members: TemplateData[] } {
  const leader = parseTemplate(requiredField(doc, 'leader', '$'), '$.leader', 'leader');
  const membersRaw = optionalField(doc, 'members');
  const memberItems = membersRaw === undefined ? [] : list(membersRaw, '$.members');
  const members = memberItems.map((item, index) =>
    parseTemplate(item, `$.members[${index}]`, 'member'),
  );
  unique([leader.templateId, ...members.map((member) => member.templateId)], '$.members');
  return { leader, members };
}

function parseRequirements(doc: Obj): V3CoreData['requirements'] {
  const requirementsRaw = optionalField(doc, 'requirements');
  const requirementItems = requirementsRaw === undefined
    ? []
    : list(requirementsRaw, '$.requirements');
  const requirements = requirementItems.map((item, index) =>
    parseCapabilityRequirement(item, `$.requirements[${index}]`),
  );
  unique(requirements.map((req) => `${req.domain}\u0000${req.name}`), '$.requirements');
  return requirements;
}

function parseTeamConstraints(doc: Obj): Pick<V3CoreData, 'teamRequirements' | 'teamEnvelope'> {
  const teamRequirementsRaw = optionalField(doc, 'teamRequirements');
  const teamRequirements = teamRequirementsRaw === undefined
    ? undefined
    : parseV2Requirements(teamRequirementsRaw, '$.teamRequirements');
  const teamEnvelopeRaw = optionalField(doc, 'teamEnvelope');
  const teamEnvelope = teamEnvelopeRaw === undefined
    ? undefined
    : parseEnvelope(teamEnvelopeRaw, '$.teamEnvelope');
  return {
    ...(teamRequirements !== undefined ? { teamRequirements } : {}),
    ...(teamEnvelope !== undefined ? { teamEnvelope } : {}),
  };
}

function parseMemberEnvelopes(
  doc: Obj,
  leader: TemplateData,
  members: readonly TemplateData[],
): MemberEnvelopeData[] {
  const memberEnvelopesRaw = optionalField(doc, 'memberEnvelopes');
  if (memberEnvelopesRaw === undefined) return [];
  const templateIds = new Set<string>([
    leader.templateId,
    ...members.map((member) => member.templateId),
  ]);
  const seenEnvelopeIds = new Set<string>();
  return list(memberEnvelopesRaw, '$.memberEnvelopes').map((item, index) => {
    const path = `$.memberEnvelopes[${index}]`;
    const entry = record(item, path, MEMBER_ENVELOPE_FIELDS);
    const templateId = parseTemplateIdValue(
      requiredField(entry, 'templateId', path), `${path}.templateId`,
    );
    if (!templateIds.has(templateId)) {
      invalid(`${path}.templateId`, `templateId '${templateId}' does not resolve to a declared template`);
    }
    if (seenEnvelopeIds.has(templateId)) {
      invalid(`${path}.templateId`, `duplicate memberEnvelopes entry for templateId '${templateId}'`);
    }
    seenEnvelopeIds.add(templateId);
    return {
      templateId,
      envelope: parseEnvelope(requiredField(entry, 'envelope', path), `${path}.envelope`),
    };
  });
}

function validateAskControls(
  members: readonly TemplateData[],
  memberEnvelopes: readonly MemberEnvelopeData[],
): void {
  const envelopeIndexes = new Map<string, number>();
  memberEnvelopes.forEach((entry, index) => envelopeIndexes.set(entry.templateId, index));
  for (const member of members) {
    const askRules = member.capabilities?.permissions?.ask ?? [];
    if (askRules.length === 0) continue;
    const entryIndex = envelopeIndexes.get(member.templateId);
    const decidable = entryIndex !== undefined
      && memberEnvelopes[entryIndex]?.envelope.allow.includes('request-control') === true;
    if (!decidable) {
      const path = entryIndex === undefined
        ? '$.memberEnvelopes'
        : `$.memberEnvelopes[${entryIndex}].envelope.allow`;
      const tools = [...new Set(askRules.map((rule) => rule.tool))];
      invalid(
        path,
        `member template '${member.templateId}' declares ask rules for ${tools.join(', ')} without 'request-control' in its envelope`,
        'MEMBER_ASK_WITHOUT_CONTROL',
      );
    }
  }
}

function parseAuthorityLimits(
  doc: Obj,
): Pick<V3CoreData, 'permissionMutationEnvelope' | 'teamHardEnvelope'> {
  const mutationEnvelopeRaw = requiredField(doc, 'permissionMutationEnvelope', '$');
  const hardEnvelopeRaw = requiredField(doc, 'teamHardEnvelope', '$');
  const permissionMutationEnvelope = parseAuthorityEnvelope(
    mutationEnvelopeRaw, '$.permissionMutationEnvelope', 'permissionMutationEnvelope',
  );
  const teamHardEnvelope = parseAuthorityEnvelope(
    hardEnvelopeRaw, '$.teamHardEnvelope', 'teamHardEnvelope',
  );
  return { permissionMutationEnvelope, teamHardEnvelope };
}

function parsePolicyStates(doc: Obj): PolicyStateData[] {
  const policyStatesRaw = optionalField(doc, 'policyStates');
  if (policyStatesRaw === undefined) return [];
  const seenPolicyStateIds = new Set<string>();
  return list(policyStatesRaw, '$.policyStates').map((item, index) => {
    const path = `$.policyStates[${index}]`;
    const state = record(item, path, POLICY_STATE_FIELDS);
    const idRaw = requiredField(state, 'id', path);
    if (typeof idRaw !== 'string' || idRaw.length > 64 || !POLICY_STATE_ID_PATTERN.test(idRaw)) {
      invalid(`${path}.id`, 'must be a lowercase slug of at most 64 characters');
    }
    if (seenPolicyStateIds.has(idRaw)) {
      invalid(`${path}.id`, `duplicate PolicyState id '${idRaw}'`);
    }
    seenPolicyStateIds.add(idRaw);
    const stateDescriptionRaw = optionalField(state, 'description');
    const stateDescription = stateDescriptionRaw === undefined
      ? undefined
      : cleanString(stateDescriptionRaw, `${path}.description`, 4096, true);
    const fieldsRaw = optionalField(state, 'fields');
    const fields = fieldsRaw === undefined
      ? []
      : list(fieldsRaw, `${path}.fields`).map((field, fieldIndex) => {
          if (typeof field !== 'string') invalid(`${path}.fields[${fieldIndex}]`, 'must be a string');
          if (!POLICY_REFERENCEABLE_FIELDS.includes(field)) {
            invalid(`${path}.fields[${fieldIndex}]`, `unknown policy-referenceable field '${field}'`);
          }
          return field;
        });
    unique(fields, `${path}.fields`);
    return {
      id: idRaw,
      ...(stateDescription !== undefined ? { description: stateDescription } : {}),
      fields,
    };
  });
}

function parseQuotas(doc: Obj): QuotaSpecData | undefined {
  const quotasRaw = optionalField(doc, 'quotas');
  if (quotasRaw === undefined) return undefined;
  const source = record(quotasRaw, '$.quotas', QUOTA_SPEC_FIELDS);
  const teamRaw = optionalField(source, 'team');
  const membersQuotaRaw = optionalField(source, 'members');
  return {
    ...(teamRaw !== undefined ? { team: parseQuota(teamRaw, '$.quotas.team') } : {}),
    ...(membersQuotaRaw !== undefined
      ? { members: parseQuota(membersQuotaRaw, '$.quotas.members') }
      : {}),
  };
}

function parseCapabilityPolicy(doc: Obj): CapabilityPolicyData | undefined {
  const capabilityPolicyRaw = optionalField(doc, 'capabilityPolicy');
  if (capabilityPolicyRaw === undefined) return undefined;
  const source = record(capabilityPolicyRaw, '$.capabilityPolicy');
  const policy: CapabilityPolicyData = {};
  for (const [domain, decision] of Object.entries(source)) {
    if (domain.length > 64 || !DOMAIN_PATTERN.test(domain)) {
      invalid(`$.capabilityPolicy.${domain}`, 'domain must be a lowercase slug');
    }
    policy[domain] = oneOf(decision, `$.capabilityPolicy.${domain}`, CAPABILITY_DECISIONS);
  }
  return policy;
}

function parseMetadata(doc: Obj): MetadataData {
  const metadataRaw = optionalField(doc, 'metadata');
  const metadata: MetadataData = {};
  if (metadataRaw === undefined) return metadata;
  const source = record(metadataRaw, '$.metadata');
  for (const [key, value] of Object.entries(source)) {
    if (key.length > 64 || !METADATA_KEY_PATTERN.test(key)) {
      invalid(`$.metadata.${key}`, 'metadata key is not valid');
    }
    if (typeof value !== 'string') invalid(`$.metadata.${key}`, 'metadata value must be a string');
    if (value.length > 4096) invalid(`$.metadata.${key}`, 'metadata value exceeds maximum length 4096');
    metadata[key] = value.trim();
  }
  return metadata;
}

export function decode3(raw: Obj): Stage {
  rejectLegacy(raw, '$');
  requireVersion3(raw);

  const doc = record(raw, 'TeamBlueprint', V3_TOP_LEVEL_FIELDS);
  const blueprintId = strictIdentifier(
    requiredField(doc, 'blueprintId', '$'), '$.blueprintId', 128, 'INVALID_BLUEPRINT_ID',
  );
  const revision = strictIdentifier(
    requiredField(doc, 'revision', '$'), '$.revision', 64, 'INVALID_BLUEPRINT_REVISION',
  );

  const displayNameRaw = optionalField(doc, 'displayName');
  const displayName = displayNameRaw === undefined
    ? undefined
    : cleanString(displayNameRaw, '$.displayName', 128, false);
  const descriptionRaw = optionalField(doc, 'description');
  const description = descriptionRaw === undefined
    ? undefined
    : cleanString(descriptionRaw, '$.description', 4096, true);

  const { leader, members } = parsePeople(doc);
  const requirements = parseRequirements(doc);
  const { teamRequirements, teamEnvelope } = parseTeamConstraints(doc);
  const memberEnvelopes = parseMemberEnvelopes(doc, leader, members);
  validateAskControls(members, memberEnvelopes);
  const { permissionMutationEnvelope, teamHardEnvelope } = parseAuthorityLimits(doc);
  const policyStates = parsePolicyStates(doc);
  const quotas = parseQuotas(doc);
  const capabilityPolicy = parseCapabilityPolicy(doc);
  const metadata = parseMetadata(doc);

  const data: V3CoreData = {
    schemaVersion: 3,
    blueprintId,
    revision,
    ...(displayName !== undefined ? { displayName } : {}),
    ...(description !== undefined ? { description } : {}),
    leader,
    members,
    requirements,
    ...(teamRequirements !== undefined ? { teamRequirements } : {}),
    ...(teamEnvelope !== undefined ? { teamEnvelope } : {}),
    memberEnvelopes,
    permissionMutationEnvelope,
    teamHardEnvelope,
    policyStates,
    ...(quotas !== undefined ? { quotas } : {}),
    ...(capabilityPolicy !== undefined ? { capabilityPolicy } : {}),
    metadata,
  };
  return { data, hashable: toHashable3(data) };
}
