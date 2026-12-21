import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { newHome, requireHome } from '../support/home.mjs'

const BASELINE = '0.3.6'
const WARMUPS = 5, ITERATIONS = 50, LIFECYCLE_ITERATIONS = 50, PAYLOAD_BYTES = 4096
const refuse = message => Object.assign(new Error(message), { code: 'MEASURE_REFUSED' })
const round = value => Math.round(value * 1000) / 1000
const percentile = (sorted, fraction) => sorted[Math.ceil(sorted.length * fraction) - 1]
const platform = process.platform + '-' + process.arch

const baselineReference = {
  baseline: `v${BASELINE}`,
  schema: 'v040-baseline-fs-guard-read-v1',
  scope: 'hot-fs-guard-check-plus-real-disk-readFile',
  evidence: 'tests/v040/baseline/v0.3.6-linux-x64.json',
}

async function procResources() {
  const threadIds = await readdir('/proc/self/task')
  const fileDescriptors = (await readdir('/proc/self/fd')).length
  const childIds = new Set()
  for (const threadId of threadIds) {
    const children = await readFile(`/proc/self/task/${threadId}/children`, 'utf8')
    for (const childId of children.trim().split(/\s+/).filter(Boolean)) childIds.add(childId)
  }
  return {
    processes: 1 + childIds.size,
    threads: threadIds.length,
    fileDescriptors,
    immediateChildren: childIds.size,
  }
}

