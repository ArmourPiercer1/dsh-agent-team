/**
 * U6 PR2 — REVIEW ROUND 1, PRESERVED: the non-Team native read control.
 *
 * WHAT THIS FILE IS NOW (Round 72, hosted-CI repair). It used to be the R1 fixes suite for the
 * retired execution route: the real `createTeamToolPlaneAssembly`, the real
 * `installScopedToolGuard` over the pinned scoped-registry double, and the Governance Center
 * kernel's lifecycle port. The A1 cut retired `tool-dispatch`, `governance-center` and the plane
 * assembly, so those legs retired WITH their subject (recorded per file in
 * `dev/agent-workflow/evidence/ute-a1/MIGRATED-SUITE-STATUS.md`, Round 72 table).
 *
 * ONE THING HERE IS NOT RETIRED, and CI demands it BY TEXT: the 保留非 Team Native 正控.
 * `scripts/eb3-ci-negative-controls.mjs` control `P1 non-Team-native-positive-preserved` requires
 * this file to carry
 *
 *     expect(run.bodies.length, 'non-Team native read rides on, unchanged').toBe(1)
 *
 * That assertion is a law about the CURRENT product, not about the retired route: an ordinary
 * (non-Team) install is never narrowed by Team governance. It is re-expressed over the seam the cut
 * left us with, and it is PAIRED with negative halves on the SAME double — the centre, installed for
 * a member whose compiled read lane denies the same read, stops the body; and a DISPOSED centre stops
 * narrowing anything. Without those halves "the body ran" could be true simply because the harness
 * cannot observe a refusal at all, which is the vacuous control the P1 law exists to prevent.
 */
import { describe, expect, it } from 'vitest'
import { nativeRideDouble } from './native-ride-double.mjs'
import type { AdmissionHostContext } from '../src/plugin/vnext/admission-port.mjs'

const lane = (allow: readonly string[] = [], ask: readonly string[] = [], deny: readonly string[] = []) =>
  ({ mode: 'restricted', allow, ask, deny })

/** A compiled member binding: the shape the centre's lane algebra reads. */
const binding = (over: Record<string, unknown> = {}) => ({
  agentId: 'agent-m1',
  sessionId: 'session-m1',
  instanceGeneration: 1,
  read: lane(['/work/in']),
  write: lane(['/work/in']),
  workspaceRoot: '/work/in',
  definitionSource: '@deepseek-ai/dsh-tool-fs',
  policyGeneration: 'gen-7',
  blueprintRevision: 'rev-2',
  owner: 'team-root-1',
  ...over,
})

/** Install the CURRENT centre on the double, wired to one member whose lanes `bound` describes. */
const installCentre = async (ctx: AdmissionHostContext, bound: Record<string, unknown>) => {
  const { installAdmissionPoint } = await import('../src/plugin/vnext/admission-port.mjs')
  const facts: unknown[] = []
  const dispose = installAdmissionPoint({
    ctx,
    resolveBinding: () => bound,
    record: (fact: unknown) => { facts.push(fact) },
  })
  return { facts, dispose }
}

describe('R1 preserved — the non-Team native read rides on, and the centre can STOP it', () => {
  it('CI-03 control: WITHOUT a plane the native read rides on, unchanged', async () => {
    // No centre, no plane, no guard: the ordinary install. This is the preserved positive.
    const double = nativeRideDouble({ names: ['read', 'grep'] })
    const run = await double.runCall({ callId: 'ci03-read-1', name: 'read', args: { file_path: '/etc/hostname' } })
    expect(run.bodies.length, 'non-Team native read rides on, unchanged').toBe(1)
    expect(run.refusal).toBeUndefined()
  })

  it('NEGATIVE CONTROL: the SAME double, with the centre bound to a denying read lane, runs no body', async () => {
    // Proves the control above is not vacuous: same call, same double, ONE difference — the centre
    // is installed and the member's compiled read lane does not include the path.
    const double = nativeRideDouble({ names: ['read', 'grep'] })
    const centre = await installCentre(double.ctx, binding({ read: lane([], [], ['/work/out']) }))
    try {
      const run = await double.runCall({ callId: 'ci03-read-neg', name: 'read', args: { file_path: '/work/out/doc.txt' } })
      expect(run.bodies.length, 'a read the compiled lane denies never reaches its body').toBe(0)
      expect(String(run.verdict?.reason ?? '')).toMatch(/LANE_DENY/u)
      expect(centre.facts.length, 'the refusal was decided by the centre, and recorded').toBe(1)
    } finally {
      centre.dispose()
    }
  })

  it('the positive survives DISPOSAL: a removed point narrows nothing', async () => {
    // The third direction of the same law: Team governance is scoped to its own install. Removing it
    // restores the ordinary install exactly — a centre that kept refusing after disposal would be a
    // global narrowing, which is the thing the non-Team control forbids.
    const double = nativeRideDouble({ names: ['read', 'grep'] })
    const centre = await installCentre(double.ctx, binding({ read: lane([], [], ['/work/out']) }))
    centre.dispose()
    const run = await double.runCall({ callId: 'ci03-read-after', name: 'read', args: { file_path: '/work/out/doc.txt' } })
    expect(run.bodies.length, 'a disposed centre narrows nothing').toBe(1)
  })
})

