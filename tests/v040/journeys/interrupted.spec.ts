/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"turn-stop","evidence":["test:pass"],"tests":[
  ["v040-turn-stop-1","Stopping a live shell request withdraws it without a decision or execution","An in-flight approval is withdrawn on graceful shutdown. The next installation session reports no decision and does not rerun the original command."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTeamWeb } from '../support/team-web.mjs'
import { inspect, button, send, tab, reviewBlueprint } from '../support/review-web.mjs'

async function leader(page) {
  await button(page, '新建团队').click()
  await button(page, '历史团队').click()
  const history = page.getByRole('dialog', { name: '历史团队' })
  await history.getByText('复盘', { exact: true }).click()
  await history.waitFor({ state: 'hidden' })
  await tab(page, '对话').click()
}

test('Stopping a live shell request withdraws it without a decision or execution', async () => {
  let source,
    calls = 0
  await withTeamWeb({
    async prepare(workspace) {
      source = await reviewBlueprint(workspace)
    },
    respond(body) {
      if (!body.tools?.some((t) => t.name === 'team_shell_ask')) return [{ type: 'text', text: '等待' }]
      if (
        body.messages.some(
          (m) => Array.isArray(m.content) && m.content.some((b) => b.tool_use_id === 'check'),
        )
      ) {
        return [{ type: 'text', text: '结束' }]
      }
      calls++
      return [
        {
          type: 'tool_use',
          id: 'check',
          name: 'team_shell_ask',
          input: { command: 'echo once >> review/runs', read: ['review'], write: ['review'] },
        },
      ]
    },
    async exercise({ page, workspace, restart }) {
      const input = { workspace, source }
      const { digest } = await inspect(page, 'preview', input)
      const { team } = await inspect(page, 'create', { ...input, digest, name: '复盘' })
      const target = { workspace, team }
      const show = () => inspect(page, 'show', target)
      await inspect(page, 'hire', { ...target, template: 'researcher', revision: (await show()).revision })
      await leader(page)
      await tab(page, '团队').click()
      await page.getByRole('group', { name: '团队状态摘要' }).getByRole('button').first().click()
      await button(page, /Researcher 1/)
        .first()
        .click()
      await button(page, '进入成员会话').click()
      await button(page, '返回 Leader').first().waitFor()
      await tab(page, '对话').click()
      await send(page, '发起申请')
      await button(page.getByRole('region', { name: '待我审批' }), '查看申请').waitFor()
      const before = await show()
      assert.equal(before.reviews.pendingCount, 1)
      const app = await restart()
      page = app.page
      await leader(page)
      const after = await show()
      assert.equal(after.reviews.complete, true)
      assert.equal(after.reviews.pendingCount, 0)
      assert.equal(after.reviews.resolvedCount, 0)
      await tab(page, '团队').click()
      await button(page, /待裁决.*0/).waitFor()
      assert.equal(calls, 1)
      await assert.rejects(readFile(join(workspace, 'review/runs')), { code: 'ENOENT' })
    },
  })
})
