/* v040-scenarios
[{"group":"browser","product":"team","host":"rc31","backend":"none","owner":"R7.6","variant":"archive","evidence":["test:pass"],"tests":[
  ["v040-r76-archive-ui","Old team sessions show the archive notice and archived history opens without a Team open call","Legacy, conflict and archived history states render in the installed Team tab with grouped results and no legacy team operation"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeamWeb } from '../support/team-web.mjs'
import { button, inspect, tab } from '../support/review-web.mjs'

test('Old team sessions show the archive notice and archived history opens without a Team open call', async () => {
  let models = 0
  await withTeamWeb({
    respond() {
      models++
      return [{ type: 'text', text: 'unexpected turn' }]
    },
    exercise: async ({ page, workspace }) => {
      const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
      await click('新建团队')
      await page.getByRole('radio').first().check()
      await click('下一步')
      const newTeamName = '新版团队甲'
      await page.getByRole('textbox', { name: '团队名称' }).fill(newTeamName)
      await click('创建团队')
      const teamTab = tab(page, '团队')
      const chatTab = tab(page, '对话')
      await teamTab.waitFor({ timeout: 9000 })
      const listed = await inspect(page, 'list', { workspace })
      const created = listed.items.find((item: { name: string }) => item.name === newTeamName)
      assert.ok(created, 'created team must be listed')
      const leaderSessionId = created.leaderSessionId

      const endpoint = '**/dsh-agent-team/v040'
      const calls: string[] = []
      let compatibility: unknown = { kind: 'legacy', role: 'leader', rootSessionId: 'legacy-root' }
      const archived = [
        {
          rootSessionId: leaderSessionId,
          name: '旧版归档团队',
          workspace,
          createdAt: '2025-11-02T03:04:05.000Z',
          blueprintId: 'legacy-blueprint',
          memberCount: 2,
        },
      ]
      const handle = async (route: import('playwright-core').Route) => {
        const request = route.request()
        if (request.method() !== 'POST') return route.fallback()
        let body: { action?: string } | undefined
        try {
          body = request.postDataJSON() as { action?: string }
        } catch {
          return route.fallback()
        }
        if (body?.action) calls.push(body.action)
        if (body?.action === 'identify') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ value: null }),
          })
        }
        if (body?.action === 'compatibility') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ value: compatibility }),
          })
        }
        if (body?.action === 'archived') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ value: archived }),
          })
        }
        return route.fallback()
      }
      await page.route(endpoint, handle)
      try {
        await teamTab.click()
        await button(page, '刷新团队').click()
        let notice = page.getByRole('region', { name: '此团队由旧版 Team 创建' })
        await notice.waitFor()
        await notice
          .getByText(
            '当前版本不支持继续运行此团队。原有会话和历史记录已保留，成员、任务及授权不会恢复。',
            { exact: true },
          )
          .waitFor()
        await notice.getByText('你可以创建一个新团队继续工作。', { exact: true }).waitFor()
        await notice.getByText('Leader 会话', { exact: true }).waitFor()
        assert.equal(await page.getByRole('heading', { name: '历史团队', exact: true }).count(), 0)
        assert.equal(await page.getByRole('heading', { name: '新版团队', exact: true }).count(), 0)
        await button(notice, '新建团队').click()
        const create = page.getByRole('dialog', { name: '新建团队' })
        await create.waitFor()
        await page.keyboard.press('Escape')
        await create.waitFor({ state: 'hidden' })

        await chatTab.click()
        compatibility = { kind: 'legacy', role: 'member', rootSessionId: 'legacy-root' }
        await teamTab.click()
        notice = page.getByRole('region', { name: '此团队由旧版 Team 创建' })
        await notice.getByText('Member 会话', { exact: true }).waitFor()
        assert.equal(await notice.getByText('Leader 会话', { exact: true }).count(), 0)

        await chatTab.click()
        compatibility = { kind: 'conflict', reason: '会话同时指向旧版根会话与新版团队。' }
        await teamTab.click()
        const conflict = page.getByRole('region', { name: '团队身份冲突' })
        await conflict.waitFor()
        await conflict.getByText('会话同时指向旧版根会话与新版团队。', { exact: true }).waitFor()
        assert.equal(await page.getByRole('heading', { name: '历史团队', exact: true }).count(), 0)
        assert.equal(await page.getByRole('heading', { name: '新版团队', exact: true }).count(), 0)
        compatibility = { kind: 'ordinary' }
        await button(conflict, '重试').click()

        await page.getByRole('heading', { name: '历史团队', exact: true }).waitFor()
        const newGroup = page.getByRole('region', { name: '新版团队' })
        const oldGroup = page.getByRole('region', { name: '旧版团队（已归档）' })
        await newGroup.waitFor()
        await oldGroup.waitFor()
        await newGroup.getByRole('button', { name: newTeamName, exact: true }).waitFor()
        const archivedRow = oldGroup.getByRole('button', { name: '旧版归档团队', exact: true })
        await archivedRow.waitFor()
        await archivedRow.getByText('已归档', { exact: true }).waitFor()
        await oldGroup.getByText(workspace, { exact: false }).first().waitFor()

        const search = page.getByRole('searchbox', { name: '搜索已加载的团队' })
        await search.fill('旧版归档')
        await oldGroup.getByRole('button', { name: '旧版归档团队', exact: true }).waitFor()
        assert.equal(await newGroup.getByRole('button', { name: newTeamName, exact: true }).count(), 0)
        await newGroup.getByText('没有找到匹配的新版团队', { exact: true }).waitFor()
        await search.fill(newTeamName)
        await newGroup.getByRole('button', { name: newTeamName, exact: true }).waitFor()
        assert.equal(await oldGroup.getByRole('button', { name: '旧版归档团队', exact: true }).count(), 0)
        await oldGroup.getByText('没有找到匹配的旧版团队', { exact: true }).waitFor()
        await search.fill('')
        await oldGroup.getByRole('button', { name: '旧版归档团队', exact: true }).waitFor()

        calls.length = 0
        await oldGroup.getByRole('button', { name: '旧版归档团队', exact: true }).click()
        await page.waitForTimeout(500)
        assert.equal(calls.includes('open'), false, 'archived teams must open the host session directly')
      } finally {
        await page.unroute(endpoint, handle)
      }
      assert.equal(models, 0)
    },
  })
})
