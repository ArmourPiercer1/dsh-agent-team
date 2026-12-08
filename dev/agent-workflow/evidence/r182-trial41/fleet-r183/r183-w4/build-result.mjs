import fs from 'node:fs';
const E = process.cwd();
const load = (f) => JSON.parse(fs.readFileSync(`${E}/${f}`, 'utf8')).result;
const err = (f) => { const r = load(f); return { code: r.error.code, message: r.error.message, details: r.error.details ?? null }; };
const bag = (f) => { const d = err(f).details; return d && d.cause ? (d.cause.details ?? null) : null; };
const ok = (f) => load(f).ok;

const jSpace = err('J-get-space.json'), jEmpty = err('J-get-empty.json'), jAt = err('J-get-at.json');
const f = err('F-get-broken.json'), f2 = err('F2-get-frozen.json');
const h1 = err('H1-get-eacces.json'), h2 = err('H2-get-dirname.json'), h3 = err('H3-list-dir.json');
const c = err('C-create-missing.json'), d = err('D-get-missing.json'), e = err('E-get-rev99.json');
const i99 = err('I-get-v99.json'), iv2 = err('I-get-v2.json'), i2 = err('I2-get-frozen-v2.json');

const probes = {
  A: { verdict: 'PASS', code: null, causeCode: null, evidence: ['A-identity.txt', 'A-catalog-list.json', 'host-1.log'], note: 'version="0.3.0-trial.42"; install.log #v0.3.0-trial.42; greps 3/3/3; mount "[dsh-agent-team] remote mount: MOUNTED channel=/team-remote"; no boot failure; catalog.list 200' },
  B: { verdict: 'PASS', code: null, causeCode: null, evidence: ['B-create-deny-officer.json', 'B-create-legacy-plain.json', 'B-members-deny-officer.json', 'B-members-legacy-plain.json', 'B-durable-counts.txt', 'B-catalog-list.json'], note: 'deny-officer SUCCESS members 2 (inst-leader leader + inst-0kme5bx1jgfu Officer), ops all COMMITTED, 0 PREPARED; legacy-plain SUCCESS members 1 (inst-leader leader); durable counts after1 4/8/4, after2 5/9/4' },
  C: { verdict: 'PASS', code: c.code, causeCode: c.code, evidence: ['C-create-missing.json', 'C-create-missing-rep.json', 'C-residue.json', 'C0-cause-details.txt'], note: 'message "blueprint not found in catalog: does-not-exist-xxx"; details.reason=domain-error; cause.details non-empty; residue 0 session/0 member/0 op/0 PREPARED' },
  D: { verdict: 'PASS', code: d.code, causeCode: d.code, evidence: ['D-get-missing.json', 'D-get-missing-rep.json', 'D-list.json'], note: 'same code+bag as C; catalog.list http 200 with 5 identities, no bogus row; no 500/nonJsonBody' },
  E: { verdict: 'PASS', code: e.code, causeCode: e.code, evidence: ['E-get-rev99.json', 'E-create-rev99.json', 'E-residue.json'], note: 'catalog.get and team.create both NOT_FOUND; cause.details={blueprintId,reason} with revision absent; no residue' },
  F: { verdict: 'PASS', code: f.code, causeCode: f.code, evidence: ['F-get-broken.json', 'F-create-broken.json', 'F-validate.txt', 'F-residue.json'], note: `message ends "(source: r182-broken.yaml)"; cause.details has path="${f.details.cause.details.path}", domainCode=${f.details.cause.details.domainCode}, sourceName=${f.details.cause.details.sourceName}; no residue; no internal-error` },
  F2: { verdict: 'PASS', code: f2.code, causeCode: f2.code, evidence: ['F2-get-frozen.json', 'F2-list-row.json', 'F2-tamper.txt', 'F2-domain-tampered.json'], note: 'message "TeamBlueprint has unknown fields: bogusTopLevelField (source: blueprint_registry:r169-deny-officer@1)"; cause.details unknownFields+domainCode+sourceName; listing unreadable+broken; not internal-error/snapshot-mismatch' },
  G: { verdict: 'PASS', code: null, causeCode: null, evidence: ['G-list.json', 'G-broken-row.json', 'G-identities.json', 'G-listing.txt'], note: 'r182-broken migrationState unreadable with broken text quoting source r182-broken.yaml; r169-complex-perm/deny-broad/deny-officer/legacy-plain and trial-team current' },
  H: { verdict: 'PASS', code: h1.code, causeCode: h1.code, evidence: ['H1-get-eacces.json', 'H1-list-eacces.json', 'H1-get-restored.json', 'H2-get-dirname.json', 'H2-list.json', 'H3-list-dir.json', 'H3-list-restored.json'], note: `H2 ${h2.code}; H3 ${h3.code}; restored-to-200 yes (H1 get 200, H3 list 200)` },
  I: { verdict: 'PASS', code: i99.code, causeCode: i99.code, evidence: ['I-get-v99.json', 'I-list.json', 'I-listing.txt', 'I-get-v2.json', 'I-identities.json'], note: `r182-v99 (schemaVersion 99) NOT_FOUND and absent from catalog.list (identity scan rejects before identity; expectation refined, not FAIL); r182-v2 saved BLUEPRINT_MIGRATION_REQUIRED top-level, listing migration-required, no broken; no internal-error` },
  I2: { verdict: 'PASS', code: i2.code, causeCode: i2.code, evidence: ['I2-get-frozen-v2.json', 'I2-list.json', 'I2-list-row.json', 'I2-tamper.txt', 'I2-summary.txt'], note: 'frozen r169-legacy-plain@1 flipped to v2: MIGRATION_REQUIRED top-level; cause.details has blueprintId/revision/schemaVersion=2/origin=frozen/migrationState; listing migration-required, no broken; not internal-error/SOURCE_INVALID' },
  J: { verdict: 'PASS', code: jAt.code, causeCode: jAt.code, evidence: ['J-get-space.json', 'J-get-empty.json', 'J-get-at.json', 'J-create-at.json', 'J-residue.json'], note: `"has space" ${jSpace.code}; "" ${jEmpty.code}; "boss@1" ${jAt.code} on get and create with cause.details={field:blueprintId}; param refusals carry no cause bag by design (outside C0 set); no NOT_FOUND/SOURCE_INVALID swallowing` },
  K: { verdict: 'PASS', code: null, causeCode: null, evidence: ['K-vocabulary.txt', 'C0-cause-details.txt'], note: 'each probe top-level code == cause code for plugin refusals; every plugin refusal carried non-empty cause.details; stability 14/14 repeat pairs byte-identical; zero internal-error' },
  L: { verdict: 'PASS', code: null, causeCode: null, evidence: ['L1-presets-list.json', 'L1-read-team-standard.json', 'L1-read-team-cordis.json', 'L2-revive-lines.txt', 'L2-revive-per-root.txt', 'L3-bootwindow-summary.txt', 'L4-idempotence.txt', 'L5-members.json'], note: 'presets team-standard/team-cordis present, broken field absent, reads 200; revive 4/4 created roots live (ISSUE #826 lines + live:true); boot-window 200/623ms and 200/297ms; retry idempotent yes (ok:true, path=cold-root, 5/9/4 unchanged, 0 PREPARED); members deny-officer {leader,Officer}, legacy-plain {leader}' },
};

