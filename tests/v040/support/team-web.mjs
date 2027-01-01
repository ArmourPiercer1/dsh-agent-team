import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { fileURLToPath } from 'node:url'
import { RC31_HOST } from '../../paths.mjs'
import { serveModel } from './model-stream.mjs'
import { newHome, requireHome } from './home.mjs'

const PACKAGE = 'dsh-agent-team'
const GUARD_PACKAGE = 'dsh-session-guard'
const CLI_TIMEOUT = 90_000
const START_TIMEOUT = 30_000
// Boot includes a cold load of the full rc31 CLI and all host plugins. Keep
// the interaction deadline and the test runner's total budget separate.
const WEB_BOOT_TIMEOUT = 60_000
const STOP_TIMEOUT = 12_000

// The host probe owns its CLI argument validation. Run it as a separate
// process so the node:test worker keeps its own argv intact.
function verifyHost() {
  const verify = fileURLToPath(new URL('./web-host.mjs', import.meta.url))
  return execFileSync(process.execPath, [verify, '--host', RC31_HOST.id], {
    encoding: 'utf8', timeout: START_TIMEOUT, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function cleanError(error) {
  const text = String(error instanceof Error ? error.message : error)
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/\b(?:https?|wss?):\/\/[^\s"'`<>]+/gi, '[redacted-url]')
    .replace(/([?&](?:token|key|api[_-]?key|secret|password|code)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/\b(?:authorization|token|api[_-]?key|secret|password)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .replace(/\b(?:sk|key|tok|token)-[A-Za-z0-9._-]{6,}\b/g, '[redacted-token]')
  return new Error(text || 'team web test failed')
}

async function unlock(root) {
  const info = await lstat(root)
  if (!info.isDirectory()) return
  await chmod(root, (info.mode & 0o777) | 0o700)
  for (const entry of await readdir(root)) await unlock(join(root, entry))
}

function cliEnvironment(home) {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, DSH_HOME: home,
    DSH_AGENTS_HOME: join(home, '.agents'), TMPDIR: join(home, 'tmp'),
    XDG_CONFIG_HOME: join(home, '.config'), XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'), XDG_STATE_HOME: join(home, '.local', 'state'),
    XDG_RUNTIME_DIR: join(home, 'run'), CI: 'true', NO_COLOR: '1', LANG: 'C.UTF-8',
    DSH_TELEMETRY_DISABLED: '1', npm_config_offline: 'true', npm_config_ignore_scripts: 'true',
    npm_config_cache: join(home, '.npm'), npm_config_userconfig: join(home, '.npmrc'),
    npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false',
  }
}

async function prepareProfileHome(home) {
  // An installed Web bundle must resolve within its own profile. Prevent
  // Node self-references from climbing to the checkout's package.json.
  await writeFile(join(home, 'package.json'), '{"name":"isolated-web-profile","private":true}', { flag: 'wx' })
  const folders = ['.agents', 'tmp', '.config', '.cache', '.local/share', '.local/state', 'run', '.npm', 'launcher']
  for (const folder of folders) await mkdir(join(home, folder), { recursive: true, mode: 0o700 })
  await writeFile(join(home, '.npmrc'), 'offline=true\nignore-scripts=true\naudit=false\nfund=false\nupdate-notifier=false\n', {
    encoding: 'utf8', mode: 0o600, flag: 'wx',
  })
}

function runCli(cli, home, args) {
  try {
    execFileSync(process.execPath, [cli, ...args], {
      cwd: home, env: cliEnvironment(home), encoding: 'utf8', stdio: 'pipe',
      timeout: CLI_TIMEOUT, maxBuffer: 8 * 1024 * 1024,
    })
  } catch (error) {
    throw Error(`DSH CLI ${args[0]} failed (${error.status ?? error.signal ?? 'spawn'})`)
  }
}

async function installPackage(cli, home, archive, name, entry = './dist/index.mjs') {
  runCli(cli, home, ['plugin', '--profile', 'web', 'add', '--offline', '--ignore-scripts', archive])
  const manifest = JSON.parse(await readFile(join(home, 'profiles', 'web', 'node_modules', name, 'package.json'), 'utf8'))
  assert.equal(manifest.name, name)
  assert.equal(manifest.exports?.['.'], entry)
}

function launchEnvironment(home, receiver) {
  return {
    PATH: '/usr/bin:/bin', HOME: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents'),
    TMPDIR: join(home, 'tmp'), XDG_CONFIG_HOME: join(home, '.config'), XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'), XDG_STATE_HOME: join(home, '.local', 'state'),
    XDG_RUNTIME_DIR: join(home, 'run'), LANG: 'C.UTF-8', NO_COLOR: '1', DSH_TELEMETRY_DISABLED: '1',
    DEEPSEEK_API_KEY: 'fixture', DEEPSEEK_BASE_URL: receiver, DEEPSEEK_SEARCH_BASE_URL: receiver,
  }
}

async function launch(cli, home, cwd, receiver, installing = false) {
  const env = launchEnvironment(home, receiver)
  if (installing) Object.assign(env, cliEnvironment(home))
  const child = spawn(process.execPath, [
    cli, '--profile', 'web', '--host', '127.0.0.1', '--port', '0', '--no-open',
  ], { cwd, stdio: ['ignore', 'pipe', 'pipe'], env })
  let output = ''
  const append = chunk => { output = (output + chunk).slice(-131072) }
  child.stdout.setEncoding('utf8').on('data', append)
  child.stderr.setEncoding('utf8').on('data', append)
  const complete = once(child, 'close')
  let stopping
  const stop = () => stopping ??= (async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const killer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT)
      child.kill('SIGTERM')
      try { return await complete } finally { clearTimeout(killer) }
    }
    return await complete
  })()
  const deadline = Date.now() + WEB_BOOT_TIMEOUT
  while (Date.now() < deadline) {
    const clean = output.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    const match = /dsh web: (http:\/\/127\.0\.0\.1:(\d+)\/[^\s]*)/.exec(clean)
    if (match) {
      let parsed
      try { parsed = new URL(match[1]) } catch { parsed = null }
      const port = parsed ? Number(parsed.port) : 0
      if (!parsed || parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1' || parsed.username ||
          parsed.password || !Number.isInteger(port) || port <= 0 || port === 3080) {
        await stop().catch(() => {})
        throw Error('Web CLI announced an invalid loopback URL')
      }
      return { url: parsed.href, stop }
    }
    if (child.exitCode !== null || child.signalCode !== null) break
    await delay(50)
  }
  const reason = child.exitCode !== null ? 'exit ' + child.exitCode
    : child.signalCode ?? 'startup timeout after ' + WEB_BOOT_TIMEOUT + 'ms'
  await stop().catch(() => {})
  throw Error('Web CLI did not announce a loopback URL (' + reason + ')')
}

async function closeServer(server) {
  if (!server?.listening) return
  await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
    server.closeAllConnections()
  })
}

