import { spawnSync } from 'node:child_process'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PINNED_HOSTS } from '../../paths.mjs'

const TRUSTED_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const HOST = 'rc31'
const TREE_REL = PINNED_HOSTS[HOST].treeRel
const SAFE_PATH = `${dirname(process.execPath)}:/usr/bin:/bin`
const GIT = '/usr/bin/git'
const CP = '/usr/bin/cp'
const TIMEOUT = Object.freeze({ git: 20_000, materialize: 12 * 60_000, assets: 3 * 60_000, verify: 60_000, copy: 2 * 60_000 })

function refuse(code, detail = '') {
  throw new Error(`PREPARE_HOST_REFUSED ${code}${detail === '' ? '' : `: ${detail}`}`)
}
function maybeLstat(path, label) {
  try { return lstatSync(path) } catch (error) {
    if (error?.code === 'ENOENT') return null
    refuse('PATH_UNREADABLE', label)
  }
}
function canonicalDir(path, code) {
  const absolute = resolve(path)
  const stat = maybeLstat(absolute, code)
  if (stat === null) refuse(code, absolute)
  let real
  try { real = realpathSync(absolute) } catch { refuse(code, absolute) }
  if (real !== absolute) refuse('SYMLINK_PATH', absolute)
  if (stat.isSymbolicLink() || !stat.isDirectory()) refuse('NOT_DIRECTORY', absolute)
  return absolute
}
function ensureDir(path, mode) {
  if (maybeLstat(path, 'PATH_UNREADABLE') === null) mkdirSync(path, { mode })
  return canonicalDir(path, 'PATH_UNSAFE')
}
function invoke(label, command, args, cwd, env, timeout, code) {
  const result = spawnSync(command, args, {
    cwd, env, timeout, killSignal: 'SIGKILL', shell: false,
    stdio: label === 'node' ? ['ignore', 'inherit', 'inherit'] : 'ignore',
  })
  if (result.error) refuse(code, `${label} ${String(result.error.code ?? 'spawn')}`)
  if (result.signal) refuse(code, `${label} signal=${result.signal}`)
  if (result.status !== 0) refuse(code, `${label} status=${String(result.status)}`)
}
// tsx opens a Unix socket below TMPDIR. Its pathname must fit in 107
// bytes on Linux, independent of the checkout length. Only the transient
// build cache lives here. Host trees, config and receipts stay in the job.
export function withBuildTmp(build) {
  const base = canonicalDir('/tmp', 'TMP_ROOT_INVALID')
  const dir = mkdtempSync(join(base, 'dsh-rc31-'))
  const pinned = lstatSync(dir)
  try {
    return build(dir)
  } finally {
    const current = lstatSync(dir)
    if (!current.isDirectory() || current.dev !== pinned.dev || current.ino !== pinned.ino) {
      refuse('TMP_DIRECTORY_CHANGED')
    }
    rmSync(dir, { recursive: true })
  }
}

function isolatedEnv(attempt, tmp) {
  const home = join(attempt, 'home')
  const config = join(attempt, 'config')
  for (const dir of [home, config]) mkdirSync(dir, { mode: 0o700 })
  return {
    PATH: SAFE_PATH, HOME: home, TMPDIR: tmp, XDG_CONFIG_HOME: config, LC_ALL: 'C', LANG: 'C',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '/bin/false', SSH_ASKPASS: '/bin/false',
    npm_config_userconfig: join(config, 'npmrc'), npm_config_globalconfig: '/dev/null',
  }
}

const dependencyFiles = [
  'scripts/provision-next-host.mjs', 'tests/paths.mjs', 'tests/next-host/host-next-lib.mjs',
  'tests/world-factory/lib/host-sandbox-assets.mjs', 'tests/world-factory/lib/host-sandbox-assets-manifest.json',
]

export function verifyHostInputs(trusted, subject) {
  for (const name of dependencyFiles) {
    const file = join(subject, name)
    const stat = maybeLstat(file, name)
    if (!stat?.isFile() || realpathSync(file) !== file || stat.nlink !== 1) refuse('INVALID_INPUT', name)
    if (!readFileSync(file).equals(readFileSync(join(trusted, name)))) refuse('CHANGED_INPUT', name)
  }
}

