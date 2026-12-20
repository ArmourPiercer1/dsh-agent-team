/* v040-scenarios
[{"group":"control","product":"team","host":"none","backend":"landlock","owner":"E","variant":"claim","evidence":["test:pass"],"tests":[["v040-claim-1","single real temporary execution despite competing admissions and revocation","single real temporary execution despite competing admissions and revocation"]]}]
*/
import { createHash } from 'node:crypto'
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compilePolicy, decide, type Capability, type Context, type PathRule, type Rules,
  type Snapshot, type ToolKey, type ToolPolicy,
} from '@dsh-agent-team/policy'
import { fixture, type Fixture } from '../linux/fixture.ts'
import { newHome } from '../support/home.mjs'
import { openStore } from '../../../packages/storage/src/index.ts'
import {
  createApprovals, type Admission, type ApprovalRequest, type ApprovalService, type ApprovalView,
  type Caller, type CallerAction, type ConsumeInput, type ConsumeResult, type Consumed, type Link,
  type OperationRequest, type Prepared,
} from '../../../packages/runtime/src/application/approval.ts'
import {
  createPermissions, type BoundaryTarget, type CloseTarget, type PermissionRuntime, type PrepareInput,
} from '../../../packages/runtime/src/application/permissions.ts'
import {
  createExecutionResults, type ExecutionActor, type ExecutionResultService, type VerifiedReceipt,
} from '../../../packages/runtime/src/application/execution-result.ts'
import {
  openSession, type Receipt, type Services, type Session, type TemporaryBridge,
} from '../../../packages/execution/src/session.ts'

const TTL = 60_000, TEAM = 'claim-team', SUBJECT = 'claim-permission-subject'
const SESSION = 'claim-worker-session', APPROVER = 'claim-reviewer', OUTSIDER_SESSION = 'claim-outsider-session'
const REQUESTER = 'worker', OUTSIDER = 'outsider'
const KEY: ToolKey = { source: 'native', owner: 'fixture', name: 'bash' }
const ALT_KEY: ToolKey = { ...KEY, name: 'grep' }
const ONCE = "printf 'once\\n' >> out/extra/once.txt; if printf 'escaped\\n' >> out/other/escaped.txt; then exit 9; fi"
const MUTATED = "printf 'mutated\\n' >> out/extra/mutated.txt"
const BOUND = "printf 'bound\\n' >> out/extra/bound.txt"
const CEILINGS: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'deny',
}

type EventRow = Readonly<{ subject: string; sequence: number; id: string; type: string; body: Readonly<Record<string, unknown>> }>
type ClaimAudit = Readonly<{ approval: string | undefined; invocation: string | undefined; events: readonly string[] }>

const eventIds = (events: readonly EventRow[]): readonly string[] => events.map(event => event.id)
const assertAbsent = async (path: string): Promise<void> => { await assert.rejects(access(path), { code: 'ENOENT' }) }
const sameTool = (left: ToolKey, right: ToolKey): boolean =>
  left.source === right.source && left.owner === right.owner && left.name === right.name
