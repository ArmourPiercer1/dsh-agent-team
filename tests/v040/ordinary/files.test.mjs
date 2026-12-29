/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R5.4首","variant":"guard-files","evidence":["test:pass"],"tests":[
  ["v040-guard-files-1","native fs write and edit follow independent policy grants","Real native write and edit obey separate tool policies and reject a stale version without revealing the previous content"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { activateGuard } from '../../../packages/session-guard/src/index.ts'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { installHost, addWorkspace, createAgent, callTool } from './host.mjs'

test('native fs write and edit follow independent policy grants', { timeout: 30_000 }, async () => {
  const envKeys = ['HOME', 'TMPDIR', 'DSH_HOME', 'DSH_AGENTS_HOME']
  const previous = envKeys.map(key => [key, process.env[key]])
  const home = await newHome('ordinary-files')
  const workspaceBase = await newHome('ordinary-files-workspace')
  const managed = join(workspaceBase, 'managed')
  const policyPath = join(managed, '.dsh-guard', 'policy.yaml')
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  let activation, created
  try {
    Object.assign(process.env, { HOME: home, TMPDIR: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents') })
    await Promise.all([
      mkdir(join(managed, 'work'), { recursive: true }),
      mkdir(join(managed, 'outside'), { recursive: true }),
      mkdir(join(managed, '.dsh-guard'), { recursive: true }),
    ])
    const oldText = 'old-content-' + randomUUID()
    const newText = 'new-content-' + randomUUID()
    const editBefore = 'edit-before-' + randomUUID()
    const editAfter = 'edit-after-' + randomUUID()
    const blockedText = 'blocked-' + randomUUID()
    await Promise.all([
      writeFile(join(managed, 'work', 'existing.txt'), oldText),
      writeFile(join(managed, 'work', 'edit.txt'), editBefore),
      writeFile(join(managed, 'outside', 'blocked.txt'), blockedText),
    ])
    const policy = body => `version: 1\ntools:\n${body}`
    await writeFile(policyPath, policy('  write:\n    write:\n      allow: [work]\n'))

    await installHost(ctx, home, 'http://127.0.0.1', { delegates: [] })
    await addWorkspace(ctx, managed)
    activation = await activateGuard(ctx, {
      home, user: String(process.geteuid()), hostId: randomUUID(), workspaces: () => ctx.workspaceRegistry.list(),
    })
    created = await createAgent(ctx, managed, activation.id)
    const agent = created.agent
    const id = agent.session.id
    const accept = async challenge => {
      assert.ok(challenge, 'policy confirmation required')
      activation.accept(id, challenge)
      await activation.ready(agent)
    }
    await accept(activation.begin(id))
    const write = (file_path, content) => callTool(ctx, agent, 'write', { file_path, content })
    const edit = (file_path, old_string, new_string) => callTool(ctx, agent, 'edit', { file_path, old_string, new_string })
    const read = file_path => callTool(ctx, agent, 'read', { file_path })
    const disk = rel => readFile(join(managed, rel), 'utf8')
    const succeed = async (call, label) => {
      const result = await call
      assert.ok(!result.isError, label + ': ' + JSON.stringify(result.value))
      return result
    }
    const refuse = async (call, label) => {
      const result = await call
      assert.equal(result.isError, true, label)
      return result
    }
    const apply = async body => {
      await writeFile(policyPath, policy(body))
      await accept(activation.reload(id))
    }

    assert.equal(await disk('work/existing.txt'), oldText)
    await succeed(write('work/created.txt', newText), 'write creates a file in an existing directory')
    assert.equal(await disk('work/created.txt'), newText)
    const overwrite = await succeed(write('work/existing.txt', newText), 'write overwrites a regular file')
    assert.equal(await disk('work/existing.txt'), newText)
    assert.equal(JSON.stringify(overwrite).includes(oldText), false, 'write-only result must not expose old content')
    await refuse(write('outside/blocked.txt', 'tampered'), 'write outside allow must be refused')
    assert.equal(await disk('outside/blocked.txt'), blockedText)
    await succeed(write('work/after-deny.txt', newText), 'another allowed write succeeds after a refusal')
    assert.equal(await disk('work/after-deny.txt'), newText)
    const noRead = await refuse(read('work/existing.txt'), 'write grant must not authorize read')
    assert.equal(JSON.stringify(noRead).includes(newText), false, 'refused read must not expose content')

    await apply('  edit:\n    read:\n      allow: [work]\n')
    await refuse(edit('work/edit.txt', editBefore, editAfter), 'edit without its write grant must fail')
    assert.equal(await disk('work/edit.txt'), editBefore)

    await apply('  read:\n    read:\n      allow: [work]\n  edit:\n    write:\n      allow: [work]\n')
    const readAllowed = await succeed(read('work/edit.txt'), 'read reads an allowed file')
    assert.ok(JSON.stringify(readAllowed.value).includes(editBefore))
    await refuse(edit('work/edit.txt', editBefore, editAfter), 'read grant must not satisfy edit read requirement')
    assert.equal(await disk('work/edit.txt'), editBefore)

    await apply('  edit:\n    read:\n      allow: [work]\n    write:\n      allow: [work]\n')
    await refuse(edit('outside/blocked.txt', blockedText, 'tampered'), 'edit outside allow must fail')
    assert.equal(await disk('outside/blocked.txt'), blockedText)
    await succeed(edit('work/edit.txt', editBefore, editAfter), 'edit with both own grants succeeds after a refusal')
    assert.equal(await disk('work/edit.txt'), editAfter)
    const noReadFromEdit = await refuse(read('work/edit.txt'), 'edit read grant must not authorize read')
    assert.equal(JSON.stringify(noReadFromEdit).includes(editAfter), false, 'refused read must not expose edited content')
  } finally {
    try {
      try { await created?.dispose() } finally { await activation?.close() }
    } finally {
      try { await ctx.fiber.dispose() } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
      try { await rm(await requireHome(home), { recursive: true }) } finally {
          await rm(await requireHome(workspaceBase), { recursive: true })
        }
      }
    }
  }
})
