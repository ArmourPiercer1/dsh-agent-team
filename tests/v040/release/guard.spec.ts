/* v040-scenarios
[
  {
    "group": "browser",
    "product": "team",
    "host": "rc31",
    "backend": "none",
    "owner": "R7.2首",
    "variant": "release-guard",
    "evidence": [
      "test:pass"
    ],
    "tests": [
      [
        "v040-browser-guard",
        "An ordinary restricted session can trust Guard with Team installed",
        "A fresh Guard session shows setup and New Team without team tabs. Approval needs no model call. Native reads then return the allowed file and refuse the other."
      ]
    ]
  }
]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTeamWeb } from '../support/team-web.mjs'
test('An ordinary restricted session can trust Guard with Team installed', async () => {
  const policy = 'version: 1\ntools:\n  read:\n    read:\n      allow: [src]\n      default: deny\n'
  const allowed = randomUUID(), denied = randomUUID()
  const prompt = '核验普通会话的读取范围'
  const done = '读取范围已核实'
  const read = (id, file_path) => [{ type: 'tool_use', id, name: 'read', input: { file_path } }]
  let models = 0
  await withTeamWeb({
    guard: true,
    async prepare(workspace) {
      await mkdir(join(workspace, '.dsh-guard'), { mode: 0o700 })
      await mkdir(join(workspace, 'src'), { mode: 0o700 })
      await writeFile(join(workspace, 'src', 'allowed.txt'), allowed, { flag: 'wx' })
      await writeFile(join(workspace, 'other.txt'), denied, { flag: 'wx' })
    },
    respond(body) {
      models++
      assert(!JSON.stringify(body).includes(denied), 'blocked file reached the model')
      const messages = body.messages ?? []
      if (!body.tools?.some(t => t.name === 'read') ||
          !messages.some(m => m.role === 'user' && JSON.stringify(m.content).includes(prompt))) {
        return [{ type: 'text', text: '权限核验' }] // Session title
      }
      const results = messages.flatMap(m => Array.isArray(m.content)
        ? m.content.filter(block => block.type === 'tool_result') : [])
      const first = results.find(block => block.tool_use_id === 'allowed')
      if (!first) return read('allowed', 'src/allowed.txt')
      assert(!first.is_error && JSON.stringify(first.content).includes(allowed))
      const second = results.find(block => block.tool_use_id === 'blocked')
      if (!second) return read('blocked', 'other.txt')
      assert.equal(second.is_error, true)
      assert.match(JSON.stringify(second.content), /managed read refused/)
      return [{ type: 'text', text: done }]
    },
    exercise: async ({ page, workspace }) => {
      const button = (name) => page.getByRole('button', { name, exact: true })
      const setup = page.getByRole('note', { name: '检查会话权限配置', exact: true })
      const permissions = page.getByRole('region', { name: '会话权限', exact: true })
      const teamTab = page.getByRole('tab', { name: '团队', exact: true })

      assert.equal(await setup.count(), 0)
      assert.equal(await permissions.count(), 0)
      await button('标准模式').click()
      await page.getByRole('menuitem', { name: /^受限会话/ }).click()
      await button('受限会话').waitFor()

      await setup.waitFor()
      assert.equal(await setup.count(), 1)
      const notice = await setup.innerText()
      assert.match(notice, /\.dsh-guard[\\/]policy\.yaml/)
      assert.match(notice, /version:\s*1/)
      const newTeam = button('新建团队')
      await newTeam.waitFor()
      assert.equal(await newTeam.isEnabled(), true)
      assert.equal(await teamTab.count(), 0)
      assert.equal(models, 0)

      await writeFile(join(workspace, '.dsh-guard', 'policy.yaml'), policy, {
        encoding: 'utf8', flag: 'wx', mode: 0o600,
      })
      await setup.waitFor({ state: 'hidden', timeout: 10_000 })
      await permissions.waitFor()
      await permissions.getByText('待确认', { exact: true }).waitFor()

      const review = permissions.getByRole('button', { name: '查看权限', exact: true })
      const [previewResponse] = await Promise.all([
        page.waitForResponse(response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/dsh-session-guard/preview'),
        review.click(),
      ])
      assert.equal(previewResponse.status(), 200)
      const preview = await previewResponse.json()
      assert.equal(preview.outcome, 'preview')
      assert.equal(preview.action, 'enable')
      assert.equal(typeof preview.preview, 'string')
      assert.ok(preview.preview.length > 0)

      const confirm = permissions.getByRole('button', { name: '确认启用', exact: true })
      await confirm.waitFor()
      await permissions.getByRole('button', { name: '取消', exact: true }).waitFor()
      assert.equal(models, 0)

      const [commitResponse] = await Promise.all([
        page.waitForResponse(response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/dsh-session-guard/commit'),
        confirm.click(),
      ])
      assert.equal(commitResponse.status(), 200)
      assert.equal((await commitResponse.json()).outcome, 'enabled')
      await permissions.getByText('已信任', { exact: true }).waitFor()
      await confirm.waitFor({ state: 'hidden' })
      assert.equal(models, 0)
      const editor = page.getByRole('textbox', { name: /发消息|描述你想/ }).first()
      await editor.fill(prompt)
      await editor.press('Enter')
      await page.getByText(done, { exact: true }).waitFor()
    },
  })
})
