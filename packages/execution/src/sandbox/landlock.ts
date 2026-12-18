import { mode, rules, workingDirectory, type Command, type SandboxInput } from './command.ts'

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
      workingDirectory(input),
      ...rules(input),
      '--',
      input.spec.program,
      ...input.spec.args,
    ],
  }
}
