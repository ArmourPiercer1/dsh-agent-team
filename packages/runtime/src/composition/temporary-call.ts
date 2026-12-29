import { temporaryShell, type Binding, type Installation } from '@dsh-agent-team/dsh-adapter'
import { openSession, type Receipt, type TemporaryBridge } from '@dsh-agent-team/execution'
import type { ApprovalView } from '@dsh-agent-team/runtime/application/approval'
import type { ShellPayload } from './shell-request.ts'

// Only the execution engine may consume, after constructing and validating its
// one-shot launch plan. The claimant follows that same invocation's receipt.
export async function temporaryCall(
  programs: Installation, binding: Binding, approval: ApprovalView, payload: ShellPayload,
  signal: AbortSignal, commit: (receipt: Promise<Receipt>) => boolean,
): Promise<Receipt> {
  const { context, snapshot } = binding
  const { callId, deadline, action, generation } = approval.payload
  const key = programs.bash?.capability.key
  if (!key || approval.status !== 'approved' || context.revision !== approval.revision ||
      context.subject.generation !== generation || signal.aborted ||
      action.source !== key.source || action.owner !== key.owner || action.name !== key.name) {
    throw new Error('inactive terminal permission')
  }
  const { command, read, write } = payload
  const receipt = Promise.withResolvers<Receipt>()
  let claimed = false
  const bridge: TemporaryBridge = {
    prepare(request) {
      if (request.context !== snapshot.context || request.service !== 'pty' ||
          request.key.source !== key.source || request.key.owner !== key.owner || request.key.name !== key.name ||
          request.callId !== callId || request.data !== command || request.deadline !== deadline ||
          claimed || signal.aborted) return
      return {
        grant: { read, write },
        consume() {
          if (claimed || signal.aborted || Date.now() >= deadline) return false
          claimed = true
          return commit(receipt.promise)
        },
      }
    },
  }
  const session = openSession(context, snapshot, temporaryShell(programs, binding, bridge))
  try {
    const result = await session.run({ context, key, service: 'pty', callId, deadline, kind: 'temporary', data: command, signal })
    receipt.resolve(result)
    return result
  } catch (error) {
    receipt.resolve({ kind: 'unknown', code: null, output: '', truncated: false })
    throw error
  } finally {
    await session.close()
  }
}
