// @vitest-environment jsdom
/**
 * The global New Team entry (R118, frozen UI design §3.1 MUST): the
 * session-independent creation entry fixed at `sidebar.footer.action`.
 *
 * Coverage: the trigger row in both sidebar states (wide = visible label,
 * rail = icon-only + tooltip label; the accessible name is `New Team` in
 * both), the Team-owned creation overlay — opening it creates NO session
 * (§3.1), the panel is the T7 surface (no handoff block: no handoff face
 * or source is wired), the fresh empty draft per open, and close timings
 * (cancel button, backdrop click; TCM M4 two-stage v2: a successful
 * create-only closes the overlay as soon as the creation-path open lands
 * on the minted root — D-3 — while a create WITH initial work keeps the
 * overlay mounted on the opened Root until the DEFERRED admit settles,
 * and a second-stage (admit) failure keeps the overlay on the opened Root
 * with the work lane + a retry that re-sends ONLY the admit — never a New
 * Session).
 * R121: the fresh draft is prefilled with the workspace containing the
 * current session (no current session -> the Default workspace is
 * preserved).
 */
import { cleanup, fireEvent, render } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type {
  ProjectionSyncAssessment,
  RemoteCatalogGetParams, RemoteIntentProbeParams, RemoteResponse, RemoteSafeJsonValue,
  RemoteTeamAdmitInitialWorkParams, RemoteTeamCreateParamsV2,
} from '../../remote/src/index.js'
import type { TeamPresetRow } from '../src/model/team-intent-model.js'
import { NewTeamEntry, type NewTeamEntryProps } from '../src/ui/NewTeamEntry.js'
import { zh } from '../src/ui/locales.js'

const BP = 'bp-1'

/** The frozen catalog wire payload (one blueprint, two revisions). */
const CATALOG_DATA = { blueprints: [{ blueprintId: BP, revisions: [1, 2] }] }

/** The frozen catalog detail wire payload (the §6 display block). */
const DETAIL_DATA = {
  blueprint: {
    blueprintId: BP,
    revision: 2,
    displayName: 'Atlas',
    description: 'Atlas blueprint',
    metadata: { source: 'builtin' },
    members: [{ templateId: 'tpl-lead' }],
  },
}

/** An OPEN probe verdict (PASS rows are skipped by the parser). */
const OPEN_DATA = {
  compatibility: {
    status: 'OPEN',
    requirements: [{ outcome: 'PASS', requirementId: 'req-1', unavailableSubjects: [], detail: 'ok', complete: false }],
  },
}

/** One provenance-bearing success envelope (the wire shape, verbatim). */
function okResponse(data: unknown, method: string): RemoteResponse {
  return {
    ok: true,
    value: {
      data: data as RemoteSafeJsonValue,
      provenance: {
        origin: 'team-remote', method, endpoint: method, contractVersion: 1,
        requestToken: null, projectionGeneration: null, effectSequence: null,
      },
    },
  }
}

/** One typed failure envelope (the closed code + wire message kept verbatim). */
function errorResponse(code: string, message: string, method: string): RemoteResponse {
  return {
    ok: false,
    error: {
      code, message,
      details: { method, endpoint: method, contractVersion: 1, requestToken: null },
    },
  }
}

/** A controllable promise (the deferred admit assertions). */
function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** The creation face (every member a spy; the defaults are the happy path). */
interface EntryFace {
  listCatalog: () => Promise<RemoteResponse>
  getCatalog: (params: RemoteCatalogGetParams) => Promise<RemoteResponse>
  probeCompatibility: (params: RemoteIntentProbeParams) => Promise<RemoteResponse>
  teamCreate: (params: RemoteTeamCreateParamsV2) => Promise<RemoteResponse>
  teamAdmitInitialWork: (params: RemoteTeamAdmitInitialWorkParams) => Promise<RemoteResponse>
  openCreatedSession: (sessionId: string) => Promise<void>
  /** D4-A1: the post-mutation projection refresh (the overlay panel's success lane). */
  pullProjection: (teamSessionId: string) => Promise<ProjectionSyncAssessment>
  listAgentPresets: () => Promise<readonly TeamPresetRow[]>
  currentSessionId: () => string | null
}

