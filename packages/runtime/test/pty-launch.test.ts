import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import { startTerminalOnCreation } from '../team-services/src/pty-lifecycle.js'
import { expect, it } from 'vitest'
import { selectPtyNamespace } from '../sandbox-provider/index.js'
import { PassThrough } from 'node:stream'
import { finishPtyStartup, observePtyStartup, preparePtyCommand, reuseHostPidNamespace } from '../team-services/src/pty-launch.js'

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

it('awaits PTY startup only for the registered owner, not another generation of the same ID', async () => {
  const root = new Context()
  await root.plugin(AgentRegistry)
  const scope = root.isolate('terminals', Symbol('member'))
  const agents = root.get('agents')!
  const owner = { id: 'member', session: { id: 'member' }, ctx: scope } as unknown as Agent
  const started: Agent[] = []
  const stop = startTerminalOnCreation(scope, owner, async () => {
    await Promise.resolve()
    expect(agents.get(owner.id)).toBe(owner)
    started.push(owner)
  })
  expect(started).toHaveLength(0)
  const old = await agents.register({ ...owner } as Agent)
  await old()
  expect(started).toHaveLength(0)
  const dispose = await agents.register(owner)
  expect(started).toEqual([owner])
  await dispose()
  stop()
})

it('rejects activation if the registered owner cannot start its sandbox', async () => {
  const root = new Context()
  await root.plugin(AgentRegistry)
  const owner = { id: 'member', session: { id: 'member' }, ctx: root } as unknown as Agent
  startTerminalOnCreation(root, owner, async () => { throw new Error('sandbox not ready') })
  const agents = root.get('agents')!
  const detach = agents.enter(owner, undefined)
  try {
    await expect(agents.announce(owner, 'startup')).rejects.toThrow('sandbox not ready')
  } finally {
    detach()
  }
})

it('retains the selected file policy and PID 1 when plain unshare is unavailable', async () => {
  const probes: string[][] = []
  const helper = await selectPtyNamespace(async argv => {
    probes.push([...argv])
    return argv[0] === '/usr/bin/bwrap'
  })
  expect(probes.map(p => p[0])).toEqual(['/usr/bin/unshare', '/usr/bin/bwrap'])
  const plain = preparePtyCommand(['/bin/bash'], '/work', base, 'landlock', deployment, 'ctl')
  const alternate = preparePtyCommand(['/bin/bash'], '/work', base, 'landlock', deployment, 'ctl', helper)
  expect(alternate.slice(0, alternate.indexOf('/usr/bin/python3'))).toEqual(probes[1]!.slice(0, -1))
  expect(alternate).toEqual(expect.arrayContaining(['--unshare-user', '--unshare-pid', '--as-pid-1', '--die-with-parent', '--proc']))
  expect(alternate.slice(alternate.indexOf('/usr/bin/python3'))).toEqual(plain.slice(plain.indexOf('/usr/bin/python3')))
  expect(JSON.parse(alternate.at(-2)!)).toMatchObject({ backend: 'landlock', network: 'deny', stopSocket: 'ctl' })
})

it('prefers unshare and refuses to open a terminal without a PID namespace', async () => {
  expect(await selectPtyNamespace(async () => true)).toBe('unshare')
  await expect(selectPtyNamespace(async () => false)).rejects.toThrow(/PTY.*namespace/)
})

it('reports only fixed startup categories and detaches before user activity', () => {
  const output = new PassThrough()
  const stop = observePtyStartup(output)
  output.write('sandbox refused: [Errno 13] cannot pin sand')
  output.write('box path: /PRIVATE_DATA\r\n')
  expect(stop()).toBe('pin-path:13')
  expect(output.listenerCount('data')).toBe(0)
  const unknown = observePtyStartup(output)
  output.write('PRIVATE_DATA')
  expect(unknown()).toBe('unknown')
})

it('shares only an intact host bwrap PID fence with the trusted supervisor', () => {
  const args = preparePtyCommand(['/bin/bash'], '/work', base, 'landlock', deployment, 'ctl', 'bwrap')
  const host = ['bwrap', '--ro-bind', '/', '/', '--dev', '/dev', '--unshare-pid', '--proc', '/proc',
    '--die-with-parent', '--tmpfs', '/tmp', '--bind', '/work', '/work']
  const wrapped = [...host, '--', ...args]
  const joined = reuseHostPidNamespace(wrapped, args, 'bwrap')
  expect(joined).toEqual([...host, '--as-pid-1', '--', ...args.slice(args.indexOf('/usr/bin/python3'))])
  expect(wrapped).toEqual([...host, '--', ...args])
  for (const flag of ['--unshare-pid', '--die-with-parent', '--proc', '--']) {
    expect(reuseHostPidNamespace(wrapped.filter(arg => arg !== flag), args, 'bwrap')).toBeUndefined()
  }
  expect(reuseHostPidNamespace(['custom', ...wrapped], args, 'bwrap')).toBeUndefined()
  expect(reuseHostPidNamespace([...wrapped, 'changed'], args, 'bwrap')).toBeUndefined()
  expect(reuseHostPidNamespace(wrapped, args, 'unshare')).toBeUndefined()
})

it('always detaches on abort, keeping the original cancellation and read-only errors', () => {
  const abort = new AbortController()
  abort.abort()
  for (const error of [abort.signal.reason, 'cancelled', undefined, Object.freeze(new Error('readonly'))]) {
    const output = new PassThrough()
    const launch = { diagnostic: observePtyStartup(output) }
    const before = String(error)
    finishPtyStartup(launch, error, false)
    expect(String(error)).toBe(before)
    expect(output.listenerCount('data')).toBe(0)
    expect(launch.diagnostic).toBeUndefined()
  }
})
