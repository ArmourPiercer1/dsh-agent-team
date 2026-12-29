/* v040-scenarios
[{"group":"storage","product":"team","host":"none","backend":"none","owner":"R7.6","variant":"legacy-team-reader","evidence":["test:pass"],"tests":[
  ["v040-storage-legacy-reader-1","known v0.3.6 single-file and per-record Team domains are read without writes","Both shipped legacy layouts yield the archived Team summary and identities; old bytes, mode and mtime stay unchanged and no lock or temporary file appears"],
  ["v040-storage-legacy-reader-2","unknown, corrupt, incomplete and symbolic-link legacy markers fail closed","Malformed, unsupported, incomplete, conflicting or symbolic-link old Team data raises LegacyTeamDataError without changing any old byte"]]}]
*/
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, readdir, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import test from 'node:test'
import { inspectLegacyTeam } from '../../../packages/runtime/src/composition/legacy-team.ts'
import { LegacyTeamDataError } from '../../../packages/storage/src/index.ts'
import { newHome, requireHome } from '../support/home.mjs'

const ROOT = 'session-legacy-root'
const MEMBER = 'session-legacy-member'
const WORKSPACE = '/home/example/legacy-workspace'
const CREATED = '2026-12-11T10:55:05.677Z'

const teamRow = (root, overrides = {}) => ({
  blueprint: { blueprintId: 'team.a5sf.br.main', contentHash: 'sha256:legacy', revision: '1' },
  createdAt: CREATED,
  defaultWorkspace: WORKSPACE,
  generation: 2,
  rootSessionId: root,
  schemaVersion: 1,
  ...overrides,
})
const memberRow = (root, child) => ({
  activityVersion: 1,
  childSessionId: child,
  createdAt: '2026-12-11T10:56:56.150Z',
  instanceId: 'inst-legacy',
  label: 'k-worker',
  lifecycle: 'SETTLED',
  rootSessionId: root,
  schemaVersion: 1,
  templateId: 'worker',
})
const rootBinding = (root) => ({ kind: 'team-root', schemaVersion: 1, sessionId: root })
const memberBinding = (root, member) => ({
  instanceId: 'inst-legacy', kind: 'team-member', rootSessionId: root, schemaVersion: 1, sessionId: member,
})

function singleDocument() {
  const second = 'session-legacy-root-named'
  const third = 'session-legacy-root-minimal'
  return {
    unit: { name: 'team_domain', version: 2 },
    global: null,
    tables: {
      schema_meta: {
        team_sessions: JSON.stringify({ schemaVersion: 2, store: 'team_sessions', version: 2 }),
      },
      team_sessions: {
        [ROOT]: JSON.stringify(teamRow(ROOT)),
        [second]: JSON.stringify(teamRow(second, {
          title: 'Named legacy team', createdAt: '2026-12-12T00:00:00.000Z', blueprint: undefined,
        })),
        [third]: JSON.stringify({
          createdAt: '2026-12-13T00:00:00.000Z', generation: 1, rootSessionId: third, schemaVersion: 1,
        }),
      },
      member_instances: {
        '{"instanceId":"inst-leader","rootSessionId":"session-legacy-root"}': JSON.stringify({
          activityVersion: 1, createdAt: CREATED, instanceId: 'inst-leader', label: 'leader',
          rootSessionId: ROOT, schemaVersion: 2, templateId: 'leader',
        }),
        [`{"instanceId":"inst-legacy","rootSessionId":"${ROOT}"}`]: JSON.stringify(memberRow(ROOT, MEMBER)),
      },
      session_bindings: {
        [ROOT]: JSON.stringify(rootBinding(ROOT)),
        [MEMBER]: JSON.stringify(memberBinding(ROOT, MEMBER)),
        'session-ordinary': JSON.stringify({ kind: 'ordinary', schemaVersion: 1, sessionId: 'session-ordinary' }),
        [second]: JSON.stringify(rootBinding(second)),
        [third]: JSON.stringify(rootBinding(third)),
      },
      ledger: { '1': '{"schemaVersion":2,"factType":"private"}' },
      permission_overlays: { '1': '{"schemaVersion":2,"private":true}' },
    },
  }
}

