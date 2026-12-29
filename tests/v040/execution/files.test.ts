/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"none","owner":"B","variant":"policy-consumption","evidence":["test:pass"],"tests":[["v040-b-files","B consumes policy decisions and reads only approved files","checks 18 decisions, grep/bash launch regions, merged-grant control, real UTF-8 reads, safe denials, identity, duplicates and idempotent close"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { link, mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compilePolicy, decide, launchRequirements } from '@dsh-agent-team/policy'
import type { Context, Effect, PolicyInput, Region, RuntimeFiles, Snapshot, Verdict } from '@dsh-agent-team/policy'
import { examples, key } from '../policy/examples.ts'
import { openSession, type FileRead } from '../../../packages/execution/src/session.ts'
import { newHome } from '../support/home.mjs'

type SubjectName = 'researcher' | 'operator'
type ToolName = 'grep' | 'bash' | 'read' | 'web_search' | 'web_fetch'
type ProcessTool = 'grep' | 'bash'
type DecisionRequest = Readonly<{ tool: ToolName; effect: Effect }>
type ExpectedLaunch = Readonly<{
  backend: 'landlock'
  executor: 'process' | 'terminal'
  service: 'search' | 'pty'
  read: readonly Region[]
  write: readonly Region[]
  runtime: RuntimeFiles
}>
type SessionRefusal =
  | 'read denied'
  | 'read requires approval'
  | 'read failed'
  | 'wrong service'
  | 'unsupported tool'
  | 'foreign context'
  | 'expired call'
  | 'duplicate call'
  | 'malformed context'
  | 'malformed tool'
type DenialCase = Readonly<{
  callId: string
  reason: SessionRefusal
  override: Partial<FileRead>
}>

test('B consumes policy decisions and reads only approved files', async (t) => {
  const workspace = await newHome('rules')
  const approvedContent = 'approved src content\n'
  const nestedContent = 'approved nested content\n'
  const secretContent = 'private content never read\n'
  const reviewContent = 'review content requires approval\n'
  const hardLinkContent = 'hard linked content\n'
  const invalidUtf8Bytes = Buffer.from([0xff, 0xfe, 0xfd])

  await mkdir(join(workspace, 'src', 'nested'), { recursive: true })
  await mkdir(join(workspace, 'docs', 'review'), { recursive: true })
  await writeFile(join(workspace, 'src', 'file.txt'), approvedContent)
  await writeFile(join(workspace, 'src', 'nested', 'nested.txt'), nestedContent)
  await writeFile(join(workspace, 'src', '.secret'), secretContent)
  await writeFile(join(workspace, 'docs', 'review', 'notes.txt'), reviewContent)
  await writeFile(join(workspace, 'src', 'hard-source.txt'), hardLinkContent)
  await link(join(workspace, 'src', 'hard-source.txt'), join(workspace, 'src', 'hard-copy.txt'))
  await writeFile(join(workspace, 'src', 'invalid-utf8.txt'), invalidUtf8Bytes)
  await symlink('file.txt', join(workspace, 'src', 'link.txt'))

  const decisionRequests: Readonly<Record<SubjectName, readonly DecisionRequest[]>> = {
    researcher: [
      { tool: 'grep', effect: { effect: 'read', target: 'src/file.txt' } },
      { tool: 'bash', effect: { effect: 'read', target: 'src/file.txt' } },
      { tool: 'read', effect: { effect: 'read', target: 'src/file.txt' } },
      { tool: 'read', effect: { effect: 'read', target: 'src/.secret' } },
      { tool: 'read', effect: { effect: 'read', target: 'docs/review/notes.txt' } },
      { tool: 'bash', effect: { effect: 'write', target: 'build/result.txt' } },
      { tool: 'bash', effect: { effect: 'read', target: 'build/result.txt' } },
      { tool: 'web_search', effect: { effect: 'web' } },
      { tool: 'web_fetch', effect: { effect: 'web' } },
    ],
    operator: [
      { tool: 'grep', effect: { effect: 'read', target: 'src/file.txt' } },
      { tool: 'bash', effect: { effect: 'read', target: 'src/file.txt' } },
      { tool: 'read', effect: { effect: 'read', target: 'src/file.txt' } },
      { tool: 'read', effect: { effect: 'read', target: 'src/.secret' } },
      { tool: 'read', effect: { effect: 'read', target: 'docs/review/notes.txt' } },
      { tool: 'bash', effect: { effect: 'write', target: 'build/result.txt' } },
      { tool: 'bash', effect: { effect: 'read', target: 'build/result.txt' } },
      { tool: 'web_search', effect: { effect: 'web' } },
      { tool: 'web_fetch', effect: { effect: 'web' } },
    ],
  }
  const expectedVerdicts: Readonly<Record<SubjectName, readonly Verdict[]>> = {
    researcher: ['allow', 'deny', 'allow', 'deny', 'ask', 'allow', 'deny', 'allow', 'deny'],
    operator: ['deny', 'allow', 'allow', 'deny', 'ask', 'allow', 'deny', 'deny', 'allow'],
  }
  const expectedMergedResearcherVerdicts: readonly Verdict[] = [
    'allow', 'allow', 'allow', 'deny', 'ask', 'allow', 'deny', 'allow', 'deny',
  ]
  const runtimeFiles: RuntimeFiles = { read: ['/runtime/bin/helper'], write: [] }
  const expectedLaunchDetails: Readonly<Record<SubjectName, Readonly<Record<ProcessTool, ExpectedLaunch>>>> = {
    researcher: {
      grep: {
        backend: 'landlock',
        executor: 'process',
        service: 'search',
        read: [{ root: join(workspace, 'src'), except: [join(workspace, 'src', '.secret')] }],
        write: [],
        runtime: runtimeFiles,
      },
      bash: {
        backend: 'landlock',
        executor: 'terminal',
        service: 'pty',
        read: [],
        write: [{ root: join(workspace, 'build'), except: [] }],
        runtime: runtimeFiles,
      },
    },
    operator: {
      grep: {
        backend: 'landlock',
        executor: 'process',
        service: 'search',
        read: [],
        write: [],
        runtime: runtimeFiles,
      },
      bash: {
        backend: 'landlock',
        executor: 'terminal',
        service: 'pty',
        read: [{ root: join(workspace, 'src'), except: [] }],
        write: [{ root: join(workspace, 'build'), except: [] }],
        runtime: runtimeFiles,
      },
    },
  }

  const workspaceExamples = examples(workspace)
  assert.equal(workspaceExamples.length, 2)
  assert.equal(decisionRequests.researcher.length + decisionRequests.operator.length, 18)

  const snapshots: Partial<Record<SubjectName, Snapshot>> = {}
  let researcherInput: PolicyInput | undefined
  for (const example of workspaceExamples) {
    const subject = example.input.context.subject
    if (subject.product !== 'team' || subject.role !== 'member') {
      assert.fail('expected a team member example')
    }
    if (subject.member !== 'researcher' && subject.member !== 'operator') {
      assert.fail('unexpected team member')
    }
    const subjectName = subject.member
    if (subjectName === 'researcher') researcherInput = example.input

    const compiled = compilePolicy(example.input)
    if (!compiled.ok) assert.fail(compiled.reason)
    const snapshot = compiled.value
    const verdicts = decisionRequests[subjectName].map(request =>
      decide(snapshot, {
        context: example.input.context,
        key: key(request.tool),
        effects: [request.effect],
      }).verdict)
    assert.deepEqual(verdicts, expectedVerdicts[subjectName])

    for (const tool of ['grep', 'bash'] as const) {
      const launch = launchRequirements(snapshot, {
        context: example.input.context,
        key: key(tool),
      })
      if (!launch.ok) assert.fail(launch.reason)
      assert.deepEqual(launch.value, {
        context: example.input.context,
        key: key(tool),
        digest: snapshot.digest,
        ...expectedLaunchDetails[subjectName][tool],
      })
    }
    snapshots[subjectName] = snapshot
  }

  if (!researcherInput) assert.fail('missing researcher example')
  const mergedInput: PolicyInput = {
    ...researcherInput,
    tools: researcherInput.tools.map(tool => tool.key.name === 'grep' || tool.key.name === 'bash'
      ? { ...tool, template: { ...tool.template, read: { allow: ['src'] } } }
      : tool),
  }
  const mergedCompiled = compilePolicy(mergedInput)
  if (!mergedCompiled.ok) assert.fail(mergedCompiled.reason)
  const mergedVerdicts = decisionRequests.researcher.map(request =>
    decide(mergedCompiled.value, {
      context: mergedInput.context,
      key: key(request.tool),
      effects: [request.effect],
    }).verdict)
  assert.deepEqual(mergedVerdicts, expectedMergedResearcherVerdicts)

  const researcherSnapshot = snapshots.researcher
  if (!researcherSnapshot) assert.fail('missing researcher snapshot')
  const researcherContext = researcherSnapshot.context
  const session = openSession(researcherContext, researcherSnapshot)
  t.after(() => session.close())

  const baseRead: Omit<FileRead, 'callId'> = {
    context: researcherContext,
    key: key('read'),
    service: 'files',
    target: 'src/file.txt',
    deadline: Date.now() + 86_400_000,
  }
  assert.deepEqual(session.read({ ...baseRead, callId: 'read-approved' }), {
    ok: true,
    value: approvedContent,
  })

  const reorderedContext: Context = {
    revision: researcherContext.revision,
    workspace: researcherContext.workspace,
    subject: researcherContext.subject,
  }
  const reorderedKey = { name: 'read', owner: 'fixture', source: 'native' }
  assert.deepEqual(session.read({
    ...baseRead,
    callId: 'read-nested',
    context: reorderedContext,
    key: reorderedKey,
    target: join(workspace, 'src', 'nested', 'nested.txt'),
  }), {
    ok: true,
    value: nestedContent,
  })

  const deniedReads: readonly DenialCase[] = [
    { callId: 'private-file', reason: 'read denied', override: { target: 'src/.secret' } },
    { callId: 'review-file', reason: 'read requires approval', override: { target: 'docs/review/notes.txt' } },
    { callId: 'symlink-file', reason: 'read failed', override: { target: 'src/link.txt' } },
    { callId: 'hard-link-file', reason: 'read failed', override: { target: 'src/hard-copy.txt' } },
    { callId: 'invalid-utf8-file', reason: 'read failed', override: { target: 'src/invalid-utf8.txt' } },
    { callId: 'wrong-service', reason: 'wrong service', override: { service: 'search' } },
    { callId: 'wrong-tool', reason: 'unsupported tool', override: { key: key('grep'), service: 'search' } },
    { callId: 'foreign-context', reason: 'foreign context',
      override: { context: { ...researcherContext, revision: researcherContext.revision + 1 } } },
    { callId: 'expired-call', reason: 'expired call', override: { deadline: 0 } },
    { callId: 'read-approved', reason: 'duplicate call', override: {} },
    { callId: 'malformed-context', reason: 'malformed context',
      override: { context: { ...researcherContext, workspace: 'relative' } } },
    { callId: 'malformed-tool', reason: 'malformed tool',
      override: { key: { source: 'native', owner: 'fixture', name: '' } } },
  ]
  for (const denial of deniedReads) {
    assert.deepEqual(
      session.read({ ...baseRead, callId: denial.callId, ...denial.override }),
      { ok: false, reason: denial.reason },
    )
  }

  session.close()
  session.close()
  assert.deepEqual(session.read({ ...baseRead, callId: 'after-close' }), {
    ok: false,
    reason: 'session closed',
  })
})
