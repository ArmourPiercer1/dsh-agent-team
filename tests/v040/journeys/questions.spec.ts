/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"question","evidence":["test:pass"],"tests":[
  ["v040-question-1","A Leader question is answered in the host without creating an approval","The native question remains actionable in Team, returns the selected answer to the Leader and leaves no approval record."],
  ["v040-question-2","A late answer after a restart reaches the restored Leader once, separate from approvals","After one pending receipt a fresh CLI reopens the Leader. A real answer resumes the conversation once without repeating a decision and leaves a complete, empty approval history."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeamWeb } from '../support/team-web.mjs'
import { inspect, button, send, tab } from '../support/review-web.mjs'
import { source } from '../host/team-kit.mjs'

test('A Leader question is answered in the host without creating an approval', async () => {
  let complete = false
  let available = false
  const question = '需要哪一种报告？'
  await withTeamWeb({
    respond(body) {
      if (
        body.messages.some(
          (m) =>
            Array.isArray(m.content) &&
            m.content.some((b) => b.type === 'tool_result' && b.tool_use_id === 'report'),
        )
      ) {
        assert.ok(
          body.messages.some(
            (m) =>
              Array.isArray(m.content) &&
              m.content.some(
                (b) =>
                  b.type === 'tool_result' &&
                  b.tool_use_id === 'report' &&
                  JSON.stringify(b.content).includes('详细版'),
              ),
          ),
        )
        complete = true
        return [{ type: 'text', text: '已收到报告选项' }]
      }
      if (!body.tools?.length) return [{ type: 'text', text: '报告格式选择' }]
      available = body.tools?.some((t) => t.name === 'ask_user_question')
      if (!available) return [{ type: 'text', text: '当前无法提问' }]
      return [
        {
          type: 'tool_use',
          name: 'ask_user_question',
          id: 'report',
          input: {
            questions: [
              {
                id: 'choice',
                header: '报告格式',
                question,
                options: [
                  { label: '摘要版', description: '只保留结论' },
                  { label: '详细版', description: '附上说明' },
                ],
              },
            ],
          },
        },
      ]
    },
    async exercise({ page, workspace }) {
      const input = { workspace, source: (await source()).source }
      const { digest } = await inspect(page, 'preview', input)
      const { team } = await inspect(page, 'create', { ...input, digest, name: '调研团队' })
      await button(page, '新建团队').click()
      await button(page, '历史团队').click()
      const history = page.getByRole('dialog', { name: '历史团队' })
      await history.getByText('调研团队', { exact: true }).click()
      await history.waitFor({ state: 'hidden' })
      await tab(page, '对话').click()
      await send(page, '让用户选择报告格式')
      await page
        .getByText(/详细版|当前无法提问|已收到报告选项/)
        .last()
        .waitFor({ timeout: 9000 })
      assert.ok(available, 'native question must be available')
      assert.ok(!complete, 'must wait for a real answer')
      await page.getByText(question, { exact: true }).waitFor()
      await tab(page, '团队').click()
      await page.getByText(question, { exact: true }).waitFor()
      assert.equal(await tab(page, '团队').getAttribute('aria-selected'), 'true')
      await page.getByText('详细版', { exact: true }).click()
      await button(page, '提交').click()
      await tab(page, '对话').click()
      await page.getByText('已收到报告选项', { exact: true }).first().waitFor()
      assert.ok(complete)
      const { reviews } = await inspect(page, 'show', { team, workspace })
      assert.equal(reviews.complete, true)
      assert.equal(reviews.pendingCount, 0)
      assert.equal(reviews.resolvedCount, 0)
      assert.deepEqual(reviews.pending, [])
      assert.deepEqual(reviews.resolved, [])
    },
  })
})

test('A late answer after a restart reaches the restored Leader once, separate from approvals', async () => {
  const question = '选择下一次汇报的语言'
  let asks = 0
  let pending = false
  let answered = 0
  await withTeamWeb({
    respond(body) {
      if (!body.tools?.length) return [{ type: 'text', text: '汇报语言' }]
      const results = body.messages.flatMap(m => Array.isArray(m.content) ? m.content : [])
        .filter(block => block.type === 'tool_result' && block.tool_use_id === 'language')
      if (results.length) {
        assert.equal(results.length, 1)
        assert.match(JSON.stringify(results[0].content), /pending/i)
        pending = true
        if (body.messages.some(m => m.role === 'user' && JSON.stringify(m.content).includes('使用中文'))) {
          answered++
          return [{ type: 'text', text: '已更新后续汇报语言' }]
        }
        return [{ type: 'text', text: '等待补充语言' }]
      }
      const tool = body.tools.find(t => t.name === 'ask_user_question')
      assert.ok(tool?.input_schema?.properties?.timeout, 'a timed question is required for recovery')
      asks++
      return [{ type: 'tool_use', name: 'ask_user_question', id: 'language', input: {
        timeout: 1, questions: [{ id: 'language', header: '语言', question,
          options: [{ label: '使用中文', description: '给团队' }, { label: '使用英文', description: '给客户' }] }],
      } }]
    },
    async exercise({ page, workspace, restart }) {
      const input = { workspace, source: (await source()).source }
      const { digest } = await inspect(page, 'preview', input)
      const { team } = await inspect(page, 'create', { ...input, digest, name: '日报团队' })
      async function visit() {
        await button(page, '新建团队').click()
        await button(page, '历史团队').click()
        const history = page.getByRole('dialog', { name: '历史团队' })
        await history.getByText('日报团队', { exact: true }).click()
        await history.waitFor({ state: 'hidden' })
        await tab(page, '对话').click()
      }
      await visit()
      await send(page, '问一下报告语言')
      await page.getByText('等待补充语言', { exact: true }).first().waitFor()
      assert.equal(pending, true)
      assert.equal(answered, 0)
      page = (await restart()).page
      await visit()
      await tab(page, '团队').click()
      await page.getByText('使用中文', { exact: true }).last().click()
      await button(page, '提交').click()
      await tab(page, '对话').click()
      await page.getByText('已更新后续汇报语言', { exact: true }).first().waitFor()
      assert.equal(asks, 1)
      assert.equal(answered, 1)
      const { reviews } = await inspect(page, 'show', { team, workspace })
      assert.equal(reviews.complete, true)
      assert.equal(reviews.pendingCount, 0)
      assert.equal(reviews.resolvedCount, 0)
      assert.deepEqual(reviews.pending, [])
      assert.deepEqual(reviews.resolved, [])
    },
  })
})
