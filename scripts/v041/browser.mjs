import { spawnSync } from 'node:child_process'
import { prepareBrowser } from '../../tests/v040/support/prepare-browser.mjs'

prepareBrowser()
for (const args of [
  ['--test', 'tests/v040/browser/team.spec.ts'],
  ['tests/v041/managed-browser.mjs'],
]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env: process.env })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
