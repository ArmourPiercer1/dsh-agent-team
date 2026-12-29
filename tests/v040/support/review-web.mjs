import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { source } from '../host/team-kit.mjs'
import { withTeamWeb } from './team-web.mjs'

export async function reviewBlueprint(workspace) {
  const review = join(workspace, 'review')
  await mkdir(review)
  await writeFile(join(review, 'notes.txt'), 'approved data\n')
  const blueprint = parse((await source()).source.split('---')[1])
  for (const ceiling of blueprint.memberIoCeilings) {
    ceiling.io.read.allow = ['@WORKSPACE@']
    ceiling.io.write.allow = ['@WORKSPACE@/review']
  }
  const terminal = structuredClone(blueprint.toolBindings[0])
  terminal.name = 'bash'
  terminal.owner = 'dsh.subprocess'
  terminal.io.read = { mode: 'restricted', allow: [], ask: ['@WORKSPACE@/review'], deny: [] }
  terminal.io.write = structuredClone(terminal.io.read)
  terminal.execution.executionBoundary = 'confined-subprocess'
  blueprint.toolBindings.push(terminal)
  return writeBlueprint(blueprint)
}

// Setup and observation go through the same owner-authenticated endpoint as
// the installed client. All actual decisions must be made in the browser.
export async function inspect(page, action, data) {
  const { value, error } = await page.evaluate(async ({ action, data }) => {
    const response = await fetch('/dsh-agent-team/v040', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, data }),
    })
    return response.json()
  }, { action, data })
  assert.equal(error, undefined, 'Team setup failed for ' + action)
  assert.notEqual(value, undefined, 'empty response for ' + action)
  return value
}

export const button = (page, name) => page.getByRole('button', { name, exact: true })
export const tab = (page, name) => page.getByRole('tab', { name, exact: true })
export const editor = page => page.getByRole('textbox', { name: /Message or run|发消息|描述你想/ }).first()

export async function send(page, text) {
  const box = editor(page)
  await box.fill(text)
  await box.press('Enter')
}

function model(body, events) {
  const names = (body.tools ?? []).map(tool => tool.name)
  const messages = body.messages ?? []
  const results = messages.flatMap(m => Array.isArray(m.content) ? m.content.filter(b => b.type === 'tool_result') : [])
  const user = messages.filter(m => m.role === 'user' && /请求裁决|等待成员/.test(JSON.stringify(m.content))).at(-1)
  const waiting = JSON.stringify(user?.content ?? '').includes('等待成员')
  const count = messages.filter(m => m.role === 'user' && JSON.stringify(m.content).includes('请求裁决')).length
  const name = waiting ? 'wait_agent' : 'team_shell_ask'
  if (!user || !names.includes(name)) return [{ type: 'text', text: '工具不可用' }]
  const id = waiting ? 'waiting' : 'review-' + count
  const result = results.find(r => r.tool_use_id === id)
  if (result) {
    events.push({ id, type: 'result', value: JSON.stringify(result.content) })
    return [{ type: 'text', text: '已收到结果 ' + id }]
  }
  events.push({ id, type: 'call', names })
  const input = waiting ? { after: 0, timeout_ms: 30_000 } : {
    command: 'read -r first < review/notes.txt && echo "$first" && echo once >> review/runs',
    read: ['review'], write: ['review'],
  }
  return [{ type: 'tool_use', id, name, input }]
}

export async function withReviewWeb(exercise) {
  const events = []
  let blueprint
  await withTeamWeb({
    prepare: async workspace => { blueprint = await reviewBlueprint(workspace) },
    respond: body => model(body, events),
    exercise: async ({ page, workspace, context }) => {
      const input = { workspace, source: blueprint }
      const { digest } = await inspect(page, 'preview', input)
      const name = '项目协作组'
      const { team } = await inspect(page, 'create', { ...input, name, digest })
      const target = { team, workspace }
      const show = () => inspect(page, 'show', target)
      const { revision } = await show()
      await inspect(page, 'hire', { ...target, template: 'researcher', revision })
      assert.equal(events.length, 0)
      await exercise({ page, context, workspace, events, show, name })
    },
  })
}
