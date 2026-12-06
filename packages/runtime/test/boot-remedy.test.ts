/**
 * boot-remedy.test.ts — the bootstrap remedy line (issue #838 follow-up).
 *
 * The pinned contract: only the `SCHEMA_STAMP_MISSING` diagnosis gets a
 * remedy, the remedy NEVER advises deleting a unit that holds rows, and the
 * detector branches on the closed error vocabulary (`code` / `details` /
 * `cause`) — never on message text. Offline and host-free: the environment
 * and home are injected, so no real `~/.dsh` or `$DSH_HOME` is consulted.
 *
 * @module @dsh-agent-team/runtime/test/boot-remedy
 */
import { describe, expect, it } from 'vitest'
import { diagnoseBootStoreFailure } from '../src/plugin/boot-remedy.js'

/** Build an error shaped exactly like the storage layer's `TeamDomainError`. */
function stampError(details: Record<string, unknown>, message = 'schema_meta stamp for store is missing'): Error {
  return Object.assign(new Error(message), { code: 'SCHEMA_STAMP_MISSING', details })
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
    expect(diagnosis?.remedy).toContain('Delete')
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
