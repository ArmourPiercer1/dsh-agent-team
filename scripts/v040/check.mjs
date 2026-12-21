import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import * as scope from './scope.mjs'
import { checkPlan } from '../../tests/v040/support/transition.mjs'
import { reviewedInventory } from '../../tests/v040/support/workflow-review.mjs'
import { branch, digest, trustedBase } from './scope.mjs'
import { checkLedger, checkOwnership } from './delivery.mjs'
import { checkEnvironment, environment } from './environment.mjs'
import { plan, route, targets, selectionFiles, registerCases, verifyEntrypoints } from './targets.mjs'
import { inspect } from './architecture.mjs'
import { git, revisions, verifyInventory } from './trees.mjs'
import { validateLane } from './identity.mjs'
import { execute, persist } from './run.mjs'
import { verifyMerge, verifyPublication, priorMaster, findAuthority } from './mainline.mjs'
import { checkMaintenance, localMainline } from './maintenance.mjs'
import { deliveryForRelease, checkReleaseResult, changedDistribution, reproduceDistribution } from './distribution.mjs'
import { auditCoInstall } from '../../tests/v040/support/audit-coinstall.mjs'
import { prepareBrowser } from '../../tests/v040/support/prepare-browser.mjs'
import { ensureHost } from '../../tests/v040/support/prepare-host.mjs'

// Last integration commit with no verifier. This single bootstrap is also
// exercised from a separately checked-out tree before its PR can be merged.
const bootstrap = 'c911de384a3a35a79e7113689b0f6ada01f9254e'

function resolveMode(request, info) {
  const env = process.env
  if (info) {
    assert(request === 'candidate' || (info.pr && request === 'mainline-preflight'))
    assert.equal(info.merge, git('rev-parse', 'HEAD').trim(), 'wrong mainline checkout')
    const audit = request === 'mainline-preflight'
    return { group: audit ? 'integration' : 'candidate', baseline: info.baseline,
      clean: true, audit, maintenance: !info.cutover, authority: info.authority, cutover: info.cutover }
  }
  if (request === 'release-audit' || request === 'ci') {
    assert.equal(env.GITHUB_ACTIONS, 'true', 'missing CI environment')
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
    const check = request === 'ci'
    const lane = check ? (env.GITHUB_EVENT_NAME === 'pull_request' ? 'changed' : 'integration')
      : route(env.GITHUB_EVENT_NAME, event.ref ?? env.GITHUB_REF)
    if (check || lane === 'integration') assert.equal(trustedBase(env.GITHUB_EVENT_NAME, event), env.V040_BASE)
    assert.notEqual(lane, 'maintenance', 'unexpected release target')
    const head = git('rev-parse', 'HEAD').trim()
    if (check) assert.equal(head, event.pull_request?.head.sha ?? event.after)
    if (lane === 'tag') {
      const tag = env.GITHUB_REF
      assert.equal(git('cat-file', '-t', tag).trim(), 'tag', 'annotated tag required')
      assert.equal(git('rev-parse', tag + '^{commit}').trim(), head)
      if (tag === 'refs/tags/v0.4.0') {
        const tip = git('rev-parse', 'refs/remotes/origin/master').trim()
        verifyPublication({ cwd: '.', commit: head, tip, tag: 'v0.4.0' })
        verifyMerge({ cwd: '.', base: priorMaster, head: env.V040_BASE, merge: head, cutover: true })
      } else verifyPublication({ cwd: '.', commit: head, tip: env.V040_BASE, tag: tag.slice('refs/tags/'.length), trial: true })
    }
    return { tag: lane === 'tag' ? env.GITHUB_REF.slice('refs/tags/'.length) : undefined,
      incremental: check && lane === 'changed', group: lane === 'tag' ? 'candidate' : lane, baseline: env.V040_BASE, clean: true, audit: !check && lane === 'integration' }
  }
  const clean = ['candidate', 'integration'].includes(request)
  const mainline = env.V040_BASE === undefined && localMainline(request)
  if (mainline) return { group: request, clean, ...mainline }
  const baseline = env.V040_BASE ?? git('rev-parse', '--verify', 'refs/remotes/origin/' + branch).trim()
  return { group: request, baseline, clean }
}

const usesBrowser = group => ['browser', 'coinstall', 'journeys'].includes(group)

