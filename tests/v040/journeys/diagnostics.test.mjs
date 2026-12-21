/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"diagnostics-owner","evidence":["test:pass"],"tests":[
  ["v040-diagnostics-owner-1","Only the owner can inspect installed Team readiness and diagnosis never opens a store","Check authentication, fixed report fields, installed package version and store counters before and after explicit Team creation"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withManagement } from '../host/management.mjs'
import { CHECK_IDS, readManifest } from '../../../scripts/v040/doctor.mjs'
import { reviewBlueprint } from '../support/review-web.mjs'

test('Only the owner can inspect installed Team readiness and diagnosis never opens a store', async () => {
  await withManagement(async ({ controller, rpc, request, workspace }) => {
    const opened = () => controller.runtime.diagnostics().storesOpened
    const before = opened()
    const peer = { principal: { kind: 'agent' }, interactions: 'answer', signal: new AbortController().signal }
    const denied = await request('diagnostics', {}, peer)
    assert.equal(denied.status, 403)
    assert.equal(denied.result.value, undefined)
    const malformed = await request('diagnostics', { workspace })
    assert.notEqual(malformed.status, 200)
    const report = await rpc('diagnostics', {})
    assert.equal(report.version, readManifest().version)
    assert.deepEqual(report.checks.map(item => item.id), CHECK_IDS)
    assert.equal(opened(), before)
    const statuses = Object.fromEntries(report.checks.map(item => [item.id, item.status]))
    assert.equal(statuses.installation, 'ready')
    assert.equal(statuses.routing, 'ready')
    assert.equal(statuses.tools, 'ready')
    assert.equal(statuses.storage, 'missing-evidence')
    assert(!JSON.stringify(report).includes(workspace))
    assert(!JSON.stringify(report).includes(process.env.DSH_HOME))
    const source = await reviewBlueprint(workspace)
    const input = { workspace, source }
    const { digest } = await rpc('preview', input)
    await rpc('create', { ...input, digest, name: 'Diagnostic fixture' })
    const afterCreate = opened()
    assert.ok(afterCreate > before)
    const after = await rpc('diagnostics', {})
    assert.equal(after.checks.find(item => item.id === 'storage').status, 'ready')
    assert.equal(opened(), afterCreate)
  })
})
