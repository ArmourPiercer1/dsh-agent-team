/**
 * Alpha.5 PRODUCT ASSEMBLY — the product-visible declaration that gives a
 * Member its compiled realm.
 *
 * THE GAP THIS CLOSES (external Alpha.5 review, 2026-11-05): the confined
 * Member realm (`installMemberIoProviders` / `mountA5sfRealm` /
 * `installToolBindingRealm`) was exercised by EVIDENCE ROWS and test presets,
 * but a product-configured Member never got it. The only enablement the
 * product row understood was `config.a5sfEvidencePath` (an evidence SINK) plus
 * a `teamA5sfRealm` service that no product code provided, so a World composed
 * from the acceptance preset alone gave no agent a confined face. This module
 * is the missing product half: a DECLARATION in the product row config that a
 * Member's configuration declares a Member ceiling and/or ToolBindings, and
 * the SAME seams the evidence row uses are driven from it.
 *
 * WHAT IS A DECLARATION, AND WHAT IS NOT.
 *   - It is authored in the CLOSED v4 vocabulary already in the product:
 *     `memberIoCeilings[].io` (the Member ceiling) and a `toolBindings[]`
 *     entry's `io` + `execution` block (the ToolRestriction). No new grammar,
 *     no new lane shape, no second validator: the declaration is turned into a
 *     v4 Blueprint SOURCE and parsed by the ONE shipped parser
 *     (`parseBlueprintV4`), then compiled by the ONE shipped compiler
 *     (`compileMemberPolicy` / `projectToolIoRestriction` /
 *     `compileEffectiveIo`).
 *   - It is NOT an approval authority and NOT a grant. `authority` is the
 *     composition's REFERENCE to the Alpha.4 effective authority already
 *     computed by the ONE approval authority (ControlService): this module
 *     never evaluates an approval, never mints a case and never widens a lane.
 *     `approvedOnce` is passed as `false` at binding compile time — approval is
 *     irrelevant to a hard ceiling.
 *   - It is NOT a hidden switch. A Member is managed iff its TEMPLATE has a
 *     declaration here; a template without one answers `undefined` from
 *     `compiledFor` and the product row mounts nothing (byte-identical legacy
 *     path — no provider mount, no fact, no tool-plane change).
 *
 * FAIL CLOSED — the faces this realm does NOT own refuse at composition time
 * with the SAME `TeamServiceInstallError` idiom the seams already use:
 *   - a ToolBinding whose `execution.executionBoundary` is
 *     `confined-subprocess` asks for a binding-scoped PROCESS face; the
 *     binding realm owns `fs` only (measured `UNSUPPORTED` by the search live
 *     round) -> `SUBPROCESS_UNCONFINED_REALM` (BL-17's code, reused verbatim);
 *   - `delegated-remote` asks for a remote face this realm does not own ->
 *     `NETWORK_UNCONFINED_REALM`;
 *   - a ceiling or restriction that NARROWS the network axis (`deny`) cannot be
 *     enforced because no web face is installed on the realm -> the same
 *     `NETWORK_UNCONFINED_REALM`; `network: restricted` is refused by the
 *     compiler (`IO_POLICY_UNSUPPORTED`) and surfaces as
 *     `MEMBER_POLICY_UNAVAILABLE` with the compiler's own code in the detail;
 *   - a malformed/ambiguous declaration -> `REALM_DECLARATION_INVALID`;
 *   - a ToolBinding authorization outside the closed v4 vocabulary, or an
 *     `authorization: deny` the realm cannot honour -> `REALM_DECLARATION_INVALID`
 *     (B3: `deny` is refused, never mounted as decoration, because dropping the
 *     binding would leave the tool on the wider base/ceiling surface);
 *   - a declared ceiling that exceeds the row's OWN bound blueprint ->
 *     `REALM_DECLARATION_EXCEEDS_BLUEPRINT` (B2: a row-config edit may not widen
 *     the ceiling without a new blueprint/authority revision).
 * A declaration that cannot be expressed is REFUSED, never silently mounted
 * as a narrower answer.
 *
 * ONE COMPUTATION, DECLARED IS THE EXCEPTION (policy-source fix, 2026-11-05).
 *   The external review's remaining finding was that `a5sfMemberPolicies` let a
 *   row-config author write permission facts that should be DERIVED, and the
 *   blueprint anchor was OPTIONAL — so a product row could assemble a Member
 *   ceiling no blueprint ever saw. Now:
 *     - DERIVATION IS THE PRODUCT PATH. {@link deriveProductRealmDeclaration} /
 *       {@link deriveProductRealmPlan} read the resolved `memberIoCeilings`
 *       family out of the row's own `config.blueprintSource` and produce the
 *       SAME declaration shape; a row may set `a5sfMemberAuthority`
 *       ({@link A5SF_MEMBER_AUTHORITY_KEY}) and carry NO `a5sfMemberPolicies`
 *       at all.
 *     - DECLARATION IS THE EXCEPTION. `config.blueprintSource` is now REQUIRED
 *       whenever `a5sfMemberPolicies` is present; it must parse, resolve to the
 *       declared team AND revision, and declare a ceiling for every declared
 *       template. Otherwise assembly refuses `MEMBER_POLICY_WITHOUT_BLUEPRINT`.
 *     - THE DECLARED CEILINGS ARE CHECKED AGAINST THE DERIVED ONES (not against
 *       a re-implementation): the reconciliation feeds the bound blueprint
 *       through the SAME `deriveProductRealmDeclaration`, then requires every
 *       declared lane to be inside the derived lane. Wider ⇒
 *       `REALM_DECLARATION_EXCEEDS_BLUEPRINT`; strictly narrower is accepted as
 *       an explicitly typed residual (`declaration-narrows-bound-blueprint`),
 *       never as a silent second truth.
 *   `instanceGeneration` is still a caller-supplied number (no TeamDomain row is
 *   read at assembly), so every plan carries the typed residual
 *   `instance-generation-declared-not-bound` instead of pretending it is bound.
 *
 * WHAT IS DELIBERATELY NOT REACHABLE FROM PRODUCT CONFIG (stated, not faked):
 * the confined `subprocess` face needs a `ConfinedProcessProvider` built by
 * the composition that owns the P1-07 launcher pin. Product CONFIG cannot name
 * a launcher/binary assembly, so the product declaration cannot request a
 * process face — that half stays evidence-only until a product composition
 * ships the provider. `REALM_DECLARATION_INVALID`/`SUBPROCESS_UNCONFINED_REALM`
 * name the absence instead of pretending.
 *
 * @module @dsh-agent-team/runtime/team-services/product-assembly
 */

import {
  BLUEPRINT_V4_AUTHORIZATIONS,
  parseBlueprint,
  parseBlueprintV4,
  type TeamBlueprintV4,
  type TeamBlueprintV4Core,
  type V4Authorization,
  type V4MemberIoCeilingAuthoring,
  type V4ToolBindingAuthoring,
} from '../../../domain/blueprint/src/index.js'
import {
  compileEffectiveIo,
  compileMemberPolicy,
  laneWithinLane,
  matchLocator,
  projectToolIoRestriction,
  toPathRuleSet,
} from '../../member-io-policy/src/index.js'
import type {
  EffectiveIoPolicy,
  MemberPolicy,
  ToolIoRestriction,
  TrustedMemberIdentity,
} from '../../member-io-policy/src/types.js'
import type { A5sfRealmBinding, A5sfRealmMember } from './mount.js'
import { TeamServiceInstallError } from './types.js'

/**
 * The row-config key that carries the product declaration.
 *
 * KEPT IN THIS MODULE (not only in the plain-JS row) so the product type
 * surface, the parser and the tests all name the SAME token: a key that only
 * lived in an `.mjs` row would be re-typed by every reader.
 */
export const A5SF_MEMBER_POLICIES_KEY = 'a5sfMemberPolicies'

/** The declaration schema token, versioned like every other seam in this lane. */
export const A5SF_PRODUCT_REALM_SCHEMA = 'a5sf-product-member-policies/1' as const

/**
 * The row-config key that carries the authority REFERENCE for the DERIVED
 * product path (policy-source fix, 2026-11-05).
 *
 * A row may carry this key and NO `a5sfMemberPolicies`: the Member ceilings are
 * then derived from `config.blueprintSource`'s `memberIoCeilings` family and
 * this key supplies only the Alpha.4 authority reference the compiler consumes
 * verbatim. Shape: `{ revision: <non-blank string>, admitted: <boolean> }`.
 *
 * It is NOT a permission fact: it cannot widen, narrow or replace a derived
 * ceiling. Supplying it together with `a5sfMemberPolicies` is allowed (the
 * declaration is then checked against the derived policy and its own authority
 * reference must agree with this one).
 */
export const A5SF_MEMBER_AUTHORITY_KEY = 'a5sfMemberAuthority'

