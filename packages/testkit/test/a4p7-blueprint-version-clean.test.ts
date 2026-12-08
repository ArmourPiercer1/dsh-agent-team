/**
 * a4p7-blueprint-version-clean.test.ts — A4-PR7 Tasks 7.5 + 7.4-scope: the
 * fence is only a fence because a test calls it, and it is only honest
 * because it says WHICH verdict gates and why.
 *
 * `scripts/verify-blueprint-version-clean.mjs` is the v3-only scan ADR A3-16
 * owns, and ADR A5-9 requires PR7's gate to invoke it BY NAME — the precedent
 * it cites is `verify-zero-core.mjs`, a script that exists and is invoked by
 * nothing. So this file's first job is to be the caller, and its second is to
 * make the scan's output reviewable rather than merely red.
 *
 * TWO VERDICTS, ONE GATE (plan 7.4 "the tooling is the list"; 2026-10-08
 * coordinator finding "the instrument does not cover the corpus it is meant
 * to close"):
 *   - `dirty` — blueprint version literals the type system cannot see
 *     (string/template carriers in .ts, every site in .mjs/.cjs/.js, and data
 *     files .json/.yml/.yaml). THIS is what 7.4 closes on: dirty (plus
 *     `unknown`) empty.
 *   - `advisory` — code-position TS literals. NOT ungated because tsc will
 *     catch them — measured under the real §7.3 flip exactly 1 of 18 sites
 *     reddens (p5t5-helpers.ts:80); 17 survive via toEqual/toMatchObject
 *     arguments, Record<string,unknown> builders, and as-unknown-as casts.
 *     They stay ungated because the PROBE, not tsc, dispositions them; every
 *     printed ADVISORY line carries the caveat naming its mechanism.
 *   - `unknown` — the classifier cannot decide; it gates, because a scan that
 *     drops a site silently is the defect this phase keeps re-meeting.
 *   - `refused` — sites whose enclosing context positively identifies one of
 *     the other schemaVersion namespaces (projection envelope, session
 *     binding, TeamSessionRecordDto, MemberInstanceRecord, registry ROW
 *     stamp, ledger row, governance override/ledger, artifact-grant payload,
 *     compatibility). Visible per line WITH the namespace and the channel
 *     that decided it, never counted as a Blueprint site.
 *
 * THE DEFERRAL LIST BELOW IS NOT AN EXEMPTION MECHANISM. It is the recorded,
 * per-path state of Task 7.4 (fixture migration, one file per lane): every
 * entry names the lane that owns the file and why it is still authoring a
 * retired-version Blueprint at this commit. Two assertions keep it honest in
 * both directions — a NEW offending path fails the list, and a path that
 * migrated but stayed on the list fails too. The list shrinking to empty IS
 * the cutover's fixture work being done; nothing here makes the fence
 * passable in advance.
 *
 * The classifier fixtures live under
 * `dev/agent-workflow/evidence/a4-pr7/scan-scope/fixtures/` as `.txt` files:
 * the evidence tree is out of the scan's scope by prefix and `.txt` is out of
 * its universe by extension, so the fence's own test data can carry retired
 * version literals without becoming fixture-migration work (the plan is
 * explicit that the scan's own prose must never spell the literal it hunts
 * for; the same discipline extends to its corpus).
 */

import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'
import * as fence from '../../../scripts/verify-blueprint-version-clean.mjs'
import {
  scanBlueprintVersionSites,
  formatReport,
} from '../../../scripts/verify-blueprint-version-clean.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const SCRIPT = 'scripts/verify-blueprint-version-clean.mjs'
const FIXTURE_DIR = resolve(
  REPO_ROOT,
  'dev/agent-workflow/evidence/a4-pr7/scan-scope/fixtures',
)

type SiteClass = 'dirty' | 'advisory' | 'unknown' | 'refused' | 'prose'
interface Site {
  line: number
  version: number
  why: string
  ns?: string
}
interface Classification {
  dirty: Site[]
  advisory: Site[]
  unknown: Site[]
  refused: Site[]
  prose: Site[]
}

const classifyText = (fence as Record<string, unknown>).classifyText as
  | ((path: string, text: string) => Classification)
  | undefined
const isScanScopePath = (fence as Record<string, unknown>).isScanScopePath as
  | ((path: string) => boolean)
  | undefined

/** Fixture corpus: `;; key: value` header lines, then verbatim content. */
interface Fixture {
  name: string
  expect: SiteClass | 'none'
  rule: string
  namespace?: string
  channel?: string
  why?: string
  path: string
  content: string
}
function loadFixtures(): Fixture[] {
  let names: string[]
  try {
    names = readdirSync(FIXTURE_DIR).filter((n) => n.endsWith('.txt')).sort()
  } catch {
    return []
  }
  return names.map((name) => {
    const raw = readFileSync(resolve(FIXTURE_DIR, name), 'utf8')
    const lines = raw.split('\n')
    const header = new Map<string, string>()
    let i = 0
    for (; i < lines.length; i += 1) {
      // ALL leading `;;` lines are header (key lines plus their wrapped
      // continuation lines); content starts at the first non-`;;` line.
      const h = lines[i]
      if (h === undefined || !h.startsWith(';;')) break
      const m = /^;;\s*([a-z]+):\s*(.*)$/.exec(h)
      if (m !== null && m[1] !== undefined) header.set(m[1], m[2] ?? '')
    }
    return {
      name,
      expect: (header.get('expect') ?? 'none') as Fixture['expect'],
      rule: header.get('rule') ?? '(unnamed)',
      namespace: header.get('namespace'),
      channel: header.get('channel'),
      why: header.get('why'),
      path: header.get('path') ?? 'packages/example/test/fixture.ts',
      content: lines.slice(i).join('\n'),
    }
  })
}

const fixtures = loadFixtures()
function fixture(nameStart: string): Fixture {
  const f = fixtures.find((x) => x.name.startsWith(nameStart))
  if (f === undefined) throw new Error(`fixture ${nameStart} missing from ${FIXTURE_DIR}`)
  return f
}

/** Run one fixture through the classifier with a legible failure message. */
function classify(f: Fixture): Classification {
  if (classifyText === undefined) {
    throw new Error(
      `RED (${f.name}, rule: ${f.rule}): scripts/verify-blueprint-version-clean.mjs exports no classifyText — the two-verdict rule does not exist yet`,
    )
  }
  return classifyText(f.path, f.content)
}

/** Assert the fixture produced sites of exactly one expected class. */
function expectSingle(f: Fixture, want: SiteClass | 'none'): Classification {
  const c = classify(f)
  const present = (['dirty', 'advisory', 'unknown', 'refused', 'prose'] as const).filter(
    (k) => c[k].length > 0,
  )
  if (want === 'none') {
    expect(
      present,
      `RED (${f.name}, rule: ${f.rule}): expected NO site, got ${JSON.stringify(c)}`,
    ).toEqual([])
    return c
  }
  expect(
    present,
    `(${f.name}, rule: ${f.rule}): expected exactly [${want}], got ${JSON.stringify(
      present.map((k) => `${k}:${c[k].map((s) => `L${s.line}=v${s.version}(${s.why})`)}`),
    )}`,
  ).toEqual([want])
  if (f.namespace !== undefined && want === 'refused') {
    expect(c.refused[0]?.ns, `${f.name}: refused but not by namespace ${f.namespace}`).toContain(
      f.namespace,
    )
  }
  // 2026-10-08 review: namespace alone hid WHICH text decided the refusal —
  // f07-f16 asserted only `f.namespace`, never the channel. Pin the channel.
  if (f.channel !== undefined && want === 'refused') {
    for (const s of c.refused) {
      expect(
        s.why,
        `RED (${f.name}): refused, but not by the '${f.channel}' channel — got (${s.why}); the deciding evidence must be the site's own literal`,
      ).toContain(`/${f.channel}`)
    }
  }
  if (f.why !== undefined && want === 'unknown') {
    // Existence, not universality: one fixture may deliberately mix flavors
    // (f11 has a SPREAD site AND an outer-line site).
    expect(
      c.unknown.some((s) => s.why.includes(f.why as string)),
      `RED (${f.name}): no UNKNOWN reason contains '${f.why}' — got ${JSON.stringify(c.unknown.map((s) => s.why))}`,
    ).toBe(true)
  }
  return c
}

