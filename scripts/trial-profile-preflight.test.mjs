#!/usr/bin/env node
/**
 * Colocated tests for `scripts/trial-profile-preflight.mjs` (issue #827).
 *
 * The negative control is the point: the exact stock profile that shipped in
 * `v0.3.0-trial.5` (no root `@deepseek-ai/dsh-terminal` row) must FAIL at
 * install time, naming `terminals` and the provider package — the defect that
 * previously surfaced only after boot as `waiting for terminals` during the
 * first `team_delegate`.
 *
 * The drift test re-derives the governed preset's services from the HOST's own
 * modules, so `BASE_SERVICES` / `DEPLOYMENT_PROVIDERS` cannot silently rot when
 * a preset row changes its `inject`.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { parseDocument } from 'yaml'

import {
  BASE_SERVICES,
  DEPLOYMENT_PROVIDERS,
  PRESET_ROW_NAME,
  describe,
  hostRequire,
  moduleInject,
  presetRows,
  runPreflight,
} from './trial-profile-preflight.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TMP_ROOT = join(REPO, '.artifacts', 'tmp')
mkdirSync(TMP_ROOT, { recursive: true })
const TMP = mkdtempSync(join(TMP_ROOT, 'trial-preflight-'))
after(() => rmSync(TMP, { recursive: true, force: true }))

const BUNDLE_PATCH = `# test bundle: one governed Member preset
- insert:
    - id: preset-a5sf-governed-member
      name: '${PRESET_ROW_NAME}'
      config:
        id: a5sf-governed-member
        plugins:
          - id: tool-bash-persistent
            name: '@deepseek-ai/dsh-tool-bash-persistent'
            config:
              backendType: a5sf-governed-shell
          - id: tool-fs
            name: '@deepseek-ai/dsh-tool-fs'
`

const PROFILE_WITH_TERMINAL = `# generated trial layer
- insert:
    - id: terminal
      name: '@deepseek-ai/dsh-terminal'
- id: dsh-agent-team
  name: dsh-agent-team/host
  config:
    memberPresetId: a5sf-governed-member
`

const PROFILE_WITH_ALPHA6 = `# the shipped shape since v0.3.0-trial.9: ancestor terminal row + Alpha.6 opt-in
- insert:
    - id: terminal
      name: '@deepseek-ai/dsh-terminal'
- id: dsh-agent-team
  name: dsh-agent-team/host
  config:
    memberPresetId: a5sf-governed-member
    alpha6ReviewRouting: true
    alpha6WakeIntentPath: /tmp/trial-home/centre/wake-intents
`

const PROFILE_WITHOUT_TERMINAL = `# the v0.3.0-trial.5 stock shape: no ancestor terminal row
- id: dsh-agent-team
  name: dsh-agent-team/host
  config:
    memberPresetId: a5sf-governed-member
`

function writeFixture (name, body) {
  const file = join(TMP, name)
  writeFileSync(file, body)
  return file
}

const BUNDLE_DIR = join(TMP, 'bundle')
mkdirSync(BUNDLE_DIR, { recursive: true })
writeFileSync(join(BUNDLE_DIR, 'cordis.patch.yml'), BUNDLE_PATCH)
const bundle = BUNDLE_DIR

// A bundle that SHIPS a second preset the team row does not select. Its row
// needs `terminals`, so the install is broken even though the selected preset
// composes: a later picker choice would surface it after boot.
const BUNDLE_TWO_PRESETS = `# test bundle: selected preset + an unselected preset that needs terminals
- insert:
    - id: preset-a5sf-governed-member
      name: '${PRESET_ROW_NAME}'
      config:
        id: a5sf-governed-member
        plugins:
          - id: tool-fs
            name: '@deepseek-ai/dsh-tool-fs'
    - id: preset-team-standard
      name: '${PRESET_ROW_NAME}'
      config:
        id: team-standard
        plugins:
          - id: tool-bash-persistent
            name: '@deepseek-ai/dsh-tool-bash-persistent'
            config:
              backendType: a5sf-governed-shell
`
const MULTI_BUNDLE_DIR = join(TMP, 'bundle-two-presets')
mkdirSync(MULTI_BUNDLE_DIR, { recursive: true })
writeFileSync(join(MULTI_BUNDLE_DIR, 'cordis.patch.yml'), BUNDLE_TWO_PRESETS)
const multiBundle = MULTI_BUNDLE_DIR

test('PASS when the generated layer composes the ancestor terminal provider', async () => {
  const profile = writeFixture('profile-with.yml', PROFILE_WITH_TERMINAL)
  const result = await runPreflight({ profile, bundle, hostRoot: REPO })
  assert.equal(result.verdict, 'PASS', describe(result))
  assert.equal(result.presets.length, 1)
  assert.equal(result.presets[0], 'a5sf-governed-member')
  assert.deepEqual(result.selectedPresets, ['a5sf-governed-member'])
  // `terminals` was exercised through the real persistent-bash module.
  assert.ok(result.services.includes('terminals'))
  // Alpha.6 opt-in is intentionally absent: reported loudly, never a pass
  // claim about Officer approvals.
  assert.equal(result.warnings.length, 1)
  assert.equal(result.warnings[0].code, 'ALPHA6_OPT_IN_ABSENT')
  const text = describe(result)
  assert.match(text, /TRIAL-PROFILE-PREFLIGHT: PASS/)
  assert.match(text, /WARNING ALPHA6_OPT_IN_ABSENT: .*Officer approvals are NOT available/)
})

test('PASS reports the Alpha.6 opt-in the shipped layer writes (round 138)', async () => {
  const profile = writeFixture('profile-alpha6.yml', PROFILE_WITH_ALPHA6)
  const result = await runPreflight({ profile, bundle, hostRoot: REPO })
  assert.equal(result.verdict, 'PASS', describe(result))
  // The shipped generated layer opts in: no warning, and the machine line says
  // which durable wake-intent directory the profile uses.
  assert.equal(result.warnings.length, 0)
  assert.equal(result.alpha6.optedIn, true)
  assert.equal(result.alpha6.wakeIntentPath, '/tmp/trial-home/centre/wake-intents')
  const text = describe(result)
  assert.match(text, /ALPHA6: opted in — wake-intent directory \/tmp\/trial-home\/centre\/wake-intents/)
})

test('NEGATIVE CONTROL: without the ancestor terminal row the install fails loudly, naming terminals', async () => {
  const profile = writeFixture('profile-without.yml', PROFILE_WITHOUT_TERMINAL)
  const result = await runPreflight({ profile, bundle, hostRoot: REPO })
  assert.equal(result.verdict, 'FAIL')
  const missing = result.missing.find((entry) => entry.service === 'terminals')
  assert.ok(missing, `expected a missing terminals verdict, got ${JSON.stringify(result.missing)}`)
  assert.equal(missing.provider, '@deepseek-ai/dsh-terminal')
  assert.equal(missing.preset, 'a5sf-governed-member')
  assert.equal(missing.row.name, '@deepseek-ai/dsh-tool-bash-persistent')
  const text = describe(result)
  assert.match(text, /TRIAL-PROFILE-PREFLIGHT: FAIL/)
  assert.match(text, /MISSING_ANCESTOR_PROVIDER service 'terminals'/)
  assert.match(text, /@deepseek-ai\/dsh-terminal/)
  assert.match(text, /- id: terminal/)
})

test('NEGATIVE CONTROL: an UNSELECTED shipped preset that cannot compose still fails the install', async () => {
  const profile = writeFixture('profile-unselected-broken.yml', PROFILE_WITHOUT_TERMINAL)
  const result = await runPreflight({ profile, bundle: multiBundle, hostRoot: REPO })
  assert.equal(result.verdict, 'FAIL', 'a broken UNUSED preset is still a broken shipped roster')
  const missing = result.missing.find((entry) => entry.service === 'terminals')
  assert.ok(missing, `expected the unselected preset's terminals verdict, got ${JSON.stringify(result.missing)}`)
  assert.equal(missing.preset, 'team-standard', 'the failure names the preset the team row did not select')
  assert.deepEqual(result.presets, ['a5sf-governed-member', 'team-standard'])
  assert.deepEqual(result.selectedPresets, ['a5sf-governed-member'])
})

test('PASS grades every shipped preset, selected or not', async () => {
  const profile = writeFixture('profile-two-presets.yml', PROFILE_WITH_TERMINAL)
  const result = await runPreflight({ profile, bundle: multiBundle, hostRoot: REPO })
  assert.equal(result.verdict, 'PASS', describe(result))
  assert.deepEqual(result.presets, ['a5sf-governed-member', 'team-standard'])
  assert.deepEqual(result.selectedPresets, ['a5sf-governed-member'])
  assert.match(describe(result), /shipped presets: a5sf-governed-member, team-standard; selected: a5sf-governed-member/)
})

test('no selected preset is a FAIL, never a silent pass', async () => {
  const profile = writeFixture('profile-no-preset.yml', `- id: dsh-agent-team\n  name: dsh-agent-team/host\n  config: {}\n`)
  const result = await runPreflight({ profile, bundle, hostRoot: REPO })
  assert.equal(result.verdict, 'FAIL')
  assert.match(result.error, /names no Member\/Leader preset/)
})

test('closed service tables cover every inject of the shipped governed preset', async () => {
  const doc = parseDocument(readFileSync(join(REPO, 'cordis.patch.yml'), 'utf8'), {
    customTags: [{ tag: '!!js', resolve: (value) => value }],
  })
  assert.deepEqual(doc.errors, [])
  const patches = doc.toJS()
  const presets = []
  const visit = (rows) => {
    for (const row of rows) {
      if (row?.name === PRESET_ROW_NAME && row?.config?.id === 'a5sf-governed-member') presets.push(row)
      if (Array.isArray(row?.insert)) visit(row.insert)
    }
  }
  visit(patches)
  assert.equal(presets.length, 1, 'expected exactly one shipped a5sf-governed-member preset row')

  const hostReq = hostRequire(REPO)
  const unknown = []
  for (const row of presetRows(presets[0])) {
    if (typeof row.name !== 'string' || row.name === 'cordis:group') continue
    if (row.disabled !== undefined) continue
    for (const service of await moduleInject(hostReq, row.name)) {
      if (!BASE_SERVICES.has(service) && !DEPLOYMENT_PROVIDERS.has(service)) {
        unknown.push(`${row.id} (${row.name}) injects '${service}'`)
      }
    }
  }
  assert.deepEqual(
    unknown,
    [],
    `preflight service tables are stale; measure whether the base bundle or the deployment owns these: ${unknown.join('; ')}`,
  )
})