// GitHub always starts in separate base and subject checkouts. Local runs
// use an independently prepared tree and the same environment() verification.
export function ensureHost(host) {
  if (host !== HOST) refuse('UNKNOWN_HOST')
  const trusted = canonicalDir(TRUSTED_ROOT, 'TRUSTED_ROOT_INVALID')
  const subject = canonicalDir(process.cwd(), 'SUBJECT_ROOT_INVALID')
  verifyHostInputs(trusted, subject)
  if (process.env.GITHUB_ACTIONS !== 'true') return
  if (!/^[0-9a-f]{40}$/.test(process.env.V040_BASE ?? '')) refuse('UNTRUSTED_BASE')
  const head = spawnSync(GIT, ['-C', trusted, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: TIMEOUT.git })
  if (head.status !== 0 || head.stdout.trim() !== process.env.V040_BASE) refuse('UNTRUSTED_BASE')
  if (trusted === subject) refuse('BOOTSTRAP_REFUSED', 'verifier equals subject in real CI')

  const source = join(trusted, TREE_REL)
  const target = join(subject, TREE_REL)
  canonicalDir(dirname(source), 'TRUSTED_TESTS_INVALID')
  canonicalDir(dirname(target), 'SUBJECT_TESTS_INVALID')
  if (maybeLstat(source, 'SOURCE_UNREADABLE') !== null) refuse('SOURCE_EXISTS', source)
  if (maybeLstat(target, 'TARGET_UNREADABLE') !== null) refuse('TARGET_EXISTS', target)

  const provisioner = join(trusted, 'scripts', 'provision-next-host.mjs')
  const provisionerStat = maybeLstat(provisioner, 'PROVISIONER_UNREADABLE')
  if (provisionerStat === null || provisionerStat.isSymbolicLink() || !provisionerStat.isFile()) {
    refuse('PROVISIONER_UNTRUSTED', provisioner)
  }
  let provisionerReal
  try { provisionerReal = realpathSync(provisioner) } catch { refuse('PROVISIONER_UNTRUSTED', provisioner) }
  if (provisionerReal !== provisioner) refuse('SYMLINK_PATH', provisioner)

  const artifacts = ensureDir(join(trusted, '.artifacts'), 0o755)
  const temp = ensureDir(join(artifacts, 'tmp'), 0o700)
  const attempt = canonicalDir(mkdtempSync(join(temp, 'prepare-host-')), 'ATTEMPT_INVALID')
  withBuildTmp(tmp => {
    const env = isolatedEnv(attempt, tmp)
    const provisionerRel = 'scripts/provision-next-host.mjs'
    const runGit = (args, timeout, code) => invoke('git', GIT, ['-C', trusted, ...args], trusted, env, timeout, code)
    runGit(['cat-file', '-e', `HEAD:${provisionerRel}`], TIMEOUT.git, 'PROVISIONER_UNTRACKED')
    runGit(['diff', '--quiet', 'HEAD', '--', ...dependencyFiles], TIMEOUT.git, 'PROVISIONER_MODIFIED')

    const store = join(attempt, 'pnpm-store')
    const tools = join(attempt, 'tools')
    const receipt = join(attempt, 'assets-receipt.json')
    const common = ['--host', HOST, '--tree', source, '--store-dir', store, '--tools-dir', tools, '--receipt', receipt]
    const runProvisioner = (mode, timeout, code) =>
      invoke('node', process.execPath, [provisioner, ...common, `--${mode}`], trusted, env, timeout, code)
    runProvisioner('materialize', TIMEOUT.materialize, 'MATERIALIZE_FAILED')
    runProvisioner('assets', TIMEOUT.assets, 'ASSETS_FAILED')
    runProvisioner('verify', TIMEOUT.verify, 'VERIFY_FAILED')

    const verifiedSource = canonicalDir(source, 'SOURCE_INVALID')
    if (verifiedSource !== source) refuse('FOREIGN_PATH', source)
    if (maybeLstat(target, 'TARGET_UNREADABLE') !== null) refuse('TARGET_EXISTS', target)
    invoke('cp', CP, ['--reflink=auto', '-a', '--', source, target], trusted, env, TIMEOUT.copy, 'COPY_FAILED')
    canonicalDir(target, 'TARGET_INVALID')
  })
}
