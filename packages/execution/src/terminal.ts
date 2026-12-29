import { spawnSandbox, type Done } from './process.ts'
import type { LaunchPlan } from './sandbox/plan.ts'

export type TerminalLease = Readonly<{send:(data:string)=>void;stop:()=>Promise<Done>;completed:Promise<Done>}>

export async function startTerminal(
  plan: LaunchPlan,
  onOutput: (chunk: string) => void,
  maxBytes?: number,
): Promise<TerminalLease> {
  if (plan.mode !== 'pty') throw new Error('startTerminal requires a pty plan')
  const child = spawnSandbox(plan, onOutput, maxBytes)
  try {
    await child.ready
  } catch (error) {
    await child.completed
    throw error
  }
  return { send: child.send, stop: child.stop, completed: child.completed }
}
