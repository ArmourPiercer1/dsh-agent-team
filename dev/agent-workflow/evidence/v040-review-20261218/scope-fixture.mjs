import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { activation, report, scopeFile, sourceManifest, checkCandidate, digest, branch, repository, resolveScope } from '../../../../scripts/v040/scope.mjs'

export function exerciseScope() {
  const cwd = mkdtempSync(join(tmpdir(), 'team-scope-check-'))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=test@example.invalid',
    '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
  const put = (file, text) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    writeFileSync(join(cwd, file), text)
  }
  const commit = () => {
    git('add', '.')
    git('commit', '-qm', 'exercise selection')
    return git('rev-parse', 'HEAD')
  }
  const repo = { full_name: repository }
  const pr = (sha, ref = branch, targetRepo = repo) => resolveScope(cwd, 'pull_request', {
    repository: repo, pull_request: { base: { sha, ref, repo: targetRepo }, head: { ref: branch, sha, approved: true } }
  })
  try {
    git('init', '-q')
    const scope = readFileSync(scopeFile, 'utf8').replaceAll('\r', '')
    const config = JSON.parse(scope)
    put(scopeFile, scope)
    for (const file of [config.plan, 'scripts/v040/scope.mjs', ...config.design.slice(1).map(f => 'docs/design/' + f)]) {
      put(file, 'reviewed content')
    }
    const planCommit = commit()
    for (const ref of ['master', 'stable', 'unknown', 'refs/heads/' + branch, '']) {
      assert.equal(pr(planCommit, ref).line, 'maintenance')
    }
    assert.equal(pr(planCommit, branch, { full_name: 'foreign/fork' }).line, 'maintenance')
    assert.equal(resolveScope(cwd, 'workflow_dispatch', {}).line, 'maintenance')
    assert.throws(() => pr(planCommit))
    const body = 'Verdict: APPROVE\nReviewed ' + planCommit + '\n'
    const record = {
      version: 1, target: config.baseRef, planCommit, decision: 'approve',
      manifest: sourceManifest(cwd, planCommit), previousReceipt: null,
      scopeSha256: digest(scope), reviewSha256: digest(body), reviewer: 'opencode-go/deepseek-v4.1-flash',
      integrator: 'codex'
    }
    put(report, body)
    const approve = fields => { put(activation, JSON.stringify({ ...record, ...fields })); return commit() }
    const trusted = approve({})
    assert.equal(pr(trusted).planCommit, planCommit)
    const tampered = ['docs/design/31-v040-rebuild.md', 'docs/plans/active/v0.4.0-health/acceptance.md', 'docs/plans/active/v0.4.0-health/ownership.json']
    for (const file of tampered) {
      put(file, 'unaudited edit')
      const changed = commit()
      assert.throws(() => checkCandidate(cwd, trusted, changed), /ordinary task/)
      assert.throws(() => pr(changed), /plan drift/)
      git('revert', '--no-edit', changed)
    }
    put('packages/example.ts', 'source')
    const task = commit()
    checkCandidate(cwd, trusted, task)
    assert.equal(pr(task).planCommit, planCommit)
    const event = { ref: config.baseRef, repository: repo, before: trusted }
    assert.equal(resolveScope(cwd, 'push', event).line, 'rebuild')
    for (const field of ['forced', 'deleted', 'created']) {
      assert.equal(resolveScope(cwd, 'push', { ...event, [field]: true }).line, 'maintenance')
    }
    assert.throws(() => pr(approve({ reviewer: 'codex' })))
    assert.throws(() => pr(approve({ planCommit: trusted })))
    assert.throws(() => pr(approve({ decision: 'reject' })))
    put(scopeFile, scope.replace(branch, 'master'))
    assert.throws(() => pr(commit()))
    assert.equal(pr(trusted).line, 'rebuild', 'the candidate must not control the target tree')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
