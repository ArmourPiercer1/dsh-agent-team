/**
 * pty-per-tool-lane — the PER-TOOL lane of the governed PTY (2026-12-11).
 *
 * WHAT THIS PINS. The PTY is the execution vehicle of a process-class ToolBinding, so the OS
 * profile it runs under is compiled from THAT binding's lane (Member ceiling ∩ the binding's
 * `io`), not from the bare ceiling. Three links make the chain, and each is pinned in the place
 * that can actually observe it:
 *
 *  1. the binding's lane is COMPILED and carried — `ADM-134` in the admission suite
 *     asserts `compiled.bindings[].effective` is the intersection, not the ceiling;
 *  2. `install.ts` hands THAT lane to `createGovernedPtyTerminalFace`
 *     (`input.subprocess.effective ?? ceiling`, the realm's folded shell lane);
 *  3. the face's OS profile is `narrowSandboxPolicy(base, lane)` — pinned HERE as a pure law,
 *     because the alternative is mounting a real `/dev/pts` in a unit test.
 *
 * The live end-to-end form of the same claim (a `bash` write inside the tool lane succeeds and a
 * write that is inside the CEILING but outside the TOOL lane fails with EROFS) is measured by the
 * D4 boot world, not here.
 *
 * @module test/pty-per-tool-lane
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { narrowSandboxPolicy } from '../team-services/src/terminal-pty.js'
import type { PathRuleSet } from '../member-io-policy/src/types.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const lane = (allow: readonly string[], deny: readonly string[] = []): PathRuleSet => ({ mode: 'restricted', allow, ask: [], deny })
const wide: PathRuleSet = { mode: 'all', allow: [], ask: [], deny: [] }

describe('the governed PTY runs on the lane it is handed, not on a wider one', () => {
  it('a cwd inside the ToolBinding lane is writable, at the LANE root', () => {
    const result = narrowSandboxPolicy(
      { mode: 'workspace-write', workspaceRoot: '/work/team/docs', sessionId: 's' },
      { memberIdentity: 'm', read: lane(['/work/team']), write: lane(['/work/team/docs']) },
    )
    expect(result.policy.mode).toBe('workspace-write')
    expect(result.policy.workspaceRoot).toBe('/work/team/docs')
    expect(result.writeRoot).toBe('/work/team/docs')
  })

  it('a cwd inside the CEILING but outside the ToolBinding lane has NO writable root', () => {
    // The decisive case: the ceiling would allow `/work/team/out`, the tool lane does not. If the
    // face compiled from the ceiling the shell would be writable there — the per-tool permission
    // would be decorative.
    const result = narrowSandboxPolicy(
      { mode: 'workspace-write', workspaceRoot: '/work/team/out', sessionId: 's' },
      { memberIdentity: 'm', read: lane(['/work/team']), write: lane(['/work/team/docs']) },
    )
    expect(result.writeRoot).toBeNull()
    expect(result.policy.mode).toBe('read-only')
    expect(result.reason).toBe('no-writable-root')
  })

  it('a denied subtree inside the lane removes that root (deny wins over allow)', () => {
    const result = narrowSandboxPolicy(
      { mode: 'workspace-write', workspaceRoot: '/work/team/docs/secret', sessionId: 's' },
      {
        memberIdentity: 'm',
        read: lane(['/work/team']),
        write: lane(['/work/team/docs'], ['/work/team/docs/secret']),
      },
    )
    expect(result.writeRoot).toBeNull()
    expect(result.policy.mode).toBe('read-only')
  })

  it('the ceiling still bounds the mode: an all-lane never lifts the deployment mode', () => {
    const result = narrowSandboxPolicy(
      { mode: 'read-only', workspaceRoot: '/work/team', sessionId: 's' },
      { memberIdentity: 'm', read: wide, write: wide },
    )
    expect(result.policy.mode).toBe('read-only')
  })
})

describe('install.ts hands the SHELL LANE (not the ceiling) to the PTY face', () => {
  it('the PTY mount reads `input.subprocess.effective` and falls back to the ceiling only when absent', () => {
    // A SOURCE-LEVEL pin: the wiring is three lines and the failure mode (quietly using the
    // ceiling) is invisible in every test that declares `toolBindings.io` equal to the ceiling.
    // The live world covers the behaviour; this covers that the behaviour cannot be removed
    // without a red here.
    const source = readFileSync(join(HERE, '..', 'team-services', 'src', 'install.ts'), 'utf8')
    expect(source).toMatch(/const ptyLane = input\.subprocess\?\.effective \?\? \{/)
    expect(source).toMatch(/memberIdentity: ptyLane\.memberIdentity,\s*\n\s*read: ptyLane\.read,\s*\n\s*write: ptyLane\.write,/)
  })
})
