import type { CompiledPathRule, PathRule, Verdict } from './resources.ts'

export type Subject = Readonly<{
  host: string
  session: string
  generation: number
} & (
  | { product: 'guard' }
  | { product: 'team', teamRoot: string, role: 'leader' }
  | { product: 'team', teamRoot: string, role: 'member', member: string }
)>

export type Context = Readonly<{ subject: Subject, workspace: string, revision: number }>
export type ToolKey = Readonly<{ source: string, owner: string, name: string }>
export type Rules = Readonly<{ read?: PathRule, write?: PathRule, execute?: Verdict, web?: Verdict }>
export type Action = keyof Rules
export type Effect = Readonly<{ effect: 'read' | 'write', target: string } | { effect: 'execute' | 'web' }>
export type Binding = Readonly<{ context: Context, key: ToolKey }>
export type Operation = Binding & Readonly<{ effects: readonly Effect[] }>
export type RuntimeFiles = Readonly<{ read: readonly string[], write: readonly string[] }>
export type Backend = 'landlock' | 'bwrap'

// Supplied by the trusted registry, never populated from a tool call or policy document.
export type Capability = Readonly<{
  key: ToolKey
  service: string
  executor: 'fs' | 'process' | 'terminal' | 'web'
  effects: readonly Action[]
  runtime?: RuntimeFiles
}>

export type ToolPolicy = Readonly<{
  key: ToolKey
  hard: readonly Readonly<{ source: string, rules: Rules }>[]
  template: Rules
  /** One authorized replacement per action. Null restores template inheritance. */
  instance?: { readonly [K in Action]?: Rules[K] | null }
}>

export type PolicyInput = Readonly<{
  context: Context
  backend: Backend
  capabilities: readonly Capability[]
  tools: readonly ToolPolicy[]
}>

export type Refusal = Readonly<{ ok: false, code: 'INVALID_POLICY' | 'LAUNCH_DENIED', reason: string }>
export type Result<T> = Readonly<{ ok: true, value: T }> | Refusal
export type Match = Readonly<{ source: string, effect: Action, verdict: Verdict, root?: string }>
export type Decision = Readonly<{ verdict: Verdict, reason: string, matches: readonly Match[] }>

/** Subtree minus all listed subtrees. Neither a backend plan nor an approval. */
export type Region = Readonly<{ root: string, except: readonly string[] }>
export type LaunchRequirements = Binding & Readonly<{
  digest: string
  backend: Backend
  service: string
  executor: 'process' | 'terminal'
  read: readonly Region[]
  write: readonly Region[]
  runtime: RuntimeFiles
}>

export type Normalized = Readonly<{
  read?: CompiledPathRule, write?: CompiledPathRule, execute?: Verdict, web?: Verdict
}>
export type BoundTool = Readonly<{
  capability: Capability
  hard: readonly Readonly<{ source: string, rules: Normalized }>[]
  template: Normalized
  instance: Normalized
}>
