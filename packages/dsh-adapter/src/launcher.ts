import { createHash } from 'node:crypto'
import { lstatSync, realpathSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { installedPrograms } from './services.ts'

const MAX_ASSET_BYTES = 16 * 1024 * 1024
const MAX_SEARCH_BYTES = 32 * 1024 * 1024

// DSH can install tar entries as hard links. Use a content-addressed,
// single-link copy inside the same private home as the active DSH instance.
// Neither an existing public cache nor an overwrite can supply a program.
export function preparePrograms(home: string, bundle?: Parameters<typeof installedPrograms>[1]) {
  function privateHome(): number {
    const dir = lstatSync(home)
    const uid = process.geteuid?.()
    if (uid === undefined || !dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o077) ||
        realpathSync(home) !== home) throw new Error('private DSH home required')
    return uid
  }
  function digest(data: Buffer): string {
    return createHash('sha256').update(data).digest('hex')
  }
  function publish(prefix: string, label: string, bytes: Buffer, uid: number, sha256: string): string {
    const target = resolve(home, '.' + prefix + sha256)
    try { writeFileSync(target, bytes, { flag: 'wx', mode: 0o500 }) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const file = lstatSync(target)
    if (!file.isFile() || file.uid !== uid || file.nlink !== 1 || (file.mode & 0o7777) !== 0o500 ||
        file.size !== bytes.length || digest(readFileSync(target)) !== sha256) {
      throw new Error('private ' + label + ' unavailable')
    }
    return target
  }
  function prepare(source: URL, sha256: string): string {
    const uid = privateHome()
    const asset = lstatSync(source)
    if (!asset.isFile() || asset.size > MAX_ASSET_BYTES || !/^[0-9a-f]{64}$/.test(sha256)) {
      throw new Error('invalid sandbox launcher asset')
    }
    const bytes = readFileSync(source)
    if (digest(bytes) !== sha256) throw new Error('sandbox launcher asset mismatch')
    return publish('dsh-v040-launcher-', 'launcher', bytes, uid, sha256)
  }
  function prepareSearch(source: string): string {
    const uid = privateHome()
    const asset = lstatSync(source)
    if (!asset.isFile() || asset.size > MAX_SEARCH_BYTES) throw new Error('invalid ripgrep asset')
    const bytes = readFileSync(source)
    if (bytes.length !== asset.size) throw new Error('invalid ripgrep asset')
    return publish('dsh-v040-ripgrep-', 'ripgrep', bytes, uid, digest(bytes))
  }
  return installedPrograms({ canonical: path => realpathSync(path), prepare, prepareSearch }, bundle)
}
