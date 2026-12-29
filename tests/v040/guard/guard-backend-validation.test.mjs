/* v040-scenarios
[{"group":"guard","product":"guard","host":"none","backend":"none","owner":"R3.1","variant":"backend-validation","evidence":["test:pass"],"tests":[["guard-backend-validation","Guard rejects unrepresentable sandbox policies and missing bwrap before trust","Landlock read and write exclusions, bwrap nested grants, and a missing bwrap or unshare executable are refused with the offending field and alternatives; legal landlock and bwrap policies preview, and refusal never creates a trust record"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readConfig } from '../../../packages/session-guard/src/config.ts'
import { previewConfig } from '../../../packages/session-guard/src/preview.ts'
import { createGuardTrust } from '../../../packages/session-guard/src/trust.ts'
import { newHome, requireHome } from '../support/home.mjs'

const key = name => ({ source: 'fixture', owner: 'guard', name })
const runtime = { read: ['/runtime/bin/helper'], write: [] }
const capabilities = [
  { key: key('read'), executor: 'fs', effects: ['read'], service: 'files' },
  { key: key('grep'), executor: 'process', effects: ['read', 'execute'], service: 'search', runtime },
  { key: key('bash'), executor: 'terminal', effects: ['read', 'write', 'execute'], service: 'pty', runtime },
]

test('Guard rejects unrepresentable sandbox policies and missing bwrap before trust', async () => {
  const workspace = await newHome('guard-backend-validation-workspace')
  const home = await newHome('guard-backend-validation-home')
  const control = join(workspace, '.dsh-guard')
  const file = join(control, 'policy.yaml')
  const context = () => ({
    subject: { product: 'guard', host: 'backend-validation', session: 'session', generation: 1 },
    workspace,
    revision: 1,
  })
  const refuse = async (yaml, pattern, also) => {
    await writeFile(file, yaml)
    assert.throws(() => readConfig(context(), capabilities), error => {
      assert.match(error.message, pattern)
      if (also !== undefined) assert.match(error.message, also)
      return true
    })
  }
  try {
    for (const directory of ['src', 'src/secret', 'docs', 'build', 'build/secret', '.dsh-guard'])
      await mkdir(join(workspace, directory), { recursive: true })

    await refuse(`version: 1
sandboxBackend: landlock
tools:
  bash:
    read:
      allow: [src]
      deny: [src/secret]
`, /field policy\.tools\.bash\.read\.deny:/, /landlock.*narrow.*bwrap|narrow.*bwrap/)
    await refuse(`version: 1
sandboxBackend: landlock
tools:
  bash:
    write:
      allow: [build]
      deny: [build/secret]
`, /field policy\.tools\.bash\.write\.deny:/, /narrow.*bwrap/)
    await refuse(`version: 1
sandboxBackend: landlock
tools:
  bash:
    read:
      allow: [.]
`, /field policy\.tools\.bash\.read\.allow:/, /\.dsh-guard/)

    // A deny outside the allowed parent is legal, as is a Landlock policy
    // whose process grants need no exclusion.
    await writeFile(file, `version: 1
sandboxBackend: landlock
tools:
  read:
    read:
      allow: [src]
  bash:
    read:
      allow: [src]
      deny: [docs]
    write:
      allow: [build]
      deny: [docs]
`)
    const landlock = readConfig(context(), capabilities)
    const landlockPreview = previewConfig(landlock, { bwrap: true, unshare: true })
    assert.match(landlockPreview.text, /沙箱后端：landlock/)
    assert.match(landlockPreview.text, new RegExp(join(workspace, 'src')))
    assert.doesNotThrow(() => previewConfig(landlock, { bwrap: true, unshare: false }))
    assert.throws(() => previewConfig(landlock, { bwrap: false, unshare: true }), error => {
      assert.match(error.message, /field policy\.tools\.bash:/)
      assert.match(error.message, /bwrap/)
      assert.match(error.message, /install bwrap|remove the process tools/)
      return true
    })

    // bwrap can represent the read exclusion, but nested write grants and
    // missing bwrap are refused before a preview challenge or trust write.
    await writeFile(file, `version: 1
sandboxBackend: bwrap
tools:
  bash:
    read:
      allow: [src]
      deny: [src/secret]
`)
    const bwrap = readConfig(context(), capabilities)
    const available = { bwrap: true, unshare: true }
    const bwrapPreview = previewConfig(bwrap, available)
    assert.match(bwrapPreview.text, new RegExp(join(workspace, 'src', 'secret')))
    assert.match(bwrapPreview.text, /沙箱后端：bwrap/)
    assert.doesNotThrow(() => previewConfig(bwrap, { bwrap: true, unshare: false }))
    assert.throws(() => previewConfig(bwrap, { bwrap: false, unshare: true }), error => {
      assert.match(error.message, /field policy\.tools\.bash:/)
      assert.match(error.message, /bwrap/)
      assert.match(error.message, /install bwrap|remove the process tools/)
      return true
    })

    await refuse(`version: 1
sandboxBackend: bwrap
tools:
  bash:
    read:
      allow: [src]
      deny: [src/secret]
    write:
      allow: [src/secret/out]
`, /field policy\.tools\.bash\.write:/, /excluded/)

    // Refusing an unavailable backend must not create the private trust store.
    await writeFile(file, `version: 1
sandboxBackend: bwrap
tools:
  bash:
    read:
      allow: [src]
`)
    const unavailable = createGuardTrust(home, () => readConfig(context(), capabilities), () => {}, 'alice',
      () => ({ bwrap: false, unshare: true }))
    try {
      assert.throws(() => unavailable.begin(), /field policy\.tools\.bash:.*bwrap/)
      assert.throws(() => unavailable.current())
    } finally { unavailable.close() }
    await assert.rejects(stat(join(home, 'dsh-session-guard')), { code: 'ENOENT' })

    // The same policy is accepted once the backend capability is present.
    const store = createGuardTrust(home, () => readConfig(context(), capabilities), () => {}, 'alice', () => available)
    try {
      const challenge = store.begin()
      assert.ok(challenge)
      store.confirm(challenge)
      assert.equal(store.current().snapshot.backend, 'bwrap')
    } finally { store.close() }
  } finally {
    await Promise.all([
      rm(await requireHome(home), { recursive: true, force: true }),
      rm(await requireHome(workspace), { recursive: true, force: true }),
    ])
  }
})
