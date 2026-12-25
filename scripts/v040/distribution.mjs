import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { buildProduct } from './build.mjs'
import { reloadEntry, verifyReleaseTree } from './release-content.mjs'
import { originalTrial, repairTrial, retrialTrial, secondTrial, upgradeTrial, archiveTrial, skillsTrial, largeTrial, headlessTrial, trialVersion, formalVersion, devVersion } from './release-version.mjs'
import { checkIndependentVerdict } from './schedule.mjs'

// Delivery is a one-off requirement for the cutover, the release and its tag.
// All three need their own fresh test run against the actual checkout.
export function deliveryForRelease(ledger, version) {
  const headless = version === headlessTrial
  const trial = version === trialVersion || headless
  assert(trial || version === formalVersion, 'unsupported release candidate')
  if (trial) assert(!ledger.receipts['R7.2'], 'trial cannot follow formal delivery')
  assert.equal(ledger.active.length, 0, 'unfinished assignments')
  for (const id of ledger.nodes.keys()) {
    if (trial && id === 'R7.2') continue
    if (headless && id === 'R7.11') continue
    assert(ledger.receipts[id], 'unfinished delivery ' + id)
  }
  const required = ['R5.4', 'R7.2首', 'R7.3', 'R7.4', 'R7.5', 'R7.6', 'R7.7', 'R7.8', 'R7.9', 'R7.10']
  if (!headless) required.push('R7.11')
  if (!trial) required.push('R7.2')
  const versions = {
    'R7.2首': originalTrial, 'R7.3': repairTrial, 'R7.4': retrialTrial,
    'R7.5': secondTrial, 'R7.6': upgradeTrial, 'R7.7': archiveTrial,
    'R7.8': skillsTrial, 'R7.9': largeTrial, 'R7.10': headlessTrial, 'R7.11': trialVersion, 'R7.2': formalVersion,
  }
  const seen = new Set()
  for (const node of required) {
    const item = ledger.receipts[node]
    assert(item, 'missing independent delivery')
    assert.equal(item.node, node)
    if (node !== 'R5.4') assert.equal(item.version, versions[node])
    checkIndependentVerdict(item.judgment, item.authors)
    assert(!seen.has(item.commit), 'candidate must be verified separately from initial delivery')
    seen.add(item.commit)
    assert.equal(item.judgment.commit, item.commit, 'unrelated independent judgment')
    assert.equal(typeof item.judgment.rerun, 'string')
    assert(item.judgment.rerun.trim(), 'no rerun command')
  }
  return ledger.receipts[required.at(-1)]
}

export function checkReleaseResult(receipt, commit, proof) {
  assert.equal(proof.commit, commit, 'fresh verification belongs to a different commit')
  assert.equal(proof.verdict, 'pass', 'missing release verdict')
  assert.deepEqual(proof.authors, receipt.authors, 'release authors changed')
  assert.deepEqual(proof.digests, receipt.judgment.digests, 'release package digests changed')
}

const packaged = path => path === reloadEntry || /^(?:packages\/session-guard\/)?dist(?:\/|$)/.test(path)
const manifest = path => path === 'package.json' || path === 'packages/session-guard/package.json'

// A release needs to be built before its acceptance receipt can exist.
// Keep ordinary source-only work possible between releases.
export function changedDistribution({ files, dirty }, version) {
  const changed = files.some(packaged) || (version !== devVersion && files.some(manifest))
  if (changed) {
    assert.notEqual(version, devVersion, 'distribution in a development checkout')
    assert.equal(dirty.length, 0, 'commit release changes before verifying Git outputs')
  }
  return changed
}

export async function reproduceDistribution(commit, attempt) {
  const dir = join('.artifacts', 'v040', 'packages', attempt)
  await mkdir(dir, { recursive: true })
  const builds = {}
  for (const product of ['team', 'guard']) {
    const build = await buildProduct(product, dir)
    assert.equal(build.environment.commit, commit, 'wrong build checkout')
    builds[product] = build.root
  }
  return (await verifyReleaseTree('.', commit, builds)).digest
}
