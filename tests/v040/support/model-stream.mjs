import assert from 'node:assert/strict'

const MAX_REQUEST = 1024 * 1024

function fixtureBlocks(value) {
  assert(Array.isArray(value), 'fixture response must be an array')
  return value.map(block => {
    assert.ok(block && typeof block === 'object' && !Array.isArray(block), 'invalid fixture block')
    if (block.type === 'text') {
      assert.equal(typeof block.text, 'string', 'fixture text block requires text')
      return { type: 'text', text: block.text }
    }
    if (block.type === 'tool_use') {
      assert.equal(typeof block.id, 'string', 'fixture tool_use block requires id')
      assert.ok(block.id.length > 0, 'fixture tool_use id must not be empty')
      assert.equal(typeof block.name, 'string', 'fixture tool_use block requires name')
      assert.ok(block.name.length > 0, 'fixture tool_use name must not be empty')
      assert.ok(block.input && typeof block.input === 'object' && !Array.isArray(block.input),
        'fixture tool_use block requires input')
      return { type: 'tool_use', id: block.id, name: block.name, input: JSON.parse(JSON.stringify(block.input)) }
    }
    throw Error('unsupported fixture block')
  })
}

function fixtureMessage(blocks) {
  return {
    id: 'msg_fixture', type: 'message', role: 'assistant', model: 'fixture-model', content: blocks,
    stop_reason: blocks.some(block => block.type === 'tool_use') ? 'tool_use' : 'end_turn',
    stop_sequence: null, usage: { input_tokens: 0, output_tokens: 1 },
  }
}

function fixtureStream(blocks) {
  const events = []
  const add = (type, fields) => events.push([type, { type, ...fields }])
  add('message_start', {
    message: {
      id: 'msg_fixture', type: 'message', role: 'assistant', model: 'fixture-model', content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 },
    },
  })
  blocks.forEach((block, index) => {
    if (block.type === 'text') {
      add('content_block_start', { index, content_block: { type: 'text', text: '' } })
      add('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } })
    } else {
      add('content_block_start', { index, content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} } })
      add('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
    }
    add('content_block_stop', { index })
  })
  const message = fixtureMessage(blocks)
  add('message_delta', {
    delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: message.usage,
  })
  add('message_stop', {})
  return events.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join('')
}

async function readRequest(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_REQUEST) throw Error('fixture request too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function modelFailure(response) {
  if (response.destroyed) return
  if (response.headersSent) return response.destroy()
  response.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  response.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'fixture model failed' } }))
}

export async function serveModel(request, response, respond, onFailure) {
  try {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    if (request.method !== 'POST' || !pathname.endsWith('/messages')) throw Error('unsupported fixture request')
    const body = await readRequest(request)
    const blocks = fixtureBlocks(await respond(body))
    if (body.stream === true) {
      response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' })
      response.end(fixtureStream(blocks))
    } else {
      response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      response.end(JSON.stringify(fixtureMessage(blocks)))
    }
  } catch {
    onFailure('fixture model failed')
    modelFailure(response)
  }
}
