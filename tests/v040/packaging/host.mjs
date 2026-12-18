import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { newHome } from '../support/home.mjs'
import { copyBuild } from '../../../scripts/v040/build.mjs'

// Rehearse a Git install with the actual root manifest including dev-only
// dependencies. The generated tree is private and has no remotes.
export async function teamGitUrl(team) {
  const home = await newHome('git-source')
  const repo = await copyBuild(team, home)
  await copyFile('package.json', join(repo, 'package.json'))
  const { version } = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))
  const git = (...args) => execFileSync('git', args, {
    cwd: repo, env: { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' }, timeout: 10000,
  })
  git('init', '-q')
  git('add', 'package.json', 'dist')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Local install test')
  git('tag', 'v' + version)
  return 'git+' + pathToFileURL(repo).href + '#v' + version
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
