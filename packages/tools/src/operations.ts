// Each session receives its own catalog. A tool's identity and authority
// belong to the installed closure, never to the supplied arguments.
type ShellRequest = Readonly<{ command: string; read: readonly string[]; write: readonly string[] }>
export type Operations = Readonly<{
  archive?: ((call: string, member: string, expectedRevision: number) => Promise<unknown>) | undefined
  restore?: ((call: string, member: string, expectedRevision: number) => Promise<unknown>) | undefined
  listControl?: () => unknown
  resolveControl?: (input: {
    member: string
    id: string
    revision: number
    digest: string
    decision: 'approve' | 'deny'
    note?: string
  }) => unknown
  memberPermissions?: ((member: string) => Promise<unknown>) | undefined
  mayChange?: (tool: 'team_grant_permission' | 'team_revoke_permission') => boolean
  change?:
    | ((
        member: string,
        tool: 'team_grant_permission' | 'team_revoke_permission',
        change: unknown,
      ) => Promise<unknown>)
    | undefined
  hire?: ((template: string) => Promise<unknown>) | undefined
  assign?:
    | ((
        call: string,
        input: { member: string; prompt: string; mode: 'sync' | 'async' },
        signal?: AbortSignal,
      ) => Promise<unknown>)
    | undefined
  result?: ((work: string) => unknown) | undefined
  send?: ((call: string, member: string, body: string, signal?: AbortSignal) => Promise<unknown>) | undefined
  report?: ((call: string, text: string) => unknown) | undefined
  inbox?: ((after: number) => unknown) | undefined
  finish?: ((call: string, work: string, result: string) => Promise<unknown>) | undefined
  readResult?: ((handle: string, offset?: number) => unknown) | undefined
  status?: (() => unknown) | undefined
  wait?:
    | ((request: { after: number; timeoutMs: number; abort?: AbortSignal }) => Promise<unknown>)
    | undefined
  ask?: ((input: ShellRequest, signal?: AbortSignal) => Promise<unknown>) | undefined
  skillStatus?: (() => unknown) | undefined
  skillLibrarySet?: ((input: { expectedRevision: number; library: unknown }) => Promise<unknown> | unknown) | undefined
  skillLibraryRemove?: ((input: { expectedRevision: number; library: string }) => Promise<unknown> | unknown) | undefined
  memberSkillChange?: ((input: { expectedRevision: number; member: string; library: string; name: string; action: 'mount' | 'update' | 'unmount' }) => Promise<unknown> | unknown) | undefined
}>
