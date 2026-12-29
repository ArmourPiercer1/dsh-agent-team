import type { DatabaseSync } from 'node:sqlite'
import { approvalOperations } from './approvals.ts'
import { stateOperations } from './state.ts'
import { cell, demand, text } from './values.ts'

export function verifyPersisted(db: DatabaseSync, instanceId: string): void {
  const state = stateOperations(db, instanceId)
  const approvalStore = approvalOperations(db, state)

  const seats = new Map<string, Set<string>>()
  for (const row of db.prepare('SELECT session_id FROM bindings').iterate()) {
    const link = state.binding(text(cell(row, 'session_id'), 512))
    demand(link !== null, 'invalid stored binding')
    const members = seats.get(link.team)
    if (members === undefined) {
      seats.set(link.team, new Set([link.member]))
    } else {
      demand(!members.has(link.member), 'duplicate stored binding')
      members.add(link.member)
    }
  }

  for (const row of db.prepare('SELECT subject FROM subjects').iterate()) {
    const subject = state.get(text(cell(row, 'subject')))
    demand(subject !== null, 'invalid stored subject')
    demand(subject.revision >= 1 && subject.appliedRevision >= 1, 'invalid subject revision')

    const eventIds = new Set<string>()
    let after = 0
    for (;;) {
      const events = state.events(subject.subject, after, 1000)
      const last = events[events.length - 1]
      if (last === undefined) break
      for (const event of events) {
        demand(!eventIds.has(event.id), 'duplicate stored event')
        eventIds.add(event.id)
      }
      after = last.sequence
    }

    for (const approval of approvalStore.approvals(subject.subject)) {
      demand(approval.revision <= subject.appliedRevision, 'invalid stored approval revision')
    }
  }

  for (const row of db.prepare('SELECT call_id FROM invocations').iterate()) {
    demand(approvalStore.invocation(text(cell(row, 'call_id'))) !== null, 'invalid stored invocation')
  }
}
