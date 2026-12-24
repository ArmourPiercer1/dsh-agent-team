import assert from 'node:assert/strict'
import test from 'node:test'
import { releaseVersion } from '../../../scripts/v040/release-version.mjs'

const DEV = '0.4.0-alpha.0'
const TRIAL = '0.4.0-alpha.3'
const PATCH = '0.4.0-alpha.4'
const RETRIAL = '0.4.0-alpha.5'
const SECOND = '0.4.0-alpha.6'
const UPGRADE = '0.4.0-alpha.7'
const NEXT = '0.4.0-alpha.8'
const FORMAL = '0.4.0'
const MAINTENANCE = ['0.4.1', '0.4.2']
const earlier = { trial: true, repair: true, retrial: true, second: true }
const upgraded = { ...earlier, upgrade: true }
const latest = { ...upgraded, slim: true }

const call = (team, guard, options = {}) =>
  releaseVersion({
    team,
    guard,
    trial: false,
    formal: false,
    mainline: false,
    ...options,
  })
const accepts = (label, team, options = {}) => assert.equal(call(team, team, options), team, label)
const rejects = (label, team, options = {}) =>
  assert.throws(() => call(team, team, options), undefined, label)

test('team and guard versions must agree in both directions', () => {
  for (const [team, guard, options] of [
    [DEV, TRIAL, {}],
    [TRIAL, DEV, {}],
    [TRIAL, FORMAL, { trial: true }],
    [FORMAL, MAINTENANCE[0], { ...latest, formal: true }],
  ]) {
    assert.throws(() => call(team, guard, options), undefined, `${team} != ${guard}`)
  }
})

test('0.4.0-alpha.0 is usable only as an unpublished development manifest', () => {
  accepts('normal development build and checks', DEV)
  for (const [label, options] of [
    ['matching development tag', { tag: `v${DEV}` }],
    ['first mainline switch', { mainline: true }],
    ['formal delivery without trial', { formal: true }],
    ['rollback after trial delivery', { trial: true }],
    ['rollback after formal delivery', { trial: true, ...latest, formal: true }],
  ])
    rejects(label, DEV, options)
})

test('0.4.0-alpha.3 remains buildable but cannot be retagged', () => {
  accepts('build and checks before delivery', TRIAL)
  for (const [label, options] of [
    ['matching trial tag before delivery', { tag: `v${TRIAL}` }],
    ['formal delivery without trial delivery', { formal: true }],
    ['mainline switch before delivery', { mainline: true }],
  ])
    rejects(label, TRIAL, options)

  accepts('build and checks after trial delivery', TRIAL, { trial: true })
  rejects('original tag on the new release line', TRIAL, { trial: true, tag: `v${TRIAL}` })
  for (const [label, options] of [
    ['formal tag on trial version', { trial: true, tag: `v${FORMAL}` }],
    ['different trial tag', { trial: true, tag: 'v0.4.0-alpha.2' }],
    ['mainline after trial delivery', { trial: true, mainline: true }],
  ])
    rejects(label, TRIAL, options)
})

test('the repair and retrial versions require their own deliveries and cannot reuse earlier proof', () => {
  rejects('repair build before first trial', PATCH)
  accepts('prepare the repair', PATCH, { trial: true })
  rejects('repair tag before repair delivery', PATCH, { trial: true, tag: `v${PATCH}` })
  accepts('verified repair', PATCH, { trial: true, repair: true, tag: `v${PATCH}` })
  rejects('repair tag after next trial delivery', PATCH, { trial: true, repair: true, retrial: true, second: true, tag: `v${PATCH}` })
  rejects('cannot switch back to repair', TRIAL, { trial: true, repair: true })

  rejects('retrial build before repair delivery', RETRIAL, { trial: true })
  accepts('prepare the retrial', RETRIAL, { trial: true, repair: true })
  rejects('retrial tag before retrial delivery', RETRIAL, { trial: true, repair: true, tag: `v${RETRIAL}` })
  accepts('verified retrial', RETRIAL, { trial: true, repair: true, retrial: true, tag: `v${RETRIAL}` })
  rejects('retrial tag after next trial delivery', RETRIAL, { trial: true, repair: true, retrial: true, second: true, tag: `v${RETRIAL}` })
  rejects('wrong retrial tag', RETRIAL, { trial: true, repair: true, retrial: true, tag: `v${PATCH}` })
  rejects('retrial cutover', RETRIAL, { trial: true, repair: true, retrial: true, mainline: true })
})

test('the alpha.6 trial needs its own delivery and preserves the earlier trial tags', () => {
  rejects('build before earlier deliveries', SECOND, { trial: true, repair: true })
  accepts('prepare the alpha.6 trial', SECOND, { trial: true, repair: true, retrial: true })
  rejects('alpha.6 tag before its own delivery', SECOND, { trial: true, repair: true, retrial: true, tag: `v${SECOND}` })
  rejects('reusing the alpha.5 tag', SECOND, { trial: true, repair: true, retrial: true, tag: `v${RETRIAL}` })
  accepts('verified alpha.6 trial', SECOND, { ...earlier, tag: `v${SECOND}` })
  rejects('wrong alpha.6 tag', SECOND, { ...earlier, tag: `v${TRIAL}` })
  rejects('alpha.6 cutover', SECOND, { ...earlier, mainline: true })
})

