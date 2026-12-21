/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"history-cancel","evidence":["test:pass"],"tests":[
  ["v040-history-cancel-1","Closing history cancels navigation when an earlier open finishes late","A delayed real open reply cannot redirect the user or dismiss a newly opened dialog after history was closed."]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { withTeamWeb } from '../support/team-web.mjs'
import { button, inspect, tab } from '../support/review-web.mjs'
import { source } from '../host/team-kit.mjs'

test('Closing history cancels navigation when an earlier open finishes late', async () => {
  await withTeamWeb({
    respond() { assert.fail('History must not start a model turn') },
    async exercise({ page, workspace }) {
      const input = { workspace, source: (await source()).source }
      const { digest } = await inspect(page, 'preview', input)
      const { team } = await inspect(page, 'create', { ...input, digest, name: '整理周报' })
      const start = page.url()
      const release = Promise.withResolvers<void>()
      const received = Promise.withResolvers<void>()
      const request = req => req.url().endsWith('/dsh-agent-team/v040') &&
        req.method() === 'POST' && req.postDataJSON().action === 'open'
      await page.route('**/dsh-agent-team/v040', async route => {
        if (!request(route.request())) return route.continue()
        received.resolve()
        await release.promise
        await route.continue()
      })
      await button(page, '新建团队').click()
      await button(page, '历史团队').click()
      const history = page.getByRole('dialog', { name: '历史团队' })
      await history.getByText('整理周报', { exact: true }).click()
      await received.promise
      let settled
      try {
        await button(history, '关闭').click()
        await history.waitFor({ state: 'hidden' })
        await button(page, '新建团队').click()
        settled = page.waitForResponse(response => request(response.request()))
      } finally {
        release.resolve()
      }
      const result = await settled
      assert.equal(result.status(), 200)
      await result.finished()
      await inspect(page, 'show', { workspace, team })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.equal(page.url() === start, true, 'the user stayed in the previous conversation')
      assert.equal(await tab(page, '团队').count(), 0)
      assert.equal(await page.getByRole('dialog', { name: '新建团队' }).isVisible(), true)
    },
  })
})
