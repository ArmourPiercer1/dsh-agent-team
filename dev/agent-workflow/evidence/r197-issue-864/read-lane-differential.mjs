// R197 / issue #864 — differential: the READ lane cannot reach the PTY policy.
// Executable against the repo's own built modules (no world, no model).
import { createRequire } from 'node:module'
const require = createRequire(process.cwd() + '/')
const { narrowSandboxPolicy } = require('./packages/runtime/dist/packages/runtime/team-services/src/terminal-pty.js')
const { compileExecutionProfile } = require('./packages/runtime/dist/packages/runtime/team-sandbox/src/profile.js')

const WS = '/work/teams/T1/members/A'
const lane = (readAllow) => ({
  memberIdentity: 'member-A',
  read: { mode: 'restricted', allow: readAllow, ask: [], deny: [] },
  write: { mode: 'restricted', allow: [WS], ask: [], deny: [] },
})
const base = { mode: 'workspace-write', workspaceRoot: WS }

const results = {}
for (const [name, readAllow] of [
  ['READ_LANE_A', [`${WS}/lane-a`]],
  ['READ_LANE_B', [`${WS}/lane-b`]],
  ['READ_LANE_DENY_ALL', []],
]) {
  const out = narrowSandboxPolicy(base, lane(readAllow))
  results[name] = out
  console.log(`${name} read.allow=${JSON.stringify(readAllow)}`)
  console.log(`   -> policy=${JSON.stringify(out.policy)} writeRoot=${JSON.stringify(out.writeRoot)} reason=${out.reason}`)
}

const a = JSON.stringify(results.READ_LANE_A.policy)
const b = JSON.stringify(results.READ_LANE_B.policy)
const d = JSON.stringify(results.READ_LANE_DENY_ALL.policy)
const keys = Object.keys(results.READ_LANE_A.policy).sort()
console.log('\nDIFFERENTIAL: laneA==laneB ? ' + (a === b) + ' ; laneA==denyAll ? ' + (a === d))
console.log('POLICY KEYS: ' + JSON.stringify(keys) + ' ; has-read-dimension=' + keys.some((k) => /read/i.test(k)))

console.log('\n--- CONTRAST: the confined-subprocess compiler, same write lane, same read lanes ---')
for (const [name, readAllow] of [
  ['READ_LANE_A', [`${WS}/lane-a`]],
  ['READ_LANE_B', [`${WS}/lane-b`]],
  ['READ_LANE_DENY_ALL', []],
]) {
  const l = lane(readAllow)
  const policy = {
    memberIdentity: 'member-A', templateId: 'worker', instanceGeneration: 1,
    revision: 'r1', read: l.read, write: l.write, network: { access: 'deny' },
  }
  const prof = compileExecutionProfile(policy)
  console.log(`${name} -> ` + (prof.ok
    ? `readPaths=${JSON.stringify(prof.value.readPaths)} writeOnlyPaths=${JSON.stringify(prof.value.writeOnlyPaths)}`
    : `REFUSED ${prof.code}: ${prof.detail}`))
}