/**
 * The NEUTRAL enablement key of the governed Member realm (2026-11-11,
 * owner-ruled governed preset).
 *
 * WHAT IT IS: a boolean marker that says "the COMPOSITION'S `teamA5sfRealm`
 * provider is this row's compiled-realm source; the row config compiles
 * nothing". It carries NO policy, NO blueprint path, NO authority reference and
 * NO machine path, so the machine-agnostic shipped layer can carry it — and it
 * cannot fork the compiler: the row has no `memberPolicies` to fork WITH.
 *
 * WHY IT EXISTS (measured, `a5sf-face-decl-impact` §6.3): before this key the
 * only enablement that did not set `config.memberPolicies` was
 * `a5sfEvidencePath` — an evidence FILE PATH, which the shipped layer's own
 * header forbids. `a5sfMemberPolicies` and `a5sfMemberAuthority` both set
 * `memberPolicies`, and a row carrying a declaration AND a provided
 * `teamA5sfRealm` service is the "two compiled-realm sources" fork the mount
 * refuses. This key is the third, non-forking option.
 *
 * WHAT IT IS NOT: it is not a permission grant and not an authority reference.
 * The provider behind it is responsible for compiling from the REAL Team facts
 * (bound blueprint + Alpha.4 authority + the actual Member identity/generation)
 * through the ONE product compiler; this module never sees those values. A row
 * that sets this key and combines it with `a5sfMemberPolicies` or
 * `a5sfMemberAuthority` is refused as the same two-source fork, because the row
 * would then compile a plan the provider also claims.
 *
 * The key is `true` or absent. `false` is refused rather than read as "absent",
 * so a half-written opt-out can never look like a clean default.
 */
export const A5SF_GOVERNED_REALM_KEY = 'a5sfGovernedRealm'

/**
 * The residual facts an assembly plan states about what it could NOT bind
 * (policy-source fix, 2026-11-05).
 *
 * A plan that silently carried a field it did not reconcile would "look bound".
 * These tokens say which parts are declared/caller-supplied instead:
 *   - `instance-generation-declared-not-bound`: the generation on every Member
 *     comes from config/caller, never from a live MemberInstance row (no
 *     TeamDomain is read at assembly time).
 *   - `declaration-narrows-bound-blueprint`: the explicit declaration is
 *     STRICTLY narrower than the blueprint-derived ceiling on at least one
 *     axis. Allowed (narrowing cannot widen authority) but named, so a
 *     declaration can never pass as "the blueprint" without saying so.
 *   - `blueprint-tool-bindings-not-member-scoped`: the bound blueprint declares
 *     a Team-scoped `toolBindings` family, which v4 gives NO MemberTemplate
 *     association; the derived declaration therefore derives CEILINGS only and
 *     does not invent a per-Member binding. A composition that needs per-Member
 *     tool-binding realms still declares `a5sfMemberPolicies` (then reconciled).
 */
export const A5SF_PRODUCT_ASSEMBLY_RESIDUALS = [
  'instance-generation-declared-not-bound',
  'declaration-narrows-bound-blueprint',
  'blueprint-tool-bindings-not-member-scoped',
] as const

export type A5sfProductAssemblyResidual = (typeof A5SF_PRODUCT_ASSEMBLY_RESIDUALS)[number]

/** Which input produced the plan: the declared EXCEPTION or the derived path. */
export type A5sfProductRealmSource = 'declared' | 'derived'

/**
 * ONE product-declared Member template.
 *
 * `ceiling` is the EXACT v4 `memberIoCeilings[].io` block (read/write/network
 * lanes, same closed shape) and `toolRestrictions` entries are the EXACT v4
 * `toolBindings[]` entry shape. Nothing here is a Team-Team-local dialect.
 */
export interface A5sfProductMemberDeclaration {
  /** The template this declaration manages (the MemberInstance's template). */
  readonly templateId: string
  /**
   * The instance generation this ceiling is compiled for.
   *
   * DECLARED-NOT-BOUND (B5): it is a row-config number, not a generation read
   * from the live MemberInstance row, so `MEMBER_GENERATION_STALE` can only
   * compare it with what the caller passes — never with the host's truth.
   */
  readonly instanceGeneration: number
  /** The Member ceiling, in the v4 `memberIoCeilings[].io` shape. */
  readonly ceiling: V4MemberIoCeilingAuthoring['io']
  /**
   * Zero or more per-tool restrictions (the RIGHT factor of the invariant),
   * in the v4 `toolBindings[]` entry shape — INCLUDING `execution`, whose
   * `executionBoundary` tells this assembler which face must serve the tool.
   */
  readonly toolRestrictions?: readonly V4ToolBindingAuthoring[]
}

/**
 * The product declaration a composition puts in the Team row config:
 *
 * ```yaml
 * a5sfMemberPolicies:
 *   schema: a5sf-product-member-policies/1
 *   teamId: team.a5sf.product
 *   blueprintRevision: '1'
 *   authority: { revision: 'a4:42', admitted: true }
 *   members:
 *     - templateId: worker
 *       instanceGeneration: 1
 *       ceiling:
 *         read:  { mode: restricted, allow: ['/work'], ask: [], deny: [] }
 *         write: { mode: restricted, allow: ['/work'], ask: [], deny: [] }
 *         network: { mode: allow }
 *       toolRestrictions:
 *         - owner: dsh.fs
 *           name: read
 *           authorization: ask
 *           io:
 *             read:  { mode: restricted, allow: ['/work/docs'], ask: [], deny: [] }
 *             write: { mode: all, deny: [] }
 *             network: { mode: allow }
 *           execution: { implementationOrigin: dsh-native, executionBoundary: trusted-host }
 * ```
 *
 * A template absent from `members` is UNMANAGED: no realm, no facts, no tool
 * surface change.
 */
export interface A5sfProductRealmDeclaration {
  readonly schema: typeof A5SF_PRODUCT_REALM_SCHEMA
  /**
   * The Team this declaration manages.
   *
   * RECONCILED, NOT MERELY DECLARED (policy-source fix, 2026-11-05): the
   * declaration may only exist when `config.blueprintSource` resolves to the
   * SAME `blueprintId`, so a wrong team id is now a typed refusal
   * (`MEMBER_POLICY_WITHOUT_BLUEPRINT`) instead of an unchecked claim.
   */
  readonly teamId: string
  /**
   * The bound blueprint's human revision.
   *
   * RECONCILED (policy-source fix, 2026-11-05): this string must equal the
   * resolved blueprint's `revision`; a mismatch means the declaration is not a
   * statement ABOUT that blueprint and assembly refuses
   * `MEMBER_POLICY_WITHOUT_BLUEPRINT`. The derived path sets it from the
   * blueprint itself, so a product config omitting `a5sfMemberPolicies` cannot
   * get this wrong.
   */
  readonly blueprintRevision: string
  /**
   * The composition's REFERENCE to the Alpha.4 effective authority. Consumed
   * verbatim as the compiler's `effectiveAuthority`; this module never
   * evaluates an approval and cannot widen a ceiling from it.
   */
  readonly authority: Readonly<{
    readonly revision: string
    readonly admitted: boolean
  }>
  readonly members: readonly A5sfProductMemberDeclaration[]
}

/**
 * Parse context: the row's bound blueprint, which is now REQUIRED.
 *
 * WHY IT IS REQUIRED (policy-source fix, 2026-11-05): the declaration embeds a
 * ceiling family, and `config.blueprintSource` is the Team's authority-bearing
 * blueprint. When the anchor was OPTIONAL, a product row could assemble a
 * Member ceiling no blueprint ever saw — two independently editable statements
 * of the same truth. The declaration is now the EXCEPTION path: it may only
 * narrow the ceiling the blueprint declares, so assembly refuses
 * `MEMBER_POLICY_WITHOUT_BLUEPRINT` when the source is absent, blank,
 * unparseable, a different team, a different revision, or declares no
 * `memberIoCeilings` family.
 *
 * The declared ceilings are reconciled against the SAME derived declaration the
 * derived path produces ({@link deriveProductRealmDeclaration}) — one
 * computation, not two. Wider ⇒ `REALM_DECLARATION_EXCEEDS_BLUEPRINT`;
 * strictly narrower is accepted and named as a residual.
 */
export interface A5sfProductRealmParseContext {
  /**
   * The row's `config.blueprintSource` (a non-blank string; required unless
   * `boundBlueprint` supplies the ALREADY-RESOLVED blueprint).
   */
  readonly blueprintSource?: string
  /**
   * The Team's ALREADY-RESOLVED bound blueprint (2026-11-11, governed preset).
   *
   * WHY: a booted Host resolves the Team's bound blueprint through the BP-F
   * three-case resolver (`resolveBoundBlueprint(teamRootSessionId)`), which is
   * the ONE authority-bearing read (a bound ref resolves through the live
   * authority and never the row anchor). Re-parsing `config.blueprintSource`
   * would be a SECOND resolution of the same fact and could disagree with the
   * blueprint the Team is actually bound to. Supplying the resolved object here
   * keeps resolution single-source while the VALIDATION and COMPILATION below
   * stay the same ONE parser/compiler — this is not a second path, it is the
   * same path with its input handed in.
   *
   * A caller that supplies neither refuses `MEMBER_POLICY_WITHOUT_BLUEPRINT`
   * exactly as before.
   */
  readonly boundBlueprint?: ReturnType<typeof parseBlueprint>
  /**
   * PD-30 — which OPTIONAL service faces this composition will install for the
   * Member. TODAY ONLY `web` exists, and it is the premise of the network-
   * narrowing refusal below: a narrowed `network` lane is refused because "this
   * realm installs no web face". A composition that DOES own a web transport
   * (the shipped `a5sf-web-transport` row) says so here, and the SAME canonical
   * lane is then accepted — nothing about the lane algebra changes, only the
   * fact about which face will enforce it. Absent = the pre-PD-30 refusal,
   * byte-for-byte.
   */
  readonly availableFaces?: Readonly<{ readonly web?: boolean }>
  /**
   * Provenance marker, INTERNAL to the assembly: `derived` is set only by
   * {@link deriveProductRealmPlan}. It changes no permission fact — the same
   * parser, validator and reconciliation run either way.
   */
  readonly source?: A5sfProductRealmSource
}

