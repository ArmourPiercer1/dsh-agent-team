import { createHash } from 'node:crypto'
import { lstatSync, realpathSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { installedPrograms } from './services.ts'

// DSH can install tar entries as hard links. Use a content-addressed,
// single-link copy inside the same private home as the active DSH instance.
// Neither an existing public cache nor an overwrite can supply the launcher.
export function preparePrograms(home: string, bundle?: Parameters<typeof installedPrograms>[1]) {
  function prepare(source: URL, sha256: string): string {
    const dir = lstatSync(home)
    const uid = process.geteuid?.()
    if (uid === undefined || !dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o077) ||
        realpathSync(home) !== home) throw new Error('private DSH home required')
    const asset = lstatSync(source)
    if (!asset.isFile() || asset.size > 16 * 1024 * 1024 || !/^[0-9a-f]{64}$/.test(sha256)) {
      throw new Error('invalid sandbox launcher asset')
    }
    const bytes = readFileSync(source)
    const matches = (data: Buffer) => createHash('sha256').update(data).digest('hex') === sha256
    if (!matches(bytes)) throw new Error('sandbox launcher asset mismatch')
    const target = resolve(home, '.dsh-v040-launcher-' + sha256)
    try { writeFileSync(target, bytes, { flag: 'wx', mode: 0o500 }) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const file = lstatSync(target)
    if (!file.isFile() || file.uid !== uid || file.nlink !== 1 || (file.mode & 0o7777) !== 0o500 ||
        file.size !== bytes.length || !matches(readFileSync(target))) throw new Error('private launcher unavailable')
    return target
  }
  return installedPrograms({ canonical: path => realpathSync(path), prepare }, bundle)
}