test('the alpha.7 trial needs its own delivery and is not retaggable after alpha.8', () => {
  rejects('build before the alpha.6 delivery', UPGRADE, { trial: true, repair: true, retrial: true })
  accepts('prepare the alpha.7 trial', UPGRADE, earlier)
  rejects('alpha.7 tag before its own delivery', UPGRADE, { ...earlier, tag: `v${UPGRADE}` })
  rejects('reusing the alpha.6 tag before alpha.7 delivery', UPGRADE, { ...earlier, tag: `v${SECOND}` })
  accepts('verified alpha.7 trial', UPGRADE, { ...upgraded, tag: `v${UPGRADE}` })
  rejects('alpha.6 tag after alpha.7 delivery', SECOND, { ...upgraded, tag: `v${SECOND}` })
  rejects('reusing the alpha.5 tag', UPGRADE, { ...upgraded, tag: `v${RETRIAL}` })
  rejects('wrong alpha.7 tag', UPGRADE, { ...upgraded, tag: `v${SECOND}` })
  rejects('alpha.7 cutover', UPGRADE, { ...upgraded, mainline: true })
  rejects('alpha.7 tag after alpha.8 delivery', UPGRADE, { ...latest, tag: `v${UPGRADE}` })
})

test('the alpha.8 trial needs its own delivery and refuses the superseded alpha.7 tag', () => {
  rejects('build before the alpha.7 delivery', NEXT, earlier)
  accepts('prepare the alpha.8 trial', NEXT, upgraded)
  rejects('alpha.8 tag before its own delivery', NEXT, { ...upgraded, tag: `v${NEXT}` })
  rejects('reusing the alpha.7 tag before alpha.8 delivery', NEXT, { ...upgraded, tag: `v${UPGRADE}` })
  accepts('verified alpha.8 trial', NEXT, { ...latest, tag: `v${NEXT}` })
  rejects('reusing the alpha.6 tag', NEXT, { ...latest, tag: `v${SECOND}` })
  rejects('wrong alpha.8 tag', NEXT, { ...latest, tag: `v${UPGRADE}` })
  rejects('alpha.8 cutover', NEXT, { ...latest, mainline: true })
})

test('0.4.0 requires all trials and gates release actions on formal delivery', () => {
  for (const [label, options] of [
    ['build without trial delivery', {}],
    ['build without alpha.6 delivery', { trial: true, repair: true, retrial: true }],
    ['build without alpha.7 delivery', earlier],
    ['build without alpha.8 delivery', upgraded],
    ['formal record without trial record', { formal: true }],
    ['formal tag without trial delivery', { formal: true, tag: `v${FORMAL}` }],
  ])
    rejects(label, FORMAL, options)

  accepts('build and checks after alpha.8 delivery', FORMAL, latest)
  for (const [label, options] of [
    ['formal tag before formal delivery', { ...latest, tag: `v${FORMAL}` }],
    ['mainline before formal delivery', { ...latest, mainline: true }],
    ['trial tag on formal version', { ...latest, tag: `v${TRIAL}` }],
  ])
    rejects(label, FORMAL, options)

  for (const [label, options] of [
    ['build, checks and formal acceptance', { ...latest, formal: true }],
    ['formal tag', { ...latest, formal: true, tag: `v${FORMAL}` }],
    ['first mainline switch', { ...latest, formal: true, mainline: true }],
    ['formal tag and mainline switch together', { ...latest, formal: true, tag: `v${FORMAL}`, mainline: true }],
  ])
    accepts(label, FORMAL, options)
  rejects('mismatched formal tag', FORMAL, { ...latest, formal: true, tag: `v${TRIAL}` })
  rejects('formal without the alpha.8 delivery', FORMAL, { ...upgraded, formal: true })
})

test('0.4.1 and later maintenance versions allow only normal development checks', () => {
  for (const team of MAINTENANCE) {
    rejects(`${team} before a formal release`, team)
    accepts(`${team} development checks after v0.4.0 delivery`, team, { ...latest, formal: true })
    for (const [label, options] of [
      ['reusing v0.4.0 tag after delivery', { ...latest, formal: true, tag: `v${FORMAL}` }],
      ['tagging the maintenance version', { ...latest, formal: true, tag: `v${team}` }],
      ['first mainline switch after delivery', { ...latest, formal: true, mainline: true }],
      ['formal record without trial record', { formal: true }],
      ['formal without alpha.6 trial', { trial: true, repair: true, retrial: true, formal: true }],
      ['formal without alpha.7 trial', { ...earlier, formal: true }],
      ['formal without alpha.8 trial', { ...upgraded, formal: true }],
    ])
      rejects(`${team}: ${label}`, team, options)
  }
})

test('an early release cannot be recast as a later maintenance version', () => {
  for (const v of ['0.4.0-alpha.2', '0.3.9', '0.4.01', '', '0.4.1+', '0.4']) {
    rejects('invalid maintenance version ' + v, v, earlier)
  }
})
