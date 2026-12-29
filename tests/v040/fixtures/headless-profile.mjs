import { chmod, lstat, mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const headlessTaskText = 'HEADLESS_TASK_OK'

export const headlessObserverSource = `export const name = 'headless-team-observer'
export const inject = ['loader', 'agentPresets']
export async function apply(ctx) {
  const deadline = Date.now() + 8000
  let presets = []
  do {
    presets = (await ctx.agentPresets.list()).map(item => item.id)
    if (presets.includes('dsh-team-v040')) break
    await new Promise(resolve => setTimeout(resolve, 50))
  } while (Date.now() < deadline)
  const has = name => { try { const value = ctx.get(name); return value === undefined ? false : typeof value } catch { return 'error' } }
  let globalSkill = false
  try { globalSkill = Boolean(ctx.get('tools')?.get('skill')) } catch {}
  console.log('HEADLESS_TEAM ' + JSON.stringify({
    presets, workspaceRegistry: has('workspaceRegistry'),
    webServer: has('webServer'), deviceHub: has('deviceHub'), globalSkill,
  }))
}
`

export function headlessObserverPatch(script) {
  return [
    '- insert:',
    '    - id: headless-team-observer',
    "      name: '" + pathToFileURL(script).href + "'",
    '',
  ].join('\n')
}

export function headlessEnvironment(home, extra = {}) {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, DSH_HOME: home,
    DSH_AGENTS_HOME: join(home, '.agents'), TMPDIR: join(home, 'tmp'),
    XDG_CONFIG_HOME: join(home, '.config'), XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'), XDG_STATE_HOME: join(home, '.local', 'state'),
    XDG_RUNTIME_DIR: join(home, 'run'), CI: 'true', NO_COLOR: '1', LANG: 'C.UTF-8',
    DSH_TELEMETRY_DISABLED: '1', npm_config_offline: 'true', npm_config_ignore_scripts: 'true',
    npm_config_cache: join(home, '.npm'), npm_config_userconfig: join(home, '.npmrc'),
    npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false',
    ...extra,
  }
}

export async function prepareHeadlessHome(home) {
  await writeFile(join(home, 'package.json'), '{"name":"isolated-headless-profile","private":true}', { flag: 'wx' })
  for (const folder of ['.agents', 'tmp', '.config', '.cache', '.local/share', '.local/state', 'run', '.npm', 'launcher']) {
    await mkdir(join(home, folder), { recursive: true, mode: 0o700 })
  }
  await writeFile(join(home, '.npmrc'), 'offline=true\nignore-scripts=true\naudit=false\nfund=false\nupdate-notifier=false\n', {
    encoding: 'utf8', mode: 0o600, flag: 'wx',
  })
}

export async function unlockTree(root) {
  const info = await lstat(root)
  if (!info.isDirectory()) return
  await chmod(root, (info.mode & 0o777) | 0o700)
  for (const entry of await readdir(root)) await unlockTree(join(root, entry))
}