const command = (name: string): string => `printf '${name}\\n' >> out/extra/${name}.txt`
const pause = (ms: number): Promise<void> => new Promise(resolve => { setTimeout(resolve, ms) })
const waitForText = async (path: string, expected: string, timeoutMs = 5_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      if (await readFile(path, 'utf8') === expected) return
    } catch (error) {
      if ((error as { code?: unknown }).code !== 'ENOENT') throw error
    }
    await pause(20)
  }
  throw new Error(`timed out waiting for ${path}`)
}
const shellQuote = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`
const contextFor = (fx: Fixture): Context => ({
  subject: {
    product: 'team', host: 'v040-linux', session: SESSION, generation: 1,
    teamRoot: join(fx.workspace, 'team'), role: 'member', member: REQUESTER,
  },
  workspace: fx.workspace, revision: 1,
})
const compile = (fx: Fixture, context: Context): Snapshot => {
  const capability: Capability = {
    key: KEY, service: 'pty', executor: 'terminal', effects: ['read', 'write', 'execute'],
    runtime: { read: fx.bash.read, write: [] },
  }
  const write: PathRule = {
    allow: [join(fx.out, 'allowed')],
    ask: [join(fx.out, 'extra'), join(fx.out, 'other')],
    deny: [join(fx.out, 'blocked')],
    default: 'deny',
  }
  const tool: ToolPolicy = {
    key: KEY,
    hard: [{ source: 'deployment', rules: CEILINGS }],
    template: { read: { allow: [fx.data], deny: [], default: 'deny' }, write, execute: 'allow' },
  }
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities: [capability], tools: [tool] })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}
const makeRuntime = (): Readonly<{ runtime: PermissionRuntime; blockClose(): void; releaseClose(): void }> => {
  let active: number | null = null
  let prepared: number | null = null
  let gate: Promise<void> | null = null
  let release: (() => void) | null = null
  const runtime: PermissionRuntime = {
    active: () => active,
    close: async (_input: CloseTarget) => {
      if (gate !== null) { const wait = gate; gate = null; await wait }
      active = null
      return { status: 'ok' }
    },
    prepare: async (input: PrepareInput) => {
      if (input.subject !== SUBJECT || !Number.isSafeInteger(input.generation) || input.generation < 1) return { status: 'failed', reason: 'bad prepare' }
      prepared = input.generation
      return { status: 'ok' }
    },
    activate: (target: BoundaryTarget) => {
      if (target.subject !== SUBJECT || prepared !== target.generation) return { status: 'failed', reason: 'bad activate' }
      active = target.generation
      return { status: 'ok' }
    },
  }
  return {
    runtime,
    blockClose() { gate = new Promise<void>(resolve => { release = () => resolve() }) },
    releaseClose() { release?.(); release = null },
  }
}

test('single real temporary execution despite competing admissions and revocation', async () => {
  const fx = await fixture('landlock', 'bwrap')
  const home = await newHome('claim-store'), workspace = await newHome('claim-workspace')
  const extra = join(fx.out, 'extra'), other = join(fx.out, 'other')
  await mkdir(join(fx.out, 'allowed'), { mode: 0o700 })
  await mkdir(extra, { mode: 0o700, recursive: true })
  await mkdir(other, { mode: 0o700, recursive: true })
  await mkdir(join(fx.workspace, 'team'), { mode: 0o700, recursive: true })
  const context = contextFor(fx), snapshot = compile(fx, context)
  const store = openStore({ home, workspace, mode: 'initialize' }), instanceId = store.instanceId
  const worker: Link = Object.freeze({ sessionId: SESSION, instanceId, role: 'member', team: TEAM, member: REQUESTER })
  const outsider: Link = Object.freeze({ sessionId: OUTSIDER_SESSION, instanceId, role: 'member', team: TEAM, member: OUTSIDER })
  const reviewer: Link = Object.freeze({ sessionId: APPROVER, instanceId, role: 'leader', team: TEAM, member: 'leader' })
  const kept = new Map<string, ApprovalView>()
  const must = (name: string): ApprovalView => { const value = kept.get(name); assert.ok(value); return value }
  let session: Session | undefined
  let resumed: ReturnType<typeof openStore> | undefined
  let releaseCheckpoint: (() => Promise<void>) | undefined
  let storeClosed = false
  let now = Date.now()
  let allowConsume = true
  const authorize = (caller: Caller, action: CallerAction, requester: string): boolean => {
    if (caller.team !== TEAM || requester !== REQUESTER) return false
    if (action === 'approve' || action === 'deny' || action === 'revoke') return caller.role === 'leader' && caller.sessionId === APPROVER
    if (action === 'consume' && !allowConsume) return false
    return caller.role === 'member' && caller.sessionId === SESSION && caller.member === requester
  }
  const preflight = (caller: Caller, request: OperationRequest): Prepared | null => {
    if (caller.sessionId !== SESSION || caller.role !== 'member' || caller.member !== REQUESTER) return null
    if (!sameTool(request.action, KEY) && !sameTool(request.action, ALT_KEY)) return null
    if (request.target !== extra && request.target !== other) return null
    const keys = Reflect.ownKeys(request.payload)
    if (!keys.every(key => key === 'data' || key === 'cwd') || !keys.includes('data')) return null
    const cwd = request.payload.cwd, data = request.payload.data
    if (cwd !== undefined && (typeof cwd !== 'string' || cwd !== fx.workspace)) return null
    const verdict = decide(snapshot, { context, key: KEY, effects: [{ effect: 'write', target: request.target }] }).verdict
    if (typeof data !== 'string' || data.length === 0 || data.includes('\0') || verdict !== 'ask') return null
    const digest = createHash('sha256').update(data).digest('hex')
    return Object.freeze({ action: request.action, target: request.target, payload: data, digest, summary: 'temporary execution' })
  }
  const durable = (repository: typeof store.repository, approval: ApprovalView) => repository.transaction(tx => ({
    approval: tx.approval(approval.id), invocation: tx.invocation(approval.payload.callId),
    events: eventIds(tx.events(`exec:${approval.payload.callId}`)),
  }))
  try {
    const repo = store.repository
    repo.transaction(tx => { tx.bind(reviewer); tx.create(SUBJECT, { open: true }); tx.bind(worker); tx.bind(outsider) })
    const permissionRuntime = makeRuntime()
    const permissions = createPermissions({ repository: repo, runtime: permissionRuntime.runtime, subject: SUBJECT, team: TEAM, actor: worker })
    const opened = await permissions.recover()
    assert.equal(opened.status, 'applied')
    if (opened.status !== 'applied') throw new Error('expected applied')
    assert.equal(opened.generation, 1)
    const initialAdmission = permissions.admit()
    assert.ok(initialAdmission)
    assert.equal(permissions.isCurrent(initialAdmission), true)
    let approvalSeq = 0
    let callSeq = 0
    const linkFor = (auth: unknown): Link | null => typeof auth === 'string' ? repo.transaction(tx => tx.binding(auth)) : null
    const resolveCaller = (_action: string, auth: unknown): Caller | null => {
      const link = linkFor(auth)
      return link === null ? null : Object.freeze({ ...link, id: link.member })
    }
    const resolveActor = (_action: string, auth: unknown): ExecutionActor | null => {
      const link = linkFor(auth), generation = permissionRuntime.runtime.active()
      return link === null || link.team !== TEAM || generation === null ? null : Object.freeze({ binding: link, subject: SUBJECT, generation, owner: link.member })
    }
    const receipts = new WeakSet<object>()
    const verifyReceipt = (raw: unknown): VerifiedReceipt | null => typeof raw === 'object' && raw !== null && receipts.has(raw) ? raw as VerifiedReceipt : null
    const claims = new Map<string, Readonly<{ data: string; target: string }>>()
    const runs: Promise<Receipt>[] = []
    const processes = new Map<string, { promise: Promise<Receipt>; done: boolean }>()
    const preparingClaims: string[] = [], startedClaims: string[] = []
    const counts = { callbacks: 0, prepares: 0, consumes: 0, starts: 0 }
    const activity = () => [counts.callbacks, counts.prepares, counts.consumes, counts.starts, runs.length] as const
    const claim: { admission?: Admission } = {}
    let execution!: ExecutionResultService
    const delayed: { launch?: () => void } = {}
    let deferCallId: string | null = null
    let crashBeforeLaunch: string | null = null
    const bridge: TemporaryBridge = {
      prepare(request) {
        counts.prepares += 1
        const claim = claims.get(request.callId)
        if (claim === undefined || claim.data !== request.data || request.service !== 'pty' || !sameTool(request.key, KEY)) return undefined
        return {
          grant: { read: [], write: [claim.target] },
          consume: () => {
            counts.consumes += 1
            if (!claims.has(request.callId)) return false
            if (!claims.delete(request.callId)) return false
            const started = execution.launch(SESSION, { callId: request.callId, state: 'started' })
            startedClaims.push(started.status)
            if (started.status !== 'recorded') return false
            counts.starts += 1
            return true
          },
        }
      },
    }
    const services: Services = {
      entries: [{
        key: KEY,
        runtime: {
          namespaceProvider: fx.namespaceProvider, helper: fx.helper, helperSha256: fx.helperSha256,
          program: fx.bash.program, cwd: fx.workspace, executables: [fx.bash.program, fx.bash.loader],
          protectedRoots: [fx.protectedRoot], maxOutputBytes: 1_048_576, output: () => undefined,
        },
      }],
      temporary: bridge,
    }
    const activeSession = openSession(context, snapshot, services)
    session = activeSession
    await activeSession.start()
    execution = createExecutionResults({
      clock: { now: () => now }, repository: repo, team: TEAM, resolve: resolveActor,
      admission: permissions, verifyReceipt, probeWriter: () => 'none', mayRecover: () => false,
    })
    const consumeCallback = (consumed: Consumed): boolean => {
      counts.callbacks += 1
      const callId = consumed.invocation.callId
      const preparing = execution.launch(SESSION, { callId, state: 'preparing' })
      preparingClaims.push(preparing.status)
      if (preparing.status !== 'recorded') return false
      if (crashBeforeLaunch === callId) throw new Error('interrupted before launch')
      claim.admission = consumed.admission
      claims.set(callId, { data: consumed.proof.payload, target: consumed.proof.target })
      const begin = (): void => {
        const run = activeSession.run({
          context, key: KEY, service: 'pty', callId,
          deadline: consumed.approval.payload.deadline, kind: 'temporary', data: consumed.proof.payload,
        })
        runs.push(run)
        const state = { promise: run, done: false }
        processes.set(callId, state)
        void run.then(() => { state.done = true }, () => { state.done = true })
        void run.catch(() => undefined)
      }
      if (deferCallId === callId) { deferCallId = null; delayed.launch = begin } else begin()
      return true
    }
    const makeApprovals = () => createApprovals({
      repository: repo, subject: SUBJECT, team: TEAM, ttlMs: TTL, resolve: resolveCaller,
      authorize, admission: permissions, preflight, consume: consumeCallback,
      clock: { now: () => now },
      ids: { next: kind => kind === 'approval' ? `claim-approval-${++approvalSeq}` : `claim-call-${++callSeq}` },
    })
    const approvals = makeApprovals(), rivalApprovals = makeApprovals()
    const operation = (data: string, action: ToolKey = KEY, target = extra): OperationRequest =>
      Object.freeze({ action, target, payload: Object.freeze({ data }) })
    const request = (data: string, expectedRevision = 1, target = extra): ApprovalRequest => ({ ...operation(data, KEY, target), expectedRevision })
    const consumeArgs = (approval: ApprovalView, data: string, callId = approval.payload.callId, override?: OperationRequest): ConsumeInput =>
      ({ approvalId: approval.id, callId, expectedRevision: 1, operation: override ?? operation(data) })
    const fresh = (data: string, target = extra): ApprovalView => {
      const pending = approvals.request(SESSION, request(data, 1, target))
      assert.ok(pending)
      assert.equal(approvals.approve(APPROVER, pending.id, 1)?.status, 'approved')
      return pending
    }
    const stored = (approval: ApprovalView) => durable(repo, approval)
    const assertRejected = (approval: ApprovalView, auth: unknown, args: ConsumeInput, resultStatus: 'refused' | 'expired', status: string): void => {
      const before = activity()
      assert.equal(approvals.consume(auth, args).status, resultStatus)
      assert.deepEqual(activity(), before)
      const state = stored(approval)
      assert.equal(state.approval?.status, status)
      assert.equal(state.invocation, null)
      assert.deepEqual(state.events, [])
    }
    const primary = approvals.request(SESSION, request(ONCE))
    assert.ok(primary)
    kept.set('primary', primary)
    assert.equal(primary.payload.generation, 1); assert.deepEqual(primary.payload.actor, worker)
    assert.equal(approvals.approve(SESSION, primary.id, 1), null)
    assert.equal(approvals.request(SESSION, request(ONCE, 0)), null)
    assert.equal(approvals.approve(OUTSIDER_SESSION, primary.id, 1), null)
    assert.equal(approvals.approve(APPROVER, primary.id, 0), null)
    assert.equal(approvals.approve(APPROVER, primary.id, 1)?.status, 'approved')
    const auditClaim = (): ClaimAudit => {
      const state = stored(primary)
      return { approval: state.approval?.status, invocation: state.invocation?.outcome, events: state.events }
    }
    let rivalBefore: ClaimAudit | null = null, rivalAfter: ClaimAudit | null = null
    const consumeOnLoop = (service: ApprovalService): Promise<ConsumeResult> =>
      new Promise(resolve => {
        setImmediate(() => resolve(service.consume(SESSION, consumeArgs(primary, ONCE))))
      })
    deferCallId = primary.payload.callId
    const first = consumeOnLoop(approvals)
    const rival = new Promise<ConsumeResult>(resolve => setImmediate(() => {
      rivalBefore = auditClaim()
      const result = rivalApprovals.consume(SESSION, consumeArgs(primary, ONCE))
      rivalAfter = auditClaim()
      resolve(result)
    }))
    const [won, rivalResult] = await Promise.all([first, rival])
    assert.equal(won.status, 'consumed')
    assert.equal(rivalResult.status, 'unknown')
    assert.deepEqual(rivalBefore, {
      approval: 'consumed', invocation: 'pending', events: [`exec:${primary.payload.callId}:preparing`],
    })
    assert.deepEqual(rivalAfter, rivalBefore)
    assert.deepEqual(activity(), [1, 0, 0, 0, 0])
    const beginLaunch = delayed.launch
    assert.ok(beginLaunch)
    await assertAbsent(join(extra, 'once.txt'))
    beginLaunch()
    if (won.status !== 'consumed') throw new Error('expected consumed')
    assert.deepEqual(preparingClaims, ['recorded'])
    assert.deepEqual(startedClaims, ['recorded'])
    assert.deepEqual(activity(), [1, 1, 1, 1, 1])
    assert.equal(approvals.consume(SESSION, consumeArgs(primary, ONCE)).status, 'unknown')
    assert.equal(rivalApprovals.consume(SESSION, consumeArgs(primary, ONCE)).status, 'unknown')
    assert.deepEqual(activity(), [1, 1, 1, 1, 1])
    const run = runs[0]
    assert.ok(run)
    const receipt = await run
    assert.equal(receipt.kind, 'exit'); assert.equal(receipt.code, 0); assert.equal(receipt.truncated, false)
    assert.equal(await readFile(join(extra, 'once.txt'), 'utf8'), 'once\n'); await assertAbsent(join(other, 'escaped.txt'))
    assert.equal(counts.starts, 1)
    const beforeReplay = activity()
    assert.equal(execution.launch(SESSION, { callId: primary.payload.callId, state: 'preparing' }).status, 'replayed')
    assert.equal(execution.launch(SESSION, { callId: primary.payload.callId, state: 'started' }).status, 'replayed')
    assert.deepEqual(activity(), beforeReplay)
    const admissionForClaim = claim.admission
    assert.ok(admissionForClaim)
    const claimReceipt: VerifiedReceipt = Object.freeze({
      binding: worker, subject: SUBJECT, generation: admissionForClaim.generation, owner: worker.member,
      callId: won.invocation.callId, approvalId: won.approval.id,
      outcome: receipt.code === 0 ? 'succeeded' : 'failed',
      result: { kind: receipt.kind, code: receipt.code, truncated: receipt.truncated },
    })
    receipts.add(claimReceipt); assert.equal(execution.recordReceipt(claimReceipt).status, 'recorded')
    assert.equal(execution.recordReceipt(claimReceipt).status, 'replayed')

    const beforeCommand = command('before-launch')
    const before = fresh(beforeCommand); kept.set('beforeLaunch', before)
    crashBeforeLaunch = before.payload.callId
    assert.equal(approvals.consume(SESSION, consumeArgs(before, beforeCommand)).status, 'unknown')
    assert.deepEqual(preparingClaims, ['recorded', 'recorded']); assert.deepEqual(startedClaims, ['recorded'])
    assert.equal(execution.launch(SESSION, { callId: before.payload.callId, state: 'preparing' }).status, 'replayed')
    const crashedBefore = stored(before)
    assert.equal(crashedBefore.approval?.status, 'consumed'); assert.equal(crashedBefore.invocation?.outcome, 'pending')
    assert.equal(crashedBefore.invocation?.result, null)
    assert.deepEqual(crashedBefore.events, [`exec:${before.payload.callId}:preparing`])
    crashBeforeLaunch = null

    const withdrawnCommand = command('withdrawn')
    const withdrawn = approvals.request(SESSION, request(withdrawnCommand))
    assert.ok(withdrawn); kept.set('withdrawn', withdrawn)
    assert.equal(approvals.approve(OUTSIDER_SESSION, withdrawn.id, 1), null); assert.equal(approvals.approve(APPROVER, withdrawn.id, 0), null)
    assert.equal(approvals.withdraw(SESSION, withdrawn.id, 1)?.status, 'revoked')
    assertRejected(withdrawn, SESSION, consumeArgs(withdrawn, withdrawnCommand), 'refused', 'revoked')
    const revokedCommand = command('revoked')
    const revoked = fresh(revokedCommand); kept.set('revoked', revoked)
    assert.equal(approvals.revoke(APPROVER, revoked.id, 1)?.status, 'revoked')
    assertRejected(revoked, SESSION, consumeArgs(revoked, revokedCommand), 'refused', 'revoked')
    const staleCommand = command('stale')
    const stale = fresh(staleCommand); kept.set('stale', stale)
    const bound = fresh(BOUND, other); kept.set('bound', bound)
    const workerCaller = resolveCaller('consume', SESSION); assert.ok(workerCaller)
    assert.ok(preflight(workerCaller, operation(staleCommand, ALT_KEY))); assert.ok(preflight(workerCaller, operation(MUTATED)))
    const invalidCwd: OperationRequest = Object.freeze({ action: KEY, target: extra, payload: Object.freeze({ data: staleCommand, cwd: 'relative/cwd' }) })
    assert.equal(preflight(workerCaller, invalidCwd), null); assert.ok(preflight(workerCaller, operation(BOUND, KEY, extra)))
    assertRejected(stale, OUTSIDER_SESSION, consumeArgs(stale, staleCommand), 'refused', 'approved')
    assertRejected(stale, SESSION, { ...consumeArgs(stale, staleCommand), expectedRevision: 2 }, 'refused', 'approved')
    assertRejected(stale, SESSION, consumeArgs(stale, staleCommand, stale.payload.callId, operation(staleCommand, ALT_KEY)), 'refused', 'approved')
    assertRejected(stale, SESSION, consumeArgs(stale, staleCommand, `${stale.payload.callId}-other`), 'refused', 'approved')
    assertRejected(stale, SESSION, consumeArgs(stale, MUTATED), 'refused', 'approved')
    assertRejected(bound, SESSION, consumeArgs(bound, BOUND, bound.payload.callId, operation(BOUND, KEY, extra)), 'refused', 'approved')
    const wrongTarget = operation(staleCommand, KEY, join(fx.out, 'allowed', 'wrong.txt'))
    assertRejected(stale, SESSION, consumeArgs(stale, staleCommand, stale.payload.callId, wrongTarget), 'refused', 'approved')
    assertRejected(stale, SESSION, consumeArgs(stale, staleCommand, stale.payload.callId, invalidCwd), 'refused', 'approved')
    allowConsume = false
    try { assertRejected(stale, SESSION, consumeArgs(stale, staleCommand), 'refused', 'approved') } finally { allowConsume = true }

    const expiredCommand = command('expired')
    const expired = fresh(expiredCommand); kept.set('expired', expired)
    now += TTL + 1
    assertRejected(expired, SESSION, consumeArgs(expired, expiredCommand), 'expired', 'expired')
    const genCommand = command('generation'), pendingCommand = command('pending')
    const genApproved = fresh(genCommand); kept.set('generation', genApproved)
    const genPending = approvals.request(SESSION, request(pendingCommand))
    assert.ok(genPending); kept.set('generationPending', genPending)
    assert.equal(genApproved.payload.generation, 1); assert.equal(genPending.payload.generation, 1)

    const checkpointPath = join(fx.data, '.claim-release')
    await assertAbsent(checkpointPath)
    await writeFile(checkpointPath, 'wait\n', { mode: 0o600, flag: 'wx' })
    releaseCheckpoint = async () => { await writeFile(checkpointPath, 'release\n', { mode: 0o600 }) }
    // No external programs are allowed here. An acknowledgement after the
    // release proves the writer really remained alive throughout recovery.
    const afterCommand = `${command('after-effect')}; end=$((SECONDS+8)); until IFS= read -r line < ${shellQuote(checkpointPath)} && [[ $line == release ]]; do ((SECONDS < end)) || exit 73; for ((i=0; i<2000; i++)); do :; done; done; printf 'writer-resumed\\n'`
    const after = fresh(afterCommand); kept.set('afterEffect', after)
    assert.equal(approvals.consume(SESSION, consumeArgs(after, afterCommand)).status, 'consumed')
    const afterProcess = processes.get(after.payload.callId)
    assert.ok(afterProcess)
    const afterRun = afterProcess.promise
    const afterEffectPath = join(extra, 'after-effect.txt')
    let observedAfterEffect = false
    await waitForText(afterEffectPath, 'after-effect\n')
    observedAfterEffect = true
    assert.equal(afterProcess.done, false)
    assert.equal(counts.starts, 2)
    assert.equal(runs.length, 2)
    assert.deepEqual((await readdir(extra)).sort(), ['after-effect.txt', 'once.txt'])
    assert.equal(afterProcess.done, false)

    store.close(); storeClosed = true
    const liveStore = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })
    resumed = liveStore
    assert.equal(liveStore.instanceId, instanceId)
    const liveRepo = liveStore.repository
    const recoveredRuntime = makeRuntime()
    const recoveredPermissions = createPermissions({
      repository: liveRepo, runtime: recoveredRuntime.runtime, subject: SUBJECT, team: TEAM, actor: worker,
    })
    const restored = await recoveredPermissions.recover()
    assert.equal(restored.status, 'applied')
    if (restored.status !== 'applied') throw new Error('expected applied')
    assert.equal(restored.generation, 2)
    assert.equal(afterProcess.done, false)

    const beforeCall = before.payload.callId, afterCall = after.payload.callId
    const pendingBefore = durable(liveRepo, before), pendingAfter = durable(liveRepo, after)
    assert.equal(pendingBefore.approval?.status, 'consumed')
    assert.equal(pendingBefore.invocation?.outcome, 'pending')
    assert.equal(pendingBefore.invocation?.result, null)
    assert.deepEqual(pendingBefore.events, [`exec:${beforeCall}:preparing`])
    assert.equal(pendingAfter.approval?.status, 'consumed')
    assert.equal(pendingAfter.invocation?.outcome, 'pending')
    assert.equal(pendingAfter.invocation?.result, null)
    assert.deepEqual(pendingAfter.events, [`exec:${afterCall}:preparing`, `exec:${afterCall}:started`])

    type Probe = 'live' | 'unknown' | 'none'
    const probes: string[] = []
    const probeStates: Probe[] = []
    const recoveries = createExecutionResults({
      clock: { now: () => now }, repository: liveRepo, team: TEAM,
      resolve: (_action, auth) => {
        const link = typeof auth === 'string' ? liveRepo.transaction(tx => tx.binding(auth)) : null
        const generation = recoveredRuntime.runtime.active()
        return link === null || link.team !== TEAM || generation === null ? null
          : Object.freeze({ binding: link, subject: SUBJECT, generation, owner: link.member })
      },
      admission: recoveredPermissions, verifyReceipt: () => null,
      probeWriter: input => {
        const processState = processes.get(input.callId)
        let verdict: Probe = 'unknown'
        if (processState === undefined) {
          verdict = 'none'
        } else if (input.callId === afterCall && observedAfterEffect) {
          verdict = processState.done ? 'none' : 'live'
        }
        probes.push(input.callId)
        probeStates.push(verdict)
        return verdict
      },
      mayRecover: (previous, current) => previous.generation < current.generation
        && previous.subject === current.subject && previous.binding.sessionId === current.binding.sessionId,
    })

    const beforeRecovery = recoveries.recoverCold(SESSION, beforeCall)
    assert.equal(beforeRecovery.status, 'settled')
    if (beforeRecovery.status !== 'settled') throw new Error('expected settled')
    assert.equal(beforeRecovery.invocation.outcome, 'unknown')
    assert.equal(beforeRecovery.invocation.result, null)
    const settledBefore = durable(liveRepo, before)
    assert.equal(settledBefore.approval?.status, 'consumed')
    assert.equal(settledBefore.invocation?.outcome, 'unknown')
    assert.equal(settledBefore.invocation?.result, null)
    assert.deepEqual(settledBefore.events, [`exec:${beforeCall}:preparing`, `exec:${beforeCall}:recovery`])
    await assertAbsent(join(extra, 'before-launch.txt'))
    assert.equal(await readFile(afterEffectPath, 'utf8'), 'after-effect\n')
    assert.deepEqual(probes, [beforeCall])
    assert.deepEqual(probeStates, ['none'])

    const fencedAfterEvents = [`exec:${afterCall}:preparing`, `exec:${afterCall}:started`, `exec:${afterCall}:recovery`]
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const unresolved = recoveries.recoverCold(SESSION, afterCall)
      assert.equal(unresolved.status, 'unknown')
      const state = durable(liveRepo, after)
      assert.equal(state.approval?.status, 'consumed')
      assert.equal(state.invocation?.outcome, 'pending')
      assert.equal(state.invocation?.result, null)
      assert.deepEqual(state.events, fencedAfterEvents)
      assert.equal(afterProcess.done, false)
      assert.equal(counts.starts, 2)
      assert.equal(runs.length, 2)
      assert.equal(await readFile(afterEffectPath, 'utf8'), 'after-effect\n')
      assert.deepEqual((await readdir(extra)).sort(), ['after-effect.txt', 'once.txt'])
      assert.equal(afterProcess.done, false)
    }
    assert.deepEqual(probes, [beforeCall, afterCall, afterCall])
    assert.deepEqual(probeStates, ['none', 'live', 'live'])

    const release = releaseCheckpoint
    assert.ok(release)
    await release()
    releaseCheckpoint = undefined
    const droppedReceipt = await afterRun
    assert.equal(afterProcess.done, true)
    assert.equal(droppedReceipt.kind, 'exit'); assert.equal(droppedReceipt.code, 0)
    assert.equal(droppedReceipt.output, 'writer-resumed\n')
    const afterExitBeforeRecovery = durable(liveRepo, after)
    assert.equal(afterExitBeforeRecovery.approval?.status, 'consumed')
    assert.equal(afterExitBeforeRecovery.invocation?.outcome, 'pending')
    assert.equal(afterExitBeforeRecovery.invocation?.result, null)
    assert.deepEqual(afterExitBeforeRecovery.events, fencedAfterEvents)
    assert.equal(await readFile(afterEffectPath, 'utf8'), 'after-effect\n')
    assert.deepEqual((await readdir(extra)).sort(), ['after-effect.txt', 'once.txt'])
    assert.equal(counts.starts, 2)
    assert.equal(runs.length, 2)

    const afterRecovery = recoveries.recoverCold(SESSION, afterCall)
    assert.equal(afterRecovery.status, 'settled')
    if (afterRecovery.status !== 'settled') throw new Error('expected settled')
    assert.equal(afterRecovery.invocation.outcome, 'unknown')
    assert.equal(afterRecovery.invocation.result, null)
    const settledAfter = durable(liveRepo, after)
    assert.equal(settledAfter.approval?.status, 'consumed')
    assert.equal(settledAfter.invocation?.outcome, 'unknown')
    assert.equal(settledAfter.invocation?.result, null)
    assert.deepEqual(settledAfter.events, fencedAfterEvents)
    assert.deepEqual(probes, [beforeCall, afterCall, afterCall, afterCall])
    assert.deepEqual(probeStates, ['none', 'live', 'live', 'none'])

    const repeatedBefore = recoveries.recoverCold(SESSION, beforeCall), repeatedAfter = recoveries.recoverCold(SESSION, afterCall)
    if (repeatedBefore.status !== 'settled' || repeatedAfter.status !== 'settled') throw new Error('expected settled')
    assert.equal(repeatedBefore.invocation.outcome, 'unknown'); assert.equal(repeatedAfter.invocation.outcome, 'unknown')
    assert.deepEqual(probes, [beforeCall, afterCall, afterCall, afterCall])
    assert.deepEqual(probeStates, ['none', 'live', 'live', 'none'])
    assert.equal(recoveries.launch(SESSION, { callId: beforeCall, state: 'preparing' }).status, 'conflict')
    assert.equal(recoveries.launch(SESSION, { callId: afterCall, state: 'preparing' }).status, 'conflict')

    assert.equal(await activeSession.close(), 'stopped')
    session = undefined

    {
      const repo = liveStore.repository
      const permissionRuntime = recoveredRuntime
      const permissions = recoveredPermissions
      const before = must('beforeLaunch'), after = must('afterEffect')
      const beforeCall = before.payload.callId, afterCall = after.payload.callId
      let replayCallbacks = 0, phaseSeq = 0
      const approvals = createApprovals({
        repository: repo, subject: SUBJECT, team: TEAM, ttlMs: TTL,
        resolve: (_action, auth) => {
          const link = typeof auth === 'string' ? repo.transaction(tx => tx.binding(auth)) : null
          return link === null ? null : Object.freeze({ ...link, id: link.member })
        },
        authorize, admission: permissions, preflight,
        consume: () => { replayCallbacks += 1; return false },
        clock: { now: () => now },
        ids: { next: kind => `claim-resume-${kind}-${++phaseSeq}` },
      })
      const consumeStored = (approval: ApprovalView): ConsumeInput => ({
        approvalId: approval.id, callId: approval.payload.callId, expectedRevision: 1,
        operation: { action: approval.payload.action, target: approval.payload.target, payload: { data: approval.payload.payload } },
      })
      assert.equal(approvals.consume(SESSION, consumeStored(before)).status, 'unknown')
      assert.equal(approvals.consume(SESSION, consumeStored(after)).status, 'unknown')
      assert.equal(replayCallbacks, 0)
      assert.deepEqual(durable(repo, before), settledBefore); assert.deepEqual(durable(repo, after), settledAfter)
      await assertAbsent(join(extra, 'before-launch.txt'))
      assert.equal(await readFile(join(extra, 'after-effect.txt'), 'utf8'), 'after-effect\n')
      const genApproved = must('generation'), genPending = must('generationPending')
      assert.equal(approvals.approve(APPROVER, genPending.id, 1), null)
      assert.equal(approvals.consume(SESSION, consumeStored(genApproved)).status, 'refused')
      const staleState = durable(repo, genApproved)
      assert.equal(staleState.approval?.status, 'approved'); assert.equal(staleState.invocation, null); assert.deepEqual(staleState.events, [])
      const barrierCommand = command('barrier')
      const requestedBarrier = approvals.request(SESSION, { action: KEY, target: extra, payload: { data: barrierCommand }, expectedRevision: 1 })
      assert.ok(requestedBarrier)
      const barrier = requestedBarrier; kept.set('barrier', barrier)
      assert.equal(approvals.approve(APPROVER, barrier.id, 1)?.status, 'approved')
      assert.equal(barrier.payload.generation, 2)
      const row = repo.transaction(tx => tx.get(SUBJECT)); assert.ok(row)
      const admissionBeforeRevocation = permissions.admit(); assert.ok(admissionBeforeRevocation)
      assert.equal(permissions.isCurrent(admissionBeforeRevocation), true)
      const assertBarrierUntouched = (): void => {
        const state = durable(repo, barrier)
        assert.equal(state.approval?.status, 'approved'); assert.equal(state.invocation, null); assert.deepEqual(state.events, [])
      }
      permissionRuntime.blockClose()
      const revoking = permissions.replace({ expectedRevision: row.revision, value: { ...row.value, open: false }, intent: { reason: 'barrier' } })
      assert.notEqual(repo.transaction(tx => tx.get(SUBJECT)?.pending), null)
      assert.equal(permissions.admit(), null); assert.equal(permissions.isCurrent(admissionBeforeRevocation), false)
      assert.equal(approvals.consume(SESSION, consumeStored(barrier)).status, 'refused'); assertBarrierUntouched()
      permissionRuntime.releaseClose()
      const revokedGate = await revoking
      assert.equal(revokedGate.status, 'paused')
      if (revokedGate.status !== 'paused') throw new Error('expected paused')
      assert.equal(revokedGate.unknown, false)
      assert.equal(approvals.consume(SESSION, consumeStored(barrier)).status, 'refused'); assertBarrierUntouched()
      assert.equal(replayCallbacks, 0)
      assert.deepEqual(probes, [beforeCall, afterCall, afterCall, afterCall])
      assert.deepEqual(probeStates, ['none', 'live', 'live', 'none'])
      assert.equal(counts.starts, 2)
      assert.equal(runs.length, 2)
    }
  } finally {
    if (releaseCheckpoint !== undefined) {
      const release = releaseCheckpoint
      releaseCheckpoint = undefined
      await release().catch(() => undefined)
    }
    if (session !== undefined) await session.close().catch(() => undefined)
    if (!storeClosed) store.close()
    resumed?.close()
  }

  const reopened = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })
  try {
    assert.equal(reopened.instanceId, instanceId)
    const stateOf = (approval: ApprovalView) => reopened.repository.transaction(tx => ({
      status: tx.approval(approval.id)?.status, invocation: tx.invocation(approval.payload.callId),
      events: eventIds(tx.events(`exec:${approval.payload.callId}`)),
    }))
    const primary = must('primary'), settled = stateOf(primary)
    assert.equal(settled.status, 'consumed'); assert.equal(settled.invocation?.outcome, 'succeeded')
    assert.deepEqual(settled.invocation?.result, { kind: 'exit', code: 0, truncated: false })
    assert.deepEqual(settled.events, [`exec:${primary.payload.callId}:preparing`, `exec:${primary.payload.callId}:started`])
    const refusedCases: readonly (readonly [string, string])[] = [
      ['withdrawn', 'revoked'], ['revoked', 'revoked'], ['stale', 'approved'], ['bound', 'approved'],
      ['expired', 'expired'], ['generation', 'approved'], ['generationPending', 'pending'], ['barrier', 'approved'],
    ]
    for (const [name, status] of refusedCases) {
      const state = stateOf(must(name))
      assert.equal(state.status, status); assert.equal(state.invocation, null); assert.deepEqual(state.events, [])
    }
    const stale = must('stale')
    assert.equal(reopened.repository.transaction(tx => tx.invocation(`${stale.payload.callId}-other`)), null)
    assert.equal(reopened.repository.transaction(tx => tx.events(`exec:${stale.payload.callId}-other`)).length, 0)
    const crashBeforeFinal = must('beforeLaunch'), crashAfterFinal = must('afterEffect')
    assert.equal(reopened.repository.transaction(tx => tx.invocation(crashBeforeFinal.payload.callId)?.outcome), 'unknown')
    assert.equal(reopened.repository.transaction(tx => tx.invocation(crashAfterFinal.payload.callId)?.outcome), 'unknown')
    assert.equal(reopened.repository.transaction(tx => tx.invocation(crashAfterFinal.payload.callId)?.result), null)
    const archived = reopened.repository.transaction(tx => tx.get(SUBJECT)); assert.ok(archived)
    assert.equal(archived.revision, 2); assert.equal(archived.appliedRevision, 2); assert.equal(archived.pending, null)
    assert.equal(archived.value.open, false)
    assert.deepEqual((await readdir(extra)).sort(), ['after-effect.txt', 'once.txt'])
    const forbidden = [
      join(extra, 'withdrawn.txt'), join(extra, 'revoked.txt'), join(extra, 'stale.txt'), join(extra, 'mutated.txt'),
      join(extra, 'bound.txt'), join(other, 'bound.txt'), join(extra, 'expired.txt'), join(extra, 'generation.txt'),
      join(extra, 'pending.txt'), join(extra, 'barrier.txt'), join(other, 'escaped.txt'), join(extra, 'before-launch.txt'),
    ]
    for (const path of forbidden) await assertAbsent(path)
    assert.equal(await readFile(join(extra, 'once.txt'), 'utf8'), 'once\n')
    assert.equal(await readFile(join(extra, 'after-effect.txt'), 'utf8'), 'after-effect\n')
  } finally {
    reopened.close()
  }
})