/** One managed template, already validated and projected by the ONE lane. */
export interface A5sfProductManagedMember {
  readonly templateId: string
  readonly instanceGeneration: number
  /** Already projected by `projectToolIoRestriction` (never re-derived here). */
  readonly restrictions: readonly ToolIoRestriction[]
}

/**
 * The VALIDATED composition plan: a real v4 blueprint (ceiling family included)
 * plus the projected restrictions. Produced once by
 * {@link parseProductRealmDeclaration} at row-assembly time, so a malformed or
 * unexpressible declaration refuses BEFORE any Member is set up.
 */
export interface A5sfProductRealmPlan {
  readonly schema: typeof A5SF_PRODUCT_REALM_SCHEMA
  readonly teamId: string
  readonly authority: Readonly<{ readonly revision: string; readonly admitted: boolean }>
  readonly blueprint: TeamBlueprintV4
  readonly members: readonly A5sfProductManagedMember[]
  /**
   * What produced this plan and what it could NOT bind. Always present, so a
   * caller can never mistake a caller-supplied generation (or a narrowing
   * declaration) for a fact read from the live Team.
   */
  readonly provenance: Readonly<{
    readonly source: A5sfProductRealmSource
    readonly residuals: readonly A5sfProductAssemblyResidual[]
  }>
}

/**
 * Input of the DERIVED product path: the resolved blueprint + the authority
 * reference, plus the caller-supplied instance generations (there is no
 * TeamDomain read at assembly time).
 */
export interface A5sfDerivedRealmInput {
  /** The row's own `config.blueprintSource` (the authority-bearing blueprint). */
  readonly blueprintSource: string
  /** The Alpha.4 authority reference, consumed verbatim (never evaluated here). */
  readonly authority: Readonly<{ readonly revision: string; readonly admitted: boolean }>
  /**
   * Member instance generation per templateId. OPTIONAL: an absent entry is
   * `0` and the plan always carries
   * `instance-generation-declared-not-bound`, so the value never pretends to be
   * read from the live MemberInstance row.
   */
  readonly instanceGenerations?: Readonly<Record<string, number>>
  /**
   * Optional subset of blueprint templates to derive for. Absent = every
   * `memberIoCeilings` entry except the blueprint's own leader template (the
   * leader is not a Member and is never given a Member ceiling).
   */
  readonly templateIds?: readonly string[]
  /** PD-30 — see {@link A5sfProductRealmParseContext.availableFaces}. */
  readonly availableFaces?: Readonly<{ readonly web?: boolean; readonly process?: boolean }>
}

/** The lazy provider answer the product row consumes (`compiledFor`). */
export interface A5sfProductRealmProvider {
  compiledFor(member: unknown): A5sfProductCompiledAnswer | undefined
}

export interface A5sfProductCompiledAnswer {
  readonly members: readonly A5sfRealmMember[]
  readonly bindings?: readonly A5sfRealmBinding[]
  readonly providerClass?: unknown
}

/** The reserved scaffold leader template id (never a declared Member template). */
const SCAFFOLD_LEADER_TEMPLATE = 'a5sf-product-scaffold-leader'

const DECLARATION_KEYS = ['schema', 'teamId', 'blueprintRevision', 'authority', 'members'] as const
const AUTHORITY_KEYS = ['revision', 'admitted'] as const
const MEMBER_KEYS = ['templateId', 'instanceGeneration', 'ceiling', 'toolRestrictions'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function refuse(code: ConstructorParameters<typeof TeamServiceInstallError>[0], detail: string, path: string): never {
  throw new TeamServiceInstallError(code, detail, path)
}

/** Unknown-key / missing-key gate for the closed declaration shapes. */
function closedRecord(
  raw: unknown,
  allowed: readonly string[],
  where: string,
  required: readonly string[] = allowed,
): Record<string, unknown> {
  if (!isRecord(raw)) refuse('REALM_DECLARATION_INVALID', `${where} must be a record`, where)
  const unknown = Object.keys(raw).filter((key) => !allowed.includes(key))
  if (unknown.length > 0) {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${where} carries field(s) ${JSON.stringify(unknown)} outside the closed shape ${JSON.stringify(allowed)}; a typo must never silently declare nothing`,
      where,
    )
  }
  const missing = required.filter((key) => !Object.hasOwn(raw, key))
  if (missing.length > 0) {
    refuse('REALM_DECLARATION_INVALID', `${where} is missing required field(s) ${JSON.stringify(missing)}`, where)
  }
  return raw
}

/**
 * The synthetic v4 document SOURCE the ONE parser accepts.
 *
 * WHY SYNTHETIC: the declaration is a per-Member SUBSET of a Team blueprint
 * (identity + the ceiling family + the binding family). The compiler consumes a
 * real `TeamBlueprintV4`, and the lane's law is "never a second validator", so
 * the declaration is expanded into a minimal, VALID v4 document — one scaffold
 * leader template plus one Member template per declaration — and handed to
 * `parseBlueprintV4`. Every lane/grammar problem is therefore found by the
 * SHIPPED v4 validator at its own path, and the resulting `contentHash` is the
 * real content identity of exactly the declared ceilings AND bindings.
 *
 * WHY THE BINDINGS ARE IN THE DOCUMENT (review findings B4 + B8, 2026-11-05):
 * before this, only the ceiling family passed through `parseBlueprintV4`, so a
 * restriction's `authorization`/`implementationOrigin` enums and locator shapes
 * were never validated by the shipped grammar (a bogus origin was accepted, an
 * object-shaped `allow` silently projected to deny-all), and the content hash
 * — which is an input to the Member policy `revision` — did not cover the
 * restrictions at all, so editing a restriction changed no revision. Emitting
 * them as the real `toolBindings` family fixes both with the SAME tables the
 * blueprint grammar uses: a bogus enum / malformed lane is refused by the
 * shipped validator, and two declarations differing only in a restriction hash
 * differently (hence a different `MemberPolicy.revision`, hence a different
 * effective policy generation).
 *
 * The scaffold leader is NOT a managed Member: the row never mounts a realm for
 * the leader session (`sessionId !== teamRoot`), and a declaration may not use
 * the reserved id.
 */
function blueprintSourceOf(declaration: A5sfProductRealmDeclaration): string {
  const bindings: V4ToolBindingAuthoring[] = []
  for (const member of declaration.members) {
    bindings.push(...(member.toolRestrictions ?? []))
  }
  const document = {
    schemaVersion: 4,
    blueprintId: declaration.teamId,
    revision: declaration.blueprintRevision,
    leader: { templateId: SCAFFOLD_LEADER_TEMPLATE, persona: 'Product assembly scaffold (not a managed Member).' },
    members: declaration.members.map((member) => ({
      templateId: member.templateId,
      persona: `Product-declared managed Member template '${member.templateId}'.`,
    })),
    requirements: [],
    memberEnvelopes: [],
    policyStates: [],
    permissionMutationEnvelope: { rules: [] },
    teamHardEnvelope: { rules: [] },
    metadata: {},
    memberIoCeilings: declaration.members.map((member) => ({
      templateId: member.templateId,
      io: member.ceiling,
    })),
    // Absent (never `[]`) when the declaration declares no restriction: the
    // family is present-only, exactly like a real blueprint, so a
    // restriction-less declaration keeps the byte-identical content hash.
    ...(bindings.length === 0 ? {} : { toolBindings: bindings }),
  }
  // JSON is valid YAML: the frontmatter pipeline stays the ONE parse path.
  return `---\n${JSON.stringify(document, null, 2)}\n---\n`
}

/**
 * Validate ONE ToolBinding declaration and refuse the faces this realm does not
 * own BEFORE projecting any lane.
 *
 * ORDER IS LOAD-BEARING: the face check runs first, so a
 * `confined-subprocess` binding refuses with the BL-17 code instead of first
 * failing (or worse, succeeding) a lane projection and looking like a generic
 * policy problem.
 */
function projectedRestrictionOf(
  raw: unknown,
  where: string,
  faces: Readonly<{ readonly web?: boolean; readonly process?: boolean }> | undefined = undefined,
): ToolIoRestriction {
  const binding = closedRecord(raw, ['owner', 'name', 'authorization', 'io', 'execution'], where)
  const execution = closedRecord(binding['execution'], ['implementationOrigin', 'executionBoundary'], `${where}.execution`)
  const boundary = execution['executionBoundary']
  // ROUND 76 — the declaration's TWO gates, and the bug this fixes: the face
  // check below used to run and then fall through to the generic
  // `boundary !== 'trusted-host'` refusal, so a composition that DOES own the
  // confined `subprocess` face (passing `availableFaces.process: true`) still
  // refused the same declaration with `REALM_DECLARATION_INVALID`. The
  // premise-changing branch above and this acceptance are ONE decision: a
  // confined-process boundary is representable exactly when the realm owns the
  // face. When it does not, the typed `SUBPROCESS_UNCONFINED_REALM` refusal
  // below still fires FIRST, so nothing is widened.
  const confinedProcessOwned = boundary === 'confined-subprocess' && faces?.process === true
  if (boundary === 'confined-subprocess' && !confinedProcessOwned) {
    // The premise of this refusal is a FACT about the composition: a realm that installs no confined
    // `subprocess` face cannot honour a confined-process declaration. A composition that DOES own the
    // face (the governed realm: confined subprocess + governed PTY) says so with `availableFaces.process`
    // and the SAME declaration is accepted — the refusal's premise changes, not its rule.
    refuse(
      'SUBPROCESS_UNCONFINED_REALM',
      `${where} declares a binding-scoped PROCESS face (executionBoundary=confined-subprocess);`
      + ' this realm installs NO confined `subprocess` face, so the search/CLI two-axis restriction is'
      + ' UNSUPPORTED — the declaration is refused instead of mounting a narrower answer',
      where,
    )
  }
  if (boundary === 'delegated-remote') {
    refuse(
      'NETWORK_UNCONFINED_REALM',
      `${where} declares a delegated-remote execution boundary; the Member realm owns no remote/web face,`
      + ' so the restriction cannot be enforced locally',
      where,
    )
  }
  if (boundary !== 'trusted-host' && !confinedProcessOwned) {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${where}.execution.executionBoundary=${JSON.stringify(boundary)} has no realm face in this lane`,
      where,
    )
  }
  // B3 (review finding, 2026-11-05): `authorization` was ACCEPTED but neither
  // validated nor enforced — `authorization: 'deny'` still served an in-io read,
  // and any bogus string was accepted. Validate against the SHIPPED v4 table
  // (one table, not a copy) and then decide the only fail-closed way this
  // assembler can honour `deny`: a realm that owns the tool's IO face cannot
  // also be the layer that refuses the tool, and NOT mounting the binding would
  // leave the tool on the wider (base/ceiling) surface — a widening. So a
  // `deny` declaration is REFUSED, typed, instead of being mounted as if the
  // word were decoration. Call-time allow/ask stays Alpha.4's decision; this
  // realm only ever compiles the hard IO intersection.
  const authorization = binding['authorization']
  if (typeof authorization !== 'string' || !BLUEPRINT_V4_AUTHORIZATIONS.includes(authorization as V4Authorization)) {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${where}.authorization=${JSON.stringify(authorization)} is outside the closed v4 vocabulary `
      + `${JSON.stringify(BLUEPRINT_V4_AUTHORIZATIONS)}`,
      `${where}.authorization`,
    )
  }
  if (authorization === 'deny') {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${where}.authorization is "deny": this realm mounts an enforced IO face for an authorized tool and owns no `
      + 'call-time authorization decision, so it cannot both serve and deny the same binding. The declaration is '
      + 'refused instead of being mounted as if "deny" were decoration; dropping the binding instead would leave '
      + 'the tool on the wider base/ceiling surface, i.e. WIDEN it. Express a tool the Team must not run as absent '
      + 'from this declaration (or as a deny the Alpha.4 permission lane owns), not as a mounted realm.',
      `${where}.authorization`,
    )
  }
  const projected = projectToolIoRestriction(binding as unknown as Parameters<typeof projectToolIoRestriction>[0])
  if (!projected.ok) {
    refuse(
      'MEMBER_POLICY_UNAVAILABLE',
      `${where} could not be projected (${projected.code}: ${projected.detail}); a restriction that cannot compile never mounts`,
      where,
    )
  }
  const restriction = projected.value
  // PD-30: the premise of this refusal is "no web face is installed". A
  // composition that owns a web transport installs one, so the narrowing is
  // enforceable at the service level and the SAME canonical lane is accepted.
  if (restriction.network !== 'allow' && faces?.web !== true) {
    refuse(
      'NETWORK_UNCONFINED_REALM',
      `${where} narrows the network axis (${restriction.network}); the Member realm installs no web face,`
      + ' so a network narrowing would be a claim with no enforcement',
      `${where}.io.network`,
    )
  }
  return restriction
}

