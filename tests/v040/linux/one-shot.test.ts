/* v040-scenarios
[{"group":"linux","product":"shared","host":"none","backend":"landlock","owner":"R2.3","variant":"one-shot","evidence":["test:pass"],"tests":[["R023-LINUX-ONE-SHOT-LANDLOCK","R2.3 landlock temporary Bash one-shot preserves base PTY and exact grants","temporary child reads only the granted scope and writes without readback; base PTY and sibling denials persist; region unions succeed and denied descendants and stale plans refuse"]]},{"group":"linux","product":"shared","host":"none","backend":"bwrap","owner":"R2.3","variant":"one-shot","evidence":["test:pass"],"tests":[["R023-LINUX-ONE-SHOT-BWRAP","R2.3 bwrap temporary Bash one-shot preserves base PTY and exact grants","temporary child reads only the granted scope and writes without readback; base PTY and sibling denials persist; region unions succeed and denied descendants and stale plans refuse"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  compilePolicy, launchRequirements, type Backend, type Capability, type Context,
  type PathRule, type PolicyInput, type Rules, type ToolKey,
} from '@dsh-agent-team/policy'
import { fixture, probe, type Fixture, type NamespaceProvider } from './fixture.ts'
import { runProcess, spawnSandbox, type Done } from '../../../packages/execution/src/process.ts'
import { planLaunch, type LaunchSpec } from '../../../packages/execution/src/sandbox/plan.ts'
import { extendTerminal, prepareOneShot, type Grant } from '../../../packages/execution/src/one-shot.ts'
type Runtime = Omit<LaunchSpec, 'args' | 'requirements'>
const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`
const assertExit = (done: Done): void => {
  assert.equal(done.kind, 'exit'); assert.equal(done.code, 0); assert.equal(done.truncated, false)
}
function assertText(text: string, present: readonly string[], absent: readonly string[] = []): void {
  for (const value of present) assert.ok(text.includes(value), `missing ${value}`)
  for (const value of absent) assert.equal(text.includes(value), false, `unexpected ${value}`)
}
const runtimeFor = (fx: Fixture): Runtime => ({
  namespaceProvider: fx.namespaceProvider,
  helper: fx.helper, helperSha256: fx.helperSha256, program: fx.bash.program, cwd: fx.workspace,
  executables: [fx.bash.program, fx.bash.loader], protectedRoots: [fx.protectedRoot],
})
function setup(fx: Fixture, backend: Backend, read: PathRule, write: PathRule, hardDeny: readonly string[] = []) {
  const context: Context = {
    subject: { product: 'team', host: 'v040-linux', session: 'one-shot', generation: 1,
      teamRoot: 'team-fixture', role: 'member', member: 'worker' },
    workspace: fx.workspace, revision: 1,
  }
  const key: ToolKey = { source: 'native', owner: 'fixture', name: 'bash' }
  const capability: Capability = {
    key, service: 'pty', executor: 'terminal', effects: ['read', 'write', 'execute'],
    runtime: { read: fx.bash.read, write: [] },
  }
  const limits: Rules = {
    read: { allow: ['.'], deny: [...hardDeny], default: 'deny' },
    write: { allow: ['.'], default: 'deny' }, execute: 'allow',
  }
  const input: PolicyInput = {
    context, backend, capabilities: [capability],
    tools: [{ key, hard: [{ source: 'deployment', rules: limits }], template: { read, write, execute: 'allow' } }],
  }
  const compiled = compilePolicy(input)
  if (!compiled.ok) throw new Error(compiled.reason)
  const binding = { context, key }
  const launched = launchRequirements(compiled.value, binding)
  if (!launched.ok) throw new Error(launched.reason)
  return { snapshot: compiled.value, binding, base: launched.value }
}
function refusal(run: () => unknown): string {
  let caught: unknown
  try { run() } catch (error) { caught = error }
  assert.ok(caught instanceof Error)
  return caught.message
}
function trackOutput() {
  let text = ''
  const waitFor = (marker: string): Promise<void> => new Promise((resolve, reject) => {
    const deadline = Date.now() + 10_000
    const poll = (): void => {
      if (text.includes(marker)) { resolve(); return }
      if (Date.now() > deadline) { reject(new Error(`timed out waiting for ${marker}`)); return }
      setTimeout(poll, 10)
    }
    poll()
  })
  return { append: (chunk: string): void => { text += chunk }, waitFor, read: (): string => text }
}
function optionalRead<T>(read: () => T): T | undefined {
  try { return read() } catch (error: unknown) {
    if ((error as { readonly code?: unknown }).code === 'ENOENT') return undefined
    throw error
  }
}
function findFdHolder(root: number, file: string): number | undefined {
  const pending = [root], seen = new Set<number>()
  while (pending.length > 0) {
    const pid = pending.pop()
    if (pid === undefined || seen.has(pid)) continue
    seen.add(pid)
    if (optionalRead(() => readlinkSync(`/proc/${pid}/fd/9`)) === file) return pid
    for (const task of optionalRead(() => readdirSync(`/proc/${pid}/task`)) ?? []) {
      const children = optionalRead(() => readFileSync(`/proc/${pid}/task/${task}/children`, 'utf8')) ?? ''
      for (const child of children.split(/\s+/)) if (child.length > 0) pending.push(Number(child))
    }
  }
  return undefined
}
async function exercise(backend: Backend, provider: NamespaceProvider): Promise<void> {
  const fx = await fixture(backend, provider)
  const expected = provider === 'bwrap' ? '/usr/bin/bwrap' : '/usr/bin/unshare'
  const runtime = runtimeFor(fx)
  const at = (name: string): string => join(fx.workspace, name)
  const askedRead = at('asked-read'), approvedRead = join(askedRead, 'approved.txt')
  const siblingRead = at('asked-sibling'), siblingFile = join(siblingRead, 'sibling.txt')
  const deniedRead = at('denied-read'), deniedFile = join(deniedRead, 'secret.txt')
  const guarded = at('guarded'), blocked = join(guarded, 'blocked')
  const hardGuarded = at('hard-guarded'), hardBlocked = join(hardGuarded, 'blocked')
  const askedWrite = at('asked-write'), guardedWrite = at('guarded-write')
  const blockedWrite = join(guardedWrite, 'blocked'), tempFile = join(askedWrite, 'temp.txt')
  const baseLeak = join(askedWrite, 'base-leak.txt')
  await Promise.all([
    askedRead, siblingRead, deniedRead, blocked, hardBlocked, askedWrite, blockedWrite,
  ].map(path => mkdir(path, { recursive: true, mode: 0o700 })))
  await Promise.all([
    writeFile(approvedRead, 'granted-read\n'), writeFile(siblingFile, 'sibling-secret\n'),
    writeFile(deniedFile, 'denied-secret\n'), writeFile(join(blocked, 'secret.txt'), 'blocked-descendant\n'),
    writeFile(join(hardBlocked, 'secret.txt'), 'hard-blocked-descendant\n'),
  ])
  const actual = setup(fx, backend,
    { allow: [fx.data], ask: [askedRead, siblingRead, guarded, hardGuarded], deny: [deniedRead, blocked], default: 'deny' },
    { allow: [fx.out], ask: [askedWrite, guardedWrite], deny: [blockedWrite], default: 'deny' },
    [hardBlocked],
  )
  const grant: Grant = { read: [askedRead], write: [askedWrite] }
  const original = structuredClone(actual.base)
  const extended = extendTerminal(actual.snapshot, actual.binding, grant)
  assert.deepEqual(actual.base, original); assert.notEqual(extended, actual.base)
  assert.deepEqual(extended.key, original.key); assert.deepEqual(extended.context, original.context)
  assert.equal(extended.digest, original.digest); assert.deepEqual(extended.runtime, original.runtime)
  assert.equal(extended.executor, original.executor); assert.equal(extended.backend, original.backend)
  assert.equal(extended.service, original.service); assert.equal(Object.isFrozen(extended), true)
  assert.ok(extended.read.some(region => region.root === askedRead && region.except.length === 0))
  assert.ok(extended.write.some(region => region.root === askedWrite && region.except.length === 0))
  const invalidCases: Array<[Grant, string]> = [
    [{ read: [guarded], write: [] }, guarded], [{ read: [hardGuarded], write: [] }, hardGuarded],
    [{ read: [fx.data], write: [] }, fx.data], [{ read: [], write: [fx.out] }, fx.out],
    [{ read: [], write: [guardedWrite] }, guardedWrite],
  ]
  const refusals = invalidCases.map(([bad, hidden]) => {
    const message = refusal(() => extendTerminal(actual.snapshot, actual.binding, bad))
    assert.equal(message.includes(hidden), false)
    return message
  })
  assert.equal(new Set(refusals).size, 1)
  const basePlan = planLaunch({ ...runtime, requirements: actual.base, args: [] })
  assert.equal(basePlan.mode, 'pty')
  assert.equal(basePlan.command.bin, expected)
  if (provider === 'unshare') {
    const support = probe()
    if (!support.supported) {
      assert.equal(support.status, 1)
      assert.match(support.message, /Operation not permitted|Permission denied/)
      const plan = prepareOneShot(actual.snapshot, actual.binding, grant, runtime, 'printf unexpected')
      assert.equal(plan.command.bin, expected)
      const child = spawnSandbox(plan)
      await assert.rejects(child.ready)
      const done = await child.completed
      assert.notEqual(done.kind, 'exit')
      assert.equal(done.output, '')
      await assert.rejects(runProcess(plan), /already used/)
      return
    }
  }
  const baseScript = (phase: 'before' | 'after'): string => [
    `if IFS= read -r line < ${quote(fx.source)}; then printf 'base-${phase}-src=%s\\n' "$line"; else printf 'base-${phase}-src=denied\\n'; fi`,
    `if IFS= read -r line < ${quote(approvedRead)}; then printf 'base-${phase}-ask=leak:%s\\n' "$line"; else printf 'base-${phase}-ask=denied\\n'; fi`,
    `if printf 'leak\\n' > ${quote(baseLeak)}; then printf 'base-${phase}-write=leak\\n'; else printf 'base-${phase}-write=denied\\n'; fi`,
    `printf 'base-${phase}-done\\n'`,
  ].join('\n') + '\n'
  const output = trackOutput()
  const terminal = spawnSandbox(basePlan, output.append)
  await terminal.ready
  try {
    terminal.send(baseScript('before'))
    await output.waitFor('base-before-done')
    assertText(output.read(), ['base-before-src=managed-readable', 'base-before-ask=denied',
      'base-before-write=denied', 'base-before-done'], ['base-before-ask=leak', 'base-before-write=leak'])
    const tempScript = [
      `if IFS= read -r line < ${quote(approvedRead)}; then printf 'temp-read=%s\\n' "$line"; else printf 'temp-read=denied\\n'; exit 11; fi`,
      `if printf 'temp-written\\n' > ${quote(tempFile)}; then printf 'temp-write=ok\\n'; else printf 'temp-write=denied\\n'; exit 12; fi`,
      `if IFS= read -r line < ${quote(tempFile)}; then printf 'temp-readback=leak\\n'; exit 13; else printf 'temp-readback=denied\\n'; fi`,
      `if IFS= read -r line < ${quote(siblingFile)}; then printf 'temp-sibling=leak\\n'; exit 14; else printf 'temp-sibling=denied\\n'; fi`,
      `if IFS= read -r line < ${quote(deniedFile)}; then printf 'temp-denied=leak\\n'; exit 15; else printf 'temp-denied=denied\\n'; fi`,
      `printf 'temp-child=ok\\n'`, 'exit 0',
    ].join('\n') + '\n'
    const temporary = prepareOneShot(actual.snapshot, actual.binding, grant, runtime, tempScript)
    assert.equal(temporary.command.bin, expected)
    assert.equal(temporary.mode, 'run')
    const running = runProcess(temporary)
    await assert.rejects(runProcess(temporary), /already used/)
    const done = await running
    await assert.rejects(runProcess(temporary), /already used/)
    assertExit(done)
    assertText(done.output, ['temp-read=granted-read', 'temp-write=ok', 'temp-readback=denied',
      'temp-sibling=denied', 'temp-denied=denied', 'temp-child=ok'], ['=leak'])
    assert.equal(await readFile(tempFile, 'utf8'), 'temp-written\n')
    await assert.rejects(readFile(baseLeak), { code: 'ENOENT' })
    const cancelHold = join(fx.out, 'cancelled.hold')
    const cancelOutput = trackOutput()
    const cancelScript = [
      `exec 8>&1`,
      `coproc HOLD { exec 9>${quote(cancelHold)}; printf 'cancel-ready\\n' >&9; printf 'cancel-ready\\n' >&8; if IFS= read -r line; then printf 'late\\n' >&9; else printf 'late-eof\\n' >&9; fi; }`,
      `wait "$HOLD_PID"`,
    ].join('\n') + '\n'
    const cancelPlan = prepareOneShot(actual.snapshot, actual.binding, grant, runtime, cancelScript)
    const cancelChild = spawnSandbox(cancelPlan, cancelOutput.append)
    try {
      await cancelChild.ready
      await cancelOutput.waitFor('cancel-ready')
      assert.notEqual(findFdHolder(process.pid, cancelHold), undefined)
      const cancelDone = await cancelChild.stop()
      assert.equal(cancelDone.kind, 'stopped')
      assert.equal(cancelDone.code, 130)
      assert.equal(findFdHolder(process.pid, cancelHold), undefined)
      assert.equal(await readFile(cancelHold, 'utf8'), 'cancel-ready\n')
      await assert.rejects(runProcess(cancelPlan), /already used/)
    } finally {
      await cancelChild.stop().catch(() => undefined)
    }
    terminal.send(`${baseScript('after')}exit 0\n`)
    assertExit(await terminal.completed)
    assertText(output.read(), ['base-after-src=managed-readable', 'base-after-ask=denied',
      'base-after-write=denied', 'base-after-done'], ['base-after-ask=leak', 'base-after-write=leak'])
  } finally {
    await terminal.stop().catch(() => undefined)
  }
  const cancelled = prepareOneShot(actual.snapshot, actual.binding, grant, runtime, 'exit 0')
  assert.equal((await runProcess(cancelled, AbortSignal.abort())).kind, 'stopped')
  await assert.rejects(runProcess(cancelled), /already used/)
  const stale = prepareOneShot(actual.snapshot, actual.binding, grant, runtime, "printf 'stale\\n'\n")
  await rename(askedRead, `${askedRead}-retired`)
  await mkdir(askedRead, { mode: 0o700 })
  await assert.rejects(runProcess(stale), /changed target/)
  await assert.rejects(runProcess(stale), /already used/)
  const unionRead = at('union-read'), unionReadChild = join(unionRead, 'child')
  const unionWrite = at('union-write'), unionWriteChild = join(unionWrite, 'child')
  await Promise.all([unionReadChild, unionWriteChild].map(path => mkdir(path, { recursive: true, mode: 0o700 })))
  await writeFile(join(unionReadChild, 'note.txt'), 'union-read\n')
  const union = setup(fx, backend,
    { allow: [unionRead], ask: [unionReadChild], default: 'deny' },
    { allow: [unionWrite], ask: [unionWriteChild], default: 'deny' },
  )
  assert.deepEqual(union.base.read, [{ root: unionRead, except: [unionReadChild] }])
  assert.deepEqual(union.base.write, [{ root: unionWrite, except: [unionWriteChild] }])
  const unionGrant: Grant = { read: [unionReadChild], write: [unionWriteChild] }
  const merged = extendTerminal(union.snapshot, union.binding, unionGrant)
  assert.deepEqual(merged.read, [{ root: unionRead, except: [] }])
  assert.deepEqual(merged.write, [{ root: unionWrite, except: [] }])
  const unionFile = join(unionWriteChild, 'union.txt')
  const unionPlan = prepareOneShot(union.snapshot, union.binding, unionGrant, runtime, [
    `if IFS= read -r line < ${quote(join(unionReadChild, 'note.txt'))}; then printf 'union-read=%s\\n' "$line"; else exit 21; fi`,
    `printf 'union-written\\n' > ${quote(unionFile)} || exit 22`, `printf 'union-ok\\n'`, 'exit 0',
  ].join('\n') + '\n')
  const unionDone = await runProcess(unionPlan)
  assertExit(unionDone)
  assertText(unionDone.output, ['union-read=union-read', 'union-ok'])
  assert.equal(await readFile(unionFile, 'utf8'), 'union-written\n')
  if (backend === 'bwrap') {
    await verifyGrantEdges(union, runtime, unionReadChild, unionWriteChild)
  } else {
    // Approving the entire exception removed both masks above. A smaller
    // approval keeps the masks and cannot run on plain Landlock, even when
    // bwrap provides the PID namespace.
    const inside = join(unionReadChild, 'inner')
    await mkdir(inside)
    const partial = { read: [inside], write: [] }
    const narrowed = extendTerminal(union.snapshot, union.binding, partial)
    assert.deepEqual(narrowed.read, [{ root: unionRead, except: [unionReadChild] }, { root: inside, except: [] }])
    assert.throws(() => prepareOneShot(union.snapshot, union.binding, partial, runtime, 'exit 0'), /one-shot refused/)
  }
}
async function verifyGrantEdges(union: ReturnType<typeof setup>, runtime: Omit<LaunchSpec, 'args' | 'requirements'>, readParent: string, writeParent: string): Promise<void> {
  const readOk = join(readParent, 'inner', 'allowed'), readSibling = join(readParent, 'sibling')
  const writeOk = join(writeParent, 'inner', 'allowed'), writeSibling = join(writeParent, 'sibling')
  await Promise.all([readOk, readSibling, writeOk, writeSibling].map(path => mkdir(path, { recursive: true, mode: 0o700 })))
  const readOkFile = join(readOk, 'note.txt'), readSiblingFile = join(readSibling, 'secret.txt')
  const writeOkFile = join(writeOk, 'written.txt'), writeSiblingFile = join(writeSibling, 'forbidden.txt')
  await Promise.all([writeFile(readOkFile, 'edge-read\n'), writeFile(readSiblingFile, 'edge-sibling\n')])
  const grant: Grant = { read: [readOk], write: [writeOk] }
  const extended = extendTerminal(union.snapshot, union.binding, grant)
  assert.throws(() => planLaunch({ ...runtime, requirements: extended, args: [] }), /temporary execution/)
  const script = [
    `if IFS= read -r line < ${quote(readOkFile)}; then printf 'edge-read=%s\\n' "$line"; else printf 'edge-read=denied\\n'; exit 31; fi`,
    `if IFS= read -r line < ${quote(readSiblingFile)}; then printf 'edge-read-sibling=leak\\n'; exit 32; else printf 'edge-read-sibling=denied\\n'; fi`,
    `printf 'edge-written\\n' > ${quote(writeOkFile)} || exit 33`,
    `if IFS= read -r line < ${quote(writeOkFile)}; then printf 'edge-readback=leak\\n'; exit 34; else printf 'edge-readback=denied\\n'; fi`,
    `if printf 'leak\\n' > ${quote(writeSiblingFile)}; then printf 'edge-write-sibling=leak\\n'; exit 35; else printf 'edge-write-sibling=denied\\n'; fi`,
    `printf 'edge-ok\\n'`, 'exit 0',
  ].join('\n') + '\n'
  const done = await runProcess(prepareOneShot(union.snapshot, union.binding, grant, runtime, script))
  assertExit(done)
  assertText(done.output, ['edge-read=edge-read', 'edge-read-sibling=denied', 'edge-readback=denied',
    'edge-write-sibling=denied', 'edge-ok'], ['=leak'])
  assert.equal(await readFile(writeOkFile, 'utf8'), 'edge-written\n')
  await assert.rejects(readFile(writeSiblingFile), { code: 'ENOENT' })
  const basePlan = planLaunch({ ...runtime, requirements: union.base, args: [] })
  const terminal = spawnSandbox(basePlan)
  try {
    await terminal.ready
    terminal.send([
      `if IFS= read -r line < ${quote(readOkFile)}; then printf 'edge-base-read=leak\\n'; else printf 'edge-base-read=denied\\n'; fi`,
      `if printf 'leak\\n' > ${quote(writeOkFile)}; then printf 'edge-base-write=leak\\n'; else printf 'edge-base-write=denied\\n'; fi`, `printf 'edge-base-done\\n'`, 'exit 0',
    ].join('\n') + '\n')
    const baseDone = await terminal.completed
    assertExit(baseDone)
    assertText(baseDone.output, ['edge-base-read=denied', 'edge-base-write=denied', 'edge-base-done'], ['=leak'])
  } finally { await terminal.stop().catch(() => undefined) }
}

test('R2.3 landlock temporary Bash one-shot preserves base PTY and exact grants', async () => {
  await exercise('landlock', 'bwrap')
  await exercise('landlock', 'unshare')
})
test('R2.3 bwrap temporary Bash one-shot preserves base PTY and exact grants', async () => { await exercise('bwrap', 'bwrap') })