function makeFace(overrides: Partial<EntryFace> = {}): EntryFace {
  return {
    listCatalog: vi.fn(() => Promise.resolve(okResponse(CATALOG_DATA, 'catalog.list'))),
    getCatalog: vi.fn(() => Promise.resolve(okResponse(DETAIL_DATA, 'catalog.get'))),
    probeCompatibility: vi.fn(() => Promise.resolve(okResponse(OPEN_DATA, 'intent.probe'))),
    teamCreate: vi.fn(() => Promise.resolve(okResponse({ path: 'ts-1', durable: true, bind: {} }, 'team.create'))),
    teamAdmitInitialWork: vi.fn(() => Promise.resolve(okResponse({ workOutcome: 'delivered' }, 'team.admitInitialWork'))),
    openCreatedSession: vi.fn(() => Promise.resolve()),
    // D4-A1: the post-mutation pull (the overlay create-success lane).
    pullProjection: vi.fn(() => Promise.resolve({ status: 'duplicate', receivedGeneration: 1 } as const)),
    listAgentPresets: vi.fn(() => Promise.resolve([
      { id: 'team', name: 'Team', isDefault: false },
    ] satisfies readonly TeamPresetRow[])),
    currentSessionId: () => null,
    ...overrides,
  }
}

/** One raw workspace feed row (the upstream `WorkspaceView` leaf fields). */
interface WorkspaceItem {
  readonly workspaceId: string
  readonly sessionIds: readonly string[]
  readonly path: string
  readonly title: string
  readonly createdAt: string
  readonly updatedAt: string
}

/** A `useWorkspaces` stub answering the component's `s => s.items` selector. */
function workspacesHook(items: readonly WorkspaceItem[]): NewTeamEntryProps['useWorkspaces'] {
  const state = { items }
  return ((selector: (s: typeof state) => unknown) =>
    selector(state)) as NewTeamEntryProps['useWorkspaces']
}

/**
 * The stub props (the owner `wide` flag + the injected face + the locale
 * seat). Empty workspace feed by default (the pre-R121 stub behavior: the
 * panel's workspace select stays unrendered).
 */
function entryProps(
  wide: boolean,
  face: EntryFace,
  workspaceItems: readonly WorkspaceItem[] = [],
): NewTeamEntryProps {
  return {
    wide,
    useSessions: () => { throw new Error('unused') },
    // 0.1.7: the ui-session GlobalStandardProps merge now carries
    // useSessionStatus/useSessionRetainInfo (0.1.5's useSessionPendingInteraction
    // was removed upstream) — never read by the Team components.
    useSessionStatus: (() => undefined) as NewTeamEntryProps['useSessionStatus'],
    useSessionRetainInfo: (() => undefined) as NewTeamEntryProps['useSessionRetainInfo'],
    useWorkspaces: workspaceItems.length > 0
      ? workspacesHook(workspaceItems)
      : (() => undefined) as NewTeamEntryProps['useWorkspaces'],
    // 0.1.7 full peer instantiation (F1 lockfile): the ui-layout
    // GlobalStandardProps augmentation requires usePanelInfo — a constant
    // snapshot selector, never read by the Team components.
    usePanelInfo: (sel) => sel({ activePanelId: null }),
    listCatalog: face.listCatalog,
    getCatalog: face.getCatalog,
    probeCompatibility: face.probeCompatibility,
    teamCreate: face.teamCreate,
    teamAdmitInitialWork: face.teamAdmitInitialWork,
    openCreatedSession: face.openCreatedSession,
    pullProjection: face.pullProjection,
    listAgentPresets: face.listAgentPresets,
    currentSessionId: face.currentSessionId,
    t: makeTranslate(zh),
  }
}

function entryButton(container: HTMLElement): HTMLButtonElement {
  const el = container.querySelector<HTMLButtonElement>('[data-new-team-entry]')
  if (el === null) throw new Error('the New Team entry did not render')
  return el
}

function blueprintSelect(container: HTMLElement): HTMLSelectElement {
  const el = container.querySelector<HTMLSelectElement>('[data-intent-blueprint]')
  if (el === null) throw new Error('the blueprint select did not render')
  return el
}

function createButton(container: HTMLElement): HTMLButtonElement {
  const el = container.querySelector<HTMLButtonElement>('[data-intent-create]')
  if (el === null) throw new Error('the create button did not render')
  return el
}