/**
 * Resolve the row's bound blueprint — every declared-policy path needs one.
 *
 * A source that is not a non-blank string, does not parse, is a different team
 * or a different revision is `MEMBER_POLICY_WITHOUT_BLUEPRINT`: the declaration
 * would be permission facts no blueprint for THIS team/revision ever saw.
 */
function resolveBoundBlueprint(blueprintSource: unknown): ReturnType<typeof parseBlueprint> {
  if (typeof blueprintSource !== 'string' || blueprintSource.trim() === '') {
    refuse(
      'MEMBER_POLICY_WITHOUT_BLUEPRINT',
      `${A5SF_MEMBER_POLICIES_KEY} declares Member permission facts, but config.blueprintSource is absent or blank. `
      + 'The declaration is the EXCEPTION path and may only narrow a blueprint ceiling; derivation '
      + `(\`${A5SF_MEMBER_AUTHORITY_KEY}\`) is the product path that needs no declaration at all`,
      'config.blueprintSource',
    )
  }
  try {
    return parseBlueprint(blueprintSource)
  } catch (error) {
    refuse(
      'MEMBER_POLICY_WITHOUT_BLUEPRINT',
      `config.blueprintSource does not resolve to a blueprint (${error instanceof Error ? error.message : String(error)}), `
      + 'so the declared Member permission facts cannot be reconciled with the Team\'s authority-bearing blueprint',
      'config.blueprintSource',
    )
  }
}

/**
 * Resolve the blueprint a declaration is reconciled against.
 *
 * ONE resolution rule: an ALREADY-RESOLVED bound blueprint is authoritative
 * when supplied (the booted Host's BP-F resolver produced it); otherwise the
 * source string is parsed here. A supplied value that is not a parsed blueprint
 * object refuses instead of being re-parsed or guessed — a caller that thinks
 * it handed in an authority and handed in `undefined` must not get "no
 * constraints".
 */
function resolveBoundBlueprintFor(
  context: A5sfProductRealmParseContext,
): ReturnType<typeof parseBlueprint> {
  if (context.boundBlueprint !== undefined && context.boundBlueprint !== null) {
    const bound = context.boundBlueprint
    if (
      typeof bound !== 'object'
      || typeof (bound as { blueprintId?: unknown }).blueprintId !== 'string'
      || typeof (bound as { revision?: unknown }).revision !== 'string'
      || typeof (bound as { schemaVersion?: unknown }).schemaVersion !== 'number'
    ) {
      refuse(
        'MEMBER_POLICY_WITHOUT_BLUEPRINT',
        'the supplied `boundBlueprint` is not a PARSED TeamBlueprint (blueprintId / revision / schemaVersion); '
        + 'a realm never compiles against an object it cannot identify',
        'context.boundBlueprint',
      )
    }
    return bound
  }
  return resolveBoundBlueprint(context.blueprintSource)
}

/**
 * Validate the closed authority reference (`{ revision, admitted }`).
 */
function authorityRefOf(
  raw: unknown,
  where: string,
): Readonly<{ revision: string; admitted: boolean }> {
  const authority = closedRecord(raw, AUTHORITY_KEYS, where)
  const revision = authority['revision']
  if (typeof revision !== 'string' || revision.trim() === '') {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${where}.revision must be a non-blank string: the Alpha.4 authority reference is consumed verbatim and is never invented here`,
      `${where}.revision`,
    )
  }
  if (typeof authority['admitted'] !== 'boolean') {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${where}.admitted must be a boolean (the Alpha.4 admission fact, referenced not decided)`,
      `${where}.admitted`,
    )
  }
  return Object.freeze({ revision, admitted: authority['admitted'] })
}

/** The document versions whose core face carries `memberIoCeilings`. */
const MEMBER_IO_CEILINGS_SCHEMA_VERSIONS: readonly number[] = Object.freeze([4, 5])

/**
 * Read the `memberIoCeilings` family out of an already-parsed blueprint.
 *
 * SOURCE-OF-DOCUMENT WIDENING (PD-42, owner ruling 2026-11-11). Both accepted
 * versions carry the SAME family: `TeamBlueprintV5Core` is
 * `Omit<TeamBlueprintV4Core, 'schemaVersion'>` plus the optional
 * `reviewRouting`, the v5 validator hands its whole core face to the v4
 * validator (restamped), and `toHashableBlueprintV5()` delegates to
 * `toHashableBlueprintV4()` — so the family read here is content-hashed by the
 * v5 document exactly as it is by the v4 one. Nothing else changes: this gate
 * chooses WHICH DOCUMENTS may be a source of a ceiling; the lanes, the
 * `ToolRestriction` projection, the Authority reference and the realm plan are
 * computed by the same code below for either version.
 *
 * The ONE derivation step: no lane is recomputed, no default is invented. The
 * leader template is excluded (it is not a Member and never gets a Member
 * ceiling); an optional `templateIds` subset lets a caller derive for exactly
 * the templates it manages.
 */
