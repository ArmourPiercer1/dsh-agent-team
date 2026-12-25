import { createHash } from 'node:crypto'
import { decodeBlueprint } from '@dsh-agent-team/domain'
import type { Host } from '@dsh-agent-team/dsh-adapter'
import type { Repository, Transaction } from '@dsh-agent-team/storage'
import { createBlueprintCatalog, previewBlueprint, type BlueprintPreview } from './catalog.ts'
import { isRecord } from './config.ts'
import { selectTemplateModel, type ModelRoute } from './model-selection.ts'
import { planExternalTools, verifyExternalToolPlan, type PlannedExternalTool } from './declared-tools.ts'

export type Plan = Readonly<{
  preview: BlueprintPreview
  choices: readonly (ModelRoute & { templateId: string })[]
  externalTools: readonly PlannedExternalTool[]
  digest: string
}>

type Inventory = {
  agentDefaultModel: { currentSelection(): ModelRoute | undefined }
  llm: {
    listProviders(): readonly { id: string }[]
    listModels(provider: string): Promise<readonly { provider: string; id: string }[]>
  }
}
function inventory(host: Host): host is Host & Inventory {
  const defaults: unknown = Reflect.get(host, 'agentDefaultModel')
  const llm: unknown = Reflect.get(host, 'llm')
  return isRecord(defaults) && typeof defaults.currentSelection === 'function' &&
    isRecord(llm) && typeof llm.listProviders === 'function' && typeof llm.listModels === 'function'
}

export function choiceOf(plan: Plan, template: string): ModelRoute {
  const choice = plan.choices.find(item => item.templateId === template)
  if (!choice) throw new Error('unknown Team template')
  return { provider: choice.provider, model: choice.model }
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (isRecord(value)) {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]))
  }
  return value
}

function planFor(preview: BlueprintPreview, choices: Plan['choices'], externalTools: readonly PlannedExternalTool[]): Plan {
  // Empty external-tool declarations keep the original plan digest so teams
  // created before this field existed remain valid.
  const digest = createHash('sha256')
    .update(JSON.stringify([preview.bytesHash, choices, ...(externalTools.length ? [stable(externalTools)] : [])]))
    .digest('hex')
  return Object.freeze({ preview, choices: Object.freeze(choices), externalTools: Object.freeze(externalTools), digest })
}

// A missing preference explicitly selects the current host default at creation.
// No client-provided route or credential is accepted. Reopening uses the saved
// choice and rechecks availability even if the host default has changed.
export async function planTeam(host: Host, source: string, saved?: Plan): Promise<Plan> {
  const preview = previewBlueprint(source)
  if (!inventory(host)) throw new Error('TEAM_MODELS_UNAVAILABLE')
  const blueprint = decodeBlueprint(source)
  const externalTools = saved
    ? verifyExternalToolPlan(host, blueprint, saved.externalTools ?? [])
    : planExternalTools(host, blueprint)
  const defaults = saved ? choiceOf(saved, preview.templates[0]!.templateId) : host.agentDefaultModel.currentSelection()
  if (!defaults?.provider || !defaults.model) throw new Error('TEAM_MODEL_REQUIRED')
  const defaultRoute = { provider: defaults.provider, model: defaults.model }
  const providers = new Set(host.llm.listProviders().map(p => p.id))
  const needed = new Set([defaultRoute.provider])
  const requested = preview.templates.map(({ templateId, modelPreference }) => {
    const savedChoice = saved && choiceOf(saved, templateId)
    const route = savedChoice ?? defaultRoute
    const preference = savedChoice || modelPreference === null
      ? route.provider + '/' + route.model
      : modelPreference
    const slash = preference.indexOf('/')
    if (slash > 0) needed.add(preference.slice(0, slash))
    return { templateId, modelPreference: preference }
  })
  const trustedRoutes: ModelRoute[] = []
  for (const provider of needed) {
    if (!providers.has(provider)) throw new Error('TEAM_MODEL_PROVIDER_UNAVAILABLE')
    for (const row of await host.llm.listModels(provider)) {
      if (row.provider === provider) trustedRoutes.push({ provider, model: row.id })
    }
  }
  const choices = requested.map(template => {
    const { selected } = selectTemplateModel({ template, trustedRoutes, defaultRoute })
    return Object.freeze({ templateId: template.templateId, ...selected })
  })
  const result = planFor(preview, choices, externalTools)
  if (saved && result.digest !== saved.digest) throw new Error('saved Team plan changed')
  return result
}

const subject = (team: string) => 'dsh.team-plan.v1:' + team

function readExternalTools(value: unknown): readonly PlannedExternalTool[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('invalid saved external tool registration')
  return value.map((item, index) => {
    if (!isRecord(item) || typeof item['name'] !== 'string' || typeof item['source'] !== 'string' ||
        (item['effect'] !== 'read' && item['effect'] !== 'write' && item['effect'] !== 'network' && item['effect'] !== 'no-persistent-effect') ||
        (item['constraintMethod'] !== 'fs' && item['constraintMethod'] !== 'subprocess' && item['constraintMethod'] !== 'pty' && item['constraintMethod'] !== 'none') ||
        (item['authorization'] !== 'allow' && item['authorization'] !== 'ask' && item['authorization'] !== 'deny') ||
        (item['fingerprint'] !== null && typeof item['fingerprint'] !== 'string') ||
        (item['io'] !== undefined && !isRecord(item['io']))) {
      throw new Error(`invalid saved external tool registration at index ${index}`)
    }
    return Object.freeze({ ...item }) as PlannedExternalTool
  })
}

export function savePlan(tx: Transaction, team: string, plan: Plan): void {
  tx.create(subject(team), {
    digest: plan.digest,
    choices: plan.choices,
    ...(plan.externalTools.length ? { externalTools: plan.externalTools } : {}),
  })
}

export function readPlan(repository: Repository, team: string): Plan {
  const { blueprint } = createBlueprintCatalog(repository).restore(team)
  const preview = previewBlueprint(blueprint.source)
  const row = repository.transaction(tx => tx.get(subject(team)))
  if (!row || row.pending || row.revision !== 1 || row.appliedRevision !== 1 ||
      !Array.isArray(row.value.choices) || row.value.choices.length !== preview.templates.length) {
    throw new Error('invalid Team plan')
  }
  const choices = preview.templates.map(({ templateId }, index) => {
    const choice: unknown = (row.value.choices as readonly unknown[])[index]
    if (!isRecord(choice) || choice.templateId !== templateId ||
        typeof choice.provider !== 'string' || typeof choice.model !== 'string') throw new Error('invalid saved model')
    return Object.freeze({ templateId, provider: choice.provider, model: choice.model })
  })
  const externalTools = readExternalTools(row.value.externalTools)
  const result = planFor(preview, choices, externalTools)
  if (result.digest !== row.value.digest) throw new Error('invalid saved Team plan')
  return result
}
