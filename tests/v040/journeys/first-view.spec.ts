/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"first-view","evidence":["test:pass"],"tests":[
  ["v040-first-view-1","First team survives view switches and reload without sending a message","A fresh Web profile refreshes the installed Team client without sync errors, creates a team from the default template, shows its unique name and original goal, and finds it again in native history without an unexpected model turn"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { inspect } from '../support/review-web.mjs'
import { withTeamWeb } from '../support/team-web.mjs'

test('First team survives view switches and reload without sending a message', async () => {
  const teamName = '青岚首次建团核验组'
  const goal = '检查项目资料，分工整理结论。'
  const unexpected = 'unexpected model turn'
  let models = 0
  await withTeamWeb({
    respond() {
      models += 1
      return [{ type: 'text', text: unexpected }]
    },
    exercise: async ({ page, workspace }) => {
      const button = name => page.getByRole('button', { name, exact: true })
      const tab = name => page.getByRole('tab', { name, exact: true })
      const readOverview = async () => {
        const overview = page.getByLabel('团队概况')
        await overview.filter({ hasText: teamName }).waitFor()
        await overview.filter({ hasText: goal }).waitFor()
        await page.getByText(teamName + ' · Leader', { exact: true }).first().waitFor()
        const { items, total } = await inspect(page, 'list', { workspace })
        assert.equal(total, 1)
        assert.equal(items[0].name, teamName)
        assert.ok(items[0].leaderSessionId)
        return items[0].leaderSessionId
      }

      // The server can keep Team enabled even if DSH failed to load the Web client.
      await page.getByText('插件', { exact: true }).click()
      const installed = page.getByText('dsh-agent-team', { exact: true })
      await installed.waitFor()
      const refresh = page.getByRole('button', { name: '刷新', exact: true, disabled: false })
      const checkSync = async () => {
        await refresh.waitFor()
        await installed.waitFor()
        assert.equal(await installed.count(), 1)
        assert.doesNotMatch(await page.locator('body').innerText(), /本页面的插件未能完成同步|trim is not a function/)
      }
      await checkSync()
      await refresh.click()
      await checkSync()
      await page.getByText('新会话', { exact: true }).last().click()
      await page.getByText('内置插件配置', { exact: true }).waitFor({ state: 'hidden' })

      await button('新建团队').click()
      const create = page.getByRole('dialog', { name: '新建团队', exact: true })
      await create.waitFor()
      const blueprint = create.getByRole('radio').first()
      await blueprint.waitFor()
      const next = create.getByRole('button', { name: '下一步', exact: true })
      assert.equal(await blueprint.isChecked(), false)
      assert.equal(await next.isDisabled(), true)
      await create.getByText('选择蓝图后，可以为团队命名。', { exact: true }).waitFor()
      await create.getByText('项目协作', { exact: true }).waitFor()
      await create.getByText('Leader', { exact: true }).waitFor()
      await create.getByText('Researcher', { exact: true }).waitFor()
      await create.getByText('工作区：', { exact: false }).first().waitFor()
      await create.getByText(workspace, { exact: true }).waitFor()

      await blueprint.check()
      assert.equal(await next.isEnabled(), true)
      await next.click()
      await create.getByRole('textbox', { name: '团队名称', exact: true }).fill(teamName)
      await button('创建团队').click()

      const team = tab('团队')
      await team.click()
      const leader = await readOverview()
      assert.equal(models, 0)

      await tab('对话').click()
      assert.equal(await tab('对话').getAttribute('aria-selected'), 'true')
      await tab('轨迹').click()
      assert.equal(await tab('轨迹').getAttribute('aria-selected'), 'true')
      await team.click()
      assert.equal(await team.getAttribute('aria-selected'), 'true')
      assert.equal(await readOverview(), leader)
      assert.equal(models, 0)

      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.getByRole('tab', { name: '团队', exact: true, selected: true }).waitFor()
      assert.equal(await readOverview(), leader)

      await tab('对话').click()
      const recent = button('历史团队')
      await recent.waitFor()
      assert.equal((await recent.innerText()).trim(), '历史团队')
      await recent.click()
      const history = page.getByRole('dialog', { name: '历史团队', exact: true })
      const entry = history.getByRole('button', { name: teamName, exact: true })
      await entry.waitFor()
      await entry.click()
      await history.waitFor({ state: 'hidden' })
      await team.click()
      assert.equal(await readOverview(), leader)
      const visible = await page.locator('body').innerText()
      assert.equal(visible.includes(unexpected), false)
      assert.doesNotMatch(visible, /\b(?:request[_-]?token|requestToken|Bearer)\b/i)
      assert.equal(models, 0)
    },
  })
})
