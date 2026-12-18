import { main } from './check.mjs'
import { targets } from './targets.mjs'

const [command, target = 'changed', ...rest] = process.argv.slice(2)
const valid = !rest.length || (rest.length === 2 && rest[0] === '--host' && rest[1] !== 'none' &&
  Object.hasOwn(targets, target) && targets[target].host === rest[1])
if (command !== 'check' || !valid) {
  console.error('Usage: pnpm v040 check <group|changed|integration|candidate> [--host <declared-host>]')
  process.exitCode = 1
} else {
  await main(target)
}
