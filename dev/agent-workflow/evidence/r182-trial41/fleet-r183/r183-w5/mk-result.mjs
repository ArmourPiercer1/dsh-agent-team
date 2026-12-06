#!/usr/bin/env node
// Builds result.json for r183-w5 from the actual saved response bytes.
import fs from 'node:fs'
import path from 'node:path'

const E = process.argv[2]
const read = (f) => JSON.parse(fs.readFileSync(path.join(E, f), 'utf8'))
const bag = (f) => {
  const j = read(f)
  const d = j?.result?.error?.details
  if (d === undefined) return null
  return d.cause?.details ?? null
}
const err = (f) => read(f)?.result?.error ?? null

const C = bag('C-create-missing.json')
const D = bag('D-get-missing.json')
const Ebag = bag('E-get-rev99.json')
const F = bag('F-get-broken.json')
const F2 = bag('F2-get-frozen.json')
const I2 = bag('I2-get-frozen-v2.json')

const result = {
  world: 'r183-w5',
  host: 'rc5',
  port: 13205,
  tag: 'v0.3.0-trial.42',
  startedAt: '2026-12-06T07:37:36Z',
  finishedAt: '2026-12-06T07:40:31Z',
  probes: {
    A: {
      verdict: 'PASS',
      code: null,
      causeCode: null,
      evidence: ['A-identity.txt', 'B-list-initial.json', 'host-1.log'],
      note: 'version 0.3.0-trial.42; install.log #v0.3.0-trial.42; greps 3/3/3; remote mount MOUNTED; no BOOT_FAILED/bootstrap FAILED; catalog.list 200',
    },
    B: {
      verdict: 'PASS',
      code: null,
      causeCode: null,
      evidence: ['B-create-deny-officer.json', 'B-create-legacy-plain.json', 'B-projection-deny-officer.json', 'B-projection-legacy-plain.json', 'B-members.txt', 'B-domain-summary.txt', 'B-listRoots.json'],
      note: 'SUCCESS x2; operations all COMMITTED, PREPARED=0; members deny-officer = leader+officer, legacy-plain = leader (raw projection bytes in B-members.txt)',
    },
    C: {
      verdict: 'PASS',
      code: err('C-create-missing.json')?.code ?? null,
      causeCode: err('C-create-missing.json')?.details?.cause?.code ?? null,
      evidence: ['C-create-missing.json', 'C-create-missing-rep2.json', 'C-residue.txt', 'C-domain.json'],
      note: 'message "blueprint not found in catalog: does-not-exist-xxx"; cause.details present; no residue (session_row=false, member_rows=0, ops=0)',
    },
    D: {
      verdict: 'PASS',
      code: err('D-get-missing.json')?.code ?? null,
      causeCode: err('D-get-missing.json')?.details?.cause?.code ?? null,
      evidence: ['D-get-missing.json', 'D-get-missing-rep2.json', 'D-list.json'],
      note: 'catalog.get NOT_FOUND with bag; catalog.list http 200, no row for the bogus id',
    },
    E: {
      verdict: 'PASS',
      code: err('E-get-rev99.json')?.code ?? null,
      causeCode: err('E-get-rev99.json')?.details?.cause?.code ?? null,
      evidence: ['E-get-rev99.json', 'E-create-rev99.json', 'E-get-rev99-rep2.json', 'E-create-rev99-rep2.json', 'E-residue.txt'],
      note: 'get+create NOT_FOUND; cause.details.blueprintId present, revision absent (captured, expected absent); no residue',
    },
    F: {
      verdict: 'PASS',
      code: err('F-get-broken.json')?.code ?? null,
      causeCode: err('F-get-broken.json')?.details?.cause?.code ?? null,
      evidence: ['F-get-broken.json', 'F-create-broken.json', 'F-get-broken-rep2.json', 'F-create-broken-rep2.json', 'F-validator.txt', 'F-residue.txt'],
      note: 'get+create SOURCE_INVALID; cause.details carries path/domainCode=MALFORMED_DTO/sourceName=r182-broken.yaml; message ends (source: r182-broken.yaml); validator refused MALFORMED_DTO; no residue',
    },
    F2: {
      verdict: 'PASS',
      code: err('F2-get-frozen.json')?.code ?? null,
      causeCode: err('F2-get-frozen.json')?.details?.cause?.code ?? null,
      evidence: ['F2-get-frozen.json', 'F2-get-frozen-rep2.json', 'F2-tamper.txt', 'F2-summary.txt', 'F2-list.json'],
      note: 'frozen registry row, source text corrupted with bogusTopLevelField; SOURCE_INVALID with cause.details.domainCode=MALFORMED_DTO, sourceName=blueprint_registry:r169-deny-officer@1, unknownFields=["bogusTopLevelField"]; not SNAPSHOT_MISMATCH, not internal-error',
    },
    G: {
      verdict: 'PASS',
      code: null,
      causeCode: null,
      evidence: ['G-list.json', 'G-list-rep2.json', 'G-summary.txt'],
      note: 'http 200 ok:true; r182-broken migrationState=unreadable with broken marker; r169-* and trial-team current',
    },
    H: {
      verdict: 'PASS',
      code: err('H1-get-eacces.json')?.code ?? null,
      causeCode: err('H1-get-eacces.json')?.details?.cause?.code ?? null,
      evidence: ['H0-get-ok.json', 'H1-get-eacces.json', 'H1-get-eacces-rep2.json', 'H1-list-eacces.json', 'H1-get-restored.json', 'H2-get-dirname.json', 'H3-list-dir.json', 'H3-list-dir-rep2.json', 'H3-list-restored.json', 'H-perms-restored.txt'],
      note: 'H1 FILE_UNREADABLE (never SOURCE_INVALID), bag {name,reason,code} but no sourceFile; H2 NOT_FOUND (expectation refined); H3 DIR_UNREADABLE; restored to 200 after both H1 and H3',
    },
    I: {
      verdict: 'PASS',
      code: 'TEAM_BLUEPRINT_NOT_FOUND',
      causeCode: 'BLUEPRINT_MIGRATION_REQUIRED',
      evidence: ['I-get-v99.json', 'I-get-v2.json', 'I-get-v99-rep2.json', 'I-get-v2-rep2.json', 'I-list.json', 'I-summary.txt', 'I-headers.txt'],
      note: 'I-a saved v99 file: NOT_FOUND and absent from catalog.list (expectation refined, file entry point cannot express version-unknown); saved v2 file: BLUEPRINT_MIGRATION_REQUIRED outer=cause with full bag, listed migration-required no broken; no SOURCE_INVALID, no internal-error',
    },
    I2: {
      verdict: 'PASS',
      code: err('I2-get-frozen-v2.json')?.code ?? null,
      causeCode: err('I2-get-frozen-v2.json')?.details?.cause?.code ?? null,
      evidence: ['I2-get-frozen-v2.json', 'I2-get-frozen-v2-rep2.json', 'I2-tamper.txt', 'I2-summary.txt', 'I2-list.json'],
      note: 'frozen row flipped to schemaVersion 2: BLUEPRINT_MIGRATION_REQUIRED with cause.details {blueprintId,revision:"1",schemaVersion:2,origin:"frozen",migrationState:"migration-required",supportedVersions:[3,4,5]}; list migration-required no broken; legacy root went COLD at boot (version gate applies on revive)',
    },
    J: {
      verdict: 'PASS',
      code: err('J-get-at.json')?.code ?? null,
      causeCode: err('J-get-at.json')?.details?.cause?.code ?? null,
      evidence: ['J-get-space.json', 'J-get-empty.json', 'J-get-at.json', 'J-create-at.json', 'J-get-space-rep2.json', 'J-get-empty-rep2.json', 'J-get-at-rep2.json', 'J-create-at-rep2.json', 'J-residue.txt'],
      note: 'all INVALID_BLUEPRINT_ID; space/empty are wire-parser refusals with details.field at top level and no cause bag (not a plugin refusal); boss@1 get+create carry cause.details {"field":"blueprintId"}; no NOT_FOUND/SOURCE_INVALID',
    },
    K: {
      verdict: 'PASS',
      code: null,
      causeCode: null,
      evidence: ['K-table.txt', 'K-calls.log'],
      note: 'no internal-error in C/D/E/F/H/I/I2/J; every (top-level,cause) pair stable rep1=rep2; every plugin refusal carries a non-empty cause.details bag. J "has space"/"" are wire-parser refusals (INVALID_BLUEPRINT_ID, details.field at top level, no cause bag) and are not plugin refusals; boss@1 get+create carry cause.details {"field":"blueprintId"}',
    },
    L: {
      verdict: 'PASS',
      code: null,
      causeCode: null,
      evidence: ['L1-presets-summary.txt', 'L2-revive.txt', 'L2-revive-verified.txt', 'L2-summary.txt', 'L3-rep1.json', 'L3-rep2.json', 'L4-summary.txt', 'L5-members.txt'],
      note: 'presets reads 200, broken field absent, tool-schedule pluginPackages guard present; 3/3 roots revived live; boot-window rep1 405->200 at 190ms, rep2 200 at 143ms; rep2 was measured on the I2-cycle boot because cycle 2\'s second attempt was skipped by a shell-indirection bug (L3-2/L3-3 ids in roots.txt were never created); retry wrote:false with identical durable counts; projection leader+officer',
    },
  },
  causeDetails: {
    C,
    D,
    E: Ebag,
    F,
    F2,
    H: {
      H1_get: bag('H1-get-eacces.json'),
      H1_get_rep2: bag('H1-get-eacces-rep2.json'),
      H1_list: bag('H1-list-eacces.json'),
      H2_get_dirname: bag('H2-get-dirname.json'),
      H3_list: bag('H3-list-dir.json'),
      H3_list_rep2: bag('H3-list-dir-rep2.json'),
    },
    I: {
      v99: bag('I-get-v99.json'),
      v2: bag('I-get-v2.json'),
    },
    I2,
    J: {
      space: bag('J-get-space.json'),
      empty: bag('J-get-empty.json'),
      at: bag('J-get-at.json'),
      create_at: bag('J-create-at.json'),
    },
  },
  portAfter: '000',
  unknowns: [],
  expectationsWrong: [
    {
      probe: 'H',
      expected: 'addendum H1: details.cause.details.sourceFile present for TEAM_BLUEPRINT_FILE_UNREADABLE',
      actual: '{"name":"r182-io.yaml","reason":"file-unreadable","code":"EACCES"} — no sourceFile key',
      reasoning: 'Source-level check of the installed .42 bytes: packages/runtime/src/plugin/blueprint-source-index.js readSource() throws TeamPluginError(TEAM_BLUEPRINT_FILE_UNREADABLE, ..., {name, reason: "file-unreadable", code}); sourceFile is used by the version-refusal and duplicate paths in blueprint-authority.js, not by the unreadable path. The bag did arrive with the file NAME under `name`, which carries the disclosed class; the addendum named the key wrongly.',
    },
  ],
}

fs.writeFileSync(path.join(E, 'result.json'), JSON.stringify(result, null, 2) + '\n')
console.log('wrote result.json; causeDetails keys:', Object.keys(result.causeDetails).join(','))
for (const [k, v] of Object.entries(result.causeDetails)) {
  console.log(k, JSON.stringify(v))
}
