import assert from 'node:assert/strict'

export const trialVersion = '0.4.0-alpha.3'
export const formalVersion = '0.4.0'
export const devVersion = '0.4.0-alpha.0'

// Building the payload must precede signing it. Neither the cutover nor
// the tag is authorized by a build in progress.
export function releaseVersion({ team, guard, formal, trial, tag, mainline = false }) {
  assert.equal(team, guard, 'product versions must match')
  assert.equal(typeof team, 'string')
  assert(!formal || trial, 'missing trial evidence')
  if (team === devVersion) assert(!trial, 'cannot restore pre-release exports')
  else if (team === trialVersion) assert(!formal, 'cannot restore the trial checkout')
  else if (team === formalVersion) assert(trial, 'missing trial evidence')
  else {
    assert(formal, 'unexpected first Git release')
    assert.match(
      team,
      /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}(?:-[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/,
      'unexpected maintenance version',
    )
    const [major, minor, patch] = team.split('-')[0].split('.').map(Number)
    assert(major > 0 || minor > 4 || (minor === 4 && patch > 0), 'unexpected maintenance version')
  }
  if (mainline) assert(formal && team === formalVersion, 'cutover requires the signed formal release')
  if (tag !== undefined) {
    assert.equal(tag, 'v' + team, 'tag differs from release manifests')
    assert(team === formalVersion ? formal : team === trialVersion && trial, 'missing release evidence')
  }
  return team
}
