import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { newHome } from '../support/home.mjs'
import { copyBuild } from '../../../scripts/v040/build.mjs'

const repository = fileURLToPath(new URL('../../../', import.meta.url))

function testEnvironment(home, extra = {}) {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C',
    GIT_AUTHOR_NAME: 'DSH test fixture',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'DSH test fixture',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
    GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
    ...extra,
  }
}

function runGit(home, cwd, args, { input, index, encoding = 'utf8' } = {}) {
  const options = {
    cwd,
    env: testEnvironment(home, index ? { GIT_INDEX_FILE: index } : {}),
    input,
    timeout: 60_000,
    maxBuffer: 64 << 20,
    stdio: ['pipe', 'pipe', 'pipe'],
  }
  if (encoding !== null) options.encoding = encoding
  return execFileSync('git', args, options)
}

function sourceGit(home) {
  const head = runGit(home, repository, ['rev-parse', '--verify', 'HEAD^{commit}']).trim()
  assert.match(head, /^[0-9a-f]{40,64}$/, 'invalid HEAD commit')
  const common = runGit(home, repository, ['rev-parse', '--git-common-dir']).trim()
  return { head, objects: resolve(repository, common, 'objects') }
}

async function initMirror(home, name, objects) {
  const repo = join(home, name)
  runGit(home, home, ['init', '--bare', '--quiet', repo])
  await mkdir(join(repo, 'objects', 'info'), { recursive: true })
  await writeFile(join(repo, 'objects', 'info', 'alternates'), objects + '\n', { flag: 'wx' })
  return repo
}

// Staging exercises the real repository with its development manifest plus the
// compiled runtime metadata. A release rehearsal always tags the actual commit.
export async function teamGitUrl(team, release) {
  const home = await newHome('git-source')
  const { head, objects } = sourceGit(home)
  const repo = await initMirror(home, 'team.git', objects)
  const manifest = JSON.parse(await readFile(join(team.root, 'package.json'), 'utf8'))
  const ref = 'v' + manifest.version
  let commit = head
  if (release !== undefined) {
    assert.equal(release.commit, head)
    assert.equal(release.products.team.version, manifest.version)
  } else {
    const candidate = await copyBuild(team, home)
    const dev = JSON.parse(runGit(home, repo, ['show', head + ':package.json']))
    await writeFile(join(candidate, 'package.json'), JSON.stringify({ ...dev, ...manifest }, null, 2) + '\n')
    const index = join(home, 'staging.index')
    try {
      runGit(home, repo, ['read-tree', head], { index })
      runGit(home, candidate, ['--git-dir=' + repo, '--work-tree=' + candidate, 'add', '-A', '-f', '--', 'package.json', 'dist'], { index })
      const tree = runGit(home, repo, ['write-tree'], { index }).trim()
      commit = runGit(home, repo, ['commit-tree', tree, '-m', 'Staged Team installation']).trim()
    } finally {
      await rm(index, { force: true })
    }
  }
  // The disposable repository shares objects read-only. It has no remotes.
  runGit(home, repo, ['update-ref', 'refs/heads/target', commit])
  runGit(home, repo, ['symbolic-ref', 'HEAD', 'refs/heads/target'])
  runGit(home, repo, ['tag', '-a', ref, commit, '-m', 'Local installation test'])
  assert.equal(runGit(home, repo, ['rev-parse', 'refs/tags/' + ref + '^{}']).trim(), commit)
  return 'git+' + pathToFileURL(repo).href + '#' + ref
}

// Let the kernel choose the port. Never print the signed Web URL or config.
export async function bootWeb(cli, options) {
  const child = spawn(process.execPath, [cli, '--profile', 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
    cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...options.env, DEEPSEEK_API_KEY: 'keyless-fixture' },
  })
  let log = ''
  const done = once(child, 'close')
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', part => { log += part })
  try {
    for (let retry = 0; retry < 600 && child.exitCode === null && !child.signalCode; retry++) {
      const url = /dsh web: (http:\/\/127\.0\.0\.1:\d+\/[^\s]*)/.exec(log)?.[1]
      if (url) {
        assert.notEqual(new URL(url).port, '3080')
        const result = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'manual' })
        await result.body?.cancel()
        assert(result.ok || [302, 303, 307].includes(result.status), 'Web profile did not answer')
        return
      }
      await delay(50)
    }
    throw Error('DSH Web never became ready')
  } finally {
    const kill = setTimeout(() => child.kill('SIGKILL'), 12000)
    try {
      child.kill('SIGTERM')
      const [code, signal] = await done
      assert.deepEqual([code, signal], [0, null], 'failed to stop DSH Web cleanly')
      assert(!/(?:error|failed).*dsh-(?:agent-team|session-guard)|dsh-(?:agent-team|session-guard).*?(?:failed|error)/i.test(log),
        'plugin load error in Web profile')
    } finally { clearTimeout(kill) }
  }
}
