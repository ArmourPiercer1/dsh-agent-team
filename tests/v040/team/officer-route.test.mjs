/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"officer-route","evidence":["test:pass"],"tests":[
  ["v040-officer-route-1","Only an appointed Officer receives routed waits and may decide a bound command","A routed Officer in the installed Team package is unique, waits for one request and cannot decide another scope or execute twice"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeBlueprint, writeBlueprint } from '@dsh-agent-team/domain'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withManagement } from '../host/management.mjs'
import { reviewBlueprint } from '../support/review-web.mjs'
import { callTool } from '../ordinary/host.mjs'

test('Only an appointed Officer receives routed waits and may decide a bound command',async()=>{
  await withManagement(async({ctx,workspace,rpc,request})=>{
    const config = structuredClone(decodeBlueprint(await reviewBlueprint(workspace)).data)
    config.reviewRouting = {
      enabled:true, officerTemplateId:'researcher',
      ordinaryToolApprovals:{default:'officer',leaderExceptions:[]},
      whenOfficerUnavailable:'hold',
    }
    config.memberEnvelopes.find(row=>row.templateId==='researcher').envelope.allow.push('resolve-control')
    config.quotas.members={maxInstances:3,maxConcurrent:3}
    const source = writeBlueprint(config)
    const {digest} = await rpc('preview',{workspace,source})
    const {team,sessionId} = await rpc('create',{name:'Review routing',source,workspace,digest})
    const target = {team,workspace}
    const show = ()=>rpc('show',target)
    const hire = async template=>{
      const {member} = await rpc('hire',{...target,template,revision:(await show()).revision})
      const opened=await rpc('open',{...target,member})
      return ctx.agents.get(opened.sessionId)
    }
    const leader=ctx.agents.get(sessionId)
    const worker=await hire('operator')
    assert.equal(ctx.tools.get('team_resolve_control',worker),undefined)
    assert.equal(ctx.tools.get('wait_agent',worker),undefined)
    const reviewer=await hire('researcher')
    const {revision} = await show()
    const duplicate=await request('hire',{...target,template:'researcher',revision})
    assert.equal(duplicate.status,409)
    assert.equal((await show()).revision,revision)
    assert.ok(ctx.tools.get('wait_agent',reviewer))
    const call = async(agent,name,args={})=>{
      const result=await callTool(ctx,agent,name,args)
      assert.ok(!result.isError,result.error?.message??name)
      return JSON.parse(result.value)
    }
    const waiting = call(reviewer,'wait_agent',{timeout_ms:2500})
    const command='echo once >> review/runs'
    const ask=call(worker,'team_shell_ask',{command,write:['review']})
    const notice=await waiting
    assert.equal(notice.reason,'message')
    assert.equal(notice.messages.length,1)
    assert.equal(notice.messages[0].status,'delivered')
    assert.match(notice.messages[0].body,/^Team approval request /)
    assert.equal((await call(leader,'wait_agent',{timeout_ms:80})).reason,'timeout')
    const {pending} = await call(reviewer,'team_list_pending_control')
    const {member,id,digest:proof,revision:version} = pending[0]
    assert.equal(pending[0].command,command)
    assert.equal(id,(await show()).reviews.pending[0].id)
    const decision={member,id,digest:proof,revision:version,decision:'approve'}
    assert.ok((await callTool(ctx,worker,'team_resolve_control',decision)).isError)
    assert.ok((await callTool(ctx,reviewer,'team_resolve_control',{...decision,actor:'owner'})).isError)
    assert.equal((await call(reviewer,'team_resolve_control',{...decision,digest:'outdated'})).status,'stale')
    assert.equal((await call(reviewer,'team_resolve_control',decision)).status,'approved')
    assert.equal((await ask).code,0)
    assert.equal((await rpc('decide',{...target,...decision})).status,'stale')
    assert.equal(await readFile(join(workspace,'review','runs'),'utf8'),'once\n')
    assert.equal((await call(reviewer,'team_list_pending_control')).pending.length,0)
    const former=(await show()).members.find(row=>row.template==='researcher')
    const change = async(operation,requestId)=>({
      ...target,member:former.id,revision:(await show()).revision,operation,requestId
    })
    await rpc('member-life',await change('archive','archive-officer'))
    const replacement=await hire('researcher')
    assert.ok(ctx.tools.get('wait_agent',replacement))
    assert.equal((await request('member-life',await change('restore','restore-former'))).status,409)
    const next = call(worker,'team_shell_ask',{command,write:['review']})
    const replacementNotice=await call(replacement,'wait_agent',{timeout_ms:2500})
    assert.equal(replacementNotice.reason,'message')
    assert.match(replacementNotice.messages[0].body,/^Team approval request /)
    const listed=await call(replacement,'team_list_pending_control')
    const fresh=listed.pending[0]
    assert.ok(fresh && fresh.id!==id)
    const answer={member:fresh.member,id:fresh.id,revision:fresh.revision,digest:fresh.digest,decision:'deny'}
    assert.ok((await callTool(ctx,reviewer,'team_resolve_control',answer)).isError)
    assert.equal((await call(replacement,'team_resolve_control',answer)).status,'denied')
    assert.equal((await next).status,'denied')
    assert.equal(await readFile(join(workspace,'review','runs'),'utf8'),'once\n')
  })
})
