/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"live-activity","evidence":["test:pass"],"tests":[
  ["v040-member-activity-1","A waiting model is visible to its Leader and clears on the actual reply","Hold a real member request at the receiver. Only its row shows the live model wait, without exposing the prompt or assigning unrelated workspace changes to the member. Completion removes the indication without switching the Leader tab."],
  ["v040-permission-paused-1","A saved but paused permission edit is not presented as effective","Deliver paused replies to the Web client after a simulated save, check recovery instructions and hide stale effective grants, then refetch the actual unchanged permissions."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { source as twoMembers } from '../host/team-kit.mjs'
import { withTeamWeb } from '../support/team-web.mjs'
import { inspect, button, tab, send, reviewBlueprint } from '../support/review-web.mjs'

async function prepareRoster(page, workspace, source, count = 1) {
  const input = { workspace, source }
  const { digest } = await inspect(page, 'preview', input)
  const name = '并行校对'
  const { team } = await inspect(page, 'create', { ...input, name, digest })
  const target = { workspace, team }
  const show = () => inspect(page, 'show', target)
  for (let i = 0; i < count; i++) {
    const { revision } = await show()
    await inspect(page, 'hire', { ...target, template: 'researcher', revision })
  }
  await button(page, '历史团队').click()
  await button(page, name).click()
  await tab(page, '团队').click()
  await button(page, /Researcher 1/)
    .first()
    .click()
  return { name, show, detail: page.getByRole('region', { name: '成员详情' }) }
}

test('A waiting model is visible to its Leader and clears on the actual reply', async () => {
  let source
  const arrived = Promise.withResolvers()
  const release = Promise.withResolvers()
  let calls = 0
  const prompt = '校验资料 Q7X'
  await withTeamWeb({
    prepare: async () => {
      source = (await twoMembers(2)).source
    },
    respond: async body => {
      // rc.1 can start a title request alongside the member turn.
      if (!body.tools?.length && /title|标题/i.test(JSON.stringify(body.messages)))
        return [{ type: 'text', text: '资料校验' }]
      assert.ok(body.tools?.some(tool => tool.name === 'read'))
      calls++
      if (JSON.stringify(body.messages).includes(prompt)) arrived.resolve()
      await release.promise
      return [{ type: 'text', text: '资料已查阅' }]
    },
    exercise: async ({ page, workspace, context }) => {
      const { name, show, detail } = await prepareRoster(page, workspace, source, 2)
      const team = tab(page, '团队')
      assert.equal(calls, 0)
      const other = await context.newPage()
      try {
        other.setDefaultTimeout(15000)
        await other.goto(page.url(), { waitUntil: 'domcontentloaded' })
        await button(other, '历史团队').click()
        await button(other, name).click()
        await tab(other, '团队').click()
        await button(other, /Researcher 1/)
          .first()
          .click()
        await button(other, '进入成员会话').click()
        await button(other, '返回 Leader').first().waitFor()
        await tab(other, '对话').click()
        await send(other, prompt)
        await Promise.race([
          arrived.promise,
          new Promise((_, reject) =>
            setTimeout(() => reject(Error('model request did not arrive')), 12000).unref(),
          ),
        ])
        await writeFile(join(workspace, 'external-change.txt'), 'unrelated')
        const data = await show()
        assert.equal(data.members.length, 2)
        assert.equal(data.members[0].modelActivity?.stage, 'waiting')
        assert.equal(data.members[1].modelActivity, undefined)
        assert.ok(Number.isSafeInteger(data.members[0].modelActivity.quietSeconds))
        assert.ok(data.members[0].modelActivity.quietSeconds >= 0)
        assert.equal(JSON.stringify(data).includes(prompt), false)
        await detail.getByText(/正在等待模型回复 · 已等待 [1-9]\d* 秒/).waitFor()
        assert.equal((await show()).members[0].modelActivity.stage, 'waiting')
        await detail
          .getByText(/文件变化.*其他进程/)
          .first()
          .waitFor()
        assert.doesNotMatch(await detail.innerText(), /已卡死|任务失败|external-change|等待分配工作/)
        assert.equal(await team.getAttribute('aria-selected'), 'true')
        release.resolve()
        await other.getByText('资料已查阅', { exact: true }).first().waitFor()
        await detail
          .getByText(/正在等待模型回复|正在接收模型回复/)
          .first()
          .waitFor({ state: 'hidden' })
        assert.ok((await show()).members.every(m => !m.modelActivity))
        assert.equal(await team.getAttribute('aria-selected'), 'true')
        assert.equal(calls, 1)
      } finally {
        release.resolve()
        await other.close()
      }
    },
  })
})

test('A saved but paused permission edit is not presented as effective', async () => {
  let source
  await withTeamWeb({
    prepare: async workspace => {
      source = await reviewBlueprint(workspace)
    },
    respond() {
      throw Error('no model turn expected')
    },
    exercise: async ({ page, workspace }) => {
      const { detail } = await prepareRoster(page, workspace, source)
      await button(detail, '查看权限').click()
      const rights = detail.getByRole('region', { name: '成员权限' })
      await rights
        .getByText(/读取 · 继承模板/)
        .first()
        .waitFor()
      let paused = false
      const mask = async route => {
        const { action, data } = route.request().postDataJSON()
        if (action === 'change') {
          paused = true
          return route.fulfill({ json: { value: { status: 'paused', accepted: true, revision: 2 } } })
        }
        if (paused && action === 'permissions')
          return route.fulfill({
            json: {
              value: { member: data.member, status: 'paused', revision: 2, appliedRevision: 1, tools: [] },
            },
          })
        await route.continue()
      }
      const path = '**/dsh-agent-team/v040'
      await page.route(path, mask)
      try {
        await button(rights, '禁止读取').first().click()
        await button(rights, '确认变更').click()
        await rights.getByText(/变更已保存，尚未生效/).waitFor()
        await rights.getByText(/请先确认旧作业已停止/).waitFor()
        assert.doesNotMatch(await rights.innerText(), /读取 · 继承模板|权限已收回|恢复模板设置/)
        assert.equal(await rights.getByRole('button', { name: '禁止读取' }).count(), 0)
      } finally {
        await page.unroute(path, mask)
      }
      await button(rights, '刷新权限').click()
      await rights
        .getByText(/读取 · 继承模板/)
        .first()
        .waitFor()
      assert.doesNotMatch(await rights.innerText(), /尚未生效/)
    },
  })
})
