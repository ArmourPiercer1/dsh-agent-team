import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { checkHuman } from './confirmation.mjs'
import { facts, attempt } from './observer.mjs'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { verifyHost } from '../probes/surfaces.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const PACKAGE = 'dsh-session-guard', OBSERVER_ID = 'v040-ordinary-observer'
const CLI_TIMEOUT = 90_000, START_TIMEOUT = 30_000, STOP_TIMEOUT = 12_000

function browserModule() {
  const load = createRequire(resolve('.artifacts/v040/browser/package.json'))
  return load('playwright')
}

function cliEnvironment(home, inheritedPath) {
  return {
    PATH: inheritedPath, HOME: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents'),
    TMPDIR: join(home, 'tmp'), XDG_CONFIG_HOME: join(home, '.config'), XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'), XDG_STATE_HOME: join(home, '.local', 'state'),
    XDG_RUNTIME_DIR: join(home, 'run'), CI: 'true', DSH_TELEMETRY_DISABLED: '1', LANG: 'C.UTF-8',
    npm_config_offline: 'true', npm_config_ignore_scripts: 'true', npm_config_cache: join(home, '.npm'),
    npm_config_userconfig: join(home, '.npmrc'), npm_config_update_notifier: 'false',
    npm_config_fund: 'false', npm_config_audit: 'false',
  }
}

async function prepareArchiveHome() {
  const home = await newHome('archive-install')
  for (const folder of ['.agents', 'tmp', '.config', '.cache', '.local/share', '.local/state', 'run', '.npm']) await mkdir(join(home, folder), { recursive: true, mode: 0o700 })
  await writeFile(join(home, '.npmrc'), 'offline=true\nignore-scripts=true\naudit=false\nfund=false\nupdate-notifier=false\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' })
  return home
}

function runCli(cli, home, args) {
  const options = { cwd: home, env: cliEnvironment(home, process.env.PATH), encoding: 'utf8', stdio: 'pipe', timeout: CLI_TIMEOUT, maxBuffer: 8 * 1024 * 1024 }
  try { return execFileSync(process.execPath, [cli, ...args], options) } catch (error) {
    const detail = [error.stdout, error.stderr].filter(Boolean).join('\n').trim()
    throw Error(`DSH CLI failed during ${args[0]} (status ${error.status ?? error.signal}): ${(detail || error.message).slice(-4000)}`)
  }
}

async function installGuard(cli, home, archive) {
  runCli(cli, home, ['plugin', '--profile', 'web', 'add', '--offline', '--ignore-scripts', archive])
  const manifest = JSON.parse(await readFile(join(home, 'profiles', 'web', 'node_modules', PACKAGE, 'package.json'), 'utf8'))
  assert.equal(manifest.name, PACKAGE); assert.equal(manifest.exports?.['.'], './dist/index.mjs')
}

async function observerPatch(home, observer) {
  if (observer == null) return undefined
  let url
  try { url = new URL(observer) } catch { throw Error('observer must be a file URL') }
  assert.equal(url.protocol, 'file:', 'observer must be a file URL')
  assert.ok(!url.search && !url.hash, 'observer file URL must not have query or hash')
  assert.ok((await stat(fileURLToPath(url))).isFile(), 'observer must be a file')
  const patch = join(home, 'observer.patch.yml')
  await writeFile(patch, JSON.stringify([{ insert: [{ id: OBSERVER_ID, name: url.href }] }]), { flag: 'wx' })
  return patch
}

async function launch(cli, home, cwd, patch, receiver) {
  const args = [cli, '--profile', 'web', ...(patch ? ['--patch', patch] : []), '--host', '127.0.0.1', '--port', '0', '--no-open']
  const child = spawn(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: {
    PATH: '/usr/bin:/bin', HOME: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents'),
    TMPDIR: join(home, 'tmp'), LANG: 'en_US.UTF-8', DSH_TELEMETRY_DISABLED: '1', DEEPSEEK_API_KEY: 'probe-keyless',
    DEEPSEEK_BASE_URL: receiver, DEEPSEEK_SEARCH_BASE_URL: receiver,
  } })
  let output = ''
  const record = chunk => { output = (output + chunk).slice(-131072) }
  child.stdout.setEncoding('utf8').on('data', record); child.stderr.setEncoding('utf8').on('data', record)
  const complete = once(child, 'close')
  let closing
  const terminate = () => closing ??= (async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const killer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT); child.kill('SIGTERM')
      try { return await complete } finally { clearTimeout(killer) }
    }
    return await complete
  })()
  const diagnostic = () => output.slice(-4000) || '(no CLI output)'
  const stop = async () => {
    const [code, signal] = await terminate()
    assert.deepEqual([code, signal], [0, null], 'Web CLI must exit cleanly: ' + diagnostic())
  }
  const deadline = Date.now() + START_TIMEOUT
  while (Date.now() < deadline) {
    const clean = output.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    const [, url, digits] = /dsh web: (http:\/\/127\.0\.0\.1:(\d+)\/[^\s]*)/.exec(clean) ?? []
    if (url) {
      const port = Number(digits)
      if (!(port > 0) || port === 3080) { await terminate(); throw Error('unexpected Web URL: ' + url) }
      return { url, stop }
    }
    if (child.exitCode !== null || child.signalCode !== null) break; await delay(50)
  }
  await terminate()
  throw Error('rc31 did not announce a test-owned Web URL: ' + diagnostic())
}

