/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"creation-restore","evidence":["test:pass"],"tests":[
  ["v040-creation-restore-1","Restore a team while its create response is pending","A real create held before the browser receives its response leaves one searchable team whose original Leader opens without a model turn or another create"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeamWeb } from '../support/team-web.mjs'
import { button, inspect, tab } from '../support/review-web.mjs'

test('Restore a team while its create response is pending', async () => {
  let models = 0
  await withTeamWeb({
    respond() {
      models++
      return [{ type: 'text', text: 'unexpected turn' }]
    },
    exercise: async ({ context, page, workspace }) => {
      const name = '恢复中的团队'
      const isCreate = request =>
        request.url().endsWith('/dsh-agent-team/v040') &&
        request.method() === 'POST' &&
        request.postDataJSON()?.action === 'create'
      let creates = 0
      const observe = request => {
        if (isCreate(request)) creates += 1
      }
      context.on('request', observe)
      try {
        await button(page, '新建团队').click()
        await page.getByRole('radio').first().check()
        await button(page, '下一步').click()
        await page.getByRole('textbox', { name: '团队名称' }).fill(name)
        // Keep the native request and real response. Pause only delivery to the
        // original UI so closing the tab cannot race with its success handler.
        await page.evaluate(() => {
          const send = window.fetch.bind(window)
          window.fetch = async (resource, options) => {
            const response = await send(resource, options)
            if (
              response.url.endsWith('/dsh-agent-team/v040') &&
              typeof options?.body === 'string' &&
              JSON.parse(options.body).action === 'create'
            ) {
              await response.arrayBuffer()
              await new Promise(() => {})
            }
            return response
          }
        })
        const [response] = await Promise.all([
          page.waitForResponse(r => isCreate(r.request())),
          button(page, '创建团队').click(),
        ])
        assert.equal(response.ok(), true, 'native create should succeed')
        assert.equal(
          await page.getByRole('dialog', { name: '新建团队' }).isVisible(),
          true,
          'creation still pending',
        )
        const before = await inspect(page, 'list', { workspace })
        assert.equal(before.total, 1)
        const [item] = before.items
        assert.equal(item.name, name)
        const original = { team: item.team, sessionId: item.leaderSessionId }
        assert.ok(original.team && original.sessionId)
        const address = page.url()
        const recovery = await context.newPage()
        await page.close()
        recovery.setDefaultTimeout(15_000)
        await recovery.goto(address, { waitUntil: 'domcontentloaded' })

        await button(recovery, '历史团队').waitFor()
        const listed = await inspect(recovery, 'list', { workspace })
        assert.equal(listed.total, 1)
        assert.deepEqual(listed.items, [{ team: original.team, name, leaderSessionId: original.sessionId }])

        await button(recovery, '历史团队').click()
        const dialog = recovery.getByRole('dialog', { name: '历史团队' })
        await dialog.getByRole('searchbox', { name: '搜索已加载的团队' }).fill(name)
        await dialog.getByText('已显示 1 个，已载入 1 个，共 1 个', { exact: true }).waitFor()
        const entries = dialog.getByRole('list', { name: '已加载的历史团队' }).getByRole('listitem')
        assert.equal(await entries.count(), 1)
        const [open] = await Promise.all([
          recovery.waitForResponse(
            r => r.url().endsWith('/dsh-agent-team/v040') && r.request().postDataJSON()?.action === 'open',
          ),
          button(dialog, name).click(),
        ])
        const opened = await open.json()
        assert.equal(opened.error, undefined)
        assert.deepEqual(opened.value, { team: original.team, sessionId: original.sessionId })

        const teamTab = tab(recovery, '团队')
        await teamTab.click()
        await recovery.getByRole('tab', { name: '团队', exact: true, selected: true }).waitFor()
        await recovery.getByRole('group', { name: '团队状态摘要' }).waitFor()
        await recovery.getByLabel('团队概况').filter({ hasText: name }).waitFor()
        assert.equal(creates, 1)
        const final = await inspect(recovery, 'list', { workspace })
        assert.equal(final.total, 1)
        assert.equal(final.items.length, 1)
        assert.equal(final.items[0].leaderSessionId, original.sessionId)
        assert.equal(models, 0)
      } finally {
        context.off('request', observe)
      }
    },
  })
})
