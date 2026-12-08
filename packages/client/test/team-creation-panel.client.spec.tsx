// @vitest-environment jsdom
/**
 * The New Team creation panel (P9-T7, S5-A; UI doc §3–§9, Gate P9-G5):
 * the catalog picker with per-row display names (the frozen `catalog.list`
 * / `catalog.get`), the revision select, the native workspace picker
 * (hidden on an empty feed), the runtime AgentPreset select (UI §7: the
 * `team` row preselected, free switching re-runs the probe), the
 * initial-work draft, and the live `intent.probe` compatibility block —
 * PASS ✓ Ready, WARNING list + explicit (never default-checked)
 * acknowledgement, FATAL ✕ with the §7.4 complete-persona remedy and NO
 * Continue-anyway.
 *
 * Create sequence coverage (UI §4.3 canonical order, locked T7; D-3
 * revision; TCM M4 two-stage v2, plan §15.6): minted root id
 * (`session-<uuid>`, no native pre-create) → `team.create` v2
 * (workspace-aware, CREATE-ONLY — the selected workspace's PATH, NO
 * initialWork field) → `openCreatedSession(rootId)` BEFORE the work →
 * `team.admitInitialWork` v2 (the deferred creation-time initial work,
 * same root + the draft-owned stable token + the snapshot prompt). A
 * typed create/open failure keeps the verbatim error + the retained-root
 * note + a retry that reuses the SAME minted id (G5: no optimistic
 * authority patch anywhere, the rendered state stays projection-driven);
 * a typed second-stage (work) failure keeps the REAL ROOT open with the
 * work lane + a retry that re-sends ONLY the admit (same token + prompt);
 * an unknown selected workspace sends NO RPC; a changed draft cannot
 * alter a started create's parameters (the snapshot wins).
 *
 * The draft is parent-held here (the harness mirrors TeamView, which owns
 * the draft in view state so it persists within the page run, UI §5.3).
 * The panel never mutates the draft in place: every control goes through
 * `onDraftChange`.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type {
  RemoteCatalogGetParams, RemoteIntentProbeParams, RemoteResponse, RemoteSafeJsonValue,
  RemoteTeamAdmitInitialWorkParams, RemoteTeamCreateParamsV2,
} from '../../remote/src/index.js'
import type {
  TeamIntentDraft, TeamPresetRow, TeamWorkspaceOption,
} from '../src/model/team-intent-model.js'
import { emptyTeamIntentDraft } from '../src/model/team-intent-model.js'
import { TeamCreationPanel } from '../src/ui/TeamCreationPanel.js'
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
    members: [{ templateId: 'tpl-lead' }, { templateId: 'tpl-mate' }],
  },
}

/** An OPEN probe verdict (PASS rows are skipped by the parser). */
const OPEN_DATA = {
  compatibility: {
    status: 'OPEN',
    requirements: [{ outcome: 'PASS', requirementId: 'req-1', unavailableSubjects: [], detail: 'ok', complete: false }],
  },
}

/** A BLOCKED_WARNING verdict (the §9.2 warning list + local ack gate). */
const WARNING_DATA = {
  compatibility: {
    status: 'BLOCKED_WARNING',
    requirements: [
      {
        outcome: 'WARNING', requirementId: 'req-gpu', unavailableSubjects: ['env-gpu'],
        detail: 'GPU pool unavailable', complete: false,
      },
    ],
  },
}

/** The §7.4 complete-persona preset conflict (FATAL + the frozen reason code). */
const FATAL_PERSONA_DATA = {
  compatibility: {
    status: 'BLOCKED_FATAL',
    requirements: [
      {
        outcome: 'FATAL', requirementId: 'req-persona', unavailableSubjects: [],
        detail: 'preset owns a complete system persona', complete: true,
        reasonCode: 'TEAM_PERSONA_COMPLETE_PRESET_CONFLICT',
      },
    ],
  },
}

// THE REAL SHIPPED PRESET IDS. The pre-round-127 fixture invented `team`/`solo`,
// which are not shipped agent presets; since pre-alpha3 PR-E (plan §E.3) the
// persona environment fact carries the OBSERVED KIND (`standard` | `complete`,
// roster in `PRESET_PERSONA_KIND_ROSTER`), so an invented id takes the
// documented fail-loud lane (`available: false`) instead of reading as a
// composable preset. These are the ids the pinned host's web bundle ships
// (`tests/deepseek-harness-test-use/packages/bundle/web-app/presets/`).
const PRESETS: readonly TeamPresetRow[] = [
  { id: 'standard', name: 'Standard 运行时', isDefault: false },
  { id: 'cordis', name: 'Cordis', isDefault: true },
  { id: 'minimal', name: 'Minimal', isDefault: false },
]

/** R168: the host's one-line activation diagnostic on an unmountable row. */
const BROKEN_REASON = 'tool-schedule 未启动'

const WORKSPACE: readonly TeamWorkspaceOption[] = [
  { id: 'wsp-1', title: '工作区一', path: 'C:\\work\\one' },
]

/** The preselected blueprint draft (the probe fires on mount). */
const BP_DRAFT: TeamIntentDraft = { ...emptyTeamIntentDraft, blueprintId: BP, revision: 2, presetId: 'standard' }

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

/** A controllable promise (the mid-flight create assertions). */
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
interface PanelFace {
  listCatalog: () => Promise<RemoteResponse>
  getCatalog: (params: RemoteCatalogGetParams) => Promise<RemoteResponse>
  probeCompatibility: (params: RemoteIntentProbeParams) => Promise<RemoteResponse>
  teamCreate: (params: RemoteTeamCreateParamsV2) => Promise<RemoteResponse>
  teamAdmitInitialWork: (params: RemoteTeamAdmitInitialWorkParams) => Promise<RemoteResponse>
  listAgentPresets: () => Promise<readonly TeamPresetRow[]>
}

