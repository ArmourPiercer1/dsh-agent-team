import assert from 'node:assert/strict'
import { readFile, readdir, rm } from 'node:fs/promises'
import { requireHome } from '../support/home.mjs'
import { dirname, join } from 'node:path'
import { compilePolicy } from '@dsh-agent-team/policy'
import { openSession } from '../../../packages/execution/src/session.ts'
import { fixture } from '../linux/fixture.ts'
const backend = process.argv[2] ?? 'landlock'
assert.ok(
  process.argv.length <= 3 && ['landlock', 'bwrap'].includes(backend),
  'usage: node terminals.mjs [landlock|bwrap]',
)
const ROUNDS = 50,
  OP_TIMEOUT_MS = 20_000,
  TOTAL_TIMEOUT_MS = 180_000,
  CALL_TTL_MS = 60_000
const KEY = { source: 'native', owner: 'v040-journey', name: 'bash' }
const CEILINGS = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}
const LIMITS = { handles: 1, listeners: 2, threads: 1, fds: 2 }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function bounded(task, label, ms = OP_TIMEOUT_MS) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out: ${label}`)), ms)
  })
  try {
    return await Promise.race([task, timeout])
  } finally {
    clearTimeout(timer)
  }
}
function outputTracker() {
  let text = ''
  return {
    append: chunk => {
      if (chunk) text += chunk
    },
    async waitFor(marker) {
      for (const until = Date.now() + OP_TIMEOUT_MS; !text.includes(marker); await sleep(10)) {
        if (Date.now() > until) throw new Error(`timed out waiting for ${marker}`)
      }
    },
  }
}
async function optional(task) {
  try {
    return await task()
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ESRCH') return undefined
    throw error
  }
}
async function descendants(root) {
  const found = [],
    queue = [root],
    visited = new Set(queue)
  for (let index = 0; index < queue.length; index += 1) {
    const pid = queue[index],
      tasks = await optional(() => readdir(`/proc/${pid}/task`))
    for (const task of tasks ?? []) {
      const text = await optional(() => readFile(`/proc/${pid}/task/${task}/children`, 'utf8'))
      for (const token of text?.match(/\d+/g) ?? []) {
        const child = Number(token)
        if (!visited.has(child)) {
          visited.add(child)
          found.push(child)
          queue.push(child)
        }
      }
    }
  }
  return found
}
async function startStamp(pid) {
  const text = await optional(() => readFile(`/proc/${pid}/stat`, 'utf8'))
  return text
    ?.slice(text.lastIndexOf(')') + 2)
    .trim()
    .split(/\s+/)[19]
}
const seen = new Set()
async function remember(pids) {
  for (const pid of pids) {
    const stamp = await startStamp(pid)
    if (stamp !== undefined) seen.add(`${pid}:${stamp}`)
  }
}
async function aliveRecorded() {
  const live = []
  for (const item of seen) {
    const [pid, stamp] = item.split(':')
    if ((await startStamp(Number(pid))) === stamp) live.push(Number(pid))
  }
  return live
}
async function observe() {
  const children = await descendants(process.pid)
  await remember(children)
  const handles = process.getActiveResourcesInfo()
  return {
    handles: handles.length,
    listeners: process.eventNames().reduce((n, name) => n + process.listenerCount(name), 0),
    threads: (await readdir('/proc/self/task')).length,
    fds: (await readdir('/proc/self/fd')).length,
    children: children.length,
  }
}
function contextFor(fx, session, generation) {
  return {
    subject: { product: 'guard', host: 'v040-journey', session, generation },
    workspace: fx.workspace,
    revision: generation,
  }
}
function snapshotFor(fx, context) {
  const read = { allow: backend === 'bwrap' ? [fx.data, fx.out] : [fx.data], deny: [], default: 'deny' },
    write = { allow: [fx.out], deny: [], default: 'deny' }
  const capability = {
    key: KEY,
    service: 'pty',
    executor: 'terminal',
    effects: ['read', 'write', 'execute'],
    runtime: { read: fx.bash.read, write: [] },
  }
  const tool = {
    key: KEY,
    hard: [{ source: 'deployment', rules: CEILINGS }],
    template: { read, write, execute: 'allow' },
  }
  const compiled = compilePolicy({ context, backend, capabilities: [capability], tools: [tool] })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}
function servicesFor(fx, output) {
  const runtime = {
    namespaceProvider: fx.namespaceProvider,
    helper: fx.helper,
    helperSha256: fx.helperSha256,
    program: fx.bash.program,
    cwd: fx.workspace,
    executables: [fx.bash.program, fx.bash.loader],
    protectedRoots: [fx.protectedRoot],
    maxOutputBytes: 1_048_576,
    output,
  }
  return { entries: [{ key: KEY, resident: true, runtime }] }
}
const sessionFor = (fx, context, output) =>
  openSession(context, snapshotFor(fx, context), servicesFor(fx, output))
const sendCall = (context, callId, data) => ({
  context,
  key: KEY,
  service: 'pty',
  callId,
  deadline: Date.now() + CALL_TTL_MS,
  kind: 'send',
  data,
})
const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`
async function exercise(fx, session, context, output, tag) {
  const marker = `V040-JOURNEY-${tag}-OK managed-readable`,
    payload = `written-${tag}`,
    file = join(fx.out, `journey-${tag}.txt`)
  const command = `printf '%s\\n' ${quote(payload)} > ${quote(file)} && IFS= read -r value < ${quote(fx.source)} && printf '%s%s %s\\n' 'V040-JOURNEY-' '${tag}-OK' "$value"\n`
  const receipt = await bounded(session.run(sendCall(context, `io-${tag}`, command)), `run ${tag}`)
  assert.equal(receipt.kind, 'sent')
  await output.waitFor(marker)
  assert.equal(await bounded(readFile(file, 'utf8'), `read ${tag}`), `${payload}\n`)
  await remember(await descendants(process.pid))
}
async function main() {
  assert.equal(process.platform, 'linux', 'Linux is required')
  const started = performance.now(),
    fx = await fixture(backend),
    samples = []
  // Stabilize Node's lazy handles before taking the initial sample.
  void process.stdout
  void process.stderr
  await observe()
  const baseline = await observe()
  assert.equal(baseline.children, 0, 'baseline has child processes')
  for (let round = 0; round < ROUNDS; round += 1) {
    const id = `journey-${round}`
    let session
    try {
      const first = contextFor(fx, id, 1),
        firstOutput = outputTracker()
      session = sessionFor(fx, first, firstOutput.append)
      await bounded(session.start(), `start ${id}/1`)
      await exercise(fx, session, first, firstOutput, `${round}-1`)
      const prior = session,
        second = contextFor(fx, id, 2),
        secondOutput = outputTracker()
      session = await bounded(
        prior.replace(second, snapshotFor(fx, second), servicesFor(fx, secondOutput.append)),
        `replace ${id}`,
      )
      await assert.rejects(prior.run(sendCall(first, 'retired-' + id, 'true\n')), /session closed/)
      assert.equal(await bounded(prior.close(), `confirm ${id}/1`), 'stopped')
      await exercise(fx, session, second, secondOutput, `${round}-2`)
      assert.equal(await bounded(session.close(), `close ${id}/2`), 'stopped')
      session = undefined
    } finally {
      if (session !== undefined) await bounded(session.close(), `cleanup ${id}`).catch(() => undefined)
    }
    let current = await observe()
    for (let attempt = 0; current.children !== 0 && attempt < 19; attempt += 1) {
      await sleep(25)
      current = await observe()
    }
    if (current.children !== 0) throw new Error(`released terminal left child processes: ${id}`)
    samples.push(current)
  }
  for (let attempt = 0; attempt < 20 && (await aliveRecorded()).length > 0; attempt += 1) await sleep(25)
  const orphans = await aliveRecorded(),
    final = samples.at(-1),
    keys = Object.keys(LIMITS)
  assert.deepEqual(orphans, [], `orphan processes remain: ${orphans.join(',')}`)
  assert.ok(seen.size >= 2 * ROUNDS, 'incomplete live process record')
  const growth = Object.fromEntries(keys.map(key => [key, final[key] - baseline[key]]))
  const peakAfterClose = Object.fromEntries(
    keys.map(key => [key, Math.max(...samples.map(sample => sample[key]))]),
  )
  assert.ok(
    keys.every(key => growth[key] <= LIMITS[key]),
    `resource growth: ${JSON.stringify(growth)}`,
  )
  await rm(await requireHome(dirname(fx.workspace)), { recursive: true })
  return {
    schema: 'v040-terminals-journey-v1',
    backend,
    ok: true,
    rounds: ROUNDS,
    terminals: ROUNDS * 2,
    replacements: ROUNDS,
    baseline,
    final,
    peakAfterClose,
    growth,
    recorded: seen.size,
    orphans: orphans.length,
    elapsedMs: Math.round(performance.now() - started),
    maxRSSKiB: process.resourceUsage().maxRSS,
  }
}
const watchdog = setTimeout(() => {
  process.stderr.write('terminals journey failed: total timeout\n')
  process.exit(1)
}, TOTAL_TIMEOUT_MS)
watchdog.unref()
try {
  const metrics = await main()
  clearTimeout(watchdog)
  process.stdout.write(`${JSON.stringify(metrics)}\n`)
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