async function closeBrowser(context) {
  if (!context) return
  try {
    for (const page of context.pages()) {
      if (!page.isClosed()) await page.close({ runBeforeUnload: false }).catch(() => {})
    }
  } catch {}
  await context.close()
}

// Failure-only diagnostics for opening a Leader. Log no paths, request
// bodies or team identifiers. Each restart gets a new page and a new observer.
function watchHistory(page, boot) {
  let current, started, state = 'not-sent'
  page.on('request', request => {
    if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/dsh-agent-team/v040') return
    let action
    try { action = request.postDataJSON()?.action } catch { return }
    if (action === 'list') {
      current = undefined
      state = 'not-sent'
    } else if (action === 'open') {
      current = request
      started = Date.now()
      state = 'pending'
    }
  })
  page.on('requestfailed', request => {
    if (request === current) state = 'failed'
  })
  page.on('response', response => {
    if (response.request() === current) state = 'HTTP-' + response.status() + '/' + (Date.now() - started) + 'ms'
  })
  return async () => {
    const dialog = page.getByRole('dialog', { name: '历史团队' })
    if (!await dialog.isVisible()) return ''
    const alerts = await dialog.getByRole('alert').count()
    const busy = await dialog.locator('[aria-busy=true]').count()
    return `[history boot=${boot} open=${state} busy=${busy} alerts=${alerts}] `
  }
}

