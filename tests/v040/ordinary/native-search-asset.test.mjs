/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R3.2","variant":"native-search-asset","evidence":["test:pass"],"tests":[["v040-r32-native-search-asset","the installed search asset has a verified private identity independent of package links","A linked package ripgrep produces a separate single-link executable in the private home; reuse verifies the source and target, and a changed private copy is refused without replacement"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { chmod, link, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { preparePrograms } from '../../../packages/session-guard/src/index.ts'
import { newHome, requireHome } from '../support/home.mjs'

test('the installed search asset has a verified private identity independent of package links', async () => {
  const home = await newHome('native-private-search')
  try {
    await chmod(home, 0o700)
    const helperSource = join(home, 'helper-source')
    const helperData = 'fixture helper only'
    await writeFile(helperSource, helperData, { flag: 'wx', mode: 0o700 })
    const rgSource = join(home, '@vscode', 'ripgrep-linux-x64', 'bin', 'rg')
    const rgOther = join(home, 'store-entry')
    const rgData = 'fixture search bytes'
    await mkdir(dirname(rgSource), { recursive: true })
    await writeFile(rgSource, rgData, { flag: 'wx', mode: 0o700 })
    await link(rgSource, rgOther)
    assert.equal((await lstat(rgSource)).nlink, 2)
    const bundle = {
      helper: pathToFileURL(helperSource),
      sha256: createHash('sha256').update(helperData).digest('hex'),
      resolveRg: async () => rgSource,
    }
    const installed = await preparePrograms(home, bundle)
    assert.ok(installed?.grep && installed?.glob)
    const privateRg = installed.grep.path
    assert.equal(installed.glob.path, privateRg)
    assert.notEqual(privateRg, rgSource)
    assert.equal(dirname(privateRg), home)
    assert.equal(installed.grep.capability.runtime.read[0], privateRg)
    assert.equal(installed.grep.capability.runtime.read.includes(rgSource), false)
    const privateInfo = await lstat(privateRg)
    assert.notEqual(privateInfo.ino, (await lstat(rgSource)).ino)
    assert.equal(privateInfo.nlink, 1)
    assert.equal(privateInfo.mode & 0o777, 0o500)
    assert.equal(await readFile(privateRg, 'utf8'), rgData)
    assert.equal(await readFile(rgSource, 'utf8'), rgData)
    assert.equal((await lstat(rgSource)).nlink, 2)
    assert.equal((await preparePrograms(home, bundle)).grep.path, privateRg)
    await chmod(privateRg, 0o700)
    await writeFile(privateRg, 'tampered-search')
    await chmod(privateRg, 0o500)
    await assert.rejects(preparePrograms(home, bundle), /private ripgrep unavailable/)
    assert.equal(await readFile(privateRg, 'utf8'), 'tampered-search')
    assert.equal(await readFile(rgSource, 'utf8'), rgData)
  } finally {
    await rm(await requireHome(home), { recursive: true })
  }
})
