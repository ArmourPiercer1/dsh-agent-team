import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import * as scope from '../../../scripts/v040/scope.mjs'
import { checkPlan } from './transition.mjs'
import { reviewedInventory } from './workflow-review.mjs'

test('workflow review refuses dirty and mixed changes before evaluating a grant', () => {
  const files = ['v040-check', 'v040-release'].map(f => '.github/workflows/' + f + '.yml')
  assert.throws(() => reviewedInventory({ files, dirty: ['package.json'] }), /clean checkout/)
  for (const extra of ['tests/v040/support/home.mjs', 'package.json', 'scripts/v040/check.mjs']) {
    assert.throws(() => reviewedInventory({ files: [...files, extra], dirty: [] }), /delivered alone/)
  }
  assert.throws(() => reviewedInventory({ files: files.slice(0, 1), dirty: [] }), /delivered alone/)
})

test('approved handoff requires the prior tree, isolated reviewed merge and linked receipt', () => {
  const original = process.cwd()
  const scratch = resolve('.artifacts/v040')
  mkdirSync(scratch, { recursive: true })
  const fixture = mkdtempSync(join(scratch, 'transfer-'))
  try {
    process.chdir(fixture)
    const git = (...args) => execFileSync('git', ['-c', 'user.name=local-test',
      '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    const write = (path, body) => {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body))
    }
    const commit = message => {
      git('add', '--all')
      git('commit', '-q', '-m', message)
      return git('rev-parse', 'HEAD')
    }
    git('init', '-q', '-b', 'initial')
    const config = { version: 1, default: 'maintenance', baseRef: 'refs/heads/' + scope.branch,
      plan: scope.planDir + 'README.md', design: ['T15', '31-v040-rebuild.md', '32-v040-experience.md'],
      activation: 'target-ref-and-approved-plan', maintenanceAuthority: 'scripts/current-authority.mjs' }
    write(scope.scopeFile, config)
    write(config.plan, 'fixture')
    for (const f of config.design.slice(1)) write('docs/design/' + f, 'fixture')
    const planFiles = [
      'docs/design/04-decision-register.md',
      'docs/design/32-v040-experience.md',
      scope.planDir + 'implementation.md',
      scope.planDir + 'ownership.json',
      scope.planDir + 'parallel.md',
      scope.planDir + 'shared.json',
    ]
    for (const p of planFiles) write(p, 'old')
    const initial = commit('synthetic fixture only')
    const report = p => 'Fixture only, no external review. ' + p + '\nVerdict: APPROVE\n'
    const record = (planCommit, previousReceipt) => {
      write(scope.report, report(planCommit))
      write(scope.activation, { version: 1, target: config.baseRef, decision: 'approve', reviewer: 'opencode-go/deepseek-v4.1-flash',
        integrator: 'codex', scopeSha256: scope.digest(JSON.stringify(config)), planCommit, previousReceipt,
        reviewSha256: scope.digest(report(planCommit)), manifest: scope.sourceManifest('.', planCommit) })
      return commit('synthetic approval fixture')
    }
    const prior = record(initial, null)
    git('switch', '-qc', 'proposal')
    for (const p of planFiles) write(p, 'next')
    const proposal = commit('scoped fixture')
    git('switch', '-q', 'initial')
    write('dev/engineering/v040/targets/operational-handoff.json', {
      from: initial, priorReceipt: prior, basis: prior, proposal, reviewSha256: scope.digest(report(proposal)),
    })
    const base = commit('synthetic target grant')
    assert.equal(checkPlan(scope, prior, base), false)
    assert.throws(() => checkPlan(scope, base, proposal))
    git('merge', '--no-ff', '-q', '-m', 'integrate isolated proposal', proposal)
    const approved = record(proposal, prior)
    assert.equal(checkPlan(scope, base, approved), true)
    assert.throws(() => checkPlan(scope, prior, approved))
    write(scope.report, report(proposal) + 'modified after approval\n')
    assert.throws(() => checkPlan(scope, base, commit('changed review')), /unreviewed report/)
    write(scope.report, report(proposal))
    write('unexpected', 'not a plan input')
    assert.throws(() => checkPlan(scope, base, commit('extra path')), /mixed plan/)
  } finally {
    process.chdir(original)
    rmSync(fixture, { recursive: true })
  }
})
