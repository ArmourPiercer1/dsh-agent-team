import type { Repository, SubjectRow, Transaction } from '@dsh-agent-team/storage'
import { isRecord } from './config.ts'

export type TeamMode = 'native' | 'managed'

const MODE_PREFIX = 'dsh.team-mode.v1:'
const GENERATION_PREFIX = 'dsh.managed-binding.v1:'

function key(prefix: string, value: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) throw new TypeError('invalid managed record id')
  return prefix + value
}

function modeOf(row: SubjectRow | null): TeamMode | undefined {
  if (row === null) return undefined
  if (row.pending !== null) throw new Error('invalid Team mode record')
  const value = row.value
  if (!isRecord(value) || value.version !== 1 || (value.mode !== 'native' && value.mode !== 'managed')) {
    throw new Error('invalid Team mode record')
  }
  return value.mode
}

export function writeTeamMode(tx: Transaction, team: string, mode: TeamMode): void {
  if (mode !== 'native' && mode !== 'managed') throw new TypeError('invalid Team mode')
  const subject = key(MODE_PREFIX, team)
  const current = tx.get(subject)
  if (current === null) {
    tx.create(subject, { version: 1, mode })
    return
  }
  if (modeOf(current) !== mode) throw new Error('Team mode is immutable')
}

export function readTeamMode(repository: Repository, team: string): TeamMode {
  const subject = key(MODE_PREFIX, team)
  return repository.transaction(tx => readTeamModeIn(tx, team))
}

export function readTeamModeIn(tx: Transaction, team: string): TeamMode {
  return modeOf(tx.get(key(MODE_PREFIX, team))) ?? 'native'
}

export function nextManagedGeneration(repository: Repository, sessionId: string): number {
  const subject = key(GENERATION_PREFIX, sessionId)
  return repository.transaction(tx => {
    const row = tx.get(subject)
    const current = row === null ? 0 : generationOf(row)
    if (current >= Number.MAX_SAFE_INTEGER) throw new Error('managed binding generation exhausted')
    const next = current + 1
    if (row === null) tx.create(subject, { version: 1, generation: next })
    else tx.change(row, { version: 1, generation: next }, null)
    return next
  })
}

function generationOf(row: SubjectRow): number {
  if (row.pending !== null) throw new Error('invalid managed binding record')
  const value = row.value
  if (!isRecord(value) || value.version !== 1 || typeof value.generation !== 'number' ||
      !Number.isSafeInteger(value.generation) || value.generation < 0) {
    throw new Error('invalid managed binding record')
  }
  return value.generation
}
