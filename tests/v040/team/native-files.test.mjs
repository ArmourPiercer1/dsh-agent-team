/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"native-files","evidence":["test:pass"],"tests":[
  ["v040-r52-native-files","Team publishes and edits under distinct native file grants","Use the actual rc31 member tools to create and overwrite files, verify the edit binding is independent of read and write, and keep the Leader free of member rights"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { withTeam, source } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

test('Team publishes and edits under distinct native file grants', async () => {
  await withTeam(async ({ ctx, workspace, space, current }) => {
    const project = structuredClone((await source()).data)
    const rule = (...paths) => ({ mode:'restricted', allow:paths.map(p => '@WORKSPACE@/' + p), ask:[], deny:[] })
    const [read] = project.toolBindings
    const bind = (name, input, output) => ({
      ...read, name, io: {...read.io, read:rule(...input), write:rule(...output)},
    })
    project.toolBindings.push(bind('write', [], ['out']), bind('edit', ['out/notes'], ['out/notes']))
    const operator = project.memberIoCeilings.find(item => item.templateId === 'operator')
    operator.io.read = rule('src','out/notes')
    const data = writeBlueprint(project)
    await mkdir(join(workspace,'out','notes'), {recursive:true})
    await mkdir(join(workspace,'src'), {recursive:true})
    const text = 'initial value'
    await writeFile(join(workspace,'src','old.txt'),text)
    const { digest } = await space.preview(data,workspace)
    const leader = await space.create({workspace, name:'File permissions', source:data, digest}, current)
    const member = await space.hire(leader,'operator',current)
    const write = (agent,file_path,content) => callTool(ctx,agent,'write',{file_path,content})
    const edit = file_path => callTool(ctx,member.agent,'edit',{file_path,old_string:'initial',new_string:'revised'})
    const disk = path => readFile(join(workspace,path),'utf8')
    const note = 'out/notes/start.txt'
    assert.equal((await write(leader.agent,note,text)).isError,true)
    await assert.rejects(disk(note),{code:'ENOENT'})
    const created = await write(member.agent,note,text)
    assert.ok(!created.isError,JSON.stringify(created))
    assert.equal(await disk(note),text)
    assert.equal((await callTool(ctx,member.agent,'read',{file_path:note})).isError,true)
    const edited = await edit(note)
    assert.ok(!edited.isError,JSON.stringify(edited))
    assert.equal(await disk(note),'revised value')
    const overwritten = await write(member.agent,note,'public value')
    assert.ok(!overwritten.isError,JSON.stringify(overwritten))
    assert.ok(!JSON.stringify(overwritten).includes('revised value'))
    assert.equal(await disk(note),'public value')
    assert.equal((await write(member.agent,'src/old.txt','no')).isError,true)
    assert.equal((await edit('src/old.txt')).isError,true)
    assert.equal(await disk('src/old.txt'),text)
    assert.ok(!(await callTool(ctx,member.agent,'read',{file_path:'src/old.txt'})).isError)
  })
})
