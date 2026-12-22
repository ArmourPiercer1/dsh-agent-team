import { createHash } from 'node:crypto'
import { decide } from '@dsh-agent-team/policy'
import type { Region, Snapshot, Verdict } from '@dsh-agent-team/policy'
import type { GuardConfig } from './config.ts'

type GuardTool = Snapshot['tools'][number]
type RegionKey = readonly [string, readonly string[]]
type Resolved = Readonly<{ name: string; tool: GuardTool; read: readonly RegionKey[]; write: readonly RegionKey[]; execute: Verdict | null; web: Verdict | null }>
export type SandboxAvailability = Readonly<{ bwrap: boolean; unshare: boolean }>
const cmp = (left: string, right: string): number => left < right ? -1 : left > right ? 1 : 0
function regions(list: readonly Region[]): readonly RegionKey[] {
  return list.map(item => [item.root, [...new Set(item.except)].toSorted()] as const)
    .toSorted((left, right) => cmp(left[0], right[0]) || cmp(left[1].join('\0'), right[1].join('\0')))
}
const sorted = (values: readonly string[] | undefined): readonly string[] => values ? [...values].toSorted(cmp) : []
const listed = (values: readonly string[] | undefined): string => { const value = sorted(values); return value.length > 0 ? value.join('、') : '无' }
const regionText = ([root, except]: RegionKey): string => except.length > 0 ? `${root}（排除 ${except.join('、')}）` : root
const regionsText = (label: string, list: readonly RegionKey[]): string => list.length > 0 ? `${label}：${list.map(regionText).join('；')}` : `${label}：拒绝`
const verdictText = (verdict: Verdict | null): string => verdict === 'allow' ? '允许' : verdict === 'ask' ? '拒绝（不支持审批）' : '拒绝'
function effective(config: GuardConfig, tool: GuardTool, effect: 'execute' | 'web'): Verdict | null {
  if (!tool.capability.effects.includes(effect)) return null
  return decide(config.snapshot, { context: config.context, key: tool.capability.key, effects: [{ effect }] }).verdict
}
function resolve(config: GuardConfig): readonly Resolved[] {
  const byName = new Map<string, GuardTool>()
  for (const tool of config.snapshot.tools) byName.set(tool.capability.key.name, tool)
  const result: Resolved[] = []
  for (const name of [...new Set(config.tools)].toSorted(cmp)) {
    const tool = byName.get(name)
    if (!tool) continue
    const read = regions(tool.read)
    const write = regions(tool.write)
    result.push(Object.freeze({ name, tool, read, write, execute: effective(config, tool, 'execute'), web: effective(config, tool, 'web') }))
  }
  return result
}

function assertAvailable(config: GuardConfig, availability: SandboxAvailability): void {
  const launchTools = config.snapshot.tools
    .filter(tool => tool.capability.executor === 'process' || tool.capability.executor === 'terminal')
    .map(tool => tool.capability.key.name)
    .toSorted(cmp)
  if (launchTools.length === 0) return
  // Guard pins managed process launches to the bwrap namespace provider even
  // when the policy backend is landlock. The binary path matches plan.ts and
  // bwrap.ts exactly; PATH lookup would accept a different executable than
  // the one the launch plan verifies.
  if (!availability.bwrap) {
    throw new Error(`field policy.tools.${launchTools[0]}: managed process tools (${launchTools.join(', ')}) require an available bwrap executable (/usr/bin/bwrap); install bwrap or remove the process tools`)
  }
}

export function previewConfig(config: GuardConfig, availability?: SandboxAvailability): Readonly<{ text: string; digest: string }> {
  if (availability !== undefined) assertAvailable(config, availability)
  const tools = resolve(config)
  const guardDir = config.source.endsWith('/policy.yaml') ? config.source.slice(0, -'/policy.yaml'.length) : config.source
  const permissions = tools.map(({ name, tool, read, write, execute, web }) => {
    const parts: string[] = []
    if (tool.capability.effects.includes('read')) parts.push(regionsText('读取', read))
    if (tool.capability.effects.includes('write')) parts.push(regionsText('写入', write))
    if (execute !== null) parts.push(`执行：${verdictText(execute)}`)
    if (web !== null) parts.push(`Web：${verdictText(web)}`)
    return `- ${name}：${parts.length > 0 ? parts.join('；') : '全部效果：拒绝'}`
  })
  const dependencies = tools
    .filter(({ tool }) => tool.capability.executor === 'process' || tool.capability.executor === 'terminal')
    .map(({ name, tool, execute }) => {
      const runtime = tool.capability.runtime
      return `- ${name}：执行器 ${tool.capability.executor}；服务 ${tool.capability.service}；运行文件读取：${listed(runtime?.read)}；运行文件写入：${listed(runtime?.write)}；执行：${verdictText(execute)}`
    })
  const lines = [
    '会话守卫配置预览', `规则来源：${config.source}`,
    `工作区：${config.context.workspace}`, `沙箱后端：${config.snapshot.backend}`,
    `内容摘要（SHA-256）：${config.digest}`, `已选工具：${tools.length > 0 ? tools.map(item => item.name).join('、') : '无'}`,
    '',
    '生效权限',
    ...(permissions.length > 0 ? permissions : ['- 无']),
    '未列出的工具、未声明的效果以及无能力支持的效果一律拒绝。',
    '',
    '执行依赖',
    ...(dependencies.length > 0 ? dependencies : ['- 无（未选择可启动进程的工具）']),
    '',
    '限制',
    `- 强制保护：读取与写入 ${guardDir} 及其子树一律拒绝，任何 allow 都不能覆盖。`,
    '- 工作区外读写一律拒绝；普通会话仅支持静态 allow/deny，不支持 ask。',
    '- Web 仅按已选 Web 工具的 allow/deny 生效，不限制其他进程、终端或模型网络。', '- 执行权限仅由已选 grep、bash 的实际能力推导；能力缺失或未选择时拒绝。',
    '- 本预览只描述当前配置与依赖，不代替执行层对身份、版本和真实对象的实时核验。',
  ]
  const payload = JSON.stringify([
    'dsh-session-guard-preview-v1', config.context.workspace,
    config.rootId, config.source,
    config.sourceId, config.digest,
    config.snapshot.backend, guardDir,
    tools.map(({ name, tool, read, write, execute, web }) => [
      name, tool.capability.key.source, tool.capability.key.owner, tool.capability.key.name, tool.capability.service, tool.capability.executor,
      [...tool.capability.effects].toSorted(cmp),
      tool.capability.runtime ? [sorted(tool.capability.runtime.read), sorted(tool.capability.runtime.write)] : null,
      read, write, execute, web,
    ]),
  ])
  const digest = createHash('sha256').update(payload ?? '').digest('hex')
  return Object.freeze({ text: lines.join('\n'), digest })
}