function derivedMembersOf(
  bound: ReturnType<typeof parseBlueprint>,
  instanceGenerations: Readonly<Record<string, number>> | undefined,
  templateIds: readonly string[] | undefined,
): readonly A5sfProductMemberDeclaration[] {
  if (!MEMBER_IO_CEILINGS_SCHEMA_VERSIONS.includes(bound.schemaVersion)) {
    refuse(
      'MEMBER_POLICY_WITHOUT_BLUEPRINT',
      `the bound blueprint for team '${bound.blueprintId}' is schemaVersion ${String(bound.schemaVersion)}; `
      + `only schemaVersion 4 and 5 declare the memberIoCeilings family this realm derives Member ceilings from, `
      + 'so a declaration has no blueprint ceiling to narrow',
      `${A5SF_MEMBER_POLICIES_KEY}.members`,
    )
  }
  const core = bound as unknown as TeamBlueprintV4Core
  const family = core.memberIoCeilings ?? []
  if (family.length === 0) {
    // The version-specific wording is load-bearing (PD-42 instruction): a v5
    // document WITHOUT the family must say exactly that, never "schemaVersion 5
    // is unsupported" — v5 IS supported, the family is what is absent.
    refuse(
      'MEMBER_POLICY_WITHOUT_BLUEPRINT',
      bound.schemaVersion === 5
        ? `the bound blueprint for team '${bound.blueprintId}' is schemaVersion 5 and declares no `
          + 'memberIoCeilings family (absent or empty); the v5 face is the v4 face plus the optional '
          + '`reviewRouting` family, so a v5 document that omits `memberIoCeilings` carries no Member '
          + 'ceiling to derive, so a declaration has no blueprint to narrow'
        : `the bound blueprint for team '${bound.blueprintId}' is schemaVersion 4 and declares no `
          + 'memberIoCeilings family (absent or empty); a v4 document without the family has no Member '
          + 'ceiling to derive, so a declaration has no blueprint to narrow',
      `${A5SF_MEMBER_POLICIES_KEY}.members`,
    )
  }
  const wanted = templateIds === undefined ? undefined : new Set(templateIds)
  const leaderTemplateId = bound.leader.templateId
  const selected = family.filter((entry) => entry.templateId !== leaderTemplateId
    && (wanted === undefined || wanted.has(entry.templateId)))
  if (selected.length === 0) {
    refuse(
      'REALM_DECLARATION_INVALID',
      `the bound blueprint for team '${bound.blueprintId}' declares no memberIoCeilings entry for the requested `
      + `template(s) ${JSON.stringify(templateIds ?? [])} (the leader template is never a Member)`,
      `${A5SF_MEMBER_POLICIES_KEY}.members`,
    )
  }
  // TEAM-SCOPED TOOL BINDINGS APPLY TO EVERY MEMBER. `toolBindings[]` carries no template
  // association (it is a Team-level tool restriction), and the two-axis law intersects it with EACH
  // Member's ceiling per call. Attaching the SAME declared entries to every derived Member is
  // therefore not a new declaration source: it is the one place the derived declaration can carry
  // them at all. Omitting them would silently drop execution authority (a process tool declared at
  // Team level would compile to nothing).
  const toolRestrictions = Array.isArray((bound as unknown as TeamBlueprintV4Core).toolBindings)
    ? (bound as unknown as TeamBlueprintV4Core).toolBindings
    : undefined
  // ROUND 185 — an fs `ask` the ceiling cannot carry is REFUSED here, before the
  // declaration is built. See `assertMemberAsksAreEnforceable`.
  selected.forEach((entry, index) => assertMemberAsksAreEnforceable(bound, entry, index))
  return selected.map((entry) => Object.freeze({
    templateId: entry.templateId,
    instanceGeneration: instanceGenerations?.[entry.templateId] ?? 0,
    ceiling: entry.io,
    ...(toolRestrictions === undefined || toolRestrictions.length === 0 ? {} : { toolRestrictions }),
  }))
}


/**
 * The FS tools whose capability-`permissions` ask can only be honoured through
 * the Member ceiling lane, mapped to that lane's axis (round 185).
 *
 * WHY THIS MAP EXISTS — and why it is deliberately this short. The governed
 * centre reads ADMISSION lanes from `memberIoCeilings` + `toolBindings` only
 * (measured: `.artifacts/r184/fleet/r184-w1-diag/REPORT.md`, probe A). An fs
 * tool's `capabilities.permissions.ask` rule is therefore NOT represented in
 * the admission plane at all: if the ceiling lane allows the same locator, the
 * call EXECUTES with `decidedBy=ALLOW` and no approval case ever exists. That
 * is a fail-OPEN hole, and this module refuses it below instead of silently
 * widening or silently narrowing either authority.
 *
 * `bash` / `pwsh` are NOT here: the process class is authorized by a Team-scoped
 * `toolBindings[]` entry (`authorization: ask|allow|deny` + `execution`), which
 * IS read by the admission plane and does hold the call (the shipped
 * `trial-team` ask is exactly this shape — the negative control). `lsp` is not
 * here either: the governed centre's closed tool vocabulary (`TOOL_AXES` /
 * `CENTRE_TOOL_NAMES` in `src/plugin/vnext/admission.ts`) does not admit it, so
 * an `lsp` call is refused by NAME before any lane is read — there is no
 * silent-allow shape to fix.
 */
const MEMBER_ASK_FS_AXES: Readonly<Record<string, 'read' | 'write'>> = Object.freeze({
  read: 'read',
  read_image: 'read',
  write: 'write',
  edit: 'write',
})

/** Render one declared permission resource for a refusal message. */
function describePermissionResource(resource: { readonly kind: string; readonly path?: string }): string {
  if (resource.kind === 'any') return 'the whole tool (resource: any)'
  return `${resource.kind} locator '${String(resource.path)}'`
}

/**
 * REFUSE an `ask` the governed composition cannot enforce (round 185).
 *
 * The law: an ask is a DECISION, not an OS/ceiling grant. The admission plane
 * can hold an fs call only where the CEILING lane says `ask`; a ceiling lane
 * that allows the same locator wins silently (the measured fail-open). So when
 * a MEMBER template's `capabilities.permissions.ask` names an fs operation that
 * the derived ceiling would ALLOW, the composition is refused at compile time —
 * before any Member realm, any tool, any execution — with a message that names
 * the template, the tool, the operation and the authoring fix.
 *
 * Scope, stated instead of implied:
 *  - MEMBER templates only (the leader is not a Member and has no ceiling);
 *  - only when the derived ceiling actually ALLOWS the asked locator. A ceiling
 *    that DENIES it already fails closed at call time (the call is refused), and
 *    a ceiling that ASKS for it honours the ask — both are left alone;
 *  - `any` is whole-tool: it is enforceable only when the ceiling lane grants no
 *    locator at all on that axis (everything is then ask-or-deny). A lane with a
 *    positive allow cannot express "hold every call", so it refuses.
 */
function assertMemberAsksAreEnforceable(
  bound: ReturnType<typeof parseBlueprint>,
  entry: V4MemberIoCeilingAuthoring,
  index: number,
): void {
  const template = bound.members.find((member) => member.templateId === entry.templateId)
  const ask = template?.capabilities?.permissions?.ask ?? []
  if (ask.length === 0) return
  for (const rule of ask) {
    const axis = MEMBER_ASK_FS_AXES[rule.tool]
    if (axis === undefined) continue
    const lane = toPathRuleSet(entry.io[axis])
    const wholeTool = rule.resource.kind === 'any'
    // Does the ceiling lane grant the very operation the template asked a human
    // to decide? Only then is the ask silently overridden.
    const grantsWithoutAsking = wholeTool
      ? lane.mode === 'all' || lane.allow.some((locator) => matchLocator(lane, locator) === 'allow')
      : matchLocator(lane, rule.resource.path) === 'allow'
    if (!grantsWithoutAsking) continue
    const lanePath = `memberIoCeilings[${String(index)}].io.${axis}`
    const laneSummary = `${lanePath} (mode '${lane.mode}'`
      + `${lane.allow.length === 0 ? '' : `, allow ${JSON.stringify(lane.allow)}`})`
    const askLocator = wholeTool ? 'the concrete locator(s) you want held' : `'${String(rule.resource.path)}'`
    refuse(
      'MEMBER_ASK_UNENFORCEABLE',
      `MemberTemplate '${entry.templateId}' declares capabilities.permissions.ask for tool '${rule.tool}' on `
      + `${describePermissionResource(rule.resource)}, but the bound blueprint's ${laneSummary} GRANTS that same `
      + 'operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule '
      + 'is not represented in it), so this composition would silently execute what the template asked a human to '
      + `decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. `
      + `Authoring fix: move the hold into the lane the admission plane reads — add ${askLocator} to ${lanePath}.ask `
      + '(and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from '
      + 'capabilities.permissions.ask.',
      `${lanePath}.ask`,
    )
  }
}
/**
 * DERIVE the assembly declaration from a resolved blueprint source.
 *
 * THE PRODUCT PATH (policy-source fix, 2026-11-05): a row that sets
 * `a5sfMemberAuthority` and omits `a5sfMemberPolicies` gets its Member ceilings
 * from the blueprint's own `memberIoCeilings` family, so there is exactly ONE
 * editable statement of the permission facts. `teamId`/`blueprintRevision` are
 * read from the blueprint itself, never re-typed by an author.
 *
 * What it does NOT derive, stated instead of invented: v4 `toolBindings` are
 * Team-scoped and carry no MemberTemplate association, so the derived
 * declaration derives CEILINGS only; `A5SF_PRODUCT_ASSEMBLY_RESIDUALS` names
 * that when the bound blueprint declares such a family. `instanceGeneration`
 * has no blueprint/TeamDomain source at assembly time, so it is the
 * caller-supplied `instanceGenerations` map (default `0`) and the plan carries
 * the typed `instance-generation-declared-not-bound` residual.
 */
