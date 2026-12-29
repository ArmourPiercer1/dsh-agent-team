// B consumes these inputs and independent expectations. No policy code computes the answers.
import { policyCases } from '../cases/policy.mjs'
import type { Capability, Effect, PolicyInput, Rules } from '@dsh-agent-team/policy'

export const key = (name: string) => ({ source: 'native', owner: 'fixture', name })

export function examples(workspace: string) {
  return policyCases.map(({ subject, tools, expected }) => {
    const limits: Rules = { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'allow' }
    const process = { read: ['/runtime/bin/helper'], write: [] }
    const capabilities: Capability[] = [
      { key: key('grep'), executor: 'process', effects: ['read', 'execute'], service: 'search', runtime: process },
      { key: key('bash'), executor: 'terminal', effects: ['read', 'write', 'execute'], service: 'pty', runtime: process },
      { key: key('read'), executor: 'fs', effects: ['read'], service: 'files' },
      { key: key('web_search'), executor: 'web', effects: ['web'], service: 'search-web' },
      { key: key('web_fetch'), executor: 'web', effects: ['web'], service: 'fetch-web' },
    ]
    const context = {
      subject: {
        product: 'team', host: 'rc31', session: 'session-a', generation: 1,
        teamRoot: 'team-a', role: 'member', member: subject,
      },
      workspace, revision: 1,
    } as const
    const input: PolicyInput = {
      context, backend: 'landlock', capabilities,
      tools: Object.entries(tools).map(([name, rule]) => ({
        key: key(name),
        hard: [{ source: 'deployment', rules: limits }],
        template: { ...rule, ...(['grep', 'bash'].includes(name) ? { execute: 'allow' } : {}) } as Rules,
      })),
    }
    const operations = expected.map(({ tool, effect, target, want }) => ({
      operation: { context, key: key(tool), effects: [(target ? { effect, target } : { effect }) as Effect] },
      want,
    }))
    const src = { root: workspace + '/src', except: [workspace + '/src/.secret'] }
    const launch = {
      grep: { read: subject === 'researcher' ? [src] : [], write: [] },
      bash: { read: subject === 'operator' ? [{ root: workspace + '/src', except: [] }] : [],
        write: [{ root: workspace + '/build', except: [] }] },
    }
    return { input, operations, launch }
  })
}
