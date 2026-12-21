/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"view-isolation","evidence":["test:pass"],"tests":[
  ["v040-view-isolation-1","Team event filters stay with each Leader in one workspace","Two real Leaders each keep a different event selection after switching through history, with the same workspace and no model turns"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { withTeamWeb } from '../support/team-web.mjs'
import { button, inspect, tab } from '../support/review-web.mjs'
import { source } from '../host/team-kit.mjs'

test('Team event filters stay with each Leader in one workspace', async () => {
  let turns = 0
  await withTeamWeb({
    respond() {
      turns++
      return [{ type: 'text', text: 'unexpected' }]
    },
    async exercise({ page, workspace }) {
      const input = { workspace, source: (await source()).source }
      const { digest } = await inspect(page, 'preview', input)
      const first = '版本计划'
      const second = '用户调研'
      for (const name of [first, second]) await inspect(page, 'create', { ...input, digest, name })

      const team = tab(page, '团队')
      const events = button(page, '团队事件')
      const filters = page.getByRole('group', { name: '事件类别' })
      const open = async name => {
        await button(page, '历史团队').click()
        const history = page.getByRole('dialog', { name: '历史团队' })
        await button(history, name).click()
        await history.waitFor({ state: 'hidden' })
        await team.click()
        await page.getByLabel('团队概况').filter({ hasText: name }).waitFor()
      }
      const choose = async name => {
        assert.equal(await events.getAttribute('aria-pressed'), 'false')
        await events.click()
        await filters.waitFor()
        assert.equal(await button(filters, '全部').getAttribute('aria-pressed'), 'true')
        await button(filters, name).click()
        assert.equal(await button(filters, name).getAttribute('aria-pressed'), 'true')
      }

      await open(first)
      await choose('消息')
      await open(second)
      await choose('团队与工作')
      for (const [name, filter] of [
        [first, '消息'],
        [second, '团队与工作'],
      ]) {
        await open(name)
        assert.equal(await team.getAttribute('aria-selected'), 'true')
        assert.equal(await events.getAttribute('aria-pressed'), 'true')
        assert.equal(await button(filters, filter).getAttribute('aria-pressed'), 'true')
      }
      assert.equal(turns, 0)
    },
  })
})
