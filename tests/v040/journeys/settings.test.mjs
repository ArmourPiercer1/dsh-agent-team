/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"settings","evidence":["test:pass"],"tests":[
  ["v040-settings-unknown-conflict-nested","Team settings reject unknown, conflicting, and nested options without echoing private values","Misspelled keys, conflicting config and home aliases, invalid startSurface values, and nested home configuration fail with generic configuration errors"],
  ["v040-settings-entry-parity","Home and config entry points share canonical validation and reject malformed values identically","Direct, home-alias, and nested-config entry points produce the same coded refusal for malformed homes and accept the same canonical home"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { newHome } from '../support/home.mjs'
import { defineTeamConfig, parseTeamStartOptions } from '../../../packages/runtime/src/composition/config.ts'

function refused(run, marker) {
  let caught
  try {
    run()
  } catch (error) {
    caught = error
  }
  assert.ok(caught instanceof Error)
  assert.equal(caught.code, 'TEAM_CONFIG_INVALID')
  assert.equal(caught.phase, 'config')
  assert.equal(caught.message.includes(marker), false)
  return caught
}

test('Team settings reject unknown, conflicting, and nested options without echoing private values', async () => {
  const home = await newHome('settings-options')
  const marker = 'privateMarker'
  assert.deepEqual(defineTeamConfig({ home }), { home })
  assert.ok(Object.isFrozen(defineTeamConfig({ home })))

  refused(() => defineTeamConfig({ home, [marker]: marker }), marker)
  refused(() => defineTeamConfig({ home, [Symbol(marker)]: marker }), marker)
  refused(() => parseTeamStartOptions({ home, [marker]: marker }), marker)
  refused(() => parseTeamStartOptions({ home, config: { home: marker } }), marker)
  refused(() => defineTeamConfig({ home, config: { home: marker } }), marker)
  refused(() => parseTeamStartOptions({ home, startSurface: marker }), marker)
  refused(() => defineTeamConfig({ home: { value: marker } }), marker)
  refused(() => defineTeamConfig({ home: [marker] }), marker)

  const nestedConfig = { home, typo: marker }
  refused(() => defineTeamConfig(parseTeamStartOptions({ config: nestedConfig }).value), marker)
  const surface = () => {}
  assert.equal(parseTeamStartOptions({ home, startSurface: surface }).surface, surface)
})

test('Home and config entry points share canonical validation and reject malformed values identically', async () => {
  const home = await newHome('settings-entry')
  const marker = 'privateMarker'
  const invalidHomes = ['', `relative/${marker}`, null, { path: marker }, [marker]]

  for (const value of invalidHomes) {
    const direct = refused(() => defineTeamConfig({ home: value }), marker)
    const viaHome = refused(() => defineTeamConfig(parseTeamStartOptions({ home: value }).value), marker)
    const viaConfig = refused(
      () => defineTeamConfig(parseTeamStartOptions({ config: { home: value } }).value),
      marker,
    )
    for (const result of [viaHome, viaConfig]) {
      assert.equal(result.code, direct.code)
      assert.equal(result.phase, direct.phase)
      assert.equal(result.message, direct.message)
    }
  }

  const direct = parseTeamStartOptions({ config: { home } })
  const alias = parseTeamStartOptions({ home })
  assert.equal(direct.explicit, true)
  assert.equal(alias.explicit, true)
  assert.deepEqual(defineTeamConfig(direct.value), { home })
  assert.deepEqual(defineTeamConfig(alias.value), { home })
})
