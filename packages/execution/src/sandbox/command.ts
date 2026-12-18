import type { LaunchRequirements } from '@dsh-agent-team/policy'

export type LaunchSpec = Readonly<{
  requirements: LaunchRequirements; helper: string; helperSha256: string; program: string
  cwd: string; args: readonly string[]; executables: readonly string[]; protectedRoots: readonly string[]
}>
export type FileRef = Readonly<{
  path: string; real: string; directory: boolean; dev: bigint; ino: bigint
}>
export type SandboxInput = Readonly<{
  spec: LaunchSpec; cwd: FileRef; read: readonly FileRef[]; write: readonly FileRef[]; runtime: readonly FileRef[]
  execute: readonly FileRef[]; hidden: readonly FileRef[]; readonlyMasks: readonly FileRef[]
}>
export type Command = Readonly<{ bin: string; args: readonly string[] }>
export type LaunchPlan = Readonly<{ command: Command; mode: 'run' | 'pty'; verify: () => void }>

export function mode(input: SandboxInput): LaunchPlan['mode'] {
  return input.spec.requirements.executor === 'terminal' ? 'pty' : 'run'
}

// bwrap creates a private empty path when no workspace bind includes the cwd.
export function workingDirectory(input: SandboxInput): string {
  const { cwd, spec, read, write } = input
  const virtual = spec.requirements.backend === 'bwrap'
    && ![...read, ...write].some(file => cwd.path === file.path || cwd.path.startsWith(file.path + '/'))
  return virtual ? `c:v:0:0:${cwd.path}` : `c:d:${cwd.dev}:${cwd.ino}:${cwd.path}`
}

type Access = 'r' | 'w' | 'x'

function grant(file: FileRef, access: Access): string {
  return `${access}:${file.directory ? 'd' : 'f'}:${file.dev}:${file.ino}:${file.real}`
}

export function rules(input: SandboxInput): string[] {
  return [...new Set([
    ...input.read.map(file => grant(file, 'r')),
    ...input.write.map(file => grant(file, 'w')),
    ...input.runtime.map(file => grant(file, 'r')),
    ...input.execute.map(file => grant(file, 'x')),
  ])]
}
