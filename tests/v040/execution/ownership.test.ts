/* v040-scenarios
[{"group":"execution","product":"shared","host":"none","backend":"none","owner":"R5.4首","variant":"argument-bytes","evidence":["test:pass"],"tests":[["v040-argument-bytes","sandbox launch counts UTF-8 argument bytes against MAX_ARG_BYTES","planLaunch accepts a 65536-byte ASCII invocation and rejects an equal-character-count multibyte replacement exceeding the aggregate byte limit"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from '../linux/fixture.ts'

test('sandbox launch counts UTF-8 argument bytes against MAX_ARG_BYTES', async () => {
  const { plan } = await fixture('landlock', 'unshare')
  const ascii = Array.from({ length: 16 }, () => 'a'.repeat(4096))
  const multibyte = ascii.map(value => value.replaceAll('a', 'é'))
  assert.equal(Buffer.byteLength(ascii.join('')), 65536)
  assert.equal(Buffer.byteLength(multibyte.join('')), 131072)
  assert.doesNotThrow(() => plan('grep', ascii))
  assert.throws(() => plan('grep', multibyte), /launch refused: arguments too large/)
})
