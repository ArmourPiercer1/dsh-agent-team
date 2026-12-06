/**
 * boot-remedy.test.ts — the bootstrap remedy line (issue #838 follow-up).
 *
 * The pinned contract: only the two terminal diagnoses get a remedy (the
 * storage stamp failure and the follow-on "anchor session already exists"),
 * the remedy NEVER advises deleting a unit that holds rows, and the detector
 * branches on the closed error vocabulary (`code` / `details` / `cause`) —
 * never on message text. Offline and host-free: the environment and home are
 * injected, so no real `~/.dsh` or `$DSH_HOME` is consulted.
 *
 * @module @dsh-agent-team/runtime/test/boot-remedy
 */
import { describe, expect, it } from 'vitest'
import { diagnoseBootStoreFailure } from '../src/plugin/boot-remedy.js'

/** Build an error shaped exactly like the storage layer's `TeamDomainError`. */
function stampError(details: Record<string, unknown>, message = 'schema_meta stamp for store is missing'): Error {
  return Object.assign(new Error(message), { code: 'SCHEMA_STAMP_MISSING', details })
}

/** Build the shape the host throws for an occupied anchor session. */
function anchorError(sessionId: string): Error {
  return Object.assign(new Error(`session "${sessionId}" already exists`), {
    name: 'SessionAlreadyExistsError',
    sessionId,
  })
}

const options = { env: {}, home: '/world', homedir: '/home/operator' } as const

