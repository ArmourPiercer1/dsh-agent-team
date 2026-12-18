import { decode4 } from './version4.ts'
import { identifier, invalid, list, oneOf, record } from './fields.ts'
import type { Obj, Stage } from './fields.ts'

const SCHEMA_VERSION = 5
const REVIEW_ROUTING_FIELDS = [
  'enabled',
  'officerTemplateId',
  'ordinaryToolApprovals',
  'whenOfficerUnavailable',
] as const
const ORDINARY_TOOL_APPROVAL_FIELDS = ['default', 'leaderExceptions'] as const
const LEADER_EXCEPTION_FIELDS = ['memberTemplateId', 'tool'] as const
const TOOL_COORDINATE_FIELDS = ['owner', 'name'] as const
const ORDINARY_DEFAULTS = ['officer'] as const
const WHEN_OFFICER_UNAVAILABLE = ['hold', 'leader'] as const

type ToolCoordinate = {
  readonly owner: string
  readonly name: string
}

type TemplateIdentity = {
  readonly leaderId: string
  readonly memberIds: ReadonlySet<string>
}

function assertVersion(raw: Obj): void {
  const version = raw['schemaVersion']
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    invalid(
      '$.schemaVersion',
      'the v5 grammar requires an integer schemaVersion',
      'SCHEMA_VERSION_UNSUPPORTED',
    )
  }
  if (version !== SCHEMA_VERSION) {
    invalid(
      '$.schemaVersion',
      `the v5 authoring grammar accepts only ${String(SCHEMA_VERSION)}, got ${String(version)}`,
      'SCHEMA_VERSION_MISMATCH',
    )
  }
}

function readTemplateIdentity(core: Obj): TemplateIdentity {
  const leader = record(core['leader'], '$.leader')
  const leaderId = identifier(leader['templateId'], '$.leader.templateId')
  const rawMembers = list(core['members'], '$.members')
  const memberIds = new Set<string>()
  for (const [index, rawMember] of rawMembers.entries()) {
    const path = `$.members[${String(index)}]`
    const member = record(rawMember, path)
    memberIds.add(identifier(member['templateId'], `${path}.templateId`))
  }
  return { leaderId, memberIds }
}

function readToolCoordinate(raw: unknown, path: string): ToolCoordinate {
  const tool = record(raw, path, TOOL_COORDINATE_FIELDS)
  return {
    owner: identifier(tool['owner'], `${path}.owner`),
    name: identifier(tool['name'], `${path}.name`),
  }
}

function readReviewRouting(raw: unknown, core: Obj): Obj {
  const path = '$.reviewRouting'
  const routing = record(raw, path, REVIEW_ROUTING_FIELDS)
  const { leaderId, memberIds } = readTemplateIdentity(core)

  if (routing['enabled'] !== true) {
    invalid(
      `${path}.enabled`,
      'a present reviewRouting block must declare enabled: true; omit the block to keep routing off',
    )
  }

  const officerTemplateId = identifier(
    routing['officerTemplateId'],
    `${path}.officerTemplateId`,
  )
  if (officerTemplateId === leaderId) {
    invalid(
      `${path}.officerTemplateId`,
      `officerTemplateId '${officerTemplateId}' must name a MemberTemplate, not the LeaderTemplate`,
    )
  }
  if (!memberIds.has(officerTemplateId)) {
    invalid(
      `${path}.officerTemplateId`,
      `officerTemplateId '${officerTemplateId}' does not name a MemberTemplate of this blueprint`,
    )
  }

  const ordinaryPath = `${path}.ordinaryToolApprovals`
  const ordinaryRaw = record(
    routing['ordinaryToolApprovals'],
    ordinaryPath,
    ORDINARY_TOOL_APPROVAL_FIELDS,
  )
  const defaultApproval = oneOf(
    ordinaryRaw['default'],
    `${ordinaryPath}.default`,
    ORDINARY_DEFAULTS,
  )
  const exceptionsPath = `${ordinaryPath}.leaderExceptions`
  const rawExceptions = list(ordinaryRaw['leaderExceptions'], exceptionsPath)
  const leaderExceptions: Obj[] = []
  const seen = new Set<string>()

  for (const [index, rawException] of rawExceptions.entries()) {
    const exceptionPath = `${exceptionsPath}[${String(index)}]`
    const exception = record(rawException, exceptionPath, LEADER_EXCEPTION_FIELDS)
    const memberTemplateId = identifier(
      exception['memberTemplateId'],
      `${exceptionPath}.memberTemplateId`,
    )
    if (!memberIds.has(memberTemplateId)) {
      invalid(
        `${exceptionPath}.memberTemplateId`,
        `memberTemplateId '${memberTemplateId}' does not name a MemberTemplate of this blueprint`,
      )
    }

    const tool = readToolCoordinate(exception['tool'], `${exceptionPath}.tool`)
    const key = JSON.stringify([memberTemplateId, tool.owner, tool.name])
    if (key === undefined || seen.has(key)) {
      invalid(
        exceptionPath,
        `duplicate leader exception for '${memberTemplateId}' and tool '${tool.owner}/${tool.name}'`,
      )
    }
    seen.add(key)
    leaderExceptions.push({ memberTemplateId, tool })
  }

  const whenOfficerUnavailable = oneOf(
    routing['whenOfficerUnavailable'],
    `${path}.whenOfficerUnavailable`,
    WHEN_OFFICER_UNAVAILABLE,
  )

  return {
    enabled: true,
    officerTemplateId,
    ordinaryToolApprovals: {
      default: defaultApproval,
      leaderExceptions,
    },
    whenOfficerUnavailable,
  }
}

export function decode5(raw: Obj): Stage {
  const input = record(raw, '$')
  assertVersion(input)

  const hasReviewRouting =
    Object.hasOwn(input, 'reviewRouting') && input['reviewRouting'] !== undefined
  const coreInput: Obj = { ...input, schemaVersion: 4 }
  delete coreInput['reviewRouting']
  const base = decode4(coreInput)

  const data: Obj = { ...base.data, schemaVersion: SCHEMA_VERSION }
  const hashable: Obj = { ...base.hashable, schemaVersion: SCHEMA_VERSION }

  if (hasReviewRouting) {
    const reviewRouting = readReviewRouting(input['reviewRouting'], base.data)
    data['reviewRouting'] = reviewRouting
    hashable['reviewRouting'] = reviewRouting
  }

  return { data, hashable }
}
