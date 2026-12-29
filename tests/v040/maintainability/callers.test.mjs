/* v040-scenarios
[
  {"group":"maintainability","product":"shared","host":"none","backend":"none","owner":"R6.2",
    "variant":"typed-callers","evidence":["test:pass"],
    "tests":[["v040-typed-callers","product checks reject untyped files and identify incorrect arguments in TypeScript",
      "The product checker accepts valid TS calls, rejects a JavaScript caller and pinpoints the changed TS file and type error."]]}
]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { newHome, requireHome } from '../support/home.mjs'

test('product checks reject untyped files and identify incorrect arguments in TypeScript', async t => {
  const cwd = await newHome('types')
  t.after(async () => rm(await requireHome(cwd), { recursive: true }))
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  git('init', '-q')
  assert.equal(git('rev-parse', '--show-toplevel').toString().trim(), cwd)
  assert.equal(git('remote').length, 0)
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=types@example.invalid',
    'commit',
    '--allow-empty',
    '--no-gpg-sign',
    '-qm',
    'empty test baseline',
  )
  // inspect() compares the retained source set to this name in its own repository.
  git('-c', 'tag.gpgSign=false', 'tag', 'v0.3.6')
  await mkdir(join(cwd, 'packages/policy/src'), { recursive: true })
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}')
  const ts = 'packages/policy/src/index.ts'
  const js = 'packages/policy/src/example.mjs'
  const other = 'packages/policy/src/example.ts'
  async function callers(arg) {
    await writeFile(
      join(cwd, ts),
      'export function accept(name:string){ return name }\naccept(' + arg + ')\n',
    )
    await writeFile(join(cwd, other), "import {accept} from './index.ts'\naccept(" + arg + ')\n')
  }
  const moduleUrl = new URL('../../../scripts/v040/architecture.mjs', import.meta.url).href
  const runner = `import assert from 'node:assert/strict'
    import {inspect} from ${JSON.stringify(moduleUrl)}
    const check = () => inspect(null, ${JSON.stringify([ts, other])})
    if (process.argv[1] === 'valid') {
      check()
      assert.throws(() => inspect(null, ${JSON.stringify([ts, js])}), /untyped source/)
    }
    else assert.throws(check, error => {
      for (const file of ${JSON.stringify([ts, other])}) {
        assert(String(error).split('\\n').some(line=>line.includes(file) && line.includes('TS2345')), String(error))
      }
      return true
    })`
  const check = kind =>
    execFileSync(process.execPath, ['--input-type=module', '-e', runner, kind], { cwd, stdio: 'pipe' })
  await writeFile(join(cwd, js), 'export const ignored = true\n')
  await callers("'ok'")
  check('valid')
  await callers('42')
  check('invalid')
})
