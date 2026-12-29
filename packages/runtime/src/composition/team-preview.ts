import { createHash } from 'node:crypto'
import { decodeBlueprint, type Blueprint } from '@dsh-agent-team/domain'
import { compilePolicy, decide } from '@dsh-agent-team/policy'
import type { ToolInfo } from '@dsh-agent-team/contracts'
import type { Host } from '@dsh-agent-team/dsh-adapter'
import type { TeamRuntime } from './config.ts'
import { choiceOf, planTeam, type Plan } from './team-plan.ts'
import { teamPolicy } from './team-policy.ts'
import { roleInfo } from './team-roles.ts'
import { resolveExternalTools } from './declared-tools.ts'

export function blueprintDetails({ data }: Blueprint) {
  const { blueprintId, revision, displayName, description } = data
  if (typeof blueprintId !== 'string' || typeof revision !== 'string')
    throw new Error('invalid blueprint identity')
  return {
    blueprint: blueprintId,
    blueprintRevision: revision,
    title: typeof displayName === 'string' ? displayName : blueprintId,
    description: typeof description === 'string' ? description : '',
  }
}

export function profile(blueprint: Blueprint, plan: Plan, id: string) {
  const role = roleInfo(blueprint, id)
  const title = typeof role?.displayName === 'string' ? role.displayName : id
  return { id, title, ...choiceOf(plan, id) }
}

// Use the exact policy compiler the session will consume, without creating a
// session, running a command, or adopting the preview identity for a real call.
export function projectRoles(
  host: Host,
  runtime: TeamRuntime,
  workspace: string,
  blueprint: Blueprint,
  plan: Plan,
) {
  const externalTools = resolveExternalTools(host, blueprint, plan.externalTools)
  return plan.preview.templates.map(({ templateId: template, role }) => {
    const link = { team: 'preview', member: template, sessionId: 'preview', instanceId: 'preview', role }
    const scope = {
      link,
      template,
      workspace,
      blueprint,
      installation: runtime.installation,
      webAvailable: !!host.web,
      externalTools,
    }
    const result = compilePolicy(teamPolicy(scope, { revision: 1, generation: 1 }))
    if (!result.ok) throw new Error('TEAM_POLICY_UNAVAILABLE')
    const snapshot = result.value
    const tools = snapshot.tools.map(({ capability, read, write, hard }) => {
      const { key, executor, runtime: files } = capability
      const effect = executor === 'web' ? 'web' : 'execute'
      const access =
        executor === 'fs'
          ? null
          : decide(snapshot, { context: snapshot.context, key, effects: [{ effect }] }).verdict
      return {
        name: key.name,
        owner: key.owner,
        executor,
        access,
        read,
        write,
        sources: hard.map(row => row.source),
        runtime: files,
      }
    }) as ToolInfo[]
    if (role === 'member') {
      for (const tool of externalTools) {
        if (tool.constraintMethod !== 'none' || tool.authorization === 'deny') continue
        tools.push({
          name: tool.name,
          owner: tool.source,
          executor: 'none',
          access: 'allow',
          read: [],
          write: [],
          sources: ['external'],
          runtime: null,
        } as ToolInfo)
      }
    }
    return { ...profile(blueprint, plan, template), role, tools }
  })
}

export async function prepareTeam(host: Host, runtime: TeamRuntime, workspace: string, source: string) {
  const registered = () => host.workspaceRegistry?.list().some(entry => entry.path === workspace)
  if (!registered()) throw new Error('TEAM_WORKSPACE_UNAVAILABLE')
  const plan = await planTeam(host, source)
  if (!registered()) throw new Error('TEAM_WORKSPACE_UNAVAILABLE')
  const blueprint = decodeBlueprint(source)
  let roles
  try {
    roles = projectRoles(host, runtime, workspace, blueprint, plan)
  } catch {
    throw new Error('TEAM_POLICY_UNAVAILABLE')
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([workspace, plan.digest, roles]))
    .digest('hex')
  const { title, description } = blueprintDetails(blueprint)
  return {
    plan,
    summary: {
      digest,
      roles,
      choices: plan.choices,
      workspace,
      backend: blueprint.backend,
      title,
      description,
    },
  }
}
