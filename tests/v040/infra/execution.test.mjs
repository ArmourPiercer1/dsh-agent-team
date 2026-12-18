import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFile, readFile, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import test from 'node:test'
import { newHome } from '../support/home.mjs'
import { verifyReport } from '../../../scripts/v040/evidence.mjs'
import { verifyWorkflow } from '../../../scripts/v040/targets.mjs'

test('node runner observes skipped, failed, unnamed and extra executions without reusing evidence', { timeout: 20000 }, async () => {
  const root = await newHome('results')
  const subject = relative(process.cwd(), join(root, 'activity.mjs'))
  const driver = join(root, 'driver.mjs')
  const module = new URL('../../../scripts/v040/run.mjs', import.meta.url)
  await writeFile(driver, [
    'import {execute, persist} from ' + JSON.stringify(module.href),
    'const [file, location] = process.argv.slice(2)',
    'const cases = [{file, id:"unit.read", name:"read", group:"infra", owner:"runner", product:"shared",',
    '  variant:"local", backend:"none", host:"none", assertions:["local read"], evidence:["test:pass"]}]',
    'const result = await execute(cases, {attempt:"probe"}, () => {}, 3000)',
    'persist(location,result)',
  ].join('\n'))
  const { NODE_TEST_CONTEXT, ...env } = process.env
  async function attempt(name, code, expected) {
    const file = join(root, name + '.json')
    await writeFile(subject, "import test from 'node:test'\n" + code + '\n')
    const result = spawnSync(process.execPath, [driver, subject, file], { encoding: 'utf8', env, timeout: 6500 })
    if (!expected) {
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /EEXIST/)
      return
    }
    assert.equal(result.status, 0, result.stderr)
    const payload = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(payload.verdict, expected, JSON.stringify(payload))
  }
  await attempt('first', "test('read', () => { throw Error('deliberate failure') })", 'FAIL')
  await attempt('first', "test('read', () => {})")
  assert.match(await readFile(join(root, 'first.json'), 'utf8'), /deliberate failure/)
  await attempt('skip', "test('read', t => t.skip())", 'BLOCKED')
  await attempt('duplicate', "test('read', () => {}); test('read', () => {})", 'FAIL')
  await attempt('unknown', "test('other', () => {})", 'FAIL')
  await attempt('valid', "test('read', () => {})", 'PASS')
  assert.equal((await readdir(root)).filter(name => name.endsWith('.json')).length, 5)
})

test('merge verification rejects stale, spoofed and incomplete remote jobs', async () => {
  const file = '.github/workflows/v040-check.yml'
  const steps = verifyWorkflow(file, await readFile(file, 'utf8')).map(name => ({ name, conclusion: 'success' }))
  const head = 'a'.repeat(40)
  const run = { head_sha: head, id: 8, run_attempt: 2, status: 'completed', conclusion: 'success',
    event: 'pull_request', path: file, head_repository: { full_name: 'ArmourPiercer1/dsh-agent-team' } }
  const job = { name: 'v040-verified-tests', run_id: 8, run_attempt: 2, conclusion: 'success', steps }
  const check = (source, jobs) => verifyReport({ head, event: 'pull_request', file, run: source, jobs })
  assert.doesNotThrow(() => check(run, [job]))
  for (const patch of [{ head_sha: 'b'.repeat(40) }, { conclusion: 'skipped' }, { run_attempt: 3 }, { event: 'push' },
    { path: 'other.yml' }, { head_repository: { full_name: 'external/fork' } }]) {
    assert.throws(() => check({ ...run, ...patch }, [job]))
  }
  for (const jobs of [[], [job, job], [{ ...job, run_id: 7 }], [{ ...job, steps: steps.slice(1) }],
    ...['skipped', 'failure'].map(conclusion => [{ ...job, steps: [...steps.slice(0, -1), { name: 'Evidence', conclusion }] }])]) {
    assert.throws(() => check(run, jobs))
  }
})
