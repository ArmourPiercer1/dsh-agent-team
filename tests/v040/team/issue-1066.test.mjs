/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R7.11","variant":"issue-1066","evidence":["test:pass"],"tests":[
  ["v040-issue-1066-create-parents","Member write creates absent parent directories inside its allowed write tree","A real Team member writes a file under a not-yet-existing directory inside its granted write tree; writes outside the granted tree and through a symlinked parent remain refused"]]}]
*/
import assert from 'node:assert/strict'
import { mkdir, readFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { withTeam, source } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

test('Member write creates absent parent directories inside its allowed write tree', async () => {
  await withTeam(async ({ ctx, workspace, space, current }) => {
    const project = structuredClone((await source()).data)
    const rule = (...paths) => ({ mode:'restricted', allow:paths.map(p => '@WORKSPACE@/' + p), ask:[], deny:[] })
    const [read] = project.toolBindings
    const bind = (name, input, output) => ({
      ...read, name, io: {...read.io, read:rule(...input), write:rule(...output)},
    })
    project.toolBindings.push(bind('write', [], ['out']), bind('edit', ['out/notes'], ['out/notes']))
    const operator = project.memberIoCeilings.find(item => item.templateId === 'operator')
    operator.io.read = rule('out/notes')
    const data = writeBlueprint(project)
    await mkdir(join(workspace, 'out'), { recursive: true })
    const { digest } = await space.preview(data, workspace)
    const leader = await space.create({ workspace, name: 'File permissions', source: data, digest }, current)
    const member = await space.hire(leader, 'operator', current)
    const write = file_path => callTool(ctx, member.agent, 'write', { file_path, content: 'nested result' })
    const inside = 'out/new/deep/result.txt'
    const created = await write(inside)
    assert.equal(created.isError, false, JSON.stringify(created))
    assert.equal(await readFile(join(workspace, inside), 'utf8'), 'nested result')
    const outside = await write('../outside.txt')
    assert.equal(outside.isError, true)
    await assert.rejects(readFile(join(workspace, '..', 'outside.txt'), 'utf8'), { code: 'ENOENT' })
    await mkdir(join(workspace, 'elsewhere'), { recursive: true })
    await symlink(join(workspace, 'elsewhere'), join(workspace, 'out', 'link'))
    const linked = await write('out/link/deep/result.txt')
    assert.equal(linked.isError, true)
    await assert.rejects(readFile(join(workspace, 'elsewhere', 'deep', 'result.txt'), 'utf8'), { code: 'ENOENT' })
  })
})
