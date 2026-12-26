import type { DiagnosticReport, Requests } from '@dsh-agent-team/contracts'
import { teamDispatcher } from '@dsh-agent-team/remote'
import type { ActiveSession } from './active-session.ts'
import { mutation } from './change.ts'
import type { TeamSpace } from './team-space.ts'

// Operation names, input keys and response values must agree with the browser.
// Every field arrives as unknown until the operation validates it.
type Command = {
  [Name in keyof Requests]: {
    name: Name
    fields: readonly (keyof Requests[Name][0] & string)[]
    optional?: readonly (keyof Requests[Name][0] & string)[]
    run(input: Readonly<Record<string, unknown>>, current: () => boolean): Promise<Requests[Name][1]>
  }
}[keyof Requests]

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) throw new Error('invalid Team text')
  return value
}
function target(data: Readonly<Record<string, unknown>>) {
  return { workspace: text(data.workspace), team: text(data.team) }
}
function opened(active: ActiveSession) {
  return { team: active.record.entry.team, sessionId: active.channel.binding.sessionId }
}

function ownerCommands(space: TeamSpace, inspect?: () => Promise<DiagnosticReport>) {
  return [
    {
      name: 'diagnostics', fields: [],
      async run(_data, current) {
        if (!current() || !inspect) throw new Error('Team diagnostics unavailable')
        const report = await inspect()
        if (!current()) throw new Error('Team operation cancelled')
        return report
      },
    },
    {
      name: 'workspaces', fields: [], optional: ['sessionId'],
      async run(data, current) {
        return space.workspaces(current, data.sessionId === undefined ? undefined : text(data.sessionId))
      },
    },
    {
      name: 'identify', fields: ['sessionId'],
      run(data, current) { return space.identify(text(data.sessionId), current) },
    },
    {
      name: 'compatibility', fields: ['sessionId'],
      async run(data, current) { return space.compatibility(text(data.sessionId), current) },
    },
    {
      name: 'archived', fields: ['workspace'],
      async run(data, current) { return space.archived(text(data.workspace), current) },
    },
    {
      name: 'list', fields: ['workspace'], optional: ['after'],
      async run(data, current) {
        const { after } = data
        if (after !== undefined && (typeof after !== 'number' || !Number.isSafeInteger(after) || after < 0)) {
          throw new Error('invalid Team cursor')
        }
        const page = await space.list(text(data.workspace), current, after)
        return { ...page, items: page.items.map(({ team, name, leaderSessionId }) => ({ team, name, leaderSessionId })) }
      },
    },
    {
      name: 'preview', fields: ['source', 'workspace'],
      async run(data) { return space.preview(text(data.source), text(data.workspace)) },
    },
    {
      name: 'create', fields: ['workspace', 'name', 'source', 'digest'],
      async run(data, current) {
        return opened(await space.create({
          workspace: text(data.workspace), name: text(data.name),
          source: text(data.source), digest: text(data.digest),
        }, current))
      },
    },
    {
      name: 'hire', fields: ['workspace', 'team', 'template', 'revision'],
      async run(data, current) {
        const { revision } = data
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
          throw new Error('invalid Team revision')
        }
        const template = text(data.template)
        const leader = await space.open(target(data), current)
        const member = await space.hire(leader, template, current, revision)
        return { member: member.channel.binding.member }
      },
    },
    {
      name: 'member-life', fields: ['workspace', 'team', 'member', 'operation', 'revision', 'requestId'],
      async run(data, current) {
        const { operation, revision } = data
        if ((operation !== 'archive' && operation !== 'restore') ||
            typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
          throw new Error('invalid member operation')
        }
        const member = text(data.member), commandId = 'owner-' + text(data.requestId)
        const leader = await space.open(target(data), current)
        return space.memberLife(leader, { member, commandId, action: operation, expectedRevision: revision }, current)
      },
    },
    {
      name: 'permissions', fields: ['workspace', 'team', 'member'],
      run(data, current) {
        return space.permissions(target(data), text(data.member), current)
      },
    },
    {
      name: 'change', fields: ['workspace', 'team', 'member', 'change'],
      async run(data, current) {
        const member = await space.recipient(target(data), text(data.member), current)
        if (!member) throw new Error('member permissions unavailable')
        return mutation(member.scope, member, { kind: 'owner', current }, data.change)
      },
    },
    {
      name: 'review', fields: ['workspace', 'team', 'member', 'id'],
      run(data, current) {
        return space.review(target(data), text(data.member), text(data.id), current)
      },
    },
    {
      name: 'decide', fields: ['workspace', 'team', 'member', 'id', 'revision', 'digest', 'decision'],
      run(data, current) {
        const { revision, decision } = data
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 ||
          (decision !== 'approve' && decision !== 'deny')) throw new Error('invalid decision')
        return space.decide(target(data), text(data.member), text(data.id), revision, text(data.digest), decision, current)
      },
    },
    {
      name: 'show', fields: ['workspace', 'team'],
      async run(data, current) { return space.dashboard(target(data), current) },
    },
    {
      name: 'open', fields: ['workspace', 'team'], optional: ['member'],
      async run(data, current) {
        return opened(await space.open(target(data), current,
          data.member === undefined ? undefined : text(data.member)))
      },
    },
    {
      name: 'skills', fields: ['workspace', 'team'],
      run(data, current) { return space.skillStatus(target(data), current) },
    },
    {
      name: 'skill-library-set', fields: ['workspace', 'team', 'revision', 'library'],
      async run(data, current) {
        const revision = data.revision
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
          throw new Error('invalid skill revision')
        }
        return space.skillLibrarySet(target(data), data.library, revision, current, { kind: 'owner' })
      },
    },
    {
      name: 'skill-library-remove', fields: ['workspace', 'team', 'revision', 'library'],
      async run(data, current) {
        const revision = data.revision
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
          throw new Error('invalid skill revision')
        }
        return space.skillLibraryRemove(target(data), text(data.library), revision, current, { kind: 'owner' })
      },
    },
    {
      name: 'member-skill-change',
      fields: ['workspace', 'team', 'revision', 'member', 'library', 'name', 'action'],
      async run(data, current) {
        const { revision, action } = data
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
          throw new Error('invalid skill revision')
        }
        if (action !== 'mount' && action !== 'update' && action !== 'unmount') {
          throw new Error('invalid member skill action')
        }
        return space.memberSkillChange(target(data), {
          member: text(data.member),
          library: text(data.library),
          name: text(data.name),
          action,
        }, revision, current, { kind: 'owner' })
      },
    },
  ] satisfies Command[]
}

export type TeamOwnerAction = Readonly<{
  name: string
  fields: readonly string[]
  optional: readonly string[]
}>

export function teamCommands(space: TeamSpace, inspect?: () => Promise<DiagnosticReport>) {
  return teamDispatcher(ownerCommands(space, inspect))
}

export function teamCommandSummary(
  space: TeamSpace,
  inspect?: () => Promise<DiagnosticReport>,
): readonly TeamOwnerAction[] {
  return ownerCommands(space, inspect).map(({ name, fields, optional }) => ({
    name,
    fields: [...fields],
    optional: [...(optional ?? [])],
  }))
}
