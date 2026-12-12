import { expect, it } from 'vitest'
import { compileSandboxPolicy } from '../team-sandbox/src/profile.js'
import type { PathRuleSet } from '../member-io-policy/src/types.js'

const lane = (allow: string[], deny: string[] = [], ask: string[] = []): PathRuleSet =>
  ({ mode: 'restricted', allow, deny, ask })
const policy = {
  read: lane(['/work'], ['/work/.secret']),
  write: lane(['/work', '/drop'], ['/work/.secret']),
  network: { access: 'deny' as const },
}

it('defaults to Landlock and never silently switches backends', () => {
  expect(compileSandboxPolicy(policy)).toMatchObject({ ok: false, code: 'PATH_NESTED_DENY_UNEXPRESSIBLE' })
  expect(compileSandboxPolicy(policy, 'bwrap')).toMatchObject({ ok: true, value: {
    networkProfile: 'deny', writeOnlyPaths: ['/drop'],
    sandbox: { sandboxBackend: 'bwrap', mask: ['/work/.secret'], requireLandlock: true },
  } })
})
it('does not admit unapproved roots or expose a pending ask under an allowed parent', () => {
  const read = lane(['/work'], [], ['/ask'])
  const result = compileSandboxPolicy({ ...policy, read, write: lane([]) })
  expect(result).toMatchObject({ ok: true, value: { readPaths: ['/work'] } })
  expect(compileSandboxPolicy({ ...policy, read: lane(['/work'], [], ['/work/ask']), write: lane([]) })).toMatchObject({ ok: false })
})
it('does not mask one axis by quietly revoking another', () => {
  expect(compileSandboxPolicy({ ...policy, write: lane(['/work']) }, 'bwrap')).toMatchObject({ ok: false })
  expect(compileSandboxPolicy({ ...policy, read: lane(['/work']) }, 'bwrap')).toMatchObject({ ok: true, value: { sandbox: { readOnly: ['/work/.secret'] } } })
})

it.each(['landlock', 'bwrap'] as const)('refuses data rules conflicting with %s runtime paths', backend => {
  expect(compileSandboxPolicy({ ...policy, read: lane(['/work']), write: lane(['/usr']) }, backend).ok).toBe(false)
  expect(compileSandboxPolicy({ ...policy, read: lane(['/work'], ['/etc/shadow']), write: lane([]) }, backend).ok).toBe(false)
})
