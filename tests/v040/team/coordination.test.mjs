/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"coordination","evidence":["test:pass"],"tests":[["v040-r52-coord-1","registers six coordination tools with rc31 parameter schemas","Check Team tool input and service boundaries when the coordinator registers six coordination tools with rc31 parameter schemas"],["v040-r52-coord-2","omits tools whose callbacks are missing or null","Check Team tool input and service boundaries when the coordinator omits tools whose callbacks are missing or null"],["v040-r52-coord-3","rejects malformed member creation inputs before calling hire","Check Team tool input and service boundaries when the coordinator rejects malformed member creation inputs before calling hire"],["v040-r52-coord-4","creates a member with the template preserved verbatim","Check Team tool input and service boundaries when the coordinator creates a member with the template preserved verbatim"],["v040-r52-coord-5","delegates asynchronously by default and forwards call context","Check Team tool input and service boundaries when the coordinator delegates asynchronously by default and forwards call context"],["v040-r52-coord-6","honors explicit delegation modes and rejects invalid modes","Check Team tool input and service boundaries when the coordinator honors explicit delegation modes and rejects invalid modes"],["v040-r52-coord-7","collects work with only the work identifier","Check Team tool input and service boundaries when the coordinator collects work with only the work identifier"],["v040-r52-coord-8","sends messages with the host call identifier and signal","Check Team tool input and service boundaries when the coordinator sends messages with the host call identifier and signal"],["v040-r52-coord-9","reports progress with the call identifier but no signal","Check Team tool input and service boundaries when the coordinator reports progress with the call identifier but no signal"],["v040-r52-coord-10","finishes work with the call identifier but no signal","Check Team tool input and service boundaries when the coordinator finishes work with the call identifier but no signal"],["v040-r52-coord-11","rejects invalid identifiers and content before calling services","Check Team tool input and service boundaries when the coordinator rejects invalid identifiers and content before calling services"],["v040-r52-coord-12","accepts maximum lengths and preserves long strings verbatim","Check Team tool input and service boundaries when the coordinator accepts maximum lengths and preserves long strings verbatim"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { hostPackage } from '../probes/surfaces.mjs'
import { coordination } from '../../../packages/tools/src/coordination.ts'

const toolNames = [
  'team_create_member',
  'team_delegate',
  'team_collect',
  'team_send_message',
  'team_report_progress',
  'team_finish',
]

const callbackTools = [
  ['hire', 'team_create_member'],
  ['assign', 'team_delegate'],
  ['result', 'team_collect'],
  ['send', 'team_send_message'],
  ['report', 'team_report_progress'],
  ['finish', 'team_finish'],
]

function fixture(overrides = {}) {
  const calls = []
  const answers = {
    hire: { member: 'member-new', template: 'builder' },
    assign: { work: 'work-1', status: 'acknowledged' },
    result: { work: 'work-1', revision: 2, mode: 'async', result: 'finished' },
    send: { id: 'message-1', status: 'delivered' },
    report: { id: 'report-1', status: 'queued' },
    finish: { work: 'work-1', status: 'finished' },
  }
  const operations = {
    hire: (...args) => {
      calls.push({ name: 'hire', args })
      return Promise.resolve(answers.hire)
    },
    assign: (...args) => {
      calls.push({ name: 'assign', args })
      return Promise.resolve(answers.assign)
    },
    result: (...args) => {
      calls.push({ name: 'result', args })
      return answers.result
    },
    send: (...args) => {
      calls.push({ name: 'send', args })
      return Promise.resolve(answers.send)
    },
    report: (...args) => {
      calls.push({ name: 'report', args })
      return answers.report
    },
    finish: (...args) => {
      calls.push({ name: 'finish', args })
      return Promise.resolve(answers.finish)
    },
  }
  return {
    operations: { ...operations, ...overrides },
    calls,
    answers,
    signal: new AbortController().signal,
  }
}

function toolMap(operations) {
  return new Map(coordination(operations).map(operation => [operation.name, operation]))
}

async function rejects(operation, input, signal) {
  await assert.rejects(operation.run(input, signal, 'call-invalid'))
}

test('registers six coordination tools with rc31 parameter schemas', () => {
  const { operations } = fixture({ status: () => ({}), inbox: () => ({}) })
  const catalog = coordination(operations)
  assert.deepEqual(catalog.map(operation => operation.name), toolNames)

  const tools = new Map(catalog.map(op => [op.name, op]))
  const expected = {
    team_create_member: ['template'], team_delegate: ['member', 'prompt'], team_collect: ['work'],
    team_send_message: ['member', 'body'], team_report_progress: ['text'], team_finish: ['work', 'result'],
  }
  for (const [name, keys] of Object.entries(expected)) {
    const tool = tools.get(name)
    assert.ok(tool.description.trim())
    const spec = hostPackage('@deepseek-ai/dsh-tools').defineTool({
      ...tool, output: { schema: {type:'string'}, render:()=>[] }, execute:async()=>"",
    })
    assert.deepEqual(spec.parameters.required, keys)
    assert.deepEqual(Object.keys(spec.parameters.properties), Object.keys(tool.parameters))
  }
  assert.deepEqual(tools.get('team_delegate').parameters.mode.enum, ['sync','async'])
})

test('omits tools whose callbacks are missing or null', () => {
  for (const [callback, tool] of callbackTools) {
    for (const empty of [undefined, null]) {
      const { operations } = fixture({ [callback]: empty })
      const names = coordination(operations).map(operation => operation.name)
      assert.equal(names.includes(tool), false)
      assert.equal(names.length, 5)
    }
  }
  assert.deepEqual(coordination({}), [])
})

test('rejects malformed member creation inputs before calling hire', async () => {
  const { operations, calls, signal } = fixture()
  const create = toolMap(operations).get('team_create_member')
  const accessor = {}
  Object.defineProperty(accessor, 'template', { enumerable: true, get: () => 'builder' })
  const hidden = {}
  Object.defineProperty(hidden, 'template', { enumerable: false, value: 'builder' })
  const symbolKey = { template: 'builder', [Symbol('extra')]: true }

  for (const input of [
    undefined,
    null,
    [],
    'template',
    {},
    { template: null },
    { template: 42 },
    { template: '' },
    { template: ' \t\n ' },
    { template: 'x'.repeat(2049) },
    { template: 'builder', extra: true },
    accessor,
    hidden,
    symbolKey,
  ]) {
    await rejects(create, input, signal)
  }
  assert.equal(calls.length, 0)
})

test('creates a member with the template preserved verbatim', async () => {
  const { operations, calls, answers, signal } = fixture()
  const create = toolMap(operations).get('team_create_member')
  const template = '  builder  '

  const returned = await create.run({ template }, signal, 'call-create')
  assert.equal(returned, answers.hire)
  assert.deepEqual(calls, [{ name: 'hire', args: [template] }])
})

test('delegates asynchronously by default and forwards call context', async () => {
  const { operations, calls, answers, signal } = fixture()
  const delegate = toolMap(operations).get('team_delegate')
  const input = {
    member: '  member-2  ',
    prompt: '  Fix issue #7\nKeep this spacing.  ',
  }

  const returned = await delegate.run(input, signal, 'call-delegate')
  assert.equal(returned, answers.assign)
  assert.equal(calls.length, 1)
  const call = calls[0]
  assert.equal(call.name, 'assign')
  assert.equal(call.args.length, 3)
  assert.equal(call.args[0], 'call-delegate')
  assert.deepEqual(call.args[1], {
    member: input.member,
    prompt: input.prompt,
    mode: 'async',
  })
  assert.equal(call.args[2], signal)
})

test('honors explicit delegation modes and rejects invalid modes', async () => {
  const { operations, calls, answers, signal } = fixture()
  const delegate = toolMap(operations).get('team_delegate')

  for (const mode of ['sync', 'async']) {
    const returned = await delegate.run(
      { member: 'member-2', prompt: 'Do the work', mode },
      signal,
      `call-${mode}`,
    )
    assert.equal(returned, answers.assign)
  }
  assert.deepEqual(calls.map(call => call.args[1].mode), ['sync', 'async'])

  for (const mode of [undefined, null, '', 'SYNC', 'background', true]) {
    await rejects(delegate, { member: 'member-2', prompt: 'Do the work', mode }, signal)
  }
  assert.equal(calls.length, 2)
})

test('collects work with only the work identifier', async () => {
  const { operations, calls, answers, signal } = fixture()
  const collect = toolMap(operations).get('team_collect')
  const work = '  work-7  '

  const returned = await collect.run({ work }, signal, 'call-collect')
  assert.equal(returned, answers.result)
  assert.deepEqual(calls, [{ name: 'result', args: [work] }])
})

test('sends messages with the host call identifier and signal', async () => {
  const { operations, calls, answers, signal } = fixture()
  const send = toolMap(operations).get('team_send_message')
  const member = '  member-4  '
  const body = '  First line\nSecond line  '

  const returned = await send.run({ member, body }, signal, 'call-send')
  assert.equal(returned, answers.send)
  assert.equal(calls.length, 1)
  const call = calls[0]
  assert.equal(call.name, 'send')
  assert.equal(call.args.length, 4)
  assert.equal(call.args[0], 'call-send')
  assert.equal(call.args[1], member)
  assert.equal(call.args[2], body)
  assert.equal(call.args[3], signal)
})

test('reports progress with the call identifier but no signal', async () => {
  const { operations, calls, answers, signal } = fixture()
  const report = toolMap(operations).get('team_report_progress')
  const text = '  Halfway through; tests pending.  '

  const returned = await report.run({ text }, signal, 'call-report')
  assert.equal(returned, answers.report)
  assert.deepEqual(calls, [{ name: 'report', args: ['call-report', text] }])
})

test('finishes work with the call identifier but no signal', async () => {
  const { operations, calls, answers, signal } = fixture()
  const finish = toolMap(operations).get('team_finish')
  const work = '  work-9  '
  const result = '  Completed with all checks passing.  '

  const returned = await finish.run({ work, result }, signal, 'call-finish')
  assert.equal(returned, answers.finish)
  assert.deepEqual(calls, [{ name: 'finish', args: ['call-finish', work, result] }])
})

test('rejects invalid identifiers and content before calling services', async () => {
  const { operations, calls, signal } = fixture()
  const tools = toolMap(operations)
  const delegate = tools.get('team_delegate')
  const collect = tools.get('team_collect')
  const send = tools.get('team_send_message')
  const report = tools.get('team_report_progress')
  const finish = tools.get('team_finish')

  const longId = 'i'.repeat(2049)
  const longRecipient = 'r'.repeat(513)
  const longText = 't'.repeat(65537)
  const cases = [
    [delegate, undefined],
    [delegate, {}],
    [delegate, { member: 'member-2', prompt: 'work', extra: true }],
    [delegate, { member: ' \n', prompt: 'work' }],
    [delegate, { member: longId, prompt: 'work' }],
    [delegate, { member: 'member-2', prompt: ' \t' }],
    [delegate, { member: 'member-2', prompt: longText }],
    [collect, undefined],
    [collect, {}],
    [collect, { work: '' }],
    [collect, { work: ' \n' }],
    [collect, { work: 17 }],
    [collect, { work: longId }],
    [collect, { work: 'work-1', extra: true }],
    [send, undefined],
    [send, {}],
    [send, { member: 'member-4' }],
    [send, { body: 'hello' }],
    [send, { member: '', body: 'hello' }],
    [send, { member: 'member-4', body: ' \n' }],
    [send, { member: longRecipient, body: 'hello' }],
    [send, { member: 'member-4', body: longText }],
    [send, { member: 'member-4', body: 'hello', extra: true }],
    [report, undefined],
    [report, {}],
    [report, { text: '' }],
    [report, { text: ' \n' }],
    [report, { text: 5 }],
    [report, { text: longText }],
    [report, { text: 'halfway', extra: true }],
    [finish, undefined],
    [finish, {}],
    [finish, { work: 'work-1' }],
    [finish, { result: 'done' }],
    [finish, { work: ' \t', result: 'done' }],
    [finish, { work: 'work-1', result: '' }],
    [finish, { work: 'work-1', result: ' \n' }],
    [finish, { work: 'work-1', result: 10 }],
    [finish, { work: longId, result: 'done' }],
    [finish, { work: 'work-1', result: longText }],
    [finish, { work: 'work-1', result: 'done', extra: true }],
  ]

  for (const [operation, input] of cases) await rejects(operation, input, signal)
  assert.equal(calls.length, 0)
})

test('accepts maximum lengths and preserves long strings verbatim', async () => {
  const { operations, calls, signal } = fixture()
  const tools = toolMap(operations)
  const identifier = 'i'.repeat(2048)
  const recipient = 'r'.repeat(512)
  const content = 'c'.repeat(65536)

  await tools.get('team_create_member').run({ template: identifier }, signal, 'call-1')
  await tools.get('team_delegate').run(
    { member: identifier, prompt: content, mode: 'sync' },
    signal,
    'call-2',
  )
  await tools.get('team_collect').run({ work: identifier }, signal, 'call-3')
  await tools.get('team_send_message').run({ member: recipient, body: content }, signal, 'call-4')
  await tools.get('team_report_progress').run({ text: content }, signal, 'call-5')
  await tools.get('team_finish').run({ work: identifier, result: content }, signal, 'call-6')

  assert.equal(calls.length, 6)
  assert.equal(calls[0].args[0], identifier)
  assert.deepEqual(calls[1].args[1], { member: identifier, prompt: content, mode: 'sync' })
  assert.equal(calls[2].args[0], identifier)
  assert.equal(calls[3].args[1], recipient)
  assert.equal(calls[3].args[2], content)
  assert.equal(calls[4].args[1], content)
  assert.equal(calls[5].args[2], content)
})
