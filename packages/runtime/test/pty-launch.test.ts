import { expect, it } from 'vitest'
import { preparePtyCommand } from '../team-services/src/pty-launch.js'

const lane = (allow: string[], ask: string[] = []) => ({ mode: 'restricted' as const, allow, deny: [], ask })
const base = { memberIdentity: 'A', read: lane(['/work'], ['/extra']), write: lane(['/drop']), network: { access: 'deny' as const } }
const deployment = { mode: 'workspace-write' as const, workspaceRoot: '/work' }
it.each(['landlock', 'bwrap'] as const)('confines both axes and only promotes the approved scope for %s', backend => {
  const argv = (policy: typeof base) => preparePtyCommand(['/bin/bash'], '/work', policy, backend, deployment)
  const raw = argv(base)
  expect(raw[0]).toBe('/usr/bin/unshare')
  const payload = JSON.parse(raw.at(-2)!)
  expect(payload.backend).toBe(backend)
  expect(payload.allow.map((a: {path:string}) => a.path)).toEqual(['/work', '/drop'])
  expect(payload.network).toBe('deny')
  const approved = argv({...base, read: lane(['/work', '/extra'])})
  expect(JSON.parse(approved.at(-2)!).allow).toHaveLength(3)
  expect(argv(base)).toEqual(raw)
  expect(JSON.parse(preparePtyCommand(['/bin/bash'], '/work', base, backend, {...deployment, mode:'read-only'}).at(-2)!).allow).toHaveLength(1)
})

it('rejects stale approval identities at serialization', () => {
  const approvedTarget = { path: '/work', kind: 'file' as const, dev: '1', ino: '2', access: 'read' as const }
  expect(() => preparePtyCommand(['/bin/bash'], '/work', { ...base, approvedTarget }, 'landlock', deployment))
    .toThrow(/approved target/)
})