async function writePrivate(path, text) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, text, { mode: 0o600 })
  await chmod(path, 0o600)
}

async function treeState(root) {
  const entries = []
  async function visit(dir, prefix) {
    for (const name of (await readdir(dir)).sort()) {
      const full = join(dir, name), path = prefix ? `${prefix}/${name}` : name
      const info = await lstat(full, { bigint: true })
      if (info.isDirectory()) {
        entries.push({ path, type: 'd', mode: info.mode, uid: info.uid, mtimeNs: info.mtimeNs })
        await visit(full, path)
      } else if (info.isFile()) {
        entries.push({
          path,
          type: 'f',
          mode: info.mode,
          uid: info.uid,
          nlink: info.nlink,
          size: info.size,
          mtimeNs: info.mtimeNs,
          sha256: createHash('sha256').update(await readFile(full)).digest('hex'),
        })
      } else if (info.isSymbolicLink()) {
        entries.push({ path, type: 'l', target: await readlink(full) })
      } else {
        entries.push({ path, type: 'o' })
      }
    }
  }
  await visit(root, '')
  return entries
}

async function cleanup(home) {
  await rm(await requireHome(home), { recursive: true, force: true })
}

test('known v0.3.6 single-file and per-record Team domains are read without writes', async () => {
  const home = await newHome('legacy-reader-single')
  try {
    await mkdir(join(home, 'storages'), { mode: 0o700 })
    const singlePath = join(home, 'storages/team_domain.json')
    await writeFile(singlePath, `${JSON.stringify(singleDocument(), null, 2)}\n`, { mode: 0o600 })
    await chmod(singlePath, 0o600)
    const before = await treeState(home)
    const archive = await inspectLegacyTeam(home)
    assert.deepEqual(await treeState(home), before, 'reader must not write, lock or rewrite old data')
    assert.equal(archive.hasSessions, true)
    assert.equal(archive.has(ROOT), true)
    assert.equal(archive.has(MEMBER), true)
    assert.equal(archive.has('session-ordinary'), false)
    assert.equal(archive.has('session-unknown'), false)
    assert.deepEqual(archive.identity(ROOT), { role: 'leader', rootSessionId: ROOT })
    assert.deepEqual(archive.identity(MEMBER), { role: 'member', rootSessionId: ROOT })
    assert.equal(archive.identity('session-ordinary'), undefined)
    assert.deepEqual(archive.teams.map(team => ({ ...team })), [
      {
        rootSessionId: ROOT,
        name: 'team.a5sf.br.main',
        workspace: WORKSPACE,
        createdAt: CREATED,
        blueprintId: 'team.a5sf.br.main',
        memberCount: 1,
      },
      {
        rootSessionId: 'session-legacy-root-named',
        name: 'Named legacy team',
        workspace: WORKSPACE,
        createdAt: '2026-12-12T00:00:00.000Z',
        blueprintId: '',
        memberCount: 0,
      },
      {
        rootSessionId: 'session-legacy-root-minimal',
        name: '旧团队',
        workspace: '',
        createdAt: '2026-12-13T00:00:00.000Z',
        blueprintId: '',
        memberCount: 0,
      },
    ])
    assert.deepEqual(archive.teamsFor(WORKSPACE).map(team => team.rootSessionId), [ROOT, 'session-legacy-root-named'])
    assert.deepEqual(archive.teamsFor('').map(team => team.rootSessionId), ['session-legacy-root-minimal'])
    assert.deepEqual(archive.teamsFor('/other'), [])
    // Returned summaries are copies; mutating one cannot alter the archive.
    const copy = archive.teamsFor(WORKSPACE)[0]
    assert.throws(() => { copy.name = 'changed' }, TypeError)
    assert.equal(archive.teamsFor(WORKSPACE)[0].name, 'team.a5sf.br.main')
  } finally {
    await cleanup(home)
  }

  const directoryHome = await newHome('legacy-reader-records')
  try {
    const directory = join(directoryHome, 'storages/team_domain')
    for (const table of ['team_sessions', 'member_instances', 'session_bindings', 'permission_overlays']) {
      await mkdir(join(directory, table), { recursive: true, mode: 0o700 })
      await chmod(join(directory, table), 0o700)
    }
    await writePrivate(join(directory, 'team_sessions', `${ROOT}.json`),
      `${JSON.stringify({ version: 2, record: JSON.stringify(teamRow(ROOT)) })}\n`)
    await writePrivate(join(directory, 'member_instances', 'inst-legacy.json'),
      `${JSON.stringify({ version: 2, record: JSON.stringify(memberRow(ROOT, MEMBER)) })}\n`)
    await writePrivate(join(directory, 'session_bindings', `${ROOT}.json`),
      `${JSON.stringify({ version: 2, record: JSON.stringify(rootBinding(ROOT)) })}\n`)
    await writePrivate(join(directory, 'session_bindings', `${MEMBER}.json`),
      `${JSON.stringify({ version: 2, record: JSON.stringify(memberBinding(ROOT, MEMBER)) })}\n`)
    await writePrivate(join(directory, 'permission_overlays', 'private.json'),
      `${JSON.stringify({ version: 2, record: '{"schemaVersion":2}' })}\n`)
    await writePrivate(join(directory, 'global.json'),
      `${JSON.stringify({ version: 2, record: null })}\n`)
    const before = await treeState(directoryHome)
    const archive = await inspectLegacyTeam(directoryHome)
    assert.deepEqual(await treeState(directoryHome), before, 'per-record reader must not write')
    assert.equal(archive.hasSessions, true)
    assert.equal(archive.has(ROOT), true)
    assert.equal(archive.has(MEMBER), true)
    assert.deepEqual(archive.teams.map(team => ({ ...team })), [{
      rootSessionId: ROOT,
      name: 'team.a5sf.br.main',
      workspace: WORKSPACE,
      createdAt: CREATED,
      blueprintId: 'team.a5sf.br.main',
      memberCount: 1,
    }])
  } finally {
    await cleanup(directoryHome)
  }
})

