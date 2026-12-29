import type { EventRow, Transaction } from '@dsh-agent-team/storage'
import type { TeamState } from '@dsh-agent-team/domain'
import { isRecord } from './config.ts'

const streams = { work: 'dsh.work.v1:state:', mail: 'dsh.messages.v1:state:' }
const limit = 100
const key = (team: string) => 'dsh.timeline.v1:' + team
const actions = ['create', 'assign', 'finish', 'archive', 'restore', 'terminate', 'unload']
type Stamp = Readonly<{ source: keyof typeof streams; sequence: number; at: number }>

function stamps(value: unknown): readonly Stamp[] {
  if (!Array.isArray(value) || value.length > limit || !value.every(s => isRecord(s) &&
    (s.source === 'work' || s.source === 'mail') &&
    typeof s.sequence === 'number' && Number.isSafeInteger(s.sequence) && s.sequence > 0 &&
    typeof s.at === 'number' && Number.isSafeInteger(s.at) && s.at >= 0)) throw new Error('invalid Team timeline')
  return value
}

// Record only references. Never copy tool results, message contents or arguments.
// Using the same transaction also rolls back the index when the command fails.
export function rememberEvent(tx: Transaction, event: EventRow, now: () => number): void {
  const source = event.type === 'work' ? 'work' : event.type.startsWith('message.') ? 'mail' : null
  if (!source || !event.subject.startsWith(streams[source])) return
  const subject = key(event.subject.slice(streams[source].length))
  const current = tx.get(subject)
  const previous = current ? stamps(current.value.recent) : []
  if (previous.some(item => item.source === source && item.sequence >= event.sequence)) return
  const recent = [...previous.slice(1-limit), { source, sequence: event.sequence, at: now() }]
  if (current) tx.change(current, { recent }, null)
  else tx.create(subject, { recent })
}

function kind(event: EventRow) {
  const { type, body } = event
  if (type === 'work' && body.kind === 'team.create') return 'team.create'
  if (type === 'work' && isRecord(body.action)) {
    const { kind } = body.action
    if (typeof kind === 'string' && actions.includes(kind)) return kind
  }
  if (type === 'message.submitted' || type === 'message.claimed') return type
  if (type === 'message.outcome') {
    const result = body.status
    if (result === 'delivered' || result === 'failed' || result === 'unknown') return 'message.' + result
  }
  return null
}

export function recentEvents(tx: Transaction, state: TeamState) {
  const current = tx.get(key(state.id))
  if (!current) return []
  const recent = stamps(current.value.recent)
  const rows = new Map<string, EventRow>()
  for (const source of ['work', 'mail'] as const) {
    const first = recent.find(event => event.source === source)
    if (!first) continue
    const subject = streams[source] + state.id
    for (const row of tx.events(subject, first.sequence-1, limit)) {
      if (row.subject === subject) rows.set(source + '-' + row.sequence, row)
    }
  }
  const members = new Set(state.members.map(m => m.id))
  return [...recent].reverse().flatMap(({ source, sequence, at }) => {
    const id = source + '-' + sequence, event = rows.get(id)
    if (!event) return []
    const label = kind(event)
    if (!label) return []
    const { action, recipient, actor } = event.body
    const who = isRecord(action) ? action.actor : actor
    const member = isRecord(action) ? action.id : recipient
    return [{ id, at, kind: label, actor: who === state.leader ? state.leader : null,
      member: typeof member === 'string' && members.has(member) ? member : null }]
  })
}
