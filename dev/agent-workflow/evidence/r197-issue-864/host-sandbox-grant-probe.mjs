// R197 / issue #864 — what the PINNED HOST sandbox (0.2.0-rc.2 @ 639ed01539) actually grants.
// Node >= 23 runs the baseline's TypeScript directly (type stripping); the three
// builders are pure functions, so this observes the exact argv each OS backend
// would be launched with. Run from the repo root.
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const BASELINE = resolve(process.cwd(), 'tests/deepseek-harness-test-use/packages/sandbox/sandbox-local/src/profiles.ts')
const m = await import(pathToFileURL(BASELINE).href)
const ws = '/work/teams/T1/members/A'

console.log('QUESTION: does the host sandbox express a READ axis at all?')
console.log('policy shape = { mode, workspaceRoot }  (no read field on SandboxPolicy)\n')
for (const mode of ['read-only', 'workspace-write']) {
  const policy = { mode, workspaceRoot: ws }
  console.log(`mode=${mode}`)
  console.log('  bwrap   : ' + JSON.stringify(m.bwrapProfileArgs(policy)))
  console.log('  landlock: ' + JSON.stringify(m.landlockProfileArgs(policy)))
  console.log('  seatbelt: ' + JSON.stringify(m.seatbeltProfileArgs(policy)))
  console.log('')
}
console.log('READ GRANTS: every backend grants read on "/" in EVERY mode;')
console.log('             mode only moves the WRITE grants (workspaceRoot / tmp).')
console.log('             => there is no read knob for a caller (the PTY face) to narrow.')
console.log('NOTE: danger-full-access only reaches these builders if the provider')
console.log('      confines at all; it is reported here for completeness, not as a claim.')
