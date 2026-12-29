/* v040-scenarios
[{"group":"browser","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"member-life","evidence":["test:pass"],"tests":[
  ["v040-member-life-1","Inspect the installation and archive and restore a member without leaving the native Team tab","Run the product diagnostic before first creation. Cancel, confirm, then reverse archiving and check the selection and ability to enter the member. Retain the open roster and event filter on returning from Chat. A late member open cannot redirect after choosing Chat. No model turn starts."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeamWeb } from '../support/team-web.mjs'

test('Inspect the installation and archive and restore a member without leaving the native Team tab', async () => {
  let models = 0
  await withTeamWeb({
    respond() {
      models++
      return [{ type: 'text', text: 'unexpected turn' }]
    },
    exercise: async ({ page }) => {
      const click = name => page.getByRole('button', { name, exact: true }).click()
      await click('新建团队')
      const check = page.getByText('检查团队插件', { exact: true })
      await check.click()
      const report = page.getByRole('list', { name: '七项团队插件检查' })
      await report.waitFor()
      assert.equal(await report.getByRole('listitem').count(), 7)
      await report.getByText('V040_INSTALLATION_READY', { exact: true }).waitFor()
      assert.doesNotMatch(await report.innerText(), /Bearer|secret|\.dsh|\/home\/|DSH_HOME/)
      await check.click()
      await page.getByRole('radio').first().check()
      await click('下一步')
      await page.getByRole('textbox', { name: '团队名称' }).fill('示例团队')
      await click('创建团队')
      const tab = name => page.getByRole('tab', { name, exact: true })
      const teamTab = tab('团队')
      const chatTab = page.getByRole('tab', { name: /^(Chat|对话)$/ })
      await teamTab.waitFor({ timeout: 9000 })
      await teamTab.click()
      await click('新成员')
      await click('确认添加')
      const summary = page.getByRole('group', { name: '团队状态摘要' })
      await summary.getByRole('button').first().filter({ hasText: '1' }).click()
      const rosterButton = page.getByRole('button', { name: /Researcher 1/ }).first()
      await rosterButton.click()
      const details = page.getByRole('region', { name: '成员详情' })
      await details.waitFor()
      await click('查看权限')
      const rights = details.getByRole('region', { name: '成员权限' })
      await rights.getByText(/读取 · 继承模板/).waitFor()
      await click('禁止读取')
      await click('确认变更')
      await rights.getByText(/读取 · 成员设置 · 没有可直接访问的路径/).waitFor()
      assert.equal(await teamTab.getAttribute('aria-selected'), 'true')
      await click('恢复模板')
      await click('确认变更')
      await rights.getByText(/读取 · 继承模板/).waitFor()
      await click('收起权限')
      await click('归档成员')
      await click('取消归档')
      await click('归档成员')
      await click('确认归档')
      await details.getByRole('button', { name: '恢复成员' }).waitFor()
      assert.equal(await details.getByRole('button', { name: '进入成员会话' }).count(), 0)
      assert.equal(await teamTab.getAttribute('aria-selected'), 'true')
      await click('恢复成员')
      await details.getByRole('button', { name: '进入成员会话' }).waitFor()
      await click('收起详情')
      const expanded = summary.getByRole('button').first()
      assert.equal(await expanded.getAttribute('aria-expanded'), 'true')
      await click('团队事件')
      const messages = page
        .getByRole('group', { name: '事件类别' })
        .getByRole('button', { name: '消息', exact: true })
      await messages.click()
      await click('指挥台')
      assert.equal(await expanded.getAttribute('aria-expanded'), 'true')
      await click('团队事件')
      assert.equal(await messages.getAttribute('aria-pressed'), 'true')
      await chatTab.click()
      await teamTab.click()
      assert.equal(await messages.getAttribute('aria-pressed'), 'true')
      await click('指挥台')
      assert.equal(await expanded.getAttribute('aria-expanded'), 'true')
      await page
        .getByRole('button', { name: /Researcher 1/ })
        .first()
        .waitFor()
      // Hold a real session-open response while the user explicitly moves
      // back to chat. It must not switch sessions once the request finishes.
      const release = Promise.withResolvers<void>()
      const identified = new Set<string>()
      const action = (request: import('playwright-core').Request) =>
        request.method() === 'POST' && request.url().endsWith('/dsh-agent-team/v040')
          ? request.postDataJSON()
          : null
      const opening = (request: import('playwright-core').Request) => action(request)?.action === 'open'
      page.on('request', request => {
        const call = action(request)
        if (call?.action === 'identify') identified.add(call.data.sessionId)
      })
      await page.route('**/dsh-agent-team/v040', async route => {
        if (!opening(route.request())) return route.continue()
        await release.promise
        await route.continue()
      })
      await rosterButton.click()
      const sent = page.waitForRequest(opening)
      const response = page.waitForResponse(res => opening(res.request()))
      try {
        await details.getByRole('button', { name: '进入成员会话' }).click()
        await sent
        await chatTab.click()
        assert.equal(await chatTab.getAttribute('aria-selected'), 'true')
      } finally {
        release.resolve()
      }
      const result = await response
      assert.equal(result.status(), 200)
      const { value } = await result.json()
      assert.equal(typeof value.sessionId, 'string')
      await page.evaluate(
        () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      assert.equal(await chatTab.getAttribute('aria-selected'), 'true')
      await teamTab.click()
      await expanded.waitFor()
      assert.equal(identified.has(value.sessionId), false, 'late open must not navigate away from the leader')
      assert.equal(await expanded.getAttribute('aria-expanded'), 'true')
      assert.equal(await page.getByRole('button', { name: '返回 Leader' }).count(), 0)
      assert.equal(models, 0)
    },
  })
})
