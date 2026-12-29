// Run each sample in a fresh process. Runtime compilation belongs outside
// the measurement, as it does for the already compiled previous release.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'

const [option, root, ...rest] = process.argv.slice(2)
assert(option === '--baseline-root' && root && !rest.length, 'usage: compare.mjs --baseline-root <v0.3.6>')
const run = (...args) => JSON.parse(execFileSync(process.execPath, args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 30000,
}))
const base = '.artifacts/v040'
await mkdir(base, { recursive: true })
// The home helper resolves its repository three directories above the module.
const dir = await mkdtemp(join(base, 'comparison-'))
try {
  // A child can inherit the launcher's peak RSS on Linux. Keep the bundler
  // out of the process that will spawn both measured executables.
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { rolldown } from 'rolldown'
    const dir = process.argv[1]
    const build = await rolldown({ input: 'tests/v040/journeys/measure.mjs', platform: 'node' })
    try {
      await build.write({ format: 'esm', dir, entryFileNames: 'sample.mjs', chunkFileNames: '[hash].mjs' })
    } finally {
      await build.close()
    }
  `, dir], { stdio: 'inherit', timeout: 30000 })
  const samples = []
  for (let i = 0; i < 3; i++) {
    const previous = run('tests/v040/baseline/measure.mjs', option, root)
    const current = run(join(dir, 'sample.mjs'))
    for (const key of ['platform', 'node', 'iterations', 'warmupIterations']) assert.equal(current[key], previous[key])
    samples.push({ previous, current })
  }
  const investigate = ['p50Ms', 'p95Ms', 'maxRSSKiB'].filter(key =>
    samples.every(({ previous, current }) => current[key] > previous[key] * 1.2))
  console.log(JSON.stringify({ samples, investigate }))
} finally {
  await rm(dir, { recursive: true, force: true })
}
