/* v040-scenarios
[{"group":"browser","product":"team","host":"rc31","backend":"none","owner":"R5.3首","variant":"card","evidence":["test:pass"],"tests":[
  ["v040-r53first-card","Team is a persistent native conversation tab and a denial on the card is final","In an installed rc31 browser the user switches between Chat, Trace and Team, keeps a draft and denies a real one-time operation without writing"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { button, editor, send, tab, withReviewWeb } from '../support/review-web.mjs'

test('Team is a persistent native conversation tab and a denial on the card is final', async () => {
  await withReviewWeb(async ({ page, workspace, show, events, name }) => {
    await button(page, '历史团队').click()
    await button(page, name).click()
    await tab(page, '团队').waitFor()
    const team = tab(page, '团队')
    const chat = tab(page, '对话')
    const trace = tab(page, '轨迹')
    assert.deepEqual((await page.getByRole('tab').allTextContents()).slice(0, 3), ['对话', '轨迹', '团队'])
    await chat.click()
    const draft = editor(page)
    await draft.fill('保留的草稿')
    await team.click()
    await button(page, /Researcher 1/).waitFor()
    assert.equal(await team.getAttribute('aria-selected'), 'true')
    assert.ok(!(await draft.isVisible()))
    await trace.click()
    assert.equal(await trace.getAttribute('aria-selected'), 'true')
    await chat.click()
    assert.equal(await draft.evaluate((e) => (e.isContentEditable ? e.textContent : e.value)), '保留的草稿')
    await team.click()
    await button(page, /Researcher 1/).click()
    await button(page, '进入成员会话').click()
    await button(page, '返回 Leader').first().waitFor()
    await chat.click()
    assert.deepEqual(events, [])
    await send(page, '请求裁决')
    const card = page.getByRole('region', { name: '待我审批' })
    await button(card, '查看申请').click()
    await card.getByText('额外读取').waitFor()
    await card.getByText('额外写入').waitFor()
    assert.equal((await show()).reviews.pendingCount, 1)
    await button(card, '拒绝').click()
    await card.waitFor({ state: 'hidden' })
    await page.getByText('已收到结果 review-1', { exact: true }).first().waitFor()
    const { reviews } = await show()
    assert.equal(reviews.pendingCount, 0)
    assert.equal(reviews.resolved[0].status, 'denied')
    await assert.rejects(access(join(workspace, 'review', 'runs')), { code: 'ENOENT' })
  })
})
