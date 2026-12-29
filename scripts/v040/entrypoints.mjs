// Executed from the separate trusted checkout, also before any dependencies are installed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { branch, repository, verifyActivation, checkCandidate } from './scope.mjs'
import { findAuthority, priorMaster, verifyMerge, verifyPublication } from './mainline.mjs'

export { priorMaster, findAuthority }
const main = 'refs/heads/master'
const git = (cwd, ...args) =>
  execFileSync('git', ['--no-replace-objects', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
const commit = sha => {
  assert.match(sha, /^[0-9a-f]{40}$/, 'full commit required')
  return sha
}
const repo = name => assert.equal(name?.toLowerCase(), repository.toLowerCase(), 'unexpected repository')

export function confirmMainline({ cwd, trusted, event, type, merge, ref }) {
  assert(['pull_request', 'push'].includes(type), 'wrong mainline event')
  repo(event.repository?.full_name)
  assert.equal(git(cwd, 'rev-parse', 'HEAD'), commit(merge), 'subject changed')
  const pr = type === 'pull_request'
  const base = commit(pr ? event.pull_request.base.sha : event.before)
  const cutover = base === priorMaster
  let head
  if (pr) {
    const { base: target, head: source } = event.pull_request
    repo(target.repo.full_name)
    assert.equal(target.ref, 'master')
    head = commit(source.sha)
    // GitHub may still be calculating merge_commit_sha when it emits the event.
    // HEAD, both parents and the recomputed merge tree are checked regardless.
    if (event.action === 'synchronize') {
      // A synchronize payload may still name the previous merge. Bind this
      // run to the updated head and GitHub's PR merge ref, then verifyMerge.
      assert(Number.isSafeInteger(event.number) && event.number > 0, 'missing PR number')
      assert.equal(ref, 'refs/pull/' + event.number + '/merge', 'wrong PR ref')
      assert.equal(commit(event.after), head, 'wrong synchronized head')
      if (event.pull_request.merge_commit_sha !== null) commit(event.pull_request.merge_commit_sha)
    } else if (event.pull_request.merge_commit_sha !== null) {
      assert.equal(event.pull_request.merge_commit_sha, merge, 'stale PR merge')
    }
    if (cutover) {
      repo(source.repo.full_name)
      assert.equal(source.ref, branch, 'wrong cutover branch')
    }
  } else {
    assert.equal(event.ref, main)
    assert(!event.deleted && !event.created && !event.forced, 'only normal mainline merges')
    assert.equal(event.after, merge)
    head = git(cwd, 'rev-parse', merge + '^2')
  }
  assert.equal(git(trusted, 'rev-parse', 'HEAD'), cutover ? head : base, 'wrong verifier')
  const tip = git(cwd, 'rev-parse', 'refs/remotes/origin/master')
  if (pr) assert.equal(base, tip, 'master has moved')
  else verifyPublication({ cwd, commit: merge, tip })
  const facts = verifyMerge({ cwd, base, head, merge, cutover })
  const baseline = cutover ? head : base
  const authority = cutover ? head : findAuthority(cwd, base)
  if (cutover) {
    verifyActivation(cwd, authority)
    checkCandidate(cwd, authority, merge)
  }
  return { ...facts, baseline, authority, cutover, pr }
}

// The host provisioner requires the exact verifier HEAD in both CI routes.
// Use the checked parent identity, never the unverified PR branch.
export function pinVerifier(info, env) {
  const baseline = commit(info.baseline)
  if (env.V040_BASE !== undefined) assert.equal(env.V040_BASE, baseline, 'conflicting verifier pin')
  env.V040_BASE = baseline
}

export async function runMainline(step, env = process.env) {
  assert(['verify', 'gate', 'required'].includes(step), 'unknown mainline check')
  assert.equal(env.GITHUB_ACTIONS, 'true')
  repo(env.GITHUB_REPOSITORY)
  const trusted = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  const cwd = resolve('subject')
  const info = confirmMainline({
    cwd,
    trusted,
    event: JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')),
    type: env.GITHUB_EVENT_NAME,
    merge: env.GITHUB_SHA,
    ref: env.GITHUB_REF,
  })
  console.log(JSON.stringify(info))
  if (step === 'verify') return
  const gate = step === 'gate' && info.pr
  if (step === 'required') assert(info.pr, 'the required PR check requires a PR')
  if (step === 'gate') {
    // Never execute PR-supplied verifier code before the protected preflight.
    const tests = readdirSync(resolve(trusted, 'tests/v040/support'))
      .filter(t => t.endsWith('.selfcheck.mjs'))
      .sort()
    assert(tests.length > 0, 'missing verifier tests')
    execFileSync(process.execPath, ['--test', ...tests.map(t => 'tests/v040/support/' + t)], {
      cwd: trusted,
      stdio: 'inherit',
    })
  }
  pinVerifier(info, process.env)
  process.chdir(cwd)
  const { main: check } = await import('./check.mjs')
  const report = await check(gate ? 'mainline-preflight' : 'candidate', info)
  assert.equal(report.verdict, 'PASS')
  assert.equal(report.commit, info.merge)
  if (gate) assert.equal(report.kind, 'routing')
  else assert(report.receipts?.length > 0 && report.selection.full, 'incomplete mainline run')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await runMainline(process.argv[2])
