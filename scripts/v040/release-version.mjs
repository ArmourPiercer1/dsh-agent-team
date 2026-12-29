import assert from 'node:assert/strict'

export const originalTrial = '0.4.0-alpha.3'
export const repairTrial = '0.4.0-alpha.4'
export const retrialTrial = '0.4.0-alpha.5'
export const secondTrial = '0.4.0-alpha.6'
export const upgradeTrial = '0.4.0-alpha.7'
export const archiveTrial = '0.4.0-alpha.8'
export const skillsTrial = '0.4.0-alpha.9'
export const largeTrial = '0.4.0-alpha.10'
export const headlessTrial = '0.4.0-alpha.11'
export const trialVersion = '0.4.0-alpha.12'
export const formalVersion = '0.4.0'
export const devVersion = '0.4.0-alpha.0'

// Building the payload must precede signing it. Neither the cutover nor
// the tag is authorized by a build in progress.
export function releaseVersion({ team, guard, formal, trial, repair = false, retrial = false, second = false, upgrade = false, slim = false, skills = false, large = false, headless = false, external = false, tag, mainline = false }) {
  assert.equal(team, guard, 'product versions must match')
  assert.equal(typeof team, 'string')
  assert(!repair || trial, 'missing trial evidence')
  assert(!retrial || repair, 'missing repair evidence')
  assert(!second || retrial, 'missing retrial evidence')
  assert(!upgrade || second, 'missing second trial evidence')
  assert(!slim || upgrade, 'missing upgrade trial evidence')
  assert(!skills || slim, 'missing archive trial evidence')
  assert(!large || skills, 'missing skills trial evidence')
  assert(!headless || large, 'missing large trial evidence')
  assert(!external || headless, 'missing headless trial evidence')
  assert(!formal || external, 'missing latest trial evidence')
  if (team === devVersion) assert(!trial, 'cannot restore pre-release exports')
  else if (team === originalTrial) {
    assert(!trial || (!repair && !retrial && !second && !upgrade && !slim && !skills && !large && !headless && !external && !formal), 'cannot restore the trial checkout')
  } else if (team === repairTrial) assert(trial, 'missing original trial or already released')
  else if (team === retrialTrial) assert(trial && repair, 'missing original trial or already released')
  else if (team === secondTrial) assert(trial && repair && retrial, 'missing earlier trial evidence')
  else if (team === upgradeTrial) assert(trial && repair && retrial && second, 'missing earlier trial evidence')
  else if (team === archiveTrial) assert(trial && repair && retrial && second && upgrade, 'missing earlier trial evidence')
  else if (team === skillsTrial) assert(trial && repair && retrial && second && upgrade && slim, 'missing earlier trial evidence')
  else if (team === largeTrial) assert(trial && repair && retrial && second && upgrade && slim && skills, 'missing earlier trial evidence')
  else if (team === headlessTrial) assert(trial && repair && retrial && second && upgrade && slim && skills && large, 'missing earlier trial evidence')
  else if (team === trialVersion) assert(trial && repair && retrial && second && upgrade && slim && skills && large && headless, 'missing earlier trial evidence')
  else if (team === formalVersion) assert(trial && repair && retrial && second && upgrade && slim && skills && large && headless && external, 'missing trial evidence')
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
    if (team === formalVersion) assert(external && formal, 'missing release evidence')
    else if (team === trialVersion) assert(external && !formal, 'missing release evidence')
    else if (team === headlessTrial) assert(headless && !external && !formal, 'missing release evidence')
    else if (team === largeTrial) assert(large && !headless && !external && !formal, 'missing release evidence')
    else if (team === skillsTrial) assert(skills && !large && !headless && !external && !formal, 'missing release evidence')
    else if (team === archiveTrial) assert(slim && !skills && !large && !headless && !external && !formal, 'missing release evidence')
    else if (team === upgradeTrial) assert(upgrade && !slim && !skills && !large && !headless && !external && !formal, 'missing release evidence')
    else if (team === secondTrial) assert(second && !upgrade && !slim && !skills && !large && !headless && !external && !formal, 'missing release evidence')
    else if (team === retrialTrial) assert(retrial && !second && !upgrade && !slim && !skills && !large && !headless && !external && !formal, 'missing release evidence')
    else if (team === repairTrial) assert(repair && !retrial && !second && !upgrade && !slim && !skills && !large && !headless && !external && !formal, 'missing release evidence')
    else assert.fail('release tag requires a current release')
  }
  return team
}
