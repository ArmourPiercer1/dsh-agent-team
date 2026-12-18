// Invoked by the integrator, outside the PR's own workflow. Inputs are the
// GitHub Actions run and jobs responses, not a status supplied by the subject.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { repository } from './scope.mjs'
import { verifyWorkflow, verifyJobs } from './targets.mjs'

export function verifyReport({ head, event, file, run, jobs }) {
  assert(/^[a-f0-9]{40}$/.test(head) && ['pull_request', 'push', 'workflow_dispatch'].includes(event))
  assert(['.github/workflows/v040-check.yml', '.github/workflows/v040-release.yml'].includes(file))
  assert(run.id > 0 && run.run_attempt > 0)
  assert.equal(run.head_repository.full_name.toLowerCase(), repository.toLowerCase())
  assert.equal(run.path, file)
  assert.equal(run.head_sha, head)
  assert.equal(run.event, event)
  assert.equal(run.status, 'completed')
  assert.equal(run.conclusion, 'success')
  const name = file.endsWith('v040-check.yml') ? 'v040-verified-tests' : 'v040-release-audit'
  const selected = jobs.filter(job => job.name === name)
  assert.equal(selected.length, 1, 'missing or repeated job ' + name)
  const [job] = selected
  assert.equal(job.run_id, run.id)
  assert.equal(job.run_attempt, run.run_attempt)
  assert.equal(job.conclusion, 'success')
  verifyJobs(job.steps, verifyWorkflow(file, readFileSync(file, 'utf8')))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [head, event, file, runPath, jobsPath] = process.argv.slice(2)
  const read = path => JSON.parse(readFileSync(path, 'utf8'))
  verifyReport({ head, event, file, run: read(runPath), jobs: read(jobsPath).jobs })
  console.log('Verified', file, head, event)
}
