export const domainCases = [
  'absent',
  'empty',
  'legacy-directory',
  'legacy-file',
  'legacy-state',
  'unknown',
  'mixed',
  'partial-marker',
  'partial-db',
  'symlink',
  'interrupted'
]

export const legacyPaths = ['storages/team_domain', 'storages/team_domain.json', 'team-state']

export const policyCases = [
  {
    subject: 'researcher',
    tools: {
      read: { read: { allow: ['src', 'docs'], ask: ['docs/review'], deny: ['src/.secret'] } },
      grep: { read: { allow: ['src'], deny: ['src/.secret'] } },
      bash: { read: { deny: ['src'] }, write: { allow: ['build'] } },
      web_search: { web: 'allow' },
      web_fetch: { web: 'deny' }
    },
    expected: [
      { tool: 'grep', effect: 'read', target: 'src/file.txt', want: 'allow' },
      { tool: 'bash', effect: 'read', target: 'src/file.txt', want: 'deny' },
      { tool: 'read', effect: 'read', target: 'src/file.txt', want: 'allow' },
      { tool: 'read', effect: 'read', target: 'src/.secret', want: 'deny' },
      { tool: 'read', effect: 'read', target: 'docs/review/notes.txt', want: 'ask' },
      { tool: 'bash', effect: 'write', target: 'build/result.txt', want: 'allow' },
      { tool: 'bash', effect: 'read', target: 'build/result.txt', want: 'deny' },
      { tool: 'web_search', effect: 'web', want: 'allow' },
      { tool: 'web_fetch', effect: 'web', want: 'deny' }
    ]
  },
  {
    subject: 'operator',
    tools: {
      read: { read: { allow: ['src', 'docs'], ask: ['docs/review'], deny: ['src/.secret'] } },
      grep: { read: { deny: ['src'] } },
      bash: { read: { allow: ['src'] }, write: { allow: ['build'] } },
      web_search: { web: 'deny' },
      web_fetch: { web: 'allow' }
    },
    expected: [
      { tool: 'grep', effect: 'read', target: 'src/file.txt', want: 'deny' },
      { tool: 'bash', effect: 'read', target: 'src/file.txt', want: 'allow' },
      { tool: 'read', effect: 'read', target: 'src/file.txt', want: 'allow' },
      { tool: 'read', effect: 'read', target: 'src/.secret', want: 'deny' },
      { tool: 'read', effect: 'read', target: 'docs/review/notes.txt', want: 'ask' },
      { tool: 'bash', effect: 'write', target: 'build/result.txt', want: 'allow' },
      { tool: 'bash', effect: 'read', target: 'build/result.txt', want: 'deny' },
      { tool: 'web_search', effect: 'web', want: 'deny' },
      { tool: 'web_fetch', effect: 'web', want: 'allow' }
    ]
  }
]