describe('diagnoseBootStoreFailure', () => {
  it('a partial create gets a delete remedy naming both UNIT layouts under the injected home', () => {
    const diagnosis = diagnoseBootStoreFailure(stampError({ store: 'team_domain', expected: 2, found: null }), options)
    expect(diagnosis).toBeDefined()
    expect(diagnosis?.kind).toBe('partial-create')
    expect(diagnosis?.store).toBe('team_domain')
    expect(diagnosis?.unit).toBe('team_domain')
    expect(diagnosis?.unitPaths).toEqual(['/world/storages/team_domain', '/world/storages/team_domain.json'])
    expect(diagnosis?.remedy).toContain('/world/storages/team_domain')
    expect(diagnosis?.remedy).toContain('delete /world/storages/team_domain')
  })

  it('never claims a partial create holds no data: the remedy names BOTH cases', () => {
    // Measured round-179 world: a home that had already run a Team was left
    // with a missing baseline stamp while its tables still held real rows, and
    // the storage error carries no row count for a baseline store — so
    // "it holds no Team data yet" would have sent the operator to delete them.
    const diagnosis = diagnoseBootStoreFailure(stampError({ store: 'member_instances' }), options)
    expect(diagnosis?.kind).toBe('partial-create')
    expect(diagnosis?.remedy).toContain('delete')
    expect(diagnosis?.remedy).toContain('If a Team DID run in this home before')
    expect(diagnosis?.remedy).not.toContain('holds no Team data yet')
  })

  it('the corruption remedy warns what deleting it anyway would cause next', () => {
    const diagnosis = diagnoseBootStoreFailure(
      stampError({ store: 'permission_overlays', problem: 'rows-without-stamp', rows: 1 }),
      options,
    )
    expect(diagnosis?.remedy).toContain('Do NOT delete')
    expect(diagnosis?.remedy).toContain('anchor session')
  })

  it('an occupied anchor session gets its own remedy: restore the unit or use a fresh home', () => {
    const diagnosis = diagnoseBootStoreFailure(anchorError('team-root'), options)
    expect(diagnosis?.kind).toBe('anchor-conflict')
    expect(diagnosis?.sessionId).toBe('team-root')
    expect(diagnosis?.remedy).toContain("'team-root'")
    expect(diagnosis?.remedy).toContain('/world/sessions')
    expect(diagnosis?.remedy).toContain('Restore the unit')
    expect(diagnosis?.remedy).toContain('Do not delete the session store')
  })

  it('finds the anchor conflict through a cause wrapper too', () => {
    const outer = Object.assign(new Error('bootstrap failed'), { code: 'BOOT_FAILED', cause: anchorError('team-root') })
    expect(diagnoseBootStoreFailure(outer, options)?.kind).toBe('anchor-conflict')
  })

  it('an anchor error without a session id is not diagnosable (no advice on a guess)', () => {
    const nameless = Object.assign(new Error('session already exists'), { name: 'SessionAlreadyExistsError' })
    expect(diagnoseBootStoreFailure(nameless, options)).toBeUndefined()
  })

  it('names the team_domain UNIT even when the missing table is a different store (never a bogus path)', () => {
    // The real interruption leaves e.g. the `ledger` stamp unwritten; the
    // repair is still ONE unit-wide file operation (the logical table name
    // is not a path).
    const diagnosis = diagnoseBootStoreFailure(stampError({ store: 'ledger', expected: 2, found: null }), options)
    expect(diagnosis?.store).toBe('ledger')
    expect(diagnosis?.unit).toBe('team_domain')
    expect(diagnosis?.unitPaths).toEqual(['/world/storages/team_domain', '/world/storages/team_domain.json'])
    expect(diagnosis?.remedy).toContain("schema stamp for 'ledger' is missing")
    expect(diagnosis?.remedy).not.toContain('/world/storages/ledger')
  })

  it('rows without a stamp is corruption: the remedy says DO NOT delete and names the row count', () => {
    const diagnosis = diagnoseBootStoreFailure(
      stampError({ store: 'team_domain', expected: 2, found: null, problem: 'rows-without-stamp', rows: 7 }),
      options,
    )
    expect(diagnosis?.kind).toBe('content-without-stamp')
    expect(diagnosis?.remedy).toContain('Do NOT delete')
    expect(diagnosis?.remedy).toContain('7 row(s)')
    expect(diagnosis?.unitPaths).toEqual(['/world/storages/team_domain', '/world/storages/team_domain.json'])
  })

  it('a positive row count without the problem flag is still treated as content, never as a fresh unit', () => {
    const diagnosis = diagnoseBootStoreFailure(stampError({ store: 'team_domain', rows: 1 }), options)
    expect(diagnosis?.kind).toBe('content-without-stamp')
  })

  it('follows the cause chain so an outer wrapper never hides the durable diagnosis', () => {
    const inner = stampError({ store: 'team_domain' })
    const outer = Object.assign(new Error('bootstrap failed'), { code: 'BOOT_FAILED', cause: inner })
    expect(diagnoseBootStoreFailure(outer, options)?.kind).toBe('partial-create')
  })

  it('ignores every other failure code (no false positives)', () => {
    expect(diagnoseBootStoreFailure(new Error('boom'), options)).toBeUndefined()
    expect(
      diagnoseBootStoreFailure(
        Object.assign(new Error('mismatch'), { code: 'SCHEMA_STAMP_MISMATCH', details: { store: 'ledger' } }),
        options,
      ),
    ).toBeUndefined()
    expect(diagnoseBootStoreFailure(undefined, options)).toBeUndefined()
  })

  it('does not fire on a message alone (the vocabulary is the contract)', () => {
    const textOnly = new Error("schema_meta stamp for store 'team_domain' is missing (partial create or corruption)")
    expect(diagnoseBootStoreFailure(textOnly, options)).toBeUndefined()
  })

  it('resolves the home by the documented precedence: explicit > non-blank $DSH_HOME > ~/.dsh', () => {
    expect(
      diagnoseBootStoreFailure(stampError({ store: 'team_domain' }), {
        env: { DSH_HOME: '/env-world' },
        homedir: '/home/operator',
      })?.storagesRoot,
    ).toBe('/env-world/storages')
    expect(
      diagnoseBootStoreFailure(stampError({ store: 'team_domain' }), {
        env: { DSH_HOME: '   ' },
        homedir: '/home/operator',
      })?.storagesRoot,
    ).toBe('/home/operator/.dsh/storages')
    expect(
      diagnoseBootStoreFailure(stampError({ store: 'team_domain' }), {
        env: { DSH_HOME: '/env-world' },
        home: '/explicit',
        homedir: '/home/operator',
      })?.storagesRoot,
    ).toBe('/explicit/storages')
  })

  it('expands a tilde home instead of joining it literally', () => {
    expect(
      diagnoseBootStoreFailure(stampError({ store: 'team_domain' }), {
        env: { DSH_HOME: '~/worlds/w1' },
        homedir: '/home/operator',
      })?.storagesRoot,
    ).toBe('/home/operator/worlds/w1/storages')
  })
})
