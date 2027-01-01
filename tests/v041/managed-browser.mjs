// v0.4.1 browser acceptance: install the Team package alone and alongside a
// fixed dsh-session-guard release, create a managed Team through the real Web
// UI, add a member, and observe the managed Leader's model-visible tool set.
// Run with DSH_SESSION_GUARD_ARCHIVE=<dsh-session-guard-0.1.1.tgz>.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTeamWeb } from '../v040/support/team-web.mjs'
import { send } from '../v040/support/review-web.mjs'

const archive = process.env.DSH_SESSION_GUARD_ARCHIVE
assert.ok(archive, 'DSH_SESSION_GUARD_ARCHIVE must name the fixed Guard release tarball')

const modelTools = []
await withTeamWeb({
  guard: true,
  guardArchive: archive,
  options: { managedMode: true },
  async prepare(workspace) {
    await mkdir(join(workspace, 'src'), { recursive: true })
    await mkdir(join(workspace, '.dsh-guard'), { recursive: true })
    await writeFile(join(workspace, 'src', 'note.txt'), 'managed-browser-note\n', { flag: 'wx' })
    await writeFile(join(workspace, '.dsh-guard', 'policy.yaml'), 'version: 1\ntools:\n  read:\n    read:\n      allow: [src]\n', { flag: 'wx' })
  },
  respond(body) {
    modelTools.push((body.tools ?? []).map(tool => tool.name))
    return [{ type: 'text', text: 'managed-ok' }]
  },
  async exercise({ page }) {
    const click = name => page.getByRole('button', { name, exact: true }).click()
    await click('新建团队')
    await page.getByRole('radio').first().check()
    await click('下一步')
    const managed = page.getByRole('checkbox', { name: /强化模式（受管 Team）/ })
    await managed.waitFor()
    assert.equal(await managed.isDisabled(), false, 'Guard is installed and the managed entry is enabled')
    await managed.check()
    await page.getByRole('textbox', { name: '团队名称' }).fill('受管团队')
    await click('创建团队')
    const teamTab = page.getByRole('tab', { name: '团队', exact: true })
    await teamTab.waitFor({ timeout: 9000 })
    await teamTab.click()
    await page.getByRole('group', { name: '团队状态摘要' }).waitFor()
    await page.locator('.team-mode').first().waitFor()
    assert.match(await page.locator('.team-mode').first().innerText(), /^受管 Team$/)
    await page.locator('.team-managed').first().waitFor()
    assert.match(await page.locator('.team-managed').first().innerText(), /等待 Guard 验证|Guard 已连接/)

    await click('新成员')
    await page.getByRole('dialog', { name: '添加新成员' }).waitFor()
    await click('确认添加')
    await page.getByRole('dialog', { name: '添加新成员' }).waitFor({ state: 'hidden' })

    await page.getByRole('tab', { name: /^(对话|Chat)$/ }).click()
    await send(page, 'hello')
    await page.getByText('managed-ok').first().waitFor({ timeout: 20000 })
    const tools = modelTools.find(names => names.length > 0) ?? []
    assert.ok(tools.some(name => name.startsWith('team_')), 'managed Leader exposes collaboration tools')
    assert.ok(!tools.includes('read'), 'managed Leader does not expose Team native read before Guard trust')
    assert.ok(!tools.includes('team_shell_ask'), 'managed Leader excludes team_shell_ask')
    assert.ok(!tools.includes('wait_agent'), 'managed Leader excludes wait_agent')
    console.log('PASS managed Team browser tools:', tools.sort().join(','))
  },
})
