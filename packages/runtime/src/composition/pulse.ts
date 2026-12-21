export type PulseSample = {
  at: number
  active: number
  waiting: number
}

const MINUTE = 60_000
const MAX_TIME = 8_640_000_000_000_000

const isSample = (value: unknown): value is PulseSample => {
  if (typeof value !== 'object' || value === null) return false
  const { at, active, waiting } = value as PulseSample
  return Number.isSafeInteger(at) && at >= 0 && at <= MAX_TIME &&
    Number.isSafeInteger(active) && active >= 0 &&
    Number.isSafeInteger(waiting) && waiting >= 0 && waiting <= active
}

export function sampleWindow(history: readonly PulseSample[], latest: PulseSample): readonly PulseSample[] {
  if (!isSample(latest)) throw new RangeError('Invalid latest pulse sample')
  const latestMinute = Math.floor(latest.at / MINUTE)
  const oldestMinute = latestMinute - 59
  const samples = new Map<number, PulseSample>()
  for (const sample of history) {
    if (!isSample(sample) || sample.at > latest.at) continue
    const minute = Math.floor(sample.at / MINUTE)
    if (minute < oldestMinute) continue
    const current = samples.get(minute)
    if (current === undefined || sample.at >= current.at) samples.set(minute, sample)
  }
  samples.set(latestMinute, latest)
  return [...samples.entries()].sort(([a], [b]) => a - b).map(([, sample]) => sample)
}
