/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.10","variant":"headless","evidence":["test:pass"],"tests":[
  ["v040-headless-profile","an installed Team bundle activates in the headless profile without an HTTP surface","The headless profile mounts the Team preset and its workspace service, keeps the host skill tool, and never waits for web-only services"]
]}]
*/
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { RC31_HOST } from '../../paths.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { serveModel } from '../support/model-stream.mjs'
import {
  headlessEnvironment, headlessObserverPatch, headlessObserverSource, headlessTaskText,
  prepareHeadlessHome, unlockTree,
} from '../fixtures/headless-profile.mjs'

const CLI = fileURLToPath(new URL('../../../' + RC31_HOST.treeRel + '/apps/cli/lib/bin.js', import.meta.url))

test('an installed Team bundle activates in the headless profile without an HTTP surface', { timeout: 120_000 }, async () => {
  const artifacts = await newHome('headless-build')
  const home = await newHome('headless-profile')
  let built
  let server
  try {
    built = await buildProduct('team', artifacts)
    await prepareHeadlessHome(home)
    execFileSync(process.execPath, [
      CLI, 'plugin', '--profile', 'headless', 'add', '--offline', '--ignore-scripts', built.archive,
    ], { cwd: home, env: headlessEnvironment(home), encoding: 'utf8', stdio: 'pipe', timeout: 90_000, maxBuffer: 8 * 1024 * 1024 })
    const script = join(home, 'headless-observer.mjs')
    await writeFile(script, headlessObserverSource)
    await writeFile(join(home, 'profiles', 'headless', 'cordis.patch.yml'), headlessObserverPatch(script))

    server = createServer((request, response) => {
      serveModel(request, response, () => [{ type: 'text', text: headlessTaskText }], () => {})
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const receiver = 'http://127.0.0.1:' + server.address().port
    const child = spawn(process.execPath, [CLI, '--profile', 'headless', 'hello'], {
      cwd: home, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...headlessEnvironment(home), DEEPSEEK_API_KEY: 'fixture',
        DEEPSEEK_BASE_URL: receiver, DEEPSEEK_SEARCH_BASE_URL: receiver,
      },
    })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk })
    const complete = once(child, 'close')
    const killer = setTimeout(() => child.kill('SIGKILL'), 60_000)
    const [code, signal] = await complete
    clearTimeout(killer)
    assert.deepEqual([code, signal], [0, null], 'the headless profile must exit cleanly:\n' + output)
    assert.match(output, new RegExp(headlessTaskText))
    const line = /HEADLESS_TEAM (\{.*\})/.exec(output)
    assert.ok(line, 'the headless observer must report the Team preset:\n' + output)
    const observed = JSON.parse(line[1])
    assert.deepEqual(observed.presets, ['dsh-team-v040'])
    assert.equal(observed.workspaceRegistry, 'object')
    assert.equal(observed.webServer, false)
    assert.equal(observed.deviceHub, false)
    assert.equal(observed.globalSkill, true)
    assert.doesNotMatch(output, /pending \(waiting for service: workspaceRegistry\)/)
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve))
    for (const dir of [home, artifacts]) {
      try {
        const resolved = await requireHome(dir)
        await unlockTree(resolved)
        await rm(resolved, { recursive: true, force: true })
      } catch {}
    }
    if (built) for (const dir of [join(built.root, 'dist'), built.root, artifacts]) {
      await chmod(dir, 0o700).catch(() => {})
    }
  }
})
