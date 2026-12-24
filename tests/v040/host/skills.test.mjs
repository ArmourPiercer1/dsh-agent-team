/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.8","variant":"skills","evidence":["test:pass"],"tests":[
  ["v040-skills-initial","v8 libraries mount template skills before the first member turn and hide unlisted skills","A real Team preset loads only a mounted skill and refuses an unlisted global skill"],
  ["v040-skills-governance","leader library updates require an explicit member update mount and stale skills stop loading","Library revision and path changes make mounts stale; an update mount restores the new content through the public skill tool"],
  ["v040-skills-policy","skill governance refuses disabled entries, conflicts, in-use removals and stale revisions","Template policy, mount conflicts and library use checks fail with typed skill errors before any catalog change"],
  ["v040-skills-deny","builtinToolDeny removes the skill tool and its catalog from leader and member sessions","A template that denies the skill tool cannot load mounted skills through the model-facing tool"],
  ["v040-skills-legacy","v3 through v7 teams reject runtime skill library writes","A v7 team keeps parsing and hashing but cannot mutate runtime skill libraries"],
  ["v040-skills-conflict","a member cannot mount a same-name skill from a second runtime library","Runtime mount conflicts are refused until the existing same-name mount is removed"],
  ["v040-skills-archive","an archived member's mounts keep the library in use until explicitly unmounted","Archived member mounts survive archive, block removal and can be unmounted by the owner"],
  ["v040-skills-governance-gate","a v8 leader needs the manage-skills governance action to use skill management tools","Without the task action the leader receives no skill management tools"],
  ["v040-skills-default","a member cannot manage skills and unregistered runtime entries follow the default policy","Member tool denial and runtime-adjustable default mounting both follow the template policy"]
]}]
*/
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { mount, source, withTeam } from '../host/team-kit.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { callTool } from '../ordinary/host.mjs'
const ENV_KEYS = ['HOME', 'TMPDIR', 'DSH_HOME', 'DSH_AGENTS_HOME']
const hashOf = text => 'sha256:' + createHash('sha256').update(text).digest('hex')

