export { compilePolicy } from './compile.ts'
export type { Snapshot } from './compile.ts'
export { decide, launchRequirements } from './decide.ts'
export { canonicalPath, compilePaths, coversPath, matchPath } from './resources.ts'
export type { CompiledPathRule, PathRule, Verdict } from './resources.ts'
export type {
  Action, Backend, Binding, Capability, Context, Decision, Effect, LaunchRequirements, Match, Operation,
  PolicyInput, Refusal, Region, Result, Rules, RuntimeFiles, Subject, ToolKey, ToolPolicy,
} from './types.ts'

// Existing callers still consume authored locators before workspace resolution.
export {
  coversLocator, intersectAllowLocators, intersectPathRuleSets, keyCovers, laneCoversAllow,
  laneCoversAsk, laneCoversDeny, locatorsEquivalent, matchLocator, toLocatorKey, toPathRuleSet,
} from './locators.ts'
export type { LaneLocatorDisposition, LocatorKey, PathRuleSet } from './locators.ts'
export {
  checkWriteRequiresRead, laneWithinLane, locatorWithinRuleSet, WRITE_REQUIRES_READ_REFUSAL_CODES,
} from './locators.ts'
export type {
  WriteRequiresReadAccepted, WriteRequiresReadRefusalCode, WriteRequiresReadRefused, WriteRequiresReadResult,
} from './locators.ts'
