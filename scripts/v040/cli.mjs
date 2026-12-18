import { main } from './check.mjs'

const [command, target = 'changed', ...rest] = process.argv.slice(2)
if (command !== 'check' || rest.length) {
  console.error('Usage: pnpm v040 check [changed|infra|baseline|integration|candidate]')
  process.exitCode = 1
} else {
  await main(target)
}