async function addWorkspace(page, workspace) {
  const button = name => page.getByRole('button', { name, exact: true })
  const welcome = page.getByRole('dialog').getByRole('button', { name: /继续|Continue|我已了解/ }).first()
  await welcome.waitFor({ state: 'visible', timeout: START_TIMEOUT })
  await welcome.click()
  await button(/^(添加工作区|Add workspace)$/).click()
  const dialog = page.getByRole('dialog', { name: /选择工作区目录|Select Workspace Directory/ })
  await dialog.getByRole('button', { name: /编辑路径|Edit path/ }).click()
  const path = dialog.getByRole('textbox', { name: /编辑路径|Edit path/ })
  await path.fill(workspace)
  await path.press('Enter')
  await dialog.getByRole('button', { name: /^(打开|Open)$/ }).click()
  await page.getByRole('textbox', { name: /Describe what you want|描述你想/ }).waitFor()
}

async function reenterWorkspace(page, workspace) {
  const welcome = page.getByRole('dialog').getByRole('button', { name: /继续|Continue|我已了解/ }).first()
  const composer = page.getByRole('textbox', { name: /Message or run|发消息|描述你想/ }).first()
  const workspaceEntry = page.getByText(basename(workspace)).first()
  await Promise.race([
    welcome.waitFor({ state: 'visible' }),
    composer.waitFor({ state: 'visible' }),
    workspaceEntry.waitFor({ state: 'visible' }),
  ])
  if (await welcome.isVisible()) await welcome.click()
  if (await composer.isVisible()) return
  await Promise.race([
    composer.waitFor({ state: 'visible' }),
    workspaceEntry.waitFor({ state: 'visible' }),
  ])
  if (!(await composer.isVisible())) await workspaceEntry.click()
  await composer.waitFor({ state: 'visible' })
}

