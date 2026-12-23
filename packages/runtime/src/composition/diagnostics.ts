export const CHECK_IDS = Object.freeze([
  'installation', 'configuration', 'backend', 'storage', 'tools', 'routing', 'recovery',
] as const)
type CheckId = (typeof CHECK_IDS)[number]
type State = 'ready' | 'unavailable' | 'missing-evidence'
type Phrases = readonly string[]


const DEFINITIONS: Readonly<Record<CheckId, Phrases>> = Object.freeze({
  installation: Object.freeze(['安装', '请确认宿主版本受支持并安装完整发布包，然后重新打开宿主。']),
  configuration: Object.freeze(['配置', '请检查团队插件的配置项。']),
  backend: Object.freeze(['后端', '请在 Linux x64 环境中检查沙箱启动器和所选后端。']),
  storage: Object.freeze(['存储', '请检查数据目录位置与权限。已知旧版 Team 数据只读归档，损坏或来源不明的数据应保持不动并改用新的空位置。']),
  tools: Object.freeze(['工具', '请移除重复或不支持的插件入口，重新打开宿主后再检查工具装配。']),
  routing: Object.freeze(['路由', '请由宿主管理员确认模型路由与权限可用。诊断不会读取或显示凭据。']),
  recovery: Object.freeze(['恢复', '请确认受管作业已停止并完成受支持的恢复检查，再重新打开会话。']),
})

const REASONS: Readonly<Record<CheckId, Readonly<Record<string, Phrases>>>> = Object.freeze({
  installation: Object.freeze({
    'package-missing': Object.freeze(['未发现所需安装包。', '请确认宿主版本受支持，安装完整发布包后重新打开宿主。']),
    'bundle-damaged': Object.freeze(['安装包清单或文件不完整。', '请移除异常安装，并从受信任发布物重新安装。']),
  }),
  configuration: Object.freeze({
    'config-missing': Object.freeze(['尚未提供插件配置。', '请由用户在工作区外按说明创建受支持的配置，然后重新诊断。']),
    'config-invalid': Object.freeze(['插件配置未通过标准校验。', '请修正不受支持或冲突的字段。诊断不会读取或显示配置值。']),
  }),
  backend: Object.freeze({
    'no-backend': Object.freeze(['未发现可用的沙箱后端。', '请确认系统与权限满足部署要求，并按说明启用受支持的沙箱后端。']),
  }),
  storage: Object.freeze({
    'legacy-data': Object.freeze(['数据目录包含无法确认的旧版 Team 数据。', '请保持旧数据不动；已知旧版 Team 数据可只读归档共存，无法确认来源的数据请改用新的空数据位置。']),
    'storage-unavailable': Object.freeze(['存储当前不可用。', '请检查数据目录位置与访问权限后重试。']),
  }),
  tools: Object.freeze({
    'duplicate-handler': Object.freeze(['检测到重复的工具或生命周期处理器。', '请只保留一个受支持的插件入口，重新打开宿主后再诊断。']),
    'tool-missing': Object.freeze(['所需工具尚未挂载。', '请确认工具由受支持的宿主提供并已完成装配。']),
  }),
  routing: Object.freeze({
    'credentials-missing': Object.freeze(['模型凭据缺失。', '请由宿主管理员在模型路由中配置所需凭据。诊断不会读取密钥。']),
    'route-unavailable': Object.freeze(['模型路由当前不可用。', '请由宿主管理员确认路由与权限可用后重试。']),
  }),
  recovery: Object.freeze({
    'recovery-pending': Object.freeze(['有待完成的恢复检查。', '请确认旧作业已停止并完成恢复后再继续。']),
    'recovery-failed': Object.freeze(['恢复检查未通过。', '请保持暂停并按原因处置，不要重复启动旧作业。']),
  }),
})

function field(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined
  try {
    if (Array.isArray(value)) return undefined
    // Never invoke arbitrary accessors while constructing a report.
    return Object.getOwnPropertyDescriptor(value, key)?.value
  } catch { return undefined }
}

function result(id: CheckId, status: State, suffix: string, message: string, advice?: string) {
  return Object.freeze({
    id, status, label: DEFINITIONS[id][0]!, code: `V040_${id.toUpperCase()}_${suffix}`,
    message, advice: advice ?? DEFINITIONS[id][1]!,
  })
}

function evaluate(id: CheckId, item: unknown) {
  const state = field(item, 'state')
  const label = DEFINITIONS[id][0]!
  if (state === 'ready') return result(id, state, 'READY', `${label}检查通过。`, '无需处理。')
  if (state === 'unavailable') {
    const reason = field(item, 'reason')
    if (typeof reason === 'string' && Object.hasOwn(REASONS[id], reason)) {
      const [message, advice] = REASONS[id][reason]!
      return result(id, state, reason.replaceAll('-', '_').toUpperCase(), message!, advice)
    }
    return result(id, state, 'UNAVAILABLE', `${label}当前不可用。`)
  }
  return result(id, 'missing-evidence', 'EVIDENCE_MISSING', `${label}尚未核实。`,
    '当前不能视为就绪。' + DEFINITIONS[id][1])
}

// Only a published version identifier and fixed product text may leave this module.
export function diagnose(manifest: unknown, product: unknown) {
  const name = field(manifest, 'name')
  const raw = field(manifest, 'version')
  const version = typeof name === 'string' && name.length > 0 && name.length <= 214 &&
    typeof raw === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-(?:alpha|beta|rc)\.\d{1,6})?$/.test(raw)
    ? raw : null
  const checks = CHECK_IDS.map(id => id === 'installation' && !version
    ? result(id, 'unavailable', 'MANIFEST_INVALID', '无法读取有效的包清单。', '请重新安装完整的发布包。')
    : evaluate(id, field(product, id)))
  const status: State = checks.some(c => c.status === 'unavailable') ? 'unavailable'
    : checks.some(c => c.status === 'missing-evidence') ? 'missing-evidence' : 'ready'
  const code = status === 'ready' ? 'V040_DOCTOR_READY'
    : status === 'unavailable' ? 'V040_DOCTOR_UNAVAILABLE' : 'V040_DOCTOR_EVIDENCE_MISSING'
  return Object.freeze({ version, status, code, checks: Object.freeze(checks) })
}