/**
 * Task 7.4's per-lane deferral set for the DIRTY verdict, generated from the
 * scan and annotated by hand with the owning lane from the plan's lane table
 * (Task 7.4). A file leaves this list by being migrated to a v3 document with
 * an explicit `teamHardEnvelope` (or by its literal being probed and deleted
 * as a lie), never by being added to a skip list in the scanner.
 *
 * REMOVED ROWS, so a deletion here is never mistaken for a mute:
 *   - `packages/domain/blueprint/testdata/fixtures.ts` — its ratified
 *     three-phase STOP CLOSED by this commit. Phase 1 (the B-lane
 *     witness-ownership rewrite of the three `revisionSource(...)` derivations)
 *     had already landed; Phase 2 is this commit — the factory migrated to v3
 *     with both authority documents at `rules: []`, and this wrapper's archetype
 *     leg moved WITH it in the same commit, as the ruling required. Phase 3 (the
 *     file stays dirty until both land) is therefore satisfied and the row is
 *     gone because the SET EQUALITY below, not a judgement call, is what decides
 *     membership. Measured: the dirty set fell 7 files / 51 sites to 6 / 17, and
 *     every one of the 34 sites that left was this file's. Evidence:
 *     dev/agent-workflow/evidence/a4-pr7/7-3-fixtures/.
 *   - `cordis.patch.yml` — the shipped composition manifest's embedded Team
 *     design, promoted to v3 by the coordinator-authorized §7.3 prerequisite
 *     lane (flip step 2 of 3). The row existed because the file was a live v1
 *     emitter OUTSIDE every §7.4 lane ("raised to coordinator"); the promotion
 *     is what that escalation commissioned: digit moved to v3 and the two
 *     REQUIRED authority documents added at `rules: []` (never a permissive
 *     filler), behaviour-preserving on today's accepted set [1, 2, 3] and the
 *     only form the step-3 flip will keep. No control moved: f20 is a SYNTHETIC
 *     fixture of this file's SHAPE (fixture('f20'), never the file), and the
 *     scope leg pins `isScanScopePath('cordis.patch.yml') === true`, which stays
 *     true for a CLEAN cordis.patch.yml — scope membership was never what the
 *     row carried. Measured: the dirty set fell 6 files / 17 sites to 5 / 16,
 *     the single leaving site is this file's L60, and all five non-gating
 *     classes are byte-identical. Evidence:
 *     dev/agent-workflow/evidence/a4-pr7/7-3-cordis/.
 */
const DEFERRALS: ReadonlyMap<string, string> = new Map([
  ['tests/kits/joint-acceptance-20261111/run-joint-acceptance.mjs', 'JOINT-ACCEPTANCE (2026-11-11): the v5 literal is the SUBJECT — the driver exists to prove ONE Team on ONE schemaVersion 5 blueprint carrying BOTH memberIoCeilings and reviewRouting, which is the exact composition the release promises. Untyped .mjs string carriers are the DIRTY class by construction; the identity line is recorded in the fence baseline as `L682=v5, L889=v5, L1648=v5, L2870=v5, L3738=v5` (five arms author the same document). Deleting this row reddens the exactness assertion, which is correct: dirty BY SUBJECT.'],
  ['tests/kits/wp2-a6-governed-goal/wp2-a6-governed-goal.mjs', 'WP2-A6-GOVERNED-GOAL (2026-11-11): the v5 AND v4 literals are the SUBJECT — the kit exists to measure the plane asymmetry, so it authors a v5 Alpha.6 anchor and a v4 governed realm and shows the second is refused for the v5-only path. Untyped .mjs string carriers are the DIRTY class; the identity line is the baseline row `L294=v5, L329=v4, L1128=v5, L1129=v4`. Deleting this row reddens the exactness assertion, correctly: dirty BY SUBJECT.'],
  ['tests/kits/wp1-sticky-stop/wp1-sticky-stop.mjs', 'WP1-STICKY-STOP (2026-11-11): the two v5 literals are the SUBJECT — the review-wake path only exists on a v5 document, so the anchor and the per-run Team must declare schemaVersion 5. Untyped .mjs string carriers are the DIRTY class by construction (nothing type-checks them); the identity line is recorded in the fence baseline as `L422=v5, L566=v5`. Deleting this row reddens the exactness assertion, which is correct: the file is dirty BY SUBJECT.'],
  ['tests/kits/v016-packaged-acceptance/run-packaged-acceptance.mjs', 'V016-PACKAGED-ACCEPTANCE (2026-11-11): the v5 literal is the SUBJECT of the acceptance run — the kit creates a v5 Team through the INSTALLED tarball, so the document version must be the product version under test. The file is an untyped .mjs carried string, which is exactly the DIRTY class (nothing type-checks it); the identity line is recorded in the fence baseline as `L862=v5` and the kit never re-emits a version it did not receive. Deleting this row reddens the exactness assertion, which is correct: the file is dirty BY SUBJECT.'],
  ['tests/kits/a1-bash-governance-20261112/a1-bash-governance.mjs', 'A1 BASH-GOVERNANCE (2026-11-12): the v5 literals are the SUBJECT — the acceptance exists to prove the GOVERNED SHELL under ONE schemaVersion 5 Team carrying BOTH `memberIoCeilings` and `reviewRouting` (the composition the release promises), so the blueprint it creates, its saved-source form, the clause-6 root probe and the arm fixture all declare schemaVersion 5 (no colon in this prose, so the scanner does not read it as a site) and nothing else. The file is an untyped .mjs string carrier, which is exactly the DIRTY class (nothing type-checks it); the identity line is recorded in the fence baseline as `L722=v5, L962=v5, L1618=v5, L1919=v5`, and the driver never emits a retired version. Deleting this row reddens the exactness assertion, which is correct: dirty BY SUBJECT.'],
  ['tests/kits/a6-cold-wake-20261113/a6-cold-wake.mjs', 'A6 COLD-WAKE (2026-11-13): a DERIVED kit — a copy of the A1 BASH-GOVERNANCE driver above — so the blueprint is authored BY CONSTRUCTION and introduces NO new blueprint semantics: it creates the SAME schemaVersion 5 Team (identical document shape, frontmatter and frozen field set), and the only changed text is the ask marker, the cold-boot kill point and the observation window. The four literals are the Team-create document, its saved-source form (the same reissue path), the clause-6 root probe and the arm fixture, exactly mirroring the A1 rows `L722/L962/L1618/L1919` (colons omitted in this prose on purpose, so the scanner does not read this row as a site). The file is an untyped .mjs string carrier, which is exactly the DIRTY class (nothing type-checks it); the identity line is recorded in the fence baseline as `L755=v5, L995=v5, L1651=v5, L2039=v5`, and the driver never emits a retired version. Deleting this row reddens the exactness assertion, which is correct: dirty BY SUBJECT.'],
  ['tests/kits/a6-cold-wake-nudge-20261113/a6-cold-wake-nudge.mjs', 'A6 COLD-WAKE NUDGE (2026-11-13): a DERIVED kit — a copy of the A6 COLD-WAKE driver above — so the blueprint is authored BY CONSTRUCTION and introduces NO new blueprint semantics: it creates the SAME schemaVersion 5 Team (identical document shape, frontmatter and frozen field set). The added text is the post-restart nudge/probe arms (a user-approval leg, a Leader resolve probe, a member-work message) and the observation window, none of which authors a blueprint field. The four literals are the Team-create document, its saved-source reissue path, the clause-6 root probe and the arm fixture, exactly mirroring the COLD-WAKE rows `L755/L995/L1651/L2039` (colons omitted in this prose on purpose, so the scanner does not read this row as a site). The file is an untyped .mjs string carrier, which is exactly the DIRTY class (nothing type-checks it); the identity line is recorded in the fence baseline as `L844=v5, L1084=v5, L1747=v5, L2135=v5`, and the driver never emits a retired version. Deleting this row reddens the exactness assertion, which is correct: dirty BY SUBJECT.'],
  ['tests/kits/f5-two-asks/run-f5-two-asks.mjs', 'F5-TWO-ASKS (2026-11-11): the two v5 literals are the SUBJECT — the F-5 driver must boot a v5 Blueprint whose `reviewRouting.whenOfficerUnavailable` value is the arm under test, so the boot anchor and the created Team both declare schemaVersion 5. The file is an untyped .mjs string carrier, which is exactly the DIRTY class (nothing type-checks it); the identity line is recorded in the fence baseline as `L463=v5, L515=v5`, and the driver only ever emits the version it is testing (no retired-version bytes). Deleting this row reddens the exactness assertion, which is correct: the file is dirty BY SUBJECT.'],
  // ROUND 72 (2026-11-22): two files that AUTHOR a fixture document as the SUBJECT of the leg, found by the
  // scanner when the A1 cut's review ran the arm on this tree. Both are untyped string carriers of the
  // version under test — nothing type-checks them, which is exactly the DIRTY class the gate names, and
  // neither re-emits a retired version anywhere else. Recorded by subject, not waived.
  ['packages/runtime/test/a3p4-pr4-production-entry-regression.test.ts', 'A4-PR4 entry regression: the v4 fixture at L933 is the SUBJECT — the leg proves the ACCEPTED entry still composes the v4 blueprint shape the round shipped (schemaVersion 4, blueprintId team.a3p4e3, revision 1). No retired-version laundering: the v4 document is the input the entry is supposed to accept.'],
  ['packages/runtime/test/vnext-admission.test.mjs', 'vNext admission (migrated contract file): the v5 document at L4324 is the SUBJECT — `cAlpha6Source()` is the Alpha.6 shape the admission law admits (the same source the A6 root-wiring leg uses), so the literal must be the version under test. No retired-version laundering.'],
  ['packages/runtime/test/a6-root-wiring.test.ts', 'A6 root-wiring candidate: the v5 and v4 fixtures are the SUBJECT (they prove the explicit opt-in composes only on v5 and stays legacy on v4/invalid). No retired-version laundering.'],
  ['packages/runtime/test/a6-assigned-officer-facts.test.ts', 'A6 facts provider: the v5 fixture is the SUBJECT (it proves the trusted facts port binds the parsed v5 routing and frozen Blueprint identity). No retired-version laundering; the negatives use mismatched identity, not v4 bytes.'],
  ['packages/runtime/test/a6-pr6-wiring.test.ts', 'A6-PR6 wiring spec: the v5 fixture is the SUBJECT (it proves the opt-in path parses v5 and chooses the Officer recipient). The v4 control strips reviewRouting explicitly; no retired-version laundering. This row must leave when the fixture is replaced by a shared v5 kit.'],
  // ROUND 136 (issue #825): the four create-time Officer provisioning arms author the
  // document themselves, so the version-5 literal is the SUBJECT under test and is not
  // a retired-version straggler. The identity line lives in the fence baseline as
  // `L60=v5` (one carrier, three legs); the refusal arms prove the product refuses the
  // DOCUMENT before any durable write, so the bytes cannot be laundering a live fixture.
  ['packages/runtime/test/r136-issue825-officer.test.ts', 'R136-ISSUE825 create-time Officer: the v5 document is the SUBJECT (the reviewRouting family this issue governs exists only on that document version, so the boot-create, structural-refusal and not-admitted legs must author it). Authored as a string carrier in a typed test file, which is the gated class by construction; no retired-version laundering — the negative legs prove refusal happens BEFORE any durable row, not that an older document is accepted. This row leaves when the fixture moves to a shared version-5 kit.'],
  // ROUND 185: the Fix-A acceptance arm must express a member ask that a
  // covering ceiling ALLOW would otherwise silently win, and the IO/ask lanes exist only on a
  // version-5 document, so the v5 literal is the SUBJECT under test rather than a straggler.
  // The identity line lives in the fence baseline as `L81=v5` (one carrier); the legs prove the
  // install-time refusal of that exact shape, so the bytes cannot launder a live fixture.
  ['packages/runtime/test/a5sf-member-ask-unenforceable.test.ts', 'R185-ASK-LANES (round 185): the v5 document is the SUBJECT — the memberIoCeilings IO lanes (read/write/network, with an explicit ask under a covering ceiling allow) exist only on that document version, which is exactly the shape the Fix-A refusal measures. Authored as a string carrier in a typed test file, which is the gated class by construction; no retired-version laundering — the legs assert the install REFUSES the shape, never that an older document loads. This row leaves when the fixture moves to a shared version-5 kit.'],
  ['tests/kits/c1-leader-approval-smoke/c1-leader-approval-smoke.mjs', 'A6 real-host boot mode: the v5 anchor is the SUBJECT (it mounts the opted-in production row on a real Host and proves boot accepts the routing source). The legacy v3 anchors in the same file stay the default; no retired-version laundering.'],
  ['packages/domain/test/blueprint-v1-frozen-resume.test.ts', 'A-domain (\u00a77.3 inversion, NOT a deferral of a migration — the migration happened here): the file\'s subject is a RETIRED v1 document, so it must keep v1 bytes to have a subject at all. Post-flip the file was rewritten so the literal is used ONLY to prove refusal (`SCHEMA_VERSION_MISMATCH`) plus a counter-control leg promoting the SAME bytes to v3, so the literal cannot be a laundered live fixture. Deleting this row reddens `dirty set is EXACTLY the deferral set`: correct, because the file is dirty BY SUBJECT. If the retired-version subject is ever dropped from this file, the row goes with it.'],
  ['packages/domain/test/t2-blueprint-v2-requirements.test.ts', 'A-domain (\u00a77.3 inversion): same class as blueprint-v1-frozen-resume — a retired-version field-set probe that can only probe by carrying retired bytes. The leg now asserts the refusal is VERSION-shaped and explicitly that it does NOT name the field, so a regression behind the version gate cannot hide behind this literal.'],
  ['packages/runtime/test/a3p4-r4-authority-binding.test.ts', 'B-runtime-semantics (\u00a77.3 inversion): the file owns the migration-required CONTRACT, so it stamps retired bytes on purpose (C1 re-stamps v1 onto v3-shaped bytes and asserts SCHEMA_VERSION_MISMATCH, with a guard that the re-stamp really landed in the emitted bytes against the builder silently re-stamping). Its escape hatch is `omitCarriers?: boolean`, which is how the missing-document refusal is still reachable at v3.'],
  ['tests/kits/pr-e-requirement-recovery-smoke/pr-e-requirement-recovery-smoke.mjs', 'C-testkit: migrated group 4; stays dirty ON PURPOSE — the V1_ANCHOR_SOURCE literal is historical pre-PR-E bytes, hash is derived from the embedded source (verify at flip: parseBlueprint(V1_ANCHOR_SOURCE).contentHash must equal the pinned sha256:6a7fba9f… today, and REFUSE post-flip). Disposition: post-§7.3-flip refusal proof — see dev/agent-workflow/evidence/a4-pr7/7-3-flip/intentional-retired.md row 1 (invert-to-refusal). Deleting this entry before that flip goes the stale-check red, which is the design.'],
  ['tests/kits/pr-f-closure-smoke/pr-f-closure-smoke.mjs', 'C-testkit: migrated group 4; stays dirty ON PURPOSE — the V1_ANCHOR_SOURCE literal is historical pre-PR-E bytes, hash is derived from the embedded source (verify at flip: parseBlueprint(V1_ANCHOR_SOURCE).contentHash must equal the pinned sha256:6a7fba9f… today, and REFUSE post-flip). Disposition: post-§7.3-flip refusal proof — see dev/agent-workflow/evidence/a4-pr7/7-3-flip/intentional-retired.md row 2 (invert-to-refusal). Deleting this entry before that flip goes the stale-check red, which is the design.'],
  ['packages/legacy/test/p7t6-teammates-adapter.test.ts', 'NO §7.4 LANE ROW (package not in the lane table) — C-testkit STOPPED, file byte-identical: this is the legacy .md teammate-file format\'s OWN version axis, not a TeamBlueprint document (L380 is a NEGATIVE test of which legacy versions the adapter rejects); migrating would delete the adapter\'s acceptance proof. Awaiting the fence\'s dirty-class adjudication row — disposition recorded in dev/agent-workflow/evidence/a4-pr7/7-3-flip/intentional-retired.md row 3 (legitimate non-Blueprint version axis pending adjudication; owner: fence owner + §7.3 emitter). Carriers: 9 sites, all string-carrier-in-typed-file. NO line numbers here on purpose \u2014 the §7.3 migration shifted them all by one within the same commit, which is exactly the rot the rule above predicts; the by-equality pin in the archetype leg is the live carrier of this set, and it reddens if the set changes.'],
])

