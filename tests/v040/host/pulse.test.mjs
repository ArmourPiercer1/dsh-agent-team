/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"pulse","evidence":["test:pass"],"tests":[
  ["v040-r51-pulse-1","keeps the newest sample from each minute in ascending order","Each point in the bounded minute window reports observed work and pending authorization only"],
  ["v040-r51-pulse-2","keeps 60 calendar minutes and excludes future samples","Each point in the bounded minute window reports observed work and pending authorization only"],
  ["v040-r51-pulse-3","filters invalid history without throwing","Each point in the bounded minute window reports observed work and pending authorization only"],
  ["v040-r51-pulse-4","throws for invalid latest samples","Each point in the bounded minute window reports observed work and pending authorization only"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleWindow } from '../../../packages/runtime/src/composition/pulse.ts'

const minute = 60_000
const sample = (at, active, waiting = 0) => ({ at, active, waiting })
const invalid = [
  null, undefined, {}, sample(-1, 0), sample(1.5, 0), sample(8_640_000_000_000_001, 0),
  sample(1, -1), sample(1, 1.5), sample(1, 1, -1), sample(1, 1, 2),
  sample(1, 9_007_199_254_740_992),
]

test('keeps the newest sample from each minute in ascending order', () => {
  const history = Object.freeze([
    Object.freeze(sample(2 * minute + 30_000, 1)),
    Object.freeze(sample(minute + 10_000, 2)),
    Object.freeze(sample(2 * minute + 10_000, 3)),
    Object.freeze(sample(2 * minute + 50_000, 4)),
  ])
  const latest = Object.freeze(sample(3 * minute + 1_000, 5, 2))
  assert.deepEqual(sampleWindow(history, latest), [
    sample(minute + 10_000, 2),
    sample(2 * minute + 50_000, 4),
    latest,
  ])
  assert.deepEqual(history.map(({ at }) => at), [
    2 * minute + 30_000, minute + 10_000, 2 * minute + 10_000, 2 * minute + 50_000,
  ])
})

test('keeps 60 calendar minutes and excludes future samples', () => {
  const history = [
    sample(41 * minute, 1),
    sample(41 * minute - 1, 2),
    sample(100 * minute + 20_000, 3),
    sample(100 * minute + 5_000, 4),
  ]
  const latest = sample(100 * minute + 10_000, 5, 1)
  assert.deepEqual(sampleWindow(history, latest), [sample(41 * minute, 1), latest])
})

test('filters invalid history without throwing', () => {
  const latest = sample(3 * minute, 1)
  assert.deepEqual(sampleWindow([...invalid, sample(minute, 1)], latest), [sample(minute, 1), latest])
})

test('throws for invalid latest samples', () => {
  for (const value of invalid) assert.throws(() => sampleWindow([], value))
})
