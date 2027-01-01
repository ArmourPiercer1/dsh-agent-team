/* v040-scenarios
[
  {
    "group": "browser",
    "product": "team",
    "host": "rc31",
    "backend": "none",
    "owner": "shared-standalone",
    "variant": "separate-install",
    "evidence": [
      "test:pass"
    ],
    "tests": [
      [
        "v040-install-team-solo",
        "Team alone lacks restricted-session entry and opens New Team",
        "A Team-only profile offers the new-team flow without a Guard preset, panel or Guard status request."
      ]
    ]
  }
]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeamWeb } from './team-web.mjs'

// Attach before a full load so a slow startup or a busy resource timing
// buffer cannot hide early requests. Keep watching through the user flow.
async function watchAbsentPlugin(page, path) {
  let count = 0
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith(path)) count++
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('textbox', { name: /Describe what you want|描述你想/ }).waitFor()
  await page.getByRole('button', { name: '标准模式', exact: true }).waitFor()
  assert.equal(count, 0, 'unexpected plugin request on startup')
  return () => assert.equal(count, 0, 'unexpected plugin request')
}

test('Team alone lacks restricted-session entry and opens New Team', async () => {
  let models = 0
  await withTeamWeb({
    respond() {
      models++
      throw Error('unexpected model turn')
    },
    exercise: async ({ page }) => {
      const noGuard = await watchAbsentPlugin(page, '/dsh-session-guard/')
      const button = (name) => page.getByRole('button', { name, exact: true })
      assert.equal(await page.getByRole('note', { name: '检查会话权限配置', exact: true }).count(), 0)
      assert.equal(await page.getByRole('region', { name: '会话权限', exact: true }).count(), 0)

      await button('标准模式').click()
      await page.getByRole('menuitem').first().waitFor()
      assert.equal(await page.getByRole('menuitem', { name: /^受限会话/ }).count(), 0, 'unexpected Guard preset')
      await page.keyboard.press('Escape')

      await button('新建团队').click()
      await page.getByRole('radio').first().check()
      await button('下一步').click()
      await page.getByRole('textbox', { name: '团队名称' }).waitFor()
      noGuard()
      assert.equal(models, 0)
    },
  })
})
