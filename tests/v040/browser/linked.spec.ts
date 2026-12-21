/* v040-scenarios
[{"group":"browser","product":"team","host":"rc31","backend":"none","owner":"F","variant":"linked","evidence":["test:pass"],"tests":[
  ["v040-f-linked","Leader wait and two native views converge on one real approval","A real Member request wakes a waiting Leader without moving focus, survives a reload and races the tab and the chat card without re-execution"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { button, editor, send, tab, withReviewWeb } from '../support/review-web.mjs'

const approval = (page) => page.getByRole('region', { name: '待我审批' })

async function eventually(ready) {
  const until = Date.now() + 15000
  while (!ready()) {
    if (Date.now() > until) assert.fail('expected a model tool invocation or result')
    await sleep(50)
  }
}

// Send both real browser requests after both users confirmed. Neither card
// should disappear as a side effect of the first response before click two.
async function simultaneous(pages) {
  const ready = Promise.withResolvers()
  let clicks = 0
  const timer = setTimeout(() => ready.resolve(), 5000)
  const filter = '**/dsh-agent-team/v040'
  const handle = async (route) => {
    if (route.request().postDataJSON()?.action === 'decide') {
      if (++clicks === pages.length) ready.resolve()
      await ready.promise
    }
    await route.fallback()
  }
  try {
    return await Promise.all(
      pages.map(async (page) => {
        await page.route(filter, handle)
        const reply = page.waitForResponse(
          (r) => r.url().endsWith('/dsh-agent-team/v040') && r.request().postDataJSON()?.action === 'decide',
        )
        await button(approval(page), '允许一次').click()
        return (await (await reply).json()).value.status
      }),
    )
  } finally {
    clearTimeout(timer)
    ready.resolve()
    await Promise.all(pages.map((p) => p.unroute(filter, handle)))
  }
}

test('Leader wait and two native views converge on one real approval', async () => {
  await withReviewWeb(async ({ page, context, name, workspace, events, show }) => {
    await button(page, '历史团队').click()
    await button(page, name).click()
    await tab(page, '团队').waitFor()
    await tab(page, '团队').click()
    await button(page, /Researcher 1/).click()
    await button(page, '进入成员会话').click()
    await button(page, '返回 Leader').first().waitFor()
    await tab(page, '对话').click()

    const leader = await context.newPage()
    leader.setDefaultTimeout(15000)
    await leader.goto(page.url(), { waitUntil: 'domcontentloaded' })
    await button(leader, '历史团队').click()
    await button(leader, name).click()
    await tab(leader, '对话').click()
    await send(leader, '等待成员')
    await eventually(() => events.some((e) => e.id === 'waiting' && e.type === 'call'))
    const draft = editor(leader)
    await draft.fill('继续编写我的工作计划')
    await draft.focus()
    await send(page, '请求裁决')
    await button(approval(leader), '查看申请').waitFor()
    await eventually(() => events.some((e) => e.id === 'waiting' && e.value?.includes('approval')))
    assert.equal(await draft.evaluate((e) => document.activeElement === e), true)
    assert.equal(
      await draft.evaluate((e) => (e.isContentEditable ? e.textContent : e.value)),
      '继续编写我的工作计划',
    )
    assert.equal(await tab(leader, '对话').getAttribute('aria-selected'), 'true')
    const initial = await show()
    assert.equal(initial.reviews.pendingCount, 1)
    await tab(page, '团队').click()
    await button(approval(page), '查看申请').waitFor()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await tab(page, '团队').click()
    await button(approval(page), '查看申请').click()
    await button(approval(leader), '查看申请').click()
    for (const current of [page, leader]) await approval(current).getByText('额外读取').waitFor()
    assert.equal((await show()).reviews.pending[0].id, initial.reviews.pending[0].id)
    assert.deepEqual((await simultaneous([page, leader])).sort(), ['approved', 'stale'])
    await approval(leader).waitFor({ state: 'hidden' })
    await page.getByText('执行成功', { exact: true }).waitFor()
    await eventually(() => events.some((e) => e.id === 'review-1' && e.value?.includes('approved data')))
    const { reviews } = await show()
    assert.equal(reviews.pendingCount, 0)
    assert.equal(reviews.resolvedCount, 1)
    assert.equal(reviews.resolved[0].id, initial.reviews.pending[0].id)
    assert.equal(await readFile(join(workspace, 'review', 'runs'), 'utf8'), 'once\n')
    await leader.close()
  })
})
