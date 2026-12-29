/* v040-scenarios
[{"group":"governance","product":"team","host":"none","backend":"none","owner":"R4.2","variant":"mutation","evidence":["test:pass"],"tests":[["v040-mutation-leader-ceilings","requires both ceilings for Leader expansion","Accepts an in-bounds Leader expansion and rejects envelope overflow, hard overflow, and absent ceilings."],["v040-mutation-user-hard-only","applies only the hard ceiling to human User expansion","Allows User expansion within hard despite a narrower, absent, or malformed envelope, while enforcing hard."],["v040-mutation-strictest-path","evaluates the strictest path verdict at every root and the default root","Applies deny and ask precedence, preserves target subtree holes, and rejects default-path verdicts above the ceiling."],["v040-mutation-ask-overrides","honors ask and conflicting overrides without elevating permissions","Allows ask within ask, rejects allow past ask or deny, and enforces scalar ask ceilings for execute and web."],["v040-mutation-axis-independence","checks read, write, and execute axes independently","Accepts an in-bounds multi-axis replacement and rejects a write that exceeds write hard without borrowing read access."],["v040-mutation-complete-target","requires the complete target to fit once any declared axis expands","Rejects a target whose expanding read axis triggers review of a narrowed write axis that remains outside hard."],["v040-mutation-undeclared-effects","ignores effects outside the bound capability","Accepts read and web capabilities whose targets carry out-of-ceiling undeclared axes unavailable to that tool."],["v040-mutation-narrowing","allows narrowing an overly broad policy without ceilings","Accepts reductions of wide read, write, execute, and web permissions even when hard and envelope are unavailable."],["v040-mutation-input-shapes","returns exact failures for empty and malformed inputs","Distinguishes valid empty rules, explicit empty ceilings, unavailable ceilings, malformed rules or ceilings, and invalid capabilities."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Action, Capability, Rules } from '@dsh-agent-team/policy'
import { authorizeMutation } from '../../../packages/runtime/governance/permission-mutation.ts'
import type { Mutation, MutationErrorCode, MutationVerdict } from '../../../packages/runtime/governance/permission-mutation.ts'

const readCapability: Capability = {
  key: { source: 'dsh-native', owner: 'dsh.fs', name: 'read' },
  service: 'fs',
  executor: 'fs',
  effects: ['read'],
}

const terminalCapability: Capability = {
  key: { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' },
  service: 'pty',
  executor: 'terminal',
  effects: ['read', 'write', 'execute'],
  runtime: { read: [], write: [] },
}

const webCapability: Capability = {
  key: { source: 'dsh-native', owner: 'dsh.web', name: 'web_fetch' },
  service: 'web',
  executor: 'web',
  effects: ['web'],
}

const readMutation = {
  capability: readCapability,
  actor: 'leader',
  hard: null,
  envelope: null,
} as const

function accepts(result: MutationVerdict): void {
  assert.deepEqual(result, { ok: true })
}

function rejects(result: MutationVerdict, code: MutationErrorCode): void {
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.code, code)
  assert.ok(result.reason.trim().length > 0)
}

test('requires both ceilings for Leader expansion', () => {
  const current: Rules = { read: {} }
  const target: Rules = { read: { allow: ['/workspace/src'] } }
  const hard: Rules = { read: { allow: ['/workspace'] } }
  const envelope: Rules = { read: { allow: ['/workspace/src'] } }

  accepts(authorizeMutation({ ...readMutation, current, target, hard, envelope }))
  rejects(
    authorizeMutation({
      ...readMutation,
      current,
      target,
      hard,
      envelope: { read: { allow: ['/workspace/src/public'] } },
    }),
    'EXPANSION_DENIED',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current,
      target,
      hard: { read: { allow: ['/workspace/other'] } },
      envelope,
    }),
    'EXPANSION_DENIED',
  )
  rejects(authorizeMutation({ ...readMutation, current, target, hard: null, envelope }), 'CEILING_UNAVAILABLE')
  rejects(authorizeMutation({ ...readMutation, current, target, hard, envelope: null }), 'CEILING_UNAVAILABLE')
})

test('applies only the hard ceiling to human User expansion', () => {
  const current: Rules = { read: {} }
  const target: Rules = { read: { allow: ['/workspace/src'] } }
  const hard: Rules = { read: { allow: ['/workspace'] } }

  accepts(authorizeMutation({ ...readMutation, actor: 'user', current, target, hard, envelope: null }))
  accepts(
    authorizeMutation({
      ...readMutation,
      actor: 'user',
      current,
      target,
      hard,
      envelope: { read: { allow: ['/workspace/other'] } },
    }),
  )
  accepts(
    authorizeMutation({
      ...readMutation,
      actor: 'user',
      current,
      target,
      hard,
      envelope: { read: { allow: '/workspace' } } as unknown as Rules,
    }),
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      actor: 'user',
      current,
      target,
      hard: { read: { allow: ['/workspace/other'] } },
      envelope: { read: { allow: ['/workspace'] } },
    }),
    'EXPANSION_DENIED',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      actor: 'user',
      current,
      target,
      hard: null,
      envelope: { read: { allow: ['/workspace'] } },
    }),
    'CEILING_UNAVAILABLE',
  )
})

test('evaluates the strictest path verdict at every root and the default root', () => {
  const current: Rules = { read: {} }
  const hard: Rules = { read: { allow: ['/workspace'], deny: ['/workspace/private'] } }
  const envelope: Rules = { read: { allow: ['/workspace'] } }

  rejects(
    authorizeMutation({
      ...readMutation,
      current,
      target: { read: { allow: ['/workspace'] } },
      hard,
      envelope,
    }),
    'EXPANSION_DENIED',
  )
  accepts(
    authorizeMutation({
      ...readMutation,
      current,
      target: { read: { allow: ['/workspace'], deny: ['/workspace/private'] } },
      hard,
      envelope,
    }),
  )

  const defaultDeny: Rules = { read: { allow: ['/workspace'], default: 'deny' } }
  const askingTarget: Rules = { read: { allow: ['/workspace/src'], default: 'ask' } }

  rejects(
    authorizeMutation({ ...readMutation, current, target: askingTarget, hard: defaultDeny, envelope: defaultDeny }),
    'EXPANSION_DENIED',
  )

  const defaultAsk: Rules = { read: { allow: ['/workspace'], default: 'ask' } }
  accepts(
    authorizeMutation({ ...readMutation, current, target: askingTarget, hard: defaultAsk, envelope: defaultAsk }),
  )
})

test('honors ask and conflicting overrides without elevating permissions', () => {
  const current: Rules = { read: {} }
  const hard: Rules = {
    read: {
      allow: ['/workspace'],
      ask: ['/workspace/review'],
      deny: ['/workspace/review/blocked'],
    },
  }
  const envelope: Rules = { read: { allow: ['/workspace/review'] } }

  accepts(
    authorizeMutation({
      ...readMutation,
      current,
      target: { read: { ask: ['/workspace/review'], deny: ['/workspace/review/blocked'] } },
      hard,
      envelope,
    }),
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current,
      target: { read: { allow: ['/workspace/review'], deny: ['/workspace/review/blocked'] } },
      hard,
      envelope,
    }),
    'EXPANSION_DENIED',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current,
      target: { read: { ask: ['/workspace/review'] } },
      hard,
      envelope,
    }),
    'EXPANSION_DENIED',
  )

  const executeHard: Rules = { execute: 'ask' }
  const executeEnvelope: Rules = { execute: 'allow' }

  accepts(
    authorizeMutation({
      ...readMutation,
      capability: terminalCapability,
      current: { execute: 'deny' },
      target: { execute: 'ask' },
      hard: executeHard,
      envelope: executeEnvelope,
    }),
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      capability: terminalCapability,
      current: { execute: 'deny' },
      target: { execute: 'allow' },
      hard: executeHard,
      envelope: executeEnvelope,
    }),
    'EXPANSION_DENIED',
  )

  accepts(
    authorizeMutation({
      ...readMutation,
      capability: webCapability,
      actor: 'user',
      current: { web: 'deny' },
      target: { web: 'ask' },
      hard: { web: 'ask' },
      envelope: null,
    }),
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      capability: webCapability,
      actor: 'user',
      current: { web: 'deny' },
      target: { web: 'allow' },
      hard: { web: 'ask' },
      envelope: null,
    }),
    'EXPANSION_DENIED',
  )
})

test('checks read, write, and execute axes independently', () => {
  const current: Rules = { read: {}, write: {}, execute: 'deny' }
  const hard: Rules = {
    read: { allow: ['/workspace'] },
    write: { ask: ['/workspace/out'] },
    execute: 'ask',
  }
  const envelope: Rules = {
    read: { allow: ['/workspace/src'] },
    write: { allow: ['/workspace/out'] },
    execute: 'allow',
  }

  accepts(
    authorizeMutation({
      ...readMutation,
      capability: terminalCapability,
      current,
      target: {
        read: { allow: ['/workspace/src'] },
        write: { ask: ['/workspace/out'] },
        execute: 'ask',
      },
      hard,
      envelope,
    }),
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      capability: terminalCapability,
      current,
      target: {
        read: { allow: ['/workspace/src'] },
        write: { allow: ['/workspace/src'] },
        execute: 'ask',
      },
      hard,
      envelope,
    }),
    'EXPANSION_DENIED',
  )
})

test('requires the complete target to fit once any declared axis expands', () => {
  const current: Rules = { read: {}, write: { allow: ['/'] }, execute: 'deny' }
  const target: Rules = {
    read: { allow: ['/workspace/src'] },
    write: { allow: ['/workspace'] },
    execute: 'deny',
  }
  const hard: Rules = {
    read: { allow: ['/workspace'] },
    write: { allow: ['/workspace/out'] },
    execute: 'deny',
  }
  const envelope: Rules = {
    read: { allow: ['/workspace'] },
    write: { allow: ['/workspace'] },
    execute: 'deny',
  }

  rejects(
    authorizeMutation({
      ...readMutation,
      capability: terminalCapability,
      current,
      target,
      hard,
      envelope,
    }),
    'EXPANSION_DENIED',
  )
})

test('ignores effects outside the bound capability', () => {
  accepts(
    authorizeMutation({
      ...readMutation,
      current: { read: {} },
      target: {
        read: { allow: ['/workspace/src'] },
        write: { allow: ['/'] },
        execute: 'allow',
        web: 'allow',
      },
      hard: {
        read: { allow: ['/workspace'] },
        write: { allow: [] },
        execute: 'deny',
        web: 'deny',
      },
      envelope: { read: { allow: ['/workspace'] } },
    }),
  )

  accepts(
    authorizeMutation({
      ...readMutation,
      capability: webCapability,
      current: { web: 'deny' },
      target: { web: 'allow', read: { allow: ['/'] } },
      hard: { web: 'allow', read: { allow: [] } },
      envelope: { web: 'allow' },
    }),
  )
})

test('allows narrowing an overly broad policy without ceilings', () => {
  const current: Rules = {
    read: { allow: ['/'] },
    write: { allow: ['/'] },
    execute: 'allow',
  }
  const target: Rules = {
    read: { allow: ['/workspace/src'] },
    write: { allow: ['/workspace/out'] },
    execute: 'ask',
  }
  const hard: Rules = {
    read: { allow: ['/workspace'] },
    write: { allow: ['/workspace/out'] },
    execute: 'ask',
  }
  const envelope: Rules = {
    read: { allow: ['/workspace/src'] },
    write: { allow: ['/workspace/out'] },
    execute: 'ask',
  }

  accepts(
    authorizeMutation({
      ...readMutation,
      capability: terminalCapability,
      current,
      target,
      hard,
      envelope,
    }),
  )
  accepts(
    authorizeMutation({
      ...readMutation,
      capability: terminalCapability,
      current,
      target,
      hard: null,
      envelope: null,
    }),
  )
  accepts(
    authorizeMutation({
      ...readMutation,
      capability: webCapability,
      current: { web: 'allow' },
      target: { web: 'deny' },
      hard: null,
      envelope: null,
    }),
  )
})

test('returns exact failures for empty and malformed inputs', () => {
  const empty: Rules = {}
  const expansion: Rules = { read: { allow: ['/workspace/src'] } }
  const hard: Rules = { read: { allow: ['/workspace'] } }
  const envelope: Rules = { read: { allow: ['/workspace/src'] } }

  accepts(authorizeMutation({ ...readMutation, current: empty, target: empty, hard: null, envelope: null }))
  rejects(
    authorizeMutation({ ...readMutation, current: empty, target: expansion, hard: {}, envelope }),
    'EXPANSION_DENIED',
  )
  rejects(
    authorizeMutation({ ...readMutation, current: empty, target: expansion, hard, envelope: {} }),
    'EXPANSION_DENIED',
  )

  rejects(authorizeMutation(null as unknown as Mutation), 'INVALID_MUTATION')
  rejects(
    authorizeMutation({
      ...readMutation,
      actor: 'admin' as unknown as Mutation['actor'],
      current: empty,
      target: expansion,
      hard,
      envelope,
    }),
    'INVALID_MUTATION',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      capability: null as unknown as Capability,
      current: empty,
      target: expansion,
      hard,
      envelope,
    }),
    'INVALID_MUTATION',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      capability: { ...readCapability, effects: [] },
      current: empty,
      target: expansion,
      hard,
      envelope,
    }),
    'INVALID_MUTATION',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      capability: { ...readCapability, effects: ['read', 'read'] },
      current: empty,
      target: expansion,
      hard,
      envelope,
    }),
    'INVALID_MUTATION',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      capability: { ...readCapability, effects: ['network'] as unknown as Action[] },
      current: empty,
      target: expansion,
      hard,
      envelope,
    }),
    'INVALID_MUTATION',
  )

  rejects(
    authorizeMutation({
      ...readMutation,
      current: [] as unknown as Rules,
      target: expansion,
      hard,
      envelope,
    }),
    'INVALID_RULES',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current: empty,
      target: { read: { allow: ['workspace/src'] } } as unknown as Rules,
      hard,
      envelope,
    }),
    'INVALID_RULES',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current: empty,
      target: { read: { allow: '/workspace/src' } } as unknown as Rules,
      hard,
      envelope,
    }),
    'INVALID_RULES',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current: empty,
      target: { read: { allow: ['/workspace/../src'] } },
      hard,
      envelope,
    }),
    'INVALID_RULES',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current: empty,
      target: { read: { allow: ['/workspace/src'], audit: ['/'] } } as unknown as Rules,
      hard,
      envelope,
    }),
    'INVALID_RULES',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      capability: terminalCapability,
      current: empty,
      target: { execute: 'sometimes' } as unknown as Rules,
      hard,
      envelope,
    }),
    'INVALID_RULES',
  )

  rejects(
    authorizeMutation({
      ...readMutation,
      current: empty,
      target: expansion,
      hard: { read: { default: 'allow' } } as unknown as Rules,
      envelope,
    }),
    'CEILING_INVALID',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current: empty,
      target: expansion,
      hard: { read: { allow: ['workspace'] } } as unknown as Rules,
      envelope,
    }),
    'CEILING_INVALID',
  )
  rejects(
    authorizeMutation({
      ...readMutation,
      current: empty,
      target: expansion,
      hard,
      envelope: { read: { allow: ['workspace'] } } as unknown as Rules,
    }),
    'CEILING_INVALID',
  )

  rejects(
    authorizeMutation({
      capability: readCapability,
      actor: 'leader',
      current: empty,
      target: expansion,
      envelope,
    } as unknown as Mutation),
    'CEILING_UNAVAILABLE',
  )
  rejects(
    authorizeMutation({
      capability: readCapability,
      actor: 'leader',
      current: empty,
      target: expansion,
      hard,
    } as unknown as Mutation),
    'CEILING_UNAVAILABLE',
  )
  rejects(
    authorizeMutation({
      capability: readCapability,
      actor: 'leader',
      target: expansion,
      hard,
      envelope,
    } as unknown as Mutation),
    'INVALID_RULES',
  )
})
