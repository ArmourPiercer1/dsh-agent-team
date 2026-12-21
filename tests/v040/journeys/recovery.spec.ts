/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"team-resume","evidence":["test:pass"],"tests":[
  ["v040-team-resume-1","A delegated turn wakes the waiting Leader and survives a restart without a second execution","A real task needs one approval and one disk write, then a clean host restart keeps both its result and the dashboard decision without reactivating the worker."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { withTeamWeb } from '../support/team-web.mjs'
import { inspect, button, send, tab, reviewBlueprint } from '../support/review-web.mjs'

async function until(ok) {
  const end = Date.now() + 19000
  while (!ok()) {
    if (Date.now() > end) assert.fail('expected a new model result')
    await sleep(50)
  }
}

async function leader(page) {
  await button(page, '新建团队').click()
  await button(page, '历史团队').click()
  await page.getByRole('dialog', { name: '历史团队' }).getByText('复盘', { exact: true }).click()
  await tab(page, '对话').click()
}

test('A delegated turn wakes the waiting Leader and survives a restart without a second execution', async () => {
  let source,
    member,
    work,
    done = false,
    waited = false,
    reads = 0,
    tasks = 0,
    commands = 0,
    started = false
  const call = (id, name, input) => [{ type: 'tool_use', name, id, input }]
  const text = (text) => [{ type: 'text', text }]
  const summary = '报告已核验 503'
  await withTeamWeb({
    async prepare(workspace) {
      source = await reviewBlueprint(workspace)
    },
    respond(body) {
      const names = (body.tools ?? []).map((t) => t.name)
      if (!names.length) return text('调研总结')
      const blocks = body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      const result = (id) => blocks.find((b) => b.type === 'tool_result' && b.tool_use_id === id)
      const data = (id) => JSON.stringify(result(id)?.content ?? '')
      const prompt = body.messages
        .filter((m) => m.role === 'user')
        .map((m) => JSON.stringify(m.content))
        .join(' ')
      if (names.includes('team_delegate')) {
        if (prompt.includes('取回报告')) {
          const id = 'fetch-' + (prompt.split('取回报告').length - 1)
          if (!result(id)) return call(id, 'team_collect', { work })
          assert.ok(data(id).includes(summary))
          reads++
          return text('已取回报告 ' + reads)
        }
        if (!prompt.includes('委派研究')) return text('准备好')
        if (!result('job')) {
          tasks++
          return call('job', 'team_delegate', { member, prompt: '完成研究并申请运行核对命令', mode: 'async' })
        }
        if (!result('waiting')) {
          started = true
          return call('waiting', 'wait_agent', { after: 0, timeout_ms: 30000 })
        }
        assert.ok(data('waiting').includes('approval'))
        waited = true
        return text('已收到审批通知')
      }
      const match = prompt.match(/Team assignment ([a-zA-Z0-9_-]+)/)
      if (!match) return text('非委派任务')
      work = match[1]
      assert.ok(!names.includes('ask_user_question'))
      assert.ok(!names.includes('team_delegate'))
      if (!result('check')) {
        commands++
        return call('check', 'team_shell_ask', {
          command: 'read -r first < review/notes.txt && echo "$first" && echo once >> review/runs',
          read: ['review'],
          write: ['review'],
        })
      }
      assert.ok(data('check').includes('approved data'))
      if (!result('end')) return call('end', 'team_finish', { work, result: summary })
      assert.ok(data('end').includes('finished'))
      done = true
      return text('成员已交付')
    },
    async exercise({ page, workspace, restart }) {
      const input = { workspace, source }
      const { digest } = await inspect(page, 'preview', input)
      const { team } = await inspect(page, 'create', { ...input, digest, name: '复盘' })
      const target = { workspace, team }
      const show = () => inspect(page, 'show', target)
      await inspect(page, 'hire', { ...target, template: 'researcher', revision: (await show()).revision })
      member = (await show()).members[0].id
      await leader(page)
      await send(page, '请委派研究')
      await until(() => started && waited)
      assert.ok(work)
      await tab(page, '团队').click()
      await button(page, /待裁决.*1/).click()
      const pending = page.getByRole('region', { name: '待我审批' })
      await button(pending, '查看申请').click()
      await button(pending, '允许一次').click()
      await until(() => done)
      assert.equal((await show()).reviews.pendingCount, 0)
      await tab(page, '对话').click()
      await send(page, '请取回报告')
      await until(() => reads === 1)
      await page.getByText('已取回报告 1', { exact: true }).first().waitFor()
      const before = await show()
      assert.ok(before.reviews.complete)
      assert.equal(before.reviews.resolved[0].execution, 'succeeded')
      assert.equal(before.reviews.resolved.length, 1)
      const restored = await restart()
      page = restored.page
      await leader(page)
      const after = await show()
      assert.equal(after.reviews.pendingCount, 0)
      assert.deepEqual(after.reviews.resolved, before.reviews.resolved)
      await tab(page, '团队').click()
      await button(page, /已裁决.*1/).click()
      await page.getByText('执行成功', { exact: true }).waitFor()
      await tab(page, '对话').click()
      await send(page, '重启后请取回报告')
      await until(() => reads === 2)
      await page.getByText('已取回报告 2', { exact: true }).first().waitFor()
      assert.equal(tasks, 1)
      assert.equal(commands, 1)
      assert.equal(await readFile(join(workspace, 'review/runs'), 'utf8'), 'once\n')
    },
  })
})