export function deriveProductRealmDeclaration(input: A5sfDerivedRealmInput): A5sfProductRealmDeclaration {
  const bound = resolveBoundBlueprint(input.blueprintSource)
  const authority = authorityRefOf(input.authority, A5SF_MEMBER_AUTHORITY_KEY)
  return declarationFromBoundBlueprint(bound, authority, input.instanceGenerations, input.templateIds)
}

/** Shared derivation used by BOTH the public helper and the reconciliation. */
function declarationFromBoundBlueprint(
  bound: ReturnType<typeof parseBlueprint>,
  authority: Readonly<{ revision: string; admitted: boolean }>,
  instanceGenerations?: Readonly<Record<string, number>>,
  templateIds?: readonly string[],
): A5sfProductRealmDeclaration {
  return Object.freeze({
    schema: A5SF_PRODUCT_REALM_SCHEMA,
    teamId: bound.blueprintId,
    blueprintRevision: String(bound.revision),
    authority,
    members: derivedMembersOf(bound, instanceGenerations, templateIds),
  })
}

/**
 * Reconcile a DECLARED ceiling family against the DERIVED one.
 *
 * One computation: the comparison input is the declaration that
 * {@link deriveProductRealmDeclaration} produces from the bound blueprint, not a
 * parallel re-implementation. Every declared lane must be inside the derived
 * lane (wider ⇒ `REALM_DECLARATION_EXCEEDS_BLUEPRINT`). A strictly narrower
 * declaration is accepted — narrowing cannot widen the authority — but returns
 * `true` so the plan records `declaration-narrows-bound-blueprint`.
 *
 * Network: a declaration had to be `allow` already (else
 * `NETWORK_UNCONFINED_REALM`), so it is a narrowing only when the derived lane
 * is also `allow`; an allow declaration over a narrowed blueprint ceiling is a
 * widening and refuses.
 */
function reconcileWithDerived(
  declaration: A5sfProductRealmDeclaration,
  derived: A5sfProductRealmDeclaration,
): boolean {
  let narrowed = false
  declaration.members.forEach((member, index) => {
    const where = `${A5SF_MEMBER_POLICIES_KEY}.members[${String(index)}]`
    const derivedMember = derived.members.find((entry) => entry.templateId === member.templateId)
    if (derivedMember === undefined) {
      refuse(
        'REALM_DECLARATION_EXCEEDS_BLUEPRINT',
        `${where}: the bound blueprint for team '${declaration.teamId}' declares no memberIoCeilings entry for `
        + `template '${member.templateId}'; a declared ceiling for an undeclared template is wider than the `
        + 'authority the blueprint grants',
        `${where}.ceiling`,
      )
    }
    for (const axis of ['read', 'write'] as const) {
      const declaredLane = toPathRuleSet(member.ceiling[axis])
      const derivedLane = toPathRuleSet(derivedMember.ceiling[axis])
      if (!laneWithinLane(declaredLane, derivedLane)) {
        refuse(
          'REALM_DECLARATION_EXCEEDS_BLUEPRINT',
          `${where}.ceiling.${axis} is not a narrowing of the ceiling DERIVED from the bound blueprint's `
          + `memberIoCeilings['${member.templateId}'].io.${axis}: the declaration permits a locator the blueprint `
          + 'does not. A ceiling can only be widened by a new blueprint/authority revision, never by a row-config edit',
          `${where}.ceiling.${axis}`,
        )
      }
      if (!laneWithinLane(derivedLane, declaredLane)) narrowed = true
    }
    // The network axis is boolean this round: `toPathRuleSet` maps a non-`all`
    // mode to `restricted`, so this comparison is on the AUTHORED modeword.
    const declaredNetworkMode = (member.ceiling['network'] as { readonly mode?: unknown }).mode
    const derivedNetworkMode = (derivedMember.ceiling['network'] as { readonly mode?: unknown }).mode
    if (declaredNetworkMode === 'allow' && derivedNetworkMode !== 'allow') {
      refuse(
        'REALM_DECLARATION_EXCEEDS_BLUEPRINT',
        `${where}.ceiling.network is 'allow' but the ceiling DERIVED from the bound blueprint for template `
        + `'${member.templateId}' is '${String(derivedNetworkMode)}'; an allow declaration over a narrowed ceiling `
        + 'is a widening',
        `${where}.ceiling.network`,
      )
    }
    if (declaredNetworkMode !== derivedNetworkMode) narrowed = true
  })
  return narrowed
}

/**
 * Parse + validate a product declaration into a composition plan.
 *
 * THE BLUEPRINT IS REQUIRED (policy-source fix, 2026-11-05): a declaration is
 * only the EXCEPTION path, so `context.blueprintSource` must resolve to a
 * blueprint for the SAME team and revision with a `memberIoCeilings` family.
 * Absent/blank/unparseable/other-team/other-revision ⇒
 * `MEMBER_POLICY_WITHOUT_BLUEPRINT`.
 *
 * REFUSES (typed, before any Member is set up):
 *   - no resolvable blueprint (`MEMBER_POLICY_WITHOUT_BLUEPRINT`);
 *   - a non-record / wrong schema / unknown or missing field;
 *   - a blank team id or blueprint revision, a bad authority reference;
 *   - an empty Member list, a duplicate template, the reserved scaffold id;
 *   - any ceiling the shipped v4 validator refuses, and any restriction entry
 *     the shipped v4 `toolBindings` grammar refuses (B4) plus a `deny`
 *     authorization the realm cannot honour (B3);
 *   - any ToolBinding whose face this realm does not own
 *     (`SUBPROCESS_UNCONFINED_REALM` / `NETWORK_UNCONFINED_REALM`) or whose
 *     lanes cannot project (`MEMBER_POLICY_UNAVAILABLE`);
 *   - a ceiling that exceeds the DERIVED ceiling from the row's own bound
 *     blueprint (`REALM_DECLARATION_EXCEEDS_BLUEPRINT`).
 */