function preflight(mode) {
  const refs = revisions({ ...mode, initial: mode.baseline === bootstrap })
  const amendment = !mode.maintenance && checkPlan(scope, refs.base, refs.head)
  const ledger = mode.maintenance ? { receipts: {} } : checkLedger(refs.head)
  if (mode.maintenance) {
    assert.equal(findAuthority('.', refs.base), mode.authority, 'unrecognized master history')
    checkMaintenance(refs)
  } else if (amendment) {
    assert.equal(refs.dirty.length, 0, 'dirty contract update')
    assert.equal(ledger.active.length, 0, 'contract transfer requires a paused queue')
  } else checkOwnership(refs, ledger, mode.clean && (mode.group === 'candidate' || Boolean(process.env.GITHUB_ACTIONS && mode.group === 'integration')))
  const version = verifyEntrypoints(file => readFileSync(file, 'utf8'), undefined, mode)
  const release = mode.group === 'candidate' && !mode.maintenance ? deliveryForRelease(ledger, version) : null
  // The original workflow handoff belongs only to the rebuild. Maintenance
  // checks use the protected master handoff, plus the same inventory checks.
  const all = mode.maintenance ? verifyInventory(refs) : reviewedInventory(refs)
  registerCases(all)
  const old = refs.initial ? { edges: {} } : inspect(refs.base)
  const current = inspect(null, refs.dirty)
  const reviewed = amendment || refs.files.some(f => f.startsWith('.github/workflows/v040-'))
  const group = reviewed && mode.group !== 'candidate' ? 'integration' : mode.group
  const selection = plan(group, selectionFiles(mode, refs.files, ledger), old.edges, current.edges)
  for (const warning of current.warnings) console.warn('Review:', warning)
  const expected = selection.groups.flatMap(group => validateLane(all, group))
  const files = new Set(expected.map(item => item.file))
  assert(all.filter(item => files.has(item.file)).length === expected.length, 'group would partially run one file')
  const hosts = new Map()
  const batches = new Map()
  const owners = new Map()
  for (const group of selection.groups) {
    const target = targets[group]
    const members = expected.filter(item => item.group === group)
    const backends = [...new Set(members.map(item => item.backend))].sort()
    const requiredAssets = [...target.assets].sort()
    let facts = null
    if (!mode.audit) {
      facts = hosts.get(target.host)
      if (!facts) {
        assert(target.host === 'none' || target.host === 'rc31', 'BLOCKED: unexpected host ' + target.host)
        if (target.host === 'rc31') ensureHost('rc31')
        facts = environment(target.host)
        hosts.set(target.host, facts)
      }
      checkEnvironment(target, facts)
      for (const backend of backends) checkEnvironment({ ...target, backend }, facts)
    }
    const key = JSON.stringify([target.host, backends, requiredAssets])
    let batch = batches.get(key)
    if (!batch) {
      batch = facts
        ? { groups: [], facts: { ...facts, requiredBackends: backends, requiredAssets }, expected: [] }
        : { groups: [], expected: [] }
      batches.set(key, batch)
    }
    batch.groups.push(group)
    for (const item of members) {
      assert(!owners.has(item.file) || owners.get(item.file) === key, 'BLOCKED: test file spans environments ' + item.file)
      owners.set(item.file, key)
      batch.expected.push(item)
    }
  }
  const prepared = [...batches.values()]
  assert(prepared.length && prepared.every(batch => batch.expected.length), 'BLOCKED: empty environment selection')
  if (mode.audit) {
    assert(prepared.every(batch => !Object.hasOwn(batch, 'facts')), 'routing audit must not create environment facts')
    return { refs, ledger, release, version, batches: [], selection, warnings: current.warnings }
  }
  assert(prepared.every(batch => batch.facts), 'environment facts missing')
  if (selection.groups.some(usesBrowser)) prepareBrowser()
  return { refs, ledger, release, version, batches: prepared, selection, warnings: current.warnings }
}

