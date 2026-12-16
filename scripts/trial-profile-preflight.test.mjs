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
 * The drift test re-derives EVERY shipped preset's services from the HOST's own
 * modules, so `BASE_SERVICES` / `DEPLOYMENT_PROVIDERS` cannot silently rot when
 * a preset row changes its `inject`."
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { parseDocument } from 'yaml'
import { selectedHostPin, testHostMode } from '../tests/next-host/host-select.mjs'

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

// Round 171 (install-refusal finding): the shipped Team presets keep
// host-optional rows behind a Loader availability guard
//   `disabled: !!js ctx.get('pluginPackages')?.packageOf('<pkg>', baseUrl) === undefined`
// (R167). This host (0.2.0-rc.2) does NOT ship `@deepseek-ai/dsh-tool-schedule`, so
// the guard is TRUE and the row must be SKIPPED — not reported as an unresolvable
// module, which is what refused every rc.2 install of `v0.3.0-trial.33` before the fix.
const GUARD = (pkg) => `!!js ctx.get('pluginPackages')?.packageOf("${pkg}", baseUrl) === undefined`
const BUNDLE_GUARDED_ABSENT = `# test bundle: a host-optional row guarded by a package this host lacks
- insert:
    - id: preset-a5sf-governed-member
      name: '${PRESET_ROW_NAME}'
      config:
        id: a5sf-governed-member
        plugins:
          - id: tool-fs
            name: '@deepseek-ai/dsh-tool-fs'
          - id: tool-schedule
            name: '@deepseek-ai/dsh-tool-schedule'
            disabled: ${GUARD('@deepseek-ai/dsh-tool-schedule')}
`
const BUNDLE_GUARDED_PRESENT = `# test bundle: the SAME guard shape, but the package resolves on this host
- insert:
    - id: preset-a5sf-governed-member
      name: '${PRESET_ROW_NAME}'
      config:
        id: a5sf-governed-member
        plugins:
          - id: tool-fs
            name: '@deepseek-ai/dsh-tool-fs'
            disabled: ${GUARD('@deepseek-ai/dsh-tool-fs')}
`
const BUNDLE_GUARD_BROKEN = `# test bundle: a guard that throws must fail CLOSED (row treated as active)
- insert:
    - id: preset-a5sf-governed-member
      name: '${PRESET_ROW_NAME}'
      config:
        id: a5sf-governed-member
        plugins:
          - id: tool-fs
            name: '@deepseek-ai/dsh-tool-fs'
          - id: tool-schedule
            name: '@deepseek-ai/dsh-tool-schedule'
            disabled: !!js ctx.get('thereIsNoSuchMember').boom()
`
const bundleWith = (name, body) => {
  const dir = join(TMP, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'cordis.patch.yml'), body)
  return dir
}
const guardedAbsentBundle = bundleWith('bundle-guarded-absent', BUNDLE_GUARDED_ABSENT)
const guardedPresentBundle = bundleWith('bundle-guarded-present', BUNDLE_GUARDED_PRESENT)
const guardBrokenBundle = bundleWith('bundle-guard-broken', BUNDLE_GUARD_BROKEN)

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

test('a host-availability guard row is SKIPPED when the host lacks its package', async () => {
  const profile = writeFixture('profile-guarded-absent.yml', PROFILE_WITH_TERMINAL)
  const result = await runPreflight({ profile, bundle: guardedAbsentBundle, hostRoot: REPO })
  assert.equal(result.verdict, 'PASS', describe(result))
  const schedule = result.missing.find((entry) => entry.row?.id === 'tool-schedule')
  assert.equal(schedule, undefined, `a guarded row must not be reported as missing: ${JSON.stringify(result.missing)}`)
  // `checkedRows` counts row/service pairs, so compare against the unguarded
  // row's OWN inject list: the guarded row must contribute nothing.
  const fsInjects = new Set(await moduleInject(hostRequire(REPO), '@deepseek-ai/dsh-tool-fs'))
  assert.equal(result.checkedRows, fsInjects.size, 'only the unguarded row is graded')
  assert.deepEqual(result.services, [...fsInjects].sort())
})

test('the SAME guard on a package this host HAS still grades the row', async () => {
  const profile = writeFixture('profile-guarded-present.yml', PROFILE_WITH_TERMINAL)
  const result = await runPreflight({ profile, bundle: guardedPresentBundle, hostRoot: REPO })
  assert.equal(result.verdict, 'PASS', describe(result))
  assert.ok(result.services.includes('fs'), `the guarded-but-available row must be graded: ${JSON.stringify(result.services)}`)
})

