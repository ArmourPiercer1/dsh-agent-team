/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"blueprint-import","evidence":["test:pass"],"tests":[
  ["v040-import-recovery","A failed blueprint import cannot reuse the previous preview","Keep creation unavailable while a file is pending or after an unreadable or oversized file until the user explicitly selects a valid source, then allow creation again."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeamWeb } from '../support/team-web.mjs'
import { button, inspect } from '../support/review-web.mjs'

test('A failed blueprint import cannot reuse the previous preview', async () => {
  await withTeamWeb({
    respond() {
      throw Error('unexpected model turn')
    },
    exercise: async ({ page, workspace }) => {
      await button(page, '新建团队').click()
      const panel = page.getByRole('dialog', { name: '新建团队' })
      const input = panel.locator('input[type=file]')
      // Keep just this file pending so an old, enabled form cannot masquerade as a new preview.
      await panel.getByRole('radio').first().check()
      await button(page, '下一步').click()
      await panel.getByRole('textbox', { name: '团队名称' }).fill('等待文件读取')
      assert.equal(await button(page, '创建团队').isEnabled(), true)
      await input.evaluate(node => {
        const file = new File([new Uint8Array([0xff])], 'delayed.md')
        const read = file.arrayBuffer.bind(file)
        const wait = new Promise<void>(done => node.addEventListener('resume-read', () => done(), { once: true }))
        file.arrayBuffer = async () => {
          await wait
          return read()
        }
        const data = new DataTransfer()
        data.items.add(file)
        const field = node as HTMLInputElement
        field.files = data.files
        node.dispatchEvent(new Event('change', { bubbles: true }))
      })
      try {
        await panel.getByText('正在核对蓝图…', { exact: true }).waitFor({ timeout: 3000 })
        assert.equal(await panel.getByRole('textbox', { name: '团队名称' }).count(), 0)
        assert.equal(await panel.getByRole('radio').count(), 0)
        assert.equal(await button(page, '导入蓝图').isDisabled(), true)
      } finally {
        await input.dispatchEvent('resume-read')
      }
      await panel.getByText('无法读取蓝图，请检查文件和编码。', { exact: true }).waitFor()
      await button(page, '使用示例').click()

      for (const [buffer, message] of [
        [Buffer.from([0xff, 0xfe]), '无法读取蓝图，请检查文件和编码。'],
        [Buffer.alloc(900001), '蓝图文件过大，请选择较小的文件。'],
      ] as const) {
        await panel.getByRole('radio').first().check()
        await button(page, '下一步').click()
        await panel.getByRole('textbox', { name: '团队名称' }).fill('不要使用旧蓝图')
        assert.equal(await button(page, '创建团队').isEnabled(), true)
        await input.setInputFiles({ name: 'plan.md', mimeType: 'text/markdown', buffer })
        await panel.getByText(message, { exact: true }).waitFor()
        assert.equal(await button(page, '创建团队').count(), 0)
        assert.equal(await panel.getByRole('radio').count(), 0)
        await button(page, '使用示例').click()
      }
      await panel.getByRole('radio').first().waitFor()
      assert.equal((await inspect(page, 'list', { workspace })).items.length, 0)
    },
  })
})