function makeFace(overrides: Partial<PanelFace> = {}): PanelFace {
  return {
    listCatalog: vi.fn(() => Promise.resolve(okResponse(CATALOG_DATA, 'catalog.list'))),
    getCatalog: vi.fn(() => Promise.resolve(okResponse(DETAIL_DATA, 'catalog.get'))),
    probeCompatibility: vi.fn(() => Promise.resolve(okResponse(OPEN_DATA, 'intent.probe'))),
    teamCreate: vi.fn(() => Promise.resolve(okResponse({ path: 'root-1', durable: true, bind: {} }, 'team.create'))),
    teamAdmitInitialWork: vi.fn(() => Promise.resolve(okResponse({ workOutcome: 'delivered' }, 'team.admitInitialWork'))),
    listAgentPresets: vi.fn(() => Promise.resolve(PRESETS)),
    ...overrides,
  }
}

/**
 * The harness mirrors TeamView's ownership of the draft (UI §5.3: the draft
 * is page-run UI state only — never authority) so the panel stays
 * controlled exactly as in the view.
 */
function PanelHarness(props: {
  readonly face: PanelFace
  readonly openCreatedSession?: ((sessionId: string) => Promise<void>) | undefined
  readonly workspaces?: readonly TeamWorkspaceOption[]
  readonly initialDraft?: TeamIntentDraft
  readonly onCancel?: (() => void) | undefined
  readonly onCreated?: (() => void) | undefined
  readonly announceCreatedTeam?: ((teamSessionId: string) => void) | undefined
  readonly onDraftChangeSpy?: ((draft: TeamIntentDraft) => void) | undefined
}) {
  const [draft, setDraft] = useState<TeamIntentDraft>(props.initialDraft ?? emptyTeamIntentDraft)
  return (
    <TeamCreationPanel
      listCatalog={props.face.listCatalog}
      getCatalog={props.face.getCatalog}
      probeCompatibility={props.face.probeCompatibility}
      teamCreate={props.face.teamCreate}
      teamAdmitInitialWork={props.face.teamAdmitInitialWork}
      listAgentPresets={props.face.listAgentPresets}
      openCreatedSession={props.openCreatedSession ?? (async () => undefined)}
      workspaces={props.workspaces ?? []}
      draft={draft}
      onDraftChange={(next) => {
        props.onDraftChangeSpy?.(next)
        setDraft(next)
      }}
      onCancel={props.onCancel ?? (() => undefined)}
      onCreated={props.onCreated}
      announceCreatedTeam={props.announceCreatedTeam}
      t={makeTranslate(zh)}
    />
  )
}

function blueprintSelect(container: HTMLElement): HTMLSelectElement {
  const el = container.querySelector<HTMLSelectElement>('[data-intent-blueprint]')
  if (el === null) throw new Error('the blueprint select did not render')
  return el
}

function revisionSelect(container: HTMLElement): HTMLSelectElement {
  const el = container.querySelector<HTMLSelectElement>('[data-intent-revision]')
  if (el === null) throw new Error('the revision select did not render')
  return el
}

function presetSelect(container: HTMLElement): HTMLSelectElement {
  const el = container.querySelector<HTMLSelectElement>('[data-intent-preset]')
  if (el === null) throw new Error('the preset select did not render')
  return el
}

function ackCheckbox(container: HTMLElement): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>('[data-intent-ack] input[type="checkbox"]')
}

function createButton(container: HTMLElement): HTMLButtonElement {
  const el = container.querySelector<HTMLButtonElement>('[data-intent-create]')
  if (el === null) throw new Error('the create button did not render')
  return el
}

afterEach(cleanup)