test('NEGATIVE CONTROL: a guard that throws is evaluated FAIL-CLOSED (row active, install refused)', async () => {
  const profile = writeFixture('profile-guard-broken.yml', PROFILE_WITH_TERMINAL)
  const result = await runPreflight({ profile, bundle: guardBrokenBundle, hostRoot: REPO })
  assert.equal(result.verdict, 'FAIL', 'an unreadable guard must never silently skip a row')
  const entry = result.missing.find((row) => row.row?.id === 'tool-schedule')
  assert.ok(entry, `expected the unresolvable guarded row to be named: ${JSON.stringify(result.missing)}`)
  assert.match(entry.reason, /cannot resolve/)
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
      if (row?.name === PRESET_ROW_NAME) presets.push(row)
      if (Array.isArray(row?.insert)) visit(row.insert)
    }
  }
  visit(patches)
  // Round 171: EVERY shipped preset is walked, not only the governed Member one.
  // The narrower walk is why `tool-ask-user`'s `userQuestions` inject could sit
  // outside the table while R167 made preflight grade every shipped preset — the
  // first install that did so refused a correct profile.
  const ids = presets.map((row) => row.config.id).sort()
  assert.deepEqual(ids, ['a5sf-governed-member', 'team-cordis', 'team-standard'], 'expected the three shipped Team presets')

  const hostReq = hostRequire(REPO)
  const unknown = []
  for (const preset of presets) {
    for (const row of presetRows(preset)) {
      if (typeof row.name !== 'string' || row.name === 'cordis:group') continue
      if (row.disabled !== undefined) continue
      for (const service of await moduleInject(hostReq, row.name)) {
        if (!BASE_SERVICES.has(service) && !DEPLOYMENT_PROVIDERS.has(service)) {
          unknown.push(`${preset.config.id}/${row.id} (${row.name}) injects '${service}'`)
        }
      }
    }
  }
  assert.deepEqual(
    unknown,
    [],
    `preflight service tables are stale; measure whether the base bundle or the deployment owns these: ${unknown.join('; ')}`,
  )
})

test('a nested host checkout uses its own CLI and must actually provide workingDirectory', async () => {
  const hostRoot = join(TMP, 'nested-host')
  const cli = join(hostRoot, 'apps', 'cli')
  const modules = join(cli, 'node_modules', '@deepseek-ai')
  const base = join(modules, 'dsh-base')
  const tool = join(modules, 'dsh-tool-fs')
  mkdirSync(base, { recursive: true })
  mkdirSync(tool, { recursive: true })
  writeFileSync(join(cli, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh' }))
  writeFileSync(join(tool, 'index.js'), "exports.inject = ['workingDirectory']")
  const patch = join(base, 'cordis.patch.yml')
  const profile = writeFixture('profile-rc31.yml', PROFILE_WITH_TERMINAL)
  const options = { profile, bundle: guardedPresentBundle, hostRoot }
  assert.equal(hostRequire(hostRoot).resolve('@deepseek-ai/dsh-tool-fs'), join(tool, 'index.js'))
  for (const disabled of [true, false]) {
    writeFileSync(patch, '- insert:\n    - name: "@deepseek-ai/dsh-working-directory"\n      disabled: ' + disabled)
    const result = await runPreflight(options)
    assert.equal(result.verdict, disabled ? 'FAIL' : 'PASS', describe(result))
    assert.equal(result.missing.some(row => row.service === 'workingDirectory'), disabled)
  }
})

// Explicit real-host runs must use the selected CLI's evaluator and base layer.
if (testHostMode() === 'rc31') {
  test('rc31 accepts the shipped manifest and composes all three trial presets', async () => {
    const pin = selectedHostPin(REPO)
    const req = hostRequire(pin.tree)
    const boot = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-app-boot')).href)
    const manifest = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'))
    assert.equal(boot.getDshRuntimeVersion(), pin.version)
    assert.equal(boot.evaluatePluginCompatibility(manifest, {}), undefined)
    assert.ok(boot.evaluatePluginCompatibility(manifest, {}, '0.3.0-rc.2'))
    const profile = writeFixture('profile-real-rc31.yml', PROFILE_WITH_ALPHA6)
    const result = await runPreflight({ profile, bundle: REPO, hostRoot: pin.tree })
    assert.equal(result.verdict, 'PASS', describe(result))
    assert.equal(result.presets.length, 3)
    assert.ok(result.services.includes('workingDirectory'))
  })
}
