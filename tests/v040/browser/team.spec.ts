/* v040-scenarios
[{"group":"browser","product":"team","host":"rc31","backend":"none","owner":"R5.3","variant":"team","evidence":["test:pass"],"tests":[
  ["v040-r53-team","Create a team and keep the native dashboard while visiting a member","A fresh installed Web profile supports the native tabs, small screens, scrolling, history and return to Leader without starting a model"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeamWeb } from '../support/team-web.mjs'

test('Create a team and keep the native dashboard while visiting a member', async () => {
  let models = 0
  await withTeamWeb({
    respond() {
      models++
      return [{ type: 'text', text: 'unexpected turn' }]
    },
    exercise: async ({ page }) => {
      const click = (name) => page.getByRole('button', { name, exact: true }).click()
      await click('新建团队')
      await page.getByRole('radio').first().check()
      await click('下一步')
      await page.getByRole('textbox', { name: '团队名称' }).fill('示例团队')
      await click('创建团队')
      const tab = (name) => page.getByRole('tab', { name, exact: true })
      const teamTab = tab('团队')
      const chatTab = page.getByRole('tab', { name: /^(Chat|对话)$/ })
      await teamTab.waitFor({ timeout: 9000 })
      const labels = (await page.getByRole('tab').allTextContents()).slice(0, 3).map((x) => x.trim())
      assert.deepEqual(labels, ['对话', '轨迹', '团队'])
      await tab('轨迹').click()
      assert.equal(await tab('轨迹').getAttribute('aria-selected'), 'true')
      await chatTab.click()
      const draft = page.getByRole('textbox', { name: /Message or run|发消息|描述你想/ }).first()
      await draft.fill('draft-stays-here')
      await teamTab.click()
      await page.getByRole('group', { name: '团队状态摘要' }).waitFor()
      assert.equal(await page.locator('dialog[open]').count(), 0)
      assert.equal(await teamTab.getAttribute('aria-selected'), 'true')
      assert.equal(models, 0)
      await page
        .getByText(/无法创建默认工作区|Unable to create default workspace/)
        .waitFor({ state: 'hidden', timeout: 10000 })
      await draft.waitFor({ state: 'hidden' })
      assert.equal(await draft.isVisible(), false)
      const summary = page.getByRole('group', { name: '团队状态摘要' })
      await summary.getByRole('button', { name: /待裁决.*0/ }).waitFor()
      await summary.getByRole('button', { name: /已裁决.*0/ }).waitFor()
      await page.getByRole('img', { name: /在办成员随时间/ }).waitFor()
      await chatTab.click()
      assert.ok(
        (await draft.textContent()) === 'draft-stays-here' ||
          (await draft.inputValue()) === 'draft-stays-here',
      )
      await draft.fill('')
      await teamTab.click()
      await page.getByRole('group', { name: '团队状态摘要' }).waitFor()
      await click('新成员')
      await page.getByRole('dialog', { name: '添加新成员' }).waitFor()
      await click('确认添加')
      await page.getByRole('dialog', { name: '添加新成员' }).waitFor({ state: 'hidden' })
      await page
        .getByRole('group', { name: '团队状态摘要' })
        .getByRole('button')
        .first()
        .filter({ hasText: '1' })
        .waitFor()
      await page.setViewportSize({ width: 390, height: 844 })
      await page.getByRole('group', { name: '团队状态摘要' }).getByRole('button').first().click()
      await page.getByRole('searchbox', { name: '搜索成员' }).waitFor()
      await page.evaluate(async () => {
        await Promise.allSettled(
          document
            .getAnimations()
            .filter(
              (a) =>
                a instanceof CSSTransition &&
                a.playState === 'running' &&
                a.effect?.getComputedTiming().endTime <= 1200,
            )
            .map((a) => a.finished),
        )
      })
      const surface = page.getByRole('region', { name: '团队总览' })
      assert.ok(await surface.evaluate((e) => e.clientWidth >= 300 && e.scrollWidth <= e.clientWidth + 1))
      const rosterButton = page.getByRole('button', { name: /Researcher 1/ })
      const enter = async () => {
        await rosterButton.click()
        await page.getByRole('region', { name: '成员详情' }).waitFor()
        assert.equal(await teamTab.getAttribute('aria-selected'), 'true')
        await click('进入成员会话')
      }

      await chatTab.click()
      await click('更多会话视图')
      await page.getByText('团队', { exact: true }).last().click()
      await surface.waitFor()
      await page.setViewportSize({ width: 1280, height: 600 })
      await teamTab.waitFor()
      const scroll = await surface.evaluate((e) => {
        e.scrollTop = 70
        return e.scrollTop
      })
      assert.ok(scroll > 0)
      await chatTab.click()
      await teamTab.click()
      await rosterButton.waitFor()
      assert.equal(await surface.evaluate((e) => e.scrollTop), scroll)
      await enter()
      await page.getByRole('button', { name: '返回 Leader' }).waitFor()
      await teamTab.click()
      const back = page.getByLabel('团队概况').getByRole('button', { name: '返回 Leader' })
      await back.click()
      // Both sessions can show the same roster. Wait for the member view
      // to leave before looking for a restored list or refreshing the page.
      await back.waitFor({ state: 'hidden' })
      // Keep the viewport fixed while checking restoration. A taller window can
      // legitimately clamp the reading position to a smaller maximum.
      await teamTab.waitFor()
      await rosterButton.waitFor()
      assert.equal(await surface.evaluate(e => e.scrollTop), scroll)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await teamTab.waitFor()
      await page.getByRole('button', { name: /Researcher 1/ }).waitFor()
      assert.equal(await teamTab.getAttribute('aria-selected'), 'true')
      assert.equal(await surface.evaluate((e) => e.scrollTop), scroll)
      await chatTab.click()
      await teamTab.click()
      await page.getByRole('button', { name: /Researcher 1/ }).waitFor()
      await page.setViewportSize({ width: 1440, height: 900 })
      await click('团队事件')
      await page.getByText('创建团队', { exact: true }).waitFor()
      await page.getByText('添加成员', { exact: true }).waitFor()
      await chatTab.click()
      await teamTab.click()
      await page.getByRole('button', { name: '团队事件', pressed: true }).waitFor()
      await click('指挥台')
      await page.getByRole('group', { name: '团队状态摘要' }).getByRole('button').first().click()
      await chatTab.click()
      await click('新建团队')
      await click('历史团队')
      await page.getByText('示例团队', { exact: true }).first().waitFor()
      await page.keyboard.press('Escape')
      assert.equal(models, 0)
    },
  })
})
