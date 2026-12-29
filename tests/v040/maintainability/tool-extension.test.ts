/* v040-scenarios
[{"group":"maintainability","product":"shared","host":"none","backend":"none","owner":"R6.2","variant":"tool-extension","evidence":["test:pass"],"tests":[
  ["v040-tool-extension-1","count_lines joins the FS chain independently, then yields on replacement and close","A named native tool reads and counts workspace text while built-in read remains denied there; wrong identity, replacement revocation and close are verified"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readlinkSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compilePolicy } from '@dsh-agent-team/policy'
import type { Capability, Context, PolicyInput, Rules, Snapshot, ToolKey } from '@dsh-agent-team/policy'
import { openSession, type Session } from '../../../packages/execution/src/session.ts'
import { newHome, requireHome } from '../support/home.mjs'

// Local sample tool descriptor; nothing is added to the production registry.
const lineKey: ToolKey = { source: 'native', owner: 'maintainer', name: 'count_lines' }
const lineService = 'line-counter'
const lineCapability: Capability = { key: lineKey, service: lineService, executor: 'fs', effects: ['read'] }
const lineTool = {
  capability: lineCapability,
  run(session: Session, context: Context, path: string, id: string) {
    const result = session.read(call(context, lineKey, lineService, path, id))
    return result.ok ? { ok: true, value: countLines(result.value) } : result
  },
}
const readKey: ToolKey = { source: 'native', owner: 'dsh-agent-team', name: 'read' }
const readCapability: Capability = { key: readKey, service: 'files', executor: 'fs', effects: ['read'] }
const allowAll: Rules = { read: { allow: ['.'] } }

function snapshot(context: Context, lineRoots: string[]): Snapshot {
  const input: PolicyInput = {
    context,
    backend: 'landlock',
    capabilities: [lineTool.capability, readCapability],
    tools: [
      {
        key: lineKey,
        hard: [{ source: 'deployment', rules: allowAll }],
        template: { read: { allow: lineRoots } },
      },
      {
        key: readKey,
        hard: [{ source: 'deployment', rules: allowAll }],
        template: { read: { allow: ['docs'] } },
      },
    ],
  }
  const compiled = compilePolicy(input)
  if (!compiled.ok) assert.fail(compiled.reason)
  return compiled.value
}

function call(context: Context, key: ToolKey, service: string, target: string, callId: string) {
  return { context, key, service, target, callId, deadline: Date.now() + 60_000 }
}

function countLines(text: string): number {
  const lines = text.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  return lines.length
}

function openUnder(root: string): string[] {
  const prefix = `${root}/`
  const found: string[] = []
  for (const entry of readdirSync('/proc/self/fd')) {
    try {
      const target = readlinkSync(`/proc/self/fd/${entry}`)
      if (target === root || target.startsWith(prefix)) found.push(target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return found
}

test('count_lines joins the FS chain independently, then yields on replacement and close', async t => {
  const home = await newHome('tool-extension')
  t.after(async () => {
    await rm(await requireHome(home), { recursive: true, force: true })
  })
  const workspace = join(home, 'workspace')
  const sourcePath = join(workspace, 'src', 'sample.txt')
  await mkdir(join(workspace, 'src'), { recursive: true })
  await mkdir(join(workspace, 'docs'), { recursive: true })
  await writeFile(sourcePath, 'alpha\nbeta\ngamma\n')
  await writeFile(join(workspace, 'docs', 'reference.txt'), 'reference\n')

  const subject = { product: 'guard', host: 'rc31', session: 'session-a', generation: 1 } as const
  const context: Context = { subject, workspace, revision: 1 }
  let active: Session | undefined
  let renewed: Session | undefined
  t.after(async () => {
    await renewed?.close()
    await active?.close()
  })

  active = openSession(context, snapshot(context, ['src']))
  await active.start()
  assert.deepEqual(lineTool.run(active, context, 'src/sample.txt', 'count-1'), { ok: true, value: 3 })

  assert.deepEqual(active.read(call(context, readKey, 'files', 'src/sample.txt', 'read-denied')), {
    ok: false,
    reason: 'read denied',
  })
  assert.deepEqual(active.read(call(context, readKey, 'files', 'docs/reference.txt', 'read-allowed')), {
    ok: true,
    value: 'reference\n',
  })
  assert.deepEqual(
    active.read(call(context, { ...lineKey, owner: 'other' }, lineService, 'src/sample.txt', 'wrong-owner')),
    { ok: false, reason: 'unsupported tool' },
  )
  assert.deepEqual(
    active.read(call(context, { ...lineKey, name: 'read' }, lineService, 'src/sample.txt', 'wrong-name')),
    { ok: false, reason: 'unsupported tool' },
  )
  assert.deepEqual(active.read(call(context, lineKey, 'files', 'src/sample.txt', 'wrong-service')), {
    ok: false,
    reason: 'wrong service',
  })

  // Replacement closes generation 1 and narrows count_lines away from src.
  const next: Context = { ...context, subject: { ...subject, generation: 2 } }
  renewed = await active.replace(next, snapshot(next, ['docs']))
  assert.deepEqual(lineTool.run(active, context, 'src/sample.txt', 'old-generation'), {
    ok: false,
    reason: 'session closed',
  })
  assert.deepEqual(lineTool.run(renewed, next, 'src/sample.txt', 'new-generation'), {
    ok: false,
    reason: 'read denied',
  })
  assert.deepEqual(lineTool.run(renewed, next, 'docs/reference.txt', 'new-allowed'), { ok: true, value: 1 })

  assert.equal(await renewed.close(), 'stopped')
  assert.equal(await renewed.close(), 'stopped')
  assert.deepEqual(lineTool.run(renewed, next, 'docs/reference.txt', 'after-close'), {
    ok: false,
    reason: 'session closed',
  })
  // No descriptor in this process may still reference the test workspace.
  assert.deepEqual(openUnder(workspace), [])
})
