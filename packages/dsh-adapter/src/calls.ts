import type { NativeSession } from './dispose.ts'
import type { Binding, Host } from './services.ts'
import { DENIED, record, refuse } from './identity.ts'

export type Result = Readonly<{ status: 'file'; target: unknown; info: unknown; content: string }>
export type Options = { cwd: string; signal?: AbortSignal }
type ReadLease = Pick<Binding, 'context' | 'key' | 'service'> & {
  workspace: string
  native: NativeSession
  call(): string
}

// The caller captures one dispatch frame. Recheck its lease after each
// host operation. Never delegate the read using a previous authorization.
export async function readRegular(
  fs: Host['fs'], path: string, options: Options, lease: ReadLease, current: () => boolean,
): Promise<Result> {
  try {
    const { signal } = options
    if (typeof path !== 'string' || !path || options.cwd !== lease.workspace || signal?.aborted || !current()) refuse()
    const callId = lease.call(), deadline = Date.now() + 30_000
    const target = signal === undefined
      ? await fs.resolve(path, { cwd: options.cwd })
      : await fs.resolve(path, { cwd: options.cwd, signal })
    if (!current() || signal?.aborted) refuse()
    const canonical = fs.processPath(target)
    if (typeof canonical !== 'string' || !canonical.length) refuse()
    const info = await fs.stat(target, signal)
    if (!current() || signal?.aborted) refuse()
    const result = lease.native.session.readVersioned({
      context: lease.context, key: lease.key, service: lease.service, callId, target: canonical, deadline,
    })
    if (!result.ok || typeof result.value !== 'string' || signal?.aborted || !current()) refuse()
    if (!record(info)) refuse()
    return { status: 'file', target, info: { ...info, version: result.version }, content: result.value }
  } catch { throw new Error(DENIED) }
}
