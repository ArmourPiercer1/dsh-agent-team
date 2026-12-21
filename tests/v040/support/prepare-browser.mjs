import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import assert from 'node:assert/strict'

// CI uses the verifier's locked browser installer, never a script supplied by
// the branch under test. The browser profile and downloaded binaries are local
// to this job. Offline runs may point Playwright at a preinstalled browser.
export function prepareBrowser() {
  assert.equal(process.platform + '-' + process.arch, 'linux-x64')
  const manifest = createRequire(import.meta.url).resolve('playwright-core/package.json')
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
  assert.equal(pkg.version, '1.61.1')
  assert.equal(pkg.name, 'playwright-core')
  const root = dirname(manifest)
  const cli = realpathSync(join(root, pkg.bin['playwright-core']))
  assert.equal(dirname(cli), root)
  assert(lstatSync(cli).isFile())
  if (process.env.GITHUB_ACTIONS !== 'true' && process.env.PLAYWRIGHT_BROWSERS_PATH) {
    const path = realpathSync(process.env.PLAYWRIGHT_BROWSERS_PATH)
    assert(lstatSync(path).isDirectory())
    process.env.PLAYWRIGHT_BROWSERS_PATH = path
    return
  }
  for (const path of ['.artifacts', '.artifacts/v040']) {
    mkdirSync(path, { mode: 0o700, recursive: true })
    assert.equal(realpathSync(path), resolve(path))
    assert(lstatSync(path).isDirectory())
  }
  const dir = mkdtempSync(resolve('.artifacts/v040/chromium-'))
  const browsers = join(dir, 'bin')
  execFileSync(process.execPath, [cli, 'install', '--only-shell', 'chromium'], {
    env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: dir, TMPDIR: dir,
      PLAYWRIGHT_BROWSERS_PATH: browsers, PLAYWRIGHT_SKIP_BROWSER_GC: '1' },
    timeout: 6 * 60_000, stdio: ['ignore', 'ignore', 'inherit'],
  })
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsers
}