async function main() {
  if (process.argv.length !== 2) throw refuse('usage: node tests/v040/journeys/measure.mjs')
  if (process.platform !== 'linux' || process.arch !== 'x64' || process.versions.node.split('.')[0] !== '24') {
    throw refuse('Linux x64 with Node 24 is required')
  }

  const home = await newHome('journey-measure')
  let session
  try {
    await mkdir(join(home, 'src'), { mode: 0o700 })
    const payload = Buffer.alloc(PAYLOAD_BYTES, 0x61)
    const payloadText = payload.toString('utf8')
    await writeFile(join(home, 'src', 'probe.bin'), payload, { flag: 'wx', mode: 0o600 })
    await writeFile(join(home, 'private.bin'), payload, { flag: 'wx', mode: 0o600 })

    const coldStart = performance.now()
    const { compilePolicy } = await import('@dsh-agent-team/policy')
    const { openSession } = await import('../../../packages/execution/src/session.ts')
    const { examples, key } = await import('../policy/examples.ts')
    const example = examples(home).find(({ input }) =>
      input.context.subject.product === 'team' &&
      input.context.subject.role === 'member' &&
      input.context.subject.member === 'researcher')
    if (!example) throw refuse('researcher policy example is unavailable')
    const compiled = compilePolicy(example.input)
    if (!compiled.ok) throw refuse(compiled.reason)
    const snapshot = compiled.value
    const context = snapshot.context
    session = openSession(context, snapshot)
    const coldImportCompileOpenMs = round(performance.now() - coldStart)

    const readKey = key('read')
    const call = (target, callId) => session.read({
      context, key: readKey, service: 'files', callId, target, deadline: Date.now() + 86_400_000,
    })
    const readApproved = callId => {
      const result = call('src/probe.bin', callId)
      if (!result.ok) throw new Error(`approved read refused: ${result.reason}`)
      assert.equal(result.value.length, payloadText.length)
      return result.value
    }
    assert.equal(readApproved('sanity-approved'), payloadText)
    assert.deepEqual(call('private.bin', 'sanity-denied'), { ok: false, reason: 'read denied' })

    for (let index = 0; index < WARMUPS; index += 1) readApproved(`warmup-${index}`)
    const samplesMs = []
    for (let index = 0; index < ITERATIONS; index += 1) {
      const start = performance.now()
      readApproved(`sample-${index}`)
      samplesMs.push(round(performance.now() - start))
    }
    const sorted = [...samplesMs].sort((left, right) => left - right)
    const hotResources = await procResources()
    const hotMaxRSSKiB = process.resourceUsage().maxRSS
    const hotClose = await session.close()
    assert.equal(hotClose, 'stopped')
    session = undefined

    const lifecycleBaseline = await procResources()
    // Use file-only sessions here. Starting a terminal would mix its intentional
    // lifetime with the resources of the synchronous read path.
    const fileGeneration = generation => {
      const input = example.input
      const next = compilePolicy({
        ...input,
        context: { ...context, subject: { ...context.subject, generation }, revision: generation },
        capabilities: input.capabilities.filter(item => item.key.name === 'read'),
        tools: input.tools.filter(item => item.key.name === 'read'),
      })
      if (!next.ok) throw refuse(next.reason)
      return next.value
    }
    const initial = fileGeneration(1)
    const updated = fileGeneration(2)
    const fdSeries = [], threadSeries = [], childSeries = []
    for (let index = 0; index < LIFECYCLE_ITERATIONS; index += 1) {
      const probe = openSession(initial.context, initial)
      let fresh
      let status
      try {
        await probe.start()
        const result = probe.read({
          context, key: readKey, service: 'files', callId: `lifecycle-${index}`,
          target: 'src/probe.bin', deadline: Date.now() + 86_400_000,
        })
        if (!result.ok) throw new Error(`lifecycle read refused: ${result.reason}`)
        assert.equal(result.value.length, payloadText.length)
        fresh = await probe.replace(updated.context, updated)
        const check = { key: readKey, service: 'files', callId: 'after', target: 'src/probe.bin', deadline: Date.now() + 60000 }
        assert.equal(probe.read({ context, ...check }).ok, false)
        assert.equal(fresh.read({ context: updated.context, ...check }).ok, true)
      } finally {
        if (fresh) assert.equal(await fresh.close(), 'stopped')
        status = await probe.close()
      }
      assert.equal(status, 'stopped')
      const current = await procResources()
      fdSeries.push(current.fileDescriptors)
      threadSeries.push(current.threads)
      childSeries.push(current.immediateChildren)
      assert.equal(current.immediateChildren, 0, `child process observed after lifecycle ${index + 1}`)
      assert.ok(current.fileDescriptors <= lifecycleBaseline.fileDescriptors, `file descriptor growth after lifecycle ${index + 1}`)
      assert.ok(current.threads <= lifecycleBaseline.threads, `thread growth after lifecycle ${index + 1}`)
    }
    const finalResources = await procResources()
    const lifecycleMaxRSSKiB = process.resourceUsage().maxRSS

    const record = {
      schema: 'v040-journeys-session-fs-read-v1',
      target: 'current-v040',
      baselineReference,
      comparability: {
        verdict: 'not-same-code-path',
        shared: ['linux-x64-node24', 'payloadBytes', 'warmupIterations', 'iterations', 'percentileMethod', 'resourceUnits'],
        baseline: 'v0.3.6 createMemberFsGuard + fs/promises readFile',
        current: 'v0.4 openSession admission + policy revalidation + readBoundFile',
        differences: [
          'cold start includes policy import/compile and session open instead of module import plus guard construction',
          'hot reads include session admission and policy revalidation absent from the baseline guard check',
          'resource counts are whole-process snapshots; compare only on the same host with alternating runs',
        ],
      },
      scope: 'session-admission-policy-revalidation-bound-fs-read',
      payloadBytes: PAYLOAD_BYTES,
      coldImportCompileOpenMs,
      warmupIterations: WARMUPS,
      iterations: ITERATIONS,
      p50Ms: percentile(sorted, 0.5),
      p95Ms: percentile(sorted, 0.95),
      maxRSSKiB: hotMaxRSSKiB,
      node: process.version,
      platform,
      processes: hotResources.processes,
      threads: hotResources.threads,
      fileDescriptors: hotResources.fileDescriptors,
      immediateChildren: hotResources.immediateChildren,
      samplesMs,
      lifecycle: {
        iterations: LIFECYCLE_ITERATIONS,
        operation: 'start + allowed read + replace + check retired and new generations + close',
        baselineResources: lifecycleBaseline,
        finalResources,
        maxRSSKiB: lifecycleMaxRSSKiB,
        fileDescriptors: fdSeries,
        threads: threadSeries,
        immediateChildren: childSeries,
      },
    }
    process.stdout.write(`${JSON.stringify(record)}\n`)
  } finally {
    try {
      if (session) await session.close().catch(() => undefined)
    } finally {
      await rm(await requireHome(home), { recursive: true })
    }
  }
}

main().catch(error => {
  if (error?.code === 'MEASURE_REFUSED') process.stderr.write(`measurement refused: ${error.message}\n`)
  else process.stderr.write(`measurement failed: ${error?.code ?? error?.name ?? 'Error'}\n`)
  process.exitCode = 1
})
