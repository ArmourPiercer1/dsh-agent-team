import { mode, rules, workingDirectory, type Command, type SandboxInput } from './command.ts'

type FileRef = SandboxInput['read'][number]
type Mount = Readonly<{ real: string; path: string; write: boolean }>

function contains(parent: string, path: string): boolean {
  return parent === path || path.startsWith(parent + '/')
}

function strictlyContains(parent: string, path: string): boolean {
  return path !== parent && contains(parent, path)
}

function depth(path: string): number {
  return path.split('/').length
}

function sortByDepth(files: readonly FileRef[]): FileRef[] {
  return [...files].sort((left, right) => depth(left.path) - depth(right.path))
}

function sortMounts(mounts: readonly Mount[]): Mount[] {
  return [...mounts].sort((left, right) => depth(left.path) - depth(right.path))
}

function addMount(mounts: Map<string, Mount>, file: FileRef, write: boolean): void {
  const found = mounts.get(file.path)
  if (found !== undefined && found.real !== file.real) throw new Error('conflicting mount identity')
  if (found?.write === true && !write) return
  mounts.set(file.path, { real: file.real, path: file.path, write })
}

function findMask(masks: readonly FileRef[], path: string): FileRef | undefined {
  return masks.find(mask => strictlyContains(mask.path, path))
}

function parentDirectories(mask: string, path: string): string[] {
  const segments = path.slice(mask.length + 1).split('/')
  const directories: string[] = []
  for (let index = 1; index < segments.length; index++) {
    directories.push(mask + '/' + segments.slice(0, index).join('/'))
  }
  return directories
}

function mountArguments(input: SandboxInput): string[] {
  const writes = input.write.map(file => file.path)
  const mounts = new Map<string, Mount>()
  for (const file of input.read) {
    if (!writes.some(parent => contains(parent, file.path))) addMount(mounts, file, false)
  }
  for (const file of input.write) addMount(mounts, file, true)
  for (const file of input.runtime) addMount(mounts, file, false)
  for (const file of input.execute) addMount(mounts, file, false)

  const hidden = new Map<string, FileRef>()
  for (const file of sortByDepth(input.hidden)) {
    if ([...hidden.keys()].some(parent => contains(parent, file.path))) continue
    hidden.set(file.path, file)
  }
  const readonly = new Map<string, FileRef>()
  for (const file of sortByDepth(input.readonlyMasks)) {
    const mount = mounts.get(file.path)
    if (mount !== undefined && !mount.write) continue
    if ([...hidden.keys()].some(parent => contains(parent, file.path))) continue
    readonly.set(file.path, file)
  }

  const hiddenMasks = [...hidden.values()]
  const readonlyMasks = [...readonly.values()]
  const hiddenOverrides = new Map<string, Mount>()
  const readonlyOverrides = new Map<string, Mount>()
  for (const file of input.write) {
    if (findMask(hiddenMasks, file.path) !== undefined) addMount(hiddenOverrides, file, true)
    if (findMask(readonlyMasks, file.path) !== undefined) addMount(readonlyOverrides, file, true)
  }
  for (const file of input.read) {
    const mask = findMask(hiddenMasks, file.path)
    if (mask === undefined) continue
    const coveredByWrite = input.write.some(write =>
      strictlyContains(mask.path, write.path) && contains(write.path, file.path))
    if (!coveredByWrite) addMount(hiddenOverrides, file, false)
  }

  const args: string[] = []
  for (const mount of sortMounts([...mounts.values()])) {
    args.push(mount.write ? '--bind' : '--ro-bind', mount.real, mount.path)
  }
  args.push('--ro-bind', input.spec.helper, input.spec.helper)
  for (const file of readonlyMasks) args.push('--ro-bind', file.real, file.path)
  for (const mount of sortMounts([...readonlyOverrides.values()])) {
    args.push('--bind', mount.real, mount.path)
  }
  for (const mask of hiddenMasks) {
    const overrides = sortMounts([...hiddenOverrides.values()].filter(mount => strictlyContains(mask.path, mount.path)))
    args.push('--tmpfs', mask.path)
    const directories = new Set<string>()
    for (const mount of overrides) {
      for (const directory of parentDirectories(mask.path, mount.path)) directories.add(directory)
    }
    for (const directory of [...directories].sort((left, right) => depth(left) - depth(right))) {
      args.push('--dir', directory)
    }
    for (const mount of overrides) {
      args.push(mount.write ? '--bind' : '--ro-bind', mount.real, mount.path)
    }
    args.push('--remount-ro', mask.path)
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
      // ripgrep checks current_exe before sorting. The empty mount namespace
      // needs one link to the already pinned binary, never the host's procfs.
      ...(input.spec.programLink === true ? ['--symlink', input.spec.program, '/proc/self/exe'] : []),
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
