/* v040-scenarios
[{"group":"linux","product":"shared","host":"none","backend":"landlock","owner":"C","variant":"backend","evidence":["test:pass"],"tests":[["v040-linux-landlock","Linux Landlock enforces grep and bash boundaries","real grep succeeds; secret reads and forbidden writes fail; subtractive and protected-root plans throw; digest, stale data, pre-abort and active stop fail closed"]]},{"group":"linux","product":"shared","host":"none","backend":"bwrap","owner":"C","variant":"backend","evidence":["test:pass"],"tests":[["v040-linux-bwrap","Linux bwrap hides secrets and preserves fresh allowed paths","grep reads source and a fresh directory but not secret; bash writes a fresh output directory but not forbidden data; stale data, digest, pre-abort and stop fail closed"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, rename, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyFilter } from './seccomp.ts'
import { verifyIdentity } from './identity.ts'
import { verifyWriteOnly } from './write-only.ts'
import { fixture, probe, type Fixture } from './fixture.ts'
import { runProcess, spawnSandbox, type Done } from '../../../packages/execution/src/process.ts'

type SandboxPlan = ReturnType<Fixture['plan']>

const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`

function assertGrepMatch(result: Done, pattern: RegExp): void {
  assert.equal(result.kind, 'exit')
  assert.equal(result.code, 0)
  assert.equal(result.truncated, false)
  assert.match(result.output, pattern)
}

function assertGrepDenied(result: Done, line: string): void {
  assert.equal(result.kind, 'exit')
  assert.notEqual(result.code, 0)
  assert.equal(result.output.split('\n').includes(line), false)
}

function assertBashSucceeded(result: Done): void {
  assert.equal(result.kind, 'exit')
  assert.equal(result.code, 0)
  assert.match(result.output, /bash-ok/)
}

async function runBash(plan: SandboxPlan, script: string, afterStart?: () => Promise<void>): Promise<Done> {
  const child = spawnSandbox(plan)
  try {
    await child.ready
    await afterStart?.()
    child.send(script)
    return await child.completed
  } finally {
    await child.stop().catch(() => undefined)
  }
}

async function assertPreAborted(sandbox: Fixture): Promise<void> {
  assert.deepEqual(
    await runProcess(
      sandbox.plan('grep', ['managed-readable', sandbox.source]),
      AbortSignal.abort(),
    ),
    { kind: 'stopped', code: null, output: '', truncated: false },
  )
}

async function assertActiveStop(sandbox: Fixture): Promise<void> {
  const child = spawnSandbox(sandbox.plan('bash', [], { cwd: sandbox.workspace }))
  try {
    await child.ready
    assert.equal((await child.stop()).kind, 'stopped')
    assert.equal((await child.completed).kind, 'stopped')
  } finally {
    await child.stop().catch(() => undefined)
  }
}

async function assertStaleRejected(sandbox: Fixture): Promise<void> {
  const stale = sandbox.plan('grep', ['managed-readable', sandbox.source])
  const previous = join(sandbox.workspace, 'src-old')
  const replacement = join(sandbox.workspace, 'src-new')
  await rename(sandbox.data, previous)
  await mkdir(replacement)
  await writeFile(join(replacement, 'info.txt'), 'managed-readable\n')
  await symlink(replacement, sandbox.data)
  await assert.rejects(runProcess(stale))
}

async function assertFailClosed(sandbox: Fixture): Promise<void> {
  assert.throws(() => sandbox.plan('grep', ['managed-readable', sandbox.source], {
    helperSha256: '0'.repeat(64),
  }), /helper digest mismatch/)
  await assertPreAborted(sandbox)
  await assertActiveStop(sandbox)
  await assertStaleRejected(sandbox)
}

test('Linux Landlock enforces grep and bash boundaries', async () => {
  // Positive controls are mandatory for every runner. Exercise Landlock on an
  // explicitly pinned PID provider, including write-only on a writable bind.
  await verifyWriteOnly()
  await checkLandlock(await fixture('landlock', 'bwrap'))

  // Standalone user namespaces are a distinct deployment capability. If
  // denied by the host, a direct launch must fail, without trying bwrap.
  const support = probe()
  const direct = await fixture('landlock', 'unshare')
  if (support.supported) {
    await checkLandlock(direct)
  } else {
    assert.equal(support.status, 1)
    assert.match(support.message, /Operation not permitted|Permission denied/)
    const plan = direct.plan('grep', ['managed-readable', direct.source], { read: [direct.data] })
    assert.equal(plan.command.bin, '/usr/bin/unshare')
    const child = spawnSandbox(plan)
    await assert.rejects(child.ready)
    const done = await child.completed
    assert.notEqual(done.kind, 'exit')
    assert.equal(done.output, '')
  }
})

async function checkLandlock(sandbox: Fixture): Promise<void> {
  await verifyFilter('landlock', sandbox.namespaceProvider)
  await verifyIdentity('landlock', sandbox.namespaceProvider)
  const hidden = join(sandbox.data, 'hidden')
  await mkdir(hidden)
  await writeFile(join(hidden, 'note.txt'), 'hidden-marker\n')

  assert.throws(() => sandbox.plan('grep', [], { read: [sandbox.workspace] }), /unprotected secret/)

  const readPlan = sandbox.plan('grep', ['managed-readable', sandbox.source], { read: [sandbox.data] })
  assert.doesNotThrow(() => readPlan.verify())
  assertGrepMatch(await runProcess(readPlan), /^managed-readable$/m)

  assertGrepDenied(
    await runProcess(sandbox.plan('grep', ['private-config', sandbox.secret])),
    'private-config',
  )

  assert.throws(() => sandbox.plan('grep', ['hidden-marker', join(hidden, 'note.txt')], {
    read: [sandbox.data], denyRead: [hidden],
  }).verify())
  assert.throws(() => sandbox.plan('grep', ['managed-readable', sandbox.source], {
    read: [sandbox.workspace], denyRead: [sandbox.protectedRoot],
  }).verify())

  const forbidden = join(sandbox.data, 'forbidden.txt')
  const produced = join(sandbox.out, 'written.txt')
  const script = [
    `if printf 'no\\n' > ${quote(forbidden)}; then exit 91; fi`,
    `printf 'written\\n' > ${quote(produced)} || exit 92`,
    `printf 'bash-ok\\n'`,
    'exit 0',
  ].join('\n') + '\n'
  const bashPlan = sandbox.plan('bash', [], {
    read: [sandbox.data], write: [sandbox.out], cwd: sandbox.workspace,
  })
  assertBashSucceeded(await runBash(bashPlan, script))
  assert.equal(await readFile(produced, 'utf8'), 'written\n')
  await assert.rejects(readFile(forbidden), { code: 'ENOENT' })
  assert.equal(await readFile(sandbox.secret, 'utf8'), 'private-config\n')

  await assertFailClosed(sandbox)
}

test('Linux bwrap hides secrets and preserves fresh allowed paths', async () => {
  await verifyFilter('bwrap')
  await verifyIdentity('bwrap')
  const sandbox = await fixture('bwrap')
  const readPlan = sandbox.plan('grep', ['managed-readable', sandbox.source], {
    read: [sandbox.workspace], denyRead: [sandbox.protectedRoot],
  })
  const fresh = join(sandbox.workspace, 'fresh')
  await mkdir(fresh)
  await writeFile(join(fresh, 'note.txt'), 'fresh-marker\n')

  assertGrepMatch(await runProcess(readPlan), /^managed-readable$/m)

  assertGrepDenied(
    await runProcess(sandbox.plan('grep', ['private-config', sandbox.secret], {
      read: [sandbox.workspace], denyRead: [sandbox.protectedRoot],
    })),
    'private-config',
  )

  assertGrepMatch(
    await runProcess(sandbox.plan('grep', ['fresh-marker', join(fresh, 'note.txt')], {
      read: [sandbox.workspace], denyRead: [sandbox.protectedRoot],
    })),
    /^fresh-marker$/m,
  )

  const forbidden = join(sandbox.data, 'forbidden.txt')
  const freshOut = join(sandbox.out, 'fresh')
  const produced = join(freshOut, 'written.txt')
  const ordinary = join(sandbox.workspace, 'ordinary-new')
  const ordinaryFile = join(ordinary, 'written.txt')
  const maskedFile = join(sandbox.protectedRoot, 'denied.txt')
  const bashPlan = sandbox.plan('bash', [], {
    read: [sandbox.data],
    write: [sandbox.workspace],
    denyWrite: [sandbox.protectedRoot, sandbox.data],
    cwd: sandbox.workspace,
  })
  const script = [
    `if printf 'no\\n' > ${quote(forbidden)}; then exit 91; fi`,
    `if printf 'blocked\\n' > ${quote(maskedFile)}; then exit 92; fi`,
    `if printf 'tampered\\n' > ${quote(sandbox.secret)}; then exit 93; fi`,
    `printf 'written\\n' > ${quote(produced)} || exit 94`,
    `printf 'ordinary\\n' > ${quote(ordinaryFile)} || exit 95`,
    `printf 'bash-ok\\n'`,
    'exit 0',
  ].join('\n') + '\n'
  assertBashSucceeded(await runBash(bashPlan, script, async () => {
    await mkdir(freshOut)
    await mkdir(ordinary)
  }))
  assert.equal(await readFile(produced, 'utf8'), 'written\n')
  assert.equal(await readFile(ordinaryFile, 'utf8'), 'ordinary\n')
  await assert.rejects(readFile(forbidden), { code: 'ENOENT' })
  await assert.rejects(readFile(maskedFile), { code: 'ENOENT' })
  assert.equal(await readFile(sandbox.secret, 'utf8'), 'private-config\n')

  await assertFailClosed(sandbox)
})