export async function withTeamWeb({ prepare = async () => {}, respond, exercise, options, team = true, guard = false, guardArchive, previousTeam } = {}) {
  assert.equal(typeof prepare, 'function', 'prepare must be a function')
  assert.equal(typeof respond, 'function', 'respond is required')
  assert.equal(typeof exercise, 'function', 'exercise is required')
  assert.equal(typeof guard, 'boolean', 'guard must be a boolean')
  assert.equal(typeof team, 'boolean', 'team must be a boolean')
  assert(team || guard, 'select at least one product')
  assert(team || options === undefined, 'Team options require Team')
  const cli = verifyHost()
  const homes = []
  const packHomes = new Set()
  const faults = []
  let historyStatus, boot = 0
  let model, context, app, page, failure, result, modelError, pageErrors = 0
  try {
    async function pack(product) {
      const folder = await newHome(product + '-pack')
      homes.push(folder)
      packHomes.add(folder)
      return buildProduct(product, folder)
    }
    const built = team ? await pack('team') : null
    const guardBuilt = guard ? { archive: guardArchive ?? (() => { throw new Error('Guard archive is required for a combined Team+Guard web test') })() } : null
    const home = await newHome('team-web')
    homes.push(home)
    const workspace = await newHome('team-workspace')
    homes.push(workspace)
    await prepareProfileHome(home)
    await prepare(workspace)
    if (previousTeam) {
      assert(built && !guard)
      const { archive, entry } = await previousTeam(home)
      await installPackage(cli, home, archive, PACKAGE, entry)
    } else if (built) await installPackage(cli, home, built.archive, PACKAGE)
    if (guardBuilt) await installPackage(cli, home, guardBuilt.archive, GUARD_PACKAGE)
    if (options !== undefined) {
      // Exercise owner configuration through the public profile overlay.
      await writeFile(join(home, 'cordis.patch.yml'), JSON.stringify([{ id: PACKAGE, config: options }]),
        { flag: 'wx', mode: 0o600 })
    }
    model = createServer((request, response) => {
      void serveModel(request, response, respond, message => { modelError ??= message })
    })
    model.on('error', () => { modelError ??= 'fixture model server failed' })
    const listening = once(model, 'listening')
    model.listen(0, '127.0.0.1')
    await listening
    const address = model.address()
    assert.ok(address && typeof address === 'object' && address.port > 0 && address.port !== 3080,
      'model port must be randomly assigned')
    const receiver = `http://127.0.0.1:${address.port}`
    const openBrowser = async (url, enter) => {
      const browser = await chromium.launchPersistentContext(join(home, 'tmp', 'browser-profile'), {
        headless: true, locale: 'zh-CN', viewport: { width: 1680, height: 1000 }, timeout: 30_000,
      })
      context = browser
      const origin = new URL(url).origin
      // Let DSH requests go through Playwright's normal page routing. A second
      // continue here can race the removal of a page's approval interceptor.
      await browser.route(request => request.origin !== origin, route => route.abort())
      const nextPage = browser.pages()[0] ?? await browser.newPage()
      page = nextPage
      historyStatus = watchHistory(nextPage, ++boot)
      nextPage.setDefaultTimeout(15_000)
      nextPage.setDefaultNavigationTimeout(30_000)
      browser.on('weberror', () => { pageErrors += 1 })
      assert.equal(await nextPage.evaluate(() => navigator.language), 'zh-CN', 'browser locale must be Chinese')
      await nextPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      await enter(nextPage)
      return nextPage
    }
    app = await launch(cli, home, join(home, 'launcher'), receiver, Boolean(previousTeam))
    await openBrowser(app.url, nextPage => addWorkspace(nextPage, workspace))
    const restart = async () => {
      await closeBrowser(context)
      context = null
      page = null
      const [code, signal] = await app.stop()
      app = null
      assert.deepEqual([code, signal], [0, null], 'Web CLI must exit cleanly')
      app = await launch(cli, home, join(home, 'launcher'), receiver)
      const nextPage = await openBrowser(app.url, nextPage => reenterWorkspace(nextPage, workspace))
      return { page: nextPage, context }
    }
    result = await exercise({ context, page, workspace, restart, archive: built?.archive })
    if (modelError) throw Error(modelError)
    if (pageErrors) throw Error('browser page error')
  } catch (error) {
    failure = cleanError(error)
    if (page && historyStatus) {
      const status = await historyStatus().catch(() => '')
      if (status) failure = new Error(status + failure.message)
    }
  } finally {
    if (context) {
      try { await closeBrowser(context) } catch (error) { faults.push(error) }
      context = null
    }
    if (app) {
      try {
        const [code, signal] = await app.stop()
        assert.deepEqual([code, signal], [0, null], 'Web CLI must exit cleanly')
      } catch (error) { faults.push(error) }
      app = null
    }
    if (model) {
      try { await closeServer(model) } catch (error) { faults.push(error) }
      model = null
    }
    for (const home of homes.reverse()) {
      try {
        const verified = await requireHome(home)
        if (packHomes.has(home)) await unlock(verified)
        await rm(verified, { recursive: true })
      } catch (error) { faults.push(error) }
    }
    try { verifyHost() } catch (error) { faults.push(error) }
  }
  if (failure) throw failure
  if (faults.length) throw cleanError(faults[0])
  return result
}
