import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { prepareBrowser } from '../../tests/v040/support/prepare-browser.mjs'

prepareBrowser()
const browser = readdirSync('tests/v040/browser')
  .filter(name => name.endsWith('.spec.ts'))
  .sort()
  .map(name => 'tests/v040/browser/' + name)
for (const file of [
  ...browser,
  'tests/v040/journeys/shell-result.test.mjs',
  'tests/v040/host/approval-expiry.test.mjs',
  'tests/v040/linux/pty.test.ts',
]) {
  const result = spawnSync(process.execPath, ['--test', file], { stdio: 'inherit', env: process.env })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
const managed = spawnSync(process.execPath, ['tests/v041/managed-browser.mjs'], { stdio: 'inherit', env: process.env })
if (managed.status !== 0) process.exit(managed.status ?? 1)
