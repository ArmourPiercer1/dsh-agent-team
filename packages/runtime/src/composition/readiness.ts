/**
 * Bounded startup controller: storage, services/preset, then an optional surface.
 *
 * Ownership: the composition root must create, retain, and cancel exactly one
 * controller for each verified host instance. A controller owns only the
 * cleanup callbacks reported by its own startup attempt; this module does not
 * verify instance identity and cannot detect a second controller for the same
 * instance.
 *
 * Each step reports an acquired resource through `stage(release)` as soon as
 * its cleanup is available. The controller owns every staged or returned
 * cleanup, so steps must not invoke them directly. A rejected step, an uncaught
 * malformed staged value, or a fulfilled value other than `undefined` or one
 * cleanup function fails that stage and unwinds its staged work before earlier
 * stages in reverse order. A returned cleanup is released before earlier
 * staged ones. In-flight steps are awaited, never pre-empted, and cancellation
 * prevents any later stage from starting. A release that throws remains queued
 * for single-flight retry; a release that fulfills is never repeated.
 */
export type ReadinessStage = 'start-storage' | 'register-services' | 'start-surface'
export type ReadinessState =
  | 'starting'
  | 'ready'
  | 'cancelling'
  | 'cleaning-up'
  | 'release-blocked'
  | 'cancelled'
  | 'failed'
export type Release = () => void | Promise<void>
export type StageRelease = (release: Release) => void
export type ReadinessStep = (
  stage: StageRelease,
) => void | Release | Promise<void | Release>
export type ReadinessSteps = Readonly<{
  startStorage: ReadinessStep
  registerServices: ReadinessStep
  startSurface?: ReadinessStep
}>
export type ReadinessSnapshot = Readonly<{
  state: ReadinessState
  stage: ReadinessStage | 'complete'
  startupError?: unknown
  releaseError?: unknown
}>

type Entry = Readonly<{ stage: ReadinessStage; run: ReadinessStep }>
type Acquired = Readonly<{ stage: ReadinessStage; release: Release }>
type Failure = Readonly<{ stage: ReadinessStage; error: unknown }>

function isRelease(value: unknown): value is Release {
  return typeof value === 'function'
}

function entriesOf(steps: ReadinessSteps): readonly Entry[] {
  if (typeof steps.startStorage !== 'function' || typeof steps.registerServices !== 'function') {
    throw new TypeError('startStorage and registerServices must be functions')
  }
  const entries: Entry[] = [
    { stage: 'start-storage', run: steps.startStorage },
    { stage: 'register-services', run: steps.registerServices },
  ]
  if (steps.startSurface !== undefined) {
    if (typeof steps.startSurface !== 'function') throw new TypeError('startSurface must be a function')
    entries.push({ stage: 'start-surface', run: steps.startSurface })
  }
  return entries
}

export class ReadinessController {
  private readonly entries: readonly Entry[]
  private readonly acquired: Acquired[] = []
  private readonly readyPromise: Promise<ReadinessSnapshot>
  private readonly resolveReady: (snapshot: ReadinessSnapshot) => void
  private readonly runTask: Promise<void>
  private state: ReadinessState = 'starting'
  private stage: ReadinessStage | 'complete' = 'start-storage'
  private startupFailure: Failure | undefined
  private releaseFailure: Failure | undefined
  private cancelRequested = false
  private readyResolved = false
  private releaseTask: Promise<void> | undefined

  constructor(steps: ReadinessSteps) {
    this.entries = entriesOf(steps)
    let resolveReady: (snapshot: ReadinessSnapshot) => void = () => undefined
    this.readyPromise = new Promise(resolve => { resolveReady = resolve })
    this.resolveReady = resolveReady
    this.runTask = this.run()
  }

  /** Resolves at ready, cancelled, failed, or release-blocked; it never rejects. */
  get ready(): Promise<ReadinessSnapshot> { return this.readyPromise }
  get status(): ReadinessSnapshot { return this.view() }
  snapshot(): ReadinessSnapshot { return this.view() }

  async cancel(): Promise<ReadinessSnapshot> {
    if (this.startupFailure === undefined) {
      this.cancelRequested = true
      if (this.state === 'starting') this.state = 'cancelling'
    }
    if (this.state === 'ready' && this.startupFailure === undefined) {
      void this.beginRelease()
    }
    await this.runTask
    if (this.releaseTask !== undefined) await this.releaseTask
    return this.view()
  }

  async retryRelease(): Promise<ReadinessSnapshot> {
    if (this.state === 'release-blocked') await this.beginRelease()
    else if (this.releaseTask !== undefined) await this.releaseTask
    return this.view()
  }

  private async run(): Promise<void> {
    for (const entry of this.entries) {
      if (this.cancelRequested) break
      this.stage = entry.stage
      let active = true
      const stage: StageRelease = release => {
        if (!active) throw new TypeError('cleanup can only be staged while its startup step is in flight')
        if (!isRelease(release)) throw new TypeError('staged cleanup must be a function')
        this.acquired.push({ stage: entry.stage, release })
      }
      try {
        const result: unknown = await entry.run(stage)
        active = false
        if (isRelease(result)) {
          this.acquired.push({ stage: entry.stage, release: result })
        } else if (result !== undefined) {
          if (!this.cancelRequested) {
            this.startupFailure = {
              stage: entry.stage,
              error: new TypeError(`${entry.stage} must return a cleanup function or undefined`),
            }
          }
          break
        }
      } catch (error) {
        active = false
        if (!this.cancelRequested) this.startupFailure = { stage: entry.stage, error }
        break
      }
      if (this.cancelRequested) break
    }
    if (this.cancelRequested || this.startupFailure !== undefined) {
      await this.beginRelease()
      return
    }
    this.state = 'ready'
    this.stage = 'complete'
    this.settle()
  }

  private beginRelease(): Promise<void> {
    if (this.releaseTask !== undefined) return this.releaseTask
    const cancelled = this.startupFailure === undefined
    this.state = cancelled ? 'cancelling' : 'cleaning-up'
    const task = Promise.resolve().then(() => this.releaseAll(cancelled))
    this.releaseTask = task
    return task
  }

  private async releaseAll(cancelled: boolean): Promise<void> {
    while (this.acquired.length > 0) {
      const item = this.acquired.at(-1)
      if (item === undefined) break
      this.stage = item.stage
      try {
        await item.release()
      } catch (error) {
        this.releaseTask = undefined
        this.releaseFailure = { stage: item.stage, error }
        this.state = 'release-blocked'
        this.settle()
        return
      }
      this.acquired.pop()
    }
    this.releaseFailure = undefined
    this.releaseTask = undefined
    this.state = cancelled ? 'cancelled' : 'failed'
    this.stage = this.startupFailure?.stage ?? 'complete'
    this.settle()
  }

  private settle(): void {
    if (this.readyResolved) return
    this.readyResolved = true
    this.resolveReady(this.view())
  }

  private view(): ReadinessSnapshot {
    const snapshot: {
      state: ReadinessState
      stage: ReadinessStage | 'complete'
      startupError?: unknown
      releaseError?: unknown
    } = { state: this.state, stage: this.stage }
    if (this.startupFailure !== undefined) snapshot.startupError = this.startupFailure.error
    if (this.releaseFailure !== undefined) snapshot.releaseError = this.releaseFailure.error
    return Object.freeze(snapshot)
  }
}

export function createReadiness(steps: ReadinessSteps): ReadinessController {
  return new ReadinessController(steps)
}