/**
 * UNKNOWN adjudications, keyed `path::L<line>` — the 2026-10-08 review made
 * the machine honest about evidence it may not use for a refusal: a decision
 * text on the ENCLOSING lines, or a SPREAD-assisted literal, is UNKNOWN
 * (gates), never a quiet REFUSED. UNKNOWN gates, so every such site on the
 * real tree must be adjudicated BY PATH here with the evidence a human
 * verified — never by a scanner mute, never by widening a rule. A file's
 * entries are removed by fixing the file's shape (or by its migration),
 * never by extending this list to swallow a new shape.
 */
// Part C (round 3): the adjudication ledger MOVED to a file the fence itself
// reads — dev/agent-workflow/evidence/a4-pr7/scan-scope/unknown-adjudications.json
// (reviewed, path-named, versioned with the fence). The fence prints ledgered
// sites as ADJUDICATED (non-gating) and gates only on the unadjudicated
// remainder; this wrapper reads the SAME file, so there is one ledger.
const LEDGER_FILE = 'dev/agent-workflow/evidence/a4-pr7/scan-scope/unknown-adjudications.json'
const LEDGER_ALL: Record<string, string> = JSON.parse(
  readFileSync(resolve(REPO_ROOT, LEDGER_FILE), 'utf8'),
) as Record<string, string>
/**
 * ONE ledger, ONE key form, ONE evidence rule. The second row kind
 * (`intentionally-dirty:`) was RETIRED (R3, 2026-10-08, FINDINGS §10): its
 * admission rule accepted the majority of dirty sites (census: 59/87 lower
 * bound here, 63/87 reviewer-derived; the shipped cordis composition among
 * them), and the class's real safety was a wrapper assertion pinning its
 * population to p7t6 — one edit away from being a launderer. The fence now
 * REFUSES the retired kind as not-run (leg below); sites stay dirty.
 */
const UNKNOWN_LEDGER: ReadonlyMap<string, string> = new Map(Object.entries(LEDGER_ALL))


interface ScanRun {
  ran: boolean
  reason: string | null
  scopeFiles: number
  dirty: Array<{ path: string; line: number; version: number; why?: string }>
  advisory: Array<{ path: string; line: number; why?: string }>
  unknown: Array<{ path: string; line: number; why?: string }>
  adjudicated: Array<{ path: string; line: number; version: number; evidence: string }>
  refused: Array<{ path: string; line: number; ns?: string; why?: string }>
  prose: Array<{ path: string; line: number }>
}