const causeDetails = { C: bag('C-create-missing.json'), D: bag('D-get-missing.json'), E: bag('E-get-rev99.json'), F: bag('F-get-broken.json'), F2: bag('F2-get-frozen.json'), H1: bag('H1-get-eacces.json'), H2: bag('H2-get-dirname.json'), H3: bag('H3-list-dir.json'), I: bag('I-get-v99.json'), I2: bag('I2-get-frozen-v2.json'), J: bag('J-get-at.json') };

const out = {
  world: 'r183-w4', host: 'rc2', port: 3253, tag: 'v0.3.0-trial.42',
  startedAt: '2026-12-06T15:34:40+08:00',
  finishedAt: '2026-12-06T15:38:30+08:00',
  probes,
  causeDetails,
  portAfter: '000',
  unknowns: [],
  expectationsWrong: [
    { probe: 'B', expected: 'members = Leader + Worker + Officer for r169-deny-officer', actual: 'Leader (inst-leader) + Officer (inst-0kme5bx1jgfu); r169-legacy-plain Leader only', reasoning: 'Main brief §B was wrong; addendum §B corrects it: Worker is admitted at delegation time, not at create. Observed bytes B-members-deny-officer.json / B-members-legacy-plain.json. Verdict PASS (addendum wins).' },
    { probe: 'H1', expected: 'details.cause.details.sourceFile present (addendum H1 addition)', actual: 'absent; bag is {"name":"r182-io.yaml","reason":"file-unreadable","code":"EACCES"}', reasoning: 'Addendum says absent is an expectationsWrong row, not a FAIL. Carrier (blueprint-source-index.js) emits {name, reason, code} for file-unreadable, so the file name is still disclosed under "name" — same disclosed class, different key. Bytes H1-get-eacces.json.' },
    { probe: 'I', expected: 'main brief: TEAM_BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED top-level for r182-v99 saved file', actual: 'TEAM_BLUEPRINT_NOT_FOUND (cause.details blueprint-not-found) and the file absent from catalog.list', reasoning: 'Addendum I-a (six .41 worlds, both hosts) documents that the identity scan drops a never-defined schemaVersion before it becomes an identity, so the version refusal is unreachable through a saved file. Record-only; a saved v2 file still reaches BLUEPRINT_MIGRATION_REQUIRED (I-get-v2.json), and the frozen-row arm (I2) reaches the gate. Not a FAIL; no internal-error.' },
  ],
};
fs.writeFileSync(`${E}/result.json`, JSON.stringify(out, null, 2) + '\n');
console.log('WROTE result.json', Object.keys(probes).length, 'probes; causeDetails keys', Object.keys(causeDetails).length,
  'all bags present:', Object.values(causeDetails).every((v) => v && Object.keys(v).length > 0));