export async function main(request, info) {
  const start = performance.now()
  const attempt = [process.env.GITHUB_RUN_ID || 'local', process.env.GITHUB_RUN_ATTEMPT || '1', randomUUID()].join('-')
  const out = '.artifacts/v040/results/' + attempt + '.json'
  const report = { request, attempt, verdict: 'BLOCKED', run: 'pnpm v040 check ' + request }
  try {
    const mode = resolveMode(request, info)
    const { refs, ledger, batches, selection, warnings, release, version } = preflight(mode)
    // Final acceptance always repeats this check as part of auditCoInstall.
    if (changedDistribution(refs, version) && !mode.audit && (mode.group !== 'candidate' || mode.maintenance)) {
      report.gitDistribution = await reproduceDistribution(refs.head, attempt)
    }
    const details = () => ({
      commit: refs.head, digest: refs.digest, attempt, selection, warnings, target: refs.base,
      preparationMs: Math.round(performance.now() - start), delivered: Object.keys(ledger.receipts),
    })
    if (mode.audit) {
      assert.equal(mode.group, 'integration', 'routing audit applies only to integration')
      assert.equal(batches.length, 0, 'routing audit must not prepare execution environments')
      assert(!Object.hasOwn(report, 'environments') && !Object.hasOwn(report, 'environment') && !Object.hasOwn(report, 'facts'),
        'routing audit cannot claim tested environments')
      Object.assign(report, details())
      console.log('Selected ' + selection.groups.join(', ') + ' (' + selection.reason + ')')
      // A push validates the publication route. It never stamps the tree as a candidate.
      const pending = Object.keys(targets).filter(group => !targets[group].enabled)
      if (pending.length) assert.throws(() => plan('candidate'), /not ready/)
      Object.assign(report, { verdict: 'PASS', kind: 'routing', candidateAccepted: false, pending })
      console.log('Release routing exercised. No release authorization issued.')
    } else {
      const runs = batches.map(batch => ({ ...batch, environmentDigest: digest(JSON.stringify(batch.facts)) }))
      const environments = runs.map(({ groups, facts, environmentDigest }) => ({ groups, facts, environment: environmentDigest }))
      const only = environments.length === 1 ? environments[0] : null
      Object.assign(report, {
        ...(only ? { environment: only.environment, facts: only.facts } : {}),
        environments,
        ...details(),
      })
      console.log('Selected ' + selection.groups.join(', ') + ' (' + selection.reason + ')')
      const outcomes = []
      const started = performance.now()
      let firstFailure
      for (const run of runs) {
        const binding = { commit: refs.head, digest: refs.digest, attempt, environment: run.environmentDigest }
        const browser = run.expected.some(item => usesBrowser(item.group))
        const outcome = await execute(run.expected, binding, (name, reason) => console.error(name, reason),
          browser ? 150_000 : undefined)
        if (run.facts.host !== 'none') {
          const final = environment(run.facts.host)
          assert(final.hostVerified && final.fingerprint === run.facts.fingerprint, 'host changed during verification')
        }
        outcomes.push(outcome)
        if (!firstFailure && outcome.firstFailure) {
          firstFailure = { ...outcome.firstFailure, elapsedMs: Math.round(performance.now() - started) }
        }
      }
      const result = outcomes.length === 1 ? outcomes[0] : {
        verdict: outcomes.some(row => row.verdict === 'FAIL') ? 'FAIL'
          : outcomes.some(row => row.verdict === 'BLOCKED') ? 'BLOCKED' : 'PASS',
        failed: outcomes.flatMap(row => row.failed),
        blocked: outcomes.flatMap(row => row.blocked),
        receipts: outcomes.flatMap(row => row.receipts),
        firstFailure,
        elapsedMs: Math.round(performance.now() - started),
      }
      Object.assign(report, result)
      if (result.verdict !== 'PASS') {
        console.error(JSON.stringify({ failed: result.failed, blocked: result.blocked }).slice(0, 1300))
      }
      if (result.verdict === 'PASS' && release) {
        const receipt = release
        const verifier = process.env.GITHUB_ACTIONS === 'true' ? 'github-actions/' + attempt : 'local-replay/' + attempt
        const proof = await auditCoInstall({ commit: refs.head, attempt, authors: receipt.authors }, verifier)
        checkReleaseResult(receipt, refs.head, proof)
        report.distribution = proof
      }
      const end = revisions(mode)
      assert.equal(end.digest, refs.digest, 'checkout changed during checks')
    }
  } catch (error) {
    report.reason = String(error.message).slice(0, 1000)
    report.verdict = /BLOCKED:|not ready|not enabled/.test(report.reason) ? 'BLOCKED' : 'FAIL'
    console.error(report.reason)
  } finally {
    report.durationMs = Math.round(performance.now() - start)
    persist(out, report)
  }
  if (report.verdict !== 'PASS') {
    console.error('Reproduce with ' + report.run + '. Downstream checks require a current positive result.')
    process.exitCode = report.verdict === 'FAIL' ? 1 : 2
  }
  console.log(report.verdict, report.receipts?.length ?? report.kind ?? 'preflight', report.durationMs + 'ms', out)
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2])
