import type { Session } from '@dsh-agent-team/execution'
import { canonicalPath, decide } from '@dsh-agent-team/policy'
import type { Binding, Host } from './services.ts'

export type Mutation = 'write' | 'edit'
type Stage = {
  binding: Binding; session: Session; call(): string; token: object; name: Mutation
  key: Binding['key']; service: string; external: boolean
}
type Options = { cwd: string; signal?: AbortSignal }
type Request = { path: string; token: object; name: Mutation }

function reject(): never { throw new Error('managed file change refused') }
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function mutationsFor(binding: Binding): readonly Mutation[] {
  const names: Mutation[] = []
  for (const { capability } of binding.snapshot.tools) {
    const { name, owner, source } = capability.key
    if (name !== 'edit' && name !== 'write') continue
    if (owner !== binding.key.owner || source !== binding.key.source || capability.executor !== 'fs' ||
        capability.service !== binding.service || names.includes(name) ||
        !capability.effects.includes('write') || (name === 'edit' && !capability.effects.includes('read'))) reject()
    names.push(name)
  }
  return names
}

function applyEdit(text: string, edit: unknown) {
  if (!record(edit) || typeof edit.oldString !== 'string' || typeof edit.newString !== 'string' ||
      typeof edit.replaceAll !== 'boolean') reject()
  const before = text.replaceAll('\r\n', '\n')
  const old = edit.oldString.replaceAll('\r\n', '\n'), next = edit.newString.replaceAll('\r\n', '\n')
  if (!old || old === next || !before.includes(old)) reject()
  const parts = before.split(old)
  if (!edit.replaceAll && parts.length !== 2) reject()
  if (before.length + (parts.length - 1) * (next.length - old.length) > 1024 * 1024) reject()
  const after = parts.join(next)
  // Match on LF text. Preserve the file's existing CRLF convention on disk.
  const content = text.includes('\r\n') && !text.replaceAll('\r\n', '').includes('\n')
    ? after.replaceAll('\n', '\r\n') : after
  return { before, after, content }
}

function resultVersion(result: ReturnType<Session['publishVersioned']>) {
  if (result.ok) return result.version
  if (result.effect) throw new Error(result.effect === 'applied'
    ? 'file changed but confirmation failed' : 'file state unknown; verify before retrying')
  return reject()
}

// Resolve and consume one host target in the same live native dispatch.
// Never delegate an FS mutation to the unrestricted host service.
export function fileChanges(fs: Host['fs'], current: () => Stage) {
  const requests = new WeakMap<object, Request>()
  async function resolve(path: string, options: Options) {
    const { name, token, binding } = current()
    if (options.cwd !== binding.context.workspace || options.signal?.aborted) reject()
    const expected = canonicalPath(path, options.cwd)
    const target = await fs.resolve(path, options)
    if (!record(target) || current().token !== token || options.signal?.aborted || fs.processPath(target) !== expected) reject()
    requests.set(target, { name, path: expected, token })
    return target
  }
  function take(target: unknown, name: Mutation, signal?: AbortSignal) {
    const { token, call, session, key, service, external, binding } = current()
    if (!record(target)) reject()
    const request = requests.get(target)
    if (!request || (request.name !== name && !external) || request.token !== token || signal?.aborted ||
        fs.processPath(target) !== request.path) reject()
    requests.delete(target)
    const { context, snapshot } = binding
    const path = request.path
    const verdict = decide(snapshot, { context, key, effects: [{ effect: 'write', target: path }] })
    if (verdict.verdict !== 'allow') reject()
    const fields = () => ({ context, key, service, callId: call(), deadline: Date.now() + 30_000, target: path })
    return { fields, session, token }
  }

  async function writeText(
    target: unknown, content: string, intent?: unknown, signal?: AbortSignal, sandbox?: unknown,
  ) {
    if (sandbox !== undefined || typeof content !== 'string') reject()
    const { fields, token, session } = take(target, 'write', signal)
    let expectedVersion: string | undefined
    let mode: 'create' | 'overwrite'
    if (intent === undefined) {
      mode = await fs.stat(target, signal) === undefined ? 'create' : 'overwrite'
    } else if (record(intent) && intent.kind === 'createIfAbsent') mode = 'create'
    else if (record(intent) && intent.kind === 'replaceIfVersion' && typeof intent.version === 'string') {
      mode = 'overwrite'
      expectedVersion = intent.version
    } else reject()
    if (current().token !== token || signal?.aborted) reject()
    const version = resultVersion(session.publishVersioned({
      ...fields(), content, mode, ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    }))
    return { version, operation: mode === 'create' ? 'create' : 'update', before: null, after: content.replaceAll('\r\n', '\n') }
  }

  async function editText(
    target: unknown, edit: unknown, expected?: unknown, signal?: AbortSignal, sandbox?: unknown,
  ) {
    if (sandbox !== undefined) reject()
    const { fields, token, session } = take(target, 'edit', signal)
    const prior = session.readVersioned(fields())
    if (!prior.ok || (expected !== undefined && (!record(expected) || expected.version !== prior.version))) reject()
    const { before, after, content } = applyEdit(prior.value, edit)
    if (current().token !== token || signal?.aborted) reject()
    const version = resultVersion(session.publishVersioned({
      ...fields(), content, mode: 'overwrite', expectedVersion: prior.version,
    }))
    return { version, before, after }
  }
  return { resolve, writeText, editText }
}
