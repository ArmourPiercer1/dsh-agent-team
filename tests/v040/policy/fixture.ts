import assert from 'node:assert/strict'
import { compilePolicy, decide } from '@dsh-agent-team/policy'
import type { Effect, PolicyInput, Rules, Snapshot, ToolPolicy } from '@dsh-agent-team/policy'
import { key } from './examples.ts'

export const wide = { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow' } as const
export const context = {
  subject: { product: 'team', host: 'h', session: 's', generation: 2, teamRoot: 't', role: 'member', member: 'm' },
  workspace: '/ws', revision: 4,
} as const
export const binding = { context, key: key('bash') }

export function input(template: Rules = wide, options: Partial<ToolPolicy> = {}): PolicyInput {
  return {
    context, backend: 'landlock',
    capabilities: [{
      key: binding.key, executor: 'terminal', service: 'pty', effects: ['execute', 'read', 'write'],
      runtime: { read: ['/lib/loader'], write: [] },
    }],
    tools: [{ key: binding.key, hard: [{ source: 'deployment', rules: wide }], template, ...options }],
  }
}

export function compiled(input: PolicyInput) {
  const result = compilePolicy(input)
  assert(result.ok, JSON.stringify(result.ok ? null : result))
  return result.value
}

export function check(snapshot: Snapshot, ...effects: Effect[]) {
  return decide(snapshot, { ...binding, effects })
}

export const read = (target: string) => ({ effect: 'read', target } as const)
export const write = (target: string) => ({ effect: 'write', target } as const)