// ===================================================================================================
// ISSUE #869 — the MCP result that exceeds the V8 single-string limit gets a STRUCTURED face.
//
// Measured failure: a Member calls a mounted MCP tool, the third-party `@modelcontextprotocol/client`
// SDK materialises the result into one string, and a result > 512 MiB (V8 `MAX_STRING_LENGTH` =
// 0x1fffffe8 = 536,870,888) rejects with `RangeError: Cannot create a string longer than 0x1fffffe8
// characters`. The host renders only `Error: <message>`: no code, no way for the member to tell a
// size failure from a transport fault. The centre's `tools/execute` listener is the ONE seam that
// owns a catch around the body (post-execute is bypassed on a throw; tools/result return values are
// discarded), so the classifier lives there. These four legs pin its whole contract: the classified
// case, the NON-MCP guard, the verbatim-identity pass-through, and the untouched success path.
//
// The host double below is the SAME pinned waterfall shape as `nativeRideDouble`, extended to the
// `tools/execute` stage only: the chain is walked in registration order and the LAST `next()` calls
// the body. No boot, no DSH_HOME, no network.
// ===================================================================================================
{
  type ExecuteExec = { name: string; callId: string; arguments?: Record<string, unknown> }
  type ExecuteResult = {
    isError?: boolean
    content?: ReadonlyArray<{ type?: string; text?: string }>
    [key: string]: unknown
  }
  type ExecuteListener = (exec: ExecuteExec, next: () => Promise<ExecuteResult>) => Promise<ExecuteResult>

  /** Install the REAL centre on a double that can drive exactly one `tools/execute` waterfall. */
  const executeCentre = async () => {
    const listeners = new Map<string, ExecuteListener[]>()
    const tools = { guard: () => () => {} }
    const ctx = {
      get: (service: string) => (service === 'tools' ? tools : undefined),
      on (event: string, fn: ExecuteListener) {
        const chain = listeners.get(event) ?? []
        chain.push(fn)
        listeners.set(event, chain)
        return () => {
          listeners.set(event, (listeners.get(event) ?? []).filter((entry) => entry !== fn))
        }
      },
    } as unknown as AdmissionHostContext
    const { installAdmissionPoint } = await import('../src/plugin/vnext/admission-port.mjs')
    const dispose = installAdmissionPoint({
      ctx,
      resolveBinding: () => binding(),
      record: () => {},
    })
    const runExecute = async (exec: ExecuteExec, body: () => Promise<ExecuteResult>): Promise<ExecuteResult> => {
      const chain = listeners.get('tools/execute') ?? []
      let index = -1
      const next = async (): Promise<ExecuteResult> => {
        index += 1
        const fn = chain[index]
        if (fn === undefined) return body()
        return fn(exec, next)
      }
      return next()
    }
    return { runExecute, dispose }
  }

  const V8_STRING_LIMIT = 'Cannot create a string longer than 0x1fffffe8 characters'

  describe('#869 — an MCP result over the V8 string limit becomes a structured tool error', () => {
    it('869-1: an mcp__* tool rejecting with the RangeError yields the structured result, not a throw', async () => {
      const { runExecute, dispose } = await executeCentre()
      try {
        const result = await runExecute(
          { name: 'mcp__paper_fetch__get', callId: 'issue-869-1', arguments: {} },
          async () => { throw new RangeError(V8_STRING_LIMIT) },
        )
        expect(result.isError, 'the member sees a tool error, not a bare thrown message').toBe(true)
        expect(result.content, 'exactly ONE ordinary text block').toHaveLength(1)
        expect(result.content?.[0]?.type).toBe('text')
        const text = result.content?.[0]?.text ?? ''
        expect(text, 'a stable code the member can branch on').toContain('MCP_RESULT_EXCEEDS_V8_STRING_LIMIT')
        expect(text, 'the V8 limit is named').toContain('0x1fffffe8')
        expect(text, 'the bound is stated as >= 512 MiB').toContain('>= 512 MiB')
        expect(text, 'the true byte count is honestly UNKNOWN').toContain('UNKNOWN')
        expect(text, 'an actionable smaller-page hint').toContain('"encoding":"summary"')
      } finally {
        dispose()
      }
    })

    it('869-2: a NON-MCP tool with the SAME RangeError passes through unchanged (no over-broad matching)', async () => {
      const { runExecute, dispose } = await executeCentre()
      try {
        const error = new RangeError(V8_STRING_LIMIT)
        await expect(runExecute(
          { name: 'read', callId: 'issue-869-2', arguments: {} },
          async () => { throw error },
        )).rejects.toBe(error)
      } finally {
        dispose()
      }
    })

    it('869-3: an mcp__* tool rejecting with an UNRELATED error is rethrown verbatim (same object identity)', async () => {
      const { runExecute, dispose } = await executeCentre()
      try {
        const error = new Error('socket hang up')
        await expect(runExecute(
          { name: 'mcp__paper_fetch__get', callId: 'issue-869-3', arguments: {} },
          async () => { throw error },
        )).rejects.toBe(error)
      } finally {
        dispose()
      }
    })

    it('869-4: the successful path is untouched — the body result is returned as-is', async () => {
      const { runExecute, dispose } = await executeCentre()
      try {
        const success: ExecuteResult = { isError: false, content: [{ type: 'text', text: 'ok' }] }
        await expect(runExecute(
          { name: 'mcp__paper_fetch__get', callId: 'issue-869-4', arguments: {} },
          async () => success,
        )).resolves.toBe(success)
      } finally {
        dispose()
      }
    })
  })
}
