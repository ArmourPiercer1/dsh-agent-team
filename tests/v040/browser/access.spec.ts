/* v040-scenarios
[{"group":"browser","product":"team","host":"rc31","backend":"none","owner":"R5.3","variant":"team-access","evidence":["test:pass"],"tests":[
  ["v040-team-access-1","Expired access clears the live team and reconnects in the selected native tab","Installed Web drops the last snapshot on text and JSON access refusals and retries in-place without a model turn"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { button, tab, withReviewWeb } from '../support/review-web.mjs'

test('Expired access clears the live team and reconnects in the selected native tab', async () => {
  await withReviewWeb(async ({ page, name, events }) => {
    await button(page, '历史团队').click()
    await button(page, name).click()
    const team = tab(page, '团队')
    await team.click()
    const dashboard = page.getByRole('group', { name: '团队状态摘要' })
    const endpoint = '**/dsh-agent-team/v040'
    for (const [contentType, body] of [
      ['text/plain', 'Forbidden'],
      ['application/json', '{"error":"TEAM_OWNER_REQUIRED"}'],
    ]) {
      await dashboard.waitFor()
      const deny = (route) =>
        route.request().postDataJSON()?.action === 'show'
          ? route.fulfill({ status: 403, contentType, body })
          : route.fallback()
      await page.route(endpoint, deny)
      await button(page, '刷新团队').click()
      await page.getByText('请用有权管理团队的设备重新连接。', { exact: false }).waitFor()
      assert.equal(await dashboard.count(), 0)
      assert.equal(await button(page, /Researcher 1/).count(), 0)
      assert.equal(await team.getAttribute('aria-selected'), 'true')
      await page.unroute(endpoint, deny)
      await button(page, '重试').click()
      await dashboard.waitFor()
      await button(page, /Researcher 1/).waitFor()
      assert.equal(await team.getAttribute('aria-selected'), 'true')
    }
    assert.deepEqual(events, [])
  })
})
