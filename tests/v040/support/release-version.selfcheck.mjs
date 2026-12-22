import assert from 'node:assert/strict'
import test from 'node:test'
import { releaseVersion } from '../../../scripts/v040/release-version.mjs'

const DEV = '0.4.0-alpha.0'
const TRIAL = '0.4.0-alpha.3'
const PATCH = '0.4.0-alpha.4'
const NEXT = '0.4.0-alpha.5'
const FORMAL = '0.4.0'
const MAINTENANCE = ['0.4.1', '0.4.2']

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
    [FORMAL, MAINTENANCE[0], { trial: true }],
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
    ['rollback after formal delivery', { trial: true, formal: true }],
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

test('the next trial requires its own delivery and cannot reuse the original approval', () => {
  rejects('build before first trial', PATCH)
  accepts('prepare the repair', PATCH, { trial: true })
  rejects('original trial evidence only', PATCH, { trial: true, tag: `v${PATCH}` })
  rejects('cannot switch back', TRIAL, { trial: true, repair: true })
  rejects('cannot skip the repair', FORMAL, { trial: true })
  accepts('verified repair', PATCH, { trial: true, repair: true, tag: `v${PATCH}` })
  rejects('wrong tag', PATCH, { trial: true, repair: true, tag: `v${TRIAL}` })
  rejects('no cutover', PATCH, { trial: true, repair: true, mainline: true })
  accepts('build after the repair delivery', PATCH, { trial: true, repair: true })
  rejects('old repair tag after the next trial', PATCH, { trial: true, repair: true, retrial: true, tag: `v${PATCH}` })
  rejects('next trial before repair delivery', NEXT, { trial: true })
  accepts('prepare the next trial', NEXT, { trial: true, repair: true })
  rejects('next trial before its own delivery', NEXT, { trial: true, repair: true, tag: `v${NEXT}` })
  rejects('reusing the repair tag on the next trial', NEXT, { trial: true, repair: true, tag: `v${PATCH}` })
  accepts('verified next trial', NEXT, { trial: true, repair: true, retrial: true, tag: `v${NEXT}` })
  rejects('wrong next tag', NEXT, { trial: true, repair: true, retrial: true, tag: `v${TRIAL}` })
  rejects('next trial cutover', NEXT, { trial: true, repair: true, retrial: true, mainline: true })
})

test('0.4.0 requires trial delivery and gates release actions on formal delivery', () => {
  for (const [label, options] of [
    ['build without trial delivery', {}],
    ['formal record without trial record', { formal: true }],
    ['formal tag without trial delivery', { formal: true, tag: `v${FORMAL}` }],
  ])
    rejects(label, FORMAL, options)

  accepts('build and checks after trial delivery', FORMAL, { trial: true, repair: true, retrial: true })
  for (const [label, options] of [
    ['formal tag before formal delivery', { trial: true, repair: true, retrial: true, tag: `v${FORMAL}` }],
    ['mainline before formal delivery', { trial: true, repair: true, retrial: true, mainline: true }],
    ['trial tag on formal version', { trial: true, repair: true, retrial: true, tag: `v${TRIAL}` }],
  ])
    rejects(label, FORMAL, options)

  for (const [label, options] of [
    ['build, checks and formal acceptance', { trial: true, repair: true, retrial: true, formal: true }],
    ['formal tag', { trial: true, repair: true, retrial: true, formal: true, tag: `v${FORMAL}` }],
    ['first mainline switch', { trial: true, repair: true, retrial: true, formal: true, mainline: true }],
    [
      'formal tag and mainline switch together',
      { trial: true, repair: true, retrial: true, formal: true, tag: `v${FORMAL}`, mainline: true },
    ],
  ])
    accepts(label, FORMAL, options)
  rejects('mismatched formal tag', FORMAL, { trial: true, repair: true, retrial: true, formal: true, tag: `v${TRIAL}` })
})

test('0.4.1 and later maintenance versions allow only normal development checks', () => {
  for (const team of MAINTENANCE) {
    rejects(`${team} before a formal release`, team)
    accepts(`${team} development checks after v0.4.0 delivery`, team, { trial: true, repair: true, retrial: true, formal: true })
    for (const [label, options] of [
      ['reusing v0.4.0 tag after delivery', { trial: true, repair: true, retrial: true, formal: true, tag: `v${FORMAL}` }],
      ['tagging the maintenance version', { trial: true, repair: true, retrial: true, formal: true, tag: `v${team}` }],
      ['first mainline switch after delivery', { trial: true, repair: true, retrial: true, formal: true, mainline: true }],
      ['formal record without trial record', { formal: true }],
    ])
      rejects(`${team}: ${label}`, team, options)
  }
})

test('an early release cannot be recast as a later maintenance version', () => {
  for (const v of ['0.4.0-alpha.2', '0.3.9', '0.4.01', '', '0.4.1+', '0.4']) {
    rejects('invalid maintenance version ' + v, v, { trial: true, repair: true, retrial: true, formal: true })
  }
})