test('unknown, corrupt, incomplete and symbolic-link legacy markers fail closed', async () => {
  const empty = await newHome('legacy-reader-empty')
  try {
    const archive = await inspectLegacyTeam(empty)
    assert.equal(archive.hasSessions, false)
    assert.deepEqual(archive.teams, [])
    assert.equal(archive.identity(ROOT), undefined)
  } finally {
    await cleanup(empty)
  }

  const outside = await newHome('legacy-reader-outside')
  let outsideFile
  try {
    outsideFile = join(outside, 'old.json')
    await writeFile(outsideFile, `${JSON.stringify(singleDocument(), null, 2)}\n`, { mode: 0o600 })
    const cases = [
      ['team-state alone', async home => {
        await writeFile(join(home, 'team-state'), '{"approvals":[]}\n', { mode: 0o600 })
      }],
      ['team-state with a known domain', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        await writeFile(join(home, 'storages/team_domain.json'), `${JSON.stringify(singleDocument(), null, 2)}\n`, { mode: 0o600 })
        await writeFile(join(home, 'team-state'), '{"rows":[]}\n', { mode: 0o600 })
      }],
      ['malformed single file', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        await writeFile(join(home, 'storages/team_domain.json'), '{broken', { mode: 0o600 })
      }],
      ['unsupported single-file version', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        await writeFile(join(home, 'storages/team_domain.json'), JSON.stringify({
          unit: { name: 'team_domain', version: 3 }, global: null, tables: {},
        }), { mode: 0o600 })
      }],
      ['foreign single-file unit', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        await writeFile(join(home, 'storages/team_domain.json'), JSON.stringify({
          unit: { name: 'other', version: 2 }, global: null, tables: {},
        }), { mode: 0o600 })
      }],
      ['unknown single-file shape', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        await writeFile(join(home, 'storages/team_domain.json'), '{"rows":[{"id":"legacy"}]}\n', { mode: 0o600 })
      }],
      ['flat legacy directory', async home => {
        await mkdir(join(home, 'storages/team_domain'), { recursive: true, mode: 0o700 })
        await writeFile(join(home, 'storages/team_domain/schema_meta.json'), '{"schema_meta":{"version":2}}\n', { mode: 0o600 })
        await writeFile(join(home, 'storages/team_domain/team_sessions.json'), '{"old": "row"}\n', { mode: 0o600 })
      }],
      ['per-record wrong version', async home => {
        const directory = join(home, 'storages/team_domain/team_sessions')
        await mkdir(directory, { recursive: true, mode: 0o700 })
        await writeFile(join(directory, `${ROOT}.json`),
          `${JSON.stringify({ version: 1, record: JSON.stringify(teamRow(ROOT)) })}\n`, { mode: 0o600 })
      }],
      ['per-record malformed record', async home => {
        const directory = join(home, 'storages/team_domain/team_sessions')
        await mkdir(directory, { recursive: true, mode: 0o700 })
        await writeFile(join(directory, `${ROOT}.json`), '{"version":2,"record":"not-json"}\n', { mode: 0o600 })
      }],
      ['per-record unexpected entry', async home => {
        const directory = join(home, 'storages/team_domain/team_sessions')
        await mkdir(directory, { recursive: true, mode: 0o700 })
        await writeFile(join(directory, `${ROOT}.json.tmp`), '{}', { mode: 0o600 })
      }],
      ['incomplete team session identity', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        const document = singleDocument()
        document.tables.team_sessions[ROOT] = JSON.stringify({
          blueprint: { blueprintId: 'team.x' }, createdAt: CREATED,
        })
        await writeFile(join(home, 'storages/team_domain.json'), JSON.stringify(document), { mode: 0o600 })
      }],
      ['incomplete member identity', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        const document = singleDocument()
        document.tables.member_instances['{"instanceId":"inst-legacy"}'] = JSON.stringify({
          childSessionId: MEMBER, instanceId: 'inst-legacy',
        })
        await writeFile(join(home, 'storages/team_domain.json'), JSON.stringify(document), { mode: 0o600 })
      }],
      ['incomplete member binding', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        const document = singleDocument()
        document.tables.session_bindings[MEMBER] = JSON.stringify({
          kind: 'team-member', sessionId: MEMBER,
        })
        await writeFile(join(home, 'storages/team_domain.json'), JSON.stringify(document), { mode: 0o600 })
      }],
      ['unknown binding kind', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        const document = singleDocument()
        document.tables.session_bindings[MEMBER] = JSON.stringify({
          kind: 'team-observer', rootSessionId: ROOT, sessionId: MEMBER,
        })
        await writeFile(join(home, 'storages/team_domain.json'), JSON.stringify(document), { mode: 0o600 })
      }],
      ['conflicting identities', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        const document = singleDocument()
        document.tables.session_bindings[ROOT] = JSON.stringify(memberBinding('session-other-root', ROOT))
        await writeFile(join(home, 'storages/team_domain.json'), JSON.stringify(document), { mode: 0o600 })
      }],
      ['oversized legacy file', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        await writeFile(join(home, 'storages/team_domain.json'), Buffer.alloc(4 * 1024 * 1024 + 1, 0x20), { mode: 0o600 })
      }],
      ['symlinked single file', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        await symlink(outsideFile, join(home, 'storages/team_domain.json'))
      }],
      ['symlinked legacy directory', async home => {
        await mkdir(join(home, 'storages'), { mode: 0o700 })
        await symlink(outside, join(home, 'storages/team_domain'))
      }],
      ['symlinked record inside per-record directory', async home => {
        const directory = join(home, 'storages/team_domain/team_sessions')
        await mkdir(directory, { recursive: true, mode: 0o700 })
        await symlink(outsideFile, join(directory, `${ROOT}.json`))
      }],
    ]
    for (const [label, build] of cases) {
      const home = await newHome('legacy-reader-bad')
      try {
        await build(home)
        // Make every fixture private like a real DSH home, then prove no byte moves.
        for (const path of [join(home, 'storages'), join(home, 'storages/team_domain')]) {
          try { await chmod(path, 0o700) } catch {}
        }
        const before = await treeState(home)
        await assert.rejects(
          inspectLegacyTeam(home),
          error => error instanceof LegacyTeamDataError,
          label,
        )
        assert.deepEqual(await treeState(home), before, `${label}: old bytes must stay unchanged`)
      } finally {
        await cleanup(home)
      }
    }
  } finally {
    await cleanup(outside)
  }
})