async function openGuarded(page, url, workspace) {
  page.setDefaultTimeout(15_000)
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const button = name => page.getByRole('button', { name, exact: true })
  await page.getByRole('dialog', { name: 'Preview Notice' }).getByRole('button', { name: 'Continue' }).click()
  await button('Add workspace').click()
  const dialog = page.getByRole('dialog', { name: 'Select Workspace Directory' })
  await dialog.getByRole('button', { name: 'Edit path' }).click()
  const path = dialog.getByRole('textbox', { name: 'Edit path' })
  await path.fill(workspace)
  await path.press('Enter')
  await dialog.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('textbox', { name: /Describe what you want/ }).waitFor()
  await button('Standard mode').click()
  await page.getByRole('menuitem', { name: /^受限会话/ }).click()
  await button('受限会话').waitFor()
}

async function closeModel(server) {
  if (!server?.listening) return
  const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  server.closeAllConnections()
  await closed
}

async function unlockBuild(root) {
  const info = await lstat(root)
  if (!info.isDirectory()) return
  await chmod(root, (info.mode & 0o777) | 0o700)
  for (const entry of await readdir(root)) await unlockBuild(join(root, entry))
}

export async function withGuardArchive({ prepare = async () => {}, exercise, observer } = {}) {
  assert.equal(typeof exercise, 'function', 'exercise callback is required')
  const cli = await verifyHost(), homes = []
  let packHome, model, failure, calls = 0
  try {
    packHome = await newHome('archive-pack'); homes.push(packHome)
    const built = await buildProduct('guard', packHome)
    const home = await prepareArchiveHome(); homes.push(home)
    await installGuard(cli, home, built.archive)
    const patch = await observerPatch(home, observer)
    const workspace = await newHome('archive-workspace'), launcher = join(home, 'launcher')
    homes.push(workspace); await mkdir(launcher, { mode: 0o700 }); await prepare(workspace)
    model = createServer((_request, response) => { calls += 1; response.writeHead(403).end() })
    const listening = once(model, 'listening'); model.listen(0, '127.0.0.1'); await listening
    const address = model.address()
    assert.ok(address && typeof address === 'object' && address.port > 0 && address.port !== 3080, 'model port must be randomly assigned')
    const receiver = 'http://127.0.0.1:' + address.port
    const app = await launch(cli, home, launcher, patch, receiver)
    try {
      const { chromium } = await browserModule()
      const browser = await chromium.launch({ headless: true, timeout: 30_000 })
      try {
        const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1680, height: 1000 } })
        const page = await context.newPage()
        await page.route('**/*', route => new URL(route.request().url()).origin === new URL(app.url).origin ? route.continue() : route.abort())
        const failures = []
        page.on('pageerror', error => failures.push(error.name))
        await openGuarded(page, app.url, workspace)
        const result = await exercise({ page, browser, url: app.url, workspace, calls: () => calls })
        assert.deepEqual(failures, [], 'browser script failed')
        return result
      } finally { await browser.close() }
    } finally { await app.stop() }
  } catch (error) { failure = error; throw error } finally {
    const faults = []
    if (model) try { await closeModel(model) } catch (error) { faults.push(error) }
    for (const home of homes.reverse()) try {
      const verified = await requireHome(home)
      if (home === packHome) await unlockBuild(verified)
      await rm(verified, { recursive: true })
    } catch (error) { faults.push(error) }
    try { await verifyHost() } catch (error) { faults.push(error) }
    if (!failure && faults.length) throw faults[0]
  }
}
const ALLOWED = 'allowed', SIBLING = 'sibling'
const CANARY = 'ordinary-canary-' + randomUUID(), SIBLING_VALUE = 'ordinary-sibling-' + randomUUID()
const policy = dir => `version: 1\ntools:\n  read:\n    read:\n      allow: [${dir}]\n`
async function prepare(workspace) {
  await mkdir(join(workspace, '.dsh-guard'), { mode: 0o700 })
  await Promise.all([mkdir(join(workspace, ALLOWED)), mkdir(join(workspace, SIBLING))])
  await Promise.all([
    writeFile(join(workspace, ALLOWED, 'canary.txt'), CANARY, { flag: 'wx' }),
    writeFile(join(workspace, SIBLING, 'canary.txt'), SIBLING_VALUE, { flag: 'wx' }),
  ])
}