function workspaceSelect(container: HTMLElement): HTMLSelectElement {
  const el = container.querySelector<HTMLSelectElement>('[data-intent-workspace]')
  if (el === null) throw new Error('the workspace select did not render')
  return el
}

afterEach(cleanup)

describe('NewTeamEntry (sidebar.footer.action)', () => {
  it('renders the visible label wide and the icon-only rail with the accessible name (UI §3.1)', () => {
    const wide = render(<NewTeamEntry {...entryProps(true, makeFace())} />)
    const wideButton = entryButton(wide.container)
    expect(wideButton.getAttribute('aria-label')).toBe('新建团队')
    expect(wideButton.textContent).toContain('新建团队')
    expect(wide.container.querySelector('[data-new-team-overlay]')).toBeNull()

    const rail = render(<NewTeamEntry {...entryProps(false, makeFace())} />)
    const railButton = entryButton(rail.container)
    expect(railButton.getAttribute('aria-label')).toBe('新建团队')
    // Rail state: icon-only — no visible text label.
    expect(railButton.textContent ?? '').toBe('')
  })

  it('opens the Team-owned overlay on click: the T7 surface, no handoff block, loud unselected placeholder, create closed (UI §3.1/§4.1)', async () => {
    const face = makeFace()
    const view = render(<NewTeamEntry {...entryProps(true, face)} />)
    expect(view.container.querySelector('[data-new-team-overlay]')).toBeNull()
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-new-team-overlay]')).not.toBeNull()
    })
    const panel = view.container.querySelector('[data-team-creation-panel]')
    expect(panel).not.toBeNull()
    // The panel is the T7 surface: no handoff face/source is wired, so the
    // handoff block is absent entirely.
    expect(view.container.querySelector('[data-intent-handoff]')).toBeNull()
    // §3.1: opening the overlay created NO session (and no creation-path
    // open — the host mints the root only during team.create, D-3).
    expect(face.openCreatedSession).toHaveBeenCalledTimes(0)
    // The catalog lands: the loud unselected placeholder owns the empty
    // value and the create gate stays closed (R119 regression surface).
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    expect(blueprintSelect(view.container).value).toBe('')
    expect(blueprintSelect(view.container).querySelector('option[value=""]')?.textContent).toBe('选择蓝图…')
    expect(createButton(view.container).disabled).toBe(true)
  })

  it('closes the overlay on the cancel button and on a backdrop click (the dialog stop propagates)', async () => {
    const face = makeFace()
    const view = render(<NewTeamEntry {...entryProps(true, face)} />)
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-new-team-overlay]')).not.toBeNull()
    })
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    const cancel = view.container.querySelector<HTMLElement>('[data-intent-cancel]')
    if (cancel === null) throw new Error('the panel cancel button did not render')
    fireEvent.click(cancel)
    expect(view.container.querySelector('[data-new-team-overlay]')).toBeNull()

    // Reopen, then close through the backdrop itself (the dialog surface
    // swallows its own clicks — only the backdrop click closes).
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-new-team-overlay]')).not.toBeNull()
    })
    const dialog = view.container.querySelector<HTMLElement>('[role="dialog"]')
    if (dialog === null) throw new Error('the overlay dialog did not render')
    fireEvent.click(dialog)
    expect(view.container.querySelector('[data-new-team-overlay]')).not.toBeNull()
    fireEvent.click(view.container.querySelector('[data-new-team-overlay]')!)
    expect(view.container.querySelector('[data-new-team-overlay]')).toBeNull()
  })

  it('a successful create-only (no initial work) closes the overlay once the creation-path open lands on the minted root (UI §4.3 order; TCM M4 two-stage v2)', async () => {
    const teamCreateMock = vi.fn(
      (_params: RemoteTeamCreateParamsV2): Promise<RemoteResponse> =>
        Promise.resolve(okResponse({ path: 'ts-1', durable: true, bind: {} }, 'team.create')),
    )
    const face = makeFace({ teamCreate: teamCreateMock })
    const view = render(<NewTeamEntry {...entryProps(true, face)} />)
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-team-creation-panel]')).not.toBeNull()
    })
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    // The explicit pick (the placeholder owns the empty value).
    fireEvent.change(blueprintSelect(view.container), { target: { value: BP } })
    await vi.waitFor(() => {
      expect(createButton(view.container).disabled).toBe(false)
    })
    fireEvent.click(createButton(view.container))
    await vi.waitFor(() => {
      expect(face.openCreatedSession).toHaveBeenCalledTimes(1)
    })
    // The canonical order (TCM M4): the MINTED root id, then the v2 create
    // on that id (the host mints the session + starts the leader), then
    // the creation-path open of the SAME id — and the overlay closes as
    // soon as that open resolves (no initial work: create + open only).
    expect(face.teamCreate).toHaveBeenCalledTimes(1)
    const createParams = teamCreateMock.mock.calls[0]![0]!
    expect(typeof createParams.rootSessionId).toBe('string')
    expect(createParams.rootSessionId.startsWith('session-')).toBe(true)
    expect('initialWork' in createParams).toBe(false)
    expect(face.openCreatedSession).toHaveBeenCalledWith(createParams.rootSessionId)
    // No work was pending: the admit never ran.
    expect(face.teamAdmitInitialWork).toHaveBeenCalledTimes(0)
    expect(view.container.querySelector('[data-new-team-overlay]')).toBeNull()
  })

  it('a successful two-stage create (with initial work) keeps the overlay open until the DEFERRED admit settles (plan §7 minimum UI constraint)', async () => {
    const admitted = deferred<RemoteResponse>()
    const face = makeFace({
      teamAdmitInitialWork: vi.fn(
        (_params: RemoteTeamAdmitInitialWorkParams): Promise<RemoteResponse> => admitted.promise,
      ),
    })
    const view = render(<NewTeamEntry {...entryProps(true, face)} />)
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-team-creation-panel]')).not.toBeNull()
    })
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    fireEvent.change(blueprintSelect(view.container), { target: { value: BP } })
    fireEvent.change(
      view.container.querySelector<HTMLTextAreaElement>('[data-intent-initial-work]')!,
      { target: { value: 'deploy the harbor service' } },
    )
    await vi.waitFor(() => {
      expect(createButton(view.container).disabled).toBe(false)
    })
    fireEvent.click(createButton(view.container))
    // create → open already settled (the root is real and open)…
    await vi.waitFor(() => {
      expect(face.openCreatedSession).toHaveBeenCalledTimes(1)
    })
    expect(face.teamCreate).toHaveBeenCalledTimes(1)
    // …but the overlay stays MOUNTED on the opened Root while the deferred
    // admit is still in flight (no close-on-open anymore).
    expect(view.container.querySelector('[data-new-team-overlay]')).not.toBeNull()
    await act(async () => {
      admitted.resolve(okResponse({ workOutcome: 'delivered' }, 'team.admitInitialWork'))
    })
    // Terminal success: the overlay closes.
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-new-team-overlay]')).toBeNull()
    })
  })

  it('a second-stage (admit) failure keeps the overlay on the opened Root with the work lane + retry; the retry re-sends ONLY the admit and the success closes (plan §7; never a New Session)', async () => {
    const admitted = deferred<RemoteResponse>()
    let admitCalls = 0
    const admitMock = vi.fn(
      (_params: RemoteTeamAdmitInitialWorkParams): Promise<RemoteResponse> => {
        admitCalls += 1
        return admitCalls === 1
          ? Promise.resolve(errorResponse('TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED', 'the glue refused delivery', 'team.admitInitialWork'))
          : admitted.promise
      },
    )
    const face = makeFace({ teamAdmitInitialWork: admitMock })
    const view = render(<NewTeamEntry {...entryProps(true, face)} />)
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-team-creation-panel]')).not.toBeNull()
    })
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    fireEvent.change(blueprintSelect(view.container), { target: { value: BP } })
    fireEvent.change(
      view.container.querySelector<HTMLTextAreaElement>('[data-intent-initial-work]')!,
      { target: { value: 'deploy the harbor service' } },
    )
    await vi.waitFor(() => {
      expect(createButton(view.container).disabled).toBe(false)
    })
    fireEvent.click(createButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-create-error]')).toBeTruthy()
    })
    // The work lane (the real Root is open — the stage is `work`)…
    const lane = view.container.querySelector('[data-intent-create-error]')!
    expect(lane.getAttribute('data-intent-create-error-stage')).toBe('work')
    expect(lane.textContent).toContain('初始任务发送失败')
    // …and the overlay stays MOUNTED on the opened Root (it does NOT close
    // and does NOT fall into an ordinary New Session).
    expect(view.container.querySelector('[data-new-team-overlay]')).not.toBeNull()
    expect(face.openCreatedSession).toHaveBeenCalledTimes(1)
    // RETRY: ONLY the admit re-sends (same token + prompt; no re-create,
    // no re-open).
    fireEvent.click(view.container.querySelector('[data-intent-retry]')!)
    await vi.waitFor(() => {
      expect(face.teamAdmitInitialWork).toHaveBeenCalledTimes(2)
    })
    expect(face.teamCreate).toHaveBeenCalledTimes(1)
    expect(face.openCreatedSession).toHaveBeenCalledTimes(1)
    expect(admitMock.mock.calls[1]![0]).toEqual(admitMock.mock.calls[0]![0])
    await act(async () => {
      admitted.resolve(okResponse({ workOutcome: 'delivered' }, 'team.admitInitialWork'))
    })
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-new-team-overlay]')).toBeNull()
    })
  })

  it('prefills the fresh draft with the current session\'s workspace (R121: no Default-workspace orphaning)', async () => {
    const face = makeFace({ currentSessionId: () => 'sess-1' })
    const view = render(
      <NewTeamEntry
        {...entryProps(true, face, [
          { workspaceId: 'ws-1', sessionIds: ['sess-1'], path: 'C:/ws1', title: 'Ws One', createdAt: 'x', updatedAt: 'y' },
        ])}
      />,
    )
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-team-creation-panel]')).not.toBeNull()
    })
    // The fresh draft is prefilled: the workspace containing the current
    // session owns the select value (the user can still change it in the
    // panel, or clear it back to Default).
    expect(workspaceSelect(view.container).value).toBe('ws-1')
    // The create gate is unchanged: an explicit blueprint pick is still
    // required (the placeholder owns the empty value).
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    expect(blueprintSelect(view.container).value).toBe('')
    expect(createButton(view.container).disabled).toBe(true)
  })

  it('defaults the fresh draft to the ONLY registered workspace when no session is selected (R157: no workspace-less team)', async () => {
    const face = makeFace() // currentSessionId: () => null (the face default)
    const view = render(
      <NewTeamEntry
        {...entryProps(true, face, [
          { workspaceId: 'ws-1', sessionIds: ['sess-1'], path: 'C:/ws1', title: 'Ws One', createdAt: 'x', updatedAt: 'y' },
        ])}
      />,
    )
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-team-creation-panel]')).not.toBeNull()
    })
    // Live-trial finding (R152-B/R157): a global entry with no current session
    // used to open with NO workspace, so the team was bound to the runtime
    // default directory and no registry entry (侧边栏 未分组 + reload could not
    // restore the conversation). One registered Workspace is unambiguous, so the
    // draft starts on it — still visible and changeable in the panel.
    expect(workspaceSelect(view.container).value).toBe('ws-1')
    expect(view.container.querySelector('[data-intent-workspace-unset]')).toBeNull()
    expect(createButton(view.container).disabled).toBe(true)
  })

  it('keeps the empty Default value when SEVERAL workspaces exist and no session is selected (the panel names the risk)', async () => {
    const face = makeFace()
    const view = render(
      <NewTeamEntry
        {...entryProps(true, face, [
          { workspaceId: 'ws-1', sessionIds: ['sess-1'], path: 'C:/ws1', title: 'Ws One', createdAt: 'x', updatedAt: 'y' },
          { workspaceId: 'ws-2', sessionIds: ['sess-2'], path: 'C:/ws2', title: 'Ws Two', createdAt: 'x', updatedAt: 'y' },
        ])}
      />,
    )
    fireEvent.click(entryButton(view.container))
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-team-creation-panel]')).not.toBeNull()
    })
    expect(workspaceSelect(view.container).value).toBe('')
    // A silent pick among several workspaces would be worse than the explicit
    // hint: the panel says what an unset selection means.
    expect(view.container.querySelector('[data-intent-workspace-unset]')).not.toBeNull()
    expect(createButton(view.container).disabled).toBe(true)
  })
})