export function parseProductRealmDeclaration(
  raw: unknown,
  context: A5sfProductRealmParseContext,
): A5sfProductRealmPlan {
  // PRESENCE GATE FIRST: no declaration may be read at all without a blueprint
  // it can be reconciled against. Removing this check would recreate the
  // "two places to write permission facts" hole (see mutation control (a)).
  const bound = resolveBoundBlueprintFor(context)
  const declaration = closedRecord(raw, DECLARATION_KEYS, `${A5SF_MEMBER_POLICIES_KEY}`)
  if (declaration['schema'] !== A5SF_PRODUCT_REALM_SCHEMA) {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${A5SF_MEMBER_POLICIES_KEY}.schema must be ${JSON.stringify(A5SF_PRODUCT_REALM_SCHEMA)}`,
      `${A5SF_MEMBER_POLICIES_KEY}.schema`,
    )
  }
  const teamId = declaration['teamId']
  if (typeof teamId !== 'string' || teamId.trim() === '') {
    refuse('REALM_DECLARATION_INVALID', `${A5SF_MEMBER_POLICIES_KEY}.teamId must be a non-blank string`, `${A5SF_MEMBER_POLICIES_KEY}.teamId`)
  }
  const blueprintRevision = declaration['blueprintRevision']
  if (typeof blueprintRevision !== 'string' || blueprintRevision.trim() === '') {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${A5SF_MEMBER_POLICIES_KEY}.blueprintRevision must be a non-blank string`,
      `${A5SF_MEMBER_POLICIES_KEY}.blueprintRevision`,
    )
  }
  const authority = authorityRefOf(declaration['authority'], `${A5SF_MEMBER_POLICIES_KEY}.authority`)
  const membersRaw = declaration['members']
  if (!Array.isArray(membersRaw) || membersRaw.length === 0) {
    refuse(
      'REALM_DECLARATION_INVALID',
      `${A5SF_MEMBER_POLICIES_KEY}.members must be a non-empty array (an empty declaration declares no managed Member and must be omitted, never present-and-empty)`,
      `${A5SF_MEMBER_POLICIES_KEY}.members`,
    )
  }
  const seen = new Set<string>()
  const members: A5sfProductManagedMember[] = []
  const normalised: A5sfProductMemberDeclaration[] = []
  membersRaw.forEach((entry, index) => {
    const where = `${A5SF_MEMBER_POLICIES_KEY}.members[${String(index)}]`
    const member = closedRecord(entry, MEMBER_KEYS, where, ['templateId', 'instanceGeneration', 'ceiling'])
    const templateId = member['templateId']
    if (typeof templateId !== 'string' || templateId.trim() === '') {
      refuse('REALM_DECLARATION_INVALID', `${where}.templateId must be a non-blank template id`, `${where}.templateId`)
    }
    if (templateId === SCAFFOLD_LEADER_TEMPLATE) {
      refuse(
        'REALM_DECLARATION_INVALID',
        `${where}.templateId ${JSON.stringify(templateId)} is the assembler's RESERVED scaffold identity and can never name a managed Member`,
        `${where}.templateId`,
      )
    }
    if (seen.has(templateId)) {
      refuse(
        'REALM_DECLARATION_INVALID',
        `${where}.templateId ${JSON.stringify(templateId)} is declared twice; two ceilings for one Member have no single meaning`,
        `${where}.templateId`,
      )
    }
    seen.add(templateId)
    const instanceGeneration = member['instanceGeneration']
    if (typeof instanceGeneration !== 'number' || !Number.isInteger(instanceGeneration) || instanceGeneration < 0) {
      refuse(
        'REALM_DECLARATION_INVALID',
        `${where}.instanceGeneration must be a non-negative integer`,
        `${where}.instanceGeneration`,
      )
    }
    if (!isRecord(member['ceiling'])) {
      refuse('REALM_DECLARATION_INVALID', `${where}.ceiling must be the v4 io block`, `${where}.ceiling`)
    }
    // The NETWORK axis is refused HERE, before the v4 parse: this realm installs
    // no web face, so a narrowed network lane is a claim with no enforcement.
    // Refusing early keeps the answer specific (`NETWORK_UNCONFINED_REALM`)
    // instead of letting the compiler report a generic unsupported projection.
    const networkLane = (member['ceiling'] as Record<string, unknown>)['network']
    if (isRecord(networkLane) && networkLane['mode'] !== 'allow' && context.availableFaces?.web !== true) {
      refuse(
        'NETWORK_UNCONFINED_REALM',
        `${where}.ceiling.network narrows the network axis (mode=${JSON.stringify(networkLane['mode'])});`
        + ' the Member realm installs no web face, so the narrowing could not be enforced',
        `${where}.ceiling.network`,
      )
    }
    const restrictionsRaw = member['toolRestrictions']
    if (restrictionsRaw !== undefined && !Array.isArray(restrictionsRaw)) {
      refuse(
        'REALM_DECLARATION_INVALID',
        `${where}.toolRestrictions must be an array of v4 toolBindings entries when present`,
        `${where}.toolRestrictions`,
      )
    }
    const restrictions = (restrictionsRaw ?? []).map((restriction, restrictionIndex) => projectedRestrictionOf(
      restriction,
      `${where}.toolRestrictions[${String(restrictionIndex)}]`,
      context.availableFaces,
    ))
    const identities = new Set<string>()
    for (const restriction of restrictions) {
      if (identities.has(restriction.bindingIdentity)) {
        refuse(
          'REALM_DECLARATION_INVALID',
          `${where} declares ToolBinding ${JSON.stringify(restriction.bindingIdentity)} twice; one Member x one tool has one restriction`,
          `${where}.toolRestrictions`,
        )
      }
      identities.add(restriction.bindingIdentity)
    }
    normalised.push({
      templateId,
      instanceGeneration,
      ceiling: member['ceiling'] as V4MemberIoCeilingAuthoring['io'],
      ...(restrictionsRaw === undefined ? {} : { toolRestrictions: restrictionsRaw as readonly V4ToolBindingAuthoring[] }),
    })
    members.push(Object.freeze({ templateId, instanceGeneration, restrictions: Object.freeze(restrictions) }))
  })

  // ONE parse of the synthetic v4 document: the shipped validator owns every
  // lane + binding grammar check and the content hash, so this module adds no
  // grammar. The BINDINGS ride the document as the real `toolBindings` family
  // (B4 validation + B8 content identity), not as a side-channel.
  let blueprint: TeamBlueprintV4
  try {
    blueprint = parseBlueprintV4(blueprintSourceOf({
      schema: A5SF_PRODUCT_REALM_SCHEMA,
      teamId,
      blueprintRevision,
      authority,
      members: normalised,
    }))
  } catch (error) {
    // The shipped v4 validator COLLECTS problems and reports them at their full
    // paths in `details.problems` (the message is only a summary). Carry them
    // into the refusal detail so B4's grammar refusal NAMES the defect instead
    // of saying "somewhere in the binding family".
    const problems = (error as { readonly details?: { readonly problems?: unknown } }).details?.problems
    throw new TeamServiceInstallError(
      'REALM_DECLARATION_INVALID',
      `${A5SF_MEMBER_POLICIES_KEY}: the v4 validator refused the declared ceiling/binding family: `
      + `${error instanceof Error ? error.message : String(error)}`
      + `${problems === undefined ? '' : ` — problems: ${JSON.stringify(problems)}`}`,
      A5SF_MEMBER_POLICIES_KEY,
    )
  }

  // THE DECLARATION MUST BE ABOUT THIS BLUEPRINT. A different team or revision
  // means the bound source is not the authority the declaration claims, so the
  // declaration would be permission facts that blueprint never saw.
  if (bound.blueprintId !== teamId) {
    refuse(
      'MEMBER_POLICY_WITHOUT_BLUEPRINT',
      `config.blueprintSource resolves to team '${bound.blueprintId}', but ${A5SF_MEMBER_POLICIES_KEY} manages `
      + `'${teamId}'. A blueprint for another team is not this Team's authority and is not reconciled by scope: `
      + 'the declaration is refused rather than assembled from itself',
      'config.blueprintSource',
    )
  }
  if (String(bound.revision) !== blueprintRevision) {
    refuse(
      'MEMBER_POLICY_WITHOUT_BLUEPRINT',
      `config.blueprintSource resolves to revision '${String(bound.revision)}', but ${A5SF_MEMBER_POLICIES_KEY} `
      + `claims blueprintRevision '${blueprintRevision}'. The declaration is not a statement about the bound `
      + 'blueprint and cannot be reconciled against it',
      `${A5SF_MEMBER_POLICIES_KEY}.blueprintRevision`,
    )
  }

  // ONE COMPUTATION: derive the declaration the product path would produce from
  // this SAME blueprint, then require every declared lane to be inside it. The
  // comparison is against the derived declaration, never a parallel reading.
  const declaredDeclaration: A5sfProductRealmDeclaration = {
    schema: A5SF_PRODUCT_REALM_SCHEMA,
    teamId,
    blueprintRevision,
    authority,
    members: normalised,
  }
  const generations: Record<string, number> = {}
  for (const member of normalised) generations[member.templateId] = member.instanceGeneration
  const derived = declarationFromBoundBlueprint(bound, authority, generations)
  const narrowed = reconcileWithDerived(declaredDeclaration, derived)
  const residuals: A5sfProductAssemblyResidual[] = ['instance-generation-declared-not-bound']
  if (narrowed) residuals.push('declaration-narrows-bound-blueprint')
  if ((bound.toolBindings?.length ?? 0) > 0) residuals.push('blueprint-tool-bindings-not-member-scoped')

  return Object.freeze({
    schema: A5SF_PRODUCT_REALM_SCHEMA,
    teamId,
    authority,
    blueprint,
    members: Object.freeze(members),
    provenance: Object.freeze({
      source: context.source ?? 'declared',
      residuals: Object.freeze(residuals),
    }),
  })
}

/**
 * DERIVED plan: the row path that carries NO `a5sfMemberPolicies`.
 *
 * The derived declaration is handed to {@link parseProductRealmDeclaration}, so
 * validation, reconciliation and compilation are the SAME computation the
 * declared path runs; `source: 'derived'` only records where the input came
 * from and changes no permission fact.
 */
export function deriveProductRealmPlan(input: A5sfDerivedRealmInput): A5sfProductRealmPlan {
  const declaration = deriveProductRealmDeclaration(input)
  return parseProductRealmDeclaration(declaration, {
    blueprintSource: input.blueprintSource,
    source: 'derived',
    ...(input.availableFaces === undefined ? {} : { availableFaces: input.availableFaces }),
  })
}

/** Input of the governed product path: an ALREADY-RESOLVED bound blueprint. */
export interface A5sfBoundBlueprintRealmInput {
  /**
   * The Team's bound blueprint, resolved by the Host's ONE resolver
   * (`resolveBoundBlueprint(teamRootSessionId)`) — never re-parsed from a row
   * source and never re-typed by a config author.
   */
  readonly blueprint: ReturnType<typeof parseBlueprint>
  /**
   * The Alpha.4 authority reference the provider read from the LIVE authority
   * (durable generation + durable admission), consumed verbatim. This module
   * never evaluates an approval and cannot widen a ceiling from it.
   */
  readonly authority: Readonly<{ readonly revision: string; readonly admitted: boolean }>
  /**
   * Member instance generation per templateId, read from the SAME live
   * authority the reference came from. Absent => `0`, and the plan keeps the
   * `instance-generation-declared-not-bound` residual (the assembly itself
   * still reads no TeamDomain row).
   */
  readonly instanceGenerations?: Readonly<Record<string, number>>
  /** Optional subset of blueprint templates; absent = every ceiling but the leader's. */
  readonly templateIds?: readonly string[]
  /** PD-30 / process authority — see {@link A5sfProductRealmParseContext.availableFaces}. */
  readonly availableFaces?: Readonly<{ readonly web?: boolean; readonly process?: boolean }>
}