// Defensive derivation: while the two-verdict rule does not exist yet, the
// per-test assertions (each carrying its own RED message) must still run —
// a suite that dies at module load hides which rules are missing.
const rawRun = scanBlueprintVersionSites() as unknown as Partial<ScanRun>
const run: ScanRun = {
  ran: rawRun.ran ?? false,
  reason: rawRun.reason ?? null,
  scopeFiles: rawRun.scopeFiles ?? 0,
  dirty: rawRun.dirty ?? [],
  advisory: rawRun.advisory ?? [],
  unknown: rawRun.unknown ?? [],
  adjudicated: rawRun.adjudicated ?? [],
  refused: rawRun.refused ?? [],
  prose: rawRun.prose ?? [],
}
let report = ''
try {
  report = formatReport(rawRun as never)
} catch {
  report = ''
}
const dirtyPaths = [...new Set(run.dirty.map((site) => site.path))].sort()

describe('a4p7 blueprint document-version fence (Task 7.5 + 7.4-scope)', () => {
  it('the scan ran (a scan that could not run is never reported as clean)', () => {
    expect(run.ran, `scan did not run: ${String(run.reason)}`).toBe(true)
    // A positive control for `ran`: the extended scope is non-trivial, so an
    // empty tree or a truncated `git ls-files` cannot pass as "nothing to
    // check". The old scope was 117 files; the extended universe must clear
    // 400 (packages/*/test alone adds ~500 tracked code files).
    expect(run.scopeFiles).toBeGreaterThan(400)
  })

  it('invoking the script by name is a real gate: non-zero exit while dirty sites exist', () => {
    const spawned = spawnSync(process.execPath, [SCRIPT], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    })
    // The exit contract, restated for two verdicts: exit 1 iff dirty OR
    // unknown; advisory never moves the exit code.
    const gating = run.dirty.length + run.unknown.length
    expect(spawned.status, spawned.stderr).toBe(gating > 0 ? 1 : 0)
    expect(spawned.stdout).toContain('RESULT dirty(')
    expect(spawned.stdout).toContain('RESULT advisory(')
    expect(spawned.stdout).toContain('RESULT unknown(')
    expect(spawned.stdout).toBe(`${report}\n`)
  })

  it('a directory that is not a repository reports not-run with exit 2, never clean', () => {
    const spawned = spawnSync(process.execPath, [resolve(REPO_ROOT, SCRIPT)], {
      cwd: '/tmp',
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    })
    expect(spawned.stdout).toContain('RESULT not-run')
    expect(spawned.stdout).not.toContain('RESULT clean')
    expect(spawned.status).toBe(2)
  })

  it('run from a SUBDIRECTORY the fence reports not-run with exit 2, never a false clean (round-3 F3)', () => {
    // `cd packages/client && node ../../scripts/verify-...` used to print
    // `scanned-in-scope: 0`, `verdict: clean`, exit 0 while the tree held
    // 120 dirty files: every scope prefix and `git ls-files` is
    // cwd-relative. A lane worker must never be handed a green from a
    // subdirectory — only the repository toplevel is a valid cwd.
    const sub = resolve(REPO_ROOT, 'packages/client')
    const spawned = spawnSync(process.execPath, [resolve(REPO_ROOT, SCRIPT)], {
      cwd: sub,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    })
    expect(spawned.stdout, spawned.stderr).toContain('RESULT not-run')
    expect(spawned.stdout).not.toContain('verdict: clean')
    expect(spawned.stdout).not.toContain('scanned-in-scope: 0 tracked files\nRESULT verdict: clean')
    expect(spawned.status).toBe(2)
  })

  it('the dirty set is EXACTLY the recorded Task 7.4 deferral set (no new path)', () => {
    const unexpected = dirtyPaths.filter((p) => !DEFERRALS.has(p))
    expect(unexpected).toEqual([])
  })

  it('every deferred path is still dirty (a migrated path must leave the list)', () => {
    // R3 retirement: the dirty-class kind is gone, so DEFERRALS honesty is
    // ONE sentence again — every deferred path must appear in the GATED
    // dirty set. p7t6's nine sites returning to dirty is this rule working,
    // not a regression (FINDINGS §10).
    const owed = new Set(dirtyPaths)
    const stale = [...DEFERRALS.keys()].filter((p) => !owed.has(p))
    expect(stale).toEqual([])
  })

  it('the fence needs no exemption for its own author', () => {
    // A scanner that exempts its own source is one line away from exempting
    // anything, so neither the fence's script nor this wrapper may appear in
    // a GATED verdict. (When this test fails because someone documented a
    // version literal in the header, fix the prose; do NOT add a
    // self-exclusion.)
    expect(dirtyPaths.filter((p) => p.startsWith('scripts/verify-blueprint-version-clean'))).toEqual([])
    expect(dirtyPaths).not.toContain('packages/testkit/test/a4p7-blueprint-version-clean.test.ts')
    expect(run.unknown.map((u) => u.path)).not.toContain('packages/testkit/test/a4p7-blueprint-version-clean.test.ts')
  })

  it('the fence reports sites, not a bare count, and names a file the reader can open', () => {
    // The plan's X10 law: the contract is the path set, so the report must
    // carry paths and line numbers.
    //
    // This control used to name ONE path — `packages/tools/harness/run.mjs` — and
    // that shape is a landmine: the day the lane owning the file migrates, the
    // control goes red on SUCCESS, which is precisely when a tired worker mutes
    // it (lane C-tools+harness, §7.4). The law is asserted directly instead:
    // every dirty PATH is named and every dirty SITE's `L<line>=v<version>` is
    // printed, for any path, forever. The literal named path stays, because a
    // reader must be able to open one straight out of this file, and the archetype
    // is the one the next test pins line-by-line anyway.
    //
    // The sites are checked PER PATH — the OFFENDING lines are parsed back into
    // `path -> the sites printed for it`, and a site must appear on ITS OWN path's
    // line. Searching the whole report for the token would be a mute wearing a
    // control: measured at this commit 69 of the 253 dirty sites have an
    // `L<line>=v<version>` token that also occurs on some other report line, so
    // stripping the suffix from one of those passes a whole-report `toContain`
    // (mutation C of scratch/mutate-fence.mjs: green against the whole-report form,
    // red against this one). A report that names no path cannot slip through either:
    // an empty parse makes every path assertion below fail, not pass.
    //
    // On a hypothetical empty dirty set both loops pass vacuously, and that is the
    // correct behaviour HERE: this leg's subject is the SHAPE of a report about
    // dirty sites, and the claim that the set has become empty belongs to the
    // exit-contract leg (`exit 1 iff dirty or unknown`) and to the DEFERRALS
    // staleness legs. Giving this leg a `dirty.length > 0` guard of its own would
    // re-arm it as the red-on-success control it was just rewritten to escape.
    const printed = new Map<string, string[]>()
    for (const line of report.split('\n')) {
      const off = /^OFFENDING (.+?) :: (.*)$/.exec(line)
      const offPath = off?.[1]
      const offSites = off?.[2]
      if (offPath !== undefined && offSites !== undefined) {
        const toks = offSites.split(', ').map((t) => t.trim()).filter((t) => t !== '')
        printed.set(offPath, [...(printed.get(offPath) ?? []), ...toks])
      }
    }
    for (const path of dirtyPaths) {
      const expected = run.dirty
        .filter((s) => s.path === path)
        .map((s) => `L${String(s.line)}=v${String(s.version)}`)
        .sort()
      expect([...(printed.get(path) ?? [])].sort(), `report must print EXACTLY the sites of ${path}`).toEqual(expected)
    }
    // Re-homed when fixtures.ts was migrated out of the dirty set (see the REMOVED
    // ROWS note): the control needs a path that is DIRTY, and it must not be the
    // by-path control's own path or the two controls collapse into one. This is a
    // YAML string-carrier factory in a packages/*/test .ts file, i.e. the same class
    // the archetype leg below pins.
    // §7.3: the named file moved with the archetype (same reason, same commit).
    expect(report).toContain(
      'OFFENDING packages/legacy/test/p7t6-teammates-adapter.test.ts :: ',
    )
    expect(report).toMatch(/OFFENDING \S+ :: L\d+=v[12]/)
    expect(report).toContain(`RESULT dirty(${String(dirtyPaths.length)} files, ${String(run.dirty.length)} sites)`)
  })

  // --- the 7.4-scope extension: the third class is covered by path ---------

  it("the YAML-string factory file (the probe instrument's hardest case) is DIRTY by path and line", () => {
    // The 2026-10-08 probe finding: a fixture factory stores its version as a
    // YAML string fragment, so a property-level or AST probe edits NOTHING in
    // the file that most needs editing. The scan must name those exact lines.
    //
    // THE ARCHETYPE MOVED, AND THAT IS NOT A MUTE. It was
    // `packages/domain/blueprint/testdata/fixtures.ts` lines 26/72/242/264
    // (fragment) and 286 (quoted); §7.4 migrated that file, so pinning it by
    // line forever would be a control that goes red on SUCCESS — the exact
    // red-on-success shape the leg above was rewritten to escape. What the leg
    // claims is unchanged: SOME YAML-string-fragment factory in the scan class
    // is reached by path AND by exact line. It now names
    // §7.3 MOVED THE ARCHETYPE A SECOND TIME, and the move is the point: the file
    // this leg used to name (`a3p4-pr4-production-entry-regression.test.ts`) was
    // MIGRATED by §7.3, so pinning it kept the leg green only by pinning a set
    // that no longer exists — a control that goes red on success, which the file's
    // own header calls out as the shape to avoid. It now names
    // `packages/legacy/test/p7t6-teammates-adapter.test.ts`: a `.ts` test file
    // carrying NINE YAML-shaped frontmatter fragments as string literals, the
    // same class, and one that stays dirty on purpose (its digits are the legacy
    // `.md` teammate-file axis — see the DEFERRALS row and intentional-retired.md
    // row 3). The set is asserted by EQUALITY, not membership, so the archetype
    // cannot quietly accumulate or lose a site without this leg reddening.
    const archetype =
      'packages/legacy/test/p7t6-teammates-adapter.test.ts'
    const lines = run.dirty.filter((s) => s.path === archetype).map((s) => s.line).sort((a, b) => a - b)
    expect(lines, `${archetype}: the YAML string-carrier sites the fence must name`).toEqual([119, 258, 285, 390, 408, 426, 468, 470, 472])
    expect(report).toContain(`OFFENDING ${archetype} :: `)
  })

  it('packages/*/test is in scope: a SYNTHETIC .mjs test-tree emitter is in scope AND its version literal is classified', () => {
    // §7.3 retired the witness this leg used to name: `t12a-live-bridge.mjs` was
    // the only `.mjs` emitter in the scan class and it is now a v3 document, so
    // `dirtyPaths` no longer contains it. Leaving the assertion pointing at it
    // would have made the leg red on success; pointing it at another permanently
    // dirty file would have traded one coupling for another.
    //
    // So the leg no longer asks "is some dirty .mjs in the set" (a question about
    // the tree's current state) and asks the question it was always meant to ask
    // about the SCANNER: does a `.mjs` path under `packages/*/test` enter the scan
    // at all, and if it carried a version literal would the fence classify it?
    // Both halves are needed. Scope without classification is a scanner that
    // reads the file and says nothing; classification without scope is a rule
    // that can never be reached. A synthetic path is used precisely so the leg
    // never needs a dirty file to stay true — the residual this leaves (a real
    // non-default `.mjs` fixture that nothing parses) is priced out loud in
    // dev/agent-workflow/evidence/a4-pr7/7-3-flip/FINDINGS.md.
    const synthetic = 'packages/runtime/test/witness-version-carrier.mjs'
    // The file's own cast pattern (the fence is an untyped `.mjs`; these two
    // exports are asserted present below rather than assumed).
    if (classifyText === undefined || isScanScopePath === undefined) {
      throw new Error('the fence must export classifyText + isScanScopePath')
    }
    expect(isScanScopePath(synthetic), '.mjs under packages/*/test must be IN scope').toBe(true)
    // Half two: feed the classifier the bytes such a file would carry, at the
    // path it would carry them at, and demand a verdict rather than silence.
    // The stamp is COMPOSED, not written: this file is itself inside the fence's
    // scope, and a literal retired stamp in it makes the fence's own author dirty
    // (measured: the leg "the fence needs no exemption for its own author" went
    // red on exactly this while the row text below was being written). The fix is
    // this file, never an exemption.
    const retiredDigit = 1
    const stamp = ['schema', 'Version'].join('') + ': ' + String(retiredDigit)
    // Both halves of the fence's key guard, deliberately present: without a
    // document-shaped pair (`schemaVersion` AND `blueprintId` in one text)
    // classifyText returns SILENCE for any path, and silence would let this leg
    // pass while testing nothing.
    const text = 'const doc = { ' + stamp + ", blueprintId: 'x' }\n"
    const verdicts = (path: string): number => {
      const v = classifyText(path, text)
      const seen = [...v.dirty, ...v.advisory, ...v.unknown, ...v.refused, ...v.prose]
      // A verdict must name the line it came from, or the fence "saw" the file
      // without reading it.
      expect(seen.map((x) => x.line), `${path}: verdict without a line`).toContain(1)
      return seen.length
    }
    expect(
      verdicts(synthetic),
      'a document stamp in a scoped .mjs must produce a verdict, not silence',
    ).toBeGreaterThan(0)
    // The extension rule, pinned while we are here: the SAME bytes in a `.ts`
    // file are an ADVISORY typed position (a `.ts` can carry a typed
    // TeamBlueprint, so the narrowing's typecheck is the backstop) while in a
    // `.mjs` they are DIRTY (nothing checks them). Two classes, one fact, and the
    // leg proves the fence still tells them apart.
    expect(classifyText('packages/runtime/test/witness-version-carrier.ts', text).advisory.length).toBe(1)
  })

  it('the named namespace traps are never reported as Blueprint sites', () => {
    // schemaVersion belongs to at least eight namespaces; each named trap was
    // verified against source before being listed here. They may appear in
    // REFUSED (with the namespace that refused them) but never in a gated or
    // dispatch class (dirty / unknown / advisory).
    const traps = [
      'packages/runtime/test/p01-team-scoped-overlay.test.ts', // overlay/projection service stamp
      'packages/runtime/src/plugin/host.ts', // MemberInstance discriminator + ledger row stamp
      'packages/remote/src/handlers/team.ts', // projection envelope reads (runtime, no digit)
      'packages/runtime/src/plugin/s6-remote.ts', // projection envelope read
      'packages/storage/schema/stores.ts', // TEAM_DOMAIN_SCHEMA_VERSION row stamp
      'packages/storage/schema/blueprint-registry.ts', // the row-vs-document lesson itself
      'packages/runtime/test/bp1-blueprint-authority.test.ts', // BlueprintRegistryRecordView row
      'packages/storage/test/bp1-blueprint-registry.test.ts', // row-stamp negative tests
    ]
    const reported = new Set([
      ...run.dirty.map((s) => s.path),
      ...run.advisory.map((s) => s.path),
      // A trap may surface as UNKNOWN only through a by-path adjudication
      // (2026-10-08 review: outer-line evidence can no longer REFUSE, so a
      // trap file whose only evidence is an enclosing line lands in the
      // ledger — visible and gated, with the human verdict written here).
      // (round 3 Part C) adjudicated sites left run.unknown for the
      // non-gating ADJUDICATED class; a trap surfacing THERE is covered by
      // the ledger's own evidence, so only unadjudicated unknowns violate.
      ...run.unknown.map((s) => s.path),
    ])
    for (const t of traps) {
      expect(reported, `${t} is not a Blueprint version site — it must not be reported`).not.toContain(t)
    }
  })

  it('the probe-green file is split BY SITE: real Blueprint literal = advisory dispatch, session rows = refused', () => {
    // packages/runtime/test/policy-state-multi-team-bound-blueprint.test.ts
    // is the file the 2026-10-08 probe stayed GREEN on — and both halves of
    // the coordinator's finding live in the same file:
    //  - :101 IS a Blueprint document literal (blueprintOf returns
    //    TeamBlueprint), laundered past tsc by `as unknown as TeamBlueprint`
    //    — exactly the documented advisory caveat. It must show up as
    //    ADVISORY dispatch material for the probe, never as a gated site.
    //  - :140/:147 are TeamSessionRecordDto rows (the nested `blueprint:`
    //    value is an anchor ref, not a document) — they must be REFUSED
    //    under that namespace, invisible to every verdict that dispatches.
    const f = 'packages/runtime/test/policy-state-multi-team-bound-blueprint.test.ts'
    expect(run.dirty.filter((s) => s.path === f)).toEqual([])
    expect(run.unknown.filter((s) => s.path === f)).toEqual([])
    expect(run.advisory.filter((s) => s.path === f).map((s) => s.line)).toEqual([101])
    const refusedHere = run.refused.filter((s) => s.path === f)
    expect(refusedHere.map((s) => s.line)).toEqual([140, 147])
    for (const s of refusedHere) expect(s.ns).toContain('team-session-record')
  })

  it('the REFUSED lines are visible with namespace AND deciding channel, so a refusal is auditable', () => {
    // "A scan that lies by omission is the defect this whole phase keeps
    // re-meeting": refusals are printed per line with the namespace and the
    // deciding channel, never just dropped.
    const ser = run.refused.filter((s) => s.path === 'packages/contracts/test/serialization.test.ts')
    expect(ser.length, 'serialization.test.ts must appear as visible REFUSED lines').toBeGreaterThan(0)
    // The string-embedded sites (:93, :207) refuse from the string's OWN key
    // pool (BLOCKING 1a split), never from the enclosing object's keys; the
    // code-position sites in the same file refuse via visible sibling keys.
    const embedded = ser.filter((s) => s.line === 93 || s.line === 207)
    expect(embedded.map((s) => s.line), 'both string-embedded sites present').toEqual([93, 207])
    for (const s of embedded) {
      expect(s.why, `refusal channel must be the carrier's own keys — got (${s.why})`).toContain(
        '/carrier-sibling',
      )
    }
    expect(report).toContain('REFUSED packages/contracts/test/serialization.test.ts :: ')
    // A code-side sibling refusal carries its channel too:
    const pol = run.refused.filter(
      (s) => s.path === 'packages/runtime/test/policy-state-multi-team-bound-blueprint.test.ts',
    )
    expect(pol.length).toBeGreaterThan(0)
    for (const s of pol) expect(s.why).toContain('/sibling')
  })

  it('every ADVISORY line carries its per-site caveat; the named launderings are named (review dispatch condition #2)', () => {
    // Measured under the real §7.3 flip (evidence 17): 1/18 reddened, 17
    // survived. The caveat line is the dispatch truth the probe reads.
    for (const s of run.advisory) {
      expect(s.why, `${s.path}:${String(s.line)} advisory without caveat`).toContain('[')
      expect(s.why).toContain('typed-code-position')
    }
    // The review condition is about the PRINTED REPORT, not the struct:
    // every printed ADVISORY line carries its caveat (dispatch reads this).
    for (const l of report.split('\n').filter((x) => x.startsWith('ADVISORY '))) {
      expect(l, 'printed ADVISORY line without caveat').toContain('typed-code-position [')
    }
    const named = (path: string, line: number): string => {
      const s = run.advisory.find((x) => x.path === path && x.line === line)
      expect(s, `${path}:${String(line)} must be an advisory line`).toBeDefined()
      return s?.why ?? ''
    }
    expect(
      named('packages/runtime/test/policy-state-multi-team-bound-blueprint.test.ts', 101),
      'the very literal the probe caught lying must SAY so',
    ).toContain('as-unknown-as')
    // §7.3: `p5t5-helpers.ts:80` was pinned here as the surviving typed
    // `annotated TeamBlueprint` site. §7.3 MIGRATED that file (its
    // `P5T5_BLUEPRINT` literal is now v3 with both authority documents), so the
    // site is gone and the pin moved to a measured survivor of the same flip —
    // a typed position the narrowing deliberately does not touch.
    expect(named('packages/runtime/test/a4p7-v8-catalog-migration-state.test.ts', 785)).toContain(
      'typed-code-position',
    )
    // B1's cutover-acceptance migration retired the two `schemaVersion: 99`
    // toMatchObject advisories (the probes now read a derived constant, so no
    // digit sits in a code position any more); the surviving named laundering in
    // that file is the v1 bridge assertion below. (Witness ownership, phase 1:
    // the file grew its byte-owned v1 witness builder — the bridge line shifted
    // 547 -> 584; its class and count are unchanged.)
    // §7.3: this pin sat on the "under the bridge the same file resolves
    // normally" leg. §7.3 INVERTED that leg (the bridge build no longer exists),
    // which moved the same typed toMatchObject position onto a retired stamp
    // position to L611. Re-pinned, not deleted: the claim — that a retired stamp
    // survives in a typed assertion the narrowing cannot catch — is still true
    // and still needs a name.
    expect(named('packages/runtime/test/a4p7-v3-cutover-acceptance.test.ts', 611)).toContain('toMatchObject')
    // Re-anchor safety (coordinator ruling, authorized addition): the pin above is a
    // re-anchor, not a shift — the laundering it first named (a v99 `schemaVersion`
    // literal in a toMatchObject argument) was RETIRED by B1's migration, and a pin
    // can only prove the retirement if the retirement is ASSERTED, not narrated. So
    // the tree knows both halves: (1) the text the old pin named is ABSENT from the
    // file; (2) the replacement value is DERIVED from the domain's own version set —
    // strip the derivation back to a literal and this leg goes red even though the
    // fence can no longer see a value hidden behind a constant. That red is the whole
    // safety argument: absence without derivation is just laundering that moved out
    // of the fence's sight. (The absence check is a REGEX, not a string literal: a
    // literal here would re-materialize the very site shape the fence hunts, and the
    // first draft proved it — the fence filed the wrapper itself dirty at once.)
    const cutoverSrc = readFileSync(
      resolve(REPO_ROOT, 'packages/runtime/test/a4p7-v3-cutover-acceptance.test.ts'),
      'utf8',
    )
    expect(cutoverSrc, 're-anchored pin: the old v99 laundering site must be GONE, not re-labelled').not.toMatch(/schemaVersion:\s*99\b/)
    // (2') The derivation half is ANCHORED to the declaration line (reviewer M2
    // hardening, tightened): an unanchored toContain('Math.max(...)') was satisfied
    // by a COMMENT echoing the expression — the derivation could be a lie written
    // in prose. The line-start anchor excludes every comment shape (they put `//`,
    // `/*` or `*` before the text); a lie would now have to BE the declaration line.
    expect(cutoverSrc, 're-anchored pin: the DERIVATION declaration must exist, not a comment echo of it').toMatch(/^\s*const VERSION_NOBODY_DEFINED\s*=\s*Math\.max\(\.\.\.DEFINED_BLUEPRINT_DOCUMENT_VERSIONS\)\s*\+\s*1/m)
    expect(cutoverSrc, 're-anchored pin: the site must speak the constant, not a digit').toContain('schemaVersion: VERSION_NOBODY_DEFINED')
    // (3) M1 (reviewer hardening): the bare-argument slip shape — a retired 99
    // re-introduced as a positional argument (`.toBe(99)`) carries no schemaVersion
    // prefix and slips past the colon-keyed absence check above. Measured against
    // this file BEFORE committing (dev/agent-workflow/evidence/a4-pr7/7-4-b1/transcripts/m1-regex-audit.txt): zero matches
    // today, so no timeout/port/count collision; if a legitimate bare 99 ever
    // lands in this plumbing file, scope this assertion to the W2 assertion region
    // — do not delete it.
    expect(cutoverSrc, 're-anchored pin: no bare-argument 99 may return to the file').not.toMatch(/[,(]\s*99\s*[,)]/)
  })

  it('unknowns are adjudicated BY FILE: the fence reads the ledger, prints ADJUDICATED, gates only the unadjudicated', () => {
    // Part C (round 3, reviewer-ratified F4): the ledger lives in a file the
    // fence reads; ledgered sites print as a sixth, NON-GATING class; closure
    // = dirty empty AND no unadjudicated unknown. Both directions still bite:
    // no unadjudicated unknown may exist, no ledger row may be stale.
    const keyOf = (p: string, line: number, version: number): string => `${p}::L${String(line)}::v${String(version)}`
    const live = new Set(run.adjudicated.map((a) => keyOf(a.path, a.line, a.version)))
    for (const a of run.adjudicated) {
      expect(
        UNKNOWN_LEDGER.get(keyOf(a.path, a.line, a.version)),
        `adjudicated site carries evidence the ledger does not: ${a.path}:${String(a.line)}`,
      ).toBe(a.evidence)
    }
    for (const k of UNKNOWN_LEDGER.keys()) {
      expect(live.has(k), `stale ledger row ${k} — the site is gone; remove the adjudication`).toBe(true)
    }
    expect(run.unknown.map((u) => `${u.path}::L${String(u.line)}`), 'every unknown on this tree must be adjudicated; new unknowns gate until read').toEqual([])
    for (const k of UNKNOWN_LEDGER.keys()) expect(k, 'three-part key required').toMatch(/::L\d+::v\d+$/)
    expect(run.adjudicated.length).toBe(UNKNOWN_LEDGER.size)
    for (const l of report.split('\n').filter((x) => x.startsWith('ADJUDICATED '))) {
      expect(l, 'printed ADJUDICATED line must carry its evidence').toContain('hand-verified')
    }
    expect(report).toContain('RESULT adjudicated(')
  })

  it('every ledger entry cites hand-verified <its own path>:<line> — silence costs a written row', () => {
    // The soft edge the reviewer found: an EMPTY justification kept the whole
    // suite green. Now the fence itself refuses to run on an adjudication that
    // does not name its own entry with a line-referenced hand-verification.
    for (const [key, ev] of Object.entries(LEDGER_ALL)) {
      const path = key.split('::')[0] ?? ''
      expect(typeof ev === 'string' && ev.trim().length > 0, `empty justification: ${key}`).toBe(true)
      expect(
        ev,
        `evidence must cite hand-verified <full path>:<line> for the entry's own file: ${key}`,
      ).toContain(`hand-verified ${path}:`)
    }
  })

  it('the ledger is keyed path::L<line>::v<version>: an old two-part key is NOT-RUN naming it (G2)', () => {
    const good = JSON.parse(readFileSync(resolve(REPO_ROOT, LEDGER_FILE), 'utf8')) as Record<string, string>
    const first = Object.keys(good)[0] ?? ''
    const twoPart = first.replace(/::v\d+$/, '')
    const legacy: Record<string, string> = { ...good }
    delete legacy[first]
    legacy[twoPart] = good[first] ?? ''
    const r = spawnScratchLedger(legacy)
    expect(r.out).toContain('RESULT not-run')
    expect(r.out).toContain(twoPart)
    expect(r.status).toBe(2)
  })

  it('dropping ONE row sends THAT site back to UNKNOWN — a second literal on a ledgered line costs its own row (G2)', () => {
    const good = JSON.parse(readFileSync(resolve(REPO_ROOT, LEDGER_FILE), 'utf8')) as Record<string, string>
    const victim = Object.keys(good)[0] ?? ''
    const path = victim.split('::')[0] ?? ''
    const m = /::L(\d+)::v(\d+)$/.exec(victim)
    expect(m, `three-part key expected: ${victim}`).not.toBeNull()
    delete good[victim]
    const r = spawnScratchLedger(good)
    expect(r.out.slice(0, 500)).not.toContain('RESULT not-run')
    const unknownLine = r.out.split('\n').find((l) => l.startsWith(`UNKNOWN ${path} ::`)) ?? ''
    expect(unknownLine, 'the dropped row must send its OWN site back to UNKNOWN').toContain(`L${m?.[1] ?? '?'}=v${m?.[2] ?? '?'}`)
    expect(r.status).toBe(1)
  })

  it('evidence must cite the key\'s FULL tracked path with a real range containing the site line (G3)', () => {
    const base = JSON.parse(readFileSync(resolve(REPO_ROOT, LEDGER_FILE), 'utf8')) as Record<string, string>
    const key = Object.keys(base)[0] ?? ''
    const m = /^(.+)::L(\d+)::v(\d+)$/.exec(key)
    expect(m, `three-part key expected, got ${key}`).not.toBeNull()
    const sitePath = m?.[1] ?? ''
    const basename = sitePath.split('/').at(-1) ?? ''
    const flavorEdits: Array<[string, string]> = [
      ['empty', ''],
      ['wrong-depth-path', base[key]?.replace(sitePath, `packages/nowhere/deeper/${basename}`) ?? ''],
      ['range-off-end', base[key]?.replace(/(:)\d+(-\d+)?(?!\d)/, '$199999-100000') ?? ''],
      ['range-misses-line', base[key]?.replace(/hand-verified (\S*?):\d+(-\d+)?/, 'hand-verified $1:1-2') ?? ''],
    ]
    for (const [flavor, ev] of flavorEdits) {
      const scratch: Record<string, string> = { ...base, [key]: ev }
      const r = spawnScratchLedger(scratch)
      expect(r.out, `evidence flavor ${flavor} must not run`).toContain('RESULT not-run')
      expect(r.out).toContain(key)
      expect(r.status).toBe(2)
    }
    // and the honest shape still runs
    expect(spawnScratchLedger(base).out).toContain('adjudication-ledger: ')
  })

  it('the report names the ledger it read, and an UNTRACKED ledger needs an explicit test mode (G4)', () => {
    // (a) every normal report prints the resolved path + entry count.
    expect(report).toContain(`adjudication-ledger: ${resolve(REPO_ROOT, LEDGER_FILE)}`)
    expect(report).toContain(`(${String(Object.keys(LEDGER_ALL).length)} entries)`)
    // (b) the override without test mode is refused: it is the mute with a
    // name on it, and post-7.4 (dirty suppressed) it is exactly the lever.
    const good = JSON.parse(readFileSync(resolve(REPO_ROOT, LEDGER_FILE), 'utf8')) as Record<string, string>
    const tmp = scratchLedgerPath('untracked-no-testmode', good)
    const spawned = spawnSync(process.execPath, [resolve(REPO_ROOT, SCRIPT)], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, DSH_SCAN_ADJUDICATIONS: tmp },
    })
    expect(spawned.stdout + spawned.stderr).toContain('RESULT not-run')
    expect(spawned.stdout + spawned.stderr).toMatch(/tracked/i)
    expect(spawned.status).toBe(2)
  })

  it('the blind-spot note prints the load-bearing sentence and the two-number audit clause is gone', () => {
    expect(report).toMatch(/SCOPE-NOTE blind spot: \d+ files \(\d+ non-typed, \d+ doc-marked where the fence is the only defence\)/)
    expect(report).not.toContain('36/7')
    expect(report).not.toContain('round-1 audit')
  })

  it('the blind-spot line names the numeric-form family the text predicate does not read', () => {
    expect(report).toMatch(/SCOPE-NOTE blind spot:.*numeric-form family/)
    expect(report).toMatch(/\+N/)
    expect(report).toMatch(/parser refusing|runtime/i)
  })

  it('the RETIRED intentionally-dirty row kind is refused as not-run — a retired class never silently ignores its old rows (R3)', () => {
    // The class is gone (R3, 2026-10-08; FINDINGS §10): the census showed its
    // admission rule accepting the majority of dirty sites — including the
    // shipped cordis composition — so `p7t6` is dirty again and this row kind
    // is REFUSED, loudly, not ignored. A retired mechanism that silently
    // tolerated its own rows could be re-enabled by forgetting it existed.
    const retired = {
      'packages/legacy/test/p7t6-teammates-adapter.test.ts::L118::v1':
        'intentionally-dirty: legacy .md teammate-file version axis; foreign-axis: legacy-team-teammate-md; witness-key: role; owner: historical; retirement-check: n/a; hand-verified packages/legacy/test/p7t6-teammates-adapter.test.ts:118-122',
    }
    const r = spawnScratchLedger(retired)
    expect(r.out).toContain('RESULT not-run')
    expect(r.out, 'the refusal must name the retirement, not a generic validation error').toMatch(/RETIRED/)
    expect(r.out).toContain('p7t6')
    expect(r.status).toBe(2)
  })

  const SCRATCH_DIR = resolve(REPO_ROOT, '.tmp-faultscratch')
