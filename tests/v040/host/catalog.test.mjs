/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"catalog","evidence":["test:pass"],"tests":[
  ["v040-r51-catalog","team blueprint catalog fixes raw bytes, rejects stale previews and restores after restart","Blueprint selection binds an unchanged source and valid workspace"]
]}]
*/
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { decodeBlueprint } from '@dsh-agent-team/domain'
import { openStore } from '@dsh-agent-team/storage'
import { CatalogError, createBlueprintCatalog } from '../../../packages/runtime/src/composition/catalog.ts'
import { newHome, requireHome } from '../support/home.mjs'

function expectedTemplates(document) {
  const one = (template, role) => {
    const policy = template.capabilities?.permissions
    return {
      templateId: template.templateId,
      role,
      modelPreference: template.modelPreference ?? null,
      permissions: policy === undefined
        ? null
        : { default: policy.default, allow: policy.allow, ask: policy.ask, deny: policy.deny },
    }
  }
  return [one(document.data.leader, 'leader'), ...document.data.members.map((member) => one(member, 'member'))]
}

function refuses(code, action) {
  assert.throws(action, (error) => {
    assert.ok(error instanceof CatalogError)
    assert.equal(error.code, code)
    return true
  })
}

test('team blueprint catalog fixes raw bytes, rejects stale previews and restores after restart', async () => {
  const home = await requireHome(await newHome('catalog'))
  const workspace = await newHome('catalog-workspace')
  let store
  try {
    store = openStore({ home, workspace, mode: 'initialize' })
    const catalog = createBlueprintCatalog(store.repository)

    const bwrapBytes = readFileSync(new URL('../domain/blueprints/v6-bwrap.yaml', import.meta.url))
    const bwrapText = bwrapBytes.toString('utf8')
    const bwrapDoc = decodeBlueprint(bwrapText)
    const bwrapPreview = catalog.preview(bwrapBytes)
    assert.equal(bwrapPreview.version, bwrapDoc.version)
    assert.equal(bwrapPreview.contentHash, bwrapDoc.contentHash)
    assert.equal(bwrapPreview.sandboxBackend, 'bwrap')
    assert.deepEqual(bwrapPreview.templates, expectedTemplates(bwrapDoc))
    assert.ok(Object.isFrozen(bwrapPreview) && Object.isFrozen(bwrapPreview.templates))

    const one = catalog.create('team-one', bwrapBytes, bwrapPreview)
    assert.equal(one.contentHash, bwrapDoc.contentHash)
    assert.equal(one.bytesHash, bwrapPreview.bytesHash)
    assert.equal(one.blueprint.source, bwrapDoc.source)
    assert.deepEqual(one.blueprint.data, bwrapDoc.data)

    const v7Bytes = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url))
    const v7Text = v7Bytes.toString('utf8')
    const v7Doc = decodeBlueprint(v7Text)
    const v7Preview = catalog.preview(v7Bytes)
    assert.equal(v7Preview.sandboxBackend, v7Doc.backend)
    assert.equal(v7Preview.templates.length, 1 + v7Doc.data.members.length)
    assert.deepEqual(v7Preview.templates, expectedTemplates(v7Doc))

    const revisedText = v7Text.replace('metadata: {}', 'metadata: { note: revised }')
    assert.notEqual(revisedText, v7Text)
    const revisedBytes = Buffer.from(revisedText, 'utf8')
    const revisedDoc = decodeBlueprint(revisedText)
    assert.notEqual(revisedDoc.contentHash, v7Doc.contentHash)
    const revisedPreview = catalog.preview(revisedBytes)
    assert.notEqual(revisedPreview.bytesHash, v7Preview.bytesHash)

    refuses('PREVIEW_STALE', () => catalog.create('team-two', revisedBytes, v7Preview))
    refuses('BLUEPRINT_NOT_FOUND', () => catalog.restore('team-two'))
    const two = catalog.create('team-two', revisedBytes, revisedPreview)
    assert.equal(two.contentHash, revisedDoc.contentHash)

    refuses('BLUEPRINT_EXISTS', () => catalog.create('team-one', revisedBytes, revisedPreview))
    const unchanged = catalog.restore('team-one')
    assert.equal(unchanged.contentHash, bwrapDoc.contentHash)
    assert.equal(unchanged.blueprint.source, bwrapDoc.source)

    const instanceId = store.instanceId
    store.close()
    store = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })
    const restarted = createBlueprintCatalog(store.repository)
    const restoredOne = restarted.restore('team-one')
    assert.equal(restoredOne.contentHash, bwrapDoc.contentHash)
    assert.equal(restoredOne.bytesHash, bwrapPreview.bytesHash)
    assert.equal(restoredOne.blueprint.source, bwrapDoc.source)
    assert.deepEqual(restoredOne.blueprint.data, bwrapDoc.data)
    const restoredTwo = restarted.restore('team-two')
    assert.equal(restoredTwo.contentHash, revisedDoc.contentHash)
    assert.equal(restoredTwo.blueprint.source, revisedDoc.source)
    assert.notEqual(restoredOne.contentHash, restoredTwo.contentHash)
  } finally {
    if (store !== undefined) store.close()
    for (const dir of [home, workspace]) await rm(await requireHome(dir), { recursive: true })
  }
})
