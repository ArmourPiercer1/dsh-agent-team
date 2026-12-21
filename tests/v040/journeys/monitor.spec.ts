/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"monitor","evidence":["test:pass"],"tests":[
  ["v040-monitor-1","Team remains a native selected view while another window requests approval","Chat, trace and Team share a native tab list. The Leader keeps focus, the selected view and filtered events while the badge updates and after returning from a member on reload. The dashboard presents one actionable request in readable text and accessible names."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { button, send, tab, withReviewWeb } from '../support/review-web.mjs'

test('Team remains a native selected view while another window requests approval', async () => {
  await withReviewWeb(async ({ page, context, name, show, workspace }) => {
    await button(page, '历史团队').click()
    await button(page, name).click()
    const team = tab(page, '团队')
    await team.click()
    const views = page.getByRole('tablist').filter({ has: team })
    for (const title of ['对话', '轨迹', '团队']) {
      assert.equal(await tab(views, title).isVisible(), true, title)
    }
    const events = button(page, '团队事件')
    await events.click()
    const messages = button(page.getByRole('group', { name: '事件类别' }), '消息')
    await messages.click()

    const other = await context.newPage()
    try {
      other.setDefaultTimeout(15_000)
      await other.goto(page.url(), { waitUntil: 'domcontentloaded' })
      await button(other, '历史团队').click()
      await button(other, name).click()
      await tab(other, '团队').click()
      await button(other, /Researcher 1/)
        .first()
        .click()
      await button(other, '进入成员会话').click()
      await button(other, '返回 Leader').first().waitFor()
      await tab(other, '对话').click()
      await messages.focus()
      const focused = () => messages.evaluate(node => node === document.activeElement)
      assert.equal(await focused(), true)
      await send(other, '请求裁决')
      const desk = button(page, /指挥台.*1/)
      await desk.waitFor()
      assert.equal(await focused(), true, 'request changed focus in the Leader window')
      assert.equal((await show()).reviews.pendingCount, 1)
      assert.equal(await team.getAttribute('aria-selected'), 'true')
      assert.equal(await events.getAttribute('aria-pressed'), 'true')
      assert.equal(await messages.getAttribute('aria-pressed'), 'true')
      // DSH may restore the last session opened in this workspace by either
      // window. Returning to the Leader must not require re-selecting Team.
      await page.bringToFront()
      await page.reload({ waitUntil: 'domcontentloaded' })
      const back = button(page, '返回 Leader').first()
      await back.or(events).first().waitFor()
      if (await back.isVisible()) await back.click()
      await desk.waitFor()
      assert.equal(await team.getAttribute('aria-selected'), 'true')
      assert.equal(await events.getAttribute('aria-pressed'), 'true')
      assert.equal(await messages.getAttribute('aria-pressed'), 'true')
      assert.equal((await show()).reviews.pendingCount, 1)
      // Always make a complete round trip whatever the host chose on reload.
      await desk.click()
      await button(page, /Researcher 1/).first().click()
      await button(page, '进入成员会话').click()
      await back.click()
      await desk.waitFor()
      assert.equal(await team.getAttribute('aria-selected'), 'true')
      await events.click()
      assert.equal(await messages.getAttribute('aria-pressed'), 'true')
      await desk.click()
      const pending = page.getByRole('region', { name: '待我审批' })
      await button(pending, '查看申请').click()
      await button(pending, '允许一次').waitFor()
      await pending
        .getByText('read -r first < review/notes.txt && echo "$first" && echo once >> review/runs', {
          exact: true,
        })
        .waitFor()
      await pending.getByText(workspace, { exact: true }).waitFor()
      assert.equal(await pending.getByText(workspace + '/review', { exact: true }).count(), 2)
      const article = pending.getByRole('article', { name: /Researcher 1.*终端申请/ })
      assert.equal(await article.count(), 1)
      for (const text of [await article.innerText(), await article.ariaSnapshot()]) {
        for (const label of ['等待你裁决', '工作目录', '额外读取', '额外写入', '允许一次', '拒绝']) {
          assert.ok(text.includes(label), label)
        }
        assert.doesNotMatch(text, /reviewPayload|requestToken|sha256:|PENDING_APPROVAL/)
        assert.doesNotMatch(text, /wait-for-response|approval\s*·\s*open|kind=operation|leader\s*→\s*leader/i)
      }
      await button(pending, '允许一次').click()
      await page.getByText('执行成功', { exact: true }).waitFor()
      assert.equal(await team.getAttribute('aria-selected'), 'true')
      assert.equal((await show()).reviews.resolvedCount, 1)
    } finally {
      await other.close()
    }
  })
})