describe('TeamCreationPanel', () => {
  it('loads the catalog rows with the per-row display names and preselects the default runtime preset (S0 seam, UI §6/§7.2)', async () => {
    const face = makeFace()
    const view = render(<PanelHarness face={face} />)
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    const options = [...blueprintSelect(view.container).querySelectorAll('option')]
      .filter(option => option.value !== '')
    expect(options.map(option => option.textContent)).toEqual(['Atlas (rev 2)'])
    // The §7.2 default over a HOST-ONLY roster (`PRESETS` mirrors the host
    // web-app bundle: no shipped `team-` row, flagged default `cordis`).
    // Issue #866: the selector prefers a shipped `team-<default family>` row,
    // then any `team-` row, and otherwise falls back to the flagged default —
    // the literal `team` id ships nowhere. The merged real roster (host +
    // `team-standard` / `team-cordis`) is covered by its own arm below.
    expect(presetSelect(view.container).value).toBe('cordis')
    expect(presetSelect(view.container).disabled).toBe(false)
  })

  it('preselects the shipped team preset on the real merged roster (issue #866; browser VOM E1)', async () => {
    // The roster a real install actually serves (2026-12-07 trial VOM): the
    // host web-app presets with `standard` flagged default, merged with the
    // plugin's shipped `team-standard` / `team-cordis`. Before #866 the
    // dialog preselected `standard` here — the non-team host default.
    const face = makeFace({
      listAgentPresets: vi.fn(() => Promise.resolve([
        { id: 'standard', name: 'Standard 运行时', isDefault: true },
        { id: 'ptc', name: 'PTC', isDefault: false },
        { id: 'minimal', name: 'Minimal', isDefault: false },
        { id: 'cordis', name: 'Cordis', isDefault: false },
        { id: 'a5sf-governed-member', name: 'A5SF Governed Member', isDefault: false },
        { id: 'team-standard', name: 'Team Standard', isDefault: false },
        { id: 'team-cordis', name: 'Team Cordis', isDefault: false },
      ])),
    })
    const view = render(<PanelHarness face={face} />)
    await vi.waitFor(() => {
      expect(presetSelect(view.container).value).toBe('team-standard')
    })
    expect(presetSelect(view.container).disabled).toBe(false)
  })

  it('renders a broken preset as a DISABLED option carrying the host reason (R168: visible, never dropped)', async () => {
    const face = makeFace({
      listAgentPresets: vi.fn(() => Promise.resolve([
        ...PRESETS,
        { id: 'team-standard', name: 'Team Standard', isDefault: false, broken: BROKEN_REASON },
      ])),
    })
    const view = render(<PanelHarness face={face} />)
    await vi.waitFor(() => {
      expect(presetSelect(view.container).value).toBe('cordis')
    })
    const option = [...presetSelect(view.container).querySelectorAll('option')]
      .find(candidate => candidate.value === 'team-standard')
    expect(option).toBeTruthy()
    expect(option!.disabled).toBe(true)
    expect(option!.textContent).toBe(`Team Standard（不可用：${BROKEN_REASON}）`)
    // The broken row did not become the default: the usable flagged row did.
    expect(presetSelect(view.container).value).toBe('cordis')
  })

  it('default selection skips a broken preferred row and never silently substitutes another (R168)', async () => {
    // `team` is the §7.2 preferred id; the broken one must not be preselected,
    // while the provider-flagged usable row is the legitimate fallback.
    const skipped = makeFace({
      listAgentPresets: vi.fn(() => Promise.resolve([
        { id: 'team', name: 'Team', isDefault: false, broken: BROKEN_REASON },
        { id: 'cordis', name: 'Cordis', isDefault: true },
      ])),
    })
    const view = render(<PanelHarness face={skipped} />)
    await vi.waitFor(() => {
      expect(presetSelect(view.container).value).toBe('cordis')
    })
    cleanup()

    // A broken flagged default and no usable flagged row: NO preselect (the
    // explicit placeholder owns the empty state) — never the broken row.
    const noFallback = makeFace({
      listAgentPresets: vi.fn(() => Promise.resolve([
        { id: 'team-standard', name: 'Team Standard', isDefault: true, broken: BROKEN_REASON },
        { id: 'cordis', name: 'Cordis', isDefault: false },
      ])),
    })
    const empty = render(<PanelHarness face={noFallback} />)
    await vi.waitFor(() => {
      expect(presetSelect(empty.container).querySelectorAll('option').length).toBe(3)
    })
    expect(presetSelect(empty.container).value).toBe('')
    expect([...presetSelect(empty.container).querySelectorAll('option')]
      .some(option => option.value === '' && option.disabled)).toBe(true)
  })

  it('shows the actionable status line with the verbatim reason when a broken preset is selected (R168)', async () => {
    const face = makeFace({
      listAgentPresets: vi.fn(() => Promise.resolve([
        ...PRESETS,
        { id: 'team-standard', name: 'Team Standard', isDefault: false, broken: BROKEN_REASON },
      ])),
    })
    const view = render(
      <PanelHarness
        face={face}
        initialDraft={{ ...BP_DRAFT, presetId: 'team-standard' }}
      />,
    )
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-preset-broken]')).toBeTruthy()
    })
    const line = view.container.querySelector('[data-intent-preset-broken]')
    expect(line!.textContent).toBe(
      `运行时预设 Team Standard 无法在当前宿主挂载：${BROKEN_REASON}。请选择其他运行时预设后再创建团队。`,
    )
    // The disabled option still displays the selected broken preset (the
    // draft is not silently re-pointed at a usable row).
    expect(presetSelect(view.container).value).toBe('team-standard')
  })

  it('shows the verbatim catalog failure note and keeps the picker disabled (loud, never silent)', async () => {
    const face = makeFace({
      listCatalog: vi.fn(() => Promise.resolve(errorResponse('CATALOG_UNAVAILABLE', 'catalog store down', 'catalog.list'))),
    })
    const view = render(<PanelHarness face={face} />)
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-catalog-error]')).toBeTruthy()
    })
    expect(view.container.querySelector('[data-intent-catalog-error]')?.textContent)
      .toBe('蓝图目录加载失败：CATALOG_UNAVAILABLE: catalog store down')
    expect(blueprintSelect(view.container).disabled).toBe(true)
  })

  it('selecting a blueprint loads the detail block and fires the persona-fact probe (S5-A, UI §6/§7)', async () => {
    const face = makeFace()
    const view = render(<PanelHarness face={face} />)
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
      expect(presetSelect(view.container).disabled).toBe(false)
    })
    fireEvent.change(blueprintSelect(view.container), { target: { value: BP } })
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-detail]')).toBeTruthy()
    })
    expect(view.container.querySelector('[data-intent-detail-name]')?.textContent).toBe('Atlas')
    expect(view.container.querySelector('[data-intent-detail-source]')?.textContent).toBe('builtin')
    expect(view.container.querySelector('[data-intent-detail-description]')?.textContent).toBe('Atlas blueprint')
    expect(view.container.querySelector('[data-intent-detail-templates]')?.textContent).toBe('2')
    // The revision select defaults to the latest.
    const revisions = [...revisionSelect(view.container).querySelectorAll('option')].map(option => option.value)
    expect(revisions).toEqual(['1', '2'])
    expect(revisionSelect(view.container).value).toBe('2')
    // Exactly one probe: the selected preset travels ONLY as the persona
    // environment fact (the only frozen environment channel).
    expect(face.probeCompatibility).toHaveBeenCalledTimes(1)
    expect(face.probeCompatibility).toHaveBeenCalledWith({
      blueprintId: BP,
      blueprintRevision: 2,
      environmentFacts: [{ domain: 'persona', subject: 'standard', available: true, generation: 0 }],
    })
    await vi.waitFor(() => {
      expect(view.container.querySelector<HTMLElement>('[data-intent-compatibility]')?.dataset.intentStatus).toBe('OPEN')
    })
    expect(view.container.querySelector('[data-intent-compatibility]')?.textContent).toContain('✓ 就绪')
  })

  it('an OPEN verdict enables Create with the work-aware label (UI §9)', async () => {
    const face = makeFace()
    const view = render(<PanelHarness face={face} initialDraft={BP_DRAFT} />)
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    expect(button.textContent).toBe('创建团队')
    const work = view.container.querySelector<HTMLTextAreaElement>('[data-intent-initial-work]')
    if (work === null) throw new Error('the initial-work textarea did not render')
    fireEvent.change(work, { target: { value: '  调研 X ' } })
    expect(createButton(view.container).textContent).toBe('创建并发送')
  })

  it('a BLOCKED_WARNING verdict lists the warnings and gates Create behind the explicit ack (UI §9.2)', async () => {
    const face = makeFace({
      probeCompatibility: vi.fn(() => Promise.resolve(okResponse(WARNING_DATA, 'intent.probe'))),
    })
    const view = render(<PanelHarness face={face} initialDraft={BP_DRAFT} />)
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-warning]')).toBeTruthy()
    })
    const row = view.container.querySelector('[data-intent-warning]')
    expect(row).toBeTruthy()
    expect(row!.querySelectorAll('span').length).toBe(3)
    expect(row!.textContent).toContain('需求 req-gpu')
    expect(row!.textContent).toContain('不可用: env-gpu')
    expect(row!.textContent).toContain('GPU pool unavailable')
    const button = createButton(view.container)
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe('确认警告并创建')
    const box = ackCheckbox(view.container)
    expect(box).not.toBeNull()
    expect(box!.checked).toBe(false)
    fireEvent.click(box!)
    expect(createButton(view.container).disabled).toBe(false)
  })

  it('a new probe verdict resets the local ack (the frozen engine drift semantics, UI §9.2)', async () => {
    const face = makeFace({
      probeCompatibility: vi.fn(() => Promise.resolve(okResponse(WARNING_DATA, 'intent.probe'))),
    })
    const view = render(<PanelHarness face={face} initialDraft={BP_DRAFT} />)
    await vi.waitFor(() => {
      expect(ackCheckbox(view.container)).not.toBeNull()
    })
    fireEvent.click(ackCheckbox(view.container)!)
    expect(createButton(view.container).disabled).toBe(false)
    // A revision change re-runs the probe; the new verdict binds a new
    // mismatch set → the ack must land unchecked again.
    fireEvent.change(revisionSelect(view.container), { target: { value: '1' } })
    await vi.waitFor(() => {
      const box = ackCheckbox(view.container)
      expect(box).not.toBeNull()
      expect(box!.checked).toBe(false)
    })
    expect(createButton(view.container).disabled).toBe(true)
  })

  it('a complete-persona preset FATAL disables Create with the §7.4 remedy and no Continue-anyway', async () => {
    const face = makeFace({
      probeCompatibility: vi.fn(() => Promise.resolve(okResponse(FATAL_PERSONA_DATA, 'intent.probe'))),
    })
    const view = render(<PanelHarness face={face} initialDraft={BP_DRAFT} />)
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-fatal]')).toBeTruthy()
    })
    expect(view.container.querySelector('[data-intent-fatal]')?.textContent)
      .toContain('✕ 团队无法创建')
    expect(view.container.querySelector('[data-intent-fatal]')?.textContent)
      .toContain('需求 req-persona — preset owns a complete system persona')
    expect(view.container.querySelector('[data-intent-fatal]')?.textContent)
      .toBe('✕ 团队无法创建需求 req-persona — preset owns a complete system persona该运行时预设拥有完整的系统人格，无法承载此团队蓝图的 Leader/Member 身份（不改变 DSH 核心语义）。')
    expect(ackCheckbox(view.container)).toBeNull()
    expect(view.container.querySelector('[data-intent-retry]')).toBeNull()
    expect(createButton(view.container).disabled).toBe(true)
  })

  it('switching the runtime preset re-runs the probe with the new persona fact (UI §7.3)', async () => {
    const face = makeFace()
    const view = render(<PanelHarness face={face} initialDraft={BP_DRAFT} />)
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    // Switching to the `minimal` (web-bundle COMPLETE) preset changes the persona
    // fact's KIND (`standard` -> `complete`), so the last call is observably new:
    // an arm that only re-asserted `standard` would be green even if no re-probe
    // happened. The verdict itself is this fixture's mock; the engine's
    // classification of the complete kind is covered by its own suites.
    fireEvent.change(presetSelect(view.container), { target: { value: 'minimal' } })
    await vi.waitFor(() => {
      expect(face.probeCompatibility).toHaveBeenLastCalledWith({
        blueprintId: BP,
        blueprintRevision: 2,
        environmentFacts: [{ domain: 'persona', subject: 'complete', available: false, generation: 0 }],
      })
    })
    // The OPEN verdict still lands: Create stays enabled.
    await vi.waitFor(() => {
      expect(createButton(view.container).disabled).toBe(false)
    })
  })

  it('create happy path (TCM M4 two-stage v2): the workspace PATH enters the v2 create (CREATE-ONLY), the Root opens BEFORE the admit, and the admit reuses the same root + stable token + prompt (UI §4.3 order; plan §15.6)', async () => {
    const created = deferred<RemoteResponse>()
    const teamCreateMock = vi.fn(
      (_params: RemoteTeamCreateParamsV2): Promise<RemoteResponse> => created.promise,
    )
    // Call-order recorder (the frozen §1.1 order, race-free: the assertion
    // is on the relative order of the two calls, not on a zero-call window
    // that a microtask flush can cross — the window form flaked under the
    // post-TCM-M4 environment, reproduced 3/3 on the 0.1.5 graph too).
    const callOrder: string[] = []
    const admitMock = vi.fn(
      (_params: RemoteTeamAdmitInitialWorkParams): Promise<RemoteResponse> => {
        callOrder.push('admit')
        return Promise.resolve(okResponse({ workOutcome: 'delivered' }, 'team.admitInitialWork'))
      },
    )
    const face = makeFace({ teamCreate: teamCreateMock, teamAdmitInitialWork: admitMock })
    const openCreatedSession = vi.fn(async () => {
      callOrder.push('open')
    })
    const onCreated = vi.fn(() => undefined)
    const view = render(
      <PanelHarness
        face={face}
        openCreatedSession={openCreatedSession}
        workspaces={WORKSPACE}
        initialDraft={{ ...BP_DRAFT, workspaceId: 'wsp-1', initialWork: ' 调研 ' }}
        onCreated={onCreated}
      />,
    )
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    fireEvent.click(button)
    // CREATING: the label flips and the cluster disables.
    expect(createButton(view.container).textContent).toBe('正在创建…')
    expect(createButton(view.container).disabled).toBe(true)
    // D-3: the id is minted client-side (the `session-` shape) — no native
    // pre-creation anywhere; the host mints the session under this id.
    await vi.waitFor(() => {
      expect(face.teamCreate).toHaveBeenCalledTimes(1)
    })
    const createParams = teamCreateMock.mock.calls[0]![0]!
    expect(typeof createParams.rootSessionId).toBe('string')
    expect(createParams.rootSessionId.startsWith('session-')).toBe(true)
    expect(createParams.blueprintId).toBe(BP)
    expect(createParams.blueprintRevision).toBe(2)
    // The selected workspace travels as its OPTION PATH (never the id)…
    expect(createParams.workspace).toBe('C:\\work\\one')
    // …and the v2 create is CREATE-ONLY: NO initialWork field at all (the
    // deferred work travels the v2-only admit after the root is open).
    expect('initialWork' in createParams).toBe(false)
    await act(async () => {
      created.resolve(okResponse({ path: createParams.rootSessionId, durable: true, bind: {} }, 'team.create'))
    })
    // The open happens BEFORE the admit (the frozen §1.1 order).
    await vi.waitFor(() => {
      expect(openCreatedSession).toHaveBeenCalledTimes(1)
    })
    expect(openCreatedSession).toHaveBeenCalledWith(createParams.rootSessionId)
    await vi.waitFor(() => {
      expect(admitMock).toHaveBeenCalledTimes(1)
    })
    // …and strictly before: the open call precedes the admit call (the
    // race-free form of the window assertion above).
    expect(callOrder.indexOf('open')).toBeGreaterThanOrEqual(0)
    expect(callOrder.indexOf('open')).toBeLessThan(callOrder.indexOf('admit'))
    // The admit reuses the SAME root + the draft-owned stable token + the
    // TRIMMED prompt (the frozen §7.7 retry identity).
    const admitParams = admitMock.mock.calls[0]![0]!
    expect(admitParams.rootSessionId).toBe(createParams.rootSessionId)
    expect(admitParams.prompt).toBe('调研')
    expect(typeof admitParams.requestToken).toBe('string')
    expect(admitParams.requestToken.startsWith('team-work-')).toBe(true)
    // Terminal success fires the owning-surface close face exactly once.
    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1)
    })
    expect(view.container.querySelector('[data-intent-create-error]')).toBeNull()
  })

  it('empty initial work performs ONLY the v2 create + open (no admit RPC at all; onCreated after the open)', async () => {
    const teamCreateMock = vi.fn((_params: RemoteTeamCreateParamsV2): Promise<RemoteResponse> =>
      Promise.resolve(okResponse({ path: 'root-2', durable: true, bind: {} }, 'team.create')))
    const face = makeFace({ teamCreate: teamCreateMock })
    const openCreatedSession = vi.fn(async () => undefined)
    const onCreated = vi.fn(() => undefined)
    const announceCreatedTeam = vi.fn((_id: string) => undefined)
    const view = render(
      <PanelHarness
        face={face}
        openCreatedSession={openCreatedSession}
        workspaces={WORKSPACE}
        initialDraft={{ ...BP_DRAFT, workspaceId: 'wsp-1', initialWork: '   ' }}
        onCreated={onCreated}
        announceCreatedTeam={announceCreatedTeam}
      />,
    )
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    fireEvent.click(button)
    await vi.waitFor(() => {
      expect(face.teamCreate).toHaveBeenCalledTimes(1)
      expect(openCreatedSession).toHaveBeenCalledTimes(1)
    })
    expect(face.teamAdmitInitialWork).toHaveBeenCalledTimes(0)
    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1)
    })
    // The v2 create carries the workspace path but no work.
    expect(face.teamCreate).toHaveBeenCalledWith(expect.objectContaining({ workspace: 'C:\\work\\one' }))
    // ISSUE #834: the created-team notice is addressed to the NEW team id and
    // fires exactly once per terminal success, before the surface closes.
    expect(announceCreatedTeam).toHaveBeenCalledTimes(1)
    expect(announceCreatedTeam).toHaveBeenCalledWith(teamCreateMock.mock.calls[0]![0]!.rootSessionId)
  })

  it('R147 / #834: the notice is NOT emitted when creation fails (the typed error lane keeps it false-free)', async () => {
    const face = makeFace({
      teamCreate: vi.fn(() => Promise.resolve(errorResponse('TEAM_CREATE_REFUSED', 'nope', 'team.create'))),
    })
    const announceCreatedTeam = vi.fn((_id: string) => undefined)
    const view = render(
      <PanelHarness
        face={face}
        workspaces={WORKSPACE}
        initialDraft={{ ...BP_DRAFT, workspaceId: 'wsp-1', initialWork: '   ' }}
        announceCreatedTeam={announceCreatedTeam}
      />,
    )
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    fireEvent.click(button)
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-create-error]')).toBeTruthy()
    })
    expect(announceCreatedTeam).toHaveBeenCalledTimes(0)
  })

  it('an unknown selected workspace sends NO RPC (a local typed refusal, no retry lane for a never-started attempt)', async () => {
    const face = makeFace()
    const openCreatedSession = vi.fn(async () => undefined)
    const onCreated = vi.fn(() => undefined)
    // A stale selection: the workspace id is not in the feed the panel was
    // given (the native feed shrank since the draft was filled).
    const view = render(
      <PanelHarness
        face={face}
        openCreatedSession={openCreatedSession}
        workspaces={WORKSPACE}
        initialDraft={{ ...BP_DRAFT, workspaceId: 'wsp-ghost' }}
        onCreated={onCreated}
      />,
    )
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    fireEvent.click(button)
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-create-error]')).toBeTruthy()
    })
    // No RPC of any kind left the panel (plan §7 必须测试).
    expect(face.teamCreate).toHaveBeenCalledTimes(0)
    expect(face.teamAdmitInitialWork).toHaveBeenCalledTimes(0)
    expect(openCreatedSession).not.toHaveBeenCalled()
    expect(onCreated).not.toHaveBeenCalled()
    // The refusal is local + verbatim (the stale id rides in the message).
    const lane = view.container.querySelector('[data-intent-create-error]')!
    expect(lane.textContent).toContain('WORKSPACE_UNRESOLVED: wsp-ghost')
    expect(lane.getAttribute('data-intent-create-error-stage')).toBe('create')
    // No retry button: nothing was started (the user re-picks the
    // workspace and clicks Create again).
    expect(view.container.querySelector('[data-intent-retry]')).toBeNull()
  })

  it('a typed v2 team.create failure keeps the verbatim error, the retained-root note, and a root-reusing retry (G5)', async () => {
    const teamCreateMock = vi.fn(
      (_params: RemoteTeamCreateParamsV2): Promise<RemoteResponse> =>
        Promise.resolve(errorResponse('TEAM_CREATE_WORKSPACE_NOT_FOUND', "no workspace 'C:\\work\\gone'", 'team.create')),
    )
    const face = makeFace({ teamCreate: teamCreateMock })
    const openCreatedSession = vi.fn(async () => undefined)
    const onCreated = vi.fn(() => undefined)
    const view = render(
      <PanelHarness face={face} openCreatedSession={openCreatedSession} initialDraft={BP_DRAFT} onCreated={onCreated} />,
    )
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    fireEvent.click(button)
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-create-error]')).toBeTruthy()
    })
    // The typed Remote result, verbatim (no optimistic authority patch).
    expect(view.container.querySelector('[data-intent-create-error]')?.textContent)
      .toBe("创建失败：TEAM_CREATE_WORKSPACE_NOT_FOUND: no workspace 'C:\\work\\gone'Root 会话 ID 已保留；团队创建失败，可重试（本面板内重试复用同一 ID；关闭面板后重试会新铸 ID）。")
    expect(view.container.querySelector('[data-intent-create-error]')?.getAttribute('data-intent-create-error-stage')).toBe('create')
    expect(openCreatedSession).not.toHaveBeenCalled()
    expect(face.teamAdmitInitialWork).toHaveBeenCalledTimes(0)
    expect(onCreated).not.toHaveBeenCalled()
    const retry = view.container.querySelector<HTMLButtonElement>('[data-intent-retry]')
    expect(retry).not.toBeNull()
    fireEvent.click(retry!)
    await vi.waitFor(() => {
      expect(face.teamCreate).toHaveBeenCalledTimes(2)
    })
    // RETRY re-runs team.create v2 on the SAME retained minted root (the
    // host re-drives the leader start + the attach on the cold path).
    expect(face.teamCreate).toHaveBeenLastCalledWith(expect.objectContaining({
      rootSessionId: teamCreateMock.mock.calls[0]![0]!.rootSessionId,
      blueprintId: BP,
      blueprintRevision: 2,
    }))
  })

  it('a failed creation-path open surfaces the native-error marker (stage open) with the retained root (D-3)', async () => {
    const teamCreateMock = vi.fn(
      (_params: RemoteTeamCreateParamsV2): Promise<RemoteResponse> =>
        Promise.resolve(okResponse({ path: 'root-1', durable: true, bind: {} }, 'team.create')),
    )
    const face = makeFace({ teamCreate: teamCreateMock })
    const openCreatedSession = vi.fn(async () => {
      throw new Error('sessions.select: unknown session session-x')
    })
    const onCreated = vi.fn(() => undefined)
    const view = render(
      <PanelHarness face={face} openCreatedSession={openCreatedSession} initialDraft={BP_DRAFT} onCreated={onCreated} />,
    )
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    fireEvent.click(button)
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-create-error]')).toBeTruthy()
    })
    // The verbatim open failure under the local marker code; the minted
    // root is retained (the team is durable host-side) so RETRY is offered
    // and reuses the SAME id. The admit never ran (the root is not open).
    expect(view.container.querySelector('[data-intent-create-error]')?.textContent)
      .toBe('创建失败：native-error: sessions.select: unknown session session-xRoot 会话 ID 已保留；团队创建失败，可重试（本面板内重试复用同一 ID；关闭面板后重试会新铸 ID）。')
    expect(view.container.querySelector('[data-intent-create-error]')?.getAttribute('data-intent-create-error-stage')).toBe('open')
    expect(face.teamAdmitInitialWork).toHaveBeenCalledTimes(0)
    expect(onCreated).not.toHaveBeenCalled()
    const retry = view.container.querySelector<HTMLButtonElement>('[data-intent-retry]')
    expect(retry).not.toBeNull()
    fireEvent.click(retry!)
    await vi.waitFor(() => {
      expect(face.teamCreate).toHaveBeenCalledTimes(2)
    })
    expect(face.teamCreate).toHaveBeenLastCalledWith(expect.objectContaining({
      rootSessionId: teamCreateMock.mock.calls[0]![0]!.rootSessionId,
    }))
  })

  it('a typed second-stage (admit) failure keeps the REAL ROOT open: the work lane + retry re-send ONLY the admit with the SAME stable token + prompt (plan §7; never a re-create, never a New Session)', async () => {
    const admitFailure = errorResponse(
      'TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED',
      'the glue refused delivery',
      'team.admitInitialWork',
    )
    let admitCalls = 0
    const admitMock = vi.fn(
      (_params: RemoteTeamAdmitInitialWorkParams): Promise<RemoteResponse> => {
        admitCalls += 1
        return admitCalls === 1
          ? Promise.resolve(admitFailure)
          : Promise.resolve(okResponse({ workOutcome: 'delivered' }, 'team.admitInitialWork'))
      },
    )
    const face = makeFace({ teamAdmitInitialWork: admitMock })
    const openCreatedSession = vi.fn(async () => undefined)
    const onCreated = vi.fn(() => undefined)
    const view = render(
      <PanelHarness
        face={face}
        openCreatedSession={openCreatedSession}
        workspaces={WORKSPACE}
        initialDraft={{ ...BP_DRAFT, workspaceId: 'wsp-1', initialWork: 'deploy the harbor service' }}
        onCreated={onCreated}
      />,
    )
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    fireEvent.click(button)
    // The first admit fails: the lane is the WORK stage (the real Root is
    // open — the create + open legs succeeded).
    await vi.waitFor(() => {
      expect(view.container.querySelector('[data-intent-create-error]')).toBeTruthy()
    })
    const lane = view.container.querySelector('[data-intent-create-error]')!
    expect(lane.getAttribute('data-intent-create-error-stage')).toBe('work')
    expect(lane.textContent).toContain('初始任务发送失败：TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED: the glue refused delivery')
    expect(lane.textContent).toContain('初始任务未投递，可重试')
    // The real Root WAS opened (and stays open) — exactly once.
    expect(openCreatedSession).toHaveBeenCalledTimes(1)
    expect(onCreated).not.toHaveBeenCalled()
    // RETRY: ONLY the admit re-sends — no re-create, no re-open.
    const retry = view.container.querySelector<HTMLButtonElement>('[data-intent-retry]')
    expect(retry).not.toBeNull()
    fireEvent.click(retry!)
    await vi.waitFor(() => {
      expect(admitMock).toHaveBeenCalledTimes(2)
    })
    expect(face.teamCreate).toHaveBeenCalledTimes(1)
    expect(openCreatedSession).toHaveBeenCalledTimes(1)
    // The SAME stable token + prompt (a fresh token would be a different
    // work intent — the host's at-most-one slot is per-root).
    expect(admitMock.mock.calls[1]![0]).toEqual(admitMock.mock.calls[0]![0])
    expect(admitMock.mock.calls[0]![0]).toEqual(expect.objectContaining({
      prompt: 'deploy the harbor service',
    }))
    // The retry settles successfully: onCreated fires (the overlay closes).
    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1)
    })
    expect(view.container.querySelector('[data-intent-create-error]')).toBeNull()
  })

  it('a changed draft cannot alter a started create: the admit uses the SNAPSHOT prompt (plan §7 必须测试)', async () => {
    const created = deferred<RemoteResponse>()
    const teamCreateMock = vi.fn(
      (_params: RemoteTeamCreateParamsV2): Promise<RemoteResponse> => created.promise,
    )
    const admitMock = vi.fn(
      (_params: RemoteTeamAdmitInitialWorkParams): Promise<RemoteResponse> =>
        Promise.resolve(okResponse({ workOutcome: 'delivered' }, 'team.admitInitialWork')),
    )
    const face = makeFace({ teamCreate: teamCreateMock, teamAdmitInitialWork: admitMock })
    const view = render(
      <PanelHarness
        face={face}
        workspaces={WORKSPACE}
        initialDraft={{ ...BP_DRAFT, workspaceId: 'wsp-1', initialWork: 'original prompt' }}
      />,
    )
    const button = createButton(view.container)
    await vi.waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    fireEvent.click(button)
    // The create is in flight…
    await vi.waitFor(() => {
      expect(face.teamCreate).toHaveBeenCalledTimes(1)
    })
    // …and the user edits the initial-work draft while it is pending.
    const workInput = view.container.querySelector<HTMLTextAreaElement>('[data-intent-initial-work]')
    expect(workInput).not.toBeNull()
    fireEvent.change(workInput!, { target: { value: 'edited prompt' } })
    await act(async () => {
      created.resolve(okResponse({ path: 'root-1', durable: true, bind: {} }, 'team.create'))
    })
    // The deferred admit uses the SNAPSHOT prompt (the draft edit at
    // click time), never the edited one.
    await vi.waitFor(() => {
      expect(admitMock).toHaveBeenCalledTimes(1)
    })
    expect(admitMock.mock.calls[0]![0]).toEqual(expect.objectContaining({
      prompt: 'original prompt',
    }))
  })

  it('the workspace picker renders only when the native feed has rows (UI §8); the zero-row case says what it means (R157)', async () => {
    const face = makeFace()
    const empty = render(<PanelHarness face={face} />)
    expect(empty.container.querySelector('[data-intent-workspace]')).toBeNull()
    // R157 (live-trial finding, R152-B): the picker used to vanish silently and
    // the created team belonged to no workspace (侧边栏 未分组 + a reload could
    // not restore the conversation). The picker still obeys UI §8, but the
    // zero-row case now names the consequence instead of staying silent.
    expect(empty.container.querySelector('[data-intent-workspace-empty]')).not.toBeNull()
    // Issue #854: the copy must describe what the create path ACTUALLY does —
    // register the runtime default directory as a Workspace and attach the root
    // to it (刷新/重启后可恢复), not the stale "不会归入任何工作区 / 刷新后可能无法恢复".
    const emptyHint = empty.container.querySelector('[data-intent-workspace-empty]')?.textContent ?? ''
    expect(emptyHint).toContain('自动登记')
    expect(emptyHint).toContain('刷新')
    expect(emptyHint).not.toContain('不会归入任何工作区')
    expect(emptyHint).not.toContain('可能无法恢复')
    empty.unmount()

    const view = render(<PanelHarness face={face} workspaces={WORKSPACE} />)
    const select = view.container.querySelector<HTMLSelectElement>('[data-intent-workspace]')
    expect(select).not.toBeNull()
    const labels = [...select!.querySelectorAll('option')].map(option => option.textContent)
    expect(labels).toEqual(['(未选择)', '工作区一'])
    // The empty value is the explicit "no workspace" state, and the panel says
    // what it costs (R157): no grouping, and a reload may not restore the chat.
    expect(view.container.querySelector('[data-intent-workspace-unset]')).not.toBeNull()
    // Issue #854: "no selection" still gets a Workspace (the auto-register
    // fallback) — the hint may say so, but it must not claim the team is
    // ungrouped or unrecoverable after a reload.
    const unsetHint = view.container.querySelector('[data-intent-workspace-unset]')?.textContent ?? ''
    expect(unsetHint).toContain('自动登记')
    expect(unsetHint).not.toContain('不会归入任何工作区')
    expect(unsetHint).not.toContain('可能无法恢复')
  })

  it('a loud unknown probe verdict disables Create (never a silent ready)', async () => {
    const face = makeFace({
      probeCompatibility: vi.fn(() => Promise.resolve(errorResponse('INTERNAL', 'boom', 'intent.probe'))),
    })
    const view = render(<PanelHarness face={face} initialDraft={BP_DRAFT} />)
    await vi.waitFor(() => {
      expect(view.container.querySelector<HTMLElement>('[data-intent-compatibility]')?.dataset.intentStatus).toBe('unknown')
    })
    expect(view.container.querySelector('[data-intent-compatibility]')?.textContent)
      .toContain('兼容性结果无法识别：INTERNAL: boom')
    expect(createButton(view.container).disabled).toBe(true)
  })

  it('create-cancel: closing the panel mutates nothing (no team.create, draft intact)', async () => {
    const face = makeFace()
    const onCancel = vi.fn(() => undefined)
    const draftChanges: TeamIntentDraft[] = []
    const view = render(
      <PanelHarness
        face={face}
        initialDraft={{ ...BP_DRAFT, initialWork: 'check in with the team' }}
        onCancel={onCancel}
        onDraftChangeSpy={(next) => {
          draftChanges.push(next)
        }}
      />,
    )
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    const cancel = view.container.querySelector<HTMLElement>('[data-intent-cancel]')
    expect(cancel).not.toBeNull()
    await act(async () => {
      fireEvent.click(cancel!)
    })
    // The seam fired exactly once…
    expect(onCancel).toHaveBeenCalledTimes(1)
    // …and nothing on the backend moved (no creation attempt of any kind).
    expect(face.teamCreate).toHaveBeenCalledTimes(0)
    expect(face.teamAdmitInitialWork).toHaveBeenCalledTimes(0)
    expect(view.container.querySelector('[data-intent-create-error]')).toBeNull()
    // …and the parent-held draft never changed (the panel routes every
    // control through onDraftChange; cancel is not one of them).
    expect(draftChanges).toEqual([])
    expect(blueprintSelect(view.container).value).toBe(BP)
    expect(view.container.querySelector<HTMLTextAreaElement>('[data-intent-initial-work]')?.value)
      .toBe('check in with the team')
  })

  it('R119: a non-empty catalog with no explicit pick keeps a LOUD unselected state (the disabled placeholder owns the empty value; the probe never fires; an explicit pick flips to the live path)', async () => {
    const face = makeFace()
    const view = render(<PanelHarness face={face} />)
    await vi.waitFor(() => {
      expect(blueprintSelect(view.container).disabled).toBe(false)
    })
    // The controlled value '' is OWNED by the explicit placeholder (R119):
    // the browser can no longer silently display the first row as if it
    // were selected while draft.blueprintId is still null.
    const select = blueprintSelect(view.container)
    expect(select.value).toBe('')
    const options = [...select.querySelectorAll('option')]
    const placeholder = options.find(option => option.value === '')
    expect(placeholder).not.toBeNull()
    expect(placeholder!.textContent).toBe('选择蓝图…')
    expect(placeholder!.disabled).toBe(true)
    // The unselected state is loud on every channel: the compat block
    // declares `none`, the probe never ran, and the create gate stays
    // closed (no silent half-ready surface).
    expect(view.container.querySelector('[data-intent-compatibility]')?.getAttribute('data-intent-status'))
      .toBe('none')
    expect(face.probeCompatibility).toHaveBeenCalledTimes(0)
    expect(createButton(view.container).disabled).toBe(true)
    // R145 (issue #833): the empty state SAYS what to do — a note names the
    // one visible precondition, and the disabled primary carries the same
    // reason on its title (hover / assistive tech), instead of a bare grey
    // button next to an empty 兼容性 line.
    const note = view.container.querySelector('[data-intent-need-blueprint]')
    expect(note).not.toBeNull()
    expect(note!.textContent).toContain('先选择一个团队蓝图')
    expect(createButton(view.container).getAttribute('title')).toContain('先选择一个团队蓝图')
    // …and an explicit pick flips the surface to the live probe path
    // (probe fires, verdict OPEN, gate opens).
    await act(async () => {
      fireEvent.change(select, { target: { value: BP } })
    })
    await vi.waitFor(() => {
      expect(createButton(view.container).disabled).toBe(false)
    })
    expect(view.container.querySelector('[data-intent-compatibility]')?.getAttribute('data-intent-status'))
      .toBe('OPEN')
    expect(face.probeCompatibility).toHaveBeenCalledTimes(1)
    // The reason retires with the state it explained.
    expect(view.container.querySelector('[data-intent-need-blueprint]')).toBeNull()
    expect(createButton(view.container).getAttribute('title')).toBeNull()
  })
})
