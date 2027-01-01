import { createHash } from 'node:crypto'
import { mkdir, readFile, copyFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildProduct } from '../v040/build.mjs'

const manifest = JSON.parse(await readFile('package.json', 'utf8'))
if (manifest.version !== '0.4.1') throw new Error('Team release must be 0.4.1, got ' + manifest.version)
await mkdir('.artifacts/v041-release', { recursive: true })
const built = await buildProduct('team', '.artifacts/v041-release')
const out = 'dist-release'
await mkdir(out, { recursive: true })
const name = `dsh-agent-team-${manifest.version}.tgz`
const target = join(out, name)
await copyFile(built.archive, target)
const hash = createHash('sha256').update(await readFile(target)).digest('hex')
await writeFile(join(out, 'SHA256SUMS'), `${hash}  ${name}\n`)
console.log(JSON.stringify({ archive: target, hash }))
