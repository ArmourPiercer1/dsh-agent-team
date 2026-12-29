/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"reply-frames","evidence":["test:pass"],"tests":[
  ["v040-member-activity-2","Model activity rejects stale frames and is released with its generation","A deterministic stream double covers retry, late and wrong-agent frames, idle duration, clearing on end and abort, unsubscription and no retained content."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { observeReply } from '../../../packages/runtime/src/composition/session-status.ts'

test('Model activity rejects stale frames and is released with its generation', () => {
  let receive
  let removed = 0
  const agent = {
    ctx: {
      on(event, handler) {
        assert.equal(event, 'agent/assistant-stream')
        receive = handler
        return () => {
          removed++
        }
      },
    },
  }
  let now = 0
  const scope = new AbortController()
  const show = observeReply(agent, scope.signal, () => now)
  const emit = (type, attemptId, revision, subject = agent) =>
    receive({
      agent: subject,
      frame: {
        type,
        attemptId,
        revision,
        get chunk() {
          throw Error('must not read reply')
        },
      },
    })
  assert.equal(show(), undefined)
  emit('start', 'other', 20, {})
  emit('chunk', 'a', 1)
  assert.equal(show(), undefined)
  emit('start', 'a', 1)
  now = 1500
  assert.deepEqual(show(), { stage: 'waiting', quietSeconds: 1 })
  emit('chunk', 'a', 2)
  now = 6300
  assert.deepEqual(show(), { stage: 'streaming', quietSeconds: 4 })
  emit('start', 'b', 3)
  emit('end', 'a', 4)
  emit('end', 'b', 2)
  emit('chunk', 'a', 5)
  emit('chunk', 'b', 6, {})
  assert.deepEqual(show(), { stage: 'waiting', quietSeconds: 0 })
  emit('end', 'b', 4)
  assert.equal(show(), undefined)
  emit('start', 'c', 5)
  assert.ok(show())
  scope.abort()
  emit('start', 'late', 6)
  assert.equal(show(), undefined)
  assert.equal(removed, 1)
  assert.equal(observeReply(agent, scope.signal), undefined)
})
