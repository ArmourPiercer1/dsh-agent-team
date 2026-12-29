// Shared fixture for the alpha.10 legacy large-file regression (#1055).
// The known tables stay small; a realistic ignored table carries the padding.
const CREATED_AT = '2026-12-11T10:55:05.677Z'

export function legacyLargeDomain({ root, member, workspace, padding = 5 * 1024 * 1024 }) {
  const tables = {
    schema_meta: {
      team_sessions: JSON.stringify({
        schemaVersion: 2, stampedAt: CREATED_AT, store: 'team_sessions', version: 2,
      }),
    },
    team_sessions: {
      [root]: JSON.stringify({
        blueprint: { blueprintId: 'team.r79.large', contentHash: 'sha256:r79-large', revision: '1' },
        createdAt: CREATED_AT,
        defaultWorkspace: workspace,
        generation: 2,
        name: 'Legacy large team',
        rootSessionId: root,
        schemaVersion: 1,
      }),
    },
    member_instances: {},
    session_bindings: {
      [root]: JSON.stringify({ kind: 'team-root', schemaVersion: 1, sessionId: root }),
    },
    ledger: {
      'legacy-large': JSON.stringify({
        factType: 'legacy-large', payload: 'x'.repeat(padding), schemaVersion: 2,
      }),
    },
  }
  if (member !== undefined) {
    tables.member_instances[`{"instanceId":"inst-r79","rootSessionId":"${root}"}`] = JSON.stringify({
      activityVersion: 1,
      childSessionId: member,
      createdAt: CREATED_AT,
      instanceId: 'inst-r79',
      label: 'legacy large member',
      lifecycle: 'SETTLED',
      rootSessionId: root,
      schemaVersion: 1,
      templateId: 'researcher',
    })
    tables.session_bindings[member] = JSON.stringify({
      instanceId: 'inst-r79', kind: 'team-member', rootSessionId: root, schemaVersion: 1, sessionId: member,
    })
  }
  return { unit: { name: 'team_domain', version: 2 }, global: null, tables }
}

export function legacyLargeText(options) {
  return `${JSON.stringify(legacyLargeDomain(options), null, 2)}\n`
}