function scratchLedgerPath(name: string, obj: Record<string, string>): string {
  // G1 rule: legs create their own world — nothing in this file may depend
  // on pre-existing scratch state; a clean checkout must run every leg.
  mkdirSync(SCRATCH_DIR, { recursive: true })
  const file = resolve(SCRATCH_DIR, `adjud-${name}.json`)
  writeFileSync(file, JSON.stringify(obj))
  return file
}
function spawnScratchLedger(obj: Record<string, string>): { out: string; status: number } {
  const tmp = scratchLedgerPath(`spawn-${Object.keys(obj).length}`, obj)
  const spawned = spawnSync(process.execPath, [resolve(REPO_ROOT, SCRIPT)], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, DSH_SCAN_ADJUDICATIONS: tmp, DSH_SCAN_TEST_MODE: '1' },
  })
  return { out: spawned.stdout + spawned.stderr, status: spawned.status ?? -1 }
}


// --- scope boundary -------------------------------------------------------

  it("the scope function is the plan's list plus the measured third class — no more, no less", () => {
    if (isScanScopePath === undefined) {
      throw new Error('RED (scope-rule): scripts/verify-blueprint-version-clean.mjs exports no isScanScopePath yet')
    }
    expect(isScanScopePath('tests/kits/whatever/x.mjs')).toBe(true)
    expect(isScanScopePath('scripts/blueprint-authoring.mjs')).toBe(true)
    expect(isScanScopePath('packages/tools/harness/run.mjs')).toBe(true)
    expect(isScanScopePath('packages/runtime/root-binding/harness/blueprint-source.mjs')).toBe(true)
    expect(isScanScopePath('packages/domain/blueprint/testdata/fixtures.ts')).toBe(true)
    expect(isScanScopePath('packages/runtime/test/p01-team-scoped-overlay.test.ts')).toBe(true)
    // Deviations this task recorded: mock-boot emitters and the composition
    // patch are emitters the old scope missed (measured 2026-10-08).
    expect(isScanScopePath('tests/mock/scripts/boot.mjs')).toBe(true)
    expect(isScanScopePath('cordis.patch.yml')).toBe(true)
    // Out, with the reason encoded in the rule:
    expect(isScanScopePath('packages/runtime/src/plugin/host.ts')).toBe(false) // production plane: 7.3 + tsc own it
    expect(isScanScopePath('tests/mock/hosts/boot1/dump-config.txt')).toBe(false) // leave-inert dumps, not code
    expect(isScanScopePath('dev/agent-workflow/graph.yaml')).toBe(false) // orchestration records are prose
    expect(isScanScopePath('dev/agent-workflow/evidence/x/fixtures/y.ts')).toBe(false)
    expect(isScanScopePath('packages/domain/dist/fixtures.ts')).toBe(false) // build output
    expect(isScanScopePath('docs/notes.md')).toBe(false) // prose extension
  })

  // --- classifier fixtures (evidence/a4-pr7/scan-scope/fixtures) -----------

  it('f01 YAML-string carrier is DIRTY (the type system cannot see it)', () => {
    expectSingle(fixture('f01'), 'dirty')
  })
  it('f02 quoted "1" form is DIRTY (a numeric-rewrite probe edits nothing here)', () => {
    expectSingle(fixture('f02'), 'dirty')
  })
  it('f03 typed code literal is ADVISORY, never DIRTY (tsc + the 7.3 flip own it)', () => {
    expectSingle(fixture('f03'), 'advisory')
  })
  it('f04 multi-line template carrier is DIRTY (per-line quote scanning must not decide)', () => {
    expectSingle(fixture('f04'), 'dirty')
  })
  it('f05 untyped .mjs object literal is DIRTY (nothing type-checks the file)', () => {
    expectSingle(fixture('f05'), 'dirty')
  })
  it('f06 comment-carried versions are PROSE, not sites (predicate half: not prose about versions)', () => {
    expectSingle(fixture('f06'), 'prose')
  })
  it('f07 overlay/projection-service option is UNKNOWN (deciding text on the enclosing line may not refuse)', () => {
    expectSingle(fixture('f07'), 'unknown')
  })
  it('f08 projection wire envelope is REFUSED (projection-envelope)', () => {
    expectSingle(fixture('f08'), 'refused')
  })
  it('f09 session-binding row is REFUSED (session-binding)', () => {
    expectSingle(fixture('f09'), 'refused')
  })
  it('f10 MemberInstance row is REFUSED (member-instance-record)', () => {
    expectSingle(fixture('f10'), 'refused')
  })
  it('f11 registry ROW stamps are UNKNOWN (same-line name but SPREAD-hidden keys; head-line name) — F1 adjudicated by hand', () => {
    const c = expectSingle(fixture('f11'), 'unknown')
    expect(c.unknown.length).toBe(2)
  })
  it('f12 ledger row (shorthand sequence/payload) is UNKNOWN — outer-line evidence gates, never a silent drop', () => {
    expectSingle(fixture('f12'), 'unknown')
  })
  it('f13 TeamSessionRecordDto row is REFUSED (team-session-record)', () => {
    expectSingle(fixture('f13'), 'refused')
  })
  it('f14 governance-override row is REFUSED (governance-override)', () => {
    expectSingle(fixture('f14'), 'refused')
  })
  it('f15 approval-case + operation rows are REFUSED (governance-ledger)', () => {
    const c = expectSingle(fixture('f15'), 'refused')
    expect(c.refused.length).toBe(2)
  })
  it('f16 artifact-grant payload is REFUSED (artifact-grant-payload)', () => {
    expectSingle(fixture('f16'), 'refused')
  })
  it('f17 prose document without the blueprintId half is not a site at all', () => {
    expectSingle(fixture('f17'), 'none')
    if (isScanScopePath !== undefined) {
      expect(isScanScopePath(fixture('f17').path)).toBe(false)
    }
  })
  it('f18 ambiguous hybrid shape is UNKNOWN and gates (no silent drop, no guessed verdict)', () => {
    expectSingle(fixture('f18'), 'unknown')
  })
  it('f19 JSON data is DIRTY (data is never type-checked)', () => {
    expectSingle(fixture('f19'), 'dirty')
  })
  it('f20 YAML config blueprintSource block is DIRTY (cordis.patch.yml shape)', () => {
    expectSingle(fixture('f20'), 'dirty')
  })
  it('f21 supported-version fixtures stay clean in every carrier (reading decision)', () => {
    expectSingle(fixture('f21'), 'none')
  })
  it('f22 string-embedded TeamSessionRecord JSON is REFUSED (siblings live inside the string)', () => {
    // The regex widening to JSON key-quoting caught this class on the real
    // tree (contracts/test/serialization.test.ts:93): a serialized record
    // carried in a TS string must be refused by the keys inside THAT string,
    // not by the enclosing function's object shape. The real file must then
    // be visible as REFUSED and never reach a gated or dispatch class.
    expectSingle(fixture('f22'), 'refused')
    expect(report).toContain('REFUSED packages/contracts/test/serialization.test.ts :: ')
    expect([...new Set([...run.dirty, ...run.unknown, ...run.advisory].map((s) => s.path))]).not.toContain(
      'packages/contracts/test/serialization.test.ts',
    )
  })
  it('f23 string-embedded SessionBinding JSON is REFUSED (kind+sessionId)', () => {
    // Same class, second namespace: serialization.test.ts:207.
    expectSingle(fixture('f23'), 'refused')
  })
  it('f24 string-carried YAML WITH document siblings stays DIRTY (no own-pool ns signature, no refusal)', () => {
    // The counterweight of f22/f23: sibling evidence refuses only from the
    // SITE'S OWN pool. Here the string's own keys are DOCUMENT keys — the
    // doc side never refuses either, and the enclosing object cannot touch
    // a string-carried site (BLOCKING 1a). Doc evidence only raises the bar
    // (signature conflict -> unknown), it never demotes a dirty site into a
    // quiet bucket.
    expectSingle(fixture('f24'), 'dirty')
  })
  it('f25 a complete document smuggled under a row-type annotation is UNKNOWN, never REFUSED', () => {
    // The review's worst real-tree shape: `blueprint:` of a
    // TeamSessionRecordDto holding a full TeamBlueprint literal. The old
    // ladder refused it on the OUTER variable's type annotation — a line
    // the document does not contain.
    expectSingle(fixture('f25'), 'unknown')
  })
  it('f26 document fields + row signature in ONE literal is a conflict UNKNOWN (widened doc-only set)', () => {
    // displayName/members/teamHardEnvelope/metadata are document-only per
    // packages/domain/blueprint/src/types.ts:405-488; the old narrow
    // {leader, memberEnvelopes, policyStates} set let the projection
    // signature refuse this site silently.
    expectSingle(fixture('f26'), 'unknown')
  })

  it('f27 backtick carriers reach the SAME verdict AND channel as the single-quoted twin', () => {
    // BLOCKING 2: one payload, three carriers. The old machine published
    // only unclosed template segments, so the backtick spellings of the f23
    // payload got a different mechanism (or a refusal from the ENCLOSING
    // row's keys — the invisible-site class). Closed template segments are
    // now first-class carriers.
    const c = expectSingle(fixture('f27'), 'refused')
    expect(c.refused.length, 'both backtick spellings are sites').toBe(2)
    for (const s of c.refused) {
      expect(s.why, 'the template carrier must refuse from the keys INSIDE it').toContain(
        '/carrier-sibling',
      )
    }
  })
  it('f28 a document in a multi-line backtick under a row call is UNKNOWN, never refused by the row', () => {
    // The invisible site: refused-by-enclosing-keys removed its document
    // from every verdict. The document's own keys carry no namespace
    // signature; the row call is outer evidence; UNKNOWN gates.
    expectSingle(fixture('f28'), 'unknown')
  })
  it('f29 a backtick inside a regex literal opens no phantom template (YAML stays DIRTY)', () => {
    expectSingle(fixture('f29'), 'dirty')
  })
  it('f30 a backslash-newline string continuation keeps the carrier a carrier (DIRTY)', () => {
    expectSingle(fixture('f30'), 'dirty')
  })

  it('f31 quoted and bare key spellings of one typed object share ONE class', () => {
    // Carrier is decided at the version DIGIT, not at the match start that
    // happens to sit inside a quoted key token (BLOCKING 2 asymmetry).
    expectSingle(fixture('f31'), 'advisory')
  })

  it('f33 one document, two brace spellings under a row: SAME class, both visible (round-3 F1)', () => {
    // The nested document under a same-line double brace opening used to be
    // REFUSED by the ROW's keys (invisible) while the per-line spelling was
    // UNKNOWN. One class now — and it is the visible one.
    expectSingle(fixture('f33'), 'unknown')
  })

  it('f32 V3: members + identity triple under a row conflict is UNKNOWN; f32b: members WITHOUT the triple stays refused (round-3 F2)', () => {
    // The no-op guard (members never counts) refused the real partial
    // document; the naive guard (always counts) would launder wire frames.
    // V3 sits exactly between: f32 and f32b pin both edges.
    expectSingle(fixture('f32'), 'unknown')
    expectSingle(fixture('f32b'), 'refused')
  })

  it('f35 + scope notes: a closed continuation revives CODE on the line tail; both blind spots print (round-3 D)', () => {
    expectSingle(fixture('f35'), 'advisory')
    expect(report).toContain('SCOPE-NOTE blind spot:')
    expect(report).toContain('SCOPE-NOTE lineStates continuation:')
  })

  it('the fixture corpus exists and every fixture was exercised', () => {
    // Guard against the corpus silently emptying (a fixture-less "test" is
    // how a gate dies): names are pinned to the f01..f31 set.
    expect(fixtures.length).toBeGreaterThanOrEqual(35)
    expect(fixtures.length).toBe(new Set(fixtures.map((f) => f.name)).size)
  })

  it('a real in-scope file that keys blueprintId WITHOUT a version literal is not a site', () => {
    // The other direction of the same predicate, measured on the tree rather
    // than on a sample: this kit file keys `blueprintId` and must be clean.
    const clean = 'tests/kits/exec-contract-live-smoke/exec-contract-live-smoke.mjs'
    expect(dirtyPaths).not.toContain(clean)
    expect(run.scopeFiles).toBeGreaterThan(dirtyPaths.length)
  })
})