/**
 * The GOVERNED product path: derive + compile from an ALREADY-RESOLVED bound
 * blueprint (2026-11-11 owner-ruled governed preset).
 *
 * WHY IT EXISTS: the shipped governed provider is built by a booted Host, which
 * resolves the Team's bound blueprint through its ONE resolver and reads the
 * live Alpha.4 authority per Member. Re-parsing a config `blueprintSource` in
 * the provider would either duplicate that fact (a second statement of the
 * Team's blueprint) or silently replace a bound ref with a row anchor. This
 * entry point hands the resolved object in and runs the SAME computation
 * `deriveProductRealmPlan` runs: `declarationFromBoundBlueprint` ->
 * `parseProductRealmDeclaration` (ONE parser, ONE compiler, ONE reconciliation).
 * It composes no lane of its own.
 */
export function deriveProductRealmPlanFromBlueprint(
  input: A5sfBoundBlueprintRealmInput,
): A5sfProductRealmPlan {
  const authority = authorityRefOf(input.authority, A5SF_MEMBER_AUTHORITY_KEY)
  const declaration = declarationFromBoundBlueprint(
    input.blueprint,
    authority,
    input.instanceGenerations,
    input.templateIds,
  )
  return parseProductRealmDeclaration(declaration, {
    boundBlueprint: input.blueprint,
    source: 'derived',
    ...(input.availableFaces === undefined ? {} : { availableFaces: input.availableFaces }),
  })
}

/** The Member descriptor the product row hands `compiledFor` (defensively read). */
interface MemberDescriptor {
  readonly instanceId: string
  readonly templateId: string
}

function descriptorOf(raw: unknown): MemberDescriptor {
  if (!isRecord(raw)) {
    refuse(
      'MEMBER_IDENTITY_INVALID',
      'the row handed compiledFor a non-record Member descriptor; a ceiling cannot bind an unknown identity',
      'member',
    )
  }
  const instanceId = raw['instanceId']
  const templateId = raw['templateId']
  if (typeof instanceId !== 'string' || instanceId.trim() === '') {
    refuse(
      'MEMBER_IDENTITY_INVALID',
      'the row handed compiledFor a Member descriptor with no instanceId; a ceiling cannot bind an unknown identity',
      'member.instanceId',
    )
  }
  if (typeof templateId !== 'string' || templateId.trim() === '') {
    refuse(
      'MEMBER_IDENTITY_INVALID',
      `Member '${instanceId}' has no templateId; a declared ceiling is a TEMPLATE fact and cannot be guessed from argv/cwd/UI`,
      'member.templateId',
    )
  }
  return { instanceId, templateId }
}

/**
 * Build the lazy `{ compiledFor }` provider from a validated plan.
 *
 * The provider is the SAME shape the evidence row supplies to
 * `teamA5sfRealm`; the only difference is its SOURCE (product config instead of
 * a fixture). Every returned object is compiled by the ONE compiler; nothing
 * here decides a lane.
 *
 * A template with no declaration answers `undefined` — that Member is
 * UNMANAGED and the row mounts nothing (requirement: unmanaged Members stay
 * byte-identical).
 */
export function createProductRealmProvider(plan: A5sfProductRealmPlan): A5sfProductRealmProvider {
  const byTemplate = new Map(plan.members.map((member) => [member.templateId, member]))
  return Object.freeze({
    compiledFor(rawMember: unknown): A5sfProductCompiledAnswer | undefined {
      const descriptor = descriptorOf(rawMember)
      const managed = byTemplate.get(descriptor.templateId)
      if (managed === undefined) return undefined

      // DECLARED-NOT-BOUND (review finding B5, 2026-11-05). Only `instanceId`
      // and `templateId` are read from the row's Member descriptor. `teamId`
      // and `instanceGeneration` come from the ROW-CONFIG declaration, not from
      // a live TeamDomain row or a host generation stamp, so they are consumed
      // as DECLARED values: `compileMemberPolicy` treats the identity as trusted
      // because it is not inferred from argv/cwd/UI, NOT because this module
      // verified it against the live Team. A stale declared generation is
      // therefore not detectable here; the type name `TrustedMemberIdentity`
      // means "consumed verbatim by the compiler", not "bound to the live Team".
      const identity: TrustedMemberIdentity = Object.freeze({
        teamId: plan.teamId,
        memberInstanceId: descriptor.instanceId,
        templateId: descriptor.templateId,
        instanceGeneration: managed.instanceGeneration,
      })
      const policy = compileMemberPolicy({
        trustedMember: identity,
        boundBlueprint: { teamId: plan.teamId, blueprint: plan.blueprint },
        effectiveAuthority: {
          revision: plan.authority.revision,
          memberInstanceId: descriptor.instanceId,
          instanceGeneration: managed.instanceGeneration,
          admitted: plan.authority.admitted,
        },
      })
      if (!policy.ok) {
        refuse(
          'MEMBER_POLICY_UNAVAILABLE',
          `Member '${descriptor.instanceId}' (template '${descriptor.templateId}') could not compile its ceiling`
          + ` (${policy.code}: ${policy.detail}); a declared realm never mounts on an uncompiled policy`,
          policy.path,
        )
      }
      const compiledPolicy: MemberPolicy = policy.value
      const bindings: A5sfRealmBinding[] = managed.restrictions.map((restriction) => {
        const effective = compileEffectiveIo(compiledPolicy, restriction, {
          memberIdentity: identity.memberInstanceId,
          callId: `a5sf-product-realm:${identity.memberInstanceId}:${restriction.bindingIdentity}`,
          policyRevision: compiledPolicy.revision,
          toolBindingIdentity: restriction.bindingIdentity,
          // Approval never widens a hard ceiling, so the realm compiles the
          // intersection with the UN-approved input. The approval authority is
          // Alpha.4, at call time, and stays there.
          approvedOnce: false,
        })
        if (!effective.ok) {
          refuse(
            'MEMBER_POLICY_UNAVAILABLE',
            `ToolBinding '${restriction.bindingIdentity}' of Member '${identity.memberInstanceId}' could not compile`
            + ` its effective lane (${effective.code}: ${effective.detail})`,
            effective.path,
          )
        }
        // ROUND 76 — A PROCESS-CLASS BINDING HAS NO IO REALM, AND MUST NOT PRETEND TO ONE.
        //
        // `confined-subprocess` is executed by the Member's own confined process face (the PTY
        // backend; its policy is the compiled CEILING, see `a5sf-governed-realm.mjs`). A ToolBinding
        // realm in this composition isolates `fs` only — it cannot confine a shell, and
        // `mountNativeToolModules` refuses a `terminals`/`subprocess`-consuming module on a binding
        // realm by design (`ToolBindingRealm.faces`). Handing it the tool's name anyway would route
        // the shell to a realm that cannot host it, which is a refusal with the wrong cause.
        //
        // So the declaration is judged by what it can actually SHRINK: a lane equal to the Member
        // ceiling is the only representable one (the shell already runs on that lane) and it keeps
        // its authorization/execution facts for admission, while `mountA5sfRealm` mounts no IO realm
        // for it. A lane that would be NARROWER than the ceiling is refused here: nothing in this
        // composition would enforce it on the shell, and mounting the binding as if it did is the
        // silent widening this assembler exists to prevent.
        const processClass = restriction.execution?.executionBoundary === 'confined-subprocess'
        if (processClass) {
          const laneOf = (lane: { readonly mode: string; readonly allow: readonly string[]; readonly ask: readonly string[]; readonly deny: readonly string[] }): string =>
            JSON.stringify([lane.mode, [...lane.allow], [...lane.ask], [...lane.deny]])
          const effectiveLane = effective.value as EffectiveIoPolicy
          const narrower = laneOf(effectiveLane.read) !== laneOf(compiledPolicy.read)
            || laneOf(effectiveLane.write) !== laneOf(compiledPolicy.write)
            || effectiveLane.network.access !== compiledPolicy.network.access
          if (narrower) {
            refuse(
              'REALM_DECLARATION_INVALID',
              `ToolBinding '${restriction.bindingIdentity}' of Member '${identity.memberInstanceId}' declares a`
              + ' process-class execution boundary AND an IO lane narrower than the Member ceiling; the shell'
              + ' executes on the confined process face, whose policy is the CEILING, so the narrower lane'
              + ' would be a claim no code path enforces — declare the ceiling lane (read/write all, network'
              + ' allow) or drop the binding instead of shipping an unenforced narrowing',
              `${restriction.bindingIdentity}.io`,
            )
          }
        }
        return Object.freeze({
          identity,
          toolBindingIdentity: restriction.bindingIdentity,
          // The CENTRE joins a call to this binding by tool NAME; the identity string is
          // `<owner>/<name>` and splitting it would be parsing policy.
          ...(restriction.toolName === undefined ? {} : { toolName: restriction.toolName }),
          effective: effective.value as EffectiveIoPolicy,
          // EXECUTION authority, carried from the SAME toolBindings entry the lanes came from. It is
          // not re-derived and not a lane: the admission point decides a process-class call on it.
          ...(restriction.authorization === undefined ? {} : { authorization: restriction.authorization }),
          ...(restriction.execution === undefined ? {} : { execution: restriction.execution }),
        })
      })
      return Object.freeze({
        members: Object.freeze([{ identity, policy }]),
        ...(managed.restrictions.length === 0 ? {} : { bindings: Object.freeze(bindings) }),
      })
    },
  })
}