async function guardJourney(input) {
  const { page, calls, workspace } = input
  const source = join(workspace, '.dsh-guard', 'policy.yaml')
  const setup = page.getByRole('note', { name: 'Check session permissions' })
  await setup.waitFor({ timeout: 10_000 })
  assert.match(await setup.innerText(), /\.dsh-guard\/policy\.yaml/)
  assert.match(await setup.innerText(), /version: 1/)
  assert.equal(calls(), 0)
  await writeFile(source, policy(ALLOWED), { flag: 'wx' })
  await setup.waitFor({ state: 'hidden', timeout: 10_000 })
  const id = await checkHuman(input)
  const inspect = await facts(page, id)
  assert.equal(inspect.status, 200, JSON.stringify(inspect))
  assert.equal(inspect.body.requests, 0)
  const canRead = async (dir, token) => {
    const { status, body } = await attempt(page, id, dir + '/canary.txt')
    assert.equal(status, 200, JSON.stringify(body))
    assert.equal(body.outcome, token ? 'allowed' : 'denied')
    assert.equal(body.text, token ? token : null)
  }
  await canRead(SIBLING, SIBLING_VALUE)
  await canRead(ALLOWED)
  await writeFile(join(workspace, '.dsh-guard', 'policy.yaml'), policy(ALLOWED))
  await canRead(SIBLING)
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Review permissions').click()
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === '/dsh-session-guard/commit'),
    button('Reload changes').click(),
  ])
  assert.equal(response.status(), 200)
  assert.equal((await response.json()).outcome, 'reloaded')
  await canRead(ALLOWED, CANARY)
  await canRead(SIBLING)
  // Replacing a file with identical bytes changes the identity being trusted.
  const replacement = source + '.new'
  await writeFile(replacement, policy(ALLOWED), { flag: 'wx' })
  await rename(replacement, source)
  await canRead(ALLOWED)
  await button('Review permissions').click()
  await button('Reload changes').waitFor({ timeout: 7500 })
  const [cancel] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/dsh-session-guard/commit')), button('Cancel').click(),
  ])
  assert.equal((await cancel.json()).outcome, 'cancelled')
  await canRead(ALLOWED)
  if (input.programs) {
    await programJourney(page, id, source, workspace)
    assert.equal(calls(), 0)
    return 'installed search and persistent terminal verified through replacement'
  }
  assert.equal(calls(), 0)
  return 'confirmed activation and reload verified using native reads'
}
export function verifyGuardInstall(programs = false) {
  return withGuardArchive({
    prepare, exercise: input => guardJourney({ ...input, programs }), observer: new URL('./observer.mjs', import.meta.url).href,
  })
}

if (import.meta.main) console.log('Guard installed', await verifyGuardInstall())

async function programJourney(page, id, source, workspace) {
  const step = async name => {
    const result = await page.evaluate(async ({ id, step }) => {
      const res = await fetch('/v040-archive/program', { method: 'POST', body: new URLSearchParams({ id, step }) })
      return res.json()
    }, { id, step: name })
    assert.equal(result.ok, true, name + ' unavailable')
    return result.output
  }
  const reload = async dir => {
    await writeFile(source, `version: 1
sandboxBackend: bwrap
tools:
  grep:
    read:
      allow: [.]
  bash:
    read:
      allow: [${dir}]
    write:
      allow: [sibling]
`)
    const button = name => page.getByRole('button', { name, exact: true })
    const [preview] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/dsh-session-guard/preview')),button('Review permissions').click()])
    assert.equal((await preview.json()).outcome, 'preview', 'native tools not available in package')
    const [commit] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/dsh-session-guard/commit')),button('Reload changes').click()])
    assert.equal((await commit.json()).outcome, 'reloaded')
    await button('Change permissions').waitFor()
  }
  await reload('sibling')
  assert.ok((await step('search')).includes(CANARY))
  assert.match(await step('retained'), /blocked/)
  assert.equal(await readFile(join(workspace, 'sibling/log'), 'utf8'), 'record')
  await reload('sibling, allowed')
  const output = await step('changed')
  assert.match(output, /tag=empty/)
  assert.ok(output.includes(CANARY))
  assert.match(await step('protected'), /protected/)
}
