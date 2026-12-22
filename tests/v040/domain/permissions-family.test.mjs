/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R4.1","variant":"permission-families","evidence":["test:pass"],"tests":[["R4.1-permission-families","v040 scopes member permissions to governed tools and leaves search and web to bindings and ceilings","permissions.default deny and ask no longer reject unlisted grep, glob, web_search or web_fetch, while declared read allow, default denial for governed tools and network ceiling denials still apply"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { newHome } from '../support/home.mjs'
import { decodeBlueprint, memberPolicy, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { compilePolicy, decide } from '@dsh-agent-team/policy'

const source = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
const runtime = { read: ['/runtime/bin/helper'], write: [] }
const keys = {
  read: { source: 'dsh-native', owner: 'dsh.fs', name: 'read' },
  write: { source: 'dsh-native', owner: 'dsh.fs', name: 'write' },
  grep: { source: 'dsh-native', owner: 'dsh.search', name: 'grep' },
  glob: { source: 'dsh-native', owner: 'dsh.search', name: 'glob' },
  bash: { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' },
  webSearch: { source: 'dsh-native', owner: 'dsh.web', name: 'web_search' },
  webFetch: { source: 'dsh-native', owner: 'dsh.web', name: 'web_fetch' },
}
const registry = [
  { key: keys.read, executor: 'fs', effects: ['read'], service: 'files' },
  { key: keys.write, executor: 'fs', effects: ['write'], service: 'files' },
  { key: keys.grep, executor: 'process', effects: ['read', 'execute'], service: 'search', runtime },
  { key: keys.glob, executor: 'process', effects: ['read', 'execute'], service: 'search', runtime },
  { key: keys.bash, executor: 'terminal', effects: ['read', 'write', 'execute'], service: 'pty', runtime },
  { key: keys.webSearch, executor: 'web', effects: ['web'], service: 'web' },
  { key: keys.webFetch, executor: 'web', effects: ['web'], service: 'web' },
]
const deployment = {
  read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'allow',
}
const closedNetwork = { mode: 'deny', default: 'deny' }
const openNetwork = { mode: 'allow' }

function io(readAllow, writeAllow, network) {
  return {
    read: { mode: 'restricted', allow: readAllow, ask: [], deny: [] },
    write: { mode: 'restricted', allow: writeAllow, ask: [], deny: [] },
    network,
  }
}
function binding(owner, name, origin, boundary, lanes) {
  return {
    owner, name, authorization: 'allow', io: lanes,
    execution: { implementationOrigin: origin, executionBoundary: boundary },
  }
}
function context(workspace) {
  return {
    workspace, revision: 1,
    subject: {
      product: 'team', host: 'rc31', session: 'session-researcher', generation: 1,
      teamRoot: 'team-a', role: 'member', member: 'researcher',
    },
  }
}
function fixture(permissions, network = openNetwork) {
  const document = parse(source.split('---')[1])
  document.members[0].capabilities = {
    teamTools: { kind: 'deny' }, builtinToolDeny: [],
    skills: { kind: 'deny' }, mcp: { kind: 'deny' }, permissions,
  }
  document.memberIoCeilings[0].io.network = { ...network }
  const src = ['@WORKSPACE@/src']
  document.toolBindings.push(
    binding('dsh.fs', 'read', 'dsh-native', 'trusted-host', io(src, [], closedNetwork)),
    binding('dsh.fs', 'write', 'dsh-native', 'trusted-host', io([], src, closedNetwork)),
    binding('dsh.search', 'glob', 'dsh-native', 'confined-subprocess', io(src, [], closedNetwork)),
    binding('dsh.web', 'web_search', 'dsh-native', 'delegated-remote', io([], [], openNetwork)),
    binding('dsh.web', 'web_fetch', 'dsh-native', 'delegated-remote', io([], [], closedNetwork)),
  )
  return decodeBlueprint(writeBlueprint(document))
}
function snapshot(document, workspace) {
  const result = compilePolicy(memberPolicy(document, 'researcher', context(workspace), registry, deployment))
  if (!result.ok) assert.fail(result.reason)
  return result.value
}
function verdict(snap, ctx, key, effect, want) {
  const decision = decide(snap, { context: ctx, key, effects: [effect] })
  assert.equal(decision.verdict, want, decision.reason)
}
const read = target => ({ effect: 'read', target })
const write = target => ({ effect: 'write', target })
const execute = { effect: 'execute' }
const web = { effect: 'web' }

test('v040 scopes member permissions to governed tools and leaves search and web to bindings and ceilings', async () => {
  const workspace = String(await newHome('permissions-family'))
  const ctx = context(workspace)
  const readAllow = {
    default: 'deny',
    allow: [{ tool: 'read', resource: { kind: 'subtree', path: '@WORKSPACE@/src' } }],
    ask: [], deny: [],
  }
  const denySnap = snapshot(fixture(readAllow), workspace)

  // A governed tool still gets its explicit allow and its default outside it.
  verdict(denySnap, ctx, keys.read, read(`${workspace}/src/allowed.txt`), 'allow')
  verdict(denySnap, ctx, keys.read, read(`${workspace}/out/other.txt`), 'deny')
  // A governed tool without a matching rule still receives the declared default.
  verdict(denySnap, ctx, keys.write, write(`${workspace}/src/allowed.txt`), 'deny')
  verdict(denySnap, ctx, keys.bash, execute, 'deny')

  // Unlisted tools are governed by their binding and ceiling, not by the
  // permissions default; the read allow need not name them.
  verdict(denySnap, ctx, keys.grep, execute, 'allow')
  verdict(denySnap, ctx, keys.grep, read(`${workspace}/src/file.txt`), 'allow')
  verdict(denySnap, ctx, keys.grep, read(`${workspace}/out/file.txt`), 'deny')
  verdict(denySnap, ctx, keys.glob, execute, 'allow')
  verdict(denySnap, ctx, keys.glob, read(`${workspace}/src/file.txt`), 'allow')
  verdict(denySnap, ctx, keys.glob, read(`${workspace}/out/file.txt`), 'deny')
  verdict(denySnap, ctx, keys.webSearch, web, 'allow')
  // A denied network binding is still a denial even when permissions default is deny.
  verdict(denySnap, ctx, keys.webFetch, web, 'deny')

  const tool = name => {
    const found = denySnap.tools.find(item => item.capability.key.name === name)
    assert.ok(found, `missing tool ${name}`)
    return found
  }
  for (const name of ['grep', 'glob', 'web_search', 'web_fetch']) {
    assert.ok(!tool(name).hard.some(row => row.source === 'member-permissions'), `${name} must not carry member-permissions`)
  }
  for (const name of ['read', 'write', 'bash']) {
    assert.ok(tool(name).hard.some(row => row.source === 'member-permissions'), `${name} must keep member-permissions`)
  }

  // permissions.default ask likewise applies only to governed tools.
  const askSnap = snapshot(fixture({ default: 'ask', allow: [], ask: [], deny: [] }), workspace)
  verdict(askSnap, ctx, keys.read, read(`${workspace}/src/file.txt`), 'ask')
  verdict(askSnap, ctx, keys.grep, execute, 'allow')
  verdict(askSnap, ctx, keys.glob, execute, 'allow')
  verdict(askSnap, ctx, keys.webSearch, web, 'allow')

  // The web ceiling remains authoritative and can still remove access.
  const closedSnap = snapshot(fixture(readAllow, closedNetwork), workspace)
  verdict(closedSnap, ctx, keys.webSearch, web, 'deny')
})
