import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { newHome } from '../support/home.mjs'

const BASELINE = '0.3.6', WARMUPS = 5, ITERATIONS = 50
const refuse = message => Object.assign(new Error(message), { code: 'MEASURE_REFUSED' })
const round = value => Math.round(value * 1000) / 1000
const percentile = (sorted, fraction) => sorted[Math.ceil(sorted.length * fraction) - 1]

function parseArguments(argv) {
  if (argv.length === 0) return process.cwd()
  if (argv.length !== 2 || argv[0] !== '--baseline-root' || !argv[1] || argv[1].startsWith('--')) {
    throw refuse('usage: measure.mjs [--baseline-root <trusted checkout>]')
  }
  return resolve(argv[1])
}

async function validateBaseline(candidate) {
  if (process.platform !== 'linux' || process.versions.node.split('.')[0] !== '24') throw refuse('Linux with Node 24 is required')
  const root = await realpath(candidate)
  if (!(await stat(root)).isDirectory()) throw refuse('baseline root must be a directory')
  const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  if (metadata.version !== BASELINE) throw refuse('baseline version is incompatible')
  const modulePath = join(root, 'packages/runtime/dist/packages/runtime/team-services/src/fs.js')
  if (!(await stat(modulePath)).isFile()) throw refuse('baseline FS module is incompatible')
  const git = args => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (git(['rev-parse', '--show-toplevel']).trim() !== root || await realpath(modulePath) !== modulePath) {
    throw refuse('expected a clean, dedicated checkout')
  }
  const released = git(['rev-parse', 'v0.3.6^{commit}']).trim()
  if (released !== '6280d6762b8ba4d96e1cb57d7e0bc3cf73e0589f') throw refuse('baseline tag changed')
  git(['diff', '--no-ext-diff', '--exit-code', '--quiet', released, '--', 'packages/runtime/dist'])
  return { root, modulePath }
}

async function guardedRead(guard, targetPath, expectedBytes) {
  await guard('readText', targetPath)
  const bytes = await readFile(targetPath)
  if (bytes.length !== expectedBytes) throw new Error('unexpected read length')
}

async function main() {
  const baselineRoot = parseArguments(process.argv.slice(2))
  const { root, modulePath } = await validateBaseline(baselineRoot)
  const dshHome = await newHome('baseline')
  process.env.DSH_HOME = dshHome
  const nested = join(dshHome, 'run')
  await mkdir(nested)
  const targetPath = join(nested, 'probe.bin')
  const payload = Buffer.alloc(4096, 0x61)
  await writeFile(targetPath, payload, { flag: 'wx' })
  const rules = { mode: 'restricted', allow: [nested], deny: [], ask: [] }
  const policy = { memberIdentity: 'v040-baseline-reader', templateId: 'worker', revision: 'baseline', instanceGeneration: 1, read: rules, write: rules, network: { access: 'allow' } }
  const coldStart = performance.now()
  const loaded = await import(pathToFileURL(modulePath).href)
  if (typeof loaded.createMemberFsGuard !== 'function') throw refuse('FS guard export is incompatible')
  const guard = loaded.createMemberFsGuard(policy)
  const coldModuleAndGuardMs = round(performance.now() - coldStart)
  await guard('readText', targetPath)
  await assert.rejects(() => guard('readText', join(root, 'package.json')), { code: 'IO_READ_DENIED' })
  for (let index = 0; index < WARMUPS; index += 1) await guardedRead(guard, targetPath, payload.length)
  const samplesMs = []
  for (let index = 0; index < ITERATIONS; index += 1) {
    const start = performance.now()
    await guardedRead(guard, targetPath, payload.length)
    samplesMs.push(round(performance.now() - start))
  }
  const sorted = [...samplesMs].sort((left, right) => left - right)
  const threadIds = await readdir('/proc/self/task')
  const fileDescriptors = (await readdir('/proc/self/fd')).length
  const childIds = new Set()
  for (const threadId of threadIds) {
    const children = await readFile(`/proc/self/task/${threadId}/children`, 'utf8')
    for (const childId of children.trim().split(/\s+/).filter(Boolean)) childIds.add(childId)
  }
  const record = {
    schema: 'v040-baseline-fs-guard-read-v1',
    baseline: `v${BASELINE}`,
    scope: 'hot-fs-guard-check-plus-real-disk-readFile',
    coldModuleAndGuardMs,
    warmupIterations: WARMUPS,
    iterations: ITERATIONS,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    maxRSSKiB: process.resourceUsage().maxRSS,
    node: process.version,
    platform: process.platform + '-' + process.arch,
    processes: 1 + childIds.size,
    threads: threadIds.length,
    fileDescriptors,
    immediateChildren: childIds.size,
    samplesMs,
  }
  process.stdout.write(`${JSON.stringify(record)}\n`)
}

main().catch(error => {
  if (error?.code === 'MEASURE_REFUSED') process.stderr.write(`measurement refused: ${error.message}\n`)
  else process.stderr.write(`measurement failed: ${error?.code ?? error?.name ?? 'Error'}\n`)
  process.exitCode = 1
})