async function withSkills(run, options = {}) {
  const home = await newHome('skills-team')
  const workspace = await newHome('skills-project')
  const saved = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]))
  Object.assign(process.env, { HOME: home, TMPDIR: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents') })
  let host
  try {
    host = await mount(home, workspace)
    const skillDir = join(home, 'library', 'probe-skill')
    await mkdir(skillDir, { recursive: true })
    const first = '---\nname: probe-skill\ndescription: probe skill\n---\n\nfirst body\n'
    await writeFile(join(skillDir, 'SKILL.md'), first)
    const otherDir = join(home, 'library', 'other-skill')
    await mkdir(otherDir, { recursive: true })
    const other = '---\nname: other-skill\ndescription: other skill\n---\n\nother body\n'
    await writeFile(join(otherDir, 'SKILL.md'), other)
    const document = structuredClone((await source(1)).data)
    document.schemaVersion = 8
    document.skillLibraries = [{ id: 'local', path: join(home, 'library'), skills: [
      { name: 'probe-skill', hash: hashOf(first) },
      { name: 'other-skill', hash: hashOf(other) },
    ] }]
    const grant = {
      teamTools: { kind: 'allow', items: [
        'team_skill_status', 'team_skill_library_set', 'team_skill_library_remove',
        'team_member_skill_change', 'team_create_member',
      ] },
      builtinToolDeny: options.denySkill ? ['skill'] : [],
      skills: {
        default: options.defaultPolicy ?? 'disabled',
        entries: [
          { library: 'local', name: 'probe-skill', availability: 'available', mountOnStart: true },
          { library: 'local', name: 'other-skill', availability: 'disabled', mountOnStart: false },
        ],
      },
      mcp: { kind: 'allow', items: [] },
    }
    for (const template of [document.leader, ...document.members]) template.capabilities = structuredClone(grant)
    if (!options.noManageSkills) {
      document.teamEnvelope.allow.push('manage-skills')
      for (const entry of document.memberEnvelopes) entry.envelope.allow.push('manage-skills')
    }
    const text = writeBlueprint(document)
    const { digest } = await host.space.preview(text, workspace)
    const current = () => true
    const leader = await host.space.create({ workspace, name: 'Skill team', source: text, digest }, current)
    const member = await host.space.hire(leader, 'researcher', current)
    await run({ ...host, leader, member, workspace, home, current, first, writeSkill: async body => {
      const text = `---\nname: probe-skill\ndescription: probe skill\n---\n\n${body}\n`
      await writeFile(join(skillDir, 'SKILL.md'), text)
      return text
    } })
  } finally {
    try { await host?.stop() } finally {
      for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value
      await requireHome(home).catch(() => undefined)
      await requireHome(workspace).catch(() => undefined)
    }
  }
}

test('v8 libraries mount template skills before the first member turn and hide unlisted skills', async () => {
  await withSkills(async ({ ctx, space, leader, member, workspace, current }) => {
    const status = await callTool(ctx, leader.agent, 'team_skill_status', {})
    assert.equal(status.isError, false, JSON.stringify(status))
    const loaded = await callTool(ctx, member.agent, 'skill', { name: 'probe-skill' })
    assert.equal(loaded.isError, false, JSON.stringify(loaded))
    assert.match(JSON.stringify(loaded), /first body/)
    const missing = await callTool(ctx, member.agent, 'skill', { name: 'not-in-template' })
    assert.equal(missing.isError, true)
    const target = { team: leader.record.entry.team, workspace }
    const state = await space.skillStatus(target, current)
    assert.equal(state.libraries.length, 1)
    assert.equal(state.members[member.channel.binding.member][0].stale, false)
  })
})

test('leader library updates require an explicit member update mount and stale skills stop loading', async () => {
  await withSkills(async ({ ctx, space, leader, member, workspace, current, writeSkill }) => {
    const target = { team: leader.record.entry.team, workspace }
    const before = await space.skillStatus(target, current)
    const body = await writeSkill('second body')
    const set = await callTool(ctx, leader.agent, 'team_skill_library_set', {
      expectedRevision: before.revision,
      library: { id: 'local', path: before.libraries[0].path, skills: [{ name: 'probe-skill', hash: hashOf(body) }] },
    })
    assert.equal(set.isError, false, JSON.stringify(set))
    const stale = await space.skillStatus(target, current)
    const memberId = member.channel.binding.member
    assert.equal(stale.members[memberId][0].stale, true)
    const denied = await callTool(ctx, member.agent, 'skill', { name: 'probe-skill' })
    assert.equal(denied.isError, true)
    const updated = await callTool(ctx, leader.agent, 'team_member_skill_change', {
      expectedRevision: stale.revision, member: memberId, library: 'local', name: 'probe-skill', action: 'update',
    })
    assert.equal(updated.isError, false, JSON.stringify(updated))
    const refreshed = await callTool(ctx, member.agent, 'skill', { name: 'probe-skill' })
    assert.equal(refreshed.isError, false, JSON.stringify(refreshed))
    assert.match(JSON.stringify(refreshed), /second body/)
  })
})


test('skill governance refuses disabled entries, conflicts, in-use removals and stale revisions', async () => {
  await withSkills(async ({ space, leader, member, workspace, current }) => {
    const target = { team: leader.record.entry.team, workspace }
    const memberId = member.channel.binding.member
    const before = await space.skillStatus(target, current)
    const owner = { kind: 'owner' }
    await assert.rejects(
      space.memberSkillChange(target, { member: memberId, library: 'local', name: 'other-skill', action: 'mount' }, before.revision, current, owner),
      error => error instanceof Error && error.message.startsWith('SKILL_ENTRY_DISABLED'),
    )
    await assert.rejects(
      space.memberSkillChange(target, { member: memberId, library: 'local', name: 'missing-skill', action: 'mount' }, before.revision, current, owner),
      error => error instanceof Error && error.message.startsWith('SKILL_ENTRY_UNKNOWN'),
    )
    await assert.rejects(
      space.memberSkillChange(target, { member: memberId, library: 'local', name: 'probe-skill', action: 'mount' }, before.revision, current, owner),
      error => error instanceof Error && error.message.startsWith('SKILL_MOUNT_CONFLICT'),
    )
    await assert.rejects(
      space.memberSkillChange(target, { member: memberId, library: 'local', name: 'probe-skill', action: 'unmount' }, before.revision + 1, current, owner),
      error => error instanceof Error && error.message.startsWith('SKILL_REVISION_CONFLICT'),
    )
    await assert.rejects(
      space.skillLibraryRemove(target, 'local', before.revision, current, owner),
      error => error instanceof Error && error.message.startsWith('SKILL_ENTRY_IN_USE'),
    )
    await assert.rejects(
      space.skillLibrarySet(target, {
        id: 'local', path: before.libraries[0].path,
        skills: [{ name: 'probe-skill', hash: 'sha256:' + 'b'.repeat(64) }],
      }, before.revision, current, owner),
      error => error instanceof Error && error.message.startsWith('SKILL_CONTENT_INVALID'),
    )
    const unmounted = await space.memberSkillChange(target, { member: memberId, library: 'local', name: 'probe-skill', action: 'unmount' }, before.revision, current, owner)
    assert.ok(unmounted.revision > before.revision)
    const after = await space.skillStatus(target, current)
    assert.deepEqual(after.members[memberId] ?? [], [])
  })
})


test('builtinToolDeny removes the skill tool and its catalog from leader and member sessions', async () => {
  await withSkills(async ({ ctx, space, leader, member, workspace, current }) => {
    const status = await space.skillStatus({ team: leader.record.entry.team, workspace }, current)
    assert.equal(status.libraries.length, 1)
    const leaderCall = await callTool(ctx, leader.agent, 'skill', { name: 'probe-skill' })
    assert.equal(leaderCall.isError, true)
    const memberCall = await callTool(ctx, member.agent, 'skill', { name: 'probe-skill' })
    assert.equal(memberCall.isError, true)
  }, { denySkill: true })
})



test('v3 through v7 teams reject runtime skill library writes', async () => {
  await withTeam(async ({ space, workspace, leader, current }) => {
    const target = { team: leader.record.entry.team, workspace }
    await assert.rejects(
      space.skillLibrarySet(target, {
        id: 'local', path: '/tmp/skills', skills: [{ name: 'probe-skill', hash: 'sha256:' + 'a'.repeat(64) }],
      }, 0, current, { kind: 'owner' }),
      error => error instanceof Error && error.message.startsWith('SKILL_BLUEPRINT_VERSION_REQUIRED'),
    )
  })
})


test('a member cannot manage skills and unregistered runtime entries follow the default policy', async () => {
  await withSkills(async ({ ctx, space, leader, member, workspace, home, current }) => {
    const denied = await callTool(ctx, member.agent, 'team_skill_status', {})
    assert.equal(denied.isError, true)
    const target = { team: leader.record.entry.team, workspace }
    const before = await space.skillStatus(target, current)
    const trunk = before.libraries[0]
    const third = '---\nname: third-skill\ndescription: third skill\n---\n\nthird body\n'
    const thirdDir = join(home, 'library', 'third-skill')
    await mkdir(thirdDir, { recursive: true })
    await writeFile(join(thirdDir, 'SKILL.md'), third)
    const added = await space.skillLibrarySet(target, {
      id: 'second', path: trunk.path, skills: [{ name: 'third-skill', hash: hashOf(third) }],
    }, before.revision, current, { kind: 'owner' })
    assert.ok(added.revision > before.revision)
    const mounted = await space.memberSkillChange(target, {
      member: member.channel.binding.member, library: 'second', name: 'third-skill', action: 'mount',
    }, added.revision, current, { kind: 'owner' })
    assert.ok(mounted.revision > added.revision)
  }, { defaultPolicy: 'runtime-adjustable' })
})

test('a member cannot mount a same-name skill from a second runtime library', async () => {
  await withSkills(async ({ space, leader, member, workspace, current }) => {
    const target = { team: leader.record.entry.team, workspace }
    const before = await space.skillStatus(target, current)
    const trunk = before.libraries[0]
    const added = await space.skillLibrarySet(target, {
      id: 'second', path: trunk.path, skills: [{ name: 'probe-skill', hash: trunk.skills[0].hash }],
    }, before.revision, current, { kind: 'owner' })
    await assert.rejects(
      space.memberSkillChange(target, {
        member: member.channel.binding.member, library: 'second', name: 'probe-skill', action: 'mount',
      }, added.revision, current, { kind: 'owner' }),
      error => error instanceof Error && error.message.startsWith('SKILL_MOUNT_CONFLICT'),
    )
  }, { defaultPolicy: 'runtime-adjustable' })
})

test('an archived member keeps the library in use until explicitly unmounted', async () => {
  await withSkills(async ({ space, leader, member, workspace, current }) => {
    const target = { team: leader.record.entry.team, workspace }
    const memberId = member.channel.binding.member
    const archived = await space.memberLife(leader, {
      member: memberId, commandId: 'skills-archive-1', expectedRevision: leader.channel.team().revision, action: 'archive',
    }, current)
    assert.equal(archived.status, 'ARCHIVED')
    const before = await space.skillStatus(target, current)
    await assert.rejects(
      space.skillLibraryRemove(target, 'local', before.revision, current, { kind: 'owner' }),
      error => error instanceof Error && error.message.startsWith('SKILL_ENTRY_IN_USE'),
    )
    await space.memberSkillChange(target, {
      member: memberId, library: 'local', name: 'probe-skill', action: 'unmount',
    }, before.revision, current, { kind: 'owner' })
    await space.memberSkillChange(target, {
      member: 'leader', library: 'local', name: 'probe-skill', action: 'unmount',
    }, (await space.skillStatus(target, current)).revision, current, { kind: 'owner' })
    const removed = await space.skillLibraryRemove(target, 'local', (await space.skillStatus(target, current)).revision, current, { kind: 'owner' })
    assert.ok(removed.revision > before.revision)
  })
})


test('a v8 leader needs the manage-skills governance action to use skill management tools', async () => {
  await withSkills(async ({ ctx, leader }) => {
    const denied = await callTool(ctx, leader.agent, 'team_skill_status', {})
    assert.equal(denied.isError, true)
  }, { noManageSkills: true })
})
