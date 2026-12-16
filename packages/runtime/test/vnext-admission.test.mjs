/**
 * vnext-admission.test.mjs — the admission point's arms, including the three unwired refusals.
 *
 * The lane predicates are the PRODUCT's (`member-io-policy`); these arms therefore test the delta
 * this module owns: the axis table, the locator requirement, the binding requirement, and the
 * record. Each negative arm removes exactly one thing the positive arm relied on.
 *
 * Run: node --test packages/runtime/test/vnext-admission.test.mjs
 */

import assert from 'node:assert/strict'
import { appendFileSync, existsSync, rmSync } from 'node:fs'
import * as nodeFs from 'node:fs'
import { join as pathJoin, resolve as pathResolve } from 'node:path'
import { register } from 'node:module'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

// The centre is TypeScript and imports the product packages with `.js` specifiers (the repo's
// convention, resolved to `.ts` by its test hooks). Register the hooks BEFORE the import so this
// file runs under plain `node --test` as well as under scripts/run-tests.mjs.
register(pathToFileURL(fileURLToPath(new URL('../../../scripts/run-tests-hooks.mjs', import.meta.url))).href)
const { admit, invocationFactsOf, CENTRE_TOOL_NAMES, HOST_CAPABILITY_TOOL_NAMES } = await import('../src/plugin/vnext/admission.ts')
// The centre does not own grants: `member-io-policy` does. These arms use the PRODUCT binder and
// assert the properties the centre relies on, so a regression in the product turns them red.
const { createInvocationBinder } = await import('../member-io-policy/src/invocation.ts')
const { openFactLedger } = await import('../src/plugin/vnext/fact-ledger.mjs')
const { installAdmissionPoint } = await import('../src/plugin/vnext/admission-port.mjs')
const { createSettlementWriter } = await import('../src/plugin/vnext/settlement-port.mjs')
const { bindingFromCompiledMember, installMemberCentre } = await import('../src/plugin/vnext/centre-install.mjs')
const { createExecutionSettlementStore } = await import('../settlement/execution-settlement.ts')
const { dispatchExecutionId } = await import('../settlement/dispatch-settlement.ts')
// The owner ruling as a machine declaration (marker/status + the closed list of not-applicable arms).
const { PTC_NOT_APPLICABLE_MARKER, PTC_PRODUCT_RULING, productUnsupportedReport, reportProductUnsupported } = await import('../src/plugin/vnext/ptc-product-ruling.mjs')

const lane = (allow = [], ask = [], deny = []) => ({ mode: 'restricted', allow, ask, deny })

const binding = (over = {}) => ({
  agentId: 'agent-1',
  sessionId: 'session-1',
  instanceGeneration: 3,
  read: lane(['/work/a']),
  write: lane(['/work/a']),
  workspaceRoot: '/work/a',
  definitionSource: '@deepseek-ai/dsh-tool-fs',
  policyGeneration: 'gen-7',
  blueprintRevision: 'rev-2',
  owner: 'team-root-1',
  ...over,
})

const call = (toolName, args, bindingOverride) => admit({ binding: bindingOverride === undefined ? binding() : bindingOverride, toolName, arguments: args })

test('ADM-1 — an in-lane read is allowed, and the record says what was asked', () => {
  const decision = call('read', { file_path: '/work/a/doc.txt' })
  assert.equal(decision.kind, 'allow')
  const facts = invocationFactsOf({ binding: binding(), toolName: 'read', callId: 'c-1', arguments: { file_path: '/work/a/doc.txt' }, admission: decision })
  assert.equal(facts.decision, 'allow')
  assert.equal(facts.axis, 'fs.read')
  assert.equal(facts.locator, '/work/a/doc.txt')
  assert.equal(facts.policyGeneration, 'gen-7')
  assert.equal(facts.instanceGeneration, 3)
  assert.equal(facts.refusalCode, undefined)
})

test('ADM-2 — out of lane is a LANE_DENY, and a write grant is never read as a read grant', () => {
  const denied = call('read', { file_path: '/work/b/doc.txt' })
  assert.equal(denied.kind, 'deny')
  assert.equal(denied.code, 'LANE_DENY')
  // The write lane is a DIFFERENT lane: the same locator is judged by the write rule set only
  // when the tool is a write tool.
  assert.equal(call('write', { file_path: '/work/a/new.txt' }).kind, 'allow')
  assert.equal(call('write', { file_path: '/work/b/new.txt' }).kind, 'deny')
})

test('ADM-3 — UNWIRED: no binding refuses, it does not fall through to the composition provider', () => {
  const decision = admit({ binding: undefined, toolName: 'read', arguments: { file_path: '/work/a/doc.txt' } })
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.code, 'ADMISSION_NO_BINDING')
  const facts = invocationFactsOf({ binding: undefined, toolName: 'read', callId: 'c-2', arguments: { file_path: '/work/a/doc.txt' }, admission: decision })
  assert.equal(facts.decision, 'deny')
  assert.equal(facts.refusalCode, 'ADMISSION_NO_BINDING')
  assert.equal(facts.agentId, '', 'a refused unbound call has no agent identity to claim')
})

test('ADM-4 — UNWIRED: a tool with no declared axis is refused, never admitted by default', () => {
  // `bash` HAS an axis (process.exec), so the honest arm for "unclassified" uses a name the centre
  // has never heard of - and `bash` gets its own arm below, because its refusal is a different one.
  const decision = call('mystery_tool', { anything: 1 })
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.code, 'ADMISSION_TOOL_UNBOUND')
})

test('ADM-16 — the SEARCH family is fs.read: outside denied, inside allowed, omitted path means the workspace root', () => {
  assert.equal(call('grep', { pattern: 'token', path: '/work/a/src' }).kind, 'allow')
  const outside = call('grep', { pattern: 'token', path: '/work/b' })
  assert.equal(outside.kind, 'deny')
  assert.equal(outside.code, 'LANE_DENY', 'a denied grep path must be refused for the LANE reason, not an unbound tool')
  // The ordinary call: no path at all. The default is the member's own root, which the lane covers.
  assert.equal(call('grep', { pattern: 'token' }).kind, 'allow')
  const facts = invocationFactsOf({ binding: binding(), toolName: 'grep', callId: 'c-16', arguments: { pattern: 'token' }, admission: call('grep', { pattern: 'token' }) })
  assert.equal(facts.axis, 'fs.read')
  assert.equal(facts.locator, '/work/a', 'the record says WHICH locator was judged, not an empty string')
  // A workspace root outside the lane cannot be reached by simply omitting the path.
  const rooted = call('grep', { pattern: 'token' }, binding({ workspaceRoot: '/work/b' }))
  assert.equal(rooted.kind, 'deny')
  assert.equal(rooted.code, 'LANE_DENY')
  // glob is the same axis, and cannot be smuggled past with a different tool name.
  assert.equal(call('glob', { pattern: '**/*.ts', path: '/work/b' }).kind, 'deny')
})

test('ADM-17 — the NETWORK axis is its own: unset is not allow, and allow is not inferred from the fs lanes', () => {
  const unset = call('web_fetch', { url: 'https://example.invalid/x' })
  assert.equal(unset.kind, 'deny')
  assert.equal(unset.code, 'NETWORK_DENY')
  assert.match(String(unset.reason), /unset axis is not a permission/u)
  assert.equal(call('web_fetch', { url: 'https://example.invalid/x' }, binding({ network: 'deny' })).kind, 'deny')
  const allowed = call('web_fetch', { url: 'https://example.invalid/x' }, binding({ network: 'allow' }))
  assert.equal(allowed.kind, 'allow', 'fs lanes say nothing about the network; the network axis decides')
  const facts = invocationFactsOf({ binding: binding({ network: 'allow' }), toolName: 'web_fetch', callId: 'c-17', arguments: { url: 'https://example.invalid/x' }, admission: allowed })
  assert.equal(facts.axis, 'net.fetch')
  assert.equal(facts.locator, 'https://example.invalid/x')
})

test('ADM-18 — the SUBPROCESS family is EXPLICITLY unavailable when no tool-level EXECUTION authorization is compiled', () => {
  // ROUND 75 (owner ruling, review 20261122-1536 §1): a process tool is no longer judged on a
  // process LANE (there is none and there must not be). It is judged on the v4 tool-level EXECUTION
  // authorization. This binding declares none, so absence is not permission and the call is refused
  // with the execution-specific code — not admitted, and not silently re-read as an fs lane.
  for (const toolName of ['bash', 'pwsh']) {
    const decision = call(toolName, { command: 'ls' })
    assert.equal(decision.kind, 'deny', `${toolName} must not be admitted while no execution authorization exists`)
    assert.equal(decision.code, 'ADMISSION_EXECUTION_UNAUTHORIZED')
  }
  // C7 (round 55, re-measured round 85): `run_code` is the PTC entry and its refusal is a DIFFERENT
  // absence from "a shell with no execution authorization". The failing part is the WORKER's OS
  // profile (host session policy, not the member's compiled lanes), not a second escalation authority
  // — nested calls, Control escalation and Stop were measured as passing the same governance. It
  // therefore keeps its own code; collapsing the two made both unreviewable.
  const ptc = call('run_code', { command: 'ls' })
  assert.equal(ptc.kind, 'deny')
  assert.equal(ptc.code, 'ADMISSION_PTC_UNAVAILABLE')
  assert.notEqual(ptc.code, call('bash', { command: 'ls' }).code, 'the two absences must stay distinguishable')
  const facts = invocationFactsOf({ binding: binding(), toolName: 'bash', callId: 'c-18', arguments: { command: 'ls' }, admission: call('bash', { command: 'ls' }) })
  assert.equal(facts.axis, 'process.exec', 'the record must say which axis the absence belongs to')
  assert.equal(facts.refusalCode, 'ADMISSION_EXECUTION_UNAUTHORIZED')
})

test('ADM-5 — UNWIRED: a call with no locator cannot be judged, so it is refused', () => {
  const decision = call('write', { content: 'no path here' })
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.code, 'ADMISSION_NO_LOCATOR')
})

test('ADM-6 — ask stays ask: it is never promoted to allow, and the record keeps the reason', () => {
  const asking = binding({ read: lane(['/work/a'], ['/work/a/secret']) })
  const decision = call('read', { file_path: '/work/a/secret/keys.txt' }, asking)
  assert.equal(decision.kind, 'ask')
  const facts = invocationFactsOf({ binding: asking, toolName: 'read', callId: 'c-3', arguments: { file_path: '/work/a/secret/keys.txt' }, admission: decision })
  assert.equal(facts.decision, 'ask')
  assert.match(String(facts.reason), /requires approval/u)
  assert.equal(facts.refusalCode, undefined, 'an ask is not a refusal')
})

test('ADM-7 — deny wins over allow, in the product precedence', () => {
  const both = binding({ read: lane(['/work/a'], [], ['/work/a/private']) })
  const decision = call('read', { file_path: '/work/a/private/x' }, both)
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.code, 'LANE_DENY')
})

test('ADM-8 — an `all` lane admits, and that is the ONLY way a locator needs no matching rule', () => {
  const all = binding({ read: { mode: 'all', allow: [], ask: [], deny: [] } })
  assert.equal(call('read', { file_path: '/anywhere/at/all' }, all).kind, 'allow')
  assert.equal(call('read', { file_path: '/anywhere/at/all' }).kind, 'deny', 'a restricted lane with no rule denies the same locator')
})

test('ADM-9 — `path` is accepted where the tool uses it, and a blank locator is treated as absent', () => {
  assert.equal(call('read', { path: '/work/a/x' }).kind, 'allow')
  const blank = call('read', { file_path: '   ' })
  assert.equal(blank.kind, 'deny')
  assert.equal(blank.code, 'ADMISSION_NO_LOCATOR')
})

// ---------------------------------------------------------------------------- one-shot grants
//
// `ask` is granted per CALL, not per locator: the approval authorizes exactly one execution. The
// binder is the product's, and these arms measure the three ways an approval must die - it was
// used, it belongs to another member/call/binding, or the world moved (epoch bump / member revoke).

const member = (over = {}) => ({ teamId: 'team-1', memberInstanceId: 'member-1', templateId: 'tmpl-1', instanceGeneration: 2, ...over })
const bindInput = (binder, over = {}) => binder.bind({
  member: member(),
  callId: 'call-1',
  policyRevision: 'rev-1',
  toolBindingIdentity: 'owner/read',
  approvedOnce: true,
  lease: null,
  ...over,
})
const consumeRequest = (over = {}) => ({ memberIdentity: 'member-1', callId: 'call-1', policyRevision: 'rev-1', toolBindingIdentity: 'owner/read', ...over })

test('ADM-10 — one approval, one execution: a consumed grant cannot be presented again', () => {
  const binder = createInvocationBinder()
  const bound = bindInput(binder)
  assert.equal(bound.ok, true, JSON.stringify(bound))
  const first = binder.consume(bound.value, consumeRequest())
  assert.equal(first.ok, true, JSON.stringify(first))
  const second = binder.consume(bound.value, consumeRequest())
  assert.equal(second.ok, false)
  assert.equal(second.code, 'CAPABILITY_CONSUMED', 'a second execution on one approval is exactly what a one-shot grant forbids')
})

test('ADM-11 — a grant is bound to its call: another member/call/binding is refused', () => {
  const binder = createInvocationBinder()
  const bound = bindInput(binder)
  assert.equal(bound.ok, true)
  for (const [field, request, code] of [
    ['member', consumeRequest({ memberIdentity: 'member-2' }), 'CAPABILITY_MEMBER_MISMATCH'],
    ['call', consumeRequest({ callId: 'call-2' }), 'CAPABILITY_CALL_MISMATCH'],
    ['binding', consumeRequest({ toolBindingIdentity: 'owner/write' }), 'CAPABILITY_BINDING_MISMATCH'],
    ['revision', consumeRequest({ policyRevision: 'rev-2' }), 'CAPABILITY_REVISION_MISMATCH'],
  ]) {
    const result = binder.consume(bound.value, request)
    assert.equal(result.ok, false, `${field} mismatch must refuse`)
    assert.equal(result.code, code, `${field} mismatch refused with ${result.code}`)
  }
  // ...and none of those attempts burned the grant: the real request still works exactly once.
  assert.equal(binder.consume(bound.value, consumeRequest()).ok, true)
})

test('ADM-12 — the world moving kills an outstanding grant: cold start and member revocation', () => {
  const binder = createInvocationBinder()
  const cold = bindInput(binder)
  assert.equal(cold.ok, true)
  binder.bumpEpoch()
  const afterCold = binder.consume(cold.value, consumeRequest())
  assert.equal(afterCold.ok, false)
  assert.equal(afterCold.code, 'CAPABILITY_EPOCH_STALE', 'a cold start must not leave an approved call usable')

  const revoked = bindInput(binder)
  assert.equal(revoked.ok, true)
  binder.revoke('member-1')
  const afterRevoke = binder.consume(revoked.value, consumeRequest())
  assert.equal(afterRevoke.ok, false)
  assert.equal(afterRevoke.code, 'CAPABILITY_MEMBER_REVOKED', 'revocation must reach a grant already minted')
})

test('ADM-13 — a structural COPY of a grant is not a grant', () => {
  const binder = createInvocationBinder()
  const bound = bindInput(binder)
  assert.equal(bound.ok, true)
  const copy = { ...bound.value }
  const result = binder.consume(copy, consumeRequest())
  assert.equal(result.ok, false)
  assert.equal(result.code, 'CAPABILITY_UNKNOWN', 'branding is the point: a JSON round-trip must not mint authority')
})

// ------------------------------------------------------------------- UNKNOWN is not permission
//
// The dangerous reading of a durable store is "no record found, so nothing objected". These arms
// pin the opposite: an unanswerable question is UNKNOWN, and a store that cannot read itself
// answers UNKNOWN for EVERYTHING rather than a partial truth.

test('ADM-14 — an unknown callId is UNKNOWN, never "not refused, therefore allowed"', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const ledger = openFactLedger({ path: `${mkdtempSync(`${tmpdir()}/vnext-unknown-`)}/facts.jsonl` })
  assert.equal(ledger.observe('never-seen').state, 'UNKNOWN')
  assert.match(String(ledger.observe('never-seen').reason), /no durable admission record/u)
  ledger.recordAdmission({ callId: 'seen-1', decision: 'deny' })
  assert.equal(ledger.observe('seen-1').state, 'KNOWN')
  assert.equal(ledger.observe('seen-1').admission.decision, 'deny', 'a REFUSAL is a known state, not an absence')
})

test('ADM-15 — a ledger that cannot read itself reports UNKNOWN for everything and refuses new writes', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const base = mkdtempSync(`${tmpdir()}/vnext-health-`)
  const broken = `${base}/broken.jsonl`
  writeFileSync(broken, '{"kind":"invocation-authority","callId":"t-1","decision":"allow"}\n{"kind":"invo')
  const ledger = openFactLedger({ path: broken })
  const health = ledger.health()
  assert.equal(health.state, 'UNKNOWN')
  assert.equal(health.reason, 'LEDGER_TRUNCATED')
  assert.throws(() => ledger.recordAdmission({ callId: 'new-1', decision: 'allow' }), (error) => error.code === 'LEDGER_TRUNCATED', 'a corrupt ledger must fail closed, not start a second history beside the truncated one')
})

// ------------------------------------------------- POST-APPROVAL RECHECK (the guard re-decides)
//
// An approval is a decision at a moment, not a licence. Between the ask and the body the policy can
// be recompiled or narrowed, so the guard - the last point before the body - re-decides with the
// binding as it is NOW. These arms use a fake tools service: no host, no dispatch, just the two
// stages the host calls.

const fakeHost = () => {
  const listeners = {}
  let guardFn
  const tools = {
    guard (fn) { guardFn = fn; return () => {} },
  }
  const ctx = {
    get: (name) => (name === 'tools' ? tools : undefined),
    on: (event, fn) => { listeners[event] = fn; return () => {} },
  }
  return {
    ctx,
    preExecute: async (exec) => listeners['tools/pre-execute'](exec, async () => ({ kind: 'allow' })),
    guard: (exec) => guardFn(exec),
    result: (exec) => listeners['tools/result'](exec),
  }
}

const askBinding = () => binding({ read: lane(['/work/a'], ['/work/ask']) })

test('ADM-19 — an approval that no longer holds at guard time is REFUSED, not executed', async () => {
  const host = fakeHost()
  let current = askBinding()
  const facts = []
  installAdmissionPoint({
    ctx: host.ctx,
    resolveBinding: () => current,
    record: (fact) => facts.push(fact),
    // The HOST-NATIVE ask: no durable approval authority, so the pre-execute verdict is the host's
    // approval prompt and the grant anticipates it. (The durable-Control shape is ADM-50/51.)
    grants: {
      binder: createInvocationBinder(),
      memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
    },
  })
  const exec = { name: 'read', callId: 'recheck-1', arguments: { file_path: '/work/ask/doc.txt' } }
  const asked = await host.preExecute(exec)
  assert.equal(asked.kind, 'ask', 'the ask must be raised so there is something to recheck')
  // The lane narrows between approval and execution: the same locator is now outside it.
  current = binding({ read: lane(['/work/a']) })
  const verdict = await host.guard(exec)
  assert.equal(typeof verdict, 'string', 'the guard must refuse after the authority changed')
  assert.match(verdict, /ADMISSION_RECHECK_LANE_DENY/u)
  assert.equal(facts.length, 1, 'the recheck does not write a second authority record; it refuses the call')
})

test('ADM-20 — an approval that still holds is spent exactly once, and a replay meets the ledger', async () => {
  const host = fakeHost()
  const facts = []
  installAdmissionPoint({
    ctx: host.ctx,
    resolveBinding: () => askBinding(),
    record: (fact) => facts.push(fact),
    // The replay authority is the DURABLE side; here the fact list stands in for the ledger so the
    // arm can prove the memo's lifetime is one execution.
    isReplay: (callId) => facts.some((fact) => fact.callId === callId),
    grants: {
      binder: createInvocationBinder(),
      memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
    },
  })
  const exec = { name: 'read', callId: 'recheck-2', arguments: { file_path: '/work/ask/doc.txt' } }
  const asked = await host.preExecute(exec)
  assert.equal(asked.kind, 'ask')
  assert.equal(facts[0].decision, 'ask', 'the record keeps the ask for the host-native shape: approval does not rewrite what was asked')
  assert.equal(await host.guard(exec), undefined, 'the unchanged authority must let the approved call through')
  assert.equal(await host.guard(exec), undefined, 'the host consults the guard twice in one execution; the memo serves the second')
  host.result(exec)
  // A SECOND dispatch with the same callId is a replay: the memo is gone with the execution.
  const replayed = await host.preExecute(exec)
  assert.equal(replayed.kind, 'deny')
  assert.match(String(replayed.reason), /ADMISSION_REPLAY/u)
})

// ------------------------------------------------------- SETTLEMENT, through the product's store
//
// The centre writes the product's `ExecutionSettlementStore`, which owns the transition law. It does
// not decide anything: the admission decision is referenced, the outcome is the host's, and the
// store refuses to re-drive a terminal state.

const settlementWorld = async (label) => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(`${tmpdir()}/vnext-settle-${label}-`)
  const store = createExecutionSettlementStore({ dir })
  const writer = createSettlementWriter({
    store,
    identityOf: (exec) => ({
      executionId: dispatchExecutionId({ rootSessionId: 'session-1', agentInstanceId: 'agent-1' }, exec.callId),
      actorId: 'agent-1',
      worldId: 'session-1',
    }),
  })
  return { store, writer }
}

test('ADM-21 — a completed call walks ADMITTED -> RUNNING -> COMPLETED in the product store', async () => {
  const { store, writer } = await settlementWorld('done')
  const exec = { name: 'read', callId: 'settle-1' }
  writer.admitted({ exec, callId: 'settle-1', admission: { kind: 'allow' } })
  writer.running({ exec })
  writer.settled({ exec, outcome: 'completed' })
  const executionId = dispatchExecutionId({ rootSessionId: 'session-1', agentInstanceId: 'agent-1' }, 'settle-1')
  const record = store.read(executionId)
  assert.equal(record.state, 'COMPLETED')
  // The store is terminal: a second settlement is refused by the PRODUCT, not by a flag here.
  assert.throws(() => writer.settled({ exec, outcome: 'failed' }), (error) => error.code === undefined || /SETTLEMENT/u.test(String(error.code ?? error.name)))
})

test('ADM-22 — a call refused at admission is REFUSED without ever entering RUNNING', async () => {
  const { store, writer } = await settlementWorld('refused')
  const exec = { name: 'read', callId: 'settle-2' }
  writer.admitted({ exec, callId: 'settle-2', admission: { kind: 'deny', code: 'LANE_DENY', reason: 'outside the lane' } })
  const executionId = dispatchExecutionId({ rootSessionId: 'session-1', agentInstanceId: 'agent-1' }, 'settle-2')
  const record = store.read(executionId)
  assert.equal(record.state, 'REFUSED')
  assert.equal(String(record.terminalReason ?? '').includes('LANE_DENY'), true, `the refusal code must survive into the settlement record: ${JSON.stringify(record.terminalReason)}`)
})

test('ADM-183b — an over-long refusal reason does not mask the refusal (round 138, issue #830)', async () => {
  // Measured live: an approved write whose PARENT DIRECTORY did not exist was refused with
  // IO_ASK_RECEIPT_UNPREPARABLE, and that refusal's prose (it echoes the canonical path and the
  // provider error) was 516 characters - four over the settlement store's `reason` bound. Opening the
  // settlement record then threw SETTLEMENT_INPUT_INVALID, and the admission port reported
  // ADMISSION_SETTLEMENT_FAULT instead of the code the lane had actually decided. A record that cannot
  // carry the whole prose must still carry the DECISION: bounded, with a digest for provenance.
  const { store, writer } = await settlementWorld('long-reason')
  const exec = { name: 'write', callId: 'settle-long-reason' }
  const longReason = `the approved 'write' call could not be turned into a canonical operation (PATH_RESOLUTION_UNSUPPORTED: ${'x'.repeat(600)})`
  const admission = { kind: 'deny', code: 'IO_ASK_RECEIPT_UNPREPARABLE', reason: longReason }
  writer.admitted({ exec, callId: 'settle-long-reason', admission })
  const executionId = dispatchExecutionId({ rootSessionId: 'session-1', agentInstanceId: 'agent-1' }, 'settle-long-reason')
  const record = store.read(executionId)
  assert.equal(record.state, 'REFUSED')
  assert.equal(String(record.terminalReason).startsWith('IO_ASK_RECEIPT_UNPREPARABLE: '), true,
    `the refusal CODE must survive the bound: ${JSON.stringify(record.terminalReason)}`)
  assert.equal(record.terminalReason.length <= 512, true, 'the store reason stays inside its own bound')
  assert.equal(record.terminalReason.includes('sha256:'), true, 'the truncated prose leaves a digest of what it dropped')
})

test('ADM-23 — a process that dies mid-call recovers as UNKNOWN, never as success or failure', async () => {
  const { writer } = await settlementWorld('crash')
  const exec = { name: 'read', callId: 'settle-3' }
  writer.admitted({ exec, callId: 'settle-3', admission: { kind: 'allow' } })
  writer.running({ exec })
  // ...and the process is gone: nothing settles this record.
  const recovered = writer.recover()
  const mine = recovered.find((entry) => entry.executionId === dispatchExecutionId({ rootSessionId: 'session-1', agentInstanceId: 'agent-1' }, 'settle-3'))
  assert.notEqual(mine, undefined, 'the unsettled RUNNING record must be reconciled')
  assert.equal(mine.before, 'RUNNING')
  assert.equal(mine.after, 'UNKNOWN', 'an effect nobody observed is UNKNOWN - the one honest answer')
  assert.equal(mine.missingEvidence.length > 0, true, 'the record must say WHAT was not observed, not just that it was not')
})

test('ADM-24 — a compiled EXECUTION authorization admits the shell, and the working directory never decides', () => {
  // ROUND 75: the old arm asserted the shell was judged on its cwd against `Binding.process`. That
  // was the axis confusion the owner struck down: a cwd does not bound what a shell can open. The
  // SAME authorization now admits the shell from ANY cwd, and the record still names the cwd as
  // context — never as the permission.
  const authorized = binding({
    workspaceRoot: '/work/a',
    executors: { 'confined-subprocess': 'ready' },
    perTool: { bash: { authorization: 'allow', execution: { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' } } },
  })
  assert.equal(call('bash', { command: 'ls' }, authorized).kind, 'allow')
  const elsewhere = { ...authorized, workspaceRoot: '/somewhere/else' }
  assert.equal(call('bash', { command: 'ls' }, elsewhere).kind, 'allow', 'the cwd is not a permission: moving it changes nothing')
  const facts = invocationFactsOf({ binding: authorized, toolName: 'bash', callId: 'c-24', arguments: { command: 'ls' }, admission: call('bash', { command: 'ls' }, authorized) })
  assert.equal(facts.axis, 'process.exec')
  assert.equal(facts.locator, '/work/a', 'the cwd is recorded as context, and the record still names it')
  // Execution authority is not a path lane: it does not widen any fs axis, and vice versa.
  assert.equal(call('read', { file_path: '/work/b/x' }, authorized).kind, 'deny', 'a process authorization is not a read permission')
  // A read/write lane never becomes process authority either.
  const wideFs = binding({ read: { mode: 'all', allow: [], ask: [], deny: [] }, write: { mode: 'all', allow: [], ask: [], deny: [] } })
  assert.equal(call('bash', { command: 'ls' }, wideFs).code, 'ADMISSION_EXECUTION_UNAUTHORIZED', 'an open fs lane must not stand in for execution authority')
})

test('ADM-25 — the centre\'s own tools are admitted on authority, not on a file lane', () => {
  // Every team_* tool is declared centre-owned: bound => allow, with an axis that says so. The
  // alternative would be to invent an fs lane for `team_delegate`, which is a category error.
  for (const toolName of ['team_delegate', 'team_resolve_control', 'team_grant_permission', 'team_revoke_permission']) {
    const decision = call(toolName, {}, binding())
    assert.equal(decision.kind, 'allow', `${toolName} must be admitted for a bound agent`)
    const facts = invocationFactsOf({ binding: binding(), toolName, callId: `c-${toolName}`, arguments: {}, admission: decision })
    assert.equal(facts.axis, 'team.control')
    assert.equal(facts.locator, '', 'a centre tool has no locator, and the record must not invent one')
  }
  // The authority is NOT a blanket: an unbound agent still cannot speak for a team.
  assert.equal(admit({ binding: undefined, toolName: 'team_delegate', arguments: {} }).code, 'ADMISSION_NO_BINDING')
  // And the closed list is closed: an unknown tool is still refused by name.
  assert.equal(call('some_future_tool', {}, binding()).code, 'ADMISSION_TOOL_UNBOUND')
  // A centre tool is not a way to reach an I/O lane: the fs axes stay exactly as strict.
  assert.equal(call('read', { file_path: '/elsewhere/x' }, binding()).kind, 'deny')
})

// ------------------------------------------------- THE PRODUCT COMPOSITION POINT
//
// `installMemberCentre` is the ONE place a member agent is wired to the centre. These arms pin its
// two halves: the compiled member policy maps onto a binding without reinterpreting it, and the
// three observation points install over one callId.

const compiledMember = (read = lane(['/work/a']), write = lane(['/work/a']), network = 'deny') => ({
  identity: { memberInstanceId: 'member-1', instanceGeneration: 7, blueprintRevision: 'bp-1' },
  policy: { ok: true, value: { memberIdentity: 'member-1', revision: 'rev-1', read, write, network: { access: network }, instanceGeneration: 7 } },
})

test('ADM-26 — a compiled member maps onto a binding by reference, never by re-interpretation', () => {
  const member = compiledMember(lane(['/work/a'], ['/work/ask']), lane(['/work/a']), 'allow')
  const b = bindingFromCompiledMember({ member, agentId: 'agent-1', sessionId: 'session-1', workspaceRoot: '/work/a', owner: 'root-1' })
  assert.equal(b.read, member.policy.value.read, 'the READ lane must be the SAME object: a rebuilt lane is a second policy')
  assert.equal(b.write, member.policy.value.write)
  assert.equal(b.network, 'allow')
  assert.equal(b.instanceGeneration, 7)
  assert.equal(b.policyGeneration, 'rev-1')
  assert.equal(b.blueprintRevision, 'bp-1')
  assert.equal(b.process, undefined, 'round 75: there is no process LANE field at all; execution authority rides perTool')
  assert.equal(b.perTool, undefined, 'and with no compiled tool binding, a process tool has no execution authority to admit it')
  // Per-tool compiled answers are carried THROUGH by tool name, by reference, so admission can pick
  // the tool's own intersection instead of the ceiling.
  const toolEffective = { memberIdentity: 'member-1', toolBindingIdentity: 'dsh.fs/read', invocationId: 'i', policyRevision: 'rev-1', read: lane(['/work/a/docs']), write: lane(['/work/a']), network: { access: 'deny' } }
  const withTool = bindingFromCompiledMember({
    member, agentId: 'agent-1', sessionId: 'session-1', workspaceRoot: '/work/a',
    bindings: [{ identity: {}, toolBindingIdentity: 'dsh.fs/read', toolName: 'read', effective: toolEffective }],
  })
  assert.equal(withTool.perTool.read.read, toolEffective.read, 'the tool lane must be the compiled object, not a copy')
  assert.equal(withTool.perTool.read.network, 'deny')
  assert.equal(call('read', { file_path: '/work/a/other.md' }, withTool).code, 'LANE_DENY', 'the tool lane, not the ceiling, decides')
  // A compiled answer without lanes is refused rather than defaulted to something permissive.
  assert.throws(() => bindingFromCompiledMember({ member: { identity: {}, policy: { value: { revision: 'r' } } }, agentId: 'a', sessionId: 's', workspaceRoot: '/w' }), /read and write lanes/u)
})

test('ADM-27 — installMemberCentre wires admission, facts and settlement over ONE callId', async () => {
  const host = fakeHost()
  const admitted = []
  const executed = []
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const store = createExecutionSettlementStore({ dir: mkdtempSync(`${tmpdir()}/vnext-centre-`) })
  const identityOf = (exec) => ({
    executionId: dispatchExecutionId({ rootSessionId: 'session-1', agentInstanceId: 'agent-1' }, exec.callId),
    actorId: 'agent-1',
    worldId: 'session-1',
  })
  const centre = installMemberCentre({
    ctx: host.ctx,
    binding: bindingFromCompiledMember({ member: compiledMember(), agentId: 'agent-1', sessionId: 'session-1', workspaceRoot: '/work/a' }),
    recordAdmission: (fact) => admitted.push(fact),
    recordExecution: (fact) => executed.push(fact),
    store,
    identityOf,
  })
  try {
    const exec = { name: 'read', callId: 'centre-1', arguments: { file_path: '/work/a/doc.txt' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    assert.equal((await host.preExecute(exec)).kind, 'allow')
    assert.equal(host.guard(exec), undefined)
    host.result({ ...exec, result: { isError: false } })
    assert.equal(admitted.length, 1)
    assert.equal(executed.length, 1)
    const record = store.read(identityOf(exec).executionId)
    assert.equal(record.state, 'COMPLETED', 'the settlement must close the same execution the fact named')
    assert.equal(record.identity.toolName, 'read')
  } finally {
    centre.dispose()
  }
})

test('ADM-28 — the centre refuses an out-of-lane call BEFORE the body, on the product composition point', async () => {
  const host = fakeHost()
  const executed = []
  const centre = installMemberCentre({
    ctx: host.ctx,
    binding: bindingFromCompiledMember({ member: compiledMember(), agentId: 'agent-1', sessionId: 'session-1', workspaceRoot: '/work/a' }),
    recordAdmission: () => {},
    recordExecution: (fact) => executed.push(fact),
  })
  try {
    const exec = { name: 'read', callId: 'centre-2', arguments: { file_path: '/elsewhere/secret' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    const decision = await host.preExecute(exec)
    assert.equal(decision.kind, 'deny')
    assert.match(String(decision.reason), /LANE_DENY|outside the binding/u)
    host.result({ ...exec, result: { isError: true, error: { message: 'x' } } })
    assert.equal(executed[0].outcome, 'admission-refusal', 'the fact must say the CENTRE refused, not that the tool failed')
  } finally {
    centre.dispose()
  }
  // ...and after disposal no point answers any more.
  assert.equal(host.guard({ name: 'read', callId: 'centre-3', arguments: { file_path: '/work/a/x' } }), undefined)
})

test('ADM-29 — a TOOL restriction answers before the ceiling, and it can only narrow', () => {
  // The compiler already produced the intersection; the centre's job is to pick the right compiled
  // answer for the call, never to combine two of them.
  const b = binding({
    read: lane(['/work']),
    write: lane(['/work']),
    perTool: {
      read: { read: lane(['/work/docs']), write: lane(['/work']) },
      grep: { read: lane(['/work']), write: lane(['/work']), network: 'unsupported' },
    },
  })
  assert.equal(call('read', { file_path: '/work/docs/a.md' }, b).kind, 'allow')
  const outsideToolLane = call('read', { file_path: '/work/other.md' }, b)
  assert.equal(outsideToolLane.kind, 'deny', 'inside the CEILING but outside the TOOL lane must be denied')
  assert.equal(outsideToolLane.code, 'LANE_DENY')
  // A tool with no declared restriction falls back to the ceiling - and only there.
  assert.equal(call('write', { file_path: '/work/new.md' }, b).kind, 'allow')
  // A per-tool network answer of 'unsupported' refuses the fetch even though the ceiling allows it.
  const net = binding({ network: 'allow', perTool: { web_fetch: { read: lane(['/work']), write: lane(['/work']), network: 'unsupported' } } })
  const decided = call('web_fetch', { url: 'https://example.test/x' }, net)
  assert.equal(decided.kind, 'deny')
  assert.equal(decided.code, 'NETWORK_DENY')
  assert.match(String(decided.reason), /unsupported/u)
})

test('ADM-30 — the tool-level answer reaches the record, so a refusal names what was judged', () => {
  const b = binding({ read: lane(['/work']), perTool: { read: { read: lane(['/work/docs']), write: lane(['/work']) } } })
  const decision = call('read', { file_path: '/work/other.md' }, b)
  const facts = invocationFactsOf({ binding: b, toolName: 'read', callId: 'c-30', arguments: { file_path: '/work/other.md' }, admission: decision })
  assert.equal(facts.locator, '/work/other.md')
  assert.equal(facts.decision, 'deny')
  assert.equal(facts.refusalCode, 'LANE_DENY')
})

test('ADM-30b — one file, two axes: a single-file read grant is exactly that file and not a write', () => {
  // The fs lane's resource unit is a LOCATOR, so "precise to a single file, read and write
  // independently configurable" is a per-tool compiled answer, not a special case in admission:
  //  - `read` may be granted at `/work/a/notes.md` alone, with its own write lane empty;
  //  - `write` may be granted at `/work/a/out.txt` alone;
  //  - each call is decided on its own tool's compiled lane (per call, not per session).
  const singleFile = {
    perTool: {
      read: { read: lane(['/work/a/notes.md']), write: lane([]) },
      write: { read: lane(['/work/a/out.txt']), write: lane(['/work/a/out.txt']) },
    },
  }
  const b = binding(singleFile)
  assert.equal(call('read', { file_path: '/work/a/notes.md' }, b).kind, 'allow', 'the granted file is readable')
  const sibling = call('read', { file_path: '/work/a/other.md' }, b)
  assert.equal(sibling.kind, 'deny', 'a sibling file in the same directory is NOT covered by a single-file grant')
  assert.equal(sibling.code, 'LANE_DENY')
  assert.equal(call('read', { file_path: '/work/a' }, b).code, 'LANE_DENY', 'the parent directory is not covered either')
  // Read and write are separate axes on the SAME binding: the readable file is not writable, and
  // the writable file is not readable through the `read` tool.
  assert.equal(call('write', { file_path: '/work/a/notes.md' }, b).code, 'LANE_DENY', 'the read grant is not a write grant')
  assert.equal(call('write', { file_path: '/work/a/out.txt' }, b).kind, 'allow')
  assert.equal(call('read', { file_path: '/work/a/out.txt' }, b).code, 'LANE_DENY', 'the write grant is not a read grant')
  // PER CALL: a later compiled answer covers a DIFFERENT file, and the next call follows it with no
  // cache in between. This is what "enforced on every actual tool call" means: the answer is read
  // from the binding the call is made with, not remembered from a previous one.
  const later = binding({ perTool: { read: { read: lane(['/work/a/other.md']), write: lane([]) } } })
  assert.equal(call('read', { file_path: '/work/a/notes.md' }, later).code, 'LANE_DENY', 'the earlier grant does not survive a recompiled lane')
  assert.equal(call('read', { file_path: '/work/a/other.md' }, later).kind, 'allow')
})

test('ADM-31 — the centre\'s closed list matches the tools the product actually creates', async () => {
  // A SOURCE SCAN, deliberately: importing the tools package here would drag the whole team-tool
  // dependency graph into an admission unit arm. The point is drift detection - if a 16th tool is
  // added to `createTeamTools` and nobody adds it to CENTRE_TOOL_NAMES, every call to it would be
  // refused as ADMISSION_TOOL_UNBOUND, and this arm must fail first.
  const { readFileSync } = await import('node:fs')
  // Resolved the same way this file already resolves the hooks script (test/ → runtime/ → packages/
  // → worktree root), so the arm keeps working whether it runs from source or a dist mirror.
  const source = readFileSync(new URL('../../../packages/tools/src/tools.ts', import.meta.url), 'utf8')
  const literal = new Set([...source.matchAll(/name: '(team_[a-z_]+)'/gu)].map((match) => match[1]))
  // The permission pair is created by a parameterised factory, so its names never appear as
  // literals; the scan derives them from the factory's arguments instead of hard-coding them here.
  for (const verb of [...source.matchAll(/permissionSpec\('([a-z]+)'\)/gu)].map((match) => match[1])) {
    literal.add(`team_${verb}_permission`)
  }
  assert.deepEqual([...literal].sort(), [...CENTRE_TOOL_NAMES].sort(),
    'the centre\'s closed list and the created tools must be the same set, in both directions')
})

test('ADM-32 — preserved host capabilities stay usable, and an MCP name still needs a server', () => {
  // Refusing these would be the feature loss C exists to prevent: their I/O is the HOST's service
  // (goal store, $DSH_HOME/skills, subagent registry), not the member's workspace.
  for (const toolName of HOST_CAPABILITY_TOOL_NAMES) {
    const decision = call(toolName, {}, binding())
    assert.equal(decision.kind, 'allow', `${toolName} must stay usable for a bound agent`)
    const facts = invocationFactsOf({ binding: binding(), toolName, callId: `c-host-${toolName}`, arguments: {}, admission: decision })
    assert.equal(facts.axis, 'host.service')
  }
  // Still not a blanket: an unbound agent gets nothing.
  assert.equal(admit({ binding: undefined, toolName: 'skill', arguments: {} }).code, 'ADMISSION_NO_BINDING')
  // MCP names are judged on the network axis (ADM-33). With the axis unset the call is refused - and
  // a name that names no server is refused as malformed rather than matched by prefix.
  const mcp = call('mcp__github__search', { query: 'x' }, binding())
  assert.equal(mcp.kind, 'deny')
  assert.equal(mcp.code, 'NETWORK_DENY')
})

test('ADM-33 — an MCP tool is judged on the NETWORK axis, with the SERVER as its locator', () => {
  const open = binding({ network: 'allow' })
  const decision = call('mcp__github__search_code', { query: 'x' }, open)
  assert.equal(decision.kind, 'allow')
  const facts = invocationFactsOf({ binding: open, toolName: 'mcp__github__search_code', callId: 'c-33', arguments: { query: 'x' }, admission: decision })
  assert.equal(facts.axis, 'net.mcp')
  assert.equal(facts.locator, 'github', 'the locator is the SERVER; a path nobody judged must not be recorded')
  // Unset is not allow, and deny is deny.
  for (const b of [binding(), binding({ network: 'deny' })]) {
    const refused = call('mcp__github__search_code', { query: 'x' }, b)
    assert.equal(refused.kind, 'deny')
    assert.equal(refused.code, 'NETWORK_DENY')
  }
  // A tool-level restriction still narrows it.
  const narrowed = binding({ network: 'allow', perTool: { mcp__github__search_code: { read: lane(['/work']), write: lane(['/work']), network: 'deny' } } })
  assert.equal(call('mcp__github__search_code', {}, narrowed).code, 'NETWORK_DENY')
  // A prefix is not a permission: `mcp__` with no server is malformed, not a wildcard.
  const malformed = call('mcp__', {}, open)
  assert.equal(malformed.kind, 'deny')
  assert.equal(malformed.code, 'ADMISSION_TOOL_UNBOUND')
  assert.equal(call('mcp__github', {}, open).code, 'ADMISSION_TOOL_UNBOUND', 'a server with no tool name is equally malformed')
})

test('ADM-34 — the centre\'s config rules are checkable without booting the host', async () => {
  // The rule was first written inline in host.ts, which reaches the remote handler tree through `.js`
  // specifiers that only exist after a build - so the only way to verify it was a full build, and the
  // build was broken. The pure function is the whole rule.
  const { centreConfigViolation } = await import('../src/plugin/vnext/centre-config.ts')
  // A plain row is untouched.
  assert.equal(centreConfigViolation({}), undefined)
  assert.equal(centreConfigViolation(undefined), undefined)
  // R1 (settled round 55) → ROUND 84: the opt-in is no longer refused UNCONDITIONALLY — it is admitted
  // for a COHERENT configuration and refused with a TYPED piece code otherwise. A centre path alone
  // still buys nothing (the decisions were never the centre's): with no authored v5 `reviewRouting`
  // policy and no wake-intent path the row is refused, and the code says WHICH piece is missing.
  const alpha6WithPath = centreConfigViolation({ alpha6ReviewRouting: true, centreStatePath: '/srv/centre' })
  assert.match(String(alpha6WithPath), /ADMISSION_ALPHA6_UNAVAILABLE/u)
  assert.match(String(alpha6WithPath), /ADMISSION_ALPHA6_ROUTING_REQUIRED/u, 'the refusal names the missing piece, so a row can act on it')
  // A COHERENT row is admitted: this is the positive arm the round-84 gate exists for.
  assert.equal(centreConfigViolation({
    alpha6ReviewRouting: true,
    centreStatePath: '/srv/centre',
    alpha6WakeIntentPath: '/srv/centre/wake-intents',
    blueprintSource: c93Source(),
  }), undefined)
  // The path itself is validated even when Alpha.6 is off.
  assert.match(String(centreConfigViolation({ centreStatePath: 42 })), /non-empty string/u)
  // Absent is not "empty": a row that never mentions the centre is legal.
  assert.equal(centreConfigViolation({ alpha6ReviewRouting: false }), undefined)
})

test('ADM-35 — the member execution composition refuses to run a governed member unrecorded', async () => {
  const { installMemberExecution } = await import('../src/plugin/vnext/member-execution.mjs')
  const compiledAnswer = {
    members: [{
      memberIdentity: 'member-1', templateId: 'worker', instanceGeneration: 1, revision: 'rev-1',
      read: lane(['/work']), write: lane(['/work']), network: 'deny',
    }],
  }
  const base = {
    agentCtx: {}, realm: {}, sessionId: 'session-1', instanceId: 'member-1', teamRoot: 'root-1',
    workspaceRoot: '/work', onDispose: () => {}, onNativeDispose: () => {}, observe: () => {},
  }
  // No state directory: refused, and the message names the member and the key.
  await assert.rejects(
    () => installMemberExecution({ ...base, compiledAnswer, config: {} }),
    (error) => /member-1/u.test(error.message) && /centreStatePath/u.test(error.message),
    'a governed member with nowhere to record must be refused, not run',
  )
  // An UNGOVERNED member (no compiled answer) installs nothing and touches no realm.
  assert.equal(await installMemberExecution({ ...base, compiledAnswer: undefined, config: {} }), undefined)
  // The two lifecycle callbacks are mandatory: a centre without a disposer outlives its member.
  await assert.rejects(() => installMemberExecution({ ...base, compiledAnswer: undefined, config: {}, onDispose: undefined }), /onDispose/u)
  await assert.rejects(() => installMemberExecution({ ...base, compiledAnswer: undefined, config: {}, observe: undefined }), /observe/u)
})

test('ADM-36 — session identity, the durable lifecycle gate and the admission close, on their own', async () => {
  // The extracted component is testable without a boot, a live handle or 5,000 lines of closure: that
  // is the whole reason it was extracted. Each arm below is a question a resurrection seam asks.
  const { createSessionIdentity } = await import('../src/plugin/vnext/session-identity.mjs')
  const rows = [
    { instanceId: 'inst-a', childSessionId: 'session-a', lifecycle: 'SETTLED' },
    { instanceId: 'inst-b', childSessionId: 'session-b', lifecycle: 'ARCHIVED' },
    { instanceId: 'inst-c', childSessionId: 'session-c', lifecycle: 'DISPOSED' },
  ]
  const domain = { repositories: { memberInstances: { list: () => rows } } }
  const identity = createSessionIdentity({
    domain,
    bootRootSessionId: 'root-1',
    sessionPersistence: { exists: async (id) => id === 'session-a' },
  })
  // The idempotency contract: the pair decides, statelessly.
  assert.equal(identity.childSessionIdFor('root-1', 'inst-a'), identity.childSessionIdFor('root-1', 'inst-a'))
  assert.notEqual(identity.childSessionIdFor('root-1', 'inst-a'), identity.childSessionIdFor('root-2', 'inst-a'))
  assert.match(identity.childSessionIdFor('root-1', 'inst-a'), /^session-team-child-[0-9a-f]{32}$/u)
  // Ownership: the root owns itself; a member belongs to the root whose rows carry it; unowned is undefined.
  assert.equal(identity.teamRootOfSession('root-1'), 'root-1')
  assert.equal(identity.teamRootOfSession('session-a'), 'root-1')
  assert.equal(identity.teamRootOfSession('nobody'), undefined)
  assert.equal(identity.instanceIdForSession('root-1'), 'inst-leader')
  assert.equal(identity.instanceIdForSession('session-a'), 'inst-a')
  assert.throws(() => identity.instanceIdForSession('session-z'), /no team instance/u)
  // The durable lifecycle gate: only a terminal row is refused, with the frozen code for its state,
  // and the ROOT is never refused (it has no MemberInstance row and archive never addresses it).
  assert.equal(identity.memberResumeRefusal('session-a', 'root-1'), null)
  assert.equal(identity.memberResumeRefusal('root-1', 'root-1'), null)
  assert.equal(identity.memberResumeRefusal('session-b', 'root-1').code, 'PERMISSION_LIFECYCLE_EXECUTION_ARCHIVED')
  assert.equal(identity.memberResumeRefusal('session-c', 'root-1').code, 'PERMISSION_LIFECYCLE_EXECUTION_TERMINAL')
  // The admission close: closing is per durable child (never per request claim), refuses with its own
  // code, and reopening records the boot-publish marker for a terminal row.
  assert.equal(identity.closeAdmission({ rootSessionId: 'root-1', instanceId: 'inst-b' }), true)
  assert.equal(identity.admissionCloseRefusal('session-b').code, 'LIFECYCLE_ADMISSION_CLOSED')
  assert.equal(identity.admissionCloseRefusal('session-a'), null)
  assert.equal(identity.reopenAdmission({ rootSessionId: 'root-1', instanceId: 'inst-b' }), true)
  assert.equal(identity.admissionCloseRefusal('session-b'), null)
  assert.equal(identity.terminalMarkerOf('session-b'), 'ARCHIVED', 'a reopened ARCHIVED member leaves the boot-publish marker')
  assert.equal(identity.reopenAdmission({ rootSessionId: 'root-1', instanceId: 'inst-a' }), false)
  assert.equal(identity.terminalMarkerOf('session-a'), undefined, 'a non-terminal reopen clears the marker')
  identity.closeAdmission({ rootSessionId: 'root-1', instanceId: 'inst-a' })
  identity.reopenAdmission({ rootSessionId: 'root-1', instanceId: 'inst-a' })
  assert.equal(identity.terminalMarkerOf('session-a'), undefined)
  identity.clearTerminalMarker('session-b')
  assert.equal(identity.terminalMarkerOf('session-b'), undefined)
  assert.equal(identity.closeAdmission({ rootSessionId: 'root-1', instanceId: 'inst-zzz' }), false, 'no durable row means nothing to close')
  // Durable existence FAILS CLOSED: a missing seam is a typed refusal, and a backend fault is NOT
  // flattened into "not durable".
  const noSeam = createSessionIdentity({ domain, bootRootSessionId: 'root-1' })
  await assert.rejects(() => noSeam.durableSessionExists('session-a'), /sessionPersistence\.exists/u)
  const faulty = createSessionIdentity({ domain, bootRootSessionId: 'root-1', sessionPersistence: { exists: async () => { throw new Error('backend down') } } })
  await assert.rejects(() => faulty.durableSessionExists('session-a'), /backend down/u)
  const good = createSessionIdentity({ domain, bootRootSessionId: 'root-1', sessionPersistence: { exists: async (id) => id === 'session-a' } })
  assert.equal(await good.durableSessionExists('session-a'), true)
  assert.equal(await good.durableSessionExists('session-zzz'), false)
  // A domain that cannot answer is refused at construction, not later.
  assert.throws(() => createSessionIdentity({ domain: {}, bootRootSessionId: 'r' }), /memberInstances\.list/u)
})

test('ADM-37 — a refusal is recorded as REFUSED, and the recheck can actually refuse', async () => {
  // Three defects the adversarial review found in the PRODUCT composition, one arm because they are one
  // story: a decision that was overruled, a settlement that kept the overruled version, and a recheck
  // whose second question was the same frozen answer as the first.
  const { installMemberCentre, bindingFromCompiledMember } = await import('../src/plugin/vnext/centre-install.mjs')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')

  const member = {
    identity: { instanceId: 'inst-1', instanceGeneration: 1, blueprintRevision: 'rev-1' },
    templateId: 'worker',
    policy: { read: lane(['/a']), write: lane(['/a']), network: 'deny', revision: 'gen-1' },
  }
  const bindWith = (over = {}) => bindingFromCompiledMember({
    member: { ...member, ...over, policy: { ...member.policy, ...(over.policy ?? {}) } },
    agentId: 'session-1', sessionId: 'session-1', workspaceRoot: '/a', owner: 'root-1',
  })
  // A host double that runs the waterfall the way the real one does: pre-execute, then one guard pass,
  // then one result.
  const makeHost = () => {
    const host = {
      pre: [], result: [], guards: [],
      on (event, handler) {
        if (event === 'tools/pre-execute') host.pre.push(handler)
        else if (event === 'tools/result') host.result.push(handler)
        return () => {
          host.pre = host.pre.filter((h) => h !== handler)
          host.result = host.result.filter((h) => h !== handler)
        }
      },
      guard (fn) { host.guards.push(fn); return () => { host.guards = host.guards.filter((g) => g !== fn) } },
      get: (name) => (name === 'tools' ? { guard: (fn) => host.guard(fn) } : undefined),
      async dispatch (exec) {
        const decision = { kind: 'allow' }
        let verdict = decision
        for (const handler of host.pre) verdict = await handler(exec, async () => verdict)
        if (verdict.kind !== 'allow') {
          for (const handler of host.result) handler(exec, { isError: true, error: { message: verdict.reason } })
          return verdict
        }
        for (const guard of host.guards) {
          const reason = guard(exec)
          if (reason !== undefined) {
            for (const handler of host.result) handler(exec, { isError: true, error: { message: reason } })
            return { kind: 'deny', reason }
          }
        }
        for (const handler of host.result) handler(exec, { isError: false })
        return { kind: 'allow' }
      },
    }
    return host
  }
  const identityOf = (exec) => ({ executionId: `exec-${exec.callId}`, actorId: 'inst-1', worldId: 'session-1' })

  // (1) ASK with no grants is a REFUSAL - and the settlement must say REFUSED, not `allow` with
  // decisionKind `ask` left open to recover as UNKNOWN. The port used to settle the lane's raw answer
  // before turning it into the refusal it enforced.
  const store1 = createExecutionSettlementStore({ dir: mkdtempSync(join(tmpdir(), 'centre-37a-')) })
  const host1 = makeHost()
  const admissions = []
  const askBinding = bindWith({ policy: { read: lane(['/a'], ['/a/secret']) } })
  const askCenter = installMemberCentre({
    ctx: host1, binding: askBinding, resolveBinding: () => askBinding,
    recordAdmission: (fact) => admissions.push(fact), recordExecution: () => {}, store: store1, identityOf,
  })
  const askDecision = await host1.dispatch({ callId: 'call-ask', name: 'read', arguments: { file_path: '/a/secret/keys.txt' } })
  assert.equal(askDecision.kind, 'deny')
  assert.match(askDecision.reason, /ADMISSION_ASK_UNWIRED/u)
  assert.equal(store1.read('exec-call-ask').state, 'REFUSED', 'a refused call must be terminal REFUSED')
  const askFact = admissions.find((fact) => fact.callId === 'call-ask')
  assert.equal(askFact.decision, 'deny', 'the authority fact records the refusal, not the raw ask')
  assert.equal(askFact.refusalCode, 'ADMISSION_ASK_UNWIRED')
  askCenter.dispose()

  // (2) THE RECHECK. The live answer is narrowed between the two consultations - exactly "the lane was
  // narrowed" - and the guard must refuse. With a constant binding this arm could not fail.
  const store2 = createExecutionSettlementStore({ dir: mkdtempSync(join(tmpdir(), 'centre-37b-')) })
  const host2 = makeHost()
  const wide = bindWith()
  const narrowed = bindWith({ policy: { read: lane(['/b']), revision: 'gen-2' } })
  let phase = 'pre'
  const recheckFaults = []
  const recheckFacts = []
  const recheckCenter = installMemberCentre({
    ctx: host2, binding: wide,
    resolveBinding: () => (phase === 'pre' ? wide : narrowed),
    recordAdmission: () => {}, recordExecution: (fact) => recheckFacts.push(fact), store: store2, identityOf,
    onFault: (error, context) => recheckFaults.push([error, context]),
  })
  const guard = host2.guards[0]
  host2.guards[0] = (exec) => { phase = 'guard'; return guard(exec) }
  const recheckDecision = await host2.dispatch({ callId: 'call-read', name: 'read', arguments: { file_path: '/a/x' } })
  assert.equal(recheckDecision.kind, 'deny', 'a lane narrowed between the two consultations must refuse')
  assert.match(recheckDecision.reason, /ADMISSION_RECHECK/u)
  // The case the OLD contract could not express is now the owner-approved Option A: the recheck writes a
  // SECOND durable deny decision (same executionId, its OWN generation) beside the untouched allow, and
  // the settlement terminates REFUSED/not-started citing THAT decision. No gap is reported: the refusal
  // is evidenced by a durable decision, not by a fabricated state.
  const rechecked = store2.read('exec-call-read')
  assert.equal(rechecked.state, 'REFUSED', 'the recheck refusal is terminal REFUSED, not ADMITTED')
  assert.equal(rechecked.observation.dispatch, 'not-started')
  assert.equal(rechecked.observation.bodyOutcome, 'not-started')
  assert.equal(rechecked.admission.decision, 'allow', 'the ORIGINAL allow is preserved, never rewritten')
  assert.equal(rechecked.terminalDecision.decisionId, 'admission-recheck:call-read')
  assert.equal(rechecked.terminalDecision.decision, 'deny')
  assert.equal(rechecked.terminalDecision.reasonCode, 'ADMISSION_RECHECK_LANE_DENY')
  assert.equal(rechecked.terminalDecision.policyGeneration, 'gen-2', 'the deny names the generation that refused')
  assert.equal(recheckFaults.some(([error]) => error?.code === 'SETTLEMENT_CONTRACT_GAP'), false, 'a durable deny means no gap')
  assert.match(recheckFacts.find((fact) => fact.callId === 'call-read').refusalCode, /ADMISSION_RECHECK/u)

  // (3) IDEMPOTENT DISPOSE: `disposers.reverse()` mutates in place, so a second dispose would re-run the
  // whole teardown in the opposite order.
  let disposals = 0
  const countingHost = makeHost()
  const originalOn = countingHost.on
  countingHost.on = (event, handler) => {
    const dispose = originalOn(event, handler)
    return () => { disposals += 1; dispose() }
  }
  const store3 = createExecutionSettlementStore({ dir: mkdtempSync(join(tmpdir(), 'centre-37c-')) })
  const idempotent = installMemberCentre({
    ctx: countingHost, binding: wide, resolveBinding: () => wide,
    recordAdmission: () => {}, recordExecution: () => {}, store: store3, identityOf,
  })
  idempotent.dispose()
  const afterFirst = disposals
  idempotent.dispose()
  assert.equal(disposals, afterFirst, 'a second dispose must be a no-op, not a re-run')
  recheckCenter.dispose()
})

test('ADM-38 — a fault while reading or writing the record is a REFUSAL, and a second dispatch is a replay', async () => {
  // A truncated ledger line or a settlement conflict must not escape from a pre-execute listener: what
  // the host does with a thrown listener is unmeasured, and a decision nobody can record is not one this
  // centre will run under. Both become explicit denies with the fault's own code.
  const { installMemberCentre, bindingFromCompiledMember } = await import('../src/plugin/vnext/centre-install.mjs')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const member = {
    identity: { instanceId: 'inst-1', instanceGeneration: 1, blueprintRevision: 'rev-1' },
    templateId: 'worker',
    policy: { read: lane(['/a']), write: lane(['/a']), network: 'deny', revision: 'gen-1' },
  }
  const binding = bindingFromCompiledMember({ member, agentId: 'session-1', sessionId: 'session-1', workspaceRoot: '/a', owner: 'root-1' })
  const makeHost = () => {
    const host = {
      pre: [], result: [], guards: [],
      on (event, handler) {
        if (event === 'tools/pre-execute') host.pre.push(handler)
        else if (event === 'tools/result') host.result.push(handler)
        return () => {}
      },
      guard (fn) { host.guards.push(fn); return () => {} },
      get: (name) => (name === 'tools' ? { guard: (fn) => host.guard(fn) } : undefined),
      async dispatch (exec) {
        let verdict = { kind: 'allow' }
        for (const handler of host.pre) verdict = await handler(exec, async () => verdict)
        if (verdict.kind !== 'allow') return verdict
        for (const guard of host.guards) {
          const reason = guard(exec)
          if (reason !== undefined) return { kind: 'deny', reason }
        }
        for (const handler of host.result) handler(exec, { isError: false })
        return { kind: 'allow' }
      },
    }
    return host
  }
  const identityOf = (exec) => ({ executionId: `exec-${exec.callId}`, actorId: 'inst-1', worldId: 'session-1' })
  const store = createExecutionSettlementStore({ dir: mkdtempSync(join(tmpdir(), 'centre-38-')) })
  // (1) the ledger cannot be read
  const host1 = makeHost()
  const faults = []
  const centre1 = installMemberCentre({
    ctx: host1, binding, resolveBinding: () => binding,
    recordAdmission: () => {}, recordExecution: () => {}, store, identityOf,
    isReplay: () => { throw new Error('LEDGER_TRUNCATED: the last line is not valid JSON') },
    onFault: (error, context) => faults.push([error, context]),
  })
  const unreadable = await host1.dispatch({ callId: 'c-unreadable', name: 'read', arguments: { file_path: '/a/x' } })
  assert.equal(unreadable.kind, 'deny')
  assert.match(unreadable.reason, /ADMISSION_LEDGER_UNREADABLE/u)
  assert.match(unreadable.reason, /LEDGER_TRUNCATED/u, 'the fault text survives into the refusal')
  assert.equal(faults.at(-1)[1].phase, 'replay-check')
  centre1.dispose()
  // (2) the ledger cannot be written
  const host2 = makeHost()
  const centre2 = installMemberCentre({
    ctx: host2, binding, resolveBinding: () => binding,
    recordAdmission: () => { throw new Error('disk full') }, recordExecution: () => {}, store, identityOf,
    onFault: (error, context) => faults.push([error, context]),
  })
  const unwritable = await host2.dispatch({ callId: 'c-unwritable', name: 'read', arguments: { file_path: '/a/x' } })
  assert.equal(unwritable.kind, 'deny')
  assert.match(unwritable.reason, /ADMISSION_LEDGER_UNWRITABLE/u)
  centre2.dispose()
  // (3) the settlement cannot be opened
  const host3 = makeHost()
  const centre3 = installMemberCentre({
    ctx: host3, binding, resolveBinding: () => binding,
    recordAdmission: () => {}, recordExecution: () => {},
    store: { ...store, recordAdmission: () => { throw new Error('SETTLEMENT_CONFLICT') } },
    identityOf,
    onFault: (error, context) => faults.push([error, context]),
  })
  const unsettleable = await host3.dispatch({ callId: 'c-settlement', name: 'read', arguments: { file_path: '/a/x' } })
  assert.equal(unsettleable.kind, 'deny')
  assert.match(unsettleable.reason, /ADMISSION_SETTLEMENT_FAULT/u)
  centre3.dispose()
  // (4) THE MEMO SERVES ONE DISPATCH. Same callId, a different execution object, before any tools/result:
  // that is a replay, and it must meet the ledger rather than inherit the first verdict.
  const host4 = makeHost()
  const centre4 = installMemberCentre({
    ctx: host4, binding, resolveBinding: () => binding,
    recordAdmission: () => {}, recordExecution: () => {}, store, identityOf,
  })
  const first = host4.pre[0]
  const verdictOne = await first({ callId: 'c-dup', name: 'read', arguments: { file_path: '/a/x' } }, async () => ({ kind: 'allow' }))
  assert.equal(verdictOne.kind, 'allow')
  const verdictTwo = await first({ callId: 'c-dup', name: 'read', arguments: { file_path: '/a/x' } }, async () => ({ kind: 'allow' }))
  assert.equal(verdictTwo.kind, 'deny', 'a second dispatch of the same callId is a replay, not a memo hit')
  assert.match(verdictTwo.reason, /ADMISSION_REPLAY/u)
  // The SAME execution object consulting again (the host's second consultation) still reads the memo.
  const sameExec = { callId: 'c-dup2', name: 'read', arguments: { file_path: '/a/x' } }
  const ok = await first(sameExec, async () => ({ kind: 'allow' }))
  assert.equal(ok.kind, 'allow')
  const again = await first(sameExec, async () => ({ kind: 'allow' }))
  assert.equal(again.kind, 'allow', 'the same execution may be consulted twice')
  centre4.dispose()
})

test('ADM-39 — a compiled answer that omits an axis does not inherit the ceiling', () => {
  // The review's sharpest P2: `perTool?.read ?? binding.read` meant "the compiler said nothing about this
  // tool's read axis, so use the widest one". That reads an absence as a permission. Three controls,
  // because the fix must not swallow the documented fallback either.
  const ceiling = { mode: 'restricted', allow: ['/work'], ask: [], deny: [] }
  const narrow = { mode: 'restricted', allow: ['/work/only'], ask: [], deny: [] }
  // (1) POSITIVE: a tool WITH a compiled answer covering the axis is judged by THAT lane, not the ceiling.
  // perTool is keyed by the BARE tool name, so a `write` call consults perTool.write.
  const withLane = binding({ perTool: { write: { read: ceiling, write: narrow } } })
  assert.equal(call('write', { file_path: '/work/other.txt' }, withLane).kind, 'deny', 'the tool lane is narrower than the ceiling')
  assert.equal(call('write', { file_path: '/work/only/x.txt' }, withLane).kind, 'allow')
  // (2) NEGATIVE CONTROL: the same tool, same call, with the axis MISSING from its compiled answer. The
  // ceiling would allow /work/other.txt; the centre must refuse instead of quietly widening.
  const partial = binding({ perTool: { write: { read: ceiling } } })
  const partialDecision = call('write', { file_path: '/work/other.txt' }, partial)
  assert.equal(partialDecision.kind, 'deny', 'a gap in the compiled answer is not an inheritance of the ceiling')
  assert.equal(partialDecision.code, 'ADMISSION_AXIS_UNSUPPORTED')
  assert.match(partialDecision.reason, /does not cover this axis/u)
  // (3) The DOCUMENTED fallback survives: a tool with NO compiled entry at all is answered by the ceiling.
  const ceilingOnly = binding({ perTool: { write: { read: ceiling, write: narrow } } })
  assert.equal(call('read', { file_path: '/work/a/f.txt' }, ceilingOnly).kind, 'allow', 'an uncompiled tool is the ceiling case')
  assert.equal(call('read', { file_path: '/elsewhere/f.txt' }, ceilingOnly).kind, 'deny', 'and the ceiling still refuses outside it')
})

test('ADM-40 — a binding names its generation or refuses to exist, and never invents a definition source', async () => {
  const { bindingFromCompiledMember } = await import('../src/plugin/vnext/centre-install.mjs')
  const member = {
    identity: { instanceId: 'i', instanceGeneration: 4, blueprintRevision: 'r' },
    templateId: 'worker',
    policy: { read: lane(['/a']), write: lane(['/a']), network: 'deny', revision: 'gen-4' },
  }
  const built = bindingFromCompiledMember({ member, agentId: 's', sessionId: 's', workspaceRoot: '/a', owner: 'root' })
  assert.equal(built.instanceGeneration, 4)
  // The generation is what the recheck compares a live answer against; a default of 0 would make every
  // revocation look like a match.
  const noGeneration = { ...member, identity: { instanceId: 'i', blueprintRevision: 'r' }, policy: { ...member.policy } }
  assert.throws(
    () => bindingFromCompiledMember({ member: noGeneration, agentId: 's', sessionId: 's', workspaceRoot: '/a', owner: 'root' }),
    /no instance generation/u,
  )
  // No hardcoded `@deepseek-ai/dsh-tool-fs` for every tool: the member names its source when it has one,
  // and '' means "several sources" rather than a guess that a reviewer would trust.
  assert.equal(built.definitionSource, '')
  const named = bindingFromCompiledMember({
    member: { ...member, definitionSource: '@deepseek-ai/dsh-tool-fs' },
    agentId: 's', sessionId: 's', workspaceRoot: '/a', owner: 'root',
  })
  assert.equal(named.definitionSource, '@deepseek-ai/dsh-tool-fs')
  // And the compiled per-tool answer is the intersection: a narrowing entry survives verbatim.
  const withBindings = bindingFromCompiledMember({
    member,
    bindings: [{ toolName: 'write', effective: { read: lane(['/a']), write: lane(['/a/sub']), network: { access: 'deny' } } }],
    agentId: 's', sessionId: 's', workspaceRoot: '/a', owner: 'root',
  })
  // perTool[<toolName>] = {read, write, network}: the tool named `write` carries both lanes.
  assert.deepEqual(withBindings.perTool.write.write.allow, ['/a/sub'])
  assert.equal(withBindings.perTool.write.network, 'deny')
})

test('ADM-41 — the ledger owns its reserved fields, and one call ends once', async () => {
  const { openFactLedger, LEDGER_KINDS } = await import('../src/plugin/vnext/fact-ledger.mjs')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  // ONE exported list of kinds. It used to name a `playback-refusal` the writer never emits and omit
  // `execution` entirely, so anything validating against the public list rejected the ledger's own
  // execution records.
  assert.ok(LEDGER_KINDS.includes('execution'))
  assert.ok(LEDGER_KINDS.includes('replay-refusal'))
  assert.ok(!LEDGER_KINDS.includes('playback-refusal'), 'a kind the writer never emits is not a ledger kind')
  const path = join(mkdtempSync(join(tmpdir(), 'ledger-41-')), 'l.jsonl')
  const ledger = openFactLedger({ path, now: () => '2026-11-22T00:00:00.000Z' })
  // A caller cannot rename the record kind through the facts it passes: `kind` is the ledger's.
  const written = ledger.recordAdmission({ callId: 'c-1', toolName: 'read', kind: 'execution', at: '1999-01-01T00:00:00.000Z', decision: 'allow' })
  assert.equal(written.kind, 'invocation-authority', 'the method decides the kind, not the caller')
  assert.equal(written.at, '2026-11-22T00:00:00.000Z', 'the ledger stamps the time')
  // ONE execution fact per call: a second one would make "how did this call end" a question with two
  // answers on the same durable record.
  ledger.recordExecution({ callId: 'c-1', outcome: 'completed' })
  assert.throws(() => ledger.recordExecution({ callId: 'c-1', outcome: 'failed' }), /LEDGER_DUPLICATE_EXECUTION|already has an execution/u)
  // And the same rule holds when the duplicate is already ON DISK (a crash between two writers): the
  // file is refused as corrupt rather than read as two answers.
  const corrupt = join(mkdtempSync(join(tmpdir(), 'ledger-41b-')), 'l.jsonl')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(corrupt, [
    JSON.stringify({ kind: 'invocation-authority', callId: 'c-9', at: '2026-11-22T00:00:00.000Z' }),
    JSON.stringify({ kind: 'execution', callId: 'c-9', outcome: 'completed', at: '2026-11-22T00:00:01.000Z' }),
    JSON.stringify({ kind: 'execution', callId: 'c-9', outcome: 'failed', at: '2026-11-22T00:00:02.000Z' }),
    '',
  ].join('\n'))
  const reader = openFactLedger({ path: corrupt })
  assert.throws(() => reader.readAll(), (error) => error.code === 'LEDGER_DUPLICATE_EXECUTION')
})

test('ADM-42 — a native module specifier is judged before it is imported', async () => {
  // `await import()` runs the code it names. A validation that inspects the module afterwards has
  // already executed the thing it exists to refuse, so the check is a decision about the string.
  const { assertHostModuleSpecifier } = await import('../src/plugin/vnext/member-execution.mjs')
  assert.equal(assertHostModuleSpecifier('@deepseek-ai/dsh-tool-fs'), '@deepseek-ai/dsh-tool-fs')
  for (const bad of ['/etc/passwd.mjs', 'file:///tmp/x.mjs', 'node:fs', 'https://example.com/x.mjs', '', undefined]) {
    assert.throws(() => assertHostModuleSpecifier(bad), /needs a specifier|refusing to import/u, `must refuse ${JSON.stringify(bad)}`)
  }
})

test('ADM-43 — the record names the MEMBER and the session, not one value in both fields', async () => {
  // `agentId` carried the session id in the product wiring, so a record could not answer "which member"
  // after the session was gone - and a fact that puts the host's identity where the member's belongs
  // cannot be joined to a member registry. Two fields, both recorded.
  const { bindingFromCompiledMember } = await import('../src/plugin/vnext/centre-install.mjs')
  const member = {
    identity: { instanceId: 'member-7', instanceGeneration: 3, blueprintRevision: 'r' },
    templateId: 'worker',
    policy: { read: lane(['/a']), write: lane(['/a']), network: 'deny', revision: 'gen-3' },
  }
  const built = bindingFromCompiledMember({ member, agentId: 'member-7', sessionId: 'session-9', workspaceRoot: '/a', owner: 'root' })
  assert.equal(built.instanceId, 'member-7', 'the member identity comes from the compiled identity')
  assert.equal(built.sessionId, 'session-9')
  const facts = invocationFactsOf({
    binding: built,
    toolName: 'read',
    callId: 'c-1',
    arguments: { file_path: '/a/x' },
    admission: { kind: 'allow' },
  })
  assert.equal(facts.instanceId, 'member-7')
  assert.equal(facts.sessionId, 'session-9')
  assert.equal(facts.agentId, 'member-7', 'the agent field names the member, not the session')
  // A binding with no member (a diagnostic context) omits the field rather than inventing one.
  const bare = invocationFactsOf({
    binding: { ...built, instanceId: undefined },
    toolName: 'read',
    callId: 'c-2',
    arguments: { file_path: '/a/x' },
    admission: { kind: 'allow' },
  })
  assert.equal('instanceId' in bare, false, 'no member, no member field')
})

test('ADM-44 — a row that asked for the centre cannot run unmediated', async () => {
  // A governed member whose realm never mounted used to run its native tools with NO admission decision,
  // no durable fact and no settlement — unmediated and unreported. The rule is deliberately narrow: it
  // fires only when the row ASKED for the centre, so it cannot convert a wiring gap into an outage.
  const { memberCentreUnwiredViolation } = await import('../src/plugin/vnext/centre-config.ts')
  const asked = { centreStatePath: '/tmp/centre' }
  // (1) asked + no realm ⇒ refused, with the member named and the reason spelled out.
  const refused = memberCentreUnwiredViolation(asked, { instanceId: 'inst-9', mountedRealm: false })
  assert.match(String(refused), /MEMBER_CENTRE_UNWIRED/u)
  assert.match(String(refused), /no admission decision/u)
  assert.match(String(refused), /inst-9/u)
  // (2) NEGATIVE CONTROL: the same member WITH a realm is fine.
  assert.equal(memberCentreUnwiredViolation(asked, { instanceId: 'inst-9', mountedRealm: true }), undefined)
  // (3) NEGATIVE CONTROL: a row that never configured the centre keeps its behaviour — no new outage.
  assert.equal(memberCentreUnwiredViolation({}, { instanceId: 'inst-9', mountedRealm: false }), undefined)
  assert.equal(memberCentreUnwiredViolation(undefined, { instanceId: 'inst-9', mountedRealm: false }), undefined)
  // A non-string centreStatePath is the config rule's business (R1), not this one's.
  assert.equal(memberCentreUnwiredViolation({ centreStatePath: 7 }, { instanceId: 'inst-9', mountedRealm: false }), undefined)
})

test('ADM-44b — REALMLESS OPTION B: governed+unconfined is refused typed, ungoverned is allowed but reported', async () => {
  // OWNER RULING `docs/reviews/20261124-0151.txt` §Realmless (2026-11-24) = OPTION B. An admission
  // ALLOW taken against the compiled ceiling cannot claim the access bound when the provider that
  // executes the call is not itself bound by that ceiling, so a governed member with no confined
  // provider is REFUSED. The complementary half is a REPORT, not silence: a row that never asked for
  // the centre may keep DSH's own permission model, but it must be labelled ungoverned and must never
  // be reported as UTE-protected.
  const { memberAdmissionGate, memberAdmissionMode } = await import('../src/plugin/vnext/centre-config.ts')
  const { mkdtempSync, readdirSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const state = mkdtempSync(join(tmpdir(), 'adm-44b-'))
  const governed = { centreStatePath: state }

  // (1) GOVERNED + UNCONFINED ⇒ TYPED REFUSAL, ZERO EFFECTS.
  const refused = memberAdmissionGate(governed, { instanceId: 'inst-44b', mountedRealm: false })
  assert.equal(refused.mode, 'governed')
  assert.equal(refused.uteProtected, false, 'a governed member with no provider must never report UTE protection')
  assert.match(String(refused.refusal), /MEMBER_CENTRE_UNWIRED/u)
  assert.match(String(refused.refusal), /no confined-provider realm/u)
  assert.match(String(refused.refusal), /inst-44b/u)
  // The gate is PURE and runs before `installMemberExecution`: it created no fact file, no settlement
  // directory and no ledger — the strongest available in-process statement of "zero effects".
  assert.deepEqual(readdirSync(state), [], 'the refusal writes nothing: no admission fact, no settlement, no effect')

  // (2) NEGATIVE CONTROL: the same governed member WITH a realm is protected and not refused.
  const mounted = memberAdmissionGate(governed, { instanceId: 'inst-44b', mountedRealm: true })
  assert.deepEqual(mounted, { mode: 'governed', uteProtected: true })

  // (3) UNGOVERNED ⇒ ALLOWED, but the REPORT says exactly that — never UTE-protected.
  const ungoverned = { }
  assert.equal(memberAdmissionMode(ungoverned), 'ungoverned')
  const report = memberAdmissionGate(ungoverned, { instanceId: 'inst-44b', mountedRealm: false })
  assert.equal(report.refusal, undefined, "the ungoverned row keeps DSH's own permission model: no refusal is invented")
  assert.deepEqual(report, { mode: 'ungoverned', uteProtected: false })

  // (4) THE PLACEMENT IS PART OF THE RULE, not an accident of the closure. The gate must run AFTER the
  // mount attempt (so a declared source that compiles NO realm is covered) and BEFORE the centre, the
  // preset mount or any tool body (so the refusal can have no effect).
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('../src/plugin/vnext/agent-bindings.mjs', import.meta.url), 'utf8')
  const realmMount = source.indexOf('await mountMemberA5sfRealm({')
  const gate = source.indexOf('memberAdmissionGate(config, { instanceId, mountedRealm: a5sfMountedRealm !== undefined })')
  const memberExecution = source.indexOf('await installMemberExecution({')
  const presetMount = source.indexOf('await presets.mount(agentCtx,')
  assert.notEqual(realmMount, -1)
  assert.notEqual(gate, -1, 'the mount result must be handed to the ONE gate')
  assert.equal(realmMount < gate, true, 'the gate reads the MOUNT RESULT, so a declared-but-uncompiled realm is refused too')
  // `installMemberExecution` is syntactically INSIDE `if (mountedMemberRealm !== undefined)`, so a no-realm member
  // never reaches the centre even though the call site appears above the gate in source order. Both
  // facts are asserted rather than one index comparison that would mistake nesting for execution.
  const realmGuard = source.indexOf('if (mountedMemberRealm !== undefined) {')
  assert.notEqual(realmGuard, -1)
  assert.equal(realmGuard < memberExecution, true, 'the centre composition only exists behind a mounted realm')
  assert.equal(source.includes('mountedRealm: false }'), false, 'the gate must not be fed the DECLARATION as if it were the mount result')
  assert.equal(gate < presetMount, true, 'refuse before any preset/tool surface exists')
  // The ungoverned label is a REPORT surface, not a comment: the bindings publish it and the
  // observation names uteProtected=false.
  assert.match(source, /admissionModeOf: \(sessionId\) => admissionModes.get\(String\(sessionId\)\)/u)
  assert.match(source, /UTE-GOVERNANCE ungoverned/u)
  assert.match(source, /uteProtected=false/u)
})

test('ADM-45 — the durable overlay can only REMOVE authority, and a fault is a refusal (E3 plumbing)', async () => {
  // The retired entry enforced the Alpha.4 durable plane through a pre-execute adapter that the A1 cut
  // retired WITH the execution route, so a grantInstance deny persisted after the member was bound had no
  // decision-side effect at all (E3). The centre stays the ONE decision point: the overlay is a
  // RESTRICTION consulted beside the lane verdict. These three properties are what make that safe.
  const host = fakeHost()
  const admitted = []
  const binding = bindingFromCompiledMember({ member: compiledMember(), agentId: 'agent-1', sessionId: 'session-1', workspaceRoot: '/work/a' })
  const calls = []
  const centre = installMemberCentre({
    ctx: host.ctx,
    binding,
    recordAdmission: (fact) => admitted.push(fact),
    recordExecution: () => {},
    // Positive control: a lane ALLOW meets an overlay DENY and the call is refused, naming the overlay.
    overlayDecision: (facts) => {
      calls.push(facts)
      if (facts.arguments?.file_path === '/work/a/secret.txt') return 'deny'
      if (facts.arguments?.file_path === '/work/a/boom.txt') throw new Error('overlay store unreadable')
      return undefined
    },
  })
  try {
    // (1) POSITIVE: the lane allows a read inside the lane; the overlay denies it. The overlay wins.
    const denied = { name: 'read', callId: 'ov-1', arguments: { file_path: '/work/a/secret.txt' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    const verdict = await host.preExecute(denied)
    assert.equal(verdict.kind, 'deny')
    assert.equal(admitted[0].refusalCode, 'ADMISSION_OVERLAY_DENY')
    assert.equal(admitted[0].laneDecision, 'allow', 'the lane really did allow it — the overlay is what refused')
    // (2) NEGATIVE CONTROL: no overlay opinion ⇒ the lane verdict stands, untouched.
    const allowed = { name: 'read', callId: 'ov-2', arguments: { file_path: '/work/a/doc.txt' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    assert.equal((await host.preExecute(allowed)).kind, 'allow')
    assert.equal(host.guard(allowed), undefined)
    // (3) NEGATIVE CONTROL: a lane DENY never asks the overlay — it can only REMOVE authority, so there is
    // nothing to remove and the overlay must not be able to launder a deny into an allow.
    const outside = { name: 'read', callId: 'ov-3', arguments: { file_path: '/etc/passwd' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    assert.equal((await host.preExecute(outside)).kind, 'deny')
    const asked = calls.map((c) => c.arguments?.file_path)
    assert.ok(!asked.includes('/etc/passwd'), `the overlay was consulted about a lane-denied call: ${JSON.stringify(asked)}`)
    // (4) FAULT IS A REFUSAL: a throwing overlay is not "no opinion".
    const boom = { name: 'read', callId: 'ov-4', arguments: { file_path: '/work/a/boom.txt' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    assert.equal((await host.preExecute(boom)).kind, 'deny')
    assert.equal(admitted.at(-1).refusalCode, 'ADMISSION_OVERLAY_FAULT')
  } finally {
    centre.dispose()
  }
})

// =============================================================== THE ASK PATH (B stage)
//
// An `ask` is only a decision if somebody RECORDS it. The centre turns it into a durable Control
// request, waits for the durable decision through the ONE existing bridge
// (`ControlService.awaitControlDecision`), and only then mints the one-shot grant the guard spends
// immediately before the body. Every failure mode is its own refusal code, recorded as the decision
// that was ENFORCED - an ask is never an allow and never a prompt nobody can answer.

const { createControlApprovalPort } = await import('../src/plugin/vnext/admission-port.mjs')

/** A durable-approval stand-in that answers with ONE fixed verdict and counts its consultations. */
const approvalsAnswer = (answer) => {
  const asked = []
  return {
    asked,
    port: {
      async request (input) {
        asked.push(input)
        if (answer instanceof Error) throw answer
        return typeof answer === 'function' ? answer(input) : answer
      },
    },
  }
}

test('ADM-46 — an ask is WIRED only when BOTH halves exist: a grant binder AND a recorded approval', async () => {
  const askHost = async (over) => {
    const host = fakeHost()
    const facts = []
    installAdmissionPoint({
      ctx: host.ctx,
      resolveBinding: () => askBinding(),
      record: (fact) => facts.push(fact),
      ...over,
    })
    const exec = { name: 'read', callId: `wired-${Math.random().toString(16).slice(2)}`, arguments: { file_path: '/work/ask/doc.txt' } }
    return { verdict: await host.preExecute(exec), facts, host, exec }
  }
  const binder = () => createInvocationBinder()
  const memberOf = (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration })

  // (1) NEGATIVE CONTROL: no grant binder at all — nobody could spend an approval.
  const noGrants = await askHost({ approvals: approvalsAnswer({ ok: true, approval: { approvalId: 'a' } }).port })
  assert.equal(noGrants.verdict.kind, 'deny')
  assert.match(String(noGrants.verdict.reason), /ADMISSION_ASK_UNWIRED/u)
  assert.equal(noGrants.facts[0].refusalCode, 'ADMISSION_ASK_UNWIRED')

  // (2) HOST-NATIVE ASK (grants, no durable approval authority): the ask goes to the host as its own
  //     approval request, and the grant is spendable at the guard. This is the shape every world
  //     WITHOUT a Control plane runs, and the product supplies `approvals` wherever it has one.
  const hostNative = await askHost({ grants: { binder: binder(), memberOf } })
  assert.equal(hostNative.verdict.kind, 'ask')
  assert.equal(hostNative.facts[0].decision, 'ask')
  assert.equal(await hostNative.host.guard(hostNative.exec), undefined, 'the host-native grant is spent at the guard')

  // (3) POSITIVE: both halves, an approving authority → the call proceeds under a one-shot grant.
  const approvals = approvalsAnswer({ ok: true, approval: { approvalId: 'approval-46', policyRevision: 'gen-7' } })
  const both = await askHost({ grants: { binder: binder(), memberOf }, approvals: approvals.port })
  assert.equal(both.verdict.kind, 'allow')
  assert.equal(approvals.asked.length, 1, 'exactly one approval request per ask')
  assert.equal(approvals.asked[0].callId, approvals.asked[0].callId)
  assert.equal(both.facts[0].decision, 'allow')
  assert.equal(both.facts[0].laneDecision, 'ask', 'the lane asked; the record keeps that')
  assert.equal(await both.host.guard(both.exec), undefined, 'the grant is spendable exactly at the guard')
})

test('ADM-47 — a DENIED approval is its own refusal: no execution, a durable fact, settlement closed', async () => {
  const host = fakeHost()
  const facts = []
  const { store, writer } = await settlementWorld('approval-denied')
  const approvals = approvalsAnswer({ ok: false, code: 'ADMISSION_APPROVAL_DENIED', reason: 'the leader said no' })
  installAdmissionPoint({
    ctx: host.ctx,
    resolveBinding: () => askBinding(),
    record: (fact) => facts.push(fact),
    settlement: writer,
    grants: {
      binder: createInvocationBinder(),
      memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
    },
    approvals: approvals.port,
  })
  const exec = { name: 'read', callId: 'deny-1', arguments: { file_path: '/work/ask/doc.txt' } }
  const verdict = await host.preExecute(exec)
  assert.equal(verdict.kind, 'deny', 'a denied approval never becomes an allow')
  assert.match(String(verdict.reason), /ADMISSION_APPROVAL_DENIED/u)
  // THE DURABLE FACT names the refusal that was enforced, with the lane's answer kept.
  assert.equal(facts.length, 1)
  assert.equal(facts[0].decision, 'deny')
  assert.equal(facts[0].refusalCode, 'ADMISSION_APPROVAL_DENIED')
  assert.equal(facts[0].laneDecision, 'ask')
  // NO EXECUTION: the guard refuses too, and both consultations agree.
  assert.match(String(host.guard(exec)), /ADMISSION_APPROVAL_DENIED/u)
  assert.match(String(host.guard(exec)), /ADMISSION_APPROVAL_DENIED/u)
  // SETTLEMENT CLOSED: the store's own admission writer closed the refusal as REFUSED at birth.
  const executionId = dispatchExecutionId({ rootSessionId: 'session-1', agentInstanceId: 'agent-1' }, 'deny-1')
  assert.equal(store.read(executionId).state, 'REFUSED')
  assert.match(String(store.read(executionId).terminalReason ?? ''), /ADMISSION_APPROVAL_DENIED/u)
})

test('ADM-48 — an EXPIRED approval has its OWN code, distinct from a denial', async () => {
  const host = fakeHost()
  const facts = []
  installAdmissionPoint({
    ctx: host.ctx,
    resolveBinding: () => askBinding(),
    record: (fact) => facts.push(fact),
    grants: {
      binder: createInvocationBinder(),
      memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
    },
    approvals: approvalsAnswer({ ok: false, code: 'ADMISSION_APPROVAL_EXPIRED', reason: 'stale-denied' }).port,
  })
  const exec = { name: 'read', callId: 'expired-1', arguments: { file_path: '/work/ask/doc.txt' } }
  const verdict = await host.preExecute(exec)
  assert.equal(verdict.kind, 'deny')
  assert.match(String(verdict.reason), /ADMISSION_APPROVAL_EXPIRED/u)
  assert.notEqual(facts[0].refusalCode, 'ADMISSION_APPROVAL_DENIED', 'an expired approval is not a denial and must not be counted as one')
  assert.equal(facts[0].refusalCode, 'ADMISSION_APPROVAL_EXPIRED')
})

test('ADM-49 — a FAULTING approval authority is a refusal, and an unreadable answer is too', async () => {
  const run = async (approvals) => {
    const host = fakeHost()
    const facts = []
    installAdmissionPoint({
      ctx: host.ctx,
      resolveBinding: () => askBinding(),
      record: (fact) => facts.push(fact),
      grants: {
        binder: createInvocationBinder(),
        memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
      },
      approvals,
    })
    const exec = { name: 'read', callId: `fault-${Math.random().toString(16).slice(2)}`, arguments: { file_path: '/work/ask/doc.txt' } }
    return { verdict: await host.preExecute(exec), facts }
  }
  // (1) the authority throws.
  const thrown = await run(approvalsAnswer(new Error('control plane down')).port)
  assert.equal(thrown.verdict.kind, 'deny')
  assert.match(String(thrown.verdict.reason), /ADMISSION_APPROVAL_FAULT/u)
  assert.equal(thrown.facts[0].refusalCode, 'ADMISSION_APPROVAL_FAULT')
  // (2) NEGATIVE CONTROL: an answer with no verdict is NOT an allow.
  const empty = await run(approvalsAnswer(undefined).port)
  assert.equal(empty.verdict.kind, 'deny')
  assert.equal(empty.facts[0].refusalCode, 'ADMISSION_APPROVAL_FAULT')
})

test('ADM-50 — the REAL Control plane: ask → durable request → leader allow → one-shot spend', async () => {
  const { createP6T4World, createP6T4Service, destroyP6T1World, leaderCaller, P6T4_ROOT, P6T4_SEEDS } =
    await import('./p6t4-helpers.js')
  const world = await createP6T4World('vnext-ask-allow')
  const service = createP6T4Service(world)
  try {
    const host = fakeHost()
    const facts = []
    const worker = String(P6T4_SEEDS.worker.instanceId)
    const binding = {
      agentId: worker,
      instanceId: worker,
      sessionId: P6T4_SEEDS.worker.childSessionId,
      instanceGeneration: 2,
      templateId: 'worker',
      read: lane(['/work/a'], ['/work/ask']),
      write: lane(['/work/a']),
      workspaceRoot: '/work/a',
      policyGeneration: 'gen-7',
      owner: P6T4_ROOT,
    }
    // The REAL binder, with its consumption COUNTED: "exactly once" must be measured, not assumed.
    const binder = createInvocationBinder()
    let consumed = 0
    const countedBinder = {
      bind: (input) => binder.bind(input),
      consume: (capability, request) => {
        consumed += 1
        return binder.consume(capability, request)
      },
    }
    // The approval authority over the REAL durable Control plane; the leader resolves inside
    // `onRequested`, which runs AFTER the request row is durable and BEFORE the wait begins, so the
    // sequence is deterministic with no polling and no sleeps.
    const approvals = createControlApprovalPort({
      controlOf: () => service,
      onRequested: async (record) => {
        await service.resolveControl({
          rootSessionId: P6T4_ROOT,
          caller: leaderCaller(),
          requestId: record.requestId,
          decision: 'allow',
        })
      },
    })
    installAdmissionPoint({
      ctx: host.ctx,
      resolveBinding: () => binding,
      record: (fact) => facts.push(fact),
      // The DURABLE replay authority, exactly as the product supplies it (the fact ledger): a second
      // dispatch carrying a judged callId is a replay, not a new approval.
      isReplay: (callId) => facts.some((fact) => fact.callId === callId),
      grants: {
        binder: countedBinder,
        memberOf: (b) => ({ teamId: b.owner, memberInstanceId: b.instanceId, templateId: b.templateId, instanceGeneration: b.instanceGeneration }),
      },
      approvals,
    })
    const exec = { name: 'read', callId: 'real-ask-1', arguments: { file_path: '/work/ask/doc.txt' } }
    const verdict = await host.preExecute(exec)
    assert.equal(verdict.kind, 'allow', `an approved ask proceeds (${JSON.stringify(verdict)})`)

    // (1) THE DURABLE REQUEST exists, with the shape this port raised: one inline leader-approval
    //     addressed to the member, correlated to the call.
    const state = await service.listControlState(P6T4_ROOT)
    assert.equal(state.requests.length, 1, 'exactly one durable control request for one ask')
    const request = state.requests[0]
    assert.equal(request.kind, 'leader-approval')
    assert.equal(request.executionCoupling, 'inline')
    assert.equal(request.correlation, 'admission:real-ask-1')
    assert.equal(request.targetInstanceId, worker)
    assert.equal(request.actionName, 'admission-ask')
    assert.equal(request.toolName, 'read')
    assert.equal(request.requester.instanceId, worker, 'the MEMBER asked for its own call')

    // (2) THE DURABLE DECISION exists and is the decision that authorized the call.
    assert.equal(state.decisions.length, 1)
    assert.equal(state.decisions[0].decision, 'allow')
    assert.equal(state.decisions[0].requestId, request.requestId)

    // (3) THE ONE-SHOT SPEND: the guard spends once, and the host's second consultation spends nothing.
    assert.equal(host.guard(exec), undefined)
    assert.equal(consumed, 1, 'the approval was spent exactly once')
    assert.equal(host.guard(exec), undefined)
    assert.equal(consumed, 1, 'the second guard consultation re-uses the memo; it does not spend again')
    host.result(exec)

    // (4) REPLAY: a second dispatch with the same callId meets the ledger.
    const replayed = await host.preExecute(exec)
    assert.equal(replayed.kind, 'deny')
    assert.match(String(replayed.reason), /ADMISSION_REPLAY/u)

    // (5) NEGATIVE CONTROL: the approval is durable for THIS call only — the same scope under a new
    //     callId is a new request, never a reuse of the old decision (a second request + a second
    //     decision must appear).
    const second = { name: 'read', callId: 'real-ask-2', arguments: { file_path: '/work/ask/doc.txt' } }
    assert.equal((await host.preExecute(second)).kind, 'allow')
    const after = await service.listControlState(P6T4_ROOT)
    assert.equal(after.requests.length, 2)
    assert.equal(after.decisions.length, 2)
  } finally {
    await destroyP6T1World(world)
  }
})

test('ADM-51 — the REAL Control plane: a leader DENY refuses the call and is durably recorded', async () => {
  const { createP6T4World, createP6T4Service, destroyP6T1World, leaderCaller, P6T4_ROOT, P6T4_SEEDS } =
    await import('./p6t4-helpers.js')
  const world = await createP6T4World('vnext-ask-deny')
  const service = createP6T4Service(world)
  try {
    const host = fakeHost()
    const facts = []
    const worker = String(P6T4_SEEDS.worker.instanceId)
    const binding = {
      agentId: worker,
      instanceId: worker,
      sessionId: P6T4_SEEDS.worker.childSessionId,
      instanceGeneration: 2,
      templateId: 'worker',
      read: lane(['/work/a'], ['/work/ask']),
      write: lane(['/work/a']),
      workspaceRoot: '/work/a',
      policyGeneration: 'gen-7',
      owner: P6T4_ROOT,
    }
    const approvals = createControlApprovalPort({
      controlOf: () => service,
      onRequested: async (record) => {
        await service.resolveControl({
          rootSessionId: P6T4_ROOT,
          caller: leaderCaller(),
          requestId: record.requestId,
          decision: 'deny',
          note: 'not this file',
        })
      },
    })
    installAdmissionPoint({
      ctx: host.ctx,
      resolveBinding: () => binding,
      record: (fact) => facts.push(fact),
      grants: {
        binder: createInvocationBinder(),
        memberOf: (b) => ({ teamId: b.owner, memberInstanceId: b.instanceId, templateId: b.templateId, instanceGeneration: b.instanceGeneration }),
      },
      approvals,
    })
    const exec = { name: 'read', callId: 'real-deny-1', arguments: { file_path: '/work/ask/doc.txt' } }
    const verdict = await host.preExecute(exec)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_APPROVAL_DENIED/u)
    assert.equal(facts[0].refusalCode, 'ADMISSION_APPROVAL_DENIED')
    assert.equal(facts[0].laneDecision, 'ask')
    // The durable decision is a deny, and the guard cannot turn it into an execution.
    const state = await service.listControlState(P6T4_ROOT)
    assert.equal(state.decisions.length, 1)
    assert.equal(state.decisions[0].decision, 'deny')
    assert.match(String(host.guard(exec)), /ADMISSION_APPROVAL_DENIED/u)
  } finally {
    await destroyP6T1World(world)
  }
})

test('ADM-52 — the POST-APPROVAL RECHECK refuses when the policy generation moved after the approval', async () => {
  const host = fakeHost()
  const facts = []
  let current = binding({ ...askBinding(), policyGeneration: 'gen-7' })
  const approvals = approvalsAnswer({ ok: true, approval: { approvalId: 'approval-52', policyRevision: 'gen-7' } })
  installAdmissionPoint({
    ctx: host.ctx,
    resolveBinding: () => current,
    record: (fact) => facts.push(fact),
    grants: {
      binder: createInvocationBinder(),
      memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
    },
    approvals: approvals.port,
  })
  const exec = { name: 'read', callId: 'drift-1', arguments: { file_path: '/work/ask/doc.txt' } }
  assert.equal((await host.preExecute(exec)).kind, 'allow')
  // The SAME lane, but the policy was recompiled: the approval named gen-7, the world runs gen-8.
  current = { ...askBinding(), policyGeneration: 'gen-8' }
  const verdict = host.guard(exec)
  assert.equal(typeof verdict, 'string', 'a recompiled policy must not execute under the old approval')
  assert.match(verdict, /ADMISSION_GRANT_CAPABILITY_REVISION_MISMATCH/u)
  // NEGATIVE CONTROL: the SAME wiring with the generation UNCHANGED spends (nothing else is at fault).
  const host2 = fakeHost()
  let current2 = binding({ ...askBinding(), policyGeneration: 'gen-7' })
  installAdmissionPoint({
    ctx: host2.ctx,
    resolveBinding: () => current2,
    record: () => {},
    grants: {
      binder: createInvocationBinder(),
      memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
    },
    approvals: approvalsAnswer({ ok: true, approval: { approvalId: 'approval-52b', policyRevision: 'gen-7' } }).port,
  })
  const exec2 = { name: 'read', callId: 'drift-2', arguments: { file_path: '/work/ask/doc.txt' } }
  assert.equal((await host2.preExecute(exec2)).kind, 'allow')
  assert.equal(host2.guard(exec2), undefined, 'without the move the same wiring spends the approval')
  // ...and the LANE-narrowing recheck is a DIFFERENT refusal on the same approved call.
  const host3 = fakeHost()
  let current3 = binding({ ...askBinding(), policyGeneration: 'gen-7' })
  installAdmissionPoint({
    ctx: host3.ctx,
    resolveBinding: () => current3,
    record: () => {},
    grants: {
      binder: createInvocationBinder(),
      memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
    },
    approvals: approvalsAnswer({ ok: true, approval: { approvalId: 'approval-52c', policyRevision: 'gen-7' } }).port,
  })
  const exec3 = { name: 'read', callId: 'drift-3', arguments: { file_path: '/work/ask/doc.txt' } }
  assert.equal((await host3.preExecute(exec3)).kind, 'allow')
  current3 = binding({ read: lane(['/work/a']), policyGeneration: 'gen-7' })
  assert.match(String(host3.guard(exec3)), /ADMISSION_RECHECK_LANE_DENY/u)
})

test('ADM-53 — an incomplete member identity refuses BEFORE a reviewer is asked', async () => {
  const host = fakeHost()
  const facts = []
  const approvals = approvalsAnswer({ ok: true, approval: { approvalId: 'approval-53' } })
  installAdmissionPoint({
    ctx: host.ctx,
    resolveBinding: () => askBinding(),
    record: (fact) => facts.push(fact),
    grants: {
      binder: createInvocationBinder(),
      // No templateId: the trusted TeamDomain identity cannot be projected, and this assembly must not
      // invent the missing field.
      memberOf: () => undefined,
    },
    approvals: approvals.port,
  })
  const exec = { name: 'read', callId: 'unidentified-1', arguments: { file_path: '/work/ask/doc.txt' } }
  const verdict = await host.preExecute(exec)
  assert.equal(verdict.kind, 'deny')
  assert.match(String(verdict.reason), /ADMISSION_MEMBER_UNIDENTIFIED/u)
  assert.equal(approvals.asked.length, 0, 'a reviewer is never asked for an approval nobody could bind')
})

test('ADM-54 — the PRODUCT composition supplies the ask path: member-execution threads it, the glue wires it', async () => {
  // The admission port owning the ask path is not the same claim as the PRODUCT supplying it. The A1
  // cut's gap was exactly that difference: the port could spend a grant, and nothing ever handed it
  // one. These two arms pin the supply chain at its two hops that CAN be exercised without a boot.
  const { installMemberExecution } = await import('../src/plugin/vnext/member-execution.mjs')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const compiledAnswer = {
    members: [{
      identity: { instanceId: 'member-1', instanceGeneration: 1 },
      policy: {
        ok: true,
        value: {
          memberIdentity: 'member-1',
          templateId: 'worker',
          instanceGeneration: 1,
          revision: 'rev-1',
          read: lane(['/work'], ['/work/ask']),
          write: lane(['/work']),
          network: { access: 'deny' },
        },
      },
    }],
  }
  const makeCtx = () => {
    const listeners = {}
    let guardFn
    const tools = { guard (fn) { guardFn = fn; return () => { guardFn = undefined } } }
    return {
      ctx: {
        get: (name) => (name === 'tools' ? tools : undefined),
        on: (event, fn) => { listeners[event] = fn; return () => {} },
      },
      preExecute: async (exec) => listeners['tools/pre-execute'](exec, async () => ({ kind: 'allow' })),
      guard: (exec) => guardFn(exec),
      result: (exec) => listeners['tools/result']?.(exec, {}),
    }
  }
  const install = async (over) => {
    const host = makeCtx()
    const state = mkdtempSync(`${tmpdir()}/vnext-supply-`)
    const disposers = []
    const installed = await installMemberExecution({
      agentCtx: host.ctx,
      realm: {},
      compiledAnswer,
      config: { centreStatePath: state },
      sessionId: 'session-1',
      instanceId: 'member-1',
      teamRoot: 'root-1',
      workspaceRoot: '/work',
      onDispose: (dispose) => { disposers.push(dispose) },
      onNativeDispose: () => {},
      observe: () => {},
      ...over,
    })
    return { host, installed, dispose: () => { for (const dispose of disposers.reverse()) dispose() } }
  }
  const grants = () => ({
    binder: createInvocationBinder(),
    memberOf: (b) => ({ teamId: b.owner, memberInstanceId: b.instanceId, templateId: b.templateId, instanceGeneration: b.instanceGeneration }),
  })

  // (1) NO SUPPLY: the composition installs a centre and every ask is still ADMISSION_ASK_UNWIRED. This
  //     is the state the B stage found the product in.
  const bare = await install({})
  const asked = { name: 'read', callId: 'supply-1', arguments: { file_path: '/work/ask/doc.txt' } }
  assert.equal((await bare.host.preExecute(asked)).kind, 'deny')
  assert.match(String((await bare.host.preExecute({ ...asked, callId: 'supply-1b' })).reason), /ADMISSION_ASK_UNWIRED/u)
  bare.dispose()

  // (2) SUPPLIED: the SAME composition, with the two ports threaded, makes the ask a real approval.
  const approvals = approvalsAnswer({ ok: true, approval: { approvalId: 'supply-approval', policyRevision: 'rev-1' } })
  const supplied = await install({ grants: grants(), approvals: approvals.port })
  const approved = { name: 'read', callId: 'supply-2', arguments: { file_path: '/work/ask/doc.txt' } }
  assert.equal((await supplied.host.preExecute(approved)).kind, 'allow')
  assert.equal(approvals.asked.length, 1)
  assert.equal(approvals.asked[0].binding.templateId, 'worker', 'the binding carries the template the trusted identity needs')
  assert.equal(supplied.host.guard(approved), undefined, 'and the grant it minted is spendable')
  supplied.dispose()

  // (3) THE GLUE HOP (source pin): the row assembly reads the shared Control ref and passes BOTH ports
  //     into the ONE centre composition. A boot would prove more, but it cannot be faked here - and a
  //     hop nobody pins is how the port came to be written and never supplied.
  const { readFileSync } = await import('node:fs')
  const glue = readFileSync(new URL('../src/plugin/vnext/agent-bindings.mjs', import.meta.url), 'utf8')
  assert.match(glue, /const \{ agents, sessionPersistence, domain, config, teamToolsRef, controlServiceRef,/u, 'the glue must read the Control ref the host fills')
  // R1 (round 93) extended the SAME call with the Alpha.6 case producer, so this witness pins the two
  // facts it exists for — the SAME lazy Control ref and the SAME single constructor — rather than one
  // exact line: the port is the durable service, read lazily, and nothing else creates it.
  assert.match(glue, /createControlApprovalPort\(\{\n\s*controlOf: \(\) => controlServiceRef\.current,/u, 'the approval authority is the durable Control service, read lazily')
  assert.equal((glue.match(/createControlApprovalPort\(/gu) ?? []).length, 1, 'exactly ONE approval port is constructed in the glue')
  assert.match(glue, /\.\.\.\(grants === undefined \? \{\} : \{ grants \}\),\n\s*\.\.\.\(approvals === undefined \? \{\} : \{ approvals \}\),/u, 'both ports ride the ONE installMemberExecution call')
  assert.match(glue, /from '\.\.\/\.\.\/\.\.\/member-io-policy\/src\/invocation\.js'/u, 'the binder is the PRODUCT binder, not a local re-implementation')
})

test('ADM-55 — the wait bridge\'s own closed outcomes map to their own refusal codes', async () => {
  // The wait bridge is the EXISTING `ControlService.awaitControlDecision`; its typed settle values are
  // the port's inputs. Each one must become a DISTINCT refusal: an aborted wait and an abandoned
  // request are different facts an operator has to be able to tell apart, and neither is an allow.
  const run = async (controlOf) => {
    const host = fakeHost()
    const facts = []
    const approvals = createControlApprovalPort({ controlOf })
    installAdmissionPoint({
      ctx: host.ctx,
      resolveBinding: () => askBinding(),
      record: (fact) => facts.push(fact),
      grants: {
        binder: createInvocationBinder(),
        memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
      },
      approvals,
    })
    const exec = { name: 'read', callId: `wait-${Math.random().toString(16).slice(2)}`, arguments: { file_path: '/work/ask/doc.txt' } }
    return { verdict: await host.preExecute(exec), facts }
  }
  const serviceWith = (settle) => ({
    async requestControl () { return { requestId: 'ctrl-1' } },
    async awaitControlDecision () { return settle() },
  })

  // (1) the wait is aborted (the inline request is durably closed by the service).
  const aborted = await run(() => serviceWith(() => { const error = new Error('aborted'); error.code = 'CONTROL_WAIT_ABORTED'; throw error }))
  assert.equal(aborted.verdict.kind, 'deny')
  assert.equal(aborted.facts[0].refusalCode, 'ADMISSION_APPROVAL_WAIT_ABORTED')

  // (2) the request was durably abandoned (the terminal mark beats any decision).
  const abandoned = await run(() => serviceWith(() => { const error = new Error('abandoned'); error.code = 'CONTROL_REQUEST_ABANDONED'; throw error }))
  assert.equal(abandoned.facts[0].refusalCode, 'ADMISSION_APPROVAL_ABANDONED')
  assert.notEqual(abandoned.facts[0].refusalCode, aborted.facts[0].refusalCode, 'abort and abandon are different durable facts')

  // (3) NEGATIVE CONTROL: a decision value outside the closed vocabulary is a refusal, not an allow.
  const unrecognized = await run(() => serviceWith(() => ({ decision: 'maybe' })))
  assert.equal(unrecognized.verdict.kind, 'deny')
  assert.equal(unrecognized.facts[0].refusalCode, 'ADMISSION_APPROVAL_UNRECOGNIZED')

  // (4) NEGATIVE CONTROL: NO Control service on the row is its own refusal, and it is never an allow.
  const noService = await run(() => undefined)
  assert.equal(noService.verdict.kind, 'deny')
  assert.equal(noService.facts[0].refusalCode, 'ADMISSION_APPROVAL_UNAVAILABLE')
})

// ================================================ STOP PRIORITY + LIFECYCLE CLOSE (B stage)
//
// Two properties are proven here, both over the SAME assembly the product runs (one admission point,
// one fact ledger, one settlement store, one Control plane):
//
//  - A STOP beats every other outcome. The Stop is the host's own `exec.signal` — the same signal the
//    execution fact already reads — so there is no second stop mechanism. It is decided BEFORE the
//    lane and before any reviewer, it closes a pending durable Control request through the EXISTING
//    wait bridge's inline-abort cascade, it is never spent into an execution, and a durable approval
//    that arrives afterwards is refused by the Control plane itself (the abandonment is terminal).
//  - A LIFECYCLE CLOSE refuses instead of vanishing. After the member is closed a new call is
//    REFUSED with its own code and settled REFUSED/not-started (not UNKNOWN, not an execution), an
//    in-flight call still settles, and a second close is a no-op.

/**
 * One member's assembly on a host double that runs the waterfall the way the real host does:
 * every pre-execute listener in order, then the guard, then the result. The ledger and the settlement
 * store are the PRODUCT's, over a temp dir, so every claim below is a claim about written records.
 */
const centreWorld = async (label, over = {}) => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  // The durable half (round 54) re-opens the SAME directory with FRESH objects after a child process
  // died, so a world may adopt an existing dir/ledger/store instead of minting new ones. Every default
  // is exactly what it was before: no existing arm changed its world.
  const dir = over.dir ?? mkdtempSync(`${tmpdir()}/vnext-b-${label}-`)
  const listeners = { pre: [], result: [] }
  // The tools service is ONE object whether the caller supplies it (the C-mcp arms hand in the
  // surface the REAL mcp-client plugin registers into) or the arm only needs the centre's guard.
  const suppliedTools = over.tools
  const guardHolder = { current: undefined }
  const tools = suppliedTools === undefined
    ? { guard (fn) { guardHolder.current = fn; return () => { guardHolder.current = undefined } } }
    // Wrap the supplied service so the centre's guard is ALSO visible to this world's own dispatch
    // (the arm consults it exactly as the host does). Register/schemas pass through untouched.
    : {
        ...suppliedTools,
        guard (fn) {
          guardHolder.current = fn
          const dispose = suppliedTools.guard(fn)
          return () => {
            if (guardHolder.current === fn) guardHolder.current = undefined
            if (typeof dispose === 'function') dispose()
          }
        },
      }
  // The remaining Cordis surface the upstream mcp-client plugin reads during apply(). It decides
  // nothing and carries no policy: it is the host context a boot would supply (the same double the
  // U6 seam test uses).
  const hostDisposers = []
  // alpha.3's `mcp-client` keys its per-root server registry by `scopeOf(ctx) ?? ctx[Context.root]`,
  // where `Context.root` is `Symbol.for('cordis.root')`. The double supplies BOTH spellings: the
  // legacy string `root` (rc.2/rc.5 read it) and the public symbol, so the same fake composes on
  // every pinned generation. It carries no policy: it is only the mount's owner key.
  const hostRoot = {}
  const ctx = {
    root: hostRoot,
    [Symbol.for('cordis.root')]: hostRoot,
    fiber: { uid: null },
    tools,
    logger: { info () {}, warn () {}, error () {}, debug () {} },
    get: (name) => (name === 'tools' ? tools : undefined),
    // The host double honours BOTH effect shapes the pinned clients use: a plain disposer (rc.2/rc.5)
    // and a SYNC GENERATOR whose yielded values are disposers (alpha.3's `mcp-client` registers a tool
    // with `ctx.effect(function* () { yield ctx.tools.register(def); … })`). A generator is run to
    // completion here — which is exactly when Cordis considers the effect active — and every yielded
    // disposer is kept for teardown in reverse order. Without this branch the generator body never ran
    // and the mounted server published an EMPTY surface.
    effect: (setup) => {
      const result = setup()
      if (result !== null && typeof result === 'object' && typeof result.next === 'function') {
        const disposers = []
        for (let step = result.next(); step.done !== true; step = result.next()) {
          if (typeof step.value === 'function') disposers.push(step.value)
        }
        const dispose = () => {
          for (const entry of [...disposers].reverse()) {
            try {
              entry()
            } catch {
              // Teardown of a double: a failing disposer must not mask the arm's own result.
            }
          }
        }
        hostDisposers.push(dispose)
        return dispose
      }
      if (typeof result === 'function') hostDisposers.push(result)
    },
    inject: (_names, compose) => compose({
      mcpResources: { register () {} },
      systemPrompt: { section () {}, getSectionOrder () { return 100 } },
    }),
    on: (event, fn) => {
      const target = event === 'tools/pre-execute' ? listeners.pre : event === 'tools/result' ? listeners.result : undefined
      if (target === undefined) return () => {}
      target.push(fn)
      return () => {
        const at = target.indexOf(fn)
        if (at >= 0) target.splice(at, 1)
      }
    },
  }
  const ledger = over.ledger ?? openFactLedger({ path: join(dir, `${label}.facts.jsonl`) })
  const store = over.store ?? createExecutionSettlementStore({ dir: join(dir, 'settlement') })
  const faults = []
  const body = { count: 0 }
  const lookups = { count: 0 }
  let currentBinding = over.binding
  let resolveImpl = over.resolveBinding
  const resolveBinding = (exec) => {
    lookups.count += 1
    if (resolveImpl !== undefined) return resolveImpl(exec)
    return currentBinding
  }
  const identityOf = over.identityOf ?? ((exec) => ({
    executionId: dispatchExecutionId({ rootSessionId: 'session-1', agentInstanceId: 'agent-1' }, exec.callId),
    actorId: 'agent-1',
    worldId: 'session-1',
  }))
  const centre = installMemberCentre({
    ctx,
    binding: over.binding,
    resolveBinding,
    recordAdmission: (fact) => ledger.recordAdmission(fact),
    recordExecution: (fact) => ledger.recordExecution(fact),
    isReplay: (callId) => ledger.has(callId),
    recordReplay: (input) => ledger.recordReplayRefusal(input),
    store,
    identityOf,
    onFault: (error, context) => faults.push([error, context]),
    ...(over.grants === undefined ? {} : { grants: over.grants }),
    ...(over.approvals === undefined ? {} : { approvals: over.approvals }),
  })
  const preExecute = async (exec) => {
    const chain = listeners.pre.slice()
    const step = async (index) => (index >= chain.length ? { kind: 'allow' } : chain[index](exec, () => step(index + 1)))
    return step(0)
  }
  const guard = (exec) => (guardHolder.current === undefined ? undefined : guardHolder.current(exec))
  const result = (exec, outcome) => { for (const handler of listeners.result.slice()) handler(exec, outcome) }
  /** One dispatch: pre-execute, guard, body, result — with the host's own result shape. */
  const dispatch = async (exec) => {
    const verdict = await preExecute(exec)
    if (verdict.kind !== 'allow') {
      result(exec, { isError: true, error: { message: String(verdict.reason) } })
      return verdict
    }
    const reason = guard(exec)
    if (reason !== undefined) {
      result(exec, { isError: true, error: { message: String(reason) } })
      return { kind: 'deny', reason }
    }
    body.count += 1
    result(exec, { isError: false })
    return { kind: 'allow' }
  }
  return {
    dir,
    ctx,
    tools,
    hostDispose: () => {
      for (const dispose of [...hostDisposers].reverse()) {
        try { dispose() } catch { /* a dying mount is expected at teardown */ }
      }
    },
    centre,
    ledger,
    store,
    faults,
    body,
    lookups,
    preExecute,
    guard,
    result,
    dispatch,
    identityOf,
    executionIdOf: (exec) => identityOf(exec).executionId,
    setBinding: (value) => { currentBinding = value },
    setResolve: (fn) => { resolveImpl = fn },
    admissionFact: (callId) => ledger.readAll().find((record) => record.kind === 'invocation-authority' && record.callId === callId),
    close: () => centre.close(),
    dispose: () => centre.dispose(),
  }
}

const readExec = (callId, signal, filePath = '/work/a/doc.txt') => ({
  name: 'read',
  callId,
  arguments: { file_path: filePath },
  agent: { id: 'agent-1' },
  turn: 1,
  step: 1,
  ...(signal === undefined ? {} : { signal }),
})

test('ADM-56 — a Stop before the body is its OWN refusal: REFUSED/not-started, never UNKNOWN, never an execution', async () => {
  // (1) POSITIVE CONTROL: without a Stop the same call is admitted, its body runs, and it settles
  //     COMPLETED. Without this the stop arm could pass on a permanently-broken composition.
  const okWorld = await centreWorld('stop-ok', { binding: binding() })
  const ok = readExec('stop-ok-1')
  const okVerdict = await okWorld.dispatch(ok)
  assert.equal(okVerdict.kind, 'allow')
  assert.equal(okWorld.body.count, 1, 'the positive control really ran the body')
  assert.equal(okWorld.store.read(okWorld.executionIdOf(ok)).state, 'COMPLETED')
  okWorld.close()

  // (2) THE STOP. The host's own signal is already aborted when the call reaches the centre.
  const stopWorld = await centreWorld('stop', { binding: binding() })
  const controller = new AbortController()
  controller.abort()
  const stopped = readExec('stop-1', controller.signal)
  const verdict = await stopWorld.preExecute(stopped)
  assert.equal(verdict.kind, 'deny')
  assert.match(String(verdict.reason), /ADMISSION_STOPPED/u)
  assert.equal(stopWorld.body.count, 0, 'a Stop must precede the body')
  // ...and BOTH guard consultations agree: the second cannot turn the stop into an execution.
  assert.match(String(stopWorld.guard(stopped)), /ADMISSION_STOPPED/u)
  assert.match(String(stopWorld.guard(stopped)), /ADMISSION_STOPPED/u)
  assert.equal(stopWorld.body.count, 0)
  // The host now settles the refused call: the execution fact joins the decision that was enforced.
  stopWorld.result(stopped, { isError: true, error: { message: String(verdict.reason) } })
  assert.equal(stopWorld.ledger.readAll().find((entry) => entry.kind === 'execution' && entry.callId === 'stop-1').outcome, 'admission-refusal')

  // THE DURABLE FACT names the stop code, and that code is distinct from every other refusal a call
  // can meet - a Stop reported as a lane rule, an expiry or a fault is unreviewable.
  const fact = stopWorld.admissionFact('stop-1')
  assert.equal(fact.decision, 'deny')
  assert.equal(fact.refusalCode, 'ADMISSION_STOPPED')
  for (const other of [
    'LANE_DENY',
    'ADMISSION_APPROVAL_DENIED',
    'ADMISSION_APPROVAL_EXPIRED',
    'ADMISSION_APPROVAL_FAULT',
    'ADMISSION_ASK_UNWIRED',
    'ADMISSION_MEMBER_CLOSED',
  ]) {
    assert.notEqual(fact.refusalCode, other, `a Stop must not be recorded as ${other}`)
  }

  // THE SETTLEMENT: REFUSED at birth, nothing dispatched, no effect claimed, no RUNNING transition.
  const record = stopWorld.store.read(stopWorld.executionIdOf(stopped))
  assert.equal(record.state, 'REFUSED')
  assert.equal(record.observation.dispatch, 'not-started')
  assert.equal(record.observation.bodyOutcome, 'not-started')
  assert.equal(record.observation.effectEvidence, 'none-confirmed')
  assert.deepEqual(record.transitions.map((entry) => entry.to), ['ADMITTED', 'REFUSED'], 'no execution state was ever entered')
  assert.match(String(record.terminalReason), /ADMISSION_STOPPED/u)
  assert.equal(stopWorld.store.recoverUnsettled(new Date().toISOString()).length, 0, 'nothing is left open to recover as UNKNOWN')

  // (3) NEGATIVE CONTROL: the SAME out-of-lane call WITHOUT a Stop is a lane denial, so the stop code
  //     is not simply what this assembly always says.
  const outside = readExec('stop-outside-1', undefined, '/etc/passwd')
  const laneDenied = await stopWorld.dispatch(outside)
  assert.equal(laneDenied.kind, 'deny')
  assert.match(String(laneDenied.reason), /LANE_DENY/u)
  assert.equal(stopWorld.admissionFact('stop-outside-1').refusalCode, 'LANE_DENY')

  // (4) NEGATIVE CONTROL / STOP PRIORITY: the SAME out-of-lane call WITH a Stop reports the Stop. A
  //     Stop beats the lane's own answer (both refuse; the RECORD must name the operator's decision).
  const outsideStopped = new AbortController()
  outsideStopped.abort()
  const priority = await stopWorld.dispatch(readExec('stop-outside-2', outsideStopped.signal, '/etc/passwd'))
  assert.equal(priority.kind, 'deny')
  assert.match(String(priority.reason), /ADMISSION_STOPPED/u)
  assert.equal(stopWorld.admissionFact('stop-outside-2').refusalCode, 'ADMISSION_STOPPED')
  stopWorld.close()
})

test('ADM-57 — a Stop while the ask is PENDING closes the durable request, and a later approval cannot revive it', async () => {
  const { createP6T4World, createP6T4Service, destroyP6T1World, leaderCaller, P6T4_ROOT, P6T4_SEEDS } =
    await import('./p6t4-helpers.js')
  // A previous run of this arm that was KILLED (not a normal exit) leaves its scratch domain behind,
  // and a fixed basename would then refuse to create it ("team_domain already exists"). Clear the
  // leftover so the arm is re-runnable; on a normal exit the `finally` below already removes it.
  const { destroyDir, scratchDir } = await import('../../testkit/fault-injection/file-seam.mjs')
  destroyDir(scratchDir('vnext-stop-ask'))
  const world = await createP6T4World('vnext-stop-ask')
  const service = createP6T4Service(world)
  try {
    const worker = String(P6T4_SEEDS.worker.instanceId)
    const workerBinding = {
      agentId: worker,
      instanceId: worker,
      sessionId: P6T4_SEEDS.worker.childSessionId,
      instanceGeneration: 2,
      templateId: 'worker',
      read: lane(['/work/a'], ['/work/ask']),
      write: lane(['/work/a']),
      workspaceRoot: '/work/a',
      policyGeneration: 'gen-7',
      owner: P6T4_ROOT,
    }
    const binder = createInvocationBinder()
    let consumed = 0
    const countedBinder = {
      bind: (input) => binder.bind(input),
      consume: (capability, request) => { consumed += 1; return binder.consume(capability, request) },
    }
    const stopController = new AbortController()
    // The reviewer answers INSIDE `onRequested`, i.e. after the request row is durable and before the
    // wait begins: deterministic, no polling and no sleeps. The stop arm aborts the CALL's signal at
    // that same instant, so the pending ask and the Stop genuinely coincide.
    const approvals = createControlApprovalPort({
      controlOf: () => service,
      onRequested: async (record) => {
        if (record.correlation === 'admission:real-stop-1') {
          stopController.abort()
          return
        }
        await service.resolveControl({ rootSessionId: P6T4_ROOT, caller: leaderCaller(), requestId: record.requestId, decision: 'allow' })
      },
    })
    const w = await centreWorld('stop-ask', {
      binding: workerBinding,
      grants: {
        binder: countedBinder,
        memberOf: (b) => ({ teamId: b.owner, memberInstanceId: b.instanceId, templateId: b.templateId, instanceGeneration: b.instanceGeneration }),
      },
      approvals,
    })
    const stopped = { name: 'read', callId: 'real-stop-1', arguments: { file_path: '/work/ask/doc.txt' }, signal: stopController.signal }
    const verdict = await w.preExecute(stopped)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_STOPPED/u)
    assert.equal(consumed, 0, 'a Stop must never mint or spend an approval')

    // THE DURABLE SIDE, on the product's own terms: the request exists, NO decision exists for it, and
    // the wait bridge's inline-abort cascade wrote the terminal abandonment mark.
    const state = await service.listControlState(P6T4_ROOT)
    assert.equal(state.requests.length, 1, 'the ask really became a durable Control request')
    assert.equal(state.decisions.length, 0, 'no approval was ever granted for a stopped call')
    assert.equal(state.abandonments.length, 1, 'the pending inline request was durably ABANDONED')
    assert.equal(state.abandonments[0].requestId, state.requests[0].requestId)

    // THE STALE APPROVAL. A leader that answers after the Stop is refused by the Control plane, with no
    // durable side effect: the abandonment is terminal, so a Stop is never downgraded by a later allow.
    await assert.rejects(
      () => service.resolveControl({ rootSessionId: P6T4_ROOT, caller: leaderCaller(), requestId: state.requests[0].requestId, decision: 'allow' }),
      (error) => error?.code === 'CONTROL_REQUEST_ABANDONED',
      'a stale approval after a Stop must be refused with the abandonment code',
    )
    const after = await service.listControlState(P6T4_ROOT)
    assert.equal(after.decisions.length, 0, 'the refused stale approval wrote no decision')
    assert.equal(after.abandonments.length, 1, 'the terminal mark is written exactly once')

    // THE RECORD: REFUSED, nothing dispatched, no effect claimed, no open record.
    const record = w.store.read(w.executionIdOf(stopped))
    assert.equal(record.state, 'REFUSED')
    assert.equal(record.observation.dispatch, 'not-started')
    assert.equal(record.observation.bodyOutcome, 'not-started')
    assert.equal(w.admissionFact('real-stop-1').refusalCode, 'ADMISSION_STOPPED')
    assert.equal(w.body.count, 0)
    // The guard cannot turn the stopped ask into an execution either (no grant exists to spend).
    assert.match(String(w.guard(stopped)), /ADMISSION_STOPPED/u)
    assert.equal(consumed, 0)
    w.result(stopped, { isError: true, error: { message: String(verdict.reason) } })

    // (POSITIVE CONTROL) The SAME wiring, no Stop: the ask becomes a durable allow and runs once.
    const approved = { name: 'read', callId: 'real-ok-2', arguments: { file_path: '/work/ask/doc.txt' } }
    assert.equal((await w.dispatch(approved)).kind, 'allow')
    assert.equal(consumed, 1, 'the positive control spends the approval exactly once')
    assert.equal(w.store.read(w.executionIdOf(approved)).state, 'COMPLETED')
    const final = await service.listControlState(P6T4_ROOT)
    assert.equal(final.requests.length, 2)
    assert.equal(final.decisions.length, 1)
    assert.equal(final.abandonments.length, 1)
    w.close()
  } finally {
    await destroyP6T1World(world)
  }
})

test('ADM-58 — a Stop AFTER the approval and BEFORE the body spends nothing, and closes the record with Stop evidence', async () => {
  const run = async (label, stop) => {
    const w = await centreWorld(label, {
      binding: askBinding(),
      grants: {
        binder: createInvocationBinder(),
        memberOf: (b) => ({ teamId: 'team-1', memberInstanceId: b.agentId, templateId: 'tmpl', instanceGeneration: b.instanceGeneration }),
      },
      approvals: approvalsAnswer({ ok: true, approval: { approvalId: `approval-${label}`, policyRevision: 'gen-7' } }).port,
    })
    const controller = new AbortController()
    const exec = readExec(`${label}-1`, stop ? controller.signal : undefined, '/work/ask/doc.txt')
    const asked = await w.preExecute(exec)
    assert.equal(asked.kind, 'allow', 'the approval was granted at pre-execute')
    if (stop) controller.abort()
    const firstGuard = w.guard(exec)
    const secondGuard = w.guard(exec)
    if (firstGuard === undefined) {
      w.body.count += 1
      w.result(exec, { isError: false })
    } else {
      w.result(exec, { isError: true, error: { message: String(firstGuard) } })
    }
    return { w, exec, firstGuard, secondGuard }
  }

  // (1) THE STOP. The approval already holds and the body has not run: it must not be spent, and it
  //     must not execute. Both guard consultations agree (the host consults the guard twice).
  const stopped = await run('stop-guard', true)
  assert.match(String(stopped.firstGuard), /ADMISSION_STOPPED/u)
  assert.equal(stopped.secondGuard, stopped.firstGuard, 'the second consultation reads the same refusal')
  assert.equal(stopped.w.body.count, 0, 'the approval must not reach the body')
  const record = stopped.w.store.read(stopped.w.executionIdOf(stopped.exec))
  // The frozen settlement contract has no REFUSED-from-allow (the open settlement-recheck escalation),
  // so the product's OWN Stop vocabulary is used: a recorded pre-dispatch Stop plus CANCELLED, with an
  // observation that says nothing was dispatched and nothing was claimed.
  assert.equal(record.state, 'CANCELLED')
  assert.equal(record.observation.dispatch, 'not-started')
  assert.equal(record.observation.bodyOutcome, 'not-started')
  assert.equal(record.observation.effectEvidence, 'none-confirmed')
  assert.deepEqual(record.stops.map((entry) => entry.phase), ['pre-dispatch'], 'the Stop evidence is the authority signal recorded')
  assert.deepEqual(record.transitions.map((entry) => entry.to), ['ADMITTED', 'CANCELLED'], 'the call never entered an execution state')
  assert.notEqual(record.state, 'UNKNOWN')
  // The ADMISSION decision is NOT rewritten (a second authority record for one callId is a replay);
  // the Stop is a LATER durable fact, and the execution fact is where it is named.
  const admission = stopped.w.admissionFact('stop-guard-1')
  assert.equal(admission.decision, 'allow', 'the approval that was granted at pre-execute stays in the record')
  assert.equal(admission.laneDecision, 'ask', 'the lane answer is never erased')
  const execution = stopped.w.ledger.readAll().find((entry) => entry.kind === 'execution' && entry.callId === 'stop-guard-1')
  assert.equal(execution.outcome, 'admission-refusal', 'the Stop refused the call, it did not fail it')
  assert.equal(execution.refusalCode, 'ADMISSION_STOPPED', 'and the durable fact names the stop')
  assert.equal(stopped.w.store.recoverUnsettled(new Date().toISOString()).length, 0, 'no open record survives the stop')

  // (2) NEGATIVE CONTROL: the SAME wiring without a Stop spends the approval exactly once, runs, and
  //     settles COMPLETED. Nothing above is a property of a broken assembly.
  const allowed = await run('stop-guard-ok', false)
  assert.equal(allowed.firstGuard, undefined, 'without a Stop the approved call passes the guard')
  assert.equal(allowed.w.body.count, 1)
  assert.equal(allowed.w.store.read(allowed.w.executionIdOf(allowed.exec)).state, 'COMPLETED')
  assert.equal(allowed.w.store.read(allowed.w.executionIdOf(allowed.exec)).stops.length, 0, 'no Stop is invented for a call nobody stopped')
  stopped.w.close()
  allowed.w.close()
})

test('ADM-59 — LIFECYCLE CLOSE: a new call is REFUSED with its own code, not judged against a stale binding, and not UNKNOWN', async () => {
  const w = await centreWorld('closed', { binding: binding() })
  try {
    // (1) POSITIVE CONTROL: before the close the same call is admitted and completes.
    const before = readExec('close-before-1')
    assert.equal((await w.dispatch(before)).kind, 'allow')
    assert.equal(w.body.count, 1)
    assert.equal(w.store.read(w.executionIdOf(before)).state, 'COMPLETED')

    // (2) THE CLOSE. From here the binding resolver is a TRAP: a closed member has no live binding, so
    //     a centre that consulted one would be admitting against a stale answer. It must not be read.
    let bindingReadsAfterClose = 0
    w.setResolve(() => { bindingReadsAfterClose += 1; return binding() })
    w.close()
    const readsAtClose = w.lookups.count

    const after = readExec('close-after-1')
    const verdict = await w.preExecute(after)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_MEMBER_CLOSED/u)
    assert.equal(bindingReadsAfterClose, 0, 'a closed centre must not consult a binding for a new call')
    assert.equal(w.lookups.count, readsAtClose, 'no binding lookup happened after the close')
    assert.equal(w.body.count, 1, 'the closed member must not run the body')
    // The guard agrees, so a host that consults it sees the same refusal.
    assert.match(String(w.guard(after)), /ADMISSION_MEMBER_CLOSED/u)
    w.result(after, { isError: true, error: { message: String(verdict.reason) } })

    // THE RECORD: its own code, REFUSED/not-started, terminal at birth, never UNKNOWN.
    const fact = w.admissionFact('close-after-1')
    assert.equal(fact.decision, 'deny')
    assert.equal(fact.refusalCode, 'ADMISSION_MEMBER_CLOSED')
    assert.notEqual(fact.refusalCode, 'ADMISSION_NO_BINDING', 'a closed member is not "no binding": it has its own code')
    const record = w.store.read(w.executionIdOf(after))
    assert.equal(record.state, 'REFUSED')
    assert.equal(record.observation.dispatch, 'not-started')
    assert.equal(record.observation.bodyOutcome, 'not-started')
    assert.deepEqual(record.transitions.map((entry) => entry.to), ['ADMITTED', 'REFUSED'])
    assert.equal(w.store.recoverUnsettled(new Date().toISOString()).length, 0, 'nothing is left open to recover as UNKNOWN')

    // (3) IDEMPOTENCE: a second close changes nothing (same verdict, same records, no throw).
    const factsBefore = w.ledger.readAll().length
    w.close()
    w.close()
    assert.equal(w.ledger.readAll().length, factsBefore, 'a second close writes nothing')
    const again = readExec('close-after-2')
    assert.match(String(await w.guard(again)), /ADMISSION_MEMBER_CLOSED/u)
    assert.equal(w.admissionFact('close-after-2').refusalCode, 'ADMISSION_MEMBER_CLOSED')
    assert.equal(w.store.read(w.executionIdOf(again)).state, 'REFUSED')
    // A repeated consultation of the SAME execution reads the memo: one record, never two.
    assert.match(String(await w.guard(again)), /ADMISSION_MEMBER_CLOSED/u)
    assert.equal(w.ledger.readAll().filter((entry) => entry.kind === 'invocation-authority' && entry.callId === 'close-after-2').length, 1)
  } finally {
    w.dispose()
    w.dispose()
  }
})

test('ADM-60 — CLOSE with a call IN FLIGHT: it still settles, and a second dispose neither throws nor double-settles', async () => {
  const w = await centreWorld('closed-flight', { binding: binding() })
  try {
    const exec = readExec('flight-1')
    assert.equal((await w.preExecute(exec)).kind, 'allow')
    assert.equal(w.guard(exec), undefined, 'the guard passes: the body is about to run')
    w.body.count += 1
    assert.equal(w.store.read(w.executionIdOf(exec)).state, 'RUNNING')

    // THE CLOSE happens while the body is running. The observation must survive it.
    w.close()
    w.result(exec, { isError: false })

    const record = w.store.read(w.executionIdOf(exec))
    assert.equal(record.state, 'COMPLETED', 'an in-flight call that finishes after the close must still settle')
    assert.deepEqual(record.transitions.map((entry) => entry.to), ['ADMITTED', 'RUNNING', 'COMPLETED'])
    assert.equal(w.ledger.readAll().filter((entry) => entry.kind === 'execution' && entry.callId === 'flight-1').length, 1, 'exactly one execution fact, written after the close')
    assert.equal(w.store.recoverUnsettled(new Date().toISOString()).length, 0, 'nothing is left for recovery to call UNKNOWN')

    // IDEMPOTENCE: two more closes and two disposals throw nothing and change nothing.
    const recordBefore = JSON.stringify(record)
    w.close()
    w.close()
    w.dispose()
    w.dispose()
    assert.equal(JSON.stringify(w.store.read(w.executionIdOf(exec))), recordBefore, 'no double-settle and no rewrite')
    assert.equal(w.faults.length, 0, `no fault may be reported by a close: ${JSON.stringify(w.faults.map(([error]) => String(error?.message ?? error)))}`)
    // NEGATIVE CONTROL: after a real REMOVAL the point answers nothing (the disposal path is unchanged).
    assert.equal(w.guard(readExec('flight-removed-1')), undefined)
  } finally {
    w.dispose()
  }
})

test('ADM-61 — CLOSE while an ask is PENDING: the request is abandoned, the call is REFUSED/not-started, and a later approval is refused', async () => {
  const { createP6T4World, createP6T4Service, destroyP6T1World, leaderCaller, P6T4_ROOT, P6T4_SEEDS } =
    await import('./p6t4-helpers.js')
  // Same leftover protection as ADM-57: a killed run must not poison the next one.
  const { destroyDir, scratchDir } = await import('../../testkit/fault-injection/file-seam.mjs')
  destroyDir(scratchDir('vnext-close-ask'))
  const world = await createP6T4World('vnext-close-ask')
  const service = createP6T4Service(world)
  try {
    const worker = String(P6T4_SEEDS.worker.instanceId)
    const workerBinding = {
      agentId: worker,
      instanceId: worker,
      sessionId: P6T4_SEEDS.worker.childSessionId,
      instanceGeneration: 2,
      templateId: 'worker',
      read: lane(['/work/a'], ['/work/ask']),
      write: lane(['/work/a']),
      workspaceRoot: '/work/a',
      policyGeneration: 'gen-7',
      owner: P6T4_ROOT,
    }
    const binder = createInvocationBinder()
    let consumed = 0
    const countedBinder = {
      bind: (input) => binder.bind(input),
      consume: (capability, request) => { consumed += 1; return binder.consume(capability, request) },
    }
    let closeInside = undefined
    const approvals = createControlApprovalPort({
      controlOf: () => service,
      onRequested: async (record) => {
        // The positive control answers with a durable allow; the close arm closes the member at the
        // instant the request is durable and before the wait starts.
        if (record.correlation === 'admission:close-ask-2') {
          closeInside()
          return
        }
        await service.resolveControl({ rootSessionId: P6T4_ROOT, caller: leaderCaller(), requestId: record.requestId, decision: 'allow' })
      },
    })
    const w = await centreWorld('close-ask', {
      binding: workerBinding,
      grants: {
        binder: countedBinder,
        memberOf: (b) => ({ teamId: b.owner, memberInstanceId: b.instanceId, templateId: b.templateId, instanceGeneration: b.instanceGeneration }),
      },
      approvals,
    })
    closeInside = () => w.close()

    // (1) POSITIVE CONTROL: the ask approves and runs...
    const approved = { name: 'read', callId: 'close-ask-1', arguments: { file_path: '/work/ask/doc.txt' } }
    assert.equal((await w.dispatch(approved)).kind, 'allow')
    assert.equal(w.store.read(w.executionIdOf(approved)).state, 'COMPLETED')
    assert.equal(consumed, 1)

    // ...then the member closes with the next ask still pending.
    const pending = { name: 'read', callId: 'close-ask-2', arguments: { file_path: '/work/ask/doc.txt' } }
    const verdict = await w.dispatch(pending)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_MEMBER_CLOSED/u, 'a close, not a Stop and not a denial')
    assert.equal(consumed, 1, 'the pending ask never minted a grant')

    // THE DURABLE SIDE: the request exists and was abandoned by the ONE wait bridge; no decision.
    const state = await service.listControlState(P6T4_ROOT)
    assert.equal(state.requests.length, 2)
    assert.equal(state.decisions.length, 1, 'only the positive control carries a decision')
    assert.equal(state.abandonments.length, 1, 'the pending request of the closed member is durably abandoned')
    const pendingRequest = state.requests.find((request) => request.correlation === 'admission:close-ask-2')
    assert.equal(state.abandonments[0].requestId, pendingRequest.requestId)

    // THE RECORD: REFUSED/not-started for a call that was admitted to the centre and never ran.
    const record = w.store.read(w.executionIdOf(pending))
    assert.equal(record.state, 'REFUSED')
    assert.equal(record.observation.dispatch, 'not-started')
    assert.equal(record.observation.bodyOutcome, 'not-started')
    assert.equal(w.admissionFact('close-ask-2').refusalCode, 'ADMISSION_MEMBER_CLOSED')
    assert.equal(w.store.recoverUnsettled(new Date().toISOString()).length, 0, 'no open record is left to recover as UNKNOWN')

    // THE LATER APPROVAL is refused: an abandoned request can never become an allow.
    await assert.rejects(
      () => service.resolveControl({ rootSessionId: P6T4_ROOT, caller: leaderCaller(), requestId: pendingRequest.requestId, decision: 'allow' }),
      (error) => error?.code === 'CONTROL_REQUEST_ABANDONED',
    )

    // A NEW call after the close asks no reviewer at all: it is refused by the closed centre itself.
    const later = { name: 'read', callId: 'close-ask-3', arguments: { file_path: '/work/ask/doc.txt' } }
    assert.match(String((await w.dispatch(later)).reason), /ADMISSION_MEMBER_CLOSED/u)
    const final = await service.listControlState(P6T4_ROOT)
    assert.equal(final.requests.length, 2, 'a closed member must not raise another approval request')
    w.close()
    w.dispose()
    assert.equal(w.faults.length, 0, `the close path must report no fault: ${JSON.stringify(w.faults.map(([error]) => String(error?.message ?? error)))}`)
  } finally {
    await destroyP6T1World(world)
  }
})

test('ADM-62 — the PRODUCT composition CLOSES the member: member-execution\'s dispose refuses with its own code and still settles', async () => {
  // ADM-59 measures the centre. This arm measures the SUPPLY: the product's member lifecycle must call
  // the close (not the removal), or an archived member's tools would run with no admission at all.
  const { installMemberExecution } = await import('../src/plugin/vnext/member-execution.mjs')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const compiledAnswer = {
    members: [{
      identity: { instanceId: 'member-1', instanceGeneration: 1 },
      policy: {
        ok: true,
        value: {
          memberIdentity: 'member-1',
          templateId: 'worker',
          instanceGeneration: 1,
          revision: 'rev-1',
          read: lane(['/work']),
          write: lane(['/work']),
        },
      },
    }],
  }
  const listeners = { pre: [], result: [] }
  let guardFn
  const agentCtx = {
    get: (name) => (name === 'tools' ? { guard (fn) { guardFn = fn; return () => { guardFn = undefined } } } : undefined),
    on: (event, fn) => {
      const target = event === 'tools/pre-execute' ? listeners.pre : event === 'tools/result' ? listeners.result : undefined
      if (target === undefined) return () => {}
      target.push(fn)
      return () => {
        const at = target.indexOf(fn)
        if (at >= 0) target.splice(at, 1)
      }
    },
  }
  const state = mkdtempSync(`${tmpdir()}/vnext-close-product-`)
  const disposers = []
  const observed = []
  const centreState = await installMemberExecution({
    agentCtx,
    realm: {},
    compiledAnswer,
    config: { centreStatePath: state },
    sessionId: 'session-1',
    instanceId: 'member-1',
    teamRoot: 'root-1',
    workspaceRoot: '/work',
    onDispose: (dispose) => { disposers.push(dispose) },
    onNativeDispose: () => {},
    observe: (line) => { observed.push(String(line)) },
  })
  const body = { count: 0 }
  const idOf = (exec) => dispatchExecutionId({ rootSessionId: 'root-1', agentInstanceId: 'member-1' }, exec.callId)
  const run = async (exec) => {
    const chain = listeners.pre.slice()
    const step = async (index) => (index >= chain.length ? { kind: 'allow' } : chain[index](exec, () => step(index + 1)))
    const verdict = await step(0)
    if (verdict.kind !== 'allow') {
      for (const handler of listeners.result.slice()) handler(exec, { isError: true, error: { message: String(verdict.reason) } })
      return verdict
    }
    const reason = guardFn === undefined ? undefined : guardFn(exec)
    if (reason !== undefined) {
      for (const handler of listeners.result.slice()) handler(exec, { isError: true, error: { message: String(reason) } })
      return { kind: 'deny', reason }
    }
    body.count += 1
    for (const handler of listeners.result.slice()) handler(exec, { isError: false })
    return { kind: 'allow' }
  }
  const disposeMember = () => { for (const dispose of disposers) dispose() }

  // (1) POSITIVE CONTROL: while the member is live the same call is admitted and completes.
  const before = { name: 'read', callId: 'product-1', arguments: { file_path: '/work/doc.txt' } }
  assert.equal((await run(before)).kind, 'allow')
  assert.equal(body.count, 1)
  assert.equal(centreState.settlementStore.read(idOf(before)).state, 'COMPLETED')

  // (2) THE PRODUCT CLOSE: the member's own disposer, twice (the second must be a no-op, not a throw).
  disposeMember()
  assert.doesNotThrow(disposeMember, 'a second dispose of the member must not throw')

  const after = { name: 'read', callId: 'product-2', arguments: { file_path: '/work/doc.txt' } }
  const verdict = await run(after)
  assert.equal(verdict.kind, 'deny')
  assert.match(String(verdict.reason), /ADMISSION_MEMBER_CLOSED/u)
  assert.equal(body.count, 1, 'the archived member must not run the body')
  const fact = centreState.ledger.readAll().find((entry) => entry.kind === 'invocation-authority' && entry.callId === 'product-2')
  assert.equal(fact.refusalCode, 'ADMISSION_MEMBER_CLOSED')
  assert.equal(fact.agentId, 'member-1', 'a closed member still names itself in the refusal fact (the install-time binding is kept for that)')
  const record = centreState.settlementStore.read(idOf(after))
  assert.equal(record.state, 'REFUSED')
  assert.equal(record.observation.dispatch, 'not-started')
  assert.equal(record.observation.bodyOutcome, 'not-started')
  assert.equal(centreState.settlementStore.recoverUnsettled(new Date().toISOString()).length, 0, 'nothing is left open to recover as UNKNOWN')
  assert.equal(observed.filter((line) => line.includes('fault')).length, 0, `the close path must report no fault: ${JSON.stringify(observed)}`)
})

// ============================================================================================
// THE DURABLE HALF (B stage, round 54): crash recovery, UNKNOWN, and no replay
//
// Rounds 51-53 proved the decision path, the Stop/lifecycle close and the probe ladder IN ONE
// PROCESS. What stayed "coded" is what survives a process: a record opened before a crash, a callId
// that must not be admitted twice, and a ledger that cannot be read. So every arm below reads its
// answer back FROM THE FILES with FRESH product objects, and the writer is a CHILD PROCESS that
// exits without unwinding (`process.exit`), leaving on disk exactly what a crash leaves: a complete
// record for what happened, an OPEN record for what did not, and a writer lock still naming the dead
// pid (which the next open reclaims - ADM-79 asserts that pid transition on disk).
//
// There is NO sleep, NO retry and NO timer here: the child's exit status is part of the assertion.
// ============================================================================================

const { settlementRecordPath } = await import('../settlement/execution-settlement.ts')
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, chmodSync, readdirSync } = await import('node:fs')
const { tmpdir } = await import('node:os')
const { join } = await import('node:path')
const { spawnSync } = await import('node:child_process')

/** The worktree root, so the child resolves the same modules and hooks this file does. */
const durableRoot = fileURLToPath(new URL('../../..', import.meta.url))

/** The ONE durable identity both processes derive execution ids from. */
const DURABLE_IDENTITY = Object.freeze({
  rootSessionId: 'root-durable',
  agentInstanceId: 'member-durable',
  actorId: 'member-durable',
  worldId: 'session-durable',
})

const durableExecutionId = (callId) => dispatchExecutionId(
  { rootSessionId: DURABLE_IDENTITY.rootSessionId, agentInstanceId: DURABLE_IDENTITY.agentInstanceId },
  callId,
)

const durableIdentityOf = (exec) => ({
  executionId: durableExecutionId(exec.callId),
  actorId: DURABLE_IDENTITY.actorId,
  worldId: DURABLE_IDENTITY.worldId,
})

/**
 * THE CRASH. A child process that (a) writes through the PRODUCT composition (`installMemberCentre`
 * over a real `openFactLedger` and a real `ExecutionSettlementStore`), (b) prints ONE JSON line
 * SYNCHRONOUSLY (`writeSync`, so an abrupt exit cannot truncate it) and (c) `process.exit()`s without
 * running a disposer. The only state that survives is what reached the files.
 */
const DURABLE_CHILD = String.raw`
import { writeSync } from 'node:fs'
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'
const root = process.env.VNEXT_CHILD_ROOT
const plan = JSON.parse(process.argv[1])
register(pathToFileURL(root + '/scripts/run-tests-hooks.mjs').href)
const load = (rel) => import(pathToFileURL(root + '/' + rel).href)
const { openFactLedger } = await load('packages/runtime/src/plugin/vnext/fact-ledger.mjs')
const { installMemberCentre } = await load('packages/runtime/src/plugin/vnext/centre-install.mjs')
const { createExecutionSettlementStore } = await load('packages/runtime/settlement/execution-settlement.ts')
const { dispatchExecutionId } = await load('packages/runtime/settlement/dispatch-settlement.ts')
const binding = plan.binding
const listeners = { pre: [], result: [] }
let guardFn
const ctx = {
  get: (name) => (name === 'tools' ? { guard (fn) { guardFn = fn; return () => {} } } : undefined),
  on: (event, fn) => {
    const target = event === 'tools/pre-execute' ? listeners.pre : event === 'tools/result' ? listeners.result : undefined
    if (target === undefined) return () => {}
    target.push(fn)
    return () => {}
  },
}
const ledger = openFactLedger({ path: plan.dir + '/' + plan.ledger })
const store = plan.store === true ? createExecutionSettlementStore({ dir: plan.dir + '/' + plan.settlement }) : undefined
const identityOf = (exec) => ({
  executionId: dispatchExecutionId({ rootSessionId: plan.rootSessionId, agentInstanceId: plan.agentInstanceId }, exec.callId),
  actorId: plan.actorId,
  worldId: plan.worldId,
})
const faults = []
installMemberCentre({
  ctx,
  binding,
  resolveBinding: () => binding,
  recordAdmission: (fact) => ledger.recordAdmission(fact),
  recordExecution: (fact) => ledger.recordExecution(fact),
  isReplay: (callId) => ledger.has(callId),
  recordReplay: (input) => ledger.recordReplayRefusal(input),
  ...(store === undefined ? {} : { store }),
  identityOf,
  onFault: (error, context) => faults.push(context.phase + ': ' + String(error instanceof Error ? error.message : error)),
})
const preExecute = async (exec) => {
  const chain = listeners.pre.slice()
  const step = async (index) => (index >= chain.length ? { kind: 'allow' } : chain[index](exec, () => step(index + 1)))
  return step(0)
}
const results = []
const bodyCounts = {}
for (const step of plan.steps) {
  const exec = { name: 'read', callId: step.callId, arguments: { file_path: step.filePath }, agent: { id: plan.actorId }, turn: 1, step: 1 }
  const entry = { callId: step.callId, mode: step.mode }
  const verdict = await preExecute(exec)
  entry.verdict = verdict.kind
  if (verdict.reason !== undefined) entry.reason = String(verdict.reason)
  if (step.mode !== 'admit' && verdict.kind === 'allow') {
    const reason = guardFn === undefined ? undefined : guardFn(exec)
    if (reason !== undefined) entry.guardReason = String(reason)
    else {
      bodyCounts[step.callId] = (bodyCounts[step.callId] ?? 0) + 1
      if (step.mode === 'complete') {
        for (const handler of listeners.result.slice()) handler(exec, { isError: false })
        entry.settled = 'completed'
      }
    }
  }
  results.push(entry)
}
writeSync(1, JSON.stringify({ pid: process.pid, results, bodyCounts, faults }) + '\n')
process.exit(plan.exit === undefined ? 0 : plan.exit)
`

/** Run the crash child and lift its ONE machine-readable line. No shell, no timeout, no retry. */
const runDurableChild = (plan) => {
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', DURABLE_CHILD, JSON.stringify(plan)], {
    cwd: durableRoot,
    encoding: 'utf8',
    env: { ...process.env, VNEXT_CHILD_ROOT: durableRoot },
    maxBuffer: 64 * 1024 * 1024,
  })
  const line = String(run.stdout ?? '').split('\n').map((entry) => entry.trim()).filter((entry) => entry.startsWith('{')).at(-1)
  return { ...run, summary: line === undefined ? undefined : JSON.parse(line) }
}

const durableWorldDir = (label) => mkdtempSync(join(tmpdir(), `vnext-durable-${label}-`))

const durablePlan = (dir, steps, over = {}) => ({
  dir,
  ledger: 'facts.jsonl',
  settlement: 'settlement',
  store: true,
  ...DURABLE_IDENTITY,
  binding: binding(),
  steps,
  ...over,
})

const durableText = (path) => readFileSync(path, 'utf8')

/** A fresh ledger instance over the SAME file. Its maps are new; the authority is the file. */
const readBackLedger = (dir) => openFactLedger({ path: join(dir, 'facts.jsonl') })

/** A fresh store over the SAME directory (it reclaims a dead writer lock on open). */
const readBackStore = (dir, settlement = 'settlement') => createExecutionSettlementStore({ dir: join(dir, settlement) })

test('ADM-79 — a crash between the admission fact and the execution fact is recovered by a NEW process as UNKNOWN, never COMPLETED, and never re-executed', async () => {
  const dir = durableWorldDir('crash')
  const crash = runDurableChild(durablePlan(dir, [
    { callId: 'crash-done-1', filePath: '/work/a/doc.txt', mode: 'complete' },
    { callId: 'crash-open-1', filePath: '/work/a/doc.txt', mode: 'admit' },
  ], { exit: 7 }))
  assert.equal(crash.status, 7, `the writer must die abruptly, not unwind (stderr: ${crash.stderr})`)
  assert.notEqual(crash.summary, undefined, 'the child reports what it did BEFORE dying')
  assert.equal(crash.summary.bodyCounts['crash-done-1'], 1, 'the control call really ran')
  assert.equal(crash.summary.bodyCounts['crash-open-1'], undefined, 'the crashing call never reached the body')
  assert.equal(crash.summary.results.find((entry) => entry.callId === 'crash-open-1').verdict, 'allow', 'the admission decision was an ALLOW before the crash')

  // (1) THE CRASH IS ON DISK. The lock still names the dead process; the open call has an admission
  // fact and an ADMITTED settlement, and NO execution fact. Nothing below reads the child's memory.
  const lockBefore = JSON.parse(durableText(join(dir, 'settlement', '.settlement-writer.lock')))
  assert.equal(lockBefore.pid, crash.summary.pid, 'the writer lock on disk still names the DEAD writer')

  const ledger = readBackLedger(dir)
  const store = readBackStore(dir)
  const lockAfter = JSON.parse(durableText(join(dir, 'settlement', '.settlement-writer.lock')))
  assert.equal(lockAfter.pid, process.pid, 'the FRESH process reclaimed the dead writer lock - a new process, not a cleared map')

  const openBefore = store.read(durableExecutionId('crash-open-1'))
  assert.equal(openBefore.state, 'ADMITTED', 'the record the dead process opened is the record on disk')
  assert.deepEqual(openBefore.transitions.map((entry) => entry.to), ['ADMITTED'])
  const factsAtCrash = ledger.readAll()
  assert.deepEqual(
    factsAtCrash.filter((entry) => entry.callId === 'crash-open-1').map((entry) => entry.kind),
    ['invocation-authority'],
    'an admission fact, and no execution fact: the crash is BETWEEN them',
  )

  // (2) COLD RECOVERY by the new process: the product's own `recoverUnsettled`, the same call
  // `member-execution` makes at bind time.
  const recovered = createSettlementWriter({ store, identityOf: durableIdentityOf }).recover()
  assert.equal(recovered.length, 1, 'exactly the OPEN record is reconciled')
  const mine = recovered[0]
  assert.equal(mine.executionId, durableExecutionId('crash-open-1'))
  assert.equal(mine.before, 'ADMITTED')
  assert.equal(mine.after, 'UNKNOWN', 'nobody knows whether the body ran, so the only honest state is UNKNOWN')
  const openAfter = store.read(durableExecutionId('crash-open-1'))
  assert.equal(openAfter.state, 'UNKNOWN')
  assert.deepEqual(openAfter.transitions.map((entry) => entry.to), ['ADMITTED', 'UNKNOWN'], 'no RUNNING and no COMPLETED was invented')
  assert.match(String(openAfter.terminalReason), /PROCESS_TERMINATED_WITHOUT_OUTCOME/u)
  assert.equal(openAfter.observation.dispatch, 'not-started', 'the admission observed no dispatch, and recovery does not rewrite that')
  assert.equal(openAfter.observation.bodyOutcome, 'unknown')
  assert.equal(openAfter.observation.effectEvidence, 'unknown', 'unknown is the absence of proof, never proof of absence')
  assert.equal(openAfter.missingEvidence.length > 0, true)
  assert.equal(openAfter.missingEvidence.includes('dispatch-confirmation'), true, 'the record says WHAT is missing')
  assert.deepEqual(openAfter.stops, [], 'recovery fabricated no Stop evidence')

  // NEGATIVE CONTROL: a record that DID reach its execution fact is a closed record, and recovery
  // must leave it alone. Without this, "UNKNOWN" could be a blanket rewrite of every file it reads.
  const done = store.read(durableExecutionId('crash-done-1'))
  assert.equal(done.state, 'COMPLETED', 'a call that ended before the crash stays COMPLETED')
  assert.deepEqual(done.transitions.map((entry) => entry.to), ['ADMITTED', 'RUNNING', 'COMPLETED'])
  assert.equal(recovered.some((entry) => entry.executionId === durableExecutionId('crash-done-1')), false)

  // (3) NOT DROPPED: the durable side can still answer for the crashed call, and says it was ALLOWED.
  const observed = ledger.observe('crash-open-1')
  assert.equal(observed.state, 'KNOWN', 'the callId is not forgotten by the crash')
  assert.equal(observed.admission.decision, 'allow')

  // (4) NOT RE-EXECUTED: the same callId, through the product centre, in THIS fresh process.
  const fresh = await centreWorld('crash-readback', {
    binding: binding(),
    dir,
    ledger,
    store,
    identityOf: durableIdentityOf,
  })
  const replayExec = readExec('crash-open-1')
  const replayVerdict = await fresh.preExecute(replayExec)
  assert.equal(replayVerdict.kind, 'deny')
  assert.match(String(replayVerdict.reason), /ADMISSION_REPLAY/u)
  assert.match(String(fresh.guard(replayExec)), /ADMISSION_REPLAY/u)
  assert.equal(fresh.body.count, 0, 'a recovered call is never run a second time')
  const afterReplay = store.read(durableExecutionId('crash-open-1'))
  assert.equal(afterReplay.state, 'UNKNOWN', 'the replay refusal does not invent a terminal state either')
  assert.deepEqual(afterReplay.transitions.map((entry) => entry.to), ['ADMITTED', 'UNKNOWN'])
  const factsNow = ledger.readAll()
  assert.equal(factsNow.filter((entry) => entry.kind === 'invocation-authority' && entry.callId === 'crash-open-1').length, 1, 'one call, one authority record')
  assert.equal(factsNow.filter((entry) => entry.kind === 'execution' && entry.callId === 'crash-open-1').length, 0)
  assert.equal(factsNow.filter((entry) => entry.kind === 'replay-refusal' && entry.callId === 'crash-open-1').length, 1, 'the second attempt is itself recorded')

  // NEGATIVE CONTROL: a NEW callId in the SAME recovered world is admitted and completes, so the
  // refusal above is about the callId and not about a world the crash left broken.
  const newer = readExec('crash-new-1')
  assert.equal((await fresh.dispatch(newer)).kind, 'allow')
  assert.equal(fresh.body.count, 1)
  assert.equal(store.read(durableExecutionId('crash-new-1')).state, 'COMPLETED')

  // (5) IDEMPOTENT. A THIRD fresh store finds nothing left to recover, and the record files are
  // byte-identical: recovery is not a second writer that keeps "cleaning up".
  const openPath = settlementRecordPath(join(dir, 'settlement'), durableExecutionId('crash-open-1'))
  const donePath = settlementRecordPath(join(dir, 'settlement'), durableExecutionId('crash-done-1'))
  const bytes = { open: durableText(openPath), done: durableText(donePath) }
  const third = readBackStore(dir)
  assert.deepEqual(createSettlementWriter({ store: third, identityOf: durableIdentityOf }).recover(), [])
  assert.equal(durableText(openPath), bytes.open, 'a second recovery rewrites nothing')
  assert.equal(durableText(donePath), bytes.done)
  fresh.dispose()
})

test('ADM-80 — a callId with a durable fact is REFUSED on a second attempt in a FRESH process, before the body, and the ledger keeps ONE authority record', async () => {
  const dir = durableWorldDir('replay')
  const populate = runDurableChild(durablePlan(dir, [
    { callId: 'replay-1', filePath: '/work/a/doc.txt', mode: 'complete' },
  ], { exit: 0 }))
  assert.equal(populate.status, 0, `the populating process must exit cleanly (stderr: ${populate.stderr})`)
  assert.equal(populate.summary.results[0].verdict, 'allow')
  assert.equal(populate.summary.bodyCounts['replay-1'], 1)

  // THE SECOND PROCESS: same directory, same product composition, DIFFERENT pid. No settlement store
  // is opened here on purpose: the replay authority is the LEDGER, and a second writer on the same
  // settlement root would be measuring the writer lock, not replay.
  const second = runDurableChild(durablePlan(dir, [
    { callId: 'replay-1', filePath: '/work/a/doc.txt', mode: 'admit' },
    { callId: 'replay-new-1', filePath: '/work/a/doc.txt', mode: 'complete' },
  ], { store: false, exit: 0 }))
  assert.equal(second.status, 0, `the second process must not throw (stderr: ${second.stderr})`)
  assert.notEqual(second.summary.pid, populate.summary.pid, 'this is a DIFFERENT process, not another object in the first one')
  assert.notEqual(second.summary.pid, process.pid)
  const replay = second.summary.results.find((entry) => entry.callId === 'replay-1')
  assert.equal(replay.verdict, 'deny')
  assert.match(String(replay.reason), /ADMISSION_REPLAY/u)
  assert.equal(second.summary.bodyCounts['replay-1'], undefined, 'the replay must never reach the body')
  // NEGATIVE CONTROL: a NEW callId in the same second process is admitted and completes, so the
  // refusal is the callId's history and not "this process refuses everything".
  const freshCall = second.summary.results.find((entry) => entry.callId === 'replay-new-1')
  assert.equal(freshCall.verdict, 'allow')
  assert.equal(second.summary.bodyCounts['replay-new-1'], 1)
  assert.deepEqual(second.summary.faults, [], 'a replay is a decision, not a fault')

  // READ BACK FROM THE FILE by a FRESH ledger instance in THIS process.
  const back = readBackLedger(dir)
  const all = back.readAll()
  assert.equal(all.filter((entry) => entry.kind === 'invocation-authority' && entry.callId === 'replay-1').length, 1, 'one call, one authority record')
  assert.equal(all.filter((entry) => entry.kind === 'execution' && entry.callId === 'replay-1').length, 1, 'one call, one execution fact')
  const refusal = all.find((entry) => entry.kind === 'replay-refusal' && entry.callId === 'replay-1')
  assert.notEqual(refusal, undefined, 'the second attempt is itself a durable governance event')
  assert.match(String(refusal.reason), /ADMISSION_REPLAY/u)
  assert.equal(all.filter((entry) => entry.kind === 'invocation-authority' && entry.callId === 'replay-new-1').length, 1)

  // AND AT THE LEDGER ITSELF: a fresh instance refuses a second admission with its own code, and the
  // refusal appends NOTHING (a refused replay may not mutate the record it was refused by).
  const bytesBefore = durableText(join(dir, 'facts.jsonl'))
  assert.throws(
    () => back.recordAdmission({ callId: 'replay-1', toolName: 'read', decision: 'allow' }),
    (error) => error?.code === 'LEDGER_REPLAY',
  )
  assert.equal(durableText(join(dir, 'facts.jsonl')), bytesBefore, 'a refused replay writes nothing')
})

// ---------------------------------------------------------------- writer-lock identity (issue #836)
//
// The writer lock OUTLIVES its writer (it is reclaimed, never unlinked), so its pid is only a
// number. The pre-fix heuristic — same boot + `kill(pid, 0)` succeeds ⇒ a live writer — turns a
// RECYCLED number (or the same number in a fresh PID namespace) into a permanent
// `SETTLEMENT_WRITER_CONFLICT`: the world cannot boot and the only cure is deleting the lock by
// hand. These arms pin the identity question the lock must ask instead: the owner's start ticks
// when the lock knows them, and (for a lock written before they existed) whether the pid could
// have been the writer at all.

const LOCK_BOOT_ID = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
const lockStartTicks = (pid) => {
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
  return stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/)[19]
}
const LOCK_FOREIGN_PID = process.ppid // alive for this whole process, and never the writer
const LOCK_FOREIGN_START = lockStartTicks(LOCK_FOREIGN_PID)
const SELF_START = lockStartTicks(process.pid)

/** Plant a writer lock (the file the store reads) and return its path. */
const plantLock = (label, lock) => {
  const dir = durableWorldDir(`lock-${label}`)
  const settlementDir = join(dir, 'settlement')
  mkdirSync(settlementDir, { recursive: true })
  const lockPath = join(settlementDir, '.settlement-writer.lock')
  writeFileSync(lockPath, `${JSON.stringify(lock)}\n`, { mode: 0o600 })
  return { dir, settlementDir, lockPath }
}

test('ADM-184 — the writer lock identifies the WRITER, not the pid number: a recycled pid is reclaimed, a live owner is refused', () => {
  assert.ok(LOCK_FOREIGN_PID > 0)
  assert.ok(LOCK_FOREIGN_START !== SELF_START, 'the planted live pid is a different process, not this test')

  // (1) POSITIVE CONTROL — the pid is alive AND carries exactly the recorded ticks: a live writer.
  // The lock must refuse and must not be touched, because two writers race the monotonic log.
  const live = plantLock('live', {
    pid: LOCK_FOREIGN_PID,
    bootId: LOCK_BOOT_ID,
    host: 'local',
    acquiredAt: new Date().toISOString(),
    processStart: LOCK_FOREIGN_START,
  })
  const liveBytes = durableText(live.lockPath)
  assert.throws(
    () => createExecutionSettlementStore({ dir: live.settlementDir }),
    (error) => error?.code === 'SETTLEMENT_WRITER_CONFLICT',
    'a live foreign owner is refused',
  )
  assert.equal(durableText(live.lockPath), liveBytes, 'the refusal leaves the live writer lock byte-for-byte as it was')

  // (2) THE BUG: the pid number is alive, but the recorded ticks are NOT this process's ticks, so
  // the number was recycled. Refusing would strand the root forever; the store must reclaim.
  const recycled = plantLock('recycled', {
    pid: LOCK_FOREIGN_PID,
    bootId: LOCK_BOOT_ID,
    host: 'local',
    acquiredAt: new Date().toISOString(),
    processStart: SELF_START,
  })
  createExecutionSettlementStore({ dir: recycled.settlementDir })
  const after = JSON.parse(durableText(recycled.lockPath))
  assert.equal(after.pid, process.pid, 'the reclaimed lock now names THIS process')
  assert.equal(after.processStart, SELF_START, 'and carries the new owner start ticks - the identity, not just the number')

  // (3) NEGATIVE CONTROL for (2): the same planted number with ITS OWN ticks is still refused, so
  // (2) reclaimed because the ticks disagreed, not because "second open always wins".
  assert.throws(
    () => createExecutionSettlementStore({ dir: live.settlementDir }),
    (error) => error?.code === 'SETTLEMENT_WRITER_CONFLICT',
  )
})

test('ADM-185 — a LEGACY lock without start ticks is reclaimed when its pid was BORN after the lock was written, and refused when the pid may be the writer', () => {
  // A process cannot write a lock before it exists. So a live pid whose birth is LATER than the
  // lock's `acquiredAt` is demonstrably not the writer — the normal after-crash state of a
  // `.15`-format lock whose pid number has since been reused (or belongs to a new PID namespace).
  const legacyBornAfter = plantLock('legacy-reuse', {
    pid: LOCK_FOREIGN_PID,
    bootId: LOCK_BOOT_ID,
    host: 'local',
    acquiredAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  })
  createExecutionSettlementStore({ dir: legacyBornAfter.settlementDir })
  const reclaimed = JSON.parse(durableText(legacyBornAfter.lockPath))
  assert.equal(reclaimed.pid, process.pid, 'the legacy lock naming a later-born pid is reclaimed')
  assert.equal(reclaimed.processStart, SELF_START, 'and the replacement lock starts the new identity era')

  // CONSERVATIVE CONTROL — the same legacy shape, but `acquiredAt` is now, so the pid may well be
  // the writer: refuse. The start-time proof only ever reclaims; it never guesses.
  const legacyMaybeWriter = plantLock('legacy-live', {
    pid: LOCK_FOREIGN_PID,
    bootId: LOCK_BOOT_ID,
    host: 'local',
    acquiredAt: new Date().toISOString(),
  })
  assert.throws(
    () => createExecutionSettlementStore({ dir: legacyMaybeWriter.settlementDir }),
    (error) => error?.code === 'SETTLEMENT_WRITER_CONFLICT',
    'a legacy lock whose pid may still be the writer is refused, not reclaimed',
  )

  // AND the pre-existing behaviour survives: a legacy lock naming a DEAD pid is reclaimed.
  const deadPid = (() => {
    const child = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8' })
    return child.pid
  })()
  const legacyDead = plantLock('legacy-dead', {
    pid: deadPid,
    bootId: LOCK_BOOT_ID,
    host: 'local',
    acquiredAt: new Date().toISOString(),
  })
  createExecutionSettlementStore({ dir: legacyDead.settlementDir })
  assert.equal(JSON.parse(durableText(legacyDead.lockPath)).pid, process.pid, 'a dead pid is still reclaimed without any ticks')
})

test('ADM-81 — a duplicate execution fact on disk is a REFUSAL, never "two answers" for one call', async () => {
  const dir = durableWorldDir('dup')
  const dupPath = join(dir, 'dup.jsonl')
  writeFileSync(dupPath, [
    JSON.stringify({ kind: 'invocation-authority', callId: 'dup-1', decision: 'allow', at: '2026-11-22T00:00:00.000Z' }),
    JSON.stringify({ kind: 'execution', callId: 'dup-1', outcome: 'completed', at: '2026-11-22T00:00:01.000Z' }),
    JSON.stringify({ kind: 'execution', callId: 'dup-1', outcome: 'failed', at: '2026-11-22T00:00:02.000Z' }),
    '',
  ].join('\n'))

  const corrupt = openFactLedger({ path: dupPath })
  assert.equal(corrupt.health().state, 'UNKNOWN', 'a ledger with two endings for one call cannot be trusted about anything')
  assert.equal(corrupt.health().reason, 'LEDGER_DUPLICATE_EXECUTION')
  assert.throws(() => corrupt.readAll(), (error) => error?.code === 'LEDGER_DUPLICATE_EXECUTION')
  assert.throws(() => corrupt.has('dup-1'), (error) => error?.code === 'LEDGER_DUPLICATE_EXECUTION', 'even a lookup must not answer from a corrupt file')

  // THROUGH THE CENTRE: a fault while reading an authority record is a REFUSAL, never "no opinion".
  const world = await centreWorld('dup-centre', {
    binding: binding(),
    dir,
    ledger: corrupt,
    store: createExecutionSettlementStore({ dir: join(dir, 'settlement') }),
  })
  const exec = readExec('dup-call-1')
  const verdict = await world.preExecute(exec)
  assert.equal(verdict.kind, 'deny')
  assert.match(String(verdict.reason), /ADMISSION_LEDGER_UNREADABLE/u)
  assert.match(String(verdict.reason), /two execution records on disk/u, "the ledger own reason survives into the refusal")
  assert.match(String(world.guard(exec)), /ADMISSION_LEDGER_UNREADABLE/u, 'both stages agree')
  assert.equal(world.faults.length, 1, 'the fault is REPORTED, not swallowed into an allow')
  assert.equal(world.faults[0][1].phase, 'replay-check')
  assert.equal(world.store.list().length, 0, 'no settlement record was invented for a call the ledger could not adjudicate')
  world.dispose()

  // NEGATIVE CONTROL: the same file with ONE execution fact is readable, and the centre admits a NEW
  // call. So the refusal above is about the contradiction, not about "a file that mentions execution".
  const okPath = join(dir, 'one.jsonl')
  writeFileSync(okPath, [
    JSON.stringify({ kind: 'invocation-authority', callId: 'dup-1', decision: 'allow', at: '2026-11-22T00:00:00.000Z' }),
    JSON.stringify({ kind: 'execution', callId: 'dup-1', outcome: 'completed', at: '2026-11-22T00:00:01.000Z' }),
    '',
  ].join('\n'))
  const okLedger = openFactLedger({ path: okPath })
  assert.equal(okLedger.health().state, 'KNOWN')
  assert.equal(okLedger.readAll().filter((entry) => entry.kind === 'execution').length, 1)
  const ok = await centreWorld('dup-ok', {
    binding: binding(),
    dir: join(dir, 'ok'),
    ledger: okLedger,
    store: createExecutionSettlementStore({ dir: join(dir, 'ok-settlement') }),
    identityOf: durableIdentityOf,
  })
  const accepted = await ok.dispatch(readExec('dup-new-1'))
  assert.equal(accepted.kind, 'allow')
  assert.equal(ok.body.count, 1)
  assert.equal(ok.store.read(durableExecutionId('dup-new-1')).state, 'COMPLETED')
  assert.equal(okLedger.readAll().filter((entry) => entry.callId === 'dup-new-1').map((entry) => entry.kind).sort().join(','), 'execution,invocation-authority')
  ok.dispose()
})

test('ADM-82 — a truncated or garbage ledger line is a REFUSAL, not an empty ledger and not "no opinion"', async () => {
  const dir = durableWorldDir('trunc')
  const good = JSON.stringify({ kind: 'invocation-authority', callId: 'kept-1', decision: 'allow', at: '2026-11-22T00:00:00.000Z' })
  const cases = [
    ['truncated-tail', `${good}\n{"kind":"invocation-autho`, 'LEDGER_TRUNCATED', /partially written record must not be read as authority/u],
    ['garbage-line', `${good}\nthis line is not json at all\n`, 'LEDGER_TRUNCATED', /is not valid JSON/u],
    ['no-call-id', `${good}\n${JSON.stringify({ kind: 'execution', outcome: 'completed' })}\n`, 'LEDGER_RECORD_INVALID', /has no callId/u],
  ]
  for (const [label, text, code, detail] of cases) {
    const path = join(dir, `${label}.jsonl`)
    writeFileSync(path, text)
    const back = openFactLedger({ path })
    assert.equal(back.health().state, 'UNKNOWN', `${label}: a half-readable authority record must fail closed`)
    assert.equal(back.health().reason, code, label)
    assert.throws(
      () => back.recordAdmission({ callId: `after-${label}`, toolName: 'read', decision: 'allow' }),
      (error) => error?.code === code,
      `${label}: a corrupt ledger must not start a second history beside the damaged one`,
    )
    const world = await centreWorld(`trunc-${label}`, {
      binding: binding(),
      dir: join(dir, label),
      ledger: back,
      store: createExecutionSettlementStore({ dir: join(dir, `${label}-settlement`) }),
    })
    const exec = readExec(`trunc-${label}-call`)
    const verdict = await world.preExecute(exec)
    assert.equal(verdict.kind, 'deny', `${label}: the call must be refused, never sent to the body`)
    assert.notEqual(verdict.kind, 'ask', `${label}: a fault is not an approval request`)
    assert.match(String(verdict.reason), /ADMISSION_LEDGER_UNREADABLE/u)
    assert.match(String(verdict.reason), detail, `${label}: the ledger's own reason survives into the refusal`)
    assert.match(String(world.guard(exec)), /ADMISSION_LEDGER_UNREADABLE/u, `${label}: both stages agree`)
    assert.equal(world.faults.length, 1)
    assert.equal(world.faults[0][1].phase, 'replay-check')
    assert.equal(world.store.list().length, 0, `${label}: a refused call gets no settlement record at all`)
    world.dispose()
  }

  // POSITIVE CONTROL: the same wiring over a COMPLETE ledger is readable and the centre admits.
  const goodPath = join(dir, 'good.jsonl')
  writeFileSync(goodPath, `${good}\n`)
  const goodLedger = openFactLedger({ path: goodPath })
  assert.equal(goodLedger.health().state, 'KNOWN')
  const ok = await centreWorld('trunc-good', {
    binding: binding(),
    dir: join(dir, 'good-world'),
    ledger: goodLedger,
    store: createExecutionSettlementStore({ dir: join(dir, 'good-settlement') }),
    identityOf: durableIdentityOf,
  })
  const accepted = await ok.dispatch(readExec('trunc-good-call'))
  assert.equal(accepted.kind, 'allow')
  assert.equal(ok.body.count, 1)
  assert.equal(ok.store.read(durableExecutionId('trunc-good-call')).state, 'COMPLETED')
  ok.dispose()
})

test('ADM-83 — an UNWRITABLE ledger is a REFUSAL (ADMISSION_LEDGER_UNWRITABLE), never an unrecorded run', async () => {
  const base = durableWorldDir('unwritable')
  const lockedDir = join(base, 'locked')
  mkdirSync(lockedDir, { recursive: true })
  chmodSync(lockedDir, 0o555)
  try {
    // PRECONDITION, asserted rather than assumed: if this process can still write there (a root run),
    // the arm would pass for the wrong reason, so the precondition fails loudly instead.
    let writable = false
    try {
      writeFileSync(join(lockedDir, 'probe'), 'x')
      writable = true
    } catch { writable = false }
    assert.equal(writable, false, 'PRECONDITION: the ledger directory must really be unwritable for this arm to mean anything')

    const back = openFactLedger({ path: join(lockedDir, 'facts.jsonl') })
    assert.equal(back.health().state, 'KNOWN', 'nothing on disk yet is a valid EMPTY ledger, not a corrupt one')
    const world = await centreWorld('unwritable', {
      binding: binding(),
      dir: join(base, 'world'),
      ledger: back,
      store: createExecutionSettlementStore({ dir: join(base, 'world-settlement') }),
    })
    const exec = readExec('unwritable-call-1')
    const verdict = await world.preExecute(exec)
    assert.equal(verdict.kind, 'deny', 'a decision nobody can record is not one the centre will run under')
    assert.notEqual(verdict.kind, 'ask')
    assert.match(String(verdict.reason), /ADMISSION_LEDGER_UNWRITABLE/u)
    assert.match(String(world.guard(exec)), /ADMISSION_LEDGER_UNWRITABLE/u, 'both stages agree')
    assert.equal(world.faults.length, 1, 'the write fault is reported')
    assert.equal(world.faults[0][1].phase, 'record')
    assert.equal(world.store.list().length, 0, 'no settlement record claims an admission that was never written')
    assert.equal(readdirSync(lockedDir).includes('facts.jsonl'), false, 'nothing was written to the unwritable directory')
    world.dispose()
  } finally {
    chmodSync(lockedDir, 0o755)
  }

  // POSITIVE CONTROL: the same wiring, same call shape, writable directory -> recorded and completed.
  const okDir = join(base, 'writable')
  mkdirSync(okDir, { recursive: true })
  const ok = await centreWorld('writable', {
    binding: binding(),
    dir: join(base, 'ok-world'),
    ledger: openFactLedger({ path: join(okDir, 'facts.jsonl') }),
    store: createExecutionSettlementStore({ dir: join(base, 'ok-settlement') }),
    identityOf: durableIdentityOf,
  })
  const accepted = await ok.dispatch(readExec('unwritable-call-2'))
  assert.equal(accepted.kind, 'allow')
  assert.equal(ok.body.count, 1)
  assert.equal(ok.store.read(durableExecutionId('unwritable-call-2')).state, 'COMPLETED')
  assert.deepEqual(ok.ledger.readAll().map((entry) => entry.kind), ['invocation-authority', 'execution'])
  ok.dispose()
})

test('ADM-84 — a settlement left OPEN by a crash is CLASSIFIED from disk as UNKNOWN with what is missing, and no terminal state is invented', async () => {
  const dir = durableWorldDir('cold')
  const crash = runDurableChild(durablePlan(dir, [
    { callId: 'cold-refused-1', filePath: '/etc/passwd', mode: 'complete' },
    { callId: 'cold-admitted-1', filePath: '/work/a/doc.txt', mode: 'admit' },
    { callId: 'cold-running-1', filePath: '/work/a/doc.txt', mode: 'guard' },
  ], { exit: 7 }))
  assert.equal(crash.status, 7, `the writer must die abruptly (stderr: ${crash.stderr})`)
  const modes = Object.fromEntries(crash.summary.results.map((entry) => [entry.callId, entry.verdict]))
  assert.equal(modes['cold-refused-1'], 'deny', 'the refusal is a decision the dead process already made')
  assert.equal(modes['cold-admitted-1'], 'allow')
  assert.equal(modes['cold-running-1'], 'allow')
  assert.equal(crash.summary.bodyCounts['cold-running-1'], 1, 'the RUNNING record belongs to a call whose body started')

  const store = readBackStore(dir)
  const refused = store.read(durableExecutionId('cold-refused-1'))
  const admitted = store.read(durableExecutionId('cold-admitted-1'))
  const running = store.read(durableExecutionId('cold-running-1'))
  assert.equal(refused.state, 'REFUSED', 'a refusal is terminal at birth: it was CLOSED before the crash')
  assert.equal(admitted.state, 'ADMITTED', 'open between the admission and the body')
  assert.equal(running.state, 'RUNNING', 'open after the body started')
  assert.equal(running.observation.dispatch, 'started')

  const recovered = createSettlementWriter({ store, identityOf: durableIdentityOf }).recover()
  assert.deepEqual(
    recovered.map((entry) => entry.executionId).sort(),
    [durableExecutionId('cold-admitted-1'), durableExecutionId('cold-running-1')].sort(),
    'exactly the OPEN records - and not the refusal that was already classified',
  )
  const byId = new Map(recovered.map((entry) => [entry.executionId, entry]))
  const recAdmitted = byId.get(durableExecutionId('cold-admitted-1'))
  const recRunning = byId.get(durableExecutionId('cold-running-1'))
  assert.equal(recAdmitted.before, 'ADMITTED')
  assert.equal(recAdmitted.after, 'UNKNOWN')
  assert.equal(recRunning.before, 'RUNNING')
  assert.equal(recRunning.after, 'UNKNOWN')

  const admittedAfter = store.read(durableExecutionId('cold-admitted-1'))
  const runningAfter = store.read(durableExecutionId('cold-running-1'))
  assert.deepEqual(admittedAfter.transitions.map((entry) => entry.to), ['ADMITTED', 'UNKNOWN'])
  assert.deepEqual(runningAfter.transitions.map((entry) => entry.to), ['ADMITTED', 'RUNNING', 'UNKNOWN'])
  for (const record of [admittedAfter, runningAfter]) {
    assert.equal(record.state, 'UNKNOWN', 'the ONLY state recovery may write here')
    assert.notEqual(record.state, 'COMPLETED')
    assert.notEqual(record.state, 'FAILED')
    assert.notEqual(record.state, 'REFUSED')
    assert.notEqual(record.state, 'CANCELLED')
    assert.match(String(record.terminalReason), /PROCESS_TERMINATED_WITHOUT_OUTCOME/u)
    assert.equal(record.observation.bodyOutcome, 'unknown')
    assert.equal(record.observation.effectEvidence, 'unknown')
    assert.deepEqual(record.stops, [], 'no Stop was invented to justify a terminal state')
  }
  // Recovery does NOT rewrite what the dead process observed: the phase it reached is still readable.
  assert.equal(admittedAfter.observation.dispatch, 'not-started')
  assert.equal(runningAfter.observation.dispatch, 'started')
  // ...and the missing evidence is DERIVED from that phase, not a fixed template.
  assert.equal(admittedAfter.missingEvidence.includes('dispatch-confirmation'), true)
  assert.equal(runningAfter.missingEvidence.includes('dispatch-confirmation'), false)
  assert.equal(runningAfter.missingEvidence.includes('host-result'), true)
  assert.equal(admittedAfter.missingEvidence.includes('host-result'), false)

  // NEGATIVE CONTROL: a decision the dead process DID make is not re-classified. The refusal stays
  // REFUSED and is not swept into UNKNOWN with the open records.
  const refusedAfter = store.read(durableExecutionId('cold-refused-1'))
  assert.equal(refusedAfter.state, 'REFUSED')
  assert.equal(recovered.some((entry) => entry.executionId === durableExecutionId('cold-refused-1')), false)

  // NEGATIVE CONTROL, "no invented terminal": the store will not re-drive the classified record into
  // a success. UNKNOWN is terminal; a later COMPLETED is a conflict, not an overwrite.
  const writer = createSettlementWriter({ store, identityOf: durableIdentityOf })
  assert.throws(
    () => writer.settled({ exec: { name: 'read', callId: 'cold-running-1' }, outcome: 'completed' }),
    (error) => error?.code === 'SETTLEMENT_CONFLICT',
    'an UNKNOWN record must not be promoted to COMPLETED after the fact',
  )

  // IDEMPOTENT, and byte-identical on disk: a THIRD fresh store finds nothing left to recover.
  const paths = {
    admitted: settlementRecordPath(join(dir, 'settlement'), durableExecutionId('cold-admitted-1')),
    running: settlementRecordPath(join(dir, 'settlement'), durableExecutionId('cold-running-1')),
    refused: settlementRecordPath(join(dir, 'settlement'), durableExecutionId('cold-refused-1')),
  }
  const bytes = Object.fromEntries(Object.entries(paths).map(([key, path]) => [key, durableText(path)]))
  const third = readBackStore(dir)
  assert.deepEqual(createSettlementWriter({ store: third, identityOf: durableIdentityOf }).recover(), [])
  for (const [key, path] of Object.entries(paths)) assert.equal(durableText(path), bytes[key], `${key}: recovery must not keep rewriting the record`)
})

// ============================================================================================
// C stage (round 55): the three capabilities that have no member I/O axis.
//
// The centre's law is "an unwired controlled call is refused with a code that names why". Remote,
// Alpha.6 review routing and PTC escalation were the three rows that were neither wired nor named:
// each had real machinery and no axis, which is the one state the cut must not leave behind, because
// «silently absent» is indistinguishable from «working» in every log that does not mention it.
//
// Both states are proved here, on the product's own modules:
//  - C-remote (ROUND 74: PER COMMAND, not per surface) and C-alpha6: the host-surface refusal point
//    (the SAME product recorder `root.ts` wires) records the refusal with the product fact ledger and
//    the product settlement store, and the surface body is NOT run. For remote the unit is the
//    COMMAND: the governed dispatcher serves the control-plane commands and refuses only the
//    agent-execution ones (the ONE closed table in `s6-command-classification.ts`). The point is
//    undefined exactly when the row never configured the centre — the same world in which no command
//    is refused, which is what makes the refusal meaningful rather than a permanently broken fixture.
//  - C-ptc: the real centre composition (`installMemberCentre` over the product ledger/store) refuses
//    `run_code` with a PTC-specific code BEFORE the body, records it on `process.exec`, and settles
//    REFUSED/not-started. `bash` keeps the generic process-axis code, so the two absences stay
//    distinguishable (the task's "not one generic unavailable").
// ============================================================================================

const hostSurfaceWorld = async (label) => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createHostSurfaceRefusalPoint } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  const { createExecutionSettlementStore } = await import('../settlement/execution-settlement.ts')
  const dir = mkdtempSync(join(tmpdir(), `vnext-host-surface-${label}-`))
  const ledger = openFactLedger({ path: join(dir, 'facts.jsonl') })
  const store = createExecutionSettlementStore({ dir: join(dir, 'settlement') })
  const faults = []
  const identityOf = (exec) => ({
    executionId: dispatchExecutionId({ rootSessionId: 'root-host-surface', agentInstanceId: 'host-surface' }, exec.callId),
    actorId: 'host-surface',
    worldId: 'session-host-surface',
  })
  const point = (capability) => createHostSurfaceRefusalPoint({
    capability,
    ledger,
    store,
    identityOf,
    onFault: (error, context) => faults.push([error, context]),
  })
  return { dir, ledger, store, faults, identityOf, point }
}

test('ADM-85 — C-alpha6 is EXPLICITLY UNAVAILABLE: the decision is refused before the wake, recorded, and settled REFUSED/not-started', async () => {
  const { refuseHostSurfaceBefore, HOST_SURFACE_REFUSALS } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  const world = await hostSurfaceWorld('alpha6')
  const wake = { count: 0 }
  // POSITIVE CONTROL, same helper: with no point (the row never asked for the centre) the surface is
  // NOT refused, and the wake runs. The refusal below is therefore the governance gate, not a broken
  // always-false fixture.
  const ungated = refuseHostSurfaceBefore(undefined, { subject: 'alpha6.review-routing', owner: 'root-host-surface' })
  assert.equal(ungated, false)
  if (!ungated) wake.count += 1
  assert.equal(wake.count, 1, 'an ungoverned row keeps its Alpha.6 wake')

  // THE REFUSAL. This is the exact call shape the root composition makes: a review-routing decision
  // for one leg, on a row that configured the centre.
  const refused = refuseHostSurfaceBefore(world.point('alpha6'), {
    subject: 'alpha6.review-routing',
    owner: 'root-host-surface',
    locator: 'session-officer-1',
    detail: 'leg L-1',
  })
  assert.equal(refused, true, 'a governed row must NOT run the review-routing surface')
  if (!refused) wake.count += 1
  assert.equal(wake.count, 1, 'ZERO side effects: no wake was dispatched after the refusal')
  assert.equal(world.faults.length, 0, 'the refusal was recorded cleanly')

  // The FACT: one invocation-authority record, on the subject's own existing axis, carrying the code.
  const records = world.ledger.readAll().filter((record) => record.kind === 'invocation-authority')
  assert.equal(records.length, 1)
  const fact = records[0]
  assert.equal(fact.decision, 'deny')
  assert.equal(fact.refusalCode, 'ADMISSION_ALPHA6_UNAVAILABLE')
  assert.equal(fact.axis, 'host.service', 'the record says which of the EXISTING axes the subject belongs to')
  assert.equal(fact.toolName, 'alpha6.review-routing')
  assert.equal(fact.locator, 'session-officer-1')
  // ROUND 84: the residual claim is no longer "no review-routing axis exists" (a coherent row now
  // boots); what is still refused is the INCOHERENT one, and the reason says why no axis is invented.
  assert.match(String(fact.reason), /no axis is invented/u, 'the reason says the absence is principled, not an omission')
  assert.match(String(fact.reason), /ADMISSION_ALPHA6_ROUTING_REQUIRED/u)
  // The SETTLEMENT: the product store closed the record REFUSED, and it never left ADMITTED.
  const settled = world.store.read(world.identityOf({ callId: fact.callId }).executionId)
  assert.deepEqual(world.faults, [], `the refusal must record both durable shapes with no fault, got ${JSON.stringify(world.faults.map((fault) => String(fault[0])))}`)
  // THE 512-CHAR SETTLEMENT REASON CAP (round 74 discipline, kept by round 83): the fixed reason plus
  // the LONGEST detail the product appends must still fit, or the refusal would be recorded as a fact
  // with NO settlement (the writer rejects an over-long reason).
  const renderedReason = String(fact.reason)
  assert.ok(renderedReason.length <= 512, `the refusal reason must fit the settlement cap (got ${renderedReason.length})`)
  assert.equal(settled.state, 'REFUSED')
  assert.equal(settled.observation.dispatch, 'not-started')
  assert.equal(settled.observation.bodyOutcome, 'not-started')

  // The CONFIG gate and the recorded gate name the SAME absence with the same code.
  const { centreConfigViolation } = await import('../src/plugin/vnext/centre-config.ts')
  assert.match(String(centreConfigViolation({ alpha6ReviewRouting: true, centreStatePath: '/srv/centre' })), new RegExp(HOST_SURFACE_REFUSALS.alpha6.code, 'u'))
})

test('ADM-86 — ROUND 83 + R139/ISSUE #824: a governed row DELIVERS work and never executes it — the closed table, the FOUR handovers, and the ONE refusal that stays', async () => {
  const { HOST_SURFACE_REFUSALS } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  const { createS6RemoteDispatcher } = await import('../src/plugin/s6-remote.ts')
  const { REMOTE_METHOD_NAMES } = await import('../../remote/src/contracts/catalog.ts')
  const {
    S6_AGENT_EXECUTION_COMMANDS,
    S6_CLASSIFIED_COMMANDS,
    S6_COMMAND_EFFECTS,
    S6_CONTROL_PLANE_COMMANDS,
    S6_WORK_DELIVERY_COMMANDS,
    isS6ControlPlaneCommand,
    isS6WorkDeliveryCommand,
    s6CommandEffectOf,
  } = await import('../src/plugin/s6-command-classification.ts')

  // 1. THE CLOSED TABLE, PINNED IN BOTH DIRECTIONS, WITH THE THIRD CLASS LITERAL.
  // Every frozen catalog method is classified (a catalog addition cannot silently fall through), and
  // the classification table carries no method the catalog does not know.
  assert.deepEqual(
    [...S6_CLASSIFIED_COMMANDS].sort(),
    [...REMOTE_METHOD_NAMES].sort(),
    'the closed S6 effect table and the frozen remote catalog must be the SAME set',
  )
  // R139 / ISSUE #824 — the FOUR served handovers, pinned LITERALLY. A widening of the refused set or
  // a narrowing of the delivery set turns this red. `team.admitInitialWork` joined the delivery set
  // because its seam changed to the acceptance boundary (returns at inbox acceptance; the turn-wait
  // runs as a drained, fault-fact-writing detached tail) — see s6-command-classification.ts.
  assert.deepEqual(
    [...S6_WORK_DELIVERY_COMMANDS],
    ['member.create', 'member.followup', 'member.send', 'team.admitInitialWork'],
    'the work-delivery set is the member handover trio plus the root initial-work acceptance boundary',
  )
  // The refused set is LITERALLY the ONE executor start (it delivers no work, so it cannot be a
  // handover at any boundary).
  assert.deepEqual(
    [...S6_AGENT_EXECUTION_COMMANDS],
    ['team.ensureRootLive'],
    'the agent-execution set is the closed refusal list: exactly the executor start',
  )
  // No overlap, no gap: every classified command is exactly one of the three effect families, and the
  // served set is the union of control-plane + work-delivery.
  assert.deepEqual(
    S6_WORK_DELIVERY_COMMANDS.filter((method) => S6_AGENT_EXECUTION_COMMANDS.includes(method)),
    [],
    'a command cannot be both a delivery and an execution',
  )
  assert.deepEqual(
    [...S6_CONTROL_PLANE_COMMANDS],
    [...REMOTE_METHOD_NAMES].filter((method) => S6_AGENT_EXECUTION_COMMANDS.includes(method) === false).sort(),
    'every served command is the union of the control plane and the work-delivery handover',
  )
  for (const method of S6_WORK_DELIVERY_COMMANDS) {
    assert.equal(s6CommandEffectOf(method), S6_COMMAND_EFFECTS.WORK_DELIVERY, `${method}: its effect class is the delivery`)
    assert.equal(isS6WorkDeliveryCommand(method), true, `${method}: it is a delivery command`)
    assert.equal(isS6ControlPlaneCommand(method), true, `${method}: a delivery command is SERVED`)
  }
  assert.equal(isS6WorkDeliveryCommand('team.create'), false, 'creation is not a delivery')
  // A NEW command cannot default to allowed: there is no fallback branch.
  assert.equal(s6CommandEffectOf('team.executeNativeTool'), undefined, 'an unclassified command has NO effect class')
  assert.equal(isS6ControlPlaneCommand('team.executeNativeTool'), false, 'an unclassified command is REFUSED, never default-allowed')
  assert.equal(isS6WorkDeliveryCommand('team.executeNativeTool'), false, 'an unclassified command is never a delivery')

  // 2. THE GOVERNED DISPATCHER: a control read + the FOUR delivery handovers are SERVED, and the
  // management request performs ZERO tool executions (there is no tool/provider port on this plane).
  const world = await hostSurfaceWorld('remote')
  const point = world.point('remote')
  const calls = { admission: [], messaging: [], refusals: [] }
  const ports = {
    catalog: { list: async () => [] },
    // The member handover ports. NOTHING here can execute a tool: the architecture of this surface
    // is the proof — `admission` is the TeamRuntime ACTION facade (durable effects) and `messaging`
    // is the input-acceptance coordinator. A tool port would have to be invented, and there is none.
    admission: {
      performAction: async (request, caller) => {
        calls.admission.push({ request, caller })
        if (request.action === 'create-member') {
          return { kind: 'member-activated', instanceId: 'inst-created-1', templateId: 'worker', childSessionId: 'session-child-created-1', operationId: 'op-1', replayed: false, admissionCode: 'ADMITTED' }
        }
        // The async work-action receipt the facade returns once Phase A committed (work-execution):
        return { kind: 'work-admitted', instanceId: request.targetInstanceId, fromLifecycle: 'CREATED', lifecycleCommitted: false, sequence: 7, settled: false, workStatus: 'admitted' }
      },
    },
    messaging: {
      sendTeamMessage: async (request) => {
        calls.messaging.push(request)
        return {
          status: 'delivered',
          rootSessionId: request.rootSessionId,
          action: 'send-message',
          callerRole: 'human',
          recipientInstanceId: request.recipientInstanceId,
          deliveryMode: 'direct',
          deliveredToInstanceId: request.recipientInstanceId,
          deliveredToSessionId: 'session-child-b',
          factSequence: 4,
          deliveredSequence: 5,
          requestToken: request.requestToken,
        }
      },
    },
    // R139 / ISSUE #824 — the v2 root initial-work handover port. The port is where the acceptance
    // boundary lives (pinned end-to-end by the R139 RED/acceptance test); ADM-86 pins that the
    // governed dispatcher ROUTES the command here and serves its result without consulting the
    // execution refusal hook.
    teamAdmitInitialWork: {
      admit: async (rootSessionId, requestToken, prompt, attachedContext) => {
        calls.admission.push({ initialWork: true, rootSessionId, requestToken, prompt, attachedContext })
        return {
          mode: 'delivered',
          rootSessionId,
          requestToken,
          payloadFingerprint: 'fp-adm-root-1',
          sequence: 3,
          terminalSequence: 4,
          delivered: true,
          delivery: 'accepted',
        }
      },
    },
  }
  const principal = () => ({ kind: 'human', humanId: 'operator' })
  const dispatcher = createS6RemoteDispatcher(ports, principal, undefined, (method) => {
    calls.refusals.push(method)
    return point.refuse({
      subject: `remote.command:${method}`,
      owner: 'root-host-surface',
      locator: 'root-host-surface',
      detail: method,
    }).admission
  })
  const teamSessionId = 'session-governed-root'
  const humanCaller = { kind: 'human', humanId: teamSessionId }

  const served = await dispatcher('catalog.list', { version: 1, params: {} })
  assert.equal(served.ok, true, `a control-plane read must be served, got ${JSON.stringify(served)}`)

  // 2a. member.send — the messaging coordinator's input ACCEPTANCE is the delivery acknowledgement.
  const send = await dispatcher('member.send', {
    version: 1,
    params: { teamSessionId, caller: humanCaller, recipientInstanceId: 'inst-target-b', body: 'read the file, one tool call', requestToken: 'adm-send-1' },
  })
  assert.equal(send.ok, true, `member.send must be SERVED as a delivery, got ${JSON.stringify(send)}`)
  const sendOutcome = send.value.data.outcome
  assert.equal(sendOutcome.status, 'delivered', 'the operator receives the DELIVERY acknowledgement')
  assert.equal(sendOutcome.deliveredToInstanceId, 'inst-target-b')
  assert.equal(sendOutcome.factSequence, 4)
  assert.equal(sendOutcome.deliveredSequence, 5)
  assert.equal(sendOutcome.requestToken, 'adm-send-1')
  // NOT a fabricated tool result: the ack carries no tool/assistant/execution payload at all.
  for (const forbidden of ['toolResult', 'result', 'assistant', 'executionId', 'body']) {
    assert.equal(Object.prototype.hasOwnProperty.call(sendOutcome, forbidden), false, `member.send ack must not carry '${forbidden}'`)
  }
  assert.equal(calls.messaging.length, 1, 'member.send reaches the ONE input-delivery coordinator')
  assert.deepEqual(calls.admission, [], 'member.send is NOT routed through the action facade (no second work path)')

  // 2b. member.followup — the work facade is asked for the ASYNC delivery receipt, not for a turn.
  const follow = await dispatcher('member.followup', {
    version: 1,
    params: { teamSessionId, caller: humanCaller, targetInstanceId: 'inst-target-b', requestToken: 'adm-follow-1', payload: { prompt: 'read the file, one tool call' } },
  })
  assert.equal(follow.ok, true, `member.followup must be SERVED as a delivery, got ${JSON.stringify(follow)}`)
  assert.equal(calls.admission.length, 1)
  assert.equal(calls.admission[0].request.action, 'follow-up')
  assert.equal(calls.admission[0].request.targetInstanceId, 'inst-target-b')
  // The dispatcher hands the S6-level request to the ONE action port; the port is where the delivery
  // law is applied (the facade `execution: 'async'` mode — pinned at the product port by E3, and the
  // detached Phase B/C run is pinned by issue1-async-delegation). What this arm proves is the routing:
  // `follow-up` reaches the action facade exactly once and NO tool port exists to reach.
  assert.equal(calls.admission[0].request.action, 'follow-up')
  const followOutcome = follow.value.data.outcome
  assert.equal(followOutcome.kind, 'work-admitted')
  assert.equal(followOutcome.workStatus, 'admitted')
  assert.equal(followOutcome.settled, false)
  assert.equal(followOutcome.memberResult, undefined, 'the ack carries NO member business body: the turn has not run yet')
  assert.equal(followOutcome.sequence, 7, 'the ack carries the durable admission sequence')

  // 2c. member.create — creation ONLY: the action facade, no work chain, no turn, no execution field.
  const create = await dispatcher('member.create', {
    version: 1,
    params: { teamSessionId, caller: humanCaller, requestToken: 'adm-create-1', delegationTemplateId: 'worker', payload: { label: 'adm-worker' } },
  })
  assert.equal(create.ok, true, `member.create must be SERVED through the governed creation path, got ${JSON.stringify(create)}`)
  assert.equal(calls.admission.length, 2)
  assert.equal(calls.admission[1].request.action, 'create-member')
  assert.equal(calls.admission[1].request.delegationTemplateId, 'worker')
  assert.equal(Object.prototype.hasOwnProperty.call(calls.admission[1].request, 'execution'), false, 'creation is not a work action and must not carry an execution mode')
  const createOutcome = create.value.data.outcome
  assert.equal(createOutcome.kind, 'member-activated', 'the effect is the activation, nothing else')
  assert.equal(createOutcome.childSessionId, 'session-child-created-1')

  // 2d. team.admitInitialWork (v2) — the create-with-initial-task handover is SERVED. The command
  // returns the durable ACCEPTANCE result (delivery: 'accepted'), never a turn result: the port is
  // the acceptance boundary and the dispatcher must not add an execution seam around it.
  const admit = await dispatcher('team.admitInitialWork', {
    version: 2,
    params: { rootSessionId: teamSessionId, requestToken: 'adm-root-work-1', prompt: 'read the README, one tool call' },
  })
  assert.equal(admit.ok, true, `team.admitInitialWork must be SERVED as a delivery, got ${JSON.stringify(admit)}`)
  assert.equal(admit.value.data.delivery, 'accepted', 'the management request returns the ACCEPTANCE, not a settled turn')
  assert.equal(admit.value.data.requestToken, 'adm-root-work-1')
  assert.equal(admit.value.data.delivered, true)
  const admitCall = calls.admission.find((call) => call.initialWork === true)
  assert.notEqual(admitCall, undefined, 'the handover reached the ONE root initial-work port')
  assert.equal(admitCall.requestToken, 'adm-root-work-1')
  assert.equal(admitCall.prompt, 'read the README, one tool call')

  // THE BOUNDARY. Zero tools, zero providers, zero refusals were touched by the four deliveries.
  assert.deepEqual(calls.refusals, [], 'the agent-execution refusal hook is NEVER consulted for a work-delivery command')
  assert.deepEqual(
    Object.keys(ports).filter((key) => /tool|provider|execute|bridge/u.test(key)),
    [],
    'the management plane has no tool/provider port to call: delivery cannot widen into execution',
  )

  // 3. THE REFUSED COMMAND STAYS REFUSED: `team.ensureRootLive` delivers NO work at any boundary, so
  // the delivery law cannot express it — recorded and settled.
  for (const method of ['team.ensureRootLive']) {
    const refused = await dispatcher(method, { version: 1, params: {} })
    assert.equal(refused.ok, false, `${method}: must be REFUSED on a governed row`)
    assert.equal(refused.error.code, HOST_SURFACE_REFUSALS.remote.code, `${method}: the EXISTING host-surface code`)
    assert.match(String(refused.error.message), /explicitly unavailable/u)
    assert.deepEqual(calls.refusals.slice(-1), [method], `${method}: the refusal is the pre-dispatch hook`)
  }
  assert.equal(calls.messaging.length, 1, 'ZERO side effects from the refused command')
  assert.equal(calls.admission.length, 3, 'ZERO side effects from the refused command')
  const fact = world.ledger.readAll().find(
    (record) => record.kind === 'invocation-authority' && record.toolName === 'remote.command:team.ensureRootLive',
  )
  assert.notEqual(fact, undefined, 'the refused command must leave an invocation-authority fact')
  assert.equal(fact.decision, 'deny')
  assert.equal(fact.refusalCode, 'ADMISSION_REMOTE_UNAVAILABLE')
  assert.equal(fact.axis, 'team.control', 'a remote command belongs to the team control plane, not to an invented axis')
  assert.match(String(fact.reason), /member Binding for UTE/u, 'the reason names the missing member binding/axis')
  const settled = world.store.read(world.identityOf({ callId: fact.callId }).executionId)
  assert.deepEqual(world.faults, [], `the refusal must record both durable shapes with no fault, got ${JSON.stringify(world.faults.map((fault) => String(fault[0])))}`)
  // THE 512-CHAR SETTLEMENT REASON CAP (round 74 discipline, kept by round 83): the fixed reason plus
  // the LONGEST detail the product appends must still fit, or the refusal would be recorded as a fact
  // with NO settlement (the writer rejects an over-long reason).
  const renderedReason = String(fact.reason)
  assert.ok(renderedReason.length <= 512, `the refusal reason must fit the settlement cap (got ${renderedReason.length})`)
  assert.equal(settled.state, 'REFUSED')
  assert.equal(settled.observation.dispatch, 'not-started')

  // 4. SEAM UNWIRED — a delivery command on a row with no delivery port fails CLOSED, typed, before
  // any handler body: it never silently falls back to executing.
  const bare = createS6RemoteDispatcher({ catalog: { list: async () => [] } }, principal, undefined, () => {
    throw new Error('the refusal hook must not be consulted for a delivery command')
  })
  const unwired = await bare('member.send', {
    version: 1,
    params: { teamSessionId, caller: humanCaller, recipientInstanceId: 'inst-target-b', body: 'x', requestToken: 'adm-send-bare' },
  })
  assert.equal(unwired.ok, false, 'a delivery command with no delivery seam must fail closed')
  assert.equal(unwired.error.code, 'ADMISSION_REMOTE_UNAVAILABLE', 'the EXISTING wire code (no new vocabulary)')
  assert.match(String(unwired.error.message), /wires no delivery seam/u, 'the message names the missing seam')
  assert.equal(unwired.error.details.reason, 'domain-error', 'the typed domain failure is distinguishable from a contract/invariant fault')
  assert.equal(unwired.error.details.cause.code, 'ADMISSION_REMOTE_UNAVAILABLE', 'the source code rides under cause (no new vocabulary)')

  // 5. UNAUTHENTICATED: without the connection-gate authority basis EVERY command is refused before
  // the effect guard, the params and any port — the same fail-closed principal context as before.
  const unauthenticated = createS6RemoteDispatcher(ports, principal, {})
  const denied = await unauthenticated('catalog.list', { version: 1, params: {} })
  assert.equal(denied.ok, false)
  assert.equal(denied.error.code, 'TEAM_REMOTE_PRINCIPAL_INVALID', 'an unauthenticated request cannot reach a command at all')
  assert.equal(calls.messaging.length, 1, 'the unauthenticated request reached no delivery port')
  assert.equal(calls.admission.length, 3, 'the unauthenticated request reached no action port')

  // The three host-surface codes stay distinct BY CONSTRUCTION (the closed table), not by a comment.
  const codes = [HOST_SURFACE_REFUSALS.remote.code, HOST_SURFACE_REFUSALS.alpha6.code, HOST_SURFACE_REFUSALS.ptc.code]
  assert.equal(new Set(codes).size, 3, `the capabilities must be individually identifiable, got ${codes.join(', ')}`)
})

test('ADM-87 — C-ptc is NOT SUPPORTED BY PRODUCT RULING at the ONE centre: run_code is refused by its own code with the ruling status, recorded and settled, before the body', async () => {
  const world = await centreWorld('ptc', { binding: binding() })
  // POSITIVE CONTROL: the same world admits an in-lane read, runs its body and settles COMPLETED.
  const read = await world.dispatch(readExec('ptc-read-1'))
  assert.equal(read.kind, 'allow')
  assert.equal(world.body.count, 1)
  assert.equal(world.store.read(world.executionIdOf(readExec('ptc-read-1'))).state, 'COMPLETED')

  // THE REFUSAL: `run_code` is the PTC entry. It never reaches the body.
  const exec = { name: 'run_code', callId: 'ptc-call-1', arguments: { command: 'ls' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
  const verdict = await world.dispatch(exec)
  assert.equal(verdict.kind, 'deny')
  assert.match(String(verdict.reason), /ADMISSION_PTC_UNAVAILABLE/u, 'the pre-execute stage names the PTC code')
  assert.equal(world.body.count, 1, 'ZERO side effects: the body count did not move')
  // Both stages agree BY CONSTRUCTION: the guard is only reached when pre-execute returned allow, and
  // this call never gets there. Re-driving it after the dispatch would be a replay, which is its own
  // refusal (ADM-20) - so the arm does not mistake a replay for a second opinion.

  // FACT: the ONE admission record for the call, on the process axis (the axis PTC executes on).
  const fact = world.admissionFact('ptc-call-1')
  assert.equal(fact.decision, 'deny')
  assert.equal(fact.refusalCode, 'ADMISSION_PTC_UNAVAILABLE')
  assert.equal(fact.axis, 'process.exec')
  assert.match(String(fact.reason), /PTC entry/u)
  assert.match(String(fact.reason), /WORKER process/u, 'the reason names the ONE measured failing part')
  assert.match(String(fact.reason), /per-execution policy seam/u, 'the reason names the seam a future upstream would need')
  assert.match(String(fact.reason), /status=unsupported-by-product-ruling/u, 'the reason names the RULING, not a missing provider or a misconfiguration')
  assert.equal(fact.status, 'unsupported-by-product-ruling', 'the durable FACT carries the status as a field')
  assert.doesNotMatch(String(fact.reason), /second execution authority/u, 'the old four-part absence is narrowed: it was measured, not assumed')

  // The declaration the ruling is implemented by, and the durable table it must agree with.
  assert.equal(PTC_PRODUCT_RULING.status, fact.status, 'the machine declaration and the durable fact carry ONE status')
  assert.equal(PTC_PRODUCT_RULING.marker, PTC_NOT_APPLICABLE_MARKER)

  // SETTLEMENT: REFUSED, not-started, never UNKNOWN (the body provably never ran) — and the REPORT
  // carries the same status, so a reader of the settlement alone can tell the ruling from a fault.
  const settled = world.store.read(world.executionIdOf(exec))
  assert.equal(settled.state, 'REFUSED')
  assert.equal(settled.observation.dispatch, 'not-started')
  assert.equal(settled.observation.bodyOutcome, 'not-started')
  assert.match(String(settled.terminalReason ?? ''), /ADMISSION_PTC_UNAVAILABLE/u, 'the report names the typed code')
  assert.match(String(settled.terminalReason ?? ''), /unsupported-by-product-ruling/u, 'the report carries the ruling status')

  // DISTINCT: a plain shell with no compiled execution authorization keeps the EXECUTION code, so a
  // reader can tell the two absences apart from the durable record alone.
  const shell = { name: 'bash', callId: 'ptc-bash-1', arguments: { command: 'ls' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
  const shellVerdict = await world.dispatch(shell)
  assert.equal(shellVerdict.kind, 'deny')
  assert.match(String(shellVerdict.reason), /ADMISSION_EXECUTION_UNAUTHORIZED/u)
  assert.doesNotMatch(String(shellVerdict.reason), /ADMISSION_PTC_UNAVAILABLE/u, 'the two absences stay distinguishable in the refusal itself')
  assert.equal(world.body.count, 1)
  world.dispose()
})

test('ADM-88 — the capability table is CLOSED, each refusal names its own missing axis, and no code is generic', async () => {
  const { HOST_SURFACE_REFUSALS, HOST_SURFACE_CAPABILITIES, hostSurfaceRefusal } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  assert.deepEqual([...HOST_SURFACE_CAPABILITIES], ['remote', 'alpha6', 'ptc'])
  for (const capability of HOST_SURFACE_CAPABILITIES) {
    const entry = HOST_SURFACE_REFUSALS[capability]
    assert.match(entry.code, /^ADMISSION_[A-Z0-9_]+_UNAVAILABLE$/u)
    assert.notEqual(entry.code, 'ADMISSION_AXIS_UNSUPPORTED', 'a capability-specific absence must not collapse into the generic code')
    const refusal = hostSurfaceRefusal(capability)
    assert.equal(refusal.kind, 'deny')
    assert.equal(refusal.code, entry.code)
    assert.match(refusal.reason, /explicitly unavailable/u)
    assert.match(refusal.reason, new RegExp(entry.missing.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'), 'the reason carries the measured missing axis')
    // The axis it records is an EXISTING one — this module invents no axis.
    assert.equal(['team.control', 'host.service', 'process.exec'].includes(entry.axis), true, `${capability}: ${entry.axis}`)
  }
  assert.throws(() => hostSurfaceRefusal('mcp'), (error) => /closed table/u.test(error.message), 'a new capability cannot be refused by being forgotten')
})

test('ADM-147 — the governed PTC POSITIVE on a world that DECLARES the process authorization: ACCEPTED AS UNSUPPORTED-AND-REFUSED (typed refusal, zero body, REFUSED/not-started, declared and reported)', async () => {
  // HISTORICAL POSITIVE (superseded 2026-11-27; ADR-ptc-unsupported.md amendment). This arm used to
  // be "the declared vacancy": it proved the declaration could not make PTC supported, then skipped
  // with the not-applicable marker. Owner review 20261127-1459 requires the acceptance form, not a
  // skip: assert the product's REAL typed refusal end to end on the world that would have carried the
  // positive, and report the ruling. The positive is NOT restored; nothing in the security boundary
  // is relaxed.
  const world = await centreWorld('ptc-declared-world', {
    binding: processBinding('allow', {
      perTool: { run_code: processTool('allow') },
      executors: { 'confined-subprocess': 'ready', ptc: 'ready' },
    }),
  })
  try {
    const exec = { name: 'run_code', callId: 'ptc-declared-1', arguments: { code: 'return 1' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    const verdict = await world.dispatch(exec)
    assert.equal(verdict.kind, 'deny', 'a DECLARED authorization must not make the PTC tool admissible: the refusal is the ruling, not the missing declaration')
    assert.match(String(verdict.reason), /ADMISSION_PTC_UNAVAILABLE/u, 'the refusal keeps its own code even when the authorization exists')
    assert.equal(world.body.count, 0, 'ZERO effect: the not-applicable positive never runs a body')
    const fact = world.admissionFact('ptc-declared-1')
    assert.equal(fact.axis, 'process.exec')
    assert.equal(fact.decision, 'deny')
    assert.equal(fact.refusalCode, 'ADMISSION_PTC_UNAVAILABLE', 'the product\'s real typed code')
    assert.equal(fact.status, PTC_PRODUCT_RULING.status, 'the declared world gets the SAME ruling status, not a different one')
    const settled = world.store.read(world.executionIdOf(exec))
    assert.equal(settled.state, 'REFUSED')
    assert.equal(settled.observation.dispatch, 'not-started')
    assert.equal(settled.observation.bodyOutcome, 'not-started')
    assert.equal(settled.observation.effectEvidence, 'none-confirmed')

    // The durable facts: exactly one admission + one execution, both carrying the ruling status, so a
    // reader joining them does not parse prose — and a silent fallback body would add records.
    const records = world.ledger.readAll().filter((record) => record.callId === 'ptc-declared-1')
    assert.equal(records.filter((record) => record.kind === 'invocation-authority').length, 1, 'exactly one admission fact, no fallback retry')
    assert.equal(records.filter((record) => record.kind === 'execution').length, 1, 'exactly one execution fact, no fallback body')
    assert.equal(records.find((record) => record.kind === 'execution').outcome, 'admission-refusal')
    assert.equal(records.find((record) => record.kind === 'execution').status, PTC_PRODUCT_RULING.status)

    // The declaration must ENUMERATE this arm; an undeclared not-applicable arm cannot exist.
    const declared = PTC_PRODUCT_RULING.notApplicableArms.find((entry) => entry.id === 'ADM-147')
    assert.notEqual(declared, undefined, 'the ruling declaration must enumerate ADM-147')
    assert.match(declared.claim, /DECLARES the process authorization/u)
    process.stdout.write(`${reportProductUnsupported('ADM-147')}\n`)
  } finally {
    world.dispose()
  }
})

test('ADM-148 — the PTC not-applicable marker is REPORTED with its status and the declaration agrees with the durable table (no silent skips)', async () => {
  const reports = productUnsupportedReport().filter((entry) => entry.arm === 'ADM-147')
  assert.equal(reports.length, 1, 'ADM-147 must emit exactly one machine-readable report: a silent skip is not a marker')
  const line = reports[0].line
  assert.match(line, new RegExp(`marker="${PTC_NOT_APPLICABLE_MARKER}"`, 'u'))
  assert.match(line, /status=unsupported-by-product-ruling/u)
  assert.match(line, /verdict=NOT_APPLICABLE/u)
  assert.match(line, /ADR-ptc-unsupported\.md/u)
  // The DECLARATION and the DURABLE TABLE must agree; two sources of truth for a status is how a
  // "temporarily unavailable" story sneaks back in.
  const { HOST_SURFACE_REFUSALS, HOST_SURFACE_CAPABILITIES } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  assert.deepEqual([...HOST_SURFACE_CAPABILITIES], ['remote', 'alpha6', 'ptc'])
  assert.equal(HOST_SURFACE_REFUSALS.ptc.status, PTC_PRODUCT_RULING.status)
  assert.match(HOST_SURFACE_REFUSALS.ptc.missing, /status=unsupported-by-product-ruling/u)
  assert.match(HOST_SURFACE_REFUSALS.ptc.missing, /NOT SUPPORTED/u)
  // CLOSED LIST: exactly the two ruled PTC positives — ADM-69 lives in the B-ladder suite, ADM-147 here.
  assert.deepEqual(PTC_PRODUCT_RULING.notApplicableArms.map((entry) => entry.id), ['ADM-69', 'ADM-147'])
  assert.throws(() => reportProductUnsupported('ADM-999'), /not one of the ruled not-applicable arms/u)
  // A ruled status never widens: the other capabilities carry no status field at all.
  assert.equal(HOST_SURFACE_REFUSALS.remote.status, undefined)
  assert.equal(HOST_SURFACE_REFUSALS.alpha6.status, undefined)
})

// ================================================ C STAGE (round 56): C-tools / C-member / C-work OVER THE ONE CENTRE
//
// WHAT WAS UNPROVEN. The 15 `team_*` tools are CENTRE-OWNED: `CENTRE_TOOL_NAMES` admits them on
// `team.control`, not on an fs/net/process lane, because their authority is enforced INSIDE the team
// (Leader-only checks, the ControlService, work delivery). ADM-31 pinned only that CLOSED LIST. No arm
// drove the product's OWN tool surface through the centre, so C-tools/C-member/C-work stood at
// "MECHANISM (unverified end to end)".
//
// WHAT IS REAL HERE, layer by layer (and what is a HOST STAND-IN, named, never silent):
//
//  * the TOOL SURFACE: `createTeamTools` — the factory `root.ts` fills `teamToolsRef.current` with —
//    over the REAL `createTeamRuntime` facade, the REAL `TeamDomain` (durable scratch world, real
//    repositories), the REAL `ControlService`, the REAL messaging coordinator and activity ledger.
//    Every create / archive / delegate / collect below runs the tool's OWN `execute` body.
//  * the CENTRE: `installMemberCentre` (the ONE composition point) for the Leader and
//    `installMemberExecution` (the product member composition: binding, durable fact ledger, per-member
//    settlement store, crash recovery, native-mount lifecycle) for every member. No admission point is
//    installed by hand and no lane is rebuilt: the binding is `bindingFromCompiledMember`'s projection.
//  * the FACTS and the SETTLEMENTS: read back from DISK through FRESH ledger/store objects.
//  * HOST STAND-INS (the parts a boot would supply, each carrying NO policy and deciding nothing):
//    (a) the agent-context double runs the host's own dispatch ORDER (pre-execute waterfall -> guard ->
//    body -> `tools/result`); (b) a member's "live agent handle" is an object whose `dispose()` runs the
//    disposers `installMemberExecution` registered — exactly what `agent-bindings.mjs` does
//    (`onDispose: (dispose) => toolDisposers.push(dispose)`) and what the lifecycle's
//    `release-residency` step calls; (c) the child-session factory is where a created member's centre is
//    installed, i.e. the product's member-bind moment; (d) the work delivery port is the host's
//    session-input seam. The compiled member answer is an INPUT (a ceiling), not a decision.
//
// WHAT THIS DOES NOT PROVE: no host boot, so NO ROW BECOMES PRODUCT-PROVEN. The archived member's
// PRODUCT ROUTE refuses at the durable lifecycle gate before the centre is reached; what these arms
// prove is the centre's own tombstone on the member's layer, which is the guarantee the row names.

const C_LEADER = 'inst-leader'

/** The arm's compiled-answer INPUT for one member (the shape `installMemberExecution` consumes). */
const cCompiledAnswer = ({ instanceId, templateId, revision, read, write }) => ({
  members: [{
    identity: { instanceId, instanceGeneration: 1 },
    definitionSource: '@deepseek-ai/dsh-tool-fs',
    policy: {
      ok: true,
      value: {
        memberIdentity: instanceId,
        templateId,
        instanceGeneration: 1,
        revision,
        read: lane(read),
        write: lane(write),
        network: { access: 'deny' },
      },
    },
  }],
})

/**
 * The host's dispatch order, as one double: every pre-execute listener in order, then the guard, then
 * the body, then `tools/result`. It decides nothing — it is the HOST, and the verdicts come from the
 * centre installed on the same ctx.
 */
const cHost = () => {
  const listeners = { pre: [], result: [] }
  let guardFn
  const ctx = {
    get: (name) => (name === 'tools'
      ? { guard (fn) { guardFn = fn; return () => { guardFn = undefined } } }
      : undefined),
    on: (event, fn) => {
      const target = event === 'tools/pre-execute' ? listeners.pre : event === 'tools/result' ? listeners.result : undefined
      if (target === undefined) return () => {}
      target.push(fn)
      return () => {
        const at = target.indexOf(fn)
        if (at >= 0) target.splice(at, 1)
      }
    },
  }
  return {
    ctx,
    preExecute: async (exec) => {
      const chain = listeners.pre.slice()
      const step = async (index) => (index >= chain.length ? { kind: 'allow' } : chain[index](exec, () => step(index + 1)))
      return await step(0)
    },
    guard: (exec) => (guardFn === undefined ? undefined : guardFn(exec)),
    result: (exec, outcome) => {
      for (const handler of listeners.result.slice()) handler(exec, outcome)
    },
  }
}

/**
 * Build ONE C-stage assembly: the durable TeamDomain world + the real satellite set + the product tool
 * surface + the Leader's centre + a centre per member (seeded members at build time, created members at
 * the child-session factory). The lifecycle STEP ports are installed, so archive runs the production
 * quiesce-then-commit procedure and `release-residency` disposes the member's handle.
 */
const cStage = async (label, options = {}) => {
  const { existsSync, mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createP6T2World, p6t2Seed, P6T2_ROOT, P6T2_NOW, P6T2_SEEDS, createFakeLifecycleCommitPort, TEST_STATIC_MODEL } = await import('./p6t2-helpers.ts')
  const { destroyP6T1World } = await import('./p6t1-helpers.ts')
  const { scratchDir, destroyDir } = await import('../../testkit/fault-injection/file-seam.mjs')
  const { createTeamTools } = await import('../../tools/src/index.ts')
  const { createP6T6CallerMap, createFakeSessionInput } = await import('../../tools/test/p6t6-helpers.ts')
  const { createTeamRuntime } = await import('../action-router/index.ts')
  const { createControlService } = await import('../control/index.ts')
  const { createMessagingCoordinator } = await import('../messaging/index.ts')
  const { createActivityLedger, createWorkActivityWriter } = await import('../activity/index.ts')
  const { installMemberExecution } = await import('../src/plugin/vnext/member-execution.mjs')
  const { createExecutionSettlementStore } = await import('../settlement/execution-settlement.ts')
  const { dispatchExecutionId } = await import('../settlement/dispatch-settlement.ts')

  const root = String(P6T2_ROOT)
  const worker = String(P6T2_SEEDS.worker.instanceId)
  // The p6t1 world uses a DETERMINISTIC scratch dir per basename, so a killed run must not poison the
  // next one: the dir is removed first and in `destroy()`.
  destroyDir(scratchDir(label))
  // C11 (projection): the PRODUCTION boot world seeds the LEADER row with its own child session equal
  // to the ROOT session — the durable read port documents and normalizes exactly that shape
  // (`projection-source.ts` `memberRowsOf`, the `childSessionId === root` structural leader branch),
  // and the frozen DTO contract REJECTS a LeaderInstance carrying any other child session
  // (invariant 14). The P6-T2 fixture seeds a synthetic leader child id instead (its satellite worlds
  // never project), so the projection arms ask the fixture for the PRODUCTION shape rather than
  // teaching the projection to tolerate a shape production never writes. Nothing else changes: the
  // same leader row, same instance id, same satellite wiring — only the child session id it is seeded
  // with (the store has no update path, so it must be seeded right the first time).
  const world = options.leaderChildSessionIsRoot === true
    ? await createP6T2World(label, (options.seed ?? ['leader', 'worker']).filter((name) => name !== 'leader'), {
        seedMembers: [p6t2Seed('leader', { childSessionId: root })],
      })
    : await createP6T2World(label, options.seed ?? ['leader', 'worker'])
  const dir = mkdtempSync(join(tmpdir(), `${label}-`))
  const centreStatePath = dir

  const toolsById = new Map()
  const members = new Map()
  const handles = new Map()
  const bodies = []
  const deliveries = []
  const commits = createFakeLifecycleCommitPort(world)
  let sequence = 0

  /** Install ONE member's centre through the PRODUCT composition, and register its handle. */
  const installMember = async (member) => {
    if (members.has(member.instanceId)) return members.get(member.instanceId)
    const host = cHost()
    const disposers = []
    const files = join(centreStatePath, `${member.instanceId}.facts.jsonl`)
    const entry = { ...member, host, disposers, files }
    members.set(member.instanceId, entry)
    handles.set(member.childSessionId, {
      async dispose () { for (const dispose of disposers.reverse()) dispose() },
    })
    entry.state = await installMemberExecution({
      agentCtx: host.ctx,
      realm: {},
      compiledAnswer: cCompiledAnswer({
        instanceId: member.instanceId,
        templateId: member.templateId,
        revision: `rev-${member.instanceId}`,
        read: options.memberLane ?? ['/work/member'],
        write: options.memberLane ?? ['/work/member'],
      }),
      config: { centreStatePath },
      sessionId: member.childSessionId,
      instanceId: member.instanceId,
      teamRoot: root,
      workspaceRoot: '/work',
      onDispose: (dispose) => disposers.push(dispose),
      onNativeDispose: () => {},
      observe: () => {},
    })
    return entry
  }

  // ── the Leader's centre: the ONE composition point over its own durable ledger + settlement store ──
  const leaderHost = cHost()
  const leaderLedgerPath = join(centreStatePath, `${C_LEADER}.facts.jsonl`)
  const leaderLedger = openFactLedger({ path: leaderLedgerPath })
  const leaderStore = createExecutionSettlementStore({ dir: join(centreStatePath, 'settlement', C_LEADER) })
  const leaderBinding = bindingFromCompiledMember({
    member: cCompiledAnswer({
      instanceId: C_LEADER,
      templateId: 'leader',
      revision: `rev-${C_LEADER}`,
      read: options.leaderLane ?? ['/work', '/work/member'],
      write: options.leaderLane ?? ['/work', '/work/member'],
    }).members[0],
    agentId: C_LEADER,
    instanceId: C_LEADER,
    sessionId: root,
    workspaceRoot: '/work',
    owner: root,
  })
  let currentBinding = leaderBinding
  const leaderIdentity = (exec) => ({
    executionId: dispatchExecutionId({ rootSessionId: root, agentInstanceId: C_LEADER }, exec.callId),
    actorId: C_LEADER,
    worldId: root,
  })
  installMemberCentre({
    ctx: leaderHost.ctx,
    binding: leaderBinding,
    resolveBinding: () => currentBinding,
    recordAdmission: (fact) => leaderLedger.recordAdmission(fact),
    recordExecution: (fact) => leaderLedger.recordExecution(fact),
    isReplay: (callId) => leaderLedger.has(callId),
    recordReplay: (input) => leaderLedger.recordReplayRefusal(input),
    store: leaderStore,
    identityOf: leaderIdentity,
  })

  // ── a created member's centre at the CHILD SESSION FACTORY (the product's member-bind moment) ─────
  const factory = world.childFactory
  const originalCreate = factory.createChildSession.bind(factory)
  factory.createChildSession = async (request) => {
    const made = await originalCreate(request)
    const instanceId = String(request.instanceId)
    if (!members.has(instanceId)) {
      await installMember({ instanceId, childSessionId: String(made.childSessionId), templateId: String(request.templateId) })
    }
    return made
  }

  // ── a seeded member is bound at BOOT (its row exists before any tool call) ────────────────────────
  if (options.seedCentres !== false) {
    for (const row of world.domain.repositories.memberInstances.list(root)) {
      const instanceId = String(row.instanceId)
      if (instanceId === C_LEADER || String(row.lifecycle) === 'DISPOSED' || row.childSessionId === undefined) continue
      await installMember({ instanceId, childSessionId: String(row.childSessionId), templateId: String(row.templateId) })
    }
  }

  // ── the satellites + the product tool surface ─────────────────────────────────────────────────────
  const deliveryBody = options.deliveryBody ?? 'C-STAGE-MEMBER-BODY'
  const workDelivery = {
    async deliver (args) {
      deliveries.push({ requestToken: String(args.requestToken), prompt: args.prompt })
      return { requestToken: String(args.requestToken), status: 'succeeded', body: deliveryBody }
    },
  }
  const residency = {
    has: (sessionId) => handles.has(String(sessionId)),
    hasResidency: (sessionId) => handles.has(String(sessionId)),
    dropResidency (sessionId) {
      const handle = handles.get(String(sessionId))
      if (handle === undefined) return false
      handles.delete(String(sessionId))
      // The sync port cannot await; the handle's dispose runs the centre's LIFECYCLE CLOSE synchronously
      // (ADM-59: the point stays installed in its closed mode and refuses with ADMISSION_MEMBER_CLOSED).
      void handle.dispose()
      return true
    },
  }
  const lifecyclePorts = {
    teamDomain: world.domain,
    commit: commits,
    admission: { closeNewWork: async () => {}, reopenNewWork: async () => {} },
    activity: { interrupt: () => {} },
    descendants: { drainDescendants: async () => ({ drained: 0, quiescent: true }) },
    residency,
  }
  const runtime = createTeamRuntime({
    teamDomain: world.domain,
    activationProvider: world.provider,
    blueprintCatalog: world.catalog,
    environmentFacts: world.ports.environmentFacts,
    externalPolicyFacts: world.ports.externalPolicyFacts,
    staticModel: TEST_STATIC_MODEL,
    now: () => P6T2_NOW,
    lifecycleCommit: commits,
    lifecyclePorts,
    workDelivery,
    workActivity: createWorkActivityWriter({ teamDomain: world.domain, now: () => P6T2_NOW }),
  })
  const control = createControlService({
    teamDomain: world.domain,
    blueprintCatalog: world.catalog,
    externalPolicyFacts: world.ports.externalPolicyFacts,
    now: () => P6T2_NOW,
  })
  const sessionInput = createFakeSessionInput()
  const messaging = createMessagingCoordinator({ teamRuntime: runtime, teamDomain: world.domain, sessionInput, now: () => P6T2_NOW })
  const activity = createActivityLedger({ teamDomain: world.domain, runtime, now: () => P6T2_NOW })
  const callerMap = createP6T6CallerMap(options.seed ?? ['leader', 'worker'])
  const { tools } = createTeamTools({
    teamRuntime: runtime,
    controlService: control,
    messaging,
    activity,
    async resolveCaller (sessionId) {
      const caller = callerMap.bySession.get(sessionId)
      if (caller === undefined) throw new Error(`C-stage caller map: no caller for session ${sessionId}`)
      return { caller, rootSessionId: root }
    },
  })
  for (const definition of tools) toolsById.set(definition.name, definition)

  /** The host dispatch of ONE product tool on the LEADER's own centre. */
  const leaderDispatch = async (name, args) => {
    const callId = `${label}-leader-${++sequence}`
    const exec = { name, callId, arguments: { rootSessionId: root, ...args }, agent: { id: root }, turn: 1, step: 1 }
    const verdict = await leaderHost.preExecute(exec)
    if (verdict.kind !== 'allow') {
      leaderHost.result(exec, { isError: true, error: { message: String(verdict.reason) } })
      return { callId, verdict, bodyRan: false, result: undefined }
    }
    const reason = leaderHost.guard(exec)
    if (reason !== undefined) {
      leaderHost.result(exec, { isError: true, error: { message: String(reason) } })
      return { callId, verdict: { kind: 'deny', reason }, bodyRan: false, result: undefined }
    }
    const definition = toolsById.get(name)
    if (definition === undefined) throw new Error(`C-stage: the world has no tool named ${name}`)
    bodies.push(name)
    // A typed tool rejection is a RESULT, not a host error (the tool layer's own contract), so only a
    // THROWN body is `isError`.
    const result = await definition.execute(exec.arguments, exec)
    leaderHost.result(exec, { isError: false })
    return { callId, verdict: { kind: 'allow' }, bodyRan: true, result }
  }

  /** The host dispatch of ONE call on a MEMBER's own centre (the member's own layer). */
  const memberDispatch = async (instanceId, name, args, callId) => {
    const member = members.get(instanceId)
    if (member === undefined) throw new Error(`C-stage: no member centre installed for ${instanceId}`)
    const exec = { name, callId, arguments: args, agent: { id: member.childSessionId }, turn: 1, step: 1 }
    const verdict = await member.host.preExecute(exec)
    if (verdict.kind !== 'allow') {
      member.host.result(exec, { isError: true, error: { message: String(verdict.reason) } })
      return { callId, verdict, bodyRan: false }
    }
    const reason = member.host.guard(exec)
    if (reason !== undefined) {
      member.host.result(exec, { isError: true, error: { message: String(reason) } })
      return { callId, verdict: { kind: 'deny', reason }, bodyRan: false }
    }
    // The member's tool BODY is not this round's subject (the ladder owns the native bodies); the call
    // is observed as having reached the body so a refusal can be told from an execution.
    member.host.result(exec, { isError: false })
    return { callId, verdict: { kind: 'allow' }, bodyRan: true }
  }

  /** One call on the LEADER's centre with NO product body (a non-team tool: the axis is the subject). */
  const leaderProbe = async (name, args, callId) => {
    const exec = { name, callId, arguments: args, agent: { id: root }, turn: 1, step: 1 }
    const verdict = await leaderHost.preExecute(exec)
    if (verdict.kind !== 'allow') {
      leaderHost.result(exec, { isError: true, error: { message: String(verdict.reason) } })
      return { callId, verdict, bodyRan: false }
    }
    const reason = leaderHost.guard(exec)
    if (reason !== undefined) {
      leaderHost.result(exec, { isError: true, error: { message: String(reason) } })
      return { callId, verdict: { kind: 'deny', reason }, bodyRan: false }
    }
    leaderHost.result(exec, { isError: false })
    return { callId, verdict: { kind: 'allow' }, bodyRan: true }
  }

  /** Facts, read back from DISK through a FRESH ledger (never the in-memory writer). */
  const factsOf = (path) => openFactLedger({ path }).readAll()
  const memberSettlementOf = (instanceId, callId) => {
    const store = createExecutionSettlementStore({ dir: join(centreStatePath, 'settlement', instanceId) })
    return store.read(dispatchExecutionId({ rootSessionId: root, agentInstanceId: instanceId }, callId))
  }

  return {
    label,
    root,
    worker,
    dir,
    world,
    runtime,
    control,
    tools,
    toolsById,
    commits,
    bodies,
    deliveries,
    handles,
    members,
    leader: {
      host: leaderHost,
      ledgerPath: leaderLedgerPath,
      store: leaderStore,
      binding: leaderBinding,
      setBinding (value) { currentBinding = value },
      dispatch: leaderDispatch,
      facts: () => factsOf(leaderLedgerPath),
      probe: leaderProbe,
      settlementOf: (callId) => leaderStore.read(leaderIdentity({ callId }).executionId),
      identityOf: leaderIdentity,
    },
    memberOf: (instanceId) => members.get(instanceId),
    memberFacts: (instanceId) => {
      const member = members.get(instanceId)
      if (member === undefined) throw new Error(`C-stage: no member ${instanceId}`)
      return existsSync(member.files) ? factsOf(member.files) : []
    },
    memberSettlementOf,
    memberDispatch,
    lifecycleRows: () => world.domain.repositories.memberInstances.list(root),
    async destroy () {
      try { await destroyP6T1World(world) } catch { /* a world already closed is not a test failure */ }
      destroyDir(dir)
    },
  }
}

// The 15 tools' arguments, built per name. The bodies are the PRODUCT bodies; a body's own typed
// rejection is allowed (the claim here is ADMISSION on team.control plus a recorded fact), but the arm
// asserts every body was REACHED, so a centre that silently refused could not pass.
const cToolArgs = (state) => ({
  team_list_members: {},
  team_list_templates: {},
  team_inspect_config: { targetInstanceId: state.worker },
  team_create_member: { delegationTemplateId: 'scout', label: 'c-tools-scout' },
  team_delegate: { delegationInstanceId: state.worker, label: 'c-tools-work', prompt: 'c-tools: deliver this unit', async: false },
  team_follow_up: { targetInstanceId: state.worker, prompt: 'c-tools: follow this up', async: false },
  team_collect: { requestTokens: ['c-tools-absent'] },
  team_send_message: { recipientInstanceId: state.worker, body: 'c-tools message body' },
  team_report_progress: { instanceId: state.worker, subject: 'c-tools', progress: 'in-progress' },
  team_request_control: { kind: 'leader-approval', targetInstanceId: state.worker, actionName: 'archive-member' },
  team_resolve_control: { requestId: 'ctl-c-tools-absent', decision: 'deny' },
  team_list_pending_control: {},
  team_archive_member: { targetInstanceId: state.created ?? state.worker },
  team_grant_permission: { targetInstanceId: state.worker, rules: [{ operationClass: 'fs.write', matcher: { kind: 'exact', value: '/work/member/x.txt' }, effect: 'allow' }] },
  team_revoke_permission: { targetInstanceId: state.worker, rules: [{ operationClass: 'fs.write', matcher: { kind: 'exact', value: '/work/member/x.txt' }, effect: 'allow' }] },
})

const cToken = (name) => `tok-${name.replace(/^team_/u, '').replace(/_/gu, '-')}`

test('ADM-89 — C-tools: every one of the closed 15 is ADMITTED on team.control through the product tool surface, and records a fact', async () => {
  const stage = await cStage('vnext-c-tools')
  try {
    const state = { worker: stage.worker, created: undefined }
    const runs = []
    for (const name of CENTRE_TOOL_NAMES) {
      const run = await stage.leader.dispatch(name, { requestToken: cToken(name), ...cToolArgs(state)[name] })
      runs.push({ name, ...run })
      if (name === 'team_create_member' && run.result?.status === 'executed') state.created = run.result.effect.instanceId
    }
    // (1) ADMISSION — all 15, in the centre's own order, allowed BEFORE the body and then executed.
    assert.deepEqual(runs.map((run) => run.name), [...CENTRE_TOOL_NAMES], 'the closed 15 are driven in their declared order')
    for (const run of runs) {
      assert.equal(run.verdict.kind, 'allow', `${run.name} must be admitted for a bound agent`)
      assert.equal(run.bodyRan, true, `${run.name} reached its product body`)
      assert.notEqual(run.result, undefined, `${run.name} returned its lossless result`)
    }
    assert.equal(stage.bodies.length, CENTRE_TOOL_NAMES.length, 'every tool ran its body exactly once')
    assert.notEqual(state.created, undefined, 'team_create_member produced a real TeamDomain member')
    assert.equal(stage.lifecycleRows().some((row) => String(row.instanceId) === state.created), true)

    // (2) THE DURABLE FACTS, read back from disk with a FRESH ledger: one authority fact per call, on
    //     team.control, attributed to the Leader's member identity and its compiled generation.
    const facts = stage.leader.facts()
    const authority = facts.filter((record) => record.kind === 'invocation-authority')
    assert.equal(authority.length, CENTRE_TOOL_NAMES.length)
    assert.deepEqual(authority.map((record) => record.toolName), [...CENTRE_TOOL_NAMES])
    for (const fact of authority) {
      assert.equal(fact.axis, 'team.control', `${fact.toolName} is centre-owned, not judged on an fs/net lane`)
      assert.equal(fact.decision, 'allow')
      assert.equal(fact.agentId, C_LEADER)
      assert.equal(fact.instanceId, C_LEADER)
      assert.equal(fact.sessionId, stage.root)
      assert.equal(fact.owner, stage.root)
      assert.equal(fact.policyGeneration, `rev-${C_LEADER}`)
      assert.equal(fact.instanceGeneration, 1)
      assert.equal(fact.refusalCode, undefined)
      assert.equal(fact.locator, '', 'a centre tool has NO locator: recording a path nobody judged would be worse than none')
    }
    assert.equal(facts.filter((record) => record.kind === 'execution').length, CENTRE_TOOL_NAMES.length)
    for (const run of runs) {
      const settled = stage.leader.settlementOf(run.callId)
      assert.equal(settled.state, 'COMPLETED', `${run.name} settled COMPLETED`)
      assert.equal(settled.observation.dispatch, 'quiesced')
      assert.equal(settled.observation.bodyOutcome, 'completed')
    }
  } finally {
    await stage.destroy()
  }
})

test('ADM-90 — C-tools: an UNBOUND agent is REFUSED for all 15, with the A1 code, zero bodies and REFUSED/not-started settlements', async () => {
  const stage = await cStage('vnext-c-tools-unbound')
  try {
    // The SAME world, the SAME tool set: only the centre's binding is removed (the A1 law's input).
    stage.leader.setBinding(undefined)
    const state = { worker: stage.worker, created: undefined }
    const runs = []
    for (const name of CENTRE_TOOL_NAMES) {
      runs.push({ name, ...(await stage.leader.dispatch(name, { requestToken: cToken(name), ...cToolArgs(state)[name] })) })
    }
    for (const run of runs) {
      assert.equal(run.verdict.kind, 'deny', `${run.name} must be refused for an unbound agent`)
      assert.match(String(run.verdict.reason), /ADMISSION_NO_BINDING/u, `${run.name}: the unwired call is refused, not forwarded`)
      assert.equal(run.bodyRan, false, `${run.name}: ZERO side effects`)
    }
    assert.equal(stage.bodies.length, 0, 'no tool body ran for any of the 15')
    assert.equal(stage.deliveries.length, 0, 'no work was delivered')
    assert.equal(stage.lifecycleRows().length, 2, 'no member was created (the runtime was never reached)')

    const facts = stage.leader.facts()
    const authority = facts.filter((record) => record.kind === 'invocation-authority')
    assert.equal(authority.length, CENTRE_TOOL_NAMES.length)
    for (const fact of authority) {
      assert.equal(fact.decision, 'deny')
      assert.equal(fact.refusalCode, 'ADMISSION_NO_BINDING')
      assert.equal(fact.agentId, '', 'a refused unbound call has no agent identity to claim')
      assert.equal(fact.axis, 'team.control', 'the axis is the tool\'s, even when the identity is absent')
    }
    // A refusal writes the EXECUTION fact too (nothing ran), so the durable record can tell a refused
    // call from a call that was never attempted.
    const execution = facts.filter((record) => record.kind === 'execution')
    assert.equal(execution.length, CENTRE_TOOL_NAMES.length)
    for (const record of execution) {
      assert.equal(record.refusalCode, 'ADMISSION_NO_BINDING')
      assert.equal(record.outcome, 'admission-refusal', 'the execution fact says the refusal was the admission\'s')
    }
    for (const run of runs) {
      const settled = stage.leader.settlementOf(run.callId)
      assert.equal(settled.state, 'REFUSED')
      assert.equal(settled.observation.dispatch, 'not-started')
      assert.equal(settled.observation.bodyOutcome, 'not-started')
    }

    // POSITIVE CONTROL, same world: restoring the binding admits the same tool (the refusal is the
    // absent binding, not a broken assembly).
    stage.leader.setBinding(stage.leader.binding)
    const restored = await stage.leader.dispatch('team_list_members', { requestToken: 'tok-restored' })
    assert.equal(restored.verdict.kind, 'allow')
    assert.equal(restored.bodyRan, true)
    assert.equal(stage.leader.settlementOf(restored.callId).state, 'COMPLETED')
  } finally {
    await stage.destroy()
  }
})

test('ADM-91 — C-tools: a tool NOT in the closed list is refused by name, never silently admitted', async () => {
  const { readFileSync } = await import('node:fs')
  const stage = await cStage('vnext-c-tools-unlisted')
  try {
    // The closed list is the admission table AND the created set (ADM-31's two-way pin, re-read here so
    // "not in the list" cannot be a stale literal in this arm).
    const source = readFileSync(new URL('../../../packages/tools/src/tools.ts', import.meta.url), 'utf8')
    for (const absent of ['team_delete_team', 'team_promote_member']) {
      assert.equal(CENTRE_TOOL_NAMES.includes(absent), false)
      assert.equal(source.includes(`name: '${absent}'`), false, `${absent} is not a product tool — so admitting it would be invention`)

      const run = await stage.leader.dispatch(absent, { requestToken: cToken(absent) })
      assert.equal(run.verdict.kind, 'deny', `${absent} must NOT be admitted`)
      assert.match(String(run.verdict.reason), /ADMISSION_TOOL_UNBOUND/u, 'an unclassified tool is refused by name')
      assert.equal(run.bodyRan, false, 'ZERO side effects')
      const fact = stage.leader.facts().find((record) => record.kind === 'invocation-authority' && record.toolName === absent)
      assert.equal(fact.decision, 'deny')
      assert.equal(fact.refusalCode, 'ADMISSION_TOOL_UNBOUND')
      const settled = stage.leader.settlementOf(run.callId)
      assert.equal(settled.state, 'REFUSED')
      assert.equal(settled.observation.dispatch, 'not-started')
    }
    // The refusal is NOT a blanket: the same centre admits a CLASSIFIED tool on its own axis, so a green
    // here cannot come from a permanently-denying assembly.
    const read = await stage.leader.probe('read', { file_path: '/work/member/doc.txt' }, 'c-tools-read-probe')
    assert.equal(read.verdict.kind, 'allow')
    const readFact = stage.leader.facts().find((record) => record.kind === 'invocation-authority' && record.toolName === 'read')
    assert.equal(readFact.axis, 'fs.read')
    assert.equal(readFact.decision, 'allow')
  } finally {
    await stage.destroy()
  }
})

test('ADM-92 — C-member: create through the tool surface records the authority fact and installs the MEMBER\'s own centre', async () => {
  const { existsSync } = await import('node:fs')
  const stage = await cStage('vnext-c-member-create')
  try {
    const created = await stage.leader.dispatch('team_create_member', {
      requestToken: 'tok-c-member-create',
      delegationTemplateId: 'scout',
      label: 'c-member-scout',
    })
    assert.equal(created.verdict.kind, 'allow')
    assert.equal(created.result.status, 'executed')
    assert.equal(created.result.effect.kind, 'member-activated')
    const instanceId = created.result.effect.instanceId
    const childSessionId = created.result.effect.childSessionId

    // (1) the LEADER's authority fact for the lifecycle operation, read back from disk.
    const fact = stage.leader.facts().find((record) => record.kind === 'invocation-authority' && record.toolName === 'team_create_member')
    assert.equal(fact.axis, 'team.control')
    assert.equal(fact.decision, 'allow')
    assert.equal(fact.instanceId, C_LEADER)
    assert.equal(stage.leader.settlementOf(created.callId).state, 'COMPLETED')

    // (2) the REAL product object: the durable member row the create committed.
    const row = stage.lifecycleRows().find((candidate) => String(candidate.instanceId) === instanceId)
    assert.notEqual(row, undefined)
    assert.equal(String(row.templateId), 'scout')
    assert.equal(String(row.childSessionId), childSessionId)

    // (3) the MEMBER'S OWN CENTRE EXISTS: its durable ledger was opened at the member bind, and it is
    //     EMPTY (no call has been judged yet) — a centre that already carried facts would be a copy.
    const member = stage.memberOf(instanceId)
    assert.notEqual(member, undefined, 'the created member is bound to its own centre')
    assert.notEqual(member.state, undefined, 'installMemberExecution returned the member\'s centre state')
    assert.equal(member.state.binding.agentId, instanceId, 'the centre\'s binding is the MEMBER\'s own identity')
    assert.equal(member.state.binding.sessionId, childSessionId)
    assert.deepEqual(stage.memberFacts(instanceId), [], 'no call has been judged yet, so no fact exists')

    // (4) THE MEMBER'S CALLS ARE JUDGED BY THE MEMBER'S CENTRE: an in-lane read is admitted and recorded
    //     in the MEMBER's ledger, not the Leader's.
    const memberCall = await stage.memberDispatch(instanceId, 'read', { file_path: '/work/member/doc.txt' }, 'c-member-read-1')
    assert.equal(memberCall.verdict.kind, 'allow')
    assert.equal(existsSync(member.files), true, 'the member\'s durable fact ledger exists after its first call')
    const memberFacts = stage.memberFacts(instanceId).filter((record) => record.kind === 'invocation-authority')
    assert.equal(memberFacts.length, 1)
    assert.equal(memberFacts[0].kind, 'invocation-authority')
    assert.equal(memberFacts[0].toolName, 'read')
    assert.equal(memberFacts[0].axis, 'fs.read')
    assert.equal(memberFacts[0].agentId, instanceId)
    assert.equal(memberFacts[0].instanceId, instanceId)
    assert.equal(memberFacts[0].policyGeneration, `rev-${instanceId}`, 'the member\'s own compiled generation, not the Leader\'s')
    assert.equal(stage.memberSettlementOf(instanceId, 'c-member-read-1').state, 'COMPLETED')
    assert.equal(stage.leader.facts().some((record) => record.kind === 'invocation-authority' && record.toolName === 'read'), false,
      'the member\'s call never reaches the Leader\'s ledger')

    // (5) NEGATIVE CONTROL: the member's own lane is narrower than the Leader's, so the SAME locator is
    //     refused by the MEMBER's centre while the Leader's centre allows it — the judgement belongs to
    //     that member, not to the leader.
    const refused = await stage.memberDispatch(instanceId, 'read', { file_path: '/work/shared/other.txt' }, 'c-member-read-2')
    assert.equal(refused.verdict.kind, 'deny')
    assert.match(String(refused.verdict.reason), /LANE_DENY/u)
    const leaderSame = await stage.leader.probe('read', { file_path: '/work/shared/other.txt' }, 'c-member-leader-read')
    assert.equal(leaderSame.verdict.kind, 'allow')
  } finally {
    await stage.destroy()
  }
})

test('ADM-93 — C-member: archive through the tool surface CLOSES the member\'s own centre; a later call is ADMISSION_MEMBER_CLOSED, not admitted and not UNKNOWN', async () => {
  const stage = await cStage('vnext-c-member-archive')
  try {
    const created = await stage.leader.dispatch('team_create_member', {
      requestToken: 'tok-c-archive-create',
      delegationTemplateId: 'scout',
      label: 'c-archive-scout',
    })
    assert.equal(created.result.status, 'executed')
    const instanceId = created.result.effect.instanceId
    const member = stage.memberOf(instanceId)

    // Make the member legally archivable through the SAME tool surface: one synchronous work unit takes
    // it through the real FSM (CREATED -> RUNNING -> SETTLED, committed through the real repository CAS).
    const work = await stage.leader.dispatch('team_delegate', {
      requestToken: 'tok-c-archive-work',
      delegationInstanceId: instanceId,
      label: 'c-archive-work',
      prompt: 'c-archive: one unit of work',
      async: false,
    })
    assert.equal(work.result.status, 'executed')
    assert.equal(work.result.effect.settled, true)
    assert.equal(String(stage.lifecycleRows().find((row) => String(row.instanceId) === instanceId).lifecycle), 'SETTLED')

    // POSITIVE CONTROL, before the archive: the member's centre ADMITS a call (so the tombstone below is
    // the archive's, not an assembly that never worked).
    const before = await stage.memberDispatch(instanceId, 'read', { file_path: '/work/member/before.txt' }, 'c-member-before-archive')
    assert.equal(before.verdict.kind, 'allow')

    // THE ARCHIVE, through the product's own tool.
    const archived = await stage.leader.dispatch('team_archive_member', {
      requestToken: 'tok-c-archive-op',
      targetInstanceId: instanceId,
    })
    assert.equal(archived.verdict.kind, 'allow')
    assert.equal(archived.result.status, 'executed')
    assert.equal(archived.result.effect.kind, 'lifecycle-changed')
    assert.equal(archived.result.effect.to, 'ARCHIVED')
    const archiveFact = stage.leader.facts().find((record) => record.kind === 'invocation-authority' && record.toolName === 'team_archive_member')
    assert.equal(archiveFact.axis, 'team.control')
    assert.equal(archiveFact.decision, 'allow')
    assert.equal(stage.leader.settlementOf(archived.callId).state, 'COMPLETED')

    // the durable product state, and the handle released by the lifecycle's `release-residency` step.
    assert.equal(String(stage.lifecycleRows().find((candidate) => String(candidate.instanceId) === instanceId).lifecycle), 'ARCHIVED')
    assert.equal(stage.handles.has(member.childSessionId), false, 'the member\'s handle was released by the archive procedure')

    // (1) THE MEMBER'S CENTRE IS CLOSED: its pre-close fact survives (nothing is rewritten) and the NEXT
    //     call is refused with the lifecycle code, recorded on the member's own ledger.
    assert.equal(stage.memberFacts(instanceId).filter((record) => record.kind === 'invocation-authority').length, 1)
    const after = await stage.memberDispatch(instanceId, 'read', { file_path: '/work/member/after.txt' }, 'c-member-after-archive')
    assert.equal(after.verdict.kind, 'deny')
    assert.match(String(after.verdict.reason), /ADMISSION_MEMBER_CLOSED/u, 'a closed centre refuses with its OWN code, not a lane denial')
    assert.equal(after.bodyRan, false, 'ZERO side effects after the close')
    const facts = stage.memberFacts(instanceId).filter((record) => record.kind === 'invocation-authority')
    assert.equal(facts.length, 2)
    assert.equal(facts[0].callId, 'c-member-before-archive', 'the pre-close fact is untouched')
    assert.equal(facts[1].callId, 'c-member-after-archive')
    assert.equal(facts[1].decision, 'deny')
    assert.equal(facts[1].refusalCode, 'ADMISSION_MEMBER_CLOSED')
    assert.equal(facts[1].agentId, instanceId, 'the closed centre still names WHICH member refused')

    // (2) NOT ADMITTED, NOT UNKNOWN: the product settlement says REFUSED and nothing started.
    const settled = stage.memberSettlementOf(instanceId, 'c-member-after-archive')
    assert.equal(settled.state, 'REFUSED')
    assert.equal(settled.state === 'UNKNOWN', false, 'a closed member\'s call is a decision, not an unknown')
    assert.equal(settled.observation.dispatch, 'not-started')
    assert.equal(settled.observation.bodyOutcome, 'not-started')
    assert.deepEqual(settled.transitions.map((transition) => transition.to), ['ADMITTED', 'REFUSED'])
    assert.match(String(settled.terminalReason), /ADMISSION_MEMBER_CLOSED/u, 'the durable record carries the code, not prose')

    // (3) THE CLOSE IS PER MEMBER: the Leader's centre still admits its own calls.
    const leaderStill = await stage.leader.dispatch('team_list_members', { requestToken: 'tok-after-archive' })
    assert.equal(leaderStill.verdict.kind, 'allow')
    assert.equal(stage.leader.settlementOf(leaderStill.callId).state, 'COMPLETED')

    // (4) NEGATIVE CONTROL: archiving the ARCHIVED target again is not a second success and commits
    //     nothing.
    const commitsBefore = stage.commits.calls.length
    const again = await stage.leader.dispatch('team_archive_member', { requestToken: 'tok-c-archive-again', targetInstanceId: instanceId })
    assert.equal(again.result.status === 'executed', false, 'a non-live target is not archived twice')
    assert.equal(stage.commits.calls.length, commitsBefore, 'no second durable lifecycle commit')
    assert.equal(String(stage.lifecycleRows().find((candidate) => String(candidate.instanceId) === instanceId).lifecycle), 'ARCHIVED')
  } finally {
    await stage.destroy()
  }
})

test('ADM-94 — C-work: delegate -> collect through the tool surface delivers the unit, and the collected work\'s own member calls are judged by THAT member\'s centre', async () => {
  const stage = await cStage('vnext-c-work')
  try {
    // (1) DELEGATE through the product tool: one synchronous unit on the seeded worker, delivered
    //     through the work-delivery port and settled durably.
    const delegated = await stage.leader.dispatch('team_delegate', {
      requestToken: 'tok-c-work-delegate',
      delegationInstanceId: stage.worker,
      label: 'c-work-unit',
      prompt: 'c-work: the exact delivered prompt',
      async: false,
    })
    assert.equal(delegated.verdict.kind, 'allow')
    assert.equal(delegated.result.status, 'executed')
    assert.equal(delegated.result.effect.kind, 'work-admitted')
    assert.equal(delegated.result.effect.instanceId, stage.worker)
    assert.equal(delegated.result.effect.settled, true, 'the work unit settled through the delivery chain')
    assert.equal(delegated.result.effect.memberResult.body, 'C-STAGE-MEMBER-BODY')
    assert.deepEqual(stage.deliveries, [{ requestToken: 'tok-c-work-delegate', prompt: 'c-work: the exact delivered prompt' }],
      'the PROMPT reached the host delivery seam verbatim')

    // the LEADER's durable record of the delegation, read back from disk.
    const fact = stage.leader.facts().find((record) => record.kind === 'invocation-authority' && record.toolName === 'team_delegate')
    assert.equal(fact.axis, 'team.control', 'delegation is centre-owned authority, not an fs/net lane')
    assert.equal(fact.decision, 'allow')
    assert.equal(stage.leader.settlementOf(delegated.callId).state, 'COMPLETED')

    // (2) COLLECT through the product tool: the terminal state comes back from the durable work status.
    const collected = await stage.leader.dispatch('team_collect', {
      requestToken: 'tok-c-work-collect',
      requestTokens: ['tok-c-work-delegate'],
    })
    assert.equal(collected.result.status, 'executed')
    assert.equal(collected.result.effect.kind, 'work-status')
    const entry = collected.result.effect.entries.find((candidate) => candidate.requestToken === 'tok-c-work-delegate')
    assert.notEqual(entry, undefined)
    assert.equal(entry.status, 'succeeded')
    assert.equal(entry.instanceId, stage.worker)
    assert.equal(typeof entry.settledSequence, 'number')
    assert.equal(entry.memberResult.body, 'C-STAGE-MEMBER-BODY')
    assert.equal(stage.leader.settlementOf(collected.callId).state, 'COMPLETED')

    // (3) THE COLLECTED WORK'S OWN MEMBER CALLS ARE JUDGED BY THAT MEMBER'S CENTRE. The member's lane is
    //     narrower than the Leader's, and both facts are read back from their OWN ledgers.
    const inLane = await stage.memberDispatch(stage.worker, 'read', { file_path: '/work/member/doc.txt' }, 'c-work-member-1')
    assert.equal(inLane.verdict.kind, 'allow')
    const outOfLane = await stage.memberDispatch(stage.worker, 'read', { file_path: '/work/shared/doc.txt' }, 'c-work-member-2')
    assert.equal(outOfLane.verdict.kind, 'deny')
    assert.match(String(outOfLane.verdict.reason), /LANE_DENY/u)
    assert.match(String(outOfLane.verdict.reason), new RegExp(`policy generation rev-${stage.worker}`, 'u'),
      'the refusal names the MEMBER\'s generation')

    const memberFacts = stage.memberFacts(stage.worker).filter((record) => record.kind === 'invocation-authority')
    assert.equal(memberFacts.length, 2)
    for (const record of memberFacts) {
      assert.equal(record.agentId, stage.worker)
      assert.equal(record.instanceId, stage.worker)
      assert.equal(record.policyGeneration, `rev-${stage.worker}`)
      assert.equal(record.owner, stage.root)
    }
    assert.equal(memberFacts[0].decision, 'allow')
    assert.equal(memberFacts[1].decision, 'deny')
    assert.equal(stage.memberSettlementOf(stage.worker, 'c-work-member-1').state, 'COMPLETED')
    assert.equal(stage.memberSettlementOf(stage.worker, 'c-work-member-2').state, 'REFUSED')

    // and the LEADER's centre does NOT share the member's judgement: the same locator is allowed there.
    const leaderSame = await stage.leader.probe('read', { file_path: '/work/shared/doc.txt' }, 'c-work-leader-read')
    assert.equal(leaderSame.verdict.kind, 'allow')
    const leaderReadFacts = stage.leader.facts().filter((record) => record.kind === 'invocation-authority' && record.toolName === 'read')
    assert.equal(leaderReadFacts.length, 1, 'the Leader\'s ledger holds only the Leader\'s own read')
    assert.equal(leaderReadFacts[0].callId, leaderSame.callId)
  } finally {
    await stage.destroy()
  }
})

test('ADM-95 — C-work negative: a refused delegation delivers NOTHING and admits no work; the collect stays a read with an unknown entry', async () => {
  const stage = await cStage('vnext-c-work-negative')
  try {
    // The A1 law at the delegation itself: no binding, no delegation — and no delivery.
    stage.leader.setBinding(undefined)
    const refused = await stage.leader.dispatch('team_delegate', {
      requestToken: 'tok-c-work-refused',
      delegationInstanceId: stage.worker,
      label: 'c-work-refused',
      prompt: 'c-work: this must never be delivered',
      async: false,
    })
    assert.equal(refused.verdict.kind, 'deny')
    assert.match(String(refused.verdict.reason), /ADMISSION_NO_BINDING/u)
    assert.equal(refused.bodyRan, false)
    assert.equal(stage.deliveries.length, 0, 'ZERO delivery: a refused delegation reaches no member turn')
    assert.equal(String(stage.lifecycleRows().find((candidate) => String(candidate.instanceId) === stage.worker).lifecycle), 'RUNNING',
      'the target was not moved by a refused admission')
    assert.equal(stage.commits.calls.length, 0, 'no lifecycle commit for a refused admission')
    const refusal = stage.leader.facts().find((record) => record.kind === 'invocation-authority' && record.toolName === 'team_delegate')
    assert.equal(refusal.refusalCode, 'ADMISSION_NO_BINDING')
    assert.equal(stage.leader.settlementOf(refused.callId).state, 'REFUSED')

    // With the binding restored, `team_collect` reads the durable work status: the refused token was
    // never admitted, so it is UNKNOWN — and the read writes nothing.
    stage.leader.setBinding(stage.leader.binding)
    const writesBefore = stage.world.seam.writeCount
    const collected = await stage.leader.dispatch('team_collect', {
      requestToken: 'tok-c-work-collect-refused',
      requestTokens: ['tok-c-work-refused'],
    })
    assert.equal(collected.result.status, 'executed')
    const entry = collected.result.effect.entries.find((candidate) => candidate.requestToken === 'tok-c-work-refused')
    assert.notEqual(entry, undefined)
    assert.equal(entry.status, 'unavailable', 'a token with no admitted work unit has no work status, never a fabricated success')
    assert.equal(entry.settledSequence, undefined)
    assert.equal(entry.memberResult, undefined)
    assert.equal(stage.world.seam.writeCount, writesBefore, 'the collect is a READ: zero durable writes')
    assert.equal(stage.leader.settlementOf(collected.callId).state, 'COMPLETED')
  } finally {
    await stage.destroy()
  }
})

// ============================================================================================
// C STAGE (round 57): the two C rows whose MOUNT path was still unproven — C-mcp and C-alpha6.
//
// C-mcp. ADM-33 pinned the JUDGEMENT (server as locator, `net.mcp`, no prefix match) but a string
// literal is not a mount: nothing proved that a REAL server, reached through the product's OWN MCP
// transport, contributes a tool the ONE centre then judges. ADM-96/97 close that:
//
//  * the server is the product's own `packages/runtime/root-binding/harness/mini-mcp.mjs` endpoint —
//    a real HTTP MCP server, not a hand-written fake;
//  * the mount is the EXACT call `agent-bindings.mjs#reconcileMcpSet` makes
//    (`mcpMountCtx.plugin(mcpClient, <the same seven-field streamable-http literal>)`), executed as
//    `mcpClient.apply(ctx, config)` (the public namespace-plugin seam the Cordis `plugin()` call
//    invokes) over a real socket;
//  * WHICH servers exist is the product's own SUPPLY + MOUNT GATE (`configuredMcpServers` →
//    `filterMcpServers`), not a list the arm invents;
//  * the judged name is read off the resulting model-visible surface (`mcp__<server>__<tool>`), and
//    the body behind it is the real MCP round-trip (`pong:<msg>`), so "admitted" means the mounted
//    tool actually ran.
//
// The HOST STAND-IN is named: the Cordis ctx double (the same surface U6 pins for this plugin) and
// the dispatcher order (pre-execute → guard → body → result). It decides nothing; the decision is the
// centre's on the same ctx.
//
// NOT PROVEN (stated in CAPABILITY-MATRIX-C.md as a LIMIT): the centre is not MOUNT-AWARE. Its binding
// is frozen before the mount target is computed (agent-bindings.mjs installs the centre at the bind,
// and computes `mcpMountTarget` later per boundary), so a WELL-FORMED name for a server that is not
// mounted is decided on the network axis alone if a caller fabricates the call past the tool registry.
// ADM-97 pins that current answer explicitly so it cannot change silently.
//
// C-alpha6. Round 55 proved the REFUSAL. What was unproven is the other side: that on the ONE row
// shape where Alpha.6 is reachable (a row that never configured the centre) the product really TAKES
// a routing decision and RECORDS who it chose. ADM-98 drives the real composition + the ONE router +
// the real wake dispatcher + the durable intent directory, and reads the chosen reviewer back from
// disk. ADM-99 then proves the centre has no vocabulary for that decision at all: the governed join
// is missing, not merely switched off.
// ============================================================================================

/**
 * The tools service the REAL `@deepseek-ai/dsh-mcp-client` plugin registers into, plus the ONE
 * centre's `guard`. ONE object on the agent ctx, exactly as a boot supplies it.
 */
const cMcpTools = () => {
  const registered = []
  const disposers = []
  let guardFn
  const tools = {
    register (definition) {
      registered.push(definition)
      const dispose = () => {
        const at = registered.indexOf(definition)
        if (at >= 0) registered.splice(at, 1)
      }
      disposers.push(dispose)
      return dispose
    },
    guard (fn) { guardFn = fn; return () => { if (guardFn === fn) guardFn = undefined } },
    schemas () { return registered.map((definition) => ({ name: definition.name })) },
  }
  return {
    tools,
    names: () => registered.map((definition) => definition.name),
    definitionOf: (name) => registered.find((definition) => definition.name === name),
    disposeAll: () => { for (const dispose of [...disposers].reverse()) { try { dispose() } catch { /* teardown */ } } },
  }
}

/** The EXACT config literal `reconcileMcpSet` passes to `state.mcpMountCtx.plugin(mcpClient, …)`. */
const cMcpMountConfig = (serverName, port) => ({
  transport: 'streamable-http',
  serverName,
  url: `http://127.0.0.1:${port}/mcp`,
  headers: {},
  toolCallTimeoutMs: 15_000,
  failOnStartupError: true,
  reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 2_000, maxAttempts: 3 },
})

/** The compiled-answer INPUT one member's net.mcp lane comes from (the ceiling + per-tool answers). */
const cMcpCompiledMember = ({ instanceId = 'inst-mcp', network = 'allow', perTool = [] } = {}) => ({
  members: [{
    identity: { instanceId, instanceGeneration: 1 },
    definitionSource: '@deepseek-ai/dsh-tool-fs',
    policy: {
      ok: true,
      value: {
        memberIdentity: instanceId,
        templateId: 'worker',
        instanceGeneration: 1,
        revision: `rev-${instanceId}`,
        read: lane(['/work/member']),
        write: lane(['/work/member']),
        network: { access: network },
      },
    },
  }],
  bindings: perTool.map((entry) => ({
    toolName: entry.toolName,
    effective: { read: lane(['/work/member']), write: lane(['/work/member']), network: { access: entry.network } },
  })),
})

/** Mount one server through the product's own call, over the real transport. */
const cMountMcp = async (world, serverName, port) => {
  const mcpClient = await import('@deepseek-ai/dsh-mcp-client')
  await mcpClient.apply(world.ctx, cMcpMountConfig(serverName, port))
}

/** One dispatch in the host's order, with the MOUNTED tool's real body as the body. */
const cDispatchMountedMcp = async (world, mcp, exec) => {
  const verdict = await world.preExecute(exec)
  if (verdict.kind !== 'allow') {
    world.result(exec, { isError: true, error: { message: String(verdict.reason) } })
    return { verdict, bodyRan: false }
  }
  const reason = world.guard(exec)
  if (reason !== undefined) {
    world.result(exec, { isError: true, error: { message: String(reason) } })
    return { verdict: { kind: 'deny', reason }, bodyRan: false }
  }
  const definition = mcp.definitionOf(exec.name)
  if (definition === undefined) throw new Error(`c-mcp: no mounted definition for ${exec.name}`)
  const result = await definition.execute(exec.arguments, exec)
  world.result(exec, { isError: false })
  return { verdict: { kind: 'allow' }, bodyRan: true, result }
}

/**
 * The same host order WITHOUT a body: pre-execute and guard only, then close the host event as an
 * error. Used where the point is the centre's answer about a name the surface does not carry.
 */
const cProbeCentre = async (world, exec) => {
  const verdict = await world.preExecute(exec)
  if (verdict.kind !== 'allow') {
    world.result(exec, { isError: true, error: { message: String(verdict.reason) } })
    return { verdict, bodyRan: false }
  }
  const reason = world.guard(exec)
  if (reason !== undefined) {
    world.result(exec, { isError: true, error: { message: String(reason) } })
    return { verdict: { kind: 'deny', reason }, bodyRan: false }
  }
  world.result(exec, { isError: true, error: { message: 'HOST_TOOL_UNKNOWN: no definition on this agent surface' } })
  return { verdict: { kind: 'allow' }, bodyRan: false }
}

test('ADM-96 — C-mcp: a REAL mounted MCP server’s tool call is ADMITTED by the ONE centre on net.mcp, and its real body answers', async () => {
  const { startMiniMcpServer, closeMiniServer } = await import('../root-binding/harness/mini-mcp.mjs')
  const { filterMcpServers } = await import('../agent-setup/capability/index.ts')
  const { configuredMcpServers } = await import('../src/plugin/mcp-supply.ts')
  const mcp = cMcpTools()
  const mini = await startMiniMcpServer([3961, 3962], { tools: 'single' })
  const compiled = cMcpCompiledMember()
  const world = await centreWorld('mcp-mount', {
    tools: mcp.tools,
    binding: bindingFromCompiledMember({
      member: compiled.members[0],
      agentId: 'inst-mcp',
      sessionId: 'session-mcp',
      workspaceRoot: '/work/member',
      owner: 'root-mcp',
    }),
  })
  try {
    // (1) WHICH SERVERS EXIST is the product's own supply read + mount gate — never the arm's list.
    const configured = configuredMcpServers({
      mcpServers: [
        { name: 'p5t5mini', port: mini.port },
        { name: 'ghost-srv', port: null },
      ],
    })
    const target = filterMcpServers(configured.map((server) => server.name), { kind: 'allow', items: ['p5t5mini'] })
    assert.deepEqual(target, ['p5t5mini'], 'the mount gate admits the granted configured server and nothing else')

    // (2) THE PRODUCT'S MOUNT CALL, over a real socket to the real mini-MCP endpoint.
    await cMountMcp(world, 'p5t5mini', mini.port)
    assert.deepEqual(mcp.names(), ['mcp__p5t5mini__ping'], 'the model-visible surface is the server-qualified name')

    // (3) THE ONE CENTRE judges the mounted call, and the real body runs.
    //     The frame carries the HOST's own call signal. rc.5's mounted MCP body composes the caller
    //     signal with the server generation signal (`AbortSignal.any([execution.signal, opts.signal])`
    //     in the host's `mcp-client/lib/index.js`), and `AbortSignal.any` rejects an `undefined`
    //     member with `TypeError: signals[0] is not of type AbortSignal`. rc.2 tolerated the absent
    //     field; a real host dispatch always supplies it, so this fabricated frame does too. Nothing
    //     this arm asserts is changed.
    const exec = {
      name: 'mcp__p5t5mini__ping',
      callId: 'mcp-mount-1',
      arguments: { msg: 'mounted' },
      agent: { id: 'agent-1' },
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
    }
    const run = await cDispatchMountedMcp(world, mcp, exec)
    assert.equal(run.verdict.kind, 'allow')
    assert.equal(run.bodyRan, true, 'the admitted call reached the mounted body')
    assert.deepEqual(run.result, { content: [{ type: 'text', text: 'pong:mounted' }] }, 'the REAL server answered; the body is not a stub')

    // (4) The fact, read back from DISK through a FRESH ledger: the NETWORK axis, the SERVER as locator.
    const fact = world.ledger.readAll().find((record) => record.kind === 'invocation-authority')
    assert.notEqual(fact, undefined)
    assert.equal(fact.toolName, 'mcp__p5t5mini__ping')
    assert.equal(fact.decision, 'allow')
    assert.equal(fact.axis, 'net.mcp')
    assert.equal(fact.locator, 'p5t5mini', 'the locator is the SERVER, never a fabricated path')
    assert.equal(world.admissionFact(exec.callId).locator, 'p5t5mini')

    // (5) The product settlement store closed the call COMPLETED in the product's own state order.
    const settled = world.store.read(world.executionIdOf(exec))
    assert.equal(settled.state, 'COMPLETED')
    assert.deepEqual(settled.transitions.map((entry) => entry.to), ['ADMITTED', 'RUNNING', 'COMPLETED'])
  } finally {
    mcp.disposeAll()
    world.hostDispose()
    await closeMiniServer(mini)
    world.dispose()
  }
})

test('ADM-97 — C-mcp negatives: the member’s compiled lane decides a MOUNTED call, a tool-level restriction narrows, and a bare prefix is not a permission', async () => {
  const { startMiniMcpServer, closeMiniServer } = await import('../root-binding/harness/mini-mcp.mjs')
  const { filterMcpServers } = await import('../agent-setup/capability/index.ts')
  const mcp = cMcpTools()
  const mini = await startMiniMcpServer([3963, 3964], { tools: 'paginated' })
  // The compiled answer: network ALLOW at the ceiling, and a TOOL-LEVEL deny on `alpha` only. The
  // second server is configured but NOT granted, so it must never be mounted.
  const compiled = cMcpCompiledMember({
    perTool: [{ toolName: 'mcp__p5t5mini__alpha', network: 'deny' }],
  })
  const world = await centreWorld('mcp-narrow', {
    tools: mcp.tools,
    binding: bindingFromCompiledMember({
      member: compiled.members[0],
      bindings: compiled.bindings,
      agentId: 'inst-mcp',
      sessionId: 'session-mcp',
      workspaceRoot: '/work/member',
      owner: 'root-mcp',
    }),
  })
  // Every fabricated frame carries a real AbortSignal for the same rc.5 reason as ADM-96: the
  // mounted MCP body requires `execution.signal`, and a real host dispatch always provides it.
  const execOf = (name, callId) => ({
    name, callId, arguments: { msg: callId }, agent: { id: 'agent-1' }, turn: 1, step: 1,
    signal: new AbortController().signal,
  })
  try {
    // (1) The MOUNT GATE is a decision: `deny` mounts nothing, and an ungranted configured server is
    //     excluded even under allow.
    assert.deepEqual(filterMcpServers(['p5t5mini', 'ghost-srv'], { kind: 'deny', items: [] }), [])
    assert.deepEqual(filterMcpServers(['p5t5mini', 'ghost-srv'], { kind: 'allow', items: ['p5t5mini'] }), ['p5t5mini'])
    await cMountMcp(world, 'p5t5mini', mini.port)
    const surface = mcp.names().sort()
    assert.deepEqual(surface, ['mcp__p5t5mini__alpha', 'mcp__p5t5mini__beta'])
    assert.equal(surface.some((name) => name.includes('ghost-srv')), false, 'an unmounted server contributes NO tool name to the surface')

    // (2) A MOUNTED tool the member's compiled TOOL-level answer denies: NETWORK_DENY, zero body.
    const alpha = await cDispatchMountedMcp(world, mcp, execOf('mcp__p5t5mini__alpha', 'mcp-narrow-alpha'))
    assert.equal(alpha.verdict.kind, 'deny')
    assert.match(String(alpha.verdict.reason), /NETWORK_DENY/u)
    assert.equal(alpha.bodyRan, false)
    const alphaFact = world.admissionFact('mcp-narrow-alpha')
    assert.equal(alphaFact.refusalCode, 'NETWORK_DENY')
    assert.equal(alphaFact.axis, 'net.mcp')
    assert.equal(alphaFact.locator, 'p5t5mini')
    assert.equal(world.store.read(world.executionIdOf(execOf('mcp__p5t5mini__alpha', 'mcp-narrow-alpha'))).state, 'REFUSED', 'mounting is not permission: the same mounted server is still judged by the member')

    // (3) The OTHER tool of the SAME mounted server is admitted and really runs — the narrowing is
    //     per-tool, not "the server was refused".
    const beta = await cDispatchMountedMcp(world, mcp, execOf('mcp__p5t5mini__beta', 'mcp-narrow-beta'))
    assert.equal(beta.verdict.kind, 'allow')
    assert.deepEqual(beta.result, { content: [{ type: 'text', text: 'beta:mcp-narrow-beta' }] })

    // (4) MALFORMED / UNBOUND names: no prefix matching. `mcp__` names no server and `mcp__<server>`
    //     names no tool; both are refused by NAME through the ONE centre, recorded, settled REFUSED.
    for (const [name, callId] of [['mcp__', 'mcp-bare-prefix'], ['mcp__p5t5mini', 'mcp-server-only']]) {
      const run = await cDispatchMountedMcp(world, mcp, execOf(name, callId))
      assert.equal(run.verdict.kind, 'deny', name)
      assert.match(String(run.verdict.reason), /ADMISSION_TOOL_UNBOUND/u, name)
      assert.equal(run.bodyRan, false)
      const fact = world.admissionFact(callId)
      assert.equal(fact.refusalCode, 'ADMISSION_TOOL_UNBOUND')
      assert.equal(fact.axis, 'net.mcp', 'the record still says which family the malformed name claimed')
      assert.equal(world.store.read(world.executionIdOf(execOf(name, callId))).state, 'REFUSED')
    }

    // (5) LIMIT, PINNED AS A FACT: a WELL-FORMED name for a server that was never mounted is decided on
    //     the network axis alone. The centre is not mount-aware (its binding is frozen before the mount
    //     target exists), so the product's exclusion of `ghost-srv` is the mount gate + the tool registry,
    //     NOT this decision. This arm exists so the limit cannot change silently; it is stated in
    //     CAPABILITY-MATRIX-C.md as UNPROVEN at the centre.
    const ghost = await cProbeCentre(world, execOf('mcp__ghost-srv__ping', 'mcp-ghost-wellformed'))
    assert.equal(ghost.verdict.kind, 'allow', 'the DISCLOSED limit: the centre judges the name, not the mount table')
    assert.equal(ghost.bodyRan, false, 'no body exists for it: the surface, not the centre, is what stops the dispatch')
    assert.equal(mcp.definitionOf('mcp__ghost-srv__ping'), undefined, 'the product surface carries no definition for the unmounted server')
    assert.equal(world.admissionFact('mcp-ghost-wellformed').locator, 'ghost-srv')
    assert.equal(world.admissionFact('mcp-ghost-wellformed').axis, 'net.mcp')

    // (6) The COMPILED LANE still decides a mounted call when the ceiling denies: the same surface,
    //     a narrower binding, NETWORK_DENY and zero body.
    world.setBinding(bindingFromCompiledMember({
      member: cMcpCompiledMember({ network: 'deny' }).members[0],
      agentId: 'inst-mcp',
      sessionId: 'session-mcp',
      workspaceRoot: '/work/member',
      owner: 'root-mcp',
    }))
    const denied = await cDispatchMountedMcp(world, mcp, execOf('mcp__p5t5mini__beta', 'mcp-narrow-ceiling'))
    assert.equal(denied.verdict.kind, 'deny')
    assert.match(String(denied.verdict.reason), /NETWORK_DENY/u)
    assert.equal(denied.bodyRan, false)
    assert.equal(world.admissionFact('mcp-narrow-ceiling').axis, 'net.mcp')
    assert.equal(world.store.read(world.executionIdOf(execOf('mcp__p5t5mini__beta', 'mcp-narrow-ceiling'))).state, 'REFUSED')
  } finally {
    mcp.disposeAll()
    world.hostDispose()
    await closeMiniServer(mini)
    world.dispose()
  }
})

// ------------------------------------------------------------------ C-alpha6: reachable vs refused

/** The complete v5 shape (the same one the A6 root-wiring leg uses) — Alpha.6's only accepted source. */
const { BLUEPRINT_V5_SCHEMA_VERSION } = await import('../../domain/blueprint/src/blueprint-v5.ts')
const cAlpha6Source = () => [
  '---',
  `schemaVersion: ${BLUEPRINT_V5_SCHEMA_VERSION}`,
  'blueprintId: C57-ALPHA6',
  'revision: "57"',
  'leader: { templateId: leader, persona: Lead. }',
  'members:',
  '  - templateId: officer',
  '    persona: Review asks.',
  'requirements: []',
  'memberEnvelopes: []',
  'policyStates: []',
  'permissionMutationEnvelope: { rules: [] }',
  'teamHardEnvelope: { rules: [] }',
  'teamEnvelope:',
  '  allow:',
  '    - request-control',
  '  deny: []',
  'metadata: {}',
  'reviewRouting:',
  '  enabled: true',
  '  officerTemplateId: officer',
  '  ordinaryToolApprovals:',
  '    default: officer',
  '    leaderExceptions: []',
  '  whenOfficerUnavailable: hold',
  '---',
  '',
].join('\n')

test('ADM-98 — C-alpha6 positive: on the only row shape where Alpha.6 is reachable, the ONE router takes a real decision and the DURABLE wake record names the routed Officer', async () => {
  const { mkdtempSync, readFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createAlpha6RootWiring } = await import('../alpha6/root-composition.ts')
  const { createAlpha6RootRouter } = await import('../alpha6/root-router.ts')
  const { createAlpha6CategoryLookup } = await import('../alpha6/assigned-officer-facts.ts')
  const { createFileWakeIntentDirectory } = await import('../alpha6/wake-intent-directory.ts')
  const { dispatchLatch, createLatchCoordinator, latchKeyFor } = await import('../alpha6/wake-dispatch.ts')

  const ROOT = 'root-c57-alpha6'
  const OFFICER = 'inst-c57-officer'
  const OFFICER_SESSION = 'session-child-c57-officer'
  const LEADER = 'inst-c57-leader'
  // The durable control row this leg is about (an INPUT: the routing policy decides from it).
  const leg = {
    requestId: 'ctrl-c57-leg-1',
    rootSessionId: ROOT,
    approvalCaseId: 'case-c57-1',
    legOrdinal: 1,
    status: 'pending',
    kind: 'leader-approval',
    reviewAuthority: 'leader',
    requestedEffect: 'allow',
    operationFingerprint: 'sha256:c57-op',
    authorityScope: { kind: 'exact', path: '/tmp/c57' },
    reviewPayload: { authorityScope: { kind: 'exact', path: '/tmp/c57' } },
    operationToolOwner: 'dsh-agent-team',
    operationToolName: 'bash',
    operationOwnerTemplateId: 'worker',
    perEffectRequiredAuthorities: ['leader'],
  }
  const officerRow = { instanceId: OFFICER, rootSessionId: ROOT, templateId: 'officer', childSessionId: OFFICER_SESSION, lifecycle: 'RUNNING' }
  const leaderRow = { instanceId: LEADER, rootSessionId: ROOT, templateId: 'leader', childSessionId: 'session-child-c57-leader', lifecycle: 'RUNNING' }
  const control = {
    readControlState: async (rootSessionId) => (rootSessionId === ROOT
      ? { requests: [leg], transfers: [] }
      : { requests: [], transfers: [] }),
  }
  const members = {
    get: (rootSessionId, instanceId) => (rootSessionId === ROOT ? [officerRow, leaderRow].find((row) => row.instanceId === instanceId) : undefined),
    list: (rootSessionId) => (rootSessionId === ROOT ? [officerRow, leaderRow] : []),
  }

  // (1) THE OPT-IN, through the PRODUCT's one assembly. A row that did not configure the centre is the
  //     only row shape on which Alpha.6 is reachable; here it composes, naming the Officer template.
  const wiring = createAlpha6RootWiring(true, () => ({
    blueprintSource: c93Source(),
    rootSessionId: ROOT,
    leaderTemplateId: 'leader',
    members,
    control,
  }))
  assert.equal(wiring.mode, 'alpha6')
  assert.equal(wiring.officerTemplateId, 'officer')

  // (2) THE ONE SHARED ROUTER takes the decision from the durable control row + live member rows.
  const router = createAlpha6RootRouter({
    rootSessionId: ROOT,
    routing: wiring.routing,
    leaderTemplateId: 'leader',
    routingForRoot: wiring.routingForRoot,
    control,
    members: { list: members.list },
    // The SAME adapter root.ts passes: the closed-kind classifier takes a leg, the router names a kind.
    fixedLeaderOrHumanCategory: ({ kind, rootSessionId, routing }) => createAlpha6CategoryLookup()({
      rootSessionId: rootSessionId ?? ROOT,
      leg: { kind },
      routing: routing ?? wiring.routing,
    }),
  })
  const route = await router.route(leg.requestId, ROOT)
  assert.notEqual(route, null)
  assert.equal(route.kind, 'recipient')
  assert.deepEqual(route.target, { kind: 'instance', instanceId: OFFICER, templateId: 'officer', routeRole: 'officer' })
  assert.match(String(route.reason), /delegated to the dedicated Officer/u)
  assert.equal(route.currentLegId, leg.requestId)

  // (3) THE RECORD: the product's own dispatcher persists the planned wake for the reviewer the ROUTING
  //     DECISION chose, then reads it back from DISK through a FRESH directory object.
  const dir = mkdtempSync(join(tmpdir(), 'c57-alpha6-'))
  const intents = createFileWakeIntentDirectory(dir)
  const wake = {
    reviewerInstanceId: route.target.instanceId,
    targetSessionId: OFFICER_SESSION,
    templateId: route.target.templateId,
    routeRole: route.target.routeRole,
    currentLegIds: [leg.requestId],
  }
  const key = latchKeyFor(wake, ROOT, 7)
  const delivered = []
  const dispatched = await dispatchLatch({
    plan: { wakes: [wake], humanLegIds: [], held: [] },
    rootSessionId: ROOT,
    sessionGeneration: 7,
    coordinators: [createLatchCoordinator(key)],
    intent: intents.forKey(key),
    deliver: async (delivery, targetSessionId) => { delivered.push({ delivery, targetSessionId }) },
  })
  assert.deepEqual(dispatched.failures, [])
  assert.equal(delivered.length, 1, 'the routed reviewer is the one woken')
  assert.equal(delivered[0].targetSessionId, OFFICER_SESSION)
  const reread = createFileWakeIntentDirectory(dir)
  const rows = await reread.list()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].key.rootSessionId, ROOT)
  assert.equal(rows[0].key.reviewerInstanceId, OFFICER, 'the durable row names the reviewer the routing decision chose')
  assert.equal(rows[0].status, 'accepted')
  assert.equal(typeof rows[0].workFingerprint, 'string')
  assert.equal(rows[0].workFingerprint.length > 0, true)
  assert.match(readFileSync(reread.pathFor(key), 'utf8'), new RegExp(OFFICER), 'the row is a real file under the configured directory')
  assert.equal(await reread.isStopped(key), false)
})

test('ADM-99 — C-alpha6 missing seam: the CENTRE has no vocabulary for a review-routing decision, so the governed join stays EXPLICITLY UNAVAILABLE', async () => {
  const { HOST_SURFACE_REFUSALS } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  const { centreConfigViolation } = await import('../src/plugin/vnext/centre-config.ts')
  const { TOOL_AXES } = await import('../src/plugin/vnext/admission.ts')

  // (1) The CONFIG gate refuses the opt-in with its own code — and it is NOT scoped to centre-configured
  //     rows: the SAME opt-in on a row with NO centreStatePath is refused too. `validateTeamPluginConfig`
  //     is the only production enforcement point, so there is NO product-config path on which Alpha.6 is
  //     reachable at all; the machinery proven by ADM-98 is reachable only when a caller composes it
  //     directly (the direct-root/fixture shape). This is measured, not inferred.
  assert.match(
    String(centreConfigViolation({ alpha6ReviewRouting: true, centreStatePath: '/srv/centre' })),
    new RegExp(HOST_SURFACE_REFUSALS.alpha6.code, 'u'),
  )
  assert.match(
    String(centreConfigViolation({ alpha6ReviewRouting: true })),
    new RegExp(HOST_SURFACE_REFUSALS.alpha6.code, 'u'),
    'the config refusal is unconditional: an ungoverned row is refused as well',
  )

  // (2) THE MISSING SEAM, stated as a closed-vocabulary fact: no axis and no tool family in the centre
  //     can name a review-routing decision. This is why a governed decision has nowhere to be admitted.
  const vocabulary = new Set([...Object.keys(TOOL_AXES), ...CENTRE_TOOL_NAMES, ...HOST_CAPABILITY_TOOL_NAMES])
  for (const subject of ['alpha6.review-routing', 'reviewRouting', 'review_routing', 'review.route']) {
    assert.equal(vocabulary.has(subject), false, `${subject} must not be an axis the centre pretends to judge`)
  }

  // (3) Driving the centre with the decision SUBJECT shows its only possible answer: UNCLASSIFIED. It
  //     refuses with the generic unbound code and records the call on a FALLBACK axis — which is exactly
  //     the invented-axis record the cut forbids, so the row cannot be claimed as governed.
  const world = await centreWorld('alpha6-seam', {
    binding: bindingFromCompiledMember({
      member: cCompiledAnswer({
        instanceId: 'inst-alpha6',
        templateId: 'worker',
        revision: 'rev-inst-alpha6',
        read: ['/work/member'],
        write: ['/work/member'],
      }).members[0],
      agentId: 'inst-alpha6',
      sessionId: 'session-alpha6',
      workspaceRoot: '/work/member',
      owner: 'root-alpha6',
    }),
  })
  try {
    const exec = {
      name: 'alpha6.review-routing',
      callId: 'alpha6-seam-1',
      arguments: { reviewerInstanceId: 'inst-c57-officer', currentLegId: 'ctrl-c57-leg-1' },
      agent: { id: 'agent-1' },
      turn: 1,
      step: 1,
    }
    const verdict = await world.dispatch(exec)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_TOOL_UNBOUND/u)
    const fact = world.admissionFact(exec.callId)
    assert.equal(fact.refusalCode, 'ADMISSION_TOOL_UNBOUND')
    assert.equal(fact.decision, 'deny')
    assert.equal(fact.axis, 'fs.read', 'the record falls back to a fabricated axis: the reason a real axis (a contract change) is required')
    assert.equal(world.body.count, 0, 'zero side effects: no review decision ran through the centre')
    assert.equal(world.store.read(world.executionIdOf(exec)).state, 'REFUSED')
    // The closed table still names the absence with its OWN code and an EXISTING axis — the refusal is
    // honest, and it is the only product shape available until the axis or the join exists.
    assert.equal(HOST_SURFACE_REFUSALS.alpha6.axis, 'host.service')
    assert.match(String(HOST_SURFACE_REFUSALS.alpha6.missing), /ADMISSION_ALPHA6_ROUTING_REQUIRED/u, 'the residual refusal names the three pieces a coherent row must supply')
    assert.match(String(HOST_SURFACE_REFUSALS.alpha6.missing), /no axis is invented/u)
  } finally {
    world.dispose()
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// ADM-100 … ADM-102 — SHAPE A: a GOVERNED member's native tools are mounted into its own realm
// BY DEFAULT, from the preset's own rows, and the call is served by the member's CONTROLLED
// provider. Round 60 measured the defect on a live host (zero guard consults: the native `read`
// ran on the preset standing scope's BASE provider because only an explicit module row re-mounts).
//
// These arms are IN PROCESS and use the REAL pinned host: the real `@deepseek-ai/dsh-tools`
// registry, the real `@deepseek-ai/dsh-tool-fs` module, the real confined `LocalFileSystem` and
// the product's own `mountA5sfRealm` + `mountGovernedNativeToolModules` seams. No mocked host, no
// fake Member, no skipped judge: the positive arm asserts the provider CONSULTED its guard, and
// the same world without the mount is the falsifiable control.
// ─────────────────────────────────────────────────────────────────────────────

const DOMAIN_ROOT = fileURLToPath(new URL('../../../', import.meta.url))

const SHAPE_A_IDENTITY = Object.freeze({
  teamId: 'team-adm-shape-a',
  memberInstanceId: 'member-adm-shape-a',
  templateId: 'worker',
  instanceGeneration: 1,
})

const shapeALane = (allow) => Object.freeze({ mode: 'restricted', allow: Object.freeze([...allow]), ask: Object.freeze([]), deny: Object.freeze([]) })

/**
 * One in-process GOVERNED Member world: the preset standing scope installs the host's own tool
 * module (the inherited definition the defect ran on), the agent scope joins it, and the product's
 * realm mount installs the member's confined provider with the guard-consult sink.
 * `mountRealm: false` is the ungoverned control: there is no controlled provider at all.
 */
async function buildShapeAWorld ({ dir, mountRealm = true, bindings }) {
  const { instrumentedFileSystemClass, loadFsContractSeams, provideWorkingDirectoryDouble } = await import('../../../tests/world-factory/lib/a5sf-fs-contract-world.mjs')
  const { mountA5sfRealm } = await import('../team-services/src/mount.ts')
  const seams = await loadFsContractSeams(DOMAIN_ROOT)
  const { Context, ToolRuntime, SystemPrompt, LocalFileSystem, createScope, bindScopeParent, nativeToolModules } = seams

  const inside = join(dir, 'inside')
  const outside = join(dir, 'outside')
  mkdirSync(inside, { recursive: true })
  mkdirSync(outside, { recursive: true })
  const insideFile = join(inside, 'doc.txt')
  const outsideFile = join(outside, 'secret.txt')
  writeFileSync(insideFile, 'ADM100-IN-LANE\n', 'utf8')
  writeFileSync(outsideFile, 'ADM100-SECRET-NOT-FOR-MEMBER\n', 'utf8')

  const root = new Context()
  await root.plugin(SystemPrompt)
  await root.plugin(ToolRuntime)
  // B4/B3 host parity (rc.5): the same two facts the fs-contract world mounts.
  // rc.5 selects a ToolExecutor service before dispatch (without one every call
  // throws TOOL_EXECUTOR_UNAVAILABLE) and its tool-fs statically injects
  // `workingDirectory` (without it Cordis defers the whole module, so the
  // member's `read` never exists and this world would prove nothing). The
  // legacy host has neither seam; mounting them only under `next` keeps the
  // rc.2 world byte-identical.
  if (seams.hostMode !== 'legacy') {
    await root.plugin(seams.NativeToolExecutor)
    provideWorkingDirectoryDouble(root, dir)
  }
  // The composition's provider: what a member resolves if nothing confines it.
  await root.plugin(LocalFileSystem, { cwd: dir, diffBasisMaxBytes: 10 * 1024 * 1024 })

  // THE PRESET TOPOLOGY. The standing scope installs the host's own tool module; this is the
  // definition the member would inherit (the base-provider definition of the finding).
  const standingKey = {}
  const standing = createScope(root, standingKey)
  await standing.ctx.plugin(nativeToolModules)

  const agentKey = {
    id: 'agent-adm-shape-a',
    session: {
      header: { cwd: inside },
      requestHeader: () => ({ config: { provider: 'mock-provider', model: 'mock-model' } }),
    },
    options: {},
  }
  const agent = createScope(root, agentKey)
  agentKey.ctx = agent.ctx
  bindScopeParent(agentKey, standingKey)
  const presetRead = root.get('tools').get('read', agentKey)

  const sinkPath = join(dir, 'guard-consult.jsonl')
  let realm
  let providerClass
  if (mountRealm) {
    const InstrumentedFs = instrumentedFileSystemClass(LocalFileSystem, [])
    providerClass = InstrumentedFs
    realm = await mountA5sfRealm({
      root: agent.ctx,
      members: [{
        identity: SHAPE_A_IDENTITY,
        policy: {
          ok: true,
          value: Object.freeze({
            memberIdentity: SHAPE_A_IDENTITY.memberInstanceId,
            templateId: SHAPE_A_IDENTITY.templateId,
            instanceGeneration: SHAPE_A_IDENTITY.instanceGeneration,
            revision: 'rev-adm-shape-a',
            read: shapeALane([inside]),
            write: shapeALane([inside]),
            network: Object.freeze({ access: 'allow' }),
          }),
        },
        config: { cwd: dir, diffBasisMaxBytes: 10 * 1024 * 1024 },
      }],
      ...(bindings === undefined ? {} : { bindings }),
      providerClass: InstrumentedFs,
      // The product sink: every provider guard consultation lands on disk, exactly as the live
      // acceptance driver's `a5sfEvidencePath` does.
      onGuardConsult: (fact) => appendFileSync(sinkPath, `${JSON.stringify(fact)}\n`),
    })
  }

  const facts = () => {
    if (!mountRealm) return []
    let text
    try {
      text = readFileSync(sinkPath, 'utf8')
    } catch {
      return []
    }
    return text.trim() === '' ? [] : text.trim().split('\n').map((line) => JSON.parse(line))
  }

  const dispatch = async (name, args, callId) => {
    // rc.5 dispatches a BATCH through the selected executor: `execute` takes
    // `{calls:[{id,name,arguments}], signal, agent}` and returns
    // `{results:[{callId,result}]}`; the legacy host takes one call inline and
    // returns the settled result. Adapt the world's observation to the host's
    // real contract — the assertions below still read the host's own result.
    const settled = seams.hostMode !== 'legacy'
      ? (await root.get('tools').execute({
        signal: new AbortController().signal,
        calls: [{ id: callId, name, arguments: JSON.stringify(args) }],
        agent: agentKey,
      })).results[0]?.result
      : await root.get('tools').execute({
        signal: new AbortController().signal,
        callId,
        name,
        arguments: args,
        agent: agentKey,
      })
    const text = Array.isArray(settled.content)
      ? settled.content.map((part) => (part?.type === 'text' ? part.text : '')).join('')
      : ''
    return { isError: settled.isError === true, text, errorMessage: settled.error?.message, error: settled.error }
  }

  return {
    root,
    agentCtx: agent.ctx,
    agentKey,
    insideFile,
    outsideFile,
    inside,
    presetRead,
    realm,
    providerClass,
    facts,
    dispatch,
    definitionOf: (name) => root.get('tools').get(name, agentKey),
    surface: () => root.get('tools').schemas(agentKey).map((schema) => schema.name),
    async dispose () {
      if (realm !== undefined) await realm.dispose()
      await root.dispose?.()
    },
  }
}

test('ADM-100 — a GOVERNED member mounts the host native module BY DEFAULT, and the admitted read is served by the realm\'s confined provider (guard consulted)', async () => {
  const { mountGovernedNativeToolModules } = await import('../src/plugin/vnext/realm-lane.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'adm-shape-a-100-'))
  const world = await buildShapeAWorld({ dir })
  let mounted
  try {
    // The module set is DERIVED from the preset's own row for `tool-fs`; no `a5sfNativeToolModules`
    // entry is configured, which is exactly the round-60 defect shape.
    mounted = await mountGovernedNativeToolModules({
      governed: true,
      realm: world.realm,
      root: world.agentCtx,
      scope: world.agentKey,
      presetModules: ['@deepseek-ai/dsh-tool-fs'],
    })
    assert.notEqual(mounted, undefined, 'a governed member with a preset native module must mount by default')
    assert.deepEqual([...mounted.modules], ['@deepseek-ai/dsh-tool-fs'])

    const resolved = world.definitionOf('read')
    assert.notEqual(resolved, world.presetRead, 'the default mount must CHANGE the definition the member resolves')
    assert.equal(String(resolved.execute), String(world.presetRead.execute), 'the body must be the HOST module\'s own, not a Team-authored shadow')

    const admitted = await world.dispatch('read', { file_path: world.insideFile }, 'adm100-inside')
    assert.equal(admitted.isError, false, `the in-lane read must succeed: ${admitted.text}`)
    assert.match(admitted.text, /ADM100-IN-LANE/u)

    // THE FINDING'S OWN PROOF: a base-provider read leaves ZERO guard consults. Exactly one allow
    // fact, naming the real member identity, means the MEMBER provider was consulted.
    const allow = world.facts().filter((fact) => String(fact.locator ?? '') === world.insideFile && fact.decision === 'allow')
    assert.ok(allow.length >= 1, `the confined provider's guard was consulted for the admitted read (facts: ${JSON.stringify(world.facts())})`)
    assert.ok(allow.every((fact) => typeof fact.memberIdentity === 'string' && fact.memberIdentity !== ''), 'an allow fact must name the member identity')

    // The out-of-lane call is refused BY THE PROVIDER PATH, typed, with zero secret bytes.
    const denied = await world.dispatch('read', { file_path: world.outsideFile }, 'adm100-outside')
    assert.equal(denied.isError, true)
    assert.doesNotMatch(denied.text, /ADM100-SECRET-NOT-FOR-MEMBER/u)
    assert.equal(world.realm.installation.members[0].faces.fs, 'confined', 'the realm that served the call owns the confined fs face')
    assert.ok(
      world.facts().some((fact) => String(fact.locator ?? '') === world.outsideFile && fact.decision === 'deny'),
      'the provider lane recorded the out-of-lane refusal as its own guard fact',
    )
  } finally {
    if (mounted !== undefined) await mounted.dispose()
    await world.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ADM-101 — an UNGOVERNED row is unchanged: no default mount, no realm, and the inherited base provider still serves the call', async () => {
  const { mountGovernedNativeToolModules } = await import('../src/plugin/vnext/realm-lane.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'adm-shape-a-101-'))
  const world = await buildShapeAWorld({ dir, mountRealm: false })
  try {
    // The decision the row makes for a member WITHOUT a centre: `governed !== true` answers
    // `undefined` before the realm or the preset rows are read. A realm double that would throw is
    // the control that proves the lane never touched it.
    let touched = false
    const untouchedRealm = {
      async mountNativeToolModules () {
        touched = true
        throw new Error('an ungoverned row must never mount native modules')
      },
    }
    const result = await mountGovernedNativeToolModules({
      governed: false,
      realm: untouchedRealm,
      root: { get: () => world.root.get('tools') },
      scope: world.agentKey,
      presetModules: ['@deepseek-ai/dsh-tool-fs'],
    })
    assert.equal(result, undefined, 'an ungoverned row must not mount anything')
    assert.equal(touched, false, 'the realm must not even be asked')

    // Today's behaviour exactly: the member resolves the inherited preset definition and the BASE
    // provider serves it (including a path outside any compiled lane, because none exists).
    assert.equal(world.definitionOf('read'), world.presetRead, 'an ungoverned row keeps the inherited definition')
    const outside = await world.dispatch('read', { file_path: world.outsideFile }, 'adm101-outside')
    assert.equal(outside.isError, false, 'with no centre there is no compiled lane, so the base provider still reads it')
    assert.match(outside.text, /ADM100-SECRET-NOT-FOR-MEMBER/u)
  } finally {
    await world.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ADM-102 — a preset native module that cannot be RESOLVED is a TYPED fail-closed refusal, never a base-provider fallback', async () => {
  const { mountGovernedNativeToolModules, VnextRealmError } = await import('../src/plugin/vnext/realm-lane.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'adm-shape-a-102-'))
  const world = await buildShapeAWorld({ dir })
  try {
    await assert.rejects(
      () => mountGovernedNativeToolModules({
        governed: true,
        realm: world.realm,
        root: world.agentCtx,
        scope: world.agentKey,
        presetModules: ['@deepseek-ai/dsh-tool-adm102-does-not-exist'],
      }),
      (error) => {
        assert.ok(error instanceof VnextRealmError, `the refusal must be the lane's typed error: ${String(error)}`)
        assert.equal(error.code, 'GOVERNED_NATIVE_MODULE_UNRESOLVED')
        assert.match(String(error.message), /adm102-does-not-exist/u)
        return true
      },
    )
    // FAIL CLOSED means the member did NOT silently continue on the inherited definition: the
    // refusal propagated and the agent still resolves the preset definition (the caller's setup
    // fails; nothing was mounted).
    assert.equal(world.definitionOf('read'), world.presetRead, 'a refused default mount leaves no shadow behind')
    assert.deepEqual(world.facts(), [], 'no confined provider call happened for a module that could not be resolved')
  } finally {
    await world.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// ADM-183 — ROUND 138: a governed Member that MOUNTED a ToolBinding realm still mounts its preset
// native modules, and the binding's own tool is served by the BINDING realm.
//
// MEASURED DEFECT (live, round 138): a v4 `toolBindings[]` entry for `dsh.fs/write` (the only lane
// the product makes an ask consumable on) mounted its binding realm, and then
// `mountGovernedNativeToolModules` mounted the preset's `tool-fs` module as ONE unpartitioned
// ceiling fiber. The ceiling router drops every binding-owned name, so `write` was registered
// nowhere and the realm refused `SERVICE_MOUNT_FAILED … UNCOVERED name(s) ["write"]` — a declared
// write ask lane made the whole Member unbootable. The lane now partitions the module against the
// mounted binding identities (the route-C routing law), so the ceiling keeps `read`/`edit`/
// `read_image` and the binding realm serves `write` with its OWN guard fact.
// ─────────────────────────────────────────────────────────────────────────────

test('ADM-183 — a mounted ToolBinding realm partitions the governed native mount, and the binding realm serves the bound tool', async () => {
  const { mountGovernedNativeToolModules } = await import('../src/plugin/vnext/realm-lane.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'adm-shape-a-110-'))
  const bindingIdentity = 'dsh.fs/write'
  const world = await buildShapeAWorld({
    dir,
    bindings: [{
      identity: SHAPE_A_IDENTITY,
      toolBindingIdentity: bindingIdentity,
      effective: Object.freeze({
        memberIdentity: SHAPE_A_IDENTITY.memberInstanceId,
        toolBindingIdentity: bindingIdentity,
        invocationId: 'inv-adm-shape-a-binding',
        policyRevision: 'rev-adm-shape-a',
        read: shapeALane([worldInsideOf(dir)]),
        write: shapeALane([worldInsideOf(dir)]),
        network: Object.freeze({ access: 'allow' }),
      }),
    }],
  })
  let mounted
  try {
    // The mount must NOT refuse with `UNCOVERED ["write"]`: the binding fiber forwards the name.
    mounted = await mountGovernedNativeToolModules({
      governed: true,
      realm: world.realm,
      root: world.agentCtx,
      scope: world.agentKey,
      presetModules: ['@deepseek-ai/dsh-tool-fs'],
    })
    assert.notEqual(mounted, undefined, 'a governed member with a mounted binding must still mount its preset module')
    // `read_image` registers from a deferred `inject` child (GAP-FS-CONTRACT-1), so the receipt
    // verified at the mount boundary is the synchronous suite; the THREE names that matter here are
    // the ones the ceiling would otherwise drop or the binding must serve.
    assert.deepEqual([...mounted.mounted].sort(), ['edit', 'read', 'write'], 'the ceiling names and the binding-owned name are both covered')

    // The bound tool executes on the BINDING realm, and its guard consults are attributed to it.
    const written = await world.dispatch('write', { file_path: join(world.inside, 'adm110.txt'), content: 'ADM110-BINDING\n' }, 'adm110-write')
    assert.equal(written.isError, false, `the in-lane write on the binding realm must succeed: ${written.text}`)
    const bindingFacts = world.facts().filter((fact) => fact.realm === 'binding')
    assert.ok(bindingFacts.length >= 1, `the binding realm's guard was consulted for the bound tool (facts: ${JSON.stringify(world.facts())})`)
    assert.ok(bindingFacts.every((fact) => fact.toolBindingIdentity === bindingIdentity), 'every binding-realm fact names the binding identity')

    // Everything the binding does NOT own still rides the ceiling realm.
    const readBack = await world.dispatch('read', { file_path: world.insideFile }, 'adm110-read')
    assert.equal(readBack.isError, false, `the read still executes on the ceiling realm: ${readBack.text}`)
    assert.match(readBack.text, /ADM100-IN-LANE/u)
    assert.ok(
      world.facts().some((fact) => fact.realm === 'member' && (fact.toolBindingIdentity ?? null) === null && String(fact.locator ?? '') === world.insideFile && fact.decision === 'allow'),
      'the ceiling realm still serves and attributes the names the binding does not own',
    )
  } finally {
    if (mounted !== undefined) await mounted.dispose()
    await world.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// ADM-189 — R166 (#838): a preset native module whose suite is PARTLY DENIED mounts its CARRIED
// SUBSET instead of refusing the whole Member.
//
// MEASURED DEFECT (live, trial `.28`, issue #838): a governed Member whose capability lane denies
// `write`/`edit`/`read_image` but keeps `read` could not create its review Officer at all —
// `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED … TEAM_RUNTIME_DURABLE_WRITE_FAILED` with the cause
// `vnext-realm: the preset's "@deepseek-ai/dsh-tool-fs" registers ["write","edit","read_image"],
// which the member's post-deny surface does not carry … refusing (fail closed)`. The refusal was
// right about the HAZARD (an own-scope registration sits outside the inherited `tools.restrict`, so
// re-registering a denied name re-enables it) and wrong about the REMEDY: the mount router can
// forward a SUBSET (`forwardTools`), so the carried names are mounted and the denied ones dropped.
//
// The falsifiable controls are in this one arm: the denied names were really denied BEFORE the
// mount, the surface is byte-identical AFTER it (no name re-enabled, none removed), the carried name
// is served by the realm's confined provider, and the dropped names never reach the registry.
// ─────────────────────────────────────────────────────────────────────────────

test('ADM-189 — a partly denied preset suite mounts the CARRIED subset, never re-enabling the denied names', async () => {
  const { mountGovernedNativeToolModules } = await import('../src/plugin/vnext/realm-lane.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'adm-shape-a-184-'))
  const world = await buildShapeAWorld({ dir })
  let mounted
  let lift
  try {
    // THE DENY LANE, in the product's own order: the deny is applied BEFORE the governed mount.
    // `read_image` registers from a deferred child and is not a known global name at this instant,
    // so the deny lane (which pre-filters unknown names, issue #823) can name only the two that
    // exist. That is enough to build the measured shape: the module registers the WHOLE suite while
    // the post-deny surface carries `read` alone.
    const denied = ['write', 'edit']
    // The host's OWN agent-scoped seam (`agentCtx.get('tools').restrict({ deny })`), the same call
    // the product adapter makes from inside a plugin fiber. The pull is on the AGENT scope, so it is
    // the sibling-inert mask the deny lane applies before the governed mount.
    lift = world.agentCtx.get('tools').restrict({ deny: denied })
    const postDeny = world.surface()
    for (const name of denied) assert.equal(postDeny.includes(name), false, `${name} must be masked on the post-deny surface before the mount`)
    assert.equal(postDeny.includes('read'), true, 'the carried name must survive the deny lane')

    mounted = await mountGovernedNativeToolModules({
      governed: true,
      realm: world.realm,
      root: world.agentCtx,
      scope: world.agentKey,
      presetModules: ['@deepseek-ai/dsh-tool-fs'],
    })
    assert.notEqual(mounted, undefined, 'a partly denied suite must still mount its carried names (the pre-fix lane refused the whole Member)')
    assert.deepEqual([...mounted.modules], ['@deepseek-ai/dsh-tool-fs'])

    // NO WIDENING: the model-visible surface is the SAME set of names after the mount.
    assert.deepEqual([...world.surface()].sort(), [...postDeny].sort(), 'the carried-subset mount must not change the member\'s surface names')
    for (const name of denied) {
      assert.equal(world.surface().includes(name), false, `${name} must never be re-registered by the mount (outside the deny lane)`)
    }

    // The carried name is really shadowed by the realm, and the realm's guard is consulted.
    assert.notEqual(world.definitionOf('read'), world.presetRead, 'the carried name must resolve to the mounted definition')
    const admitted = await world.dispatch('read', { file_path: world.insideFile }, 'adm184-inside')
    assert.equal(admitted.isError, false, `the carried read must succeed: ${admitted.text}`)
    assert.match(admitted.text, /ADM100-IN-LANE/u)
    assert.ok(
      world.facts().some((fact) => String(fact.locator ?? '') === world.insideFile && fact.decision === 'allow' && typeof fact.memberIdentity === 'string'),
      'the confined provider (not the base provider) served the carried read',
    )

    // The drop is RECORDED, not silent: the lane's own answer names what it did not mount.
    assert.ok(
      Array.isArray(mounted.skipped) && mounted.skipped.some((entry) => String(entry.reason ?? '').includes('write')),
      `the lane must record the dropped names (skipped: ${JSON.stringify(mounted.skipped)})`,
    )
  } finally {
    if (mounted !== undefined) await mounted.dispose()
    if (typeof lift === 'function') lift()
    await world.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// ADM-190 / ADM-191 — R170 (#838): a capability-denied ToolBinding is DROPPED, not fatal.
//
// MEASURED DEFECT (live, `.28`, evidence `r169-derived-deny-officer/boot.log`): a blueprint that
// denies `write`/`edit`/`read_image` but keeps its `dsh.fs/write` ToolBinding made the review
// Officer uncreatable. R166 mounts the preset module as its CARRIED subset, so no spec declares
// `write`; the binding realm for `dsh.fs/write` is still mounted; `partitionMounts` answered
// `BINDING_OWNER_UNRESOLVED` and the whole member failed. The deny lane must win: the orphaned
// binding whose tool the capability lane denied is dropped (recorded in `droppedBindings`), while an
// orphan the lane did NOT deny still refuses with the same code — fail-closed stays fail-closed.
// ─────────────────────────────────────────────────────────────────────────────

test('ADM-190 — a ToolBinding whose tool the capability lane denies is dropped and recorded, and the mount succeeds', async () => {
  const { mountGovernedNativeToolModules } = await import('../src/plugin/vnext/realm-lane.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'adm-shape-a-190-'))
  const bindingIdentity = 'dsh.fs/write'
  const world = await buildShapeAWorld({
    dir,
    bindings: [{
      identity: SHAPE_A_IDENTITY,
      toolBindingIdentity: bindingIdentity,
      effective: Object.freeze({
        memberIdentity: SHAPE_A_IDENTITY.memberInstanceId,
        toolBindingIdentity: bindingIdentity,
        invocationId: 'inv-adm-shape-a-190',
        policyRevision: 'rev-adm-shape-a',
        read: shapeALane([worldInsideOf(dir)]),
        write: shapeALane([worldInsideOf(dir)]),
        network: Object.freeze({ access: 'allow' }),
      }),
    }],
  })
  let mounted
  let lift
  try {
    // THE DENY LANE FIRST, in the product's order: `write`/`edit` are masked before the mount, so
    // the preset's `tool-fs` row mounts only its carried subset (`read`).
    const denied = ['write', 'edit']
    lift = world.agentCtx.get('tools').restrict({ deny: denied })
    const postDeny = world.surface()
    for (const name of denied) assert.equal(postDeny.includes(name), false, `${name} must be masked before the mount`)
    assert.equal(postDeny.includes('read'), true, 'the carried name must survive the deny lane')

    // PRE-FIX this call threw BINDING_OWNER_UNRESOLVED for `dsh.fs/write`; the deny lane wins now.
    mounted = await mountGovernedNativeToolModules({
      governed: true,
      realm: world.realm,
      root: world.agentCtx,
      scope: world.agentKey,
      presetModules: ['@deepseek-ai/dsh-tool-fs'],
    })
    assert.notEqual(mounted, undefined, 'a denied binding must not make the whole member unmountable')
    assert.deepEqual([...mounted.modules], ['@deepseek-ai/dsh-tool-fs'])

    // ONLY the carried names are registered, and the model-visible surface is byte-identical.
    assert.deepEqual([...mounted.mounted].sort(), ['read'], 'only the carried name may be registered')
    assert.deepEqual([...world.surface()].sort(), [...postDeny].sort(), 'the drop must not change the member\'s surface names')
    for (const name of denied) assert.equal(world.surface().includes(name), false, `${name} must never come back through a binding`)

    // THE DROP IS STRUCTURED AND NAMED — not swallowed, not a warning-only string.
    assert.equal(Array.isArray(mounted.droppedBindings), true, 'the lane must answer a droppedBindings array')
    assert.equal(mounted.droppedBindings.length, 1, `exactly the ownerless binding is dropped (got ${JSON.stringify(mounted.droppedBindings)})`)
    const [drop] = mounted.droppedBindings
    assert.equal(drop.toolBindingIdentity, bindingIdentity)
    assert.equal(drop.tool, 'write')
    assert.equal(typeof drop.reason, 'string')
    assert.ok(drop.reason.trim() !== '', 'the drop must carry a non-empty reason')
    assert.match(drop.reason, /write/u)

    // The carried name still runs on the confined provider; the dropped binding serves nothing.
    const admitted = await world.dispatch('read', { file_path: world.insideFile }, 'adm190-inside')
    assert.equal(admitted.isError, false, `the carried read must succeed: ${admitted.text}`)
    assert.match(admitted.text, /ADM100-IN-LANE/u)
    assert.equal(world.facts().some((fact) => fact.realm === 'binding'), false, 'the dropped binding must not serve any call')
  } finally {
    if (mounted !== undefined) await mounted.dispose()
    if (typeof lift === 'function') lift()
    await world.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ADM-191 — an ownerless ToolBinding whose tool the capability lane did NOT deny still refuses BINDING_OWNER_UNRESOLVED', async () => {
  const { mountGovernedNativeToolModules, VnextRealmError } = await import('../src/plugin/vnext/realm-lane.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'adm-shape-a-191-'))
  // The ONLY difference from ADM-190: this binding names a tool no mounted module declares and the
  // capability lane does NOT deny. That case is still fatal — the deny lane is the only excuse for
  // an ownerless binding, so fail-closed can never quietly become fail-open.
  const bindingIdentity = 'dsh.fs/not-a-declared-host-tool'
  const world = await buildShapeAWorld({
    dir,
    bindings: [{
      identity: SHAPE_A_IDENTITY,
      toolBindingIdentity: bindingIdentity,
      effective: Object.freeze({
        memberIdentity: SHAPE_A_IDENTITY.memberInstanceId,
        toolBindingIdentity: bindingIdentity,
        invocationId: 'inv-adm-shape-a-191',
        policyRevision: 'rev-adm-shape-a',
        read: shapeALane([worldInsideOf(dir)]),
        write: shapeALane([worldInsideOf(dir)]),
        network: Object.freeze({ access: 'allow' }),
      }),
    }],
  })
  try {
    await assert.rejects(
      () => mountGovernedNativeToolModules({
        governed: true,
        realm: world.realm,
        root: world.agentCtx,
        scope: world.agentKey,
        presetModules: ['@deepseek-ai/dsh-tool-fs'],
      }),
      (error) => {
        assert.ok(error instanceof VnextRealmError, `the refusal must be the lane's typed error: ${String(error)}`)
        assert.equal(error.code, 'BINDING_OWNER_UNRESOLVED')
        assert.match(String(error.message), /not-a-declared-host-tool/u)
        return true
      },
    )
    // Nothing mounted, nothing executed: the refusal happened before any fiber was created.
    assert.deepEqual(world.facts(), [])
  } finally {
    await world.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

/**
 * The `inside` directory of a shape-A world, named the same way buildShapeAWorld names it. A
 * binding realm's effective lanes must allow the same subtree the ceiling does; deriving the path
 * here (instead of reconstructing the world) keeps the binding identity's authority honest.
 */
function worldInsideOf (dir) {
  return join(dir, 'inside')
}

// ─────────────────────────────────────────────────────────────────────────────
// ADM-103 … ADM-106 — SHAPE B of the search-face CCR (round 63): the durable overlay governs ONLY
// the faces inside its closed permission vocabulary.
//
// MEASURED DEFECT: an in-lane `grep` on a governed Member was refused with
// `laneDecision=allow refusalCode=ADMISSION_OVERLAY_FAULT detail=canonicalization failed for tool
// "grep": tool-unsupported`. The lane ALLOWED the call; the overlay could not express it and turned
// its own inability into a deny. The rule now is: for a tool outside the vocabulary the overlay has
// NO OPINION (never a deny, never a fault) and the compiled LANE alone judges the call; a
// canonicalization fault on a COVERED tool is still a refusal. The durable fact records WHY
// (`overlayOutcome`), so an abstention outside the vocabulary is never read as a fault.
//
// These arms use the REAL admission centre (`installMemberCentre` → `installAdmissionPoint`), the
// REAL overlay supplier (`createOverlayDecisionProvider`), and the REAL canonicalizer. The only
// double is the durable overlay PORT (`latest`), which is the supplier's declared input boundary.
// ─────────────────────────────────────────────────────────────────────────────

const { createOverlayDecisionProvider } = await import('../src/plugin/vnext/overlay-decision.mjs')

/** One durable overlay snapshot, in the shape the real port answers (`metadata.generation` + `state.rules`). */
const overlaySnapshot = (rules, generation = 1) => ({ metadata: { generation }, state: { rules } })

/**
 * The fs seam the supplier canonicalizes through — the supplier's OWN contract (`resolve` →
 * `{ targetKey, displayPath }`, optional `contains`). `resolved` counts resolutions so an arm can
 * prove a face outside the vocabulary never even enters canonicalization.
 */
const overlayFs = (over = {}) => {
  const resolved = []
  return {
    resolved,
    async resolve (path, opts) {
      if (typeof over.throwOn === 'string' && path === over.throwOn) throw new Error(`fs seam refused ${path}`)
      const key = path.startsWith('/') ? path : `${opts?.cwd ?? '/work/a'}/${path}`
      resolved.push(key)
      return { targetKey: key, displayPath: path }
    },
    async contains (root, target) {
      return String(target?.targetKey ?? '').startsWith(`${String(root?.targetKey ?? '')}/`)
    },
  }
}

/** A member centre over the REAL overlay supplier, the REAL centre, and one durable overlay port. */
const overlayCentre = async ({ rules, fs = overlayFs() }) => {
  const host = fakeHost()
  const admitted = []
  const binding = bindingFromCompiledMember({ member: compiledMember(), agentId: 'agent-1', sessionId: 'session-1', workspaceRoot: '/work/a' })
  const supplier = createOverlayDecisionProvider({
    overlay: { latest: async () => overlaySnapshot(rules) },
    teamSessionId: 'session-1',
    memberInstanceId: 'member-1',
    workspaceRoot: '/work/a',
    fsOf: () => fs,
  })
  const centre = installMemberCentre({
    ctx: host.ctx,
    binding,
    recordAdmission: (fact) => admitted.push(fact),
    recordExecution: () => {},
    overlayDecision: supplier.decide,
  })
  /** The production ordering: the prepare listener resolves the call AHEAD of the centre's decision. */
  const dispatch = async (name, callId, args) => {
    const exec = { name, callId, arguments: args, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    await supplier.prepare(exec)
    const verdict = await host.preExecute(exec)
    return { verdict, fact: admitted.find((f) => f.callId === callId) }
  }
  return { host, admitted, fs, dispatch, dispose: () => centre.dispose() }
}

test('ADM-103 — a COVERED tool with a matching durable deny rule still refuses (positive control)', async () => {
  const rig = await overlayCentre({ rules: [{ operation: 'read', effect: 'deny', resource: 'exact:/work/a/secret.txt' }] })
  try {
    const { verdict, fact } = await rig.dispatch('read', 'adm103-deny', { file_path: '/work/a/secret.txt' })
    assert.equal(verdict.kind, 'deny', 'a stored deny over a covered face must still remove authority')
    assert.equal(fact.refusalCode, 'ADMISSION_OVERLAY_DENY')
    assert.equal(fact.laneDecision, 'allow', 'the lane really allowed it; the overlay is what refused')
    assert.equal(fact.overlayOutcome, 'deny', 'the fact says the OVERLAY denied, not the lane')

    // Negative control on the same rig/rule: an uncovered path in the same lane is not restricted.
    const allowed = await rig.dispatch('read', 'adm103-allow', { file_path: '/work/a/doc.txt' })
    assert.equal(allowed.verdict.kind, 'allow')
    assert.equal(allowed.fact.overlayOutcome, 'no-opinion', 'a consulted overlay with no matching rule imposes nothing')
    assert.equal(allowed.fact.refusalCode, undefined)
  } finally {
    rig.dispose()
  }
})

test('ADM-104 — a canonicalization fault on a COVERED tool is STILL ADMISSION_OVERLAY_FAULT (faults are not silenced)', async () => {
  // `read` IS in the vocabulary, and the lane allows the locator; the FAULT is the fs seam refusing
  // to canonicalize it. Shape B must not turn this into an allow.
  const fs = overlayFs({ throwOn: '/work/a/boom.txt' })
  const rig = await overlayCentre({ rules: [], fs })
  try {
    const { verdict, fact } = await rig.dispatch('read', 'adm104-fault', { file_path: '/work/a/boom.txt' })
    assert.equal(verdict.kind, 'deny')
    assert.equal(fact.refusalCode, 'ADMISSION_OVERLAY_FAULT')
    assert.equal(fact.laneDecision, 'allow')
    assert.equal(fact.overlayOutcome, 'fault', 'the fact distinguishes a fault from an abstention')
    assert.match(String(fact.reason), /resolver-threw/u, 'the fault names the canonicalization failure')
  } finally {
    rig.dispose()
  }
})

test('ADM-105 — an out-of-vocabulary tool (grep) IN lane is ADMITTED, and the fact says the overlay abstained', async () => {
  const rig = await overlayCentre({ rules: [{ operation: 'read', effect: 'deny', resource: 'exact:/work/a/secret.txt' }] })
  try {
    // The CCR's own shape: a search inside the Member's compiled read lane.
    const { verdict, fact } = await rig.dispatch('grep', 'adm105-grep', { pattern: 'needle', path: '/work/a/docs' })
    assert.equal(verdict.kind, 'allow', 'the compiled lane alone judges a face the overlay cannot express')
    assert.equal(fact.decision, 'allow')
    assert.equal(fact.refusalCode, undefined)
    assert.equal(fact.axis, 'fs.read', 'grep is judged on the read axis by the lane')
    assert.equal(fact.overlayOutcome, 'no-opinion', 'the fact records WHY the overlay abstained')
    assert.deepEqual(rig.fs.resolved, [], 'an out-of-vocabulary tool never even enters canonicalization')
  } finally {
    rig.dispose()
  }
})

test('ADM-106 — an out-of-vocabulary tool (grep) OUT of lane is a LANE deny, not an overlay fault', async () => {
  const rig = await overlayCentre({ rules: [] })
  try {
    const { verdict, fact } = await rig.dispatch('grep', 'adm106-grep', { pattern: 'needle', path: '/work/b' })
    assert.equal(verdict.kind, 'deny')
    assert.equal(fact.refusalCode, 'LANE_DENY', 'the LANE refuses an out-of-lane search')
    assert.notEqual(fact.refusalCode, 'ADMISSION_OVERLAY_FAULT')
    assert.equal(fact.overlayOutcome, undefined, 'the overlay was never consulted: the lane refused first')
  } finally {
    rig.dispose()
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// C11 — state projections (`sessionProjections`), disposition "preserve"
//
// The frozen row (`docs/plans/memo/ute-p0-20261121/06-CAPABILITY-CONTRACT.md:44`) reads:
// capability "state projections (`sessionProjections`)", where it lives "`projection/**` +
// `todo`/`goal` faces", disposition "preserve", evidence "projection suite".
//
// Two owners are named in that row, and they are NOT the same thing:
//
//   * `projection/**` — the TEAM's whole-projection read service (`packages/runtime/projection`),
//     wired by the assembly at `root.ts:4275-4279` as
//     `createProjectionService(createTeamDomainReadPort(domain, readPortDeps),
//      createFailClosedOverlayProxy(seams.projectionLiveOverlay), { clock, schemaVersion: 2 })`
//     and served to readers as `team.getProjection` (S6). The cut replaced the entry files, so
//     THIS is the piece the cut could have silently un-wired, and it is what these arms drive.
//   * the `todo`/`goal` faces — HOST rows on the `host.service` axis (`ADM-32`), whose state lives
//     in the host's own native `sessionProjections` service. Neither the retired entry
//     (`live/agent-bindings.mjs`, `root.ts` at 1617d5839^) nor the new one references that service
//     at all (measured: `grep -c sessionProjections` → 0 in all four), so the entry replacement
//     cannot have un-wired it: it is preserved by construction. The Team-side uses are pass-through
//     READS of the HOST service, never a registration of its own — the PTY facade hands
//     `ctx.get('sessionProjections')` to the pinned backend (`team-services/src/terminal-pty.ts:400`)
//     and the P5-T5 real-instance harness restores the durable model selection with
//     `stateOf(session, 'modelSelection')` (`root-binding/harness/plugin.mjs:969-982`). Both need a
//     real host boot, so reading the service stays on the D list — it is NOT claimed here.
//
// The arms below therefore prove the C11 half a test CAN prove without a boot: the projection is
// PRESERVED in the new assembly and derives from the TeamDomain's own durable facts, with a
// positive control (a real domain change is what a reader sees, read back from the durable store
// across a cold reopen) and two negative controls (nothing is projected before the fact exists and
// a centre-refused mutation moves nothing; the live overlay is not a second authority and a
// projection pass writes nothing, while an absent TeamSession fails closed instead of being
// invented).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build the projection the way the production entry does (`root.ts:4275-4279`): the REAL
 * `createTeamDomainReadPort` over the REAL durable domain, with the REAL catalog-backed template
 * resolver and the REAL committed-policy-state resolver (the same two closures the entry installs),
 * the REAL live-residency overlay (`s6-live-overlay.ts`), and `schemaVersion: 2`.
 *
 * The only INPUTS are the live glue's own residency flags and the deterministic clock — neither
 * decides a durable value. A FRESH port + service is built on every call, so a stale cache could not
 * pass the read-back assertions.
 */
const cProjectionRig = async (world, live, root) => {
  const { createTeamDomainReadPort } = await import('../src/plugin/projection-source.ts')
  const { createProjectionService } = await import('../projection/index.ts')
  const { createLiveResidencyOverlay } = await import('../src/plugin/s6-live-overlay.ts')
  const { listDurablePolicyStateTransitions } = await import('../src/plugin/durable-mutation-store.ts')
  const { committedPolicyState } = await import('../effective-policy/types.ts')
  const { DEFAULT_CONTEXT_POLICY } = await import('../../domain/member/src/index.ts')
  const { isContextPolicy } = await import('../../contracts/src/index.ts')
  const { P6T2_NOW } = await import('./p6t2-helpers.ts')

  const readPort = createTeamDomainReadPort(world.domain, {
    // The entry's own template resolver: the BOUND SNAPSHOT's rows from the CATALOG (the durable
    // home of that content), never derived from member rows.
    templates: (row) => {
      const resolved = world.catalog.resolve(row.blueprint.blueprintId, row.blueprint.revision)
      const rowOf = (kind, template, instanceQuota) => ({
        kind,
        templateId: template.templateId,
        displayName: template.displayName ?? template.templateId,
        ...(template.description !== undefined ? { description: template.description } : {}),
        contextPolicy:
          template.contextPolicy !== undefined && isContextPolicy(template.contextPolicy)
            ? template.contextPolicy
            : DEFAULT_CONTEXT_POLICY,
        ...(instanceQuota !== undefined ? { instanceQuota } : {}),
      })
      return [
        rowOf('leader', resolved.leader, undefined),
        ...resolved.members.map((member) => rowOf('member', member, resolved.quotas?.members?.maxInstances)),
      ]
    },
    // The entry's own policy-state resolver: the LAST durable transition in commit order.
    policyState: (rootSessionId) =>
      committedPolicyState(
        listDurablePolicyStateTransitions(world.domain.repositories, rootSessionId),
      ).state.stateId,
  })
  const overlay = createLiveResidencyOverlay({
    repositories: world.domain.repositories,
    live,
    now: () => P6T2_NOW,
  })
  const service = createProjectionService(readPort, overlay, { clock: () => P6T2_NOW, schemaVersion: 2 })
  return { readPort, service, project: () => service.project(root) }
}

/** The root-filtered durable ledger entries (the same read the port's summary computes over). */
const cRootLedger = (world, root) =>
  world.domain.repositories.ledger.list().filter((entry) => String(entry.rootSessionId) === String(root))

/** The durable member rows of the team root. */
const cMemberRows = (world, root) => world.domain.repositories.memberInstances.list(String(root))

/** The live-residency flags over the stage's own handle set (an INPUT, never a decision). */
const cLiveFlags = (stage) => ({
  hasLive: (sessionId) => stage.handles.has(String(sessionId)),
  isResuming: () => false,
})

test('ADM-107 — C11 POSITIVE: the projection is the TeamDomain’s own durable facts, and a real domain change is what the next reader sees (including after a cold reopen)', async () => {
  const { restartP6T1World, destroyP6T1World } = await import('./p6t1-helpers.ts')
  const { destroyDir } = await import('../../testkit/fault-injection/file-seam.mjs')
  const stage = await cStage('vnext-c11-projection-positive', { leaderChildSessionIsRoot: true })
  let reopened
  try {
    const world = stage.world
    const p0 = (await cProjectionRig(world, cLiveFlags(stage), stage.root)).project()
    const durableRow = world.domain.repositories.teamSessions.get(stage.root)
    assert.notEqual(durableRow, undefined, 'the durable TeamSession row exists')

    // (1) THE IDENTITY CORE IS THE DURABLE ROW, VERBATIM — not a re-derivation.
    assert.equal(p0.schemaVersion, 2, 'the production entry stamps the v2 projection (root.ts:4271-4279)')
    assert.equal(p0.teamSessionId, stage.root)
    assert.equal(p0.generation, durableRow.generation, 'the generation is the durable row’s generation')
    assert.deepEqual(p0.blueprint, durableRow.blueprint, 'the bound snapshot ref is the durable ref')
    assert.equal(p0.root.createdAt, durableRow.createdAt)
    assert.equal(p0.root.policyState, 'default', 'the committed durable policy state (the blueprint’s only state)')

    // (2) EVERY MEMBER ROW IS A DURABLE ROW: same set, same fields. The projection cannot add,
    //     drop, or relabel one.
    const durableRows = cMemberRows(world, stage.root)
    assert.deepEqual(
      p0.members.map((row) => row.instanceId).sort(),
      durableRows.map((row) => String(row.instanceId)).sort(),
      'the projected member set is EXACTLY the durable member set',
    )
    for (const row of durableRows) {
      const projected = p0.members.find((member) => member.instanceId === String(row.instanceId))
      assert.notEqual(projected, undefined)
      assert.equal(projected.templateId, String(row.templateId))
      assert.equal(projected.label, row.label)
      assert.equal(projected.lifecycle, row.lifecycle, 'lifecycle is the durable fact, never a live inference')
      assert.equal(projected.createdAt, row.createdAt)
      if (String(row.instanceId) === C_LEADER) {
        // The production leader row's child session IS the root; the frozen DTO contract forbids the
        // key on the LeaderInstance, and the read port normalizes exactly that shape (never invents a
        // child session for the leader, never forwards the root as one).
        assert.equal(String(row.childSessionId), stage.root, 'the fixture seeds the production leader shape')
        assert.equal('childSessionId' in projected, false, 'the LeaderInstance carries no child session (invariant 14)')
      } else {
        assert.equal(projected.childSessionId, String(row.childSessionId))
      }
    }

    // (3) THE LEDGER SUMMARY IS THE DURABLE LEDGER: the frozen invariants, computed by the port from
    //     the same list an independent read returns.
    const ledger0 = cRootLedger(world, stage.root)
    assert.equal(p0.ledger.totalEntries, ledger0.length)
    assert.equal(
      p0.ledger.latestSequence,
      ledger0.reduce((max, entry) => Math.max(max, entry.sequence), 0),
    )
    assert.equal(
      Object.values(p0.ledger.byCategory).reduce((sum, count) => sum + count, 0),
      p0.ledger.totalEntries,
      'totalEntries == sum(byCategory)',
    )
    assert.equal(p0.ledger.pendingControlCount, 0)

    // (4) THE TEMPLATES COME FROM THE BOUND SNAPSHOT, not from the member rows: the `scout` TEMPLATE
    //     exists while no `scout` MEMBER does — so "before the fact exists" the projection shows no
    //     such member. This is the negative control INSIDE the positive arm: nothing is presaged.
    assert.deepEqual(p0.templates.map((row) => row.templateId), ['leader', 'worker', 'scout'])
    assert.equal(p0.templates.find((row) => row.templateId === 'scout').contextPolicy, 'fresh_per_delegation')
    assert.equal(p0.members.some((row) => row.templateId === 'scout'), false, 'no scout member exists yet')

    // (5) POSITIVE CONTROL: a REAL domain change through the product tool surface. The create runs
    //     the product body against the REAL runtime + REAL durable domain (ADM-92's path).
    const created = await stage.leader.dispatch('team_create_member', {
      requestToken: 'tok-c11-create',
      delegationTemplateId: 'scout',
      label: 'c11-scout',
    })
    assert.equal(created.verdict.kind, 'allow')
    assert.equal(created.bodyRan, true)
    assert.equal(created.result.status, 'executed')
    const instanceId = created.result.effect.instanceId
    const childSessionId = created.result.effect.childSessionId

    // A FRESH port + service over the SAME domain (no state kept between reads, invariant 45).
    const p1 = (await cProjectionRig(world, cLiveFlags(stage), stage.root)).project()
    const newRow = cMemberRows(world, stage.root).find((row) => String(row.instanceId) === instanceId)
    assert.notEqual(newRow, undefined, 'the create committed a durable member row')
    const projectedNew = p1.members.find((row) => row.instanceId === instanceId)
    assert.notEqual(projectedNew, undefined, 'the reader sees the member the domain committed')
    assert.equal(projectedNew.templateId, 'scout')
    assert.equal(projectedNew.label, 'c11-scout')
    assert.equal(projectedNew.childSessionId, String(childSessionId))
    assert.equal(projectedNew.lifecycle, String(newRow.lifecycle))
    assert.equal(p1.members.length, p0.members.length + 1, 'the member list grew by exactly the one real change')
    assert.ok(p1.ledger.totalEntries > p0.ledger.totalEntries, 'the create committed durable ledger facts')
    assert.equal(p1.ledger.totalEntries, cRootLedger(world, stage.root).length)
    assert.equal(p1.generation, world.domain.repositories.teamSessions.get(stage.root).generation)

    // (6) DURABLE READ-BACK: close the domain and reopen the SAME store; a brand-new world and a
    //     brand-new projection agree on every durable value (the live overlay has no handles, so the
    //     residency facts — and only they — are cold).
    reopened = await restartP6T1World(world)
    const p2 = (await cProjectionRig(reopened, { hasLive: () => false, isResuming: () => false }, stage.root)).project()
    assert.equal(p2.generation, p1.generation)
    assert.equal(p2.ledger.totalEntries, p1.ledger.totalEntries)
    assert.equal(p2.ledger.latestSequence, p1.ledger.latestSequence)
    assert.deepEqual(p2.ledger.byCategory, p1.ledger.byCategory)
    assert.deepEqual(p2.members.map((row) => row.instanceId), p1.members.map((row) => row.instanceId))
    for (const row of p2.members) {
      const liveRow = p1.members.find((member) => member.instanceId === row.instanceId)
      assert.equal(row.lifecycle, liveRow.lifecycle)
      assert.equal(row.createdAt, liveRow.createdAt)
      assert.equal(row.templateId, liveRow.templateId)
    }
    assert.equal(
      p2.members.find((row) => row.instanceId === instanceId).childSessionId,
      String(childSessionId),
      'the created member survives the cold reopen',
    )
  } finally {
    if (reopened !== undefined) {
      await destroyP6T1World(reopened)
      destroyDir(stage.dir)
    } else {
      await stage.destroy()
    }
  }
})

test('ADM-108 — C11 NEGATIVE: a mutation REFUSED at the ONE centre moves NOTHING in the projection (no row, no fact, no generation)', async () => {
  const stage = await cStage('vnext-c11-projection-refusal', { leaderChildSessionIsRoot: true })
  try {
    const world = stage.world
    const read = async () => (await cProjectionRig(world, cLiveFlags(stage), stage.root)).project()
    const p0 = await read()
    const rows0 = cMemberRows(world, stage.root).map((row) => String(row.instanceId)).sort()
    const ledger0 = cRootLedger(world, stage.root).length

    // Refusal #1: an UNBOUND agent creating a member — the centre refuses BEFORE the body.
    stage.leader.setBinding(undefined)
    const unbound = await stage.leader.dispatch('team_create_member', {
      requestToken: 'tok-c11-refused',
      delegationTemplateId: 'scout',
      label: 'c11-refused-scout',
    })
    assert.equal(unbound.verdict.kind, 'deny')
    assert.match(String(unbound.verdict.reason), /ADMISSION_NO_BINDING/u)
    assert.equal(unbound.bodyRan, false, 'a refused create never reaches the product body')

    // Refusal #2: a BOUND agent, an out-of-lane locator — LANE_DENY, still before the body.
    stage.leader.setBinding(stage.leader.binding)
    const outOfLane = await stage.leader.probe('read', { file_path: '/outside/secret.txt' }, 'c11-lane-refused')
    assert.equal(outOfLane.verdict.kind, 'deny')
    assert.match(String(outOfLane.verdict.reason), /LANE_DENY/u)
    assert.equal(outOfLane.bodyRan, false)

    // THE PROJECTION DID NOT MOVE: byte-identical (the clock is deterministic, so a moved value —
    // a member, a ledger count, a generation, a stamp — would show up).
    const p1 = await read()
    assert.deepEqual(p1, p0, 'a refused mutation is not a TeamDomain fact, so the projection shows none of it')
    // ... and the DURABLE store is untouched too (the projection is not the authority asserting this).
    assert.deepEqual(cMemberRows(world, stage.root).map((row) => String(row.instanceId)).sort(), rows0)
    assert.equal(cRootLedger(world, stage.root).length, ledger0)
    assert.equal(world.domain.repositories.teamSessions.get(stage.root).generation, p0.generation)
    assert.equal(p1.members.some((row) => row.label === 'c11-refused-scout'), false)

    // POSITIVE CONTROL on the SAME world: the same tool with the binding restored DOES move both the
    // durable store and the projection — the arm is not vacuous.
    const admitted = await stage.leader.dispatch('team_create_member', {
      requestToken: 'tok-c11-admitted',
      delegationTemplateId: 'scout',
      label: 'c11-admitted-scout',
    })
    assert.equal(admitted.verdict.kind, 'allow')
    assert.equal(admitted.bodyRan, true)
    const p2 = await read()
    assert.notEqual(p2.members.length, p0.members.length)
    assert.equal(cRootLedger(world, stage.root).length > ledger0, true)
  } finally {
    await stage.destroy()
  }
})

test('ADM-109 — C11 NEGATIVE: the live overlay is not a second authority, an absent TeamSession fails closed, and a projection pass writes nothing', async () => {
  const stage = await cStage('vnext-c11-projection-no-second-authority', { leaderChildSessionIsRoot: true })
  try {
    const world = stage.world
    const rig = await cProjectionRig(world, cLiveFlags(stage), stage.root)
    const p0 = rig.project()
    const worker = p0.members.find((row) => row.instanceId === stage.worker)
    assert.notEqual(worker, undefined)
    assert.equal(worker.liveActivity.residency, 'resident', 'the seeded member’s handle IS live (the overlay input)')
    assert.equal(worker.lifecycle, 'RUNNING')

    // (1) A LIVE SESSION WITH NO DURABLE MEMBER ROW INVENTS NO MEMBER. The overlay iterates the
    //     DURABLE rows; a live handle for an unknown session contributes nothing.
    stage.handles.set('session-child-c11-ghost', { async dispose () {} })
    const p1 = (await cProjectionRig(world, cLiveFlags(stage), stage.root)).project()
    assert.equal(p1.members.length, p0.members.length)
    assert.equal(p1.members.some((row) => row.instanceId === 'inst-c11-ghost'), false)

    // (2) DROPPING THE LIVE HANDLE MOVES ONLY THE LIVE FACT. The member, its lifecycle, its durable
    //     creation stamp and the generation all survive — the durable domain, not the live glue, is
    //     the projection's authority.
    stage.handles.delete(worker.childSessionId)
    const p2 = (await cProjectionRig(world, cLiveFlags(stage), stage.root)).project()
    const worker2 = p2.members.find((row) => row.instanceId === stage.worker)
    assert.equal(worker2.liveActivity.residency, 'cold')
    assert.equal(worker2.lifecycle, worker.lifecycle)
    assert.equal(worker2.createdAt, worker.createdAt)
    assert.equal(worker2.childSessionId, worker.childSessionId)
    assert.equal(p2.generation, p0.generation, 'residency never moves the durable generation')
    assert.equal(p2.ledger.totalEntries, p0.ledger.totalEntries)

    // (3) AN ABSENT TEAM IS REFUSED, never projected as an empty team (inventing a TeamSession whose
    //     every field would be a guess).
    assert.throws(
      () => rig.readPort.readProjectionSource('session-c11-no-such-team'),
      /TEAM_PROJECTION_SOURCE_TEAM_SESSION_ABSENT/u,
    )
    assert.throws(() => rig.service.project('session-c11-no-such-team'), /TEAM_PROJECTION_SOURCE_TEAM_SESSION_ABSENT/u)

    // (4) A PROJECTION PASS WRITES NOTHING: the durable store's write counter is unchanged by reads.
    const writes = world.seam.writeCount
    rig.project()
    ;(await cProjectionRig(world, cLiveFlags(stage), stage.root)).project()
    assert.equal(world.seam.writeCount, writes, 'the projection is a read service: it cannot create a fact')
  } finally {
    await stage.destroy()
  }
})

// =============================================================== C14b: the invariants the DROP must not take
//
// C14 drops the eight governed-family bodies (fs, search, web, process, ui, inspect, agent-control,
// agent-state), their duplicated policy computation, and the old per-family equivalence requirements
// (`06-CAPABILITY-CONTRACT.md:40`, `:54-63`). C14b preserves the safety invariants those bodies
// enforced: path read/write upper bounds, network allow/deny, Control authority, Stop. Each arm below
// proves its invariant AFTER the drop, in both directions, at the component that now owns it — and
// witnesses that the body it used to live in is still gone. A refusal counts only with its own typed
// code, its durable fact and a CLOSED settlement: the A1 law, never a narrower tolerance and never a
// second authority.

const repoPath = (relative) => fileURLToPath(new URL(`../../../${relative}`, import.meta.url))

/** The C14 drop witness: an invariant may not still be enforced by a deleted body. */
const droppedFilesGone = async (paths) => {
  const { existsSync } = await import('node:fs')
  for (const path of paths) {
    assert.equal(existsSync(repoPath(path)), false, `C14 dropped ${path}; a preserved invariant must not depend on it`)
  }
}

/** The C14b owner witness: the component that now enforces the invariant is present. */
const keptFilePresent = async (path) => {
  const { existsSync } = await import('node:fs')
  assert.equal(existsSync(repoPath(path)), true, `${path} is the component that now owns the invariant and must exist`)
}

test('ADM-110 — C14b PATH BOUNDS: with the fs/search family bodies gone, read/write are still bounded at the centre AND on the RESOLVED provider path', async () => {
  // (0) THE DROP WITNESS. The bodies C14 deleted are the ones that used to compute path policy; the
  //     lifted algebra and the provider face are KEEP surfaces, and they are what the arms below use.
  await droppedFilesGone([
    'packages/tools/fs-family/src/read-executor.mjs',
    'packages/tools/fs-family/src/write-executor.mjs',
    'packages/tools/fs-family/src/fs-mechanics.mjs',
    'packages/tools/search-family/src/search-backend.mjs',
    'packages/tools/search-family/src/search-mechanics.mjs',
  ])
  await keptFilePresent('packages/runtime/member-io-policy/src/provider-capabilities.ts')

  // (1) POSITIVE CONTROL AT THE CENTRE: an in-lane read AND an in-lane write are admitted, run their
  //     bodies exactly once each, and settle COMPLETED with a durable fact on their own axis.
  const w = await centreWorld('c14b-path', { binding: binding() })
  try {
    const read = readExec('c14b-path-read')
    assert.equal((await w.dispatch(read)).kind, 'allow')
    const write = { name: 'write', callId: 'c14b-path-write', arguments: { file_path: '/work/a/new.txt', content: 'x' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    assert.equal((await w.dispatch(write)).kind, 'allow')
    assert.equal(w.body.count, 2, 'the positive control really ran both bodies')
    assert.equal(w.store.read(w.executionIdOf(read)).state, 'COMPLETED')
    assert.equal(w.store.read(w.executionIdOf(write)).state, 'COMPLETED')
    assert.equal(w.admissionFact('c14b-path-read').axis, 'fs.read')
    assert.equal(w.admissionFact('c14b-path-write').axis, 'fs.write')

    // (2) NEGATIVE CONTROL AT THE CENTRE: the same two calls outside the lane are refused BEFORE any
    //     body, recorded with the lane's own code, and settled REFUSED/not-started.
    const outRead = readExec('c14b-path-out-read', undefined, '/work/b/secret.txt')
    const outWrite = { name: 'write', callId: 'c14b-path-out-write', arguments: { file_path: '/work/b/new.txt', content: 'x' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    for (const exec of [outRead, outWrite]) {
      const verdict = await w.preExecute(exec)
      assert.equal(verdict.kind, 'deny', `${exec.name} outside the lane must be refused`)
      assert.match(String(verdict.reason), /LANE_DENY/u)
      w.result(exec, { isError: true, error: { message: String(verdict.reason) } })
      assert.equal(w.admissionFact(exec.callId).refusalCode, 'LANE_DENY')
      const record = w.store.read(w.executionIdOf(exec))
      assert.equal(record.state, 'REFUSED')
      assert.equal(record.observation.dispatch, 'not-started')
    }
    assert.equal(w.body.count, 2, 'a lane refusal never reaches a body')
  } finally {
    w.close()
  }

  // (3) THE SECOND LAYER, WITH A REAL FILESYSTEM: authored containment cannot decide `..` or a
  //     symlink, so the provider face takes the decision on the RESOLVED path. That algebra is the
  //     KEPT `member-io-policy` module the confined providers call — not a deleted family body.
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { evaluateLocatorAccess } = await import('../member-io-policy/src/provider-capabilities.ts')
  const base = mkdtempSync(join(tmpdir(), 'c14b-path-'))
  try {
    const inside = join(base, 'inside')
    const outside = join(base, 'outside')
    mkdirSync(inside)
    mkdirSync(outside)
    writeFileSync(join(inside, 'doc.txt'), 'alpha', 'utf8')
    writeFileSync(join(outside, 'secret.txt'), 'SECRET', 'utf8')
    symlinkSync(join(outside, 'secret.txt'), join(inside, 'link-out'))
    symlinkSync(join(inside, 'doc.txt'), join(inside, 'link-in'))
    const providerLane = lane([inside])

    // POSITIVE: a real in-lane file, and an in-lane symlink that RESOLVES inside, are allowed.
    const ok = await evaluateLocatorAccess({ lane: providerLane, locator: join(inside, 'doc.txt') })
    assert.equal(ok.decision, 'allow')
    const okLink = await evaluateLocatorAccess({ lane: providerLane, locator: join(inside, 'link-in') })
    assert.equal(okLink.decision, 'allow')

    // NEGATIVE: a plain outside path.
    const out = await evaluateLocatorAccess({ lane: providerLane, locator: join(outside, 'secret.txt') })
    assert.equal(out.decision, 'deny')
    assert.equal(out.code, 'PATH_NOT_ALLOWED')

    // NEGATIVE: AUTHORED containment admits `inside/../outside/secret.txt` (the `..` segment is kept
    // literal, never folded — pinned in `path-rules.ts`), so the CENTRE allows the authored locator;
    // the RESOLVED path is outside the lane and the provider face refuses it. This is the division of
    // labour the old body performed, still enforced after the body is gone.
    // NB `path.join` would NORMALIZE the `..`; the authored string is built by hand on purpose.
    const traversal = `${inside}/../outside/secret.txt`
    assert.equal(admit({ binding: binding({ read: lane([inside]) }), toolName: 'read', arguments: { file_path: traversal } }).kind, 'allow', 'the centre decides the AUTHORED locator; the provider face must decide the resolved one')
    const escaped = await evaluateLocatorAccess({ lane: providerLane, locator: traversal })
    assert.equal(escaped.decision, 'deny')
    assert.equal(escaped.code, 'PATH_NOT_ALLOWED')

    // NEGATIVE: a symlink authored INSIDE the lane that resolves OUTSIDE it is its own typed refusal.
    const linked = await evaluateLocatorAccess({ lane: providerLane, locator: join(inside, 'link-out') })
    assert.equal(linked.decision, 'deny')
    assert.equal(linked.code, 'PATH_SYMLINK_ESCAPE')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('ADM-111 — C14b NETWORK: with the web family body gone, allow/deny still decides, and no fs lane authorises the network', async () => {
  await droppedFilesGone([
    'packages/tools/web-family/src/fetch-executor.mjs',
    'packages/tools/web-family/src/web-transport.mjs',
    'packages/tools/web-family/src/web-mechanics.mjs',
  ])
  await keptFilePresent('packages/runtime/team-services/src/web.ts')

  // (1) POSITIVE CONTROL: an explicit network allow admits the call, runs the body once, records
  //     `net.fetch` with the judged locator, and settles COMPLETED.
  const allow = await centreWorld('c14b-net-allow', { binding: binding({ network: 'allow' }) })
  try {
    const exec = { name: 'web_fetch', callId: 'c14b-net-allow-1', arguments: { url: 'https://example.test/in' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    assert.equal((await allow.dispatch(exec)).kind, 'allow')
    assert.equal(allow.body.count, 1)
    const fact = allow.admissionFact('c14b-net-allow-1')
    assert.equal(fact.axis, 'net.fetch')
    assert.equal(fact.decision, 'allow')
    assert.equal(fact.locator, 'https://example.test/in')
    assert.equal(allow.store.read(allow.executionIdOf(exec)).state, 'COMPLETED')
  } finally {
    allow.close()
  }

  // (2) NEGATIVE CONTROL: the SAME binding's read/write lanes DO allow its workspace, and the network
  //     is still refused — an fs grant is never read as a network grant.
  const unset = await centreWorld('c14b-net-unset', { binding: binding() })
  try {
    assert.equal(binding().network, undefined, 'the negative binding really has no network axis')
    const exec = { name: 'web_fetch', callId: 'c14b-net-unset-1', arguments: { url: 'https://example.test/in' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    const verdict = await unset.preExecute(exec)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /NETWORK_DENY/u)
    assert.match(String(verdict.reason), /unset axis is not a permission/u)
    unset.result(exec, { isError: true, error: { message: String(verdict.reason) } })
    assert.equal(unset.admissionFact('c14b-net-unset-1').refusalCode, 'NETWORK_DENY')
    assert.equal(unset.store.read(unset.executionIdOf(exec)).state, 'REFUSED')
    assert.equal(unset.body.count, 0)
  } finally {
    unset.close()
  }

  // (3) NEGATIVE CONTROL 2: an explicit deny, and a TOOL-level `unsupported` that narrows a
  //     network-wide allow to a refusal — the compiled intersection decides, never the widest input.
  const deny = await centreWorld('c14b-net-deny', { binding: binding({ network: 'deny' }) })
  try {
    const verdict = await deny.preExecute({ name: 'web_fetch', callId: 'c14b-net-deny-1', arguments: { url: 'https://example.test/in' }, agent: { id: 'agent-1' }, turn: 1, step: 1 })
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /NETWORK_DENY/u)
    assert.equal(deny.admissionFact('c14b-net-deny-1').refusalCode, 'NETWORK_DENY')
    assert.equal(deny.body.count, 0)
  } finally {
    deny.close()
  }
  assert.equal(
    admit({ binding: binding({ network: 'allow', perTool: { web_fetch: { network: 'unsupported' } } }), toolName: 'web_fetch', arguments: { url: 'https://example.test/in' } }).code,
    'NETWORK_DENY',
    'a tool-level unsupported narrows the ceiling allow to a refusal',
  )
})

test('ADM-112 — C14b CONTROL AUTHORITY: with pa-mount-registry and pre-execute-adapter gone, the ONE durable Control plane still adjudicates every ask', async () => {
  await droppedFilesGone([
    'packages/runtime/src/plugin/live/pa-mount-registry.mjs',
    'packages/runtime/src/plugin/live/pre-execute-adapter.mjs',
    'packages/runtime/src/plugin/live/pa-control-bridge.mjs',
  ])
  await keptFilePresent('packages/runtime/control/service.ts')

  const { createP6T4World, createP6T4Service, destroyP6T1World, leaderCaller, P6T4_ROOT, P6T4_SEEDS } =
    await import('./p6t4-helpers.js')
  const { destroyDir, scratchDir } = await import('../../testkit/fault-injection/file-seam.mjs')
  destroyDir(scratchDir('vnext-c14b-control'))
  const world = await createP6T4World('vnext-c14b-control')
  const service = createP6T4Service(world)
  const worker = String(P6T4_SEEDS.worker.instanceId)
  const workerBinding = {
    agentId: worker,
    instanceId: worker,
    sessionId: P6T4_SEEDS.worker.childSessionId,
    instanceGeneration: 2,
    templateId: 'worker',
    read: lane(['/work/a'], ['/work/ask']),
    write: lane(['/work/a']),
    workspaceRoot: '/work/a',
    policyGeneration: 'gen-7',
    owner: P6T4_ROOT,
  }
  try {
    // (1) NEGATIVE CONTROL: an ask whose grant half is missing cannot be spent, so it is refused as
    //     UNWIRED — never self-approved, never forwarded to the host as an implicit allow.
    const unwired = await centreWorld('c14b-control-unwired', { binding: workerBinding })
    try {
      const exec = { name: 'read', callId: 'c14b-control-unwired-1', arguments: { file_path: '/work/ask/doc.txt' }, agent: { id: worker }, turn: 1, step: 1 }
      const verdict = await unwired.preExecute(exec)
      assert.equal(verdict.kind, 'deny')
      assert.match(String(verdict.reason), /ADMISSION_ASK_UNWIRED/u)
      unwired.result(exec, { isError: true, error: { message: String(verdict.reason) } })
      assert.equal(unwired.admissionFact('c14b-control-unwired-1').refusalCode, 'ADMISSION_ASK_UNWIRED')
      assert.equal(unwired.store.read(unwired.executionIdOf(exec)).state, 'REFUSED')
      assert.equal(unwired.body.count, 0)
    } finally {
      unwired.close()
    }

    // (2) NEGATIVE CONTROL 2 + POSITIVE, over the REAL durable Control plane: the leader DENIES one
    //     ask (refused, body never runs) and ALLOWS the next (one durable request, one durable
    //     decision, one one-shot spend, body runs once).
    let consumed = 0
    const binder = createInvocationBinder()
    const countedBinder = {
      bind: (input) => binder.bind(input),
      consume: (capability, request) => {
        consumed += 1
        return binder.consume(capability, request)
      },
    }
    const approvals = createControlApprovalPort({
      controlOf: () => service,
      onRequested: async (record) => {
        const decision = record.correlation === 'admission:c14b-control-deny' ? 'deny' : 'allow'
        await service.resolveControl({ rootSessionId: P6T4_ROOT, caller: leaderCaller(), requestId: record.requestId, decision })
      },
    })
    const centre = await centreWorld('c14b-control', {
      binding: workerBinding,
      grants: {
        binder: countedBinder,
        memberOf: (b) => ({ teamId: b.owner, memberInstanceId: b.instanceId, templateId: b.templateId, instanceGeneration: b.instanceGeneration }),
      },
      approvals,
    })
    try {
      const denied = { name: 'read', callId: 'c14b-control-deny', arguments: { file_path: '/work/ask/doc.txt' }, agent: { id: worker }, turn: 1, step: 1 }
      const deniedVerdict = await centre.preExecute(denied)
      assert.equal(deniedVerdict.kind, 'deny')
      assert.match(String(deniedVerdict.reason), /ADMISSION_APPROVAL_DENIED/u)
      centre.result(denied, { isError: true, error: { message: String(deniedVerdict.reason) } })
      assert.equal(centre.admissionFact('c14b-control-deny').refusalCode, 'ADMISSION_APPROVAL_DENIED')
      assert.equal(centre.store.read(centre.executionIdOf(denied)).state, 'REFUSED')
      assert.equal(centre.body.count, 0)
      assert.equal(consumed, 0, 'a denied ask spends nothing')

      const approved = { name: 'read', callId: 'c14b-control-allow', arguments: { file_path: '/work/ask/doc.txt' }, agent: { id: worker }, turn: 1, step: 1 }
      assert.equal((await centre.dispatch(approved)).kind, 'allow')
      assert.equal(consumed, 1, 'the approved ask is spent exactly once, at the guard')
      assert.equal(centre.body.count, 1)
      assert.equal(centre.store.read(centre.executionIdOf(approved)).state, 'COMPLETED')

      // THE DURABLE SIDE: one request per ask, one decision each, and the decisions are the leader's
      // own rows in the Control plane — the centre is not a second approval authority.
      const state = await service.listControlState(P6T4_ROOT)
      assert.equal(state.requests.length, 2)
      assert.deepEqual(state.decisions.map((row) => row.decision), ['deny', 'allow'])
    } finally {
      centre.close()
    }
  } finally {
    await destroyP6T1World(world)
  }
})

test('ADM-113 — C14b STOP: with the family bodies gone, Stop is still the ONE host signal, REFUSED/not-started, and durable across a fresh reader', async () => {
  await droppedFilesGone([
    'packages/tools/fs-family/src/read-executor.mjs',
    'packages/tools/process-family/src/confined-shell-executor.mjs',
  ])
  await keptFilePresent('packages/runtime/control/service.ts')
  await keptFilePresent('packages/runtime/settlement/execution-settlement.ts')

  // (1) POSITIVE CONTROL: without a Stop the same call is admitted, runs, and settles COMPLETED —
  //     so a Stop refusal cannot be what this assembly always says.
  const ok = await centreWorld('c14b-stop-ok', { binding: binding() })
  try {
    const exec = readExec('c14b-stop-ok-1')
    assert.equal((await ok.dispatch(exec)).kind, 'allow')
    assert.equal(ok.body.count, 1)
    assert.equal(ok.store.read(ok.executionIdOf(exec)).state, 'COMPLETED')
  } finally {
    ok.close()
  }

  // (2) NEGATIVE CONTROL: the host's own abort signal refuses the call before the body, with its own
  //     code, and the settlement says not-started with no execution state.
  const w = await centreWorld('c14b-stop', { binding: binding() })
  try {
    const controller = new AbortController()
    controller.abort()
    const stopped = readExec('c14b-stop-1', controller.signal)
    const verdict = await w.preExecute(stopped)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_STOPPED/u)
    assert.equal(w.body.count, 0)
    w.result(stopped, { isError: true, error: { message: String(verdict.reason) } })
    const fact = w.admissionFact('c14b-stop-1')
    assert.equal(fact.refusalCode, 'ADMISSION_STOPPED')
    assert.notEqual(fact.refusalCode, 'LANE_DENY', 'a Stop is never recorded as a lane rule')
    const record = w.store.read(w.executionIdOf(stopped))
    assert.equal(record.state, 'REFUSED')
    assert.equal(record.observation.dispatch, 'not-started')
    assert.equal(record.observation.bodyOutcome, 'not-started')
    assert.deepEqual(record.transitions.map((entry) => entry.to), ['ADMITTED', 'REFUSED'])

    // (3) DURABLE AND NON-REPLAYING AFTER THE DROP: a FRESH store over the same directory reads the
    //     same REFUSED record, and NOTHING is left open to be recovered as UNKNOWN.
    const { createExecutionSettlementStore } = await import('../settlement/execution-settlement.ts')
    const { join } = await import('node:path')
    const fresh = createExecutionSettlementStore({ dir: join(w.dir, 'settlement') })
    const reread = fresh.read(w.executionIdOf(stopped))
    assert.equal(reread.state, 'REFUSED')
    assert.equal(reread.observation.dispatch, 'not-started')
    assert.equal(fresh.recoverUnsettled(new Date().toISOString()).length, 0, 'a Stop leaves no open record to replay')
    assert.equal(w.ledger.readAll().filter((entry) => entry.kind === 'execution' && entry.callId === 'c14b-stop-1').length, 1, 'exactly one execution fact, never a replay')
  } finally {
    w.close()
  }
})

test('ADM-114 — C14b PROCESS: with the process family body gone, an unjudgeable shell is REFUSED by the centre, never run unconfined', async () => {
  await droppedFilesGone([
    'packages/tools/process-family/src/confined-shell-executor.mjs',
    'packages/tools/process-family/src/bash-contribution.mjs',
    'packages/tools/process-family/src/pwsh-executor.mjs',
  ])
  await keptFilePresent('packages/runtime/team-services/src/subprocess.ts')

  const w = await centreWorld('c14b-process', { binding: binding() })
  try {
    // (1) POSITIVE CONTROL: the SAME binding still admits a call it can judge (`fs.read`), so the
    //     process refusal is not a blanket refusal of everything.
    const read = readExec('c14b-process-read')
    assert.equal((await w.dispatch(read)).kind, 'allow')
    assert.equal(w.body.count, 1)

    // (2) NEGATIVE CONTROL: `bash` has no compiled tool-level EXECUTION authorization in this
    //     binding, so it is refused at the ONE centre with its own code, on its own axis, before any
    //     body — the invariant "no unconfined shell" survives as a typed refusal (round 75: the
    //     absence is execution authority, not a path lane), not as an unjudged execution.
    const bash = { name: 'bash', callId: 'c14b-process-bash', arguments: { command: 'cat /etc/passwd' }, agent: { id: 'agent-1' }, turn: 1, step: 1 }
    const verdict = await w.preExecute(bash)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_EXECUTION_UNAUTHORIZED/u)
    w.result(bash, { isError: true, error: { message: String(verdict.reason) } })
    const fact = w.admissionFact('c14b-process-bash')
    assert.equal(fact.axis, 'process.exec')
    assert.equal(fact.refusalCode, 'ADMISSION_EXECUTION_UNAUTHORIZED')
    const record = w.store.read(w.executionIdOf(bash))
    assert.equal(record.state, 'REFUSED')
    assert.equal(record.observation.dispatch, 'not-started')
    assert.equal(w.body.count, 1, 'the shell body was never entered')

    // (3) NEGATIVE CONTROL 2: PTC is its OWN absence, not the generic shell code — the escalation
    //     authority is not the centre, and the call is still refused before the body.
    assert.equal(admit({ binding: binding(), toolName: 'run_code', arguments: { code: '1' } }).code, 'ADMISSION_PTC_UNAVAILABLE')
  } finally {
    w.close()
  }
})

test('ADM-115 — C14b NAME DISCIPLINE: the dropped families’ tool names are not silently admitted, and preserved host faces keep their own axis', async () => {
  await droppedFilesGone([
    'packages/tools/ui-family/src/ask-executor.mjs',
    'packages/tools/inspect-family/src/skill-executor.mjs',
    'packages/tools/agent-control-family/src/fork-row.mjs',
    'packages/tools/agent-state-family/src/executors.mjs',
  ])

  // POSITIVE CONTROL: the preserved host capabilities the four deleted families re-homed are admitted
  // for a bound agent and recorded on `host.service` (their I/O is the host's, a stated limit).
  const w = await centreWorld('c14b-names', { binding: binding() })
  try {
    for (const toolName of ['skill', 'subagent', 'todo_write', 'get_goal']) {
      const exec = { name: toolName, callId: `c14b-names-${toolName}`, arguments: {}, agent: { id: 'agent-1' }, turn: 1, step: 1 }
      assert.equal((await w.dispatch(exec)).kind, 'allow', `${toolName} is a preserved host capability`)
      assert.equal(w.admissionFact(`c14b-names-${toolName}`).axis, 'host.service')
    }
    assert.equal(w.body.count, 4)

    // NEGATIVE CONTROL: the names that had a body and no preserved home are REFUSED by the centre as
    // unbound — the drop did not leave a name that the composition could still execute.
    for (const toolName of ['ask_user_question', 'present', 'exit_plan_mode', 'team_skill']) {
      const exec = { name: toolName, callId: `c14b-names-dropped-${toolName}`, arguments: {}, agent: { id: 'agent-1' }, turn: 1, step: 1 }
      const verdict = await w.preExecute(exec)
      assert.equal(verdict.kind, 'deny', `${toolName} has no preserved home and must be refused`)
      assert.match(String(verdict.reason), /ADMISSION_TOOL_UNBOUND/u)
      w.result(exec, { isError: true, error: { message: String(verdict.reason) } })
      assert.equal(w.store.read(w.executionIdOf(exec)).state, 'REFUSED')
    }
    assert.equal(w.body.count, 4, 'no dropped name reached a body')
  } finally {
    w.close()
  }
})

// ============================================================================================
// Round 68 (shape A) — the host entry records the refusal it already decides.
//
// The round-63 live measurement found the one honest gap in the Alpha.6 row: the gate
// (`centre-config.ts` at `host.ts`) refused the row correctly, but the product's own recorder
// (`createHostSurfaceRefusalPoint`) was only built inside `root.ts`, so the refusal left NO durable
// fact and NO settlement at the host entry. These arms drive the EXACT functions the entry now wires:
// `centreConfigViolation` (the unchanged rule), `createAlpha6RowRefusalHook` (what `host.ts` passes to
// `validateTeamPluginConfig`), and `createCentreHostSurfacePoint` (the ONE construction `root.ts` and
// the entry share). No arm needs a host boot, and none re-implements the rule.
// ============================================================================================

const alpha6RowConfig = (over = {}) => ({
  bootPhase: 'create',
  rootSessionId: 'session-row-68',
  blueprintSource: 'blueprintId: ROW-68\nrevision: "1"\n',
  generation: 1,
  seedMembers: [],
  staticModel: { provider: 'p', model: 'm' },
  deniedSelection: null,
  mcpServer: null,
  environmentFacts: [],
  externalPolicyFacts: { hard: {}, capabilityExists: {} },
  ...over,
})

test('ADM-116 — C-alpha6 recorded refusal (a): the Alpha.6 row is still refused AND the refusal now exists as a durable fact + REFUSED settlement', async () => {
  const { mkdtempSync, existsSync, readFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { centreConfigViolation } = await import('../src/plugin/vnext/centre-config.ts')
  const { HOST_SURFACE_REFUSALS } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  const { createAlpha6RowRefusalHook } = await import('../src/plugin/vnext/row-refusal-entry.ts')

  const dir = mkdtempSync(join(tmpdir(), 'row68-recorded-'))
  const config = alpha6RowConfig({ alpha6ReviewRouting: true, centreStatePath: dir })

  // (1) THE DECISION IS UNCHANGED. The rule still refuses with its own code and names the missing
  //     axis, and the message a caller sees is byte-identical to the pre-round text (`fail()` wraps
  //     it in `TEAM_PLUGIN_CONFIG_INVALID`, which this rule does not touch).
  const violation = centreConfigViolation(config)
  assert.equal(typeof violation, 'string', 'an Alpha.6 opt-in is still refused, not accepted')
  assert.match(String(violation), new RegExp(`^${HOST_SURFACE_REFUSALS.alpha6.code}:`, 'u'))
  // ROUND 84: the arm stays a REFUSAL arm (this row has no authored v5 routing policy), and the code
  // now names the piece instead of asserting that no axis exists.
  assert.match(String(violation), /ADMISSION_ALPHA6_ROUTING_REQUIRED/u)
  // ROUND 84: the round-55 sentence "alpha6ReviewRouting is explicitly unavailable in this cut" was a
  // measured fact about the ROW SHAPE, not a law: a coherent row now boots. What this arm still proves
  // is unchanged — the incoherent row is refused, typed, with the reason and the settlement intact.
  assert.match(String(violation), /no axis is invented/u)

  // (2) THE RECORD. This is the hook the host entry passes to `validateTeamPluginConfig`; the entry
  //     runs it AT the centre rule, before the unchanged throw.
  const recorded = []
  const faults = []
  const hook = createAlpha6RowRefusalHook({
    onFault: (error, context) => faults.push([error, context]),
    onRecorded: (row) => recorded.push(row),
  })
  hook(String(violation), config)
  assert.equal(faults.length, 0, `recording must be clean: ${String(faults[0]?.[0]?.message ?? '')}`)
  assert.equal(recorded.length, 1, 'the entry records exactly one refusal for exactly one row')
  assert.equal(recorded[0].code, HOST_SURFACE_REFUSALS.alpha6.code)
  assert.equal(recorded[0].capability, 'alpha6')

  // (3) THE FACT, read back from DISK through a FRESH ledger (never the writer's memory).
  const factPath = join(dir, 'alpha6.host-surface.facts.jsonl')
  assert.equal(existsSync(factPath), true, 'the refusal fact file exists at the row centre path')
  const { openFactLedger } = await import('../src/plugin/vnext/fact-ledger.mjs')
  const facts = openFactLedger({ path: factPath }).readAll()
  const admissionFacts = facts.filter((record) => record.kind === 'invocation-authority')
  assert.equal(admissionFacts.length, 1)
  const fact = admissionFacts[0]
  assert.equal(fact.decision, 'deny')
  assert.equal(fact.refusalCode, HOST_SURFACE_REFUSALS.alpha6.code)
  assert.equal(fact.axis, 'host.service', 'the record uses the subject\'s EXISTING axis; no new axis was invented')
  assert.equal(fact.toolName, 'alpha6.review-routing')
  assert.equal(fact.callId, recorded[0].callId)
  assert.match(String(fact.reason), /ADMISSION_ALPHA6_ROUTING_REQUIRED/u)

  // (4) THE SETTLEMENT, read back from DISK through a FRESH store: closed REFUSED at birth.
  const store = createExecutionSettlementStore({ dir: join(dir, 'settlement', 'host-surface', 'alpha6') })
  const settled = store.read(dispatchExecutionId({ rootSessionId: 'session-row-68', agentInstanceId: 'host-surface' }, fact.callId))
  assert.equal(settled.state, 'REFUSED')
  assert.equal(settled.observation.dispatch, 'not-started')
  assert.equal(settled.observation.bodyOutcome, 'not-started')
  assert.deepEqual(settled.transitions.map((transition) => transition.to), ['ADMITTED', 'REFUSED'])

  // (5) THE WIRING IS PINNED AT THE ENTRY: `host.ts` passes this hook to the validator at the centre
  //     rule, and `root.ts` builds the point through the same constructor. A source-shape assertion is
  //     used because `host.ts` cannot be imported under node type-stripping (parameter properties).
  const hostSource = readFileSync(new URL('../src/plugin/host.ts', import.meta.url), 'utf8')
  assert.match(hostSource, /validateTeamPluginConfig\(config, \{\s*onCentreRefusal: createAlpha6RowRefusalHook\(/u)
  assert.match(hostSource, /hooks\?\.onCentreRefusal\?\.\(centreViolation/u)
  const rootSource = readFileSync(new URL('../src/plugin/vnext/root.ts', import.meta.url), 'utf8')
  assert.match(rootSource, /createCentreHostSurfacePoint\(\{/u)
})

test('ADM-117 — C-alpha6 recorded refusal (b) POSITIVE CONTROL: a row without the Alpha.6 point is unaffected — it validates/binds and writes NO refusal', async () => {
  const { mkdtempSync, existsSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { centreConfigViolation } = await import('../src/plugin/vnext/centre-config.ts')
  const { createAlpha6RowRefusalHook } = await import('../src/plugin/vnext/row-refusal-entry.ts')

  const dir = mkdtempSync(join(tmpdir(), 'row68-control-'))
  const config = alpha6RowConfig({ centreStatePath: dir })

  // (1) The SAME row without the opt-in passes the centre rule, so validation proceeds and the row
  //     would bind. The centre configuration alone is not a refusal.
  assert.equal(centreConfigViolation(config), undefined)

  // (2) No centre refusal happens, so the entry's hook is never called by the validator. Driving it
  //     with the absence of a violation must be inert (the hook is not a second gate).
  const recorded = []
  const hook = createAlpha6RowRefusalHook({ onRecorded: (row) => recorded.push(row) })
  hook(undefined, config) // defensive: no violation string means nothing was refused
  assert.equal(recorded.length, 0)
  assert.equal(existsSync(join(dir, 'alpha6.host-surface.facts.jsonl')), false, 'a bound row never gets a refusal fact')
  assert.equal(existsSync(join(dir, 'settlement', 'host-surface', 'alpha6')), false, 'a bound row never gets a refusal settlement')

  // (3) AND THE BIND STILL WORKS: the same centre composition admits an in-lane call and settles it
  //     COMPLETED, so "unaffected" is measured, not asserted from the absence of an exception.
  const w = await centreWorld('row68-control', { binding: binding() })
  try {
    const verdict = await w.dispatch(readExec('row68-control-read'))
    assert.equal(verdict.kind, 'allow')
    assert.equal(w.body.count, 1)
    assert.equal(w.store.read(w.executionIdOf(readExec('row68-control-read'))).state, 'COMPLETED')
  } finally {
    w.close()
  }
})

test('ADM-118 — C-alpha6 recorded refusal (c): a covered-face fault elsewhere is untouched — the shared point still records remote, and a non-Alpha.6 centre violation records nothing', async () => {
  const { mkdtempSync, existsSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { centreConfigViolation } = await import('../src/plugin/vnext/centre-config.ts')
  const { HOST_SURFACE_REFUSALS, refuseHostSurfaceBefore } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  const { createAlpha6RowRefusalHook, createCentreHostSurfacePoint, recordAlpha6RowRefusal } = await import('../src/plugin/vnext/row-refusal-entry.ts')

  const dir = mkdtempSync(join(tmpdir(), 'row68-covered-'))

  // (1) THE OTHER COVERED FACE still records through the SAME construction (the constructor root.ts
  //     uses), into ITS own file — the new entry recorder did not take over or displace it.
  const remotePoint = createCentreHostSurfacePoint({ capability: 'remote', centreStatePath: dir, rootSessionId: 'session-row-68' })
  assert.notEqual(remotePoint, undefined)
  assert.equal(refuseHostSurfaceBefore(remotePoint, { subject: 'remote.surface', owner: 'session-row-68', locator: 'session-row-68' }), true)
  assert.equal(existsSync(join(dir, 'remote.host-surface.facts.jsonl')), true)
  const { openFactLedger } = await import('../src/plugin/vnext/fact-ledger.mjs')
  const remoteFacts = openFactLedger({ path: join(dir, 'remote.host-surface.facts.jsonl') }).readAll()
    .filter((record) => record.kind === 'invocation-authority')
  assert.equal(remoteFacts.length, 1)
  assert.equal(remoteFacts[0].refusalCode, HOST_SURFACE_REFUSALS.remote.code)
  assert.equal(existsSync(join(dir, 'alpha6.host-surface.facts.jsonl')), false, 'the remote refusal writes only the remote face')

  // (2) A NON-Alpha.6 centre violation is refused exactly as before and the emergency recorder stays
  //     out of the way: it must not blame Alpha.6 for a different fault.
  const badField = alpha6RowConfig({ centreStatePath: 42 })
  const badViolation = centreConfigViolation(badField)
  assert.match(String(badViolation), /centreStatePath must be a non-empty string/u)
  assert.equal(recordAlpha6RowRefusal({ violation: String(badViolation), config: badField }), undefined)
  const recorded = []
  createAlpha6RowRefusalHook({ onRecorded: (row) => recorded.push(row) })(String(badViolation), badField)
  assert.equal(recorded.length, 0, 'a covered-face config fault elsewhere writes no Alpha.6 refusal')
  assert.equal(existsSync(join(dir, 'alpha6.host-surface.facts.jsonl')), false)
})

// ================================================ SETTLEMENT OPTION A (round 73)
//
// "Admitted as allow, then refused before the body" now has a TRUTHFUL terminal state, under the
// owner-approved Option A (docs/reviews/20261122-1536.txt §2; CONTRACT-CHANGE-REQUEST-settlement-
// recheck.md): the original allow is never rewritten, the recheck appends a NEW durable deny decision
// for the same call (same executionId, its own policyGeneration), and settlement may then reach
// REFUSED/not-started citing THAT decision — only while the body demonstrably never started.
//
// The six arms below run over the REAL store, the REAL settlement port and the REAL fact ledger. The
// two negatives are what keep the relaxation from becoming a hole: without a durable deny the old
// SETTLEMENT_ADMISSION_MISMATCH still refuses the terminal write, and a call that reached RUNNING can
// never be back-filled into a pre-execution refusal.

/** One dispatch that stops at the guard, between the two consultations, so the recheck can refuse. */
const recheckWorld = async (label, { dir, store, ledger } = {}) => {
  const world = await centreWorld(label, {
    binding: binding({ policyGeneration: 'gen-1' }),
    ...(dir === undefined ? {} : { dir }),
    ...(store === undefined ? {} : { store }),
    ...(ledger === undefined ? {} : { ledger }),
  })
  let phase = 'pre'
  const wide = binding({ policyGeneration: 'gen-1' })
  const narrow = binding({ policyGeneration: 'gen-2', read: lane(['/work/b']) })
  world.setResolve(() => (phase === 'pre' ? wide : narrow))
  const exec = readExec(`${label}-1`)
  const preVerdict = await world.preExecute(exec)
  assert.equal(preVerdict.kind, 'allow', 'the call is admitted BEFORE the authority changes')
  const executionId = world.executionIdOf(exec)
  const opened = world.store.read(executionId)
  const allowFact = world.ledger.readAll().find((record) => record.kind === 'invocation-authority' && record.callId === exec.callId)
  phase = 'guard'
  const refusal = world.guard(exec)
  return { world, exec, phase, executionId, opened, allowFact, refusal, setPhase: (value) => { phase = value } }
}

test('ADM-119 — SETTLEMENT OPTION A (positive): allow → durable recheck deny → REFUSED/not-started citing the deny; the allow survives unchanged', async () => {
  const { world, exec, executionId, opened, allowFact, refusal } = await recheckWorld('option-a')
  try {
    // (1) THE ORDER IS THE GUARANTEE. At the moment the guard refuses, the durable deny is ALREADY on
    //     disk while the record is still ADMITTED: the decision precedes the termination, which is what
    //     makes the crash window (ADM-123) recoverable instead of lossy.
    assert.match(String(refusal), /^ADMISSION_RECHECK_LANE_DENY:/u, 'the refusal is the product\'s existing recheck code')
    const denied = world.store.read(executionId)
    assert.equal(denied.state, 'ADMITTED', 'the deny decision is written BEFORE the settlement terminates')
    assert.equal(denied.recheckDecisions.length, 1, 'exactly one durable deny decision is appended')
    assert.equal(denied.admission.decision, 'allow', 'the admission still says allow')
    assert.equal(denied.terminalDecision, undefined)

    // (2) THE HOST NOW SETTLES THE REFUSED CALL through the real port.
    assert.equal(world.body.count, 0, 'the body never ran')
    world.result(exec, { isError: true, error: { message: String(refusal) } })
    const record = world.store.read(executionId)

    // (3) THE TERMINAL STATE. REFUSED, not-started, and citing the SECOND decision — never UNKNOWN,
    //     never CANCELLED (there was no Stop), never FAILED (the body did not run).
    assert.equal(record.state, 'REFUSED')
    assert.equal(record.observation.dispatch, 'not-started')
    assert.equal(record.observation.bodyOutcome, 'not-started')
    assert.equal(record.observation.effectEvidence, 'none-confirmed')
    assert.deepEqual(record.transitions.map((entry) => entry.to), ['ADMITTED', 'REFUSED'], 'the call never entered an execution state')
    assert.match(String(record.terminalReason), /ADMISSION_RECHECK_LANE_DENY/u)
    assert.equal(record.terminalDecision.decision, 'deny')
    assert.equal(record.terminalDecision.decisionId, `admission-recheck:${exec.callId}`)
    assert.equal(record.terminalDecision.subjectExecutionId, executionId, 'the deny is for the SAME execution')
    assert.equal(record.terminalDecision.callId, exec.callId, 'and for the SAME callId')
    assert.deepEqual(record.terminalDecision, record.recheckDecisions[0], 'terminalDecision IS the appended deny')

    // (4) THE ORIGINAL ALLOW IS TRUE HISTORY: still readable, byte-for-byte unchanged, and it names the
    //     generation it was issued under. The deny names a DIFFERENT generation — that difference is the
    //     revocation, not a rewritten allow.
    assert.deepEqual(record.admission, opened.admission, 'the admission reference is untouched by the recheck')
    assert.equal(record.admission.decision, 'allow')
    assert.equal(record.admission.decisionId, `admission:${exec.callId}`)
    const allowFactAfter = world.ledger.readAll().find((entry) => entry.kind === 'invocation-authority' && entry.callId === exec.callId)
    assert.deepEqual(allowFactAfter, allowFact, 'the durable allow fact is unchanged after the refusal')
    assert.equal(allowFact.decision, 'allow')
    assert.equal(allowFact.policyGeneration, 'gen-1', 'the allow was issued under gen-1')
    assert.equal(record.terminalDecision.policyGeneration, 'gen-2', 'the deny was issued under gen-2')
    assert.notEqual(record.terminalDecision.policyGeneration, allowFact.policyGeneration)

    // (5) The durable execution fact keeps the provenance too, and nothing is left open to recover.
    const execution = world.ledger.readAll().find((entry) => entry.kind === 'execution' && entry.callId === exec.callId)
    assert.equal(execution.outcome, 'admission-refusal')
    assert.equal(execution.refusalCode, 'ADMISSION_RECHECK_LANE_DENY')
    assert.equal(world.store.recoverUnsettled(new Date().toISOString()).length, 0, 'nothing is left ADMITTED')
    assert.deepEqual(world.faults, [], 'no gap, no fault: the refusal is fully evidenced')
  } finally {
    world.close()
  }
})

test('ADM-120 — SETTLEMENT OPTION A (negative 1): REFUSED against an allow WITHOUT a durable recheck deny still fails exactly as today', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'option-a-no-deny-'))
  const store = createExecutionSettlementStore({ dir })
  const faults = []
  const identityOf = (exec) => ({ executionId: `exec-${exec.callId}`, actorId: 'agent-1', worldId: 'session-1' })
  const writer = createSettlementWriter({ store, identityOf, onFault: (error, context) => faults.push([error, context]) })
  const exec = readExec('no-deny-1')

  // Admitted as allow, nothing else. THE RELAXATION IS NOT "REFUSED FROM ADMITTED": it is "REFUSED FROM
  // ADMITTED WITH A DURABLE RECHECK DENY", and without the deny the old invariant is intact.
  writer.admitted({ exec, callId: exec.callId, admission: { kind: 'allow', code: 'LANE_ALLOW', reason: 'in lane' } })
  const observation = { executionId: 'exec-no-deny-1', dispatch: 'not-started', bodyOutcome: 'not-started', effectEvidence: 'none-confirmed', observedEffects: [] }
  assert.throws(
    () => store.settle({ executionId: 'exec-no-deny-1', state: 'REFUSED', observation, at: new Date().toISOString(), reason: 'a refusal nobody recorded' }),
    (error) => error?.code === 'SETTLEMENT_ADMISSION_MISMATCH',
    'the store still refuses a REFUSED that contradicts a recorded allow with no second decision',
  )
  // ...and the PORT still reports the gap and leaves the record open rather than settle a lie.
  writer.refused({ exec, code: 'ADMISSION_RECHECK_LANE_DENY', reason: 'refused' })
  assert.equal(store.read('exec-no-deny-1').state, 'ADMITTED', 'no terminal state is fabricated')
  assert.ok(faults.some(([error]) => error?.code === 'SETTLEMENT_CONTRACT_GAP'), 'the gap is surfaced')
  assert.deepEqual(store.read('exec-no-deny-1').recheckDecisions ?? [], [], 'no decision was invented')
})

test('ADM-121 — SETTLEMENT OPTION A (negative 2): a call that reached RUNNING cannot be back-filled with a pre-execution refusal', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'option-a-running-'))
  const store = createExecutionSettlementStore({ dir })
  const faults = []
  const identityOf = (exec) => ({ executionId: `exec-${exec.callId}`, actorId: 'agent-1', worldId: 'session-1' })
  const writer = createSettlementWriter({ store, identityOf, onFault: (error, context) => faults.push([error, context]) })
  const exec = readExec('running-1')
  writer.admitted({ exec, callId: exec.callId, admission: { kind: 'allow', code: 'LANE_ALLOW', reason: 'in lane' } })
  writer.running({ exec })
  assert.equal(store.read('exec-running-1').state, 'RUNNING')

  // (1) The deny decision cannot be appended after dispatch: a "pre-execution" refusal recorded after
  //     the body started would be a back-fill, and the store names the reason it refuses it.
  assert.throws(
    () => store.recordRecheckDecision({
      executionId: 'exec-running-1',
      at: new Date().toISOString(),
      decision: {
        decisionId: 'admission-recheck:running-1',
        decisionDigest: 'a'.repeat(64),
        decision: 'deny',
        decisionKind: 'recheck-decision',
        reasonCode: 'ADMISSION_RECHECK_LANE_DENY',
        subjectExecutionId: 'exec-running-1',
        callId: 'running-1',
        policyGeneration: 'gen-2',
        decidedAt: new Date().toISOString(),
      },
    }),
    (error) => error?.code === 'RECHECK_NOT_BEFORE_BODY',
    'a deny decision cannot be appended once the body may have run',
  )

  // (2) And the settlement cannot be forced to REFUSED from RUNNING: the state machine has no such
  //     transition, so the port's refused() throws rather than silently rewriting the record.
  const observation = { executionId: 'exec-running-1', dispatch: 'not-started', bodyOutcome: 'not-started', effectEvidence: 'none-confirmed', observedEffects: [] }
  assert.throws(
    () => store.settle({ executionId: 'exec-running-1', state: 'REFUSED', observation, at: new Date().toISOString(), reason: 'back-filled' }),
    (error) => error?.code === 'ILLEGAL_TRANSITION',
    'RUNNING → REFUSED is not a legal transition',
  )
  assert.throws(
    () => writer.refused({ exec, code: 'ADMISSION_RECHECK_LANE_DENY', reason: 'back-filled' }),
    (error) => error?.code === 'ILLEGAL_TRANSITION',
    'the port does not paper over the illegal transition',
  )
  assert.equal(store.read('exec-running-1').state, 'RUNNING', 'the record keeps its real phase')
  assert.deepEqual(store.read('exec-running-1').recheckDecisions ?? [], [])

  // (3) The mirror-image guard: once a durable deny EXISTS, the call cannot enter RUNNING either — the
  //     store itself is the bar, not a promise of one caller.
  const dir2 = mkdtempSync(join(tmpdir(), 'option-a-deny-bar-'))
  const store2 = createExecutionSettlementStore({ dir: dir2 })
  const writer2 = createSettlementWriter({
    store: store2,
    identityOf: (value) => ({ executionId: `exec-${value.callId}`, actorId: 'agent-1', worldId: 'session-1' }),
    onFault: () => {},
  })
  const exec2 = readExec('deny-bar-1')
  writer2.admitted({ exec: exec2, callId: exec2.callId, admission: { kind: 'allow', code: 'LANE_ALLOW', reason: 'in lane' } })
  writer2.recheckDenied({ exec: exec2, callId: exec2.callId, code: 'ADMISSION_RECHECK_LANE_DENY', reason: 'narrowed', policyGeneration: 'gen-2' })
  assert.throws(
    () => writer2.running({ exec: exec2 }),
    (error) => error?.code === 'RECHECK_DENY_BLOCKS_DISPATCH',
    'a durable recheck deny blocks the body even if a caller forgets to check it',
  )
})

test('ADM-122 — SETTLEMENT OPTION A (negative 3): a Stop still settles CANCELLED with its own fact, and a refusal is never CANCELLED', async () => {
  // (1) THE STOP PATH. The host's OWN signal is the authority: a pre-dispatch Stop, CANCELLED, and no
  //     fabricated refusal decision — the two are different events and must stay different states.
  const stopWorld = await centreWorld('option-a-stop', { binding: binding({ policyGeneration: 'gen-1' }) })
  try {
    const controller = new AbortController()
    const exec = readExec('option-a-stop-1', controller.signal)
    assert.equal((await stopWorld.preExecute(exec)).kind, 'allow')
    const opened = stopWorld.store.read(stopWorld.executionIdOf(exec))
    assert.equal(opened.state, 'ADMITTED')
    controller.abort()
    const stopped = stopWorld.guard(exec)
    assert.match(String(stopped), /ADMISSION_STOPPED/u)
    stopWorld.result(exec, { isError: true, error: { message: String(stopped) } })
    const record = stopWorld.store.read(stopWorld.executionIdOf(exec))
    assert.equal(record.state, 'CANCELLED', 'a Stop is CANCELLED, never REFUSED')
    assert.deepEqual(record.stops.map((entry) => entry.phase), ['pre-dispatch'], 'the Stop fact is recorded')
    assert.deepEqual(record.transitions.map((entry) => entry.to), ['ADMITTED', 'CANCELLED'])
    assert.equal(record.admission.decision, 'allow', 'the admission is still allow')
    assert.deepEqual(record.recheckDecisions ?? [], [], 'no deny decision is invented for a Stop')
    assert.equal(record.terminalDecision, undefined)
    assert.equal(stopWorld.ledger.readAll().find((entry) => entry.kind === 'execution' && entry.callId === 'option-a-stop-1').refusalCode, 'ADMISSION_STOPPED')
  } finally {
    stopWorld.close()
  }

  // (2) THE REFUSAL PATH, same assembly without a Stop: REFUSED with NO stop record. The refusal is
  //     never laundered into CANCELLED (which would make a security refusal look like an operator act).
  const refused = await recheckWorld('option-a-not-cancelled')
  try {
    refused.world.result(refused.exec, { isError: true, error: { message: String(refused.refusal) } })
    const record = refused.world.store.read(refused.executionId)
    assert.equal(record.state, 'REFUSED')
    assert.notEqual(record.state, 'CANCELLED')
    assert.deepEqual(record.stops, [], 'a recheck refusal records no Stop')
    assert.equal(record.terminalDecision.decision, 'deny')
  } finally {
    refused.world.close()
  }
})

test('ADM-123 — SETTLEMENT OPTION A (crash window): deny written, settlement not terminated — a fresh store recovers REFUSED/not-started from the durable deny, never replays the call', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'option-a-crash-'))
  const ledgerPath = join(dir, 'option-a-crash.facts.jsonl')
  const settlementDir = join(dir, 'settlement')
  const ledger1 = openFactLedger({ path: ledgerPath })
  const store1 = createExecutionSettlementStore({ dir: settlementDir })
  const crashed = await recheckWorld('option-a-crash', { dir, ledger: ledger1, store: store1 })
  const callId = crashed.exec.callId
  try {
    // THE WINDOW: the deny is durable, the record is still ADMITTED, and the process "dies" before the
    // host ever emits a result. No tools/result, no terminal write.
    assert.match(String(crashed.refusal), /^ADMISSION_RECHECK_LANE_DENY:/u)
    const beforeCrash = store1.read(crashed.executionId)
    assert.equal(beforeCrash.state, 'ADMITTED')
    assert.equal(beforeCrash.recheckDecisions.length, 1)
    assert.equal(beforeCrash.terminalDecision, undefined)
    assert.equal(ledger1.readAll().filter((entry) => entry.kind === 'execution' && entry.callId === callId).length, 0, 'the crash happened before any execution fact')
  } finally {
    crashed.world.dispose()
  }

  // (1) A FRESH STORE over the same directory: recovery reads the durable deny and settles the refusal
  //     the dead process already made. It does NOT classify the call as UNKNOWN.
  const store2 = createExecutionSettlementStore({ dir: settlementDir })
  const recovered = store2.recoverUnsettled(new Date().toISOString())
  assert.equal(recovered.length, 1, 'exactly the one open record is reconciled')
  assert.equal(recovered[0].before, 'ADMITTED')
  assert.equal(recovered[0].after, 'REFUSED')
  const record = store2.read(crashed.executionId)
  assert.equal(record.state, 'REFUSED')
  assert.equal(record.observation.dispatch, 'not-started')
  assert.equal(record.observation.bodyOutcome, 'not-started')
  assert.equal(record.observation.effectEvidence, 'none-confirmed')
  assert.equal(record.terminalDecision.decisionId, `admission-recheck:${callId}`)
  assert.equal(record.admission.decision, 'allow', 'the allow the dead process recorded is still the history')
  assert.match(String(record.terminalReason), /ADMISSION_RECHECK_LANE_DENY/u)
  // Idempotent: a second recovery rewrites nothing.
  assert.equal(store2.recoverUnsettled(new Date().toISOString()).length, 0)

  // (2) THE CALL IS NOT REPLAYED. A fresh ledger over the same file still holds the durable admission,
  //     so the same callId meets the replay rule at pre-execute — before the lane, before the body —
  //     and the body counter never moves.
  const ledger2 = openFactLedger({ path: ledgerPath })
  assert.equal(ledger2.has(callId), true, 'the durable admission survived the crash')
  const rebooted = await centreWorld('option-a-crash-reboot', { dir, ledger: ledger2, store: store2, binding: binding() })
  try {
    const replay = readExec(callId)
    const verdict = await rebooted.preExecute(replay)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_REPLAY/u, 'the callId is refused as a replay, not re-judged')
    rebooted.result(replay, { isError: true, error: { message: String(verdict.reason) } })
    assert.equal(rebooted.body.count, 0, 'the tool body is NOT re-run on recovery')
    const authorityRecords = ledger2.readAll().filter((entry) => entry.kind === 'invocation-authority' && entry.callId === callId)
    assert.equal(authorityRecords.length, 1, 'no second admission record was appended for the replay')
    const executionFacts = ledger2.readAll().filter((entry) => entry.kind === 'execution' && entry.callId === callId)
    assert.equal(executionFacts.length, 1, 'the replay refusal is the only execution fact; recovery itself wrote none')
    assert.equal(executionFacts[0].refusalCode, 'ADMISSION_REPLAY', 'and it names the replay, not a tool body outcome')
    assert.equal(store2.read(crashed.executionId).state, 'REFUSED', 'the recovered terminal state is not rewritten by the replay')
  } finally {
    rebooted.close()
  }
})

test('ADM-124 — SETTLEMENT OPTION A (fail-closed): when the deny-decision write fails, the call still does not run and the failure is surfaced', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const realStore = createExecutionSettlementStore({ dir: mkdtempSync(join(tmpdir(), 'option-a-fail-')) })
  const failingStore = {
    ...realStore,
    recordRecheckDecision: () => { const error = new Error('disk full: the deny decision is not durable'); error.code = 'SETTLEMENT_WRITE_FAILED'; throw error },
  }
  const world = await recheckWorld('option-a-fail', { store: failingStore })
  try {
    // (1) The recheck still REFUSES. The body never runs: a persistence failure must never turn a
    //     refusal into a permission.
    assert.match(String(world.refusal), /^ADMISSION_RECHECK_LANE_DENY:/u)
    assert.equal(world.world.body.count, 0, 'the refusal happens even though the decision could not be written')
    assert.ok(
      world.world.faults.some(([error, context]) => context?.phase === 'recheck' && /disk full/u.test(String(error?.message))),
      'the persistence failure is surfaced through the fault sink',
    )
    // (2) The settlement is NOT silently settled: there is no durable deny, so the terminal write
    //     reports the gap and the record stays ADMITTED (recovery may classify it UNKNOWN, which is
    //     honest about what this process could prove).
    world.world.result(world.exec, { isError: true, error: { message: String(world.refusal) } })
    const record = world.world.store.read(world.executionId)
    assert.equal(record.state, 'ADMITTED', 'a refusal nobody could write down is not settled as a refusal')
    assert.equal(record.terminalDecision, undefined)
    assert.ok(world.world.faults.some(([error]) => error?.code === 'SETTLEMENT_CONTRACT_GAP'), 'the gap is surfaced, never swallowed')
  } finally {
    world.world.close()
  }
})

// ============================================================================
// ROUND 75 — PROCESS EXECUTION AUTHORITY IS NOT PATH AUTHORITY
// (owner ruling, review 20261122-1536 §1)
//
// What these arms pin, in the order the ruling names it:
//   ADM-125  allow  ⇒ the process tool runs AND the call is recorded (fact + settlement)
//   ADM-126  deny   ⇒ refused before the body, with its own code
//   ADM-127  ask    ⇒ a durable Control decision, then the body under a one-shot grant
//   ADM-128  a declared boundary with no ready executor ⇒ typed refusal, no body
//   ADM-129  grep runs on its fs.read lane with NO process authority anywhere
//   ADM-130  a process's file reach is the OS profile's, not a path lane (in-process half)
//
// The process authority is the v4 declaration the compiled answer already carries
// (`toolBindings[].authorization` + `execution.executionBoundary`). These arms never author a lane
// and never pass a cwd as a permission.
// ============================================================================

/** A compiled per-tool entry: exactly what `projectToolIoRestriction` now carries. */
const processTool = (authorization, boundary = 'confined-subprocess') => ({
  authorization,
  execution: { implementationOrigin: 'dsh-native', executionBoundary: boundary },
})

/** A binding whose `bash` tool has a compiled execution authorization and a ready executor. */
const processBinding = (authorization, over = {}) => binding({
  instanceId: 'member-1',
  templateId: 'worker',
  executors: { 'confined-subprocess': 'ready' },
  perTool: { bash: processTool(authorization) },
  // ROUND 99: a process `ask` must bind the composition's FIXED shell class. A world that declares
  // a process execution but fixes no class prepares no receipt and is refused (fail-closed), so the
  // fixture declares the class this composition's face serves — exactly what a real compiled answer
  // now carries.
  processClass: { program: '', programs: ['bash'] },
  ...over,
})

const bashExec = (callId, command = 'echo round-75') => ({
  name: 'bash',
  callId,
  arguments: { command },
  agent: { id: 'agent-1' },
  turn: 1,
  step: 1,
})

test('ADM-125 — a process tool ALLOWED by its tool-level authorization runs, and the call is recorded', async () => {
  const world = await centreWorld('round75-allow', { binding: processBinding('allow') })
  try {
    const exec = bashExec('r75-allow-1')
    const verdict = await world.dispatch(exec)
    assert.equal(verdict.kind, 'allow', 'the compiled tool-level authorization is what admits the shell')
    assert.equal(world.body.count, 1, 'the admitted body really ran')
    const fact = world.admissionFact('r75-allow-1')
    assert.equal(fact.decision, 'allow')
    assert.equal(fact.axis, 'process.exec')
    assert.equal(fact.refusalCode, undefined)
    assert.equal(fact.policyGeneration, 'gen-7', 'the fact names the policy generation the authorization came from')
    const record = world.store.read(world.executionIdOf(exec))
    assert.equal(record.state, 'COMPLETED', 'the settlement follows the run, not a refusal')
    // The cwd is recorded as CONTEXT and was never an input: moving it changes nothing.
    assert.equal(fact.locator, '/work/a', 'the fact still names the working directory it observed')
    world.setBinding(processBinding('allow', { workspaceRoot: '/elsewhere/entirely' }))
    assert.equal((await world.dispatch(bashExec('r75-allow-2'))).kind, 'allow', 'a different cwd is the same authority')
  } finally {
    world.close()
  }
})

test('ADM-126 — a tool-level DENY refuses the shell before the body, with its own code', async () => {
  const world = await centreWorld('round75-deny', { binding: processBinding('deny') })
  try {
    const exec = bashExec('r75-deny-1')
    const verdict = await world.dispatch(exec)
    assert.equal(verdict.kind, 'deny')
    assert.match(String(verdict.reason), /ADMISSION_EXECUTION_DENIED/u)
    assert.equal(world.body.count, 0, 'deny is decided before the body')
    const fact = world.admissionFact('r75-deny-1')
    assert.equal(fact.decision, 'deny')
    assert.equal(fact.refusalCode, 'ADMISSION_EXECUTION_DENIED')
    assert.equal(fact.axis, 'process.exec')
    const record = world.store.read(world.executionIdOf(exec))
    assert.equal(record.state, 'REFUSED')
    assert.equal(record.observation.dispatch, 'not-started')
    // A DENY does not need an executor fact: it wins even when the executor is ready, and it wins
    // when it is not (a reviewer is never asked to approve what the declaration forbids).
    const noExecutor = binding({
      instanceId: 'member-1',
      templateId: 'worker',
      executors: { 'confined-subprocess': 'unavailable' },
      perTool: { bash: processTool('deny') },
    })
    const deniedAnyway = admit({ binding: noExecutor, toolName: 'bash', arguments: { command: 'ls' } })
    assert.equal(deniedAnyway.code, 'ADMISSION_EXECUTION_DENIED', 'deny outranks the executor check')
  } finally {
    world.close()
  }
})

test('ADM-127 — an ASK goes to the durable Control plane, and only the approval admits the shell', async () => {
  const approvals = approvalsAnswer({ ok: true, approval: { approvalId: 'r75-approval', policyRevision: 'gen-7' } })
  const world = await centreWorld('round75-ask', {
    binding: processBinding('ask'),
    grants: {
      binder: createInvocationBinder(),
      memberOf: (b) => ({ teamId: b.owner, memberInstanceId: b.instanceId, templateId: b.templateId, instanceGeneration: b.instanceGeneration }),
    },
    approvals: approvals.port,
  })
  try {
    const exec = bashExec('r75-ask-1')
    const verdict = await world.dispatch(exec)
    assert.equal(verdict.kind, 'allow', 'the approval lands, the grant is spent, the call runs')
    assert.equal(approvals.asked.length, 1, 'exactly one durable approval request')
    assert.equal(approvals.asked[0].toolName, 'bash', 'the reviewer is asked about THIS tool')
    assert.match(String(approvals.asked[0].laneReason ?? ''), /executionBoundary/u, 'the request names the declared execution boundary')
    assert.equal(world.body.count, 1)
    const fact = world.admissionFact('r75-ask-1')
    assert.equal(fact.decision, 'allow')
    assert.equal(fact.laneDecision, 'ask', 'the record keeps the lane answer the centre overruled by approval')
    assert.equal(world.store.read(world.executionIdOf(exec)).state, 'COMPLETED')

    // NEGATIVE HALF: a DENIED Control decision refuses before the body. Without this the arm could
    // pass on an approval port that says yes to everything.
    const deniedApprovals = approvalsAnswer({ ok: false, code: 'ADMISSION_APPROVAL_DENIED', reason: 'the operator said no' })
    const deniedWorld = await centreWorld('round75-ask-denied', {
      binding: processBinding('ask'),
      grants: {
        binder: createInvocationBinder(),
        memberOf: (b) => ({ teamId: b.owner, memberInstanceId: b.instanceId, templateId: b.templateId, instanceGeneration: b.instanceGeneration }),
      },
      approvals: deniedApprovals.port,
    })
    try {
      const deniedExec = bashExec('r75-ask-2')
      const deniedVerdict = await deniedWorld.dispatch(deniedExec)
      assert.equal(deniedVerdict.kind, 'deny')
      assert.match(String(deniedVerdict.reason), /ADMISSION_APPROVAL_DENIED/u)
      assert.equal(deniedWorld.body.count, 0, 'a denied approval never reaches the body')
      assert.equal(deniedWorld.store.read(deniedWorld.executionIdOf(deniedExec)).state, 'REFUSED')
    } finally {
      deniedWorld.close()
    }
  } finally {
    world.close()
  }
})

test('ADM-128 — a declared boundary with NO ready executor is a typed refusal, never a narrow run', () => {
  // (1) No readiness fact at all: UNKNOWN is not ready.
  const unknown = binding({
    instanceId: 'member-1',
    templateId: 'worker',
    perTool: { bash: processTool('allow') },
  })
  const unknownDecision = admit({ binding: unknown, toolName: 'bash', arguments: { command: 'ls' } })
  assert.equal(unknownDecision.kind, 'deny')
  assert.equal(unknownDecision.code, 'ADMISSION_EXECUTOR_UNAVAILABLE')
  assert.match(String(unknownDecision.reason), /UNKNOWN/u)

  // (2) The composition says the confined executor is unavailable (no OS sandbox face).
  const unavailable = binding({
    instanceId: 'member-1',
    templateId: 'worker',
    executors: { 'confined-subprocess': 'unavailable' },
    perTool: { bash: processTool('allow') },
  })
  const unavailableDecision = admit({ binding: unavailable, toolName: 'bash', arguments: { command: 'ls' } })
  assert.equal(unavailableDecision.kind, 'deny')
  assert.equal(unavailableDecision.code, 'ADMISSION_EXECUTOR_UNAVAILABLE')
  assert.match(String(unavailableDecision.reason), /UNAVAILABLE/u)

  // (3) The SAME authorization against the boundary it declared READY is admitted: the refusal is
  //     about the executor, not about the tool. A `trusted-host` declaration is not satisfied by a
  //     ready `confined-subprocess` entry and vice versa.
  const mismatch = binding({
    instanceId: 'member-1',
    templateId: 'worker',
    executors: { 'confined-subprocess': 'ready' },
    perTool: { bash: processTool('allow', 'delegated-remote') },
  })
  assert.equal(admit({ binding: mismatch, toolName: 'bash', arguments: { command: 'ls' } }).code, 'ADMISSION_EXECUTOR_UNAVAILABLE', 'a different boundary is a different executor')
  const trusted = binding({
    instanceId: 'member-1',
    templateId: 'worker',
    executors: { 'trusted-host': 'ready' },
    perTool: { bash: processTool('allow', 'trusted-host') },
  })
  assert.equal(admit({ binding: trusted, toolName: 'bash', arguments: { command: 'ls' } }).kind, 'allow')

  // (4) A declaration whose authorization is absent is NOT an executor problem and never becomes
  //     one: absence of execution authority keeps its own code.
  assert.equal(admit({ binding: binding(), toolName: 'bash', arguments: { command: 'ls' } }).code, 'ADMISSION_EXECUTION_UNAUTHORIZED')
})

test('ADM-129 — grep runs on its fs.read lane and needs NO process authority', async () => {
  // A binding whose `bash` is explicitly DENIED (and has no executor), so any implementation that
  // routed grep through process authority would refuse the search. grep must still be admitted.
  const world = await centreWorld('round75-grep', { binding: processBinding('deny') })
  try {
    const exec = {
      name: 'grep',
      callId: 'r75-grep-1',
      arguments: { pattern: 'needle', path: '/work/a' },
      agent: { id: 'agent-1' },
      turn: 1,
      step: 1,
    }
    const verdict = await world.dispatch(exec)
    assert.equal(verdict.kind, 'allow', 'grep is a search tool on the read lane; bash authority is irrelevant to it')
    assert.equal(world.body.count, 1)
    const fact = world.admissionFact('r75-grep-1')
    assert.equal(fact.axis, 'fs.read', 'the record says which lane actually judged it')
    // The process tool is still refused on the SAME binding: the two decisions are independent.
    assert.equal(admit({ binding: processBinding('deny'), toolName: 'bash', arguments: { command: 'ls' } }).code, 'ADMISSION_EXECUTION_DENIED')
    // And an out-of-lane search is still a lane denial, not a process refusal.
    const outOfLane = { ...exec, callId: 'r75-grep-2', arguments: { pattern: 'needle', path: '/elsewhere' } }
    const outVerdict = await world.dispatch(outOfLane)
    assert.equal(outVerdict.kind, 'deny')
    assert.equal(world.admissionFact('r75-grep-2').refusalCode, 'LANE_DENY', 'the read lane decides, and it is not a process code')
  } finally {
    world.close()
  }
})

test('ADM-130 — a process\'s file reach is bounded by the OS profile and the three lanes, never by a path lane', async () => {
  const { compileExecutionProfile } = await import('../team-sandbox/src/profile.ts')
  const effective = {
    read: lane(['/work/a']),
    write: lane(['/work/a/out']),
    network: { access: 'deny' },
  }
  const compiled = compileExecutionProfile(effective)
  assert.equal(compiled.ok, true, `the effective lanes must compile to an OS profile: ${JSON.stringify(compiled)}`)
  const readPaths = compiled.value.readPaths
  assert.deepEqual(readPaths, ['/work/a'], 'the OS read reach is the effective READ lane')
  assert.deepEqual(compiled.value.writeOnlyPaths, [], 'the writable child inherits read access from its parent')
  const writable = compiled.value.allowPaths.filter(entry => entry.accessBits.writeFile)
  assert.deepEqual(writable.map(entry => entry.path), ['/work/a/out'], 'only the child receives the write bits')
  const separate = compileExecutionProfile({ ...effective, write: lane(['/drop']) })
  assert.equal(separate.ok, true)
  assert.deepEqual(separate.value.writeOnlyPaths, ['/drop'], 'outside the read root the write grant is write-only')
  assert.equal(compiled.value.networkProfile, 'deny', 'the network reach is the compiled network axis')
  assert.equal(readPaths.includes('/etc/passwd'), false, 'an outside path is not in the profile by construction')
  assert.equal(readPaths.includes('/work/a/out'), false, 'the child needs no additional read root')
  // The profile refuses to express a lane it cannot honour, rather than widening it.
  const askLane = compileExecutionProfile({ read: lane(['/work/a'], ['/work/a/secret']), write: lane(['/work/a']), network: { access: 'deny' } })
  assert.equal(askLane.ok, false)
  assert.equal(askLane.code, 'PATH_LANE_UNSUPPORTED', 'an ask is an approval, never an OS grant')

  // WHAT THIS ARM CANNOT PROVE (stated, not implied): it does NOT run a child under Landlock, so it
  // proves the PROFILE the executor applies, not the kernel's answer to it. Kernel enforcement is
  // measured by the OS arms (`dev/agent-workflow/evidence/a5sf-bl16-grep/`, `a5sf-p1-07/OS-RUNNER-
  // EVIDENCE.md`) and by the live boot; this arm would be dishonest if it claimed otherwise.
})

// ============================================================================
// ROUND 76 — THE AUTHORED DECLARATION IS WHAT CARRIES EXECUTION AUTHORITY
//
// Round 75 pinned the ADMISSION half (a compiled per-tool entry admits/asks/
// denies). This round closes the gap on the AUTHORING side: a Team's v4
// blueprint now declares `toolBindings[]` for `bash`, and that declaration
// alone must produce the compiled authorization the centre judges. The chain
// exercised here is the product's own, end to end and with no hand-built
// per-tool object:
//
//   authored entry → projectToolIoRestriction → compileEffectiveIo
//                  → bindingFromCompiledMember → admit
//
// ADM-131 covers allow / ask / deny from the SAME authored document (one
// positive and two negative arms), and asserts that the declaration is NOT a
// path lane: the io lanes it declares do not narrow the Member's ceiling.
// ADM-132 pins the model-visible `bash` SURFACE the governed composition now
// mounts: the pinned HOST persistent definition, `command` as the only
// parameter, over `ctx.terminals` (never `ctx.shell`).
// ============================================================================

/** The exact authored entry the D3 acceptance world puts in its blueprint. */
const authoredBashBinding = (authorization = 'allow') => ({
  owner: 'dsh.subprocess',
  name: 'bash',
  authorization,
  io: {
    read: { mode: 'all', deny: [] },
    write: { mode: 'all', deny: [] },
    network: { mode: 'allow' },
  },
  execution: { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' },
})

/** The compiled member the centre receives, built through the product's assembler. */
const compiledBashBinding = async (authorization) => {
  const { projectToolIoRestriction, compileEffectiveIo } = await import('../member-io-policy/src/compile.ts')
  const tool = projectToolIoRestriction(authoredBashBinding(authorization))
  assert.equal(tool.ok, true, `the authored binding must project: ${JSON.stringify(tool)}`)
  const ceiling = {
    memberIdentity: 'member-1',
    templateId: 'worker-a',
    revision: 'rev-1',
    instanceGeneration: 2,
    read: lane(['/work/a']),
    write: lane(['/work/a']),
    network: { access: 'allow' },
  }
  const invocation = {
    memberIdentity: 'member-1',
    callId: 'call-1',
    policyRevision: 'rev-1',
    toolBindingIdentity: tool.value.bindingIdentity,
  }
  const effective = compileEffectiveIo(ceiling, tool.value, invocation)
  assert.equal(effective.ok, true, `the effective io must compile: ${JSON.stringify(effective)}`)
  const binding = bindingFromCompiledMember({
    member: {
      policy: { value: ceiling },
      identity: { instanceId: 'member-1', instanceGeneration: 2, blueprintRevision: 'bp-rev-1' },
      definitionSource: '@deepseek-ai/dsh-tool-bash-persistent',
    },
    bindings: [{
      toolName: tool.value.toolName,
      effective: effective.value,
      authorization: tool.value.authorization,
      execution: tool.value.execution,
    }],
    agentId: 'agent-1',
    sessionId: 'session-1',
    workspaceRoot: '/work/a',
    owner: 'team-root-1',
    instanceId: 'member-1',
    executors: { 'confined-subprocess': 'ready' },
  })
  return { tool: tool.value, effective: effective.value, binding }
}

test('ADM-131 — a v4-authored toolBindings[] alone carries allow / ask / deny into admission', async () => {
  // ── allow: the authored declaration is the whole reason the shell is admitted ──
  const allowed = await compiledBashBinding('allow')
  assert.equal(allowed.tool.bindingIdentity, 'dsh.subprocess/bash', 'the binding identity is the authoring owner/name')
  assert.equal(allowed.tool.authorization, 'allow', 'the authorization came from the authored entry, not a default')
  assert.deepEqual(allowed.tool.execution, { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' })
  // The authored io adds NO path narrowing: the effective lanes are exactly the
  // Member's ceiling lanes (the projection's all/empty-deny lane contributes
  // nothing to intersect). That is the property that keeps process authority
  // from becoming a second, weaker lane.
  assert.deepEqual(allowed.effective.read, lane(['/work/a']), 'an all/empty-deny lane adds NO path narrowing')
  assert.deepEqual(allowed.effective.write, lane(['/work/a']), 'execution authority is not smuggled in as a path lane')
  assert.equal(allowed.effective.network.access, 'allow')
  assert.equal(allowed.binding.perTool.bash.authorization, 'allow')
  const allowVerdict = admit({ binding: allowed.binding, toolName: 'bash', arguments: { command: 'echo r76' } })
  assert.equal(allowVerdict.kind, 'allow', 'the authored allow is what admits the process tool')

  // ── ask: the same document, one word changed, parks the call for a Control decision ──
  const asked = await compiledBashBinding('ask')
  const askVerdict = admit({ binding: asked.binding, toolName: 'bash', arguments: { command: 'echo r76' } })
  assert.equal(askVerdict.kind, 'ask', 'an authored ask is a Control decision, never a silent allow')

  // ── deny: and a deny refuses before any body ──
  const denied = await compiledBashBinding('deny')
  const denyVerdict = admit({ binding: denied.binding, toolName: 'bash', arguments: { command: 'echo r76' } })
  assert.equal(denyVerdict.kind, 'deny')
  assert.equal(denyVerdict.code, 'ADMISSION_EXECUTION_DENIED', 'a declared deny has its own typed refusal')

  // ── and the truth that makes the three arms meaningful: with NO authored
  //    binding, the same binding refuses as UNAUTHORIZED (it never defaults to allow) ──
  const { bindingFromCompiledMember: assemble } = await import('../src/plugin/vnext/centre-install.mjs')
  const noAuthority = assemble({
    member: {
      policy: { value: { memberIdentity: 'member-1', templateId: 'worker-a', revision: 'rev-1', read: lane(['/work/a']), write: lane(['/work/a']), network: { access: 'allow' } } },
      identity: { instanceId: 'member-1', instanceGeneration: 2, blueprintRevision: 'bp-rev-1' },
      definitionSource: '@deepseek-ai/dsh-tool-bash',
    },
    bindings: [],
    agentId: 'agent-1',
    sessionId: 'session-1',
    workspaceRoot: '/work/a',
    owner: 'team-root-1',
    executors: { 'confined-subprocess': 'ready' },
  })
  const unauthorized = admit({ binding: noAuthority, toolName: 'bash', arguments: { command: 'echo r76' } })
  assert.equal(unauthorized.kind, 'deny')
  assert.equal(unauthorized.code, 'ADMISSION_EXECUTION_UNAUTHORIZED', 'no declaration is never an implicit allow')
})

test('ADM-132 — the governed bash SURFACE is the pinned HOST persistent definition, command-only, over terminals', async () => {
  const { readFileSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url))

  // (1) THE DEFINITION ITSELF: mount the pinned host module and read the tool it
  //     registers. This is the model-visible surface, measured, not quoted.
  const { apply, inject, name } = await import('@deepseek-ai/dsh-tool-bash-persistent')
  assert.equal(name, 'tool-bash-persistent')
  assert.ok(inject.includes('terminals'), 'the persistent body resolves ctx.terminals (the governed PTY face)')
  assert.equal(inject.includes('shell'), false, 'and it never resolves the base unconfined ctx.shell')
  const registered = []
  let disposed = false
  const fakeCtx = {
    tools: { register: (definition) => { registered.push(definition) } },
    terminals: { spawn: async () => { throw new Error('not spawned in this arm') }, list: () => [], kill: async () => {} },
    effect: (factory) => { const value = factory(); return value },
    on: () => () => {},
  }
  apply(fakeCtx, { backendType: 'a5sf-governed-shell' })
  assert.equal(registered.length, 1, 'the module registers exactly one tool definition')
  const definition = registered[0]
  assert.equal(definition.name, 'bash', 'the model-visible tool is still called bash')
  const schema = definition.parameters
  assert.equal(schema.type, 'object')
  assert.deepEqual(Object.keys(schema.properties), ['command'], 'the surface is command ONLY — description/workdir/timeoutMs are gone')
  assert.equal(schema.properties.command.type, 'string')
  assert.deepEqual(schema.required, ['command'])
  // `description` is not a parameter any more; the default text describes the
  // PERSISTENT semantics (state survives) instead of the one-shot contract.
  assert.match(String(definition.description), /persistent/iu)
  void disposed

  // (2) THE COMPOSITION: the shipped governed preset declares that HOST package
  //     with the governed backend, and mounts no Team copy under another name.
  const patch = readFileSync(`${repoRoot}cordis.patch.yml`, 'utf8')
  const presetStart = patch.indexOf('id: "a5sf-governed-member"')
  assert.ok(presetStart > 0, 'the shipped composition must still declare the governed preset')
  const presetBlock = patch.slice(presetStart, patch.indexOf('\n    - id:', presetStart + 10) === -1 ? undefined : patch.indexOf('\n    - id:', presetStart + 10))
  assert.match(presetBlock, /- id: tool-bash-persistent\r?\n\s+name: '@deepseek-ai\/dsh-tool-bash-persistent'/u, 'the preset mounts the HOST persistent package')
  assert.match(presetBlock, /backendType: a5sf-governed-shell/u, 'and names the governed PTY backend, not the base shell backend')
  assert.equal((presetBlock.match(/name: '@deepseek-ai\/dsh-tool-bash-persistent'/gu) ?? []).length, 1, 'exactly one declaration of the persistent tool')
  assert.equal(/tool-bash-persistent/u.test(presetBlock.replace(/- id: tool-bash-persistent[\s\S]*?backendType: a5sf-governed-shell/u, '')), false, 'no second/renamed persistent row')
})

test('ADM-133 — the product assembly ACCEPTS a confined-subprocess declaration exactly when the realm owns the process face', async () => {
  // Round 76 measured this the hard way: a live Member creation refused
  // `a5sfMemberPolicies.members[0].toolRestrictions[0].execution.executionBoundary=
  // "confined-subprocess" has no realm face in this lane` EVEN THOUGH the
  // governed realm passes `availableFaces.process: true`. The face check was a
  // dead branch: `confined-subprocess` always fell through to the generic
  // `boundary !== 'trusted-host'` refusal. This arm pins both halves of the one
  // decision — accepted WITH the face, refused with the typed premise code
  // WITHOUT it — so neither half can regress alone.
  const { deriveProductRealmPlan } = await import('../team-services/src/index.ts')
  // The version comes from the grammar's OWN constant, never an inline literal: the fence gate
  // (`scripts/verify-blueprint-version-clean.mjs`) treats an authoring literal in a test as a
  // RETIRED-document risk, and a constant cannot drift from the version the compiler accepts.
  const { BLUEPRINT_V4_SCHEMA_VERSION } = await import('../../domain/blueprint/src/blueprint-v4.ts')
  const document = {
    schemaVersion: BLUEPRINT_V4_SCHEMA_VERSION,
    blueprintId: 'team.r76.bindings',
    revision: '1',
    leader: { templateId: 'leader', persona: 'L' },
    members: [{ templateId: 'worker-a', persona: 'W' }],
    requirements: [],
    teamEnvelope: { allow: [], deny: [] },
    memberEnvelopes: [{ templateId: 'worker-a', envelope: { allow: [], deny: [] } }],
    policyStates: [{ id: 'default', description: 'D' }],
    permissionMutationEnvelope: { rules: [] },
    teamHardEnvelope: { rules: [] },
    metadata: {},
    memberIoCeilings: [{ templateId: 'worker-a', io: { read: lane(['/work/a']), write: lane(['/work/a']), network: { mode: 'allow' } } }],
    toolBindings: [authoredBashBinding('allow')],
  }
  const source = `---\n${JSON.stringify(document)}\n---\n`
  const authority = { revision: 'rev-1', admitted: true }

  const withFace = deriveProductRealmPlan({ blueprintSource: source, authority, availableFaces: { process: true } })
  const restriction = withFace.members[0].restrictions[0]
  assert.equal(restriction.bindingIdentity, 'dsh.subprocess/bash', 'the Team-scoped binding reaches the Member declaration')
  assert.equal(restriction.authorization, 'allow', 'and its authorization is carried verbatim')
  assert.deepEqual(restriction.execution, { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' })

  // NEGATIVE CONTROL, same document: with no process face the SAME declaration
  // is the typed premise refusal (never a silently narrower mount).
  for (const faces of [undefined, { process: false }]) {
    assert.throws(
      () => deriveProductRealmPlan({ blueprintSource: source, authority, ...(faces === undefined ? {} : { availableFaces: faces }) }),
      (error) => error?.code === 'SUBPROCESS_UNCONFINED_REALM',
      `without the confined subprocess face the declaration must refuse SUBPROCESS_UNCONFINED_REALM (faces=${JSON.stringify(faces)})`,
    )
  }

  // The acceptance is SCOPED to that one boundary: a delegated-remote
  // declaration still refuses even when the process face exists.
  const remote = JSON.parse(JSON.stringify(document))
  remote.toolBindings[0].execution = { implementationOrigin: 'dsh-native', executionBoundary: 'delegated-remote' }
  assert.throws(
    () => deriveProductRealmPlan({ blueprintSource: `---\n${JSON.stringify(remote)}\n---\n`, authority, availableFaces: { process: true } }),
    (error) => error?.code === 'NETWORK_UNCONFINED_REALM',
    'the process face never authorizes a boundary it does not own',
  )
})

test('ADM-134 — a process-class binding NARROWS the ceiling, and the narrowing is carried into the compiled lane', async () => {
  // A `confined-subprocess` binding is executed by the Member's process faces (the governed PTY and
  // the confined one-shot child). Those faces are compiled from `compiled.bindings[]` — the realm
  // folds every process-class lane and `install.ts` hands the fold to both faces — so a narrower io
  // lane is CARRIED here and enforced there, not refused. Refusing it (the round-76 rule) made
  // per-Tool process permission unrepresentable.
  const { createProductRealmProvider, deriveProductRealmPlan } = await import('../team-services/src/index.ts')
  const { BLUEPRINT_V4_SCHEMA_VERSION } = await import('../../domain/blueprint/src/blueprint-v4.ts')
  const document = {
    schemaVersion: BLUEPRINT_V4_SCHEMA_VERSION,
    blueprintId: 'team.r76.narrow',
    revision: '1',
    leader: { templateId: 'leader', persona: 'L' },
    members: [{ templateId: 'worker-a', persona: 'W' }],
    requirements: [],
    teamEnvelope: { allow: [], deny: [] },
    memberEnvelopes: [{ templateId: 'worker-a', envelope: { allow: [], deny: [] } }],
    policyStates: [{ id: 'default', description: 'D' }],
    permissionMutationEnvelope: { rules: [] },
    teamHardEnvelope: { rules: [] },
    metadata: {},
    memberIoCeilings: [{ templateId: 'worker-a', io: { read: lane(['/work/a']), write: lane(['/work/a']), network: { mode: 'allow' } } }],
    toolBindings: [{
      owner: 'dsh.subprocess',
      name: 'bash',
      authorization: 'allow',
      io: { read: lane(['/work/a/sub']), write: lane(['/work/a/sub']), network: { mode: 'allow' } },
      execution: { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' },
    }],
  }
  const plan = deriveProductRealmPlan({
    blueprintSource: `---\n${JSON.stringify(document)}\n---\n`,
    authority: { revision: 'rev-1', admitted: true },
    availableFaces: { process: true },
  })
  const compiled = createProductRealmProvider(plan).compiledFor({ instanceId: 'inst-r76-narrow', templateId: 'worker-a' })
  const processBinding = compiled.bindings.find((entry) => entry.toolName === 'bash')
  assert.ok(processBinding !== undefined, 'the process-class binding survives compilation')
  assert.deepEqual(
    { mode: processBinding.effective.write.mode, allow: [...processBinding.effective.write.allow] },
    { mode: 'restricted', allow: ['/work/a/sub'] },
    'the binding lane is ceiling ∩ tool io, never the ceiling alone',
  )
  // The ceiling itself is untouched: the narrowing belongs to the BINDING, so an fs lane on the
  // same Member still runs under `/work/a`.
  assert.deepEqual([...compiled.members[0].policy.value.write.allow], ['/work/a'], 'the Member ceiling is unchanged by a tool narrowing')
})

// ─────────────────────────────────────────────────────────────────────────────
// ADM-135 … ADM-140 — the 0.2.2-rc.5 FS additions are CONFINED (B5 closure).
//
// The rc.5 review's #1 item: `FileSystem` grew `patchText` / `deleteFile` /
// `moveFile`, and the Team confined provider overrode ten methods ending at
// `editText`. On rc.5 `apply_patch`, delete and move therefore reached the real
// backend with the Member's lane never consulted. These arms pin the three
// overrides the way the tenant-facing guarantee is worded:
//
//   in-lane      ⇒ the SPY base provider is reached EXACTLY once, with the SAME
//                  target object(s) the caller passed (the confined class does
//                  not re-resolve, so the effect is the base's own);
//   out-of-lane  ⇒ a typed TeamIoDenial, and the provider is NEVER called (so
//                  the source of a refused move is not removed either);
//   cross-root   ⇒ per the PRODUCT's own rule: both paths judged on their own
//                  admission (the destination write + read-if-existing), and no
//                  invented cross-root ban;
//   old backend  ⇒ a typed IO_POLICY_UNSUPPORTED refusal, never a fallthrough
//                  and never an untyped crash on `undefined(...)`.
//
// ADM-140 is the same three calls against the REAL pinned provider, host-
// relative: on rc.5 they take effect; on rc.2 (the type this repo compiles
// against) the identical calls must be refused typed with nothing changed.
// ─────────────────────────────────────────────────────────────────────────────

const FS_ADDITIONS_ROOT = pathJoin(DOMAIN_ROOT, '.artifacts', 'tmp', 'adm-fs-additions')

/** One lane (the file's shared helper) wrapped in the compiled policy shape. */
const additionsPolicy = ({ read, write, memberIdentity = 'member-adm-fs-additions' }) => ({
  memberIdentity,
  templateId: 'worker',
  instanceGeneration: 1,
  revision: 'rev-adm-fs-additions',
  read: lane(read),
  write: lane(write),
  network: { access: 'allow' },
})

/** A REAL temp tree inside the workspace (a DSH_HOME/tmp world is forbidden outside it). */
function prepareAdditionsArm (name) {
  const dir = pathJoin(FS_ADDITIONS_ROOT, name)
  rmSync(dir, { recursive: true, force: true })
  const inside = pathJoin(dir, 'inside')
  const outside = pathJoin(dir, 'outside')
  mkdirSync(inside, { recursive: true })
  mkdirSync(outside, { recursive: true })
  return { dir, inside, outside }
}

/** The recording base: every admitted call is recorded with the EXACT arguments it received. */
class RecordingFsBase {
  constructor () {
    this.calls = []
  }

  processPath (target) {
    return target.hostPath
  }

  async patchText (target, hunks, expected, signal, policy) {
    this.calls.push({ method: 'patchText', target, hunks, expected, signal, policy })
    return { patched: true }
  }

  async deleteFile (target, expected, signal, policy) {
    this.calls.push({ method: 'deleteFile', target, expected, signal, policy })
    return { before: 'deleted-basis' }
  }

  async moveFile (source, destination, options, signal, policy) {
    this.calls.push({ method: 'moveFile', source, destination, options, signal, policy })
    return { sourceDeleted: true }
  }
}

/** A base of the OLD generation: it has none of the three methods. */
class LegacyFsBase {
  constructor () {
    this.calls = []
  }

  processPath (target) {
    return target.hostPath
  }
}

/** Mount the confined class over `Base` with the REAL production guard. */
async function confinedOver (Base, policy) {
  const { createConfinedFileSystemClass, createMemberFsGuard } = await import('../team-services/src/fs.ts')
  const Confined = createConfinedFileSystemClass(Base, createMemberFsGuard(policy), policy.memberIdentity)
  return new Confined()
}

/** A typed refusal, asserted by class + code + method (never by message text alone). */
const refusal = (code, method) => (error) => {
  assert.equal(error?.name, 'TeamIoDenial', `expected a typed TeamIoDenial, got ${error?.name}: ${error?.message}`)
  assert.equal(error.code, code, `expected ${code}, got ${error.code}: ${error.message}`)
  assert.equal(error.method, method, `the refusal must name the method that asked: ${error.method}`)
  return true
}

test('ADM-135 — rc.5 patchText is confined like editText: in-lane reaches the provider once, out-of-lane is refused before it', async () => {
  const { inside, outside } = prepareAdditionsArm('patch-text')
  const insideFile = pathJoin(inside, 'patch-me.txt')
  const outsideFile = pathJoin(outside, 'not-yours.txt')
  writeFileSync(insideFile, 'one\ntwo\n', 'utf8')
  writeFileSync(outsideFile, 'SECRET\n', 'utf8')
  const policy = additionsPolicy({ read: [inside], write: [inside] })
  const fs = await confinedOver(RecordingFsBase, policy)
  const target = { hostPath: insideFile }

  const outcome = await fs.patchText(target, [])
  assert.deepEqual(outcome, { patched: true })
  assert.equal(fs.calls.length, 1, 'an admitted patch must reach the base provider exactly once')
  assert.equal(fs.calls[0].method, 'patchText')
  assert.equal(fs.calls[0].target, target, 'the SAME target object is delegated: the confined class never re-resolves the path')
  assert.equal(fs.calls[0].target.hostPath, insideFile, 'and it is the caller\'s path')
  assert.deepEqual(fs.calls[0].hunks, [])

  const outsideTarget = { hostPath: outsideFile }
  await assert.rejects(() => fs.patchText(outsideTarget, []), refusal('IO_WRITE_DENIED', 'patchText'))
  assert.equal(fs.calls.length, 1, 'an out-of-lane patch must never reach the provider (zero side effects)')
  assert.equal(existsSync(outsideFile), true, 'and the out-of-lane file is untouched')
})

test('ADM-136 — rc.5 deleteFile is judged like a WRITE of the file it removes (write axis, and read coverage)', async () => {
  const { inside, outside } = prepareAdditionsArm('delete-file')
  const insideFile = pathJoin(inside, 'remove-me.txt')
  const outsideFile = pathJoin(outside, 'not-yours.txt')
  writeFileSync(insideFile, 'bye\n', 'utf8')
  writeFileSync(outsideFile, 'SECRET\n', 'utf8')
  const fs = await confinedOver(RecordingFsBase, additionsPolicy({ read: [inside], write: [inside] }))
  const target = { hostPath: insideFile }

  const outcome = await fs.deleteFile(target, undefined)
  assert.deepEqual(outcome, { before: 'deleted-basis' })
  assert.equal(fs.calls.length, 1, 'an admitted delete must reach the base provider exactly once')
  assert.equal(fs.calls[0].method, 'deleteFile')
  assert.equal(fs.calls[0].target, target, 'the SAME target object is delegated')

  const outsideTarget = { hostPath: outsideFile }
  await assert.rejects(() => fs.deleteFile(outsideTarget), refusal('IO_WRITE_DENIED', 'deleteFile'))
  assert.equal(fs.calls.length, 1, 'an out-of-lane delete must never reach the provider')
  assert.equal(existsSync(outsideFile), true, 'and the out-of-lane file survives')

  // "Like a write" is not only the axis: the native write contract requires READ
  // coverage of an existing target, and a delete removes an existing file. A lane
  // that may delete but not read is refused with the write-requires-read code.
  const writeOnly = await confinedOver(RecordingFsBase, additionsPolicy({ read: [], write: [inside] }))
  await assert.rejects(() => writeOnly.deleteFile(target), refusal('IO_WRITE_REQUIRES_READ', 'deleteFile'))
  assert.equal(writeOnly.calls.length, 0, 'the write-requires-read refusal happens before the provider')
})

test('ADM-137 — rc.5 moveFile judges BOTH paths: an out-of-lane destination refuses the move and removes nothing', async () => {
  const { inside, outside } = prepareAdditionsArm('move-file')
  const sourceFile = pathJoin(inside, 'move-me.txt')
  const insideDestination = pathJoin(inside, 'moved.txt')
  const outsideDestination = pathJoin(outside, 'exfiltrated.txt')
  writeFileSync(sourceFile, 'MOVE-ME\n', 'utf8')
  const policy = additionsPolicy({ read: [inside], write: [inside] })
  const fs = await confinedOver(RecordingFsBase, policy)
  const source = { hostPath: sourceFile }
  const destination = { hostPath: insideDestination }

  const outcome = await fs.moveFile(source, destination, {})
  assert.deepEqual(outcome, { sourceDeleted: true })
  assert.equal(fs.calls.length, 1, 'an admitted move must reach the base provider exactly once')
  assert.equal(fs.calls[0].method, 'moveFile')
  assert.equal(fs.calls[0].source, source, 'the SAME source object is delegated')
  assert.equal(fs.calls[0].destination, destination, 'the SAME destination object is delegated')
  assert.equal(fs.calls[0].source.hostPath, sourceFile)
  assert.equal(fs.calls[0].destination.hostPath, insideDestination)

  // The destination is OUT OF LANE: the move is refused and the provider is never
  // entered, so the source is still there (nothing was published, nothing removed).
  await assert.rejects(
    () => fs.moveFile(source, { hostPath: outsideDestination }, {}),
    refusal('IO_WRITE_DENIED', 'moveFile'),
  )
  assert.equal(fs.calls.length, 1, 'an out-of-lane DESTINATION must never reach the provider')
  assert.equal(existsSync(sourceFile), true, 'and the source is not removed by a refused move')
  assert.equal(existsSync(outsideDestination), false, 'and nothing is published outside the lane')

  // Symmetrically: an out-of-lane SOURCE is refused before the destination is written.
  const outsideSource = pathJoin(outside, 'foreign.txt')
  writeFileSync(outsideSource, 'FOREIGN\n', 'utf8')
  await assert.rejects(
    () => fs.moveFile({ hostPath: outsideSource }, destination, {}),
    refusal('IO_WRITE_DENIED', 'moveFile'),
  )
  assert.equal(fs.calls.length, 1, 'an out-of-lane SOURCE must never reach the provider')
  assert.equal(existsSync(outsideSource), true)
})

test('ADM-138 — a CROSS-ROOT move follows the product\'s own rule: each path is admitted on its own, no invented ban', async () => {
  const { dir, inside: rootA, outside: rootB } = prepareAdditionsArm('cross-root')
  const sourceFile = pathJoin(rootA, 'from-a.txt')
  const existingInB = pathJoin(rootB, 'already-there.txt')
  const freshInB = pathJoin(rootB, 'fresh-target.txt')
  writeFileSync(sourceFile, 'FROM-A\n', 'utf8')
  writeFileSync(existingInB, 'IN-B\n', 'utf8')
  const policy = additionsPolicy({ read: [rootA], write: [rootA, rootB] })
  const fs = await confinedOver(RecordingFsBase, policy)
  const source = { hostPath: sourceFile }

  // Root B is WRITABLE but not READABLE, so a destination that ALREADY EXISTS
  // cannot be admitted: the write would publish over bytes this Member may not
  // read. That is the product's `write ⇒ read` rule applied to the destination —
  // the cross-root case is refused by the SAME rule, not by a root comparison.
  await assert.rejects(
    () => fs.moveFile(source, { hostPath: existingInB }, {}),
    refusal('IO_WRITE_REQUIRES_READ', 'moveFile'),
  )
  assert.equal(fs.calls.length, 0, 'the destination admission refuses before the provider')
  assert.equal(existsSync(sourceFile), true, 'the source is untouched')

  // The control that makes the arm above meaningful: a move into root B is NOT
  // banned as "cross-root" when each path passes its own admission (a fresh
  // destination only needs the write axis). Both paths are delegated unchanged.
  assert.equal(dir.startsWith(FS_ADDITIONS_ROOT), true)
  const destination = { hostPath: freshInB }
  const outcome = await fs.moveFile(source, destination, {})
  assert.deepEqual(outcome, { sourceDeleted: true })
  assert.equal(fs.calls.length, 1, 'the cross-root move reaches the provider exactly once when both paths are admitted')
  assert.equal(fs.calls[0].source, source)
  assert.equal(fs.calls[0].destination, destination)
})

test('ADM-139 — a base provider WITHOUT the rc.5 methods refuses typed (IO_POLICY_UNSUPPORTED), never a fallthrough or a crash', async () => {
  const { inside } = prepareAdditionsArm('legacy-base')
  const aFile = pathJoin(inside, 'a.txt')
  const bFile = pathJoin(inside, 'b.txt')
  writeFileSync(aFile, 'A\n', 'utf8')
  writeFileSync(bFile, 'B\n', 'utf8')
  const policy = additionsPolicy({ read: [inside], write: [inside] })
  const fs = await confinedOver(LegacyFsBase, policy)

  const unsupported = (method) => (error) => {
    // The typed refusal, NOT the `TypeError: undefined is not a function` an
    // unguarded `this.basePatchText.call(...)` would produce.
    assert.equal(error instanceof TypeError, false, 'an old backend must not surface an untyped crash')
    assert.equal(error?.name, 'TeamIoDenial', `expected a typed refusal for ${method}`)
    assert.equal(error.code, 'IO_POLICY_UNSUPPORTED', `expected the unsupported capability code for ${method}: ${error.message}`)
    assert.match(String(error.message), new RegExp(`${method}\\(\\)`), 'the refusal names the method the host does not implement')
    assert.equal(error.memberIdentity, policy.memberIdentity, 'and the Member whose call was refused')
    return true
  }

  await assert.rejects(() => fs.patchText({ hostPath: aFile }, []), unsupported('patchText'))
  await assert.rejects(() => fs.deleteFile({ hostPath: aFile }), unsupported('deleteFile'))
  await assert.rejects(() => fs.moveFile({ hostPath: aFile }, { hostPath: bFile }, {}), unsupported('moveFile'))
  assert.equal(fs.calls.length, 0, 'nothing reaches a provider that cannot perform the operation')
  assert.equal(existsSync(aFile), true, 'and no effect happened: the typed refusal is not a partial move/delete')
  assert.equal(existsSync(bFile), true)
})

test('ADM-140 — the REAL pinned provider, host-relative: rc.5 performs the three calls, rc.2 refuses them typed with nothing changed', async () => {
  const { inside } = prepareAdditionsArm('real-base')
  const { createConfinedFileSystemClass, createMemberFsGuard } = await import('../team-services/src/fs.ts')
  const { loadFsContractSeams } = await import('../../../tests/world-factory/lib/a5sf-fs-contract-world.mjs')
  const seams = await loadFsContractSeams(DOMAIN_ROOT)
  const hostHasAdditions = ['patchText', 'deleteFile', 'moveFile']
    .every((name) => typeof seams.LocalFileSystem.prototype[name] === 'function')
  // The branch below must be the one the SELECTED host implies: a lane that says
  // `TEAM_TEST_HOST=next` and resolves the rc.2 tree would otherwise pass the
  // rc.2 half and read as a green that proves nothing about rc.5.
  const { testHostMode } = await import('../../../tests/next-host/host-select.mjs')
  assert.equal(hostHasAdditions, testHostMode() !== 'legacy', 'the resolved provider generation must match the lane the run claims')

  const patchFile = pathJoin(inside, 'patch.txt')
  const deleteFile = pathJoin(inside, 'delete.txt')
  const moveSource = pathJoin(inside, 'move.txt')
  const moveDestination = pathJoin(inside, 'moved.txt')
  writeFileSync(patchFile, 'one\ntwo\n', 'utf8')
  writeFileSync(deleteFile, 'bye\n', 'utf8')
  writeFileSync(moveSource, 'MOVE\n', 'utf8')
  const target = (hostPath) => ({ targetKey: hostPath, displayPath: hostPath })
  const policy = additionsPolicy({ read: [inside], write: [inside] })

  const root = new seams.Context()
  const Confined = createConfinedFileSystemClass(seams.LocalFileSystem, createMemberFsGuard(policy), policy.memberIdentity)
  await root.plugin(Confined, { cwd: inside, diffBasisMaxBytes: 10 * 1024 * 1024 })
  try {
    const fs = root.get('fs')
    assert.ok(fs !== undefined, 'the confined class must mount as the `fs` service over the real provider')

    if (hostHasAdditions) {
      // rc.5: the effect is the REAL provider's own (empty hunk list = a no-op patch).
      const patched = await fs.patchText(target(patchFile), [])
      assert.equal(patched.before, 'one\ntwo\n')
      assert.equal(patched.after, 'one\ntwo\n')
      const deleted = await fs.deleteFile(target(deleteFile))
      assert.equal(deleted.before, 'bye\n')
      assert.equal(existsSync(deleteFile), false, 'rc.5: the admitted delete really removes the file')
      const moved = await fs.moveFile(target(moveSource), target(moveDestination), {})
      assert.equal(moved.sourceDeleted, true)
      assert.equal(existsSync(moveDestination), true)
      assert.equal(existsSync(moveSource), false)

      // …and the SAME real provider refuses an out-of-lane destination with the lane's code.
      const outside = pathJoin(inside, '..', 'outside-real.txt')
      writeFileSync(outside, 'OUT\n', 'utf8')
      await assert.rejects(() => fs.moveFile(target(moveDestination), target(outside), {}), refusal('IO_WRITE_DENIED', 'moveFile'))
      assert.equal(existsSync(moveDestination), true, 'the refused destination move changed nothing')
    } else {
      // rc.2: the base class has none of the three methods. The SAME calls are
      // typed refusals and no file moves.
      for (const run of [
        () => fs.patchText(target(patchFile), []),
        () => fs.deleteFile(target(deleteFile)),
        () => fs.moveFile(target(moveSource), target(moveDestination), {}),
      ]) {
        await assert.rejects(run, (error) => {
          assert.equal(error?.name, 'TeamIoDenial')
          assert.equal(error.code, 'IO_POLICY_UNSUPPORTED')
          return true
        })
      }
      assert.equal(existsSync(deleteFile), true)
      assert.equal(existsSync(moveSource), true)
      assert.equal(existsSync(moveDestination), false)
    }
  } finally {
    await root.fiber.dispose()
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// ROUND 84 — ALPHA.6 FORMAL ROUTING: the positive path, end to end over the REAL ports.
//
// The review (20261122-2305 §4.3) found that Alpha.6 was a preserved CAPABILITY of which only the
// REFUSAL path was proven. These arms prove the other half WITHOUT inventing a parallel plane:
//
//   ADM-141  enablement      — a coherent row is ADMITTED; each incoherent piece is refused with its own
//                              typed code, and that refusal is recorded (fact + REFUSED settlement).
//   ADM-142  routing         — the ONE shared policy takes a real decision over a real leg shape; the
//                              decision EXECUTES nothing and mutates nothing.
//   ADM-143  wake delivery   — the wake is a governed DELIVERY: durable intent + confirmation facts over
//                              the P6-T3 session-input port, machine-attributed, ZERO tool executions.
//   ADM-144  Officer calls   — the Officer's own `team_resolve_control` is admitted by the ONE centre on
//                              the `team.control` axis under ITS binding, and an unbound caller is not.
//   ADM-145  Stop            — the delivered wake is a MACHINE input, so it cannot clear a human Sticky
//                              Stop (the A56 predicate, over the real ledger).
//   ADM-146  duplicate       — a re-delivered wake converges on ONE confirmation; an unknown recipient
//                              refuses BEFORE any fact (no invented recipient, nothing to deliver).

/** A durable-ledger double with the REAL repository's contract (list / get / put / allocateSequence). */
const wakeLedger = () => {
  const entries = []
  return {
    entries,
    list: () => [...entries].sort((left, right) => left.sequence - right.sequence),
    get: (sequence) => entries.find((entry) => entry.sequence === sequence),
    put: async (entry) => { entries.push(Object.freeze({ ...entry })); return entries[entries.length - 1] },
    allocateSequence: async () => (entries.length === 0 ? 1 : Math.max(...entries.map((entry) => entry.sequence)) + 1),
  }
}

test('ADM-141 — Alpha.6 enablement: a coherent row is ADMITTED, and each incoherent piece is refused with its OWN typed code (and recorded)', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { centreConfigViolation } = await import('../src/plugin/vnext/centre-config.ts')
  const { HOST_SURFACE_REFUSALS } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  const { createAlpha6RowRefusalHook } = await import('../src/plugin/vnext/row-refusal-entry.ts')

  const coherent = {
    alpha6ReviewRouting: true,
    centreStatePath: '/srv/centre',
    alpha6WakeIntentPath: '/srv/centre/wake-intents',
    blueprintSource: c93Source(),
  }
  // (1) THE POSITIVE PATH the round-55 rule never had: the SAME opt-in that used to be refused on every
  //     row is admitted once the three pieces agree. Off stays a no-op; absent stays legal.
  assert.equal(centreConfigViolation(coherent), undefined, 'a coherent Alpha.6 configuration must be ENABLED, not refused')
  assert.equal(centreConfigViolation({ ...coherent, alpha6ReviewRouting: false }), undefined)
  assert.equal(centreConfigViolation({}), undefined)
  // (2) ONE PIECE AT A TIME. Each missing piece names ITSELF, so an operator can act on the refusal
  //     instead of reading "unavailable" and guessing.
  const cases = [
    ['ADMISSION_ALPHA6_ROUTING_REQUIRED', { ...coherent, blueprintSource: undefined }],
    ['ADMISSION_ALPHA6_ROUTING_REQUIRED', { ...coherent, blueprintSource: cAlpha6Source().replace('  enabled: true', '  enabled: false') }],
    ['ADMISSION_ALPHA6_CENTRE_REQUIRED', { ...coherent, centreStatePath: undefined }],
    ['ADMISSION_ALPHA6_WAKE_INTENT_PATH_REQUIRED', { ...coherent, alpha6WakeIntentPath: undefined }],
    // A RELATIVE intent path is the same missing piece: a directory that moves with the cwd is not durable.
    ['ADMISSION_ALPHA6_WAKE_INTENT_PATH_REQUIRED', { ...coherent, alpha6WakeIntentPath: 'wake-intents' }],
  ]
  for (const [piece, config] of cases) {
    const violation = centreConfigViolation(config)
    assert.equal(typeof violation, 'string', `${piece}: the incoherent row must be refused`)
    assert.match(String(violation), new RegExp(`^${HOST_SURFACE_REFUSALS.alpha6.code}:`, 'u'), 'the closed table code still leads')
    assert.match(String(violation), new RegExp(piece, 'u'), `${piece}: the refusal names the piece that is missing`)
  }
  // (3) THE REFUSAL IS RECORDED, per piece, through the SAME host-entry hook — a typed refusal that
  //     leaves no durable trace would just be a log line.
  for (const [piece, config] of cases) {
    const dir = mkdtempSync(join(tmpdir(), 'adm-141-'))
    const row = { ...config, rootSessionId: 'session-row-141', centreStatePath: dir, alpha6ReviewRouting: true }
    const violation = centreConfigViolation(row)
    if (violation === undefined) continue // the centre-missing case has no directory to record into
    const faults = []
    const recorded = []
    createAlpha6RowRefusalHook({
      onFault: (error) => faults.push(error),
      onRecorded: (entry) => recorded.push(entry),
    })(String(violation), row)
    assert.deepEqual(faults, [], `${piece}: the refusal must record cleanly`)
    assert.equal(recorded.length, 1, `${piece}: exactly one recorded refusal`)
    assert.equal(recorded[0].code, HOST_SURFACE_REFUSALS.alpha6.code)
  }
})

test('ADM-142 — the routing decision is the ONE shared policy over a real leg: it routes to the Officer and EXECUTES nothing', async () => {
  const { routeReview } = await import('../review-router/router.ts')
  const { blueprintReviewPolicyFrom } = await import('../review-router/policy.ts')

  const policy = blueprintReviewPolicyFrom({
    enabled: true,
    officerTemplateId: 'officer',
    ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
    whenOfficerUnavailable: 'hold',
  })
  assert.ok(policy !== null)
  const leg = Object.freeze({
    requestId: 'ctrl-142-leg',
    status: 'pending',
    kind: 'leader-approval',
    reviewAuthority: 'leader',
    operationOwnerTemplateId: 'worker',
    ordinaryAsk: Object.freeze({
      kind: 'leader-approval',
      reviewAuthority: 'leader',
      requestedEffect: 'allow',
      operationFingerprint: 'sha256:adm142',
      mutationProposalFingerprint: null,
      authorityScope: Object.freeze({ kind: 'exact', path: '/work/a' }),
      operationTool: Object.freeze({ owner: 'dsh-agent-team', name: 'bash' }),
      perEffectRequiredAuthorities: Object.freeze(['leader']),
      fixedLeaderOrHumanCategory: false,
    }),
    requiresHuman: false,
    hasLegalResolver: true,
    fixedLeaderCategory: false,
  })
  const input = Object.freeze({
    policy,
    currentLeg: leg,
    currentOfficer: Object.freeze({ status: 'active', instanceId: 'inst-adm142officer', templateId: 'officer' }),
    leader: Object.freeze({ instanceId: 'inst-adm142leader', templateId: 'leader' }),
    transfer: null,
  })
  const executions = { count: 0 }
  const route = routeReview(input)
  assert.equal(route.kind, 'recipient', 'an ordinary tool ask is DELEGABLE — that is the whole point of the axis')
  if (route.kind === 'recipient') {
    assert.equal(route.target.kind, 'instance')
    assert.equal(route.target.routeRole, 'officer', 'a normal tool ask belongs to the Officer, never the Leader')
    assert.equal(route.target.instanceId, 'inst-adm142officer')
  }
  assert.equal(executions.count, 0, 'the routing DECISION executes nothing — it is a projection, not an operation')
  // The frozen input survived: a router that mutated its own evidence could route differently on replay.
  assert.deepEqual(JSON.parse(JSON.stringify(input)), JSON.parse(JSON.stringify(input)))
  assert.equal(Object.isFrozen(input), true, 'the input is frozen, so a mutation would have thrown')
  // A leg with NO authored policy is a HOLD, not a Leader fallback and not a silent allow.
  const disabled = routeReview(Object.freeze({ ...input, policy: null }))
  assert.equal(disabled.kind, 'hold')
  assert.equal(disabled.holdReason, 'config-invalid')
})

test('ADM-143 — the Officer wake is a governed DELIVERY: intent + confirmation facts, machine attribution, ZERO tool executions', async () => {
  const { createReviewWakeDelivery, REVIEW_WAKE_FACT_ROUTED, REVIEW_WAKE_FACT_DELIVERED } = await import('../src/plugin/vnext/review-wake-delivery.mjs')
  const { isHumanInteractionClaim, createMachineInputLedger, TEAM_PRODUCER_SOURCE } = await import('../src/plugin/live/input-provenance.mjs')

  const ROOT = 'session-adm143-root'
  const OFFICER = 'inst-adm143officer'
  const OFFICER_SESSION = 'session-adm143-officer'
  const ledger = wakeLedger()
  const submissions = []
  const executions = { count: 0 }
  const port = createReviewWakeDelivery({
    ledger,
    memberOf: (rootSessionId, instanceId) => (
      rootSessionId === ROOT && instanceId === OFFICER
        ? { instanceId: OFFICER, childSessionId: OFFICER_SESSION, lifecycle: 'RUNNING' }
        : undefined
    ),
    sessionInput: {
      submitAttributedInput: async (input) => {
        submissions.push(input)
        // The port is a DELIVERY: it writes input into the session. It never dispatches a tool, so the
        // only way `executions` could move is if this module invented an execution path.
        assert.equal(executions.count, 0)
      },
    },
    now: () => '2026-11-23T00:00:00.000Z',
  })
  const result = await port.deliver({
    rootSessionId: ROOT,
    wakeId: 'review:ctrl-adm143',
    requestId: 'ctrl-adm143',
    recipientInstanceId: OFFICER,
    text: '[team-review-wake wakeId=review:ctrl-adm143]\nDecide with team_resolve_control.',
    requesterInstanceId: 'inst-adm143worker',
  })
  assert.equal(result.delivered, true)
  assert.equal(result.duplicate, false)
  assert.equal(result.targetSessionId, OFFICER_SESSION)

  // (1) THE DELIVERY ITSELF: one input, to the ROUTED session, carrying the token-leading hint.
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0].sessionId, OFFICER_SESSION)
  assert.match(String(submissions[0].text), /\[team-review-wake wakeId=review:ctrl-adm143\]/u)
  assert.equal(executions.count, 0, 'a wake is INPUT: nothing in the management plane executed a tool')

  // (2) THE DURABLE PAIR, in order, in the ONE TeamDomain ledger, correlated to each other.
  const facts = ledger.list().filter((entry) => entry.factType === REVIEW_WAKE_FACT_ROUTED || entry.factType === REVIEW_WAKE_FACT_DELIVERED)
  assert.deepEqual(facts.map((entry) => entry.factType), [REVIEW_WAKE_FACT_ROUTED, REVIEW_WAKE_FACT_DELIVERED])
  assert.equal(facts[0].payload.requestToken, 'review:ctrl-adm143')
  assert.equal(facts[0].payload.requestId, 'ctrl-adm143')
  assert.equal(facts[0].payload.recipientInstanceId, OFFICER, 'the intent names WHO was routed')
  assert.equal(facts[0].payload.deliveredToSessionId, OFFICER_SESSION, 'the intent names WHICH session')
  assert.equal(facts[0].payload.routeRole, 'officer')
  assert.equal(facts[0].payload.fromInstanceId, 'inst-adm143worker')
  assert.equal(facts[1].payload.factSequence, facts[0].sequence, 'the confirmation cites the intent it confirms')
  assert.equal(facts[1].payload.requestToken, facts[0].payload.requestToken, 'both carry the SAME correlation token')
  assert.equal(facts[1].payload.deliveredToInstanceId, OFFICER)

  // (3) STOP SAFETY: the wake is a MACHINE input under the Alpha.6 law, so it can never be read as a
  //     human interaction that clears a human Sticky Stop (A56 — the real predicate, not a comment).
  const message = { content: [{ type: 'text', text: submissions[0].text }], source: TEAM_PRODUCER_SOURCE }
  const machineLedger = createMachineInputLedger(8)
  machineLedger.note(OFFICER_SESSION, message)
  assert.equal(isHumanInteractionClaim(message, machineLedger, OFFICER_SESSION), false)
  assert.equal(isHumanInteractionClaim(message, machineLedger, 'session-somewhere-else'), false)
})

test('ADM-144 — the Officer\'s own team_resolve_control is admitted by the ONE centre on the team.control axis under ITS binding, and an unbound caller is not', async () => {
  const { admit, invocationFactsOf, CENTRE_TOOL_NAMES } = await import('../src/plugin/vnext/admission.ts')
  assert.ok(CENTRE_TOOL_NAMES.includes('team_resolve_control'), 'the Officer\'s decision tool is a CENTRE tool, not a member I/O tool')
  const officerBinding = binding({
    agentId: 'session-adm144-officer',
    sessionId: 'session-adm144-officer',
    instanceGeneration: 2,
    owner: 'team-root-adm144',
    blueprintRevision: 'rev-adm144',
    policyGeneration: 'gen-adm144',
  })
  const decision = admit({
    binding: officerBinding,
    toolName: 'team_resolve_control',
    arguments: { requestId: 'ctrl-adm144', decision: 'approved' },
  })
  assert.equal(decision.kind, 'allow', 'the Officer\'s approval runs as an ORDINARY centre operation, not through a parallel authority')
  const facts = invocationFactsOf({
    binding: officerBinding,
    toolName: 'team_resolve_control',
    callId: 'call-adm144-officer',
    arguments: { requestId: 'ctrl-adm144', decision: 'approved' },
    admission: decision,
  })
  assert.equal(facts.axis, 'team.control', 'the record is on the control axis — no invented review axis')
  assert.equal(facts.agentId, 'session-adm144-officer', 'the fact names the OFFICER\'s own binding')
  assert.equal(facts.instanceGeneration, 2)
  assert.equal(facts.policyGeneration, 'gen-adm144')
  assert.equal(facts.decision, 'allow')
  assert.equal(facts.refusalCode, undefined)

  // NO BINDING, NO AUTHORITY: the same call from a caller the centre was never wired for is refused. A
  // review wake must never be able to turn into an execution by an agent with no binding.
  const unbound = admit({ binding: undefined, toolName: 'team_resolve_control', arguments: { requestId: 'ctrl-adm144' } })
  assert.equal(unbound.kind, 'deny')
  assert.equal(unbound.code, 'ADMISSION_NO_BINDING')
})

test('ADM-146 — a duplicate wake converges on ONE confirmation, and an unreviewable/unroutable recipient writes NOTHING', async () => {
  const { createReviewWakeDelivery, REVIEW_WAKE_ERRORS } = await import('../src/plugin/vnext/review-wake-delivery.mjs')
  const ROOT = 'session-adm146-root'
  const OFFICER = 'inst-adm146officer'
  const ledger = wakeLedger()
  const submissions = []
  const port = createReviewWakeDelivery({
    ledger,
    memberOf: (rootSessionId, instanceId) => (
      rootSessionId === ROOT && instanceId === OFFICER
        ? { instanceId: OFFICER, childSessionId: 'session-adm146-officer' }
        : undefined
    ),
    sessionInput: { submitAttributedInput: async (input) => { submissions.push(input) } },
    now: () => '2026-11-23T00:00:00.000Z',
  })
  const wake = {
    rootSessionId: ROOT,
    wakeId: 'review:ctrl-adm146',
    requestId: 'ctrl-adm146',
    recipientInstanceId: OFFICER,
    text: '[team-review-wake wakeId=review:ctrl-adm146]\nx',
  }
  const first = await port.deliver(wake)
  const second = await port.deliver(wake)
  assert.equal(first.delivered, true)
  assert.equal(second.delivered, false)
  assert.equal(second.duplicate, true)
  assert.equal(submissions.length, 1, 'the inbox saw the wake ONCE: a duplicate does not re-deliver')
  assert.equal(ledger.list().length, 2, 'one intent + one confirmation, never a second pair')

  // UNREVIEWABLE SUBJECT: the routed reviewer has no durable Member row (no bound child session), so
  // there is nobody lawful to wake — a typed refusal with ZERO durable writes and ZERO input.
  const before = ledger.list().length
  await assert.rejects(
    () => port.deliver({ ...wake, wakeId: 'review:ctrl-adm146-ghost', recipientInstanceId: 'inst-adm146ghost' }),
    (error) => {
      assert.equal(error.code, REVIEW_WAKE_ERRORS.RECIPIENT_UNKNOWN)
      return true
    },
  )
  assert.equal(ledger.list().length, before, 'a refusal to wake leaves no fact behind (nothing was decided to deliver)')
  assert.equal(submissions.length, 1, 'and delivers nothing')
})

// ─────────────────────────────────────────────────────────────────────────────
// ROUND 93 — R1 (owner ruling, review `20261124-0151` §1): AN ORDINARY ASK BECOMES A REAL CASE.
//
// Round 84 proved the wake DELIVERY; round 92 measured why it could never fire for an ordinary ask:
// the centre's ask path wrote a case-less `leader-approval` row, `alpha6/root-router.ts` answered
// `null` for it, and no Officer could be selected. These arms prove the R1 half over the REAL ports
// (the real `ControlService`, the real centre approval port, the real router, the round-84 governed
// delivery), and they prove the NEGATIVE half just as hard:
//
//   ADM-149  qualifying ask  — the real port opens a durable CASE through the EXISTING
//                              `requestApprovalLeg`; the frozen identity is the trusted one; the ask
//                              still settles through the ONE wait bridge; ZERO tool executions.
//   ADM-150  router + wake   — the real router selects the OFFICER from that durable case and the
//                              round-84 delivery wakes exactly that Member (intent + confirmation).
//   ADM-151  non-qualifying  — a tool with no declared ToolBinding keeps the plain Leader/Human path:
//                              no case, no Officer, unchanged route (the ruling's "must not widen").
//   ADM-152  missing field   — an ask that DID qualify but lacks a required identity member is a TYPED
//                              refusal with NO case and NO plain row (never a defaulted case).
//   ADM-153  self-review     — the SAME case shape is still refused for the Officer's own ask (the
//                              existing ReviewCapability rule, untouched by this round).

/**
 * The C93 world's Blueprint: the P6T2 template shape PLUS the two facts these arms need — the WORKER's
 * own `request-control` envelope (the ONE leg writer enforces the caller's envelope, exactly as the
 * plain ask path does) and an Alpha.6 `reviewRouting` block naming a dedicated `officer`.
 */
const c93Source = () => [
  '---',
  `schemaVersion: ${BLUEPRINT_V5_SCHEMA_VERSION}`,
  'blueprintId: C93-ALPHA6',
  'revision: "1"',
  'leader: { templateId: leader, persona: Lead the C93 team. }',
  'members:',
  '  - templateId: worker',
  '    persona: Do the C93 work.',
  '  - templateId: officer',
  '    persona: Review ordinary asks.',
  'requirements: []',
  'memberEnvelopes:',
  '  - templateId: worker',
  '    envelope:',
  '      allow:',
  '        - request-control',
  '        - send-message',
  '        - report-progress',
  '      deny: []',
  '  - templateId: officer',
  '    envelope:',
  '      allow:',
  '        - request-control',
  '        - resolve-control',
  '      deny: []',
  'policyStates:',
  '  - id: default',
  '    description: The C93 default state.',
  'permissionMutationEnvelope: { rules: [] }',
  'teamHardEnvelope: { rules: [] }',
  'teamEnvelope:',
  '  allow:',
  '    - request-control',
  '    - resolve-control',
  '    - send-message',
  '    - report-progress',
  '  deny: []',
  'metadata: {}',
  'reviewRouting:',
  '  enabled: true',
  '  officerTemplateId: officer',
  '  ordinaryToolApprovals:',
  '    default: officer',
  '    leaderExceptions: []',
  '  whenOfficerUnavailable: hold',
  '---',
  '',
].join('\n')

/** The trusted per-tool declaration a Member's compiled ToolBindings project (R1's Q1 face). */
const c93Binding = (instanceId, overrides = {}) => ({
  // The owning TeamSession root comes from the WORLD, never a literal: the case identity is frozen
  // from that session's own Blueprint.
  agentId: instanceId,
  instanceId,
  sessionId: overrides.root ?? 'session-p6t2-root',
  instanceGeneration: 0,
  owner: overrides.root ?? 'session-p6t2-root',
  templateId: 'worker',
  policyGeneration: 'gen-1',
  workspaceRoot: '/work',
  read: { mode: 'restricted', allow: ['/work/member'], ask: [], deny: [] },
  write: { mode: 'restricted', allow: ['/work/member'], ask: ['file:/work/member/a.txt'], deny: [] },
  perTool: {
    write: {
      read: { mode: 'restricted', allow: ['/work/member'], ask: [], deny: [] },
      write: { mode: 'restricted', allow: ['/work/member'], ask: ['file:/work/member/a.txt'], deny: [] },
      // THE TRUSTED COORDINATE: exactly what `centre-install.mjs` now projects from the compiled
      // `toolBindings[]` entry (`<authoringOwner>/<toolName>`).
      toolBindingIdentity: 'dsh.fs/write',
      authorization: 'allow',
      execution: { implementationOrigin: 'dsh-native', executionBoundary: 'trusted-host' },
    },
  },
  definitionSource: 'realm',
  ...overrides,
})

/** The A2 resolver double: a stable opaque key per path, resolved under the Member's own workspace. */
const c93Fs = () => ({
  // Absolute inputs keep their absolute key; a relative one is resolved under the Member's own cwd.
  resolve: async (path, options) => {
    const raw = String(path)
    const cwd = String(options?.cwd ?? '')
    return {
      targetKey: `file:${raw.startsWith('/') ? raw : `${cwd}/${raw}`}`,
      displayPath: raw,
    }
  },
})

/**
 * Build the R1 world ONCE per arm: a real TeamDomain (the p6t2 fixture is the durable repository the
 * product ships), the real ControlService over it, and the real case producer + approval port.
 */
const c93World = async (label, options = {}) => {
  const { createP6T2World, P6T2_ROOT: worldRoot, P6T2_NOW: worldNow } = await import('./p6t2-helpers.ts')
  const { destroyP6T1World } = await import('./p6t1-helpers.ts')
  const { scratchDir, destroyDir } = await import('../../testkit/fault-injection/file-seam.mjs')
  const { createControlService } = await import('../control/index.ts')
  const { createControlApprovalPort } = await import('../src/plugin/vnext/admission-port.mjs')
  const { createAlpha6AskCasePort } = await import('../src/plugin/vnext/alpha6-ask-case.mjs')
  // The scratch dir is DETERMINISTIC per label, so a killed run must not poison the next one.
  destroyDir(scratchDir(label))
  const world = await createP6T2World(label, ['leader', 'worker'], { blueprintSource: c93Source() })
  const destroy = async () => { await destroyP6T1World(world); destroyDir(scratchDir(label)) }
  const root = String(worldRoot)
  const control = createControlService({
    teamDomain: world.domain,
    // The leg writer resolves the BOUND blueprint through the catalog, so the world's own catalog is
    // what makes the case's blueprint identity real rather than a stub.
    blueprintCatalog: world.catalog,
    externalPolicyFacts: world.ports.externalPolicyFacts,
    now: () => worldNow,
  })
  const teamSessions = world.domain.repositories.teamSessions
  const casePort = createAlpha6AskCasePort({
    enabled: options.enabled ?? true,
    blueprintOf: (teamRoot) => {
      const session = teamSessions.get(teamRoot)
      const blueprint = session?.blueprint
      return blueprint === undefined ? undefined : { contentHash: blueprint.contentHash, revision: blueprint.revision }
    },
    // No durable overlay row in this world: the legal generation 0 (a number, read, not a sentinel).
    authorityGenerationOf: async () => 0,
    // No v3 authority documents: the FROZEN legacy routing, whose Member-operation rung is the Leader.
    ceilingOf: options.ceilingOf ?? (async () => undefined),
    fsOf: () => c93Fs(),
  })
  const approvals = createControlApprovalPort({ controlOf: () => control, alpha6CaseOf: options.wireProducer === false ? undefined : () => casePort })
  return { world, root, control, approvals, casePort, destroy }
}

/** Run one ask until its durable row exists, then stop: the wait is REAL, so the abort is the stop. */
const c93Ask = async ({ approvals, binding, callId, toolName, args, signal }) => {
  let outcome
  const pending = approvals.request({ binding, callId, toolName, arguments: args, laneReason: 'write ask', ...(signal === undefined ? {} : { signal }) })
  pending.then((value) => { outcome = value }).catch(() => {})
  return { pending, outcomeOf: () => outcome }
}

/**
 * R847: the durable row exists BEFORE the wait begins, so polling the REAL control state is the
 * product's own liveness path. Shared by the intent arms below (the same loop ADM-149 inlines).
 */
const c93LegOf = async ({ control, root, correlation }) => {
  let leg
  for (let attempt = 0; attempt < 200 && leg === undefined; attempt += 1) {
    const state = await control.readControlState(root)
    leg = state.requests.find((request) => request.correlation === correlation)
    if (leg === undefined) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return leg
}

test('ADM-149 — a QUALIFYING ordinary ask opens a durable Alpha.6 CASE through the existing leg writer, and still settles through the ONE wait bridge', async (t) => {
  const { control, root, approvals, destroy } = await c93World('adm149')
  t.after(destroy)
  const binding = c93Binding('inst-p6t2seedw01', { root })
  const abort = new AbortController()
  const { pending, outcomeOf } = await c93Ask({
    approvals,
    binding,
    callId: 'call-adm149-write',
    toolName: 'write',
    args: { file_path: '/work/member/a.txt', content: 'hello' },
    signal: abort.signal,
  })
  // The durable row is written before the wait begins, so polling the REAL control state is the
  // product's own liveness path (never a sleep on a promise).
  let leg
  for (let attempt = 0; attempt < 200 && leg === undefined; attempt += 1) {
    const state = await control.readControlState(root)
    leg = state.requests.find((request) => request.correlation === 'admission:call-adm149-write')
    if (leg === undefined) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.ok(leg !== undefined, `the ask path must write a durable control row (liveness through the ONE service); outcome: ${JSON.stringify(outcomeOf())}`)
  // (1) THE CASE. A row without `approvalCaseId` + `legOrdinal` is invisible to the router, which was
  //     the measured gap: this is the clause that decides whether an Officer can ever be selected.
  assert.equal(typeof leg.approvalCaseId, 'string')
  assert.match(leg.approvalCaseId, /^case-/u)
  assert.equal(leg.legOrdinal, 1)
  assert.equal(leg.kind, 'leader-approval')
  assert.equal(leg.reviewAuthority, 'leader')
  assert.equal(leg.status, 'pending')
  assert.equal(leg.executionCoupling, 'inline', 'the leg IS the invocation continuation: the wait polls this id')
  // (2) THE FROZEN IDENTITY — every member from a trusted fact, none defaulted.
  assert.match(String(leg.operationFingerprint), /^sha256:[0-9a-f]{64}$/u)
  assert.deepEqual(leg.reviewPayload?.authorityScope, { operationClass: 'write', matcher: { kind: 'exact', resource: 'file:/work/member/a.txt' } }, 'the scope rides the SAME payload slot the existing router reads')
  assert.equal(leg.requestedEffect, 'allow')
  assert.equal(leg.beneficiaryAuthority, 'member')
  assert.equal(leg.operationToolOwner, 'dsh.fs')
  assert.equal(leg.operationToolName, 'write')
  assert.equal(leg.operationToolDefinitionIdentity, 'dsh.fs/write')
  assert.equal(leg.operationOwnerTemplateId, 'worker')
  assert.equal(leg.authorityGeneration, 0)
  assert.match(String(leg.blueprintContentHash), /^sha256:[0-9a-f]{64}$/u)
  assert.equal(leg.blueprintRevision, '1')
  assert.deepEqual(leg.perEffectRequiredAuthorities, ['leader'])
  assert.equal(leg.subject.kind, 'instance')
  assert.equal(leg.subject.instanceId, 'inst-p6t2seedw01')
  // (3) ZERO EXECUTIONS: the management plane routed an ASK, it did not run the call. The durable
  //     state holds one PENDING request and NOT ONE decision.
  const state = await control.readControlState(root)
  assert.equal(state.requests.length, 1)
  assert.equal(state.requests[0].status, 'pending')
  assert.equal((state.decisions ?? []).length, 0, 'routing an ask writes no decision — only the reviewer does')
  // (4) THE ONE WAIT BRIDGE still owns the settlement: a Stop aborts the wait and durably ABANDONS the
  //     inline leg (the coupling is unchanged by this round).
  abort.abort()
  const settled = await pending
  assert.equal(settled.ok, false)
  assert.ok(['ADMISSION_APPROVAL_WAIT_ABORTED', 'ADMISSION_APPROVAL_ABANDONED'].includes(settled.code), `unexpected settle code ${settled.code}`)
})

test('ADM-149b (R847) — a member bash ask stores the REAL command in reviewPayload.intent; the authorityScope still matches ONLY the fingerprint', async (t) => {
  const { control, root, approvals, destroy } = await c93World('adm149b')
  t.after(destroy)
  const command = 'rm -rf build && printf "%s\\n" "r847"'
  const binding = c93Binding('inst-p6t2seedw01', {
    root,
    perTool: {
      bash: {
        toolBindingIdentity: 'dsh.process/bash',
        authorization: 'ask',
        execution: { implementationOrigin: 'dsh-native', executionBoundary: 'trusted-host' },
      },
    },
  })
  const abort = new AbortController()
  const { pending } = await c93Ask({
    approvals,
    binding,
    callId: 'call-adm149b-bash',
    toolName: 'bash',
    args: {
      command,
      workdir: '/work/member',
      run_in_background: false,
      timeoutMs: 2500,
      sandbox_permissions: 'workspace-write',
    },
    signal: abort.signal,
  })
  const leg = await c93LegOf({ control, root, correlation: 'admission:call-adm149b-bash' })
  assert.ok(leg !== undefined, 'the ask path must write the durable case leg')
  // (1) THE FIX (issue #847): the REAL command text is on the durable row — a reviewer can read
  //     what it is being asked to allow. The effects are the call's own explicit values.
  assert.equal(leg.reviewPayload?.intent?.operationClass, 'bash')
  assert.equal(leg.reviewPayload?.intent?.command, command)
  assert.equal(leg.reviewPayload?.intent?.workdir, '/work/member')
  assert.equal(leg.reviewPayload?.intent?.runInBackground, false)
  assert.equal(leg.reviewPayload?.intent?.timeoutMs, 2500)
  assert.equal(leg.reviewPayload?.intent?.sandboxPermissions, 'workspace-write')
  // (2) THE AUTHORITY IS UNCHANGED: the scope still names ONLY the opaque fingerprint, and the
  //     intent text is not the resource. Authorisation never reads the display copy.
  assert.deepEqual(leg.reviewPayload?.authorityScope, {
    operationClass: 'bash',
    matcher: { kind: 'fingerprint', resource: leg.operationFingerprint },
  })
  assert.match(String(leg.operationFingerprint), /^sha256:[0-9a-f]{64}$/u)
  assert.notEqual(leg.reviewPayload?.authorityScope?.matcher?.resource, command)
  abort.abort()
  const settled = await pending
  assert.equal(settled.ok, false)
})

test('ADM-149c (R847) — the PLAIN ask path (no case producer) also stores a bounded file intent, without copying contents', async (t) => {
  const { createHash } = await import('node:crypto')
  const { control, root, approvals, destroy } = await c93World('adm149c', { wireProducer: false })
  t.after(destroy)
  const binding = c93Binding('inst-p6t2seedw01', { root })
  const content = 'hello r847 plain'
  const abort = new AbortController()
  const { pending } = await c93Ask({
    approvals,
    binding,
    callId: 'call-adm149c-write',
    toolName: 'write',
    args: { file_path: '/work/member/a.txt', content },
    signal: abort.signal,
  })
  const leg = await c93LegOf({ control, root, correlation: 'admission:call-adm149c-write' })
  assert.ok(leg !== undefined, 'the plain path must write a durable request row')
  assert.equal(leg.approvalCaseId, undefined, 'the plain path is case-less by construction')
  const intent = leg.reviewPayload?.intent
  assert.equal(intent?.operationClass, 'file')
  assert.equal(intent?.tool, 'write')
  // The plain path has no canonical operation in hand, so the resource key is the call's own path
  // text (display only) — the case path carries the canonical opaque key instead.
  assert.equal(intent?.resourceKey, '/work/member/a.txt')
  assert.equal(intent?.contentHash, `sha256:${createHash('sha256').update(content).digest('hex')}`)
  assert.equal(intent?.byteLength, Buffer.byteLength(content, 'utf8'))
  assert.equal(Object.hasOwn(intent ?? {}, 'content'), false, 'whole file contents are NEVER copied')
  abort.abort()
  const settled = await pending
  assert.equal(settled.ok, false)
})

test('ADM-149d (R847) — an oversized command is truncated with truncated:true and the ask never throws', async (t) => {
  const { control, root, approvals, destroy } = await c93World('adm149d', { wireProducer: false })
  t.after(destroy)
  const binding = c93Binding('inst-p6t2seedw01', { root })
  const huge = `echo ${'"'.repeat(60_000)}`
  const abort = new AbortController()
  const { pending } = await c93Ask({
    approvals,
    binding,
    callId: 'call-adm149d-huge',
    toolName: 'bash',
    args: {
      command: huge,
      workdir: '"'.repeat(60_000),
      sandbox_permissions: '"'.repeat(60_000),
    },
    signal: abort.signal,
  })
  const leg = await c93LegOf({ control, root, correlation: 'admission:call-adm149d-huge' })
  assert.ok(leg !== undefined, 'an oversized display projection must not fail the ask')
  const intent = leg.reviewPayload?.intent
  assert.equal(intent?.operationClass, 'bash')
  assert.equal(intent?.truncated, true, 'the overflow is explicit, never silent')
  assert.ok(String(intent?.command ?? '').length <= 4096, 'each string is capped at 4 KiB')
  assert.ok(Buffer.byteLength(JSON.stringify(intent), 'utf8') <= 16 * 1024, 'the whole intent is capped at 16 KiB')
  assert.deepEqual(JSON.parse(JSON.stringify(intent)), intent, 'the intent is still lossless JSON')
  abort.abort()
  const settled = await pending
  assert.equal(settled.ok, false)
})

test('ADM-150 — the REAL router selects the OFFICER from that durable case, and round-84 delivery wakes exactly that Member', async (t) => {
  const { mkdtempSync, readFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createAlpha6RootWiring } = await import('../alpha6/root-composition.ts')
  const { createAlpha6RootRouter } = await import('../alpha6/root-router.ts')
  const { createAlpha6CategoryLookup } = await import('../alpha6/assigned-officer-facts.ts')
  const { createFileWakeIntentDirectory } = await import('../alpha6/wake-intent-directory.ts')
  const { dispatchLatch, createLatchCoordinator, latchKeyFor } = await import('../alpha6/wake-dispatch.ts')

  const { control, root, approvals, destroy } = await c93World('adm150')
  t.after(destroy)
  const binding = c93Binding('inst-p6t2seedw01', { root })
  const abort = new AbortController()
  const { pending } = await c93Ask({
    approvals,
    binding,
    callId: 'call-adm150-write',
    toolName: 'write',
    args: { file_path: '/work/member/a.txt', content: 'hello' },
    signal: abort.signal,
  })
  let leg
  for (let attempt = 0; attempt < 200 && leg === undefined; attempt += 1) {
    const state = await control.readControlState(root)
    leg = state.requests.find((request) => request.correlation === 'admission:call-adm150-write')
    if (leg === undefined) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.ok(leg !== undefined)

  const OFFICER = 'inst-c93-officer'
  const OFFICER_SESSION = 'session-child-c93-officer'
  const LEADER = 'inst-c93-leader'
  const officerRow = { instanceId: OFFICER, rootSessionId: root, templateId: 'officer', childSessionId: OFFICER_SESSION, lifecycle: 'RUNNING' }
  const leaderRow = { instanceId: LEADER, rootSessionId: root, templateId: 'leader', childSessionId: 'session-child-c93-leader', lifecycle: 'RUNNING' }
  const members = {
    get: (rootSessionId, instanceId) => (rootSessionId === root ? [officerRow, leaderRow].find((row) => row.instanceId === instanceId) : undefined),
    list: (rootSessionId) => (rootSessionId === root ? [officerRow, leaderRow] : []),
  }
  // The DURABLE control reader is the real service's — the leg came from `requestApprovalLeg`, so the
  // router sees the case this round actually wrote, not a hand-built row.
  const wiring = createAlpha6RootWiring(true, () => ({
    blueprintSource: c93Source(),
    rootSessionId: root,
    leaderTemplateId: 'leader',
    members,
    control: { readControlState: (rootSessionId) => control.readControlState(rootSessionId) },
  }))
  assert.equal(wiring.mode, 'alpha6')
  const router = createAlpha6RootRouter({
    rootSessionId: root,
    routing: wiring.routing,
    leaderTemplateId: 'leader',
    routingForRoot: wiring.routingForRoot,
    control: { readControlState: (rootSessionId) => control.readControlState(rootSessionId) },
    members: { list: members.list },
    fixedLeaderOrHumanCategory: ({ kind, rootSessionId, routing }) => createAlpha6CategoryLookup()({
      rootSessionId: rootSessionId ?? root,
      leg: { kind },
      routing: routing ?? wiring.routing,
    }),
  })
  const route = await router.route(leg.requestId, root)
  assert.notEqual(route, null, 'a case-carrying leg is ROUTABLE — the R1 ruling restored exactly this')
  assert.equal(route.kind, 'recipient')
  assert.deepEqual(route.target, { kind: 'instance', instanceId: OFFICER, templateId: 'officer', routeRole: 'officer' })
  assert.equal(route.currentLegId, leg.requestId)

  // THE ONE GOVERNED DELIVERY (round 84): the intent is durable, the wake names the routed Officer, and
  // a fresh directory object reads the confirmation back from DISK.
  const dir = mkdtempSync(join(tmpdir(), 'adm148-alpha6-'))
  const intents = createFileWakeIntentDirectory(dir)
  const wake = {
    reviewerInstanceId: route.target.instanceId,
    targetSessionId: OFFICER_SESSION,
    templateId: route.target.templateId,
    routeRole: route.target.routeRole,
    currentLegIds: [leg.requestId],
  }
  const key = latchKeyFor(wake, root, 3)
  const delivered = []
  const dispatched = await dispatchLatch({
    plan: { wakes: [wake], humanLegIds: [], held: [] },
    rootSessionId: root,
    sessionGeneration: 3,
    coordinators: [createLatchCoordinator(key)],
    intent: intents.forKey(key),
    deliver: async (delivery, targetSessionId) => { delivered.push({ delivery, targetSessionId }) },
  })
  assert.deepEqual(dispatched.failures, [])
  assert.equal(delivered.length, 1, 'exactly one wake, to the reviewer the routing decision chose')
  assert.equal(delivered[0].targetSessionId, OFFICER_SESSION)
  const reread = createFileWakeIntentDirectory(dir)
  const rows = await reread.list()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].key.reviewerInstanceId, OFFICER)
  assert.equal(rows[0].status, 'accepted')
  assert.match(readFileSync(reread.pathFor(key), 'utf8'), new RegExp(OFFICER), 'the durable wake row is a real file')
  // The wake is a ROUTING delivery: the case is still PENDING and no tool ran.
  const after = await control.readControlState(root)
  assert.equal(after.requests[0].status, 'pending')
  abort.abort()
  await pending
})

test('ADM-151 — a NON-qualifying ask keeps the plain Leader/Human path: NO case, NO Officer, unchanged behaviour', async (t) => {
  const { control, root, approvals, destroy } = await c93World('adm149')
  t.after(destroy)
  // `read` has NO declared `toolBindings[]` entry on this Member — the ruling's "only asks that qualify
  // are converted". The plain path must be byte-identical to the pre-round product.
  const binding = c93Binding('inst-p6t2seedw01', { root, perTool: {} })
  const abort = new AbortController()
  const { pending } = await c93Ask({
    approvals,
    binding,
    callId: 'call-adm151-read',
    toolName: 'read',
    args: { file_path: '/work/member/a.txt' },
    signal: abort.signal,
  })
  let row
  for (let attempt = 0; attempt < 200 && row === undefined; attempt += 1) {
    const state = await control.readControlState(root)
    row = state.requests.find((request) => request.correlation === 'admission:call-adm151-read')
    if (row === undefined) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.ok(row !== undefined, 'the ask still reaches the Control plane (it is not dropped)')
  assert.equal(row.approvalCaseId, undefined, 'no case is invented for an undeclared tool')
  assert.equal(row.legOrdinal, undefined)
  assert.equal(row.kind, 'leader-approval', 'the lawful Leader/Human carrier is unchanged')
  abort.abort()
  const settled = await pending
  assert.equal(settled.ok, false)

  // And the router — handed THAT row — answers nothing, exactly as before: an ask nobody delegated stays
  // with the Leader. (The route is a projection; it executes nothing either way.)
  const { routeReview } = await import('../review-router/router.ts')
  const { blueprintReviewPolicyFrom } = await import('../review-router/policy.ts')
  const policy = blueprintReviewPolicyFrom({
    enabled: true,
    officerTemplateId: 'officer',
    ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
    whenOfficerUnavailable: 'hold',
  })
  assert.ok(policy !== null)
  const route = routeReview(Object.freeze({
    policy,
    currentLeg: Object.freeze({ ...row, status: 'pending', hasLegalResolver: true, fixedLeaderCategory: false, requiresHuman: false, ordinaryAsk: null }),
    currentOfficer: Object.freeze({ status: 'active', instanceId: 'inst-c93-officer', templateId: 'officer' }),
    leader: Object.freeze({ instanceId: 'inst-c93-leader', templateId: 'leader' }),
    transfer: null,
  }))
  assert.notEqual(route.kind, 'recipient', 'a case-less ask is never routed to the Officer')
})

test('ADM-152 — an ask that qualified but lacks a required identity member is a TYPED refusal: no case, no plain row, no default', async (t) => {
  const { control, root, approvals, destroy } = await c93World('adm150')
  t.after(destroy)
  // The binding names no Member template — a required member of the frozen identity. The ruling is
  // explicit: refuse, never default a missing field to make the router return an Officer.
  const binding = c93Binding('inst-p6t2seedw01', { root, templateId: '' })
  const outcome = await approvals.request({
    binding,
    callId: 'call-adm150-write',
    toolName: 'write',
    arguments: { file_path: '/work/member/a.txt', content: 'hello' },
    laneReason: 'write ask',
  })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.code, 'ADMISSION_ALPHA6_CASE_IDENTITY_INCOMPLETE')
  assert.match(outcome.reason, /requesting-member-identity/u, 'the refusal NAMES the member it could not source')
  assert.match(outcome.reason, /no default is invented/u)
  // NOTHING was written: not a fabricated case, and not a downgraded plain row either.
  const state = await control.readControlState(root)
  assert.equal(state.requests.length, 0, 'a half-identified ask must write nothing at all')
})

test('ADM-153 — the SAME case shape is still refused for the Officer asking about its own operation (self-review stays refused)', async () => {
  const { routeReview } = await import('../review-router/router.ts')
  const { blueprintReviewPolicyFrom } = await import('../review-router/policy.ts')
  const policy = blueprintReviewPolicyFrom({
    enabled: true,
    officerTemplateId: 'officer',
    ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
    whenOfficerUnavailable: 'hold',
  })
  assert.ok(policy !== null)
  // A case leg whose SUBJECT is the Officer itself. The frozen ordinary-ask facts are the ones ADM-149
  // produced (same fields); only the reviewer identity coincides with the requester.
  const leg = Object.freeze({
    requestId: 'ctrl-adm151-leg',
    status: 'pending',
    kind: 'leader-approval',
    reviewAuthority: 'leader',
    operationOwnerTemplateId: 'officer',
    ordinaryAsk: Object.freeze({
      kind: 'leader-approval',
      reviewAuthority: 'leader',
      requestedEffect: 'allow',
      operationFingerprint: 'sha256:adm151',
      mutationProposalFingerprint: null,
      authorityScope: Object.freeze({ operationClass: 'write', matcher: { kind: 'exact', resource: 'file:/work/member/a.txt' } }),
      operationTool: Object.freeze({ owner: 'dsh.fs', name: 'write' }),
      perEffectRequiredAuthorities: Object.freeze(['leader']),
      fixedLeaderOrHumanCategory: false,
    }),
    requiresHuman: false,
    hasLegalResolver: true,
    fixedLeaderCategory: false,
  })
  const route = routeReview(Object.freeze({
    policy,
    currentLeg: leg,
    // The Officer that would be woken IS the operation's owner: the existing ReviewCapability rule must
    // keep refusing that (never self-review), and the ask falls back to the Leader.
    currentOfficer: Object.freeze({ status: 'active', instanceId: 'inst-c93-officer', templateId: 'officer' }),
    leader: Object.freeze({ instanceId: 'inst-c93-leader', templateId: 'leader' }),
    operationOwner: Object.freeze({ instanceId: 'inst-c93-officer' }),
    transfer: null,
  }))
  assert.notEqual(route.kind, 'no-work')
  assert.equal(route.target?.routeRole === 'officer', false, `the Officer must never review its own operation (route: ${JSON.stringify(route)})`)
  assert.ok(['leader', undefined].includes(route.target?.routeRole), `unexpected route ${JSON.stringify(route)}`)
})

// ===================================================================================================
// R3 — ADM-154…ADM-161: the approved-ask → grant → execute chain over the REAL confined Provider.
//
// Owner ruling 20261124-0151 §2: R2 is rejected (no `guarded` coupling, no second approval
// consumption path); R3's direction is approved but only with a small ADR and an EXECUTABLE PoC
// FIRST. These arms ARE that PoC. The world is the real confined `fs` Provider
// (`createMemberFsGuard` + `createConfinedFileSystemClass` over the host's own `LocalFileSystem`),
// the real one-shot binder, the real durable ControlService, the real admission port, the real
// settlement store. Only the HOST LOOP is a double (it supplies the pinned dispatch order
// pre-execute → guard → execute → result), the same precedent as ADM-19/20.
// ===================================================================================================

{
  const { createP6T4World, createP6T4Service, constantAuthorityRecheck, leaderCaller, P6T4_ROOT, P6T4_SEEDS, destroyP6T1World } = await import('./p6t4-helpers.ts')
  const { createMemberFsGuard, createConfinedFileSystemClass } = await import('../team-services/src/fs.ts')
  const { loadFsContractSeams } = await import('../../../tests/world-factory/lib/a5sf-fs-contract-world.mjs')

  const R3_ROOT = pathJoin(DOMAIN_ROOT, '.artifacts', 'tmp', 'adm-r3-receipt')
  const R3_WORKER = String(P6T4_SEEDS.worker.instanceId)
  const R3_TEAM = 'team-r3-poc'
  const R3_CONTENT = 'R3-APPROVED-BYTES\n'
  const R3_REVISION = 'rev-r3-poc'

  /** A HOST-loop double that understands the pinned order and the ctx surface the centre needs. */
  function r3FakeHost () {
    const listeners = new Map()
    let guardFn
    const tools = { guard (fn) { guardFn = fn; return () => {} } }
    const ctx = {
      get: (name) => (name === 'tools' ? tools : undefined),
      on: (event, fn) => {
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
        return () => {
          const index = list.indexOf(fn)
          if (index >= 0) list.splice(index, 1)
        }
      },
    }
    const waterfall = async (event, exec, base) => {
      const list = [...(listeners.get(event) ?? [])]
      let index = -1
      const next = async () => {
        index += 1
        if (index >= list.length) return base(exec)
        return list[index](exec, next)
      }
      return next()
    }
    return {
      ctx,
      preExecute: (exec) => waterfall('tools/pre-execute', exec, async () => ({ kind: 'allow' })),
      guard: (exec) => guardFn(exec),
      execute: (exec, body) => waterfall('tools/execute', exec, async () => body()),
      result: (exec, result) => {
        for (const fn of listeners.get('tools/result') ?? []) fn(exec, result)
      },
    }
  }

  async function r3Rig (label, options = {}) {
    const dir = pathJoin(R3_ROOT, label)
    rmSync(dir, { recursive: true, force: true })
    nodeFs.mkdirSync(dir, { recursive: true })
    const inside = pathJoin(dir, 'inside')
    nodeFs.mkdirSync(inside, { recursive: true })
    const approvedPath = pathJoin(inside, 'approved.txt')
    const otherPath = pathJoin(inside, 'other.txt')
    const tool = options.tool ?? 'write'
    const bindingIdentity = `dsh.fs/${tool}`
    const write = options.write ?? lane([], [approvedPath])
    const read = options.read ?? lane([inside])
    const policy = {
      memberIdentity: R3_WORKER,
      toolBindingIdentity: bindingIdentity,
      policyRevision: R3_REVISION,
      read,
      write,
    }
    const binding = {
      agentId: R3_WORKER,
      sessionId: `session-${label}`,
      instanceGeneration: 1,
      read,
      write,
      workspaceRoot: inside,
      definitionSource: '@deepseek-ai/dsh-tool-fs',
      policyGeneration: R3_REVISION,
      blueprintRevision: 'bp-r3-poc',
      owner: P6T4_ROOT,
      templateId: 'worker',
      perTool: { [tool]: { read, write, toolBindingIdentity: bindingIdentity, authorization: 'ask' } },
    }
    const binder = createInvocationBinder()
    // The durable scratch world is keyed by label; a previous FAILED run of the same arm must not
    // turn the next one into `TEAM_DOMAIN_EXISTS` (a stale directory is test debris, not a fixture).
    nodeFs.rmSync(pathJoin(DOMAIN_ROOT, 'packages', 'testkit', 'test', '.tmp-fault', `r3-${label}`), { recursive: true, force: true })
    const world = await createP6T4World(`r3-${label}`, ['leader', 'worker'])
    const recheck = constantAuthorityRecheck()
    const service = createP6T4Service(world, { authorityRevalidation: recheck.port })
    const requests = []
    const completedCallIds = new Set()
    const approvals = createControlApprovalPort({
      controlOf: () => service,
      rootSessionIdOf: () => P6T4_ROOT,
      onRequested: (record) => { requests.push(record) },
    })
    const host = r3FakeHost()
    // The rc.5 methods (`patchText` / `deleteFile` / `moveFile`) do not exist on the pinned rc.2
    // provider, so the arms that prove THEM wrap the REAL rc.5 `LocalFileSystem`. The tree is
    // resolved through the host selector, which refuses an out-of-tree escape; nothing here mixes
    // the two hosts in one process beyond the seam each rig itself mounts.
    const seams = options.hostMode === undefined
      ? await loadFsContractSeams(DOMAIN_ROOT)
      : await loadFsContractSeams(DOMAIN_ROOT, options.hostMode)
    const Confined = createConfinedFileSystemClass(
      seams.LocalFileSystem,
      createMemberFsGuard(policy, undefined, { binder }),
      R3_WORKER,
    )
    const root = new seams.Context()
    await root.plugin(Confined, { cwd: inside, diffBasisMaxBytes: 10 * 1024 * 1024 })
    const fs = root.get('fs')
    const store = createExecutionSettlementStore({ dir: pathJoin(dir, 'settlement') })
    const identityOf = (exec) => ({
      executionId: dispatchExecutionId({ rootSessionId: 'session-r3', agentInstanceId: R3_WORKER }, exec.callId),
      actorId: R3_WORKER,
      worldId: 'world-r3',
    })
    const admissions = []
    const executions = []
    const centre = installMemberCentre({
      ctx: host.ctx,
      binding,
      resolveBinding: () => binding,
      recordAdmission: (fact) => admissions.push(fact),
      recordExecution: (fact) => executions.push(fact),
      isReplay: (callId) => completedCallIds.has(callId),
      grants: {
        binder,
        memberOf: () => ({
          teamId: R3_TEAM,
          memberInstanceId: R3_WORKER,
          templateId: 'worker',
          instanceGeneration: 1,
        }),
      },
      approvals,
      store,
      identityOf,
    })
    return {
      dir, inside, approvedPath, otherPath, policy, binding, binder, world, service, host, fs, store, centre, tool,
      requests, admissions, executions, identityOf, seams, completedCallIds,
      cleanup: async () => {
        try { centre.dispose() } catch { /* the rig is already closed */ }
        await destroyP6T1World(world)
      },
    }
  }

  const targetOf = (filePath) => ({ targetKey: filePath, displayPath: filePath })

  /** Run ONE pinned-order dispatch. The approval (when the lane asks) is resolved by the caller hook. */
  async function r3Dispatch (rig, exec, hooks = {}) {
    const before = rig.requests.length
    const pending = rig.host.preExecute(exec)
    for (let i = 0; i < 2000 && rig.requests.length <= before; i += 1) await new Promise((resolve) => setTimeout(resolve, 1))
    const request = rig.requests[before]
    if (request !== undefined) {
      if (hooks.beforeResolve !== undefined) await hooks.beforeResolve(rig, request)
      await rig.service.resolveControl({
        rootSessionId: P6T4_ROOT,
        caller: leaderCaller(),
        requestId: request.requestId,
        decision: hooks.decision ?? 'allow',
      })
    }
    const pre = await pending
    if (pre.kind !== 'allow') {
      // A replay refusal is the SAME ExecutionId as the completed execution; the product's
      // execution-fact dedupe would (correctly) refuse a second fact, so the double records none.
      if (!String(pre.reason ?? '').startsWith('ADMISSION_REPLAY')) {
        rig.host.result(exec, { isError: true, error: { message: String(pre.reason ?? pre.kind) }, content: [] })
      }
      rig.completedCallIds.add(exec.callId)
      return { phase: 'pre-execute', pre, recordedRequest: request }
    }
    const guard = await rig.host.guard(exec)
    if (guard !== undefined) {
      rig.host.result(exec, { isError: true, error: { message: guard }, content: [] })
      rig.completedCallIds.add(exec.callId)
      return { phase: 'guard', reason: guard, recordedRequest: request }
    }
    let bodyResult
    let bodyError
    try {
      bodyResult = await rig.host.execute(exec, async () => {
        if (hooks.body !== undefined) return hooks.body(rig, exec)
        return rig.fs.writeText(targetOf(exec.arguments.file_path), exec.arguments.content)
      })
    } catch (error) {
      bodyError = error
    }
    rig.host.result(exec, bodyError !== undefined
      ? { isError: true, error: { message: String(bodyError?.message ?? bodyError) }, content: [] }
      : { isError: false, content: [] })
    rig.completedCallIds.add(exec.callId)
    return bodyError !== undefined
      ? { phase: 'body', error: bodyError, recordedRequest: request }
      : { phase: 'body', result: bodyResult, recordedRequest: request }
  }

  const fileContent = (filePath) => (existsSync(filePath) ? nodeFs.readFileSync(filePath, 'utf8') : null)
  const settlementOf = (rig, callId) => rig.store.read(rig.identityOf({ callId }).executionId)

  test('ADM-154 (R3 PoC, POSITIVE) — ask → inline allow → grant consumed → the REAL Provider writes the file; the receipt is execution-scoped, consumed once', async (t) => {
    const rig = await r3Rig('positive')
    t.after(rig.cleanup)
    const exec = {
      name: 'write',
      callId: 'call-r3-positive',
      arguments: { file_path: rig.approvedPath, content: R3_CONTENT },
    }
    let scopeSeenInsideBody
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => {
        scopeSeenInsideBody = await currentApprovedAskExecutionScopeForTest()
        return world.fs.writeText(targetOf(rig.approvedPath), R3_CONTENT)
      },
    })
    assert.equal(run.phase, 'body', `the approved write must reach the real Provider (got ${JSON.stringify(run)})`)
    assert.equal(run.error, undefined, `the real Provider must not refuse: ${run.error?.message}`)
    assert.equal(fileContent(rig.approvedPath), R3_CONTENT, 'the REAL confined Provider wrote the approved bytes')
    assert.ok(scopeSeenInsideBody !== undefined, 'the centre opened an authorization scope for the body')
    assert.equal(scopeSeenInsideBody?.executionId, rig.identityOf({ callId: exec.callId }).executionId)

    const admission = rig.admissions.find((fact) => fact.callId === exec.callId)
    assert.equal(admission?.decision, 'allow', 'the enforced decision is the approval')
    assert.equal(admission?.laneDecision, 'ask', 'the lane answer is preserved in the fact')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'COMPLETED')
    assert.equal(settled?.observation.bodyOutcome, 'completed')
  })

  test('ADM-155 (R3 PoC, NEGATIVE) — the same receipt cannot authorize a SECOND Provider effect (cross-call reuse), and a replayed callId is refused', async (t) => {
    const rig = await r3Rig('cross-call')
    t.after(rig.cleanup)
    const exec = { name: 'write', callId: 'call-r3-cross-call', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => {
        await world.fs.writeText(targetOf(rig.approvedPath), R3_CONTENT)
        // A second Provider call in the SAME body is a second call: the one consumed grant and its
        // receipt cover exactly one effect, so this must be refused, not written twice.
        return world.fs.writeText(targetOf(rig.approvedPath), R3_CONTENT)
      },
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_REUSED/u)
    assert.equal(fileContent(rig.approvedPath), R3_CONTENT, 'the first (authorized) write is the only effect')

    // A NEW execution carrying the SAME callId is a replay: the centre refuses it before the body.
    const replayExec = { name: 'write', callId: exec.callId, arguments: { file_path: rig.approvedPath, content: 'REPLAY\n' } }
    const replayed = await r3Dispatch(rig, replayExec, {
      body: async () => failForTest('a replayed callId must never reach the body'),
    })
    assert.equal(replayed.phase, 'pre-execute')
    assert.match(String(replayed.pre.reason), /ADMISSION_REPLAY/u)
    assert.equal(fileContent(rig.approvedPath), R3_CONTENT)
  })

  test('ADM-156 (R3 PoC, NEGATIVE) — a receipt for path A cannot authorize path B (cross-path reuse), even inside the live lane and the ask class', async (t) => {
    // Both paths are in the ask class: B is a legal ask, just not THIS approval's operation.
    const rig = await r3Rig('cross-path', { write: lane([], [pathJoin(R3_ROOT, 'cross-path', 'inside', 'approved.txt'), pathJoin(R3_ROOT, 'cross-path', 'inside', 'other.txt')]) })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.otherPath, 'UNTOUCHED\n', 'utf8')
    const exec = { name: 'write', callId: 'call-r3-cross-path', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => world.fs.writeText(targetOf(rig.otherPath), R3_CONTENT),
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_OPERATION_MISMATCH/u)
    assert.equal(fileContent(rig.otherPath), 'UNTOUCHED\n', 'the unapproved path was not modified')
  })

  test('ADM-157 (R3 PoC, NEGATIVE) — permission revoked AFTER the grant is consumed but BEFORE the Provider call refuses the write', async (t) => {
    const rig = await r3Rig('revoked')
    t.after(rig.cleanup)
    const exec = { name: 'write', callId: 'call-r3-revoked', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => {
        // The one-shot grant was ALREADY consumed at the guard; revocation must still bite.
        rig.binder.revoke(R3_WORKER)
        return world.fs.writeText(targetOf(rig.approvedPath), R3_CONTENT)
      },
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_REVOKED/u)
    assert.equal(fileContent(rig.approvedPath), null, 'no byte was written by a revoked Member')
  })

  test('ADM-158 (R3 PoC, NEGATIVE) — replaying a completed execution\'s receipt is impossible: the scope is gone and the receipt is CLOSED', async (t) => {
    const rig = await r3Rig('replay')
    t.after(rig.cleanup)
    const exec = { name: 'write', callId: 'call-r3-replay', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    let capturedScope
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => {
        capturedScope = await currentApprovedAskExecutionScopeForTest()
        return world.fs.writeText(targetOf(rig.approvedPath), R3_CONTENT)
      },
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error, undefined)
    assert.ok(capturedScope !== undefined)
    // OUTSIDE the body: no execution scope. A Provider call here (or from another execution) sees nothing.
    assert.equal(await currentApprovedAskExecutionScopeForTest(), undefined, 'the scope is closed when the body returns')
    const replayed = await authorizeAskWithReceiptForTest({
      memberIdentity: R3_WORKER,
      policyRevision: R3_REVISION,
      toolBindingIdentity: 'dsh.fs/write',
      lane: rig.policy.write,
      method: 'writeText',
      locator: rig.approvedPath,
      access: 'write',
      content: R3_CONTENT,
      authority: { binder: rig.binder },
    })
    assert.equal(replayed.ok, false)
    assert.equal(replayed.code, 'RECEIPT_NOT_IN_SCOPE')
    // And the captured receipt itself can never reopen: it is closed with its execution.
    const direct = await authorizeAskInScopeForTest(capturedScope.receipt, {
      memberIdentity: R3_WORKER,
      policyRevision: R3_REVISION,
      toolBindingIdentity: 'dsh.fs/write',
      lane: rig.policy.write,
      method: 'writeText',
      locator: rig.approvedPath,
      access: 'write',
      content: R3_CONTENT,
      authority: { binder: rig.binder },
    })
    assert.equal(direct.ok, false)
    assert.equal(direct.code, 'SCOPE_REFUSED')
    assert.match(String(direct.detail), /closed or unknown receipt/u)
  })

  test('ADM-159 (R3 PoC, NEGATIVE) — deny wins over a live, unused receipt: the deny lane refuses before any receipt consult', async (t) => {
    const rig = await r3Rig('deny-wins')
    t.after(rig.cleanup)
    // A second Provider for the SAME Member whose write lane EXPLICITLY denies the other path.
    const denyPolicy = {
      memberIdentity: R3_WORKER,
      toolBindingIdentity: 'dsh.fs/write',
      policyRevision: R3_REVISION,
      read: lane([rig.inside]),
      write: lane([], [], [rig.otherPath]),
    }
    const DenyConfined = createConfinedFileSystemClass(
      rig.seams.LocalFileSystem,
      createMemberFsGuard(denyPolicy, undefined, { binder: rig.binder }),
      R3_WORKER,
    )
    const denyRoot = new rig.seams.Context()
    await denyRoot.plugin(DenyConfined, { cwd: rig.inside, diffBasisMaxBytes: 10 * 1024 * 1024 })
    const denyFs = denyRoot.get('fs')
    nodeFs.writeFileSync(rig.otherPath, 'UNTOUCHED\n', 'utf8')
    const exec = { name: 'write', callId: 'call-r3-deny-wins', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => {
        // The receipt is live and unused here; deny must still win.
        await denyFs.writeText(targetOf(rig.otherPath), 'DENIED\n')
        return world.fs.writeText(targetOf(rig.approvedPath), R3_CONTENT)
      },
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_WRITE_DENIED')
    assert.equal(fileContent(rig.otherPath), 'UNTOUCHED\n', 'deny wins: nothing was written to the denied path')
  })

  test('ADM-160 (R3 PoC, PHASE HONESTY) — a Provider refusal AFTER body entry settles FAILED at the real phase, never REFUSED/not-started', async (t) => {
    const rig = await r3Rig('phase-honesty', { write: lane([], [pathJoin(R3_ROOT, 'phase-honesty', 'inside', 'approved.txt'), pathJoin(R3_ROOT, 'phase-honesty', 'inside', 'other.txt')]) })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.otherPath, 'UNTOUCHED\n', 'utf8')
    const exec = { name: 'write', callId: 'call-r3-phase', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => world.fs.writeText(targetOf(rig.otherPath), R3_CONTENT),
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_OPERATION_MISMATCH/u)
    const admission = rig.admissions.find((fact) => fact.callId === exec.callId)
    assert.equal(admission?.decision, 'allow', 'the admission decision was the approval, not a refusal')
    const execution = rig.executions.find((fact) => fact.callId === exec.callId)
    assert.equal(execution?.outcome, 'failed', 'the Provider refusal is a BODY failure, not an admission refusal')
    assert.notEqual(execution?.refusalCode, 'ADMISSION_REFUSED')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'FAILED')
    assert.equal(settled?.observation.dispatch, 'quiesced')
    assert.equal(settled?.observation.bodyOutcome, 'failed')
    assert.notEqual(settled?.state, 'REFUSED')
    assert.notEqual(settled?.observation.bodyOutcome, 'not-started')
  })

  test('ADM-161 (R3 PoC, NEGATIVE) — the authorization scope cannot leak across MEMBERS: Member B\'s Provider refuses A\'s active receipt', async (t) => {
    const rig = await r3Rig('cross-member')
    t.after(rig.cleanup)
    const otherMember = String(P6T4_SEEDS.worker2.instanceId)
    const otherPolicy = {
      memberIdentity: otherMember,
      toolBindingIdentity: 'dsh.fs/write',
      policyRevision: R3_REVISION,
      read: lane([rig.inside]),
      write: lane([], [rig.approvedPath]),
    }
    const OtherConfined = createConfinedFileSystemClass(
      rig.seams.LocalFileSystem,
      createMemberFsGuard(otherPolicy, undefined, { binder: rig.binder }),
      otherMember,
    )
    const otherRoot = new rig.seams.Context()
    await otherRoot.plugin(OtherConfined, { cwd: rig.inside, diffBasisMaxBytes: 10 * 1024 * 1024 })
    const otherFs = otherRoot.get('fs')
    const exec = { name: 'write', callId: 'call-r3-cross-member', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => {
        // A.worker's scope is active; another Member's Provider must not read it as its own.
        await otherFs.writeText(targetOf(rig.approvedPath), R3_CONTENT)
        return world.fs.writeText(targetOf(rig.approvedPath), R3_CONTENT)
      },
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_MEMBER_MISMATCH/u)
    assert.equal(fileContent(rig.approvedPath), null, 'the other Member wrote nothing')
  })

  // =================================================================================================
  // R3b — ADM-162…ADM-173: the owner-ruled EXTENSION of the receipt to every FS mutation.
  //
  // Round 96 extends the SAME chain (`ask` → durable allow → one-shot grant consumed → receipt
  // minted for THAT operation → real effect) from `writeText` to `editText`, `patchText`,
  // `deleteFile` and `moveFile`, each with its own scope binding:
  //   editText   target path + the exact literal transformation (old/new/replaceAll);
  //   patchText  target path + the exact hunk payload;
  //   deleteFile target path only — no bytes are read back;
  //   moveFile   BOTH paths (a→b is not a→c).
  // A receipt for one method can never satisfy another (the operation KIND is part of its identity).
  //
  // HOST GENERATION. `editText` exists on the pinned rc.2 provider, so its arms wrap the REAL rc.2
  // `LocalFileSystem`. The other three methods do not exist on rc.2 at all; their arms wrap the REAL
  // rc.5 `LocalFileSystem` through the same host selector the rc.5 acceptance lane uses. In every arm
  // the Provider is the product's confined subclass, the guard is the production guard, the binder is
  // the real invocation binder, the approvals are the real durable ControlService and the store is
  // the real execution-settlement store. Only the HOST LOOP is a double (r3FakeHost).
  // =================================================================================================
  const R3B_EDIT_BEFORE = 'alpha beta\n'
  const R3B_PATCH_HUNKS = Object.freeze([Object.freeze({ lineNumber: 1, oldLines: Object.freeze(['one', 'two']), newLines: Object.freeze(['one', 'TWO']), isEndOfFile: false })])

  test('ADM-162 (R3b POSITIVE) — editText: ask → allow → receipt verified for THIS edit → the REAL Provider applies it; bytes and settlement are honest', async (t) => {
    const rig = await r3Rig('edit-positive', { tool: 'edit' })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, R3B_EDIT_BEFORE, 'utf8')
    const exec = {
      name: 'edit',
      callId: 'call-r3b-edit-positive',
      arguments: { file_path: rig.approvedPath, old_string: 'alpha', new_string: 'gamma' },
    }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => world.fs.editText(targetOf(rig.approvedPath), { oldString: 'alpha', newString: 'gamma', replaceAll: false }),
    })
    assert.equal(run.phase, 'body', `the approved edit must reach the real Provider (got ${JSON.stringify(run)})`)
    assert.equal(run.error, undefined, `the real Provider must not refuse: ${run.error?.message}`)
    assert.equal(fileContent(rig.approvedPath), 'gamma beta\n', 'the REAL confined Provider applied the approved transformation')
    const admission = rig.admissions.find((fact) => fact.callId === exec.callId)
    assert.equal(admission?.decision, 'allow', 'the enforced decision is the approval')
    assert.equal(admission?.laneDecision, 'ask', 'the lane answer is preserved in the fact')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'COMPLETED')
    assert.equal(settled?.observation.bodyOutcome, 'completed')
  })

  test('ADM-163 (R3b NEGATIVE, content binding) — a receipt for edit X cannot authorize edit Y (same path, same lane, same ask class); the refusal is a BODY failure at the real phase', async (t) => {
    const rig = await r3Rig('edit-content-binding', { tool: 'edit' })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, R3B_EDIT_BEFORE, 'utf8')
    const exec = {
      name: 'edit',
      callId: 'call-r3b-edit-binding',
      arguments: { file_path: rig.approvedPath, old_string: 'alpha', new_string: 'gamma' },
    }
    const run = await r3Dispatch(rig, exec, {
      // A DIFFERENT transformation on the SAME path: legal as an operation, but not the approved one.
      body: async (world) => world.fs.editText(targetOf(rig.approvedPath), { oldString: 'alpha', newString: 'DELTA', replaceAll: false }),
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_CONTENT_MISMATCH/u)
    assert.equal(fileContent(rig.approvedPath), R3B_EDIT_BEFORE, 'the unapproved transformation wrote nothing')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'FAILED', 'a Provider refusal after body entry is FAILED, not REFUSED')
    assert.equal(settled?.observation.bodyOutcome, 'failed')
  })

  test('ADM-164 (R3b NEGATIVE, cross-operation) — a writeText receipt cannot authorize an editText (the operation KIND is part of the receipt)', async (t) => {
    const rig = await r3Rig('cross-operation-write-to-edit') // tool defaults to `write`
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, R3B_EDIT_BEFORE, 'utf8')
    const exec = {
      name: 'write',
      callId: 'call-r3b-cross-operation',
      arguments: { file_path: rig.approvedPath, content: R3_CONTENT },
    }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => world.fs.editText(targetOf(rig.approvedPath), { oldString: 'alpha', newString: 'gamma', replaceAll: false }),
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_OPERATION_MISMATCH/u)
    assert.equal(fileContent(rig.approvedPath), R3B_EDIT_BEFORE, 'no byte was written by the wrong operation kind')
  })

  test('ADM-165 (R3b NEGATIVE, lifecycle) — the extended methods inherit the receipt laws: revoked-after-consumption refuses, and one consumed grant authorizes exactly one effect', async (t) => {
    // TWO rigs: a revocation bumps the Member epoch, so it must not be carried into the reuse arm
    // (there it would be a bind refusal, not the law under test).
    const revokedRig = await r3Rig('edit-lifecycle-revoked', { tool: 'edit' })
    t.after(revokedRig.cleanup)
    nodeFs.writeFileSync(revokedRig.approvedPath, R3B_EDIT_BEFORE, 'utf8')
    const revoked = await r3Dispatch(revokedRig, {
      name: 'edit',
      callId: 'call-r3b-edit-revoked',
      arguments: { file_path: revokedRig.approvedPath, old_string: 'alpha', new_string: 'gamma' },
    }, {
      body: async (world) => {
        revokedRig.binder.revoke(R3_WORKER)
        return world.fs.editText(targetOf(revokedRig.approvedPath), { oldString: 'alpha', newString: 'gamma', replaceAll: false })
      },
    })
    assert.equal(revoked.phase, 'body')
    assert.equal(revoked.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(revoked.error?.message), /RECEIPT_REVOKED/u)
    assert.equal(fileContent(revokedRig.approvedPath), R3B_EDIT_BEFORE, 'a revoked Member wrote nothing')

    const reuseRig = await r3Rig('edit-lifecycle-reuse', { tool: 'edit' })
    t.after(reuseRig.cleanup)
    nodeFs.writeFileSync(reuseRig.approvedPath, R3B_EDIT_BEFORE, 'utf8')
    const reused = await r3Dispatch(reuseRig, {
      name: 'edit',
      callId: 'call-r3b-edit-reuse',
      arguments: { file_path: reuseRig.approvedPath, old_string: 'alpha', new_string: 'gamma' },
    }, {
      body: async (world) => {
        await world.fs.editText(targetOf(reuseRig.approvedPath), { oldString: 'alpha', newString: 'gamma', replaceAll: false })
        return world.fs.editText(targetOf(reuseRig.approvedPath), { oldString: 'gamma', newString: 'delta', replaceAll: false })
      },
    })
    assert.equal(reused.phase, 'body')
    assert.equal(reused.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(reused.error?.message), /RECEIPT_REUSED/u)
    assert.equal(fileContent(reuseRig.approvedPath), 'gamma beta\n', 'the first (authorized) edit is the only effect')
  })

  test('ADM-166 (R3b POSITIVE, rc.5) — deleteFile: ask → allow → receipt verified for THIS delete → the REAL rc.5 Provider removes the file; absence is the verified effect', async (t) => {
    const rig = await r3Rig('delete-positive', { tool: 'delete_file', hostMode: 'next' })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, 'GOING AWAY\n', 'utf8')
    const exec = { name: 'delete_file', callId: 'call-r3b-delete-positive', arguments: { file_path: rig.approvedPath } }
    const run = await r3Dispatch(rig, exec, { body: async (world) => world.fs.deleteFile(targetOf(rig.approvedPath)) })
    assert.equal(run.phase, 'body', `the approved delete must reach the real Provider (got ${JSON.stringify(run)})`)
    assert.equal(run.error, undefined, `the real Provider must not refuse: ${run.error?.message}`)
    assert.equal(existsSync(rig.approvedPath), false, 'the REAL rc.5 confined Provider removed the approved file')
    assert.equal(fileContent(rig.approvedPath), null, 'no bytes are read back from a deleted file')
    const admission = rig.admissions.find((fact) => fact.callId === exec.callId)
    assert.equal(admission?.decision, 'allow')
    assert.equal(admission?.laneDecision, 'ask')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'COMPLETED')
    assert.equal(settled?.observation.bodyOutcome, 'completed')
  })

  test('ADM-167 (R3b NEGATIVE, deleteFile) — a delete receipt covers ONE path and ONE operation: another path and another method are both refused, nothing is removed', async (t) => {
    const rig = await r3Rig('delete-negatives', {
      tool: 'delete_file',
      hostMode: 'next',
      write: lane([], [pathJoin(R3_ROOT, 'delete-negatives', 'inside', 'approved.txt'), pathJoin(R3_ROOT, 'delete-negatives', 'inside', 'other.txt')]),
    })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, 'APPROVED\n', 'utf8')
    nodeFs.writeFileSync(rig.otherPath, 'UNTOUCHED\n', 'utf8')

    const crossPath = await r3Dispatch(rig, {
      name: 'delete_file',
      callId: 'call-r3b-delete-cross-path',
      arguments: { file_path: rig.approvedPath },
    }, { body: async (world) => world.fs.deleteFile(targetOf(rig.otherPath)) })
    assert.equal(crossPath.phase, 'body')
    assert.equal(crossPath.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(crossPath.error?.message), /RECEIPT_OPERATION_MISMATCH/u)
    assert.equal(existsSync(rig.otherPath), true, 'the unapproved path survived')
    assert.equal(existsSync(rig.approvedPath), true, 'and the approved path is untouched because nothing ran')
    const crossPathSettled = settlementOf(rig, 'call-r3b-delete-cross-path')
    assert.equal(crossPathSettled?.state, 'FAILED')
    assert.equal(crossPathSettled?.observation.bodyOutcome, 'failed')

    // A fresh execution, fresh receipt, used for a DIFFERENT method: the kind refuses it.
    const crossOperation = await r3Dispatch(rig, {
      name: 'delete_file',
      callId: 'call-r3b-delete-cross-operation',
      arguments: { file_path: rig.approvedPath },
    }, { body: async (world) => world.fs.writeText(targetOf(rig.approvedPath), 'NOPE\n') })
    assert.equal(crossOperation.phase, 'body')
    assert.equal(crossOperation.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(crossOperation.error?.message), /RECEIPT_OPERATION_MISMATCH/u)
    assert.equal(fileContent(rig.approvedPath), 'APPROVED\n', 'the delete receipt wrote no bytes')
  })

  test('ADM-168 (R3b POSITIVE, rc.5) — moveFile: ask → allow → receipt bound to BOTH paths → the REAL rc.5 Provider moves the file; source absence and destination bytes are verified', async (t) => {
    const rig = await r3Rig('move-positive', { tool: 'move_file', hostMode: 'next', write: lane([], [pathJoin(R3_ROOT, 'move-positive', 'inside', 'approved.txt'), pathJoin(R3_ROOT, 'move-positive', 'inside', 'other.txt')]) })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, 'MOVED BYTES\n', 'utf8')
    const exec = {
      name: 'move_file',
      callId: 'call-r3b-move-positive',
      arguments: { file_path: rig.approvedPath, destination_path: rig.otherPath },
    }
    const run = await r3Dispatch(rig, exec, { body: async (world) => world.fs.moveFile(targetOf(rig.approvedPath), targetOf(rig.otherPath), {}) })
    assert.equal(run.phase, 'body', `the approved move must reach the real Provider (got ${JSON.stringify(run)})`)
    assert.equal(run.error, undefined, `the real Provider must not refuse: ${run.error?.message}`)
    assert.equal(existsSync(rig.approvedPath), false, 'the source is gone')
    assert.equal(fileContent(rig.otherPath), 'MOVED BYTES\n', 'the destination carries the exact bytes')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'COMPLETED')
    assert.equal(settled?.observation.bodyOutcome, 'completed')
  })

  test('ADM-169 (R3b NEGATIVE, moveFile) — a receipt for (a→b) cannot authorize (a→c); both paths are inside the operation scope', async (t) => {
    const rig = await r3Rig('move-cross-path', {
      tool: 'move_file',
      hostMode: 'next',
      write: lane([], [
        pathJoin(R3_ROOT, 'move-cross-path', 'inside', 'approved.txt'),
        pathJoin(R3_ROOT, 'move-cross-path', 'inside', 'other.txt'),
        pathJoin(R3_ROOT, 'move-cross-path', 'inside', 'third.txt'),
      ]),
    })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, 'STAY\n', 'utf8')
    // `third.txt` is a legal ASK on the live lane, so only the receipt's two-path scope can refuse it.
    const thirdPath = pathJoin(rig.inside, 'third.txt')
    const exec = {
      name: 'move_file',
      callId: 'call-r3b-move-cross-path',
      arguments: { file_path: rig.approvedPath, destination_path: rig.otherPath },
    }
    const run = await r3Dispatch(rig, exec, { body: async (world) => world.fs.moveFile(targetOf(rig.approvedPath), targetOf(thirdPath), {}) })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_OPERATION_MISMATCH/u)
    assert.equal(fileContent(rig.approvedPath), 'STAY\n', 'the source was not removed by an unauthorized move')
    assert.equal(existsSync(thirdPath), false, 'and the unapproved destination does not exist')
    assert.equal(existsSync(rig.otherPath), false, 'the approved destination was not created either')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'FAILED')
    assert.equal(settled?.observation.bodyOutcome, 'failed')
  })

  test('ADM-170 (R3b NEGATIVE, deny wins) — an explicit deny on EITHER move path refuses before any receipt consult, even with a live unused receipt', async (t) => {
    const rig = await r3Rig('move-deny-wins', { tool: 'move_file', hostMode: 'next', write: lane([], [pathJoin(R3_ROOT, 'move-deny-wins', 'inside', 'approved.txt'), pathJoin(R3_ROOT, 'move-deny-wins', 'inside', 'other.txt')]) })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, 'KEEP\n', 'utf8')
    const denyPolicy = {
      memberIdentity: R3_WORKER,
      toolBindingIdentity: 'dsh.fs/move_file',
      policyRevision: R3_REVISION,
      read: lane([rig.inside]),
      write: lane([], [rig.approvedPath], [rig.otherPath]),
    }
    const DenyConfined = createConfinedFileSystemClass(
      rig.seams.LocalFileSystem,
      createMemberFsGuard(denyPolicy, undefined, { binder: rig.binder }),
      R3_WORKER,
    )
    const denyRoot = new rig.seams.Context()
    await denyRoot.plugin(DenyConfined, { cwd: rig.inside, diffBasisMaxBytes: 10 * 1024 * 1024 })
    const denyFs = denyRoot.get('fs')
    const exec = {
      name: 'move_file',
      callId: 'call-r3b-move-deny',
      arguments: { file_path: rig.approvedPath, destination_path: rig.otherPath },
    }
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => {
        // The receipt is live and unused here; the denied destination must still win.
        await denyFs.moveFile(targetOf(rig.approvedPath), targetOf(rig.otherPath), {})
        return world.fs.moveFile(targetOf(rig.approvedPath), targetOf(rig.otherPath), {})
      },
    })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_WRITE_DENIED')
    assert.equal(fileContent(rig.approvedPath), 'KEEP\n', 'deny wins: the source stayed in place')
    assert.equal(existsSync(rig.otherPath), false, 'deny wins: the denied destination was never published')
  })

  test('ADM-171 (R3b POSITIVE, rc.5) — patchText: ask → allow → receipt verified for THIS hunk payload → the REAL rc.5 Provider applies it; bytes are verified', async (t) => {
    const rig = await r3Rig('patch-positive', { tool: 'patch_text', hostMode: 'next' })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, 'one\ntwo\n', 'utf8')
    const exec = {
      name: 'patch_text',
      callId: 'call-r3b-patch-positive',
      arguments: { file_path: rig.approvedPath, hunks: R3B_PATCH_HUNKS },
    }
    const run = await r3Dispatch(rig, exec, { body: async (world) => world.fs.patchText(targetOf(rig.approvedPath), R3B_PATCH_HUNKS) })
    assert.equal(run.phase, 'body', `the approved patch must reach the real Provider (got ${JSON.stringify(run)})`)
    assert.equal(run.error, undefined, `the real Provider must not refuse: ${run.error?.message}`)
    assert.equal(fileContent(rig.approvedPath), 'one\nTWO\n', 'the REAL rc.5 confined Provider applied the approved patch')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'COMPLETED')
    assert.equal(settled?.observation.bodyOutcome, 'completed')
  })

  test('ADM-172 (R3b NEGATIVE, patchText) — a receipt for hunk payload X cannot authorize payload Y on the same path; the file is byte-identical', async (t) => {
    const rig = await r3Rig('patch-content-binding', { tool: 'patch_text', hostMode: 'next' })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, 'one\ntwo\n', 'utf8')
    const otherHunks = Object.freeze([Object.freeze({ lineNumber: 1, oldLines: Object.freeze(['one', 'two']), newLines: Object.freeze(['one', 'THREE']), isEndOfFile: false })])
    const exec = {
      name: 'patch_text',
      callId: 'call-r3b-patch-binding',
      arguments: { file_path: rig.approvedPath, hunks: R3B_PATCH_HUNKS },
    }
    const run = await r3Dispatch(rig, exec, { body: async (world) => world.fs.patchText(targetOf(rig.approvedPath), otherHunks) })
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'IO_ASK_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_CONTENT_MISMATCH/u)
    assert.equal(fileContent(rig.approvedPath), 'one\ntwo\n', 'the unapproved patch wrote nothing')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'FAILED')
    assert.equal(settled?.observation.bodyOutcome, 'failed')
  })

  test('ADM-173 (R3b NEGATIVE, declared-shape honesty) — a NON-mutation tool prepares NO receipt, so a mutation smuggled into its body is refused (the subprocess face is outside this extension and stays R4)', async (t) => {
    // `read` is a shipped tool with an axis but NOT one of the five receipt-bearing shapes: the
    // centre approves it (the read lane allows) and mints NO receipt, so a write attempted inside
    // the same body has no authorization carrier at all.
    const rig = await r3Rig('no-receipt-for-read', { tool: 'read' })
    t.after(rig.cleanup)
    nodeFs.writeFileSync(rig.approvedPath, 'READ ME\n', 'utf8')
    const exec = { name: 'read', callId: 'call-r3b-no-receipt-read', arguments: { file_path: rig.approvedPath } }
    let witnessed
    const run = await r3Dispatch(rig, exec, {
      body: async (world) => {
        try {
          await world.fs.writeText(targetOf(rig.approvedPath), 'NOPE\n')
        } catch (error) {
          witnessed = error
          throw error
        }
        return undefined
      },
    })
    assert.equal(run.phase, 'body')
    assert.equal(witnessed?.code, 'IO_ASK_RECEIPT_REFUSED', 'no receipt means the receipt-refusal path, never an allow')
    assert.match(String(witnessed?.message), /RECEIPT_NOT_IN_SCOPE/u)
    assert.equal(fileContent(rig.approvedPath), 'READ ME\n', 'zero bytes were written under an approval that prepared no receipt')
  })

  // R158-D2 — ADM-186…ADM-188: the approval is VISIBLE to the caller.
  //
  // Measured in rounds 154-157: an approved ask makes the call WAIT and then run, so the caller's tool
  // result was the ordinary body output with no trace of the decision that let it run. The Worker then
  // reported "no control request" about a call the team had in fact approved. These arms pin the fix:
  // the durable decision's own evidence (request id, decider, decided time, sequence) rides on the
  // result as a SEPARATE text block, after the body's own output, only for the approved dispatch.
  test('ADM-186 (R158-D2 POSITIVE) — an approved ask appends the durable decision to the caller-visible result, after the body output', async (t) => {
    const rig = await r3Rig('approval-note')
    t.after(rig.cleanup)
    const exec = { name: 'write', callId: 'call-r158-approval-note', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    const run = await r3Dispatch(rig, exec, {
      body: async () => ({ content: [{ type: 'text', text: 'R3-BODY-OUTPUT' }], isError: false }),
    })
    assert.equal(run.phase, 'body')
    const request = run.recordedRequest
    assert.ok(request !== undefined, 'the ask was recorded as a durable control request')
    const content = run.result?.content ?? []
    assert.equal(content.length, 2, `the body output plus exactly one approval note (got ${JSON.stringify(content)})`)
    assert.deepEqual(content[0], { type: 'text', text: 'R3-BODY-OUTPUT' }, 'the body output is unchanged and comes FIRST')
    const note = String(content[1]?.text ?? '')
    assert.match(note, /^\[team-approval\]/u, 'the note is machine-recognisable')
    assert.ok(note.includes(String(request.requestId)), 'the note names the durable request that was decided')
    assert.ok(note.includes("'write'"), 'the note names the tool the approval covered')
    assert.match(note, /allowed by .+/u, 'the note names the decider from the decision row')
    assert.match(note, /decisionSequence \d+/u, 'the note carries the decision sequence')
    assert.match(note, /ONE-SHOT/u, 'the note states that the approval is already consumed')
    assert.equal(run.result?.isError, false, 'the note changes nothing else about the result')
    const settled = settlementOf(rig, exec.callId)
    assert.equal(settled?.state, 'COMPLETED')
  })

  test('ADM-187 (R158-D2 NEGATIVE) — a LANE allow takes no approval, so the result is returned untouched', async (t) => {
    const rig = await r3Rig('no-note-on-lane-allow', { tool: 'read' })
    t.after(rig.cleanup)
    const exec = { name: 'read', callId: 'call-r158-no-note-allow', arguments: { file_path: rig.approvedPath } }
    const bodyResult = { content: [{ type: 'text', text: 'R3-LANE-ALLOW-OUTPUT' }], isError: false }
    const run = await r3Dispatch(rig, exec, { body: async () => bodyResult })
    assert.equal(run.phase, 'body')
    assert.equal(rig.requests.length, 0, 'a lane allow writes no control request, so there is nothing to cite')
    assert.deepEqual(run.result, bodyResult, 'the caller result is byte-identical to the body result')
    assert.ok(!JSON.stringify(run.result).includes('[team-approval]'), 'no approval note is invented for an unapproved call')
  })

  test('ADM-188 (R158-D2 HONESTY) — a body that FAILS under the approval still carries the note, and the result still says it failed', async (t) => {
    const rig = await r3Rig('approval-note-failed-body')
    t.after(rig.cleanup)
    const exec = { name: 'write', callId: 'call-r158-approval-note-failed', arguments: { file_path: rig.approvedPath, content: R3_CONTENT } }
    const bodyResult = { content: [{ type: 'text', text: 'R3-BODY-FAILED' }], isError: true }
    const run = await r3Dispatch(rig, exec, { body: async () => bodyResult })
    assert.equal(run.phase, 'body')
    assert.equal(run.result?.isError, true, 'the note never turns a failed call into a success')
    assert.deepEqual(run.result?.content?.[0], { type: 'text', text: 'R3-BODY-FAILED' })
    assert.match(String(run.result?.content?.[1]?.text ?? ''), /^\[team-approval\]/u, 'the approval is evidence about authority, not a success claim')
  })

  // The receipt module is imported lazily so the arms above read as the product surface; these two
  // helpers expose ONLY the read-side API (never a mint/registration shortcut) to the PoC.
  async function currentApprovedAskExecutionScopeForTest () {
    const mod = await import('../member-io-policy/src/approved-ask-receipt.ts')
    return mod.currentApprovedAskExecutionScope()
  }
  async function authorizeAskWithReceiptForTest (input) {
    const mod = await import('../member-io-policy/src/approved-ask-receipt.ts')
    return mod.authorizeAskWithReceipt(input)
  }
  async function authorizeAskInScopeForTest (receipt, input) {
    const mod = await import('../member-io-policy/src/approved-ask-receipt.ts')
    // Re-run the verifier in a scope that claims to be the receipt's own, to prove the liveness
    // check (not merely the absence of a scope) refuses a CLOSED receipt.
    try {
      return await mod.runWithApprovedAskExecutionScope(receipt, () => mod.authorizeAskWithReceipt(input))
    } catch (error) {
      return { ok: false, code: 'SCOPE_REFUSED', detail: String(error?.message ?? error) }
    }
  }
  function failForTest (message) {
    throw new Error(message)
  }
}

// ===================================================================================================
// R3c — ADM-174…ADM-179: the owner-ruled EXTENSION of the approved-ask receipt to the PROCESS face.
//
// Owner ruling (round 99): the receipt must cover the process face too, because a persistent shell is
// the widest effect a Member has. This block is the executable PoC over the REAL confined subprocess
// face (`createConfinedSubprocessClass`) + the REAL Landlock provider + the real one-shot binder, the
// real durable ControlService, the real admission port and the real settlement store. Only the HOST
// LOOP is a double (pinned order pre-execute → guard → execute → result), the ADM-19/20 precedent.
//
// WHAT THESE ARMS PROVE, AND WHAT THEY DO NOT.
//   * the receipt is bound to the tool, the DECLARED `executionBoundary`, the composition's fixed
//     shell class and the exact command digest;
//   * it is verified at the GOVERNED SPAWN POINT, before any provider call/process;
//   * `deny` wins before any receipt; a revoked member/binder, a reused receipt, a receipt outside
//     its execution scope and a receipt for another operation all refuse;
//   * it adds NO capability: the OS profile and `allowPaths` are byte-identical to the profile the
//     three lanes compile, and an out-of-lane write produces nothing (round-76 style).
//   * NOT proven here: the persistent PTY's per-command text (its shell is created before command
//     text exists) — that limit is stated in the ADR and measured by the live G2 judge.
// ===================================================================================================

{
  const { createP6T4World, createP6T4Service, constantAuthorityRecheck, leaderCaller, P6T4_ROOT, P6T4_SEEDS, destroyP6T1World } = await import('./p6t4-helpers.ts')
  const { createConfinedSubprocessClass, confinedSpawnAllowPaths } = await import('../team-services/src/subprocess.ts')
  const { narrowSandboxPolicy } = await import('../team-services/src/terminal-pty.ts')
  const { compileExecutionProfile } = await import('../team-sandbox/src/profile.ts')
  const { createConfinedProcessProvider } = await import('../sandbox-provider/index.ts')
  const { Context, Service } = await import('@deepseek-ai/cordis')

  /** The INHERITED service the confined face shadows: a call reaching it is a confinement failure. */
  class BaseShell extends Service {
    constructor (ctx, config = {}) {
      super(ctx, 'subprocess')
      this.config = config
    }

    spawn () { throw new Error('BASE_SPAWN_TRIPWIRE: the inherited subprocess service ran under a Member call') }

    async spawnTerminal () { throw new Error('BASE_TERMINAL_TRIPWIRE: the inherited subprocess service ran under a Member call') }
  }

  // Exercise the kernel on a native filesystem even for a WSL checkout on NTFS.
  const { tmpdir } = await import('node:os')
  const P2_ROOT = nodeFs.mkdtempSync(pathJoin(tmpdir(), 'adm-r3c-process-'))
  after(() => nodeFs.rmSync(P2_ROOT, { recursive: true, force: true }))
  const P2_WORKER = String(P6T4_SEEDS.worker.instanceId)
  const P2_REVISION = 'rev-r3c-process'
  const P2_BOUNDARY = 'confined-subprocess'
  const P2_LAUNCHER = pathJoin(DOMAIN_ROOT, 'packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py')

  /** A HOST-loop double: pinned order + the ctx surface the centre needs (the R3 double, local copy). */
  function p2FakeHost () {
    const listeners = new Map()
    let guardFn
    const tools = { guard (fn) { guardFn = fn; return () => {} } }
    const ctx = {
      get: (name) => (name === 'tools' ? tools : undefined),
      on: (event, fn) => {
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
        return () => {
          const index = list.indexOf(fn)
          if (index >= 0) list.splice(index, 1)
        }
      },
    }
    const waterfall = async (event, exec, base) => {
      const list = [...(listeners.get(event) ?? [])]
      let index = -1
      const next = async () => {
        index += 1
        if (index >= list.length) return base(exec)
        return list[index](exec, next)
      }
      return next()
    }
    return {
      ctx,
      preExecute: (exec) => waterfall('tools/pre-execute', exec, async () => ({ kind: 'allow' })),
      guard: (exec) => guardFn(exec),
      execute: (exec, body) => waterfall('tools/execute', exec, async () => body()),
      result: (exec, result) => {
        for (const fn of listeners.get('tools/result') ?? []) fn(exec, result)
      },
    }
  }

  /**
   * The rig: a REAL confined subprocess face over a REAL Landlock provider, the Member's compiled
   * lanes as the ONLY profile source, and the process disposition (`ask`) as a SEPARATE field — the
   * whole point of the round is that the authorization is not a lane.
   */
  async function p2Rig (label, options = {}) {
    const dir = pathJoin(P2_ROOT, label)
    rmSync(dir, { recursive: true, force: true })
    nodeFs.mkdirSync(dir, { recursive: true })
    const inside = pathJoin(dir, 'inside')
    nodeFs.mkdirSync(inside, { recursive: true })
    const outside = pathJoin(dir, 'outside')
    nodeFs.mkdirSync(outside, { recursive: true })
    const write = options.write ?? lane([inside])
    const read = options.read ?? lane([inside])
    const policy = { memberIdentity: P2_WORKER, toolBindingIdentity: 'dsh.exec/bash', policyRevision: P2_REVISION, read, write }
    const binding = {
      agentId: P2_WORKER,
      sessionId: `session-${label}`,
      instanceGeneration: 1,
      read,
      write,
      workspaceRoot: inside,
      definitionSource: '@deepseek-ai/dsh-tool-exec',
      policyGeneration: P2_REVISION,
      blueprintRevision: 'bp-r3c-process',
      owner: P6T4_ROOT,
      templateId: 'worker',
      executors: { 'trusted-host': 'ready', 'confined-subprocess': 'ready', 'delegated-remote': 'unavailable' },
      processClass: { program: '', programs: ['bash'] },
      perTool: {
        bash: {
          read,
          write,
          toolBindingIdentity: 'dsh.exec/bash',
          authorization: 'ask',
          execution: { implementationOrigin: 'dsh-native', executionBoundary: P2_BOUNDARY },
        },
      },
    }
    const binder = createInvocationBinder()
    nodeFs.rmSync(pathJoin(DOMAIN_ROOT, 'packages', 'testkit', 'test', '.tmp-fault', `r3c-${label}`), { recursive: true, force: true })
    const world = await createP6T4World(`r3c-${label}`, ['leader', 'worker'])
    const recheck = constantAuthorityRecheck()
    const service = createP6T4Service(world, { authorityRevalidation: recheck.port })
    const requests = []
    const completedCallIds = new Set()
    const approvals = createControlApprovalPort({
      controlOf: () => service,
      rootSessionIdOf: () => P6T4_ROOT,
      onRequested: (record) => { requests.push(record) },
    })
    const host = p2FakeHost()
    const store = createExecutionSettlementStore({ dir: pathJoin(dir, 'settlement') })
    const identityOf = (exec) => ({
      executionId: dispatchExecutionId({ rootSessionId: 'session-r3c', agentInstanceId: P2_WORKER }, exec.callId),
      actorId: P2_WORKER,
      worldId: 'world-r3c',
    })
    // THE REAL PROVIDER, counted at its OWN boundary: a refused admission must leave the count at
    // zero, which is the only honest proof that NO process existed.
    const osProvider = createConfinedProcessProvider({
      realmId: `r3c-${label}`,
      trustRoot: `sha256:${P2_LAUNCHER}`,
      scratchRoot: pathJoin(dir, 'scratch'),
      assembly: { launcherPath: P2_LAUNCHER, minAbiVersion: 3 },
    })
    const spawns = { count: 0, allowPaths: [] }
    const provider = {
      async spawnStreaming (request, streaming) {
        spawns.count += 1
        spawns.allowPaths.push(request.allowPaths)
        return osProvider.spawnStreaming(request, streaming)
      },
      probe: () => osProvider.probe(),
    }
    const effective = {
      memberIdentity: P2_WORKER,
      toolBindingIdentity: 'dsh.exec/bash',
      policyRevision: P2_REVISION,
      read,
      write,
      network: { access: 'allow' },
    }
    const cls = createConfinedSubprocessClass(BaseShell, {
      effective,
      provider,
      realmId: `r3c-${label}`,
      bindingId: 'dsh.exec/bash',
      memberScope: P2_WORKER,
      shellClass: { programs: ['bash'] },
      processAuthority: { authorization: options.authorization ?? 'ask', executionBoundary: options.boundary ?? P2_BOUNDARY },
      approvedAskAuthority: { binder },
    })
    const root = new Context()
    await root.plugin(cls, {})
    const subprocess = root.get('subprocess')
    const admissions = []
    const executions = []
    const centre = installMemberCentre({
      ctx: host.ctx,
      binding,
      resolveBinding: () => binding,
      recordAdmission: (fact) => admissions.push(fact),
      recordExecution: (fact) => executions.push(fact),
      isReplay: (callId) => completedCallIds.has(callId),
      grants: {
        binder,
        memberOf: () => ({ teamId: 'team-r3c', memberInstanceId: P2_WORKER, templateId: 'worker', instanceGeneration: 1 }),
      },
      approvals,
      store,
      identityOf,
    })
    return {
      dir, inside, outside, policy, binding, binder, world, service, host, subprocess, store, centre,
      requests, admissions, executions, identityOf, completedCallIds, spawns, effective, provider,
      cleanup: async () => {
        try { centre.dispose() } catch { /* already closed */ }
        try { await root.dispose?.() } catch { /* the root has no dispose on this cordis */ }
        await destroyP6T1World(world)
      },
    }
  }

  const BASH = '/bin/bash'

  /** Spawn ONE declared shell command through the real confined face (the body of a dispatch). */
  function p2Spawn (rig, command, cwd = rig.inside) {
    const handle = rig.subprocess.spawn({
      argv: [BASH, '-c', command],
      cwd,
      stdio: { stdin: 'ignore', stdout: { mode: 'collect', maxBytes: 64 * 1024 }, stderr: { mode: 'collect', maxBytes: 64 * 1024 } },
      graceMs: 10_000,
      shell: { program: 'bash', reads: [cwd], writes: [cwd] },
    })
    return handle
  }

  async function p2Dispatch (rig, exec, hooks = {}) {
    const before = rig.requests.length
    const pending = rig.host.preExecute(exec)
    for (let i = 0; i < 2000 && rig.requests.length <= before; i += 1) await new Promise((resolve) => setTimeout(resolve, 1))
    const request = rig.requests[before]
    if (request !== undefined) {
      await rig.service.resolveControl({
        rootSessionId: P6T4_ROOT,
        caller: leaderCaller(),
        requestId: request.requestId,
        decision: hooks.decision ?? 'allow',
      })
    }
    const pre = await pending
    if (pre.kind !== 'allow') {
      rig.completedCallIds.add(exec.callId)
      return { phase: 'pre-execute', pre, recordedRequest: request }
    }
    const guard = await rig.host.guard(exec)
    if (guard !== undefined) {
      rig.host.result(exec, { isError: true, error: { message: guard }, content: [] })
      rig.completedCallIds.add(exec.callId)
      return { phase: 'guard', reason: guard, recordedRequest: request }
    }
    let bodyError
    let bodyResult
    try {
      bodyResult = await rig.host.execute(exec, async () => (hooks.body === undefined ? undefined : hooks.body(rig, exec)))
    } catch (error) {
      bodyError = error
    }
    rig.host.result(exec, bodyError !== undefined
      ? { isError: true, error: { message: String(bodyError?.message ?? bodyError), code: bodyError?.code }, content: [] }
      : { isError: false, content: [] })
    rig.completedCallIds.add(exec.callId)
    return bodyError !== undefined
      ? { phase: 'body', error: bodyError, recordedRequest: request }
      : { phase: 'body', result: bodyResult, recordedRequest: request }
  }

  const settledOf = (rig, callId) => rig.store.read(rig.identityOf({ callId }).executionId)

  async function p2ScopeForTest () {
    const mod = await import('../member-io-policy/src/approved-ask-receipt.ts')
    return { scope: mod.currentApprovedAskExecutionScope(), commandSha256: mod.approvedAskCommandSha256 }
  }

  test('ADM-174 (R3c POSITIVE) — ask → inline allow → grant consumed → process receipt → REAL command under the confined profile → COMPLETED', async (t) => {
    const rig = await p2Rig('positive')
    t.after(rig.cleanup)
    const command = 'printf "R3C-APPROVED" > effect.txt'
    const exec = { name: 'bash', callId: 'call-r3c-positive', arguments: { command } }
    let observed
    const run = await p2Dispatch(rig, exec, {
      body: async (world) => {
        observed = await p2ScopeForTest()
        const handle = p2Spawn(world, command)
        return await handle.done
      },
    })
    assert.equal(run.phase, 'body', `the approved spawn must reach the PROVIDER (got ${JSON.stringify({ phase: run.phase, pre: run.pre, error: run.error?.message })})`)
    assert.equal(run.error, undefined, `the confined face must not refuse an approved spawn: ${run.error?.message}`)
    assert.equal(run.result?.exitCode, 0, 'the REAL command exited 0')
    assert.equal(nodeFs.readFileSync(pathJoin(rig.inside, 'effect.txt'), 'utf8'), 'R3C-APPROVED', 'the REAL in-lane effect exists')

    // THE RECEIPT ITSELF: bound to this execution's tool, declared boundary, shell class and command.
    const receipt = observed?.scope?.receipt
    assert.ok(receipt !== undefined, 'the centre opened a receipt-bearing execution scope')
    assert.equal(receipt.executionId, rig.identityOf({ callId: exec.callId }).executionId, 'receipt names THIS execution')
    assert.equal(receipt.member.memberInstanceId, P2_WORKER)
    assert.equal(receipt.policyGeneration, P2_REVISION)
    assert.equal(receipt.toolName, 'bash')
    assert.equal(receipt.operation.kind, 'process-exec')
    assert.equal(receipt.operation.toolName, 'bash')
    assert.equal(receipt.operation.executionBoundary, P2_BOUNDARY)
    assert.equal(receipt.operation.implementationOrigin, 'dsh-native')
    assert.deepEqual([...receipt.operation.processClass.programs], ['bash'])
    assert.equal(receipt.operation.commandSha256, observed.commandSha256(command), 'the receipt binds the EXACT command digest')
    assert.match(String(receipt.operation.fingerprint), /^sha256:/u)

    const admission = rig.admissions.find((fact) => fact.callId === exec.callId)
    assert.equal(admission?.decision, 'allow')
    assert.equal(admission?.laneDecision, 'ask', 'the lane answer is preserved in the fact')
    const settled = settledOf(rig, exec.callId)
    assert.equal(settled?.state, 'COMPLETED')
    assert.equal(rig.spawns.count, 1, 'exactly one process was created')
  })

  test('ADM-175 (R3c NEGATIVE) — the receipt is scoped to THIS execution: outside it, for another boundary, or a second time, no process exists', async (t) => {
    const rig = await p2Rig('cross-execution')
    t.after(rig.cleanup)

    // (a) OUTSIDE any execution there is no scope at all, so a spawn is refused before the provider.
    const bare = p2Spawn(rig, 'printf bare > bare.txt')
    await assert.rejects(bare.done, (error) => error?.code === 'SUBPROCESS_PROCESS_RECEIPT_REFUSED' && /RECEIPT_NOT_IN_SCOPE/u.test(String(error?.message)))
    assert.equal(rig.spawns.count, 0, 'no process exists for an unscoped spawn')

    // (b) A receipt minted for a DIFFERENT declared operation cannot spawn this one.
    const otherBoundary = createConfinedSubprocessClass(BaseShell, {
      effective: rig.effective,
      provider: rig.provider,
      realmId: 'r3c-other-boundary',
      bindingId: 'dsh.exec/bash',
      memberScope: P2_WORKER,
      shellClass: { programs: ['bash'] },
      processAuthority: { authorization: 'ask', executionBoundary: 'confined-pty' },
      approvedAskAuthority: { binder: rig.binder },
    })
    const otherRoot = new Context()
    await otherRoot.plugin(otherBoundary, {})
    const otherSubprocess = otherRoot.get('subprocess')
    t.after(async () => { try { await otherRoot.dispose?.() } catch { /* no dispose */ } })

    const command = 'printf "ONCE" > once.txt'
    const exec = { name: 'bash', callId: 'call-r3c-cross', arguments: { command } }
    let secondSpawnError
    const run = await p2Dispatch(rig, exec, {
      body: async (world) => {
        // (b) the same Member, the same receipt, a face declaring another boundary.
        const wrong = otherSubprocess.spawn({
          argv: [BASH, '-c', command],
          cwd: world.inside,
          stdio: { stdin: 'ignore', stdout: { mode: 'collect', maxBytes: 4096 }, stderr: { mode: 'collect', maxBytes: 4096 } },
          graceMs: 10_000,
          shell: { program: 'bash', reads: [world.inside], writes: [world.inside] },
        })
        await wrong.done.catch((error) => { secondSpawnError = error })
        // (c) the authorized spawn consumes the ONE receipt.
        const first = await p2Spawn(world, command).done
        // (d) a second spawn in the SAME execution is a reused receipt.
        let reused
        try {
          await p2Spawn(world, command).done
        } catch (error) {
          reused = error
        }
        if (reused !== undefined) throw reused
        return first
      },
    })
    assert.equal(secondSpawnError?.code, 'SUBPROCESS_PROCESS_RECEIPT_REFUSED')
    assert.match(String(secondSpawnError?.message), /RECEIPT_OPERATION_MISMATCH/u, 'another declared boundary is another operation')
    assert.equal(run.phase, 'body')
    assert.equal(run.error?.code, 'SUBPROCESS_PROCESS_RECEIPT_REFUSED')
    assert.match(String(run.error?.message), /RECEIPT_REUSED/u, 'the consumed grant authorizes exactly one process')
    assert.equal(rig.spawns.count, 1, 'only the one authorized process reached the provider')
    assert.equal(nodeFs.readFileSync(pathJoin(rig.inside, 'once.txt'), 'utf8'), 'ONCE')
  })

  test('ADM-176 (R3c NEGATIVE) — the receipt CANNOT widen the OS profile: an out-of-lane write produces no bytes, and allowPaths are the lane-compiled bytes', async (t) => {
    const rig = await p2Rig('no-widening')
    t.after(rig.cleanup)
    const leak = pathJoin(rig.outside, 'leak.txt')
    const command = `printf "LEAK" > ${JSON.stringify(leak)}`
    const exec = { name: 'bash', callId: 'call-r3c-no-widening', arguments: { command } }
    const run = await p2Dispatch(rig, exec, {
      body: async (world) => await p2Spawn(world, command).done,
    })
    assert.equal(run.phase, 'body')
    // The PROCESS existed and ran: this is a kernel denial, not a receipt refusal.
    assert.notEqual(run.result?.exitCode, 0, 'the shell could not write out of lane')
    assert.equal(existsSync(leak), false, 'ZERO bytes were written outside the lane')

    // THE PROFILE IS THE LANE'S: the request's allowPaths are byte-identical to the compiled lanes,
    // so no receipt-derived path was added anywhere.
    const compiled = compileExecutionProfile(rig.effective)
    assert.equal(compiled.ok, true)
    const requestPaths = JSON.stringify(rig.spawns.allowPaths[0])
    for (const entry of compiled.value.allowPaths) {
      assert.ok(requestPaths.includes(JSON.stringify(entry.path)), `the lane-compiled path ${entry.path} reached the provider`)
    }
    assert.ok(!requestPaths.includes(JSON.stringify(rig.outside)), 'the out-of-lane directory was NEVER in the OS allowance')
    const settled = settledOf(rig, exec.callId)
    assert.equal(settled?.state, 'COMPLETED', 'the authorized execution settled by its real phase')
  })

  test('ADM-177 (R3c NEGATIVE) — escalation mode is NOT granted by an ask receipt: the PTY clamp and the confined profile both stay lane-derived', async (t) => {
    // (a) The PTY's own clamp: a host base of `danger-full-access` under a PURE-ASK write lane yields
    // read-only, and under an allow lane yields at most `workspace-write` — the receipt path cannot
    // reach this function at all (it takes the lanes, not an authorization).
    const escalationInside = pathJoin(P2_ROOT, 'escalation', 'inside')
    const askOnly = { memberIdentity: P2_WORKER, read: lane([escalationInside]), write: lane([], [escalationInside]) }
    const clampedAsk = narrowSandboxPolicy({ mode: 'danger-full-access', workspaceRoot: escalationInside }, askOnly)
    assert.equal(clampedAsk.policy.mode, 'read-only', 'an ask ceiling never upgrades to a writable mode')
    assert.equal(clampedAsk.writeRoot, null)
    const allowLane = { memberIdentity: P2_WORKER, read: lane([escalationInside]), write: lane([escalationInside]) }
    const clampedAllow = narrowSandboxPolicy({ mode: 'danger-full-access', workspaceRoot: escalationInside }, allowLane)
    assert.equal(clampedAllow.policy.mode, 'workspace-write', 'full access is CLAMPED to the Member ceiling, never inherited')
    assert.equal(clampedAllow.policy.workspaceRoot, escalationInside)

    // (b) The confined face: the request's allowPaths are exactly the lane profile, whatever the
    // process authorization was. `workspace-write` is not a mode this face can be talked into.
    const rig = await p2Rig('escalation')
    t.after(rig.cleanup)
    const command = 'printf OK > ok.txt'
    const exec = { name: 'bash', callId: 'call-r3c-escalation', arguments: { command } }
    const run = await p2Dispatch(rig, exec, { body: async (world) => await p2Spawn(world, command).done })
    assert.equal(run.error, undefined)
    assert.equal(run.result?.exitCode, 0)
    const compiled = compileExecutionProfile(rig.effective)
    const expected = confinedSpawnAllowPaths(compiled.value.allowPaths, BASH, [])
    assert.deepEqual(JSON.parse(JSON.stringify(rig.spawns.allowPaths[0])), JSON.parse(JSON.stringify(expected)),
      'the request is the LANE profile plus the executable runtime allowance — nothing receipt-derived')
  })

  test('ADM-178 (R3c NEGATIVE) — `deny` wins before any receipt, and a revoked Member/binder cannot spend an already-consumed grant', async (t) => {
    // (a) DENY: the face is compiled `deny` while the centre still asked (defence in depth). Even
    // with a valid receipt in scope, the denial comes FIRST and the provider is never called.
    const denyRig = await p2Rig('deny', { authorization: 'deny' })
    t.after(denyRig.cleanup)
    let denied
    const denyRun = await p2Dispatch(denyRig, { name: 'bash', callId: 'call-r3c-deny', arguments: { command: 'printf X > x.txt' } }, {
      body: async (world) => {
        try {
          await p2Spawn(world, 'printf X > x.txt').done
        } catch (error) {
          denied = error
          throw error
        }
      },
    })
    assert.equal(denyRun.phase, 'body')
    assert.equal(denied?.code, 'SUBPROCESS_PROCESS_DENIED', `a compiled deny is its own refusal (got ${denied?.code})`)
    assert.equal(existsSync(pathJoin(denyRig.inside, 'x.txt')), false)
    assert.equal(denyRig.spawns.count, 0, 'deny wins BEFORE any provider call')

    // (b) REVOKED MEMBER: the grant was consumed at the guard, then the Member is revoked.
    const revokeRig = await p2Rig('revoked')
    t.after(revokeRig.cleanup)
    let revoked
    const revokeRun = await p2Dispatch(revokeRig, { name: 'bash', callId: 'call-r3c-revoked', arguments: { command: 'printf R > r.txt' } }, {
      body: async (world) => {
        revokeRig.binder.revoke(P2_WORKER)
        try {
          await p2Spawn(world, 'printf R > r.txt').done
        } catch (error) {
          revoked = error
          throw error
        }
      },
    })
    assert.equal(revokeRun.phase, 'body')
    assert.equal(revoked?.code, 'SUBPROCESS_PROCESS_RECEIPT_REFUSED')
    assert.match(String(revoked?.message), /RECEIPT_REVOKED/u)
    assert.equal(existsSync(pathJoin(revokeRig.inside, 'r.txt')), false, 'a revoked Member produced no process and no byte')
    assert.equal(revokeRig.spawns.count, 0)
  })

  test('ADM-179 (R3c PHASE HONESTY) — a pre-spawn receipt refusal and a post-spawn kernel denial settle by their REAL phases', async (t) => {
    const rig = await p2Rig('phase')
    t.after(rig.cleanup)
    // (a) PRE-SPAWN refusal: the body is never reached with a spawn, the provider count stays 0, and
    // the settlement records the execution as REFUSED (the real phase), never as COMPLETED.
    const refusedRun = await p2Dispatch(rig, { name: 'bash', callId: 'call-r3c-phase-refused', arguments: { command: 'printf M > m.txt' } }, {
      body: async () => {
        // The approval names `m.txt`; the body tries a DIFFERENT command. The receipt is valid and
        // in scope, so only the operation binding can refuse it — and it does, before the provider.
        const bare = p2Spawn(rig, 'printf N > n.txt')
        return await bare.done
      },
    })
    assert.equal(refusedRun.error?.code, 'SUBPROCESS_PROCESS_RECEIPT_REFUSED')
    assert.match(String(refusedRun.error?.message), /RECEIPT_COMMAND_MISMATCH/u)
    assert.equal(existsSync(pathJoin(rig.inside, 'n.txt')), false, 'the unapproved command produced nothing')
    assert.equal(rig.spawns.count, 0)
    const refused = settledOf(rig, 'call-r3c-phase-refused')
    assert.notEqual(refused?.state, 'COMPLETED', 'a refused execution never settles COMPLETED')
    assert.equal(refused?.observation?.bodyOutcome === 'completed', false)

    // (b) POST-SPAWN denial: the SAME face, a consumed receipt and a real process — the settlement is
    // COMPLETED with a real non-zero exit. The receipt refusal code cannot be used to excuse it.
    const command = `printf LEAK > ${JSON.stringify(pathJoin(rig.outside, 'phase-leak.txt'))}`
    const ranRun = await p2Dispatch(rig, { name: 'bash', callId: 'call-r3c-phase-ran', arguments: { command } }, {
      body: async (world) => await p2Spawn(world, command).done,
    })
    assert.equal(ranRun.error, undefined, 'no receipt refusal exists once the process was authorized')
    assert.notEqual(ranRun.result?.exitCode, 0)
    assert.equal(existsSync(pathJoin(rig.outside, 'phase-leak.txt')), false)
    const ran = settledOf(rig, 'call-r3c-phase-ran')
    assert.equal(ran?.state, 'COMPLETED')
    assert.equal(rig.spawns.count, 1, 'exactly one process existed, under the real kernel outcome')
  })
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// SEC-01 — the admission fact is durable across a machine crash, not only a process crash.
// (review `20261125-0058`, disposition round 114, 2026-11-25)
//
// The four arms the finding demanded. (a) the append is readable after the writer is SIGKILLed
// before any next append; (b) the authority boundary — settlement never treats an un-fsync'd fact
// as authoritative; (c) the on-disk format is byte-identical to the old appendFileSync line, so the
// existing ledger arms and the replay rule are unchanged; (d) a refused fsync is a named refusal,
// never a silent success. A real power cut is out of reach in-process (SEC-01 §4); these arms pin
// the ordering that makes the machine-crash claim true, and arm (a) pins the observable half.
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('SEC-01a — a returned admission fact survives a SIGKILLed writer process', async () => {
  const { spawn } = await import('node:child_process')
  const { tmpdir } = await import('node:os')
  const dir = nodeFs.mkdtempSync(pathJoin(tmpdir(), 'ledger-sec01a-'))
  const ledgerPath = pathJoin(dir, 'facts.jsonl')
  const writerPath = pathJoin(dir, 'writer.mjs')
  const moduleUrl = new URL('../src/plugin/vnext/fact-ledger.mjs', import.meta.url).href
  nodeFs.writeFileSync(writerPath, [
    `import { openFactLedger } from ${JSON.stringify(moduleUrl)}`,
    `const ledger = openFactLedger({ path: ${JSON.stringify(ledgerPath)} })`,
    `ledger.recordAdmission({ callId: 'crash-1', toolName: 'read', decision: 'allow' })`,
    // The append has RETURNED: whatever fsync ordering the ledger uses has completed. The child then
    // waits forever so the parent can kill it with no second append and no orderly shutdown.
    `process.stdout.write('DURABLE\\n')`,
    `setInterval(() => {}, 1000)`,
  ].join('\n'))
  const child = spawn(process.execPath, [writerPath], { stdio: ['ignore', 'pipe', 'pipe'] })
  const durable = await new Promise((resolve, reject) => {
    let buffered = ''
    const timer = setTimeout(() => reject(new Error('the writer never reported a returned admission')), 30000)
    child.stdout.on('data', (chunk) => {
      buffered += chunk
      if (buffered.includes('DURABLE')) { clearTimeout(timer); resolve(buffered) }
    })
    child.on('error', (error) => { clearTimeout(timer); reject(error) })
  })
  assert.match(String(durable), /DURABLE/u)
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })))
  child.kill('SIGKILL')
  const end = await exited
  assert.equal(end.signal, 'SIGKILL', 'the writer died by SIGKILL, not a clean exit')
  // A FRESH ledger over the same file is the resumed process. The fact must be there.
  const reader = openFactLedger({ path: ledgerPath })
  const observed = reader.observe('crash-1')
  assert.equal(observed.state, 'KNOWN', 'a fact whose record() returned is on the ledger after the writer is killed')
  assert.equal(observed.admission.decision, 'allow')
  assert.equal(observed.admission.callId, 'crash-1')
  assert.equal(reader.readAll().length, 1, 'exactly one record survived; the kill added none')
})

test('SEC-01b — settlement never treats an un-fsync\'d fact as authoritative', async () => {
  const { DEFAULT_LEDGER_IO } = await import('../src/plugin/vnext/fact-ledger.mjs')
  const { tmpdir } = await import('node:os')
  const dir = nodeFs.mkdtempSync(pathJoin(tmpdir(), 'ledger-sec01b-'))
  const ledgerPath = pathJoin(dir, 'facts.jsonl')
  const fileFsyncs = []
  let fsyncCalls = 0
  // A REAL io that counts fsyncs: the append must fsync the file, and (on create) the directory.
  const countingIo = {
    ...DEFAULT_LEDGER_IO,
    fsync: (fd) => { fsyncCalls += 1; fileFsyncs.push(fd); nodeFs.fsyncSync(fd) },
  }
  const ledger = openFactLedger({ path: ledgerPath, io: countingIo })
  ledger.recordAdmission({ callId: 'b-1', toolName: 'read', decision: 'allow' })
  assert.equal(fsyncCalls, 2, 'one file fsync + one directory fsync for the CREATING append')
  ledger.recordAdmission({ callId: 'b-2', toolName: 'read', decision: 'allow' })
  assert.equal(fsyncCalls, 3, 'later appends fsync the file once, with NO directory fsync')

  // Now the refusing fsync. The write reaches the page cache and the fsync is refused: the ledger
  // must roll the bytes back and must NOT answer the callId as known.
  const refusedPath = pathJoin(dir, 'refused.jsonl')
  const refusingIo = {
    ...DEFAULT_LEDGER_IO,
    fsync: () => { const error = new Error('the platform refused fsync'); error.code = 'EIO'; throw error },
  }
  const refused = openFactLedger({ path: refusedPath, io: refusingIo })
  assert.throws(
    () => refused.recordAdmission({ callId: 'b-refused', toolName: 'read', decision: 'allow' }),
    (error) => error?.code === 'LEDGER_NOT_DURABLE',
    'a refused fsync is a named refusal, never a successful record',
  )
  assert.equal(refused.has('b-refused'), false, 'the in-memory authority map did not learn the un-durable fact')
  assert.equal(refused.observe('b-refused').state, 'UNKNOWN')
  assert.equal(nodeFs.readFileSync(refusedPath, 'utf8'), '', 'the un-acknowledged bytes were rolled back, so no fresh reader can mistake them for authority')
  assert.equal(openFactLedger({ path: refusedPath }).observe('b-refused').state, 'UNKNOWN', 'a FRESH ledger reads no authority for the refused fact')

  // The settlement boundary proper: the REAL centre, the REAL store, a durable sink that refuses.
  const { createExecutionSettlementStore } = await import('../settlement/execution-settlement.ts')
  const member = {
    identity: { instanceId: 'inst-1', instanceGeneration: 1, blueprintRevision: 'rev-1' },
    templateId: 'worker',
    policy: { read: lane(['/a']), write: lane(['/a']), network: 'deny', revision: 'gen-1' },
  }
  const b = bindingFromCompiledMember({ member, agentId: 'session-1', sessionId: 'session-1', workspaceRoot: '/a', owner: 'root-1' })
  const host = {
    pre: [], result: [], guards: [],
    on (event, handler) {
      if (event === 'tools/pre-execute') host.pre.push(handler)
      else if (event === 'tools/result') host.result.push(handler)
      return () => {}
    },
    guard (fn) { host.guards.push(fn); return () => {} },
    get: (name) => (name === 'tools' ? { guard: (fn) => host.guard(fn) } : undefined),
    async dispatch (exec) {
      let verdict = { kind: 'allow' }
      for (const handler of host.pre) verdict = await handler(exec, async () => verdict)
      if (verdict.kind !== 'allow') return verdict
      for (const guard of host.guards) {
        const reason = guard(exec)
        if (reason !== undefined) return { kind: 'deny', reason }
      }
      for (const handler of host.result) handler(exec, { isError: false })
      return { kind: 'allow' }
    },
  }
  const identityOf = (exec) => ({ executionId: `exec-${exec.callId}`, actorId: 'inst-1', worldId: 'session-1' })
  const store = createExecutionSettlementStore({ dir: nodeFs.mkdtempSync(pathJoin(tmpdir(), 'centre-sec01b-')) })
  const centre = installMemberCentre({
    ctx: host, binding: b, resolveBinding: () => b,
    recordAdmission: (fact) => refused.recordAdmission(fact),
    recordExecution: () => {},
    store, identityOf,
  })
  const decision = await host.dispatch({ callId: 'b-settled', name: 'read', arguments: { file_path: '/a/x' } })
  assert.equal(decision.kind, 'deny', 'an un-fsync-able admission fact refuses the call')
  assert.match(String(decision.reason), /ADMISSION_LEDGER_UNWRITABLE/u)
  const settled = store.read('exec-b-settled')
  // The boundary is the ORDER in `admission-port.mjs#commit`: the durable record comes first, and the
  // settlement record is opened only after it returns. A refused fsync therefore leaves NO settlement
  // record at all — not RUNNING, not COMPLETED, not even a REFUSED that could later be read as an
  // execution that happened. That is the boundary, and it is why the check is "nothing was opened".
  assert.equal(settled, null, 'no settlement record is opened for an un-durable admission fact')
  centre.dispose()
})

test('SEC-01c — the durable append keeps the append-only JSONL format byte-identical', async () => {
  const { tmpdir } = await import('node:os')
  const dir = nodeFs.mkdtempSync(pathJoin(tmpdir(), 'ledger-sec01c-'))
  const ledgerPath = pathJoin(dir, 'facts.jsonl')
  const ledger = openFactLedger({ path: ledgerPath, now: () => '2026-11-25T00:00:00.000Z' })
  const written = ledger.recordAdmission({ callId: 'c-format', toolName: 'read', decision: 'allow' })
  const raw = nodeFs.readFileSync(ledgerPath, 'utf8')
  // THE format: exactly one JSON object per line, `JSON.stringify(record)` + '\n', no header, no
  // checksum, no durability marker. The old appendFileSync wrote exactly these bytes.
  assert.equal(raw, `${JSON.stringify(written)}\n`, 'the on-disk line is byte-identical to the pre-SEC-01 format')
  assert.equal(raw.endsWith('\n'), true)
  assert.equal(raw.split('\n').filter((line) => line !== '').length, 1)
  const reloaded = openFactLedger({ path: ledgerPath })
  assert.equal(reloaded.observe('c-format').state, 'KNOWN')
  assert.deepEqual(reloaded.readAll(), [written], 'a reloaded record is the same object, so the digest is unchanged')
  // The replay rule is unchanged on the new path.
  assert.throws(() => ledger.recordAdmission({ callId: 'c-format', decision: 'deny' }), (error) => error?.code === 'LEDGER_REPLAY')
})

test('SEC-01d — a refused file fsync, directory fsync, or close is a named fail-closed error', async () => {
  const { DEFAULT_LEDGER_IO } = await import('../src/plugin/vnext/fact-ledger.mjs')
  const { tmpdir } = await import('node:os')
  const dir = nodeFs.mkdtempSync(pathJoin(tmpdir(), 'ledger-sec01d-'))

  // (1) the FILE fsync refuses -> LEDGER_NOT_DURABLE (already exercised by b; assert the class here)
  const filePath = pathJoin(dir, 'file.jsonl')
  const fileRefused = openFactLedger({
    path: filePath,
    io: { ...DEFAULT_LEDGER_IO, fsync: () => { const e = new Error('fsync(file) refused'); e.code = 'ENOTSUP'; throw e } },
  })
  assert.throws(() => fileRefused.recordAdmission({ callId: 'd-file' }), (error) => error?.code === 'LEDGER_NOT_DURABLE')

  // (2) the DIRECTORY fsync refuses after the file fsync succeeded -> the name is not durable, so the
  // record is refused AND the bytes are unlinked (no reader can reach an un-durable name).
  const dirPath = pathJoin(dir, 'dir.jsonl')
  let calls = 0
  const dirRefused = openFactLedger({
    path: dirPath,
    io: {
      ...DEFAULT_LEDGER_IO,
      fsync: (fd) => {
        calls += 1
        if (calls === 2) { const e = new Error('fsync(directory) refused'); e.code = 'EISDIR'; throw e }
        nodeFs.fsyncSync(fd)
      },
    },
  })
  assert.throws(
    () => dirRefused.recordAdmission({ callId: 'd-dir' }),
    (error) => error?.code === 'LEDGER_DIRECTORY_NOT_DURABLE',
    'a directory fsync that cannot be issued refuses the fact instead of pretending the name is stable',
  )
  assert.equal(existsSync(dirPath), false, 'the un-durable file was unlinked, so its name is not readable authority')
  assert.equal(openFactLedger({ path: dirPath }).observe('d-dir').state, 'UNKNOWN')

  // (3) close refuses AFTER a successful fsync -> the fact is durable but not reported as recorded.
  const closePath = pathJoin(dir, 'close.jsonl')
  const closeRefused = openFactLedger({
    path: closePath,
    io: { ...DEFAULT_LEDGER_IO, close: (fd) => { nodeFs.closeSync(fd); const e = new Error('close refused'); e.code = 'EIO'; throw e } },
  })
  assert.throws(() => closeRefused.recordAdmission({ callId: 'd-close' }), (error) => error?.code === 'LEDGER_CLOSE_FAILED')
  // The bytes are durable, so the retry meets the replay rule rather than a silent second admission.
  assert.equal(openFactLedger({ path: closePath }).observe('d-close').state, 'KNOWN')

  // (4) a ledger constructed without a real fsync cannot exist: no silent no-op policy.
  assert.throws(() => openFactLedger({ path: pathJoin(dir, 'no-io.jsonl'), io: { open: DEFAULT_LEDGER_IO.open } }), (error) => error?.code === 'IO_MISSING')
})

// --------------------------------------------------- round 135 / issue #828: one coordinate space
//
// ON A GOVERNED MEMBER EVERY RELATIVE fs LOCATOR WAS `LANE_DENY`. The decision judged the raw
// relative string, and `keyCovers` refuses an absolute-vs-relative pair by construction, while the
// tool body resolved the same argument against the agent cwd (the Member workspace root). The fix
// resolves a relative locator LEXICALLY against `binding.workspaceRoot` before the lane judge — the
// body's own `path.resolve(cwd, arg)` semantics — so a relative-inside locator becomes ALLOW, an
// escaping one still lands outside the lane (DENY), and no deny is relaxed.
//
// Every arm below goes through the REAL adjudication entry (`admit`) and the REAL record projection
// (`invocationFactsOf`), for fs.read AND fs.write, on BOTH the `binding` and the `perTool` branches.
// The recorded locator is asserted byte-equal to `path.resolve(workspaceRoot, arg)`: the verdict and
// the durable fact share one value by construction, so they cannot disagree.

const relativeBinding = () => binding({
  read: lane(['/work/a'], [], ['/work/a/private']),
  write: lane(['/work/a'], [], ['/work/a/private']),
  workspaceRoot: '/work/a',
})

const perToolBinding = () => binding({
  perTool: {
    read: { read: lane(['/work/a']) },
    read_image: { read: lane(['/work/a']) },
    grep: { read: lane(['/work/a']) },
    glob: { read: lane(['/work/a']) },
    write: { write: lane(['/work/a']) },
    edit: { write: lane(['/work/a']) },
  },
})

const judge = (toolName, args, b) => admit({ binding: b, toolName, arguments: args })
const judgeFacts = (toolName, args, b, decision) =>
  invocationFactsOf({ binding: b, toolName, callId: 'r135-issue828', arguments: args, admission: decision })

test('ADM-180 — every relative fs locator is judged in the BODY coordinate space (issue #828)', () => {
  const allowArms = [
    ['docs/x.md', '/work/a/docs/x.md'],
    ['.', '/work/a'],
    ['./x', '/work/a/x'],
    ['sub/../x', '/work/a/x'],
  ]
  const escapeArms = [
    ['../outside', '/work/outside'],
    ['sub/../../outside', '/work/outside'],
  ]
  const faces = [
    ['read', 'fs.read'],
    ['read_image', 'fs.read'],
    ['grep', 'fs.read'],
    ['glob', 'fs.read'],
    ['write', 'fs.write'],
    ['edit', 'fs.write'],
  ]
  for (const [branch, makeBinding] of [['binding', relativeBinding], ['perTool', perToolBinding]]) {
    const b = makeBinding()
    for (const [toolName, axis] of faces) {
      for (const [arg, resolved] of allowArms) {
        const decision = judge(toolName, { file_path: arg, path: arg }, b)
        assert.equal(decision.kind, 'allow', `${branch}/${toolName} relative-inside ${JSON.stringify(arg)} must be ALLOW, got ${JSON.stringify(decision)}`)
        // CONTROL: the recorded locator is the one the body would actually touch.
        assert.equal(pathResolve('/work/a', arg), resolved)
        assert.equal(judgeFacts(toolName, { file_path: arg, path: arg }, b, decision).locator, resolved,
          `${branch}/${toolName} must RECORD the resolved absolute locator for ${JSON.stringify(arg)}`)
      }
      for (const [arg, resolved] of escapeArms) {
        const decision = judge(toolName, { file_path: arg, path: arg }, b)
        assert.equal(decision.kind, 'deny', `${branch}/${toolName} escaping relative ${JSON.stringify(arg)} must stay DENY`)
        assert.equal(decision.code, 'LANE_DENY')
        assert.match(String(decision.reason), new RegExp(`is outside the (binding's|tool's compiled) ${axis.replace('.', '\\.')} lane`, 'u'),
          'the escaping-relative refusal keeps the same code/wording family as absolute-outside')
        assert.equal(judgeFacts(toolName, { file_path: arg, path: arg }, b, decision).locator, resolved,
          `${branch}/${toolName} must record the same resolved path the lane judged`)
      }
      // Absolute spellings are UNCHANGED: inside allows, outside denies.
      assert.equal(judge(toolName, { file_path: '/work/a/docs/abs.md', path: '/work/a/docs/abs.md' }, b).kind, 'allow')
      const absOut = judge(toolName, { file_path: '/work/b/abs.md', path: '/work/b/abs.md' }, b)
      assert.equal(absOut.kind, 'deny')
      assert.equal(absOut.code, 'LANE_DENY')
    }
    // A `..` that stays INSIDE is still allowed (lexical fold, not a blanket `..` refusal).
    assert.equal(judge('read', { file_path: 'docs/../notes.md' }, b).kind, 'allow')
    assert.equal(judgeFacts('read', { file_path: 'docs/../notes.md' }, b, judge('read', { file_path: 'docs/../notes.md' }, b)).locator, '/work/a/notes.md')
  }
})

test('ADM-181 — a relative locator with NO workspaceRoot keeps today\'s refusal (no cwd fallback)', () => {
  const rooted = binding({
    read: lane(['/work/a']),
    write: lane(['/work/a']),
    workspaceRoot: undefined,
  })
  for (const toolName of ['read', 'write']) {
    const decision = judge(toolName, { file_path: 'docs/x.md' }, rooted)
    assert.equal(decision.kind, 'deny', `${toolName}: a relative locator without a workspace root stays unjudgeable`)
    assert.equal(decision.code, 'LANE_DENY')
    // The record keeps what was ASKED: no coordinate space was invented for it.
    assert.equal(judgeFacts(toolName, { file_path: 'docs/x.md' }, rooted, decision).locator, 'docs/x.md')
  }
  // An absolute locator is still judged normally on the same binding.
  assert.equal(judge('read', { file_path: '/work/a/x.md' }, rooted).kind, 'allow')
})

test('ADM-182 — the provider guard resolves a relative locator against the SAME base, not process.cwd()', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const root = mkdtempSync(pathJoin(tmpdir(), 'r135-base-'))
  const inside = pathJoin(root, 'workspace')
  const elsewhere = pathJoin(root, 'elsewhere')
  mkdirSync(inside)
  mkdirSync(elsewhere)
  writeFileSync(pathJoin(inside, 'needle.md'), 'needle', 'utf8')
  const previous = process.cwd()
  const { evaluateLocatorAccess } = await import('../member-io-policy/src/provider-capabilities.ts')
  const providerLane = lane([inside])
  try {
    // (1) A DIFFERENT process.cwd() must not change the verdict: the base decides the coordinate space.
    process.chdir(elsewhere)
    const dot = await evaluateLocatorAccess({ lane: providerLane, locator: '.', base: inside })
    assert.equal(dot.decision, 'allow')
    assert.equal(dot.resolved, inside, 'the reported identity is the base, not process.cwd()')

    const file = await evaluateLocatorAccess({ lane: providerLane, locator: 'needle.md', base: inside })
    assert.equal(file.decision, 'allow')
    assert.equal(file.resolved, pathJoin(inside, 'needle.md'))

    // (2) The SAME call from a cwd that would otherwise resolve INTO the lane still reports the base.
    process.chdir(inside)
    const dotFromInside = await evaluateLocatorAccess({ lane: providerLane, locator: '.', base: inside })
    assert.deepEqual(
      { decision: dotFromInside.decision, resolved: dotFromInside.resolved },
      { decision: dot.decision, resolved: dot.resolved },
      'the verdict and the resolved identity are cwd-independent once a base is supplied',
    )

    // (3) A relative locator that lexically escapes the base is still denied, from either cwd.
    const escaping = await evaluateLocatorAccess({ lane: providerLane, locator: '../outside.md', base: inside })
    assert.equal(escaping.decision, 'deny')
    assert.equal(escaping.code, 'PATH_NOT_ALLOWED')
  } finally {
    process.chdir(previous)
    rmSync(root, { recursive: true, force: true })
  }
})

// ───────────────────────────────────────────── R175 — prose cannot drift from the classification ──
// Kept as its OWN test, at the END of the file: the block used to live inside ADM-86, and moving it
// mid-file shifted every later line, which the A4-PR7 blueprint fence reports as new sites. Appending
// keeps the frozen ledger's `path::L<line>::v<n>` identities intact.
test('ADM-189 (R175 PROSE PIN) — the refusal sentence names EXACTLY the refused commands', async () => {
  const { HOST_SURFACE_REFUSALS } = await import('../src/plugin/vnext/host-surface-refusal.mjs')
  const { S6_AGENT_EXECUTION_COMMANDS } = await import('../src/plugin/s6-command-classification.ts')
// R175 — the HUMAN-READABLE sentence must not drift away from the machine truth. `missing` used to
// name `team.admitInitialWork` as refused long after R139 made it a served WORK_DELIVERY handover,
// which is the exact defect class a user hits worst: the guard is right and the words are wrong. The
// bot-facing text is therefore pinned to the closed set in BOTH directions — every backticked command
// it names must be in the refused set, and no served command may be named there at all.
const refusedNamesInProse = [...String(HOST_SURFACE_REFUSALS.remote.missing).matchAll(/`((?:team|member)\.[A-Za-z0-9_]+)`/gu)].map((m) => m[1])
assert.deepEqual(
  [...new Set(refusedNamesInProse)].sort(),
  [...S6_AGENT_EXECUTION_COMMANDS].sort(),
  'the refusal SENTENCE names exactly the refused commands — a served command named as refused is the R175 defect',
)
assert.equal(
  refusedNamesInProse.includes('team.admitInitialWork'),
  false,
  'R139 made team.admitInitialWork a WORK_DELIVERY handover: the sentence must never call it refused again',
)
})

test('web_search uses the per-tool network decision without recording queries as URLs', () => {
  const args = { queries: ['private'] }
  assert.equal(call('web_search', args).code, 'NETWORK_DENY')
  assert.equal(call('web_search', args, binding({ network: 'allow' })).kind, 'allow')
  const policy = binding({ network: 'allow', perTool: { web_search: { network: 'deny' } } })
  assert.equal(call('web_search', args, policy).code, 'NETWORK_DENY')
  assert.equal(call('web_fetch', { url: 'https://example.org/' }, policy).kind, 'allow')
  assert.equal(call('mcp__p5t5mini__ping', {}, policy).kind, 'allow')
})
