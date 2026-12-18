import { mode, rules, workingDirectory, type Command, type SandboxInput } from './command.ts'

type FileRef = SandboxInput['read'][number]
type Mount = Readonly<{ real: string, path: string, write: boolean }>

function contains(parent: string, path: string): boolean {
  return parent === path || path.startsWith(parent + '/')
}

function depth(path: string): number {
  return path.split('/').length
}

function sortByDepth(files: readonly FileRef[]): FileRef[] {
  return [...files].sort((left, right) => depth(left.path) - depth(right.path))
}

function mountArguments(input: SandboxInput): string[] {
  const writes = input.write.map(file => file.path)
  const mounts = new Map<string, Mount>()
  const add = (file: FileRef, write: boolean): void => {
    const found = mounts.get(file.path)
    if (found?.write === true && !write) return
    mounts.set(file.path, { real: file.real, path: file.path, write })
  }
  for (const file of input.read) {
    if (!writes.some(parent => contains(parent, file.path))) add(file, false)
  }
  for (const file of input.write) add(file, true)
  for (const file of input.runtime) add(file, false)
  for (const file of input.execute) add(file, false)
  const sortedMounts = [...mounts.values()].sort((left, right) =>
    depth(left.path) - depth(right.path))
  const args: string[] = []
  for (const mount of sortedMounts) {
    args.push(mount.write ? '--bind' : '--ro-bind', mount.real, mount.path)
  }
  args.push('--ro-bind', input.spec.helper, input.spec.helper)
  const hidden = new Map<string, FileRef>()
  for (const file of sortByDepth(input.hidden)) {
    if ([...hidden.keys()].some(parent => contains(parent, file.path))) continue
    hidden.set(file.path, file)
  }
  const masks = new Map<string, FileRef>()
  for (const file of sortByDepth(input.readonlyMasks)) {
    const mount = mounts.get(file.path)
    if (mount !== undefined && !mount.write) continue
    if ([...hidden.keys()].some(parent => contains(parent, file.path))) continue
    masks.set(file.path, file)
  }
  for (const file of masks.values()) args.push('--ro-bind', file.real, file.path)
  for (const file of hidden.values()) {
    args.push('--tmpfs', file.path, '--remount-ro', file.path)
  }
  return args
}

export function bwrap(input: SandboxInput): Command {
  return {
    bin: '/usr/bin/bwrap',
    args: [
      '--unshare-user',
      '--unshare-pid',
      '--as-pid-1',
      '--die-with-parent',
      '--unshare-net',
      '--dev',
      '/dev',
      '--dir', input.spec.cwd,
      ...mountArguments(input),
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
