import { mode, rules, type Command, type SandboxInput } from './command.ts'

export function landlock(input: SandboxInput): Command {
  return {
    bin: '/usr/bin/unshare',
    args: [
      '--user',
      '--map-current-user',
      '--pid', '--net',
      '--fork',
      '--kill-child=KILL',
      input.spec.helper,
      mode(input),
      input.spec.cwd,
      ...rules(input),
      '--',
      input.spec.program,
      ...input.spec.args,
    ],
  }
}
