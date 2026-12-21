import { verifyReleaseTree } from '../../../scripts/v040/release-content.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse } from 'yaml'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { verifyHost } from '../probes/surfaces.mjs'
import { newHome } from '../support/home.mjs'
import { teamGitUrl, bootWeb } from './host.mjs'

const names = { team: 'dsh-agent-team', guard: 'dsh-session-guard' }

function createCliEnvironment(home, inheritedPath) {
  return {
    PATH: inheritedPath,
    HOME: home,
    DSH_HOME: home,
    DSH_AGENTS_HOME: join(home, '.agents'),
    TMPDIR: join(home, 'tmp'),
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    XDG_RUNTIME_DIR: join(home, 'run'),
    CI: 'true',
    DSH_TELEMETRY_DISABLED: '1',
    LANG: 'C.UTF-8',
    npm_config_offline: 'true',
    npm_config_ignore_scripts: 'true',
    npm_config_cache: join(home, '.npm'),
    npm_config_userconfig: join(home, '.npmrc'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
  }
}

async function prepareInstallHome() {
  const home = await newHome('install')
  const privateDirectories = [
    join(home, '.agents'),
    join(home, 'tmp'),
    join(home, '.config'),
    join(home, '.cache'),
    join(home, '.local', 'share'),
    join(home, '.local', 'state'),
    join(home, 'run'),
    join(home, '.npm'),
  ]
  for (const directory of privateDirectories) {
    await mkdir(directory, { recursive: true, mode: 0o700 })
  }
  const npmSettings = 'offline=true\nignore-scripts=true\naudit=false\nfund=false\nupdate-notifier=false\n'
  await writeFile(join(home, '.npmrc'), npmSettings, {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx',
  })
  return home
}

// Exercise the installed asset with the same React dependency as the client.
// The rc31 journey separately drives the host loader, refresh and navigation.
async function assertInstalledClient(name, source) {
  const loaded = []
  const window = { __ModuleLoader__: { load: entry => loaded.push(entry) } }
  runInNewContext(source, { window }, { timeout: 3000, filename: name + '/dist/client.js' })
  assert.deepEqual(loaded.map(entry => entry.id), [name])
  const react = createRequire(new URL('../../../packages/client/package.json', import.meta.url))('react')
  const plugin = loaded[0].factory(id => {
    assert.equal(id, 'react')
    return react
  })
  assert(plugin.inject.includes('slots'))
  const slots = []
  await plugin.apply({
    uiConversation: { views: { register() {} } },
    slots: {
      inject: (_name, register) => register(),
      register({ name, id }, component) {
        assert.equal(typeof component, 'function')
        slots.push([name, id])
      },
    },
  })
  const expected = name === names.team ? ['conversation.view', 'team'] : ['conversation.input.dock', 'session-guard']
  assert.deepEqual(slots.filter(([slot]) => slot === expected[0]), [expected])
}

async function assertInstalledLifecycle(home, packageName) {
  const entry = join(home, 'profiles/web/node_modules', packageName, 'dist/index.mjs')
  const { apply: plugin } = await import(pathToFileURL(entry))
  const disposeCallbacks = []

  const onDispose = (...args) => {
    assert.equal(args.length, 2, `${packageName}: ctx.on must receive an event and callback only`)
    const [event, callback] = args
    assert.equal(event, 'dispose', `${packageName}: unexpected Cordis lifecycle event`)
    assert.equal(typeof callback, 'function', `${packageName}: dispose callback must be a function`)
    disposeCallbacks.push(callback)
    return () => {}
  }

  const context = new Proxy(Object.create(null), {
    get(_target, property) {
      if (property === 'on') return onDispose
      throw new Error(`${packageName}: unexpected Cordis context dependency ${String(property)}`)
    },
    set(_target, property) {
      throw new Error(`${packageName}: Cordis context is read-only for ${String(property)}`)
    },
  })

  await plugin(context)
  assert.equal(
    disposeCallbacks.length,
    1,
    `${packageName}: expected one dispose callback, found=${disposeCallbacks.length}`,
  )
  await disposeCallbacks[0]()
}

async function install(cli, order, urls) {
  const home = await prepareInstallHome()
  const opts = { cwd: home, env: createCliEnvironment(home, process.env.PATH) }
  function run(args) {
    try {
      return execFileSync(process.execPath, [cli, ...args], {
        ...opts, timeout: 65_000, encoding: 'utf8', stdio: 'pipe', maxBuffer: 8 * 1024 * 1024,
      })
    } catch (error) {
      throw Error('DSH CLI failed during ' + args[0] + ' with status ' + error.status)
    }
  }
  for (const key of order) run(['plugin', '--profile', 'web', 'add', '--offline', '--ignore-scripts', urls[key]])
  const config = parse(run(['--profile', 'web', '--dump-config']), { logLevel: 'silent' })
  for (const [key, name] of Object.entries(names)) {
    const rows = config.filter(row => row.id === name || row.name === name)
    assert.equal(rows.length, Number(order.includes(key)), 'unexpected registrations of ' + name)
    if (!order.includes(key)) continue
    assert.equal(rows[0].name, name)
    assert.equal(rows[0].id, name)
    const manifest = join(home, 'profiles/web/node_modules', name, 'package.json')
    const installed = JSON.parse(await readFile(manifest, 'utf8'))
    assert.equal(installed.name, name)
    assert.equal(installed.exports['./client'], './dist/client.js')
    assert.equal(installed.dsh.client.platform, 'web')
    await assertInstalledClient(name, await readFile(join(manifest, '..', 'dist/client.js'), 'utf8'))
    await assertInstalledLifecycle(home, name)
  }
  await bootWeb(cli, opts)
  console.log('Web boot, registration and release OK', order.join(' -> '))
}

// Keep the public host probe's original --host argument contract.
const release = process.argv.at(-1) === '--verify-git'
if (release) process.argv.pop()
const cli = await verifyHost()
try {
  const root = await newHome('pack')
  const team = await buildProduct('team', root)
  const guard = await buildProduct('guard', root)
  const content = release ? await verifyReleaseTree(
    '.', execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    { team: team.root, guard: guard.root },
  ) : undefined
  const urls = { team: await teamGitUrl(team, content), guard: guard.archive }
  await install(cli, ['team'], { team: team.archive })
  await install(cli, ['guard'], urls)
  await install(cli, ['team', 'guard'], urls)
  await install(cli, ['guard', 'team'], urls)
  console.log(JSON.stringify({ installs: 6, profiles: 4, team: team.hash, guard: guard.hash, git: content?.commit ?? 'staged fixture only', content: content?.digest }))
} finally {
  assert.equal(await verifyHost(), cli)
}
