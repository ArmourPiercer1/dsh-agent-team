/* v040-scenarios
[{"group":"browser","product":"team","host":"rc31","backend":"none","owner":"R5.3","variant":"fresh-request","evidence":["test:pass"],"tests":[
  ["v040-fresh-request-1","A new request after a denial has its own decision even if the reply is lost during reload","A denied shell operation remains denied. Resubmission receives a fresh id and recovers one real execution after a lost response and reload."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { button, send, tab, withReviewWeb } from '../support/review-web.mjs'

test('A new request after a denial has its own decision even if the reply is lost during reload', async () => {
  await withReviewWeb(async ({ page, name, workspace, show }) => {
    await button(page, '历史团队').click()
    await button(page, name).click()
    const team = tab(page, '团队')
    const pending = page.getByRole('region', { name: '待我审批' })
    const runs = join(workspace, 'review', 'runs')
    await team.click()
    await button(page, /Researcher 1/).click()
    await button(page, '进入成员会话').click()
    await button(page, '返回 Leader').first().waitFor()
    await tab(page, '对话').click()
    await send(page, '请求裁决')
    await button(pending, '查看申请').click()
    await button(pending, '拒绝').click()
    await page.getByText('已收到结果 review-1', { exact: true }).first().waitFor()
    const [denied] = (await show()).reviews.resolved
    assert.equal(denied.status, 'denied')
    await assert.rejects(access(runs), { code: 'ENOENT' })
    await send(page, '再次请求裁决')
    await button(pending, '查看申请').waitFor()
    await team.click()
    await button(pending, '查看申请').click()
    await pending.getByText('额外写入').waitFor()
    const [next] = (await show()).reviews.pending
    assert.notEqual(next.id, denied.id)
    // Let the installed server decide. Interrupt only the reply to this page.
    const deciding = (request) =>
      request.url().endsWith('/dsh-agent-team/v040') && request.postDataJSON()?.action === 'decide'
    let submissions = 0
    page.on('request', (request) => {
      if (deciding(request)) submissions++
    })
    // This page loses the response after the installed server has committed.
    // Leave browser transport and the request itself intact.
    await page.evaluate(() => {
      const send = window.fetch.bind(window)
      window.fetch = async (input, options) => {
        const response = await send(input, options)
        if (
          response.url.endsWith('/dsh-agent-team/v040') &&
          typeof options?.body === 'string' &&
          JSON.parse(options.body).action === 'decide'
        ) {
          const reply = await response.json()
          window.lostReply = reply.value?.status ?? 'failed'
          throw new TypeError('interrupted response')
        }
        return response
      }
    })
    await button(pending, '允许一次').click()
    const reply = await page.waitForFunction(() => window.lostReply, undefined, { timeout: 12000 })
    assert.equal(await reply.jsonValue(), 'approved')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await team.click()
    await button(page, /已裁决.*2/).click()
    const resolved = page.getByRole('region', { name: '已裁决' })
    await resolved.getByText('已拒绝', { exact: true }).waitFor()
    await resolved.getByText('执行成功', { exact: true }).waitFor()
    const { reviews } = await show()
    assert.equal(reviews.pendingCount, 0)
    assert.deepEqual(reviews.resolved.map((r) => r.id).sort(), [next.id, denied.id].sort())
    assert.equal(submissions, 1)
    assert.equal(await readFile(runs, 'utf8'), 'once\n')
  })
})
