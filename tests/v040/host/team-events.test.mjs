/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"team-events","evidence":["test:pass"],"tests":[
  ["v040-r51-team-events","Team timeline stamps committed events once and never publishes message contents or results","Replaying a committed event never duplicates it or publishes message content"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { openStore } from '@dsh-agent-team/storage'
import { newHome, requireHome } from '../support/home.mjs'
import { createSignals } from '../../../packages/runtime/src/composition/signals.ts'
import { recentEvents, rememberEvent } from '../../../packages/runtime/src/composition/team-events.ts'

test('Team timeline stamps committed events once and never publishes message contents or results', async t => {
  const home = await newHome('timeline-store')
  const workspace = await newHome('timeline-work')
  const store = openStore({ home, workspace, mode: 'initialize' })
  let time = 20
  const signals = createSignals(store.repository, () => time++, rememberEvent)
  t.after(async () => {
    signals.dispose()
    store.close()
    for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
  })
  const { repository } = signals
  const state = { id:'one', members:[{id:'m'}], leader:'boss' }
  const work = 'dsh.work.v1:state:one'
  const mail = 'dsh.messages.v1:state:one'
  repository.transaction(tx => { tx.create(work, {}); tx.create(mail, {}) })
  const read = () => repository.transaction(tx => recentEvents(tx, state))
  const start = tx => tx.append(work,'call','work',{ action:{kind:'assign', actor:'boss',id:'m'}, result:'private' })
  assert.throws(()=>repository.transaction(tx=>{start(tx); throw new Error('undo')}),/undo/)
  assert.deepEqual(read(), [])
  repository.transaction(start)
  const before = read()
  repository.transaction(start)
  assert.deepEqual(read(),before)
  repository.transaction(tx => tx.append(mail,'letter','message.submitted',{recipient:'m',body:'private'}))
  const events = read()
  assert.deepEqual(events.map(e=>e.kind),['message.submitted','assign'])
  assert.deepEqual(events.map(e=>e.at),[22,21])
  assert.ok(!JSON.stringify(events).includes('private'))
  assert.deepEqual(repository.transaction(tx=>recentEvents(tx,{...state,id:'other'})),[])
  repository.transaction(tx=>{
    for(let n=0;n<101;n++) tx.append(mail,'more-'+n,'message.outcome',{status:'delivered'})
  })
  assert.equal(read().length,100)
  assert.equal(read()[0].id,'mail-102')
})
